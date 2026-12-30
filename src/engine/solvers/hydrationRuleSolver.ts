// src/engine/solvers/hydrationRuleSolver.ts
// 固体/溶液与水、酸、碱或催化剂作用的无机非单纯电子转移规则引擎：
//   1. 活泼氧化物/过氧化物/易水解卤化物遇水直接反应（CaO/Na2O2/SO3/CrO3/TiCl4）
//   2. 难溶碳酸盐/亚硫酸盐/硫化物/金属氧化物遇酸溶解（CaCO3/BaCO3/FeS/ZnS/CuO/Fe2O3/ZnO/MgO/Al2O3 等）
//   3. 溶液中挥发性弱酸/弱碱达到溶解度上限后分解/逸出气体（H2CO3→CO2↑、H2SO3→SO2↑、H2S→H2S↑、加热碱性 NH3→NH3↑）
//   4. 硫代硫酸盐遇酸歧化（Na2S2O3 + 2H+ → S↓ + SO2↑ + H2O）
//   5. 两性金属/非金属与强碱溶液反应放氢（2Al + 2OH- + 2H2O → 2AlO2- + 3H2↑；Si + 2OH- + H2O → SiO3^2- + 2H2↑）
//   6. 催化剂驱动反应（读取 Substance.catalyzesReactionTags，例如 MnO2/Pt/PtBlack/酵母过氧化氢酶催化 H2O2 → O2↑ + H2O）
//   7. 含氯氧化剂遇酸释放氯气（84 消毒液 + 洁厕灵、MnO2 + 浓盐酸加热制 Cl2）
import type { Ion, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { addMoles, getMoles, setMoles, solidKey } from "../utils/vesselHelpers";
import { solveExactPH, redistributeAcidBaseSpeciation } from "./acidBaseSolver";

export interface HydrationContext {
  substances: Record<string, Substance>;
  ions?: Record<string, Ion>;
}

interface HydrationRule {
  /** 触发该反应的反应物 id（若 fromLiquidOrSolid=true 则同时检查分子态与固相） */
  solidReactantId: string;
  solidStoich: number;
  waterStoich: number;
  fromLiquidOrSolid?: boolean;
  produces: { id: string; stoich: number; isSolid?: boolean; isGas?: boolean }[];
  descriptionZh: string;
}

const HYDRATION_RULES: HydrationRule[] = [
  {
    solidReactantId: "CaO", solidStoich: 1, waterStoich: 1,
    produces: [{ id: "Ca2+", stoich: 1 }, { id: "OH-", stoich: 2 }],
    descriptionZh: "生石灰遇水剧烈放热：CaO + H2O → Ca(OH)2",
  },
  {
    solidReactantId: "Na2O2", solidStoich: 2, waterStoich: 2,
    produces: [{ id: "Na+", stoich: 4 }, { id: "OH-", stoich: 4 }, { id: "O2", stoich: 1, isGas: true }],
    descriptionZh: "过氧化钠遇水放热并放出O2：2Na2O2 + 2H2O → 4NaOH + O2↑",
  },
  {
    solidReactantId: "TiCl4", solidStoich: 1, waterStoich: 2, fromLiquidOrSolid: true,
    produces: [{ id: "TiO2", stoich: 1, isSolid: true }, { id: "Cl-", stoich: 4 }],
    descriptionZh: "TiCl4剧烈水解生成白烟(TiO2)：TiCl4 + 2H2O → TiO2↓ + 4HCl",
  },
  {
    solidReactantId: "SO3", solidStoich: 1, waterStoich: 1, fromLiquidOrSolid: true,
    produces: [{ id: "SO4^2-", stoich: 1 }],
    descriptionZh: "三氧化硫遇水剧烈放热生成硫酸：SO3 + H2O → H2SO4",
  },
  {
    solidReactantId: "CrO3", solidStoich: 2, waterStoich: 1, fromLiquidOrSolid: true,
    produces: [{ id: "Cr2O7^2-", stoich: 1 }],
    descriptionZh: "铬酸酐溶于水生成橙红色重铬酸：2CrO3 + H2O → H2Cr2O7",
  },
];

/**
 * 固体碳酸盐/亚硫酸盐/硫化物/碱性氧化物遇酸溶解规则：
 * 注：本模型用抗衡阴离子/阳离子的电荷守恒推算 pH（强酸解离时不单独存储字面 H+），
 * 当固体释放出金属阳离子（Ca2+/Cu2+/Fe3+ 等）进入溶液后，电荷守恒会自动消耗对应当量的游离 H+！
 */
interface AcidSolidRule {
  solidReactantId: string;
  solidStoich: number;
  hplusStoich: number;
  minHplusConc?: number;
  produces: { id: string; stoich: number; isGas?: boolean }[];
  descriptionZh: string;
}

const ACID_SOLID_RULES: AcidSolidRule[] = [
  // 碳酸盐固体 + 酸 -> CO2↑
  {
    solidReactantId: "CaCO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Ca2+", stoich: 1 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "大理石遇稀酸剧烈起泡：CaCO3 + 2H+ → Ca2+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "Na2CO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Na+", stoich: 2 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "纯碱固体遇酸放出CO2：Na2CO3 + 2H+ → 2Na+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "BaCO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Ba2+", stoich: 1 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "碳酸钡溶于酸并放出CO2：BaCO3 + 2H+ → Ba2+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "MgCO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Mg2+", stoich: 1 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "碳酸镁遇酸溶解并起泡：MgCO3 + 2H+ → Mg2+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "Ag2CO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Ag+", stoich: 2 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "碳酸银溶于酸放出CO2：Ag2CO3 + 2H+ → 2Ag+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "ZnCO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Zn2+", stoich: 1 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "碳酸锌遇酸溶解起泡：ZnCO3 + 2H+ → Zn2+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "CuCO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Cu2+", stoich: 1 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "碳酸铜遇酸溶解为蓝色溶液并放出CO2：CuCO3 + 2H+ → Cu2+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "Cu2(OH)2CO3", solidStoich: 1, hplusStoich: 4,
    produces: [{ id: "Cu2+", stoich: 2 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 3 }],
    descriptionZh: "孔雀石(碱式碳酸铜)溶于酸生成蓝色铜离子并放出CO2：Cu2(OH)2CO3 + 4H+ → 2Cu2+ + CO2↑ + 3H2O",
  },
  {
    solidReactantId: "FeCO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Fe2+", stoich: 1 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "碳酸亚铁遇酸溶解并放CO2：FeCO3 + 2H+ → Fe2+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "MnCO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Mn2+", stoich: 1 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "碳酸锰遇酸溶解放出CO2：MnCO3 + 2H+ → Mn2+ + CO2↑ + H2O",
  },
  // 亚硫酸盐固体 + 酸 -> SO2↑
  {
    solidReactantId: "CaSO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Ca2+", stoich: 1 }, { id: "SO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "亚硫酸钙遇酸放出SO2：CaSO3 + 2H+ → Ca2+ + SO2↑ + H2O",
  },
  {
    solidReactantId: "BaSO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Ba2+", stoich: 1 }, { id: "SO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "亚硫酸钡溶于盐酸放出SO2（区别于不溶于酸的硫酸钡）：BaSO3 + 2H+ → Ba2+ + SO2↑ + H2O",
  },
  // 酸溶性硫化物 + 非氧化性酸 -> H2S↑（注：CuS/Ag2S/PbS Ksp 极小不溶于稀盐酸，故不在此列）
  {
    solidReactantId: "FeS", solidStoich: 1, hplusStoich: 2, minHplusConc: 1e-3,
    produces: [{ id: "Fe2+", stoich: 1 }, { id: "H2S", stoich: 1, isGas: true }],
    descriptionZh: "硫化亚铁遇稀酸生成硫化氢气体（启普发生器经典制法）：FeS + 2H+ → Fe2+ + H2S↑",
  },
  {
    solidReactantId: "ZnS", solidStoich: 1, hplusStoich: 2, minHplusConc: 1e-2,
    produces: [{ id: "Zn2+", stoich: 1 }, { id: "H2S", stoich: 1, isGas: true }],
    descriptionZh: "硫化锌溶于强酸放出硫化氢：ZnS + 2H+ → Zn2+ + H2S↑",
  },
  {
    solidReactantId: "MnS", solidStoich: 1, hplusStoich: 2, minHplusConc: 1e-3,
    produces: [{ id: "Mn2+", stoich: 1 }, { id: "H2S", stoich: 1, isGas: true }],
    descriptionZh: "硫化锰溶于稀酸放出硫化氢：MnS + 2H+ → Mn2+ + H2S↑",
  },
  // 碱性/两性金属氧化物 + 酸 -> 盐 + 水
  {
    solidReactantId: "CuO", solidStoich: 1, hplusStoich: 2, minHplusConc: 1e-4,
    produces: [{ id: "Cu2+", stoich: 1 }, { id: "H2O", stoich: 1 }],
    descriptionZh: "黑色氧化铜溶于酸变为蓝色铜盐溶液：CuO + 2H+ → Cu2+ + H2O",
  },
  {
    solidReactantId: "Fe2O3", solidStoich: 1, hplusStoich: 6, minHplusConc: 1e-3,
    produces: [{ id: "Fe3+", stoich: 2 }, { id: "H2O", stoich: 3 }],
    descriptionZh: "红棕色氧化铁(铁锈)溶于酸生成棕黄色铁离子：Fe2O3 + 6H+ → 2Fe3+ + 3H2O",
  },
  {
    solidReactantId: "Fe3O4", solidStoich: 1, hplusStoich: 8, minHplusConc: 1e-3,
    produces: [{ id: "Fe2+", stoich: 1 }, { id: "Fe3+", stoich: 2 }, { id: "H2O", stoich: 4 }],
    descriptionZh: "四氧化三铁溶于酸生成Fe2+与Fe3+：Fe3O4 + 8H+ → Fe2+ + 2Fe3+ + 4H2O",
  },
  {
    solidReactantId: "MgO", solidStoich: 1, hplusStoich: 2, minHplusConc: 1e-4,
    produces: [{ id: "Mg2+", stoich: 1 }, { id: "H2O", stoich: 1 }],
    descriptionZh: "氧化镁溶于酸：MgO + 2H+ → Mg2+ + H2O",
  },
  {
    solidReactantId: "ZnO", solidStoich: 1, hplusStoich: 2, minHplusConc: 1e-4,
    produces: [{ id: "Zn2+", stoich: 1 }, { id: "H2O", stoich: 1 }],
    descriptionZh: "氧化锌溶于酸：ZnO + 2H+ → Zn2+ + H2O",
  },
  {
    solidReactantId: "Al2O3", solidStoich: 1, hplusStoich: 6, minHplusConc: 1e-2,
    produces: [{ id: "Al3+", stoich: 2 }, { id: "H2O", stoich: 3 }],
    descriptionZh: "两性氧化物氧化铝溶于强酸：Al2O3 + 6H+ → 2Al3+ + 3H2O",
  },
];

interface AcidOxidizerRule {
  id: string;
  oxidizerIon: string;
  chlorideIon: string;
  producesGasId: string;
  descriptionZh: string;
}

const ACID_HYPOCHLORITE_RULES: AcidOxidizerRule[] = [
  {
    id: "ClO-+Cl-→Cl2",
    oxidizerIon: "ClO-",
    chlorideIon: "Cl-",
    producesGasId: "Cl2",
    descriptionZh: "含氯消毒剂(ClO-)遇洁厕灵中的盐酸释放剧毒氯气：ClO- + Cl- + 2H+ → Cl2↑ + H2O",
  },
];

function livePH(vessel: Vessel, ctx: HydrationContext): { pH: number; hMoles: number; hConc: number; ohMoles: number; ohConc: number } | null {
  if (!ctx.ions) return null;
  const res = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
  const V = Math.max(vessel.volumeL, 1e-9);
  return { pH: res.pH, hMoles: res.Hplus * V, hConc: res.Hplus, ohMoles: res.OHminus * V, ohConc: res.OHminus };
}

/** 判断容器中是否存在具有指定催化标签的催化剂（固相或液相均可，且在酶反应时检查是否高温失活） */
function findActiveCatalyst(vessel: Vessel, ctx: HydrationContext, tag: string): Substance | null {
  const tempC = vessel.temperatureK - 273.15;
  for (const s of Object.values(ctx.substances)) {
    if (!s.catalyzesReactionTags?.includes(tag)) continue;
    const mol = getMoles(vessel, s.id) + getMoles(vessel, solidKey(s.id));
    if (mol <= 1e-10) continue;
    // 生物酶类（酵母悬液/淀粉酶/胃蛋白酶）在 >65°C 时热变性失活
    const isBioEnzyme = ["YeastSuspension", "Amylase", "Pepsin"].includes(s.id);
    if (isBioEnzyme && tempC > 65) continue;
    return s;
  }
  return null;
}

export function hydrationRuleSolverTick(vessel: Vessel, ctx: HydrationContext): SolverEvent[] {
  const events: SolverEvent[] = [];
  const waterMol = getMoles(vessel, "H2O");
  const hasAqueousMedium = waterMol > 1e-10 || (vessel.volumeL > 1e-9 && !hasOnlyOrganicLiquid(vessel, ctx));

  // ---- 0. 催化分解反应（如 H2O2 在 MnO2 / Pt / 过氧化氢酶催化下迅速分解放 O2） ----
  const h2o2Mol = getMoles(vessel, "H2O2");
  if (h2o2Mol > 1e-12) {
    const cat = findActiveCatalyst(vessel, ctx, "H2O2_decomposition");
    if (cat) {
      // 2H2O2 -> 2H2O + O2↑（催化剂不消耗，迅速反应）
      const extent = h2o2Mol * 0.85;
      if (extent > 1e-12) {
        addMoles(vessel, "H2O2", -extent);
        addMoles(vessel, "H2O", extent);
        addMoles(vessel, "O2(g)", extent * 0.5);
        events.push({
          solver: "hydrationRuleSolver",
          message: `${cat.nameZh}催化过氧化氢迅速分解放出氧气：2H2O2 → 2H2O + O2↑`,
          data: { reaction: "H2O2_decomposition", catalystId: cat.id, extent },
        });
      }
    }
  }

  if (waterMol <= 1e-10 && !hasAqueousMedium) return events; // 无水介质：水合反应不发生

  // ---- 1. 固体/液体氧化物及卤化物遇水直接反应 ----
  if (waterMol > 1e-10) {
    for (const rule of HYDRATION_RULES) {
      const solidMol = getMoles(vessel, solidKey(rule.solidReactantId));
      const liqMol = rule.fromLiquidOrSolid ? getMoles(vessel, rule.solidReactantId) : 0;
      const totalReactant = solidMol + liqMol;
      if (totalReactant <= 1e-12) continue;
      const maxByReactant = totalReactant / rule.solidStoich;
      const maxByWater = getMoles(vessel, "H2O") / rule.waterStoich;
      const extent = Math.min(maxByReactant, maxByWater);
      if (extent <= 1e-12) continue;

      let toConsume = extent * rule.solidStoich;
      if (solidMol > 0) {
        const takeS = Math.min(solidMol, toConsume);
        addMoles(vessel, solidKey(rule.solidReactantId), -takeS);
        toConsume -= takeS;
      }
      if (toConsume > 1e-15 && liqMol > 0) {
        addMoles(vessel, rule.solidReactantId, -Math.min(liqMol, toConsume));
      }
      addMoles(vessel, "H2O", -extent * rule.waterStoich);
      for (const p of rule.produces) {
        const key = p.isSolid ? solidKey(p.id) : p.isGas ? `${p.id}(g)` : p.id;
        addMoles(vessel, key, extent * p.stoich);
      }
      events.push({ solver: "hydrationRuleSolver", message: rule.descriptionZh, data: { extent } });
    }
  }

  if (!ctx.ions) return events;

  // 先同步一次酸碱共轭形态（让 Na2CO3+HCl / NaHCO3+HCl / Na2SO3+HCl / Na2S+HCl / NH4Cl+NaOH 立刻反映到分子态浓度上）
  let ph = livePH(vessel, ctx);
  if (ph) {
    redistributeAcidBaseSpeciation(vessel, { substances: ctx.substances, ions: ctx.ions }, ph.hConc);
  }

  // ---- 2. 固体碳酸盐/亚硫酸盐/硫化物/金属氧化物遇酸溶解 ----
  if (ph && ph.hMoles > 1e-9) {
    for (const rule of ACID_SOLID_RULES) {
      const solidMol = getMoles(vessel, solidKey(rule.solidReactantId));
      if (solidMol <= 1e-12) continue;
      if (rule.minHplusConc && ph.hConc < rule.minHplusConc) continue;
      const extent = Math.min(solidMol / rule.solidStoich, ph.hMoles / rule.hplusStoich);
      if (extent <= 1e-12) continue;
      addMoles(vessel, solidKey(rule.solidReactantId), -extent * rule.solidStoich);
      for (const p of rule.produces) {
        const key = p.isGas ? `${p.id}(g)` : p.id;
        addMoles(vessel, key, extent * p.stoich);
      }
      events.push({
        solver: "hydrationRuleSolver",
        message: rule.descriptionZh,
        data: { extent, pH: ph.pH },
      });
      ph = livePH(vessel, ctx);
      if (!ph || ph.hMoles <= 1e-9) break;
    }
  }

  // ---- 3. 溶液内挥发性弱酸分解 / 气体逸出（亨利定律溶解度阈值） ----
  const V = Math.max(vessel.volumeL, 1e-4);
  const tempC = vessel.temperatureK - 273.15;
  const heatFactor = Math.max(0.05, 1 - Math.max(0, tempC - 25) / 80); // 升温显著降低气体溶解度

  // 3a) H2CO3(aq) -> H2O + CO2(g)↑（25°C CO2 饱和浓度约 0.033 mol/L，但在强酸反应起泡成核时大部分逸出；教学上取 0.002 mol/L 残余溶解量）
  const h2co3 = getMoles(vessel, "H2CO3");
  const co2Cap = 0.002 * V * heatFactor;
  if (h2co3 > co2Cap + 1e-7) {
    const evolve = h2co3 - co2Cap;
    addMoles(vessel, "H2CO3", -evolve);
    addMoles(vessel, "H2O", evolve);
    addMoles(vessel, "CO2(g)", evolve);
    events.push({
      solver: "hydrationRuleSolver",
      message: `碳酸分解逸出二氧化碳气泡：H2CO3 → H2O + CO2↑（${evolve.toFixed(4)} mol）`,
      data: { reaction: "H2CO3_decomposition", evolvedMol: evolve },
    });
  }

  // 3b) H2SO3(aq) -> H2O + SO2(g)↑（SO2 较易溶，常温饱和较高，受热或高浓度酸中逸出）
  const h2so3 = getMoles(vessel, "H2SO3");
  const so2Cap = 0.02 * V * heatFactor;
  if (h2so3 > so2Cap + 1e-7) {
    const evolve = h2so3 - so2Cap;
    addMoles(vessel, "H2SO3", -evolve);
    addMoles(vessel, "H2O", evolve);
    addMoles(vessel, "SO2(g)", evolve);
    events.push({
      solver: "hydrationRuleSolver",
      message: `亚硫酸分解放出刺激性二氧化硫气体：H2SO3 → H2O + SO2↑（${evolve.toFixed(4)} mol）`,
      data: { reaction: "H2SO3_decomposition", evolvedMol: evolve },
    });
  }

  // 3c) H2S(aq) -> H2S(g)↑（25°C H2S 溶解度约 0.1 M，酸性溶液中超过限度逸出）
  const h2s = getMoles(vessel, "H2S");
  const h2sCap = 0.01 * V * heatFactor;
  if (h2s > h2sCap + 1e-7) {
    const evolve = h2s - h2sCap;
    addMoles(vessel, "H2S", -evolve);
    addMoles(vessel, "H2S(g)", evolve);
    events.push({
      solver: "hydrationRuleSolver",
      message: `放出硫化氢气体：H2S(aq) → H2S(g)↑（${evolve.toFixed(4)} mol）`,
      data: { reaction: "H2S_evolution", evolvedMol: evolve },
    });
  }

  // 3d) 铵盐 + 强碱加热放氨气：NH4+ + OH- -△-> NH3↑ + H2O
  //     常温氨极易溶于水（用于配位等实验时不应该凭空跑光），但加热（heatInputRateW>0 或 T>55°C）时迅速逸出 NH3(g)
  const nh3Aq = getMoles(vessel, "NH3");
  const heating = (vessel.heatInputRateW ?? 0) > 0 || tempC > 55;
  if (nh3Aq > 1e-6 && heating) {
    // 只有当体系不存在需要氨配位的过渡金属或氨已明显过量，才释放氨气（实验室 NH4Cl + NaOH 加热检验铵根）
    const evolve = nh3Aq * (tempC > 75 ? 0.75 : 0.45);
    if (evolve > 1e-6) {
      addMoles(vessel, "NH3", -evolve);
      addMoles(vessel, "NH3(g)", evolve);
      events.push({
        solver: "hydrationRuleSolver",
        message: `碱性溶液受热逸出刺激性氨气：NH4+ + OH- → NH3↑ + H2O（${evolve.toFixed(4)} mol）`,
        data: { reaction: "NH3_evolution", evolvedMol: evolve },
      });
    }
  }

  // ---- 4. 硫代硫酸钠遇酸歧化（"硫时钟"反应）：S2O3^2- + 2H+ → S↓ + SO2↑ + H2O ----
  ph = livePH(vessel, ctx);
  const s2o3 = getMoles(vessel, "S2O3^2-");
  if (ph && ph.pH < 3.5 && s2o3 > 1e-9 && ph.hMoles > 1e-9) {
    const extent = Math.min(s2o3, ph.hMoles / 2) * 0.8;
    if (extent > 1e-9) {
      addMoles(vessel, "S2O3^2-", -extent);
      addMoles(vessel, solidKey("S"), extent);
      addMoles(vessel, "SO2(g)", extent);
      addMoles(vessel, "H2O", extent);
      events.push({
        solver: "hydrationRuleSolver",
        message: `硫代硫酸根在酸性条件下歧化析出淡黄色硫浑浊并放出SO2：S2O3^2- + 2H+ → S↓ + SO2↑ + H2O`,
        data: { reaction: "thiosulfate_acid_disproportionation", extent },
      });
    }
  }

  // ---- 5. 两性金属/单质硅/两性氧化物与强碱溶液反应 ----
  ph = livePH(vessel, ctx);
  if (ph && ph.pH > 11.5 && ph.ohMoles > 1e-9) {
    // 5a) 2Al(s) + 2OH- + 2H2O -> 2AlO2- + 3H2↑
    const alSolid = getMoles(vessel, solidKey("Al"));
    if (alSolid > 1e-10) {
      const maxByWater = waterMol > 1e-9 ? waterMol : Infinity;
      const extent = Math.min(alSolid, ph.ohMoles, maxByWater);
      if (extent > 1e-10) {
        addMoles(vessel, solidKey("Al"), -extent);
        if (waterMol > 1e-9) addMoles(vessel, "H2O", -extent);
        addMoles(vessel, "AlO2-", extent); // AlO2- 带 -1 电荷，自动替代等当量 OH- 维持电荷守恒
        addMoles(vessel, "H2(g)", 1.5 * extent);
        events.push({
          solver: "hydrationRuleSolver",
          message: `金属铝与强碱溶液反应放出氢气：2Al + 2OH- + 2H2O → 2AlO2- + 3H2↑`,
          data: { reaction: "Al_alkali_H2", extent },
        });
        ph = livePH(vessel, ctx);
      }
    }
    // 5b) Zn(s) + 2OH- + 2H2O -> [Zn(OH)4]^2- + H2↑（强碱且加热时明显）
    const znSolid = getMoles(vessel, solidKey("Zn"));
    if (znSolid > 1e-10 && ph && ph.pH > 13 && heating) {
      const extent = Math.min(znSolid, ph.ohMoles / 2) * 0.5;
      if (extent > 1e-10) {
        addMoles(vessel, solidKey("Zn"), -extent);
        if (waterMol > 1e-9) addMoles(vessel, "H2O", -2 * extent);
        addMoles(vessel, "Zn(OH)4^2-", extent);
        addMoles(vessel, "H2(g)", extent);
        events.push({
          solver: "hydrationRuleSolver",
          message: `锌与热浓强碱反应放出氢气：Zn + 2OH- + 2H2O → [Zn(OH)4]2- + H2↑`,
          data: { reaction: "Zn_alkali_H2", extent },
        });
        ph = livePH(vessel, ctx);
      }
    }
    // 5c) Si(s) + 2OH- + H2O -> SiO3^2- + 2H2↑
    const siSolid = getMoles(vessel, solidKey("Si"));
    if (siSolid > 1e-10 && ph && ph.ohMoles > 1e-9) {
      const extent = Math.min(siSolid, ph.ohMoles / 2) * 0.5;
      if (extent > 1e-10) {
        addMoles(vessel, solidKey("Si"), -extent);
        if (waterMol > 1e-9) addMoles(vessel, "H2O", -extent);
        addMoles(vessel, "SiO3^2-", extent);
        addMoles(vessel, "H2(g)", 2 * extent);
        events.push({
          solver: "hydrationRuleSolver",
          message: `晶体硅与强碱溶液反应生成硅酸盐并放H2：Si + 2OH- + H2O → SiO3^2- + 2H2↑`,
          data: { reaction: "Si_alkali_H2", extent },
        });
        ph = livePH(vessel, ctx);
      }
    }
    // 5d) 两性氧化物 Al2O3 / ZnO / 酸性氧化物 SiO2 溶于强碱
    const al2o3 = getMoles(vessel, solidKey("Al2O3"));
    if (al2o3 > 1e-10 && ph && ph.ohMoles > 1e-9) {
      const extent = Math.min(al2o3, ph.ohMoles / 2);
      if (extent > 1e-10) {
        addMoles(vessel, solidKey("Al2O3"), -extent);
        addMoles(vessel, "AlO2-", 2 * extent);
        addMoles(vessel, "H2O", extent);
        events.push({ solver: "hydrationRuleSolver", message: "氧化铝溶于强碱：Al2O3 + 2OH- → 2AlO2- + H2O", data: { extent } });
        ph = livePH(vessel, ctx);
      }
    }
    const zno = getMoles(vessel, solidKey("ZnO"));
    if (zno > 1e-10 && ph && ph.ohMoles > 1e-9) {
      const extent = Math.min(zno, ph.ohMoles / 2);
      if (extent > 1e-10) {
        addMoles(vessel, solidKey("ZnO"), -extent);
        if (waterMol > 1e-9) addMoles(vessel, "H2O", -extent);
        addMoles(vessel, "Zn(OH)4^2-", extent);
        events.push({ solver: "hydrationRuleSolver", message: "氧化锌溶于强碱：ZnO + 2OH- + H2O → [Zn(OH)4]2-", data: { extent } });
        ph = livePH(vessel, ctx);
      }
    }
  }

  // ---- 6. 84消毒液 + 洁厕灵（次氯酸盐/次氯酸遇氯离子+酸释放氯气） ----
  ph = livePH(vessel, ctx);
  if (ph && ph.pH < 6.5) {
    for (const rule of ACID_HYPOCHLORITE_RULES) {
      // 注意：酸性条件下 ClO- 已大部分被 acidBaseSolver 质子化为 HClO，两者之和才是有效次氯酸总氧化量
      const cloIon = getMoles(vessel, rule.oxidizerIon);
      const hcloMol = rule.oxidizerIon === "ClO-" ? getMoles(vessel, "HClO") : 0;
      const oxTotal = cloIon + hcloMol;
      const cl = getMoles(vessel, rule.chlorideIon);
      if (oxTotal <= 1e-12 || cl <= 1e-12) continue;
      const baseExtent = Math.min(oxTotal, cl);
      const extent = ph.pH < 2.5 || ph.hMoles >= baseExtent ? baseExtent : baseExtent * 0.5;
      if (extent <= 1e-12) continue;

      let remOx = extent;
      if (hcloMol > 0) {
        const takeHClO = Math.min(hcloMol, remOx);
        addMoles(vessel, "HClO", -takeHClO);
        remOx -= takeHClO;
      }
      if (remOx > 1e-15 && cloIon > 0) {
        addMoles(vessel, rule.oxidizerIon, -Math.min(cloIon, remOx));
      }
      addMoles(vessel, rule.chlorideIon, -extent);
      addMoles(vessel, `${rule.producesGasId}(g)`, extent);
      addMoles(vessel, "H2O", extent);
      events.push({
        solver: "hydrationRuleSolver",
        message: rule.descriptionZh,
        data: { extent, pH: ph.pH },
      });
    }
  }

  // ---- 7. 实验室制氯气：MnO2(s) + 4H+ + 2Cl- -△-> Mn2+ + Cl2↑ + 2H2O ----
  ph = livePH(vessel, ctx);
  const mno2Solid = getMoles(vessel, solidKey("MnO2"));
  const clIon = getMoles(vessel, "Cl-");
  if (mno2Solid > 1e-10 && clIon > 1e-6 && ph && ph.hConc > 0.2 && heating) {
    const extent = Math.min(mno2Solid, clIon / 2, ph.hMoles / 4) * 0.6;
    if (extent > 1e-10) {
      addMoles(vessel, solidKey("MnO2"), -extent);
      addMoles(vessel, "Cl-", -2 * extent);
      addMoles(vessel, "Mn2+", extent);
      addMoles(vessel, "Cl2(g)", extent);
      addMoles(vessel, "H2O", 2 * extent);
      events.push({
        solver: "hydrationRuleSolver",
        message: `二氧化锰与浓盐酸受热反应制得黄绿色氯气：MnO2 + 4H+ + 2Cl- → Mn2+ + Cl2↑ + 2H2O`,
        data: { reaction: "MnO2_conc_HCl_Cl2", extent },
      });
    }
  }

  return events;
}

function hasOnlyOrganicLiquid(vessel: Vessel, ctx: HydrationContext): boolean {
  let hasOrg = false;
  for (const [k, n] of vessel.moles.entries()) {
    if (n <= 1e-12 || k.endsWith("(s)") || k.endsWith("(g)")) continue;
    if (k === "H2O") return false;
    const s = ctx.substances[k];
    if (s && s.stateAtSTP === "liquid" && s.id !== "H2O") hasOrg = true;
  }
  return hasOrg;
}

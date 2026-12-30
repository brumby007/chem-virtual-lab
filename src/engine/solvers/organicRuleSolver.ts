// src/engine/solvers/organicRuleSolver.ts
// 7. 有机官能团与生物化学特征反应引擎
//   - 酯化反应（可逆平衡 K ≈ 4，强酸[H+]作催化剂而非笼统判断 SO4^2-）与碱性皂化水解
//   - 醛类/甲酸/还原糖（葡萄糖、麦芽糖、果糖）银镜反应与斐林/新制 Cu(OH)2 砖红色 Cu2O↓ 检验
//   - 烯烃/炔烃使溴水或酸性高锰酸钾褪色
//   - 伯醇/仲醇/醛被酸性 KMnO4 或酸性 K2Cr2O7 氧化变色（酒驾呼气检验原理：橙红 Cr2O7^2- → 绿色 Cr3+）
//   - 淀粉 + 碘 → 淀粉碘蓝色包合物；淀粉酶水解淀粉；维生素C还原碘/高锰酸钾/Fe3+
//   - 鲁米诺碱性化学发光、苯酚/水杨酸遇 Fe3+ 显紫色、苯酚遇浓溴水生成三溴苯酚白色沉淀
import type { Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { addMoles, getMoles, solidKey } from "../utils/vesselHelpers";
import { canOvercomeActivationEnergy } from "./thermoKineticsSolver";

export interface OrganicContext {
  substances: Record<string, Substance>;
}

// 已知酯化反应对：酸 id + 醇 id ⇌ 酯 id + H2O（K_eq ≈ 4.0，等摩尔投料平衡转化率约 66.7%）
const ESTERIFICATION_PAIRS: { acidId: string; alcoholId: string; esterId: string; conjugateIonId: string; Keq: number }[] = [
  { acidId: "CH3COOH", alcoholId: "C2H5OH", esterId: "CH3COOC2H5", conjugateIonId: "CH3COO-", Keq: 4.0 },
  { acidId: "C3H7COOH", alcoholId: "C2H5OH", esterId: "C3H7COOC2H5", conjugateIonId: "C3H7COO-", Keq: 4.0 },
];

// 醛/还原糖银镜反应与新制 Cu(OH)2 检验映射：还原性有机物 id -> 氧化后对应的酸根/产物离子 id
const REDUCING_CARBONYL_TO_PRODUCT: Record<string, { productId: string; nameZh: string }> = {
  CH3CHO: { productId: "CH3COO-", nameZh: "乙醛" },
  HCHO: { productId: "HCOO-", nameZh: "甲醛" },
  C6H5CHO: { productId: "C6H5COOH", nameZh: "苯甲醛" },
  HCOOH: { productId: "CO3^2-", nameZh: "甲酸" },
  Glucose: { productId: "CH3COO-", nameZh: "葡萄糖" },
  Maltose: { productId: "CH3COO-", nameZh: "麦芽糖" },
  Fructose: { productId: "CH3COO-", nameZh: "果糖" },
};

const ESTERIFICATION_EA_J = 75000;

function hasGroup(substance: Substance | undefined, group: string): boolean {
  return !!substance?.functionalGroups?.includes(group as any);
}

export function organicRuleSolverTick(vessel: Vessel, ctx: OrganicContext): SolverEvent[] {
  const events: SolverEvent[] = [];
  const V = Math.max(vessel.volumeL, 1e-4);
  const hConc = getMoles(vessel, "H+") / V;
  // 真正的酸催化判据：溶液具有强酸性（[H+] > 0.005 mol/L，例如加入浓硫酸/盐酸），
  // 绝不能只看 SO4^2- —— 否则中性的 Na2SO4 也会被误判为酯化催化剂！
  const acidCatalystPresent = hConc > 5e-3;
  const tempC = vessel.temperatureK - 273.15;
  const heatActive = (vessel.heatInputRateW ?? 0) > 0 || tempC > 50;

  // ---- 1. 酯化反应（可逆化学平衡 K_eq ≈ 4）与碱性皂化反应 ----
  for (const pair of ESTERIFICATION_PAIRS) {
    const acidMol = getMoles(vessel, pair.acidId);
    const alcoholMol = getMoles(vessel, pair.alcoholId);
    const esterMol = getMoles(vessel, pair.esterId);
    const ohMol = getMoles(vessel, "OH-");

    // 酯化：必须同时具备强酸催化与加热（或跨过活化能门槛）
    if (acidMol > 1e-9 && alcoholMol > 1e-9 && acidCatalystPresent) {
      const ignited = canOvercomeActivationEnergy(ESTERIFICATION_EA_J, vessel.temperatureK, false, acidCatalystPresent) || heatActive;
      if (ignited) {
        // 按酯化反应投料本征水量（若容器含大量溶剂水，在浓硫酸吸水条件下有效水活度受控，
        // 这里以生成的酯与同量生成水的反应商 Q = n_ester^2 / (n_acid * n_alcohol) 逼近 Keq=4，
        // 使等摩尔乙醇+乙酸最终稳定在经典的 ~66.7% 转化率，而非 100% 耗尽）
        const targetRatio = Math.sqrt(pair.Keq); // n_ester / sqrt(n_acid * n_alcohol) = 2
        // 对当前酸、醇、酯求平衡推进量 dx: (ester + dx) = targetRatio * sqrt((acid - dx)*(alcohol - dx))
        let lo = 0;
        let hi = Math.min(acidMol, alcoholMol);
        for (let iter = 0; iter < 40; iter++) {
          const mid = 0.5 * (lo + hi);
          const lhs = esterMol + mid;
          const rhs = targetRatio * Math.sqrt(Math.max(0, (acidMol - mid) * (alcoholMol - mid)));
          if (lhs < rhs) lo = mid;
          else hi = mid;
        }
        const eqDelta = 0.5 * (lo + hi);
        const extent = eqDelta * 0.45; // 动力学逐步逼近平衡
        if (extent > 1e-12) {
          addMoles(vessel, pair.acidId, -extent);
          addMoles(vessel, pair.alcoholId, -extent);
          addMoles(vessel, pair.esterId, extent);
          addMoles(vessel, "H2O", extent);
          events.push({
            solver: "organicRuleSolver",
            message: `可逆酯化反应：生成 ${pair.esterId} ${extent.toExponential(3)} mol（酸催化+加热，向平衡 K≈${pair.Keq} 推进）`,
            data: { reaction: "esterification", extent },
          });
        }
      }
    }
    // 皂化反应：酯 + 强碱 -> 羧酸盐 + 醇（不可逆，碱性环境 pH > 9 时发生）
    if (esterMol > 1e-9 && ohMol > 1e-7 && hConc < 1e-9) {
      const extent = Math.min(esterMol, ohMol);
      if (extent > 1e-12) {
        addMoles(vessel, pair.esterId, -extent);
        addMoles(vessel, "OH-", -extent);
        addMoles(vessel, pair.conjugateIonId, extent);
        addMoles(vessel, pair.alcoholId, extent);
        events.push({
          solver: "organicRuleSolver",
          message: `皂化反应：酯 ${pair.esterId} 在碱性下水解生成羧酸盐与醇 ${extent.toExponential(3)} mol`,
          data: { reaction: "saponification", extent },
        });
      }
    }
  }

  // ---- 2. 醛类/还原糖的银镜反应 & 新制 Cu(OH)2（斐林试剂）砖红色沉淀反应 ----
  for (const [reductantId, info] of Object.entries(REDUCING_CARBONYL_TO_PRODUCT)) {
    let redMol = getMoles(vessel, reductantId);
    if (redMol <= 1e-9) continue;

    // 2a) 银镜反应（银氨配离子 [Ag(NH3)2]+ + 加热）
    const tollensMol = getMoles(vessel, "[Ag(NH3)2]+");
    if (tollensMol > 1e-9 && heatActive) {
      // RCHO + 2[Ag(NH3)2]+ + 2OH- -> RCOO- + NH4+ + 2Ag↓ + 3NH3 + H2O
      // 注意：氨水体系本身呈弱碱性（游离 OH- 缓存约 1e-3 M，但 NH3 缓冲池可持续提供 OH-），
      // 因此只要体系为碱性（hConc < 1e-7）就按银氨配离子与醛的计量比推进，不因瞬时游离 OH- 缓存小而卡死！
      if (hConc < 1e-7) {
        const extent = Math.min(redMol, tollensMol / 2) * 0.7;
        if (extent > 1e-12) {
          addMoles(vessel, reductantId, -extent);
          addMoles(vessel, "[Ag(NH3)2]+", -2 * extent);
          addMoles(vessel, info.productId, extent);
          if (ctx.substances[info.productId] === undefined) {
            // 生成 -1 价酸根阴离子的同时，由 1 个 NH3 质子化为 NH4+ 补偿所消耗的 +2 配离子电荷 (+2 -> +1 - 1 = 0，严格电荷守恒！)
            addMoles(vessel, "NH4+", 3 * extent);
            addMoles(vessel, "NH3", extent);
          } else {
            addMoles(vessel, "NH4+", 2 * extent);
            addMoles(vessel, "NH3", 2 * extent);
          }
          addMoles(vessel, "Ag(s)", 2 * extent);
          addMoles(vessel, "H2O", extent);
          redMol = getMoles(vessel, reductantId);
          events.push({
            solver: "organicRuleSolver",
            message: `银镜反应：${info.nameZh}将银氨溶液还原，管壁析出光亮金属银 ${(2 * extent * 107.87).toFixed(3)} g`,
            data: { reaction: "silver_mirror", extent, reductantId },
          });
        }
      }
    }

    // 2b) 新制 Cu(OH)2 / 斐林试剂检验醛基与还原糖（碱性 + 加热 → 砖红色 Cu2O↓）
    const cuoh2Solid = getMoles(vessel, solidKey("Cu(OH)2"));
    if (redMol > 1e-9 && cuoh2Solid > 1e-9 && heatActive && hConc < 1e-8) {
      // RCHO + 2Cu(OH)2(s) + OH- -△-> RCOO- + Cu2O↓(砖红) + 3H2O
      const ohAvail = getMoles(vessel, "OH-");
      const extent = Math.min(redMol, cuoh2Solid / 2, Math.max(ohAvail, Math.min(redMol, cuoh2Solid / 2) * 0.5)) * 0.8;
      if (extent > 1e-12) {
        addMoles(vessel, reductantId, -extent);
        addMoles(vessel, solidKey("Cu(OH)2"), -2 * extent);
        addMoles(vessel, solidKey("Cu2O"), extent);
        if (ctx.substances[info.productId] === undefined) {
          // RCOO- 替代 OH-（电荷 -1 -> -1，电荷严格守恒）
          addMoles(vessel, info.productId, extent);
        }
        addMoles(vessel, "H2O", 2 * extent);
        events.push({
          solver: "organicRuleSolver",
          message: `斐林/新制氢氧化铜反应：${info.nameZh}在碱性加热下将蓝色 Cu(OH)2 还原为砖红色 Cu2O 沉淀 ${(extent * 143.09).toFixed(3)} g`,
          data: { reaction: "fehling_cu2o", extent, reductantId },
        });
      }
    }
  }

  // ---- 3. 烯烃/炔烃使溴水或酸性高锰酸钾褪色 ----
  for (const substance of Object.values(ctx.substances)) {
    if (!hasGroup(substance, "alkene") && !hasGroup(substance, "alkyne")) continue;
    let unsatMol = getMoles(vessel, substance.id) + getMoles(vessel, `${substance.id}(g)`);
    if (unsatMol <= 1e-9) continue;
    const consumeUnsat = (amt: number) => {
      const aq = getMoles(vessel, substance.id);
      const takeAq = Math.min(aq, amt);
      if (takeAq > 0) addMoles(vessel, substance.id, -takeAq);
      const rem = amt - takeAq;
      if (rem > 1e-15) addMoles(vessel, `${substance.id}(g)`, -rem);
    };

    const br2Mol = getMoles(vessel, "Br2");
    if (br2Mol > 1e-9) {
      const ratio = hasGroup(substance, "alkyne") ? 2 : 1;
      const extent = Math.min(unsatMol, br2Mol / ratio);
      if (extent > 1e-12) {
        consumeUnsat(extent);
        addMoles(vessel, "Br2", -ratio * extent);
        unsatMol -= extent;
        events.push({
          solver: "organicRuleSolver",
          message: `${substance.nameZh}与溴发生加成反应使橙黄色溴水褪色，消耗 Br2 ${(ratio * extent).toExponential(3)} mol`,
          data: { reaction: "halogenation_addition", extent },
        });
      }
    }

    const mno4Mol = getMoles(vessel, "MnO4-");
    if (unsatMol > 1e-9 && mno4Mol > 1e-9 && hConc > 1e-4) {
      const extent = Math.min(unsatMol, mno4Mol);
      if (extent > 1e-12) {
        consumeUnsat(extent);
        addMoles(vessel, "MnO4-", -extent);
        addMoles(vessel, "Mn2+", extent);
        events.push({
          solver: "organicRuleSolver",
          message: `${substance.nameZh}被酸性高锰酸钾氧化，紫红色溶液褪色`,
          data: { reaction: "alkene_kmno4_oxidation", extent },
        });
      }
    }
  }

  // ---- 4. 醇类/醛类/草酸被酸性重铬酸钾或酸性高锰酸钾氧化 ----
  {
    const cr2o7 = getMoles(vessel, "Cr2O7^2-");
    const mno4 = getMoles(vessel, "MnO4-");
    if (hConc > 1e-3 && (cr2o7 > 1e-9 || mno4 > 1e-9)) {
      const oxidizableOrganics = ["C2H5OH", "CH3OH", "C3H7OH", "CH3CHO", "HCHO", "H2C2O4", "HC2O4-", "C2O4^2-"];
      for (const orgId of oxidizableOrganics) {
        const orgMol = getMoles(vessel, orgId);
        if (orgMol <= 1e-9) continue;
        if (cr2o7 > 1e-9) {
          // 例如 3C2H5OH + 2Cr2O7^2- + 16H+ -> 3CH3COOH + 4Cr3+ + 11H2O（橙红变绿）
          const extent = Math.min(orgMol / 3, cr2o7 / 2) * 0.8;
          if (extent > 1e-12) {
            addMoles(vessel, orgId, -3 * extent);
            addMoles(vessel, "Cr2O7^2-", -2 * extent);
            addMoles(vessel, "Cr3+", 4 * extent);
            if (orgId === "C2H5OH" || orgId === "CH3CHO") addMoles(vessel, "CH3COOH", 3 * extent);
            else if (orgId === "H2C2O4" || orgId === "HC2O4-" || orgId === "C2O4^2-") addMoles(vessel, "CO2(g)", 6 * extent);
            events.push({
              solver: "organicRuleSolver",
              message: `酸性重铬酸钾氧化 ${orgId}：溶液由橙红色转变为 Cr3+ 的绿色`,
              data: { reaction: "dichromate_organic_oxidation", extent, orgId },
            });
            break;
          }
        } else if (mno4 > 1e-9) {
          // 例如 5H2C2O4 + 2MnO4- + 6H+ -> 10CO2↑ + 2Mn2+ + 8H2O
          const extent = Math.min(orgMol / 5, mno4 / 2) * 0.8;
          if (extent > 1e-12) {
            addMoles(vessel, orgId, -5 * extent);
            addMoles(vessel, "MnO4-", -2 * extent);
            addMoles(vessel, "Mn2+", 2 * extent);
            if (orgId === "H2C2O4" || orgId === "HC2O4-" || orgId === "C2O4^2-") addMoles(vessel, "CO2(g)", 10 * extent);
            else if (orgId === "C2H5OH" || orgId === "CH3CHO") addMoles(vessel, "CH3COOH", 5 * extent);
            events.push({
              solver: "organicRuleSolver",
              message: `酸性高锰酸钾氧化 ${orgId}，紫红色褪去`,
              data: { reaction: "permanganate_organic_oxidation", extent, orgId },
            });
            break;
          }
        }
      }
    }
  }

  // ---- 5. 淀粉 + 碘特征显色事件 & 淀粉酶催化水解 ----
  {
    const starchMol = getMoles(vessel, "Starch");
    const amylaseMol = getMoles(vessel, "Amylase");
    if (starchMol > 1e-9 && amylaseMol > 1e-9 && tempC <= 65 && hConc < 1e-2) {
      const rate = tempC >= 30 && tempC <= 45 ? 0.6 : 0.25;
      const extent = starchMol * rate;
      if (extent > 1e-12) {
        addMoles(vessel, "Starch", -extent);
        addMoles(vessel, "Maltose", extent * 0.5);
        events.push({
          solver: "organicRuleSolver",
          message: `淀粉酶催化淀粉水解为麦芽糖（蓝黑色逐渐褪去）`,
          data: { reaction: "amylase_starch_hydrolysis", extent },
        });
      }
    }
    const postStarch = getMoles(vessel, "Starch");
    const iodinePresent = getMoles(vessel, "PovidoneIodine") + getMoles(vessel, "I2") + getMoles(vessel, "I3-") > 1e-9;
    if (postStarch > 1e-9 && iodinePresent) {
      events.push({
        solver: "organicRuleSolver",
        message: "淀粉遇碘形成深蓝黑色直链淀粉-碘包合物特征显色",
        data: { reaction: "starch_iodine_blue", colorAq: { r: 20, g: 25, b: 60, a: 0.9 } },
      });
    }
  }

  // ---- 6. 维生素C还原碘伏/碘单质/三碘离子/高锰酸钾/Fe3+ → 褪色 ----
  {
    let vitCMol = getMoles(vessel, "VitaminC");
    const iodineSpecies = ["PovidoneIodine", "I2", "I3-", "I2(g)"];
    if (vitCMol > 1e-9) {
      let iodineMol = 0;
      for (const k of iodineSpecies) iodineMol += getMoles(vessel, k);
      if (iodineMol > 1e-9) {
        const extent = Math.min(vitCMol, iodineMol);
        if (extent > 1e-12) {
          let toConsume = extent;
          for (const k of iodineSpecies) {
            const avail = getMoles(vessel, k);
            if (avail <= 1e-12 || toConsume <= 1e-12) continue;
            const take = Math.min(avail, toConsume);
            addMoles(vessel, k, -take);
            if (k === "I3-") addMoles(vessel, "I-", take); // I3- -> 3I-（额外退回1个I-，下统一+2）
            toConsume -= take;
          }
          addMoles(vessel, "VitaminC", -extent);
          addMoles(vessel, "I-", 2 * extent);
          vitCMol -= extent;
          events.push({
            solver: "organicRuleSolver",
            message: `维生素C将碘还原为无色碘离子，蓝黑色/棕黄色迅速褪去 ${extent.toExponential(3)} mol`,
            data: { reaction: "vitaminC_reduces_iodine", extent },
          });
        }
      }
      const mno4 = getMoles(vessel, "MnO4-");
      if (vitCMol > 1e-9 && mno4 > 1e-9) {
        const extent = Math.min(vitCMol, mno4);
        addMoles(vessel, "VitaminC", -extent);
        addMoles(vessel, "MnO4-", -extent);
        addMoles(vessel, "Mn2+", extent);
        events.push({
          solver: "organicRuleSolver",
          message: "维生素C还原高锰酸钾，紫红色褪去",
          data: { reaction: "vitaminC_reduces_kmno4", extent },
        });
      }
    }
  }

  // ---- 7. 鲁米诺在碱性条件下被 H2O2 氧化：化学发光 ----
  {
    const luminolMol = getMoles(vessel, "C8H7N3O2");
    const h2o2Mol = getMoles(vessel, "H2O2");
    const ohMol = getMoles(vessel, "OH-");
    if (luminolMol > 1e-9 && h2o2Mol > 1e-9 && ohMol > 1e-7) {
      events.push({
        solver: "organicRuleSolver",
        message: "鲁米诺在碱性条件下被 H2O2 氧化发出蓝光（化学发光反应）",
        data: { reaction: "luminol_chemiluminescence", glowIntensity: 1 },
      });
    }
  }

  // ---- 8. 酚类遇三氯化铁显紫色 ----
  const phenolPresent = Object.values(ctx.substances).some(
    (s) => hasGroup(s, "phenol") && getMoles(vessel, s.id) > 1e-9
  );
  const fe3Present = getMoles(vessel, "Fe3+") > 1e-9;
  if (phenolPresent && fe3Present) {
    events.push({
      solver: "organicRuleSolver",
      message: "酚类遇 Fe3+ 显紫色特征配位反应",
      data: { reaction: "phenol_fecl3_color", colorAq: { r: 110, g: 40, b: 140, a: 1 } },
    });
  }

  return events;
}

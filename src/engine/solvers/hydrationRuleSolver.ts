// src/engine/solvers/hydrationRuleSolver.ts
// 固体/离子遇水（或酸性条件）直接反应的规则表：覆盖"活泼氧化物/过氧化物遇水"
// "碳酸盐遇酸放气""含氯消毒剂遇酸释放氯气"等不属于电子转移(redoxElectroSolver)、
// 也不属于简单互溶(phaseSolver)的一类反应。和 transportSolver 的
// GAS_ABSORPTION_RULES 用同一种"规则表+化学计量数"模式，不是为某个具体物质
// 写死的 if 分支——任何新的"固体+水→"或"遇酸放气"反应都只需要在表里加一行。
import type { Ion, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { addMoles, getMoles, solidKey } from "../utils/vesselHelpers";
import { solveExactPH } from "./acidBaseSolver";

export interface HydrationContext {
  substances: Record<string, Substance>;
  ions?: Record<string, Ion>;
}

interface HydrationRule {
  /** 触发该反应的固体反应物 id（始终以 `${id}(s)` 固相键读写） */
  solidReactantId: string;
  solidStoich: number;
  /** 消耗的水 (H2O，液态字面摩尔数) 化学计量数 */
  waterStoich: number;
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
  // 无水CuSO4遇水变蓝不需要在这里单独写一条规则：它的 Substance 定义本身带有
  // solubilityCurve + 强电解质dissociation，phaseSolver 会按"有水才溶解
  // +溶解即解离成离子"的通用逻辑自动处理——这正是本模块想要的"举一反三"，
  // 能通用解决就不要为单个物质重复写规则。
  {
    solidReactantId: "TiCl4", solidStoich: 1, waterStoich: 2,
    produces: [{ id: "TiO2", stoich: 1, isSolid: true }, { id: "H+", stoich: 4 }, { id: "Cl-", stoich: 4 }],
    descriptionZh: "TiCl4剧烈水解生成白烟(TiO2)：TiCl4 + 2H2O → TiO2↓ + 4HCl",
  },
];

/**
 * 固体碳酸盐/亚硫酸盐等遇酸分解放气规则：
 * 反应消耗物质量由当前真实游离 H+ 摩尔数（由酸碱电荷守恒实时求解）限制。
 */
interface AcidSolidGasRule {
  solidReactantId: string;
  solidStoich: number;
  hplusStoich: number;
  produces: { id: string; stoich: number; isGas?: boolean }[];
  descriptionZh: string;
}

const ACID_SOLID_GAS_RULES: AcidSolidGasRule[] = [
  {
    solidReactantId: "CaCO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Ca2+", stoich: 1 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "大理石遇稀盐酸剧烈起泡：CaCO3 + 2H+ → Ca2+ + CO2↑ + H2O",
  },
  {
    solidReactantId: "Na2CO3", solidStoich: 1, hplusStoich: 2,
    produces: [{ id: "Na+", stoich: 2 }, { id: "CO2", stoich: 1, isGas: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "纯碱遇酸放出CO2：CO3^2- + 2H+ → CO2↑ + H2O",
  },
];

/**
 * 次氯酸盐遇酸释放氯气（84消毒液 + 洁厕灵）：
 * 以"溶液呈酸性 + ClO-/Cl- 同时在场"为触发条件；
 * 洁净条件下（大量游离 H+）按 ClO- 限量耗尽，否则按 1:1 限量的一半推进（酸不足的简化近似）。
 */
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

function livePH(vessel: Vessel, ctx: HydrationContext): { pH: number; hMoles: number } | null {
  if (!ctx.ions) return null;
  const res = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
  const V = Math.max(vessel.volumeL, 1e-9);
  return { pH: res.pH, hMoles: res.Hplus * V };
}

export function hydrationRuleSolverTick(vessel: Vessel, ctx: HydrationContext): SolverEvent[] {
  const events: SolverEvent[] = [];
  const waterMol = getMoles(vessel, "H2O");
  if (waterMol <= 1e-10) return events; // 无水(空容器/液体石蜡等非水介质)：绝不反应，完全稳定

  // ---- 1. 固体遇水直接反应 ----
  for (const rule of HYDRATION_RULES) {
    const solidMol = getMoles(vessel, solidKey(rule.solidReactantId));
    if (solidMol <= 1e-12) continue;
    const maxBySolid = solidMol / rule.solidStoich;
    const maxByWater = getMoles(vessel, "H2O") / rule.waterStoich;
    const extent = Math.min(maxBySolid, maxByWater);
    if (extent <= 1e-12) continue;

    addMoles(vessel, solidKey(rule.solidReactantId), -extent * rule.solidStoich);
    addMoles(vessel, "H2O", -extent * rule.waterStoich);
    for (const p of rule.produces) {
      const key = p.isSolid ? solidKey(p.id) : p.isGas ? `${p.id}(g)` : p.id;
      addMoles(vessel, key, extent * p.stoich);
    }
    events.push({ solver: "hydrationRuleSolver", message: rule.descriptionZh, data: { extent } });
  }

  // ---- 2. 碳酸盐遇酸分解放气（live pH 实时计算可用 H+） ----
  const needAcid = ACID_SOLID_GAS_RULES.some((r) => getMoles(vessel, solidKey(r.solidReactantId)) > 1e-12);
  const ph = needAcid || ACID_HYPOCHLORITE_RULES.some((r) => getMoles(vessel, r.oxidizerIon) > 1e-12 && getMoles(vessel, r.chlorideIon) > 1e-12)
    ? livePH(vessel, ctx)
    : null;

  if (ph && ph.hMoles > 1e-9) {
    for (const rule of ACID_SOLID_GAS_RULES) {
      const solidMol = getMoles(vessel, solidKey(rule.solidReactantId));
      if (solidMol <= 1e-12) continue;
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
    }
  }

  // ---- 3. 84消毒液 + 洁厕灵（次氯酸盐遇酸释放氯气） ----
  if (ph && ph.pH < 6.5) {
    for (const rule of ACID_HYPOCHLORITE_RULES) {
      const ox = getMoles(vessel, rule.oxidizerIon);
      const cl = getMoles(vessel, rule.chlorideIon);
      if (ox <= 1e-12 || cl <= 1e-12) continue;
      const baseExtent = Math.min(ox, cl);
      // 极强酸性（H+ 充足）时按限量全反应；弱酸性（如 HClO 弱酸体系）按酸碱当量的一半推进
      const extent = ph.pH < 1.5 || ph.hMoles >= 2 * baseExtent ? baseExtent : baseExtent * 0.5;
      if (extent <= 1e-12) continue;
      addMoles(vessel, rule.oxidizerIon, -extent);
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

  return events;
}

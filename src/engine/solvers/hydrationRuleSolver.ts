// src/engine/solvers/hydrationRuleSolver.ts
// 固体遇水直接反应的规则表：覆盖"活泼氧化物/过氧化物遇水""无水盐吸水变色""
// 强路易斯酸遇湿空气/水剧烈水解"等不属于电子转移(redoxElectroSolver)、
// 也不属于简单互溶(phaseSolver)的一类反应。和 transportSolver 的
// GAS_ABSORPTION_RULES 用同一种"规则表+化学计量数"模式，不是为某个具体物质
// 写死的 if 分支——任何新的"固体+水→"反应都只需要在表里加一行。
import type { Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { addMoles, getMoles, solidKey } from "../utils/vesselHelpers";

export interface HydrationContext {
  substances: Record<string, Substance>;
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
  // solubilityCurve + 强电解质dissociation，phaseSolver 修复后会按"有水才溶解
  // +溶解即解离成离子"的通用逻辑自动处理——这正是本模块想要的"举一反三"，
  // 能通用解决就不要为单个物质重复写规则。
  {
    solidReactantId: "TiCl4", solidStoich: 1, waterStoich: 2,
    produces: [{ id: "TiO2", stoich: 1, isSolid: true }, { id: "H+", stoich: 4 }, { id: "Cl-", stoich: 4 }],
    descriptionZh: "TiCl4剧烈水解生成白烟(TiO2)：TiCl4 + 2H2O → TiO2↓ + 4HCl",
  },
];

export function hydrationRuleSolverTick(vessel: Vessel, _ctx: HydrationContext): SolverEvent[] {
  const events: SolverEvent[] = [];
  const waterMol = getMoles(vessel, "H2O");
  if (waterMol <= 1e-10) return events; // 无水(空容器/液体石蜡等非水介质)：绝不反应，完全稳定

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
  return events;
}

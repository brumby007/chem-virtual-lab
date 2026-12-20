// src/engine/solvers/transportSolver.ts
// 跨容器实时传质求解器：按装置拓扑图(apparatusGraph)结算气体导流/洗气吸收、
// 重力滴加两类跨容器物质流动。电化学盐桥/蒸馏冷凝的跨容器耦合本版暂未实现，
// 留待下一轮（数据接口已在 apparatusGraph.ts 中预留）。
//
// 简化说明（请知悉）：
//   - 气体导流没有做成严格的"压差驱动的流体力学"模型，而是：只要存在一条
//     gas_tube 连接，上游容器里的气体就按一个与连接管"导通系数"成正比的
//     比例，每个 Tick 持续流向下游——更多气体生成 ⇒ 流速更快，定性上符合
//     "压差越大流速越快"的直觉，但不是逐帧求解真实的 PV=nRT 压差方程。
//   - 倒吸演示：用"上游温度相比上一次采样下降 + 当前气体量很低"近似代表
//     "降温减压"，不是真正对每条连接单独解 Clapeyron 方程。
import type { Vessel, SolverEvent, SafetyIncident } from "../../types/chemistry";
import type { ApparatusConnection } from "../apparatusGraph";
import { getApparatusDef } from "../../data/apparatusDefinitions";

const GAS_TUBE_CONDUCTANCE = 0.5; // 每个 Tick 上游气体通过导管流向下游的比例

// ---------------------------------------------------------------------------
// 洗气吸收规则表（气体通入液体后与现有溶质发生的已知反应，示例库内置3条，
// 结构上可按同样模式继续追加）
// ---------------------------------------------------------------------------
interface GasAbsorptionRule {
  gasId: string;
  /** 该反应除气体外还需要消耗的其余反应物（离子/分子），数值为化学计量数 */
  requiredReactants: { id: string; stoich: number }[];
  gasStoich: number;
  produces: { id: string; stoich: number; isSolid?: boolean }[];
  descriptionZh: string;
}

const GAS_ABSORPTION_RULES: GasAbsorptionRule[] = [
  {
    gasId: "CO2", requiredReactants: [{ id: "Ca2+", stoich: 1 }, { id: "OH-", stoich: 2 }], gasStoich: 1,
    produces: [{ id: "CaCO3", stoich: 1, isSolid: true }, { id: "H2O", stoich: 1 }],
    descriptionZh: "CO2 通入澄清石灰水：CO2 + Ca2+ + 2OH- → CaCO3↓ + H2O，溶液立即变浑浊",
  },
  {
    gasId: "CO2", requiredReactants: [{ id: "OH-", stoich: 2 }], gasStoich: 1,
    produces: [{ id: "CO3^2-", stoich: 1 }, { id: "H2O", stoich: 1 }],
    descriptionZh: "CO2 通入NaOH溶液：CO2 + 2OH- → CO3^2- + H2O（尾气吸收）",
  },
  {
    gasId: "Cl2", requiredReactants: [{ id: "OH-", stoich: 2 }], gasStoich: 1,
    produces: [{ id: "Cl-", stoich: 1 }, { id: "ClO-", stoich: 1 }, { id: "H2O", stoich: 1 }],
    descriptionZh: "Cl2 通入NaOH溶液：Cl2 + 2OH- → Cl- + ClO- + H2O（尾气吸收，防止氯气逸出中毒）",
  },
];

function getMol(vessel: Vessel, key: string): number {
  return vessel.moles.get(key) ?? 0;
}
function addMol(vessel: Vessel, key: string, delta: number): void {
  const next = (vessel.moles.get(key) ?? 0) + delta;
  if (next <= 1e-15) vessel.moles.delete(key);
  else vessel.moles.set(key, next);
}

/** 气体鼓泡进入下游容器：若命中吸收规则则直接反应掉，否则作为普通逸出气体累积 */
function absorbOrAccumulateGas(vessel: Vessel, gasId: string, gasMol: number, events: SolverEvent[]): void {
  for (const rule of GAS_ABSORPTION_RULES) {
    if (rule.gasId !== gasId) continue;
    let maxByLiquid = Infinity;
    for (const r of rule.requiredReactants) {
      maxByLiquid = Math.min(maxByLiquid, getMol(vessel, r.id) / r.stoich);
    }
    const maxByGas = gasMol / rule.gasStoich;
    const extent = Math.min(maxByLiquid, maxByGas);
    if (extent > 1e-10) {
      for (const r of rule.requiredReactants) addMol(vessel, r.id, -extent * r.stoich);
      for (const p of rule.produces) {
        addMol(vessel, p.isSolid ? `${p.id}(s)` : p.id, extent * p.stoich);
      }
      const consumedGas = extent * rule.gasStoich;
      gasMol -= consumedGas;
      events.push({ solver: "transportSolver", message: rule.descriptionZh, data: { extent } });
    }
    if (gasMol <= 1e-12) return;
  }
  // 未命中任何吸收规则的剩余气体：作为普通气相累积（集气瓶收集/继续向下游逸出）
  addMol(vessel, `${gasId}(g)`, gasMol);
}

export interface TransportResult {
  events: SolverEvent[];
  incidents: SafetyIncident[];
}

export function transportSolverTick(
  vessels: Record<string, Vessel>,
  vesselApparatusIds: Record<string, string>,
  connections: ApparatusConnection[],
  previousTemperatureK: Record<string, number>,
  dtSeconds: number,
  tSeconds: number
): TransportResult {
  const events: SolverEvent[] = [];
  const incidents: SafetyIncident[] = [];

  for (const conn of connections) {
    const from = vessels[conn.fromVesselId];
    const to = vessels[conn.toVesselId];
    if (!from || !to) continue;

    if (conn.kind === "gas_tube") {
      // ---- 倒吸风险检测：上游降温 + 当前气体量很低 + 下游是"长进短出"洗气瓶类(dip_inlet) ----
      const toDef = getApparatusDef(vesselApparatusIds[conn.toVesselId] ?? "beaker");
      const hasDipInlet = toDef.ports.some((p) => p.type === "dip_inlet");
      const prevT = previousTemperatureK[conn.fromVesselId] ?? from.temperatureK;
      const cooling = from.temperatureK < prevT - 1;
      let fromGasTotal = 0;
      for (const key of from.moles.keys()) if (key.endsWith("(g)")) fromGasTotal += from.moles.get(key) ?? 0;
      if (hasDipInlet && cooling && (from.heatInputRateW ?? 0) <= 0 && fromGasTotal < 1e-4 && to.volumeL > 0.02) {
        const backflowVolume = Math.min(to.volumeL * 0.08, 0.02);
        const fraction = backflowVolume / Math.max(to.volumeL, 1e-9);
        for (const [key, n] of Array.from(to.moles.entries())) {
          const moved = n * fraction;
          if (moved <= 0) continue;
          to.moles.set(key, n - moved);
          addMol(from, key, moved);
        }
        to.volumeL = Math.max(to.volumeL - backflowVolume, 1e-6);
        from.volumeL += backflowVolume;
        incidents.push({
          tSeconds,
          type: "bumping",
          description:
            "检测到倒吸风险：上游容器降温减压，下游洗气瓶中的液体已沿导管被倒吸回流！" +
            "正确操作应为：实验结束时先撤去导管，再熄灭热源，避免装置内外压差把液体倒吸回热的容器中引发炸裂。",
          severity: 3,
        });
        continue; // 本 Tick 该连接已处理倒吸，暂停正常气体导流
      }

      // ---- 正常气体导流 ----
      for (const [key, n] of Array.from(from.moles.entries())) {
        if (!key.endsWith("(g)") || n <= 1e-12) continue;
        const gasId = key.slice(0, -3);
        const moved = n * GAS_TUBE_CONDUCTANCE;
        if (moved <= 1e-12) continue;
        addMol(from, key, -moved);
        if (hasDipInlet) {
          absorbOrAccumulateGas(to, gasId, moved, events);
        } else {
          addMol(to, key, moved);
        }
      }
    } else if (conn.kind === "liquid_drip") {
      if (conn.valveOpenPercent <= 0) continue;
      const openFrac = conn.valveOpenPercent / 100;
      const perTickFraction = (conn.dripMode === "stream" ? 0.12 : 0.012) * openFrac;
      if (perTickFraction <= 0) continue;
      let anyMoved = false;
      for (const [key, n] of Array.from(from.moles.entries())) {
        const moved = n * perTickFraction;
        if (moved <= 1e-14) continue;
        from.moles.set(key, n - moved);
        addMol(to, key, moved);
        anyMoved = true;
      }
      if (anyMoved) {
        const movedVol = from.volumeL * perTickFraction;
        from.volumeL = Math.max(from.volumeL - movedVol, 1e-6);
        to.volumeL += movedVol;
      }
    }
  }

  return { events, incidents };
}

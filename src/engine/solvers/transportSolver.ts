// src/engine/solvers/transportSolver.ts
// 跨容器实时传质求解器：按装置拓扑图(apparatusGraph)结算气体导流/洗气吸收/冷凝收集、
// 重力滴加/分液放液、以及盐桥导通的电化学传质。电化学原电池与蒸馏冷凝在本版已接入。
//
// 简化说明（请知悉）：
//   - 气体导流没有做成严格的"压差驱动的流体力学"模型，而是：只要存在一条
//     gas_tube 连接，上游容器里的气体就按一个与连接管"导通系数"成正比的
//     比例，每个 Tick 持续流向下游——更多气体生成 ⇒ 流速更快，定性上符合
//     "压差越大流速越快"的直觉，但不是逐帧求解真实的 PV=nRT 压差方程。
//   - 冷凝：可凝聚蒸气(H2O/C2H5OH 等 stateAtSTP=liquid 的气体)进入无浸入导管的
//     接收容器时直接冷凝为液相并计入体积；不凝气(CO2/O2/H2/Cl2)作为气相累积。
//   - 倒吸演示：用"上游温度相比上一次采样下降 + 当前气体量很低"近似代表
//     "降温减压"，不是真正对每条连接单独解 Clapeyron 方程。
import type { Vessel, SolverEvent, SafetyIncident } from "../../types/chemistry";
import type { ApparatusConnection } from "../apparatusGraph";
import { getApparatusDef } from "../../data/apparatusDefinitions";
import { SUBSTANCES_V2 } from "../../data/substances/merged";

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

/** 该气体是否属于可冷凝蒸气（标态为液体或水/乙醇等常见挥发性溶剂） */
function isCondensableVapor(gasId: string): boolean {
  const s = SUBSTANCES_V2[gasId];
  if (!s) return gasId === "H2O";
  return s.stateAtSTP === "liquid";
}

/** 气相在接收容器(无浸入导管)中冷凝为液体，并增加接收容器液相体积 */
function condenseVaporTo(vessel: Vessel, gasId: string, mol: number): void {
  addMol(vessel, gasId, mol);
  const s = SUBSTANCES_V2[gasId];
  const M = s?.molarMass ?? 18.015;
  const dens = s?.density && s.density > 0 ? s.density : 1.0;
  vessel.volumeL += (mol * M) / (dens * 1000);
}

interface MetalRedoxPair {
  metalId: string;
  ionId: string;
  E0: number;
  electrons: number;
  ionStoich: number;
  metalStoich: number;
}

/** 从物质库半反应中解析金属/金属离子电对 */
function collectMetalRedoxPairs(): MetalRedoxPair[] {
  const pairs: MetalRedoxPair[] = [];
  for (const substance of Object.values(SUBSTANCES_V2)) {
    if (!substance.redoxHalfReactions) continue;
    for (const half of substance.redoxHalfReactions) {
      const metalSide = half.reducedSide.find((p) => SUBSTANCES_V2[p.ionId]?.category === "metal");
      if (!metalSide) continue;
      const ionSide = half.oxidizedSide.find((p) => (SUBSTANCES_V2[p.ionId]?.category === "metal") === false);
      if (!ionSide) continue;
      if (pairs.some((p) => p.metalId === metalSide.ionId && p.ionId === ionSide.ionId)) continue;
      pairs.push({
        metalId: metalSide.ionId,
        ionId: ionSide.ionId,
        E0: half.E0,
        electrons: half.electrons,
        ionStoich: ionSide.stoichiometry,
        metalStoich: metalSide.stoichiometry,
      });
    }
  }
  return pairs;
}

/** 盐桥导通的原电池反应：较活泼金属(低E0)在负极氧化，较不活泼金属离子在正极析出 */
function galvanicSaltBridgeTick(
  from: Vessel,
  to: Vessel,
  events: SolverEvent[]
): void {
  const pairs = collectMetalRedoxPairs();
  const anodeCands: { vessel: Vessel; pair: MetalRedoxPair }[] = [];
  const cathodeCands: { vessel: Vessel; pair: MetalRedoxPair }[] = [];
  for (const p of pairs) {
    if (getMol(from, `${p.metalId}(s)`) > 1e-10) anodeCands.push({ vessel: from, pair: p });
    if (getMol(to, `${p.metalId}(s)`) > 1e-10) anodeCands.push({ vessel: to, pair: p });
    if (getMol(from, p.ionId) > 1e-10) cathodeCands.push({ vessel: from, pair: p });
    if (getMol(to, p.ionId) > 1e-10) cathodeCands.push({ vessel: to, pair: p });
  }
  // 负极（较活泼金属，低 E0）与正极（另一容器中高 E0 金属离子）跨盐桥配对
  let best: { anode: (typeof anodeCands)[number]; cathode: (typeof cathodeCands)[number]; dE: number } | null = null;
  for (const a of anodeCands) {
    for (const c of cathodeCands) {
      if (a.vessel === c.vessel) continue;
      if (c.pair.metalId === a.pair.metalId) continue;
      const dE = c.pair.E0 - a.pair.E0;
      if (dE <= 0.02) continue;
      if (!best || dE > best.dE) best = { anode: a, cathode: c, dE };
    }
  }
  if (!best) return;
  const { anode, cathode } = best;

  const anodeMetalMol = getMol(anode.vessel, `${anode.pair.metalId}(s)`) / anode.pair.metalStoich;
  const cathodeIonMol = getMol(cathode.vessel, cathode.pair.ionId) / cathode.pair.ionStoich;
  const extentMax = Math.min(anodeMetalMol, cathodeIonMol);
  // 每个 Tick 推进 10% 限量，保证原电池缓慢持续放电
  const extent = extentMax * 0.1;
  if (extent <= 1e-12) return;

  // 负极（氧化）：M(s) - ne- → M^n+
  addMol(anode.vessel, `${anode.pair.metalId}(s)`, -extent * anode.pair.metalStoich);
  addMol(anode.vessel, anode.pair.ionId, extent * anode.pair.ionStoich);
  // 正极（还原）：M'^n+ + ne- → M'(s)
  addMol(cathode.vessel, cathode.pair.ionId, -extent * cathode.pair.ionStoich);
  addMol(cathode.vessel, `${cathode.pair.metalId}(s)`, extent * cathode.pair.metalStoich);

  // 盐桥离子迁移：从正极液向负极液补充等当量阴离子，维持两杯溶液电中性
  let chargeNeeded = extent * anode.pair.electrons;
  const candidateAnions = Array.from(cathode.vessel.moles.entries())
    .filter(([key, n]) => {
      if (n <= 1e-12 || key.endsWith("(s)") || key.endsWith("(g)")) return false;
      if (key === "H+" || key === "OH-") return false;
      return key.endsWith("2-") || key.endsWith("3-") || key.endsWith("-");
    })
    .sort((a, b) => b[1] - a[1]);
  for (const [key, n] of candidateAnions) {
    if (chargeNeeded <= 1e-15) break;
    const z = key.endsWith("3-") ? 3 : key.endsWith("2-") ? 2 : 1;
    const take = Math.min(n, chargeNeeded / z);
    if (take <= 1e-12) continue;
    addMol(cathode.vessel, key, -take);
    addMol(anode.vessel, key, take);
    chargeNeeded -= take * z;
  }

  const voltage = Math.abs(cathode.pair.E0 - anode.pair.E0);
  events.push({
    solver: "transportSolver",
    message: `盐桥导通原电池反应：负极 ${anode.pair.metalId}(s) 氧化溶解，正极 ${cathode.pair.ionId} 还原析出 ${cathode.pair.metalId}(s)，电动势约 ${voltage.toFixed(2)} V`,
    data: { extent, voltage, anodeMetal: anode.pair.metalId, cathodeMetal: cathode.pair.metalId },
  });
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
          if (key.endsWith("(s)") || key.endsWith("(g)")) continue; // 只倒吸液相，不把沉淀/气体倒回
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
        } else if (isCondensableVapor(gasId)) {
          // 无浸入导管的接收端（如蒸馏冷凝接收瓶）：可凝蒸气冷凝成馏分液体
          condenseVaporTo(to, gasId, moved);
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

      if (from.layers.length > 0) {
        // 分液漏斗等已分层的容器：从底部活塞放液时严格只放最下层液相，上层须待下层放尽后才流出
        const bottom = from.layers[0];
        const bottomVolBefore = Math.max(bottom.volumeL, 0);
        let bottomRemain = 0;
        for (const [key, n] of Array.from(bottom.moles.entries())) {
          if (n <= 1e-14) continue;
          const moved = n * perTickFraction;
          if (moved <= 1e-14) continue;
          bottom.moles.set(key, n - moved);
          addMol(from, key, -moved);
          addMol(to, key, moved);
          anyMoved = true;
          bottomRemain += n - moved;
        }
        if (anyMoved) {
          const movedVol = bottomVolBefore * perTickFraction;
          bottom.volumeL = Math.max(bottom.volumeL - movedVol, 0);
          from.volumeL = Math.max(from.volumeL - movedVol, 1e-6);
          to.volumeL += movedVol;
          // 下层已排尽：移除该层，下一 Tick 自动轮到上一层
          if (bottomRemain <= 1e-12) from.layers.shift();
        }
      } else {
        // 普通滴加：只允许液相/溶液中的分子与离子通过，悬浮固体沉淀与气体被截留（过滤原理）
        for (const [key, n] of Array.from(from.moles.entries())) {
          if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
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
    } else if (conn.kind === "salt_bridge") {
      if (conn.valveOpenPercent <= 0) continue;
      galvanicSaltBridgeTick(from, to, events);
    }
  }

  return { events, incidents };
}

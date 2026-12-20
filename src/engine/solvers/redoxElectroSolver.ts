// src/engine/solvers/redoxElectroSolver.ts
// 5. 氧化还原与电化学引擎
// —— 比较所有在场半反应的能斯特校正电势，ΔE>0 则配平电子并按速率推进；
//    支持电解模式（法拉第定律）与原电池电压读数（能斯特方程）。
import type { RedoxHalfReaction, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { FARADAY, nernstPotential, clamp } from "../utils/math";
import { addMoles, getConcentration, getMoles, solidKey, gasKey } from "../utils/vesselHelpers";

export interface RedoxContext {
  substances: Record<string, Substance>;
}

/** 纯金属单质（如 Zn/Cu/Ag/Fe）始终以固体形式参与氧化还原（电极反应），
 *  读写其摩尔数时应映射到 `${id}(s)` 固相键，而非字面 id。 */
function isMetal(id: string, ctx: RedoxContext): boolean {
  return ctx.substances[id]?.category === "metal";
}
function isGasLike(id: string, ctx: RedoxContext): boolean {
  const s = ctx.substances[id];
  return !!s && (s.category === "gas" || s.stateAtSTP === "gas");
}
function speciesKey(id: string, ctx: RedoxContext): string {
  if (isMetal(id, ctx)) return solidKey(id);
  // 气体产物(如水被还原生成的H2、电解阳极生成的O2)按引擎统一约定用 `${id}(g)` 键
  if (isGasLike(id, ctx)) return gasKey(id);
  return id;
}
/** 读取某物种的总有效摩尔数：气体同时兼容"溶解态字面量"(如通入水中的 Cl2)与气相 (g) */
function getSpeciesMoles(vessel: Vessel, id: string, ctx: RedoxContext): number {
  if (isMetal(id, ctx)) return getMoles(vessel, solidKey(id));
  if (isGasLike(id, ctx)) return getMoles(vessel, id) + getMoles(vessel, gasKey(id));
  return getMoles(vessel, id);
}
function addSpeciesMoles(vessel: Vessel, id: string, delta: number, ctx: RedoxContext): void {
  if (isMetal(id, ctx)) {
    addMoles(vessel, solidKey(id), delta);
    return;
  }
  if (isGasLike(id, ctx)) {
    // 已存在溶解态字面量（如氯水 Cl2）时在原形态上增减；否则写入气相 (g)
    const target = vessel.moles.has(id) ? id : gasKey(id);
    addMoles(vessel, target, delta);
    return;
  }
  addMoles(vessel, id, delta);
}

interface ActiveHalfReaction {
  half: RedoxHalfReaction;
  substanceId: string;
  adjustedE: number;
  oxMol: number; // 氧化型一侧当前最多可提供的反应摩尔数（按化学计量归一）
  redMol: number; // 还原型一侧当前最多可提供的反应摩尔数（按化学计量归一）
}

function computeSideMol(
  vessel: Vessel,
  side: { ionId: string; stoichiometry: number }[],
  ctx: RedoxContext
): number {
  if (side.length === 0) return 0;
  let m = Infinity;
  for (const p of side) {
    m = Math.min(m, getSpeciesMoles(vessel, p.ionId, ctx) / Math.max(p.stoichiometry, 1e-9));
  }
  return Number.isFinite(m) ? m : 0;
}

function collectActiveHalfReactions(
  vessel: Vessel,
  ctx: RedoxContext,
  Hplus: number
): ActiveHalfReaction[] {
  const active: ActiveHalfReaction[] = [];
  const seen = new Set<string>();
  for (const substance of Object.values(ctx.substances)) {
    if (!substance.redoxHalfReactions) continue;
    for (const half of substance.redoxHalfReactions) {
      // 同一氧化还原电对可能在多个物质条目上重复登记（如 Cu 与 CuSO4），按电对去重
      const pairKey = `${half.oxidizedSide.map((p) => `${p.ionId}:${p.stoichiometry}`).join("+")}=>${half.reducedSide.map((p) => `${p.ionId}:${p.stoichiometry}`).join("+")}`;
      if (seen.has(pairKey)) continue;
      const oxMol = computeSideMol(vessel, half.oxidizedSide, ctx);
      const redMol = computeSideMol(vessel, half.reducedSide, ctx);
      // 只要氧化型或还原型任意一侧存在，该半反应就可能作为"氧化剂"或"还原剂"参与配对。
      if (oxMol <= 1e-12 && redMol <= 1e-12) continue;
      seen.add(pairKey);

      const oxConc = Math.max(oxMol / Math.max(vessel.volumeL, 1e-9), 0);
      const redConc = Math.max(redMol / Math.max(vessel.volumeL, 1e-9), 0);
      const redC = redConc > 0 ? redConc : 1e-6;
      const oxC = oxConc > 0 ? oxConc : 1e-6;
      let Q = redC / oxC;
      if (half.medium === "acidic" && half.protonsConsumed) {
        Q = Q / Math.pow(Math.max(Hplus, 1e-14), half.protonsConsumed);
      }
      const adjustedE = nernstPotential(half.E0, half.electrons, vessel.temperatureK, Q);
      active.push({ half, substanceId: substance.id, adjustedE, oxMol, redMol });
    }
  }
  return active;
}

/** 法拉第定律：n = I*t / (electrons * F)，用于电解模式定量计算析出物质的量 */
export function molesByFaradaysLaw(currentAmps: number, tSeconds: number, electrons: number): number {
  return (currentAmps * tSeconds) / (electrons * FARADAY);
}

/** 原电池电压读数：E_cell = E_cathode(还原电势更高者) - E_anode，均经能斯特方程校正 */
export function computeGalvanicVoltage(
  halfCathode: RedoxHalfReaction,
  cathodeQ: number,
  halfAnode: RedoxHalfReaction,
  anodeQ: number,
  temperatureK: number
): number {
  const Ecathode = nernstPotential(halfCathode.E0, halfCathode.electrons, temperatureK, cathodeQ);
  const Eanode = nernstPotential(halfAnode.E0, halfAnode.electrons, temperatureK, anodeQ);
  return Ecathode - Eanode;
}

export function redoxElectroSolverTick(vessel: Vessel, ctx: RedoxContext, dtSeconds: number): SolverEvent[] {
  const events: SolverEvent[] = [];
  const Hplus = getMoles(vessel, "H+") / Math.max(vessel.volumeL, 1e-9) || 1e-7;
  const activeHalfReactions = collectActiveHalfReactions(vessel, ctx, Hplus);

  // ---- 电解模式（外接电源强制电解） ----
  if (vessel.appliedVoltage !== undefined && vessel.appliedVoltage > 0) {
    const assumedCurrentA = clamp(vessel.appliedVoltage * 0.5, 0, 5); // 简化：电流与电压近似正比（示意性欧姆假设）
    // 阴极：选取在场且氧化型有量、E0 最高（最易被还原）的氧化型物种
    const cathodeCandidate = activeHalfReactions
      .filter((a) => a.oxMol > 1e-12)
      .sort((a, b) => b.half.E0 - a.half.E0)[0];
    if (cathodeCandidate) {
      const n = Math.min(molesByFaradaysLaw(assumedCurrentA, dtSeconds, cathodeCandidate.half.electrons), cathodeCandidate.oxMol);
      if (n > 1e-15) {
        for (const p of cathodeCandidate.half.oxidizedSide) addSpeciesMoles(vessel, p.ionId, -p.stoichiometry * n, ctx);
        for (const p of cathodeCandidate.half.reducedSide) addSpeciesMoles(vessel, p.ionId, p.stoichiometry * n, ctx);
        events.push({
          solver: "redoxElectroSolver",
          message: `电解：阴极析出 ${cathodeCandidate.half.reducedSide.map((p) => p.ionId).join(",")} ${n.toFixed(5)} mol`,
          data: { mode: "electrolysis-cathode", mol: n },
        });
      }
    }
    // 阳极：水被氧化为 O2：2H2O → O2↑ + 4H+ + 4e-（法拉第定律 n(O2) = I*t/(4F)）
    const nO2 = molesByFaradaysLaw(assumedCurrentA, dtSeconds, 4);
    if (nO2 > 1e-15) {
      addMoles(vessel, "O2(g)", nO2);
      addMoles(vessel, "H+", 4 * nO2);
      events.push({
        solver: "redoxElectroSolver",
        message: `电解：阳极析出 O2 ${nO2.toFixed(5)} mol`,
        data: { mode: "electrolysis-anode", mol: nO2 },
      });
    }
    return events;
  }

  // ---- 自发氧化还原反应（溶液内两种半反应直接接触） ----
  activeHalfReactions.sort((a, b) => b.adjustedE - a.adjustedE);
  for (let i = 0; i < activeHalfReactions.length; i++) {
    for (let j = activeHalfReactions.length - 1; j > i; j--) {
      const oxidizer = activeHalfReactions[i]; // 电势更高者作为氧化剂(被还原)
      const reducer = activeHalfReactions[j]; // 电势更低者作为还原剂(被氧化)
      if (oxidizer.oxMol <= 1e-12) continue;
      if (reducer.redMol <= 1e-12) continue;
      // 水作氧化剂(2H2O+2e→H2+2OH-)只在极活泼金属(标准电极电势 < -1.5V：Na/K/Ca 等)表面
      // 有显著动力学活性；对 Zn/Fe/Cu 等存在氢过电位与钝化，不直接与中性水反应。
      if (oxidizer.half.id.startsWith("H2O/H2") && reducer.half.E0 > -1.5) continue;
      // 水作为还原剂(被氧化放氧)在常温无外接电源时不发生
      if (reducer.half.id.startsWith("H2O/H2")) continue;
      // 还原型一侧是水(H2O)的氧化还原电对（如 H2O2/H2O、O2/H2O）不能自发把水
      // 氧化成 H2O2/O2：水被氧化需要外接电解（在电解模式中单独处理），
      // 否则 Cl2 等强氧化剂在场时会把大量水"变成"H2O2。
      if (reducer.half.reducedSide.some((p) => p.ionId === "H2O")) continue;
      // 酸中的 H+ 被还原为 H2 需要实际游离氢离子浓度足够高（排除中性/碱性条件下的伪反应）
      if (oxidizer.half.id.startsWith("H+/H2")) {
        if (Hplus < 1e-4) continue;
        if (!oxidizer.half.oxidizedSide.every((p) => getSpeciesMoles(vessel, p.ionId, ctx) > 1e-9)) continue;
      }
      const deltaE = oxidizer.adjustedE - reducer.adjustedE;
      const ACTIVATION_THRESHOLD_V = 0.02;
      if (deltaE <= ACTIVATION_THRESHOLD_V) continue;

      const nElectrons = lcm(oxidizer.half.electrons, reducer.half.electrons);
      const oxidizerUnits = nElectrons / oxidizer.half.electrons;
      const reducerUnits = nElectrons / reducer.half.electrons;

      const maxByOxidizer = oxidizer.oxMol / oxidizerUnits;
      const maxByReducerAsReductant = reducer.redMol / reducerUnits;
      const extent = Math.min(maxByOxidizer, maxByReducerAsReductant);
      if (!(extent > 1e-14)) continue;

      // 动力学：反应速率随 ΔE 增大而加快（简化为一级近似，极限不超过 extent）
      const rateFactor = clamp(deltaE / 1.0, 0, 1);
      const reactMol = Math.min(extent, extent * rateFactor * dtSeconds * 5);

      if (reactMol > 1e-14) {
        // 氧化剂半反应：消耗氧化型，生成还原型
        for (const p of oxidizer.half.oxidizedSide) addSpeciesMoles(vessel, p.ionId, -p.stoichiometry * oxidizerUnits * reactMol, ctx);
        for (const p of oxidizer.half.reducedSide) addSpeciesMoles(vessel, p.ionId, p.stoichiometry * oxidizerUnits * reactMol, ctx);
        // 还原剂半反应：消耗还原型，生成氧化型
        for (const p of reducer.half.reducedSide) addSpeciesMoles(vessel, p.ionId, -p.stoichiometry * reducerUnits * reactMol, ctx);
        for (const p of reducer.half.oxidizedSide) addSpeciesMoles(vessel, p.ionId, p.stoichiometry * reducerUnits * reactMol, ctx);
        if (oxidizer.half.medium === "acidic" && oxidizer.half.protonsConsumed) {
          addMoles(vessel, "H+", -oxidizer.half.protonsConsumed * oxidizerUnits * reactMol);
        }
        events.push({
          solver: "redoxElectroSolver",
          message: `氧化还原反应进行：${oxidizer.half.id} 氧化 ${reducer.half.id}，ΔE=${deltaE.toFixed(2)}V，反应量 ${reactMol.toExponential(3)} mol`,
          data: { deltaE, reactMol, oxidizerHalf: oxidizer.half.id, reducerHalf: reducer.half.id },
        });
      }
    }
  }
  return events;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}
function lcm(a: number, b: number): number {
  return (a * b) / gcd(a, b);
}

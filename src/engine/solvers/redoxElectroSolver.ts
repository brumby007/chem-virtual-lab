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
function speciesKey(id: string, ctx: RedoxContext): string {
  const substance = ctx.substances[id];
  if (substance?.category === "metal") return solidKey(id);
  // 气体产物(如水被还原生成的H2、电解阳极生成的O2)按引擎统一约定用 `${id}(g)` 键，
  // 否则会跟 visualStateAdapter/transportSolver 等依赖"(g)"后缀识别气体的逻辑失配。
  if (substance?.category === "gas" || substance?.stateAtSTP === "gas") return gasKey(id);
  return id;
}
function getSpeciesMoles(vessel: Vessel, id: string, ctx: RedoxContext): number {
  return getMoles(vessel, speciesKey(id, ctx));
}
function addSpeciesMoles(vessel: Vessel, id: string, delta: number, ctx: RedoxContext): void {
  addMoles(vessel, speciesKey(id, ctx), delta);
}

interface ActiveHalfReaction {
  half: RedoxHalfReaction;
  substanceId: string;
  adjustedE: number;
  limitingMol: number; // 该半反应在"氧化型"一侧可提供的最大反应摩尔数
}

function collectActiveHalfReactions(
  vessel: Vessel,
  ctx: RedoxContext,
  Hplus: number
): ActiveHalfReaction[] {
  const active: ActiveHalfReaction[] = [];
  for (const substance of Object.values(ctx.substances)) {
    if (!substance.redoxHalfReactions) continue;
    for (const half of substance.redoxHalfReactions) {
      const oxConc = half.oxidizedSide.reduce((min, p) => Math.min(min, (getSpeciesMoles(vessel, p.ionId, ctx) / Math.max(vessel.volumeL, 1e-9)) / p.stoichiometry || 0), Infinity);
      const redConc = half.reducedSide.reduce((min, p) => {
        const c = getSpeciesMoles(vessel, p.ionId, ctx) / Math.max(vessel.volumeL, 1e-9);
        return isFinite(c) ? Math.min(min, c) : min;
      }, Infinity);
      const oxMol = half.oxidizedSide.reduce((s, p) => s + getSpeciesMoles(vessel, p.ionId, ctx) / p.stoichiometry, 0) / half.oxidizedSide.length;
      const redMol = half.reducedSide.reduce((s, p) => s + getSpeciesMoles(vessel, p.ionId, ctx) / p.stoichiometry, 0) / half.reducedSide.length;
      // 只要氧化型或还原型任意一侧存在，该半反应就可能作为"氧化剂"或"还原剂"参与配对。
      // 例如金属锌初始只有 Zn(单质)、没有 Zn2+，若仅按氧化型(Zn2+)摩尔数过滤会把它整个剔除，
      // 导致它永远没有机会以"还原剂"身份被选中——这是此前 Zn+Cu2+ / KMnO4+FeSO4 测试失败的根因。
      if (oxMol <= 1e-12 && redMol <= 1e-12) continue;
      // 反应商 Q（简化：以氧化型/还原型浓度比近似，还原型不存在时按1处理，代表初始状态有利于正向进行）
      const redC = isFinite(redConc) && redConc > 0 ? redConc : 1e-6;
      const oxC = isFinite(oxConc) && oxConc > 0 ? oxConc : 1e-6;
      let Q = redC / oxC;
      if (half.medium === "acidic" && half.protonsConsumed) {
        Q = Q / Math.pow(Math.max(Hplus, 1e-14), half.protonsConsumed);
      }
      const adjustedE = nernstPotential(half.E0, half.electrons, vessel.temperatureK, Q);
      active.push({ half, substanceId: substance.id, adjustedE, limitingMol: oxMol });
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
    // 阴极：选取在场、E0 最高（最易被还原）的氧化型物种
    const cathodeCandidate = [...activeHalfReactions].sort((a, b) => b.half.E0 - a.half.E0)[0];
    if (cathodeCandidate) {
      const n = Math.min(molesByFaradaysLaw(assumedCurrentA, dtSeconds, cathodeCandidate.half.electrons), cathodeCandidate.limitingMol);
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
    // 阳极：水被氧化为 O2（简化处理，未内置更易放电的卤素阳极规则时的默认行为）
    const anodeElectrons = 4; // 2H2O -> O2 + 4H+ + 4e-
    const nAnode = molesByFaradaysLaw(assumedCurrentA, dtSeconds, anodeElectrons);
    if (nAnode > 1e-15) {
      addMoles(vessel, "O2(g)", nAnode / 4);
      addMoles(vessel, "H+", nAnode);
      events.push({
        solver: "redoxElectroSolver",
        message: `电解：阳极析出 O2 ${(nAnode / 4).toFixed(5)} mol`,
        data: { mode: "electrolysis-anode", mol: nAnode / 4 },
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
      const deltaE = oxidizer.adjustedE - reducer.adjustedE;
      const ACTIVATION_THRESHOLD_V = 0.02;
      if (deltaE <= ACTIVATION_THRESHOLD_V) continue;

      const nElectrons = lcm(oxidizer.half.electrons, reducer.half.electrons);
      const oxidizerUnits = nElectrons / oxidizer.half.electrons;
      const reducerUnits = nElectrons / reducer.half.electrons;

      const maxByOxidizer = oxidizer.limitingMol / oxidizerUnits;
      const maxByReducerAsReductant = getSpeciesMoles(vessel, reducer.half.reducedSide[0]?.ionId ?? "", ctx) /
        (reducerUnits * (reducer.half.reducedSide[0]?.stoichiometry ?? 1));
      const extent = Math.min(maxByOxidizer, isFinite(maxByReducerAsReductant) ? maxByReducerAsReductant : maxByOxidizer);
      if (!(extent > 1e-14)) continue;

      // 动力学：反应速率随 ΔE 增大而加快（简化为一级近似，极限不超过 extent）
      const rateFactor = clamp(deltaE / 1.0, 0, 1);
      const reactMol = Math.min(extent, extent * rateFactor * dtSeconds * 5);

      if (reactMol > 1e-14) {
        for (const p of oxidizer.half.oxidizedSide) addSpeciesMoles(vessel, p.ionId, -p.stoichiometry * oxidizerUnits * reactMol, ctx);
        for (const p of oxidizer.half.reducedSide) addSpeciesMoles(vessel, p.ionId, p.stoichiometry * oxidizerUnits * reactMol, ctx);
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

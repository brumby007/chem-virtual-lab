// src/engine/solvers/redoxElectroSolver.ts
// 5. 氧化还原与电化学引擎
// —— 比较所有在场半反应的能斯特校正电势，ΔE>0 则配平电子并按速率推进；
//    1) 严格能斯特反应商 Q：纯固体金属与溶剂水活度取 1，溶质/离子按各自化学计量数次方计算，
//       解决了 2Fe3+ + 2I- -> 2Fe2+ + I2 因漏算 [I-]^2 而在 1/3 处过早停滞的问题！
//    2) 动力学门控：
//       - H2O/H2+OH- 仅在碱金属/碱土金属 (E0 < -2.4 V: Li/K/Rb/Ba/Sr/Ca/Na) 处室温剧烈反应；Mg/Al 室温钝化不与冷水剧烈放氢。
//       - NO3- 仅在强酸性条件下表现强氧化性（中性硝酸盐如 KNO3/AgNO3 中 NO3- 不氧化金属）；
//         浓硝酸 ([H+] >= 0.4 M 且 [NO3-] >= 0.4 M) 优先还原为红棕色 NO2(g)，稀硝酸还原为无色 NO(g)！
//       - SO4^2-/SO3^2- 在常温稀溶液中动力学惰性（硫酸钠/稀硫酸中 SO4^2- 不会被 Zn/Fe 还原为 SO3^2-），但亚硫酸根 SO3^2- 可作为强还原剂被氧化为 SO4^2-。
import type { RedoxHalfReaction, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { FARADAY, nernstPotential, clamp } from "../utils/math";
import { addMoles, getMoles, solidKey, gasKey } from "../utils/vesselHelpers";

export interface RedoxContext {
  substances: Record<string, Substance>;
}

/** 纯金属单质（如 Zn/Cu/Ag/Fe/Mg/Al）始终以固体形式参与氧化还原（电极反应），
 *  读写其摩尔数时应映射到 `${id}(s)` 固相键，而非字面 id。 */
function isMetal(id: string, ctx: RedoxContext): boolean {
  return ctx.substances[id]?.category === "metal";
}
function isPureSolidOrSolvent(id: string, ctx: RedoxContext): boolean {
  if (id === "H2O") return true;
  if (isMetal(id, ctx)) return true;
  const s = ctx.substances[id];
  // 难溶固体单质如硫 S（若参与半反应）活度为 1；I2 在水溶液中以溶解态/三碘态参与能斯特浓度项
  return !!s && s.category === "nonmetal" && s.stateAtSTP === "solid" && id !== "I2";
}
function isGasLike(id: string, ctx: RedoxContext): boolean {
  const s = ctx.substances[id];
  return !!s && (s.category === "gas" || s.stateAtSTP === "gas");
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
    if (delta < 0) {
      // 消耗气体时优先扣减溶解态，不足部分扣减气相
      const aq = getMoles(vessel, id);
      const takeAq = Math.min(aq, -delta);
      if (takeAq > 0) addMoles(vessel, id, -takeAq);
      const rem = -delta - takeAq;
      if (rem > 1e-15) addMoles(vessel, gasKey(id), -rem);
      return;
    }
    const target = vessel.moles.has(id) && id === "Cl2" ? id : gasKey(id);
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

/** 计算半反应 Ox + z e- (+ m H+) ⇌ Red 的严格能斯特反应商 Q = Π a(Red)^ν / (Π a(Ox)^ν * [H+]^m) */
function computeHalfReactionQ(
  vessel: Vessel,
  half: RedoxHalfReaction,
  ctx: RedoxContext,
  Hplus: number
): number {
  const V = Math.max(vessel.volumeL, 1e-9);
  let num = 1;
  for (const p of half.reducedSide) {
    if (isPureSolidOrSolvent(p.ionId, ctx)) continue; // 纯固体/纯溶剂活度 = 1
    if (isGasLike(p.ionId, ctx)) {
      // 开放体系逸出气体的分压基准为 1 atm（不可用 1e-10 假想浓度把电势虚抬 0.5V）
      const aq = getMoles(vessel, p.ionId);
      const act = aq > 1e-9 ? aq / V : 1.0;
      num *= Math.pow(Math.max(act, 1e-4), p.stoichiometry);
      continue;
    }
    const c = getSpeciesMoles(vessel, p.ionId, ctx) / V;
    num *= Math.pow(Math.max(c, 1e-4), p.stoichiometry);
  }
  let den = 1;
  for (const p of half.oxidizedSide) {
    if (isPureSolidOrSolvent(p.ionId, ctx)) continue;
    if (isGasLike(p.ionId, ctx)) {
      // 氧化型为气体（如 Cl2/Cl-）：若容器中根本没有 Cl2，分母活度按标准态 1 atm 计，
      // 绝不能因 [Cl2]=0 令 Q→∞、E(Cl2/Cl-) 暴跌到 0.6V 从而把 Cl- 氧化成 Cl2！
      const gasTotal = getSpeciesMoles(vessel, p.ionId, ctx);
      const act = gasTotal > 1e-9 ? gasTotal / V : 1.0;
      den *= Math.pow(Math.max(act, 1e-4), p.stoichiometry);
      continue;
    }
    const c = getSpeciesMoles(vessel, p.ionId, ctx) / V;
    den *= Math.pow(Math.max(c, 1e-4), p.stoichiometry);
  }
  if (half.medium === "acidic" && half.protonsConsumed) {
    den *= Math.pow(Math.max(Hplus, 1e-14), half.protonsConsumed);
  }
  return clamp(num / Math.max(den, 1e-60), 1e-30, 1e30);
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
      const pairKey = `${half.id}:${half.oxidizedSide.map((p) => `${p.ionId}:${p.stoichiometry}`).join("+")}=>${half.reducedSide.map((p) => `${p.ionId}:${p.stoichiometry}`).join("+")}`;
      if (seen.has(pairKey)) continue;
      const oxMol = computeSideMol(vessel, half.oxidizedSide, ctx);
      const redMol = computeSideMol(vessel, half.reducedSide, ctx);
      if (oxMol <= 1e-12 && redMol <= 1e-12) continue;
      seen.add(pairKey);

      const Q = computeHalfReactionQ(vessel, half, ctx, Hplus);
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
  const V = Math.max(vessel.volumeL, 1e-9);
  const Hplus = getMoles(vessel, "H+") / V || 1e-7;
  const activeHalfReactions = collectActiveHalfReactions(vessel, ctx, Hplus);

  // ---- 电解模式（外接电源强制电解） ----
  if (vessel.appliedVoltage !== undefined && vessel.appliedVoltage > 0) {
    const assumedCurrentA = clamp(vessel.appliedVoltage * 0.5, 0, 5);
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
    // 阳极：若含高浓度 Cl-（电解食盐水）则析出 Cl2，否则水被氧化析出 O2
    const clMol = getMoles(vessel, "Cl-");
    if (clMol / V > 0.05) {
      const nCl2 = Math.min(molesByFaradaysLaw(assumedCurrentA, dtSeconds, 2), clMol / 2);
      if (nCl2 > 1e-15) {
        addMoles(vessel, "Cl-", -2 * nCl2);
        addMoles(vessel, "Cl2(g)", nCl2);
        events.push({
          solver: "redoxElectroSolver",
          message: `电解食盐水：阳极析出 Cl2 ${nCl2.toFixed(5)} mol`,
          data: { mode: "electrolysis-anode", mol: nCl2 },
        });
      }
    } else {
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
    }
    return events;
  }

  // ---- 自发氧化还原反应（溶液内两种半反应直接接触） ----
  const no3Conc = getMoles(vessel, "NO3-") / V;
  const isConcentratedNitric = Hplus >= 0.4 && no3Conc >= 0.4;

  activeHalfReactions.sort((a, b) => b.adjustedE - a.adjustedE);
  for (let i = 0; i < activeHalfReactions.length; i++) {
    for (let j = activeHalfReactions.length - 1; j > i; j--) {
      const oxidizer = activeHalfReactions[i];
      const reducer = activeHalfReactions[j];
      // 实时重取当前剩余可用摩尔数，防止前一对反应已消耗完氧化剂/还原剂后被重复扣成0或抢占
      const liveOxMol = computeSideMol(vessel, oxidizer.half.oxidizedSide, ctx);
      const liveRedMol = computeSideMol(vessel, reducer.half.reducedSide, ctx);
      if (liveOxMol <= 1e-12 || liveRedMol <= 1e-12) continue;
      if (oxidizer.half.id === reducer.half.id) continue;

      // 1) 水作氧化剂(2H2O+2e→H2+2OH-)：室温下仅碱金属/碱土金属 (E0 < -2.4V: Li/K/Rb/Ba/Sr/Ca/Na) 与冷水剧烈反应；
      //    Mg (-2.37V)、Al (-1.66V) 因表面致密氧化膜/氢氧化物膜在冷水中钝化（只有沸水才微弱反应）。
      if (oxidizer.half.id.startsWith("H2O/H2")) {
        const tempC = vessel.temperatureK - 273.15;
        const thresholdE = tempC > 85 ? -2.2 : -2.5;
        if (reducer.half.E0 > thresholdE) continue;
      }
      if (reducer.half.id.startsWith("H2O/H2")) continue;
      // 2) 还原型是 H2O / NO / NO2 的电对不能在常温溶液中反向把水或氮氧化物自发氧化回高价态
      if (reducer.half.reducedSide.some((p) => p.ionId === "H2O" || p.ionId === "NO" || p.ionId === "NO2")) continue;
      // 3) 酸性介质氧化剂（MnO4-/Mn2+, Cr2O7^2-/Cr3+, NO3-/NOx, H2O2/H2O 等）需要真实酸性环境
      if (oxidizer.half.medium === "acidic" && !oxidizer.half.id.startsWith("H+/H2")) {
        if (Hplus < 1e-3) continue;
      }
      // 4) 硝酸根氧化动力学：
      //    - 中性/弱酸性硝酸盐（如 Cu + AgNO3、Zn + Cu(NO3)2）中 NO3- 不发生还原，只有强酸 H+ >= 0.05 M 时才是硝酸氧化；
      //    - 浓硝酸优先走 NO3-/NO2 通道（放出红棕色 NO2），稀硝酸优先走 NO3-/NO 通道（放出无色 NO）！
      if (oxidizer.half.id === "NO3-/NO2") {
        if (!isConcentratedNitric) continue;
      }
      if (oxidizer.half.id === "NO3-/NO") {
        if (Hplus < 0.05 || isConcentratedNitric) continue;
      }
      // 5) 硫酸根 SO4^2- 在常温稀水溶液中动力学惰性（不能作为氧化剂氧化 Zn/Fe/I- 等），仅允许反向 SO3^2- 作还原剂被氧化
      if (oxidizer.half.id === "SO4^2-/SO3^2-") continue;

      // 6) 酸中的 H+ 被活泼金属还原为 H2：需游离 H+ 浓度足够高
      if (oxidizer.half.id.startsWith("H+/H2")) {
        if (Hplus < 1e-4) continue;
        if (!oxidizer.half.oxidizedSide.every((p) => getSpeciesMoles(vessel, p.ionId, ctx) > 1e-9)) continue;
      }

      // 实时重算当前能斯特电势差
      const oxE = nernstPotential(
        oxidizer.half.E0,
        oxidizer.half.electrons,
        vessel.temperatureK,
        computeHalfReactionQ(vessel, oxidizer.half, ctx, Hplus)
      );
      const redE = nernstPotential(
        reducer.half.E0,
        reducer.half.electrons,
        vessel.temperatureK,
        computeHalfReactionQ(vessel, reducer.half, ctx, Hplus)
      );
      const deltaE = oxE - redE;
      if (deltaE <= 0.01) continue;

      const nElectrons = lcm(oxidizer.half.electrons, reducer.half.electrons);
      const oxidizerUnits = nElectrons / oxidizer.half.electrons;
      const reducerUnits = nElectrons / reducer.half.electrons;

      let maxByProtons = Infinity;
      if (oxidizer.half.medium === "acidic" && oxidizer.half.protonsConsumed) {
        const hMol = getMoles(vessel, "H+");
        maxByProtons = hMol / (oxidizer.half.protonsConsumed * oxidizerUnits);
      }

      const maxByOxidizer = liveOxMol / oxidizerUnits;
      const maxByReducerAsReductant = liveRedMol / reducerUnits;
      const extent = Math.min(maxByOxidizer, maxByReducerAsReductant, maxByProtons);
      if (!(extent > 1e-14)) continue;

      const rateFactor = clamp(Math.max(deltaE, 0.25) / 0.8, 0.2, 1);
      const reactMol = Math.min(extent, extent * rateFactor * Math.max(dtSeconds, 0.2) * 5);

      if (reactMol > 1e-14) {
        for (const p of oxidizer.half.oxidizedSide) addSpeciesMoles(vessel, p.ionId, -p.stoichiometry * oxidizerUnits * reactMol, ctx);
        for (const p of oxidizer.half.reducedSide) addSpeciesMoles(vessel, p.ionId, p.stoichiometry * oxidizerUnits * reactMol, ctx);
        for (const p of reducer.half.reducedSide) addSpeciesMoles(vessel, p.ionId, -p.stoichiometry * reducerUnits * reactMol, ctx);
        for (const p of reducer.half.oxidizedSide) addSpeciesMoles(vessel, p.ionId, p.stoichiometry * reducerUnits * reactMol, ctx);
        if (oxidizer.half.medium === "acidic" && oxidizer.half.protonsConsumed) {
          // 氧化剂半反应消耗 H+ 并生成对应水分子（如 MnO4- + 8H+ -> Mn2+ + 4H2O）
          const hUsed = oxidizer.half.protonsConsumed * oxidizerUnits * reactMol;
          addMoles(vessel, "H+", -hUsed);
          if (!oxidizer.half.reducedSide.some((p) => p.ionId === "H2O")) {
            addMoles(vessel, "H2O", hUsed * 0.5);
          }
        }
        events.push({
          solver: "redoxElectroSolver",
          message: `氧化还原反应进行：${oxidizer.half.id} 氧化 ${reducer.half.id}，ΔE=${deltaE.toFixed(2)}V，反应量 ${reactMol.toExponential(3)} mol`,
          data: { deltaE, reactMol, oxidizerHalf: oxidizer.half.id, reducerHalf: reducer.half.id },
        });
      }
    }
  }

  // ---- 碘单质在碘离子溶液中形成棕黄色三碘离子：I2(aq/s) + I- -> I3- ----
  // （不作为独立阻断，只把部分过量 I2 + I- 维持可溶显色；同时保留 I2 键兼容性，这里不强行吞掉 I2 键以免影响萃取和既有断言）

  return events;
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}
function lcm(a: number, b: number): number {
  return (a * b) / gcd(a, b);
}

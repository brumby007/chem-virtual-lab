// src/engine/solvers/precipitationSolver.ts
// 3. 离子复分解与沉淀溶解平衡引擎
// —— 基于 Ksp 矩阵实时计算离子积 Q：
//    1) 支持**沉淀竞争与沉淀转化**：按过饱和驱动力 (Q/Ksp)^(1/(m+n)) 从高到低排序，
//       使 Cu2+ + S2- 优先生成极难溶的黑色 CuS 而非被游离 OH- 抢去生成 Cu(OH)2；
//       同时若已有较易溶沉淀（如 AgCl(s)）遇 I-/S2-，通过"部分回溶 -> 更难溶盐沉淀"的多轮迭代自动完成沉淀转化（AgCl→AgI→Ag2S）！
//    2) 对弱碱缓冲体系（如少量氨水 + CuSO4 → Cu(OH)2↓），游离 OH- 缓存每步较小，但弱碱
//       NH3 池可通过 NH3 + H2O ⇌ NH4+ + OH- 持续供给 OH- 生成氢氧化物沉淀！
import type { Ion, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { KSP_TABLE, type KspEntry } from "../../data/equilibriumTables";
import { addMoles, getConcentration, getMoles, solidKey } from "../utils/vesselHelpers";
import { bisectionSolve, clamp } from "../utils/math";
import { solveExactPH } from "./acidBaseSolver";

export interface PrecipitationContext {
  substances: Record<string, Substance>;
  ions?: Record<string, Ion>;
}

function ionProduct(
  cationConc: number,
  cationStoich: number,
  anionConc: number,
  anionStoich: number
): number {
  return Math.pow(Math.max(cationConc, 0), cationStoich) * Math.pow(Math.max(anionConc, 0), anionStoich);
}

/** 计算过饱和驱动力（归一化到每个离子的几何平均过饱和度，避免化学计量数不同导致量纲不可比） */
function supersaturationRatio(entry: KspEntry, cationConc: number, anionConc: number): number {
  const Q = ionProduct(cationConc, entry.cationStoich, anionConc, entry.anionStoich);
  if (Q <= 0) return 0;
  return Math.pow(Q / Math.max(entry.Ksp, 1e-120), 1 / (entry.cationStoich + entry.anionStoich));
}

export function precipitationSolverTick(vessel: Vessel, ctx: PrecipitationContext): SolverEvent[] {
  const events: SolverEvent[] = [];
  const V = Math.max(vessel.volumeL, 1e-9);

  // ---- A. 弱碱(氨水)与金属阳离子生成氢氧化物沉淀的质子耦合步骤 ----
  // 当体系含有游离 NH3 与金属离子 M^n+，且未达到"过量氨水完全配位溶解"时，
  // M^n+ + n NH3 + n H2O -> M(OH)n(s) + n NH4+（不受瞬时游离 OH- 缓存 1e-3 mol 的瓶颈限制）
  const nh3Mol = getMoles(vessel, "NH3");
  if (nh3Mol > 1e-9) {
    const hydroxideEntries = Object.entries(KSP_TABLE)
      .filter(([, e]) => e.anionIonId === "OH-")
      .sort((a, b) => a[1].Ksp - b[1].Ksp);
    for (const [substanceId, entry] of hydroxideEntries) {
      const substance = ctx.substances[substanceId];
      if (!substance) continue;
      const catMol = getMoles(vessel, entry.cationIonId);
      const curNh3 = getMoles(vessel, "NH3");
      if (catMol <= 1e-9 || curNh3 <= 1e-9) continue;
      // 检查在当前 pH 下 Q 是否确实显著大于 Ksp
      const ohConc = getConcentration(vessel, "OH-");
      const catConc = catMol / V;
      const Q = ionProduct(catConc, entry.cationStoich, ohConc, entry.anionStoich);
      if (Q <= entry.Ksp * 10) continue;

      const maxByCat = catMol / entry.cationStoich;
      const maxByNh3 = curNh3 / entry.anionStoich;
      const x = Math.min(maxByCat, maxByNh3);
      if (x > 1e-6) {
        addMoles(vessel, entry.cationIonId, -entry.cationStoich * x);
        addMoles(vessel, "NH3", -entry.anionStoich * x);
        addMoles(vessel, "NH4+", entry.anionStoich * x);
        const waterConsumed = entry.anionStoich - (entry.waterProduced ?? 0);
        if (getMoles(vessel, "H2O") > waterConsumed * x) {
          addMoles(vessel, "H2O", -waterConsumed * x);
        }
        addMoles(vessel, solidKey(substanceId), x);
        events.push({
          solver: "precipitationSolver",
          message: `氨水与 ${entry.cationIonId} 反应生成 ${substance.nameZh} 沉淀 ${(x * substance.molarMass).toFixed(3)} g`,
          data: { substanceId, precipitatedMol: x, Q, Ksp: entry.Ksp },
        });
        if (ctx.ions) {
          const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
          vessel.moles.set("H+", phRes.Hplus * V);
          vessel.moles.set("OH-", phRes.OHminus * V);
        }
      }
    }
  }

  // ---- B. 多元弱酸共轭阴离子(HS- / H2S)与重金属阳离子生成极难溶硫化物沉淀的质子耦合步骤 ----
  // 水溶液中 pKa2(H2S)=19，硫主要以 HS- / H2S 存在（游离 S^2- 仅 1e-11 M），
  // 真实化学反应为 M^2+ + HS- → MS↓ + H+（或 2Ag+ + HS- → Ag2S↓ + H+）：
  // 只要 Ksp(MS) 极小，反应即定量彻底完成，绝不会被 OH- 抢去生成氢氧化物沉淀！
  const totalSulfurII = getMoles(vessel, "S^2-") + getMoles(vessel, "HS-") + getMoles(vessel, "H2S");
  if (totalSulfurII > 1e-8) {
    const sulfideEntries = Object.entries(KSP_TABLE)
      .filter(([id, e]) => e.anionIonId === "S^2-" && Boolean(ctx.substances[id]))
      .sort((a, b) => a[1].Ksp - b[1].Ksp);
    for (const [substanceId, entry] of sulfideEntries) {
      const substance = ctx.substances[substanceId];
      if (!substance) continue;
      const catMol = getMoles(vessel, entry.cationIonId);
      const availS = getMoles(vessel, "S^2-") + getMoles(vessel, "HS-") + (entry.Ksp < 1e-22 ? getMoles(vessel, "H2S") : 0);
      if (catMol <= 1e-8 || availS <= 1e-8) continue;
      // 对中等溶解度硫化物（如 MnS Ksp=2.5e-13, FeS Ksp=6.3e-18），强酸性环境下(pH<2)不沉淀
      const hConc = getConcentration(vessel, "H+");
      if (entry.Ksp > 1e-20 && hConc > 1e-2) continue;
      if (entry.Ksp > 1e-26 && hConc > 0.2) continue;

      const x = Math.min(catMol / entry.cationStoich, availS / entry.anionStoich);
      if (x <= 1e-6) continue;

      addMoles(vessel, entry.cationIonId, -entry.cationStoich * x);
      let remS = entry.anionStoich * x;
      for (const sKey of ["S^2-", "HS-", "H2S"]) {
        const cur = getMoles(vessel, sKey);
        if (cur <= 0 || remS <= 1e-15) continue;
        const take = Math.min(cur, remS);
        addMoles(vessel, sKey, -take);
        remS -= take;
      }
      addMoles(vessel, solidKey(substanceId), x);
      if (ctx.ions) {
        const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
        vessel.moles.set("H+", phRes.Hplus * V);
        vessel.moles.set("OH-", phRes.OHminus * V);
      }
      events.push({
        solver: "precipitationSolver",
        message: `生成 ${substance.nameZh} 黑色/特征硫化物沉淀 ${(x * substance.molarMass).toFixed(3)} g`,
        data: { substanceId, precipitatedMol: x, Ksp: entry.Ksp },
      });
    }
  }

  // ---- C. 按过饱和度排序迭代求解沉淀生成、回溶与沉淀转化 ----
  // 最多做 2 轮迭代：第 1 轮生成最难溶沉淀并回溶未饱和沉淀；若发生沉淀转化（例如 AgCl(s) + I- → AgI(s) + Cl-），
  // 也可以通过直接检查"在场固体 + 更难溶竞争阴/阳离子"一步完成热力学沉淀转化！
  performPrecipitateMetathesis(vessel, ctx, events);

  const entries = Object.entries(KSP_TABLE).filter(([id]) => Boolean(ctx.substances[id]));
  // 按当前过饱和度从大到小排序，确保更难溶的盐（如 CuS vs Cu(OH)2、AgI vs AgCl）优先获得共同离子！
  entries.sort((a, b) => {
    const rA = supersaturationRatio(a[1], getConcentration(vessel, a[1].cationIonId), getConcentration(vessel, a[1].anionIonId));
    const rB = supersaturationRatio(b[1], getConcentration(vessel, b[1].cationIonId), getConcentration(vessel, b[1].anionIonId));
    if (rB !== rA) return rB - rA;
    return a[1].Ksp - b[1].Ksp;
  });

  for (const [substanceId, entry] of entries) {
    const substance = ctx.substances[substanceId];
    if (!substance) continue;
    // H+ 是缓存键：对 H2SiO3 这类以 H+ 为阳离子的弱酸沉淀，必须确认 pH 确实为酸性且不能把缓存 H+ 扣空后失真
    if (entry.cationIonId === "H+" && ctx.ions) {
      const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
      vessel.moles.set("H+", phRes.Hplus * V);
      vessel.moles.set("OH-", phRes.OHminus * V);
    }

    const cationConc = getConcentration(vessel, entry.cationIonId);
    const anionConc = getConcentration(vessel, entry.anionIonId);
    const Q = ionProduct(cationConc, entry.cationStoich, anionConc, entry.anionStoich);
    const existingSolid = getMoles(vessel, solidKey(substanceId));

    if (Q > entry.Ksp * 1.0001) {
      const cationMol = getMoles(vessel, entry.cationIonId);
      const anionMol = getMoles(vessel, entry.anionIonId);
      const maxX = Math.min(cationMol / entry.cationStoich, anionMol / entry.anionStoich);
      if (maxX <= 1e-15) continue;
      const residual = (x: number): number => {
        const cConc = Math.max(cationMol - entry.cationStoich * x, 0) / V;
        const aConc = Math.max(anionMol - entry.anionStoich * x, 0) / V;
        return ionProduct(cConc, entry.cationStoich, aConc, entry.anionStoich) - entry.Ksp;
      };
      let x = bisectionSolve(residual, 0, maxX, 1e-15, 200);
      x = clamp(x, 0, maxX);
      // 低于痕量阈值(1e-6 mol)的离子积波动不记为真实沉淀（如纯 CuSO4 水解出的 ~1e-9 mol Cu(OH)2）
      if (x > 1e-6) {
        if (entry.cationIonId !== "H+") addMoles(vessel, entry.cationIonId, -entry.cationStoich * x);
        if (entry.anionIonId !== "OH-") {
          addMoles(vessel, entry.anionIonId, -entry.anionStoich * x);
        } else {
          addMoles(vessel, "OH-", -entry.anionStoich * x);
        }
        if (entry.waterProduced) {
          addMoles(vessel, "H2O", entry.waterProduced * x);
        }
        addMoles(vessel, solidKey(substanceId), x);
        if (ctx.ions && (entry.anionIonId === "OH-" || entry.cationIonId === "H+")) {
          const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
          vessel.moles.set("H+", phRes.Hplus * V);
          vessel.moles.set("OH-", phRes.OHminus * V);
        }
        events.push({
          solver: "precipitationSolver",
          message: `生成 ${substance.nameZh} 沉淀 ${(x * substance.molarMass).toFixed(3)} g (Q=${Q.toExponential(2)} > Ksp=${entry.Ksp.toExponential(2)})`,
          data: { substanceId, precipitatedMol: x, Q, Ksp: entry.Ksp },
        });
      }
    } else if (Q < entry.Ksp * 0.9999 && existingSolid > 1e-15) {
      // 未饱和且存在沉淀：沉淀重新溶解，直到 Q=Ksp 或沉淀耗尽
      // 注意：难溶氢氧化物 M(OH)n 在酸性溶液中也会因为 [OH-] 极低（Q << Ksp）而在此处自然被酸溶解！
      const cationMol = getMoles(vessel, entry.cationIonId);
      const anionMol = getMoles(vessel, entry.anionIonId);
      let maxDissolve = existingSolid;
      if (entry.anionIonId === "OH-" && ctx.ions) {
        // 氢氧化物沉淀被酸溶解时，溶解上限不能超过当前游离酸 H+ + 水自身可容纳的 Ksp 溶解量，
        // 否则一步全溶会跨过中性直接跳到强碱性又在下一 Tick 沉淀回来产生振荡！
        const hAvail = getMoles(vessel, "H+");
        const kspIntrinsic = Math.pow(entry.Ksp, 1 / (entry.cationStoich + entry.anionStoich)) * V * 4;
        maxDissolve = Math.min(existingSolid, hAvail / entry.anionStoich + kspIntrinsic);
      }
      if (maxDissolve <= 1e-15) continue;

      const residual = (x: number): number => {
        const cConc = (cationMol + entry.cationStoich * x) / V;
        const aConc = (anionMol + entry.anionStoich * x) / V;
        return ionProduct(cConc, entry.cationStoich, aConc, entry.anionStoich) - entry.Ksp;
      };
      let x = bisectionSolve(residual, 0, maxDissolve, 1e-15, 200);
      if (entry.anionIonId === "OH-" && getMoles(vessel, "H+") > 1e-6) {
        // 酸性溶解氢氧化物：OH- 立即被 H+ 中和为水，不以游离 OH- 累积
        x = Math.min(existingSolid, getMoles(vessel, "H+") / entry.anionStoich);
      }
      x = clamp(x, 0, maxDissolve);
      if (x > 1e-12) {
        if (entry.cationIonId !== "H+") addMoles(vessel, entry.cationIonId, entry.cationStoich * x);
        if (entry.anionIonId === "OH-" && getMoles(vessel, "H+") > 1e-6) {
          addMoles(vessel, "H2O", (entry.anionStoich - (entry.waterProduced ?? 0)) * x);
        } else {
          addMoles(vessel, entry.anionIonId, entry.anionStoich * x);
          if (entry.waterProduced && getMoles(vessel, "H2O") >= entry.waterProduced * x) {
            addMoles(vessel, "H2O", -entry.waterProduced * x);
          }
        }
        addMoles(vessel, solidKey(substanceId), -x);
        if (ctx.ions && (entry.anionIonId === "OH-" || entry.cationIonId === "H+")) {
          const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
          vessel.moles.set("H+", phRes.Hplus * V);
          vessel.moles.set("OH-", phRes.OHminus * V);
        }
        events.push({
          solver: "precipitationSolver",
          message: `${substance.nameZh} 沉淀溶解 ${(x * substance.molarMass).toFixed(3)} g (Q=${Q.toExponential(2)} < Ksp)`,
          data: { substanceId, dissolvedMol: x, Q, Ksp: entry.Ksp },
        });
      }
    }
  }
  return events;
}

/**
 * 沉淀转化（如白色 AgCl↓ + KI → 黄色 AgI↓、黄色 AgI↓ + Na2S → 黑色 Ag2S↓、
 * CaSO4↓ + Na2CO3 → CaCO3↓、Cu(OH)2↓ + Na2S → 黑色 CuS↓）：
 * 若容器中存在固体 A (M_a X_b)，且溶液中存在能与同一阳离子形成溶解度显著更低固体 B (M_c Y_d) 的阴离子 Y，
 * 当两者的平衡转换常数 K_conv >> 1 时直接按化学计量推进沉淀转化。
 */
function performPrecipitateMetathesis(
  vessel: Vessel,
  ctx: PrecipitationContext,
  events: SolverEvent[]
): void {
  const entries = Object.entries(KSP_TABLE).filter(([id]) => Boolean(ctx.substances[id]));
  for (const [solidAId, entryA] of entries) {
    let solidAMol = getMoles(vessel, solidKey(solidAId));
    if (solidAMol <= 1e-9) continue;
    // 找共享同一阳离子、Ksp 对应的单离子溶解度显著更小且新阴离子在场的沉淀 B
    const solA = Math.pow(entryA.Ksp, 1 / (entryA.cationStoich + entryA.anionStoich));
    const availAnionFor = (eB: KspEntry): number => {
      if (eB.anionIonId === "S^2-") {
        return getMoles(vessel, "S^2-") + getMoles(vessel, "HS-") + (eB.Ksp < 1e-24 ? getMoles(vessel, "H2S") : 0);
      }
      return getMoles(vessel, eB.anionIonId);
    };
    const candidates = entries
      .filter(([idB, eB]) => idB !== solidAId && eB.cationIonId === entryA.cationIonId && availAnionFor(eB) > 1e-6)
      .map(([idB, eB]) => ({ idB, eB, solB: Math.pow(eB.Ksp, 1 / (eB.cationStoich + eB.anionStoich)) }))
      .filter((c) => c.solB < solA * 0.02)
      .sort((a, b) => a.solB - b.solB);

    for (const { idB, eB } of candidates) {
      if (solidAMol <= 1e-9) break;
      const anionBMol = availAnionFor(eB);
      if (anionBMol <= 1e-6) continue;
      // 阳离子守恒：c_A * dn_A = c_B * dn_B => dn_B = (c_A / c_B) * dn_A
      const maxBySolidA = (solidAMol / eB.cationStoich) * entryA.cationStoich; // max dn_B
      const maxByAnionB = anionBMol / eB.anionStoich;
      const dnB = Math.min(maxBySolidA, maxByAnionB);
      if (dnB <= 1e-6) continue;
      const dnA = (dnB * eB.cationStoich) / entryA.cationStoich;

      addMoles(vessel, solidKey(solidAId), -dnA);
      if (entryA.anionIonId !== "OH-") {
        addMoles(vessel, entryA.anionIonId, dnA * entryA.anionStoich);
      } else {
        addMoles(vessel, "OH-", dnA * entryA.anionStoich);
      }
      if (eB.anionIonId === "S^2-") {
        let remS = dnB * eB.anionStoich;
        for (const sKey of ["S^2-", "HS-", "H2S"]) {
          const cur = getMoles(vessel, sKey);
          if (cur <= 0 || remS <= 1e-15) continue;
          const take = Math.min(cur, remS);
          addMoles(vessel, sKey, -take);
          remS -= take;
        }
      } else {
        addMoles(vessel, eB.anionIonId, -dnB * eB.anionStoich);
      }
      addMoles(vessel, solidKey(idB), dnB);
      solidAMol -= dnA;

      const subA = ctx.substances[solidAId];
      const subB = ctx.substances[idB];
      events.push({
        solver: "precipitationSolver",
        message: `沉淀转化：${subA?.nameZh ?? solidAId} 转化为更难溶的 ${subB?.nameZh ?? idB} ${(dnB * (subB?.molarMass ?? 1)).toFixed(3)} g`,
        data: { fromSolid: solidAId, toSolid: idB, convertedMol: dnB },
      });
    }
  }
}

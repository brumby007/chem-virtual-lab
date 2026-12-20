// src/engine/solvers/coordinationSolver.ts
// 4. 配位化学与两性转化引擎
// —— 基于 Kf 规则库通用模拟"过量配体溶解沉淀 / 生成深色配离子"现象，
//    不针对 Cu/Ag/Al 等具体元素写死分支，而是遍历 COMPLEX_FORMATIONS 规则表。
import type { Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { COMPLEX_FORMATIONS, KSP_TABLE } from "../../data/equilibriumTables";
import { addMoles, getMoles, solidKey } from "../utils/vesselHelpers";

export interface CoordinationContext {
  substances: Record<string, Substance>;
}

/** 在 KSP_TABLE 中查找以某离子为阳离子的沉淀物质（用于两性溶解时找到对应的固体） */
function findSolidForCation(cationIonId: string): { substanceId: string; cationStoich: number; anionIonId: string; anionStoich: number } | null {
  for (const [substanceId, entry] of Object.entries(KSP_TABLE)) {
    if (entry.cationIonId === cationIonId) {
      return { substanceId, cationStoich: entry.cationStoich, anionIonId: entry.anionIonId, anionStoich: entry.anionStoich };
    }
  }
  return null;
}

export function coordinationSolverTick(vessel: Vessel, ctx: CoordinationContext): SolverEvent[] {
  const events: SolverEvent[] = [];

  for (const cf of COMPLEX_FORMATIONS) {
    const ligandMol = getMoles(vessel, cf.ligandId);
    if (ligandMol <= 1e-12) continue;
    if (cf.Kf < 1) continue; // 稳定常数过小则忽略（不足以驱动配位反应）

    const freeCenterMol = getMoles(vessel, cf.centerIonId);
    const solidInfo = cf.amphoteric ? findSolidForCation(cf.centerIonId) : null;
    const solidMol = solidInfo ? getMoles(vessel, solidKey(solidInfo.substanceId)) : 0;
    const totalCenterAvailable = freeCenterMol + solidMol;
    if (totalCenterAvailable <= 1e-12) continue;

    const amountReacted = Math.min(totalCenterAvailable, ligandMol / cf.ligandCount);
    if (amountReacted <= 1e-12) continue;

    // 优先溶解固体沉淀（两性溶解现象），不足部分再消耗游离离子
    const solidDissolved = Math.min(amountReacted, solidMol);
    const freeConsumed = amountReacted - solidDissolved;

    if (solidDissolved > 1e-14 && solidInfo) {
      addMoles(vessel, solidKey(solidInfo.substanceId), -solidDissolved);
      addMoles(vessel, solidInfo.anionIonId, solidInfo.anionStoich * solidDissolved); // 放出对应阴离子(如 OH-)
      const solidSubstance = ctx.substances[solidInfo.substanceId];
      events.push({
        solver: "coordinationSolver",
        message: `过量${cf.ligandId}使${solidSubstance?.nameZh ?? solidInfo.substanceId}沉淀重新溶解 ${(solidDissolved * (solidSubstance?.molarMass ?? 1)).toFixed(3)} g`,
        data: { ruleId: cf.id, dissolvedMol: solidDissolved },
      });
    }
    if (freeConsumed > 1e-14) {
      addMoles(vessel, cf.centerIonId, -freeConsumed);
    }

    addMoles(vessel, cf.ligandId, -amountReacted * cf.ligandCount);
    addMoles(vessel, cf.productIonId, amountReacted);

    events.push({
      solver: "coordinationSolver",
      message: `生成配离子 ${cf.productIonId}，${amountReacted.toFixed(4)} mol (Kf=${cf.Kf.toExponential(2)})`,
      data: { ruleId: cf.id, productMol: amountReacted, colorAq: cf.colorAq },
    });
  }

  return events;
}

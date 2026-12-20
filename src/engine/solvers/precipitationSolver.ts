// src/engine/solvers/precipitationSolver.ts
// 3. 离子复分解与沉淀溶解平衡引擎
// —— 基于 Ksp 矩阵实时计算离子积 Q，Q>Ksp 生成沉淀，Q<Ksp（如被酸或配体消耗离子）
//    则沉淀自动重新溶解。通用处理 80+ 难溶盐（示例库含 5 种代表性条目，结构可线性扩展）。
import type { Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { KSP_TABLE } from "../../data/equilibriumTables";
import { addMoles, getConcentration, getMoles, solidKey } from "../utils/vesselHelpers";
import { bisectionSolve, clamp } from "../utils/math";

export interface PrecipitationContext {
  substances: Record<string, Substance>;
}

function ionProduct(
  cationConc: number,
  cationStoich: number,
  anionConc: number,
  anionStoich: number
): number {
  return Math.pow(Math.max(cationConc, 0), cationStoich) * Math.pow(Math.max(anionConc, 0), anionStoich);
}

export function precipitationSolverTick(vessel: Vessel, ctx: PrecipitationContext): SolverEvent[] {
  const events: SolverEvent[] = [];
  const V = Math.max(vessel.volumeL, 1e-9);

  for (const [substanceId, entry] of Object.entries(KSP_TABLE)) {
    const substance = ctx.substances[substanceId];
    if (!substance) continue;
    const cationConc = getConcentration(vessel, entry.cationIonId);
    const anionConc = getConcentration(vessel, entry.anionIonId);
    const Q = ionProduct(cationConc, entry.cationStoich, anionConc, entry.anionStoich);
    const existingSolid = getMoles(vessel, solidKey(substanceId));

    if (Q > entry.Ksp * 1.0001) {
      // 过饱和：求解应沉淀的摩尔数 x，使体系回到 Q = Ksp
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
      if (x > 1e-12) {
        addMoles(vessel, entry.cationIonId, -entry.cationStoich * x);
        addMoles(vessel, entry.anionIonId, -entry.anionStoich * x);
        addMoles(vessel, solidKey(substanceId), x);
        events.push({
          solver: "precipitationSolver",
          message: `生成 ${substance.nameZh} 沉淀 ${(x * substance.molarMass).toFixed(3)} g (Q=${Q.toExponential(2)} > Ksp=${entry.Ksp.toExponential(2)})`,
          data: { substanceId, precipitatedMol: x, Q, Ksp: entry.Ksp },
        });
      }
    } else if (Q < entry.Ksp * 0.9999 && existingSolid > 1e-15) {
      // 未饱和且存在沉淀：沉淀重新溶解，直到 Q=Ksp 或沉淀耗尽
      const cationMol = getMoles(vessel, entry.cationIonId);
      const anionMol = getMoles(vessel, entry.anionIonId);
      const maxDissolve = existingSolid;
      const residual = (x: number): number => {
        const cConc = (cationMol + entry.cationStoich * x) / V;
        const aConc = (anionMol + entry.anionStoich * x) / V;
        return ionProduct(cConc, entry.cationStoich, aConc, entry.anionStoich) - entry.Ksp;
      };
      let x = bisectionSolve(residual, 0, maxDissolve, 1e-15, 200);
      x = clamp(x, 0, maxDissolve);
      if (x > 1e-12) {
        addMoles(vessel, entry.cationIonId, entry.cationStoich * x);
        addMoles(vessel, entry.anionIonId, entry.anionStoich * x);
        addMoles(vessel, solidKey(substanceId), -x);
        events.push({
          solver: "precipitationSolver",
          message: `${substance.nameZh} 沉淀重新溶解 ${(x * substance.molarMass).toFixed(3)} g (Q=${Q.toExponential(2)} < Ksp)`,
          data: { substanceId, dissolvedMol: x, Q, Ksp: entry.Ksp },
        });
      }
    }
  }
  return events;
}

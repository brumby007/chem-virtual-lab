// src/engine/solvers/phaseSolver.ts
// 1. 溶解、相变与分配引擎
// —— 依据 solubilityCurve 动态计算溶解度，过饱和析出；依据 polarityLogP/density 做
//    液液分配（萃取）；温度跨越熔沸点时标记相变事件。
import type { Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { linearInterpolate, kelvinToCelsius } from "../utils/math";
import { addMoles, getMoles, setMoles, solidKey } from "../utils/vesselHelpers";

export interface PhaseSolverContext {
  substances: Record<string, Substance>;
}

/** 根据 solubilityCurve 在当前温度下的最大溶解度（mol，针对 1L 水相近似） */
export function maxSolubleMoles(substance: Substance, temperatureC: number, waterMassG: number): number {
  if (!substance.solubilityCurve || substance.solubilityCurve.length === 0) {
    return Infinity; // 未提供溶解度曲线的物质视为无限互溶（如强酸强碱常见情形）
  }
  const gPer100g = linearInterpolate(
    substance.solubilityCurve.map((p) => ({ x: p.tempC, y: p.gPer100gWater })),
    temperatureC
  );
  const maxGrams = (gPer100g / 100) * waterMassG;
  return maxGrams / substance.molarMass;
}

/**
 * Tick：处理溶解极限/析出 + 液液分配。
 * waterMassG：当前液相中水的质量（简化：由 volumeL * 1000 * 水的质量分数近似，调用方可传入精确值）。
 */
export function phaseSolverTick(
  vessel: Vessel,
  ctx: PhaseSolverContext,
  waterMassG: number
): SolverEvent[] {
  const events: SolverEvent[] = [];
  const temperatureC = kelvinToCelsius(vessel.temperatureK);

  for (const substance of Object.values(ctx.substances)) {
    if (!substance.solubilityCurve) continue;
    const dissolvedKey = substance.id;
    const solidK = solidKey(substance.id);
    // 强电解质一旦溶解，其"已溶解"形态必须立即按化学计量解离成离子（跟
    // engine.addReagent 对液体试剂的处理一致），否则会停留在一个字面上的
    // "分子态" key 里，既不参与酸碱/沉淀/氧化还原计算，也测不出该有的颜色。
    const isStrongElectrolyte = !!substance.dissociation?.isStrong;
    const dissolved = isStrongElectrolyte ? 0 : getMoles(vessel, dissolvedKey);
    const solid = getMoles(vessel, solidK);
    if (!isStrongElectrolyte && dissolved === 0 && solid === 0) continue;
    if (isStrongElectrolyte && solid === 0) continue;

    const maxSoluble = maxSolubleMoles(substance, temperatureC, waterMassG);
    const totalPresent = solid; // 强电解质已解离部分不再以dissolvedKey计量，不重复累加

    if (totalPresent <= maxSoluble) {
      // 全部可溶：若有固体残留则继续溶解
      if (solid > 0) {
        setMoles(vessel, solidK, 0);
        if (isStrongElectrolyte) {
          for (const p of substance.dissociation!.products) {
            if (p.ionId === "H+" || p.ionId === "OH-") continue;
            addMoles(vessel, p.ionId, solid * p.stoichiometry);
          }
        } else {
          addMoles(vessel, dissolvedKey, solid);
        }
        events.push({
          solver: "phaseSolver",
          message: `${substance.nameZh}在当前温度下完全溶解`,
          data: { substanceId: substance.id, dissolvedMol: totalPresent },
        });
      }
    } else {
      // 超过溶解度：多余部分以晶体形式析出（或维持现有过量固体）。
      // 强电解质不支持"部分溶解又部分留固"这种折中记账(已解离的离子无法撤回)，
      // 简化为：能溶多少就先把对应量解离掉，其余维持固体。
      const shouldBeDissolved = Math.max(0, maxSoluble);
      const shouldBeSolid = totalPresent - shouldBeDissolved;
      if (Math.abs(shouldBeDissolved - (isStrongElectrolyte ? 0 : dissolved)) > 1e-9) {
        setMoles(vessel, solidK, shouldBeSolid);
        if (isStrongElectrolyte) {
          for (const p of substance.dissociation!.products) {
            if (p.ionId === "H+" || p.ionId === "OH-") continue;
            addMoles(vessel, p.ionId, shouldBeDissolved * p.stoichiometry);
          }
        } else {
          setMoles(vessel, dissolvedKey, shouldBeDissolved);
        }
        events.push({
          solver: "phaseSolver",
          message: `${substance.nameZh}过饱和，析出晶体 ${((shouldBeSolid) * substance.molarMass).toFixed(2)} g`,
          data: { substanceId: substance.id, precipitatedMol: shouldBeSolid },
        });
      }
    }
  }

  partitionImmiscibleLiquids(vessel, ctx, events);
  return events;
}

/**
 * 液液分配（萃取）：根据 polarityLogP 判断物质在"水相/有机相"中的分配系数，
 * 简化为 Nernst 分配定律：K_d ≈ 10^logP（logP 越高越偏向有机相）。
 */
function partitionImmiscibleLiquids(
  vessel: Vessel,
  ctx: PhaseSolverContext,
  events: SolverEvent[]
): void {
  const organicLayer = vessel.layers.find((l) => l.kind === "organic");
  const aqueousLayer = vessel.layers.find((l) => l.kind === "aqueous");
  if (!organicLayer || !aqueousLayer) return; // 未形成分层（如未加入不互溶有机溶剂）则跳过

  for (const substance of Object.values(ctx.substances)) {
    const totalInAqueous = aqueousLayer.moles.get(substance.id) ?? 0;
    const totalInOrganic = organicLayer.moles.get(substance.id) ?? 0;
    const totalMol = totalInAqueous + totalInOrganic;
    if (totalMol <= 1e-12) continue;

    const Kd = Math.pow(10, substance.polarityLogP); // 有机相/水相 浓度比
    const Vorg = Math.max(organicLayer.volumeL, 1e-6);
    const Vaq = Math.max(aqueousLayer.volumeL, 1e-6);
    // totalMol = Caq*Vaq + Corg*Vorg, Corg = Kd*Caq
    const Caq = totalMol / (Vaq + Kd * Vorg);
    const Corg = Kd * Caq;
    const newAq = Caq * Vaq;
    const newOrg = Corg * Vorg;

    if (Math.abs(newAq - totalInAqueous) > 1e-9) {
      aqueousLayer.moles.set(substance.id, newAq);
      organicLayer.moles.set(substance.id, newOrg);
      events.push({
        solver: "phaseSolver",
        message: `${substance.nameZh}在水相/有机相间重新分配 (Kd=${Kd.toExponential(2)})`,
        data: { substanceId: substance.id, aqueousMol: newAq, organicMol: newOrg },
      });
    }
  }
}

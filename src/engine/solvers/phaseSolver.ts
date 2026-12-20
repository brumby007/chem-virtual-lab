// src/engine/solvers/phaseSolver.ts
// 1. 溶解、相变与分配引擎
// —— 依据 solubilityCurve 动态计算溶解度，过饱和析出；依据 polarityLogP/density 做
//    液液分配（萃取/分层）；温度跨越熔沸点时标记相变事件；干冰升华。
import type { Ion, PhaseLayer, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { linearInterpolate, kelvinToCelsius } from "../utils/math";
import { addMoles, getMoles, setMoles, solidKey } from "../utils/vesselHelpers";
import { mixColorForMoles } from "../utils/colorMix";

export interface PhaseSolverContext {
  substances: Record<string, Substance>;
  ions?: Record<string, Ion>;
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

interface SublimationRule {
  solidId: string;
  gasId: string;
  rateMolPerSec: number;
  descriptionZh: string;
}

/** 易升华固体：常压下固→气直接转变（ΔH_sub 通过 DryIce 的 deltaHf 与 CO2(g) 差值体现） */
const SUBLIMATION_RULES: SublimationRule[] = [
  {
    solidId: "DryIce",
    gasId: "CO2",
    rateMolPerSec: 0.05,
    descriptionZh: "干冰升华吸热：CO2(s) → CO2(g)↑，周围温度显著下降",
  },
];

/**
 * Tick：处理溶解极限/析出 + 升华 + 液液分层/分配。
 * waterMassG：当前液相中水的质量（简化：由 volumeL * 1000 * 水的质量分数近似，调用方可传入精确值）。
 */
export function phaseSolverTick(
  vessel: Vessel,
  ctx: PhaseSolverContext,
  waterMassG: number
): SolverEvent[] {
  const events: SolverEvent[] = [];
  const temperatureC = kelvinToCelsius(vessel.temperatureK);

  // ---- 易升华固体 ----
  for (const rule of SUBLIMATION_RULES) {
    const solidMol = getMoles(vessel, solidKey(rule.solidId));
    if (solidMol <= 1e-12) continue;
    const amount = Math.min(solidMol, rule.rateMolPerSec);
    if (amount <= 1e-12) continue;
    addMoles(vessel, solidKey(rule.solidId), -amount);
    addMoles(vessel, `${rule.gasId}(g)`, amount);
    events.push({
      solver: "phaseSolver",
      message: rule.descriptionZh,
      data: { substanceId: rule.solidId, gasId: rule.gasId, sublimedMol: amount },
    });
  }

  // ---- 溶解 / 结晶析出 ----
  for (const substance of Object.values(ctx.substances)) {
    if (!substance.solubilityCurve) continue;
    const dissolvedKey = substance.id;
    const solidK = solidKey(substance.id);
    // 强电解质一旦溶解，其"已溶解"形态必须立即按化学计量解离成离子（跟
    // engine.addReagent 对液体试剂的处理一致），否则会停留在一个字面上的
    // "分子态" key 里，既不参与酸碱/沉淀/氧化还原计算，也测不出该有的颜色。
    const isStrongElectrolyte = !!substance.dissociation?.isStrong;
    const products = (substance.dissociation?.products ?? []).filter(
      (p) => p.ionId !== "H+" && p.ionId !== "OH-"
    );
    const solid = getMoles(vessel, solidK);

    let dissolved: number;
    if (isStrongElectrolyte) {
      // 已溶解量按解离出的离子池反推（H2O 结晶水不计入限值）
      const ionizing = products.filter((p) => p.ionId !== "H2O");
      if (ionizing.length === 0) {
        dissolved = 0;
      } else {
        dissolved = Math.min(
          ...ionizing.map((p) => getMoles(vessel, p.ionId) / Math.max(p.stoichiometry, 1e-9))
        );
      }
      if (!Number.isFinite(dissolved)) dissolved = 0;
    } else {
      dissolved = getMoles(vessel, dissolvedKey);
    }
    if (dissolved <= 1e-12 && solid <= 1e-12) continue;

    const maxSoluble = maxSolubleMoles(substance, temperatureC, waterMassG);
    const totalPresent = solid + dissolved;

    if (totalPresent <= maxSoluble + 1e-12) {
      // 全部可溶：若有固体残留则继续溶解
      if (solid > 1e-12) {
        setMoles(vessel, solidK, 0);
        if (isStrongElectrolyte) {
          for (const p of products) {
            addMoles(vessel, p.ionId, solid * p.stoichiometry);
            if (p.ionId === "H2O") {
              vessel.volumeL += (solid * p.stoichiometry * 18.015) / 1000;
            }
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
      // 超过溶解度：多余部分以晶体形式析出，或未溶固体部分溶解
      const shouldBeDissolved = Math.max(0, maxSoluble);
      const shouldBeSolid = totalPresent - shouldBeDissolved;
      if (solid > shouldBeSolid + 1e-12) {
        // 固体过多：溶解一部分 (solid - shouldBeSolid)
        const dissolveAmt = solid - shouldBeSolid;
        setMoles(vessel, solidK, shouldBeSolid);
        if (isStrongElectrolyte) {
          for (const p of products) {
            addMoles(vessel, p.ionId, dissolveAmt * p.stoichiometry);
            if (p.ionId === "H2O") {
              vessel.volumeL += (dissolveAmt * p.stoichiometry * 18.015) / 1000;
            }
          }
        } else {
          setMoles(vessel, dissolvedKey, dissolved + dissolveAmt);
        }
        events.push({
          solver: "phaseSolver",
          message: `${substance.nameZh}部分溶解 ${(dissolveAmt * substance.molarMass).toFixed(2)} g`,
          data: { substanceId: substance.id, dissolvedMol: dissolveAmt },
        });
      } else if (solid < shouldBeSolid - 1e-12) {
        // 过饱和：从离子池/溶解态析出
        const precipitateAmt = shouldBeSolid - solid;
        if (isStrongElectrolyte) {
          // 只扣除实际解离出的离子量，避免把非化学来源的离子扣成负数
          const maxIonRemoval = Math.min(
            ...products
              .filter((p) => p.ionId !== "H2O")
              .map((p) => getMoles(vessel, p.ionId) / Math.max(p.stoichiometry, 1e-9))
          );
          const delta = Math.min(precipitateAmt, Number.isFinite(maxIonRemoval) ? maxIonRemoval : precipitateAmt);
          if (delta <= 1e-12) continue;
          for (const p of products) {
            addMoles(vessel, p.ionId, -delta * p.stoichiometry);
            if (p.ionId === "H2O") {
              vessel.volumeL = Math.max(0.001, vessel.volumeL - (delta * p.stoichiometry * 18.015) / 1000);
            }
          }
          setMoles(vessel, solidK, solid + delta);
          events.push({
            solver: "phaseSolver",
            message: `${substance.nameZh}过饱和，析出晶体 ${(delta * substance.molarMass).toFixed(2)} g`,
            data: { substanceId: substance.id, precipitatedMol: delta },
          });
        } else {
          const delta = Math.min(precipitateAmt, dissolved);
          if (delta <= 1e-12) continue;
          setMoles(vessel, dissolvedKey, dissolved - delta);
          setMoles(vessel, solidK, solid + delta);
          events.push({
            solver: "phaseSolver",
            message: `${substance.nameZh}过饱和，析出晶体 ${(delta * substance.molarMass).toFixed(2)} g`,
            data: { substanceId: substance.id, precipitatedMol: delta },
          });
        }
      }
    }
  }

  updateLiquidLayers(vessel, ctx, events);
  return events;
}

function parseRgbaString(str: string): { r: number; g: number; b: number; a: number } {
  const m = str.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
  if (!m) return { r: 190, g: 225, b: 245, a: 0.35 };
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Number(m[4]) : 1,
  };
}

/**
 * 液-液分层与萃取分配（Nernst 分配定律 Kd ≈ 10^logP）：
 * 当体系同时存在水相与不互溶有机溶剂（stateAtSTP=liquid 且 polarityLogP>=2）时，
 * 按密度把两相由下至上排列；溶质按 logP 在两相间分配。
 */
function updateLiquidLayers(vessel: Vessel, ctx: PhaseSolverContext, events: SolverEvent[]): void {
  const waterMol = vessel.moles.get("H2O") ?? 0;
  const liquidEntries: [string, number][] = [];
  for (const [k, n] of vessel.moles.entries()) {
    if (n <= 1e-12) continue;
    if (k.endsWith("(s)") || k.endsWith("(g)")) continue;
    liquidEntries.push([k, n]);
  }
  const isOrganicSolvent = (k: string): boolean => {
    if (k === "H2O") return false;
    const s = ctx.substances[k];
    return !!s && s.stateAtSTP === "liquid" && s.polarityLogP >= 2;
  };
  const organicSolventEntries = liquidEntries.filter(([k]) => isOrganicSolvent(k));
  if (waterMol <= 1e-9 || organicSolventEntries.length === 0) {
    if (vessel.layers.length > 0) vessel.layers = [];
    return;
  }

  const volOf = (k: string, n: number): number => {
    const s = ctx.substances[k];
    const dens = s?.density && s.density > 0 ? s.density : 1;
    const M = s?.molarMass && s.molarMass > 0 ? s.molarMass : 18.015;
    return (n * M) / (dens * 1000);
  };

  let orgVol = 0;
  for (const [k, n] of organicSolventEntries) orgVol += volOf(k, n);
  let aqVol = 0;
  for (const [k, n] of liquidEntries) {
    if (isOrganicSolvent(k)) continue;
    const s = ctx.substances[k];
    if (k === "H2O") aqVol += (n * 18.015) / 1000;
    else if (s && s.stateAtSTP === "liquid" && (s.polarityLogP ?? 0) < 2) aqVol += volOf(k, n);
  }
  if (aqVol <= 1e-9) aqVol = Math.max(vessel.volumeL - orgVol, 1e-3);

  const aqMoles = new Map<string, number>();
  const orgMoles = new Map<string, number>();
  for (const [k, n] of liquidEntries) {
    if (isOrganicSolvent(k)) {
      orgMoles.set(k, n);
      continue;
    }
    if (k === "H2O") {
      aqMoles.set(k, n);
      continue;
    }
    const s = ctx.substances[k];
    if (!s) {
      // 离子 / 未登记物质留在水相
      aqMoles.set(k, n);
      continue;
    }
    if (s.stateAtSTP === "liquid") {
      const logP = s.polarityLogP ?? 0;
      if (logP < 2) {
        aqMoles.set(k, n);
      } else {
        const Kd = Math.pow(10, logP);
        const fOrg = (Kd * orgVol) / (aqVol + Kd * orgVol);
        if (fOrg > 1e-9) orgMoles.set(k, n * fOrg);
        if (1 - fOrg > 1e-9) aqMoles.set(k, n * (1 - fOrg));
      }
      continue;
    }
    // 溶解态溶质/固体（如 I2）按 logP 分配
    if (typeof s.polarityLogP === "number") {
      const Kd = Math.pow(10, s.polarityLogP);
      const fOrg = (Kd * orgVol) / (aqVol + Kd * orgVol);
      if (fOrg > 1e-9) orgMoles.set(k, n * fOrg);
      if (1 - fOrg > 1e-9) aqMoles.set(k, n * (1 - fOrg));
    } else {
      aqMoles.set(k, n);
    }
  }

  const pH = vessel.history.length > 0 ? vessel.history[vessel.history.length - 1].pH ?? 7 : 7;
  // 有机相密度：取占比最大的有机溶剂密度
  let mainOrgId = organicSolventEntries[0][0];
  let mainOrgMol = -1;
  for (const [k, n] of organicSolventEntries) {
    if (n > mainOrgMol) {
      mainOrgMol = n;
      mainOrgId = k;
    }
  }
  const orgDensity = ctx.substances[mainOrgId]?.density ?? 1.0;
  const aqLayer: PhaseLayer = {
    kind: "aqueous",
    moles: aqMoles,
    volumeL: Math.max(aqVol, 1e-6),
    colorRGBA: parseRgbaString(mixColorForMoles(aqMoles, pH)),
  };
  const orgLayer: PhaseLayer = {
    kind: "organic",
    moles: orgMoles,
    volumeL: Math.max(orgVol, 1e-6),
    colorRGBA: parseRgbaString(mixColorForMoles(orgMoles, pH)),
  };
  // 由下至上排列：密度大的在下
  vessel.layers = orgDensity > 1.0 ? [orgLayer, aqLayer] : [aqLayer, orgLayer];
  events.push({
    solver: "phaseSolver",
    message: `液相分层：水相与有机相按密度分层（有机相密度 ${orgDensity.toFixed(2)} g/mL，${orgDensity > 1 ? "在下层" : "在上层"}）`,
    data: { layerCount: 2 },
  });
}

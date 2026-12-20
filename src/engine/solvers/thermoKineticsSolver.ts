// src/engine/solvers/thermoKineticsSolver.ts
// 6. 热力学与反应动力学引擎
// —— 由反应前后各物种摩尔数变化 x 标准生成焓，推导真实反应焓变 ΔH，
//    再用容器总热容换算温升/温降；并提供阿伦尼乌斯速率门槛供其他求解器判断"能否触发"。
import type { Ion, Substance, Vessel } from "../../types/chemistry";
import { arrheniusRateConstant, R_GAS } from "../utils/math";

export interface ThermoContext {
  substances: Record<string, Substance>;
  ions: Record<string, Ion>;
}

function deltaHfOf(key: string, ctx: ThermoContext): number | undefined {
  const bare = key.replace(/\(s\)$|\(g\)$/, "");
  if (ctx.substances[bare]) return ctx.substances[bare].deltaHf;
  if (ctx.ions[bare]) return ctx.ions[bare].deltaHfAq;
  return undefined;
}

function specificHeatOf(key: string, ctx: ThermoContext): number | undefined {
  const bare = key.replace(/\(s\)$|\(g\)$/, "");
  return ctx.substances[bare]?.specificHeat;
}
function molarMassOf(key: string, ctx: ThermoContext): number | undefined {
  const bare = key.replace(/\(s\)$|\(g\)$/, "");
  return ctx.substances[bare]?.molarMass ?? ctx.ions[bare]?.molarMass;
}

/** ΔH_reaction(kJ) = Σ Δn_i * ΔHf_i，对比 Tick 前后整个容器的摩尔数快照 */
export function computeDeltaH(
  preMoles: Map<string, number>,
  postMoles: Map<string, number>,
  ctx: ThermoContext
): number {
  const keys = new Set<string>([...preMoles.keys(), ...postMoles.keys()]);
  let deltaH = 0;
  for (const key of keys) {
    const Hf = deltaHfOf(key, ctx);
    if (Hf === undefined) continue;
    const dn = (postMoles.get(key) ?? 0) - (preMoles.get(key) ?? 0);
    deltaH += dn * Hf;
  }
  return deltaH; // kJ
}

/** 容器总热容 (J/K)：水相质量*4.184 + 各溶质按 specificHeat 加权（简化近似） */
export function totalHeatCapacityJPerK(vessel: Vessel, ctx: ThermoContext): number {
  const waterMassG = vessel.volumeL * 1000; // 简化：液相近似为水，1L≈1000g
  let capacity = waterMassG * 4.184;
  for (const [key, n] of vessel.moles.entries()) {
    if (key === "H2O") continue;
    const cp = specificHeatOf(key, ctx);
    const M = molarMassOf(key, ctx);
    if (cp !== undefined && M !== undefined) {
      capacity += n * M * cp;
    }
  }
  return Math.max(capacity, 1.0);
}

/**
 * 应用反应焓变引起的温度变化，并叠加外部加热功率(本生灯等)。
 * 放热(ΔH<0)使温度升高；吸热(ΔH>0)使温度降低。
 */
export function applyThermalChange(
  vessel: Vessel,
  deltaH_kJ: number,
  ctx: ThermoContext,
  dtSeconds: number
): { deltaTK: number; heatCapacityJPerK: number } {
  const heatCapacity = totalHeatCapacityJPerK(vessel, ctx);
  const Q_released_J = -deltaH_kJ * 1000; // 放热为正
  let deltaT = Q_released_J / heatCapacity;

  if (vessel.heatInputRateW && vessel.heatInputRateW > 0) {
    deltaT += (vessel.heatInputRateW * dtSeconds) / heatCapacity;
  }

  vessel.temperatureK += deltaT;
  return { deltaTK: deltaT, heatCapacityJPerK: heatCapacity };
}

/** 阿伦尼乌斯速率常数门槛：返回 0~1 的"反应被触发程度"，用于有机/慢反应的点火判定 */
export function arrheniusActivationGate(
  preExponentialA: number,
  activationEnergyJPerMol: number,
  temperatureK: number,
  referenceRateForFullActivation = 1.0
): number {
  const k = arrheniusRateConstant(preExponentialA, activationEnergyJPerMol, temperatureK);
  return Math.max(0, Math.min(1, k / referenceRateForFullActivation));
}

/** 室温下反应能垒估计：给定 Ea，判断在给定温度/是否点火条件下能否显著进行 */
export function canOvercomeActivationEnergy(
  activationEnergyJPerMol: number,
  temperatureK: number,
  sparkOrUvActive: boolean,
  catalystPresent: boolean
): boolean {
  if (sparkOrUvActive) return true; // 电火花/紫外光直接提供活化能
  const effectiveEa = catalystPresent ? activationEnergyJPerMol * 0.3 : activationEnergyJPerMol; // 催化剂降低活化能
  // 粗略判据：k=A*exp(-Ea/RT) 中指数项需不过小，这里用 Ea/RT < 阈值近似"常温可反应"
  return effectiveEa / (R_GAS * temperatureK) < 25;
}

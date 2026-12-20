// src/engine/solvers/thermoKineticsSolver.ts
// 6. 热力学与反应动力学引擎
// —— 由反应前后各物种摩尔数变化 x 标准生成焓，推导真实反应焓变 ΔH，
//    再用容器总热容换算温升/温降；并提供阿伦尼乌斯速率门槛供其他求解器判断"能否触发"。
//    同时处理沸腾平台：液体升温至沸点后部分热量转为汽化潜热，温度不再无限上升。
import type { Ion, Substance, Vessel } from "../../types/chemistry";
import { arrheniusRateConstant, R_GAS } from "../utils/math";
import { addMoles, getMoles } from "../utils/vesselHelpers";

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

// 常见液体标准汽化焓 (J/mol)，数据表缺省时使用通用近似值
const HVAP_J_PER_MOL: Record<string, number> = {
  H2O: 40650,
  C2H5OH: 38560,
  CH3OH: 35210,
  CCl4: 29960,
  CHCl3: 29300,
  C6H6: 30720,
  CH3COOH: 52300,
  Br2: 29160,
};
function heatOfVaporizationJPerMol(id: string): number {
  return HVAP_J_PER_MOL[id] ?? 40000;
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

/**
 * 容器总热容 (J/K)：按容器中真实液态水的摩尔数折质量（1mL≈1g）再乘比热，
 * 叠加溶质按 specificHeat 的质量加权；无液态水时回退到按体积估算的水当量，
 * 兼容"只有非水溶剂/尚未加水的空容器"的简化场景。
 */
export function totalHeatCapacityJPerK(vessel: Vessel, ctx: ThermoContext): number {
  const waterMol = vessel.moles.get("H2O") ?? 0;
  const waterMassG = waterMol > 1e-12 ? waterMol * 18.015 : vessel.volumeL * 1000;
  let capacity = waterMassG * 4.184;
  for (const [key, n] of vessel.moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    if (key === "H2O" || key === "H+" || key === "OH-") continue;
    const cp = specificHeatOf(key, ctx);
    const M = molarMassOf(key, ctx);
    if (cp !== undefined && M !== undefined) {
      capacity += n * M * cp;
    }
  }
  return Math.max(capacity, 1.0);
}

interface BoilingLiquid {
  id: string;
  boilingPointC: number;
  moles: number;
}

/** 当前容器中沸点最低的可见液体（水/乙醇/有机溶剂等），用于判断沸腾平台 */
function lowestBoilingLiquid(vessel: Vessel, ctx: ThermoContext): BoilingLiquid | null {
  let best: BoilingLiquid | null = null;
  for (const [key, n] of vessel.moles.entries()) {
    // 痕量/稀释溶质（如 100mL 水中的 0.005 mol 乙醛）不构成独立可沸腾的宏观液相，
    // 否则其低沸点会让它一受热就被整份汽化带走，无法参与液相反应。
    if (n < 0.01) continue;
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    const s = ctx.substances[key];
    if (!s) continue;
    if (s.stateAtSTP !== "liquid") continue;
    const bp = s.boilingPoint;
    if (typeof bp !== "number" || !Number.isFinite(bp)) continue;
    if (!best || bp < best.boilingPointC) {
      best = { id: key, boilingPointC: bp, moles: n };
    }
  }
  return best;
}

/**
 * 应用反应焓变引起的温度变化，并叠加外部加热功率(本生灯等)。
 * 放热(ΔH<0)使温度升高；吸热(ΔH>0)使温度降低。
 * 液体升温至沸点后维持沸腾平台：多余热量用于汽化液体，产生 `${id}(g)` 并减少液相体积。
 */
export function applyThermalChange(
  vessel: Vessel,
  deltaH_kJ: number,
  ctx: ThermoContext,
  dtSeconds: number,
  includeHeatInput = true
): { deltaTK: number; heatCapacityJPerK: number } {
  const startT = vessel.temperatureK;
  const heatCapacity = totalHeatCapacityJPerK(vessel, ctx);
  const Q_released_J = -deltaH_kJ * 1000; // 放热为正
  const heatInputJ = includeHeatInput && vessel.heatInputRateW && vessel.heatInputRateW > 0 ? vessel.heatInputRateW * dtSeconds : 0;
  let Q = Q_released_J + heatInputJ; // 净输入热量 (J)
  let T = startT;

  if (Q < 0) {
    // 净吸热/冷却：直接降温（不涉及凝结回流，简化模型）
    T += Q / heatCapacity;
    vessel.temperatureK = T;
    return { deltaTK: T - startT, heatCapacityJPerK: heatCapacity };
  }

  let guard = 0;
  while (Q > 1e-9 && guard < 12) {
    guard += 1;
    const liquid = lowestBoilingLiquid(vessel, ctx);
    if (!liquid) break; // 没有可沸腾的液体：剩余热量全部用于升温
    const cap = totalHeatCapacityJPerK(vessel, ctx);
    // +1e-4 K 补偿浮点误差，确保温度计数稳定落在/略高于沸点（不会显示 99.99999°C 判不出沸腾）
    const bpK = liquid.boilingPointC + 273.15 + 1e-4;
    if (T < bpK - 1e-9) {
      const Q_needed = cap * (bpK - T);
      if (Q < Q_needed) {
        T += Q / cap;
        Q = 0;
        break;
      }
      T = bpK;
      Q -= Q_needed;
    }
    // 已到沸点：热量转化为汽化潜热
    const nAvail = getMoles(vessel, liquid.id);
    if (nAvail <= 1e-12) break;
    const hvap = heatOfVaporizationJPerMol(liquid.id);
    const nvap = Math.min(nAvail, Q / hvap);
    if (nvap > 1e-15) {
      addMoles(vessel, liquid.id, -nvap);
      addMoles(vessel, `${liquid.id}(g)`, nvap);
      const s = ctx.substances[liquid.id];
      const M = s?.molarMass ?? 18.015;
      const dens = s?.density && s.density > 0 ? s.density : 1.0;
      vessel.volumeL = Math.max(0, vessel.volumeL - (nvap * M) / (dens * 1000));
      Q -= nvap * hvap;
    }
    if (nvap < nAvail - 1e-15) {
      // 剩余热量不足以继续汽化：散热结束，温度保持沸点
      Q = 0;
      break;
    }
    // 该液体已全部蒸干：继续尝试下一沸点液体（若还有热量）
  }
  if (Q > 1e-9) {
    const cap = Math.max(totalHeatCapacityJPerK(vessel, ctx), 1.0);
    T += Q / cap;
  }
  vessel.temperatureK = T;
  return { deltaTK: T - startT, heatCapacityJPerK: totalHeatCapacityJPerK(vessel, ctx) };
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

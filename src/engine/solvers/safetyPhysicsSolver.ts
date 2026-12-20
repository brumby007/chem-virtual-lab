// src/engine/solvers/safetyPhysicsSolver.ts
// 8. 实验室安全与极限物理仿真
// —— 用 PV=nRT 实时计算密闭容器压强，超压触发裂纹/爆裂事件；
//    监测有毒/易燃气体逸出速率（联动通风橱）；提供稀释顺序/热失控等定性安全判定。
import type { SafetyIncident, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { R_GAS_ATM } from "../utils/math";
import { getMoles, setMoles } from "../utils/vesselHelpers";

export interface SafetyContext {
  substances: Record<string, Substance>;
}

const HEADSPACE_L = 0.5; // 简化假设：容器顶部气相空间体积
const RUPTURE_PRESSURE_ATM = 5.0; // 简化：超过 5 atm 视为超压裂爆阈值
const TOXIC_RELEASE_WARN_MOL_PER_S = 0.001;
const THERMAL_RUNAWAY_DK_PER_S = 2.0; // 每秒升温超过 2K 视为潜在热失控

export interface SafetyTickResult {
  events: SolverEvent[];
  incidents: SafetyIncident[];
}

export function safetyPhysicsSolverTick(
  vessel: Vessel,
  ctx: SafetyContext,
  dtSeconds: number,
  tSeconds: number,
  previousTemperatureK?: number
): SafetyTickResult {
  const events: SolverEvent[] = [];
  const incidents: SafetyIncident[] = [];

  // ---- 密闭容器压强：PV=nRT ----
  let totalGasMol = 0;
  for (const [key, n] of vessel.moles.entries()) {
    if (key.endsWith("(g)")) totalGasMol += n;
  }
  if (vessel.isSealed) {
    vessel.pressureAtm = (totalGasMol * R_GAS_ATM * vessel.temperatureK) / HEADSPACE_L;
    events.push({
      solver: "safetyPhysicsSolver",
      message: `密闭容器压强 = ${vessel.pressureAtm.toFixed(2)} atm`,
      data: { pressureAtm: vessel.pressureAtm, totalGasMol },
    });
    if (vessel.pressureAtm > RUPTURE_PRESSURE_ATM) {
      incidents.push({
        tSeconds,
        type: "overpressure_rupture",
        description: `容器内压强达到 ${vessel.pressureAtm.toFixed(2)} atm，超过安全阈值 ${RUPTURE_PRESSURE_ATM} atm，玻璃器皿裂爆！`,
        severity: 4,
      });
      // 事故后：容器失压，气体泄出
      for (const [key] of vessel.moles.entries()) {
        if (key.endsWith("(g)")) setMoles(vessel, key, 0);
      }
      vessel.pressureAtm = 1.0;
      vessel.isSealed = false;
    }
  } else {
    vessel.pressureAtm = 1.0; // 非密闭容器近似维持常压，气体自由逸出
  }

  // ---- 有毒/易燃气体逸出监测 ----
  for (const [key, n] of vessel.moles.entries()) {
    if (!key.endsWith("(g)")) continue;
    const bareId = key.slice(0, -3);
    const substance = ctx.substances[bareId];
    if (!substance) continue;
    const isHazardGas = substance.safety.special?.includes("TOX") || substance.flammability >= 3;
    if (!isHazardGas) continue;
    const releaseRate = n / Math.max(dtSeconds, 1e-9);
    if (releaseRate > TOXIC_RELEASE_WARN_MOL_PER_S && !vessel.ventilationActive) {
      incidents.push({
        tSeconds,
        type: "toxic_release",
        description: `检测到有毒/易燃气体 ${substance.nameZh} 逸出速率 ${releaseRate.toExponential(2)} mol/s，建议立即开启通风橱！`,
        severity: 3,
      });
    }
  }

  // ---- 热失控检测 ----
  if (previousTemperatureK !== undefined && dtSeconds > 0) {
    const dT = (vessel.temperatureK - previousTemperatureK) / dtSeconds;
    if (dT > THERMAL_RUNAWAY_DK_PER_S) {
      incidents.push({
        tSeconds,
        type: "thermal_runaway",
        description: `容器温度以 ${dT.toFixed(2)} K/s 的速率急剧上升，存在放热失控风险！`,
        severity: 3,
      });
    }
  }

  return { events, incidents };
}

/**
 * 浓酸稀释顺序安全判定：正确操作应"酸入水"，若反向操作("水入酸")
 * 则局部放热集中导致暴沸飞溅。纯函数，供 UI/测试在加料动作发生时调用。
 */
export function checkDilutionOrderHazard(
  concentratedAcidDensity: number,
  pouredWaterIntoAcid: boolean
): SafetyIncident | null {
  if (!pouredWaterIntoAcid) return null; // 正确操作：酸入水，无事故
  return {
    tSeconds: 0,
    type: "bumping",
    description: "将水倒入浓酸（密度较大）中，局部剧烈放热导致暴沸飞溅！正确操作应为'酸入水，沿器壁慢慢倒入并搅拌'。",
    severity: 3,
  };
}

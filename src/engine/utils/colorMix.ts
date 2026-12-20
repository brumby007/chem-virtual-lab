// src/engine/utils/colorMix.ts
// 液相混色工具（引擎层与渲染层共用，避免两处重复实现漂移）：
//   - 同时支持中性分子物质(SUBSTANCES_V2)与离子(IONS)的 colorAq；
//   - 指示剂按当前 pH 通过 getIndicatorColor 动态显色（与浓度无关，微量即可显色）；
//   - 若干定性特征显色（淀粉+碘蓝黑、苯酚+Fe3+ 紫色）。
import type { Vessel } from "../../types/chemistry";
import { SUBSTANCES_V2 } from "../../data/substances/merged";
import { IONS } from "../../data/ions";
import { findIndicatorDef, getIndicatorColor } from "../solvers/acidBaseSolver";

const DEFAULT_WATER_COLOR = "rgba(190, 225, 245, 0.35)";

function latestPH(vessel?: Vessel): number {
  if (vessel && vessel.history.length > 0) {
    const pH = vessel.history[vessel.history.length - 1].pH;
    if (typeof pH === "number" && Number.isFinite(pH)) return pH;
  }
  return 7;
}

function m(moles: Map<string, number>, key: string): number {
  return moles.get(key) ?? 0;
}

export function mixColorForMoles(moles: Map<string, number>, pH: number): string {
  // ---- 特征显色优先 ----
  // 淀粉 + 碘（碘伏/碘单质）→ 蓝黑色包合物
  if (m(moles, "Starch") > 1e-9 && (m(moles, "PovidoneIodine") > 1e-9 || m(moles, "I2") > 1e-9 || m(moles, "I2(g)") > 1e-9)) {
    return "rgba(20, 25, 60, 0.9)";
  }
  // 酚类 + Fe3+ → 紫色配合显色
  if (m(moles, "Fe3+") > 1e-9) {
    for (const [key, n] of moles.entries()) {
      if (n <= 1e-9) continue;
      const s = SUBSTANCES_V2[key];
      if (s?.functionalGroups?.includes("phenol")) {
        return "rgba(150, 40, 150, 0.9)";
      }
    }
  }

  let rSum = 0, gSum = 0, bSum = 0, aSum = 0, wSum = 0;
  for (const [key, n] of moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    if (n <= 0) continue;
    const substance = SUBSTANCES_V2[key];
    const ion = IONS[key];
    // 指示剂：按 pH 显色，跳过其静态 colorAq（多数指示剂纯态色为白/透明，会把实验颜色冲淡）
    if (substance?.category === "indicator" || (findIndicatorDef(key) && !ion)) {
      const c = getIndicatorColor(key, pH);
      if (c.a > 0.01) {
        const w = 1;
        rSum += c.r * w;
        gSum += c.g * w;
        bSum += c.b * w;
        aSum += c.a * w;
        wSum += w;
      }
      continue;
    }
    const color = substance?.colorAq ?? ion?.colorAq;
    if (!color) continue;
    const w = Math.min(n, 5);
    rSum += color.r * w;
    gSum += color.g * w;
    bSum += color.b * w;
    aSum += color.a * w;
    wSum += w;
  }
  if (wSum === 0) return DEFAULT_WATER_COLOR;
  const a = Math.max(0.25, Math.min(0.9, aSum / wSum));
  return `rgba(${Math.round(rSum / wSum)}, ${Math.round(gSum / wSum)}, ${Math.round(bSum / wSum)}, ${a})`;
}

export function mixLiquidColor(vessel: Vessel): string {
  return mixColorForMoles(vessel.moles, latestPH(vessel));
}

export { latestPH, DEFAULT_WATER_COLOR };

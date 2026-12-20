// src/render/visualStateAdapter.ts
// 「引擎数据 → 视觉状态」映射适配器。
// 从容器的真实状态(Vessel + 物质数据库)中提取连续的视觉驱动参数，供 Canvas 渲染层使用。
// 本文件不依赖任何渲染/DOM API，是纯函数，可独立单测。
import type { Vessel } from "../types/chemistry";
import { SUBSTANCES_V2 } from "../data/substances/merged";
import { kelvinToCelsius } from "../engine/utils/math";

export type PrecipitateTexture = "flocculent" | "crystalline" | "powder";

export interface GasEvolutionVisual {
  gasId: string;
  colorRGBA: string;
  rate: number; // 0~1 归一化生成速率（用于控制气泡密度/上升速度）
  bubbleSize: number; // 气泡尺寸系数 0~1
}

export interface PrecipitateLayerVisual {
  id: string;
  nameZh: string;
  colorRGBA: string;
  heightFraction: number; // 0~1，占容器可视高度的比例
  texture: PrecipitateTexture;
  massG: number;
}

export interface LiquidPhaseVisual {
  colorRGBA: string;
  turbidity: number; // 0~1，浑浊度（影响绘制时的噪点/透明度扰动）
  heightFraction: number; // 该层占总液高的比例，由下至上排列，总和应为1
  kind: "aqueous" | "organic";
}

export interface ThermalVisual {
  exothermicIntensity: number; // 0~1，强放热视觉强度（蒸汽急促+边缘微红光圈）
  endothermicIntensity: number; // 0~1，强吸热/低温视觉强度（外壁结霜/雾气下沉）
}

export interface VisualState {
  tempC: number;
  heatIntensity: number; // 0~1，加热强度（底部热光晕）
  boilingIntensity: number; // 0~1，沸腾程度：<0 不沸腾，0~0.6 预沸微气泡，0.6~1 剧烈翻滚
  gasEvolution: GasEvolutionVisual[];
  precipitateLayers: PrecipitateLayerVisual[];
  liquidPhases: LiquidPhaseVisual[];
  thermalVisual: ThermalVisual;
  isStirring: boolean;
  isSealed: boolean;
  pressureAtm: number;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

/** 估计当前混合液的近似沸点（简化：取水的沸点100°C为基准，若水含量极低则退化为该液相中含量最高的液态物质的沸点） */
function estimateMixtureBoilingPointC(vessel: Vessel): number {
  let waterMol = vessel.moles.get("H2O") ?? 0;
  if (waterMol > 1e-6) return 100;
  let best: { id: string; mol: number } | null = null;
  for (const [key, n] of vessel.moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    const s = SUBSTANCES_V2[key];
    if (!s || s.stateAtSTP !== "liquid") continue;
    if (!best || n > best.mol) best = { id: key, mol: n };
  }
  return best ? SUBSTANCES_V2[best.id].boilingPoint : 100;
}

function computeBoilingIntensity(tempC: number, bpC: number): number {
  if (bpC <= -200) return 0;
  const ratio = tempC / bpC;
  if (!isFinite(ratio) || ratio < 0.85) return 0;
  if (ratio < 1.0) return ((ratio - 0.85) / 0.15) * 0.6; // 预沸：细密小气泡
  return clamp01(0.6 + (ratio - 1.0) * 2); // 正式沸腾：剧烈翻滚
}

function classifyPrecipitateTexture(substanceId: string): PrecipitateTexture {
  const s = SUBSTANCES_V2[substanceId];
  if (!s) return "crystalline";
  if (s.category === "metal") return "powder";
  const formula = s.formula;
  // 氢氧化物/碱式盐类沉淀通常呈疏松絮状
  if (/\(OH\)/.test(formula) || formula.endsWith("OH") || s.category === "base") return "flocculent";
  // 常见粉末状产物（如 MnO2、淀粉等无明显晶形的细粉）
  if (["MnO2", "Starch", "S8"].includes(substanceId)) return "powder";
  return "crystalline";
}

function rgba(c?: { r: number; g: number; b: number; a: number }, fallback = "rgba(190,210,230,0.5)"): string {
  if (!c) return fallback;
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})`;
}

export function computeVisualState(vessel: Vessel): VisualState {
  const tempC = kelvinToCelsius(vessel.temperatureK);

  // ---- 加热强度：功率与当前温度共同决定 ----
  const heaterW = vessel.heatInputRateW ?? 0;
  const powerFactor = heaterW > 0 ? clamp01(heaterW / 1500) : 0;
  const tempFactor = clamp01((tempC - 25) / 100);
  const heatIntensity = clamp01(0.6 * powerFactor + 0.4 * tempFactor);

  // ---- 沸腾强度 ----
  const bpC = estimateMixtureBoilingPointC(vessel);
  const boilingIntensity = computeBoilingIntensity(tempC, bpC);

  // ---- 逸出气体 ----
  const gasEvolution: GasEvolutionVisual[] = [];
  for (const [key, n] of vessel.moles.entries()) {
    if (!key.endsWith("(g)")) continue;
    const id = key.slice(0, -3);
    const s = SUBSTANCES_V2[id];
    if (!s || n <= 1e-8) continue;
    const rate = clamp01(Math.log10(n * 1e4 + 1) / 3);
    gasEvolution.push({
      gasId: id,
      colorRGBA: rgba(s.colorGas, "rgba(255,255,255,0.35)"),
      rate,
      bubbleSize: clamp01(0.3 + rate * 0.7),
    });
  }

  // ---- 沉淀/未溶固体层 ----
  const precipitateRaw: { id: string; massG: number }[] = [];
  let totalSolidMass = 0;
  for (const [key, n] of vessel.moles.entries()) {
    if (!key.endsWith("(s)")) continue;
    const id = key.slice(0, -3);
    const s = SUBSTANCES_V2[id];
    if (!s || n <= 1e-10) continue;
    const massG = n * s.molarMass;
    precipitateRaw.push({ id, massG });
    totalSolidMass += massG;
  }
  precipitateRaw.sort((a, b) => b.massG - a.massG);
  const precipitateLayers: PrecipitateLayerVisual[] = precipitateRaw.map((p) => {
    const s = SUBSTANCES_V2[p.id];
    return {
      id: p.id,
      nameZh: s?.nameZh ?? p.id,
      colorRGBA: rgba(s?.colorSolid, "rgba(210,210,210,1)"),
      heightFraction: clamp01(p.massG / (totalSolidMass + 2)), // 相对占比，总体再按总质量归一化显示厚度
      texture: classifyPrecipitateTexture(p.id),
      massG: p.massG,
    };
  });

  // ---- 多相液层 ----
  let liquidPhases: LiquidPhaseVisual[] = [];
  const turbidity = clamp01(totalSolidMass / 8); // 固体越多，液相越浑浊（简化模型）
  if (vessel.layers.length > 0) {
    const totalVol = vessel.layers.reduce((s, l) => s + l.volumeL, 0) || 1;
    liquidPhases = vessel.layers
      .filter((l) => l.kind === "aqueous" || l.kind === "organic")
      .map((l) => ({
        colorRGBA: rgba(l.colorRGBA),
        turbidity,
        heightFraction: l.volumeL / totalVol,
        kind: l.kind as "aqueous" | "organic",
      }));
  } else {
    liquidPhases = [{ colorRGBA: mixLiquidColor(vessel), turbidity, heightFraction: 1, kind: "aqueous" }];
  }

  // ---- 冷热视觉暗示 ----
  // 简化启发式：若当前温度明显偏离室温，但加热/制冷装置并未主动驱动到那个方向，
  // 则判定为"反应自身放热/吸热"导致，给予更强烈的视觉提示。
  const exothermicIntensity = clamp01(((tempC - 40) / 60) * (heaterW <= 0 ? 1 : 0.4));
  const endothermicIntensity = clamp01(((10 - tempC) / 40) * (heaterW >= 0 ? 1 : 0.4));

  return {
    tempC,
    heatIntensity,
    boilingIntensity,
    gasEvolution,
    precipitateLayers,
    liquidPhases,
    thermalVisual: {
      exothermicIntensity: clamp01(exothermicIntensity),
      endothermicIntensity: clamp01(endothermicIntensity),
    },
    isStirring: heaterW !== 0,
    isSealed: vessel.isSealed,
    pressureAtm: vessel.pressureAtm,
  };
}

/** 液体混色（与旧版 VesselView 的实现一致，供无分层场景使用） */
export function mixLiquidColor(vessel: Vessel): string {
  let rSum = 0, gSum = 0, bSum = 0, aSum = 0, wSum = 0;
  for (const [key, n] of vessel.moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    const substance = SUBSTANCES_V2[key];
    const color = substance?.colorAq;
    if (!color || n <= 0) continue;
    const w = Math.min(n, 5);
    rSum += color.r * w; gSum += color.g * w; bSum += color.b * w; aSum += color.a * w; wSum += w;
  }
  if (wSum === 0) return "rgba(190, 225, 245, 0.35)";
  const a = Math.max(0.25, Math.min(0.9, aSum / wSum));
  return `rgba(${Math.round(rSum / wSum)}, ${Math.round(gSum / wSum)}, ${Math.round(bSum / wSum)}, ${a})`;
}

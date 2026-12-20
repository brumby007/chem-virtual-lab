// src/engine/reactionTracker.ts
// 「成分快照与反应差分记录」：不修改任何求解器逻辑，只在动作前后对比容器成分，
// 生成结构化的 TransformationEvent（供前端"看得见的实时解说"使用），
// 并提供体系分类器 classifyVesselSystem。
import type { Vessel } from "../types/chemistry";
import { SUBSTANCES_V2 } from "../data/substances/merged";
import { IONS } from "../data/ions";
import { kelvinToCelsius } from "./utils/math";

// 液体混色（与 src/render/visualStateAdapter.ts 中的实现保持一致，这里独立复制一份
// 小函数，避免"引擎层"反向依赖"渲染层"造成架构倒挂）。
function mixLiquidColor(vessel: Vessel): string {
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

export type PhaseTag = "gas" | "solid" | "aqueous" | "liquid";

export interface ChangeItem {
  id: string;
  nameZh: string;
  formula: string;
  deltaMol: number; // 恒为正数（变化幅度）
  massG: number;
  phase: PhaseTag;
  fullyConsumed?: boolean;
  colorHint?: string;
}

export interface EquationPair {
  full: string; // 最佳近似的配平方程式（基于实际摩尔数变化反推系数）
  netIonic: string; // 净离子方程式（旁观离子因摩尔数不变，天然不出现在差分里）
}

export interface TransformationEvent {
  id: string;
  tSeconds: number;
  triggerAction: string;
  equations: EquationPair;
  consumed: ChangeItem[];
  produced: ChangeItem[];
  phenomenaTags: string[];
}

export interface VesselSnapshot {
  moles: Map<string, number>;
  temperatureK: number;
  colorRGBA: string;
}

export function captureSnapshot(vessel: Vessel): VesselSnapshot {
  return {
    moles: new Map(vessel.moles),
    temperatureK: vessel.temperatureK,
    colorRGBA: mixLiquidColor(vessel),
  };
}

function lookupMeta(key: string): { nameZh: string; formula: string; molarMass: number; colorHint?: string } | null {
  const bare = key.replace(/\(s\)$|\(g\)$/, "");
  const s = SUBSTANCES_V2[bare];
  if (s) return { nameZh: s.nameZh, formula: s.formula, molarMass: s.molarMass, colorHint: rgba(s.colorAq ?? s.colorSolid) };
  const ion = IONS[bare];
  if (ion) return { nameZh: ion.nameZh, formula: ion.formula, molarMass: ion.molarMass, colorHint: rgba(ion.colorAq) };
  return null;
}

function phaseOf(key: string): PhaseTag {
  if (key.endsWith("(g)")) return "gas";
  if (key.endsWith("(s)")) return "solid";
  const bare = key;
  const s = SUBSTANCES_V2[bare];
  if (s?.stateAtSTP === "liquid") return "liquid";
  return "aqueous";
}

function rgba(c?: { r: number; g: number; b: number; a: number }): string | undefined {
  if (!c) return undefined;
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})`;
}

// 常用中文颜色命名表，用于把 RGB 近似映射成"天蓝/深蓝/砖红/棕黄..."这类通俗描述
const COLOR_NAMES: { name: string; r: number; g: number; b: number }[] = [
  { name: "无色", r: 255, g: 255, b: 255 },
  { name: "天蓝色", r: 110, g: 185, b: 230 },
  { name: "深蓝色", r: 30, g: 60, b: 190 },
  { name: "蓝色", r: 60, g: 100, b: 220 },
  { name: "血红色", r: 165, g: 20, b: 20 },
  { name: "砖红色", r: 170, g: 70, b: 40 },
  { name: "棕黄色", r: 220, g: 165, b: 60 },
  { name: "黄绿色", r: 180, g: 220, b: 60 },
  { name: "紫色", r: 155, g: 30, b: 150 },
  { name: "绿色", r: 60, g: 150, b: 100 },
  { name: "橙色", r: 230, g: 120, b: 30 },
  { name: "黄色", r: 230, g: 210, b: 60 },
  { name: "白色", r: 245, g: 245, b: 245 },
  { name: "灰黑色", r: 40, g: 40, b: 40 },
];

function nameColor(rgbaStr: string): string {
  const m = rgbaStr.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
  if (!m) return "无色";
  const [r, g, b] = [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])];
  let best = COLOR_NAMES[0];
  let bestDist = Infinity;
  for (const c of COLOR_NAMES) {
    const d = (c.r - r) ** 2 + (c.g - g) ** 2 + (c.b - b) ** 2;
    if (d < bestDist) { bestDist = d; best = c; }
  }
  return best.name;
}

function textureWord(id: string): string {
  const s = SUBSTANCES_V2[id];
  if (!s) return "";
  if (s.category === "metal") return "粉末状";
  const f = s.formula;
  if (/\(OH\)/.test(f) || f.endsWith("OH") || s.category === "base") return "絮状";
  return "晶状";
}

/** 把一组摩尔数变化量归一化成较简单的整数/半整数比例系数，用于拼配平方程式 */
function normalizeCoeffs(values: number[]): number[] {
  const nonZero = values.filter((v) => v > 1e-12);
  if (nonZero.length === 0) return values.map(() => 1);
  const minV = Math.min(...nonZero);
  const ratios = values.map((v) => (v > 1e-12 ? v / minV : 0));
  // 尝试把比例四舍五入到最接近的 0.5 的倍数，再乘2取整，兼容"2:3"这类系数
  const rounded = ratios.map((r) => Math.round(r * 2) / 2);
  const allHalfInteger = rounded.every((r) => Math.abs(r * 2 - Math.round(r * 2)) < 1e-6);
  if (allHalfInteger) {
    const scaled = rounded.map((r) => r * 2);
    return scaled;
  }
  return ratios.map((r) => Math.round(r * 10) / 10);
}

function formatCoeff(n: number): string {
  if (Math.abs(n - 1) < 1e-6) return "";
  if (Math.abs(n - Math.round(n)) < 1e-6) return `${Math.round(n)}`;
  return n.toFixed(1);
}

function buildEquationSide(items: ChangeItem[], coeffs: number[]): string {
  return items
    .map((it, i) => {
      const coeff = formatCoeff(coeffs[i]);
      const suffix = it.phase === "gas" ? "↑" : it.phase === "solid" ? "↓" : "";
      return `${coeff}${it.formula}${suffix}`;
    })
    .join(" + ");
}

function buildEquations(consumed: ChangeItem[], produced: ChangeItem[]): EquationPair {
  if (consumed.length === 0 || produced.length === 0) {
    return { full: "（无净化学变化，可能只是物理过程如加热/稀释）", netIonic: "" };
  }
  const allDeltas = [...consumed.map((c) => c.deltaMol), ...produced.map((p) => p.deltaMol)];
  const coeffs = normalizeCoeffs(allDeltas);
  const consumedCoeffs = coeffs.slice(0, consumed.length);
  const producedCoeffs = coeffs.slice(consumed.length);
  const left = buildEquationSide(consumed, consumedCoeffs);
  const right = buildEquationSide(produced, producedCoeffs);
  const eq = `${left} = ${right}`;
  // 净离子方程式：差分天然已经排除了摩尔数不变的旁观离子，
  // 这里只是额外过滤掉未解离的中性物质，只保留离子参与者作为"净离子"近似表达
  const ionicConsumed = consumed.filter((c) => IONS[c.id]);
  const ionicProduced = produced.filter((p) => IONS[p.id]);
  let netIonic = "";
  if (ionicConsumed.length > 0 && ionicProduced.length > 0) {
    const ionDeltas = [...ionicConsumed.map((c) => c.deltaMol), ...ionicProduced.map((p) => p.deltaMol)];
    const ionCoeffs = normalizeCoeffs(ionDeltas);
    netIonic = `${buildEquationSide(ionicConsumed, ionCoeffs.slice(0, ionicConsumed.length))} = ${buildEquationSide(ionicProduced, ionCoeffs.slice(ionicConsumed.length))}`;
  }
  return { full: eq, netIonic };
}

/**
 * 核心差分函数：对比动作前后两份快照，生成结构化的 TransformationEvent。
 * 纯函数，不修改 vessel/快照本身，可安全在任意时刻调用。
 */
export function diffSnapshots(
  before: VesselSnapshot,
  after: Vessel,
  triggerAction: string,
  tSeconds: number
): TransformationEvent {
  const consumed: ChangeItem[] = [];
  const produced: ChangeItem[] = [];
  const keys = new Set<string>([...before.moles.keys(), ...after.moles.keys()]);

  for (const key of keys) {
    const beforeN = before.moles.get(key) ?? 0;
    const afterN = after.moles.get(key) ?? 0;
    const delta = afterN - beforeN;
    if (Math.abs(delta) < 1e-9) continue;
    const meta = lookupMeta(key);
    if (!meta) continue;
    const bare = key.replace(/\(s\)$|\(g\)$/, "");
    const item: ChangeItem = {
      id: bare,
      nameZh: meta.nameZh,
      formula: meta.formula,
      deltaMol: Math.abs(delta),
      massG: Math.abs(delta) * meta.molarMass,
      phase: phaseOf(key),
      colorHint: meta.colorHint,
    };
    if (delta < 0) {
      item.fullyConsumed = afterN <= 1e-10;
      consumed.push(item);
    } else {
      produced.push(item);
    }
  }

  const phenomenaTags: string[] = [];
  const dT = kelvinToCelsius(after.temperatureK) - kelvinToCelsius(before.temperatureK);
  if (dT > 3) phenomenaTags.push(`剧烈放热 +${dT.toFixed(1)}°C`);
  else if (dT < -3) phenomenaTags.push(`明显吸热 ${dT.toFixed(1)}°C`);

  const afterColor = mixLiquidColor(after);
  if (before.colorRGBA !== afterColor) {
    const fromName = nameColor(before.colorRGBA);
    const toName = nameColor(afterColor);
    if (fromName !== toName) phenomenaTags.push(`液体由${fromName}变${toName}`);
  }

  for (const p of produced) {
    if (p.phase === "solid") phenomenaTags.push(`生成${nameColor(p.colorHint ?? "")}${textureWord(p.id)}沉淀`);
    if (p.phase === "gas") phenomenaTags.push(`产生 ${p.formula} 气体并逸出`);
  }
  for (const c of consumed) {
    if (c.phase === "solid" && c.fullyConsumed) phenomenaTags.push(`${c.nameZh}沉淀完全溶解`);
  }

  return {
    id: `${tSeconds}-${Math.random().toString(36).slice(2, 8)}`,
    tSeconds,
    triggerAction,
    equations: buildEquations(consumed, produced),
    consumed,
    produced,
    phenomenaTags,
  };
}

// ---------------------------------------------------------------------------
// 体系分类器
// ---------------------------------------------------------------------------
export interface SystemClassification {
  name: string;
  explanation: string;
}

const EMULSIFIER_IDS = ["SDS", "SodiumStearate", "C12H25SO4Na", "C17H35COONa"];

function estimateBoilingPointC(vessel: Vessel): number {
  const waterMol = vessel.moles.get("H2O") ?? 0;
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

export function classifyVesselSystem(vessel: Vessel): SystemClassification {
  const tempC = kelvinToCelsius(vessel.temperatureK);
  const bpC = estimateBoilingPointC(vessel);

  if (tempC >= bpC * 0.98) {
    return { name: "沸腾气-液共存体系", explanation: "液体已达到或接近沸点，气液两相剧烈共存、翻滚沸腾。" };
  }

  const organicLayer = vessel.layers.find((l) => l.kind === "organic");
  const aqueousLayer = vessel.layers.find((l) => l.kind === "aqueous");
  if (organicLayer && aqueousLayer) {
    const hasEmulsifier = EMULSIFIER_IDS.some((id) => (vessel.moles.get(id) ?? 0) > 1e-6);
    if (hasEmulsifier) {
      return { name: "乳浊液", explanation: "存在表面活性剂（如肥皂/洗洁精成分），使本不相溶的水相与有机相分散成微小液滴悬浮，形成乳浊液。" };
    }
    return { name: "多相液-液分层体系", explanation: "水相与有机相密度/极性不同，互不相溶，静置后按密度分层。" };
  }

  let totalSolidMass = 0;
  let hasSolubilityDrivenSolid = false;
  let hasKspDrivenSolid = false;
  let minestSolid = Infinity;
  for (const [key, n] of vessel.moles.entries()) {
    if (!key.endsWith("(s)") || n <= 1e-10) continue;
    const id = key.slice(0, -3);
    const s = SUBSTANCES_V2[id];
    if (!s) continue;
    const massG = n * s.molarMass;
    totalSolidMass += massG;
    minestSolid = Math.min(minestSolid, massG);
    if (s.solubilityCurve) hasSolubilityDrivenSolid = true;
    else hasKspDrivenSolid = true;
  }

  if (totalSolidMass > 1e-6) {
    if (hasSolubilityDrivenSolid && !hasKspDrivenSolid) {
      return { name: "过饱和析晶体系", explanation: "溶质浓度超过当前温度下的溶解度上限，多余部分以晶体形式析出。" };
    }
    if (totalSolidMass < 0.02 && hasKspDrivenSolid) {
      return { name: "胶体体系", explanation: "刚生成的沉淀颗粒极其细小、尚未明显沉降，在液体中均匀分散形成胶体样浑浊外观。" };
    }
    return { name: "悬浊液（含沉淀）", explanation: "容器底部存在肉眼可见的沉淀固体，与上方液体构成固-液悬浊体系。" };
  }

  return { name: "均一真溶液", explanation: "所有溶质都已完全溶解，整个液相澄清均一，没有可见的分散相。" };
}

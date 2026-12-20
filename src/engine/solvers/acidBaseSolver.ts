// src/engine/solvers/acidBaseSolver.ts
// 2. 酸碱平衡与精准 pH 求解器
// —— 用通用质子条件/电荷守恒数值迭代(二分法)求解任意强酸强碱、弱酸弱碱、
//    多元酸、缓冲体系、盐类水解（如 NH4Cl 弱酸性、Na2CO3 弱碱性、NaHCO3 两性）
//    的真实 pH，不针对具体物质写死公式。
//    核心升级：酸碱"家族"不仅从游离弱酸/弱碱中性分子建立，还从离子库反推——
//    例如滴定/盐类溶解后只有 NH4+ 时，也能识别 NH4+/NH3 共轭酸碱对(pKa=14-4.75)；
//    只有 CO3^2-/HCO3- 时，也能识别 H2CO3⇌HCO3-⇌CO3^2- 多元弱酸体系。
import type { Ion, Substance, ColorRGBA, SolverEvent, Vessel } from "../../types/chemistry";
import { bisectionSolve, KW_25C, clamp } from "../utils/math";
import { setMoles } from "../utils/vesselHelpers";
import { INDICATORS, type IndicatorDef } from "../../data/equilibriumTables";

export interface AcidBaseContext {
  substances: Record<string, Substance>;
  ions: Record<string, Ion>;
}

/** 弱酸/弱碱体系与其共轭离子的登记表（旧接口，保留供兼容工具脚本使用）。 */
interface WeakSystem {
  substanceId: string;
  conjugateIonIds: string[];
  kind: "acid" | "base";
}

export function buildWeakSystems(substances: Record<string, Substance>): WeakSystem[] {
  const systems: WeakSystem[] = [];
  for (const s of Object.values(substances)) {
    if (s.pKa && s.pKa.length > 0 && s.dissociation && !s.dissociation.isStrong) {
      const chain = resolveConjugateChain(s);
      systems.push({ substanceId: s.id, conjugateIonIds: chain, kind: "acid" });
    }
    if (s.pKb && s.pKb.length > 0 && s.dissociation && !s.dissociation.isStrong) {
      const conjAcidIon = s.dissociation.products.find((p) => p.ionId !== "OH-" && p.ionId !== "H+")?.ionId;
      systems.push({ substanceId: s.id, conjugateIonIds: conjAcidIon ? [conjAcidIon] : [], kind: "base" });
    }
  }
  return systems;
}

function resolveConjugateChain(s: Substance): string[] {
  const knownChains: Record<string, string[]> = {
    H3PO4: ["H2PO4-", "HPO4^2-", "PO4^3-"],
    H2CO3: ["HCO3-", "CO3^2-"],
    H2SO3: ["HSO3-", "SO3^2-"],
    H2S: ["HS-", "S^2-"],
    H2SiO3: ["HSiO3-", "SiO3^2-"],
    H3BO3: ["H2BO3-"],
    HF: ["F-"],
    HClO: ["ClO-"],
    CH3COOH: ["CH3COO-"],
    C6H5OH: [],
  };
  if (knownChains[s.id]) return knownChains[s.id];
  return (s.dissociation?.products ?? []).map((p) => p.ionId).filter((id) => id !== "H+" && id !== "OH-");
}

/** 计算多元酸在给定 [H+] 下各级形态的分布分数，返回每一级共轭碱的分数数组 */
export function polyproticFractions(pKa: number[], Hplus: number): number[] {
  const Kas = pKa.map((pk) => Math.pow(10, -pk));
  const n = Kas.length;
  const H = Hplus;
  const terms: number[] = [Math.pow(H, n)];
  let cumulativeKa = 1;
  for (let j = 1; j <= n; j++) {
    cumulativeKa *= Kas[j - 1];
    terms.push(cumulativeKa * Math.pow(H, n - j));
  }
  const D = terms.reduce((a, b) => a + b, 0) || 1e-300;
  return terms.slice(1).map((t) => t / D);
}

/** 弱碱体系（如 NH3/NH4+）共轭酸的质子化分数 */
export function baseProtonatedFraction(pKb: number, Hplus: number): number {
  const Kb = Math.pow(10, -pKb);
  const KaConjugate = KW_25C / Kb;
  return Hplus / (Hplus + KaConjugate);
}

// ---------------------------------------------------------------------------
// 通用酸碱家族（由物质库 + 离子库动态反推）
// ---------------------------------------------------------------------------
export interface AcidBaseFamily {
  id: string;
  kind: "acid" | "base";
  /** 家族包含的所有物种 key：中性分子 + 各级共轭离子 */
  members: string[];
  /** 酸：逐级 pKa；碱：共轭酸 pKa（14 - pKb） */
  pKa: number[];
  /** 各级去质子化产物离子（与 pKa 对应）；可为空（此时按单级虚拟分布计算电荷） */
  ionIds: string[];
}

let familyCache: { substances: Substance[]; families: AcidBaseFamily[] } | null = null;

function familyCacheGet(substances: Record<string, Substance>): AcidBaseFamily[] {
  const arr = Object.values(substances);
  if (
    familyCache &&
    familyCache.substances.length === arr.length &&
    familyCache.substances.every((s, i) => s === arr[i])
  ) {
    return familyCache.families;
  }
  const families: AcidBaseFamily[] = [];
  // ---- 弱酸家族 ----
  for (const s of arr) {
    if (!s.pKa || s.pKa.length === 0) continue;
    if (s.dissociation?.isStrong) continue;
    const chain = resolveConjugateChain(s);
    const n = Math.max(1, chain.length > 0 ? Math.min(s.pKa.length, chain.length) : 1);
    const pKa = s.pKa.slice(0, n);
    families.push({
      id: `acid:${s.id}`,
      kind: "acid",
      members: [s.id, ...chain],
      pKa,
      ionIds: chain,
    });
  }
  // ---- 弱碱家族（按共轭酸合并，例如 NH3 / NH3_aq 共用 NH4+）----
  const baseGroups = new Map<string, { neutrals: string[]; pKb: number }>();
  for (const s of arr) {
    if (!s.pKb || s.pKb.length === 0) continue;
    if (s.dissociation?.isStrong) continue;
    const conj = s.dissociation?.products?.find((p) => p.ionId !== "OH-" && p.ionId !== "H+")?.ionId;
    const key = conj ?? `__neutral_base:${s.id}`;
    const g = baseGroups.get(key);
    if (g) g.neutrals.push(s.id);
    else baseGroups.set(key, { neutrals: [s.id], pKb: s.pKb[0] });
  }
  for (const [conjIon, g] of baseGroups.entries()) {
    const pKaConj = clamp(14 - g.pKb, -2, 16);
    families.push({
      id: `base:${conjIon}`,
      kind: "base",
      members: conjIon.startsWith("__neutral_base:") ? [...g.neutrals] : [...g.neutrals, conjIon],
      pKa: [pKaConj],
      ionIds: conjIon.startsWith("__neutral_base:") ? [] : [conjIon],
    });
  }
  familyCache = { substances: arr, families };
  return families;
}

export function buildAcidBaseFamilies(substances: Record<string, Substance>): AcidBaseFamily[] {
  return familyCacheGet(substances);
}

/** 某酸碱家族在给定 H+ 下的净电荷浓度贡献（mol/L） */
function familyChargeConcentration(family: AcidBaseFamily, totalConc: number, Hplus: number): number {
  if (totalConc <= 0) return 0;
  if (family.kind === "acid") {
    if (family.ionIds.length === 0) {
      // 只有中性分子（如苯酚，共轭碱离子未入库）：按一级电离近似电荷贡献
      const f = polyproticFractions(family.pKa, Hplus)[0] ?? 0;
      return -1 * totalConc * f;
    }
    const fractions = polyproticFractions(family.pKa, Hplus);
    let charge = 0;
    for (let j = 0; j < fractions.length; j++) {
      charge += -(j + 1) * totalConc * fractions[j];
    }
    return charge;
  }
  // base：BH+ 质子化分数
  const KaConj = Math.pow(10, -family.pKa[0]);
  const fProt = Hplus / (Hplus + KaConj);
  return +1 * totalConc * fProt;
}

export interface PHResult {
  pH: number;
  Hplus: number;
  OHminus: number;
}

/** 计算所有弱酸碱家族当前分析浓度(C=Σ各形态摩尔数/V) 与"家族管理离子"集合 */
function gatherFamilies(vessel: Vessel, ctx: AcidBaseContext, V: number) {
  const families = buildAcidBaseFamilies(ctx.substances);
  const managedIons = new Set<string>();
  const totals = new Map<AcidBaseFamily, number>();
  for (const fam of families) {
    let sum = 0;
    for (const m of fam.members) sum += vessel.moles.get(m) ?? 0;
    totals.set(fam, sum / V);
    for (const ionId of fam.ionIds) managedIons.add(ionId);
  }
  return { families, managedIons, totals };
}

/**
 * 核心：电荷守恒数值求解 pH。
 * charge_balance(pH) = [H+] - [OH-] + 固定强离子电荷 + 弱酸碱家族动态电荷 = 0
 */
export function solveExactPH(vessel: Vessel, ctx: AcidBaseContext): PHResult {
  const V = Math.max(vessel.volumeL, 1e-9);
  const { families, managedIons, totals } = gatherFamilies(vessel, ctx, V);

  let fixedCharge = 0;
  for (const [key, moles] of vessel.moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    const ion = ctx.ions[key];
    if (!ion) continue;
    if (key === "H+" || key === "OH-") continue;
    if (managedIons.has(key)) continue;
    fixedCharge += ion.charge * (moles / V);
  }

  const residual = (pH: number): number => {
    const Hplus = Math.pow(10, -pH);
    const OHminus = KW_25C / Hplus;
    let dynamicCharge = 0;
    for (const fam of families) {
      const C = totals.get(fam) ?? 0;
      if (C <= 0) continue;
      dynamicCharge += familyChargeConcentration(fam, C, Hplus);
    }
    return Hplus - OHminus + fixedCharge + dynamicCharge;
  };

  const pH = bisectionSolve(residual, -1, 15, 1e-10, 300);
  const Hplus = Math.pow(10, -pH);
  const OHminus = KW_25C / Hplus;
  return { pH: clamp(Math.round(pH * 100) / 100, -1, 15), Hplus, OHminus };
}

/** 当前容器按上述模型计算的净电荷(mol)，供电荷守恒校验使用 */
export function computeNetChargeMol(vessel: Vessel, ctx: AcidBaseContext): number {
  const V = Math.max(vessel.volumeL, 1e-9);
  const { families, managedIons, totals } = gatherFamilies(vessel, ctx, V);
  let total = 0;
  for (const [key, moles] of vessel.moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    if (managedIons.has(key)) continue;
    const ion = ctx.ions[key];
    if (!ion) continue;
    total += ion.charge * moles; // 包含 H+/OH- 缓存
  }
  const cachedH = vessel.moles.get("H+") ?? 0;
  const Hplus = cachedH > 0 ? cachedH / V : 1e-7;
  for (const fam of families) {
    const C = totals.get(fam) ?? 0;
    if (C <= 0) continue;
    total += familyChargeConcentration(fam, C, Hplus) * V;
  }
  return total;
}

// ---------------------------------------------------------------------------
// 指示剂显色
// ---------------------------------------------------------------------------
function normalizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

export function findIndicatorDef(key: string): IndicatorDef | undefined {
  const direct = INDICATORS.find((i) => i.id === key);
  if (direct) return direct;
  const norm = normalizeId(key);
  return INDICATORS.find((i) => normalizeId(i.id) === norm || normalizeId(i.nameZh) === norm);
}

/** 指示剂在给定 pH 下的插值显色（RGBA 线性插值）；兼容 snake_case / PascalCase 物质 id */
export function getIndicatorColor(indicatorId: string, pH: number): ColorRGBA {
  const def = findIndicatorDef(indicatorId);
  if (!def) return { r: 255, g: 255, b: 255, a: 0 };
  const t = clamp((pH - def.pHLow) / (def.pHHigh - def.pHLow), 0, 1);
  return {
    r: def.colorLow.r + t * (def.colorHigh.r - def.colorLow.r),
    g: def.colorLow.g + t * (def.colorHigh.g - def.colorLow.g),
    b: def.colorLow.b + t * (def.colorHigh.b - def.colorLow.b),
    a: def.colorLow.a + t * (def.colorHigh.a - def.colorLow.a),
  };
}

export function acidBaseSolverTick(vessel: Vessel, ctx: AcidBaseContext, tSeconds: number): SolverEvent[] {
  const result = solveExactPH(vessel, ctx);
  // 将解出的 [H+]/[OH-] 写回容器，供同一 Tick 内后续求解器(沉淀/氧化还原等)
  // 读取真实浓度——这是一个"缓存"写入，不代表真实的、持续累积的反应物质量池：
  // totalMassG() 与 computeDeltaH() 均排除该缓存键。
  const V = Math.max(vessel.volumeL, 1e-9);
  setMoles(vessel, "H+", result.Hplus * V);
  setMoles(vessel, "OH-", result.OHminus * V);
  vessel.history.push({
    tSeconds,
    temperatureK: vessel.temperatureK,
    pH: result.pH,
    pressureAtm: vessel.pressureAtm,
  });
  return [
    {
      solver: "acidBaseSolver",
      message: `当前溶液 pH = ${result.pH.toFixed(2)}`,
      data: { pH: result.pH, Hplus: result.Hplus, OHminus: result.OHminus },
    },
  ];
}

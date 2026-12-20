// src/engine/solvers/acidBaseSolver.ts
// 2. 酸碱平衡与精准 pH 求解器
// —— 用通用质子条件/电荷守恒数值迭代(二分法)求解任意强酸强碱、弱酸弱碱、
//    多元酸、缓冲体系与盐类水解的真实 pH，不针对具体物质写死公式。
import type { Ion, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { bisectionSolve, KW_25C, clamp } from "../utils/math";
import { getMoles, setMoles } from "../utils/vesselHelpers";
import { INDICATORS, type IndicatorDef } from "../../data/equilibriumTables";
import type { ColorRGBA } from "../../types/chemistry";

export interface AcidBaseContext {
  substances: Record<string, Substance>;
  ions: Record<string, Ion>;
}

/** 弱酸/弱碱体系与其共轭离子的登记表：这些离子不参与"固定电荷"求和，
 *  而是作为 pH 的函数动态计算（避免重复计数 + 支持缓冲体系/盐类水解）。 */
interface WeakSystem {
  substanceId: string;
  conjugateIonIds: string[]; // 从一级到末级共轭碱（酸体系）或共轭酸（碱体系）
  kind: "acid" | "base";
}

export function buildWeakSystems(substances: Record<string, Substance>): WeakSystem[] {
  const systems: WeakSystem[] = [];
  for (const s of Object.values(substances)) {
    if (s.pKa && s.pKa.length > 0 && s.dissociation && !s.dissociation.isStrong) {
      // 从 dissociation 第一个产物开始，按物质数据库里的常见多级共轭碱链展开。
      // 简化：优先使用显式定义的 conjugate 链（通过物质 id 的已知规律）。
      const chain = resolveConjugateChain(s);
      systems.push({ substanceId: s.id, conjugateIonIds: chain, kind: "acid" });
    }
    if (s.pKb && s.pKb.length > 0 && s.dissociation && !s.dissociation.isStrong) {
      const conjAcidIon = s.dissociation.products.find((p) => p.ionId !== "OH-")?.ionId;
      systems.push({ substanceId: s.id, conjugateIonIds: conjAcidIon ? [conjAcidIon] : [], kind: "base" });
    }
  }
  return systems;
}

/** 根据物质已知的多元酸共轭碱序列返回链条（示例数据库内置磷酸/乙酸/苯酚）。 */
function resolveConjugateChain(s: Substance): string[] {
  const knownChains: Record<string, string[]> = {
    H3PO4: ["H2PO4-", "HPO4^2-", "PO4^3-"],
    CH3COOH: ["CH3COO-"],
    C6H5OH: [], // 简化：苯酚酚羟基电离产物未在示例离子库中单列，仅用于官能团显色规则
  };
  return knownChains[s.id] ?? [];
}

/** 计算多元酸在给定 [H+] 下各级形态的分布分数，返回每一级共轭碱的分数数组 */
export function polyproticFractions(pKa: number[], Hplus: number): number[] {
  const Kas = pKa.map((pk) => Math.pow(10, -pk));
  const n = Kas.length;
  const H = Hplus;
  const terms: number[] = [Math.pow(H, n)]; // f0 项（未解离母体）分子
  let cumulativeKa = 1;
  for (let j = 1; j <= n; j++) {
    cumulativeKa *= Kas[j - 1];
    terms.push(cumulativeKa * Math.pow(H, n - j));
  }
  const D = terms.reduce((a, b) => a + b, 0);
  // 返回 j=1..n 级共轭碱的分数（略去 f0 母体分数）
  return terms.slice(1).map((t) => t / D);
}

/** 弱碱体系（如 NH3/NH4+）共轭酸的质子化分数 */
export function baseProtonatedFraction(pKb: number, Hplus: number): number {
  const Kb = Math.pow(10, -pKb);
  const KaConjugate = KW_25C / Kb;
  return Hplus / (Hplus + KaConjugate);
}

export interface PHResult {
  pH: number;
  Hplus: number;
  OHminus: number;
}

/**
 * 核心：电荷守恒数值求解 pH。
 * charge_balance(pH) = [H+] - [OH-] + 固定电荷(强电解质) + 弱酸碱体系动态电荷贡献 = 0
 */
export function solveExactPH(vessel: Vessel, ctx: AcidBaseContext): PHResult {
  const V = Math.max(vessel.volumeL, 1e-9);
  const weakSystems = buildWeakSystems(ctx.substances);
  const dynamicIonIds = new Set<string>();
  for (const sys of weakSystems) for (const ion of sys.conjugateIonIds) dynamicIonIds.add(ion);

  // 固定电荷：所有强电解质离子（排除 H+/OH-/被弱体系动态管理的离子）
  let fixedCharge = 0;
  for (const [key, moles] of vessel.moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    const ion = ctx.ions[key];
    if (!ion) continue;
    if (key === "H+" || key === "OH-") continue;
    if (dynamicIonIds.has(key)) continue;
    fixedCharge += ion.charge * (moles / V);
  }

  const residual = (pH: number): number => {
    const Hplus = Math.pow(10, -pH);
    const OHminus = KW_25C / Hplus;
    let dynamicCharge = 0;
    for (const sys of weakSystems) {
      const Ctotal = getMoles(vessel, sys.substanceId) / V;
      if (Ctotal <= 0) continue;
      const substance = ctx.substances[sys.substanceId];
      if (sys.kind === "acid" && substance.pKa) {
        const fractions = polyproticFractions(substance.pKa, Hplus); // 对应 conjugateIonIds 顺序
        fractions.forEach((frac, idx) => {
          const charge = -(idx + 1); // 第1级共轭碱电荷 -1，第2级 -2 ...
          dynamicCharge += charge * Ctotal * frac;
        });
      } else if (sys.kind === "base" && substance.pKb) {
        const fracProtonated = baseProtonatedFraction(substance.pKb[0], Hplus);
        dynamicCharge += 1 * Ctotal * fracProtonated; // 共轭酸带 +1 电荷
      }
    }
    return Hplus - OHminus + fixedCharge + dynamicCharge;
  };

  const pH = bisectionSolve(residual, -1, 15, 1e-10, 300);
  const Hplus = Math.pow(10, -pH);
  const OHminus = KW_25C / Hplus;
  return { pH: clamp(Math.round(pH * 100) / 100, -1, 15), Hplus, OHminus };
}

/** 指示剂在给定 pH 下的插值显色（RGBA 线性插值） */
export function getIndicatorColor(indicatorId: string, pH: number): ColorRGBA {
  const def = INDICATORS.find((i) => i.id === indicatorId) as IndicatorDef;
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
  // 在弱酸碱动态平衡下，这部分 H+/OH- 由 Ctotal 的电离分数解析给出，没有对应的
  // "借出方"摩尔被同步扣减。因此 totalMassG() 在核算质量守恒时特意排除了
  // "H+"/"OH-" 这两个键（见该函数注释），避免把这个缓存误判为凭空产生的质量。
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

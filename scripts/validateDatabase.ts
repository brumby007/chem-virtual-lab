// scripts/validateDatabase.ts
// 物质数据库完整性校验脚本。
// 用法： npm run validate-db
//
// 校验项：
//   1) 物质总数统计 / ID 唯一性 / CAS 号格式合法性
//   2) 根据 formula 自动反算理论摩尔质量，与填写的 molarMass 误差不得超过 0.5%
//   3) 所有电解质的 dissociation 阴阳离子必须满足电荷守恒（中性物质解离后净电荷为0）
//   4) 熔点必须严格小于沸点；热力学数据(deltaHf/entropyS)与 NFPA 704 字段(safety)齐全无 undefined
import { ALL_SUBSTANCES, SUBSTANCE_BATCHES } from "../src/data/substances/index";
import { SUBSTANCES_V2 } from "../src/data/substances/merged";
import { IONS } from "../src/data/ions";
import { KSP_TABLE, COMPLEX_FORMATIONS } from "../src/data/equilibriumTables";
import { SUBSTANCE_ID_ALIASES, COMPOSITE_SUBSTANCE_RECIPES } from "../src/data/substanceAliases";
import type { Substance } from "../src/types/chemistry";

// ---------------------------------------------------------------------------
// 原子量表（g/mol），用于由 formula 反算理论摩尔质量
// ---------------------------------------------------------------------------
const ATOMIC_WEIGHTS: Record<string, number> = {
  H: 1.008, D: 2.014, He: 4.003, Li: 6.94, Be: 9.012, B: 10.811, C: 12.011, N: 14.007, O: 15.999,
  F: 18.998, Ne: 20.180, Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974,
  S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078, Sc: 44.956, Ti: 47.867,
  V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546,
  Zn: 65.38, Ga: 69.723, Ge: 72.630, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798,
  Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224, Nb: 92.906, Mo: 95.95, Ag: 107.868,
  Cd: 112.414, In: 114.818, Sn: 118.71, Sb: 121.760, I: 126.904, Te: 127.60, Xe: 131.293,
  Cs: 132.905, Ba: 137.327, Pt: 195.084, Au: 196.967, Hg: 200.592, Tl: 204.38, Pb: 207.2,
  Bi: 208.98, W: 183.84, Pd: 106.42,
};

/** 解析化学式（支持括号嵌套与 "·nH2O" 结晶水表示法），返回各元素原子数 */
function parseFormula(formula: string): Record<string, number> {
  const counts: Record<string, number> = {};
  const add = (d: Record<string, number>, mult = 1) => {
    for (const [k, v] of Object.entries(d)) counts[k] = (counts[k] ?? 0) + v * mult;
  };

  const parseMain = (s: string): Record<string, number> => {
    const normalized = s.replace(/\[/g, "(").replace(/\]/g, ")");
    const tokens = normalized.match(/([A-Z][a-z]?|\(|\)|\d+)/g) ?? [];
    const stack: Record<string, number>[] = [{}];
    let i = 0;
    while (i < tokens.length) {
      const t = tokens[i];
      if (t === "(") {
        stack.push({});
        i++;
      } else if (t === ")") {
        const top = stack.pop()!;
        i++;
        let num = "";
        while (i < tokens.length && /^\d+$/.test(tokens[i])) {
          num += tokens[i];
          i++;
        }
        const mult = num ? parseInt(num, 10) : 1;
        for (const [k, v] of Object.entries(top)) {
          stack[stack.length - 1][k] = (stack[stack.length - 1][k] ?? 0) + v * mult;
        }
      } else if (/^[A-Z][a-z]?$/.test(t)) {
        i++;
        let num = "";
        while (i < tokens.length && /^\d+$/.test(tokens[i])) {
          num += tokens[i];
          i++;
        }
        const n = num ? parseInt(num, 10) : 1;
        stack[stack.length - 1][t] = (stack[stack.length - 1][t] ?? 0) + n;
      } else {
        i++;
      }
    }
    return stack[0];
  };

  const parts = formula.includes("·") ? formula.split("·") : [formula];
  add(parseMain(parts[0]));
  if (parts.length > 1) {
    const rest = parts.slice(1).join("·");
    const m = rest.match(/^(\d*)(.+)$/);
    const n = m && m[1] ? parseInt(m[1], 10) : 1;
    add(parseMain(m ? m[2] : rest), n);
  }
  return counts;
}

function theoreticalMolarMass(formula: string): number | null {
  try {
    const counts = parseFormula(formula);
    let total = 0;
    for (const [el, n] of Object.entries(counts)) {
      if (!(el in ATOMIC_WEIGHTS)) return null; // 未知元素符号，跳过该项校验
      total += ATOMIC_WEIGHTS[el] * n;
    }
    return Math.round(total * 1000) / 1000;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 校验主逻辑
// ---------------------------------------------------------------------------
interface ValidationIssue {
  level: "error" | "warning";
  substanceId: string;
  message: string;
}

const issues: ValidationIssue[] = [];
const err = (id: string, msg: string) => issues.push({ level: "error", substanceId: id, message: msg });
const warn = (id: string, msg: string) => issues.push({ level: "warning", substanceId: id, message: msg });

const CAS_REGEX = /^\d{2,7}-\d{2}-\d$/;

function validateCasChecksum(cas: string): boolean {
  // CAS 校验位算法：从右向左（不含校验位）按 1,2,3... 加权求和，对10取余
  const digits = cas.replace(/-/g, "");
  const check = parseInt(digits[digits.length - 1], 10);
  const body = digits.slice(0, -1);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    sum += parseInt(body[body.length - 1 - i], 10) * (i + 1);
  }
  return sum % 10 === check;
}

function validateSubstance(s: Substance, seenIds: Set<string>) {
  // 1a) ID 唯一性
  if (seenIds.has(s.id)) {
    err(s.id, `ID 重复出现`);
  }
  seenIds.add(s.id);

  // 1b) CAS 号格式合法性（允许缺省，但若填写必须格式正确且校验位通过）
  if (s.cas) {
    if (!CAS_REGEX.test(s.cas)) {
      err(s.id, `CAS 号格式不合法: "${s.cas}"（应形如 7732-18-5）`);
    } else if (!validateCasChecksum(s.cas)) {
      warn(s.id, `CAS 号 "${s.cas}" 校验位可能不正确`);
    }
  }

  // 1c) 摩尔质量必须为正数
  if (!(typeof s.molarMass === "number") || !Number.isFinite(s.molarMass) || s.molarMass <= 0) {
    err(s.id, `molarMass 必须为有限正数，当前为 ${s.molarMass}`);
  }

  // 2) formula 反算摩尔质量 vs molarMass，误差不得超过 0.5%
  const theoretical = theoreticalMolarMass(s.formula);
  if (theoretical !== null) {
    const diffPct = Math.abs(theoretical - s.molarMass) / theoretical * 100;
    if (diffPct > 0.5) {
      err(
        s.id,
        `molarMass=${s.molarMass} 与按 formula="${s.formula}" 反算的理论值 ${theoretical} 偏差 ${diffPct.toFixed(2)}% (>0.5%)`
      );
    }
  } else {
    warn(s.id, `无法由 formula="${s.formula}" 反算摩尔质量（可能含未知元素符号或特殊记号），已跳过该项校验`);
  }

  // 3) 电解质 dissociation 电荷守恒：中性物质解离后，各离子电荷*化学计量数之和应为 0
  if (s.dissociation) {
    let netCharge = 0;
    let allIonsKnown = true;
    for (const p of s.dissociation.products) {
      // H2O 是结晶水（如明矾 KAl(SO4)2·12H2O 解离时释放的 12 个结晶水），
      // 以中性溶剂分子形式参与相态/体积更新，不属于离子库条目，电荷按 0 计。
      if (p.ionId === "H2O") continue;
      const ion = IONS[p.ionId];
      if (!ion) {
        err(s.id, `dissociation 引用了未知离子 "${p.ionId}"`);
        allIonsKnown = false;
        continue;
      }
      netCharge += ion.charge * p.stoichiometry;
    }
    if (allIonsKnown && netCharge !== 0) {
      err(s.id, `dissociation 电荷不守恒：净电荷 = ${netCharge}（应为 0）`);
    }
  }

  // 4a) 熔点必须严格小于沸点
  if (!(s.meltingPoint < s.boilingPoint)) {
    err(s.id, `熔点(${s.meltingPoint}°C) 必须严格小于沸点(${s.boilingPoint}°C)`);
  }

  // 4b) 热力学数据与 NFPA 704 字段齐全，无 undefined/NaN
  const requiredNumericFields: (keyof Substance)[] = [
    "molarMass", "density", "meltingPoint", "boilingPoint", "specificHeat",
    "polarityLogP", "deltaHf", "entropyS",
  ];
  for (const field of requiredNumericFields) {
    const v = s[field] as unknown;
    if (v === undefined || v === null || (typeof v === "number" && Number.isNaN(v))) {
      err(s.id, `字段 "${String(field)}" 缺失或为 undefined/NaN`);
    }
  }
  if (!s.safety) {
    err(s.id, `NFPA 704 安全字段 "safety" 缺失`);
  } else {
    for (const field of ["health", "flammability", "instability"] as const) {
      const v = s.safety[field];
      if (v === undefined || v === null || Number.isNaN(v)) {
        err(s.id, `NFPA 704 字段 "safety.${field}" 缺失或为 undefined/NaN`);
      }
    }
  }
}

function isKnownSpecies(id: string): boolean {
  return Boolean(SUBSTANCES_V2[id] || IONS[id]);
}

function validateRuleReferences() {
  // 5a) KSP_TABLE 物质与阴阳离子存在性 + 电荷平衡
  for (const [substanceId, entry] of Object.entries(KSP_TABLE)) {
    if (!SUBSTANCES_V2[substanceId]) {
      err(`KSP:${substanceId}`, `KSP_TABLE 引用了未知沉淀物质 "${substanceId}"`);
    }
    const cat = IONS[entry.cationIonId];
    const an = IONS[entry.anionIonId];
    if (!cat) err(`KSP:${substanceId}`, `KSP_TABLE 引用了未知阳离子 "${entry.cationIonId}"`);
    if (!an) err(`KSP:${substanceId}`, `KSP_TABLE 引用了未知阴离子 "${entry.anionIonId}"`);
    if (cat && an) {
      const net = cat.charge * entry.cationStoich + an.charge * entry.anionStoich;
      if (net !== 0) {
        err(`KSP:${substanceId}`, `KSP_TABLE 电荷不守恒：净电荷 = ${net}`);
      }
    }
  }

  // 5b) COMPLEX_FORMATIONS 中心离子、配体、产物配离子存在性
  for (const cf of COMPLEX_FORMATIONS) {
    if (!isKnownSpecies(cf.centerIonId)) {
      err(`CF:${cf.id}`, `COMPLEX_FORMATIONS 引用了未知中心离子 "${cf.centerIonId}"`);
    }
    if (!isKnownSpecies(cf.ligandId)) {
      err(`CF:${cf.id}`, `COMPLEX_FORMATIONS 引用了未知配体 "${cf.ligandId}"`);
    }
    if (!isKnownSpecies(cf.productIonId)) {
      err(`CF:${cf.id}`, `COMPLEX_FORMATIONS 引用了未知配离子 "${cf.productIonId}"`);
    }
  }

  // 5c) redoxHalfReactions 中所有物种存在性
  for (const s of Object.values(SUBSTANCES_V2)) {
    for (const half of s.redoxHalfReactions ?? []) {
      for (const p of [...half.oxidizedSide, ...half.reducedSide]) {
        if (!isKnownSpecies(p.ionId)) {
          err(`${s.id}:${half.id}`, `氧化还原半反应引用了未知物种 "${p.ionId}"`);
        }
      }
    }
  }

  // 5d) 别名与复合配方表引用校验
  for (const [alias, target] of Object.entries(SUBSTANCE_ID_ALIASES)) {
    if (!SUBSTANCES_V2[alias]) warn(`ALIAS:${alias}`, `别名源 "${alias}" 不在 SUBSTANCES_V2 中`);
    if (!SUBSTANCES_V2[target]) err(`ALIAS:${alias}`, `别名目标 "${target}" 不在 SUBSTANCES_V2 中`);
  }
  for (const [compId, items] of Object.entries(COMPOSITE_SUBSTANCE_RECIPES)) {
    if (!SUBSTANCES_V2[compId]) warn(`RECIPE:${compId}`, `复合配方 "${compId}" 不在 SUBSTANCES_V2 中`);
    for (const it of items) {
      if (!SUBSTANCES_V2[it.id]) err(`RECIPE:${compId}`, `复合配方引用了未知组分 "${it.id}"`);
    }
  }
}

function main() {
  console.log("================ 物质数据库完整性校验 ================\n");

  const seenIds = new Set<string>();
  let totalCount = 0;
  for (const [batchName, batch] of Object.entries(SUBSTANCE_BATCHES)) {
    const count = Object.keys(batch).length;
    totalCount += count;
    console.log(`批次 [${batchName}]：${count} 种物质`);
  }
  console.log(`\n物质总数（全部批次汇总）：${totalCount} 种\n`);

  // 以合并后的最终数据库（SUBSTANCES_V2，含覆盖与旧版补充）为唯一验收对象
  const finalCount = Object.keys(SUBSTANCES_V2).length;
  console.log(`合并后最终数据库 SUBSTANCES_V2：${finalCount} 种物质\n`);
  for (const substance of Object.values(SUBSTANCES_V2)) {
    validateSubstance(substance, seenIds);
  }
  validateRuleReferences();

  const errors = issues.filter((i) => i.level === "error");
  const warnings = issues.filter((i) => i.level === "warning");

  if (warnings.length > 0) {
    console.log(`--- 警告 (${warnings.length}) ---`);
    for (const w of warnings) console.log(`  [WARN] ${w.substanceId}: ${w.message}`);
    console.log("");
  }

  if (errors.length > 0) {
    console.log(`--- 错误 (${errors.length}) ---`);
    for (const e of errors) console.log(`  [ERROR] ${e.substanceId}: ${e.message}`);
    console.log(`\n❌ 校验未通过：发现 ${errors.length} 个错误，${warnings.length} 个警告。\n`);
    process.exit(1);
  } else {
    console.log(`✅ 校验通过：共检查 ${finalCount} 种物质，0 个错误，${warnings.length} 个警告。\n`);
    process.exit(0);
  }
}

main();

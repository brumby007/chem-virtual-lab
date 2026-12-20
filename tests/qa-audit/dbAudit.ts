import { ALL_SUBSTANCES, SUBSTANCE_BATCHES } from "../../src/data/substances/index";
import { SUBSTANCES_V2 } from "../../src/data/substances/merged";
import { IONS } from "../../src/data/ions";
import { KSP_TABLE, COMPLEX_FORMATIONS, INDICATORS } from "../../src/data/equilibriumTables";

const ATOMIC_WEIGHTS: Record<string, number> = {
  H: 1.008, D: 2.014, He: 4.003, Li: 6.94, Be: 9.012, B: 10.811, C: 12.011, N: 14.007, O: 15.999,
  F: 18.998, Ne: 20.180, Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974,
  S: 32.06, Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078, Sc: 44.956, Ti: 47.867,
  V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546,
  Zn: 65.38, Ga: 69.723, Ge: 72.63, As: 74.922, Se: 78.971, Br: 79.904, Kr: 83.798,
  Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224, Nb: 92.906, Mo: 95.95, Ag: 107.868,
  Cd: 112.414, In: 114.818, Sn: 118.71, Sb: 121.76, I: 126.904, Te: 127.6, Xe: 131.293,
  Cs: 132.905, Ba: 137.327, Pt: 195.084, Au: 196.967, Hg: 200.592, Tl: 204.38, Pb: 207.2,
  Bi: 208.98, W: 183.84, Pd: 106.42,
};

function parseFormula(formula: string): Record<string, number> {
  const counts: Record<string, number> = {};
  const add = (d: Record<string, number>, mult = 1) => { for (const [k, v] of Object.entries(d)) counts[k] = (counts[k] ?? 0) + v * mult; };
  const parseMain = (s: string): Record<string, number> => {
    const tokens = s.match(/([A-Z][a-z]?|\(|\)|\d+)/g) ?? [];
    const stack: Record<string, number>[] = [{}];
    let i = 0;
    while (i < tokens.length) {
      const t = tokens[i];
      if (t === "(") { stack.push({}); i++; }
      else if (t === ")") {
        const top = stack.pop()!; i++;
        let num = ""; while (i < tokens.length && /^\d+$/.test(tokens[i])) { num += tokens[i]; i++; }
        const mult = num ? parseInt(num, 10) : 1;
        for (const [k, v] of Object.entries(top)) stack[stack.length - 1][k] = (stack[stack.length - 1][k] ?? 0) + v * mult;
      } else if (/^[A-Z][a-z]?$/.test(t)) {
        i++; let num = ""; while (i < tokens.length && /^\d+$/.test(tokens[i])) { num += tokens[i]; i++; }
        stack[stack.length - 1][t] = (stack[stack.length - 1][t] ?? 0) + (num ? parseInt(num, 10) : 1);
      } else i++;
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
function theoretical(formula: string): number | null {
  try {
    const c = parseFormula(formula);
    let total = 0;
    for (const [el, n] of Object.entries(c)) { if (!(el in ATOMIC_WEIGHTS)) return null; total += ATOMIC_WEIGHTS[el] * n; }
    return Math.round(total * 1000) / 1000;
  } catch { return null; }
}

console.log("=== 1. counts ===");
const batchIds: Record<string, string[]> = {};
for (const [bn, b] of Object.entries(SUBSTANCE_BATCHES)) batchIds[bn] = Object.keys(b);
console.log("batch counts", Object.fromEntries(Object.entries(batchIds).map(([k,v])=>[k,v.length])));
const batchTotal = Object.values(batchIds).reduce((s,a)=>s+a.length,0);
const uniqBatch = new Set(Object.values(batchIds).flat());
console.log("batch total", batchTotal, "unique", uniqBatch.size);
console.log("ALL_SUBSTANCES", Object.keys(ALL_SUBSTANCES).length, "SUBSTANCES_V2", Object.keys(SUBSTANCES_V2).length, "IONS", Object.keys(IONS).length);

console.log("\n=== 2. structural / numeric issues (new 321) ===");
const issues: string[] = [];
for (const [bn, b] of Object.entries(SUBSTANCE_BATCHES)) {
  for (const s of Object.values(b)) {
    if (s.id !== undefined) {
      // key vs id mismatch
      const key = Object.keys(b).find(k=>b[k]===s)!;
      if (key !== s.id) issues.push(`[KEY!=ID] ${bn}: key=${key} id=${s.id}`);
    }
    const nums: (keyof typeof s)[] = ["molarMass","density","meltingPoint","boilingPoint","specificHeat","polarityLogP","deltaHf","entropyS"];
    for (const f of nums) { const v = s[f] as any; if (v===undefined || v===null || (typeof v==="number" && (!Number.isFinite(v)))) issues.push(`[NUM] ${s.id}.${f}=${v}`); }
    if (!(s.meltingPoint < s.boilingPoint)) issues.push(`[MP>=BP] ${s.id} mp=${s.meltingPoint} bp=${s.boilingPoint}`);
    const th = theoretical(s.formula);
    if (th===null) issues.push(`[FORMULA-UNPARSE] ${s.id} formula=${s.formula}`);
    else { const d = Math.abs(th-s.molarMass)/th*100; if (d>0.5) issues.push(`[MASS] ${s.id} formula=${s.formula} th=${th} given=${s.molarMass} diff=${d.toFixed(2)}%`); }
    if (!s.safety) issues.push(`[SAFETY-MISSING] ${s.id}`);
    else for (const f of ["health","flammability","instability"]) { const v=(s.safety as any)[f]; if (v===undefined||v===null||Number.isNaN(v)) issues.push(`[SAFETY.${f}] ${s.id}`); }
    if (s.dissociation) {
      let net=0, unknown=false;
      for (const p of s.dissociation.products) { const ion = IONS[p.ionId]; if (!ion) { issues.push(`[DISS-UNKNOWN-ION] ${s.id} -> ${p.ionId}`); unknown=true; } else net += ion.charge*p.stoichiometry; }
      if (!unknown && net!==0) issues.push(`[CHARGE] ${s.id} net=${net} diss=${s.dissociation.products.map(p=>p.ionId+'*'+p.stoichiometry).join(',')}`);
    }
    if (s.pKa && !Array.isArray(s.pKa)) issues.push(`[PKA] ${s.id}`);
    if (s.solubilityCurve && s.solubilityCurve.length===0) issues.push(`[EMPTY-CURVE] ${s.id}`);
    if (s.solubilityCurve) { for (const p of s.solubilityCurve) { if (!Number.isFinite(p.tempC)||!Number.isFinite(p.gPer100gWater)||p.gPer100gWater<0) issues.push(`[CURVE-VAL] ${s.id} ${JSON.stringify(p)}`); } }
    if (s.molarMass===0) issues.push(`[MM-ZERO] ${s.id} formula=${s.formula}`);
  }
}
console.log("issues:", issues.length);
issues.forEach(i=>console.log(" ", i));

console.log("\n=== 3. legacy 44 check ===");
const legacyIssues: string[] = [];
const legacyIds = Object.keys(SUBSTANCES_V2).filter(id => !(id in ALL_SUBSTANCES));
for (const id of legacyIds) {
  const s = SUBSTANCES_V2[id];
  if (!(s.meltingPoint < s.boilingPoint)) legacyIssues.push(`[MP>=BP] ${s.id} mp=${s.meltingPoint} bp=${s.boilingPoint}`);
  const nums: any[] = ["molarMass","density","meltingPoint","boilingPoint","specificHeat","polarityLogP","deltaHf","entropyS"];
  for (const f of nums) { const v = (s as any)[f]; if (v===undefined||v===null||(typeof v==="number"&&!Number.isFinite(v))) legacyIssues.push(`[NUM] ${s.id}.${f}=${v}`); }
  const th = theoretical(s.formula);
  if (th!==null) { const d=Math.abs(th-s.molarMass)/th*100; if (d>0.5) legacyIssues.push(`[MASS] ${s.id} th=${th} given=${s.molarMass} diff=${d.toFixed(2)}%`); }
  if (s.dissociation) { let net=0; for (const p of s.dissociation.products) { const ion=IONS[p.ionId]; if(!ion) legacyIssues.push(`[DISS-UNKNOWN-ION] ${s.id}->${p.ionId}`); else net+=ion.charge*p.stoichiometry; } if(net!==0) legacyIssues.push(`[CHARGE] ${s.id} net=${net}`); }
}
console.log("legacy-only ids", legacyIds.length, "issues", legacyIssues.length);
legacyIssues.forEach(i=>console.log(" ", i));

console.log("\n=== 4. overlap legacy overrides new ===");
const overlaps = legacyIds.filter(id => id in ALL_SUBSTANCES);
console.log("overlaps:", overlaps.length, overlaps.join(", "));
for (const id of overlaps) {
  const a = ALL_SUBSTANCES[id]; const l = SUBSTANCES_V2[id];
  if (a.molarMass!==l.molarMass || a.boilingPoint!==l.boilingPoint || a.meltingPoint!==l.meltingPoint) console.log(`  [OVERRIDE] ${id}: new M=${a.molarMass} mp=${a.meltingPoint} bp=${a.boilingPoint} | legacy M=${l.molarMass} mp=${l.meltingPoint} bp=${l.boilingPoint}`);
}

console.log("\n=== 5. cross-reference audit ===");
const allSub = SUBSTANCES_V2;
console.log("-- KSP_TABLE keys --");
for (const [sid, e] of Object.entries(KSP_TABLE)) {
  if (!allSub[sid]) console.log(`  [KSP-KEY-MISSING] ${sid}`);
  if (!IONS[e.cationIonId]) console.log(`  [KSP-CATION-MISSING] ${sid} -> ${e.cationIonId}`);
  if (!IONS[e.anionIonId]) console.log(`  [KSP-ANION-MISSING] ${sid} -> ${e.anionIonId}`);
  if (allSub[sid] && allSub[sid].dissociation) {
    // check that Ksp entry corresponds to the substance's own ions
    const prods = allSub[sid].dissociation.products.map(p=>p.ionId);
    if (!prods.includes(e.cationIonId) || !prods.includes(e.anionIonId)) console.log(`  [KSP-ION-MISMATCH] ${sid} table=${e.cationIonId}/${e.anionIonId} diss=${prods.join(',')}`);
  }
}
console.log("-- COMPLEX_FORMATIONS --");
for (const cf of COMPLEX_FORMATIONS) {
  if (!allSub[cf.centerIonId] && !IONS[cf.centerIonId]) console.log(`  [CF-CENTER-MISSING] ${cf.id} -> ${cf.centerIonId}`);
  if (!allSub[cf.ligandId] && !IONS[cf.ligandId]) console.log(`  [CF-LIGAND-MISSING] ${cf.id} -> ${cf.ligandId}`);
  if (!IONS[cf.productIonId] && !allSub[cf.productIonId]) console.log(`  [CF-PRODUCT-MISSING] ${cf.id} -> ${cf.productIonId}`);
  console.log(`  ${cf.id}: ${cf.centerIonId} + ${cf.ligandCount} ${cf.ligandId} -> ${cf.productIonId} (Kf=${cf.Kf}) productIon=${!!IONS[cf.productIonId]} ligandAsSubstance=${!!allSub[cf.ligandId]} ligandAsIon=${!!IONS[cf.ligandId]}`);
}
console.log("-- redox half reactions / species refs --");
let redoxCount=0;
for (const s of Object.values(allSub)) {
  if (!s.redoxHalfReactions) continue;
  for (const h of s.redoxHalfReactions) {
    redoxCount++;
    for (const side of [...h.oxidizedSide, ...h.reducedSide]) {
      const ref = side.ionId;
      // species may be a metal solid etc. Look up substance or ion or known metal id
      if (!allSub[ref] && !IONS[ref]) console.log(`  [REDOX-REF-MISSING] ${s.id}/${h.id} -> ${ref}`);
    }
  }
}
console.log("redox half reaction count:", redoxCount);
console.log("-- indicators: equilibriumTables vs substance ids --");
for (const ind of INDICATORS) {
  const exact = allSub[ind.id];
  console.log(`  ${ind.id} (${ind.nameZh}) exactSub=${!!exact}`);
}
console.log("-- substances with redoxHalfReactions --");
for (const s of Object.values(allSub)) if (s.redoxHalfReactions) console.log(`  ${s.id}: ${s.redoxHalfReactions.map(h=>`${h.id}[${h.E0}V,${h.medium}] ox=${h.oxidizedSide.map(p=>p.ionId).join('+')} red=${h.reducedSide.map(p=>p.ionId).join('+')}`).join(' | ')}`);

console.log("\n=== 6. reference-usage scan (who is referenced vs never used) ===");
console.log("Total substances:", Object.keys(allSub).length);
console.log("-- solubilityCurve coverage --");
const withCurve = Object.values(allSub).filter(s=>s.solubilityCurve);
console.log("with curve:", withCurve.length, withCurve.map(s=>s.id).join(", "));
console.log("-- no curve solid salts (candidates that never dissolve via phaseSolver) --");
const noCurveSalts = Object.values(allSub).filter(s=>s.stateAtSTP==="solid" && (s.category==="salt") && !s.solubilityCurve);
console.log(noCurveSalts.length, noCurveSalts.map(s=>s.id).join(", "));
console.log("-- substances with dissociation that are missing from IONS --");
console.log("-- NH3 legacy vs NH3_aq --", !!allSub["NH3"], !!allSub["NH3_aq"], !!allSub["NH3_gas"]);

import { ALL_SUBSTANCES } from "../../src/data/substances/index";
import { SUBSTANCES_V2 } from "../../src/data/substances/merged";
import { CATEGORY_LABELS } from "../../src/data/reagentIndex";
const newIds = new Set(Object.keys(ALL_SUBSTANCES));
const legacyIds = Object.keys(SUBSTANCES_V2).filter(id => !newIds.has(id));
console.log("legacy-only:", legacyIds);
// all legacy overrides present in V2 (how many differ from new)
let overrideSame=0, overrideDiff=0;
for (const id of Object.keys(ALL_SUBSTANCES)) {
  const a = ALL_SUBSTANCES[id], b = SUBSTANCES_V2[id];
  if (a === b) continue;
}
console.log("note: V2 has", Object.keys(SUBSTANCES_V2).length, "new", Object.keys(ALL_SUBSTANCES).length);
const mpbp: string[] = [];
const zeroMass: string[] = [];
const badCat: string[] = [];
for (const s of Object.values(SUBSTANCES_V2)) {
  if (!(s.meltingPoint < s.boilingPoint)) mpbp.push(`${s.id}(mp=${s.meltingPoint},bp=${s.boilingPoint})`);
  if (!(s.molarMass > 0)) zeroMass.push(`${s.id}(formula=${s.formula})`);
  if (!CATEGORY_LABELS[s.category]) badCat.push(`${s.id} category=${s.category}`);
}
console.log("\nV2 mp>=bp count", mpbp.length, "\n", mpbp.join(", "));
console.log("\nV2 molarMass<=0 count", zeroMass.length, "\n", zeroMass.join(", "));
console.log("\nbad category", badCat);
// duplicate name?
const nameCount: Record<string, string[]> = {};
for (const s of Object.values(SUBSTANCES_V2)) { (nameCount[s.nameZh] ||= []).push(s.id); }
console.log("\ndup names", Object.entries(nameCount).filter(([,v])=>v.length>1));
// ids count per category
const byCat: Record<string, number> = {};
for (const s of Object.values(SUBSTANCES_V2)) byCat[s.category] = (byCat[s.category]??0)+1;
console.log("categories", byCat);
// check non-strong electrolytes with pKa and no conjugate chain
import { buildWeakSystems } from "../../src/engine/solvers/acidBaseSolver";
const ws = buildWeakSystems(SUBSTANCES_V2);
console.log("weak systems count", ws.length);
console.log(ws.map(w=>`${w.substanceId}[${w.kind}]:${w.conjugateIonIds.join(',')}`).join(" | "));
// solubilityCurve monotonic?
for (const s of Object.values(SUBSTANCES_V2)) {
  if (!s.solubilityCurve) continue;
  const c = s.solubilityCurve;
  for (let i=1;i<c.length;i++) if (c[i].tempC <= c[i-1].tempC) console.log("curve temp not sorted", s.id);
}

import { ALL_SUBSTANCES, SUBSTANCE_BATCHES } from "../../src/data/substances/index";
import { SUBSTANCES_V2 } from "../../src/data/substances/merged";
import { SUBSTANCES as LEGACY_SUBSTANCES } from "../../src/data/substances_legacy";
import { IONS } from "../../src/data/ions";
import { KSP_TABLE, COMPLEX_FORMATIONS, INDICATORS } from "../../src/data/equilibriumTables";

const all = Object.values(ALL_SUBSTANCES);
const v2 = Object.values(SUBSTANCES_V2);
const legacyKeys = Object.keys(LEGACY_SUBSTANCES);
const newKeys = new Set(Object.keys(ALL_SUBSTANCES));
const overlap = legacyKeys.filter((k) => newKeys.has(k));
const legacyOnly = legacyKeys.filter((k) => !newKeys.has(k));
const dupBatch: string[] = [];
{
  const seen = new Set<string>();
  for (const b of Object.values(SUBSTANCE_BATCHES)) for (const s of Object.values(b) as any[]) {
    if (seen.has(s.id)) dupBatch.push(s.id); seen.add(s.id);
  }
}

const mpGeBp = v2.filter((s) => typeof s.meltingPoint === "number" && typeof s.boilingPoint === "number" && s.meltingPoint >= s.boilingPoint).map((s) => `${s.id}:${s.meltingPoint}/${s.boilingPoint}`);
const mpGeBpNew = all.filter((s) => typeof s.meltingPoint === "number" && typeof s.boilingPoint === "number" && s.meltingPoint >= s.boilingPoint).map((s) => `${s.id}:${s.meltingPoint}/${s.boilingPoint}`);
const zeroM = v2.filter((s) => !(s.molarMass > 0));
const noCas = v2.filter((s) => !s.cas);
const undefFields: string[] = [];
for (const s of v2) {
  const o = s as any;
  for (const k of ["id", "nameZh", "formula", "molarMass", "category", "stateAtSTP", "meltingPoint", "boilingPoint", "density", "safety"]) {
    if (o[k] === undefined || o[k] === null || (typeof o[k] === "number" && Number.isNaN(o[k]))) undefFields.push(`${s.id}.${k}`);
  }
  if (!s.safety || ["health", "flammability", "instability"].some((k) => (s.safety as any)[k] === undefined)) undefFields.push(`${s.id}.safety`);
}
// 电荷守恒：dissociation 阴阳离子
const dissociate = v2.filter((s) => (s as any).dissociation);
const ionCharge = (id: string) => (IONS as any)[id]?.charge;
const chargeBad: string[] = [];
const ionMissing: string[] = [];
for (const s of dissociate) {
  const d = (s as any).dissociation as { cations?: string[]; anions?: string[] };
  let q = 0; let ok = true;
  for (const c of d.cations ?? []) { const qq = ionCharge(c); if (qq === undefined) { ionMissing.push(`${s.id}->${c}`); ok = false; } else q += qq; }
  for (const a of d.anions ?? []) { const qq = ionCharge(a); if (qq === undefined) { ionMissing.push(`${s.id}->${a}`); ok = false; } else q += qq; }
  if (ok && Math.abs(q) > 1e-9) chargeBad.push(`${s.id}:${q}`);
}
// 氧化还原半反应覆盖
const redox = v2.filter((s) => (s as any).redoxHalfReactions?.length);
const kspKeys = Object.keys(KSP_TABLE);
const kspMissing = kspKeys.filter((k) => !(k in SUBSTANCES_V2) && !(k in IONS));
const indIds = INDICATORS.map((i) => i.id);
const dataIndicators = v2.filter((s) => s.category === "indicator").map((s) => s.id);
const indicatorMismatch = dataIndicators.filter((id) => !indIds.includes(id));

console.log(JSON.stringify({
  batches: Object.fromEntries(Object.entries(SUBSTANCE_BATCHES).map(([k, v]) => [k, Object.keys(v).length])),
  allCount: all.length, v2Count: v2.length, ions: Object.keys(IONS).length,
  dupBatch, legacyKeys: legacyKeys.length, overlapCount: overlap.length, legacyOnly, legacySampleOverlap: overlap.slice(0, 12),
  mpGeBpNewCount: mpGeBpNew.length, mpGeBpNew, mpGeBpMergedCount: mpGeBp.length, mpGeBpMerged: mpGeBp,
  zeroMCount: zeroM.length, zeroM: zeroM.map((s) => `${s.id}(${s.nameZh},${s.formula})`),
  noCasCount: noCas.length, undefCount: undefFields.length, undefSample: undefFields.slice(0, 20),
  dissociateCount: dissociate.length, chargeBad, ionMissing: ionMissing.slice(0, 20),
  redoxCount: redox.length, redoxIds: redox.map((s) => s.id),
  kspKeys, kspMissing, kspCount: kspKeys.length, complexCount: COMPLEX_FORMATIONS.length,
  indicatorsCount: indIds.length, dataIndicators, indicatorMismatch,
}, null, 1));

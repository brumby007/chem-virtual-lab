import { SUBSTANCES_V2 } from "../../src/data/substances/merged";
for (const s of Object.values(SUBSTANCES_V2)) {
  if (s.redoxHalfReactions?.length) {
    console.log("REDOX", s.id, s.nameZh, JSON.stringify(s.redoxHalfReactions.map(r=>({id:r.id,desc:r.description,e:r.electrons,E0:r.E0,m:r.medium,h:r.protonsConsumed,ox:r.oxidizedSide,red:r.reducedSide}))));
  }
}
for (const id of ["H2","O2","Cl2","Br2","I2","H2O2","MnO2","DryIce","CO2","SO2","SO3","NaClO","CaCO3","KMnO4","K2MnO4","FeCl3","KI","NaBr","PovidoneIodine","Bleach84","ToiletCleaner","Al","Mg","S8","NO2","NO","N2","CuO","Fe2O3","ZnO","SiO2","P2O5","Na2SO3","Na2S","H2S","NaCl","Na2SO4","CuSO4","ZnSO4","AgNO3","PbI2","AgCl","AgBr","AgI","PbSO4","PbCl2","BaCO3","Fe(OH)2","Fe(OH)3","CuCO3","CaSO3","BaCrO4","Ag2CO3","Ag2CrO4","Pb(OH)2","ZnS","MnS","CaF2","SrSO4"]) {
  const s = SUBSTANCES_V2[id];
  console.log("SUB", id, s ? JSON.stringify({M:s.molarMass,st:s.stateAtSTP,cat:s.category,strong:s.dissociation?.isStrong,prods:s.dissociation?.products,dHf:s.deltaHf,colorAq:s.colorAq,colorSolid:s.colorSolid,colorGas:s.colorGas,rx:!!s.redoxHalfReactions}) : "MISSING");
}

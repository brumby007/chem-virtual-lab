import { SimulationEngine } from "../../src/engine/SimulationEngine";
import { getMoles, solidKey } from "../../src/engine/utils/vesselHelpers";
import type { Vessel } from "../../src/types/chemistry";
import { classifyVesselSystem, diffSnapshots, captureSnapshot } from "../../src/engine/reactionTracker";
import { computeVisualState } from "../../src/render/visualStateAdapter";
import { transportSolverTick } from "../../src/engine/solvers/transportSolver";
import { getIndicatorColor } from "../../src/engine/solvers/acidBaseSolver";

const engine = new SimulationEngine();
function mk(id: string, waterMl = 100, tempC = 25, volumeL?: number): Vessel {
  const v = engine.createVessel(id, tempC, volumeL ?? waterMl / 1000);
  if (waterMl > 0) v.moles.set("H2O", waterMl / 18.015);
  return v;
}
function run(v: Vessel, n=3, dt=1) { let ev:any[]=[]; let inc:any[]=[]; for (let i=0;i<n;i++){ const r=engine.tick(v,dt,i); ev.push(...r.events); inc.push(...r.incidents);} return {ev,inc}; }
function summary(v: Vessel) {
  const keys = Array.from(v.moles.entries()).filter(([,n])=>n>1e-9).map(([k,n])=>`${k}=${n.toPrecision(3)}`);
  let pH = engine.readPH(v);
  return `T=${(v.temperatureK-273.15).toFixed(2)}C pH=${pH.toFixed(2)} V=${(v.volumeL*1000).toFixed(1)}mL class=${classifyVesselSystem(v).name} moles={${keys.join(", ")}}`;
}

// 1.1 empty
{
  const v = engine.createVessel("empty");
  console.log("1.1 empty:", `moles=${v.moles.size} vol=${v.volumeL} T=${(v.temperatureK-273.15)}`, summary(v));
}
// 1.2 Na empty / paraffin
{
  const v = engine.createVessel("na-empty", 25, 0);
  engine.addSolidReagent(v, "Na", 0.01);
  run(v,3);
  console.log("1.2a Na empty:", summary(v));
  const v2 = engine.createVessel("na-paraffin",25,0.1);
  engine.addReagentWithThermalEffect(v2,"LiquidParaffin",0.3);
  engine.addSolidReagent(v2,"Na",0.01);
  const t0=v2.temperatureK; run(v2,3);
  console.log("1.2b Na paraffin:", `dT=${(v2.temperatureK-t0).toFixed(3)}`, summary(v2));
}
// 1.3 anhydrous CuSO4
{
  const v = engine.createVessel("cuso4-dry",25,0);
  engine.addSolidReagent(v,"CuSO4",0.01); run(v,2);
  console.log("1.3a CuSO4 dry:", summary(v), "solid=",getMoles(v,"CuSO4(s)"), "Cu2=",getMoles(v,"Cu2+"));
  const v2 = mk("cuso4-wet",100);
  engine.addSolidReagent(v2,"CuSO4",0.01); run(v2,2);
  console.log("1.3b CuSO4 + water:", summary(v2), "solid=",getMoles(v2,"CuSO4(s)"), "Cu2=",getMoles(v2,"Cu2+"), "VS color=", JSON.stringify(computeVisualState(v2).liquidPhases));
}
// 2.1 Na+H2O
{
  const v=mk("na-water",100); engine.addSolidReagent(v,"Na",0.01); const t0=v.temperatureK; const {ev}=run(v,5);
  console.log("2.1 Na+H2O:", `dT=${(v.temperatureK-t0).toFixed(2)} pH=${engine.readPH(v).toFixed(2)} H2=${getMoles(v,"H2(g)")} Na=${getMoles(v,"Na(s)")} Na+=${getMoles(v,"Na+")} redoxEv=${ev.filter(e=>e.solver==='redoxElectroSolver').length}`, summary(v));
}
// 2.2 K+H2O
{
  const v=mk("k-water",100); engine.addSolidReagent(v,"K",0.01); const t0=v.temperatureK; const {inc}=run(v,5);
  console.log("2.2 K+H2O:", `dT=${(v.temperatureK-t0).toFixed(2)} pH=${engine.readPH(v).toFixed(2)} H2=${getMoles(v,"H2(g)")} incidents=${inc.map(i=>i.type).join(',')}`, summary(v));
}
// 2.3 CaO
{
  const v=mk("cao",100); engine.addSolidReagent(v,"CaO",0.02); const t0=v.temperatureK; run(v,2);
  console.log("2.3 CaO+H2O:", `dT=${(v.temperatureK-t0).toFixed(2)} pH=${engine.readPH(v).toFixed(2)}`, summary(v));
}
// 2.4 Na2O2
{
  const v=mk("na2o2",100); engine.addSolidReagent(v,"Na2O2",0.02); const t0=v.temperatureK; run(v,2);
  console.log("2.4 Na2O2:", `dT=${(v.temperatureK-t0).toFixed(2)} pH=${engine.readPH(v).toFixed(2)} O2=${getMoles(v,"O2(g)")}`, summary(v));
}
// 3.1 boiling water
{
  const v=mk("boil",100); v.heatInputRateW=1000; const t0=v.temperatureK; let ev:any[]=[];
  for(let i=0;i<40;i++){ const r=engine.tick(v,1,i); ev.push(...r.events); if(v.temperatureK>373.15+0.5) break; }
  console.log("3.1 boil:", `T=${(v.temperatureK-273.15).toFixed(2)} class=${classifyVesselSystem(v).name} H2O(g)=${getMoles(v,"H2O(g)")} H2O=${getMoles(v,"H2O").toFixed(3)} vol=${(v.volumeL*1000).toFixed(1)} vs.boil=${computeVisualState(v).boilingIntensity.toFixed(2)} gasEv=${computeVisualState(v).gasEvolution.length}`);
  // keep heating 
  for(let i=0;i<20;i++) engine.tick(v,1,50+i);
  console.log("   after 20 more ticks:", `T=${(v.temperatureK-273.15).toFixed(2)} H2O(g)=${getMoles(v,"H2O(g)")} H2O=${getMoles(v,"H2O").toFixed(3)}`);
}
// 3.2 NH4NO3
{
  const v=mk("nh4no3",100); const t0=v.temperatureK; engine.login?.(v); engine.addReagentWithThermalEffect(v,"NH4NO3",0.1); run(v,2);
  console.log("3.2 NH4NO3:", `dT=${(v.temperatureK-t0).toFixed(2)}`, summary(v));
}
// 3.3 KNO3 cooling / alum
{
  const v=engine.createVessel("kno3",100,0); v.moles.set("H2O",100/18.015); v.volumeL=0.1;
  engine.addSolidReagent(v,"KNO3",0.5); run(v,3);
  console.log("3.3a KNO3 hot:", summary(v), "solid=",getMoles(v,"KNO3(s)"), "K+=",getMoles(v,"K+"));
  v.temperatureK=293.15; for(let i=0;i<5;i++) engine.tick(v,1,i+5);
  console.log("3.3a KNO3 cool:", summary(v), "solid=",getMoles(v,"KNO3(s)"), "K+=",getMoles(v,"K+"), "mass=",engine.totalMassG(v).toFixed(3));
  const v2=mk("alum",100); engine.addSolidReagent(v2,"KAl(SO4)2_12H2O",0.1); run(v2,2);
  console.log("3.3b alum:", summary(v2), "solid=",getMoles(v2,"KAl(SO4)2_12H2O(s)"));
}
// 3.4 dry ice
{
  const v=mk("dryice",100,80); const t0=v.temperatureK; engine.addSolidReagent(v,"DryIce",0.1); run(v,3);
  console.log("3.4 DryIce:", `dT=${(v.temperatureK-t0).toFixed(2)} CO2g=${getMoles(v,"CO2(g)")} solid=${getMoles(v,"DryIce(s)")}`, summary(v));
}
// 4.1 titration
{
  const v=mk("titration",50); engine.addReagent(v,"HCl",0.005); run(v,1);
  const phs=[engine.readPH(v)];
  const t0=v.temperatureK;
  for(let i=0;i<10;i++){ engine.addReagent(v,"NaOH",0.0005); engine.tick(v,1,i); phs.push(engine.readPH(v)); }
  console.log("4.1 titration:", `pHs=${phs.map(p=>p.toFixed(2)).join(" ")} dT=${(v.temperatureK-t0).toFixed(2)}`, summary(v));
}
// 4.2 H3PO4
{
  const v=mk("h3po4",100); engine.addReagent(v,"H3PO4",0.01); engine.tick(v,1,0);
  const phs=[engine.readPH(v)];
  for(let i=0;i<30;i++){ engine.addReagent(v,"NaOH",0.001); engine.tick(v,1,i+1); phs.push(engine.readPH(v)); }
  console.log("4.2 H3PO4:", `pHs=${phs.map(p=>p.toFixed(2)).join(" ")}`);
}
// 4.3 hydrolysis
{
  const v=mk("na2co3",100); engine.addReagent(v,"Na2CO3",0.01); run(v,2);
  console.log("4.3a Na2CO3:", `pH=${engine.readPH(v).toFixed(2)}`, summary(v));
  const v2=mk("nh4cl",100); engine.addReagent(v2,"NH4Cl",0.01); run(v2,2);
  console.log("4.3b NH4Cl:", `pH=${engine.readPH(v2).toFixed(2)}`, summary(v2));
}
// 4.4 indicators
{
  console.log("4.4 phenolphthalein pH2/7/13:", getIndicatorColor("phenolphthalein",2), getIndicatorColor("phenolphthalein",7), getIndicatorColor("phenolphthalein",13));
  console.log("4.4 methyl_orange pH2/7/13:", getIndicatorColor("methyl_orange",2), getIndicatorColor("methyl_orange",7), getIndicatorColor("methyl_orange",13));
  console.log("4.4 anthocyanin:", getIndicatorColor("Anthocyanin",2));
  const v=mk("pp",100); engine.addReagent(v,"NaOH",0.01); engine.addReagent(v,"Phenolphthalein",0.001); run(v,2);
  console.log("4.4 vessel PP in base:", summary(v), computeVisualState(v).liquidPhases[0].colorRGBA);
}
// 5.1 CuSO4+NaOH then NH3
{
  const v=mk("cu",100); engine.addReagent(v,"CuSO4",0.01); engine.addReagent(v,"NaOH",0.01); run(v,3);
  console.log("5.1a Cu+NaOH:", `CuOH2=${getMoles(v,"Cu(OH)2(s)")} Cu2=${getMoles(v,"Cu2+")}`, summary(v));
  engine.addReagent(v,"NH3",0.2); run(v,5);
  console.log("5.1b +NH3:", `CuOH2=${getMoles(v,"Cu(OH)2(s)")} complex=${getMoles(v,"[Cu(NH3)4]2+")} Cu2=${getMoles(v,"Cu2+")}`, summary(v), "color=", computeVisualState(v).liquidPhases[0].colorRGBA);
}
// 5.2 AlCl3 + NaOH excess
{
  const v=mk("al",100); engine.addReagent(v,"AlCl3",0.01); engine.addReagent(v,"NaOH",0.03); run(v,2);
  console.log("5.2a Al+OH:", `AlOH3=${getMoles(v,"Al(OH)3(s)")} Al3=${getMoles(v,"Al3+")}`, summary(v));
  engine.addReagent(v,"NaOH",0.1); run(v,5);
  console.log("5.2b excess:", `AlOH3=${getMoles(v,"Al(OH)3(s)")} AlO2=${getMoles(v,"AlO2-")} Al3=${getMoles(v,"Al3+")}`, summary(v));
}
// 5.3 PbI2
{
  const v=mk("pb",100); engine.addReagent(v,"Pb(NO3)2",0.005); engine.addReagent(v,"KI",0.01); run(v,3);
  console.log("5.3 PbI2:", `PbI2s=${getMoles(v,"PbI2(s)")} Pb2=${getMoles(v,"Pb2+")} I=${getMoles(v,"I-")}`, summary(v));
}
// 5.4 AgCl + NH3
{
  const v=mk("ag",100); engine.addReagent(v,"AgNO3",0.005); engine.addReagent(v,"NaCl",0.005); run(v,2);
  console.log("5.4a AgCl:", `AgCl=${getMoles(v,"AgCl(s)")}`, summary(v));
  engine.addReagent(v,"NH3",0.05); run(v,5);
  console.log("5.4b +NH3:", `AgCl=${getMoles(v,"AgCl(s)")} complex=${getMoles(v,"[Ag(NH3)2]+")}`, summary(v));
}
// 5.5 FeSCN
{
  const v=mk("fe",100); engine.addReagent(v,"FeCl3",0.002); engine.addReagent(v,"KSCN",0.006); run(v,2);
  console.log("5.5 FeSCN:", `FeSCN=${getMoles(v,"Fe(SCN)2+")} Fe3=${getMoles(v,"Fe3+")} SCN=${getMoles(v,"SCN-")}`, summary(v), "color=", computeVisualState(v).liquidPhases[0].colorRGBA);
}
// 6.1 Zn + H2SO4
{
  const v=mk("zn",100); engine.addReagent(v,"H2SO4",0.01); engine.addSolidReagent(v,"Zn",0.01); run(v,5);
  console.log("6.1 Zn+H2SO4:", `H2=${getMoles(v,"H2(g)")} Zn(s)=${getMoles(v,"Zn(s)")} Zn2=${getMoles(v,"Zn2+")} pH=${engine.readPH(v).toFixed(2)}`, summary(v));
}
// 6.2 Fe+CuSO4
{
  const v=mk("fe-cu",100); engine.addReagent(v,"CuSO4",0.01); engine.addSolidReagent(v,"Fe",0.01); run(v,5);
  console.log("6.2 Fe+CuSO4:", `Cu(s)=${getMoles(v,"Cu(s)")} Fe2=${getMoles(v,"Fe2+")} Cu2=${getMoles(v,"Cu2+")} Fe(s)=${getMoles(v,"Fe(s)")}`, summary(v));
}
// 6.3 KMnO4+FeSO4 acid
{
  const v=mk("kmno4",100); engine.addReagent(v,"H2SO4",0.01); engine.addReagent(v,"KMnO4",0.002); engine.addReagent(v,"FeSO4",0.01); run(v,5);
  console.log("6.3 KMnO4+FeSO4:", `MnO4=${getMoles(v,"MnO4-")} Mn2=${getMoles(v,"Mn2+")} Fe2=${getMoles(v,"Fe2+")} Fe3=${getMoles(v,"Fe3+")}`, summary(v));
}
// 6.4 Cl2 + KI / Br
{
  const v=mk("cl2ki",100); engine.addReagent(v,"Cl2",0.005); engine.addReagent(v,"KI",0.01); run(v,5);
  console.log("6.4a Cl2+KI:", `I2=${getMoles(v,"I2(s)")+getMoles(v,"I2")} I-=${getMoles(v,"I-")} Cl-=${getMoles(v,"Cl-")} Cl2=${getMoles(v,"Cl2(g)")+getMoles(v,"Cl2")}`, summary(v));
  const v2=mk("cl2br",100); engine.addReagent(v2,"Cl2",0.005); engine.addReagent(v2,"NaBr",0.01); run(v2,5);
  console.log("6.4b Cl2+NaBr:", `Br2=${getMoles(v2,"Br2")} Br-=${getMoles(v2,"Br-")} Cl-=${getMoles(v2,"Cl-")}`, summary(v2));
}
// 7.1 esterification
{
  const v=engine.createVessel("ester",25,0); v.volumeL=0.1; v.moles.set("H2O",100/18.015);
  engine.addReagent(v,"CH3COOH",0.1); engine.addReagent(v,"C2H5OH",0.1); engine.addReagent(v,"H2SO4",0.01); v.heatInputRateW=500;
  run(v,5);
  console.log("7.1 ester:", `ester=${getMoles(v,"CH3COOC2H5").toFixed(4)} acid=${getMoles(v,"CH3COOH").toFixed(4)} alc=${getMoles(v,"C2H5OH").toFixed(4)}`, summary(v));
}
// 7.2 silver mirror
{
  const v=engine.createVessel("silver",25,0); v.volumeL=0.1; v.moles.set("H2O",100/18.015);
  engine.addReagent(v,"AgNO3",0.005); engine.addReagent(v,"NH3",0.2); run(v,2);
  console.log("7.2a tollens:", `complex=${getMoles(v,"[Ag(NH3)2]+").toExponential(3)} pH=${engine.readPH(v).toFixed(2)} OH=${getMoles(v,"OH-").toExponential(3)} Ag=${getMoles(v,"Ag+").toExponential(3)}`);
  engine.addReagent(v,"CH3CHO",0.005); v.heatInputRateW=400; run(v,3);
  console.log("7.2b mirror:", `Ag(s)=${getMoles(v,"Ag(s)").toExponential(3)} aldehyde=${getMoles(v,"CH3CHO").toExponential(3)} complex=${getMoles(v,"[Ag(NH3)2]+").toExponential(3)}`, summary(v));
}
// 7.3 starch iodine + VC
{
  const v=mk("starch",100); engine.addReagent(v,"Starch",0.001); engine.addReagent(v,"PovidoneIodine",0.001); run(v,2);
  console.log("7.3a starch+iodine:", summary(v), "color=", computeVisualState(v).liquidPhases[0].colorRGBA);
  engine.addReagent(v,"VitaminC",0.005); run(v,3);
  console.log("7.3b +VC:", summary(v), "color=", computeVisualState(v).liquidPhases[0].colorRGBA, "I2=", getMoles(v,"I2"), getMoles(v,"I2(s)"));
}
// 7.4 phenol FeCl3 / luminol
{
  const v=mk("phenol",100); engine.addReagent(v,"C6H5OH",0.005); engine.addReagent(v,"FeCl3",0.001); const r=run(v,2);
  console.log("7.4a phenol+FeCl3:", summary(v), "events=", r.ev.filter(e=>e.solver==='organicRuleSolver').map(e=>e.message), "color=", computeVisualState(v).liquidPhases[0].colorRGBA);
  const v2=mk("luminol",100); engine.addReagent(v2,"C8H7N3O2",0.001); engine.addReagent(v2,"H2O2",0.01); engine.addReagent(v2,"NaOH",0.01); const r2=run(v2,2);
  console.log("7.4b luminol:", summary(v2), "events=", r2.ev.map(e=>e.message).filter(m=>/lum|发光|鲁米诺/i.test(m)));
}
// 8.1 honey+water+oil
{
  const v=mk("layers",100); engine.addReagent(v,"Honey",0.05); engine.addReagent(v,"VegetableOil",0.1); run(v,3);
  console.log("8.1 layers:", `layers=${v.layers.length} V=${v.volumeL}`, summary(v));
}
// 8.2 emulsion
{
  const v=mk("emul",100); engine.addReagent(v,"VegetableOil",0.1); engine.addReagent(v,"SDS",0.01); run(v,3);
  console.log("8.2 emulsion:", `layers=${v.layers.length}`, summary(v));
}
// 8.3 iodine extraction
{
  const v=mk("extract",100); engine.addReagent(v,"I2",0.001); engine.addReagent(v,"CCl4",0.05); run(v,3);
  console.log("8.3 extract:", `layers=${v.layers.length} I2=${getMoles(v,"I2").toExponential(2)}`, summary(v));
}
// 9.1 gas generation + wash
{
  const flask=engine.createVessel("flask",25,0); flask.moles.set("H2O",50/18.015); flask.volumeL=0.05;
  engine.addSolidReagent(flask,"CaCO3",0.05); engine.addReagent(flask,"HCl",0.1); run(flask,3);
  console.log("9.1a flask:", `CO2g=${getMoles(flask,"CO2(g)")} CaCO3s=${getMoles(flask,"CaCO3(s)")} CO2aq=${getMoles(flask,"CO2")}`, summary(flask));
  // direct transport test with CO2
  const wash=engine.createVessel("wash",25,0.1); wash.moles.set("H2O",100/18.015); wash.volumeL=0.1;
  engine.addReagent(wash,"Ca(OH)2",0.01); run(wash,1);
  flask.moles.set("CO2(g)",0.05);
  const res = transportSolverTick({flask,wash},{flask:"erlenmeyer_flask",wash:"gas_wash_bottle"},[{id:"c1",kind:"gas_tube",fromVesselId:"flask",fromPortId:"mouth",toVesselId:"wash",toPortId:"dip_inlet",valveOpenPercent:100,dripMode:"rock"} as any],{flask:flask.temperatureK,wash:wash.temperatureK},1,1);
  console.log("9.1b transport:", `events=${res.events.map(e=>e.message)} CaCO3s=${getMoles(wash,"CaCO3(s)")} CO2g=${getMoles(wash,"CO2(g)")}`, summary(wash));
}
// 9.2 distillation
{
  const v=mk("distill",100); engine.addReagent(v,"NaCl",0.05); v.heatInputRateW=1500;
  for(let i=0;i<40;i++) engine.tick(v,1,i);
  console.log("9.2 distill:", summary(v), "condensate none");
}
// 9.3 filtration / 9.4 separatory added via layers check above
// 9.5 galvanic/electrolysis
{
  const v=mk("electro",100); engine.addReagent(v,"CuSO4",0.01); v.appliedVoltage=2;
  const t0=v.history.length; for(let i=0;i<10;i++) engine.tick(v,1,i);
  console.log("9.5 electrolysis 2V 10s:", `Cu(s)=${getMoles(v,"Cu(s)").toExponential(3)} O2g=${getMoles(v,"O2(g)").toExponential(3)} Cu2=${getMoles(v,"Cu2+").toExponential(3)} pH=${engine.readPH(v).toFixed(2)}`);
}
// 10.1 bleach + toilet
{
  const v=mk("bleach",100); engine.addReagent(v,"Bleach84",0.01); engine.addReagent(v,"ToiletCleaner",0.01); const r=run(v,3);
  console.log("10.1 bleach+toilet:", `Cl2g=${getMoles(v,"Cl2(g)")} incidents=${r.inc.length}`, summary(v));
}
// 10.2 sealed overpressure
{
  const v=mk("sealed",100); v.isSealed=true; engine.addSolidReagent(v,"Na2O2",0.5); let inc:any[]=[];
  for(let i=0;i<3;i++){ const r=engine.tick(v,1,i); inc.push(...r.incidents); if(inc.length) break; }
  console.log("10.2 sealed:", `P=${v.pressureAtm.toFixed(2)} sealed=${v.isSealed} incidents=${inc.map(i=>i.type+':'+i.description.slice(0,30)).join('|')} O2g=${getMoles(v,"O2(g)")}`);
}
// 10.3 backflow
{
  const from=engine.createVessel("hotflask",80,0.05); from.moles.set("H2O",50/18.015); from.volumeL=0.05; from.heatInputRateW=0;
  const to=engine.createVessel("wash2",25,0.1); to.moles.set("H2O",100/18.015); to.volumeL=0.1;
  const res=transportSolverTick({from,to},{from:"erlenmeyer_flask",to:"gas_wash_bottle"},[{id:"c1",kind:"gas_tube",fromVesselId:"from",fromPortId:"mouth",toVesselId:"to",toPortId:"dip_inlet",valveOpenPercent:100,dripMode:"rock"} as any],{from:from.temperatureK+5,to:to.temperatureK},1,1);
  console.log("10.3 backflow:", `incidents=${res.inc.map(i=>i.type+':'+i.description.slice(0,24))} fromVol=${(from.volumeL*1000).toFixed(2)} toVol=${(to.volumeL*1000).toFixed(2)} fromH2O=${getMoles(from,"H2O").toFixed(2)}`);
}

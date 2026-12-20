import { SimulationEngine } from "../../src/engine/SimulationEngine";
import { getMoles } from "../../src/engine/utils/vesselHelpers";
import { transportSolverTick } from "../../src/engine/solvers/transportSolver";
import { totalHeatCapacityJPerK, computeDeltaH } from "../../src/engine/solvers/thermoKineticsSolver";
import { IONS } from "../../src/data/ions";
import { SUBSTANCES_V2 } from "../../src/data/substances/merged";
const engine = new SimulationEngine();
// backflow
{
  const from=engine.createVessel("hotflask",80,0.05); from.moles.set("H2O",50/18.015); from.volumeL=0.05; from.heatInputRateW=0;
  const to=engine.createVessel("wash2",25,0.1); to.moles.set("H2O",100/18.015); to.volumeL=0.1;
  const res=transportSolverTick({from,to},{from:"erlenmeyer_flask",to:"gas_wash_bottle"},[{id:"c1",kind:"gas_tube",fromVesselId:"from",fromPortId:"mouth",toVesselId:"to",toPortId:"dip_inlet",valveOpenPercent:100,dripMode:"rock"} as any],{from:from.temperatureK+5,to:to.temperatureK},1,1);
  console.log("10.3 backflow:", `incidents=${res.incidents.map(i=>i.type+':'+i.description.slice(0,26))} fromVol=${(from.volumeL*1000).toFixed(2)} toVol=${(to.volumeL*1000).toFixed(2)} fromH2O=${getMoles(from,"H2O").toFixed(2)}`);
}
// CaO heat debug
{
  const v=engine.createVessel("cao",25,0.1); v.moles.set("H2O",100/18.015);
  engine.addSolidReagent(v,"CaO",0.02);
  const ctx={substances:SUBSTANCES_V2, ions:IONS};
  console.log("CaO pre cap", totalHeatCapacityJPerK(v,ctx));
  const pre=new Map(v.moles);
  const r=engine.tick(v,1,0);
  const post=new Map(v.moles);
  console.log("CaO tick dT=", (v.temperatureK-298.15).toFixed(3), "deltaH", r.deltaH_kJ, "pre", [...pre].map(([k,n])=>`${k}:${n.toExponential(2)}`).join(","), "post", [...post].map(([k,n])=>`${k}:${n.toExponential(2)}`).join(","));
  console.log("accepted deltaH compute pre-post", computeDeltaH(pre,post,ctx));
}

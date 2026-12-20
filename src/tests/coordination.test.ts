// src/tests/coordination.test.ts
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { getMoles } from "../engine/utils/vesselHelpers";

describe("配位化学与两性转化引擎", () => {
  it("场景8：Cu(OH)2 沉淀遇过量氨水溶解，生成深蓝色 [Cu(NH3)4]2+", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v12", 25, 1.0);
    engine.addSolidReagent(vessel, "Cu(OH)2", 0.01);
    engine.addReagent(vessel, "NH3", 0.2); // 过量氨水

    for (let i = 0; i < 5; i++) engine.tick(vessel, 1, i);

    expect(getMoles(vessel, "Cu(OH)2(s)")).toBeLessThan(0.001);
    expect(getMoles(vessel, "[Cu(NH3)4]2+")).toBeGreaterThan(0.009);
  });

  it("场景9：AgCl 沉淀溶于过量氨水，生成银氨溶液 [Ag(NH3)2]+", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v13", 25, 1.0);
    engine.addSolidReagent(vessel, "AgCl", 0.01);
    engine.addReagent(vessel, "NH3", 0.3);

    for (let i = 0; i < 5; i++) engine.tick(vessel, 1, i);

    expect(getMoles(vessel, "AgCl(s)")).toBeLessThan(0.001);
    expect(getMoles(vessel, "[Ag(NH3)2]+")).toBeGreaterThan(0.009);
  });

  it("场景10：Fe3+ 遇 SCN- 显血红色，生成 [FeSCN]2+ 配离子", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v14", 25, 1.0);
    engine.addReagent(vessel, "FeCl3", 0.01);
    engine.addReagent(vessel, "KSCN", 0.01);

    engine.tick(vessel, 1, 0);

    expect(getMoles(vessel, "Fe(SCN)2+")).toBeGreaterThan(0);
    expect(getMoles(vessel, "Fe3+")).toBeLessThan(0.01);
  });

  it("场景11：Al(OH)3 两性氢氧化物遇过量强碱重新溶解为 AlO2-", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v15", 25, 1.0);
    engine.addSolidReagent(vessel, "Al(OH)3", 0.01);
    engine.addReagent(vessel, "NaOH", 0.2); // 过量强碱

    for (let i = 0; i < 5; i++) engine.tick(vessel, 1, i);

    expect(getMoles(vessel, "Al(OH)3(s)")).toBeLessThan(0.001);
    expect(getMoles(vessel, "AlO2-")).toBeGreaterThan(0.009);
  });

  it("质量守恒：配位反应前后总质量不变（忽略未入库的释放离子质量差异可忽略不计）", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v16", 25, 1.0);
    engine.addReagent(vessel, "FeCl3", 0.01);
    engine.addReagent(vessel, "KSCN", 0.01);
    const before = engine.totalMassG(vessel);
    engine.tick(vessel, 1, 0);
    const after = engine.totalMassG(vessel);
    expect(after).toBeCloseTo(before, 2);
  });
});

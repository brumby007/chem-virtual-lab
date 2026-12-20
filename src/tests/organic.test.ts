// src/tests/organic.test.ts
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { getMoles, addMoles } from "../engine/utils/vesselHelpers";

describe("有机官能团反应推导引擎", () => {
  it("场景18：乙醇 + 乙酸 浓硫酸催化酯化，生成乙酸乙酯", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v23", 25, 1.0);
    engine.addReagent(vessel, "H2SO4", 0.05); // 催化剂
    engine.addReagent(vessel, "CH3COOH", 0.2);
    engine.addReagent(vessel, "C2H5OH", 0.2);
    vessel.heatInputRateW = 50; // 水浴加热

    for (let i = 0; i < 5; i++) engine.tick(vessel, 1, i);

    expect(getMoles(vessel, "CH3COOC2H5")).toBeGreaterThan(0);
  });

  it("场景19：乙酸乙酯 + 强碱 皂化反应，生成乙酸钠与乙醇", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v24", 25, 1.0);
    engine.addReagent(vessel, "NaOH", 0.1);
    engine.tick(vessel, 1, -1); // 结算 OH- 缓存
    // 直接投入乙酸乙酯（模拟已生成的酯）
    addMoles(vessel, "CH3COOC2H5", 0.1);

    engine.tick(vessel, 1, 0);

    expect(getMoles(vessel, "CH3COO-")).toBeGreaterThan(0);
    expect(getMoles(vessel, "C2H5OH")).toBeGreaterThan(0);
    expect(getMoles(vessel, "CH3COOC2H5")).toBeLessThan(0.1);
  });

  it("场景20：乙醛 + 银氨溶液 水浴加热 -> 银镜反应", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v25", 25, 1.0);
    engine.addReagent(vessel, "AgNO3", 0.02);
    engine.addReagent(vessel, "NH3", 0.1);
    engine.addReagent(vessel, "NaOH", 0.02);
    engine.tick(vessel, 1, -1); // 先生成 [Ag(NH3)2]+ 并结算 OH- 缓存
    engine.addReagent(vessel, "CH3CHO", 0.01);
    vessel.heatInputRateW = 30; // 水浴加热

    for (let i = 0; i < 5; i++) engine.tick(vessel, 1, i);

    expect(getMoles(vessel, "Ag(s)")).toBeGreaterThan(0);
  });

  it("场景21：乙烯使溴水褪色（加成反应，定量消耗 Br2）", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v26", 25, 1.0);
    engine.addReagent(vessel, "Br2", 0.01);
    engine.addReagent(vessel, "C2H4", 0.02);

    const before = getMoles(vessel, "Br2");
    engine.tick(vessel, 1, 0);
    const after = getMoles(vessel, "Br2");

    expect(after).toBeLessThan(before);
  });

  it("场景22：苯酚遇 FeCl3 显紫色特征反应（定性显色事件）", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v27", 25, 1.0);
    engine.addReagent(vessel, "C6H5OH", 0.02);
    engine.addReagent(vessel, "FeCl3", 0.01);

    const result = engine.tick(vessel, 1, 0);
    const colorEvent = result.events.find((e) => e.data?.reaction === "phenol_fecl3_color");
    expect(colorEvent).toBeDefined();
  });
});

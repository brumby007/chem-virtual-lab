// src/tests/safety.test.ts
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { getMoles, addMoles } from "../engine/utils/vesselHelpers";
import { checkDilutionOrderHazard } from "../engine/solvers/safetyPhysicsSolver";

describe("实验室安全与极限物理仿真", () => {
  it("场景23：密闭容器中 CaCO3+盐酸持续产生 CO2，超压触发裂爆事故", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v28", 25, 1.0);
    vessel.isSealed = true;
    // 直接模拟反应已生成大量 CO2 气体（PV=nRT 超压判定与具体生成途径解耦测试）
    addMoles(vessel, "CO2(g)", 0.5);

    const result = engine.tick(vessel, 1, 0);
    const rupture = result.incidents.find((i) => i.type === "overpressure_rupture");

    expect(rupture).toBeDefined();
    expect(vessel.isSealed).toBe(false); // 事故后容器失压
    expect(getMoles(vessel, "CO2(g)")).toBe(0); // 气体泄出
  });

  it("场景24：浓酸稀释顺序错误（水倒入酸）触发暴沸飞溅警告", () => {
    const incident = checkDilutionOrderHazard(1.84, true);
    expect(incident).not.toBeNull();
    expect(incident?.type).toBe("bumping");

    const safeIncident = checkDilutionOrderHazard(1.84, false);
    expect(safeIncident).toBeNull();
  });

  it("场景25：未开启通风橱时，有毒气体逸出应触发安全警告", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v29", 25, 1.0);
    vessel.isSealed = false;
    vessel.ventilationActive = false;
    addMoles(vessel, "NH3(g)", 0.01); // 假设氨气逸出到气相

    const result = engine.tick(vessel, 0.001, 0); // 极短时间内逸出 -> 速率很高
    const warning = result.incidents.find((i) => i.type === "toxic_release");
    expect(warning).toBeDefined();
  });

  it("压强计算：PV=nRT 数值应与理想气体定律一致", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v30", 25, 0.5);
    vessel.isSealed = true;
    addMoles(vessel, "O2(g)", 0.01);
    engine.tick(vessel, 1, 0);
    // P = nRT/V，headspace 假设为 0.5L（见 safetyPhysicsSolver 中 HEADSPACE_L 常量）
    const expectedP = (0.01 * 0.082057 * vessel.temperatureK) / 0.5;
    expect(vessel.pressureAtm).toBeCloseTo(expectedP, 2);
  });
});

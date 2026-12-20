// src/tests/precipitation.test.ts
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { getMoles } from "../engine/utils/vesselHelpers";

describe("离子复分解与沉淀溶解平衡引擎", () => {
  it("场景6：BaCl2 + Na2SO4 -> 生成 BaSO4 白色沉淀（Q > Ksp）", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v8", 25, 1.0);
    engine.addReagent(vessel, "BaCl2", 0.05);
    engine.addReagent(vessel, "Na2SO4", 0.05);
    engine.tick(vessel, 1, 0);

    const solidBaSO4 = getMoles(vessel, "BaSO4(s)");
    expect(solidBaSO4).toBeGreaterThan(0.049); // 几乎完全沉淀（Ksp 极小）
    // 溶液中剩余 Ba2+/SO4^2- 浓度应极低
    expect(getMoles(vessel, "Ba2+")).toBeLessThan(1e-3);
  });

  it("场景7：AgNO3 + NaCl -> AgCl 沉淀，稀释后部分重新溶解 (Q<Ksp)", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v9", 25, 1.0);
    engine.addReagent(vessel, "AgNO3", 0.01);
    engine.addReagent(vessel, "NaCl", 0.01);
    engine.tick(vessel, 1, 0);
    const solidBefore = getMoles(vessel, "AgCl(s)");
    expect(solidBefore).toBeGreaterThan(0.0099);

    // 大幅稀释（体积扩大100倍），降低离子积，部分沉淀应重新溶解
    vessel.volumeL = 100;
    engine.tick(vessel, 1, 1);
    const solidAfter = getMoles(vessel, "AgCl(s)");
    expect(solidAfter).toBeLessThan(solidBefore);
  });

  it("质量守恒：沉淀生成前后总质量不变", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v10", 25, 1.0);
    engine.addReagent(vessel, "BaCl2", 0.02);
    engine.addReagent(vessel, "Na2SO4", 0.02);
    const before = engine.totalMassG(vessel);
    engine.tick(vessel, 1, 0);
    const after = engine.totalMassG(vessel);
    expect(after).toBeCloseTo(before, 3);
  });

  it("电荷守恒：沉淀生成消耗等量正负电荷", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v11", 25, 1.0);
    engine.addReagent(vessel, "BaCl2", 0.02);
    engine.addReagent(vessel, "Na2SO4", 0.02);
    engine.tick(vessel, 1, 0);
    expect(engine.netChargeMol(vessel)).toBeCloseTo(0, 6);
  });
});

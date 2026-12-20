// src/tests/acidBase.test.ts
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";

describe("酸碱平衡与精准 pH 求解器", () => {
  it("场景1：强酸 0.1 mol/L HCl，pH 应接近 1.00", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v1", 25, 1.0);
    engine.addReagent(vessel, "HCl", 0.1);
    engine.tick(vessel, 1, 0);
    expect(engine.readPH(vessel)).toBeCloseTo(1.0, 1);
  });

  it("场景2：强碱 0.1 mol/L NaOH，pH 应接近 13.00", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v2", 25, 1.0);
    engine.addReagent(vessel, "NaOH", 0.1);
    engine.tick(vessel, 1, 0);
    expect(engine.readPH(vessel)).toBeCloseTo(13.0, 1);
  });

  it("场景3：弱酸 0.1 mol/L 乙酸，pH 应接近理论值 2.87", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v3", 25, 1.0);
    engine.addReagent(vessel, "CH3COOH", 0.1);
    engine.tick(vessel, 1, 0);
    const pH = engine.readPH(vessel);
    expect(pH).toBeGreaterThan(2.5);
    expect(pH).toBeLessThan(3.2);
  });

  it("场景4：弱碱 0.1 mol/L 氨水，pH 应接近理论值 11.1", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v4", 25, 1.0);
    engine.addReagent(vessel, "NH3", 0.1);
    engine.tick(vessel, 1, 0);
    const pH = engine.readPH(vessel);
    expect(pH).toBeGreaterThan(10.7);
    expect(pH).toBeLessThan(11.5);
  });

  it("场景5：多元酸(磷酸)滴定 —— 随 NaOH 加入 pH 单调上升并经过多个缓冲区", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v5", 25, 1.0);
    engine.addReagent(vessel, "H3PO4", 0.01);
    engine.tick(vessel, 1, 0);
    const pHSeries: number[] = [engine.readPH(vessel)];

    const incrementsMol = [0.002, 0.002, 0.002, 0.002, 0.002, 0.004, 0.006, 0.01, 0.01];
    for (let i = 0; i < incrementsMol.length; i++) {
      engine.addReagent(vessel, "NaOH", incrementsMol[i]);
      engine.tick(vessel, 1, i + 1);
      pHSeries.push(engine.readPH(vessel));
    }

    // pH 应整体单调不下降（允许数值误差 1e-6）
    for (let i = 1; i < pHSeries.length; i++) {
      expect(pHSeries[i]).toBeGreaterThanOrEqual(pHSeries[i - 1] - 1e-6);
    }
    // 滴定终点附近应显著偏碱性
    expect(pHSeries[pHSeries.length - 1]).toBeGreaterThan(9);
    // 起始应为酸性
    expect(pHSeries[0]).toBeLessThan(3);
  });

  it("质量守恒：加入 NaCl 后容器总质量 = 初始质量 + 投入质量", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v6", 25, 1.0);
    const before = engine.totalMassG(vessel);
    engine.addReagent(vessel, "NaCl", 0.5);
    const after = engine.totalMassG(vessel);
    expect(after - before).toBeCloseTo(0.5 * 58.44, 3);
  });

  it("电荷守恒：强电解质溶液中正负电荷总数之和应为 0", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v7", 25, 1.0);
    engine.addReagent(vessel, "CuSO4", 0.2);
    engine.addReagent(vessel, "NaCl", 0.3);
    expect(engine.netChargeMol(vessel)).toBeCloseTo(0, 6);
  });
});

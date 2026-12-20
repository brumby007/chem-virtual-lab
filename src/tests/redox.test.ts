// src/tests/redox.test.ts
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { getMoles } from "../engine/utils/vesselHelpers";
import { computeGalvanicVoltage, molesByFaradaysLaw } from "../engine/solvers/redoxElectroSolver";
import { SUBSTANCES } from "../data/substances_legacy";

describe("氧化还原与电化学引擎", () => {
  it("场景12：Zn 置换 CuSO4 溶液中的 Cu2+（活泼金属置换反应）", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v17", 25, 1.0);
    engine.addReagent(vessel, "CuSO4", 0.05);
    engine.addSolidReagent(vessel, "Zn", 0.1); // 过量锌粒

    for (let i = 0; i < 30; i++) engine.tick(vessel, 1, i);

    expect(getMoles(vessel, "Cu2+")).toBeLessThan(0.04);
    expect(getMoles(vessel, "Zn2+")).toBeGreaterThan(0.005);
  });

  it("场景13：原电池电压读数 —— 锌铜原电池标准电动势应接近 1.10 V", () => {
    const zincHalf = SUBSTANCES.Zn.redoxHalfReactions![0];
    const copperHalf = SUBSTANCES.Cu.redoxHalfReactions![0];
    // 标准状态下 Q≈1（各离子浓度 1 mol/L）
    const voltage = computeGalvanicVoltage(copperHalf, 1, zincHalf, 1, 298.15);
    expect(voltage).toBeCloseTo(1.1, 1);
  });

  it("场景14：电解模式 —— 法拉第定律定量计算电解析出量", () => {
    // 2.0 A 电流通电 965 秒，双电子过程（如 Cu2+ + 2e- -> Cu）
    const n = molesByFaradaysLaw(2.0, 965, 2);
    // n = I*t/(z*F) = 2*965/(2*96485) ≈ 0.01 mol
    expect(n).toBeCloseTo(0.01, 3);
  });

  it("场景15：酸性 KMnO4 氧化 FeSO4（经典氧化还原滴定），Fe2+ 被氧化为 Fe3+", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v18", 25, 1.0);
    engine.addReagent(vessel, "H2SO4", 0.2);
    engine.tick(vessel, 1, -1); // 先结算 H+ 缓存，避免计量缺口影响后续质量核算
    engine.addReagent(vessel, "FeSO4", 0.1);
    engine.addReagent(vessel, "KMnO4", 0.02);

    for (let i = 0; i < 40; i++) engine.tick(vessel, 1, i);

    expect(getMoles(vessel, "Fe3+")).toBeGreaterThan(0.01);
    expect(getMoles(vessel, "Mn2+")).toBeGreaterThan(0.001);
    expect(getMoles(vessel, "Fe2+")).toBeLessThan(0.1);
  });

  it("电荷守恒：氧化还原反应中电子转移不产生净电荷", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v19", 25, 1.0);
    engine.addReagent(vessel, "CuSO4", 0.05);
    engine.addSolidReagent(vessel, "Zn", 0.1);
    for (let i = 0; i < 10; i++) engine.tick(vessel, 1, i);
    expect(engine.netChargeMol(vessel)).toBeCloseTo(0, 4);
  });
});

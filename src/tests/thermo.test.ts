// src/tests/thermo.test.ts
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { kelvinToCelsius } from "../engine/utils/math";
import { arrheniusActivationGate, canOvercomeActivationEnergy } from "../engine/solvers/thermoKineticsSolver";

describe("热力学与反应动力学引擎", () => {
  it("场景16：浓硫酸溶于水剧烈放热，温度应显著升高", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v20", 25, 1.0);
    const before = vessel.temperatureK;
    const { deltaH_kJ, deltaTK } = engine.addReagentWithThermalEffect(vessel, "H2SO4", 0.5);
    expect(deltaH_kJ).toBeLessThan(0); // 放热，ΔH<0
    expect(deltaTK).toBeGreaterThan(0);
    expect(kelvinToCelsius(vessel.temperatureK)).toBeGreaterThan(kelvinToCelsius(before));
  });

  it("场景17：硝酸铵溶解显著吸热，温度应下降（制冷现象）", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v21", 25, 1.0);
    const before = vessel.temperatureK;
    const { deltaH_kJ, deltaTK } = engine.addReagentWithThermalEffect(vessel, "NH4NO3", 0.5);
    expect(deltaH_kJ).toBeGreaterThan(0); // 吸热，ΔH>0
    expect(deltaTK).toBeLessThan(0);
    expect(vessel.temperatureK).toBeLessThan(before);
  });

  it("活化能门槛：常温下高活化能反应几乎不触发，点燃/催化后可触发", () => {
    const roomTempK = 298.15;
    const highEa = 150000; // J/mol，典型需要点燃的有机反应
    expect(canOvercomeActivationEnergy(highEa, roomTempK, false, false)).toBe(false);
    expect(canOvercomeActivationEnergy(highEa, roomTempK, true, false)).toBe(true); // 电火花/紫外点燃
    expect(canOvercomeActivationEnergy(highEa, roomTempK, false, true)).toBe(true); // 催化剂降低活化能
  });

  it("阿伦尼乌斯速率常数：温度升高应使速率常数单调增大", () => {
    const k1 = arrheniusActivationGate(1e13, 80000, 298.15, 1e6);
    const k2 = arrheniusActivationGate(1e13, 80000, 350, 1e6);
    expect(k2).toBeGreaterThan(k1);
  });

  it("质量守恒：溶解放热/吸热过程不改变总质量", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v22", 25, 1.0);
    const before = engine.totalMassG(vessel);
    engine.addReagentWithThermalEffect(vessel, "NH4NO3", 0.3);
    const after = engine.totalMassG(vessel);
    expect(after - before).toBeCloseTo(0.3 * 80.04, 3);
  });
});

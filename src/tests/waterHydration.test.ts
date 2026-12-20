// src/tests/waterHydration.test.ts
// 验证两处修复：①新建容器默认全空(不自带水)；②活泼金属/活泼氧化物遇水的
// 通用反应路径（通过给 Na/Li/K/Rb/Ca 补齐 redoxHalfReactions、给 H2O 补上
// "2H2O+2e- -> H2+2OH-"还原半反应，让已有的通用氧化还原配对算法自动发现这些
// 反应——不是为钠单独写的 if 分支）。
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { getMoles, solidKey } from "../engine/utils/vesselHelpers";
import { useLabStore } from "../store/labStore";

describe("容器默认全空（问题一）", () => {
  it("从器皿库新建的烧杯：H2O摩尔数为0，总液面高度(volumeL)为0", () => {
    const id = useLabStore.getState().addVessel("测试烧杯", "beaker");
    const vessel = useLabStore.getState().vessels[id];
    expect(getMoles(vessel, "H2O")).toBe(0);
    expect(vessel.volumeL).toBe(0);
  });

  it("一键加入100mL蒸馏水后，H2O摩尔数与液面高度都如实增加", () => {
    const id = useLabStore.getState().addVessel("测试烧杯2", "beaker");
    useLabStore.getState().addDistilledWater(id, 100);
    const vessel = useLabStore.getState().vessels[id];
    expect(getMoles(vessel, "H2O")).toBeCloseTo(100 / 18.015, 3);
    expect(vessel.volumeL).toBeCloseTo(0.1, 6);
  });
});

describe("活泼金属/活泼氧化物遇水的通用反应路径（问题二）", () => {
  it("金属钠投入空烧杯：完全稳定，不产生H2/NaOH/温升", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("dry", 25, 0);
    engine.addSolidReagent(vessel, "Na", 0.01);
    const t0 = vessel.temperatureK;
    for (let i = 0; i < 5; i++) engine.tick(vessel, 1, i);
    expect(getMoles(vessel, solidKey("Na"))).toBeCloseTo(0.01, 6);
    expect(getMoles(vessel, "Na+")).toBe(0);
    expect(getMoles(vessel, "H2(g)")).toBe(0);
    expect(vessel.temperatureK).toBeCloseTo(t0, 1);
  });

  it("金属钠投入液体石蜡：完全稳定，不发生反应", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("paraffin", 25, 0.1);
    engine.addReagentWithThermalEffect(vessel, "LiquidParaffin", 0.3);
    engine.addSolidReagent(vessel, "Na", 0.01);
    const t0 = vessel.temperatureK;
    for (let i = 0; i < 5; i++) engine.tick(vessel, 1, i);
    expect(getMoles(vessel, solidKey("Na"))).toBeCloseTo(0.01, 6);
    expect(getMoles(vessel, "Na+")).toBe(0);
    expect(getMoles(vessel, "H2(g)")).toBe(0);
    expect(vessel.temperatureK).toBeCloseTo(t0, 0);
  });

  it("金属钠(0.01mol)投入100mL水：钠耗尽，生成约0.01mol NaOH(pH>12)，放出约0.005mol H2，明显放热", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("water", 25, 0);
    const molesWater = 100 / 18.015;
    vessel.moles.set("H2O", molesWater);
    vessel.volumeL = 0.1;
    engine.addSolidReagent(vessel, "Na", 0.01);
    const t0 = vessel.temperatureK;
    const allEvents: { solver: string }[] = [];
    for (let i = 0; i < 5; i++) {
      const result = engine.tick(vessel, 1, i);
      allEvents.push(...result.events);
    }

    expect(getMoles(vessel, solidKey("Na"))).toBeCloseTo(0, 6);
    expect(getMoles(vessel, "Na+")).toBeCloseTo(0.01, 3);
    expect(getMoles(vessel, "OH-")).toBeGreaterThan(0); // 碱性环境；精确值由pH缓存动态给出
    expect(getMoles(vessel, "H2(g)")).toBeCloseTo(0.005, 3);
    expect(engine.readPH(vessel)).toBeGreaterThan(12);
    expect(vessel.temperatureK).toBeGreaterThan(t0 + 1); // 明显放热升温
    expect(allEvents.some((e) => e.solver === "redoxElectroSolver")).toBe(true);
  });
});

describe("固体遇水的另外三条通用水合反应（举一反三验证）", () => {
  it("生石灰CaO遇水：剧烈放热生成Ca(OH)2(即Ca2+ + OH-)", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("caoVessel", 25, 0);
    vessel.moles.set("H2O", 100 / 18.015);
    vessel.volumeL = 0.1;
    engine.addSolidReagent(vessel, "CaO", 0.02);
    const t0 = vessel.temperatureK;
    engine.tick(vessel, 1, 0);
    expect(getMoles(vessel, solidKey("CaO"))).toBeCloseTo(0, 6);
    expect(getMoles(vessel, "Ca2+")).toBeCloseTo(0.02, 4);
    expect(vessel.temperatureK).toBeGreaterThan(t0 + 1);
  });

  it("过氧化钠Na2O2遇水：放热并放出O2，生成NaOH", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("na2o2Vessel", 25, 0);
    vessel.moles.set("H2O", 100 / 18.015);
    vessel.volumeL = 0.1;
    engine.addSolidReagent(vessel, "Na2O2", 0.02);
    const t0 = vessel.temperatureK;
    engine.tick(vessel, 1, 0);
    expect(getMoles(vessel, solidKey("Na2O2"))).toBeCloseTo(0, 6);
    expect(getMoles(vessel, "Na+")).toBeCloseTo(0.04, 4);
    expect(getMoles(vessel, "O2(g)")).toBeCloseTo(0.01, 4);
    expect(vessel.temperatureK).toBeGreaterThan(t0 + 0.5);
  });

  it("无水硫酸铜CuSO4遇水：白色固体立即变为含Cu2+的蓝色溶液", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("cuso4Vessel", 25, 0);
    vessel.moles.set("H2O", 100 / 18.015);
    vessel.volumeL = 0.1;
    engine.addSolidReagent(vessel, "CuSO4", 0.01);
    engine.tick(vessel, 1, 0);
    expect(getMoles(vessel, solidKey("CuSO4"))).toBeCloseTo(0, 6);
    expect(getMoles(vessel, "Cu2+")).toBeCloseTo(0.01, 4);
    expect(getMoles(vessel, "SO4^2-")).toBeCloseTo(0.01, 4);
  });

  it("无水CuSO4放进不含水的液体介质(液体石蜡)：保持白色固体，不反应", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("cuso4Dry", 25, 0.1);
    engine.addReagentWithThermalEffect(vessel, "LiquidParaffin", 0.3);
    engine.addSolidReagent(vessel, "CuSO4", 0.01);
    engine.tick(vessel, 1, 0);
    expect(getMoles(vessel, solidKey("CuSO4"))).toBeCloseTo(0.01, 6);
    expect(getMoles(vessel, "Cu2+")).toBe(0);
  });
});

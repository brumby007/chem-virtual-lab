// src/tests/transportSolver.test.ts
// 验证跨容器传质求解器的两条已实现路径：气体导流+洗气吸收、重力滴加转移，
// 质量守恒（蒸馏分离路径本版未实现，不在此测试范围内，已在交付说明中注明）。
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { transportSolverTick } from "../engine/solvers/transportSolver";
import { createConnection } from "../engine/apparatusGraph";
import { getMoles } from "../engine/utils/vesselHelpers";
import { SUBSTANCES_V2 } from "../data/substances/merged";
import { IONS } from "../data/ions";
import type { Vessel } from "../types/chemistry";

// 注意：SimulationEngine.totalMassG() 为了配合"弱酸碱pH展示缓存"这一约定，
// 故意把 H+/OH- 排除在质量统计之外——那是因为在弱酸碱体系里，H+/OH-只是
// 每个Tick按电荷守恒重新算出来的展示值，其"真实"质量早已算在对应弱酸/弱碱
// 物质的总量里，不能重复计数。
// 但洗气吸收这类反应消耗的是强碱(Ca(OH)2/NaOH)解离出的OH-，那才是它唯一的
// 物质来源——所以这里的质量守恒校验必须把 H+/OH- 也如实计入，否则会把它们
// 被消耗掉的真实质量误判成"凭空产生"。两处用途不同，互不冲突。
function totalMassOfVessels(_engine: SimulationEngine, vessels: Record<string, Vessel>): number {
  let total = 0;
  for (const v of Object.values(vessels)) {
    for (const [key, n] of v.moles.entries()) {
      const bare = key.replace(/\(s\)$|\(g\)$/, "");
      const M = SUBSTANCES_V2[bare]?.molarMass ?? IONS[bare]?.molarMass;
      if (M !== undefined) total += n * M;
    }
  }
  return total;
}

describe("跨容器传质求解器", () => {
  it("场景：CO2气体经导管导入洗气瓶(澄清石灰水)，瞬间变浑浊生成CaCO3沉淀，且两容器总质量守恒", () => {
    const engine = new SimulationEngine();
    const flask = engine.createVessel("flask", 25, 0.2);
    const wash = engine.createVessel("wash", 25, 0.2);
    engine.addReagentWithThermalEffect(wash, "Ca(OH)2", 0.01);
    engine.tick(wash, 1, 0);
    flask.moles.set("CO2(g)", 0.02);

    const vessels = { flask, wash };
    const before = totalMassOfVessels(engine, vessels);

    const conn = createConnection("gas_tube", "flask", "mouth", "wash", "dip_inlet");
    const apparatusIds = { flask: "erlenmeyer_flask", wash: "gas_wash_bottle" };

    for (let i = 0; i < 10; i++) {
      transportSolverTick(vessels, apparatusIds, [conn], {}, 1, i);
    }

    const after = totalMassOfVessels(engine, vessels);
    expect(after).toBeCloseTo(before, 3);
    expect(getMoles(wash, "CaCO3(s)")).toBeGreaterThan(0);
    expect(getMoles(flask, "CO2(g)")).toBeLessThan(0.02);
  });

  it("场景：CO2通入NaOH溶液做尾气吸收，生成碳酸根离子，不逸出", () => {
    const engine = new SimulationEngine();
    const flask = engine.createVessel("flask2", 25, 0.2);
    const wash = engine.createVessel("wash2", 25, 0.2);
    engine.addReagent(wash, "NaOH", 0.05);
    engine.tick(wash, 1, 0); // 结算一次酸碱pH缓存，让OH-浓度在体系中体现出来
    flask.moles.set("CO2(g)", 0.01);

    const vessels = { flask, wash };
    const conn = createConnection("gas_tube", "flask", "mouth", "wash", "dip_inlet");
    const apparatusIds = { flask: "erlenmeyer_flask", wash: "gas_wash_bottle" };

    for (let i = 0; i < 10; i++) {
      transportSolverTick(vessels, apparatusIds, [conn], {}, 1, i);
    }

    expect(getMoles(wash, "CO3^2-")).toBeGreaterThan(0);
    expect(getMoles(wash, "CO2(g)")).toBeLessThan(1e-4); // 尾气被吸收，不应继续累积逸出
  });

  it("场景：分液漏斗开阀滴加转移到下方锥形瓶，总质量守恒", () => {
    const engine = new SimulationEngine();
    const funnel = engine.createVessel("funnel", 25, 0.1);
    const flask = engine.createVessel("flask3", 25, 0.2);
    engine.addReagent(funnel, "HCl", 0.08);

    const vessels = { funnel, flask };
    const before = totalMassOfVessels(engine, vessels);

    const conn = createConnection("liquid_drip", "funnel", "valve", "flask", "mouth");
    conn.valveOpenPercent = 80;
    conn.dripMode = "stream";

    for (let i = 0; i < 30; i++) {
      transportSolverTick(vessels, { funnel: "separatory_funnel", flask: "erlenmeyer_flask" }, [conn], {}, 1, i);
    }

    const after = totalMassOfVessels(engine, vessels);
    expect(after).toBeCloseTo(before, 3);
    expect(getMoles(flask, "Cl-")).toBeGreaterThan(0); // 盐酸已转移到锥形瓶中
    expect(getMoles(funnel, "Cl-")).toBeLessThan(0.08);
  });

  it("场景：上游降温+气体稀薄时，触发倒吸安全警报", () => {
    const engine = new SimulationEngine();
    const flask = engine.createVessel("flaskCold", 25, 0.2);
    const wash = engine.createVessel("washWet", 60, 0.2); // 洗气瓶里有相当体积的液体
    engine.addReagentWithThermalEffect(wash, "NaCl", 0.1);

    const vessels = { flaskCold: flask, washWet: wash };
    const conn = createConnection("gas_tube", "flaskCold", "mouth", "washWet", "dip_inlet");
    const apparatusIds = { flaskCold: "erlenmeyer_flask", washWet: "gas_wash_bottle" };
    const previousTemps = { flaskCold: flask.temperatureK + 5 }; // 模拟"刚刚降温"

    const result = transportSolverTick(vessels, apparatusIds, [conn], previousTemps, 1, 0);
    expect(result.incidents.some((i) => i.type === "bumping")).toBe(true);
  });
});

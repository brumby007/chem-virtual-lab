// tests/qa-audit/fullChemistryMatrix.test.ts
// QA 验收矩阵：10 大类、36 组核心实验场景。
// 说明：本文件只做"测试与取证"，不修改 src/ 业务代码。
// 每个用例会先打印一行 OBS:: 观测数据（供 QA_TEST_REPORT.md 引用），再做严格断言。
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../../src/engine/SimulationEngine";
import { getMoles, solidKey } from "../../src/engine/utils/vesselHelpers";
import type { Vessel } from "../../src/types/chemistry";
import { captureSnapshot, diffSnapshots, classifyVesselSystem } from "../../src/engine/reactionTracker";
import { computeVisualState } from "../../src/render/visualStateAdapter";
import { transportSolverTick } from "../../src/engine/solvers/transportSolver";
import { getIndicatorColor } from "../../src/engine/solvers/acidBaseSolver";
import { IONS } from "../../src/data/ions";
import { SUBSTANCES_V2 } from "../../src/data/substances/merged";
import { KSP_TABLE } from "../../src/data/equilibriumTables";
import { useLabStore } from "../../src/store/labStore";

const engine = new SimulationEngine();
let seq = 0;

function obs(tag: string, data: Record<string, unknown>) {
  console.log(`OBS::${tag}::${JSON.stringify(data)}`);
}

function makeVessel(waterMl = 100, tempC = 25, id?: string): Vessel {
  const v = engine.createVessel(id ?? `qa-${++seq}`, tempC, waterMl / 1000);
  if (waterMl > 0) v.moles.set("H2O", waterMl / 18.015);
  return v;
}

function run(v: Vessel, ticks = 3, dt = 1, t0 = 0) {
  const events: any[] = [];
  const incidents: any[] = [];
  for (let i = 0; i < ticks; i++) {
    const r = engine.tick(v, dt, t0 + i + 1);
    events.push(...r.events);
    incidents.push(...r.incidents);
  }
  return { events, incidents };
}

/** 按 UI 真实路径投料：带热效应投料 + 推进 1 tick */
function addAq(v: Vessel, id: string, moles: number, t = 0) {
  const before = captureSnapshot(v);
  engine.addReagentWithThermalEffect(v, id, moles);
  const r = engine.tick(v, 1, t);
  const tr = diffSnapshots(before, v, `加入${id}`, t);
  return { r, tr, before };
}

function addSolid(v: Vessel, id: string, moles: number, t = 0) {
  const before = captureSnapshot(v);
  engine.addSolidReagent(v, id, moles);
  const r = engine.tick(v, 1, t);
  const tr = diffSnapshots(before, v, `投入${id}(s)`, t);
  return { r, tr, before };
}

function tempC(v: Vessel) {
  return v.temperatureK - 273.15;
}

function molesSnapshot(v: Vessel) {
  const o: Record<string, number> = {};
  for (const [k, n] of v.moles.entries()) if (n > 1e-9) o[k] = Number(n.toPrecision(4));
  return o;
}

function sanity(v: Vessel, tag: string) {
  const bad: string[] = [];
  for (const [k, n] of v.moles.entries()) {
    if (!Number.isFinite(n) || n < 0) bad.push(`${k}=${n}`);
  }
  if (!Number.isFinite(v.temperatureK)) bad.push("temperatureK=NaN");
  if (!Number.isFinite(v.volumeL)) bad.push("volumeL=NaN");
  const pH = engine.readPH(v);
  if (!Number.isFinite(pH)) bad.push("pH=NaN");
  obs(`${tag}.sanity`, { bad, tempC: tempC(v), pH, volumeMl: v.volumeL * 1000, moles: molesSnapshot(v) });
  expect.soft(bad, `非法数值: ${bad.join(",")}`).toEqual([]);
  return pH;
}

function eqString(tr: ReturnType<typeof diffSnapshots>) {
  return tr.equations.full;
}

// ============================================================================
// 一、空容器与无水对照（3 组）
// ============================================================================
describe("一、空容器与无水对照", () => {
  it("1.1 新建容器默认严格为空（0 mL 水、25°C、常压）", () => {
    const id = useLabStore.getState().addVessel("QA空杯", "beaker");
    const v = useLabStore.getState().vessels[id];
    const pH = engine.readPH(v);
    obs("1.1", {
      moles: v.moles.size,
      volumeL: v.volumeL,
      tempC: tempC(v),
      pressureAtm: v.pressureAtm,
      pH,
      engineCreateVesselDefaultVolumeL: engine.createVessel("probe").volumeL,
    });
    expect.soft(v.moles.size).toBe(0);
    expect.soft(getMoles(v, "H2O")).toBe(0);
    expect.soft(v.volumeL).toBe(0);
    expect.soft(tempC(v)).toBeCloseTo(25, 5);
    expect.soft(v.pressureAtm).toBe(1);
    expect.soft(Number.isFinite(pH)).toBe(true);
    expect.soft(pH).toBeCloseTo(7, 1);

    // 附加对照：一键加 100mL 水后液量正确
    useLabStore.getState().addDistilledWater(id, 100);
    const v2 = useLabStore.getState().vessels[id];
    obs("1.1b", { volumeL: v2.volumeL, H2O: getMoles(v2, "H2O"), pH: engine.readPH(v2) });
    expect.soft(v2.volumeL).toBeCloseTo(0.1, 5);
    expect.soft(getMoles(v2, "H2O")).toBeCloseTo(100 / 18.015, 3);
  });

  it("1.2 金属钠投入空烧杯 / 液体石蜡中：零反应、无氢气、无温升", () => {
    // 空烧杯
    const dry = engine.createVessel(`na-dry-${++seq}`, 25, 0);
    const beforeDry = captureSnapshot(dry);
    engine.addSolidReagent(dry, "Na", 0.01);
    const t0 = dry.temperatureK;
    const r1 = run(dry, 5);
    const trDry = diffSnapshots(beforeDry, dry, "投入Na(空杯)", 5);
    obs("1.2a", {
      NaSolid: getMoles(dry, solidKey("Na")),
      NaIon: getMoles(dry, "Na+"),
      H2g: getMoles(dry, "H2(g)"),
      dT: dry.temperatureK - t0,
      moles: molesSnapshot(dry),
      equation: eqString(trDry),
      solverEvents: r1.events.filter((e) => e.solver === "redoxElectroSolver").length,
    });
    expect.soft(getMoles(dry, solidKey("Na"))).toBeCloseTo(0.01, 6);
    expect.soft(getMoles(dry, "Na+")).toBe(0);
    expect.soft(getMoles(dry, "H2(g)")).toBe(0);
    expect.soft(dry.temperatureK - t0).toBeLessThan(0.05);
    // reactionTracker 不应把 pH 缓存 H+/OH- 误记为化学反应产物
    expect.soft(trDry.produced.length + trDry.consumed.length, "空烧杯投钠被误报为发生反应").toBe(0);

    // 液体石蜡
    const paraffin = engine.createVessel(`na-paraffin-${++seq}`, 25, 0.1);
    engine.addReagentWithThermalEffect(paraffin, "LiquidParaffin", 0.3);
    const beforeP = captureSnapshot(paraffin);
    engine.addSolidReagent(paraffin, "Na", 0.01);
    const t0p = paraffin.temperatureK;
    run(paraffin, 5);
    const trP = diffSnapshots(beforeP, paraffin, "投入Na(石蜡)", 5);
    obs("1.2b", {
      NaSolid: getMoles(paraffin, solidKey("Na")),
      NaIon: getMoles(paraffin, "Na+"),
      H2g: getMoles(paraffin, "H2(g)"),
      dT: paraffin.temperatureK - t0p,
      moles: molesSnapshot(paraffin),
      equation: eqString(trP),
    });
    expect.soft(getMoles(paraffin, solidKey("Na"))).toBeCloseTo(0.01, 6);
    expect.soft(getMoles(paraffin, "Na+")).toBe(0);
    expect.soft(getMoles(paraffin, "H2(g)")).toBe(0);
    expect.soft(paraffin.temperatureK - t0p).toBeLessThan(0.05);
    expect.soft(trP.produced.length + trP.consumed.length, "石蜡中投钠被误报为发生反应").toBe(0);
  });

  it("1.3 白色无水 CuSO4 放入空杯保持白色 → 加水后变蓝 Cu2+ 溶液", () => {
    const dry = engine.createVessel(`cuso4-dry-${++seq}`, 25, 0);
    engine.addSolidReagent(dry, "CuSO4", 0.01);
    run(dry, 2);
    const vsDry = computeVisualState(dry);
    obs("1.3a", {
      CuSO4solid: getMoles(dry, solidKey("CuSO4")),
      Cu2: getMoles(dry, "Cu2+"),
      colorSolid: SUBSTANCES_V2["CuSO4"].colorSolid,
      visualPrecip: vsDry.precipitateLayers.map((p) => ({ id: p.id, color: p.colorRGBA })),
    });
    expect.soft(getMoles(dry, solidKey("CuSO4"))).toBeCloseTo(0.01, 6);
    expect.soft(getMoles(dry, "Cu2+")).toBe(0);
    const cs = SUBSTANCES_V2["CuSO4"].colorSolid!;
    expect.soft(cs.r, "无水CuSO4固相应为白色(高R/G/B)").toBeGreaterThan(200);
    expect.soft(cs.b, "无水CuSO4固相应为白色，不应是蓝色").toBeLessThan(200);
    if (vsDry.precipitateLayers[0]) {
      const m = vsDry.precipitateLayers[0].colorRGBA.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)!;
      expect.soft(Number(m[3]), "画布固相渲染蓝色过高（应为白色）").toBeLessThan(200);
    }

    const wet = makeVessel(100);
    engine.addSolidReagent(wet, "CuSO4", 0.01);
    run(wet, 2);
    const vsWet = computeVisualState(wet);
    obs("1.3b", {
      CuSO4solid: getMoles(wet, solidKey("CuSO4")),
      Cu2: getMoles(wet, "Cu2+"),
      SO4: getMoles(wet, "SO4^2-"),
      pH: engine.readPH(wet),
      visualLiquid: vsWet.liquidPhases,
      visualPrecip: vsWet.precipitateLayers.map((p) => ({ id: p.id, mass: p.massG })),
    });
    expect.soft(getMoles(wet, solidKey("CuSO4"))).toBeLessThan(1e-6);
    expect.soft(getMoles(wet, "Cu2+")).toBeCloseTo(0.01, 3);
    expect.soft(getMoles(wet, "SO4^2-")).toBeCloseTo(0.01, 3);
    // 溶液应呈现 Cu2+ 的天蓝色（r≈110,g≈185,b≈230），而不是无色/默认浅色
    const lm = vsWet.liquidPhases[0].colorRGBA.match(/rgba?\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)/)!;
    obs("1.3b.color", { liquidColor: vsWet.liquidPhases[0].colorRGBA, Cu2Color: IONS["Cu2+"].colorAq });
    expect.soft(Number(lm[1]), "溶液颜色未混入 Cu2+ 蓝色（R 应≈110）").toBeLessThan(150);
    // Cu2+ 水解导致微量 Cu(OH)2 析出（≈4e-9 mol），属于假沉淀
    expect.soft(vsWet.precipitateLayers.length, "CuSO4 溶液不应凭空出现 Cu(OH)2 沉淀").toBe(0);
    sanity(wet, "1.3b");
  });
});

// ============================================================================
// 二、遇水剧烈反应体系（4 组）
// ============================================================================
describe("二、遇水剧烈反应体系", () => {
  it("2.1 Na + H2O → NaOH + H2↑，pH>12，明显放热", () => {
    const v = makeVessel(100);
    const t0 = v.temperatureK;
    const { tr } = addSolid(v, "Na", 0.01, 0);
    run(v, 4, 1, 1);
    const pH = sanity(v, "2.1");
    obs("2.1", {
      H2g: getMoles(v, "H2(g)"),
      NaSolid: getMoles(v, solidKey("Na")),
      NaIon: getMoles(v, "Na+"),
      dT: v.temperatureK - t0,
      pH,
      equation: eqString(tr),
      tags: tr.phenomenaTags,
      netCharge: engine.netChargeMol(v),
    });
    expect.soft(getMoles(v, solidKey("Na"))).toBeLessThan(1e-5);
    expect.soft(getMoles(v, "Na+")).toBeCloseTo(0.01, 3);
    expect.soft(getMoles(v, "H2(g)")).toBeCloseTo(0.005, 3);
    expect.soft(pH).toBeGreaterThan(12);
    expect.soft(v.temperatureK - t0).toBeGreaterThan(2);
    expect.soft(tr.produced.length).toBeGreaterThan(0);
    expect.soft(Math.abs(engine.netChargeMol(v))).toBeLessThan(5e-3);
  });

  it("2.2 K + H2O 比钠更剧烈，触发高温/安全警告", () => {
    const k = makeVessel(100);
    const t0k = k.temperatureK;
    const kRes = addSolid(k, "K", 0.01, 0);
    const kRun = run(k, 4, 1, 1);
    const kpH = sanity(k, "2.2");
    const kInc = [...kRes.r.incidents, ...kRun.incidents];
    obs("2.2", {
      dT: k.temperatureK - t0k,
      pH: kpH,
      H2g: getMoles(k, "H2(g)"),
      Ksolid: getMoles(k, solidKey("K")),
      incidents: kInc.map((i) => ({ type: i.type, severity: i.severity, desc: i.description.slice(0, 40) })),
      equation: eqString(kRes.tr),
    });
    expect.soft(getMoles(k, solidKey("K"))).toBeLessThan(1e-5);
    expect.soft(getMoles(k, "H2(g)")).toBeCloseTo(0.005, 3);
    expect.soft(kpH).toBeGreaterThan(12);
    const na = makeVessel(100);
    const t0n = na.temperatureK;
    addSolid(na, "Na", 0.01, 0);
    run(na, 4, 1, 1);
    obs("2.2.compare", { dTNa: na.temperatureK - t0n, dTK: k.temperatureK - t0k });
    expect.soft(k.temperatureK - t0k).toBeGreaterThanOrEqual(na.temperatureK - t0n);
    expect.soft(kInc.length, "K 与水反应未触发任何安全事件").toBeGreaterThan(0);
  });

  it("2.3 CaO + H2O 剧烈放热生成 Ca(OH)2，溶液呈碱性", () => {
    const v = makeVessel(100);
    const t0 = v.temperatureK;
    const { tr } = addSolid(v, "CaO", 0.02, 0);
    run(v, 2, 1, 1);
    const pH = sanity(v, "2.3");
    obs("2.3", {
      Ca2: getMoles(v, "Ca2+"),
      CaOsolid: getMoles(v, solidKey("CaO")),
      pH,
      dT: v.temperatureK - t0,
      equation: eqString(tr),
    });
    expect.soft(getMoles(v, solidKey("CaO"))).toBeLessThan(1e-5);
    expect.soft(getMoles(v, "Ca2+")).toBeCloseTo(0.02, 3);
    expect.soft(pH).toBeGreaterThan(12);
    expect.soft(v.temperatureK - t0).toBeGreaterThan(2);
  });

  it("2.4 Na2O2 + H2O 放热、释放 O2↑、生成 NaOH", () => {
    const v = makeVessel(100);
    const t0 = v.temperatureK;
    const { tr } = addSolid(v, "Na2O2", 0.02, 0);
    run(v, 2, 1, 1);
    const pH = sanity(v, "2.4");
    obs("2.4", {
      NaIon: getMoles(v, "Na+"),
      O2g: getMoles(v, "O2(g)"),
      pH,
      dT: v.temperatureK - t0,
      equation: eqString(tr),
    });
    expect.soft(getMoles(v, solidKey("Na2O2"))).toBeLessThan(1e-5);
    expect.soft(getMoles(v, "Na+")).toBeCloseTo(0.04, 3);
    expect.soft(getMoles(v, "O2(g)")).toBeCloseTo(0.01, 3);
    expect.soft(pH).toBeGreaterThan(12);
    expect.soft(v.temperatureK - t0).toBeGreaterThan(2);
  });
});

// ============================================================================
// 三、物理相变与溶解结晶（4 组）
// ============================================================================
describe("三、物理相变与溶解结晶", () => {
  it("3.1 蒸馏水加热至 100°C → 沸腾状态与水蒸气蒸发", () => {
    const v = makeVessel(100);
    v.heatInputRateW = 1000;
    const water0 = getMoles(v, "H2O");
    let reached = false;
    for (let i = 0; i < 45; i++) {
      engine.tick(v, 1, i);
      if (tempC(v) >= 100) { reached = true; break; }
    }
    const vs = computeVisualState(v);
    const cls = classifyVesselSystem(v);
    obs("3.1a", {
      reached100: reached,
      tempC: tempC(v),
      classification: cls.name,
      boilingIntensity: vs.boilingIntensity,
      H2Og: getMoles(v, "H2O(g)"),
      waterRemaining: getMoles(v, "H2O"),
    });
    expect.soft(reached).toBe(true);
    expect.soft(cls.name).toContain("沸腾");
    expect.soft(vs.boilingIntensity).toBeGreaterThan(0.5);

    // 继续加热 20 tick：真实沸水应稳定在 ~100°C 并持续蒸发
    for (let i = 0; i < 20; i++) engine.tick(v, 1, 100 + i);
    obs("3.1b", {
      tempC: tempC(v),
      H2Og: getMoles(v, "H2O(g)"),
      waterRemaining: getMoles(v, "H2O"),
      waterLoss: water0 - getMoles(v, "H2O"),
      volumeMl: v.volumeL * 1000,
    });
    expect.soft(tempC(v), "持续加热时水温不应超过沸点太多").toBeLessThan(105);
    expect.soft(getMoles(v, "H2O(g)"), "沸腾应产生水蒸气").toBeGreaterThan(0.001);
    expect.soft(water0 - getMoles(v, "H2O"), "沸腾应消耗液态水").toBeGreaterThan(0.001);
  });

  it("3.2 NH4NO3 溶于水 → 显著吸热降温", () => {
    const v = makeVessel(100);
    const t0 = v.temperatureK;
    const { tr } = addAq(v, "NH4NO3", 0.1, 0);
    run(v, 2, 1, 1);
    const pH = sanity(v, "3.2");
    obs("3.2", {
      dT: v.temperatureK - t0,
      pH,
      NH4: getMoles(v, "NH4+"),
      NO3: getMoles(v, "NO3-"),
      equation: eqString(tr),
      netCharge: engine.netChargeMol(v),
    });
    expect.soft(v.temperatureK - t0).toBeLessThan(-2);
    expect.soft(pH, "NH4NO3 溶液 pH 应弱酸性(约4.5~6.5)，不应为0").toBeGreaterThan(3);
    expect.soft(pH).toBeLessThan(7);
  });

  it("3.3 高温饱和 KNO3 / 明矾溶液降温 → 析出对应晶体", () => {
    const v = makeVessel(100, 100);
    engine.addSolidReagent(v, "KNO3", 0.5);
    run(v, 3, 1, 0);
    obs("3.3a.hot", {
      tempC: tempC(v),
      KNO3solid: getMoles(v, solidKey("KNO3")),
      K: getMoles(v, "K+"),
      NO3: getMoles(v, "NO3-"),
      mass: engine.totalMassG(v),
    });
    expect.soft(getMoles(v, solidKey("KNO3"))).toBeLessThan(1e-6); // 100°C 应全溶

    v.temperatureK = 293.15; // 降温至 20°C（20°C 溶解度 31.6g/100g，0.5mol=50.5g 必析出）
    const beforeMass = engine.totalMassG(v);
    for (let i = 0; i < 6; i++) engine.tick(v, 1, 10 + i);
    obs("3.3a.cool", {
      tempC: tempC(v),
      KNO3solid: getMoles(v, solidKey("KNO3")),
      K: getMoles(v, "K+"),
      massBefore: beforeMass,
      massAfter: engine.totalMassG(v),
      classification: classifyVesselSystem(v).name,
    });
    expect.soft(getMoles(v, solidKey("KNO3")), "KNO3 降温应析出晶体").toBeGreaterThan(0.05);
    expect.soft(Math.abs(engine.totalMassG(v) - beforeMass) / beforeMass).toBeLessThan(0.01);

    // 明矾对照：有溶解度/可溶性，才能通过降温析晶
    const alum = makeVessel(100, 80);
    engine.addSolidReagent(alum, "KAl(SO4)2_12H2O", 0.1);
    run(alum, 3, 1, 0);
    obs("3.3b.alum", {
      solid: getMoles(alum, solidKey("KAl(SO4)2_12H2O")),
      Al3: getMoles(alum, "Al3+"),
      K: getMoles(alum, "K+"),
      hasSolubilityCurve: !!SUBSTANCES_V2["KAl(SO4)2_12H2O"].solubilityCurve,
    });
    expect.soft(getMoles(alum, solidKey("KAl(SO4)2_12H2O")), "明矾在热水中应能溶解").toBeLessThan(0.1);
  });

  it("3.4 干冰投入温水 → 剧烈释放 CO2 与降温", () => {
    const v = makeVessel(100, 80);
    const t0 = v.temperatureK;
    const { tr } = addSolid(v, "DryIce", 0.1, 0);
    run(v, 3, 1, 1);
    obs("3.4", {
      dT: v.temperatureK - t0,
      CO2g: getMoles(v, "CO2(g)"),
      DryIceSolid: getMoles(v, solidKey("DryIce")),
      equation: eqString(tr),
      tempC: tempC(v),
    });
    expect.soft(getMoles(v, "CO2(g)")).toBeGreaterThan(0.05);
    expect.soft(getMoles(v, solidKey("DryIce"))).toBeLessThan(0.02);
    expect.soft(v.temperatureK - t0).toBeLessThan(-2);
  });
});

// ============================================================================
// 四、酸碱中和、缓冲与指示剂（4 组）
// ============================================================================
describe("四、酸碱中和、缓冲与指示剂", () => {
  it("4.1 强酸滴定强碱 HCl + NaOH：等当点 pH 突跃与温升", () => {
    const v = makeVessel(50);
    addAq(v, "HCl", 0.005, 0);
    run(v, 1, 1, 1);
    const pHs: number[] = [engine.readPH(v)];
    const t0 = v.temperatureK;
    for (let i = 0; i < 10; i++) {
      addAq(v, "NaOH", 0.0005, 2 + i);
      pHs.push(engine.readPH(v));
    }
    obs("4.1", { pHs: pHs.map((p) => Number(p.toFixed(2))), dT: v.temperatureK - t0, moles: molesSnapshot(v) });
    expect.soft(pHs[0]).toBeLessThan(2);
    // 第 10 步恰好加入 0.005mol NaOH，等当点 pH 应≈7
    expect.soft(pHs[10]).toBeGreaterThan(6.5);
    expect.soft(pHs[10]).toBeLessThan(7.5);
    const jump = Math.max(...pHs.slice(5)) - Math.min(...pHs.slice(0, 6));
    expect.soft(jump, "等当点附近应有明显 pH 突跃").toBeGreaterThan(3);
    expect.soft(v.temperatureK - t0, "中和反应应放热升温").toBeGreaterThan(0.3);
    expect.soft(Math.abs(engine.netChargeMol(v))).toBeLessThan(5e-3);
  });

  it("4.2 多元酸分级解离 H3PO4 逐滴加 NaOH", () => {
    const v = makeVessel(100);
    addAq(v, "H3PO4", 0.01, 0);
    run(v, 1, 1, 1);
    const pHs: number[] = [engine.readPH(v)];
    for (let i = 0; i < 30; i++) {
      addAq(v, "NaOH", 0.001, 2 + i);
      pHs.push(engine.readPH(v));
    }
    obs("4.2", {
      pH0: Number(pHs[0].toFixed(2)),
      pHafter10: Number(pHs[10].toFixed(2)),
      pHafter20: Number(pHs[20].toFixed(2)),
      pHafter30: Number(pHs[30].toFixed(2)),
      curve: pHs.map((p) => Number(p.toFixed(1))),
    });
    expect.soft(pHs[0]).toBeLessThan(2.5);
    expect.soft(pHs[10], "第一等当点附近 pH 应在 4~6").toBeGreaterThan(3.5);
    expect.soft(pHs[10]).toBeLessThan(6.2);
    expect.soft(pHs[20], "第二等当点附近 pH 应在 9~11").toBeGreaterThan(8.5);
    expect.soft(pHs[20]).toBeLessThan(11.5);
    expect.soft(pHs[30], "第三等当点后应强碱性").toBeGreaterThan(11.5);
  });

  it("4.3 盐类水解：Na2CO3 显碱性、NH4Cl 显酸性", () => {
    const a = makeVessel(100);
    addAq(a, "Na2CO3", 0.01, 0);
    run(a, 2, 1, 1);
    const pHa = sanity(a, "4.3a");
    const b = makeVessel(100);
    addAq(b, "NH4Cl", 0.01, 0);
    run(b, 2, 1, 1);
    const pHb = sanity(b, "4.3b");
    obs("4.3", {
      Na2CO3_pH: pHa,
      NH4Cl_pH: pHb,
      Na2CO3_moles: molesSnapshot(a),
      NH4Cl_moles: molesSnapshot(b),
    });
    expect.soft(pHa, "0.1M Na2CO3 应显碱性(pH≈11.6)").toBeGreaterThan(10);
    expect.soft(pHb, "0.1M NH4Cl 应显弱酸性(pH≈5.1~5.6)").toBeLessThan(6.5);
    expect.soft(pHb, "0.1M NH4Cl 不应强酸性(pH≈1)").toBeGreaterThan(3);
  });

  it("4.4 酚酞/甲基橙/紫甘蓝花青素在酸/中/碱下返回正确 RGB 变色", () => {
    const ppAcid = getIndicatorColor("phenolphthalein", 2);
    const ppNeu = getIndicatorColor("phenolphthalein", 7);
    const ppBase = getIndicatorColor("phenolphthalein", 13);
    const moAcid = getIndicatorColor("methyl_orange", 2);
    const moNeu = getIndicatorColor("methyl_orange", 7);
    const moBase = getIndicatorColor("methyl_orange", 13);
    const anthAcid = getIndicatorColor("Anthocyanin", 2);
    const anthNeu = getIndicatorColor("Anthocyanin", 7);
    const anthBase = getIndicatorColor("Anthocyanin", 13);
    obs("4.4", { ppAcid, ppNeu, ppBase, moAcid, moNeu, moBase, anthAcid, anthNeu, anthBase });

    // 酚酞：酸/中性无色透明；碱性粉红
    expect.soft(ppAcid.a).toBeLessThan(0.05);
    expect.soft(ppNeu.a).toBeLessThan(0.05);
    expect.soft(ppBase.a).toBeGreaterThan(0.5);
    expect.soft(ppBase.r).toBeGreaterThan(180);
    expect.soft(ppBase.b).toBeGreaterThan(100);

    // 甲基橙：酸性红；中性/碱性黄
    expect.soft(moAcid.r).toBeGreaterThan(180);
    expect.soft(moAcid.g).toBeLessThan(90);
    expect.soft(moNeu.g).toBeGreaterThan(150);
    expect.soft(moNeu.b).toBeLessThan(90);

    // 紫甘蓝花青素：酸红 / 中紫 / 碱蓝绿（须存在该指示剂定义）
    expect.soft(anthAcid.a, "花青素缺少指示剂定义（返回透明）").toBeGreaterThan(0.2);
    expect.soft(anthAcid.r, "花青素酸性应偏红").toBeGreaterThan(anthAcid.b);
    expect.soft(anthNeu.a).toBeGreaterThan(0.2);
    expect.soft(anthBase.a).toBeGreaterThan(0.2);
    expect.soft(anthBase.b + anthBase.g, "花青素碱性应偏蓝绿").toBeGreaterThan(anthBase.r);

    // 实际投料：酚酞加入碱性溶液后，容器液相颜色应变化
    const v = makeVessel(100);
    addAq(v, "NaOH", 0.01, 0);
    addAq(v, "Phenolphthalein", 0.001, 1);
    const liquid = computeVisualState(v).liquidPhases[0].colorRGBA;
    obs("4.4.vessel", { pH: engine.readPH(v), liquid });
    const m = liquid.match(/rgba?\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)/)!;
    expect
      .soft(Number(m[1]) > Number(m[2]) + 40 || Number(m[4]) < 0.1, "碱性+酚酞的容器应显粉红/透明变化")
      .toBe(true);
    // 更明确：显粉红时 R 明显大于 G
    expect.soft(Number(m[1]) - Number(m[2]), "碱性酚酞应显粉红（R 显著大于 G）").toBeGreaterThan(30);
  });
});

// ============================================================================
// 五、沉淀生成与两性/配位再溶解（5 组）
// ============================================================================
describe("五、沉淀生成与两性/配位再溶解", () => {
  it("5.1 CuSO4 + 少量 NaOH → Cu(OH)2↓；过量氨水 → 溶解为 [Cu(NH3)4]2+", () => {
    const v = makeVessel(100);
    addAq(v, "CuSO4", 0.01, 0);
    const step1 = addAq(v, "NaOH", 0.01, 1);
    run(v, 2, 1, 2);
    obs("5.1a", {
      CuOH2solid: getMoles(v, solidKey("Cu(OH)2")),
      Cu2: getMoles(v, "Cu2+"),
      pH: engine.readPH(v),
      equation: eqString(step1.tr),
      solidColor: computeVisualState(v).precipitateLayers.map((p) => `${p.id}:${p.colorRGBA}`),
    });
    expect.soft(getMoles(v, solidKey("Cu(OH)2"))).toBeGreaterThan(0.004);
    expect.soft(getMoles(v, "Cu2+")).toBeLessThan(0.006);

    const classBefore = classifyVesselSystem(v).name;
    const step2 = addAq(v, "NH3", 0.2, 5);
    run(v, 4, 1, 6);
    obs("5.1b", {
      classBefore,
      CuOH2solid: getMoles(v, solidKey("Cu(OH)2")),
      complex: getMoles(v, "[Cu(NH3)4]2+"),
      Cu2: getMoles(v, "Cu2+"),
      pH: engine.readPH(v),
      equation: eqString(step2.tr),
      liquidColor: computeVisualState(v).liquidPhases[0].colorRGBA,
      complexColor: IONS["[Cu(NH3)4]2+"].colorAq,
    });
    expect.soft(getMoles(v, solidKey("Cu(OH)2"))).toBeLessThan(1e-4);
    expect.soft(getMoles(v, "[Cu(NH3)4]2+")).toBeGreaterThan(0.009);
    expect.soft(getMoles(v, "Cu2+")).toBeLessThan(1e-4);
    expect.soft(classBefore).toContain("悬浊");
    expect.soft(classifyVesselSystem(v).name).not.toContain("悬浊");
  });

  it("5.2 AlCl3 + 少量 NaOH → Al(OH)3↓；过量 NaOH → 沉淀完全溶解", () => {
    const v = makeVessel(100);
    addAq(v, "AlCl3", 0.01, 0);
    const s1 = addAq(v, "NaOH", 0.03, 1);
    run(v, 2, 1, 2);
    obs("5.2a", {
      AlOH3solid: getMoles(v, solidKey("Al(OH)3")),
      Al3: getMoles(v, "Al3+"),
      AlO2: getMoles(v, "AlO2-"),
      pH: engine.readPH(v),
      equation: eqString(s1.tr),
    });
    expect.soft(getMoles(v, solidKey("Al(OH)3"))).toBeGreaterThan(0.008);

    addAq(v, "NaOH", 0.1, 5);
    run(v, 4, 1, 6);
    obs("5.2b", {
      AlOH3solid: getMoles(v, solidKey("Al(OH)3")),
      AlO2: getMoles(v, "AlO2-"),
      Al3: getMoles(v, "Al3+"),
      pH: engine.readPH(v),
    });
    expect.soft(getMoles(v, solidKey("Al(OH)3"))).toBeLessThan(1e-4);
    expect.soft(getMoles(v, "AlO2-")).toBeGreaterThan(0.009);
    expect.soft(engine.readPH(v)).toBeGreaterThan(12);
    sanity(v, "5.2");
  });

  it("5.3 Pb(NO3)2 + KI → 黄色 PbI2↓（黄金雨）", () => {
    const v = makeVessel(100);
    addAq(v, "Pb(NO3)2", 0.005, 0);
    const s = addAq(v, "KI", 0.01, 1);
    run(v, 3, 1, 2);
    const vs = computeVisualState(v);
    obs("5.3", {
      PbI2solid: getMoles(v, solidKey("PbI2")),
      Pb2: getMoles(v, "Pb2+"),
      I: getMoles(v, "I-"),
      pH: engine.readPH(v),
      equation: eqString(s.tr),
      precipLayers: vs.precipitateLayers.map((p) => `${p.id}:${p.colorRGBA}`),
      classification: classifyVesselSystem(v).name,
      kspHasPbI2: Object.keys(KSP_TABLE).includes("PbI2"),
    });
    expect.soft(getMoles(v, solidKey("PbI2")), "PbI2 黄色沉淀未生成（Ksp 表缺失/未溶解）").toBeGreaterThan(0.004);
    expect.soft(vs.precipitateLayers.some((p) => p.id === "PbI2")).toBe(true);
  });

  it("5.4 AgNO3 + NaCl → 白色 AgCl↓；加氨水溶解", () => {
    const v = makeVessel(100);
    addAq(v, "AgNO3", 0.005, 0);
    const s = addAq(v, "NaCl", 0.005, 1);
    run(v, 2, 1, 2);
    obs("5.4a", {
      AgClsolid: getMoles(v, solidKey("AgCl")),
      Ag: getMoles(v, "Ag+"),
      Cl: getMoles(v, "Cl-"),
      pH: engine.readPH(v),
      equation: eqString(s.tr),
      precipLayers: computeVisualState(v).precipitateLayers.map((p) => `${p.id}:${p.colorRGBA}`),
    });
    expect.soft(getMoles(v, solidKey("AgCl"))).toBeGreaterThan(0.004);

    addAq(v, "NH3", 0.05, 5);
    run(v, 4, 1, 6);
    obs("5.4b", {
      AgClsolid: getMoles(v, solidKey("AgCl")),
      complex: getMoles(v, "[Ag(NH3)2]+"),
      Ag: getMoles(v, "Ag+"),
      pH: engine.readPH(v),
    });
    expect.soft(getMoles(v, solidKey("AgCl"))).toBeLessThan(1e-4);
    expect.soft(getMoles(v, "[Ag(NH3)2]+")).toBeGreaterThan(0.004);
    sanity(v, "5.4");
  });

  it("5.5 FeCl3 + KSCN → 血红色 Fe(SCN)2+ 配合物显色", () => {
    const v = makeVessel(100);
    addAq(v, "FeCl3", 0.002, 0);
    const s = addAq(v, "KSCN", 0.006, 1);
    run(v, 2, 1, 2);
    const vs = computeVisualState(v);
    obs("5.5", {
      complex: getMoles(v, "Fe(SCN)2+"),
      Fe3: getMoles(v, "Fe3+"),
      SCN: getMoles(v, "SCN-"),
      pH: engine.readPH(v),
      equation: eqString(s.tr),
      ionColor: IONS["Fe(SCN)2+"].colorAq,
      liquidColor: vs.liquidPhases[0].colorRGBA,
    });
    expect.soft(getMoles(v, "Fe(SCN)2+")).toBeGreaterThan(0.0015);
    expect.soft(getMoles(v, "Fe3+")).toBeLessThan(1e-4);
    // 离子库已登记血红色；画布/液相混色应呈现血红色
    expect.soft(IONS["Fe(SCN)2+"].colorAq.r).toBeGreaterThan(120);
    const m = vs.liquidPhases[0].colorRGBA.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)!;
    expect.soft(Number(m[1]), "溶液未渲染血红色（R 应≈165）").toBeGreaterThan(120);
    expect.soft(Number(m[2]), "溶液未渲染血红色（G 应≈20）").toBeLessThan(90);
  });
});

// ============================================================================
// 六、氧化还原与金属活动性置换（4 组）
// ============================================================================
describe("六、氧化还原与金属活动性置换", () => {
  it("6.1 Zn + 稀 H2SO4 → H2↑ 且锌消耗", () => {
    const v = makeVessel(100);
    addAq(v, "H2SO4", 0.01, 0);
    const t0 = v.temperatureK;
    const s = addSolid(v, "Zn", 0.01, 1);
    run(v, 4, 1, 2);
    const pH = sanity(v, "6.1");
    obs("6.1", {
      H2g: getMoles(v, "H2(g)"),
      ZnSolid: getMoles(v, solidKey("Zn")),
      Zn2: getMoles(v, "Zn2+"),
      pH,
      dT: v.temperatureK - t0,
      equation: eqString(s.tr),
    });
    expect.soft(getMoles(v, solidKey("Zn"))).toBeLessThan(1e-5);
    expect.soft(getMoles(v, "Zn2+")).toBeCloseTo(0.01, 3);
    expect.soft(getMoles(v, "H2(g)")).toBeCloseTo(0.01, 2);
    expect.soft(v.temperatureK - t0, "Zn + 稀硫酸应放热，温度应为上升").toBeGreaterThan(0);
  });

  it("6.2 Fe + CuSO4 → 析出红色 Cu，溶液转浅绿 Fe2+", () => {
    const v = makeVessel(100);
    addAq(v, "CuSO4", 0.01, 0);
    const t0 = v.temperatureK;
    const s = addSolid(v, "Fe", 0.01, 1);
    run(v, 4, 1, 2);
    const vs = computeVisualState(v);
    obs("6.2", {
      CuSolid: getMoles(v, solidKey("Cu")),
      Fe2: getMoles(v, "Fe2+"),
      Cu2: getMoles(v, "Cu2+"),
      FeSolid: getMoles(v, solidKey("Fe")),
      pH: engine.readPH(v),
      dT: v.temperatureK - t0,
      equation: eqString(s.tr),
      ions: { Fe2Color: IONS["Fe2+"].colorAq, CuColor: SUBSTANCES_V2["Cu"].colorSolid },
      liquidColor: vs.liquidPhases[0].colorRGBA,
    });
    expect.soft(getMoles(v, solidKey("Cu"))).toBeGreaterThan(0.009);
    expect.soft(getMoles(v, "Fe2+")).toBeCloseTo(0.01, 3);
    expect.soft(getMoles(v, "Cu2+")).toBeLessThan(1e-4);
    expect.soft(v.temperatureK - t0).toBeGreaterThan(0);
    expect.soft(SUBSTANCES_V2["Cu"].colorSolid.r).toBeGreaterThan(150);
    // 溶液应带 Fe2+ 浅绿色
    const m = vs.liquidPhases[0].colorRGBA.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)!;
    obs("6.2.color", { liquid: vs.liquidPhases[0].colorRGBA });
    expect.soft(Number(m[1]) - Number(m[3]), "溶液未呈现 Fe2+ 浅绿色").toBeLessThan(20);
  });

  it("6.3 酸性 KMnO4 + FeSO4 → 紫红色褪去", () => {
    const v = makeVessel(100);
    addAq(v, "H2SO4", 0.01, 0);
    addAq(v, "KMnO4", 0.002, 1);
    const s = addAq(v, "FeSO4", 0.01, 2);
    run(v, 4, 1, 3);
    const vs = computeVisualState(v);
    obs("6.3", {
      MnO4: getMoles(v, "MnO4-"),
      Mn2: getMoles(v, "Mn2+"),
      Fe2: getMoles(v, "Fe2+"),
      Fe3: getMoles(v, "Fe3+"),
      pH: engine.readPH(v),
      equation: eqString(s.tr),
      MnO4Color: IONS["MnO4-"].colorAq,
      liquidColor: vs.liquidPhases[0].colorRGBA,
    });
    expect.soft(getMoles(v, "MnO4-")).toBeLessThan(1e-4);
    expect.soft(getMoles(v, "Mn2+")).toBeCloseTo(0.002, 3);
    expect.soft(getMoles(v, "Fe3+")).toBeGreaterThan(0.009);
    expect.soft(getMoles(v, "Fe2+")).toBeLessThan(1e-3);
  });

  it("6.4 Cl2/氯水与 KI 或 NaBr 置换出 I2 / Br2", () => {
    const v = makeVessel(100);
    addAq(v, "Cl2", 0.005, 0);
    addAq(v, "KI", 0.01, 1);
    run(v, 4, 1, 2);
    obs("6.4a", {
      I2solid: getMoles(v, solidKey("I2")),
      I2: getMoles(v, "I2"),
      I: getMoles(v, "I-"),
      Cl: getMoles(v, "Cl-"),
      Cl2: getMoles(v, "Cl2") + getMoles(v, "Cl2(g)"),
      equation: eqString(diffSnapshots(captureSnapshot(v), v, "probe", 0)),
    });
    expect.soft(getMoles(v, solidKey("I2")) + getMoles(v, "I2"), "Cl2 应置换出 I2").toBeGreaterThan(0.002);
    expect.soft(getMoles(v, "Cl-")).toBeGreaterThan(0.002);

    const v2 = makeVessel(100);
    addAq(v2, "Cl2", 0.005, 0);
    addAq(v2, "NaBr", 0.01, 1);
    run(v2, 4, 1, 2);
    obs("6.4b", {
      Br2: getMoles(v2, "Br2"),
      Br: getMoles(v2, "Br-"),
      Cl: getMoles(v2, "Cl-"),
    });
    expect.soft(getMoles(v2, "Br2"), "Cl2 应置换出 Br2").toBeGreaterThan(0.002);
  });
});

// ============================================================================
// 七、有机官能团与生物化学反应（4 组）
// ============================================================================
describe("七、有机官能团与生物化学反应", () => {
  it("7.1 乙醇 + 乙酸（浓硫酸催化加热）→ 酯化生成乙酸乙酯", () => {
    const v = makeVessel(100);
    addAq(v, "CH3COOH", 0.1, 0);
    addAq(v, "C2H5OH", 0.1, 1);
    addAq(v, "H2SO4", 0.01, 2);
    v.heatInputRateW = 500;
    const s = addAq(v, "CH3COOH", 0.001, 3);
    run(v, 4, 1, 4);
    obs("7.1", {
      ester: getMoles(v, "CH3COOC2H5"),
      acid: getMoles(v, "CH3COOH"),
      alcohol: getMoles(v, "C2H5OH"),
      pH: engine.readPH(v),
      tempC: tempC(v),
      equation: eqString(s.tr),
    });
    expect.soft(getMoles(v, "CH3COOC2H5")).toBeGreaterThan(0.05);
    expect.soft(getMoles(v, "CH3COOH")).toBeLessThan(0.05);
    expect.soft(getMoles(v, "C2H5OH")).toBeLessThan(0.05);
    sanity(v, "7.1");
  });

  it("7.2 乙醛 + 银氨溶液（加热）→ 银镜反应析出 Ag", () => {
    const v = makeVessel(100);
    addAq(v, "AgNO3", 0.005, 0);
    addAq(v, "NH3", 0.2, 1);
    run(v, 2, 1, 2);
    obs("7.2a", { complex: getMoles(v, "[Ag(NH3)2]+"), pH: engine.readPH(v), OH: getMoles(v, "OH-") });
    expect.soft(getMoles(v, "[Ag(NH3)2]+")).toBeGreaterThan(0.004);

    addAq(v, "CH3CHO", 0.005, 4);
    v.heatInputRateW = 400;
    const before = captureSnapshot(v);
    run(v, 3, 1, 5);
    const tr = diffSnapshots(before, v, "银镜反应加热", 8);
    obs("7.2b", {
      AgSolid: getMoles(v, solidKey("Ag")),
      aldehyde: getMoles(v, "CH3CHO"),
      complexRemaining: getMoles(v, "[Ag(NH3)2]+"),
      acetate: getMoles(v, "CH3COO-"),
      equation: eqString(tr),
      tags: tr.phenomenaTags,
      precip: computeVisualState(v).precipitateLayers.map((p) => `${p.id}:${p.colorRGBA}`),
    });
    expect.soft(getMoles(v, solidKey("Ag")), "银镜反应应析出 Ag").toBeGreaterThan(1e-4);
    expect.soft(getMoles(v, "CH3COO-")).toBeGreaterThan(1e-4);
    expect.soft(tr.produced.length).toBeGreaterThan(0);
    sanity(v, "7.2");
  });

  it("7.3 淀粉 + 碘伏 → 蓝黑色；再加维生素 C → 褪色透明", () => {
    const v = makeVessel(100);
    addAq(v, "Starch", 0.001, 0);
    addAq(v, "PovidoneIodine", 0.001, 1);
    run(v, 2, 1, 2);
    const c1 = computeVisualState(v).liquidPhases[0].colorRGBA;
    obs("7.3a", { liquid: c1, moles: molesSnapshot(v) });
    const m1 = c1.match(/rgba?\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)/)!;
    expect.soft(Math.min(Number(m1[1]), Number(m1[2]), Number(m1[3])), "淀粉+碘应显蓝黑色").toBeLessThan(100);

    addAq(v, "VitaminC", 0.005, 3);
    run(v, 3, 1, 4);
    const c2 = computeVisualState(v).liquidPhases[0].colorRGBA;
    obs("7.3b", { liquid: c2, moles: molesSnapshot(v) });
    expect.soft(c2, "加维生素C后应褪色透明").not.toBe(c1);
    expect.soft(getMoles(v, "PovidoneIodine"), "碘应被维生素C还原消耗").toBeLessThan(0.0009);
  });

  it("7.4 苯酚 + FeCl3 显紫色；鲁米诺 + H2O2 碱性发光", () => {
    const v = makeVessel(100);
    addAq(v, "C6H5OH", 0.005, 0);
    const s = addAq(v, "FeCl3", 0.001, 1);
    run(v, 2, 1, 2);
    const liquid = computeVisualState(v).liquidPhases[0].colorRGBA;
    obs("7.4a", {
      pH: engine.readPH(v),
      events: s.r.events.filter((e) => e.solver === "organicRuleSolver").map((e) => e.message),
      liquid,
    });
    const m = liquid.match(/rgba?\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)/)!;
    expect.soft(s.r.events.some((e) => e.solver === "organicRuleSolver" && e.message.includes("紫色")), "应产生显色事件").toBe(true);
    expect.soft(Number(m[1]) > Number(m[2]) + 30 && Number(m[3]) > Number(m[2]) + 20, "溶液应显紫色").toBe(true);

    const lum = makeVessel(100);
    addAq(lum, "C8H7N3O2", 0.001, 0);
    addAq(lum, "H2O2", 0.01, 1);
    addAq(lum, "NaOH", 0.01, 2);
    const lr = run(lum, 3, 1, 3);
    obs("7.4b", {
      events: lr.events.filter((e) => /发光|lum|鲁米诺/i.test(e.message)).map((e) => e.message),
      glows: (lum as any).glowIntensity ?? null,
      moles: molesSnapshot(lum),
    });
    expect.soft(lr.events.some((e) => /发光|lum|鲁米诺/i.test(e.message)), "鲁米诺发光反应未被引擎识别").toBe(true);
  });
});

// ============================================================================
// 八、多相液-液分层、乳化与萃取（3 组）
// ============================================================================
describe("八、多相液-液分层、乳化与萃取", () => {
  it("8.1 蜂蜜 + 水 + 食用油 自动按密度正确分层", () => {
    const v = makeVessel(100);
    addAq(v, "Honey", 0.05, 0);
    addAq(v, "VegetableOil", 0.1, 1);
    run(v, 3, 1, 2);
    obs("8.1", {
      layers: v.layers.map((l) => ({ kind: l.kind, volumeL: l.volumeL, moles: Array.from(l.moles.entries()) })),
      classification: classifyVesselSystem(v).name,
      densities: { Honey: SUBSTANCES_V2["Honey"].density, water: 1.0, oil: SUBSTANCES_V2["VegetableOil"].density },
      visual: computeVisualState(v).liquidPhases.map((l) => ({ kind: l.kind, h: l.heightFraction, color: l.colorRGBA })),
    });
    expect.soft(v.layers.length, "未建立任何液相分层").toBeGreaterThanOrEqual(2);
    const kinds = v.layers.map((l) => l.kind);
    expect.soft(kinds).toContain("aqueous");
    expect.soft(kinds).toContain("organic");
    expect.soft(classifyVesselSystem(v).name).toContain("分层");
  });

  it("8.2 食用油 + 水 + 洗洁精（搅拌）→ 乳化打破分层", () => {
    const v = makeVessel(100);
    addAq(v, "VegetableOil", 0.1, 0);
    addAq(v, "SDS", 0.01, 1);
    run(v, 3, 1, 2);
    const before = classifyVesselSystem(v).name;
    v.heatInputRateW = 200; // 搅拌
    run(v, 3, 1, 3);
    obs("8.2", {
      layers: v.layers.length,
      classification: classifyVesselSystem(v).name,
      before,
      visual: computeVisualState(v).liquidPhases.length,
    });
    expect.soft(v.layers.length).toBeGreaterThan(0);
    expect.soft(classifyVesselSystem(v).name).toBe("乳浊液");
  });

  it("8.3 碘水 + CCl4 → 碘向有机相萃取迁移", () => {
    const v = makeVessel(100);
    addAq(v, "I2", 0.001, 0);
    addAq(v, "CCl4", 0.05, 1);
    run(v, 4, 1, 2);
    const org = v.layers.find((l) => l.kind === "organic");
    const aq = v.layers.find((l) => l.kind === "aqueous");
    const orgI2 = org?.moles.get("I2") ?? 0;
    const aqI2 = aq?.moles.get("I2") ?? 0;
    obs("8.3", {
      layers: v.layers.map((l) => l.kind),
      orgI2,
      aqI2,
      totalI2: orgI2 + aqI2,
      classification: classifyVesselSystem(v).name,
      CCl4LogP: SUBSTANCES_V2["CCl4"].polarityLogP,
    });
    expect.soft(v.layers.length).toBe(2);
    expect.soft(orgI2, "碘应主要萃取进入 CCl4 有机相").toBeGreaterThan(0.0008);
    expect.soft(aqI2).toBeLessThan(0.0002);
  });
});

// ============================================================================
// 九、多器皿串联与跨容器传质（5 组）
// ============================================================================
describe("九、多器皿串联与跨容器传质", () => {
  it("9.1 制气+洗气：CaCO3 + HCl 产 CO2 → 石灰水变浑浊生成 CaCO3↓", () => {
    const flask = makeVessel(50, 25, `flask-${++seq}`);
    addSolid(flask, "CaCO3", 0.05, 0); // 先投入大理石
    const acid = addAq(flask, "HCl", 0.1, 1);
    run(flask, 4, 1, 2);
    obs("9.1a.flask", {
      CO2g: getMoles(flask, "CO2(g)"),
      CO2aq: getMoles(flask, "CO2"),
      CaCO3solid: getMoles(flask, solidKey("CaCO3")),
      Ca2: getMoles(flask, "Ca2+"),
      pH: engine.readPH(flask),
      equation: eqString(acid.tr),
    });
    expect.soft(getMoles(flask, "CO2(g)"), "CaCO3+HCl 应产生 CO2 气体").toBeGreaterThan(0.001);

    // 下游洗气瓶（先验证传质/吸收链路本身）
    const wash = makeVessel(100, 25, `wash-${++seq}`);
    addAq(wash, "Ca(OH)2", 0.01, 0);
    run(wash, 1, 1, 1);
    flask.moles.set("CO2(g)", Math.max(getMoles(flask, "CO2(g)"), 0.05));
    const conn: any = { id: "c1", kind: "gas_tube", fromVesselId: flask.id, fromPortId: "mouth", toVesselId: wash.id, toPortId: "dip_inlet", valveOpenPercent: 100, dripMode: "drop" };
    let absorbed = 0;
    for (let i = 0; i < 4; i++) {
      const res = transportSolverTick({ [flask.id]: flask, [wash.id]: wash }, { [flask.id]: "erlenmeyer_flask", [wash.id]: "gas_wash_bottle" }, [conn], { [flask.id]: flask.temperatureK, [wash.id]: wash.temperatureK }, 1, i);
      absorbed += res.events.length;
    }
    obs("9.1b.wash", {
      absorbedEvents: absorbed,
      CaCO3solid: getMoles(wash, solidKey("CaCO3")),
      CO2g: getMoles(wash, "CO2(g)"),
      classification: classifyVesselSystem(wash).name,
    });
    expect.soft(absorbed).toBeGreaterThan(0);
    expect.soft(getMoles(wash, solidKey("CaCO3"))).toBeGreaterThan(0.004);
  });

  it("9.2 蒸馏冷凝：盐水/乙醇-水在蒸馏烧瓶加热 → 接收瓶获得纯净馏分", () => {
    const flask = makeVessel(100, 25, `distill-${++seq}`);
    addAq(flask, "NaCl", 0.05, 0);
    addAq(flask, "C2H5OH", 0.05, 1);
    flask.heatInputRateW = 1500;
    const receiver = engine.createVessel(`recv-${++seq}`, 25, 0);
    const conn: any = { id: "c2", kind: "gas_tube", fromVesselId: flask.id, fromPortId: "side_arm", toVesselId: receiver.id, toPortId: "mouth", valveOpenPercent: 100, dripMode: "drop" };
    for (let i = 0; i < 60; i++) {
      engine.tick(flask, 1, i);
      transportSolverTick({ [flask.id]: flask, [receiver.id]: receiver }, { [flask.id]: "round_bottom_flask", [receiver.id]: "beaker" }, [conn], { [flask.id]: flask.temperatureK }, 1, i);
    }
    obs("9.2", {
      flaskTempC: tempC(flask),
      flaskVaporGasKeys: Array.from(flask.moles.keys()).filter((k) => k.endsWith("(g)")),
      receiverVolumeL: receiver.volumeL,
      receiverMoles: molesSnapshot(receiver),
      receiverHasEthanol: getMoles(receiver, "C2H5OH"),
      receiverHasWater: getMoles(receiver, "H2O"),
    });
    expect.soft(receiver.volumeL, "应收集到馏分液体").toBeGreaterThan(0);
    expect.soft(getMoles(receiver, "C2H5OH") + getMoles(receiver, "H2O")).toBeGreaterThan(0.001);
  });

  it("9.3 过滤分离：含 Cu(OH)2 悬浊液 → 滤纸截留滤渣、下方烧杯得清澈滤液", () => {
    const src = makeVessel(100, 25, `filter-src-${++seq}`);
    addAq(src, "CuSO4", 0.01, 0);
    addAq(src, "NaOH", 0.02, 1);
    run(src, 2, 1, 2);
    expect.soft(getMoles(src, solidKey("Cu(OH)2"))).toBeGreaterThan(0.009);
    const receiver = engine.createVessel(`filter-recv-${++seq}`, 25, 0);
    // 过滤漏斗在定义里是 chemistryCapable=false；引擎没有 filter_funnel 传输分支，只能验证通用液滴路径是否会错误放行固体
    const conn: any = { id: "c3", kind: "liquid_drip", fromVesselId: src.id, fromPortId: "mouth", toVesselId: receiver.id, toPortId: "mouth", valveOpenPercent: 100, dripMode: "stream" };
    for (let i = 0; i < 5; i++) {
      transportSolverTick({ [src.id]: src, [receiver.id]: receiver }, { [src.id]: "beaker", [receiver.id]: "beaker" }, [conn], {}, 1, i);
    }
    obs("9.3", {
      sourceSolidLeft: getMoles(src, solidKey("Cu(OH)2")),
      receiverSolid: getMoles(receiver, solidKey("Cu(OH)2")),
      receiverVolumeMl: receiver.volumeL * 1000,
      receiverCu2: getMoles(receiver, "Cu2+"),
      hasFilterFunnelBranch: false,
    });
    expect.soft(getMoles(receiver, solidKey("Cu(OH)2")), "滤液不应携带 Cu(OH)2 固体（过滤未实现）").toBeLessThan(1e-6);
    expect.soft(receiver.volumeL).toBeGreaterThan(0.01);
  });

  it("9.4 分液放液：分液漏斗双层液体打开活塞 → 严格先排出下层液相", () => {
    const sep = makeVessel(0, 25, `sep-${++seq}`);
    engine.addReagent(sep, "H2O", 0.05);
    engine.addReagent(sep, "CCl4", 0.03);
    sep.volumeL = 0.08;
    for (let i = 0; i < 3; i++) engine.tick(sep, 1, i);
    const receiver = engine.createVessel(`sep-recv-${++seq}`, 25, 0);
    obs("9.4a", {
      layers: sep.layers.map((l) => ({ kind: l.kind, vol: l.volumeL, moles: Array.from(l.moles.keys()) })),
      densities: { CCl4: SUBSTANCES_V2["CCl4"].density, water: 1.0 },
    });
    // 打开活塞第一段：只应放出下层 CCl4
    const conn: any = { id: "c4", kind: "liquid_drip", fromVesselId: sep.id, fromPortId: "valve", toVesselId: receiver.id, toPortId: "mouth", valveOpenPercent: 30, dripMode: "drop" };
    transportSolverTick({ [sep.id]: sep, [receiver.id]: receiver }, { [sep.id]: "separatory_funnel", [receiver.id]: "beaker" }, [conn], {}, 1, 0);
    obs("9.4b", {
      receiverCCl4: getMoles(receiver, "CCl4"),
      receiverH2O: getMoles(receiver, "H2O"),
      sourceCCl4: getMoles(sep, "CCl4"),
      sourceH2O: getMoles(sep, "H2O"),
    });
    expect.soft(sep.layers.length, "分液漏斗必须先形成上下两层").toBe(2);
    expect.soft(getMoles(receiver, "CCl4"), "下层 CCl4 应先被排出").toBeGreaterThan(0);
    expect.soft(getMoles(receiver, "H2O"), "上层水相此时不应被排出").toBeLessThan(1e-4);
  });

  it("9.5 原电池/电解：铜锌双杯盐桥输出约1.1V；电解 CuSO4 两极析出铜与氧气", () => {
    // ---- 原电池 ----
    const znCell = makeVessel(100, 25, `zncell-${++seq}`);
    addAq(znCell, "ZnSO4", 0.1, 0);
    addSolid(znCell, "Zn", 0.02, 1);
    const cuCell = makeVessel(100, 25, `cucell-${++seq}`);
    addAq(cuCell, "CuSO4", 0.1, 0);
    addSolid(cuCell, "Cu", 0.02, 1);
    const bridge: any = { id: "sb", kind: "salt_bridge", fromVesselId: znCell.id, fromPortId: "end_a", toVesselId: cuCell.id, toPortId: "end_b", valveOpenPercent: 100, dripMode: "drop" };
    const zn2before = getMoles(znCell, "Zn2+");
    const cu2before = getMoles(cuCell, "Cu2+");
    const znSolidBefore = getMoles(znCell, solidKey("Zn"));
    for (let i = 0; i < 10; i++) {
      engine.tick(znCell, 1, i);
      engine.tick(cuCell, 1, i);
      transportSolverTick({ [znCell.id]: znCell, [cuCell.id]: cuCell }, { [znCell.id]: "beaker", [cuCell.id]: "beaker" }, [bridge], {}, 1, i);
    }
    obs("9.5a", {
      zn2Delta: getMoles(znCell, "Zn2+") - zn2before,
      cu2Delta: getMoles(cuCell, "Cu2+") - cu2before,
      znSolidDelta: getMoles(znCell, solidKey("Zn")) - znSolidBefore,
      cuSolidDelta: getMoles(cuCell, solidKey("Cu")),
      bridgeHandled: false,
      theoreticalVoltage: 0.34 - -0.76,
    });
    expect.soft(Math.abs(getMoles(znCell, "Zn2+") - zn2before), "盐桥/原电池未发生电极反应").toBeGreaterThan(0.001);
    expect.soft(getMoles(znCell, solidKey("Zn"))).toBeLessThan(znSolidBefore - 0.001);
    expect.soft(getMoles(cuCell, solidKey("Cu"))).toBeGreaterThan(0.001);

    // ---- 电解 ----
    const e = makeVessel(100, 25, `electro-${++seq}`);
    addAq(e, "CuSO4", 0.01, 0);
    e.appliedVoltage = 2;
    const cu2Start = getMoles(e, "Cu2+");
    for (let i = 0; i < 10; i++) engine.tick(e, 1, i);
    const cuDeposited = getMoles(e, solidKey("Cu"));
    const o2 = getMoles(e, "O2(g)");
    const expectedCu = (2 * 0.5 * 10) / (2 * 96485); // V=2→I=1A, t=10s, 2e-
    obs("9.5b", {
      cuDeposited,
      cuConsumed: cu2Start - getMoles(e, "Cu2+"),
      expectedCu,
      O2: o2,
      expectedO2: expectedCu / 2,
      Hplus: getMoles(e, "H+"),
      pH: engine.readPH(e),
    });
    expect.soft(cuDeposited).toBeGreaterThan(1e-5);
    expect.soft(cuDeposited).toBeCloseTo(expectedCu, 6);
    expect.soft(o2, "阳极 O2 应为 Cu 析出量的 1/2（法拉第定律）").toBeCloseTo(expectedCu / 2, 6);
  });
});

// ============================================================================
// 十、安全边界与防爆/倒吸机制（3 组）
// ============================================================================
describe("十、安全边界与防爆/倒吸机制", () => {
  it("10.1 84消毒液 + 洁厕灵 → 生成有毒 Cl2↑ 并触发安全警告", () => {
    const v = makeVessel(100);
    addAq(v, "Bleach84", 0.01, 0);
    const s = addAq(v, "ToiletCleaner", 0.01, 1);
    run(v, 4, 1, 2);
    obs("10.1", {
      Cl2g: getMoles(v, "Cl2(g)"),
      Cl2aq: getMoles(v, "Cl2"),
      incidents: s.r.incidents.map((i) => i.type),
      moles: molesSnapshot(v),
      pH: engine.readPH(v),
    });
    expect.soft(getMoles(v, "Cl2(g)") + getMoles(v, "Cl2"), "84+洁厕灵应生成 Cl2").toBeGreaterThan(0.001);
    expect.soft(s.r.incidents.length, "应触发有毒气体/安全警告事件").toBeGreaterThan(0);
  });

  it("10.2 密闭容器持续产气超压 → 触发超压警报/裂纹事件", () => {
    const v = makeVessel(100);
    v.isSealed = true;
    engine.addSolidReagent(v, "Na2O2", 0.5);
    let incidents: any[] = [];
    for (let i = 0; i < 4 && incidents.length === 0; i++) {
      const r = engine.tick(v, 1, i);
      incidents.push(...r.incidents);
    }
    obs("10.2", {
      pressureAtm: v.pressureAtm,
      sealed: v.isSealed,
      O2g: getMoles(v, "O2(g)"),
      incidents: incidents.map((i) => ({ type: i.type, severity: i.severity, desc: i.description.slice(0, 40) })),
    });
    expect.soft(incidents.some((i) => i.type === "overpressure_rupture")).toBe(true);
    expect.soft(v.isSealed).toBe(false);
  });

  it("10.3 热制气装置撤热冷却且导管插液面下 → 触发液体倒吸安全事件", () => {
    const from = engine.createVessel(`hotflask-${++seq}`, 80, 0.05);
    from.moles.set("H2O", 50 / 18.015);
    from.volumeL = 0.05;
    from.heatInputRateW = 0;
    const to = engine.createVessel(`wash-${++seq}`, 25, 0.1);
    to.moles.set("H2O", 100 / 18.015);
    to.volumeL = 0.1;
    const conn: any = { id: "c10", kind: "gas_tube", fromVesselId: from.id, fromPortId: "mouth", toVesselId: to.id, toPortId: "dip_inlet", valveOpenPercent: 100, dripMode: "drop" };
    // 模拟上一采样温度更高（正在冷却）且已撤热
    const prevTemps = { [from.id]: from.temperatureK + 5 };
    const res = transportSolverTick(
      { [from.id]: from, [to.id]: to },
      { [from.id]: "erlenmeyer_flask", [to.id]: "gas_wash_bottle" },
      [conn],
      prevTemps,
      1,
      0
    );
    obs("10.3", {
      incidents: res.incidents.map((i) => ({ type: i.type, severity: i.severity, desc: i.description.slice(0, 50) })),
      fromVolMl: from.volumeL * 1000,
      toVolMl: to.volumeL * 1000,
      fromH2O: getMoles(from, "H2O"),
      toH2O: getMoles(to, "H2O"),
    });
    expect.soft(res.incidents.some((i) => i.type === "bumping")).toBe(true);
    expect.soft(from.volumeL, "倒吸后上游容器应接收下游液体").toBeGreaterThan(0.05);
    expect.soft(to.volumeL).toBeLessThan(0.1);
  });
});

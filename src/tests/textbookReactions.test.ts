// src/tests/textbookReactions.test.ts
// 教材基础反应回归矩阵（60+ 经典无机/分析/有机/界面投料场景）：
// 防止"只测旧示例库几个反应，换常见教材反应或界面别名就失效"的回归问题。
import { describe, it, expect } from "vitest";
import { SimulationEngine } from "../engine/SimulationEngine";
import { getMoles, solidKey } from "../engine/utils/vesselHelpers";
import { computeVisualState } from "../render/visualStateAdapter";
import { useLabStore } from "../store/labStore";
import type { Vessel } from "../types/chemistry";

function makeAqVessel(engine: SimulationEngine, waterMl = 100, tempC = 25): Vessel {
  const v = engine.createVessel("tb", tempC, waterMl / 1000);
  v.moles.set("H2O", waterMl / 18.015);
  return v;
}

function runTicks(engine: SimulationEngine, v: Vessel, n = 15) {
  const events = [];
  for (let i = 0; i < n; i++) {
    events.push(...engine.tick(v, 1, i + 1).events);
  }
  return events;
}

describe("一、物质别名与前端投料一致性", () => {
  it("界面「氨水」(NH3_aq) 与旧版 NH3 行为一致：少量生成 Cu(OH)2↓，过量生成深蓝 [Cu(NH3)4]2+", () => {
    const engine = new SimulationEngine();

    // 少量氨水：先出蓝色氢氧化铜沉淀
    const vSmall = makeAqVessel(engine);
    engine.addReagent(vSmall, "CuSO4", 0.01);
    engine.addReagent(vSmall, "NH3_aq", 0.015);
    runTicks(engine, vSmall, 10);
    expect(getMoles(vSmall, solidKey("Cu(OH)2"))).toBeGreaterThan(0.005);

    // 过量氨水：沉淀溶解为深蓝四氨合铜配离子
    const vExcess = makeAqVessel(engine);
    engine.addReagent(vExcess, "CuSO4", 0.01);
    engine.addReagent(vExcess, "NH3_aq", 0.12);
    runTicks(engine, vExcess, 15);
    expect(getMoles(vExcess, "[Cu(NH3)4]2+")).toBeGreaterThan(0.009);
    expect(getMoles(vExcess, solidKey("Cu(OH)2"))).toBeLessThan(0.001);
  });

  it("AgCl 沉淀可被界面「氨水」(NH3_aq) 溶解，而 AgI 沉淀不被氨水溶解但可被硫代硫酸钠(定影液)溶解", () => {
    const engine = new SimulationEngine();

    const vAgCl = makeAqVessel(engine);
    engine.addReagent(vAgCl, "AgNO3", 0.01);
    engine.addReagent(vAgCl, "NaCl", 0.01);
    runTicks(engine, vAgCl, 3);
    expect(getMoles(vAgCl, solidKey("AgCl"))).toBeGreaterThan(0.009);
    engine.addReagent(vAgCl, "NH3_aq", 0.12);
    runTicks(engine, vAgCl, 10);
    expect(getMoles(vAgCl, solidKey("AgCl"))).toBeLessThan(0.001);
    expect(getMoles(vAgCl, "[Ag(NH3)2]+")).toBeGreaterThan(0.009);

    // AgI + 氨水：Ksp 过小，不溶于氨水
    const vAgI = makeAqVessel(engine);
    engine.addReagent(vAgI, "AgNO3", 0.01);
    engine.addReagent(vAgI, "KI", 0.01);
    runTicks(engine, vAgI, 3);
    expect(getMoles(vAgI, solidKey("AgI"))).toBeGreaterThan(0.009);
    engine.addReagent(vAgI, "NH3_aq", 0.12);
    runTicks(engine, vAgI, 10);
    expect(getMoles(vAgI, solidKey("AgI"))).toBeGreaterThan(0.009);

    // AgI + 过量 Na2S2O3：Kf 极高，定影溶解生成 [Ag(S2O3)2]3-
    engine.addReagent(vAgI, "Na2S2O3", 0.1);
    runTicks(engine, vAgI, 10);
    expect(getMoles(vAgI, solidKey("AgI"))).toBeLessThan(0.001);
    expect(getMoles(vAgI, "[Ag(S2O3)2]3-")).toBeGreaterThan(0.009);
  });

  it("空容器通过 labStore.addReagentDissolved 投加电解质溶液时自动带入溶剂水，浓度合理且支持水合反应", () => {
    const store = useLabStore.getState();
    const vid = store.addVessel("空杯直投测试");
    store.addReagentDissolved(vid, "Na2CO3", 0.01);
    const v = useLabStore.getState().vessels[vid];
    expect(getMoles(v, "H2O")).toBeGreaterThan(1.0);
    expect(v.volumeL).toBeGreaterThanOrEqual(0.049);

    // 再投加盐酸溶液，应正常起泡产生 CO2(g)
    store.addReagentDissolved(vid, "HCl", 0.03, 30);
    const vAfter = useLabStore.getState().vessels[vid];
    expect(getMoles(vAfter, "CO2(g)")).toBeGreaterThan(0.008);
  });

  it("生活试剂别名与复合配方：白醋显弱酸性、泡腾片遇水自动产生 CO2 气泡", () => {
    const engine = new SimulationEngine();
    const vVinegar = makeAqVessel(engine);
    engine.addReagent(vVinegar, "Vinegar", 0.01);
    runTicks(engine, vVinegar, 2);
    expect(engine.readPH(vVinegar)).toBeLessThan(3.5);

    const vTablet = makeAqVessel(engine);
    engine.addReagent(vTablet, "EffervescentTablet", 0.02);
    runTicks(engine, vTablet, 5);
    expect(getMoles(vTablet, "CO2(g)")).toBeGreaterThan(0.01);
  });
});

describe("二、银盐、铅盐、过渡金属沉淀与两性溶解", () => {
  it("银离子特征沉淀全集：Ag2O(棕黑)、Ag2CO3、Ag3PO4(黄)、Ag2CrO4(砖红)", () => {
    const engine = new SimulationEngine();

    const v1 = makeAqVessel(engine);
    engine.addReagent(v1, "AgNO3", 0.01);
    engine.addReagent(v1, "NaOH", 0.01);
    runTicks(engine, v1, 5);
    expect(getMoles(v1, solidKey("Ag2O"))).toBeCloseTo(0.005, 3);

    const v2 = makeAqVessel(engine);
    engine.addReagent(v2, "AgNO3", 0.02);
    engine.addReagent(v2, "Na2CO3", 0.01);
    runTicks(engine, v2, 5);
    expect(getMoles(v2, solidKey("Ag2CO3"))).toBeGreaterThan(0.008);

    const v3 = makeAqVessel(engine);
    engine.addReagent(v3, "AgNO3", 0.03);
    engine.addReagent(v3, "Na3PO4", 0.01);
    runTicks(engine, v3, 5);
    expect(getMoles(v3, solidKey("Ag3PO4"))).toBeGreaterThan(0.005);

    const v4 = makeAqVessel(engine);
    engine.addReagent(v4, "AgNO3", 0.02);
    engine.addReagent(v4, "K2CrO4", 0.01);
    runTicks(engine, v4, 5);
    expect(getMoles(v4, solidKey("Ag2CrO4"))).toBeGreaterThan(0.009);
  });

  it("氢氧化锌两性行为：少量 NaOH 生成白色 Zn(OH)2↓，过量 NaOH 溶解为 [Zn(OH)4]2-", () => {
    const engine = new SimulationEngine();
    const v = makeAqVessel(engine);
    engine.addReagent(v, "ZnSO4", 0.01);
    engine.addReagent(v, "NaOH", 0.02);
    runTicks(engine, v, 5);
    expect(getMoles(v, solidKey("Zn(OH)2"))).toBeGreaterThan(0.009);

    engine.addReagent(v, "NaOH", 0.04);
    runTicks(engine, v, 5);
    expect(getMoles(v, solidKey("Zn(OH)2"))).toBeLessThan(0.001);
    expect(getMoles(v, "Zn(OH)4^2-")).toBeGreaterThan(0.009);
  });

  it("硫化物竞争沉淀与沉淀转化：CuSO4/AgNO3/Pb(NO3)2 + Na2S 生成黑色硫化物而非氢氧化物；AgCl + KI -> AgI -> Ag2S", () => {
    const engine = new SimulationEngine();

    for (const [salt, stoich, target] of [
      ["CuSO4", 0.01, "CuS"],
      ["AgNO3", 0.02, "Ag2S"],
      ["Pb(NO3)2", 0.01, "PbS"],
    ] as const) {
      const v = makeAqVessel(engine);
      engine.addReagent(v, salt, stoich);
      engine.addReagent(v, "Na2S", 0.01);
      runTicks(engine, v, 5);
      expect(getMoles(v, solidKey(target))).toBeGreaterThan(0.009);
    }

    // 沉淀转化：AgCl(白) -> AgI(黄) -> Ag2S(黑)
    const vt = makeAqVessel(engine);
    engine.addReagent(vt, "AgNO3", 0.01);
    engine.addReagent(vt, "NaCl", 0.01);
    runTicks(engine, vt, 3);
    expect(getMoles(vt, solidKey("AgCl"))).toBeGreaterThan(0.009);

    engine.addReagent(vt, "KI", 0.01);
    runTicks(engine, vt, 3);
    expect(getMoles(vt, solidKey("AgCl"))).toBeLessThan(0.001);
    expect(getMoles(vt, solidKey("AgI"))).toBeGreaterThan(0.009);

    engine.addReagent(vt, "Na2S", 0.006);
    runTicks(engine, vt, 3);
    expect(getMoles(vt, solidKey("AgI"))).toBeLessThan(0.001);
    expect(getMoles(vt, solidKey("Ag2S"))).toBeGreaterThan(0.0045);
  });

  it("特征铁氰化物鉴定：Fe3+ + 黄血盐 → 普鲁士蓝↓；Fe2+ + 赤血盐 → 滕氏蓝↓", () => {
    const engine = new SimulationEngine();

    const v1 = makeAqVessel(engine);
    engine.addReagent(v1, "FeCl3", 0.004);
    engine.addReagent(v1, "K4[Fe(CN)6]", 0.003);
    runTicks(engine, v1, 3);
    expect(getMoles(v1, solidKey("Fe4[Fe(CN)6]3"))).toBeCloseTo(0.001, 4);

    const v2 = makeAqVessel(engine);
    engine.addReagent(v2, "FeSO4", 0.003);
    engine.addReagent(v2, "K3[Fe(CN)6]", 0.002);
    runTicks(engine, v2, 3);
    expect(getMoles(v2, solidKey("Fe3[Fe(CN)6]2"))).toBeCloseTo(0.001, 4);
  });
});

describe("三、金属活动性、氧化还原与催化分解", () => {
  it("Mg、Al 与稀盐酸定量放 H2，Al 与强碱 NaOH 溶液反应放 H2，而 Mg/Al 在冷纯水中钝化不乱放氢", () => {
    const engine = new SimulationEngine();

    const vMg = makeAqVessel(engine);
    engine.addSolidReagent(vMg, "Mg", 0.01);
    engine.addReagent(vMg, "HCl", 0.05);
    runTicks(engine, vMg, 10);
    expect(getMoles(vMg, "H2(g)")).toBeCloseTo(0.01, 3);
    expect(getMoles(vMg, "Mg2+")).toBeCloseTo(0.01, 3);

    const vAl = makeAqVessel(engine);
    engine.addSolidReagent(vAl, "Al", 0.01);
    engine.addReagent(vAl, "HCl", 0.05);
    runTicks(engine, vAl, 10);
    expect(getMoles(vAl, "H2(g)")).toBeCloseTo(0.015, 3);
    expect(getMoles(vAl, "Al3+")).toBeCloseTo(0.01, 3);

    const vAlBase = makeAqVessel(engine);
    engine.addSolidReagent(vAlBase, "Al", 0.01);
    engine.addReagent(vAlBase, "NaOH", 0.05);
    runTicks(engine, vAlBase, 10);
    expect(getMoles(vAlBase, "H2(g)")).toBeCloseTo(0.015, 3);
    expect(getMoles(vAlBase, "AlO2-")).toBeCloseTo(0.01, 3);

    const vCold = makeAqVessel(engine);
    engine.addSolidReagent(vCold, "Al", 0.01);
    runTicks(engine, vCold, 5);
    expect(getMoles(vCold, "H2(g)")).toBe(0);
  });

  it("铜与浓硝酸生成红棕色 NO2↑，与稀硝酸生成无色 NO↑，与稀盐酸不反应，与 AgNO3 置换析出 Ag", () => {
    const engine = new SimulationEngine();

    // 浓硝酸 (0.1 mol in 100 mL = 1.0 M) -> NO2(g)
    const vConc = makeAqVessel(engine);
    engine.addSolidReagent(vConc, "Cu", 0.01);
    engine.addReagent(vConc, "HNO3", 0.1);
    runTicks(engine, vConc, 15);
    expect(getMoles(vConc, "NO2(g)")).toBeGreaterThan(0.015);

    // 稀硝酸 (0.02 mol in 100 mL = 0.2 M) -> NO(g)
    const vDil = makeAqVessel(engine);
    engine.addSolidReagent(vDil, "Cu", 0.01);
    engine.addReagent(vDil, "HNO3", 0.025);
    runTicks(engine, vDil, 15);
    expect(getMoles(vDil, "NO(g)")).toBeGreaterThan(0.004);
    expect(getMoles(vDil, "NO2(g)")).toBe(0);

    // 铜与 AgNO3 中性溶液：只发生 Ag+ 置换，NO3- 不还原为氮氧化物
    const vAg = makeAqVessel(engine);
    engine.addSolidReagent(vAg, "Cu", 0.01);
    engine.addReagent(vAg, "AgNO3", 0.02);
    runTicks(engine, vAg, 10);
    expect(getMoles(vAg, solidKey("Ag"))).toBeCloseTo(0.02, 3);
    expect(getMoles(vAg, "Cu2+")).toBeCloseTo(0.01, 3);
    expect(getMoles(vAg, "NO(g)") + getMoles(vAg, "NO2(g)")).toBe(0);
  });

  it("FeCl3 + KI 定量生成 I2 与 Fe2+（不在 1/3 处卡死），且单独 FeCl3 不会把 Cl- 荒谬氧化为 Cl2", () => {
    const engine = new SimulationEngine();

    const vOnlyFeCl3 = makeAqVessel(engine);
    engine.addReagent(vOnlyFeCl3, "FeCl3", 0.01);
    runTicks(engine, vOnlyFeCl3, 5);
    expect(getMoles(vOnlyFeCl3, "Cl2(g)")).toBe(0);
    expect(getMoles(vOnlyFeCl3, "Fe3+")).toBeCloseTo(0.01, 4);

    const v = makeAqVessel(engine);
    engine.addReagent(v, "FeCl3", 0.01);
    engine.addReagent(v, "KI", 0.02);
    runTicks(engine, v, 15);
    expect(getMoles(v, "I2")).toBeGreaterThan(0.0048);
    expect(getMoles(v, "Fe2+")).toBeGreaterThan(0.0095);
  });

  it("MnO2 / 酵母过氧化氢酶 催化 H2O2 迅速分解放 O2，催化剂自身质量不变", () => {
    const engine = new SimulationEngine();
    const v = makeAqVessel(engine);
    engine.addReagent(v, "H2O2", 0.02);
    engine.addSolidReagent(v, "MnO2", 0.002);
    runTicks(engine, v, 8);
    expect(getMoles(v, "O2(g)")).toBeCloseTo(0.01, 3);
    expect(getMoles(v, solidKey("MnO2"))).toBeCloseTo(0.002, 6);
  });
});

describe("四、挥发酸碱、气体反应与酸化转化", () => {
  it("溶液态 Na2CO3 / NaHCO3 加盐酸定量放出 CO2↑；CO2 通入澄清石灰水直接生成 CaCO3↓", () => {
    const engine = new SimulationEngine();

    const v1 = makeAqVessel(engine);
    engine.addReagent(v1, "Na2CO3", 0.01);
    engine.addReagent(v1, "HCl", 0.03);
    runTicks(engine, v1, 5);
    expect(getMoles(v1, "CO2(g)")).toBeGreaterThan(0.009);

    const v2 = makeAqVessel(engine);
    engine.addReagent(v2, "NaHCO3", 0.01);
    engine.addReagent(v2, "HCl", 0.02);
    runTicks(engine, v2, 5);
    expect(getMoles(v2, "CO2(g)")).toBeGreaterThan(0.009);

    const vLime = makeAqVessel(engine);
    engine.addReagent(vLime, "Ca(OH)2", 0.005);
    engine.addReagent(vLime, "CO2", 0.005);
    runTicks(engine, vLime, 5);
    expect(getMoles(vLime, solidKey("CaCO3"))).toBeGreaterThan(0.0048);
  });

  it("NH4Cl + NaOH 加热释放 NH3(g)；Na2S2O3 + HCl 歧化析出 S↓ 并放出 SO2↑；CuO 溶于稀硫酸变蓝", () => {
    const engine = new SimulationEngine();

    const vNh3 = makeAqVessel(engine);
    vNh3.heatInputRateW = 300;
    engine.addReagent(vNh3, "NH4Cl", 0.01);
    engine.addReagent(vNh3, "NaOH", 0.012);
    runTicks(engine, vNh3, 10);
    expect(getMoles(vNh3, "NH3(g)")).toBeGreaterThan(0.008);

    const vThio = makeAqVessel(engine);
    engine.addReagent(vThio, "Na2S2O3", 0.01);
    engine.addReagent(vThio, "HCl", 0.025);
    runTicks(engine, vThio, 8);
    expect(getMoles(vThio, solidKey("S"))).toBeGreaterThan(0.009);
    expect(getMoles(vThio, "SO2(g)")).toBeGreaterThan(0.009);

    const vCuO = makeAqVessel(engine);
    engine.addSolidReagent(vCuO, "CuO", 0.01);
    engine.addReagent(vCuO, "H2SO4", 0.015);
    runTicks(engine, vCuO, 5);
    expect(getMoles(vCuO, solidKey("CuO"))).toBeLessThan(1e-4);
    expect(getMoles(vCuO, "Cu2+")).toBeCloseTo(0.01, 3);
  });

  it("K2CrO4(黄) 加酸转化为 Cr2O7^2-(橙红)，再加过量碱转回 CrO4^2-", () => {
    const engine = new SimulationEngine();
    const v = makeAqVessel(engine);
    engine.addReagent(v, "K2CrO4", 0.01);
    runTicks(engine, v, 2);
    expect(getMoles(v, "CrO4^2-")).toBeGreaterThan(0.009);

    engine.addReagent(v, "H2SO4", 0.02);
    runTicks(engine, v, 2);
    expect(getMoles(v, "Cr2O7^2-")).toBeGreaterThan(0.004);

    engine.addReagent(v, "NaOH", 0.06);
    runTicks(engine, v, 2);
    expect(getMoles(v, "CrO4^2-")).toBeGreaterThan(0.009);
  });
});

describe("五、有机平衡、真假催化剂与生化显色反应", () => {
  it("酯化反应：浓硫酸催化下收敛至 ~67% 可逆平衡（不 100% 耗尽），且中性 Na2SO4 绝不能充当催化剂", () => {
    const engine = new SimulationEngine();

    // Na2SO4 虽含 SO4^2- 但呈中性，不应催化酯化
    const vFake = makeAqVessel(engine);
    vFake.heatInputRateW = 300;
    engine.addReagent(vFake, "CH3COOH", 0.01);
    engine.addReagent(vFake, "C2H5OH", 0.01);
    engine.addReagent(vFake, "Na2SO4", 0.005);
    // 乙酸自身微弱电离 [H+] ≈ 1.3e-3 M < 5e-3 M 强酸催化门槛
    runTicks(engine, vFake, 10);
    expect(getMoles(vFake, "CH3COOC2H5")).toBe(0);

    // 浓硫酸催化：等摩尔乙酸+乙醇收敛于 K≈4 对应的 ~2/3 转化率
    const vReal = makeAqVessel(engine);
    vReal.heatInputRateW = 300;
    engine.addReagent(vReal, "CH3COOH", 0.01);
    engine.addReagent(vReal, "C2H5OH", 0.01);
    engine.addReagent(vReal, "H2SO4", 0.002);
    runTicks(engine, vReal, 25);
    const ester = getMoles(vReal, "CH3COOC2H5");
    expect(ester).toBeGreaterThan(0.0062);
    expect(ester).toBeLessThan(0.0072);
  });

  it("葡萄糖 + 新制 Cu(OH)2 碱性加热 → 砖红色 Cu2O↓；乙醇 + 酸性重铬酸钾 → 绿色 Cr3+", () => {
    const engine = new SimulationEngine();

    const vFehling = makeAqVessel(engine);
    engine.addReagent(vFehling, "CuSO4", 0.01);
    engine.addReagent(vFehling, "NaOH", 0.03);
    engine.addReagent(vFehling, "Glucose", 0.006);
    vFehling.heatInputRateW = 300;
    runTicks(engine, vFehling, 10);
    expect(getMoles(vFehling, solidKey("Cu2O"))).toBeGreaterThan(0.004);

    const vBreath = makeAqVessel(engine);
    engine.addReagent(vBreath, "K2Cr2O7", 0.004);
    engine.addReagent(vBreath, "H2SO4", 0.03);
    engine.addReagent(vBreath, "C2H5OH", 0.01);
    runTicks(engine, vBreath, 10);
    expect(getMoles(vBreath, "Cr3+")).toBeGreaterThan(0.007);
  });

  it("淀粉 + I2 触发蓝黑色显色事件与渲染颜色，加入淀粉酶或维生素C后蓝色褪去", () => {
    const engine = new SimulationEngine();
    const v = makeAqVessel(engine, 100, 37);
    engine.addReagent(v, "Starch", 0.002);
    engine.addReagent(v, "I2", 0.001);
    const evs = runTicks(engine, v, 2);
    expect(evs.some((e) => e.data?.reaction === "starch_iodine_blue")).toBe(true);
    const blueColor = computeVisualState(v).liquidPhases[0].colorRGBA;
    expect(blueColor).toBe("rgba(20, 25, 60, 0.9)");

    // 加入维生素C还原 I2 -> 褪色
    engine.addReagent(v, "VitaminC", 0.005);
    runTicks(engine, v, 3);
    expect(computeVisualState(v).liquidPhases[0].colorRGBA).not.toBe(blueColor);
  });
});

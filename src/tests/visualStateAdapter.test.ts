// src/tests/visualStateAdapter.test.ts
import { describe, it, expect } from "vitest";
import { computeVisualState } from "../render/visualStateAdapter";
import { SimulationEngine } from "../engine/SimulationEngine";

describe("visualStateAdapter", () => {
  it("室温静置的水：不沸腾、无气体、无沉淀", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v1", 25, 1.0);
    const vs = computeVisualState(vessel);
    expect(vs.boilingIntensity).toBe(0);
    expect(vs.gasEvolution.length).toBe(0);
    expect(vs.precipitateLayers.length).toBe(0);
  });

  it("加热到接近/超过100°C：boilingIntensity 应从预沸过渡到剧烈沸腾", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v2", 25, 1.0);
    vessel.moles.set("H2O", 50);

    vessel.temperatureK = 273.15 + 90; // 90°C，预沸阶段
    const preBoil = computeVisualState(vessel);
    expect(preBoil.boilingIntensity).toBeGreaterThan(0);
    expect(preBoil.boilingIntensity).toBeLessThan(0.65);

    vessel.temperatureK = 273.15 + 105; // 超过沸点，剧烈沸腾
    const fullBoil = computeVisualState(vessel);
    expect(fullBoil.boilingIntensity).toBeGreaterThan(preBoil.boilingIntensity);
    expect(fullBoil.boilingIntensity).toBeGreaterThanOrEqual(0.6);
  });

  it("沉淀生成后 precipitateLayers 应反映质量与质地分类", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v3", 25, 1.0);
    engine.addReagent(vessel, "BaCl2", 0.02);
    engine.addReagent(vessel, "Na2SO4", 0.02);
    engine.tick(vessel, 1, 0);
    const vs = computeVisualState(vessel);
    expect(vs.precipitateLayers.length).toBeGreaterThan(0);
    const baso4 = vs.precipitateLayers.find((l) => l.id === "BaSO4");
    expect(baso4).toBeDefined();
    expect(baso4!.texture === "crystalline" || baso4!.texture === "flocculent" || baso4!.texture === "powder").toBe(true);
  });

  it("气相中存在 (g) 物种时应生成对应的 gasEvolution 条目", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v4", 25, 1.0);
    vessel.moles.set("CO2(g)", 0.01);
    const vs = computeVisualState(vessel);
    expect(vs.gasEvolution.some((g) => g.gasId === "CO2")).toBe(true);
  });

  it("加热功率与当前温度共同抬升 heatIntensity", () => {
    const engine = new SimulationEngine();
    const vessel = engine.createVessel("v5", 25, 1.0);
    const base = computeVisualState(vessel).heatIntensity;
    vessel.heatInputRateW = 1000;
    const withHeater = computeVisualState(vessel).heatIntensity;
    expect(withHeater).toBeGreaterThan(base);
  });
});

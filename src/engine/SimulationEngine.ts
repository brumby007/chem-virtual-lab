// src/engine/SimulationEngine.ts
// 主调度循环（Tick）：容器状态依次通过 8 个求解器推进一个时间步长。
import type { Ion, Substance, SolverEvent, SafetyIncident, Vessel } from "../types/chemistry";
import { SUBSTANCES_V2 } from "../data/substances/merged";
import { IONS } from "../data/ions";
import { addMoles, cloneVessel, getMoles, setMoles, solidKey, createVessel } from "./utils/vesselHelpers";

import { phaseSolverTick } from "./solvers/phaseSolver";
import { acidBaseSolverTick, solveExactPH, buildWeakSystems, polyproticFractions, baseProtonatedFraction } from "./solvers/acidBaseSolver";
import { precipitationSolverTick } from "./solvers/precipitationSolver";
import { coordinationSolverTick } from "./solvers/coordinationSolver";
import { redoxElectroSolverTick } from "./solvers/redoxElectroSolver";
import { computeDeltaH, applyThermalChange } from "./solvers/thermoKineticsSolver";
import { organicRuleSolverTick } from "./solvers/organicRuleSolver";
import { safetyPhysicsSolverTick } from "./solvers/safetyPhysicsSolver";
import { hydrationRuleSolverTick } from "./solvers/hydrationRuleSolver";

export interface TickResult {
  events: SolverEvent[];
  incidents: SafetyIncident[];
  deltaH_kJ: number;
  deltaTK: number;
}

export class SimulationEngine {
  substances: Record<string, Substance>;
  ions: Record<string, Ion>;

  constructor(
    substances: Record<string, Substance> = SUBSTANCES_V2,
    ions: Record<string, Ion> = IONS
  ) {
    this.substances = substances;
    this.ions = ions;
  }

  createVessel(id: string, initialTemperatureC = 25, volumeL = 1.0): Vessel {
    return createVessel(id, initialTemperatureC, volumeL);
  }

  /**
   * 向容器中加入试剂。强电解质在"可溶解限度内"立即完全解离为离子；
   * 弱电解质/未知解离属性物质保持中性分子态摩尔数，供酸碱求解器动态计算电离度。
   */
  addReagent(vessel: Vessel, substanceId: string, moles: number): void {
    const substance = this.substances[substanceId];
    if (!substance) throw new Error(`未知物质: ${substanceId}`);
    if (moles <= 0) return;

    if (substance.dissociation?.isStrong) {
      for (const product of substance.dissociation.products) {
        // H+ / OH- 不作为独立"字面摩尔数"累加：强酸强碱对 pH 的贡献已经通过其
        // 配对的抗衡离子(Cl-, Na+, SO4^2- 等)在电荷守恒方程中体现；[H+]/[OH-]
        // 本身是由 acidBaseSolver 对整个体系求解电荷守恒后得到的"结果"，而非
        // 可以直接累加的"字面输入量"，否则会与水的自电离方程重复计数。
        if (product.ionId === "H+" || product.ionId === "OH-") continue;
        addMoles(vessel, product.ionId, moles * product.stoichiometry);
      }
    } else {
      addMoles(vessel, substanceId, moles);
    }
  }

  /**
   * 加入试剂并立即结算该次溶解/解离产生的焓变（如浓硫酸稀释剧烈放热、
   * 硝酸铵溶解明显吸热制冷）。真实实验中，溶解过程本身就会瞬时放/吸热，
   * 不需要等到下一次 Tick 才体现温度变化。
   */
  addReagentWithThermalEffect(
    vessel: Vessel,
    substanceId: string,
    moles: number,
    dtSecondsForHeatCapacity = 1
  ): { deltaH_kJ: number; deltaTK: number } {
    const thermoCtx = { substances: this.substances, ions: this.ions };
    const substance = this.substances[substanceId];
    if (!substance) throw new Error(`未知物质: ${substanceId}`);

    let deltaH = 0;
    if (substance.dissociation?.isStrong) {
      // 强电解质瞬间完全解离，其自身摩尔数不会被记录（直接进入离子池），
      // 因此不能用前后快照做差分，须直接按"产物生成焓之和 - 母体生成焓"计算。
      let productsHf = 0;
      for (const p of substance.dissociation.products) {
        const ion = this.ions[p.ionId];
        productsHf += p.stoichiometry * (ion?.deltaHfAq ?? 0);
      }
      deltaH = moles * (productsHf - substance.deltaHf);
      this.addReagent(vessel, substanceId, moles);
    } else {
      const before = new Map(vessel.moles);
      this.addReagent(vessel, substanceId, moles);
      deltaH = computeDeltaH(before, vessel.moles, thermoCtx);
    }
    const { deltaTK } = applyThermalChange(vessel, deltaH, thermoCtx, dtSecondsForHeatCapacity);
    return { deltaH_kJ: deltaH, deltaTK };
  }

  /** 以固体形式投入过量试剂（供 phaseSolver 按溶解度曲线逐步溶解） */
  addSolidReagent(vessel: Vessel, substanceId: string, moles: number): void {
    addMoles(vessel, solidKey(substanceId), moles);
  }

  /** 推进一个时间步长 dtSeconds（秒），返回本次 Tick 的事件与安全事故日志 */
  tick(
    vessel: Vessel,
    dtSeconds: number,
    tSeconds: number,
    // 溶解度曲线是"对水"的曲线，水量必须按字面H2O摩尔数算，不能用"总液相体积"
    // 冒充水量——否则液体石蜡、乙醇等非水介质也会被当成水去溶解任何盐类。
    waterMassG = (vessel.moles.get("H2O") ?? 0) * 18.015
  ): TickResult {
    const events: SolverEvent[] = [];
    const incidents: SafetyIncident[] = [];
    const previousTemperatureK = vessel.temperatureK;
    let totalDeltaH = 0;

    const phaseCtx = { substances: this.substances };
    const acidBaseCtx = { substances: this.substances, ions: this.ions };
    const precipCtx = { substances: this.substances };
    const coordCtx = { substances: this.substances };
    const redoxCtx = { substances: this.substances };
    const thermoCtx = { substances: this.substances, ions: this.ions };
    const organicCtx = { substances: this.substances };
    const safetyCtx = { substances: this.substances };

    // 1. 溶解/相变/分配
    const snapshotBeforePhase = new Map(vessel.moles);
    events.push(...phaseSolverTick(vessel, phaseCtx, waterMassG));

    // 1.5 固体遇水直接反应（CaO/Na2O2/无水CuSO4/TiCl4等，详见 hydrationRuleSolver）
    events.push(...hydrationRuleSolverTick(vessel, { substances: this.substances }));
    const snapshotAfterHydration = new Map(vessel.moles);
    {
      const deltaH0 = computeDeltaH(snapshotBeforePhase, vessel.moles, thermoCtx);
      totalDeltaH += deltaH0;
      applyThermalChange(vessel, deltaH0, thermoCtx, dtSeconds);
    }

    // 2. 酸碱平衡 / pH（只读计算，不改变物质的量，但会写入 history）
    events.push(...acidBaseSolverTick(vessel, acidBaseCtx, tSeconds));

    // 3. 沉淀溶解平衡
    events.push(...precipitationSolverTick(vessel, precipCtx));

    // 4. 配位化学与两性转化
    events.push(...coordinationSolverTick(vessel, coordCtx));

    // 5. 氧化还原与电化学
    events.push(...redoxElectroSolverTick(vessel, redoxCtx, dtSeconds));

    // 6. 热力学：结算 1/3/4/5 步骤造成的焓变并更新温度
    {
      // 用"水合反应之后"的快照做基线，避免 1.5 步已经结算过的焓变被重复计入。
      const deltaH = computeDeltaH(snapshotAfterHydration, vessel.moles, thermoCtx);
      totalDeltaH += deltaH;
      applyThermalChange(vessel, deltaH, thermoCtx, dtSeconds);
    }

    // 7. 有机反应推导
    const snapshotBeforeOrganic = new Map(vessel.moles);
    events.push(...organicRuleSolverTick(vessel, organicCtx));
    {
      const deltaH2 = computeDeltaH(snapshotBeforeOrganic, vessel.moles, thermoCtx);
      totalDeltaH += deltaH2;
      applyThermalChange(vessel, deltaH2, thermoCtx, dtSeconds);
    }

    // 8. 实验室安全与极限物理
    const safetyResult = safetyPhysicsSolverTick(vessel, safetyCtx, dtSeconds, tSeconds, previousTemperatureK);
    events.push(...safetyResult.events);
    incidents.push(...safetyResult.incidents);

    return {
      events,
      incidents,
      deltaH_kJ: totalDeltaH,
      deltaTK: vessel.temperatureK - previousTemperatureK,
    };
  }

  /** 便捷方法：直接读取当前精确 pH（不推进状态） */
  readPH(vessel: Vessel): number {
    return solveExactPH(vessel, { substances: this.substances, ions: this.ions }).pH;
  }

  /**
   * 质量守恒校验：返回容器内按元素/物质总质量(g)，用于单元测试断言反应前后质量不变。
   * 注意：字面 "H+"/"OH-" 键是 acidBaseSolver 每个 Tick 写回的"pH 缓存"，代表弱酸碱
   * 动态平衡解析出的瞬时浓度，并非持续累积、需要纳入质量账本的独立反应物池
   * （它们的质量来源已经体现在对应弱酸/弱碱物质的总量里），因此这里按惯例排除，
   * 避免把这个展示用缓存误判为"凭空产生的质量"。
   */
  totalMassG(vessel: Vessel): number {
    let total = 0;
    for (const [key, n] of vessel.moles.entries()) {
      if (key === "H+" || key === "OH-") continue;
      const bare = key.replace(/\(s\)$|\(g\)$/, "");
      const M = this.substances[bare]?.molarMass ?? this.ions[bare]?.molarMass;
      if (M !== undefined) total += n * M;
    }
    return total;
  }

  /** 电荷守恒校验：返回容器内净电荷(mol)，理想情况应恒为 0（忽略弱电解质未解离部分的形式电荷） */
  /**
   * 电荷守恒校验：返回容器内净电荷(mol)，理想情况应恒为 0。
   * 字面离子摩尔数之和并不是全部——弱酸/弱碱物质没有把电离出的那部分共轭离子
   * 以独立摩尔数存储（只按解析总浓度 Ctotal 动态计算电离分数），因此这里还要
   * 像 acidBaseSolver 一样叠加弱酸碱体系在当前 pH 下贡献的"动态电荷"，否则
   * 像氨水这样的弱碱存在时，净电荷会被系统性地算偏。
   */
  netChargeMol(vessel: Vessel): number {
    let total = 0;
    for (const [key, n] of vessel.moles.entries()) {
      if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
      const ion = this.ions[key];
      if (ion) total += ion.charge * n;
    }

    const V = Math.max(vessel.volumeL, 1e-9);
    const Hplus = getMoles(vessel, "H+") / V || 1e-7;
    for (const sys of buildWeakSystems(this.substances)) {
      const Ctotal = getMoles(vessel, sys.substanceId) / V;
      if (Ctotal <= 0) continue;
      const substance = this.substances[sys.substanceId];
      if (sys.kind === "acid" && substance.pKa) {
        const fractions = polyproticFractions(substance.pKa, Hplus);
        fractions.forEach((frac, idx) => {
          total += -(idx + 1) * Ctotal * frac * V;
        });
      } else if (sys.kind === "base" && substance.pKb) {
        const fracProtonated = baseProtonatedFraction(substance.pKb[0], Hplus);
        total += 1 * Ctotal * fracProtonated * V;
      }
    }
    return total;
  }
}

export { createVessel, cloneVessel, addMoles, getMoles, setMoles, solidKey };

// src/engine/solvers/organicRuleSolver.ts
// 7. 有机官能团反应推导引擎
// —— 基于 functionalGroups 标签推导经典有机反应。具体产物的"分子合成"
//    （新分子式生成）超出本阶段范围，示例库内置若干已知反应对的查找表，
//    结构上支持后续通过官能团规则批量扩展到 300+ 物质。
import type { Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { addMoles, getMoles } from "../utils/vesselHelpers";
import { canOvercomeActivationEnergy } from "./thermoKineticsSolver";

export interface OrganicContext {
  substances: Record<string, Substance>;
}

// 已知酯化反应对：酸 id + 醇 id -> 酯 id（示例库范围内可线性扩展）
const ESTERIFICATION_PAIRS: { acidId: string; alcoholId: string; esterId: string; conjugateIonId: string }[] = [
  { acidId: "CH3COOH", alcoholId: "C2H5OH", esterId: "CH3COOC2H5", conjugateIonId: "CH3COO-" },
  { acidId: "C3H7COOH", alcoholId: "C2H5OH", esterId: "C3H7COOC2H5", conjugateIonId: "C3H7COO-" },
];

// 醛类银镜反应：醛 id -> 对应羧酸根离子 id
const ALDEHYDE_TO_CARBOXYLATE: Record<string, string> = {
  CH3CHO: "CH3COO-",
};

const ESTERIFICATION_EA_J = 75000; // 酯化反应活化能估计 (J/mol)
const COMBUSTION_EA_J = 150000;

function hasGroup(substance: Substance | undefined, group: string): boolean {
  return !!substance?.functionalGroups?.includes(group as any);
}

export function organicRuleSolverTick(vessel: Vessel, ctx: OrganicContext): SolverEvent[] {
  const events: SolverEvent[] = [];
  // 浓硫酸作催化剂/吸水剂：H2SO4 为强电解质，加入后瞬间完全解离，
  // 字面 "H2SO4" 键不会保留数值，因此用其解离产物 SO4^2- 的存在作为催化剂在场的代理判据。
  const catalystPresent = getMoles(vessel, "SO4^2-") > 1e-9;
  const heatActive = (vessel.heatInputRateW ?? 0) > 0;

  // ---- 酯化反应 / 皂化反应（可逆，取决于哪一侧试剂占主导） ----
  for (const pair of ESTERIFICATION_PAIRS) {
    const acidMol = getMoles(vessel, pair.acidId);
    const alcoholMol = getMoles(vessel, pair.alcoholId);
    const esterMol = getMoles(vessel, pair.esterId);
    const ohMol = getMoles(vessel, "OH-");

    if (acidMol > 1e-9 && alcoholMol > 1e-9) {
      const ignited = canOvercomeActivationEnergy(ESTERIFICATION_EA_J, vessel.temperatureK, false, catalystPresent) || heatActive;
      if (ignited) {
        const extent = Math.min(acidMol, alcoholMol) * 0.3; // 可逆酯化反应，每 tick 部分转化
        if (extent > 1e-12) {
          addMoles(vessel, pair.acidId, -extent);
          addMoles(vessel, pair.alcoholId, -extent);
          addMoles(vessel, pair.esterId, extent);
          addMoles(vessel, "H2O", extent);
          events.push({
            solver: "organicRuleSolver",
            message: `酯化反应：生成 ${pair.esterId} ${extent.toExponential(3)} mol（浓硫酸催化+加热）`,
            data: { reaction: "esterification", extent },
          });
        }
      }
    }
    // 皂化反应：酯 + 强碱 -> 羧酸盐 + 醇（不可逆，强碱过量时发生）
    if (esterMol > 1e-9 && ohMol > 1e-9) {
      const extent = Math.min(esterMol, ohMol);
      if (extent > 1e-12) {
        addMoles(vessel, pair.esterId, -extent);
        addMoles(vessel, "OH-", -extent);
        addMoles(vessel, pair.conjugateIonId, extent);
        addMoles(vessel, pair.alcoholId, extent);
        events.push({
          solver: "organicRuleSolver",
          message: `皂化反应：酯 ${pair.esterId} 水解生成羧酸盐与醇 ${extent.toExponential(3)} mol`,
          data: { reaction: "saponification", extent },
        });
      }
    }
  }

  // ---- 醛类银镜反应（需要银氨溶液 + 温和加热） ----
  for (const [aldehydeId, carboxylateIonId] of Object.entries(ALDEHYDE_TO_CARBOXYLATE)) {
    const aldehydeMol = getMoles(vessel, aldehydeId);
    const tollensMol = getMoles(vessel, "[Ag(NH3)2]+");
    if (aldehydeMol > 1e-9 && tollensMol > 1e-9 && heatActive) {
      // RCHO + 2[Ag(NH3)2]+ + 3OH- -> RCOO- + 2Ag + 4NH3 + 2H2O
      const ohMol = getMoles(vessel, "OH-");
      const extentByAldehyde = aldehydeMol;
      const extentByTollens = tollensMol / 2;
      const extentByOH = ohMol / 3;
      const extent = Math.min(extentByAldehyde, extentByTollens, extentByOH);
      if (extent > 1e-14) {
        addMoles(vessel, aldehydeId, -extent);
        addMoles(vessel, "[Ag(NH3)2]+", -2 * extent);
        addMoles(vessel, "OH-", -3 * extent);
        addMoles(vessel, carboxylateIonId, extent);
        addMoles(vessel, "Ag(s)", 2 * extent);
        addMoles(vessel, "NH3", 4 * extent);
        addMoles(vessel, "H2O", 2 * extent);
        events.push({
          solver: "organicRuleSolver",
          message: `银镜反应：析出金属银 ${(2 * extent * 107.87).toFixed(3)} g`,
          data: { reaction: "silver_mirror", extent },
        });
      }
    }
  }

  // ---- 烯烃/炔烃使溴水褪色（加成反应，定量消耗 Br2） ----
  for (const substance of Object.values(ctx.substances)) {
    if (!hasGroup(substance, "alkene") && !hasGroup(substance, "alkyne")) continue;
    const unsatMol = getMoles(vessel, substance.id);
    const br2Mol = getMoles(vessel, "Br2");
    if (unsatMol > 1e-9 && br2Mol > 1e-9) {
      const ratio = hasGroup(substance, "alkyne") ? 2 : 1; // 炔烃可加成两分子 Br2
      const extent = Math.min(unsatMol, br2Mol / ratio);
      if (extent > 1e-12) {
        addMoles(vessel, substance.id, -extent);
        addMoles(vessel, "Br2", -ratio * extent);
        addMoles(vessel, `${substance.id}_Br2_adduct(s)`, extent); // 加成产物（简化记账，不入主数据库）
        events.push({
          solver: "organicRuleSolver",
          message: `${substance.nameZh}使溴水褪色（加成反应），消耗 Br2 ${(ratio * extent).toExponential(3)} mol`,
          data: { reaction: "halogenation_addition", extent },
        });
      }
    }
  }

  // ---- 维生素C还原碘伏/碘单质 → 褪色透明 ----
  {
    const vitCMol = getMoles(vessel, "VitaminC");
    const iodineSpecies = ["PovidoneIodine", "I2", "I2(g)"];
    if (vitCMol > 1e-9) {
      let iodineMol = 0;
      for (const k of iodineSpecies) iodineMol += getMoles(vessel, k);
      if (iodineMol > 1e-9) {
        const extent = Math.min(vitCMol, iodineMol);
        if (extent > 1e-12) {
          let toConsume = extent;
          for (const k of iodineSpecies) {
            const avail = getMoles(vessel, k);
            if (avail <= 1e-12 || toConsume <= 1e-12) continue;
            const take = Math.min(avail, toConsume);
            addMoles(vessel, k, -take);
            toConsume -= take;
          }
          addMoles(vessel, "VitaminC", -extent);
          addMoles(vessel, "I-", 2 * extent);
          events.push({
            solver: "organicRuleSolver",
            message: `维生素C将碘还原为无色碘离子，蓝黑色/碘伏颜色褪去 ${extent.toExponential(3)} mol`,
            data: { reaction: "vitaminC_reduces_iodine", extent },
          });
        }
      }
    }
  }

  // ---- 鲁米诺在碱性条件下被 H2O2 氧化：化学发光 ----
  {
    const luminolMol = getMoles(vessel, "C8H7N3O2");
    const h2o2Mol = getMoles(vessel, "H2O2");
    const ohMol = getMoles(vessel, "OH-");
    if (luminolMol > 1e-9 && h2o2Mol > 1e-9 && ohMol > 1e-7) {
      events.push({
        solver: "organicRuleSolver",
        message: "鲁米诺在碱性条件下被 H2O2 氧化发出蓝光（化学发光反应）",
        data: { reaction: "luminol_chemiluminescence", glowIntensity: 1 },
      });
    }
  }

  // ---- 酚类遇三氯化铁显紫色（定性显色，不做定量消耗） ----
  const phenolPresent = Object.values(ctx.substances).some(
    (s) => hasGroup(s, "phenol") && getMoles(vessel, s.id) > 1e-9
  );
  const fe3Present = getMoles(vessel, "Fe3+") > 1e-9;
  if (phenolPresent && fe3Present) {
    events.push({
      solver: "organicRuleSolver",
      message: "酚类遇 Fe3+ 显紫色特征反应",
      data: { reaction: "phenol_fecl3_color", colorAq: { r: 110, g: 40, b: 140, a: 1 } },
    });
  }

  return events;
}

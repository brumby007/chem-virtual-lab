// src/engine/solvers/coordinationSolver.ts
// 4. 配位化学与两性转化引擎
// —— 基于 Kf 与 Ksp 耦合平衡模拟：
//    1) 游离中心离子 + 配体 -> 配离子（如 Fe3+ + SCN- -> Fe(SCN)2+，Cu2+ + 4NH3 -> [Cu(NH3)4]2+）
//    2) 配体溶解沉淀（如氨水溶解 AgCl / Ag2O / Cu(OH)2 / Zn(OH)2；硫代硫酸钠溶解 AgBr / AgI）：
//       遍历当前容器中实际存在的所有含该中心阳离子的沉淀（不再只看 KSP_TABLE 第一条！），
//       并根据总平衡常数 K_diss = Ksp * Kf^m 与当前配体浓度定量计算最大可溶解量——
//       因此氨水能溶解 AgCl (Ksp*Kf = 2e-3)，但**不会**错误溶解 AgI (Ksp*Kf = 9e-10) 或 Ag2S / CuS！
//    3) 两性氢氧化物遇**过量**强碱溶解（如 Al(OH)3 + OH- -> AlO2- + 2H2O；Zn(OH)2 + 2OH- -> [Zn(OH)4]2-）：
//       当配体本身是 OH- 时，沉淀 M(OH)z 自身已经携带 z 个 OH-，因此每溶解 1 mol M(OH)z 只需再消耗
//       (ligandCount - z) mol 过量游离 OH-（而非再消耗 4 个同时又放出 3 个导致少量碱时就提前溶解）！
//    4) 偏铝酸根/锌酸根加酸反向析出两性氢氧化物沉淀（AlO2- + H+ + H2O -> Al(OH)3↓，过量酸再溶为 Al3+）。
import type { Ion, Substance, SolverEvent, Vessel } from "../../types/chemistry";
import { COMPLEX_FORMATIONS, KSP_TABLE, type KspEntry } from "../../data/equilibriumTables";
import { addMoles, getMoles, solidKey } from "../utils/vesselHelpers";
import { solveExactPH } from "./acidBaseSolver";

export interface CoordinationContext {
  substances: Record<string, Substance>;
  ions?: Record<string, Ion>;
}

/** 查找容器中当前实际存在的、以 cationIonId 为阳离子的所有沉淀（按较易溶者优先被配体溶解排序） */
function findPresentSolidsForCation(
  vessel: Vessel,
  cationIonId: string
): { substanceId: string; entry: KspEntry; solidMol: number }[] {
  const list: { substanceId: string; entry: KspEntry; solidMol: number }[] = [];
  for (const [substanceId, entry] of Object.entries(KSP_TABLE)) {
    if (entry.cationIonId !== cationIonId) continue;
    const solidMol = getMoles(vessel, solidKey(substanceId));
    if (solidMol > 1e-12) {
      list.push({ substanceId, entry, solidMol });
    }
  }
  // 单离子溶解度更高的沉淀优先被配体溶解
  list.sort((a, b) => {
    const sA = Math.pow(a.entry.Ksp, 1 / (a.entry.cationStoich + a.entry.anionStoich));
    const sB = Math.pow(b.entry.Ksp, 1 / (b.entry.cationStoich + b.entry.anionStoich));
    return sB - sA;
  });
  return list;
}

export function coordinationSolverTick(vessel: Vessel, ctx: CoordinationContext): SolverEvent[] {
  const events: SolverEvent[] = [];
  const V = Math.max(vessel.volumeL, 1e-9);

  // ---- A. 两性酸根遇酸回析氢氧化物沉淀（如 NaAlO2 + 少量 HCl / CO2 -> Al(OH)3↓；Zn(OH)4^2- + 酸 -> Zn(OH)2↓） ----
  if (ctx.ions) {
    const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
    if (phRes.pH < 10.5) {
      const alo2 = getMoles(vessel, "AlO2-");
      if (alo2 > 1e-9) {
        // pH < 10.5 时偏铝酸根无法稳定存在：若强酸过量则后续 precipitationSolver 会把 Al(OH)3 再溶为 Al3+
        const hAvail = phRes.Hplus * V;
        const extent = phRes.pH < 9.5 ? alo2 : Math.min(alo2, Math.max(hAvail, alo2 * 0.5));
        if (extent > 1e-9) {
          addMoles(vessel, "AlO2-", -extent);
          addMoles(vessel, solidKey("Al(OH)3"), extent);
          const updated = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
          vessel.moles.set("H+", updated.Hplus * V);
          vessel.moles.set("OH-", updated.OHminus * V);
          events.push({
            solver: "coordinationSolver",
            message: `偏铝酸根在酸/弱酸作用下析出白色氢氧化铝沉淀 ${(extent * 78.0).toFixed(3)} g`,
            data: { reaction: "AlO2_acid_precipitate", extent },
          });
        }
      }
      const znoh4 = getMoles(vessel, "Zn(OH)4^2-");
      if (znoh4 > 1e-9 && phRes.pH < 11.0) {
        const extent = znoh4;
        addMoles(vessel, "Zn(OH)4^2-", -extent);
        addMoles(vessel, solidKey("Zn(OH)2"), extent);
        const updated = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
        vessel.moles.set("H+", updated.Hplus * V);
        vessel.moles.set("OH-", updated.OHminus * V);
        events.push({
          solver: "coordinationSolver",
          message: `四羟基合锌酸根在酸性增强时重新析出氢氧化锌沉淀`,
          data: { reaction: "ZnOH4_acid_precipitate", extent },
        });
      }
    }
  }

  // ---- B. 正向配位与沉淀配位/两性溶解 ----
  for (const cf of COMPLEX_FORMATIONS) {
    if (cf.Kf < 1) continue;
    let ligandMol = getMoles(vessel, cf.ligandId);
    if (ligandMol <= 1e-12) continue;

    // B1) 当配体为 OH-（两性氢氧化物溶解，如 Al(OH)3 + OH- -> AlO2-，Zn(OH)2 + 2OH- -> [Zn(OH)4]2-）：
    //     只有在强碱性（存在显著过量游离 OH-，即沉淀生成后仍剩余 OH- > 1e-5 mol）时才溶解氢氧化物沉淀，
    //     决不允许在"刚滴加少量 NaOH (OH-:Zn2+ = 2:1)"时就把游离 Zn2+ 直接变成 [Zn(OH)4]2- 而跳过 Zn(OH)2 沉淀！
    if (cf.ligandId === "OH-") {
      if (ctx.ions) {
        const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
        vessel.moles.set("H+", phRes.Hplus * V);
        vessel.moles.set("OH-", phRes.OHminus * V);
        ligandMol = getMoles(vessel, "OH-");
      }
      // 过量强碱阈值：[OH-] 需高于 ~2e-4 mol/L (pH > 10.3) 才开始显著两性溶解
      if (ligandMol / V < 2e-4) continue;

      const hydroxideSolids = findPresentSolidsForCation(vessel, cf.centerIonId).filter(
        (s) => s.entry.anionIonId === "OH-"
      );
      for (const sInfo of hydroxideSolids) {
        ligandMol = getMoles(vessel, "OH-");
        // M(OH)_z(s) + (ligandCount - z) OH- -> [M(OH)_{ligandCount}]
        const extraOhPerCenter = Math.max(1, cf.ligandCount - sInfo.entry.anionStoich / sInfo.entry.cationStoich);
        // 保留维持 pH≈10.3 所需的微量背景 OH-，其余过量 OH- 定量溶解沉淀
        const usableOh = Math.max(0, ligandMol - 1e-4 * V);
        const dissolveCenterMol = Math.min(
          sInfo.solidMol * sInfo.entry.cationStoich,
          usableOh / extraOhPerCenter
        );
        if (dissolveCenterMol <= 1e-7) continue;

        const solidConsumed = dissolveCenterMol / sInfo.entry.cationStoich;
        addMoles(vessel, solidKey(sInfo.substanceId), -solidConsumed);
        addMoles(vessel, cf.productIonId, dissolveCenterMol);
        // AlO2- 为脱水写法：Al(OH)3 + OH- -> AlO2- + 2H2O
        if (cf.productIonId === "AlO2-") {
          addMoles(vessel, "H2O", 2 * dissolveCenterMol);
        }
        if (ctx.ions) {
          const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
          vessel.moles.set("H+", phRes.Hplus * V);
          vessel.moles.set("OH-", phRes.OHminus * V);
        } else {
          addMoles(vessel, "OH-", -dissolveCenterMol * extraOhPerCenter);
        }
        const solidSub = ctx.substances[sInfo.substanceId];
        events.push({
          solver: "coordinationSolver",
          message: `过量强碱使两性沉淀 ${solidSub?.nameZh ?? sInfo.substanceId} 重新溶解为 ${cf.productIonId} (${(solidConsumed * (solidSub?.molarMass ?? 1)).toFixed(3)} g)`,
          data: { ruleId: cf.id, dissolvedMol: solidConsumed, productIonId: cf.productIonId },
        });
      }
      continue;
    }

    // B2) 非 OH- 配体（NH3 / SCN- / S2O3^2- 等）：
    // 先与游离中心金属离子配位（注意：对氨水体系，若 NH3 相对于中心离子严重不足，如 CuSO4 + 少量氨水 1:1，
    // precipitationSolver 已经先把限量 NH3 转化为 Cu(OH)2↓ + NH4+，此处不会抢走沉淀；只有氨水过量时仍有充足游离 NH3 来配位溶解！）
    const freeCenterMol = getMoles(vessel, cf.centerIonId);
    if (freeCenterMol > 1e-12 && ligandMol > 1e-12) {
      let freeReacted = Math.min(freeCenterMol, ligandMol / cf.ligandCount);
      // 对中等稳定常数（如 Fe3+ + SCN-，Kf=890），考虑平衡转化率而非无脑 100%
      if (cf.Kf < 1e5) {
        const L0 = ligandMol / V;
        const frac = (cf.Kf * Math.pow(L0, cf.ligandCount)) / (1 + cf.Kf * Math.pow(L0, cf.ligandCount));
        freeReacted = Math.min(freeReacted, freeCenterMol * Math.max(frac, 0.15));
      }
      if (freeReacted > 1e-12) {
        addMoles(vessel, cf.centerIonId, -freeReacted);
        addMoles(vessel, cf.ligandId, -freeReacted * cf.ligandCount);
        addMoles(vessel, cf.productIonId, freeReacted);
        ligandMol = getMoles(vessel, cf.ligandId);
        events.push({
          solver: "coordinationSolver",
          message: `生成配离子 ${cf.productIonId}，${freeReacted.toFixed(4)} mol (Kf=${cf.Kf.toExponential(2)})`,
          data: { ruleId: cf.id, productMol: freeReacted, colorAq: cf.colorAq },
        });
      }
    }

    // B3) 过量配体溶解难溶盐沉淀（如 Cu(OH)2 + 4NH3 -> [Cu(NH3)4]2+ + 2OH-；AgCl + 2NH3 -> [Ag(NH3)2]+ + Cl-）
    if (cf.amphoteric && ligandMol > 1e-9) {
      const solids = findPresentSolidsForCation(vessel, cf.centerIonId);
      for (const sInfo of solids) {
        ligandMol = getMoles(vessel, cf.ligandId);
        if (ligandMol <= 1e-9) break;
        const { entry, substanceId, solidMol } = sInfo;

        // 对氨水 + 金属氢氧化物沉淀：只有当游离氨相对沉淀仍显著过量（即"先生成沉淀，继续加氨水至过量才溶解"）时才启动配位溶解；
        // 若用户只加了少量氨水（如 0.01 CuSO4 + 0.01~0.02 NH3），氨已被转化为 Cu(OH)2↓ + NH4+，剩余游离氨很少，沉淀应稳定保留！
        const totalLigandNeed = entry.cationStoich * cf.ligandCount;
        if (cf.ligandId === "NH3" && entry.anionIonId === "OH-") {
          if (ligandMol < solidMol * totalLigandNeed * 0.6 && ligandMol / V < 0.05) continue;
        }

        // 热力学判据：K_diss = Ksp * (Kf)^a
        //   AgCl + 2NH3: K_diss = 2.0e-3 (可溶)
        //   AgI  + 2NH3: K_diss = 9.1e-10 (不溶)
        //   Ag2S + 4NH3: K_diss = 7.6e-36 (绝不溶)
        //   CuS  + 4NH3: K_diss = 1.3e-22 (绝不溶)
        //   Cu(OH)2 + 4NH3: K_diss = 4.6e-7（在 NH3/NH4+ 缓冲体系中 [OH-] 被缓冲在 ~1e-3 M，因此真实溶解能力远高于纯水无缓冲估算）
        const Kdiss = entry.Ksp * Math.pow(cf.Kf, entry.cationStoich);
        if (Kdiss < 1e-9) continue; // 热力学上无法被该配体溶解（如 AgI/Ag2S/CuS/PbS 遇氨水）

        const Lconc = ligandMol / V;
        let maxThermodynamicMol: number;
        if (cf.ligandId === "NH3" && entry.anionIonId === "OH-") {
          // NH3/NH4+ 缓冲下 [OH-] ≈ Kb * [NH3]/([NH4+] + 0.01)，由此反推 [ML_n] = Kdiss * [NH3]^n / [OH-]^z
          const nh4Conc = getMoles(vessel, "NH4+") / V;
          const bufferedOh = Math.max(1e-5, (1.8e-5 * Lconc) / Math.max(nh4Conc, 0.005));
          const maxComplexConc = (Kdiss * Math.pow(Lconc, totalLigandNeed)) / Math.pow(bufferedOh, entry.anionStoich);
          maxThermodynamicMol = (maxComplexConc / entry.cationStoich) * V * 4;
        } else {
          const totalProductPowers = entry.cationStoich + entry.anionStoich;
          const stoichDenom =
            Math.pow(entry.cationStoich, entry.cationStoich) * Math.pow(entry.anionStoich, entry.anionStoich);
          const maxEquilConc = Math.pow(
            Math.max(0, (Kdiss * Math.pow(Lconc, totalLigandNeed)) / Math.max(stoichDenom, 1)),
            1 / totalProductPowers
          );
          maxThermodynamicMol = maxEquilConc * V * 3;
        }
        if (maxThermodynamicMol <= 1e-6) continue;

        const maxBySolid = solidMol;
        const maxByLigand = ligandMol / totalLigandNeed;
        const solidDissolved = Math.min(maxBySolid, maxByLigand, maxThermodynamicMol);
        if (solidDissolved <= 1e-7) continue;

        const centerFormed = solidDissolved * entry.cationStoich;
        addMoles(vessel, solidKey(substanceId), -solidDissolved);
        if (entry.waterProduced && getMoles(vessel, "H2O") >= entry.waterProduced * solidDissolved) {
          addMoles(vessel, "H2O", -entry.waterProduced * solidDissolved);
        }
        if (entry.anionIonId !== "OH-") {
          addMoles(vessel, entry.anionIonId, entry.anionStoich * solidDissolved);
        }
        addMoles(vessel, cf.ligandId, -solidDissolved * totalLigandNeed);
        addMoles(vessel, cf.productIonId, centerFormed);
        if (ctx.ions && entry.anionIonId === "OH-") {
          // 释放出带正电的 [Cu(NH3)4]2+ 后，电荷守恒自动把对应的 OH- 反映到 pH 上
          const phRes = solveExactPH(vessel, { substances: ctx.substances, ions: ctx.ions });
          vessel.moles.set("H+", phRes.Hplus * V);
          vessel.moles.set("OH-", phRes.OHminus * V);
        }

        const solidSubstance = ctx.substances[substanceId];
        events.push({
          solver: "coordinationSolver",
          message: `过量 ${cf.ligandId} 配位溶解 ${solidSubstance?.nameZh ?? substanceId} 沉淀 ${(solidDissolved * (solidSubstance?.molarMass ?? 1)).toFixed(3)} g，生成 ${cf.productIonId}`,
          data: { ruleId: cf.id, dissolvedMol: solidDissolved, productMol: centerFormed, colorAq: cf.colorAq },
        });
      }
    }
  }

  return events;
}

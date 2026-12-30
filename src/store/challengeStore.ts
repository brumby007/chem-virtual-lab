// src/store/challengeStore.ts
// 「青年化学家实验室挑战」任务系统：未知物盲盒鉴定 / 精准滴定大师 / 合成与提纯工厂。
// 自由沙盒与实验记录本直接复用 labStore 的 notebook，不在此单独建模。
import { create } from "zustand";
import { useLabStore } from "./labStore";
import { SUBSTANCES_V2 } from "../data/substances/merged";
import { solveExactPH } from "../engine/solvers/acidBaseSolver";
import { IONS } from "../data/ions";

export type ChallengeMode = "sandbox" | "blindbox" | "titration" | "synthesis";

// ---------------------------------------------------------------------------
// 盲盒鉴定
// ---------------------------------------------------------------------------
const BLINDBOX_POOL = ["Na2CO3", "BaCl2", "AgNO3", "HCl", "AlCl3", "NH4Cl", "Na2SO4", "KSCN"];

export interface BlindBoxState {
  labels: string[];
  truth: Record<string, string>;
  vesselIds: Record<string, string>;
  guesses: Record<string, string>;
  submitted: boolean;
  score: number | null;
  stepsUsed: number;
  startedAt: number;
}

// ---------------------------------------------------------------------------
// 精准滴定
// ---------------------------------------------------------------------------
export interface TitrationState {
  active: boolean;
  analyteVesselId: string | null;
  isAcid: boolean;
  trueSubstanceId: string;
  trueConcentration: number;
  trueVolumeL: number;
  titrantSubstanceId: string;
  titrantConcentration: number;
  volumeAddedMl: number;
  indicatorId: string | null;
  submittedConc: number | null;
  errorPct: number | null;
  grade: string | null;
}

// ---------------------------------------------------------------------------
// 合成与提纯工厂
// ---------------------------------------------------------------------------
export interface SynthesisGoalResult {
  pass: boolean;
  detail: string;
}

export interface SynthesisGoal {
  id: string;
  title: string;
  description: string;
}

export const SYNTHESIS_GOALS: SynthesisGoal[] = [
  {
    id: "cuso4_crystal",
    title: "培育硫酸铜晶体",
    description: "配制接近饱和的硫酸铜溶液并降温结晶，使析出的 CuSO4 晶体质量达到 2g 以上。",
  },
  {
    id: "ethyl_butyrate",
    title: "合成菠萝香味丁酸乙酯",
    description: "用丁酸与乙醇在浓硫酸催化+加热条件下酯化，生成丁酸乙酯(C3H7COOC2H5) 0.02mol 以上。",
  },
  {
    id: "galvanic_cell",
    title: "组装电动势 >2.0V 的原电池",
    description: "任选两种电极材质（从电源面板下拉框选取），利用其标准电极电势差，使电动势超过 2.0V。",
  },
  {
    id: "purify_salt",
    title: "粗盐提纯",
    description: "向含 Ca2+/Mg2+/SO4^2- 杂质的粗盐溶液中依次加入过量 BaCl2、Na2CO3 等试剂，使三种杂质离子浓度都降到 1e-4 mol/L 以下，同时保留足量 Na+/Cl-。",
  },
];

export function evaluateSynthesisGoal(goalId: string, vessel: ReturnType<typeof useLabStore.getState>["vessels"][string] | undefined): SynthesisGoalResult {
  if (!vessel) return { pass: false, detail: "请先选择一个容器" };
  const getMol = (key: string) => vessel.moles.get(key) ?? 0;
  const V = Math.max(vessel.volumeL, 1e-9);

  if (goalId === "cuso4_crystal") {
    const solidMol = getMol("CuSO4(s)");
    const massG = solidMol * (SUBSTANCES_V2["CuSO4"]?.molarMass ?? 159.6);
    return {
      pass: massG >= 2,
      detail: `当前 CuSO4(s) 结晶质量 ${massG.toFixed(3)} g（目标 ≥2g）。提示：先配制接近饱和的热硫酸铜溶液，再用制冷功率缓慢降温。`,
    };
  }

  if (goalId === "ethyl_butyrate") {
    const esterMol = getMol("C3H7COOC2H5");
    return {
      pass: esterMol >= 0.02,
      detail: `当前丁酸乙酯 ${esterMol.toFixed(4)} mol（目标 ≥0.02mol）。提示：丁酸 + 乙醇 + 浓硫酸催化 + 加热。`,
    };
  }

  if (goalId === "purify_salt") {
    const ca = getMol("Ca2+") / V, mg = getMol("Mg2+") / V, so4 = getMol("SO4^2-") / V;
    const na = getMol("Na+") / V, cl = getMol("Cl-") / V;
    const pass = ca < 1e-4 && mg < 1e-4 && so4 < 1e-4 && na > 0.01 && cl > 0.01;
    return {
      pass,
      detail: `[Ca2+]=${ca.toExponential(2)} [Mg2+]=${mg.toExponential(2)} [SO4^2-]=${so4.toExponential(2)} mol/L（均需<1e-4）；[Na+]=${na.toFixed(3)} [Cl-]=${cl.toFixed(3)} mol/L（均需>0.01，证明NaCl主体仍在）。`,
    };
  }

  return { pass: false, detail: "未知目标" };
}

export function computeGalvanicForGoal(anodeId: string, cathodeId: string): { voltage: number; detail: string } {
  const anodeHalf = SUBSTANCES_V2[anodeId]?.redoxHalfReactions?.[0];
  const cathodeHalf = SUBSTANCES_V2[cathodeId]?.redoxHalfReactions?.[0];
  if (!anodeHalf || !cathodeHalf) {
    return { voltage: 0, detail: "所选电极材质缺少标准电极电势数据" };
  }
  const voltage = cathodeHalf.E0 - anodeHalf.E0;
  return {
    voltage: Math.abs(voltage),
    detail: `${cathodeHalf.description}（E°=${cathodeHalf.E0}V，正极）  vs  ${anodeHalf.description}（E°=${anodeHalf.E0}V，负极） → 标准电动势 ${Math.abs(voltage).toFixed(2)} V`,
  };
}

interface ChallengeState {
  mode: ChallengeMode;
  blindBox: BlindBoxState | null;
  titration: TitrationState | null;
  setMode: (m: ChallengeMode) => void;

  startBlindBox: (count: number) => void;
  recordBlindBoxStep: () => void;
  setGuess: (label: string, substanceId: string) => void;
  submitBlindBox: () => void;

  startTitration: () => void;
  addTitrant: (volumeMl: number) => void;
  setIndicator: (id: string) => void;
  submitTitration: (userConc: number) => void;
}

export const useChallengeStore = create<ChallengeState>((set, get) => ({
  mode: "sandbox",
  blindBox: null,
  titration: null,

  setMode: (m) => set({ mode: m }),

  startBlindBox: (count) => {
    const pool = [...BLINDBOX_POOL].sort(() => Math.random() - 0.5).slice(0, Math.min(count, BLINDBOX_POOL.length));
    const labels = ["A", "B", "C", "D", "E", "F"].slice(0, pool.length);
    const truth: Record<string, string> = {};
    const vesselIds: Record<string, string> = {};
    const lab = useLabStore.getState();
    labels.forEach((label, i) => {
      const substanceId = pool[i];
      truth[label] = substanceId;
      const vid = lab.addVessel(`未知样品 ${label}`);
      lab.addReagentDissolved(vid, substanceId, 0.05);
      vesselIds[label] = vid;
    });
    set({
      blindBox: { labels, truth, vesselIds, guesses: {}, submitted: false, score: null, stepsUsed: 0, startedAt: Date.now() },
      mode: "blindbox",
    });
  },

  recordBlindBoxStep: () => {
    set((s) => (s.blindBox ? { blindBox: { ...s.blindBox, stepsUsed: s.blindBox.stepsUsed + 1 } } : {}));
  },

  setGuess: (label, substanceId) => {
    set((s) => (s.blindBox ? { blindBox: { ...s.blindBox, guesses: { ...s.blindBox.guesses, [label]: substanceId } } } : {}));
  },

  submitBlindBox: () => {
    const bb = get().blindBox;
    if (!bb) return;
    let correct = 0;
    for (const label of bb.labels) {
      if (bb.guesses[label] === bb.truth[label]) correct += 1;
    }
    const accuracy = correct / bb.labels.length;
    const efficiencyPenalty = Math.max(0, bb.stepsUsed - bb.labels.length * 2) * 2;
    const score = Math.max(0, Math.round(accuracy * 100 - efficiencyPenalty));
    set({ blindBox: { ...bb, submitted: true, score } });
  },

  startTitration: () => {
    const isAcid = Math.random() < 0.5;
    const acidPool = ["HCl", "CH3COOH"];
    const basePool = ["NaOH", "NH3_aq"];
    const trueSubstanceId = isAcid ? acidPool[Math.floor(Math.random() * acidPool.length)] : basePool[Math.floor(Math.random() * basePool.length)];
    const trueConcentration = Math.round((0.05 + Math.random() * 0.25) * 1000) / 1000;
    const trueVolumeL = 0.025;
    const titrantSubstanceId = isAcid ? "NaOH" : "HCl";
    const titrantConcentration = 0.1;

    const lab = useLabStore.getState();
    const vid = lab.addVessel("待测液(未知浓度)");
    lab.addReagentDissolved(vid, trueSubstanceId, trueConcentration * trueVolumeL, trueVolumeL * 1000);

    set({
      titration: {
        active: true,
        analyteVesselId: vid,
        isAcid,
        trueSubstanceId,
        trueConcentration,
        trueVolumeL,
        titrantSubstanceId,
        titrantConcentration,
        volumeAddedMl: 0,
        indicatorId: null,
        submittedConc: null,
        errorPct: null,
        grade: null,
      },
      mode: "titration",
    });
  },

  addTitrant: (volumeMl) => {
    const t = get().titration;
    if (!t || !t.analyteVesselId) return;
    const moles = (volumeMl / 1000) * t.titrantConcentration;
    useLabStore.getState().addReagentDissolved(t.analyteVesselId, t.titrantSubstanceId, moles, volumeMl);
    set({ titration: { ...t, volumeAddedMl: t.volumeAddedMl + volumeMl } });
  },

  setIndicator: (id) => set((s) => (s.titration ? { titration: { ...s.titration, indicatorId: id } } : {})),

  submitTitration: (userConc) => {
    const t = get().titration;
    if (!t) return;
    const errorPct = (Math.abs(userConc - t.trueConcentration) / t.trueConcentration) * 100;
    let grade = "D";
    if (errorPct < 1) grade = "S";
    else if (errorPct < 3) grade = "A";
    else if (errorPct < 8) grade = "B";
    else if (errorPct < 15) grade = "C";
    set({ titration: { ...t, submittedConc: userConc, errorPct, grade } });
  },
}));

// src/store/labStore.ts
// 全局实验台状态：封装 SimulationEngine，管理多个容器、所挂载的仪器参数、
// 事件/事故日志、成分演化差分记录（reactionTracker），供前端组件订阅渲染。
import { create } from "zustand";
import { SimulationEngine } from "../engine/SimulationEngine";
import type { SolverEvent, SafetyIncident, Vessel } from "../types/chemistry";
import { SUBSTANCES_V2 } from "../data/substances/merged";
import {
  captureSnapshot,
  diffSnapshots,
  classifyVesselSystem,
  type TransformationEvent,
  type VesselSnapshot,
  type SystemClassification,
} from "../engine/reactionTracker";
import { labAudioEngine } from "../audio/LabAudioEngine";
import { getApparatusDef } from "../data/apparatusDefinitions";
import { transportSolverTick } from "../engine/solvers/transportSolver";
import { cloneVessel } from "../engine/utils/vesselHelpers";
import { createConnection, removeConnectionsOfVessel, type ApparatusConnection, type ConnectionKind } from "../engine/apparatusGraph";

const MAX_LOG = 60;
const MAX_NOTEBOOK = 500;
const MAX_TRANSFORMATIONS = 100;

export interface NotebookEntry {
  t: number; // 真实时间戳 (ms)
  vesselId: string | null;
  text: string;
}

export interface VesselMeta {
  id: string;
  name: string;
  apparatusId: string;
  x: number;
  y: number;
  scale: number;
  createdAt: number;
}

export interface HighlightZone {
  vesselId: string;
  zone: "gas" | "liquid" | "solid" | string;
}

interface LabState {
  engine: SimulationEngine;
  vessels: Record<string, Vessel>;
  vesselMeta: Record<string, VesselMeta>;
  vesselOrder: string[];
  selectedVesselId: string | null;
  tSeconds: Record<string, number>;
  running: Record<string, boolean>;
  eventLog: Record<string, SolverEvent[]>;
  incidentLog: Record<string, SafetyIncident[]>;
  version: number;
  notebook: NotebookEntry[];
  transformationLog: Record<string, TransformationEvent[]>;
  systemClassification: Record<string, SystemClassification>;
  highlightZone: HighlightZone | null;
  connections: ApparatusConnection[];
  previousTemperatureK: Record<string, number>;

  addVessel: (name?: string, apparatusId?: string) => string;
  removeVessel: (id: string) => void;
  selectVessel: (id: string | null) => void;
  renameVessel: (id: string, name: string) => void;
  setHighlightZone: (zone: HighlightZone | null) => void;
  setVesselPosition: (id: string, x: number, y: number) => void;
  setVesselScale: (id: string, scale: number) => void;
  addConnection: (kind: ConnectionKind, fromVesselId: string, fromPortId: string, toVesselId: string, toPortId: string) => void;
  removeConnection: (connId: string) => void;
  setValveOpenPercent: (connId: string, percent: number) => void;
  setDripMode: (connId: string, mode: "drop" | "stream") => void;

  addReagentDissolved: (vesselId: string, substanceId: string, moles: number, solutionVolumeMl?: number) => void;
  addReagentSolid: (vesselId: string, substanceId: string, moles: number) => void;
  addDistilledWater: (vesselId: string, mL: number) => void;
  clearVessel: (vesselId: string) => void;
  pourVessel: (fromId: string, toId: string, fraction: number) => void;

  setHeaterPower: (vesselId: string, watts: number) => void;
  toggleIgnition: (vesselId: string, on?: boolean) => void;
  setVoltage: (vesselId: string, volts: number) => void;
  setElectrodeMaterial: (vesselId: string, anode: string, cathode: string) => void;
  toggleSealed: (vesselId: string, on?: boolean) => void;
  toggleVentilation: (vesselId: string, on?: boolean) => void;
  toggleRunning: (vesselId: string, on?: boolean) => void;

  tick: (vesselId: string, dtSeconds: number) => void;
  tickAll: (dtSeconds: number) => void;
  clearNotebook: () => void;
}

let vesselCounter = 0;

function log(set: any, vesselId: string | null, text: string) {
  set((s: LabState) => ({ notebook: [...s.notebook, { t: Date.now(), vesselId, text }].slice(-MAX_NOTEBOOK) }));
}

/** 记录一条结构化的成分演化事件（供烧杯弹幕/演化时间线使用），并刷新体系分类 */
function recordTransformation(
  set: any,
  get: () => LabState,
  vesselId: string,
  before: VesselSnapshot,
  triggerAction: string
) {
  const vessel = get().vessels[vesselId];
  if (!vessel) return;
  const tSeconds = get().tSeconds[vesselId] ?? 0;
  const event = diffSnapshots(before, vessel, triggerAction, tSeconds);
  const classification = classifyVesselSystem(vessel);
  if (event.produced.some((p) => p.phase === "solid")) {
    labAudioEngine.playPrecipitateChime(vesselId);
  }
  set((s: LabState) => ({
    transformationLog: {
      ...s.transformationLog,
      [vesselId]: [event, ...(s.transformationLog[vesselId] ?? [])].slice(0, MAX_TRANSFORMATIONS),
    },
    systemClassification: { ...s.systemClassification, [vesselId]: classification },
  }));
}

export const useLabStore = create<LabState>((set, get) => ({
  engine: new SimulationEngine(),
  vessels: {},
  vesselMeta: {},
  vesselOrder: [],
  selectedVesselId: null,
  tSeconds: {},
  running: {},
  eventLog: {},
  incidentLog: {},
  version: 0,
  notebook: [],
  transformationLog: {},
  systemClassification: {},
  highlightZone: null,
  connections: [],
  previousTemperatureK: {},

  addVessel: (name, apparatusId = "beaker") => {
    const { engine } = get();
    vesselCounter += 1;
    const id = `vessel-${vesselCounter}`;
    const def = getApparatusDef(apparatusId);
    // 新建容器一律 100% 全空(0 mL 液体)，温度室温、常压，完全由用户自己决定先加什么。
    // 以前这里直接把 volumeL 初始化成容器满容量，视觉上和计算上都等同于"自带一整杯水"——
    // 那正是"新添加器皿默认自带水"问题的真正病灶，而不是什么渲染层的 bug。
    const vessel = engine.createVessel(id, 25, 0);
    const col = (vesselCounter - 1) % 4;
    const row = Math.floor((vesselCounter - 1) / 4);
    set((s) => ({
      vessels: { ...s.vessels, [id]: vessel },
      vesselMeta: {
        ...s.vesselMeta,
        [id]: { id, name: name ?? `${def.nameZh} ${vesselCounter}`, apparatusId, x: 24 + col * 210, y: 24 + row * 260, scale: 1, createdAt: Date.now() },
      },
      vesselOrder: [...s.vesselOrder, id],
      tSeconds: { ...s.tSeconds, [id]: 0 },
      running: { ...s.running, [id]: true },
      eventLog: { ...s.eventLog, [id]: [] },
      incidentLog: { ...s.incidentLog, [id]: [] },
      transformationLog: { ...s.transformationLog, [id]: [] },
      systemClassification: { ...s.systemClassification, [id]: classifyVesselSystem(vessel) },
      selectedVesselId: s.selectedVesselId ?? id,
      version: s.version + 1,
    }));
    log(set, id, `新建容器「${name ?? `${def.nameZh} ${vesselCounter}`}」(${def.nameZh})`);
    labAudioEngine.playGlassClink(id, "large");
    return id;
  },

  removeVessel: (id) => {
    labAudioEngine.disposeVessel(id);
    set((s) => {
      const connections = removeConnectionsOfVessel(s.connections, id);
      const vessels = { ...s.vessels };
      const vesselMeta = { ...s.vesselMeta };
      delete vessels[id];
      delete vesselMeta[id];
      const vesselOrder = s.vesselOrder.filter((v) => v !== id);
      const selectedVesselId = s.selectedVesselId === id ? vesselOrder[0] ?? null : s.selectedVesselId;
      return { vessels, vesselMeta, vesselOrder, selectedVesselId, connections, version: s.version + 1 };
    });
  },

  selectVessel: (id) => set({ selectedVesselId: id }),

  renameVessel: (id, name) =>
    set((s) => ({ vesselMeta: { ...s.vesselMeta, [id]: { ...s.vesselMeta[id], name } } })),

  setHighlightZone: (zone) => set({ highlightZone: zone }),

  setVesselPosition: (id, x, y) => {
    set((s) => ({ vesselMeta: { ...s.vesselMeta, [id]: { ...s.vesselMeta[id], x, y } } }));
  },

  setVesselScale: (id, scale) => {
    const clamped = Math.max(0.6, Math.min(1.6, scale));
    set((s) => ({ vesselMeta: { ...s.vesselMeta, [id]: { ...s.vesselMeta[id], scale: clamped } } }));
  },

  addConnection: (kind, fromVesselId, fromPortId, toVesselId, toPortId) => {
    const conn = createConnection(kind, fromVesselId, fromPortId, toVesselId, toPortId);
    set((s) => ({ connections: [...s.connections, conn] }));
    log(set, fromVesselId, `连接了一条 ${kind} 管路：从「${get().vesselMeta[fromVesselId]?.name}」到「${get().vesselMeta[toVesselId]?.name}」`);
  },

  removeConnection: (connId) => {
    set((s) => ({ connections: s.connections.filter((c) => c.id !== connId) }));
  },

  setValveOpenPercent: (connId, percent) => {
    set((s) => ({ connections: s.connections.map((c) => (c.id === connId ? { ...c, valveOpenPercent: Math.max(0, Math.min(100, percent)) } : c)) }));
  },

  setDripMode: (connId, mode) => {
    set((s) => ({ connections: s.connections.map((c) => (c.id === connId ? { ...c, dripMode: mode } : c)) }));
  },

  addReagentDissolved: (vesselId, substanceId, moles, solutionVolumeMl) => {
    const { engine, vessels } = get();
    const vessel = vessels[vesselId];
    if (!vessel || moles <= 0) return;
    const substance = SUBSTANCES_V2[substanceId];
    const isPureNonAqueousLiquid =
      !!substance &&
      substance.stateAtSTP === "liquid" &&
      substance.id !== "H2O" &&
      substance.id !== "DistilledWater" &&
      !substance.dissociation &&
      (substance.polarityLogP >= 1.5 || substance.category === "organic" || ["LiquidParaffin", "VegetableOil", "PetroleumEther"].includes(substance.id));

    if (solutionVolumeMl !== undefined && solutionVolumeMl > 0) {
      if (isPureNonAqueousLiquid) {
        vessel.volumeL += solutionVolumeMl / 1000;
      } else {
        // 移取指定体积的水溶液（如 100 mL 0.1 M 溶液 / 滴定剂）：同步加入对应溶剂水
        vessel.moles.set("H2O", (vessel.moles.get("H2O") ?? 0) + solutionVolumeMl / 18.015);
        vessel.volumeL += solutionVolumeMl / 1000;
      }
    } else if (vessel.volumeL < 1e-4 && substance) {
      if (isPureNonAqueousLiquid && substance.density > 0) {
        // 空杯倒入纯有机液体（液体石蜡/四氯化碳/食用油/无水乙醇等）：严格保持无水，仅增加其自身体积
        vessel.volumeL += (moles * substance.molarMass) / (substance.density * 1000);
      } else if (substance.id !== "H2O" && substance.id !== "DistilledWater") {
        // 空杯直接以"溶解态(水溶液)"加入电解质/酸碱盐/气体水溶液：默认配入 50 mL 蒸馏水作为溶剂，
        // 避免出现"0.05 mol NaCl 只有 1 mL 体积且 H2O=0 导致一切水合/酸碱反应失效"的失真状态！
        const defaultWaterMl = 50;
        vessel.moles.set("H2O", (vessel.moles.get("H2O") ?? 0) + defaultWaterMl / 18.015);
        vessel.volumeL += defaultWaterMl / 1000;
      }
    }
    engine.addReagentWithThermalEffect(vessel, substanceId, moles);
    // 差分基线取在"试剂已投入、Tick 尚未推进"的时刻：投料本身是操作输入，
    // 不是化学反应产物；这样首 Tick 内即完全消耗的固体/离子也会如实出现在"被消耗"一侧。
    const before = captureSnapshot(vessel);
    get().tick(vesselId, 1);
    const capacityMl = getApparatusDef(get().vesselMeta[vesselId]?.apparatusId ?? "beaker").capacityMl || 250;
    const fillRatio = Math.max(0, Math.min(1, (vessel.volumeL * 1000) / capacityMl));
    labAudioEngine.playPourWater(vesselId, fillRatio);
    const massG = moles * (substance?.molarMass ?? 0);
    const action = `加入 ${massG.toFixed(2)}g（${moles.toFixed(4)}mol）${substance?.nameZh ?? substanceId}`;
    recordTransformation(set, get, vesselId, before, action);
    const name = get().vesselMeta[vesselId]?.name ?? vesselId;
    log(set, vesselId, `向「${name}」${action}（溶解态）`);
  },

  addDistilledWater: (vesselId, mL) => {
    const { vessels } = get();
    const vessel = vessels[vesselId];
    if (!vessel || mL <= 0) return;
    const before = captureSnapshot(vessel);
    const molesWater = mL / 18.015; // 1mL蒸馏水≈1g，除以水的摩尔质量
    const key = "H2O";
    vessel.moles.set(key, (vessel.moles.get(key) ?? 0) + molesWater);
    vessel.volumeL += mL / 1000;
    get().tick(vesselId, 1);
    const capacityMl = getApparatusDef(get().vesselMeta[vesselId]?.apparatusId ?? "beaker").capacityMl || 250;
    const fillRatio = Math.max(0, Math.min(1, (vessel.volumeL * 1000) / capacityMl));
    labAudioEngine.playPourWater(vesselId, fillRatio);
    const action = `加入蒸馏水 ${mL}mL`;
    recordTransformation(set, get, vesselId, before, action);
    const name = get().vesselMeta[vesselId]?.name ?? vesselId;
    log(set, vesselId, `向「${name}」${action}`);
  },

  clearVessel: (vesselId) => {
    const { vessels } = get();
    const vessel = vessels[vesselId];
    if (!vessel) return;
    const before = captureSnapshot(vessel);
    vessel.moles = new Map();
    vessel.volumeL = 0;
    vessel.temperatureK = 298.15;
    vessel.pressureAtm = 1.0;
    vessel.layers = [];
    recordTransformation(set, get, vesselId, before, "一键清空/清洗容器");
    const name = get().vesselMeta[vesselId]?.name ?? vesselId;
    log(set, vesselId, `清空并清洗了「${name}」`);
    set((s) => ({ vessels: { ...s.vessels, [vesselId]: cloneVessel(vessel) }, version: s.version + 1 }));
  },

  addReagentSolid: (vesselId, substanceId, moles) => {
    const { engine, vessels } = get();
    const vessel = vessels[vesselId];
    if (!vessel || moles <= 0) return;
    const substance = SUBSTANCES_V2[substanceId];
    engine.addSolidReagent(vessel, substanceId, moles);
    const before = captureSnapshot(vessel);
    get().tick(vesselId, 1);
    const isGranular = substance?.category === "metal" || (substance?.density ?? 0) > 3;
    if (isGranular) labAudioEngine.playGranularDrop(vesselId, vessel.volumeL > 0.01);
    else labAudioEngine.playPowderPour(vesselId);
    const massG = moles * (substance?.molarMass ?? 0);
    const action = `投入固体 ${massG.toFixed(2)}g（${moles.toFixed(4)}mol）${substance?.nameZh ?? substanceId}`;
    recordTransformation(set, get, vesselId, before, action);
    const name = get().vesselMeta[vesselId]?.name ?? vesselId;
    log(set, vesselId, `向「${name}」${action}（未溶解）`);
  },

  // 倾倒转移：把 fromId 容器中按比例 fraction(0~1) 的内容物倒入 toId 容器（模拟倾倒/分液转移）。
  pourVessel: (fromId, toId, fraction) => {
    const { vessels } = get();
    const from = vessels[fromId];
    const to = vessels[toId];
    if (!from || !to || fraction <= 0) return;
    const f = Math.min(1, fraction);
    const beforeTo = captureSnapshot(to);
    for (const [key, n] of Array.from(from.moles.entries())) {
      const moved = n * f;
      if (moved <= 0) continue;
      from.moles.set(key, n - moved);
      to.moles.set(key, (to.moles.get(key) ?? 0) + moved);
    }
    const movedVolume = from.volumeL * f;
    to.volumeL += movedVolume;
    from.volumeL = Math.max(from.volumeL - movedVolume, 1e-6);
    const toCapacityMl = getApparatusDef(get().vesselMeta[toId]?.apparatusId ?? "beaker").capacityMl || 250;
    const toFillRatio = Math.max(0, Math.min(1, (to.volumeL * 1000) / toCapacityMl));
    labAudioEngine.playPourWater(toId, toFillRatio);
    get().tick(toId, 1);
    get().tick(fromId, 1);
    const names = get().vesselMeta;
    const action = `从「${names[fromId]?.name ?? fromId}」倾倒转移 ${(f * 100).toFixed(0)}% 的内容物`;
    recordTransformation(set, get, toId, beforeTo, action);
    log(set, toId, `把「${names[fromId]?.name ?? fromId}」中 ${(f * 100).toFixed(0)}% 的内容物倾倒转移到「${names[toId]?.name ?? toId}」`);
  },

  setHeaterPower: (vesselId, watts) => {
    const vessel = get().vessels[vesselId];
    const before = vessel ? captureSnapshot(vessel) : null;
    set((s) => {
      const v = s.vessels[vesselId];
      if (!v) return {};
      v.heatInputRateW = watts;
      return { vessels: { ...s.vessels, [vesselId]: cloneVessel(v) }, version: s.version + 1 };
    });
    log(set, vesselId, `设置加热/制冷功率为 ${watts} W`);
    if (before) recordTransformation(set, get, vesselId, before, `设置加热/制冷功率为 ${watts} W`);
  },

  toggleIgnition: (vesselId, on) => {
    set((s) => {
      const vessel = s.vessels[vesselId];
      if (!vessel) return {};
      vessel.uvOrSparkActive = on ?? !vessel.uvOrSparkActive;
      return { vessels: { ...s.vessels, [vesselId]: cloneVessel(vessel) }, version: s.version + 1 };
    });
    log(set, vesselId, `切换点火源(本生灯/电火花/紫外灯)状态`);
  },

  setVoltage: (vesselId, volts) => {
    set((s) => {
      const vessel = s.vessels[vesselId];
      if (!vessel) return {};
      vessel.appliedVoltage = volts > 0 ? volts : undefined;
      return { vessels: { ...s.vessels, [vesselId]: cloneVessel(vessel) }, version: s.version + 1 };
    });
    log(set, vesselId, `设置直流电源电压为 ${volts} V`);
  },

  setElectrodeMaterial: (vesselId, anode, cathode) => {
    set((s) => {
      const vessel = s.vessels[vesselId];
      if (!vessel) return {};
      vessel.electrodeMaterial = { anode, cathode };
      return { vessels: { ...s.vessels, [vesselId]: cloneVessel(vessel) }, version: s.version + 1 };
    });
  },

  toggleSealed: (vesselId, on) => {
    set((s) => {
      const vessel = s.vessels[vesselId];
      if (!vessel) return {};
      vessel.isSealed = on ?? !vessel.isSealed;
      return { vessels: { ...s.vessels, [vesselId]: cloneVessel(vessel) }, version: s.version + 1 };
    });
    log(set, vesselId, `切换容器密闭状态`);
  },

  toggleVentilation: (vesselId, on) => {
    set((s) => {
      const vessel = s.vessels[vesselId];
      if (!vessel) return {};
      vessel.ventilationActive = on ?? !vessel.ventilationActive;
      return { vessels: { ...s.vessels, [vesselId]: cloneVessel(vessel) }, version: s.version + 1 };
    });
  },

  toggleRunning: (vesselId, on) => {
    set((s) => ({ running: { ...s.running, [vesselId]: on ?? !s.running[vesselId] } }));
  },

  tick: (vesselId, dtSeconds) => {
    const { engine, vessels, tSeconds } = get();
    const vessel = vessels[vesselId];
    if (!vessel) return;
    const nextT = (tSeconds[vesselId] ?? 0) + dtSeconds;
    const result = engine.tick(vessel, dtSeconds, nextT);
    set((s) => {
      const prevEvents = s.eventLog[vesselId] ?? [];
      const prevIncidents = s.incidentLog[vesselId] ?? [];
      return {
        vessels: { ...s.vessels, [vesselId]: cloneVessel(vessel) },
        tSeconds: { ...s.tSeconds, [vesselId]: nextT },
        eventLog: {
          ...s.eventLog,
          [vesselId]: [...result.events, ...prevEvents].slice(0, MAX_LOG),
        },
        incidentLog: {
          ...s.incidentLog,
          [vesselId]: [...result.incidents, ...prevIncidents].slice(0, MAX_LOG),
        },
        systemClassification: { ...s.systemClassification, [vesselId]: classifyVesselSystem(vessel) },
        version: s.version + 1,
      };
    });
    if (result.incidents.length > 0) {
      for (const inc of result.incidents) log(set, vesselId, `⚠ 安全事故：${inc.description}`);
      if (result.incidents.some((inc) => inc.severity >= 3)) labAudioEngine.playGlassCrackAndAlert(vesselId);
    }
  },

  tickAll: (dtSeconds) => {
    const { vesselOrder, running, vesselMeta, connections, previousTemperatureK } = get();
    for (const id of vesselOrder) {
      if (running[id]) get().tick(id, dtSeconds);
    }
    // 跨容器传质：在所有单容器 Tick 结算完之后，按装置拓扑图做一次导管/滴加/盐桥传质。
    if (connections.length > 0) {
      const latestVessels = get().vessels;
      const vesselApparatusIds: Record<string, string> = {};
      for (const id of vesselOrder) vesselApparatusIds[id] = vesselMeta[id]?.apparatusId ?? "beaker";
      const tSeconds = get().tSeconds[vesselOrder[0]] ?? 0;
      const result = transportSolverTick(latestVessels, vesselApparatusIds, connections, previousTemperatureK, dtSeconds, tSeconds);
      const changed = result.events.length > 0 || result.incidents.length > 0 || connections.length > 0;
      if (changed) {
        set((s) => {
          const eventLog = { ...s.eventLog };
          const incidentLog = { ...s.incidentLog };
          for (const conn of connections) {
            if (result.events.length > 0) eventLog[conn.toVesselId] = [...result.events, ...(eventLog[conn.toVesselId] ?? [])].slice(0, MAX_LOG);
            if (result.incidents.length > 0) {
              incidentLog[conn.fromVesselId] = [...result.incidents, ...(incidentLog[conn.fromVesselId] ?? [])].slice(0, MAX_LOG);
              labAudioEngine.playGlassCrackAndAlert(conn.fromVesselId);
            }
          }
          const nextVessels = { ...s.vessels };
          for (const id of vesselOrder) {
            if (latestVessels[id]) nextVessels[id] = cloneVessel(latestVessels[id]);
          }
          return { eventLog, incidentLog, vessels: nextVessels, version: s.version + 1 };
        });
      }
    }
    const nextPrevTemps: Record<string, number> = {};
    for (const id of vesselOrder) nextPrevTemps[id] = get().vessels[id]?.temperatureK ?? 298.15;
    set({ previousTemperatureK: nextPrevTemps });
  },

  clearNotebook: () => set({ notebook: [] }),
}));

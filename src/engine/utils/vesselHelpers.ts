// src/engine/utils/vesselHelpers.ts
// Vessel 状态的通用读写辅助函数。约定：
//   - moles 中以物质/离子 id 为 key 表示"溶解态/气态主体"
//   - `${substanceId}(s)` 表示该物质的未溶解固体(沉淀/过量投料)
//   - `${substanceId}(g)` 表示该物质已逸出到容器顶部气相的量
import type { Vessel } from "../../types/chemistry";

export function solidKey(substanceId: string): string {
  return `${substanceId}(s)`;
}

export function gasKey(substanceId: string): string {
  return `${substanceId}(g)`;
}

export function getMoles(vessel: Vessel, key: string): number {
  return vessel.moles.get(key) ?? 0;
}

export function addMoles(vessel: Vessel, key: string, delta: number): void {
  const current = vessel.moles.get(key) ?? 0;
  const next = current + delta;
  if (next <= 1e-15) {
    vessel.moles.delete(key);
  } else {
    vessel.moles.set(key, next);
  }
}

export function setMoles(vessel: Vessel, key: string, value: number): void {
  if (value <= 1e-15) {
    vessel.moles.delete(key);
  } else {
    vessel.moles.set(key, value);
  }
}

/** 浓度 mol/L，基于容器液相总体积 */
export function getConcentration(vessel: Vessel, key: string): number {
  if (vessel.volumeL <= 0) return 0;
  return getMoles(vessel, key) / vessel.volumeL;
}

export function totalDissolvedMoles(vessel: Vessel): number {
  let total = 0;
  for (const [key, n] of vessel.moles.entries()) {
    if (!key.endsWith("(s)") && !key.endsWith("(g)")) total += n;
  }
  return total;
}

/** 创建一个全新的空容器 */
export function createVessel(id: string, initialTemperatureC = 25, volumeL = 1.0): Vessel {
  return {
    id,
    moles: new Map(),
    temperatureK: initialTemperatureC + 273.15,
    pressureAtm: 1.0,
    layers: [],
    volumeL,
    isSealed: false,
    history: [],
  };
}

export function cloneVessel(vessel: Vessel): Vessel {
  return {
    ...vessel,
    moles: new Map(vessel.moles),
    layers: vessel.layers.map((l) => ({ ...l, moles: new Map(l.moles) })),
    history: [...vessel.history],
  };
}

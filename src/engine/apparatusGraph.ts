// src/engine/apparatusGraph.ts
// 装置连接拓扑：记录器皿之间的导管/重力滴加/盐桥连接。
// 本版先实现数据结构 + 查询/增删 API；拖拽贝塞尔曲线绘制在 ConnectionOverlay.tsx 里，
// 真正的跨容器传质结算在 src/engine/solvers/transportSolver.ts。
export type ConnectionKind = "gas_tube" | "liquid_drip" | "salt_bridge" | "electrode_wire";

export interface ApparatusConnection {
  id: string;
  kind: ConnectionKind;
  fromVesselId: string;
  fromPortId: string;
  toVesselId: string;
  toPortId: string;
  /** 仅 liquid_drip 有意义：活塞开度 0~100（滴定管/分液漏斗） */
  valveOpenPercent: number;
  /** 仅 liquid_drip 有意义："drop"=单滴0.05mL模式，"stream"=连续滴流模式 */
  dripMode: "drop" | "stream";
}

let connectionCounter = 0;

export function createConnection(
  kind: ConnectionKind,
  fromVesselId: string,
  fromPortId: string,
  toVesselId: string,
  toPortId: string
): ApparatusConnection {
  connectionCounter += 1;
  return {
    id: `conn-${connectionCounter}`,
    kind,
    fromVesselId,
    fromPortId,
    toVesselId,
    toPortId,
    valveOpenPercent: kind === "liquid_drip" ? 0 : 100,
    dripMode: "drop",
  };
}

export function connectionsFrom(connections: ApparatusConnection[], vesselId: string): ApparatusConnection[] {
  return connections.filter((c) => c.fromVesselId === vesselId);
}

export function connectionsTo(connections: ApparatusConnection[], vesselId: string): ApparatusConnection[] {
  return connections.filter((c) => c.toVesselId === vesselId);
}

export function connectionsOf(connections: ApparatusConnection[], vesselId: string): ApparatusConnection[] {
  return connections.filter((c) => c.fromVesselId === vesselId || c.toVesselId === vesselId);
}

export function removeConnectionsOfVessel(connections: ApparatusConnection[], vesselId: string): ApparatusConnection[] {
  return connections.filter((c) => c.fromVesselId !== vesselId && c.toVesselId !== vesselId);
}

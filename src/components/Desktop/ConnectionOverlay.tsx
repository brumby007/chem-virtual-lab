// src/components/Desktop/ConnectionOverlay.tsx
// 在桌面上用 SVG 绘制已建立的装置连接（导管/滴加）。
// 本版连接的创建走"点选式"表单（见 ConnectionCreator.tsx），不是拖拽贝塞尔手柄；
// 但连线本身仍然按真实两端口位置，用二次贝塞尔曲线画出自然垂坠感。
import React, { useState } from "react";
import { useLabStore } from "../../store/labStore";
import { getApparatusDef } from "../../data/apparatusDefinitions";
import type { ConnectionKind } from "../../engine/apparatusGraph";

const KIND_COLOR: Record<ConnectionKind, string> = {
  gas_tube: "#7aa2ff",
  liquid_drip: "#39d6c4",
  salt_bridge: "#ffb547",
  electrode_wire: "#ff5d6c",
};
const KIND_LABEL: Record<ConnectionKind, string> = {
  gas_tube: "导气管",
  liquid_drip: "滴加管",
  salt_bridge: "盐桥",
  electrode_wire: "导线",
};

function portAnchor(x: number, y: number, scale: number, portYFraction: number): { px: number; py: number } {
  const cardWidth = 190 * scale;
  const cardHeight = 230 * scale; // 粗略估计卡片可视高度，仅用于连线锚点
  return { px: x + cardWidth / 2, py: y + 30 * scale + portYFraction * (cardHeight - 60 * scale) };
}

export default function ConnectionOverlay() {
  const connections = useLabStore((s) => s.connections);
  const vesselMeta = useLabStore((s) => s.vesselMeta);
  const removeConnection = useLabStore((s) => s.removeConnection);
  const setValveOpenPercent = useLabStore((s) => s.setValveOpenPercent);
  const setDripMode = useLabStore((s) => s.setDripMode);
  const [activeConnId, setActiveConnId] = useState<string | null>(null);

  return (
    <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 3 }}>
      {connections.map((conn) => {
        const fromMeta = vesselMeta[conn.fromVesselId];
        const toMeta = vesselMeta[conn.toVesselId];
        if (!fromMeta || !toMeta) return null;
        const fromDef = getApparatusDef(fromMeta.apparatusId);
        const toDef = getApparatusDef(toMeta.apparatusId);
        const fromPort = fromDef.ports.find((p) => p.id === conn.fromPortId) ?? fromDef.ports[0];
        const toPort = toDef.ports.find((p) => p.id === conn.toPortId) ?? toDef.ports[0];
        const a = portAnchor(fromMeta.x, fromMeta.y, fromMeta.scale, fromPort?.yFraction ?? 0);
        const b = portAnchor(toMeta.x, toMeta.y, toMeta.scale, toPort?.yFraction ?? 0);
        const midX = (a.px + b.px) / 2;
        const sag = Math.min(60, Math.abs(a.px - b.px) * 0.25 + 20); // 自然垂坠感：中点下沉
        const midY = Math.max(a.py, b.py) + sag;
        const path = `M ${a.px},${a.py} Q ${midX},${midY} ${b.px},${b.py}`;
        const color = KIND_COLOR[conn.kind];
        return (
          <g key={conn.id}>
            <path d={path} stroke={color} strokeWidth={4} fill="none" opacity={0.8} />
            {/* 两端黑色胶塞密封 */}
            <circle cx={a.px} cy={a.py} r={5} fill="#111" />
            <circle cx={b.px} cy={b.py} r={5} fill="#111" />
            <g
              style={{ pointerEvents: "auto", cursor: "pointer" }}
              onClick={() => setActiveConnId(activeConnId === conn.id ? null : conn.id)}
            >
              <circle cx={midX} cy={midY} r={9} fill="#1a2230" stroke={color} strokeWidth={2} />
              <text x={midX} y={midY + 3} fontSize={8} textAnchor="middle" fill={color}>{KIND_LABEL[conn.kind][0]}</text>
            </g>
            {activeConnId === conn.id && (
              <foreignObject x={midX - 70} y={midY + 12} width={140} height={conn.kind === "liquid_drip" ? 100 : 50} style={{ pointerEvents: "auto" }}>
                <div style={{ background: "#1a2230", border: `1px solid ${color}`, borderRadius: 8, padding: 6, fontSize: 10, color: "#eaf0fa" }}>
                  <div style={{ marginBottom: 4 }}>{KIND_LABEL[conn.kind]}：{fromMeta.name} → {toMeta.name}</div>
                  {conn.kind === "liquid_drip" && (
                    <>
                      <div>
                        <input
                          type="range" min={0} max={100} value={conn.valveOpenPercent}
                          onChange={(e) => setValveOpenPercent(conn.id, parseFloat(e.target.value))}
                          style={{ width: "100%" }}
                        />
                        活塞开度 {conn.valveOpenPercent}%
                      </div>
                      <div style={{ display: "flex", gap: 4, marginTop: 4 }}>
                        <button className="toggle-btn" style={{ fontSize: 9, flex: 1 }} onClick={() => setDripMode(conn.id, "drop")}>单滴</button>
                        <button className="toggle-btn" style={{ fontSize: 9, flex: 1 }} onClick={() => setDripMode(conn.id, "stream")}>连续</button>
                      </div>
                    </>
                  )}
                  <button className="toggle-btn" style={{ fontSize: 9, marginTop: 4, width: "100%" }} onClick={() => { removeConnection(conn.id); setActiveConnId(null); }}>
                    断开连接
                  </button>
                </div>
              </foreignObject>
            )}
          </g>
        );
      })}
    </svg>
  );
}

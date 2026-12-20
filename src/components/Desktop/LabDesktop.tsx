// src/components/Desktop/LabDesktop.tsx
// 中央实验桌面：自由摆放多件器皿，支持拖动、缩放、删除；
// 需要铁架台的器皿（圆底烧瓶/滴定管/分液漏斗/冷凝管/过滤漏斗）自动在身后画支撑。
import React, { useRef, useState } from "react";
import { useLabStore } from "../../store/labStore";
import { getApparatusDef } from "../../data/apparatusDefinitions";
import VesselView from "./VesselView";
import InstrumentBar from "./InstrumentBar";
import TransformationToast from "./TransformationToast";
import ConnectionOverlay from "./ConnectionOverlay";
import ConnectionCreator from "./ConnectionCreator";

function RetortStand({ scale }: { scale: number }) {
  // 简化的铁架台+铁夹：一根竖直立杆 + 一个横向铁夹，画在器皿卡片正后方。
  return (
    <svg
      width={220 * scale}
      height={280 * scale}
      viewBox="0 0 220 280"
      style={{ position: "absolute", left: -20 * scale, top: -30 * scale, zIndex: -1, pointerEvents: "none" }}
    >
      <rect x="100" y="0" width="6" height="260" fill="#4a5568" />
      <rect x="40" y="258" width="130" height="10" fill="#4a5568" rx="2" />
      <rect x="70" y="70" width="60" height="10" fill="#8a94a8" rx="2" />
      <rect x="95" y="55" width="10" height="40" fill="#8a94a8" rx="2" />
    </svg>
  );
}

export default function LabDesktop() {
  const vesselOrder = useLabStore((s) => s.vesselOrder);
  const vessels = useLabStore((s) => s.vessels);
  const vesselMeta = useLabStore((s) => s.vesselMeta);
  const selectedVesselId = useLabStore((s) => s.selectedVesselId);
  const selectVessel = useLabStore((s) => s.selectVessel);
  const removeVessel = useLabStore((s) => s.removeVessel);
  const running = useLabStore((s) => s.running);
  const toggleRunning = useLabStore((s) => s.toggleRunning);
  const setVesselPosition = useLabStore((s) => s.setVesselPosition);
  const setVesselScale = useLabStore((s) => s.setVesselScale);

  const dragRef = useRef<{ id: string; offsetX: number; offsetY: number } | null>(null);
  const [, forceRerender] = useState(0);

  const onPointerDownDrag = (e: React.PointerEvent, id: string) => {
    const meta = vesselMeta[id];
    if (!meta) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    dragRef.current = { id, offsetX: e.clientX - meta.x, offsetY: e.clientY - meta.y };
    selectVessel(id);
  };
  const onPointerMoveDrag = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    setVesselPosition(d.id, Math.max(0, e.clientX - d.offsetX), Math.max(0, e.clientY - d.offsetY));
  };
  const onPointerUpDrag = () => {
    dragRef.current = null;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div style={{ padding: "6px 10px", borderBottom: "1px solid #2c3850", display: "flex", gap: 8 }}>
        <ConnectionCreator />
      </div>
      <div
        className="desktop"
        style={{ flex: 1, position: "relative", display: "block" }}
        onPointerMove={onPointerMoveDrag}
        onPointerUp={onPointerUpDrag}
      >
        <ConnectionOverlay />
        {vesselOrder.map((id) => {
          const meta = vesselMeta[id];
          if (!meta) return null;
          const def = getApparatusDef(meta.apparatusId);
          return (
            <div
              key={id}
              style={{
                position: "absolute",
                left: meta.x,
                top: meta.y,
                width: 190 * meta.scale,
                zIndex: id === selectedVesselId ? 5 : 1,
              }}
              onClick={() => selectVessel(id)}
            >
              {def.needsStand && <RetortStand scale={meta.scale} />}
              <div className={`vessel-slot ${id === selectedVesselId ? "selected" : ""}`} style={{ position: "relative", width: "100%" }}>
                <div
                  className="vessel-name"
                  style={{ cursor: "grab" }}
                  onPointerDown={(e) => onPointerDownDrag(e, id)}
                >
                  <span>{meta.name}</span>
                  <span style={{ display: "flex", gap: 6 }}>
                    <span
                      title="暂停/继续该容器的反应推进"
                      onClick={(e) => { e.stopPropagation(); toggleRunning(id); }}
                      style={{ cursor: "pointer" }}
                    >
                      {running[id] ? "⏸" : "▶"}
                    </span>
                    <span
                      title="移除容器"
                      onClick={(e) => { e.stopPropagation(); removeVessel(id); }}
                      style={{ cursor: "pointer", color: "#ff5d6c" }}
                    >
                      ✕
                    </span>
                  </span>
                </div>
                <TransformationToast vesselId={id} />
                <VesselView vesselId={id} vessel={vessels[id]} />
                <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 4 }}>
                  <span style={{ fontSize: 9, color: "#6b7a93" }}>缩放</span>
                  <input
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.1}
                    value={meta.scale}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => setVesselScale(id, parseFloat(e.target.value))}
                    style={{ flex: 1, height: 14 }}
                  />
                </div>
              </div>
            </div>
          );
        })}
        {vesselOrder.length === 0 && (
          <div className="empty-hint">从左侧「器皿库」标签页点击任意器皿，即可摆放到这里</div>
        )}
      </div>
      {selectedVesselId && vessels[selectedVesselId] && <InstrumentBar vesselId={selectedVesselId} />}
    </div>
  );
}

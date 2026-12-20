// src/components/Desktop/VesselView.tsx
// 容器可视化：薄封装层 —— 顶部常驻「体系状态胶囊」+ Canvas 动画层
// （经由 visualStateAdapter 把引擎状态映射为连续视觉参数后驱动对象池粒子系统，
//  并联动右侧"烧杯成分透视"面板的悬停高亮）。
import React from "react";
import type { Vessel } from "../../types/chemistry";
import { kelvinToCelsius } from "../../engine/utils/math";
import VesselCanvasLayer from "../../render/VesselCanvasLayer";
import { useLabStore } from "../../store/labStore";
import { getApparatusDef } from "../../data/apparatusDefinitions";

export default function VesselView({ vesselId, vessel }: { vesselId: string; vessel: Vessel }) {
  const addDistilledWater = useLabStore((s) => s.addDistilledWater);
  const clearVessel = useLabStore((s) => s.clearVessel);
  const tempC = kelvinToCelsius(vessel.temperatureK);
  const lastPH = vessel.history.length > 0 ? vessel.history[vessel.history.length - 1].pH : undefined;
  const classification = useLabStore((s) => s.systemClassification[vesselId]);
  const highlightZone = useLabStore((s) => (s.highlightZone?.vesselId === vesselId ? s.highlightZone.zone : null));
  const apparatusId = useLabStore((s) => s.vesselMeta[vesselId]?.apparatusId ?? "beaker");
  const def = getApparatusDef(apparatusId);

  return (
    <div>
      <div
        style={{
          fontSize: 10,
          background: "rgba(57,214,196,0.12)",
          border: "1px solid rgba(57,214,196,0.35)",
          borderRadius: 999,
          padding: "2px 8px",
          marginBottom: 4,
          color: "#39d6c4",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
        title={classification?.explanation}
      >
        [{def.chemistryCapable ? (classification?.name ?? "均一真溶液") : def.nameZh}] {tempC.toFixed(1)}°C{lastPH !== undefined ? ` | pH ${lastPH.toFixed(1)}` : ""}
      </div>
      {def.chemistryCapable && (
        <div style={{ display: "flex", gap: 3, marginBottom: 4, flexWrap: "wrap" }}>
          {[50, 100, 200].map((mL) => (
            <button
              key={mL}
              className="toggle-btn"
              style={{ fontSize: 9, padding: "1px 5px" }}
              onClick={() => addDistilledWater(vesselId, mL)}
              title={`一键加入 ${mL}mL 蒸馏水`}
            >
              💧{mL}mL
            </button>
          ))}
          <button className="toggle-btn" style={{ fontSize: 9, padding: "1px 5px" }} onClick={() => clearVessel(vesselId)} title="清空并清洗容器">
            🧹清空
          </button>
        </div>
      )}
      <VesselCanvasLayer vessel={vessel} apparatusId={apparatusId} highlightZone={highlightZone as any} />
      <div className="vessel-meta">
        <span>{tempC.toFixed(1)}°C</span>
        <span>{vessel.pressureAtm.toFixed(2)} atm</span>
        {lastPH !== undefined && <span>pH {lastPH.toFixed(2)}</span>}
      </div>
    </div>
  );
}

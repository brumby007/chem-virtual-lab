// src/components/Analysis/AnalysisPanel.tsx
// 右侧专业级实时分析仪面板：反应流 / 图表 / 微观模式 / 焰色反应 / 气体检验 五个标签页。
import React, { useState } from "react";
import { useLabStore } from "../../store/labStore";
import EquationStream from "./EquationStream";
import ChartsTab from "./ChartsTab";
import FlameTest from "./FlameTest";
import GasTestStrips from "./GasTestStrips";
import MicroscopicModal from "./MicroscopicModal";
import VesselInspector from "./VesselInspector";
import EvolutionTimeline from "./EvolutionTimeline";

const TABS = [
  { key: "inspector", label: "成分透视" },
  { key: "timeline", label: "演化时间线" },
  { key: "stream", label: "反应流" },
  { key: "charts", label: "图表" },
  { key: "flame", label: "焰色" },
  { key: "gas", label: "气体检验" },
] as const;

export default function AnalysisPanel() {
  const selectedVesselId = useLabStore((s) => s.selectedVesselId);
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("inspector");
  const [showMicro, setShowMicro] = useState(false);

  if (!selectedVesselId) {
    return <div className="panel right empty-hint">在中央实验桌面新建一个容器开始实验</div>;
  }

  return (
    <div className="panel right" style={{ display: "flex", flexDirection: "column" }}>
      <div className="panel-section" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h3 style={{ margin: 0 }}>实时分析仪</h3>
        <button className="toggle-btn" onClick={() => setShowMicro(true)}>微观模式</button>
      </div>
      <div className="tabs">
        {TABS.map((t) => (
          <div key={t.key} className={`tab ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </div>
        ))}
      </div>
      <div style={{ flex: 1, overflow: "auto" }}>
        {tab === "inspector" && <VesselInspector vesselId={selectedVesselId} />}
        {tab === "timeline" && <EvolutionTimeline vesselId={selectedVesselId} />}
        {tab === "stream" && <EquationStream vesselId={selectedVesselId} />}
        {tab === "charts" && <ChartsTab vesselId={selectedVesselId} />}
        {tab === "flame" && <FlameTest vesselId={selectedVesselId} />}
        {tab === "gas" && <GasTestStrips vesselId={selectedVesselId} />}
      </div>
      {showMicro && <MicroscopicModal vesselId={selectedVesselId} onClose={() => setShowMicro(false)} />}
    </div>
  );
}

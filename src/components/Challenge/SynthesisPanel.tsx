// src/components/Challenge/SynthesisPanel.tsx
// 合成与提纯工厂：发布真实合成目标，对选中容器实时评估产率/纯度是否达标。
import React, { useState } from "react";
import { SYNTHESIS_GOALS, evaluateSynthesisGoal, computeGalvanicForGoal } from "../../store/challengeStore";
import { useLabStore } from "../../store/labStore";

const ELECTRODE_OPTIONS = ["Pt", "Cu", "Zn", "Ag", "Fe"];

export default function SynthesisPanel() {
  const selectedVesselId = useLabStore((s) => s.selectedVesselId);
  const vessel = useLabStore((s) => (selectedVesselId ? s.vessels[selectedVesselId] : undefined));
  const vesselMeta = useLabStore((s) => s.vesselMeta);
  const [activeGoal, setActiveGoal] = useState<string | null>(null);
  const [evalTick, setEvalTick] = useState(0);
  const [anode, setAnode] = useState("Zn");
  const [cathode, setCathode] = useState("Cu");

  return (
    <div style={{ padding: 10 }}>
      <div style={{ fontSize: 12, color: "#a8b6cc", marginBottom: 10, lineHeight: 1.6 }}>
        选择一个目标，在中央实验桌面上(对当前选中的容器「{selectedVesselId ? vesselMeta[selectedVesselId]?.name : "未选择"}」)完成合成，
        然后点击"检测当前产物"查看系统实时评估的产率/纯度。
      </div>
      {SYNTHESIS_GOALS.map((g) => (
        <div
          key={g.id}
          className="reagent-card"
          style={{ cursor: "pointer", borderColor: activeGoal === g.id ? "#39d6c4" : undefined }}
          onClick={() => setActiveGoal(g.id)}
        >
          <div className="name-zh">{g.title}</div>
          <div className="meta" style={{ whiteSpace: "pre-wrap" }}>{g.description}</div>
        </div>
      ))}

      {activeGoal === "galvanic_cell" ? (
        <div style={{ marginTop: 10 }}>
          <div className="field-row">
            <label>负极(更活泼金属)</label>
            <select value={anode} onChange={(e) => setAnode(e.target.value)}>
              {ELECTRODE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          <div className="field-row">
            <label>正极</label>
            <select value={cathode} onChange={(e) => setCathode(e.target.value)}>
              {ELECTRODE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          {(() => {
            const r = computeGalvanicForGoal(anode, cathode);
            return (
              <div style={{ fontSize: 12, marginTop: 8, color: r.voltage >= 2.0 ? "#52e08a" : "#ffb547" }}>
                {r.detail}
                <br />
                {r.voltage >= 2.0 ? "✓ 达成目标！" : "尚未达到 2.0V，换一组电极试试"}
              </div>
            );
          })()}
        </div>
      ) : activeGoal ? (
        <div style={{ marginTop: 10 }}>
          <button className="btn-primary" onClick={() => { setActiveGoal(activeGoal); setEvalTick((n) => n + 1); }}>检测当前产物</button>
          {(() => {
            const r = evaluateSynthesisGoal(activeGoal, vessel);
            void evalTick;
            return (
              <div style={{ fontSize: 12, marginTop: 8, color: r.pass ? "#52e08a" : "#a8b6cc" }}>
                {r.pass ? "✓ 已达成目标！ " : ""}{r.detail}
              </div>
            );
          })()}
        </div>
      ) : null}
    </div>
  );
}

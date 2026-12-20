// src/App.tsx
import React, { useEffect, useRef, useState } from "react";
import LeftPanelTabs from "./components/LeftPanelTabs";
import LabDesktop from "./components/Desktop/LabDesktop";
import AnalysisPanel from "./components/Analysis/AnalysisPanel";
import { useLabStore } from "./store/labStore";
import { useLabAudioSync } from "./audio/useLabAudioSync";
import { labAudioEngine } from "./audio/LabAudioEngine";
import SoundTestPanel from "./audio/SoundTestPanel";
import { PRESETS } from "./engine/presets";
import { SUBSTANCES_V2 } from "./data/substances/merged";

export default function App() {
  const addVessel = useLabStore((s) => s.addVessel);
  const tickAll = useLabStore((s) => s.tickAll);
  const vesselOrder = useLabStore((s) => s.vesselOrder);
  const initialized = useRef(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.8);

  useLabAudioSync();

  useEffect(() => {
    if (!initialized.current && vesselOrder.length === 0) {
      initialized.current = true;
      addVessel("烧杯 #1");
    }
  }, [addVessel, vesselOrder.length]);

  useEffect(() => {
    const interval = setInterval(() => tickAll(1), 800); // 真实 800ms ≈ 模拟 1 秒
    return () => clearInterval(interval);
  }, [tickAll]);

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    labAudioEngine.setMuted(next);
  };

  return (
    <div className="app-shell">
      <div className="app-header">
        <span className="title">⚗ 高自由度计算化学虚拟实验室</span>
        <span style={{ fontSize: 11, color: "#6b7a93" }}>{Object.keys(SUBSTANCES_V2).length} 种真实物质 · 8 大求解器驱动 · 第一性原理计算</span>
        <div style={{ flex: 1 }} />
        <select
          defaultValue=""
          onChange={(e) => {
            const preset = PRESETS.find((p) => p.id === e.target.value);
            if (preset?.implemented) preset.build();
            else if (preset) alert(`「${preset.nameZh}」还未实现，敬请期待下一轮更新`);
            e.target.value = "";
          }}
          style={{ fontSize: 11 }}
        >
          <option value="" disabled>📐 经典装置模板...</option>
          {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.nameZh}</option>)}
        </select>
        <button className={`toggle-btn ${muted ? "" : "on"}`} onClick={toggleMute} title="音效开关">
          {muted ? "🔇 音效已关" : "🔊 音效开启"}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            setVolume(v);
            labAudioEngine.setMasterVolume(v);
          }}
          style={{ width: 90 }}
          title="主音量"
        />
        {import.meta.env.DEV && <SoundTestPanel />}
      </div>
      <LeftPanelTabs />
      <LabDesktop />
      <AnalysisPanel />
    </div>
  );
}

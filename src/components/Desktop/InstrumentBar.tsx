// src/components/Desktop/InstrumentBar.tsx
// 能源与触发装置工具条：磁力加热搅拌器(-196°C~1200°C等效功率)、点火源(本生灯/电火花/紫外)、
// 可调直流电源(0-24V + 电极材质，支持电解/原电池)、密闭开关、虚拟通风橱。
import React from "react";
import { useLabStore } from "../../store/labStore";

const ELECTRODE_OPTIONS = ["Pt", "C_graphite", "Cu", "Zn", "Ag", "Fe"];
const ELECTRODE_LABELS: Record<string, string> = {
  Pt: "铂", C_graphite: "石墨", Cu: "铜", Zn: "锌", Ag: "银", Fe: "铁",
};

export default function InstrumentBar({ vesselId }: { vesselId: string }) {
  const vessel = useLabStore((s) => s.vessels[vesselId]);
  const setHeaterPower = useLabStore((s) => s.setHeaterPower);
  const toggleIgnition = useLabStore((s) => s.toggleIgnition);
  const setVoltage = useLabStore((s) => s.setVoltage);
  const setElectrodeMaterial = useLabStore((s) => s.setElectrodeMaterial);
  const toggleSealed = useLabStore((s) => s.toggleSealed);
  const toggleVentilation = useLabStore((s) => s.toggleVentilation);

  if (!vessel) return null;
  const heaterW = vessel.heatInputRateW ?? 0;
  const voltage = vessel.appliedVoltage ?? 0;
  const anode = vessel.electrodeMaterial?.anode ?? "Pt";
  const cathode = vessel.electrodeMaterial?.cathode ?? "Pt";

  return (
    <div className="instrument-bar">
      <div className="instrument">
        <label>磁力加热搅拌器 (液氮浴 ↔ 马弗炉)</label>
        <input
          type="range"
          min={-500}
          max={2000}
          step={10}
          value={heaterW}
          onChange={(e) => setHeaterPower(vesselId, parseFloat(e.target.value))}
        />
        <span className="value">{heaterW > 0 ? `加热 +${heaterW}W` : heaterW < 0 ? `制冷 ${heaterW}W` : "常温"}</span>
      </div>

      <div className="instrument">
        <label>点火源(本生灯 / 电火花 / 紫外灯)</label>
        <button
          className={`toggle-btn ${vessel.uvOrSparkActive ? "on" : ""}`}
          onClick={() => toggleIgnition(vesselId)}
        >
          {vessel.uvOrSparkActive ? "已点燃/照射" : "未激活"}
        </button>
      </div>

      <div className="instrument">
        <label>直流稳压电源 (0-24V)</label>
        <input
          type="range"
          min={0}
          max={24}
          step={0.5}
          value={voltage}
          onChange={(e) => setVoltage(vesselId, parseFloat(e.target.value))}
        />
        <span className="value">{voltage > 0 ? `${voltage.toFixed(1)} V · 电解模式` : "0 V（可做原电池电压表）"}</span>
      </div>

      <div className="instrument">
        <label>阳极材质</label>
        <select value={anode} onChange={(e) => setElectrodeMaterial(vesselId, e.target.value, cathode)}>
          {ELECTRODE_OPTIONS.map((o) => <option key={o} value={o}>{ELECTRODE_LABELS[o]}</option>)}
        </select>
      </div>
      <div className="instrument">
        <label>阴极材质</label>
        <select value={cathode} onChange={(e) => setElectrodeMaterial(vesselId, anode, e.target.value)}>
          {ELECTRODE_OPTIONS.map((o) => <option key={o} value={o}>{ELECTRODE_LABELS[o]}</option>)}
        </select>
      </div>

      <div className="instrument">
        <label>耐压反应釜(密闭)</label>
        <button className={`toggle-btn ${vessel.isSealed ? "on" : ""}`} onClick={() => toggleSealed(vesselId)}>
          {vessel.isSealed ? "已密闭" : "敞口"}
        </button>
      </div>

      <div className="instrument">
        <label>虚拟通风橱</label>
        <button
          className={`toggle-btn ${vessel.ventilationActive ? "on" : ""}`}
          onClick={() => toggleVentilation(vesselId)}
        >
          {vessel.ventilationActive ? "抽风中" : "关闭"}
        </button>
      </div>
    </div>
  );
}

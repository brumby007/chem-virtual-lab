// src/components/Analysis/EquationStream.tsx
// 实时反应事件流：展示求解器产出的事件日志（含反应热方向着色）与安全事故横幅。
// 说明：引擎目前以数值摩尔守恒驱动反应，尚未内置"自动配平方程式文本生成器"，
// 这里展示的是各求解器产出的结构化反应描述（已含反应类型/量/ΔE 等关键信息），
// 而非严格排版的化学方程式字符串；后续可在此基础上接入方程式格式化层。
import React from "react";
import { useLabStore } from "../../store/labStore";

export default function EquationStream({ vesselId }: { vesselId: string }) {
  const events = useLabStore((s) => s.eventLog[vesselId] ?? []);
  const incidents = useLabStore((s) => s.incidentLog[vesselId] ?? []);
  const vessel = useLabStore((s) => s.vessels[vesselId]);

  return (
    <div style={{ padding: 10 }}>
      {incidents.slice(0, 3).map((inc, i) => (
        <div key={i} className={`incident-banner ${inc.severity >= 4 ? "sev4" : "sev3"}`}>
          ⚠ {inc.description}
        </div>
      ))}

      {vessel && vessel.history.length > 0 && (
        <div style={{ fontSize: 11, color: "#a8b6cc", marginBottom: 8 }}>
          当前 pH = {vessel.history[vessel.history.length - 1].pH?.toFixed(2)} ·
          温度 {(vessel.temperatureK - 273.15).toFixed(1)}°C ·
          压强 {vessel.pressureAtm.toFixed(2)} atm
        </div>
      )}

      {events.length === 0 && <div className="empty-hint">暂无反应事件，试着加入一些试剂吧</div>}
      {events.map((e, i) => {
        const isRedox = e.solver === "redoxElectroSolver";
        const isThermoHint = typeof e.data?.deltaE === "number";
        return (
          <div key={i} className={`equation-line ${isRedox ? "hot" : ""}`}>
            <div style={{ fontSize: 9, color: "#6b7a93", textTransform: "uppercase" }}>{e.solver}</div>
            <div>{e.message}</div>
          </div>
        );
      })}
    </div>
  );
}

// src/components/Analysis/ChartsTab.tsx
// 精密仪器图表：pH-时间、温度-时间、压强-时间曲线（数据来自 vessel.history）。
import React from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from "recharts";
import { useLabStore } from "../../store/labStore";

export default function ChartsTab({ vesselId }: { vesselId: string }) {
  const vessel = useLabStore((s) => s.vessels[vesselId]);
  if (!vessel || vessel.history.length === 0) {
    return <div className="empty-hint">暂无历史数据，反应推进后会自动绘制曲线</div>;
  }
  const data = vessel.history.map((h) => ({
    t: h.tSeconds,
    pH: h.pH ?? null,
    tempC: h.temperatureK - 273.15,
    pressure: h.pressureAtm,
  }));

  return (
    <div className="chart-wrap">
      <div style={{ fontSize: 11, color: "#a8b6cc", marginBottom: 4 }}>pH - 时间</div>
      <ResponsiveContainer width="100%" height={140}>
        <LineChart data={data}>
          <CartesianGrid stroke="#2c3850" strokeDasharray="3 3" />
          <XAxis dataKey="t" stroke="#6b7a93" fontSize={10} label={{ value: "t(s)", position: "insideBottomRight", fontSize: 9, fill: "#6b7a93" }} />
          <YAxis domain={[0, 14]} stroke="#6b7a93" fontSize={10} />
          <Tooltip contentStyle={{ background: "#1a2230", border: "1px solid #2c3850", fontSize: 11 }} />
          <Line type="monotone" dataKey="pH" stroke="#39d6c4" dot={false} strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>

      <div style={{ fontSize: 11, color: "#a8b6cc", margin: "10px 0 4px" }}>温度(°C) - 时间</div>
      <ResponsiveContainer width="100%" height={140}>
        <LineChart data={data}>
          <CartesianGrid stroke="#2c3850" strokeDasharray="3 3" />
          <XAxis dataKey="t" stroke="#6b7a93" fontSize={10} />
          <YAxis stroke="#6b7a93" fontSize={10} />
          <Tooltip contentStyle={{ background: "#1a2230", border: "1px solid #2c3850", fontSize: 11 }} />
          <Line type="monotone" dataKey="tempC" stroke="#ff5d6c" dot={false} strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>

      <div style={{ fontSize: 11, color: "#a8b6cc", margin: "10px 0 4px" }}>压强(atm) - 时间</div>
      <ResponsiveContainer width="100%" height={140}>
        <LineChart data={data}>
          <CartesianGrid stroke="#2c3850" strokeDasharray="3 3" />
          <XAxis dataKey="t" stroke="#6b7a93" fontSize={10} />
          <YAxis stroke="#6b7a93" fontSize={10} />
          <Tooltip contentStyle={{ background: "#1a2230", border: "1px solid #2c3850", fontSize: 11 }} />
          <Line type="monotone" dataKey="pressure" stroke="#7aa2ff" dot={false} strokeWidth={2} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

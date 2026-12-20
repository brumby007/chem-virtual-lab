// src/components/common/SolubilitySparkline.tsx
// 溶解度曲线缩略图（SVG 折线），用于物质百科悬浮卡。
import React from "react";
import type { SolubilityPoint } from "../../types/chemistry";

export default function SolubilitySparkline({ points }: { points: SolubilityPoint[] }) {
  if (!points || points.length < 2) {
    return <div style={{ fontSize: 10, color: "#6b7a93" }}>暂无溶解度曲线数据</div>;
  }
  const w = 220;
  const h = 60;
  const xs = points.map((p) => p.tempC);
  const ys = points.map((p) => p.gPer100gWater);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = 0, yMax = Math.max(...ys) * 1.1;
  const toX = (x: number) => ((x - xMin) / (xMax - xMin || 1)) * (w - 10) + 5;
  const toY = (y: number) => h - 5 - ((y - yMin) / (yMax - yMin || 1)) * (h - 10);
  const path = points
    .slice()
    .sort((a, b) => a.tempC - b.tempC)
    .map((p, i) => `${i === 0 ? "M" : "L"} ${toX(p.tempC).toFixed(1)} ${toY(p.gPer100gWater).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={w} height={h} style={{ display: "block" }}>
      <polyline
        points={points.map((p) => `${toX(p.tempC)},${toY(p.gPer100gWater)}`).join(" ")}
        fill="none"
        stroke="#39d6c4"
        strokeWidth={2}
      />
      {points.map((p, i) => (
        <circle key={i} cx={toX(p.tempC)} cy={toY(p.gPer100gWater)} r={2.5} fill="#7aa2ff" />
      ))}
      <text x={5} y={h - 2} fontSize={8} fill="#6b7a93">{xMin}°C</text>
      <text x={w - 30} y={h - 2} fontSize={8} fill="#6b7a93">{xMax}°C</text>
    </svg>
  );
}

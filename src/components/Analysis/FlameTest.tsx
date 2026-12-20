// src/components/Analysis/FlameTest.tsx
// 铂丝焰色反应仪：取容器内含量最高的"可焰色反应"离子，显示真实发射波长与火焰色彩。
import React from "react";
import { useLabStore } from "../../store/labStore";
import { IONS } from "../../data/ions";
import { rgba } from "../../data/reagentIndex";

export default function FlameTest({ vesselId }: { vesselId: string }) {
  const vessel = useLabStore((s) => s.vessels[vesselId]);
  if (!vessel) return null;

  let best: { ionId: string; moles: number } | null = null;
  for (const [key, n] of vessel.moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    const ion = IONS[key];
    if (!ion?.flameTestColor) continue;
    if (!best || n > best.moles) best = { ionId: key, moles: n };
  }

  const ion = best ? IONS[best.ionId] : null;

  return (
    <div style={{ padding: 10 }}>
      <div style={{ fontSize: 11, color: "#a8b6cc" }}>
        蘸取容器内溶液，置于本生灯火焰中灼烧（钴玻璃可滤去钠的黄光干扰以观察钾紫）
      </div>
      <div
        className="flame-box"
        style={{
          background: ion?.flameTestColor
            ? `radial-gradient(circle, ${rgba(ion.flameTestColor.colorRGB)}, transparent 70%)`
            : undefined,
        }}
      >
        {ion?.flameTestColor
          ? `${ion.nameZh} · ${ion.flameTestColor.wavelengthNm || "~"} nm`
          : "未检测到可焰色反应的离子（Na⁺/K⁺/Ca²⁺/Sr²⁺/Ba²⁺/Li⁺/Cu²⁺等）"}
      </div>
      {ion?.flameTestColor && (
        <div style={{ fontSize: 11, color: "#6b7a93" }}>
          发射波长 {ion.flameTestColor.wavelengthNm} nm，颜色
          <span style={{ color: rgba(ion.flameTestColor.colorRGB), fontWeight: 700 }}> ■ </span>
        </div>
      )}
    </div>
  );
}

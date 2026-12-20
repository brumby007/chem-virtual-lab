// src/components/Desktop/TransformationToast.tsx
// 反应触发浮动弹幕：每当该容器产生新的 TransformationEvent（且确有现象标签），
// 立刻在烧杯上方浮现一条精简卡片，4 秒后渐隐。
import React, { useEffect, useState } from "react";
import { useLabStore } from "../../store/labStore";

export default function TransformationToast({ vesselId }: { vesselId: string }) {
  const latest = useLabStore((s) => s.transformationLog[vesselId]?.[0]);
  const [visible, setVisible] = useState(false);
  const [shownId, setShownId] = useState<string | null>(null);

  useEffect(() => {
    if (!latest) return;
    if (latest.id === shownId) return;
    if (latest.phenomenaTags.length === 0 && latest.produced.length === 0 && latest.consumed.length === 0) return;
    setShownId(latest.id);
    setVisible(true);
    const timer = setTimeout(() => setVisible(false), 4000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest?.id]);

  if (!visible || !latest) return null;

  const headline = latest.equations.netIonic || latest.equations.full;

  return (
    <div
      style={{
        position: "absolute",
        top: 32,
        left: 6,
        right: 6,
        background: "rgba(18,24,33,0.95)",
        border: "1px solid #39d6c4",
        borderRadius: 8,
        padding: "6px 8px",
        fontSize: 10,
        color: "#eaf0fa",
        boxShadow: "0 6px 18px rgba(0,0,0,0.4)",
        zIndex: 20,
        animation: "fadeSlideIn 0.25s ease-out",
        maxHeight: 130,
        overflowY: "auto",
        pointerEvents: "none",
      }}
    >
      {headline && headline !== "（无净化学变化，可能只是物理过程如加热/稀释）" && (
        <div style={{ color: "#7aa2ff", fontFamily: "Cambria Math, serif", marginBottom: 3 }}>{headline}</div>
      )}
      {latest.phenomenaTags.map((tag, i) => (
        <div key={i}>✨ {tag}</div>
      ))}
    </div>
  );
}

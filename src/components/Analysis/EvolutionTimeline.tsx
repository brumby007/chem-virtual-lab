// src/components/Analysis/EvolutionTimeline.tsx
// 「从投入到产物」物质演化时间线：按操作顺序展示每一步的三段式卡片。
import React, { useState } from "react";
import { useLabStore } from "../../store/labStore";
import type { ChangeItem } from "../../engine/reactionTracker";

function ChangeRow({ item, sign }: { item: ChangeItem; sign: "-" | "+" }) {
  const phaseSuffix = item.phase === "gas" ? "↑" : item.phase === "solid" ? "↓" : "";
  return (
    <div style={{ fontSize: 11, color: sign === "-" ? "#ff5d6c" : "#52e08a", marginBottom: 2 }}>
      {sign === "-" ? "▼" : "▲"} {item.nameZh} ({item.formula}{phaseSuffix}) {sign} {item.deltaMol.toFixed(4)} mol
      （{item.massG.toFixed(3)} g）{item.fullyConsumed ? "（已完全消耗）" : ""}
    </div>
  );
}

export default function EvolutionTimeline({ vesselId }: { vesselId: string }) {
  const events = useLabStore((s) => s.transformationLog[vesselId] ?? []);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  if (events.length === 0) {
    return <div className="empty-hint">该容器还没有发生任何可追踪的成分变化</div>;
  }

  return (
    <div style={{ padding: 10 }}>
      {events.map((ev, idx) => (
        <div key={ev.id} className="reagent-card" style={{ cursor: "default", marginBottom: 10 }}>
          <div style={{ fontSize: 9, color: "#6b7a93", marginBottom: 4 }}>第 {events.length - idx} 步 · t={ev.tSeconds}s</div>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>① 本步操作：{ev.triggerAction}</div>

          <div style={{ fontSize: 11, color: "#a8b6cc", marginBottom: 4 }}>
            ② 发生了什么：
            {ev.equations.netIonic && (
              <div style={{ color: "#7aa2ff", fontFamily: "Cambria Math, serif", margin: "2px 0" }}>
                净离子方程式：{ev.equations.netIonic}
              </div>
            )}
            <div style={{ color: "#39d6c4", fontFamily: "Cambria Math, serif", margin: "2px 0" }}>
              方程式：{ev.equations.full}
            </div>
            {ev.phenomenaTags.length > 0 && (
              <div style={{ marginTop: 2 }}>
                {ev.phenomenaTags.map((tag, i) => <span key={i} style={{ marginRight: 8 }}>✨{tag}</span>)}
              </div>
            )}
          </div>

          <div style={{ fontSize: 11, marginTop: 6 }}>③ 物质变化对比：</div>
          {ev.consumed.length === 0 && ev.produced.length === 0 ? (
            <div style={{ fontSize: 11, color: "#6b7a93" }}>（仅为物理变化，如温度/仪器设置调整，成分未变）</div>
          ) : (
            <div
              onClick={() => setExpandedIdx(expandedIdx === idx ? null : idx)}
              style={{ cursor: "pointer" }}
            >
              {(expandedIdx === idx ? ev.consumed : ev.consumed.slice(0, 3)).map((c, i) => (
                <ChangeRow key={`c${i}`} item={c} sign="-" />
              ))}
              {(expandedIdx === idx ? ev.produced : ev.produced.slice(0, 3)).map((p, i) => (
                <ChangeRow key={`p${i}`} item={p} sign="+" />
              ))}
              {(ev.consumed.length > 3 || ev.produced.length > 3) && expandedIdx !== idx && (
                <div style={{ fontSize: 10, color: "#6b7a93" }}>点击展开查看全部变化...</div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

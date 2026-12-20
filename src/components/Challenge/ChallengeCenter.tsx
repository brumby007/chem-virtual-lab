// src/components/Challenge/ChallengeCenter.tsx
// 「青年化学家实验室挑战」入口：切换四大模式。
import React from "react";
import { useChallengeStore, type ChallengeMode } from "../../store/challengeStore";
import BlindBoxPanel from "./BlindBoxPanel";
import TitrationPanel from "./TitrationPanel";
import SynthesisPanel from "./SynthesisPanel";

const MODES: { key: ChallengeMode; label: string; desc: string }[] = [
  { key: "sandbox", label: "自由沙盒", desc: "无限制地探索试剂库与反应，所有操作自动记录进实验记录本" },
  { key: "blindbox", label: "盲盒鉴定", desc: "定性分析侦探：鉴定未知样品的真实成分" },
  { key: "titration", label: "滴定大师", desc: "定量分析：测出未知溶液的真实浓度" },
  { key: "synthesis", label: "合成工厂", desc: "完成真实合成/提纯目标，系统实时评估产率与纯度" },
];

export default function ChallengeCenter() {
  const mode = useChallengeStore((s) => s.mode);
  const setMode = useChallengeStore((s) => s.setMode);

  return (
    <div>
      <div className="panel-section">
        <h3>青年化学家实验室挑战</h3>
        <div>
          {MODES.map((m) => (
            <span
              key={m.key}
              className={`filter-chip ${mode === m.key ? "active" : ""}`}
              onClick={() => setMode(m.key)}
            >
              {m.label}
            </span>
          ))}
        </div>
        <div style={{ fontSize: 11, color: "#6b7a93", marginTop: 6 }}>
          {MODES.find((m) => m.key === mode)?.desc}
        </div>
      </div>

      {mode === "sandbox" && (
        <div className="empty-hint">
          当前为自由沙盒模式。切换到左上角其他标签页"试剂库"即可自由投料实验；
          所有操作已自动写入右侧「实验记录本」标签页，可随时导出报告。
        </div>
      )}
      {mode === "blindbox" && <BlindBoxPanel />}
      {mode === "titration" && <TitrationPanel />}
      {mode === "synthesis" && <SynthesisPanel />}
    </div>
  );
}

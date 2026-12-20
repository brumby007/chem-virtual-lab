// src/components/Challenge/BlindBoxPanel.tsx
// 未知物盲盒鉴定（定性分析侦探）：不显示真实成分，靠混合观察/焰色/pH 推理鉴定。
import React, { useState } from "react";
import { useChallengeStore } from "../../store/challengeStore";
import { useLabStore } from "../../store/labStore";
import { SUBSTANCES_V2 } from "../../data/substances/merged";

const CANDIDATE_POOL = ["Na2CO3", "BaCl2", "AgNO3", "HCl", "AlCl3", "NH4Cl", "Na2SO4", "KSCN"];

export default function BlindBoxPanel() {
  const bb = useChallengeStore((s) => s.blindBox);
  const startBlindBox = useChallengeStore((s) => s.startBlindBox);
  const setGuess = useChallengeStore((s) => s.setGuess);
  const submitBlindBox = useChallengeStore((s) => s.submitBlindBox);
  const recordStep = useChallengeStore((s) => s.recordBlindBoxStep);
  const pourVessel = useLabStore((s) => s.pourVessel);
  const addVessel = useLabStore((s) => s.addVessel);
  const vesselMeta = useLabStore((s) => s.vesselMeta);
  const selectVessel = useLabStore((s) => s.selectVessel);

  const [countChoice, setCountChoice] = useState(4);
  const [mixA, setMixA] = useState("A");
  const [mixB, setMixB] = useState("B");

  if (!bb) {
    return (
      <div style={{ padding: 10 }}>
        <div style={{ fontSize: 12, color: "#a8b6cc", marginBottom: 10, lineHeight: 1.6 }}>
          系统将从常见无机试剂中随机抽取若干瓶，贴上 A/B/C/... 标签，隐藏真实成分。
          你只能依靠互相混合观察沉淀/变色、焰色反应、pH 检测等现象推理出每瓶的化学式，
          然后提交鉴定报告。推理步数越少、用量越省，得分越高。
        </div>
        <div className="field-row">
          <label>未知样品数量</label>
          <select value={countChoice} onChange={(e) => setCountChoice(parseInt(e.target.value))}>
            <option value={4}>4 瓶</option>
            <option value={5}>5 瓶</option>
            <option value={6}>6 瓶</option>
          </select>
        </div>
        <button className="btn-primary" onClick={() => startBlindBox(countChoice)}>开始挑战</button>
      </div>
    );
  }

  const doMix = () => {
    if (mixA === mixB) return;
    const fromVid = bb.vesselIds[mixA];
    const toVid = bb.vesselIds[mixB];
    const testVid = addVessel(`测试管: ${mixA}+${mixB}`);
    pourVessel(fromVid, testVid, 0.3);
    pourVessel(toVid, testVid, 0.3);
    selectVessel(testVid);
    recordStep();
  };

  return (
    <div style={{ padding: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
        未知样品：{bb.labels.join(" / ")}（已操作 {bb.stepsUsed} 步）
      </div>

      {!bb.submitted && (
        <>
          <div className="field-row">
            <label>取样混合测试(各取30%倒入新测试管，用右侧分析仪观察现象)</label>
            <div style={{ display: "flex", gap: 6 }}>
              <select value={mixA} onChange={(e) => setMixA(e.target.value)}>
                {bb.labels.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <span style={{ alignSelf: "center" }}>+</span>
              <select value={mixB} onChange={(e) => setMixB(e.target.value)}>
                {bb.labels.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <button className="btn-secondary" onClick={doMix}>混合</button>
            </div>
          </div>

          <div style={{ fontSize: 11, color: "#a8b6cc", margin: "10px 0 4px" }}>鉴定报告（为每个标签选择你推断的化学式）</div>
          {bb.labels.map((label) => (
            <div key={label} className="field-row" style={{ flexDirection: "row", alignItems: "center" }}>
              <span style={{ width: 24 }}>{label}</span>
              <select
                style={{ flex: 1 }}
                value={bb.guesses[label] ?? ""}
                onChange={(e) => setGuess(label, e.target.value)}
              >
                <option value="">请选择...</option>
                {CANDIDATE_POOL.map((id) => (
                  <option key={id} value={id}>{SUBSTANCES_V2[id]?.nameZh} ({id})</option>
                ))}
              </select>
            </div>
          ))}
          <button className="btn-primary" onClick={submitBlindBox} style={{ marginTop: 8 }}>提交鉴定报告</button>
        </>
      )}

      {bb.submitted && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: bb.score! >= 80 ? "#52e08a" : "#ffb547" }}>
            得分：{bb.score} / 100
          </div>
          <div style={{ fontSize: 11, color: "#a8b6cc", marginTop: 6 }}>真实成分公布：</div>
          {bb.labels.map((label) => (
            <div key={label} style={{ fontSize: 11, color: bb.guesses[label] === bb.truth[label] ? "#52e08a" : "#ff5d6c" }}>
              {label}: 真实 = {SUBSTANCES_V2[bb.truth[label]]?.nameZh} ({bb.truth[label]}) ，
              你的答案 = {bb.guesses[label] ? `${SUBSTANCES_V2[bb.guesses[label]]?.nameZh} (${bb.guesses[label]})` : "未作答"}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

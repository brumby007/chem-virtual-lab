// src/components/Challenge/TitrationPanel.tsx
// 精准滴定大师（定量分析）：选指示剂，用滴定管滴加标准液，靠pH突跃找终点，算出待测液浓度。
import React, { useState } from "react";
import { useChallengeStore } from "../../store/challengeStore";
import { useLabStore } from "../../store/labStore";
import { INDICATORS } from "../../data/equilibriumTables";
import { SUBSTANCES_V2 } from "../../data/substances/merged";

export default function TitrationPanel() {
  const t = useChallengeStore((s) => s.titration);
  const startTitration = useChallengeStore((s) => s.startTitration);
  const addTitrant = useChallengeStore((s) => s.addTitrant);
  const setIndicator = useChallengeStore((s) => s.setIndicator);
  const submitTitration = useChallengeStore((s) => s.submitTitration);
  const selectVessel = useLabStore((s) => s.selectVessel);
  const [userConc, setUserConc] = useState(0.1);
  const vessel = useLabStore((s) => s.vessels[t?.analyteVesselId ?? ""]);
  const currentPH = vessel?.history.length ? vessel.history[vessel.history.length - 1].pH : undefined;

  if (!t || !t.active) {
    return (
      <div style={{ padding: 10 }}>
        <div style={{ fontSize: 12, color: "#a8b6cc", marginBottom: 10, lineHeight: 1.6 }}>
          系统会随机配出一份未知浓度的酸或碱溶液。你需要自选合适的指示剂，用滴定管（标准浓度
          0.1 mol/L）逐滴加入直到指示剂变色（突跃终点），结合已加入的标准液体积，
          计算出待测液的真实浓度。误差小于 1% 可获得 S 级评价。
        </div>
        <button className="btn-primary" onClick={() => { startTitration(); }}>领取未知样品</button>
      </div>
    );
  }

  return (
    <div style={{ padding: 10 }}>
      <div style={{ fontSize: 12, marginBottom: 6 }}>
        待测液：{t.isAcid ? "未知浓度酸" : "未知浓度碱"}（体积 {(t.trueVolumeL * 1000).toFixed(1)} mL），
        标准滴定剂：{SUBSTANCES_V2[t.titrantSubstanceId]?.nameZh}（{t.titrantConcentration} mol/L）
      </div>
      <button className="btn-secondary" onClick={() => selectVessel(t.analyteVesselId)} style={{ marginBottom: 8 }}>
        查看待测液容器
      </button>

      <div className="field-row">
        <label>选择指示剂</label>
        <select value={t.indicatorId ?? ""} onChange={(e) => setIndicator(e.target.value)}>
          <option value="">请选择...</option>
          {INDICATORS.map((ind) => (
            <option key={ind.id} value={ind.id}>{ind.nameZh}（变色域 pH {ind.pHLow}-{ind.pHHigh}）</option>
          ))}
        </select>
      </div>

      <div style={{ fontSize: 12, color: "#39d6c4", marginBottom: 8 }}>
        已加入标准液 {t.volumeAddedMl.toFixed(2)} mL ｜ 当前 pH ≈ {currentPH?.toFixed(2) ?? "?"}
      </div>

      <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
        <button className="btn-secondary" onClick={() => addTitrant(0.05)}>逐滴 +0.05mL</button>
        <button className="btn-secondary" onClick={() => addTitrant(0.5)}>连续流加 +0.5mL</button>
        <button className="btn-secondary" onClick={() => addTitrant(2)}>快速 +2mL</button>
      </div>

      <div className="field-row">
        <label>计算出的待测液浓度 (mol/L)</label>
        <input type="number" step={0.001} value={userConc} onChange={(e) => setUserConc(parseFloat(e.target.value) || 0)} />
      </div>
      <button className="btn-primary" onClick={() => submitTitration(userConc)}>提交答案</button>

      {t.grade && (
        <div style={{ marginTop: 10 }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: t.grade === "S" ? "#52e08a" : t.grade === "D" ? "#ff5d6c" : "#ffb547" }}>
            评级：{t.grade} 级（误差 {t.errorPct?.toFixed(2)}%）
          </div>
          <div style={{ fontSize: 11, color: "#a8b6cc" }}>
            真实浓度 = {t.trueConcentration} mol/L，你的答案 = {t.submittedConc} mol/L
          </div>
        </div>
      )}
    </div>
  );
}

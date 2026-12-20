// src/components/Analysis/GasTestStrips.tsx
// 定性分析工具：pH试纸 / 湿润淀粉碘化钾试纸 / 燃着木条检验器，对容器口逸出气体定性检验。
import React from "react";
import { useLabStore } from "../../store/labStore";
import { getMoles } from "../../engine/utils/vesselHelpers";
import { labAudioEngine } from "../../audio/LabAudioEngine";

interface TestDef {
  gasId: string;
  tool: string;
  positiveResult: string;
  threshold: number;
}

const TESTS: TestDef[] = [
  { gasId: "H2", tool: "燃着木条", positiveResult: "轻微爆鸣声，证明是氢气 H₂", threshold: 1e-5 },
  { gasId: "O2", tool: "带火星的木条", positiveResult: "木条复燃，证明是氧气 O₂", threshold: 1e-5 },
  { gasId: "CO2", tool: "燃着木条", positiveResult: "火焰熄灭，证明是二氧化碳 CO₂（不支持燃烧）", threshold: 1e-5 },
  { gasId: "Cl2", tool: "湿润的淀粉碘化钾试纸", positiveResult: "试纸变蓝，证明是氯气 Cl₂（置换出I₂使淀粉变蓝）", threshold: 1e-6 },
  { gasId: "NH3", tool: "湿润的红色石蕊试纸", positiveResult: "试纸变蓝，证明是氨气 NH₃（碱性）", threshold: 1e-6 },
  { gasId: "SO2", tool: "品红溶液", positiveResult: "品红褪色，证明是二氧化硫 SO₂（漂白性，加热可恢复）", threshold: 1e-6 },
];

export default function GasTestStrips({ vesselId }: { vesselId: string }) {
  const vessel = useLabStore((s) => s.vessels[vesselId]);
  if (!vessel) return null;

  return (
    <div style={{ padding: 10 }}>
      <div style={{ fontSize: 11, color: "#a8b6cc", marginBottom: 8 }}>
        把检验工具"拖到"容器口（此处简化为自动检测容器气相中各气体的存在情况）
      </div>
      {TESTS.map((t) => {
        const amount = getMoles(vessel, `${t.gasId}(g)`);
        const positive = amount > t.threshold;
        return (
          <div key={t.gasId} className="gas-strip-row">
            <span style={{ width: 90 }}>{t.tool}</span>
            <span style={{ flex: 1, color: "#6b7a93" }}>
              {positive ? t.positiveResult : `未检测到 ${t.gasId} 气体逸出`}
            </span>
            {positive && t.gasId === "H2" && (
              <button className="toggle-btn" style={{ fontSize: 9 }} onClick={() => labAudioEngine.playPopTest(vesselId)}>🔊试听爆鸣</button>
            )}
            <span className={`gas-strip-result ${positive ? "pos" : "neg"}`}>
              {positive ? "阳性 ✓" : "—"}
            </span>
          </div>
        );
      })}
      <div style={{ fontSize: 10, color: "#6b7a93", marginTop: 8 }}>
        pH试纸：当前溶液 pH ≈ {vessel.history.length > 0 ? vessel.history[vessel.history.length - 1].pH?.toFixed(2) : "7.00"}
      </div>
    </div>
  );
}

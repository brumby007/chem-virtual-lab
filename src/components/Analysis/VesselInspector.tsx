// src/components/Analysis/VesselInspector.tsx
// 「烧杯成分透视」分层视图：从上到下三层卡片(气体层/液相层/固相层)，
// 悬停任意物质时联动中央画布对应区域高亮描边。
import React from "react";
import { useLabStore } from "../../store/labStore";
import { computeVisualState } from "../../render/visualStateAdapter";
import { SUBSTANCES_V2 } from "../../data/substances/merged";
import { IONS } from "../../data/ions";
import { rgba } from "../../data/reagentIndex";

export default function VesselInspector({ vesselId }: { vesselId: string }) {
  const vessel = useLabStore((s) => s.vessels[vesselId]);
  const setHighlightZone = useLabStore((s) => s.setHighlightZone);
  if (!vessel) return null;

  const vs = computeVisualState(vessel);
  const V = Math.max(vessel.volumeL, 1e-9);

  // 液相物种（离子 + 中性分子），按浓度降序
  const liquidSpecies: { id: string; nameZh: string; formula: string; conc: number; color: string }[] = [];
  for (const [key, n] of vessel.moles.entries()) {
    if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
    const conc = n / V;
    if (conc <= 1e-6) continue;
    const ion = IONS[key];
    const substance = SUBSTANCES_V2[key];
    liquidSpecies.push({
      id: key,
      nameZh: ion?.nameZh ?? substance?.nameZh ?? key,
      formula: ion?.formula ?? substance?.formula ?? key,
      conc,
      color: rgba(ion?.colorAq ?? substance?.colorAq),
    });
  }
  liquidSpecies.sort((a, b) => b.conc - a.conc);

  const zoneStyle = (zone: string): React.CSSProperties => ({
    padding: "6px 8px",
    borderRadius: 8,
    cursor: "default",
  });

  return (
    <div style={{ padding: 10 }}>
      {/* 顶部：逸出与上方气体层 */}
      <div
        style={zoneStyle("gas")}
        onMouseEnter={() => setHighlightZone({ vesselId, zone: "gas" })}
        onMouseLeave={() => setHighlightZone(null)}
      >
        <div style={{ fontSize: 10, color: "#6b7a93", textTransform: "uppercase", marginBottom: 4 }}>顶部 · 逸出气体层</div>
        {vs.gasEvolution.length === 0 && <div style={{ fontSize: 11, color: "#6b7a93" }}>暂无气体生成</div>}
        {vs.gasEvolution.map((g) => {
          const s = SUBSTANCES_V2[g.gasId];
          const molNow = vessel.moles.get(`${g.gasId}(g)`) ?? 0;
          const mL = molNow * 22400;
          return (
            <div key={g.gasId} className="gas-strip-row" style={{ borderBottom: "1px solid #2c3850" }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: g.colorRGBA, display: "inline-block" }} />
              <span style={{ flex: 1 }}>{s?.nameZh ?? g.gasId} ({g.gasId})</span>
              <span style={{ color: "#a8b6cc" }}>{mL.toFixed(1)} mL</span>
              {s?.safety.special?.includes("TOX") && <span style={{ color: "#ff5d6c", fontSize: 10 }}>⚠毒</span>}
            </div>
          );
        })}
      </div>

      {/* 中部：液相层 */}
      <div
        style={{ ...zoneStyle("liquid"), marginTop: 8 }}
        onMouseEnter={() => setHighlightZone({ vesselId, zone: "liquid" })}
        onMouseLeave={() => setHighlightZone(null)}
      >
        <div style={{ fontSize: 10, color: "#6b7a93", textTransform: "uppercase", marginBottom: 4 }}>
          中部 · 液相层 {vessel.layers.length > 1 ? `(共${vessel.layers.length}层，由下至上)` : "(均一液相)"}
        </div>
        {liquidSpecies.length === 0 && <div style={{ fontSize: 11, color: "#6b7a93" }}>纯水 / 暂无显著溶质</div>}
        {liquidSpecies.slice(0, 12).map((sp) => (
          <div key={sp.id} className="gas-strip-row" style={{ borderBottom: "1px solid #2c3850" }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: sp.color, display: "inline-block", border: "1px solid rgba(255,255,255,0.3)" }} />
            <span style={{ flex: 1 }}>{sp.nameZh} ({sp.formula})</span>
            <span style={{ color: "#39d6c4" }}>{sp.conc.toFixed(4)} mol/L</span>
          </div>
        ))}
      </div>

      {/* 底部：固相沉淀与未溶物层 */}
      <div
        style={{ ...zoneStyle("solid"), marginTop: 8 }}
        onMouseEnter={() => setHighlightZone({ vesselId, zone: "solid" })}
        onMouseLeave={() => setHighlightZone(null)}
      >
        <div style={{ fontSize: 10, color: "#6b7a93", textTransform: "uppercase", marginBottom: 4 }}>底部 · 固相沉淀/未溶物层</div>
        {vs.precipitateLayers.length === 0 && <div style={{ fontSize: 11, color: "#6b7a93" }}>杯底澄清，无固体</div>}
        {vs.precipitateLayers.map((layer) => {
          const s = SUBSTANCES_V2[layer.id];
          const isNewPrecipitate = !s?.solubilityCurve; // 无溶解度曲线的难溶盐视为"沉淀"，有的视为"过量未溶原料"
          return (
            <div key={layer.id} className="gas-strip-row" style={{ borderBottom: "1px solid #2c3850" }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: layer.colorRGBA, display: "inline-block" }} />
              <span style={{ flex: 1 }}>
                {layer.nameZh}
                <span
                  style={{
                    marginLeft: 6, fontSize: 9, padding: "1px 5px", borderRadius: 999,
                    background: isNewPrecipitate ? "rgba(255,93,108,0.18)" : "rgba(122,162,255,0.18)",
                    color: isNewPrecipitate ? "#ff5d6c" : "#7aa2ff",
                  }}
                >
                  {isNewPrecipitate ? "新生成沉淀" : "过量未溶原料"}
                </span>
                <span style={{ marginLeft: 4, fontSize: 9, color: "#6b7a93" }}>{layer.texture}</span>
              </span>
              <span style={{ color: "#a8b6cc" }}>{layer.massG.toFixed(3)} g</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

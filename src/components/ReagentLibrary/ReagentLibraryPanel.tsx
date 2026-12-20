// src/components/ReagentLibrary/ReagentLibraryPanel.tsx
// 左侧智能试剂库：检索 + 筛选 + 悬浮百科卡 + 点击打开定量投料器。
import React, { useMemo, useState } from "react";
import type { Substance } from "../../types/chemistry";
import { searchReagents, CATEGORY_LABELS, rgba } from "../../data/reagentIndex";
import NfpaDiamond from "../common/NfpaDiamond";
import SolubilitySparkline from "../common/SolubilitySparkline";
import DosingModal from "./DosingModal";

const CATEGORIES = Object.keys(CATEGORY_LABELS);

export default function ReagentLibraryPanel() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [hovered, setHovered] = useState<{ s: Substance; x: number; y: number } | null>(null);
  const [dosing, setDosing] = useState<Substance | null>(null);

  const results = useMemo(() => searchReagents(query, category), [query, category]);

  return (
    <div>
      <div className="panel-section">
        <h3>智能试剂库 · {results.length}/322</h3>
        <input
          className="search-box"
          placeholder="搜索中文名 / 英文名 / 化学式 / CAS / 官能团..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div style={{ marginTop: 8 }}>
          <span
            className={`filter-chip ${category === null ? "active" : ""}`}
            onClick={() => setCategory(null)}
          >
            全部
          </span>
          {CATEGORIES.map((c) => (
            <span
              key={c}
              className={`filter-chip ${category === c ? "active" : ""}`}
              onClick={() => setCategory(category === c ? null : c)}
            >
              {CATEGORY_LABELS[c]}
            </span>
          ))}
        </div>
      </div>

      <div className="reagent-list">
        {results.length === 0 && <div className="empty-hint">没有匹配的试剂</div>}
        {results.map((s) => (
          <div
            key={s.id}
            className="reagent-card"
            onMouseEnter={(e) => setHovered({ s, x: e.clientX, y: e.clientY })}
            onMouseMove={(e) => setHovered({ s, x: e.clientX, y: e.clientY })}
            onMouseLeave={() => setHovered(null)}
            onClick={() => setDosing(s)}
          >
            <div className="name-zh">
              {s.nameZh}
              {s.colorAq && (
                <span
                  style={{
                    display: "inline-block",
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    marginLeft: 6,
                    background: rgba(s.colorAq),
                    verticalAlign: "middle",
                  }}
                />
              )}
            </div>
            <div className="name-en">{s.nameEn}</div>
            <div className="formula">{s.formula}</div>
            <div className="meta">
              M={s.molarMass.toFixed(2)} g/mol · {CATEGORY_LABELS[s.category]}
              {s.cas ? ` · CAS ${s.cas}` : ""}
            </div>
          </div>
        ))}
      </div>

      {hovered && (
        <div
          className="nfpa-tooltip"
          style={{ left: Math.min(hovered.x + 16, window.innerWidth - 280), top: Math.min(hovered.y, window.innerHeight - 320) }}
        >
          <div style={{ fontWeight: 700, fontSize: 13 }}>{hovered.s.nameZh} ({hovered.s.formula})</div>
          <div className="row"><span>摩尔质量</span><b>{hovered.s.molarMass.toFixed(3)} g/mol</b></div>
          <div className="row"><span>物态(STP)</span><b>{hovered.s.stateAtSTP}</b></div>
          <div className="row"><span>熔点</span><b>{hovered.s.meltingPoint} °C</b></div>
          <div className="row"><span>沸点</span><b>{hovered.s.boilingPoint} °C</b></div>
          <div className="row"><span>密度</span><b>{hovered.s.density} g/cm³</b></div>
          {hovered.s.solubilityCurve && (
            <>
              <div className="row" style={{ marginTop: 4 }}><span>溶解度曲线 (g/100g H₂O)</span></div>
              <SolubilitySparkline points={hovered.s.solubilityCurve} />
            </>
          )}
          <div style={{ textAlign: "center", marginTop: 6 }}>
            <NfpaDiamond safety={hovered.s.safety} size={76} />
          </div>
        </div>
      )}

      {dosing && <DosingModal substance={dosing} onClose={() => setDosing(null)} />}
    </div>
  );
}

// src/components/ReagentLibrary/DosingModal.tsx
// 精准定量投料器：固体电子天平称量 / 摩尔数直接投料，液体移液管定量 / 任意浓度配液。
import React, { useState } from "react";
import type { Substance } from "../../types/chemistry";
import { useLabStore } from "../../store/labStore";

type Mode = "mass" | "mole" | "volumeConc";

export default function DosingModal({ substance, onClose }: { substance: Substance; onClose: () => void }) {
  const vesselOrder = useLabStore((s) => s.vesselOrder);
  const vesselMeta = useLabStore((s) => s.vesselMeta);
  const selectedVesselId = useLabStore((s) => s.selectedVesselId);
  const addVessel = useLabStore((s) => s.addVessel);
  const addReagentDissolved = useLabStore((s) => s.addReagentDissolved);
  const addReagentSolid = useLabStore((s) => s.addReagentSolid);

  const isSolid = substance.stateAtSTP === "solid";
  const [targetVessel, setTargetVessel] = useState(selectedVesselId ?? vesselOrder[0] ?? "");
  const [mode, setMode] = useState<Mode>(isSolid ? "mass" : "volumeConc");
  const [asSolidPile, setAsSolidPile] = useState(false);
  const [massG, setMassG] = useState(1.0);
  const [moleValue, setMoleValue] = useState(0.1);
  const [volumeMl, setVolumeMl] = useState(100);
  const [concMolPerL, setConcMolPerL] = useState(0.1);

  const computeMoles = (): number => {
    if (mode === "mass") {
      if (!(substance.molarMass > 0)) return NaN; // 混合物缺少有效摩尔质量：禁止按质量折算，避免 Infinity/NaN 污染状态
      return massG / substance.molarMass;
    }
    if (mode === "mole") return moleValue;
    return (volumeMl / 1000) * concMolPerL;
  };

  const handleConfirm = () => {
    let vid = targetVessel;
    if (!vid) {
      vid = addVessel();
    }
    const moles = computeMoles();
    if (!Number.isFinite(moles) || !(moles > 0)) return;
    if (isSolid && asSolidPile) {
      addReagentSolid(vid, substance.id, moles);
    } else {
      addReagentDissolved(vid, substance.id, moles, mode === "volumeConc" ? volumeMl : undefined);
    }
    onClose();
  };

  const moles = computeMoles();
  const molesValid = Number.isFinite(moles) && moles > 0;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <h3>定量投料 · {substance.nameZh} ({substance.formula})</h3>

        <div className="field-row">
          <label>目标容器</label>
          <select value={targetVessel} onChange={(e) => setTargetVessel(e.target.value)}>
            <option value="">（新建容器）</option>
            {vesselOrder.map((id) => (
              <option key={id} value={id}>{vesselMeta[id]?.name ?? id}</option>
            ))}
          </select>
        </div>

        <div className="field-row">
          <label>投料方式</label>
          <select value={mode} onChange={(e) => setMode(e.target.value as Mode)}>
            {isSolid && <option value="mass">电子天平称量（质量 g）</option>}
            <option value="mole">直接按摩尔数投料（mol）</option>
            {!isSolid && <option value="volumeConc">移液管/量筒定量移取（配制任意浓度溶液）</option>}
          </select>
        </div>

        {mode === "mass" && (
          <div className="field-row">
            <label>质量 (g)　范围 0.01 ~ 500</label>
            <input
              type="number"
              min={0.01}
              max={500}
              step={0.01}
              value={massG}
              onChange={(e) => setMassG(parseFloat(e.target.value) || 0)}
            />
          </div>
        )}

        {mode === "mole" && (
          <div className="field-row">
            <label>摩尔数 (mol)</label>
            <input
              type="number"
              min={0.0001}
              step={0.001}
              value={moleValue}
              onChange={(e) => setMoleValue(parseFloat(e.target.value) || 0)}
            />
          </div>
        )}

        {mode === "volumeConc" && (
          <>
            <div className="field-row">
              <label>体积 (mL)　精确到 0.1mL</label>
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={volumeMl}
                onChange={(e) => setVolumeMl(parseFloat(e.target.value) || 0)}
              />
            </div>
            <div className="field-row">
              <label>目标浓度 (mol/L)</label>
              <input
                type="number"
                min={0.001}
                step={0.01}
                value={concMolPerL}
                onChange={(e) => setConcMolPerL(parseFloat(e.target.value) || 0)}
              />
            </div>
          </>
        )}

        {isSolid && (
          <div className="field-row" style={{ flexDirection: "row", alignItems: "center" }}>
            <input
              type="checkbox"
              id="asSolidPile"
              checked={asSolidPile}
              onChange={(e) => setAsSolidPile(e.target.checked)}
              style={{ width: "auto" }}
            />
            <label htmlFor="asSolidPile" style={{ marginLeft: 6 }}>
              以未溶解固体形式投入（观察按溶解度曲线逐步溶解 / 过饱和析出）
            </label>
          </div>
        )}

        <div style={{ fontSize: 11, color: molesValid ? "#6b7a93" : "#ff5d6c" }}>
          {molesValid
            ? `折算摩尔数：约 ${moles.toFixed(5)} mol（${(moles * substance.molarMass).toFixed(3)} g）`
            : "该物质缺少有效摩尔质量（molarMass=0），无法按质量折算；请改用「摩尔数」或「体积/浓度」模式投料。"}
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>取消</button>
          <button className="btn-primary" onClick={handleConfirm} disabled={!molesValid}>确认加入</button>
        </div>
      </div>
    </div>
  );
}

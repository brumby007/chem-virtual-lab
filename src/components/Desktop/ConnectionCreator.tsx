// src/components/Desktop/ConnectionCreator.tsx
// 点选式"连接导管"工具条：选两个已摆放的器皿+各自端口+连接类型，一键建立连接。
import React, { useState } from "react";
import { useLabStore } from "../../store/labStore";
import { getApparatusDef } from "../../data/apparatusDefinitions";
import type { ConnectionKind } from "../../engine/apparatusGraph";

const KIND_OPTIONS: { value: ConnectionKind; label: string }[] = [
  { value: "gas_tube", label: "导气管（导气/冷凝/洗气）" },
  { value: "liquid_drip", label: "滴加管（滴定管/分液漏斗重力滴流）" },
];

export default function ConnectionCreator() {
  const vesselOrder = useLabStore((s) => s.vesselOrder);
  const vesselMeta = useLabStore((s) => s.vesselMeta);
  const addConnection = useLabStore((s) => s.addConnection);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ConnectionKind>("gas_tube");
  const [fromId, setFromId] = useState("");
  const [fromPort, setFromPort] = useState("");
  const [toId, setToId] = useState("");
  const [toPort, setToPort] = useState("");

  const fromDef = fromId ? getApparatusDef(vesselMeta[fromId]?.apparatusId ?? "beaker") : null;
  const toDef = toId ? getApparatusDef(vesselMeta[toId]?.apparatusId ?? "beaker") : null;

  const handleConnect = () => {
    if (!fromId || !toId || !fromPort || !toPort || fromId === toId) return;
    addConnection(kind, fromId, fromPort, toId, toPort);
    setOpen(false);
  };

  return (
    <div style={{ position: "relative", display: "inline-block" }}>
      <button className="toggle-btn" onClick={() => setOpen((o) => !o)}>🔗 连接导管</button>
      {open && (
        <div
          style={{
            position: "absolute", top: "110%", left: 0, zIndex: 60,
            background: "#1a2230", border: "1px solid #2c3850", borderRadius: 10,
            padding: 10, width: 260,
          }}
        >
          <div className="field-row">
            <label>连接类型</label>
            <select value={kind} onChange={(e) => setKind(e.target.value as ConnectionKind)}>
              {KIND_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div className="field-row">
            <label>上游器皿（气源/滴加源）</label>
            <select value={fromId} onChange={(e) => { setFromId(e.target.value); setFromPort(""); }}>
              <option value="">请选择...</option>
              {vesselOrder.map((id) => <option key={id} value={id}>{vesselMeta[id]?.name}</option>)}
            </select>
          </div>
          {fromDef && (
            <div className="field-row">
              <label>上游接口</label>
              <select value={fromPort} onChange={(e) => setFromPort(e.target.value)}>
                <option value="">请选择...</option>
                {fromDef.ports.map((p) => <option key={p.id} value={p.id}>{p.id} ({p.type})</option>)}
              </select>
            </div>
          )}
          <div className="field-row">
            <label>下游器皿（接收端）</label>
            <select value={toId} onChange={(e) => { setToId(e.target.value); setToPort(""); }}>
              <option value="">请选择...</option>
              {vesselOrder.filter((id) => id !== fromId).map((id) => <option key={id} value={id}>{vesselMeta[id]?.name}</option>)}
            </select>
          </div>
          {toDef && (
            <div className="field-row">
              <label>下游接口</label>
              <select value={toPort} onChange={(e) => setToPort(e.target.value)}>
                <option value="">请选择...</option>
                {toDef.ports.map((p) => <option key={p.id} value={p.id}>{p.id} ({p.type})</option>)}
              </select>
            </div>
          )}
          <button className="btn-primary" style={{ width: "100%" }} onClick={handleConnect}>建立连接</button>
        </div>
      )}
    </div>
  );
}

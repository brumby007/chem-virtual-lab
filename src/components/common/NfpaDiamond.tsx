// src/components/common/NfpaDiamond.tsx
// 标准 NFPA 704 防火菱形标识：蓝(健康)/红(易燃)/黄(不稳定)/白(特殊)。
import React from "react";
import type { SafetyNFPA } from "../../types/chemistry";

const SPECIAL_LABEL: Record<string, string> = {
  W: "W̶",
  OX: "OX",
  COR: "COR",
  TOX: "TOX",
};

export default function NfpaDiamond({ safety, size = 84 }: { safety: SafetyNFPA; size?: number }) {
  const cell = size / 2;
  const quad: React.CSSProperties = {
    width: cell,
    height: cell,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 800,
    fontSize: cell * 0.42,
    color: "#111",
  };
  return (
    <div
      style={{
        width: size,
        height: size,
        transform: "rotate(45deg)",
        display: "grid",
        gridTemplateColumns: `${cell}px ${cell}px`,
        gridTemplateRows: `${cell}px ${cell}px`,
        border: "2px solid #111",
        margin: "0 auto",
      }}
    >
      <div style={{ ...quad, background: "#3da5f4" }}>
        <span style={{ transform: "rotate(-45deg)" }}>{safety.health}</span>
      </div>
      <div style={{ ...quad, background: "#e8463c" }}>
        <span style={{ transform: "rotate(-45deg)" }}>{safety.flammability}</span>
      </div>
      <div style={{ ...quad, background: "#f4e23d" }}>
        <span style={{ transform: "rotate(-45deg)" }}>{safety.instability}</span>
      </div>
      <div style={{ ...quad, background: "#f2f2f2", fontSize: cell * 0.26 }}>
        <span style={{ transform: "rotate(-45deg)" }}>
          {(safety.special ?? []).map((s) => SPECIAL_LABEL[s] ?? s).join(" ")}
        </span>
      </div>
    </div>
  );
}

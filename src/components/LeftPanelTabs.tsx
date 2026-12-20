// src/components/LeftPanelTabs.tsx
// 左侧面板的三个标签：试剂库 / 挑战中心 / 实验记录本。
import React, { useState } from "react";
import ReagentLibraryPanel from "./ReagentLibrary/ReagentLibraryPanel";
import ApparatusLibraryPanel from "./Desktop/ApparatusLibraryPanel";
import ChallengeCenter from "./Challenge/ChallengeCenter";
import NotebookPanel from "./Challenge/NotebookPanel";

const TABS = [
  { key: "apparatus", label: "器皿库" },
  { key: "reagent", label: "试剂库" },
  { key: "challenge", label: "挑战中心" },
  { key: "notebook", label: "记录本" },
] as const;

export default function LeftPanelTabs() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("reagent");

  return (
    <div className="panel" style={{ display: "flex", flexDirection: "column" }}>
      <div className="tabs">
        {TABS.map((t) => (
          <div key={t.key} className={`tab ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>
            {t.label}
          </div>
        ))}
      </div>
      <div style={{ flex: 1, overflow: "auto" }}>
        {tab === "apparatus" && <ApparatusLibraryPanel />}
        {tab === "reagent" && <ReagentLibraryPanel />}
        {tab === "challenge" && <ChallengeCenter />}
        {tab === "notebook" && <NotebookPanel />}
      </div>
    </div>
  );
}

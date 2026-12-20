// src/components/Desktop/ApparatusLibraryPanel.tsx
// 器皿库面板：按三大分组展示 14 种器皿，点击即可把它摆放到实验桌面。
import React from "react";
import { APPARATUS_LIST } from "../../data/apparatusDefinitions";
import { useLabStore } from "../../store/labStore";

const CATEGORY_LABELS: Record<string, string> = {
  reaction: "常规反应与盛装类",
  dosing_separation: "定量滴加与分离类",
  mass_transfer_connection: "传质与特种连接类",
};

export default function ApparatusLibraryPanel() {
  const addVessel = useLabStore((s) => s.addVessel);

  const groups = ["reaction", "dosing_separation", "mass_transfer_connection"].map((cat) => ({
    cat,
    items: APPARATUS_LIST.filter((a) => a.category === cat),
  }));

  return (
    <div>
      {groups.map((g) => (
        <div className="panel-section" key={g.cat}>
          <h3>{CATEGORY_LABELS[g.cat]}</h3>
          {g.items.map((a) => (
            <div key={a.id} className="reagent-card" onClick={() => addVessel(undefined, a.id)}>
              <div className="name-zh">{a.nameZh}</div>
              <div className="name-en">{a.nameEn}</div>
              <div className="meta">
                {a.capacityMl > 0 ? `${a.capacityMl} mL · ` : ""}
                {a.chemistryCapable ? "可承载化学反应" : "连接/辅助器具"}
                {a.needsStand ? " · 需铁架台" : ""}
              </div>
              {a.notes && <div className="meta" style={{ marginTop: 2 }}>{a.notes}</div>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

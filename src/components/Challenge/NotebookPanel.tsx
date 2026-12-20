// src/components/Challenge/NotebookPanel.tsx
// 自由沙盒 + 电子实验记录本：记录每一步操作时间线，一键导出 Markdown 实验报告。
import React from "react";
import { useLabStore } from "../../store/labStore";

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString("zh-CN", { hour12: false });
}

function buildMarkdownReport(
  notebook: ReturnType<typeof useLabStore.getState>["notebook"],
  vesselMeta: ReturnType<typeof useLabStore.getState>["vesselMeta"],
  incidentLog: ReturnType<typeof useLabStore.getState>["incidentLog"]
): string {
  const lines: string[] = [];
  lines.push("# 化学虚拟实验室 · 实验报告");
  lines.push("");
  lines.push(`生成时间：${new Date().toLocaleString("zh-CN")}`);
  lines.push("");
  lines.push("## 一、操作时间线");
  lines.push("");
  for (const entry of notebook) {
    const vesselName = entry.vesselId ? (vesselMeta[entry.vesselId]?.name ?? entry.vesselId) : "（全局）";
    lines.push(`- [${formatTime(entry.t)}] ${vesselName}：${entry.text}`);
  }
  lines.push("");
  lines.push("## 二、安全事故复盘");
  lines.push("");
  let hasIncident = false;
  for (const [vid, incidents] of Object.entries(incidentLog)) {
    if (incidents.length === 0) continue;
    hasIncident = true;
    lines.push(`### 容器「${vesselMeta[vid]?.name ?? vid}」`);
    for (const inc of incidents) {
      lines.push(`- **[严重度${inc.severity}] ${inc.type}**：${inc.description}`);
    }
    lines.push("");
  }
  if (!hasIncident) lines.push("本次实验未触发安全事故。");
  lines.push("");
  lines.push("---");
  lines.push("*由 AWS Quick 计算化学虚拟实验室自动生成*");
  return lines.join("\n");
}

export default function NotebookPanel() {
  const notebook = useLabStore((s) => s.notebook);
  const vesselMeta = useLabStore((s) => s.vesselMeta);
  const incidentLog = useLabStore((s) => s.incidentLog);
  const clearNotebook = useLabStore((s) => s.clearNotebook);

  const handleExport = () => {
    const md = buildMarkdownReport(notebook, vesselMeta, incidentLog);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `实验报告_${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ padding: 10 }}>
      <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        <button className="btn-primary" onClick={handleExport}>导出 Markdown 实验报告</button>
        <button className="btn-secondary" onClick={clearNotebook}>清空记录</button>
      </div>
      {notebook.length === 0 && <div className="empty-hint">还没有任何操作记录</div>}
      {[...notebook].reverse().map((entry, i) => (
        <div key={i} className="equation-line">
          <div style={{ fontSize: 9, color: "#6b7a93" }}>
            {formatTime(entry.t)} · {entry.vesselId ? vesselMeta[entry.vesselId]?.name ?? entry.vesselId : "全局"}
          </div>
          <div>{entry.text}</div>
        </div>
      ))}
    </div>
  );
}

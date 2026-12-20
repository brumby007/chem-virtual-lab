// src/audio/SoundTestPanel.tsx
// 开发模式下的音效测试台：一键试听各类连续/瞬态音效，方便逐项调试手感。
import React, { useState } from "react";
import { labAudioEngine } from "./LabAudioEngine";

const TESTS: { key: string; label: string }[] = [
  { key: "preboil", label: "微沸" },
  { key: "fullboil", label: "剧烈沸腾" },
  { key: "pour", label: "倒水" },
  { key: "clink", label: "玻璃轻碰" },
  { key: "gas", label: "产气嘶嘶" },
  { key: "frost", label: "吸热结霜" },
  { key: "pop", label: "氢气爆鸣" },
  { key: "crack", label: "超压裂纹" },
  { key: "precipitate", label: "沉淀提示音" },
  { key: "granular", label: "颗粒落入液体" },
  { key: "powder", label: "粉末倾泻" },
];

export default function SoundTestPanel() {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: "relative" }}>
      <button className="toggle-btn" onClick={() => { labAudioEngine.unlock(); setOpen((o) => !o); }}>
        🔊 音效测试台
      </button>
      {open && (
        <div
          style={{
            position: "absolute", top: "110%", right: 0, zIndex: 50,
            background: "#1a2230", border: "1px solid #2c3850", borderRadius: 10,
            padding: 10, width: 220, display: "flex", flexWrap: "wrap", gap: 6,
          }}
        >
          {TESTS.map((t) => (
            <button
              key={t.key}
              className="toggle-btn"
              style={{ fontSize: 10 }}
              onClick={() => { labAudioEngine.unlock(); labAudioEngine.previewOneShot(t.key); }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// src/audio/useLabAudioSync.ts
// React/Engine 桥接层：把 visualStateAdapter 的实时参数平滑喂给 LabAudioEngine。
// 在用户首次点击/拖拽页面任意位置时静默解锁 AudioContext（浏览器自动播放合规）。
import { useEffect, useRef } from "react";
import { useLabStore } from "../store/labStore";
import { computeVisualState } from "../render/visualStateAdapter";
import { labAudioEngine } from "./LabAudioEngine";

const SYNC_INTERVAL_MS = 120;

export function useLabAudioSync() {
  const vesselOrderRef = useRef<string[]>([]);
  vesselOrderRef.current = useLabStore((s) => s.vesselOrder);
  const selectedRef = useRef<string | null>(null);
  selectedRef.current = useLabStore((s) => s.selectedVesselId);

  useEffect(() => {
    const unlock = () => labAudioEngine.unlock();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!labAudioEngine.isReady()) return;
      const state = useLabStore.getState();
      for (const vesselId of state.vesselOrder) {
        const vessel = state.vessels[vesselId];
        if (!vessel) continue;
        const vs = computeVisualState(vessel);
        const gasRate = vs.gasEvolution.reduce((max, g) => Math.max(max, g.rate), 0);
        labAudioEngine.syncVessel(vesselId, vesselId === state.selectedVesselId, {
          heatIntensity: vs.heatIntensity,
          boilingIntensity: vs.boilingIntensity,
          gasRate,
          endothermicIntensity: vs.thermalVisual.endothermicIntensity,
          heaterActive: (vessel.heatInputRateW ?? 0) > 0,
          stirring: vs.isStirring,
          ventilation: !!vessel.ventilationActive,
        });
      }
    }, SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);
}

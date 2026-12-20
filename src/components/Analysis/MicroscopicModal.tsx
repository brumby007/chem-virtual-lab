// src/components/Analysis/MicroscopicModal.tsx
// 微观粒子透视镜：弹窗内用动态粒子视图近似展示容器内主要离子/分子的相对浓度分布。
import React, { useEffect, useRef } from "react";
import { useLabStore } from "../../store/labStore";
import { IONS } from "../../data/ions";
import { SUBSTANCES_V2 } from "../../data/substances/merged";
import { rgba } from "../../data/reagentIndex";

interface Particle { x: number; y: number; vx: number; vy: number; r: number; color: string; label: string; }

export default function MicroscopicModal({ vesselId, onClose }: { vesselId: string; onClose: () => void }) {
  const vessel = useLabStore((s) => s.vessels[vesselId]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<Particle[]>([]);

  useEffect(() => {
    if (!vessel) return;
    const V = Math.max(vessel.volumeL, 1e-9);
    const species: { label: string; conc: number; color: string }[] = [];
    for (const [key, n] of vessel.moles.entries()) {
      if (key.endsWith("(s)") || key.endsWith("(g)")) continue;
      const conc = n / V;
      if (conc <= 1e-6) continue;
      const ion = IONS[key];
      const substance = SUBSTANCES_V2[key];
      const color = ion?.colorAq ?? substance?.colorAq ?? { r: 140, g: 170, b: 220, a: 1 };
      species.push({ label: ion?.nameZh ?? substance?.nameZh ?? key, conc, color: rgba(color) });
    }
    species.push({ label: "H₂O (水分子)", conc: 55.5, color: "rgba(180,210,240,0.5)" });
    species.sort((a, b) => b.conc - a.conc);
    const top = species.slice(0, 8);
    const maxConc = Math.max(...top.map((s) => s.conc));

    const particles: Particle[] = [];
    for (const s of top) {
      const count = Math.max(3, Math.round((Math.log10(s.conc + 1) / Math.log10(maxConc + 1)) * 40));
      for (let i = 0; i < count; i++) {
        particles.push({
          x: Math.random() * 360,
          y: Math.random() * 300,
          vx: (Math.random() - 0.5) * 0.6,
          vy: (Math.random() - 0.5) * 0.6,
          r: s.label.includes("水分子") ? 2 : 4,
          color: s.color,
          label: s.label,
        });
      }
    }
    particlesRef.current = particles;
  }, [vessel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    const loop = () => {
      ctx.clearRect(0, 0, 360, 300);
      for (const p of particlesRef.current) {
        p.x += p.vx; p.y += p.vy;
        if (p.x < 0 || p.x > 360) p.vx *= -1;
        if (p.y < 0 || p.y > 300) p.vy *= -1;
        ctx.beginPath();
        ctx.fillStyle = p.color;
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const legend = Array.from(new Map(particlesRef.current.map((p) => [p.label, p.color])).entries());

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" style={{ width: 420 }} onClick={(e) => e.stopPropagation()}>
        <h3>微观粒子透视镜</h3>
        <canvas ref={canvasRef} width={360} height={300} style={{ background: "#0b0f14", borderRadius: 8, width: "100%" }} />
        <div style={{ marginTop: 8, fontSize: 10, color: "#a8b6cc" }}>
          {legend.map(([label, color]) => (
            <span key={label} style={{ marginRight: 10 }}>
              <span style={{ color, fontWeight: 700 }}>●</span> {label}
            </span>
          ))}
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
}

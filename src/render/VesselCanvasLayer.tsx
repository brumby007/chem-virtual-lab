// src/render/VesselCanvasLayer.tsx
// 容器内物理动画渲染层：用 Canvas 2D + 对象池粒子系统驱动加热/沸腾/产气/沉淀/
// 冷热/搅拌五大类视觉反馈。几何不再为每种器皿写死一套坐标，而是统一调用
// src/data/apparatusDefinitions.ts 的 getWidthAtY/volumeToHeightRatio，
// 按真实器皿轮廓裁剪，杜绝液体溢出锥形瓶/圆底烧瓶等异形容器的穿模问题。
import React, { useEffect, useRef } from "react";
import type { Vessel } from "../types/chemistry";
import { computeVisualState, type VisualState } from "./visualStateAdapter";
import { ObjectPool } from "./particlePool";
import { getApparatusDef, getWidthAtY, volumeToHeightRatio, type ApparatusDefinition } from "../data/apparatusDefinitions";

const W = 180;
const H = 210;
const RIM_Y = 18;
const BOTTOM_Y = H - 14;
const MAX_LIQUID_TOP = RIM_Y + 14;
const REFERENCE_ASPECT = 0.82; // 以烧杯的宽高比为基准，其余器皿按比例收窄显示宽度
const BASE_HALF_WIDTH = (W - 36) / 2;

interface Bubble { x: number; y: number; r: number; vy: number; wobble: number; growth: number; color: string; }
interface Steam { x: number; y: number; vy: number; vx: number; r: number; life: number; maxLife: number; }
interface Droplet { x: number; y: number; vy: number; size: number; }
interface Flake { x: number; y: number; vy: number; vx: number; r: number; color: string; texture: string; settled: boolean; }
interface Mist { x: number; y: number; vx: number; vy: number; r: number; life: number; maxLife: number; }
interface Tracer { angle: number; radius: number; speed: number; }

/** 按器皿真实轮廓算出某个像素 y 处的左右内壁 x 坐标 */
function wallXAt(def: ApparatusDefinition, pixelY: number): { left: number; right: number } {
  const yNorm = Math.max(0, Math.min(1, (pixelY - RIM_Y) / (BOTTOM_Y - RIM_Y)));
  const widthFrac = getWidthAtY(def, yNorm);
  const halfWidth = BASE_HALF_WIDTH * Math.min(1, def.aspectRatio / REFERENCE_ASPECT) * widthFrac;
  const cx = W / 2;
  return { left: cx - halfWidth, right: cx + halfWidth };
}

function buildInteriorClipPath(def: ApparatusDefinition): Path2D {
  const p = new Path2D();
  const steps = 48;
  // 左壁：从顶部(开口)下行到底部
  for (let i = 0; i <= steps; i++) {
    const y = RIM_Y + (i / steps) * (BOTTOM_Y - RIM_Y);
    const { left } = wallXAt(def, y);
    if (i === 0) p.moveTo(left, y);
    else p.lineTo(left, y);
  }
  // 底部收口
  const bottomWall = wallXAt(def, BOTTOM_Y);
  p.lineTo(bottomWall.right, BOTTOM_Y);
  // 右壁：从底部回到顶部(开口)
  for (let i = steps; i >= 0; i--) {
    const y = RIM_Y + (i / steps) * (BOTTOM_Y - RIM_Y);
    const { right } = wallXAt(def, y);
    p.lineTo(right, y);
  }
  p.closePath();
  return p;
}

export default function VesselCanvasLayer({
  vessel,
  apparatusId = "beaker",
  highlightZone,
}: {
  vessel: Vessel;
  apparatusId?: string;
  highlightZone?: "gas" | "liquid" | "solid" | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const tRef = useRef(0);
  const prevSolidMassRef = useRef(0);

  const bubblePool = useRef(new ObjectPool<Bubble>(60, () => ({ x: 0, y: 0, r: 0, vy: 0, wobble: 0, growth: 0, color: "" })));
  const steamPool = useRef(new ObjectPool<Steam>(40, () => ({ x: 0, y: 0, vy: 0, vx: 0, r: 0, life: 0, maxLife: 1 })));
  const dropletPool = useRef(new ObjectPool<Droplet>(16, () => ({ x: 0, y: 0, vy: 0, size: 0 })));
  const flakePool = useRef(new ObjectPool<Flake>(80, () => ({ x: 0, y: 0, vy: 0, vx: 0, r: 0, color: "", texture: "crystalline", settled: false })));
  const mistPool = useRef(new ObjectPool<Mist>(50, () => ({ x: 0, y: 0, vx: 0, vy: 0, r: 0, life: 0, maxLife: 1 })));
  const tracerPool = useRef(new ObjectPool<Tracer>(10, () => ({ angle: 0, radius: 0, speed: 0 })));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const def = getApparatusDef(apparatusId);
    const interiorPath = buildInteriorClipPath(def);

    const loop = () => {
      tRef.current += 1;
      const t = tRef.current;
      const vs: VisualState = computeVisualState(vessel);

      ctx.clearRect(0, 0, W, H);

      // 液面高度：按真实非线性"体积→高度"映射(考虑沉淀压缩可用液面空间)
      const totalLiquidMolVolume = vessel.volumeL; // 近似：1L≈1000mL，当前就是容器液相体积
      const fillFraction = Math.max(0, Math.min(1, (totalLiquidMolVolume * 1000) / Math.max(def.capacityMl, 1)));
      const liquidYNorm = def.chemistryCapable ? volumeToHeightRatio(def, fillFraction) : 1;
      const precipPixels = Math.min(26, vs.precipitateLayers.reduce((s, l) => s + l.massG, 0) * 1.6);
      let liquidTopBase = RIM_Y + liquidYNorm * (BOTTOM_Y - RIM_Y);
      liquidTopBase = Math.max(MAX_LIQUID_TOP, Math.min(BOTTOM_Y - 6, liquidTopBase));
      const surfaceAmplitude = 1.2 + vs.boilingIntensity * 5.5;
      const centerX = W / 2;
      const surfaceY = (x: number) =>
        liquidTopBase -
        Math.sin((x - centerX) * 0.09 + t * (0.08 + vs.boilingIntensity * 0.25)) * surfaceAmplitude -
        (vs.isStirring ? Math.cos((x - centerX) * 0.12 + t * 0.15) * 1.2 : 0);

      const wallAtBottom = wallXAt(def, BOTTOM_Y);
      const wallAtRim = wallXAt(def, RIM_Y);

      // ======================= 外部效果（玻璃外侧） =======================
      if (vs.heatIntensity > 0.02) {
        const grad = ctx.createRadialGradient(centerX, BOTTOM_Y + 4, 2, centerX, BOTTOM_Y + 4, 46);
        grad.addColorStop(0, `rgba(255,120,40,${0.55 * vs.heatIntensity})`);
        grad.addColorStop(1, "rgba(255,120,40,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(centerX, BOTTOM_Y + 4, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = `rgba(255,170,90,${0.25 * vs.heatIntensity})`;
        ctx.lineWidth = 1;
        for (let i = 0; i < 3; i++) {
          const bx = wallAtBottom.left + 10 + i * ((wallAtBottom.right - wallAtBottom.left - 20) / 2) + Math.sin(t * 0.05 + i) * 4;
          ctx.beginPath();
          ctx.moveTo(bx, BOTTOM_Y);
          for (let y = BOTTOM_Y; y > BOTTOM_Y - 30; y -= 4) {
            ctx.lineTo(bx + Math.sin((BOTTOM_Y - y) * 0.3 + t * 0.2 + i) * 3, y);
          }
          ctx.stroke();
        }
      }

      if (vs.thermalVisual.exothermicIntensity > 0.1) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 0.2);
        ctx.strokeStyle = `rgba(255,70,60,${0.25 * vs.thermalVisual.exothermicIntensity * pulse})`;
        ctx.lineWidth = 3 + 2 * pulse;
        ctx.strokeRect(wallAtRim.left - 6, RIM_Y - 4, wallAtBottom.right - wallAtRim.left + 12, BOTTOM_Y - RIM_Y + 8);
      }

      if (vs.thermalVisual.endothermicIntensity > 0.15) {
        ctx.save();
        ctx.globalAlpha = vs.thermalVisual.endothermicIntensity * 0.5;
        ctx.fillStyle = "rgba(200,230,255,0.9)";
        for (let i = 0; i < 40; i++) {
          const fx = wallAtRim.left - 4 + ((i * 37 + (t * 0.3) % 20) % (wallAtBottom.right - wallAtRim.left + 8));
          const fy = RIM_Y + ((i * 53) % (BOTTOM_Y - RIM_Y));
          ctx.fillRect(fx, fy, 2, 2);
        }
        ctx.restore();
        if (vs.thermalVisual.endothermicIntensity > 0.65 && Math.random() < 0.3) {
          mistPool.current.spawn((m) => {
            m.x = wallAtRim.left + Math.random() * (wallAtRim.right - wallAtRim.left);
            m.y = RIM_Y - 2;
            m.vx = (Math.random() - 0.5) * 0.3;
            m.vy = 0.3 + Math.random() * 0.3;
            m.r = 3 + Math.random() * 4;
            m.life = 0; m.maxLife = 60 + Math.random() * 40;
          });
        }
      }

      // ======================= 裁剪进器皿内部 =======================
      ctx.save();
      ctx.clip(interiorPath);

      let cursorY = BOTTOM_Y - precipPixels;
      const liquidHeightTotal = Math.max(1, cursorY - liquidTopBase);
      for (let i = vs.liquidPhases.length - 1; i >= 0; i--) {
        const layer = vs.liquidPhases[i];
        const bandH = Math.max(2, liquidHeightTotal * layer.heightFraction);
        const wTop = wallXAt(def, cursorY - bandH);
        const wBot = wallXAt(def, cursorY);
        ctx.fillStyle = layer.colorRGBA;
        ctx.beginPath();
        ctx.moveTo(wBot.left, cursorY);
        ctx.lineTo(wTop.left, cursorY - bandH);
        ctx.lineTo(wTop.right, cursorY - bandH);
        ctx.lineTo(wBot.right, cursorY);
        ctx.closePath();
        ctx.fill();
        if (layer.turbidity > 0.05) {
          ctx.save();
          ctx.globalAlpha = Math.min(0.5, layer.turbidity);
          ctx.fillStyle = "rgba(255,255,255,0.5)";
          for (let k = 0; k < 18; k++) {
            const py = cursorY - Math.random() * bandH;
            const w = wallXAt(def, py);
            const px = w.left + Math.random() * (w.right - w.left);
            ctx.beginPath();
            ctx.arc(px, py, 0.6 + Math.random(), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
        cursorY -= bandH;
      }
      // 波动真实液面
      ctx.fillStyle = vs.liquidPhases[vs.liquidPhases.length - 1]?.colorRGBA ?? "rgba(190,225,245,0.35)";
      ctx.beginPath();
      const wFloor = wallXAt(def, cursorY + 30);
      ctx.moveTo(wFloor.left, cursorY + 30);
      const wTopEdge = wallXAt(def, liquidTopBase);
      for (let x = wTopEdge.left; x <= wTopEdge.right; x += 3) ctx.lineTo(x, surfaceY(x));
      ctx.lineTo(wFloor.right, cursorY + 30);
      ctx.closePath();
      ctx.fill();

      for (const g of vs.gasEvolution) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.35, g.rate * 0.4);
        ctx.fillStyle = g.colorRGBA;
        const wGas = wallXAt(def, (RIM_Y + liquidTopBase) / 2);
        ctx.fillRect(wGas.left, RIM_Y, wGas.right - wGas.left, liquidTopBase - RIM_Y);
        ctx.restore();
      }

      const bubbleSpawnChance = def.chemistryCapable ? vs.boilingIntensity * 0.9 + vs.gasEvolution.reduce((s, g) => s + g.rate, 0) * 0.4 : 0;
      if (Math.random() < bubbleSpawnChance) {
        const g = vs.gasEvolution[0];
        const wBase = wallXAt(def, BOTTOM_Y - precipPixels - 2);
        bubblePool.current.spawn((b) => {
          b.x = wBase.left + 4 + Math.random() * Math.max(2, wBase.right - wBase.left - 8);
          b.y = BOTTOM_Y - precipPixels - 2;
          b.r = 1 + Math.random() * (1.5 + vs.boilingIntensity * 2.5);
          b.vy = 0.4 + Math.random() * 0.6 + vs.boilingIntensity * 0.8;
          b.wobble = Math.random() * Math.PI * 2;
          b.growth = 0.01 + vs.boilingIntensity * 0.03;
          b.color = g ? g.colorRGBA : "rgba(255,255,255,0.55)";
        });
      }
      bubblePool.current.forEachAlive((b) => {
        b.y -= b.vy;
        b.x += Math.sin(b.wobble + b.y * 0.1) * 0.4;
        b.r += b.growth;
        const surf = surfaceY(b.x);
        if (b.y <= surf) return false;
        ctx.beginPath();
        ctx.fillStyle = b.color;
        ctx.globalAlpha = 0.75;
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        return true;
      });

      // 沉淀层
      let py = BOTTOM_Y;
      const totalPrecipMass = vs.precipitateLayers.reduce((s, l) => s + l.massG, 0) || 1;
      for (const layer of [...vs.precipitateLayers].reverse()) {
        const h = Math.max(1.5, (layer.massG / totalPrecipMass) * precipPixels);
        const wBand = wallXAt(def, py - h / 2);
        if (layer.texture === "flocculent") {
          ctx.save();
          ctx.globalAlpha = 0.75;
          ctx.fillStyle = layer.colorRGBA;
          for (let i = 0; i < 14; i++) {
            const fx = wBand.left + Math.random() * Math.max(2, wBand.right - wBand.left);
            const fy = py - Math.random() * h;
            ctx.beginPath();
            ctx.arc(fx, fy, 3 + Math.random() * 3, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        } else if (layer.texture === "crystalline") {
          ctx.fillStyle = layer.colorRGBA;
          ctx.fillRect(wBand.left, py - h, Math.max(2, wBand.right - wBand.left), h);
          ctx.save();
          ctx.globalAlpha = 0.6;
          ctx.fillStyle = "rgba(255,255,255,0.8)";
          for (let i = 0; i < 10; i++) {
            const fx = wBand.left + Math.random() * Math.max(2, wBand.right - wBand.left);
            const fy = py - Math.random() * h;
            ctx.fillRect(fx, fy, 1, 1);
          }
          ctx.restore();
        } else {
          ctx.save();
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = layer.colorRGBA;
          for (let i = 0; i < 30; i++) {
            const fx = wBand.left + Math.random() * Math.max(2, wBand.right - wBand.left);
            const fy = py - Math.random() * h;
            ctx.fillRect(fx, fy, 1, 1);
          }
          ctx.restore();
        }
        py -= h;
      }

      const curSolidMass = vs.precipitateLayers.reduce((s, l) => s + l.massG, 0);
      if (curSolidMass > prevSolidMassRef.current + 0.0005) {
        const topLayer = vs.precipitateLayers[0];
        const wTopBand = wallXAt(def, liquidTopBase + 5);
        for (let i = 0; i < 4; i++) {
          flakePool.current.spawn((f) => {
            f.x = wTopBand.left + Math.random() * Math.max(2, wTopBand.right - wTopBand.left);
            f.y = liquidTopBase + Math.random() * 10;
            f.vy = topLayer?.texture === "crystalline" ? 1.6 + Math.random() : 0.4 + Math.random() * 0.4;
            f.vx = (Math.random() - 0.5) * 0.3;
            f.r = 1.5 + Math.random() * 1.5;
            f.color = topLayer?.colorRGBA ?? "rgba(220,220,220,0.8)";
            f.texture = topLayer?.texture ?? "crystalline";
            f.settled = false;
          });
        }
      }
      prevSolidMassRef.current = curSolidMass;
      flakePool.current.forEachAlive((f) => {
        f.y += f.vy;
        f.x += f.vx;
        if (f.y > BOTTOM_Y - precipPixels) return false;
        ctx.save();
        ctx.globalAlpha = f.texture === "crystalline" ? 0.9 : 0.5;
        ctx.fillStyle = f.color;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return true;
      });

      if (vs.isStirring && def.chemistryCapable) {
        const stirAngle = t * 0.25;
        const wStir = wallXAt(def, BOTTOM_Y - precipPixels - 3);
        ctx.save();
        ctx.translate((wStir.left + wStir.right) / 2, BOTTOM_Y - precipPixels - 3);
        ctx.rotate(stirAngle);
        const stirHalf = Math.max(4, (wStir.right - wStir.left) * 0.4);
        ctx.fillStyle = "rgba(240,240,245,0.9)";
        ctx.fillRect(-stirHalf, -1.6, stirHalf * 2, 3.2);
        ctx.restore();

        if (Math.random() < 0.3) {
          tracerPool.current.spawn((tr) => {
            tr.angle = Math.random() * Math.PI * 2;
            tr.radius = 6 + Math.random() * 14;
            tr.speed = 0.08 + Math.random() * 0.06;
          });
        }
        tracerPool.current.forEachAlive((tr) => {
          tr.angle += tr.speed;
          tr.radius -= 0.03;
          if (tr.radius < 2) return false;
          const px = centerX + Math.cos(tr.angle) * tr.radius;
          const pyv = surfaceY(px) + 6;
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          ctx.beginPath();
          ctx.arc(px, pyv, 1, 0, Math.PI * 2);
          ctx.fill();
          return true;
        });
      }

      ctx.restore(); // 结束裁剪

      if (highlightZone) {
        const pulse = 0.55 + 0.45 * Math.sin(t * 0.3);
        let zoneTop = RIM_Y, zoneBottom = liquidTopBase;
        if (highlightZone === "liquid") { zoneTop = liquidTopBase; zoneBottom = BOTTOM_Y - precipPixels; }
        else if (highlightZone === "solid") { zoneTop = BOTTOM_Y - precipPixels; zoneBottom = BOTTOM_Y; }
        ctx.save();
        ctx.strokeStyle = `rgba(57,214,196,${0.55 + 0.4 * pulse})`;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(wallAtRim.left - 3, zoneTop, wallAtBottom.right - wallAtRim.left + 6, Math.max(2, zoneBottom - zoneTop));
        ctx.fillStyle = `rgba(57,214,196,${0.08 * pulse})`;
        ctx.fillRect(wallAtRim.left - 3, zoneTop, wallAtBottom.right - wallAtRim.left + 6, Math.max(2, zoneBottom - zoneTop));
        ctx.restore();
      }

      // 玻璃轮廓
      ctx.strokeStyle = "#5c6b85";
      ctx.lineWidth = 2;
      ctx.stroke(interiorPath);

      // 蒸汽/挂壁水珠
      const steamChance = Math.max(vs.boilingIntensity * 0.5, vs.thermalVisual.exothermicIntensity * 0.3);
      if (Math.random() < steamChance) {
        const wRim = wallXAt(def, liquidTopBase - 2);
        steamPool.current.spawn((s) => {
          s.x = wRim.left + 6 + Math.random() * Math.max(2, wRim.right - wRim.left - 12);
          s.y = liquidTopBase - 2;
          s.vy = -(0.3 + Math.random() * 0.4 + vs.boilingIntensity * 0.4);
          s.vx = (Math.random() - 0.5) * 0.3;
          s.r = 3 + Math.random() * 3;
          s.life = 0;
          s.maxLife = 70 + Math.random() * 50;
        });
      }
      steamPool.current.forEachAlive((s) => {
        s.life += 1;
        s.y += s.vy;
        s.x += s.vx;
        s.r += 0.03;
        if (s.life > s.maxLife || s.y < -10) return false;
        const alpha = 0.4 * (1 - s.life / s.maxLife);
        ctx.beginPath();
        ctx.fillStyle = `rgba(255,255,255,${alpha})`;
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });

      if (vs.boilingIntensity > 0.1 && Math.random() < 0.05) {
        const wNeck = wallXAt(def, RIM_Y + (liquidTopBase - RIM_Y) * Math.random());
        dropletPool.current.spawn((d) => {
          d.x = Math.random() < 0.5 ? wNeck.left + 2 : wNeck.right - 2;
          d.y = RIM_Y + Math.random() * (liquidTopBase - RIM_Y - 10);
          d.vy = 0.15 + Math.random() * 0.15;
          d.size = 1 + Math.random() * 1.2;
        });
      }
      dropletPool.current.forEachAlive((d) => {
        d.y += d.vy;
        if (d.y > liquidTopBase) return false;
        ctx.beginPath();
        ctx.fillStyle = "rgba(220,240,255,0.65)";
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });

      mistPool.current.forEachAlive((m) => {
        m.life += 1;
        m.x += m.vx;
        m.y += m.vy;
        if (m.life > m.maxLife || m.y > BOTTOM_Y + 20) return false;
        const alpha = 0.35 * (1 - m.life / m.maxLife);
        ctx.beginPath();
        ctx.fillStyle = `rgba(230,245,255,${alpha})`;
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
        return true;
      });

      if (vessel.isSealed) {
        ctx.strokeStyle = "rgba(122,162,255,0.8)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(wallAtRim.left - 2, RIM_Y);
        ctx.lineTo(wallAtRim.right + 2, RIM_Y);
        ctx.stroke();
        ctx.fillStyle = vessel.pressureAtm > 3 ? "rgba(255,93,108,0.9)" : "rgba(122,162,255,0.9)";
        ctx.font = "9px sans-serif";
        ctx.fillText(`${vessel.pressureAtm.toFixed(1)}atm`, wallAtBottom.right - 34, RIM_Y - 4);
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(rafRef.current);
      bubblePool.current.killAll();
      steamPool.current.killAll();
      dropletPool.current.killAll();
      flakePool.current.killAll();
      mistPool.current.killAll();
      tracerPool.current.killAll();
    };
  }, [vessel, apparatusId, highlightZone]);

  return <canvas ref={canvasRef} width={W} height={H} style={{ width: "100%", display: "block", borderRadius: 8 }} />;
}

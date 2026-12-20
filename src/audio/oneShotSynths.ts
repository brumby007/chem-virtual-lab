// src/audio/oneShotSynths.ts
// 一次性交互与反应音效：玻璃碰撞、倒水、撒粉、爆鸣、玻璃裂纹等。
// 每个函数都会在播放结束后自行 stop()+disconnect()，不留下悬挂节点。
import type { NoiseBuffers } from "./noiseBuffers";

function humanizePitch(): number {
  return 1 + (Math.random() * 2 - 1) * 0.065; // ±6.5% 随机音高微调
}

function scheduleCleanup(nodes: AudioScheduledSourceNode[], others: AudioNode[], delayMs: number) {
  setTimeout(() => {
    for (const n of nodes) {
      try { n.stop(); } catch { /* 可能已停止 */ }
      try { n.disconnect(); } catch { /* ignore */ }
    }
    for (const n of others) {
      try { n.disconnect(); } catch { /* ignore */ }
    }
  }, delayMs + 40);
}

/** 玻璃器皿碰撞/放置："叮"的清脆轻响：3个非谐波高频泛音 + 极短起音 + 指数衰减 */
export function playGlassClink(ctx: AudioContext, dest: AudioNode, size: "large" | "small" = "large") {
  const now = ctx.currentTime;
  const baseShift = size === "large" ? 0.75 : 1.35;
  const partials = [2150, 3920, 5780].map((f) => f * baseShift * humanizePitch());
  const bus = ctx.createGain();
  bus.gain.value = 0.5;
  bus.connect(dest);
  const oscs: AudioScheduledSourceNode[] = [];
  for (const freq of partials) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.35, now + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12 + Math.random() * 0.12);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.3);
    oscs.push(osc);
  }
  scheduleCleanup(oscs, [bus], 320);
}

/** 倾倒水流声：带通滤波噪声 + 滤波中心频率随目标液面高度占比(0~1)从450Hz线性升到1350Hz */
export function playPourWater(ctx: AudioContext, dest: AudioNode, buffers: NoiseBuffers, fillRatio: number, durationMs = 550) {
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = buffers.white;
  src.loop = true;
  const bandpass = ctx.createBiquadFilter();
  bandpass.type = "bandpass";
  bandpass.Q.value = 1.1;
  const startFreq = 450;
  const endFreq = 450 + fillRatio * (1350 - 450);
  bandpass.frequency.setValueAtTime(startFreq, now);
  bandpass.frequency.linearRampToValueAtTime(endFreq, now + durationMs / 1000);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.28, now + 0.04);
  gain.gain.setTargetAtTime(0, now + durationMs / 1000 - 0.08, 0.06);
  src.connect(bandpass).connect(gain).connect(dest);
  src.start(now);
  src.stop(now + durationMs / 1000 + 0.2);
  scheduleCleanup([src], [bandpass, gain], durationMs + 200);
}

/** 粉末试剂倾泻声：短促细腻的高频滤波噪声"沙沙"声 */
export function playPowderPour(ctx: AudioContext, dest: AudioNode, buffers: NoiseBuffers) {
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = buffers.white;
  src.loop = true;
  const hp = ctx.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 3200 * humanizePitch();
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.18, now + 0.05);
  gain.gain.setTargetAtTime(0, now + 0.35, 0.08);
  src.connect(hp).connect(gain).connect(dest);
  src.start(now);
  src.stop(now + 0.65);
  scheduleCleanup([src], [hp, gain], 650);
}

/** 颗粒/块状固体落底：3~5颗错落延迟清脆微响，若落入液体则额外叠加一次"扑通"水滴扫频 */
export function playGranularDrop(ctx: AudioContext, dest: AudioNode, intoLiquid: boolean) {
  const now = ctx.currentTime;
  const count = 3 + Math.floor(Math.random() * 3);
  const oscs: AudioScheduledSourceNode[] = [];
  const gains: AudioNode[] = [];
  for (let i = 0; i < count; i++) {
    const delay = (0.025 + Math.random() * 0.035) * i;
    const t = now + delay;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = (900 + Math.random() * 500) * humanizePitch();
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.1);
    oscs.push(osc);
    gains.push(g);
  }
  if (intoLiquid) {
    const splashT = now + 0.05 * count;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(700, splashT);
    osc.frequency.exponentialRampToValueAtTime(140, splashT + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, splashT);
    g.gain.linearRampToValueAtTime(0.3, splashT + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, splashT + 0.18);
    osc.connect(g).connect(dest);
    osc.start(splashT);
    osc.stop(splashT + 0.2);
    oscs.push(osc);
    gains.push(g);
  }
  scheduleCleanup(oscs, gains, 500);
}

/** 沉淀/析晶生成：极克制的微弱水晶感高音泛音提示 */
export function playPrecipitateChime(ctx: AudioContext, dest: AudioNode) {
  const now = ctx.currentTime;
  const freqs = [1760, 2637].map((f) => f * humanizePitch());
  const oscs: AudioScheduledSourceNode[] = [];
  const gains: AudioNode[] = [];
  for (const f of freqs) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(0.09, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    osc.connect(g).connect(dest);
    osc.start(now);
    osc.stop(now + 0.55);
    oscs.push(osc);
    gains.push(g);
  }
  scheduleCleanup(oscs, gains, 600);
}

/** 氢气燃着木条检验："噗/啪"爆鸣：快速下扫正弦冲击 + 瞬态噪声爆发 */
export function playPopTest(ctx: AudioContext, dest: AudioNode, buffers: NoiseBuffers) {
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(320 * humanizePitch(), now);
  osc.frequency.exponentialRampToValueAtTime(45, now + 0.09);
  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(0.5, now);
  oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

  const noise = ctx.createBufferSource();
  noise.buffer = buffers.white;
  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = "bandpass";
  noiseFilter.frequency.value = 1800;
  noiseFilter.Q.value = 0.6;
  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.4, now);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

  osc.connect(oscGain).connect(dest);
  noise.connect(noiseFilter).connect(noiseGain).connect(dest);
  osc.start(now); osc.stop(now + 0.15);
  noise.start(now); noise.stop(now + 0.08);
  scheduleCleanup([osc, noise], [oscGain, noiseFilter, noiseGain], 200);
}

/** 超压/危险事故：玻璃应力裂纹脆响 + 柔和但不刺耳的实验室双音安全提示音 */
export function playGlassCrackAndAlert(ctx: AudioContext, dest: AudioNode, buffers: NoiseBuffers) {
  const now = ctx.currentTime;
  // 裂纹：尖锐瞬态冲击 + 高频碎裂微声
  const crackNoise = ctx.createBufferSource();
  crackNoise.buffer = buffers.white;
  const crackFilter = ctx.createBiquadFilter();
  crackFilter.type = "highpass";
  crackFilter.frequency.value = 4500;
  const crackGain = ctx.createGain();
  crackGain.gain.setValueAtTime(0.55, now);
  crackGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
  crackNoise.connect(crackFilter).connect(crackGain).connect(dest);
  crackNoise.start(now);
  crackNoise.stop(now + 0.15);

  // 双音安全提示音（柔和、不刺耳）
  const beepFreqs = [880, 660];
  const oscs: AudioScheduledSourceNode[] = [crackNoise];
  const others: AudioNode[] = [crackFilter, crackGain];
  beepFreqs.forEach((f, i) => {
    const t = now + 0.2 + i * 0.22;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + 0.25);
    oscs.push(osc);
    others.push(g);
  });
  scheduleCleanup(oscs, others, 800);
}

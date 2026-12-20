// src/audio/continuousSynths.ts
// 持续性物理过程音效：沸腾、产气、搅拌、火焰、结霜、通风橱。
// 所有节点在创建时一次性接好，之后只通过 setTargetAtTime 平滑调节增益/频率，
// 绝不每帧创建销毁，避免咔哒爆音与内存泄漏。
import type { NoiseBuffers } from "./noiseBuffers";

const SMOOTH_FAST = 0.05;
const SMOOTH_SLOW = 0.15;

/** 兜底：任何 NaN/Infinity 写入 AudioParam 都会抛未捕获异常，统一钳制为有限值 */
function finiteOrZero(x: number): number {
  return Number.isFinite(x) ? x : 0;
}

function loopingNoise(ctx: AudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.start();
  return src;
}

function humanize(): number {
  return 1 + (Math.random() * 2 - 1) * 0.07;
}

// ---------------------------------------------------------------------------
// 沸腾语音：预沸细密气泡 + 中沸"咕嘟"脉冲 + 剧烈翻滚湍流 + 蒸汽嘶嘶
// ---------------------------------------------------------------------------
export interface BoilingVoice {
  update: (heatIntensity: number, boilingIntensity: number) => void;
  maybeTriggerBubble: () => void;
  dispose: () => void;
}

export function createBoilingVoice(ctx: AudioContext, buffers: NoiseBuffers, dest: AudioNode): BoilingVoice {
  // 预热底噪：低通粉红噪声
  const preheatSrc = loopingNoise(ctx, buffers.pink);
  const preheatFilter = ctx.createBiquadFilter();
  preheatFilter.type = "lowpass";
  preheatFilter.frequency.value = 900;
  const preheatGain = ctx.createGain();
  preheatGain.gain.value = 0;
  preheatSrc.connect(preheatFilter).connect(preheatGain).connect(dest);

  // 剧烈翻滚湍流：带通布朗噪声 80~250Hz
  const turbulentSrc = loopingNoise(ctx, buffers.brown);
  const turbulentFilter = ctx.createBiquadFilter();
  turbulentFilter.type = "bandpass";
  turbulentFilter.frequency.value = 160;
  turbulentFilter.Q.value = 0.8;
  const turbulentGain = ctx.createGain();
  turbulentGain.gain.value = 0;
  turbulentSrc.connect(turbulentFilter).connect(turbulentGain).connect(dest);

  // 蒸汽嘶嘶：高通白噪声
  const steamSrc = loopingNoise(ctx, buffers.white);
  const steamFilter = ctx.createBiquadFilter();
  steamFilter.type = "highpass";
  steamFilter.frequency.value = 5000;
  const steamGain = ctx.createGain();
  steamGain.gain.value = 0;
  steamSrc.connect(steamFilter).connect(steamGain).connect(dest);

  const bubbleBus = ctx.createGain();
  bubbleBus.gain.value = 0.6;
  bubbleBus.connect(dest);

  let lastBoilingIntensity = 0;

  const update = (heatIntensityIn: number, boilingIntensityIn: number) => {
    const heatIntensity = finiteOrZero(heatIntensityIn);
    const boilingIntensity = Math.max(0, finiteOrZero(boilingIntensityIn));
    lastBoilingIntensity = boilingIntensity;
    const t = ctx.currentTime;
    // 预沸阶段 0.05~0.35：轻柔底噪
    const preheatTarget = boilingIntensity > 0.02 && boilingIntensity < 0.5 ? Math.min(0.12, boilingIntensity * 0.3) : (boilingIntensity >= 0.5 ? 0.04 : 0);
    preheatGain.gain.setTargetAtTime(preheatTarget, t, SMOOTH_SLOW);

    // 剧烈翻滚 0.75~1.0
    const turbulentTarget = boilingIntensity > 0.7 ? (boilingIntensity - 0.7) / 0.3 * 0.22 : 0;
    turbulentGain.gain.setTargetAtTime(turbulentTarget, t, SMOOTH_SLOW);

    // 蒸汽嘶嘶随沸腾强度 + 加热强度上升
    const steamTarget = Math.max(0, (boilingIntensity - 0.3)) * 0.18 + heatIntensity * 0.02;
    steamGain.gain.setTargetAtTime(steamTarget, t, SMOOTH_SLOW);
  };

  /** 由同步循环按概率调用：泊松随机间隔生成"咕嘟"气泡脉冲，密度随 boilingIntensity 提升 */
  const maybeTriggerBubble = () => {
    if (lastBoilingIntensity < 0.35) return;
    const chance = Math.min(0.9, (lastBoilingIntensity - 0.35) / 0.65) * 0.5;
    if (Math.random() > chance) return;
    const now = ctx.currentTime;
    const dur = (0.035 + Math.random() * 0.035);
    const osc = ctx.createOscillator();
    osc.type = "sine";
    const f0 = 220 * humanize();
    const f1 = 580 * humanize();
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.linearRampToValueAtTime(f1, now + dur);
    const g = ctx.createGain();
    const vol = 0.08 + lastBoilingIntensity * 0.12;
    g.gain.setValueAtTime(0, now);
    g.gain.linearRampToValueAtTime(vol, now + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur * 1.6);
    osc.connect(g).connect(bubbleBus);
    osc.start(now);
    osc.stop(now + dur * 2);
    setTimeout(() => { try { osc.disconnect(); g.disconnect(); } catch { /* noop */ } }, dur * 2000 + 50);
  };

  const dispose = () => {
    for (const n of [preheatSrc, turbulentSrc, steamSrc]) {
      try { n.stop(); n.disconnect(); } catch { /* noop */ }
    }
    for (const n of [preheatFilter, preheatGain, turbulentFilter, turbulentGain, steamFilter, steamGain, bubbleBus]) {
      try { n.disconnect(); } catch { /* noop */ }
    }
  };

  return { update, maybeTriggerBubble, dispose };
}

// ---------------------------------------------------------------------------
// 化学产气嘶嘶声：白噪声 + 高Q带通(2800~5500Hz) + 振幅包络调制
// ---------------------------------------------------------------------------
export interface GasHissVoice {
  update: (rate: number) => void;
  dispose: () => void;
}

export function createGasHissVoice(ctx: AudioContext, buffers: NoiseBuffers, dest: AudioNode): GasHissVoice {
  const src = loopingNoise(ctx, buffers.white);
  const bandpass = ctx.createBiquadFilter();
  bandpass.type = "bandpass";
  bandpass.Q.value = 6;
  bandpass.frequency.value = 2800;
  const gain = ctx.createGain();
  gain.gain.value = 0;

  // 用一个慢速 LFO 调制增益，制造"绵密沙沙"的不规则起伏质感，而非恒定音量
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 7 + Math.random() * 4;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0;
  lfo.connect(lfoGain).connect(gain.gain);
  lfo.start();

  src.connect(bandpass).connect(gain).connect(dest);

  const update = (rateIn: number) => {
    const rate = Math.max(0, finiteOrZero(rateIn));
    const t = ctx.currentTime;
    gain.gain.setTargetAtTime(rate * 0.22, t, SMOOTH_FAST);
    lfoGain.gain.setTargetAtTime(rate * 0.06, t, SMOOTH_FAST);
    bandpass.frequency.setTargetAtTime(2800 + rate * 2700, t, SMOOTH_SLOW);
  };

  const dispose = () => {
    try { src.stop(); src.disconnect(); } catch { /* noop */ }
    try { lfo.stop(); lfo.disconnect(); } catch { /* noop */ }
    for (const n of [bandpass, gain, lfoGain]) { try { n.disconnect(); } catch { /* noop */ } }
  };

  return { update, dispose };
}

// ---------------------------------------------------------------------------
// 吸热结霜与极低温浴：高频冰晶脆裂(脉冲) + 窄带寒气流动声(持续)
// ---------------------------------------------------------------------------
export interface FrostVoice {
  update: (endothermicIntensity: number) => void;
  maybeTriggerCrackle: () => void;
  dispose: () => void;
}

export function createFrostVoice(ctx: AudioContext, buffers: NoiseBuffers, dest: AudioNode): FrostVoice {
  const flowSrc = loopingNoise(ctx, buffers.pink);
  const flowFilter = ctx.createBiquadFilter();
  flowFilter.type = "bandpass";
  flowFilter.frequency.value = 1200;
  flowFilter.Q.value = 2;
  const flowGain = ctx.createGain();
  flowGain.gain.value = 0;
  flowSrc.connect(flowFilter).connect(flowGain).connect(dest);

  const crackleBus = ctx.createGain();
  crackleBus.gain.value = 0.5;
  crackleBus.connect(dest);

  let lastIntensity = 0;

  const update = (endothermicIntensityIn: number) => {
    const endothermicIntensity = Math.max(0, finiteOrZero(endothermicIntensityIn));
    lastIntensity = endothermicIntensity;
    flowGain.gain.setTargetAtTime(endothermicIntensity * 0.1, ctx.currentTime, SMOOTH_SLOW);
  };

  const maybeTriggerCrackle = () => {
    if (lastIntensity < 0.15) return;
    if (Math.random() > lastIntensity * 0.25) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffers.white;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = (5500 + Math.random() * 3500) * humanize();
    const g = ctx.createGain();
    const dur = 0.005 + Math.random() * 0.01;
    g.gain.setValueAtTime(0.25 * lastIntensity, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    src.connect(hp).connect(g).connect(crackleBus);
    src.start(now);
    src.stop(now + dur + 0.02);
    setTimeout(() => { try { src.disconnect(); hp.disconnect(); g.disconnect(); } catch { /* noop */ } }, dur * 1000 + 60);
  };

  const dispose = () => {
    try { flowSrc.stop(); flowSrc.disconnect(); } catch { /* noop */ }
    for (const n of [flowFilter, flowGain, crackleBus]) { try { n.disconnect(); } catch { /* noop */ } }
  };

  return { update, maybeTriggerCrackle, dispose };
}

// ---------------------------------------------------------------------------
// 仪器运转底噪：本生灯/加热呼呼声 + 磁力搅拌嗡鸣与节律碰壁 + 通风橱抽风声
// ---------------------------------------------------------------------------
export interface InstrumentVoice {
  updateHeater: (active: boolean, intensity: number) => void;
  updateStirrer: (active: boolean) => void;
  updateVentilation: (active: boolean) => void;
  maybeTriggerStirKnock: () => void;
  dispose: () => void;
}

export function createInstrumentVoice(ctx: AudioContext, buffers: NoiseBuffers, dest: AudioNode): InstrumentVoice {
  // 本生灯/加热呼呼声
  const heaterSrc = loopingNoise(ctx, buffers.brown);
  const heaterFilter = ctx.createBiquadFilter();
  heaterFilter.type = "bandpass";
  heaterFilter.frequency.value = 220;
  heaterFilter.Q.value = 0.7;
  const heaterGain = ctx.createGain();
  heaterGain.gain.value = 0;
  heaterSrc.connect(heaterFilter).connect(heaterGain).connect(dest);

  // 磁力搅拌低沉嗡鸣
  const stirOsc = ctx.createOscillator();
  stirOsc.type = "sine";
  stirOsc.frequency.value = 55;
  const stirGain = ctx.createGain();
  stirGain.gain.value = 0;
  stirOsc.connect(stirGain).connect(dest);
  stirOsc.start();

  const knockBus = ctx.createGain();
  knockBus.gain.value = 0.3;
  knockBus.connect(dest);

  // 通风橱稳定抽风声
  const ventSrc = loopingNoise(ctx, buffers.white);
  const ventFilter = ctx.createBiquadFilter();
  ventFilter.type = "lowpass";
  ventFilter.frequency.value = 1500;
  const ventGain = ctx.createGain();
  ventGain.gain.value = 0;
  ventSrc.connect(ventFilter).connect(ventGain).connect(dest);

  const updateHeater = (active: boolean, intensity: number) => {
    heaterGain.gain.setTargetAtTime(active ? 0.05 + Math.max(0, finiteOrZero(intensity)) * 0.1 : 0, ctx.currentTime, SMOOTH_SLOW);
  };
  const updateStirrer = (active: boolean) => {
    stirGain.gain.setTargetAtTime(active ? 0.035 : 0, ctx.currentTime, SMOOTH_SLOW);
  };
  const updateVentilation = (active: boolean) => {
    ventGain.gain.setTargetAtTime(active ? 0.07 : 0, ctx.currentTime, SMOOTH_SLOW);
  };
  const maybeTriggerStirKnock = () => {
    if (stirGain.gain.value < 0.01) return;
    if (Math.random() > 0.08) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 180 * humanize();
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    osc.connect(g).connect(knockBus);
    osc.start(now);
    osc.stop(now + 0.08);
    setTimeout(() => { try { osc.disconnect(); g.disconnect(); } catch { /* noop */ } }, 120);
  };

  const dispose = () => {
    for (const n of [heaterSrc, ventSrc]) { try { n.stop(); n.disconnect(); } catch { /* noop */ } }
    try { stirOsc.stop(); stirOsc.disconnect(); } catch { /* noop */ }
    for (const n of [heaterFilter, heaterGain, stirGain, knockBus, ventFilter, ventGain]) {
      try { n.disconnect(); } catch { /* noop */ }
    }
  };

  return { updateHeater, updateStirrer, updateVentilation, maybeTriggerStirKnock, dispose };
}

// src/audio/LabAudioEngine.ts
// 单例总控：管理 AudioContext 生命周期、主音量、静音开关、防削波压缩器、
// 多容器混音权重（当前选中100% / 其他反应中容器25%环境底噪）。
import { createNoiseBuffers, type NoiseBuffers } from "./noiseBuffers";
import { createBoilingVoice, createGasHissVoice, createFrostVoice, createInstrumentVoice,
  type BoilingVoice, type GasHissVoice, type FrostVoice, type InstrumentVoice } from "./continuousSynths";
import * as oneShot from "./oneShotSynths";

interface VesselChannel {
  bus: GainNode; // 该容器的权重总线（100% 选中 / 25% 环境底噪）
  boiling: BoilingVoice;
  gasHiss: GasHissVoice;
  frost: FrostVoice;
  instruments: InstrumentVoice;
}

const SELECTED_WEIGHT = 1.0;
const AMBIENT_WEIGHT = 0.25;
const WEIGHT_SMOOTH = 0.12;

class LabAudioEngineImpl {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private buffers: NoiseBuffers | null = null;
  private channels = new Map<string, VesselChannel>();
  private muted = false;
  private masterVolume = 0.8;
  private unlocked = false;
  private wasRunningBeforeHide = false;

  /** 在用户首次点击/拖拽页面任意位置时调用：静默初始化并 resume() AudioContext */
  unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new AC();
    this.buffers = createNoiseBuffers(this.ctx);

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 24;
    this.compressor.ratio.value = 8;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.25;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;

    this.masterGain.connect(this.compressor).connect(this.ctx.destination);

    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => undefined);
  }

  private handleVisibilityChange = () => {
    if (!this.ctx) return;
    if (document.hidden) {
      this.wasRunningBeforeHide = this.ctx.state === "running";
      if (this.wasRunningBeforeHide) this.ctx.suspend().catch(() => undefined);
    } else if (this.wasRunningBeforeHide) {
      this.ctx.resume().catch(() => undefined);
    }
  };

  isReady(): boolean {
    return this.unlocked && !!this.ctx && !!this.masterGain;
  }

  setMasterVolume(v: number): void {
    this.masterVolume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.masterVolume, this.ctx.currentTime, WEIGHT_SMOOTH);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.masterVolume, this.ctx.currentTime, WEIGHT_SMOOTH);
    }
  }

  getMuted(): boolean {
    return this.muted;
  }

  private getOrCreateChannel(vesselId: string): VesselChannel | null {
    if (!this.ctx || !this.masterGain || !this.buffers) return null;
    let ch = this.channels.get(vesselId);
    if (ch) return ch;
    const bus = this.ctx.createGain();
    bus.gain.value = AMBIENT_WEIGHT;
    bus.connect(this.masterGain);
    ch = {
      bus,
      boiling: createBoilingVoice(this.ctx, this.buffers, bus),
      gasHiss: createGasHissVoice(this.ctx, this.buffers, bus),
      frost: createFrostVoice(this.ctx, this.buffers, bus),
      instruments: createInstrumentVoice(this.ctx, this.buffers, bus),
    };
    this.channels.set(vesselId, ch);
    return ch;
  }

  disposeVessel(vesselId: string): void {
    const ch = this.channels.get(vesselId);
    if (!ch) return;
    ch.boiling.dispose();
    ch.gasHiss.dispose();
    ch.frost.dispose();
    ch.instruments.dispose();
    try { ch.bus.disconnect(); } catch { /* noop */ }
    this.channels.delete(vesselId);
  }

  /** 每帧/每次同步调用：把 visualStateAdapter 的连续参数喂给对应容器的持续性音效 */
  syncVessel(
    vesselId: string,
    isSelected: boolean,
    params: {
      heatIntensity: number;
      boilingIntensity: number;
      gasRate: number;
      endothermicIntensity: number;
      heaterActive: boolean;
      stirring: boolean;
      ventilation: boolean;
    }
  ): void {
    if (!this.isReady()) return;
    const ch = this.getOrCreateChannel(vesselId);
    if (!ch || !this.ctx) return;
    ch.bus.gain.setTargetAtTime(isSelected ? SELECTED_WEIGHT : AMBIENT_WEIGHT, this.ctx.currentTime, WEIGHT_SMOOTH);
    ch.boiling.update(params.heatIntensity, params.boilingIntensity);
    ch.boiling.maybeTriggerBubble();
    ch.gasHiss.update(params.gasRate);
    ch.frost.update(params.endothermicIntensity);
    ch.frost.maybeTriggerCrackle();
    ch.instruments.updateHeater(params.heaterActive, params.heatIntensity);
    ch.instruments.updateStirrer(params.stirring);
    ch.instruments.maybeTriggerStirKnock();
    ch.instruments.updateVentilation(params.ventilation);
  }

  // ---- 一次性事件音效（经由该容器的权重总线播放） ----
  private withChannelBus(vesselId: string, fn: (ctx: AudioContext, dest: AudioNode, buffers: NoiseBuffers) => void) {
    if (!this.isReady()) return;
    const ch = this.getOrCreateChannel(vesselId);
    if (!ch || !this.ctx || !this.buffers) return;
    fn(this.ctx, ch.bus, this.buffers);
  }

  playGlassClink(vesselId: string, size: "large" | "small" = "large"): void {
    this.withChannelBus(vesselId, (ctx, dest) => oneShot.playGlassClink(ctx, dest, size));
  }
  playPourWater(vesselId: string, fillRatio: number): void {
    this.withChannelBus(vesselId, (ctx, dest, buffers) => oneShot.playPourWater(ctx, dest, buffers, fillRatio));
  }
  playPowderPour(vesselId: string): void {
    this.withChannelBus(vesselId, (ctx, dest, buffers) => oneShot.playPowderPour(ctx, dest, buffers));
  }
  playGranularDrop(vesselId: string, intoLiquid: boolean): void {
    this.withChannelBus(vesselId, (ctx, dest) => oneShot.playGranularDrop(ctx, dest, intoLiquid));
  }
  playPrecipitateChime(vesselId: string): void {
    this.withChannelBus(vesselId, (ctx, dest) => oneShot.playPrecipitateChime(ctx, dest));
  }
  playPopTest(vesselId: string): void {
    this.withChannelBus(vesselId, (ctx, dest, buffers) => oneShot.playPopTest(ctx, dest, buffers));
  }
  playGlassCrackAndAlert(vesselId: string): void {
    this.withChannelBus(vesselId, (ctx, dest, buffers) => oneShot.playGlassCrackAndAlert(ctx, dest, buffers));
  }

  /** 供"音效测试台"直接试听，不挂在任何具体容器上（走一个临时总线，权重固定为1） */
  previewOneShot(name: string): void {
    if (!this.isReady() || !this.ctx || !this.masterGain || !this.buffers) return;
    const ctx = this.ctx;
    const dest = this.masterGain;
    const buffers = this.buffers;
    switch (name) {
      case "preboil": {
        const voice = createBoilingVoice(ctx, buffers, dest);
        voice.update(0.3, 0.2);
        setTimeout(() => voice.dispose(), 1800);
        break;
      }
      case "fullboil": {
        const voice = createBoilingVoice(ctx, buffers, dest);
        voice.update(1, 1);
        const timer = setInterval(() => voice.maybeTriggerBubble(), 80);
        setTimeout(() => { clearInterval(timer); voice.dispose(); }, 2200);
        break;
      }
      case "pour": oneShot.playPourWater(ctx, dest, buffers, 0.6); break;
      case "clink": oneShot.playGlassClink(ctx, dest, "large"); break;
      case "gas": {
        const voice = createGasHissVoice(ctx, buffers, dest);
        voice.update(0.8);
        setTimeout(() => voice.dispose(), 1600);
        break;
      }
      case "frost": {
        const voice = createFrostVoice(ctx, buffers, dest);
        voice.update(0.8);
        const timer = setInterval(() => voice.maybeTriggerCrackle(), 120);
        setTimeout(() => { clearInterval(timer); voice.dispose(); }, 1800);
        break;
      }
      case "pop": oneShot.playPopTest(ctx, dest, buffers); break;
      case "crack": oneShot.playGlassCrackAndAlert(ctx, dest, buffers); break;
      case "precipitate": oneShot.playPrecipitateChime(ctx, dest); break;
      case "granular": oneShot.playGranularDrop(ctx, dest, true); break;
      case "powder": oneShot.playPowderPour(ctx, dest, buffers); break;
      default: break;
    }
  }
}

export const labAudioEngine = new LabAudioEngineImpl();

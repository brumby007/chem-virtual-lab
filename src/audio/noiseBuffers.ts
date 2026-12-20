// src/audio/noiseBuffers.ts
// 启动时一次性预生成可循环的 White / Pink / Brown 噪声 AudioBuffer。
// 绝不在渲染/音频循环里逐帧重新生成——只建一次，反复复用。
export interface NoiseBuffers {
  white: AudioBuffer;
  pink: AudioBuffer;
  brown: AudioBuffer;
}

const NOISE_LENGTH_SECONDS = 2;

function makeWhiteNoise(ctx: BaseAudioContext, length: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Paul Kellet 经典粉噪声近似算法 */
function makePinkNoise(ctx: BaseAudioContext, length: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    data[i] = pink * 0.11;
  }
  return buffer;
}

/** 布朗噪声（随机游走积分，叠加泄漏防止直流漂移） */
function makeBrownNoise(ctx: BaseAudioContext, length: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.5;
  }
  return buffer;
}

export function createNoiseBuffers(ctx: BaseAudioContext): NoiseBuffers {
  const length = Math.floor(ctx.sampleRate * NOISE_LENGTH_SECONDS);
  return {
    white: makeWhiteNoise(ctx, length),
    pink: makePinkNoise(ctx, length),
    brown: makeBrownNoise(ctx, length),
  };
}

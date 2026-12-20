// src/engine/utils/math.ts
// 通用数值方法：二分法 / 牛顿法求根，供酸碱平衡等非线性方程使用。

export const R_GAS = 8.314; // J/(mol*K)
export const R_GAS_ATM = 0.082057; // L*atm/(mol*K), 用于 PV=nRT
export const FARADAY = 96485; // C/mol
export const KW_25C = 1.0e-14; // 水的离子积常数（25°C）

/**
 * 二分法求根：在 [lo, hi] 区间内寻找使 f(x)=0 的 x。
 * 要求 f(lo) 与 f(hi) 异号。
 */
export function bisectionSolve(
  f: (x: number) => number,
  lo: number,
  hi: number,
  tolerance = 1e-9,
  maxIter = 200
): number {
  let a = lo;
  let b = hi;
  let fa = f(a);
  const fb0 = f(b);
  if (fa === 0) return a;
  if (fb0 === 0) return b;
  if (fa * fb0 > 0) {
    // 区间未夹住根：退化为在端点中取更接近0的一侧，避免崩溃
    return Math.abs(fa) < Math.abs(fb0) ? a : b;
  }
  let mid = a;
  for (let i = 0; i < maxIter; i++) {
    mid = (a + b) / 2;
    const fm = f(mid);
    if (Math.abs(fm) < tolerance || (b - a) / 2 < tolerance) {
      return mid;
    }
    if (fa * fm < 0) {
      b = mid;
    } else {
      a = mid;
      fa = fm;
    }
  }
  return mid;
}

/** 牛顿法求根，附带数值导数回退到二分法的保护 */
export function newtonSolve(
  f: (x: number) => number,
  x0: number,
  lo: number,
  hi: number,
  tolerance = 1e-9,
  maxIter = 100
): number {
  let x = x0;
  for (let i = 0; i < maxIter; i++) {
    const fx = f(x);
    if (Math.abs(fx) < tolerance) return x;
    const h = Math.max(Math.abs(x) * 1e-6, 1e-9);
    const dfx = (f(x + h) - f(x - h)) / (2 * h);
    if (Math.abs(dfx) < 1e-14) break;
    const next = x - fx / dfx;
    if (!isFinite(next) || next < lo || next > hi) break;
    if (Math.abs(next - x) < tolerance) return next;
    x = next;
  }
  // 牛顿法未收敛，回退到稳健的二分法
  return bisectionSolve(f, lo, hi, tolerance, 200);
}

/** 线性插值，用于 solubilityCurve 等温度-数值插值点 */
export function linearInterpolate(
  points: { x: number; y: number }[],
  x: number
): number {
  if (points.length === 0) return 0;
  const sorted = [...points].sort((a, b) => a.x - b.x);
  if (x <= sorted[0].x) return sorted[0].y;
  if (x >= sorted[sorted.length - 1].x) return sorted[sorted.length - 1].y;
  for (let i = 0; i < sorted.length - 1; i++) {
    const p0 = sorted[i];
    const p1 = sorted[i + 1];
    if (x >= p0.x && x <= p1.x) {
      const t = (x - p0.x) / (p1.x - p0.x);
      return p0.y + t * (p1.y - p0.y);
    }
  }
  return sorted[sorted.length - 1].y;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function celsiusToKelvin(c: number): number {
  return c + 273.15;
}

export function kelvinToCelsius(k: number): number {
  return k - 273.15;
}

/** Nernst 方程：E = E0 - (RT/nF) * ln(Q) */
export function nernstPotential(
  E0: number,
  electrons: number,
  temperatureK: number,
  reactionQuotientQ: number
): number {
  if (reactionQuotientQ <= 0) return E0;
  return E0 - (R_GAS * temperatureK) / (electrons * FARADAY) * Math.log(reactionQuotientQ);
}

/** 阿伦尼乌斯速率常数 k = A * exp(-Ea/(RT)) */
export function arrheniusRateConstant(
  preExponentialA: number,
  activationEnergyJPerMol: number,
  temperatureK: number
): number {
  return preExponentialA * Math.exp(-activationEnergyJPerMol / (R_GAS * temperatureK));
}

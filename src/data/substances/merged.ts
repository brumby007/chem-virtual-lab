// src/data/substances/merged.ts
// 把 8 个批次的模块化物质数据库(321 种)与早期旧版 src/data/substances_legacy.ts 合并为
// 运行时统一使用的 SUBSTANCES_V2。
//
// 合并原则（修复 P0-2）：
//   1. 以新版模块化数据库为**主数据源**：同名字段一律以新版为准（旧版曾覆盖新版，
//      导致无水 CuSO4 固相被渲染成蓝色、10 组盐类熔点>=沸点等问题）；
//   2. 旧版条目仅作为“字段级补全”：新版缺失（undefined）的字段才回退到旧版
//      （如 Zn/Cu/Fe/Ag/KMnO4/FeSO4 的 redoxHalfReactions、CuSO4 的 colorAq/
//      solubilityCurve、CH3COOH/C6H5OH 的弱电解质 dissociation 等）；
//   3. 旧版独有的物质（H2O、NH3）原样并入。
import type { Substance } from "../../types/chemistry";
import { SUBSTANCES as LEGACY_SUBSTANCES } from "../substances_legacy";
import { ALL_SUBSTANCES } from "./index";

function mergeSubstance(newer: Substance | undefined, legacy: Substance | undefined): Substance {
  if (!newer) return legacy as Substance;
  if (!legacy) return newer;
  const merged: Record<string, unknown> = { ...legacy };
  for (const [key, value] of Object.entries(newer)) {
    if (value !== undefined) merged[key] = value;
  }
  return merged as unknown as Substance;
}

function buildMerged(): Record<string, Substance> {
  const out: Record<string, Substance> = {};
  const ids = new Set<string>([...Object.keys(ALL_SUBSTANCES), ...Object.keys(LEGACY_SUBSTANCES)]);
  for (const id of ids) {
    out[id] = mergeSubstance(ALL_SUBSTANCES[id], LEGACY_SUBSTANCES[id]);
  }
  return out;
}

export const SUBSTANCES_V2: Record<string, Substance> = buildMerged();

// src/data/substances/merged.ts
// 把 8 个批次的模块化物质数据库(320 种)接入引擎，同时保留早期旧版 src/data/substances.ts
// 中那些已被求解器/测试直接依赖的"引擎专用字段"(氧化还原半反应 E0、催化标签等) ——
// 旧版条目在重名时优先生效，避免破坏现有的 Vitest 回归测试与求解器硬编码查找。
//
// 合并原则：
//   1. 以新版 320 种模块化数据库为基底(覆盖面更广，数据结构更完整)；
//   2. 旧版 ~40 种条目覆盖在上面，重名 id 以旧版为准(它们携带的 redoxHalfReactions /
//      catalyzesReactionTags 等字段是 redoxElectroSolver、organicRuleSolver、
//      coordinationSolver 的硬编码查找目标，必须保持可用)；
//   3. 新版数据库中大部分条目在旧版中没有对应(约280种全新物质)，原样并入，
//      可直接被 phaseSolver/precipitationSolver 等通用求解器使用(只要具备
//      solubilityCurve/dissociation 等相应字段)。
import type { Substance } from "../../types/chemistry";
import { SUBSTANCES as LEGACY_SUBSTANCES } from "../substances_legacy";
import { ALL_SUBSTANCES } from "./index";

export const SUBSTANCES_V2: Record<string, Substance> = {
  ...ALL_SUBSTANCES,
  ...LEGACY_SUBSTANCES,
};

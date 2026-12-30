// src/data/substanceAliases.ts
// 物质 ID 规范化别名表：
// 模块化物质库 (01~08) 与早期示例库 (substances_legacy.ts) 合并后存在同一化学物种
// 拥有多个 ID 的情况（如界面上的"氨水" NH3_aq vs 配位/指示规则里的 NH3；
// "蒸馏水" DistilledWater vs 溶剂键 H2O；生活试剂白醋/家用双氧水/医用酒精等）。
// 在进入引擎时做统一归一化，确保无论前端用哪个 ID 投料都能命中同一套平衡与反应规则。

/** 单一物质的等价 ID 映射（投入 1 mol 别名物质 = 投入 1 mol 规范物质） */
export const SUBSTANCE_ID_ALIASES: Record<string, string> = {
  NH3_aq: "NH3",
  NH3_gas: "NH3",
  DistilledWater: "H2O",
  Vinegar: "CH3COOH",
  HouseholdH2O2: "H2O2",
  MedicalAlcohol: "C2H5OH",
};

/** 规范化物质 ID；若不是别名则原样返回 */
export function canonicalSubstanceId(id: string): string {
  return SUBSTANCE_ID_ALIASES[id] ?? id;
}

/**
 * 复合混合物的等效化学成分展开表（1 mol 混合物在水中等效释放的各规范组分摩尔比）：
 * 例如泡腾片 = 柠檬酸 + 碳酸氢钠 + 维生素C；碳酸饮料 = 水 + 溶解态 CO2。
 */
export const COMPOSITE_SUBSTANCE_RECIPES: Record<string, { id: string; stoich: number }[]> = {
  EffervescentTablet: [
    { id: "C6H8O7", stoich: 0.35 }, // 柠檬酸
    { id: "NaHCO3", stoich: 1.0 },  // 碳酸氢钠
    { id: "VitaminC", stoich: 0.25 },
  ],
  CarbonatedWater: [
    { id: "H2O", stoich: 1.0 },
    { id: "H2CO3", stoich: 0.04 },
  ],
};

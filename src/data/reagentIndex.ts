// src/data/reagentIndex.ts
// 把合并后的 322 种物质数据库铺平成可供前端检索的数组，并提供搜索/筛选工具函数。
import { SUBSTANCES_V2 } from "./substances/merged";
import type { Substance } from "../types/chemistry";

export const REAGENT_LIST: Substance[] = Object.values(SUBSTANCES_V2).sort((a, b) =>
  a.nameZh.localeCompare(b.nameZh, "zh")
);

export function searchReagents(query: string, categoryFilter: string | null): Substance[] {
  const q = query.trim().toLowerCase();
  return REAGENT_LIST.filter((s) => {
    if (categoryFilter && s.category !== categoryFilter) return false;
    if (!q) return true;
    return (
      s.nameZh.includes(query.trim()) ||
      s.nameEn.toLowerCase().includes(q) ||
      s.formula.toLowerCase().includes(q) ||
      (s.cas ?? "").includes(q) ||
      s.id.toLowerCase().includes(q) ||
      (s.functionalGroups ?? []).some((g) => g.toLowerCase().includes(q))
    );
  });
}

export const CATEGORY_LABELS: Record<string, string> = {
  acid: "酸",
  base: "碱",
  salt: "盐",
  metal: "金属",
  nonmetal: "非金属单质",
  oxide: "氧化物",
  organic: "有机物",
  gas: "气体",
  indicator: "指示剂",
  other: "其他/混合物",
};

export function rgba(c?: { r: number; g: number; b: number; a: number }): string {
  if (!c) return "transparent";
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})`;
}

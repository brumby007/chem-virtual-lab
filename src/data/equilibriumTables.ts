// src/data/equilibriumTables.ts
// Ksp 溶度积矩阵、配位稳定常数 Kf 规则库、酸碱指示剂变色库。
import type { ComplexFormation, ColorRGBA } from "../types/chemistry";

/** 难溶电解质的溶度积 Ksp（25°C），key 为代表该沉淀的 Substance id。 */
export const KSP_TABLE: Record<string, { Ksp: number; cationIonId: string; cationStoich: number; anionIonId: string; anionStoich: number }> = {
  AgCl:    { Ksp: 1.8e-10, cationIonId: "Ag+",  cationStoich: 1, anionIonId: "Cl-",     anionStoich: 1 },
  BaSO4:   { Ksp: 1.1e-10, cationIonId: "Ba2+", cationStoich: 1, anionIonId: "SO4^2-",  anionStoich: 1 },
  "Cu(OH)2": { Ksp: 2.2e-20, cationIonId: "Cu2+", cationStoich: 1, anionIonId: "OH-",   anionStoich: 2 },
  "Al(OH)3": { Ksp: 3.0e-34, cationIonId: "Al3+", cationStoich: 1, anionIonId: "OH-",   anionStoich: 3 },
  CaCO3:   { Ksp: 3.3e-9,  cationIonId: "Ca2+", cationStoich: 1, anionIonId: "CO3^2-", anionStoich: 1 },
  "Mg(OH)2": { Ksp: 5.61e-12, cationIonId: "Mg2+", cationStoich: 1, anionIonId: "OH-",   anionStoich: 2 },
  MgCO3:   { Ksp: 6.82e-6,  cationIonId: "Mg2+", cationStoich: 1, anionIonId: "CO3^2-", anionStoich: 1 },
  CaSO4:   { Ksp: 4.93e-5,  cationIonId: "Ca2+", cationStoich: 1, anionIonId: "SO4^2-", anionStoich: 1 },
  // —— 以下为可扩展占位（数据来源于常见无机化学 Ksp 表，补充物质时追加即可）——
};

/** 配位化学规则库：中心离子 + 配体 -> 配离子，含稳定常数 Kf。
 *  amphoteric=true 表示该配位反应可"吃掉"对应的氢氧化物沉淀（两性溶解现象）。 */
export const COMPLEX_FORMATIONS: ComplexFormation[] = [
  {
    id: "Cu-NH3",
    centerIonId: "Cu2+",
    ligandId: "NH3",
    ligandCount: 4,
    productIonId: "[Cu(NH3)4]2+",
    Kf: 2.1e13,
    colorAq: { r: 30, g: 60, b: 190, a: 1 },
    amphoteric: true, // 过量氨水可溶解 Cu(OH)2 沉淀
  },
  {
    id: "Ag-NH3",
    centerIonId: "Ag+",
    ligandId: "NH3",
    ligandCount: 2,
    productIonId: "[Ag(NH3)2]+",
    Kf: 1.1e7,
    colorAq: { r: 245, g: 245, b: 245, a: 0.1 },
    amphoteric: true, // 过量氨水可溶解 AgCl 沉淀（银氨溶液）
  },
  {
    id: "Fe-SCN",
    centerIonId: "Fe3+",
    ligandId: "SCN-",
    ligandCount: 1,
    productIonId: "Fe(SCN)2+",
    Kf: 8.9e2,
    colorAq: { r: 165, g: 20, b: 20, a: 1 },
    amphoteric: false,
  },
  {
    id: "Al-OH-excess",
    centerIonId: "Al3+",
    ligandId: "OH-",
    ligandCount: 4,
    productIonId: "AlO2-",
    Kf: 1.0e33,
    colorAq: { r: 245, g: 245, b: 245, a: 0.05 },
    amphoteric: true, // 过量强碱溶解 Al(OH)3（两性氢氧化物）
  },
];

export interface IndicatorDef {
  id: string;
  nameZh: string;
  pHLow: number;
  pHHigh: number;
  colorLow: ColorRGBA;
  colorHigh: ColorRGBA;
}

/** 15+ 常用酸碱指示剂，按各自变色 pH 区间线性插值 RGB。 */
export const INDICATORS: IndicatorDef[] = [
  { id: "phenolphthalein", nameZh: "酚酞", pHLow: 8.2, pHHigh: 10.0,
    colorLow: { r: 255, g: 255, b: 255, a: 0 }, colorHigh: { r: 230, g: 60, b: 160, a: 1 } },
  { id: "methyl_orange", nameZh: "甲基橙", pHLow: 3.1, pHHigh: 4.4,
    colorLow: { r: 230, g: 30, b: 30, a: 1 }, colorHigh: { r: 250, g: 200, b: 40, a: 1 } },
  { id: "methyl_red", nameZh: "甲基红", pHLow: 4.4, pHHigh: 6.2,
    colorLow: { r: 230, g: 30, b: 30, a: 1 }, colorHigh: { r: 250, g: 220, b: 60, a: 1 } },
  { id: "bromothymol_blue", nameZh: "溴百里酚蓝", pHLow: 6.0, pHHigh: 7.6,
    colorLow: { r: 230, g: 220, b: 60, a: 1 }, colorHigh: { r: 40, g: 80, b: 200, a: 1 } },
  { id: "litmus", nameZh: "石蕊", pHLow: 4.5, pHHigh: 8.3,
    colorLow: { r: 220, g: 40, b: 40, a: 1 }, colorHigh: { r: 40, g: 60, b: 200, a: 1 } },
  { id: "bromocresol_green", nameZh: "溴甲酚绿", pHLow: 3.8, pHHigh: 5.4,
    colorLow: { r: 240, g: 220, b: 60, a: 1 }, colorHigh: { r: 40, g: 120, b: 190, a: 1 } },
  { id: "alizarin_yellow", nameZh: "茜素黄", pHLow: 10.1, pHHigh: 12.0,
    colorLow: { r: 250, g: 230, b: 60, a: 1 }, colorHigh: { r: 220, g: 110, b: 30, a: 1 } },
  { id: "thymolphthalein", nameZh: "百里酚酞", pHLow: 9.3, pHHigh: 10.5,
    colorLow: { r: 255, g: 255, b: 255, a: 0 }, colorHigh: { r: 40, g: 80, b: 200, a: 1 } },
  { id: "congo_red", nameZh: "刚果红", pHLow: 3.0, pHHigh: 5.2,
    colorLow: { r: 40, g: 40, b: 150, a: 1 }, colorHigh: { r: 220, g: 40, b: 60, a: 1 } },
  { id: "cresol_red", nameZh: "甲酚红", pHLow: 7.2, pHHigh: 8.8,
    colorLow: { r: 250, g: 220, b: 60, a: 1 }, colorHigh: { r: 220, g: 30, b: 60, a: 1 } },
  { id: "phenol_red", nameZh: "酚红", pHLow: 6.8, pHHigh: 8.4,
    colorLow: { r: 250, g: 220, b: 60, a: 1 }, colorHigh: { r: 220, g: 30, b: 90, a: 1 } },
  { id: "bromophenol_blue", nameZh: "溴酚蓝", pHLow: 3.0, pHHigh: 4.6,
    colorLow: { r: 240, g: 220, b: 60, a: 1 }, colorHigh: { r: 60, g: 60, b: 180, a: 1 } },
  { id: "thymol_blue_acid", nameZh: "百里酚蓝(酸型)", pHLow: 1.2, pHHigh: 2.8,
    colorLow: { r: 220, g: 40, b: 40, a: 1 }, colorHigh: { r: 250, g: 220, b: 60, a: 1 } },
  { id: "neutral_red", nameZh: "中性红", pHLow: 6.8, pHHigh: 8.0,
    colorLow: { r: 220, g: 40, b: 60, a: 1 }, colorHigh: { r: 230, g: 190, b: 60, a: 1 } },
  { id: "alizarin_red_s", nameZh: "茜素红S", pHLow: 3.7, pHHigh: 5.2,
    colorLow: { r: 250, g: 220, b: 60, a: 1 }, colorHigh: { r: 180, g: 40, b: 120, a: 1 } },
];

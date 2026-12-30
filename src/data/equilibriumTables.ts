// src/data/equilibriumTables.ts
// Ksp 溶度积矩阵、配位稳定常数 Kf 规则库、酸碱指示剂变色库。
import type { ComplexFormation, ColorRGBA } from "../types/chemistry";

/** 难溶电解质的溶度积 Ksp（25°C），key 为代表该沉淀的 Substance id。
 *  optional waterProduced 表示沉淀脱水反应额外释放的水分子数（如 2Ag+ + 2OH- -> Ag2O↓ + H2O）。 */
export interface KspEntry {
  Ksp: number;
  cationIonId: string;
  cationStoich: number;
  anionIonId: string;
  anionStoich: number;
  waterProduced?: number;
}

export const KSP_TABLE: Record<string, KspEntry> = {
  // ---- 银盐系列 ----
  AgCl:       { Ksp: 1.8e-10,  cationIonId: "Ag+",  cationStoich: 1, anionIonId: "Cl-",        anionStoich: 1 },
  AgBr:       { Ksp: 5.0e-13,  cationIonId: "Ag+",  cationStoich: 1, anionIonId: "Br-",        anionStoich: 1 },
  AgI:        { Ksp: 8.3e-17,  cationIonId: "Ag+",  cationStoich: 1, anionIonId: "I-",         anionStoich: 1 },
  Ag2S:       { Ksp: 6.3e-50,  cationIonId: "Ag+",  cationStoich: 2, anionIonId: "S^2-",       anionStoich: 1 },
  Ag2O:       { Ksp: 3.8e-16,  cationIonId: "Ag+",  cationStoich: 2, anionIonId: "OH-",        anionStoich: 2, waterProduced: 1 },
  Ag2CO3:     { Ksp: 8.5e-12,  cationIonId: "Ag+",  cationStoich: 2, anionIonId: "CO3^2-",     anionStoich: 1 },
  Ag3PO4:     { Ksp: 8.9e-17,  cationIonId: "Ag+",  cationStoich: 3, anionIonId: "PO4^3-",     anionStoich: 1 },
  Ag2CrO4:    { Ksp: 1.1e-12,  cationIonId: "Ag+",  cationStoich: 2, anionIonId: "CrO4^2-",    anionStoich: 1 },
  Ag2SO4:     { Ksp: 1.2e-5,   cationIonId: "Ag+",  cationStoich: 2, anionIonId: "SO4^2-",     anionStoich: 1 },

  // ---- 钡、钙、锶、镁、锂难溶盐 ----
  BaSO4:      { Ksp: 1.1e-10,  cationIonId: "Ba2+", cationStoich: 1, anionIonId: "SO4^2-",     anionStoich: 1 },
  BaCO3:      { Ksp: 5.1e-9,   cationIonId: "Ba2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  BaCrO4:     { Ksp: 1.2e-10,  cationIonId: "Ba2+", cationStoich: 1, anionIonId: "CrO4^2-",    anionStoich: 1 },
  BaSO3:      { Ksp: 5.0e-10,  cationIonId: "Ba2+", cationStoich: 1, anionIonId: "SO3^2-",     anionStoich: 1 },
  CaCO3:      { Ksp: 3.3e-9,   cationIonId: "Ca2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  CaSO4:      { Ksp: 4.93e-5,  cationIonId: "Ca2+", cationStoich: 1, anionIonId: "SO4^2-",     anionStoich: 1 },
  CaSO3:      { Ksp: 3.1e-7,   cationIonId: "Ca2+", cationStoich: 1, anionIonId: "SO3^2-",     anionStoich: 1 },
  CaF2:       { Ksp: 3.5e-11,  cationIonId: "Ca2+", cationStoich: 1, anionIonId: "F-",         anionStoich: 2 },
  "Ca3(PO4)2":{ Ksp: 2.0e-33,  cationIonId: "Ca2+", cationStoich: 3, anionIonId: "PO4^3-",     anionStoich: 2 },
  CaC2O4:     { Ksp: 2.3e-9,   cationIonId: "Ca2+", cationStoich: 1, anionIonId: "C2O4^2-",    anionStoich: 1 },
  SrSO4:      { Ksp: 3.4e-7,   cationIonId: "Sr2+", cationStoich: 1, anionIonId: "SO4^2-",     anionStoich: 1 },
  SrCO3:      { Ksp: 5.6e-10,  cationIonId: "Sr2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  "Mg(OH)2":  { Ksp: 5.61e-12, cationIonId: "Mg2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  MgCO3:      { Ksp: 6.82e-6,  cationIonId: "Mg2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  Li2CO3:     { Ksp: 8.15e-4,  cationIonId: "Li+",  cationStoich: 2, anionIonId: "CO3^2-",     anionStoich: 1 },

  // ---- 铜、铁、铝、锌、铬难溶物 ----
  "Cu(OH)2":  { Ksp: 2.2e-20,  cationIonId: "Cu2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  CuS:        { Ksp: 6.3e-36,  cationIonId: "Cu2+", cationStoich: 1, anionIonId: "S^2-",       anionStoich: 1 },
  CuCO3:      { Ksp: 2.5e-10,  cationIonId: "Cu2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  CuCl:       { Ksp: 1.7e-7,   cationIonId: "Cu+",  cationStoich: 1, anionIonId: "Cl-",        anionStoich: 1 },
  CuI:        { Ksp: 1.1e-12,  cationIonId: "Cu+",  cationStoich: 1, anionIonId: "I-",         anionStoich: 1 },
  "Cu2[Fe(CN)6]": { Ksp: 1.3e-16, cationIonId: "Cu2+", cationStoich: 2, anionIonId: "Fe(CN)6^4-", anionStoich: 1 },
  "Fe(OH)2":  { Ksp: 4.9e-17,  cationIonId: "Fe2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  "Fe(OH)3":  { Ksp: 2.8e-39,  cationIonId: "Fe3+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 3 },
  FeS:        { Ksp: 6.3e-18,  cationIonId: "Fe2+", cationStoich: 1, anionIonId: "S^2-",       anionStoich: 1 },
  FeCO3:      { Ksp: 3.1e-11,  cationIonId: "Fe2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  FePO4:      { Ksp: 9.9e-29,  cationIonId: "Fe3+", cationStoich: 1, anionIonId: "PO4^3-",     anionStoich: 1 },
  "Fe4[Fe(CN)6]3": { Ksp: 3.3e-41, cationIonId: "Fe3+", cationStoich: 4, anionIonId: "Fe(CN)6^4-", anionStoich: 3 },
  "Fe3[Fe(CN)6]2": { Ksp: 1.0e-35, cationIonId: "Fe2+", cationStoich: 3, anionIonId: "Fe(CN)6^3-", anionStoich: 2 },
  "Al(OH)3":  { Ksp: 3.0e-34,  cationIonId: "Al3+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 3 },
  AlPO4:      { Ksp: 9.8e-21,  cationIonId: "Al3+", cationStoich: 1, anionIonId: "PO4^3-",     anionStoich: 1 },
  "Zn(OH)2":  { Ksp: 3.0e-17,  cationIonId: "Zn2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  ZnS:        { Ksp: 2.0e-25,  cationIonId: "Zn2+", cationStoich: 1, anionIonId: "S^2-",       anionStoich: 1 },
  ZnCO3:      { Ksp: 1.46e-10, cationIonId: "Zn2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  "Cr(OH)3":  { Ksp: 6.3e-31,  cationIonId: "Cr3+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 3 },

  // ---- 铅、锰、钴、镍、锡、铋难溶物 ----
  PbCl2:      { Ksp: 1.7e-5,   cationIonId: "Pb2+", cationStoich: 1, anionIonId: "Cl-",        anionStoich: 2 },
  PbBr2:      { Ksp: 6.6e-6,   cationIonId: "Pb2+", cationStoich: 1, anionIonId: "Br-",        anionStoich: 2 },
  PbI2:       { Ksp: 7.1e-9,   cationIonId: "Pb2+", cationStoich: 1, anionIonId: "I-",         anionStoich: 2 },
  PbSO4:      { Ksp: 1.6e-8,   cationIonId: "Pb2+", cationStoich: 1, anionIonId: "SO4^2-",     anionStoich: 1 },
  PbS:        { Ksp: 8.0e-28,  cationIonId: "Pb2+", cationStoich: 1, anionIonId: "S^2-",       anionStoich: 1 },
  PbCO3:      { Ksp: 7.4e-14,  cationIonId: "Pb2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  PbCrO4:     { Ksp: 2.8e-13,  cationIonId: "Pb2+", cationStoich: 1, anionIonId: "CrO4^2-",    anionStoich: 1 },
  "Pb(OH)2":  { Ksp: 1.4e-20,  cationIonId: "Pb2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  "Mn(OH)2":  { Ksp: 1.9e-13,  cationIonId: "Mn2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  MnCO3:      { Ksp: 2.2e-11,  cationIonId: "Mn2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  MnS:        { Ksp: 2.5e-13,  cationIonId: "Mn2+", cationStoich: 1, anionIonId: "S^2-",       anionStoich: 1 },
  "Co(OH)2":  { Ksp: 5.9e-15,  cationIonId: "Co2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  CoCO3:      { Ksp: 1.0e-10,  cationIonId: "Co2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  CoS:        { Ksp: 4.0e-21,  cationIonId: "Co2+", cationStoich: 1, anionIonId: "S^2-",       anionStoich: 1 },
  "Ni(OH)2":  { Ksp: 5.5e-16,  cationIonId: "Ni2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  NiCO3:      { Ksp: 1.4e-7,   cationIonId: "Ni2+", cationStoich: 1, anionIonId: "CO3^2-",     anionStoich: 1 },
  NiS:        { Ksp: 3.2e-19,  cationIonId: "Ni2+", cationStoich: 1, anionIonId: "S^2-",       anionStoich: 1 },
  "Sn(OH)2":  { Ksp: 5.4e-27,  cationIonId: "Sn2+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 2 },
  SnS:        { Ksp: 1.0e-25,  cationIonId: "Sn2+", cationStoich: 1, anionIonId: "S^2-",       anionStoich: 1 },
  "Bi(OH)3":  { Ksp: 4.0e-31,  cationIonId: "Bi3+", cationStoich: 1, anionIonId: "OH-",        anionStoich: 3 },
  Bi2S3:      { Ksp: 1.0e-97,  cationIonId: "Bi3+", cationStoich: 2, anionIonId: "S^2-",       anionStoich: 3 },
  // 硅酸胶体沉淀（强酸制弱酸：Na2SiO3 + 2HCl -> H2SiO3↓）
  H2SiO3:     { Ksp: 1.0e-26,  cationIonId: "H+",   cationStoich: 2, anionIonId: "SiO3^2-",    anionStoich: 1 },
};

/** 配位化学规则库：中心离子 + 配体 -> 配离子，含稳定常数 Kf。
 *  amphoteric=true 表示该配位反应可"吃掉"对应的沉淀（两性溶解 / 配位溶解现象）。 */
export const COMPLEX_FORMATIONS: ComplexFormation[] = [
  {
    id: "Cu-NH3",
    centerIonId: "Cu2+",
    ligandId: "NH3",
    ligandCount: 4,
    productIonId: "[Cu(NH3)4]2+",
    Kf: 2.1e13,
    colorAq: { r: 30, g: 60, b: 190, a: 1 },
    amphoteric: true, // 过量氨水可溶解 Cu(OH)2 / CuCO3 沉淀
  },
  {
    id: "Ag-NH3",
    centerIonId: "Ag+",
    ligandId: "NH3",
    ligandCount: 2,
    productIonId: "[Ag(NH3)2]+",
    Kf: 1.1e7,
    colorAq: { r: 245, g: 245, b: 245, a: 0.1 },
    amphoteric: true, // 氨水可溶解 AgCl / Ag2O / Ag2CO3（不能溶解 Ksp 极小的 AgI / Ag2S）
  },
  {
    id: "Ag-S2O3",
    centerIonId: "Ag+",
    ligandId: "S2O3^2-",
    ligandCount: 2,
    productIonId: "[Ag(S2O3)2]3-",
    Kf: 2.9e13,
    colorAq: { r: 245, g: 245, b: 245, a: 0.08 },
    amphoteric: true, // 定影液（大苏打）可溶解 AgCl / AgBr / AgI
  },
  {
    id: "Zn-NH3",
    centerIonId: "Zn2+",
    ligandId: "NH3",
    ligandCount: 4,
    productIonId: "[Zn(NH3)4]2+",
    Kf: 2.9e9,
    colorAq: { r: 245, g: 245, b: 245, a: 0.05 },
    amphoteric: true, // 过量氨水溶解 Zn(OH)2
  },
  {
    id: "Ni-NH3",
    centerIonId: "Ni2+",
    ligandId: "NH3",
    ligandCount: 6,
    productIonId: "[Ni(NH3)6]2+",
    Kf: 5.5e8,
    colorAq: { r: 70, g: 95, b: 220, a: 1 },
    amphoteric: true, // 过量氨水溶解 Ni(OH)2 为紫蓝色
  },
  {
    id: "Co-NH3",
    centerIonId: "Co2+",
    ligandId: "NH3",
    ligandCount: 6,
    productIonId: "[Co(NH3)6]2+",
    Kf: 1.3e5,
    colorAq: { r: 215, g: 165, b: 90, a: 1 },
    amphoteric: true,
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
    Kf: 1.1e33,
    colorAq: { r: 245, g: 245, b: 245, a: 0.05 },
    amphoteric: true, // 过量强碱溶解 Al(OH)3（两性氢氧化物）
  },
  {
    id: "Zn-OH-excess",
    centerIonId: "Zn2+",
    ligandId: "OH-",
    ligandCount: 4,
    productIonId: "Zn(OH)4^2-",
    Kf: 4.6e17,
    colorAq: { r: 245, g: 245, b: 245, a: 0.05 },
    amphoteric: true, // 过量强碱溶解 Zn(OH)2（两性氢氧化物）
  },
  {
    id: "Cr-OH-excess",
    centerIonId: "Cr3+",
    ligandId: "OH-",
    ligandCount: 4,
    productIonId: "Cr(OH)4-",
    Kf: 8.0e29,
    colorAq: { r: 60, g: 175, b: 95, a: 1 },
    amphoteric: true, // 过量强碱溶解 Cr(OH)3 为亮绿色偏铬酸根
  },
  {
    id: "Pb-OH-excess",
    centerIonId: "Pb2+",
    ligandId: "OH-",
    ligandCount: 4,
    productIonId: "Pb(OH)4^2-",
    Kf: 8.0e13,
    colorAq: { r: 245, g: 245, b: 245, a: 0.05 },
    amphoteric: true, // 过量强碱溶解 Pb(OH)2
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
  // 天然/通用指示剂：酸红 — 中紫 — 碱蓝绿/黄（线性插值覆盖三态趋势）
  { id: "anthocyanin", nameZh: "花青素(紫甘蓝)", pHLow: 4.0, pHHigh: 9.0,
    colorLow: { r: 220, g: 40, b: 60, a: 1 }, colorHigh: { r: 40, g: 150, b: 160, a: 1 } },
  { id: "curcumin", nameZh: "姜黄素", pHLow: 7.4, pHHigh: 9.0,
    colorLow: { r: 250, g: 215, b: 40, a: 1 }, colorHigh: { r: 190, g: 70, b: 30, a: 1 } },
  { id: "universal_indicator", nameZh: "广泛pH指示剂", pHLow: 1.0, pHHigh: 13.0,
    colorLow: { r: 220, g: 30, b: 30, a: 1 }, colorHigh: { r: 120, g: 40, b: 170, a: 1 } },
  { id: "thymol_blue", nameZh: "百里酚蓝", pHLow: 1.2, pHHigh: 9.6,
    colorLow: { r: 220, g: 40, b: 40, a: 1 }, colorHigh: { r: 40, g: 80, b: 200, a: 1 } },
];

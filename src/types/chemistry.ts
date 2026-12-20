// src/types/chemistry.ts
// ============================================================================
// 核心化学物质数据模型 —— 所有求解器都从这些真实理化属性推导行为，
// 绝不对具体物质 id 做 if/else 穷举。
// ============================================================================

export type StateAtSTP = "solid" | "liquid" | "gas" | "aqueous";

export type SubstanceCategory =
  | "acid"
  | "base"
  | "salt"
  | "metal"
  | "nonmetal"
  | "oxide"
  | "organic"
  | "gas"
  | "indicator"
  | "other";

export type FunctionalGroup =
  | "alkene"
  | "alkyne"
  | "alkane"
  | "primary_alcohol"
  | "secondary_alcohol"
  | "tertiary_alcohol"
  | "aldehyde"
  | "ketone"
  | "carboxylic_acid"
  | "ester"
  | "phenol"
  | "amine"
  | "amide"
  | "halide"
  | "aromatic_ring";

export type SpecialHazard = "W" | "OX" | "COR" | "TOX";

/** RGBA 颜色，0-255 / 0-1 alpha */
export interface ColorRGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** 温度(°C) -> 每100g水中的溶解度(g) 的插值点 */
export interface SolubilityPoint {
  tempC: number;
  gPer100gWater: number;
}

/** 简化的 Antoine 方程参数：log10(P_mmHg) = A - B/(C+T_C) */
export interface AntoineParams {
  A: number;
  B: number;
  C: number;
}

/** 电解质在水中的解离方程：产物离子 id 及其化学计量数 */
export interface DissociationProduct {
  ionId: string;
  stoichiometry: number;
}

export interface Dissociation {
  /** 是否完全解离（强电解质）。弱电解质需配合 pKa/pKb 做平衡计算 */
  isStrong: boolean;
  products: DissociationProduct[];
}

/** 半反应：aOx + ne- (+ mH+) <-> bRed (+ ...)，用标准电极电势描述 */
export interface RedoxHalfReaction {
  id: string;
  description: string;
  /** 电子转移数 */
  electrons: number;
  /** 标准电极电势 E0 (V) */
  E0: number;
  /** 反应介质要求 */
  medium: "acidic" | "neutral" | "basic" | "any";
  /** 氧化型物质/离子 id 及其化学计量数 */
  oxidizedSide: DissociationProduct[];
  /** 还原型物质/离子 id 及其化学计量数 */
  reducedSide: DissociationProduct[];
  /** 该半反应中消耗/生成的 H+ 的化学计量数（酸性介质时），写在氧化型一侧 */
  protonsConsumed?: number;
}

/** 配位反应：中心离子 + 配体 -> 配离子，含稳定常数 Kf */
export interface ComplexFormation {
  id: string;
  centerIonId: string;
  ligandId: string;
  ligandCount: number;
  productIonId: string;
  Kf: number; // 稳定常数（累积）
  colorAq: ColorRGBA;
  /** 该配离子是否能被过量强碱继续夺取而溶解（两性氢氧化物场景） */
  amphoteric?: boolean;
}

export interface FlameTestColor {
  wavelengthNm: number;
  colorRGB: ColorRGBA;
}

export interface SafetyNFPA {
  health: 0 | 1 | 2 | 3 | 4;
  flammability: 0 | 1 | 2 | 3 | 4;
  instability: 0 | 1 | 2 | 3 | 4;
  special?: SpecialHazard[];
}

/**
 * Substance：一切中性分子物质（酸、碱、盐、单质、有机物、气体等）的统一描述。
 * Ion 为其解离产物或反应中间体的轻量子集（见下方 Ion 接口）。
 */
export interface Substance {
  // ---- 基础标识 ----
  id: string;
  nameZh: string;
  nameEn: string;
  formula: string;
  cas?: string;
  category: SubstanceCategory;
  molarMass: number; // g/mol
  stateAtSTP: StateAtSTP;

  // ---- 物理与相变属性 ----
  density: number; // g/cm3 (该物质纯态下，溶液视为近似水的密度)
  meltingPoint: number; // °C
  boilingPoint: number; // °C
  specificHeat: number; // J/(g*K)
  polarityLogP: number; // 辛醇-水分配系数对数，用于互溶/萃取分层判断
  solubilityCurve?: SolubilityPoint[]; // 温度-溶解度插值点（对固体溶质有意义）
  vaporPressureParams?: AntoineParams; // 用于估算挥发性/沸点处蒸气压

  // ---- 化学与热力学属性 ----
  dissociation?: Dissociation; // 强/弱电解质解离产物
  pKa?: number[]; // 多元酸各级解离常数，从第一级到最后一级
  pKb?: number[]; // 碱解离常数
  deltaHf: number; // 标准摩尔生成焓 kJ/mol
  entropyS: number; // 标准摩尔熵 J/(mol*K)
  redoxHalfReactions?: RedoxHalfReaction[];
  functionalGroups?: FunctionalGroup[];

  // ---- 光学与感官特征 ----
  colorSolid?: ColorRGBA;
  colorAq?: ColorRGBA;
  colorGas?: ColorRGBA;
  flameTestColor?: FlameTestColor;
  odorTag?: string;

  // ---- 实验室安全元数据 (NFPA 704) ----
  safety: SafetyNFPA;

  /** 该物质作为催化剂时的催化目标反应标签（如 "H2O2_decomposition"） */
  catalyzesReactionTags?: string[];
}

/**
 * Ion：溶液中真实存在的离子种类（由 Dissociation 产生，或由配位/氧化还原反应生成）。
 * 复用 Substance 中的大部分光学/热力学字段，但不具有独立的“固态/沸点”等宏观物性。
 */
export interface Ion {
  id: string;
  nameZh: string;
  nameEn: string;
  formula: string; // 含电荷，如 "Cu2+", "SO4^2-"
  charge: number; // 正负整数
  molarMass: number;
  colorAq?: ColorRGBA;
  flameTestColor?: FlameTestColor;
  deltaHfAq?: number; // 水合离子生成焓 kJ/mol（用于反应焓计算）
  entropySAq?: number;
  safety?: SafetyNFPA;
}

// ============================================================================
// 容器状态：唯一真实状态源
// ============================================================================

export type PhaseLayerKind = "aqueous" | "organic" | "gas" | "solidPrecipitate";

export interface PhaseLayer {
  kind: PhaseLayerKind;
  /** 该相中各物质/离子的摩尔数 */
  moles: Map<string, number>;
  volumeL: number; // 仅液相/气相有意义
  massG?: number; // 固相沉淀层按质量计
  colorRGBA?: ColorRGBA;
}

export interface Vessel {
  id: string;
  /** 唯一真实状态源：当前所有物种（物质+离子）摩尔数 */
  moles: Map<string, number>;
  temperatureK: number;
  pressureAtm: number;
  /** 多相分层（互不相溶液体/沉淀层/顶部气相） */
  layers: PhaseLayer[];
  volumeL: number; // 总液相体积（水相+有机相之和，用于浓度换算）
  isSealed: boolean; // 是否密闭（影响压强累积与安全求解器）
  appliedVoltage?: number; // 外接电源电压（电解模式），undefined 表示未连接
  electrodeMaterial?: { anode: string; cathode: string };
  heatInputRateW?: number; // 外部加热功率（本生灯等），用于越过活化能
  uvOrSparkActive?: boolean; // 紫外灯/电火花引发
  ventilationActive?: boolean; // 虚拟通风橱是否开启
  history: VesselSnapshot[]; // 用于绘制滴定/温升曲线
}

export interface VesselSnapshot {
  tSeconds: number;
  temperatureK: number;
  pH?: number;
  pressureAtm: number;
  totalVolumeAddedL?: number;
  notableEvents?: string[];
}

export interface SafetyIncident {
  tSeconds: number;
  type: "overpressure_rupture" | "toxic_release" | "bumping" | "thermal_runaway";
  description: string;
  severity: 0 | 1 | 2 | 3 | 4;
}

/** 一次 Tick 求解后的事件日志，供上层 UI 渲染/科普提示使用 */
export interface SolverEvent {
  solver: string;
  message: string;
  data?: Record<string, unknown>;
}

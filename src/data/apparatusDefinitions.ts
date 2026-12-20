// src/data/apparatusDefinitions.ts
// 统一器皿几何与端口定义：14 种真实化学器皿的标准化描述。
// VesselCanvasLayer 不再为每种容器单独写死一套绘图坐标，而是统一调用
// widthProfile(yNorm) / volumeToHeightRatio(...) 来决定裁剪路径与液面高度，
// 彻底杜绝"液体溢出锥形瓶/圆底烧瓶轮廓"的穿模问题。
//
// 坐标约定：yNorm ∈ [0,1]，0 = 器皿开口(杯口/颈口)，1 = 器皿最底部。
// widthProfile 返回 [0,1] 的"半宽比例"（相对于该器皿最大宽度），左右对称。
export type PortType =
  | "mouth_top"
  | "side_arm"
  | "valve_bottom"
  | "dip_inlet"
  | "gas_outlet"
  | "condenser_in"
  | "condenser_out"
  | "electrode_slot";

export interface ApparatusPort {
  id: string;
  type: PortType;
  xFraction: number; // 0~1，相对器皿外接矩形宽度
  yFraction: number; // 0~1，相对器皿外接矩形高度（0=顶部）
}

export interface ApparatusDefinition {
  id: string;
  nameZh: string;
  nameEn: string;
  category: "reaction" | "dosing_separation" | "mass_transfer_connection";
  capacityMl: number;
  aspectRatio: number; // 外接矩形 宽/高，用于渲染时决定整体长宽比
  needsStand: boolean; // 悬空摆放时是否自动画铁架台+铁夹
  heatResistant: boolean;
  chemistryCapable: boolean; // 是否绑定 SimulationEngine Vessel 做真实化学模拟
  widthProfile: (yNorm: number) => number;
  ports: ApparatusPort[];
  notes?: string;
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}

// ---------------------------------------------------------------------------
// 14 种器皿定义
// ---------------------------------------------------------------------------
export const APPARATUS_DEFINITIONS: Record<string, ApparatusDefinition> = {
  // ===================== 一、常规反应与盛装类 (6) =====================
  beaker: {
    id: "beaker", nameZh: "烧杯", nameEn: "Beaker", category: "reaction",
    capacityMl: 250, aspectRatio: 0.82, needsStand: false, heatResistant: true, chemistryCapable: true,
    widthProfile: (y) => (y > 0.93 ? 0.94 - (y - 0.93) * 2 : 0.94),
    ports: [{ id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 }],
  },
  erlenmeyer_flask: {
    id: "erlenmeyer_flask", nameZh: "锥形瓶", nameEn: "Erlenmeyer Flask", category: "reaction",
    capacityMl: 250, aspectRatio: 0.78, needsStand: false, heatResistant: true, chemistryCapable: true,
    widthProfile: (y) => {
      if (y < 0.18) return 0.26; // 细颈
      if (y < 0.85) return 0.26 + (0.98 - 0.26) * ((y - 0.18) / 0.67); // 锥形体线性展开
      return 0.98; // 平底
    },
    ports: [{ id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 }],
    notes: "适合滴定摇晃与固液制气反应",
  },
  round_bottom_flask: {
    id: "round_bottom_flask", nameZh: "圆底烧瓶(蒸馏烧瓶)", nameEn: "Round-bottom Flask", category: "reaction",
    capacityMl: 250, aspectRatio: 0.85, needsStand: true, heatResistant: true, chemistryCapable: true,
    widthProfile: (y) => {
      if (y < 0.22) return 0.22; // 细颈
      const u = (y - 0.22) / 0.78;
      return 0.22 + 0.76 * Math.sin(Math.min(1, u) * Math.PI); // 球形鼓肚，底部收窄成圆底
    },
    ports: [
      { id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 },
      { id: "side_arm", type: "side_arm", xFraction: 0.86, yFraction: 0.18 },
    ],
    notes: "可选侧支管用于蒸馏；耐高温，可直接架在加热台上",
  },
  test_tube: {
    id: "test_tube", nameZh: "大试管", nameEn: "Test Tube", category: "reaction",
    capacityMl: 50, aspectRatio: 0.32, needsStand: false, heatResistant: true, chemistryCapable: true,
    widthProfile: (y) => (y < 0.82 ? 0.85 : 0.85 * Math.sqrt(Math.max(0, 1 - ((y - 0.82) / 0.18) ** 2))),
    ports: [{ id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 }],
    notes: "支持试管夹倾斜放置或固定在试管架上",
  },
  graduated_cylinder: {
    id: "graduated_cylinder", nameZh: "细长量筒", nameEn: "Graduated Cylinder", category: "reaction",
    capacityMl: 100, aspectRatio: 0.26, needsStand: false, heatResistant: false, chemistryCapable: true,
    widthProfile: () => 0.7,
    ports: [{ id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 }],
    notes: "带刻度线，专用于密度分层塔与精准量取",
  },
  gas_jar: {
    id: "gas_jar", nameZh: "集气瓶", nameEn: "Gas Collecting Jar", category: "reaction",
    capacityMl: 250, aspectRatio: 0.5, needsStand: false, heatResistant: false, chemistryCapable: true,
    widthProfile: () => 0.92,
    ports: [{ id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 }],
    notes: "磨砂玻璃片盖子；正放收集重气体，倒放收集轻气体",
  },

  // ===================== 二、定量滴加与分离类 (4) =====================
  burette: {
    id: "burette", nameZh: "酸式/碱式滴定管", nameEn: "Burette", category: "dosing_separation",
    capacityMl: 50, aspectRatio: 0.16, needsStand: true, heatResistant: false, chemistryCapable: false,
    widthProfile: (y) => (y < 0.9 ? 0.6 : 0.6 - (y - 0.9) * 3), // 底部收窄到旋塞+滴口
    ports: [
      { id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 },
      { id: "valve", type: "valve_bottom", xFraction: 0.5, yFraction: 0.97 },
    ],
    notes: "支持单滴0.05mL / 连续滴流两种模式；流速0~100%可调",
  },
  separatory_funnel: {
    id: "separatory_funnel", nameZh: "梨形分液漏斗", nameEn: "Separatory Funnel", category: "dosing_separation",
    capacityMl: 125, aspectRatio: 0.55, needsStand: true, heatResistant: false, chemistryCapable: true,
    widthProfile: (y) => {
      if (y < 0.15) return 0.4; // 磨口塞颈部
      if (y < 0.75) return 0.4 + 0.58 * Math.sin(((y - 0.15) / 0.6) * Math.PI); // 梨形鼓肚
      return Math.max(0.12, 0.4 - (y - 0.75) * 1.1); // 底部活塞细管
    },
    ports: [
      { id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.05 },
      { id: "valve", type: "valve_bottom", xFraction: 0.5, yFraction: 0.97 },
    ],
    notes: "可按密度分层逐层放液，支持打开活塞逐层放出下层液体",
  },
  filter_funnel: {
    id: "filter_funnel", nameZh: "过滤漏斗(含滤纸)", nameEn: "Filter Funnel", category: "dosing_separation",
    capacityMl: 100, aspectRatio: 0.6, needsStand: true, heatResistant: false, chemistryCapable: false,
    widthProfile: (y) => (y < 0.55 ? 1 - 0.78 * (y / 0.55) : 0.22),
    ports: [
      { id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 },
      { id: "stem", type: "valve_bottom", xFraction: 0.5, yFraction: 0.95 },
    ],
    notes: "可架在烧杯或锥形瓶正上方过滤悬浊液（滤纸截留沉淀，滤液流出）",
  },
  evaporating_dish: {
    id: "evaporating_dish", nameZh: "蒸发皿/培养皿", nameEn: "Evaporating Dish", category: "dosing_separation",
    capacityMl: 120, aspectRatio: 1.8, needsStand: false, heatResistant: true, chemistryCapable: true,
    widthProfile: (y) => 1 - 0.3 * y * y,
    ports: [{ id: "mouth", type: "mouth_top", xFraction: 0.5, yFraction: 0.0 }],
    notes: "敞口浅底，蒸发速率约为普通烧杯的3倍，专用于蒸发结晶与焰色/显色观察",
  },

  // ===================== 三、传质与特种连接类 (4) =====================
  gas_wash_bottle: {
    id: "gas_wash_bottle", nameZh: "洗气瓶", nameEn: "Gas Wash Bottle", category: "mass_transfer_connection",
    capacityMl: 250, aspectRatio: 0.72, needsStand: false, heatResistant: false, chemistryCapable: true,
    widthProfile: (y) => (y < 0.2 ? 0.3 : y < 0.85 ? 0.3 + 0.65 * ((y - 0.2) / 0.65) : 0.95),
    ports: [
      { id: "dip_inlet", type: "dip_inlet", xFraction: 0.32, yFraction: 0.02 },
      { id: "gas_outlet", type: "gas_outlet", xFraction: 0.68, yFraction: 0.02 },
    ],
    notes: "广口瓶+长短玻璃导管：长进气管伸入液面下，短出气管在液面上方；用于除杂/干燥/检验气体",
  },
  liebig_condenser: {
    id: "liebig_condenser", nameZh: "直形冷凝管", nameEn: "Liebig Condenser", category: "mass_transfer_connection",
    capacityMl: 0, aspectRatio: 0.22, needsStand: true, heatResistant: true, chemistryCapable: false,
    widthProfile: () => 0.5,
    ports: [
      { id: "condenser_in", type: "condenser_in", xFraction: 0.1, yFraction: 0.08 },
      { id: "condenser_out", type: "condenser_out", xFraction: 0.9, yFraction: 0.92 },
    ],
    notes: "带水流冷却夹套视觉效果，管内强制维持约20°C冷却区",
  },
  drying_tube: {
    id: "drying_tube", nameZh: "U形干燥管", nameEn: "Drying Tube", category: "mass_transfer_connection",
    capacityMl: 0, aspectRatio: 0.55, needsStand: false, heatResistant: false, chemistryCapable: false,
    widthProfile: () => 0.6,
    ports: [
      { id: "gas_in", type: "dip_inlet", xFraction: 0.15, yFraction: 0.0 },
      { id: "gas_out", type: "gas_outlet", xFraction: 0.85, yFraction: 0.0 },
    ],
    notes: "可装入无水氯化钙/碱石灰/无水硫酸铜；真实U形在此版简化为单柱几何表示",
  },
  salt_bridge: {
    id: "salt_bridge", nameZh: "U形琼脂盐桥", nameEn: "Salt Bridge", category: "mass_transfer_connection",
    capacityMl: 0, aspectRatio: 0.9, needsStand: false, heatResistant: false, chemistryCapable: false,
    widthProfile: () => 0.4,
    ports: [
      { id: "end_a", type: "electrode_slot", xFraction: 0.1, yFraction: 0.5 },
      { id: "end_b", type: "electrode_slot", xFraction: 0.9, yFraction: 0.5 },
    ],
    notes: "跨接在两个敞口容器液面之间构成原电池回路；本版简化几何，跨容器传质逻辑留待下一轮",
  },
};

export const APPARATUS_LIST = Object.values(APPARATUS_DEFINITIONS);

// ---------------------------------------------------------------------------
// 几何工具函数
// ---------------------------------------------------------------------------

/** 给定 yNorm(0=开口,1=底部)，返回该器皿在该高度的半宽比例(0~1) */
export function getWidthAtY(def: ApparatusDefinition, yNorm: number): number {
  return clamp01(def.widthProfile(clamp01(yNorm)));
}

/**
 * 真实非线性"体积→液面高度"映射：对 widthProfile 做数值积分(以宽度近似截面积)，
 * 返回液面所在的 yNorm(0=开口,1=底部)。fillFraction: 当前液体体积 / 器皿总容量，0~1。
 * 对于细颈广肚的锥形瓶/圆底烧瓶，同样体积在颈部升得快、在肚部升得慢——
 * 数值积分能自动体现这一真实非线性关系，不需要为每种器皿单独写公式。
 */
export function volumeToHeightRatio(def: ApparatusDefinition, fillFraction: number, steps = 240): number {
  const f = clamp01(fillFraction);
  if (f <= 0) return 1; // 空：液面在最底部
  if (f >= 1) return 0; // 满：液面在开口处

  // 从底部(y=1)向上累积截面积，直到达到目标体积比例
  const areaAt = (y: number) => {
    const w = getWidthAtY(def, y);
    return w * w; // 用宽度的平方近似圆形截面积（不要求绝对精确，只要求单调且形状合理）
  };
  let totalArea = 0;
  const dy = 1 / steps;
  const areas: number[] = [];
  for (let i = 0; i < steps; i++) {
    const y = 1 - (i + 0.5) * dy; // 从底部往上采样
    const a = areaAt(y) * dy;
    areas.push(a);
    totalArea += a;
  }
  const target = totalArea * f;
  let acc = 0;
  for (let i = 0; i < steps; i++) {
    acc += areas[i];
    if (acc >= target) {
      const y = 1 - (i + 1) * dy;
      return clamp01(y);
    }
  }
  return 0;
}

export function getApparatusDef(id: string): ApparatusDefinition {
  return APPARATUS_DEFINITIONS[id] ?? APPARATUS_DEFINITIONS.beaker;
}

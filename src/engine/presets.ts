// src/engine/presets.ts
// 「经典整套实验装置」一键搭建模板。本版先实现第 1 套（标准固液制气+洗气检验），
// 其余 5 套（蒸馏冷凝、酸碱滴定、液液萃取分液、过滤洗涤、丹尼尔原电池）留待下一轮。
import { useLabStore } from "../store/labStore";

/** 标准固液制气 + 洗气检验三联套组：分液漏斗(稀盐酸) → 锥形瓶(大理石，制CO2)
 *  → 导气管 → 洗气瓶(澄清石灰水，检验CO2) → 导气管 → 集气瓶(收集) */
export function buildGasGenerationSetup(): void {
  const s = useLabStore.getState();

  const funnelId = s.addVessel("分液漏斗(稀盐酸)", "separatory_funnel");
  const flaskId = s.addVessel("锥形瓶(大理石+稀盐酸→CO2)", "erlenmeyer_flask");
  const washId = s.addVessel("洗气瓶(澄清石灰水)", "gas_wash_bottle");
  const jarId = s.addVessel("集气瓶(收集CO2)", "gas_jar");

  // 摆放位置：从左到右一字排开
  s.setVesselPosition(funnelId, 40, 20);
  s.setVesselPosition(flaskId, 40, 300);
  s.setVesselPosition(washId, 300, 160);
  s.setVesselPosition(jarId, 560, 160);

  // 加料：锥形瓶里先放大理石(CaCO3固体)；分液漏斗/洗气瓶先各自加水建立液体介质，
  // 再把试剂溶进去——容器现在默认全空，必须显式给出介质体积。
  s.addReagentSolid(flaskId, "CaCO3", 0.05);
  s.addDistilledWater(funnelId, 50);
  s.addReagentDissolved(funnelId, "HCl", 0.1);
  s.addDistilledWater(washId, 100);
  s.addReagentDissolved(washId, "Ca(OH)2", 0.01);

  // 连接：分液漏斗 --滴加管--> 锥形瓶；锥形瓶 --导气管--> 洗气瓶 --导气管--> 集气瓶
  s.addConnection("liquid_drip", funnelId, "valve", flaskId, "mouth");
  s.addConnection("gas_tube", flaskId, "mouth", washId, "dip_inlet");
  s.addConnection("gas_tube", washId, "gas_outlet", jarId, "mouth");

  s.selectVessel(flaskId);
}

export interface PresetDef {
  id: string;
  nameZh: string;
  build: () => void;
  implemented: boolean;
}

export const PRESETS: PresetDef[] = [
  { id: "gas_generation", nameZh: "① 固液制气+洗气检验+尾气吸收三联套组", build: buildGasGenerationSetup, implemented: true },
  { id: "distillation", nameZh: "② 常压蒸馏与冷凝提纯装置（下一轮实现）", build: () => undefined, implemented: false },
  { id: "titration", nameZh: "③ 标准酸碱中和滴定装置（下一轮实现）", build: () => undefined, implemented: false },
  { id: "extraction", nameZh: "④ 液-液萃取与分液装置（下一轮实现）", build: () => undefined, implemented: false },
  { id: "filtration", nameZh: "⑤ 悬浊液过滤与沉淀洗涤装置（下一轮实现）", build: () => undefined, implemented: false },
  { id: "galvanic_cell", nameZh: "⑥ 丹尼尔铜锌原电池装置（下一轮实现）", build: () => undefined, implemented: false },
];

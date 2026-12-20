// src/engine/presets.ts
// 「经典整套实验装置」一键搭建模板：6 套常用装置均可一键构建到实验桌面。
import { useLabStore } from "../store/labStore";

/** 标准固液制气 + 洗气检验三联套组：分液漏斗(稀盐酸) → 锥形瓶(大理石，制CO2)
 *  → 导气管 → 洗气瓶(澄清石灰水，检验CO2) → 导气管 → 集气瓶(收集) */
export function buildGasGenerationSetup(): void {
  const s = useLabStore.getState();

  const funnelId = s.addVessel("分液漏斗(稀盐酸)", "separatory_funnel");
  const flaskId = s.addVessel("锥形瓶(大理石+稀盐酸→CO2)", "erlenmeyer_flask");
  const washId = s.addVessel("洗气瓶(澄清石灰水)", "gas_wash_bottle");
  const jarId = s.addVessel("集气瓶(收集CO2)", "gas_jar");

  // 摆放位置：从左到右错落排开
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
  // 常温饱和澄清石灰水浓度约 0.02 mol/L（100mL≈0.002mol），过量会以固体悬浮而非澄清溶液
  s.addReagentDissolved(washId, "Ca(OH)2", 0.002);

  // 连接：分液漏斗 --滴加管--> 锥形瓶；锥形瓶 --导气管--> 洗气瓶 --导气管--> 集气瓶
  s.addConnection("liquid_drip", funnelId, "valve", flaskId, "mouth");
  s.addConnection("gas_tube", flaskId, "mouth", washId, "dip_inlet");
  s.addConnection("gas_tube", washId, "gas_outlet", jarId, "mouth");

  s.selectVessel(flaskId);
}

/** 常压蒸馏与冷凝提纯：圆底蒸馏烧瓶(盐水/乙醇-水) → 侧管导气 → 接收瓶(冰水浴冷凝收集) */
export function buildDistillationSetup(): void {
  const s = useLabStore.getState();
  const flaskId = s.addVessel("蒸馏烧瓶(乙醇-水混合液)", "round_bottom_flask");
  const recvId = s.addVessel("接收瓶(冷凝馏分)", "erlenmeyer_flask");
  s.setVesselPosition(flaskId, 40, 40);
  s.setVesselPosition(recvId, 420, 160);

  s.addDistilledWater(flaskId, 100);
  s.addReagentDissolved(flaskId, "NaCl", 0.05);
  s.addReagentDissolved(flaskId, "C2H5OH", 0.05);
  s.addConnection("gas_tube", flaskId, "side_arm", recvId, "mouth");
  s.setHeaterPower(flaskId, 1500);
  s.selectVessel(flaskId);
}

/** 标准酸碱中和滴定：滴定管(盐酸标准液) → 滴加管 → 锥形瓶(氢氧化钠待测液) */
export function buildTitrationSetup(): void {
  const s = useLabStore.getState();
  const buretteId = s.addVessel("滴定管(HCl标准液)", "burette");
  const flaskId = s.addVessel("锥形瓶(NaOH待测液)", "erlenmeyer_flask");
  s.setVesselPosition(buretteId, 40, 20);
  s.setVesselPosition(flaskId, 300, 240);

  s.addDistilledWater(buretteId, 50);
  s.addReagentDissolved(buretteId, "HCl", 0.05);
  s.addDistilledWater(flaskId, 50);
  s.addReagentDissolved(flaskId, "NaOH", 0.005);
  s.addReagentDissolved(flaskId, "Phenolphthalein", 0.0005);
  s.addConnection("liquid_drip", buretteId, "valve", flaskId, "mouth");
  s.selectVessel(flaskId);
}

/** 液-液萃取与分液：分液漏斗(碘水+四氯化碳) → 活塞放液 → 烧杯接收下层有机相 */
export function buildExtractionSetup(): void {
  const s = useLabStore.getState();
  const funnelId = s.addVessel("分液漏斗(碘水+CCl4)", "separatory_funnel");
  const beakerId = s.addVessel("烧杯(接收下层有机相)", "beaker");
  s.setVesselPosition(funnelId, 40, 20);
  s.setVesselPosition(beakerId, 320, 300);

  s.addDistilledWater(funnelId, 50);
  s.addReagentDissolved(funnelId, "I2", 0.001);
  s.addReagentDissolved(funnelId, "CCl4", 0.02);
  s.addConnection("liquid_drip", funnelId, "valve", beakerId, "mouth");
  s.selectVessel(funnelId);
}

/** 悬浊液过滤与沉淀洗涤：过滤漏斗(含滤纸) → 滤液流入下方烧杯 */
export function buildFiltrationSetup(): void {
  const s = useLabStore.getState();
  const funnelId = s.addVessel("过滤漏斗(含滤纸)", "filter_funnel");
  const beakerId = s.addVessel("烧杯(接收滤液)", "beaker");
  s.setVesselPosition(funnelId, 40, 20);
  s.setVesselPosition(beakerId, 320, 300);

  s.addDistilledWater(funnelId, 100);
  s.addReagentDissolved(funnelId, "CuSO4", 0.01);
  s.addReagentDissolved(funnelId, "NaOH", 0.02);
  s.addConnection("liquid_drip", funnelId, "stem", beakerId, "mouth");
  s.selectVessel(beakerId);
}

/** 丹尼尔铜锌原电池：锌半电池 + 铜半电池，盐桥导通，输出约 1.1V */
export function buildGalvanicCellSetup(): void {
  const s = useLabStore.getState();
  const znId = s.addVessel("锌半电池(ZnSO4+Zn)", "beaker");
  const cuId = s.addVessel("铜半电池(CuSO4+Cu)", "beaker");
  s.setVesselPosition(znId, 40, 60);
  s.setVesselPosition(cuId, 380, 60);

  s.addDistilledWater(znId, 100);
  s.addReagentDissolved(znId, "ZnSO4", 0.1);
  s.addReagentSolid(znId, "Zn", 0.02);
  s.addDistilledWater(cuId, 100);
  s.addReagentDissolved(cuId, "CuSO4", 0.1);
  s.addReagentSolid(cuId, "Cu", 0.02);
  s.addConnection("salt_bridge", znId, "mouth", cuId, "mouth");
  s.selectVessel(znId);
}

export interface PresetDef {
  id: string;
  nameZh: string;
  build: () => void;
  implemented: boolean;
}

export const PRESETS: PresetDef[] = [
  { id: "gas_generation", nameZh: "① 固液制气+洗气检验+尾气吸收三联套组", build: buildGasGenerationSetup, implemented: true },
  { id: "distillation", nameZh: "② 常压蒸馏与冷凝提纯装置", build: buildDistillationSetup, implemented: true },
  { id: "titration", nameZh: "③ 标准酸碱中和滴定装置", build: buildTitrationSetup, implemented: true },
  { id: "extraction", nameZh: "④ 液-液萃取与分液装置", build: buildExtractionSetup, implemented: true },
  { id: "filtration", nameZh: "⑤ 悬浊液过滤与沉淀洗涤装置", build: buildFiltrationSetup, implemented: true },
  { id: "galvanic_cell", nameZh: "⑥ 丹尼尔铜锌原电池装置", build: buildGalvanicCellSetup, implemented: true },
];

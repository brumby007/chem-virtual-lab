// src/data/substances/08_daily_biochem.ts
// 生活混合物与生物化学试剂数据库：20 种，严格按用户清单逐条录入。
// 生活与家居常见品(12) + 生物化学与食品体系(8) = 20
// 说明：
//  - 多数条目是"按真实浓度/配方建模"的复配产品或生物体系(白醋/84消毒液/洁厕灵/
//    医用酒精/双氧水等)：复用其有效成分的真实分子式与热力学数据，density/
//    meltingPoint/boilingPoint 按稀释后水基溶液的实际物理表现调整，并在 odorTag
//    中注明典型浓度，这是教学模拟的合理简化，并非声称该浓度溶液本身是纯物质。
//  - 食用油/碘伏/碳酸饮料/泡腾片/牛奶/蛋清/蜂蜜/酵母悬液/酶溶液等组成不固定的
//    真实混合物/生物体系，没有单一确定分子式，formula 用占位字符串标注
//    （校验脚本给警告而非错误），molarMass 填 0 作为占位。
//  - 干冰、液氮分别复用 CO2、N2 的分子式，但以不同 id/物态(固/液)区分。
import type { Substance } from "../../types/chemistry";

export const DAILY_BIOCHEM: Record<string, Substance> = {
  "Vinegar": {
    id: "Vinegar", nameZh: "白醋(5%乙酸水溶液)", nameEn: "Vinegar (5% acetic acid)", formula: "CH3COOH", category: "other",
    molarMass: 60.052, stateAtSTP: "aqueous", density: 1.006, meltingPoint: -2, boilingPoint: 100.2,
    specificHeat: 3.9, polarityLogP: -0.17, deltaHf: -484.5, entropyS: 159.8,
    safety: { health: 1, flammability: 1, instability: 0 },
    odorTag: "家用白醋，乙酸质量分数约5%，密度/熔沸点按稀溶液(接近水)估算，分子本身理化数据沿用乙酸",
  },
  "VegetableOil": {
    id: "VegetableOil", nameZh: "食用油", nameEn: "Vegetable oil", formula: "TriglycerideMixture", category: "other",
    molarMass: 885.0, stateAtSTP: "liquid", density: 0.92, meltingPoint: -10, boilingPoint: 300,
    specificHeat: 2.0, polarityLogP: 8.0, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 1, instability: 0 },
    odorTag: "甘油三酯混合物，不同植物来源(大豆/菜籽/花生等)组成比例各异，无单一确定分子式",
  },
  "Bleach84": {
    id: "Bleach84", nameZh: "84消毒液(5%次氯酸钠溶液)", nameEn: "Bleach (5% NaClO)", formula: "NaClO", category: "other",
    molarMass: 74.439, stateAtSTP: "aqueous", density: 1.05, meltingPoint: -20, boilingPoint: 100,
    specificHeat: 3.9, polarityLogP: -1.0, deltaHf: -347.3, entropyS: 96.0,
    safety: { health: 3, flammability: 0, instability: 2, special: ["OX", "COR"] },
    dissociation: { isStrong: true, products: [{ ionId: "Na+", stoichiometry: 1 }, { ionId: "ClO-", stoichiometry: 1 }] },
    odorTag: "有效氯(以NaClO计)约5%的家用消毒液，刺激性气味，不可与洁厕灵等酸性清洁剂混用(会产生有毒氯气)",
  },
  "ToiletCleaner": {
    id: "ToiletCleaner", nameZh: "洁厕灵(10%盐酸)", nameEn: "Toilet cleaner (10% HCl)", formula: "HCl", category: "other",
    molarMass: 36.458, stateAtSTP: "aqueous", density: 1.05, meltingPoint: -15, boilingPoint: 100,
    specificHeat: 3.9, polarityLogP: -0.3, deltaHf: -92.3, entropyS: 186.9,
    safety: { health: 3, flammability: 0, instability: 1, special: ["COR"] },
    dissociation: { isStrong: true, products: [{ ionId: "H+", stoichiometry: 1 }, { ionId: "Cl-", stoichiometry: 1 }] },
    odorTag: "盐酸质量分数约10%的厕所清洁剂，主要用于溶解水垢(碳酸钙)，切勿与84消毒液混用",
  },
  "PovidoneIodine": {
    id: "PovidoneIodine", nameZh: "医用碘伏(0.5%有效碘)", nameEn: "Povidone-iodine (0.5%)", formula: "PVP_I2_Mixture", category: "other",
    molarMass: 253.81, stateAtSTP: "aqueous", density: 1.03, meltingPoint: 0, boilingPoint: 100,
    specificHeat: 3.9, polarityLogP: -1.0, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 1, flammability: 0, instability: 0 },
    odorTag: "聚维酮(PVP)与碘的络合物水溶液，有效碘约0.5%，广谱医用皮肤黏膜消毒剂，无单一确定分子式",
  },
  "MedicalAlcohol": {
    id: "MedicalAlcohol", nameZh: "医用酒精(75%乙醇)", nameEn: "Medical alcohol (75% ethanol)", formula: "C2H5OH", category: "other",
    molarMass: 46.069, stateAtSTP: "aqueous", density: 0.863, meltingPoint: -30, boilingPoint: 82,
    specificHeat: 3.3, polarityLogP: -0.14, deltaHf: -277.6, entropyS: 160.7,
    safety: { health: 2, flammability: 3, instability: 0 },
    odorTag: "乙醇体积分数75%，医用消毒最佳浓度(无水乙醇反而因使菌体表面蛋白质迅速凝固形成保护层而杀菌效果较差)",
  },
  "HouseholdH2O2": {
    id: "HouseholdH2O2", nameZh: "家用双氧水(3%过氧化氢)", nameEn: "Household hydrogen peroxide (3%)", formula: "H2O2", category: "other",
    molarMass: 34.014, stateAtSTP: "aqueous", density: 1.01, meltingPoint: -2, boilingPoint: 100,
    specificHeat: 4.0, polarityLogP: -1.57, deltaHf: -187.8, entropyS: 109.6,
    safety: { health: 1, flammability: 0, instability: 1, special: ["OX"] },
    odorTag: "过氧化氢质量分数3%，常用于皮肤伤口消毒，遇血液中过氧化氢酶迅速分解产生气泡",
  },
  "SodiumStearate": {
    id: "SodiumStearate", nameZh: "肥皂(硬脂酸钠)", nameEn: "Sodium stearate (soap)", formula: "C17H35COONa", category: "salt",
    cas: "822-16-2",
    molarMass: 306.466, stateAtSTP: "solid", density: 1.02, meltingPoint: 245, boilingPoint: 360,
    specificHeat: 2.0, polarityLogP: 2.0, deltaHf: -1020.0, entropyS: 420.0,
    safety: { health: 0, flammability: 1, instability: 0 },
    dissociation: { isStrong: true, products: [{ ionId: "Na+", stoichiometry: 1 }, { ionId: "C17H35COO-", stoichiometry: 1 }] },
    odorTag: "长链脂肪酸钠盐，传统肥皂主成分，表面活性剂，硬水中易与Ca2+/Mg2+生成浮渣",
  },
  "SDS": {
    id: "SDS", nameZh: "洗洁精主成分(十二烷基硫酸钠)", nameEn: "Sodium dodecyl sulfate (SDS)", formula: "C12H25SO4Na", category: "salt",
    cas: "151-21-3",
    molarMass: 288.378, stateAtSTP: "solid", density: 1.01, meltingPoint: 204, boilingPoint: 230,
    specificHeat: 1.8, polarityLogP: 1.6, deltaHf: -1200.0, entropyS: 450.0,
    safety: { health: 2, flammability: 1, instability: 0 },
    dissociation: { isStrong: true, products: [{ ionId: "Na+", stoichiometry: 1 }, { ionId: "C12H25SO4-", stoichiometry: 1 }] },
    odorTag: "阴离子表面活性剂，洗洁精/洗发水常见去污成分",
  },
  "DryIce": {
    id: "DryIce", nameZh: "干冰(固态二氧化碳)", nameEn: "Dry ice (solid CO2)", formula: "CO2", category: "gas",
    cas: "124-38-9",
    molarMass: 44.009, stateAtSTP: "solid", density: 1.56, meltingPoint: -78.5, boilingPoint: -78.4,
    specificHeat: 1.0, polarityLogP: -0.4, deltaHf: -418.7, entropyS: 112.0,
    safety: { health: 0, flammability: 0, instability: 1 },
    odorTag: "固态二氧化碳，常压下不经液态直接升华(-78.5°C)，常用于舞台烟雾效果及食品保鲜运输",
  },
  "LiquidN2": {
    id: "LiquidN2", nameZh: "液氮", nameEn: "Liquid nitrogen", formula: "N2", category: "gas",
    cas: "7727-37-9",
    molarMass: 28.014, stateAtSTP: "liquid", density: 0.808, meltingPoint: -210.0, boilingPoint: -195.8,
    specificHeat: 2.04, polarityLogP: -0.5, deltaHf: 0.0, entropyS: 96.0,
    safety: { health: 0, flammability: 0, instability: 0 },
    odorTag: "常用低温冷却/速冻试剂，接触皮肤可致严重冻伤，密闭容器中气化膨胀可致爆炸风险",
  },
  "CarbonatedWater": {
    id: "CarbonatedWater", nameZh: "碳酸饮料", nameEn: "Carbonated water/beverage", formula: "CarbonatedBeverageMixture", category: "other",
    molarMass: 62.0, stateAtSTP: "liquid", density: 1.03, meltingPoint: -3, boilingPoint: 100,
    specificHeat: 4.0, polarityLogP: -1.2, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 0, instability: 1 },
    odorTag: "溶有加压CO2气体的糖水基饮料，开封后压强释放、CO2缓慢逸出产生气泡",
  },
  "VitaminC": {
    id: "VitaminC", nameZh: "维生素C(抗坏血酸)", nameEn: "Vitamin C (ascorbic acid)", formula: "C6H8O6", category: "organic",
    cas: "50-81-7",
    molarMass: 176.124, stateAtSTP: "solid", density: 1.65, meltingPoint: 190, boilingPoint: 250,
    specificHeat: 1.2, polarityLogP: -1.85, deltaHf: -1036.0, entropyS: 204.0,
    safety: { health: 1, flammability: 0, instability: 0 },
    pKa: [4.10, 11.6],
    odorTag: "强还原性，可使酸性高锰酸钾/碘液褪色，是经典抗氧化剂与食品营养强化剂",
  },
  "EffervescentTablet": {
    id: "EffervescentTablet", nameZh: "维生素C泡腾片", nameEn: "Vitamin C effervescent tablet", formula: "TabletMixture", category: "other",
    molarMass: 176.0, stateAtSTP: "solid", density: 1.5, meltingPoint: 150, boilingPoint: 200,
    specificHeat: 1.3, polarityLogP: -1.5, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 0, instability: 0 },
    odorTag: "维生素C+碳酸氢钠+柠檬酸等压制而成，遇水柠檬酸与碳酸氢钠反应释放CO2气泡并形成酸性溶液",
  },
  "Milk": {
    id: "Milk", nameZh: "牛奶(酪蛋白乳液)", nameEn: "Milk (casein emulsion)", formula: "CaseinEmulsionMixture", category: "other",
    molarMass: 180.0, stateAtSTP: "liquid", density: 1.03, meltingPoint: -0.5, boilingPoint: 100.1,
    specificHeat: 3.9, polarityLogP: -1.0, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 0, instability: 0 },
    odorTag: "酪蛋白等蛋白质+脂肪球+乳糖的水基胶体乳状液，遇强酸/重金属盐/高浓度乙醇可发生蛋白质变性凝结",
  },
  "EggAlbumin": {
    id: "EggAlbumin", nameZh: "鸡蛋清溶液(白蛋白)", nameEn: "Egg albumin solution", formula: "AlbuminProteinMixture", category: "other",
    molarMass: 100.0, stateAtSTP: "aqueous", density: 1.04, meltingPoint: 0, boilingPoint: 100,
    specificHeat: 4.0, polarityLogP: -1.5, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 0, instability: 0 },
    odorTag: "卵清蛋白水溶液，双缩脲试剂检验呈紫色，遇Cu2+/Pb2+等重金属盐会发生不可逆变性沉淀",
  },
  "Honey": {
    id: "Honey", nameZh: "蜂蜜", nameEn: "Honey", formula: "HoneyMixture", category: "other",
    molarMass: 180.16, stateAtSTP: "liquid", density: 1.42, meltingPoint: -3, boilingPoint: 100,
    specificHeat: 2.4, polarityLogP: -2.0, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 0, instability: 0 },
    odorTag: "主要成分为果糖、葡萄糖及约17%水分的过饱和糖类混合物，因含糖量高难以真正冻结",
  },
  "YeastSuspension": {
    id: "YeastSuspension", nameZh: "酵母悬液(含过氧化氢酶)", nameEn: "Yeast suspension (catalase)", formula: "YeastCellSuspension", category: "other",
    molarMass: 100.0, stateAtSTP: "aqueous", density: 1.01, meltingPoint: 0, boilingPoint: 100,
    specificHeat: 4.0, polarityLogP: -1.5, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 0, instability: 0 },
    catalyzesReactionTags: ["H2O2_decomposition"],
    odorTag: "酵母菌体内富含过氧化氢酶，可高效催化双氧水分解放出O2气泡",
  },
  "Amylase": {
    id: "Amylase", nameZh: "淀粉酶溶液", nameEn: "Amylase solution", formula: "AmylaseEnzymeSolution", category: "other",
    molarMass: 100.0, stateAtSTP: "aqueous", density: 1.0, meltingPoint: 0, boilingPoint: 100,
    specificHeat: 4.0, polarityLogP: -1.5, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 0, instability: 0 },
    catalyzesReactionTags: ["starch_hydrolysis"],
    odorTag: "37°C左右最适温度催化淀粉水解为麦芽糖/葡萄糖，使碘液检验由蓝变浅；高温(>60°C)或强酸强碱会使其变性失活",
  },
  "Pepsin": {
    id: "Pepsin", nameZh: "胃蛋白酶溶液", nameEn: "Pepsin solution", formula: "PepsinEnzymeSolution", category: "other",
    molarMass: 100.0, stateAtSTP: "aqueous", density: 1.0, meltingPoint: 0, boilingPoint: 100,
    specificHeat: 4.0, polarityLogP: -1.5, deltaHf: 0.0, entropyS: 0.0,
    safety: { health: 0, flammability: 0, instability: 0 },
    catalyzesReactionTags: ["protein_hydrolysis"],
    odorTag: "需强酸性环境(pH约1.5-2.2)才能发挥最佳催化活性，水解蛋白质为多肽/氨基酸",
  },
};

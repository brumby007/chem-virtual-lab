// src/data/substances/index.ts
// 汇总全部批次的模块化物质数据库。后续批次(03~08)生成后，在此追加合并即可。
import type { Substance } from "../../types/chemistry";
import { ELEMENTS } from "./01_elements";
import { ACIDS_BASES_OXIDES } from "./02_acids_bases_oxides";
import { MAIN_GROUP_SALTS } from "./03_main_group_salts";
import { TRANSITION_METAL_SALTS } from "./04_transition_metal_salts";
import { ORGANIC_COMPOUNDS } from "./05_organic_compounds";
import { INDICATORS_REAGENTS } from "./06_indicators_reagents";
import { SOLVENTS_CATALYSTS_MINERALS } from "./07_solvents_catalysts_minerals";
import { DAILY_BIOCHEM } from "./08_daily_biochem";
import { PRECIPITATES_PRODUCTS } from "./09_precipitates_products";

export const SUBSTANCE_BATCHES: Record<string, Record<string, Substance>> = {
  "01_elements": ELEMENTS,
  "02_acids_bases_oxides": ACIDS_BASES_OXIDES,
  "03_main_group_salts": MAIN_GROUP_SALTS,
  "04_transition_metal_salts": TRANSITION_METAL_SALTS,
  "05_organic_compounds": ORGANIC_COMPOUNDS,
  "06_indicators_reagents": INDICATORS_REAGENTS,
  "07_solvents_catalysts_minerals": SOLVENTS_CATALYSTS_MINERALS,
  "08_daily_biochem": DAILY_BIOCHEM,
  "09_precipitates_products": PRECIPITATES_PRODUCTS,
};

export const ALL_SUBSTANCES: Record<string, Substance> = Object.assign(
  {},
  ...Object.values(SUBSTANCE_BATCHES)
);

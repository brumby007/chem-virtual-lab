// src/data/ions.ts
// 溶液中真实存在的离子种类数据库（示例集，可按需扩展）。
import type { Ion } from "../types/chemistry";

export const IONS: Record<string, Ion> = {
  "H+": {
    id: "H+", nameZh: "氢离子", nameEn: "Hydrogen ion", formula: "H+", charge: 1,
    molarMass: 1.008, deltaHfAq: 0, entropySAq: 0,
  },
  "OH-": {
    id: "OH-", nameZh: "氢氧根离子", nameEn: "Hydroxide ion", formula: "OH-", charge: -1,
    molarMass: 17.007, deltaHfAq: -230.0, entropySAq: -10.8,
  },
  "Na+": {
    id: "Na+", nameZh: "钠离子", nameEn: "Sodium ion", formula: "Na+", charge: 1,
    molarMass: 22.99, deltaHfAq: -240.1, entropySAq: 59.0,
    flameTestColor: { wavelengthNm: 589, colorRGB: { r: 255, g: 213, b: 79, a: 1 } },
  },
  "Cl-": {
    id: "Cl-", nameZh: "氯离子", nameEn: "Chloride ion", formula: "Cl-", charge: -1,
    molarMass: 35.45, deltaHfAq: -167.2, entropySAq: 56.5,
  },
  "K+": {
    id: "K+", nameZh: "钾离子", nameEn: "Potassium ion", formula: "K+", charge: 1,
    molarMass: 39.10, deltaHfAq: -252.4, entropySAq: 102.5,
    flameTestColor: { wavelengthNm: 404, colorRGB: { r: 180, g: 100, b: 220, a: 1 } },
  },
  "Rb+": {
    id: "Rb+", nameZh: "铷离子", nameEn: "Rubidium ion", formula: "Rb+", charge: 1,
    molarMass: 85.47, deltaHfAq: -251.2, entropySAq: 121.5,
    flameTestColor: { wavelengthNm: 780, colorRGB: { r: 180, g: 20, b: 60, a: 1 } },
  },
  "Ca2+": {
    id: "Ca2+", nameZh: "钙离子", nameEn: "Calcium ion", formula: "Ca2+", charge: 2,
    molarMass: 40.08, deltaHfAq: -542.8, entropySAq: -53.1,
    flameTestColor: { wavelengthNm: 622, colorRGB: { r: 255, g: 110, b: 80, a: 1 } },
  },
  "CO3^2-": {
    id: "CO3^2-", nameZh: "碳酸根离子", nameEn: "Carbonate ion", formula: "CO3^2-", charge: -2,
    molarMass: 60.01, deltaHfAq: -677.1, entropySAq: -56.9,
  },
  "HCO3-": {
    id: "HCO3-", nameZh: "碳酸氢根离子", nameEn: "Bicarbonate ion", formula: "HCO3-", charge: -1,
    molarMass: 61.02, deltaHfAq: -692.0, entropySAq: 91.2,
  },
  "SO4^2-": {
    id: "SO4^2-", nameZh: "硫酸根离子", nameEn: "Sulfate ion", formula: "SO4^2-", charge: -2,
    molarMass: 96.06, deltaHfAq: -909.3, entropySAq: 20.1,
  },
  "Ba2+": {
    id: "Ba2+", nameZh: "钡离子", nameEn: "Barium ion", formula: "Ba2+", charge: 2,
    molarMass: 137.33, deltaHfAq: -537.6, entropySAq: 9.6,
    flameTestColor: { wavelengthNm: 524, colorRGB: { r: 120, g: 255, b: 140, a: 1 } },
  },
  "Ag+": {
    id: "Ag+", nameZh: "银离子", nameEn: "Silver ion", formula: "Ag+", charge: 1,
    molarMass: 107.87, deltaHfAq: 105.6, entropySAq: 72.7,
  },
  "NO3-": {
    id: "NO3-", nameZh: "硝酸根离子", nameEn: "Nitrate ion", formula: "NO3-", charge: -1,
    molarMass: 62.00, deltaHfAq: -207.4, entropySAq: 146.4,
  },
  "Cu2+": {
    id: "Cu2+", nameZh: "铜离子", nameEn: "Copper(II) ion", formula: "Cu2+", charge: 2,
    molarMass: 63.55, deltaHfAq: 64.8, entropySAq: -99.6,
    colorAq: { r: 110, g: 185, b: 230, a: 1 },
  },
  "Fe3+": {
    id: "Fe3+", nameZh: "铁离子", nameEn: "Iron(III) ion", formula: "Fe3+", charge: 3,
    molarMass: 55.85, deltaHfAq: -48.5, entropySAq: -315.9,
    colorAq: { r: 220, g: 165, b: 60, a: 1 },
  },
  "Fe2+": {
    id: "Fe2+", nameZh: "亚铁离子", nameEn: "Iron(II) ion", formula: "Fe2+", charge: 2,
    molarMass: 55.85, deltaHfAq: -89.1, entropySAq: -137.7,
    colorAq: { r: 150, g: 220, b: 150, a: 1 },
  },
  "SCN-": {
    id: "SCN-", nameZh: "硫氰酸根离子", nameEn: "Thiocyanate ion", formula: "SCN-", charge: -1,
    molarMass: 58.08, deltaHfAq: 76.4, entropySAq: 144.3,
  },
  "Fe(SCN)2+": {
    id: "Fe(SCN)2+", nameZh: "硫氰合铁离子", nameEn: "Iron(III) thiocyanate complex", formula: "[Fe(SCN)]2+", charge: 2,
    molarMass: 113.93, colorAq: { r: 165, g: 20, b: 20, a: 1 },
  },
  "NH4+": {
    id: "NH4+", nameZh: "铵根离子", nameEn: "Ammonium ion", formula: "NH4+", charge: 1,
    molarMass: 18.04, deltaHfAq: -132.5, entropySAq: 113.4,
  },
  "[Cu(NH3)4]2+": {
    id: "[Cu(NH3)4]2+", nameZh: "四氨合铜离子", nameEn: "Tetraamminecopper(II) ion", formula: "[Cu(NH3)4]2+", charge: 2,
    molarMass: 131.67, colorAq: { r: 25, g: 65, b: 215, a: 1 },
  },
  "[Ag(NH3)2]+": {
    id: "[Ag(NH3)2]+", nameZh: "银氨配离子", nameEn: "Diamminesilver(I) ion", formula: "[Ag(NH3)2]+", charge: 1,
    molarMass: 141.93,
  },
  "AlO2-": {
    id: "AlO2-", nameZh: "偏铝酸根离子", nameEn: "Aluminate ion", formula: "AlO2-", charge: -1,
    molarMass: 58.98,
  },
  "Al3+": {
    id: "Al3+", nameZh: "铝离子", nameEn: "Aluminum ion", formula: "Al3+", charge: 3,
    molarMass: 26.98, deltaHfAq: -531.4, entropySAq: -325.1,
  },
  "Zn2+": {
    id: "Zn2+", nameZh: "锌离子", nameEn: "Zinc ion", formula: "Zn2+", charge: 2,
    molarMass: 65.38, deltaHfAq: -153.9, entropySAq: -112.1,
  },
  "I-": {
    id: "I-", nameZh: "碘离子", nameEn: "Iodide ion", formula: "I-", charge: -1,
    molarMass: 126.90, deltaHfAq: -55.2, entropySAq: 111.3,
  },
  "Pb2+": {
    id: "Pb2+", nameZh: "铅离子", nameEn: "Lead(II) ion", formula: "Pb2+", charge: 2,
    molarMass: 207.2, deltaHfAq: -1.7, entropySAq: 10.5,
  },
  "MnO4-": {
    id: "MnO4-", nameZh: "高锰酸根离子", nameEn: "Permanganate ion", formula: "MnO4-", charge: -1,
    molarMass: 118.94, colorAq: { r: 155, g: 30, b: 150, a: 1 },
  },
  "Mn2+": {
    id: "Mn2+", nameZh: "锰离子", nameEn: "Manganese(II) ion", formula: "Mn2+", charge: 2,
    molarMass: 54.94, colorAq: { r: 245, g: 225, b: 230, a: 0.4 },
  },
  "CH3COO-": {
    id: "CH3COO-", nameZh: "乙酸根离子", nameEn: "Acetate ion", formula: "CH3COO-", charge: -1,
    molarMass: 59.04, deltaHfAq: -486.0, entropySAq: 86.6,
  },
  "H2PO4-": {
    id: "H2PO4-", nameZh: "磷酸二氢根离子", nameEn: "Dihydrogen phosphate ion", formula: "H2PO4-", charge: -1,
    molarMass: 96.99,
  },
  "HPO4^2-": {
    id: "HPO4^2-", nameZh: "磷酸氢根离子", nameEn: "Hydrogen phosphate ion", formula: "HPO4^2-", charge: -2,
    molarMass: 95.98,
  },
  "PO4^3-": {
    id: "PO4^3-", nameZh: "磷酸根离子", nameEn: "Phosphate ion", formula: "PO4^3-", charge: -3,
    molarMass: 94.97,
  },
  "F-": {
    id: "F-", nameZh: "氟离子", nameEn: "Fluoride ion", formula: "F-", charge: -1,
    molarMass: 18.998, deltaHfAq: -332.6, entropySAq: -13.8,
  },
  "Br-": {
    id: "Br-", nameZh: "溴离子", nameEn: "Bromide ion", formula: "Br-", charge: -1,
    molarMass: 79.904, deltaHfAq: -121.6, entropySAq: 82.4,
  },
  "ClO-": {
    id: "ClO-", nameZh: "次氯酸根离子", nameEn: "Hypochlorite ion", formula: "ClO-", charge: -1,
    molarMass: 51.45, deltaHfAq: -107.1,
  },
  "HSO3-": {
    id: "HSO3-", nameZh: "亚硫酸氢根离子", nameEn: "Bisulfite ion", formula: "HSO3-", charge: -1,
    molarMass: 81.07,
  },
  "HS-": {
    id: "HS-", nameZh: "硫氢根离子", nameEn: "Bisulfide ion", formula: "HS-", charge: -1,
    molarMass: 33.07,
  },
  "H2BO3-": {
    id: "H2BO3-", nameZh: "偏硼酸氢根离子", nameEn: "Dihydrogen borate ion", formula: "H2BO3-", charge: -1,
    molarMass: 60.82,
  },
  "HSiO3-": {
    id: "HSiO3-", nameZh: "硅酸氢根离子", nameEn: "Bisilicate ion", formula: "HSiO3-", charge: -1,
    molarMass: 77.09,
  },
  "ClO4-": {
    id: "ClO4-", nameZh: "高氯酸根离子", nameEn: "Perchlorate ion", formula: "ClO4-", charge: -1,
    molarMass: 99.45,
  },
  "Li+": {
    id: "Li+", nameZh: "锂离子", nameEn: "Lithium ion", formula: "Li+", charge: 1,
    molarMass: 6.94, deltaHfAq: -278.5, entropySAq: 13.4,
    flameTestColor: { wavelengthNm: 670, colorRGB: { r: 220, g: 20, b: 60, a: 1 } },
  },
  "Mg2+": {
    id: "Mg2+", nameZh: "镁离子", nameEn: "Magnesium ion", formula: "Mg2+", charge: 2,
    molarMass: 24.305, deltaHfAq: -466.9, entropySAq: -138.1,
  },
  "HSO4-": {
    id: "HSO4-", nameZh: "硫酸氢根离子", nameEn: "Bisulfate ion", formula: "HSO4-", charge: -1,
    molarMass: 97.07,
  },
  "SO3^2-": {
    id: "SO3^2-", nameZh: "亚硫酸根离子", nameEn: "Sulfite ion", formula: "SO3^2-", charge: -2,
    molarMass: 80.06,
  },
  "S2O3^2-": {
    id: "S2O3^2-", nameZh: "硫代硫酸根离子", nameEn: "Thiosulfate ion", formula: "S2O3^2-", charge: -2,
    molarMass: 112.13,
  },
  "NO2-": {
    id: "NO2-", nameZh: "亚硝酸根离子", nameEn: "Nitrite ion", formula: "NO2-", charge: -1,
    molarMass: 46.01,
  },
  "SiO3^2-": {
    id: "SiO3^2-", nameZh: "硅酸根离子", nameEn: "Silicate ion", formula: "SiO3^2-", charge: -2,
    molarMass: 76.08,
  },
  "S^2-": {
    id: "S^2-", nameZh: "硫离子", nameEn: "Sulfide ion", formula: "S^2-", charge: -2,
    molarMass: 32.06,
  },
  "B4O7^2-": {
    id: "B4O7^2-", nameZh: "四硼酸根离子", nameEn: "Tetraborate ion", formula: "B4O7^2-", charge: -2,
    molarMass: 155.24,
  },
  "ClO3-": {
    id: "ClO3-", nameZh: "氯酸根离子", nameEn: "Chlorate ion", formula: "ClO3-", charge: -1,
    molarMass: 83.45,
  },
  "IO3-": {
    id: "IO3-", nameZh: "碘酸根离子", nameEn: "Iodate ion", formula: "IO3-", charge: -1,
    molarMass: 174.90,
  },
  "Sr2+": {
    id: "Sr2+", nameZh: "锶离子", nameEn: "Strontium ion", formula: "Sr2+", charge: 2,
    molarMass: 87.62, deltaHfAq: -545.5, entropySAq: -32.6,
    flameTestColor: { wavelengthNm: 646, colorRGB: { r: 255, g: 30, b: 30, a: 1 } },
  },
  "Fe(CN)6^4-": {
    id: "Fe(CN)6^4-", nameZh: "亚铁氰根离子(六氰合铁酸根)", nameEn: "Hexacyanoferrate(II) ion", formula: "[Fe(CN)6]4-", charge: -4,
    molarMass: 211.953, colorAq: { r: 230, g: 220, b: 60, a: 1 },
  },
  "Fe(CN)6^3-": {
    id: "Fe(CN)6^3-", nameZh: "铁氰根离子(六氰合铁酸根)", nameEn: "Hexacyanoferrate(III) ion", formula: "[Fe(CN)6]3-", charge: -3,
    molarMass: 211.953, colorAq: { r: 180, g: 60, b: 40, a: 1 },
  },
  "Cu+": {
    id: "Cu+", nameZh: "亚铜离子", nameEn: "Copper(I) ion", formula: "Cu+", charge: 1,
    molarMass: 63.546, deltaHfAq: 71.7, entropySAq: 40.6,
  },
  "MnO4^2-": {
    id: "MnO4^2-", nameZh: "锰酸根离子", nameEn: "Manganate ion", formula: "MnO4^2-", charge: -2,
    molarMass: 118.934, colorAq: { r: 20, g: 140, b: 90, a: 1 },
  },
  "Cr3+": {
    id: "Cr3+", nameZh: "铬离子", nameEn: "Chromium(III) ion", formula: "Cr3+", charge: 3,
    molarMass: 51.996, colorAq: { r: 90, g: 160, b: 90, a: 1 },
  },
  "CrO4^2-": {
    id: "CrO4^2-", nameZh: "铬酸根离子", nameEn: "Chromate ion", formula: "CrO4^2-", charge: -2,
    molarMass: 115.992, colorAq: { r: 250, g: 210, b: 30, a: 1 },
  },
  "Cr2O7^2-": {
    id: "Cr2O7^2-", nameZh: "重铬酸根离子", nameEn: "Dichromate ion", formula: "Cr2O7^2-", charge: -2,
    molarMass: 215.985, colorAq: { r: 230, g: 100, b: 20, a: 1 },
  },
  "Co2+": {
    id: "Co2+", nameZh: "钴离子", nameEn: "Cobalt(II) ion", formula: "Co2+", charge: 2,
    molarMass: 58.933, colorAq: { r: 230, g: 100, b: 140, a: 1 },
  },
  "Ni2+": {
    id: "Ni2+", nameZh: "镍离子", nameEn: "Nickel(II) ion", formula: "Ni2+", charge: 2,
    molarMass: 58.693, colorAq: { r: 100, g: 210, b: 120, a: 1 },
  },
  "Ti4+": {
    id: "Ti4+", nameZh: "钛离子", nameEn: "Titanium(IV) ion", formula: "Ti4+", charge: 4,
    molarMass: 47.867,
  },
  "VO3-": {
    id: "VO3-", nameZh: "偏钒酸根离子", nameEn: "Metavanadate ion", formula: "VO3-", charge: -1,
    molarMass: 98.939, colorAq: { r: 250, g: 230, b: 60, a: 1 },
  },
  "Sn2+": {
    id: "Sn2+", nameZh: "亚锡离子", nameEn: "Tin(II) ion", formula: "Sn2+", charge: 2,
    molarMass: 118.71,
  },
  "Sn4+": {
    id: "Sn4+", nameZh: "锡离子", nameEn: "Tin(IV) ion", formula: "Sn4+", charge: 4,
    molarMass: 118.71,
  },
  "Bi3+": {
    id: "Bi3+", nameZh: "铋离子", nameEn: "Bismuth(III) ion", formula: "Bi3+", charge: 3,
    molarMass: 208.98,
  },
  "AuCl4-": {
    id: "AuCl4-", nameZh: "四氯合金酸根离子", nameEn: "Tetrachloroaurate ion", formula: "[AuCl4]-", charge: -1,
    molarMass: 338.767, colorAq: { r: 230, g: 190, b: 60, a: 1 },
  },
  "S2O8^2-": {
    id: "S2O8^2-", nameZh: "过二硫酸根离子", nameEn: "Peroxydisulfate ion", formula: "S2O8^2-", charge: -2,
    molarMass: 192.112,
  },
  "Mo7O24^6-": {
    id: "Mo7O24^6-", nameZh: "七钼酸根离子", nameEn: "Heptamolybdate ion", formula: "[Mo7O24]6-", charge: -6,
    molarMass: 1055.626,
  },
  "C17H35COO-": {
    id: "C17H35COO-", nameZh: "硬脂酸根离子", nameEn: "Stearate ion", formula: "C17H35COO-", charge: -1,
    molarMass: 283.476,
  },
  "C12H25SO4-": {
    id: "C12H25SO4-", nameZh: "十二烷基硫酸根离子", nameEn: "Dodecyl sulfate ion", formula: "C12H25SO4-", charge: -1,
    molarMass: 265.388,
  },
  "C3H7COO-": {
    id: "C3H7COO-", nameZh: "丁酸根离子", nameEn: "Butyrate ion", formula: "C3H7COO-", charge: -1,
    molarMass: 87.098,
  },
  "Zn(OH)4^2-": {
    id: "Zn(OH)4^2-", nameZh: "四羟基合锌酸根离子", nameEn: "Tetrahydroxozincate(II) ion", formula: "[Zn(OH)4]2-", charge: -2,
    molarMass: 133.408, deltaHfAq: -1063.0,
  },
  "[Zn(NH3)4]2+": {
    id: "[Zn(NH3)4]2+", nameZh: "四氨合锌离子", nameEn: "Tetraamminezinc(II) ion", formula: "[Zn(NH3)4]2+", charge: 2,
    molarMass: 133.504,
  },
  "[Ni(NH3)6]2+": {
    id: "[Ni(NH3)6]2+", nameZh: "六氨合镍离子", nameEn: "Hexaamminenickel(II) ion", formula: "[Ni(NH3)6]2+", charge: 2,
    molarMass: 160.879, colorAq: { r: 70, g: 95, b: 220, a: 1 },
  },
  "[Co(NH3)6]2+": {
    id: "[Co(NH3)6]2+", nameZh: "六氨合钴(II)离子", nameEn: "Hexaamminecobalt(II) ion", formula: "[Co(NH3)6]2+", charge: 2,
    molarMass: 161.119, colorAq: { r: 215, g: 165, b: 90, a: 1 },
  },
  "[Ag(S2O3)2]3-": {
    id: "[Ag(S2O3)2]3-", nameZh: "二(硫代硫酸)合银酸根离子", nameEn: "Bis(thiosulfato)argentate(I) ion", formula: "[Ag(S2O3)2]3-", charge: -3,
    molarMass: 332.128,
  },
  "I3-": {
    id: "I3-", nameZh: "三碘阴离子", nameEn: "Triiodide ion", formula: "I3-", charge: -1,
    molarMass: 380.712, deltaHfAq: -51.5, colorAq: { r: 175, g: 95, b: 20, a: 1 },
  },
  "S4O6^2-": {
    id: "S4O6^2-", nameZh: "连四硫酸根离子", nameEn: "Tetrathionate ion", formula: "S4O6^2-", charge: -2,
    molarMass: 224.234, deltaHfAq: -1224.0,
  },
  "HCOO-": {
    id: "HCOO-", nameZh: "甲酸根离子", nameEn: "Formate ion", formula: "HCOO-", charge: -1,
    molarMass: 45.018, deltaHfAq: -425.6,
  },
  "C2O4^2-": {
    id: "C2O4^2-", nameZh: "草酸根离子", nameEn: "Oxalate ion", formula: "C2O4^2-", charge: -2,
    molarMass: 88.018, deltaHfAq: -825.1,
  },
  "HC2O4-": {
    id: "HC2O4-", nameZh: "草酸氢根离子", nameEn: "Hydrogen oxalate ion", formula: "HC2O4-", charge: -1,
    molarMass: 89.026, deltaHfAq: -818.4,
  },
  "Cr(OH)4-": {
    id: "Cr(OH)4-", nameZh: "四羟基合铬(III)酸根离子", nameEn: "Tetrahydroxochromate(III) ion", formula: "[Cr(OH)4]-", charge: -1,
    molarMass: 120.024, colorAq: { r: 60, g: 175, b: 95, a: 1 },
  },
  "Pb(OH)4^2-": {
    id: "Pb(OH)4^2-", nameZh: "四羟基合铅(II)酸根离子", nameEn: "Tetrahydroxoplumbate(II) ion", formula: "[Pb(OH)4]2-", charge: -2,
    molarMass: 275.228,
  },
};

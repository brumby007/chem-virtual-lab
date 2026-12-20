# 化学虚拟实验室 · 全量质量验收报告（QA_TEST_REPORT）

- 验收日期：2026-12-20
- 被测对象：`/workspace`（高自由度计算化学虚拟实验室，React 18 + TypeScript + Vite + Zustand）
- 验收范围：环境与数据库体检 → 底层引擎 39 组化学场景矩阵 → 真实 Chromium 浏览器 10 项 E2E（含视觉/音频）→ 缺陷定位与修复排序
- 工作原则：**只测不改**。本轮未修改 `src/` 下任何文件；所有新增脚本、截图、原始输出均在 `tests/qa-audit/` 下（清单见附录）。

---

## 一、总览仪表盘

| 指标 | 结果 | 说明 |
|---|---|---|
| 生产构建 `npm run build`（`tsc -b && vite build`） | ❌ **FAIL** | 1 个 TypeScript 编译错误：`src/engine/solvers/safetyPhysicsSolver.ts(69,80): error TS2339: Property 'flammability' does not exist on type 'Substance'.`（dev 模式因 Vite 不做类型检查仍可运行） |
| 单元测试 `npm test` | ✅ PASS | 11 个测试文件 / 56 个用例全部通过（1.46 s） |
| 数据库校验 `npm run validate-db` | ⚠️ 表面通过 | 仅检查新库 321 条：0 error / 18 warning；**未覆盖运行时真正使用的合并库（323 条）与 legacy 覆盖**，独立审计发现 10 条 `mp ≥ bp` 违规、39 条被旧数据覆盖（详见 P0-2） |
| 320+ 物质库健康度 | 313/323（96.9%） | 323 = 321 新库 + 2 legacy 独有（H₂O/NH₃）；323 − 10 条 `mp ≥ bp` 违规 = 313 条基础物理数据自洽；ID 唯一 321/321、必填字段缺失 0 条、144 条电解质解离电荷守恒 0 条异常 |
| 引擎矩阵（`tests/qa-audit/fullChemistryMatrix.test.ts`） | **16 / 39 PASS**（41.0%） | 23 组 FAIL；按 10 大类通过数：1/3、4/4、0/4、2/4、3/5、2/4、2/4、0/3、0/5、2/3 |
| 浏览器 E2E（Playwright + Chromium headless） | **6 / 10 PASS**（60%） | 通过：①⑥⑦⑧⑨⑩；失败：②沸水视觉、③钠入水+酚酞、④多步转化/成分透视、⑤一键预设装置 |
| 浏览器 Console errors / pageerror | **0 / 0**（10 项主流程） | 全程监听 `console.error` 与 `pageerror`，10 项主流程均为 0；**但附加发现**：对 `molarMass = 0` 的混合物使用默认「电子天平」投料会触发 NaN 并产生 21 次未捕获 `AudioParam ... non-finite` 异常（P0-3） |

> 关于「36 组」：任务书文字写 36 组，但逐项列举的小计之和为 3+4+4+4+5+4+4+3+5+3 = **39 组**。本报告不做删减，按 39 组逐条给出结果（与任务书列举的每一条一一对应）。

**一句话结论**：工程能跑、演示主链路（投料→反应→时间线→挑战→导出）骨架完整，但**发布阻断级问题 3 个**（编译失败、数据库被 legacy 覆盖、零摩尔质量投料致 NaN），核心化学引擎在「颜色与指示剂、沸腾/相变、弱电解质与水解、分层萃取、沉淀/氧化还原数据覆盖、原电池与电解计量」六条主线上大面积失效；页面本身无运行时报错，UI 骨架与检索、挑战、音频、导出体验良好。

---

## 二、第一阶段：环境与数据库体检

### 2.1 工程体检

| 检查项 | 命令 | 结果 |
|---|---|---|
| 依赖/脚本 | `package.json` | dev / build（`tsc -b && vite build`）/ test（`vitest run`）/ validate-db（`tsx scripts/validateDatabase.ts`）齐全 |
| 类型检查 + 构建 | `npm run build` | ❌ TS2339（exit 1），输出见 `tests/qa-audit/npm_build.out.txt` |
| 单元测试 | `npm test` | ✅ 11 files / 56 tests（`tests/qa-audit/npm_test.out.txt`） |
| 数据库脚本 | `npm run validate-db` | ✅ 321 检查、0 error、18 warning（`tests/qa-audit/validate_db.out.txt`） |
| dev server | `npm run dev -- --host 127.0.0.1 --port 5173` | ✅ HTTP 200，E2E 全程使用 |

### 2.2 数据库独立审计（`tests/qa-audit/db_final.ts` → `db_final.out.txt`）

| 维度 | 实测 | 判定 |
|---|---|---|
| 分批数量 | 45 + 45 + 55 + 56 + 50 + 25 + 25 + 20 = **321** | ✅ 无重复 ID（`dupBatch = []`） |
| `merged.ts` 运行时库 | **323**（`{...ALL_SUBSTANCES, ...LEGACY_SUBSTANCES}`） | ⚠️ 比界面文案「322」多 1，搜索页标题写死 `/322` |
| legacy 覆盖 | legacy 41 键中 **39 键覆盖新库同名条目**（HCl、H2SO4、H3PO4、CH3COOH、NaOH、NaCl、CuSO4、NH4Cl、AgNO3、FeCl3、KSCN、BaCl2…），仅 H2O、NH3 为新增 | ❌ **P0-2**：运行时用的不是被校验的那份数据 |
| 字段完整性 | 323 条中 `undefined/null/NaN` 必填字段 **0** 条；NFPA 三要素齐全 | ✅ |
| 熔点 < 沸点 | 新库 321 条：0 条违规；**合并库 323 条：10 条违规**（Al(OH)3 300/300、Cu(OH)2 80/80、MnO2 535/535、CO2 −78.5/−78.5、NH4Cl 338/338、CaCO3 1339/1339、BaSO4 1580/1580、AlCl3 192.6/120、FeSO4 680/680、KMnO4 240/240） | ❌ 全部由 legacy 覆盖引入 |
| 化学式 ↔ 摩尔质量 | 303 条可解析公式者误差均 ≤0.5%（脚本 0 error）；**18 条混合物 `molarMass: 0`**（石蕊、花青素、通用指示剂、石油醚、液体石蜡、Pd/C、沸石、4A 分子筛、食用油、碘伏、碳酸饮料、维C泡腾片、牛奶、蛋清、蜂蜜、酵母悬液、淀粉酶、胃蛋白酶），且 formula 为 `NaturalMixture` 等非化学式文本，界面显示 `M=0.00 g/mol` | ❌ 数据不完整 + 触发 P0-3 |
| 解离电荷守恒 | 144 条带 `dissociation` 的物质，阴阳离子全部能在 `IONS` 解析且电荷和为 0 | ✅ |
| CAS | 62/323 无 CAS（含 KMnO4、HCl、NaOH、乙醇等常用试剂），但搜索框提示支持 CAS 检索 | ⚠️ 数据缺口 |
| 关键引用扫描 | `KSP_TABLE` 8 键全部可解析（但仅 8 条：AgCl、BaSO4、Cu(OH)2、Al(OH)3、CaCO3、Mg(OH)2、MgCO3、CaSO4；**缺 PbI2、AgBr、AgI、PbSO4、PbCl2、BaCO3、Fe(OH)3、CuCO3 等**）；`COMPLEX_FORMATIONS` 4 条（Cu-NH3、Ag-NH3、Fe-SCN、Al-OH）引用的配体/产物离子均存在；**`INDICATORS` 15 条 id 为 snake_case（`phenolphthalein`…），物质库 id 为 PascalCase（`Phenolphthalein`…），12/12 个指示剂物质全部对不上**，且花青素/姜黄素/通用指示剂无指示剂定义 | ❌ 断链（P1-7、P1-8） |
| 氧化还原半反应 | 仅 **13** 个物质带 `redoxHalfReactions`（Li、Na、K、Rb、Ca、Fe、Cu、Zn、Ag、FeSO4、CuSO4、KMnO4、H2O）；**Cl2/Cl⁻、Br2/Br⁻、I2/I⁻、HClO/ClO⁻、H2O2、MnO2 等全无** | ❌ 覆盖缺口（P1-9） |

---

## 三、第二阶段：引擎 39 组化学场景矩阵

执行：`npx vitest run --config tests/qa-audit/vitest.config.ts`（完整输出 `tests/qa-audit/matrix.out.txt`，每组均输出 `OBS::` 数值快照）。
结果：**16 PASS / 23 FAIL**。`PASS` = 该组全部断言成立且无 NaN/Infinity/未捕获异常；软断言失败均如实列出。

| # | 场景名 | 结果 | 实际观测现象 / 数值 | 异常说明 |
|---|---|---|---|---|
| 1.1 | 新建容器严格为空（0 mL、25°C、1 atm）+ 加 100 mL 水 | PASS | store 新建：moles=0、volumeL=0、25.0°C、1 atm；加水后 0.1 L、H₂O 5.5509 mol、pH 7 | 备注：`engine.createVessel()` 默认 `volumeL=1.0`，仅因 `labStore.addVessel` 显式传 0 才正确（P2-4） |
| 1.2 | Na 投空烧杯 / 液体石蜡：零反应、无 H₂、无温升 | FAIL | 化学正确：Na(s)=0.01 不变、Na⁺=0、H₂=0、ΔT≈0；但 `diffSnapshots` 报 produced+consumed = 1（空杯）/3（石蜡） | 把 pH 缓存 H⁺/OH⁻ 误记为反应物/产物，判定「发生反应」（P1-14） |
| 1.3 | 无水 CuSO₄ 白色固体 → 加水变蓝 Cu²⁺ | FAIL | CuSO₄(s) `colorSolid={r:20,g:90,b:200}`（蓝）；溶解后 Cu²⁺=0.01、pH 6.81；液体色仍 `rgba(190,225,245,0.35)` | 固相颜色被 legacy 覆盖成蓝色；溶液未混入 Cu²⁺ 蓝（ION 色未用）；另出现 4.45e-9 mol Cu(OH)₂ 被判为沉淀（P0-2/P1-2/P1-8） |
| 2.1 | Na + H₂O → NaOH + H₂↑，pH>12，放热 | PASS | Na⁺ 0.01、H₂(g) 0.005（112 mL）、pH 13.0、ΔT +4.40 K、无固体残留；电荷守恒 1e-14 | 方程式文本 `2000000H2O = 2H+ + 2000002OH- + 1000000H2↑ + 2000000Na+` 不可用（P1-14） |
| 2.2 | K + H₂O 比钠更剧烈，触发安全警告 | PASS | H₂ 0.005、pH 13.0、ΔT **+4.70 K**（> Na 4.40）、触发 `thermal_runaway` | 方程式同样不可读 |
| 2.3 | CaO + H₂O 放热生成 Ca(OH)₂ 碱性 | PASS | Ca²⁺ 0.02、OH⁻ 0.04、pH 13.6、ΔT +3.91 K | 方程式 `2H2O = 2Ca2+ + 4OH-` 缺 CaO 反应物 |
| 2.4 | Na₂O₂ + H₂O 放热、O₂↑、NaOH | PASS | Na⁺ 0.04、OH⁻ 0.04、O₂(g) 0.01、pH 13.6、ΔT +6.85 K | 方程式不含 Na₂O₂ |
| 3.1 | 沸水：100°C 沸腾状态 + 水蒸气蒸发 | FAIL | 1000 W 加热 100 mL：顺利进入「沸腾气-液共存体系」且 boilingIntensity 0.68、动画在动；继续 20 s → **247.3°C**、H₂O(g)=0、水减少量=0 | 无沸点平台、无汽化潜热、无蒸发（P1-3） |
| 3.2 | NH₄NO₃ 溶解显著吸热 | FAIL | ΔT **−6.14 K**（正确）；但 pH = **0.00**、`netChargeMol = 0.1` | NH₄⁺ 被当强酸固定电荷 → 电荷守恒被破坏（P1-6） |
| 3.3 | 热饱和 KNO₃ / 明矾降温析晶 | FAIL | KNO₃ 50°C → 20°C：晶体 0 mol；明矾无溶解度曲线，50°C 仍 0.1 mol 不溶 | 强电解质 `solid=0` 直接跳过，无过饱和析晶；明矾缺曲线（P1-4） |
| 3.4 | 干冰投入温水 → CO₂ 释放 + 降温 | FAIL | 0.1 mol 干冰入 80°C 水：固体剩 0.1、CO₂(g)=0、ΔT +5.4e-6 K | 无升华规则（P1-4） |
| 4.1 | HCl + NaOH 滴定 pH 突跃与温升 | PASS | pH 序列 1.00→…→2.00→7.00（等当点），ΔT +1.06 K | — |
| 4.2 | H₃PO₄ 逐滴加 NaOH 分级解离 | PASS | pH 1.63 →(+10 滴)4.69 →(+20)9.73 →(+30)12.57，曲线 30 点可见两段突跃 | — |
| 4.3 | 盐类水解：Na₂CO₃ 碱性 / NH₄Cl 酸性 | FAIL | 0.1 M Na₂CO₃ pH **7.00**（应≈11.6）；0.1 M NH₄Cl pH **1.00**（应≈5.1） | 弱体系表缺 CO₃²⁻/NH₄⁺ 共轭对（P1-6） |
| 4.4 | 酚酞/甲基橙/花青素 RGB 变色 + 容器显色 | FAIL | `getIndicatorColor`：酚酞 碱 (230,60,160) ✔、甲基橙 酸红/碱黄 ✔；**花青素三态全透明**；容器加酚酞后液体为 `rgba(255,255,255,0.25)` 无粉红 | 花青素缺定义；指示剂 id 体系不匹配；渲染层从未调用 `getIndicatorColor`（P1-7/P1-2） |
| 5.1 | CuSO₄ + NaOH → Cu(OH)₂↓；过量 NH₃ → [Cu(NH₃)₄]²⁺ | PASS | Cu(OH)₂(s) 0.005、pH 6.92；加 NH₃ 后沉淀 0、配合物 0.01、pH 13.0 | 液体颜色仍默认浅蓝（应深蓝）；方程式系数 2204224 级（P1-2/P1-14） |
| 5.2 | AlCl₃ + NaOH → Al(OH)₃↓；过量 NaOH 溶解 | PASS | Al(OH)₃ 0.00999；过量后 AlO₂⁻ 0.01、沉淀 0、pH 13.95 | 体系温度升至 83.4°C（碱溶解放热）；方程式异常 |
| 5.3 | Pb(NO₃)₂ + KI → 黄色 PbI₂↓（黄金雨） | FAIL | PbI₂(s)=0，Pb²⁺ 0.005 / I⁻ 0.01 原样不变，分类「均一真溶液」 | `KSP_TABLE` 无 PbI₂（P1-8） |
| 5.4 | AgNO₃ + NaCl → AgCl↓；氨水溶解 | PASS | AgCl(s) 0.004999；加 NH₃ 后 [Ag(NH₃)₂]⁺ 0.005、沉淀 0、pH 11.42 | — |
| 5.5 | FeCl₃ + KSCN → 血红色 Fe(SCN)²⁺ | FAIL | Fe(SCN)²⁺ 0.002（化学正确，ION 色 (165,20,20)）；液体颜色仍 `rgba(190,225,245,0.35)` | 离子颜色不进渲染（P1-2） |
| 6.1 | Zn + 稀 H₂SO₄ → H₂↑，锌消耗 | FAIL | H₂ 0.01、Zn 消耗完、Zn²⁺ 0.01、pH 7；但 ΔT **−9.98 K**（应升温） | pH 缓存的 H⁺/OH⁻ 被计入焓变，产生 +4.6 kJ 幻影吸热（P1-13） |
| 6.2 | Fe + CuSO₄ → 红 Cu + 浅绿 Fe²⁺ | PASS | Cu(s) 0.01、Fe²⁺ 0.01、Cu²⁺ 4.5e-9、ΔT +3.68 K | 液体颜色仍默认（应浅绿） |
| 6.3 | 酸性 KMnO₄ + FeSO₄ → 褪色 | PASS | MnO₄⁻ 0（0.002 消耗完）、Mn²⁺ 0.002、Fe³⁺ 0.01、pH 1.4 | 紫色→褪色不可见（P1-2）；Mn²⁺ 无 deltaHfAq |
| 6.4 | Cl₂/氯水 + KI 或 NaBr → I₂/Br₂ | FAIL | I⁻ 0.01、I₂ 0、Cl₂ 0.005 均不变；NaBr 体系 Br₂=0 | Cl₂/Br₂/I₂ 无半反应数据（P1-9） |
| 7.1 | 乙醇 + 乙酸（浓硫酸加热）→ 乙酸乙酯 | PASS | 酯 0.0918 mol、乙酸 0.00924、乙醇 0.00824（受酸量限制） | 温度升至 222°C（无沸腾上限）；方程式异常 |
| 7.2 | 乙醛 + 银氨溶液（加热）→ 银镜 | PASS | Ag(s) 8.9e-4 mol（受 OH⁻ 限制），乙醛 0.00455，配合物 0.00411 | 标签文案「生成白色粉末状沉淀」不准确 |
| 7.3 | 淀粉 + 碘伏 → 蓝黑；+ 维 C → 褪色 | FAIL | 液体色不变（仍默认）；加维 C 碘伏 0.001 不减少 | 无淀粉-碘显色规则、无维 C 还原规则（P1-9） |
| 7.4 | 苯酚 + FeCl₃ 显紫；鲁米诺 + H₂O₂ 碱性发光 | FAIL | 苯酚体系仅事件文案、液体色不变；鲁米诺体系 events=[]、grow=null | 颜色未应用；鲁米诺无规则（P1-2/P1-9） |
| 8.1 | 蜂蜜 + 水 + 食用油 按密度分层 | FAIL | layers=[]、分类「均一真溶液」；密度数据齐全（1.42/1.00/0.92） | 无任何代码创建 layers（P1-5） |
| 8.2 | 油 + 水 + 洗洁精乳化 | FAIL | layers 0，前后均「均一真溶液」 | 乳化/表面活性剂无实现（P1-5） |
| 8.3 | 碘水 + CCl₄ 萃取 | FAIL | I₂ 未生成/未迁移，layers=[]，CCl₄ logP 2.83 仅存数据 | 萃取分配未实现（P1-5） |
| 9.1 | CaCO₃ + HCl 产 CO₂ → 石灰水变浑浊 | FAIL | 锥形瓶：CO₂(g)=0、CaCO₃ 剩 0.049997（几乎不溶）、Ca²⁺ 2.9e-6、pH −0.30 | 碳酸盐无酸解规则；仅当外部直接注入 CO₂(g) 时 `transportSolver` 的石灰水吸收分支可用（生成 CaCO₃ 0.01） |
| 9.2 | 蒸馏冷凝：盐水/乙醇-水 → 接收瓶得馏分 | FAIL | 烧瓶 694°C、无任何蒸气 key、接收瓶 0 mL | 无汽化/冷凝/蒸馏传输（P1-12） |
| 9.3 | 过滤：Cu(OH)₂ 悬浊液 → 滤渣截留、滤液澄清 | FAIL | 接收瓶 47.2 mL，带 Cu(OH)₂(s) **0.00472 mol**（源剩 0.00528），Cu²⁺ 7.2e-8 | `transportSolver` 无 filter 分支，`liquid_drip` 按比例搬运全部 key（P1-12） |
| 9.4 | 分液漏斗两层 → 先排出下层 | FAIL | layers=0；开阀后接收瓶 CCl₄ 1.08e-4 与 H₂O 1.8e-4 一起流出 | 无分层数据（P1-5）+ 滴流按比例搬运（P1-12） |
| 9.5 | 铜锌双杯盐桥 ~1.1 V；电解 CuSO₄ 析 Cu + O₂ | FAIL | 盐桥：`transportSolverTick` 不处理 `salt_bridge`；Zn 杯 Zn²⁺ **−0.0065 mol**、Zn(s) **+0.0065 mol**（非电路驱动的异常「镀锌」），Cu 杯 Cu(s) 不变；电解：Cu 5.182e-5 mol（法拉第正确）、O₂ **6.478e-6**（应 2.591e-5，仅 1/8）、pH 2.98 | P1-11（盐桥/导线）、P1-10（阳极 O₂ 少算 4 倍） |
| 10.1 | 84 消毒液 + 洁厕灵 → Cl₂↑ + 毒气警告 | FAIL | Cl₂(g)=0、Cl₂(aq)=0、incidents=[]、pH 7 | 无 NaClO + HCl 规则，Cl₂ 缺半反应（P1-16/P1-9） |
| 10.2 | 密闭产气超压 → 破裂/警报 | PASS | 压力 19.15 atm（>5 atm）→ `overpressure_rupture`(sev4) + `thermal_runaway`(sev3)，破裂后 O₂(g)=0、isSealed=false | — |
| 10.3 | 制气后撤热 + 导管插液面下 → 倒吸 | PASS | `bumping` 事件；源 50→58 mL、下游 100→92 mL，H₂O 反向迁移 | — |

---

## 四、第三阶段：真实浏览器 E2E（10 项 + 1 项附加）

工具：Playwright（Python）驱动 Chromium headless，视口 1600×1000；每项前重新加载页面（无持久化状态），单独监听 `console.error` / `pageerror` / `dialog` / `download`。脚本 `tests/qa-audit/e2e_acceptance.py`（公共库 `e2e_lib.py`），每项结果 JSON `e2e_01.json … e2e_10.json`，截图 49 张于 `tests/qa-audit/screenshots/`。

| # | 验收项 | 结果 | 关键实测 | 备注 / 异常 |
|---|---|---|---|---|
| 1 | 器皿库创建 5 类器皿 + 默认空 + 铁架台 + 拖拽 | PASS | 初始 1 只「烧杯 #1」，25.0°C/1.00 atm，画布液体带占比 0；创建烧杯、锥形瓶、圆底烧瓶、梨形分液漏斗、洗气瓶后共 6 件；需支架器皿（圆底烧瓶、分液漏斗）自动出现铁架台 SVG **2** 个；拖拽 (554,115)→(644,165)；新器皿液体带均 <2% | WARN：空烧杯状态胶囊显示「[均一真溶液] 25.0°C \| pH 7.0」，无液体却给出分类与 pH（P2-1）。截图 `e2e01_*.png` |
| 2 | 沸水视觉：100 mL → 2000 W → 沸腾波浪/气泡/白汽 | FAIL | 4.2 s 即显示「沸腾气-液共存体系」但温度已 **111.0°C**（过冲）；相邻帧画布差异 21.3%（液面/气泡在动 ✔）；继续 14 s → **383.5°C**，成分透视仍「暂无气体生成」、水量不变 | 温度无沸点平台、无 H₂O(g)、无蒸发（P1-3）。截图 `e2e02_boiling_frameA/B.png`、`e2e02_overheat_full.png` |
| 3 | 钠入水 + 酚酞：浮游、变红、Toast、时间线方程式 | FAIL | 100 mL 水加酚酞 1e-4 mol 后液体由 `rgba(190,225,245,0.35)`（R−B=−57）变 `rgba(255,255,255,0.25)`（R−B=0，纯白，**无粉红**）；投入 0.23 g Na（固体形式）→ Toast 出现「4H2O = 4OH- + 2H2↑ + 4Na+ / 剧烈放热 +4.4°C / 产生 H2 气体并逸出」，pH 13.0、29.6°C、Na(s) 消失、H₂ 112 mL；液体仍纯白（R−B=0）；时间线存在该方程式，但**不含 2Na+2H2O=2NaOH+H2↑**，且方程漏掉反应物 Na | 颜色/指示剂（P1-2/P1-7）、方程式（P1-14）。截图 `e2e03_*.png`、`e2e03_timeline.png` |
| 4 | CuSO₄ → 少量 NaOH → 过量 NH₃：分层透视 + 悬停高亮 | FAIL | 加 CuSO₄ 0.01 / NaOH 0.005 后**右侧「成分透视」仍显示「纯水 / 暂无显著溶质 / 杯底澄清」**（未实时刷新）；切到时间线再切回后才显示 Cu²⁺ 0.075、Na⁺ 0.05、氢氧化铜 0.244 g「新生成沉淀 flocculent」；悬停「液相层」→ 画布高亮，变化像素 5939 ✔；再加 NH₃ 0.2 → 沉淀消失、[Cu(NH₃)₄]²⁺ 0.1 mol/L ✔；液体颜色仍默认浅蓝（应深蓝） | 面板不刷新（P1-1）、离子颜色（P1-2）。截图 `e2e04_cuoh2_precip.png`、`e2e04_hover_liquid_zone.png`、`e2e04_after_nh3_full.png` |
| 5 | 一键预设：①三联制气洗气；②蒸馏；流量动画；下游液量 | FAIL | ①生成 4 器皿 + 3 连接 ✔；开滴加管活塞 100% + 连续，9 s 后：漏斗液体像素 11.3%→10.2%、锥形瓶 0.7%（不变）、**洗气瓶 10.66%→10.65%、集气瓶 1.15%→1.14%（无增长）**；锥形瓶成分：H⁺ 2.0 M、Cl⁻ 2.0 M、CaCO₃ 5.004 g「过量未溶原料」、**无 CO₂(g)**；洗气瓶/集气瓶无变化；选②「蒸馏」→ 弹窗「还未实现，敬请期待下一轮更新」 | 制气不产 CO₂（P1-16/9.1）、模板 5/6 未实现（P1-12）。另：预设坐标 (40,20) 与默认「烧杯 #1」(24,24) 重叠、卡片互相遮挡导致真实鼠标无法点选（P2-3），本测试先手动删默认烧杯才跑通。截图 `e2e05_*.png` |
| 6 | 定量工具 & 分析面板：天平、滴定管、pH 曲线、焰色、气体检验 | PASS | 天平 5.000 g 硫酸铜 → 折算 0.0313 mol 实时更新；NaOH 0.01 mol 体系 pH 13.0；滴定管（酸式/碱式）投 0.4 mol 盐酸，连接滴加管→烧杯，连续滴流后 pH 13.0 → **−0.4**（过冲，非逐步突跃）；图表页渲染 3 个 recharts 图 / 3 条曲线；焰色「钠离子 · 589 nm」；气体检验给出 6 种气体阴性 + pH 试纸读数 | 备注：滴定管不可用「快速加水」按钮（chemistryCapable=false），只能经投料器加液；pH 可跌破 0（未做显示区间/过量提示）。截图 `e2e06_charts.png`、`e2e06_balance_modal.png` |
| 7 | 320+ 试剂搜索：中/式/英/分类/CAS | PASS | 卡片 323 张；「高锰酸钾」1 条且排第一；「KMnO4」1 条；「Potassium permanganate」1 条；「permanganate」1 条；CAS「7440-23-5」命中钠；「zzzz」0 条；指示剂筛选 12 项；悬浮百科卡显示 158.030 g/mol、mp/bp 240/240、NFPA 中含 OX；检索耗时 79–102 ms | WARN：标题「智能试剂库 · **323/322**」；`M=0.00 g/mol` 条目可见；KMnO₄ 缺 CAS（P2-2）。截图 `e2e07_*.png` |
| 8 | Web Audio 健康度 | PASS | 点击后 AudioContext=1 个且 state=`running`；11 个音效按钮各触发 2 轮（22 次）无异常，Oscillator 节点 27→51→64（增量收敛）；再倒 200 mL 水 + 2000 W 加热 4 s 后仍 running；音效开关「🔊 音效开启 ↔ 🔇 音效已关」 | 主流程无报错；NaN 场景另见 P0-3。截图 `e2e08_sound_test_panel.png` |
| 9 | 挑战模式（盲盒/滴定/合成）+ 报告导出 | PASS | 盲盒：开始后新增 4 个未知样品容器，混合 A+B → 「已操作 1 步」，提交 → 得分 0/100 + 真值公布；滴定：领样（未知酸 25.0 mL，NaOH 0.1 M），选酚酞，+0.05×4 +0.5 → 0.70 mL / pH 3.49，提交后出评级；合成面板可打开；记录本导出 `实验报告_*.md` **2374 字节**，含「一、操作时间线」（5 个容器 10+ 条操作）与「二、安全事故复盘」 | 备注：滴定加 0.70 mL 后 pH 已到 3.49，终点判定/误差评价逻辑可再校；「检测当前产物」按钮为 no-op（P2-6）。截图 `e2e09_*.png` |
| 10 | 裁切与响应式：锥形瓶/圆底烧瓶液位裁剪 + 中等屏不遮挡 | PASS | 锥形瓶 100/200/250 mL、圆底烧瓶 100/200/250 mL、分液漏斗 50/100 mL：**壁外液体像素全部为 0**，100% 液位被正确裁在杯口内；1366×768 / 1280×720 / 1024×768 下 header 无横向溢出、仪器栏可换行（高 147/147/283 px，clientW=scrollW）、按钮未被遮挡 | ⚠️ 附加发现：**球形器皿液体几何错误**——圆底烧瓶内腔充液率 40% 液位 0.35、80% 液位 0.50、**100% 液位反降到 0.318**（画面为一条窄柱），分液漏斗 80% 液位仅 0.557（倒梯形，不贴梨形壁）（P1-15）。另：UI 快速加水仅 50/100/200 mL 档，无法精确配出 125 mL(50%)/225 mL(90%)，故以 40%/80%/100% 实测（100% 为最严苛溢出工况）。截图 `e2e10_clip_*.png`、`e2e10_responsive_*.png` |
| 附加 | 零摩尔质量试剂投料（石蕊） | **FAIL（P0-3）** | 搜索「石蕊（M=0.00 g/mol）」→ 默认「电子天平 1.0 g」弹窗已显示「折算摩尔数：约 **Infinity** mol（**NaN** g）」→ 确认后状态胶囊「[均一真溶液] **NaN°C** \| pH 7.0」，时间线「加入 **NaNg（Infinitymol）** 石蕊」「▲ 石蕊 + **Infinity** mol（**NaN** g）」，反应流「温度 **NaN°C**」；随后 **21 次未捕获 `pageerror`**：`Failed to execute 'setTargetAtTime' on 'AudioParam': The provided float value is non-finite.` | 可由用户 2 步触发的 NaN + 持续异常；证据 `e2e_11_extra.json`、`screenshots/e2e11_zero_molar_mass_litmus.png` |

---

## 五、缺陷清单

> 分级口径：**P0 致命**（阻断发布 / 数据损坏 / NaN 或未捕获异常 / 核心教育主链断裂）；**P1 严重**（明确应发生而未发生、显示与化学事实不符、重要教学功能缺失）；**P2 体验/一致性**（误导性文案、可点击性、小数据缺口）。
> 总计：**P0 × 3，P1 × 16，P2 × 8**。

### P0 致命

| ID | 标题 | 复现步骤 | 定位（文件 : 行 / 函数） | 初步根因 |
|---|---|---|---|---|
| P0-1 | 生产构建失败（TS2339），且易燃气体告警恒为 false | 1) `npm run build` → 报错退出 1；2) 即使忽略类型，`safetyPhysicsSolverTick` 中 `substance.flammability >= 3` 运行时为 `undefined >= 3` → false | `src/engine/solvers/safetyPhysicsSolver.ts:69`，`safetyPhysicsSolverTick()` | 字段层级写错：`Substance` 无顶层 `flammability`，应为 `substance.safety.flammability`。影响：阻断 `tsc -b && vite build`；H₂/CH₄ 等易燃气体逸出永不触发 `toxic_release`（易燃）告警 |
| P0-2 | 运行时数据库被 legacy 整体覆盖：39 个关键试剂数据被旧值替换，引入 10 组 `mp ≥ bp`，无水 CuSO₄ 变蓝 | 1) `npm run validate-db`（只查 321 新库）→ 0 error；2) 在运行时读取 `SUBSTANCES_V2.CuSO4.colorSolid` → `{r:20,g:90,b:200}`；3) 矩阵 1.3 + 审计脚本 `db_final.ts` | `src/data/substances/merged.ts:19-21`（`{...ALL_SUBSTANCES, ...LEGACY_SUBSTANCES}`）；`scripts/validateDatabase.ts` 校验范围仅 `ALL_SUBSTANCES` | 合并顺序把 legacy 放在后面覆盖新库；自检脚本与运行时数据源不一致。修复方向：改用 `{...LEGACY_SUBSTANCES, ...ALL_SUBSTANCES}` 或只把 legacy 的 H₂O/NH₃ 合并；校验脚本改为校验 `SUBSTANCES_V2` 并加 `mp<bp`、`molarMass>0` 两条硬规则 |
| P0-3 | `molarMass = 0` 的 18 个混合物用默认电子天平投料 → Infinity/NaN + 21 次未捕获音频异常 | 1) 试剂库搜「石蕊」（或花青素/石油醚/食用油/蜂蜜/牛奶等）；2) 点击卡片，保持默认「电子天平称量 1.0 g」；3) 点「确认加入」→ 胶囊 NaN°C、时间线 NaNg/Infinity mol、控制台 pageerror 刷屏 | `src/components/ReagentLibrary/DosingModal.tsx:26-40`（`computeMoles()`：`massG / substance.molarMass`；`handleConfirm()` 未校验 `Number.isFinite`）；数据源 `src/data/substances/06_indicators_reagents.ts`、`08_daily_biochem.ts`（`molarMass: 0`）；异常抛出点 `src/audio/LabAudioEngine.ts:73/80/134`（`setTargetAtTime` 收到 NaN） | 数据缺 `molarMass` 且 UI 无「有效摩尔质量」守卫；一处 NaN 污染 `temperatureK` 后，音频引擎再把它写入 AudioParam 触发持续未捕获异常。修复：为 18 条混合物补平均摩尔质量（或禁止质量模式改用摩尔/体积模式）+ `computeMoles` 返回 NaN/Infinity 时禁用确认 + 音频层入口做 `Number.isFinite` 兜底 |

### P1 严重

| ID | 标题 | 复现步骤 / 证据 | 定位（文件 : 行 / 函数） | 初步根因 | 翻转场景 |
|---|---|---|---|---|---|
| P1-1 | 右侧「成分透视」与「图表」不实时刷新（右侧不显示产物变化） | 新烧杯 100 mL 水 → 加 CuSO₄ 0.01 mol → 加 NaOH 0.005 mol；右侧仍「纯水 / 暂无显著溶质 / 杯底澄清」，切走标签再切回才显示 Cu(OH)₂ 0.244 g。E2E-4 | `src/components/Analysis/VesselInspector.tsx:12`、`ChartsTab.tsx:8`（`useLabStore((s) => s.vessels[vesselId])`）；`src/store/labStore.ts:395-425`（`tick` 原地 mutate `vessel` 后 `vessels: {...s.vessels, [id]: vessel}`，引用不变） | Zustand 以 `Object.is` 比较 selector 返回值；vessel 对象引用永远不变 → 组件不重渲染。修复：selector 改取 `s.version` 后再取 vessel，或以 `vessels[vesselId].moles` 等新引用/`useShallow`，或在 tick 中克隆 vessel | E2E-4（+图表实时性） |
| P1-2 | 溶液颜色不反映离子与指示剂：Cu²⁺/Fe²⁺/Fe³⁺/Fe(SCN)²⁺/MnO₄⁻/[Cu(NH₃)₄]²⁺ 全部不可见；加酚酞反而把水变白 | 矩阵 1.3/5.1/5.5/6.2/6.3/7.3/7.4；E2E-3（酚酞后 R−B 由 −57→0）、E2E-4（氨络合后仍默认浅蓝） | `src/engine/reactionTracker.ts:12` `mixLiquidColor()`；`src/render/visualStateAdapter.ts:190` `mixLiquidColor()`（只查 `SUBSTANCES_V2[key].colorAq`，不查 `IONS[key].colorAq`）；`acidBaseSolver.ts:130 getIndicatorColor()` 全仓无调用；酚酞自身 `colorAq` 为白色 (255,255,255,0.25) | 颜色合成数据源不完整且指示剂脱节：应先按 pH 调用 `getIndicatorColor` 得到指示剂色，再与离子色（`IONS[key].colorAq`，已有 72 条含色数据）按浓度/可见度加权；酚酞等固体指示剂不应以自身 colorAq 覆盖溶液色 | 1.3、4.4、5.1、5.5、6.2、6.3、7.3、7.4、E2E-3、E2E-4 |
| P1-3 | 无沸腾平台 / 汽化潜热 / 蒸发：水可加热到 383.5°C 且水量不变、无 H₂O(g) | 矩阵 3.1（247°C）；E2E-2（4.2 s→111°C，18 s→383.5°C，H₂O(g)=0） | `src/engine/solvers/thermoKineticsSolver.ts:65` `applyThermalChange()`（无沸点上限，仅 `ΔT = Q/C`）；`src/engine/SimulationEngine.ts:105-180` `tick()` 无蒸发/冷凝步骤 | 热力学只做显热，未实现相变：`T` 达 `bp` 后应把热量转为潜热并按 `Q/ΔHvap` 减少液相生成 `H2O(g)`；同时 `totalHeatCapacityJPerK` 以 `volumeL*1000` 当水质量 | 3.1、E2E-2 |
| P1-4 | 无过饱和析晶、无干冰升华、明矾无溶解度曲线 | 矩阵 3.3（KNO₃ 降温晶体 0；明矾 50°C 不溶）、3.4（干冰 0.1 mol 不变、CO₂(g)=0） | `src/engine/solvers/phaseSolver.ts:30 phaseSolverTick()`（强电解质 `solid === 0` 直接 `continue`）；`KAl(SO4)2_12H2O` 缺 `solubilityCurve`；`DryIce` 无升华规则 | 溶解平衡只做「有固相→溶解」，不做「过饱和→析出」；无气-固相变求解器 | 3.3、3.4 |
| P1-5 | 液相分层 / 萃取 / 乳化 / 分液全未实现 | 矩阵 8.1/8.2/8.3/9.4 全部 `layers=[]`、分类「均一真溶液」；油+水+洗洁精无乳化 | `src/engine/solvers/phaseSolver.ts:105 partitionImmiscibleLiquids()`（仅在 `vessel.layers` 已存在时运行）；`src/engine/utils/vesselHelpers.ts:59` 初始 `layers: []`；全仓无任何代码 push `layers` | 分层数据结构已定义但入口函数从未被喂数据（死代码）；需在 `phaseSolverTick` 内基于 `density`/`logP`/互溶性建立并维护两层及以上液相，`transportSolver` 再按层出液 | 8.1、8.2、8.3、9.4 |
| P1-6 | 酸碱模型缺 NH₄⁺/CO₃²⁻/HCO₃⁻ 等弱酸弱碱共轭体系与盐类水解 | 矩阵 4.3（Na₂CO₃ pH 7.00；NH₄Cl pH 1.00）、3.2（NH₄NO₃ pH 0.00，净电荷 0.1） | `src/engine/solvers/acidBaseSolver.ts:24 buildWeakSystems()`、`:42 resolveConjugateChain()`（仅 NH3、H3PO4、CH3COOH、C6H5OH；HF/HClO/H2CO3/H2SO3/H2S/H3BO3/H3SiO3 链为空；NH4⁺/CO3²⁻ 不在 weakSystems）；`solveExactPH()` 把其余离子按 `ion.charge` 计入 `fixedCharge` | 弱体系从「中性分子物质」生成，未从离子库反推共轭酸碱（如 NH4⁺ pKa 9.25、CO3²⁻ pKb 3.67、HCO3⁻ 两性），导致强电解质阳/阴离子被当惰性强电解质处理 | 3.2、4.3 |
| P1-7 | 指示剂 id 体系不匹配 + 花青素/姜黄素缺失，`getIndicatorColor` 未接入 | 矩阵 4.4；`INDICATORS[].id` 15 条全 snake_case，物质库 12 个 indicator id 全 PascalCase（0/12 命中）；`getIndicatorColor("Anthocyanin", 2)` 返回 alpha 0 | `src/data/equilibriumTables.ts` `INDICATORS`；`src/data/substances/06_indicators_reagents.ts`；`acidBaseSolver.ts:130 getIndicatorColor()` | 两套数据独立维护、无外键校验；缺少花青素（pH 变色：红→紫→蓝→绿）与姜黄素定义 | 4.4（+ P1-2 的显色） |
| P1-8 | 溶度积表仅 8 条，缺 PbI₂ 等常见难溶盐；纯 CuSO₄ 误报 Cu(OH)₂ 沉淀 | 矩阵 5.3（PbI₂=0）；1.3（CuSO₄ 水溶液出现 4.4e-9 mol Cu(OH)₂，E2E 面板会标「新生成沉淀」） | `src/data/equilibriumTables.ts` `KSP_TABLE`（8 条）；`src/engine/solvers/precipitationSolver.ts:23 precipitationSolverTick()`（`ionProduct` 用总 `[OH⁻]`） | 数据覆盖不足（缺 PbI2、AgBr、AgI、PbSO4、PbCl2、BaCO3、Fe(OH)3、Fe(OH)2、CuCO3、CaSO3、BaCrO4 等 20+ 中学/大学常考沉淀）；同时未做「Q≪Ksp 且浓度低于 1e-6 不触发」阈值，金属离子水解沉淀被误判 | 5.3（+1.3 洁净度） |
| P1-9 | 氧化还原半反应数据仅覆盖 13 种物质：Cl₂/Br₂/I₂、次氯酸盐、H₂O₂、MnO₂ 等缺失 | 矩阵 6.4（Cl₂+KI/NaBr 零反应）、7.3（维 C 不还原碘）、7.4（鲁米诺无反应） | `src/engine/solvers/redoxElectroSolver.ts:37 collectActiveHalfReactions()` 依赖 `substance.redoxHalfReactions`；数据缺口在 `src/data/*` | 半反应作为「物质字段」挂载，仅 13 个物质有；应用物种/离子库集中维护 E° 表 | 6.4、7.3、7.4（+10.1） |
| P1-10 | 电解阳极 O₂ 少算 4 倍、H⁺ 与 O₂ 计量不一致 | 矩阵 9.5b：2 V×10 s 电解 CuSO₄ → Cu 5.182e-5 mol（正确），O₂ 6.478e-6（应 2.591e-5），pH 2.98 | `src/engine/solvers/redoxElectroSolver.ts:115-124`（`nAnode = molesByFaradaysLaw(I,t,4)` 已是 O₂ 摩尔数，随后又 `addMoles("O2(g)", nAnode/4)`、事件 `nAnode/4`） | 重复除以化学计量数 4；且 `addMoles("H+", nAnode)` 让 H⁺ 比实际 O₂ 多 4 倍 | 9.5 |
| P1-11 | 原电池 / 盐桥 / 导线未接入：无外电路电极反应、Zn²⁺ 反常「镀锌」 | 矩阵 9.5a：`transportSolverTick` 无 `salt_bridge` 分支；Zn 杯 Zn²⁺ −0.0065、Zn(s) +0.0065；Cu 杯无变化；模板⑥为 stub | `src/engine/solvers/transportSolver.ts:89 transportSolverTick()`（仅 `gas_tube`、`liquid_drip`）；`computeGalvanicVoltage()` 未接入 UI/求解器 | 装置拓扑已有 `ConnectionKind = salt_bridge | electrode_wire`，但传质层与电化学求解器都不消费它；单杯内自发氧化还原配对逻辑也把 Zn²⁺/Zn 与 H₂O/H₂ 错误配对 | 9.5 |
| P1-12 | 过滤、蒸馏、冷凝三项分离操作未实现；6 套预设仅 1 套可用 | 矩阵 9.2（烧瓶 694°C 无馏分）、9.3（滤液带 0.00472 mol Cu(OH)₂ 固体）；E2E-5（选「蒸馏」弹窗「还未实现」） | `src/engine/solvers/transportSolver.ts:148-165`（`liquid_drip` 按比例搬运全部 key，无相选择性，无 `filter_funnel` 分支）；`src/engine/presets.ts:47-51`（5 套 `implemented:false`） | 传质只按「体积分数」搬运，不区分液相/固相/挥发性；预设装置未实现 | 9.2、9.3、E2E-5 |
| P1-13 | pH 缓存（H⁺/OH⁻）被当作真实物质计入焓变：Zn + 稀 H₂SO₄ 放热反应反而降温 −9.98 K | 矩阵 6.1；逐 tick 复算：tick1 前后 H⁺/OH⁻ 由 0.02 mol 缓存变为 1e-8，`computeDeltaH` 得 **+4.6 kJ**（仅因 OH⁻ 的 ΔHf=−230 被“删掉”），T 25→15.02°C | `src/engine/solvers/acidBaseSolver.ts:142-158`（每 tick 用 `setMoles("H+"/"OH-", …)` 写回缓存）；`src/engine/SimulationEngine.ts:130-137`（`snapshotAfterHydration` 取在酸碱性缓存重算之前）；`thermoKineticsSolver.ts:30 computeDeltaH()`（未跳过 H⁺/OH⁻） | 与 `totalMassG()` 明确排除 H⁺/OH⁻ 的约定不一致：焓变核算没有排除这两个缓存键；且酸碱中和并未生成对应的 H₂O（`H2O` 摩尔不变），物质不守恒被质量函数掩盖 | 6.1（+ 5.2 等温度合理性） |
| P1-14 | 反应方程式/Toast/时间线文本不可用于教学：巨大未配平系数、漏反应物固体、把 H⁺/OH⁻ 缓存当反应物 | 矩阵 2.1 方程式 `2000000H2O = 2H+ + 2000002OH- + 1000000H2↑ + 2000000Na+`；E2E-3 `4H2O = 4OH- + 2H2↑ + 4Na+`（缺 Na，与 2Na+2H2O=2NaOH+H2↑ 不符）；矩阵 1.2 空杯投 Na 也被记 1–3 项变化；E2E-3 酚酞步骤「✨液体由白色变无色」 | `src/engine/reactionTracker.ts:12 mixLiquidColor`、`:133 normalizeCoeffs`、`:154 buildEquationSide`、`:164 buildEquations`、`:192 diffSnapshots`、`:69 lookupMeta` | 用「前后摩尔差」直接拼方程：差值为浮点尾数（如 1e-15 vs 1e-8）导致系数失真；`(s)` 固相被 `lookupMeta` 剥离后未作为反应物输出；H⁺/OH⁻ 缓存参与 diff；缺少基于物种/半反应的配平器。建议改为由求解器事件产出结构化计量（stoich）再格式化 | E2E-3（+1.2 噪声） |
| P1-15 | 球形器皿（圆底烧瓶/分液漏斗）液体几何错误：液柱呈窄柱/倒梯形，不贴合球壁，100% 液位反而不如 80% 满 | E2E-10 附加量测：圆底烧瓶内腔充液率 40%→0.348、80%→0.500、**100%→0.318**；分液漏斗 80%→0.557；截图 `e2e10_clip_round_bottom_flask_250ml.png`、`e2e10_clip_round_bottom_flask_200ml.png`、`e2e10_clip_separatory_funnel_100ml.png` | `src/render/VesselCanvasLayer.tsx:150-190`（单相液相带用 `wTop = wallXAt(cursorY-bandH)`、`wBot = wallXAt(cursorY)` 画一个梯形，只在顶/底取宽度，不逐行取 `wallXAt(y)`） | 对单调外扩的烧杯/锥形瓶恰好可用，对非单调宽度的球形容器（sin 鼓肚）整块梯形失真；应改为逐行 `wallXAt(y)` 填充或 `ctx.clip(interiorPath)` 下整段矩形填充 | E2E-10（视觉正确性；裁剪本身通过） |
| P1-16 | 无机产气规则缺失：CaCO₃ + HCl 不产 CO₂（9.1 / E2E-5），84 消毒液 + 洁厕灵不产 Cl₂ 也无警告（10.1） | 矩阵 9.1：CaCO₃ 0.05 mol + HCl 0.1 mol → CO₂(g)=0、CaCO₃ 剩 0.049997、pH −0.30（E2E-5 预设①同样无 CO₂，下游洗气瓶不变化）；矩阵 10.1：Cl₂(g)=0、incidents=[]、pH 7 | `src/engine/solvers/redoxElectroSolver.ts`（无 ClO⁻/Cl⁻ 酸性歧化半反应、无碳酸盐质子化产 CO₂ 半反应）；数据层无 `CO3^2-`/`ClO-`/`HClO` 相关半反应；`safetyPhysicsSolverTick` 依赖 Cl₂(g) 存在才告警 | 碳酸根被作为固定电荷强离子（P1-6），既无「CO₃²⁻ + 2H⁺ → CO₂↑ + H₂O」的酸解规则，也无 ClO⁻ 酸化产氯规则；这是中学化学最高频的两条气体制备/安全场景 | 9.1、10.1、E2E-5 |

### P2 体验 / 一致性

| ID | 问题 | 现象 / 证据 | 定位 | 建议 |
|---|---|---|---|---|
| P2-1 | 空容器状态胶囊误导：「[均一真溶液] 25.0°C \| pH 7.0」；CaCO₃ 悬浊液被分类为「过饱和析晶体系」 | E2E-1；矩阵 9.1 | `src/components/Desktop/VesselView.tsx`（`lastPH = history[last].pH`，空杯 tick 也会写 pH 7）；`reactionTracker.ts:281 classifyVesselSystem()` | 无液相（volumeL≈0）时显示「空容器」且隐藏 pH；分类优先判定「酸-固反应体系/悬浊液」 |
| P2-2 | 计数不一致：试剂库标题写死「323/322」、页头「322 种真实物质」；实际 323 | E2E-7、`ReagentLibraryPanel.tsx:23`、`App.tsx:47` | 文案为硬编码 | 统一读取 `Object.keys(SUBSTANCES_V2).length`，并同步修正 |
| P2-3 | 一键预设布局与默认烧杯/器皿互相重叠，真实鼠标点不到被遮挡的器皿标题 | E2E-5 首跑失败：Playwright 报「分液漏斗(稀盐酸) intercepts pointer events」「1.00 atm intercepts pointer events」；预设坐标 (40,20) vs 默认烧杯 (24,24)；漏斗卡片高约 300 px 压住 (40,300) 的锥形瓶 | `src/engine/presets.ts:15-23` | 应用预设时先清空/排除默认容器，或按实际卡片尺寸做自动排布与避让 |
| P2-4 | `engine.createVessel()` 默认装 1.0 L 水（与「新建容器为空」产品约定相反，全靠 store 显式传 0 兜底） | 矩阵 1.1 `engineCreateVesselDefaultVolumeL: 1` | `src/engine/SimulationEngine.ts` / `vesselHelpers.ts` 的 `createVessel(id, tempC, volumeL = 1.0)` | 默认值改 0，或把参数改为必填，避免后续调用点再踩坑 |
| P2-5 | 「加热」滑杆同时把体系标成搅拌中（`isStirring = heaterW !== 0`），制冷档也画搅拌子 | `visualStateAdapter.ts`（`isStirring` 判定） | 磁力搅拌与加热是同一台仪器，语义上可接受，但产品文案应说明或拆分 | 可选优化 |
| P2-6 | 合成工厂「检测当前产物」按钮为 no-op（结果本来就随渲染实时计算） | `SynthesisPanel.tsx:56`（`onClick={() => setActiveGoal(activeGoal)}`） | 冗余按钮误导用户以为要点击才刷新 | 删除按钮或改为「刷新/锁定成绩」 |
| P2-7 | 时间线里物理步骤也显示「方程式：（无净化学变化…）」，且「操作：加入 0.03g（0.0001mol）酚酞」被标成异常现象「✨液体由白色变无色」 | E2E-3 时间线第 2 步 | `reactionTracker.ts diffSnapshots` 现象标签生成逻辑 | 无反应的步骤隐藏方程式行；仅在有显色变化时输出「变无色」类描述 |
| P2-8 | 数据缺口：62 条无 CAS（含 KMnO₄）；`validateDatabase.ts` 不校验合并库/legacy，也不把「混合物 M=0」当错误 | `db_final.out.txt`；`npm run validate-db` 显示 ✅ | `scripts/validateDatabase.ts` | 扩大校验范围并把 M=0 列为 error（至少禁止其进入质量模式） |

---

## 六、修复建议顺序（按根因合并收益排序）

| 顺序 | 修复项（缺陷 ID） | 关键动作 | 一次性可翻盘 |
|---|---|---|---|
| 1 | **P0-1 编译** | `safetyPhysicsSolver.ts:69` 改 `substance.safety.flammability` | `npm run build` 绿灯；易燃气体告警恢复 |
| 2 | **P0-2 合并库 + 自检脚本** | `merged.ts` 调整覆盖顺序（legacy 仅补 H₂O/NH₃ 或缺键）；`validateDatabase.ts` 改查 `SUBSTANCES_V2` 并新增 `mp<bp`、`molarMass>0` 硬错误 | 矩阵 1.3 固相颜色；清除 10 条 mp≥bp 与全部隐性旧数据 |
| 3 | **P0-3 零摩尔质量** | 18 条混合物补有效摩尔质量；`DosingModal.computeMoles` NaN/Infinity 守卫并禁用确认；音频入口 `Number.isFinite` 兜底 | NaN/Infinity 清除、21 条未捕获异常消失 |
| 4 | **P1-1 Store 响应式** | `VesselInspector`/`ChartsTab` 订阅 `s.version`（或 tick 时克隆 vessel / 使用 `vessels[id]` 新引用） | E2E-4 核心项（右侧面板实时显示产物） |
| 5 | **P1-2 + P1-7 + P1-8 + P1-4（溶解-沉淀-显色数据链）** | ① `mixLiquidColor` 合并 `IONS[key].colorAq` 与指示剂色；② `getIndicatorColor` 接入渲染；③ INDICATORS id 统一为物质 id 并补花青素/姜黄素；④ `KSP_TABLE` 扩至 25+ 条并加「痕量不沉淀」阈值；⑤ 溶解度曲线补明矾/干冰升华规则 | 预计翻盘：1.3、3.3、3.4、4.4、5.1、5.3、5.5、6.2、6.3、7.3、7.4、E2E-3、E2E-4（**约 12–13 个用例**，视觉教学收益最大） |
| 6 | **P1-13 热化学一致性** | `computeDeltaH` 跳过 `H+`/`OH-` 缓存；中和/复分解若涉及 H⁺+OH⁻ 同步补 `H2O`；`totalHeatCapacityJPerK` 以 `H2O` 摩尔数计质量 | 6.1 温度方向；全体系温度可信度 |
| 7 | **P1-3 + P1-4 相变** | `applyThermalChange` 增加沸点平台与潜热项（`T` 达 `bp` 后产 `(g)` 并扣液相）；干冰升华；过饱和析晶 | 3.1、E2E-2、3.3、3.4 |
| 8 | **P1-6 弱电解质体系** | 从 `IONS` 反推共轭酸碱（NH4⁺、CO3²⁻、HCO3⁻、SO3²⁻、HSO3⁻、S²⁻、ClO⁻、F⁻、CH3COO⁻…），`buildWeakSystems` 纳入并让 `fixedCharge` 排除动态离子 | 3.2、4.3（并修复 NH4NO3 电荷不守恒） |
| 9 | **P1-5 + P1-12 传质/分离层** | `phaseSolver` 创建并维护 `layers`（密度/logP/乳化）；`transportSolver` 增加分层出液、`filter_funnel` 截留固相、蒸馏-冷凝传输；预设 ②–⑥ 实现或从菜单移除 | 8.1、8.2、8.3、9.2、9.3、9.4、E2E-5（**7 项**） |
| 10 | **P1-10 + P1-11 电化学** | 修 O₂=Cu/2 的 4 倍错误；`transportSolver`/求解器处理 `salt_bridge`/`electrode_wire`，仅在闭合回路时驱动两杯电极反应并输出电压 | 9.5 |
| 11 | **P1-9 + P1-16 氧化还原数据** | 补 Cl₂/Br₂/I₂、ClO⁻/HClO、H₂O₂、MnO₂ 等半反应 E°；新增 NaClO + HCl → Cl₂ 规则；`SafetyPhysicsSolver` 对 Cl₂/ClO₂ 触发毒气告警 | 6.4、7.3、7.4、10.1、E2E-5 的 CO₂ 链路需同时补「碳酸盐+酸」规则（建议与第 8 项同批） |
| 12 | **P1-14 方程式生成器** | 求解器事件输出结构化计量（反应物/产物/系数/相态），`diffSnapshots` 只用于「变化量展示」；`buildEquations` 改由事件生成并最小整系数化 | E2E-3、时间线/Toast 教学可信度（全站可见） |
| 13 | **P1-15 球形器皿绘制** | `VesselCanvasLayer` 单相液相改为在 `interiorPath` 裁剪下逐行填充（或整段矩形 + clip） | E2E-10 视觉正确性 |
| 14 | **P2 一批** | 空容器胶囊、计数 323/322、预设排布避让、`createVessel` 默认 0、合成按钮、校验脚本范围、CAS 与 M=0 数据补全 | 文案与体验一致性 |

**根因杠杆最大的三处**：① `merged.ts` 覆盖顺序（P0-2，一处影响 39 个试剂与 10 条物理规则）；② 颜色管线 `mixLiquidColor`（P1-2/P1-7，一处修复 10+ 场景的「看不见化学」）；③ 传质层 `transportSolver`（P1-5/P1-11/P1-12，一处补齐 8 个多器皿场景）。建议先做完 1–5 项后回归一次 39 组矩阵，再攻 6–12 项。

---

## 附录：证据与复现

| 类别 | 文件 |
|---|---|
| 构建/单测/数据库原始输出 | `tests/qa-audit/npm_build.out.txt`、`npm_test.out.txt`、`validate_db.out.txt`、`db_final.out.txt` |
| 数据库审计脚本 | `tests/qa-audit/db_final.ts`、`dbAudit.ts`、`dbAudit2.ts`、`inspect.ts`、`listIds.ts` |
| 引擎矩阵 | `tests/qa-audit/fullChemistryMatrix.test.ts`、`vitest.config.ts`、运行输出 `matrix.out.txt`（含全部 `OBS::` 数值） |
| 浏览器 E2E | `tests/qa-audit/e2e_acceptance.py`、`e2e_lib.py`、结果 `e2e_01.json … e2e_10.json`、附加 `e2e_11_extra.json`、导出样例 `export_report.md` |
| 截图（49 张） | `tests/qa-audit/screenshots/`（`e2e01_*`…`e2e10_*`、`e2e11_zero_molar_mass_litmus.png`） |

复现命令：

```bash
cd /workspace
npm run build                      # 复现 P0-1：TS2339 exit 1
npm test                           # 56/56 PASS
npm run validate-db                # 321 条 0 error 18 warning（未覆盖合并库）
npx tsx tests/qa-audit/db_final.ts # 独立数据库审计
npx vitest run --config tests/qa-audit/vitest.config.ts   # 39 组矩阵：16 PASS / 23 FAIL
# 终端 A（保持运行）：
npm run dev -- --host 127.0.0.1 --port 5173
# 终端 B：
cd tests/qa-audit && python3 e2e_acceptance.py            # 10 项 E2E：6 PASS / 4 FAIL
```

> 说明：`tests/qa-audit/` 下的脚本为一次性验收产物，不属于交付源码；`src/` 未做任何修改。

---

## 附：第二轮 Bug 修复与回归复测结果（2026-12-20）

已按本报告问题清单逐项修复并全量回归，结果如下：

| 验证项 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 通过（0 error） |
| `npm run build` | 通过（707 modules，2.29s） |
| `npm run validate-db` | 通过：323 种物质，0 error，18 warning（混合物分子式无法反算摩尔质量，按设计跳过） |
| 单元测试 `npx vitest run` | **56 / 56 通过**（11 个测试文件） |
| 化学验收矩阵 `fullChemistryMatrix.test.ts` | **39 / 39 通过** |
| 浏览器 E2E `e2e_acceptance.py` | **10 / 10 通过** |

主要修复摘要：
- 求解器链顺序与焓结算：溶解度驱动溶解/结晶不再即时反馈温度，避免 KNO3 等析晶—溶解振荡；加热功率不再被 `applyThermalChange` 重复叠加；非电解质投料不再把自身标准生成焓误当溶解热造成"加乙酸即沸腾"。
- 热力学沸腾：只有宏观量（≥0.01 mol）的独立液相才参与沸点平台/汽化，避免 0.005 mol 乙醛被 20.2°C 低沸点整份蒸走；水/乙醇/乙酸等汽化按汽化潜热逐级处理。
- 传质求解器：气体制气→洗气吸收（Ca(OH)₂/NaOH/Cl₂ 规则）→集气瓶；可凝蒸气冷凝接收；分液漏斗分层出液；过滤截留固相；盐桥原电池离子/金属电对反应。
- 反应追踪：忽略 H⁺/OH⁻ 展示缓存，排除单侧投料误报，合并活泼金属阳离子为氢氧化物，方程式最简整系数并规范反应物/产物顺序（Na 在前、H₂ 在后，固体反应物不加↓）。
- 数据与校验：补齐 Cl₂/Br₂/I₂、H₂O₂ 等半反应及 Ksp/指示剂表；修正 CuSO₄/Ca(OH)₂/明矾结晶水等数据；`validateDatabase` 增加 `molarMass>0` 硬校验并识别明矾解离中的结晶水 H₂O。
- 渲染与交互：`mixLiquidColor` 统一合并离子色、指示剂 pH 色、特征显色；store 状态克隆保证成分透视/图表实时刷新；成分透视显示气相 `H2O(g)`；6 套预设全部可用且修正饱和石灰水浓度；试剂命名统一（硫酸铜）。

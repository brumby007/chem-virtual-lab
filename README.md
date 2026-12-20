# 计算化学虚拟实验室 - 核心引擎

本阶段交付：通用求解引擎（第一性原理驱动，非硬编码穷举）。

## 目录结构

```
src/
  types/chemistry.ts        物质/离子/容器类型定义
  data/substances_legacy.ts 早期示例集（约40种，部分条目携带求解器硬编码依赖的
                             氧化还原半反应/催化标签等字段，合并时优先于新版）
  data/substances/           8 批次模块化数据库（320 种，覆盖单质/酸碱氧化物/
                             主族盐/过渡金属盐/有机物/指示剂试剂/溶剂催化剂矿物/
                             日用生化试剂），index.ts 汇总，merged.ts 与旧版合并
                             导出 SUBSTANCES_V2（SimulationEngine 默认使用此集合，
                             合并后共 322 种唯一物质）
  engine/utils/            数值方法与物理常数（二分法/牛顿法/能斯特方程等）
  engine/solvers/           八大求解器
  engine/SimulationEngine.ts 主调度循环（Tick）
  tests/                    Vitest 场景测试（>=15个经典场景）
```

## 运行测试

```bash
npm install
npm test
```

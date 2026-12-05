---
name: motion-studio
description: >-
  Dual-track motion graphics and autonomous per-beat choreography skill built from all 51 Jimeng Motion Studio effects and aligned with afeng-video v2.4.2+ deterministic rendering. Style-agnostic across 6 modern visual DNAs (auto-inferred by content or freely mixed). Use when designing MG motion styles, choosing beat-by-beat animations from scripts or storyboards, writing deterministic window.__renderAt(t) HTML/JS scenes, applying Riso/glass/notebook/HUD visual textures, or drafting parameterized Jimeng Motion Studio prompts.
---

# Motion Studio（双轨动效与自主编排 Skill）

基于 [即梦AI 动效工作室](https://jimeng.jianying.com/ai-tool/motion-studio) 全量 **51 套动效** 提炼的**风格解耦**双轨导演系统：
- **动效与画风彻底解耦**：原语只管**时间曲线、物理受力与节奏编排**，**不绑定新丑风或任何单一画风**；默认根据视频内容自动推导最适配的视觉母基（`--dna auto`），也支持逐拍自由换风（`--allow-mixed-dna`）。
- **轨道 1｜Code-Native / Hybrid（38 套 → 12 大确定性原型 `A01`–`A12`）**：零积分、100% 可控、原生接入 `window.__renderAt(t)`。
- **轨道 2｜AI-Gen 即梦直出（13 套重 3D / 物理流体 / 写意光影）**：提供参数化提示词模板与积分预算策略，禁止强行手搓廉价假 3D。

---

## 一、自主选型与全片编排四步法（AI 根据内容自动定风格 + 选动效）

1. **自动推导或自由选择「视觉母基 Visual DNA / `STYLE.md`」**：默认传 `--dna auto`，由脚本按题材与素材从 7 套现代风格（`paper-desk-editorial` **暖纸拼贴手账·品牌点睛** / `swiss-editorial-modern` / `warm-minimal-story` / `clean-tech-glass` / `editorial-riso-zine` / `pixel-arcade-explainer` / `cyber-terminal-hud`）中自动选出最贴合的统一母基；若使用你自己的主打风格，直接传 **`--dna paper-desk-editorial`**（100% 全幅暖奶油 `48px` 网格工作台、无大人物遮挡仅留左下极简声波胶囊、`16:9` 兼容 `4:3`、支持按产品一键切主题主色），也可按 [styles/\_template/STYLE.md](styles/_template/STYLE.md) 编写或复用模块化风格（如 [sketchnote-handdrawn](styles/sketchnote-handdrawn/STYLE.md)）。若需逐拍跨风格混切，追加 `--allow-mixed-dna`。
   > **导演评审优先级**（吸收 `lemo-opuscar` + `video-shotcraft`）：成片审片严格按 **声音 → 节奏 → 运镜 → 画面** 排序；开拍前先定 `1` 个语法标杆（只学构图与节奏，绝不抄袭他人元素），每片安排 `1` 个风格原生绝招（Native Move），关键结论落定必须保留 **`>= 1.0s` 呼吸静止窗**。
2. **逐拍标注 4 维属性**：`intent`（`hook|concept|demo|contrast|data|quote|story|showcase|cta`）、`assets`（`text_only|ui_screen|character|multi_img|logo|photo`）、`durationSec`、通道（`code_only|hybrid|jimeng_only`）。
3. **运行自动选型器生成排期**：
   ```powershell
   node scripts/recommend-motion.mjs --intent data --assets text_only --duration 6 --channel code_only --dna auto
   node scripts/recommend-motion.mjs --storyboard <beats.json> --dna auto --channel hybrid --max-ai-gen 2 --json
   ```
   自动强制三条编排纪律：**相邻两拍不重样**、**连续 2 拍 `high` 能量后第 3 拍切 `low/mid` 停稳阅读**、**`code_only` 严格隔离 `ai-gen`**。
4. **零翻译直出执行件**：`code-native`/`hybrid` 拍直接调用 [motion-archetypes.js](assets/motion-archetypes.js) 与 [visual-textures.css](assets/visual-textures.css)；`ai-gen` 拍直接吐出填好槽位的即梦提示词。

---

## 二、双轨分流硬决策表与 STOP 红线

| 画面需求 | 选定轨道 | 允许原型 / 编号 | STOP 禁止项 |
| --- | --- | --- | --- |
| 排版、翻牌、荧光笔、液态玻璃 UI、Riso 套印、撕纸拼贴、KPI 图表、像素 HUD、ASCII 终端、3D 翻面 | **Code-Native / Hybrid** | `A01`–`A12`（对应即梦 38 套） | 禁止使用 CSS `@keyframes` / `transition:`、墙钟计时器或非确定性随机函数；禁止使用 `linear` 线性缓动；禁止把动效强行锁死在单一画风 |
| 精密 3D 机械拆解、立体翻页纸书、等轴微缩玩具、物理毛线簇绒、水拓画、棱镜折射、古诗山水光影 | **AI-Gen（即梦直出）** | `#05 #07 #10 #14 #19 #23 #26 #27 #33 #38 #45 #47 #51` | 禁止强迫 HTML/Canvas 手搓精密 3D 或物理流体导致廉价涂鸦；每片 `hybrid` 模式 `ai-gen` 上限 `≤ 2` 拍 |

---

## 三、按叙事意图快速选型路由表

| 叙事意图 (`intent`) | 首选代码原型（Code-Native） | 备用 / 重材质选项（Hybrid / AI-Gen） | 配套三层音效 |
| --- | --- | --- | --- |
| `hook`（前 3 秒钩子） | `A01` 机械翻牌、`A03` 文字挤压、`A04` 包豪斯节拍 | `#46` Y2K 波普、`#26` 簇绒、`#33` 复古未来 | `slam_warn` / `whoosh_cam` |
| `concept`（概念拆解） | `A02` 纸上关键词、`A09` 图解科普、`A06` 一笔描绘 | `A10` 像素讲解、`#05` 3D 原理动画 | `type_tick` / `pop_card` |
| `demo`（产品与工具演示） | `A05` 液态玻璃 / 卡片聚散、光标轨迹 | `A06` 符号演化、`A10` RPG 物品栏 | `click_ui` / `pop_card` |
| `contrast`（对比与反驳） | `A07` Riso 套印错位、`A12` 黑胶翻面对比 | `A03` 挤压撞击、`A09` 双柱展开 | `slam_warn` / `whoosh_cam` |
| `data`（数据与结论爆卡） | `A09` KPI 弹簧滚入、`A11` 科幻 HUD 锁定 | `#35` 极简信息图表 | `pop_card` / `ding_ok`（全片限 1–2 次） |
| `story` / `showcase` | `A08` 撕纸拼贴、`A12` 横向画廊 / 影像球 | `#07` 立体纸书、`#14` 三维产品 | `whoosh_cam` / `pop_card` |

---

## 四、与 `afeng-video` 协同契约（纯工程确定性对接，不绑定画风）

- **确定性接口**：所有场景 HTML 在 `window.__renderAt(t, rms, lipState)` 内纯数学驱动 `MotionStudio.*` 原语。
- **M1–M6 刚性约束**：`MotionStudio.ease.settle`（UI 容器无过冲稳停）vs `MotionStudio.spring`（角色与 KPI 数字弹性）；`staggerWindows` 步长锁死 `0.10s–0.20s`；`fastExit` 耗时严格为入场的 `0.5×`；节拍严格遵守 `HIT (0.45–0.60s) → Hold (0.85–1.65s)`。
- **三层音效提前量**：`__getSfxCues(dur)` 触发时刻比视觉落点**提前 `0.01s–0.02s`**（`recommend-motion.mjs` 已默认按 `-0.015s` 生成）。
- **AI-Gen 回填**：即梦生成的 MP4 按 `afeng-video` 的 `timeline.json` 对应段 `renderPath` 登记，统一过 `subtitle-burn.mjs` 与 `qc-gate.mjs`。

---

## 五、分层资料与可复用资产

- **51 套全量索引与槽位模板**：[catalog-all-51.md](references/catalog-all-51.md)（机器可读源：[catalog-51.json](assets/catalog-51.json)）
- **12 张电影感高频镜头配方卡**：[shot-recipes.md](references/shot-recipes.md)（`S01`–`S12` 运动语法、参数表与防坑清单）
- **模块化风格库（11 段式 `STYLE.md`）**：[paper-desk-editorial](styles/paper-desk-editorial/STYLE.md)（主打暖纸拼贴手账）｜[sketchnote-handdrawn](styles/sketchnote-handdrawn/STYLE.md)｜[STYLE.md 模板](styles/_template/STYLE.md)
- **12 大代码原型规格与 `__renderAt` 示例**：[archetypes-12.md](references/archetypes-12.md)
- **6+1 质感配方与即梦出片/预算指南**：[textures-and-prompts.md](references/textures-and-prompts.md)
- **确定性 JS 原语库 & 材质 CSS**：[motion-archetypes.js](assets/motion-archetypes.js)｜[visual-textures.css](assets/visual-textures.css)
- **可渲染 HTML 样板**：[paper-desk-editorial-demo.html](examples/paper-desk-editorial-demo.html)（暖纸拼贴手账 4 拍样板）｜[showcase-preview.html](examples/showcase-preview.html)（多风格原型预览）
- **自主选型 CLI & 校验单测**：[recommend-motion.mjs](scripts/recommend-motion.mjs)｜[motion-archetypes.test.mjs](scripts/motion-archetypes.test.mjs)

# 12 大确定性代码 MG 演出原型手册（`A01`–`A12`）

> 所有原型均为**风格无关的纯运动与布局规范**（`1920×1080` 等效像素 + 秒数口径），可随所选视觉母基（现代瑞士、液态玻璃、Riso 印刷、温暖极简、像素或终端 HUD）自由换肤。引入 [motion-archetypes.js](../assets/motion-archetypes.js) 与 [visual-textures.css](../assets/visual-textures.css) 后直接接入 `window.__renderAt(t)`。

---

## A01｜机械翻牌告示（`splitFlap`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#28 机械翻牌` |
| **适用意图 / 能量** | `hook`、`quote`、`contrast`、`cta`（`high`） |
| **推荐节拍（M6）** | `HIT 0.55s`（翻 3–4 格后锁定）→ `Hold 1.25s` → `Exit 0.25s` |
| **1080p 视觉规范** | 单卡 `≥140px × 190px`，字号 `96–132px` 粗体，`perspective: 1100px`，清晰中缝铰链 |
| **音效与提前量** | 翻牌起动 `click_ui`（`-0.015s`），定格落锁 `slam_warn`（`-0.015s`） |
| **STOP 红线** | 翻牌超过 `0.8s` 导致看不清字；连续翻牌不留 `≥0.85s` 阅读停顿 |

```js
const f = MotionStudio.splitFlap(t, 0.1, 0.55, { fromText: 'OLD PPT', toText: 'MOTION', steps: 4 });
topEl.textContent = f.isFlipping ? f.nextText : f.text;
flapTopEl.style.transform = `rotateX(${f.topAngle}deg)`;
flapBottomEl.style.transform = `rotateX(${f.bottomAngle}deg)`;
```

---

## A02｜纸上关键词与字卡聚散（`typewriterReveal` / `highlighterSweep` / `scatterGather`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#18 纸上关键词` |
| **适用意图 / 能量** | `concept`、`quote`、`hook`、`cta`（`mid`） |
| **推荐节拍（M6）** | 打字 `0.45s` → 荧光笔涂抹 `0.35s` → 抽卡聚散 `0.50s` → `Hold 1.30s` |
| **1080p 视觉规范** | `.ms-notebook-bg` 横线纸底，正文 `≥46px`，提取词卡 `.ms-word-chip` 字号 `52–68px` |
| **音效与提前量** | 打字段配 2–3 次轻量 `type_tick`，词卡抽出配 `pop_card`（`-0.015s`） |
| **STOP 红线** | 行宽塞满全屏无留白；荧光笔条未用 `transform-origin: left` 导致双端乱缩 |

```js
const tw = MotionStudio.typewriterReveal(t, 0.1, 0.45, '好动效先抓重点');
const hl = MotionStudio.highlighterSweep(t, 0.55, 0.35);
const cards = MotionStudio.scatterGather(t, [{ label: '节奏' }, { label: '材质' }, { label: '因果' }], { scatterAt: 0.9, gatherAt: 1.5 });
```

---

## A03｜弹性与挤压动态排版（`elasticType` / `squeezeCollide` / `trailGhosts`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#31 弹性字体`、`#43 文字挤压`、`#49 渐变拖影动态字体` |
| **适用意图 / 能量** | `hook`、`quote`、`contrast`、`cta`（`high`） |
| **推荐节拍（M6）** | 预备压缩 `0.22s` → 撞击弹性回正 `0.45–0.55s` → `Hold 1.15s` |
| **1080p 视觉规范** | 核心词字号 `96–148px` 超粗体；拖影残影 `count=4..6`、透明度递减至 `0` |
| **音效与提前量** | 撞击瞬间 `slam_warn`（`-0.02s`）；拖影穿梭 `whoosh_cam`（`-0.07s`） |
| **STOP 红线** | 把外层信息卡片边框也跟着大字做弹簧乱抖（违背 M5，只让核心字/道具挤压，外框稳停） |

```js
const sq = MotionStudio.squeezeCollide(t, 0.45, 0.55);
titleEl.style.transform = `scale(${sq.textScaleX}, ${sq.textScaleY})`;
leftBlock.style.transform = `translateX(${-sq.bumperOffset}px)`;
rightBlock.style.transform = `translateX(${sq.bumperOffset}px)`;
```

---

## A04｜包豪斯与折页动态海报（`foldTransition` / `beatPulse`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#01 几何动效`、`#22 动态排版`、`#39 缓动切换`、`#42 包豪斯节拍` |
| **适用意图 / 能量** | `hook`、`concept`、`showcase`、`cta`（`high`） |
| **推荐节拍（M6）** | `HIT 0.50s`（折页翻面 + 几何脉冲）→ `Hold 1.20s` |
| **1080p 视觉规范** | 鲜明几何色块配大字 `80–120px`，留白占比 `≥35%` |
| **音效与提前量** | 折页切镜 `whoosh_cam`（`-0.02s`），色块卡点 `pop_card` |
| **STOP 红线** | 纯几何自转超过 `2s` 无信息推进；使用 `linear` 匀速旋转（违背 M1） |

```js
const fold = MotionStudio.foldTransition(t, 0.2, 0.5, { dir: 'horizontal' });
const pulse = MotionStudio.beatPulse(t, [0.2, 0.9]);
cardEl.style.transform = `rotate${fold.axis}(${fold.angleDeg}deg) scale(${pulse.scale})`;
```

---

## A05｜液态玻璃与卡片聚散产品秀（`cursorPath` / `cardDeck` / `scrollViewport`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#04 液态玻璃产品演示片`、`#08 卡片动效产品秀`、`#11 极简网页`、`#13 杂志网站`、`#20 创作工具演示`、`#32 科技激光玻璃` |
| **适用意图 / 能量** | `demo`、`showcase`、`concept`、`cta`（`mid`） |
| **推荐节拍（M6）** | 光标路径 `0.45s` → 点击波纹 + 卡片错峰展开 `0.55s` → `Hold 1.35s` |
| **1080p 视觉规范** | `.ms-liquid-glass` 毛玻璃窗口（`backdrop-filter: blur(22px)`），面板宽 `≥1100px`，扇形卡片 `spread ≥ 420px` 防互遮 |
| **音效与提前量** | 点击点 `click_ui`（`-0.015s`），扇形展开 `pop_card` |
| **STOP 红线** | 1920px 全屏网页只挪动 16px 小光标；卡片展开无错峰齐刷刷弹出（违背 M3） |

```js
const cur = MotionStudio.cursorPath(t, [{ t: 0, x: 420, y: 680 }, { t: 0.45, x: 960, y: 420, click: true }]);
const deck = MotionStudio.cardDeck(t, 3, { start: 0.55, dur: 0.50, mode: 'fan', stagger: 0.13 });
```

---

## A06｜符号演化与一笔描绘（`strokeDraw` / `stageMorph`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#03 Logo 多场景展示`、`#30 一笔描绘`、`#48 符号演化宣传片` |
| **适用意图 / 能量** | `hook`、`concept`、`showcase`、`story`（`mid`） |
| **推荐节拍（M6）** | 描边 `0.60s` → 分阶段（线稿→网格→矢量→实色）演化 `0.25s/阶` → `Hold 1.25s` |
| **1080p 视觉规范** | SVG `stroke-width: 4–12px`，中心构图占幅宽 `45%–65%` |
| **音效与提前量** | 线条起笔 `whoosh_cam`，完整落版 `ding_ok`（全片限 1–2 次） |
| **STOP 红线** | 路径长达 `3–4s` 慢吞吞匀速画完不切换阶段 |

```js
const draw = MotionStudio.strokeDraw(t, 0.1, 0.6, 840);
pathEl.style.strokeDasharray = draw.dasharray;
pathEl.style.strokeDashoffset = draw.dashoffset;
```

---

## A07｜Riso 复古套印与孔版印刷（`risoOffset`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#25 复古套印卡片`、`#37 五色孔版印刷` |
| **适用意图 / 能量** | `concept`、`contrast`、`quote`、`showcase`（`mid`） |
| **推荐节拍（M6）** | `HIT 0.50s`（三色墨层错位收敛至 `3–5px` 印刷微偏）→ `Hold 1.35s` |
| **1080p 视觉规范** | `.ms-riso-paper` + `.ms-riso-ink-c/m/y`（`mix-blend-mode: multiply`），标题 `72–116px` |
| **音效与提前量** | 叠印落定 `pop_card` / `slam_warn`（`-0.015s`） |
| **STOP 红线** | 浅底黑字套粗重黑描边造成糊字；墨层落定后反复回弹抖动（必须无过冲稳停） |

```js
const riso = MotionStudio.risoOffset(t, 0.1, 0.5, { maxShift: 22, restShift: 4 });
inkC.style.transform = `translate(${riso.c.x}px, ${riso.c.y}px)`;
inkM.style.transform = `translate(${riso.m.x}px, ${riso.m.y}px)`;
inkY.style.transform = `translate(${riso.y.x}px, ${riso.y.y}px)`;
```

---

## A08｜撕纸杂志与 Y2K 波普拼贴（`collageStack` / `filmGrainSeed`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#15 超现实剪贴画`、`#17 复古胶片拼贴`、`#24 复古杂志拼贴产品宣传片`、`#44 照片日记`、`#46 Y2K 动漫波普拼贴`、`#50 萌宠贴纸日记` |
| **适用意图 / 能量** | `story`、`showcase`、`hook`、`quote`（`mid`） |
| **推荐节拍（M6）** | 错峰贴卡 `0.14s` 间隔逐张落纸 → `Hold 1.25s` |
| **1080p 视觉规范** | `.ms-torn-card` + `.ms-film-leak`，离散 `12fps` 颗粒抖动，贴纸文字 `≥36px` |
| **音效与提前量** | 每张拼贴拍下配 `pop_card` / `click_ui` |
| **STOP 红线** | 贴纸叠遮住关键文字或截图核心区；每帧用非确定性随机函数造成不可复现噪点 |

```js
const stack = MotionStudio.collageStack(t, 4, { start: 0.1, step: 0.14, dur: 0.45, seed: 9 });
const grain = MotionStudio.filmGrainSeed(t, 12);
```

---

## A09｜图解科普与极简信息动效（`kpiRoll` / `pipelineFlow` / `barReveal`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#09 极简品牌叙事`、`#12 图解科普`、`#35 极简信息动效` |
| **适用意图 / 能量** | `data`、`concept`、`contrast`、`demo`（`low`） |
| **推荐节拍（M6）** | 节点/柱条依次展开 `0.45–0.55s` → `Hold 1.40s` |
| **1080p 视觉规范** | 流程节点字号 `≥36px`，核心 KPI 数字本体 `96–140px` 允许 `spring` 弹性突现，外框 `.ms-editorial-card` / `.ms-clean-card` 稳停 |
| **音效与提前量** | 节点点亮 `pop_card`，终极结论数字 `ding_ok`（全片限量） |
| **STOP 红线** | 单帧塞入 `≥8` 个小字框且 `<45%` 面积达 `≥24px` 连续 `>3s` |

```js
const kpi = MotionStudio.kpiRoll(t, 0.2, 0.55, { from: 0, to: 51, springScale: true });
const bars = MotionStudio.barReveal(t, [86.4, 32.5, 24.8], { start: 0.2, step: 0.12, dur: 0.5 });
```

---

## A10｜2.5D 像素讲解与物品栏 HUD（`mosaicWipe` / `rpgMeter`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#02 像素冒险`、`#06 像素动画讲解` |
| **适用意图 / 能量** | `concept`、`demo`、`story`、`data`（`mid`） |
| **推荐节拍（M6）** | 马赛克转场 `0.45s` → 进度格充能 `0.50s` → `Hold 1.30s` |
| **1080p 视觉规范** | `.ms-pixel-panel` + `.ms-pixel-meter`，字号 `≥36px` |
| **音效与提前量** | 光标选物 / 格子填充 `click_ui`、`pop_card` |
| **STOP 红线** | 像素面板混入大圆角柔光渐变导致风格割裂 |

```js
const wipe = MotionStudio.mosaicWipe(t, 0.0, 0.45, { cols: 16, rows: 9 });
const hp = MotionStudio.rpgMeter(t, 0.45, 0.55, { targetPct: 85, segments: 10 });
```

---

## A11｜ASCII 字符终端与科幻 HUD（`asciiScramble` / `hudSweep`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#34 科幻 HUD`、`#36 ASCII 字符艺术动画`、`#40 霓虹空间字效` |
| **适用意图 / 能量** | `concept`、`data`、`hook`、`story`（`high`） |
| **推荐节拍（M6）** | 解扰锁定 `0.55s` → `Hold 1.25s` |
| **1080p 视觉规范** | `.ms-terminal-crt` / `.ms-hud-frame`，主信息字号 `≥44px`，高对比 `#22FF88` / `#38BDF8` |
| **音效与提前量** | 字符解码 `type_tick`，目标锁定 `whoosh_cam` |
| **STOP 红线** | 满屏 12px 小终端字让手机端观众彻底看不清 |

```js
const scr = MotionStudio.asciiScramble(t, 0.1, 0.55, 'SYSTEM READY', { seed: 42 });
const hud = MotionStudio.hudSweep(t, { cycleSec: 3.0, lockAt: 0.65 });
```

---

## A12｜3D 翻面轮播与视差图廊（`flipShowcase` / `galleryTrack` / `spherePoints`）

| 维度 | 规范值 |
| --- | --- |
| **映射即梦预设** | `#16 3D 影像球品牌秀`、`#21 黑胶唱片`、`#29 横向灵感图册`、`#41 气泡轮播` |
| **适用意图 / 能量** | `showcase`、`contrast`、`story`（`mid`） |
| **推荐节拍（M6）** | 单项翻面 `0.45s` → `Hold 1.40s` 停稳展示，再移镜下一项 |
| **1080p 视觉规范** | 展示卡宽度 `≥520px`（截图特写需 `≥920px`），背面文案字号 `≥42px` |
| **音效与提前量** | 翻面 / 横移镜头 `whoosh_cam`（`-0.02s`），落定 `pop_card` |
| **STOP 红线** | 连续匀速横滑不设停靠点（违反 M1/M6） |

```js
const flip = MotionStudio.flipShowcase(t, 3, { start: 0.1, holdDur: 1.4, flipDur: 0.45 });
const pts = MotionStudio.spherePoints(12, t, { radius: 260, rotSpeed: 0.5 });
```

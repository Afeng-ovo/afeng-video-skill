# 6 大材质滤镜配方与即梦 AI-Gen 出片指南

---

## 第一部分｜6 套可叠加的 CSS/SVG 视觉材质配方

全部封装于 [visual-textures.css](../assets/visual-textures.css)，**零外部图片/字体请求、零 CSS `@keyframes` 与 `transition`**。动效与画风完全解耦，可按片级锁定的 6 套现代 `Visual DNA`（或 `--allow-mixed-dna` 模式）自由选用。

| 材质编号 | 样式类组合 | 视觉机制 | 适用原型 | 适配视觉母基与混搭建议 |
| --- | --- | --- | --- | --- |
| **T1｜Riso 印刷纸纹** | `.ms-riso-paper` + `.ms-riso-halftone` + `.ms-riso-ink-c/m/y` | 内联 SVG 分形噪点纸底 + `multiply` 混合模式三色错位叠印 | `A07`, `A08` | 适配 `editorial-riso-zine`、`swiss-editorial-modern`；可直接配 `.ms-editorial-card` 与角标裁切线 |
| **T2｜横线笔记本 + 荧光笔** | `.ms-notebook-bg` + `.ms-highlighter` + `.ms-word-chip` | 细腻条纹纸 + 左锚点 `scaleX` 半透明明黄笔刷 + 圆角软影词卡 | `A02` | 适配 `warm-minimal-story`、`swiss-editorial-modern`；词卡自带柔和投影，勿套重黑描边 |
| **T3｜撕纸锯齿 + 胶片漏光** | `.ms-torn-card` + `.ms-film-leak` | 多边形 `clip-path` 撕纸边 + 柔和景深阴影 + `12fps` 离散颗粒（`filmGrainSeed`） | `A08` | 适配 `editorial-riso-zine`、`warm-minimal-story`；适合故事回忆与品牌拼贴短片 |
| **T4｜浅色 / 暗色液态玻璃** | `.ms-liquid-glass` / `.ms-liquid-glass-dark` + `.ms-glass-orb` | `backdrop-filter: blur(22px)` + 高光内描边 + 柔光背景球 | `A05`, `A06` | 适配 `clean-tech-glass`；卡片扇形展开时保证 `spread ≥ 420px` 防遮字 |
| **T5｜复古像素面板** | `.ms-pixel-panel` + `.ms-pixel-meter` | 硬边像素框 + 分格充能条 + 像素化渲染 | `A10` | 适配 `pixel-arcade-explainer`；适合机制拆解、科普和游戏化对比 |
| **T6｜CRT 终端 & 科幻 HUD** | `.ms-terminal-crt` + `.ms-hud-frame` | 扫描线纹理 + 等宽字体 + 青绿/霓虹蓝细线瞄准框 | `A11` | 适配 `cyber-terminal-hud`；深色高对比背景下保证主文字 `≥44px` |
| **T7｜暖纸拼贴手账·品牌点睛（主打）** | `.ms-pde-stage` + `.ms-pde-collage-card` + `.ms-pde-hero-pill` + `.ms-pde-split-badge` + `.ms-pde-sticker-tag` + `.ms-pde-voice-pill` + `.ms-pde-subtitle` + `.ms-pde-sub-hl` | 100% 全幅暖奶油 `48px` 方格纸工作台（无大头像，仅左下极简声波胶囊）+ 圆角 `22px` 粗墨边偏置阴影拼贴白卡 + 杏/粉/青多色斜贴胶囊 + 手绘圈选与黄便签 + 居中深炭色圆角高亮字幕条 | `A02`, `A05`, `A06`, `A08`, `A09` | **主打专属风格 `paper-desk-editorial`**：详见 [STYLE.md](../styles/paper-desk-editorial/STYLE.md) 与 [shot-recipes.md](shot-recipes.md)；底桌恒定 `#FBF6EE`，仅切 `--pde-accent` 即可切换全片品牌主色 |

---

## 第二部分｜即梦 AI-Gen 轨道（13 套重资产预设）出片与回填规范

### 1. 何时必须走 AI-Gen 轨道（`track: "ai-gen"`）

当分镜需要以下画面时，禁止用 HTML/Canvas 硬凑，直接从 [catalog-all-51.md](catalog-all-51.md) 取用对应预设并在即梦出片：
- **精密 3D 结构与产品运镜**：`#05 3D 原理演示动画`、`#14 三维产品展示`、`#23 等轴微缩场景动画`
- **物理材质与手工工艺**：`#07 立体故事纸书`、`#19 拼豆艺术`、`#26 簇绒文字拼贴`、`#47 立体马赛克`、`#51 纹理拓印`
- **写意粒子、光学折射与时代氛围**：`#10 发光粒子`、`#27 光谱 Logo 展示`、`#33 80年代复古未来主义`、`#38 古诗动画`、`#45 迷幻万花筒`

### 2. 提示词四段式黄金结构

1. **视觉风格与载体**：明确指定预设核心材质（如「3D 等轴微缩搭建」「立体纸书翻页」「水面水拓纹理」）。
2. **分镜动作链（按时间顺序）**：用「开场… → 紧接着… → 最后镜头拉高/推进到…」控制 AI 运镜不要乱飘。
3. **关键视觉词与配色锁定**：把 `「主标题」「副标题」「配色」` 用引号包住，避免 AI 写错字或自由发挥偏色。
4. **声音与落版指令**：写清「画面停顿留出读字时间」「结尾完整展示品牌名/标语」（如接入本地口播配音，可备注静音出画面或纯环境音）。

### 3. 标准档 vs 专业档积分决策表

| 场景类型 | 推荐模型档位 | 参考积分区间 | 决策理由 |
| --- | --- | --- | --- |
| **快切 B-roll（5–10s）、背景氛围片头** | `即梦动效模型 · 标准` | `~32–88` 积分 | 性价比最高，试错 2–3 次不心疼 |
| **全片黄金前 3 秒钩子、复杂文字/Logo 落版、产品特写** | `即梦动效模型 · 专业` | `~174–348` 积分 | 文字准确率、物理连续性与光影细节明显更稳 |
| **已有风格很好的外部参考视频** | 使用即梦 `上传风格` | 按实际 token 计费 | 提取参考片节奏与转场，直接复用到新提示词 |

### 4. 回填至 `afeng-video` 本地工程清单（Check before Concat）

- [ ] **画幅与分辨率对齐**：即梦生成选择 `16:9`（横屏成片 `1920×1080`）或 `9:16`（竖屏 `1080×1920`），若边缘有黑边需 `ffmpeg` 裁剪缩放至精确目标尺寸。
- [ ] **音轨处理**：若本地已有 `-16 LUFS` 口播配音 WAV，将即梦成片剥离自带人声或混音降底噪后，登记为 `timeline.json` 对应段的 `renderPath`。
- [ ] **统一字幕与门禁**：随全片统一跑 `subtitle-burn.mjs` 与 `qc-gate.mjs`，保证字体、字幕安全区（`y: 980–1080px`）与片内其他代码 MG 拍完全一致。

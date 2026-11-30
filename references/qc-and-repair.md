# Gate 3｜客观门禁、6 帧接触表与增量返修

## 1. 分段与成片客观质检（`qc-gate.mjs`）

每渲染完一段 `pXX.mp4` 或总装成片 `final.mp4`，必须先过客观门禁：

```text
node scripts/qc-gate.mjs --video <p01.mp4> --out <项目/04_渲染与质检/p01_qc> [--reading 0.8-2.2] [--cut 12.4]
```

脚本会同时产出两样证据：
1. **`stillness-report.json`**：沿用 `stillness.mjs` 标定算法，一次检查**逐帧静止占比（≤50%、单次 ≤2s）**、**构图 2 秒以上未变占比（≤20%、单次 ≤4s）**、**非切点一帧换场**。任一项不达标即返回退出码 `2` 并阻止 Gate 3 批准。
2. **`contact-sheet.png`**：自动抽取 `0.1s`、`18%`、`38%`、`58%`、`78%`、`结尾` 6 个关键时刻拼成 `3×2` 接触表。Agent **必须用 `read_file` 实际查看接触表**，核对阿风眼型、无白框、大字遮挡与构图变化，绝不只看 JSON 就报通过。

## 2. 质检未通过时怎么修（治本不治标）

- **报“构图超过 2 秒没变”**：禁止靠加背景粒子闪烁或微弱抖动过关（`32×18` 降采样会自动过滤掉小动作）；回到该拍看点，增加主体位移、缩放推近、卡片拆解或切换取景尺度。若仿真 UI 镜头放大停靠角落时触发，检查是否因 `applyCamera` 边角钳位导致中后段 `0.3–0.65` 无视差推进，改成扫掠全屏后推近且让最后段延展到 `t=1.0`。
- **报“一帧换场”**：若是同章连续内容，改为镜头推拉或物体连续形变过渡；确属章节大切换则在 `--cut` 登记秒数。
- **接触表或抽帧拼图发现死鱼眼走样 / 白框 / 人物与角落气泡遮挡**：修复素材抠图（含封闭内孔）或缩放边缘卡片宽度后重跑该拍，并用 `asset-fetch.mjs --check-cutout` 与 `--stills` 复验。

## 2.5 故事感 A+C 双版封面对比与抖音优先打包交付

- 当成片交付需配套 **1600×1200 横版封面**与 **1080×1440 竖版封面** 时，遵循 [阿风档案 §1](afeng-profile.md) **「故事感双轨封面 A+C 对比机制」**：严禁纯白底干堆字块、严禁偏离总命题，**必须产出 A（AI 故事底图 + HTML 占满宽度黄白描边大字）与 C（AI 一步直出带字故事海报）两版竖版对比**交用户选定后，再配套生成并 `ffmpeg` 精确裁切/缩放到 `1600×1200` 与 `1080×1440`（`read_file` 实查汉字零错笔画与死鱼眼零走样；纯模板兜底见 [横版模板](../assets/templates/cover-horizontal.template.html) / [竖版模板](../assets/templates/cover-vertical.template.html)）。
- 按 [抖音发布文案模板](../assets/templates/douyin-publish.template.md) 产出 `5` 条高点击短标题、`2` 版带 `#话题` 文案与首评置顶引导（严禁敏感词），随后运行 `package-delivery.mjs` 统一封装 **带字幕 MP4 + `.srt` + 横/竖双封面 + 抖音文案 `.md` + `delivery-manifest.json`**：
  ```text
  node scripts/package-delivery.mjs --bundle-dir <交付包> --video <带字幕.mp4> --srt <final.srt> --cover-h <1600x1200.png> --cover-v <1080x1440.png> --copy <抖音发布标题与文案.md>
  ```

## 3. 总装拼接、动态字幕与单拍极速返修

- **混剪总装**：所有分段过 QC 后，统一用 `render-cdp.mjs --concat` 拼接为 `1920×1080 · 30fps · yuv420p · 48kHz stereo` 成片（自动兼容 MG 段、Flow 生成视频与真实录屏）：
  ```text
  node scripts/render-cdp.mjs --concat p01.mp4,p02.mp4,p03.mp4 --out <项目/04_渲染与质检/final.mp4>
  ```
- **动态口播字幕压制与 `.srt` 导出**：总装过 QC 后跑 `subtitle-burn.mjs`（默认 `fontSize=58`、自适应 `90px` 黑黄底条、`Intl.Segmenter` 中文语义分词 + `——` 断点防碎句），以定稿 `timeline.json` 正文强制对齐 `words` 词级时间戳（并自动对照 `02_可修改口播初稿.md` 输出 `staleScriptWarning`，防台词改稿后烧入旧字幕），**自动从每期文稿与 `timeline.keywords` 提取中英文关键词亮黄高亮**，同时导出 `.srt` 并保留无字幕原备份；
- **新增静态与一致性门禁清单**：`scene-lint.mjs` 会额外检出 `BEAT_HOLD_TOO_LONG`（`>8.5s/拍` 无变化）与 `HAMMER_HOLD_TOO_LONG`（全屏纯字重锤 `>5s` 无子拍切换）；`timeline.mjs lint` 与 `status` 会检出 `HARDCODED_DURATION_MISMATCH`（文稿与配音后总时长偏差 `>20%/35%` 阻断）。
  ```text
  node scripts/subtitle-burn.mjs --project <项目> --render-dir <分段目录> --video <final.mp4> --out <final_带字幕.mp4> --srt-out <final.srt>
  ```
- **单拍微调极速链路（剩下的绝不重渲）**：仅调整某 1 拍（如 `P01` 位置避让字幕）而口播未改时，**禁止重渲其余干净分段**：
  1. 修改 `p01.html` 并过 `scene-lint.mjs --file p01.html`；
  2. 仅执行 `render-cdp.mjs`（只渲 `p01.mp4`）→ `qc-gate.mjs`（只查 `p01.mp4`）；
  3. `--concat` 直接复用现成 `p02..pNN.mp4` 总装 → 重跑 `subtitle-burn.mjs` → `read_file` 抽帧确认修改拍与字幕无遮挡。

## 4. 交付与诚实报告

提交 `final.mp4` 给用户审看时，如实附带：
- 成片路径、总时长、分辨率与 `qc-gate.mjs` 客观指标摘要；
- **必须明示**：“Agent 已通过客观静止检测与 6 帧接触表核验，**未以 1× 正常速度连续播放观看整片**；最终节奏手感、配音自然度与音画卡点请由你 1× 实片确认。”
- 用户确认满意后，执行 `node scripts/timeline.mjs approve --project <项目> --gate 3 --evidence "<用户确认摘要>"`。

---
name: afeng-video
description: 一只阿风新一代精简实战视频工作流（单人+AI Agent 专用）。打通“参考视频拆解起稿 → IndexTTS 2.0 分段配音与 RMS 口型对齐 → 确定性 Edge CDP 渲染（Neobrutalism + 阿风死鱼眼 MG / Google Flow 混剪）→ 客观静止门禁与 6 帧接触表”，以 timeline.json 哈希追踪实现分段增量重渲与 3-Gate 极简把关。
---

# Afeng Video（「一只阿风」精简实战工作流）

本 Skill 围绕「一只阿风」单人高频创作重构：**去官僚、保铁律；锁品牌、放创意；分段增量、确定渲染**。所有规范默认直接沿用 [阿风档案](references/afeng-profile.md)，不再走通用开场问卷。

> 真实能力边界：每次开工前先跑 `node scripts/preflight.mjs` 实探本机工具与 **C/D 盘剩余空间**（C 盘低于 `15 GB` 必须设 `AFENG_TMP_DIR` / `TEMP` 至大空间盘并输出至 D 盘版本化目录；IndexTTS 离线启动时设 `HF_HUB_OFFLINE=1` / `TRANSFORMERS_OFFLINE=1` / `HF_HUB_CACHE` 且勿设 `HF_HOME`）；**绝不伪造 1× 审看或审听证据**，**绝不绕过客观 QC 与 `BROKEN_IMAGE_ASSET` 门禁**，**大改视觉风格前先渲 1 帧样图给用户确认，勿直接跨多拍批量重改**，**绝不改变阿风平直“死鱼眼”或套白色矩形框**；**严禁为追求轻盈把 0px 尖角波普磨成大圆角扁平 UI**；**严禁纯文本盲生阿风形象导致“少年变青年/死鱼眼消失”（凡生图或生视频必传官方立绘作参考锚点）**；**避免中后段常驻呆板站桩 NPC**（全幅高密度 MG、`applyCornerPeek` 角落探头、正脸 `p21` 趴框、全屏大字重锤、双分身互怼或情境短视频等均为可选工具箱，开篇与叙事形式按每期选题自由发挥，不锁死单一模板）。

---

## 三道门控工作流（3-Gate Pipeline）

| 阶段 | 用户与 Agent 动作 | 必读参考 | 核心产物 / 放行条件 |
| --- | --- | --- | --- |
| **Gate 0/1**<br>起稿与口播定稿 | **路径 A**：发来参考视频/链接 + 新主题 → 跑 `teardown-prep.mjs` 双轨拆解并依模态（实操教程型 / 观点拆解型）+ 缺项轻量对齐生成可修改口播初稿<br>**路径 B**：直接给出口播文案 → 按 [阿风档案 §0.5](references/afeng-profile.md) 校核口语风格、前 3 秒钩子、`4–5 字/s` 语速预算（口播稿仅留真实贴图画面锚点）<br>（支持导出 `<项目短名>_口播稿.md` 至桌面修稿，收稿须防双写脑裂并过 `timeline.mjs lint` 洁净门禁） | [拆解与口播起稿](references/teardown-and-rewrite.md) | 交付 `01_原片拆解表.md` + `02_可修改口播初稿.md`；`timeline.mjs lint` 无阻断错误且用户确认定稿后运行 `timeline.mjs init` 记录 **Gate 1** |
| **Director Gate**<br>导演分镜与首段样片 | 1. 产出 `02_导演分镜表.md`（沿用「逐拍大字焦点流」Neobrutalism：正文 `≥42px`、关键词 `72–132px`、`P01` 开场全屏大标题、真实截图 `≥920px` + 锁纵横比实测 `%` 框选，严禁密字 PPT 展板）<br>2. 含剧场段时导出 `<项目短名>_剧场对白版.md` 至桌面（**剧场角色必须第一人称直接互怼**，可大胆玩梗挑衅并标注停顿气口）<br>3. 审定后先做 **关键静帧预览拼图**（或 1 段核心剧场样片）交用户验手感再全量渲染 | [导演分镜与剧场门](references/teardown-and-rewrite.md#35-导演分镜门剧场对白版与先样片机制director-gate) | 用户确认分镜/剧场对白版后跑 `timeline.mjs approve --gate director`，再通过关键帧样图/首段样片确认 |
| **Gate 2**<br>配音对齐与全段确认 | 1. `tts-voice.mjs` 支持 **火山引擎豆包语音合成 2.0（`--engine volc --role afeng|sunglasses|glasses`，读 `$env:VOLC_TTS_API_KEY`，`ICL_` 音色遇 mismatch 自动切 `seed-icl-2.0`）** 与本机 IndexTTS 2.0；**教学主讲锁死原声 `1.0` 原速、禁止混切高权重情绪向量**；`-16 LUFS` 归一 + RMS / 3 态音节口型 `lipState`<br>2. 复用 [assets/stage-shell/](assets/stage-shell/stage-shell.css)（含 `POSE_RIG`、`sway`/`press`/`drop` 物理件、无限画布 `evalWorldCamera`/`applyWorldCamera`、去站桩 `applyCornerPeek` 与 `applyActorMotion({visible})`）与 [pose-rig.json](assets/afeng_library/pose-rig.json)<br>3. 过 `scene-lint.mjs`（含视觉心跳 `BEAT_HOLD_TOO_LONG` / `HAMMER_HOLD_TOO_LONG`、`HARDCODED_DURATION_MISMATCH` 校核）与洋红 `#FF00FF` 3 嘴型 + `--stills --subtitle-guide` 抽帧核查 | [视觉动效与渲染](references/motion-and-render.md) | 用户听过试音、看过带字幕安全区的抽帧拼图后记录 **Gate 2** |
| **Gate 3**<br>增量渲染、字幕与打包 | `render-cdp.mjs`（单拍返修绝不重渲其余干净段）→ `qc-gate.mjs` → `--concat` → `subtitle-burn.mjs`（`Intl.Segmenter` 中文分词、不断词/不断引号/`——` 断点、`58px` 19 字宽字幕 + `.srt`）→ 故事感双封面（**A 混成 vs C 直出** 对比）→ `package-delivery.mjs` 打包 | [质检与局部返修](references/qc-and-repair.md) | `qc-gate.mjs` `通过` + `read_file` 实查字幕帧与 A/C 封面 + 最终交付包 5 件套齐备 |

---

## 本地 CLI 速查（均在 Skill 根目录运行）

```text
node scripts/preflight.mjs
node scripts/teardown-prep.mjs --input <视频或链接> --out <项目/00_参考拆解>
node scripts/timeline.mjs lint --script <可修改口播.md>
node scripts/timeline.mjs init --project <项目> --name <片名> --script <可修改口播.md>
node scripts/timeline.mjs status --project <项目>
node scripts/timeline.mjs sync --project <项目>
node scripts/timeline.mjs approve --project <项目> --gate <1|director|2|3> --evidence "<真实交互摘要>"
node scripts/tts-voice.mjs --synthesize --engine volc --role afeng|sunglasses|glasses --text "<本拍台词>" --out <p01.wav>
node scripts/tts-voice.mjs --synthesize --text "<本拍台词>" --out <p01.wav> [--emo-preset normal] [--tempo 1.0]
node scripts/tts-voice.mjs --analyze <audio.wav> --rms-out <p01.rms.json>
node scripts/tts-voice.mjs --concat p01.wav,p02.wav --out <full.wav> [--gaps-ms 320,450]
node scripts/asset-fetch.mjs --project <项目> --input <URL或本地图> --name <名称>
node scripts/asset-fetch.mjs --check-cutout <阿风抠图.png>
node scripts/scene-lint.mjs --dir <项目/03_分段场景>
node scripts/render-cdp.mjs --html <scene.html> --stills 0.5,2.0 --out-dir <stills> [--subtitle-guide] [--width 1600 --height 1200]
node scripts/render-cdp.mjs --html <scene.html> --duration <秒> --audio <p01.wav> --rms <p01.rms.json> --sfx-dir assets/sfx --bgm assets/sfx/lofi_bgm_loop.wav --bgm-gain-db -19 --out <p01.mp4>
node scripts/render-cdp.mjs --concat p01.mp4,p02.mp4 --out <final.mp4>
node scripts/qc-gate.mjs --video <p01.mp4> --out <qc-dir> [--reading t0-t1] [--cut t1]
node scripts/subtitle-burn.mjs --project <项目> --video <final.mp4> --out <final_sub.mp4> [--render-dir <分段目录>] [--srt-out <final.srt>]
python3 scripts/greenscreen-to-seq.py extract --video <flow_gs.mp4> --out-dir <assets/afeng_clips/clip1> --fps 15
node scripts/package-delivery.mjs --bundle-dir <交付包> --video <带字幕.mp4> --srt <final.srt> --cover-h <1600x1200.png> --cover-v <1080x1440.png> --copy <抖音文案.md>
```

---

## 局部改稿与返修原则

1. **改哪拍只渲哪拍**：修改口播或场景 HTML 后运行 `timeline.mjs sync`，脚本自动对比 `sha256` 并仅将受影响分段标脏（`dirty.audio` / `dirty.render` / `dirty.qc`）；上游变动时已有的 Gate 批准会自动标为 `stale`，防止旧版本蒙混过关。
2. **绝不拿流水线模板糊弄动效**：允许固化品牌视觉（[neobrutalism-tokens.css](assets/brand/neobrutalism-tokens.css) 与 `_lip_sprites/`），但每拍动作必须遵守“先写看点 → 每句换构图 → 物理接触/延迟响应 → 同章连续场景不硬切”，并接受 `qc-gate.mjs` 的 2 秒构图推进硬检测。
3. **无依赖优雅降级**：若本机 IndexTTS `7860` 未启动、或 `yt-dlp` 撞反爬、或未装 `faster-whisper`，按 `preflight.mjs` 提示走替代路径（接自备 WAV / 传本地 MP4 / 降级字幕阶梯），绝不擅自安装第三方依赖或伪造通过。

---

## V2.1 抖音单平台与五大防返工铁律（实战复盘沉淀）

1. **默认主力平台锁定抖音（目前只做抖音）**：所有节奏（推荐 `1.15×` 紧促语速）、画面安全区、封面与发布文案均默认面向**抖音单一平台**；角落探头 IP 默认放**左下角（`left`）朝右面向内容**，彻底避开抖音右侧个人头像和点赞/评论/收藏/转发按钮（由 `scene-lint.mjs` `RIGHT_EDGE_IP_OCCLUSION` 自动巡检）。
2. **音频单一真相源（Audio-First）**：外部回传或豆包合成的 WAV 一旦入库，必须**先实听转录并按真实波形静音谷切拍**，严禁继续套用早期口播草稿做字幕和时间轴，彻底根除音画字幕错位。
3. **反 PPT 视觉密度与数据弹跳突现**：榜单统一采用**单榜竖向柱状图 + 顶置品牌 Logo**（`MISSING_BRAND_ICONS` 自动巡检）；中后段解释拍使用 **2D 扁平赛璐璐漫画情境卡**替代纯文字堆砌；口播提到关键数字时必须触发**大号弹跳突现动效**（`MISSING_KPI_POPOUT_ON_STATS` 自动巡检）；片尾配点赞/关注/评论互动引导条。
4. **画布零泄漏与素材物理裁切体检**：严禁任何内部任务要求、修改说明或占位符出现在可见 HTML DOM 中（由阻断级门禁 `PROMPT_LEAK_ON_CANVAS` 直接拦截）；使用正面立绘 `p21` 时必须套 `overflow: hidden` 底部安全裁切（遮住底边约 14% 防止多余手部穿帮，由 `UNPROTECTED_P21_EXTRA_HAND` 自动巡检）。
5. **成片终审后抖音发行三步流（Post-Final-Cut Packaging Gate）**：最终成片过 QC 后再统一做发行包装，严格按 3 步走：**① 先出 3-4 版体现整期完整主题（禁止只做局部）的高吸睛封面供用户挑 → ② 选定后按标准规格输出同视觉的 PC 横版（`1600×1200` PNG，4:3）与手机竖版（`1080×1440` PNG，3:4）两版封面 → ③ 一次性给出 3-4 套差异化【标题 + 简介 + #话题 + 置顶评论】供用户挑选**，确保口径与构图 100% 咬合。

---

## V2.2 全片去 PPT 化、AI 娘群像演出与 6 层生命感规范（扫盲与教学实战沉淀）

1. **全片去 PPT 化（演出来，不堆字）**：能用 AI 二创娘动作、表情、道具与互动演清楚的概念，严禁用大段文字卡或流程图硬讲；画面文字仅留顶栏词卡、极简关键数字/标签与底部字幕，详阅 [扫盲分拍与去 PPT 化规范](references/tutorial-storyboard-spec.md)。
2. **角色「活起来」6 层常驻生命感系统**：所有在场角色（AI 娘 + 左下角阿风）强制挂载待机呼吸、随机眨眼/口型、头发/尾巴/帽穗二次跟随、视线追踪、预备下蹲+弹簧过冲、角色间互动反应链，绝不出现静态贴图感，详阅 [6 层生命感规范](references/character-motion-spec.md)。
3. **8 位 Q 版像素 AI 娘定岗与画风隔离**：DeepSeek 娘常驻主角厨师长，GPT/Claude/Gemini/Grok/Kimi/Qwen/GLM 七位按形象定岗配合（已内置 16 张透明 RGBA 姿态素材于 `assets/ai_girls_sprites/`），阿风左下角保持原 IP 画风绝不像素化，详阅 [8 位 AI 娘定岗档案](references/ai-girls-cast.md)。
4. **开场群像 + 12 站动线收集 + 7 张小窗落点 + 结尾纯画面快闪**：P01 开场安排 2–3 位 AI 娘与阿风热闹互动（自我介绍置后）；全片穿插 7 张 2–4 秒贴纸感真实产品截图小窗（P02 标配 AI 娘脚下像素工资单对比）；结尾 12 词卡仅画面快闪定格截屏，口播绝不报菜名。

---
name: afeng-video
description: 一只阿风新一代精简实战视频工作流（单人+AI Agent 专用）。打通“参考视频拆解起稿 → IndexTTS 2.0/豆包配音与 RMS 口型对齐 → 多风格确定性 Edge CDP 渲染（支持联动 motion-studio / 阿风死鱼眼 MG / Google Flow 混剪）→ 客观静止门禁与 6 帧接触表”，以 timeline.json 哈希追踪实现分段增量重渲与 3-Gate 极简把关。
---

# Afeng Video（「一只阿风」精简实战工作流）

本 Skill 围绕「一只阿风」单人高频创作重构：**去官僚、保铁律；锁品牌、放创意；分段增量、确定渲染**。所有规范默认直接沿用 [阿风档案](references/afeng-profile.md)，不再走通用开场问卷。

> 真实能力边界：每次开工前先跑 `node scripts/preflight.mjs` 实探本机工具与 **C/D 盘剩余空间**（C 盘低于 `15 GB` 必须设 `AFENG_TMP_DIR` / `TEMP` 至大空间盘并输出至 D 盘版本化目录；IndexTTS 离线启动时设 `HF_HUB_OFFLINE=1` / `TRANSFORMERS_OFFLINE=1` / `HF_HUB_CACHE` 且勿设 `HF_HOME`）；**绝不伪造 1× 审看或审听证据**，**绝不绕过客观 QC 与 `BROKEN_IMAGE_ASSET` 门禁**，**大改视觉风格前先渲 1 帧样图给用户确认，勿直接跨多拍批量重改**，**绝不改变阿风平直“死鱼眼”或套白色矩形框**；**视觉画风自由按每期选题决定，不再锁定新丑风（支持现代瑞士排版、液态玻璃、Riso 印刷、温暖极简等，推荐联动 `motion-studio` `--dna auto`）**；**严禁纯文本盲生阿风形象导致“少年变青年/死鱼眼消失”（凡生图或生视频必传官方立绘作参考锚点）**；**避免中后段常驻呆板站桩 NPC**（全幅高密度 MG、`applyCornerPeek` 角落探头、正脸 `p21` 趴框、全屏大字重锤、双分身互怼或情境短视频等均为可选工具箱，开篇与叙事形式按每期选题自由发挥，不锁死单一模板）。

---

## 三道门控工作流（3-Gate Pipeline）

| 阶段 | 用户与 Agent 动作 | 必读参考 | 核心产物 / 放行条件 |
| --- | --- | --- | --- |
| **Gate 0/1**<br>起稿与口播定稿 | **路径 A**：发来参考视频/链接 + 新主题 → 跑 `teardown-prep.mjs` 双轨拆解并依模态（实操教程型 / 观点拆解型）+ 缺项轻量对齐生成可修改口播初稿<br>**路径 B**：直接给出口播文案 → 按 [阿风档案 §0.5](references/afeng-profile.md) 校核口语风格、前 3 秒钩子、`4–5 字/s` 语速预算（口播稿仅留真实贴图画面锚点）<br>**口播钩子 3 行验收（V2.4.2，完整方法论归 `afeng-growth`）**：① 前 3 秒痛点/反常识/收益钩子明确；② 关键数字与事实有真实出处（禁编造）；③ 抽象概念有具体物件或真实界面落点。<br>（支持导出 `<项目短名>_口播稿.md` 至桌面修稿，收稿须防双写脑裂并过 `timeline.mjs lint` 洁净门禁） | [拆解与口播起稿](references/teardown-and-rewrite.md) | 交付 `01_原片拆解表.md` + `02_可修改口播初稿.md`；`timeline.mjs lint` 无阻断错误且用户确认定稿后运行 `timeline.mjs init` 记录 **Gate 1** |
| **Director Gate**<br>导演分镜与首段样片 | 1. 产出 `02_导演分镜表.md`（按口播语义切拍、真实素材优先、每拍先写可见视觉任务并附**逐缝交接表**；沿用「逐拍大字焦点流」：1080p 等效正文 `≥42px`、关键词 `72–132px`、`P01` 开场全屏大标题、真实截图 `≥920px` 且推近后最小可读字 `≥24px` + 锁纵横比实测 `%` 框选，严禁密字 PPT 展板；画风按选题自由选用视觉母基，不锁定新丑风）<br>2. 含剧场段时导出 `<项目短名>_剧场对白版.md` 至桌面（**剧场角色必须第一人称直接互怼**，可大胆玩梗挑衅并标注停顿气口）<br>3. 审定后先做 **关键静帧预览拼图**（或 1 段核心剧场样片）交用户验手感再全量渲染 | [导演分镜与剧场门](references/teardown-and-rewrite.md#35-导演分镜门剧场对白版与先样片机制director-gate) / [分拍与交接规范](references/tutorial-storyboard-spec.md) | 用户确认分镜/剧场对白版后跑 `timeline.mjs approve --gate director`，再通过关键帧样图/首段样片确认 |
| **Gate 2**<br>配音对齐与全段确认 | 1. `tts-voice.mjs` 支持 **火山引擎豆包语音合成 2.0（`--engine volc --role afeng|sunglasses|glasses`，读 `$env:VOLC_TTS_API_KEY`，`ICL_` 音色遇 mismatch 自动切 `seed-icl-2.0`）** 与本机 IndexTTS 2.0；**教学主讲锁死原声 `1.0` 原速、禁止混切高权重情绪向量**；`-16 LUFS` 归一 + RMS / 3 态音节口型 `lipState`<br>2. 复用 [assets/stage-shell/](assets/stage-shell/stage-shell.css)（含 `POSE_RIG`、`sway`/`press`/`drop` 物理件、无限画布 `evalWorldCamera`/`applyWorldCamera`、去站桩 `applyCornerPeek` 与 `applyActorMotion({visible})`）与 [pose-rig.json](assets/afeng_library/pose-rig.json)，严格遵守 **V2.4.2 动效语法 6 条硬规则**与**三层音效/提前落点/全片限量**<br>3. 过 `scene-lint.mjs`（含视觉心跳 `BEAT_HOLD_TOO_LONG` / `HAMMER_HOLD_TOO_LONG`、`HARDCODED_DURATION_MISMATCH` 校核）与洋红 `#FF00FF` 3 嘴型 + `--stills --subtitle-guide` 抽帧核查 | [视觉动效与渲染](references/motion-and-render.md) | 用户听过试音、看过带字幕安全区的抽帧拼图后记录 **Gate 2** |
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
node scripts/external-engines.mjs setup [--dir D:\AI\external-skills]
node scripts/external-engines.mjs status
node scripts/external-engines.mjs search --query "<关键词>" [--engine all|shotcraft|opuscar] [--limit 8]
```

---

## 四引擎协同路由（做视频按需直调全量 124 卡 + 99 风格）

| 引擎 | 职责边界 | 本机 / 仓库入口 |
| --- | --- | --- |
| **1. `afeng-video`（总导演与配音字幕 QC 底座）** | 口播拆解、豆包 TTS 2.0、词级对齐、Edge CDP 渲染与拼接、抖音安全区字幕压制、4:3/3:4 封面与 5 件套打包 | 本 Skill 根目录 [scripts/](scripts/) |
| **2. `motion-studio`（主力暖纸拼贴 & 即梦双轨）** | 日常口播 `paper-desk-editorial` 暖纸拼贴手账、51 套即梦目录、12 组确定性 JS 原语与自主配戏 CLI | [bundled-skills/motion-studio/](bundled-skills/motion-studio/SKILL.md) |
| **3. `video-shotcraft`（124 张电影感产品特效镜头卡）** | 2.5D 运镜、产品组件装配/拆解、Remotion 特效模板、强鼓点卡拍与剪映草稿导出 | `node scripts/external-engines.mjs search --engine shotcraft`（原仓 `D:\AI\external-skills\video-shotcraft`） |
| **4. `lemo-opuscar`（99 套纯代码影片风格库）** | 浮世绘/版画/手绘笔记本/像素 RPG/CRT 终端等 99 套全风格 Canvas/WebGL/SVG 纯代码视觉体系 | `node scripts/external-engines.mjs search --engine opuscar`（原仓 `D:\AI\external-skills\lemo-opuscar`） |

> **视频制作协同工作流**：① 需要特殊产品动效或纯代码画风时，先跑 `node scripts/external-engines.mjs search --query "<场景词>"` 从轻量索引 [external-engines-index.json](assets/external-engines-index.json) 定位配方卡或 `STYLE.md`；② `read_file` 返回的 `localAbsolutePath`（及同目录 `demo/` 源码）复刻或调用其视觉/镜头逻辑（新机器若未安装原仓，先跑一次 `node scripts/external-engines.mjs setup` 一键拉取到 D 盘）；③ 渲染产物（HTML/MP4）统一回流走 `afeng-video` 的 `tts-voice.mjs` → `render-cdp.mjs` → `subtitle-burn.mjs` → `qc-gate.mjs` → `package-delivery.mjs` 出片，保证音画同步与抖音规格 100% 一致。

---

## 局部改稿与返修原则

1. **改哪拍只渲哪拍**：修改口播或场景 HTML 后运行 `timeline.mjs sync`，脚本自动对比 `sha256` 并仅将受影响分段标脏（`dirty.audio` / `dirty.render` / `dirty.qc`）；上游变动时已有的 Gate 批准会自动标为 `stale`，防止旧版本蒙混过关。
2. **绝不拿流水线模板糊弄动效**：视觉风格按选题自由选型（可配合 `motion-studio` 原语与 `_lip_sprites/`，不再强制绑定 `neobrutalism-tokens.css`），每拍动作必须遵守“先写看点 → 每句换构图 → 物理接触/延迟响应 → 同章连续场景不硬切”，严禁用缓缩放/慢漂移骗过静止检测，并接受 `qc-gate.mjs` 与动作节奏审计的双重把关。
3. **无依赖优雅降级**：若本机 IndexTTS `7860` 未启动、或 `yt-dlp` 撞反爬、或未装 `faster-whisper`，按 `preflight.mjs` 提示走替代路径（接自备 WAV / 传本地 MP4 / 降级字幕阶梯），绝不擅自安装第三方依赖或伪造通过。

---

## V2.1 抖音单平台与五大防返工铁律（实战复盘沉淀）

1. **默认主力平台锁定抖音（目前只做抖音）**：所有节奏（推荐 `1.15×` 紧促语速）、画面安全区、封面与发布文案均默认面向**抖音单一平台**；角落探头 IP 默认放**左下角（`left`）朝右面向内容**，彻底避开抖音右侧个人头像和点赞/评论/收藏/转发按钮（由 `scene-lint.mjs` `RIGHT_EDGE_IP_OCCLUSION` 自动巡检）。
2. **音频单一真相源（Audio-First）**：外部回传或豆包合成的 WAV 一旦入库，必须**先实听转录并按真实波形静音谷切拍**，严禁继续套用早期口播草稿做字幕和时间轴，彻底根除音画字幕错位。
3. **反 PPT 视觉密度与数据弹跳突现**：榜单统一采用**单榜竖向柱状图 + 顶置品牌 Logo**（`MISSING_BRAND_ICONS` 自动巡检）；中后段解释拍使用 **2D 扁平赛璐璐漫画情境卡**替代纯文字堆砌；口播提到关键数字时必须触发**大号弹跳突现动效**（`MISSING_KPI_POPOUT_ON_STATS` 自动巡检）；片尾配点赞/关注/评论互动引导条。
4. **画布零泄漏与素材物理裁切体检**：严禁任何内部任务要求、修改说明或占位符出现在可见 HTML DOM 中（由阻断级门禁 `PROMPT_LEAK_ON_CANVAS` 直接拦截）；使用正面立绘 `p21` 时必须套 `overflow: hidden` 底部安全裁切（遮住底边约 14% 防止多余手部穿帮，由 `UNPROTECTED_P21_EXTRA_HAND` 自动巡检）。
5. **成片终审后抖音发行三步流（Post-Final-Cut Packaging Gate）**：最终成片过 QC 后再统一做发行包装，严格按 3 步走：**① 先出 3-4 版体现整期完整主题（禁止只做局部）的高吸睛封面供用户挑 → ② 选定后按标准规格输出同视觉的 PC 横版（`1600×1200` PNG，4:3）与手机竖版（`1080×1440` PNG，3:4）两版封面 → ③ 一次性给出 3-4 套差异化【标题 + 简介 + #话题 + 置顶评论】供用户挑选**，确保口径与构图 100% 咬合。
   - **封面与标题 3 行验收（V2.4.2，完整方法论归 `afeng-growth`）**：① 3 秒视觉钩子与唯一焦点清晰，封面文字精简（核心词 ≤3 组，不堆长句）；② 封面文案与标题互补不复读；③ 双画幅严格锁定 `4:3`（`1600×1200`）与 `3:4`（`1080×1440`），实查汉字零错笔画、死鱼眼零走样。

---

## V2.2 全片去 PPT 化、AI 娘群像演出与 6 层生命感规范（扫盲与教学实战沉淀）

1. **全片去 PPT 化（演出来，不堆字）**：能用 AI 二创娘动作、表情、道具与互动演清楚的概念，严禁用大段文字卡或流程图硬讲；画面文字仅留顶栏词卡、极简关键数字/标签与底部字幕，详阅 [扫盲分拍与去 PPT 化规范](references/tutorial-storyboard-spec.md)。
2. **角色「活起来」6 层常驻生命感系统**：所有在场角色（AI 娘 + 左下角阿风）强制挂载待机呼吸、随机眨眼/口型、头发/尾巴/帽穗二次跟随、视线追踪、预备下蹲+弹簧过冲、角色间互动反应链，绝不出现静态贴图感，详阅 [6 层生命感规范](references/character-motion-spec.md)。
3. **8 位 Q 版像素 AI 娘定岗与画风隔离**：DeepSeek 娘常驻主角厨师长，GPT/Claude/Gemini/Grok/Kimi/Qwen/GLM 七位按形象定岗配合（已内置 16 张透明 RGBA 姿态素材于 `assets/ai_girls_sprites/`），阿风左下角保持原 IP 画风绝不像素化，详阅 [8 位 AI 娘定岗档案](references/ai-girls-cast.md)。
4. **开场群像 + 12 站动线收集 + 7 张小窗落点 + 结尾纯画面快闪**：P01 开场安排 2–3 位 AI 娘与阿风热闹互动（自我介绍置后）；全片穿插 7 张 2–4 秒贴纸感真实产品截图小窗（P02 标配 AI 娘脚下像素工资单对比）；结尾 12 词卡仅画面快闪定格截屏，口播绝不报菜名。

---

## V2.4.2 内容创作者演出、三道门禁与协作铁律（由 v2.4.1 升级，强制阻断规则）

> 核心定位：**我们不是念 PPT 课件的老师，我们是能时刻抓住观众的内容创作者。**
> 验真第一性原理：**验真不是“有没有验”，而是“验的是不是最终渲染像素、是不是观众视角”**——绝不用“代码跑通/日志有输出”冒充“画面合格”。所有像素与时长阈值统一按 **1080p 等效像素 + 秒数** 表述（完整门禁表、自动化校验契约与人工审计阈值详见 [质检、门禁与协作规范](references/qc-and-repair.md#5-v24-三道门禁自动化探针契约与协作铁律)）：

### 1. 先过自动化探针 + 人工审计门禁 + 自查三问与五项否决，再说“修好了”（最高铁律）
- **自动化探针（4 项硬校验，脚本原封不动，跑不过禁止报完成）**：① 字幕对稿差分与词级时间戳误差检查（提前 >0.3s 报错）；② 嘴型像素活性 + **与音频 RMS 能量包络的相关性校验**（拦截静止嘴与固定节奏假开合）+ 声明动态元素 ROI 帧间活性校验（如旋转圈圈眼 21 帧静态直接报错）；③ 转场/词卡/跳站/敲黑板时间窗内的**独立音效峰值校验**（拦截转场静音）；④ 画幅/分辨率/时长一致与 `MANIFEST.json` 产物清单核对（严禁汇报不存在的文件名）。
- **人工审计硬门禁（V2.4.2 新增，先人工抽帧/审看执行）**：⑤ **动作节奏审计**（定格/无实质变化 `>3s`、慢漂移兜底、单次移动 `>1.4s`、纯滚动 `>2s` 阻断；长停顿 `2s–3s`、无阅读停顿连续运动 `>3s` 警告）；⑥ **可读性审计**（一帧 `≥8` 文本框且 `<45%` 文字面积达 1080p 等效 `≥24px` 连续 `>3s` 阻断）；**未实测项一律标 `UNKNOWN`，严禁猜通过**。
- **自查三问 + 肉眼五项否决清单（抽帧拼图与接缝 `±0.5s` 一票否决）**：先答自查三问（① 关声看画能否说出变化；② 口播名词/数字/动作是否可见可读；③ 对象是否承上启下），再过五项否决：① 五官与画风自然统一（无多眼、无身高割裂）；② 画面洁净无穿帮（无黑块涂字、无遮挡、无溢边、无乱线）；③ 文字念到再出且带逻辑关系；④ 手机小屏下角色签/站名清晰可读；⑤ 人物动作紧贴当前台词情绪。

### 2. 单一真相源（字数硬算 + 音频词级对齐）
- 口播稿定稿必须用脚本精确统计中文字数与预估时长，**严禁目测估算**。
- 实录配音 WAV 一旦入库，第一步强制跑词级 ASR（如 `faster-whisper` `word_timestamps=True`）产出唯一时间戳 JSON；全片简体字幕、大横幅、数字、动作切换节点全部由此派生，**严禁凭记忆改写或编造台词**，**严禁提前 5–20 秒剧透**。

### 3. 美术与代码边界 + 角色锁死协议 + 多图演绎与舞台守恒（拒绝贴图与越界）
- **美术/代码红线**：程序负责布局、时间轴、入场缓动、发光连线、字幕、进度条与混音；**严禁用代码往角色脸上叠加五官或表情**（如硬贴旋转圈圈眼导致四只眼），**严禁靠单张图高频左右晃动冒充表演**。需要夸张表情或动态圈圈眼，必须用**同画风重绘多动作立绘或 2–3 帧序列图轮播**。
- **角色一致性硬锁（V2.4.2 新增）**：所有新增立绘强制执行「主锚图 + 结构化身份卡 + 提示词全文重复 `≥3` 个独特视觉标识符」（详阅 [ai-girls-cast.md](references/ai-girls-cast.md)），禁止盲生。
- **舞台守恒与外科手术修改**：有固定场景舞台（如 4 间像素厨房）时，演绎必须通过“舞台内切换多张透明人物动作立绘 + 道具 + 递进关系文字链（`→` / `VS`）”完成，**严禁用全屏插画盖掉舞台**；修改缺陷时只做局部外科手术，**严禁顺手删掉已过审的好内容**。
- **举一反三全片扫描（深度拉齐、手法轮换）**：主人点名优化某一示例站（如幻觉站多图演绎）时，必须主动横向排查其余全部站点，将同类可演绎站点一并补齐，不等催促；同时轮换各站呈现手法避免雷同；时间充裕才演完整动作，严禁闪现赶场。

### 4. 三道门禁（Gate 0 / Gate 1 / Gate 2）与「跳过即担责」
- **Gate 0（规格冻结门）**：开工前 5 行锁死画幅分辨率、脚本实测字数与目标时长、参考画风锚点图、固定舞台背景、交付清单。
- **Gate 1（单站 30 秒垂直样片门）**：新题材或大改版先做 1 站完整样片 + 封面小样，确认画风与演绎手感后再全量铺开。
  - **跳过即担责**：允许需求方主动要求跳过某道门禁，但必须**当场书面点名写清“跳过的门禁 + 对应返工风险”并记入版本记录**，严禁门禁悄悄消失。
- **Gate 2（独立验收与状态机门）**：交片必附预检报告、抽帧拼图（含接缝 `±0.5s`）、自查三问勾选记录与 `MANIFEST.json`；审片方独立抽查，不替制作方背书；所有产物（成片、封面、文案等）强制标记唯一状态：`[待审]` / `[修改中]` / `[已定稿]`。

### 5. 「补丁 vs 重做」判定原则
- **打补丁**：局部错字/单句台词、单个坐标/字号/配色、单点音效音量或替换、单帧局部遮挡。
- **推倒该模块重做**：画幅搞错（9:16 vs 16:9）、画风漂移、演绎方法本身错误（代码贴眼、晃图装演、静态 PPT）、底层时间轴未基于实录音频。错在方法本身时禁止叠补丁。

### 6. 视觉统一、音效标准与双边协作边界
- **视觉、封面比例与音频红线**：浅底黑字严禁粗黑描边与 3D 黑挤出（防黑块涂字）；同框 Q 版比例统一；手机端小字不低于 1080p 等效 `≥24px`（小签/站名 `≥18–20px` 高对比）；**封面画幅硬锁定——PC 端一律输出 `4:3`（`1600×1200`，不再出 16:9），手机端一律输出 `3:4`（`1080×1440`）**；嘴型阈值按实录 RMS 分布动态标定并与音频包络强相关；音效遵循**三层架构（音乐床 / 转场冲击 / 触感细节）**，入场/切镜音效比视觉落点**提前 `0.01s–0.02s`（快切重击 `0.07s–0.10s`）**，高辨识提示音（`ding_ok` / 聚集滚动类）**全片各限 `1–2` 处**，且独立归一化可测出清晰脉冲峰（不盖人声）。
- **协作方与异步通信铁律**：① 只认刷新验证过的服务器记录才算发出；② 生成/渲染期间不追消息、不打断（紧急叫停用明确口令 `STOP`）；③ 审片方汇报前先逐帧核实，不替制作方背书；④ 角色边界清晰：审片方只审片与跑独立校验，不越位替制作方拼预览图；超 10 附件打包带清单或标 `1/2`、`2/2`。

### 7. V2.4.2 增量修订速查表（口径：1080p 等效像素 + 秒数）

| 编号 | 规则要点 | 落点文件与章节 |
| --- | --- | --- |
| P0-1 | 删掉「缓缩放防静止检测」骗检测写法；收紧为每 `2–3s` 真实内容变化；Ken Burns 仅限 `≤3s` 截图小窗 | `references/motion-and-render.md` §3.5 |
| P0-2 | 动作节奏审计（定格 `>3s` / 慢漂移 / 单动 `>1.4s` / 纯滚 `>2s` 阻断；人工门禁） | `references/qc-and-repair.md` §5.2.1 |
| P0-3 | 可读性审计（`≥8` 框且 `<45%` 面积达 `≥24px` 连续 `>3s` 阻断；截图推近可读） | `references/qc-and-repair.md` §5.2.1 / `motion-and-render.md` §3 |
| P0-4 | 「自查三问」+「未测标 `UNKNOWN`，绝不猜通过」进 Gate 2 | `references/qc-and-repair.md` §5.1 / §5.2.1 / §5.3 |
| P0-5 | 动效语法 6 条硬规则（禁线性/复合入场/错峰 `0.10–0.20s`/2× 快退场/UI 无过冲 vs 角色弹簧/HIT-Hold 节拍） | `references/motion-and-render.md` §3.1 / `character-motion-spec.md` §5.1 |
| P0-6 | 角色一致性硬锁（主锚图 + 结构化身份卡 + 全文重复 `≥3` 标识符 + 同框上限） | `references/ai-girls-cast.md` 锚定协议节 |
| P0-7 | 真实素材优先 + 按口播语义切拍 + 视觉任务前置 | `references/tutorial-storyboard-spec.md` §1.5 |
| P0-8 | 面向执行者的写作准则：新增规则一律写成阈值表/决策表/STOP 阻断条，不写大段散文 | 全文档通篇准则 |
| P1-1 | 逐缝交接表 + Gate 2 接缝 `±0.5s` 抽帧对照 | `references/tutorial-storyboard-spec.md` §2.5 / `qc-and-repair.md` §5.1 |
| P1-3 | 三层音效 + 提前 `0.01–0.02s` 落点 + `ding_ok`/聚集类全片各限 `1–2` 处 | `references/motion-and-render.md` §4 / `qc-and-repair.md` §5.2 |
| 验收边界 | 口播钩子 3 行验收 + 封面标题 3 行验收（完整方法论归 `afeng-growth`） | `SKILL.md` Gate 0/1 & V2.1 §5 / `qc-and-repair.md` §2.5 |

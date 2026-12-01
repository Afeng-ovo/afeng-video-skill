# Gate 2｜配音对齐、视觉编排与确定性渲染

## 1. 分段配音与 RMS/词点对齐（`tts-voice.mjs`）

遵循 **“先定真实声音，后排精确动画时间轴”**：
- **按语义拍分段合成**（每拍 1–3 句；剧场对手戏可按角色句拆拍以支持不同情绪、语速与停顿），既保证句内呼吸连贯，又能按拍增量重渲：
  ```text
  node scripts/tts-voice.mjs --synthesize --text "<P01台词>" --out <项目/01_口播与配音/p01.wav> [--emo-preset smug|intense|exhausted|annoyed|excited|normal] [--emo-weight 0.65] [--tempo 0.93]
  node scripts/tts-voice.mjs --concat a.wav,b.wav,c.wav --gaps-ms 320,260 --out p03.wav
  ```
- **从容语速与戏剧气口**：`--tempo` 支持 `0.75–1.25`（基于 ffmpeg `atempo` 保音调变速，从容聊天/悬念收口推荐 `0.90–0.94`）；`--concat` 支持 `--gaps-ms "320,450"` 按句间逐段指定停顿毫秒数，实现“可是……问题在哪？”式留白。
- **同一音色分身情绪驱动**：`tts-voice.mjs` 内置 `EMO_PRESETS`（调用 IndexTTS 2.0 `"使用情感向量控制"` 8 维向量 `[喜,怒,哀,惧,厌恶,低落,惊喜,平静]`，也支持 `--emo-vec "v1,...,v8"` 自定义），可在保持同一阿风音色（`afeng_lanye_opening.wav`）的同时区隔「墨镜阿风 `smug`」「眼镜阿风 `intense`」「本尊 `normal`/`exhausted`」。
- **统一响度与音节口型包络**：脚本自动执行 `-16 LUFS` 归一化并生成 `p01.rms.json`（含逐帧 `rms`、词点 `words` 及由 `computeSyllableLipStates` 计算的 **3 态音节口型 `lipState`（0=closed / 1=half / 2=open，连开口 ≤5 帧、连续非闭口 ≤9 帧）**，彻底消除连续语流谷值仍 `>0.14` 导致的“全句僵硬张嘴”）。
- **长句自动安全切片**：`tts-voice.mjs --synthesize` 对超过 `120` 字的输入自动按中英文句末/逗号标点调用 `splitTextForSynthesis(..., 110)` 拆句逐段合成并按 `180ms` 拼接，彻底消除长段 GPU 扩散超时（`900s ETIMEDOUT`）。
- **无服务时降级**：若 `preflight.mjs` 显示 `7860` 未启动，可提示用户启动 `D:\AI\index-tts`，或直接接收用户自备 WAV 后运行 `--analyze <wav>` 生成 `rms.json`（含 `lipState`）与时长。
- **更新状态**：将各拍 `audioPath`、`rmsPath`、`durationSec`、`words` 写入 `timeline.json` 后跑 `node scripts/timeline.mjs sync --project <项目>`。

## 2. 素材抓取与去白底校验（`asset-fetch.mjs`）

- 提及具体软件/模型/平台时，必须用 `scripts/asset-fetch.mjs --project <项目> --input <URL或本地图> --name <名称>` 存档真实图标或实机截图，并用 `read_file` 打开确认内容。
- 新增或改动阿风角色 PNG 时，必须过白框检测：
  ```text
  node scripts/asset-fetch.mjs --check-cutout <角色图.png>
  ```

## 3. 反“流水线 PPT”创作铁律（导演三选一演出模式）

全片沿用 **Signature Neobrutalism**（[neobrutalism-tokens.css](../assets/brand/neobrutalism-tokens.css) 暖奶油点阵、粗黑框与零模糊硬投影），取消呆板的顶部 4 格 PPT 进度条，且**彻底禁止“静态阿风 + 一张文字卡片/清单”的 PPT 展板**。每拍必须明确归入以下三种演出模式之一：
1. **模式 A｜剧场表演段（每期至少 2–3 处）**：
   - 采用阿风分身互搏（`renderDebateSplit` 左右分屏 + `mountAccessory` 墨镜/眼镜 + 第一人称挑衅对白气泡）或单人强情绪剧场；
   - 动作链必有“入场冲刺 → 拍桌/举牌/敲槌/崩溃 → 震屏反馈（`applyStageShake`）”，不得干站着念词。
2. **模式 B｜物件因果演示段**：
   - 把抽象概念具象化为**会交互、会出事故的物理/UI 道具**：规则卡片迎面相撞、`Token` 仪表盘爆红飙升、进度条倒退、代码“屎山”叠高塌方等，所有物件状态随 `t` 和词点产生因果变化。
3. **模式 C｜真实贴图互动段（大景别可读性铁律）**：
   - **真实截图必须够大让观众一眼看清**：凡需要展示评论区/长文内容的截图，展示宽度必须 **≥ 920px（占 1920px 画幅 48%–62%，高度 700–820px）** 或切大半屏特写，使用 `object-fit: contain` 杜绝文字裁切，并配合发光高亮条与相机推近；**严禁塞进 `<550px` 角落小盒**导致手机端看不清字。

同时严格执行四项基础动效规则：
1. **先写表演看点再写 HTML**：每拍先读 `02_导演分镜表.md` 的角色动作链与 UI 物理互动。
2. **每句换构图与身体姿态**：调用 `AfengStage.applyActorMotion(wrap, t, rms, opts)` 提供呼吸、随语音起伏点头、进出场位移、前倾压迫与拍桌回弹；主内容外接框宽度不低于画面 60%，禁止“左阿风 + 右静图加微晃”撑过 2 秒。
3. **借力物理运动默认件**：场景 HTML/JS 直接引入 [motion-kit.cjs](../assets/motion/motion-kit.cjs) 与 [timing.cjs](../assets/motion/timing.cjs) / [stage-shell.js](../assets/stage-shell/stage-shell.js)——用 `ease.camera` 推拉、`dampedStep` 做受力弹性、`actionEnvelope` 做预备与释放、`LAG.near/mid/far` 让附属件晚几帧响应、`chain` 对齐词点消除动作空档。
4. **同章连续不硬切**：上一拍留下的物件作为下一拍起点，通过推拉、位移或形变过渡；仅在章节断点硬切并用 `--cut` 登记。
5. **克制爆点型关键词凸显（每拍 1–2 锚点）**：每拍提炼 `1–2` 个最核心结论词/关键词，直接使用 [assets/stage-shell/stage-shell.css](../assets/stage-shell/stage-shell.css) 提供的 `.afeng-kw-stamp`（`56–68px` 亮黄 `#FFDB58` 或红底 `#FF5C5C` 硬框印章）随口播卡点弹入，让观众扫一眼即看懂本拍重点（纯高密表单 UI 若按钮本身已放大高亮，则不硬塞多余浮层）。

## 3.5 高仿真交互界面教学范式与长片（`>8 拍`）架构

当选题采用 **HTML 高仿真真实交互操作界面**（模态 T）或分段超过 `8 拍` 时，必须遵守以下三条工程约束：
1. **标准共享舞台壳（Canonical Stage Shell）**：新项目直接从 [assets/stage-shell/](../assets/stage-shell/stage-shell.css) 拷贝到 `03_分段场景/_shared/`（严禁复制给 `.afeng-stage` 加 `overflow: hidden` 导致 `.sim-window` 黑投影被切），已内置 `y: 980–1080px` 字幕安全带、5 套机位与 `.afeng-kw-stamp`；机位默认 `bottom: 0` 已降为零优先级 `:where(...)`，确保自定义 `.actor-* { bottom: 126px }` 稳妥覆盖，绝不滑入字幕带。
2. **仿真 UI 镜头语法与边缘钳位**：禁止全屏静止小字网页只挪动 16px 光标（在 `32×18` 降采样下会被判定“构图 2 秒未变”且手机端看不清按钮）。必须做到：① 相机关键帧**贯穿 `[0.0, 1.0]` 全程**，禁止 `0.78–1.0` 留平坡或停在边角被钳位不动超过 2 秒；② `applyCamera` 必须把 `tx` 钳位在 `[w*(1-scale), 0]`、`ty` 在 `[h*(1-scale), 0]` 防止放大露白边；③ 连续 UI 拍中配合 **1.3×–1.8× 局部镜头推近 + 卡片弹入 / 进度推演**。
3. **0.2s 静态门禁、反 PPT 字号与防盲猜截图坐标审计**：
   - **逐拍大字焦点流**：彻底告别 `22–32px` 多行静态清单；常规正文 `≥42px`，核心结论/梗词 `72–132px` 独立弹卡或切 `1.5–2.5s` 全屏大词重锤，`p01` 开场黄金 4 秒优先全屏 `≥80px` 醒目主题大标题；多角色切换隐藏分身时务必传 `applyActorMotion(el, t, rms, { visible: false })`，防止 `inactiveDim` 把隐藏角色反刷回 `opacity: 0.71`。
   - **视觉心跳与全屏重锤封顶铁律（防伪动效与十几秒死图）**：严禁仅用 `evalCamera` `1.00 <-> 1.11` 缓缩放骗过静止检测而让观众盯同一张静态画面超过 6–8 秒！**全屏纯字重锤（`.hammer-wrap`）硬封顶 `3~4 秒`**（`p4/pH` 到点立刻切入对比拆解或阿风总结卡）；任意长口播拍必须按语义子句每 `4–6 秒` 推进卡片点亮、分栏激活、进度条变化或立场切换（`scene-lint.mjs` 自动检测 `BEAT_HOLD_TOO_LONG` 与 `HAMMER_HOLD_TOO_LONG`）。
   - **中文语义断句字幕规范（`subtitle-burn.mjs`）**：基于原生 `Intl.Segmenter('zh-CN', { granularity: 'word' })` 切词，保护短引号成语与英文词不被腰斩，支持 `——` / `……` 断句、单行 `19` 单位（`58px` 大字）并惩罚 `的/得/地/把/被/反而` 错位断行，杜绝字幕七零八落。
   - **实测截图坐标铁律**：截图框选/高亮条目（如长图列表第 3/4/6/7 条）**严禁手盲猜像素 `top: Npx`**，必须先在原图打 5% 网格尺（`kazike_ruler` 式）量出精确区间，并在与原图同纵横比的内层容器内用实测 `%` 定位（`evalCamera` 长片段每 `5–6s` 交替 `1.00 <-> 1.11` 推拉防 4s 静止告警）。
   - **自动静态检查**：全量渲染前跑 `node scripts/scene-lint.mjs --dir <项目/03_分段场景>`（自动拦截 `MISSING_STAGE_SHELL_SCRIPT`、`MISSING_ASSET_REF` 及 `SMALL_SCREENSHOT_BOX` / `CENTER_ACCESSORY_HOST` / `TINY_CONTENT_FONT` / `PIXEL_GUESS_HIGHLIGHT_BOX` / `MISSING_OPENING_HERO_TITLE` / `BEAT_HOLD_TOO_LONG` / `HAMMER_HOLD_TOO_LONG`）；`render-cdp.mjs` 自动溯源项目 `--root` 并强检 `BROKEN_IMAGE_ASSET`，随后用 `--stills --subtitle-guide` 拼图并以 `read_file` 实查后再全量开渲。
4. **视觉改版低成本验证原则**：若需探索非默认画风或布局重构，先只做 **1 帧/单场景样图**交用户拍板，禁止在未看图确认前批量改写多拍 HTML 与 Skill 规范。


## 3.6 V2 视觉升级铁律：0px 锐利波普 + 正脸开讲 + 去站桩全幅 MG + IP 锁死

经多轮样片实测，以下四条作为「一只阿风」V2 默认演出规范（参考样例见 [v2-showcase.template.html](../assets/templates/v2-showcase.template.html)）：
1. **锁死 0px 锐利新粗野主义锋芒**：所有主卡片、印章、进度条、回收箱、气泡保持 **`0px` 锐利直角 + `5–7px` 纯黑硬边 + `8–16px` 零模糊硬投影 + 高饱和实心撞色（`#FFDB58` / `#FF5C5C` / `#4ADE80` / `#111111`）**，严禁改为大圆角白胶囊或低对比细条稀释品牌冲击力。
2. **开场形式开放不设死套路（创意优先）**：黄金开场 3–4 秒不绑定单一模板，由每期选题情绪自由选择最抓人的切入方式——既可以用正版正脸 `p21_{closed,half,open}.png` 趴框直面抛钩子，也可以用纯全屏大字重锤砸词、双分身互怼剧场、核心数据/反常识道具直入，或基于正版立绘参考生成的情境短视频开场；只守住“有钩子、不死板、不违背 IP”底线。采用漫画放射光开场（[opening-sunburst-poseswap.template.html](../assets/templates/opening-sunburst-poseswap.template.html)）时，背景配色不限于单一紫蓝，鼓励按语义重音做多色波普瞬切（如明黄 `#FFDB58` ↔ 紫蓝 `#6468EB` ↔ 警告红 `#FF5C5C` ↔ 暖白点阵 `#FFF7DC`），拉强节奏反差。
3. **彻底去站桩（全幅高密度 MG + 角落探头补刀）**：进入核心拆解区后，不再在右侧常驻占屏 30% 的站桩 NPC，将 **100% 宽度**还给高密度因果 MG（如 6 卡爆款墙、巨型竖向 Token 液位槽 + 4 步齿轮死循环、老咒语重力坠落回收箱），用 `AfengStage.evalWorldCamera` / `applyWorldCamera` 在多区域无限画布间丝滑推拉，配合 `drop` / `press` / `sway` 物理受力；仅在砸章、反转、崩盘等 2–3 秒情绪爆点，调用 `AfengStage.applyCornerPeek` 弹出正版角色探头补刀：
   - **宣判/砸章**：`p15`（手持法槌）
   - **质疑/无语**：`p14`（抱臂死鱼眼）
   - **崩盘/翻车**：`p18`（双手抱头崩溃 + 汗滴微震）
   - **惊慌/急停**：`p7`（出汗惊愕）
4. **IP 一致性铁律（严禁纯文本盲生人物）**：需要生成阿风的新动作或情境 B-roll 时，**必须**将 `assets/afeng_library/` 中的官方正版立绘作为视觉参考图传入，并锁定 **3.5–4 头身偏 Q 少年比例（圆短脸、厚齐刘海盖眉、水平直切无高光死鱼眼、同款平涂粗黑线）**，画中画嵌入 `0px` 直角粗黑框窗口，严禁插入画风割裂的厚涂插画或变成 7 头身微笑青年。


5. **音画零错位铁律（波形静音谷点自动对齐，严禁拍脑袋估秒数）**：当 `rms.json` 中 `words` 为空（无本地 ASR）时，**严禁靠肉眼估算每句字幕与动效秒数**；必须对每拍 `p0N.rms.json` 的逐帧 `rms` 能量包络做静音谷点检测（`rms < 0.03` 且持续 `>=4` 帧），将每句字幕切换点与对应卡片/高亮/镜头推拉绑定到真实波形停顿点，构成单一时间轴数据源。
6. **零空屏与品牌图标/真实网页截图铁律**：任何一拍进场 `0.3s` 内主视觉必须就位（禁止空框干等），每 `2-3s` 必有可见高亮/推镜/数值推进；涉及真实权威排行榜或数据时，在本机联网环境下优先用 `asset-fetch.mjs` / 浏览器实拍真实网页截图（`>=920px` + 锁纵横比高亮框）；凡提及具体 AI 公司或模型，必须附带对应真实品牌图标（`scene-lint.mjs` 自动检测 `MISSING_BRAND_ICONS`）。


7. **左下角安全区 + 情境漫画故事卡 + 关键数据巨型突现铁律**：
   - **角落探头默认放左下角（`left: 18px`）**：正版阿风立绘默认朝右，放左下角自然面向画面中心讲解，且彻底避开抖音/小红书/视频号右侧的头像与点赞收藏按钮遮挡（严禁放右下角面壁或撞平台按钮）。
   - **后半段反 PPT 化**：讲底层原因、案例对比、使用场景时，优先配同画风（`#FFF7DC` 暖白 + 粗黑线平涂 2D 波普）情境漫画故事卡 + 镜头推拉聚焦，避免连续纯文字白板。
   - **关键数字动效突现**：遇到核心震撼数字（如 `23 倍`、`74% vs 14%`、`-70%~-90%`）时，弹出带弹簧砸落与轻微晃动的 `0px` 尖角巨型数据爆卡（停留 2.5–4s 利落收走），并在结尾配依次点亮的点赞/收藏/关注/评论互动条。

## 4. 确定性渲染与因果音效协议（`window.__renderAt(t, rms, lipState)` + `__getSfxCues`）

所有 MG 场景 HTML **必须遵守以下契约**，否则 `render-cdp.mjs` 会拒绝渲染或缺失音效：
- **禁止**依赖 CSS `transition` / `@keyframes`、墙钟 `Date.now()` 或自由漂移的 `requestAnimationFrame`；
- **必须**暴露确定性函数 `window.__renderAt(t, rms, lipState)`：给定秒数 `t`、`rms` 与音节三态 `lipState (0|1|2)`，纯数学计算本帧位置、缩放、文字与 `S.updateAfengLip(img, pose, rms, lipState)`（随语义时间切不同 `p1–p9` 动作）；
- **因果音效契约**：暴露 `window.__getSfxCues(dur)` 返回与镜头/点击/弹窗严丝合缝的 `{t, type, gain}` 数组（合法类型：`click_ui`、`ding_ok`、`pop_card`、`slam_warn`、`type_tick`、`whoosh_cam`，单段 ≤12 个），渲染时传入 `--sfx-dir assets/sfx --bgm assets/sfx/lofi_bgm_loop.wav --bgm-gain-db -19`：
  ```text
  node scripts/render-cdp.mjs --html <p01.html> --duration <dur> --fps 30 --audio <p01.wav> --rms <p01.rms.json> --sfx-dir assets/sfx --bgm assets/sfx/lofi_bgm_loop.wav --bgm-gain-db -19 --out <p01.mp4>
  ```
- **版本化渲染防误跳过**：多版本输出（如 `v1/` vs `v2/`）的批渲染脚本跳过判断必须同时校验 `syncedSeg.renderPath === absMp4` 与 `qc.status === 'passed'`，防止复用上一版的 `qc.status` 误跳过当前版渲染。
- **Google Flow 高光动画通道与优雅降级**：每期 2–4 个关键高光镜头（如强烈拍桌爆发、崩塌/趴桌连续动作）可通过已登录的 Google Flow 浏览器工作流生成纯绿幕底视频，抽帧去绿幕为 `f_0001.jpg`（或透明 PNG）序列后接入 `AfengStage.updateFrameSeq` 播放；操作 Flow 浏览器时若遇登录、人机验证或付费页，必须暂停交用户本人处理；若 Flow 不可用或抽卡漂移，立即自动降级为第一层 `applyActorMotion` + 静态扩展姿势组合，不阻塞整片交付。
- 若某拍使用 Google Flow 生成视频或真实录屏，统一归入 `timeline.json` 对应段 `renderPath`。

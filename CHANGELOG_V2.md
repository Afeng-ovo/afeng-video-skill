# Afeng Video Skill V2 更新说明（供仓库提交与同步）

## 本次升级核心变更
1. **视觉与 IP 铁律固化（`SKILL.md` / `references/motion-and-render.md`）**
   - 保持「一只阿风」0px 锐利直角新粗野主义波普底色，防止圆角扁平化稀释品牌冲击力。
   - 锁死 3.5–4 头身死鱼眼少年 IP（生图/生视频必须传官方立绘作参考锚点）。
   - 开篇与演出形式开放不设死套路：支持正脸 `p21` 趴框、明黄↔紫蓝多配色漫画放射光连切、全屏大字重锤、双分身互怼或绿幕 I2V 序列帧。
   - 避免中后段常驻侧身站桩 NPC，将全幅宽度还给高密度因果 MG，仅在反转/砸章/崩盘踩点弹出角落探头补刀。
2. **舞台物理与运镜引擎升级（`assets/stage-shell/stage-shell.js`）**
   - 新增 `sway` / `press` / `drop` / `respond` 物理响应函数。
   - 新增无限画布多区运镜 `evalWorldCamera` / `applyWorldCamera`。
   - 新增去站桩角落探头控制器 `applyCornerPeek`。
3. **静态检查与跨平台测试加固（`scripts/scene-lint.mjs` / `scripts/tests/afeng-video.test.mjs`）**
   - 新增 `STATIC_STANDING_NPC` 与 `SOFT_ROUNDED_CARD_STYLE` 两条 V2 风格检查规则及第 18 项单元测试。
   - 无本地 Windows Edge 环境自动跳过浏览器用例，避免跨平台误报失败（17 项测试 0 失败）。
4. **新增开场与绿幕 I2V 工具链及参考素材**
   - `assets/templates/v2-showcase.template.html`（已修正相对路径 `../` 与 V2 标题）
   - `assets/templates/opening-sunburst-poseswap.template.html`（内置 `SUNBURST_THEMES` 明黄↔紫蓝↔警告红↔暖白点阵多色瞬切 + 10fps 漫画抽帧旋转 + 三姿势连切）
   - `assets/afeng_greenscreen/`（5 张正版 16:9 `#00FF00` 纯绿幕首帧图：`p1`/`p8`/`p14`/`p18`/`p21`）
   - `references/greenscreen-i2v-prompts.md`（Google Flow / 可灵 / 即梦防跑偏中英文 I2V 提示词）
   - `scripts/greenscreen-to-seq.py`（一键垫绿幕 + ffmpeg 去绿幕导出透明 PNG 序列帧）
   - `assets/showcase_samples/`（参考样片 `opening_yellow_purple_demo.mp4`、`v2_full_opening_demo.mp4` 与 15 姿势速查拼图 `afeng_15_poses_sheet.png`）

5. **复盘防返工自动化加固（`scene-lint.mjs` / Test 19）**
   - 新增 `CRUDE_BLINK_OVERLAY` 规则，自动拦截用纯色矩形遮罩硬盖刘海做假眨眼的穿帮写法。
   - 新增第 19 项单元测试，自动扫描 `assets/templates/*.html` 全部模板的相对路径资产完整性，杜绝模板放进子目录后样式/图片断链。

## V2.1（全链路返工根因复盘与抖音单平台防返工加固）
- **新增 4 条 `scene-lint.mjs` 自动化防返工门禁**：`PROMPT_LEAK_ON_CANVAS`（阻断级，拦截画布元指令泄漏）、`RIGHT_EDGE_IP_OCCLUSION`（防抖音右侧按钮遮挡与人物面墙说话）、`UNPROTECTED_P21_EXTRA_HAND`（防 `p21` 底边多余手部穿帮）、`MISSING_KPI_POPOUT_ON_STATS`（防关键数据纯文字平铺）。
- **新增第 20 号单元测试**：完整覆盖上述 4 条 V2.1 规则的正反用例。
- **流程闭环升级**：锁定抖音单平台默认规范、Audio-First 实听单一真相源，以及 **成片定稿过检后统一产出抖音封面与发布文案** 的 Post-Final-Cut Packaging Gate。

## V2.2（全片去 PPT 化、8 位 AI 娘群像与 6 层生命感系统）
- **新增 3 份实战规范文档**：`references/character-motion-spec.md`（6 层常驻生命感引擎）、`references/ai-girls-cast.md`（8 位 Q 版像素 AI 娘定岗与外貌特征锁定）、`references/tutorial-storyboard-spec.md`（去 PPT 化原则、12 站 4 大区词卡收集、P01 群像开场、P02 工资单对比、7 张真实截图小窗与结尾纯画面快闪）。
- **同步升级 `SKILL.md`**：正式纳入 V2.2 四大核心铁律并指向对应参考文档。
- **内置 16 张 Q 版像素 AI 娘透明 RGBA 素材**：打包进 `assets/ai_girls_sprites/`（DeepSeek 娘 8 张 + 其余 7 位配角娘 8 张），开箱即可接入渲染管线。

## V2.4.0（10 分钟 AI 私厨实战深度复盘：三道门禁、自动化探针契约与双边协作铁律）
- **融合升级 v2.3 → V2.4 红线（`SKILL.md`）**：不另起一套，直接将 v2.3 的 6 条红线升级整合为 V2.4 统一规范，彻底删除旧版易诱发代码贴图与狂晃的措辞（“代码贴旋转眼”“左右狂转”），明确**美术与代码分工红线**、**舞台守恒与外科手术修改**、**举一反三全片扫描**。
- **重构“验真”第一性原理（`references/qc-and-repair.md`）**：明确验真必须面向**最终渲染像素与观众视角**，新增 **Gate 0 / Gate 1（含“跳过即担责”）/ Gate 2（含产物状态机）检查表**、**观众视角五项否决清单**与**补丁 vs 重做判定表**。
- **确立第一层硬性自动化检查契约**：定义 4 项阻断级脚本验收标准——① 字幕对稿差分与词级时间戳误差（`≤0.3s`）；② 嘴型像素活性 + **与音频 RMS 包络相关性** + 声明动态元素 ROI 帧间活性；③ 转场/动作节点独立音效峰值校验；④ 规格校验与 `MANIFEST.json` 自动生成。
- **沉淀双边协作与异步通信四条铁律**：只认刷新验证过的服务器记录；生成中不追消息不打断；汇报前先逐帧核实不替制作方背书；审片方只审片不越位替制作方拼预览图。

## V2.4.1（PC 端封面比例永久锁定 4:3）
- 在 `SKILL.md`（V2.4 第 6 条）与 `references/qc-and-repair.md`（§5.2 规格一致性门禁）中永久锁定：**以后所有 PC 端封面一律输出 `4:3`（`1600×1200`，不再出 16:9），手机端保持 `3:4`（`1080×1440`）**。

## V2.4.2（P0 止血 + 动效语法 + 角色硬锁 + 逐缝交接 + 三层音效）

> 本次为纯规则文档与检查表升级：**不动 Gate 0/1/2 主体结构、不动嘴型/音效/字幕三个自动化探针脚本、不搬入任何 Remotion/外部代码**；全部像素与时间口径统一为 **1080p 等效像素 + 秒数**。

## 新增与修订（P0 × 8 + P1-1 + P1-3 + 验收边界）

- **P0-1 清除骗检测写法**（`references/motion-and-render.md` §3.5）：删除 `evalCamera` 每 `5–6s` 交替 `1.00↔1.11` 推拉防 4s 静止告警的旧写法；长口播真实内容推进频率收紧至每 **`2–3s`**；限定 Ken Burns（`1.00→1.06`）仅用于 `≤3.0s` 的真实截图/B-roll 小窗，严禁用于主舞台兜底。
- **P0-2 动作节奏审计**（`references/qc-and-repair.md` §5.2.1、`SKILL.md` V2.4.2 §1）：新增第 5 项人工审计硬门禁——定格/无实质变化 `>3.0s`、慢漂移兜底、单次移动 `>1.4s`、纯滚动 `>2.0s` 判 **STOP 阻断**；长停顿 `2.0s–3.0s`、无阅读停顿连续运动 `>3.0s` 判 **WARN 警告**。
- **P0-3 可读性审计**（`references/qc-and-repair.md` §5.2.1、`references/motion-and-render.md` §3 模式 C）：新增第 6 项人工审计硬门禁——单帧 `≥8` 文本框且 `<45%` 文字面积达 **1080p 等效 `≥24px`** 并持续 `>3.0s` 判 **STOP 阻断**；切图前必问“观众这几秒需不需要读这些字”。
- **P0-4 自查三问 + UNKNOWN 诚实原则**（`references/qc-and-repair.md` §5.1 / §5.2.1 / §5.3）：Gate 2 与每拍开渲前必答静音可懂性、名词数字可见可读、对象交接链三问；凡未实测项一律标 `UNKNOWN`，严禁猜通过。
- **P0-5 动效语法 6 条硬规则**（`references/motion-and-render.md` §3.1、`references/character-motion-spec.md` §1 & §5.1）：固化禁线性缓动、复合入场（2–3 属性）、错峰 `0.10s–0.20s`、2× 快退场、分层落定（UI 容器/大字/词卡无过冲 `settle`，角色表演与 KPI 数字保留弹簧过冲）、快动停稳节拍（HIT → Hold `0.85s–1.65s` → Build）。
- **P0-6 角色一致性硬锁协议**（`references/ai-girls-cast.md`、`references/motion-and-render.md` §3.6）：固化「主锚图必传 + 结构化身份卡 + 提示词全文重复 `≥3` 个独特视觉标识符 + 单帧同框 `≤4–5` 位 + 防走样 STOP 排查表」。
- **P0-7 真实素材优先与语义分段**（`references/tutorial-storyboard-spec.md` §1.5、`SKILL.md` Director Gate）：按口播语义切拍（禁机械切行）、每拍先写可见视觉任务、真素材优先（禁画假 UI）、演绎深度拉齐且呈现手法轮换。
- **P0-8 面向执行者的写作准则**：通篇以阈值表、决策表、STOP 阻断条替代冗长散文。
- **P1-1 逐缝交接表与接缝 `±0.5s` 抽帧**（`references/tutorial-storyboard-spec.md` §2.5、`references/qc-and-repair.md` §5.1）：同章禁淡入淡出/PPT 擦除，分镜必填逐缝交接表，Gate 2 核查接缝前后 `±0.5s`。
- **P1-3 三层音效 + 提前落点 + 全片限量**（`references/motion-and-render.md` §4、`references/qc-and-repair.md` §5.2）：明确音乐床/转场冲击/触感细节三层；入场音效比视觉落点提前 `0.01s–0.02s`（快切重击 `0.07s–0.10s`）；`ding_ok` 与聚集/滚动类高辨识 SFX 全片各限 `1–2` 处。
- **钩子与封面验收边界**（`SKILL.md` Gate 0/1 & V2.1 §5、`references/qc-and-repair.md` §2.5）：`afeng-video` 仅保留口播钩子 3 行验收与封面标题 3 行验收，完整创作方法论归 `afeng-growth`。

## V2.4.3（视觉风格解耦：正式取消新丑风默认锁定，联动 `motion-studio`）
- **解除 `SOFT_ROUNDED_CARD_STYLE` 静态拦截**（`scripts/scene-lint.mjs`、`scripts/tests/afeng-video.test.mjs`）：不再对 `border-radius: 14px–32px` 的卡片/面板发出“稀释新粗野主义”警告，允许液态玻璃、圆角现代卡片与极简排版。
- **解耦文档与默认配置**（`SKILL.md`、`README.md`、`references/afeng-profile.md`、`references/motion-and-render.md`、`scripts/timeline.mjs`、`assets/templates/timeline.template.json`、`assets/templates/teardown-report.template.md`）：默认 `profile` 改为 `afeng-v2-flexible`，不再锁定 `0px` 粗黑框硬投影；支持按选题自由选择现代风格或联动 `motion-studio` `--dna auto`，同时保留 `assets/brand/neobrutalism-tokens.css` 与历史模板向后兼容。
- **新增并升级专属风格 `paper-desk-editorial`（暖纸拼贴手账·品牌点睛）**：融合暖奶油 `48px` 网格底（`#FBF6EE`）、圆角 `22px` 粗墨边偏置阴影拼贴白卡、杏/粉/青多色斜贴胶囊、左下角极简声波胶囊（`voiceWaveBars`）与高对比深炭色高亮字幕条，默认品牌主色 `#E0763E` 一变量可换。
- **吸收 `video-shotcraft` 与 `lemo-opuscar` 架构精华（零 Remotion/二进制膨胀）**：在 `motion-archetypes.js` 新增 9 组纯确定性物理/样条/发牌原语（`velocityAt`、`lagged`、`dampedSettle`、`handheld`、`docParkAndDeal`、`mulberry`、`monotone`、`track`、`envelope`）；沉淀 12 张高频镜头配方卡（`references/shot-recipes.md`）与 11 段式模块化 `STYLE.md` 风格系统（含 `paper-desk-editorial` 与 `sketchnote-handdrawn`）。
- **单仓打包联动 Skill `bundled-skills/motion-studio/`**：完整内置 `motion-studio` 15 个纯文本代码/文档/风格/样板文件（含 `showcase-preview.html` 与 `paper-desk-editorial-demo.html`），支持新机器 clone 后一键同步双 Skill，不提交大体积 MP4/WAV 产物。

## V2.4.4（四引擎协同路由：完整接入 `video-shotcraft` 124 镜头卡 & `lemo-opuscar` 99 纯代码风格库）
- **大盘浅克隆管理脚本（`scripts/external-engines.mjs`）**：提供 `setup` / `update` / `status` / `build-index` / `search` 命令，将完整上游原仓按 `--depth 1` 挂载到大空间盘（Windows 默认 `D:\AI\external-skills\`）而不撑爆 C 盘或主 Skill 仓库；本机路径写 `.external-engines.local.json`（已加 `.gitignore`）。
- **全量轻量路由索引（`assets/external-engines-index.json`）**：随仓跟踪全部 **124 张 `video-shotcraft` 镜头配方卡 + 99 套 `lemo-opuscar` 纯代码 `STYLE.md`** 元数据（约百 KB 纯文本），支持中英文检索直达本机源码/Demo 绝对路径。
- **四引擎路由闭环（`SKILL.md`、`README.md`、`scripts/tests/external-engines.test.mjs`）**：确立 `afeng-video` 总控（配音/字幕/QC/封面）+ `motion-studio`（日常暖纸拼贴与即梦双轨）+ `video-shotcraft`（特效与 Remotion）+ `lemo-opuscar`（99 套纯代码风格库）的分工协同流，并配套单元测试与 `MANIFEST.json` 同步升级。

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

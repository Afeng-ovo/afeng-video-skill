# 方案一｜一只阿风「正版立绘垫绿幕 + 图生视频 (I2V)」实操提示词库

> **核心原则**：在 Google Flow (Veo) / 可灵 / 即梦 中**必须上传 `01_greenscreen_inputs/` 里的绿幕图作为首帧（First Frame / Image-to-Video）**，绝不要纯文本生图/生视频，否则模型会自动把 4 头身死鱼眼少年拉成 7 头身微笑青年。

---

## 动作 1｜指镜头/指字开场（首帧用 `p1_greenscreen_16x9.png`）
- **英文提示词（Google Flow / Veo 推荐）**：
  `2D Japanese flat cel-shaded anime animation, strictly preserving the exact chibi 4-head-tall teenage boy, round short face, messy sandy-brown bangs, flat horizontal deadpan dead-fish eyes, white shirt, dark grey tie, and grey sweater vest from the first frame. Static locked front camera, solid pure chroma-key green screen background (#00FF00) with zero background objects or shadows. The boy gently bounces in place, blinks his deadpan eyes once naturally, speaks calmly with subtle mouth movement, and briskly raises his pointing finger slightly higher with light hair bounce. Clean thin crisp dark ink outlines, no camera movement, no text.`
- **中文提示词（可灵 / 即梦 推荐）**：
  `严格保持首帧原图中的 4 头身 Q 版少年比例、圆短脸、浅棕齐刘海、平直无高光死鱼眼、白衬衫灰毛衣背心和 2D 平涂细黑线画风完全不变。固定正视角机位，纯绿幕背景（#00FF00）无任何杂物和阴影。少年原地轻微呼吸起伏，自然眨一下死鱼眼，微微张嘴说话，右手食指轻快抬起向前点一下，头发随动作轻微晃动。干净流畅的 2D 日漫平涂动画，无文字、无镜头推拉。`

---

## 动作 2｜正脸趴框直面抛钩子（首帧用 `p21_greenscreen_16x9.png`）
- **英文提示词**：
  `2D Japanese flat cel-shaded anime animation strictly matching the first frame chibi 4-head-tall boy with messy sandy-brown hair and flat deadpan dead-fish eyes resting on his folded arms. Static locked front camera, solid pure green screen background (#00FF00). He blinks slowly with a deadpan tired expression, slightly tilts his head to one side while talking naturally, subtle shoulder breathing and tiny hair sway. Keep exact original character proportions and thin dark outlines, no text, no camera motion.`
- **中文提示词**：
  `严格保持首帧中正脸趴在手臂上的 4 头身死鱼眼少年形象与 2D 平涂画风不变。固定机位，纯绿幕背景（#00FF00）。少年保持无语淡定的死鱼眼，缓慢眨眼一次，说话时头部轻微向一侧歪一下并轻点下巴，双肩随呼吸微动、刘海轻微弹动。`

---

## 动作 3｜招手打招呼 / 抛出话题（首帧用 `p8_greenscreen_16x9.png`）
- **英文提示词**：
  `2D Japanese flat cel-shaded anime animation strictly preserving the exact chibi 4-head-tall boy and deadpan dead-fish eyes from the first frame. Static camera, solid pure green screen (#00FF00). He gives a casual relaxed small wave with his raised hand, blinks naturally once, slightly nods while speaking calmly. Clean flat cel shading, zero distortion, no text.`
- **中文提示词**：
  `严格保持首帧 4 头身死鱼眼少年与 2D 平涂画风不变。固定机位，纯绿幕背景（#00FF00）。少年抬起的左手轻松摆动两下打招呼，自然眨眼一次，边说边轻微点头。`

---

## 动作 4｜抱头崩溃高光（首帧用 `p18_greenscreen_16x9.png`）
- **英文提示词**：
  `2D Japanese flat cel-shaded anime animation strictly preserving the exact chibi 4-head-tall boy from the first frame. Static camera, solid pure green screen (#00FF00). He shakes his head rapidly in exasperation with both hands gripping his messy hair, shoulders trembling slightly in comedic anime panic, clean crisp outlines, no text.`
- **中文提示词**：
  `严格保持首帧 4 头身少年与 2D 平涂线条画风不变。固定机位，纯绿幕背景（#00FF00）。少年双手抓着头发崩溃地左右轻晃脑袋，双肩微微发抖，呈现搞笑动漫式抓狂感。`

---

## 抽帧接入工作流（两行命令搞定）
1. 把生成好的 4 秒绿幕 MP4 下载到本地，运行去绿幕抽帧脚本：
   ```bash
   python3 03_greenscreen_to_seq.py extract --video flow_p1.mp4 --out-dir ./assets/afeng_clips/p1_point --fps 15
   ```
2. 在你的场景 HTML 中直接调用 `AfengStage.updateFrameSeq(imgEl, '../afeng_clips/p1_point', 60, 15, t, 'loop')` 即可叠在紫蓝放射光或任何 0px 新粗野主义舞台上！

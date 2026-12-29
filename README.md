# video-animation（阿风口播动画技能 · v3.0）

用网页代码逐帧渲染口播动画，内置 **4 套画面风格 + 立体桌面场景 + 23 个 CC0 音效**，并集成 **Windows / Edge 适配**与**「一只阿风」文字稿 → 豆包 TTS 2.0 配音 → 3 嘴型个人 IP → 强制对齐字幕 → 4:3 成片**一条龙流水线。

## 核心特性

- **4 套开箱风格**：`I-新纸剪报`、`G-浅灰展台`、`D-蓝白立体纸`、`H-白底圆角卡片`，另含 Three.js 立体桌面物理台面（`assets/kit/样例-三维/`）。
- **个人 IP 与声画同步**（`references/ip-voice-flow.md`）：
  - `scripts/tts.mjs`：豆包语音合成 2.0（`--engine volc --role afeng`，自动 `-16 LUFS` 归一 + 30fps 口型包络 `rms.json` + Whisper 词级时间戳）。
  - `scripts/subtitle_align.py`：定稿文字稿强制对齐（零同音错字，自动按语义句界与起句词断句），输出 `subs.json` 与 `.srt`。
  - `assets/kit/ip.js`：左下角阿风 3 嘴型（`assets/ip/` 15 姿势 × 3 嘴型，2D/卡片自动无框立绘、3D 台面自动圆框徽章，支持全屏自动退场与高亮胶囊字幕）。
  - `scripts/mix_audio.py`：人声与 `sfx.py` 无压缩混音。
  - `scripts/make_bundle.py`：一键校验成片解码、核验 4:3 / 3:4 双版封面并打包发布全包 ZIP。
- **Windows / macOS 跨平台**：`环境.mjs` 自动回退至 Microsoft Edge；配套跨平台 `scripts/preview.py` 与 `assets/kit/抽帧.py`。

## 快速安装

```bash
npm install
```

环境依赖：Node.js 22+、`ffmpeg`、Python 3.9+（`Pillow`、`numpy`，字幕对齐需 `faster-whisper`）、Chrome 或 Microsoft Edge、思源黑体（Noto Sans SC）。使用豆包配音前设置环境变量 `VOLC_TTS_API_KEY`。

完整使用指南见 [SKILL.md](SKILL.md) 与 [references/ip-voice-flow.md](references/ip-voice-flow.md)。

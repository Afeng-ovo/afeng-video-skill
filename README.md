# afeng-video（「一只阿风」视频与程序化 MG 工作流 Skill）

跨电脑可移植的「一只阿风」单人 AI 视频自动化工作流：支持 **口播起稿 → 火山引擎豆包 TTS 2.0 配音 + Faster-Whisper 词级对齐 → Edge CDP 确定性渲染（多风格解耦，可联动 `motion-studio` + 死鱼眼多姿态立绘）→ 客观静止门禁 → 中文语义分词字幕压制 → 故事感双封面与抖音打包**。

---

## 新电脑 3 步安装与接续创作

### 1. 拉取仓库到本机 Agent Skill 发现目录
```bash
# Antigravity 全局 Skill 目录（macOS / Linux 为 ~/.gemini/config/skills/afeng-video）
git clone <你的仓库URL> "$HOME/.gemini/config/skills/afeng-video"
```
> 以后任一电脑改进过 Skill 并 `git push` 后，另一台电脑进入该目录执行 `git pull` 即可同步最新版本。

#### 同步联动动效 Skill（`motion-studio`）
本仓库已在 `bundled-skills/motion-studio/` 内置配套动效库，新机器 `clone` / `pull` 后同步到同级全局 Skill 目录即可双 Skill 联动：
- **Windows PowerShell**：
  ```powershell
  Copy-Item -Recurse -Force "$HOME\.gemini\config\skills\afeng-video\bundled-skills\motion-studio" "$HOME\.gemini\config\skills\motion-studio"
  ```
- **macOS / Linux**：
  ```bash
  cp -R "$HOME/.gemini/config/skills/afeng-video/bundled-skills/motion-studio" "$HOME/.gemini/config/skills/motion-studio"
  ```

#### 一键挂载全量外部引擎（`video-shotcraft` 124 卡 + `lemo-opuscar` 99 风格，默认装在大空间 D 盘不占 C 盘）
```powershell
node "$HOME\.gemini\config\skills\afeng-video\scripts\external-engines.mjs" setup --dir "D:\AI\external-skills"
```
> 仅写入本机 `.external-engines.local.json`（已 gitignore，不污染仓库），`status` / `search` 可跨引擎直查全部 223 个镜头与风格并输出绝对源码路径。

### 2. 安装本机基础依赖
- **Node.js**（`>= 20`，用于全部自动化脚本与 `Intl.Segmenter` 中文分词）
- **FFmpeg / FFprobe**（加入系统 `PATH`）
- **Microsoft Edge 或 Google Chrome**（headless CDP 确定性渲染，可通过 `AFENG_EDGE_PATH` 自定义路径）
- **Python 3.10+ + `faster-whisper`**（用于词级口型与字幕时间轴对齐）：
  ```bash
  pip install faster-whisper
  ```

### 3. 配置火山引擎豆包语音合成 2.0 环境变量（密钥绝不进仓库）
- **Windows PowerShell（持久化写入用户环境变量）**：
  ```powershell
  [Environment]::SetEnvironmentVariable('VOLC_TTS_API_KEY', '你的真实API_Key', 'User')
  ```
- **macOS / Linux**：
  ```bash
  export VOLC_TTS_API_KEY="你的真实API_Key"
  ```

### 4. 运行自检与单元测试
```bash
node scripts/preflight.mjs
node --test scripts/tests/afeng-video.test.mjs
```

---

## 目录说明

- `SKILL.md`：3-Gate 主工作流与 CLI 速查
- `bundled-skills/motion-studio/`：同仓打包的联动动效 Skill（15 个纯文本核心文件：51 套即梦动效目录、12 组确定性 JS 原语与物理/样条引擎、12 张高频电影感镜头配方卡、11 段式模块化 `STYLE.md` 风格库、暖纸拼贴 `paper-desk-editorial` 套件与双 HTML 样板）
- `references/`：阿风 IP 规范、动效渲染协议、质检与返修手册
- `assets/afeng_library/`：阿风主参考图（`ip-turnaround-01.jpg`）、`p1–p21` 三态口型透明立绘、`pose-rig.json` 面部锚点表
- `assets/stage-shell/`：确定性动画引擎 `stage-shell.js` 与舞台布局样式（历史 `neobrutalism-tokens.css` 仅作兼容保留）
- `assets/external-engines-index.json`：`video-shotcraft`（124 镜头卡）与 `lemo-opuscar`（99 纯代码风格）全量轻量路由索引
- `assets/sfx/`：UI 动效音与 Lo-fi BGM
- `scripts/`：配音、抠图三嘴型生成、分镜门禁、Edge CDP 渲染、QC、字幕压制、外部引擎挂载检索（`external-engines.mjs`）与打包脚本

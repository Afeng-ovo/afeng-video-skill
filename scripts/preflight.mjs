#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 环境实探：真实探测 ffmpeg、ffprobe、yt-dlp、Edge、IndexTTS 2.0、faster-whisper 与阿风角色素材。
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';

const execFileAsync = promisify(execFile);
const SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_PATHS = Object.freeze({
  indexTtsRoot: 'D:\\AI\\index-tts',
  indexTtsPython: 'D:\\AI\\index-tts\\.venv\\Scripts\\python.exe',
  indexTtsRefWav: 'D:\\AI\\index-tts\\examples\\afeng_lanye_opening.wav',
  indexTtsUrl: 'http://127.0.0.1:7860/',
  edgeCandidates: [
    process.env.AFENG_EDGE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean),
  afengTurnaround: 'C:\\Users\\风\\.gemini\\antigravity\\scratch\\deepseek-harness-mg\\03_视觉设计\\角色素材\\ip-turnaround-01.jpg',
  afengLipSpritesDir: 'C:\\Users\\风\\.gemini\\antigravity\\scratch\\deepseek-harness-mg\\03_视觉设计\\角色素材\\_lip_sprites',
  afengLibraryDir: path.join(SKILL_ROOT, 'assets', 'afeng_library'),
  sfxDir: path.join(SKILL_ROOT, 'assets', 'sfx'),
});

async function pathExists(p) {
  try {
    await fs.stat(p);
    return true;
  } catch {
    return false;
  }
}

async function probeCmd(command, args, timeout = 8000) {
  try {
    const {stdout, stderr} = await execFileAsync(command, args, {timeout, windowsHide: true, maxBuffer: 65536});
    const firstLine = String(stdout || stderr).split(/\r?\n/).find(Boolean) || 'ok';
    return {available: true, version: firstLine.trim()};
  } catch (e) {
    return {available: false, code: e.code || 'PROBE_FAILED'};
  }
}

async function probeEdge() {
  for (const candidate of DEFAULT_PATHS.edgeCandidates) {
    if (await pathExists(candidate)) {
      return {available: true, path: candidate};
    }
  }
  return {available: false, path: null, checked: DEFAULT_PATHS.edgeCandidates};
}

async function probeIndexTts(url) {
  const rootExists = await pathExists(DEFAULT_PATHS.indexTtsRoot);
  const pythonExists = await pathExists(DEFAULT_PATHS.indexTtsPython);
  const refVoiceExists = await pathExists(DEFAULT_PATHS.indexTtsRefWav);
  const hfCacheDir = path.join(DEFAULT_PATHS.indexTtsRoot, 'checkpoints', 'hf_cache');
  const hfCacheExists = await pathExists(hfCacheDir);
  let serverReachable = false;
  let httpStatus = null;
  try {
    const res = await fetch(url, {method: 'GET', signal: AbortSignal.timeout(1500)});
    httpStatus = res.status;
    serverReachable = res.ok;
    await res.body?.cancel();
  } catch {
    serverReachable = false;
  }
  return {
    installed: rootExists && pythonExists,
    rootExists,
    pythonPath: pythonExists ? DEFAULT_PATHS.indexTtsPython : null,
    refVoiceExists,
    refVoicePath: DEFAULT_PATHS.indexTtsRefWav,
    hfCacheExists,
    hfCacheDir,
    offlineLaunchEnv: {
      HF_HUB_OFFLINE: '1',
      TRANSFORMERS_OFFLINE: '1',
      HF_HUB_CACHE: hfCacheDir,
      note: 'Do NOT set HF_HOME when launching IndexTTS offline.',
    },
    serverReachable,
    httpStatus,
    url,
  };
}

async function probeFasterWhisper() {
  const candidates = [
    {label: 'system-python', bin: 'python'},
    {label: 'indextts-venv', bin: DEFAULT_PATHS.indexTtsPython},
  ];
  for (const c of candidates) {
    if (c.bin !== 'python' && !(await pathExists(c.bin))) continue;
    const res = await probeCmd(c.bin, ['-c', 'import faster_whisper; print("faster_whisper ready")'], 10000);
    if (res.available) {
      return {available: true, via: c.label, pythonPath: c.bin};
    }
  }
  return {available: false, via: null, pythonPath: null};
}

async function probeDiskSpace() {
  const drives = ['C:\\', 'D:\\'];
  const out = {};
  for (const drive of drives) {
    const key = drive[0];
    try {
      const st = await fs.statfs(drive);
      const bsize = Number(st.bsize) || 4096;
      const freeBytes = Number(st.bavail ?? st.bfree ?? 0) * bsize;
      const totalBytes = Number(st.blocks ?? 0) * bsize;
      out[key] = {
        drive,
        available: true,
        freeGb: +(freeBytes / (1024 ** 3)).toFixed(2),
        totalGb: +(totalBytes / (1024 ** 3)).toFixed(2),
      };
    } catch {
      out[key] = {drive, available: false, freeGb: null, totalGb: null};
    }
  }
  return out;
}

async function probeAfengAssets() {
  const turnaroundExists = await pathExists(DEFAULT_PATHS.afengTurnaround);
  const lipDirExists = await pathExists(DEFAULT_PATHS.afengLipSpritesDir);
  let lipSprites = [];
  if (lipDirExists) {
    try {
      lipSprites = (await fs.readdir(DEFAULT_PATHS.afengLipSpritesDir)).filter(f => /\.(png|webp)$/i.test(f)).sort();
    } catch {
      lipSprites = [];
    }
  }
  const libraryExists = await pathExists(DEFAULT_PATHS.afengLibraryDir);
  let librarySprites = [];
  if (libraryExists) {
    try {
      librarySprites = (await fs.readdir(DEFAULT_PATHS.afengLibraryDir)).filter(f => /\.(png|webp)$/i.test(f)).sort();
    } catch {
      librarySprites = [];
    }
  }
  const sfxExists = await pathExists(DEFAULT_PATHS.sfxDir);
  let sfxFiles = [];
  if (sfxExists) {
    try {
      sfxFiles = (await fs.readdir(DEFAULT_PATHS.sfxDir)).filter(f => /\.(wav|mp3|flac)$/i.test(f)).sort();
    } catch {
      sfxFiles = [];
    }
  }
  return {
    turnaroundExists,
    turnaroundPath: DEFAULT_PATHS.afengTurnaround,
    lipDirExists,
    lipSpritesDir: DEFAULT_PATHS.afengLipSpritesDir,
    lipSprites,
    libraryDir: DEFAULT_PATHS.afengLibraryDir,
    libraryExists,
    libraryCount: librarySprites.length,
    librarySprites,
    sfxDir: DEFAULT_PATHS.sfxDir,
    sfxExists,
    sfxFiles,
  };
}

export async function runPreflight({url = DEFAULT_PATHS.indexTtsUrl} = {}) {
  const [ffmpeg, ffprobe, ytdlp, edge, indexTts, fasterWhisper, afengAssets, disk] = await Promise.all([
    probeCmd('ffmpeg', ['-version']),
    probeCmd('ffprobe', ['-version']),
    probeCmd('yt-dlp', ['--version']),
    probeEdge(),
    probeIndexTts(url),
    probeFasterWhisper(),
    probeAfengAssets(),
    probeDiskSpace(),
  ]);

  const fallbacks = [];
  if (disk.C?.available && disk.C.freeGb < 15) {
    fallbacks.push(`C 盘剩余空间仅 ${disk.C.freeGb} GB (<15 GB 警戒线)；请将成片输出至 D 盘并设置 AFENG_TMP_DIR / TEMP=D:\\AI\\tmp，避免磁盘写满失败。`);
    const tmpEnv = String(process.env.AFENG_TMP_DIR || process.env.TEMP || process.env.TMP || '');
    if (/^[cC]:\\/.test(tmpEnv) || !process.env.AFENG_TMP_DIR) {
      fallbacks.push(`当前进程临时目录环境未切换至大空间盘（AFENG_TMP_DIR=${process.env.AFENG_TMP_DIR || '(unset)'}, TEMP=${process.env.TEMP || '(unset)'}），运行 Edge/FFmpeg 前务必设为 D:\\AI\\tmp。`);
    }
  }
  if (afengAssets.libraryCount < 27) {
    fallbacks.push(`永久多动作阿风库 (${DEFAULT_PATHS.afengLibraryDir}) 仅检测到 ${afengAssets.libraryCount}/27 张雪碧图；请先补齐 p1–p9 三态口型库。`);
  }
  if (afengAssets.sfxFiles.length < 7) {
    fallbacks.push(`内置音效/BGM 库 (${DEFAULT_PATHS.sfxDir}) 仅检测到 ${afengAssets.sfxFiles.length}/7 个音频；请核对 click_ui/ding_ok/pop_card/slam_warn/type_tick/whoosh_cam/lofi_bgm_loop。`);
  }
  if (!indexTts.serverReachable) {
    const cacheHint = indexTts.hfCacheExists
      ? `（离线启动需设 HF_HUB_OFFLINE=1, TRANSFORMERS_OFFLINE=1, HF_HUB_CACHE=${indexTts.hfCacheDir} 且不要设 HF_HOME）`
      : '';
    fallbacks.push(`IndexTTS WebUI (${url}) 当前未连通；若需本地合成请先在 ${DEFAULT_PATHS.indexTtsRoot} 启动 webui.py${cacheHint}，或改用外部/自备 WAV 传入 tts-voice.mjs --analyze。`);
  }
  if (!fasterWhisper.available) {
    fallbacks.push('本机未检测到 faster-whisper；S00 与配音对齐将按四级阶梯降级，或可按需在 Python 环境补装 faster-whisper。');
  }
  if (!ytdlp.available) {
    fallbacks.push('yt-dlp 不可用；参考视频请直接提供本地文件路径。');
  }
  if (!edge.available) {
    fallbacks.push('未找到 msedge.exe；可通过环境变量 AFENG_EDGE_PATH 指定浏览器路径。');
  }

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    runtime: {
      node: {available: true, version: process.version},
      disk,
      ffmpeg,
      ffprobe,
      ytdlp,
      edge,
      indexTts,
      fasterWhisper,
      afengAssets,
    },
    fallbacks,
    note: '探测仅代表命令/端口此刻状态，不代表已完成 1× 视听审看。',
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('用法: node scripts/preflight.mjs [--url http://127.0.0.1:7860/]');
    return;
  }
  let url = DEFAULT_PATHS.indexTtsUrl;
  const idx = args.indexOf('--url');
  if (idx >= 0 && args[idx + 1]) url = args[idx + 1];
  const result = await runPreflight({url});
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'PREFLIGHT_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

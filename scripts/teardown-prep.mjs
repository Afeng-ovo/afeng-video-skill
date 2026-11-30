#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// S00 参考视频预处理：锁定 ffprobe 真实时长、抽取场景与步长关键帧、剥离 16kHz 音轨、按需接 yt-dlp 与本地 ASR。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const TEARDOWN_DEFAULTS = Object.freeze({
  interval: 2.0,
  scene: 0.35,
  maxFrames: 36,
  audioOnly: false,
  skipAsr: false,
});

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi']);
const SUB_EXTS = ['.srt', '.vtt', '.ass'];

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

function parseBoolFlag(raw, name) {
  if (raw === undefined || raw === true) return true;
  if (raw === false) return false;
  const v = String(raw).trim().toLowerCase();
  if (v === 'true' || v === '1' || v === 'yes') return true;
  if (v === 'false' || v === '0' || v === 'no') return false;
  throw makeError('ARGUMENT', `--${name} 必须为 true 或 false（收到：${raw}）`);
}

function parseNumFlag(raw, name, {min = 0, max = Infinity, integer = false} = {}) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw makeError('ARGUMENT', `--${name} 参数值无效：${raw}`);
  }
  return n;
}

export function parseArgs(argv) {
  const opts = {
    interval: TEARDOWN_DEFAULTS.interval,
    scene: TEARDOWN_DEFAULTS.scene,
    maxFrames: TEARDOWN_DEFAULTS.maxFrames,
    audioOnly: TEARDOWN_DEFAULTS.audioOnly,
    skipAsr: TEARDOWN_DEFAULTS.skipAsr,
    help: false,
  };
  const takeValue = (i, flag) => {
    const val = argv[i + 1];
    if (val === undefined || val.startsWith('--')) throw makeError('ARGUMENT', `${flag} 缺少参数值`);
    return val;
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--help' || tok === '-h') {
      opts.help = true;
      return opts;
    }
    if (!tok.startsWith('--')) throw makeError('ARGUMENT', `无法识别的位置参数：${tok}`);
    const eqIdx = tok.indexOf('=');
    const key = eqIdx >= 0 ? tok.slice(2, eqIdx) : tok.slice(2);
    const inlineVal = eqIdx >= 0 ? tok.slice(eqIdx + 1) : undefined;
    switch (key) {
      case 'input':
        opts.input = inlineVal !== undefined ? inlineVal : takeValue(i++, tok);
        break;
      case 'out':
        opts.out = inlineVal !== undefined ? inlineVal : takeValue(i++, tok);
        break;
      case 'interval':
        opts.interval = parseNumFlag(inlineVal !== undefined ? inlineVal : takeValue(i++, tok), 'interval', {min: 0.2, max: 600});
        break;
      case 'scene':
        opts.scene = parseNumFlag(inlineVal !== undefined ? inlineVal : takeValue(i++, tok), 'scene', {min: 0.05, max: 0.99});
        break;
      case 'max-frames':
        opts.maxFrames = parseNumFlag(inlineVal !== undefined ? inlineVal : takeValue(i++, tok), 'max-frames', {min: 2, max: 200, integer: true});
        break;
      case 'audio-only': {
        if (inlineVal !== undefined) opts.audioOnly = parseBoolFlag(inlineVal, 'audio-only');
        else if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.audioOnly = parseBoolFlag(argv[++i], 'audio-only');
        else opts.audioOnly = true;
        break;
      }
      case 'skip-asr': {
        if (inlineVal !== undefined) opts.skipAsr = parseBoolFlag(inlineVal, 'skip-asr');
        else if (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.skipAsr = parseBoolFlag(argv[++i], 'skip-asr');
        else opts.skipAsr = true;
        break;
      }
      default:
        throw makeError('ARGUMENT', `不支持的选项：--${key}`);
    }
  }
  if (!opts.input) throw makeError('ARGUMENT', '必须提供 --input <本地视频路径或HTTP(S)链接>');
  if (!opts.out) throw makeError('ARGUMENT', '必须提供 --out <输出目录>');
  return opts;
}

export function usageText() {
  return [
    '用法：',
    '  node scripts/teardown-prep.mjs --input <本地视频或URL> --out <输出目录> [选项]',
    '',
    '选项：',
    '  --input <path|url>   必填，本地视频文件或 http(s) 视频链接',
    '  --out <dir>          必填，拆解预处理产物输出目录',
    '  --interval <sec>     兜底抽帧最大间隔秒数（默认 2）',
    '  --scene <0.05-0.99>  场景切换检测阈值（默认 0.35）',
    '  --max-frames <n>     最多保留关键帧数（默认 36）',
    '  --audio-only [bool]  仅提取音轨和元数据，跳过抽帧（默认 false）',
    '  --skip-asr [bool]    跳过本地 ASR 自动检测（默认 false）',
    '  --help, -h           显示本帮助',
  ].join('\n');
}

export function classifyInput(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) throw makeError('INPUT_EMPTY', '输入路径或链接不能为空。');
  if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith('\\\\')) {
    return {kind: 'local', value: path.resolve(trimmed)};
  }
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):\/\//);
  if (schemeMatch) {
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw makeError('INPUT_URL', `无效的视频链接：${trimmed}`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw makeError('UNSUPPORTED_SCHEME', `仅支持 http:// 或 https:// 链接（不支持 ${parsed.protocol}）。`);
    }
    if (parsed.username || parsed.password) {
      throw makeError('URL_CREDENTIALS', '链接不得包含用户名或密码凭据。');
    }
    return {kind: 'url', value: parsed.toString()};
  }
  return {kind: 'local', value: path.resolve(trimmed)};
}

function runCmd(cmd, args, {timeout = 120000, maxBuffer = 32 * 1024 * 1024} = {}) {
  return spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout,
    maxBuffer,
    windowsHide: true,
  });
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => h.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(h.digest('hex')));
  });
}

function parseFrameRate(rateStr) {
  if (!rateStr || rateStr === '0/0') return null;
  const parts = String(rateStr).split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) return round(num / den, 3);
  }
  const single = Number(rateStr);
  return Number.isFinite(single) && single > 0 ? round(single, 3) : null;
}

export async function resolveInput(rawInput, outDir) {
  const classified = classifyInput(rawInput);
  if (classified.kind === 'local') {
    let stat;
    try {
      stat = await fsp.stat(classified.value);
    } catch (err) {
      if (err.code === 'ENOENT') throw makeError('INPUT_NOT_FOUND', `找不到本地视频文件：${classified.value}`);
      throw err;
    }
    if (!stat.isFile()) throw makeError('INPUT_NOT_FILE', `输入路径不是文件：${classified.value}`);

    const parsed = path.parse(classified.value);
    const siblingSubtitles = [];
    for (const ext of SUB_EXTS) {
      const candidate = path.join(parsed.dir, `${parsed.name}${ext}`);
      try {
        const s = await fsp.stat(candidate);
        if (s.isFile()) siblingSubtitles.push(candidate);
      } catch (e) {
        if (e.code !== 'ENOENT') throw e;
      }
    }
    const hasSrt = siblingSubtitles.some(p => p.toLowerCase().endsWith('.srt'));
    return {
      sourceType: 'local',
      input: rawInput,
      videoPath: classified.value,
      subtitles: siblingSubtitles,
      transcriptTierHint: hasSrt ? 'tier1-local-sub' : null,
      notes: [],
    };
  }

  const sourceDir = path.join(outDir, 'source');
  await fsp.mkdir(sourceDir, {recursive: true});
  const outTemplate = path.join(sourceDir, 'video.%(ext)s');
  const ytdlpArgs = [
    '--no-playlist',
    '--write-subs',
    '--write-auto-subs',
    '--sub-langs',
    'zh-Hans,zh-CN,zh,en',
    '--convert-subs',
    'srt',
    '--merge-output-format',
    'mp4',
    '-o',
    outTemplate,
    classified.value,
  ];
  const res = runCmd('yt-dlp', ytdlpArgs, {timeout: 300000});
  if (res.error) {
    throw makeError('YTDLP_MISSING', `无法执行 yt-dlp（${res.error.message}），请改用本地视频文件路径。`);
  }
  if (res.status !== 0) {
    const tail = String(res.stderr || res.stdout || '').split(/\r?\n/).filter(Boolean).slice(-4).join(' | ');
    throw makeError('YTDLP_FAILED', `yt-dlp 下载或解析失败（常见原因：平台登录墙、反爬或地区限制）。建议先手动保存视频到本地，再传本地路径重试。详情：${tail}`);
  }

  const entries = await fsp.readdir(sourceDir);
  const videoFiles = entries.filter(name => VIDEO_EXTS.has(path.extname(name).toLowerCase())).sort();
  if (!videoFiles.length) {
    throw makeError('YTDLP_NO_VIDEO', `yt-dlp 执行完成但未在 ${sourceDir} 找到可用视频文件，请改用本地视频路径。`);
  }
  const subtitles = entries
    .filter(name => SUB_EXTS.includes(path.extname(name).toLowerCase()))
    .sort()
    .map(name => path.join(sourceDir, name));

  return {
    sourceType: 'url',
    input: classified.value,
    videoPath: path.join(sourceDir, videoFiles[0]),
    subtitles,
    transcriptTierHint: subtitles.length ? 'tier1-platform-sub' : null,
    notes: subtitles.length ? [`yt-dlp 已提取平台字幕 ${subtitles.length} 份`] : ['yt-dlp 未获取到平台字幕，将尝试本地 ASR 或降级为多模态/硬字幕识别'],
  };
}

export async function probeMedia(videoPath) {
  const res = runCmd('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', videoPath], {timeout: 30000});
  if (res.error) throw makeError('FFPROBE_MISSING', `无法执行 ffprobe：${res.error.message}`);
  if (res.status !== 0) {
    throw makeError('FFPROBE_FAILED', `ffprobe 解析媒体失败：${String(res.stderr || '').trim()}`);
  }
  let data;
  try {
    data = JSON.parse(res.stdout);
  } catch {
    throw makeError('FFPROBE_PARSE', 'ffprobe 返回了无法解析的 JSON。');
  }
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const videoStream = streams.find(s => s.codec_type === 'video');
  const audioStream = streams.find(s => s.codec_type === 'audio');
  if (!videoStream) throw makeError('NO_VIDEO_STREAM', `文件中未检测到视频流：${videoPath}`);

  const rawDuration = Number(data.format?.duration ?? videoStream.duration);
  if (!Number.isFinite(rawDuration) || rawDuration <= 0) {
    throw makeError('INVALID_DURATION', `无法从 ffprobe 读取有效视频时长：${videoPath}`);
  }
  const stat = await fsp.stat(videoPath);
  const sha256 = await sha256File(videoPath);

  return {
    durationSec: round(rawDuration, 3),
    width: Number(videoStream.width) || null,
    height: Number(videoStream.height) || null,
    fps: parseFrameRate(videoStream.avg_frame_rate) || parseFrameRate(videoStream.r_frame_rate),
    videoCodec: videoStream.codec_name || null,
    hasVideo: true,
    hasAudio: Boolean(audioStream),
    audioCodec: audioStream?.codec_name || null,
    sizeBytes: stat.size,
    sha256,
  };
}

export function extractAudio(videoPath, outDir, hasAudio) {
  if (!hasAudio) return null;
  const audioPath = path.join(outDir, 'audio.wav');
  const res = runCmd('ffmpeg', ['-y', '-hide_banner', '-v', 'error', '-i', videoPath, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', audioPath], {timeout: 180000});
  if (res.error) throw makeError('FFMPEG_MISSING', `无法执行 ffmpeg：${res.error.message}`);
  if (res.status !== 0) {
    throw makeError('AUDIO_EXTRACT_FAILED', `提取音轨失败：${String(res.stderr || '').trim()}`);
  }
  return audioPath;
}

export function selectFrameTimestamps(durationSec, sceneTimes, {interval = 2.0, maxFrames = 36} = {}) {
  const candidates = [];
  const push = (t, reason, priority) => {
    const clamped = round(Math.max(0, Math.min(Math.max(0, durationSec - 0.05), t)), 3);
    candidates.push({timeSec: clamped, reason, priority});
  };

  push(Math.min(0.2, durationSec / 2), 'start', 3);
  for (const st of sceneTimes) {
    if (Number.isFinite(st) && st > 0 && st < durationSec) push(st, 'scene', 2);
  }
  if (durationSec > 0.6) push(Math.max(0, durationSec - 0.3), 'end', 3);

  const effectiveInterval = durationSec / interval > maxFrames - 2
    ? Math.max(interval, durationSec / Math.max(1, maxFrames - 2))
    : interval;

  // Deduplicate anchors within 0.5s keeping higher priority
  const mergeNear = items => {
    const sorted = [...items].sort((a, b) => a.timeSec - b.timeSec || b.priority - a.priority);
    const out = [];
    for (const item of sorted) {
      const prev = out[out.length - 1];
      if (prev && Math.abs(item.timeSec - prev.timeSec) < 0.5) {
        if (item.priority > prev.priority) out[out.length - 1] = item;
      } else {
        out.push(item);
      }
    }
    return out;
  };

  const anchors = mergeNear(candidates);
  const filled = [...anchors];
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i].timeSec;
    const b = anchors[i + 1].timeSec;
    if (b - a > effectiveInterval) {
      const steps = Math.floor((b - a) / effectiveInterval);
      for (let k = 1; k <= steps; k++) {
        const t = a + (k * (b - a)) / (steps + 1);
        filled.push({timeSec: round(t, 3), reason: 'interval', priority: 1});
      }
    }
  }

  let merged = mergeNear(filled);
  if (merged.length > maxFrames) {
    // Always preserve start and end, keep highest-priority scene cuts first, then even spread
    const first = merged[0];
    const last = merged[merged.length - 1];
    const middle = merged.slice(1, -1);
    const scenes = middle.filter(m => m.reason === 'scene');
    const intervals = middle.filter(m => m.reason !== 'scene');
    const keep = [first];
    const room = maxFrames - 2;
    if (scenes.length >= room) {
      const stride = scenes.length / room;
      for (let i = 0; i < room; i++) keep.push(scenes[Math.floor(i * stride)]);
    } else {
      keep.push(...scenes);
      const rem = room - scenes.length;
      if (rem > 0 && intervals.length > 0) {
        const stride = intervals.length / rem;
        for (let i = 0; i < rem && Math.floor(i * stride) < intervals.length; i++) {
          keep.push(intervals[Math.floor(i * stride)]);
        }
      }
    }
    keep.push(last);
    merged = keep.sort((a, b) => a.timeSec - b.timeSec);
  }
  return merged.map(({timeSec, reason}) => ({timeSec, reason}));
}

export async function extractFrames(videoPath, outDir, durationSec, {interval, scene, maxFrames, audioOnly}) {
  if (audioOnly) {
    return {framesDir: null, frameCount: 0, framesIndexPath: null};
  }
  const framesDir = path.join(outDir, 'frames');
  await fsp.mkdir(framesDir, {recursive: true});

  const sceneRes = runCmd(
    'ffmpeg',
    ['-hide_banner', '-i', videoPath, '-vf', `select=gt(scene\\,${scene}),showinfo`, '-f', 'null', '-'],
    {timeout: 180000},
  );
  const sceneTimes = [];
  if (!sceneRes.error && sceneRes.status === 0) {
    const regex = /pts_time:([\d.]+)/g;
    let m;
    while ((m = regex.exec(String(sceneRes.stderr || ''))) !== null) {
      const t = Number(m[1]);
      if (Number.isFinite(t)) sceneTimes.push(t);
    }
  }

  const plan = selectFrameTimestamps(durationSec, sceneTimes, {interval, maxFrames});
  const framesIndex = [];
  for (let i = 0; i < plan.length; i++) {
    const {timeSec, reason} = plan[i];
    const seq = String(i + 1).padStart(3, '0');
    const secLabel = timeSec.toFixed(1).padStart(5, '0');
    const file = `frame_${seq}_${secLabel}s.jpg`;
    const targetPath = path.join(framesDir, file);
    const res = runCmd(
      'ffmpeg',
      ['-y', '-hide_banner', '-v', 'error', '-ss', String(timeSec), '-i', videoPath, '-frames:v', '1', '-vf', 'scale=min(960\\,iw):-2', '-q:v', '3', targetPath],
      {timeout: 30000},
    );
    if (res.error || res.status !== 0) {
      throw makeError('FRAME_EXTRACT_FAILED', `抽取第 ${i + 1} 帧（${timeSec}s）失败：${String(res.stderr || res.error?.message || '').trim()}`);
    }
    framesIndex.push({
      index: i + 1,
      timeSec,
      reason,
      file,
      path: targetPath,
    });
  }

  const framesIndexPath = path.join(outDir, 'frames-index.json');
  await fsp.writeFile(framesIndexPath, JSON.stringify({durationSec, count: framesIndex.length, frames: framesIndex}, null, 2) + '\n', 'utf8');
  return {framesDir, frameCount: framesIndex.length, framesIndexPath};
}

function formatSrtTime(sec) {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const ms = totalMs % 1000;
  const s = Math.floor(totalMs / 1000) % 60;
  const m = Math.floor(totalMs / 60000) % 60;
  const h = Math.floor(totalMs / 3600000);
  const pad = (v, n = 2) => String(v).padStart(n, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms, 3)}`;
}

export async function tryLocalAsr(audioPath, outDir, {hasAudio, skipAsr, existingSubtitles}) {
  if (!hasAudio) {
    return {
      asrAvailable: false,
      transcriptPath: null,
      subtitles: existingSubtitles,
      transcriptTier: existingSubtitles.length ? 'tier1-sub' : 'tier4-no-audio',
      note: '视频无音轨，跳过 ASR；请结合画面硬字幕或用户转述处理。',
    };
  }
  if (existingSubtitles.some(s => s.toLowerCase().endsWith('.srt'))) {
    return {
      asrAvailable: false,
      transcriptPath: null,
      subtitles: existingSubtitles,
      transcriptTier: 'tier1-sub',
      note: '已检测到现有 SRT 字幕，优先采用 Tier 1 字幕源。',
    };
  }
  if (skipAsr) {
    return {
      asrAvailable: false,
      transcriptPath: null,
      subtitles: existingSubtitles,
      transcriptTier: 'tier3-pending-multimodal-or-ocr',
      note: '已按 --skip-asr 跳过本地 ASR；请由宿主模型直接听辨 audio.wav 或识别帧内硬字幕（标注近似时间码）。',
    };
  }

  const pyProbe = runCmd('python', ['-c', 'import faster_whisper'], {timeout: 15000});
  if (!pyProbe.error && pyProbe.status === 0) {
    const transcriptPath = path.join(outDir, 'transcript.json');
    const srtPath = path.join(outDir, 'subtitles.srt');
    const pyScript = [
      'import json, sys',
      'from faster_whisper import WhisperModel',
      'audio_path, json_out, srt_out = sys.argv[1], sys.argv[2], sys.argv[3]',
      'model = WhisperModel("small", device="cpu", compute_type="int8")',
      'segments, info = model.transcribe(audio_path, vad_filter=True)',
      'items = []',
      'srt_lines = []',
      'for idx, seg in enumerate(segments, 1):',
      '    txt = seg.text.strip()',
      '    items.append({"index": idx, "start": round(seg.start, 3), "end": round(seg.end, 3), "text": txt})',
      '    def fmt(sec):',
      '        ms = int(round(max(0.0, sec) * 1000))',
      '        return f"{ms//3600000:02d}:{(ms//60000)%60:02d}:{(ms//1000)%60:02d},{ms%1000:03d}"',
      '    srt_lines.append(f"{idx}\\n{fmt(seg.start)} --> {fmt(seg.end)}\\n{txt}\\n")',
      'with open(json_out, "w", encoding="utf-8") as f:',
      '    json.dump({"language": getattr(info, "language", None), "segments": items}, f, ensure_ascii=False, indent=2)',
      'with open(srt_out, "w", encoding="utf-8") as f:',
      '    f.write("\\n".join(srt_lines))',
    ].join('\n');
    const asrRes = runCmd('python', ['-c', pyScript, audioPath, transcriptPath, srtPath], {timeout: 600000});
    if (!asrRes.error && asrRes.status === 0) {
      return {
        asrAvailable: true,
        transcriptPath,
        subtitles: [...existingSubtitles, srtPath],
        transcriptTier: 'tier2-local-asr',
        note: '已使用本地 faster-whisper 自动生成 transcript.json 与 subtitles.srt（Tier 2）。',
      };
    }
  }

  const whisperProbe = runCmd('whisper', ['--help'], {timeout: 10000});
  if (!whisperProbe.error && whisperProbe.status === 0) {
    const whisperRes = runCmd('whisper', [audioPath, '--output_dir', outDir, '--output_format', 'json', '--output_format', 'srt'], {timeout: 600000});
    if (!whisperRes.error && whisperRes.status === 0) {
      const base = path.parse(audioPath).name;
      const srtPath = path.join(outDir, `${base}.srt`);
      const jsonPath = path.join(outDir, `${base}.json`);
      let transcriptPath = null;
      try {
        const raw = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
        const segments = Array.isArray(raw.segments) ? raw.segments.map((s, idx) => ({
          index: idx + 1,
          start: round(Number(s.start) || 0, 3),
          end: round(Number(s.end) || 0, 3),
          text: String(s.text || '').trim(),
        })) : [];
        transcriptPath = path.join(outDir, 'transcript.json');
        await fsp.writeFile(transcriptPath, JSON.stringify({language: raw.language || null, segments}, null, 2) + '\n', 'utf8');
        if (fs.existsSync(srtPath)) {
          const formattedSrt = segments.map(s => `${s.index}\n${formatSrtTime(s.start)} --> ${formatSrtTime(s.end)}\n${s.text}\n`).join('\n');
          await fsp.writeFile(srtPath, formattedSrt, 'utf8');
        }
      } catch {
        transcriptPath = fs.existsSync(jsonPath) ? jsonPath : null;
      }
      return {
        asrAvailable: true,
        transcriptPath,
        subtitles: fs.existsSync(srtPath) ? [...existingSubtitles, srtPath] : existingSubtitles,
        transcriptTier: 'tier2-local-asr',
        note: '已使用本地 whisper CLI 自动生成逐字稿（Tier 2）。',
      };
    }
  }

  return {
    asrAvailable: false,
    transcriptPath: null,
    subtitles: existingSubtitles,
    transcriptTier: 'tier3-pending-multimodal-or-ocr',
    note: '未检测到本地 faster-whisper 或 whisper CLI（不影响运行）；请由宿主模型直接听辨 audio.wav 或识别帧内硬字幕（标注近似时间码）。',
  };
}

export async function prepareTeardown(opts) {
  const outDir = path.resolve(opts.out);
  await fsp.mkdir(outDir, {recursive: true});

  const resolved = await resolveInput(opts.input, outDir);
  const media = await probeMedia(resolved.videoPath);
  const audioPath = extractAudio(resolved.videoPath, outDir, media.hasAudio);
  const frames = await extractFrames(resolved.videoPath, outDir, media.durationSec, {
    interval: opts.interval,
    scene: opts.scene,
    maxFrames: opts.maxFrames,
    audioOnly: opts.audioOnly,
  });
  const asr = await tryLocalAsr(audioPath, outDir, {
    hasAudio: media.hasAudio,
    skipAsr: opts.skipAsr,
    existingSubtitles: resolved.subtitles,
  });

  const notes = [...resolved.notes];
  if (asr.note) notes.push(asr.note);

  const meta = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceType: resolved.sourceType,
    input: resolved.input,
    videoPath: resolved.videoPath,
    sha256: media.sha256,
    sizeBytes: media.sizeBytes,
    durationSec: media.durationSec,
    width: media.width,
    height: media.height,
    fps: media.fps,
    videoCodec: media.videoCodec,
    hasAudio: media.hasAudio,
    audioCodec: media.audioCodec,
    audioPath,
    framesDir: frames.framesDir,
    frameCount: frames.frameCount,
    framesIndexPath: frames.framesIndexPath,
    subtitles: asr.subtitles,
    transcriptPath: asr.transcriptPath,
    transcriptTier: asr.transcriptTier,
    asrAvailable: asr.asrAvailable,
    notes,
  };

  const metaPath = path.join(outDir, 'meta.json');
  await fsp.writeFile(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
  return {ok: true, metaPath, ...meta};
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(usageText() + '\n');
    return;
  }
  const result = await prepareTeardown(opts);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

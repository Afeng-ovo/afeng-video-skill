#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// IndexTTS 2.0 分段配音 + 响度归一化 + 逐帧 RMS 口型包络 + 词级对齐 + 气口拼接。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const TTS_DEFAULTS = Object.freeze({
  url: process.env.AFENG_INDEXTTS_URL || 'http://127.0.0.1:7860/',
  refWav: process.env.AFENG_INDEXTTS_REF || 'D:\\AI\\index-tts\\examples\\afeng_lanye_opening.wav',
  pythonPath: process.env.AFENG_INDEXTTS_PYTHON || 'D:\\AI\\index-tts\\.venv\\Scripts\\python.exe',
  fps: 30,
  threshold: 0.14,
  gapMs: 150,
  targetLufs: -16,
  emoWeight: 0.65,
});

export const VOLC_TTS_DEFAULTS = Object.freeze({
  url: 'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
  resourceId: 'seed-tts-2.0',
  iclFallbackResourceId: 'seed-icl-2.0',
  format: 'mp3',
  sampleRate: 24000,
  envKeyName: 'VOLC_TTS_API_KEY',
});

export const VOLC_ROLE_SPEAKERS = Object.freeze({
  afeng: 'zh_male_shaonianzixin_uranus_bigtts',
  sunglasses: 'zh_male_kailangxuezhang_uranus_bigtts',
  glasses: 'zh_male_m191_uranus_bigtts',
});

// IndexTTS 2.0 8 维情绪向量顺序：[喜, 怒, 哀, 惧, 厌恶, 低落, 惊喜, 平静]
export const EMO_PRESETS = Object.freeze({
  normal: {mode: 0, label: '与音色参考音频相同', vec: [0, 0, 0, 0, 0, 0, 0, 0], weight: 0.65},
  smug: {mode: 2, label: '使用情感向量控制', vec: [0.55, 0, 0, 0, 0.15, 0, 0.25, 0.35], weight: 0.65},
  intense: {mode: 2, label: '使用情感向量控制', vec: [0, 0.70, 0, 0, 0.15, 0, 0.25, 0], weight: 0.72},
  annoyed: {mode: 2, label: '使用情感向量控制', vec: [0, 0.45, 0, 0, 0.55, 0.10, 0, 0], weight: 0.68},
  exhausted: {mode: 2, label: '使用情感向量控制', vec: [0, 0, 0.45, 0, 0.10, 0.75, 0, 0], weight: 0.70},
  excited: {mode: 2, label: '使用情感向量控制', vec: [0.75, 0, 0, 0, 0, 0, 0.55, 0], weight: 0.68},
});

export function resolveEmotionConfig({emoPreset, emoVec, emoWeight} = {}) {
  let vec = [0, 0, 0, 0, 0, 0, 0, 0];
  let mode = 0;
  let label = EMO_PRESETS.normal.label;
  let preset = 'normal';
  let weight = TTS_DEFAULTS.emoWeight;

  if (emoPreset !== undefined && emoPreset !== null && String(emoPreset).trim() !== '') {
    const key = String(emoPreset).trim().toLowerCase();
    const hit = EMO_PRESETS[key];
    if (!hit) {
      throw makeError('INVALID_EMO_PRESET', `不支持的情绪预设 "${emoPreset}"，可选：${Object.keys(EMO_PRESETS).join(', ')}`);
    }
    preset = key;
    mode = hit.mode;
    label = hit.label;
    vec = [...hit.vec];
    weight = hit.weight;
  }

  if (emoVec !== undefined && emoVec !== null && String(emoVec).trim() !== '') {
    const arr = Array.isArray(emoVec)
      ? emoVec.map(Number)
      : String(emoVec).split(',').map(s => Number(s.trim()));
    if (arr.length !== 8 || arr.some(v => !Number.isFinite(v) || v < 0 || v > 1)) {
      throw makeError('INVALID_EMO_VEC', '情绪向量 --emo-vec 必须是 8 个 0..1 之间的浮点数（[喜,怒,哀,惧,厌恶,低落,惊喜,平静]）。');
    }
    vec = arr;
    mode = arr.some(v => v > 0) ? 2 : 0;
    label = mode === 2 ? '使用情感向量控制' : EMO_PRESETS.normal.label;
  }

  if (emoWeight !== undefined && emoWeight !== null && String(emoWeight).trim() !== '') {
    const w = Number(emoWeight);
    if (!Number.isFinite(w) || w < 0 || w > 1) {
      throw makeError('INVALID_EMO_WEIGHT', '情绪权重 --emo-weight 必须在 0..1 之间。');
    }
    weight = w;
  }

  return {preset, mode, label, vec, weight};
}

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;

function runCmd(cmd, args, {timeout = 180000, maxBuffer = 64 * 1024 * 1024, encoding = 'utf8'} = {}) {
  return spawnSync(cmd, args, {encoding, timeout, maxBuffer, windowsHide: true});
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function probeAudio(wavPath) {
  if (!fs.existsSync(wavPath)) throw makeError('AUDIO_NOT_FOUND', `找不到音频文件：${wavPath}`);
  const r = runCmd('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', wavPath], {timeout: 15000});
  if (r.error || r.status !== 0) {
    throw makeError('FFPROBE_FAILED', `ffprobe 解析音频失败：${String(r.stderr || r.error?.message || '').trim()}`);
  }
  const info = JSON.parse(r.stdout);
  const audioStream = (info.streams || []).find(s => s.codec_type === 'audio');
  if (!audioStream) throw makeError('NO_AUDIO_STREAM', `文件不含音轨：${wavPath}`);
  const dur = Number(info.format?.duration ?? audioStream.duration);
  if (!Number.isFinite(dur) || dur <= 0) throw makeError('INVALID_DURATION', `无效音频时长：${wavPath}`);
  return {
    durationSec: round(dur, 3),
    sampleRate: Number(audioStream.sample_rate) || null,
    channels: Number(audioStream.channels) || null,
    codec: audioStream.codec_name || null,
    sha256: sha256File(wavPath),
  };
}

/** Pure math RMS envelope computation from 16kHz signed-16LE mono PCM samples */
export function computeRmsEnvelope(samples, {sampleRate = 16000, fps = 30, threshold = 0.14} = {}) {
  const durationSec = round(samples.length / sampleRate, 3);
  const frameCount = Math.max(1, Math.ceil((samples.length / sampleRate) * fps));
  const rawRms = new Float64Array(frameCount);
  const samplesPerFrame = sampleRate / fps;

  for (let f = 0; f < frameCount; f++) {
    const start = Math.floor(f * samplesPerFrame);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((f + 1) * samplesPerFrame)));
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      const norm = samples[i] / 32768;
      sumSq += norm * norm;
    }
    rawRms[f] = Math.sqrt(sumSq / Math.max(1, end - start));
  }

  // Robust 95th-percentile peak normalization so single clicks don't squash speech
  const sorted = Array.from(rawRms).sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0;
  const denom = p95 > 1e-4 ? p95 : Math.max(...sorted, 1e-4);

  const normalized = new Float64Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    normalized[f] = Math.min(1, rawRms[f] / denom);
  }

  // Light 2-frame smoothing
  const frames = [];
  for (let f = 0; f < frameCount; f++) {
    const prev = f > 0 ? normalized[f - 1] : normalized[f];
    const smoothed = round(0.7 * normalized[f] + 0.3 * prev, 4);
    frames.push({
      frame: f,
      t: round(f / fps, 4),
      rms: smoothed,
      mouthOpen: smoothed >= threshold,
    });
  }

  return {fps, durationSec, frameCount, threshold, frames};
}

function countWordSyllables(word) {
  const s = String(word || '').trim();
  if (!s) return 1;
  const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const eng = (s.replace(/[\u4e00-\u9fff]/g, ' ').match(/[a-zA-Z]+/g) || [])
    .reduce((acc, w) => acc + Math.max(1, (w.toLowerCase().match(/[aeiouy]+/g) || []).length), 0);
  const digits = (s.match(/\d+/g) || []).length;
  return Math.max(1, cjk + eng + digits);
}

/**
 * Compute 3-state syllable-level lip articulation (0=closed, 1=half/slight, 2=open)
 * combining Whisper syllable slots, local ±5 frame relative energy peaks, and
 * anti-freeze / anti-flicker hysteresis so mouths open and close cleanly per syllable.
 */
export function computeSyllableLipStates(frames, words = [], {fps = 30} = {}) {
  const n = frames.length;
  if (!n) return frames;

  const win = Math.max(2, Math.round(0.18 * fps)); // ~±5 frames at 30fps (~0.35s)
  const localMean = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let cnt = 0;
    const a = Math.max(0, i - win);
    const b = Math.min(n - 1, i + win);
    for (let j = a; j <= b; j++) {
      sum += Number(frames[j].rms) || 0;
      cnt++;
    }
    localMean[i] = Math.max(1e-4, sum / Math.max(1, cnt));
  }

  // Expand words into per-syllable intervals
  const slots = [];
  for (const w of words || []) {
    const t0 = Number(w.start);
    const t1 = Number(w.end);
    if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) continue;
    const k = countWordSyllables(w.word);
    const step = (t1 - t0) / k;
    for (let s = 0; s < k; s++) {
      slots.push({start: t0 + s * step, end: t0 + (s + 1) * step});
    }
  }

  const raw = new Int32Array(n);
  let slotIdx = 0;
  for (let i = 0; i < n; i++) {
    const t = Number(frames[i].t) || i / fps;
    const rms = Number(frames[i].rms) || 0;
    const rel = rms / localMean[i];

    if (rms < 0.10) {
      raw[i] = 0;
      continue;
    }

    while (slotIdx < slots.length && slots[slotIdx].end < t) slotIdx++;
    const slot = slotIdx < slots.length && t >= slots[slotIdx].start && t <= slots[slotIdx].end ? slots[slotIdx] : null;

    if (slot) {
      const p = (t - slot.start) / Math.max(0.02, slot.end - slot.start);
      if (p < 0.14 || p > 0.84) {
        raw[i] = rms >= 0.45 && rel >= 1.15 ? 1 : 0;
      } else if (rms >= 0.42 && rel >= 1.03) {
        raw[i] = 2;
      } else if (rms >= 0.14) {
        raw[i] = 1;
      } else {
        raw[i] = 0;
      }
    } else {
      if (rel >= 1.06 && rms >= 0.40) raw[i] = 2;
      else if (rel >= 0.85 && rms >= 0.16) raw[i] = 1;
      else raw[i] = 0;
    }
  }

  // Pass 1: smooth single-frame glitches (minHold = 2 frames)
  const out = raw.slice();
  for (let i = 1; i < n - 1; i++) {
    if (out[i] !== out[i - 1] && out[i] !== out[i + 1]) {
      out[i] = out[i - 1];
    }
  }

  // Pass 2: cap maxOpenHold (5 frames of state 2 -> 1) and maxNonClosedHold (9 frames of >0 -> dip to 0)
  let openRun = 0;
  let nonClosedRun = 0;
  for (let i = 0; i < n; i++) {
    if (out[i] === 2) {
      openRun++;
      if (openRun > 5) {
        out[i] = 1;
        if (i + 1 < n && out[i + 1] === 2) out[i + 1] = 1;
        openRun = 0;
      }
    } else {
      openRun = 0;
    }

    if (out[i] > 0) {
      nonClosedRun++;
      if (nonClosedRun > 9) {
        // Insert a 2-frame natural articulation closure near lowest local RMS in recent 4 frames
        let dipIdx = i;
        let minR = Number(frames[i].rms) || 0;
        for (let k = Math.max(0, i - 3); k <= i; k++) {
          const rk = Number(frames[k].rms) || 0;
          if (rk < minR) { minR = rk; dipIdx = k; }
        }
        out[dipIdx] = 0;
        if (dipIdx + 1 < n) out[dipIdx + 1] = 0;
        nonClosedRun = Math.max(0, i - dipIdx - 1);
      }
    } else {
      nonClosedRun = 0;
    }
  }

  for (let i = 0; i < n; i++) {
    frames[i].lipState = out[i];
  }
  return frames;
}

export function extractPcmSamples(wavPath, sampleRate = 16000) {
  const res = spawnSync(
    'ffmpeg',
    ['-hide_banner', '-v', 'error', '-i', wavPath, '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 's16le', 'pipe:1'],
    {maxBuffer: 128 * 1024 * 1024, windowsHide: true},
  );
  if (res.error || res.status !== 0) {
    throw makeError('FFMPEG_PCM_FAILED', `提取 PCM 采样失败：${String(res.stderr || res.error?.message || '').trim()}`);
  }
  const buf = res.stdout;
  const count = Math.floor(buf.length / 2);
  const samples = new Int16Array(count);
  for (let i = 0; i < count; i++) samples[i] = buf.readInt16LE(i * 2);
  return samples;
}

function tryWordTimestamps(wavPath) {
  const candidates = [TTS_DEFAULTS.pythonPath, 'python'].filter((bin, idx, arr) => {
    if (bin !== 'python' && !fs.existsSync(bin)) return false;
    return arr.indexOf(bin) === idx;
  });
  for (const bin of candidates) {
    const probe = runCmd(bin, ['-c', 'import faster_whisper'], {timeout: 10000});
    if (probe.error || probe.status !== 0) continue;
    const py = [
      'import json, sys',
      'if hasattr(sys.stdout, "reconfigure"): sys.stdout.reconfigure(encoding="utf-8")',
      'from faster_whisper import WhisperModel',
      'model = WhisperModel("small", device="cpu", compute_type="int8")',
      'segments, _ = model.transcribe(sys.argv[1], word_timestamps=True, vad_filter=True)',
      'words = []',
      'for s in segments:',
      '    for w in (s.words or []):',
      '        words.append({"word": w.word.strip(), "start": round(w.start, 3), "end": round(w.end, 3)})',
      'print(json.dumps(words, ensure_ascii=False))',
    ].join('\n');
    const r = spawnSync(bin, ['-c', py, wavPath], {encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: {...process.env, PYTHONUTF8: '1'}});
    if (!r.error && r.status === 0) {
      try {
        return {available: true, words: JSON.parse(r.stdout)};
      } catch {
        return {available: true, words: []};
      }
    }
  }
  return {available: false, words: []};
}

export async function analyzeAudio({wav, fps = TTS_DEFAULTS.fps, rmsOut, threshold = TTS_DEFAULTS.threshold, skipAsr = false}) {
  const absWav = path.resolve(wav);
  const info = probeAudio(absWav);
  const samples = extractPcmSamples(absWav, 16000);
  const env = computeRmsEnvelope(samples, {sampleRate: 16000, fps, threshold});
  const asr = skipAsr ? {available: false, words: []} : tryWordTimestamps(absWav);
  computeSyllableLipStates(env.frames, asr.words, {fps: env.fps});

  const payload = {
    schemaVersion: 1,
    audioPath: absWav,
    sha256: info.sha256,
    sampleRate: info.sampleRate,
    channels: info.channels,
    fps: env.fps,
    durationSec: info.durationSec,
    frameCount: env.frameCount,
    threshold: env.threshold,
    wordTimestampsAvailable: asr.available,
    words: asr.words,
    frames: env.frames,
  };

  if (rmsOut) {
    const target = path.resolve(rmsOut);
    await fsp.mkdir(path.dirname(target), {recursive: true});
    await fsp.writeFile(target, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  }
  return {ok: true, rmsPath: rmsOut ? path.resolve(rmsOut) : null, ...info, frameCount: env.frameCount, wordCount: asr.words.length, words: asr.words};
}

function normalizeLoudness(inWav, outWav, targetLufs = TTS_DEFAULTS.targetLufs, tempo = 1.0) {
  const filters = [];
  if (Number.isFinite(tempo) && Math.abs(tempo - 1.0) >= 0.01) {
    filters.push(`atempo=${tempo.toFixed(3)}`);
  }
  filters.push(`loudnorm=I=${targetLufs}:TP=-1.5:LRA=11`);
  const r = runCmd('ffmpeg', [
    '-y', '-hide_banner', '-v', 'error',
    '-i', inWav,
    '-af', filters.join(','),
    '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le',
    outWav,
  ], {timeout: 120000});
  if (r.error || r.status !== 0) {
    throw makeError('LOUDNORM_FAILED', `音频响度归一化失败：${String(r.stderr || r.error?.message || '').trim()}`);
  }
}

export function resolveTempo(tempo) {
  if (tempo === undefined || tempo === null || String(tempo).trim() === '') return 1.0;
  const t = Number(tempo);
  if (!Number.isFinite(t) || t < 0.75 || t > 1.25) {
    throw makeError('INVALID_TEMPO', '语速 --tempo 必须在 0.75..1.25 之间。');
  }
  return t;
}

export function resolveGapList(fileCount, {gapMs = TTS_DEFAULTS.gapMs, gapsMs} = {}) {
  const needed = Math.max(0, Number(fileCount) - 1);
  if (!needed) return [];
  const base = Math.max(0, Number(gapMs) || 0);
  if (gapsMs === undefined || gapsMs === null || (Array.isArray(gapsMs) && !gapsMs.length) || String(gapsMs).trim() === '') {
    return Array.from({length: needed}, () => base);
  }
  const arr = Array.isArray(gapsMs)
    ? gapsMs.map(Number)
    : String(gapsMs).split(',').map(s => Number(s.trim()));
  if (arr.some(v => !Number.isFinite(v) || v < 0)) {
    throw makeError('INVALID_GAPS_MS', '停顿列表 --gaps-ms 必须为非负毫秒数。');
  }
  return Array.from({length: needed}, (_, idx) => (idx < arr.length ? arr[idx] : base));
}

export function splitTextForSynthesis(text, maxChars = 110) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];
  const sentences = clean.split(/(?<=[。！？!?；;…]+)\s*/).filter(Boolean);
  const units = [];
  for (const s of sentences) {
    if (s.length <= maxChars) {
      units.push(s);
    } else {
      const sub = s.split(/(?<=[，,、：:—]+)\s*/).filter(Boolean);
      for (const piece of sub) {
        if (piece.length <= maxChars) units.push(piece);
        else {
          for (let i = 0; i < piece.length; i += maxChars) {
            units.push(piece.slice(i, i + maxChars));
          }
        }
      }
    }
  }
  const chunks = [];
  let buf = '';
  for (const u of units) {
    if (!buf) { buf = u; continue; }
    if ((buf + u).length <= maxChars) buf += u;
    else { chunks.push(buf); buf = u; }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

export function resolveVolcApiKey() {
  const direct = String(process.env[VOLC_TTS_DEFAULTS.envKeyName] || '').trim();
  if (direct) return direct;
  if (process.platform === 'win32') {
    for (const scope of ['User', 'Machine']) {
      const r = spawnSync(
        'powershell',
        ['-NoProfile', '-Command', `[Environment]::GetEnvironmentVariable('${VOLC_TTS_DEFAULTS.envKeyName}','${scope}')`],
        {encoding: 'utf8', timeout: 5000, windowsHide: true},
      );
      const val = String(r.stdout || '').trim();
      if (r.status === 0 && val) return val;
    }
  }
  return '';
}

export function parseVolcNdjsonAudio(rawText) {
  const lines = String(rawText || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (lines.length === 0) {
    throw makeError('VOLC_EMPTY_RESPONSE', '火山引擎 TTS 响应为空。');
  }
  const chunks = [];
  let finished = false;
  for (const line of lines) {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      throw makeError('VOLC_PARSE_ERROR', `无法解析火山引擎响应行：${line.slice(0, 120)}`);
    }
    const code = Number(obj?.code ?? 0);
    if (code === 20000000) {
      finished = true;
      continue;
    }
    if (code !== 0) {
      const msg = String(obj?.message || obj?.msg || `HTTP/API error code=${code}`);
      throw Object.assign(makeError('VOLC_API_ERROR', `火山引擎 TTS 返回错误 (${code})：${msg}`), {apiCode: code});
    }
    if (obj?.data) {
      chunks.push(Buffer.from(String(obj.data), 'base64'));
    }
  }
  if (chunks.length === 0) {
    throw makeError('VOLC_NO_AUDIO', '火山引擎 TTS 响应未包含音频数据块。');
  }
  return {audioBuffer: Buffer.concat(chunks), chunkCount: chunks.length, finished};
}

export async function synthesizeVolcVoice({
  text,
  out,
  speaker,
  role = 'afeng',
  resourceId = VOLC_TTS_DEFAULTS.resourceId,
  speechRate = 0,
  loudnorm = true,
  tempo = 1.0,
  fps = TTS_DEFAULTS.fps,
  threshold = TTS_DEFAULTS.threshold,
  rmsOut,
  skipAsr = false,
}) {
  if (!text || !String(text).trim()) throw makeError('ARGUMENT', '必须提供非空 --text');
  if (!out) throw makeError('ARGUMENT', '必须提供 --out <输出wav路径>');

  const apiKey = resolveVolcApiKey();
  if (!apiKey) {
    throw makeError(
      'VOLC_API_KEY_MISSING',
      `未检测到环境变量 ${VOLC_TTS_DEFAULTS.envKeyName}（已检查当前进程及 Windows User/Machine 持久化环境变量）。请在 PowerShell 执行：setx ${VOLC_TTS_DEFAULTS.envKeyName} "你的Key"`,
    );
  }

  const resolvedTempo = resolveTempo(tempo);
  const resolvedSpeaker = String(speaker || VOLC_ROLE_SPEAKERS[role] || VOLC_ROLE_SPEAKERS.afeng).trim();
  let usedResourceId = String(resourceId || VOLC_TTS_DEFAULTS.resourceId).trim();

  const outWav = path.resolve(out);
  await fsp.mkdir(path.dirname(outWav), {recursive: true});
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'afeng-volc-'));
  const rawOut = path.join(tmpDir, 'raw.wav');

  async function requestChunk(chunkText, resId) {
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const resp = await fetch(VOLC_TTS_DEFAULTS.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Api-Key': apiKey,
            'X-Api-Resource-Id': resId,
            'X-Api-Request-Id': crypto.randomUUID(),
          },
          body: JSON.stringify({
            user: {uid: 'afeng-video'},
            req_params: {
              text: chunkText,
              speaker: resolvedSpeaker,
              audio_params: {
                format: VOLC_TTS_DEFAULTS.format,
                sample_rate: VOLC_TTS_DEFAULTS.sampleRate,
                speech_rate: Number(speechRate) || 0,
              },
            },
          }),
          signal: AbortSignal.timeout(120000),
        });
        const rawBody = await resp.text();
        if (!resp.ok) {
          let msg = rawBody.slice(0, 300);
          try {
            const j = JSON.parse(rawBody);
            msg = j?.message || j?.header?.message || msg;
          } catch {}
          const httpErr = Object.assign(makeError('VOLC_HTTP_ERROR', `火山引擎 HTTP ${resp.status}：${msg}`), {httpStatus: resp.status});
          if (resp.status >= 500 || resp.status === 429) throw httpErr;
          return Promise.reject(httpErr);
        }
        return parseVolcNdjsonAudio(rawBody).audioBuffer;
      } catch (err) {
        lastErr = err;
        const retryable = err?.code !== 'VOLC_HTTP_ERROR' && err?.code !== 'VOLC_API_ERROR'
          ? true
          : (Number(err?.httpStatus) >= 500 || Number(err?.httpStatus) === 429);
        if (!retryable || attempt >= 3) throw err;
        await new Promise(r => setTimeout(r, 800 * attempt));
      }
    }
    throw lastErr;
  }

  async function synthChunkToWav(chunkText, targetWav) {
    let mp3Buf;
    try {
      mp3Buf = await requestChunk(chunkText, usedResourceId);
    } catch (err) {
      const isMismatch = /resource\s*id\s*(?:is\s*)?mismatched|mismatch/i.test(String(err?.message || ''));
      if (resolvedSpeaker.startsWith('ICL_') && usedResourceId !== VOLC_TTS_DEFAULTS.iclFallbackResourceId && isMismatch) {
        usedResourceId = VOLC_TTS_DEFAULTS.iclFallbackResourceId;
        mp3Buf = await requestChunk(chunkText, usedResourceId);
      } else {
        throw err;
      }
    }
    const mp3Path = targetWav.replace(/\.wav$/i, '.mp3');
    await fsp.writeFile(mp3Path, mp3Buf);
    const cvt = runCmd(
      'ffmpeg',
      ['-y', '-hide_banner', '-v', 'error', '-i', mp3Path, '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le', targetWav],
      {timeout: 60000},
    );
    if (cvt.error || cvt.status !== 0 || !fs.existsSync(targetWav)) {
      throw makeError('FFMPEG_DECODE_FAILED', `MP3 转 WAV 失败：${String(cvt.stderr || cvt.error?.message || '').trim()}`);
    }
  }

  try {
    const chunks = String(text).trim().length > 260 ? splitTextForSynthesis(text, 240) : [String(text).trim()];
    if (chunks.length <= 1) {
      await synthChunkToWav(chunks[0], rawOut);
    } else {
      const partRaw = [];
      for (let idx = 0; idx < chunks.length; idx++) {
        const pWav = path.join(tmpDir, `chunk_${idx}.wav`);
        await synthChunkToWav(chunks[idx], pWav);
        partRaw.push(pWav);
      }
      await concatAudios({inputs: partRaw, out: rawOut, gapMs: 140, loudnorm: false, fps, skipAsr: true});
    }

    if (loudnorm) normalizeLoudness(rawOut, outWav, TTS_DEFAULTS.targetLufs, resolvedTempo);
    else if (Math.abs(resolvedTempo - 1.0) >= 0.01) {
      const r = runCmd('ffmpeg', ['-y', '-hide_banner', '-v', 'error', '-i', rawOut, '-af', `atempo=${resolvedTempo.toFixed(3)}`, '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le', outWav], {timeout: 120000});
      if (r.error || r.status !== 0) throw makeError('TEMPO_FAILED', `变速失败：${String(r.stderr || '').trim()}`);
    } else await fsp.copyFile(rawOut, outWav);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }

  const resolvedRms = rmsOut || outWav.replace(/\.wav$/i, '.rms.json');
  const analysis = await analyzeAudio({wav: outWav, fps, rmsOut: resolvedRms, threshold, skipAsr});
  return {
    ok: true,
    synthesized: true,
    engine: 'volc',
    speaker: resolvedSpeaker,
    resourceId: usedResourceId,
    tempo: resolvedTempo,
    wavPath: outWav,
    ...analysis,
  };
}

export async function synthesizeVoice({
  text,
  out,
  engine = 'indextts',
  speaker,
  role,
  resourceId,
  speechRate,
  ref = TTS_DEFAULTS.refWav,
  url = TTS_DEFAULTS.url,
  fps = TTS_DEFAULTS.fps,
  threshold = TTS_DEFAULTS.threshold,
  loudnorm = true,
  tempo = 1.0,
  rmsOut,
  skipAsr = false,
  emoPreset,
  emoVec,
  emoWeight,
}) {
  if (String(engine || '').toLowerCase() === 'volc' || speaker) {
    return synthesizeVolcVoice({text, out, speaker, role, resourceId, speechRate, loudnorm, tempo, fps, threshold, rmsOut, skipAsr});
  }
  if (!text || !String(text).trim()) throw makeError('ARGUMENT', '必须提供非空 --text');
  if (!out) throw makeError('ARGUMENT', '必须提供 --out <输出wav路径>');
  const emo = resolveEmotionConfig({emoPreset, emoVec, emoWeight});
  const resolvedTempo = resolveTempo(tempo);
  const absRef = path.resolve(ref);
  if (!fs.existsSync(absRef)) throw makeError('REF_NOT_FOUND', `参考音色文件不存在：${absRef}`);
  if (!fs.existsSync(TTS_DEFAULTS.pythonPath)) {
    throw makeError('INDEXTTS_PYTHON_MISSING', `找不到 IndexTTS Python 环境：${TTS_DEFAULTS.pythonPath}`);
  }

  try {
    const ping = await fetch(url, {method: 'GET', signal: AbortSignal.timeout(2000)});
    await ping.body?.cancel();
    if (!ping.ok) throw new Error(`HTTP ${ping.status}`);
  } catch {
    throw makeError('INDEXTTS_OFFLINE', `IndexTTS 服务未在 ${url} 运行。请先启动 D:\\AI\\index-tts WebUI，或改用 --analyze 处理已有 WAV。`);
  }

  const outWav = path.resolve(out);
  await fsp.mkdir(path.dirname(outWav), {recursive: true});
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'afeng-tts-'));
  const rawOut = path.join(tmpDir, 'raw.wav');

  try {
    const py = [
      'import json, shutil, sys',
      'from gradio_client import Client, handle_file',
      'url, ref_wav, text, out_path, emo_mode, emo_label, emo_weight, emo_vec_json = sys.argv[1:9]',
      'emo_mode = int(emo_mode)',
      'emo_weight = float(emo_weight)',
      'vec = json.loads(emo_vec_json)',
      'client = Client(url, verbose=False)',
      'if emo_mode == 0:',
      '    try:',
      '        api = client.view_api(return_format="dict")',
      '        ep = api.get("named_endpoints", {}).get("/gen_single", {})',
      '        params = ep.get("parameters", [])',
      '        if params and params[0].get("python_type", {}).get("type") == "str":',
      '            emo_label = params[0].get("component_default") or emo_label',
      '    except Exception:',
      '        pass',
      'res = client.predict(',
      '    emo_label, handle_file(ref_wav), text,',
      '    None, emo_weight,',
      '    float(vec[0]), float(vec[1]), float(vec[2]), float(vec[3]), float(vec[4]), float(vec[5]), float(vec[6]), float(vec[7]),',
      '    "", False, 120,',
      '    True, 0.8, 30, 0.8, 0.0, 3, 10.0, 1500,',
      '    api_name="/gen_single"',
      ')',
      'src = res["value"] if isinstance(res, dict) and "value" in res else res',
      'shutil.copyfile(src, out_path)',
    ].join('\n');

    const runChunk = (chunkText, targetRaw) => {
      const res = runCmd(
        TTS_DEFAULTS.pythonPath,
        ['-c', py, url, absRef, chunkText, targetRaw, String(emo.mode), emo.label, String(emo.weight), JSON.stringify(emo.vec)],
        {timeout: 900000},
      );
      if (res.error || res.status !== 0 || !fs.existsSync(targetRaw)) {
        throw makeError('INDEXTTS_SYNTH_FAILED', `IndexTTS 合成失败：${String(res.stderr || res.stdout || res.error?.message || '').trim()}`);
      }
    };

    const chunks = String(text).trim().length > 120 ? splitTextForSynthesis(text, 110) : [String(text).trim()];
    if (chunks.length <= 1) {
      runChunk(chunks[0], rawOut);
    } else {
      const partRaw = [];
      for (let idx = 0; idx < chunks.length; idx++) {
        const pWav = path.join(tmpDir, `chunk_${idx}.wav`);
        runChunk(chunks[idx], pWav);
        partRaw.push(pWav);
      }
      await concatAudios({inputs: partRaw, out: rawOut, gapMs: 180, loudnorm: false, fps, skipAsr: true});
    }

    if (loudnorm) normalizeLoudness(rawOut, outWav, TTS_DEFAULTS.targetLufs, resolvedTempo);
    else if (Math.abs(resolvedTempo - 1.0) >= 0.01) {
      const r = runCmd('ffmpeg', ['-y', '-hide_banner', '-v', 'error', '-i', rawOut, '-af', `atempo=${resolvedTempo.toFixed(3)}`, '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le', outWav], {timeout: 120000});
      if (r.error || r.status !== 0) throw makeError('TEMPO_FAILED', `变速失败：${String(r.stderr || '').trim()}`);
    } else await fsp.copyFile(rawOut, outWav);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }

  const resolvedRms = rmsOut || outWav.replace(/\.wav$/i, '.rms.json');
  const analysis = await analyzeAudio({wav: outWav, fps, rmsOut: resolvedRms, threshold, skipAsr});
  return {ok: true, synthesized: true, emoPreset: emo.preset, emoMode: emo.mode, tempo: resolvedTempo, wavPath: outWav, ...analysis};
}

export async function concatAudios({inputs, out, gapMs = TTS_DEFAULTS.gapMs, gapsMs, loudnorm = true, fps = TTS_DEFAULTS.fps, rmsOut, threshold = TTS_DEFAULTS.threshold, skipAsr = true}) {
  const files = Array.isArray(inputs) ? inputs : String(inputs || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!files.length) throw makeError('ARGUMENT', '必须提供至少一个音频路径给 --concat');
  if (!out) throw makeError('ARGUMENT', '必须提供 --out <合并后wav路径>');

  const absFiles = files.map(f => path.resolve(f));
  const gapList = resolveGapList(absFiles.length, {gapMs, gapsMs});
  const boundaries = [];
  let cursor = 0;
  for (let i = 0; i < absFiles.length; i++) {
    const info = probeAudio(absFiles[i]);
    const startSec = round(cursor, 3);
    const endSec = round(cursor + info.durationSec, 3);
    boundaries.push({index: i, file: absFiles[i], startSec, endSec, durationSec: info.durationSec});
    const gapSec = i < absFiles.length - 1 ? Math.max(0, gapList[i] / 1000) : 0;
    cursor = endSec + gapSec;
  }

  const outWav = path.resolve(out);
  await fsp.mkdir(path.dirname(outWav), {recursive: true});
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'afeng-concat-'));
  try {
    const rawMerged = path.join(tmpDir, 'merged.wav');
    const args = ['-y', '-hide_banner', '-v', 'error'];
    for (const f of absFiles) args.push('-i', f);

    const filterParts = [];
    const concatRefs = [];
    for (let i = 0; i < absFiles.length; i++) {
      filterParts.push(`[${i}:a]aresample=44100,aformat=sample_fmts=s16:channel_layouts=mono[a${i}]`);
      concatRefs.push(`[a${i}]`);
      const gapSec = i < absFiles.length - 1 ? Math.max(0, gapList[i] / 1000) : 0;
      if (gapSec > 0) {
        filterParts.push(`aevalsrc=0:channel_layout=mono:sample_rate=44100:d=${gapSec.toFixed(3)}[g${i}]`);
        concatRefs.push(`[g${i}]`);
      }
    }
    filterParts.push(`${concatRefs.join('')}concat=n=${concatRefs.length}:v=0:a=1[outa]`);

    args.push('-filter_complex', filterParts.join(';'), '-map', '[outa]', '-c:a', 'pcm_s16le', rawMerged);
    const r = runCmd('ffmpeg', args, {timeout: 180000});
    if (r.error || r.status !== 0) {
      throw makeError('CONCAT_FAILED', `音频合并失败：${String(r.stderr || r.error?.message || '').trim()}`);
    }

    if (loudnorm) normalizeLoudness(rawMerged, outWav);
    else await fsp.copyFile(rawMerged, outWav);
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }

  const resolvedRms = rmsOut || outWav.replace(/\.wav$/i, '.rms.json');
  const analysis = await analyzeAudio({wav: outWav, fps, rmsOut: resolvedRms, threshold, skipAsr});
  return {ok: true, wavPath: outWav, gapMs, boundaries, ...analysis};
}

function parseBool(v, def = true) {
  if (v === undefined) return def;
  const s = String(v).trim().toLowerCase();
  return !(s === 'false' || s === '0' || s === 'no');
}

function parseCli(argv) {
  const opts = {fps: TTS_DEFAULTS.fps, threshold: TTS_DEFAULTS.threshold, gapMs: TTS_DEFAULTS.gapMs, loudnorm: true};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--help' || tok === '-h') return {help: true};
    if (tok === '--synthesize') { opts.mode = 'synthesize'; continue; }
    if (tok === '--analyze') { opts.mode = 'analyze'; opts.wav = argv[++i]; continue; }
    if (tok === '--concat') { opts.mode = 'concat'; opts.inputs = argv[++i]; continue; }
    if (tok === '--text') { opts.text = argv[++i]; continue; }
    if (tok === '--out') { opts.out = argv[++i]; continue; }
    if (tok === '--engine') { opts.engine = argv[++i]; continue; }
    if (tok === '--speaker') { opts.speaker = argv[++i]; continue; }
    if (tok === '--role') { opts.role = argv[++i]; continue; }
    if (tok === '--resource-id') { opts.resourceId = argv[++i]; continue; }
    if (tok === '--speech-rate') { opts.speechRate = argv[++i]; continue; }
    if (tok === '--ref') { opts.ref = argv[++i]; continue; }
    if (tok === '--url') { opts.url = argv[++i]; continue; }
    if (tok === '--rms-out') { opts.rmsOut = argv[++i]; continue; }
    if (tok === '--fps') { opts.fps = Math.max(1, Number(argv[++i]) || 30); continue; }
    if (tok === '--threshold') { opts.threshold = Number(argv[++i]) || 0.14; continue; }
    if (tok === '--gap-ms') { opts.gapMs = Math.max(0, Number(argv[++i]) ?? 150); continue; }
    if (tok === '--gaps-ms') { opts.gapsMs = argv[++i]; continue; }
    if (tok === '--tempo') { opts.tempo = argv[++i]; continue; }
    if (tok === '--loudnorm') { opts.loudnorm = parseBool(argv[++i], true); continue; }
    if (tok === '--skip-asr') { opts.skipAsr = parseBool(argv[++i], true); continue; }
    if (tok === '--emo-preset') { opts.emoPreset = argv[++i]; continue; }
    if (tok === '--emo-vec') { opts.emoVec = argv[++i]; continue; }
    if (tok === '--emo-weight') { opts.emoWeight = argv[++i]; continue; }
    throw makeError('ARGUMENT', `不支持的参数：${tok}`);
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || !opts.mode) {
    console.log([
      '用法:',
      '  node scripts/tts-voice.mjs --synthesize --text "台词" --out seg.wav [--ref voice_03.wav] [--emo-preset smug|intense|exhausted|annoyed|excited|normal] [--emo-vec "0,0.7,0,0,0.15,0,0.25,0"] [--emo-weight 0.65] [--fps 30] [--loudnorm true]',
      '  node scripts/tts-voice.mjs --analyze input.wav [--fps 30] [--rms-out out.rms.json] [--skip-asr false]',
      '  node scripts/tts-voice.mjs --concat a.wav,b.wav --out full.wav [--gap-ms 150] [--loudnorm true]',
    ].join('\n'));
    return;
  }
  let res;
  if (opts.mode === 'synthesize') res = await synthesizeVoice(opts);
  else if (opts.mode === 'analyze') res = await analyzeAudio(opts);
  else if (opts.mode === 'concat') res = await concatAudios(opts);
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
}

const isMain = Boolean(process.argv[1]) && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url)); } })();
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'TTS_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

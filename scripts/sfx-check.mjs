#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 关键动作点音效峰值校验（v2.3 复盘第一层门禁）：
// 只验渲染后的真实音频，不验代码里写了 SFX 触发逻辑 —— 精修版实测：
// 13 处段间转场全近乎静音（气口内最高仅 -45 dBFS），
// 而 v2.3 汇报里写的是“129 处音效已混入、峰值 0.497”。
//
// 两种模式：
//   --mode gaps（默认）：从音频实测静音气口（RMS < -45 dBFS 且持续 ≥ 0.4 秒），
//     逐个测气口内最大峰值；全部气口都无可闻音效 → FAIL。
//     注意：转场时间绝不能拿配音段长累加估算 —— 精修版实测每段之间有约
//     0.4 秒呼吸气口，累加到 P13 时已漂移 5 秒，估算点会落在说话声里，
//     误判为“有音效”。时间必须实测，这正是复盘根因 D+E（靠估不靠测）。
//   --mode points：对 --points 给出的显式动作点（时间须来自词级对齐等实测，
//     不接受估算）逐点校验：窗口 [t-0.3, t+0.3] 内最大 RMS < -40 dBFS，
//     或低于本底 + 6 dB → 该点 FAIL。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const SFX_CHECK_DEFAULTS = Object.freeze({
  sampleRate: 16000,      // 解码采样率（单声道 s16le）
  windowSec: 0.3,         // points 模式：动作点前后各取 0.3 秒窗口
  subWindowSec: 0.1,      // 窗口内按 0.1 秒子窗口算 RMS，取最大
  floorSec: 2,            // points 模式：本底取动作点前后各 2 秒（去掉窗口本身）
  minPeakDb: -40,         // 窗口/气口峰值下限（dBFS）
  minAboveFloorDb: 6,     // points 模式：峰值至少高于本底 6 dB 才算可闻
  gapThresholdDb: -45,    // gaps 模式：低于此 RMS 视为静音
  minGapSec: 0.4,         // gaps 模式：静音持续至少 0.4 秒才算气口
});

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

function probeDuration(videoPath) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', videoPath], {encoding: 'utf8', windowsHide: true});
  const dur = Number(r.stdout);
  if (r.error || r.status !== 0 || !Number.isFinite(dur) || dur <= 0) {
    throw makeError('FFPROBE_FAILED', `无法读取视频时长：${videoPath}`);
  }
  return dur;
}

// 整轨解码为单声道 s16le PCM（与 tts-voice.mjs 同法），无音频轨时抛错。
export function decodeAudioPcm(video, {sampleRate} = {}) {
  const g = {...SFX_CHECK_DEFAULTS, ...(sampleRate ? {sampleRate} : {})};
  const res = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-v', 'error', '-i', video, '-map', '0:a:0', '-ac', '1', '-ar', String(g.sampleRate), '-f', 's16le', 'pipe:1'],
    {maxBuffer: 256 * 1024 * 1024, windowsHide: true});
  if (res.error || res.status !== 0 || !res.stdout.length) {
    throw makeError('AUDIO_DECODE_FAILED', `无法解码音频轨：${String(res.stderr || res.error?.message || '').trim() || '无音频流'}`);
  }
  return {pcm: res.stdout, sampleRate: g.sampleRate};
}

function rmsOf(pcm, startSample, endSample) {
  let sumSq = 0, n = 0;
  const s = Math.max(0, startSample), e = Math.min(Math.floor(pcm.length / 2), endSample);
  for (let i = s; i < e; i++) {
    const v = pcm.readInt16LE(i * 2) / 32768;
    sumSq += v * v;
    n++;
  }
  return n ? Math.sqrt(sumSq / n) : 0;
}

export function toDb(rms) {
  return rms <= 0 ? -120 : Math.round(20 * Math.log10(rms) * 100) / 100;
}

function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// 每 0.1 秒子窗口的 RMS 序列（线性值）。
export function windowRms(pcm, sampleRate, subWindowSec = SFX_CHECK_DEFAULTS.subWindowSec) {
  const sub = Math.max(1, Math.floor(subWindowSec * sampleRate));
  const out = [];
  for (let s = 0; s < Math.floor(pcm.length / 2); s += sub) {
    out.push(rmsOf(pcm, s, s + sub));
  }
  return out;
}

// gaps 模式：实测静音气口。返回 [{startSec, endSec, peakDb, audible}]，
// audible = 气口内最大峰值 ≥ -40 dBFS（气口里有可闻声音，可能是音效或说话声漏入）。
export function detectGaps(pcm, sampleRate, {gapThresholdDb, minGapSec, subWindowSec, minPeakDb} = {}) {
  const g = {...SFX_CHECK_DEFAULTS, ...(gapThresholdDb !== undefined ? {gapThresholdDb} : {}), ...(minGapSec !== undefined ? {minGapSec} : {}), ...(subWindowSec !== undefined ? {subWindowSec} : {}), ...(minPeakDb !== undefined ? {minPeakDb} : {})};
  const rms = windowRms(pcm, sampleRate, g.subWindowSec);
  const minLen = Math.ceil(g.minGapSec / g.subWindowSec);
  const gaps = [];
  let start = -1;
  for (let w = 0; w < rms.length; w++) {
    const quiet = toDb(rms[w]) < g.gapThresholdDb;
    if (quiet && start < 0) start = w;
    if (!quiet && start >= 0) {
      if (w - start >= minLen) {
        const peak = Math.max(...rms.slice(start, w));
        gaps.push({startSec: Math.round(start * g.subWindowSec * 100) / 100, endSec: Math.round(w * g.subWindowSec * 100) / 100, peakDb: toDb(peak), audible: toDb(peak) >= g.minPeakDb});
      }
      start = -1;
    }
  }
  if (start >= 0 && rms.length - start >= minLen) {
    const peak = Math.max(...rms.slice(start));
    gaps.push({startSec: Math.round(start * g.subWindowSec * 100) / 100, endSec: Math.round(rms.length * g.subWindowSec * 100) / 100, peakDb: toDb(peak), audible: toDb(peak) >= g.minPeakDb});
  }
  return gaps;
}

// points 模式单点校验：窗口内 0.1 秒子窗口最大 RMS 为峰值；前后各 2 秒子窗口中位 RMS 为本底。
export function checkPoint(pcm, sampleRate, durationSec, t, {windowSec, subWindowSec, floorSec, minPeakDb, minAboveFloorDb} = {}) {
  const g = {...SFX_CHECK_DEFAULTS, ...(windowSec !== undefined ? {windowSec} : {}), ...(subWindowSec !== undefined ? {subWindowSec} : {}), ...(floorSec !== undefined ? {floorSec} : {}), ...(minPeakDb !== undefined ? {minPeakDb} : {}), ...(minAboveFloorDb !== undefined ? {minAboveFloorDb} : {})};
  const sub = Math.max(1, Math.floor(g.subWindowSec * sampleRate));
  const winStart = Math.max(0, t - g.windowSec), winEnd = Math.min(durationSec, t + g.windowSec);
  let peak = 0;
  for (let s = Math.floor(winStart * sampleRate); s < Math.floor(winEnd * sampleRate); s += sub) {
    peak = Math.max(peak, rmsOf(pcm, s, s + sub));
  }
  const floorSamples = [];
  const floorRanges = [
    [Math.max(0, t - g.floorSec - g.windowSec), Math.max(0, t - g.windowSec)],
    [Math.min(durationSec, t + g.windowSec), Math.min(durationSec, t + g.windowSec + g.floorSec)],
  ];
  for (const [a, b] of floorRanges) {
    for (let s = Math.floor(a * sampleRate); s < Math.floor(b * sampleRate); s += sub) {
      floorSamples.push(rmsOf(pcm, s, s + sub));
    }
  }
  const floor = median(floorSamples);
  const peakDb = toDb(peak), floorDb = toDb(floor);
  const reasons = [];
  if (peakDb < g.minPeakDb) reasons.push({code: 'SFX_TOO_QUIET', message: `窗口峰值 ${peakDb} dBFS < ${g.minPeakDb} dBFS。`});
  if (peakDb < floorDb + g.minAboveFloorDb) reasons.push({code: 'SFX_NOT_ABOVE_FLOOR', message: `窗口峰值 ${peakDb} dBFS 仅比本底 ${floorDb} dBFS 高 ${(Math.round((peakDb - floorDb) * 100) / 100)} dB（需 > ${g.minAboveFloorDb} dB 才可闻）。`});
  return {t, peakDb, floorDb, pass: reasons.length === 0, reasons};
}

function parsePoints(raw) {
  let arr;
  try {
    arr = JSON.parse(raw);
  } catch {
    throw makeError('ARGUMENT', '动作点 JSON 解析失败。');
  }
  if (!Array.isArray(arr) || !arr.length) throw makeError('ARGUMENT', '动作点 JSON 须为非空数组 [{t, label}]。');
  return arr.map((p, i) => {
    const t = Number(p?.t);
    if (!Number.isFinite(t) || t < 0) throw makeError('ARGUMENT', `第 ${i + 1} 个动作点时间无效：${JSON.stringify(p)}`);
    return {t, label: String(p?.label ?? `点 ${i + 1}`)};
  });
}

export async function runSfxCheck({video, points, mode = 'gaps', out} = {}) {
  if (!video) throw makeError('ARGUMENT', '必须提供 --video <mp4>');
  if (!out) throw makeError('ARGUMENT', '必须提供 --out <dir>');
  if (mode !== 'gaps' && mode !== 'points') throw makeError('ARGUMENT', `无效模式：${mode}（应为 gaps 或 points）。`);
  if (mode === 'points' && !points) throw makeError('ARGUMENT', 'points 模式必须提供 --points <json 文件>。');
  const absVideo = path.resolve(video);
  if (!fs.existsSync(absVideo)) throw makeError('VIDEO_NOT_FOUND', `找不到待检视频：${absVideo}`);
  const outDir = path.resolve(out);
  await fsp.mkdir(outDir, {recursive: true});

  const durationSec = probeDuration(absVideo);
  const {pcm, sampleRate} = decodeAudioPcm(absVideo, {});
  const base = {
    video: absVideo,
    durationSec: Math.round(durationSec * 1000) / 1000,
    mode,
    thresholds: {minPeakDb: SFX_CHECK_DEFAULTS.minPeakDb, minAboveFloorDb: SFX_CHECK_DEFAULTS.minAboveFloorDb, windowSec: SFX_CHECK_DEFAULTS.windowSec, gapThresholdDb: SFX_CHECK_DEFAULTS.gapThresholdDb, minGapSec: SFX_CHECK_DEFAULTS.minGapSec},
    note: '只验渲染后的真实音频；转场时间必须实测（静音气口或词级对齐），禁止拿配音段长累加估算。',
  };

  let report;
  if (mode === 'gaps') {
    const gaps = detectGaps(pcm, sampleRate, {});
    const audible = gaps.filter(g => g.audible).length;
    const reasons = [];
    if (!gaps.length) reasons.push({code: 'NO_TRANSITION_GAPS', message: '全片未检测到 ≥ 0.4 秒的静音气口：段与段之间没有呼吸空隙，转场音效无处安放。'});
    else if (audible === 0) reasons.push({code: 'SFX_MISSING_AT_TRANSITIONS', message: `检测到 ${gaps.length} 处静音气口，气口内最大峰值全部 < ${SFX_CHECK_DEFAULTS.minPeakDb} dBFS（最高 ${Math.max(...gaps.map(g => g.peakDb))} dBFS）：转场处没有任何可闻音效。`});
    report = {...base, ok: reasons.length === 0, status: reasons.length === 0 ? '通过' : '未通过', gapCount: gaps.length, audibleGapCount: audible, gaps, reasons};
  } else {
    const pointsPath = path.resolve(points);
    if (!fs.existsSync(pointsPath)) throw makeError('POINTS_NOT_FOUND', `找不到动作点文件：${pointsPath}`);
    const list = parsePoints(await fsp.readFile(pointsPath, 'utf8'));
    const results = list.map(p => ({...p, ...checkPoint(pcm, sampleRate, durationSec, p.t, {})}));
    const passed = results.filter(r => r.pass).length;
    report = {...base, ok: passed === results.length, status: passed === results.length ? '通过' : '未通过', pointCount: results.length, passedCount: passed, passRate: Math.round(passed / results.length * 1000) / 1000, points: results};
  }
  await fsp.writeFile(path.join(outDir, 'sfx-check-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  return report;
}

function parseCli(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--help' || tok === '-h') return {help: true};
    const val = argv[i + 1];
    if (!tok.startsWith('--') || val === undefined) throw makeError('ARGUMENT', `无效参数：${tok}`);
    i++;
    if (tok === '--video') opts.video = val;
    else if (tok === '--points') opts.points = val;
    else if (tok === '--mode') opts.mode = val;
    else if (tok === '--out') opts.out = val;
    else throw makeError('ARGUMENT', `不支持的参数：${tok}`);
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || !opts.video || !opts.out) {
    console.log('用法: node scripts/sfx-check.mjs --video <mp4> --out <dir> [--mode gaps|points] [--points <points.json>]');
    console.log('  gaps 模式（默认）：实测静音气口，校验气口内有无可闻音效。');
    console.log('  points 模式：points.json 格式 [{"t": 232.5, "label": "敲黑板"}]，时间须来自实测对齐。');
    return;
  }
  const report = await runSfxCheck(opts);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.ok) process.exitCode = 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'SFX_CHECK_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

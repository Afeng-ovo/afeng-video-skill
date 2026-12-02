#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 嘴型与像素活性探针（v2.3 复盘第一层门禁）：
// 抽取开场 0–10 秒每 0.5 秒一帧（20 帧），在紧贴嘴部的 ROI 内算每帧平均亮度
// （嘴张开 → 暗色口腔出现 → ROI 变暗；嘴闭合 → 肤色 → 变亮），
// 同时取同一 20 个窗口的音频 RMS 包络，校验嘴部活动是否真实跟随语音。
// 只验渲染后的真实画面，不验代码逻辑 —— 校准版“嘴不动却报已修复”和
// v2.3“四只眼却报抽帧通过”都是只验了代码/日志或只盯单一指标。
//
// 为什么不用逐帧差分：开场背景是旋转放射线、角色带呼吸浮动，整幅画面每帧
// 都有 25–35% 像素在变，差分信号全是背景运动，淹没了嘴部信号。
// 嘴部 ROI 平均亮度才是嘴开合的有效代理（精修版开场实测：亮度极差 8.34 灰阶，
// 开帧 11/20，与音频包络相关系数 0.42 —— 嘴在动、大致跟语音走，但跟随不严格）。
// 注意：ROI 必须落在嘴上。初版默认 ROI（0.46,0.51）实测落在脖子领带处，
// 那里亮度呈严格 2 秒周期循环（自相关 0.85），量到的根本不是嘴 ——
// 拼图必须肉眼核对 ROI 位置，位置错了探针结论全错。
// 默认 ROI 0.47,0.47,0.06,0.06 为精修版开场阿风嘴部实测位置（居中三人同框）；
// 其他开场布局必须用 --roi 重新指定。
// 判定（任一命中即 FAIL，exit code 2）：
//   MOUTH_FROZEN         ROI 亮度极差 < 0.2 灰阶（全程同一张脸）；
//   MOUTH_STUCK          开帧数为 0 或 20（卡死在一种状态）；
//   MOUTH_AUDIO_MISMATCH 嘴部张开度与音频包络 Pearson 相关系数 < 0.3
//                        （固定节奏切换、不跟语音）；
//   MOUTH_FIXED_RHYTHM   嘴部序列在 1–4 秒周期上强自相关（> 0.7），
//                        而音频在同一周期上无自相关（< 0.4）。
// 注意：MOUTH_AUDIO_MISMATCH 的 0.3 阈值暂定为 FAIL，待主人确认后可降级为 WARN。
// 默认 ROI 0.46,0.51,0.08,0.08 为精修版开场阿风嘴部实测位置（居中三人同框）；
// 其他开场布局必须用 --roi 重新指定，拼图可肉眼核对 ROI 是否落在嘴上。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

export const MOUTH_PROBE_DEFAULTS = Object.freeze({
  windowSec: 10,          // 探针窗口：开场 0–10 秒
  stepSec: 0.5,           // 每 0.5 秒一帧，共 20 帧
  roi: '0.47,0.47,0.06,0.06', // 默认 ROI：开场阿风嘴部（相对坐标 x,y,w,h）
  roiWidth: 160,          // ROI 内灰度取样宽
  roiHeight: 90,          // ROI 内灰度取样高
  darkThreshold: 90,      // 暗像素判定：灰度 < 90 视为口腔/阴影暗色
  minLumRange: 0.2,       // 亮度极差下限（灰阶）：低于此值视为全程静止
  minCorrelation: 0.3,    // 嘴部张开度与音频包络 Pearson 相关系数下限
  minPeriodAutocorr: 0.7, // 固定节律判定：嘴部序列自相关高于此值
  maxAudioAutocorr: 0.4,  // 固定节律判定：音频在同一周期上自相关低于此值
  periodLags: [2, 3, 4, 5, 6, 7, 8], // 候选周期：1–4 秒（以 0.5 秒帧计）
  sheetTileWidth: 256,    // 拼图单帧宽
  sheetTileHeight: 144,   // 拼图单帧高
});

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

function parseRoi(raw) {
  const parts = String(raw).split(',').map(Number);
  if (parts.length !== 4 || parts.some(v => !Number.isFinite(v) || v < 0 || v > 1)) {
    throw makeError('ARGUMENT', `无效 ROI（应为 x,y,w,h，0–1 相对坐标）：${raw}`);
  }
  const [x, y, w, h] = parts;
  if (w <= 0 || h <= 0 || x + w > 1 || y + h > 1) {
    throw makeError('ARGUMENT', `ROI 超出画面范围：${raw}`);
  }
  return {x, y, w, h};
}

function probeDuration(videoPath) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', videoPath], {encoding: 'utf8', windowsHide: true});
  const dur = Number(r.stdout);
  if (r.error || r.status !== 0 || !Number.isFinite(dur) || dur <= 0) {
    throw makeError('FFPROBE_FAILED', `无法读取视频时长：${videoPath}`);
  }
  return dur;
}

// ROI 内每帧平均亮度 + 暗像素占比：crop → fps=2 → signalstats YAVG。
// 亮度法不经 tblend，直接输出每帧一个值（20 帧输入 → 20 个值）。
function measureRoiSeries(video, {roi, windowSec, stepSec, roiWidth, roiHeight, darkThreshold}) {
  const r = parseRoi(roi);
  const fps = 1 / stepSec;
  const frames = Math.floor(windowSec / stepSec);
  const base = `crop=iw*${r.w}:ih*${r.h}:iw*${r.x}:ih*${r.y},fps=${fps},scale=${roiWidth}:${roiHeight}:flags=area,format=gray`;
  const run = vf => {
    const res = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-v', 'error', '-ss', '0', '-t', String(windowSec), '-i', video, '-map', '0:v:0', '-an', '-vf', vf, '-f', 'null', '-'],
      {encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true});
    if (res.error || res.status !== 0) {
      throw makeError('MOUTH_SERIES_FAILED', `抽取 ROI 亮度序列失败：${String(res.stderr || res.error?.message || '').trim()}`);
    }
    return [...String(res.stdout).matchAll(/lavfi\.signalstats\.YAVG=([0-9.]+)/g)].map(m => Number(m[1]));
  };
  const lum = run(`${base},signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`).slice(0, frames);
  const dark = run(`${base},lut=y='if(lt(val\\,${darkThreshold})\\,255\\,0)',signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`).slice(0, frames)
    .map(v => Math.round(v / 255 * 10000) / 100);
  if (lum.length < 5) {
    throw makeError('INSUFFICIENT_FRAMES', `ROI 亮度序列不足（仅 ${lum.length} 帧，窗口内至少需要 5 帧）。`);
  }
  return {lum, dark};
}

// 音频 RMS 包络：整段解码为 16kHz 单声道 s16le PCM，纯 Node 算每窗口 RMS（与 tts-voice.mjs 同法）。
// 返回每 0.5 秒窗口的线性 RMS（0–1），无音频轨时返回全 0 并置 audioMissing。
export function measureAudioRms(video, {windowSec, stepSec} = {}) {
  const g = {...MOUTH_PROBE_DEFAULTS, ...(windowSec ? {windowSec} : {}), ...(stepSec ? {stepSec} : {})};
  const windows = Math.floor(g.windowSec / g.stepSec);
  const res = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-v', 'error', '-ss', '0', '-t', String(g.windowSec), '-i', video, '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'],
    {maxBuffer: 64 * 1024 * 1024, windowsHide: true});
  if (res.error || res.status !== 0) {
    return {rms: new Array(windows).fill(0), audioMissing: true};
  }
  const pcm = res.stdout;
  const perWindow = Math.floor(16000 * g.stepSec);
  const rms = [];
  for (let w = 0; w < windows; w++) {
    const start = w * perWindow;
    let sumSq = 0, n = 0;
    for (let i = start; i < Math.min(start + perWindow, Math.floor(pcm.length / 2)); i++) {
      const v = pcm.readInt16LE(i * 2) / 32768;
      sumSq += v * v;
      n++;
    }
    rms.push(n ? Math.sqrt(sumSq / n) : 0);
  }
  return {rms, audioMissing: false};
}

export function pearson(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const mx = xs.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const my = ys.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0 || syy === 0) return 0;
  return sxy / Math.sqrt(sxx * syy);
}

// 滞后 lag 帧的自相关（-1–1）。固定节律的嘴部序列在周期处接近 1。
export function autocorr(a, lag) {
  if (a.length <= lag + 2) return 0;
  return pearson(a.slice(0, a.length - lag), a.slice(lag));
}

// 开/闭分类：亮度低于（最小值+最大值）/2 视为张开（暗色口腔出现）。
export function classifyFrames(lum) {
  const lo = Math.min(...lum), hi = Math.max(...lum);
  const threshold = (lo + hi) / 2;
  return {threshold, open: lum.map(v => v < threshold), range: hi - lo};
}

// 固定节律检测：在候选周期里找嘴部自相关最大的滞后；若嘴部强周期而音频无周期，
// 说明嘴按固定时钟切换、不跟语音。
export function detectFixedRhythm(openness, rms, {periodLags, minPeriodAutocorr, maxAudioAutocorr} = {}) {
  const g = {...MOUTH_PROBE_DEFAULTS, ...(periodLags ? {periodLags} : {}), ...(minPeriodAutocorr !== undefined ? {minPeriodAutocorr} : {}), ...(maxAudioAutocorr !== undefined ? {maxAudioAutocorr} : {})};
  let best = null;
  for (const lag of g.periodLags) {
    const mouthAc = autocorr(openness, lag);
    const audioAc = autocorr(rms, lag);
    if (!best || mouthAc > best.mouthAutocorr) best = {lag, periodSec: lag * 0.5, mouthAutocorr: mouthAc, audioAutocorr: audioAc};
  }
  return {...best, fixed: best.mouthAutocorr > g.minPeriodAutocorr && best.audioAutocorr < g.maxAudioAutocorr};
}

async function buildContactSheet(video, {roi, windowSec, stepSec, sheetTileWidth, sheetTileHeight, outDir}) {
  const r = parseRoi(roi);
  const frames = Math.floor(windowSec / stepSec);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'afeng-mouth-'));
  const sheetPath = path.join(outDir, 'mouth-contact-sheet.png');
  try {
    const vf = `crop=iw*${r.w}:ih*${r.h}:iw*${r.x}:ih*${r.y},fps=${1 / stepSec},scale=${sheetTileWidth}:${sheetTileHeight}:force_original_aspect_ratio=decrease,pad=${sheetTileWidth}:${sheetTileHeight}:(ow-iw)/2:(oh-ih)/2:color=#111111`;
    const ex = spawnSync('ffmpeg', ['-y', '-hide_banner', '-v', 'error', '-ss', '0', '-t', String(windowSec), '-i', video, '-map', '0:v:0', '-an', '-vf', vf, '-frames:v', String(frames), path.join(tmpDir, 'tile_%d.png')],
      {encoding: 'utf8', windowsHide: true});
    if (ex.error || ex.status !== 0) {
      throw makeError('CONTACT_FRAME_FAILED', `抽取嘴部特写帧失败：${String(ex.stderr || ex.error?.message || '').trim()}`);
    }
    const tileRes = spawnSync('ffmpeg', ['-y', '-hide_banner', '-v', 'error', '-i', path.join(tmpDir, 'tile_%d.png'), '-vf', 'tile=5x4', '-frames:v', '1', sheetPath],
      {encoding: 'utf8', windowsHide: true});
    if (tileRes.error || tileRes.status !== 0) {
      throw makeError('CONTACT_TILE_FAILED', `拼接 5x4 嘴部拼图失败：${String(tileRes.stderr || tileRes.error?.message || '').trim()}`);
    }
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
  return sheetPath;
}

export async function runMouthProbe({video, roi, out, windowSec, stepSec} = {}) {
  if (!video) throw makeError('ARGUMENT', '必须提供 --video <mp4>');
  if (!out) throw makeError('ARGUMENT', '必须提供 --out <dir>');
  const absVideo = path.resolve(video);
  if (!fs.existsSync(absVideo)) throw makeError('VIDEO_NOT_FOUND', `找不到待检视频：${absVideo}`);
  const outDir = path.resolve(out);
  await fsp.mkdir(outDir, {recursive: true});
  const g = {...MOUTH_PROBE_DEFAULTS, ...(roi ? {roi} : {}), ...(windowSec ? {windowSec} : {}), ...(stepSec ? {stepSec} : {})};
  const durationSec = probeDuration(absVideo);
  if (durationSec < g.windowSec) {
    throw makeError('VIDEO_TOO_SHORT', `视频仅 ${durationSec}s，短于探针窗口 ${g.windowSec}s。`);
  }

  const {lum, dark} = measureRoiSeries(absVideo, g);
  const {rms, audioMissing} = measureAudioRms(absVideo, g);
  const {threshold, open, range} = classifyFrames(lum);
  const openCount = open.filter(Boolean).length;
  // 张开度 = 亮度取反（越暗越张开），与音频包络对齐到同一窗口。
  const openness = lum.map(v => -v);
  const correlation = pearson(openness, rms);
  const rhythm = detectFixedRhythm(openness, rms, g);

  const frames = lum.map((v, i) => ({
    frame: i,
    t: Math.round(i * g.stepSec * 1000) / 1000,
    lum: Math.round(v * 100) / 100,
    darkPct: dark[i],
    open: open[i],
    rms: Math.round((rms[i] ?? 0) * 10000) / 10000,
  }));

  const reasons = [];
  if (range < g.minLumRange) reasons.push({code: 'MOUTH_FROZEN', message: `ROI 亮度极差仅 ${range.toFixed(2)} 灰阶（< ${g.minLumRange}），画面全程静止（嘴一次没动）。`});
  if (openCount === 0 || openCount === lum.length) reasons.push({code: 'MOUTH_STUCK', message: `开帧数 ${openCount}/${lum.length}，嘴型卡死在一种状态。`});
  if (!audioMissing && correlation < g.minCorrelation) {
    reasons.push({code: 'MOUTH_AUDIO_MISMATCH', message: `嘴部张开度与音频包络相关系数 ${correlation.toFixed(3)} < ${g.minCorrelation}，疑似固定节奏切换、未跟随语音能量。`, note: 'MOUTH_AUDIO_MISMATCH 的 0.3 阈值暂定为 FAIL，待主人确认后可降级为 WARN。'});
  }
  if (rhythm.fixed) {
    reasons.push({code: 'MOUTH_FIXED_RHYTHM', message: `嘴部序列在 ${rhythm.periodSec}s 周期上自相关 ${rhythm.mouthAutocorr.toFixed(2)}，而同期音频在同一周期上自相关仅 ${rhythm.audioAutocorr.toFixed(2)}——嘴按固定时钟切换，不跟语音走。`});
  }
  if (audioMissing) reasons.push({code: 'AUDIO_MISSING', message: '未检测到音频轨，无法校验嘴型与语音的跟随关系（按 FAIL 计）。'});

  const ok = reasons.length === 0;
  const sheetPath = await buildContactSheet(absVideo, {...g, outDir});
  const report = {
    ok,
    status: ok ? '通过' : '未通过',
    video: absVideo,
    durationSec: Math.round(durationSec * 1000) / 1000,
    roi: g.roi,
    windowSec: g.windowSec,
    stepSec: g.stepSec,
    threshold: Math.round(threshold * 100) / 100,
    lumRange: Math.round(range * 100) / 100,
    openCount,
    frameCount: lum.length,
    correlation: Math.round(correlation * 1000) / 1000,
    fixedRhythm: rhythm,
    audioMissing,
    contactSheet: sheetPath,
    frames,
    reasons,
    note: '探针只验渲染后的真实画面与真实音频；请用 read_file 查看 mouth-contact-sheet.png 肉眼复核 20 帧嘴型与 ROI 位置。',
  };
  await fsp.writeFile(path.join(outDir, 'mouth-probe-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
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
    else if (tok === '--roi') opts.roi = val;
    else if (tok === '--out') opts.out = val;
    else throw makeError('ARGUMENT', `不支持的参数：${tok}`);
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || !opts.video || !opts.out) {
    console.log('用法: node scripts/mouth-probe.mjs --video <mp4> --out <dir> [--roi x,y,w,h]');
    console.log('  默认 ROI 0.47,0.47,0.06,0.06（精修版开场阿风嘴部实测位置）；开场 0–10 秒每 0.5 秒一帧。');
    return;
  }
  const report = await runMouthProbe(opts);
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (!report.ok) process.exitCode = 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'MOUTH_PROBE_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

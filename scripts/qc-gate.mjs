#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 客观质量门禁：运行 stillness.mjs（逐帧静止/2秒构图/一帧换场）并生成 3×2 关键帧接触表。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {measureStillness, scoreStillness} from './stillness.mjs';

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

function parseWindows(raw) {
  if (!raw) return [];
  return String(raw).split(',').map(s => s.trim()).filter(Boolean).map(item => {
    const [a, b] = item.split('-').map(Number);
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) {
      throw makeError('ARGUMENT', `无效读字区间（应为 t0-t1）：${item}`);
    }
    return {t0: a, t1: b};
  });
}

function parseCuts(raw) {
  if (!raw) return [];
  return String(raw).split(',').map(s => s.trim()).filter(Boolean).map(v => {
    const t = Number(v);
    if (!Number.isFinite(t) || t < 0) throw makeError('ARGUMENT', `无效切点秒数：${v}`);
    return t;
  });
}

function probeDuration(videoPath) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', videoPath], {encoding: 'utf8', windowsHide: true});
  const dur = Number(r.stdout);
  if (r.error || r.status !== 0 || !Number.isFinite(dur) || dur <= 0) {
    throw makeError('FFPROBE_FAILED', `无法读取视频时长：${videoPath}`);
  }
  return dur;
}

export async function runQcGate({video, out, reading = '', cut = ''}) {
  if (!video) throw makeError('ARGUMENT', '必须提供 --video <mp4>');
  if (!out) throw makeError('ARGUMENT', '必须提供 --out <qc-dir>');

  const absVideo = path.resolve(video);
  if (!fs.existsSync(absVideo)) throw makeError('VIDEO_NOT_FOUND', `找不到待检视频：${absVideo}`);
  const outDir = path.resolve(out);
  await fsp.mkdir(outDir, {recursive: true});

  const readings = parseWindows(reading);
  const cuts = parseCuts(cut);

  // 1. Objective stillness, composition-hold & hard-cut gate
  const measured = measureStillness(absVideo);
  const report = scoreStillness({...measured, readings, cuts});
  const stillnessPath = path.join(outDir, 'stillness-report.json');
  await fsp.writeFile(stillnessPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  // 2. 6-frame contact sheet (0.1s, 18%, 38%, 58%, 78%, end-0.25s)
  const durationSec = probeDuration(absVideo);
  const timestamps = [
    Math.min(0.1, durationSec * 0.08),
    durationSec * 0.18,
    durationSec * 0.38,
    durationSec * 0.58,
    durationSec * 0.78,
    Math.max(0, durationSec - 0.25),
  ].map(t => Math.max(0, Math.min(Math.max(0, durationSec - 0.04), t)));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'afeng-qc-'));
  const contactSheetPath = path.join(outDir, 'contact-sheet.png');
  try {
    for (let i = 0; i < timestamps.length; i++) {
      const frameFile = path.join(tmpDir, `tile_${i + 1}.png`);
      const r = spawnSync(
        'ffmpeg',
        ['-y', '-hide_banner', '-v', 'error', '-ss', timestamps[i].toFixed(3), '-i', absVideo, '-frames:v', '1', '-vf', 'scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2:color=#111111', frameFile],
        {encoding: 'utf8', windowsHide: true},
      );
      if (r.error || r.status !== 0) {
        throw makeError('CONTACT_FRAME_FAILED', `抽取 QC 样本帧失败：${String(r.stderr || r.error?.message || '').trim()}`);
      }
    }
    const tileRes = spawnSync(
      'ffmpeg',
      ['-y', '-hide_banner', '-v', 'error', '-i', path.join(tmpDir, 'tile_%d.png'), '-vf', 'tile=3x2', '-frames:v', '1', contactSheetPath],
      {encoding: 'utf8', windowsHide: true},
    );
    if (tileRes.error || tileRes.status !== 0) {
      throw makeError('CONTACT_TILE_FAILED', `拼接 3x2 接触表失败：${String(tileRes.stderr || tileRes.error?.message || '').trim()}`);
    }
  } finally {
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }

  const passed = report.status === '通过';
  const summary = {
    ok: passed,
    status: report.status,
    video: absVideo,
    durationSec: Math.round(durationSec * 1000) / 1000,
    stillnessReport: stillnessPath,
    contactSheet: contactSheetPath,
    sampleTimestamps: timestamps.map(t => Math.round(t * 1000) / 1000),
    measured: report.measured,
    reasons: report.reasons,
    note: '客观门禁仅验证静止、构图推进与硬切；请用 read_file 查看 contact-sheet.png，最终 1× 观感由用户确认。',
  };
  await fsp.writeFile(path.join(outDir, 'qc-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
  return summary;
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
    else if (tok === '--out') opts.out = val;
    else if (tok === '--reading') opts.reading = val;
    else if (tok === '--cut') opts.cut = val;
    else throw makeError('ARGUMENT', `不支持的参数：${tok}`);
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || !opts.video || !opts.out) {
    console.log('用法: node scripts/qc-gate.mjs --video <mp4> --out <qc-dir> [--reading 1.2-3.0,5.5-7.0] [--cut 12.4]');
    return;
  }
  const summary = await runQcGate(opts);
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  if (!summary.ok) process.exitCode = 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'QC_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

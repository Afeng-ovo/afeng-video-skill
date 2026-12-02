#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 抖音优先一站式交付打包验收器（package-delivery.mjs）：
// 收拢带字幕 MP4 + .srt + 横版 1600x1200 + 竖版 1080x1440 + 发布文案（含 #话题），校验尺寸/合规词/盘符余量后输出 delivery-manifest.json。
// 清单（v2.3 复盘补强，根因 H）：每次交付必须带唯一版本号、每文件 sha256 与本次变更摘要，
// 汇报只准引用清单里的实际文件名 —— v2.3 之前回报里的文件名在 zip 里不存在、两个“V2.1”撞车，都是无清单的后果。
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {PLATFORM_SENSITIVE_RE} from './timeline.mjs';

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

function probeMedia(filePath) {
  const res = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height', '-of', 'json', filePath], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (res.error || res.status !== 0) {
    throw makeError('PROBE_FAILED', `ffprobe 检测失败 (${filePath})：${String(res.stderr || res.error?.message || '').trim()}`);
  }
  return JSON.parse(String(res.stdout || '{}'));
}

async function checkDiskFreeGb(targetDir) {
  const root = path.parse(path.resolve(targetDir)).root || path.resolve(targetDir);
  try {
    const st = await fsp.statfs(root);
    const bsize = Number(st.bsize) || 4096;
    const freeBytes = Number(st.bavail ?? st.bfree ?? 0) * bsize;
    return +(freeBytes / (1024 ** 3)).toFixed(2);
  } catch {
    return null;
  }
}

async function copyIfDistinct(src, destDir) {
  const absSrc = path.resolve(src);
  const absDst = path.resolve(destDir, path.basename(absSrc));
  if (absSrc.toLowerCase() !== absDst.toLowerCase()) {
    await fsp.copyFile(absSrc, absDst);
  }
  const st = await fsp.stat(absDst);
  const sha256 = crypto.createHash('sha256').update(await fsp.readFile(absDst)).digest('hex');
  return {file: absDst, name: path.basename(absDst), bytes: st.size, sha256};
}

export async function packageDelivery({bundleDir, video, srt, coverH, coverV, copy, version, changes}) {
  if (!bundleDir || !video || !srt || !coverH || !coverV || !copy) {
    throw makeError('ARGUMENT', '缺少必填参数：--bundle-dir / --video / --srt / --cover-h / --cover-v / --copy');
  }

  const absBundle = path.resolve(bundleDir);
  await fsp.mkdir(absBundle, {recursive: true});

  const warnings = [];
  const freeGb = await checkDiskFreeGb(absBundle);
  if (freeGb !== null) {
    if (freeGb < 1) throw makeError('LOW_DISK_SPACE', `目标盘可用空间仅 ${freeGb} GB（<1 GB），无法安全打包。`);
    if (freeGb < 10) warnings.push(`目标目录所在磁盘剩余 ${freeGb} GB（<10 GB），建议改放 D 盘。`);
  }

  for (const [label, p] of [['video', video], ['srt', srt], ['coverH', coverH], ['coverV', coverV], ['copy', copy]]) {
    if (!fs.existsSync(path.resolve(p))) {
      throw makeError('ASSET_MISSING', `缺少交付物 (${label})：${path.resolve(p)}`);
    }
  }

  const vInfo = probeMedia(path.resolve(video));
  const vStream = (vInfo.streams || []).find(s => s.codec_type === 'video');
  const aStream = (vInfo.streams || []).find(s => s.codec_type === 'audio');
  if (!vStream || !aStream) {
    throw makeError('INVALID_VIDEO', `视频文件必须同时包含视频流与音频流：${video}`);
  }

  const srtRaw = await fsp.readFile(path.resolve(srt), 'utf8');
  const cueMatches = srtRaw.match(/-->/g) || [];
  if (cueMatches.length === 0) {
    throw makeError('EMPTY_SRT', `SRT 字幕文件无有效时间轴条目：${srt}`);
  }

  const hInfo = probeMedia(path.resolve(coverH));
  const hStream = (hInfo.streams || []).find(s => s.codec_type === 'video');
  if (!hStream || Number(hStream.width) !== 1600 || Number(hStream.height) !== 1200) {
    throw makeError('INVALID_COVER_DIMENSIONS', `横版封面尺寸必须为 1600x1200，实测：${hStream?.width}x${hStream?.height}`);
  }

  const vCovInfo = probeMedia(path.resolve(coverV));
  const vCovStream = (vCovInfo.streams || []).find(s => s.codec_type === 'video');
  if (!vCovStream || Number(vCovStream.width) !== 1080 || Number(vCovStream.height) !== 1440) {
    throw makeError('INVALID_COVER_DIMENSIONS', `竖版封面尺寸必须为 1080x1440，实测：${vCovStream?.width}x${vCovStream?.height}`);
  }

  const copyRaw = await fsp.readFile(path.resolve(copy), 'utf8');
  if (PLATFORM_SENSITIVE_RE.test(copyRaw)) {
    throw makeError('PLATFORM_SENSITIVE_WORD', '发布标题/文案包含平台高危词（VPN/梯子/科学上网/翻墙），已拦截打包。');
  }
  const hashtags = (copyRaw.match(/#[\u4e00-\u9fffA-Za-z0-9_]{2,}/g) || []);
  if (hashtags.length < 3) {
    throw makeError('INSUFFICIENT_HASHTAGS', `发布文案至少需包含 3 个 #话题 标签，当前仅检测到 ${hashtags.length} 个。`);
  }

  const packagedVideo = await copyIfDistinct(video, absBundle);
  const packagedSrt = await copyIfDistinct(srt, absBundle);
  const packagedCoverH = await copyIfDistinct(coverH, absBundle);
  const packagedCoverV = await copyIfDistinct(coverV, absBundle);
  const packagedCopy = await copyIfDistinct(copy, absBundle);

  const manifest = {
    ok: true,
    version: version ?? null,
    changes: Array.isArray(changes) ? changes.join('; ') : (changes ?? null),
    packagedAt: new Date().toISOString(),
    bundleDir: absBundle,
    diskFreeGb: freeGb,
    warnings,
    files: {
      video: {...packagedVideo, width: Number(vStream.width), height: Number(vStream.height), durationSec: Number(vInfo.format?.duration || 0)},
      srt: {...packagedSrt, cueCount: cueMatches.length},
      coverHorizontal: {...packagedCoverH, width: 1600, height: 1200},
      coverVertical: {...packagedCoverV, width: 1080, height: 1440},
      copy: {...packagedCopy, hashtagCount: hashtags.length},
    },
  };

  const manifestPath = path.join(absBundle, 'delivery-manifest.json');
  await fsp.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return {...manifest, manifestPath};
}

function parseCli(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--help' || tok === '-h') return {help: true};
    const val = argv[i + 1];
    if (!tok.startsWith('--') || val === undefined) throw makeError('ARGUMENT', `无效或缺失参数值的选项：${tok}`);
    i++;
    switch (tok) {
      case '--bundle-dir': opts.bundleDir = val; break;
      case '--video': opts.video = val; break;
      case '--srt': opts.srt = val; break;
      case '--cover-h': opts.coverH = val; break;
      case '--cover-v': opts.coverV = val; break;
      case '--copy': opts.copy = val; break;
      case '--version': opts.version = val; break;
      case '--changes': opts.changes = val; break;
      default: throw makeError('ARGUMENT', `不支持的选项：${tok}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || !opts.bundleDir) {
    console.log('用法: node scripts/package-delivery.mjs --bundle-dir <目录> --video <带字幕.mp4> --srt <sub.srt> --cover-h <1600x1200.png> --cover-v <1080x1440.png> --copy <文案.md> [--version <版本号> --changes <变更摘要>]');
    return;
  }
  const res = await packageDelivery(opts);
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'PACKAGE_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

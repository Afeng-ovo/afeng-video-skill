#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// L1 轻量哈希状态机（timeline.json）：追踪每拍文稿/音频/场景/渲染产物 sha256，上游变更自动标脏下游。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const PROJECT_DIRS = [
  '00_参考拆解',
  '01_口播与配音',
  '02_素材与图标',
  '03_分段场景',
  '04_渲染与质检',
];

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

export function hashText(text) {
  return crypto.createHash('sha256').update(String(text || '').replace(/\r\n/g, '\n').trim(), 'utf8').digest('hex');
}

export function hashFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

export function parseEditableScript(markdownText) {
  const raw = String(markdownText || '').replace(/\r\n/g, '\n');
  // If Section A exists, restrict parsing to Section A before Section B
  let scope = raw;
  const secA = raw.match(/##\s*区块\s*A[^\n]*\n([\s\S]*?)(?=\n---\s*\n|\n##\s*区块\s*B|$)/);
  if (secA) scope = secA[1];

  const headingRe = /^###\s*\[(P\d+[^\]]*)\]\s*(.*)$/gm;
  const matches = [...scope.matchAll(headingRe)];
  if (!matches.length) {
    // Fallback: single segment from plain text
    const clean = scope.trim();
    if (!clean) return [];
    return [{id: 'P01', title: '口播正文', text: clean}];
  }

  const segments = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : scope.length;
    const body = scope
      .slice(start, end)
      .split('\n')
      .filter(line => !line.trim().startsWith('>'))
      .join('\n')
      .trim();
    segments.push({
      id: m[1].trim(),
      title: (m[2] || '').trim() || m[1].trim(),
      text: body,
    });
  }
  return segments;
}

const CN_DIGITS = {零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10};

export function parseClaimedDurationSec(text) {
  const s = String(text || '');
  if (/半\s*(?:个)?小时/.test(s)) return {label: '半小时', seconds: 1800};
  const m = s.match(/([一二两三四五六七八九十]+|[1-9]\d?)\s*分钟/);
  if (!m) return null;
  const rawNum = m[1];
  let mins = NaN;
  if (/^\d+$/.test(rawNum)) {
    mins = Number(rawNum);
  } else if (rawNum.length === 1) {
    mins = CN_DIGITS[rawNum] ?? NaN;
  } else if (rawNum.startsWith('十') && rawNum.length === 2) {
    mins = 10 + (CN_DIGITS[rawNum[1]] ?? NaN);
  } else if (rawNum.endsWith('十') && rawNum.length === 2) {
    mins = (CN_DIGITS[rawNum[0]] ?? NaN) * 10;
  } else if (rawNum.length === 3 && rawNum[1] === '十') {
    mins = (CN_DIGITS[rawNum[0]] ?? NaN) * 10 + (CN_DIGITS[rawNum[2]] ?? NaN);
  }
  if (!Number.isFinite(mins) || mins <= 0 || mins > 30) return null;
  return {label: m[0], seconds: mins * 60};
}

export function checkTimelineDurationClaims(tl) {
  const segs = Array.isArray(tl?.segments) ? tl.segments : [];
  const totalSec = segs.reduce((sum, s) => sum + (Number(s?.durationSec) || 0), 0);
  const issues = [];
  if (totalSec <= 0) return issues;
  for (const seg of segs) {
    const claim = parseClaimedDurationSec(seg.text || '');
    if (!claim) continue;
    const relDiff = Math.abs(claim.seconds - totalSec) / totalSec;
    if (relDiff > 0.20) {
      issues.push({
        code: 'HARDCODED_DURATION_MISMATCH',
        segmentId: seg.id,
        claimedSec: claim.seconds,
        actualSec: Math.round(totalSec * 10) / 10,
        message: `${seg.id} 口播硬写时长“${claim.label}”（${claim.seconds}s），与实际音频总长 ${totalSec.toFixed(1)}s 偏差达 ${Math.round(relDiff * 100)}%（>20%），必须改为“这期视频”或与真实时长对齐。`,
      });
    }
  }
  return issues;
}

export const PLATFORM_SENSITIVE_RE = /(?:\bVPN\b|梯子|科学上网|翻墙)/i;

export function lintScript(markdownText, {targetCps = 4.0} = {}) {
  const segments = parseEditableScript(markdownText);
  const errors = [];
  const warnings = [];

  if (!segments.length) {
    errors.push({code: 'EMPTY_SCRIPT', segmentId: null, message: '未解析出任何口播拍（需包含 ### [P01] 标题结构）。'});
  }

  let totalChars = 0;
  for (const seg of segments) {
    const raw = String(seg.text || '').trim();
    const cleanChars = raw.replace(/[\s，。！？、；：“”‘’"',.!?;:…—\-]/g, '').length;
    totalChars += cleanChars;

    if (!raw || cleanChars === 0) {
      errors.push({code: 'EMPTY_SEGMENT', segmentId: seg.id, message: `${seg.id} 口播正文为空。`});
      continue;
    }
    if (/[（()）]/.test(raw)) {
      errors.push({code: 'EDITORIAL_PARENS_IN_SPOKEN', segmentId: seg.id, message: `${seg.id} 正文包含括号，易被 TTS 误读或混入修稿批注。`});
    }
    if (PLATFORM_SENSITIVE_RE.test(raw)) {
      warnings.push({code: 'PLATFORM_SENSITIVE_WORD', segmentId: seg.id, message: `${seg.id} 含平台高危词（VPN/梯子/科学上网/翻墙），抖音/小红书向建议改用中性技术词。`});
    }
    if (/0基础/.test(raw)) {
      warnings.push({code: 'TTS_NUMERAL_SHORTHAND', segmentId: seg.id, message: `${seg.id} 含“0基础”，建议改为“零基础”以防 TTS 误读。`});
    }
    if (cleanChars > 100) {
      warnings.push({code: 'OVERSIZED_SEGMENT', segmentId: seg.id, message: `${seg.id} 正文达 ${cleanChars} 字（>100 字），建议拆拍以利分段节奏与增量重渲。`});
    }
  }

  const estimatedSec = totalChars > 0 ? Math.round((totalChars / targetCps) * 10) / 10 : 0;
  if (estimatedSec > 0) {
    for (const seg of segments) {
      const claim = parseClaimedDurationSec(seg.text || '');
      if (claim) {
        const relDiff = Math.abs(claim.seconds - estimatedSec) / estimatedSec;
        if (relDiff > 0.35) {
          errors.push({
            code: 'HARDCODED_DURATION_MISMATCH',
            segmentId: seg.id,
            message: `${seg.id} 含硬写时长“${claim.label}”（${claim.seconds}s），与估算总时长 ${estimatedSec}s 偏差超 35%，请改为“这期视频”。`,
          });
        } else if (relDiff > 0.20) {
          warnings.push({
            code: 'HARDCODED_DURATION_MISMATCH',
            segmentId: seg.id,
            message: `${seg.id} 含硬写时长“${claim.label}”（${claim.seconds}s），与估算总时长 ${estimatedSec}s 偏差超 20%，建议改为“这期视频”。`,
          });
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      segmentCount: segments.length,
      totalChars,
      estimatedSec,
    },
  };
}

function makeDefaultSegment({id, title, text = ''}) {
  return {
    id,
    title: title || id,
    hookOrGoal: '',
    layer: 'mg',
    text,
    textHash: hashText(text),
    audioPath: null,
    audioHash: null,
    rmsPath: null,
    durationSec: null,
    startSec: 0,
    endSec: null,
    words: [],
    bigTitle: '',
    brandAssets: [],
    afengPose: '讲解指右态',
    sceneHtml: null,
    sceneHash: null,
    renderPath: null,
    renderHash: null,
    dirty: {
      audio: Boolean(text),
      render: true,
      qc: true,
    },
    qc: {
      status: 'pending',
      stillnessReport: null,
      contactSheet: null,
    },
  };
}

function resolveMaybeRelative(projectRoot, filePath) {
  if (!filePath) return null;
  return path.isAbsolute(filePath) ? filePath : path.resolve(projectRoot, filePath);
}

export function computeSnapshotHash(tl) {
  const summary = (tl.segments || []).map(s => ({
    id: s.id,
    textHash: s.textHash,
    audioHash: s.audioHash,
    sceneHash: s.sceneHash,
    renderHash: s.renderHash,
    qcStatus: s.qc?.status || 'pending',
  }));
  return hashText(JSON.stringify(summary));
}

export function computeDirectorHash(tl, projectRoot) {
  const storyboardPath = projectRoot ? path.join(projectRoot, '02_导演分镜表.md') : null;
  const sbHash = storyboardPath ? hashFile(storyboardPath) : null;
  return hashText(JSON.stringify({
    segments: (tl.segments || []).map(s => [s.id, s.textHash]),
    storyboardHash: sbHash,
  }));
}

export function syncTimeline(tl, projectRoot) {
  const next = structuredClone(tl);
  const gapSec = Math.max(0, Number(next.voice?.breathGapMs ?? 150) / 1000);
  let cursor = 0;

  for (const seg of next.segments) {
    seg.dirty = seg.dirty || {audio: true, render: true, qc: true};
    seg.qc = seg.qc || {status: 'pending', stillnessReport: null, contactSheet: null};

    const currentTextHash = hashText(seg.text || '');
    if (seg.textHash !== currentTextHash) {
      seg.textHash = currentTextHash;
      seg.dirty.audio = true;
      seg.dirty.render = true;
      seg.dirty.qc = true;
    }

    const absAudio = resolveMaybeRelative(projectRoot, seg.audioPath);
    const currentAudioHash = hashFile(absAudio);
    if (!absAudio || !currentAudioHash) {
      if (seg.audioHash !== null) {
        seg.audioHash = null;
        seg.dirty.render = true;
        seg.dirty.qc = true;
      }
      seg.dirty.audio = true;
    } else {
      if (seg.audioHash !== currentAudioHash) {
        seg.audioHash = currentAudioHash;
        seg.dirty.render = true;
        seg.dirty.qc = true;
      }
      seg.dirty.audio = false;
    }

    const absScene = resolveMaybeRelative(projectRoot, seg.sceneHtml);
    const currentSceneHash = hashFile(absScene);
    if (absScene && currentSceneHash && seg.sceneHash !== currentSceneHash) {
      seg.sceneHash = currentSceneHash;
      seg.dirty.render = true;
      seg.dirty.qc = true;
    }

    const absRender = resolveMaybeRelative(projectRoot, seg.renderPath);
    const currentRenderHash = hashFile(absRender);
    if (!absRender || !currentRenderHash) {
      if (seg.renderHash !== null) {
        seg.renderHash = null;
        seg.dirty.qc = true;
      }
      seg.dirty.render = true;
    } else if (seg.renderHash !== currentRenderHash) {
      seg.renderHash = currentRenderHash;
      seg.dirty.qc = true;
      seg.dirty.render = false;
    } else if (!seg.dirty.audio) {
      // Only keep render clean if upstream audio/scene didn't dirty it
      seg.dirty.render = Boolean(seg.dirty.render);
    }

    const absQc = resolveMaybeRelative(projectRoot, seg.qc.stillnessReport);
    if (!absQc || !fs.existsSync(absQc)) {
      seg.dirty.qc = true;
    } else if (!seg.dirty.render && seg.qc.status === 'passed') {
      seg.dirty.qc = false;
    } else {
      seg.dirty.qc = true;
    }

    const dur = Number(seg.durationSec);
    if (Number.isFinite(dur) && dur > 0) {
      seg.startSec = Math.round(cursor * 1000) / 1000;
      seg.endSec = Math.round((cursor + dur) * 1000) / 1000;
      cursor = seg.endSec + gapSec;
    } else {
      seg.startSec = Math.round(cursor * 1000) / 1000;
      seg.endSec = null;
    }
  }

  // Invalidate gate approvals if text/audio/render snapshots drifted
  const gates = next.gates || {};
  if (!gates.gateDirectorApproved) {
    gates.gateDirectorApproved = {approved: false, approvedAt: null, evidence: null, snapshotHash: null, stale: false};
  }
  if (gates.gate1ScriptApproved?.approved) {
    const scriptSig = hashText(JSON.stringify(next.segments.map(s => [s.id, s.textHash])));
    if (gates.gate1ScriptApproved.snapshotHash && gates.gate1ScriptApproved.snapshotHash !== scriptSig) {
      gates.gate1ScriptApproved.stale = true;
    } else {
      gates.gate1ScriptApproved.stale = false;
    }
  }
  if (gates.gateDirectorApproved?.approved) {
    const dSig = computeDirectorHash(next, projectRoot);
    gates.gateDirectorApproved.stale = Boolean(gates.gateDirectorApproved.snapshotHash && gates.gateDirectorApproved.snapshotHash !== dSig);
  }
  if (gates.gate2VoiceAndLookApproved?.approved) {
    const vSig = hashText(JSON.stringify(next.segments.map(s => [s.id, s.audioHash, s.sceneHash])));
    gates.gate2VoiceAndLookApproved.stale = Boolean(gates.gate2VoiceAndLookApproved.snapshotHash && gates.gate2VoiceAndLookApproved.snapshotHash !== vSig);
  }
  if (gates.gate3FinalWatchApproved?.approved) {
    const fSig = computeSnapshotHash(next);
    gates.gate3FinalWatchApproved.stale = Boolean(gates.gate3FinalWatchApproved.snapshotHash && gates.gate3FinalWatchApproved.snapshotHash !== fSig);
  }
  next.gates = gates;
  next.updatedAt = new Date().toISOString();
  return next;
}

export async function initTimeline({project, name, script}) {
  if (!project) throw makeError('ARGUMENT', '必须提供 --project <目录>');
  const root = path.resolve(project);
  await fsp.mkdir(root, {recursive: true});
  for (const d of PROJECT_DIRS) await fsp.mkdir(path.join(root, d), {recursive: true});

  const tlPath = path.join(root, 'timeline.json');
  if (fs.existsSync(tlPath)) {
    throw makeError('ALREADY_EXISTS', `timeline.json 已存在（${tlPath}）；请改用 sync/status 或新目录。`);
  }

  let segments = [makeDefaultSegment({id: 'P01', title: '开场钩子', text: ''})];
  let scriptLint = null;
  if (script) {
    const scriptPath = path.resolve(script);
    const md = await fsp.readFile(scriptPath, 'utf8');
    scriptLint = lintScript(md);
    const parsed = parseEditableScript(md);
    if (parsed.length) segments = parsed.map(makeDefaultSegment);
  }

  const base = {
    schemaVersion: 1,
    projectName: name || path.basename(root),
    profile: 'afeng-neobrutalism-v1',
    createdAt: new Date().toISOString(),
    output: {width: 1920, height: 1080, fps: 30},
    voice: {
      provider: 'index-tts',
      refWav: 'D:\\AI\\index-tts\\examples\\afeng_lanye_opening.wav',
      targetLufs: -16,
      breathGapMs: 150,
    },
    gates: {
      gate1ScriptApproved: {approved: false, approvedAt: null, evidence: null, snapshotHash: null, stale: false},
      gateDirectorApproved: {approved: false, approvedAt: null, evidence: null, snapshotHash: null, stale: false},
      gate2VoiceAndLookApproved: {approved: false, approvedAt: null, evidence: null, snapshotHash: null, stale: false},
      gate3FinalWatchApproved: {approved: false, approvedAt: null, evidence: null, snapshotHash: null, stale: false},
    },
    segments,
  };

  const synced = syncTimeline(base, root);
  await fsp.writeFile(tlPath, JSON.stringify(synced, null, 2) + '\n', 'utf8');
  return {
    ok: true,
    timelinePath: tlPath,
    segmentCount: synced.segments.length,
    ...(scriptLint ? {scriptLint} : {}),
    timeline: synced,
  };
}

export async function readTimeline(project) {
  if (!project) throw makeError('ARGUMENT', '必须提供 --project <目录>');
  const root = path.resolve(project);
  const tlPath = path.join(root, 'timeline.json');
  if (!fs.existsSync(tlPath)) throw makeError('NOT_FOUND', `找不到 timeline.json：${tlPath}`);
  const tl = JSON.parse((await fsp.readFile(tlPath, 'utf8')).replace(/^\uFEFF/, ''));
  return {root, tlPath, tl};
}

export function nextActionSummary(tl) {
  if (!tl.gates?.gate1ScriptApproved?.approved || tl.gates?.gate1ScriptApproved?.stale) {
    return '待完成或重新确认 Gate 1（口播定稿）';
  }
  const needAudio = tl.segments.filter(s => s.dirty?.audio).map(s => s.id);
  if (needAudio.length) return `待生成/更新配音：${needAudio.join(', ')}`;
  if (!tl.gates?.gate2VoiceAndLookApproved?.approved || tl.gates?.gate2VoiceAndLookApproved?.stale) {
    return '待完成或重新确认 Gate 2（试听配音 + 首段视觉确认）';
  }
  const needRender = tl.segments.filter(s => s.dirty?.render).map(s => s.id);
  if (needRender.length) return `待渲染或重渲分段：${needRender.join(', ')}`;
  const needQc = tl.segments.filter(s => s.dirty?.qc || s.qc?.status !== 'passed').map(s => s.id);
  if (needQc.length) return `待通过客观 QC 门禁：${needQc.join(', ')}`;
  if (!tl.gates?.gate3FinalWatchApproved?.approved || tl.gates?.gate3FinalWatchApproved?.stale) {
    return '待用户 1× 审看成片并确认 Gate 3';
  }
  return '全部分段与三道 Gate 已就绪，可交付成片';
}

export async function approveGate({project, gate, evidence}) {
  const {root, tlPath, tl} = await readTimeline(project);
  const synced = syncTimeline(tl, root);
  if (!evidence || !String(evidence).trim()) {
    throw makeError('ARGUMENT', 'approve 必须提供真实用户确认摘要 --evidence');
  }
  const gNum = String(gate);
  let key;
  let snapshotHash;
  if (gNum === '1') {
    key = 'gate1ScriptApproved';
    snapshotHash = hashText(JSON.stringify(synced.segments.map(s => [s.id, s.textHash])));
  } else if (gNum === 'director') {
    key = 'gateDirectorApproved';
    snapshotHash = computeDirectorHash(synced, root);
  } else if (gNum === '2') {
    key = 'gate2VoiceAndLookApproved';
    snapshotHash = hashText(JSON.stringify(synced.segments.map(s => [s.id, s.audioHash, s.sceneHash])));
  } else if (gNum === '3') {
    const unpassed = synced.segments.filter(s => s.qc?.status !== 'passed' || s.dirty?.qc).map(s => s.id);
    if (unpassed.length) {
      throw makeError('QC_GATE_BLOCKED', `以下分段尚未通过客观 QC 门禁，禁止批准 Gate 3：${unpassed.join(', ')}`);
    }
    key = 'gate3FinalWatchApproved';
    snapshotHash = computeSnapshotHash(synced);
  } else {
    throw makeError('ARGUMENT', '--gate 仅支持 1、director、2 或 3');
  }

  synced.gates[key] = {
    approved: true,
    approvedAt: new Date().toISOString(),
    evidence: String(evidence).trim(),
    snapshotHash,
    stale: false,
  };
  await fsp.writeFile(tlPath, JSON.stringify(synced, null, 2) + '\n', 'utf8');
  return {ok: true, gate: key, nextAction: nextActionSummary(synced), gates: synced.gates};
}

function parseCli(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '--help' || cmd === '-h') return {cmd: 'help'};
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const tok = rest[i];
    if (!tok.startsWith('--')) throw makeError('ARGUMENT', `无法识别的参数：${tok}`);
    const key = tok.slice(2);
    const val = rest[++i];
    if (val === undefined) throw makeError('ARGUMENT', `--${key} 缺少参数值`);
    opts[key] = val;
  }
  return {cmd, opts};
}

async function main() {
  const {cmd, opts} = parseCli(process.argv.slice(2));
  if (cmd === 'help') {
    console.log([
      '用法:',
      '  node scripts/timeline.mjs lint --script <editable.md>',
      '  node scripts/timeline.mjs init --project <dir> [--name <title>] [--script <editable.md>]',
      '  node scripts/timeline.mjs sync --project <dir>',
      '  node scripts/timeline.mjs status --project <dir>',
      '  node scripts/timeline.mjs approve --project <dir> --gate <1|director|2|3> --evidence <真实确认摘要>',
    ].join('\n'));
    return;
  }
  if (cmd === 'lint') {
    if (!opts.script) throw makeError('ARGUMENT', 'lint 必须提供 --script <editable.md>');
    const scriptPath = path.resolve(opts.script);
    if (!fs.existsSync(scriptPath)) throw makeError('NOT_FOUND', `找不到口播稿文件：${scriptPath}`);
    const md = await fsp.readFile(scriptPath, 'utf8');
    const result = lintScript(md);
    process.stdout.write(JSON.stringify({scriptPath, ...result}, null, 2) + '\n');
    if (!result.ok) process.exitCode = 2;
    return;
  }
  if (cmd === 'init') {
    const r = await initTimeline(opts);
    process.stdout.write(JSON.stringify(r, null, 2) + '\n');
    return;
  }
  if (cmd === 'sync') {
    const {root, tlPath, tl} = await readTimeline(opts.project);
    const synced = syncTimeline(tl, root);
    await fsp.writeFile(tlPath, JSON.stringify(synced, null, 2) + '\n', 'utf8');
    process.stdout.write(JSON.stringify({
      ok: true,
      timelinePath: tlPath,
      nextAction: nextActionSummary(synced),
      segments: synced.segments.map(s => ({id: s.id, durationSec: s.durationSec, dirty: s.dirty, qc: s.qc?.status})),
      gates: synced.gates,
    }, null, 2) + '\n');
    return;
  }
  if (cmd === 'status') {
    const {root, tlPath, tl} = await readTimeline(opts.project);
    const synced = syncTimeline(tl, root);
    const durationClaimIssues = checkTimelineDurationClaims(synced);
    process.stdout.write(JSON.stringify({
      ok: true,
      readOnly: true,
      timelinePath: tlPath,
      nextAction: nextActionSummary(synced),
      durationClaimIssues,
      segments: synced.segments.map(s => ({
        id: s.id,
        title: s.title,
        durationSec: s.durationSec,
        startSec: s.startSec,
        endSec: s.endSec,
        dirty: s.dirty,
        qc: s.qc,
      })),
      gates: synced.gates,
    }, null, 2) + '\n');
    return;
  }
  if (cmd === 'approve') {
    const r = await approveGate(opts);
    process.stdout.write(JSON.stringify(r, null, 2) + '\n');
    return;
  }
  throw makeError('ARGUMENT', `未知子命令：${cmd}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'TIMELINE_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = name => path.join(SCRIPTS_DIR, name);

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runNode(scriptName, args = []) {
  return spawnSync(process.execPath, [scriptPath(scriptName), ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120000,
  });
}

function runFfmpeg(args) {
  const res = spawnSync('ffmpeg', args, {encoding: 'utf8', windowsHide: true});
  assert.equal(res.status, 0, `ffmpeg failed: ${res.stderr}`);
}

const PREFLIGHT_PROBE = (() => {
  const res = runNode('preflight.mjs');
  if (res.status !== 0) return null;
  try { return JSON.parse(res.stdout); } catch { return null; }
})();
const HAS_EDGE = Boolean(PREFLIGHT_PROBE?.runtime?.edge?.available);


test('1. preflight.mjs probes real machine tools, Edge, IndexTTS, and Afeng assets', (t) => {
  const res = runNode('preflight.mjs');
  assert.equal(res.status, 0, `preflight failed: ${res.stderr}`);
  const data = JSON.parse(res.stdout);
  assert.equal(data.ok, true);
  assert.equal(data.runtime.ffmpeg.available, true);
  assert.equal(data.runtime.ffprobe.available, true);
  if (!HAS_EDGE) {
    t.skip('No local Edge browser available on this host; skipped Windows Edge/IndexTTS/local-asset checks');
    return;
  }
  assert.equal(data.runtime.afengAssets.turnaroundExists, true);
  assert.equal(data.runtime.afengAssets.lipDirExists, true);
  assert.ok(data.runtime.afengAssets.lipSprites.length >= 4);
  assert.equal(data.runtime.ytdlp.available, true);
  assert.equal(data.runtime.edge.available, true);
  assert.equal(data.runtime.indexTts.installed, true);
  assert.equal(data.runtime.indexTts.refVoiceExists, true);
});

test('2. timeline.mjs parses editable script, tracks sha256 dirty flags, and marks stale approvals on edit', () => {
  const tmp = makeTempDir('afeng-tl-');
  try {
    const project = path.join(tmp, 'proj');
    const scriptMd = path.join(tmp, 'script.md');
    fs.writeFileSync(scriptMd, [
      '# 可修改口播初稿',
      '## 区块 A｜纯口播定稿区',
      '',
      '### [P01] 开场钩子',
      '别再拿静图加微晃糊弄观众了。',
      '',
      '### [P02] 核心展开',
      '直接用真实音频驱动口型和镜头推进。',
      '',
      '---',
      '## 区块 B｜逐拍对照与 MG 预埋表',
      '不该被解析进正文。',
    ].join('\n'), 'utf8');

    const initRes = runNode('timeline.mjs', ['init', '--project', project, '--name', '测试期', '--script', scriptMd]);
    assert.equal(initRes.status, 0, initRes.stderr);
    const initJson = JSON.parse(initRes.stdout);
    assert.equal(initJson.segmentCount, 2);
    assert.equal(initJson.timeline.segments[0].id, 'P01');
    assert.equal(initJson.timeline.segments[1].id, 'P02');
    assert.ok(initJson.timeline.segments[0].textHash);

    const appRes = runNode('timeline.mjs', ['approve', '--project', project, '--gate', '1', '--evidence', '用户确认口播']);
    assert.equal(appRes.status, 0, appRes.stderr);

    // Simulate P01 having audio and clean state, while mutating P02 text
    const tlPath = path.join(project, 'timeline.json');
    const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
    const fakeWav = path.join(project, '01_口播与配音', 'p01.wav');
    fs.writeFileSync(fakeWav, 'dummy-wav-bytes');
    tl.segments[0].audioPath = '01_口播与配音/p01.wav';
    tl.segments[0].durationSec = 2.0;
    tl.segments[1].text = '改了一句新台词，只让 P02 变脏。';
    fs.writeFileSync(tlPath, JSON.stringify(tl, null, 2), 'utf8');

    const syncRes = runNode('timeline.mjs', ['sync', '--project', project]);
    assert.equal(syncRes.status, 0, syncRes.stderr);
    const syncJson = JSON.parse(syncRes.stdout);
    const p01 = syncJson.segments.find(s => s.id === 'P01');
    const p02 = syncJson.segments.find(s => s.id === 'P02');
    assert.equal(p01.dirty.audio, false);
    assert.equal(p02.dirty.audio, true);
    assert.equal(syncJson.gates.gate1ScriptApproved.stale, true);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


test('3. tts-voice.mjs analyzes loud/silent segments into RMS mouthOpen envelope and concats WAVs with breath gap', () => {
  const tmp = makeTempDir('afeng-tts-test-');
  try {
    const mixedWav = path.join(tmp, 'mixed.wav');
    const rmsOut = path.join(tmp, 'mixed.rms.json');
    // 1.0s loud 440Hz tone followed by 1.0s silence
    runFfmpeg([
      '-y', '-hide_banner', '-v', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.0:sample_rate=16000',
      '-f', 'lavfi', '-i', 'anullsrc=channel_layout=mono:sample_rate=16000:d=1.0',
      '-filter_complex', '[0:a][1:a]concat=n=2:v=0:a=1[a]',
      '-map', '[a]', '-c:a', 'pcm_s16le',
      mixedWav,
    ]);

    const anRes = runNode('tts-voice.mjs', ['--analyze', mixedWav, '--fps', '10', '--rms-out', rmsOut, '--skip-asr', 'true']);
    assert.equal(anRes.status, 0, anRes.stderr);
    const env = JSON.parse(fs.readFileSync(rmsOut, 'utf8'));
    assert.ok(env.frames.length >= 18);
    // Early loud frames (t ~ 0.3..0.8) should be mouthOpen=true; late silent frames (t ~ 1.3..1.8) false
    const loudFrames = env.frames.filter(f => f.t >= 0.2 && f.t <= 0.8);
    const quietFrames = env.frames.filter(f => f.t >= 1.3 && f.t <= 1.8);
    assert.ok(loudFrames.every(f => f.mouthOpen === true), `expected loud frames mouthOpen=true: ${JSON.stringify(loudFrames)}`);
    assert.ok(quietFrames.every(f => f.mouthOpen === false), `expected quiet frames mouthOpen=false: ${JSON.stringify(quietFrames)}`);

    // Concat two 1.5s WAVs with 150ms gap
    const w1 = path.join(tmp, 'w1.wav');
    const w2 = path.join(tmp, 'w2.wav');
    const full = path.join(tmp, 'full.wav');
    runFfmpeg(['-y', '-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1.5:sample_rate=44100', '-c:a', 'pcm_s16le', w1]);
    runFfmpeg(['-y', '-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=550:duration=1.5:sample_rate=44100', '-c:a', 'pcm_s16le', w2]);

    const concatRes = runNode('tts-voice.mjs', ['--concat', `${w1},${w2}`, '--out', full, '--gap-ms', '150', '--loudnorm', 'false']);
    assert.equal(concatRes.status, 0, concatRes.stderr);
    const cJson = JSON.parse(concatRes.stdout);
    assert.ok(cJson.durationSec >= 3.1 && cJson.durationSec <= 3.25, `unexpected concat duration: ${cJson.durationSec}`);
    assert.equal(cJson.boundaries.length, 2);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


function makeRgbaPng(width, height, pixelFn) {
  const crcTable = Uint32Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (width * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelFn(x, y);
      const p = rowOff + 1 + x * 4;
      raw[p] = r; raw[p + 1] = g; raw[p + 2] = b; raw[p + 3] = a;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('4. asset-fetch.mjs --check-cutout rejects solid white box and accepts transparent cutout PNG', () => {
  const tmp = makeTempDir('afeng-cutout-');
  try {
    const whiteBox = path.join(tmp, 'white_box.png');
    const goodCutout = path.join(tmp, 'good_cutout.png');

    fs.writeFileSync(whiteBox, makeRgbaPng(64, 64, () => [255, 255, 255, 255]));
    const badRes = runNode('asset-fetch.mjs', ['--check-cutout', whiteBox]);
    assert.notEqual(badRes.status, 0);
    const badErr = JSON.parse(badRes.stderr);
    assert.equal(badErr.code, 'WHITE_BOX_DETECTED');

    fs.writeFileSync(goodCutout, makeRgbaPng(64, 64, (x, y) => (x >= 16 && x < 48 && y >= 16 && y < 48 ? [255, 219, 88, 255] : [0, 0, 0, 0])));
    const okRes = runNode('asset-fetch.mjs', ['--check-cutout', goodCutout]);
    assert.equal(okRes.status, 0, okRes.stderr);
    const okJson = JSON.parse(okRes.stdout);
    assert.equal(okJson.ok, true);
    assert.ok(okJson.transparentBorderRatio >= 0.9);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


test('5 & 6. End-to-end Edge CDP render-cdp -> concat -> qc-gate -> teardown-prep', (t) => {
  if (!HAS_EDGE) { t.skip('No local Edge browser available'); return; }
  const tmp = makeTempDir('afeng-e2e-');
  try {
    const htmlPath = path.join(tmp, 'scene.html');
    const wavPath = path.join(tmp, 'voice.wav');
    const segMp4 = path.join(tmp, 'seg.mp4');
    const concatMp4 = path.join(tmp, 'final.mp4');
    const qcDir = path.join(tmp, 'qc');
    const tdDir = path.join(tmp, 'teardown');

    // Animated Neobrutalism fixture: slides and scales large yellow block continuously so 32x18 composition changes
    fs.writeFileSync(htmlPath, `<!doctype html>
<html>
<head><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #FFFDF5; }
  #hero {
    position: absolute;
    width: 180px;
    height: 110px;
    background: #FFDB58;
    border: 4px solid #111111;
    box-shadow: 8px 8px 0 #111111;
    font: 900 28px sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
  }
</style></head>
<body>
  <div id="hero">AFENG</div>
  <script>
    window.__renderAt = function(t, rms) {
      const p = Math.min(1, Math.max(0, t / 2.0));
      const x = 30 + p * 230;
      const y = 30 + Math.sin(p * Math.PI) * 110;
      const scale = 0.85 + p * 0.5 + (rms || 0) * 0.1;
      const el = document.getElementById('hero');
      el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + scale.toFixed(3) + ')';
    };
  </script>
</body>
</html>`, 'utf8');

    runFfmpeg([
      '-y', '-hide_banner', '-v', 'error',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.0:sample_rate=44100',
      '-c:a', 'pcm_s16le',
      wavPath,
    ]);

    const renRes = runNode('render-cdp.mjs', [
      '--html', htmlPath,
      '--duration', '2.0',
      '--fps', '10',
      '--width', '480',
      '--height', '270',
      '--audio', wavPath,
      '--out', segMp4,
    ]);
    assert.equal(renRes.status, 0, `render-cdp failed: ${renRes.stderr}`);
    const renJson = JSON.parse(renRes.stdout);
    assert.equal(renJson.ok, true);
    assert.ok(fs.existsSync(segMp4));

    const concatRes = runNode('render-cdp.mjs', [
      '--concat', `${segMp4},${segMp4}`,
      '--width', '480',
      '--height', '270',
      '--fps', '10',
      '--out', concatMp4,
    ]);
    assert.equal(concatRes.status, 0, `concat failed: ${concatRes.stderr}`);
    assert.ok(fs.existsSync(concatMp4));

    const qcRes = runNode('qc-gate.mjs', ['--video', segMp4, '--out', qcDir]);
    assert.equal(qcRes.status, 0, `qc-gate failed: ${qcRes.stdout} ${qcRes.stderr}`);
    const qcJson = JSON.parse(qcRes.stdout);
    assert.equal(qcJson.status, '通过');
    assert.ok(fs.existsSync(path.join(qcDir, 'stillness-report.json')));
    const sheetPath = path.join(qcDir, 'contact-sheet.png');
    assert.ok(fs.existsSync(sheetPath));
    const sheetBuf = fs.readFileSync(sheetPath);
    assert.equal(sheetBuf.readUInt32BE(0), 0x89504e47, 'contact-sheet.png should have PNG header');

    const tdRes = runNode('teardown-prep.mjs', ['--input', segMp4, '--out', tdDir, '--skip-asr', 'true']);
    assert.equal(tdRes.status, 0, `teardown-prep smoke failed: ${tdRes.stderr}`);
    const tdMeta = JSON.parse(fs.readFileSync(path.join(tdDir, 'meta.json'), 'utf8'));
    assert.equal(tdMeta.hasAudio, true);
    assert.ok(tdMeta.frameCount >= 2);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


test('7. timeline.mjs lint catches editorial parens, sensitive words, numeral shorthand, and duration mismatch while passing clean scripts', () => {
  const tmp = makeTempDir('afeng-lint-');
  try {
    const dirtyMd = path.join(tmp, 'dirty.md');
    fs.writeFileSync(dirtyMd, [
      '## 区块 A｜纯口播定稿区',
      '### [P01] 开场',
      '0基础小白别再折腾VPN了（这句话后面删掉），三分钟教你跑通。',
      '---',
      '## 区块 B｜对照表',
    ].join('\n'), 'utf8');

    const badRes = runNode('timeline.mjs', ['lint', '--script', dirtyMd]);
    assert.equal(badRes.status, 2);
    const badJson = JSON.parse(badRes.stdout);
    assert.equal(badJson.ok, false);
    assert.ok(badJson.errors.some(e => e.code === 'EDITORIAL_PARENS_IN_SPOKEN'));
    assert.ok(badJson.errors.some(e => e.code === 'HARDCODED_DURATION_MISMATCH'));
    assert.ok(badJson.warnings.some(w => w.code === 'PLATFORM_SENSITIVE_WORD'));
    assert.ok(badJson.warnings.some(w => w.code === 'TTS_NUMERAL_SHORTHAND'));

    const cleanMd = path.join(tmp, 'clean.md');
    fs.writeFileSync(cleanMd, [
      '## 区块 A｜纯口播定稿区',
      '### [P01] 开场',
      '零基础小白先把网络环境切到全局模式，一期视频带你照着点通。',
      '---',
      '## 区块 B｜对照表',
    ].join('\n'), 'utf8');

    const okRes = runNode('timeline.mjs', ['lint', '--script', cleanMd]);
    assert.equal(okRes.status, 0, okRes.stderr);
    const okJson = JSON.parse(okRes.stdout);
    assert.equal(okJson.ok, true);
    assert.equal(okJson.errors.length, 0);
    assert.equal(okJson.warnings.length, 0);
    assert.equal(okJson.stats.segmentCount, 1);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


test('8. computeSyllableLipStates produces natural 0/1/2 articulation without freezing open', async () => {
  const {computeSyllableLipStates} = await import('../tts-voice.mjs');
  const fps = 30;
  const frames = [];
  for (let f = 0; f < 90; f++) {
    frames.push({frame: f, t: +(f / fps).toFixed(4), rms: 0.72, mouthOpen: true});
  }
  const words = [{word: '零基础小白', start: 0.1, end: 2.5}];
  computeSyllableLipStates(frames, words, {fps});

  let run = 0;
  let maxRun = 0;
  const states = new Set();
  for (const fr of frames) {
    assert.ok([0, 1, 2].includes(fr.lipState));
    states.add(fr.lipState);
    if (fr.lipState > 0) {
      run++;
      if (run > maxRun) maxRun = run;
    } else {
      run = 0;
    }
  }
  assert.ok(maxRun <= 9, `expected max non-closed run <= 9 frames, got ${maxRun}`);
  assert.ok(states.has(0) && states.has(1), 'should contain both closed (0) and parted (1) states');
});

test('9. preflight.mjs reports disk space, 27-sprite afeng library, and sfx pack', async () => {
  const {runPreflight} = await import('../preflight.mjs');
  const pf = await runPreflight({url: 'http://127.0.0.1:1/'});
  assert.equal(pf.ok, true);
  assert.ok(pf.runtime.disk && pf.runtime.disk.C, 'should probe C: disk space');
  assert.ok(pf.runtime.afengAssets.libraryCount >= 27, `expected >= 27 library sprites, got ${pf.runtime.afengAssets.libraryCount}`);
  assert.ok(pf.runtime.afengAssets.sfxFiles.includes('lofi_bgm_loop.wav'));
  assert.ok(pf.runtime.afengAssets.sfxFiles.includes('click_ui.wav'));
});

test('10. subtitle-burn splits text cleanly, extracts cross-topic keywords dynamically, aligns timestamps, and burns onto MP4', async () => {
  const {splitIntoSubtitleChunks, alignChunksToWords, extractDynamicKeywords, highlightAssText, burnSubtitles} = await import('../subtitle-burn.mjs');

  const dynKw = extractDynamicKeywords([{text: '零基础用 DeepSeek 配合 /plan 命令做「自动化」工作流'}]);
  assert.ok(dynKw.includes('DeepSeek'), 'should auto-extract new ASCII product name');
  assert.ok(dynKw.includes('/plan'), 'should auto-extract slash command');
  assert.ok(dynKw.includes('自动化'), 'should auto-extract quoted Chinese keyword');

  const chunks = splitIntoSubtitleChunks('零基础小白想用 DeepSeek，直接敲 /plan 却发现全灰用不了！');
  assert.ok(chunks.length >= 2 && chunks.length <= 4, `expected 2-4 chunks, got ${chunks.length}`);
  assert.ok(!/[，。]$/.test(chunks[0]), 'should strip trailing comma/period');
  assert.ok(chunks[chunks.length - 1].endsWith('！'), 'should preserve exclamation mark');

  const words = [
    {word: '零基础', start: 0.05, end: 0.45},
    {word: '小白', start: 0.45, end: 0.8},
    {word: 'DeepSeek', start: 0.9, end: 1.5},
    {word: 'plan', start: 1.6, end: 2.0},
    {word: '用不了', start: 2.1, end: 2.6},
  ];
  const aligned = alignChunksToWords(chunks, words, 2.9);
  assert.equal(aligned.length, chunks.length);
  for (let i = 0; i < aligned.length; i++) {
    assert.ok(aligned[i].start >= 0 && aligned[i].end > aligned[i].start && aligned[i].end < 2.9);
    if (i > 0) assert.ok(aligned[i].start >= aligned[i - 1].end);
  }

  const assLine = highlightAssText('零基础用 DeepSeek 跑通自动化', dynKw);
  assert.ok(assLine.includes('{\\c&H58DBFF&}零基础{\\c&HFFFFFF&}'));
  assert.ok(assLine.includes('{\\c&H58DBFF&}DeepSeek{\\c&HFFFFFF&}'));

  const tmp = makeTempDir('afeng-subburn-');
  try {
    const inMp4 = path.join(tmp, 'in.mp4');
    const assPath = path.join(tmp, 'test.ass');
    const outMp4 = path.join(tmp, 'out.mp4');
    runFfmpeg([
      '-y', '-hide_banner', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=c=0xFFFDF5:s=1920x1080:r=10:d=1',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1',
      '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      inMp4,
    ]);
    fs.writeFileSync(assPath, [
      '[Script Info]',
      'ScriptType: v4.00+',
      'PlayResX: 1920',
      'PlayResY: 1080',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      'Style: AfengSub,Microsoft YaHei,66,&H00FFFFFF,&H0058DBFF,&H00000000,&H00000000,-1,0,0,0,100,100,1.5,0,1,2,0,5,60,60,20,1',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
      `Dialogue: 0,0:00:00.00,0:00:00.95,AfengSub,,0,0,0,,{\\an5\\pos(960,1025)}${assLine}`,
      '',
    ].join('\n'), 'utf8');

    const res = await burnSubtitles({video: inMp4, assPath, out: outMp4});
    assert.equal(res.ok, true);
    assert.ok(fs.existsSync(outMp4) && fs.statSync(outMp4).size > 5000);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


test('11. scene-lint.mjs catches missing lipState, subtitle collision, and camera plateau while passing compliant scene', async () => {
  const {lintSceneHtml} = await import('../scene-lint.mjs');

  const badHtml = `<html><head><style>.afeng-presenter-wrap { bottom: -92px; }</style></head><body>
    <img id="afengImg" />
    <script>
      window.__renderAt = function(t, rms) {
        updateAfengLip(afengImg, 'p1', rms);
        evalCamera(t, [{t: 0, scale: 1, fx: 500, fy: 400}, {t: 0.72, scale: 1.2, fx: 600, fy: 400}]);
      };
    </script></body></html>`;
  const badRes = lintSceneHtml(badHtml, {file: 'bad.html'});
  assert.equal(badRes.ok, false);
  const codes = new Set(badRes.errors.map(e => e.code));
  assert.ok(codes.has('LIP_STATE_NOT_WIRED'));
  assert.ok(codes.has('SFX_CUES_MISSING'));
  assert.ok(codes.has('PRESENTER_SUBTITLE_COLLISION'));
  assert.ok(codes.has('CAMERA_END_PLATEAU'));
  assert.ok(badRes.warnings.some(w => w.code === 'MISSING_KEYWORD_ANCHOR'));

  const goodHtml = `<html><head><style>#presenter { bottom: 24px; }</style></head><body>
    <div class="afeng-kw-stamp">重点关键词</div>
    <img id="afengImg" />
    <script>
      window.__getSfxCues = function(d) { return [{t: 0.1, type: 'whoosh_cam'}]; };
      window.__renderAt = function(t, rms, lipState) {
        S.updateAfengLip(afengImg, 'p5', rms, lipState);
        S.evalCamera(t, [{t: 0, scale: 1, fx: 500, fy: 400}, {t: 1.0, scale: 1.2, fx: 600, fy: 400}]);
      };
    </script></body></html>`;
  const goodRes = lintSceneHtml(goodHtml, {file: 'good.html'});
  assert.equal(goodRes.ok, true);
  assert.equal(goodRes.errors.length, 0);
  assert.equal(goodRes.warnings.length, 0);

  const staticPptHtml = `<html><head><style>#presenter { bottom: 0; }</style></head><body>
    <div class="afeng-kw-stamp">静态展板</div>
    <img id="afengImg" />
    <script>
      window.__getSfxCues = function(d) { return [{t: 0.1, type: 'pop_card'}]; };
      window.__renderAt = function(t, rms, lipState) {
        S.updateAfengLip(afengImg, 'p1', rms, lipState);
      };
    </script></body></html>`;
  const pptRes = lintSceneHtml(staticPptHtml, {file: 'ppt.html'});
  assert.equal(pptRes.ok, true);
  assert.ok(pptRes.warnings.some(w => w.code === 'POSSIBLE_STATIC_PPT_LAYOUT'));
});

test('13. tts-voice.mjs resolveEmotionConfig validates presets/vectors and timeline.mjs supports --gate director', async () => {
  const {EMO_PRESETS, resolveEmotionConfig, resolveTempo, resolveGapList} = await import('../tts-voice.mjs');
  assert.equal(resolveTempo('0.93'), 0.93);
  assert.throws(() => resolveTempo('0.5'), err => err.code === 'INVALID_TEMPO');
  assert.deepEqual(resolveGapList(3, {gapMs: 150, gapsMs: '320,450'}), [320, 450]);
  assert.deepEqual(resolveGapList(3, {gapMs: 150}), [150, 150]);
  assert.throws(() => resolveGapList(3, {gapsMs: '-10,100'}), err => err.code === 'INVALID_GAPS_MS');
  const smug = resolveEmotionConfig({emoPreset: 'smug'});
  assert.equal(smug.mode, 2);
  assert.equal(smug.vec.length, 8);
  assert.deepEqual(smug.vec, EMO_PRESETS.smug.vec);

  const norm = resolveEmotionConfig({});
  assert.equal(norm.mode, 0);

  const custom = resolveEmotionConfig({emoVec: '0,0.8,0,0,0.1,0,0.2,0', emoWeight: '0.75'});
  assert.equal(custom.mode, 2);
  assert.equal(custom.weight, 0.75);
  assert.throws(() => resolveEmotionConfig({emoPreset: 'unknown'}), err => err.code === 'INVALID_EMO_PRESET');
  assert.throws(() => resolveEmotionConfig({emoVec: '0,1,2'}), err => err.code === 'INVALID_EMO_VEC');

  const tmp = makeTempDir('afeng-dir-gate-');
  try {
    const project = path.join(tmp, 'proj');
    const scriptMd = path.join(tmp, 'script.md');
    fs.writeFileSync(scriptMd, '### [P01] 测试拍\n先审分镜再开渲。\n', 'utf8');
    const initRes = runNode('timeline.mjs', ['init', '--project', project, '--name', '导演门测试', '--script', scriptMd]);
    assert.equal(initRes.status, 0, initRes.stderr);

    const sbPath = path.join(project, '02_导演分镜表.md');
    fs.writeFileSync(sbPath, '# 分镜\n| P01 | 剧场表演 | 本尊 |\n', 'utf8');
    const dirRes = runNode('timeline.mjs', ['approve', '--project', project, '--gate', 'director', '--evidence', '分镜已审']);
    assert.equal(dirRes.status, 0, dirRes.stderr);
    const dirJson = JSON.parse(dirRes.stdout);
    assert.equal(dirJson.gates.gateDirectorApproved.approved, true);
    assert.equal(dirJson.gates.gateDirectorApproved.stale, false);

    fs.writeFileSync(sbPath, '# 分镜\n| P01 | 物件演示 | 本尊 |\n', 'utf8');
    const syncRes = runNode('timeline.mjs', ['sync', '--project', project]);
    assert.equal(syncRes.status, 0, syncRes.stderr);
    const syncJson = JSON.parse(syncRes.stdout);
    assert.equal(syncJson.gates.gateDirectorApproved.stale, true);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


test('12. package-delivery.mjs packages valid 5-piece bundle and rejects wrong cover size or sensitive words', async () => {
  const {packageDelivery} = await import('../package-delivery.mjs');
  const tmp = makeTempDir('afeng-pkg-');
  try {
    const vid = path.join(tmp, 'final_sub.mp4');
    const srt = path.join(tmp, 'final.srt');
    const covH = path.join(tmp, 'cover_h.png');
    const covV = path.join(tmp, 'cover_v.png');
    const badCov = path.join(tmp, 'cover_bad.png');
    const copy = path.join(tmp, 'douyin.md');
    const badCopy = path.join(tmp, 'douyin_bad.md');
    const bundle = path.join(tmp, 'bundle');

    runFfmpeg([
      '-y', '-hide_banner', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=c=0xFFFDF5:s=320x180:r=10:d=1',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1',
      '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      vid,
    ]);
    fs.writeFileSync(srt, '1\n00:00:00,000 --> 00:00:00,800\n零基础上手测试\n', 'utf8');
    fs.writeFileSync(covH, makeRgbaPng(1600, 1200, () => [255, 219, 88, 255]));
    fs.writeFileSync(covV, makeRgbaPng(1080, 1440, () => [255, 219, 88, 255]));
    fs.writeFileSync(badCov, makeRgbaPng(800, 600, () => [255, 219, 88, 255]));
    fs.writeFileSync(copy, '# 标题\n零基础实战干货\n#AI工具 #零基础 #一只阿风\n', 'utf8');
    fs.writeFileSync(badCopy, '# 标题\n先开 VPN 再用\n#AI工具 #零基础 #一只阿风\n', 'utf8');

    const okRes = await packageDelivery({bundleDir: bundle, video: vid, srt, coverH: covH, coverV: covV, copy});
    assert.equal(okRes.ok, true);
    assert.ok(fs.existsSync(okRes.manifestPath));
    assert.equal(okRes.files.coverHorizontal.width, 1600);
    assert.equal(okRes.files.coverVertical.height, 1440);

    await assert.rejects(
      () => packageDelivery({bundleDir: bundle, video: vid, srt, coverH: badCov, coverV: covV, copy}),
      err => err.code === 'INVALID_COVER_DIMENSIONS',
    );
    await assert.rejects(
      () => packageDelivery({bundleDir: bundle, video: vid, srt, coverH: covH, coverV: covV, copy: badCopy}),
      err => err.code === 'PLATFORM_SENSITIVE_WORD',
    );
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


test('14. Retrospective hardening: stage-shell :where(), scene-lint asset/script guards, render-cdp auto-root & broken img check, subtitle stale warning', async () => {
  const {lintSceneHtml, lintScenesDir} = await import('../scene-lint.mjs');
  const {renderStills} = await import('../render-cdp.mjs');
  const {buildSubtitlesFromTimeline} = await import('../subtitle-burn.mjs');

  const cssPath = path.resolve(SCRIPTS_DIR, '..', 'assets', 'stage-shell', 'stage-shell.css');
  const css = fs.readFileSync(cssPath, 'utf8');
  assert.match(css, /:where\([^)]*\.afeng-presenter-wrap\.pos-right/);

  const badJsHtml = `<html><head><style>.p01-shot{width:480px;}</style></head><body>
    <div id="c" class="afeng-presenter-wrap pos-center"><img id="afengImg" /></div>
    <script>
      window.__getSfxCues = () => [];
      window.__renderAt = function(t, rms, lipState) {
        const S = window.AfengStage;
        S.updateAfengLip(afengImg, 'p1', rms, lipState);
        S.mountAccessory(c, 'question', {visible: true});
      };
    </script></body></html>`;
  const r1 = lintSceneHtml(badJsHtml, {file: 'bad_js.html'});
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some(e => e.code === 'MISSING_STAGE_SHELL_SCRIPT'));
  assert.ok(r1.warnings.some(w => w.code === 'SMALL_SCREENSHOT_BOX'));
  assert.ok(r1.warnings.some(w => w.code === 'CENTER_ACCESSORY_HOST'));

  const tmp = makeTempDir('afeng-hard-');
  try {
    const proj = path.join(tmp, 'proj');
    const scDir = path.join(proj, '03_分段场景');
    const spriteDir = path.join(proj, '02_素材与图标', 'afeng_sprites');
    const refDir = path.join(proj, '00_参考拆解');
    fs.mkdirSync(scDir, {recursive: true});
    fs.mkdirSync(spriteDir, {recursive: true});
    fs.mkdirSync(refDir, {recursive: true});

    const p01Path = path.join(scDir, 'p01.html');
    fs.writeFileSync(p01Path, `<!doctype html><html><head></head><body>
      <img id="missing" src="../02_素材与图标/nope.png" />
      <div class="afeng-kw-stamp">测试</div>
      <script src="./_shared/stage-shell.js"></script>
      <script>
        window.__getSfxCues = () => [];
        window.__renderAt = function(t, rms, lipState) {
          window.AfengStage?.updateAfengLip(missing, 'p99_fake', rms, lipState, '../02_素材与图标/afeng_sprites');
        };
      </script></body></html>`, 'utf8');
    const dirLint = await lintScenesDir(scDir);
    assert.equal(dirLint.ok, false);
    assert.ok(dirLint.results[0].errors.filter(e => e.code === 'MISSING_ASSET_REF').length >= 2);

    fs.writeFileSync(path.join(proj, 'timeline.json'), JSON.stringify({
      segments: [{id: 'P01', text: '旧文案', durationSec: 1.0, words: []}],
    }), 'utf8');
    fs.writeFileSync(path.join(refDir, '02_可修改口播初稿.md'), '### [P01] 开场\n新文案已经改过\n', 'utf8');
    const subRes = await buildSubtitlesFromTimeline({project: proj});
    assert.deepEqual(subRes.staleSegments, ['P01']);
    assert.ok(subRes.staleScriptWarning);

    const brokenHtml = path.join(scDir, 'p02.html');
    fs.writeFileSync(brokenHtml, `<!doctype html><html><body>
      <img src="../02_素材与图标/does_not_exist.png" />
      <script>window.__renderAt = () => {};</script>
    </body></html>`, 'utf8');
    if (HAS_EDGE) {
      await assert.rejects(
        () => renderStills({html: brokenHtml, stills: '0', outDir: path.join(tmp, 'out')}),
        err => err.code === 'BROKEN_IMAGE_ASSET',
      );
    }
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});


test('15. Auto-chunk TTS split, visible:false actor guard, and anti-PPT/blind-box lint warnings', async () => {
  const {splitTextForSynthesis} = await import('../tts-voice.mjs');
  const {lintSceneHtml} = await import('../scene-lint.mjs');

  const longZh = '第一句很长的话，在这里先拆开表达一下完整的意思，把所有背景铺垫到位。第二句继续讲为什么以前那些固定八股文提示词在今天的强模型面前已经彻底失去了作用！第三句补充说明真正的工程难点在于原则互相打架与无休止的返工成本。第四句收尾点明人类自身的判断力才是核心放大镜。';
  const chunks = splitTextForSynthesis(longZh, 110);
  assert.ok(chunks.length >= 2, `Expected >=2 chunks, got ${chunks.length}`);
  assert.ok(chunks.every(c => c.length <= 110), 'Every chunk must stay <=110 chars');
  assert.equal(splitTextForSynthesis('短句测试。', 110).length, 1);

  const stageJs = fs.readFileSync(path.resolve(SCRIPTS_DIR, '..', 'assets', 'stage-shell', 'stage-shell.js'), 'utf8');
  assert.match(stageJs, /o\.visible\s*===\s*false/);

  const pptBadP01 = `<!doctype html><html><head><style>
    .small-list { font-size: 24px; }
    .hi-bar { position: absolute; top: 190px; }
  </style></head><body>
    <script src="./_shared/stage-shell.js"></script>
    <script>
      window.__getSfxCues = () => [];
      window.__renderAt = function(t, rms, lipState) {
        window.AfengStage?.updateAfengLip(img, 'p1', rms, lipState);
      };
    </script>
  </body></html>`;
  const rBad = lintSceneHtml(pptBadP01, {file: 'p01.html'});
  assert.ok(rBad.warnings.some(w => w.code === 'TINY_CONTENT_FONT'));
  assert.ok(rBad.warnings.some(w => w.code === 'PIXEL_GUESS_HIGHLIGHT_BOX'));
  assert.ok(rBad.warnings.some(w => w.code === 'MISSING_OPENING_HERO_TITLE'));

  const cleanP01 = `<!doctype html><html><head><style>
    .hero-title { font-size: 108px; }
    .body-copy { font-size: 46px; }
    .exact-hi { position: absolute; top: 32.0%; height: 7.4%; }
  </style></head><body>
    <script src="./_shared/stage-shell.js"></script>
    <script>
      window.__getSfxCues = () => [];
      window.__renderAt = function(t, rms, lipState) {
        const S = window.AfengStage;
        const cam = S.evalCamera(t, [{t: 0, scale: 1, fx: 960, fy: 540}, {t: 1, scale: 1.08, fx: 960, fy: 520}]);
        S.applyActorMotion(hostWrap, t, rms, {active: true});
        S.updateAfengLip(img, 'p1', rms, lipState);
      };
    </script>
  </body></html>`;
  const rGood = lintSceneHtml(cleanP01, {file: 'p01.html'});
  assert.equal(rGood.errors.length, 0);
  assert.equal(rGood.warnings.length, 0);
});


test('16. Linguistic subtitle chunking keeps Chinese words, quotes, and em-dashes intact', async () => {
  const {splitIntoSubtitleChunks} = await import('../subtitle-burn.mjs');

  const s1 = '不但两年前那些“花里胡哨”的提示词早就死了——连现在还在死磕“神级长提示词”的那帮人，也走错了方向！';
  const c1 = splitIntoSubtitleChunks(s1);
  assert.ok(!c1.some(line => /^[的得地了着过”」]/.test(line)), `Leading orphan particle/quote in: ${JSON.stringify(c1)}`);
  assert.ok(c1.some(line => line.includes('“花里胡哨”')), 'Should not break inside quoted phrase 花里胡哨');

  const s2 = '这些“神级提示词”反而会把你的Token耗干，甚至把大模型逼傻！';
  const c2 = splitIntoSubtitleChunks(s2);
  assert.ok(c2.some(line => line.includes('反而')), 'Should never split 2-char word 反而 across cues');

  const s3 = '我只想借着最近网上吵得很凶的三组真实观点，帮你彻底把这件事聊透。';
  const c3 = splitIntoSubtitleChunks(s3);
  assert.ok(c3.some(line => line.includes('吵得很凶')), 'Should keep phrase 吵得很凶 intact');
});


test('17. Volcano TTS parser/casting, visual heartbeat lint, and post-TTS duration claim verification', async () => {
  const {parseVolcNdjsonAudio, VOLC_ROLE_SPEAKERS} = await import('../tts-voice.mjs');
  const {lintSceneHtml} = await import('../scene-lint.mjs');
  const {checkTimelineDurationClaims, parseClaimedDurationSec} = await import('../timeline.mjs');

  assert.equal(VOLC_ROLE_SPEAKERS.afeng, 'zh_male_shaonianzixin_uranus_bigtts');
  assert.equal(VOLC_ROLE_SPEAKERS.sunglasses, 'zh_male_kailangxuezhang_uranus_bigtts');
  assert.equal(VOLC_ROLE_SPEAKERS.glasses, 'zh_male_m191_uranus_bigtts');

  const payload = [
    JSON.stringify({code: 0, data: Buffer.from('abc').toString('base64')}),
    JSON.stringify({code: 0, data: Buffer.from('123').toString('base64')}),
    JSON.stringify({code: 20000000, data: null}),
  ].join('\n');
  const parsed = parseVolcNdjsonAudio(payload);
  assert.equal(parsed.chunkCount, 2);
  assert.equal(parsed.finished, true);
  assert.equal(parsed.audioBuffer.toString('utf8'), 'abc123');
  assert.throws(
    () => parseVolcNdjsonAudio(JSON.stringify({code: 40300, message: 'resource ID is mismatched'})),
    err => err.code === 'VOLC_API_ERROR',
  );

  const staticScene = `<!doctype html><html><head><style>.hammer-wrap{font-size:80px;}</style></head><body>
    <script src="./_shared/stage-shell.js"></script>
    <script>
      const CUES = { dur: 32.0, tHammer: 18.0 };
      window.__getSfxCues = () => [];
      window.__renderAt = function(t, rms, lipState) {
        window.AfengStage.evalCamera(t, [{t:0,scale:1,fx:960,fy:540},{t:1,scale:1.1,fx:960,fy:520}]);
        window.AfengStage.updateAfengLip(img, 'p5', rms, lipState);
      };
    </script></body></html>`;
  const rStatic = lintSceneHtml(staticScene, {file: 'p10.html'});
  assert.ok(rStatic.warnings.some(w => w.code === 'BEAT_HOLD_TOO_LONG'));
  assert.ok(rStatic.warnings.some(w => w.code === 'HAMMER_HOLD_TOO_LONG'));

  assert.equal(parseClaimedDurationSec('十分钟讲透')?.seconds, 600);
  assert.equal(parseClaimedDurationSec('半小时长视频')?.seconds, 1800);
  const issues = checkTimelineDurationClaims({
    segments: [{id: 'P02', text: '接下来这五分钟讲透', durationSec: 598}],
  });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, 'HARDCODED_DURATION_MISMATCH');
});


test('18. V2 style lint catches STATIC_STANDING_NPC, permits rounded/glass cards (v2.4.3), and v2-showcase.template.html has valid relative assets', async () => {
  const {lintSceneHtml} = await import('../scene-lint.mjs');

  const badV2Html = `<!doctype html><html><head><style>
    #actor-layer { width: 540px; height: 610px; }
    .hero-card { border-radius: 20px; font-size: 48px; }
  </style></head><body>
    <div id="actor-layer"><img id="afengImg" /></div>
    <script>
      window.__getSfxCues = () => [];
      window.__renderAt = function(t, rms, lipState) {};
    </script></body></html>`;
  const rBad = lintSceneHtml(badV2Html, {file: 'bad_v2.html'});
  assert.ok(rBad.warnings.some(w => w.code === 'STATIC_STANDING_NPC'), 'Expected STATIC_STANDING_NPC warning');
  assert.equal(rBad.warnings.some(w => w.code === 'SOFT_ROUNDED_CARD_STYLE'), false, 'Rounded/glass cards must be permitted after v2.4.3 style decoupling');

  const tplDir = path.resolve(SCRIPTS_DIR, '..', 'assets', 'templates');
  const tplPath = path.join(tplDir, 'v2-showcase.template.html');
  const tplHtml = fs.readFileSync(tplPath, 'utf8');
  assert.match(tplHtml, /一只阿风 V2 升级版/);
  assert.doesNotMatch(tplHtml, /\.\/assets\//);
  const rTpl = lintSceneHtml(tplHtml, {file: 'v2-showcase.template.html', baseDir: tplDir});
  assert.equal(rTpl.errors.filter(e => e.code === 'MISSING_ASSET_REF').length, 0, 'Template must have zero broken asset paths');
  assert.equal(rTpl.warnings.filter(w => w.code === 'STATIC_STANDING_NPC').length, 0);
  assert.equal(rTpl.warnings.filter(w => w.code === 'SOFT_ROUNDED_CARD_STYLE').length, 0);
});


test('19. Retrospective automation: all HTML templates pass relative-path asset check & CRUDE_BLINK_OVERLAY fires', async () => {
  const {lintSceneHtml} = await import('../scene-lint.mjs');

  const badBlinkHtml = `<!doctype html><html><head><style>
    #blink-bar { position: absolute; background: #F6DFD0; width: 17%; height: 6%; }
  </style></head><body>
    <div id="blink-bar"></div>
    <script>window.__getSfxCues = () => []; window.__renderAt = () => {};</script>
  </body></html>`;
  const rb = lintSceneHtml(badBlinkHtml, {file: 'bad_blink.html'});
  assert.ok(rb.warnings.some(w => w.code === 'CRUDE_BLINK_OVERLAY'), 'Expected CRUDE_BLINK_OVERLAY warning');

  const tplDir = path.resolve(SCRIPTS_DIR, '..', 'assets', 'templates');
  const htmlTemplates = fs.readdirSync(tplDir).filter(f => f.endsWith('.html') && !f.startsWith('cover-'));
  assert.ok(htmlTemplates.length >= 2, 'Expected HTML templates in assets/templates');
  for (const fn of htmlTemplates) {
    const html = fs.readFileSync(path.join(tplDir, fn), 'utf8');
    const res = lintSceneHtml(html, {file: fn, baseDir: tplDir});
    const broken = res.errors.filter(e => e.code === 'MISSING_ASSET_REF');
    assert.equal(broken.length, 0, `Template ${fn} has broken relative asset refs: ${JSON.stringify(broken)}`);
    assert.doesNotMatch(html, /\.\/assets\//, `Template ${fn} must not use root-relative ./assets/ path`);
  }
});

test('20. Post-mortem V2.1 lint catches PROMPT_LEAK_ON_CANVAS, RIGHT_EDGE_IP_OCCLUSION, UNPROTECTED_P21_EXTRA_HAND, and MISSING_KPI_POPOUT_ON_STATS', async () => {
  const {lintSceneHtml} = await import('../scene-lint.mjs');

  const leakyBadHtml = `<!doctype html><html><head><style>
    .corner-peek { position: absolute; right: 20px; bottom: 80px; }
    .body-text { font-size: 46px; }
  </style></head><body>
    <div class="body-text">任务要求：把差距讲清楚，美国投资 23倍，高端算力 74% 对比 14%</div>
    <div class="corner-peek"><img id="afengImg" src="p21_closed.png" /></div>
    <script src="./_shared/stage-shell.js"></script>
    <script>
      window.__getSfxCues = () => [];
      window.__renderAt = function(t, rms, lipState) {
        window.AfengStage.applyCornerPeek(peek, t, rms, {side: 'right'});
        window.AfengStage.updateAfengLip(afengImg, 'p21', rms, lipState);
      };
    </script></body></html>`;
  const rBad = lintSceneHtml(leakyBadHtml, {file: 'leaky_bad.html'});
  assert.equal(rBad.ok, false, 'PROMPT_LEAK_ON_CANVAS must be a blocking error');
  assert.ok(rBad.errors.some(e => e.code === 'PROMPT_LEAK_ON_CANVAS'), 'Expected PROMPT_LEAK_ON_CANVAS error');
  assert.ok(rBad.warnings.some(w => w.code === 'RIGHT_EDGE_IP_OCCLUSION'), 'Expected RIGHT_EDGE_IP_OCCLUSION warning');
  assert.ok(rBad.warnings.some(w => w.code === 'UNPROTECTED_P21_EXTRA_HAND'), 'Expected UNPROTECTED_P21_EXTRA_HAND warning');
  assert.ok(rBad.warnings.some(w => w.code === 'MISSING_KPI_POPOUT_ON_STATS'), 'Expected MISSING_KPI_POPOUT_ON_STATS warning');

  const cleanV21Html = `<!doctype html><html><head><style>
    .corner-peek { position: absolute; left: 18px; bottom: 72px; }
    .p21-crop { overflow: hidden; height: 390px; }
    .kpi-pop { font-size: 96px; }
  </style></head><body>
    <div class="kpi-pop">23倍 · 74% vs 14%</div>
    <div class="corner-peek p21-crop"><img id="afengImg" /></div>
    <script src="./_shared/stage-shell.js"></script>
    <script>
      window.__getSfxCues = () => [];
      window.__renderAt = function(t, rms, lipState) {
        window.AfengStage.applyCornerPeek(peek, t, rms, {side: 'left'});
        window.AfengStage.updateAfengLip(afengImg, 'p21', rms, lipState);
      };
    </script></body></html>`;
  const rGood = lintSceneHtml(cleanV21Html, {file: 'clean_v21.html'});
  assert.equal(rGood.ok, true);
  assert.equal(rGood.errors.length, 0);
  assert.ok(!rGood.warnings.some(w => ['RIGHT_EDGE_IP_OCCLUSION', 'UNPROTECTED_P21_EXTRA_HAND', 'MISSING_KPI_POPOUT_ON_STATS'].includes(w.code)));
});


// ---- v2.3 复盘第一层门禁：mouth-probe / sfx-check / subtitle-diff / manifest ----
const FINAL_CUT = '/home/hatch/workspace/browser_downloads/sess-39031026/browser-download-20261202T002223.463233409Z-8-AI___12_AI_________10____________.mp4';
const SCRIPT_V8 = '/home/hatch/workspace/your_files/9个AI概念扫盲_口播初稿.md';

test('21. mouth-probe.mjs: 精修版开场嘴在动且大致跟语音（人工抽查一致），静止片判 MOUTH_FROZEN', async (t) => {
  const {runMouthProbe} = await import('../mouth-probe.mjs');
  const tmp = makeTempDir('afeng-mouth-');
  try {
    if (!fs.existsSync(FINAL_CUT)) { t.skip('精修版成片夹具不在本机，跳过实测断言'); return; }
    const rep = await runMouthProbe({video: FINAL_CUT, out: path.join(tmp, 'final')});
    assert.equal(rep.ok, true, `精修版嘴型探针应通过：${JSON.stringify(rep.reasons)}`);
    assert.equal(rep.frameCount, 20);
    assert.equal(rep.openCount, 11, `开帧数应为 11/20（人工抽查 11 个 1 秒采样 6 帧张嘴，同一开合率）：${rep.openCount}`);
    assert.ok(rep.lumRange > 1, `亮度极差应明显大于 0（实测 8.34）：${rep.lumRange}`);
    assert.ok(rep.correlation >= 0.3 && rep.correlation < 0.6, `与音频包络相关系数应为中度跟随（实测 0.422）：${rep.correlation}`);
    assert.equal(rep.fixedRhythm.fixed, false, '嘴部序列不应有固定节律');
    assert.ok(fs.existsSync(rep.contactSheet));
    assert.equal(fs.readFileSync(rep.contactSheet).readUInt32BE(0), 0x89504e47, 'mouth-contact-sheet.png 应为 PNG');

    // 反向对照：10 秒纯色静止片 + 静音 → MOUTH_FROZEN
    const frozenMp4 = path.join(tmp, 'frozen.mp4');
    runFfmpeg([
      '-y', '-hide_banner', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=c=0xFFFDF5:s=320x180:r=10:d=10',
      '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono:d=10',
      '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      frozenMp4,
    ]);
    const frozen = await runMouthProbe({video: frozenMp4, out: path.join(tmp, 'frozen')});
    assert.equal(frozen.ok, false);
    assert.ok(frozen.reasons.some(r => r.code === 'MOUTH_FROZEN'), `静止片应判 MOUTH_FROZEN：${JSON.stringify(frozen.reasons)}`);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('22. sfx-check.mjs: 精修版 18 处气口全无可闻音效（人工抽查一致）；beep 对照正反皆准', async (t) => {
  const {runSfxCheck} = await import('../sfx-check.mjs');
  const tmp = makeTempDir('afeng-sfx-');
  try {
    if (!fs.existsSync(FINAL_CUT)) { t.skip('精修版成片夹具不在本机，跳过实测断言'); return; }
    const rep = await runSfxCheck({video: FINAL_CUT, mode: 'gaps', out: path.join(tmp, 'final')});
    assert.equal(rep.ok, false);
    assert.ok(rep.gapCount >= 13, `应至少检测到 13 处段间气口：${rep.gapCount}`);
    assert.equal(rep.audibleGapCount, 0, '没有任何气口内含可闻音效');
    assert.ok(rep.reasons.some(r => r.code === 'SFX_MISSING_AT_TRANSITIONS'));
    assert.ok(Math.max(...rep.gaps.map(g => g.peakDb)) < -40, '气口内最高峰值应 < -40 dBFS');

    // 正向对照：10 秒片，t=5.0 处 0.3 秒 880Hz 蜂鸣
    const beepWav = path.join(tmp, 'beep.wav');
    const beepMp4 = path.join(tmp, 'beep.mp4');
    const pointsPath = path.join(tmp, 'points.json');
    runFfmpeg(['-y', '-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=0.3:sample_rate=16000', '-af', 'adelay=4850:all=1,apad=whole_dur=10', '-c:a', 'pcm_s16le', beepWav]);
    runFfmpeg(['-y', '-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xFFFDF5:s=320x180:r=10:d=10', '-i', beepWav, '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', beepMp4]);

    fs.writeFileSync(pointsPath, JSON.stringify([{t: 5.0, label: '蜂鸣'}]), 'utf8');
    const hit = await runSfxCheck({video: beepMp4, mode: 'points', points: pointsPath, out: path.join(tmp, 'hit')});
    assert.equal(hit.ok, true, `蜂鸣点应通过：${JSON.stringify(hit.points)}`);
    assert.ok(hit.points[0].peakDb > -40);

    fs.writeFileSync(pointsPath, JSON.stringify([{t: 2.0, label: '静音处'}]), 'utf8');
    const miss = await runSfxCheck({video: beepMp4, mode: 'points', points: pointsPath, out: path.join(tmp, 'miss')});
    assert.equal(miss.ok, false);
    assert.ok(miss.points[0].reasons.some(r => r.code === 'SFX_TOO_QUIET'));
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('23. subtitle-diff.mjs: 好字幕通过，自编台词判 INVENTED_LINE，提前出字判 EARLY_SUBTITLE', async (t) => {
  const {runSubtitleDiff} = await import('../subtitle-diff.mjs');
  const tmp = makeTempDir('afeng-subdiff-');
  try {
    if (!fs.existsSync(SCRIPT_V8)) { t.skip('v8 口播稿夹具不在本机，跳过'); return; }
    const goodSrt = path.join(tmp, 'good.srt');
    const badSrt = path.join(tmp, 'bad.srt');
    const earlySrt = path.join(tmp, 'early.srt');
    const wordsPath = path.join(tmp, 'words.json');
    const goodText = [
      '1\n00:00:00,000 --> 00:00:04,500\n不是吧，刷个抖音满屏都是 Token、MCP、Agent、Skill\n',
      '2\n00:00:04,500 --> 00:00:09,000\n这些 AI 术语听得你直犯迷糊，总觉得不写代码根本摸不着门？\n',
      '3\n00:00:09,000 --> 00:00:14,000\n今天不带你硬啃枯燥词典，咱们直接把 AI 当成一位大厨\n',
    ].join('\n');
    fs.writeFileSync(goodSrt, goodText, 'utf8');
    fs.writeFileSync(badSrt, goodText + '\n4\n00:01:00,000 --> 00:01:04,000\n像 GLM 快手便宜、DeepSeek 性价比高、GPT 和 Claude 擅长啃硬菜\n', 'utf8');
    fs.writeFileSync(earlySrt, goodText.replace('00:00:04,500 --> 00:00:09,000', '00:00:00,000 --> 00:00:04,500'), 'utf8');
    // 合成词级时间戳夹具：按字 0.12 秒推进，与好字幕对齐（测试里注明这是合成夹具）。
    const words = [];
    let start = 0;
    for (const [text, cueStart] of [
      ['不是吧，刷个抖音满屏都是 Token、MCP、Agent、Skill', 0],
      ['这些 AI 术语听得你直犯迷糊，总觉得不写代码根本摸不着门？', 4.5],
      ['今天不带你硬啃枯燥词典，咱们直接把 AI 当成一位大厨', 9.0],
    ]) {
      start = cueStart;
      for (const ch of text) {
        if ('，。、？！ '.includes(ch)) continue;
        words.push({word: ch, start: Math.round(start * 1000) / 1000, end: Math.round((start + 0.12) * 1000) / 1000});
        start += 0.12;
      }
    }
    fs.writeFileSync(wordsPath, JSON.stringify(words), 'utf8');

    const good = await runSubtitleDiff({srt: goodSrt, script: SCRIPT_V8, words: wordsPath, out: path.join(tmp, 'good')});
    assert.equal(good.ok, true, `好字幕应通过：${JSON.stringify(good.cues)}`);
    assert.equal(good.cueCount, 3);

    const bad = await runSubtitleDiff({srt: badSrt, script: SCRIPT_V8, out: path.join(tmp, 'bad')});
    assert.equal(bad.ok, false);
    assert.ok(bad.cues[3].reasons.some(r => r.code === 'INVENTED_LINE'), '校准版自编台词必须判 INVENTED_LINE');

    const early = await runSubtitleDiff({srt: earlySrt, script: SCRIPT_V8, words: wordsPath, out: path.join(tmp, 'early')});
    assert.equal(early.ok, false);
    assert.ok(early.cues[1].reasons.some(r => r.code === 'EARLY_SUBTITLE'), '提前 4.5 秒出字必须判 EARLY_SUBTITLE');
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

test('24. package-delivery.mjs 清单带版本号、sha256 与变更摘要（复盘根因 H）', async () => {
  const {packageDelivery} = await import('../package-delivery.mjs');
  const tmp = makeTempDir('afeng-pkg-manifest-');
  try {
    const vid = path.join(tmp, 'final_sub.mp4');
    const srt = path.join(tmp, 'final.srt');
    const covH = path.join(tmp, 'cover_h.png');
    const covV = path.join(tmp, 'cover_v.png');
    const copy = path.join(tmp, 'douyin.md');
    const bundle = path.join(tmp, 'bundle');
    runFfmpeg([
      '-y', '-hide_banner', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=c=0xFFFDF5:s=320x180:r=10:d=1',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=1',
      '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
      vid,
    ]);
    fs.writeFileSync(srt, '1\n00:00:00,000 --> 00:00:00,800\n零基础上手测试\n', 'utf8');
    fs.writeFileSync(covH, makeRgbaPng(1600, 1200, () => [255, 219, 88, 255]));
    fs.writeFileSync(covV, makeRgbaPng(1080, 1440, () => [255, 219, 88, 255]));
    fs.writeFileSync(copy, '# 标题\n零基础实战干货\n#AI工具 #零基础 #一只阿风\n', 'utf8');

    const res = await packageDelivery({bundleDir: bundle, video: vid, srt, coverH: covH, coverV: covV, copy, version: 'v2.3-test', changes: '修好四只眼；补 MCP 插头连线'});
    assert.equal(res.version, 'v2.3-test');
    assert.equal(res.changes, '修好四只眼；补 MCP 插头连线');
    assert.match(res.files.video.sha256, /^[0-9a-f]{64}$/);
    assert.match(res.files.srt.sha256, /^[0-9a-f]{64}$/);
    assert.match(res.files.coverHorizontal.sha256, /^[0-9a-f]{64}$/);
    const manifest = JSON.parse(fs.readFileSync(res.manifestPath, 'utf8'));
    assert.equal(manifest.version, 'v2.3-test');
    assert.equal(manifest.files.video.sha256, res.files.video.sha256);

    // 不传版本时保持向后兼容（字段为 null，不报错）
    const legacy = await packageDelivery({bundleDir: path.join(tmp, 'bundle2'), video: vid, srt, coverH: covH, coverV: covV, copy});
    assert.equal(legacy.version, null);
    assert.equal(legacy.changes, null);
    assert.match(legacy.files.video.sha256, /^[0-9a-f]{64}$/);
  } finally {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
});

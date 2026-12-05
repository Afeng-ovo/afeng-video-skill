import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadCatalog, inferVisualDNA, recommendBeat, planStoryboard, fillPromptTemplate } from './recommend-motion.mjs';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, '..');

const M = require(path.join(SKILL_ROOT, 'assets', 'motion-archetypes.js'));

test('Static source scan: zero forbidden non-deterministic JS or CSS animation rules', () => {
  const jsSrc = fs.readFileSync(path.join(SKILL_ROOT, 'assets', 'motion-archetypes.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(SKILL_ROOT, 'assets', 'visual-textures.css'), 'utf8');

  const forbiddenJs = ['requestAnimationFrame', 'Date.now', 'performance.now', 'Math.random'];
  for (const token of forbiddenJs) {
    assert.equal(jsSrc.includes(token), false, `JS must not contain ${token}`);
  }

  assert.equal(/@keyframes/i.test(cssSrc), false, 'CSS must not contain @keyframes');
  assert.equal(/transition\s*:/i.test(cssSrc), false, 'CSS must not contain transition:');
  const cssWithoutSvgNs = cssSrc.replace(/http:\/\/www\.w3\.org\/2000\/svg/gi, '');
  assert.equal(/https?:\/\//i.test(cssWithoutSvgNs), false, 'CSS must not depend on external HTTP URLs');
});

test('M1-M5 motion invariants: non-linear easing, clamped stagger, 0.5x fastExit, layered settle vs spring', () => {
  // M1: non-linear
  assert.notEqual(M.ease.settle(0.5), 0.5);
  assert.notEqual(M.ease.snappy(0.5), 0.5);
  assert.notEqual(M.ease.camera(0.5), 0.5);
  assert.notEqual(M.ease.leave(0.5), 0.5);

  // M5: ease.settle has strictly 0 overshoot (<= 1.0) across [0, 1]
  for (let i = 0; i <= 100; i++) {
    const u = i / 100;
    const val = M.ease.settle(u);
    assert.ok(val >= 0 && val <= 1 + 1e-9, `ease.settle(${u})=${val} exceeded [0,1]`);
  }

  // M5: spring overshoots > 1.0 then converges near 1.0
  assert.equal(M.spring(-0.1), 0);
  let maxSpring = 0;
  for (let t = 0; t <= 1.2; t += 0.02) {
    maxSpring = Math.max(maxSpring, M.spring(t, { damping: 12, stiffness: 180 }));
  }
  assert.ok(maxSpring > 1.05, `expected spring overshoot > 1.05, got ${maxSpring}`);
  assert.ok(Math.abs(M.spring(1.5, { damping: 12, stiffness: 180 }) - 1) < 0.02);

  // M3: staggerWindows clamps step to [0.10, 0.20]
  const sLow = M.staggerWindows(3, 1.0, { step: 0.02, dur: 0.5 });
  assert.ok(Math.abs((sLow[1].start - sLow[0].start) - 0.10) < 1e-9);
  const sHigh = M.staggerWindows(3, 1.0, { step: 0.80, dur: 0.5 });
  assert.ok(Math.abs((sHigh[1].start - sHigh[0].start) - 0.20) < 1e-9);

  // M4: fastExit uses 0.5 * enterDur
  const ex = M.fastExit(1.15, 1.0, 0.6);
  assert.ok(Math.abs(ex.exitDur - 0.3) < 1e-9);
  assert.equal(M.fastExit(1.3, 1.0, 0.6).opacity, 0);
});

test('All 12 archetype primitives are pure deterministic functions and clamp boundaries', () => {
  const calls = () => [
    M.compoundEnter(0.32, 0.1, 0.5),
    M.splitFlap(0.35, 0.1, 0.6, { fromText: 'OLD', toText: 'NEW' }),
    M.typewriterReveal(0.4, 0.1, 0.5, 'Hello Motion'),
    M.highlighterSweep(0.4, 0.1, 0.4),
    M.scatterGather(0.9, [{ label: 'A' }, { label: 'B' }], { scatterAt: 0.2, gatherAt: 0.8 }),
    M.elasticType(0.55, [0.4]),
    M.squeezeCollide(0.55, 0.45, 0.5),
    M.trailGhosts(0.45, 0.1, 0.8),
    M.foldTransition(0.4, 0.1, 0.5),
    M.beatPulse(0.45, [0.3]),
    M.cursorPath(0.3, [{ t: 0, x: 0, y: 0 }, { t: 0.5, x: 400, y: 200, click: true }]),
    M.cardDeck(0.5, 3, { start: 0.1 }),
    M.scrollViewport(0.4, [{ t: 0, scrollY: 0, zoom: 1 }, { t: 0.8, scrollY: 400, zoom: 1.4 }]),
    M.strokeDraw(0.35, 0.1, 0.6, 500),
    M.stageMorph(0.9, [0, 0.5, 1.0]),
    M.risoOffset(0.3, 0.1, 0.5),
    M.collageStack(0.5, 4, { start: 0.1 }),
    M.filmGrainSeed(1.37, 12),
    M.kpiRoll(0.4, 0.1, 0.5, { from: 0, to: 100 }),
    M.pipelineFlow(0.6, 3, { start: 0.1 }),
    M.barReveal(0.4, [30, 80, 50], { start: 0.1 }),
    M.mosaicWipe(0.3, 0.1, 0.4, { cols: 8, rows: 4 }),
    M.rpgMeter(0.4, 0.1, 0.5),
    M.asciiScramble(0.35, 0.1, 0.5, 'READY'),
    M.hudSweep(1.1),
    M.flipShowcase(1.2, 3),
    M.galleryTrack(0.5, [{ t: 0, x: 0, zoom: 1 }, { t: 1, x: -600, zoom: 1.1 }]),
    M.spherePoints(8, 0.7),
    M.handDrawCircle(0.35, 0.1, 0.5, 420),
    M.stepperProgress(0.8, 4, { start: 0, stepDur: 0.45 }),
    M.stickySlap(0.35, 0.1, 0.45, { restAngle: -2.2 }),
    M.voiceWaveBars(1.2, 0.45, 12),
    M.stickerPop(0.35, 0.1, 0.45, { restAngle: -4 }),
    M.velocityAt(tVal => ({ x: tVal * 100, y: tVal * tVal * 20 }), 0.5),
    M.lagged(tVal => tVal * 10, 0.5, 0.1),
    M.dampedSettle(0.25, 2.4, 5.5),
    M.handheld(1.4, 6),
    M.docParkAndDeal(3.0, 3, { dur: 5.8 }),
    M.monotone([[0, 0], [1, 10], [2, 10]])(0.5),
    M.track([[0, [0, 1]], [1, [100, 1.2]]])(0.5),
    M.envelope(0.5, 0, 2, 0.3, 0.3)
  ];

  assert.deepEqual(calls(), calls());

  const bars = M.voiceWaveBars(0, 0, 12);
  assert.equal(bars.length, 12);
  for (const b of bars) {
    assert.ok(b.heightPct >= 16 && b.heightPct <= 100, `Unexpected bar height ${b.heightPct}`);
  }

  // Mulberry PRNG determinism & [0, 1) bounds
  const rngA = M.mulberry(42);
  const rngB = M.mulberry(42);
  for (let i = 0; i < 8; i++) {
    const v = rngA();
    assert.equal(v, rngB());
    assert.ok(v >= 0 && v < 1);
  }

  // Monotone spline: zero overshoot on flat shelf
  const mono = M.monotone([[0, 0], [1, 10], [2, 10]]);
  for (let k = 0; k <= 20; k++) {
    const val = mono(k / 10);
    assert.ok(val >= 0 && val <= 10 + 1e-9, `monotone overshoot: ${val}`);
  }

  // Multi-dimensional track & docParkAndDeal recipe checks
  const trVal = M.track([[0, [0, 1]], [1, [100, 1.2]]])(0.5);
  assert.equal(trVal.length, 2);
  assert.ok(trVal[0] > 0 && trVal[0] < 100);

  const dp = M.docParkAndDeal(3.0, 3, { dur: 5.8 });
  assert.equal(dp.doc.xPct, -55);
  assert.equal(dp.doc.scale, 0.92);
  assert.equal(dp.pills.length, 3);
  assert.equal(M.dampedSettle(-0.1), 0);
  assert.equal(M.envelope(0, 0, 2, 0.3, 0.3), 0);
  assert.equal(M.envelope(1, 0, 2, 0.3, 0.3), 1);

  // Boundary clamp checks
  assert.equal(M.splitFlap(-1, 0.1, 0.5, { fromText: 'AAA', toText: 'BBB' }).text, 'AAA');
  assert.equal(M.splitFlap(9, 0.1, 0.5, { fromText: 'AAA', toText: 'BBB' }).text, 'BBB');
  assert.equal(M.asciiScramble(-1, 0.1, 0.5, 'DONE').text, '');
  assert.equal(M.asciiScramble(9, 0.1, 0.5, 'DONE').text, 'DONE');
  assert.equal(M.strokeDraw(9, 0.1, 0.5, 600).dashoffset, 0);
});

test('Catalog integrity: catalog-51.json and catalog-all-51.md match all 51 effects with zero missing/duplicate IDs', () => {
  const cat = loadCatalog(path.join(SKILL_ROOT, 'assets', 'catalog-51.json'));
  assert.equal(cat.effects.length, 51);
  assert.equal(cat.archetypes.length, 12);
  assert.ok(cat.visualDNAs.some(d => d.id === 'paper-desk-editorial'), 'paper-desk-editorial DNA must be registered');

  const archIds = new Set(cat.archetypes.map(a => a.id));
  const seenIds = new Set();
  let codeOrHybrid = 0;
  let aiGen = 0;

  for (const eff of cat.effects) {
    assert.ok(eff.id >= 1 && eff.id <= 51);
    assert.equal(seenIds.has(eff.id), false, `Duplicate effect id ${eff.id}`);
    seenIds.add(eff.id);
    assert.equal(eff.code, `#${String(eff.id).padStart(2, '0')}`);
    assert.ok(eff.name && eff.categories.length >= 1);
    assert.ok(eff.usageNote && eff.originalPrompt && eff.promptTemplate);
    if (eff.track === 'ai-gen') {
      assert.equal(eff.archetypeId, null);
      aiGen += 1;
    } else {
      assert.ok(archIds.has(eff.archetypeId), `Unknown archetypeId ${eff.archetypeId}`);
      codeOrHybrid += 1;
    }
  }
  assert.equal(codeOrHybrid, 38);
  assert.equal(aiGen, 13);

  const md = fs.readFileSync(path.join(SKILL_ROOT, 'references', 'catalog-all-51.md'), 'utf8');
  const matches = [...md.matchAll(/^### (#\d{2}) (.+)$/gm)];
  assert.equal(matches.length, 51, `Expected 51 markdown headings, found ${matches.length}`);
  for (let i = 0; i < 51; i++) {
    assert.equal(matches[i][1], cat.effects[i].code);
    assert.equal(matches[i][2].trim(), cat.effects[i].name);
  }
});

test('Autonomous recommender enforces track isolation, adjacent anti-repetition, M6 energy pacing, and slot filling', () => {
  const cat = loadCatalog(path.join(SKILL_ROOT, 'assets', 'catalog-51.json'));
  const sampleBeats = [
    { id: 'P01', intent: 'hook', assets: 'text_only', durationSec: 4, text: 'AI 动效为什么总像 PPT？' },
    { id: 'P02', intent: 'hook', assets: 'text_only', durationSec: 4, text: '因为你缺了这 3 个核心机制' },
    { id: 'P03', intent: 'hook', assets: 'text_only', durationSec: 5, text: '下面直接拆解给你看' },
    { id: 'P04', intent: 'demo', assets: 'ui_screen', durationSec: 8, text: '第一步输入提示词并点击生成' },
    { id: 'P05', intent: 'data', assets: 'text_only', durationSec: 6, text: '51 套预设直接收敛成 12 大原型' },
    { id: 'P06', intent: 'cta', assets: 'text_only', durationSec: 4, text: '点赞收藏，下期带你实操' }
  ];

  // 0. Style decoupling check: zero Neo-Brutalist lock-in terms across core files
  const styleCheckedFiles = [
    path.join(SKILL_ROOT, 'SKILL.md'),
    path.join(SKILL_ROOT, 'assets', 'catalog-51.json'),
    path.join(SKILL_ROOT, 'assets', 'visual-textures.css'),
    path.join(SKILL_ROOT, 'scripts', 'recommend-motion.mjs')
  ];
  for (const fp of styleCheckedFiles) {
    const content = fs.readFileSync(fp, 'utf8');
    assert.equal(/afeng-neobrutal|ms-neobrutal-bridge/i.test(content), false, `Removed bridge/DNA token found in ${fp}`);
  }

  // 0b. Autonomous --dna auto inference
  const uiDna = inferVisualDNA([{ intent: 'demo', assets: 'ui_screen', text: 'SaaS 产品界面演示' }], cat);
  assert.equal(uiDna.id, 'clean-tech-glass');
  const storyDna = inferVisualDNA([{ intent: 'story', assets: 'text_only', text: '个人日常故事记录' }], cat);
  assert.ok(['warm-minimal-story', 'editorial-riso-zine'].includes(storyDna.id));

  // 1. code_only never picks ai-gen even on story/3D prompts
  const codeRec = recommendBeat(
    { intent: 'story', assets: 'text_only', durationSec: 12 },
    { catalog: cat, channel: 'code_only', dna: 'auto', topN: 10 }
  );
  assert.equal(codeRec.dnaMode, 'auto-inferred');
  assert.ok(codeRec.candidates.length > 0);
  for (const c of codeRec.candidates) {
    assert.notEqual(c.effect.track, 'ai-gen');
  }

  // 2. Storyboard planner prevents adjacent archetype repetition and 3 consecutive high-energy beats
  const plan = planStoryboard(sampleBeats, {
    catalog: cat,
    dna: 'auto',
    channel: 'hybrid',
    maxAiGen: 1
  });
  assert.equal(plan.dnaMode, 'auto-inferred');

  // 2b. Mixed DNA mode allows free style selection per beat
  const mixedPlan = planStoryboard(sampleBeats, {
    catalog: cat,
    dna: 'auto',
    allowMixedDna: true,
    channel: 'code_only'
  });
  assert.equal(mixedPlan.dnaMode, 'mixed');

  assert.equal(plan.beats.length, 6);
  assert.ok(plan.aiGenUsed <= 1, 'must respect maxAiGen cap');

  for (let i = 1; i < plan.beats.length; i++) {
    const prevA = plan.beats[i - 1].selectedEffect.archetypeId;
    const currA = plan.beats[i].selectedEffect.archetypeId;
    if (prevA && currA) {
      assert.notEqual(currA, prevA, `Adjacent beats P0${i} and P0${i + 1} repeated archetype ${currA}`);
    }
  }

  for (let i = 2; i < plan.beats.length; i++) {
    const e0 = plan.beats[i - 2].selectedEffect.energy;
    const e1 = plan.beats[i - 1].selectedEffect.energy;
    const e2 = plan.beats[i].selectedEffect.energy;
    assert.equal(e0 === 'high' && e1 === 'high' && e2 === 'high', false, `3 consecutive high-energy beats at index ${i}`);
  }

  // 3. Slot filling works cleanly
  const filled = fillPromptTemplate('品牌「{{品牌名}}」，标语「{{标语}}」', { 品牌名: '阿风工具箱', 标语: '即刻开拍' });
  assert.equal(filled, '品牌「阿风工具箱」，标语「即刻开拍」');
});

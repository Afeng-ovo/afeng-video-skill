#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_CATALOG_PATH = path.resolve(__dirname, '..', 'assets', 'catalog-51.json');

export function loadCatalog(catalogPath = DEFAULT_CATALOG_PATH) {
  const raw = fs.readFileSync(catalogPath, 'utf8');
  return JSON.parse(raw);
}

export function fillPromptTemplate(template, slots = {}) {
  if (!template) return '';
  return String(template).replace(/\{\{([^}]+)\}\}/g, (_, key) => {
    const k = key.trim();
    if (Object.prototype.hasOwnProperty.call(slots, k) && slots[k] !== undefined && slots[k] !== '') {
      return String(slots[k]);
    }
    return `{{${k}}}`;
  });
}

function normalizeAssets(assets) {
  if (!assets) return ['text_only'];
  if (Array.isArray(assets)) return assets.length ? assets : ['text_only'];
  return String(assets)
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

export function inferVisualDNA(beatsInput, catalog) {
  const beats = Array.isArray(beatsInput) ? beatsInput : [beatsInput];
  const dnas = catalog.visualDNAs || [];
  const scores = new Map(dnas.map(d => [d.id, 0]));

  for (const beat of beats) {
    const b = beat || {};
    const intent = b.intent || 'concept';
    const assets = normalizeAssets(b.assets);
    const hintText = `${b.text || ''} ${b.topic || ''}`.toLowerCase();

    for (const eff of catalog.effects) {
      const intentHit = eff.intents.includes(intent);
      const assetHit = assets.some(a => eff.requiredAssets.includes(a));
      if (!intentHit && !assetHit) continue;
      const weight = (intentHit ? 2 : 0) + (assetHit ? 1.5 : 0);
      for (const dnaId of eff.compatibleDNAs) {
        if (scores.has(dnaId)) {
          scores.set(dnaId, scores.get(dnaId) + weight);
        }
      }
    }

    // Domain/content priors
    if (assets.includes('ui_screen') || intent === 'demo' || /saas|app|产品|软件|界面|工具|网站/i.test(hintText)) {
      scores.set('clean-tech-glass', (scores.get('clean-tech-glass') || 0) + 18);
    }
    if (assets.includes('character') || /像素|游戏|rpg|博物/i.test(hintText)) {
      scores.set('pixel-arcade-explainer', (scores.get('pixel-arcade-explainer') || 0) + 18);
    }
    if (/代码|终端|cli|api|hud|ai|算法|黑客|科幻/i.test(hintText)) {
      scores.set('cyber-terminal-hud', (scores.get('cyber-terminal-hud') || 0) + 14);
    }
    if (intent === 'story' || intent === 'quote' || /故事|日常|生活|旅行|Vlog|品牌/i.test(hintText)) {
      scores.set('warm-minimal-story', (scores.get('warm-minimal-story') || 0) + 14);
      scores.set('editorial-riso-zine', (scores.get('editorial-riso-zine') || 0) + 10);
    }
    if (intent === 'hook' || intent === 'contrast' || intent === 'data' || intent === 'cta') {
      scores.set('swiss-editorial-modern', (scores.get('swiss-editorial-modern') || 0) + 10);
    }
  }

  let bestDna = dnas[0];
  let bestScore = -Infinity;
  for (const d of dnas) {
    const s = scores.get(d.id) ?? 0;
    if (s > bestScore) {
      bestScore = s;
      bestDna = d;
    }
  }
  return bestDna;
}

function buildBeatSfxCues(beatStartSec, archetype) {
  const lead = -0.015;
  const cues = archetype && Array.isArray(archetype.sfxCues) ? archetype.sfxCues : ['pop_card'];
  const hitDur = archetype ? archetype.hitDurSec : 0.5;
  return cues.slice(0, 2).map((type, idx) => ({
    t: Number(Math.max(0, beatStartSec + (idx === 0 ? 0 : hitDur * 0.6) + lead).toFixed(3)),
    type,
    gain: idx === 0 ? 0.85 : 0.72,
    note: idx === 0 ? 'pre-hit lead (-15ms)' : 'secondary beat'
  }));
}

function scoreEffect(effect, beat, opts) {
  const {
    channel = 'hybrid',
    dna = 'swiss-editorial-modern',
    allowMixedDna = false,
    prevArchetypeId = null,
    usedArchetypeCounts = new Map(),
    prevTwoHighEnergy = false,
    aiGenRemaining = 2,
    archetypeMap
  } = opts;

  // Hard track isolation
  if (channel === 'code_only' && effect.track === 'ai-gen') {
    return { score: -Infinity, reasons: ['excluded: code_only forbids ai-gen'] };
  }
  if (effect.track === 'ai-gen' && channel === 'hybrid' && aiGenRemaining <= 0) {
    return { score: -Infinity, reasons: ['excluded: hybrid ai-gen quota exhausted'] };
  }

  // Anti-repetition on adjacent beats for code/hybrid archetypes
  if (prevArchetypeId && effect.archetypeId && effect.archetypeId === prevArchetypeId) {
    return { score: -Infinity, reasons: [`excluded: adjacent repeat of ${prevArchetypeId}`] };
  }

  let score = 0;
  const reasons = [];
  const intent = beat.intent || 'concept';
  const assets = normalizeAssets(beat.assets);
  const durationSec = Number(beat.durationSec || 6);

  // 1. Intent alignment
  const intentIdx = effect.intents.indexOf(intent);
  if (intentIdx === 0) {
    score += 40;
    reasons.push(`primary intent match (${intent})`);
  } else if (intentIdx > 0) {
    score += 28 - intentIdx * 3;
    reasons.push(`intent match (${intent})`);
  } else {
    score -= 12;
  }

  // 2. Visual DNA compatibility (bypassed if allowMixedDna is true)
  if (!allowMixedDna) {
    if (effect.compatibleDNAs.includes(dna)) {
      score += 22;
      reasons.push(`DNA match (${dna})`);
    } else {
      score -= 10;
    }
  } else {
    reasons.push('mixed-dna free style mode');
  }

  // 3. Asset compatibility
  const hasMatchingAsset = assets.some(a => effect.requiredAssets.includes(a));
  if (hasMatchingAsset) {
    score += 18;
    reasons.push(`asset ready (${assets.join(',')})`);
  } else if (effect.requiresAsset && !assets.some(a => a !== 'text_only')) {
    score -= 26;
    reasons.push('penalty: requires uploaded media');
  }

  // 4. Duration & track fit
  if (effect.track === 'ai-gen') {
    if (durationSec >= 8 && durationSec <= 40) {
      score += 8;
    } else if (durationSec < 5) {
      score -= 18;
    }
    if (channel === 'hybrid') {
      if (intent === 'hook' || intent === 'story' || intent === 'showcase') {
        score += 12;
        reasons.push('spectacle candidate for ai-gen');
      } else {
        score -= 14;
      }
    }
  } else {
    if (durationSec >= 2 && durationSec <= 15) {
      score += 10;
    }
    if (channel === 'code_only' && effect.track === 'code-native') {
      score += 8;
    }
  }

  // 5. M6 Energy pacing guard (avoid 3 consecutive high-energy beats)
  if (prevTwoHighEnergy) {
    if (effect.energy === 'high') {
      score -= 35;
      reasons.push('pacing penalty: 3rd consecutive high-energy beat');
    } else {
      score += 20;
      reasons.push('pacing boost: visual rest/readability');
    }
  }

  // 6. Mild global variety penalty to avoid reusing same archetype across a short piece
  if (effect.archetypeId && usedArchetypeCounts.has(effect.archetypeId)) {
    score -= usedArchetypeCounts.get(effect.archetypeId) * 8;
  }

  // 7. Mild preference for lower standard credit cost among ties
  score += Math.max(0, 6 - (effect.creditsStandard || 50) / 25);

  const arch = effect.archetypeId ? archetypeMap.get(effect.archetypeId) : null;
  if (arch && arch.intents.includes(intent)) {
    score += 6;
  }

  return { score: Number(score.toFixed(2)), reasons };
}

export function recommendBeat(beat, opts = {}) {
  const catalog = opts.catalog || loadCatalog();
  const archetypeMap = new Map(catalog.archetypes.map(a => [a.id, a]));
  const requestedDna = opts.dna || 'auto';
  const allowMixedDna = Boolean(opts.allowMixedDna);

  let dnaObj;
  let dnaMode;
  if (allowMixedDna) {
    dnaObj = requestedDna !== 'auto'
      ? (catalog.visualDNAs.find(d => d.id === requestedDna) || inferVisualDNA([beat], catalog))
      : inferVisualDNA([beat], catalog);
    dnaMode = 'mixed';
  } else if (requestedDna === 'auto') {
    dnaObj = inferVisualDNA([beat], catalog);
    dnaMode = 'auto-inferred';
  } else {
    dnaObj = catalog.visualDNAs.find(d => d.id === requestedDna) || catalog.visualDNAs[0];
    dnaMode = 'explicit';
  }

  const scored = [];
  for (const eff of catalog.effects) {
    const res = scoreEffect(eff, beat, {
      ...opts,
      dna: dnaObj.id,
      allowMixedDna,
      archetypeMap
    });
    if (Number.isFinite(res.score)) {
      const arch = eff.archetypeId ? archetypeMap.get(eff.archetypeId) : null;
      scored.push({
        score: res.score,
        reasons: res.reasons,
        effect: {
          id: eff.id,
          code: eff.code,
          name: eff.name,
          track: eff.track,
          archetypeId: eff.archetypeId,
          energy: eff.energy,
          defaultAspect: eff.defaultAspect,
          defaultDurationSec: eff.defaultDurationSec,
          creditsStandard: eff.creditsStandard,
          creditsPro: eff.creditsPro,
          compatibleDNAs: eff.compatibleDNAs
        },
        archetype: arch
          ? {
              id: arch.id,
              name: arch.name,
              primitives: arch.primitives,
              defaultTextures: arch.defaultTextures,
              hitDurSec: arch.hitDurSec,
              holdDurSec: arch.holdDurSec
            }
          : null,
        filledPrompt: fillPromptTemplate(eff.promptTemplate, {
          ...beat.slots,
          核心文案: beat.slots?.核心文案 || beat.text || '',
          主标题: beat.slots?.主标题 || beat.text || '',
          核心主题: beat.slots?.核心主题 || beat.text || ''
        })
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.effect.id - b.effect.id);

  const topN = opts.topN || 3;
  return {
    dna: dnaObj,
    dnaMode,
    candidates: scored.slice(0, topN)
  };
}

export function planStoryboard(beats, opts = {}) {
  const catalog = opts.catalog || loadCatalog();
  const channel = opts.channel || 'hybrid';
  const maxAiGen = channel === 'code_only' ? 0 : (opts.maxAiGen !== undefined ? Number(opts.maxAiGen) : 2);
  const requestedDna = opts.dna || 'auto';
  const allowMixedDna = Boolean(opts.allowMixedDna);

  let dnaObj;
  let dnaMode;
  if (allowMixedDna) {
    dnaObj = requestedDna !== 'auto'
      ? (catalog.visualDNAs.find(d => d.id === requestedDna) || inferVisualDNA(beats, catalog))
      : inferVisualDNA(beats, catalog);
    dnaMode = 'mixed';
  } else if (requestedDna === 'auto') {
    dnaObj = inferVisualDNA(beats, catalog);
    dnaMode = 'auto-inferred';
  } else {
    dnaObj = catalog.visualDNAs.find(d => d.id === requestedDna) || catalog.visualDNAs[0];
    dnaMode = 'explicit';
  }

  const archetypeMap = new Map(catalog.archetypes.map(a => [a.id, a]));
  const usedArchetypeCounts = new Map();

  let prevArchetypeId = null;
  let prevEnergies = [];
  let aiGenUsed = 0;
  let cursorSec = 0;
  let totalCreditsStandard = 0;
  let totalCreditsPro = 0;
  const warnings = [];
  const plan = [];

  for (let i = 0; i < beats.length; i++) {
    const beat = beats[i] || {};
    const durationSec = Number(beat.durationSec || 5);
    const prevTwoHighEnergy =
      prevEnergies.length >= 2 &&
      prevEnergies[prevEnergies.length - 1] === 'high' &&
      prevEnergies[prevEnergies.length - 2] === 'high';

    let rec = recommendBeat(beat, {
      catalog,
      channel,
      dna: dnaObj.id,
      allowMixedDna,
      prevArchetypeId,
      usedArchetypeCounts,
      prevTwoHighEnergy,
      aiGenRemaining: maxAiGen - aiGenUsed,
      topN: 3
    });

    if (!rec.candidates.length) {
      warnings.push(`Beat ${beat.id || i + 1}: relaxed adjacent anti-repeat due to narrow pool`);
      rec = recommendBeat(beat, {
        catalog,
        channel,
        dna: dnaObj.id,
        allowMixedDna,
        prevArchetypeId: null,
        usedArchetypeCounts,
        prevTwoHighEnergy: false,
        aiGenRemaining: maxAiGen - aiGenUsed,
        topN: 3
      });
    }

    const picked = rec.candidates[0];
    const arch = picked.effect.archetypeId ? archetypeMap.get(picked.effect.archetypeId) : null;

    if (picked.effect.archetypeId) {
      usedArchetypeCounts.set(
        picked.effect.archetypeId,
        (usedArchetypeCounts.get(picked.effect.archetypeId) || 0) + 1
      );
    }

    if (picked.effect.track === 'ai-gen') {
      aiGenUsed += 1;
      totalCreditsStandard += picked.effect.creditsStandard;
      totalCreditsPro += picked.effect.creditsPro;
    }

    const beatPlan = {
      beatId: beat.id || `P${String(i + 1).padStart(2, '0')}`,
      startSec: Number(cursorSec.toFixed(2)),
      endSec: Number((cursorSec + durationSec).toFixed(2)),
      durationSec,
      intent: beat.intent || 'concept',
      text: beat.text || '',
      track: picked.effect.track,
      selectedEffect: picked.effect,
      selectedArchetype: picked.archetype,
      score: picked.score,
      reasons: picked.reasons,
      sfxCues: buildBeatSfxCues(cursorSec, arch),
      filledPrompt: picked.filledPrompt,
      alternatives: rec.candidates.slice(1).map(c => ({
        code: c.effect.code,
        name: c.effect.name,
        archetypeId: c.effect.archetypeId,
        track: c.effect.track,
        score: c.score
      }))
    };

    plan.push(beatPlan);
    cursorSec += durationSec;
    prevArchetypeId = picked.effect.archetypeId || null;
    prevEnergies.push(picked.effect.energy);
  }

  return {
    dna: dnaObj,
    dnaMode,
    channel,
    maxAiGen,
    aiGenUsed,
    totalDurationSec: Number(cursorSec.toFixed(2)),
    estimatedAiGenCredits: {
      standard: totalCreditsStandard,
      pro: totalCreditsPro
    },
    warnings,
    beats: plan
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--')) continue;
    const key = tok.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

function formatHuman(result, isStoryboard) {
  if (!isStoryboard) {
    const lines = [
      `Visual DNA (${result.dnaMode}): ${result.dna.id} (${result.dna.name})`,
      `Top ${result.candidates.length} Recommendations:`
    ];
    result.candidates.forEach((c, idx) => {
      const archLabel = c.archetype ? `${c.archetype.id} ${c.archetype.name}` : 'AI-Gen Direct';
      lines.push(
        `  ${idx + 1}. [${c.effect.track}] ${c.effect.code} ${c.effect.name} -> ${archLabel} (score=${c.score})`
      );
      if (c.archetype) {
        lines.push(`     Primitives: ${c.archetype.primitives.join(', ')} | Textures: ${c.archetype.defaultTextures.join(', ')}`);
      } else {
        lines.push(`     Jimeng Credits: Standard ~${c.effect.creditsStandard} / Pro ~${c.effect.creditsPro}`);
        lines.push(`     Prompt: ${c.filledPrompt}`);
      }
      lines.push(`     Reasons: ${c.reasons.join('; ')}`);
    });
    return lines.join('\n');
  }

  const lines = [
    `Visual DNA (${result.dnaMode}): ${result.dna.id} (${result.dna.name}) | Channel: ${result.channel} | Duration: ${result.totalDurationSec}s`,
    `AI-Gen Used: ${result.aiGenUsed}/${result.maxAiGen} (Est. Credits: Standard ~${result.estimatedAiGenCredits.standard} / Pro ~${result.estimatedAiGenCredits.pro})`
  ];
  if (result.warnings.length) {
    lines.push(`Warnings: ${result.warnings.join(' | ')}`);
  }
  result.beats.forEach(b => {
    const archLabel = b.selectedArchetype ? `${b.selectedArchetype.id} ${b.selectedArchetype.name}` : 'AI-Gen Direct';
    lines.push(
      `- [${b.beatId}] ${b.startSec}s-${b.endSec}s (${b.intent}, ${b.selectedEffect.energy}) -> [${b.track}] ${b.selectedEffect.code} ${b.selectedEffect.name} (${archLabel})`
    );
    if (b.selectedArchetype) {
      lines.push(`  MotionStudio: ${b.selectedArchetype.primitives.join(', ')} | SFX: ${b.sfxCues.map(s => `${s.type}@${s.t}s`).join(', ')}`);
    } else {
      lines.push(`  Jimeng Prompt: ${b.filledPrompt}`);
    }
  });
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const catalog = loadCatalog();
  const dna = args.dna || 'auto';
  const channel = args.channel || 'hybrid';
  const allowMixedDna = Boolean(args['allow-mixed-dna']);

  if (args.storyboard) {
    const rawBeats = fs.readFileSync(path.resolve(String(args.storyboard)), 'utf8');
    const beats = JSON.parse(rawBeats);
    const maxAiGen = args['max-ai-gen'] !== undefined ? Number(args['max-ai-gen']) : 2;
    const result = planStoryboard(beats, { catalog, dna, channel, maxAiGen, allowMixedDna });
    console.log(args.json ? JSON.stringify(result, null, 2) : formatHuman(result, true));
    return;
  }

  const beat = {
    intent: args.intent || 'concept',
    assets: args.assets || 'text_only',
    durationSec: args.duration ? Number(args.duration) : 6,
    text: args.text || ''
  };
  const result = recommendBeat(beat, { catalog, dna, channel, allowMixedDna, topN: Number(args.top || 3) });
  console.log(args.json ? JSON.stringify(result, null, 2) : formatHuman(result, false));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}

#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 渲染前 0.2s 静态合约门禁（scene-lint.mjs）：
// 阻断缺陷：缺失 __renderAt、未接入三态 lipState、缺失 __getSfxCues、主讲坐标下探字幕禁入带、evalCamera 末段平坡；
// 非阻断提醒：缺少大字重点词锚点（.afeng-kw-stamp / >=44px 强调块）。
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

function makeError(code, message) {
  return Object.assign(new Error(message), {code});
}

function stripComments(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
}

export function lintSceneHtml(html, {file = 'scene.html', baseDir = null} = {}) {
  const raw = String(html || '');
  const clean = stripComments(raw);
  const errors = [];
  const warnings = [];

  if (/\bAfengStage\b/.test(clean) && !/<script[^>]+stage-shell\.js/i.test(clean)) {
    errors.push({
      code: 'MISSING_STAGE_SHELL_SCRIPT',
      file,
      message: '脚本引用了 AfengStage 但未引入 <script src="./_shared/stage-shell.js"></script>。',
    });
  }

  const hasRenderAt = /window\.__renderAt\s*=|function\s+renderAt\s*\(/.test(clean);
  if (!hasRenderAt) {
    errors.push({
      code: 'RENDER_HOOK_MISSING',
      file,
      message: '缺少确定性渲染入口 window.__renderAt(t, rms, lipState)。',
    });
  }

  const usesLipHelper = /updateAfengLip\s*\(/.test(clean) || /id=["']afengImg["']/.test(clean);
  if (usesLipHelper) {
    const lipMatch = clean.match(/updateAfengLip\s*\(([^)]+)\)/);
    const argCount = lipMatch ? lipMatch[1].split(',').length : 0;
    const hasLipParam = /__renderAt\s*=\s*(?:async\s*)?function\s*\([^)]*lipState/i.test(clean) || /\blipState\b/.test(clean);
    if (!hasLipParam || (lipMatch && argCount < 4)) {
      errors.push({
        code: 'LIP_STATE_NOT_WIRED',
        file,
        message: '检测到阿风角色但未传入三态音节口型参数 lipState（需 __renderAt(t, rms, lipState) 并传给 updateAfengLip 第 4 参）。',
      });
    }
  }

  if (!/window\.__getSfxCues\s*=/.test(clean)) {
    errors.push({
      code: 'SFX_CUES_MISSING',
      file,
      message: '缺少因果音效声明 window.__getSfxCues(dur)，音画无点击/转场音效联动。',
    });
  }

  // Check scene <style> rules for presenter bottom negative offset dipping into y:980-1070px subtitle strip
  const styleBlocks = [...clean.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n');
  const presenterRules = [...styleBlocks.matchAll(/(?:#presenter|\.afeng-presenter-wrap)[^{]*\{([^}]*)\}/gi)];
  for (const rule of presenterRules) {
    const body = rule[1];
    const bm = body.match(/bottom\s*:\s*-(\d+(?:\.\d+)?)\s*px/i);
    if (bm && Number(bm[1]) > 10) {
      errors.push({
        code: 'PRESENTER_SUBTITLE_COLLISION',
        file,
        message: `人物容器设置 bottom: -${bm[1]}px（<-10px），会下探进底部 66px 字幕通栏安全带；请设为 bottom: 0 或正值。`,
      });
      break;
    }
  }

  // Check evalCamera keyframes span to at least t >= 0.88 (when normalized 0..1)
  const camMatch = clean.match(/evalCamera\s*\([^,]+,\s*\[([\s\S]*?)\]\s*\)/);
  if (camMatch) {
    const ts = [...camMatch[1].matchAll(/\bt\s*:\s*([0-9]+(?:\.[0-9]+)?)/g)].map(m => Number(m[1]));
    if (ts.length >= 2) {
      const maxT = Math.max(...ts);
      if (maxT > 0 && maxT <= 1.05 && maxT < 0.88) {
        errors.push({
          code: 'CAMERA_END_PLATEAU',
          file,
          message: `evalCamera 归一化关键帧最高仅到 t=${maxT}（<0.88），尾段静止易触发 stillness 门禁失败。`,
        });
      }
    }
  }

  const hasKeywordAnchor =
    /class=["'][^"']*(?:afeng-kw-stamp|afeng-title-beat1|afeng-title-beat2)/.test(clean) ||
    /font-size\s*:\s*(?:4[4-9]|[5-9]\d|1\d\d)\s*px/i.test(clean);
  if (!hasKeywordAnchor) {
    warnings.push({
      code: 'MISSING_KEYWORD_ANCHOR',
      file,
      message: '未检测到 .afeng-kw-stamp 或 >=44px 大字结论锚点；如当前拍非纯高密表单 UI，建议补充 1-2 个重点大字印章。',
    });
  }

  if (usesLipHelper) {
    const hasRichMotion = /(?:applyActorMotion|evalCamera|evalCursor|applyStageShake|updateFrameSeq|dampedStep|actionEnvelope|seg\s*\()/.test(clean);
    if (!hasRichMotion) {
      warnings.push({
        code: 'POSSIBLE_STATIC_PPT_LAYOUT',
        file,
        message: '检测到阿风角色但未调用 applyActorMotion / evalCamera / applyStageShake / dampedStep / seg 等表演或镜头运动函数，存在退化成“静态 PPT 展板”风险。',
      });
    }
  }

  // Warn if real-screenshot container is < 900px wide
  const shotRules = [...styleBlocks.matchAll(/(?:\.afeng-real-shot|\.real-shot|[.#][\w-]*(?:shot|screenshot)[\w-]*)[^{]*\{([^}]*)\}/gi)];
  for (const sr of shotRules) {
    const wm = sr[1].match(/\bwidth\s*:\s*(\d+(?:\.\d+)?)\s*px/i);
    if (wm && Number(wm[1]) > 0 && Number(wm[1]) < 900) {
      warnings.push({
        code: 'SMALL_SCREENSHOT_BOX',
        file,
        message: `真实截图展示框宽度仅 ${wm[1]}px（<900px），手机端文字极易模糊看不清；请放大至 >=920px 并用 object-fit: contain。`,
      });
      break;
    }
  }

  // Warn against tiny body/card text (<34px) that degrades mobile legibility back into PPT boards
  for (const rm of styleBlocks.matchAll(/([^{}]+)\{([^}]+)\}/g)) {
    const sel = rm[1].trim();
    if (/\b(?:nb-corner-tag|nb-badge|exact-tag|afeng-badge|afeng-sub|afeng-hint|body|html)\b/i.test(sel)) continue;
    const fm = rm[2].match(/\bfont-size\s*:\s*(\d+(?:\.\d+)?)\s*px/i);
    if (fm && Number(fm[1]) < 34) {
      warnings.push({
        code: 'TINY_CONTENT_FONT',
        file,
        message: `样式选择器 "${sel}" 字号仅 ${fm[1]}px（<34px），手机端观看易糊成 PPT 小字清单，建议提升至 >=42px。`,
      });
      break;
    }
  }

  // Warn against blind pixel `top: Npx` on screenshot highlight overlays instead of aspect-locked `%`
  const hasPixelGuessHi =
    /(?:\.(?:hi-bar|exact-hi|hi-box)|#(?:hiBar|hiBox))[^{]*\{[^}]*\btop\s*:\s*\d+(?:\.\d+)?\s*px/i.test(styleBlocks) ||
    /(?:id=["'](?:hiBar|hiBox)["'][^>]*style=["'][^"']*\btop\s*:\s*\d+(?:\.\d+)?\s*px|class=["'][^"']*\b(?:hi-bar|exact-hi)\b[^"']*["'][^>]*style=["'][^"']*\btop\s*:\s*\d+(?:\.\d+)?\s*px)/i.test(clean);
  if (hasPixelGuessHi) {
    warnings.push({
      code: 'PIXEL_GUESS_HIGHLIGHT_BOX',
      file,
      message: '截图高亮框仍在使用像素 top: Npx 硬编码定位，易受 object-fit 缩放漂移框偏条目；请改用锁纵横比容器内的实测 % 坐标。',
    });
  }

  // Warn if opening p01 scene has styling but lacks an >=80px hero opening title
  if (/^p01(?:[._-].*)?\.html$/i.test(file) && styleBlocks.trim()) {
    const hasHeroSize =
      /font-size\s*:\s*(?:[89]\d|[1-9]\d{2})(?:\.\d+)?\s*px/i.test(clean) ||
      /class=["'][^"']*afeng-title-beat1/.test(clean);
    if (!hasHeroSize) {
      warnings.push({
        code: 'MISSING_OPENING_HERO_TITLE',
        file,
        message: 'p01 开场缺少 >=80px 醒目主题大标题，黄金前 4 秒难以抓人注意力。',
      });
    }
  }

  // Warn if mountAccessory directly targets an element with .pos-center
  for (const am of clean.matchAll(/mountAccessory\s*\(\s*([A-Za-z_$][\w$]*)\s*,/g)) {
    const varName = am[1];
    const directTagRx = new RegExp(`id=["']${varName}["'][^>]*class=["'][^"']*\\bpos-center\\b`, 'i');
    if (directTagRx.test(clean)) {
      warnings.push({
        code: 'CENTER_ACCESSORY_HOST',
        file,
        message: `mountAccessory 直接挂载在带 .pos-center 的满宽容器 #${varName} 上会导致配件偏移，请在内部包一层 position:relative;display:inline-block 的宿主 div。`,
      });
      break;
    }
  }

  // Visual heartbeat gate: flag sparse long beats (>8.5s average per transition) & uncapped >5s fullscreen hammer holds
  const cuesObjMatch = clean.match(/\bCUES\s*=\s*\{([\s\S]*?)\}/);
  if (cuesObjMatch) {
    const numEntries = [...cuesObjMatch[1].matchAll(/(\w+)\s*:\s*([0-9]+(?:\.[0-9]+)?)/g)].map(m => [m[1], Number(m[2])]);
    const durEntry = numEntries.find(([k]) => k === 'dur');
    const durSec = durEntry ? durEntry[1] : 0;
    const cueMarks = numEntries.filter(([k]) => k !== 'dur');
    const propThresholds = new Set(
      [...clean.matchAll(/\b(?:p\d+|p[A-Za-z]|frac)\s*[<>]=?\s*(0\.\d+)/g)].map(m => m[1]),
    ).size;
    const extraTimeExprs = new Set(
      [
        ...[...clean.matchAll(/\bt\s*[<>]=?\s*(CUES\.\w+\s*[+*]\s*[0-9.]+|[0-9]+(?:\.[0-9]+)?)/g)].map(m => m[1].replace(/\s+/g, '')),
        ...[...clean.matchAll(/\bslamAt\s*:\s*(t\w+|CUES\.\w+)/g)].map(m => m[1]),
      ],
    ).size;
    const floorSteps = [...clean.matchAll(/\bMath\.floor\s*\([^)]*\*\s*([2-9])\b/g)].reduce(
      (sum, m) => sum + Math.max(0, Number(m[1]) - 1),
      0,
    );
    const totalTransitions = Math.max(1, cueMarks.length + propThresholds + extraTimeExprs + floorSteps);
    if (durSec > 14 && durSec / totalTransitions > 8.5) {
      warnings.push({
        code: 'BEAT_HOLD_TOO_LONG',
        file,
        message: `分镜总长 ${durSec.toFixed(1)}s 仅检测到 ${totalTransitions} 次画面视觉状态切换（平均 ${(durSec / totalTransitions).toFixed(1)}s/拍 > 8.5s），建议拆出子拍递进高光或卡片推演以防观众看腻。`,
      });
    }
    const hammerCue = cueMarks.find(([k]) => /^(?:tHammer|tHm|tG|tA2)$/i.test(k));
    if (/\.hammer-wrap\b/.test(clean) && hammerCue) {
      const nextAfterHammer = cueMarks.map(([, v]) => v).filter(v => v > hammerCue[1]).sort((a, b) => a - b)[0] ?? durSec;
      const hammerSpan = nextAfterHammer - hammerCue[1];
      const hasSubHammerSplit = /(?:(?:p\d+|p[A-Za-z]|frac)\s*[<>]=?\s*0\.\d+|inHammerBlast|inB[24]Hammer|inHammerCard|inCard)/.test(clean);
      if (hammerSpan > 5.0 && !hasSubHammerSplit) {
        warnings.push({
          code: 'HAMMER_HOLD_TOO_LONG',
          file,
          message: `全屏大字重锤（${hammerCue[0]}→${nextAfterHammer.toFixed(1)}s，跨度 ${hammerSpan.toFixed(1)}s > 5s）无子拍拆解，建议封顶 3~4s 后切回对比图或要点卡。`,
        });
      }
    }
  }


  // V2 Rule 1: Warn against persistent full-height standing side-NPC eating ~30% of stage width
  const standingActorRules = [...styleBlocks.matchAll(/(?:#actor-layer|#presenter|\.afeng-presenter-wrap|\.actor-wrap)[^{]*\{([^}]*)\}/gi)];
  const usesAntiNpcPattern = /(?:applyCornerPeek|renderDebateSplit|visible\s*:\s*false|#peek-actor|\.pos-peek-)/i.test(clean);
  if (!usesAntiNpcPattern) {
    for (const ar of standingActorRules) {
      const body = ar[1];
      const wm = body.match(/\bwidth\s*:\s*(\d+(?:\.\d+)?)\s*px/i);
      const hm = body.match(/\bheight\s*:\s*(\d+(?:\.\d+)?)\s*px/i);
      if ((wm && Number(wm[1]) >= 440) || (hm && Number(hm[1]) >= 540)) {
        warnings.push({
          code: 'STATIC_STANDING_NPC',
          file,
          message: `检测到大型常驻站桩人物容器（${wm ? 'width:' + wm[1] + 'px ' : ''}${hm ? 'height:' + hm[1] + 'px' : ''}）且未见 applyCornerPeek / visible:false / renderDebateSplit，易造成“右侧常驻人机站桩”抢占主内容区；建议改为全幅 MG + 角落探头补刀或剧场分屏。`,
        });
        break;
      }
    }
  }

  // V2 Rule 2: Warn against soft large border-radius (14px-32px) on cards/panels diluting 0px Neobrutalism
  for (const rm of styleBlocks.matchAll(/([^{}]+)\{([^}]+)\}/g)) {
    const sel = rm[1].trim();
    if (!/(?:card|panel|box|wall|bin|banner|stamp|win|post|note|bar|pill)/i.test(sel)) continue;
    const br = rm[2].match(/\bborder-radius\s*:\s*(\d+(?:\.\d+)?)\s*px/i);
    if (br && Number(br[1]) >= 14 && Number(br[1]) <= 32) {
      warnings.push({
        code: 'SOFT_ROUNDED_CARD_STYLE',
        file,
        message: `样式选择器 "${sel}" 使用了圆角 border-radius: ${br[1]}px，易稀释「一只阿风」0px 锐利新粗野主义波普锋芒；主卡片/印章/框体请保持 0px 直角。`,
      });
      break;
    }
  }


  // V2 Rule 3: Warn against crude solid-color rectangle blink bars covering anime hair/bangs
  if (/(?:#blink-bar|\.blink-bar)[^{]*\{[^}]*background\s*:/i.test(styleBlocks)) {
    warnings.push({
      code: 'CRUDE_BLINK_OVERLAY',
      file,
      message: '检测到纯色矩形眨眼遮罩（#blink-bar），易直接糊在刘海上造成穿帮；请改用官方姿势切换或透明序列帧实现动态，勿用色块硬盖人脸。',
    });
  }


  // V2 Rule 4: Warn when scene mentions >=3 AI brands/models but renders zero SVG/img brand icons
  const mentionedBrands = new Set(
    [...clean.matchAll(/\b(?:OpenAI|Anthropic|Claude|Gemini|GPT-?\d|DeepSeek|Kimi|Qwen|GLM-?\d|MiniMax|Grok)\b/gi)].map(m => m[0].toLowerCase().replace(/\d.*$/, '')),
  );
  const hasBrandIcon = /<svg\b|brand-ico|logo|icon\.(?:png|svg|webp)/i.test(clean);
  if (mentionedBrands.size >= 3 && !hasBrandIcon) {
    warnings.push({
      code: 'MISSING_BRAND_ICONS',
      file,
      message: `场景提及 ${mentionedBrands.size} 个具体 AI 品牌/模型却未检测到任何品牌 Logo 图标（SVG 或 <img>）；提及具体公司/模型时必须配真实图标，避免退化成纯文字清单。`,
    });
  }


  // V2.1 Rule 5 (Blocking): Catch leaked internal prompt/task instructions on visible HTML canvas
  const visibleHtmlText = clean
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const promptLeakMatch = visibleHtmlText.match(/(?:任务要求|修改要求|用户要求|按照要求|系统提示|提示词[:：]|\[待补充\]|\bTODO:|\bFIXME:)/);
  if (promptLeakMatch) {
    errors.push({
      code: 'PROMPT_LEAK_ON_CANVAS',
      file,
      message: `检测到画布可见文本疑似泄漏内部任务/提示词（"${promptLeakMatch[0]}"）；必须彻底隔离工程指令与观众可见文案。`,
    });
  }

  // V2.1 Rule 6: Warn if corner-peek / side IP sits on the right edge (occluded by Douyin right-side avatar/buttons & talks to wall)
  const rightPeekCss = /(?:#peek-actor|\.corner-peek|\.ip-peek|\.pos-peek-right)[^{]*\{[^}]*\bright\s*:\s*\d+(?:\.\d+)?\s*(?:px|%)/i.test(styleBlocks);
  const rightPeekJs = /applyCornerPeek\s*\([^)]*side\s*:\s*['"]right['"]/i.test(clean);
  if (rightPeekCss || rightPeekJs) {
    warnings.push({
      code: 'RIGHT_EDGE_IP_OCCLUSION',
      file,
      message: '检测到角落探头 IP 放在画面右侧（right），既会让朝右人物“对着墙说话”，又会被抖音右侧头像与互动按钮遮挡；请默认改放左下角（left）。',
    });
  }

  // V2.1 Rule 7: Warn if p21 front-facing sprite is used without bottom crop protection (prevents stray 3rd hand artifact)
  const usesP21 = /['"`]p21['"`]|p21_(?:closed|half|open)\.png/i.test(clean);
  const hasP21Crop = /overflow\s*:\s*hidden/i.test(clean) || /clip-path\s*:/i.test(clean);
  if (usesP21 && !hasP21Crop) {
    warnings.push({
      code: 'UNPROTECTED_P21_EXTRA_HAND',
      file,
      message: '检测到正面立绘 p21 但缺少 overflow:hidden 底部裁切保护，原图底边残留的多余手部易穿帮；请用裁切容器遮住底部约 14% 并自然落在桌沿上。',
    });
  }

  // V2.1 Rule 8: Warn when scene contains >=2 prominent numeric stats without a KPI pop-out / stamp emphasis class
  const statHits = visibleHtmlText.match(/\d+(?:\.\d+)?\s*(?:倍|%|万|亿|分|个月)/g) || [];
  const hasKpiPopout = /(?:kpi-pop|kpi-stamp|stat-pop|afeng-kw-stamp|pop-num|num-pop)/i.test(clean);
  if (statHits.length >= 2 && !hasKpiPopout) {
    warnings.push({
      code: 'MISSING_KPI_POPOUT_ON_STATS',
      file,
      message: `场景出现 ${statHits.length} 处关键数据（如 ${statHits.slice(0, 2).join('、')}）却未配置关键数据弹跳突现样式（kpi-pop / kpi-stamp / afeng-kw-stamp），建议让核心数字随口播节奏弹跳突现增强动感。`,
    });
  }

  // Verify local image asset references and sprite pose prefixes when running against disk file
  if (baseDir) {
    const absBase = path.resolve(baseDir);
    for (const im of clean.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
      const src = im[1].trim();
      if (!src || /^(?:https?:|data:|blob:)/i.test(src)) continue;
      const target = path.resolve(absBase, src);
      if (!fs.existsSync(target)) {
        errors.push({
          code: 'MISSING_ASSET_REF',
          file,
          message: `<img> 引用的本地资源不存在：${src} (${target})`,
        });
      }
    }
    const spritesConst = clean.match(/\bSPRITES\s*=\s*["']([^"']+)["']/);
    const defaultSpriteDir = spritesConst ? path.resolve(absBase, spritesConst[1]) : null;
    for (const lm of clean.matchAll(/updateAfengLip\s*\(\s*[^,]+,\s*(["'])([^"']+)\1\s*,[^,]+,[^,)]+(?:,\s*(["'])([^"']+)\3)?/g)) {
      const pose = lm[2].trim();
      const sDir = lm[4] ? path.resolve(absBase, lm[4].trim()) : defaultSpriteDir;
      if (sDir && fs.existsSync(sDir)) {
        const expected = path.join(sDir, `${pose}_closed.png`);
        if (!fs.existsSync(expected)) {
          errors.push({
            code: 'MISSING_ASSET_REF',
            file,
            message: `updateAfengLip 使用的姿势前缀 "${pose}" 缺少雪碧图：${expected}`,
          });
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    file,
    errors,
    warnings,
  };
}

export async function lintScenesDir(dir) {
  const absDir = path.resolve(dir);
  if (!fs.existsSync(absDir)) throw makeError('DIR_NOT_FOUND', `找不到分镜目录：${absDir}`);
  const files = (await fsp.readdir(absDir))
    .filter(f => /^p\d+.*\.html$/i.test(f))
    .sort();
  if (files.length === 0) throw makeError('NO_SCENES', `目录下未找到 pXX.html 分镜文件：${absDir}`);

  const results = [];
  let errorCount = 0;
  let warningCount = 0;
  for (const f of files) {
    const full = path.join(absDir, f);
    const html = await fsp.readFile(full, 'utf8');
    const r = lintSceneHtml(html, {file: f, baseDir: absDir});
    errorCount += r.errors.length;
    warningCount += r.warnings.length;
    results.push(r);
  }
  return {
    ok: errorCount === 0,
    dir: absDir,
    sceneCount: files.length,
    errorCount,
    warningCount,
    results,
  };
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
      case '--dir': opts.dir = val; break;
      case '--file': opts.file = val; break;
      default: throw makeError('ARGUMENT', `不支持的选项：${tok}`);
    }
  }
  return opts;
}

async function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.help || (!opts.dir && !opts.file)) {
    console.log('用法: node scripts/scene-lint.mjs --dir <03_分段场景> | --file <p01.html>');
    return;
  }
  let res;
  if (opts.file) {
    const abs = path.resolve(opts.file);
    res = lintSceneHtml(await fsp.readFile(abs, 'utf8'), {file: path.basename(abs), baseDir: path.dirname(abs)});
  } else {
    res = await lintScenesDir(opts.dir);
  }
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  if (!res.ok) process.exitCode = 2;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch(err => {
    process.stderr.write(JSON.stringify({ok: false, code: err.code || 'SCENE_LINT_ERROR', message: err.message}) + '\n');
    process.exitCode = 1;
  });
}

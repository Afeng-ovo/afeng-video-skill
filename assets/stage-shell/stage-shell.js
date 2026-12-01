// 一只阿风｜标准确定性运动与共享舞台控制库（无 rAF/Date.now 漂移，纯数学函数）
(function (global) {
  'use strict';

  function clamp01(x) {
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }

  function lerp(a, b, u) {
    return a + (b - a) * u;
  }

  function window01(t, start, end) {
    if (end <= start) return t >= end ? 1 : 0;
    return clamp01((t - start) / (end - start));
  }

  function cubicBezier(p1x, p1y, p2x, p2y) {
    const cx = 3 * p1x, bx = 3 * (p2x - p1x) - cx, ax = 1 - cx - bx;
    const cy = 3 * p1y, by = 3 * (p2y - p1y) - cy, ay = 1 - cy - by;
    function sampleX(u) { return ((ax * u + bx) * u + cx) * u; }
    function sampleY(u) { return ((ay * u + by) * u + cy) * u; }
    function sampleDX(u) { return (3 * ax * u + 2 * bx) * u + cx; }
    return function (x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let u = x;
      for (let i = 0; i < 6; i++) {
        const dx = sampleDX(u);
        if (Math.abs(dx) < 1e-6) break;
        u -= (sampleX(u) - x) / dx;
      }
      return clamp01(sampleY(u));
    };
  }

  const ease = {
    camera: cubicBezier(0.3, 0, 0.25, 1),
    push: cubicBezier(0.35, 0.1, 0.25, 1),
    reveal: cubicBezier(0.16, 1, 0.3, 1),
    travel: cubicBezier(0.22, 0.72, 0.22, 1),
    process: function (p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; },
    leave: cubicBezier(0.5, 0, 0.75, 0.4),
  };

  const LAG = { near: 3 / 60, mid: 5 / 60, far: 7 / 60 };

  function seg(t, start, end, fn) {
    return (fn || ease.process)(window01(t, start, end));
  }

  function bump(t, start, dur) {
    const u = (t - start) / dur;
    return u > 0 && u < 1 ? Math.sin(u * Math.PI) : 0;
  }

  function dampedStep(dt, opts) {
    const zeta = (opts && opts.zeta) || 0.55;
    const omega = (opts && opts.omega) || 9.5;
    if (dt <= 0) return 0;
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * omega * dt) * (Math.cos(wd * dt) + (zeta * omega / wd) * Math.sin(wd * dt));
  }

  function shake(dt, opts) {
    const hz = (opts && opts.hz) || 9;
    const decay = (opts && opts.decay) || 11;
    const span = (opts && opts.span) || 0.34;
    return dt > 0 && dt < span ? Math.sin(dt * 2 * Math.PI * hz) * Math.exp(-dt * decay) : 0;
  }

  function actionEnvelope(t, start, opts) {
    const o = opts || {};
    const ant = seg(t, start - (o.anticipation || 0.14), start) * (1 - seg(t, start, start + 0.06));
    const release = o.release || 0.16;
    return (o.squash || 0.07) * ant - (o.stretch || 0.05) * bump(t, start, release) + (o.settle || 0.02) * bump(t, start + release, release);
  }

  function mountProgressBar(container, activeStep, chapters) {
    const list = Array.isArray(chapters) && chapters.length ? chapters : [
      { id: 1, label: '1 开场痛点' },
      { id: 2, label: '2 核心拆解' },
      { id: 3, label: '3 避坑实战' },
      { id: 4, label: '4 收口总结' },
    ];
    container.className = 'afeng-progress-bar';
    container.innerHTML = list.map(function (ch) {
      const cls = ch.id < activeStep ? 'is-done' : ch.id === activeStep ? 'is-active' : '';
      const mark = ch.id < activeStep ? '✓ ' : '';
      return '<div class="afeng-step-pill ' + cls + '">' + mark + ch.label + '</div>';
    }).join('');
  }

  const POSE_RIG = {
    p1:  { eyes: { x: 0.505, y: 0.300, w: 0.255, h: 0.105, tilt: 0 },  sweat: { x: 0.67, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.64, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.70, y: 0.10, w: 0.12, h: 0.14 } },
    p2:  { eyes: { x: 0.505, y: 0.300, w: 0.255, h: 0.105, tilt: 0 },  sweat: { x: 0.67, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.64, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.70, y: 0.10, w: 0.12, h: 0.14 } },
    p3:  { eyes: { x: 0.495, y: 0.300, w: 0.255, h: 0.105, tilt: 0 },  sweat: { x: 0.66, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.63, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.69, y: 0.10, w: 0.12, h: 0.14 } },
    p4:  { eyes: { x: 0.525, y: 0.300, w: 0.255, h: 0.105, tilt: 0 },  sweat: { x: 0.69, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.66, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.71, y: 0.10, w: 0.12, h: 0.14 } },
    p5:  { eyes: { x: 0.495, y: 0.298, w: 0.255, h: 0.105, tilt: 0 },  sweat: { x: 0.65, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.62, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.68, y: 0.10, w: 0.12, h: 0.14 } },
    p6:  { eyes: { x: 0.485, y: 0.300, w: 0.255, h: 0.105, tilt: 0 },  sweat: { x: 0.65, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.62, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.68, y: 0.10, w: 0.12, h: 0.14 } },
    p7:  { eyes: { x: 0.480, y: 0.305, w: 0.250, h: 0.105, tilt: 0 },  sweat: { x: 0.65, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.62, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.68, y: 0.10, w: 0.12, h: 0.14 } },
    p8:  { eyes: { x: 0.455, y: 0.300, w: 0.255, h: 0.105, tilt: 0 },  sweat: { x: 0.62, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.59, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.65, y: 0.10, w: 0.12, h: 0.14 } },
    p9:  { eyes: { x: 0.390, y: 0.310, w: 0.235, h: 0.100, tilt: 0 },  sweat: { x: 0.56, y: 0.23, w: 0.10, h: 0.13 }, anger: { x: 0.53, y: 0.16, w: 0.10, h: 0.10 }, question: { x: 0.58, y: 0.11, w: 0.12, h: 0.14 } },
    p10: { eyes: { x: 0.508, y: 0.295, w: 0.245, h: 0.105, tilt: 0 },  sweat: { x: 0.67, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.64, y: 0.14, w: 0.10, h: 0.10 }, question: { x: 0.70, y: 0.10, w: 0.12, h: 0.14 } },
    p14: { eyes: { x: 0.498, y: 0.295, w: 0.240, h: 0.105, tilt: 0 },  sweat: { x: 0.66, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.63, y: 0.14, w: 0.10, h: 0.10 }, question: { x: 0.69, y: 0.10, w: 0.12, h: 0.14 } },
    p15: { eyes: { x: 0.510, y: 0.300, w: 0.235, h: 0.100, tilt: 0 },  sweat: { x: 0.66, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.63, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.69, y: 0.10, w: 0.12, h: 0.14 } },
    p17: { eyes: { x: 0.498, y: 0.295, w: 0.245, h: 0.105, tilt: 0 },  sweat: { x: 0.66, y: 0.22, w: 0.10, h: 0.13 }, anger: { x: 0.63, y: 0.14, w: 0.10, h: 0.10 }, question: { x: 0.69, y: 0.10, w: 0.12, h: 0.14 } },
    p18: { eyes: { x: 0.510, y: 0.305, w: 0.245, h: 0.105, tilt: 0 },  sweat: { x: 0.72, y: 0.24, w: 0.10, h: 0.13 }, anger: { x: 0.66, y: 0.15, w: 0.10, h: 0.10 }, question: { x: 0.71, y: 0.10, w: 0.12, h: 0.14 } },
    p21: { eyes: { x: 0.505, y: 0.470, w: 0.420, h: 0.145, tilt: 0 },  sweat: { x: 0.77, y: 0.35, w: 0.11, h: 0.14 }, anger: { x: 0.74, y: 0.24, w: 0.11, h: 0.11 }, question: { x: 0.79, y: 0.16, w: 0.13, h: 0.15 } },
  };

  // 三态音节口型驱动（lipState: 0=closed, 1=half, 2=open）
  function updateAfengLip(imgEl, posePrefix, rms, lipStateOrThreshold, spriteDir) {
    let mouthState = 'closed';
    if (Number.isInteger(lipStateOrThreshold) && lipStateOrThreshold >= 0 && lipStateOrThreshold <= 2) {
      mouthState = lipStateOrThreshold === 2 ? 'open' : (lipStateOrThreshold === 1 ? 'half' : 'closed');
    } else {
      const th = lipStateOrThreshold == null ? 0.14 : lipStateOrThreshold;
      const v = Number(rms) || 0;
      mouthState = v >= 0.44 ? 'open' : (v >= th ? 'half' : 'closed');
    }
    if (imgEl && imgEl.dataset) imgEl.dataset.pose = String(posePrefix || '');
    const base = spriteDir || '../02_素材与图标/afeng_sprites';
    const targetSrc = base + '/' + posePrefix + '_' + mouthState + '.png';
    if (imgEl.getAttribute('src') !== targetSrc) {
      imgEl.setAttribute('src', targetSrc);
    }
  }

  function evalCursor(t, waypoints, clicks) {
    let x = waypoints[0].x;
    let y = waypoints[0].y;
    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
      if (t >= a.t && t <= b.t) {
        const u = ease.travel(window01(t, a.t, b.t));
        x = lerp(a.x, b.x, u);
        y = lerp(a.y, b.y, u);
        break;
      }
      if (t > b.t) {
        x = b.x;
        y = b.y;
      }
    }
    let scale = 1;
    let ripple = null;
    for (let j = 0; j < (clicks || []).length; j++) {
      const ct = clicks[j];
      if (t >= ct - 0.08 && t <= ct + 0.14) {
        scale = 1 - 0.22 * bump(t, ct - 0.08, 0.22);
      }
      if (t >= ct && t <= ct + 0.48) {
        const p = window01(t, ct, ct + 0.48);
        ripple = { x: x, y: y, scale: 0.35 + 1.05 * ease.reveal(p), opacity: 1 - p };
      }
    }
    return { x: x, y: y, scale: scale, ripple: ripple };
  }

  function applyCursor(cursorEl, rippleEl, state) {
    cursorEl.style.transform = 'translate(' + state.x.toFixed(1) + 'px,' + state.y.toFixed(1) + 'px) scale(' + state.scale.toFixed(3) + ')';
    if (state.ripple && rippleEl) {
      rippleEl.style.display = 'block';
      rippleEl.style.left = state.ripple.x.toFixed(1) + 'px';
      rippleEl.style.top = state.ripple.y.toFixed(1) + 'px';
      rippleEl.style.transform = 'scale(' + state.ripple.scale.toFixed(3) + ')';
      rippleEl.style.opacity = state.ripple.opacity.toFixed(3);
    } else if (rippleEl) {
      rippleEl.style.display = 'none';
    }
  }

  function evalCamera(t, keyframes) {
    let scale = keyframes[0].scale;
    let fx = keyframes[0].fx;
    let fy = keyframes[0].fy;
    for (let i = 0; i < keyframes.length - 1; i++) {
      const a = keyframes[i];
      const b = keyframes[i + 1];
      if (t >= a.t && t <= b.t) {
        const u = ease.camera(window01(t, a.t, b.t));
        scale = lerp(a.scale, b.scale, u);
        fx = lerp(a.fx, b.fx, u);
        fy = lerp(a.fy, b.fy, u);
        break;
      }
      if (t > b.t) {
        scale = b.scale;
        fx = b.fx;
        fy = b.fy;
      }
    }
    return { scale: scale, fx: fx, fy: fy };
  }

  function applyCamera(camEl, vpW, vpH, cam) {
    const parent = camEl && camEl.parentElement;
    const w = (parent && parent.clientWidth) || vpW;
    const h = (parent && parent.clientHeight) || vpH;
    let tx = w * 0.5 - cam.fx * cam.scale;
    let ty = h * 0.5 - cam.fy * cam.scale;
    if (cam.scale >= 1) {
      const minTx = w * (1 - cam.scale);
      const minTy = h * (1 - cam.scale);
      if (tx > 0) tx = 0;
      if (tx < minTx) tx = minTx;
      if (ty > 0) ty = 0;
      if (ty < minTy) ty = minTy;
    }
    camEl.style.transform = 'translate(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px) scale(' + cam.scale.toFixed(4) + ')';
  }

  function updateFrameSeq(imgEl, dirPath, totalFrames, fps, t, mode) {
    if (!imgEl || !totalFrames) return;
    const raw = Math.floor(Math.max(0, t) * (fps || 15));
    const idx = mode === 'loop' ? (raw % totalFrames) + 1 : Math.min(totalFrames, raw + 1);
    const src = dirPath + '/f_' + String(idx).padStart(4, '0') + '.jpg';
    if (imgEl.getAttribute('src') !== src) {
      imgEl.setAttribute('src', src);
    }
  }

  function typewriter(text, u) {
    const str = String(text || '');
    return str.slice(0, Math.floor(clamp01(u) * str.length));
  }

  function applyActorMotion(wrapEl, t, rms, opts) {
    if (!wrapEl) return;
    const o = opts || {};
    if (o.visible === false) {
      wrapEl.style.opacity = '0';
      return;
    }
    const active = o.active !== false;
    const v = clamp01(Number(rms) || 0);
    const breathAmp = o.breathAmp == null ? 3 : Number(o.breathAmp);
    const nodAmp = o.nodAmp == null ? 5 : Number(o.nodAmp);
    const baseScale = o.baseScale == null ? 1 : Number(o.baseScale);
    const inactiveScale = o.inactiveScale == null ? 0.92 : Number(o.inactiveScale);
    const inactiveDim = o.inactiveDim == null ? 0.45 : Number(o.inactiveDim);

    let dx = Number(o.offsetX) || 0;
    let dy = (Number(o.offsetY) || 0) + Math.sin(t * 2.1) * breathAmp;
    let rot = Number(o.leanDeg) || 0;
    let scale = (active ? baseScale : inactiveScale) * (1 + 0.006 * Math.sin(t * 2.1));

    if (active && v > 0.04) {
      dy -= v * nodAmp;
      rot += Math.sin(t * 11) * v * 1.4;
    }

    if (o.enterAt != null) {
      const dur = Number(o.enterDur) || 0.35;
      const u = seg(t, Number(o.enterAt), Number(o.enterAt) + dur, ease.reveal);
      const from = o.enterFrom || 'bottom';
      if (from === 'left') dx -= 340 * (1 - u);
      else if (from === 'right') dx += 340 * (1 - u);
      else dy += 220 * (1 - u);
      scale *= 0.94 + 0.06 * u;
    }

    if (o.slamAt != null) {
      const slamT = Number(o.slamAt);
      const env = actionEnvelope(t, slamT, { squash: 0.09, stretch: 0.07, settle: 0.03 });
      scale *= 1 + env;
      dy += bump(t, slamT, 0.16) * (Number(o.slamAmp) || 16);
      rot += bump(t, slamT, 0.18) * (Number(o.slamRot) || 3.5);
    }

    wrapEl.style.transform =
      'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px) rotate(' + rot.toFixed(2) + 'deg) scale(' + scale.toFixed(4) + ')';
    wrapEl.style.opacity = active ? '1' : String(clamp01(1 - inactiveDim * 0.65).toFixed(2));
    wrapEl.style.filter = active ? 'none' : 'brightness(' + (1 - inactiveDim * 0.45).toFixed(2) + ') saturate(0.72)';
  }

  function applyStageShake(el, t, hits) {
    if (!el) return;
    let dx = 0;
    let dy = 0;
    const list = Array.isArray(hits) ? hits : [];
    for (let i = 0; i < list.length; i++) {
      const h = list[i];
      const dt = t - Number(h.t || 0);
      const amp = Number(h.amp || 10);
      const s = shake(dt, { hz: h.hz || 12, decay: h.decay || 10, span: h.span || 0.32 });
      if (s !== 0) {
        dx += s * amp;
        dy += s * amp * 0.7 * Math.cos(dt * 28);
      }
    }
    el.style.transform = (dx === 0 && dy === 0) ? 'none' : 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
  }

  function accessorySvgMarkup(kind) {
    if (kind === 'sunglasses') {
      return '<svg viewBox="0 0 220 90" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">' +
        '<rect x="14" y="20" width="84" height="44" rx="8" fill="#111111" stroke="#111111" stroke-width="5"/>' +
        '<rect x="122" y="20" width="84" height="44" rx="8" fill="#111111" stroke="#111111" stroke-width="5"/>' +
        '<line x1="98" y1="34" x2="122" y2="34" stroke="#111111" stroke-width="6"/>' +
        '<line x1="4" y1="28" x2="16" y2="32" stroke="#111111" stroke-width="6"/>' +
        '<line x1="204" y1="32" x2="216" y2="28" stroke="#111111" stroke-width="6"/>' +
        '<polygon points="24,26 42,26 28,58 18,58" fill="#FFFFFF" opacity="0.32"/>' +
        '<polygon points="132,26 150,26 136,58 126,58" fill="#FFFFFF" opacity="0.32"/>' +
        '</svg>';
    }
    if (kind === 'glasses') {
      return '<svg viewBox="0 0 220 90" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">' +
        '<rect x="14" y="18" width="84" height="46" rx="10" fill="rgba(255,255,255,0.22)" stroke="#111111" stroke-width="6"/>' +
        '<rect x="122" y="18" width="84" height="46" rx="10" fill="rgba(255,255,255,0.22)" stroke="#111111" stroke-width="6"/>' +
        '<line x1="98" y1="34" x2="122" y2="34" stroke="#111111" stroke-width="6"/>' +
        '<line x1="4" y1="28" x2="16" y2="32" stroke="#111111" stroke-width="6"/>' +
        '<line x1="204" y1="32" x2="216" y2="28" stroke="#111111" stroke-width="6"/>' +
        '<line x1="26" y1="28" x2="40" y2="28" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/>' +
        '<line x1="134" y1="28" x2="148" y2="28" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/>' +
        '</svg>';
    }
    if (kind === 'sweat') {
      return '<svg viewBox="0 0 80 100" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M40 8 C54 34 66 52 66 68 C66 84 54 94 40 94 C26 94 14 84 14 68 C14 52 26 34 40 8 Z" fill="#60A5FA" stroke="#111111" stroke-width="5"/>' +
        '<path d="M30 56 C27 64 28 72 34 78" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/>' +
        '</svg>';
    }
    if (kind === 'anger') {
      return '<svg viewBox="0 0 80 80" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M16 32 Q32 32 32 16 M48 16 Q48 32 64 32 M16 48 Q32 48 32 64 M48 64 Q48 48 64 48" fill="none" stroke="#EF4444" stroke-width="8" stroke-linecap="round"/>' +
        '</svg>';
    }
    return '<svg viewBox="0 0 80 100" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">' +
      '<text x="40" y="78" text-anchor="middle" font-size="76" font-weight="900" fill="#FFDB58" stroke="#111111" stroke-width="4">?</text>' +
      '</svg>';
  }

  function resolvePoseAnchor(wrapEl, kind, opts) {
    const o = opts || {};
    const imgEl = wrapEl.querySelector('.afeng-avatar');
    let pose = o.pose || (imgEl && imgEl.dataset && imgEl.dataset.pose) || '';
    if (!pose && imgEl) {
      const src = imgEl.getAttribute('src') || '';
      const m = src.match(/\/(p\d+)_(?:closed|half|open)\.(?:png|webp|jpg)/i);
      if (m) pose = m[1].toLowerCase();
    }
    const rig = POSE_RIG[pose];
    if (!rig) return null;
    const key = (kind === 'sunglasses' || kind === 'glasses') ? 'eyes' : kind;
    return rig[key] || null;
  }

  function mountAccessory(wrapEl, kind, opts) {
    if (!wrapEl) return null;
    const o = opts || {};
    let layer = wrapEl.querySelector('.afeng-acc-layer[data-acc="' + kind + '"]');
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'afeng-acc-layer afeng-acc--' + kind;
      layer.setAttribute('data-acc', kind);
      layer.innerHTML = accessorySvgMarkup(kind);
      wrapEl.appendChild(layer);
    }
    layer.style.display = o.visible === false ? 'none' : 'block';
    const anchor = o.anchor || resolvePoseAnchor(wrapEl, kind, o);
    const mirrored = o.mirrored != null
      ? Boolean(o.mirrored)
      : Boolean(wrapEl.closest('.pos-right, .pos-peek-br') || wrapEl.classList.contains('pos-right') || wrapEl.classList.contains('pos-peek-br'));
    if (anchor) {
      const cx = (mirrored ? 1 - anchor.x : anchor.x) * 100;
      const cy = anchor.y * 100;
      const baseTilt = Number(anchor.tilt) || 0;
      const rot = (mirrored ? -baseTilt : baseTilt) + (Number(o.rotate) || 0);
      const sc = o.scale == null ? 1 : Number(o.scale);
      layer.style.left = cx.toFixed(2) + '%';
      layer.style.right = 'auto';
      layer.style.top = cy.toFixed(2) + '%';
      layer.style.width = (anchor.w * 100).toFixed(2) + '%';
      layer.style.height = (anchor.h * 100).toFixed(2) + '%';
      layer.style.transform =
        'translate(-50%, -50%) rotate(' + rot.toFixed(2) + 'deg) scaleX(' + (mirrored ? -1 : 1) + ') scale(' + sc.toFixed(3) + ')';
    }
    if (o.offsetX != null || o.offsetY != null) {
      layer.style.marginLeft = (Number(o.offsetX) || 0).toFixed(1) + 'px';
      layer.style.marginTop = (Number(o.offsetY) || 0).toFixed(1) + 'px';
    }
    return layer;
  }

  function renderDebateSplit(leftEl, rightEl, activeSide, t, switchAt, dur) {
    if (!leftEl || !rightEl) return;
    const u = switchAt == null ? 1 : seg(t, Number(switchAt), Number(switchAt) + (Number(dur) || 0.35), ease.push);
    let leftPct = 50;
    let rightPct = 50;
    if (activeSide === 'left') {
      leftPct = lerp(50, 57, u);
      rightPct = 100 - leftPct;
    } else if (activeSide === 'right') {
      rightPct = lerp(50, 57, u);
      leftPct = 100 - rightPct;
    }
    leftEl.style.flex = '0 0 ' + leftPct.toFixed(2) + '%';
    rightEl.style.flex = '0 0 ' + rightPct.toFixed(2) + '%';
    leftEl.classList.toggle('is-speaking', activeSide === 'left' || activeSide === 'both');
    leftEl.classList.toggle('is-dimmed', activeSide === 'right');
    rightEl.classList.toggle('is-speaking', activeSide === 'right' || activeSide === 'both');
    rightEl.classList.toggle('is-dimmed', activeSide === 'left');
  }


  function sway(dt, opts) {
    const hz = (opts && opts.hz) || 1.6;
    const decay = (opts && opts.decay) || 3.0;
    const span = (opts && opts.span) || 1.6;
    return (dt > 0 && dt < span) ? Math.sin(dt * 2 * Math.PI * hz) * Math.exp(-dt * decay) : 0;
  }

  function press(dt, opts) {
    const rise = (opts && opts.rise) || 0.05;
    const tau = (opts && opts.tau) || 0.11;
    const span = (opts && opts.span) || 0.5;
    return (dt > 0 && dt < span) ? Math.sin(Math.min(1, dt / rise) * Math.PI / 2) * Math.exp(-dt / tau) : 0;
  }

  function drop(t, t0, t1, height) {
    const h = height == null ? 240 : Number(height);
    if (t < t0) return { y: -h, squash: 0, contact: false };
    if (t < t1) {
      const u = (t - t0) / (t1 - t0);
      return { y: -h * (1 - u * u), squash: -0.05 * u * u, contact: false };
    }
    const dt = t - t1;
    let squash = 0;
    if (dt < 0.05) squash = 0.10 * (dt / 0.05);
    else if (dt < 0.15) squash = 0.10 + (-0.03 - 0.10) * ((dt - 0.05) / 0.10);
    else if (dt < 0.30) squash = -0.03 * (1 - (dt - 0.15) / 0.15);
    return { y: 0, squash: squash, contact: true };
  }

  function respond(t, eventTime, lag, fn) {
    const dt = t - eventTime - (lag == null ? LAG.near : lag);
    return typeof fn === 'function' ? fn(dt) : dampedStep(dt);
  }

  // 无限画布多区运镜（不钳位在单屏 1920x1080 内）
  function evalWorldCamera(t, transitions) {
    let x = 0;
    let y = 0;
    let scale = 1;
    const list = Array.isArray(transitions) ? transitions : [];
    for (let i = 0; i < list.length; i++) {
      const tr = list[i];
      const u = seg(t, Number(tr.start || 0), Number(tr.end || 0), tr.ease || ease.camera);
      x += (Number(tr.dx) || 0) * u;
      y += (Number(tr.dy) || 0) * u;
      if (tr.dScale) scale += Number(tr.dScale) * u;
    }
    return { x: x, y: y, scale: scale };
  }

  function applyWorldCamera(worldEl, cam) {
    if (!worldEl || !cam) return;
    const s = cam.scale == null ? 1 : Number(cam.scale);
    worldEl.style.transform = 'translate3d(' + Number(cam.x || 0).toFixed(1) + 'px,' + Number(cam.y || 0).toFixed(1) + 'px,0)' +
      (Math.abs(s - 1) > 0.0005 ? ' scale(' + s.toFixed(4) + ')' : '');
  }

  // 去站桩「角落探头补刀」驱动（仅在反转/吐槽/砸章时间窗弹出正版立绘）
  function applyCornerPeek(peekEl, imgEl, bubbleEl, t, rms, lipState, cues, spriteDir) {
    if (!peekEl) return;
    const list = Array.isArray(cues) ? cues : [];
    let active = null;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (t >= c.start && (c.end == null || t < c.end)) {
        active = c;
        break;
      }
    }
    if (!active) {
      peekEl.style.opacity = '0';
      return;
    }
    const enter = dampedStep(t - active.start);
    const exit = active.end != null ? 1 - seg(t, active.end - 0.25, active.end) : 1;
    const show = clamp01(Math.min(enter, exit));
    peekEl.style.opacity = show.toFixed(3);
    const side = active.side || 'right';
    const mirror = active.mirror != null ? active.mirror : (side === 'right' ? -1 : 1);
    if (side === 'right') {
      peekEl.style.right = (active.edgePx == null ? 18 : active.edgePx) + 'px';
      peekEl.style.left = 'auto';
    } else {
      peekEl.style.left = (active.edgePx == null ? 18 : active.edgePx) + 'px';
      peekEl.style.right = 'auto';
    }
    if (imgEl && active.pose) {
      updateAfengLip(imgEl, active.pose, rms, lipState, spriteDir);
      imgEl.style.transform = 'scaleX(' + mirror + ')';
    }
    if (bubbleEl && active.text != null) {
      bubbleEl.textContent = active.text;
      if (active.bg) bubbleEl.style.background = active.bg;
      if (active.color) bubbleEl.style.color = active.color;
    }
    const jitter = active.jitter ? Math.sin(t * 28) * Number(active.jitter) : 0;
    const nod = -(Number(rms) || 0) * 6 + Math.sin(t * 3) * 3;
    peekEl.style.transform = 'translate(' + jitter.toFixed(1) + 'px,' + ((1 - show) * 220 + nod).toFixed(1) + 'px)';
  }

  global.AfengStage = {
    POSE_RIG: POSE_RIG,
    clamp01: clamp01,
    lerp: lerp,
    window01: window01,
    ease: ease,
    LAG: LAG,
    seg: seg,
    bump: bump,
    dampedStep: dampedStep,
    shake: shake,
    sway: sway,
    press: press,
    drop: drop,
    respond: respond,
    evalWorldCamera: evalWorldCamera,
    applyWorldCamera: applyWorldCamera,
    applyCornerPeek: applyCornerPeek,
    actionEnvelope: actionEnvelope,
    mountProgressBar: mountProgressBar,
    updateAfengLip: updateAfengLip,
    updateFrameSeq: updateFrameSeq,
    typewriter: typewriter,
    evalCursor: evalCursor,
    applyCursor: applyCursor,
    evalCamera: evalCamera,
    applyCamera: applyCamera,
    applyActorMotion: applyActorMotion,
    applyStageShake: applyStageShake,
    mountAccessory: mountAccessory,
    renderDebateSplit: renderDebateSplit,
  };
})(window);

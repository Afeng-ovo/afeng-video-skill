/* SPDX-License-Identifier: MIT
 * Motion Studio Deterministic Primitives (UMD: Browser window.MotionStudio + Node require)
 * Strictly pure mathematical functions of t. No timers, no wall-clock, no non-deterministic RNG.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MotionStudio = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function clamp01(x) {
    if (!Number.isFinite(x)) return 0;
    return x < 0 ? 0 : x > 1 ? 1 : x;
  }

  function clamp(x, min, max) {
    if (!Number.isFinite(x)) return min;
    return x < min ? min : x > max ? max : x;
  }

  function lerp(a, b, u) {
    return a + (b - a) * u;
  }

  function window01(t, start, end) {
    if (end <= start) return t >= end ? 1 : 0;
    return clamp01((t - start) / (end - start));
  }

  function cubicBezier(x1, y1, x2, y2) {
    var cx = 3 * x1;
    var bx = 3 * (x2 - x1) - cx;
    var ax = 1 - cx - bx;
    var cy = 3 * y1;
    var by = 3 * (y2 - y1) - cy;
    var ay = 1 - cy - by;
    function sampleX(u) { return ((ax * u + bx) * u + cx) * u; }
    function sampleY(u) { return ((ay * u + by) * u + cy) * u; }
    function sampleDX(u) { return (3 * ax * u + 2 * bx) * u + cx; }
    return function (x) {
      var p = clamp01(x);
      if (p === 0 || p === 1) return p;
      var u = p;
      for (var i = 0; i < 8; i++) {
        var dx = sampleDX(u);
        if (Math.abs(dx) < 1e-6) break;
        u -= (sampleX(u) - p) / dx;
      }
      if (u < 0 || u > 1) {
        var lo = 0, hi = 1;
        for (var j = 0; j < 24; j++) {
          var mid = (lo + hi) * 0.5;
          if (sampleX(mid) < p) lo = mid; else hi = mid;
        }
        u = (lo + hi) * 0.5;
      }
      return sampleY(u);
    };
  }

  // M1 / M5 compliant curves: settle has strictly 0 overshoot (<= 1.0)
  var ease = {
    settle: cubicBezier(0.16, 1, 0.3, 1),
    snappy: cubicBezier(0.22, 0.72, 0.22, 1),
    camera: cubicBezier(0.3, 0, 0.25, 1),
    process: function (p) {
      var x = clamp01(p);
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    },
    leave: cubicBezier(0.5, 0, 0.75, 0.4)
  };

  // M5 character / KPI spring (unit mass: omega0 = sqrt(stiffness), zeta = damping / (2 * omega0))
  function spring(dt, opts) {
    if (dt <= 0) return 0;
    var o = opts || {};
    var damping = o.damping !== undefined ? o.damping : 12;
    var stiffness = o.stiffness !== undefined ? o.stiffness : 180;
    var w0 = Math.sqrt(Math.max(1e-6, stiffness));
    var zeta = damping / (2 * w0);
    if (zeta < 0.999) {
      var wd = w0 * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w0 * dt) * (Math.cos(wd * dt) + (zeta * w0 / wd) * Math.sin(wd * dt));
    }
    return 1 - Math.exp(-w0 * dt) * (1 + w0 * dt);
  }

  // Deterministic integer hash returning [0, 1)
  function hash01(seed) {
    var x = (Math.floor(seed) | 0) + 0x6d2b79f5;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }

  // M2 compound entrance + M5 layered settle
  function compoundEnter(t, start, dur, opts) {
    var o = opts || {};
    var dy = o.dy !== undefined ? o.dy : 28;
    var dx = o.dx !== undefined ? o.dx : 0;
    var scaleFrom = o.scaleFrom !== undefined ? o.scaleFrom : 0.94;
    var overshoot = Boolean(o.overshoot);
    var u = window01(t, start, start + dur);
    if (u <= 0) {
      return { opacity: 0, x: dx, y: dy, scale: scaleFrom, progress: 0 };
    }
    if (!overshoot) {
      var e = ease.settle(u);
      return {
        opacity: clamp01(ease.settle(clamp01(u * 1.35))),
        x: lerp(dx, 0, e),
        y: lerp(dy, 0, e),
        scale: lerp(scaleFrom, 1, e),
        progress: e
      };
    }
    var sp = spring(t - start, { damping: o.damping || 12, stiffness: o.stiffness || 180 });
    return {
      opacity: clamp01(ease.settle(clamp01(u * 1.4))),
      x: lerp(dx, 0, sp),
      y: lerp(dy, 0, sp),
      scale: lerp(scaleFrom, 1, sp),
      progress: sp
    };
  }

  // M4 fast exit: always 0.5x entrance duration
  function fastExit(t, start, enterDur, opts) {
    var o = opts || {};
    var exitDur = Math.max(0.05, enterDur * 0.5);
    var dy = o.dy !== undefined ? o.dy : -20;
    var dx = o.dx !== undefined ? o.dx : 0;
    var scaleTo = o.scaleTo !== undefined ? o.scaleTo : 0.96;
    var u = window01(t, start, start + exitDur);
    var e = ease.leave(u);
    return {
      opacity: 1 - e,
      x: lerp(0, dx, e),
      y: lerp(0, dy, e),
      scale: lerp(1, scaleTo, e),
      progress: e,
      exitDur: exitDur
    };
  }

  // M3 stagger windows: step clamped to [0.10, 0.20] sec
  function staggerWindows(count, start, opts) {
    var o = opts || {};
    var step = clamp(o.step !== undefined ? o.step : 0.14, 0.10, 0.20);
    var dur = o.dur !== undefined ? o.dur : 0.50;
    var out = [];
    for (var i = 0; i < count; i++) {
      var s = start + i * step;
      out.push({ index: i, start: s, end: s + dur });
    }
    return out;
  }

  // A01: Mechanical Split-Flap Board
  function splitFlap(t, start, dur, opts) {
    var o = opts || {};
    var fromText = o.fromText !== undefined ? String(o.fromText) : 'OLD';
    var toText = o.toText !== undefined ? String(o.toText) : 'NEW';
    var steps = Math.max(1, Math.floor(o.steps || 4));
    var pool = o.intermediateTexts || null;
    var u = window01(t, start, start + dur);
    if (u <= 0) {
      return {
        phase: 0,
        topAngle: 0,
        bottomAngle: 0,
        text: fromText,
        nextText: fromText,
        isFlipping: false,
        settled: false
      };
    }
    if (u >= 1) {
      return {
        phase: 1,
        topAngle: 0,
        bottomAngle: 0,
        text: toText,
        nextText: toText,
        isFlipping: false,
        settled: true
      };
    }
    var scaled = u * steps;
    var idx = Math.min(steps - 1, Math.floor(scaled));
    var localU = ease.snappy(scaled - idx);
    function labelAt(i) {
      if (i <= 0) return fromText;
      if (i >= steps) return toText;
      if (pool && pool[i - 1]) return String(pool[i - 1]);
      var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';
      var out = '';
      for (var c = 0; c < toText.length; c++) {
        var ch = toText[c];
        if (ch === ' ') { out += ' '; continue; }
        var h = Math.floor(hash01((i + 1) * 97 + c * 31) * chars.length);
        out += chars[h];
      }
      return out;
    }
    var cur = labelAt(idx);
    var nxt = labelAt(idx + 1);
    var topAngle = localU < 0.5 ? lerp(0, -90, localU * 2) : -90;
    var bottomAngle = localU >= 0.5 ? lerp(90, 0, (localU - 0.5) * 2) : 90;
    return {
      phase: u,
      topAngle: topAngle,
      bottomAngle: bottomAngle,
      text: cur,
      nextText: nxt,
      isFlipping: true,
      settled: false
    };
  }

  // A02: Notebook Typewriter, Highlighter, Word Card Scatter/Gather
  function typewriterReveal(t, start, dur, text) {
    var s = String(text || '');
    var u = window01(t, start, start + dur);
    var eased = ease.snappy(u);
    var visibleCount = Math.floor(eased * s.length + 1e-6);
    var blinkPhase = Math.floor(t * 2.5) % 2 === 0;
    return {
      visibleText: s.slice(0, visibleCount),
      visibleCount: visibleCount,
      totalCount: s.length,
      progress: u,
      cursorVisible: u > 0 && u < 1 ? true : (u >= 1 && blinkPhase)
    };
  }

  function highlighterSweep(t, start, dur) {
    var u = window01(t, start, start + dur);
    var e = ease.settle(u);
    return {
      widthPct: e * 100,
      scaleX: e,
      opacity: u > 0 ? 1 : 0,
      progress: e
    };
  }

  function scatterGather(t, items, opts) {
    var o = opts || {};
    var scatterAt = o.scatterAt !== undefined ? o.scatterAt : 0;
    var gatherAt = o.gatherAt !== undefined ? o.gatherAt : 2.0;
    var dur = o.dur !== undefined ? o.dur : 0.5;
    var list = Array.isArray(items) ? items : [];
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i] || {};
      var enterDelay = i * 0.11;
      var uScatter = ease.settle(window01(t, scatterAt + enterDelay, scatterAt + enterDelay + dur));
      var uGather = ease.settle(window01(t, gatherAt + enterDelay * 0.7, gatherAt + enterDelay * 0.7 + dur));
      var sx = item.scatterX !== undefined ? item.scatterX : (hash01(i * 17 + 3) - 0.5) * 600;
      var sy = item.scatterY !== undefined ? item.scatterY : (hash01(i * 29 + 5) - 0.5) * 320;
      var sRot = item.scatterRot !== undefined ? item.scatterRot : (hash01(i * 41 + 9) - 0.5) * 14;
      var gx = item.gatherX !== undefined ? item.gatherX : (i - (list.length - 1) / 2) * 260;
      var gy = item.gatherY !== undefined ? item.gatherY : 0;
      out.push({
        index: i,
        label: item.label || ('ITEM ' + (i + 1)),
        x: lerp(sx, gx, uGather),
        y: lerp(sy + (1 - uScatter) * 40, gy, uGather),
        rotate: lerp(sRot, 0, uGather),
        scale: lerp(0.7, 1, uScatter),
        opacity: clamp01(uScatter * 1.4)
      });
    }
    return out;
  }

  // A03: Elastic Type, Squeeze Collide, Deterministic Trail Ghosts
  function elasticType(t, beatTimes, opts) {
    var o = opts || {};
    var dur = o.dur !== undefined ? o.dur : 0.45;
    var maxStretchX = o.maxStretchX !== undefined ? o.maxStretchX : 1.24;
    var minScaleY = o.minScaleY !== undefined ? o.minScaleY : 0.84;
    var beats = Array.isArray(beatTimes) ? beatTimes : [beatTimes];
    var bestDt = Infinity;
    for (var i = 0; i < beats.length; i++) {
      var dt = t - beats[i];
      if (dt >= 0 && dt < dur && dt < bestDt) bestDt = dt;
    }
    if (!Number.isFinite(bestDt)) {
      return { scaleX: 1, scaleY: 1, letterSpacingEm: 0, energy: 0 };
    }
    var u = bestDt / dur;
    var env = Math.sin(u * Math.PI) * Math.exp(-u * 3.2);
    return {
      scaleX: 1 + (maxStretchX - 1) * env,
      scaleY: 1 - (1 - minScaleY) * env,
      letterSpacingEm: 0.08 * env,
      energy: env
    };
  }

  function squeezeCollide(t, impactAt, dur) {
    var d = dur !== undefined ? dur : 0.55;
    var prepDur = 0.22;
    if (t < impactAt - prepDur) {
      return { bumperOffset: 160, textScaleX: 1, textScaleY: 1, squeeze: 0 };
    }
    if (t < impactAt) {
      var uIn = ease.snappy(window01(t, impactAt - prepDur, impactAt));
      return {
        bumperOffset: lerp(160, 0, uIn),
        textScaleX: lerp(1, 0.94, uIn),
        textScaleY: lerp(1, 1.04, uIn),
        squeeze: uIn * 0.3
      };
    }
    var dt = t - impactAt;
    var uOut = clamp01(dt / d);
    var sp = spring(dt, { damping: 10, stiffness: 220 });
    var squash = Math.sin(Math.min(1, uOut * 2.5) * Math.PI) * Math.exp(-uOut * 5.0);
    return {
      bumperOffset: lerp(0, 72, ease.settle(uOut)),
      textScaleX: 1 - 0.24 * squash + 0.05 * (sp - 1),
      textScaleY: 1 + 0.28 * squash - 0.05 * (sp - 1),
      squeeze: squash
    };
  }

  function trailGhosts(t, start, dur, opts) {
    var o = opts || {};
    var count = o.count !== undefined ? o.count : 5;
    var dtStep = o.dtStep !== undefined ? o.dtStep : 0.035;
    var pathFn = typeof o.pathFn === 'function' ? o.pathFn : function (u) {
      var e = ease.snappy(u);
      return { x: lerp(-360, 0, e), y: Math.sin(u * Math.PI) * -90 };
    };
    var ghosts = [];
    for (var i = 0; i < count; i++) {
      var sampleT = t - i * dtStep;
      var u = window01(sampleT, start, start + dur);
      var pos = pathFn(u);
      var fade = i === 0 ? 1 : clamp01(1 - i / (count + 0.4)) * 0.55;
      var active = t >= start ? (i === 0 || (u > 0 && u < 1)) : false;
      ghosts.push({
        index: i,
        x: pos.x,
        y: pos.y,
        opacity: active ? fade : 0,
        scale: 1 - i * 0.035
      });
    }
    return ghosts;
  }

  // A04: Fold Transition & Beat Pulse
  function foldTransition(t, start, dur, opts) {
    var o = opts || {};
    var dir = o.dir || 'horizontal';
    var u = window01(t, start, start + dur);
    var e = ease.process(u);
    var angle = lerp(0, 180, e);
    var showBack = angle >= 90;
    return {
      axis: dir === 'vertical' ? 'X' : 'Y',
      angleDeg: showBack ? angle - 180 : angle,
      rawAngleDeg: angle,
      showBack: showBack,
      progress: e
    };
  }

  function beatPulse(t, beats, opts) {
    var o = opts || {};
    var decay = o.decay !== undefined ? o.decay : 7;
    var list = Array.isArray(beats) ? beats : [beats];
    var sum = 0;
    for (var i = 0; i < list.length; i++) {
      var dt = t - list[i];
      if (dt >= 0 && dt < 0.8) {
        sum += Math.exp(-dt * decay);
      }
    }
    var env = clamp01(sum);
    return {
      scale: 1 + 0.10 * env,
      rotateDeg: 6 * env,
      pulse: env
    };
  }

  // A05: Cursor Trajectory, Card Deck Fan/Stack, Viewport Scroll
  function cursorPath(t, waypoints) {
    var pts = Array.isArray(waypoints) ? waypoints : [];
    if (!pts.length) return { x: 0, y: 0, clicking: false, rippleScale: 0, rippleOpacity: 0 };
    if (t <= pts[0].t) return { x: pts[0].x, y: pts[0].y, clicking: false, rippleScale: 0, rippleOpacity: 0 };
    var last = pts[pts.length - 1];
    var x = last.x, y = last.y;
    for (var i = 1; i < pts.length; i++) {
      if (t <= pts[i].t) {
        var u = ease.camera(window01(t, pts[i - 1].t, pts[i].t));
        x = lerp(pts[i - 1].x, pts[i].x, u);
        y = lerp(pts[i - 1].y, pts[i].y, u);
        break;
      }
    }
    var clicking = false, rippleScale = 0, rippleOpacity = 0;
    for (var j = 0; j < pts.length; j++) {
      if (!pts[j].click) continue;
      var dt = t - pts[j].t;
      if (dt >= 0 && dt <= 0.40) {
        clicking = dt < 0.12;
        var ru = ease.settle(dt / 0.40);
        rippleScale = lerp(0.3, 1.8, ru);
        rippleOpacity = 1 - ru;
        break;
      }
    }
    return { x: x, y: y, clicking: clicking, rippleScale: rippleScale, rippleOpacity: rippleOpacity };
  }

  function cardDeck(t, count, opts) {
    var o = opts || {};
    var start = o.start !== undefined ? o.start : 0;
    var dur = o.dur !== undefined ? o.dur : 0.55;
    var mode = o.mode || 'fan';
    var stagger = clamp(o.stagger !== undefined ? o.stagger : 0.12, 0.10, 0.20);
    var spread = o.spread !== undefined ? o.spread : (mode === 'fan' ? 420 : 440);
    var cards = [];
    for (var i = 0; i < count; i++) {
      var u = ease.settle(window01(t, start + i * stagger, start + i * stagger + dur));
      var centered = i - (count - 1) / 2;
      var targetX = centered * spread;
      var targetY = mode === 'fan' ? Math.abs(centered) * 18 : 0;
      var targetRot = mode === 'fan' ? centered * 4.5 : 0;
      cards.push({
        index: i,
        x: lerp(0, targetX, u),
        y: lerp(36, targetY, u),
        rotate: lerp(0, targetRot, u),
        scale: lerp(0.90, 1, u),
        opacity: clamp01(u * 1.4)
      });
    }
    return cards;
  }

  function scrollViewport(t, segments) {
    var segs = Array.isArray(segments) ? segments : [];
    if (!segs.length) return { scrollY: 0, zoom: 1 };
    if (t <= segs[0].t) return { scrollY: segs[0].scrollY || 0, zoom: segs[0].zoom || 1 };
    for (var i = 1; i < segs.length; i++) {
      if (t <= segs[i].t) {
        var u = ease.camera(window01(t, segs[i - 1].t, segs[i].t));
        return {
          scrollY: lerp(segs[i - 1].scrollY || 0, segs[i].scrollY || 0, u),
          zoom: lerp(segs[i - 1].zoom || 1, segs[i].zoom || 1, u)
        };
      }
    }
    var tail = segs[segs.length - 1];
    return { scrollY: tail.scrollY || 0, zoom: tail.zoom || 1 };
  }

  // A06: SVG Stroke Draw & Stage Morph
  function strokeDraw(t, start, dur, pathLength) {
    var len = pathLength !== undefined ? pathLength : 1000;
    var u = ease.process(window01(t, start, start + dur));
    return {
      dasharray: len,
      dashoffset: len * (1 - u),
      progress: u
    };
  }


  function stageMorph(t, stageTimes, opts) {
    var o = opts || {};
    var fadeDur = o.fadeDur !== undefined ? o.fadeDur : 0.25;
    var times = Array.isArray(stageTimes) ? stageTimes : [0, 0.8, 1.6, 2.4];
    var activeIndex = 0;
    for (var i = 0; i < times.length; i++) {
      if (t >= times[i]) activeIndex = i;
    }
    var weights = [];
    for (var j = 0; j < times.length; j++) {
      if (j < activeIndex - 1 || j > activeIndex) {
        weights.push(0);
      } else if (j === activeIndex) {
        var uIn = j === 0 && t < times[0] ? 0 : window01(t, times[j], times[j] + fadeDur);
        weights.push(j === 0 && t >= times[0] ? 1 : ease.settle(uIn));
      } else {
        var uOut = window01(t, times[activeIndex], times[activeIndex] + fadeDur);
        weights.push(1 - ease.leave(uOut));
      }
    }
    return { activeIndex: activeIndex, weights: weights };
  }

  // A07: Riso Multi-Pass Ink Offset (No overshoot settle per M5)
  function risoOffset(t, start, dur, opts) {
    var o = opts || {};
    var maxShift = o.maxShift !== undefined ? o.maxShift : 16;
    var restShift = o.restShift !== undefined ? o.restShift : 3;
    var u = window01(t, start, start + dur);
    var e = ease.settle(u);
    var shift = lerp(maxShift, restShift, e);
    return {
      c: { x: -shift, y: -shift * 0.6 },
      m: { x: shift * 0.85, y: -shift * 0.35 },
      y: { x: shift * 0.3, y: shift },
      opacity: clamp01(e * 1.4),
      progress: e
    };
  }

  // A08: Torn Collage Stack & Discrete 12fps Film Grain Seed
  function collageStack(t, count, opts) {
    var o = opts || {};
    var start = o.start !== undefined ? o.start : 0;
    var step = clamp(o.step !== undefined ? o.step : 0.14, 0.10, 0.20);
    var dur = o.dur !== undefined ? o.dur : 0.45;
    var seed = o.seed !== undefined ? o.seed : 7;
    var items = [];
    for (var i = 0; i < count; i++) {
      var u = ease.settle(window01(t, start + i * step, start + i * step + dur));
      var restRot = (hash01(seed * 101 + i * 23) - 0.5) * 9;
      items.push({
        index: i,
        y: lerp(90, 0, u),
        scale: lerp(1.12, 1, u),
        rotate: lerp(restRot * 2.2, restRot, u),
        opacity: clamp01(u * 1.5),
        zIndex: i + 1
      });
    }
    return items;
  }

  function filmGrainSeed(t, fps) {
    var rate = fps !== undefined ? fps : 12;
    var frameIdx = Math.floor(Math.max(0, t) * rate);
    return {
      frameIndex: frameIdx,
      offsetX: Math.round((hash01(frameIdx * 13 + 1) - 0.5) * 40),
      offsetY: Math.round((hash01(frameIdx * 29 + 7) - 0.5) * 40),
      flickerOpacity: lerp(0.06, 0.14, hash01(frameIdx * 47 + 11))
    };
  }

  // A09: KPI Roll, Pipeline Flow, Bar Reveal
  function kpiRoll(t, start, dur, opts) {
    var o = opts || {};
    var from = o.from !== undefined ? o.from : 0;
    var to = o.to !== undefined ? o.to : 100;
    var decimals = o.decimals !== undefined ? o.decimals : 0;
    var springScale = o.springScale !== undefined ? o.springScale : true;
    var u = window01(t, start, start + dur);
    var e = ease.settle(u);
    var val = lerp(from, to, e);
    var pow = Math.pow(10, decimals);
    var formatted = decimals > 0 ? (Math.round(val * pow) / pow).toFixed(decimals) : String(Math.round(val));
    var scale = springScale && t >= start ? lerp(0.84, 1, spring(t - start, { damping: 11, stiffness: 200 })) : (u > 0 ? lerp(0.92, 1, e) : 0.92);
    return {
      value: val,
      formatted: formatted,
      scale: u <= 0 ? 0.84 : scale,
      opacity: clamp01(e * 1.5)
    };
  }

  function pipelineFlow(t, nodeCount, opts) {
    var o = opts || {};
    var start = o.start !== undefined ? o.start : 0;
    var stepDur = o.stepDur !== undefined ? o.stepDur : 0.45;
    var nodes = [];
    for (var i = 0; i < nodeCount; i++) {
      var s = start + i * stepDur;
      var u = ease.settle(window01(t, s, s + stepDur * 0.8));
      nodes.push({
        index: i,
        active: t >= s,
        progress: u,
        connectorPct: i < nodeCount - 1 ? ease.snappy(window01(t, s + stepDur * 0.35, s + stepDur)) * 100 : 0
      });
    }
    return nodes;
  }

  function barReveal(t, values, opts) {
    var o = opts || {};
    var start = o.start !== undefined ? o.start : 0;
    var step = clamp(o.step !== undefined ? o.step : 0.12, 0.10, 0.20);
    var dur = o.dur !== undefined ? o.dur : 0.50;
    var list = Array.isArray(values) ? values : [];
    var maxVal = 1;
    for (var i = 0; i < list.length; i++) {
      if (list[i] > maxVal) maxVal = list[i];
    }
    return list.map(function (v, idx) {
      var u = ease.settle(window01(t, start + idx * step, start + idx * step + dur));
      return {
        index: idx,
        value: v * u,
        pct: (v / maxVal) * 100 * u,
        progress: u
      };
    });
  }

  // A10: Pixel Mosaic Wipe & RPG Meter
  function mosaicWipe(t, start, dur, opts) {
    var o = opts || {};
    var cols = o.cols !== undefined ? o.cols : 16;
    var rows = o.rows !== undefined ? o.rows : 9;
    var u = window01(t, start, start + dur);
    var total = cols * rows;
    var revealed = Math.floor(ease.process(u) * total + 1e-6);
    var cells = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        var idx = r * cols + c;
        var diagScore = (c / cols + r / rows) * 0.5 + hash01(idx * 19 + 5) * 0.25;
        cells.push({
          col: c,
          row: r,
          revealed: u >= 1 ? true : (u > 0 && diagScore <= ease.process(u) * 1.25),
          orderIndex: idx,
          revealedCount: revealed
        });
      }
    }
    return { cols: cols, rows: rows, progress: u, cells: cells };
  }

  function rpgMeter(t, start, dur, opts) {
    var o = opts || {};
    var targetPct = o.targetPct !== undefined ? o.targetPct : 100;
    var segments = o.segments !== undefined ? o.segments : 10;
    var u = ease.snappy(window01(t, start, start + dur));
    var pct = targetPct * u;
    var filledSegments = Math.round((pct / 100) * segments);
    return {
      pct: pct,
      filledSegments: filledSegments,
      totalSegments: segments,
      progress: u
    };
  }


  // A11: ASCII Scramble & Sci-Fi HUD Sweep
  function asciiScramble(t, start, dur, targetText, opts) {
    var o = opts || {};
    var seed = o.seed !== undefined ? o.seed : 42;
    var fps = o.fps !== undefined ? o.fps : 18;
    var target = String(targetText || '');
    var glyphs = o.glyphs || '#@%&$*+=-:<>[]01';
    var u = ease.snappy(window01(t, start, start + dur));
    if (u <= 0) return { text: '', lockedCount: 0, progress: 0 };
    if (u >= 1) return { text: target, lockedCount: target.length, progress: 1 };
    var lockedCount = Math.floor(u * target.length);
    var tick = Math.floor(t * fps);
    var out = '';
    for (var i = 0; i < target.length; i++) {
      var ch = target[i];
      if (ch === ' ' || i < lockedCount) {
        out += ch;
      } else {
        var gIdx = Math.floor(hash01(seed * 131 + tick * 37 + i * 17) * glyphs.length);
        out += glyphs[gIdx];
      }
    }
    return { text: out, lockedCount: lockedCount, progress: u };
  }

  function hudSweep(t, opts) {
    var o = opts || {};
    var cycleSec = o.cycleSec !== undefined ? o.cycleSec : 3.0;
    var lockAt = o.lockAt !== undefined ? o.lockAt : 0.8;
    var phase = ((t % cycleSec) + cycleSec) % cycleSec / cycleSec;
    var locked = t >= lockAt;
    var lockU = locked ? ease.settle(window01(t, lockAt, lockAt + 0.35)) : 0;
    return {
      scanlinePct: phase * 100,
      radarAngleDeg: (t * 120) % 360,
      locked: locked,
      reticleScale: locked ? lerp(1.35, 1.0, lockU) : 1.35,
      reticleOpacity: locked ? 1 : 0.55
    };
  }

  // A12: 3D Flip Showcase, Track Gallery, Sphere Points
  function flipShowcase(t, itemCount, opts) {
    var o = opts || {};
    var start = o.start !== undefined ? o.start : 0;
    var holdDur = o.holdDur !== undefined ? o.holdDur : 1.4;
    var flipDur = o.flipDur !== undefined ? o.flipDur : 0.45;
    var slotDur = holdDur + flipDur;
    var items = [];
    var activeIndex = 0;
    for (var i = 0; i < itemCount; i++) {
      var slotStart = start + i * slotDur;
      var uFlip = ease.process(window01(t, slotStart + holdDur * 0.4, slotStart + holdDur * 0.4 + flipDur));
      var isActive = t >= slotStart && t < slotStart + slotDur;
      if (isActive) activeIndex = i;
      var enterU = ease.settle(window01(t, slotStart, slotStart + 0.35));
      items.push({
        index: i,
        isActive: isActive,
        scale: isActive ? lerp(0.92, 1.08, enterU) : (t >= slotStart + slotDur ? 1.0 : 0.88),
        rotateYDeg: lerp(0, 180, uFlip),
        showingBack: uFlip >= 0.5
      });
    }
    return { activeIndex: activeIndex, items: items };
  }

  function galleryTrack(t, keyframes) {
    var kf = Array.isArray(keyframes) ? keyframes : [];
    if (!kf.length) return { x: 0, zoom: 1 };
    if (t <= kf[0].t) return { x: kf[0].x || 0, zoom: kf[0].zoom || 1 };
    for (var i = 1; i < kf.length; i++) {
      if (t <= kf[i].t) {
        var u = ease.camera(window01(t, kf[i - 1].t, kf[i].t));
        return {
          x: lerp(kf[i - 1].x || 0, kf[i].x || 0, u),
          zoom: lerp(kf[i - 1].zoom || 1, kf[i].zoom || 1, u)
        };
      }
    }
    var last = kf[kf.length - 1];
    return { x: last.x || 0, zoom: last.zoom || 1 };
  }

  function spherePoints(count, t, opts) {
    var o = opts || {};
    var radius = o.radius !== undefined ? o.radius : 260;
    var rotSpeed = o.rotSpeed !== undefined ? o.rotSpeed : 0.6;
    var goldenAngle = Math.PI * (3 - Math.sqrt(5));
    var rotY = t * rotSpeed;
    var cosR = Math.cos(rotY);
    var sinR = Math.sin(rotY);
    var pts = [];
    for (var i = 0; i < count; i++) {
      var y = 1 - (i / Math.max(1, count - 1)) * 2;
      var r = Math.sqrt(Math.max(0, 1 - y * y));
      var theta = goldenAngle * i;
      var x0 = Math.cos(theta) * r;
      var z0 = Math.sin(theta) * r;
      var x = x0 * cosR - z0 * sinR;
      var z = x0 * sinR + z0 * cosR;
      var scale = 0.55 + 0.45 * ((z + 1) * 0.5);
      pts.push({
        index: i,
        x: x * radius,
        y: y * radius,
        z: z * radius,
        scale: scale,
        opacity: clamp01(0.28 + 0.72 * ((z + 1) * 0.5)),
        zIndex: Math.round((z + 1) * 100)
      });
    }
    return pts;
  }

  // Paper Desk Editorial helpers (A06/A08/A09 extensions)
  function handDrawCircle(t, start, dur, pathLength) {
    var len = pathLength !== undefined ? pathLength : 600;
    var u = ease.snappy(window01(t, start, start + dur));
    return {
      dasharray: len,
      dashoffset: len * (1 - u),
      progress: u,
      opacity: u > 0 ? 1 : 0
    };
  }

  function stepperProgress(t, stepCount, opts) {
    var o = opts || {};
    var start = o.start !== undefined ? o.start : 0;
    var stepDur = o.stepDur !== undefined ? o.stepDur : 0.45;
    var count = Math.max(1, Math.floor(stepCount || 4));
    var steps = [];
    for (var i = 0; i < count; i++) {
      var st = start + i * stepDur;
      var nextSt = start + (i + 1) * stepDur;
      var done = i < count - 1 && t >= nextSt;
      var active = t >= st && !done;
      var linePct = i < count - 1 ? ease.settle(window01(t, st + stepDur * 0.35, nextSt)) * 100 : 0;
      steps.push({ index: i, done: done, active: active, linePct: linePct });
    }
    return steps;
  }

  function stickySlap(t, start, dur, opts) {
    var o = opts || {};
    var restAngle = o.restAngle !== undefined ? o.restAngle : -2.2;
    var u = window01(t, start, start + dur);
    if (u <= 0) {
      return { opacity: 0, y: -32, scale: 1.18, rotate: restAngle - 6, progress: 0 };
    }
    var e = ease.settle(u);
    return {
      opacity: clamp01(e * 1.5),
      y: lerp(-32, 0, e),
      scale: lerp(1.18, 1, e),
      rotate: lerp(restAngle - 6, restAngle, e),
      progress: e
    };
  }

  function voiceWaveBars(t, rms, count, opts) {
    var o = opts || {};
    var n = Math.max(4, Math.floor(count !== undefined ? count : 12));
    var minPct = o.minPct !== undefined ? o.minPct : 22;
    var maxPct = o.maxPct !== undefined ? o.maxPct : 100;
    var time = Math.max(0, Number(t) || 0);
    var speechEnv = rms !== undefined && rms !== null
      ? clamp01(Number(rms) || 0)
      : clamp01(0.62 + 0.20 * Math.sin(time * 7.5) + 0.14 * Math.cos(time * 13.4 + 0.8));
    var bars = [];
    for (var i = 0; i < n; i++) {
      var centerWeight = 1 - Math.abs((i / (n - 1)) * 2 - 1) * 0.42;
      var harmonic = 0.5 + 0.5 * Math.sin(time * 11.5 + i * 1.18 + hash01(i * 17 + 3) * 5.1);
      var level = clamp01((0.18 + 0.82 * speechEnv) * centerWeight * (0.36 + 0.64 * harmonic));
      bars.push({
        index: i,
        heightPct: Math.round(lerp(minPct, maxPct, level)),
        opacity: lerp(0.72, 1, level)
      });
    }
    return bars;
  }

  function stickerPop(t, start, dur, opts) {
    var o = opts || {};
    var restAngle = o.restAngle !== undefined ? o.restAngle : -4;
    var phase = o.phase !== undefined ? o.phase : 0;
    var u = window01(t, start, start + dur);
    if (u <= 0) {
      return { opacity: 0, scale: 0.72, y: 18, rotate: restAngle - 10, progress: 0 };
    }
    var sp = spring(Math.max(0, t - start), { damping: 11, stiffness: 210 });
    var wobble = u >= 1 ? Math.sin((t - start) * 2.2 + phase) * 1.2 : 0;
    return {
      opacity: clamp01(u * 2.4),
      scale: lerp(0.72, 1, sp),
      y: lerp(18, 0, Math.min(1, sp)),
      rotate: lerp(restAngle - 10, restAngle, Math.min(1, sp)) + wobble,
      progress: u
    };
  }

  // Shotcraft stateless motion physics & Doc-Park-Deal recipe
  function velocityAt(posAt, t, dt) {
    var h = dt !== undefined ? dt : 0.016;
    var time = Number(t) || 0;
    var before = posAt(time - h);
    var after = posAt(time + h);
    var vx = ((after.x || 0) - (before.x || 0)) / (2 * h);
    var vy = ((after.y || 0) - (before.y || 0)) / (2 * h);
    return {
      vx: vx,
      vy: vy,
      speed: Math.sqrt(vx * vx + vy * vy),
      direction: Math.atan2(vy, vx)
    };
  }

  function lagged(stateAt, t, delaySec) {
    return stateAt((Number(t) || 0) - (delaySec !== undefined ? delaySec : 0.06));
  }

  function dampedSettle(t, freq, damping) {
    var time = Number(t) || 0;
    if (time <= 0) return 0;
    var f = freq !== undefined ? freq : 2.4;
    var d = damping !== undefined ? damping : 5.5;
    return Math.exp(-d * time) * Math.sin(2 * Math.PI * f * time);
  }

  function handheld(t, amp) {
    var time = Number(t) || 0;
    var a = amp !== undefined ? amp : 6;
    return {
      x: a * (Math.sin(time * 1.9) + 0.6 * Math.sin(time * 5.1 + 1.7)),
      y: a * (Math.sin(time * 2.8 + 0.9) + 0.5 * Math.sin(time * 6.8 + 3.1)),
      rotate: (a * 0.08) * Math.sin(time * 1.4 + 0.4)
    };
  }

  function docParkAndDeal(t, count, opts) {
    var o = opts || {};
    var dur = o.dur !== undefined ? o.dur : 5.8;
    var n = Math.max(1, Math.floor(count !== undefined ? count : 3));
    var parkStart = o.parkStart !== undefined ? o.parkStart : 0.06;
    var parkEnd = o.parkEnd !== undefined ? o.parkEnd : 0.24;
    var scrollPx = o.scrollPx !== undefined ? o.scrollPx : 120;
    var time = Math.max(0, Number(t) || 0);
    var pNorm = dur > 0 ? clamp01(time / dur) : 0;

    var parkU = ease.settle(window01(pNorm, parkStart, parkEnd));
    var outBack = cubicBezier(0.34, 1.48, 0.64, 1);

    var starts = Array.isArray(o.dealStarts) ? o.dealStarts : null;
    if (!starts) {
      starts = [];
      var baseStart = 0.26;
      var step = n <= 3 ? 0.22 : (0.64 / Math.max(1, n - 1));
      for (var k = 0; k < n; k++) {
        starts.push(baseStart + k * step);
      }
    }

    var pills = [];
    for (var i = 0; i < n; i++) {
      var s = starts[i] !== undefined ? starts[i] : (0.26 + i * 0.22);
      var opU = ease.snappy(window01(pNorm, s, s + 0.035));
      var mvRaw = window01(pNorm, s, s + 0.062);
      var mvU = outBack(mvRaw);
      pills.push({
        index: i,
        opacity: opU,
        y: mvRaw <= 0 ? 14 : lerp(14, 0, mvU),
        scale: mvRaw <= 0 ? 0.94 : lerp(0.94, 1, mvU),
        settled: pNorm >= s + 0.062,
        highlightPct: ease.settle(window01(pNorm, s + 0.06, s + 0.13)) * 100
      });
    }

    return {
      doc: {
        xPct: lerp(0, -55, parkU),
        scale: lerp(1, 0.92, parkU),
        scrollY: -pNorm * scrollPx
      },
      pills: pills
    };
  }

  // Lemo-Opuscar deterministic PRNG, Fritsch-Carlson monotone splines & envelopes
  function mulberry(seed) {
    var a = seed | 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var r = Math.imul(a ^ (a >>> 15), 1 | a);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function monotone(keys) {
    var list = Array.isArray(keys) ? keys : [[0, 0]];
    var n = list.length;
    var xs = [];
    var ys = [];
    var i;
    for (i = 0; i < n; i++) {
      xs.push(list[i][0]);
      ys.push(list[i][1]);
    }
    if (n <= 1) return function () { return ys[0] !== undefined ? ys[0] : 0; };
    var d = [];
    var m = [];
    for (i = 0; i < n; i++) m.push(0);
    for (i = 0; i < n - 1; i++) {
      var dx = xs[i + 1] - xs[i];
      d.push(dx === 0 ? 0 : (ys[i + 1] - ys[i]) / dx);
    }
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (i = 1; i < n - 1; i++) {
      m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    }
    for (i = 0; i < n - 1; i++) {
      if (d[i] === 0) {
        m[i] = 0;
        m[i + 1] = 0;
        continue;
      }
      var a = m[i] / d[i];
      var b = m[i + 1] / d[i];
      var s = a * a + b * b;
      if (s > 9) {
        var k = 3 / Math.sqrt(s);
        m[i] = k * a * d[i];
        m[i + 1] = k * b * d[i];
      }
    }
    return function (t) {
      if (t <= xs[0]) return ys[0];
      if (t >= xs[n - 1]) return ys[n - 1];
      var idx = 0;
      while (idx < n - 2 && t > xs[idx + 1]) idx++;
      var h = xs[idx + 1] - xs[idx];
      if (h === 0) return ys[idx];
      var u = (t - xs[idx]) / h;
      var u2 = u * u;
      var u3 = u2 * u;
      return (2 * u3 - 3 * u2 + 1) * ys[idx] +
        (u3 - 2 * u2 + u) * h * m[idx] +
        (-2 * u3 + 3 * u2) * ys[idx + 1] +
        (u3 - u2) * h * m[idx + 1];
    };
  }

  function track(keys) {
    var list = Array.isArray(keys) && keys.length ? keys : [[0, [0]]];
    var dim = Array.isArray(list[0][1]) ? list[0][1].length : 0;
    var fs = [];
    for (var j = 0; j < dim; j++) {
      var col = [];
      for (var i = 0; i < list.length; i++) {
        col.push([list[i][0], list[i][1][j]]);
      }
      fs.push(monotone(col));
    }
    return function (t) {
      var out = [];
      for (var k = 0; k < fs.length; k++) out.push(fs[k](t));
      return out;
    };
  }

  function envelope(t, a, b, fi, fo) {
    var fadeIn = fi !== undefined ? fi : 0.3;
    var fadeOut = fo !== undefined ? fo : 0.3;
    var uIn = window01(t, a, a + fadeIn);
    var uOut = 1 - window01(t, b - fadeOut, b);
    return Math.min(uIn, uOut);
  }

  return {
    clamp01: clamp01,
    clamp: clamp,
    lerp: lerp,
    window01: window01,
    cubicBezier: cubicBezier,
    ease: ease,
    spring: spring,
    hash01: hash01,
    compoundEnter: compoundEnter,
    fastExit: fastExit,
    staggerWindows: staggerWindows,
    splitFlap: splitFlap,
    typewriterReveal: typewriterReveal,
    highlighterSweep: highlighterSweep,
    scatterGather: scatterGather,
    elasticType: elasticType,
    squeezeCollide: squeezeCollide,
    trailGhosts: trailGhosts,
    foldTransition: foldTransition,
    beatPulse: beatPulse,
    cursorPath: cursorPath,
    cardDeck: cardDeck,
    scrollViewport: scrollViewport,
    strokeDraw: strokeDraw,
    stageMorph: stageMorph,
    risoOffset: risoOffset,
    collageStack: collageStack,
    filmGrainSeed: filmGrainSeed,
    kpiRoll: kpiRoll,
    pipelineFlow: pipelineFlow,
    barReveal: barReveal,
    mosaicWipe: mosaicWipe,
    rpgMeter: rpgMeter,
    asciiScramble: asciiScramble,
    hudSweep: hudSweep,
    flipShowcase: flipShowcase,
    galleryTrack: galleryTrack,
    spherePoints: spherePoints,
    handDrawCircle: handDrawCircle,
    stepperProgress: stepperProgress,
    stickySlap: stickySlap,
    voiceWaveBars: voiceWaveBars,
    stickerPop: stickerPop,
    velocityAt: velocityAt,
    lagged: lagged,
    dampedSettle: dampedSettle,
    handheld: handheld,
    docParkAndDeal: docParkAndDeal,
    mulberry: mulberry,
    monotone: monotone,
    track: track,
    envelope: envelope
  };
});

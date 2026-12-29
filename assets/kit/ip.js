// 个人 IP 角色 + 3 嘴型口型驱动 + 成片同步字幕插件（100% 确定性帧渲染，兼容 4 套风格与立体桌面）
// 用法（在页面里先引入 <script src="../kit/ip.js"></script>）：
//   init 里：const ip = await 装IP({ 形态:'自动', 位置:'左下', 口型:'../voice/rms.json', 字幕:'../voice/subs.json', 起:0, 姿势:[[0,'p5'],[2.5,'p1']], 高亮:['关键数字'] });
//   frame 里：ip.帧(i / 30);
// 参数：
//   形态：'自动'（2D/卡片风用无框透明立绘；G-浅灰展台/立体桌面自动套圆框徽章）| '立绘' | '圆框'
//   位置：'左下'（默认，避开抖音右侧栏）| '右下'
//   图库：立绘目录，默认 '../ip'
//   口型：tts.mjs 生成的 rms.json 路径或对象（含 frames:[{rms, lipState}]）
//   字幕：subtitle_align.py 生成的 subs.json 路径或数组 [[起, 止, 文, 高亮词?], ...]
//   起：  本段在整条音轨里的起点秒，默认 0
//   姿势：[[段内秒, 'p5'], ...]（可选 p1-p10, p14, p15, p17, p18, p21），也可直接传字符串 'p5'
//   隐藏：[[段内起秒, 段内止秒], ...]（全屏大画面时让阿风丝滑退场，不站桩）
//   强调色：字幕关键词高亮颜色，不写则按当前风格自动匹配
//   尺：  立绘高度（默认 420）或圆框直径（默认 336）
(() => {
  const MOUTHS = ['closed', 'half', 'open'];
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const easeOut = x => 1 - Math.pow(1 - clamp(x), 3);

  function detectStyle() {
    const href = decodeURIComponent(location.href || '');
    if (/G-浅灰展台|浅灰展台/.test(href)) return { mode: '圆框', accent: '#35B4DA', ringBg: 'radial-gradient(circle at 42% 30%, #f5f7fa 0%, #dce4ec 100%)', ringBorder: 'rgba(255,255,255,0.95)' };
    if (/样例-三维|三维|木桌/.test(href)) return { mode: '圆框', accent: '#FF7A3D', ringBg: 'radial-gradient(circle at 42% 30%, #f0ece4 0%, #d4cec3 100%)', ringBorder: 'rgba(255,248,236,0.92)' };
    if (/D-蓝白立体纸|蓝白立体纸/.test(href)) return { mode: '立绘', accent: '#FF6A3D', ringBg: 'radial-gradient(circle at 42% 30%, #f4f8fa 0%, #cfe0ea 100%)', ringBorder: 'rgba(255,255,255,0.95)' };
    if (/H-白底圆角卡片|白底圆角卡片/.test(href)) return { mode: '立绘', accent: '#FFC814', ringBg: 'radial-gradient(circle at 42% 30%, #ffffff 0%, #e4eaf2 100%)', ringBorder: 'rgba(255,255,255,0.95)' };
    return { mode: '立绘', accent: '#FFE400', ringBg: 'radial-gradient(circle at 42% 30%, #f7f9fa 0%, #dce2e7 100%)', ringBorder: 'rgba(255,255,255,0.95)' };
  }

  async function loadJson(v) {
    if (!v) return null;
    if (typeof v !== 'string') return v;
    const res = await fetch(v);
    if (!res.ok) throw new Error('ip.js 没读到 JSON：' + v);
    return res.json();
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function highlightText(text, words, color) {
    const clean = String(text || '');
    const list = [...new Set((words || []).filter(w => w && w.length >= 2))].sort((a, b) => b.length - a.length);
    if (!list.length) return escapeHtml(clean);
    const re = new RegExp('(' + list.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'g');
    return clean.split(re).map((part, i) => i % 2 === 1
      ? `<span style="color:${color}">${escapeHtml(part)}</span>`
      : escapeHtml(part)).join('');
  }

  window.装IP = async function 装IP(opt = {}) {
    const det = detectStyle();
    const 形态 = (!opt.形态 || opt.形态 === '自动') ? det.mode : opt.形态;
    const 位置 = opt.位置 || '左下';
    const 图库 = (opt.图库 || '../ip').replace(/\/+$/, '');
    const 起 = Number(opt.起 || 0);
    const 强调色 = opt.强调色 || det.accent;
    const 全局高亮 = Array.isArray(opt.高亮) ? opt.高亮 : [];
    const 隐藏 = Array.isArray(opt.隐藏) ? opt.隐藏 : [];
    const 姿势表 = typeof opt.姿势 === 'string'
      ? [[0, opt.姿势]]
      : (Array.isArray(opt.姿势) && opt.姿势.length ? opt.姿势 : [[0, 'p5']]);

    const [rmsData, subsData] = await Promise.all([
      loadJson(opt.口型),
      loadJson(opt.字幕),
    ]);
    const fps = Number(rmsData?.fps || 30);
    const rmsFrames = Array.isArray(rmsData?.frames) ? rmsData.frames : [];
    const subs = Array.isArray(subsData) ? subsData : [];

    // 预加载所有会用到的姿势 × 3 嘴型
    const usedPoses = [...new Set(姿势表.map(r => r[1]))];
    const spriteMap = new Map();
    await Promise.all(usedPoses.flatMap(pose => MOUTHS.map(async m => {
      const url = `${图库}/${pose}_${m}.png`;
      const img = new Image();
      img.src = url;
      await img.decode().catch(() => { throw new Error('ip.js 没读到立绘：' + url); });
      spriteMap.set(`${pose}_${m}`, url);
    })));

    // 清理旧实例（若重入）
    document.getElementById('__ip_layer')?.remove();

    const W = innerWidth || 1920;
    const H = innerHeight || 1440;
    const rightSide = 位置 === '右下';

    const layer = document.createElement('div');
    layer.id = '__ip_layer';
    layer.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:2147483000;pointer-events:none;overflow:hidden';

    // 1. IP 容器
    const avatar = document.createElement('div');
    avatar.id = '__ip_avatar';
    const isCircle = 形态 === '圆框';
    avatar.dataset.shape = isCircle ? 'circle' : 'rect';

    const imgEl = document.createElement('img');
    imgEl.alt = '';
    imgEl.style.cssText = 'position:absolute;display:block;pointer-events:none;user-select:none';

    if (isCircle) {
      const D = Number(opt.尺 || Math.round(H * 0.236)); // 1440 下约 340px
      const mx = Number(opt.边距x ?? Math.round(W * 0.028)); // 约 54px
      const my = Number(opt.边距y ?? Math.round(H * 0.032)); // 约 46px
      avatar.style.cssText = [
        'position:absolute',
        rightSide ? `right:${mx}px` : `left:${mx}px`,
        `bottom:${my}px`,
        `width:${D}px`,
        `height:${D}px`,
        'border-radius:50%',
        'overflow:hidden',
        'box-sizing:border-box',
        `border:6px solid ${opt.框色 || det.ringBorder}`,
        `background:${opt.圆底 || det.ringBg}`,
        'box-shadow:0 14px 36px rgba(10,16,26,0.34),0 3px 10px rgba(10,16,26,0.22),inset 0 2px 10px rgba(255,255,255,0.55)',
        'transform-origin:50% 100%',
      ].join(';');
      // 圆框内放大聚焦人物上半身与五官
      imgEl.style.width = '118%';
      imgEl.style.height = '118%';
      imgEl.style.left = '-9%';
      imgEl.style.top = '-2%';
      imgEl.style.objectFit = 'contain';
    } else {
      const S = Number(opt.尺 || Math.round(H * 0.295)); // 1440 下约 425px
      const mx = Number(opt.边距x ?? Math.round(W * 0.008)); // 约 15px
      const my = Number(opt.边距y ?? 0);
      avatar.style.cssText = [
        'position:absolute',
        rightSide ? `right:${mx}px` : `left:${mx}px`,
        `bottom:${my}px`,
        `width:${S}px`,
        `height:${S}px`,
        'overflow:hidden',
        'transform-origin:50% 100%',
      ].join(';');
      imgEl.style.width = '100%';
      imgEl.style.height = '100%';
      imgEl.style.left = '0';
      imgEl.style.bottom = '0';
      imgEl.style.objectFit = 'contain';
      imgEl.style.filter = rightSide
        ? 'drop-shadow(-6px 8px 14px rgba(12,18,26,0.26))'
        : 'drop-shadow(6px 8px 14px rgba(12,18,26,0.26))';
    }
    avatar.appendChild(imgEl);
    layer.appendChild(avatar);

    // 2. 成片字幕容器（左下 IP + 右侧抖音安全留白 → 字幕居中落在 [468, W-176] 区间）
    const subWrap = document.createElement('div');
    subWrap.id = '__ip_sub';
    const subLeft = rightSide ? 110 : Math.round(W * 0.244);   // 468px @ 1920
    const subRight = rightSide ? Math.round(W * 0.244) : Math.round(W * 0.092); // 176px @ 1920（抖音右侧安全区）
    const subBottom = Number(opt.字幕底 ?? Math.round(H * 0.022)); // 32px @ 1440
    subWrap.style.cssText = [
      'position:absolute',
      `left:${subLeft}px`,
      `right:${subRight}px`,
      `bottom:${subBottom}px`,
      'display:flex',
      'justify-content:center',
      'align-items:flex-end',
      'pointer-events:none',
    ].join(';');

    const subPill = document.createElement('div');
    subPill.id = '__ip_sub_pill';
    const fontSize = Number(opt.字幕号 || Math.round(H * 0.0365)); // 52px @ 1440
    subPill.style.cssText = [
      `font:800 ${fontSize}px/1.24 N,"Noto Sans SC","Microsoft YaHei",sans-serif`,
      'letter-spacing:0.015em',
      'color:#ffffff',
      'background:rgba(16,18,22,0.84)',
      'border:1px solid rgba(255,255,255,0.14)',
      'border-radius:14px',
      'padding:10px 26px 12px',
      'box-shadow:0 8px 24px rgba(0,0,0,0.28)',
      'text-align:center',
      'white-space:pre-wrap',
      'max-width:100%',
      'display:none',
    ].join(';');
    subWrap.appendChild(subPill);
    layer.appendChild(subWrap);
    document.body.appendChild(layer);

    let lastSrc = '';
    let lastSubKey = '';

    function getVisibility(t) {
      let vis = 1;
      const fade = 0.24;
      for (const [a, b] of 隐藏) {
        if (t >= a && t <= b) {
          const into = clamp((t - a) / fade);
          const outof = clamp((b - t) / fade);
          vis = Math.min(vis, 1 - Math.min(easeOut(into), easeOut(outof)));
        }
      }
      return vis;
    }

    function 帧(t) {
      const T = 起 + t;
      // 1. 姿势选择与切换微弹
      let poseRow = 姿势表[0];
      for (const row of 姿势表) {
        if (row[0] <= t + 1e-4) poseRow = row;
      }
      const pose = poseRow[1];
      const sincePose = Math.max(0, t - poseRow[0]);
      const posePop = sincePose < 0.14 && poseRow[0] > 0
        ? Math.sin((sincePose / 0.14) * Math.PI) * 0.035
        : 0;

      // 2. 口型与音量包络
      let lipState = 0;
      let rms = 0;
      if (rmsFrames.length) {
        const idx = clamp(Math.round(T * fps), 0, rmsFrames.length - 1);
        const f = rmsFrames[idx];
        lipState = clamp(Number(f?.lipState ?? (f?.talking ? 1 : 0)), 0, 2);
        rms = clamp(Number(f?.rms || 0), 0, 1);
      }

      const src = spriteMap.get(`${pose}_${MOUTHS[lipState]}`) || spriteMap.get(`${pose}_closed`);
      if (src && src !== lastSrc) {
        imgEl.src = src;
        lastSrc = src;
      }

      // p21 防底边多余手部穿帮：底边裁掉 14%
      if (!isCircle) {
        imgEl.style.bottom = pose === 'p21' ? '-14%' : '0';
      } else {
        imgEl.style.top = pose === 'p21' ? '6%' : '-2%';
      }

      // 3. 呼吸 + 说话微点头 + 进退场
      const vis = getVisibility(t);
      const breatheY = Math.sin(T * 2.15) * 3.5;
      const nodDeg = (rightSide ? -1 : 1) * rms * 1.6;
      const speakScale = 1 + rms * 0.014 + posePop;
      const hideShiftY = (1 - vis) * 260;

      avatar.style.opacity = vis < 0.02 ? '0' : String(vis.toFixed(3));
      avatar.style.transform = `translate3d(0,${(breatheY + hideShiftY).toFixed(2)}px,0) rotate(${nodDeg.toFixed(2)}deg) scale(${speakScale.toFixed(4)})`;
      imgEl.style.transform = rightSide ? 'scaleX(-1)' : '';

      // 4. 字幕同步更新
      if (subs.length) {
        const hit = subs.find(r => r[0] <= T + 1e-3 && T < r[1] - 1e-3);
        const key = hit ? `${hit[0]}_${hit[2]}` : '';
        if (key !== lastSubKey) {
          lastSubKey = key;
          if (hit && hit[2]) {
            const hl = Array.isArray(hit[3]) ? [...全局高亮, ...hit[3]] : 全局高亮;
            subPill.innerHTML = highlightText(hit[2], hl, 强调色);
            subPill.style.display = 'inline-block';
          } else {
            subPill.style.display = 'none';
            subPill.textContent = '';
          }
        }
      }
    }

    // 同步初始化第 0 帧，避免首帧空白
    帧(0);

    return { 帧, 形态, 位置, 层: layer, 头像: avatar, 字幕: subPill };
  };
})();

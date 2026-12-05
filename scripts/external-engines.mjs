#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// afeng-video 外部双引擎管理工具（external-engines.mjs）：
// 1. setup / update：把完整 video-shotcraft (124 卡) 与 lemo-opuscar (99 纯代码风格) 浅克隆至大空间盘（默认 D:\AI\external-skills）
// 2. build-index：提取轻量全量路由索引至 assets/external-engines-index.json
// 3. status / search：本地状态探测与跨引擎全量关键词检索（输出可直接 read_file 的绝对路径）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SKILL_ROOT = path.resolve(__dirname, '..');
export const DEFAULT_INDEX_PATH = path.join(SKILL_ROOT, 'assets', 'external-engines-index.json');
export const DEFAULT_LOCAL_CONFIG_PATH = path.join(SKILL_ROOT, '.external-engines.local.json');

export const UPSTREAM_ENGINES = {
  shotcraft: {
    id: 'shotcraft',
    name: 'video-shotcraft',
    repo: 'https://github.com/Vincentwei1021/video-shotcraft.git',
    defaultFolder: 'video-shotcraft',
    license: 'Apache-2.0',
    role: '124 张高阶电影感镜头配方卡 / Remotion 特效 / 剪映草稿导出',
  },
  opuscar: {
    id: 'opuscar',
    name: 'lemo-opuscar',
    repo: 'https://github.com/lemomo-ai/lemo-opuscar.git',
    defaultFolder: 'lemo-opuscar',
    license: 'Mixed (see repo REUSE.toml)',
    role: '99 套纯代码影片风格库（HTML5 Canvas/SVG/WebGL + STYLE.md）',
  },
};

export function resolveDefaultBaseDir() {
  if (process.env.AFENG_EXTERNAL_SKILLS_DIR && process.env.AFENG_EXTERNAL_SKILLS_DIR.trim()) {
    return path.resolve(process.env.AFENG_EXTERNAL_SKILLS_DIR.trim());
  }
  if (process.platform === 'win32' && fs.existsSync('D:\\')) {
    return path.join('D:\\', 'AI', 'external-skills');
  }
  return path.join(os.homedir(), '.afeng-external-skills');
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function runGit(args, cwd = null) {
  const env = { ...process.env };
  if (process.platform === 'win32' && fs.existsSync('D:\\')) {
    const tmpDir = path.join('D:\\', 'AI', 'tmp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    env.TEMP = tmpDir;
    env.TMP = tmpDir;
  }
  const res = spawnSync('git', args, {
    cwd: cwd || undefined,
    encoding: 'utf8',
    windowsHide: true,
    env,
    timeout: 600000,
  });
  return {
    ok: !res.error && res.status === 0,
    status: res.status,
    stdout: String(res.stdout || '').trim(),
    stderr: String(res.stderr || res.error?.message || '').trim(),
  };
}

function resolveEngineDirs({ baseDir = null, configPath = DEFAULT_LOCAL_CONFIG_PATH } = {}) {
  const cfg = readJsonSafe(configPath, null);
  const effectiveBase = baseDir
    ? path.resolve(baseDir)
    : (cfg?.baseDir ? path.resolve(cfg.baseDir) : resolveDefaultBaseDir());

  const shotcraftDir = (!baseDir && cfg?.shotcraftDir)
    ? path.resolve(cfg.shotcraftDir)
    : path.join(effectiveBase, UPSTREAM_ENGINES.shotcraft.defaultFolder);

  const opuscarDir = (!baseDir && cfg?.opuscarDir)
    ? path.resolve(cfg.opuscarDir)
    : path.join(effectiveBase, UPSTREAM_ENGINES.opuscar.defaultFolder);

  return { baseDir: effectiveBase, shotcraftDir, opuscarDir };
}

export function buildExternalIndex({
  shotcraftDir = null,
  opuscarDir = null,
  outPath = DEFAULT_INDEX_PATH,
  configPath = DEFAULT_LOCAL_CONFIG_PATH,
} = {}) {
  const resolved = resolveEngineDirs({ configPath });
  const scDir = shotcraftDir ? path.resolve(shotcraftDir) : resolved.shotcraftDir;
  const opDir = opuscarDir ? path.resolve(opuscarDir) : resolved.opuscarDir;

  const libPath = path.join(scDir, 'gallery', 'api', 'library.json');
  if (!fs.existsSync(libPath)) {
    throw new Error(`未找到 video-shotcraft 索引文件：${libPath}`);
  }
  const scLib = JSON.parse(fs.readFileSync(libPath, 'utf8'));
  const catMap = scLib.categories || {};
  const shotcraftCards = (scLib.cards || []).map(card => {
    const catInfo = catMap[card.category] || {};
    return {
      id: card.name,
      engine: 'shotcraft',
      category: card.category || '',
      categoryZh: catInfo.zh || card.category || '',
      summary: card.summary || '',
      use: card.use || '',
      duration: card.duration || '',
      energy: card.energy || '',
      relPath: card.source || `gallery/source/${card.name}.md`,
      demoHint: 'demos/',
    };
  });

  const stylesRoot = path.join(opDir, 'styles');
  if (!fs.existsSync(stylesRoot)) {
    throw new Error(`未找到 lemo-opuscar 风格目录：${stylesRoot}`);
  }
  const styleDirs = fs.readdirSync(stylesRoot, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== '_template')
    .map(d => d.name)
    .sort((a, b) => a.localeCompare(b, 'en'));

  const opuscarStyles = [];
  for (const slug of styleDirs) {
    const styleMd = path.join(stylesRoot, slug, 'STYLE.md');
    if (!fs.existsSync(styleMd)) continue;
    const meta = readJsonSafe(path.join(stylesRoot, slug, 'style.json'), {}) || {};
    opuscarStyles.push({
      id: meta.slug || slug,
      engine: 'opuscar',
      nameEn: meta.en || slug,
      nameZh: meta.cn || slug,
      category: meta.category_en || '',
      categoryZh: meta.category_cn || '',
      summary: meta.line_cn || meta.line || '',
      uses: Array.isArray(meta.uses) ? meta.uses : [],
      relPath: `styles/${slug}/STYLE.md`,
      demoRelPath: `styles/${slug}/demo`,
    });
  }

  const indexObj = {
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    counts: {
      shotcraft: shotcraftCards.length,
      opuscar: opuscarStyles.length,
      total: shotcraftCards.length + opuscarStyles.length,
    },
    upstreams: UPSTREAM_ENGINES,
    shotcraftCards,
    opuscarStyles,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(indexObj, null, 2) + '\n', 'utf8');
  return indexObj;
}

export function getStatus({
  configPath = DEFAULT_LOCAL_CONFIG_PATH,
  indexPath = DEFAULT_INDEX_PATH,
} = {}) {
  const { baseDir, shotcraftDir, opuscarDir } = resolveEngineDirs({ configPath });
  const inspectRepo = (dir) => {
    const gitDir = path.join(dir, '.git');
    const exists = fs.existsSync(dir) && fs.existsSync(gitDir);
    let sha = null;
    if (exists) {
      const r = runGit(['rev-parse', '--short', 'HEAD'], dir);
      if (r.ok) sha = r.stdout;
    }
    return { dir, installed: exists, headSha: sha };
  };
  const idx = readJsonSafe(indexPath, null);
  return {
    ok: true,
    baseDir,
    configPath,
    configPresent: fs.existsSync(configPath),
    engines: {
      shotcraft: inspectRepo(shotcraftDir),
      opuscar: inspectRepo(opuscarDir),
    },
    indexPath,
    indexCounts: idx ? idx.counts : { shotcraft: 0, opuscar: 0, total: 0 },
  };
}

export function setupEngines({
  baseDir = null,
  skipClone = false,
  rebuildIndex = false,
  configPath = DEFAULT_LOCAL_CONFIG_PATH,
  indexPath = DEFAULT_INDEX_PATH,
} = {}) {
  const dirs = resolveEngineDirs({ baseDir, configPath: baseDir ? '__ignore__' : configPath });
  fs.mkdirSync(dirs.baseDir, { recursive: true });

  const syncRepo = (engineDef, targetDir) => {
    const hasGit = fs.existsSync(path.join(targetDir, '.git'));
    if (skipClone) {
      return { action: hasGit ? 'verified' : 'missing', ok: hasGit, dir: targetDir };
    }
    if (hasGit) {
      const pullRes = runGit(['pull', '--ff-only'], targetDir);
      return { action: 'pull', ok: pullRes.ok, dir: targetDir, detail: pullRes.stdout || pullRes.stderr };
    }
    const cloneRes = runGit(['clone', '--depth', '1', '--single-branch', engineDef.repo, targetDir]);
    return { action: 'clone', ok: cloneRes.ok, dir: targetDir, detail: cloneRes.stderr || cloneRes.stdout };
  };

  const scSync = syncRepo(UPSTREAM_ENGINES.shotcraft, dirs.shotcraftDir);
  const opSync = syncRepo(UPSTREAM_ENGINES.opuscar, dirs.opuscarDir);
  if (!scSync.ok) throw new Error(`挂载 video-shotcraft 失败：${scSync.detail}`);
  if (!opSync.ok) throw new Error(`挂载 lemo-opuscar 失败：${opSync.detail}`);

  const localCfg = {
    baseDir: dirs.baseDir,
    shotcraftDir: dirs.shotcraftDir,
    opuscarDir: dirs.opuscarDir,
    updatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  };
  fs.writeFileSync(configPath, JSON.stringify(localCfg, null, 2) + '\n', 'utf8');

  let builtCounts = null;
  if (rebuildIndex) {
    const idx = buildExternalIndex({
      shotcraftDir: dirs.shotcraftDir,
      opuscarDir: dirs.opuscarDir,
      outPath: indexPath,
      configPath,
    });
    builtCounts = idx.counts;
  }

  return {
    ok: true,
    sync: { shotcraft: scSync, opuscar: opSync },
    builtCounts,
    status: getStatus({ configPath, indexPath }),
  };
}

export function searchExternalCatalog({
  query = '',
  engine = 'all',
  category = '',
  limit = 10,
  indexPath = DEFAULT_INDEX_PATH,
  configPath = DEFAULT_LOCAL_CONFIG_PATH,
} = {}) {
  const idx = readJsonSafe(indexPath, null);
  if (!idx) {
    throw new Error(`未找到外部引擎路由索引：${indexPath}（请先运行 build-index）`);
  }
  const { shotcraftDir, opuscarDir } = resolveEngineDirs({ configPath });
  const dirMap = { shotcraft: shotcraftDir, opuscar: opuscarDir };

  let pool = [];
  if (engine === 'all' || engine === 'shotcraft') {
    pool = pool.concat(idx.shotcraftCards || []);
  }
  if (engine === 'all' || engine === 'opuscar') {
    pool = pool.concat(idx.opuscarStyles || []);
  }

  const catNorm = String(category || '').trim().toLowerCase();
  if (catNorm) {
    pool = pool.filter(item =>
      `${item.category || ''} ${item.categoryZh || ''}`.toLowerCase().includes(catNorm)
    );
  }

  const qRaw = String(query || '').trim().toLowerCase();
  const terms = qRaw ? qRaw.split(/[\s,，、+]+/).filter(Boolean) : [];
  const cap = Math.max(1, Number(limit) || 10);

  const scored = [];
  for (const item of pool) {
    const idLow = String(item.id || '').toLowerCase();
    const namesLow = `${item.nameZh || ''} ${item.nameEn || ''}`.toLowerCase();
    const catLow = `${item.category || ''} ${item.categoryZh || ''}`.toLowerCase();
    const sumLow = String(item.summary || '').toLowerCase();
    const useLow = `${item.use || ''} ${Array.isArray(item.uses) ? item.uses.join(' ') : ''}`.toLowerCase();

    let score = 0;
    if (terms.length === 0) {
      score = 1;
    } else {
      if (idLow === qRaw || namesLow.trim() === qRaw) score += 120;
      else if (idLow.includes(qRaw)) score += 60;

      for (const t of terms) {
        if (idLow.includes(t)) score += 40;
        if (namesLow.includes(t)) score += 32;
        if (catLow.includes(t)) score += 20;
        if (sumLow.includes(t)) score += 16;
        if (useLow.includes(t)) score += 12;
      }
    }

    if (score > 0) {
      const rootDir = dirMap[item.engine];
      const absPath = rootDir ? path.resolve(rootDir, item.relPath) : null;
      scored.push({
        ...item,
        score,
        localAbsolutePath: absPath,
        existsLocally: Boolean(absPath && fs.existsSync(absPath)),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id, 'en'));
  const results = scored.slice(0, cap);
  return {
    ok: true,
    query: String(query || ''),
    engine,
    totalMatched: scored.length,
    returned: results.length,
    results,
  };
}

function parseCli(argv) {
  const [cmd = 'status', ...rest] = argv;
  const opts = { cmd };
  for (let i = 0; i < rest.length; i++) {
    const tok = rest[i];
    if (tok === '--help' || tok === '-h') return { cmd: 'help' };
    if (tok === '--skip-clone') { opts.skipClone = true; continue; }
    if (tok === '--rebuild-index') { opts.rebuildIndex = true; continue; }
    const val = rest[i + 1];
    if (!tok.startsWith('--') || val === undefined) {
      throw new Error(`无效或缺失参数值的选项：${tok}`);
    }
    i++;
    switch (tok) {
      case '--dir': opts.dir = val; break;
      case '--query': opts.query = val; break;
      case '--engine': opts.engine = val; break;
      case '--category': opts.category = val; break;
      case '--limit': opts.limit = Number(val); break;
      default: throw new Error(`不支持的选项：${tok}`);
    }
  }
  return opts;
}

function main() {
  const opts = parseCli(process.argv.slice(2));
  if (opts.cmd === 'help') {
    console.log([
      '用法:',
      '  node scripts/external-engines.mjs setup [--dir D:\\AI\\external-skills] [--rebuild-index]',
      '  node scripts/external-engines.mjs build-index [--dir D:\\AI\\external-skills]',
      '  node scripts/external-engines.mjs status',
      '  node scripts/external-engines.mjs search --query "<关键词>" [--engine all|shotcraft|opuscar] [--category <分类>] [--limit 10]',
    ].join('\n'));
    return;
  }
  let res;
  if (opts.cmd === 'setup' || opts.cmd === 'update') {
    res = setupEngines({ baseDir: opts.dir || null, skipClone: Boolean(opts.skipClone), rebuildIndex: Boolean(opts.rebuildIndex) });
  } else if (opts.cmd === 'build-index') {
    const dirs = resolveEngineDirs({ baseDir: opts.dir || null });
    res = { ok: true, counts: buildExternalIndex({ shotcraftDir: dirs.shotcraftDir, opuscarDir: dirs.opuscarDir }).counts };
  } else if (opts.cmd === 'status') {
    res = getStatus();
  } else if (opts.cmd === 'search') {
    res = searchExternalCatalog({
      query: opts.query || '',
      engine: opts.engine || 'all',
      category: opts.category || '',
      limit: opts.limit || 10,
    });
  } else {
    throw new Error(`未知子命令：${opts.cmd}`);
  }
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  try {
    main();
  } catch (err) {
    process.stderr.write(JSON.stringify({ ok: false, message: err.message }) + '\n');
    process.exitCode = 1;
  }
}

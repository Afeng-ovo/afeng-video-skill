# 开工单：动手前写、交活时一起交。规矩见 SKILL.md「怎么读、怎么开工」。
#   python3 开工单.py 出 <你的文件夹>        放一张空表（已经有就不动）
#   python3 开工单.py 查 <你的文件夹>        缺什么报什么，齐了返回 0。assets/kit 的 render.mjs 出超过 6 秒的片子前会自己跑它
import os, re, sys
from pathlib import Path
if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
技能 = Path(__file__).resolve().parent.parent
空表 = '''# 开工单

<!-- 冒号后面填，尖括号里的提示填完删掉。确实用不着（比如旧片原样重出），整份只写一行「不用：理由」。 -->

## 整条
- 主张：<读完整条口播再写，一句话>
- 原话：<抄一句最能代表它的口播>
- 主角和凭什么：<谁；凭什么这么说：价格、数字、福利这些具体的理由>
- 点了名的对手：<哪几家、每家说了什么、在第几秒；没有就写"口播里没点名">
- 能用的真东西：
  - <文件名，第几秒到第几秒，里面是什么，用在哪一段；不用的写为什么。录屏、截图、作品、实测一样一行；给你的只是起点，自己另外找来的也写，找了没找到的写一句>
- 学哪个样例：<打开看过的成片或样例的路径>；学它 <哪一点，在它的第几秒>
- 照了哪条：<全片挑三条，只写真改了你主意的；不到三段的，几段写几条>
  - 「<抄一句原话，来自这几段对应的那份参考>」本来想 <没读它之前打算怎么做>，改成 <哪一段、怎么做>
- 没照哪条：<哪条、为什么；没有就写没有>

## 段 <名字> <起>–<止> 秒
- 观众要明白什么：<删掉这段，他就不知道的那件事>
- 拿什么给他看：<真东西 / 数字放大 / 演；为什么前一样不够>
- 第一眼看哪：<哪一样当主角、占画面多高；别的怎么让开：压暗、虚掉、不放>
- 谁先动：<别的东西因为它怎么变；并列的几样写"并列，不硬编因果">
- 接着用什么：<上一段留下哪样东西，这一段怎么接>
- 停下来那一张说了什么：<关掉声音只看它，看得出谁把谁怎么了、多了多少；最好还有口播没说的：一个证据、一个后果、一个玩笑>
'''
整条要 = ['主张', '原话', '主角和凭什么', '点了名的对手', '能用的真东西', '学哪个样例', '没照哪条']
每段要 = ['观众要明白什么', '拿什么给他看', '第一眼看哪', '谁先动', '接着用什么', '停下来那一张说了什么']
短 = {'观众要明白什么': 8, '拿什么给他看': 8, '第一眼看哪': 8, '停下来那一张说了什么': 8, '主张': 6, '主角和凭什么': 8}  # 少于这么多字等于没答
必读 = {'SKILL.md', 'playbook.md', 'kit'}
净 = lambda s: re.sub(r'[\s*`"“”「」『』\'‘’]', '', s)


def 原文():
    fs = [技能 / 'SKILL.md', *技能.glob('references/*.md'), *技能.glob('assets/*/README.md'), *技能.glob('assets/kit/三维台子.md'), *技能.glob('assets/looks/*/说明.md')]
    return {f: 净(f.read_text(encoding='utf8')) for f in fs if f.is_file()}


def 拆(t):
    块 = []
    for l in re.sub(r'<!--.*?-->', '', t, flags=re.S).splitlines():
        if l.startswith('## '):
            块.append((l[3:].strip(), {})); 键 = None
        elif 块 and (m := re.match(r'- ([^：:]+)[：:](.*)', l)):
            键 = m[1].strip(); 块[-1][1][键] = m[2].strip()
        elif 块 and 键 and l.strip():
            块[-1][1][键] += '\n' + l.strip()
    return 块


def 查(p):
    p = Path(p); p = p / '开工单.md' if p.is_dir() else p
    if not p.is_file():
        return [f'没有 {p}。先跑：python3 "{Path(__file__).resolve()}" 出 "{p.parent}"'], ''
    t = p.read_text(encoding='utf8')
    只剩 = [l.strip() for l in re.sub(r'<!--.*?-->', '', t, flags=re.S).splitlines() if l.strip() and not l.startswith('# ')]
    if len(只剩) == 1 and (m := re.match(r'不用[：:]\s*(.{6,})', 只剩[0])):
        return [], f'开工单写了不用：{m[1]}'
    缺, 块, 库, 全部 = [], 拆(t), 原文(), []
    空 = lambda v: len(净(re.sub(r'<[^>]*>', '', v or ''))) < 2 or re.search(r'<[^>\n]*[\u4e00-\u9fff][^>\n]*>', v)
    头 = next((d for n, d in 块 if n.startswith('整条')), {}); 段 = [(n, d) for n, d in 块 if n.startswith('段')]
    缺 += [f'整条「{k}」没填' for k in 整条要 if 空(头.get(k))]
    缺 += [f'整条「{k}」只写了几个字，等于没答' for k in 整条要 if k in 短 and not 空(头.get(k)) and len(净(头[k])) < 短[k]]
    真 = [l for l in 头.get('能用的真东西', '').splitlines() if len(净(l)) > 5]
    if 真 and not any(re.search(r'\.\w{2,4}|第?\s*\d+(\.\d+)?\s*[秒–-]|没有', l) for l in 真): 缺.append('「能用的真东西」要写到文件名和第几秒；真的一样都没有，写"没有"和为什么')
    例 = 头.get('学哪个样例', '')
    if not 空(例) and not any(os.path.exists(os.path.expanduser(x)) or (技能 / x).exists() for x in re.findall(r'(?:[A-Za-z]:)?[~/\\\w.\-。，·\u4e00-\u9fff]+[/\\][~/\\\w.\-。·\u4e00-\u9fff]*', 例)):
        缺.append('「学哪个样例」里的路径打不开，写真实路径（技能里的可以从 assets/ 写起）')
    if not 段:
        缺.append('一段都没写')
    if any('照了哪条' in d for _, d in 段): 缺 = [x for x in 缺 if x != '整条「没照哪条」没填']
    for n, d in 段:
        if '停下来他在看什么' in d or '关掉声音还看得出什么' in d: d['停下来那一张说了什么'] = d.get('停下来他在看什么', '') + d.get('关掉声音还看得出什么', '')
        要 = [k for k in 每段要 if not (k == '第一眼看哪' and '删掉它他少知道什么' in d)]
        缺 += [f'{n}「{k}」没填' for k in 要 if 空(d.get(k))]
        缺 += [f'{n}「{k}」只写了几个字，等于没答' for k in 要 if k in 短 and not 空(d.get(k)) and len(净(d[k])) < 短[k]]
    行 = [l for d in [头, *(d for _, d in 段)] for l in d.get('照了哪条', '').splitlines() if '「' in l and '<' not in l]; 名们 = [净(re.sub(r'^段\s*', '', n).split(' ')[0]) for n, _ in 段]
    for l in 行:
        q = 净(re.search(r'「(.+?)」', l)[1]) if re.search(r'「(.+?)」', l) else ''; 后 = l.split('」', 1)[-1]
        f = next((f for f, s in 库.items() if len(q) >= 5 and q in s), None)
        if not f: 缺.append(f'这句在参考文件里找不到，照原文抄五个字以上：{l[:40]}')
        elif not re.search(r'\d|全程|全片|整条', 后) and not any(m and m in 净(后) for m in 名们): 缺.append(f'没写用在哪一段：{l[:40]}')
        elif not re.search(r'本来想.{4,}改成.{4,}', 后) and not any('删掉它他少知道什么' in d for _, d in 段): 缺.append(f'照着写「本来想…，改成…」，看不出它改了什么：{l[:40]}')
        else: 全部.append((q, f))
    if 段 and len(行) < min(3, len(段)): 缺.append(f'「照了哪条」要 {min(3, len(段))} 条，现在 {len(行)} 条')
    if len(段) > 1 and len(全部) > 1 and len({q for q, _ in 全部}) == 1: 缺.append('抄的是同一句，挑真改了你主意的不同几条')
    认 = lambda f: f.name if f.name not in ('README.md', '说明.md') else f.parent.name
    if 全部 and all(认(f) in 必读 for _, f in 全部): 缺.append('抄的全来自必读的那几份，按「怎么读」那张表打开这几段对应的参考，至少有一条从那里来')
    名 = {}
    for _, f in 全部: 名[认(f)] = 名.get(认(f), 0) + 1
    return 缺, f'开工单齐了：{len(段)} 段，照了 {len(全部)} 条（' + '、'.join(f'{k} {v}' for k, v in 名.items()) + '）'


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in ('出', '查'): sys.exit(__doc__ or '用法：python3 开工单.py 出|查 <你的文件夹>')
    if sys.argv[1] == '出':
        d = Path(sys.argv[2]); d.mkdir(parents=True, exist_ok=True); f = d / '开工单.md'
        if not f.exists(): f.write_text(空表, encoding='utf8')
        print(f)
    else:
        缺, 说 = 查(sys.argv[2])
        print('\n'.join(['开工单还缺：', *('  ' + x for x in 缺)]) if 缺 else 说); sys.exit(1 if 缺 else 0)

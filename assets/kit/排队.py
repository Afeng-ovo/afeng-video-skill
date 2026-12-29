#!/usr/bin/env python3
"""出片排队，顺带看住内存。几个人同时出片、开 Blender，都从这里过，电脑不会被撑死机。

  python3 排队.py 命令…            普通出片：全机同时最多 4 条，内存不够就先等
  python3 排队.py --独占 命令…     Blender 专用，看一张静帧也算：等别的都出完、内存够宽才开；它开着时别人都等，
                                   等的时候先来先得，谁也插不了队
  python3 排队.py --看             谁在渲、渲了多久、内存剩多少

render.mjs 出视频、录作品.mjs 会自己走这里，不用另外加。
渲到一半内存快满，先停掉自己（几条一起渲时后开始的先停），空出来再从头跑一遍，所以命令要经得起重跑：
Blender 的脚本写成已有的帧跳过。连着三次一开就不够，退出码 75，把打印的「占得多的」告诉用户，请对方关掉几个。

为什么：三维渲染很吃内存，几条同时开，内存满了整台电脑会卡死重启。只在 Mac 上用，别的系统 render.mjs 会跳过它。
"""
import fcntl
import json
import os
import re
import signal
import subprocess
import sys
import time
from pathlib import Path

仓 = Path.home() / '.cache/video-animation-render'
位数, 停手线 = 4, int(os.environ.get('KIT_MEM_STOP', 15))
来, 歇到 = time.time(), 0  # 我几点来排的；独占的几点以前先不挂牌
总 = int(subprocess.run(['/usr/sbin/sysctl', '-n', 'hw.memsize'], capture_output=True, text=True).stdout or 24 << 30)


def 剩():
    """(马上能用的, 没钉死的)，都是占全部内存的百分之几。
    马上能用的：空着的加随时能清掉的，再开一条够不够看它。
    没钉死的：除掉钉住的和压缩过的，电脑会不会卡死看它。Blender 吃的是显卡内存，钉死在那里，压不掉也换不出去，
    死机那次这个数到了 0；普通程序占的能压缩、能换到硬盘，只会变慢。别只用系统的「内存压力」：再占 4G 它可以一点不动。"""
    o = subprocess.run(['/usr/bin/vm_stat'], capture_output=True, text=True).stdout
    页 = {k.strip(): int(n) for k, n in re.findall(r'^"?([A-Za-z\- ]+)"?:\s+(\d+)\.', o, re.M)}
    份 = int(re.search(r'page size of (\d+)', o)[1]) * 100 / 总
    空 = 页['Pages free'] + 页['Pages speculative']
    return round((空 + 页['File-backed pages'] + 页['Pages purgeable']) * 份), round((空 + 页['Pages active'] + 页['Pages inactive']) * 份)


def 大户(几=4):
    和 = {}
    for l in subprocess.run(['ps', '-Ao', 'rss=,comm='], capture_output=True, text=True).stdout.splitlines():
        r, c = l.split(None, 1)
        名 = (c.split('.app/')[0] if '.app/' in c else c).rsplit('/', 1)[-1]
        和[名] = 和.get(名, 0) + int(r)
    return '、'.join(f'{k} {v / 2**20:.1f}G' for k, v in sorted(和.items(), key=lambda x: -x[1])[:几])


def 现状():
    a, b = 剩()
    return f'马上能用 {a}%（{总 * a / 100 / 2**30:.1f}G），没钉死 {b}%。占得多的：{大户()}'


def 在渲():
    """别人占着的位子：[(开始时刻, 进程号, 命令)]"""
    出 = []
    for p in [*仓.glob('位*.lock'), 仓 / 'holder.json']:
        try:
            d = json.loads(p.read_text())
            os.kill(d['pid'], 0)
            if d['pid'] != os.getpid() and all(d['pid'] != x[1] for x in 出):
                出.append((d['start'], d['pid'], d['cmd']))
        except (OSError, ValueError, KeyError):
            pass
    return sorted(出)


def 抢(独):
    """普通的占一个位子；独占的要四个全空，再占住总锁。占不齐就全放开。"""
    拿 = []
    for p in [仓 / f'位{i}.lock' for i in range(位数)] + [仓 / 'queue.lock'] * 独:
        f = open(p, 'a+')
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            f.close()
            if 独:
                break
            continue
        拿.append(f)
        if not 独:
            return 拿
    if 独 and len(拿) == 位数 + 1:
        return 拿
    for f in 拿:
        f.close()
    return []


def 登记(拿, 命令=None):
    """占到位子记一笔谁在渲；命令空着就是擦掉、放开。"""
    记 = json.dumps({'pid': os.getpid(), 'cwd': os.getcwd(), 'cmd': ' '.join(命令)[-160:], 'start': time.time()}, ensure_ascii=False) if 命令 else ''
    for f in 拿:
        if f.name.endswith('queue.lock'):  # 这把锁的牌子挂在 holder.json
            (仓 / 'holder.json').write_text(记) if 记 else (仓 / 'holder.json').unlink(missing_ok=True)
        else:
            f.seek(0), f.truncate(), f.write(记), f.flush()
        if not 记:
            f.close()


def 够(独):
    """能不能再开一条。一条网页出片占 1–3G；Blender 一开 8G，渲着渲着涨到 16G。"""
    门 = [int(x) for x in os.environ['KIT_MEM_START'].split(',')] if 'KIT_MEM_START' in os.environ else (30, 55) if 独 else (20, 30)
    return all(a >= b for a, b in zip(剩(), 门))


def 挂牌(独):
    """在等的都挂个牌，写几点来的、是不是独占。先来先得：不然普通出片一条接一条，独占的永远凑不齐四个空位；
    反过来独占的一段接一段，也会一直插在别人前面。
    独占的在等，没人在渲内存还不够，那是别的软件占着，摘牌三分钟，别让大家陪着干等。"""
    global 歇到
    牌 = 仓 / f'排-{os.getpid()}.json'
    if 独 and not 在渲() and not 够(True):
        歇到 = time.time() + 180
    if time.time() < 歇到:
        牌.unlink(missing_ok=True)
    elif not 牌.exists():
        新 = 牌.with_suffix('.tmp')
        新.write_text(json.dumps({'pid': os.getpid(), 'start': 来, '独': bool(独)}))
        新.rename(牌)


def 得让(独):
    """比我先来、还在等的：独占的我一定让；我自己是独占的，普通的也让。"""
    for p in 仓.glob('排-*.json'):
        try:
            d = json.loads(p.read_text())
            os.kill(d['pid'], 0)
            if d['pid'] != os.getpid() and d['start'] < 来 and (独 or d['独']):
                return True
        except ProcessLookupError:
            p.unlink(missing_ok=True)
        except (OSError, ValueError, KeyError):
            pass
    return False


def 等内存(独=False, 说=lambda m: print(m, flush=True)):
    """内存够了才放行；等满 30 分钟还不够就退出。"""
    t, 报 = time.time(), 0
    while not 够(独):
        挂牌(独)
        if time.time() - 报 > 120:
            报 = time.time()
            说('内存不够，等空出来再开。' + 现状())
        time.sleep(2)
        if time.time() - t > 1800:
            说('等了 30 分钟还不够。把「占得多的」告诉用户，请对方关掉几个再跑')
            sys.exit(75)


def 等开工(独):
    global 来
    来 = time.time()
    t = 报 = 0
    while True:
        等内存(独)
        # 一次只放一条起跑，占住几秒：等它把内存真的吃进去，下一条看到的数才准
        起 = open(仓 / '起跑.lock', 'a+')
        try:
            fcntl.flock(起, fcntl.LOCK_EX | fcntl.LOCK_NB)
            让 = 得让(独)
            拿 = 抢(独) if 够(独) and not 让 else []
            if 拿:
                (仓 / f'排-{os.getpid()}.json').unlink(missing_ok=True)
                if t:
                    print(f'等了 {time.time() - t:.0f} 秒，开始', flush=True)
                return 拿, 起
        except BlockingIOError:
            让 = False
        起.close()
        挂牌(独)
        t = t or time.time()
        if time.time() - 报 > 120:
            报, 人 = time.time(), 在渲()
            print('排队中，前面 ' + ('；'.join(f'{(time.time() - a) / 60:.0f} 分钟 …{c[-70:]}' for a, _, c in 人) or '刚有一条起跑') + '。有先来的，让它先走' * 让, flush=True)
        time.sleep(1.5)


def 后代(根):
    子 = {}
    for l in subprocess.run(['ps', '-Ao', 'pid=,ppid='], capture_output=True, text=True).stdout.splitlines():
        p, q = map(int, l.split())
        子.setdefault(q, []).append(p)
    出, 待 = [], [根]
    while 待:
        x = 待.pop()
        出.append(x)
        待 += 子.get(x, [])
    return 出


def 收(p, 立刻=False):
    """停掉一条命令和它开的所有程序（Chrome 自己另成一组，只杀组会漏）。"""
    全 = 后代(p.pid)
    if not 立刻:
        p.terminate()
        try:
            p.wait(4)
        except subprocess.TimeoutExpired:
            pass
    for x in 全:
        try:
            os.kill(x, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    p.wait()


def 该停(独):
    """没钉死的太少就该停。几条一起渲时后开始的先停，前面的多撑 4 个点。"""
    量 = 剩()[1]
    if 量 >= 停手线:
        return False
    我 = next((json.loads(p.read_text())['start'] for p in 仓.glob('位*.lock') if f'"pid": {os.getpid()},' in p.read_text()), 0)
    return 量 < (停手线 if 独 or all(a <= 我 for a, *_ in 在渲()) else 停手线 - 4)


def 跑(命令, 独, 起):
    """跑完给退出码；因为内存停掉的给 None。"""
    父, t, 低, 稳 = os.getppid(), time.time(), 0, 1 if 剩()[0] >= 40 else 5
    p = subprocess.Popen(命令, start_new_session=True, env={'CYCLES_CONCURRENT_STATES_MAX': '2097152', **os.environ, 'KIT_IN_QUEUE': '1'})  # 中间那项给 Blender：不封顶，它看内存大就自己多占 4G
    for s in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(s, lambda n, _: (收(p), sys.exit(128 + n)))
    while True:
        try:
            r = p.wait(1)
            return r if r >= 0 else 128 - r
        except subprocess.TimeoutExpired:
            pass
        if time.time() - t > 稳:
            起.close()
        if os.environ.get('KIT_FOLLOW_PARENT') and os.getppid() != 父:  # render.mjs 被人停了，别留下没人管的渲染
            收(p)
            sys.exit(143)
        低 = 低 + 1 if 该停(独) else 0
        if 低 > 1:
            收(p, 立刻=True)  # 不等它收尾：这时候每一秒都在吃内存
            return None


def main():
    a = sys.argv[1:]
    仓.mkdir(parents=True, exist_ok=True)
    if a == ['--看']:
        for t, p, c in 在渲():
            print(f'在渲 {(time.time() - t) / 60:.1f} 分钟，pid {p}，…{c[-110:]}')
        print(现状())
        return
    独 = a[:1] == ['--独占']
    a = a[独:]
    if not a:
        sys.exit(__doc__)
    if os.environ.get('KIT_IN_QUEUE'):  # 外面那层已经占了位子，里面不再排，免得自己等自己
        sys.exit(subprocess.call(a))
    短 = 0
    while True:
        拿, 起 = 等开工(独)
        登记(拿, a)
        t = time.time()
        try:
            r = 跑(a, 独, 起)
        finally:
            起.close()
            登记(拿)
        if r is not None:
            sys.exit(r)
        短 = 短 + 1 if time.time() - t < 60 else 0
        print('内存快满了，先停掉这条保住电脑。' + 现状(), flush=True)
        if 短 > 2:
            print('连着三次一开就不够，不试了。请用户关掉几个占得多的再跑', flush=True)
            sys.exit(75)
        time.sleep(3)


if __name__ == '__main__':
    main()

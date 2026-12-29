#!/usr/bin/env python3
"""匿名搜索、看样和截取素材。Python 3.9+，只用标准库。用法看 -h。"""
import argparse
import html
import json
import os
import queue
import re
import shutil
import socket
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from email.utils import parsedate_to_datetime
from itertools import zip_longest
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, unquote, urlencode, urlsplit
from urllib.request import Request, getproxies, urlopen

UA = "GenericBot/1.0"
WM, OV, IA, YT = "维基共享资源", "Openverse", "互联网档案馆", "YouTube"
CACHE = Path(".找真料.json").resolve()  # 编号存在当前文件夹，几个人同时找各记各的
clock = time.monotonic
HELP = """用法
  python3 找真料.py 图 "关键词" [--数 12]
  python3 找真料.py 影 "关键词" [--数 12] [--官方 频道名]
  python3 找真料.py 看 编号 [编号 ...]
  python3 找真料.py 下 编号 出文件 [--段 1:20-1:28] [--宽 1920] [--留声]
编号沿用这个文件夹里最后一次搜索。--官方 仅保留频道名或账号匹配的 YouTube 结果。
图片支持 jpg、png、webp，默认最大宽 3840。视频用 mp4，省略 --段 会取全片。
「跳过」不等于没有：维基报「接口繁忙」隔半分钟再搜；Openverse 报「还需等几万秒」是今天用完了。
换路：官网新闻页用 截网页.mjs，视频用「影」，书封用 Open Library。"""


class Error(Exception):
    pass


def clean(s):
    if isinstance(s, list):
        s = "、".join(map(str, s))
    return " ".join(str(s or "").replace("\x1b", "").split()) or "未知"


def seconds(s):
    try:
        n = 0
        for part in str(s).split(":"):
            n = 60 * n + float(part)
        return n
    except ValueError:
        return 0


def retry(call, end, waitfile=None):
    for attempt in range(3):
        delay = 1 + attempt
        try:
            return call(max(.1, end - clock()))
        except HTTPError as e:
            reason = f"HTTP {e.code}"
            if e.code not in (408, 429, 502, 503, 504):
                raise Error(reason)
            hint = e.headers.get("Retry-After", "")
            if hint.isdigit():
                delay = int(hint)
            elif hint:
                try:
                    delay = max(0, parsedate_to_datetime(hint).timestamp() - time.time())
                except (ValueError, TypeError, OverflowError):
                    pass
            # 长限流跨命令生效，避免连搜时重复打到同一接口。
            if e.code == 429 and hint and delay > 15 and waitfile:
                waitfile.write_text(str(time.time() + delay), encoding="utf-8")
        except (socket.timeout, TimeoutError, URLError, subprocess.TimeoutExpired):
            reason = "网络失败或超时"
        except Error as e:
            reason = str(e)
            if not re.search("429|繁忙|超时", reason):
                raise
        if attempt < 2 and clock() + delay >= end:
            raise Error(f"{reason}（需等 {delay:.0f} 秒，超出时限）")
        if attempt == 2:
            raise Error(f"{reason}（已尝试 3 次）")
        time.sleep(delay)


def api(url, end, **params):
    waitfile = CACHE.with_suffix("." + urlsplit(url).hostname)
    if waitfile.exists():
        wait = seconds(waitfile.read_text(encoding="utf-8")) - time.time()
        if wait > 0:
            raise Error(f"HTTP 429（还需等 {wait:.0f} 秒）")

    def read(left):
        with urlopen(Request(url + "?" + urlencode(params), headers={"User-Agent": UA}),
                     timeout=min(4.5, left)) as r:
            data = json.load(r)
        if data.get("error"):
            code = str(data["error"])
            raise Error("接口繁忙" if "busy" in code or "ratelimit" in code else "接口拒绝查询")
        return data
    return retry(read, end, waitfile)


def program(name):
    path = Path.home() / ".local/bin" / name
    if path.is_file():
        return str(path)
    return shutil.which(name) or name


def execute(cmd, timeout):
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout, text=True, errors="replace")
    except FileNotFoundError:
        raise Error("找不到 " + Path(cmd[0]).name)
    if p.returncode:
        for pattern, msg in [("429", "HTTP 429"), ("timed out|timeout", "网络超时"),
                             ("403|sign in|not a bot|login", "拒绝访问或需要登录"),
                             ("404", "资源不存在"), ("requested format", "没有可用格式")]:
            if re.search(pattern, p.stderr, re.I):
                raise Error(msg)
        raise Error(Path(cmd[0]).name + " 无法读取或处理该素材")
    return p.stdout


def youtube(args, end):
    cmd = [program("yt-dlp"), "--ignore-config", "--no-cookies", "--no-cookies-from-browser",
           "--no-cache-dir", "--no-remote-components", "--user-agent", UA, "--skip-download",
           "--socket-timeout", "4", "--retries", "0", "--extractor-retries", "0"]
    return retry(lambda left: execute(cmd + args, left), end)


def item(src, title, page, author, lic, url="", w=0, h=0, duration=0, **extra):
    return dict(src=src, title=clean(title), page=page, author=clean(author), lic=clean(lic),
                url=url, w=int(w or 0), h=int(h or 0), sec=seconds(duration), **extra)


def commons(q, video, count, end):
    kind = "video" if video else "bitmap"
    data = api("https://commons.wikimedia.org/w/api.php", end, action="query", format="json",
               formatversion=2, generator="search", gsrnamespace=6, gsrlimit=min(40, count * 2),
               gsrsearch=q + " filetype:" + kind, prop="videoinfo", viurlwidth=500,
               viprop="url|size|mime|user|extmetadata" + ("|derivatives" if video else ""), viextmetadatafilter="Artist|LicenseShortName")
    rows = []
    for p in sorted(data.get("query", {}).get("pages", []), key=lambda x: x.get("index", 0)):
        if not p.get("videoinfo"):
            continue
        f = p["videoinfo"][0]
        meta = f.get("extmetadata", {})
        artist = html.unescape(re.sub("<[^>]*>", "", meta.get("Artist", {}).get("value", "")))
        if video and not f.get("width"):
            continue
        if not video and (f["width"] < 1200 or f["mime"] not in ("image/jpeg", "image/png", "image/webp", "image/tiff")):
            continue
        rows.append(item(WM, p["title"][5:], f["descriptionurl"], f.get("user") if video else artist,
                         meta.get("LicenseShortName", {}).get("value"), f["url"], f["width"], f["height"],
                         f.get("duration"), thumb=f.get("thumburl"), artist=clean(artist),
                         variants={str(t["width"]): t["src"] for t in f.get("derivatives", [])
                                   if t.get("width") and "video/webm" in t.get("type", "")}))
    return rows


def openverse(q, video, count, end):
    data = api("https://api.openverse.org/v1/images/", end, q=q, size="large", page_size=20)
    rows = []
    for f in data["results"]:
        if (f.get("width") or 0) < 1200 or f.get("filetype") in ("svg", "gif", "pdf"):
            continue
        code = (f.get("license") or "").upper()
        lic = ("CC " if code.startswith("BY") else "") + code + " " + (f.get("license_version") or "")
        rows.append(item(OV, f["title"], f.get("foreign_landing_url") or f["url"], f.get("creator"),
                         lic, f["url"], f["width"], f.get("height"), thumb=f.get("thumbnail")))
    return rows


def ytsearch(q, channel, count, end):
    query = (q + " " + channel).strip()
    n = max(20, count * 2) if channel else count
    data = youtube(["--flat-playlist", "-J", f"ytsearch{n}:{query}"], end)
    rows = []
    for f in json.loads(data)["entries"]:
        if not f or f.get("live_status") in ("is_live", "is_upcoming"):
            continue
        who = f.get("channel") or f.get("uploader")
        if channel and channel.casefold().lstrip("@") not in [
                clean(k).casefold().lstrip("@") for k in (who, f.get("uploader_id"))]:
            continue
        rows.append(item(YT, f["title"], "https://www.youtube.com/watch?v=" + f["id"], who,
                         f.get("license"), w=f.get("width"), h=f.get("height"), duration=f.get("duration")))
    return rows


# DNS 和个别慢响应可能超出单次套接字超时。到总时限就交还已有结果。
def parallel(jobs, end):
    out = queue.Queue()

    def worker(key, job):
        start = clock()
        try:
            value, err = job(), ""
        except Error as e:
            value, err = [], str(e)
        except Exception:
            value, err = [], "网络异常或返回格式有误"
        out.put((key, value, err, clock() - start))

    for k, job in jobs.items():
        threading.Thread(target=worker, args=(k, job), daemon=True).start()
    results = {}
    while len(results) < len(jobs):
        try:
            k, value, err, elapsed = out.get(timeout=max(0, end - clock()))
            results[k] = value, err, elapsed
        except queue.Empty:
            break
    return results


def archive_file(row, end):
    ident = quote(row["ident"], safe="")
    data = api("https://archive.org/metadata/" + ident, end)
    files = [f for f in data.get("files", []) if not f.get("private")]
    movies = [f for f in files if f["name"].lower().endswith((".mp4", ".mov", ".webm", ".ogv", ".m4v"))]
    if not movies:
        raise Error("没有公开的视频文件")
    f = max(movies, key=lambda x: (int(x.get("width") or 0), int(x.get("size") or 0)))
    base = "https://archive.org/download/" + ident + "/"
    thumbs = sorted(t["name"] for t in files if t.get("format") == "Thumbnail"
                    and Path(f["name"]).stem + "_" in t["name"] and t["name"].endswith(".jpg"))
    shots = [base + quote(thumbs[i * (len(thumbs)-1) // 4]) for i in (1, 2, 3)] if len(thumbs) >= 5 else []
    return dict(row, url=base + quote(f["name"]), w=int(f.get("width") or 0), h=int(f.get("height") or 0),
                sec=seconds(f.get("length")) or row["sec"], shots=shots)


def archive(q, video, count, end):
    words = re.findall(r"\w+", q)
    terms = " AND ".join('"' + w + '"' for w in words)
    query = ('mediatype:movies AND NOT collection:tvarchive AND (title:(' + terms +
             ') OR description:"' + " ".join(words) + '") AND format:("h.264" OR "MPEG4")')
    data = api("https://archive.org/advancedsearch.php", end - .4, q=query, rows=30, output="json",
               fl="identifier,title,creator,licenseurl,runtime,uploader", **{"sort[]": "downloads desc"})
    docs = data["response"]["docs"]
    docs.sort(key=lambda d: -sum(w.lower() in clean(d.get("title")).lower() for w in words))
    rows = []
    for d in docs[:min(count, 6)]:
        ident = d["identifier"]
        uploader = clean(d.get("uploader"))
        author = clean(d.get("creator"))
        who = uploader if "@" not in uploader else "未知"
        if who == "未知" and author != "未知":
            who = "作者 " + author
        rows.append(item(IA, d.get("title"), "https://archive.org/details/" + quote(ident), who,
                         d.get("licenseurl"), ident=ident, duration=d.get("runtime"), artist=author))
    # 文件详情是额外请求。慢时保留条目，到看样或下载时再补。
    jobs = {i: lambda r=r: archive_file(r, end - .3) for i, r in enumerate(rows)}
    for i, (full, err, _) in parallel(jobs, min(end - .2, clock() + 5)).items():
        if not err:
            rows[i] = full
    return rows


def search(a):
    video = a.cmd == "影"
    start = clock()
    end = start + 14.4
    jobs = {WM: commons, **({IA: archive} if video else {OV: openverse})}
    jobs = {k: lambda f=f: f(a.q, video, a.数, end) for k, f in jobs.items() if not a.官方}
    if video:
        jobs[YT] = lambda: ytsearch(a.q, a.官方, a.数, end)
    result = parallel(jobs, end)
    groups, notes = [], []
    for k in jobs:
        group, err, elapsed = result.get(k, ([], "达到总时限", clock()-start))
        groups.append(group)
        status = "跳过，" + err if err else f"{len(group)} 条"
        missing = sum(not r["url"] for r in group) if k == IA else 0
        if missing:
            status += f"，{missing} 条缺文件详情"
        notes.append(f"{k} {status}（{elapsed:.1f} 秒）")
    # 按各站相关性轮流取，避免一个来源占满整页。不同照片可能同名。
    rows, seen = [], set()
    for batch in zip_longest(*groups):
        for r in batch:
            if not r or len(rows) >= a.数:
                continue
            keys = {r["page"], unquote(r["url"].split("?")[0]) if r["url"] else r["page"]}
            if keys & seen:
                continue
            seen.update(keys)
            rows.append(dict(r, video=video))
    with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=CACHE.parent, delete=False) as f:
        json.dump(rows, f)
    os.replace(f.name, CACHE)
    if rows:
        print("编号｜来源｜标题｜" + ("时长｜尺寸｜上传者｜授权" if video else "尺寸｜授权｜作者") + "｜原页面")
    for i, r in enumerate(rows, 1):
        size = f"{r['w']}×{r['h']}" if r["w"] and r["h"] else "未知"
        sec = round(r["sec"])
        dur = f"{sec//60}:{sec%60:02}" if sec else "未知"
        fields = [dur, size, r["author"], r["lic"]] if video else [size, r["lic"], r["author"]]
        print("｜".join([str(i), r["src"], r["title"], *fields, r["page"]]))
    print("；".join(notes) + f"。共列出 {len(rows)} 条，用时 {clock()-start:.1f} 秒。")


def media(row, preview=False, sound=False, width=None):
    if row["src"] == IA and not row["url"]:
        row = archive_file(row, clock() + 22)
    if row["src"] != YT:
        variants = row.get("variants", {})
        if variants and (preview or (width and width < row["w"])):
            best = min((int(k) for k in variants if int(k) >= width), default=0)
            if best and best < row["w"]:
                return row, [variants[str(best)]]
        return row, [row["url"]]
    limit = f"[width<={width}]" if width else ""
    fmt = ("bv*+ba/b" if sound else "bv*/b").replace("bv*", "bv*" + limit)
    urls = youtube(["--no-playlist", "-f", fmt + ("/bv+ba/b" if sound else "/bv/b"),
                    "-g", row["page"]], clock() + 45).splitlines()
    if not urls:
        raise Error("未取得视频地址")
    return row, urls


def remote(urls, dest, opts, start=None):
    cmd = [program("ffmpeg"), "-nostdin", "-loglevel", "error", "-y"]
    # VP9 的索引可能落在非关键帧上，向前多解几秒，避免截段开头花屏。
    preroll = min(8, start or 0) if ".webm" in urls[0] else 0
    if preroll:
        opts = ["-ss", str(preroll)] + opts
    for url in urls:
        scheme = urlsplit(url).scheme
        if scheme not in ("http", "https"):
            raise Error("不是公开网页地址")
        proxy = getproxies().get(scheme)
        if proxy:
            cmd += ["-http_proxy", proxy]
        # 在输入前定位，让支持字节范围请求的站点只发送所需片段。
        if start and start > preroll:
            cmd += ["-ss", str(start - preroll)]
            if ".m3u8" not in url:
                cmd += ["-seekable", "1"]
        cmd += ["-user_agent", UA, "-rw_timeout", "12000000",
                "-protocol_whitelist", "http,https,httpproxy,tls,tcp,crypto", "-i", url]
    retry(lambda left: execute(cmd + opts + [str(dest)], left), clock() + 150)
    if not dest.exists() or not dest.stat().st_size:
        raise Error("取不到画面")


def preview(i, row, folder):
    video = row["video"]
    paths = [folder / f"{i}-{j}.jpg" for j in range(3 if video else 1)]
    vf = ("scale=320:180:force_original_aspect_ratio=decrease,"
          "pad=320:180:(ow-iw)/2:(oh-ih)/2:color=0x17191e,setsar=1")
    opts = ["-frames:v", "1", "-vf", vf, "-q:v", "3"]
    if row["src"] == IA and not row["url"]:
        row = archive_file(row, clock() + 22)
    shots = row.get("shots", []) if video else [row.get("thumb")]
    # 共享资源按秒生成缩略图，避免 ffmpeg 为定位远端 WebM 读取大段原片。
    if video and row["src"] == WM and row.get("thumb") and row["sec"] >= 4:
        shots = [row["thumb"].replace("/500px-", f"/500px-seek%3D{int(row['sec']*j/4)}-")
                 for j in (1, 2, 3)] if "/500px-" in row["thumb"] else []
    if row["src"] == YT:
        ident = row["page"].split("=")[-1]
        shots = [f"https://i.ytimg.com/vi/{ident}/hq{j}.jpg" for j in (1, 2, 3)]
    if shots and all(shots):
        try:
            for url, path in zip(shots, paths):
                remote([url], path, opts)
            return paths
        except Error as e:
            if "429" in str(e) or "超时" in str(e):
                raise
    row, urls = media(row, preview=True, width=640)
    if video and not row["sec"]:
        raise Error("缺少时长，无法定位三帧")
    for j, path in enumerate(paths, 1):
        remote(urls, path, opts, row["sec"] * j / 4 if video else None)
    return paths


def sheet(numbers, rows):
    with tempfile.TemporaryDirectory() as tmp, ThreadPoolExecutor(4) as pool:
        tasks = {i: pool.submit(preview, i, rows[i-1], Path(tmp)) for i in numbers}
        cmd = [program("ffmpeg"), "-nostdin", "-loglevel", "error", "-y"]
        filters, layout, labels = [], [], []
        for i, task in tasks.items():
            try:
                files = task.result()
            except Exception as e:
                print(f"编号 {i} 跳过，{e if isinstance(e, Error) else '无法读取缩略图'}。")
                continue
            for j, path in enumerate(files):
                k = len(layout)
                cmd += ["-i", str(path)]
                label = ""
                if j == 0:
                    label = (f",drawtext=text={i}:fontsize=24:x=10:y=8:fontcolor=white:"
                             "box=1:boxcolor=black@0.8:boxborderw=5")
                filters.append(f"[{k}:v]format=yuv420p{label}[p{k}]")
                labels.append(f"[p{k}]")
                layout.append(f"{k%3*324}_{k//3*184}")
        n = len(layout)
        if not n:
            raise Error("没有可用画面，未更新找到的.jpg")
        if n > 1:
            filters.append("".join(labels) + f"xstack=inputs={n}:layout=" + "|".join(layout) + ":fill=black[out]")
        out = Path("找到的.jpg").absolute()
        execute(cmd + ["-filter_complex", ";".join(filters), "-map", "[out]" if n > 1 else "[p0]",
                       "-frames:v", "1", "-q:v", "2", str(out)], 35)
        print(f"已拼好 {n} 张画面，保存到 {out.name}。")


def segment(s):
    if not s:
        return 0, None
    pat = r"(?:\d+:){0,2}\d+(?:\.\d+)?"
    if not re.fullmatch(pat + "-" + pat, s):
        raise Error("时间段请写成 1:20-1:28 或 80-88")
    start, stop = map(seconds, s.split("-"))
    if stop <= start:
        raise Error("结束时间要晚于开始时间")
    return start, stop


def download(a, row):
    out = Path(a.out).expanduser().absolute()
    if out.exists():
        raise Error("出文件已存在，请换个文件名")
    ext = out.suffix.lower()
    start, stop = segment(a.段)
    span = "不适用"
    if row["video"]:
        if ext != ".mp4":
            raise Error("视频请用 .mp4 文件名")
        if stop and row["sec"] and stop > row["sec"] + .1:
            raise Error("时间段超出视频长度")
        opts = ["-map", "0:v:0", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18",
                "-movflags", "+faststart", "-vf", f"fps=30,scale={a.宽 or 'trunc(iw/2)*2'}:-2"]
        if stop:
            opts += ["-t", str(stop-start)]
            span = f"{start:g}–{stop:g} 秒"
        else:
            span = "全片"
    else:
        if a.段 or a.留声 or ext not in (".jpg", ".jpeg", ".png", ".webp"):
            raise Error("图片请用 jpg、png 或 webp，不能指定时间或声音")
        cap = min(3840, a.宽 or 3840)
        opts = ["-frames:v", "1", "-vf", f"scale=min(iw\\,{cap}):-1", "-q:v", "2"]
    row, urls = media(row, sound=a.留声, width=a.宽)
    if row["video"]:
        opts += ["-map", f"{len(urls)-1}:a:0", "-c:a", "aac"] if a.留声 else ["-an"]
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
        part = Path(tmp) / ("素材" + ext)
        remote(urls, part, opts, start if stop else None)
        if stop:
            length = execute([program("ffprobe"), "-v", "error", "-select_streams", "v:0",
                              "-show_entries", "stream=duration", "-of", "csv=p=0", str(part)], 8)
            if abs(seconds(length.strip()) - (stop-start)) > .05:
                raise Error("实际片长和指定时间段不符，未保存")
        os.replace(part, out)
    author = row.get("artist", "未知")
    if author == "未知" and row["author"] != "未知":
        author = ("上传者 " if row["video"] else "") + row["author"]
    with (out.parent / "来源.md").open("a", encoding="utf-8") as log:
        log.write("- " + "｜".join([clean(out.name), row["title"], author, row["lic"], row["page"], span]) + "\n")
    print(f"已保存 {a.out}（{out.stat().st_size/1048576:.2f} MB），已追加来源.md。")


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise Error("参数有误，请用 --help 查看用法")


def main():
    import sys
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv) == 1 or {"-h", "--help"} & set(sys.argv):
        print(HELP)
        return
    p = Parser(add_help=False, allow_abbrev=False)
    sub = p.add_subparsers(dest="cmd", required=True)
    for mode in ("图", "影"):
        s = sub.add_parser(mode, add_help=False)
        s.add_argument("q")
        s.add_argument("--数", type=int, default=12)
        s.set_defaults(官方="")
        if mode == "影":
            s.add_argument("--官方")
    sub.add_parser("看", add_help=False).add_argument("ids", type=int, nargs="+")
    d = sub.add_parser("下", add_help=False)
    d.add_argument("id", type=int)
    d.add_argument("out")
    d.add_argument("--段")
    d.add_argument("--宽", type=int)
    d.add_argument("--留声", action="store_true")
    a = p.parse_args()
    if a.cmd in ("图", "影"):
        if not a.q.strip() or not 1 <= a.数 <= 50:
            raise Error("请输入关键词，数量应为 1 到 50")
        return search(a)
    if not CACHE.exists():
        raise Error("请先搜索一次")
    rows = json.loads(CACHE.read_text(encoding="utf-8"))
    ids = a.ids if a.cmd == "看" else [a.id]
    if not all(1 <= i <= len(rows) for i in ids):
        raise Error(f"上次搜索只有 {len(rows)} 条，请检查编号")
    if a.cmd == "看":
        return sheet(dict.fromkeys(ids), rows)
    if a.宽 is not None and (a.宽 <= 0 or (rows[a.id-1]["video"] and a.宽 % 2)):
        raise Error("宽度应为正数，视频宽度需要偶数")
    download(a, rows[a.id-1])


if __name__ == "__main__":
    try:
        main()
    except (Error, OSError, ValueError, subprocess.TimeoutExpired) as exc:
        print("未完成，" + (str(exc) if isinstance(exc, Error) else "文件读写失败、超时或数据无效") + "。")
        raise SystemExit(1)

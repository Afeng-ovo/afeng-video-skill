"""转写口播开头，输出逐字时间戳。

用法（必须用装了 faster-whisper 的虚拟环境 python 运行）:
  python transcribe.py <视频> [--start 0] [--dur 秒数，不写就转整条] [--model medium] [--out tr.json]
  第一次用先装：python3 -m venv 某处 && 某处/bin/pip install faster-whisper numpy（苹果芯片再加 mlx-whisper，会快很多）

说明:
  - 用 ffmpeg 直接把音频解码成 16k 单声道数组，绕开 faster-whisper 自带 PyAV 的版本兼容问题。
  - 先用显卡，显卡用不了自动退回 CPU（int8）：
    Windows 是 N 卡 CUDA（会把虚拟环境里 pip 装的 cuBLAS / cuDNN 加进搜索路径）；
    Mac 是 mlx-whisper 走苹果芯片的显卡（mlx 没有 beam search，只做贪心解码）。
  - 中文 whisper 常把英文专名写错：用视频里烧录的字幕或常识校对。
"""
import argparse, json, os, subprocess, sys

# 把虚拟环境里的 cuBLAS / cuDNN 加进 dll 搜索路径，不装系统 CUDA 也能用显卡
for _sub in ("cublas", "cudnn"):
    _b = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(sys.executable))), "Lib", "site-packages", "nvidia", _sub, "bin")
    if os.path.isdir(_b):
        try:
            os.add_dll_directory(_b)
        except Exception:
            pass
        os.environ["PATH"] = _b + os.pathsep + os.environ.get("PATH", "")

# Mac 没有 CUDA，显卡转写走 mlx（见下面 run）
IS_MAC = sys.platform == "darwin"

import numpy as np
from faster_whisper import WhisperModel

sys.stdout.reconfigure(encoding="utf-8")
ap = argparse.ArgumentParser()
ap.add_argument("video")
ap.add_argument("--start", type=float, default=0)
ap.add_argument("--dur", type=float, default=0, help="只转这么多秒；不写或写 0 转整条")
ap.add_argument("--model", default="medium")
ap.add_argument("--lang", default="zh")
ap.add_argument("--out", default="tr.json")
a = ap.parse_args()

raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(a.start), *(["-t", str(a.dur)] if a.dur else []), "-i", a.video,
                      "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True, check=True).stdout
audio = np.frombuffer(raw, np.int16).astype(np.float32) / 32768.0
prompt = "以下是普通话口播，使用简体中文。"


MLX_REPOS = {"small": "mlx-community/whisper-small-mlx", "medium": "mlx-community/whisper-medium-mlx",
             "large-v3": "mlx-community/whisper-large-v3-mlx", "large-v3-turbo": "mlx-community/whisper-large-v3-turbo"}


def run(device, ctype):
    if device == "mlx":   # Mac：苹果芯片的显卡；结果包成和 faster-whisper 一样的 .start/.end/.text/.words
        import mlx_whisper
        from types import SimpleNamespace as N
        r = mlx_whisper.transcribe(audio, path_or_hf_repo=MLX_REPOS.get(a.model, a.model), language=a.lang,
                                   word_timestamps=True, initial_prompt=prompt, verbose=None)
        return [N(start=x["start"], end=x["end"], text=x["text"],
                  words=[N(start=w["start"], end=w["end"], word=w["word"]) for w in x.get("words") or []]) for x in r["segments"]]
    m = WhisperModel(a.model, device=device, compute_type=ctype)
    segs, _ = m.transcribe(audio, language=a.lang, word_timestamps=True, vad_filter=False, initial_prompt=prompt)
    return list(segs)


gpu = "mlx" if IS_MAC else "cuda"
try:
    segs, dev = run(gpu, "float16"), gpu
except Exception as e:
    print("显卡（%s）不可用，改用 CPU：" % gpu, e, file=sys.stderr)
    segs, dev = run("cpu", "int8"), "cpu"

res = []
for s in segs:
    words = [{"w": w.word.strip(), "s": round(w.start + a.start, 2), "e": round(w.end + a.start, 2)} for w in (s.words or [])]
    res.append({"start": round(s.start + a.start, 2), "end": round(s.end + a.start, 2), "text": s.text, "words": words})
    print(f"[{s.start + a.start:6.2f}-{s.end + a.start:6.2f}] {s.text}")
    print("    " + " ".join(f"{w['w']}@{w['s']:.2f}" for w in words))
json.dump(res, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"设备 {dev}；已写入 {a.out}（时间为原视频秒数）")

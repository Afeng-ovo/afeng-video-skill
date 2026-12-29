#!/usr/bin/env bash
# 把开头动画叠到原视频上，生成同步检查用的预览，并报告响度。
# 用法: preview.sh <原视频> <动画.mp4> <输出.mp4> [x=0] [y=0] [秒数=动画长度+2]
# 预览只用来检查画面与口播是否同步、接缝处是否露边、音效是否压过人声；不是交付物。
set -e
PY=$(command -v python || command -v python3)
SRC="$1"; ANIM="$2"; OUT="$3"; X="${4:-0}"; Y="${5:-0}"
AD=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$ANIM")
T="${6:-$($PY -c "print(round($AD+2,2))")}"
HASA=$(ffprobe -v error -select_streams a -show_entries stream=index -of csv=p=0 "$ANIM" | head -1)
if [ -n "$HASA" ]; then
  AF="[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]"; AMAP="[a]"
else
  AF="[0:a]anull[a]"; AMAP="[a]"
fi
ffmpeg -y -v error -i "$SRC" -i "$ANIM" -t "$T" -filter_complex \
  "[0:v][1:v]overlay=$X:$Y:eof_action=pass,scale=720:-2[v];$AF" \
  -map "[v]" -map "$AMAP" -c:v h264_videotoolbox -b:v 8M -c:a aac -b:a 160k -movflags +faststart "$OUT" 2>/dev/null \
|| ffmpeg -y -v error -i "$SRC" -i "$ANIM" -t "$T" -filter_complex \
  "[0:v][1:v]overlay=$X:$Y:eof_action=pass,scale=720:-2[v];$AF" \
  -map "[v]" -map "$AMAP" -c:v libx264 -crf 23 -preset veryfast -c:a aac -b:a 160k -movflags +faststart "$OUT"
echo "预览：$OUT（前 ${T}s）"
loud() { ffmpeg -hide_banner -i "$1" ${2:+-t $2} -vn -af ebur128 -f null - 2>&1 | grep -E "^\s+I:" | tail -1 | awk '{print $2" LUFS"}'; }
echo "原视频口播响度（前 ${T}s）：$(loud "$SRC" "$T")"
[ -n "$HASA" ] && echo "动画音效响度：$(loud "$ANIM")（整段平均，只供参考；每一下多响照 references/sfx.md 查）"
echo "预览峰值：$(ffmpeg -hide_banner -i "$OUT" -af volumedetect -f null - 2>&1 | grep -o 'max_volume: [-0-9.]* dB')"

#!/usr/bin/env bash
# 抽帧.sh 视频 出图文件夹 [滤镜，默认不变]：30 帧/秒抽成 0001.jpg…，给 kit.js 的 seq() 用
mkdir -p "$2" && "${KIT_FFMPEG:-ffmpeg}" -y -v error -i "$1" -vf "fps=30${3:+,$3}" -q:v 2 "$2/%04d.jpg" && ls "$2" | wc -l

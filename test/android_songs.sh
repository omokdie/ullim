#!/usr/bin/env bash
# 가상 기기 시험용 노래 네 곡 만들기 (화음 · 앨범 그림 · 가사가 든 FLAC) → 기기의 Music 폴더에 넣고 미디어 목록에 올림
set -euo pipefail
D=$(mktemp -d)
song() { # 파일 제목 가수 앨범 장르 근음 색1 색2 색3
  local f=$6 lrc="" n=0 l r t
  for r in 0 1; do
    for l in "창가에 앉아 밤하늘을 보다가" "하나둘 별을 세어 보았지" "너의 목소리가 들려오는 듯해" "이 밤이 지나도 잊지 않을게" "바람이 불어와 노래가 되고" "우리는 천천히 걸어가네"; do
      t=$((n * 4 + 1)); n=$((n + 1)); lrc+=$(printf '[%02d:%02d.00]%s' $((t / 60)) $((t % 60)) "$l")$'\n'
    done
  done
  ffmpeg -loglevel error -y -f lavfi -i "gradients=s=800x800:c0=$7:c1=$8:c2=$9:nb_colors=3:x0=0:y0=0:x1=800:y1=800:d=1:speed=0.00001" -frames:v 1 -q:v 3 "$D/$1.jpg"
  ffmpeg -loglevel error -y \
    -f lavfi -i "aevalsrc='0.13*sin(2*PI*$f*t)*(0.6+0.4*sin(2*PI*0.5*t))+0.10*sin(2*PI*$f*1.25*t)+0.09*sin(2*PI*$f*1.5*t)*(0.7+0.3*sin(2*PI*0.25*t))+0.10*sin(2*PI*$f/2*t)|0.12*sin(2*PI*$f*t)+0.10*sin(2*PI*$f*1.25*t+0.4)+0.10*sin(2*PI*$f*1.5*t)+0.10*sin(2*PI*$f/2*t)':s=44100:d=60" \
    -i "$D/$1.jpg" -map 0:a -map 1:v -c:a flac -sample_fmt s16 -c:v copy -disposition:v attached_pic \
    -metadata TITLE="$2" -metadata ARTIST="$3" -metadata ALBUM="$4" -metadata GENRE="$5" -metadata LYRICS="$lrc" "$D/$1.flac"
}
song 1-night "밤하늘의 별을 세다가" "은하수 밴드" "여름밤" "발라드" 220 0x1b1f5e 0x8a3f7d 0xf2a65a
song 2-wave "파도가 부르는 노래" "푸른 파도" "바다" "인디" 196 0x06304f 0x1398b0 0xbfeee3
song 3-drive "Golden Hour Drive" "City Lights" "Sunset" "Pop" 247 0x5a1230 0xe8505b 0xf9d56e
song 4-dawn "새벽 공기" "새벽" "고요" "발라드" 174 0x12342c 0x3f8f6a 0xdfe8b0
ls -la "$D"/*.flac
adb shell mkdir -p /sdcard/Music/ullim
for f in "$D"/*.flac; do adb push "$f" /sdcard/Music/ullim/ > /dev/null; done
adb shell "content call --uri content://media/ --method scan_volume --arg external_primary" || true
sleep 3
adb shell "content query --uri content://media/external/audio/media --projection title:artist:duration" | head

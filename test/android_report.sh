#!/usr/bin/env bash
# 가상 기기 시험 뒤 실행 기록(로그)에 남기는 것: 무너진 기록 · 앱 화면의 콘솔 · 에뮬레이터 기록 · 화면 그림
#  그림은 작은 JPEG 을 글자(base64)로 적어, Artifacts 를 내려받지 못하는 곳에서도 로그만으로 볼 수 있게 함.
#  꺼내기: python3 test/android_shots.py <로그 파일> <폴더>
set -uo pipefail
export PATH="${ANDROID_HOME:-}/platform-tools:$PATH"
A="timeout 40 adb"
echo '::group::무너진 기록'; $A logcat -d -b crash 2>&1 | tail -120 | cut -c1-260; $A shell 'ls -la /data/tombstones /data/anr' 2>&1 | tail -12; echo '::endgroup::'
echo '::group::앱 · 화면 엔진 · 소리 기록'; $A logcat -d 2>&1 | grep -aE 'chromium|cr_|WebView|kr\.ullim|AudioHardening|ActivityTaskManager: (START|Displayed)|lowmemorykiller|am_kill|Process .* has died|FATAL|audio_hw|AudioTrack: ' | tail -160 | cut -c1-330; echo '::endgroup::'
echo '::group::에뮬레이터 기록'; tail -40 emulator.log 2>&1 | cut -c1-260; pgrep -af qemu | cut -c1-160 || echo '(에뮬레이터가 꺼져 있음)'; echo '::endgroup::'
echo '::group::그림'
for f in out/*.png; do
  [ -s "$f" ] || continue
  ffmpeg -loglevel error -y -i "$f" -vf 'scale=540:-2' -q:v 6 /tmp/shot.jpg < /dev/null || continue
  echo "@@SHOT $(basename "$f" .png)"; base64 -w 3000 /tmp/shot.jpg; echo '@@END'
done
echo '::endgroup::'
exit 0

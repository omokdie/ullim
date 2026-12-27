#!/usr/bin/env bash
# GitHub Actions 에서 가상 기기 켜기 (화면 없이, KVM). 사용: IMAGE=… [EMU_GPU=software] [EMU_AUDIO=none|pa] android_emulator.sh
#  그리기는 소프트웨어(-gpu software = 에뮬레이터가 고른 것, 지금은 lavapipe). 옛 swiftshader_indirect 로는
#  안드로이드 17 의 화면 합성기(surfaceflinger)가 되풀이해 무너져 시스템이 계속 다시 시작됨
set -euo pipefail
T="$ANDROID_HOME/cmdline-tools/latest/bin" GPU="${EMU_GPU:-software}"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH" ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
DEV=$("$T/avdmanager" list device -c 2>/dev/null | grep -xE 'pixel_(9|8|7|6)' | sort -V | tail -1)
echo "기기 $DEV · $IMAGE · 그리기 $GPU · 소리 ${EMU_AUDIO:-none}"; emulator -version 2>/dev/null | head -1
echo no | "$T/avdmanager" create avd -n ullim -k "$IMAGE" -d "$DEV" --force > /dev/null
printf 'hw.keyboard=no\nhw.ramSize=4096\nhw.gpu.enabled=yes\nhw.gpu.mode=%s\ndisk.dataPartition.size=6G\nshowDeviceFrame=no\n' "$GPU" >> "$ANDROID_AVD_HOME/ullim.avd/config.ini"
AU=-noaudio
if [ "${EMU_AUDIO:-none}" = pa ]; then      # 소리 장치가 있는 것처럼 (빈 스피커)
  sudo apt-get install -y -qq pulseaudio > /dev/null 2>&1; pulseaudio --start --exit-idle-time=-1; sleep 1
  pactl load-module module-null-sink sink_name=empty > /dev/null; pactl set-default-sink empty; pactl info | grep -i 'default sink'; AU='-audio pa'
fi
nohup emulator -avd ullim -no-window -gpu "$GPU" -no-snapshot $AU -no-boot-anim -camera-back none -camera-front none -memory 4096 -cores 4 -change-locale ko-KR > emulator.log 2>&1 &
adb wait-for-device
# 켜진 뒤 한국어로 바꾸며 한 번 더 켜짐 → 'Boot completed' 가 두 번 나올 때까지 (그 전에 adb root 를 하면 언어 바꾸기가 끊김)
for k in $(seq 1 300); do [ "$(grep -c 'Boot completed' emulator.log || true)" -ge 2 ] && break; pgrep -f qemu-system > /dev/null || { tail -30 emulator.log; exit 1; }; sleep 1; done
adb root || true; sleep 2; adb wait-for-device
for k in $(seq 1 90); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && adb shell 'ls /sdcard/Android' > /dev/null 2>&1 && break; sleep 1; done      # 공용 저장소가 붙을 때까지
adb shell 'getprop ro.build.fingerprint; getprop persist.sys.locale; getprop ro.build.type; dumpsys SurfaceFlinger | grep -m1 GLES' || true
adb shell 'settings put global development_settings_enabled 1; settings put global stay_on_while_plugged_in 0; cmd uimode night yes; input keyevent 82' || true
for k in $(seq 1 40); do adb shell 'cut -d. -f1 /proc/loadavg' 2>/dev/null | tr -d '\r' | grep -qE '^[0-3]$' && break; sleep 1; done      # 처음 켤 때의 뒷일이 가라앉을 때까지
echo "켜짐 $(grep -c 'Boot completed' emulator.log)번 · 화면 합성기 무너짐 $(adb logcat -d -b crash 2>/dev/null | grep -c '>>> /system/bin/surfaceflinger <<<' || true)번"

#!/usr/bin/env bash
# GitHub Actions 에서 가상 기기 켜기 (화면 없이, KVM). 사용: IMAGE=… [EMU_GPU=software] [EMU_AUDIO=none|pa] android_emulator.sh
#  그리기는 소프트웨어(-gpu software = 에뮬레이터가 고른 것). 안드로이드 17 의 시스템 그림은 화면을 읽을 때 '직접 메모리'
#  기능(ANDROID_EMU_read_color_buffer_dma)이 꼭 있어야 하는데 소프트웨어 그리기에서는 꺼져 있어, 켜 주지 않으면
#  화면 합성기(surfaceflinger)가 6초마다 무너져 시스템이 계속 다시 시작됨 → -feature 로 켬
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
nohup emulator -avd ullim -no-window -gpu "$GPU" -no-snapshot $AU -feature "${EMU_FEATURE:-GLDirectMem,HasSharedSlotsHostMemoryAllocator}" -no-boot-anim -camera-back none -camera-front none -memory 4096 -cores 4 > emulator.log 2>&1 &
prop() { timeout 20 adb shell getprop "$1" 2>/dev/null | tr -d '\r'; }
booted() {      # 다 켜지고 공용 저장소까지 붙을 때까지
  local t=$SECONDS
  timeout 200 adb wait-for-device
  while [ "$(prop sys.boot_completed)" != 1 ] || ! timeout 20 adb shell 'ls /sdcard/Android' > /dev/null 2>&1; do
    if [ $((SECONDS - t)) -gt 280 ] || ! pgrep -f qemu-system > /dev/null; then echo "안 켜짐 ($1)"; tail -40 emulator.log; exit 1; fi
    sleep 1
  done
  echo "$1: $((SECONDS - t))초"
}
booted '처음 켜기'
adb root > /dev/null || true; sleep 2; adb wait-for-device
adb shell 'setprop persist.sys.locale ko-KR; sync'      # 한국어로: 시스템을 다시 켜야 모두 바뀜
adb reboot; timeout 60 adb wait-for-disconnect || true
booted '한국어로 다시 켜기'
adb root > /dev/null || true; sleep 2; adb wait-for-device
adb shell 'getprop ro.build.fingerprint; getprop persist.sys.locale; getprop ro.build.type; dumpsys SurfaceFlinger | grep -m1 GLES' || true
adb shell 'settings put global development_settings_enabled 1; settings put global stay_on_while_plugged_in 0; cmd uimode night yes; input keyevent 82' || true
for k in $(seq 1 45); do [ "$(adb shell cat /proc/loadavg 2>/dev/null | cut -d. -f1)" -lt 4 ] 2>/dev/null && break; sleep 1; done      # 처음 켤 때의 뒷일이 가라앉을 때까지
echo "화면 합성기(surfaceflinger) 무너짐 $(adb logcat -d -b crash 2>/dev/null | grep -c '>>> /system/bin/surfaceflinger <<<' || true)번 · 부하 $(adb shell cat /proc/loadavg)"

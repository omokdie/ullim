#!/usr/bin/env bash
# GitHub Actions 에서 가상 기기 켜기 (화면 없이, KVM). 사용: IMAGE=… android_emulator.sh
set -euo pipefail
T="$ANDROID_HOME/cmdline-tools/latest/bin"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH" ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
DEV=$("$T/avdmanager" list device -c 2>/dev/null | grep -xE 'pixel_(9|8|7|6)' | sort -V | tail -1)
echo "기기 $DEV · $IMAGE"
echo no | "$T/avdmanager" create avd -n ullim -k "$IMAGE" -d "$DEV" --force > /dev/null
C="$ANDROID_AVD_HOME/ullim.avd/config.ini"
printf 'hw.keyboard=no\nhw.ramSize=4096\nhw.gpu.enabled=yes\nhw.gpu.mode=swiftshader_indirect\ndisk.dataPartition.size=6G\nshowDeviceFrame=no\n' >> "$C"
AU=-noaudio
if [ "${EMU_AUDIO:-none}" = pa ]; then      # 소리 장치가 있는 것처럼 (빈 스피커)
  sudo apt-get install -y -qq pulseaudio > /dev/null 2>&1; pulseaudio --start --exit-idle-time=-1; sleep 1
  pactl load-module module-null-sink sink_name=empty > /dev/null; pactl set-default-sink empty; pactl info | grep -i 'default sink'; AU='-audio pa'
fi
nohup emulator -avd ullim -no-window -gpu swiftshader_indirect -no-snapshot $AU -no-boot-anim -camera-back none -camera-front none -memory 4096 -cores 4 -change-locale ko-KR > emulator.log 2>&1 &
adb wait-for-device
for k in $(seq 1 150); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
adb shell getprop ro.build.fingerprint
adb root || true; sleep 2; adb wait-for-device
adb shell 'getprop persist.sys.locale; getprop ro.build.type'
booted() { for k in $(seq 1 150); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && return 0; sleep 2; done; return 1; }
if [ "$(adb shell getprop persist.sys.locale | tr -d '\r')" != ko-KR ]; then      # 한국어로: 다시 켜야 저장소까지 깨끗하게 올라옴
  adb shell 'setprop persist.sys.locale ko-KR; sync'; adb reboot; sleep 8; adb wait-for-device; booted; adb root || true; sleep 2; adb wait-for-device
fi
for k in $(seq 1 60); do adb shell 'ls /sdcard/Android' > /dev/null 2>&1 && break; sleep 2; done      # 공용 저장소가 붙을 때까지
adb shell 'settings put global development_settings_enabled 1; settings put global stay_on_while_plugged_in 0; cmd uimode night yes; input keyevent 82' || true
sleep 15

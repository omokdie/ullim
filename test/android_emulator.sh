#!/usr/bin/env bash
# GitHub Actions 에서 가상 기기 켜기 (화면 없이, KVM). 사용: IMAGE=… android_emulator.sh
set -euo pipefail
T="$ANDROID_HOME/cmdline-tools/latest/bin"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
DEV=$("$T/avdmanager" list device -c 2>/dev/null | grep -xE 'pixel_(9|8|7|6)' | sort -V | tail -1)
echo "기기 $DEV · $IMAGE"
echo no | "$T/avdmanager" create avd -n ullim -k "$IMAGE" -d "$DEV" --force > /dev/null
C=$(find "$HOME/.android" "${ANDROID_AVD_HOME:-$HOME/.config/.android}" -path '*ullim.avd/config.ini' 2>/dev/null | head -1)
printf 'hw.keyboard=no\nhw.ramSize=4096\nhw.gpu.enabled=yes\nhw.gpu.mode=swiftshader_indirect\ndisk.dataPartition.size=6G\nshowDeviceFrame=no\n' >> "$C"
nohup emulator -avd ullim -no-window -gpu swiftshader_indirect -no-snapshot -noaudio -no-boot-anim -camera-back none -camera-front none -memory 4096 -cores 4 -change-locale ko-KR > emulator.log 2>&1 &
adb wait-for-device
for k in $(seq 1 150); do [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break; sleep 2; done
adb shell getprop ro.build.fingerprint
adb root || true; sleep 2; adb wait-for-device
adb shell 'getprop persist.sys.locale; getprop ro.build.type'
if [ "$(adb shell getprop persist.sys.locale | tr -d '\r')" != ko-KR ]; then adb shell 'setprop persist.sys.locale ko-KR; setprop ctl.restart zygote'; sleep 10; for k in $(seq 1 60); do [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ] && break; sleep 2; done; fi
adb shell 'settings put global development_settings_enabled 1; settings put global stay_on_while_plugged_in 0; cmd uimode night yes; input keyevent 82' || true
sleep 15

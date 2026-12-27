#!/usr/bin/env bash
# GitHub Actions 에서 안드로이드 17(API 37) SDK 도구를 깔고, 뒤 단계가 쓸 BT · JAR 를 $GITHUB_ENV 에 적는다.
#   ci_android_sdk.sh                 platform(android.jar) + build-tools
#   ci_android_sdk.sh tools           build-tools 만 (서명 확인)
#   ci_android_sdk.sh image <API>     가상 기기 (에뮬레이터 · 시스템 그림까지) → IMAGE 도 적음
#   ci_android_sdk.sh lint            가장 새 cmdline-tools 의 lint 까지 → LINT 도 적음 (깔려 있던 옛 lint 는 36.1 같은 작은 판을 모름)
# 꾸러미 이름이 'android-37' 인지 'android-37.0' 인지 판마다 달라 목록에서 찾는다.
set -euo pipefail
SM="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
WHAT=${1:-all}
L=$(mktemp)
(yes 2>/dev/null || true) | "$SM" --licenses > /dev/null 2>&1 || true
"$SM" --list 2>/dev/null | awk '{print $1}' > "$L"
pick() { grep -xE "$1" "$L" | sort -uV | ${2:-tail} -1; }
B=$(pick 'build-tools;3[6-9]\.[0-9]+\.[0-9]+')
want=("$B")
if [ "$WHAT" != tools ]; then P=$(pick 'platforms;android-37(\.[0-9]+)?' head); want+=("$P"); fi
if [ "$WHAT" = image ]; then
  for t in google_apis google_apis_ps16k default google_apis_playstore; do
    IMAGE=$(pick "system-images;android-$2(\.[0-9]+)?;$t;x86_64" || true)
    [ -n "$IMAGE" ] && break
  done
  grep "system-images;android-$2" "$L" | grep x86_64 | tr '\n' ' ' || true; echo
  [ -n "$IMAGE" ] || { echo "API $2 의 시스템 그림이 없어요:"; grep "system-images;android-$2" "$L" || true; exit 1; }
  want+=("$IMAGE" emulator platform-tools)
  echo "IMAGE=$IMAGE" >> "$GITHUB_ENV"
fi
if [ "$WHAT" = lint ]; then
  C=$(pick 'cmdline-tools;[0-9]+\.[0-9]+'); want+=("$C")
  echo "LINT=$ANDROID_HOME/cmdline-tools/${C#*;}/bin/lint" >> "$GITHUB_ENV"
fi
echo "설치: ${want[*]}"
"$SM" --install "${want[@]}" 2>&1 | grep -vE '^\[|^Warning: (Errors|This version|Dependant)' | tail -5 || true
BT="$ANDROID_HOME/build-tools/${B#*;}"
ls "$BT/aapt2" "$BT/apksigner"
echo "BT=$BT" >> "$GITHUB_ENV"
if [ "$WHAT" != tools ]; then
  JAR="$ANDROID_HOME/platforms/${P#*;}/android.jar"; ls "$JAR"
  echo "JAR=$JAR" >> "$GITHUB_ENV"
fi

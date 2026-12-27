#!/usr/bin/env bash
# 안드로이드 7(API 24)부터 17(API 37)까지, 그 판에 없는 함수를 부르는 곳이 없는지 SDK 의 lint 로 검사한다.
#   build/build_android.sh 를 먼저 돌린 뒤 (build/android 의 R.java · 클래스를 씀). lint 는 SDK 의 cmdline-tools 안에 있음
#   왜 필요한가: 36.1 에 생긴 함수를 'SDK_INT >= 36' 으로만 막으면 36.0 휴대폰에서 앱이 죽는데, 컴파일도 되고 17 가상 기기에서는 멀쩡하다.
#   새 판의 기능은 V26 … V37 묶음(@TargetApi)에 모아 두고, 부르는 쪽에서 SDK_INT 를 확인한다.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
A=$ROOT/android O=$ROOT/build/android
LINT=${LINT:-$ANDROID_HOME/cmdline-tools/latest/bin/lint}
[ -x "$LINT" ] || { echo "lint 가 없어요: $LINT"; exit 1; }
[ -d "$O/classes" ] || { echo "먼저 build/build_android.sh"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
cp -r "$A/src" "$A/res" "$T/"; cp -r "$O/gen" "$T/gen"
sed '0,/<application/s##<uses-sdk android:minSdkVersion="24" android:targetSdkVersion="37" />\n    <application#' "$A/AndroidManifest.xml" > "$T/AndroidManifest.xml"
cat > "$T/lint.xml" <<'X'
<lint><issue id="NewApi" severity="fatal" /><issue id="UnusedResources" severity="ignore" /></lint>
X
"$LINT" --config "$T/lint.xml" --nolines --exitcode --text stdout --sources "$T/src" --sources "$T/gen" --resources "$T/res" --classpath "$O/classes" --compile-sdk-version 37 ${LINT_FLAGS:---check NewApi} "$T"

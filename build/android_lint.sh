#!/usr/bin/env bash
# 안드로이드 7(API 24)부터 17(API 37)까지, 그 판에 없는 함수를 부르는 곳이 없는지 SDK 의 lint 로 검사한다.
#   준비: build/ci_android_sdk.sh lint (LINT · ANDROID_HOME) 와 build/build_android.sh (R.java · 클래스)
#   왜 필요한가: 36.1 에 생긴 함수를 'SDK_INT >= 36' 으로만 막으면 36.0 휴대폰에서 앱이 죽는데, 컴파일도 되고 17 가상 기기에서는 멀쩡하다.
#   새 판의 기능은 V26 … V37 묶음(@TargetApi)에 모아 두고, 부르는 쪽에서 SDK_INT 를 확인한다.
#   다른 지적까지 모두 보기: ALL=1 bash build/android_lint.sh
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
A=$ROOT/android O=$ROOT/build/android
[ -x "${LINT:-}" ] || { echo "LINT 에 새 lint 의 경로를 (build/ci_android_sdk.sh lint)"; exit 1; }
[ -d "$O/classes" ] || { echo "먼저 build/build_android.sh"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
cp -r "$A/src" "$A/res" "$T/"; cp -r "$O/gen" "$T/gen"
sed '0,/<application/s##<uses-sdk android:minSdkVersion="24" android:targetSdkVersion="37" />\n    <application#' "$A/AndroidManifest.xml" > "$T/AndroidManifest.xml"
# 검사가 헛돌지 않는지: 일부러 틀리게 쓴 두 곳을 찾아내야 함 (경로를 잘못 주면 lint 는 '문제 없음'이라고만 한다)
cat > "$T/src/kr/ullim/player/LintSelfTest.java" <<'J'
package kr.ullim.player;
import android.os.Build;
final class LintSelfTest {
    static void a(android.view.View v) { v.setRequestedFrameRate(1f); }                                                                      // 35 부터
    static void b(android.app.Notification.Builder n) { if (Build.VERSION.SDK_INT >= 36) n.setRequestPromotedOngoing(true); }                 // 36.1 부터
}
J
CHECK=(--check NewApi); [ -z "${ALL:-}" ] || CHECK=()
"$LINT" --version
"$LINT" --nolines --text stdout --sdk-home "$ANDROID_HOME" --compile-sdk-version 37 --sources "$T/src" --sources "$T/gen" --resources "$T/res" --classpath "$O/classes" "${CHECK[@]}" "$T" > "$T/out.txt" || true
SELF=$(grep -c 'LintSelfTest\.java:.*\[NewApi\]' "$T/out.txt" || true)
grep -v 'LintSelfTest\.java\|^[0-9]* error' "$T/out.txt" || true
[ "$SELF" = 2 ] || { echo "✗ lint 가 일부러 틀린 두 곳을 찾지 못함($SELF) — 검사가 헛돌고 있음"; cat "$T/out.txt"; exit 1; }
if grep -v 'LintSelfTest\.java' "$T/out.txt" | grep -q '\[NewApi\]'; then echo "✗ 옛 판에 없는 함수를 부르는 곳이 있어요 (위 목록)"; exit 1; fi
echo "✓ API 24 ~ 37 에서 없는 함수를 부르는 곳이 없음"

#!/usr/bin/env bash
# 울림 안드로이드 APK 빌드 (Gradle 없이 SDK 도구로 직접)
#   SIGN=0 이면 서명하지 않은 APK(dist/Ullim-<버전>-unsigned.apk, 정렬까지 함)만 만든다 — GitHub Actions 빌드(.github/workflows/build.yml)
#   JAR 는 안드로이드 17(API 37)의 android.jar, BT 는 build-tools 36 이상 (옛 d8 · aapt2 는 새 android.jar 를 못 읽음)
#   서명 키(android/keystore/)가 없으면 멈춘다: 새 키로 서명하면 이미 설치된 앱 위에 덮어 설치할 수 없다
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
A=$ROOT/android
SDK=${ANDROID_HOME:-/home/claude/android-sdk}
newest() { ls -d "$@" 2>/dev/null | sort -V | tail -1 || true; }
BT=${BT:-$(newest "$SDK"/build-tools/3[6-9]*)}
JAR=${JAR:-$(newest "$SDK"/platforms/android-37*/android.jar)}
[ -x "$BT/aapt2" ] && [ -f "$JAR" ] || { echo "안드로이드 SDK 도구가 없어요: BT=$BT · JAR=$JAR (platforms;android-37 · build-tools 36 이상)"; exit 1; }
SIGN=${SIGN:-1}
OUT=$ROOT/build/android
VER=1.4.0
VC=13
APK=$ROOT/dist/Ullim-$VER.apk

KS=$A/keystore/ullim-release.jks
PROPS=$A/keystore/keystore.properties
if [ "$SIGN" != 0 ] && [ ! -f "$KS" -o ! -f "$PROPS" ]; then
  echo "서명 키가 없어요: $KS · $PROPS — 보관해 둔 키를 넣거나 SIGN=0 으로 서명 없이 빌드하세요 (새 키를 만들면 업데이트 설치가 안 됨)"; exit 1
fi
rm -rf "$OUT"; mkdir -p "$OUT"/{gen,classes,dex,assets/www} "$ROOT/dist"
cp -r "$ROOT"/web/* "$OUT/assets/www/"

echo "[1/7] 리소스 컴파일"
"$BT/aapt2" compile --dir "$A/res" -o "$OUT/res.zip"
echo "[2/7] 리소스 링크 + 매니페스트"
"$BT/aapt2" link -o "$OUT/base.apk" -I "$JAR" --manifest "$A/AndroidManifest.xml" --java "$OUT/gen" \
  -A "$OUT/assets" --min-sdk-version 24 --target-sdk-version 37 --version-code "$VC" --version-name "$VER" "$OUT/res.zip"
echo "[3/7] 자바 컴파일"
javac --release 8 -encoding UTF-8 -Xlint:-options -cp "$JAR" -d "$OUT/classes" $(find "$A/src" -name '*.java') $(find "$OUT/gen" -name '*.java') 2>&1 | grep -v JAVA_TOOL_OPTIONS || true
[ -f "$OUT/classes/kr/ullim/player/MainActivity.class" ] || { echo "javac failed"; exit 1; }
echo "[4/7] DEX 변환 (d8)"
java -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 24 --lib "$JAR" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class') 2>&1 | grep -v JAVA_TOOL_OPTIONS || true
[ -f "$OUT/dex/classes.dex" ] || { echo "d8 failed"; exit 1; }
echo "[5/7] APK 조립"
cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT/dex" && zip -q -j ../unsigned.apk classes.dex)
echo "[6/7] 정렬 (zipalign)"
"$BT/zipalign" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
if [ "$SIGN" = 0 ]; then
  cp "$OUT/aligned.apk" "$ROOT/dist/Ullim-$VER-unsigned.apk"
  ls -la "$ROOT/dist/Ullim-$VER-unsigned.apk"; exit 0
fi
echo "[7/7] 서명 (apksigner v1+v2+v3)"
PASS=$(grep storePassword "$PROPS" | cut -d= -f2)
java -jar "$BT/lib/apksigner.jar" sign --ks "$KS" --ks-pass "pass:$PASS" --ks-key-alias ullim --out "$APK" "$OUT/aligned.apk" 2>&1 | grep -v JAVA_TOOL_OPTIONS || true
java -jar "$BT/lib/apksigner.jar" verify --verbose "$APK" 2>&1 | grep -v -E "JAVA_TOOL_OPTIONS|^WARNING: META-INF" || true
ls -la "$APK"

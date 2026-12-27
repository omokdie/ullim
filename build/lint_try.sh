set -uo pipefail
A=$PWD/android O=$PWD/build/android LINT=$ANDROID_HOME/cmdline-tools/latest/bin/lint
SM="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
"$SM" --list 2>/dev/null | awk '{print $1}' | grep -E '^cmdline-tools|^platforms;android-3[67]|^lint' | sort -uV | tr '\n' ' '; echo
C=$("$SM" --list 2>/dev/null | awk '{print $1}' | grep -xE 'cmdline-tools;[0-9]+\.[0-9]+' | sort -uV | tail -1); echo "쓸 것: $C"
(yes || true) | "$SM" --install "$C" 2>&1 | tail -2; ls "$ANDROID_HOME/cmdline-tools"
LINT="$ANDROID_HOME/cmdline-tools/${C#*;}/bin/lint"; "$LINT" --version
grep -n -m3 'setRequestPromotedOngoing\|<api \|<sdk ' "$(dirname "$JAR")/data/api-versions.xml"
T=$(mktemp -d)
cp -r "$A/src" "$A/res" "$T/"; cp -r "$O/gen" "$T/gen"
sed '0,/<application/s##<uses-sdk android:minSdkVersion="24" android:targetSdkVersion="37" />\n    <application#' "$A/AndroidManifest.xml" > "$T/AndroidManifest.xml"
cat > "$T/src/kr/ullim/player/Planted.java" <<'J'
package kr.ullim.player;
import android.app.Notification;
import android.content.Context;
import android.os.Build;
final class Planted {
    static void one(Context c) { new Notification.Builder(c, "x"); }                                            // 26
    static void two(Notification.Builder b) { if (Build.VERSION.SDK_INT >= 36) b.setRequestPromotedOngoing(true); }     // 36.1
    static void three(Notification.Builder b) { if (Build.VERSION.SDK_INT >= 36) b.setShortCriticalText("x"); }         // 괜찮음
    static void five(Notification.Builder b) { if (Build.VERSION.SDK_INT_FULL >= Build.VERSION_CODES_FULL.BAKLAVA_1) b.setRequestPromotedOngoing(true); }     // 괜찮음 (36.0 부터 있는 칸)
    static void four(android.view.View v) { v.setRequestedFrameRate(1f); }                                       // 35
}
J
R="--nolines --text stdout --check NewApi --sources $T/src --sources $T/gen --resources $T/res --classpath $O/classes"
for v in "--compile-sdk-version 37 --sdk-home $ANDROID_HOME" "--compile-sdk-version 37.0 --sdk-home $ANDROID_HOME" "--compile-sdk-version android-37.0 --sdk-home $ANDROID_HOME" "--sdk-home $ANDROID_HOME"; do
  echo "=== $v"; "$LINT" $R $v "$T" 2>&1 | head -40
done
echo "=== 모두"; "$LINT" --nolines --text stdout --sources $T/src --sources $T/gen --resources $T/res --classpath $O/classes --compile-sdk-version 37 --sdk-home $ANDROID_HOME "$T" 2>&1 | grep -v "HardcodedText\|DisableBaseline" | head -80

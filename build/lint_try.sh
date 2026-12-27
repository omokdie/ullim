set -uo pipefail
A=$PWD/android O=$PWD/build/android LINT=$ANDROID_HOME/cmdline-tools/latest/bin/lint
"$LINT" --version; cat "$ANDROID_HOME/cmdline-tools/latest/source.properties"; ls "$ANDROID_HOME/platforms" "$(dirname "$JAR")" "$(dirname "$JAR")/data"; head -c 600 "$(dirname "$JAR")/data/api-versions.xml"; echo; grep -n -A3 'setRequestPromotedOngoing' "$(dirname "$JAR")/data/api-versions.xml" | head
"$LINT" --help | head -150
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
    static void four(android.view.View v) { v.setRequestedFrameRate(1f); }                                       // 35
}
J
R="--nolines --text stdout --check NewApi --sources $T/src --sources $T/gen --resources $T/res --classpath $O/classes"
for v in "--compile-sdk-version 37" "--compile-sdk-version 37.0" "--compile-sdk-version android-37.0" "--compile-sdk-version 37 --libraries $JAR" "--compile-sdk-version android-37.0 --sdk-home $ANDROID_HOME"; do
  echo "=== $v"; "$LINT" $R $v "$T" 2>&1 | head -40
done
cat > "$T/p.xml" <<X
<project><sdk dir="$ANDROID_HOME"/><root dir="$T"/>
<module name="app" android="true" library="false" compile-sdk-version="android-37.0" desugar="none">
<manifest file="AndroidManifest.xml"/><resource file="res"/><src file="src"/><src file="gen"/><classpath file="$O/classes"/></module></project>
X
echo "=== project"; "$LINT" --nolines --text stdout --check NewApi --project "$T/p.xml" 2>&1 | head -60

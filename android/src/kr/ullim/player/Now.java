package kr.ullim.player;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.SystemClock;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * 지금 듣는 곡과 음장 상태 — 알림 · 잠금 화면 · 위젯 · 빠른 설정 버튼 · 떠 있는 작은 창이 함께 쓰는 한 곳.
 *  - 화면(JS)이 바뀔 때만 알려 준다. 그림을 푸는 일은 따로 도는 스레드(IO)에서 해서 화면이 멈칫하지 않음.
 *  - 앱이 닫혀 있어도 위젯을 그릴 수 있게 마지막 상태를 작은 파일로 남겨 둔다.
 *  값은 모두 메인 스레드에서만 읽고 쓴다.
 */
final class Now {
    static final ExecutorService IO = Executors.newSingleThreadExecutor();
    static final int ART = 768, COVER = 320;

    static boolean loaded;
    // 곡
    static boolean hasTrack, playing, shuffle;
    static String title = "", artist = "", album = "", repeat = "all";
    static long pos, dur, at;           // at: 위치를 잰 시각 (elapsedRealtime)
    static float rate = 1f;
    static Bitmap art;                  // 알림 · 잠금 화면 (긴 변 768px 까지)
    static Bitmap cover;                // 위젯 · 알림의 작은 그림 (정사각형 320px)
    static int artSeq;                  // 그림이 바뀐 횟수
    // 음장
    static boolean fxOn;
    static int fx;                      // 켜 둔 효과 수
    static String preset = "", presetName = "";
    static String[] ids = {}, names = {};
    /** 위젯 색: 어두운 화면의 바탕 · 단추 · 강조 · 강조 위 글자, 밝은 화면의 같은 넷 (web/js/app.js pushWidgets) */
    static int[] pal = {0xFF1B1F27, 0xFF2E3440, 0xFF8FC1FF, 0xFF10233B, 0xFFF1F4F9, 0xFFDCE3EE, 0xFF2F6FC4, 0xFFFFFFFF};
    static int glass = 255;             // 위젯 바탕의 진하기 0~255
    /** 재생 단추의 그라데이션 세 색과 그 위의 아이콘 색 (앱 안의 재생 버튼과 같은 색) */
    static int[] gem = {0xFF2F62FF, 0xFF1687F8, 0xFF0FA0DE, 0xFFFFFFFF};

    private Now() { }

    /** 앱 화면(소리 엔진)이 살아 있어서 명령을 들을 수 있는지 */
    static boolean alive() { MainActivity a = MainActivity.instance; return a != null && a.pageReady && a.web != null; }
    /**
     * 앱 밖의 단추가 화면을 열지 않고 바로 들어도 되는지 = 재생 알림이 떠 있는 동안.
     * 알림이 닫힌 뒤(멈춘 채 15분)에는 시스템이 언제든 앱을 치울 수 있고 뒤에서 소리를 새로 낼 수도 없으므로, 그때 단추는 앱을 열면서 이어 듣는다.
     */
    static boolean direct() { return alive() && PlaybackService.running(); }

    static long posNow() {
        long p = playing ? pos + (long) ((SystemClock.elapsedRealtime() - at) * rate) : pos;
        return Math.max(0, dur > 0 ? Math.min(p, dur) : p);
    }

    /* ---------------- 화면(JS)에서 온 것 ---------------- */
    static void push(final MainActivity a, final String json) {
        final long t = SystemClock.elapsedRealtime();                // 위치를 잰 때 (그림을 푸는 동안 흐른 시간이 섞이지 않게)
        IO.execute(() -> {
            final JSONObject o;
            try { o = new JSONObject(json); } catch (Exception e) { return; }
            final boolean hasArt = o.has("art");
            final Bitmap big = hasArt ? decode(o.optString("art", ""), ART) : null;
            final Bitmap small = big != null ? square(big, COVER) : null;
            a.main.post(() -> take(a, o, t, hasArt, big, small));
        });
    }

    /** 곡이 바뀌어 새 그림 · 색을 기다리는 중 (HOLD 까지만) */
    private static MainActivity held;
    private static final long HOLD = 400;
    private static final Runnable GIVE_UP = () -> { final MainActivity a = held; held = null; if (a != null && a.web != null) show(a); };

    static void take(MainActivity a, JSONObject o, long t, boolean hasArt, Bitmap big, Bitmap small) {
        if (a.web == null) return;                                   // 그사이 앱이 닫힘
        load(a);
        final String song = title + '\n' + artist, was = song + '\n' + playing + hasTrack + dur;
        read(o);
        at = t;
        if (hasArt || !hasTrack) { art = big; cover = small; artSeq++; saveCover(a.getApplicationContext(), small); }
        if (!was.equals(title + '\n' + artist + '\n' + playing + hasTrack + dur)) save(a);
        // 곡이 바뀌면 제목이 먼저, 그림 · 색은 조금 뒤에 옴 → 잠깐 모아 한 번에: 새 제목이 옛 그림과 섞여 보이지 않고, 알림 · 위젯도 세 번이 아니라 한 번만 그림
        if (o.optBoolean("wait") && PlaybackService.running() && (held != null || !song.equals(title + '\n' + artist))) {
            if (held == null) { held = a; a.main.postDelayed(GIVE_UP, HOLD); }
            return;
        }
        a.main.removeCallbacks(GIVE_UP);
        held = null;
        show(a);
    }
    /** 바뀐 것을 알림 · 잠금 화면 · 작은 창 · 위젯 · 빠른 설정에 */
    private static void show(MainActivity a) {
        PlaybackService.update(a);
        a.onNow();
        Widgets.push(a);
        Tiles.push(a);
    }

    static void read(JSONObject o) {
        hasTrack = o.optBoolean("hasTrack");
        playing = hasTrack && o.optBoolean("playing");
        title = hasTrack ? o.optString("title", "울림") : "";
        artist = o.optString("artist", "");
        album = o.optString("album", "");
        pos = o.optLong("position", 0);
        dur = o.optLong("duration", 0);
        rate = (float) o.optDouble("rate", 1);
        if (!(rate > 0.05f && rate < 8f)) rate = 1f;
        shuffle = o.optBoolean("shuffle", shuffle);
        repeat = o.optString("repeat", repeat);
    }

    static void pushFx(MainActivity a, String json) {
        load(a);
        try { readFx(new JSONObject(json)); } catch (Exception e) { return; }
        prefs(a).edit().putString("fx", json).apply();
        if (held != null) return;                                    // 곧 그림과 함께 그림
        PlaybackService.repaint();
        Widgets.push(a);
        Tiles.push(a);
    }

    static void readFx(JSONObject o) throws Exception {
        fxOn = o.optBoolean("fxOn");
        fx = o.optInt("fx");
        preset = o.optString("preset", "");
        presetName = o.optString("presetName", "");
        JSONArray p = o.optJSONArray("presets");
        if (p != null) {
            ids = new String[p.length()]; names = new String[p.length()];
            for (int k = 0; k < p.length(); k++) { JSONObject x = p.getJSONObject(k); ids[k] = x.optString("id"); names[k] = x.optString("name"); }
        }
        pal = colors(o.optJSONArray("pal"), pal);
        gem = colors(o.optJSONArray("gem"), gem);
        glass = Math.max(0, Math.min(255, o.optInt("glass", 255)));
    }

    private static int[] colors(JSONArray c, int[] old) throws Exception {
        if (c == null || c.length() != old.length) return old;
        final int[] v = new int[old.length];
        for (int k = 0; k < v.length; k++) v[k] = Color.parseColor(c.getString(k));
        return v;
    }

    /** 음장 상태를 한마디로 (빠른 설정 · 위젯) */
    static String fxText() {
        if (!fxOn) return "꺼짐";
        if (!presetName.isEmpty()) return presetName;
        return fx > 0 ? "효과 " + fx + "개" : "원음";
    }

    /* ---------------- 앱이 닫혀 있을 때를 위해 남겨 두기 ---------------- */
    /** 소리가 끝남(앱이 닫힘) → 위젯 · 빠른 설정 · 타이머 알림을 '멈춤'으로 */
    static void closed(Context c) {
        if (hasTrack) save(c);
        pos = posNow(); at = SystemClock.elapsedRealtime(); playing = false; held = null;
        SleepLive.until = 0; SleepLive.songEnd = false; SleepLive.clear(c);
        Widgets.push(c);
        Tiles.push(c);
    }
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("now", Context.MODE_PRIVATE); }
    static File file(Context c) { return new File(c.getFilesDir(), "now.webp"); }

    static void save(Context c) {
        try {
            JSONObject o = new JSONObject();
            o.put("hasTrack", hasTrack); o.put("title", title); o.put("artist", artist); o.put("album", album);
            o.put("position", posNow()); o.put("duration", dur); o.put("shuffle", shuffle); o.put("repeat", repeat);
            prefs(c).edit().putString("song", o.toString()).apply();
        } catch (Exception e) { /* noop */ }
    }
    static void saveCover(final Context c, final Bitmap b) {
        IO.execute(() -> {
            File f = file(c), t = new File(c.getFilesDir(), "now.tmp");
            if (b == null) { f.delete(); return; }
            try (FileOutputStream out = new FileOutputStream(t)) { b.compress(Bitmap.CompressFormat.WEBP, 82, out); } catch (Exception e) { t.delete(); return; }
            if (!t.renameTo(f)) t.delete();
        });
    }

    /** 새로 시작한 프로세스(위젯 · 빠른 설정이 앱 없이 불렀을 때)에서 마지막 상태를 읽음. 소리는 꺼져 있으므로 늘 '멈춤' */
    static void load(Context c) {
        if (loaded) return;
        loaded = true;
        SharedPreferences p = prefs(c);
        try { String s = p.getString("song", null); if (s != null) read(new JSONObject(s)); } catch (Exception e) { /* noop */ }
        try { String s = p.getString("fx", null); if (s != null) readFx(new JSONObject(s)); } catch (Exception e) { /* noop */ }
        playing = false;
        at = SystemClock.elapsedRealtime();
        if (hasTrack) try { cover = BitmapFactory.decodeFile(file(c).getPath()); } catch (Exception e) { cover = null; }
    }

    /* ---------------- 그림 ---------------- */
    /** data URL → 비트맵 (긴 변이 max 를 조금 넘는 정도까지만 풂) */
    static Bitmap decode(String s, int max) {
        if (s == null || s.isEmpty()) return null;
        try {
            int c = s.indexOf(',');
            byte[] b = Base64.decode(c >= 0 ? s.substring(c + 1) : s, Base64.DEFAULT);
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(b, 0, b.length, o);
            int sample = 1;
            while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= max) sample *= 2;
            o = new BitmapFactory.Options();
            o.inSampleSize = sample;
            Bitmap m = BitmapFactory.decodeByteArray(b, 0, b.length, o);
            if (m == null) return null;
            int big = Math.max(m.getWidth(), m.getHeight());
            if (big > max * 5 / 4) m = Bitmap.createScaledBitmap(m, Math.max(1, m.getWidth() * max / big), Math.max(1, m.getHeight() * max / big), true);
            return m;
        } catch (Exception | OutOfMemoryError e) { return null; }
    }
    static Bitmap square(Bitmap b, int n) { return crop(b, n, n, 0); }

    /** 가운데를 w×h 로 잘라 줄이고 모서리를 r 만큼 둥글게 */
    static Bitmap crop(Bitmap b, int w, int h, float r) {
        try {
            Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG | Paint.DITHER_FLAG);
            BitmapShader sh = new BitmapShader(b, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP);
            float k = Math.max(w / (float) b.getWidth(), h / (float) b.getHeight());
            Matrix m = new Matrix();
            m.setScale(k, k);
            m.postTranslate((w - b.getWidth() * k) / 2f, (h - b.getHeight() * k) / 2f);
            sh.setLocalMatrix(m);
            p.setShader(sh);
            new Canvas(out).drawRoundRect(0, 0, w, h, r, r, p);
            return out;
        } catch (Exception | OutOfMemoryError e) { return null; }
    }
}

package kr.ullim.player;

import android.annotation.TargetApi;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Shader;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.SizeF;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 위젯 그리기 (홈 화면 · One UI 9 잠금 화면 · 플립 커버 화면).
 *  - 크기마다 다른 배치: 한 줄 좁게(w_mini) · 한 줄(w_row) · 네모(w_square) · 두 줄(w_panel) · 두 줄 넓게(w_wide) · 크게(w_tall)
 *  - 색은 지금 곡의 앨범 색 (Now.pal). 안드로이드 12+ 는 어두운 · 밝은 화면 색을 함께 넣어 두면 런처가 골라 씀
 *  - 재생 알림이 떠 있는 동안에는 단추가 화면을 열지 않고 바로 듣고(잠금 화면에서도), 닫혀 있으면 앱을 열면서 이어 듣기
 *  - 바뀐 것이 있을 때만 다시 그린다. 진행 막대만 재생 중 · 화면이 켜져 있을 때 10초마다 (시간 글자는 시스템이 흘려보냄)
 */
final class Widgets {
    static final int HOME = 0, LOCK = 1, COVER = 2;
    static final Class<?>[] KIND = {HomeWidget.class, LockWidget.class, CoverWidget.class};
    static final int MAX = 1000;
    static String sig = "";
    static long from;               // 재생 중: 곡이 시작한 시각, 멈춤: 위치
    static int beat;
    static Bitmap round;            // 모서리를 둥글린 앨범 그림 (artSeq 가 바뀔 때 새로)
    static int roundSeq = -1;

    private Widgets() { }

    static int[] ids(Context c, int kind) {
        try { int[] a = AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, KIND[kind])); return a != null ? a : new int[0]; }
        catch (Exception e) { return new int[0]; }
    }

    /** 지금 상태로 (바뀐 것이 있을 때만). 재생 중에는 위치가 저절로 흐르므로, 건너뛰어 1.5초 넘게 어긋났을 때만 바뀐 것으로 침 */
    static void push(Context c) {
        final StringBuilder b = new StringBuilder().append(Now.direct()).append(Now.hasTrack).append(Now.playing).append(Now.title).append('\n').append(Now.artist).append('\n').append(Now.album).append('\n')
                .append(Now.dur).append('/').append(Now.rate).append('/').append(Now.artSeq).append(Now.fxOn).append(Now.fx).append(Now.preset).append(Now.presetName).append(Now.glass);
        for (int p : Now.pal) b.append(p).append(',');
        for (int p : Now.gem) b.append(p).append(',');
        for (String n : Now.names) b.append(n).append(',');
        final String s = b.toString();
        final long t = Now.playing ? Now.at - (long) (Now.pos / Now.rate) : Now.pos;
        if (s.equals(sig) && Math.abs(t - from) < 1500) return;
        sig = s; from = t;
        for (int k = 0; k < KIND.length; k++) for (int id : ids(c, k)) draw(c, id, k);
        PlaybackService p = PlaybackService.inst;
        if (p != null) p.tickWidgets();
    }

    /** 새로 놓았거나 크기를 바꾼 위젯 */
    static void placed(Context c, int[] ids, int kind) {
        Now.load(c);
        for (int id : ids) draw(c, id, kind);
        PlaybackService p = PlaybackService.inst;
        if (p != null) p.tickWidgets();
    }

    static void draw(Context c, int id, int kind) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            Bundle o = m.getAppWidgetOptions(id);
            m.updateAppWidget(id, kind == HOME ? sized(c, o) : kind == LOCK ? lock(c, o) : cover(c));
        } catch (Exception | OutOfMemoryError e) { /* 런처가 막 지운 위젯 등 */ }
    }

    /** 진행 막대만. 크기가 하나인 위젯은 막대만 담은 작은 갱신으로 10초마다, 여러 크기를 담은 위젯은 (작은 갱신이 안 되어) 통째로 30초마다 */
    static void tick(Context c) {
        if (!Now.playing || Now.dur <= 0) return;
        try {
            if (!((PowerManager) c.getSystemService(Context.POWER_SERVICE)).isInteractive()) return;
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            final boolean third = ++beat % 3 == 0;
            for (int k : new int[]{HOME, COVER}) for (int id : ids(c, k)) {
                if (k == HOME) {
                    final List<float[]> l = sizes(m.getAppWidgetOptions(id));
                    boolean bar = false;
                    for (float[] f : l) bar |= hasBar(f[0], f[1]);
                    if (!bar) continue;
                    if (l.size() > 1) { if (third) draw(c, id, k); continue; }
                }
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.w_panel);
                bar(v);
                m.partiallyUpdateAppWidget(id, v);
            }
        } catch (Exception e) { /* noop */ }
    }
    static boolean any(Context c) { return ids(c, HOME).length + ids(c, COVER).length > 0; }

    /* ---------------- 홈 화면 ---------------- */
    static RemoteViews sized(Context c, Bundle o) {
        final List<float[]> l = sizes(o);
        if (l.size() == 1) return home(c, l.get(0)[0], l.get(0)[1]);
        if (Build.VERSION.SDK_INT >= 31) return V31.sized(c, l);
        return new RemoteViews(home(c, l.get(1)[0], l.get(1)[1]), home(c, l.get(0)[0], l.get(0)[1]));       // 가로로 볼 때, 세로로 볼 때
    }
    /** 이 위젯이 보일 수 있는 크기(dp): 안드로이드 12+ 는 런처가 알려 준 그대로, 그 전에는 세로 · 가로 두 가지 */
    static List<float[]> sizes(Bundle o) {
        final List<float[]> out = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 31 && o != null) V31.sizes(o, out);
        if (!out.isEmpty()) return out;
        int w0 = opt(o, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250), w1 = opt(o, AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, w0);
        int h0 = opt(o, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110), h1 = opt(o, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, h0);
        out.add(new float[]{w0, h1});
        if (w0 != w1 || h0 != h1) out.add(new float[]{w1, h0});
        return out;
    }
    @TargetApi(31)
    static final class V31 {
        static void sizes(Bundle o, List<float[]> out) {
            ArrayList<SizeF> l = o.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            if (l == null) return;
            for (SizeF s : l) {
                boolean had = false;
                for (float[] f : out) had |= f[0] == s.getWidth() && f[1] == s.getHeight();
                if (!had && out.size() < 6) out.add(new float[]{s.getWidth(), s.getHeight()});
            }
        }
        static RemoteViews sized(Context c, List<float[]> l) {
            Map<SizeF, RemoteViews> m = new HashMap<>();
            for (float[] f : l) m.put(new SizeF(f[0], f[1]), home(c, f[0], f[1]));
            return new RemoteViews(m);
        }
    }
    static int opt(Bundle o, String k, int d) { int v = o != null ? o.getInt(k, 0) : 0; return v > 0 ? v : d; }

    static int layoutFor(float w, float h) {
        if (h < 104) return w < 225 ? R.layout.w_mini : R.layout.w_row;
        if (w < 225) return R.layout.w_square;
        return h >= 240 ? R.layout.w_tall : w < 440 ? R.layout.w_panel : R.layout.w_wide;
    }

    /** 진행 막대가 들어가는 크기인지 (한 줄짜리와 낮은 두 줄짜리에는 없음) */
    static boolean hasBar(float w, float h) { return h >= 104 && (w < 225 || h >= 142); }

    static RemoteViews home(Context c, float w, float h) {
        final int layout = layoutFor(w, h);
        final RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        base(c, v, layout == R.layout.w_tall ? (w - 50) * 1.7f / 4.7f / 48 : 1);
        if (layout == R.layout.w_mini) v.setViewVisibility(R.id.w_sub, h >= 60 ? View.VISIBLE : View.GONE);
        if (layout == R.layout.w_row) {              // 좁으면 제목이 보이게 단추를 줄임
            v.setViewVisibility(R.id.w_prev, w >= 330 ? View.VISIBLE : View.GONE);
            v.setViewVisibility(R.id.w_next, w >= 270 ? View.VISIBLE : View.GONE);
        }
        if (layout == R.layout.w_square) bar(v);
        if (layout == R.layout.w_panel || layout == R.layout.w_wide) {
            final boolean panel = layout == R.layout.w_panel, bar = hasBar(w, h);      // 낮으면 막대부터 뺌
            v.setViewVisibility(R.id.w_bar, bar ? View.VISIBLE : View.GONE);
            if (bar) bar(v);
            chips(c, v, panel ? w - 28 - 143 : w - 24);
        }
        if (layout == R.layout.w_tall) {
            bar(v); times(v);
            fxButton(c, v);
            boolean chips = h >= 268;
            v.setViewVisibility(R.id.w_chips, chips ? View.VISIBLE : View.GONE);
            if (chips) chips(c, v, w - 32);
            if (Build.VERSION.SDK_INT >= 31) {        // 남는 높이만큼 그림을 크게 (64 ~ 160dp)
                float a = Math.max(64, Math.min(Math.min(160, w * 0.42f), h - (chips ? 178 : 132)));
                v.setViewLayoutWidth(R.id.w_art, a, TypedValue.COMPLEX_UNIT_DIP);
                v.setViewLayoutHeight(R.id.w_art, a, TypedValue.COMPLEX_UNIT_DIP);
            }
        }
        return v;
    }

    /* ---------------- 플립 커버 화면 ---------------- */
    static RemoteViews cover(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.w_cover);
        base(c, v, 138 / 58f); bar(v); times(v); chips(c, v, 352 - 40);
        return v;
    }

    /* ---------------- 잠금 화면 (One UI 9: 1×1 · 2×1, 흰색 한 가지) ---------------- */
    static RemoteViews lock(Context c, Bundle o) {
        final float w = sizes(o).get(0)[0];
        final boolean tiny = w < 100;
        RemoteViews v = new RemoteViews(c.getPackageName(), tiny ? R.layout.w_lock_tiny : R.layout.w_lock_small);
        v.setImageViewResource(R.id.w_glyph, glyph());
        v.setContentDescription(R.id.w_glyph, Now.playing ? "일시정지" : "재생");
        if (!tiny) {
            v.setTextViewText(R.id.w_title, title(c));
            v.setTextViewText(R.id.w_sub, sub(c));
        }
        v.setOnClickPendingIntent(android.R.id.background, Now.hasTrack ? Cmd.of(c, "toggle", null) : Cmd.open(c, "open", "player"));
        return v;
    }

    /* ---------------- 배치마다 같은 것 ---------------- */
    static CharSequence title(Context c) { return Now.hasTrack ? Now.title : c.getString(R.string.app_name); }
    static CharSequence sub(Context c) {
        if (!Now.hasTrack) return c.getString(R.string.w_empty);
        String s = Now.artist.isEmpty() ? Now.album : Now.artist;
        return s.isEmpty() ? (Now.fxOn ? "음장 · " + Now.fxText() : c.getString(R.string.app_name)) : s;
    }

    /** play: 재생 단추의 가로 ÷ 세로 */
    static void base(Context c, RemoteViews v, float play) {
        tint(v, R.id.w_bg, 0);
        v.setInt(R.id.w_bg, "setImageAlpha", Now.glass);
        Bitmap a = art();
        if (a != null) v.setImageViewBitmap(R.id.w_art, a);
        else v.setImageViewResource(R.id.w_art, R.drawable.w_noart);
        v.setTextViewText(R.id.w_title, title(c));
        v.setTextViewText(R.id.w_sub, sub(c));
        ink(v, R.id.w_title, 0xFF15181E, 0xFFFFFFFF);
        ink(v, R.id.w_sub, 0xB015181E, 0xB8FFFFFF);
        PendingIntent open = Cmd.open(c, "open", "player");
        v.setOnClickPendingIntent(android.R.id.background, open);
        v.setOnClickPendingIntent(R.id.w_art, open);
        play(c, v, play);
        button(v, R.id.w_prev, R.id.w_prev_bg, R.id.w_prev_ic, false, Cmd.of(c, "prev", null), "이전 곡");
        button(v, R.id.w_next, R.id.w_next_bg, R.id.w_next_ic, false, Cmd.of(c, "next", null), "다음 곡");
    }
    static void button(RemoteViews v, int id, int bg, int ic, boolean on, PendingIntent p, String label) {
        tint(v, bg, on ? 2 : 1);
        if (on) tint(v, ic, 3); else inkImg(v, ic);
        v.setOnClickPendingIntent(id, p);
        v.setContentDescription(id, label);
    }
    /** 재생 단추: 그라데이션 유리알 위에, 재생 중이면 울림 아이콘 ((•)) · 멈춰 있으면 세모 — 앱 안의 재생 버튼과 같은 모양 */
    static void play(Context c, RemoteViews v, float ratio) {
        v.setImageViewBitmap(R.id.w_play_bg, gem(ratio));
        v.setInt(R.id.w_play_bg, "setColorFilter", 0);                 // 배치 파일의 색(tint)을 끔
        v.setImageViewResource(R.id.w_play_ic, glyph());
        filter(v, R.id.w_play_ic, Now.gem[3], Now.gem[3]);
        v.setOnClickPendingIntent(R.id.w_play, Cmd.of(c, "toggle", null));
        v.setContentDescription(R.id.w_play, Now.playing ? "일시정지" : "재생");
    }
    static int glyph() { return Now.playing ? R.drawable.ic_n_ullim : R.drawable.ic_n_play; }
    private static final Map<Integer, Bitmap> GEM = new HashMap<>();
    private static int[] gemOf;
    /** 재생 단추의 바탕: 양 끝이 둥근 유리알 (ratio 1 = 동그라미). 색 · 모양이 바뀔 때만 새로 그림 */
    static Bitmap gem(float ratio) {
        if (gemOf != Now.gem) { gemOf = Now.gem; GEM.clear(); }
        final int h = 156, w = Math.round(h * Math.max(1, Math.min(4, Math.round(ratio * 10) / 10f)));
        final Bitmap had = GEM.get(w);
        if (had != null) return had;
        if (GEM.size() > 4) GEM.clear();                               // 위젯 크기를 계속 바꿀 때
        final Bitmap b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        final Canvas g = new Canvas(b);
        final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
        final float r = h / 2f;
        p.setShader(new LinearGradient(0, h * .12f, w, h * .88f, new int[]{Now.gem[0], Now.gem[1], Now.gem[2]}, new float[]{0, .52f, 1}, Shader.TileMode.CLAMP));
        g.drawRoundRect(0, 0, w, h, r, r, p);
        p.setShader(new LinearGradient(0, 0, 0, h, new int[]{0x57FFFFFF, 0x0AFFFFFF, 0x00FFFFFF, 0x24FFFFFF}, new float[]{0, .46f, .6f, 1}, Shader.TileMode.CLAMP));      // 위쪽에 맺힌 빛
        g.drawRoundRect(0, 0, w, h, r, r, p);
        p.setShader(new LinearGradient(0, 0, 0, h, new int[]{0xA6FFFFFF, 0x30FFFFFF, 0x4DFFFFFF}, null, Shader.TileMode.CLAMP));                                           // 가장자리
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(3);
        g.drawRoundRect(1.5f, 1.5f, w - 1.5f, h - 1.5f, r - 1.5f, r - 1.5f, p);
        GEM.put(w, b);
        return b;
    }
    static void fxButton(Context c, RemoteViews v) {
        final boolean on = Now.fxOn && (Now.fx > 0 || !Now.preset.isEmpty());
        button(v, R.id.w_fx, R.id.w_fx_bg, R.id.w_fx_ic, on, Cmd.of(c, "fx", null), on ? "음장 끄기" : "음장 켜기");
    }
    static Bitmap art() {
        if (Now.cover == null) { round = null; roundSeq = -1; return null; }
        if (roundSeq != Now.artSeq || round == null) { round = Now.crop(Now.cover, Now.COVER, Now.COVER, Now.COVER * 0.2f); roundSeq = Now.artSeq; }
        return round;
    }

    static void bar(RemoteViews v) {
        final int p = Now.dur > 0 ? (int) (Now.posNow() * MAX / Now.dur) : 0;
        v.setProgressBar(R.id.w_bar, MAX, p, false);
        v.setInt(R.id.w_bar, "setSecondaryProgress", MAX - p);
        if (Build.VERSION.SDK_INT >= 31) {
            v.setColorStateList(R.id.w_bar, "setProgressTintList", ColorStateList.valueOf(Now.pal[6]), ColorStateList.valueOf(Now.pal[2]));
            v.setColorStateList(R.id.w_bar, "setSecondaryProgressTintList", ColorStateList.valueOf(0x2E15181E), ColorStateList.valueOf(0x3DFFFFFF));
        }
    }
    static void times(RemoteViews v) {
        // 재생 중에는 시스템이 시계처럼 흘려보냄(갱신 없음), 멈춰 있으면 글자로. 배속 재생이면 시계가 맞지 않아 숨김
        final boolean run = Now.playing && Math.abs(Now.rate - 1) < 0.01f && Now.dur > 0;
        v.setViewVisibility(R.id.w_time, run ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.w_time2, run ? View.GONE : View.VISIBLE);
        v.setChronometer(R.id.w_time, SystemClock.elapsedRealtime() - Now.posNow(), null, run);
        v.setTextViewText(R.id.w_time2, Now.playing || Now.dur <= 0 ? "" : clock(Now.posNow()));
        v.setTextViewText(R.id.w_dur, Now.dur > 0 ? clock(Now.dur) : "");
        for (int id : new int[]{R.id.w_time, R.id.w_time2, R.id.w_dur}) ink(v, id, 0xB015181E, 0xB8FFFFFF);
    }
    static String clock(long ms) {
        long s = ms / 1000, h = s / 3600;
        return h > 0 ? h + ":" + two(s / 60 % 60) + ":" + two(s % 60) : two(s / 60) + ":" + two(s % 60);
    }
    static String two(long n) { return n < 10 ? "0" + n : String.valueOf(n); }

    /** 음장 프리셋: 너비에 들어가는 만큼만. 지금 쓰는 것이 밀려나면 맨 끝 칸에 넣어 늘 보이게 */
    static void chips(Context c, RemoteViews v, float width) {
        v.removeAllViews(R.id.w_chips);
        final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        final float d = c.getResources().getDisplayMetrics().density;
        p.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 13, c.getResources().getDisplayMetrics()));
        final List<Integer> pick = new ArrayList<>();
        final float[] ws = new float[Now.names.length];
        float used = 0;
        int cur = -1;
        for (int k = 0; k < Now.ids.length; k++) {
            ws[k] = p.measureText(Now.names[k]) / d + 26;
            if (active(k)) cur = k;
        }
        for (int k = 0; k < ws.length && used + ws[k] <= width; k++) { pick.add(k); used += ws[k]; }
        if (cur >= 0 && !pick.contains(cur)) {
            while (pick.size() > 1 && used + ws[cur] > width) used -= ws[pick.remove(pick.size() - 1)];
            pick.add(cur);
        }
        for (int k : pick) {
            final RemoteViews x = new RemoteViews(c.getPackageName(), R.layout.w_chip);
            final boolean on = k == cur;
            x.setTextViewText(R.id.w_chip_t, Now.names[k]);
            tint(x, R.id.w_chip_bg, on ? 2 : 1);
            if (on) ink(x, R.id.w_chip_t, Now.pal[7], Now.pal[3]); else ink(x, R.id.w_chip_t, 0xFF15181E, 0xFFFFFFFF);
            x.setOnClickPendingIntent(R.id.w_chip, Cmd.of(c, "preset", Now.ids[k]));
            x.setContentDescription(R.id.w_chip, "음장 " + Now.names[k] + (on ? " 켜짐" : ""));
            v.addView(R.id.w_chips, x);
        }
    }
    /** 음장을 껐으면 '원음'이 켜진 것으로 보임 */
    static boolean active(int k) { return Now.fxOn ? Now.ids[k].equals(Now.preset) : "off".equals(Now.ids[k]); }

    /* ---------------- 색 ---------------- */
    /** 그림(바탕 · 아이콘)에 색: k = 0 바탕 · 1 단추 · 2 강조 · 3 강조 위 */
    static void tint(RemoteViews v, int id, int k) { filter(v, id, Now.pal[4 + k], Now.pal[k]); }
    static void inkImg(RemoteViews v, int id) { filter(v, id, 0xFF15181E, 0xFFFFFFFF); }
    static void filter(RemoteViews v, int id, int day, int night) {
        if (Build.VERSION.SDK_INT >= 31) v.setColorInt(id, "setColorFilter", day, night);
        else v.setInt(id, "setColorFilter", night);
    }
    static void ink(RemoteViews v, int id, int day, int night) {
        if (Build.VERSION.SDK_INT >= 31) v.setColorInt(id, "setTextColor", day, night);
        else v.setTextColor(id, night);
    }

    /* ---------------- 놓기 · 미리 보기 ---------------- */
    static boolean canPin(Context c) {
        try { return Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(c).isRequestPinAppWidgetSupported(); } catch (Exception e) { return false; }
    }
    static boolean pin(Context c) {
        try {
            if (Build.VERSION.SDK_INT < 26 || !canPin(c)) return false;
            Bundle b = new Bundle();
            b.putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, home(c, 340, 160));
            return AppWidgetManager.getInstance(c).requestPinAppWidget(new ComponentName(c, HomeWidget.class), b, null);
        } catch (Exception e) { return false; }
    }
    /** 안드로이드 15+: 위젯을 고르는 화면에 지금 듣는 곡 · 색 그대로의 미리 보기 (하루에 한 번) */
    static void preview(Context c) {
        final long day = System.currentTimeMillis() / 86400000L;
        if (Build.VERSION.SDK_INT < 35 || !Now.hasTrack || Now.prefs(c).getLong("preview", 0) == day) return;
        Now.prefs(c).edit().putLong("preview", day).apply();
        V35.preview(c);
    }
    @TargetApi(35)
    static final class V35 {
        static void preview(Context c) {
            try {
                AppWidgetManager m = AppWidgetManager.getInstance(c);
                m.setWidgetPreview(new ComponentName(c, HomeWidget.class), AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN | AppWidgetProviderInfo.WIDGET_CATEGORY_KEYGUARD, home(c, 340, 160));
            } catch (Exception e) { /* 너무 자주 부름 등 */ }
        }
    }
}

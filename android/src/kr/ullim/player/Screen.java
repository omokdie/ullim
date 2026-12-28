package kr.ullim.player;

import android.annotation.TargetApi;
import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.HandoffActivityData;
import android.app.HandoffActivityParams;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Rect;
import android.graphics.drawable.Icon;
import android.media.MediaRouter2;
import android.net.Uri;
import android.os.Build;
import android.os.PersistableBundle;
import android.os.SystemClock;
import android.util.Rational;
import android.view.HapticFeedbackConstants;
import android.view.KeyEvent;
import android.view.KeyboardShortcutGroup;
import android.view.KeyboardShortcutInfo;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.view.animation.PathInterpolator;
import android.widget.FrameLayout;
import android.window.BackEvent;
import android.window.OnBackAnimationCallback;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.window.SplashScreenView;
import android.window.SystemOnBackInvokedCallbacks;

import org.json.JSONObject;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;

/**
 * 안드로이드 화면과 맞물리는 것들 — 판마다 되는 것만 씀.
 * 새 판의 기능은 V26 · V30 … V37 안에 따로 모아 둠: 옛 휴대폰에서는 그 묶음을 아예 읽지 않아 문제가 없다.
 */
final class Screen {
    final MainActivity a;
    final FrameLayout root;                    // 화면 전체 (그 안에 WebView)
    String insets = "{\"t\":0,\"r\":0,\"b\":0,\"l\":0}";
    boolean keyboard;                          // 자판이 올라와 있음
    // 뒤로 가기
    Object backCb;                             // 걸어 둔 콜백 (안드로이드 13+)
    boolean backWanted;                        // 앱 안에서 뒤로 갈 곳이 있음
    private Object homeCb;                     // 시스템의 '홈으로 보내기'(36+)
    // 떠 있는 작은 창
    boolean pipAuto, inPip;
    // 이어 듣기 (안드로이드 17)
    boolean handoff = true;
    long bornAt = SystemClock.elapsedRealtime();
    // 지금 화면 설정 (바뀌면 onConfig)
    private int dpi;
    private boolean night;
    private Nudge nudged;                      // 웹뷰가 폭을 다시 재게 하는 중
    private int turn;                          // 배율이 바뀐 횟수 (앞의 확인은 그만둠)

    Screen(MainActivity activity) {
        a = activity;
        final Configuration c = a.getResources().getConfiguration();
        dpi = c.densityDpi; night = isNight(c);
        root = new FrameLayout(a);
        final Window w = a.getWindow();
        if (Build.VERSION.SDK_INT >= 30) V30.edge(this, w);
        else { w.setStatusBarColor(0xFF171A1F); w.setNavigationBarColor(0xFF171A1F); }
        if (Build.VERSION.SDK_INT >= 31) V31.splash(this);
    }
    void attach() {
        backState(false);
        Fold.watch(this);
    }

    /* ---------------- 색 · 가장자리 ---------------- */
    void bars(String hex, boolean light) {
        int c;
        try { c = Color.parseColor(hex.trim()); } catch (Exception e) { return; }
        root.setBackgroundColor(c);                      // 화면이 커지거나 돌 때 잠깐 비치는 바탕
        final Window w = a.getWindow();
        if (Build.VERSION.SDK_INT >= 30) { V30.bars(w, light); return; }
        w.setStatusBarColor(c);
        w.setNavigationBarColor(c);
        View d = w.getDecorView();
        int f = d.getSystemUiVisibility();
        if (light) f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR; else f &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= 26) {
            if (light) f |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR; else f &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        d.setSystemUiVisibility(f);
    }

    /** 가장자리(상태 표시줄 · 손짓 막대 · 카메라 구멍 · 창 제목줄)와 자판 → CSS px 로 화면에 */
    void onInsets(int l, int t, int r, int b, int ime) {
        final boolean kb = ime > b;
        final FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) a.web.getLayoutParams();
        final int bottom = kb ? ime : 0;
        if (p.bottomMargin != bottom) { p.bottomMargin = bottom; a.web.setLayoutParams(p); }
        final float d = a.getResources().getDisplayMetrics().density;
        final String s = String.format(Locale.US, "{\"t\":%.1f,\"r\":%.1f,\"b\":%.1f,\"l\":%.1f,\"kb\":%b}", t / d, r / d, kb ? 0 : b / d, l / d, kb);
        if (s.equals(insets)) return;
        insets = s; keyboard = kb;
        a.js("window.__ullimInsets && window.__ullimInsets(" + s + ")");
    }

    /* ---------------- 설정이 바뀜: 밝은 · 어두운 화면, 화면 배율 ---------------- */
    static boolean isNight(Configuration c) { return (c.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES; }
    void onConfig(Configuration c) {
        final boolean n = isNight(c);
        if (n != night) { night = n; if (Build.VERSION.SDK_INT >= 29) a.js("window.__ullimNight && window.__ullimNight(" + n + ")"); }
        if (c.densityDpi != dpi) {
            dpi = c.densityDpi;
            root.requestApplyInsets();
            final int k = ++turn;
            a.main.postDelayed(this::nudge, 60);          // 거의 늘 어긋나므로 우선 한 번
            for (int t : new int[]{400, 1000, 2000, 3500, 6000}) a.main.postDelayed(() -> { if (k == turn) refit(); }, t);
        }
    }
    /** 화면 밀도가 바뀌면(설정의 화면 크기 · 다른 디스플레이로 옮긴 창 · 접었다 펴기) 웹뷰가 폭을 옛 밀도로 잰 채 남아 오른쪽 · 아래가 잘리거나 빔.
        크기를 1px 줄였다 되돌리면 다시 잼. 웹뷰가 새 밀도를 아는 때는 휴대폰마다 달라, 몇 초 동안 몇 번 확인해 아직 어긋나 있으면 다시 */
    private void refit() {
        final View w = a.web;
        if (w == null || nudged != null) return;
        a.web.evaluateJavascript("innerWidth", v -> {
            if (a.web != w) return;
            try { if (Math.abs(Float.parseFloat(v) - w.getWidth() / a.getResources().getDisplayMetrics().density) >= 1.5f) nudge(); } catch (Exception e) { /* 화면이 바뀌는 중 */ }
        });
    }
    private void nudge() { if (a.web != null && nudged == null) nudged = new Nudge(a.web); }
    /** 1px 줄인 폭으로 정말 배치된 뒤에 되돌림 (한 장면 안에서 되돌리면 바뀐 것이 없는 셈) */
    private final class Nudge implements View.OnLayoutChangeListener, Runnable {
        final View w;
        Nudge(View v) {
            w = v;
            w.addOnLayoutChangeListener(this);
            a.main.postDelayed(this, 900);               // 배치가 일어나지 않아도(화면이 가려짐) 줄인 채로 남지 않게
            side(1);
        }
        @Override public void onLayoutChange(View x, int l, int t, int r, int b, int l0, int t0, int r0, int b0) {
            if (r - l == r0 - l0) return;
            a.main.removeCallbacks(this);
            a.main.postDelayed(this, 50);
        }
        @Override public void run() {
            w.removeOnLayoutChangeListener(this);
            nudged = null;
            side(0);
        }
    }
    private void side(int px) {
        if (a.web == null) return;
        final FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) a.web.getLayoutParams();
        p.rightMargin = px; a.web.setLayoutParams(p);
    }

    /* ---------------- 뒤로 가기 ---------------- */
    /** 처음 화면에서의 뒤로 가기는 앱을 끝내지 않고 홈으로 보내야 소리가 이어진다. 시스템이 스스로 그렇게 해 주는 것은 홈 화면의 아이콘으로 연 때뿐이라
        (위젯 · 알림 · 빠른 설정 · 설치 직후의 [열기] 로 열면 앱을 끝내 버림) 늘 우리가 받는다. 36 부터는 시스템의 '홈으로 보내기'를 걸어 홈이 비치는 미리 보기까지 나옴 */
    void backState(boolean can) {
        backWanted = can;
        if (Build.VERSION.SDK_INT < 33) return;          // 그 전 판은 onBackPressed
        // 한 번 받아 계속 쥐고 있어야 함: 시스템은 약하게만 잡고 있어, 놓친 뒤 다시 달라고 하면 null 을 줌
        if (Build.VERSION.SDK_INT >= 36 && homeCb == null) homeCb = V36.home(a);
        final boolean home = !can && homeCb != null;
        if (backCb != null) { if (home == (backCb == homeCb)) return; V33.unregister(a, backCb); }
        backCb = home ? homeCb : Build.VERSION.SDK_INT >= 34 ? V34.back(this) : V33.back(this);
        V33.register(a, backCb);
    }
    /** 앱 안에서 뒤로 — 갈 곳이 없으면 앱을 뒤로 보냄 (소리는 이어짐) */
    void back() {
        if (a.web == null) return;
        a.web.evaluateJavascript("window.__ullimBack ? window.__ullimBack() : false", v -> { if (!"true".equals(v)) a.moveTaskToBack(true); });
    }

    /* ---------------- 떠 있는 작은 창 ---------------- */
    boolean pipAble() { return Build.VERSION.SDK_INT >= 26 && a.getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE); }
    void pip(String mode) {
        if (!pipAble()) return;
        if ("enter".equals(mode)) { V26.enter(this); return; }
        pipAuto = "auto".equals(mode);
        V26.update(this);
    }
    void pipState(boolean on) {
        if (inPip == on) return;
        inPip = on;
        a.js("window.__ullimPip && window.__ullimPip(" + on + ")");
    }
    /** 시스템이 알려 준 참 상태: 되돌리기는 더 기다리지 않음 (느린 기기에서는 알려 준 뒤에도 몇 초 있다가 화면이 줄어들어, 그사이 되돌리면 작은 창에 앱 화면이 그대로 남음) */
    void pipIs(boolean on) { a.main.removeCallbacks(pipBack); pipState(on); }
    /** 작은 창으로 줄어들기 시작함: 시스템은 다 줄어든 뒤에야 알려 주므로(그동안 앱 화면이 비침) 지금 작은 창 모습으로. 끝내 줄지 않았으면 되돌림 */
    private void pipSoon() {
        final int w = root.getWidth();
        pipState(true);
        a.main.removeCallbacks(pipBack);
        pipBack = () -> { if (inPip && root.getWidth() == w && !a.isInPictureInPictureMode()) pipState(false); };
        a.main.postDelayed(pipBack, 4000);
    }
    private Runnable pipBack = () -> { };
    /** 재생 · 멈춤이 바뀌면 작은 창의 단추도 */
    void onNow() {
        if (pipAble() && (inPip || pipAuto)) V26.update(this);
        if (Build.VERSION.SDK_INT >= 37) V37.handoff(this);
    }

    /* ---------------- 화면 주사율 ---------------- */
    /** 'fast': 화면이 움직이는 동안(가장 높은 주사율) · 'calm': 잠잠함(시스템에 맡겨 낮춤) */
    void pace(String p) { if (Build.VERSION.SDK_INT >= 35 && a.web != null) V35.pace(a.web, "fast".equals(p)); }

    /* ---------------- 진동 ---------------- */
    void haptic(String kind) {
        if (a.web == null) return;
        try { a.web.performHapticFeedback(hapticOf(kind)); } catch (Exception e) { /* noop */ }
    }
    static int hapticOf(String kind) {
        final int v = Build.VERSION.SDK_INT;
        switch (kind == null ? "" : kind) {
            case "tick": return v >= 34 ? HapticFeedbackConstants.SEGMENT_FREQUENT_TICK : HapticFeedbackConstants.CLOCK_TICK;
            case "on": return v >= 34 ? HapticFeedbackConstants.TOGGLE_ON : v >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
            case "off": return v >= 34 ? HapticFeedbackConstants.TOGGLE_OFF : HapticFeedbackConstants.CLOCK_TICK;
            case "drag": return v >= 34 ? HapticFeedbackConstants.DRAG_START : HapticFeedbackConstants.LONG_PRESS;
            case "edge": return v >= 34 ? HapticFeedbackConstants.GESTURE_THRESHOLD_ACTIVATE : v >= 30 ? HapticFeedbackConstants.GESTURE_START : HapticFeedbackConstants.VIRTUAL_KEY;
            case "ok": return v >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.VIRTUAL_KEY;
            case "no": return v >= 30 ? HapticFeedbackConstants.REJECT : HapticFeedbackConstants.LONG_PRESS;
            default: return HapticFeedbackConstants.LONG_PRESS;
        }
    }

    /* ---------------- 시스템 색 · 출력 전환 창 ---------------- */
    /** 배경 화면에서 뽑은 색 (안드로이드 12+, One UI 는 '컬러 팔레트') */
    String palette() {
        if (Build.VERSION.SDK_INT < 31) return "";
        try { return String.format("#%06x", 0xFFFFFF & a.getColor(android.R.color.system_accent1_500)); } catch (Exception e) { return ""; }
    }
    /** 소리를 어디로 낼지 고르는 시스템 창 (블루투스 · 스마트싱스 · 캐스트) */
    boolean outputs() {
        if (Build.VERSION.SDK_INT >= 34) { try { if (MediaRouter2.getInstance(a).showSystemOutputSwitcher()) return true; } catch (Exception e) { /* 다음 방법 */ } }
        if (Build.VERSION.SDK_INT >= 31) {                // AndroidX 와 같은 방법: 시스템 화면(SystemUI)이 받는 방송이 있으면
            Intent i = new Intent("com.android.systemui.action.LAUNCH_MEDIA_OUTPUT_DIALOG").setPackage("com.android.systemui").putExtra("package_name", a.getPackageName());
            try { for (ResolveInfo r : a.getPackageManager().queryBroadcastReceivers(i, 0)) if (r.activityInfo != null) { a.sendBroadcast(i); return true; } } catch (Exception e) { /* noop */ }
        }
        if (Build.VERSION.SDK_INT == 29 || Build.VERSION.SDK_INT == 30) {
            Intent i = new Intent("com.android.settings.panel.action.MEDIA_OUTPUT").putExtra("com.android.settings.panel.extra.PACKAGE_NAME", a.getPackageName());
            try { a.startActivity(i); return true; } catch (Exception e) { /* noop */ }
        }
        return false;
    }

    /* ---------------- 이 기기에서 되는 것 (설정 화면 · web/js/app.js sysGroup) ---------------- */
    /** One UI 판 (예: 9.0 → 900, 8.5 → 805 — 시스템 값은 '큰 수 × 10000 + 작은 수 × 100 + 90000'). 삼성 휴대폰이 아니면 0 */
    static int oneUi() {
        try { int v = Build.VERSION.class.getDeclaredField("SEM_PLATFORM_INT").getInt(null) - 90000; return v > 0 ? v / 100 : 0; } catch (Throwable e) { return 0; }
    }
    static boolean flip() { return "samsung".equalsIgnoreCase(Build.MANUFACTURER) && Build.MODEL != null && Build.MODEL.toUpperCase(Locale.ROOT).startsWith("SM-F7"); }
    String sys() {
        final int v = Build.VERSION.SDK_INT, one = oneUi();
        JSONObject o = new JSONObject();
        try {
            o.put("sdk", v);
            if (v >= 29) o.put("night", isNight(a.getResources().getConfiguration()));
            o.put("oneui", one / 100 + one % 100 / 10.0);
            o.put("name", one > 0 ? "One UI " + one / 100 + (one % 100 > 0 ? "." + one % 100 : "") + " · 안드로이드 " + Build.VERSION.RELEASE : "안드로이드 " + Build.VERSION.RELEASE);
            o.put("live", SleepLive.state(a));
            o.put("promoted", SleepLive.promotes(a));
            o.put("pip", pipAble());
            o.put("widgets", Widgets.canPin(a));
            o.put("lockWidget", one >= 900);
            o.put("coverWidget", flip());
            o.put("tiles", v >= 33);
            o.put("card", v >= 33 ? PlaybackService.canOwn(a) ? "ok" : "blocked" : "");
            o.put("handoff", v >= 37);
            o.put("haptic", true);
            o.put("eyeDropper", v >= 37 && eyeDropper().resolveActivity(a.getPackageManager()) != null);
        } catch (Exception e) { /* 일부만 */ }
        return o.toString();
    }
    boolean act(String what, String arg) {
        switch (what) {
            case "pinWidget": return Widgets.pin(a);
            case "addTile": return Tiles.add(a, arg);
            case "liveSettings": return Build.VERSION.SDK_INT >= 26 && V26.notificationSettings(a);
            default: return false;
        }
    }
    static Intent eyeDropper() { return new Intent("android.intent.action.OPEN_EYE_DROPPER"); }      // 안드로이드 17 의 시스템 스포이트

    /* ================================================================ 판별 묶음 */
    @TargetApi(25)
    static final class V25 {
        /** 앱 아이콘을 길게 누르면 나오는 메뉴. (고정 메뉴(XML)는 누를 때 시스템이 앱을 새로 시작시켜 소리가 끊기므로 코드로 등록). 뒤 스레드에서 부름 */
        static void shortcuts(Context c) {
            try {
                c.getSystemService(ShortcutManager.class).setDynamicShortcuts(Arrays.asList(
                        one(c, 0, "resume", null, "이어서 듣기", R.mipmap.ic_s_resume, R.drawable.ic_s_resume_fg),
                        one(c, 1, "shuffleAll", null, "모든 곡 섞어 듣기", R.mipmap.ic_s_shuffle, R.drawable.ic_s_shuffle_fg),
                        one(c, 2, "open", "recent", "최근에 들은 곡", R.mipmap.ic_s_recent, R.drawable.ic_s_recent_fg),
                        one(c, 3, "open", "fx", "음장", R.mipmap.ic_s_fx, R.drawable.ic_s_fx_fg)));
            } catch (Exception e) { /* noop */ }
        }
        /** round: 모양을 폰에 맞춰 오려 주는 아이콘 (안드로이드 8+) */
        static ShortcutInfo one(Context c, int rank, String cmd, String arg, String label, int round, int plain) {
            return new ShortcutInfo.Builder(c, cmd + (arg != null ? "-" + arg : "")).setShortLabel(label).setLongLabel(label).setRank(rank)
                    .setIcon(Icon.createWithResource(c, Build.VERSION.SDK_INT >= 26 ? round : plain)).setIntent(Cmd.openIntent(c, cmd, arg)).build();
        }
    }

    @TargetApi(26)
    static final class V26 {
        static final Rational RATIO = new Rational(2, 1);
        static PictureInPictureParams params(Screen s) {
            final PictureInPictureParams.Builder b = new PictureInPictureParams.Builder().setAspectRatio(RATIO);
            final RemoteAction play = act(s.a, Widgets.glyph(), Now.playing ? "일시정지" : "재생", "toggle");
            final List<RemoteAction> l = Arrays.asList(act(s.a, R.drawable.ic_n_prev, "이전 곡", "prev"), play, act(s.a, R.drawable.ic_n_next, "다음 곡", "next"));
            if (Build.VERSION.SDK_INT < 37 || !V37.actions(b, l, play)) b.setActions(l);
            if (Build.VERSION.SDK_INT >= 31) V31.pip(s, b);
            if (Build.VERSION.SDK_INT >= 33) V33.pip(b);
            return b.build();
        }
        static RemoteAction act(Context c, int icon, String label, String cmd) { return new RemoteAction(Icon.createWithResource(c, icon), label, label, Cmd.here(c, cmd, null)); }
        static void enter(Screen s) {
            try { if (s.a.enterPictureInPictureMode(params(s))) s.pipSoon(); else s.a.js("window.__ullimPipFail && window.__ullimPipFail()"); }
            catch (Exception e) { s.a.js("window.__ullimPipFail && window.__ullimPipFail()"); }      // 설정에서 작은 창을 막아 둠
        }
        static void update(Screen s) { try { s.a.setPictureInPictureParams(params(s)); } catch (Exception e) { /* noop */ } }
        static boolean notificationSettings(Context c) {
            if (Build.VERSION.SDK_INT >= 36) {
                try { c.startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, c.getPackageName())); return true; }
                catch (Exception e) { /* 이 화면이 없는 휴대폰 → 앱 알림 설정으로 */ }
            }
            try { c.startActivity(new Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, c.getPackageName())); return true; }
            catch (Exception e) { return false; }
        }
    }

    @TargetApi(30)
    static final class V30 {
        static void edge(final Screen s, Window w) {
            w.setDecorFitsSystemWindows(false);
            w.setStatusBarColor(Color.TRANSPARENT);
            w.setNavigationBarColor(Color.TRANSPARENT);
            w.setStatusBarContrastEnforced(false);
            w.setNavigationBarContrastEnforced(false);
            WindowManager.LayoutParams p = w.getAttributes();
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            w.setAttributes(p);
            s.root.setOnApplyWindowInsetsListener((v, i) -> apply(s, i));
        }
        static WindowInsets apply(Screen s, WindowInsets i) {
            final int bars = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout(), ime = WindowInsets.Type.ime();
            final Insets b = i.getInsets(bars), k = i.getInsets(ime);
            if (s.a.web != null) s.onInsets(b.left, b.top, b.right, b.bottom, i.isVisible(ime) ? k.bottom : 0);
            // WebView 에는 '가장자리 없음'으로 넘김: 웹뷰가 스스로 자리를 비우는 판과 그렇지 않은 판이 섞여 있어 두 번 비우지 않게
            return new WindowInsets.Builder(i).setInsets(WindowInsets.Type.statusBars(), Insets.NONE).setInsets(WindowInsets.Type.navigationBars(), Insets.NONE)
                    .setInsets(WindowInsets.Type.captionBar(), Insets.NONE).setInsets(WindowInsets.Type.displayCutout(), Insets.NONE).setDisplayCutout(null)
                    .setInsets(ime, Insets.NONE).build();
        }
        static void bars(Window w, boolean light) {
            WindowInsetsController c = w.getDecorView().getWindowInsetsController();       // Window.getInsetsController() 는 화면을 넣기 전이면 죽음
            if (c == null) return;
            int m = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            int v = light ? m : 0;
            if (Build.VERSION.SDK_INT >= 35) {        // 창 모드(덱스 · 태블릿 · 폴드)의 제목줄도 화면 색 그대로
                m |= WindowInsetsController.APPEARANCE_TRANSPARENT_CAPTION_BAR_BACKGROUND | WindowInsetsController.APPEARANCE_LIGHT_CAPTION_BARS;
                v |= WindowInsetsController.APPEARANCE_TRANSPARENT_CAPTION_BAR_BACKGROUND | (light ? WindowInsetsController.APPEARANCE_LIGHT_CAPTION_BARS : 0);
            }
            c.setSystemBarsAppearance(v, m);
        }
    }

    @TargetApi(31)
    static final class V31 {
        /** 켜는 화면: 앱이 다 그려질 때까지(길어도 1.5초) 두었다가 부드럽게 걷힘 → 빈 화면이 번쩍이지 않음 */
        static void splash(final Screen s) {
            final ViewTreeObserver.OnPreDrawListener hold = new ViewTreeObserver.OnPreDrawListener() {
                @Override public boolean onPreDraw() {
                    if (!s.a.pageReady && SystemClock.elapsedRealtime() - s.bornAt < 1500) return false;
                    s.root.getViewTreeObserver().removeOnPreDrawListener(this);
                    return true;
                }
            };
            s.root.getViewTreeObserver().addOnPreDrawListener(hold);
            s.a.getSplashScreen().setOnExitAnimationListener(V31::leave);
        }
        static void leave(final SplashScreenView v) {
            if (!ValueAnimator.areAnimatorsEnabled()) { v.remove(); return; }
            final View icon = v.getIconView();
            final PathInterpolator out = new PathInterpolator(0.3f, 0f, 0.2f, 1f);
            if (icon != null) icon.animate().scaleX(1.25f).scaleY(1.25f).alpha(0f).setDuration(240).setInterpolator(out).start();
            v.animate().alpha(0f).setStartDelay(40).setDuration(260).setInterpolator(out).setListener(new AnimatorListenerAdapter() {
                @Override public void onAnimationEnd(Animator x) { v.remove(); }
            }).start();
        }
        static void pip(Screen s, PictureInPictureParams.Builder b) {
            b.setAutoEnterEnabled(s.pipAuto && Now.playing).setSeamlessResizeEnabled(false);
            // 줄어들 자리 = 화면 맨 위의 2:1 (app.css .pip.grow). 작은 창인 동안에는 고치지 않음: 다시 커질 때도 큰 화면에서의 자리로 씀
            if (s.a.web != null && !s.inPip) { Rect r = new Rect(); if (s.a.web.getGlobalVisibleRect(r) && r.width() > 0) { r.bottom = r.top + Math.min(r.height(), r.width() / 2); b.setSourceRectHint(r); } }
        }
    }

    @TargetApi(33)
    static final class V33 {
        static Object back(final Screen s) { return (OnBackInvokedCallback) s::back; }
        static void register(Activity a, Object cb) { a.getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, (OnBackInvokedCallback) cb); }
        static void unregister(Activity a, Object cb) { a.getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) cb); }
        static void pip(PictureInPictureParams.Builder b) { b.setTitle(Now.hasTrack ? Now.title : "울림"); if (!Now.artist.isEmpty()) b.setSubtitle(Now.artist); }
    }

    @TargetApi(34)
    static final class V34 {
        /** 뒤로 가기 미리 보기: 손가락을 따라 맨 위의 것이 물러남 (web/js/app.js __ullimBackStart …) */
        static Object back(final Screen s) {
            return new OnBackAnimationCallback() {
                boolean busy;                 // 화면이 앞선 값을 그리는 동안은 건너뜀 (120Hz 로 쏟아져도 밀리지 않게)
                float next = -1;
                @Override public void onBackStarted(BackEvent e) { if (s.backWanted) s.a.js("window.__ullimBackStart && window.__ullimBackStart()"); }
                @Override public void onBackProgressed(BackEvent e) { if (s.backWanted) send(e.getProgress()); }
                @Override public void onBackCancelled() { next = -1; s.a.js("window.__ullimBackCancel && window.__ullimBackCancel()"); }
                @Override public void onBackInvoked() { next = -1; s.back(); }
                void send(float p) {
                    if (s.a.web == null) return;
                    if (busy) { next = p; return; }
                    busy = true;
                    s.a.web.evaluateJavascript(String.format(Locale.US, "window.__ullimBackProgress(%.4f)", p), v -> { busy = false; if (next >= 0) { float n = next; next = -1; send(n); } });
                }
            };
        }
    }

    @TargetApi(35)
    static final class V35 {
        static void pace(View v, boolean fast) { v.setRequestedFrameRate(fast ? View.REQUESTED_FRAME_RATE_CATEGORY_HIGH : View.REQUESTED_FRAME_RATE_CATEGORY_NO_PREFERENCE); }
    }

    @TargetApi(36)
    static final class V36 {
        static Object home(Activity a) { return SystemOnBackInvokedCallbacks.moveTaskToBackCallback(a); }
    }

    /** 안드로이드 17: 다른 기기에서 이어 하기 (Continue On) */
    @TargetApi(37)
    static final class V37 {
        static final String K = "handoff";
        static boolean last;
        /** 17 QPR2(37.2)의 새 작은 창 메뉴: 재생 단추를 가운데에 크게. 빌드는 37.0 으로 하므로 이름으로 찾아 부름 */
        static boolean actions(PictureInPictureParams.Builder b, List<RemoteAction> l, RemoteAction main) {
            if (Build.VERSION.SDK_INT_FULL < 3700002) return false;
            try { PictureInPictureParams.Builder.class.getMethod("setActions", List.class, RemoteAction.class).invoke(b, l, main); return true; } catch (Exception e) { return false; }
        }
        static void handoff(Screen s) {
            final boolean want = s.handoff && Now.hasTrack;
            if (want == last && s.a.isHandoffEnabled() == want) return;
            last = want;
            try { s.a.setHandoffEnabled(want, new HandoffActivityParams.Builder().setAllowHandoffWithoutPackageInstalled(false).build()); } catch (Exception e) { /* 지원하지 않는 기기 */ }
        }
        static HandoffActivityData data(MainActivity a) {
            final PersistableBundle b = new PersistableBundle();
            try {
                b.putString(K, new JSONObject().put("title", Now.title).put("artist", Now.artist).put("album", Now.album)
                        .put("pos", Now.posNow()).put("dur", Now.dur).put("playing", Now.playing).put("preset", Now.preset).toString());
            } catch (Exception e) { /* 빈 채로 */ }
            return new HandoffActivityData.Builder(new ComponentName(a, MainActivity.class)).setExtras(b).setFallbackUri(Uri.parse("https://github.com/omokdie/ullim/releases/latest")).build();
        }
    }

    /** 키보드를 연결했을 때 시스템이 보여 주는 단축키 목록 */
    static void keys(List<KeyboardShortcutGroup> out) {
        List<KeyboardShortcutInfo> l = new ArrayList<>();
        l.add(new KeyboardShortcutInfo("재생 · 일시정지", KeyEvent.KEYCODE_SPACE, 0));
        l.add(new KeyboardShortcutInfo("다음 곡", KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.META_CTRL_ON));
        l.add(new KeyboardShortcutInfo("이전 곡", KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.META_CTRL_ON));
        l.add(new KeyboardShortcutInfo("5초 뒤로 · 앞으로", KeyEvent.KEYCODE_DPAD_RIGHT, 0));
        l.add(new KeyboardShortcutInfo("찾기", KeyEvent.KEYCODE_F, KeyEvent.META_CTRL_ON));
        l.add(new KeyboardShortcutInfo("가사", KeyEvent.KEYCODE_L, KeyEvent.META_CTRL_ON));
        l.add(new KeyboardShortcutInfo("파일 추가", KeyEvent.KEYCODE_O, KeyEvent.META_CTRL_ON));
        out.add(new KeyboardShortcutGroup("울림", l));
    }

    /**
     * 접는 폰의 접힌 모양: 반쯤 접어 세우면 화면에 알려 재생 화면을 위아래로 나눔.
     * 휴대폰에 들어 있는 androidx.window.extensions 를 이름으로 찾아 씀 (없는 휴대폰에서는 아무 일도 없음)
     */
    static final class Fold {
        static void watch(final Screen s) {
            if (Build.VERSION.SDK_INT < 30) return;
            try {
                Object ext = Class.forName("androidx.window.extensions.WindowExtensionsProvider").getMethod("getWindowExtensions").invoke(null);
                Object comp = ext.getClass().getMethod("getWindowLayoutComponent").invoke(ext);
                if (comp == null) return;
                Class<?> k = Class.forName("androidx.window.extensions.layout.WindowLayoutComponent");
                Consumer<Object> on = info -> s.a.main.post(() -> changed(s, info));
                k.getMethod("addWindowLayoutInfoListener", Activity.class, Consumer.class).invoke(comp, s.a, on);
                s.unfold = () -> { try { k.getMethod("removeWindowLayoutInfoListener", Consumer.class).invoke(comp, on); } catch (Throwable e) { /* noop */ } };
            } catch (Throwable e) { /* 접는 폰이 아니거나 이 라이브러리가 없음 */ }
        }
        static void changed(Screen s, Object info) {
            String j = "null";
            try {
                for (Object f : (List<?>) call(info, "getDisplayFeatures")) {
                    if (!f.getClass().getName().contains("Folding")) continue;
                    Rect r = (Rect) call(f, "getBounds");
                    int state = (Integer) call(f, "getState");               // 1 = 평평함, 2 = 반쯤 접힘
                    float d = s.a.getResources().getDisplayMetrics().density;
                    boolean vertical = r.height() > r.width();
                    j = String.format(Locale.US, "{\"half\":%b,\"vertical\":%b,\"x\":%.1f,\"y\":%.1f}", state == 2, vertical, r.centerX() / d, r.centerY() / d);
                }
            } catch (Throwable e) { return; }
            s.a.js("window.__ullimFold && window.__ullimFold(" + j + ")");
        }
        static Object call(Object o, String m) throws Exception { Method x = o.getClass().getMethod(m); return x.invoke(o); }
    }
    Runnable unfold;

    void release() {
        if (unfold != null) { unfold.run(); unfold = null; }
        if (Build.VERSION.SDK_INT >= 33 && backCb != null) { V33.unregister(a, backCb); backCb = null; }
    }
}

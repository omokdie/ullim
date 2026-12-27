package kr.ullim.player;

import android.annotation.TargetApi;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.text.format.DateFormat;

import org.json.JSONObject;

import java.time.Instant;
import java.util.Date;

/**
 * 수면 타이머의 남은 시간.
 *  - 안드로이드 16+: 실시간 정보(Live Update) — 상태 표시줄의 알약 · 잠금 화면 · 알림창 맨 위, One UI 에서는 나우 바
 *  - 안드로이드 17+: 숫자 카드 모양(MetricStyle)으로 '남은 시간'과 '멈추는 때'를 크게
 *  - 그 전 판: 남은 시간이 흐르는 보통 알림
 * 숫자는 시스템이 흘려보내므로 앱은 타이머를 바꿀 때만 일한다. 사용자가 밀어서 치우면 새 타이머를 켤 때까지 다시 띄우지 않음.
 */
final class SleepLive {
    static final String CH = "sleep";
    static final int ID = 8;
    static final int MORE = 15;
    static boolean on = true;                 // 설정 '수면 타이머를 실시간 정보로'
    static long until;                        // 멈추는 시각 (currentTimeMillis), 0 = 없음
    static boolean songEnd, hidden;
    static String shown = "";                 // 지금 떠 있는 것 (같으면 다시 띄우지 않음)
    static long shownAt;

    private SleepLive() { }

    /** 화면(JS)에서: { at: 멈추는 시각 } · { end: true } 이 곡이 끝나면 · {} 끔 */
    static void set(MainActivity a, String json) {
        long t = 0; boolean e = false;
        try { JSONObject o = new JSONObject(json); t = o.optLong("at", 0); e = o.optBoolean("end"); } catch (Exception x) { /* 끔 */ }
        if (t != until || e != songEnd) hidden = false;
        until = t; songEnd = e;
        if (active() && on && !a.askNotifications()) return;      // 물어본 뒤 허용되면 refresh 로 돌아옴
        refresh(a);
    }
    static boolean active() { return until > 0 || songEnd; }

    /** 곡 끝까지일 때: 남은 시간은 곡 위치에서 계산 (재생 · 멈춤 · 이동 때마다 불림) */
    static long end() {
        if (!songEnd) return until;
        return Now.playing && Now.dur > 0 ? System.currentTimeMillis() + (long) ((Now.dur - Now.posNow()) / Now.rate) : 0;
    }

    static void refresh(Context c) {
        if (!active() || !on || hidden) { clear(c); return; }
        final long t = end();
        final String s = songEnd + "/" + (t > 0) + "/" + (songEnd ? Now.title : "");
        if (s.equals(shown) && Math.abs(t - shownAt) < 1500) return;
        shown = s; shownAt = t;
        try { manager(c).notify(ID, build(c, t)); } catch (Exception e) { shown = ""; }
    }
    static void clear(Context c) {
        if (shown.isEmpty()) return;
        shown = "";
        try { manager(c).cancel(ID); } catch (Exception e) { /* noop */ }
    }
    static NotificationManager manager(Context c) { return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE); }

    static Notification build(Context c, long t) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "수면 타이머", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("재생을 멈출 때까지 남은 시간");
            ch.setSound(null, null);
            ch.enableVibration(false);
            ch.setShowBadge(false);
            manager(c).createNotificationChannel(ch);
        }
        final Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CH) : new Notification.Builder(c);
        final String when = t > 0 ? DateFormat.getTimeFormat(c).format(new Date(t)) : "";
        b.setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(songEnd ? "이 곡이 끝나면 멈춰요" : "수면 타이머")
                .setContentText(songEnd ? Now.title : when + "에 재생을 멈춰요")
                .setContentIntent(Cmd.open(c, "open", "player"))
                .setDeleteIntent(Cmd.here(c, "sleepHide", null))
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setCategory(Build.VERSION.SDK_INT >= 31 ? Notification.CATEGORY_STOPWATCH : Notification.CATEGORY_PROGRESS)
                .setVisibility(Notification.VISIBILITY_PUBLIC);
        if (t > 0) {
            b.setWhen(t).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true);
            if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(Math.max(1000, t - System.currentTimeMillis()) + 4000);     // 앱이 갑자기 닫혀도 남지 않게
        } else b.setShowWhen(false);
        b.addAction(act(c, MORE + "분 더", "sleepAdd", String.valueOf(MORE)));
        if (!songEnd) b.addAction(act(c, "이 곡까지만", "sleepEnd", null));
        b.addAction(act(c, "끄기", "sleepOff", null));
        if (Build.VERSION.SDK_INT >= 36) V36.promote(b, t);
        if (Build.VERSION.SDK_INT >= 37) V37.metrics(b, t, when, songEnd);
        return b.build();
    }
    static Notification.Action act(Context c, String label, String cmd, String arg) {
        PendingIntent p = Cmd.here(c, cmd, arg);
        return new Notification.Action.Builder(Icon.createWithResource(c, R.drawable.ic_w_moon), label, p).build();
    }

    /** 실시간 정보(Live Update)를 띄우는 휴대폰인지. 16.0 에는 이름만 있고 아직 띄우지 않는 휴대폰이 있어, 된다고 할 때만 (16 QPR2 = 36.1 부터는 모두) */
    static boolean promotes(Context c) { return Build.VERSION.SDK_INT >= 36 && (Build.VERSION.SDK_INT_FULL >= 3600001 || V36.can(c)); }
    /** 남은 시간 알림: "on" · "blocked"(사용자가 시스템 설정에서 꺼 둠) */
    static String state(Context c) {
        try {
            if (promotes(c)) return V36.can(c) && manager(c).areNotificationsEnabled() ? "on" : "blocked";
            return Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED && MainActivity.askedNotifications(c) ? "blocked" : "on";
        } catch (Exception e) { return "on"; }
    }

    @TargetApi(36)
    static final class V36 {
        static boolean can(Context c) { try { return manager(c).canPostPromotedNotifications(); } catch (Exception e) { return false; } }
        static void promote(Notification.Builder b, long t) {
            b.getExtras().putBoolean("android.requestPromotedOngoing", true);      // Builder.setRequestPromotedOngoing 과 같은 일 (그 함수는 36.1 부터라 36.0 에서는 죽음)
            if (t <= 0) b.setShortCriticalText("곡 끝");      // 상태 표시줄 알약: 남은 시간을 모르면 글자로
        }
    }
    @TargetApi(37)
    static final class V37 {
        static void metrics(Notification.Builder b, long t, String when, boolean songEnd) {
            Notification.MetricStyle s = new Notification.MetricStyle();
            if (t > 0) {
                s.addMetric(new Notification.Metric(Notification.Metric.TimeDifference.forTimer(Instant.ofEpochMilli(t), Notification.Metric.TimeDifference.FORMAT_CHRONOMETER), "남은 시간"));
                s.addMetric(new Notification.Metric(new Notification.Metric.FixedText(when), "멈추는 때"));
            } else s.addMetric(new Notification.Metric(new Notification.Metric.FixedText("이 곡까지"), "멈추는 때"));
            s.setCriticalMetric(0);
            b.setStyle(s);
        }
    }
}

package kr.ullim.player;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 앱 밖의 단추(위젯 · 빠른 설정 · 수면 타이머 알림 · 떠 있는 작은 창 · 앱 아이콘 메뉴) → 앱 안의 명령 (web/js/app.js remote).
 *  - 재생 알림이 떠 있는 동안에는 화면을 열지 않고 바로 (here), 아니면 앱을 열면서 (open) — Now.direct
 */
public class Cmd extends BroadcastReceiver {
    static final String ACT = "kr.ullim.player.CMD", K_CMD = "cmd", K_ARG = "arg";
    static final int FLAGS = PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT;

    /** 앱을 여는 인텐트 — 아이콘을 누른 것과 같은 MAIN · LAUNCHER 라 이미 열린 앱이 그대로 앞으로 나옴 */
    static Intent openIntent(Context c, String cmd, String arg) {
        Intent i = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setClass(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (cmd != null) { i.putExtra(K_CMD, cmd); if (arg != null) i.putExtra(K_ARG, arg); }
        return i;
    }
    static int code(String cmd, String arg) { return (cmd + '/' + arg).hashCode(); }      // 인텐트의 덧붙인 값은 구분에 쓰이지 않아 번호로 나눔

    static PendingIntent open(Context c, String cmd, String arg) {
        return PendingIntent.getActivity(c, code(cmd, arg), openIntent(c, cmd, arg), FLAGS);
    }
    static PendingIntent here(Context c, String cmd, String arg) {
        Intent i = new Intent(c, Cmd.class).setAction(ACT).putExtra(K_CMD, cmd);
        if (arg != null) i.putExtra(K_ARG, arg);
        return PendingIntent.getBroadcast(c, code(cmd, arg), i, FLAGS);
    }
    static PendingIntent of(Context c, String cmd, String arg) { return Now.direct() ? here(c, cmd, arg) : open(c, "toggle".equals(cmd) ? "resume" : cmd, arg); }

    @Override
    public void onReceive(Context c, Intent i) {
        final String cmd = i.getStringExtra(K_CMD), arg = i.getStringExtra(K_ARG);
        if (cmd == null) return;
        if ("sleepHide".equals(cmd)) { SleepLive.hidden = true; SleepLive.shown = ""; return; }      // 수면 타이머 알림을 밀어서 치움
        if ("cardHide".equals(cmd)) { PlaybackService.swiped(); return; }                                   // 재생 중에 재생 알림을 밀어서 치움
        if ("seekTo".equals(cmd)) {                                                                         // 재생 알림의 막대를 누름: 곡의 몇 천분의 몇 자리로
            if (Now.alive() && Now.dur > 0) MainActivity.command("seek", String.valueOf(Now.dur * Integer.parseInt(arg) / 1000));
            return;
        }
        if (Now.alive()) { MainActivity.command(cmd, arg); return; }
        // 그사이 앱이 닫혔음 → 위젯 · 버튼을 '닫혀 있음'으로 고치고, 틀어 달라는 것이면 앱을 열어 이어서
        Now.load(c);
        Now.closed(c);
        if (cmd.startsWith("sleep") || "pause".equals(cmd) || "stop".equals(cmd)) return;
        try { c.startActivity(openIntent(c, "toggle".equals(cmd) ? "resume" : cmd, arg)); } catch (Exception e) { /* 뒤에서 화면을 열 수 없는 때 — 고쳐진 위젯을 한 번 더 누르면 열림 */ }
    }
}

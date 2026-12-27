package kr.ullim.player;

import android.annotation.TargetApi;
import android.app.StatusBarManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** 빠른 설정 버튼 (알림창을 내리면 나오는 단추): '재생' · '음장' — PlayTile · FxTile 이 함께 쓰는 것 */
abstract class Tiles extends TileService {
    static String sig = "";

    /** 상태가 바뀌었으면 시스템에 다시 물어보라고 알림 (버튼을 놓지 않았으면 아무 일도 없음) */
    static void push(Context c) {
        final String s = Now.direct() + "/" + Now.playing + "/" + Now.title + "/" + Now.fxOn + "/" + Now.fxText();
        if (s.equals(sig)) return;
        sig = s;
        for (Class<?> k : new Class<?>[]{PlayTile.class, FxTile.class}) {
            try { TileService.requestListeningState(c, new ComponentName(c, k)); } catch (Exception e) { /* noop */ }
        }
    }

    abstract void paint(Tile t);
    abstract String command();

    @Override public void onTileAdded() { refresh(); }
    @Override public void onStartListening() { refresh(); }

    void refresh() {
        Now.load(this);
        Tile t = getQsTile();
        if (t == null) return;
        try { paint(t); t.updateTile(); } catch (Exception e) { /* noop */ }
    }
    void look(Tile t, int icon, String label, String sub, boolean on) {
        t.setIcon(Icon.createWithResource(this, icon));
        t.setLabel(label);
        t.setState(on ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        t.setContentDescription(label + ", " + sub);
        if (Build.VERSION.SDK_INT >= 29) t.setSubtitle(sub);
        if (Build.VERSION.SDK_INT >= 30) t.setStateDescription(sub);
    }

    @Override
    public void onClick() {
        final String cmd = command();
        if (Now.direct() || Now.alive() && !"toggle".equals(cmd)) { MainActivity.command(cmd, null); return; }      // 바뀐 모습은 앱이 알려 주면 다시 그려짐
        final Runnable go = () -> launch(cmd);                                            // 앱이 닫혀 있음 → 앱을 열면서
        if (isLocked()) unlockAndRun(go); else go.run();
    }
    @SuppressWarnings("deprecation")
    void launch(String cmd) {
        try {
            final Intent i = Cmd.openIntent(this, "toggle".equals(cmd) ? "resume" : cmd, null);
            if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(Cmd.open(this, i.getStringExtra(Cmd.K_CMD), null));
            else startActivityAndCollapse(i);
        } catch (Exception e) { /* noop */ }
    }

    /** 앱 안의 '추가' 단추: 시스템이 묻는 창을 띄움 (안드로이드 13+) */
    static boolean add(MainActivity a, String which) {
        if (Build.VERSION.SDK_INT < 33) return false;
        return V33.add(a, "fx".equals(which));
    }
    @TargetApi(33)
    static final class V33 {
        static boolean add(MainActivity a, boolean fx) {
            try {
                a.getSystemService(StatusBarManager.class).requestAddTileService(new ComponentName(a, fx ? FxTile.class : PlayTile.class),
                        a.getString(fx ? R.string.t_fx : R.string.t_play), Icon.createWithResource(a, fx ? R.drawable.ic_w_fx : R.drawable.ic_n_play), a.getMainExecutor(),
                        r -> a.js("window.__ullimTile && window.__ullimTile(" + r + ")"));
                return true;
            } catch (Exception e) { return false; }
        }
    }
}

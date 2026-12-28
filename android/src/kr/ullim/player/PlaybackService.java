package kr.ullim.player;

import android.annotation.TargetApi;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;

/**
 * 백그라운드 재생 유지 + 알림 · 잠금화면 · 이어폰 버튼 조작. 곡 정보는 Now 에서 읽음.
 *  알림 모양 두 가지:
 *  - 시스템 플레이어: 미디어 알림. 안드로이드 12 까지는 재생 단추도 우리 그림이 나오지만, 13 부터는 시스템이 미디어 세션의 상태만 보고 제 그림(▶ · ❚❚)을 그림
 *    — PlaybackState 의 기본 동작에는 그림을 넣을 자리가 없고, 덧붙인 동작(무작위 · 반복)만 우리 그림을 씀
 *  - 울림 모양(own, 안드로이드 13+): 앱이 직접 그린 알림(n_card · n_card_big). 울림 아이콘 · 앨범 색 그라데이션이 나오는 대신, 미디어 알림이 아니라서 잠금 화면 플레이어가 없음
 *    → 화면이 꺼졌거나 잠긴 동안에는 시스템 플레이어로, 잠금을 풀면 울림 모양으로 바꿔 띄움 (locked · guard). 설정 '알림창 재생 버튼'에서 늘 시스템 플레이어로 둘 수도 있음
 *    두 모양은 알림 번호가 다름: 같은 번호로 바꿔 끼우면 시스템이 '미디어가 끝났다'고 보고 그 번호의 알림을 함께 치워 버림 (안드로이드 14 가상 기기에서 봄)
 */
public class PlaybackService extends Service {
    static PlaybackService inst;
    static boolean stopRequested, starting;
    static final String CH = "playback", CH_OWN = "playback_own";
    static final int NID = 7, NID_OWN = 9;      // 8 은 수면 타이머 (SleepLive)
    static final String A_TOGGLE = "kr.ullim.player.TOGGLE", A_NEXT = "kr.ullim.player.NEXT",
            A_PREV = "kr.ullim.player.PREV", A_CLOSE = "kr.ullim.player.CLOSE",
            A_SHUFFLE = "kr.ullim.player.SHUFFLE", A_REPEAT = "kr.ullim.player.REPEAT";
    static final long IDLE_CLOSE_MS = 15 * 60 * 1000L;   // 멈춘 채 15분이면 알림을 닫음 (닫기 버튼 자리에 무작위 · 반복을 넣었으므로)

    MediaSession session;
    PowerManager.WakeLock wakeLock;
    boolean playing, hasTrack, noisyOn, closing;
    String title = "울림", artist = "", album = "";
    long pos, dur;
    float rate = 1f;
    boolean shuffle;
    String repeat = "all";
    Bitmap art;                     // 큰 그림 (잠금 화면 · 미디어 컨트롤)
    int artSeq = -1;
    final android.os.Handler idle = new android.os.Handler(android.os.Looper.getMainLooper());
    final Runnable idleClose = () -> { if (!playing && !closing) shutdown(); };
    final Runnable widgetTick = () -> { Widgets.tick(this); tickWidgets(); };
    // 마지막으로 시스템에 알린 것 — 같으면 다시 보내지 않음 (알림을 다시 그리면 SystemUI · 블루투스까지 일이 생겨 배터리 · 발열)
    boolean metaSet, stateSet, notified, statePlaying, stateShuffle, own;
    long statePos, stateAt;
    float stateRate = 1f;
    String stateRepeat = "";

    static class Noisy extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction())) MainActivity.command("pause", null);
        }
    }
    static class Callback extends MediaSession.Callback {
        @Override public void onPlay() { MainActivity.command("play", null); }
        @Override public void onPause() { MainActivity.command("pause", null); }
        @Override public void onSkipToNext() { MainActivity.command("next", null); }
        @Override public void onSkipToPrevious() { MainActivity.command("prev", null); }
        @Override public void onSeekTo(long p) { MainActivity.command("seek", String.valueOf(p)); }
        @Override public void onStop() { MainActivity.command("pause", null); }
        @Override public void onCustomAction(String action, android.os.Bundle extras) {
            if ("shuffle".equals(action)) { MainActivity.command("shuffle", null); return; }
            if ("repeat".equals(action)) { MainActivity.command("repeat", null); return; }
            if ("close".equals(action)) { MainActivity.command("pause", null); if (inst != null) inst.shutdown(); }
        }
    }
    final BroadcastReceiver noisy = new Noisy();
    /** 화면이 꺼지거나 잠금이 풀림 → 그때에 맞는 알림 모양으로 */
    static class Guard extends BroadcastReceiver {
        @Override public void onReceive(Context c, Intent i) {
            final PlaybackService s = inst;
            if (s == null) return;
            final String a = i.getAction();
            if (Intent.ACTION_USER_PRESENT.equals(a)) s.away = false;                            // 이 방송은 시스템의 '잠김' 값이 바뀌기 조금 전에 오므로 그 값을 다시 묻지 않음
            else { s.away = true; s.idle.removeCallbacks(LOOK); if (Intent.ACTION_SCREEN_ON.equals(a)) s.idle.postDelayed(LOOK, 1200); }      // 켜지면서 바로 풀리는 휴대폰(지문): 두 방송의 차례가 바뀌어도 되게 조금 뒤에 한 번 더
            relook();
        }
    }
    static final Runnable LOOK = PlaybackService::relook;
    final BroadcastReceiver guard = new Guard();
    boolean guardOn, away;

    /** 재생 알림이 떠 있거나 곧 뜸 */
    static boolean running() { PlaybackService s = inst; return starting || s != null && !s.closing; }

    /** 곡 · 재생 상태가 바뀜 (Now) → 알림 · 잠금 화면. 재생을 시작하면 서비스를 켬 */
    static void update(Context c) {
        PlaybackService s = inst;
        if (s != null && !s.closing) { s.apply(); return; }
        if (!Now.hasTrack || !Now.playing) return;
        stopRequested = false;
        try {
            Intent i = new Intent(c, PlaybackService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
            starting = true;
        } catch (Exception e) { /* 앱이 뒤에 있어 지금은 시작할 수 없음 → 화면이 앞에 나올 때 다시 (MainActivity.onStart) */ }
    }

    static void stop(Context c) {
        if (inst != null) inst.shutdown();
        else stopRequested = true;   // 시작 중이면 startForeground 직후에 정리
    }

    @Override
    public void onCreate() {
        super.onCreate();
        inst = this;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, "재생 컨트롤", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            ch.setDescription("재생 중인 곡과 재생 버튼");
            getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
        session = new MediaSession(this, "Ullim");
        session.setCallback(new Callback());
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setSessionActivity(openApp(1));
        session.setActive(true);
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ullim:playback");
        wakeLock.setReferenceCounted(false);
        away = locked();
        if (Build.VERSION.SDK_INT >= 33) {
            IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_OFF);
            f.addAction(Intent.ACTION_SCREEN_ON);
            f.addAction(Intent.ACTION_USER_PRESENT);
            registerReceiver(guard, f, Context.RECEIVER_EXPORTED);      // USER_PRESENT 는 시스템이 아니라 SystemUI 앱이 보내서 NOT_EXPORTED 로는 오지 않음. 셋 다 시스템만 보낼 수 있는 방송이라 열어 두어도 됨
            guardOn = true;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        closing = starting = false;
        if (!notified && Now.hasTrack) { title = Now.title; artist = Now.artist; album = Now.album; playing = Now.playing; shuffle = Now.shuffle; repeat = Now.repeat; }     // 처음 뜨는 알림부터 곡 이름이 보이게
        foreground();   // startForegroundService 뒤에는 무엇보다 먼저 호출해야 한다
        if (stopRequested) { stopRequested = false; shutdown(); return START_NOT_STICKY; }
        apply();
        Widgets.push(this);
        tickWidgets();
        String a = intent != null ? intent.getAction() : null;
        if (A_TOGGLE.equals(a)) MainActivity.command("toggle", null);
        else if (A_NEXT.equals(a)) MainActivity.command("next", null);
        else if (A_PREV.equals(a)) MainActivity.command("prev", null);
        else if (A_SHUFFLE.equals(a)) MainActivity.command("shuffle", null);
        else if (A_REPEAT.equals(a)) MainActivity.command("repeat", null);
        else if (A_CLOSE.equals(a)) { MainActivity.command("pause", null); shutdown(); }
        return START_NOT_STICKY;
    }

    void apply() {
        if (closing) return;
        final boolean wasPlaying = playing, wasShuffle = shuffle, artChanged = artSeq != Now.artSeq;
        final String pt = title, pa = artist, pal = album, prep = repeat;
        final long pdur = dur;
        hasTrack = Now.hasTrack; playing = Now.playing; title = Now.title; artist = Now.artist; album = Now.album;
        pos = Now.posNow(); dur = Now.dur; rate = Now.rate; shuffle = Now.shuffle; repeat = Now.repeat; art = Now.art; artSeq = Now.artSeq;
        if (!hasTrack) { shutdown(); return; }
        if (!session.isActive()) session.setActive(true);
        final boolean meta = !metaSet || artChanged || !title.equals(pt) || !artist.equals(pa) || !album.equals(pal) || dur != pdur;
        if (meta) {
            MediaMetadata.Builder mb = new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, album)
                    .putLong(MediaMetadata.METADATA_KEY_DURATION, dur);
            if (art != null) mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art);
            session.setMetadata(mb.build());
            metaSet = true;
        }
        boolean moved = false;
        // 위치는 시스템이 (위치 · 속도 · 시각)으로 알아서 흘려보냄 → 상태 · 속도가 바뀌었거나 예상과 1.5초 넘게 다를 때만 다시 알림
        final long now = SystemClock.elapsedRealtime();
        final long expect = statePos + (statePlaying ? (long) ((now - stateAt) * stateRate) : 0);
        if (!stateSet || playing != statePlaying || rate != stateRate || shuffle != stateShuffle || !repeat.equals(stateRepeat) || Math.abs(expect - pos) > 1500) {
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO | PlaybackState.ACTION_STOP;
            // 안드로이드 13+ 미디어 컨트롤: 재생 · 이전 · 다음 다음 칸(4 · 5번)에 무작위 · 반복
            session.setPlaybackState(new PlaybackState.Builder().setActions(actions)
                    .addCustomAction(new PlaybackState.CustomAction.Builder("shuffle", shuffleLabel(), shuffleIcon()).build())
                    .addCustomAction(new PlaybackState.CustomAction.Builder("repeat", repeatLabel(), repeatIcon()).build())
                    .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, pos, playing ? rate : 0f, now)
                    .build());
            stateSet = true; statePlaying = playing; statePos = pos; stateAt = now; stateRate = rate; stateShuffle = shuffle; stateRepeat = repeat;
            moved = own;                                       // 울림 모양: 시간 글자를 새 위치에서 다시 흐르게
        }
        if (playing && (meta || playing != wasPlaying || !notified)) wakeLock.acquire(6L * 60 * 60 * 1000);      // 곡이 바뀔 때마다 새로 6시간 (밤새 · 종일 틀어 두어도 풀리지 않게)
        if (playing != wasPlaying || !notified) {
            if (!playing && wakeLock.isHeld()) wakeLock.release();
            noisy(playing);
        }
        if (meta || moved || playing != wasPlaying || shuffle != wasShuffle || !repeat.equals(prep) || !notified) { foreground(); notified = true; }   // 알림은 내용이 바뀔 때만 다시 그림
        idle.removeCallbacks(idleClose);
        if (!playing) idle.postDelayed(idleClose, IDLE_CLOSE_MS);
    }

    /** 홈 화면 위젯의 진행 막대: 위젯이 있고 재생 중일 때만 10초마다 (화면이 꺼져 있으면 아무 일도 하지 않음) */
    void tickWidgets() {
        idle.removeCallbacks(widgetTick);
        if (playing && !closing && Widgets.any(this)) idle.postDelayed(widgetTick, 10000);
    }

    /** 앱이 직접 그린 알림을 쓸 수 있는지: 미디어 알림과 달리 알림 권한이 있어야 보임 */
    static boolean canOwn(Context c) {
        if (Build.VERSION.SDK_INT < 33) return false;
        final NotificationManager m = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        final NotificationChannel ch = m.getNotificationChannel(CH_OWN);
        return m.areNotificationsEnabled() && (ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE);
    }
    /** 설정 '알림창 재생 버튼'이 울림 모양인지 (처음 값) */
    static boolean likesOwn(Context c) { return Build.VERSION.SDK_INT >= 33 && c.getSharedPreferences("ullim", MODE_PRIVATE).getBoolean("ownCard", true); }
    boolean locked() { return !((PowerManager) getSystemService(POWER_SERVICE)).isInteractive() || ((KeyguardManager) getSystemService(KEYGUARD_SERVICE)).isKeyguardLocked(); }
    /** 지금 띄울 모양 */
    boolean ownNow() {
        if (away && !locked()) away = false;
        return !away && likesOwn(this) && canOwn(this);
    }
    /** 설정 · 권한 · 잠금이 바뀜 → 모양이 달라질 때만 다시 띄움 */
    static void relook() { final PlaybackService s = inst; if (s != null && !s.closing && s.notified && s.own != s.ownNow()) s.foreground(); }
    /** 앨범 색이 바뀜 (울림 모양에만 보임) */
    static void repaint() { final PlaybackService s = inst; if (s != null && !s.closing && s.notified && s.own) s.foreground(); }

    int shuffleIcon() { return shuffle ? R.drawable.ic_n_shuffle_on : R.drawable.ic_n_shuffle_off; }
    String shuffleLabel() { return shuffle ? "무작위 재생 끄기" : "무작위 재생"; }
    int repeatIcon() { return "one".equals(repeat) ? R.drawable.ic_n_repeat_one : "off".equals(repeat) ? R.drawable.ic_n_repeat_off : R.drawable.ic_n_repeat_all; }
    String repeatLabel() { return "one".equals(repeat) ? "한 곡 반복 중" : "off".equals(repeat) ? "반복 안 함" : "전체 반복 중"; }

    void foreground() {
        final boolean was = own;
        try {
            Notification n = build();
            if (Build.VERSION.SDK_INT >= 29) startForeground(own ? NID_OWN : NID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NID, n);
            if (was != own) ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(own ? NID : NID_OWN);
        } catch (Exception e) { own = was; android.util.Log.w("Ullim", "재생 알림을 띄우지 못함", e); }      // 지금은 허락되지 않음 → 알림 없이 재생만
    }

    PendingIntent openApp(int code) {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(this, code, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    Notification.Action act(int icon, String label, String action, int code) {
        Intent i = new Intent(this, PlaybackService.class).setAction(action);
        PendingIntent pi = PendingIntent.getService(this, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), label, pi).build();
    }

    Notification build() {
        own = ownNow();
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, own ? CH_OWN : CH) : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title)
                .setContentText(artist.isEmpty() ? album : artist)
                .setContentIntent(openApp(2))
                .setOngoing(playing)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT);
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        final PendingIntent close = PendingIntent.getService(this, 13, new Intent(this, PlaybackService.class).setAction(A_CLOSE), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        if (own) return V33.dress(this, b.setDeleteIntent(playing ? null : close)).build();       // 14+ 는 재생 중에도 밀어서 치울 수 있음 → 소리는 그대로 두고 다음에 바뀔 때 다시 나옴
        if (Now.cover != null) b.setLargeIcon(Now.cover);       // 큰 그림은 미디어 정보(MediaMetadata)로 — 알림에는 작은 것으로 메모리를 아낌
        // 무작위 · 이전 · 재생 · 다음 · 반복 (가운데 재생을 기준으로 좌우 대칭, 아이콘은 앱과 같은 24dp 벡터) — 접힌 알림에는 이전 · 재생 · 다음
        b.addAction(act(shuffleIcon(), shuffleLabel(), A_SHUFFLE, 14));
        b.addAction(act(R.drawable.ic_n_prev, "이전 곡", A_PREV, 10));
        b.addAction(act(playing ? R.drawable.ic_n_ullim : R.drawable.ic_n_play, playing ? "일시정지" : "재생", A_TOGGLE, 11));
        b.addAction(act(R.drawable.ic_n_next, "다음 곡", A_NEXT, 12));
        b.addAction(act(repeatIcon(), repeatLabel(), A_REPEAT, 15));
        b.setDeleteIntent(close);
        b.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(1, 2, 3));
        return b.build();
    }

    /** 울림 모양: 위젯과 같은 색 · 단추로 그린 알림 (접었을 때 48dp, 펼치면 다섯 단추) */
    @TargetApi(33)
    static final class V33 {
        static Notification.Builder dress(PlaybackService s, Notification.Builder b) {
            final NotificationManager m = s.getSystemService(NotificationManager.class);
            if (m.getNotificationChannel(CH_OWN) == null) {
                NotificationChannel ch = new NotificationChannel(CH_OWN, "재생 컨트롤 (울림 모양)", NotificationManager.IMPORTANCE_DEFAULT);      // '무음' 칸 아래로 밀리지 않게 보통 중요도, 소리 · 진동은 없음
                ch.setShowBadge(false);
                ch.setSound(null, null);
                ch.enableVibration(false);
                ch.setDescription("울림 아이콘과 앨범 색으로 그린 재생 알림");
                m.createNotificationChannel(ch);
            }
            return b.setColor(Now.pal[Screen.isNight(s.getResources().getConfiguration()) ? 0 : 4]).setColorized(true)      // 알림의 바탕도 앨범 색으로 (재생 중인 서비스의 알림에만 됨)
                    .setLocalOnly(true)                                                                                    // 미디어 알림이 아니라서 그냥 두면 멈출 때마다 갤럭시 워치에도 뜸
                    .setGroup(CH_OWN)                                                                                      // 묶음을 따로 두지 않으면 수면 타이머 알림과 한 줄로 묶여 단추가 가려짐
                    .setCustomContentView(s.card(false)).setCustomBigContentView(s.card(true));
        }
    }
    android.widget.RemoteViews card(boolean big) {
        final android.widget.RemoteViews v = new android.widget.RemoteViews(getPackageName(), big ? R.layout.n_card_big : R.layout.n_card);
        Widgets.base(this, v, big ? 84 / 52f : 1);
        v.setInt(R.id.w_bg, "setImageAlpha", 255);                     // '위젯 바탕' 설정과 상관없이
        if (big) {
            Widgets.times(v);
            Widgets.ink(v, R.id.n_slash, 0xB015181E, 0xB8FFFFFF);
            icon(v, R.id.n_shuffle, R.id.n_shuffle_ic, shuffleIcon(), "shuffle", shuffleLabel());
            icon(v, R.id.n_repeat, R.id.n_repeat_ic, repeatIcon(), "repeat", repeatLabel());
        }
        return v;
    }
    private void icon(android.widget.RemoteViews v, int id, int ic, int res, String cmd, String label) {
        v.setImageViewResource(ic, res);
        Widgets.inkImg(v, ic);
        v.setOnClickPendingIntent(id, Cmd.here(this, cmd, null));
        v.setContentDescription(id, label);
    }

    void noisy(boolean on) {
        if (on && !noisyOn) {
            IntentFilter f = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, f, Context.RECEIVER_NOT_EXPORTED);
            else registerReceiver(noisy, f);
            noisyOn = true;
        } else if (!on && noisyOn) {
            try { unregisterReceiver(noisy); } catch (Exception e) { /* noop */ }
            noisyOn = false;
        }
    }

    void shutdown() {
        closing = true;
        idle.removeCallbacks(idleClose);
        idle.removeCallbacks(widgetTick);
        idle.removeCallbacks(LOOK);
        metaSet = stateSet = notified = false;
        noisy(false);
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (session != null) session.setActive(false);
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
        Widgets.push(this);             // 이제 위젯 · 빠른 설정의 단추는 앱을 열면서 (Now.direct)
        Tiles.push(this);
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {      // '최근 앱'에서 밀어 닫음: 소리도 함께 끝남
        closing = true;
        Now.closed(this);
        shutdown();
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        noisy(false);
        if (guardOn) { guardOn = false; try { unregisterReceiver(guard); } catch (Exception e) { /* noop */ } }
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (session != null) session.release();
        if (inst == this) inst = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}

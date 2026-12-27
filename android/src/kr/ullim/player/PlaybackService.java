package kr.ullim.player;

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

/** 백그라운드 재생 유지 + 알림 · 잠금화면 · 이어폰 버튼 조작. 곡 정보는 Now 에서 읽음 */
public class PlaybackService extends Service {
    static PlaybackService inst;
    static boolean stopRequested, starting;
    static final String CH = "playback";
    static final int NID = 7;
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
    boolean metaSet, stateSet, notified, statePlaying, stateShuffle;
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
        }
        if (playing != wasPlaying || !notified) {
            if (playing) {
                if (!wakeLock.isHeld()) wakeLock.acquire(6L * 60 * 60 * 1000);
                noisy(true);
            } else {
                if (wakeLock.isHeld()) wakeLock.release();
                noisy(false);
            }
        }
        if (meta || playing != wasPlaying || shuffle != wasShuffle || !repeat.equals(prep) || !notified) { foreground(); notified = true; }   // 알림은 내용이 바뀔 때만 다시 그림
        idle.removeCallbacks(idleClose);
        if (!playing) idle.postDelayed(idleClose, IDLE_CLOSE_MS);
    }

    /** 홈 화면 위젯의 진행 막대: 위젯이 있고 재생 중일 때만 10초마다 (화면이 꺼져 있으면 아무 일도 하지 않음) */
    void tickWidgets() {
        idle.removeCallbacks(widgetTick);
        if (playing && !closing && Widgets.any(this)) idle.postDelayed(widgetTick, 10000);
    }

    int shuffleIcon() { return shuffle ? R.drawable.ic_n_shuffle_on : R.drawable.ic_n_shuffle_off; }
    String shuffleLabel() { return shuffle ? "무작위 재생 끄기" : "무작위 재생"; }
    int repeatIcon() { return "one".equals(repeat) ? R.drawable.ic_n_repeat_one : "off".equals(repeat) ? R.drawable.ic_n_repeat_off : R.drawable.ic_n_repeat_all; }
    String repeatLabel() { return "one".equals(repeat) ? "한 곡 반복 중" : "off".equals(repeat) ? "반복 안 함" : "전체 반복 중"; }

    void foreground() {
        try {
            Notification n = build();
            if (Build.VERSION.SDK_INT >= 29) startForeground(NID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NID, n);
        } catch (Exception e) { /* not allowed right now — keep playing without notification */ }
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
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        b.setSmallIcon(R.drawable.ic_stat)
                .setContentTitle(title)
                .setContentText(artist.isEmpty() ? album : artist)
                .setContentIntent(openApp(2))
                .setOngoing(playing)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_TRANSPORT);
        if (Now.cover != null) b.setLargeIcon(Now.cover);       // 큰 그림은 미디어 정보(MediaMetadata)로 — 알림에는 작은 것으로 메모리를 아낌
        // 무작위 · 이전 · 재생 · 다음 · 반복 (가운데 재생을 기준으로 좌우 대칭, 아이콘은 앱과 같은 24dp 벡터) — 접힌 알림에는 이전 · 재생 · 다음
        b.addAction(act(shuffleIcon(), shuffleLabel(), A_SHUFFLE, 14));
        b.addAction(act(R.drawable.ic_n_prev, "이전 곡", A_PREV, 10));
        b.addAction(act(playing ? R.drawable.ic_n_pause : R.drawable.ic_n_play, playing ? "일시정지" : "재생", A_TOGGLE, 11));
        b.addAction(act(R.drawable.ic_n_next, "다음 곡", A_NEXT, 12));
        b.addAction(act(repeatIcon(), repeatLabel(), A_REPEAT, 15));
        b.setDeleteIntent(PendingIntent.getService(this, 13, new Intent(this, PlaybackService.class).setAction(A_CLOSE), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        b.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(1, 2, 3));
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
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
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        if (session != null) session.release();
        if (inst == this) inst = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}

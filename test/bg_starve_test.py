"""백그라운드 재생 끊김(언더런) 흉내: 다른 앱이 화면을 바꾸며 CPU 를 잠깐씩 다 쓰는 상황
   python3 test/bg_starve_test.py [주소=http://127.0.0.1:8766/web/index.html] [--burst=250] [--secs=20]

   휴대폰에서 울림이 백그라운드에 있을 때, 앞에 있는 앱이 화면을 바꾸면 그 앱이 CPU 를 먼저 쓰고 울림(WebView)의
   오디오 계산은 잠깐씩 밀린다. 여기서는
     - Chrome 을 낮은 우선순위(nice 15)로, 우선순위를 올릴 권한(CAP_SYS_NICE) 없이 띄워 오디오 스레드가 실시간 우선순위를
       얻지 못하게 하고 (휴대폰 WebView 렌더러와 비슷)
     - CPU 수만큼 '바쁜 일'을 실시간 우선순위(SCHED_FIFO — 앞 앱의 화면 그리기 스레드처럼)로 burst ms 씩 켰다 끄기를 되풀이하면서
     - 출력 버퍼(latencyHint)마다 실제 재생(FLAC → 엔진 → 효과 몇 개 → 출력)의 언더런 수를 AudioContext.playbackStats 로 센다.
     - 소리를 내보내는 쪽(Chrome 오디오 서비스 = 휴대폰의 AAudio 콜백 · 오디오 HAL)은 실시간 우선순위로 올려 제때 소리를 가져가게 함
       (안 그러면 가져가는 쪽도 함께 멈춰 언더런이 생기지 않음 — 실제 휴대폰과 다름)
   root 로 실행해야 함 (바쁜 일 · 오디오 서비스에 실시간 우선순위를 주려고)."""
import json, os, sys, time, multiprocessing, subprocess

BASE = next((a for a in sys.argv[1:] if a.startswith('http')), 'http://127.0.0.1:8766/web/index.html')
BURST = int(next((a.split('=')[1] for a in sys.argv[1:] if a.startswith('--burst=')), '250'))
SECS = float(next((a.split('=')[1] for a in sys.argv[1:] if a.startswith('--secs=')), '20'))
LATS = next((a.split('=')[1] for a in sys.argv[1:] if a.startswith('--lat=')), 'playback,0.15').split(',')


from playwright.sync_api import sync_playwright

WRAP = '/tmp/ul-starve-chrome.sh'
with open(WRAP, 'w') as f:
    f.write('#!/bin/sh\nexec setpriv --bounding-set=-sys_nice --inh-caps=-sys_nice nice -n 15 ' + os.environ.get('UL_CHROME', '/usr/bin/google-chrome') + ' "$@"\n')
os.chmod(WRAP, 0o755)

def hog(stop_at, burst, period):
    try: os.sched_setscheduler(0, os.SCHED_FIFO, os.sched_param(10))
    except Exception:
        try: os.nice(-20)
        except Exception: pass
    while time.time() < stop_at:
        # 모든 '바쁜 일'이 같은 때 시작 (매 period 경계) — 그래야 그동안 CPU 가 모두 막힘
        t = time.time(); start = (int(t * 1000 / period) + 1) * period / 1000
        time.sleep(max(0, start - t))
        end = start + burst / 1000
        while time.time() < end: pass

SETUP = r"""
async ({ url }) => {
  const E = __ullim.engine, ctx = E.ctx;
  await ctx.resume();
  E.load(E.deck, url); E.deck.a.loop = true;
  for (const id of ['eq', 'bass', 'hall', 'surround', 'crystal']) await E.setEnabled(id, true);   // 효과 몇 개 (계산량)
  await E.deck.a.play();
  await new Promise(r => setTimeout(r, 1500));
  return { sr: ctx.sampleRate, base: ctx.baseLatency, out: ctx.outputLatency };
}
"""
STATS = "(() => { const s = __ullim.engine.ctx.playbackStats; return s ? { u: s.underrunEvents, d: s.underrunDuration, t: s.totalDuration } : null; })()"

res = []
with sync_playwright() as p:
    for lat in LATS:
        b = p.chromium.launch(executable_path=WRAP, args=['--autoplay-policy=no-user-gesture-required'])
        pg = b.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(BASE + ('&' if '?' in BASE else '?') + 'latency=' + lat)
        pg.wait_for_function('window.__ullim && window.__ullim.engine')
        info = pg.evaluate(SETUP, {'url': BASE.split('/web/')[0] + '/test/media/song.flac'})
        # 소리를 가져가는 쪽(오디오 서비스 프로세스의 모든 스레드)을 바쁜 일보다 높은 실시간 우선순위로
        out = subprocess.run(['ps', '-eo', 'pid,args'], capture_output=True, text=True).stdout
        svc = [l.split()[0] for l in out.splitlines() if 'AudioService' in l or 'audio.mojom' in l]
        for pid in svc:
            for tid in os.listdir(f'/proc/{pid}/task'):
                subprocess.run(['chrt', '-f', '-p', '20', tid], capture_output=True)
        time.sleep(2)
        s0 = pg.evaluate(STATS)
        stop_at = time.time() + SECS
        procs = [multiprocessing.Process(target=hog, args=(stop_at, BURST, 1000)) for _ in range(os.cpu_count() or 2)]
        for q in procs: q.start()
        for q in procs: q.join()
        time.sleep(1.2)          # 통계는 1초마다 갱신
        s1 = pg.evaluate(STATS)
        playing = pg.evaluate('!__ullim.engine.deck.a.paused')
        b.close()
        du = (s1['u'] - s0['u']) if s0 and s1 else None
        dd = (s1['d'] - s0['d']) if s0 and s1 else None
        res.append({'audio_service_rt': bool(svc), 'latency': lat, 'baseLatency_ms': round((info['base'] or 0) * 1000, 1), 'underruns': du,
                    'underrun_ms': round(dd * 1000, 1) if dd is not None else None, 'playing': playing, 'errors': errs[:3]})
        print(json.dumps(res[-1], ensure_ascii=False), flush=True)
print(json.dumps({'burst_ms': BURST, 'secs': SECS, 'results': res}, ensure_ascii=False))

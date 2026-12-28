"""재생 안정성 (1.3.2): 휴대폰 출력 버퍼 · 끊김 진단 · 바깥 멈춤 · 오디오 엔진 감시 · 화면 엔진이 죽은 뒤 이어 재생 · 끊김 방지 설정
가짜 안드로이드 연결층으로 휴대폰처럼 띄운다.  python3 test/server.py & 를 먼저 띄워 두세요."""
import json, os, sys, time
from playwright.sync_api import sync_playwright

M = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'media') + '/'
SCAN = [
    {'key': M + 'song.flac', 'name': 'song.flac', 'title': '무손실 FLAC', 'artist': '플락 아티스트', 'album': 'Lossless', 'duration': 24, 'tagged': True},
    {'key': M + 'song_cbr_v23.mp3', 'name': 'song_cbr_v23.mp3', 'title': '봄날의 노래', 'artist': '울림 테스트', 'album': '샘플 앨범', 'duration': 24, 'tagged': True},
]
INIT = """
window.__np = [];
window.__hintCalls = 0;
window.UllimAndroid = {
  call(method, args, id) { setTimeout(() => { if (method === 'scanLibrary') window.__ullimResolve(id, JSON.stringify(%s), null); }, 60); },
  nowPlaying(json) { __np.push(JSON.parse(json)); },
  setSystemBars() {}, ready() { window.__readyCalled = true; }, exitApp() {},
  resumeHint() { __hintCalls++; const h = sessionStorage.getItem('hint') || ''; sessionStorage.removeItem('hint'); return h; },
};
""" % json.dumps(SCAN, ensure_ascii=False)
URL = 'http://127.0.0.1:8766/web/index.html'
R, bad = {}, []


def check(name, ok, info=None):
    R[name] = info if info is not None else ok
    if not ok:
        bad.append(name)


with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, device_scale_factor=2, bypass_csp=True)
    ctx.add_init_script(INIT)
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(URL)
    pg.wait_for_function('window.__ullim && window.__readyCalled')
    lat = pg.evaluate('({hint: __ullim.LATENCY, base: __ullim.engine.ctx.baseLatency, vq: __ullim.VQ.on})')
    check('android_latency', lat['hint'] == 0.15 and lat['base'] > 0.1 and lat['vq'], lat)

    pg.click('#viewHome .welcome button:has-text("기기 음악")')
    pg.wait_for_function('!__ullim.engine.deck.a.paused && __ullim.engine.deck.a.currentTime > 0.5', timeout=15000)
    time.sleep(1.2)

    # 바깥(시스템 · 다른 앱)이 멈춤 → 셈 / 앱이 멈춤 → 안 셈
    pg.evaluate('__ullim.engine.deck.a.pause()'); time.sleep(0.4)
    ext1 = pg.evaluate('__ullim.STAB.ext')
    pg.evaluate("__ullimCommand('play')"); time.sleep(0.6)
    pg.evaluate("__ullimCommand('pause')"); time.sleep(0.4)
    ext2 = pg.evaluate('__ullim.STAB.ext')
    pg.evaluate("__ullimCommand('toggle')"); time.sleep(0.6)
    check('external_pause_counted', ext1 == 1 and ext2 == 1, {'after_system_pause': ext1, 'after_app_pause': ext2})

    # 곡 넘김 · 끝까지 재생 → 바깥 멈춤으로 세지 않음
    pg.evaluate("__ullimCommand('next')"); time.sleep(1.0)
    a = pg.evaluate('({i: __ullim.P.index, playing: !__ullim.engine.deck.a.paused, ext: __ullim.STAB.ext})')
    pg.evaluate('__ullim.engine.deck.a.currentTime = __ullim.engine.deck.a.duration - 0.4'); time.sleep(2.0)
    e = pg.evaluate('({i: __ullim.P.index, playing: !__ullim.engine.deck.a.paused, ext: __ullim.STAB.ext})')
    check('track_change_not_external', a['ext'] == 1 and e['ext'] == 1 and a['playing'] and e['playing'] and e['i'] == 0, {'next': a, 'ended': e})

    # 곡이 막 끝난 순간('ended' 가 오기 직전)에 누른 재생 단추 = 멈춤 → 다음 곡에서 멈춰 있음 (가상 기기 15 에서 알림의 단추를 누른 것이 사라졌음)
    pg.evaluate("() => { const a = __ullim.engine.deck.a; a.addEventListener('pause', () => __ullimCommand('toggle'), { once: true, capture: true }); a.currentTime = a.duration - 0.4; }"); time.sleep(2.0)
    q = '({i: __ullim.P.index, playing: !__ullim.engine.deck.a.paused, shown: document.body.classList.contains("playing"), at: __ullim.engine.deck.a.currentTime})'
    h = pg.evaluate(q); check('pause_at_the_end', h['i'] == 1 and not h['playing'] and not h['shown'] and h['at'] < 0.1, h)
    pg.evaluate("__ullimCommand('toggle')"); time.sleep(0.8); h = pg.evaluate(q); check('plays_after_that', h['i'] == 1 and h['playing'] and h['shown'], h)
    pg.evaluate("() => { const a = __ullim.engine.deck.a; a.addEventListener('pause', () => { __ullimCommand('toggle'); __ullimCommand('next'); }, { once: true, capture: true }); a.currentTime = a.duration - 0.4; }"); time.sleep(2.0)
    h = pg.evaluate(q); check('next_after_pause_plays', h['i'] == 0 and h['playing'] and h['shown'], h)

    # 오디오 엔진이 멈추면 다시 깨움
    pg.evaluate('__ullim.engine.ctx.suspend()'); time.sleep(1.2)
    w = pg.evaluate('({state: __ullim.engine.ctx.state, n: __ullim.STAB.ctx})')
    check('engine_watchdog', w['state'] == 'running' and w['n'] >= 1, w)

    # 비주얼라이저: 찍어 둔 스펙트럼에서 들리는 시각의 것
    pg.evaluate("__ullim.openPlayer()"); time.sleep(1.5)
    v = pg.evaluate('({n: __ullim.VQ.q.length, any: __ullim.VQ.q.some(x => x.d.some(y => y > 0))})')
    check('viz_queue', v['n'] >= 2 and v['any'], v)
    pg.evaluate("__ullim.closePlayer()")

    # 설정: 안정성 줄 · 끊김 방지 스위치
    pg.evaluate("__ullim.setTab('set'); __ullim.openSet('out')"); time.sleep(0.8)
    st = pg.evaluate("""(() => {
      const box = document.getElementById('outPath');
      const rows = [...document.querySelectorAll('#outGroup .srow')].map(r => r.querySelector('.tt').firstChild.textContent);
      return { stab: box ? box.textContent.includes('안정성') : false, text: box ? box.textContent.slice(-120) : '', rows };
    })()""")
    check('settings_stability_row', st['stab'] and '다른 앱을 쓸 때 끊김 방지' in st['rows'], st)
    pg.click('#outGroup .srow:has-text("다른 앱을 쓸 때 끊김 방지") button.sw'); time.sleep(0.6)
    t = pg.evaluate("({steady: __ullim.S.steady, toast: document.getElementById('toast').textContent})")
    check('steady_toggle', t['steady'] is False and '다시 열면' in t['toast'], t)

    # 화면 엔진이 죽어 다시 띄운 것처럼: 이어 듣기를 꺼 두어도 hint 가 있으면 그 위치부터 바로 재생
    pg.evaluate("__ullim.S.resume = false"); pg.evaluate("__ullim.playIndex(1, {autoplay: true})"); time.sleep(1.2)
    pg.evaluate("sessionStorage.setItem('hint', JSON.stringify({pos: 7000}))"); time.sleep(0.6)
    pg.reload(); pg.wait_for_function('window.__ullim && window.__readyCalled')
    pg.wait_for_function('!__ullim.engine.deck.a.paused && __ullim.engine.deck.a.currentTime > 7', timeout=15000)
    h = pg.evaluate("({i: __ullim.P.index, t: __ullim.engine.deck.a.currentTime, calls: __hintCalls, steadyLat: __ullim.LATENCY})")
    check('resume_after_renderer_gone', h['i'] == 1 and 7 <= h['t'] < 10 and h['calls'] == 1, h)
    check('steady_off_uses_playback', h['steadyLat'] == 'playback', h['steadyLat'])

    # hint 가 없으면(보통 다시 열기) 이어 듣기 설정을 따른다 — 꺼져 있으니 자동 재생 안 함
    pg.reload(); pg.wait_for_function('window.__ullim && window.__readyCalled'); time.sleep(1.5)
    n = pg.evaluate("({i: __ullim.P.index, playing: !__ullim.engine.deck.a.paused})")
    check('no_hint_no_autoplay', not n['playing'], n)
    check('no_page_errors', not errs, errs)
    b.close()

print(json.dumps(R, ensure_ascii=False, indent=1))
print('stability', 'ok' if not bad else 'FAIL', bad)
sys.exit(1 if bad else 0)

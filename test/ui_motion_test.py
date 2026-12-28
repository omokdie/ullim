"""화면 시험(1.4.0 ~): 유리 · 그라데이션 · 흐르는 재생 막대 · 재생 화면 손짓 · 뒤로 가기 미리 보기 · 떠 있는 작은 창 · 수면 타이머 · 안드로이드 17 / One UI 9 연결 · 화면 크기별 배치.
  python3 test/server.py . 8766 &   python3 test/ui_motion_test.py [port]"""
import json, os, re, sys, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = sys.argv[1] if len(sys.argv) > 1 else '8766'
M = os.path.join(ROOT, 'test', 'media') + '/'
SONGS = [dict(key=M + f, name=f, title=t, artist='가수 ' + t[-1], album='앨범', duration=24, tagged=True, genre='발라드')
         for f, t in (('song.flac', '첫째 곡 A'), ('song_cbr_v23.mp3', '둘째 곡 B'), ('song.m4a', '셋째 곡 C'), ('song.opus', '넷째 곡 D'), ('song_vbr_v24.mp3', '다섯째 곡 E'))]
LRC = '\n'.join(f'[00:{i * 2:02d}.00]가사 줄 {i + 1}' for i in range(12))
FAKE = open(os.path.join(ROOT, 'test', 'fake_android.js'), encoding='utf8').read()
bad, n_ok = [], 0


def check(name, ok, info=''):
    global n_ok
    if ok: n_ok += 1
    else: bad.append(name); print('  ✗', name, info, flush=True)


def launch(p):
    exe = '/opt/pw-browsers/chromium'
    # ImplicitRootScroller: 안드로이드의 크롬처럼 온 화면을 채운 스크롤 상자를 '화면의 스크롤'로 침 (covered 시험이 휴대폰과 같은 층으로 돌게)
    return p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required', '--enable-blink-features=ImplicitRootScroller'], **({'executable_path': exe} if os.path.exists(exe) else {}))


def page(b, w, h, *, phone=True, scale=1, pre='', reduced=False):
    ctx = b.new_context(viewport={'width': w, 'height': h}, is_mobile=phone, has_touch=phone, device_scale_factor=scale, color_scheme='dark', bypass_csp=True, reduced_motion='reduce' if reduced else 'no-preference')
    if phone or pre: ctx.add_init_script(pre + '\n' + (FAKE if phone else ''))
    pg = ctx.new_page(); pg.errs = []
    pg.on('pageerror', lambda e: pg.errs.append(str(e)))
    pg.on('console', lambda m: pg.errs.append(m.text) if m.type == 'error' and 'ERR_' not in m.text and 'Failed to load' not in m.text else None)
    pg.route('**/media?u=*', lambda r: r.continue_(url=r.request.url.replace('/media?u=', '/media?p=')))
    hdr = {'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json'}
    pg.route('**/lrclib.net/**', lambda r: r.fulfill(status=200, headers=hdr, body=json.dumps({'id': 1, 'trackName': 'x', 'artistName': 'y', 'albumName': '', 'duration': 24, 'instrumental': False, 'plainLyrics': '…', 'syncedLyrics': LRC}) if '/get' in r.request.url else '[]'))
    pg.route('**/raw.githubusercontent.com/**', lambda r: r.fulfill(status=200, headers=hdr, body='{}'))
    pg.goto(f'http://127.0.0.1:{PORT}/web/index.html')
    pg.wait_for_function('window.__ullim && window.__ullim.engine')
    cdp = ctx.new_cdp_session(pg); cdp.send('Page.resetNavigationHistory')      # 앱에는 앞 페이지가 없음 → 크롬의 '옆으로 밀어 이전 페이지로'가 끼어들지 않게
    songs = SONGS if phone else [dict(s, key='/media?p=' + s['key']) for s in SONGS]
    pg.evaluate(f'__ullim.addItems({json.dumps(songs)}, {{ play: false }})')
    pg.evaluate('__ullim.playIndex(1)'); pg.wait_for_function('!__ullim.engine.deck.a.paused'); time.sleep(.5)
    return pg, cdp


def drag(cdp, x0, y0, x1, y1, ms=160, hold=0, up=True):
    n = max(4, int(ms / 12)); t0 = time.time()
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y0}]})
    for i in range(1, n + 1):
        w = t0 + ms / 1000 * i / n - time.time()
        if w > 0: time.sleep(w)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * i / n, 'y': y0 + (y1 - y0) * i / n}]})
    if hold: time.sleep(hold)
    if up: cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


def settle(pg): pg.wait_for_function("!document.documentElement.classList.contains('sheeting')", timeout=4000); time.sleep(.08)


def gestures(b):
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    mid = lambda s: ev(f"(() => {{ const r = document.querySelector('{s}').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }})()")
    # 미니 플레이어를 위로 → 손가락을 따라오다가 열림
    x, y = mid('#pinfo')
    drag(cdp, x, y, x, y - 330, 180, up=False)
    q = ev("(() => { const m = new DOMMatrix(getComputedStyle(document.getElementById('player')).transform); return m.m42; })()")
    check('sheet_follows_finger', 80 < q < 760, q)
    check('sheet_opaque_while_dragging', ev("getComputedStyle(document.getElementById('player')).visibility") == 'visible')
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); settle(pg)
    check('swipe_up_opens', ev('__ullim.PL.open && document.body.classList.contains("pl-open")'))
    check('sheet_rests_clean', ev("['transform', 'opacity'].every(k => !document.getElementById('player').style[k]) && !document.getElementById('pArt').style.transform"))
    # 조금만 내렸다 놓으면 되돌아감, 빠르게 튕기면 닫힘
    ax, ay = mid('#pArt')
    drag(cdp, ax, ay, ax, ay + 90, 500, hold=.12); settle(pg)
    check('small_pull_stays_open', ev('__ullim.PL.open'))
    drag(cdp, ax, ay, ax, ay + 170, 110); settle(pg)
    check('flick_down_closes', ev('!__ullim.PL.open && document.getElementById("player").hidden'))
    # 미니 플레이어를 옆으로 → 다음 곡 · 이전 곡
    i0 = ev('__ullim.P.index'); drag(cdp, x + 60, y, x - 120, y, 130); time.sleep(.5)
    check('mini_swipe_next', ev('__ullim.P.index') == (i0 + 1) % 5, ev('__ullim.P.index'))
    drag(cdp, x - 60, y, x + 120, y, 130); time.sleep(.5)
    check('mini_swipe_prev', ev('__ullim.P.index') == i0, ev('__ullim.P.index'))
    check('mini_swipe_resets', ev("!document.getElementById('pinfo').style.transform"))
    # 재생 화면의 그림을 옆으로
    ev('__ullim.openPlayer()'); settle(pg)
    drag(cdp, ax + 100, ay, ax - 90, ay, 130); time.sleep(.7)
    check('art_swipe_next', ev('__ullim.P.index') == (i0 + 1) % 5, ev('__ullim.P.index'))
    check('art_ghost_removed', ev("document.querySelectorAll('.pl-art').length") == 1)
    drag(cdp, ax + 20, ay, ax - 10, ay, 200, hold=.1); time.sleep(.5)
    check('tiny_swipe_ignored', ev('__ullim.P.index') == (i0 + 1) % 5)
    # 막대를 끌어 위치 옮기기는 화면을 내리지 않음
    sx, sy = mid('.wseek'); drag(cdp, sx, sy, sx + 90, sy + 60, 200); time.sleep(.3)
    check('seek_drag_keeps_player', ev('__ullim.PL.open'))
    check('seek_drag_moves', ev('__ullim.engine.deck.a.currentTime') > 13, ev('__ullim.engine.deck.a.currentTime'))
    # 움직이는 도중에 되돌리기 (닫는 중에 다시 열기)
    ev('__ullim.closePlayer()'); time.sleep(.09); ev('__ullim.openPlayer()'); settle(pg)
    check('reopen_mid_close', ev('__ullim.PL.open && !document.getElementById("player").hidden && document.body.classList.contains("pl-open")'))
    ev('__ullim.openPlayer(); __ullim.closePlayer()'); settle(pg)
    check('close_mid_open', ev('!__ullim.PL.open && document.getElementById("player").hidden && !document.body.classList.contains("pl-open")'))
    # 옆으로 밀어 탭 넘기기 · 아래 메뉴 표시
    ev("__ullim.go('fx')"); time.sleep(.5); drag(cdp, 330, 500, 90, 500, 150); time.sleep(.6)
    check('tab_swipe', ev('__ullim.NAV.view') == 'eq', ev('__ullim.NAV.view'))
    ind = ev("(() => { const a = document.getElementById('navInd').getBoundingClientRect(), b = document.querySelector('.bnav button[data-go=eq]').getBoundingClientRect(); return Math.abs(a.left + a.width / 2 - b.left - b.width / 2); })()")
    check('nav_indicator_moves', ind < 3, ind)
    check('no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def sheet_motion(b):
    """투명도 움직임은 정말 비치는 동안에만 걸리고(걸려 있는 내내 합성기가 가려진 화면 · 유리까지 그림) 자리와 어긋나지 않음.
       내려가는 동안에도 밑의 메뉴가 눌리고, 움직이는 화면을 손으로 잡으면 그 자리에서 이어짐"""
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    frames = """what => new Promise(done => {
        const box = document.getElementById('player'), travel = document.getElementById('pbar').getBoundingClientRect().top, out = [], t0 = performance.now();
        const f = () => {
            const t = performance.now() - t0, cs = getComputedStyle(box), y = cs.transform === 'none' ? 0 : new DOMMatrix(cs.transform).m42;
            if (box.hidden || t > 900) { done(out); return; }
            out.push({ t: Math.round(t), q: +(1 - y / travel).toFixed(3), o: +cs.opacity, fade: box.getAnimations().some(a => a.effect.getKeyframes().some(k => 'opacity' in k)), nav: !!document.elementFromPoint(60, innerHeight - 40).closest('#bnav') });
            requestAnimationFrame(f);
        };
        __ullim[what + 'Player'](); f(); })"""
    for what in ('open', 'close'):
        s = ev(frames, what); settle(pg)
        off = [x for x in s if abs(x['o'] - min(1, max(0, (x['q'] - .02) / .07))) > .04]
        check(what + '_fade_in_step', len(s) > 8 and any(x['o'] < .9 for x in s) and not off, (len(s), off[:3]))
        idle = [x for x in s if x['fade'] and .45 < x['q'] < .95]; check(what + '_fade_only_while_seen', any(.45 < x['q'] < .95 for x in s) and not idle, idle[:3])
    check('close_leaves_soon', s[-1]['t'] < 560, s[-1]); check('close_frees_bars', any(x['nav'] and x['q'] > .1 for x in s), [(x['t'], x['q']) for x in s][::4])
    ev('__ullim.openPlayer()'); settle(pg); ev('__ullim.closePlayer()'); time.sleep(.16)
    x, y = ev("(() => { const r = document.querySelector('.bnav button[data-go=fx]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()")
    pg.touchscreen.tap(x, y); settle(pg); time.sleep(.3); check('tap_menu_while_closing', ev('__ullim.NAV.view') == 'fx', ev('__ullim.NAV.view'))
    catch = """from => { const box = document.getElementById('player'), node = from === 'mini' ? document.getElementById('pinfo') : box, y = () => new DOMMatrix(getComputedStyle(box).transform).m42;
        const T = cy => new Touch({ identifier: 1, target: node, clientX: 206, clientY: cy }), go = (type, cy) => node.dispatchEvent(new TouchEvent(type, { bubbles: true, touches: type === 'touchend' ? [] : [T(cy)], changedTouches: [T(cy)] }));
        const a = y(), to = from === 'mini' ? 488 : 512; go('touchstart', 500); go('touchmove', to); const c = y(); go('touchend', to); return [Math.round(a), Math.round(c)]; }"""
    ev('__ullim.openPlayer()'); time.sleep(.13); a, c = ev(catch, 'player'); check('catch_while_opening', a > 20 and abs(a - c) < 4, (a, c)); settle(pg)
    ev('__ullim.openPlayer()'); settle(pg); ev('__ullim.closePlayer()'); time.sleep(.13); a, c = ev(catch, 'mini'); check('catch_while_closing', a > 20 and abs(a - c) < 4, (a, c)); settle(pg)
    if ev('__ullim.PL.open'): ev('__ullim.closePlayer()'); settle(pg)
    check('sheet_ends_clean', ev("(n => n.hidden && !n.style.transform && !n.style.opacity && !n.style.pointerEvents && !n.getAnimations().length)(document.getElementById('player'))"))
    check('sheet_motion_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def back_preview(b):
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    ev('__ullim.showPlaylist(__ullim.pls[0])'); time.sleep(.5)
    check('back_state_list', ev('window.__back') is True)
    ev('__ullimBackStart()')
    for i in range(1, 9): ev(f'__ullimBackProgress({i / 10})'); time.sleep(.012)
    moved = ev("getComputedStyle(document.querySelector('#viewList')).transform + '|' + getComputedStyle(document.querySelector('.scroller')).transform + '|' + getComputedStyle(document.querySelector('.main')).transform")
    check('back_preview_moves_view', any(x not in ('none', '') for x in moved.split('|')), moved)
    ev('__ullimBackCancel()'); time.sleep(.5)
    check('back_cancel_stays', ev('__ullim.NAV.view') == 'list')
    check('back_cancel_clean', ev("['#viewList', '.scroller', '.main'].every(s => { const t = getComputedStyle(document.querySelector(s)).transform; return t === 'none' || t === 'matrix(1, 0, 0, 1, 0, 0)'; })"))
    ev('__ullimBackStart(); __ullimBackProgress(.5)'); r = ev('__ullimBack()'); time.sleep(.6)
    check('back_commit', r and ev('__ullim.NAV.view') == 'home', ev('__ullim.NAV.view'))
    check('back_state_home', ev('window.__back') is False)
    ev('__ullim.openPlayer()'); settle(pg)
    check('back_state_player', ev('window.__back') is True)
    ev('__ullimBackStart(); __ullimBackProgress(.6)')
    ty = ev("new DOMMatrix(getComputedStyle(document.getElementById('player')).transform).m42")
    check('player_preview_sinks', ty > 4, ty)
    ev('__ullimBackCancel()'); settle(pg)
    check('player_preview_cancel', ev('__ullim.PL.open && !document.getElementById("player").style.transform'))
    ev('__ullimBackStart(); __ullimBackProgress(.6); __ullimBack()'); settle(pg)
    check('player_preview_commit', ev('!__ullim.PL.open && document.getElementById("player").hidden'))
    # 메뉴 · 대화상자도 뒤로 가기로
    ev("document.querySelector('#btnAdd, #plAdd, .topbar button[title]').click()"); time.sleep(.3)
    if ev("!!document.querySelector('.menu')"):
        check('back_state_menu', ev('window.__back') is True)
        ev('__ullimBack()'); time.sleep(.3); check('back_closes_menu', not ev("!!document.querySelector('.menu')"))
    check('back_exits_home', ev('__ullimBack()') is False)
    check('back_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def keep(pg, name):
    if os.environ.get('SHOTS'): pg.screenshot(path=f"{os.environ['SHOTS']}/{name}.png")
def pip_and_sleep(b):
    pg, cdp = page(b, 412, 915, pre="window.__fakeInsets = { t: 44, r: 0, b: 20, l: 0 };")
    ev = pg.evaluate
    check('insets_used', ev("getComputedStyle(document.documentElement).getPropertyValue('--sat').trim()") == '44px')
    ev('__ullimInsets({ t: 0, r: 0, b: 0, l: 60 })'); check('insets_change', ev("getComputedStyle(document.documentElement).getPropertyValue('--sal').trim()") == '60px')
    ev('__ullimInsets({ t: 44, r: 0, b: 0, l: 0, kb: 1 })'); check('keyboard_hides_bars', ev("document.documentElement.classList.contains('kb') && (n => !n || getComputedStyle(n).display === 'none' || getComputedStyle(n).visibility === 'hidden')(document.querySelector('.bnav'))"))
    ev('__ullimInsets({ t: 44, r: 0, b: 20, l: 0, kb: 0 })'); check('keyboard_gone', ev("!document.documentElement.classList.contains('kb') && getComputedStyle(document.querySelector('.bnav')).display !== 'none'"))
    ev("__ullim.openPlayer('lyr')"); settle(pg); pg.wait_for_function("document.querySelectorAll('#lyBody .ly').length > 5", timeout=6000)
    ev("__ullimCommand('seek', '5000')"); time.sleep(.5)
    check('lyric_line', ev("(document.querySelector('.ly.on') || {}).textContent") == '가사 줄 3', ev("(document.querySelector('.ly.on') || {}).textContent"))
    # 줄어드는 동안(창은 아직 큼): 맨 위 2:1 자리에 작은 창 모습 그대로 → 다 줄어들어도 글자 · 그림의 자리가 (너비에 견줘) 같음
    ev('__ullimPip(true)'); time.sleep(.5); boxes = "['pipL1', 'pipS', 'pipArt', 'pipFill'].map(k => { const r = document.getElementById(k).parentNode.id === 'pip' || k !== 'pipFill' ? document.getElementById(k).getBoundingClientRect() : document.getElementById(k).parentNode.getBoundingClientRect(); return [r.left, r.top, r.height].map(v => v / innerWidth); })"
    big = ev(boxes); check('pip_grow_box', ev("(r => r.top === 0 && Math.abs(r.height - innerWidth / 2) < 1)(document.getElementById('pip').getBoundingClientRect())")); keep(pg, 'pip-big')
    pg.set_viewport_size({'width': 206, 'height': 103}); time.sleep(.3); small = ev(boxes); keep(pg, 'pip-small')
    check('pip_grow_same', max(abs(x - y) for u, v in zip(big, small) for x, y in zip(u, v)) < 0.03, [big, small])
    pg.set_viewport_size({'width': 300, 'height': 169}); time.sleep(.5)
    check('pip_shows_lyrics', ev("document.getElementById('pipL1').textContent").startswith('가사 줄'), ev("document.getElementById('pipL1').textContent"))
    check('pip_hides_app', ev("getComputedStyle(document.querySelector('.app')).display") == 'none')
    a = ev("document.getElementById('pipL1').textContent"); time.sleep(2.3)
    check('pip_lyrics_advance', ev("document.getElementById('pipL1').textContent") != a)
    check('pip_text_fits', ev("(() => { const a = document.getElementById('pipL2').getBoundingClientRect(), b = document.getElementById('pipS').getBoundingClientRect(); return a.bottom <= b.top + 1 && b.bottom <= innerHeight; })()"))
    pg.set_viewport_size({'width': 412, 'height': 915}); ev('__ullimPip(false)'); time.sleep(.5)
    check('pip_restores', ev("getComputedStyle(document.querySelector('.app')).display") != 'none' and ev('__ullim.PL.open'))
    # 수면 타이머: 15분 → 알림에 시각을 보냄, 더하기, 이 곡까지, 끄기
    sleeps = lambda: ev("__bridge.filter(x => x[0] === 'sleep').map(x => x[1])")
    ev("__ullimCommand('sleepAdd', '15')"); time.sleep(.2); s = sleeps()[-1]
    check('sleep_add', s.get('at') and 14 * 60000 < s['at'] - time.time() * 1000 < 16 * 60000, s)
    box = ev("(() => { const a = document.querySelector('.pbar').getBoundingClientRect(), b = document.getElementById('sleepBadge').getBoundingClientRect(), t = document.getElementById('sub').getBoundingClientRect(); return [b.width, b.top - a.top, a.bottom - b.bottom, b.left - t.right]; })()")
    check('sleep_label_inside_mini_player', box[0] > 20 and box[1] > 0 and box[2] > 0 and box[3] >= 0, box)
    ev("__ullimCommand('sleepAdd', '15')"); time.sleep(.2); s = sleeps()[-1]
    check('sleep_add_more', 29 * 60000 < s['at'] - time.time() * 1000 < 31 * 60000, s)
    ev("__ullimCommand('sleepOff')"); time.sleep(.2)
    check('sleep_off', not sleeps()[-1].get('at') and not sleeps()[-1].get('end'), sleeps()[-1])
    ev("__ullimCommand('sleepEnd')"); time.sleep(.2)
    check('sleep_end', sleeps()[-1].get('end') is True, sleeps()[-1])
    ev("__ullimCommand('seek', '23000')"); pg.wait_for_function('__ullim.engine.deck.a.paused', timeout=6000)
    check('sleep_end_stops_after_song', ev('__ullim.engine.deck.a.paused'))
    time.sleep(.3); check('sleep_end_cleared', not sleeps()[-1].get('end'), sleeps()[-1])
    check('pip_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def remote(b):
    """위젯 · 빠른 설정 버튼 · 바로 가기에서 오는 명령, 위젯에 보내는 상태"""
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    st = lambda: ev("(__bridge.filter(x => x[0] === 'widgets').pop() || [])[1]")
    time.sleep(.9); s = st()
    check('widget_state', s and s.get('fxOn') is True and len(s.get('presets', [])) >= 6, s)
    check('widget_colors', len(s['pal']) == 8 and all(re.fullmatch('#[0-9a-f]{6}', c) for c in s['pal']) and s['glass'] == 255, s)
    lum = lambda c: sum(w * (v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4) for w, v in zip((.2126, .7152, .0722), (int(c[i:i + 2], 16) / 255 for i in (1, 3, 5))))
    con = lambda a, b: (max(lum(a), lum(b)) + .05) / (min(lum(a), lum(b)) + .05)
    P = s['pal']; check('widget_contrast', con(P[2], P[3]) > 4.5 and con(P[6], P[7]) > 4.5 and con(P[0], '#ffffff') > 7 and con(P[4], '#16181d') > 7 and con(P[1], '#ffffff') > 4.5 and con(P[5], '#16181d') > 7, P)
    ev("__ullim.openSet('noti')"); time.sleep(.4)
    ev("[...document.querySelectorAll('.srow')].find(r => r.textContent.includes('위젯 바탕')).querySelector('[data-v=glass]').click()"); time.sleep(.3); check('widget_glass', st()['glass'] < 160, st()['glass'])
    ev("__ullimCommand('fx')"); time.sleep(.3)
    check('cmd_fx_off', ev('__ullim.S.fxOn') is False and st()['fxOn'] is False)
    ev("__ullimCommand('fx', 'on')"); time.sleep(.2); check('cmd_fx_on', ev('__ullim.S.fxOn') is True)
    pid = s['presets'][1]['id']; ev(f"__ullimCommand('preset', '{pid}')"); time.sleep(.7)
    check('cmd_preset', ev('__ullim.S.preset') == pid and st()['preset'] == pid, (ev('__ullim.S.preset'), st()))
    ev("__ullimCommand('pause')"); time.sleep(.2); ev("__ullimCommand('resume')"); time.sleep(.5)
    check('cmd_resume', not ev('__ullim.engine.deck.a.paused'))
    ev("__ullimCommand('shuffleAll')"); time.sleep(.6)
    check('cmd_shuffle_all', ev('__ullim.S.shuffle') is True and not ev('__ullim.engine.deck.a.paused'))
    ev("__ullimCommand('open', 'fx')"); time.sleep(.5); check('cmd_open_fx', ev('__ullim.NAV.view') == 'fx')
    ev("__ullimCommand('open', 'player')"); settle(pg); check('cmd_open_player', ev('__ullim.PL.open'))
    ev("__ullimCommand('open', 'recent')"); time.sleep(.7); check('cmd_open_recent', ev('__ullim.NAV.view') == (ev('__ullim.recentPl().tracks.length') and 'list' or 'home') and not ev('__ullim.PL.open'), ev('__ullim.NAV.view'))
    # 음성 비서 '○○ 틀어 줘' · 다른 기기에서 이어서 하기 · 앱이 닫힌 뒤 위젯에서 이어 듣기
    ev("window.__toasts = []; new MutationObserver(() => __toasts.push(document.getElementById('toast').textContent)).observe(document.getElementById('toast'), { childList: true, characterData: true, subtree: true })")
    names = ev('__ullim.allSongsPl().tracks.map(t => t.title || t.name)'); cur = lambda: ev('(t => t.title || t.name)(__ullim.engine.deck.track)')
    want = next(n for n in names if n != cur()); ev(f'__ullimCommand("playQuery", {json.dumps(want)})'); time.sleep(.7)
    check('cmd_play_query', cur() == want and not ev('__ullim.engine.deck.a.paused'), (cur(), want))
    ev("__ullimCommand('playQuery', '세상에없는노래')"); time.sleep(.3); check('cmd_play_query_none', cur() == want and ev("__toasts.some(t => t.includes('세상에없는노래'))"), ev('__toasts'))
    two = next(n for n in names if n != want); o = {'title': two, 'artist': '', 'pos': 9000, 'dur': 20000, 'playing': True, 'preset': 'hall'}
    ev(f"__ullimCommand('handoff', {json.dumps(json.dumps(o))})"); t0 = time.time()
    try: pg.wait_for_function('__ullim.engine.deck.a.currentTime > 8.5', timeout=5000)
    except Exception: pass
    at = ev('__ullim.engine.deck.a.currentTime')
    check('cmd_handoff', cur() == two and 8.5 < at < 12 and ev('__ullim.S.preset') == 'hall', (cur(), two, at, ev('__ullim.S.preset'), ev('(a => [a.paused, a.readyState, a.error && a.error.message, a.currentSrc])(__ullim.engine.deck.a)'), time.time() - t0))
    ev("""__ullimCommand('handoff', JSON.stringify({ title: '없는 곡', artist: 'x', pos: 1 }))"""); time.sleep(.3); check('cmd_handoff_none', cur() == two and ev("__toasts.some(t => t.includes('없는 곡'))"), ev('__toasts'))
    ev("__ullim.S.lastKey = __ullim.engine.deck.track.key; __ullim.S.lastPos = 6; __ullim.pls && __ullimCommand('stop')"); time.sleep(.2)
    ev("__ullimPipFail(); __ullimTile(2)"); time.sleep(.2); check('pip_fail_tile_toast', ev("__toasts.some(t => t.includes('작은 창')) || __toasts.some(t => t.includes('빠른 설정'))"), ev('__toasts'))
    # 색: 시스템 색 · 스포이트
    ev("__ullim.S.accent = 'system'; __ullim.applyTheme()"); c = ev("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")
    ev("__ullimPalette('#d0503a')"); time.sleep(.1); c2 = ev("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")
    check('system_color', c.startswith('#') and c2.startswith('#') and c != c2, (c, c2))
    # 앨범 그림을 바꾸는 사이에 재생을 누름 (앱이 닫힌 뒤 위젯으로 이어 듣기) → 나중에 닿는 그림 소식이 옛 '멈춤'을 싣지 않아야 함
    ev("(() => { const f = FileReader.prototype.readAsDataURL; window.__slow = f; FileReader.prototype.readAsDataURL = function (b) { setTimeout(() => f.call(this, b), 900); }; })()")
    k = ev("__ullim.list.findIndex((t, i) => i !== __ullim.P.index && /cbr_v23|m4a|flac/.test(t.key))"); ev(f"__np.length = 0; __ullim.playIndex({k}, {{ autoplay: false }})"); time.sleep(.35); ev("__ullimCommand('resume')")
    try: pg.wait_for_function('__np.some(x => x.art)', timeout=6000)
    except Exception: pass
    time.sleep(.2); np = ev("__np.map(x => [x.title, x.playing, !!x.art])"); check('late_art_keeps_playing', not ev('__ullim.engine.deck.a.paused') and any(x[2] for x in np) and np[-1][1] is True and all(x[1] for x in np if x[2]), np)
    ev("void (FileReader.prototype.readAsDataURL = window.__slow)")
    # 휴대폰의 밝은 · 어두운 화면: '시스템' 테마만 따라감 (웹뷰의 prefers-color-scheme 와 상관없이)
    th = lambda: ev('document.documentElement.dataset.theme')
    ev("__ullimNight(false)"); a1 = th(); ev("__ullimNight(true)"); a2 = th(); ev("__ullim.S.theme = 'light'; __ullim.applyTheme(); __ullimNight(true)"); a3 = th()
    ev("__ullim.S.theme = 'dark'; __ullim.applyTheme(); __ullimNight(false)"); a4 = th(); ev("__ullim.S.theme = 'system'; __ullim.applyTheme()"); a5 = th()
    check('phone_night', [a1, a2, a3, a4, a5] == ['light', 'dark', 'light', 'dark', 'light'], (a1, a2, a3, a4, a5))
    check('remote_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def song_change(b):
    """곡이 저절로 넘어갈 때(앱이 뒤에 있을 때도): '멈춤'으로 깜빡이지 않고 제목 · 그림 · 색이 한꺼번에 (다음 곡의 그림은 곡이 끝나 갈 때 미리 만들어 둠)"""
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    ev("""(() => { const T = window.__t = { np: [], wid: [], cls: [] };
      for (const [q, k, f] of [[window.__np, 'np', x => x], [window.__bridge, 'wid', x => x[0] === 'widgets' ? x[1] : null]]) { const o = q.push; q.push = (...x) => { for (const v of x) { const y = f(v); if (y) T[k].push([performance.now(), y]); } return o.apply(q, x); }; }
      new MutationObserver(() => T.cls.push(document.body.classList.contains('playing'))).observe(document.body, { attributes: true, attributeFilter: ['class'] }); })()""")
    for i, name in ((0, ''), (1, 'hidden_')):
        ev(f'__ullim.playIndex({i})'); pg.wait_for_function('__ullim.engine.deck.a.currentTime > .3 && __ullim.engine.deck.a.duration > 5', timeout=6000)
        if name: ev("Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))")
        ev('__ullim.engine.deck.a.currentTime = __ullim.engine.deck.a.duration - 3'); time.sleep(.5)
        ev('(() => { __t.np.length = __t.wid.length = __t.cls.length = 0; })()')
        try: pg.wait_for_function(f'__ullim.P.index === {i + 1} && __t.np.some(x => x[1].art !== undefined)', timeout=9000)
        except Exception: pass
        time.sleep(.3)
        r = ev("""(() => { const n = __t.np, a = n.find(x => x[1].art !== undefined); if (!a) return null; const t0 = n[0][0];
          return { n: n.length, wait: n[0][1].wait, paused: n.some(x => !x[1].playing) || __t.cls.includes(false), art: Math.round(a[0] - t0), bytes: a[1].art.length, end: a[1].wait, same: a[1].title === n[0][1].title, color: __t.wid.map(x => Math.round(x[0] - a[0])) }; })()""")
        check(name + 'change_no_pause_flash', r and not r['paused'], r)
        check(name + 'change_all_at_once', r and r['n'] == 2 and r['wait'] is True and r['end'] is False and r['same'] and r['bytes'] > 1000 and r['art'] < 100 and all(x <= 5 for x in r['color']), r)
    check('change_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def position(b):
    """곡 안에서 자리를 옮기면 알림 · 잠금 화면 · 위젯의 위치도 바로: '이전 곡'(처음부터), 이어 듣기(중간부터)"""
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    last = "(n => ({ pos: n.position, playing: n.playing, real: Math.round(__ullim.engine.deck.a.currentTime * 1000) }))(__np[__np.length - 1])"
    held = '__ullim.P.lastPush = Date.now()'                        # 30초마다 맞추는 것이 끼어들지 않게
    ev('__ullim.playIndex(0)'); pg.wait_for_function('__ullim.engine.deck.a.currentTime > .3 && __ullim.engine.deck.a.duration > 5', timeout=6000)
    ev(f"{held}; __ullimCommand('seek', '8000')"); time.sleep(.4); r = ev(last); check('seek_position', 7500 < r['pos'] < 9500, r)
    ev(f"{held}; __ullimCommand('prev')"); time.sleep(.5); r = ev(last); check('prev_restarts_position', r['pos'] < 1200 and r['playing'], r)
    ev(f'{held}; void __ullim.playIndex(1, {{ startAt: 7 }})'); pg.wait_for_function('!__ullim.engine.deck.a.paused && __ullim.engine.deck.a.currentTime > 7.4', timeout=6000); r = ev(last); check('resume_position', r['pos'] > 6500 and r['playing'], r)
    check('position_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def covered(b):
    """재생 화면이 덮은 동안 밑의 화면은 낭독도 Tab 도 닿지 않지만 그림과 층은 그대로 → 다 열린 때 · 닫기 시작할 때 다시 그리는 조각이 몇 개 안 됨
       (숨기거나 inert 를 달면 스크롤 상자가 꺼져 온 화면을 새로 그림)"""
    under = "(ids => ids.map(i => { const n = document.getElementById(i); return [i, n.getAttribute('aria-hidden'), n.inert, getComputedStyle(n).visibility]; }))"
    for w, h, phone in ((412, 915, True), (1280, 800, False)):
        pg, cdp = page(b, w, h, phone=phone, scale=2 if phone else 1)
        ev, k = pg.evaluate, 'phone' if phone else 'pc'
        ids = ['main', 'bnav', 'pbar'] if phone else ['main', 'side']
        ev("__ullim.go('home'); document.getElementById('viewHome').style.minHeight = '1600px'"); pg.wait_for_timeout(1200)      # 밀 것이 있어야 스크롤 상자

        def redraws(js, wait, start, end):
            f = os.path.join(os.environ.get('TMPDIR', '/tmp'), f'ullim_trace_{os.getpid()}.json')
            b.start_tracing(page=pg, path=f, categories=['cc', 'devtools.timeline', 'blink.user_timing']); pg.wait_for_timeout(200)
            ev(f"(() => {{ performance.mark('GO'); {js} }})()"); pg.wait_for_timeout(wait); b.stop_tracing()
            e = json.load(open(f))['traceEvents']; os.remove(f); t0 = next(x['ts'] for x in e if x['name'] == 'GO')
            return sum(x['name'] == 'RasterTask' and x.get('ph') == 'X' and start * 1000 <= x['ts'] - t0 < end * 1000 for x in e)
        n = redraws('__ullim.openPlayer();', 1500, 350, 1300); check(k + '_open_ends_quietly', n <= 8, n)
        r = ev(f'{under}({json.dumps(ids)})'); check(k + '_under_hidden_from_readers', all(x[1:] == ['true', False, 'visible'] for x in r), r)
        if not phone: check('pc_bar_stays', ev("!document.getElementById('pbar').hasAttribute('aria-hidden')"))
        n = redraws('__ullim.closePlayer();', 500, 0, 120); check(k + '_close_redraws_little', n <= 5, n)
        settle(pg); pg.wait_for_timeout(200); r = ev(f'{under}({json.dumps(ids)})'); check(k + '_under_back', all(x[1:] == [None, False, 'visible'] for x in r), r)
        # 글쇠: 누른 것이 밑에 남지 않고, Tab 을 아무리 눌러도 덮인 곳에는 안 들어감
        ev("document.querySelector('#main button:not([hidden])').focus()"); ev('__ullim.openPlayer()'); settle(pg); pg.wait_for_timeout(400)
        r = ev("document.activeElement === document.body"); check(k + '_focus_leaves_under', r, ev('document.activeElement.outerHTML.slice(0, 90)'))
        at = []
        for _ in range(26):
            pg.keyboard.press('Tab'); at.append(ev("(n => n === document.body ? '-' : n.closest('#player') ? 'player' : (n.closest('[aria-hidden]') || n.closest('#pbar, .toast, .modal') || n).id)(document.activeElement)"))
        check(k + '_tab_stays_out', at.count('player') > 5 and not set(at) - ({'player', '-'} if phone else {'player', '-', 'pbar'}), at)
        ev('__ullim.closePlayer()'); settle(pg); r = ev(f'{under}({json.dumps(ids)})'); check(k + '_under_back_after_tab', all(x[1:] == [None, False, 'visible'] for x in r), r)
        # 밝게 ↔ 어둡게: 색을 한 번에 바꿈 (0.2초 물들이기가 켜져 있으면 그동안 온 화면을 장면마다 다시 그림)
        r = ev("""(async () => { __ullim.openPlayer(); await new Promise(r => setTimeout(r, 900)); const out = [];
            for (const t of ['light', 'dark']) { __ullim.S.theme = t; __ullim.applyTheme(); document.body.offsetWidth; const a = document.getAnimations().filter(x => x.transitionProperty && !/transform|opacity/.test(x.transitionProperty)).length;
                await new Promise(r => setTimeout(r, 300)); out.push([document.documentElement.dataset.theme, a, document.documentElement.classList.contains('swap')]); } __ullim.closePlayer(); return out; })()""")
        check(k + '_theme_at_once', r == [['light', 0, False], ['dark', 0, False]], r); settle(pg)
        check(k + '_covered_no_errors', not pg.errs, pg.errs[:3])
        pg.context.close()


def layouts(b):
    """화면 크기마다: 가로로 넘치지 않고, 재생 화면의 단추가 모두 화면 안에"""
    for name, w, h in (('phone', 412, 915), ('small', 344, 720), ('fold', 820, 900), ('fold_land', 880, 700), ('land', 880, 400), ('flip_cover', 400, 370), ('popup', 380, 460), ('tablet', 1280, 800)):
        pg, cdp = page(b, w, h)
        ev = pg.evaluate
        over = {}
        for v in ('home', 'fx', 'eq', 'set'):
            ev(f"__ullim.go('{v}')"); time.sleep(.32)
            o = ev("(() => { const s = document.querySelector('.scroller'); return s.scrollWidth - s.clientWidth; })()")
            if o > 1: over[v] = o
        check(f'{name}_no_overflow', not over, over)
        for tab in ('null', "'queue'", "'lyr'"):
            ev(f'__ullim.openPlayer({tab})'); settle(pg); ev(f'__ullim.setPlayerTab({tab})'); time.sleep(.35)
            out = ev("""[...document.querySelectorAll('.pl-ctrl button, .pl-tabs button, .pl-foot .rb, .pbar .play')].filter(n => n.offsetParent && !n.closest('[aria-hidden]')).map(n => { const r = n.getBoundingClientRect(); return [n.id || n.title || n.textContent, r.left, r.top, r.right, r.bottom, r.width]; }).filter(r => r[1] < -1 || r[2] < -1 || r[3] > innerWidth + 1 || r[4] > innerHeight + 1 || r[5] < 20)""")
            check(f'{name}_player_{tab}_fits', not out, out[:3])
            hit = ev("""(() => { const p = [...document.querySelectorAll('.pl-ctrl .play, .pbar .play')].find(n => n.offsetParent && !n.closest('[aria-hidden]') && n.getBoundingClientRect().width > 20); if (!p) return 'none'; const r = p.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return p.contains(e); })()""")
            check(f'{name}_player_{tab}_play_reachable', hit is True, hit)
        ev('__ullim.closePlayer()'); settle(pg)
        check(f'{name}_no_errors', not pg.errs, pg.errs[:3])
        pg.context.close()


# 캔버스를 되읽을 때마다(PNG · JPEG 로 바꾸기, 점 읽기) 적기: [방법, 폭, 높이, CPU 캔버스인지]. GPU 캔버스를 되읽으면 그래픽 장치와 화면이 다 그릴 때까지 멈춤
READS = """window.__reads = []; { const cpu = new WeakMap();
  for (const C of [HTMLCanvasElement, OffscreenCanvas]) {
    const get = C.prototype.getContext; C.prototype.getContext = function (t, a) { if (!cpu.has(this)) cpu.set(this, !!(a && a.willReadFrequently)); return get.call(this, t, a); };
    for (const k of ['toDataURL', 'toBlob', 'convertToBlob']) { const f = C.prototype[k]; if (f) C.prototype[k] = function (...a) { __reads.push([k, this.width, this.height, cpu.get(this)]); return f.apply(this, a); }; } }
  for (const C of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D]) { const f = C.prototype.getImageData; C.prototype.getImageData = function (...a) { __reads.push(['getImageData', this.canvas.width, this.canvas.height, cpu.get(this.canvas)]); return f.apply(this, a); }; } }"""


def reads_ok(pg, name, need=lambda r: True):
    r = pg.evaluate('__reads.splice(0)'); check(name, need(r) and all(x[3] for x in r), r)


LENS = lambda r: any(x[0] == 'toDataURL' for x in r)                              # 유리 지도를 만들었는지
BIG = lambda r: any(x[0] == 'convertToBlob' and x[1] > 200 for x in r)            # 큰 앨범 그림(PNG 는 줄여서 JPEG 로)을 만들었는지


def song_slide(b):
    """재생 화면에서 곡을 넘길 때: 휴대폰은 그림 카드의 자리만 바꿈(투명도를 걸면 카드를 통째로 다시 칠함), 그림을 줄이며 GPU 에서 되읽지 않음, 가려진 홈의 색은 그림이 다 넘어간 뒤에"""
    cards = """i => new Promise(done => { void __ullim.playIndex(i); setTimeout(() => { const g = document.querySelector('.pl-art.ghost'), n = [document.getElementById('pArt'), g].filter(Boolean);
        done({ moving: n.map(x => x.getAnimations().length), fade: n.some(x => x.getAnimations().some(a => a.effect.getKeyframes().some(k => 'opacity' in k))) }); }, 90); })"""
    place = """js => { const box = n => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.width]; }, a = document.getElementById('pArt'), was = box(a); eval(js);
        const g = document.querySelector('.pl-art.ghost'); if (!g) return { was, at: null }; const all = [...g.getAnimations(), ...a.getAnimations()];
        const at = [0, 60, 120, 200].map(t => { all.forEach(x => { x.pause(); x.currentTime = t; }); return [box(g), box(a)]; }); all.forEach(x => x.play()); return { was, at }; }"""
    amb, art = "document.documentElement.style.getPropertyValue('--amb')", "(() => { const n = document.getElementById('pArt'); return [n.classList.contains('noart'), getComputedStyle(n).backgroundColor, !document.getElementById('pArtImg').hidden]; })()"
    pg, cdp = page(b, 412, 915, pre=READS)
    ev = pg.evaluate
    ev('__ullim.openPlayer()'); settle(pg); time.sleep(.5)
    before, was, with_art = ev(amb), ev('__ullim.P.color'), ev(art)
    r = ev(cards, 0); check('slide_two_cards', r['moving'] == [1, 1], r); check('slide_phone_no_fade', not r['fade'], r)
    pg.wait_for_function(f"__ullim.P.color && __ullim.P.color !== {json.dumps(was)}", timeout=3000)
    check('slide_home_colour_waits', ev(amb) == before, [ev(amb), before]); time.sleep(.6)
    check('slide_ghost_gone', ev("!document.querySelector('.pl-art.ghost') && !document.getElementById('pArt').getAnimations().length"))
    reads_ok(pg, 'slide_reads_on_cpu', BIG)
    pg.wait_for_function(f'{amb} === __ullim.lights()[0]', timeout=3000); check('slide_home_colour_after', True)
    check('art_card_plain', with_art[0] is False and with_art[2] and ev(art) == with_art, [with_art, ev(art)])      # 앨범 색이 달라도 카드 바탕은 그대로
    ev('void __ullim.playIndex(3)'); time.sleep(.9); r = ev(art); check('no_art_card_tinted', r[0] is True and not r[2] and r[1] != with_art[1], r)
    ev('void __ullim.playIndex(1)'); time.sleep(.9)
    r = ev(place, "void __ullim.playIndex(2)"); check('slide_starts_in_place', all(abs(x - y) < 1.1 for x, y in zip(r['was'], r['at'][0][0])), r)      # 떠나는 그림이 처음에 튀지 않음
    gaps = [b[0] - a[0] for a, b in r['at']]; check('slide_same_pace', max(gaps) - min(gaps) < 14 and r['at'][3][0][0] < r['was'][0] - 200, gaps); time.sleep(.6)                 # 두 장이 붙어 있는 듯 함께 (들어오는 그림이 .94 배에서 커지는 만큼만 다름)
    r = ev(place, "__ullim.setPlayerTab('queue')"); check('tab_art_leaves_in_place', r['at'] and all(abs(x - y) < 1.1 for x, y in zip(r['was'], r['at'][0][0])), r); time.sleep(.4)
    check('tab_art_ghost_gone', ev("document.querySelectorAll('.pl-art').length") == 1); ev('__ullim.setPlayerTab(null)'); time.sleep(.4)
    ev('void __ullim.playIndex(0)'); time.sleep(.5); ev('__ullim.closePlayer()'); settle(pg); pg.wait_for_function(f'{amb} === __ullim.lights()[0]', timeout=3000); check('close_soon_home_colour', True)
    check('slide_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()
    pg, cdp = page(b, 1280, 800, phone=False)
    ev = pg.evaluate
    ev('__ullim.openPlayer()'); time.sleep(.6); r = ev(cards, 0); check('slide_pc_fades', r['moving'] == [1, 1] and r['fade'], r)      # PC 는 조금만 움직이므로 서서히 사라짐
    check('slide_pc_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def next_art(b):
    """재생 화면에서 곡을 넘길 때 새 그림 카드가 빈 채로 들어오지 않음: 앞뒤 곡의 작은 그림은 미리 꺼내 두고, 조금 들은 뒤에는 다음 곡의 큰 그림까지 (그러면 작은 그림을 거치지 않음)"""
    more = [dict(SONGS[i], key=M + '../media/' + SONGS[i]['name'], title=f'또 {SONGS[i]["title"]}') for i in (0, 2, 1)]                                              # 그림이 있는 곡들 (아직 본 적 없는 이름으로) → 5 · 6 · 7번째
    for k, w, h in (('phone', 412, 915), ('pc', 1280, 800)):
        pg, cdp = page(b, w, h, phone=k == 'phone')
        ev, songs = pg.evaluate, more if k == 'phone' else [dict(s, key='/media?p=' + s['key']) for s in more]
        def known(fn, *idx):
            """그 곡들의 그림이 준비될 때까지 6초 기다림 → True, 아니면 준비되지 않은 곡들"""
            for _ in range(60):
                left = ev(f"import('/web/js/thumbs.js').then(m => {list(idx)}.filter(i => !(m.{fn} && m.{fn}(__ullim.list[i].key))))")
                if not left: return True
                time.sleep(.1)
            return left
        ev(f'__ullim.addItems({json.dumps(songs)}, {{ play: false }})')
        ev("""(() => { const n = document.getElementById('pArt'), img = document.getElementById('pArtImg'), T = window.__t = { blank: 0, src: 0 };
          new MutationObserver(() => { if (n.classList.contains('noart')) T.blank++; }).observe(n, { attributes: true, attributeFilter: ['class'] });
          new MutationObserver(() => { T.src++; }).observe(img, { attributes: true, attributeFilter: ['src'] }); })()""")
        ev('void __ullim.playIndex(4)'); time.sleep(.4); ev('__ullim.openPlayer()')
        r = known('peek', 5, 6, 7); check(f'{k}_near_art_ready', r is True, r)
        ev('__t.blank = 0')
        for i in (5, 6, 7): ev(f'void __ullim.playIndex({i})'); time.sleep(.5)
        r = ev('__t.blank'); check(f'{k}_cards_have_art', r == 0, r)
        ev('void __ullim.playIndex(4)'); pg.wait_for_function('__ullim.engine.deck.a.currentTime > .1 && __ullim.engine.deck.a.duration > 5', timeout=6000)
        for i in (0, 1, 2): ev(f"import('/web/js/thumbs.js').then(m => m.bigArt(__ullim.list[{i}].key))")                                                      # 큰 그림은 셋만 기억 → 앞에서 본 것은 잊음
        ev('__ullim.engine.deck.a.currentTime = 5.2'); r = known('peekBig', 5); check(f'{k}_next_big_ready', r is True, r)
        ev('__t.src = 0; void __ullim.playIndex(5)'); time.sleep(.9); r = ev("[__t.src, document.getElementById('pArtImg').src === __ullim.P.artUrl]"); check(f'{k}_big_art_at_once', r == [1, True], r)
        check(f'{k}_next_art_no_errors', not pg.errs, pg.errs[:3])
        pg.context.close()


def unfold(b):
    """폴드를 접고 펴기 · 돌리기 · PC 창 크기 바꾸기: 유리 지도를 GPU 에서 되읽지 않음. 재생 화면은 열린 채 새 크기에 맞고 노래는 이어짐"""
    pg, cdp = page(b, 412, 915, pre=READS)
    ev = pg.evaluate
    reads_ok(pg, 'start_reads_on_cpu', LENS)
    ev('window.__mark = 7; __ullim.openPlayer()'); settle(pg)
    for name, w, h in (('unfold', 852, 883), ('fold', 412, 915), ('turn', 915, 412), ('turn_back', 412, 915)):
        pg.set_viewport_size({'width': w, 'height': h}); time.sleep(.45); reads_ok(pg, f'{name}_reads_on_cpu', LENS)
        box = ev("(() => { const r = document.getElementById('player').getBoundingClientRect(), p = document.querySelector('.pl-ctrl .play').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, p.bottom <= innerHeight && p.right <= innerWidth && p.width > 20]; })()")
        check(f'{name}_player_fits', box == [0, 0, w, h, True], box)
    check('unfold_keeps_playing', ev('window.__mark === 7 && __ullim.PL.open && !__ullim.engine.deck.a.paused'))
    check('unfold_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()
    pg, cdp = page(b, 1280, 800, phone=False, pre=READS)
    pg.evaluate('__reads.length = 0'); pg.set_viewport_size({'width': 1100, 'height': 700}); time.sleep(.45); reads_ok(pg, 'window_resize_reads_on_cpu', LENS)
    check('window_resize_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


# 1초 동안 캔버스마다 무엇을 몇 번 그리는지: { 캔버스 이름: { clearRect: 장 수, fill · stroke: 경로를 칠한 수, fillRect: 네모 수 } }
DRAWS = """ms => new Promise(done => { const C = CanvasRenderingContext2D.prototype, old = {}, n = {};
  for (const k of ['clearRect', 'fill', 'stroke', 'fillRect']) { old[k] = C[k]; C[k] = function (...a) { const c = n[this.canvas.id] = n[this.canvas.id] || {}; c[k] = (c[k] || 0) + 1; return old[k].apply(this, a); }; }
  setTimeout(() => { Object.assign(C, old); done(n); }, ms); })"""


def listening(b):
    """듣는 동안의 그리기: 물결은 CPU 캔버스에, 휴대폰에서 다음 트랙 · 가사를 보는 동안은 쉼. PC 왼쪽 메뉴의 막대는 네모로만(경로는 그래픽 장치에서 몇 배 비쌈), 화면 바꾸기는 옛 화면이 흐려지며"""
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    ev("__ullim.S.repeat = 'one'; __ullim.openPlayer()"); settle(pg); time.sleep(.6)
    r = ev(DRAWS, 1000); w = r.get('pWave', {})
    check('wave_draws', 20 <= w.get('clearRect', 0) <= 36 and set(r) <= {'pWave'}, r)                                   # 앨범 그림 위의 막대 파형은 1.5.1 에서 없앰
    check('wave_on_cpu', ev("document.getElementById('pWave').getContext('2d').getContextAttributes().willReadFrequently") is True)
    for tab in ('queue', 'lyr'):
        ev(f"__ullim.engine.deck.a.playbackRate = .25; __ullim.setPlayerTab('{tab}')"); time.sleep(1.6); r = ev(DRAWS, 1000)      # 24초짜리 시험 곡을 1분 36초짜리처럼
        check(f'{tab}_wave_rests', 5 <= r.get('pWave', {}).get('clearRect', 0) <= 12, r)       # 물결은 쉬고 노래가 흐르는 걸음(화면 점 반 개씩, js/flow.js)만
        ev('__ullim.engine.deck.a.playbackRate = 1')
        ev('__ullim.setPlayerTab(null)'); time.sleep(.5); r = ev(DRAWS, 500); check(f'{tab}_wave_back', r.get('pWave', {}).get('clearRect', 0) >= 11, r)
    check('listening_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()
    pg, cdp = page(b, 1280, 800, phone=False)
    ev = pg.evaluate
    time.sleep(.6); v = ev(DRAWS, 1000).get('viz', {})
    check('side_bars_are_plain_rects', 20 <= v.get('clearRect', 0) <= 36 and v.get('fillRect', 0) > 300 and not v.get('fill') and not v.get('stroke'), v)
    for a, z in (('home', 'fx'), ('fx', 'lyr'), ('lyr', 'home'), ('home', 'list')):
        ev(f"__ullim.go('{a}')"); time.sleep(.45)
        r = ev("""([a, z]) => { const id = v => document.getElementById('view' + v[0].toUpperCase() + v.slice(1)), box = n => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.width].map(Math.round); }, o = id(a), was = box(o); __ullim.go(z);
          return { was, now: box(o), leaving: o.classList.contains('leaving'), moving: [o, id(z)].map(n => n.getAnimations().length), text: o.innerText.trim().length }; }""", [a, z])
        check(f'pc_{a}_to_{z}_fades', r['leaving'] and r['was'] == r['now'] and r['moving'] == [1, 1] and r['text'] > 0, r); time.sleep(.3)
        check(f'pc_{a}_gone', ev("a => { const n = document.getElementById('view' + a[0].toUpperCase() + a.slice(1)); return n.hidden && !n.classList.contains('leaving') && !n.style.top && !n.getAnimations().length; }", a))
    check('pc_pages_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()


def rushed(b):
    """재빨리 오갈 때: 앞의 움직임이 끝나기 전에 시작한 움직임은 그때 보이던 모습에서 이어서 감 (밀려 보이거나, 튀거나, 번쩍이지 않음)"""
    look = "const id = v => document.getElementById('view' + v[0].toUpperCase() + v.slice(1)), look = n => { const c = getComputedStyle(n), m = new DOMMatrix(c.transform); return [+c.opacity, m.m41, m.m42, m.a]; }, card = document.getElementById('pArt');"
    held = "const hold = (n, t) => n.getAnimations().forEach(a => { a.pause(); a.currentTime = t; (window.__held = window.__held || []).push(a); });"      # 움직임을 시작한 지 t ms 된 때에 멈춰 둠
    resume = "window.__held.splice(0).forEach(a => { if (a.playState === 'paused') a.play(); })"
    near = lambda x, y, d=1.5: x and y and all(abs(i - j) <= (d if k in (1, 2) else .02) for k, (i, j) in enumerate(zip(x, y)))
    for k, w, h in (('phone', 412, 915), ('pc', 1280, 800)):
        pg, cdp = page(b, w, h, phone=k == 'phone')
        ev = pg.evaluate
        for a, z in (('home', 'fx'), ('set', 'eq'), ('home', 'list')):
            ev(f"__ullim.go('{a}', {{ motion: false }})"); time.sleep(.3)
            r = ev(f"""([a, z]) => {{ {look} {held} const A = id(a), Z = id(z), box = n => [n.offsetLeft, n.offsetTop, n.offsetWidth], rest = box(A);
              const hop = v => {{ const was = [look(A), look(Z)]; __ullim.go(v); [A, Z].forEach(n => hold(n, 0)); const now = [look(A), look(Z)]; [A, Z].forEach(n => hold(n, 70)); return {{ was, now }}; }};
              __ullim.go(z); [A, Z].forEach(n => hold(n, 70)); const back = hop(a), at = box(A), clean = !A.classList.contains('leaving') && !A.style.left && Z.classList.contains('leaving'), again = hop(z);
              [A, Z].forEach(n => n.getAnimations().forEach(x => x.play())); return {{ rest, at, clean, back, again }}; }}""", [a, z])
            check(f'{k}_{a}_{z}_back_in_place', r['rest'] == r['at'] and r['clean'], r)
            for s in ('back', 'again'): check(f'{k}_{a}_{z}_{s}_goes_on', all(near(x, y) for x, y in zip(r[s]['was'], r[s]['now'])), r[s])
            time.sleep(.45); r = ev(f"""([a, z]) => {{ {look} const A = id(a), Z = id(z); return [A.hidden, A.className.includes('leaving'), A.style.left, A.getAnimations().length, Z.hidden, Z.getAnimations().length, look(Z)]; }}""", [a, z])
            check(f'{k}_{a}_{z}_ends_clean', r == [True, False, '', 0, False, 0, [1, 0, 0, 1]], r)
        ev("__ullim.go('home', { motion: false }); __ullim.openPlayer()"); settle(pg); time.sleep(.5)
        r = ev(f"""async () => {{ {look} {held} const next = i => {{ void __ullim.playIndex(i); }}, tick = () => new Promise(r => setTimeout(r, 0)), seen = async () => {{ for (let i = 0; i < 40 && !card.getAnimations().length; i++) await tick(); }};
          next(2); await seen(); hold(card, 90); const was = look(card), n = document.querySelectorAll('.pl-art.ghost').length; next(0); for (let i = 0; i < 200 && document.querySelectorAll('.pl-art.ghost').length === n; i++) await tick();
          const g = card.nextElementSibling; [g, card].forEach(x => hold(x, 0)); const out = look(g), into = look(card); [g, card].forEach(x => x.getAnimations().forEach(a => a.play())); return {{ was, out, into }}; }}""")
        check(f'{k}_song_again_goes_on', abs(r['was'][1]) > 30 and near(r['was'], r['out']), r); check(f'{k}_song_again_next_beside', abs(r['into'][1] - r['out'][1]) > (380 if k == 'phone' else 80), r)
        time.sleep(.6); check(f'{k}_song_again_clean', ev("[document.querySelectorAll('.pl-art.ghost').length, document.getElementById('pArt').getAnimations().length]") == [0, 0])
        if k == 'phone':                                                                                                      # 손가락: 들어오던 카드 · 화면을 바로 잡을 수 있음
            ev(f"async () => {{ {held} const card = document.getElementById('pArt'); void __ullim.playIndex(2); for (let i = 0; i < 40 && !card.getAnimations().length; i++) await new Promise(r => setTimeout(r, 0)); hold(card, 90); }}")
            was = ev(f'(() => {{ {look} return look(card); }})()'); drag(cdp, 330, 330, 270, 332, hold=.08, up=False); now = ev(f'(() => {{ {look} return look(card); }})()')
            check('card_caught_where_it_was', abs(was[1]) > 30 and abs(now[1] - (was[1] - 60)) < 3, [was, now])
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(.9)
            check('card_rests_after', ev(f'(() => {{ {look} return look(card); }})()') == [1, 0, 0, 1] and not ev("document.getElementById('pArt').style.transform"))
            rest = "document.getElementById('pArt').style.transform"; ev('__ullim.closePlayer()'); at_rest = ev(rest); settle(pg)                 # 곡이 넘어가는 도중에 닫아도 그림은 미니 플레이어의 그림 자리로
            for t, take in ((60, False), (440, True)):                                                                       # 열리는 도중의 옆으로 밀기: 처음엔 지나치고, 거의 다 열렸으면 바로 잡힘. 어느 쪽이든 열기는 제대로 끝남
                ev(f"(() => {{ {held} window.__held = []; __ullim.openPlayer(); hold(document.getElementById('player'), {t}); hold(document.getElementById('pArt'), {t}); }})()"); time.sleep(.05); drag(cdp, 240, 340, 180, 342, hold=.08, up=False)
                r = ev(f'(() => {{ {look} return [look(card)[1], document.documentElement.classList.contains("sheeting")]; }})()'); check(f'swipe_while_opening_{t}', abs(r[0] + 60) < 3 and not r[1] if take else r[1], r)
                cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); ev(resume); settle(pg); time.sleep(.5)
                check(f'opened_after_{t}', ev("[document.body.classList.contains('pl-open'), document.getElementById('player').getAnimations().length, document.getElementById('pArt').getAnimations().length, document.getElementById('pArt').style.transform]") == [True, 0, 0, ''])
                if not take: ev('__ullim.closePlayer()'); settle(pg)
            ev(f"async () => {{ {held} const card = document.getElementById('pArt'); void __ullim.playIndex(0); for (let i = 0; i < 40 && !card.getAnimations().length; i++) await new Promise(r => setTimeout(r, 0)); hold(card, 90); __ullim.closePlayer(); }}")
            r = ev(rest); check('close_mid_slide_same_place', r == at_rest and 'scale' in r, [r, at_rest]); settle(pg); ev('__ullim.openPlayer()'); settle(pg); time.sleep(.3)
            r = ev(f"""() => {{ {look} {held} __ullim.setPlayerTab(null); hold(card, 60); const was = look(card); __ullim.setPlayerTab('queue'); const g = document.querySelector('.pl-art.ghost'); hold(g, 0); const out = look(g); g.getAnimations().forEach(a => a.play()); return {{ was, out }}; }}""") if not ev("__ullim.setPlayerTab('queue')") else None
            check('tab_again_goes_on', r and .05 < r['was'][0] < .95 and near(r['was'], r['out']), r); ev('__ullim.setPlayerTab(null)'); time.sleep(.4)
            ev('__ullim.closePlayer()'); settle(pg); ev(f"(() => {{ {look} {held} __ullim.go('fx'); hold(id('fx'), 30); }})()")
            drag(cdp, 300, 700, 260, 702, hold=.08, up=False); r = ev(f"(() => {{ {look} return [id('fx').getAnimations().length, look(id('fx'))]; }})()"); check('page_caught_at_once', r[0] == 0 and abs(r[1][1] + 20) < 2, r)
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(.5)
        check(f'{k}_rushed_no_errors', not pg.errs, pg.errs[:3])
        pg.context.close()


def quiet(b):
    """움직임 줄이기 설정 · 화면이 가려졌을 때 그림을 쉬는지"""
    pg, cdp = page(b, 412, 915, reduced=True)
    ev = pg.evaluate
    ev('__ullim.openPlayer()'); time.sleep(.05)
    check('reduced_opens_at_once', ev('__ullim.PL.open && document.body.classList.contains("pl-open") && !document.documentElement.classList.contains("sheeting")'))
    ev('__ullim.closePlayer()'); time.sleep(.05); check('reduced_closes_at_once', ev('document.getElementById("player").hidden'))
    ev("Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))"); time.sleep(.3)
    n = ev("new Promise(r => { let n = 0; const o = CanvasRenderingContext2D.prototype.clearRect; CanvasRenderingContext2D.prototype.clearRect = function (...a) { n++; return o.apply(this, a); }; setTimeout(() => { CanvasRenderingContext2D.prototype.clearRect = o; r(n); }, 700); })")
    check('hidden_draws_nothing', n == 0, n)
    check('hidden_keeps_playing', not ev('__ullim.engine.deck.a.paused'))
    ev("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))"); time.sleep(.2)
    check('quiet_no_errors', not pg.errs, pg.errs[:3])
    pg.context.close()
    # 배터리 절약: 앱을 보는 중에 켜고 꺼도 바로(앱이 __ullimPower 로 알려 줌), 배터리가 20% 아래면 나갔다 와도 그대로
    pg, cdp = page(b, 412, 915, pre="{ const t = new EventTarget(); t.charging = false; t.level = .9; navigator.getBattery = async () => t; window.__bat = t; }")
    ev = pg.evaluate; mode = "[document.documentElement.dataset.glass, document.documentElement.classList.contains('saving'), getComputedStyle(document.getElementById('pbarGlass')).backdropFilter !== 'none']"
    check('saver_off', ev(mode) == ['light', False, True], ev(mode))
    ev('window.__fakeSaving = true; __ullimPower()'); check('saver_told', ev(mode) == ['off', True, False], ev(mode))
    ev('window.__fakeSaving = false; __ullimPower()'); check('saver_back', ev(mode) == ['light', False, True], ev(mode))
    ev("__bat.level = .15; __bat.dispatchEvent(new Event('levelchange'))"); check('low_battery', ev(mode) == ['off', True, False], ev(mode))
    ev("document.dispatchEvent(new Event('visibilitychange'))"); check('low_battery_stays', ev(mode) == ['off', True, False], ev(mode)); check('saver_no_errors', not pg.errs, pg.errs[:3]); pg.context.close()


def glass_look(b):
    """리퀴드 글라스: 떠 있는 막대는 뒤가 비치고(흐림 · PC 는 굴절), 놓인 판에는 빛과 테두리, 뒤에는 앨범의 세 가지 빛. 끄면 흐림이 하나도 없음"""
    blur = "id => getComputedStyle(document.getElementById(id)).backdropFilter"
    plate = """s => { const n = [...document.querySelectorAll(s)].find(x => x.offsetWidth); if (!n) return null; const c = getComputedStyle(n); return [c.backgroundImage, c.boxShadow + ' ' + getComputedStyle(n, '::before').backgroundImage]; }"""
    lit = lambda r: r and 'gradient' in r[0] and ('inset' in r[1] or 'gradient' in r[1])                                       # 판의 빛 + 가장자리의 빛(그림자로, 또는 둘러 그린 테두리로)
    vars_ = "s => { const c = getComputedStyle(document.querySelector(s)); return ['--gl', '--gl-rim', '--gl-in', '--gl-drop', '--pill', '--gem', '--knob-on', '--groove-sh', '--field', '--bead'].map(k => c.getPropertyValue(k)); }"
    for phone, w, h, bars in ((True, 412, 915, ('pbarGlass', 'bnavGlass')), (False, 1280, 800, ('pbarGlass',))):
        pg, cdp = page(b, w, h, phone=phone)
        ev = pg.evaluate
        k = 'phone' if phone else 'pc'
        for theme in ('dark', 'light'):
            ev(f"__ullim.S.theme = '{theme}'; __ullim.applyTheme(); __ullim.go('home')"); time.sleep(.5)
            for i in bars: check(f'{k}_{theme}_{i}', 'blur' in ev(blur, i) or 'url' in ev(blur, i), ev(blur, i))
            lights = ev("['--amb', '--amb-b', '--amb-c'].map(k => document.documentElement.style.getPropertyValue(k))")
            check(f'{k}_{theme}_three_lights', all(lights) and len(set(lights)) == 3, lights)
            for sel in ('.gchip', '.shead .more') if phone else ('.gchip', '.side', '.shead .more'):
                r = ev(plate, sel); check(f'{k}_{theme}_{sel}', r is None or lit(r), r)
            ev("__ullim.openSet('look')"); time.sleep(.4); r = ev(plate, '.sgroup .gc'); check(f'{k}_{theme}_plate', lit(r), r)
            # 유리 효과의 세기는 재생 화면 밖에서만 달라짐 (재생 화면은 늘 또렷한 유리)
            soft = [ev(vars_, x) for x in (':root', '.player')]; ev("__ullim.S.glass = 'rich'; __ullim.setGlassMode()"); rich = [ev(vars_, x) for x in (':root', '.player')]; ev("__ullim.S.glass = 'auto'; __ullim.setGlassMode()")
            check(f'{k}_{theme}_player_same', soft[1] == rich[1] == rich[0], [a for a in zip(soft[1], rich[1], rich[0]) if len(set(a)) > 1]); check(f'{k}_{theme}_pages_calmer', sum(a != b for a, b in zip(soft[0], rich[0])) >= 8, list(zip(soft[0], rich[0])))
        if not phone: check('pc_bends', 'url(' in ev(blur, 'pbarGlass'), ev(blur, 'pbarGlass'))       # '풍부하게': 가장자리 굴절
        # 재생 화면을 연 채 밝고 어두움이 바뀌면 배경의 빛도 곧바로 그 밝기로 (곡이 바뀔 때까지 옛 밝기로 남아 글자가 묻히던 것). 곡이 막 바뀌어 홈의 빛을 미뤄 둔 때에도
        top = "(() => { const n = [...document.querySelectorAll('#plBg i')].sort((a, b) => b.style.zIndex - a.style.zIndex)[0]; return ['--c', '--c2', '--c3'].map(k => n.style.getPropertyValue(k)); })()"
        ev('__ullim.openPlayer()'); settle(pg); ev('void __ullim.playIndex(2)'); time.sleep(.45)
        for theme in ('dark', 'light', 'dark'):
            r = ev(f"(() => {{ __ullim.S.theme = '{theme}'; __ullim.applyTheme(); return [{top}, __ullim.lights(), document.documentElement.style.getPropertyValue('--amb')]; }})()"); check(f'{k}_player_{theme}_light', r[0] == r[1] and r[2] == r[1][0], r)
        ev('__ullim.closePlayer()'); settle(pg)
        ev("__ullim.S.glass = 'off'; __ullim.setGlassMode()"); time.sleep(.2)
        for v in ('home', 'fx', 'eq', 'set'):
            ev(f"__ullim.go('{v}')"); time.sleep(.35)
            r = ev("[...document.querySelectorAll('*')].filter(n => n.offsetWidth && !['none', ''].includes(getComputedStyle(n).backdropFilter)).map(n => n.id || n.className)"); check(f'{k}_off_{v}', r == [], r)
        ev("__ullim.S.glass = 'auto'; __ullim.setGlassMode()")
        check(f'{k}_look_no_errors', not pg.errs, pg.errs[:3]); pg.context.close()


def glass_once(b):
    """막대 유리의 가장자리: 뒤로 지나가는 것은 어디에 있든 한 번만, 뒤집히지 않고, 유리 밑으로 들어갈 때 끊기지 않고 비침
    (1.5.1 까지: 가장자리가 너무 깊은 안쪽을 비춰서 뒤의 글자가 거울처럼 뒤집힌 채 위 · 아래 가장자리에 한 번씩, 거기에 흐리지 않은 옅은 글자가 한 겹 더)"""
    import io
    from PIL import Image
    # ① 어느 크기에서나: 지도의 모든 자리에서 '옆 자리는 옆의 화면을 비춤' (넓이 비 > 0 = 접히거나 뒤집힌 곳이 없음)
    folds = """async () => { const out = []; for (const f of document.querySelectorAll('#lgDefs filter')) {
      const fe = f.querySelector('feImage'), im = new Image(); im.src = fe.getAttribute('href'); await im.decode();
      const W = im.naturalWidth, H = im.naturalHeight, sx = fe.getAttribute('width') / W, sy = fe.getAttribute('height') / H, k = +f.querySelector('feDisplacementMap').getAttribute('scale'), g = new OffscreenCanvas(W, H).getContext('2d');
      g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, W, H).data, at = (x, y) => [x * sx + k * (d[(y * W + x) * 4] / 255 - .5), y * sy + k * (d[(y * W + x) * 4 + 1] / 255 - .5)]; let min = 9, pull = 0;
      for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) { const o = at(x, y), r = at(x + 1, y), u = at(x, y + 1); min = Math.min(min, ((r[0] - o[0]) * (u[1] - o[1]) - (r[1] - o[1]) * (u[0] - o[0])) / sx / sy); pull = Math.max(pull, Math.abs(o[1] - y * sy)); }
      out.push([Math.round(W * sx) + 'x' + Math.round(H * sy), +min.toFixed(2), +pull.toFixed(1)]); } return out; }"""
    for phone, sizes in ((True, ((320, 690), (384, 832), (832, 384), (900, 1000))), (False, ((900, 620), (1280, 800), (1920, 1080)))):
        pg, cdp = page(b, *sizes[0], phone=phone); ev = pg.evaluate
        for mode in ('light', 'rich'):
            ev(f"__ullim.S.glass = '{mode}'; __ullim.setGlassMode()")
            for w, h in sizes:
                pg.set_viewport_size({'width': w, 'height': h}); time.sleep(.4); r = ev(folds); check(f'{mode}_{w}x{h}_never_folds', len(r) == (2 if phone else 1) and all(x[1] > .2 and x[2] > 3 for x in r), r)
        pg.context.close()
    # ② 그려진 화면에서: 막대 뒤로 가는 줄 하나를 위에서 아래로 옮기며, 유리에 보이는 또렷한 줄을 셈
    for phone, w, h, mode in ((True, 384, 832, 'rich'), (True, 384, 832, 'light'), (False, 1100, 700, 'rich')):
        k = ('phone' if phone else 'pc') + '_' + mode
        pg, cdp = page(b, w, h, phone=phone, scale=2); ev = pg.evaluate
        x, top, bot = ev("""mode => { const u = __ullim, m = document.getElementById('main'), add = css => { const n = document.createElement('i'); n.style.cssText = 'position:fixed;left:0;right:0;z-index:1;display:block;' + css; m.append(n); return n; };
          u.engine.deck.a.pause(); u.S.glass = mode; u.setGlassMode(); document.getElementById('scroller').style.visibility = 'hidden'; document.querySelectorAll('.toast, #toast').forEach(n => n.style.display = 'none');
          for (const n of document.getElementById('pbarGlass').parentElement.children) if (n.id !== 'pbarGlass') n.style.visibility = 'hidden';
          add('top:0;bottom:0;background:#101018'); add('top:-9px;height:2px;background:#fff').id = 'probe'; const r = document.getElementById('pbarGlass').getBoundingClientRect(); return [r.left + r.width * .45, Math.round(r.top), Math.round(r.bottom)]; }""", mode); time.sleep(.5)
        y0, y1 = top - 4, bot + 4
        def column():
            im = Image.open(io.BytesIO(pg.screenshot())).convert('L'); return list(im.crop((int(x * 2), y0 * 2, int(x * 2) + 1, y1 * 2)).tobytes())
        def lines(c):                                           # 둘레보다 또렷이 밝은 곳들 (흐린 번짐은 세지 않음, 4px 안의 것은 한 줄)
            out = []
            for i in range(1, len(c) - 1):
                near = c[max(0, i - 8):i + 9]
                if c[i] - sum(near) / len(near) >= 5 and c[i] >= c[i - 1] and c[i] > c[i + 1] and (not out or i / 2 + y0 - out[-1] > 4): out.append(i / 2 + y0)
            return out
        base, seen = column(), []
        for y in range(top - 2, bot + 1, 2):
            ev(f"document.getElementById('probe').style.top = '{y}px'"); seen.append((y, lines([a - z for a, z in zip(column(), base)])))
        check(f'{k}_seen_once', all(len(r) <= 1 for y, r in seen), [q for q in seen if len(q[1]) > 1][:4])
        one = [(y, r[0]) for y, r in seen if r]; check(f'{k}_never_flipped', all(q[1] >= p[1] for p, q in zip(one, one[1:])), one)
        rim = [(y, r) for y, r in seen if 2 <= min(y - top, bot - 2 - y) <= 6]      # 맨 끝 2px 는 가장자리의 빛에 겹침
        check(f'{k}_flows_under', all(len(r) == 1 and abs(r[0] - y - 1) <= 9 for y, r in rim) and all(abs(a[1] - z[1]) <= 6 for a, z in zip(one, one[1:]) if z[0] - a[0] == 2), rim)
        pg.context.close()


def accents(b):
    """강조 색: 다섯 가지 그라데이션(저마다 두 색 넘게 섞임) — 단추 · 스위치 · 재생 막대에 이어진 색으로, 글자는 또렷하게. 예전 단색 이름은 가까운 그라데이션으로"""
    lum = "c => { const v = c.match(/\\w\\w/g).map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }"
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    A = ev("Object.entries(__ullim.ACCENTS).map(([id, a]) => [id, a.name, a.mix, a.c])")
    check('five_gradients', len(A) == 5 and all(len(set(a[3])) >= 2 and ' · ' in a[2] for a in A), A)
    hue = """c => { const [r, g, b] = c.match(/\\w\\w/g).map(x => parseInt(x, 16) / 255), M = Math.max(r, g, b), d = M - Math.min(r, g, b); return d ? 60 * (M === r ? ((g - b) / d + 6) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) : 0; }"""
    for id_, name, mix, c in A:
        h = [ev(hue, x) for x in c]; far = max(min(abs(x - y), 360 - abs(x - y)) for x in h for y in h); check(f'{id_}_mixes_hues', far >= 24, [name, h])
        for theme in ('dark', 'light'):
            r = ev("""([id, theme]) => { const u = __ullim; u.S.accent = id; u.S.theme = theme; u.applyTheme(); const st = getComputedStyle(document.documentElement), v = k => st.getPropertyValue(k).trim();
              return { g: [v('--g1'), v('--g2'), v('--g3')], ink: v('--ink'), fill: getComputedStyle(document.getElementById('pprogFill')).backgroundImage }; }""", [id_, theme])
            check(f'{id_}_{theme}_paints', r['g'] == c and 'gradient' in r['fill'], r)
            ink = r['ink'] if len(r['ink']) == 7 else '#' + ''.join(x * 2 for x in r['ink'].lstrip('#'))
            con = [(max(a, z) + .05) / (min(a, z) + .05) for a, z in ((ev(lum, x), ev(lum, ink)) for x in c)]; check(f'{id_}_{theme}_ink', min(con) >= 2.6 and sorted(con)[1] >= 3, [ink, [round(x, 2) for x in con]])      # 큰 글자 · 아이콘 (WCAG 3:1), 끝 색은 조금 너그럽게
    ev("__ullim.openSet('look')"); time.sleep(.4)
    names = ev("[...document.querySelectorAll('.swatch')].map(n => n.innerText.trim())"); check('swatches_named', [a[1] for a in A] == names[:5] and names[-1] == '직접', names)
    ev("[...document.querySelectorAll('.swatch')][3].click()"); time.sleep(.3); check('swatch_picks', ev('__ullim.S.accent') == A[3][0] and ev("[...document.querySelectorAll('.swatch')][3].getAttribute('aria-pressed')") == 'true')
    ev("__ullim.S.accent = 'custom'; __ullim.S.accentColor = '#2f80ed'; __ullim.applyTheme()"); r = ev('__ullim.ACC.c'); check('custom_becomes_gradient', len(set(r)) == 3, r)
    g = ev("__bridge.filter(x => x[0] === 'widgets').pop()[1].gem"); check('widgets_get_gradient', len(g) == 4 and len(set(g[:3])) >= 2, g)
    check('accents_no_errors', not pg.errs, pg.errs[:3]); pg.context.close()
    for old, new in (('mint', 'green'), ('coral', 'sunset'), ('amber', 'sunset'), ('violet', 'violet')):
        pg, cdp = page(b, 412, 915, pre=f"if (!localStorage.getItem('ullim.settings.v1')) localStorage.setItem('ullim.settings.v1', JSON.stringify({{ accent: '{old}' }}));")
        check(f'old_{old}', pg.evaluate('[__ullim.S.accent, document.documentElement.dataset.accent]') == [new, new]); pg.context.close()


def flowing(b):
    """재생 막대: 노래와 함께 고르게 흐름(걸음이 눈에 안 보이게, 그러나 필요한 만큼만), 누르면 미끄러져 가고, 멈추면 바로 섬, 끄는 동안은 손가락을 따름"""
    trace = """([id, ms, js]) => new Promise(done => { const n = document.getElementById(id), w = n.parentNode.getBoundingClientRect().width, at = () => { const m = new DOMMatrix(getComputedStyle(n).transform); return m.a * w + m.m41; }, o = [], t0 = performance.now(); if (js) eval(js);
        const f = () => { const t = performance.now() - t0; o.push([t, at()]); t < ms ? requestAnimationFrame(f) : done({ w, o }); }; f(); })"""
    for phone, w, h, bar in ((False, 1280, 800, 'seekFill'), (True, 412, 915, 'pprogFill')):
        pg, cdp = page(b, w, h, phone=phone)
        ev = pg.evaluate
        k = 'pc' if phone is False else 'phone'
        ev("__ullim.S.repeat = 'one'; __ullim.engine.deck.a.currentTime = 6"); time.sleep(.8)
        r = ev(trace, [bar, 2000, '']); x = [p[1] for p in r['o']]; steps = [b_ - a_ for a_, b_ in zip(x, x[1:]) if abs(b_ - a_) > .001]; pace = r['w'] / 24
        check(f'{k}_flows', len(steps) >= 24 and max(steps) < pace / 30 * 2.6 + .1 and min(steps) >= 0, [round(pace, 1), len(steps), round(max(steps, default=0), 2), round(min(steps, default=0), 3)])      # 24초짜리 곡이라 1초에 30걸음 (보통 곡은 0.5px 씩)
        gone = x[-1] - x[0]; check(f'{k}_keeps_time', abs(gone - pace * 2) < pace * .25, [gone, pace * 2])
        r = ev(trace, [bar, 700, '__ullim.engine.deck.a.currentTime = 18']); x = [p[1] for p in r['o']]; far = r['w'] * 12 / 24; big = max(b_ - a_ for a_, b_ in zip(x, x[1:]))
        check(f'{k}_glides', abs(x[-1] - r['w'] * 18.6 / 24) < pace and big < far * .62, [round(big), round(far), round(x[-1])])       # 한 번에 튀지 않음
        if phone:      # 보통 길이의 노래(24초짜리를 1/8 빠르기로 = 3분 12초): 끝이 번진 길이의 4.5% 를 넘게 걷지 않고(띡띡 보이지 않음), 1초에 여덟 걸음을 넘지 않음(걸음마다 유리를 다시 계산하므로 배터리)
            tip = ev("n => [parseFloat(getComputedStyle(document.getElementById(n)).getPropertyValue('--tip')), document.getElementById(n).offsetWidth - document.getElementById(n).parentNode.offsetWidth]", bar); check('phone_tip', tip[0] == tip[1] >= 8, tip)
            ev('__ullim.engine.deck.a.playbackRate = .125'); time.sleep(1.6); r = ev(trace, [bar, 3000, '']); x = [p[1] for p in r['o']]; steps = [b_ - a_ for a_, b_ in zip(x, x[1:]) if abs(b_ - a_) > .001]
            check('phone_small_steps', max(steps, default=9) < tip[0] * .045 and min(steps, default=-1) > 0, [round(max(steps, default=0), 3), tip]); check('phone_few_steps', 9 <= len(steps) <= 24, len(steps)); ev('__ullim.engine.deck.a.playbackRate = 1')
        ev('__ullim.engine.deck.a.pause()'); time.sleep(.5); r = ev(trace, [bar, 500, '']); x = [p[1] for p in r['o']]; check(f'{k}_stops', max(x) - min(x) < .01, [min(x), max(x)])
        if not phone:
            r = ev("""() => { const s = document.getElementById('seek'), n = document.getElementById('seekFill'); s.value = 250; s.dispatchEvent(new Event('input')); return new Promise(d => setTimeout(() => { const f = new DOMMatrix(getComputedStyle(n).transform).a; s.dispatchEvent(new Event('change')); d(f); }, 500)); }"""); check('pc_follows_finger', abs(r - .25) < .01, r)
        ev('__ullim.engine.deck.a.play()'); check(f'{k}_flow_no_errors', not pg.errs, pg.errs[:3]); pg.context.close()


def droplet(b):
    """메뉴 · 탭의 유리알: 새 칸으로 물방울처럼 늘어나며 흘러가 제자리에 딱 멈춤"""
    pg, cdp = page(b, 412, 915)
    ev = pg.evaluate
    r = ev("""() => { const n = document.getElementById('navInd'); __ullim.go('eq'); const a = n.getAnimations()[0]; if (!a) return null; const k = a.effect.getKeyframes().map(x => new DOMMatrix(x.transform)); return { n: k.length, wide: Math.max(...k.map(m => m.a)), thin: Math.min(...k.map(m => m.d)), end: k[k.length - 1].m41 }; }""")
    check('nav_stretches', r and r['n'] > 10 and r['wide'] > 1.25 and r['thin'] < .97, r); time.sleep(.6)
    r = ev("""() => { const n = document.getElementById('navInd').getBoundingClientRect(), b = document.querySelector('#bnav .on').getBoundingClientRect(); return [n.left + n.width / 2, b.left + b.width / 2, document.getElementById('navInd').getAnimations().length]; }"""); check('nav_lands', abs(r[0] - r[1]) < 1 and r[2] == 0, r)
    ev("__ullim.openSet('look')"); time.sleep(.6)
    r = ev("""() => { const s = [...document.querySelectorAll('.seg')].find(x => x.innerText.includes('어둡게')), b = s.querySelectorAll('button'), was = [...b].findIndex(x => x.getAttribute('aria-checked') === 'true' || x.getAttribute('aria-pressed') === 'true' || x.classList.contains('on')); b[(was + 1) % b.length].click(); const f = s.querySelector('.fly'); return [was, !!f, f && f.getAnimations().length]; }"""); check('segment_flies', r[1] and r[2] == 1, r); time.sleep(.7)
    check('segment_lands', ev("!document.querySelector('.fly') && !document.querySelector('.flying')"))
    ev('__ullim.openPlayer()'); settle(pg); ev("__ullim.setPlayerTab('queue')"); time.sleep(.4); ev("__ullim.setPlayerTab('lyr')"); check('tabs_fly', ev("!!document.querySelector('.pl-tabs .fly')")); time.sleep(.7); check('tabs_land', ev("!document.querySelector('.pl-tabs .fly')"))
    check('droplet_no_errors', not pg.errs, pg.errs[:3]); pg.context.close()
    pg, cdp = page(b, 412, 915, reduced=True); ev = pg.evaluate
    ev("__ullim.go('eq')"); check('reduced_no_droplet', ev("document.getElementById('navInd').getAnimations().length") == 0); pg.context.close()


def noti_button(b):
    """설정 '알림창 재생 버튼': 안드로이드 13+ 에서만. 처음에는 울림 모양, 울림의 알림이 꺼져 있으면 까닭과 켜는 단추"""
    row = "(() => { const r = [...document.querySelectorAll('.srow')].find(x => x.innerText.includes('알림창 재생 버튼')); return r && { text: r.innerText, on: [...r.querySelectorAll('.seg button')].filter(x => x.getAttribute('aria-checked') === 'true' || x.getAttribute('aria-pressed') === 'true' || x.classList.contains('on')).map(x => x.innerText) }; })()"
    opts = "__bridge.filter(x => x[0] === 'opt' && x[1] === 'ownCard').map(x => x[2])"
    pg, cdp = page(b, 412, 915); ev = pg.evaluate
    ev("__ullim.openSet('noti')"); time.sleep(.5); r = ev(row); check('noti_own_first', r and r['on'] == ['울림 모양'] and '설정 열기' not in r['text'], r); check('noti_told_at_start', ev(opts) == [True], ev(opts))
    ev("[...document.querySelectorAll('.seg button')].find(x => x.innerText === '시스템 플레이어').click()"); time.sleep(.8); r = ev(row); check('noti_system', r['on'] == ['시스템 플레이어'] and ev(opts)[-1] is False and ev('__ullim.S.ownCard') is False, r)
    check('noti_no_errors', not pg.errs, pg.errs[:3]); pg.context.close()
    pg, cdp = page(b, 412, 915, pre="window.__fakeSys = { card: 'blocked' };"); ev = pg.evaluate
    ev("__ullim.openSet('noti')"); time.sleep(.5); r = ev(row); check('noti_blocked_tells', r and '꺼져 있어' in r['text'] and '설정 열기' in r['text'], r); pg.context.close()
    pg, cdp = page(b, 412, 915, pre="window.__fakeSys = { sdk: 31, card: '' };"); ev = pg.evaluate
    ev("__ullim.openSet('noti')"); time.sleep(.5); check('noti_hidden_before_13', ev(row) is None); pg.context.close()


SET_NAMES = ['재생', '수면 타이머', '소리 출력', '화면 · 진동', '가사', '알림 · 위젯', '업데이트', '초기화', '앱 정보']
SET_ROWS = ['볼륨', '크로스페이드', '이어 듣기', '다른 기기에서 이어 듣기', '수면 타이머', '수면 타이머를 실시간 정보로', 'USB DAC 출력 형식', '다른 앱을 쓸 때 끊김 방지', '테마', '강조 색', '유리 효과', '움직이는 그림',
            '진동으로 알려 주기', '인터넷에서 가사 자동으로 찾기', '모바일 데이터에서 가사 불러오기', '싱크 없는 가사 자동으로 맞추기', '다른 앱으로 갈 때 가사 띄우기', '내가 고른 가사를 다른 사용자와 나누기', '알림창 재생 버튼',
            '홈 화면 위젯', '위젯 바탕', '잠금 화면 위젯', '빠른 설정 버튼', '자동 업데이트', '음장 효과 · 이퀄라이저 초기화', '모든 설정 초기화']


def settings(b):
    """설정: 묶음 목록 → 묶음 화면 → 되돌아가기, 넓은 화면은 두 쪽. 옛 판에 있던 설정이 빠짐없이 있고, 목록의 한 줄이 지금 값을 보여 줌"""
    view = "[__ullim.NAV.view, document.getElementById('tbTitle').textContent, !document.getElementById('btnBack').hidden]"
    line = lambda k: f"document.querySelector('[data-set={k}] small').textContent"
    pg, cdp = page(b, 412, 915); ev = pg.evaluate
    ev("__ullim.go('set')"); time.sleep(.5)
    cards = ev("[...document.querySelectorAll('#paneSet .setcard')].map(c => [...c.querySelectorAll('.setrow b')].map(n => n.textContent))")
    check('set_groups', sum(cards, []) == SET_NAMES and [len(c) for c in cards] == [3, 3, 3], cards)
    check('set_lines', ev("[...document.querySelectorAll('#paneSet .setrow')].every(r => r.querySelector('small').textContent.length > 4 && r.querySelector('.setic svg'))"))
    rows = []
    for k in ev("__ullim.SETS.flat().map(s => s.id)"):
        pg.tap(f'[data-set={k}]'); time.sleep(.42); v = ev(view)
        check(f'open_{k}', v[0] == 'sub' and v[1] in SET_NAMES and v[2] and ev("document.querySelector('#bnav .on').dataset.go") == 'set' and ev("document.getElementById('scroller').scrollTop") == 0, v)
        rows += ev("[...document.querySelectorAll('#paneSub .srow .tt')].map(n => n.firstChild.textContent)")
        wide = ev("(() => { const w = innerWidth; return [...document.querySelectorAll('#paneSub *')].filter(n => { const r = n.getBoundingClientRect(); return r.width && (r.right > w + .5 || r.left < -.5); }).length; })()"); check(f'fits_{k}', wide == 0, wide)
        pg.tap('#btnBack'); time.sleep(.42); check(f'back_{k}', ev(view)[0] == 'set' and ev(view)[2] is False, ev(view))
    check('nothing_lost', not [r for r in SET_ROWS if r not in rows] and len(rows) == len(set(rows)), [r for r in SET_ROWS if r not in rows])
    # 목록에서 굴린 자리로 되돌아옴, 뒤로 가기는 묶음 → 목록 → 홈 → 앱 밖
    ev("document.getElementById('scroller').scrollTop = 140"); time.sleep(.1); y = ev("document.getElementById('scroller').scrollTop"); ev("__ullim.openSet('about')"); time.sleep(.4)
    r = [ev('__ullimBack()'), ev('__ullim.NAV.view'), abs(ev("document.getElementById('scroller').scrollTop") - y) < 2, ev('__ullimBack()'), ev('__ullim.NAV.view'), ev('__ullimBack()')]; check('back_order', r == [True, 'set', True, True, 'home', False], r)
    # 옆으로 밀어 되돌아가기 (다음 화면으로는 가지 않음), 아래 메뉴의 설정을 누르면 목록으로
    ev("__ullim.go('set'); __ullim.openSet('reset')"); time.sleep(.5); drag(cdp, 330, 560, 120, 560); time.sleep(.5); check('no_swipe_on', ev('__ullim.NAV.view') == 'sub'); drag(cdp, 90, 560, 330, 560); time.sleep(.5); check('swipe_back', ev('__ullim.NAV.view') == 'set')
    ev("__ullim.openSet('lyr')"); time.sleep(.4); pg.tap('#bnav [data-go=set]'); time.sleep(.4); check('menu_to_list', ev('__ullim.NAV.view') == 'set' and ev('__ullim.NAV.stack.length') == 0)
    # 뒤로 가기 미리 보기
    ev("__ullim.openSet('lyr')"); time.sleep(.5); ev('__ullimBackStart()'); ev('__ullimBackProgress(.6)'); check('preview_moves', ev("new DOMMatrix(getComputedStyle(document.getElementById('viewSub')).transform).m41") > 15); ev('__ullimBack()'); time.sleep(.5)
    check('preview_lands', ev("__ullim.NAV.view === 'set' && !document.getElementById('viewSub').style.transform && document.getElementById('viewSub').hidden"))
    # 지금 값
    check('line_resume', '이어 듣기 켬' in ev(line('play')), ev(line('play'))); ev("__ullim.openSet('play')"); time.sleep(.4); pg.tap('#paneSub button.sw[aria-label="이어 듣기"]'); time.sleep(.2); ev('__ullim.back()'); time.sleep(.4); check('line_follows', '이어 듣기 끔' in ev(line('play')), ev(line('play')))
    ev("__ullim.openSet('sleep')"); time.sleep(.4); pg.tap('#paneSub .seg button:has-text("30분")'); fly = ev("!!document.querySelector('#paneSub .fly')"); time.sleep(.6); check('sleep_picks', fly and '에 멈춰요' in ev("document.getElementById('sleepHint').textContent"))
    ev('__ullim.back()'); time.sleep(.4); check('sleep_line_lit', '에 멈춰요' in ev(line('sleep')) and ev("document.querySelector('[data-set=sleep] small').classList.contains('lit')"), ev(line('sleep')))
    # 폴드를 펴면 들어와 있던 묶음이 목록 옆에, 접으면 그 묶음 화면으로
    ev("__ullim.openSet('look')"); time.sleep(.4); pg.set_viewport_size({'width': 700, 'height': 840}); time.sleep(.6)
    two = "(() => { const a = document.getElementById('paneSet').getBoundingClientRect(), c = document.getElementById('setPage').getBoundingClientRect(); return [__ullim.NAV.view, a.right < c.left && a.width > 150 && c.width > 300, document.getElementById('setName').textContent, document.querySelector('.setrow.on').dataset.set]; })()"
    r = ev(two); check('unfold_two', r == ['set', True, '화면 · 진동', 'look'], r); pg.tap('[data-set=noti]'); time.sleep(.4); r = ev(two); check('two_swaps', r == ['set', True, '알림 · 위젯', 'noti'], r)
    pg.set_viewport_size({'width': 412, 'height': 915}); time.sleep(.6); r = ev(view); check('fold_stays', r == ['sub', '알림 · 위젯', True], r); ev('__ullimBack()'); time.sleep(.4); check('fold_back', ev('__ullim.NAV.view') == 'set')
    check('settings_no_errors', not pg.errs, pg.errs[:3]); pg.context.close()
    # PC: 두 쪽
    pg, cdp = page(b, 1180, 760, phone=False); ev = pg.evaluate; ev("__ullim.go('set')"); time.sleep(.5); r = ev(two); check('pc_two', r == ['set', True, '재생', 'play'], r)
    check('pc_groups', ev("[...document.querySelectorAll('#paneSet .setrow b')].map(n => n.textContent)") == ['재생', '수면 타이머', '소리 출력', '화면', '가사', '초기화', '앱 정보'])
    ev("(() => { const v = document.getElementById('setVol'); v.value = 35; v.dispatchEvent(new Event('input', { bubbles: true })); })()"); time.sleep(.2); check('pc_line_live', '볼륨 35%' in ev(line('play')), ev(line('play')))
    pg.click('[data-set=about]'); time.sleep(.4); ev("document.getElementById('scroller').scrollTop = 300"); time.sleep(.2); t = ev("[document.getElementById('paneSet').getBoundingClientRect().top, document.getElementById('topbar').getBoundingClientRect().bottom, document.getElementById('scroller').scrollTop]"); check('pc_list_stays', t[2] > 60 and abs(t[0] - t[1]) < 6, t)
    pg.keyboard.press('Escape'); time.sleep(.4); check('pc_escape_home', ev('__ullim.NAV.view') == 'home'); check('pc_no_errors', not pg.errs, pg.errs[:3]); pg.context.close()


# 크롬이 '어려운 모양'으로 치는 선: 토막이 여럿이거나, 끝을 이으면 오목해지는 선. 층마다 셈
HARD = """(() => { const NS = 'http://www.w3.org/2000/svg', memo = {};
  const convex = d => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); const L = p.getTotalLength(), q = []; let s = 0;
    for (let i = 0; i <= 96; i++) { const a = p.getPointAtLength(L * i / 96), b = q[q.length - 1]; if (!b || Math.hypot(a.x - b.x, a.y - b.y) > .01) q.push(a); }
    for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], c = q[(i + 2) % q.length], z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); if (Math.abs(z) < 2e-3) continue; if (s && Math.sign(z) !== s) return false; s = Math.sign(z); } return true; };
  window.__hard = () => { const by = {}; for (const e of document.querySelectorAll('svg path')) {
    if (getComputedStyle(e).stroke === 'none' || !e.closest('svg').getBoundingClientRect().width || !e.checkVisibility({ visibilityProperty: true })) continue;
    const d = e.getAttribute('d'); if (!d || !(memo[d] ??= [d.match(/M/g).length > 1 || !convex(d)])[0]) continue;
    const c = e.closest('.view, .player, .menu, .dialog, .pbar, .bnav, .topbar, #editBar') || document.body, k = c.id || c.className || 'body'; by[k] = (by[k] || 0) + 1; } return by; };
})()"""

def light_icons(b):
    """어려운 선이 한 층에 여섯이면 크롬이 그 층을 통째로 무거운 방식(MSAA)으로 그림 — 안드로이드 15 ~ 17 가상 기기에서는 설정 목록이 겹쳐 그려졌음 (HANDOFF 1.5.2) → 어느 화면이든 그보다 적게, 되풀이되는 줄에는 하나도 없게"""
    pg, cdp = page(b, 412, 915); ev = pg.evaluate; ev(HARD); most = {}
    def see(name):
        time.sleep(.45); r = ev('__hard()'); most[name] = r; check('light_' + name, max(r.values(), default=0) <= 4, r)
    for v in ('home', 'fx', 'eq', 'set'): ev(f"__ullim.go('{v}')"); see(v)
    for k in ev("__ullim.SETS.flat().map(s => s.id)"): ev(f"__ullim.go('set'); __ullim.openSet('{k}')"); see('set_' + k)
    ev("__ullim.showPlaylist(__ullim.pls[0])"); see('list'); one = most['list'].get('viewList', 0)
    pg.locator('#viewList .row .x').first.click(); see('song_menu'); pg.keyboard.press('Escape'); time.sleep(.4)
    pg.locator('#plMenu').click(); see('list_menu'); pg.keyboard.press('Escape'); time.sleep(.4)
    ev("__ullim.enterEdit()"); see('pick'); check('rows_free', ev("document.querySelectorAll('#viewList .row .grip path').length") >= 6 and most['pick'].get('viewList', 0) <= one, most['pick']); ev("__ullim.exitEdit()")
    ev("__ullim.go('home'); __ullim.openPlayer()"); time.sleep(.4); see('player'); pg.locator('#pMore').click(); see('player_menu'); pg.keyboard.press('Escape'); time.sleep(.4)
    for t in ('queue', 'lyr'): ev(f"__ullim.setPlayerTab('{t}')"); see('player_' + t)
    print('  ', most, flush=True); pg.close()

PARTS = {f.__name__: f for f in (gestures, sheet_motion, back_preview, pip_and_sleep, remote, song_change, song_slide, next_art, position, covered, layouts, unfold, listening, rushed, quiet, glass_look, glass_once, accents, flowing, droplet, noti_button, settings, light_icons)}
if __name__ == '__main__':
    only = sys.argv[2:] or list(PARTS)
    with sync_playwright() as p:
        b = launch(p)
        for k in only:
            t = time.time(); PARTS[k](b); print(f'{k} {time.time() - t:.0f}s', flush=True)
        b.close()
    print('FAIL ' + ', '.join(bad) if bad else f'ui motion ok ({n_ok})')
    sys.exit(1 if bad else 0)

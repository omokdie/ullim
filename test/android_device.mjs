/* 안드로이드 가상 기기(에뮬레이터)에서 진짜 APK 를 켜 보는 시험 — .github/workflows/android-test.yml 이 돌린다.
     node test/android_device.mjs <APK> [지난 버전 APK]        결과: $OUT (기본 out/) 의 그림 · result.json
   화면(WebView)은 개발자 도구 연결(CDP)로, 시스템 쪽은 adb 로 본다. 개발자용 시스템 그림(google_apis)이라 배포용 APK 그대로도 들여다볼 수 있다.
   준비: adb root 가 되는 기기, /sdcard/Music 에 노래 몇 곡 (test/android_songs.sh) */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const PKG = 'kr.ullim.player', OUT = process.env.OUT || 'out';
const [APK, OLD] = process.argv.slice(2);
const ONLY = (process.env.PARTS || '').split(',').filter(Boolean);
mkdirSync(OUT, { recursive: true });

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 256e6, stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000 });
const sh = (c, quiet = true) => { try { return adb('shell', c); } catch (e) { if (!quiet) throw e; return String(e.stdout || '') + String(e.stderr || ''); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 15000, step = 300) => { const end = Date.now() + ms; let v; for (;;) { try { v = await f(); } catch (e) { v = null; } if (v || Date.now() > end) return v; await sleep(step); } };
const shot = name => { try { writeFileSync(`${OUT}/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 256e6, timeout: 60000 })); } catch (e) { console.log('  (그림 못 찍음)', name, e.message.split('\n')[0]); } };
const SDK = +sh('getprop ro.build.version.sdk').trim();
const result = { sdk: SDK, release: sh('getprop ro.build.version.release').trim(), webview: (sh('dumpsys webviewupdate').match(/Current WebView package[^:]*: *\(([^)]*)\)/) || [])[1], ok: [], bad: [], info: {} };
const check = (name, ok, info = '') => { (ok ? result.ok : result.bad).push(name); console.log(ok ? '  ✓' : '  ✗', name, ok ? '' : JSON.stringify(info)); return ok; };

/* ---------- 화면(WebView) ---------- */
class Page {
  static async open(ms = 40000) {
    const p = new Page();
    const ok = await until(async () => {
      const pid = sh(`pidof ${PKG}`).trim().split(/\s+/)[0];
      if (!pid) return false;
      adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
      const l = await (await fetch('http://127.0.0.1:9333/json/list')).json();
      const t = l.find(x => /index\.html/.test(x.url));
      if (!t) return false;
      p.pid = pid; p.ws = new WebSocket(t.webSocketDebuggerUrl); p.n = 0; p.wait = new Map(); p.errs = [];
      await new Promise((r, j) => { p.ws.onopen = r; p.ws.onerror = () => j(new Error('ws')); });
      p.ws.onmessage = m => {
        const o = JSON.parse(m.data);
        if (o.id && p.wait.has(o.id)) { p.wait.get(o.id)(o); p.wait.delete(o.id); }
        else if (p.hook && /^(Tracing|LayerTree)\./.test(o.method)) p.hook(o);
        else if (o.method === 'Runtime.exceptionThrown') p.errs.push((o.params.exceptionDetails.exception || {}).description || o.params.exceptionDetails.text);
      };
      await p.send('Runtime.enable');
      return true;
    }, ms, 700);
    if (!ok) throw new Error('화면에 연결하지 못함');
    if (!await until(() => p.ev('!!(window.__ullim && window.__ullim.engine)'), 20000)) throw new Error('앱 화면이 뜨지 않음');
    return p;
  }
  send(method, params = {}) { const id = ++this.n; return new Promise((r, j) => { this.wait.set(id, r); this.ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (this.wait.delete(id)) j(new Error('CDP 응답 없음: ' + method)); }, 20000); }); }
  async ev(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.error) throw new Error(r.error.message);
    if (r.result.exceptionDetails) throw new Error((r.result.exceptionDetails.exception || {}).description || r.result.exceptionDetails.text);
    return r.result.result.value;
  }
  close() { try { this.ws.close(); } catch (e) { /* noop */ } }
}

/* ---------- 시스템 ---------- */
const media = () => {
  const s = sh('dumpsys media_session'), i = s.indexOf(`package=${PKG}`), b = i < 0 ? '' : s.slice(Math.max(0, i - 300), i + 2500);
  return { state: (b.match(/state=PlaybackState \{state=(\w+)/) || [])[1] || 'NONE', desc: ((b.match(/description=([^\n]*)/) || [])[1] || '').trim(), active: /active=true/.test(b),
    pos: (m => (m ? +m[1] + (/PLAYING|^3/.test(m[0].slice(6)) ? +sh('cat /proc/uptime').split(' ')[0] * 1000 - m[2] : 0) : -1))(b.match(/state=(?:\w+(?:\(\d+\))?), position=(-?\d+)[^\n]*?updated=(\d+)/)) };      // 지금 위치 (ms)
};
const playing = () => /PLAYING/.test(media().state) || media().state === '3';
const paused = () => /PAUSED/.test(media().state) || media().state === '2';      // 13 까지는 숫자로 적음
/** 이어폰 · 시계의 미디어 단추 (12 까지의 cmd media_session 은 이 명령을 몰라 단추를 누른 것으로) */
const key = k => sh(SDK >= 33 ? `cmd media_session dispatch ${k}` : `input keyevent KEYCODE_MEDIA_${k.toUpperCase()}`);
const home = async () => { sh('input keyevent KEYCODE_HOME'); await sleep(1500); };
const front = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|ResumedActivity)[=:] *ActivityRecord\{\S+ \S+ ([^ }]+)/) || [])[1] || '';
const launch = async (extra = '') => { const r = sh(`am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${PKG}/.MainActivity ${extra}`); await sleep(800); return +(r.match(/TotalTime: (\d+)/) || [])[1] || 0; };
/** 화면의 글 · 단추 (uiautomator) */
const ui = () => {
  sh('uiautomator dump /sdcard/u.xml');
  const x = sh('cat /sdcard/u.xml'), out = [];
  for (const m of x.matchAll(/<node ([^>]*)>/g)) {
    const g = k => ((m[1].match(new RegExp(` ?${k}="([^"]*)"`)) || [])[1] || '').replace(/&#10;/g, '\n').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const b = g('bounds').match(/\d+/g);
    if (b) out.push({ text: g('text'), desc: g('content-desc'), pkg: g('package'), id: g('resource-id'), click: g('clickable') === 'true', x: (+b[0] + +b[2]) / 2, y: (+b[1] + +b[3]) / 2, w: b[2] - b[0], h: b[3] - b[1] });
  }
  return out;
};
const tap = n => sh(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`);
/** 앱 + 화면 엔진(렌더러)이 지금까지 쓴 CPU 시간(ms) */
const cpu = () => {
  let t = 0;
  for (const l of sh('ps -A -o PID,NAME').split('\n')) {
    const m = l.trim().match(/^(\d+) (.*)$/);
    if (!m || !(m[2] === PKG || /webview.*sandboxed_process|webview_apk/.test(m[2]))) continue;
    const s = sh(`cat /proc/${m[1]}/stat`), f = s.slice(s.lastIndexOf(')') + 2).split(' ');
    t += (+f[11] + +f[12]) * 10;
  }
  return t;
};
/** 스레드 이름마다 쓴 CPU 시간(ms) — 무엇이 일하는지 */
const threads = () => {
  const m = new Map();
  for (const l of sh('ps -A -o PID,NAME').split('\n')) {
    const x = l.trim().match(/^(\d+) (.*)$/);
    if (!x || !(x[2] === PKG || /webview.*sandboxed_process|webview_apk/.test(x[2]))) continue;
    for (const t of sh(`cat /proc/${x[1]}/task/*/stat`).split('\n')) {
      const i = t.lastIndexOf(')'); if (i < 0) continue;
      const f = t.slice(i + 2).split(' '), k = (x[2] === PKG ? '앱 ' : '화면 ') + t.slice(t.indexOf('(') + 1, i);
      m.set(k, (m.get(k) || 0) + (+f[11] + +f[12]) * 10);
    }
  }
  return m;
};
const frames = () => +(sh(`dumpsys gfxinfo ${PKG}`).match(/Total frames rendered: (\d+)/) || [])[1] || 0;
/** sec 초 동안의 CPU(%) · 1초에 그린 장면 수. who: 많이 쓴 스레드도 (ms) */
const load = async (sec = 15, who = false) => {
  const f = frames(), w0 = who && threads(), a = cpu(), t = Date.now(); await sleep(sec * 1000);
  const b = cpu(), s = (Date.now() - t) / 1000, w1 = who && threads(), r = { cpu: +((b - a) / 10 / s).toFixed(1), fps: +((frames() - f) / s).toFixed(1) };
  if (who) r.who = Object.fromEntries([...w1].map(([k, v]) => [k, v - (w0.get(k) || 0)]).filter(x => x[1] > 0).sort((x, y) => y[1] - x[1]).slice(0, 7));
  return r;
};
/** 화면 크기가 바뀐 때부터 새 크기의 장면들이 나온 때(ms). 앞 장면이 다 그려져야 다음 것이 불리므로 두 번째 것이 '새 모습이 보인 때'에 가까움 */
const watch = p => p.ev(`(() => { const o = window.__tl = { r: [], f: [] }, f = () => { if (window.__tl !== o) return; o.f.push(performance.now()); requestAnimationFrame(f); }; requestAnimationFrame(f); addEventListener('resize', () => window.__tl === o && o.r.push(performance.now())); })()`);
const seen = p => p.ev(`(() => { const o = window.__tl; window.__tl = null; if (!o || !o.r.length) return null; const r = o.r[0], a = o.f.filter(t => t > r).map(t => Math.round(t - r)); return { sizes: o.r.map(t => Math.round(t - r)), frames: a.slice(0, 10), total: a.length }; })()`);
/** 재생 화면이 올라오고(go) 내려가는 움직임: 부른 때부터 처음 움직인 때 · 다 온 때(ms) · 그사이 장면 수 · 가장 길었던 장면 사이 */
const sheet = (p, go) => p.ev(`new Promise(done => { const b = document.getElementById('player'), r = [], t0 = performance.now();
  const at = () => Math.round(performance.now() - t0), y = () => b.hidden || getComputedStyle(b).display === 'none' ? 9999 : Math.round(b.getBoundingClientRect().top);
  const f = () => { r.push([at(), y()]); if (at() < 4000) { requestAnimationFrame(f); return; }
    const end = r[r.length - 1][1], k = r.findIndex((v, i) => r.slice(i).every(w => Math.abs(w[1] - end) <= 1)), m = r.slice(0, k + 1), g = m.slice(1).map((v, i) => v[0] - m[i][0]);
    done({ first: (m.find(v => v[1] !== m[0][1]) || m[0])[0], rest: m[k][0], frames: g.length, gap: Math.max(0, ...g) }); };
  requestAnimationFrame(f); __ullim.${go ? 'openPlayer' : 'closePlayer'}(); })`);
/** 재생 화면이 여닫히는 동안 휴대폰 화면에 정말 나온 장면 (gfxinfo — 화면을 옮기는 일은 합성기가 하므로 페이지의 장면 수로는 알 수 없음):
    누른 때부터 첫 장면(first) · 움직인 시간(ms) · 장면 수 · 가장 길었던 장면 사이(gap, 누른 때부터 첫 장면까지도 셈) · 다 온 모습이 나온 때(end) */
const flow = async (p, go) => {
  const [wall, up] = sh('date +%s%N; cat /proc/uptime').split('\n'), off = +up.split(' ')[0] * 1000 - wall / 1e6;
  sh(`dumpsys gfxinfo ${PKG} reset`);
  const [t0, t1] = await p.ev(`new Promise(done => { const b = document.getElementById('player'), t0 = Date.now(); __ullim.${go ? 'openPlayer' : 'closePlayer'}();
    let last = 0; const f = () => { const n = Date.now(); if (b.getAnimations().length) last = n; if (last ? n - last > 150 : n - t0 > 1500) done([t0, last || n]); else setTimeout(f, 8); }; setTimeout(f, 8); })`);
  await sleep(700);
  const at = [];
  for (const m of sh(`dumpsys gfxinfo ${PKG} framestats`).matchAll(/---PROFILEDATA---\s*\n([^\n]*)\n([\s\S]*?)---PROFILEDATA---/g)) {
    const k = m[1].split(',').indexOf('FrameCompleted');
    for (const l of m[2].trim().split('\n')) { const v = +l.split(',')[k] / 1e6 - off; if (v >= t0 && v <= t1 + 900) at.push(v); }
  }
  at.sort((a, b) => a - b); at.splice(at.findIndex(v => v > t1) + 1 || at.length);      // 다 온 모습이 나온 장면까지
  const g = at.map((v, i) => v - (i ? at[i - 1] : t0));
  return { first: Math.round((at[0] || t1) - t0), ms: t1 - t0, frames: at.length, gap: Math.round(Math.max(0, ...g)), end: Math.round((at[at.length - 1] || t1) - t0) };
};
/** 앱 · 화면 엔진(렌더러)이 무너진 기록 */
const crashes = () => {
  let l = ''; try { l = adb('logcat', '-d', '-b', 'crash', '-v', 'raw'); } catch (e) { return ''; }
  const at = l.search(new RegExp(`Process: ${PKG.replace(/\./g, '\\.')}\\b|>>> ${PKG.replace(/\./g, '\\.')}|(?:Process: |>>> ).*webview.*sandboxed_process`));
  return at < 0 ? '' : l.slice(at, at + 2500);
};
/** 앱이 '응답하지 않음'(ANR)으로 적힌 기록: 까닭 · 그때 주 스레드가 하던 일 · 누가 CPU 를 쓰고 있었는지 */
const anrFiles = () => sh('ls -1 /data/anr 2>/dev/null').split(/\s+/).filter(f => f.startsWith('anr_')), anrSeen = new Set(anrFiles());
const anrs = () => {
  let out = '';
  for (const f of anrFiles().filter(x => !anrSeen.has(x))) {
    anrSeen.add(f);
    const t = sh(`cat /data/anr/${f}`), who = (t.match(/^Cmd ?line: (\S+)/m) || [])[1] || '?', why = (t.match(/^Subject: .*$/m) || [''])[0];
    console.log(`   (응답 없음: ${who} · ${f} · ${why})`);
    if (who !== PKG) continue;
    const th = n => { const i = t.indexOf(`"${n}"`); return i < 0 ? '' : t.slice(i, t.indexOf('\n\n', i)).split('\n').slice(0, 48).join('\n'); };
    const l = sh('logcat -d -b all'), a = l.lastIndexOf(`ANR in ${PKG}`);
    out += [why, th('main'), th('RenderThread'), th('JavaBridge'), a < 0 ? '' : l.slice(a, a + 5000)].join('\n--\n');
  }
  return out;
};
/** 화면이 온통 검은지 (잠든 화면 · 그리기가 끊긴 가상 기기) */
const black = () => {
  try {
    const b = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 64e6, timeout: 60000 });
    for (let i = 300000; i < b.length - 4; i += 4 * 997) if (b[i] > 24 || b[i + 1] > 24 || b[i + 2] > 24) return false;
    return b.length > 1e6;
  } catch (e) { return false; }
};
/** 화면의 평균 밝기 (0 ~ 255) */
const bright = () => { const b = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 64e6, timeout: 60000 }); let s = 0, n = 0; for (let i = 300000; i < b.length - 4; i += 4 * 997) { s += b[i] + b[i + 1] + b[i + 2]; n += 3; } return Math.round(s / n); };
/** 휴대폰을 어두운 · 밝은 화면으로 바꾸고 재기(ms): 시스템이 바꾼 때(sys) · 앱이 색을 바꾼 때(page)와 그 뒤 장면들(frames) · 화면이 정말 바뀐 때(seen) */
const night = async (p, on) => {
  await p.ev(`(() => { const o = window.__nt = { page: 0, frames: [] }, m = new MutationObserver(() => { m.disconnect(); o.page = Date.now(); let n = 0; const f = () => { o.frames.push(Date.now()); if (++n < 8) requestAnimationFrame(f); }; requestAnimationFrame(f); }); m.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); })()`);
  const now = () => Math.round(+sh('date +%s%N') / 1e6), t0 = now(), was = bright(); sh('cmd uimode night ' + (on ? 'yes' : 'no'));
  const o = { cmd: now() - t0, was, lum: [] };
  while (now() - t0 < 14000) { const t = now() - t0, b = bright(); o.lum.push([t, b]); if (on ? b < was * 0.6 : b > was * 1.6 + 20) { o.seen = t; break; } }
  const q = await p.ev('window.__nt'), ev = sh('logcat -d -b events -v epoch').split('\n').filter(l => /configuration_changed/.test(l)).map(l => Math.round(+l.trim().split(/\s+/)[0] * 1000 - t0)).filter(t => t >= 0);
  o.sys = ev.slice(0, 4); o.page = q.page ? q.page - t0 : null; o.frames = q.frames.map(t => t - q.page);
  return o;
};
/** 잠금 화면이 떠 있는지 · 화면이 잠들었는지 */
const locked = () => /KeyguardShowing=true/.test(sh('dumpsys activity activities'));
const asleep = () => /\bmWakefulness=(?:Asleep|Dozing)/.test(sh('dumpsys power'));
/** 화면을 켜고 잠금을 풂. 시스템이 '잠금 풀기'를 흘려들을 때가 있는데, 그대로 두면 잠금 화면이 10초 뒤 도로 꺼져 그 뒤의 시험이 모두 틀린 것으로 나옴 → 풀렸는지 보고 손으로 밀어서라도 */
const wake = async () => {
  const [w, h] = sh('wm size').match(/(\d+)x(\d+)(?!.*\dx\d)/s).slice(1).map(Number), saw = [];
  const ok = last => { const v = [asleep(), locked(), black()]; saw.push(v.map(Number).join('')); return !v[0] && !v[2] && (!v[1] || last); };
  for (let k = 0; k < 4; k++) {
    sh('input keyevent KEYCODE_WAKEUP'); sh('wm dismiss-keyguard'); await sleep(900);
    for (let n = 0; n < 2 && locked(); n++) { sh(`input swipe ${w >> 1} ${Math.round(h * 0.8)} ${w >> 1} ${Math.round(h * 0.25)} 250`); await sleep(1500); }
    let y = ok(); if (!y) { await sleep(2000); y = ok(k > 1); }      // 천천히 켜지는 중
    if (y) { if (saw.length > 1) (result.info.wake ||= {})[result.step || 'start'] = saw; return; }
    sh('input keyevent KEYCODE_SLEEP'); await sleep(1500);
  }
  // 안드로이드 17 그림에서 가끔: 화면을 껐다 켜면 에뮬레이터가 그림판을 잃어(bad color buffer handle) 다시는 그리지 못함 → 새로 켜서 다시 (android-test.yml)
  console.log('가상 기기의 화면이 돌아오지 않음 (에뮬레이터 문제) — 잠듦 · 잠김 · 까맘:', saw.join(' ')); process.exit(3);
};

async function install(apk) {
  sh(`am force-stop ${PKG}`);
  try { adb('uninstall', PKG); await sleep(2500); } catch (e) { /* 처음 */ }      // 곧바로 다시 깔아 켜면, 시스템이 옛 앱의 할 일을 뒤늦게 치우다 새 앱까지 끔
  adb('install', '-r', apk);
  for (const p of ['READ_MEDIA_AUDIO', 'POST_NOTIFICATIONS', 'READ_EXTERNAL_STORAGE']) sh(`pm grant ${PKG} android.permission.${p}`);
}
async function songs(p) {
  const n = await p.ev(`(async () => { const { platform } = await import(new URL('js/platform.js', location.href).href); const l = await platform.scanLibrary(); __ullim.addItems(l, { play: false }); return l.length; })()`);
  await sleep(1500);
  return n;
}

/* ================================================================ 시험 */
const T = {
  /** 처음 켜기 · 노래 불러오기 · 재생 */
  async boot(c) {
    await install(APK);
    adb('logcat', '-c'); adb('logcat', '-b', 'crash', '-c');
    if (SDK >= 37) result.info.hardening = sh('cmd audio set-enable-hardening enable').trim();
    result.info.launch = await launch();
    shot('01-first');
    c.p = await Page.open();
    result.info.sys = JSON.parse(await c.p.ev('UllimAndroid.sys()'));
    result.info.insets = JSON.parse(await c.p.ev('UllimAndroid.insets()'));
    result.info.ua = await c.p.ev('navigator.userAgent');
    check('insets_top', result.info.insets.t > 10, result.info.insets);
    check('css_insets', await c.p.ev("parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat'))") > 10);
    check('songs_found', await songs(c.p) >= 3);
    await c.p.ev('__ullim.playIndex(0)');
    check('plays', await until(() => c.p.ev('!__ullim.engine.deck.a.paused && __ullim.engine.deck.a.currentTime > 1'), 15000));
    check('session_playing', await until(playing, 8000), media());
    const svc = sh(`dumpsys activity services ${PKG}`);
    check('foreground_service', /isForeground=true/.test(svc), svc.slice(0, 600));
    if (SDK >= 34) check('service_type_media', /types=(?:(?:0x)?0*2\b|.*mediaPlayback)/i.test(svc), (svc.match(/isForeground.*/) || [])[0]);
    await c.p.ev("__ullim.go('home')"); await sleep(1200); shot('02-home');
    result.info.firstOpen = await sheet(c.p, true); shot('03-player');            // 켜고 처음 여는 재생 화면
    await c.p.ev("__ullim.setPlayerTab('lyr')"); await sleep(1500); shot('04-lyrics');
    await c.p.ev('__ullim.closePlayer()'); await sleep(700);
    await c.p.ev("__ullim.go('fx')"); await sleep(700); shot('05-fx');
    await c.p.ev("__ullim.go('set')"); await sleep(900); shot('06-settings');
    await c.p.ev("(() => { const g = [...document.querySelectorAll('.srow')].find(r => /수면 타이머/.test(r.textContent)); if (g) g.scrollIntoView({ block: 'center' }); })()"); await sleep(700); shot('07-settings-device');
  },
  /** 뒤에서도 이어지고 다음 곡으로 넘어가는지 (안드로이드 17 의 백그라운드 소리 규칙을 켠 채) · 미디어 단추 */
  async background(c) {
    await home();
    const a = await c.p.ev('[__ullim.engine.deck.a.currentTime, __ullim.P.index]'), t = Date.now(); await sleep(8000);
    const b = await c.p.ev('[__ullim.engine.deck.a.currentTime, __ullim.P.index]'), el = (Date.now() - t) / 1000;
    check('bg_keeps_time', a[1] !== b[1] || Math.abs(b[0] - a[0] - el) < 1.2, { a, b, el });
    const i0 = b[1];
    // 뒤에서 곡이 바뀌면 새 그림 · 색까지 얼마 만에 따라오는지 (잠금 화면 · 위젯에 보이는 것). 시험 곡은 그림 색이 모두 다름
    const follow = "(async () => { const P = __ullim.P, i = P.index, c = P.color, t0 = performance.now(), nap = ms => new Promise(r => setTimeout(r, ms)); while (P.index === i && performance.now() - t0 < 14000) await nap(20); const t = performance.now(), o = {}; while (performance.now() - t < 9000) { if (!o.art && P.artSent === __ullim.engine.deck.track.key) o.art = Math.round(performance.now() - t) || 1; if (!o.color && P.color !== c) o.color = Math.round(performance.now() - t) || 1; if (o.art && o.color) break; await nap(20); } return o; })()";
    await c.p.ev('__ullim.engine.deck.a.currentTime = __ullim.engine.deck.a.duration - 6');
    const f1 = result.info.follow = { natural: await c.p.ev(follow) };
    check('bg_next_song', await until(() => c.p.ev(`__ullim.P.index !== ${i0} && !__ullim.engine.deck.a.paused && __ullim.engine.deck.a.currentTime > 1`), 15000));
    check('bg_art_ready', f1.natural.art < 1500 && f1.natural.color < 1500, f1.natural);
    check('session_follows', await until(playing, 6000), media());
    key('pause'); check('media_pause', await until(() => c.p.ev('__ullim.engine.deck.a.paused'), 5000)); check('session_paused', await until(paused, 5000), media());
    await sleep(3000);
    key('play'); check('media_play_from_background', await until(() => c.p.ev('!__ullim.engine.deck.a.paused'), 5000));
    const k = await c.p.ev('__ullim.P.index'), fw = c.p.ev(follow); key('next'); check('media_next', await until(() => c.p.ev(`__ullim.P.index !== ${k}`), 5000));
    f1.skip = await fw; check('bg_art_follows', f1.skip.art < 6000 && f1.skip.color < 6000, f1.skip);
    sh('input keyevent KEYCODE_SLEEP'); await sleep(6000);
    const x = await c.p.ev('__ullim.engine.deck.a.currentTime'); await sleep(5000); const y = await c.p.ev('__ullim.engine.deck.a.currentTime');
    check('screen_off_keeps_playing', Math.abs(y - x - 5) < 1.2 || y < x, { x, y });
    sh('input keyevent KEYCODE_WAKEUP'); await sleep(1500); shot('10-lockscreen'); await wake();
    result.info.audioHardening = sh('logcat -d -s AudioHardening').split('\n').filter(l => /AudioHardening/.test(l)).slice(-6);
    check('no_background_mute', !result.info.audioHardening.some(l => l.includes(PKG) && /(mute|deny|denied|block)/i.test(l)), result.info.audioHardening);
  },
  /** 수면 타이머 실시간 정보 */
  async live(c) {
    await launch(); await c.p.ev("__ullimCommand('sleepAdd', '15')");
    const find = () => sh('dumpsys notification --noredact').split('NotificationRecord(').filter(b => b.includes(PKG) && /id=8\b/.test(b)).join('\n'), mine = await until(find, 8000, 700) || '';
    check('sleep_notification', !!mine);
    const y = await c.p.ev('JSON.parse(UllimAndroid.sys())');
    if (y.promoted) check('promoted_ongoing', /PROMOTED_ONGOING/.test(mine), (mine.match(/flags=.*/) || [])[0]);      // 16.0 은 띄우지 않는 휴대폰이 있음 (그때는 보통 알림)
    result.info.live = { flags: (mine.match(/flags=.*/) || [])[0], template: (mine.match(/android\.template=.*/) || [])[0], state: y.live, promoted: y.promoted };
    await home(); await sleep(4000); shot('20-live-chip');
    sh('cmd statusbar expand-notifications'); await sleep(4000); shot('21-shade'); sh('cmd statusbar collapse'); await sleep(1200);
    sh('input keyevent KEYCODE_SLEEP'); await sleep(3000); sh('input keyevent KEYCODE_WAKEUP'); await sleep(4000); shot('22-lockscreen-live'); await wake();
    await c.p.ev("__ullimCommand('sleepOff')"); await sleep(900);
    check('sleep_notification_gone', !sh('dumpsys notification --noredact').split('NotificationRecord(').some(b => b.includes(`pkg=${PKG}`) && /id=8\b/.test(b)));
  },
  /** 빠른 설정 버튼 */
  async tiles(c) {
    for (const t of ['FxTile', 'PlayTile']) { sh(`cmd statusbar add-tile ${PKG}/.${t}`); await sleep(1500); }
    await home(); if (!playing()) key('play');
    await sleep(800); sh('cmd statusbar expand-settings'); await sleep(4000); shot('30-quick-settings');
    sh(`cmd statusbar click-tile ${PKG}/.PlayTile`); check('tile_pauses', await until(() => c.p.ev('__ullim.engine.deck.a.paused'), 6000), media());
    await sleep(1200); sh(`cmd statusbar click-tile ${PKG}/.PlayTile`); check('tile_plays', await until(() => c.p.ev('!__ullim.engine.deck.a.paused'), 6000), media());
    const fx = await c.p.ev('__ullim.S.fxOn'); let n = 0, ok = false;
    while (!ok && n++ < 2) { sh(`cmd statusbar click-tile ${PKG}/.FxTile`); ok = await until(() => c.p.ev(`__ullim.S.fxOn !== ${fx}`), 8000); }      // 느린 가상 기기는 버튼을 처음 이을 때 오래 걸림
    result.info.fxClicks = n; check('tile_fx', ok);
    await sleep(900); shot('31-quick-settings-off'); sh(`cmd statusbar click-tile ${PKG}/.FxTile`); await sleep(500);
    check('tile_stays_out', !front().includes(PKG), front());
    sh('cmd statusbar collapse'); await sleep(600);
  },
  /** 홈 화면 위젯: 앱 안에서 놓기 → 눌러서 멈춤 · 재생 → 앱을 죽인 뒤에도 눌러서 이어 듣기 */
  async widget(c) {
    await launch(); await c.p.ev("__ullim.closePlayer(); __ullim.applySoundPreset({ id: 'x' }, { quiet: true })").catch(() => 0);
    result.info.pin = await c.p.ev("UllimAndroid.sysAct('pinWidget', '')"); await sleep(6000); shot('40-pin');
    const add = ui().find(n => /홈 화면에 추가|Add to home screen|자동으로 추가|Add automatically/i.test(n.text)); if (add) tap(add);
    await sleep(2000); await home(); await sleep(1200); shot('41-widget');
    const btn = d => ui().find(n => n.desc === d && n.pkg !== 'com.android.systemui');
    let b = await until(() => btn('일시정지') || btn('재생'), 8000, 900);
    if (!check('widget_placed', !!b, ui().filter(n => n.desc || n.text).slice(0, 20).map(n => n.desc || n.text))) return;
    result.info.widgets = (sh('dumpsys appwidget').match(new RegExp(`${PKG}[^\\n]*HomeWidget`, 'g')) || []).length;
    const was = await c.p.ev('__ullim.engine.deck.a.paused'); tap(b); check('widget_toggles', await until(() => c.p.ev(`__ullim.engine.deck.a.paused !== ${was}`), 6000));
    check('widget_stays_home', !front().includes(PKG), front());
    await sleep(1500); shot('42-widget-other'); b = await until(() => btn(was ? '일시정지' : '재생'), 6000, 900); check('widget_redraws', !!b);
    if (b) { tap(b); check('widget_toggles_back', await until(() => c.p.ev(`__ullim.engine.deck.a.paused === ${was}`), 6000)); }
    const chip = ui().find(n => /^음장 /.test(n.desc) && !/켜짐/.test(n.desc) && !/원음/.test(n.desc));
    if (chip) { tap(chip); check('widget_preset', await until(() => c.p.ev('__ullim.S.fxOn && !!__ullim.S.preset'), 6000), chip); await sleep(1300); shot('43-widget-preset'); }
    if (await c.p.ev('__ullim.engine.deck.a.paused')) key('play');
    // 시스템이 앱을 갑자기 치움 (소리도 끝) → 위젯은 아직 '재생 중' 모습 → 누르면 앱을 열어 이어 듣기
    await sleep(2500); const at = await c.p.ev('[__ullim.engine.deck.a.currentTime, __ullim.engine.deck.track.key]'); c.p.close();
    sh(`kill -9 ${sh(`pidof ${PKG}`).trim()}`); await sleep(2500); shot('44-widget-killed');
    b = await until(() => btn('일시정지') || btn('재생'), 6000, 900); let taps = 0;
    for (; b && taps < 3 && !front().includes(PKG); taps++) { tap(b); await sleep(3500); b = btn('재생') || btn('일시정지'); }
    result.info.tapsAfterKill = taps; check('widget_reopens_after_kill', front().includes(PKG) && taps <= 2, { front: front(), taps });
    if (!front().includes(PKG)) await launch();
    c.p = await Page.open();
    check('widget_resumes_song', await until(() => c.p.ev('!__ullim.engine.deck.a.paused && __ullim.engine.deck.a.currentTime > 0.5'), 12000), await c.p.ev('[__ullim.P.index, __ullim.engine.deck.a.paused]'));
    result.info.resumed = { at, now: await c.p.ev('[__ullim.engine.deck.a.currentTime, __ullim.engine.deck.track && __ullim.engine.deck.track.key]') };
    // 이어 튼 뒤 알림 · 위젯도 '재생 중'인지 (앨범 그림이 늦게 닿으며 옛 '멈춤'으로 되돌리던 일이 있었음)
    await sleep(2000); check('session_after_resume', playing(), media());
    { const real = await c.p.ev('__ullim.engine.deck.a.currentTime') * 1000, m = media(); result.info.resumed.session = Math.round(m.pos - real); check('position_after_resume', Math.abs(m.pos - real) < 3000, { real, m }); }      // 잠금 화면 · 위젯의 위치도 이어 튼 자리부터
    await home(); check('widget_after_resume', !!await until(() => btn('일시정지'), 6000, 900)); shot('45-widget-resumed');
  },
  /** 떠 있는 작은 창 (가사) */
  async pip(c) {
    await launch(); await c.p.ev("__ullim.S.pipAuto = true; __ullim.openPlayer('lyr')"); await sleep(1500); await c.p.ev("UllimAndroid.pip('auto')"); await sleep(600);
    const fits = async name => { const [w, h, r] = await c.p.ev('[innerWidth, innerHeight, devicePixelRatio]'), sw = +sh('wm size').match(/(\d+)x\d+/)[1]; check(name, w * r <= sw * 0.95 && Math.abs(w / h - 2) < 0.15, [w, h, r, sw]); };      // 화면 밖으로 넘치지 않는지
    await home(); await sleep(2500); shot('50-pip');
    check('pip_auto', /pinned/i.test(sh('dumpsys activity activities').split('\n').filter(l => /mode=pinned|windowingMode=pinned|PINNED/i.test(l)).join(' ')) && await c.p.ev("getComputedStyle(document.querySelector('.app')).display === 'none'"), await c.p.ev("getComputedStyle(document.querySelector('.app')).display"));
    check('pip_playing', await c.p.ev('!__ullim.engine.deck.a.paused')); await fits('pip_auto_fits');
    await launch(); await sleep(1500); check('pip_back_to_app', await until(() => c.p.ev("getComputedStyle(document.querySelector('.app')).display !== 'none'"), 6000)); shot('51-pip-back');
    await c.p.ev("__ullim.S.pipAuto = false; UllimAndroid.pip('manual'); __ullim.closePlayer()"); await sleep(600);
    // 단추로 띄울 때: 창이 줄어들기 전에 이미 작은 창 모습인지 (늦으면 줄어드는 동안 앱 화면이 비침)
    const t = result.info.pipIn = await c.p.ev("(async () => { const t0 = performance.now(), d = document.documentElement, w = innerWidth, at = () => Math.round(performance.now() - t0), o = { w }; UllimAndroid.pip('enter'); while (at() < 9000 && !(o.look && o.small)) { if (!o.look && d.classList.contains('pip')) o.look = at() || 1; if (!o.small && innerWidth !== w) o.small = at(); await new Promise(r => setTimeout(r, 8)); } o.now = innerWidth; return o; })()");
    check('pip_look_first', t.look && t.small && t.look <= t.small, t); await sleep(1500); shot('52-pip-now'); check('pip_enter', await c.p.ev("getComputedStyle(document.querySelector('.app')).display === 'none'")); await fits('pip_enter_fits'); await launch(); await sleep(1000);
  },
  /** 뒤로 가기: 앱 안에서는 앞 화면으로, 처음 화면에서는 홈으로 (소리는 이어짐) */
  async back(c) {
    sh('cmd overlay enable com.android.internal.systemui.navbar.gestural'); await sleep(2500);
    await launch(); await c.p.ev('__ullim.closePlayer(); __ullim.showPlaylist(__ullim.pls[0])'); await sleep(900);
    const [w, h] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number), y = Math.round(h * 0.45);
    const swipe = async name => { sh(`input motionevent DOWN 2 ${y}`); for (const f of [0.03, 0.08, 0.15, 0.25, 0.35, 0.42]) sh(`input motionevent MOVE ${Math.round(w * f)} ${y}`); await sleep(500); shot(name); sh(`input motionevent UP ${Math.round(w * 0.42)} ${y}`); await sleep(1200); };
    await swipe('60-back-preview');
    check('back_gesture_in_app', await c.p.ev('__ullim.NAV.view') === 'home', await c.p.ev('__ullim.NAV.view'));
    await c.p.ev('__ullim.openPlayer()'); await sleep(900); sh('input keyevent KEYCODE_BACK'); await sleep(1200); check('back_closes_player', !(await c.p.ev('__ullim.PL.open')));
    // 처음 화면에서: 앱을 끝내지 않고 홈으로 (여기서는 아이콘이 아니라 명령으로 열었으므로, 시스템에 맡기면 앱을 끝내 버림)
    const pid = sh(`pidof ${PKG}`).trim(), out = async (name, go) => {
      await c.p.ev("__ullim.go('home')"); await sleep(500); await go(); await sleep(1500);
      check(name + '_goes_home', !front().includes(PKG), front());
      const t = await c.p.ev('__ullim.engine.deck.a.currentTime').catch(() => null); await sleep(1500);
      check(name + '_keeps_playing', sh(`pidof ${PKG}`).trim() === pid && t !== null && playing() && await c.p.ev('!__ullim.engine.deck.a.paused') && await c.p.ev('__ullim.engine.deck.a.currentTime') !== t, { t, m: media() });
      await launch();
    };
    await out('back_key', async () => sh('input keyevent KEYCODE_BACK'));
    await out('back_swipe', async () => swipe('61-back-home-preview'));
  },
  /** 밝기 · 돌리기 · 접기 펴기 · 글자 크기 · 시스템 색이 바뀌어도 앱이 새로 시작되지 않는지 */
  async config(c) {
    await launch(); await c.p.ev('window.__mark = 7; __ullim.openPlayer()'); await sleep(900);
    const last = (t, re) => [...t.matchAll(re)].pop().slice(1).map(Number);
    const turns = result.info.turns = {};
    const same = async (name, turned) => {
      await sleep(2600); shot('70-' + name);
      if (/landscape|unfolded|font/.test(name)) { await sleep(3500); shot(`70-${name}-late`); }
      turns[name] = await seen(c.p).catch(() => null);
      const m = await c.p.ev("[window.__mark, __ullim.engine.deck.a.paused, innerWidth, innerHeight, document.documentElement.dataset.theme]").catch(e => [String(e)]);
      check('config_' + name, m[0] === 7 && m[1] === false, m);
      const [w, h] = last(sh('wm size'), /(\d+)x(\d+)/g), [dpi] = last(sh('wm density'), /: (\d+)/g), want = (turned ? h : w) * 160 / dpi;
      check('fits_' + name, Math.abs(m[2] - want) <= 2, [m[2], +want.toFixed(1)]);      // 화면 배율이 바뀌어도 폭이 맞는지 (안 맞으면 오른쪽이 잘림)
      return m;
    };
    result.info.night = { light: await night(c.p, false) }; check('theme_light', (await same('light'))[4] === 'light'); shot('70-light');
    await c.p.ev("__ullim.closePlayer(); __ullim.go('eq')"); await sleep(900); const sel = ui().find(n => /플랫|사용자|록|팝/.test(n.text) && n.click); if (sel) { tap(sel); await sleep(1500); shot('70-light-select'); sh('input keyevent KEYCODE_BACK'); await sleep(600); }
    await c.p.ev("__ullim.go('home')"); await sleep(700); shot('70-light-home'); await c.p.ev('__ullim.openPlayer()'); await sleep(700);
    result.info.night.dark = await night(c.p, true); console.log('  ', JSON.stringify(result.info.night)); check('theme_dark', (await same('dark'))[4] === 'dark');
    sh('settings put system accelerometer_rotation 0'); await watch(c.p); sh('settings put system user_rotation 1'); await same('landscape', true); sh('settings put system user_rotation 0'); await sleep(1500);
    const size = sh('wm size').match(/(\d+)x(\d+)/).slice(1), den = sh('wm density').match(/(\d+)/)[1];
    await watch(c.p); sh('wm size 2076x2152'); sh('wm density 390'); await same('unfolded'); sh('wm size reset'); sh('wm density reset'); await sleep(2000);
    await watch(c.p); sh('settings put system font_scale 1.3'); await same('font'); sh('settings put system font_scale 1.0'); await sleep(1500);
    const c0 = await c.p.ev('UllimAndroid.palette()');
    sh(`settings put secure theme_customization_overlay_packages '{"android.theme.customization.system_palette":"E8505B","android.theme.customization.accent_color":"E8505B","android.theme.customization.color_source":"preset"}'`); await sleep(3000); await same('palette');
    result.info.palette = [c0, await c.p.ev('UllimAndroid.palette()'), size.join('x'), den];
    await c.p.ev('__ullim.closePlayer()');
  },
  /** (잠깐) 화면 크기 · 배율이 바뀔 때 주 스레드가 무엇을 하는지: 0.35초마다 들여다봄 */
  async why2(c) {
    await launch(); await c.p.ev('__ullim.openPlayer()'); await sleep(1500);
    const pid = sh(`pidof ${PKG}`).trim(), seen = {}, slow = [];
    const look = (name, cmd, n = 26) => {
      sh('rm -f /data/anr/trace_*');
      sh(`${cmd}; for i in $(seq 1 ${n}); do kill -3 ${pid}; sleep 0.35; done; sleep 1`);
      const l = sh('cd /data/anr && for f in $(ls trace_* 2>/dev/null); do grep -m1 "^----- pid" $f; sed -n "/^\\"main\\"/,/^$/p" $f | head -40; echo @@; sed -n "/^\\"RenderThread\\"/,/^$/p" $f | head -14; echo @@@; done').split('@@@').filter(x => /"main"/.test(x));
      const rows = l.map(x => { const [m, r] = x.split('@@'), at = (x.match(/ at \S+ ([\d:.]+)/) || [])[1] || '', fr = m.split('\n').filter(y => /^ +(native: #|at )/.test(y)).map(y => y.trim().replace(/pc [0-9a-f]+ +/, '').replace(/\(BuildId[^)]*\)/, '').replace(/\/\S*\/([^/ ]+)/g, '$1')), rf = (r || '').split('\n').filter(y => /native: #/.test(y)).map(y => y.trim().replace(/pc [0-9a-f]+ +/, '').replace(/\(BuildId[^)]*\)/, '').replace(/\/\S*\/([^/ ]+)/g, '$1')); return { at: at.slice(0, 12), st: (m.match(/tid=1 (\w+)/) || [])[1], key: fr.slice(0, 40), rt: rf.slice(0, 8) }; }).sort((x, y) => x.at < y.at ? -1 : 1);
      const idle = k => /epoll_wait/.test(k.key[0] || '') && k.key.some(y => /nativePollOnce/.test(y)) && !k.key.some(y => /Traversal|draw|WebView/i.test(y));
      console.log(`  [${name}] ${rows.length}번 · 쉬는 때 ${rows.filter(idle).length}`);
      let run = 0; for (const r of rows) { run = idle(r) ? 0 : run + 1; if (run >= 3) slow.push([name, r.at, run]); if (!idle(r)) { const k = r.key.filter(y => /^at /.test(y)).slice(0, 3).join(' < ') + ' || ' + r.key.filter(y => /native/.test(y)).slice(0, 5).join(' < '); (seen[k] ||= { n: 0, r, name }).n++; } }
      console.log('    ', rows.map(r => r.at.slice(6, 10) + (idle(r) ? '·' : '#')).join(' '));
    };
    for (let k = 0; k < 4; k++) {
      look('펼침', 'wm size 2076x2152; wm density 390'); look('접음', 'wm size reset; wm density reset'); look('글자', 'settings put system font_scale 1.3'); look('글자 되돌림', 'settings put system font_scale 1.0');
    }
    for (const [k, v] of Object.entries(seen).sort((x, y) => y[1].n - x[1].n).slice(0, 14)) console.log(`   ${v.n}× [${v.name}] ${v.r.st}\n      ${v.r.key.slice(0, 26).join('\n      ')}\n      RT: ${v.r.rt.join(' < ')}`);
    console.log('   오래 바쁨:', JSON.stringify(slow.filter(x => x[2] >= 5).slice(0, 40)));
    sh('rm -f /data/anr/trace_*');
  },
  /** (잠깐) 닫기 시작할 때 무엇이 다시 그려지는지 */
  async why4(c) {
    const p = c.p; await launch(); await p.ev("__ullim.go('home')"); await p.ev('__ullim.playIndex(0)'); await sleep(3000);
    const layers = new Map(); let ev = [], end = () => 0;
    p.hook = o => { if (o.method === 'Tracing.dataCollected') ev.push(...o.params.value); else if (o.method === 'Tracing.tracingComplete') end(); else if (o.method === 'LayerTree.layerTreeDidChange') for (const l of o.params.layers || []) layers.set(String(l.layerId), l); };
    await p.send('DOM.enable'); const lt = await p.send('LayerTree.enable'); if (lt.error) console.log('LayerTree', lt.error.message);
    const name = async id => { const l = layers.get(id); if (!l) return id; const r = l.backendNodeId ? await p.send('DOM.describeNode', { backendNodeId: l.backendNodeId }) : null; const n = r && r.result && r.result.node; if (!n) return id + ' ' + l.width + 'x' + l.height; const a = n.attributes || [], at = {}; for (let i = 0; i < a.length; i += 2) at[a[i]] = a[i + 1]; return n.nodeName.toLowerCase() + (at.id ? '#' + at.id : '') + (at.class ? '.' + at.class.replace(/ /g, '.') : '') + ' ' + Math.round(l.width) + 'x' + Math.round(l.height); };
    const rasters = async (lab, js, ms = 1500) => {
      ev = []; const fin = new Promise(r => { end = r; });
      const r = await p.send('Tracing.start', { categories: ['cc', 'gpu', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing'].join(','), transferMode: 'ReportEvents' }); if (r.error) { console.log('trace', r.error.message); return; }
      await sleep(400); await p.ev(`(() => { performance.mark('GO'); ${js} })()`); await sleep(ms); await p.send('Tracing.end'); await Promise.race([fin, sleep(20000)]);
      const g = ev.find(e => e.name === 'GO'); if (!g) { console.log(lab, 'GO 없음', ev.length); return; }
      const R = new Map(); for (const e of ev) if (e.name === 'RasterTask' && e.ph === 'X' && e.ts >= g.ts) { const id = String((e.args.tileData || {}).layerId); (R.get(id) || R.set(id, []).get(id)).push(Math.round((e.ts - g.ts) / 1000)); }
      console.log(`  [${lab}]`); for (const [id, l] of R) console.log(`     ×${l.length} @${l.slice(0, 8).join(',')}  ${await name(id)}`);
      const q = ev.filter(e => e.ph === 'X' && e.name === 'CommandBufferService:PutChanged' && e.ts + e.dur >= g.ts && e.dur > 8000).map(e => `${Math.round((e.ts - g.ts) / 1000)}+${Math.round(e.dur / 1000)} ${String((e.args || {}).handler).replace(/-0x.*/, '')}`); console.log('     GPU:', q.slice(0, 24).join(' | '));
    };
    const css = t => p.ev(`(() => { const w = window.__ws = window.__ws || new CSSStyleSheet(); if (!document.adoptedStyleSheets.includes(w)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, w]; w.replaceSync(${JSON.stringify(t)}); })()`);
    const seek = () => p.ev('(() => { __ullim.engine.deck.a.currentTime = 2; })()'), med = l => Object.fromEntries(Object.keys(l[0]).map(k => [k, l.map(x => x[k]).sort((a, b) => a - b)[l.length >> 1]]));
    // inert: 1.4.0 의 앞 판처럼 다 열리면 밑의 화면에 inert 를 달고 닫기 시작할 때 뗌 (같은 장면 안에서)
    await p.ev(`(() => { let was = document.body.classList.contains('pl-open'); new MutationObserver(() => { const on = document.body.classList.contains('pl-open'); if (on === was) return; was = on;
      if (window.__in) for (const k of ['main', 'bnav', 'pbar']) document.getElementById(k).inert = on; }).observe(document.body, { attributes: true, attributeFilter: ['class'] }); })()`);
    const VAR = { now: ['', 0], inert: ['', 1], noamb: ['.ambient { display: none !important }', 0], now2: ['', 0], inert2: ['', 1] };
    for (const [k, [t, on]] of Object.entries(VAR)) {
      await css(t); await p.ev(`(() => { window.__in = ${on}; })()`); await seek(); await sleep(800); const o = { open: [], close: [] };
      for (let n = 0; n < 9; n++) for (const w of ['open', 'close']) { o[w].push(await flow(p, w === 'open')); await sleep(300); }
      console.log('  ', k.padEnd(8), JSON.stringify({ open: med(o.open), close: med(o.close) }), 'close gaps', o.close.map(x => x.gap).join(','), 'open gaps', o.open.map(x => x.gap).join(','));
    }
    await p.ev('(() => { window.__in = 0; })()'); await css('');
    await seek(); await p.ev('__ullim.openPlayer()'); await sleep(2500); await rasters('닫기', '__ullim.closePlayer();'); await sleep(800); await rasters('열기', '__ullim.openPlayer();'); await rasters('다시 닫기', '__ullim.closePlayer();'); await sleep(500); await rasters('홈에서 가만히 3초', '0;', 3000);
    const hm = { fill: [], nofill: [] };
    for (let n = 0; n < 4; n++) for (const k of ['fill', 'nofill']) { await css(k === 'fill' ? '' : '.pprog .fill { will-change: auto !important }'); await seek(); await sleep(1500); hm[k].push((await load(9)).cpu); }
    console.log('   홈에서 재생 중 CPU', JSON.stringify(hm));
    p.hook = null; await p.send('LayerTree.disable'); await p.send('DOM.disable');
  },
  /** 자판이 올라오면 */
  async keyboard(c) {
    sh('settings put secure show_ime_with_hard_keyboard 1');      // 가상 기기에는 키보드가 달려 있는 셈이라, 이것이 없으면 화면 자판이 안 뜨는 판이 있음
    await launch(); await c.p.ev("__ullim.showPlaylist(__ullim.pls[0]); __ullim.toggleSearch(true)"); await sleep(600);
    const n = await c.p.ev("(() => { const i = [...document.querySelectorAll('input')].find(x => x.offsetParent && /search|text/.test(x.type)); if (!i) return null; const r = i.getBoundingClientRect(); return [(r.left + r.width / 2) * devicePixelRatio, (r.top + r.height / 2) * devicePixelRatio]; })()");
    if (!n) { check('keyboard_input_found', false); return; }
    sh(`input tap ${Math.round(n[0])} ${Math.round(n[1])}`); await sleep(2500); shot('80-keyboard');
    result.info.kb = await c.p.ev('UllimAndroid.insets()'); result.info.kbShown = /mInputShown=true|isInputViewShown=true/.test(sh('dumpsys input_method'));
    if (result.info.kbShown) check('keyboard_class', await c.p.ev("document.documentElement.classList.contains('kb')"), result.info.kb);
    sh('input keyevent KEYCODE_BACK'); await sleep(900); await c.p.ev('__ullim.toggleSearch(false)').catch(() => 0);
  },
  /** 지난 버전과 같은 일을 시켜 CPU 시간 · 그린 장면 수를 견줌 (소프트웨어로 그리는 가상 기기라 절댓값은 실제 휴대폰과 다름) */
  async compare() {
    result.info.compare = {};
    for (const [name, apk] of [['old', OLD], ['new', APK]]) {
      if (!apk) continue;
      await install(apk); await launch(); let p = await Page.open(); await songs(p); await p.ev('__ullim.playIndex(0)'); await sleep(6000);
      const r = result.info.compare[name] = {}, seek = at => p.ev(`(() => { const a = __ullim.engine.deck.a; a.currentTime = ${at} < 0 ? a.duration + ${at} : ${at}; })()`);      // 재는 동안 곡이 바뀌지 않게 (곡이 바뀔 때의 일은 change 로 따로)
      await p.ev("__ullim.go('home')"); await seek(2); await sleep(3000); r.home = await load();
      r.first = await sheet(p, true); await seek(2); await sleep(3000); r.player = await load();      // first: 앱을 켜고 처음 열 때
      sh('settings put system accelerometer_rotation 0'); await watch(p); sh('settings put system user_rotation 1'); await sleep(5000); r.turn = await seen(p); sh('settings put system user_rotation 0'); await sleep(2500);
      await p.ev('__ullim.closePlayer()'); await sleep(1500);
      const mv = { open: [], close: [] }, mid = l => Object.fromEntries(Object.keys(l[0]).map(k => [k, l.map(x => x[k]).sort((a, b) => a - b)[l.length >> 1]]));
      for (let k = 0; k < 5; k++) for (const w of ['open', 'close']) { mv[w].push(await sheet(p, w === 'open')); await sleep(300); }
      r.open = mid(mv.open); r.close = mid(mv.close);
      const fl = { open: [], close: [] };
      for (let k = 0; k < 9; k++) for (const w of ['open', 'close']) { fl[w].push(await flow(p, w === 'open')); await sleep(400); }
      r.openFlow = mid(fl.open); r.closeFlow = mid(fl.close); console.log('  ', name, 'flow', JSON.stringify({ open: r.openFlow, close: r.closeFlow, all: fl }));
      await home(); await seek(2); await sleep(3000); r.background = await load(15, true);
      await seek(-4); r.change = await load(15, true);
      sh('input keyevent KEYCODE_SLEEP'); await seek(2); await sleep(4000); r.screenOff = await load(15, true); await wake();
      await launch(); await p.ev("__ullimCommand('pause')"); await sleep(10000); r.paused = await load(10);
      const m = sh(`dumpsys meminfo ${PKG}`).match(/TOTAL PSS:\s*(\d+)/) || sh(`dumpsys meminfo ${PKG}`).match(/TOTAL\s+(\d+)/); r.mem = m ? Math.round(m[1] / 1024) : null;
      p.close();
      // 켜는 시간: 아이콘을 누른 때부터 앱 화면의 첫 글자가 그려질 때까지 (am start 의 시간은 빈 화면이 뜬 때라 견줄 수 없음)
      const starts = [];
      for (let k = 0; k < 7; k++) {
        sh(`am force-stop ${PKG}`); await sleep(2000);
        const t0 = +sh('date +%s%N') / 1e6; await launch(); p = await Page.open();
        const t1 = await p.ev("(async () => { for (let k = 0; k < 60; k++) { const e = performance.getEntriesByName('first-contentful-paint')[0]; if (e) return performance.timeOrigin + e.startTime; await new Promise(r => setTimeout(r, 100)); } return 0; })()");
        if (t1) starts.push(Math.round(t1 - t0)); p.close(); await sleep(1000);
      }
      r.start = starts.sort((a, b) => a - b)[starts.length >> 1]; r.starts = starts;
      console.log('  ', name, JSON.stringify(r));
    }
  },
};

const ctx = {};
sh('settings put global window_animation_scale 1'); sh('settings put system screen_off_timeout 1800000'); sh('locksettings set-disabled false'); await wake();
console.log(`안드로이드 ${result.release} (API ${SDK}) · WebView ${result.webview}`);
for (const k of ONLY.length ? ['boot', ...ONLY.filter(x => x !== 'boot')] : Object.keys(T)) {      // PARTS 는 적은 차례대로 (거듭 적으면 거듭)
  const f = T[k];
  const t = Date.now(); console.log(`[${k}]`);
  result.step = k; if (ctx.p) await wake();                   // 앞 갈래가 화면을 껐다 켰을 때: 켜져 있고 풀려 있는지 먼저
  try { await f(ctx); } catch (e) { check(k + '_ran', false, String(e.stack || e).slice(0, 700)); shot('fail-' + k); try { await wake(); await launch(); ctx.p && ctx.p.close(); ctx.p = await Page.open(15000); } catch (x) { /* 다음 것으로 */ } }
  const cr = crashes(); if (cr) { check(k + '_no_crash', false, cr); sh('logcat -b crash -c'); }
  const no = anrs(); if (no) { check(k + '_no_anr', false); console.log(no.replace(/^/gm, '   | ')); shot('anr-' + k); }
  if (ctx.p && ctx.p.errs.length) { check(k + '_no_js_errors', false, ctx.p.errs.slice(0, 3)); ctx.p.errs = []; }
  console.log(`   ${((Date.now() - t) / 1000).toFixed(0)}s`);
}
writeFileSync(`${OUT}/result.json`, JSON.stringify(result, null, 1));
try { writeFileSync(`${OUT}/logcat.txt`, adb('logcat', '-d', '-t', '6000')); } catch (e) { /* 기기가 꺼짐 */ }
console.log(JSON.stringify(result.info, null, 1));
console.log(result.bad.length ? `FAIL ${result.bad.join(', ')}` : `android device ok (${result.ok.length})`);
process.exit(result.bad.length ? 1 : 0);

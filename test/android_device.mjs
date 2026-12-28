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
/** 화면의 글 · 단추 (uiautomator). 화면이 쉬지 않고 바뀌면 못 읽고 끝나므로, 앞서 읽은 것을 다시 보지 않게 먼저 지움 → 못 읽었으면 빈 목록 */
const ui = () => {
  const x = sh('rm -f /sdcard/u.xml; uiautomator dump /sdcard/u.xml > /sdcard/u.log 2>&1; cat /sdcard/u.xml 2>/dev/null || cat /sdcard/u.log'), out = [];
  if (!x.includes('<node ')) console.log('    (화면을 못 읽음)', x.trim().slice(0, 160));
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
  const off = bootAt(); sh(`dumpsys gfxinfo ${PKG} reset`);
  const [t0, t1] = await p.ev(`new Promise(done => { const b = document.getElementById('player'), t0 = Date.now(); __ullim.${go ? 'openPlayer' : 'closePlayer'}();
    let last = 0; const f = () => { const n = Date.now(); if (b.getAnimations().length) last = n; if (last ? n - last > 150 : n - t0 > 1500) done([t0, last || n]); else setTimeout(f, 8); }; setTimeout(f, 8); })`);
  await sleep(700);
  const at = shown(off, t0, t1 + 900); at.splice(at.findIndex(v => v > t1) + 1 || at.length);      // 다 온 모습이 나온 장면까지
  const g = at.map((v, i) => v - (i ? at[i - 1] : t0));
  return { first: Math.round((at[0] || t1) - t0), ms: t1 - t0, frames: at.length, gap: Math.round(Math.max(0, ...g)), end: Math.round((at[at.length - 1] || t1) - t0) };
};
/** 휴대폰의 시계(Date.now)와 켜진 뒤의 시간 사이 (ms) */
const bootAt = () => { const [wall, up] = sh('date +%s%N; cat /proc/uptime').split('\n'); return +up.split(' ')[0] * 1000 - wall / 1e6; };
/** 휴대폰 화면에 정말 나온 장면들의 때 (t0 ~ t1, Date.now 기준) */
const shown = (off, t0, t1) => {
  const at = [];
  for (const m of sh(`dumpsys gfxinfo ${PKG} framestats`).matchAll(/---PROFILEDATA---\s*\n([^\n]*)\n([\s\S]*?)---PROFILEDATA---/g)) {
    const k = m[1].split(',').indexOf('FrameCompleted');
    for (const l of m[2].trim().split('\n')) { const v = +l.split(',')[k] / 1e6 - off; if (v >= t0 && v <= t1) at.push(v); }
  }
  return at.sort((a, b) => a - b);
};
/** 재생 화면을 연 채 곡을 바꾼 뒤 1.2초: 나온 장면 수 · 가장 길었던 장면 사이(ms). 그림 카드가 넘어가는 동안 멈칫하는지 */
const songFlow = async (p, i) => {
  const off = bootAt(); sh(`dumpsys gfxinfo ${PKG} reset`);
  const t0 = await p.ev(`(() => { const t = Date.now(); void __ullim.playIndex(${i}); return t; })()`); await sleep(1900);
  const at = shown(off, t0, t0 + 1200), g = [...at, t0 + 1200].map((v, k) => v - (k ? at[k - 1] : t0));
  songFlow.raw.push(at.map(v => Math.round(v - t0)).join(' '));
  return { frames: at.length, gap: Math.round(Math.max(...g)) };
};
songFlow.raw = [];
/** 떠 있는 재생 알림: 7 = 시스템 플레이어, 9 = 울림 모양. 늘 하나만 떠 있어야 함 */
const recs = () => sh('dumpsys notification --noredact').split('NotificationRecord(').slice(1).filter(b => /^\S+ pkg=/.test(b) && b.slice(0, 200).includes(`pkg=${PKG} `) && /\bid=[79]\b/.test(b.slice(0, 200)));
const ids = l => [...new Set(l.map(b => b.match(/\bid=(\d)/)[1]))].join();
const own = () => { const l = recs(); return ids(l) === '9' && /channel=playback_own\b/.test(l[0].slice(0, 500)); }, system = () => { const l = recs(); return ids(l) === '7' && /channel=playback\b/.test(l[0].slice(0, 500)); };
/** 알림창 열고 닫기 · 울림 모양 알림의 단추 */
const open = async () => { sh('cmd statusbar expand-notifications'); await sleep(3500); }, shut = async () => { sh('cmd statusbar collapse'); await sleep(1200); };
const btn = id => ui().find(n => n.id === `${PKG}:id/${id}`);
/** 재생 막대가 어디까지 찼는지 (px). line: 막대 한 줄의 색 [[r,g,b]…] — 오른쪽 끝(안 찬 색)에서 왼쪽으로 가며 찬 색의 반을 넘는 자리 */
const filled = line => {
  const n = line.length, z = line.slice(-Math.max(3, n >> 6)).reduce((a, c) => a.map((v, i) => v + c[i]), [0, 0, 0]).map(v => v / Math.max(3, n >> 6)), d = line.map(c => Math.hypot(c[0] - z[0], c[1] - z[1], c[2] - z[2]));
  let x = n - 1; while (x > 0 && d[x] < 16) x--;
  const half = d[Math.max(0, Math.round(x - n * 0.06))] / 2; while (x > 0 && d[x] < half) x--;
  return x <= 0 ? 0 : x + (d[x] - half) / Math.max(1, d[x] - (d[x + 1] || 0));
};
/** 앱 · 화면 엔진(렌더러)이 무너진 기록 */
const crashes = () => {
  let l = ''; try { l = adb('logcat', '-d', '-b', 'crash', '-v', 'raw'); } catch (e) { return ''; }
  const at = l.search(new RegExp(`Process: ${PKG.replace(/\./g, '\\.')}\\b|>>> ${PKG.replace(/\./g, '\\.')}|(?:Process: |>>> ).*webview.*sandboxed_process`));
  return at < 0 ? '' : l.slice(at, at + 2500);
};
/** 앱이 '응답하지 않음'(ANR)으로 적힌 기록: 까닭 · 그때 주 스레드가 하던 일 · 누가 CPU 를 쓰고 있었는지.
    그래픽 카드가 없는 가상 기기에서는 주 스레드가 늘 '장면이 다 그려지기'를 기다리므로(화면 크기를 바꾸면 한 장에 몇 초) 드물게 저절로 생김 → 그때는 알리기만 함 */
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
    await c.p.ev("__ullim.openSet('noti')"); await sleep(900); shot('07-settings-noti'); await c.p.ev('__ullim.back()'); await sleep(400);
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
    sh('cmd statusbar expand-notifications'); await sleep(4000); shot('21-shade');
    const all = sh('dumpsys notification --noredact').split('NotificationRecord(').slice(1).filter(b => b.slice(0, 200).includes(`pkg=${PKG} `));      // 수면 타이머와 재생 알림이 '울림 2' 한 줄로 묶이면 단추가 가려짐
    check('not_bundled', !all.some(b => /ranker_group|Aggregate_/.test(b)), all.map(b => b.slice(0, 260)));
    sh('cmd statusbar collapse'); await sleep(1200);
    sh('input keyevent KEYCODE_SLEEP'); await sleep(3000); sh('input keyevent KEYCODE_WAKEUP'); await sleep(4000); shot('22-lockscreen-live'); await wake();
    await c.p.ev("__ullimCommand('sleepOff')"); await sleep(900);
    check('sleep_notification_gone', !sh('dumpsys notification --noredact').split('NotificationRecord(').some(b => b.includes(`pkg=${PKG}`) && /id=8\b/.test(b)));
  },
  /** 재생 알림의 모양 (안드로이드 13+): 잠금을 푼 동안에는 앱이 그린 울림 모양, 화면이 꺼지거나 잠기면 시스템 플레이어. 처음 재생할 때 알림 권한을 물음 */
  async card(c) {
    await launch(); await c.p.ev('__ullim.closePlayer()'); if (await c.p.ev('__ullim.engine.deck.a.paused')) key('play');
    const rec = () => recs()[0] || '';
    const why = () => ({ first: rec().slice(0, 900), all: sh('dumpsys notification --noredact').split('NotificationRecord(').slice(1).map(b => b.slice(0, 130)), head: sh('dumpsys notification --noredact').slice(0, 300),
      log: sh('logcat -d -b all').split('\n').filter(l => /Ullim|NotificationService|NotifService|NotificationManager|notification_(cancel|enqueue|canceled)|RemoteViews|InflationTask|NotifContentInflater|AndroidRuntime|Bad notification/i.test(l)).slice(-25) });
    if (SDK < 33) { await home(); await open(); shot('25-shade-card'); await shut(); check('card_system_before_13', system(), rec().slice(0, 500)); return; }
    const is = (name, ok) => check(name, ok, ok ? '' : why());
    // 시스템 플레이어가 정말 보이는지: SystemUI 가 지금 곡의 제목을 쓰고 있음 (물결 막대가 움직이면 화면을 못 읽으므로 멈춘 채로)
    const seen = async () => { const t = await c.p.ev('__ullim.engine.deck.track.title'); return ui().some(n => n.pkg === 'com.android.systemui' && (n.text === t || n.desc.includes(t))); };
    is('card_own', await until(own, 8000, 600));
    await home(); await open(); shot('25-shade-card');
    key('pause'); await sleep(2500);                     // 흐르는 시간 글자가 멈춰야 화면을 읽을 수 있음 (uiautomator 는 1초 동안 잠잠하기를 기다림)
    const k = await until(() => btn('w_play'), 9000, 900);
    if (check('card_button', !!k, ui().map(n => n.id || n.desc || n.text).filter(Boolean).slice(0, 40))) {
      result.info.card = { play: [k.desc, k.w, k.h], system: ui().some(n => /actionPlayPause/.test(n.id)), buttons: ui().filter(n => n.id.startsWith(PKG)).map(n => n.id.split('/')[1]) };
      check('card_replaces_player', !result.info.card.system, result.info.card);
      shot('26-shade-card-paused');
      tap(k); check('card_plays', await until(() => c.p.ev('!__ullim.engine.deck.a.paused'), 6000)); await sleep(1500); shot('25-shade-card-playing'); tap(k); check('card_pauses', await until(() => c.p.ev('__ullim.engine.deck.a.paused'), 6000)); await sleep(2500);
      const sfl = btn('n_shuffle'), at = n => n && [n.desc, n.x, n.y, n.w, n.h];
      if (sfl) {      // 펼쳐진 알림일 때만 보임
        const was = await c.p.ev('__ullim.S.shuffle'); let ok = false, n = 0;
        while (!ok && n++ < 2) { tap(sfl); ok = await until(() => c.p.ev(`__ullim.S.shuffle !== ${was}`), 6000); if (!ok) { shot('26-shade-shuffle'); console.log('    (무작위 단추가 듣지 않음)', JSON.stringify([at(sfl), at(btn('n_shuffle')), at(btn('w_play'))])); } }
        check('card_shuffle', ok, why()); result.info.card.shuffleTaps = n; await sleep(1500); check('card_shuffle_icon', (btn('n_shuffle') || {}).desc !== sfl.desc, at(btn('n_shuffle'))); await c.p.ev(`__ullim.S.shuffle = ${was}`);
      }
      tap(k); check('card_plays_again', await until(() => c.p.ev('!__ullim.engine.deck.a.paused'), 6000)); await sleep(1200);
    }
    await shut();
    key('pause'); await sleep(800); sh('input keyevent KEYCODE_SLEEP'); is('card_locked_system', await until(system, 8000, 600));
    sh('input keyevent KEYCODE_WAKEUP'); await sleep(3500); if (locked()) { is('card_lockscreen_system', system()); check('card_lockscreen_player', await until(seen, 6000, 700), ui().map(n => n.text || n.desc).filter(Boolean).slice(0, 30)); shot('27-lock-card'); }
    await wake(); is('card_unlocked_own', await until(own, 8000, 600));
    await c.p.ev("UllimAndroid.opt('ownCard', false)"); is('card_setting_system', await until(system, 6000, 600)); await open();
    check('card_system_player', await until(seen, 12000, 900), ui().map(n => n.text || n.desc).filter(Boolean).slice(0, 40)); shot('28-shade-system'); await shut(); key('play');
    await c.p.ev("UllimAndroid.opt('ownCard', true)"); is('card_setting_own', await until(own, 6000, 600)); await sleep(1500); is('card_stays', own());      // 모양을 바꾼 바로 뒤에 시스템이 치워 버리지 않는지
    // 권한이 없는 휴대폰: 켤 때가 아니라 처음 재생할 때 묻고, 그 전에는 시스템 플레이어
    c.p.close(); sh(`pm revoke ${PKG} android.permission.POST_NOTIFICATIONS`); sh(`pm clear-permission-flags ${PKG} android.permission.POST_NOTIFICATIONS user-set user-fixed`); await sleep(1500);
    await launch(); c.p = await Page.open(); await sleep(1500);
    const ask = () => ui().find(n => /permission_allow_button$/.test(n.id));
    check('card_no_ask_at_start', !ask());
    await c.p.ev('void __ullim.playIndex(0)'); const yes = await until(ask, 12000, 900); shot('29-ask');
    if (check('card_asks_on_play', !!yes, front())) { is('card_system_until_allowed', system()); tap(yes); is('card_own_after_allow', await until(own, 9000, 600)); await sleep(1500); is('card_stays_after_allow', own()); }
    check('card_plays_on', await until(() => c.p.ev('!__ullim.engine.deck.a.paused'), 6000));
  },
  /** 재생 막대가 끊김 없이 흐르는지: 앱 안(보통 · 배터리 절약 모드) · 울림 모양 알림(다시 띄우지 않아도 곡과 같은 빠르기로) · 알림의 막대를 누르면 그 자리로 · 밀어서 치우면 다시 나오지 않음 */
  async bar(c) {
    const at = s => c.p.ev(`__ullim.engine.deck.a.currentTime = ${s}`), info = result.info.bar = {};
    await launch(); await c.p.ev("__ullim.closePlayer(); __ullim.go('home'); __ullim.S.repeat = 'one'; void __ullim.playIndex(0)"); check('bar_song', await until(() => c.p.ev('!__ullim.engine.deck.a.paused && __ullim.engine.deck.a.currentTime > 1'), 15000));
    // 앱 안의 막대: 한 걸음의 크기(화면 점) · 걸음 사이(ms) · 번진 끝의 길이(tip). 시험 곡은 1분짜리라 1초에 15점쯤 흐름
    const flows = () => c.p.ev(`new Promise(done => { const n = document.getElementById('pprogFill'), w = n.offsetWidth * devicePixelRatio, x = () => w + new DOMMatrix(getComputedStyle(n).transform).m41 * devicePixelRatio, o = [[performance.now(), x()]], raw = [], a = __ullim.engine.deck.a;
      let was = a.currentTime; const spy = setInterval(() => { if (a.currentTime !== was) { raw.push(a.currentTime - was); was = a.currentTime; } }, 4), m = new MutationObserver(() => o.push([performance.now(), x()])); m.observe(n, { attributes: true, attributeFilter: ['style'] });
      setTimeout(() => { m.disconnect(); clearInterval(spy); const d = o.slice(1).map((v, i) => [v[0] - o[i][0], v[1] - o[i][1]]), mid = (l, q) => +[...l].sort((p, r) => p - r)[Math.floor((l.length - 1) * q)].toFixed(2), sec = (o[o.length - 1][0] - o[0][0]) / 1000;
        done({ steps: +(d.length / sec).toFixed(1), step: mid(d.map(v => v[1]), .5), step95: mid(d.map(v => v[1]), .95), back: d.filter(v => v[1] < -.01).length, gap95: mid(d.map(v => v[0]), .95), pace: +((o[o.length - 1][1] - o[0][1]) / sec).toFixed(1), want: +(w / a.duration).toFixed(1), tip: +(parseFloat(getComputedStyle(n).getPropertyValue('--tip')) * devicePixelRatio).toFixed(1), saving: UllimAndroid.powerSave(), engine: raw.length ? mid(raw, .5) : 0 }); }, 8000); })`);
    await at(4); await sleep(3000); info.normal = await flows();
    const save = async () => { for (let k = 0; k < 6; k++) { sh('cmd power set-mode 1'); await sleep(1500); if (await c.p.ev('UllimAndroid.powerSave()')) return; } };      // (충전기를 뺀 것이 알려지기 전에는 절약 모드가 안 켜질 때가 있음)
    const fine = v => v.tip > 12 && v.step95 < v.tip / 10 && v.steps < 18;      // 걸음마다 끝의 점들이 1할도 안 바뀌고(띡띡 보이지 않음), 필요 없이 자주 걷지도 않음(배터리)
    sh('dumpsys battery unplug'); await save(); check('bar_saver_told', await until(() => c.p.ev("document.documentElement.classList.contains('saving') && document.documentElement.dataset.glass === 'off'"), 5000, 300));
    for (let k = 0; k < 3; k++) { await at(4); await sleep(3000); info.saving = await flows(); if (fine(info.saving)) break; }      // 가상 기기가 다른 일로 멈칫한 때(걸음 사이 0.3초)를 만나면 한 번 더
    if (!fine(info.normal)) { sh('cmd power set-mode 0'); await c.p.ev("__ullim.S.glass = 'off'; __ullim.setGlassMode()"); await sleep(1500); await at(4); await sleep(2000); info.noGlass = await flows(); await c.p.ev("__ullim.S.glass = 'auto'; __ullim.setGlassMode()"); await save(); }      // 그래픽 카드 없는 가상 기기는 유리 한 장에 0.2초
    for (const k of ['normal', 'saving']) check(`bar_flows_${k}`, info[k].saving === (k === 'saving') && info[k].back === 0 && (fine(info[k]) || k === 'normal' && fine(info.noGlass)) && Math.abs(info[k].pace / info[k].want - 1) < .08, [info[k], info.noGlass]);
    if (SDK >= 33) {
      // 알림창에서: 배터리 절약 모드에서도 흐르는지부터
      const posts = () => sh('logcat -d -b events -v epoch').split('\n').filter(l => /notification_enqueue/.test(l) && l.includes(`${PKG},9,`)).map(l => +l.trim().split(/\s+/)[0] * 1000);
      const now = () => +sh('date +%s%N') / 1e6, song = () => c.p.ev('[Date.now(), __ullim.engine.deck.a.currentTime, __ullim.engine.deck.a.duration]');
      const grab = box => { const t0 = now(), b = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 64e6, timeout: 60000 }), w = b.readUInt32LE(0), h = b.readUInt32LE(4), head = b.length - w * h * 4, y = Math.round(box.y); return { t: t0 + 150, x: filled(Array.from({ length: box.w }, (_, i) => { const o = head + (y * w + Math.round(box.x - box.w / 2) + i) * 4; return [b[o], b[o + 1], b[o + 2]]; })) / box.w }; };
      /** 알림창에 보이는 막대를 여러 번 찍어 곡의 자리와 견줌 */
      const follow = async (box, n = 7) => { const l = []; for (let k = 0; k < n; k++) { l.push(grab(box)); await sleep(500); } const s = await song(); return l.map(v => [+v.x.toFixed(4), +((s[1] - (s[0] - v.t) / 1000) / s[2]).toFixed(4)]); };
      const near = l => { const a = l[0], z = l[l.length - 1]; return l.every((v, i) => v[1] - v[0] > -.02 && v[1] - v[0] < .09 && (!i || v[0] > l[i - 1][0] - .03)) && z[0] - a[0] > .04      /* 다시 띄운 알림이 화면에 나오기까지 이 느린 기기에서는 몇 초 걸려 그만큼 물러날 때가 있음 */ && Math.abs((z[0] - a[0]) / (z[1] - a[1]) - 1) < .25; };
      const settled = box => until(async () => { const g = grab(box), s = await song(), f = (s[1] - (s[0] - g.t) / 1000) / s[2]; return Math.abs(g.x - f) < .06; }, 9000, 300);      // 새 자리가 화면에 나올 때까지
      await home(); key('pause'); await sleep(1500); await open(); const box = await until(() => btn('n_line'), 9000, 900);
      if (check('bar_in_card', !!box && box.w > 200, ui().map(n => n.id || n.text).filter(Boolean).slice(0, 40))) {
        info.box = [box.x, box.y, box.w, box.h].map(Math.round); const poke = f => sh(`input tap ${Math.round(box.x - box.w / 2 + box.w * f)} ${Math.round(box.y)}`);
        poke(.225); await sleep(2500); const r = await song(); info.rest = [+grab(box).x.toFixed(4), +(r[1] / r[2]).toFixed(4)]; check('bar_card_rest', Math.abs(info.rest[0] - .225) < .012 && Math.abs(info.rest[1] - .225) < .01, info.rest); shot('32-bar-paused');      // 멈춘 채 막대를 누름
        key('play'); await sleep(1500); await settled(box); info.card_saving = await follow(box); check('bar_card_flows_saving', near(info.card_saving), info.card_saving);
        sh('cmd power set-mode 0'); await sleep(1500); await at(6); await sleep(2000); await settled(box);
        // 영상으로: 장면마다 끝이 얼마씩 가는지. 다시 띄운 알림은 기기가 느릴수록 늦게 나옴(한 장에 0.24초 걸리는 17 가상 기기에서는 2 ~ 3초, 화면을 작게 해서 0.05초로 줄이면 0.6초 안팎으로 고르게) → 그사이 기기가 멈칫하면 막대가 튄 것처럼 보이므로 세 번까지 찍어 봄
        for (let k = 1; k <= 3; k++) {
          const t0 = now(); sh('rm -f /sdcard/bar.mp4; screenrecord --time-limit 7 --bit-rate 16000000 /sdcard/bar.mp4'); const t1 = now(); shot('33-bar-card');
          try {
            adb('pull', '/sdcard/bar.mp4', `${OUT}/bar.mp4`);
            const x0 = Math.round(box.x - box.w / 2), run = (cmd, ...a) => execFileSync(cmd, a, { maxBuffer: 512e6, timeout: 60000 });
            const raw = run('ffmpeg', '-loglevel', 'error', '-i', `${OUT}/bar.mp4`, '-vf', `crop=${box.w & ~1}:2:${x0}:${Math.round(box.y) - 1}`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'), w = box.w & ~1, size = w * 2 * 3;
            const ts = String(run('ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', `${OUT}/bar.mp4`)).trim().split('\n').map(parseFloat);
            const xs = Array.from({ length: Math.floor(raw.length / size) }, (_, f) => filled(Array.from({ length: w }, (_, i) => { const o = f * size + i * 3; return [raw[o], raw[o + 1], raw[o + 2]]; })));
            const d = xs.slice(1).map((v, i) => [ts[i + 1] - ts[i], v - xs[i]]), sec = ts[xs.length - 1] - ts[0], go = d.filter(v => v[1] >= 0), sum = (l, i) => l.reduce((t, v) => t + v[i], 0), p = posts().filter(t => t > t0 && t < t1).length;
            info.video = { frames: xs.length, sec: +sec.toFixed(1), px: +(xs[xs.length - 1] - xs[0]).toFixed(1), want: +(box.w / 60 * sec).toFixed(1), pace: +(sum(go, 1) / sum(go, 0) / (box.w / 60)).toFixed(3), most: +Math.max(...d.map(v => v[1])).toFixed(1), jump: +Math.max(...d.map(v => v[1] - box.w / 60 * v[0])).toFixed(1), back: +Math.min(...d.map(v => v[1])).toFixed(1), posts: p, xs: xs.filter((_, i) => i % 6 === 0).map(v => +v.toFixed(1)).join(' ') };
            const v = info.video, smooth = v.frames > 12 && Math.abs(v.pace - 1) < .15 && v.jump < box.w * .02 && v.back > -box.w * .02;      // pace: 노래의 빠르기를 1 로 (다시 띄운 순간 물러난 장면은 빼고) · jump: 지난 장면부터 흐른 시간보다 더 간 만큼
            if (!smooth && k < 3) { console.log('    (고르지 않음 → 다시 찍음)', JSON.stringify(v)); await at(6); await sleep(3000); await settled(box); continue; }
            check('bar_card_smooth', smooth, v);
          } catch (e) { console.log('    (영상으로 못 봄)', String(e.message).slice(0, 300)); }
          break;
        }
        await at(8); await sleep(1500); await settled(box); info.card = await follow(box, 10); check('bar_card_flows', near(info.card), info.card);
        // 누르면 그 자리로 (스무 칸 가운데 열여섯째의 가운데 = 77.5%)
        await at(5); await sleep(2500); let q; for (let k = 0; k < 3; k++) { poke(.775); if (await until(async () => (q = await song())[1] > 45 && q[1] < 53, 2500, 400)) break; } info.seek = q[1]; check('bar_card_seeks', q[1] > 45 && q[1] < 53, q); shot('34-bar-seek');      // (다시 띄우는 사이에 누르면 듣지 않음 → 사람처럼 한 번 더)
        // 접은 알림에서도
        await at(3); key('pause'); await sleep(2000); const fold = ui().filter(n => n.id === 'android:id/expand_button').find(n => Math.abs(n.y - box.y) < box.w); if (fold) { tap(fold); await sleep(2500); }
        const small = btn('n_line'); if (small && Math.abs(small.y - box.y) > 8) { key('play'); await sleep(1500); await settled(small); info.small = await follow(small, 5); check('bar_small_flows', near(info.small), info.small); shot('35-bar-small'); } else { console.log('    (접은 알림을 못 봄)', !!fold, small && [small.y, box.y]); key('play'); await sleep(1500); }
        // 밀어서 치움 (14+): 재생 중에는 다시 나오지 않다가 곡이 바뀌면 나옴
        if (SDK >= 34) {
          await at(3); await sleep(800); const y = Math.round((small || box).y) - 60; const wide = +sh('wm size').match(/(\d+)x\d+/)[1]; await sleep(1700);
          // 손짓: 16+ 는 나눠서 끌면 늘 치워짐. 14 · 15 의 가상 기기는 천천히 끌면 제자리로 돌아가고 빠르게 쓸어도 넷에 하나쯤만 알아챔(카드는 손가락을 따라옴) → 여러 번 해 보고, 그래도 안 되면 건너뜀
          const drag = (a, b, n = 14) => sh([`input motionevent DOWN ${Math.round(wide * a)} ${y}`, ...Array.from({ length: n }, (_, i) => `input motionevent MOVE ${Math.round(wide * (a + (b - a) * (i + 1) / n))} ${y}`), `input motionevent UP ${Math.round(wide * b)} ${y}`].join('; '));
          const flick = (a, b) => sh(`input swipe ${Math.round(wide * a)} ${y} ${Math.round(wide * b)} ${y} 300`), ways = [() => drag(.16, .95), () => flick(.16, .97), () => drag(.84, .05), () => flick(.84, .03)], tries = SDK >= 36 ? [...ways, ...ways] : Array.from({ length: 10 }, (_, i) => ways[i % 2 * 2 + 1]);
          let off = false; for (const go of tries) { info.swipes = (info.swipes || 0) + 1; go(); if (off = await until(() => !recs().length, 3000, 400)) break; }
          if (!off && SDK < 36) console.log('    (밀어서 치우기를 가상 기기가 못 알아챔 — 건너뜀)');
          else if (!check('bar_card_swipes_away', off, [recs().map(b => b.slice(0, 300)), sh('logcat -d -b events').split('\n').filter(l => /notification_(cancel|canceled|enqueue)/.test(l) && l.includes(PKG)).slice(-6)])) shot('36-bar-swipe');
          else { await sleep(9000); check('bar_card_stays_away', !recs().length && await c.p.ev('!__ullim.engine.deck.a.paused'), recs().map(b => b.slice(0, 300))); key('next'); check('bar_card_comes_back', await until(own, 8000, 600), ids(recs())); }
        }
        await shut(); key('next'); await until(own, 8000, 600);      // 밀어서 치운 것이 늦게 먹혔더라도 다시 나오게
        // 알림창이 닫혀 있을 때 얼마나 자주 다시 띄우고, 그 값이 얼마인지 (시스템 화면의 CPU 까지)
        const sysui = () => { const f = sh(`cat /proc/${sh('pidof com.android.systemui').trim().split(' ')[0]}/stat`), v = f.slice(f.lastIndexOf(')') + 2).split(' '); return (+v[11] + +v[12]) * 10; };
        const idle = async ms => { const t = now(), a = [cpu(), sysui()]; await sleep(ms); const b = [cpu(), sysui()], s = (now() - t) / 1000; return { posts: posts().filter(v => v > t).length, app: +((b[0] - a[0]) / 10 / s).toFixed(1), systemui: +((b[1] - a[1]) / 10 / s).toFixed(1), sec: +s.toFixed(1) }; };
        await at(2); await sleep(11000); info.closed = await idle(16000); check('bar_posts_seldom', info.closed.posts >= 2 && info.closed.posts <= 5, info.closed);
        await launch(); await at(2); await sleep(3000); info.inApp = await idle(20000); check('bar_posts_in_app', info.inApp.posts <= 2, info.inApp);
        const t2 = now(); await open(); await sleep(500); check('bar_fresh_when_opened', posts().some(v => v > t2 && v < t2 + 5500), posts().slice(-4).map(v => Math.round(v - t2))); await shut();
      } else await shut();
    }
    sh('cmd power set-mode 0'); sh('dumpsys battery reset'); await c.p.ev("__ullim.S.repeat = 'all'"); if (!await c.p.ev('__ullim.engine.deck.a.paused')) key('play');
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
    await launch(); await c.p.ev("__ullim.closePlayer(); __ullim.go('home'); __ullim.showPlaylist(__ullim.pls[0])"); await sleep(900);
    const [w, h] = sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number), y = Math.round(h * 0.45);
    // 누르고 0.25초 안에 움직이지 않으면 시스템이 뒤로 가기로 치지 않음 → 누르기와 밀기를 한 명령으로 (따로 보내면 느린 가상 기기에서 가끔 늦음), 그래도 못 받았으면 다시
    const swipe = async (name, done) => {
      for (let k = 1; k <= 3; k++) {
        sh([`DOWN 2 ${y}`, ...[0.03, 0.08, 0.15, 0.25, 0.35, 0.42].map(f => `MOVE ${Math.round(w * f)} ${y}`)].map(e => 'input motionevent ' + e).join('; '));
        await sleep(500); shot(name); sh(`input motionevent UP ${Math.round(w * 0.42)} ${y}`); await sleep(1200);
        (result.info.backTries ??= {})[name] = k; if (await until(done, 3000)) break;
      }
    };
    await swipe('60-back-preview', async () => await c.p.ev('__ullim.NAV.view') === 'home');
    check('back_gesture_in_app', await c.p.ev('__ullim.NAV.view') === 'home', await c.p.ev('__ullim.NAV.view'));
    // 토크백이 읽는 나무: 재생 화면이 덮고 있으면 그것만, 닫으면 다시 밑의 화면
    const reads = async want => { let t = []; for (let k = 0; k < 6 && !t.includes(want); k++) { if (k) await sleep(700); t = ui().filter(n => n.pkg === PKG).map(n => n.text || n.desc).filter(Boolean); } return t; };
    key('pause'); await sleep(900);                       // 재생 중에는 시간 · 물결이 계속 바뀌어 읽는 도구가 '조용해지기'를 기다리다 그만둠
    let t = await reads('홈'); check('reader_sees_home', t.includes('홈') && !t.includes('닫기'), t);
    await c.p.ev('__ullim.openPlayer()'); await sleep(900); t = await reads('닫기'); check('reader_sees_player_only', t.includes('닫기') && !t.includes('홈'), t);
    sh('input keyevent KEYCODE_BACK'); await sleep(1200); check('back_closes_player', !(await c.p.ev('__ullim.PL.open'))); t = await reads('홈'); check('reader_sees_home_again', t.includes('홈') && !t.includes('닫기'), t);
    key('play'); await sleep(900);
    // 처음 화면에서: 앱을 끝내지 않고 홈으로 (여기서는 아이콘이 아니라 명령으로 열었으므로, 시스템에 맡기면 앱을 끝내 버림)
    const pid = sh(`pidof ${PKG}`).trim(), out = async (name, go) => {
      await c.p.ev("__ullim.go('home')"); await sleep(500); await go(); await sleep(1500);
      check(name + '_goes_home', !front().includes(PKG), front());
      const t = await c.p.ev('__ullim.engine.deck.a.currentTime').catch(() => null); await sleep(1500);
      check(name + '_keeps_playing', sh(`pidof ${PKG}`).trim() === pid && t !== null && playing() && await c.p.ev('!__ullim.engine.deck.a.paused') && await c.p.ev('__ullim.engine.deck.a.currentTime') !== t, { t, m: media() });
      await launch();
    };
    await out('back_key', async () => sh('input keyevent KEYCODE_BACK'));
    await out('back_swipe', async () => swipe('61-back-home-preview', async () => !front().includes(PKG)));
  },
  /** 밝기 · 돌리기 · 접기 펴기 · 글자 크기 · 시스템 색이 바뀌어도 앱이 새로 시작되지 않는지 */
  async config(c) {
    await launch(); await c.p.ev('window.__mark = 7; __ullim.openPlayer()'); await sleep(900);
    const last = (t, re) => [...t.matchAll(re)].pop().slice(1).map(Number);
    const turns = result.info.turns = {};
    const same = async (name, turned) => {
      await sleep(2600); shot('70-' + name);
      const [w, h] = last(sh('wm size'), /(\d+)x(\d+)/g), [dpi] = last(sh('wm density'), /: (\d+)/g), want = (turned ? h : w) * 160 / dpi;
      if (/landscape|unfolded|font/.test(name)) { await sleep(3500); await until(async () => Math.abs(await c.p.ev('innerWidth') - want) <= 2, 15000, 500); await sleep(2500); shot(`70-${name}-late`); }      // 그래픽 카드 없는 가상 기기는 5초 넘게 걸리기도 함 → 다 바뀐 뒤에 찍기
      turns[name] = await seen(c.p).catch(() => null);
      const m = await c.p.ev("[window.__mark, __ullim.engine.deck.a.paused, innerWidth, innerHeight, document.documentElement.dataset.theme]").catch(e => [String(e)]);
      check('config_' + name, m[0] === 7 && m[1] === false, m);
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
  /** 막대 유리: 뒤로 지나가는 것이 어느 판의 화면 엔진(웹뷰 91 ~ 149)에서나 한 번만, 뒤집히지 않고 비치는지 (1.5.1 까지: 위 · 아래 가장자리에 거울처럼 한 번씩) */
  async glass(c) {
    await launch(); key('pause'); await c.p.ev("window.__was = [__ullim.S.glass, __ullim.S.theme]; __ullim.S.glass = 'rich'; __ullim.S.theme = 'dark'; __ullim.setGlassMode(); __ullim.applyTheme(); __ullim.closePlayer(); __ullim.go('eq')");
    await sleep(4000); shot('71-glass');
    const [x, top, bot, dpr] = await c.p.ev(`(() => { const m = document.getElementById('main'), s = document.getElementById('scroller'), g = document.getElementById('pbarGlass'), r = g.getBoundingClientRect();
      const add = (css, id) => { const n = document.createElement('i'); n.className = 'glasstest'; n.id = id; n.style.cssText = 'position:fixed;left:0;right:0;z-index:1;display:block;' + css; m.append(n); };
      const st = document.createElement('style'); st.className = 'glasstest'; st.textContent = '#scroller, .pbar > :not(#pbarGlass), .toast { visibility: hidden !important; }'; document.head.append(st);
      add('top:0;bottom:0;background:#101018', 'glassBack'); add('top:-9px;height:2px;background:#fff', 'glassLine'); return [r.left + r.width * .45, r.top, r.bottom, devicePixelRatio]; })()`);
    const y0 = Math.round((top - 4) * dpr), n = Math.round((bot - top + 8) * dpr), k = Math.round(4 * dpr);
    const column = () => { const b = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 64e6, timeout: 60000 }), w = b.readUInt32LE(0), h = b.readUInt32LE(4), head = b.length - w * h * 4, at = Math.round(x * dpr); return Array.from({ length: n }, (_, i) => { const o = head + ((y0 + i) * w + at) * 4; return (b[o] + b[o + 1] + b[o + 2]) / 3; }); };
    const lines = d => { const out = []; for (let i = 1; i < n - 1; i++) { const near = d.slice(Math.max(0, i - k), i + k + 1); if (d[i] - near.reduce((a, v) => a + v, 0) / near.length >= 5 && d[i] >= d[i - 1] && d[i] > d[i + 1] && (!out.length || i - out.at(-1) > k)) out.push(i); } return out.map(i => +((y0 + i) / dpr - top).toFixed(1)); };
    // 느린 가상 기기는 몇 초 전 화면을 보여 주기도 함 → 막대 바로 위에 둔 줄이 보였다가 사라진 것을 보고 나서 바탕을 찍음
    const put = async y => { await c.p.ev(`document.getElementById('glassLine').style.top = '${y}px'`); await sleep(900); }, above = () => Math.max(...column().slice(0, k - 2));
    await put(top - 3); check('glass_shown', await until(() => above() > 180, 15000, 700)); await put(-9); await until(() => above() < 60, 15000, 700);
    const base = column(), h = bot - top, got = [];             // 막대의 위 끝에서 잰 자리 (px): 가장자리 · 가운데 · 반대쪽 가장자리
    for (const d of [4, 8, 13, h * .42, h * .5, h * .58, h - 15, h - 10, h - 6]) { await put(top + d); got.push([+d.toFixed(1), lines(column().map((v, i) => v - base[i]))]); }
    result.info.glass = got; console.log('  ', JSON.stringify(got)); const one = got.filter(g => g[1].length).map(g => g[1][0]);
    check('glass_seen_once', got.every(g => g[1].length <= 1), got); check('glass_never_flipped', one.length >= 4 && one.every((v, i) => !i || v >= one[i - 1]), got);
    check('glass_flows_under', got.filter(g => g[0] < 9 || g[0] > h - 11).every(g => g[1].length === 1 && Math.abs(g[1][0] - g[0] - 1) <= 9), got);
    await c.p.ev("document.querySelectorAll('.glasstest').forEach(n => n.remove()); [__ullim.S.glass, __ullim.S.theme] = window.__was; __ullim.setGlassMode(); __ullim.applyTheme(); __ullim.go('home')"); await sleep(600); key('play');
  },
  /** 아이콘이 많은 목록이 제대로 그려지는지: '어려운 선'이 한 화면에 여섯이면 웹뷰 124 부터 그 화면을 MSAA 로 그리고, 가상 기기(15 ~ 17)는 그때 조각들을 겹쳐 그림 (1.5.1 의 설정 목록).
      아이콘을 뺀 화면(= 어려운 선이 없음)과 글자 자리가 같아야 함 */
  async drawn(c) {
    await launch(); key('pause'); await c.p.ev("__ullim.closePlayer(); (() => { const n = document.createElement('style'); n.id = 'drawntest'; n.textContent = '.noicons #scroller svg { visibility: hidden !important; }'; document.head.append(n); })()");
    const icons = on => c.p.ev(`document.documentElement.classList.toggle('noicons', ${!on})`);
    const box = q => c.p.ev(`(() => { const top = document.getElementById('topbar').getBoundingClientRect().bottom + 4, bot = document.getElementById('bnav').getBoundingClientRect().top - 110, r = [...document.querySelectorAll('${q}')].map(n => n.getBoundingClientRect()).filter(r => r.width && r.bottom > top && r.top < bot);
      return [Math.min(...r.map(x => x.left)), top, Math.max(...r.map(x => x.right)), bot].map(v => Math.round(v * devicePixelRatio)); })()`);
    const grab = (...boxes) => { const b = execFileSync('adb', ['exec-out', 'screencap'], { maxBuffer: 64e6, timeout: 60000 }), w = b.readUInt32LE(0), h = b.readUInt32LE(4), head = b.length - w * h * 4;
      return boxes.map(([x0, y0, x1, y1]) => { const out = []; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = head + (y * w + x) * 4; out.push((b[i] + 2 * b[i + 1] + b[i + 2]) / 4); } return out; }); };
    const off = (a, b) => +(a.filter((v, i) => Math.abs(v - b[i]) > 14).length / a.length * 100).toFixed(2);      // 달라진 자리 (%)
    const look = async (name, ok) => {
      const text = await box(name === 'set' ? '#paneSet .tt' : '#viewList .row .tx'), pics = await box(name === 'set' ? '#paneSet .setic svg' : '#viewList .row .grip svg');
      await icons(false); await sleep(5000); const [t0, p0] = grab(text, pics); await icons(true); let d = [];
      const good = await until(() => { const [t, p] = grab(text, pics); d = [off(t, t0), off(p, p0)]; return d[1] > 1 && d[0] < .5; }, 15000, 1500);
      shot('72-' + name + (ok ? '' : '-hard')); console.log('  ', name, ok ? '' : '(어려운 선을 일부러 넣음)', '글자 자리 · 아이콘 자리가 달라진 정도 %', d); if (ok) check('drawn_' + name, good, d);
    };
    await c.p.ev("__ullim.go('set')"); await look('set', true);
    await c.p.ev('__ullim.showPlaylist(__ullim.pls[0]); __ullim.enterEdit()'); await sleep(1500); await look('pick', true); await c.p.ev('__ullim.exitEdit()');
    // (임시) 시험이 정말 잡아내는지: 어려운 선 여섯을 넣어 봄
    await c.p.ev(`__ullim.go('set'); (() => { const n = document.createElement('div'); n.id = 'hardlines'; n.innerHTML = '<svg viewBox="0 0 24 24" style="width:20px;height:20px;opacity:.99">' + '<path fill="none" stroke="#888" stroke-width="1.8" d="M5 9h14M5 15h14"/>'.repeat(6) + '</svg>'; document.getElementById('paneSet').after(n); })()`); await sleep(1500); await look('set', false);
    await c.p.ev("document.getElementById('hardlines').remove(); document.getElementById('drawntest').remove(); __ullim.go('home')"); key('play');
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
      await p.ev('__ullim.openPlayer()'); await sleep(1500); const sf = []; for (let k = 1; k <= 9; k++) { sf.push(await songFlow(p, k % 4)); await sleep(900); }      // 곡마다 그림을 새로 줄여야 함 (최근 세 곡만 갖고 있음)
      r.songFlow = mid(sf); console.log('  ', name, 'song', JSON.stringify({ ...r.songFlow, all: sf, at: songFlow.raw.splice(0) })); await p.ev('__ullim.closePlayer()'); await sleep(700);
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
  const no = anrs();
  if (no) {
    shot('anr-' + k); console.log(no.replace(/^/gm, '   | '));
    if (!/HardwareRenderer\.n(SyncAndDrawFrame|SetStopped|Pause)/.test(no)) check(k + '_no_anr', false); else console.log('   (그리기를 기다리다 늦음 — 가상 기기 탓)');
    for (let i = 0, hit = false; i < 5; i++) {        // [대기]를 눌러 창을 치움. 남아 있으면 다음 부분의 누르기가 [앱 닫기]에 맞아 앱이 꺼짐 → 정말 사라졌는지까지
      const go = ui().find(n => /^(대기|Wait)$/.test(n.text));
      if (go) { tap(go); hit = true; } else if (hit || i) break;
      await sleep(1500);
    }
  }
  if (ctx.p && ctx.p.errs.length) { check(k + '_no_js_errors', false, ctx.p.errs.slice(0, 3)); ctx.p.errs = []; }
  console.log(`   ${((Date.now() - t) / 1000).toFixed(0)}s`);
}
writeFileSync(`${OUT}/result.json`, JSON.stringify(result, null, 1));
try { writeFileSync(`${OUT}/logcat.txt`, adb('logcat', '-d', '-t', '6000')); } catch (e) { /* 기기가 꺼짐 */ }
console.log(JSON.stringify(result.info, null, 1));
console.log(result.bad.length ? `FAIL ${result.bad.join(', ')}` : `android device ok (${result.ok.length})`);
process.exit(result.bad.length ? 1 : 0);

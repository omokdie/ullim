/* 울림 — 화면과 재생 로직 */
import { Engine } from './engine.js';
import { FX, FX_BY_ID, CATEGORIES, EQ_FREQS, MACROS, defaultParams } from './effects.js';
import { knob } from './knob.js';
import { EQ_PRESETS, SOUND_PRESETS } from './presets.js';
import { readTags, setTagFallback } from './tags.js';
import { needsCodec, CodecSource, supported as codecSupported, probe as codecProbe } from './codec.js';
import { platform } from './platform.js';
import { ICONS, icon, solidIcon } from './icons.js';
import { fetchLatest, isNewer } from './update.js';
import { lens, setGlass, glassWhy, watchPower, isSaving, onSaving } from './glass.js';
import { EASE, animate, drip, moving, onPace, reduced, springRun } from './motion.js';
import { parse, vivid, paletteFor, tone, mixHue, inkOn, inkFor, ramp, chroma } from './color.js';
import { waveBar } from './wave.js';
import { flow, songClock } from './flow.js';
import { thumb, peek, setSource as setThumbSource, setTagSink, forgetPending, fallbackStyle, bigArt, peekBig, setIdleHook } from './thumbs.js';
import { autoSync, saveAnchors, applyAnchors } from './autosync.js';
import { guessQuery, findOnline, searchList, fromRecord, cacheGet, cachePut, cacheDrop, toLyrics, decodeText, loadOverrides, communityFor, getById, sendFeedback, flushFeedback, REPO, LookupError, cacheShrink } from './lyrics.js';

const VERSION = '1.5.2';
const $ = id => document.getElementById(id);
const app = $('app');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const stripExt = n => (n || '').replace(/\.[^.\\/]+$/, '');
const fmtTime = s => {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
function el(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
document.querySelectorAll('[data-icon]').forEach(n => { n.innerHTML = ICONS[n.dataset.icon] || ''; });
const setIcon = (btn, name) => btn.replaceChildren(icon(name));
const PHONE_MQ = matchMedia('(max-width: 899px), (max-height: 480px)');      // css/app.css 의 휴대폰 배치와 같은 조건
const narrow = () => PHONE_MQ.matches;          // 휴대폰 배치 (아래 메뉴 · 미니 플레이어)

/* ---------- 화면이 보이는지 ----------
   PC 앱은 창을 내려도 페이지가 '보임' 그대로다(뒤에서 다음 곡으로 넘어가는 일이 늦지 않게 그렇게 열었음) → 1.3.2 까지는 최소화해 두어도
   스펙트럼을 계속 그려 전기를 썼다. 이제 메인 프로세스가 창 상태(내림 · 숨김 · 화면 잠금 · 뒤에 있음)를 알려 주면 화면 일만 쉰다 */
const SCR = { off: false, front: true };
const uiOn = () => !document.hidden && !SCR.off;
const uiFns = [];
const onUi = f => uiFns.push(f);
let uiWas = uiOn();
function uiChanged() {
  const v = uiOn();
  document.documentElement.classList.toggle('asleep', !v);      // 안 보이면 물결 표시 같은 CSS 움직임도 멈춤
  if (v === uiWas) return;
  uiWas = v;
  for (const f of uiFns) { try { f(v); } catch (e) { console.warn(e); } }
}
document.addEventListener('visibilitychange', uiChanged);
if (platform.onWindow) platform.onWindow(s => { SCR.off = !!s.off; SCR.front = s.front !== false; uiChanged(); });
onPace(p => { if (platform.pace) platform.pace(p); });

/* ======================= 저장 ======================= */
const LS = { set: 'ullim.settings.v1', list: 'ullim.playlist.v1', pls: 'ullim.playlists.v2', pre: 'ullim.userpresets.v1' };
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { console.warn(e); return false; } };
const DEF_EQ = () => ({ on: false, preset: 'flat', p: Object.fromEntries([['preamp', 0], ...EQ_FREQS.map((_, i) => ['b' + i, 0])]) });
const S = Object.assign({
  volume: 0.8, muted: false, repeat: 'all', shuffle: false, crossfade: 0, theme: 'system', accent: 'blue',
  fxOn: true, fx: { limiter: { on: true, p: defaultParams(FX_BY_ID.limiter) } }, eq: DEF_EQ(), preset: null,
  resume: true, lastKey: null, lastPos: 0, lyrAuto: true, lyrShare: true, lyrSync: true, lyrOnData: false, lyrSize: 22, autoUpdate: true, lastVersion: null, updHidden: null, glass: 'auto',
  steady: true,   // 휴대폰: 다른 앱을 쓸 때 끊김 방지 (출력 버퍼 0.15초 — 엔진 아래 LATENCY)
}, load(LS.set, {}));
if (!S.eq || !S.eq.p) S.eq = DEF_EQ();
S.accent = { mint: 'green', coral: 'sunset', amber: 'sunset' }[S.accent] || S.accent;      // 1.4.0 까지의 단색 이름 → 가장 가까운 그라데이션
if (!S.fx) S.fx = {};
const saveSettings = debounce(() => { store(LS.set, S); pushWidgets(); }, 400);
let userPresets = load(LS.pre, []);

function fxState(id) {
  const def = FX_BY_ID[id];
  if (!S.fx[id]) S.fx[id] = { on: false, p: {} };
  S.fx[id].p = { ...defaultParams(def), ...S.fx[id].p };
  return S.fx[id];
}
FX.forEach(d => fxState(d.id));

/* ======================= 플레이리스트 (여러 개) =======================
   shown  = 왼쪽 목록에 보이는 플레이리스트, playPl = 지금 재생하는 플레이리스트 (둘은 다를 수 있다)
   list   = playPl.tracks — 재생 · 다음 곡 · 가사 등 재생 쪽 코드는 모두 list 를 쓴다
   같은 음악 파일이 여러 플레이리스트에 들어갈 수 있고, 곡 객체는 플레이리스트마다 따로 둔다 */
let uid = 0;
// genre: 읽은 장르 ('' = 장르 없음), undefined = 아직 안 읽음 (1.1.x 에서 옮겨 온 곡 → 조금씩 다시 읽음)
const mkTrack = o => ({ id: ++uid, key: o.key, name: o.name || o.key, title: o.title || '', artist: o.artist || '', album: o.album || '', duration: o.duration || 0, tagged: !!o.tagged, genre: o.genre, bad: false });
// 저장: 곡 정보는 한 번만(tracks), 플레이리스트에는 그 번호만 → 같은 곡이 여러 목록에 있어도 저장 공간을 거의 안 씀
const packRow = t => [t.key, t.name, t.title, t.artist, t.album, Math.round(t.duration * 10) / 10, t.tagged ? 1 : 0, t.genre == null ? null : t.genre];
const str = v => v == null ? '' : String(v);
const unpackRow = r => mkTrack({ key: String(r[0]), name: str(r[1]), title: str(r[2]), artist: str(r[3]), album: str(r[4]), duration: Number(r[5]) || 0, tagged: !!r[6], genre: r[7] == null ? undefined : str(r[7]) });
const unpackTrack = o => mkTrack({ key: String(o.k), name: str(o.n), title: str(o.t), artist: str(o.a), album: str(o.al), duration: Number(o.d) || 0, tagged: !!o.g });   // 1.0.x 형식
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const mkPl = (name, tracks = [], id = newId()) => ({ id, name, tracks });
function loadPlaylists() {
  if (!platform.persistent) return { pls: [mkPl('재생목록', [], 'main')] };
  try {
    const v2 = load(LS.pls, null);
    if (v2 && Array.isArray(v2.lists) && Array.isArray(v2.tracks)) {
      const rows = v2.tracks, ids = new Set();
      const pls = v2.lists.filter(p => p && typeof p === 'object').map(p => {
        let id = str(p.id) || newId();
        if (ids.has(id)) id = newId();    // 망가진 저장 내용: 같은 번호가 둘이면 새 번호
        ids.add(id);
        const items = (Array.isArray(p.items) ? p.items : []).map(i => rows[i]).filter(r => Array.isArray(r) && r[0] != null && r[0] !== '');
        return mkPl(str(p.name).trim().slice(0, 60) || '재생목록', items.map(unpackRow), id);
      });
      if (pls.length) return { pls, play: str(v2.play), shown: str(v2.shown) };
    }
  } catch (e) { console.warn('플레이리스트 불러오기 실패', e); }
  try {
    const old = load(LS.list, []);   // 1.0.x: 재생목록 하나 → '재생목록' 플레이리스트로 옮김
    return { pls: [mkPl('재생목록', (Array.isArray(old) ? old : []).filter(o => o && o.k != null && o.k !== '').map(unpackTrack), 'main')] };
  } catch (e) { return { pls: [mkPl('재생목록', [], 'main')] }; }
}
const loaded = loadPlaylists();
let pls = loaded.pls;
let playPl = pls.find(p => p.id === loaded.play) || pls[0];
let shown = pls.find(p => p.id === loaded.shown) || playPl;
let list = playPl.tracks;
function savePlaylists() {
  if (!platform.persistent) return;
  const at = new Map(), rows = [];
  const ref = t => {
    let i = at.get(t.key);
    if (i == null) { i = rows.length; at.set(t.key, i); rows.push(packRow(t)); }
    else if ((t.tagged && !rows[i][6]) || (t.genre != null && rows[i][7] == null)) rows[i] = packRow(t);      // 태그 · 장르를 읽은 쪽 정보로
    return i;
  };
  const lists = pls.map(p => ({ id: p.id, name: p.name, items: p.tracks.map(ref) }));
  const real = p => (p && !p.virtual ? p : P.lastReal && pls.includes(P.lastReal) ? P.lastReal : pls[0]);
  const data = { v: 2, play: real(playPl).id, shown: real(shown).id, tracks: rows, lists };
  let ok = store(LS.pls, data);
  if (!ok) {
    // 저장 공간 부족: 가사 임시 저장을 줄이고, 옛(1.0.x) 형식 목록을 비운 뒤 한 번 더 (그래도 안 되면 옛 목록은 되돌림)
    cacheShrink();
    let old = null;
    try { old = localStorage.getItem(LS.list); localStorage.removeItem(LS.list); } catch (e) { /* noop */ }
    ok = store(LS.pls, data);
    if (!ok && old != null) { try { localStorage.setItem(LS.list, old); } catch (e) { /* noop */ } }
  }
  if (ok && !v1Cleared) { v1Cleared = true; try { localStorage.removeItem(LS.list); } catch (e) { /* noop */ } }   // 옮겨 왔으니 두 번 저장하지 않음
  if (!ok && !saveWarned) { saveWarned = true; toast('저장 공간이 모자라 플레이리스트를 저장하지 못했어요. 쓰지 않는 플레이리스트나 곡을 지워 주세요'); }
  if (ok) saveWarned = false;
}
let v1Cleared = false, saveWarned = false;
const saveListSoon = debounce(savePlaylists, 600);
const saveList = () => { saveListSoon(); homeDirty(); };   // 저장하면서 홈 · 왼쪽 목록도 (잠시 뒤 한 번) 새로
const saveWhere = () => { saveListSoon(); homeSoon(); };   // 곡은 그대로고 '어느 목록을 보는지 · 듣는지' 만 바뀜 → 장르를 다시 나누지 않음
/** 안드로이드: 어느 플레이리스트에도 남지 않은 파일만 읽기 권한을 돌려준다 */
function releaseUnused(keys) {
  if (!platform.release || !keys.length) return;
  const used = new Set();
  for (const p of pls) for (const t of p.tracks) used.add(t.key);
  for (const p of [playPl, shown]) if (p && p.virtual) for (const t of p.tracks) used.add(t.key);
  const gone = [...new Set(keys)].filter(k => !used.has(k));
  if (gone.length) platform.release(gone);
}
const displayTitle = t => (t && (t.title || stripExt(t.name.split(/[\\/]/).pop()))) || '';

/* ======================= 라이브러리 · 장르 · 최근에 들은 곡 =======================
   가상 목록(최근에 들은 곡 · 장르 · 모든 곡)은 저장하지 않는 읽기 전용 목록. 재생은 보통 플레이리스트처럼 된다 */
/* 곡이 수천 곡이면 장르 나누기 · 제목 정렬이 수십 ms 라 홈으로 갈 때마다 버벅였다 → 곡이 바뀌었을 때(homeDirty)만 다시 계산 */
let libVer = 0;
const MEMO = { ver: -1, n: -1, lib: null, groups: null };
function library() {           // 모든 플레이리스트의 곡, 같은 파일은 한 번 (태그를 읽은 쪽 우선)
  let n = pls.length;
  for (const p of pls) n += p.tracks.length;
  if (MEMO.ver === libVer && MEMO.n === n && MEMO.lib) return MEMO.lib;
  const m = new Map();
  for (const p of pls) for (const t of p.tracks) { const o = m.get(t.key); if (!o || (!o.tagged && t.tagged) || (o.genre == null && t.genre != null)) m.set(t.key, t); }
  MEMO.ver = libVer; MEMO.n = n; MEMO.lib = m; MEMO.groups = null;
  return m;
}
const GENRE_MAP = [
  [/^(ballad|power ballad|발라드)$/, '발라드'], [/^(dance|eurodance|disco|댄스)$/, '댄스'],
  [/^(k-?pop|kpop|korean pop|가요|케이팝|아이돌|국내\s*가요)$/, 'K-POP'], [/^(hip-?hop|rap|gangsta|랩|힙합|랩\/힙합|국내\s*랩\/힙합)$/, '랩/힙합'],
  [/^(r&b|rnb|r&b\/soul|soul|알앤비|알앤비\/소울|r&b\/소울)$/, 'R&B/소울'], [/^(rock|록|락|록\/메탈|rock\/metal|metal|heavy metal|hard rock|alternative|alternative rock|punk|punk rock)$/, '록/메탈'],
  [/^(pop|팝|j-?pop|synthpop)$/, '팝'], [/^(indie|인디|인디음악|국내\s*인디)$/, '인디'], [/^(trot|트로트|성인가요|성인가요\/트로트)$/, '트로트'],
  [/^(electronic|electronica|edm|house|techno|trance|일렉트로니카)$/, '일렉트로니카'], [/^(folk|blues|포크|블루스|포크\/블루스)$/, '포크/블루스'],
  [/^(jazz|acid jazz|재즈)$/, '재즈'], [/^(classical|classic|클래식)$/, '클래식'], [/^(soundtrack|ost|국내드라마|드라마|영화|애니메이션|게임)$/, 'OST'],
  [/^(lo-?fi|lofi|로파이)$/, '로파이'], [/^(ccm|gospel|christian|contemporary christian)$/, 'CCM'], [/^(children|동요|키즈)$/, '동요'],
];
function genreLabel(g) {
  const s = String(g || '').trim();
  if (!s) return '';
  const k = s.toLowerCase().replace(/\s+/g, ' ');
  for (const [re, name] of GENRE_MAP) if (re.test(k)) return name;
  return s.length > 18 ? s.slice(0, 18) : s;
}
const RECENT_KEY = 'ullim.recent.v1';
let recent = (() => { const a = load(RECENT_KEY, []); return Array.isArray(a) ? a.filter(x => x && typeof x.k === 'string').slice(0, 150) : []; })();
const saveRecent = debounce(() => store(RECENT_KEY, recent), 1500);
function noteRecent(t) {
  if (!t) return;
  recent = [{ k: t.key, at: Date.now() }, ...recent.filter(r => r.k !== t.key)].slice(0, 150);
  saveRecent(); homeSoon();
}
function virtualPl(id, name, tracks, kind) { return { id, name, kind, virtual: true, tracks: tracks.slice() }; }   // 곡 객체는 진짜 목록과 함께 씀
const KO = new Intl.Collator('ko', { numeric: true, sensitivity: 'base' });      // localeCompare 에 옵션을 매번 주는 것보다 수십 배 빠름
const byTitle = (a, b) => KO.compare(displayTitle(a), displayTitle(b));
function recentPl() { const lib = library(); return virtualPl('v:recent', '최근에 들은 곡', recent.map(r => lib.get(r.k)).filter(Boolean), 'recent'); }
function genreGroups(lib = library()) {
  if (lib === MEMO.lib && MEMO.groups) return MEMO.groups;
  const g = new Map(), names = new Map();
  for (const t of lib.values()) {
    if (t.genre == null) continue;
    let k = names.get(t.genre);
    if (k == null) names.set(t.genre, k = genreLabel(t.genre) || '장르 없음');
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(t);
  }
  const out = [...g.entries()].sort((a, b) => (a[0] === '장르 없음') - (b[0] === '장르 없음') || b[1].length - a[1].length || KO.compare(a[0], b[0]))
    .map(([name, tracks]) => ({ name, tracks: tracks.sort(byTitle) }));
  if (lib === MEMO.lib) MEMO.groups = out;
  return out;
}
function genrePl(name) { const grp = genreGroups().find(x => x.name === name); return virtualPl('v:genre:' + name, name, grp ? grp.tracks : [], 'genre'); }
function allSongsPl() { return virtualPl('v:all', '모든 곡', [...library().values()].sort(byTitle), 'all'); }
const KIND_LABEL = { recent: '최근에 들은 곡', genre: '장르', all: '모든 곡' };
const subLine = t => [t.artist, t.album].filter(Boolean).join(' · ') || '알 수 없는 아티스트';

/* ======================= 엔진 ======================= */
/* 출력 버퍼: 안드로이드 WebView 의 'playback' 은 약 21ms(1024 샘플)뿐이라, 백그라운드에서 다른 앱이 화면을 바꾸며 CPU 를 잠깐 다 쓰면
   소리를 제때 채우지 못해 뚝뚝 끊긴다(언더런). 휴대폰은 0.15초로 — 음악 앱에는 0.15초 늦게 나오는 것이 문제 되지 않는다(보통 0.1~0.5초).
   맞바꾸는 것: 크롬은 숫자로 준 버퍼를 '저지연' 출력 경로(AAudio LOW_LATENCY)로 열어서 'playback'(절전 경로)보다 배터리를 조금 더 쓴다
   → 설정 › 소리 출력 › '다른 앱을 쓸 때 끊김 방지'(S.steady)로 끌 수 있게. (시험: 주소에 ?latency=0.05 처럼 바꿔 볼 수 있음) */
const LATENCY = (() => {
  const q = new URLSearchParams(location.search).get('latency');
  if (q) return isFinite(+q) && +q > 0 ? +q : q;
  return platform.name === 'android' && S.steady !== false ? 0.15 : 'playback';
})();
const engine = new Engine({ light: platform.name === 'android',   // 휴대폰: 잔향 길이 · 키 조절 계산량을 줄임
  sinkId: platform.audioOut && platform.audioOut.pickSink && S.sink && S.sink.id || '',   // PC: 고른 출력 장치(USB DAC)의 샘플레이트로 열기
  latency: LATENCY });
engine.setVolume(S.volume, S.muted);
engine.addEventListener('fxerror', e => toast(`'${(FX_BY_ID[e.detail] || {}).name || e.detail}' 효과를 이 기기에서 쓸 수 없어요`));
/* 메모리: 큰 일(곡 추가 · 그림 · 자동 맞춤 · 효과 바꿈 · 곡 바뀜)을 마치고 한가할 때 정리.
   PC(Electron): 쓰레기를 바로 치우고(gc) 메인 프로세스에 캐시 비우기를 부탁 — 안 그러면 풀어 둔 그림 · 지난 곡 데이터 ·
   GC 를 기다리는 큰 배열이 수십~수백 MB 씩 남는다. 15초에 한 번까지, 쉬는 시간에만. (안드로이드는 시스템이 알아서) */
let gcT = 0, gcLast = 0;
function memHint() {
  if ((typeof globalThis.gc !== 'function' && !platform.trimMemory) || gcT) return;
  const wait = Math.max(2500, 15000 - (Date.now() - gcLast));
  gcT = setTimeout(() => {
    const run = () => {
      gcT = 0; gcLast = Date.now();
      try { if (typeof globalThis.gc === 'function') globalThis.gc(); } catch (e) { /* noop */ }
      if (platform.trimMemory) platform.trimMemory();
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 4000 }); else run();
  }, wait);
}
engine.addEventListener('chain', () => { memHint(); renderOutput(); });
const P = { index: -1, xf: null, errors: 0, sleepAt: 0, sleepTimer: 0, sleepFading: false, artUrl: null, artBlob: null, dragging: false, pDragging: false, lastSave: 0, lastReal: null, noted: null, ready: 0, seekAt: 0, selfPause: -1e9, hold: false };
const isPlaying = () => P.index >= 0 && !engine.deck.a.paused;
/** 앱이 스스로 멈추거나 곡을 바꾼다는 표시 — 그 밖의 'pause' 는 바깥(다른 앱 · 시스템)이 멈춘 것으로 센다 */
const selfPause = () => { P.selfPause = performance.now(); };

/* ---------- 재생 안정성: 끊김 진단 · 오디오 엔진 감시 ----------
   · 출력 끊김: AudioContext.playbackStats(크롬 · 웹뷰 146+)가 센 '출력을 제때 못 채워 비었던' 횟수 · 시간.
     화면에 보일 때와 다른 앱을 쓰는 동안(화면이 가려짐)을 나눠 센다.
   · 바깥 멈춤: 앱이 멈추지 않았는데 재생이 멈춘 횟수 (다른 앱이 소리를 내며 오디오 포커스를 가져감 등)
   · 엔진 멈춤: 재생 중인데 오디오 엔진(AudioContext)이 멈춘 횟수 → 곧바로 다시 깨운다
   설정 › 소리 출력에 보인다 — 끊긴다는 문의가 오면 이 숫자로 원인을 가를 수 있다 (앱을 연 뒤부터 셈) */
const STAB = { fg: 0, bg: 0, ms: 0, ext: 0, extBg: 0, wait: 0, ctx: 0, intr: 0, last: null, hidden: document.hidden, at: 0 };
function sampleStab() {
  const s = engine.ctx.playbackStats;
  if (!s) return;
  const u = +s.underrunEvents || 0, d = +s.underrunDuration || 0;
  if (STAB.last && u > STAB.last.u) {
    if (STAB.hidden) STAB.bg += u - STAB.last.u; else STAB.fg += u - STAB.last.u;
    STAB.ms += Math.max(0, d - STAB.last.d) * 1000;
  }
  STAB.last = { u, d };
}
onUi(v => {
  sampleStab(); STAB.hidden = !v;
  if (!v) return;
  if (isPlaying() && engine.ctx.state === 'suspended') engine.resume();
  renderOutput();                                              // 설정 화면이면 다른 앱을 쓰는 동안의 끊김 수를 바로
});
engine.ctx.addEventListener('statechange', () => {
  const st = engine.ctx.state;
  if (st === 'interrupted') { STAB.intr++; return; }          // 전화 등으로 시스템이 잠깐 가져감 — 끝나면 시스템이 다시 풀어 준다
  if (st === 'suspended' && isPlaying()) {                     // 재생 중인데 엔진이 멈춤 (앱은 엔진을 멈추지 않는다) → 다시 깨움
    STAB.ctx++;
    setTimeout(() => { if (engine.ctx.state === 'suspended' && isPlaying()) engine.resume(); }, 250);
  }
});

engine.decks.forEach(deck => {
  const a = deck.a;
  a.addEventListener('timeupdate', () => { if (deck === engine.deck) onTime(); });
  a.addEventListener('ended', () => {
    if (deck !== engine.deck) return;
    if (P.xf && P.xf.started) return;
    if (P.xf) endCrossfade();
    onEnded();
  });
  a.addEventListener('play', () => { if (deck === engine.deck) onPlayState(); });
  a.addEventListener('playing', () => { if (deck === engine.deck) { P.errors = 0; P.dir = 1; } });
  a.addEventListener('pause', () => {
    if (deck !== engine.deck) return;
    const self = performance.now() - P.selfPause < 1000;      // 앱이 방금 멈춘 것 (표시는 한 번 쓰면 지움)
    P.selfPause = -1e9;
    if (a.ended) return;                                       // 곡이 끝까지 감: 곧이어 오는 'ended' 가 다음 곡으로 — 그 사이 단추 · 알림 · 위젯이 '멈춤'으로 깜빡이지 않게
    if (!self && !a.error && a.getAttribute('src')) { STAB.ext++; if (document.hidden) STAB.extBg++; }
    onPlayState();
  });
  a.addEventListener('waiting', () => { if (deck === engine.deck && !a.paused && !a.seeking && a.currentTime > 1) STAB.wait++; });   // 곡 데이터가 제때 안 와서 멈칫
  a.addEventListener('loadedmetadata', () => {
    if (deck.pendingSeek > 0) { try { a.currentTime = deck.pendingSeek; } catch (e) { /* noop */ } }
    deck.pendingSeek = 0;
  });
  a.addEventListener('seeking', () => { if (deck === engine.deck) CLOCK.jump(); });
  a.addEventListener('seeked', () => { if (deck === engine.deck) seekShown(); });        // '이전 곡'으로 처음부터 · 이어 듣기로 중간부터도
  a.addEventListener('durationchange', () => {
    if (deck !== engine.deck || !deck.track || !isFinite(a.duration)) return;
    if (Math.abs((deck.track.duration || 0) - a.duration) > 1) { deck.track.duration = a.duration; scheduleRows(); saveList(); }
    updateTimeUI();
  });
  a.addEventListener('error', () => onMediaError(deck));
});

/* ======================= 재생 ======================= */
function revokeBlob(deck) { if (deck.blob) { URL.revokeObjectURL(deck.blob); deck.blob = null; } }
/** 덱에 곡 넣기: 브라우저 엔진이 못 푸는 형식(DSD · APE · WavPack · AIFF · WMA …)은 코덱 엔진(FFmpeg)으로 */
function loadDeck(deck, t) {
  deck.fmt = null; deck.codecTried = false;
  const url = platform.mediaUrl(t.key);
  if (needsCodec(t.name || t.key) && codecSupported()) startCodec(deck, t, url);
  else engine.load(deck, url);
}
function startCodec(deck, t, url) {
  deck.codecTried = true;
  const cs = new CodecSource(url, {
    maxRate: platform.name === 'android' ? 96000 : 0,        // 휴대폰: DSD128↑ 도 88.2kHz 로 (출력이 48kHz 라 더 높여도 똑같고 계산만 늘어남)
    onerror: () => { if (deck.codec === cs) { deck.codecFailed = true; onMediaError(deck, true); } },
    oninfo: info => {
      deck.fmt = codecFmt(info);
      if (!t.tagged || !t.title) applyTagsAll(t.key, { title: info.title || '', artist: info.artist || '', album: info.album || '', genre: info.genre || '', duration: info.dur || 0 });
      if (deck === engine.deck) renderOutput();
    },
  });
  engine.load(deck, cs.attach(deck.a));
  deck.codec = cs;
}

async function playIndex(i, { autoplay = true, startAt = 0 } = {}) {
  if (i < 0 || i >= list.length) return;
  endCrossfade(); P.hold = false;
  const deck = engine.deck, t = list[i];
  engine.resetGain(deck, 1);
  revokeBlob(deck);
  deck.track = t; deck.blobTried = false; deck.codecFailed = false; deck.pendingSeek = startAt;
  selfPause(); loadDeck(deck, t);
  P.index = i;
  S.lastKey = t.key; S.lastPos = startAt; saveSettings();
  onTrackChange();
  if (autoplay) await doPlay(deck);
  else onPlayState();
}

/* 멈춘 채 두면 오디오 엔진(AudioContext)도 재움: 안 그러면 아무 소리가 없어도 1초에 수백 번 빈 소리를 계산해 내보내고,
   소리 장치가 켜진 채라 휴대폰은 배터리를, PC 는 자동 절전까지 막는다. 잔향이 다 사라진 뒤(8초) */
let restT = 0;
function restSoon() {
  clearTimeout(restT);
  restT = setTimeout(() => { restT = 0; if (!isPlaying() && !P.xf && engine.ctx.state === 'running') engine.rest(); }, 8000);
}
async function doPlay(deck = engine.deck) {
  clearTimeout(restT); restT = 0;
  await engine.resume();
  try { await deck.a.play(); }
  catch (e) {
    if (e && e.name === 'NotAllowedError') toast('재생 버튼을 한 번 눌러 주세요');
  }
}

async function onMediaError(deck, fromCodec = false) {
  const t = deck.track;
  if (!t || (!fromCodec && !deck.a.getAttribute('src'))) return;
  const code = deck.a.error ? deck.a.error.code : 0;
  // 브라우저 엔진이 못 푸는 형식(ALAC 가 든 m4a · ADPCM WAV · AC3 가 든 mka …) → 코덱 엔진으로 한 번 더
  if (!fromCodec && !deck.codec && !deck.codecTried && codecSupported() && (code === 3 || code === 4)) {
    if (deck === engine.deck) selfPause();
    startCodec(deck, t, platform.mediaUrl(t.key));
    if (deck === engine.deck) await doPlay(deck);
    return;
  }
  // 안드로이드: 스트리밍이 막히면 파일을 통째로 읽어 다시 시도
  if (platform.name === 'android' && !deck.blobTried && !deck.codec && !fromCodec) {
    deck.blobTried = true;
    try {
      const r = await fetch(platform.mediaUrl(t.key));
      if (!r.ok) throw new Error(r.status);
      const u = URL.createObjectURL(await r.blob());
      revokeBlob(deck); deck.blob = u;
      if (deck === engine.deck) selfPause();
      engine.load(deck, u);
      if (deck === engine.deck) await doPlay(deck);
      return;
    } catch (e) { /* fall through */ }
  }
  t.bad = true; scheduleRows();
  if (deck !== engine.deck) { endCrossfade(); return; }
  toast(`재생할 수 없는 파일이에요: ${displayTitle(t)}`);
  P.errors++;
  const n = P.dir < 0 ? prevIndex() : nextIndex(true);
  if (n != null && P.errors < Math.min(list.length, 25)) setTimeout(() => playIndex(n), 500);
  else { P.errors = 0; onPlayState(); }
}

let order = [];
function rebuildOrder() {
  order = list.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  if (P.index >= 0) { const k = order.indexOf(P.index); if (k > 0) { order.splice(k, 1); order.unshift(P.index); } }
}
function nextIndex(auto) {
  const first = nextIndexRaw(auto);
  if (first == null || !list[first].bad) return first;
  const save = P.index; let i = first, guard = list.length;
  while (i != null && list[i].bad && guard-- > 0) { P.index = i; i = nextIndexRaw(auto); }
  P.index = save;
  return i != null && !list[i].bad ? i : null;
}
function prevIndex() {
  const first = prevIndexRaw();
  if (first == null || !list[first].bad) return first;
  const save = P.index; let i = first, guard = list.length;
  while (i != null && list[i].bad && guard-- > 0) { P.index = i; i = prevIndexRaw(); }
  P.index = save;
  return i != null && !list[i].bad ? i : null;
}
function nextIndexRaw(auto) {
  const n = list.length;
  if (!n) return null;
  if (S.shuffle) {
    if (order.length !== n) rebuildOrder();
    const k = order.indexOf(P.index);
    if (k >= 0 && k + 1 < n) return order[k + 1];
    if (auto && S.repeat === 'off') return null;
    rebuildOrder();
    return n > 1 && order[0] === P.index ? order[1] : order[0];
  }
  if (P.index + 1 < n) return P.index + 1;
  return auto && S.repeat === 'off' ? null : 0;
}
function prevIndexRaw() {
  const n = list.length;
  if (!n) return null;
  if (S.shuffle) { if (order.length !== n) rebuildOrder(); const k = order.indexOf(P.index); return k > 0 ? order[k - 1] : order[n - 1]; }
  return P.index > 0 ? P.index - 1 : n - 1;
}

function onEnded() {
  if (P.sleepEnd) {                                // 수면 타이머 '이 곡까지': 다음 곡을 준비만 해 두고 멈춤
    setSleep(0); toast('곡이 끝나 재생을 멈췄어요');
    const n = nextIndex(true);
    if (n == null || S.repeat === 'one') onPlayState(); else playIndex(n, { autoplay: false });
    return;
  }
  const hold = P.hold; P.hold = false;
  if (S.repeat === 'one') { engine.deck.a.currentTime = 0; if (hold) onPlayState(); else doPlay(); return; }
  const n = nextIndex(true);
  if (n == null) { onPlayState(); return; }
  playIndex(n, { autoplay: !hold });
}
/** 곡은 다 끝났는데 'ended' 가 아직 오지 않은 짧은 사이. 단추 · 알림은 아직 '재생 중'이므로 여기서 누른 것은 '멈춤' → 다음 곡을 준비만 해 두고 멈춤 (P.hold) */
const ending = () => engine.deck.a.ended && document.body.classList.contains('playing');
function togglePlay() {
  if (P.index < 0) {
    adoptShown();                                 // 아직 아무 곡도 안 틀었으면 보고 있는 플레이리스트를 재생
    if (!list.length) { pickFiles(); return; }
    playIndex(S.shuffle ? (rebuildOrder(), order[0]) : 0); return;
  }
  const a = engine.deck.a;
  if (!a.getAttribute('src')) { playIndex(P.index); return; }
  if (ending()) { P.hold = !P.hold; return; }
  if (a.paused) doPlay(); else { endCrossfade(); selfPause(); a.pause(); }
}
function play() { if (ending()) P.hold = false; else if (P.index < 0 || engine.deck.a.paused) togglePlay(); }
function pause() { if (ending()) P.hold = true; else if (isPlaying()) { endCrossfade(); selfPause(); engine.deck.a.pause(); } }
function next() { if (P.index < 0) adoptShown(); P.dir = 1; const n = nextIndex(false); if (n != null) playIndex(n); }
function prev() {
  if (P.index < 0) adoptShown();   // 아직 아무 곡도 안 틀었으면 보고 있는 플레이리스트에서
  const a = engine.deck.a;
  if (P.index >= 0 && a.currentTime > 3) { endCrossfade(); a.currentTime = 0; seekShown(); return; }      // 멈춘 채 뒤에 있으면 'seeked' 가 다시 재생할 때에야 옴 → 바로 알림
  P.dir = -1; const n = prevIndex(); if (n != null) playIndex(n);
}
function stop() { endCrossfade(); selfPause(); const a = engine.deck.a; a.pause(); try { a.currentTime = 0; } catch (e) { /* noop */ } }
function seekTo(sec) {
  const a = engine.deck.a;
  if (P.index < 0 || !a.getAttribute('src')) return;
  endCrossfade();
  const d = isFinite(a.duration) ? a.duration : 0;
  try { a.currentTime = clamp(sec, 0, d ? d - 0.05 : sec); } catch (e) { /* noop */ }
  seekShown();
}
/** 곡 안에서 자리가 옮겨짐 → 화면 · 가사 · 알림 · 잠금 화면 · 위젯의 위치를 바로 (안 알리면 바깥의 막대는 30초 뒤에야 맞춰짐) */
function seekShown() { updateTimeUI(true); syncLyrics(); stopClock(); startClock(); pushNowPlaying(); }

/* ---------- 크로스페이드 ---------- */
function startCrossfade() {
  const n = nextIndex(true);
  if (n == null || n === P.index) return;
  const from = engine.deck, to = engine.other, t = list[n];
  const xf = P.xf = { from, to, started: false, timer: 0 };
  engine.resetGain(to, 0); revokeBlob(to);
  to.track = t; to.blobTried = true; to.codecFailed = false; to.pendingSeek = 0;
  loadDeck(to, t);
  to.a.play().then(() => {
    if (P.xf !== xf) { engine.unload(to); return; }
    const j = list.indexOf(t);   // 기다리는 사이 목록이 바뀌었을 수 있다 (정렬 · 옮기기 · 빼기) → 그 곡의 지금 자리
    if (j < 0) { P.xf = null; engine.unload(to); engine.resetGain(to, 1); return; }
    const remain = from.a.duration - from.a.currentTime;
    const dur = clamp(Math.min(S.crossfade, remain), 0.3, 12);
    engine.crossfade(from, to, dur);
    engine.swap(); P.index = j; xf.started = true;
    xf.timer = setTimeout(() => finishCrossfade(xf), dur * 1000 + 120);
    S.lastKey = t.key; saveSettings();
    onTrackChange(); onPlayState();
  }).catch(() => { if (P.xf === xf) { P.xf = null; engine.unload(to); engine.resetGain(to, 1); } });
}
function finishCrossfade(xf) {
  if (P.xf !== xf) return;
  P.xf = null;
  engine.unload(xf.from); engine.resetGain(xf.from, 1); engine.resetGain(xf.to, 1);
}
function endCrossfade() {
  const xf = P.xf;
  if (!xf) return;
  P.xf = null; clearTimeout(xf.timer);
  if (xf.started) { engine.unload(xf.from); engine.resetGain(xf.from, 1); engine.resetGain(xf.to, 1); }
  else { engine.unload(xf.to); engine.resetGain(xf.to, 1); }
}

function onTime() {
  const a = engine.deck.a;
  if (!TICK.t && uiOn()) startClock();                                    // 화면이 꺼져 있으면(백그라운드 재생) 화면 일은 하지 않음 — 다시 보일 때 한 번에
  if (!P.noted && a.currentTime > 5 && list[P.index]) { P.noted = true; noteRecent(list[P.index]); }
  const ready = a.duration - a.currentTime < 20 + (S.crossfade || 0) ? 2 : PL.open && uiOn() ? 1 : 0;      // 재생 화면이 열려 있으면 일찍부터 (언제든 옆으로 넘길 수 있으므로), 곡이 끝나 갈 때 한 번 더 (그새 차례가 바뀌었으면)
  if (P.ready < ready && a.currentTime > 5) { P.ready = ready; readyNext(); }
  if (S.crossfade > 0 && !P.xf && !a.paused && !P.sleepEnd && S.repeat !== 'one' && isFinite(a.duration) &&
      a.duration > S.crossfade * 2 + 3 && a.duration - a.currentTime <= S.crossfade + 0.3) startCrossfade();
  const now = Date.now();
  if (now - STAB.at > 2000) {                                             // 끊김 수 — 설정 화면이 열려 있으면 바뀔 때만 다시 그림
    STAB.at = now; sampleStab();
    const sig = [STAB.fg, STAB.bg, STAB.ext, STAB.wait, STAB.ctx, STAB.intr].join();
    if (sig !== STAB.sig) { STAB.sig = sig; if (setOpen('out') && uiOn()) renderOutput(); }
  }
  if (now - P.lastSave > 15000) { P.lastSave = now; S.lastPos = a.currentTime; saveSettings(); }
  // 알림 · 잠금 화면의 위치는 시스템이 재생 속도로 알아서 흘려보냄 → 재생 · 멈춤 · 이동 · 곡 바뀜 때만 알리고, 어긋남 보정은 가끔만
  if (now - (P.lastPush || 0) > 30000) { P.lastPush = now; pushNowPlaying(); }
}
onUi(v => { if (!v) stopClock(); else if (P.index >= 0) { updateTimeUI(true); syncLyrics(); startClock(); } });
/* 시간 글자 · 가사 줄: 화면 갱신마다 보지 않고 '다음에 바뀔 때'(초 · 다음 가사 줄)에 맞춰 깨어남 → 1초에 1~3번. 재생 막대는 js/flow.js */
const TICK = { t: 0 };
/** PC 의 시간 글자는 유리 막대 위라, 재생 막대의 걸음과 같은 장에서 바꿈 (FLOW 의 step — 늦어도 0.2초 안) */
const timeInBar = () => !narrow() && BEAT.at > 0;
function startClock() { if (!TICK.t && uiOn() && isPlaying()) TICK.t = setTimeout(clockTick, 16); }
function stopClock() { clearTimeout(TICK.t); TICK.t = 0; FLOW.sync(); }
function clockTick() {
  TICK.t = 0;
  if (!uiOn() || !isPlaying()) return;
  const own = timeInBar();
  if (!own) updateTimeUI();
  syncLyrics();
  const a = engine.deck.a, now = a.currentTime || 0, rate = a.playbackRate || 1;
  let dt = own ? 1 : Math.floor(now) + 1 - now + 0.012;                   // 초가 바뀔 때
  const ly = nextLyricAt(now);
  if (ly != null) dt = Math.min(dt, Math.max(0.02, ly - now + 0.01));     // 다음 가사 줄
  TICK.t = setTimeout(clockTick, clamp(dt / rate * 1000, 20, 1000));
}

/* ---------- 수면 타이머 ---------- */
/** min: 분 · 0 = 끄기 · 'end' = 지금 곡이 끝나면 */
function setSleep(min, { quiet = false } = {}) {
  clearInterval(P.sleepTimer); P.sleepAt = 0; P.sleepFading = false; P.sleepMin = min; P.sleepEnd = min === 'end'; engine.restoreSleep();
  if (P.sleepEnd) { if (P.xf && !P.xf.started) endCrossfade(); if (!quiet) toast('이 곡이 끝나면 재생을 멈춰요'); }
  else if (min > 0) { P.sleepAt = Date.now() + min * 60000; P.sleepTimer = setInterval(sleepTick, 1000); if (!quiet) toast(`${min}분 뒤에 재생을 멈춰요`); }
  sleepChanged();
}
/** 남은 시간에 더하기 (알림의 '15분 더') */
function addSleep(min) { setSleep(P.sleepAt ? Math.max(1, Math.round((P.sleepAt - Date.now()) / 60000)) + min : min); }
function sleepChanged() {
  updateSleepBadge();
  renderSettings();
  if (platform.sleep) platform.sleep(P.sleepEnd ? { end: true } : P.sleepAt ? { at: P.sleepAt, min: P.sleepMin } : null);      // 안드로이드: 남은 시간을 잠금 화면 · 상태 표시줄에
}
function sleepTick() {
  const left = P.sleepAt - Date.now();
  if (left <= 12000 && !P.sleepFading) { P.sleepFading = true; engine.fadeOutSleep(Math.max(1, left / 1000)); }
  if (left <= 0) {
    clearInterval(P.sleepTimer); P.sleepAt = 0; P.sleepFading = false;
    pause(); setTimeout(() => engine.restoreSleep(), 400);
    toast('수면 타이머로 재생을 멈췄어요'); sleepChanged();
  }
  if (uiOn()) updateSleepBadge();
}
function updateSleepBadge() {
  const b = $('sleepBadge');
  if (!P.sleepAt && !P.sleepEnd) { if (b) b.remove(); return; }
  const node = b || el('span', { class: 'sleepbadge', id: 'sleepBadge' }, icon('moon'), el('span'));
  setText(node.lastChild, P.sleepEnd ? '이 곡까지' : `${Math.max(0, Math.ceil((P.sleepAt - Date.now()) / 60000))}분`);
  if (!b) $('sub').after(node);
}

/* ======================= 태그 · 앨범아트 ======================= */
const metaQ = [];
let metaRunning = 0;
function queueMeta(tracks) { for (const t of tracks) if (!t.tagged) metaQ.push(t); pumpMeta(); }
function pumpMeta() {
  while (metaRunning < 2 && metaQ.length) {
    const t = metaQ.shift();
    if (t.tagged || t.removed) continue;
    metaRunning++;
    readTags(platform.tagSource(t.key), { picture: false }).then(info => applyTagsAll(t.key, info)).catch(() => { t.tagged = true; if (t.genre == null) t.genre = ''; })
      .finally(() => { metaRunning--; scheduleRows(); saveList(); pumpMeta(); if (!metaRunning && !metaQ.length) memHint(); });
  }
}
function applyTags(t, info) {
  t.tagged = true;
  if (info.title) t.title = info.title;
  if (info.artist) t.artist = info.artist;
  if (info.album) t.album = info.album;
  t.genre = info.genre || '';
  if (info.duration > 0 && !(t.duration > 1)) t.duration = info.duration;
  if (t === list[P.index]) renderNowPlaying();
  homeDirty();
}
setIdleHook(() => memHint());
// 태그 파서가 모르는 형식(APE · WavPack · DSD · WMA …): 코덱 엔진(FFmpeg)이 읽은 태그 · 앨범아트
setTagFallback(async (src, { picture }) => {
  if (!codecSupported()) return null;
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    const { info: x, pic } = await codecProbe(url, { picture });
    return { title: x.title, artist: x.artist, album: x.album, albumArtist: x.albumArtist, genre: x.genre, track: x.track, lyrics: x.lyrics,
      duration: x.dur, picture: pic, fmt: codecFmt(x) };
  } finally { if (typeof src !== 'string') URL.revokeObjectURL(url); }
});
/** 코덱 엔진 정보 → 화면에 보일 형식 { codec, rate, bits, ch, lossless, dsd, kbps } */
function codecFmt(x) {
  const names = { wavpack: 'WavPack', ape: 'APE', alac: 'ALAC', tta: 'TTA', tak: 'TAK', shorten: 'Shorten', flac: 'FLAC', wmav1: 'WMA', wmav2: 'WMA', wmapro: 'WMA Pro',
    wmalossless: 'WMA 무손실', ac3: 'AC-3', eac3: 'E-AC-3', dca: 'DTS', truehd: 'TrueHD', mlp: 'MLP', mp1: 'MP1', mp2: 'MP2', mp3: 'MP3', mpc7: 'Musepack', mpc8: 'Musepack' };
  let codec = names[x.codec] || (x.dsd ? 'DSD' : /^pcm_/.test(x.codec) ? ({ aiff: 'AIFF', caf: 'CAF', w64: 'Wave64' }[x.format] || 'PCM') : String(x.codec || '').toUpperCase());
  if (x.dsd) codec = 'DSD' + Math.round(x.rate / 44100);
  return { codec, rate: x.rate, bits: x.bits || 0, ch: x.ch, lossless: !!x.lossless, dsd: !!x.dsd, kbps: x.lossless ? 0 : x.kbps };
}
setTagSink((key, info) => {
  for (const p of pls) for (const t of p.tracks) if (t.key === key) { if (!t.tagged || t.genre == null) { applyTagsAll(key, info); saveList(); } return; }
});
const tagMemo = new Map();
/** 곡의 태그 (가사 · 제목 …). 그림 바이트는 큰 그림을 만들 때 한 번 쓰고 버림 → 여기 남지 않음 */
function tagInfo(t) {
  if (!tagMemo.has(t.key)) {
    tagMemo.set(t.key, readTags(platform.tagSource(t.key)).catch(() => null));
    if (tagMemo.size > 4) tagMemo.delete(tagMemo.keys().next().value);
  }
  return tagMemo.get(t.key);
}
/** 큰 그림 { url, blob } — 원본 대신 768px 로 줄인 것 (3000px 그림을 통째로 풀면 36MB) */
async function getArt(t) {
  let pic = null;
  try {
    const info = await tagInfo(t);
    if (info && (!t.tagged || t.genre == null)) { applyTagsAll(t.key, info); scheduleRows(); saveList(); }
    if (info) { pic = info.picture; info.picture = null; }
  } catch (e) { /* no art */ }
  return bigArt(t.key, pic || undefined);
}
let artTok = 0;
async function loadArt(t) {
  const img = $('artImg'), tok = ++artTok;
  if (!t) { img.hidden = true; img.removeAttribute('src'); P.artUrl = null; P.artBlob = null; P.artKey = null; renderPlayerArt(); setAmbient(null); return; }
  const v0 = peek(t.key);
  const colorOf = v => (v && v.url ? vivid(t.key, v.url).then(c => c || v.color) : Promise.resolve(null)).then(c => { if (tok === artTok) setAmbient(c, c && paletteFor(t.key)); });
  let dyed = null;
  if (v0) { if (v0.url) { img.src = v0.url; img.hidden = false; } dyed = colorOf(v0); }       // 아는 작은 그림 · 색은 바로 (큰 그림을 읽는 동안)
  const art = await getArt(t);
  if (tok !== artTok) return;
  const url = art ? art.url : null;
  P.artUrl = url; P.artBlob = art ? art.blob : null; P.artKey = t.key;
  renderPlayerArt();
  if (!v0) dyed = colorOf(art);                  // 작은 그림이 아직 없던 곡은 큰 그림에서 바로 (작은 그림은 차례를 기다릴 수 있음)
  thumb(t.key).then(v => {                       // 재생 막대의 작은 칸에는 작은 그림을 (768px 를 줄여 그리지 않게)
    if (tok !== artTok) return;
    const u = (v && v.url) || url;
    if (u) { if (img.getAttribute('src') !== u) img.src = u; img.hidden = false; } else img.hidden = true;
    if (PIP.on) PIP.render();
  });
  updateMediaSession();
  if (platform.name === 'android') await Promise.race([dyed, new Promise(r => setTimeout(r, 150))]);      // 위젯 색이 먼저 닿게 → 알림 · 위젯이 그림 · 색까지 한 번에 바뀜
  if (tok !== artTok) return;
  pushNowPlaying(true);
  memHint();
}
/** 곡이 끝나 가면 다음 곡의 그림 · 색을 미리 만들어 둠 → 곡이 바뀌는 순간 재생 화면 · 잠금 화면 · 위젯이 기다리지 않고 바뀜 */
function readyNext() {
  if (S.repeat === 'one' || P.sleepEnd) return;
  if (S.shuffle && (order.length !== list.length || order.indexOf(P.index) + 1 >= order.length)) return;      // 차례를 새로 섞을 때 — 여기서 미리 섞지는 않음
  const n = nextIndex(true), t = n != null && n !== P.index ? list[n] : null;
  if (t) getArt(t).then(v => v && vivid(t.key, v.url)).catch(() => 0);
}
/** 재생 화면이 열려 있는 동안 앞뒤 곡의 작은 그림을 꺼내 둠 → 곡을 연달아 넘겨도 새 그림 카드가 빈 채로 들어오지 않음 */
let nearT = 0;
function readyNear() {
  if (!nearT) nearT = setTimeout(() => {
    nearT = 0;
    if (!PL.open || !uiOn() || P.index < 0) return;
    const n = list.length, k = S.shuffle ? (order.length === n ? order.indexOf(P.index) : -1) : P.index;
    if (k >= 0) for (const d of [-1, 3, 2, 1]) { const j = (k + d + n) % n, t = list[S.shuffle ? order[j] : j]; if (t) thumb(t.key); }      // 나중에 부탁한 것부터 만듦 → 바로 다음 곡이 먼저
  }, 700);
}
/** 알림용: 이미 줄인 큰 그림(JPEG)을 그대로 data URL 로 (다시 풀지 않음) */
function artDataUrl(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}

/* ======================= 외부 연동 ======================= */
function nowInfo() {
  const t = list[P.index], a = engine.deck.a;
  return t ? {
    hasTrack: true, title: displayTitle(t), artist: t.artist || '', album: t.album || '', playing: !a.paused, rate: a.playbackRate || 1, shuffle: !!S.shuffle, repeat: S.repeat || 'all',
    position: Math.round((engine.deck.pendingSeek || a.currentTime || 0) * 1000), duration: Math.round((isFinite(a.duration) ? a.duration : t.duration || 0) * 1000),
    wait: P.artSent !== t.key,                  // 이 곡의 그림 · 색이 아직 (곧 따라감) → 안드로이드는 잠깐 기다려 한 번에 바꿈 (Now.java)
  } : { hasTrack: false, playing: false };
}
function pushNowPlaying(withArt) {
  if (!platform.nowPlaying) return;
  if (!withArt || platform.name !== 'android' || !list[P.index]) { platform.nowPlaying(nowInfo()); return; }
  // 그림을 바꾸는 사이에 재생 · 멈춤이나 곡이 바뀔 수 있음 → 상태는 보내는 순간에 읽음 (옛 '멈춤'이 나중에 닿으면 재생 중인데 알림 · 위젯이 멈춤으로 보임)
  const key = list[P.index].key, send = art => { const t = list[P.index]; if (t && t.key === key) { P.artSent = key; platform.nowPlaying({ ...nowInfo(), art }); } };
  if (P.artBlob) artDataUrl(P.artBlob).then(send, () => send('')); else send('');
}
function updateMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const t = list[P.index];
  try {
    navigator.mediaSession.metadata = t ? new MediaMetadata({ title: displayTitle(t), artist: t.artist || '', album: t.album || '', artwork: P.artUrl ? [{ src: P.artUrl, sizes: '768x768', type: (P.artBlob && P.artBlob.type) || 'image/jpeg' }] : [] }) : null;
    navigator.mediaSession.playbackState = isPlaying() ? 'playing' : (t ? 'paused' : 'none');
  } catch (e) { /* noop */ }
}
if ('mediaSession' in navigator) {
  const h = {
    play: () => play(), pause: () => pause(), stop: () => stop(), previoustrack: () => prev(), nexttrack: () => next(),
    seekto: d => seekTo(d.seekTime), seekbackward: () => seekTo(engine.deck.a.currentTime - 10), seekforward: () => seekTo(engine.deck.a.currentTime + 10),
  };
  for (const [k, f] of Object.entries(h)) { try { navigator.mediaSession.setActionHandler(k, f); } catch (e) { /* unsupported */ } }
}
platform.onCommand((c, a) => {
  if (c === 'play') play(); else if (c === 'pause') pause(); else if (c === 'toggle') togglePlay();
  else if (c === 'next') next(); else if (c === 'prev') prev(); else if (c === 'stop') stop();
  else if (c === 'seek') seekTo((+a || 0) / 1000);
  else if (c === 'shuffle') toggleShuffle();
  else if (c === 'repeat') cycleRepeat();
  else remote(c, String(a || ''));
});
/* ---------- 앱 밖의 단추: 홈 · 잠금 화면 위젯, 빠른 설정 버튼, 앱 아이콘 길게 누르기, 수면 타이머 알림 ---------- */
function remote(c, a) {
  if (c === 'resume') { if (P.index < 0 && S.lastKey) restoreLast(S.lastKey, S.lastPos || 0, true).then(ok => { if (!ok) play(); }); else play(); }
  else if (c === 'fx') setFxOn(a === 'on' ? true : a === 'off' ? false : !S.fxOn, { quiet: !uiOn() });
  else if (c === 'preset') { const pr = findPreset(a); if (pr) usePreset(pr, { quiet: !uiOn() }); }
  else if (c === 'sleepAdd') addSleep(clamp(+a || 15, 1, 720));
  else if (c === 'sleepOff') setSleep(0);
  else if (c === 'sleepEnd') setSleep('end');
  else if (c === 'shuffleAll' || c === 'playAll') {
    const p = allSongsPl();
    if (!p.tracks.length) { toast('재생할 곡이 없어요 — 먼저 음악을 추가해 주세요'); return; }
    playIn(p, c === 'playAll' ? 0 : -1, { shuffle: c !== 'playAll' });
  } else if (c === 'playQuery') playQuery(a);
  else if (c === 'handoff') { try { continueFrom(JSON.parse(a)); } catch (e) { /* 알 수 없는 내용 */ } }
  else if (c === 'open') {
    if (openModal) openModal();
    if (a === 'player' || a === 'lyr') openPlayer(a === 'lyr' ? 'lyr' : undefined);
    else if (a === 'recent') { const p = recentPl(); if (p.tracks.length) showPlaylist(p); else go('home'); }
    else if (a === 'search') toggleSearch(true);
    else if (VIEWS[a]) go(a);
  }
}
/** 음성 비서의 '○○ 틀어 줘': 낱말이 제목 · 가수 · 앨범에 모두 들어 있는 곡. 말이 없으면 이어서 듣기 */
function playQuery(q) {
  const ws = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!ws.length) { remote('resume', ''); return; }
  const p = allSongsPl(), text = t => `${displayTitle(t)} ${t.artist || ''} ${t.album || ''}`.toLowerCase();
  const hit = p.tracks.filter(t => { const s = text(t); return ws.every(w => s.includes(w)); });
  if (!hit.length) { toast(`'${q}' 곡을 찾지 못했어요`); return; }
  const same = hit.find(t => displayTitle(t).toLowerCase() === ws.join(' ')) || hit[0];
  playIn(hit.length > 1 ? virtualPl('v:ask', q, hit, 'ask') : p, 0, { exact: same.key });
}
/** 다른 기기(안드로이드 17 '이어서 하기')에서 듣던 곡: 이 기기의 보관함에서 같은 곡을 찾아 그 위치부터 */
function continueFrom(o) {
  const n = s => (s || '').toLowerCase().replace(/[\s\-_.,'"()[\]]+/g, '');
  const p = allSongsPl(), same = p.tracks.filter(t => n(displayTitle(t)) === n(o.title));
  const t = same.find(x => n(x.artist) === n(o.artist)) || same.find(x => !x.artist || !o.artist) || null;
  if (!t) { toast(`이 기기에 없는 곡이에요${o.title ? ` — ${o.title}` : ''}`); return; }        // 음악 파일은 옮겨지지 않음
  playPl = p; list = p.tracks; order = []; P.index = -1;
  playIndex(list.findIndex(x => x.key === t.key), { autoplay: o.playing !== false, startAt: Math.max(0, (+o.pos || 0) / 1000) });
  if (o.preset) { const pr = findPreset(o.preset); if (pr) usePreset(pr, { quiet: true }); }
  toast('다른 기기에서 듣던 곡을 이어서 들어요');
}
const findPreset = id => SOUND_PRESETS.find(p => p.id === id) || userPresets.find(p => p.id === id);
const usePreset = (pr, o) => (SOUND_PRESETS.includes(pr) ? applySoundPreset(pr, o) : applyUserPreset(pr, o));
/* 위젯 · 빠른 설정에 보여 줄 음장 상태: 켜짐 · 고른 프리셋 · 위젯에 늘어놓을 프리셋(원음, 내 프리셋, 많이 쓰는 것) · 앨범 색. 바뀐 것이 있을 때만 모아서 한 번 */
const WID = { t: 0, sig: '' };
const WID_NAME = { phones: '헤드폰', bassup: '저음', clear: '선명', vocal: '보컬', night: '야간', eight: '8D' };      // 위젯의 좁은 칸에 맞춘 짧은 이름
/** 위젯 색: 어두운 화면의 바탕 · 단추 · 강조 · 강조 위 글자, 밝은 화면의 같은 넷 */
function widgetColors() {
  const c = P.color || ACC.c[1];
  const d = tone(c, 0.8, 0.86, 0.05, 0.14), l = tone(c, 0.46, 0.55, 0.05, 0.16);
  return [tone(c, 0.23, 0.25, 0.015, 0.035), tone(c, 0.34, 0.36, 0.02, 0.05), d, inkOn(d), tone(c, 0.955, 0.965, 0.006, 0.016), tone(c, 0.895, 0.91, 0.014, 0.032), l, inkOn(l)];
}
/** 위젯 · 알림의 재생 단추: 앱 안의 재생 버튼과 같은 그라데이션 세 색 + 그 위의 아이콘 색 */
const widgetGem = () => { const g = (P.color && ramp(P.color)) || ACC.c; return [...g, inkFor(g)]; };
/** 위젯 바탕의 진하기 */
const WID_GLASS = { solid: 255, half: 190, glass: 110 };
function pushWidgets(now) {                  // now: 곡이 바뀌어 색이 정해진 때 — 모으지 않고 바로
  if (!platform.widgets || (WID.t && !now)) return;
  clearTimeout(WID.t);
  const send = () => {
    WID.t = 0;
    const pick = [...new Set([SOUND_PRESETS[0], ...userPresets.slice(0, 3), ...['phones', 'bassup', 'clear', 'hall', 'vocal', 'night', 'eight'].map(findPreset)])];
    const cur = S.preset && findPreset(S.preset);
    const o = { fxOn: !!S.fxOn, fx: activeFxCount(), preset: S.preset || '', presetName: cur ? cur.name : '', presets: pick.filter(Boolean).map(p => ({ id: p.id, name: WID_NAME[p.id] || p.name })), pal: widgetColors(), gem: widgetGem(), glass: WID_GLASS[S.widBg] || 255 };
    const sig = JSON.stringify(o);
    if (sig !== WID.sig) { WID.sig = sig; platform.widgets(o); }
  };
  if (now && WID.sig) send(); else WID.t = setTimeout(send, 80);
}
platform.onOpenFiles(items => addItems(items, { play: true }));

/* ======================= 재생 버튼: 울림 표시 ↔ 세모 =======================
   재생 중 = 울림 표시(가운데 점 + 양쪽 물결), 물결이 퍼지듯 움직임. 멈추면 물결이 안으로 접히며 점이 세모로 바뀜 (모션 그래픽).
   점 ↔ 세모는 가운데에서 본 각도마다 거리(r)를 섞어 그린다 (두 모양 모두 가운데에서 보이는 '별 모양'이라 자연스럽게 이어짐) */
const PG_N = 72, PG_C = 12;
const PG_DOT = 2.7;
const PG_TRI = (() => {                       // 둥근 세모 (재생 표시) — 가운데에서 각 방향으로 가장자리까지의 거리
  const A = [8.9, 6.4], B = [8.9, 17.6], C = [18.6, 12], rc = 1.25;
  const cx = (A[0] + B[0] + C[0]) / 3, cy = (A[1] + B[1] + C[1]) / 3;
  const shrink = v => [cx + (v[0] - cx) * 0.82, cy + (v[1] - cy) * 0.82];      // 모서리를 둥글게 하려고 조금 작게 → rc 만큼 부풀림
  const [a, b, c] = [A, B, C].map(shrink);
  const sdSeg = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(px - x1 - dx * t, py - y1 - dy * t);
  };
  const inside = (px, py) => { const s1 = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]), s2 = (c[0] - b[0]) * (py - b[1]) - (c[1] - b[1]) * (px - b[0]), s3 = (a[0] - c[0]) * (py - c[1]) - (a[1] - c[1]) * (px - c[0]); return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0); };
  const sd = (px, py) => { const d = Math.min(sdSeg(px, py, ...a, ...b), sdSeg(px, py, ...b, ...c), sdSeg(px, py, ...c, ...a)); return (inside(px, py) ? -d : d) - rc; };
  const r = new Float32Array(PG_N);
  for (let i = 0; i < PG_N; i++) {
    const ph = i / PG_N * Math.PI * 2, ux = Math.cos(ph), uy = Math.sin(ph);
    let lo = 0, hi = 12;
    for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (sd(PG_C + ux * mid, PG_C + uy * mid) < 0) lo = mid; else hi = mid; }
    r[i] = lo;
  }
  return r;
})();
function pgPath(t) {                          // t: 0 = 세모, 1 = 점
  let d = '';
  for (let i = 0; i < PG_N; i++) {
    const ph = i / PG_N * Math.PI * 2, r = PG_TRI[i] + (PG_DOT - PG_TRI[i]) * t;
    d += (i ? 'L' : 'M') + (PG_C + Math.cos(ph) * r).toFixed(2) + ' ' + (PG_C + Math.sin(ph) * r).toFixed(2);
  }
  return d + 'Z';
}
/** 가운데 모양(점 ↔ 세모)과 물결 두 겹을 각각 따로 겹친 그림으로: 물결의 움직임은 합성기(GPU)가 투명도 · 크기만 바꿔
    재생 막대(유리)를 다시 그리지 않음 — SVG 안에서 움직이면 막대 전체를 초당 수십 번 다시 그려 배터리 · 발열 */
function playGlyph() {
  const box = document.createElement('span');
  box.className = 'pg'; box.setAttribute('aria-hidden', 'true');
  const wave = (cls, d1, d2) => `<span class="pgw ${cls}"><svg viewBox="0 0 24 24"><path d="${d1}"/><path d="${d2}"/></svg></span>`;
  box.innerHTML = `<svg class="pgc" viewBox="0 0 24 24"><path d="${pgPath(0)}"/></svg>`
    + wave('w1', 'M8.25 8.25A5.3 5.3 0 0 0 8.25 15.75', 'M15.75 8.25A5.3 5.3 0 0 1 15.75 15.75')
    + wave('w2', 'M6.25 5.61A8.6 8.6 0 0 0 6.25 18.39', 'M17.75 5.61A8.6 8.6 0 0 1 17.75 18.39');
  box.__t = 0; box.__core = box.querySelector('.pgc path');
  return box;
}
const PG = { state: null, raf: 0, timer: 0 };
const easeIO = x => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
/** 재생 중이면 울림 표시(물결 움직임), 아니면 세모. animate: 바뀌는 모습을 보여 줄지 */
function setPlayGlyph(playing, animate = true) {
  const glyphs = [...document.querySelectorAll('.pg')];
  if (PG.state === playing) return;
  PG.state = playing;
  cancelAnimationFrame(PG.raf); clearTimeout(PG.timer);
  const reduce = !animate || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const from = glyphs.length ? glyphs[0].__t : 0, to = playing ? 1 : 0;
  for (const g of glyphs) g.classList.toggle('ul', playing);
  // 재생: 물결이 다 펼쳐진 뒤 움직이기 시작 · 멈춤: 접히는 동안은 그대로 움직이다가 멈춤 (중간에 번쩍이지 않게)
  const done = () => { for (const g of glyphs) g.classList.toggle('on', playing); if (playing) startBeat(); else stopBeat(); };
  if (reduce) { for (const g of glyphs) { g.__t = to; g.__core.setAttribute('d', pgPath(to)); } done(); return; }
  const t0 = performance.now(), delay = playing ? 0 : 70, dur = 360;
  const step = now => {
    const k = Math.min(1, Math.max(0, (now - t0 - delay) / dur)), t = from + (to - from) * easeIO(k);
    for (const g of glyphs) { g.__t = t; g.__core.setAttribute('d', pgPath(t)); }
    if (k < 1) PG.raf = requestAnimationFrame(step);
  };
  PG.raf = requestAnimationFrame(step);
  PG.timer = setTimeout(done, playing ? 520 : 260);
}

/* 재생 중 물결의 박자: 0.4초마다 한 칸 (안쪽 → 두 겹 → 바깥 → 쉼, 신호가 퍼져 나가듯).
   1.3.2 까지는 끝없이 도는 CSS 애니메이션이라, 그림이 그대로인 동안에도 합성기가 화면 주사율(초당 60~120번)로 깨어 있었음 → 0.4초짜리 시계로.
   휴대폰 재생 화면의 큰 단추는 화면을 만진 지 얼마 안 됐을 때 칸 사이를 부드럽게 잇고(css .soft), 가만히 두면 한 칸에 한 장만 그린다.
   미니 플레이어 · PC 재생 막대는 뒤가 비치는 유리라 한 장 한 장이 비싸서 늘 한 칸에 한 장 */
const BEAT = { t: 0, n: 3, at: 0, len: 400, touch: -1e9 };
function beat() {
  BEAT.t = 0;
  if (!PG.state || !uiOn() || isSaving() || reduced()) { stopBeat(); return; }
  BEAT.n = (BEAT.n + 1) % 4;
  const soft = PL.open && narrow() && performance.now() - BEAT.touch < 6000;
  for (const g of document.querySelectorAll('.pg.on')) { if (!g.offsetParent || g.matches('[aria-hidden] .pg')) continue; g.classList.toggle('soft', soft); g.dataset.b = BEAT.n; }
  BEAT.at = performance.now();
  FLOW.sync();                                           // 재생 막대도 같은 장에서 한 걸음 (js/flow.js)
  BEAT.t = setTimeout(beat, BEAT.len);
}
function startBeat() { if (!BEAT.t) { BEAT.n = 3; beat(); } }
function stopBeat() { clearTimeout(BEAT.t); BEAT.t = BEAT.at = 0; for (const g of document.querySelectorAll('.pg[data-b]')) { delete g.dataset.b; g.classList.remove('soft'); } }
onUi(v => { if (v && PG.state) startBeat(); else stopBeat(); });
onSaving(v => { if (!v && PG.state) startBeat(); });
for (const ev of ['pointerdown', 'wheel']) window.addEventListener(ev, () => { BEAT.touch = performance.now(); }, { capture: true, passive: true });

/* ======================= 화면: 재생 막대 (PC) · 미니 플레이어 (휴대폰) ======================= */
const seek = $('seek'), vol = $('vol'), pSeek = $('pSeek'), scroller = $('scroller');
function paintRange(r, center) {
  const min = +r.min, max = +r.max, p = (r.value - min) / (max - min) * 100;
  const c = center != null ? (center - min) / (max - min) * 100 : 0;
  r.style.setProperty('--a', Math.min(c, p) + '%'); r.style.setProperty('--b', Math.max(c, p) + '%');
}
function renderNowPlaying() {
  const t = list[P.index];
  const title = t ? displayTitle(t) : (list.length ? '재생할 곡을 고르세요' : '재생할 음악을 추가하세요');
  const sub = t ? subLine(t) : (list.length ? `${list.length}곡이 준비되어 있어요` : platform.name === 'electron' ? '파일이나 폴더를 열거나, 창에 끌어다 놓으세요' : '파일이나 폴더를 열어 주세요');
  $('title').textContent = title; $('sub').textContent = sub;
  $('pTitle').textContent = title; $('pSub').textContent = t ? subLine(t) : '';
  $('pFrom').replaceChildren(el('small', {}, '재생 중인 목록'), el('b', {}, playPl ? playPl.name : ''));
  document.title = t ? `${displayTitle(t)} — 울림` : '울림';
  updateSleepBadge();
  if (PIP.on) PIP.render();
}
function onTrackChange() {
  const t = list[P.index], sw = P.swipe; P.swipe = null;
  setTimeout(renderOutput, 0);
  if (PL.open && uiOn() && t && t.key !== P.shownKey) artSwap(sw ? sw.dir : P.dir < 0 ? -1 : 1, sw ? sw.dx : 0);      // 그림 카드가 옆으로 넘어감
  P.shownKey = t ? t.key : null; P.artUrl = null;
  renderNowPlaying();
  renderPlHead();
  updateTimeUI(true);
  scheduleRows();
  if (uiOn()) scrollToCurrent();
  renderPlayerArt();
  loadArt(t);
  updateMediaSession();
  loadLyrics(list[P.index]);
  P.noted = null; P.ready = 0; readyNear();
  markPlaying();
  if (PL.open && PL.tab === 'queue') renderQueue();
}
function onPlayState() {
  const playing = isPlaying();
  for (const id of ['btnPlay', 'pPlay']) $(id).setAttribute('aria-label', playing ? '일시정지' : '재생');
  setPlayGlyph(playing);
  document.body.classList.toggle('playing', playing);
  const qn = PL.open && document.querySelector('#pQueue .qrow.cur .nowp');
  if (qn) qn.replaceChildren(icon(playing ? 'vol' : 'pause'));
  updateMediaSession(); pushNowPlaying(); scheduleRows(); if (playing) markPlaying();
  pushPip();
  if (playing) { clearTimeout(restT); restT = 0; startViz(); stopClock(); startClock(); } else restSoon();
}
let posAt = 0;
const setText = (n, v) => { if (n.textContent !== v) n.textContent = v; };
/** 지금 곡의 자리: at 초 · dur 초 · f 0~1 */
function playPos() {
  const a = engine.deck.a, t = list[P.index];
  const dur = isFinite(a.duration) && a.duration > 0 ? a.duration : (t ? t.duration : 0), at = P.index >= 0 ? a.currentTime || 0 : 0;
  return { at, dur, f: dur ? clamp(at / dur, 0, 1) : 0 };
}
/** 시간 글자는 여기서(초가 바뀔 때), 막대는 FLOW 가 흘려보냄. force: 자리 · 곡 · 화면이 바뀜 */
function updateTimeUI(force) {
  const a = engine.deck.a, { at: cur, dur: d, f } = playPos(), now = performance.now();
  if (!narrow()) { if (!P.dragging) setText($('cur'), fmtTime(cur)); setText($('dur'), fmtTime(d)); }
  if (PL.open && !P.pDragging) { setText($('pCur'), fmtTime(cur)); setText($('pDur'), fmtTime(d)); }
  if (force || now - rangeAt > 5000) { rangeAt = now; syncRange(f); }
  if (force) FLOW.sync();
  if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && d && isPlaying() && (force || now - posAt > 10000)) {
    posAt = now;
    try { navigator.mediaSession.setPositionState({ duration: d, position: Math.min(cur, d), playbackRate: a.playbackRate || 1 }); } catch (e) { /* noop */ }
  }
}
/* 보이는 막대 밑에 겹친 투명한 range: 화면 낭독 · 누르기 · 방향키가 쓰므로 만지기 직전에 지금 자리로 맞추고, 그 밖에는 가끔만 */
let rangeAt = 0;
function syncRange(f = playPos().f) {
  const v = Math.round(f * 1000);
  if (!P.dragging && +seek.value !== v) seek.value = v;
  if (!P.pDragging && +pSeek.value !== v) pSeek.value = v;
}
function toggleShuffle() { S.shuffle = !S.shuffle; order = []; saveSettings(); renderModes(); pushNowPlaying(); toast(S.shuffle ? '무작위 재생을 켰어요' : '무작위 재생을 껐어요'); if (PL.open && PL.tab === 'queue') renderQueue(); }
function cycleRepeat() {
  S.repeat = { off: 'all', all: 'one', one: 'off' }[S.repeat] || 'all'; saveSettings(); renderModes(); pushNowPlaying();
  toast({ off: '반복 안 함', all: '전체 반복', one: '한 곡 반복' }[S.repeat]);
}
function bindSeek(r, dragKey, curId) {
  const wave = r === pSeek;
  for (const e of ['pointerdown', 'keydown']) r.addEventListener(e, () => { if (!P[dragKey]) syncRange(); }, true);
  r.addEventListener('input', () => {
    if (!P[dragKey]) { P[dragKey] = true; if (wave) WAVE.hold(true); }
    if (wave) startViz();
    FLOW.sync();
    $(curId).textContent = fmtTime(r.value / 1000 * playPos().dur);
  });
  r.addEventListener('change', () => {
    const a = engine.deck.a, d = isFinite(a.duration) ? a.duration : 0;
    P[dragKey] = false;
    if (wave) WAVE.hold(false);
    if (d) seekTo(r.value / 1000 * d); else FLOW.sync();
  });
}
function renderTransport() {
  for (const id of ['btnPlay', 'pPlay']) $(id).replaceChildren(playGlyph());
  for (const [id, ic] of [['btnPrev', 'prev'], ['btnNext', 'next'], ['btnShuffle', 'shuffle'], ['pPrev', 'prev'], ['pNext', 'next'], ['pShuffle', 'shuffle'],
    ['btnLyr', 'lyrics'], ['btnExpand', 'up'], ['pClose', 'chevDown'], ['pMore', 'more'], ['btnBack', 'back'], ['btnAdd', 'plus'], ['btnFind', 'search'], ['sideNew', 'plus']]) setIcon($(id), ic);
  $('btnPlay').onclick = $('pPlay').onclick = togglePlay;
  $('btnPrev').onclick = $('pPrev').onclick = prev;
  $('btnNext').onclick = $('pNext').onclick = next;
  $('btnShuffle').onclick = $('pShuffle').onclick = toggleShuffle;
  $('btnRepeat').onclick = $('pRepeat').onclick = cycleRepeat;
  $('btnMute').onclick = () => { S.muted = !S.muted; engine.setVolume(S.volume, S.muted); saveSettings(); renderVolume(); };
  vol.oninput = () => { S.volume = vol.value / 100; S.muted = false; engine.setVolume(S.volume, false); saveSettings(); renderVolume(); };
  bindSeek(seek, 'dragging', 'cur'); bindSeek(pSeek, 'pDragging', 'pCur');
  $('pinfo').onclick = () => (narrow() ? openPlayer() : togglePlayer());
  $('btnExpand').onclick = togglePlayer;
  $('btnLyr').onclick = () => {
    if (NAV.view === 'lyr' && !PL.open) { const b = NAV.beforeLyr || 'home'; go(b, { push: false, motion: 0 }); return; }
    if (PL.open) closePlayer();
    if (NAV.view !== 'lyr') NAV.beforeLyr = NAV.view;
    go('lyr');
  };
  $('pClose').onclick = closePlayer;
  $('pFrom').onclick = () => { if (playPl) { closePlayer(); showPlaylist(playPl); } };
  $('pMore').onclick = e => playerMenu(rectOf(e.currentTarget));
  $('pSpeed').onclick = e => speedPopover(e.currentTarget);
  $('pFx').onclick = () => { go('fx'); scroller.scrollTop = 0; };
  $('pFx').replaceChildren(icon('fx'), el('b', {}, '음장'));
  for (const id of ['pOut', 'btnOut']) $(id).onclick = e => outputMenu(rectOf(e.currentTarget));
  setIcon($('pPop'), 'popout'); $('pPop').hidden = !platform.pip; $('pPop').onclick = () => platform.pip.enter();
  renderOutBtn(); renderSpeed();
  document.querySelectorAll('[data-ptab]').forEach(b => b.addEventListener('click', () => setPlayerTab(PL.tab === b.dataset.ptab && narrow() ? null : b.dataset.ptab)));
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    const from = TABS.indexOf(NAV.view === 'list' ? 'home' : NAV.view === 'sub' ? 'set' : NAV.view), to = TABS.indexOf(b.dataset.go);
    if (narrow() && NAV.view === b.dataset.go) { scroller.scrollTo({ top: 0, behavior: 'smooth' }); return; }     // 지금 화면을 한 번 더 누르면 맨 위로
    haptic('tick');
    go(b.dataset.go, { motion: narrow() && from >= 0 && to >= 0 && from !== to ? Math.sign(to - from) : null });   // 아래 메뉴로 옮길 때도 밀기와 같은 방향으로
  }));
  $('btnBack').onclick = () => back();
  $('btnAdd').onclick = e => addMenu(rectOf(e.currentTarget), target(), { create: true });
  $('btnFind').onclick = () => toggleSearch();
  $('sideNew').onclick = () => createPlaylist();
  $('searchInput').addEventListener('input', debounce(e => { if (DRAG) DRAG.cancel(); query = e.target.value; refreshView(); scroller.scrollTop = Math.min(scroller.scrollTop, Math.max(0, listTop - 120)); }, 120));
  renderModes(); renderVolume();
}
function renderModes() {
  for (const id of ['btnShuffle', 'pShuffle']) { const b = $(id); b.classList.toggle('on', S.shuffle); b.setAttribute('aria-pressed', S.shuffle); }
  const label = { off: '반복 안 함', all: '전체 반복', one: '한 곡 반복' }[S.repeat];
  for (const id of ['btnRepeat', 'pRepeat']) {
    const rp = $(id); setIcon(rp, S.repeat === 'one' ? 'repeatOne' : 'repeat');
    rp.classList.toggle('on', S.repeat !== 'off'); rp.title = label; rp.setAttribute('aria-label', label);
  }
}
function renderVolume() {
  vol.value = Math.round(S.volume * 100); paintRange(vol);
  setIcon($('btnMute'), S.muted || S.volume === 0 ? 'mute' : 'vol');
  const sv = $('setVol'); if (sv) { sv.value = vol.value; paintRange(sv); sv.nextSibling.textContent = Math.round(S.volume * 100) + '%'; }
}

/* ======================= 앨범아트 작은 그림 =======================
   목록 줄 · 홈 타일 · 재생 화면에 쓰는 160px 그림 (thumbs.js 가 만들고 저장).
   화면에 보일 때만 부탁하고(IntersectionObserver), 이미 아는 그림은 바로 넣는다 */
setThumbSource(key => platform.tagSource(key));
const artIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    artIO.unobserve(e.target);
    const f = e.target.__art; e.target.__art = null;
    if (f) f();
  }
}, { rootMargin: '240px' }) : null;
function whenVisible(node, fn) { if (!artIO) { fn(); return; } node.__art = fn; artIO.observe(node); }
/** 곡 하나의 작은 그림. lazy: 화면에 보일 때 만들기 (긴 홈 화면) */
function thumbEl(key, { lazy = false, extra = null, cancelable = false } = {}) {
  const v = peek(key), img = el('img', { alt: '', hidden: !(v && v.url) });
  if (v && v.url) img.src = v.url;
  const box = el('span', { class: 'th', 'data-k': key }, icon('note'), img, extra);
  if (v === undefined) {
    const ask = () => thumb(key, { cancelable }).then(r => { if (r && r.url) fillThumbs(key, r.url); });
    if (lazy) whenVisible(box, ask); else ask();
  }
  return box;
}
function fillThumbs(key, url) {
  for (const b of document.querySelectorAll('.th[data-k]')) {
    if (b.dataset.k !== key) continue;
    const im = b.querySelector('img');
    if (im && im.hidden) { im.src = url; im.hidden = false; }
  }
}
/** 플레이리스트 그림: 서로 다른 앨범의 그림 4개 (모자라면 1개, 없으면 이름으로 정한 색) */
function mosaic(tracks, seed, cls = '') {
  const box = el('span', { class: 'mosaic ' + cls }, el('span', { class: 'fb', style: fallbackStyle(seed) }, icon('note')));
  const keys = [], albums = new Set(), rest = [];
  for (const t of tracks.slice(0, 40)) {
    const al = (t.album || '').trim().toLowerCase() || t.key;
    if (!albums.has(al)) { albums.add(al); keys.push(t.key); } else rest.push(t.key);
    if (keys.length >= 6) break;
  }
  for (const k of rest) { if (keys.length >= 6) break; if (!keys.includes(k)) keys.push(k); }
  if (!keys.length) return box;
  const urls = [];
  let known = true;
  for (const k of keys) { const v = peek(k); if (v === undefined) { known = false; break; } if (v && v.url) urls.push(v.url); if (urls.length >= 4) break; }
  if (known || urls.length >= 4) putMosaic(box, urls);
  else whenVisible(box, () => fillMosaic(box, keys));
  return box;
}
function putMosaic(box, urls) {
  if (!urls.length) return;
  const use = urls.length >= 4 ? urls.slice(0, 4) : urls.slice(0, 1);
  box.append(el('span', { class: 'mz n' + use.length }, ...use.map(u => el('img', { src: u, alt: '' }))));
}
async function fillMosaic(box, keys) {
  const urls = [];
  for (const k of keys) {
    const known = peek(k), v = known !== undefined ? known : await thumb(k);
    if (v === undefined) break;                        // 화면에서 사라져 만들지 않기로 함
    if (v && v.url) urls.push(v.url);
    if (urls.length >= 4) break;
  }
  if (box.isConnected && !box.querySelector('.mz')) putMosaic(box, urls);
}
/** 밑의 화면(홈 등) 바탕의 은은한 색. 재생 화면이 덮고 있으면 그림이 다 넘어간 뒤에 (안 보이는 온 화면을 움직이는 도중에 다시 칠하지 않게) */
let ambT = 0;
function homeAmbient(wait = 0) {
  clearTimeout(ambT); ambT = 0;
  if (wait || SHEET.run) ambT = setTimeout(homeAmbient, wait || 400);
  else paintAmbient();
}
/** 배경에 번지는 빛 셋: 그림에서 뽑은 색들(모자라면 옆 색으로)을 화면 밝기에 맞춰 — 이 위에 유리가 놓임 */
function paintAmbient() { lights().forEach((c, i) => document.documentElement.style.setProperty(['--amb', '--amb-b', '--amb-c'][i], c)); }
function lights() {
  const dark = isDark(), src = P.pal && P.pal.length ? P.pal : P.color ? [P.color] : ACC.c, gray = P.color && !src.some(c => chroma(c) > 0.018);
  const three = gray ? [src[0], ACC.c[1], ACC.c[2]] : src.length > 2 ? src : src.length > 1 ? [src[0], src[1], mixHue(src[0], -34)] : [src[0], mixHue(src[0], 42), mixHue(src[0], -36)];
  const lv = dark ? [[0.36, 0.5], [0.32, 0.46], [0.28, 0.42]] : [[0.8, 0.86], [0.83, 0.89], [0.84, 0.9]];
  return three.map((c, i) => tone(c, ...lv[i], gray ? 0 : dark ? 0.07 : 0.05, gray ? 0.055 : dark ? 0.15 : 0.11));      // 흑백 그림: 은빛에 강조 색이 아주 옅게
}
/** 재생 화면 · 배경 색: 지금 곡 그림의 대표 색 */
function setAmbient(color, pal = null) {
  if (P.color === (color || null) && P.colorSet) { paintPlayerBg(); return; }
  P.color = color || null; P.pal = pal; P.colorSet = true;
  homeAmbient(PL.open && !PIP.on && uiOn() ? 1200 : 0);
  if (S.accent === 'album') applyAccent();
  applyTint(); paintPlayerBg(); pushWidgets(true);
}

/* ======================= 화면 이동 =======================
   홈 · 음장 · EQ · 가사(PC) · 설정 = 메뉴로 가는 화면, 그 안으로 들어가는 화면: list = 플레이리스트 · sub = 설정의 한 묶음(폰) */
const VIEWS = { home: 'viewHome', list: 'viewList', fx: 'viewFx', eq: 'viewEq', lyr: 'viewLyr', set: 'viewSet', sub: 'viewSub' };
const inner = v => v === 'list' || v === 'sub';
const TITLES = { home: '홈', fx: '음장 효과', eq: '이퀄라이저', lyr: '가사', set: '설정' };
const NAV = { view: 'home', stack: [], scroll: {} };
const scrollKey = v => (v === 'list' ? 'list:' + shown.id : v);
/** motion: 화면이 바뀌는 모습 — 1 · -1 = 옆으로 (아래 메뉴 · 밀기), 'in' = 안으로 들어감, 'out' = 되돌아감, false = 바로. 안 주면 알아서 */
function go(viewName, { pl = null, push = true, motion = null, at = 0 } = {}) {
  let v = VIEWS[viewName] ? viewName : 'home';
  if (v === 'lyr' && narrow()) { openPlayer('lyr'); return; }          // 휴대폰: 가사는 재생 화면에서
  if (v === 'sub' && split()) v = 'set';                               // 넓은 화면: 묶음은 목록 옆에 함께 보임
  if (openMenuClose) openMenuClose();
  if (PL.open) { closePlayer(); motion = false; }                      // 재생 화면이 내려가는 동안 뒤 화면까지 움직이지 않음
  const from = NAV.view, leave = from !== v && motion !== false ? leaving(from) : null;
  NAV.scroll[scrollKey(from)] = scroller.scrollTop;
  if (!inner(v)) NAV.stack = [];
  else if (push && from !== v) NAV.stack.push(from);
  if (v === 'sub' && push) NAV.scroll.sub = 0;                         // 묶음은 늘 맨 위부터
  if (pl) setShown(pl);
  if (EDIT.on && v !== 'list') exitEdit(false);
  if (v !== 'list' && !$('searchBox').hidden) { query = ''; $('searchInput').value = ''; $('searchBox').hidden = true; }
  NAV.view = v; app.dataset.view = v;
  const page = $(VIEWS[v]), back = page.classList.contains('leaving') ? halt(page) : null;      // 나가는 도중에 다시 불려 온 화면
  settle(page);
  for (const [k, id] of Object.entries(VIEWS)) $(id).hidden = k !== v;
  const navOn = v === 'list' ? (narrow() ? 'home' : '') : v === 'sub' ? 'set' : v;
  document.querySelectorAll('[data-go]').forEach(b => { b.classList.toggle('on', b.dataset.go === navOn); b.setAttribute('aria-current', b.dataset.go === navOn ? 'page' : 'false'); });
  navInd();
  renderTopbar();
  if (v === 'home') renderHome();
  else if (v === 'list') refreshView();
  else if (v === 'fx') needFx();
  else if (v === 'eq') { needEq(); requestAnimationFrame(drawCurve); }
  else if (v === 'set' || v === 'sub') { if (v === 'set' && !split()) SETV.picked = false; renderSettings(); }
  hostLyrics();
  markSide();
  scroller.scrollTop = NAV.scroll[scrollKey(v)] || 0;
  if (v === 'list') { measureList(); renderRows(); }
  onScroll();
  if (leave) enterView(v, motion != null ? motion : inner(v) ? 'in' : (from === 'list' && !push) || from === 'sub' && v === 'set' ? 'out' : 0, { ...leave, back }, at);
  backState();
}
/** 아래 메뉴 · 왼쪽 메뉴에서 고른 곳을 알리는 유리알이 물방울처럼 늘어나며 그 자리로 흘러감 */
function navInd() {
  for (const [nav, ind, vertical] of [['bnav', 'navInd', false], ['snav', 'sideInd', true]]) {
    const bs = [...$(nav).querySelectorAll('[data-go]')], i = bs.findIndex(b => b.classList.contains('on')), n = $(ind), was = +n.dataset.i;
    const go = i >= 0 && was >= 0 && was !== i && uiOn() && !reduced() && (vertical ? n.offsetHeight : n.offsetWidth);
    const m = go && new DOMMatrix(getComputedStyle(n).transform);                   // 아직 흘러가는 중이면 지금 그 모양에서 이어서
    n.dataset.i = i;
    n.style.setProperty('--i', Math.max(0, i)); n.classList.toggle('off', i < 0);
    if (!m) continue;
    const at = bs[i][vertical ? 'offsetTop' : 'offsetLeft'] - bs[0][vertical ? 'offsetTop' : 'offsetLeft'], mid = (vertical ? m.m42 : m.m41) + go / 2, half = (vertical ? m.m22 : m.m11) * go / 2;
    drip(n, [mid - half, mid + half], [at, at + go], [0, go], { vertical });
  }
}
/** 고르는 칸(탭 · 여러 값 가운데 하나): 앞 칸의 유리알이 새 칸으로 흘러감. 그동안만 본을 떠서 움직이고 멈춘 모습은 CSS 그대로 → 크기가 바뀌어도 어긋나지 않음 */
function slidePill(box, was, now) {
  if (!was || !now || was === now || !uiOn() || reduced() || !now.offsetWidth) return;
  const ends = n => [n.offsetLeft, n.offsetLeft + n.offsetWidth], old = box.querySelector('.fly');
  let from = ends(was), cross = was.offsetTop - now.offsetTop;
  if (old) { const r = old.getBoundingClientRect(), b = box.getBoundingClientRect(); from = [r.left - b.left, r.right - b.left]; cross = r.top - b.top - now.offsetTop; old.remove(); }
  const fly = el('i', { class: 'fly', 'aria-hidden': 'true', style: `left:${now.offsetLeft}px;top:${now.offsetTop}px;width:${now.offsetWidth}px;height:${now.offsetHeight}px;border-radius:${getComputedStyle(now).borderRadius}` });
  box.prepend(fly); box.classList.add('flying');
  drip(fly, from, ends(now), ends(now), { cross }).then(() => { if (!fly.isConnected) return; fly.remove(); box.classList.remove('flying'); });
}
/* 화면이 바뀌는 움직임 — 나가는 화면은 그 자리에 잠깐 떠 있다가 사라지고, 새 화면이 들어온다. 위치 · 투명도만 바꾸므로 다시 그리지 않음.
   폰: 옆으로 이어서 밀림 · 목록으로 들어가면 살짝 커지며. PC: 제자리에서 흐려지고 아래에서 살짝 떠오름.
   메뉴를 재빨리 오가면 앞의 움직임이 끝나기 전에 다음 것이 시작되므로, 언제나 지금 보이는 그 모습에서 이어서 움직임 */
const runs = n => (n.getAnimations ? n.getAnimations() : []);
/** 움직이던 화면을 멈추고 그때 보이던 모습을 돌려줌 (움직이는 중이 아니면 null) */
function halt(n) {
  const run = runs(n);
  if (!run.length) return null;
  const { opacity, transform } = getComputedStyle(n);
  run.forEach(a => a.cancel());
  return { opacity, transform };
}
/** 그 모습이 옆으로 밀려 있던 거리(px) */
const shifted = look => (look ? Math.round(new DOMMatrix(look.transform).m41) : 0);
/** 떠 있던 화면을 제자리로 */
function settle(n) { n.classList.remove('leaving'); n.style.top = n.style.left = n.style.width = ''; }
function leaving(from) {
  if (reduced() || !uiOn()) return { el: null };
  const n = $(VIEWS[from]), was = halt(n), b = n.getBoundingClientRect();
  return { el: n, was, top: b.top, left: b.left, w: b.width };
}
function enterView(v, kind, leave, at = 0) {
  const n = $(VIEWS[v]), old = leave.el, pc = !narrow();
  if (reduced()) return;
  if (old) {
    old.classList.add('leaving');
    Object.assign(old.style, { top: leave.top + 'px', left: leave.left - at + 'px', width: leave.w + 'px' });
    const to = pc ? 'none' : kind === 'in' ? 'scale(.97)' : kind === 'out' ? 'translateX(26%)' : kind ? `translateX(${-kind * 22}%)` : 'none';
    const first = at ? { opacity: 1 - Math.min(.35, Math.abs(at) / innerWidth), transform: `translateX(${at}px)` } : leave.was || { opacity: 1, transform: 'none' };
    animate(old, [first, { opacity: 0, transform: to }], { duration: pc ? 130 : kind === 'out' ? 200 : 170, easing: EASE.out, fill: 'forwards' })
      .then(a => { if (a) { settle(old); a.cancel(); } });      // 없으면(null) 도중에 멈춘 것: 멈춘 쪽이 정리함
  }
  if (pc) { animate(n, [leave.back || { opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE.out }); return; }
  const start = kind === 'in' ? 'translateY(22px) scale(.985)' : kind === 'out' ? 'scale(.975)' : kind ? `translateX(${kind * 26}%)` : 'translateY(14px)';
  animate(n, [leave.back || { opacity: 0, transform: start }, { opacity: 1, offset: .55 }, { opacity: 1, transform: 'none' }], { duration: 340, easing: EASE.move });
}
/* 휴대폰: 좌우로 밀어 아래 메뉴 화면(홈 · 음장 · EQ · 설정) 사이를 옮기기.
   옆으로 밀리는 줄(플레이리스트 타일 · 장르 카드 · 칩) · 슬라이더 · 순서 바꾸기 손잡이 위에서는 하지 않음, 화면 가장자리는 안드로이드 뒤로 가기 몸짓 */
const TABS = ['home', 'fx', 'eq', 'set'];
(() => {
  const main = $('main');
  let sw = null;
  const scrollerX = node => {         // 옆으로 밀리는 줄 (플레이리스트 타일 · 장르 카드 · 칩)
    for (let n = node; n && n !== main; n = n.parentElement) {
      if (n.scrollWidth > n.clientWidth + 2) { const ox = getComputedStyle(n).overflowX; if (ox === 'auto' || ox === 'scroll') return n; }
    }
    return null;
  };
  const targetOf = dir => {          // dir: +1 = 다음 화면 (왼쪽으로 밀기), -1 = 이전 화면
    if (NAV.view === 'list') return dir < 0 ? 'back' : 'fx';
    if (NAV.view === 'sub') return dir < 0 ? 'back' : null;
    const i = TABS.indexOf(NAV.view);
    return i < 0 ? null : TABS[i + dir] || null;
  };
  const reset = v => { v.classList.remove('swiping'); v.style.transform = ''; v.style.opacity = ''; };
  const snap = s => {                // 덜 밀었으면 제자리로 (용수철)
    const x = s.shift || 0, o = s.view.style.opacity || 1;
    reset(s.view);
    if (x) animate(s.view, [{ transform: `translateX(${x}px)`, opacity: o }, { transform: 'none', opacity: 1 }], { duration: 320, easing: EASE.spring });
  };
  main.addEventListener('touchstart', e => {
    sw = null;
    if (!narrow() || e.touches.length !== 1 || EDIT.on || DRAG || openModal || openMenuClose || PL.open) return;
    const t = e.touches[0], tg = e.target;
    if (!tg.closest || tg.closest('input, select, textarea, .vs, .knob, .grip, .menu, .topbar')) return;
    if (t.clientX < 20 || t.clientX > innerWidth - 20) return;
    sw = { x: t.clientX, y: t.clientY, t: Date.now(), mode: null, dx: 0, view: $(VIEWS[NAV.view]), sx: scrollerX(tg) };
  }, { passive: true });
  main.addEventListener('touchmove', e => {
    if (!sw || e.touches.length !== 1) return;
    const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (!sw.mode) {
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6) {
        // 옆으로 밀리는 줄 위라면 그 줄이 더 밀릴 수 있을 때는 줄을 밀고, 끝에 닿아 있을 때만 화면을 옮김
        const sx = sw.sx;
        if (sx && (dx < 0 ? sx.scrollLeft < sx.scrollWidth - sx.clientWidth - 2 : sx.scrollLeft > 2)) { sw = null; return; }
        sw.mode = 'h'; halt(sw.view);      // 아직 들어오던 중이어도 바로 손가락을 따라옴
      } else { if (Math.abs(dy) > 12) sw = null; return; }
    }
    sw.dx = dx;
    const can = targetOf(dx < 0 ? 1 : -1);
    const shift = sw.shift = can ? dx * 0.5 : dx * 0.12;     // 더 갈 곳이 없으면 조금만 (끝이라는 느낌)
    const past = !!can && Math.abs(dx) > innerWidth * 0.22;
    if (past !== !!sw.past) { sw.past = past; if (past) haptic('edge'); }     // 놓으면 넘어가는 지점
    moving(200);
    sw.view.classList.add('swiping');
    sw.view.style.transform = `translateX(${shift}px)`;
    sw.view.style.opacity = String(1 - Math.min(0.35, Math.abs(shift) / innerWidth));
  }, { passive: true });
  const end = () => {
    const s = sw; sw = null;
    if (!s || s.mode !== 'h') return;
    const dt = Math.max(1, Date.now() - s.t), dir = s.dx < 0 ? 1 : -1;
    const far = Math.abs(s.dx) > innerWidth * 0.22 || (Math.abs(s.dx) > 40 && Math.abs(s.dx) / dt > 0.45);
    const target = far ? targetOf(dir) : null;
    if (!target) { snap(s); return; }
    const at = s.shift;
    if (target === 'back') back({ motion: dir, at }); else go(target, { motion: dir, at });
    reset(s.view);
  };
  main.addEventListener('touchend', end, { passive: true });
  main.addEventListener('touchcancel', () => { const s = sw; sw = null; if (s && s.mode === 'h') snap(s); }, { passive: true });
})();
function back(opt = {}) {
  if (NAV.stack.length) { go(NAV.stack.pop(), { push: false, ...opt }); return true; }
  if (NAV.view === 'sub') { go('set', opt); return true; }
  if (NAV.view !== 'home') { go('home', { motion: -1, ...opt }); return true; }
  return false;
}
/** 안드로이드에 '뒤로 갈 곳이 있는지' 를 알림: 있으면 앱이 뒤로 가기 몸짓을 받아 미리 보여 주고, 없으면 시스템이 홈으로 나가는 모습을 보여 준다 */
let backWas = null;
function backState() {
  if (!platform.backState) return;
  const v = !!(openModal || openMenuClose || EDIT.on || PL.open || !$('searchBox').hidden || NAV.stack.length || NAV.view !== 'home');
  if (v !== backWas) { backWas = v; platform.backState(v); }
}
function renderTopbar() {
  const v = NAV.view;
  $('btnBack').hidden = !inner(v);
  $('brandM').hidden = v !== 'home';
  $('tbTitle').textContent = v === 'list' ? shown.name : v === 'sub' ? SET_BY[SETV.page].name : v === 'home' ? '' : TITLES[v];
  $('tbActs').hidden = $('btnAdd').hidden = $('btnFind').hidden = !(v === 'home' || v === 'list');
}
let heroBottom = 0;
const mainEl = $('main'), topbarEl = $('topbar');
function onScroll() {
  const y = scroller.scrollTop, v = NAV.view;
  mainEl.classList.toggle('scrolled', y > 6);
  topbarEl.classList.toggle('titled', v === 'list' ? y > heroBottom - 70 : v === 'sub' || v !== 'home' && (!narrow() || y > 40));      // 폰: 큰 제목이 지나가면 위 막대에 작은 제목
}
scroller.addEventListener('scroll', () => { moving(); onScroll(); if (NAV.view === 'list') scheduleRows(false); }, { passive: true });

/* ======================= 화면: 홈 =======================
   플레이리스트 (2줄, 옆으로 밀어 더 보기) → 최근에 들은 곡 6곡 (더보기) → 장르별 곡 */
const HOME = { sig: '', timer: 0, at: 0, touch: 0 };
function homeSoon() { if (!HOME.timer) HOME.timer = setTimeout(homeFlush, 700); }
function homeDirty() { libVer++; homeSoon(); }
function homeFlush() {
  HOME.timer = 0;
  const now = Date.now();
  // 사용자가 홈을 만지는 중이거나, 장르를 천천히 읽는 중이면 다시 그리기를 미룸 (진행 글자는 그 자리에서 바뀜)
  if (NAV.view === 'home' && (now - HOME.touch < 1500 || (GENRE_Q.busy && now - HOME.at < 8000))) { HOME.timer = setTimeout(homeFlush, 1500); return; }
  if (NAV.view === 'home') renderHome();
  markSide(true);
}
['pointerdown', 'wheel', 'scroll', 'touchmove'].forEach(ev => $('viewHome').addEventListener(ev, () => { HOME.touch = Date.now(); }, { capture: true, passive: true }));
scroller.addEventListener('scroll', () => { if (NAV.view === 'home') HOME.touch = Date.now(); }, { passive: true });
function homeSig(lib, groups) {
  const tk = t => t.key + '\u0001' + displayTitle(t) + '\u0001' + t.artist;
  return [
    pls.map(p => [p.id, p.name, p.tracks.length, ...p.tracks.slice(0, 8).map(t => t.key)].join('\u0002')).join('|'),
    recent.slice(0, 6).map(r => { const t = lib.get(r.k); return t ? tk(t) : ''; }).join('|'),
    groups.slice(0, 10).map(g => g.name + ':' + g.tracks.length + ':' + g.tracks.slice(0, 12).map(tk).join('\u0002')).join('|'),
    lib.size, pendingGenres(lib) > 0,
  ].join('#');
}
const pendingGenres = lib => { let n = 0; for (const t of lib.values()) if (t.genre == null) n++; return n; };
function renderHome(force) {
  const box = $('viewHome'), lib = library(), groups = genreGroups(lib);
  const sig = homeSig(lib, groups);
  if (!force && sig === HOME.sig && box.childElementCount) { markPlaying(); return; }
  HOME.sig = sig; HOME.at = Date.now();
  const keepX = new Map([...box.querySelectorAll('[data-x]')].map(n => [n.dataset.x, n.scrollLeft]));
  if (!lib.size) { box.replaceChildren(homeEmpty(), ...(pls.length > 1 ? [shelfPlaylists()] : [])); return; }
  const kids = [genreChips(groups, lib), shelfPlaylists()];
  const rec = [];
  for (const r of recent) { const t = lib.get(r.k); if (t) rec.push(t); if (rec.length >= 6) break; }
  if (rec.length) kids.push(sectionRecent(rec));
  kids.push(...sectionGenres(groups, lib));
  box.replaceChildren(...kids);
  for (const n of box.querySelectorAll('[data-x]')) { const x = keepX.get(n.dataset.x); if (x) n.scrollLeft = x; }
  markPlaying();
  backfillGenres(lib);
}
function shelf(title, body, { sub = '', more = null, arrows = false } = {}) {
  const head = el('div', { class: 'shead' }, el('h2', {}, title, sub ? el('small', {}, sub) : null), el('span', { class: 'sp' }));
  if (arrows) {
    const by = dir => body.scrollBy({ left: dir * body.clientWidth * 0.92, behavior: 'smooth' });
    head.append(el('button', { class: 'ib sm arrow', title: '이전', 'aria-label': '이전', onclick: () => by(-1) }, icon('chevLeft')),
      el('button', { class: 'ib sm arrow', title: '다음', 'aria-label': '다음', onclick: () => by(1) }, icon('chev')));
  }
  if (more) head.append(el('button', { class: 'more', onclick: more[1] }, more[0]));
  return el('section', { class: 'shelf' }, head, body);
}
function genreChips(groups, lib) {
  const row = el('div', { class: 'gchips', 'data-x': 'chips' },
    el('button', { class: 'gchip', onclick: () => showPlaylist(allSongsPl()) }, '모든 곡', el('small', {}, String(lib.size))));
  for (const g of groups) row.append(el('button', { class: 'gchip', onclick: () => showPlaylist(genrePl(g.name)) }, g.name, el('small', {}, String(g.tracks.length))));
  return row;
}
function shelfPlaylists() {
  const grid = el('div', { class: 'pgrid', 'data-x': 'pls', 'data-n': Math.min(pls.length + 1, 9) });       // 몇 개 없으면 한 줄로 (css)
  for (const p of pls) grid.append(plTile(p));
  grid.append(el('button', { class: 'ptile new', onclick: () => createPlaylist() },
    el('span', { class: 'mosaic' }, el('span', { class: 'fb' }, icon('plus'))), el('span', { class: 'nm' }, '새 플레이리스트'), el('span', { class: 'ct' }, '만들기')));
  return shelf('플레이리스트', grid, { more: ['관리', managePlaylists], arrows: true });
}
function plTile(p) {
  const tile = el('div', { class: 'ptile', role: 'button', tabindex: '0', 'data-pl': p.id, title: p.name, onclick: () => showPlaylist(p),
    onkeydown: e => { if (e.key === 'Enter') showPlaylist(p); } },
  mosaic(p.tracks, p.name),
  p.tracks.length ? el('button', { class: 'pplay', title: '재생', 'aria-label': `${p.name} 재생`, onclick: e => { e.stopPropagation(); playIn(p, S.shuffle ? -1 : 0); } }, icon('play')) : null,
  el('span', { class: 'nm' }, p.name), el('span', { class: 'ct' }, `${p.tracks.length}곡`));
  tile.addEventListener('contextmenu', e => { e.preventDefault(); plMenu(pointRect(e.clientX, e.clientY), p); });
  return tile;
}
function sectionRecent(rec) {
  const rows = el('div', { class: 'qgrid' });
  rec.forEach((t, i) => rows.append(songRow(t, () => playIn(recentPl(), i, { exact: t.key }))));
  return shelf('최근에 들은 곡', rows, { more: ['더보기 +', () => showPlaylist(recentPl())] });
}
function songRow(t, onPlay) {
  const r = el('div', { class: 'srow2', role: 'button', tabindex: '0', 'data-song': t.key, title: t.name, onclick: onPlay, onkeydown: e => { if (e.key === 'Enter') onPlay(); } },
    thumbEl(t.key, { lazy: true, extra: el('span', { class: 'nowp' }, icon('vol')) }),
    el('span', { class: 'tx' }, el('span', { class: 't1' }, displayTitle(t)), el('span', { class: 't2' }, subLine(t))),
    el('span', { class: 'd num' }, t.duration ? fmtTime(t.duration) : ''),
    el('button', { class: 'x', title: '곡 메뉴', 'aria-label': '곡 메뉴', onclick: e => { e.stopPropagation(); songMenu(rectOf(e.currentTarget), t, onPlay); } }, icon('more')));
  r.addEventListener('contextmenu', e => { e.preventDefault(); songMenu(pointRect(e.clientX, e.clientY), t, onPlay); });
  return r;
}
function songCard(t, onPlay) {
  const c = el('div', { class: 'scard', role: 'button', tabindex: '0', 'data-song': t.key, title: t.name, onclick: onPlay, onkeydown: e => { if (e.key === 'Enter') onPlay(); } },
    thumbEl(t.key, { lazy: true, extra: el('span', { class: 'nowp' }, icon('vol')) }),
    el('span', { class: 't1' }, displayTitle(t)), el('span', { class: 't2' }, t.artist || '알 수 없는 아티스트'));
  c.addEventListener('contextmenu', e => { e.preventDefault(); songMenu(pointRect(e.clientX, e.clientY), t, onPlay); });
  return c;
}
function sectionGenres(groups, lib) {
  const out = [];
  const pending = pendingGenres(lib);
  const named = groups.filter(g => g.name !== '장르 없음');
  if (!named.length) {
    if (pending) out.push(el('div', { class: 'hint ghint' }, genreHint(lib.size, pending)));
    return out;
  }
  for (const g of groups.slice(0, 10)) {
    const row = el('div', { class: 'cards', 'data-x': 'g:' + g.name });
    g.tracks.slice(0, 12).forEach((t, i) => row.append(songCard(t, () => playIn(genrePl(g.name), i, { exact: t.key }))));
    out.push(shelf(g.name === '장르 없음' ? '장르 정보 없음' : g.name, row, { sub: `${g.tracks.length}곡`, more: ['모두 보기', () => showPlaylist(genrePl(g.name))], arrows: true }));
  }
  if (pending) out.push(el('div', { class: 'hint ghint' }, genreHint(lib.size, pending)));
  return out;
}
const genreHint = (n, pending) => `장르 정보를 읽는 중이에요… (${n - pending}/${n})`;
function homeEmpty() {
  return el('div', { class: 'welcome' },
    el('div', { class: 'big' }, icon('note')),
    el('h2', {}, '울림에 오신 걸 환영해요'),
    el('p', {}, '음악 파일이나 폴더를 추가하면 여기에 플레이리스트, 최근에 들은 곡, 장르별 곡이 나와요.'),
    el('div', { class: 'tools' }, ...toolButtons(target())));
}
/** 홈 · 왼쪽 목록에서 '재생 중' 표시만 바꾸기 (다시 그리지 않음) */
function markPlaying() {
  const t = list[P.index], curKey = t ? t.key : null, plId = t && playPl ? playPl.id : null;
  for (const n of document.querySelectorAll('[data-pl]')) n.classList.toggle('playing', n.dataset.pl === plId);
  for (const n of document.querySelectorAll('[data-song]')) n.classList.toggle('cur', n.dataset.song === curKey);
}
/* 1.1.x 에서 옮겨 온 곡은 장르를 아직 모름 → 쉬는 시간에 한 곡씩 읽기 (화면이 켜져 있을 때만) */
const GENRE_Q = { busy: false, done: new Set() };
function backfillGenres(lib = library()) {
  if (GENRE_Q.busy || document.hidden || isSaving()) return;     // 배터리 절약 중에는 미룸
  let t = null;
  const queued = new Set(metaQ.map(x => x.key));
  for (const x of lib.values()) if (x.genre == null && !GENRE_Q.done.has(x.key) && !queued.has(x.key)) { t = x; break; }
  if (!t) return;
  GENRE_Q.busy = true; GENRE_Q.done.add(t.key);
  const idle = fn => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 60));
  idle(() => readTags(platform.tagSource(t.key), { picture: false }).then(info => applyTagsAll(t.key, info)).catch(() => applyTagsAll(t.key, { genre: '' }))
    .finally(() => {
      GENRE_Q.busy = false; saveList();
      const h = document.querySelector('#viewHome .ghint'), l2 = library(), pend = pendingGenres(l2);
      if (h) h.textContent = pend ? genreHint(l2.size, pend) : '';
      setTimeout(() => backfillGenres(), 40);
    }));
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) backfillGenres(); });
/** 같은 파일을 가리키는 모든 곡에 태그 넣기 (여러 플레이리스트 · 재생 중인 가상 목록) */
function applyTagsAll(key, info) {
  const seen = new Set();
  for (const p of [...pls, playPl, shown]) {
    if (!p || seen.has(p)) continue; seen.add(p);
    for (const t of p.tracks) if (t.key === key) { if (info.title || info.artist || info.genre != null) applyTags(t, info, true); }
  }
  homeDirty();
}
function playIn(pl, i = 0, { shuffle = null, exact = null } = {}) {
  if (!pl || !pl.tracks.length) return;
  if (shuffle != null && shuffle !== S.shuffle) { S.shuffle = shuffle; saveSettings(); renderModes(); }
  playPl = pl; list = pl.tracks; order = []; P.index = -1;
  if (!pl.virtual) P.lastReal = pl;
  if (exact) { const j = list.findIndex(t => t.key === exact); if (j >= 0) i = j; }
  if (i < 0) { if (S.shuffle) { rebuildOrder(); i = order[0]; } else i = 0; }
  playIndex(clamp(i, 0, list.length - 1));
  saveWhere();
}

/* ======================= 화면: 플레이리스트 (긴 목록은 보이는 줄만 그림) ======================= */
const ROW_H = 56;
const vlist = $('vlist'), spacer = $('spacer');
let view = [], query = '', listTop = 0, rowKeys = new Set();
/** 목록 첫 줄이 스크롤 안에서 어디에 있는지 (줄 위치 계산용) */
const offsetIn = node => { let y = 0, n = node; while (n && n !== scroller) { y += n.offsetTop; n = n.offsetParent; } return y; };
function measureList() {
  listTop = offsetIn(vlist);
  const hero = $('plHero');
  heroBottom = offsetIn(hero) + hero.offsetHeight;
}
function refreshView() {
  const L = shown.tracks, q = query.trim().toLowerCase();
  view = [];
  for (let i = 0; i < L.length; i++) {
    const t = L[i];
    if (!q || `${displayTitle(t)} ${t.artist} ${t.album} ${t.name}`.toLowerCase().includes(q)) view.push(i);
  }
  spacer.style.height = view.length * ROW_H + 'px';
  const empty = L.length === 0;
  $('empty').hidden = !empty; vlist.hidden = empty;
  if (empty) { renderEmpty(); clearRows(); }
  if (EDIT.on) renderEditBar();
  renderHero();
  renderPlHead();
  if (NAV.view === 'list') { measureList(); renderRows(); }
  renderNowPlaying();
}
function updateCount() {
  const m = $('plMeta'); if (!m) return;
  const L = shown.tracks, total = L.reduce((s, t) => s + (t.duration || 0), 0);
  m.textContent = L.length ? `${L.length}곡 · ${fmtLong(total)}` + (query.trim() ? ` · 검색 결과 ${view.length}곡` : '') : '곡이 없어요';
}
const fmtLong = s => { const h = Math.floor(s / 3600), m = Math.round(s / 60) % 60; return h ? `${h}시간 ${m}분` : `${Math.max(m, s > 0 ? 1 : 0)}분`; };
let rowsQueued = false, countQueued = false, rowsAll = false;
/** 다음 화면 갱신 때 줄 그리기. all: 곡 정보 · 재생 표시가 바뀌었을 수 있음 (스크롤만 했으면 false → 새로 보이는 줄만) */
function scheduleRows(all = true) {
  if (all) countQueued = rowsAll = true;
  if (rowsQueued) return;
  rowsQueued = true;
  requestAnimationFrame(() => { rowsQueued = false; const a = rowsAll; rowsAll = false; renderRows(a); if (countQueued) { countQueued = false; updateCount(); } });
}
/* 줄 재사용: 스크롤하면 새로 보이는 줄만 채우고, 지나간 줄은 떼지 않고 다시 쓴다
   (1.3.2 까지는 화면이 갱신될 때마다 보이는 스무 줄을 모두 지우고 새로 만들어 긴 목록이 버벅였음) */
const ROWS = { live: new Map(), pool: [], mode: '' };        // live: 보이는 위치 k → 줄, mode: 줄의 생김새 (보통 n · 고르기 e · 순서 못 바꾸는 고르기 r)
function clearRows() { ROWS.live.clear(); ROWS.pool.length = 0; spacer.replaceChildren(); }
function makeRow(mode) {
  const r = { k: -1, i: -1, key: null, cur: '', chk: null };
  const box = mode !== 'n' ? el('span', { class: 'box' }) : null;
  r.ck = box ? el('div', { class: 'ck', role: 'checkbox' }, box) : null; r.box = box;
  r.th = el('span', { class: 'th' }, icon('note'), r.img = el('img', { alt: '', hidden: true }));
  r.t1 = el('div', { class: 't1' }); r.t2 = el('div', { class: 't2' }); r.d = el('div', { class: 'd num' });
  const n = el('div', { class: 'row' }, r.ck, r.th, el('div', { class: 'tx' }, r.t1, r.t2), r.d,
    mode === 'n' ? el('button', { class: 'x', title: '곡 메뉴', 'aria-label': '곡 메뉴', 'data-act': 'more' }, icon('more'))
      : mode === 'e' ? el('div', { class: 'grip', title: '끌어서 순서 바꾸기', 'aria-label': '끌어서 순서 바꾸기' }, icon('grip')) : null);
  n.__r = r;
  return n;
}
function fillRow(n, k, curKey, playing) {
  const r = n.__r, i = view[k], t = shown.tracks[i];
  const isCur = t.key === curKey, sel = EDIT.on && EDIT.sel.has(t), have = EDIT.on && !canPick(t);   // have: 넣을 플레이리스트에 이미 있는 곡
  const cls = 'row' + (isCur ? ' cur' : '') + (isCur && playing ? ' on' : '') + (t.bad ? ' bad' : '') + (sel ? ' sel' : '') + (have ? ' have' : '') + (DRAG && DRAG.from === i ? ' dragging' : '');
  if (n.className !== cls) n.className = cls;
  if (r.k !== k) { r.k = k; n.style.transform = `translateY(${k * ROW_H}px)`; }
  if (r.i !== i) { r.i = i; n.dataset.i = i; }
  const tip = have ? `'${EDIT.target.name}'에 이미 있는 곡` : t.name;
  if (n.title !== tip) n.title = tip;
  setText(r.t1, displayTitle(t));
  setText(r.t2, have ? `이미 '${EDIT.target.name}'에 있어요` : subLine(t));
  setText(r.d, t.duration ? fmtTime(t.duration) : '');
  if (r.key !== t.key) {
    r.key = t.key; r.th.dataset.k = t.key;
    const v = peek(t.key), url = v && v.url, img = el('img', { alt: '', hidden: !url, decoding: 'async' });      // 앞 곡의 그림이 잠깐 남지 않게 새 그림 칸으로
    if (url) img.src = url;
    r.img.replaceWith(img); r.img = img;
    if (v === undefined) { const key = t.key; thumb(key, { cancelable: true }).then(x => { if (x && x.url) fillThumbs(key, x.url); }); }
  }
  const mark = isCur ? (playing ? 'vol' : 'pause') : '';
  if (r.cur !== mark) { r.cur = mark; if (r.now) { r.now.remove(); r.now = null; } if (mark) r.th.append(r.now = el('span', { class: 'nowp' }, icon(mark))); }
  if (r.ck) {
    const on = sel || have, st = (on ? 1 : 0) + (have ? 2 : 0);
    if (r.chk !== st) { r.chk = st; r.ck.setAttribute('aria-checked', String(on)); if (have) r.ck.setAttribute('aria-disabled', 'true'); else r.ck.removeAttribute('aria-disabled'); r.box.replaceChildren(...(on ? [icon('check')] : [])); }
  }
}
function renderRows(all = true) {
  if (NAV.view !== 'list' || vlist.hidden) return;
  const L = shown.tracks, st = scroller.scrollTop - listTop, h = scroller.clientHeight || 800;
  const first = Math.max(0, Math.floor(st / ROW_H) - 6), last = Math.min(view.length, Math.ceil((st + h) / ROW_H) + 6);
  const mode = !EDIT.on ? 'n' : shown.virtual ? 'r' : 'e';
  if (mode !== ROWS.mode) { ROWS.mode = mode; clearRows(); }
  const { live, pool } = ROWS, playing = isPlaying(), cur = list[P.index], curKey = cur ? cur.key : null, keys = new Set();
  for (const [k, n] of live) if (k < first || k >= last) { live.delete(k); pool.push(n); }
  let next = null;                                    // 화면 순서 = 문서 순서 (읽어 주기 프로그램 · 키보드가 순서대로 가게)
  for (let k = last - 1; k >= first; k--) {
    const t = L[view[k]];
    if (!t) continue;
    keys.add(t.key);
    let n = live.get(k);
    if (!n) { n = pool.pop() || makeRow(mode); fillRow(n, k, curKey, playing); if (n.nextSibling !== next || !n.parentNode) spacer.insertBefore(n, next); live.set(k, n); }
    else if (all) fillRow(n, k, curKey, playing);
    next = n;
  }
  for (const n of pool) if (n.parentNode) n.remove();
  if (pool.length > 40) pool.length = 40;
  const gone = [];
  for (const k of rowKeys) if (!keys.has(k)) gone.push(k);
  if (gone.length) forgetPending(gone);              // 빨리 넘겨 지나간 줄의 그림은 만들지 않음
  rowKeys = keys;
}
function scrollToCurrent() {
  if (NAV.view !== 'list' || !(shown === playPl || (shown.virtual && playPl.virtual && shown.id === playPl.id))) return;
  const cur = list[P.index]; if (!cur) return;
  const k = view.findIndex(i => shown.tracks[i] && shown.tracks[i].key === cur.key);
  if (k < 0 || vlist.hidden) return;
  const y = listTop + k * ROW_H, top = scroller.scrollTop, h = scroller.clientHeight - 200;
  if (y < top + 60 || y + ROW_H > top + h) scroller.scrollTop = Math.max(0, y - h / 2);
}
// 길게 누르기(터치)와 오른쪽 클릭(마우스)을 가르려고 마지막 누름의 종류를 기억 (contextmenu 에 pointerType 이 없는 WebView 대비).
// pressAt: 길게 누른 그 손가락을 뗄 때 클릭이 따라오면 무시 (방금 고른 곡이 바로 풀리지 않게)
let lastPtr = 'mouse', downAt = 0, pressAt = -1;
spacer.addEventListener('pointerdown', e => { lastPtr = e.pointerType || 'mouse'; downAt = e.timeStamp; }, { passive: true });
spacer.addEventListener('click', e => {
  if (pressAt === downAt) { pressAt = -1; return; }
  const r = e.target.closest('.row'); if (!r) return;
  const i = +r.dataset.i;
  if (EDIT.on) { if (!e.target.closest('.grip')) toggleSel(i, { range: e.shiftKey }); return; }
  const more = e.target.closest('[data-act=more]');
  if (more) { trackMenu(rectOf(more), i); return; }
  if (e.ctrlKey || e.metaKey || e.shiftKey) { enterEdit(shown.tracks[i]); return; }    // PC: Ctrl · Shift + 클릭 → 여러 곡 고르기 시작
  playFromShown(i);
});
// 오른쪽 클릭 → 곡 메뉴 (고르는 중이면 고른 곡 메뉴) · 휴대폰에서 길게 누르기 → 여러 곡 고르기
spacer.addEventListener('contextmenu', e => {
  const r = e.target.closest('.row'); if (!r) return;
  e.preventDefault();
  const i = +r.dataset.i, t = shown.tracks[i];
  if (!t || DRAG || e.target.closest('.grip')) return;
  if ((e.pointerType || lastPtr) === 'touch') {
    haptic(); pressAt = downAt;
    if (EDIT.on) toggleSel(i); else enterEdit(t);
    return;
  }
  if (!EDIT.on) { trackMenu(pointRect(e.clientX, e.clientY), i); return; }
  if (!EDIT.sel.has(t) && canPick(t)) { EDIT.sel.add(t); EDIT.anchor = t; renderEditBar(); renderRows(); }
  selMenu(pointRect(e.clientX, e.clientY));
});
new ResizeObserver(() => { if (NAV.view === 'list') { measureList(); scheduleRows(); } }).observe(scroller);

/** 화면의 플레이리스트에서 i 번째 곡 재생 (재생 목록이 다르면 이 플레이리스트로 옮겨 감) */
function playFromShown(i) { adoptShown(); playIndex(i); }
function adoptShown() {
  if (shown === playPl) return;
  playPl = shown; list = shown.tracks; order = []; P.index = -1;
  if (!shown.virtual) P.lastReal = shown;
  saveWhere();
}
/** 음악을 넣을 플레이리스트: 보고 있는 플레이리스트, 아니면 마지막으로 본 · 재생한 플레이리스트 */
function target() {
  if (NAV.view === 'list' && !shown.virtual) return shown;
  return P.lastReal && pls.includes(P.lastReal) ? P.lastReal : pls[0];
}
function addItems(items, { play: playNow = false, to = null, open = false } = {}) {
  if (!items || !items.length) return;
  const pl = to && pls.includes(to) ? to : target();
  const L = pl.tracks;
  const have = new Set(L.map(t => t.key)), add = [];
  for (const it of items) { if (!it || !it.key || have.has(it.key)) continue; have.add(it.key); add.push(mkTrack(it)); }
  if (!add.length) {
    toast(`'${pl.name}'에 이미 있는 곡이에요`);
    if (playNow) { const i = L.findIndex(t => t.key === items[0].key); if (i >= 0) playIn(pl, i); }
    return;
  }
  const start = L.length, wasEmpty = start === 0;
  L.push(...add); if (pl === playPl) order = [];
  if (pl === shown) refreshView();
  saveList(); queueMeta(add);
  toast(`'${pl.name}'에 ${add.length}곡을 추가했어요`);
  if (open && !(NAV.view === 'list' && shown === pl)) showPlaylist(pl);
  if (playNow || (wasEmpty && P.index < 0 && !isPlaying())) playIn(pl, start);
}
/** 화면의 플레이리스트에서 곡 빼기 (번호 여러 개) */
function removeTracks(idxs) {
  if (DRAG) DRAG.cancel();
  if (shown.virtual) return;
  const L = shown.tracks, here = shown === playPl;
  const set = new Set(idxs.filter(i => i >= 0 && i < L.length));
  if (!set.size) return;
  const cur = here ? L[P.index] : null, wasCur = here && set.has(P.index), wasPlaying = isPlaying();
  const removed = L.filter((_, i) => set.has(i));
  // 지금 곡을 뺐으면 그 뒤에 남는 첫 곡으로 (= 지금 곡 앞에 남는 곡 수)
  let nextAt = 0;
  if (wasCur) for (let i = 0; i < P.index; i++) if (!set.has(i)) nextAt++;
  const keep = L.filter((_, i) => !set.has(i));
  L.length = 0; L.push(...keep);            // 배열은 그대로 (list 와 같은 배열일 수 있음)
  removed.forEach(t => { t.removed = true; EDIT.sel.delete(t); });
  releaseUnused(removed.map(t => t.key));
  if (here) {
    order = [];
    if (wasCur) {
      endCrossfade(); selfPause(); engine.unload(engine.deck); engine.unload(engine.other); P.index = -1;
      if (L.length && wasPlaying) playIndex(Math.min(nextAt, L.length - 1));
      else { onTrackChange(); onPlayState(); }
    } else if (cur) P.index = L.indexOf(cur);
  }
  if (EDIT.on && !L.length) exitEdit();
  refreshView(); saveList();
}
function removeTrack(i) { removeTracks([i]); }
async function clearList() {
  const L = shown.tracks;
  if (!L.length || shown.virtual) return;
  const ok = await dialog({ title: `'${shown.name}'을(를) 비울까요?`, text: `${L.length}곡이 목록에서 빠져요. 음악 파일은 지워지지 않아요.`, okText: '비우기' });
  if (!ok) return;
  removeTracks(L.map((_, i) => i));
}
function sortList(kind) {
  if (DRAG) DRAG.cancel();
  if (shown.virtual) return;
  const L = shown.tracks, here = shown === playPl, cur = here ? L[P.index] : null;
  const key = t => kind === 'artist' ? `${t.artist}\u0000${t.album}\u0000${displayTitle(t)}` : kind === 'name' ? t.name : displayTitle(t);
  if (kind === 'random') { for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; } }
  else { const ks = new Map(L.map(t => [t, key(t)])); L.sort((a, b) => KO.compare(ks.get(a), ks.get(b))); }
  if (here) { P.index = cur ? L.indexOf(cur) : -1; order = []; }
  refreshView(); saveList(); scrollToCurrent();
}
/** 화면의 플레이리스트 안에서 from 번째 곡을 to 자리로 */
function moveTrack(from, to) {
  const L = shown.tracks;
  if (shown.virtual || from === to || from < 0 || from >= L.length || to < 0 || to >= L.length) return;
  const here = shown === playPl, cur = here ? L[P.index] : null;
  const [t] = L.splice(from, 1); L.splice(to, 0, t);
  if (here) { P.index = cur ? L.indexOf(cur) : -1; order = []; }
  refreshView(); saveList();
}

async function pickFiles(to = null) { try { addItems(await platform.pickFiles(), { to, open: true }); } catch (e) { toast(errMsg(e, '파일을 열지 못했어요')); } }
async function pickFolder(to = null) {
  try { const items = await platform.pickFolder(); if (items && !items.length) toast('폴더에서 음악 파일을 찾지 못했어요'); addItems(items, { to, open: true }); }
  catch (e) { toast(errMsg(e, '폴더를 열지 못했어요')); }
}
async function scanLibrary(to = null) {
  toast('음악을 찾는 중이에요…');
  try { const items = await platform.scanLibrary(); if (!items.length) toast('음악 파일을 찾지 못했어요'); else addItems(items, { to, open: true }); }
  catch (e) { toast(errMsg(e, '음악을 불러오지 못했어요')); }
}
const errMsg = (e, d) => (e && e.message && /[가-힣]/.test(e.message)) ? e.message : d;

function toolButtons(to = null) {
  return [
    el('button', { class: 'btn', onclick: () => pickFiles(to) }, icon('file'), '파일 추가'),
    el('button', { class: 'btn', onclick: () => pickFolder(to) }, icon('folder'), '폴더 추가'),
    platform.canScan ? el('button', { class: 'btn', onclick: () => scanLibrary(to) }, icon('note'), platform.scanLabel + ' 불러오기') : null,
  ].filter(Boolean);
}
/** 음악 추가 메뉴 (위 막대의 + · 플레이리스트의 +). create: 새 플레이리스트 만들기 · 파일/폴더를 골라 새 플레이리스트로,
    pick: 다른 목록에 있는 곡을 골라 넣기 */
function addMenu(anchor, to, { create = false, pick = false } = {}) {
  const here = NAV.view === 'list' && shown === to;
  openMenu(anchor, [
    ['file', '파일 추가', () => pickFiles(to), here ? '' : `→ ${to.name}`],
    ['folder', '폴더 추가', () => pickFolder(to)],
    platform.canScan && ['note', platform.scanLabel + ' 불러오기', () => scanLibrary(to)],
    pick && othersFor(to) && ['checkbox', '모든 곡에서 골라 넣기', () => pickInto(to)],
    create && null,
    create && ['listNew', '새 플레이리스트 만들기', () => createPlaylist()],
    create && ['file', '파일을 골라 새 플레이리스트로', () => pickToNew('files')],
    create && ['folder', '폴더를 골라 새 플레이리스트로', () => pickToNew('folder')],
  ]);
}
/** p 에 아직 없는 곡이 다른 플레이리스트에 있는지 ('모든 곡에서 골라 넣기'를 보일지) */
function othersFor(p) {
  const have = new Set(p.tracks.map(t => t.key));
  return pls.some(q => q !== p && q.tracks.some(t => !have.has(t.key)));
}
function toggleSearch(open) {
  if (NAV.view !== 'list') { showPlaylist(allSongsPl()); open = true; }
  const box = $('searchBox');
  const want = open != null ? open : box.hidden;
  box.hidden = !want;
  if (want) { $('searchInput').focus(); measureList(); scroller.scrollTop = Math.max(scroller.scrollTop, Math.max(0, listTop - 130)); }
  else { if (DRAG) DRAG.cancel(); query = ''; $('searchInput').value = ''; refreshView(); }
  backState();
}
function renderEmpty() {
  $('empty').replaceChildren(
    el('div', { class: 'big' }, icon('note')),
    el('b', {}, shown.virtual ? '아직 곡이 없어요' : `'${shown.name}'이(가) 비어 있어요`),
    shown.virtual ? el('div', {}, shown.kind === 'recent' ? '곡을 들으면 여기에 나와요' : '음악을 추가하면 여기에 나와요')
      : el('div', {}, platform.name === 'electron' ? '음악 파일이나 폴더를 추가하거나 창에 끌어다 놓으세요' : '음악 파일이나 폴더를 추가하세요'),
    shown.virtual ? null : el('div', { class: 'tools' }, ...toolButtons(shown),
      othersFor(shown) ? el('button', { class: 'btn', onclick: () => pickInto(shown) }, icon('checkbox'), '모든 곡에서 골라 넣기') : null));
}

/* ======================= 플레이리스트 화면 머리 · 만들기 · 관리 ======================= */
const rectOf = node => { const r = node.getBoundingClientRect(); return { getBoundingClientRect: () => r }; };
const pointRect = (x, y) => ({ getBoundingClientRect: () => ({ left: x, right: x, top: y, bottom: y, width: 0, height: 0 }) });
function renderHero() {
  const p = shown, L = p.tracks, box = $('plHero');
  const sig = [p.id, p.name, p.virtual ? 'v' : '', L.length ? 1 : 0, ...L.slice(0, 8).map(t => t.key)].join('\u0001');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    const kind = p.virtual ? (p.kind === 'genre' ? '장르' : KIND_LABEL[p.kind] || '목록') : '플레이리스트';
    box.replaceChildren(
      mosaic(L, p.name, 'big'),
      el('div', { class: 'hinfo' },
        el('div', { class: 'kind' }, kind),
        el('h1', { class: 'hname' }, p.name),
        el('div', { class: 'hmeta', id: 'plMeta' }),
        el('div', { class: 'hacts' },
          el('button', { class: 'btn primary pill', id: 'plPlay', disabled: !L.length, onclick: () => playIn(p, 0, { shuffle: false }) }, icon('play'), '재생'),
          el('button', { class: 'btn pill', id: 'plShuffle', disabled: !L.length, onclick: () => playIn(p, -1, { shuffle: true }) }, icon('shuffle'), '셔플'),
          p.virtual ? null : el('button', { class: 'ib', id: 'plAdd', title: '음악 추가', 'aria-label': '음악 추가', onclick: e => addMenu(rectOf(e.currentTarget), p, { pick: true }) }, icon('plus')),
          el('button', { class: 'ib', id: 'plSelect', title: '여러 곡 선택', 'aria-label': '여러 곡 선택', disabled: !L.length, onclick: () => (EDIT.on ? exitEdit() : enterEdit()) }, icon('checkbox')),
          el('button', { class: 'ib', id: 'plMenu', title: '더보기', 'aria-label': '플레이리스트 메뉴', onclick: e => listMenu(rectOf(e.currentTarget)) }, icon('more')))));
  }
  const sb = $('plSelect');
  if (sb) { sb.classList.toggle('on', EDIT.on); sb.setAttribute('aria-pressed', EDIT.on ? 'true' : 'false'); }
  updateCount();
}
function renderPlHead() {
  if (NAV.view === 'list') $('tbTitle').textContent = shown.name;
  // 다른 목록에서 재생 중이면 한 줄로 알려 주고 바로 갈 수 있게
  const away = P.index >= 0 && shown !== playPl && !(shown.virtual && playPl.virtual && shown.id === playPl.id);
  const bar = $('plNow');
  bar.hidden = !away;
  if (away) bar.replaceChildren(icon('vol'), el('span', {}, `'${playPl.name}'에서 재생 중`),
    playPl.virtual && !playPl.kind ? null : el('button', { class: 'link', onclick: () => showPlaylist(playPl) }, '그 목록 보기'));
}
function listMenu(anchor) {
  const p = shown, has = p.tracks.length > 0;
  if (p.virtual) {
    openMenu(anchor, [
      has && ['checkbox', '여러 곡 선택', () => enterEdit()],
      has && ['search', '이 목록에서 찾기', () => toggleSearch(true)],
      has && null,
      has && ['listAdd', '새 플레이리스트로 저장', () => saveAsPlaylist(p)],
      has && ['listAdd', '다른 플레이리스트에 모두 넣기…', () => addToPlaylistMenu(anchor, p.tracks)],
      null,
      ['list', '플레이리스트 관리', managePlaylists],
    ]);
    return;
  }
  openMenu(anchor, [
    has && ['checkbox', '여러 곡 선택 · 순서 바꾸기', () => enterEdit()],
    has && ['sort', '정렬…', () => openMenu(anchor, [
      ['sort', '제목 순', () => sortList('title')],
      ['sort', '아티스트 순', () => sortList('artist')],
      ['sort', '파일 이름 순', () => sortList('name')],
      ['shuffle', '무작위로 섞기', () => sortList('random')],
    ])],
    has && ['search', '이 목록에서 찾기', () => toggleSearch(true)],
    null,
    ['edit', '이름 바꾸기', () => renamePlaylist(p)],
    ['copy', '복사해서 새 플레이리스트로', () => duplicatePlaylist(p, { show: true })],
    !!platform.savePlaylist && has && ['export', 'M3U 파일로 내보내기', () => exportPlaylist(p)],
    ['list', '플레이리스트 관리', managePlaylists],
    null,
    has && ['trash', '목록 비우기', clearList],
    pls.length > 1 && ['trash', '이 플레이리스트 삭제', () => deletePlaylist(p)],
  ]);
}
/** 홈 타일 · 왼쪽 목록에서 오른쪽 클릭 */
function plMenu(anchor, p) {
  openMenu(anchor, [
    p.tracks.length && ['play', '재생', () => playIn(p, 0, { shuffle: false })],
    p.tracks.length && ['shuffle', '셔플 재생', () => playIn(p, -1, { shuffle: true })],
    null,
    ['edit', '이름 바꾸기', () => renamePlaylist(p)],
    ['copy', '복사', () => duplicatePlaylist(p)],
    !!platform.savePlaylist && p.tracks.length && ['export', 'M3U 파일로 내보내기', () => exportPlaylist(p)],
    pls.length > 1 && ['trash', '삭제', () => deletePlaylist(p)],
  ]);
}
function uniqueName(base, except = null) {
  base = String(base || '').replace(/\s+/g, ' ').trim().slice(0, 40) || '새 플레이리스트';
  const taken = new Set(pls.filter(p => p !== except).map(p => p.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
}
/** 플레이리스트 화면에 보일 목록 바꾸기 (재생 중인 곡은 그대로) */
function setShown(pl) {
  if (!pl || pl === shown) return;
  if (EDIT.on) exitEdit(false);
  shown = pl;
  query = ''; $('searchInput').value = ''; $('searchBox').hidden = true;
  if (!pl.virtual) P.lastReal = pl;
  queueMeta(pl.tracks.filter(t => !t.tagged));
  saveWhere();
}
function showPlaylist(pl) {
  if (!pl) return;
  if (PL.open) closePlayer();
  const same = NAV.view === 'list' && shown === pl;
  go('list', { pl, push: NAV.view !== 'list' });
  if (!same) { scroller.scrollTop = 0; onScroll(); scheduleRows(); }
  scrollToCurrent();
}
async function createPlaylist({ show = true, name = null } = {}) {
  const n = name || await dialog({ title: '새 플레이리스트', text: '이름을 정해 주세요.', input: uniqueName('새 플레이리스트'), okText: '만들기', maxLength: 40 });
  if (!n) return null;
  const p = mkPl(uniqueName(n));
  pls.push(p); saveList();
  if (show) { showPlaylist(p); toast(`'${p.name}'을(를) 만들었어요 — 음악을 추가하거나 다른 목록에서 곡을 넣어 보세요`); }
  return p;
}
async function renamePlaylist(p) {
  const n = await dialog({ title: '이름 바꾸기', input: p.name, okText: '바꾸기', maxLength: 40 });
  if (!n || n === p.name) return;
  p.name = uniqueName(n, p); saveList(); if (p === shown) { renderHero(); renderPlHead(); renderTopbar(); } if (MGR.render) MGR.render();
  if (p === shown && !p.tracks.length) renderEmpty();
  renderNowPlaying();
}
function duplicatePlaylist(p, { show = false } = {}) {
  const c = mkPl(uniqueName(`${p.name} 복사본`), p.tracks.map(t => mkTrack(t)));
  pls.splice(pls.indexOf(p) + 1, 0, c); saveList();
  toast(`'${c.name}'을(를) 만들었어요`);
  if (show) showPlaylist(c); else if (MGR.render) MGR.render();
  return c;
}
/** 최근에 들은 곡 · 장르 · 모든 곡 → 진짜 플레이리스트로 */
function saveAsPlaylist(v) {
  const c = mkPl(uniqueName(v.name), v.tracks.map(t => mkTrack(t)));
  pls.push(c); saveList();
  toast(`'${c.name}' 플레이리스트로 저장했어요`);
  showPlaylist(c);
  return c;
}
async function deletePlaylist(p) {
  if (pls.length <= 1) { toast('플레이리스트는 하나 이상 있어야 해요. 대신 목록 비우기를 써 주세요'); return; }
  const ok = await dialog({ title: `'${p.name}'을(를) 지울까요?`, text: `${p.tracks.length}곡이 든 플레이리스트예요. 음악 파일은 지워지지 않아요.`, okText: '지우기' });
  if (!ok || !pls.includes(p)) return;
  const i = pls.indexOf(p);
  pls.splice(i, 1);
  if (P.lastReal === p) P.lastReal = null;
  if (p === playPl) {          // 재생하던 목록이면 멈추고 다른 목록으로
    endCrossfade(); selfPause(); engine.unload(engine.deck); engine.unload(engine.other); P.index = -1;
    playPl = shown !== p ? shown : pls[Math.min(i, pls.length - 1)];
    list = playPl.tracks; order = [];
    onTrackChange(); onPlayState();
  }
  p.tracks.forEach(t => { t.removed = true; });
  releaseUnused(p.tracks.map(t => t.key));
  if (p === shown || p === EDIT.target) { if (EDIT.on) exitEdit(false); }
  if (p === shown) { shown = pls[Math.min(i, pls.length - 1)]; if (NAV.view === 'list') back(); }
  else if (NAV.view === 'list') refreshView();
  saveList(); if (MGR.render) MGR.render();
  toast(`'${p.name}'을(를) 지웠어요`);
}
/** 받침에 맞는 조사: josa('출퇴근', '으로', '로') → '으로' ('으로'는 ㄹ 받침이면 '로'). 한글 · 숫자로 끝나지 않으면 '을(를)' · '(으)로' */
function josa(word, a, b) {
  const c = String(word || '').trim().slice(-1), k = c.charCodeAt(0) - 0xAC00;
  let jong;
  if (k >= 0 && k <= 11171) jong = k % 28;
  else if (/[0-9]/.test(c)) jong = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0][+c];      // 영 일 이 삼 사 오 육 칠 팔 구
  else return a === '으로' ? '(으)로' : `${a}(${b})`;
  if (a === '으로') return jong && jong !== 8 ? '으로' : '로';
  return jong ? a : b;
}
/** 알림의 '보기' 단추: 그 플레이리스트를 보고 있지 않을 때만 */
const viewLink = p => (NAV.view === 'list' && shown === p ? null : { label: '보기', fn: () => { if (pls.includes(p)) showPlaylist(p); } });
/** 곡들을 다른 플레이리스트에 복사해 넣기 (이미 있는 곡은 건너뜀) */
function addTracksTo(pl, tracks, { link = true } = {}) {
  const have = new Set(pl.tracks.map(t => t.key));
  const add = [];
  for (const t of tracks) if (t && !t.removed && !have.has(t.key)) { have.add(t.key); add.push(mkTrack(t)); }
  if (!add.length) { toast(`'${pl.name}'에 이미 있는 곡이에요`); return 0; }
  const skip = tracks.filter(t => t && !t.removed).length - add.length;
  pl.tracks.push(...add); if (pl === playPl) order = [];
  saveList(); if (pl === shown && NAV.view === 'list') refreshView(); if (MGR.render) MGR.render();
  toast(`'${pl.name}'에 ${add.length}곡을 넣었어요` + (skip > 0 ? ` · ${skip}곡은 이미 있었어요` : ''), link ? viewLink(pl) : null);
  return add.length;
}
/** 넣을 플레이리스트 고르기. done: 고르기 막대에서 열었으면 넣은 뒤 고르기를 끝냄 */
function addToPlaylistMenu(anchor, tracks, exclude = null, { done = false } = {}) {
  const items = pls.filter(p => p !== exclude).map(p => ['list', p.name, () => { addTracksTo(p, tracks); if (done && EDIT.on) exitEdit(false); }, `${p.tracks.length}곡`]);
  if (items.length) items.push(null);
  items.push(['listNew', '새 플레이리스트 만들어 넣기', () => newPlaylistFrom(tracks, { hint: shown.virtual && shown.kind === 'genre' ? shown.name : '' })]);
  openMenu(anchor, items);
}
/** 고른 곡으로 새 플레이리스트 만들기 (move: 원래 목록에서 옮겨 옴). 이름은 앨범 · 아티스트가 모두 같으면 그 이름을 먼저 권함 */
async function newPlaylistFrom(tracks, { move = false, src = shown, hint = '' } = {}) {
  tracks = tracks.filter(t => t && !t.removed);
  if (!tracks.length) return null;
  const name = await dialog({ title: move ? '새 플레이리스트로 이동' : '새 플레이리스트', text: `고른 ${tracks.length}곡을 ${move ? '옮겨' : '넣어'} 만들어요. 이름을 정해 주세요.`,
    input: uniqueName(suggestName(tracks, hint)), okText: '만들기', maxLength: 40 });
  if (!name) return null;
  if (move && (src.virtual || !pls.includes(src))) return null;
  const p = mkPl(uniqueName(name));
  pls.push(p);
  if (move) { moveTracksTo(p, tracks, src, { made: true }); return p; }
  const seen = new Set();
  for (const t of tracks) if (!seen.has(t.key)) { seen.add(t.key); p.tracks.push(mkTrack(t)); }
  if (EDIT.on) exitEdit(false);
  saveList(); if (MGR.render) MGR.render();
  toast(`'${p.name}'${josa(p.name, '을', '를')} 만들고 ${p.tracks.length}곡을 넣었어요`, viewLink(p));
  return p;
}
/** 새 플레이리스트 이름 권하기: 여러 곡의 앨범이나 아티스트가 모두 같으면 그 이름, 아니면 hint (장르 등) */
function suggestName(tracks, hint = '') {
  const same = f => { const v = String(tracks[0][f] || '').trim(); return v && tracks.every(t => String(t[f] || '').trim() === v) ? v : ''; };
  return (tracks.length > 1 && (same('album') || same('artist'))) || hint || '새 플레이리스트';
}
/** 곡을 다른 플레이리스트로 이동: 곡 객체째 옮기고 원래 목록에서는 뺌 (이미 있는 곡은 하나만 남김).
    지금 듣는 곡이 함께 옮겨 가면 끊지 않고, 재생 목록도 그 플레이리스트로 바뀌어 이어서 재생 */
function moveTracksTo(dst, tracks, src = shown, { made = false } = {}) {
  if (!dst || !src || dst === src || dst.virtual || src.virtual || !pls.includes(dst) || !pls.includes(src)) return 0;
  if (DRAG) DRAG.cancel();
  const A = src.tracks, B = dst.tracks, want = new Set(tracks), mv = A.filter(t => want.has(t));
  if (!mv.length) return 0;
  const cur = playPl === src && P.index >= 0 ? list[P.index] : null, follow = !!cur && want.has(cur);
  const at = new Map(B.map((t, i) => [t.key, i]));
  let dup = 0;
  for (const t of mv) {
    const j = at.get(t.key);
    if (j == null) { at.set(t.key, B.length); B.push(t); continue; }
    dup++;
    if (t === cur) { B[j].removed = true; B[j] = t; }      // 이미 있던 곡이 지금 듣는 곡: 그 자리를 이 곡으로 (재생이 끊기지 않게)
    else t.removed = true;
  }
  const gone = new Set(mv), keep = A.filter(t => !gone.has(t));
  A.length = 0; A.push(...keep);                          // 배열은 그대로 (list 와 같은 배열일 수 있음)
  if (playPl === src || playPl === dst) order = [];
  if (follow) { playPl = dst; list = B; P.index = B.indexOf(cur); P.lastReal = dst; }
  else if (cur) P.index = A.indexOf(cur);
  if (EDIT.on) exitEdit(false);
  saveList(); if (MGR.render) MGR.render();
  if (NAV.view === 'list' && (shown === src || shown === dst)) refreshView();
  if (follow) { renderNowPlaying(); renderPlHead(); markPlaying(); if (PL.open && PL.tab === 'queue') renderQueue(); }
  toast((made ? `'${dst.name}'${josa(dst.name, '을', '를')} 만들고 ${mv.length}곡을 이동했어요` : `'${dst.name}'${josa(dst.name, '으로', '로')} ${mv.length}곡을 이동했어요`)
    + (dup ? ` · ${dup}곡은 이미 있었어요` : ''), viewLink(dst));
  return mv.length;
}
/** 옮길 플레이리스트 고르기 */
function moveMenu(anchor, tracks, src = shown) {
  if (src.virtual) return;
  const items = pls.filter(p => p !== src).map(p => ['list', p.name, () => moveTracksTo(p, tracks, src), `${p.tracks.length}곡`]);
  if (items.length) items.push(null);
  items.push(['listNew', '새 플레이리스트 만들어 이동', () => newPlaylistFrom(tracks, { move: true, src })]);
  openMenu(anchor, items);
}
function trackMenu(anchor, i) {
  const t = shown.tracks[i]; if (!t) return;
  const ro = !!shown.virtual;
  openMenu(anchor, [
    ['play', '재생', () => { const j = shown.tracks.indexOf(t); if (j >= 0) playFromShown(j); }],
    ['listAdd', '다른 플레이리스트에 넣기…', () => addToPlaylistMenu(anchor, [t], ro ? null : shown)],
    !ro && ['listMove', '다른 플레이리스트로 이동…', () => moveMenu(anchor, [t])],
    ['checkbox', '여러 곡 선택', () => enterEdit(t)],
    !ro && null,
    !ro && ['trash', '이 목록에서 빼기', () => { const j = shown.tracks.indexOf(t); if (j >= 0) removeTracks([j]); }],
  ]);
}
/** 홈의 곡 (최근 · 장르) 메뉴 */
function songMenu(anchor, t, onPlay) {
  openMenu(anchor, [
    ['play', '재생', onPlay],
    ['listAdd', '플레이리스트에 넣기…', () => addToPlaylistMenu(anchor, [t])],
  ]);
}
/* 관리 창: 이름 바꾸기 · 복사 · 순서 · 내보내기 · 지우기 · 가져오기 */
const MGR = { render: null };
function managePlaylists() {
  if (openMenuClose) openMenuClose();
  const rows = el('div', { class: 'plrows' });
  const close = () => { modalOut(m); setModal(null); MGR.render = null; };
  const ib = (ic, title, fn, extra = {}) => el('button', { class: 'ib', title, 'aria-label': title, onclick: fn, ...extra }, icon(ic));
  MGR.render = () => {
    rows.replaceChildren(...pls.map((p, i) => el('div', { class: 'plrow' + (p === shown && NAV.view === 'list' ? ' cur' : '') },
      el('button', { class: 'open', onclick: () => { close(); showPlaylist(p); } },
        el('span', { class: 'nm' }, p.name),
        el('small', {}, [`${p.tracks.length}곡`, p.tracks.length ? fmtLong(p.tracks.reduce((s, t) => s + (t.duration || 0), 0)) : '', p === playPl && P.index >= 0 ? '재생 중' : ''].filter(Boolean).join(' · '))),
      ib('up', '위로', () => { if (i > 0) { pls.splice(i - 1, 0, pls.splice(i, 1)[0]); saveList(); MGR.render(); } }, { disabled: i === 0 }),
      ib('edit', '이름 바꾸기', () => renamePlaylist(p)),
      ib('copy', '복사', () => duplicatePlaylist(p)),
      platform.savePlaylist ? ib('export', 'M3U 파일로 내보내기', () => exportPlaylist(p), { disabled: !p.tracks.length }) : null,
      ib('trash', '지우기', () => deletePlaylist(p), { disabled: pls.length <= 1 }))));
  };
  MGR.render();
  const m = el('div', { class: 'modal', onclick: e => { if (e.target === m) close(); } },
    el('div', { class: 'dialog plmgr', role: 'dialog', 'aria-modal': 'true' },
      el('h3', {}, '플레이리스트'),
      rows,
      el('div', { class: 'acts' },
        platform.openPlaylists ? el('button', { class: 'btn', onclick: importPlaylists }, icon('import'), 'M3U 가져오기') : null,
        el('span', { class: 'sp' }),
        el('button', { class: 'btn', onclick: async () => { const p = await createPlaylist({ show: false }); if (p) MGR.render && MGR.render(); } }, icon('plus'), '새로 만들기'),
        el('button', { class: 'btn primary', onclick: close }, '닫기'))));
  modalIn(m); setModal(close);
  setTimeout(() => m.querySelector('.primary').focus(), 30);
}
/* M3U (PC) */
function toM3U(p) {
  const lines = ['#EXTM3U', `#PLAYLIST:${p.name}`];
  for (const t of p.tracks) {
    lines.push(`#EXTINF:${t.duration > 0 ? Math.round(t.duration) : -1},${[t.artist, displayTitle(t)].filter(Boolean).join(' - ')}`);
    lines.push(t.key);
  }
  return lines.join('\r\n') + '\r\n';
}
async function exportPlaylist(p) {
  try { const f = await platform.savePlaylist(p.name, toM3U(p)); if (f) toast(`'${p.name}'을(를) 내보냈어요`); }
  catch (e) { toast('파일로 내보내지 못했어요'); }
}
async function importPlaylists() {
  let res;
  try { res = await platform.openPlaylists(); } catch (e) { toast('플레이리스트 파일을 열지 못했어요'); return; }
  const lists = Array.isArray(res) ? res : (res && res.lists) || [], failed = (res && res.failed) || 0;
  if (!lists.length) { if (failed) toast(failed > 1 ? `플레이리스트 파일 ${failed}개를 읽지 못했어요` : '플레이리스트 파일을 읽지 못했어요'); return; }
  let last = null, songs = 0, miss = 0;
  for (const r of lists) {
    const p = mkPl(uniqueName(r.name || '가져온 플레이리스트'), r.paths.map(k => mkTrack({ key: k, name: k.split(/[\\/]/).pop() })));
    pls.push(p); last = p;
    songs += r.paths.length; miss += r.missing || 0;
  }
  toast((lists.length > 1 ? `플레이리스트 ${lists.length}개, ${songs}곡을 가져왔어요` : `'${last.name}' — ${songs}곡을 가져왔어요`)
    + (miss > 0 ? ` (${miss}곡은 파일을 찾지 못했어요)` : '') + (failed ? ` · 읽지 못한 파일 ${failed}개` : ''));
  saveList();
  if (MGR.render) MGR.render();
  if (last) { queueMeta(last.tracks); showPlaylist(last); }
}

/* ======================= 왼쪽 메뉴 (PC): 플레이리스트 목록 ======================= */
let sideSig = '';
function markSide(rebuild) {
  const box = $('sidePls');
  const sig = pls.map(p => [p.id, p.name, p.tracks.length, ...p.tracks.slice(0, 6).map(t => t.key)].join('\u0002')).join('|');
  if (rebuild !== false && (sig !== sideSig || !box.childElementCount)) {
    sideSig = sig;
    box.replaceChildren(...pls.map(p => {
      const b = el('button', { class: 'spl', 'data-pl': p.id, title: p.name, onclick: () => showPlaylist(p) },
        mosaic(p.tracks, p.name, 'sm'), el('span', { class: 'tx' }, el('span', { class: 'nm' }, p.name), el('small', {}, `${p.tracks.length}곡`)), el('span', { class: 'eqi' }, icon('vol')));
      b.addEventListener('contextmenu', e => { e.preventDefault(); plMenu(pointRect(e.clientX, e.clientY), p); });
      return b;
    }));
  }
  for (const b of box.children) b.classList.toggle('on', NAV.view === 'list' && shown.id === b.dataset.pl);
  markPlaying();
}

/* 여러 곡 고르기 (모든 목록) · 끌어서 순서 바꾸기 (플레이리스트)
   들어가기: 위 '선택' 단추 · 목록 메뉴 · 곡 메뉴 · 휴대폰에서 곡을 길게 누르기 · PC 에서 Ctrl/Shift + 클릭 · Ctrl+A
   target: '모든 곡에서 골라 넣기'로 들어왔을 때 곡을 넣을 플레이리스트 (넣거나 취소하면 그 목록으로 돌아감) */
const EDIT = { on: false, sel: new Set(), anchor: null, target: null, have: null };
let DRAG = null;
/** 손끝 느낌 (안드로이드). kind: long 길게 누름 · tick 한 칸 · on/off 스위치 · drag 끌기 시작 · edge 넘어가는 지점 · ok · no */
const haptic = (kind = 'long') => { if (S.haptic === false && kind !== 'long') return; try { if (platform.haptic) platform.haptic(kind); } catch (e) { /* noop */ } };
/** 고를 수 있는 곡인지 (넣을 플레이리스트에 이미 있는 곡은 못 고름) */
const canPick = t => !EDIT.have || !EDIT.have.has(t.key);
function enterEdit(first = null, { target = null } = {}) {
  if (!shown.tracks.length) return;
  if (!EDIT.on) {
    EDIT.on = true; EDIT.sel.clear(); EDIT.anchor = null;
    $('listPane').classList.add('editing'); document.body.classList.add('editing');
  }
  EDIT.target = target && !target.virtual && pls.includes(target) ? target : null;
  EDIT.have = EDIT.target ? new Set(EDIT.target.tracks.map(t => t.key)) : null;
  $('listPane').classList.toggle('ro', !!shown.virtual);       // 모든 곡 · 장르 · 최근: 순서 바꾸기 · 이동 · 빼기 없음
  if (first && shown.tracks.includes(first) && canPick(first)) { EDIT.sel.add(first); EDIT.anchor = first; }
  refreshView(); backState();
  if (first) revealRow(first);
}
/** 고르기 막대가 막 나타나 누른 곡을 가렸으면 그 곡이 막대 위로 오게 굴림 */
function revealRow(t) {
  const k = view.indexOf(shown.tracks.indexOf(t));
  if (k < 0 || NAV.view !== 'list' || $('editBar').hidden) return;
  const top = scroller.getBoundingClientRect().top + listTop + k * ROW_H - scroller.scrollTop;
  const over = top + ROW_H - ($('editBar').getBoundingClientRect().top - 10);
  if (over > 0) scroller.scrollBy({ top: over, behavior: 'smooth' });
}
/** 고르기 끝내기. nav: '모든 곡에서 골라 넣기'였으면 넣을 플레이리스트로 돌아감 (다른 화면으로 가는 중이면 false) */
function exitEdit(nav = true) {
  if (!EDIT.on) return;
  if (DRAG) DRAG.cancel();
  const back = EDIT.target;
  EDIT.on = false; EDIT.sel.clear(); EDIT.anchor = null; EDIT.target = null; EDIT.have = null;
  $('listPane').classList.remove('editing', 'ro'); document.body.classList.remove('editing'); $('editBar').hidden = true;
  const sb = $('plSelect'); if (sb) { sb.classList.remove('on'); sb.setAttribute('aria-pressed', 'false'); }
  backState();
  if (nav && back && pls.includes(back)) { showPlaylist(back); return; }
  renderRows();
}
/** 곡 하나 고르기 · 풀기. range(Shift): 앞서 누른 곡부터 여기까지 보이는 순서대로 모두 고름 */
function toggleSel(i, { range = false } = {}) {
  const L = shown.tracks, t = L[i]; if (!t || !canPick(t)) return;
  const a = range && EDIT.anchor ? view.indexOf(L.indexOf(EDIT.anchor)) : -1, b = view.indexOf(i);
  if (a >= 0 && b >= 0) { for (let k = Math.min(a, b); k <= Math.max(a, b); k++) { const x = L[view[k]]; if (canPick(x)) EDIT.sel.add(x); } }
  else { if (EDIT.sel.has(t)) EDIT.sel.delete(t); else EDIT.sel.add(t); EDIT.anchor = t; }
  renderEditBar(); renderRows();
}
/** 보이는 곡(검색 중이면 찾은 곡)을 모두 고르기 · 모두 풀기 */
function selectAllVisible(on) {
  const L = shown.tracks;
  for (const i of view) { const t = L[i]; if (!canPick(t)) continue; if (on) EDIT.sel.add(t); else EDIT.sel.delete(t); }
  renderEditBar(); renderRows();
}
const picked = () => shown.tracks.filter(t => EDIT.sel.has(t));        // 목록 순서대로
const selectedIdx = () => shown.tracks.map((t, i) => EDIT.sel.has(t) ? i : -1).filter(i => i >= 0);
const genreHintOf = () => (shown.virtual && shown.kind === 'genre' ? shown.name : '');
/** '모든 곡에서 골라 넣기': 모든 곡을 고르기 화면으로 열고, 넣거나 취소하면 p 로 돌아감 */
function pickInto(p) {
  if (!p || p.virtual || !pls.includes(p)) return;
  const all = allSongsPl();
  if (!all.tracks.length) { toast('아직 곡이 없어요 — 먼저 음악을 추가해 주세요'); return; }
  showPlaylist(all);
  enterEdit(null, { target: p });
}
function pickDone() {
  const tg = EDIT.target;
  if (!tg || !pls.includes(tg)) { exitEdit(false); return; }
  addTracksTo(tg, picked(), { link: false });
  exitEdit();
}
function renderEditBar() {
  const L = shown.tracks, n = picked().length, ro = !!shown.virtual, tg = EDIT.target;
  const can = view.filter(i => canPick(L[i])), all = can.length > 0 && can.every(i => EDIT.sel.has(L[i]));
  const bar = $('editBar'); bar.hidden = false;
  const head = el('div', { class: 'eh' },
    el('span', { class: 'n' + (n ? '' : ' hint') }, n ? `${n}곡 선택` : tg ? `'${tg.name}'에 넣을 곡을 골라요` : ro ? '곡을 눌러 골라요' : '곡을 눌러 고르고, ≡ 를 끌어 순서를 바꿔요'),
    el('button', { class: 'btn ghost', disabled: !can.length, onclick: () => selectAllVisible(!all) }, all ? '선택 해제' : '모두 선택'));
  if (tg) {
    bar.replaceChildren(head,
      el('div', { class: 'ea one' }, el('button', { class: 'btn primary', disabled: !n, title: `'${tg.name}'에 넣기`, onclick: pickDone }, icon('listAdd'), n ? `'${tg.name}'에 ${n}곡 넣기` : `'${tg.name}'에 넣기`)),
      el('button', { class: 'btn ghost done', onclick: () => exitEdit() }, '취소'));
    return;
  }
  // PC 는 긴 이름(lb), 휴대폰은 아이콘 아래 짧은 이름(sl)
  const act = (ic, label, short, fn) => el('button', { class: 'btn', disabled: !n, title: label, 'aria-label': label, onclick: fn }, icon(ic), el('span', { class: 'lb' }, label), el('span', { class: 'sl' }, short));
  bar.replaceChildren(head,
    el('div', { class: 'ea' },
      act('listNew', '새 플레이리스트로', '새 목록', () => newPlaylistFrom(picked(), { hint: genreHintOf() })),
      act('listAdd', '플레이리스트에 넣기', '넣기', e => addToPlaylistMenu(rectOf(e.currentTarget), picked(), ro ? null : shown, { done: true })),
      ro ? null : act('listMove', '플레이리스트로 이동', '이동', e => moveMenu(rectOf(e.currentTarget), picked())),
      ro ? null : act('trash', '빼기', '빼기', () => removeTracks(selectedIdx()))),
    el('button', { class: 'btn primary done', onclick: () => exitEdit() }, '완료'));
}
/** PC: 고르는 중에 오른쪽 클릭 → 고른 곡 메뉴 */
function selMenu(anchor) {
  const tr = picked(), ro = !!shown.virtual, tg = EDIT.target;
  if (!tr.length) return;
  if (tg) { openMenu(anchor, [['listAdd', `'${tg.name}'에 ${tr.length}곡 넣기`, pickDone]]); return; }
  openMenu(anchor, [
    ['listNew', `${tr.length}곡으로 새 플레이리스트`, () => newPlaylistFrom(tr, { hint: genreHintOf() })],
    ['listAdd', '플레이리스트에 넣기…', () => addToPlaylistMenu(anchor, tr, ro ? null : shown, { done: true })],
    !ro && ['listMove', '플레이리스트로 이동…', () => moveMenu(anchor, tr)],
    !ro && null,
    !ro && ['trash', `${tr.length}곡 빼기`, () => removeTracks(selectedIdx())],
  ]);
}
/** 파일 · 폴더를 골라 바로 새 플레이리스트로 (이름은 고른 곡들이 함께 든 폴더 이름을 먼저 권함) */
async function pickToNew(kind) {
  const dir = kind === 'folder';
  let items;
  try { items = dir ? await platform.pickFolder() : await platform.pickFiles(); }
  catch (e) { toast(errMsg(e, dir ? '폴더를 열지 못했어요' : '파일을 열지 못했어요')); return null; }
  if (!items) return null;                                            // 고르지 않고 닫음
  if (!items.length) { if (dir) toast('폴더에서 음악 파일을 찾지 못했어요'); return null; }
  const name = await dialog({ title: '새 플레이리스트', text: `고른 ${items.length}곡을 넣어 만들어요. 이름을 정해 주세요.`, input: uniqueName(folderName(items)), okText: '만들기', maxLength: 40 });
  if (!name) { releaseUnused(items.map(it => it.key)); return null; }   // 안드로이드: 받아 둔 파일 읽기 권한 돌려주기
  const p = mkPl(uniqueName(name));
  pls.push(p);
  addItems(items, { to: p, open: true });
  return p;
}
/** 곡들이 함께 든 폴더 이름 (모두 한 폴더 아래에 있을 때만, 아니면 '새 플레이리스트') */
function folderName(items) {
  let common = null;
  for (const it of items) {
    const parts = folderParts(it.key);
    if (!parts) return '새 플레이리스트';
    if (!common) common = parts;
    else { let k = 0; while (k < common.length && k < parts.length && common[k] === parts[k]) k++; common.length = k; }
    if (!common.length) return '새 플레이리스트';
  }
  const n = common && common[common.length - 1];
  return n && !/^[A-Za-z]:$/.test(n) ? n : '새 플레이리스트';
}
/** 파일이 든 폴더들 (모르면 null): PC 경로 · 안드로이드 문서 주소의 문서 번호 (primary:Music/앨범/곡.flac) */
function folderParts(key) {
  let s = String(key || '');
  if (/^content:/i.test(s)) {
    const m = s.match(/\/document\/([^/?#]+)/); if (!m) return null;
    try { s = decodeURIComponent(m[1]); } catch (e) { return null; }
    s = s.replace(/^[^:/]*:/, '');                                     // 'primary:' · 'raw:' 떼기
  } else if (/^file:/i.test(s)) {
    try { s = decodeURIComponent(s.replace(/^file:\/*/i, '/')); } catch (e) { return null; }
  } else if (/^[a-z][a-z0-9+.-]+:/i.test(s)) return null;               // blob: · http: 등 (C:\ 같은 드라이브는 한 글자라 여기에 안 걸림)
  const parts = s.split(/[\\/]+/).filter(Boolean);
  parts.pop();                                                         // 파일 이름
  return parts.length ? parts : null;
}
// ≡ 를 끌어 순서 바꾸기 (마우스 · 터치 모두). 줄은 다시 그려지므로 vlist 가 포인터를 잡고 있는다. 화면 끝에 가까우면 페이지를 굴린다
vlist.addEventListener('pointerdown', e => {
  const g = e.target.closest && e.target.closest('.grip');
  if (!g || !EDIT.on || DRAG) return;
  const row = g.closest('.row'), from = +row.dataset.i, L = shown.tracks, tr = L[from];
  const fromK = view.indexOf(from);   // 보이는 줄 위치 (검색으로 걸러져 있으면 곡 번호와 다름)
  if (!(from >= 0 && from < L.length) || fromK < 0) return;
  e.preventDefault();
  vlist.setPointerCapture(e.pointerId);
  const ghost = row.cloneNode(true); ghost.classList.add('dragghost'); ghost.classList.remove('dragging');
  haptic('drag');
  const line = el('div', { class: 'dropline' });
  vlist.append(ghost, line);
  const d = DRAG = { from, k: fromK, y: e.clientY, raf: 0, id: e.pointerId };
  const tick = () => {
    if (DRAG !== d) return;
    const sb = scroller.getBoundingClientRect();
    const barTop = narrow() ? Math.min($('pbar').getBoundingClientRect().top, $('editBar').hidden ? Infinity : $('editBar').getBoundingClientRect().top) : Math.min(sb.bottom, $('editBar').hidden ? Infinity : $('editBar').getBoundingClientRect().top);
    const topEdge = sb.top + 70, bottomEdge = Math.min(sb.bottom, barTop) - 40;
    if (d.y < topEdge) scroller.scrollTop -= Math.ceil((topEdge - d.y) / 5);
    else if (d.y > bottomEdge) scroller.scrollTop += Math.ceil((d.y - bottomEdge) / 5);
    const y = d.y - vlist.getBoundingClientRect().top;
    const k = clamp(Math.floor(y / ROW_H), 0, view.length - 1);
    if (k !== d.k) { d.k = k; haptic('tick'); }
    ghost.style.transform = `translateY(${y - ROW_H / 2}px) scale(1.02)`;
    line.style.transform = `translateY(${(k > fromK ? k + 1 : k) * ROW_H - 1}px)`;
    d.raf = requestAnimationFrame(tick);
  };
  const move = ev => { if (DRAG === d && ev.pointerId === d.id) d.y = ev.clientY; };
  const finish = () => {
    DRAG = null;
    cancelAnimationFrame(d.raf); ghost.remove(); line.remove();
    vlist.removeEventListener('pointermove', move); vlist.removeEventListener('pointerup', end); vlist.removeEventListener('pointercancel', end);
    try { vlist.releasePointerCapture(d.id); } catch (err) { /* 이미 놓음 */ }
  };
  // Esc · 뒤로 가기 · 편집 끝내기 · 목록이 바뀔 때: 옮기지 않고 끝냄
  d.cancel = () => { if (DRAG !== d) return; finish(); renderRows(); };
  const end = ev => {
    if (DRAG !== d || ev.pointerId !== d.id) return;
    finish();
    const now = L.indexOf(tr), to = view[d.k];   // 끄는 사이 다른 손가락으로 곡을 뺐을 수도 있으니 곡으로 다시 찾음
    if (ev.type === 'pointerup' && shown.tracks === L && now >= 0 && to != null && to !== now) moveTrack(now, to); else renderRows();
  };
  vlist.addEventListener('pointermove', move); vlist.addEventListener('pointerup', end); vlist.addEventListener('pointercancel', end);
  renderRows();
  d.raf = requestAnimationFrame(tick);
});

/* ======================= 재생 화면 (전체) =======================
   폰: 미니 플레이어가 그대로 커지며 올라오는 한 장 — 누르거나 위로 끌어 열고, 아래로 끌어 닫는다 (놓은 속도를 이어받음).
       그림은 미니 플레이어의 그림 자리와 이어진다. 그림을 옆으로 밀면 앞 · 뒤 곡. '다음 트랙' · '가사' 탭은 그림 자리에.
   PC · 펼친 폴드: 오른쪽에 다음 트랙 · 가사가 늘 보임. PC 는 재생 막대를 그대로 두고 그 위를 덮음
   움직임은 모두 위치 · 크기 · 투명도뿐이고, 값은 미리 셈해 합성기에 넘긴다 (js/motion.js springRun) */
const PL = { open: false, tab: null, timer: 0 };
const PAIR_MQ = matchMedia('(min-width: 600px) and (max-width: 899px) and (min-height: 481px)');      // css/app.css 와 같은 조건
const pair = () => PAIR_MQ.matches;                      // 펼친 폴드 · 세로 태블릿: 재생 화면이 두 쪽 (그림 | 다음 트랙 · 가사)
const plBox = $('player'), plArt = $('pArt');
/* q: 0 = 미니 플레이어 자리, 1 = 다 열림. geo: 움직이기 전에 한 번만 잰 자리 (움직이는 동안 배치를 읽지 않게) */
const SHEET = { q: 0, run: null, geo: null };
function sheetMeasure() {
  halt(plArt);                                           // 곡이 넘어가는 중이었으면 카드를 제자리에 두고 잼
  plBox.style.transform = 'none'; plArt.style.transform = 'none';
  const b = plArt.getBoundingClientRect(), m = $('art').getBoundingClientRect(), top = $('pbar').getBoundingClientRect().top;
  SHEET.geo = { travel: Math.max(80, top), art: b.width > 20 && b.height > 20 ? { s: m.width / b.width, x: m.left - b.left, y: m.top - b.top - top } : null };
}
const sheetFrame = q => ({ transform: `translateY(${((1 - q) * SHEET.geo.travel).toFixed(2)}px)` });
const SHEET_GONE = 0.02, sheetSeen = q => clamp((q - SHEET_GONE) / 0.07, 0, 1), fadeFrame = q => ({ opacity: sheetSeen(q) });      // 미니 플레이어 바로 위에서만 비침: 비치는 장면이 가장 무거움(밑의 화면 · 흐린 유리 · 비치는 판을 다 그림)
const artFrame = q => { const g = SHEET.geo.art, r = 1 - q; return { transform: `translate(${(g.x * r).toFixed(2)}px, ${(g.y * r).toFixed(2)}px) scale(${(1 + (g.s - 1) * r).toFixed(4)})` }; };
function sheetSet(q) {
  SHEET.q = q;
  Object.assign(plBox.style, sheetFrame(q), fadeFrame(q));
  if (SHEET.geo.art) Object.assign(plArt.style, artFrame(q));
}
function sheetGo(to, v = 0) {
  let from = SHEET.q;
  if (SHEET.run) { const s = SHEET.run.stop(); from = s.q; if (!v) v = s.v; }
  document.documentElement.classList.add('sheeting');
  sheetSet(to);                                          // 다 움직인 뒤의 자리를 미리 깔아 두고, 그 위에서 움직임
  plBox.style.opacity = '';                              // 투명도는 비치는 동안에만 움직임을 걸어서, 그 밖에는 1
  const run = SHEET.run = springRun([[plBox, sheetFrame], [SHEET.geo.art ? plArt : null, artFrame], [plBox, fadeFrame, q => sheetSeen(q) === 1]],
    from, to, v, { omega: 15, eps: to ? 0.0015 : SHEET_GONE });      // 닫을 때는 다 비쳐 안 보이는 데서 끝냄
  run.finished.then(ok => { if (!ok || SHEET.run !== run) return; SHEET.run = null; run.cancel(); sheetRest(); });
}
/** 재생 화면이 다 덮은 동안 밑에 깔린 화면: 그려 둔 그림은 그대로 두고, 낭독과 Tab 만 막는다 (손가락은 위의 재생 화면이 막고 있음).
    숨기거나(visibility, 1.3.2 까지) inert 를 달면 안의 스크롤 상자가 '밀 수 없는 것'이 되어 크롬이 층을 다시 나누고 온 화면을 새로 그린다: 다 열린 때와, 하필 닫히기 시작하는 첫 장면에.
    그래서 inert 는 Tab 을 누른 때에만 단다 (글쇠로 다니는 사람에게만, 움직이지 않을 때) */
const UNDER = [$('side'), $('main'), $('bnav'), $('pbar')];
function cover(on) {
  document.body.classList.toggle('pl-open', on);
  UNDER.forEach((n, i) => {
    if (!on || (i > 1 && !narrow())) { n.removeAttribute('aria-hidden'); n.inert = false; return; }      // PC 는 재생 막대가 그대로 보임
    n.setAttribute('aria-hidden', 'true');
    if (n.contains(document.activeElement)) document.activeElement.blur();
  });
  if (!on) updateTimeUI(true);                           // 덮인 동안 쉰 미니 플레이어의 진행 선
}
document.addEventListener('keydown', e => { if (e.key === 'Tab') for (const n of UNDER) n.inert = n.hasAttribute('aria-hidden'); }, true);
/** 움직임이 끝난 뒤: 열렸으면 밑의 화면을 쉬게 하고, 닫혔으면 재생 화면을 뺌 */
function sheetRest() {
  document.documentElement.classList.remove('sheeting');
  plBox.style.transform = plBox.style.opacity = plBox.style.pointerEvents = plArt.style.transform = '';
  SHEET.q = PL.open ? 1 : 0;
  cover(PL.open);
  if (!PL.open) { plBox.hidden = true; plBox.classList.remove('show'); hostLyrics(); }
}
/** 열기 준비 (내용 채우기). 움직임은 부르는 쪽이 정함 */
function playerPrep(tab) {
  if (openMenuClose) openMenuClose();
  clearTimeout(PL.timer);
  PL.open = true; plBox.hidden = false; plBox.classList.add('show'); plBox.style.pointerEvents = '';
  setPlayerTab(tab !== undefined ? tab : narrow() && !pair() ? null : (PL.tab || 'queue'));
  renderPlayerArt(); updateTimeUI(true);
  setIcon($('btnExpand'), 'chevDown'); $('btnExpand').title = '재생 화면 닫기';
  startViz(); backState(); pushPip(); readyNear();
}
function openPlayer(tab) {
  if (!list.length && P.index < 0) { toast('재생할 곡이 없어요 — 먼저 음악을 추가해 주세요'); return; }
  if (PL.open) { if (tab !== undefined) setPlayerTab(tab); return; }
  const back = SHEET.run;                                // 닫히는 중에 다시 열면 그 자리에서 되돌아 올라감
  playerPrep(tab);
  if (reduced() || !uiOn()) { sheetRest(); return; }
  if (narrow()) { if (!back) { sheetMeasure(); SHEET.q = SHEET_GONE; } sheetGo(1); return; }
  animate(plBox, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE.out });
  PL.timer = setTimeout(() => { if (PL.open) cover(true); }, 250);        // 다 올라온 뒤에
}
function closePlayer(v = 0) {
  if (!PL.open) return;
  PL.open = false;
  cover(false);
  clearTimeout(PL.timer);
  setIcon($('btnExpand'), 'up'); $('btnExpand').title = '재생 화면';
  backState(); pushPip();
  if (reduced() || !uiOn()) { sheetRest(); return; }
  if (narrow()) {
    if (!SHEET.run && SHEET.q === 1) sheetMeasure();
    sheetGo(0, typeof v === 'number' ? v : 0);
    PL.timer = setTimeout(() => { if (!PL.open) plBox.style.pointerEvents = 'none'; }, 60);      // 내려가는 동안에도 밑의 메뉴 · 미니 플레이어가 눌리게 (첫 장면이 나간 뒤에)
    return;
  }
  animate(plBox, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(14px)' }], { duration: 160, easing: EASE.in, fill: 'forwards' })
    .then(a => { if (!PL.open) sheetRest(); if (a) a.cancel(); });
}
function togglePlayer() { if (PL.open) closePlayer(); else openPlayer(); }
function setPlayerTab(tab) {
  if ((!narrow() || pair()) && !tab) tab = 'queue';
  const was = PL.tab, moved = PL.open && was !== tab && !SHEET.run && narrow() && !pair(), out = moved && !was && uiOn() && !reduced() && artGhost(), look = out && halt(plArt);
  PL.tab = tab;
  plBox.dataset.tab = tab || '';
  const tabs = [...document.querySelectorAll('[data-ptab]')], one = t => tabs.find(b => b.dataset.ptab === t);
  tabs.forEach(b => b.setAttribute('aria-selected', String(b.dataset.ptab === tab)));
  if (PL.open && was !== tab && was && tab) slidePill(one(tab).parentElement, one(was), one(tab));
  if (tab === 'queue') renderQueue();
  hostLyrics();
  if (moved) {                                           // 그림 ↔ 목록 · 가사: 그림은 작아지며 사라지고, 새것은 자리에서 살짝 떠오름
    if (out) animate(out, [look || { opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.92)' }], { duration: 130, easing: EASE.in, fill: 'forwards' }).then(() => out.remove());
    const n = tab ? $('pPanel') : plArt;
    animate(n, [{ opacity: 0, transform: tab ? 'translateY(16px)' : 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE.move });
  }
  startViz(); backState();
}
/* ---------- 앨범 그림 ----------
   곡이 바뀌면 그림 카드가 옆으로 넘어가고, 큰 그림을 읽는 동안에는 작은 그림을 먼저 보여 준다 (큰 그림은 다 푼 뒤에 바꿔 끼움 → 넘기는 도중에 멈칫하지 않음) */
function renderPlayerArt() {
  const img = $('pArtImg'), t = list[P.index], known = t && P.artKey !== t.key && (peekBig(t.key) || peek(t.key)), url = P.artUrl || (known && known.url) || '';
  if ((img.dataset.u || '') === url) return;
  img.dataset.u = url; plArt.classList.toggle('noart', !url);
  if (!url) { img.hidden = true; img.removeAttribute('src'); return; }
  if (img.hidden || !uiOn() || !PL.open) { img.src = url; img.hidden = false; return; }
  const im = new Image(); im.src = url;
  im.decode().catch(() => {}).then(() => { if (img.dataset.u === url) { img.src = url; img.hidden = false; } });
}
/** 떠나는 그림: 지금 카드의 본을 떠서 그 자리에 겹쳐 둠 (움직임이 끝나면 부른 쪽이 지움) */
function artGhost() {
  const g = plArt.cloneNode(true);
  g.removeAttribute('id'); g.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  g.classList.add('ghost');
  Object.assign(g.style, { left: plArt.offsetLeft + 'px', top: plArt.offsetTop + 'px', width: plArt.offsetWidth + 'px', transform: '' });
  plArt.after(g);
  return g;
}
/** 손가락을 따라 옆으로 밀린 그림 카드 (멀리 밀수록 살짝 기욺) */
const artLean = (dx, tilt = dx) => `translateX(${dx}px) rotate(${(tilt / innerWidth * 3).toFixed(2)}deg)`;
/** 그림 카드를 옆으로 넘김. dir: 1 = 다음 곡(왼쪽으로 나감), -1 = 이전 곡. dx: 손가락이 이미 밀어 둔 만큼.
    휴대폰은 두 장이 붙어 있는 것처럼 같은 빠르기로 함께 지나감: 단추로 넘기면 천천히 출발하고, 손가락으로 튕기면 그 빠르기를 이어 감 */
function artSwap(dir, dx = 0) {
  if (!PL.open || !uiOn() || reduced() || SHEET.run || !plArt.offsetWidth) return;
  const was = halt(plArt);                               // 연달아 넘기면: 들어오던 카드가 있던 그 자리에서 이어서 나감
  if (!dx) dx = shifted(was);
  const old = artGhost(), w = plArt.offsetWidth, phone = narrow(), far = phone ? Math.max(w * 1.08, (innerWidth + w) / 2) : w * 0.34;
  const at = phone ? transform => ({ transform }) : (transform, opacity) => ({ transform, opacity });      // 휴대폰은 화면 밖까지 나가므로 투명도가 필요 없음: 값이 1 이어도 걸고 풀 때마다 카드를 통째로 다시 칠함
  const go = phone && !dx ? { duration: 420, easing: EASE.move } : { duration: phone ? 360 : 320, easing: EASE.out };
  animate(old, [was ? at(was.transform, was.opacity) : at(artLean(dx), 1), at(artLean(-dir * far, was ? 0 : dx), 0)], { ...go, fill: 'forwards' }).then(() => old.remove());
  animate(plArt, [at(`translateX(${dir * far + dx}px) scale(.94)`, 0), at('none', 1)], phone ? go : { duration: 420, easing: EASE.move });
  animate(document.querySelector('.pl-meta'), [{ opacity: 0, transform: `translateX(${dir * 22}px)` }, { opacity: 1, transform: 'none' }], { duration: 360, easing: EASE.out });
}
/** 재생 화면 배경: 새 색의 층을 위에 겹쳐 서서히 (두 층의 투명도만 바뀜). now: 화면의 밝고 어두움이 바뀔 때처럼 한 번에 */
function paintPlayerBg(now) {
  const [a, b] = $('plBg').children, cur = a.__on ? a : b, nxt = cur === a ? b : a, three = lights(), c = three.join();
  if (cur.__on && cur.__c === c) return;
  nxt.__c = c; nxt.__on = true; cur.__on = false;
  ['--c', '--c2', '--c3'].forEach((k, i) => nxt.style.setProperty(k, three[i]));
  nxt.style.zIndex = 1; cur.style.zIndex = 0; nxt.style.opacity = 1;
  const done = () => { if (nxt.__on) cur.style.opacity = 0; };
  if (!now && PL.open && uiOn()) animate(nxt, [{ opacity: 0 }, { opacity: 1 }], { duration: 650, easing: 'steps(20)', calm: true }).then(done); else done();      // 온 화면을 겹쳐 칠하는 일이라 화면 갱신마다(60 ~ 120번) 말고 1초에 30번쯤만
}
/** 가사 칸은 하나: PC 가사 화면 ↔ 재생 화면의 가사 탭 사이를 옮겨 다닌다 */
function hostLyrics() {
  const pane = $('paneLyr');
  const inPlayer = PL.open && PL.tab === 'lyr';
  const host = inPlayer ? $('pPanel') : $('viewLyr');
  if (pane.parentNode !== host) host.append(pane);
  $('pQueue').hidden = !(PL.open && PL.tab === 'queue');
  const show = inPlayer || (NAV.view === 'lyr' && !narrow());
  const was = !pane.hidden;
  pane.hidden = !show;
  if (show) {
    const t = list[P.index];
    if (t && LY.key !== t.key) loadLyrics(t);
    else if (!was || inPlayer !== LY.inPlayer) renderLyrics();
    stopClock(); startClock();                           // 다음 가사 줄에 맞춰 다시 깨어나게
  }
  LY.inPlayer = inPlayer;
}
/** 다음에 나올 곡 번호들 (무작위 재생 · 반복 설정대로) */
function upcoming(max) {
  const n = list.length, out = [];
  if (!n || P.index < 0) return list.slice(0, max).map((_, i) => i);
  if (S.shuffle) {
    if (order.length !== n) rebuildOrder();
    const k = order.indexOf(P.index);
    for (let j = k + 1; j < n && out.length < max; j++) out.push(order[j]);
  } else {
    for (let j = P.index + 1; j < n && out.length < max; j++) out.push(j);
    if (S.repeat === 'all') for (let j = 0; j < P.index && out.length < max; j++) out.push(j);
  }
  return out;
}
function renderQueue() {
  const box = $('pQueue');
  if (!PL.open || PL.tab !== 'queue') return;
  const cur = list[P.index], kids = [];
  const qrow = (t, i, now) => el('div', { class: 'qrow' + (now ? ' cur' : ''), role: 'button', tabindex: '0', onclick: () => { if (!now) playIndex(i); } },
    thumbEl(t.key, { lazy: true, extra: now ? el('span', { class: 'nowp' }, icon(isPlaying() ? 'vol' : 'pause')) : null }),
    el('span', { class: 'tx' }, el('span', { class: 't1' }, displayTitle(t)), el('span', { class: 't2' }, subLine(t))),
    el('span', { class: 'd num' }, t.duration ? fmtTime(t.duration) : ''));
  if (cur) kids.push(el('div', { class: 'qh' }, '지금 재생 중'), qrow(cur, P.index, true));
  const up = upcoming(80);
  if (up.length) {
    kids.push(el('div', { class: 'qh' }, `다음 트랙 · ${playPl.name}`, S.shuffle ? el('small', {}, ' (무작위)') : null));
    for (const i of up) kids.push(qrow(list[i], i, false));
    if (list.length - 1 > up.length && !(S.repeat !== 'all' && !S.shuffle)) kids.push(el('div', { class: 'hint qmore' }, `… 모두 ${list.length}곡`));
  } else if (cur) kids.push(el('div', { class: 'hint qmore' }, S.repeat === 'off' ? '마지막 곡이에요' : '다음 곡이 없어요'));
  box.replaceChildren(...kids);
}
const sleepLeft = () => (P.sleepEnd ? '이 곡까지' : `${Math.max(0, Math.ceil((P.sleepAt - Date.now()) / 60000))}분 남음`);
function sleepMenu(anchor) {
  openMenu(anchor, [
    (P.sleepAt || P.sleepEnd) && ['close', '끄기', () => setSleep(0)],
    P.index >= 0 && ['note', '이 곡이 끝나면', () => setSleep('end')],
    ...[[15, '15분'], [30, '30분'], [60, '1시간'], [90, '1시간 30분']].map(([m, label]) => ['moon', label, () => setSleep(m)]),
  ]);
}
function playerMenu(anchor) {
  const t = list[P.index];
  openMenu(anchor, [
    t && ['listAdd', '플레이리스트에 넣기…', () => addToPlaylistMenu(anchor, [t])],
    playPl && ['list', `'${playPl.name}' 보기`, () => { closePlayer(); showPlaylist(playPl); }],
    null,
    ['moon', P.sleepAt || P.sleepEnd ? `수면 타이머 (${sleepLeft()})` : '수면 타이머', () => sleepMenu(anchor)],
    ['fx', '음장 효과', () => go('fx')],
    ['eq', '이퀄라이저', () => go('eq')],
  ]);
}
/** 옆으로 밀어 넘기기: 이전은 지금 곡을 처음으로 돌리지 않고 바로 앞 곡으로 */
function skip(dir, dx = 0) {
  if (P.index < 0) adoptShown();
  P.dir = dir; P.swipe = { dir, dx };
  const n = dir > 0 ? nextIndex(false) : prevIndex();
  if (n == null || n === P.index) { P.swipe = null; return false; }
  haptic('tick'); playIndex(n);
  return true;
}
/* 폰의 손짓: 미니 플레이어 위로 끌기 = 열기 · 옆으로 밀기 = 앞/뒤 곡, 재생 화면 아래로 끌기 = 닫기 · 그림 옆으로 밀기 = 앞/뒤 곡.
   움직임이 손가락에 붙어 다니고, 놓으면 그 속도로 이어진다 */
(() => {
  const info = $('pinfo');
  let g = null;
  const speed = () => { const a = g.tr[0], b = g.tr[g.tr.length - 1], dt = Math.max(8, b.t - a.t); return { x: (b.x - a.x) / dt * 1000, y: (b.y - a.y) / dt * 1000 }; };      // px/초
  const start = (from, e) => {
    g = null;
    if (!narrow() || e.touches.length !== 1 || openModal || openMenuClose || EDIT.on) return;
    const t = e.touches[0];
    g = { from, x: t.clientX, y: t.clientY, mode: null, tr: [{ x: t.clientX, y: t.clientY, t: e.timeStamp }], art: from === 'player' && (!!e.target.closest('#pArt') || (!SHEET.run && runs(plArt).length > 0)) };      // 카드가 넘어가는 중이면 빈 자리를 잡아도 카드를 잡은 것
  };
  $('pbar').addEventListener('touchstart', e => { if (!PL.open && e.target.closest('.pinfo')) start('mini', e); }, { passive: true });
  plBox.addEventListener('touchstart', e => { if (PL.open && !e.target.closest('input, .pl-panel, .menu, .pl-ctrl, .pl-foot, .pchip')) start('player', e); }, { passive: true });
  const move = e => {
    if (!g || e.touches.length !== 1) return;
    const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
    g.tr.push({ x: t.clientX, y: t.clientY, t: e.timeStamp });
    while (g.tr.length > 2 && e.timeStamp - g.tr[0].t > 90) g.tr.shift();
    if (!g.mode) {
      if (Math.abs(dx) < 9 && Math.abs(dy) < 9) return;
      const across = Math.abs(dx) > Math.abs(dy);
      if (across) {
        if (g.from === 'player' && !g.art || P.index < 0) { g = null; return; }
        if (g.from === 'player' && SHEET.run) {          // 아직 열리는 중: 거의 다 왔으면 바로 끝내고 카드를 잡음, 아니면 지나침
          if (SHEET.run.at().q < .97) { g = null; return; }
          SHEET.run.cancel(); SHEET.run = null; sheetRest();
        }
        const was = halt(g.from === 'player' ? plArt : info);
        g.mode = 'x'; g.x0 = g.from === 'player' ? shifted(was) : 0;      // 아직 들어오던 카드를 잡으면 그 자리에서부터
      }
      else if (g.from === 'mini' ? dy < 0 : dy > 0) {
        if (g.from === 'mini' && !list.length && P.index < 0) { g = null; return; }
        g.mode = 'y';
        if (reduced()) return;
        g.q0 = SHEET.run ? SHEET.run.stop().q : g.from === 'mini' ? SHEET_GONE : 1;      // 움직이는 중에 잡으면 그 자리에서부터
        SHEET.run = null;
        if (g.from === 'mini') { playerPrep(null); if (pair()) setPlayerTab('queue'); sheetMeasure(); }
        else { cover(false); sheetMeasure(); }
        document.documentElement.classList.add('sheeting');
        g.y = t.clientY; sheetSet(g.q0);
        return;
      } else { g = null; return; }
    }
    moving(200);
    if (g.mode === 'y') { if (!reduced()) sheetSet(clamp(g.q0 - (t.clientY - g.y) / SHEET.geo.travel, 0, 1)); return; }
    g.dx = dx;
    const past = Math.abs(dx) > innerWidth * 0.24;
    if (past !== !!g.past) { g.past = past; if (past) haptic('edge'); }
    if (g.from === 'player') plArt.style.transform = artLean(g.x0 + dx, dx);
    else { info.style.transform = `translateX(${dx * 0.7}px)`; info.style.opacity = String(1 - Math.min(.6, Math.abs(dx) / innerWidth)); }
  };
  const end = e => {
    const s = g; if (!s || !s.mode) { g = null; return; }
    const v = speed(); g = null;
    const cancel = e.type === 'touchcancel';
    if (s.mode === 'y') {
      if (reduced()) { if (s.from === 'mini') openPlayer(); else closePlayer(); return; }
      const open = cancel ? s.from === 'player' : Math.abs(v.y) > 420 ? v.y < 0 : SHEET.q > (s.from === 'mini' ? 0.34 : 0.72);
      const vq = -v.y / SHEET.geo.travel;
      if (open) sheetGo(1, Math.max(0, vq)); else closePlayer(Math.min(0, vq));
      return;
    }
    const far = !cancel && (Math.abs(s.dx) > innerWidth * 0.24 || (Math.abs(s.dx) > 34 && Math.abs(v.x) > 480 && Math.sign(v.x) === Math.sign(s.dx)));
    const dir = s.dx < 0 ? 1 : -1, node = s.from === 'player' ? plArt : info, at = node.style.transform, op = node.style.opacity || 1;
    node.style.transform = ''; node.style.opacity = '';
    if (far && skip(dir, s.from === 'player' ? s.x0 + s.dx : 0)) {
      if (s.from === 'mini') animate(info, [{ opacity: 0, transform: `translateX(${dir * 60}px)` }, { opacity: 1, transform: 'none' }], { duration: 320, easing: EASE.move });
      return;
    }
    animate(node, +op === 1 ? [{ transform: at }, { transform: 'none' }] : [{ transform: at, opacity: op }, { transform: 'none', opacity: 1 }], { duration: 340, easing: EASE.spring });
  };
  for (const n of [$('pbar'), plBox]) { n.addEventListener('touchmove', move, { passive: true }); n.addEventListener('touchend', end, { passive: true }); n.addEventListener('touchcancel', end, { passive: true }); }
})();

/* ======================= 공통 컨트롤 ======================= */
function switchEl(on, onChange, label) {
  const b = el('button', { class: 'sw', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label || '' });
  b.addEventListener('click', e => { e.stopPropagation(); const v = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', String(v)); haptic(v ? 'on' : 'off'); onChange(v); });
  return b;
}
function segmented(options, value, onChange) {
  const box = el('div', { class: 'seg', 'data-n': options.length });
  for (const [v, label] of options) {
    const b = el('button', { 'aria-pressed': String(v === value), 'data-v': String(v), onclick: () => {
      const was = box.querySelector('[aria-pressed="true"]');
      if (was) was.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-pressed', 'true'); slidePill(box, was, b); onChange(v);
    } }, label);
    box.append(b);
  }
  return box;
}
function selectEl(options, value, onChange) {
  const s = el('select', { class: 'sel' });
  for (const [v, label] of options) s.append(el('option', { value: String(v), selected: String(v) === String(value) }, label));
  s.onchange = () => { const o = options.find(([v]) => String(v) === s.value); onChange(o ? o[0] : s.value); };
  return s;
}
function rangeEl({ min, max, step, value, center, label, onInput, onReset }) {
  const r = el('input', { type: 'range', min, max, step, value, 'aria-label': label });
  r.value = value;
  r.addEventListener('input', () => { paintRange(r, center); onInput(+r.value); });
  if (onReset) r.addEventListener('dblclick', () => { r.value = onReset(); paintRange(r, center); onInput(+r.value); });
  paintRange(r, center);
  return r;
}

/* ======================= 화면: 음장 효과 ======================= */
function fmtParam(p, v) {
  if (p.fmt) return p.fmt(v);
  const u = p.unit;
  if (p.k === 'semitones') return v === 0 ? '0' : (v > 0 ? '+' : '') + v;
  if (u === 'Hz') return v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + ' kHz' : v < 10 ? (+v).toFixed(2) + ' Hz' : Math.round(v) + ' Hz';
  if (u === 'dB') return (v > 0 ? '+' : '') + (+v).toFixed(1) + ' dB';
  if (u === '%') return Math.round(v) + '%';
  if (u === ':1') return (+v) + ':1';
  if (u === '°' || u === '×') return v + u;
  if (u === 'ms') return Math.round(v) + ' ms';
  if (u === '초') return v + '초';
  return v + (u ? ' ' + u : '');
}
function activeFxCount() { return FX.filter(f => f.id !== 'limiter' && S.fx[f.id] && S.fx[f.id].on).length; }
function updateBadges() {
  const n = S.fxOn ? activeFxCount() : 0;
  for (const id of ['fxBadge', 'fxBadgeM']) { const b = $(id); b.textContent = n; b.hidden = !n; }
  const pf = $('pFx'); if (pf) pf.classList.toggle('on', n > 0);
  pushWidgets();
}
/* 음장 · 이퀄라이저 화면은 처음 볼 때(또는 켠 뒤 한가할 때) 한 번 만들고, 그 뒤로는 바뀐 곳만 고친다
   (1.3.2 까지는 효과를 하나 켜고 끌 때마다 카드 스물몇 개와 휠을 모두 새로 만들어 눈에 띄게 늦었음) */
const BUILT = { fx: false, eq: false };
function needFx() { if (!BUILT.fx) { BUILT.fx = true; renderFx(); } }
function needEq() { if (!BUILT.eq) { BUILT.eq = true; renderEq(); } }
/** 음장 전체 켜기 · 끄기 */
function setFxOn(v, { quiet = false } = {}) {
  if (S.fxOn === v) return;
  S.fxOn = v; engine.setBypass(!v); saveSettings(); syncFx(); updateBadges();
  if (!quiet) toast(v ? '음장 효과를 켰어요' : '원음으로 들어요');
}
function renderFx() {
  if (!BUILT.fx) return;
  const pane = $('paneFx'), st0 = scroller.scrollTop;
  const top = el('div', { class: 'fxtop master' },
    el('div', { class: 'tt' }, el('div', { class: 'label', id: 'fxState' }), el('div', { class: 'hint', id: 'fxHint' })),
    el('span', { class: 'sp' }),
    el('button', { class: 'link', id: 'fxAllOff', onclick: () => applySoundPreset(SOUND_PRESETS[0]) }, '모두 끄기'),
    switchEl(S.fxOn, v => setFxOn(v), '음장 효과 전체 사용'));
  top.lastChild.id = 'fxSwitch';
  const chips = el('div', { class: 'chips', id: 'presetChips' });
  for (const pr of SOUND_PRESETS) chips.append(el('button', { class: 'chip', 'data-p': pr.id, 'aria-pressed': String(S.preset === pr.id), onclick: () => applySoundPreset(pr) }, pr.name));
  for (const up of userPresets) {
    chips.append(el('button', { class: 'chip user', 'data-p': up.id, 'aria-pressed': String(S.preset === up.id), onclick: () => applyUserPreset(up) }, up.name,
      el('span', { class: 'del', title: '삭제', onclick: e => { e.stopPropagation(); deleteUserPreset(up); } }, icon('close'))));
  }
  chips.append(el('button', { class: 'chip add', onclick: saveUserPreset }, icon('plus'), '지금 설정 저장'));
  const listEl = el('div', { class: 'fxlist' + (S.fxOn ? '' : ' off') });
  for (const cat of CATEGORIES) {
    const defs = FX.filter(f => f.cat === cat.id);
    if (!defs.length) continue;
    listEl.append(el('div', { class: 'cat' }, cat.name), el('div', { class: 'fxgroup' }, ...defs.map(fxCard)));
  }
  pane.replaceChildren(top, el('div', { class: 'label sub' }, '빠른 조절'), macroRow(), chips, listEl);
  updateFxHint();
  if (NAV.view === 'fx') scroller.scrollTop = st0;
}
const fxSig = id => { const st = fxState(id); return (st.on ? '1' : '0') + JSON.stringify(st.p); };
/** 효과 상태가 바뀐 뒤 화면을 맞춤: 켜짐 · 값이 달라진 카드만 새로 */
function syncFx() {
  if (!BUILT.fx) return;
  for (const card of document.querySelectorAll('#paneFx .fx')) {
    const id = card.dataset.id;
    if (card.__sig !== fxSig(id)) card.replaceWith(fxCard(FX_BY_ID[id]));
  }
  for (const it of macroKnobs.values()) syncMacro(it.m.fx, it.m.k);
  document.querySelectorAll('#presetChips .chip[data-p]').forEach(c => c.setAttribute('aria-pressed', String(S.preset === c.dataset.p)));
  const sw = $('fxSwitch'); if (sw) sw.setAttribute('aria-checked', String(!!S.fxOn));
  const l = document.querySelector('#paneFx .fxlist'); if (l) l.classList.toggle('off', !S.fxOn);
  updateFxHint();
}
function fxCard(def) {
  const st = fxState(def.id);
  const card = el('div', { class: 'fx' + (st.on ? ' on' : ''), 'data-id': def.id });
  card.__sig = fxSig(def.id);
  const sw = switchEl(st.on, v => {
    st.on = v; S.preset = null;
    if (v && !S.fxOn) { S.fxOn = true; engine.setBypass(false); }
    engine.setEnabled(def.id, v); saveSettings();
    if (def.id === 'speed') renderSpeed();
    const now = fxCard(def);
    card.replaceWith(now); refreshFxHeader();
    const body = now.querySelector('.fx-body');
    if (body) animate(body, [{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE.move });
  }, def.name);
  card.append(el('div', { class: 'fx-head', onclick: () => sw.click() },
    el('div', { class: 'tt' }, el('div', { class: 'fx-name' }, def.name), el('div', { class: 'fx-desc' }, def.desc)), sw));
  if (st.on && def.params.length) card.append(fxBody(def));
  return card;
}
function fxBody(def) {
  const st = fxState(def.id), body = el('div', { class: 'fx-body' });
  const touched = () => { const c = document.querySelector(`#paneFx .fx[data-id="${def.id}"]`); if (c) c.__sig = fxSig(def.id); };      // 이 카드가 보여 주는 값
  const touch = () => { if (S.preset) { S.preset = null; refreshPresetChips(); } touched(); saveSettings(); };
  const knobs = el('div', { class: 'knobs' });
  for (const p of def.params) {
    const setP = v => { st.p[p.k] = v; engine.setParam(def.id, p.k, v); if (def.id === 'speed') renderSpeed(); syncMacro(def.id, p.k); touch(); };
    if (p.type === 'select') {
      const ctl = p.options.length <= 4 ? segmented(p.options, st.p[p.k], setP) : selectEl(p.options, st.p[p.k], setP);
      body.append(el('div', { class: 'prm' }, el('label', {}, p.label), el('div', { class: 'ctl' }, ctl)));
    } else if (p.type === 'toggle') {
      body.append(el('div', { class: 'prm' }, el('label', {}, p.label), el('div', { class: 'ctl' }, switchEl(!!st.p[p.k], setP, p.label))));
    } else {
      knobs.append(knob({ min: p.min, max: p.max, step: p.step, value: st.p[p.k], def: p.def, center: p.center, label: p.label, fmt: v => fmtParam(p, v), onInput: setP }));
    }
  }
  if (knobs.childElementCount) body.prepend(knobs);
  body.append(el('div', { class: 'fx-foot' },
    el('span', { class: 'hint' }, knobs.childElementCount ? (matchMedia('(pointer: coarse)').matches ? '휠을 좌우로 밀어 돌려요 · 두 번 누르면 기본값' : '휠을 위아래로 끌거나 마우스 휠로 돌려요 · 두 번 누르면 기본값') : ''),
    el('button', {
      class: 'link', onclick: () => {
        st.p = defaultParams(def);
        for (const [k, v] of Object.entries(st.p)) { engine.setParam(def.id, k, v); syncMacro(def.id, k); }
        if (def.id === 'speed') renderSpeed();
        saveSettings(); body.replaceWith(fxBody(def)); touched();
      },
    }, '기본값으로')));
  return body;
}
/* 빠른 조절: 맨 위의 휠 6개 — 휠 하나가 효과 하나의 대표 값 (0 이면 그 효과를 끔) */
const macroKnobs = new Map();
const macroOff = m => (m.center != null ? m.center : m.min);
function macroRow() {
  macroKnobs.clear();
  const row = el('div', { class: 'macros', role: 'group', 'aria-label': '빠른 조절' });
  for (const m of MACROS) {
    const st = fxState(m.fx), p = FX_BY_ID[m.fx].params.find(x => x.k === m.k), off = macroOff(m);
    const k = knob({
      min: m.min, max: m.max, step: m.step, value: st.on && S.fxOn ? clamp(st.p[m.k], m.min, m.max) : off, def: off, center: m.center, label: m.label, size: 'm',
      fmt: v => (v === off ? '끔' : fmtParam(p, v)), onInput: v => setMacro(m, v),
    });
    macroKnobs.set(m.fx + '.' + m.k, { m, k });
    row.append(k);
  }
  return row;
}
function setMacro(m, v) {
  const st = fxState(m.fx), on = v !== macroOff(m);
  if (on) { st.p[m.k] = v; engine.setParam(m.fx, m.k, v); }          // 0 으로 돌려 끌 때는 값은 두고 끄기만 (다시 켜면 그 값)
  if (on && !S.fxOn) { S.fxOn = true; engine.setBypass(false); }
  if (on !== st.on) { st.on = on; engine.setEnabled(m.fx, on); }
  S.preset = null; refreshPresetChips(); saveSettings(); updateBadges(); updateFxHint();
  const card = document.querySelector(`#paneFx .fx[data-id="${m.fx}"]`);
  if (card) card.replaceWith(fxCard(FX_BY_ID[m.fx]));
  const sw = $('fxSwitch'); if (sw) sw.setAttribute('aria-checked', String(!!S.fxOn));
}
/** 효과 카드에서 값을 바꾸면 위의 빠른 조절 휠도 같이 */
function syncMacro(fx, k) {
  const it = macroKnobs.get(fx + '.' + k);
  if (!it) return;
  const st = fxState(fx);
  it.k.setValue(st.on && S.fxOn ? clamp(st.p[k], it.m.min, it.m.max) : macroOff(it.m));
}
function updateFxHint() {
  const h = $('fxHint'), n = activeFxCount();
  if (!h) return;
  setText($('fxState'), S.fxOn ? '사용 중' : '사용 안 함');
  setText(h, S.fxOn ? (n ? `켜진 효과 ${n}개` : '켜진 효과 없음 — 원음') : '꺼짐 — 원음으로 듣는 중');
  $('fxAllOff').hidden = !n;
}

/* ======================= 재생 속도 (재생 화면) ======================= */
const SPEEDS = [50, 75, 100, 125, 150, 200];
const speedLabel = r => (r / 100).toFixed(r % 10 ? 2 : 1) + '×';            // 50 → 0.5×, 125 → 1.25×, 100 → 1.0×
function curSpeed() { const st = fxState('speed'); return { rate: st.on ? st.p.rate : 100, keep: st.p.keep !== false }; }
function renderSpeed() {
  const b = $('pSpeed'); if (!b) return;
  const { rate } = curSpeed();
  b.replaceChildren(icon('speed'), el('b', {}, speedLabel(rate)));
  b.classList.toggle('on', rate !== 100);
}
function applySpeed(rate, keep) {
  const st = fxState('speed');
  st.p.rate = rate; st.p.keep = keep;
  const on = rate !== 100;
  if (on !== st.on) { st.on = on; engine.setEnabled('speed', on); }
  engine.setParam('speed', 'rate', rate); engine.setParam('speed', 'keep', keep);
  saveSettings(); renderSpeed(); updateBadges();
  const card = document.querySelector('#paneFx .fx[data-id="speed"]');
  if (card) card.replaceWith(fxCard(FX_BY_ID.speed));
}
function speedPopover(anchor) {
  const { rate, keep } = curSpeed();
  const chips = el('div', { class: 'spd-chips' });
  const paintChips = r => chips.querySelectorAll('button').forEach(c => c.setAttribute('aria-pressed', String(+c.dataset.r === r)));
  for (const r of SPEEDS) chips.append(el('button', { class: 'chip', 'data-r': r, onclick: () => { kn.setValue(r); set(r); } }, speedLabel(r)));
  const val = el('b', { class: 'num' }, speedLabel(rate));
  const set = r => { applySpeed(r, curSpeed().keep); val.textContent = speedLabel(r); paintChips(r); };
  const kn = knob({ min: 50, max: 200, step: 5, value: rate, def: 100, label: '속도', size: 'l', fmt: v => speedLabel(v), onInput: set });
  const sw = switchEl(keep, v => applySpeed(curSpeed().rate, v), '음정 유지');
  const box = el('div', { class: 'pop spd', role: 'dialog', 'aria-label': '재생 속도' },
    el('div', { class: 'pop-h' }, el('span', {}, '재생 속도'), val),
    chips, el('div', { class: 'spd-knob' }, kn),
    el('label', { class: 'pop-row' }, el('span', {}, '음정 유지', el('small', {}, '빠르게 해도 목소리가 높아지지 않게')), sw));
  paintChips(rate);
  openPopover(anchor, box);
}

function refreshPresetChips() {
  document.querySelectorAll('#presetChips .chip').forEach(c => c.setAttribute('aria-pressed', 'false'));
}
function refreshFxHeader() {
  syncFx();
  updateBadges();
}
function applySoundPreset(pr, { quiet = false } = {}) {
  for (const def of FX) if (def.id !== 'limiter') fxState(def.id).on = false;
  for (const [id, p] of Object.entries(pr.fx)) { const st = fxState(id); st.on = true; st.p = { ...defaultParams(FX_BY_ID[id]), ...p }; }
  if (pr.eqOff) S.eq.on = false;
  S.fxOn = true; S.preset = pr.id;
  engine.applyAll(S.fx, S.eq, false);
  saveSettings(); syncFx(); if (pr.eqOff) renderEq(); renderSpeed(); updateBadges();
  if (!quiet) toast(pr.id === 'off' ? '모든 음장 효과를 껐어요' : `음장 프리셋 '${pr.name}'`);
}
async function saveUserPreset() {
  const name = await dialog({ title: '지금 설정 저장', text: '켜 둔 음장 효과와 이퀄라이저를 프리셋으로 저장해요.', input: '내 프리셋 ' + (userPresets.length + 1), okText: '저장' });
  if (!name) return;
  const up = { id: 'u' + Date.now(), name: String(name).slice(0, 20), fx: JSON.parse(JSON.stringify(S.fx)), eq: JSON.parse(JSON.stringify(S.eq)) };
  userPresets.push(up); store(LS.pre, userPresets);
  S.preset = up.id; saveSettings(); renderFx();
  toast(`'${up.name}' 저장했어요`);
}
function applyUserPreset(up, { quiet = false } = {}) {
  S.fx = JSON.parse(JSON.stringify(up.fx)); S.eq = JSON.parse(JSON.stringify(up.eq));
  FX.forEach(d => fxState(d.id));
  S.fxOn = true; S.preset = up.id;
  engine.applyAll(S.fx, S.eq, false);
  saveSettings(); syncFx(); renderEq(); renderSpeed(); updateBadges();
  if (!quiet) toast(`'${up.name}' 적용`);
}
async function deleteUserPreset(up) {
  const ok = await dialog({ title: '프리셋 삭제', text: `'${up.name}'을(를) 삭제할까요?`, okText: '삭제' });
  if (!ok) return;
  userPresets = userPresets.filter(x => x !== up); store(LS.pre, userPresets);
  if (S.preset === up.id) S.preset = null;
  saveSettings(); renderFx();
}

/* ======================= 화면: 이퀄라이저 ======================= */
function biquadDb(type, f0, gainDb, f, sr) {
  const A = Math.pow(10, gainDb / 40), w0 = 2 * Math.PI * f0 / sr, cw = Math.cos(w0), sw = Math.sin(w0);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'peaking') { const al = sw / (2 * 1.1); b0 = 1 + al * A; b1 = -2 * cw; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cw; a2 = 1 - al / A; }
  else {
    const al = sw / 2 * Math.SQRT2, s = 2 * Math.sqrt(A) * al;
    if (type === 'lowshelf') { b0 = A * ((A + 1) - (A - 1) * cw + s); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - s); a0 = (A + 1) + (A - 1) * cw + s; a1 = -2 * ((A - 1) + (A + 1) * cw); a2 = (A + 1) + (A - 1) * cw - s; }
    else { b0 = A * ((A + 1) + (A - 1) * cw + s); b1 = -2 * A * ((A - 1) + (A + 1) * cw); b2 = A * ((A + 1) + (A - 1) * cw - s); a0 = (A + 1) - (A - 1) * cw + s; a1 = 2 * ((A - 1) - (A + 1) * cw); a2 = (A + 1) - (A - 1) * cw - s; }
  }
  const w = 2 * Math.PI * f / sr, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2), dr = a0 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}
function drawCurve() {
  const c = $('eqCurve'); if (!c || !c.clientWidth) return;
  const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  const cs = getComputedStyle(document.documentElement);
  const line = cs.getPropertyValue('--line2').trim(), faint = cs.getPropertyValue('--faint').trim(), ink = g.createLinearGradient(0, 0, w, 0);
  ['--l1', '--l2', '--l3'].forEach((k, i) => ink.addColorStop(i / 2, cs.getPropertyValue(k).trim()));
  const sr = 48000, N = Math.max(80, Math.floor(w / 3)), R = 15;
  const xOf = f => Math.log(f / 20) / Math.log(1000) * w, yOf = db => h / 2 - db / R * (h / 2 - 8);
  g.strokeStyle = line; g.lineWidth = 1; g.font = '10px system-ui'; g.fillStyle = faint;
  for (const f of [100, 1000, 10000]) { const x = Math.round(xOf(f)) + .5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillText(f >= 1000 ? f / 1000 + 'k' : f, x + 3, h - 4); }
  for (const d of [-12, -6, 0, 6, 12]) { const y = Math.round(yOf(d)) + .5; g.globalAlpha = d === 0 ? 1 : .45; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
  g.globalAlpha = 1;
  const pts = [];
  for (let k = 0; k < N; k++) {
    const f = 20 * Math.pow(1000, k / (N - 1));
    let db = S.eq.p.preamp || 0;
    EQ_FREQS.forEach((f0, i) => {
      const type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      db += biquadDb(type, i === 0 ? 45 : i === EQ_FREQS.length - 1 ? 12000 : f0, S.eq.p['b' + i] || 0, f, sr);
    });
    pts.push([xOf(f), yOf(clamp(db, -R, R))]);
  }
  g.beginPath(); g.moveTo(0, yOf(0)); pts.forEach(([x, y]) => g.lineTo(x, y)); g.lineTo(w, yOf(0)); g.closePath();
  g.fillStyle = ink; g.globalAlpha = .2; g.fill();
  g.beginPath(); pts.forEach(([x, y], k) => k ? g.lineTo(x, y) : g.moveTo(x, y));
  g.strokeStyle = ink; g.lineJoin = 'round'; g.globalAlpha = .22; g.lineWidth = 8; g.stroke(); g.globalAlpha = 1; g.lineWidth = 2.6; g.stroke();      // 넓고 옅은 선 = 곡선을 감싼 빛
}
function vSlider({ min, max, step, value, label, onInput }) {
  const root = el('div', { class: 'vs', tabindex: '0', role: 'slider', 'aria-label': label, 'aria-valuemin': min, 'aria-valuemax': max, 'aria-orientation': 'vertical' });
  const fill = el('div', { class: 'fill' }), th = el('div', { class: 'th' });
  root.append(el('div', { class: 'tr' }), el('div', { class: 'zero' }), fill, th);
  let v = value;
  const pos = p => `calc(9px + ${p} * (100% - 18px))`;
  let last = Math.round(value);
  const paint = () => {
    const p = (v - min) / (max - min), z = (0 - min) / (max - min);
    th.style.top = pos(1 - p);
    fill.style.top = pos(1 - Math.max(p, z)); fill.style.bottom = pos(Math.min(p, z));
    if (v === 0 && last !== 0) haptic('tick');            // 0 dB 를 지날 때 손끝에 '톡'
    last = v;
    root.setAttribute('aria-valuenow', v); root.setAttribute('aria-valuetext', (v > 0 ? '+' : '') + v + ' dB');
  };
  const set = nv => { nv = clamp(Math.round(nv / step) * step, min, max); if (nv === v) return; v = nv; paint(); onInput(v); };
  const fromY = y => { const r = root.getBoundingClientRect(); return min + clamp(1 - (y - r.top - 9) / (r.height - 18), 0, 1) * (max - min); };
  root.addEventListener('pointerdown', e => { root.setPointerCapture(e.pointerId); set(fromY(e.clientY)); e.preventDefault(); root.focus({ preventScroll: true }); });
  root.addEventListener('pointermove', e => { if (root.hasPointerCapture(e.pointerId)) set(fromY(e.clientY)); });
  root.addEventListener('keydown', e => {
    const k = e.key;
    if (k === 'ArrowUp' || k === 'ArrowRight') set(v + step); else if (k === 'ArrowDown' || k === 'ArrowLeft') set(v - step);
    else if (k === 'PageUp') set(v + 3); else if (k === 'PageDown') set(v - 3); else if (k === 'Home') set(max); else if (k === 'End') set(min);
    else return;
    e.preventDefault();
  });
  root.addEventListener('dblclick', () => set(0));
  paint();
  return root;
}
const fmtDb = v => (v > 0 ? '+' : '') + (+v).toFixed(1);
function eqTouch() { if (!S.eq.on) { S.eq.on = true; engine.setEnabled('eq', true); const sw = $('eqSwitch'); if (sw) { sw.setAttribute('aria-checked', 'true'); setText($('eqHint'), '사용 중'); } $('paneEq').classList.remove('eqoff'); } }
function applyEqPreset(id) {
  const pr = EQ_PRESETS.find(p => p[0] === id); if (!pr) return;
  pr[2].forEach((v, i) => { S.eq.p['b' + i] = v; engine.setParam('eq', 'b' + i, v); });
  S.eq.preset = id; if (S.preset) S.preset = null;
  eqTouch(); saveSettings(); renderEq();
}
function renderEq() {
  if (!BUILT.eq) return;
  const pane = $('paneEq');
  pane.classList.toggle('eqoff', !S.eq.on);
  const sw = switchEl(S.eq.on, v => { S.eq.on = v; engine.setEnabled('eq', v); pane.classList.toggle('eqoff', !v); setText($('eqHint'), v ? '사용 중' : '사용 안 함'); saveSettings(); }, '이퀄라이저 사용');
  sw.id = 'eqSwitch';
  const opts = EQ_PRESETS.map(([id, name]) => [id, name]);
  if (S.eq.preset === 'custom') opts.push(['custom', '사용자 설정']);
  const bands = el('div', { class: 'eqbands' });
  EQ_FREQS.forEach((f, i) => {
    const out = el('output', {}, fmtDb(S.eq.p['b' + i]));
    bands.append(el('div', { class: 'band' }, out,
      vSlider({ min: -12, max: 12, step: 0.5, value: S.eq.p['b' + i], label: `${f >= 1000 ? f / 1000 + 'k' : f}Hz`, onInput: v => {
        S.eq.p['b' + i] = v; engine.setParam('eq', 'b' + i, v); out.textContent = fmtDb(v);
        if (S.eq.preset !== 'custom') { S.eq.preset = 'custom'; const sel = pane.querySelector('select'); if (sel && !sel.querySelector('[value=custom]')) sel.append(el('option', { value: 'custom' }, '사용자 설정')); if (sel) sel.value = 'custom'; }
        eqTouch(); saveSettings(); drawCurve();
      } }),
      el('label', {}, f >= 1000 ? f / 1000 + 'k' : String(f))));
  });
  const preOut = el('output', {}, fmtDb(S.eq.p.preamp) + ' dB');
  pane.replaceChildren(
    el('div', { class: 'eqtop master' }, el('div', { class: 'tt' }, el('div', { class: 'label' }, '10밴드 이퀄라이저'), el('div', { class: 'hint', id: 'eqHint' }, S.eq.on ? '사용 중' : '사용 안 함')), el('span', { class: 'sp' }), sw),
    el('div', { class: 'eqtop' }, selectEl(opts, S.eq.preset, id => { if (id !== 'custom') applyEqPreset(id); }), el('span', { class: 'sp' }),
      el('button', { class: 'btn ghost', onclick: () => applyEqPreset('flat') }, '초기화')),
    el('canvas', { class: 'eqcurve', id: 'eqCurve' }),
    bands,
    el('div', { class: 'row2' }, el('label', {}, '프리앰프'),
      rangeEl({ min: -12, max: 12, step: 0.5, value: S.eq.p.preamp, center: 0, label: '프리앰프', onReset: () => 0, onInput: v => { S.eq.p.preamp = v; engine.setParam('eq', 'preamp', v); preOut.textContent = fmtDb(v) + ' dB'; eqTouch(); saveSettings(); drawCurve(); } }),
      preOut),
    el('p', { class: 'about', style: 'margin-top:14px' }, '막대를 두 번 누르면 0 dB로 돌아가요. 크게 올릴 때는 프리앰프를 조금 낮추면 소리가 찌그러지지 않아요.'));
  if (NAV.view === 'eq') requestAnimationFrame(drawCurve);
}
new ResizeObserver(() => { if (NAV.view === 'eq') drawCurve(); }).observe($('paneEq'));

/* ======================= 화면: 설정 =======================
   갤럭시 설정처럼 첫 화면에는 묶음만 보이고(그림 · 이름 · 지금 어떻게 되어 있는지 한 줄), 누르면 그 묶음의 설정이 열린다.
   폰: 목록(set) → 묶음(sub) 으로 들어감. 넓은 화면(PC · 펼친 폴드 · 태블릿): 왼쪽 목록 · 오른쪽 내용의 두 쪽 */
/** 설정 한 판: 제목(없어도 됨) + 유리판 하나 */
const sgroup = (title, ...rows) => el('div', { class: 'sgroup' }, title ? el('h3', {}, title) : null, el('div', { class: 'gc' }, ...rows));
function srow(title, hint, ...ctl) { return el('div', { class: 'srow' }, el('div', { class: 'tt' }, title, hint ? el('small', {}, hint) : null), ...ctl); }
const SPLIT_MQ = matchMedia('(min-width: 640px) and (min-height: 481px)');      // css/app.css 의 두 쪽 배치와 같은 조건
const split = () => SPLIT_MQ.matches;
/** page: 열려 있는(마지막에 연) 묶음 · picked: 사용자가 골라서 연 것인지 · sys: 이 기기에서 되는 것들 · still: 스스로 고친 값이라 다시 만들지 않아도 될 때 */
const SETV = { page: 'play', picked: false, sys: {}, still: false };
const onOff = v => (v ? '켬' : '끔');
/** 묶음들: 가까운 것끼리 한 판에. sum = 목록에 보이는 한 줄(지금 값), lit = 그 줄을 강조할 때, has = 이 기기에 있는 묶음인지, c = 그림의 색 */
const SETS = [[
  { id: 'play', ic: 'play', c: ['#2f62ff', '#1583e0'], name: '재생', body: pagePlay,
    sum: () => `볼륨 ${Math.round(S.volume * 100)}% · 크로스페이드 ${S.crossfade ? S.crossfade + '초' : '끔'} · 이어 듣기 ${onOff(S.resume)}` },
  { id: 'sleep', ic: 'moon', c: ['#4f56e8', '#8a5cf6'], name: '수면 타이머', body: pageSleep, lit: () => !!(P.sleepEnd || P.sleepAt), sum: () => sleepLine() || '꺼짐 · 정한 시간이 지나면 서서히 멈춰요' },
  { id: 'out', ic: 'headphones', c: ['#0b8f86', '#1d9e63'], name: '소리 출력', body: pageOut, sum: () => `${outName()} · 고음질 출력(DAC)` },
], [
  { id: 'look', ic: 'palette', c: ['#ee6a2c', '#ea4b80'], get name() { return SETV.sys.haptic ? '화면 · 진동' : '화면'; }, body: pageLook,
    sum: () => `테마 ${THEMES[S.theme]} · 강조 색 ${accentName()} · 유리 ${GLASSES[S.glass]}` },
  { id: 'lyr', ic: 'lyrics', c: ['#e2438a', '#9a4fe8'], name: '가사', body: pageLyr,
    sum: () => `자동으로 찾기 ${onOff(S.lyrAuto)} · ${platform.network ? `모바일 데이터 ${onOff(S.lyrOnData)}` : `자동으로 맞추기 ${onOff(S.lyrSync)}`}${SETV.sys.pip ? ' · 띄우기' : ''}` },
  { id: 'noti', ic: 'bell', c: ['#e5484d', '#e0702a'], name: '알림 · 위젯', body: pageNoti, has: Y => Y.card || Y.widgets || Y.tiles, sum: Y => [Y.card && '알림창 재생 버튼', Y.widgets && '위젯', Y.tiles && '빠른 설정 버튼'].filter(Boolean).join(' · ') },
], [
  { id: 'upd', ic: 'import', c: ['#128a4c', '#4d9425'], name: '업데이트', body: pageUpd, has: () => !!platform.update, lit: () => updNew(), sum: () => (updNew() ? updateHint().split(' — ')[0] : `지금 버전 ${VERSION} · 자동 업데이트 ${onOff(S.autoUpdate)}`) },
  { id: 'reset', ic: 'reset', c: ['#66708a', '#7c8599'], name: '초기화', body: pageReset, sum: () => '음장 효과 · 이퀄라이저 · 모든 설정' },
  { id: 'about', ic: 'info', c: ['#4a6fa5', '#5b7fb8'], name: '앱 정보', body: pageAbout, sum: () => `울림 ${VERSION} · 오픈소스 라이선스` },
]];
const SET_BY = Object.fromEntries(SETS.flat().map(s => [s.id, s]));
/** 묶음의 내용이 지금 보이는지 (id 를 주면 그 묶음인지까지) */
const setOpen = id => (NAV.view === 'sub' || (NAV.view === 'set' && split())) && (!id || SETV.page === id);
/** 설정의 한 묶음 열기 */
function openSet(id) {
  const same = SETV.page === id;
  SETV.page = SET_BY[id] ? id : 'play'; SETV.picked = true;
  if (!split() || NAV.view !== 'set') { go('sub'); return; }
  if (same) return;
  renderSettings(); scroller.scrollTop = 0;
  if (!reduced() && uiOn()) animate($('setPage'), [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EASE.out });
}
/** 보이는 것만 지금 값으로 다시 (안 보이는 화면은 들어갈 때 새로 만듦) */
function renderSettings() {
  if (SETV.still || (NAV.view !== 'set' && NAV.view !== 'sub')) return;
  SETV.sys = (platform.sys && platform.sys()) || {};
  if (NAV.view === 'set') renderSetList();
  if (setOpen()) renderSetPage();
}
function renderSetList() {
  const box = $('paneSet'), Y = SETV.sys, had = box.contains(document.activeElement) && document.activeElement.dataset.set;
  box.replaceChildren(...SETS.map(g => g.filter(s => !s.has || s.has(Y))).filter(g => g.length).map(g => el('div', { class: 'gc setcard' }, ...g.map(s =>
    el('button', { class: 'setrow', 'data-set': s.id, onclick: () => openSet(s.id) },
      el('i', { class: 'setic', style: `--c:linear-gradient(140deg, ${s.c.join(', ')})` }, solidIcon(s.ic)),
      el('span', { class: 'tt' }, el('b', {}, s.name), el('small')), icon('chev', 'go'))))));
  setSums();
  if (had) { const b = box.querySelector(`[data-set="${had}"]`); if (b) b.focus({ preventScroll: true }); }
}
/** 목록의 줄은 그대로 두고, 한 줄 설명과 고른 자리만 지금 값으로 */
function setSums() {
  for (const b of $('paneSet').querySelectorAll('[data-set]')) {
    const s = SET_BY[b.dataset.set], on = split() && s.id === SETV.page, t = b.querySelector('small');
    t.textContent = s.sum(SETV.sys); t.classList.toggle('lit', !!(s.lit && s.lit()));
    b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false');
  }
}
function renderSetPage() {
  const s = SET_BY[SETV.page], page = $('setPage'), host = split() ? $('setCols') : $('viewSub');
  if (page.parentElement !== host) host.append(page);
  $('setName').textContent = s.name;
  $('paneSub').replaceChildren(...s.body(SETV.sys).filter(Boolean));
}
// 두 쪽 화면: 오른쪽에서 무엇이든 바꾸면 왼쪽 목록의 한 줄 설명도 따라 바뀜
for (const ev of ['click', 'input', 'change']) $('setPage').addEventListener(ev, () => { if (NAV.view === 'set') setTimeout(setSums, 0); });
/** 폴드를 펴고 접거나 창 크기를 바꾸면: 들어와 있던 묶음 ↔ 두 쪽 */
SPLIT_MQ.addEventListener('change', () => {
  if (split() && NAV.view === 'sub') go('set', { motion: false });
  else if (!split() && NAV.view === 'set' && SETV.picked) go('sub', { motion: false });
  else renderSettings();
});

/* ---------- 재생 ---------- */
function pagePlay(Y) {
  const cfOut = el('output', {}, S.crossfade ? S.crossfade + '초' : '끔'), volOut = el('output', {}, Math.round(S.volume * 100) + '%');
  const setVol = rangeEl({ min: 0, max: 100, step: 1, value: Math.round(S.volume * 100), label: '볼륨', onInput: v => { S.volume = v / 100; S.muted = false; engine.setVolume(S.volume, false); saveSettings(); renderVolume(); } });
  setVol.id = 'setVol';
  return [
    sgroup('',
      srow('볼륨', '앱 안에서의 음량', setVol, volOut),
      srow('크로스페이드', '곡이 바뀔 때 앞뒤 곡을 겹쳐서 자연스럽게', rangeEl({ min: 0, max: 12, step: 1, value: S.crossfade, label: '크로스페이드', onInput: v => { S.crossfade = v; cfOut.textContent = v ? v + '초' : '끔'; saveSettings(); } }), cfOut)),
    sgroup('이어서 듣기',
      srow('이어 듣기', '다시 열면 마지막 곡의 그 위치부터', switchEl(S.resume, v => { S.resume = v; saveSettings(); }, '이어 듣기')),
      Y.handoff ? srow('다른 기기에서 이어 듣기', '같은 구글 계정의 태블릿이 가까이 있으면 듣던 곡 정보를 넘겨 그 기기의 울림에서 이어 들어요 (안드로이드 17 · 음악 파일은 그 기기에도 있어야 해요)',
        switchEl(S.handoff !== false, v => { S.handoff = v; saveSettings(); platform.opt('handoff', v); }, '다른 기기에서 이어 듣기')) : null),
  ];
}
/* ---------- 수면 타이머 ---------- */
const sleepLine = () => (P.sleepEnd ? '지금 곡이 끝나면 멈춰요' : P.sleepAt ? `${new Date(P.sleepAt).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' })}에 멈춰요` : '');
const sleepHint = () => sleepLine() || '고른 시간이 지나면 소리를 서서히 줄이며 멈춰요';
function pageSleep(Y) {
  const where = Y.promoted ? (Y.oneui ? '상태 표시줄 · 잠금 화면의 나우 바' : '상태 표시줄 · 잠금 화면') : '알림', shut = Y.live === 'blocked';
  return [
    sgroup('', srow('수면 타이머', el('span', { id: 'sleepHint' }, sleepHint()),
      segmented([[0, '끔'], [15, '15분'], [30, '30분'], [60, '1시간'], [90, '1시간 30분'], ['end', '이 곡까지']], P.sleepEnd ? 'end' : P.sleepAt ? P.sleepMin : 0,
        v => { SETV.still = true; setSleep(v); SETV.still = false; $('sleepHint').textContent = sleepHint(); }))),
    Y.live ? sgroup('남은 시간', srow(Y.promoted ? '수면 타이머를 실시간 정보로' : '수면 타이머 알림', `남은 시간을 ${where}에 띄우고, 거기서 15분 더 · 끄기를 눌러요${shut ? ' · 지금은 시스템 설정에서 꺼져 있어요' : ''}`,
      shut ? sysBtn('설정 열기', 'liveSettings') : null, switchEl(S.liveSleep !== false, v => { S.liveSleep = v; saveSettings(); platform.opt('liveSleep', v); }, '수면 타이머 알림'))) : null,
  ];
}
/* ---------- 화면 · 진동 ---------- */
const THEMES = { system: '시스템', dark: '어둡게', light: '밝게' }, GLASSES = { auto: '자동', light: '은은하게', rich: '진하게', off: '끔' };
function pageLook(Y) {
  return [
    sgroup('',
      srow('테마', null, segmented(Object.entries(THEMES), S.theme, v => { S.theme = v; saveSettings(); applyTheme(); })),
      srow('강조 색', el('span', { id: 'accentHint' }, accentHint()), accentPicker())),
    sgroup('효과',
      srow('유리 효과', el('span', { id: 'glassHint' }, glassHint()),
        segmented([['auto', '자동'], ['light', '은은하게'], ['rich', '진하게'], ['off', '끄기']], S.glass, v => { S.glass = v; saveSettings(); setGlass(v); $('glassHint').textContent = glassHint(); })),
      srow('움직이는 그림', narrow() ? '재생 화면의 물결 막대 · 끄면 배터리를 더 아껴요' : '왼쪽 메뉴의 스펙트럼 막대 · 끄면 배터리를 더 아껴요', switchEl(S.viz !== false, v => { S.viz = v; saveSettings(); if (!v) for (const x of VZ) { x.bars.fill(0); drawViz(x, true); } startViz(); }, '움직이는 그림'))),
    Y.haptic ? sgroup('진동', srow('진동으로 알려 주기', '메뉴 · 스위치 · 곡 넘기기에 짧은 진동 (휴대폰의 터치 진동 설정을 따라요)', switchEl(S.haptic !== false, v => { S.haptic = v; saveSettings(); if (v) haptic('on'); }, '진동으로 알려 주기'))) : null,
  ];
}
/** '자동' 인데 유리가 꺼져 있으면 그 까닭과 켜는 법을 */
const glassHint = () => {
  const why = glassWhy();
  if (!why) return '재생 화면은 늘 진하게 · 자동은 은은하게 보이다가 배터리를 아낄 때(절약 모드 · 20% 이하) 꺼져요';
  return `${why === 'saving' ? '배터리를 아끼느라' : platform.name === 'electron' ? 'Windows 설정의 [투명 효과]가 꺼져 있어' : '시스템 설정에서 투명 효과를 줄여 두어'} 지금은 꺼져 있어요 · 늘 켜 두려면 [은은하게]나 [진하게]를 골라 주세요`;
};
/* 강조 색 고르기 */
const accentName = () => ({ system: '시스템', album: '앨범', custom: '직접' }[S.accent] || (ACCENTS[S.accent] || ACCENTS.blue).name);
const accentHint = () => ({ system: platform.name === 'android' ? '배경화면에서 뽑은 시스템 색을 따라가요' : 'Windows 의 강조 색을 따라가요', album: '지금 듣는 곡의 앨범 색으로 바뀌어요', custom: '직접 고른 색을 양옆으로 이어 그라데이션으로 만들었어요' }[S.accent] || `${(ACCENTS[S.accent] || ACCENTS.blue).mix} 그라데이션이에요`);
const customFill = () => (S.accentColor ? gradOf(ramp(S.accentColor)) : `conic-gradient(from 90deg, ${['sunset', 'green', 'blue', 'violet', 'pink'].map(k => ACCENTS[k].c[1]).join(', ')}, ${ACCENTS.sunset.c[1]})`);
function setAccent(id, color) {
  S.accent = id; if (color) S.accentColor = color;
  saveSettings(); applyTheme();
  const box = $('swatches');
  if (!box) return;
  for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.ac === id));
  box.querySelector('[data-ac=custom] .bead').style.setProperty('--sw', customFill());
  $('accentHint').textContent = accentHint(); setSums();
}
const gradOf = c => `linear-gradient(125deg, ${c.join(', ')})`;
function accentPicker() {
  const sw = (id, name, title, fill, ic = null) => el('button', { class: 'swatch', 'data-ac': id, 'aria-pressed': String(S.accent === id), 'aria-label': title, title, onclick: () => (id === 'custom' ? pickColor() : setAccent(id)) },
    el('i', { class: 'bead', style: `--sw:${fill}` }, ic ? icon(ic) : null), el('small', {}, name));
  return el('div', { class: 'swatches', id: 'swatches' },
    ...Object.entries(ACCENTS).map(([id, a]) => sw(id, a.name, `${a.name} (${a.mix})`, gradOf(a.c))),
    SYS.color ? sw('system', '시스템', '시스템 색', gradOf(ramp(SYS.color)), platform.name === 'android' ? 'phone' : 'pc') : null,
    sw('album', '앨범', '앨범 색', gradOf(ramp(P.color || '#8892a0')), 'note'),
    sw('custom', '직접', '직접 고르기', customFill(), 'pipette'));
}
/** 화면의 아무 곳에서나 색 뽑기: 안드로이드 17 의 시스템 스포이트 · PC 의 EyeDropper, 없으면 보통 색 고르기 창 */
async function pickColor() {
  try {
    if (platform.eyeDropper) { const c = await platform.eyeDropper(); if (c) setAccent('custom', c); return; }
    if (window.EyeDropper) { const x = await new EyeDropper().open(); if (x && x.sRGBHex) setAccent('custom', x.sRGBHex); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const inp = el('input', { type: 'color', value: S.accentColor || ACCENTS.blue.c[1], class: 'hidecolor' });
  document.body.append(inp);
  inp.onchange = () => { setAccent('custom', inp.value); inp.remove(); };
  inp.oncancel = () => inp.remove();
  inp.click();
}
/* ---------- 가사 ---------- */
function pageLyr(Y) {
  return [
    sgroup('찾기',
      srow('인터넷에서 가사 자동으로 찾기', '곡이 바뀌면 제목 · 가수 · 앨범 · 길이로 LRCLIB(lrclib.net)와 다른 사용자들이 고른 가사 목록에서 찾아요 · 앱을 보고 있지 않을 때(백그라운드 재생)는 찾지 않아요', switchEl(S.lyrAuto, v => { S.lyrAuto = v; saveSettings(); }, '가사 자동으로 찾기')),
      platform.network ? srow('모바일 데이터에서 가사 불러오기', '끄면 모바일 데이터로 연결돼 있을 때는 가사를 자동으로 찾지 않아요 (와이파이에 연결되면 찾아요 · 가사 화면의 [지금 찾기]는 언제든 돼요)',
        switchEl(S.lyrOnData, v => { S.lyrOnData = v; saveSettings(); const t = list[P.index]; if (v && t && LY.state === 'data') loadLyrics(t); }, '모바일 데이터에서 가사 불러오기')) : null),
    sgroup('보기',
      srow('싱크 없는 가사 자동으로 맞추기', '시간 정보가 없는 가사는 노래를 한 번 분석해 줄마다 시간을 맞춰 따라 넘어가게 해요 (곡마다 한 번, 결과는 이 기기에만 저장)',
        switchEl(S.lyrSync, v => { S.lyrSync = v; saveSettings(); const t = list[P.index]; if (t && LY.key === t.key) loadLyrics(t); }, '싱크 없는 가사 자동으로 맞추기')),
      Y.pip ? srow('다른 앱으로 갈 때 가사 띄우기', '재생 화면을 보다가 홈으로 나가면 가사가 작은 창으로 떠 있어요 · 재생 화면의 단추로도 띄울 수 있어요', switchEl(!!S.pipAuto, v => { S.pipAuto = v; saveSettings(); pushPip(); }, '다른 앱으로 갈 때 가사 띄우기')) : null),
    sgroup('함께 쓰기',
      srow('내가 고른 가사를 다른 사용자와 나누기', '직접 고르거나 틀렸다고 한 가사를 자동으로 알려, 여러 사람이 고른 가사가 모두의 앱에 나와요. 곡 제목 · 가수 · 길이와 가사 번호만 익명으로 보내요.', switchEl(S.lyrShare, v => { S.lyrShare = v; saveSettings(); if (v) flushFeedback().catch(() => {}); }, '고른 가사 나누기'))),
  ];
}
/* ---------- 알림 · 위젯 (안드로이드 · One UI): 이 버전에서 되는 것만 보임 ---------- */
const sysAct = (what, arg) => { if (!platform.sysAct(what, arg)) toast('이 기기에서는 열 수 없어요'); };
const sysBtn = (label, what, arg) => el('button', { class: 'btn', onclick: () => sysAct(what, arg) }, label);
function pageNoti(Y) {
  const own = S.ownCard !== false, off = own && Y.card === 'blocked';
  return [
    Y.card ? sgroup('알림창', srow('알림창 재생 버튼', !own ? '안드로이드가 그리는 플레이어예요 · 재생 버튼 그림은 시스템이 정해서 바꿀 수 없어요'
      : off ? '울림의 알림이 꺼져 있어 지금은 시스템 플레이어로 나와요 · 알림을 켜면 울림 모양으로 바뀌어요' : '울림 아이콘과 앨범 색으로 그린 알림이에요 · 재생바를 누르면 그 자리부터 들어요 · 화면이 잠긴 동안에는 시스템 플레이어로 나와요',
    off ? sysBtn('설정 열기', 'liveSettings') : null,
    segmented([['own', '울림 모양'], ['system', '시스템 플레이어']], own ? 'own' : 'system', v => { S.ownCard = v === 'own'; saveSettings(); platform.opt('ownCard', S.ownCard); setTimeout(renderSettings, 480); }))) : null,
    Y.widgets ? sgroup('위젯',
      srow('홈 화면 위젯', '재생 · 음장 프리셋을 홈 화면에서 바로 · 크기를 바꾸면 배치도 바뀌어요', sysBtn('추가', 'pinWidget')),
      srow('위젯 바탕', '색은 지금 듣는 곡의 앨범 색을 따라가요', segmented([['solid', '진하게'], ['half', '반투명'], ['glass', '유리']], S.widBg || 'solid', v => { S.widBg = v; saveSettings(); pushWidgets(); })),
      Y.lockWidget ? srow('잠금 화면 위젯', '잠금 화면을 길게 눌러 편집 → 위젯에서 울림을 골라 주세요 (One UI 9)') : null,
      Y.coverWidget ? srow('커버 화면 위젯', '접은 채로 듣기: 설정 → 커버 화면 → 위젯에서 울림을 켜 주세요') : null) : null,
    Y.tiles ? sgroup('빠른 설정', srow('빠른 설정 버튼', '알림창을 내려 재생 · 음장을 바로 켜고 꺼요', sysBtn('재생', 'addTile', 'play'), sysBtn('음장', 'addTile', 'fx'))) : null,
  ];
}
/* ---------- 업데이트 · 초기화 · 앱 정보 ---------- */
function pageUpd() {
  return [sgroup('',
    srow(`지금 버전 ${VERSION}`, updateHint(), el('button', { class: 'btn' + (UPD.state === 'available' ? ' primary' : ''), id: 'updCheckBtn', onclick: () => (UPD.state === 'available' ? openUpdateDownload() : checkUpdate({ manual: true })) }, UPD.state === 'available' ? '받기' : '업데이트 확인')),
    srow('자동 업데이트', platform.name === 'android' ? '새 버전이 나오면 알려 줘요 — [받기]를 누르면 브라우저에서 받아 설치해요' : '새 버전을 알아서 받아 두었다가 앱을 닫을 때 설치해요',
      switchEl(S.autoUpdate, v => { S.autoUpdate = v; saveSettings(); if (v) checkUpdate(); else discardUpdate(); }, '자동 업데이트')))];
}
function pageReset() {
  return [sgroup('',
    srow('음장 효과 · 이퀄라이저 초기화', '모든 효과를 끄고 기본값으로', el('button', { class: 'btn', onclick: resetSound }, '초기화')),
    srow('모든 설정 초기화', '재생목록은 그대로 두고 설정만', el('button', { class: 'btn', onclick: resetAll }, '초기화')))];
}
function pageAbout() {
  const p = (name, text) => el('div', { class: 'srow about' }, el('div', {}, el('b', {}, name), el('br'), text));
  return [
    el('div', { class: 'aboutapp' }, el('img', { src: isDark() ? 'img/icon-dark.png' : 'img/icon.png', alt: '' }), el('b', {}, '울림'), el('span', {}, `버전 ${VERSION}`)),
    sgroup('',
      srow('GitHub', `github.com/${REPO}`, el('button', { class: 'btn', onclick: () => openExternal(`https://github.com/${REPO}`) }, '열기')),
      srow('오픈소스 라이선스', 'Signalsmith Stretch (MIT) · FFmpeg (LGPL 2.1 이상)', el('button', { class: 'btn', onclick: showLicenses }, '보기'))),
    sgroup('울림을 이루는 것',
      p('음장 엔진', '브라우저 엔진(Chromium)에 들어 있는 네이티브 오디오 처리(컨볼루션 잔향 · HRTF 입체음향 · 다이내믹스 · 필터, 2~4배 오버샘플링)로 만들어 끊김이 없어요. 공개된 기법: bs2b 헤드폰 크로스피드(MIT), RBJ 오디오 EQ 필터 공식, MaxxBass 방식 가상 저음, 크리스탈라이저 등.'),
      p('키 조절 · 코덱', '키 조절은 Signalsmith Stretch(MIT), 코덱 엔진은 FFmpeg 7.1.1(LGPL 2.1 이상 — 고치지 않고 wasm 으로 빌드, 소스 · 빌드 방법은 GitHub 의 codec 폴더와 릴리스 페이지)으로 DSD · APE · WavPack · ALAC · AIFF · WMA 등을 풀어요.'),
      p('가사', 'LRCLIB(lrclib.net) — 사용자들이 함께 만드는 무료 공개 가사 데이터베이스에서 가져오고, 음악 파일에 들어 있는 가사와 같은 이름의 .lrc 파일도 읽어요.'),
      p('동작 환경', `${platform.name === 'android' ? 'Android System WebView' : platform.name === 'electron' ? 'Electron · Chromium' : '브라우저'} 위에서 Web Audio API로 동작해요.`)),
  ];
}
/* ---------- 소리 출력 · 고음질 출력 (DAC) ---------- */
const OUT = { info: null, sinks: null, last: [] };
const OUT_ICON = { usb: 'headphones', wired: 'headphones', bt: 'bluetooth', ble: 'bluetooth', hearing: 'hearing', hdmi: 'cast', cast: 'cast' };
/** 재생 화면 · 재생 막대의 '출력 장치' 단추: 지금 소리가 나가는 곳의 그림 */
function renderOutBtn() {
  const A = platform.audioOut, has = !!A && !!(A.openSwitcher || (A.pickSink && engine.canPickSink));
  if (has && A.info && !OUT.info) OUT.info = A.info();
  const o = OUT.info && OUT.info.out, type = o ? o.type : 'speaker';
  for (const id of ['pOut', 'btnOut']) {
    const b = $(id); b.hidden = !has; if (!has) continue;
    setIcon(b, OUT_ICON[type] || 'speaker');
    b.title = o && type !== 'speaker' ? `출력 장치: ${o.name || OUT_NAMES[type] || ''}` : '출력 장치';
    b.classList.toggle('on', type !== 'speaker');
  }
}
/** 안드로이드: 시스템의 출력 전환 창 (블루투스 · 스마트싱스 · 캐스트까지). PC: 장치 목록 */
async function outputMenu(anchor) {
  const A = platform.audioOut;
  if (A.openSwitcher) { if (!A.openSwitcher()) toast('이 기기에서는 빠른 설정의 미디어 출력에서 바꿔 주세요'); return; }
  const sinks = (await listSinks()).filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications');
  openMenu(anchor, [[engine.sinkId ? 'speaker' : 'check', '시스템 기본 장치', () => useSink('')],
    ...sinks.map((d, i) => [engine.sinkId === d.deviceId ? 'check' : 'speaker', d.label || `출력 장치 ${i + 1}`, () => useSink(d.deviceId)])]);
}
async function useSink(v) {
  const lab = (OUT.sinks || []).find(x => x.deviceId === v);
  const ok = await engine.setSink(v === 'default' ? '' : v);
  if (!ok) { toast('그 장치로 바꾸지 못했어요'); return; }
  S.sink = v && v !== 'default' ? { id: v, label: lab ? lab.label : '' } : null; saveSettings();
  // 장치의 샘플레이트가 지금과 다르면: 다음에 열 때 그 장치에 맞춰 연다(앱 안 변환 없이)
  let hw = 0; try { const c = new AudioContext({ sinkId: v && v !== 'default' ? v : undefined }); hw = c.sampleRate; c.close(); } catch (e) { /* noop */ }
  toast(hw && hw !== engine.ctx.sampleRate ? `출력 장치를 바꿨어요 · 앱을 다시 열면 이 장치의 ${kHz(hw)}로 맞춰요` : '출력 장치를 바꿨어요');
  const sel = $('sinkSel'); if (sel) sel.value = engine.sinkId;
  renderOutput(); if (NAV.view === 'set') setSums();
}
const kHz = r => (r % 1000 ? (r / 1000).toFixed(1) : r / 1000) + 'kHz';
/** 파일 형식 한 줄: 'FLAC · 24bit · 96kHz · 무손실' */
function fmtLine(f) {
  if (!f) return '';
  const parts = [f.codec];
  if (f.dsd) parts.push((f.rate / 1e6).toFixed(1) + 'MHz 1bit');
  else { if (f.bits) parts.push(f.bits + 'bit'); if (f.rate) parts.push(kHz(f.rate)); }
  if (f.kbps) parts.push(f.kbps + 'kbps');
  if (f.ch > 2) parts.push(f.ch + '채널');
  parts.push(f.lossless || f.dsd ? '무손실' : '손실 압축');
  return parts.join(' · ');
}
async function curFmt() {
  const d = engine.deck, t = d.track;
  if (!t) return null;
  if (d.fmt) return d.fmt;
  if (d.codec) return null;                     // 코덱 엔진이 곧 알려 줌 (oninfo) — 파일을 한 번 더 열지 않음
  const info = await tagInfo(t).catch(() => null);
  return info && info.fmt ? info.fmt : null;
}
/** 지금 소리가 나가는 곳의 이름 (설정 목록 · 신호 경로) */
function outName() {
  const A = platform.audioOut;
  if (platform.name === 'android') { if (!OUT.info && A && A.info) OUT.info = A.info(); return OUT_NAMES[((OUT.info && OUT.info.out) || {}).type] || '출력 장치'; }
  const sinks = OUT.sinks || [], cur = sinks.find(x => x.deviceId === (engine.sinkId || 'default')) || sinks.find(x => x.deviceId === 'default');
  return (cur && cur.label) || (engine.sinkId ? '고른 출력 장치' : '시스템 기본 장치');
}
const OUT_NAMES = { usb: 'USB DAC', wired: '유선 이어폰', bt: '블루투스', ble: '블루투스 LE', hearing: '보청기', speaker: '휴대폰 스피커', hdmi: 'HDMI', cast: '다른 기기로 전송', other: '외부 장치' };
/** 재생 화면의 짧은 형식 표시: 'FLAC 24/96' · 'DSD64' · 'MP3 320k' (고해상도면 강조색) */
function shortFmt(f) {
  if (!f) return '';
  if (f.dsd) return f.codec;
  const r = f.rate ? (f.rate % 1000 ? (f.rate / 1000).toFixed(1) : f.rate / 1000) : '';
  if (f.lossless) return `${f.codec}${f.bits && r ? ` ${f.bits}/${r}` : r ? ` ${r}k` : ''}`;
  return f.kbps ? `${f.codec} ${Math.round(f.kbps)}k` : f.codec;
}
async function renderFmtTag() {
  const tag = $('pFmt');
  if (!tag) return;
  const f = await curFmt().catch(() => null);
  tag.textContent = shortFmt(f);
  tag.hidden = !tag.textContent;
  tag.classList.toggle('hr', !!f && (f.dsd || (f.lossless && ((f.bits || 0) >= 24 || (f.rate || 0) > 48000))));
  tag.title = f ? fmtLine(f) : '';
}
async function renderOutput() {
  renderFmtTag();
  const box = $('outPath');
  if (!box || !setOpen('out')) return;                     // 안 보이는 설정 화면은 고치지 않음 (들어갈 때 새로)
  const row = (k, v, hint) => el('div', { class: 'op-row' }, el('span', { class: 'op-k' }, k), el('span', { class: 'op-v' }, v, hint ? el('small', {}, hint) : null));
  const f = await curFmt().catch(() => null);
  const t = engine.deck.track, sr = engine.ctx.sampleRate;
  const fileLine = !t ? '곡을 재생하면 보여요' : fmtLine(f) || (t.name || '').split('.').pop().toUpperCase();
  let fileHint = '';
  if (f && f.dsd && engine.deck.codec && engine.deck.codec.out) fileHint = `DSD → ${kHz(engine.deck.codec.out.rate)} 24bit PCM으로 바꿔 재생 (무손실 FLAC으로 넘김)`;
  else if (engine.deck.codec) fileHint = '코덱 엔진(FFmpeg)으로 풀어 재생';
  const n = activeFxCount() + (S.eq.on ? 1 : 0), sp = engine.speed.rate !== 100;
  const procLine = `32bit 실수 · ${kHz(sr)}` + (engine.procOn ? ` · 음장 효과 ${n}개` : ' · 원음 그대로');
  let procHint = engine.procOn ? '효과를 모두 끄면 원음을 한 비트도 바꾸지 않고 내보내요' : '효과가 꺼져 있어 소리를 바꾸지 않아요' + (S.volume < 1 ? ' (볼륨만 디지털로 조절)' : '');
  if (f && f.rate && !f.dsd && f.rate !== sr) procHint = `파일 ${kHz(f.rate)} → ${kHz(sr)}로 고품질 변환 · ` + procHint;
  if (sp) procHint = `속도 ${(engine.speed.rate / 100).toFixed(2)}× · ` + procHint;
  let outLine = '', outHint = '';
  const o = OUT.info;
  if (platform.name === 'android' && o) {
    const d = o.out || {}, name = outName();
    outLine = name + (d.name && d.type !== 'speaker' && !d.name.includes(name) ? ` (${d.name})` : '');
    if (d.type === 'usb') {
      if (o.mixer) outLine += ` · ${o.mixer.bits}bit${o.mixer.float ? ' 실수' : ''} · ${kHz(o.mixer.rate)}`;
      outHint = !o.hires ? '안드로이드 14 이상에서는 DAC가 받는 최고 품질로 내보낼 수 있어요' : o.mode === 'off' ? '안드로이드 기본 형식으로 내보내요' : o.mixer ? 'DAC가 받는 최고 품질로 내보내요' : '이 DAC는 형식을 바꿀 수 없어요 (안드로이드 기본)';
    } else if (d.type === 'bt' || d.type === 'ble') outHint = '블루투스는 휴대폰과 이어폰이 고른 코덱(LDAC · aptX · AAC 등)으로 보내요';
    else outHint = `휴대폰 DAC · ${kHz(o.native || sr)}`;
  } else {
    outLine = outName();
    outHint = platform.name === 'electron' ? `Windows 공유 모드 · ${kHz(sr)} 32bit 실수로 보냄 — 장치 형식은 Windows 소리 설정에서` : `${kHz(sr)} 32bit 실수`;
  }
  OUT.last = [row('파일', fileLine, fileHint), el('div', { class: 'op-arrow' }, '↓'), row('앱 처리', procLine, procHint), el('div', { class: 'op-arrow' }, '↓'), row('출력', outLine, outHint),
    el('div', { class: 'op-sep' }), row('안정성', ...stabText())];
  box.replaceChildren(...OUT.last);
}
/** 재생 안정성 한 줄 (앱을 연 뒤부터) — [요약, 자세히] */
function stabText() {
  sampleStab();
  const c = engine.ctx, lat = c.baseLatency || 0, n = STAB.fg + STAB.bg;
  const buf = lat >= 0.1 ? `출력 버퍼 ${lat.toFixed(2)}초` : lat > 0 ? `출력 버퍼 ${Math.round(lat * 1000)}ms` : '';
  const main = !c.playbackStats ? (buf || '재생 중 끊김을 세지 못하는 환경이에요') : n ? `소리 끊김 ${n}번 · 모두 ${(STAB.ms / 1000).toFixed(1)}초` : '소리 끊김 없음';
  const notes = [c.playbackStats ? buf : '',
    STAB.bg ? `그중 다른 앱을 쓸 때 ${STAB.bg}번` : '',
    STAB.ext ? `다른 앱 · 시스템이 재생을 멈춤 ${STAB.ext}번` : '',
    STAB.wait ? `곡 읽기가 늦어 멈칫 ${STAB.wait}번` : '',
    STAB.ctx ? `오디오 엔진이 멈춰 다시 깨움 ${STAB.ctx}번` : '',
    STAB.intr ? `시스템이 소리를 잠깐 가져감 ${STAB.intr}번` : ''].filter(Boolean);
  return [main, notes.join(' · ') + (notes.length ? ' · ' : '') + '앱을 연 뒤부터 세요'];
}
async function listSinks() {
  try { OUT.sinks = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput'); } catch (e) { OUT.sinks = []; }
  return OUT.sinks;
}
function pageOut() {
  const A = platform.audioOut, rows = [];
  if (platform.name === 'android' && A && A.info) {
    const o = OUT.info = A.info();
    if (o.hires) {
      const opts = [['auto', '자동 (최고 품질)'], ['off', '안드로이드 기본'], ...(o.options || []).map(x => [`${x.rate}/${x.enc}`, `${x.bits}bit${x.float ? ' 실수' : ''} · ${kHz(x.rate)}`])];
      rows.push(srow('USB DAC 출력 형식', (o.out && o.out.type === 'usb') ? 'DAC가 받는 형식 중에서 골라요 · 자동은 가장 높은 비트와 샘플레이트(최대 192kHz)' : 'USB DAC를 연결하면 적용돼요',
        selectEl(opts, opts.some(x => x[0] === o.mode) ? o.mode : 'auto', v => { A.setMode(v); })));
    } else rows.push(srow('USB DAC 출력 형식', '안드로이드 14 이상에서 USB DAC로 최고 품질(예: 32bit · 192kHz)을 직접 고를 수 있어요. 지금은 안드로이드가 정한 형식으로 나가요'));
    if (o.out && (o.out.type === 'bt' || o.out.type === 'ble'))
      rows.push(srow('블루투스 음질', 'LDAC를 지원하는 이어폰이면 휴대폰 설정 → 개발자 옵션 → 블루투스 오디오 LDAC 코덱의 재생 품질을 \'오디오 품질에 최적화됨(990kbps)\'으로 두면 가장 좋아요'));
    rows.push(srow('다른 앱을 쓸 때 끊김 방지', '소리를 0.15초 앞서 넉넉히 만들어 두어, 다른 앱 화면이 바뀌며 휴대폰이 바쁠 때도 끊기지 않게 해요 · 끄면 배터리를 조금 아끼지만 끊길 수 있어요 (앱을 다시 열면 적용)',
      switchEl(S.steady !== false, v => { S.steady = v; saveSettings(); toast('앱을 다시 열면 적용돼요'); }, '다른 앱을 쓸 때 끊김 방지')));
  } else if (A && A.pickSink && engine.canPickSink) {
    const sel = selectEl([['', '시스템 기본 장치']], engine.sinkId, v => useSink(v));
    sel.id = 'sinkSel';
    listSinks().then(sinks => {
      const cur = engine.sinkId;
      sel.replaceChildren(...[['', '시스템 기본 장치'], ...sinks.filter(d => d.deviceId !== 'default' && d.deviceId !== 'communications').map((d, i) => [d.deviceId, d.label || `출력 장치 ${i + 1}`])]
        .map(([v, l]) => el('option', { value: v, selected: v === cur || null }, l)));
      renderOutput();
    });
    rows.push(srow('출력 장치', 'USB DAC · 오디오 인터페이스를 고르면 그 장치로 내보내요', sel));
    if (platform.audioOut.openSoundSettings && navigator.userAgent.includes('Windows'))
      rows.push(srow('장치 형식 (비트 · 샘플레이트)', 'Windows 소리 설정 → 출력 장치 속성 → 형식에서 24비트 · 192000Hz 처럼 높이면, 앱을 다시 열 때 그 형식으로 맞춰 내보내요',
        el('button', { class: 'btn', onclick: () => platform.audioOut.openSoundSettings() }, '소리 설정 열기')));
  }
  queueMicrotask(renderOutput);
  return [el('div', { id: 'outGroup' }, sgroup('지금 소리가 나가는 길', el('div', { class: 'opath', id: 'outPath' }, ...OUT.last)), rows.length ? sgroup('고음질 출력 (DAC)', ...rows) : null)];
}
if (platform.audioOut && platform.audioOut.onChange) platform.audioOut.onChange(o => {
  const prev = OUT.info && OUT.info.out && OUT.info.out.type;
  OUT.info = o; renderOutBtn();
  if (prev !== (o.out && o.out.type)) renderSettings(); else renderOutput();
});
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener && platform.audioOut && platform.audioOut.pickSink) {
  navigator.mediaDevices.addEventListener('devicechange', async () => {
    const sinks = await listSinks();
    if (S.sink && S.sink.id && !sinks.some(d => d.deviceId === S.sink.id)) {       // 고른 장치가 빠짐 → 기본 장치로
      await engine.setSink(''); toast('출력 장치가 빠져 기본 장치로 내보내요');
    } else if (S.sink && S.sink.id && engine.sinkId !== S.sink.id && sinks.some(d => d.deviceId === S.sink.id)) {
      await engine.setSink(S.sink.id);                                             // 다시 꽂음 → 그 장치로
    }
    renderSettings();
  });
}

/** 함께 쓰는 공개 소프트웨어의 라이선스 전문 */
async function showLicenses() {
  const parts = await Promise.all([['Signalsmith Stretch (MIT)', 'js/vendor/LICENSE-signalsmith-stretch.txt'], ['FFmpeg (LGPL 2.1 이상)', 'js/vendor/LICENSE-ffmpeg-LGPL-2.1.txt']]
    .map(async ([name, path]) => { let t = ''; try { t = await (await fetch(path)).text(); } catch (e) { t = '(읽지 못함)'; } return [name, t]; }));
  const prev = openModal;
  const close = () => { modalOut(m); setModal(prev); };
  const m = el('div', { class: 'modal', onclick: e => { if (e.target === m) close(); } },
    el('div', { class: 'dialog lic', role: 'dialog', 'aria-modal': 'true' }, el('h3', {}, '오픈소스 라이선스'),
      el('p', {}, 'FFmpeg 은 고치지 않은 7.1.1 판을 codec 폴더의 설정(build_codec.sh)으로 빌드했어요. FFmpeg 소스는 GitHub 릴리스 페이지에서 받을 수 있어요.'),
      el('div', { class: 'lic-body' }, ...parts.flatMap(([name, t]) => [el('h4', {}, name), el('pre', {}, t)])),
      el('div', { class: 'acts' }, el('button', { class: 'btn primary', onclick: close }, '닫기'))));
  modalIn(m); setModal(close);
}
async function resetSound() {
  const ok = await dialog({ title: '음장 효과를 초기화할까요?', text: '모든 효과와 이퀄라이저가 기본값으로 돌아가요.', okText: '초기화' });
  if (!ok) return;
  S.fx = { limiter: { on: true, p: defaultParams(FX_BY_ID.limiter) } }; FX.forEach(d => fxState(d.id));
  S.eq = DEF_EQ(); S.fxOn = true; S.preset = null;
  engine.applyAll(S.fx, S.eq, false); saveSettings(); renderFx(); renderEq(); updateBadges();
  toast('초기화했어요');
}
async function resetAll() {
  const ok = await dialog({ title: '모든 설정을 초기화할까요?', text: '재생목록은 그대로 남아요.', okText: '초기화' });
  if (!ok) return;
  localStorage.removeItem(LS.set);
  location.reload();
}

/* ======================= 화면: 가사 ======================= */
const LY = { key: null, state: 'idle', data: null, idx: -1, tok: 0, userScroll: 0, form: false, fix: null, prev: null };
async function localLyrics(t) {
  if (platform.findLrc) {
    try { const b = await platform.findLrc(t.key); if (b && b.length) { const l = toLyrics(decodeText(b), 'lrc'); if (l.lines.length) return l; } } catch (e) { /* none */ }
  }
  const info = await tagInfo(t);
  if (info && info.lyrics) { const l = toLyrics(info.lyrics, 'tag'); if (l.lines.length) return l; }
  return null;
}
/* 가사의 인터넷 사용: 화면이 꺼져 있으면(백그라운드 재생) 찾지 않고 다시 볼 때 찾음,
   휴대폰이 모바일 데이터로 연결돼 있으면 설정('모바일 데이터에서 가사 불러오기')을 켰을 때만 자동으로 찾음 (직접 찾기는 언제든) */
const onCellular = () => !!(platform.network && platform.network() === 'cellular');
const lyricsNetOK = () => S.lyrOnData || !onCellular();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  const t = list[P.index];
  if (t && LY.key !== t.key) loadLyrics(t);                // 백그라운드에서 미뤄 둔 가사
});
if (platform.onNetwork) platform.onNetwork(type => {
  const t = list[P.index];
  if (type !== 'cellular' && t && !document.hidden && LY.key === t.key && LY.state === 'data') loadLyrics(t);   // 와이파이에 연결되면 찾기
});
async function loadLyrics(t, { force = false, retry = false } = {}) {
  if (lyRetry) lyRetry();
  stopAutoSync();
  if (t && document.hidden && !force) { LY.key = null; LY.tok++; LY.data = null; LY.state = 'idle'; return; }   // 다시 보일 때 (visibilitychange)
  const tok = ++LY.tok;
  LY.key = t ? t.key : null; LY.data = null; LY.idx = -1; LY.form = false; LY.fix = null; LY.prev = null; LY.slow = false;
  if (!t) { LY.state = 'idle'; renderLyrics(); return; }
  LY.state = 'loading'; renderLyrics();
  const show = (data, state) => { if (tok !== LY.tok) return; LY.data = data; LY.state = state || (!data ? 'none' : data.instrumental ? 'instrumental' : 'ok'); renderLyrics(); };
  const c = force ? null : cacheGet(t.key);
  // 1) 내가 고른 가사 → 2) 파일 속 가사 · 같은 이름의 .lrc
  if (c && !c.none && c.source === 'manual') return show(c);
  if (!force) { const local = await localLyrics(t); if (tok !== LY.tok) return; if (local) return show(local); }
  if (!S.lyrAuto && !force) return c && !c.none ? show(c) : show(null, c && c.none && c.manual ? 'none' : 'manual');
  if (!force && !lyricsNetOK()) return c && !c.none ? show(c) : show(null, 'data');      // 모바일 데이터 — 전에 찾아 둔 가사만
  const q = guessQuery(t);
  const a = engine.deck.a;
  const dur = engine.deck.track === t && isFinite(a.duration) && a.duration > 0 ? a.duration : (t.duration || 0);
  const mine = c && c.none && c.manual ? c : null;   // 내가 '틀렸다'고만 알린 곡
  const stale = () => tok !== LY.tok;
  // 가사 화면을 안 보고 있으면 곡을 빨리 넘길 때 요청이 쌓이지 않게 잠깐 기다렸다가 찾는다
  if (!force && (!$('paneLyr') || $('paneLyr').hidden)) { await new Promise(r => setTimeout(r, 2500)); if (stale()) return; }
  try {
    // 3) 다른 사용자들이 고른 가사 (GitHub 의 공용 목록, 6시간마다 새로 받음)
    await loadOverrides();
    if (tok !== LY.tok) return;
    const com = communityFor(q);
    if (com && com.pick === 0 && !mine) return show({ instrumental: true, synced: false, lines: [], raw: '', source: 'community' });
    if (com && com.pick && !(mine && mine.wrong === com.pick)) {
      if (c && !c.none && c.match && Number(c.match.id) === com.pick) return show({ ...c, source: 'community' });
      const l = await getById(com.pick, { stale });
      if (tok !== LY.tok) return;
      if (l) { l.source = 'community'; if (!mine) cachePut(t.key, l); return show(l); }
    }
    if (mine) return show(null, 'none');
    // 4) 전에 자동으로 찾은 가사 — 다른 사용자들이 틀렸다고 한 것은 버리고 다시 찾는다
    const wrong = com ? com.wrong : [];
    if (c && !c.none && !(c.match && wrong.includes(Number(c.match.id)))) return show(c);
    if (c && c.none) return show(null, 'none');
    // 5) 자동 검색
    const res = await findOnline(q, dur, wrong, { stale, onBusy: () => { if (!stale() && LY.state === 'loading') { LY.slow = true; renderLyrics(); } } });
    if (tok !== LY.tok) return;
    cachePut(t.key, res);          // 끝까지 찾았을 때만 여기 온다 (없으면 '없음'으로 하루 기억)
    show(res);
  } catch (e) {
    if (tok !== LY.tok || (e instanceof LookupError && e.kind === 'stale')) return;
    const kind = e instanceof LookupError ? e.kind : 'busy';
    show(null, kind === 'offline' || navigator.onLine === false ? 'offline' : 'busy');
    retryLyricsLater(t, tok, LY.state);
  }
}
/** 서버가 붐비면 잠시 뒤, 인터넷이 끊겼으면 다시 연결될 때 같은 곡이면 자동으로 다시 찾는다 */
let lyRetry = null;
function retryLyricsLater(t, tok, state) {
  if (lyRetry) lyRetry();
  const again = () => { cancel(); if (tok === LY.tok && list[P.index] === t) loadLyrics(t, { retry: true }); };
  const timer = setTimeout(again, state === 'offline' ? 60000 : 30000);
  const onOnline = () => setTimeout(again, 1500);
  window.addEventListener('online', onOnline);
  const cancel = () => { clearTimeout(timer); window.removeEventListener('online', onOnline); lyRetry = null; };
  lyRetry = cancel;
}
const syncLabel = d => d.auto ? (LY.auto && LY.auto.data === d && (LY.auto.confidence >= 0.6 || LY.auto.anchors.length >= 2) ? ' · 자동 맞춤' : ' · 자동 맞춤(대략)') : d.synced ? ' · 싱크' : '';
const fmtSrc = d => !d ? '' : d.source === 'lrc' ? '.lrc 파일' + syncLabel(d) : d.source === 'tag' ? '음악 파일에 들어 있는 가사' + syncLabel(d)
  : d.source === 'community' ? '다른 사용자들이 고른 가사' + syncLabel(d) : d.source === 'manual' ? '내가 고른 가사' + syncLabel(d)
  : d.source === 'lrclib' ? 'LRCLIB 자동 검색' + syncLabel(d) : '';
const ONLINE = ['lrclib', 'manual', 'community'];
function renderLyrics() {
  const pane = $('paneLyr');
  if (!pane || pane.hidden) return;
  const t = list[P.index];
  pane.style.setProperty('--ly-size', S.lyrSize + 'px');
  const size = d => { S.lyrSize = clamp(S.lyrSize + d, 14, 34); saveSettings(); pane.style.setProperty('--ly-size', S.lyrSize + 'px'); LY.idx = -2; syncLyrics(true); };
  const head = el('div', { class: 'lyhead' },
    el('div', { class: 'tt' }, el('div', { class: 'lytitle' }, t ? displayTitle(t) : '가사'), el('div', { class: 'lysub' }, t ? [t.artist, fmtSrc(LY.data)].filter(Boolean).join(' · ') : '')),
    el('button', { class: 'ib', title: '글자 작게', 'aria-label': '글자 작게', onclick: () => size(-2) }, el('span', { class: 'aa' }, '가-')),
    el('button', { class: 'ib', title: '글자 크게', 'aria-label': '글자 크게', onclick: () => size(2) }, el('span', { class: 'aa' }, '가+')),
    t ? el('button', { class: 'ib' + (LY.form ? ' on' : ''), title: '직접 검색', 'aria-label': '가사 직접 검색', onclick: () => LY.form ? closeLyricsForm() : openLyricsForm(null) }, icon('search')) : null);
  const kids = [];
  if (LY.form && t) kids.push(lyricsForm(t));
  const msg = (text, ...extra) => el('div', { class: 'lystate' }, el('div', {}, text), ...extra);
  const online = LY.data && ONLINE.includes(LY.data.source);
  if (!t) kids.push(msg('재생 중인 곡이 없어요'));
  else if (LY.state === 'loading') kids.push(LY.slow ? msg('가사 서버(LRCLIB)가 붐벼서 조금 오래 걸리고 있어요…', el('div', { class: 'hint' }, '잠깐씩 기다렸다가 다시 물어보는 중이에요')) : msg('가사를 찾는 중이에요…'));
  else if (LY.state === 'manual') kids.push(msg('저장된 가사가 없어요', el('button', { class: 'btn', onclick: () => loadLyrics(t, { force: true }) }, icon('search'), '인터넷에서 찾기')));
  else if (LY.state === 'none') kids.push(msg('가사를 찾지 못했어요', el('div', { class: 'hint' }, '제목이나 가수 이름을 바꿔서 직접 검색해 보세요.' + (S.lyrShare ? ' 맞는 가사를 고르면 다른 사용자들에게도 그 가사가 나와요.' : '')),
    el('div', { class: 'tools' }, el('button', { class: 'btn', onclick: () => openLyricsForm(null) }, icon('search'), '직접 검색'), el('button', { class: 'btn ghost', onclick: () => { cacheDrop(t.key); loadLyrics(t, { force: true }); } }, '다시 찾기'))));
  else if (LY.state === 'data') kids.push(msg('모바일 데이터로 연결돼 있어 가사를 찾지 않았어요', el('div', { class: 'hint' }, '와이파이에 연결되면 자동으로 찾아요 · 설정 → 가사에서 바꿀 수 있어요'),
    el('button', { class: 'btn', onclick: () => loadLyrics(t, { force: true }) }, icon('search'), '지금 찾기')));
  else if (LY.state === 'offline') kids.push(msg('인터넷에 연결되어 있지 않아요', el('div', { class: 'hint' }, '연결되면 자동으로 다시 찾아요'),
    el('button', { class: 'btn', onclick: () => loadLyrics(t, { force: true }) }, '다시 시도')));
  else if (LY.state === 'busy') kids.push(msg('가사 서버(LRCLIB)가 지금 붐벼서 가사를 가져오지 못했어요', el('div', { class: 'hint' }, '30초 뒤 자동으로 다시 찾아볼게요'),
    el('button', { class: 'btn', onclick: () => loadLyrics(t, { force: true }) }, '지금 다시 시도')));
  else if (LY.state === 'instrumental') {
    kids.push(msg(LY.data && LY.data.match ? '연주곡이에요 — 가사가 없어요' : '가사가 없는 곡이에요'));
    if (online) kids.push(lyricsFooter());
  } else if (LY.data) {
    const A = LY.auto && LY.auto.data === LY.data ? LY.auto : null;
    if (A && A.state === 'working') kids.push(el('div', { class: 'lynote' }, el('span', { class: 'spin' }), '노래에 맞춰 가사 시간을 맞추는 중이에요…'));
    const body = el('div', { class: 'lybody' + (LY.data.synced ? ' synced' : ' plain') + (LY.data.auto ? ' auto' : ''), id: 'lyBody' });
    LY.data.lines.forEach((l, i) => {
      if (!l.text) { body.append(el('p', { class: 'ly gap', 'data-i': i })); return; }
      body.append(el('p', { class: 'ly', 'data-i': i }, l.text));
    });
    if (LY.data.auto) {
      // 자동 맞춤: 줄을 누르면 '지금 이 줄을 부르는 중' 으로 맞춤 (가장 빨리 정확해지는 방법). 길게 누르기 · 오른쪽 클릭 = 메뉴
      body.classList.toggle('rough', !(A && (A.confidence >= 0.25 || A.anchors.length)));
      kids.push(el('div', { class: 'lynote auto' }, icon('check'),
        el('span', {}, A && A.anchors.length ? `내가 맞춘 줄 ${A.anchors.length}개로 맞췄어요 · 어긋나면 지금 부르는 줄을 눌러 주세요` : '시간 정보가 없는 가사라 노래를 분석해 대략 맞췄어요 · 지금 부르는 줄을 누르면 거기에 맞춰져요')));
      body.addEventListener('click', e => { const p = e.target.closest('.ly:not(.gap)'); if (p) anchorLine(+p.dataset.i); });
      body.addEventListener('contextmenu', e => { const p = e.target.closest('.ly:not(.gap)'); if (!p) return; e.preventDefault(); autoLineMenu(pointRect(e.clientX, e.clientY), +p.dataset.i); });
    } else if (LY.data.synced) body.addEventListener('click', e => { const p = e.target.closest('.ly'); if (!p) return; const l = LY.data.lines[+p.dataset.i]; if (l && l.t != null) { seekTo(l.t); LY.userScroll = 0; } });
    kids.push(body);
    if (online) kids.push(lyricsFooter());
  }
  pane.replaceChildren(head, el('div', { class: 'lyscroll' }, ...kids));      // 제목 줄은 그대로 두고 아래만 굴림
  LY.idx = -2;
  syncLyrics(true);
  stopClock(); startClock();
  maybeAutoSync();
}

/* ---------- 자동 싱크: 시간 정보가 없는 가사를 노래에 맞추기 (js/autosync.js) ----------
   가사 화면이 보일 때만, 곡마다 한 번 분석하고 기기에 저장 (다음부터는 바로). 사용자가 줄을 눌러 맞춘 시간도 함께 저장 */
function trackDur(t) {
  const a = engine.deck.a;
  return engine.deck.track === t && isFinite(a.duration) && a.duration > 0 ? a.duration : (t ? t.duration || 0 : 0);
}
function stopAutoSync() { if (LY.auto && LY.auto.ctrl) LY.auto.ctrl.abort(); LY.auto = null; }
function maybeAutoSync() {
  const d = LY.data, t = list[P.index];
  if (document.hidden || !S.lyrSync || !d || d.synced || d.instrumental || !t || LY.key !== t.key || (LY.auto && LY.auto.data === d)) return;
  if (d.lines.filter(l => l.text).length < 2 || !(trackDur(t) >= 20)) return;
  runAutoSync(t, d);
}
async function runAutoSync(t, d) {
  const ctrl = new AbortController(), dur = trackDur(t), lines = d.lines.map(l => l.text || '');
  const A = LY.auto = { state: 'working', ctrl, key: t.key, data: d, lines, dur, times: null, anchors: [], confidence: 0, seq: 0 };
  const timer = setTimeout(() => { if (LY.auto === A && A.state === 'working') renderLyrics(); }, 400);   // 금방 끝나면 '맞추는 중' 을 안 보임
  try {
    const r = await autoSync({ key: t.key, url: platform.mediaUrl(t.key), lines, duration: dur, signal: ctrl.signal });
    if (LY.auto !== A || LY.data !== d) return;
    if (!r || !Array.isArray(r.times) || r.times.length !== lines.length) throw new Error('no times');
    Object.assign(A, { state: 'done', ctrl: null, times: r.times, anchors: r.anchors || [], method: r.method, confidence: r.confidence || 0 });
    applyAutoTimes(A);
    renderLyrics();                 // 설명은 가사 위 안내 줄에 (알림을 덮어쓰지 않게 토스트는 안 띄움)
    memHint();
  } catch (e) {
    if (ctrl.signal.aborted || LY.auto !== A) return;
    A.state = 'failed'; A.ctrl = null;
    renderLyrics();
  } finally { clearTimeout(timer); }
}
/** 맞춘 시간을 가사 줄에 넣는다 (빈 줄 · 머리말은 다음 줄 시간). A.times 에는 사용자가 맞춘 줄이 이미 반영돼 있음 */
function applyAutoTimes(A) {
  const d = A.data, n = d.lines.length, times = A.times;
  const out = new Array(n);
  let next = null;
  for (let i = n - 1; i >= 0; i--) { if (times[i] != null && isFinite(times[i])) next = times[i]; out[i] = times[i] != null && isFinite(times[i]) ? times[i] : next; }
  let prev = 0;
  for (let i = 0; i < n; i++) { if (out[i] == null) out[i] = prev; out[i] = Math.max(prev, out[i]); prev = out[i]; }
  d.lines.forEach((l, i) => { l.t = out[i]; });
  d.synced = true; d.auto = true;
}
/** 사용자가 맞춘 줄 목록을 바꾸고 다시 맞추기: 바로 앞뒤를 늘이고 줄여 보여 준 뒤, 저장해 둔 목소리 곡선으로 다시 정렬한 결과로 바꿈 */
function setAnchors(A, anchors, msg) {
  const seq = ++A.seq;
  A.anchors = anchors;
  if (anchors.length) { A.times = applyAnchors(A.times, anchors); applyAutoTimes(A); }
  LY.idx = -2; LY.userScroll = 0; syncLyrics(true);
  saveAnchors(A.key, A.lines, A.dur, anchors).then(r => {
    if (seq !== A.seq || LY.auto !== A || !r || !Array.isArray(r.times) || r.times.length !== A.lines.length) return;
    A.times = r.times; A.confidence = r.confidence || 0;
    applyAutoTimes(A); renderLyrics();
  }).catch(() => {});
  if (msg) toast(msg);
}
/** 줄을 눌렀을 때: '지금 이 줄을 부르는 중' (사람은 듣고 조금 늦게 누르므로 0.3초 앞당김) */
function anchorLine(i) {
  const A = LY.auto, d = LY.data, t = list[P.index];
  if (!A || A.data !== d || A.state !== 'done' || !d.lines[i] || !t || t.key !== A.key) return;
  const now = Math.max(0, (engine.deck.a.currentTime || 0) - 0.3);
  const anchors = [...A.anchors.filter(x => x.i !== i && Math.abs(x.t - now) > 0.4), { i, t: now }].sort((a, b) => a.i - b.i);
  // 순서가 맞지 않는 기준점(앞 줄인데 시간이 더 늦음)은 새로 누른 것을 믿고 뺀다
  const ok = anchors.filter(x => x.i === i || (x.i < i ? x.t < now : x.t > now));
  setAnchors(A, ok, ok.length > 1 ? `맞춘 줄 ${ok.length}개를 기준으로 시간을 다시 맞췄어요` : '이 줄을 지금 위치에 맞추고 나머지도 다시 맞췄어요');
}
function autoLineMenu(anchor, i) {
  const A = LY.auto, d = LY.data;
  if (!A || A.data !== d || A.state !== 'done' || !d.lines[i]) return;
  const playing = list[P.index] && list[P.index].key === A.key;
  openMenu(anchor, [
    playing && ['check', '지금 부르는 줄로 맞추기', () => anchorLine(i)],
    ['play', '이 줄부터 듣기', () => { seekTo(d.lines[i].t || 0); LY.userScroll = 0; }],
    A.anchors.length && ['close', '내가 맞춘 시간 모두 지우기', () => setAnchors(A, [], '자동으로 맞춘 시간으로 되돌렸어요')],
  ]);
}
function lyricsFooter() {
  return el('div', { class: 'credit' }, '가사 제공: LRCLIB (lrclib.net) · ',
    el('button', { class: 'link', onclick: () => openLyricsForm({ wrongId: LY.data && LY.data.match ? Number(LY.data.match.id) || null : null }) }, '틀린 가사 제보'));
}
function openLyricsForm(fix) {
  LY.form = true; LY.fix = fix;
  LY.prev = LY.data ? { source: LY.data.source, id: LY.data.match ? Number(LY.data.match.id) || null : null } : { source: 'none', id: null };
  renderLyrics();
}
function closeLyricsForm() { LY.form = false; LY.fix = null; renderLyrics(); }
function openExternal(url) { if (platform.openExternal) platform.openExternal(url); else window.open(url, '_blank', 'noopener'); }
/** 내가 고른 가사를 다른 사용자에게 자동으로 알린다 (설정에서 끌 수 있음). correct: LRCLIB 번호 · 0(가사 없음) · null(모름) */
function shareChoice(t, wrongId, correct) {
  if (!S.lyrShare || (correct != null && correct === wrongId)) return false;
  const com = communityFor(guessQuery(t));
  if (correct != null && !wrongId && com && com.pick === correct) return false;   // 이미 모두가 쓰고 있는 가사
  const a = engine.deck.a, dur = engine.deck.track === t && isFinite(a.duration) && a.duration > 0 ? a.duration : t.duration;
  sendFeedback(guessQuery(t), dur, wrongId, correct, VERSION).catch(() => {});
  return true;
}
function setLyricsLocal(t, l, state) {
  cachePut(t.key, l);
  if (list[P.index] !== t) return;
  stopAutoSync();
  LY.data = l; LY.state = state || (!l ? 'none' : l.instrumental ? 'instrumental' : 'ok'); LY.form = false; LY.fix = null;
  renderLyrics();
}
function fixActions(t) {
  if (!LY.fix) return null;
  const wrongId = LY.fix.wrongId;
  return el('div', { class: 'fixbar' },
    el('div', { class: 'hint' }, '아래 검색 결과에서 맞는 가사를 골라 주세요. 맞는 가사가 없다면:'),
    el('div', { class: 'tools' },
      el('button', { class: 'btn', onclick: () => {
        setLyricsLocal(t, { instrumental: true, synced: false, lines: [], raw: '', source: 'manual' });
        toast(shareChoice(t, wrongId, 0) ? '가사 없는 곡으로 정했어요 · 다른 사용자에게도 알렸어요' : '이 곡은 가사 없이 표시할게요');
      } }, '가사가 없는 곡이에요'),
      wrongId ? el('button', { class: 'btn ghost', onclick: () => {
        cachePut(t.key, null, { manual: true, wrong: wrongId });
        if (list[P.index] === t) { LY.data = null; LY.state = 'none'; LY.form = false; LY.fix = null; renderLyrics(); }
        toast(shareChoice(t, wrongId, null) ? '이 가사는 빼고, 다른 사용자에게도 알렸어요' : '이 가사는 더 이상 보여 주지 않을게요');
      } }, '틀렸다고만 알리기') : null));
}
function lyricsForm(t) {
  const q = guessQuery(t);
  const ti = el('input', { type: 'text', value: q.title, placeholder: '노래 제목', 'aria-label': '노래 제목' });
  const ar = el('input', { type: 'text', value: q.artist, placeholder: '가수 (선택)', 'aria-label': '가수' });
  const res = el('div', { class: 'lyres' });
  const go = async () => {
    const qq = { title: ti.value.trim(), artist: ar.value.trim() };
    if (!qq.title) { ti.focus(); return; }
    res.replaceChildren(el('div', { class: 'hint' }, '검색 중…'));
    let arr;
    try { arr = await searchList(qq); } catch (e) {
      res.replaceChildren(el('div', { class: 'hint' }, e instanceof LookupError && e.kind === 'offline' ? '인터넷에 연결되어 있지 않아요' : '가사 서버(LRCLIB)가 지금 붐벼요. 잠시 후 다시 눌러 주세요'));
      return;
    }
    if (!arr.length) { res.replaceChildren(el('div', { class: 'hint' }, '검색 결과가 없어요')); return; }
    const wrongIds = new Set([...(communityFor(q) || { wrong: [] }).wrong, ...(LY.fix && LY.fix.wrongId ? [LY.fix.wrongId] : [])]);
    arr = [...arr.filter(r => !wrongIds.has(r.id)), ...arr.filter(r => wrongIds.has(r.id))];   // 틀렸다고 한 가사는 맨 아래로
    res.replaceChildren(...arr.slice(0, 12).map(r => el('button', {
      class: 'lyr' + (wrongIds.has(r.id) ? ' bad' : ''), onclick: () => {
        const fix = LY.fix, prev = LY.prev || {};
        const l = fromRecord(r); l.source = 'manual';
        setLyricsLocal(t, l);
        const same = !fix && prev.id === r.id;                // 원래 보이던 가사를 다시 고름 → 알릴 것 없음
        const wrongId = fix ? fix.wrongId : (prev.source === 'lrclib' || prev.source === 'community' ? prev.id : null);
        toast(!same && shareChoice(t, wrongId, r.id) ? '이 곡의 가사로 정했어요 · 다른 사용자에게도 알렸어요' : '이 곡의 가사로 저장했어요');
      },
    }, el('div', { class: 'tt' }, el('div', { class: 't1' }, r.trackName || ''), el('div', { class: 't2' }, [r.artistName, r.albumName].filter(Boolean).join(' · '))),
      el('span', { class: 'd num' }, r.duration ? fmtTime(r.duration) : ''),
      el('span', { class: 'tag' }, wrongIds.has(r.id) ? '틀림 제보' : r.syncedLyrics ? '싱크' : r.plainLyrics ? '일반' : '연주곡'))));
  };
  [ti, ar].forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') go(); }));
  if (LY.fix) setTimeout(go, 0); else setTimeout(() => ti.focus(), 30);
  return el('div', { class: 'lyform' }, fixActions(t), el('div', { class: 'lyrow' }, ti, ar, el('button', { class: 'btn primary', onclick: go }, '찾기')), res);
}
const LEAD = 0.25;                                          // 부르기 조금 앞서 다음 줄로
/** now 초에 부르는 줄 번호 (첫 줄 앞이면 -1) */
function lyricAt(now) {
  const lines = LY.data.lines;
  let lo = 0, hi = lines.length - 1, idx = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (lines[m].t <= now) { idx = m; lo = m + 1; } else hi = m - 1; }
  return idx;
}
/** 다음 가사 줄로 넘어갈 때 (초) — 가사가 보이지 않거나 싱크 가사가 아니면 null */
function nextLyricAt(now) {
  const d = LY.data;
  if (!d || !d.synced || LY.key !== (list[P.index] || {}).key || ($('paneLyr').hidden && !PIP.on)) return null;
  const n = d.lines[lyricAt(now + LEAD) + 1];
  return n && n.t != null ? n.t - LEAD : null;
}
function syncLyrics(force) {
  if (PIP.on) PIP.lyric();
  const d = LY.data, pane = $('paneLyr');
  if (!d || !d.synced || !pane || pane.hidden || LY.key !== (list[P.index] || {}).key) return;
  const idx = lyricAt((engine.deck.a.currentTime || 0) + LEAD);
  if (idx === LY.idx && !force) return;
  LY.idx = idx;
  const body = $('lyBody'); if (!body) return;
  const old = body.querySelector('.ly.on'); if (old) old.classList.remove('on');
  const cur = idx >= 0 ? body.children[idx] : null;
  if (cur) cur.classList.add('on');
  if (LY.form || Date.now() - LY.userScroll < 4000) return;   // 검색 · 제보 화면을 연 동안은 따라 내려가지 않음
  const box = body.parentNode, target = cur ? cur.offsetTop - (box.clientHeight - cur.offsetHeight) * 0.4 : 0;
  box.scrollTo({ top: Math.max(0, target), behavior: force || reduced() ? 'auto' : 'smooth' });
}
['wheel', 'touchmove'].forEach(ev => $('paneLyr').addEventListener(ev, () => { LY.userScroll = Date.now(); }, { passive: true }));

/* ======================= 테마 · 색 =======================
   강조 색: 정해진 다섯 색 · 시스템 색(안드로이드 12+ 배경화면 색 · Windows 강조 색) · 지금 곡의 앨범 색 · 직접 고른 색.
   어떤 색이든 밝기를 화면(어둡게 · 밝게)에 맞춰 글씨가 잘 보이게 한다 (js/color.js) */
let vizColor = '';
const mqDark = matchMedia('(prefers-color-scheme: dark)');
const ACCENTS = {
  blue: { name: '바다', mix: '파랑 · 하늘', c: ['#2f62ff', '#1687f8', '#0fa0de'] },
  violet: { name: '은하수', mix: '파랑 · 보라', c: ['#3a68ff', '#7a5cff', '#b957f7'] },
  pink: { name: '라일락', mix: '분홍 · 보라', c: ['#f4498f', '#c44ee6', '#8160f6'] },
  green: { name: '새싹', mix: '초록 · 연두', c: ['#00b592', '#35cf72', '#aee23f'] },
  sunset: { name: '노을', mix: '노랑 · 분홍', c: ['#ffc43f', '#ff906c', '#ff6199'] },
};
const ACC = { c: ACCENTS.blue.c };                          // 지금 쓰는 그라데이션
let phoneNight = platform.night ? platform.night(n => { phoneNight = n; if (S.theme === 'system') applyTheme(); }) : null;      // 휴대폰이 어두운 화면인지 — 모르면 화면 엔진이 알려 주는 대로
const isDark = () => (S.theme === 'system' ? (phoneNight == null ? mqDark.matches : phoneNight) : S.theme === 'dark');
const SYS = { color: null };                               // 시스템 색 (platform.systemColor)
function applyAccent() {
  const root = document.documentElement, st = root.style, dark = isDark();
  const one = S.accent === 'system' ? SYS.color : S.accent === 'album' ? P.color : S.accent === 'custom' ? S.accentColor : null;
  const c = ACC.c = (one && ramp(one)) || (ACCENTS[S.accent] || ACCENTS.blue).c;
  root.dataset.accent = ACCENTS[S.accent] ? S.accent : 'blue';
  const lit = c.map(x => tone(x, dark ? 0.74 : 0.5, dark ? 0.86 : 0.58, 0, 0.2)), set = (k, v) => st.setProperty(k, v);
  c.forEach((x, i) => { set(`--g${i + 1}`, x); set(`--l${i + 1}`, lit[i]); });
  set('--accent', lit[1]); set('--ink', inkFor(c)); set('--accent-soft', `rgba(${parse(lit[1]).join(', ')}, ${dark ? .17 : .13})`);
  const stops = $('accG').children;                          // 휠 · 곡선에 칠하는 그라데이션 (index.html)
  c.forEach((x, i) => stops[i].setAttribute('stop-color', x));
}
/** 재생 화면의 색: 앨범 그림의 색을 버튼 · 물결 · 탭에 (그림이 없으면 강조 색) */
function applyTint() {
  const dark = isDark(), base = P.color || ACC.c[1];
  const g = ramp(base) || ACC.c, a = tone(g[1], dark ? 0.76 : 0.46, dark ? 0.86 : 0.56, 0, 0.17), b = tone(g[2], dark ? 0.78 : 0.5, dark ? 0.88 : 0.6, 0, 0.17);
  for (const { style: st } of [plBox, $('pip')]) { ['--t1', '--t2', '--t3'].forEach((k, i) => st.setProperty(k, g[i])); st.setProperty('--tint', a); st.setProperty('--tint2', b); st.setProperty('--tint-ink', inkFor(g)); }
  WAVE.colors(a, b, dark ? 'rgba(255, 255, 255, .24)' : 'rgba(20, 24, 34, .17)', dark ? '#ffffff' : a);
}
/** 강조 색 · 밝고 어두움이 바뀜 → 배경의 빛까지 그에 맞춰 (빛의 밝기는 화면의 밝고 어두움을 따름) */
function relight() { applyAccent(); applyTint(); clearTimeout(ambT); ambT = 0; paintAmbient(); if (P.colorSet) paintPlayerBg(true); }
function applyTheme() {
  const theme = isDark() ? 'dark' : 'light', root = document.documentElement;
  if (root.dataset.theme && root.dataset.theme !== theme) {      // 색이 모두 바뀌는 순간: 하나씩 물들이면 0.2초 동안 장면마다 온 화면을 다시 그리므로 한 번에
    root.classList.add('swap'); requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('swap')));
  }
  root.dataset.theme = theme; vizColor = '';
  relight();
  const logo = theme === 'dark' ? 'img/icon-dark.png' : 'img/icon.png';     // 로고 바탕: 밝은 화면 흰색 · 어두운 화면 검정
  document.querySelectorAll('.brand img, link[rel=icon]').forEach(n => { if (n.tagName === 'LINK') n.href = logo; else if (!n.src.endsWith(logo)) n.src = logo; });
  if (platform.opt) platform.opt('sysTheme', S.theme === 'system');
  if (platform.setTheme) platform.setTheme(getComputedStyle(root).getPropertyValue('--bg').trim(), theme === 'light');
  if (NAV.view === 'eq') drawCurve();
}
mqDark.addEventListener('change', () => { if (S.theme === 'system' && phoneNight == null) applyTheme(); });
if (platform.systemColor) platform.systemColor(c => { if (c === SYS.color) return; SYS.color = c; if (S.accent === 'system') { relight(); if (NAV.view === 'eq') drawCurve(); } renderSettings(); });
// 폰 ↔ 넓은 화면 (창 크기 · 화면 회전 · 폴드 펼침)
let lastNarrow = narrow(), lastPair = pair();
function onLayout() {
  const n = narrow(), p = pair();
  if (n === lastNarrow && p === lastPair) return;
  lastNarrow = n; lastPair = p;
  if (SHEET.run) { SHEET.run.stop(); SHEET.run = null; sheetRest(); }
  if (n && NAV.view === 'lyr') go('home');
  if (PL.open) setPlayerTab(n && !p && PL.tab === 'queue' ? null : PL.tab);
  hostLyrics(); renderTopbar(); updateTimeUI(true); onScroll();
  if (NAV.view === 'list') { measureList(); scheduleRows(); }
  if (document.body.classList.contains('pl-open')) cover(true);
  sizeAllViz(); navInd();
  startViz();
}
PHONE_MQ.addEventListener('change', onLayout);
PAIR_MQ.addEventListener('change', onLayout);

/* ======================= 움직이는 그림: 스펙트럼 · 물결 진행 막대 =======================
   PC 왼쪽 메뉴의 스펙트럼 · 폰의 물결 진행 막대를 시계 하나로 1초에 30장 그린다 (PC 창이 뒤에 있으면 15장). 재생 화면의 앨범 그림 위에는 아무것도 얹지 않음 (1.5.0 까지는 막대가 있었음).
   보이는 곳이 없거나 화면이 꺼졌거나 음악이 멈추면 완전히 멈추고, 배터리 절약 중이면 움직이지 않는다 — 시간 글자 · 가사 줄은 clockTick 이 맡음 */
const fbuf = new Uint8Array(engine.analyser.frequencyBinCount);
/** 재생 화면에 그림이 보이는 때 (폰은 다음 트랙 · 가사를 열면 그림 자리가 가려짐). 물결은 이때만 출렁임: 가사를 읽는 동안은 잔잔하게 재워 배터리를 아낌 */
const artOn = () => PL.open && !PIP.on && !(narrow() && !pair() && PL.tab);
const VZ = [
  { c: $('viz'), on: () => !narrow() && !PL.open && !PIP.on },
].map(v => ({ ...v, g: v.c.getContext('2d'), w: 0, h: 0, bars: new Float32Array(64) }));
const vizOff = () => S.viz === false || isSaving();
function sizeViz(v) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = v.w = v.c.clientWidth, h = v.h = v.c.clientHeight, pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (!w || !h || (v.c.width === pw && v.c.height === ph && v.dpr === dpr)) return;      // 가려진 동안에도 그림은 그대로 둠 → 재생 화면을 열 때마다 새로 만들지 않음
  v.dpr = dpr; v.c.width = pw; v.c.height = ph;
  v.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawViz(v, true);
}
function sizeAllViz() { VZ.forEach(sizeViz); WAVE.size(); }
VZ.forEach(v => new ResizeObserver(() => { sizeViz(v); if (v.w && v.on()) startViz(); }).observe(v.c));
/* 출력 버퍼가 큰 휴대폰(0.15초 — LATENCY): 소리를 0.15초씩 몰아서 만들어 분석기 값도 그때마다 한꺼번에 바뀌고, 들리는 것보다 그만큼 앞선다
   → 바뀔 때마다 찍어 두었다가 지금 들리는 시각(getOutputTimestamp)의 것을 그리고, 막대가 오를 때는 몇 장에 걸쳐 부드럽게 */
const VQ = { on: (engine.ctx.baseLatency || 0) > 0.06, q: [], t: -1 };
function readSpectrum() {
  const c = engine.ctx;
  if (!VQ.on) { engine.analyser.getByteFrequencyData(fbuf); return; }
  const now = c.currentTime;
  if (now !== VQ.t) {
    VQ.t = now;
    const d = VQ.q.length >= 8 ? VQ.q.shift().d : new Uint8Array(fbuf.length);
    engine.analyser.getByteFrequencyData(d);
    VQ.q.push({ t: now, d });
  }
  let heard = now - (c.baseLatency || 0) - (c.outputLatency || 0);
  try { const ts = c.getOutputTimestamp(); if (ts && ts.contextTime > 0) heard = ts.contextTime + Math.max(0, (performance.now() - ts.performanceTime) / 1000); } catch (e) { /* noop */ }
  let pick = VQ.q[0];
  for (const x of VQ.q) if (x.t <= heard) pick = x;
  if (pick) fbuf.set(pick.d);
}
/** 저음(40~160Hz)의 세기 0~1 — 물결의 높이 */
function bassLevel() {
  const hz = engine.ctx.sampleRate / 2 / fbuf.length, a = Math.max(1, Math.floor(40 / hz)), b = Math.max(a + 1, Math.ceil(160 / hz));
  let s = 0;
  for (let i = a; i < b; i++) s += fbuf[i];
  return clamp((s / (b - a) / 255 - 0.35) / 0.55, 0, 1);
}
function drawViz(v, idle) {
  if (!v.w || !v.h) return 0;
  const n = clamp(Math.floor(v.w / 7), 12, 64), gap = 2, bw = (v.w - gap * (n - 1)) / n;
  const sr = engine.ctx.sampleRate, bins = fbuf.length, binHz = sr / 2 / bins, rise = VQ.on ? 0.45 : 0.7;
  if (!v.map || v.map.n !== n || v.map.sr !== sr) {           // 막대마다 볼 주파수 칸 (크기가 바뀔 때만 계산)
    v.map = { n, sr, b: Array.from({ length: n + 1 }, (_, i) => Math.floor(40 * Math.pow(400, i / n) / binHz)) };
  }
  let energy = 0;
  for (let i = 0; i < n; i++) {
    let x = 0;
    if (!idle) {
      const b0 = v.map.b[i], b1 = Math.max(b0 + 1, v.map.b[i + 1]);
      for (let b = b0; b < b1 && b < bins; b++) if (fbuf[b] > x) x = fbuf[b];
      x /= 255;
    }
    const b = v.bars[i];
    v.bars[i] = x > b ? b + (x - b) * rise : Math.max(x, b * 0.86);
    energy += v.bars[i];
  }
  const g = v.g;
  g.clearRect(0, 0, v.w, v.h);
  if (!vizColor) vizColor = getComputedStyle(document.documentElement).getPropertyValue('--viz').trim() || '#fff';
  g.fillStyle = vizColor;
  // 막대마다 네모 하나씩 (밝기 네 단계). 여러 막대를 한 경로로 묶으면 부르는 수는 줄지만, 경로는 그래픽 장치가 따로 겹쳐 칠해야 해서 몇 배 비쌈 — 네모는 한 번에 몰아 그림
  for (let i = 0; i < n; i++) {
    const x = v.bars[i], hgt = Math.max(2, x * v.h);
    g.globalAlpha = 0.34 + 0.17 * Math.min(3, Math.floor(x * 4));
    g.fillRect(i * (bw + gap), v.h - hgt, bw, hgt);
  }
  g.globalAlpha = 1;
  return energy;
}
/* 물결 진행 막대: 폰 · 펼친 폴드의 재생 화면 (js/wave.js) */
const WAVE = (() => {
  const c = $('pWave'), w = waveBar(c);
  new ResizeObserver(() => { w.size(); if (WAVE.on()) startViz(); }).observe(c);
  return { ...w, on: () => PL.open && narrow() && !PIP.on && w.w > 0, get w() { return w.w; } };
})();
/* 재생 막대의 흐름 (js/flow.js). 물결 막대는 화면 시계(vizFrame)가 돌 때는 거기서 장마다 자리를 읽고, 시계가 쉴 때만 여기서 */
const seekPart = [$('seekFill'), $('seekKnob'), $('pprogFill'), $('pipFill')], CLOCK = songClock(), slide = (n, f) => { n.style.transform = `translateX(${((f - 1) * 100).toFixed(3)}%)`; }, TIP = 14;      // TIP: app.css 의 --tip
const FLOW = flow({
  bars: [
    { el: seek, on: () => !narrow() && !PIP.on, put(f) { seekPart[0].style.transform = `scaleX(${f.toFixed(5)})`; seekPart[1].style.transform = `translateX(${(f * 100).toFixed(3)}%)`; } },
    { el: $('pprogFill').parentNode, on: () => narrow() && !PIP.on && !$('pbar').hasAttribute('aria-hidden'), soft: TIP, put(f) { slide(seekPart[2], f); } },
    { el: $('pWave'), on: () => WAVE.on(), put(f) { if (!VIZ.raf && !VIZ.timer) WAVE.to(f); } },
    { el: $('pipFill').parentNode, on: () => PIP.on, soft: TIP, put(f) { slide(seekPart[3], f); } },
  ],
  read: barPos, awake: uiOn, wait: () => document.documentElement.classList.contains('sheeting'), beat: { len: BEAT.len, at: () => BEAT.at },
  step() { if (timeInBar()) updateTimeUI(); },
});
/** 막대가 보여 줄 자리: 끄는 동안은 손가락, 아니면 노래 — 고르게 흐르는 시계(js/flow.js songClock)로 */
function barPos() {
  const { at, dur, f } = playPos(), a = engine.deck.a, rate = a.playbackRate || 1;
  if (P.dragging || P.pDragging) { CLOCK.jump(); return { f: (P.dragging ? seek : pSeek).value / 1000, speed: 0, held: true }; }
  if (!dur) return { f, speed: 0, held: false };
  if (!isPlaying()) return { f: clamp(CLOCK.rest(a, at) / dur, 0, 1), speed: 0, held: false };
  return { f: clamp(CLOCK.read(a, at, rate, performance.now() / 1000) / dur, 0, 1), speed: rate / dur, held: false };
}
const VIZ = { raf: 0, timer: 0, at: 0 };
function vizFrame() {
  VIZ.raf = 0;
  const playing = isPlaying(), off = vizOff();
  const vis = off ? [] : VZ.filter(v => v.w && v.on()), wave = WAVE.on();
  if (!uiOn() || (!vis.length && !wave)) { stopViz(); return; }
  if (document.documentElement.classList.contains('sheeting')) { VIZ.timer = setTimeout(() => { VIZ.timer = 0; VIZ.raf = requestAnimationFrame(vizFrame); }, 60); return; }      // 재생 화면이 오르내리는 동안은 그 움직임에 힘을 몰아줌
  const now = performance.now(), dt = clamp((now - VIZ.at) / 1000, 0.001, 0.1);
  VIZ.at = now;
  if (playing && !off) { engine.setTap(true); readSpectrum(); }
  let more = false;
  for (const v of vis) { const e = drawViz(v, !playing); if (playing || e > 0.05) more = true; else drawViz(v, true); }
  if (wave) WAVE.aim(barPos().f);
  if (wave && WAVE.draw(dt, playing && !off && artOn() ? bassLevel() : -1)) more = true;
  if (!more) { stopViz(); return; }
  // 화면 주사율(60 · 90 · 120Hz)에 상관없이 1초에 30장: 28ms 쉬고 그다음 화면 갱신에서. PC 창이 뒤에 있으면 15장
  // (requestAnimationFrame 이 주는 시각은 이미 지난 화면 갱신의 시각일 수 있어 지금 시각으로 잰다)
  VIZ.timer = setTimeout(() => { VIZ.timer = 0; VIZ.raf = requestAnimationFrame(vizFrame); }, Math.max(4, (SCR.front ? 28 : 60) - (performance.now() - now)));
}
function stopViz() { cancelAnimationFrame(VIZ.raf); clearTimeout(VIZ.timer); VIZ.raf = VIZ.timer = 0; engine.setTap(false); }
function startViz() {
  if (VIZ.raf || VIZ.timer || !uiOn()) return;
  VQ.q.length = 0; VIZ.at = performance.now() - 34;
  VIZ.raf = requestAnimationFrame(vizFrame);
}
onUi(v => { if (v) startViz(); else stopViz(); });
onSaving(v => { if (v) for (const x of VZ) { x.bars.fill(0); drawViz(x, true); } startViz(); if ($('glassHint')) $('glassHint').textContent = glassHint(); });

/* ======================= 떠 있는 작은 창 =======================
   안드로이드: 화면 속 화면(PIP) · 앱 안에서 단추를 누르거나, 설정에서 켜면 다른 앱으로 갈 때 저절로. PC: 창을 작게 줄여 늘 위에.
   지금 부르는 가사 두 줄(싱크 가사가 없으면 제목 · 가수)과 진행 막대 */
const PIP = {
  on: false, idx: -2,
  lyric(force) {
    const d = LY.data, t = list[P.index], ok = !!(d && d.synced && t && LY.key === t.key);
    const idx = ok ? lyricAt((engine.deck.a.currentTime || 0) + LEAD) : -1;
    if (!force && idx === PIP.idx) return;
    PIP.idx = idx;
    const l1 = $('pipL1'), l2 = $('pipL2');
    let a = t ? displayTitle(t) : '울림', b = t ? subLine(t) : '';
    const lines = ok ? d.lines : [];
    if (ok && idx >= 0) {
      let i = idx; while (i >= 0 && !lines[i].text) i--;
      let j = idx + 1; while (j < lines.length && !lines[j].text) j++;
      if (i >= 0) { a = lines[i].text; b = j < lines.length ? lines[j].text : ''; }
    }
    $('pip').classList.toggle('sing', ok && idx >= 0);
    if (l1.textContent === a && l2.textContent === b) return;
    l1.textContent = a; l2.textContent = b;
    if (uiOn()) { animate(l1, [{ opacity: 0, transform: 'translateY(45%)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: EASE.move }); animate(l2, [{ opacity: 0 }, { opacity: .58 }], { duration: 360, easing: 'linear' }); }
  },
  render() {
    const t = list[P.index], img = $('pipImg'), v = t && peek(t.key), url = P.artUrl || (v && v.url) || '';
    if (url) { if (img.getAttribute('src') !== url) img.src = url; img.hidden = false; } else img.hidden = true;
    $('pipS').textContent = t ? [displayTitle(t), t.artist].filter(Boolean).join(' · ') : '';
    PIP.lyric(true);
  },
  set(on) {
    if (PIP.on === !!on) return;
    PIP.on = !!on;
    document.documentElement.classList.toggle('pip', PIP.on);
    $('pip').hidden = !PIP.on;
    if (PIP.on) { if (openMenuClose) openMenuClose(); stopViz(); PIP.render(); updateTimeUI(true); const t = list[P.index]; if (t && LY.key !== t.key) loadLyrics(t); }
    else { onScroll(); if (NAV.view === 'list') { measureList(); scheduleRows(); } sizeAllViz(); updateTimeUI(true); startViz(); }
    stopClock(); startClock();
  },
};
if (platform.pip && platform.pip.controls) {                      // PC: 창 안에 단추 (안드로이드는 시스템이 단추를 얹어 줌)
  const b = (ic, title, fn, cls = '') => el('button', { class: 'ib ' + cls, title, 'aria-label': title, onclick: fn }, icon(ic));
  $('pipCtl').append(b('prev', '이전 곡', () => prev()), el('button', { class: 'play', id: 'pipPlay', title: '재생 / 일시정지', 'aria-label': '재생', onclick: () => togglePlay() }, playGlyph()), b('next', '다음 곡', () => next()), b('expand', '원래 크기로', () => platform.pip.exit()));
}
$('pipArt').onclick = () => { if (platform.pip && platform.pip.exit) platform.pip.exit(); };
if (platform.name === 'android') $('pip').classList.add('grow');
if (platform.onPip) platform.onPip((on, fail) => { if (fail) toast('작은 창을 띄울 수 없어요 — 휴대폰 설정에서 울림의 “화면 속 화면(PIP)”을 허용해 주세요'); PIP.set(on); });
if (platform.onSys) platform.onSys(() => renderSettings());      // 알림 권한을 묻는 창에 답했음
if (platform.onTile) platform.onTile(r => { if (r === 2 || r === 1) toast(r === 2 ? '빠른 설정에 넣었어요' : '이미 빠른 설정에 있어요'); });
/** 안드로이드에 '다른 앱으로 갈 때 저절로 작은 창으로' 를 알림 — 설정을 켰고 재생 화면을 보며 듣는 중일 때만 */
function pushPip() { if (platform.pip && platform.pip.auto) platform.pip.auto(!!S.pipAuto && PL.open && isPlaying()); }

/* ======================= 토스트 · 대화상자 · 메뉴 ======================= */
let toastT = 0;
/** 잠깐 뜨는 알림. action: { label, fn } → 알림 안에 단추 하나 (예: 만든 플레이리스트 '보기'), 조금 더 오래 보임 */
function toast(msg, action = null) {
  const t = $('toast');
  const hide = () => { clearTimeout(toastT); t.classList.remove('show', 'act'); };
  t.replaceChildren(el('span', {}, msg), ...(action ? [el('button', { class: 'link', onclick: () => { hide(); action.fn(); } }, action.label)] : []));
  t.classList.toggle('act', !!action); t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(hide, action ? 5000 : 2600);
}
/* 대화상자 · 메뉴: 나타날 때 살짝 커지며, 사라질 때는 먼저 자리를 비우고(다음 메뉴와 겹치지 않게 이름을 바꿈) 흐려짐 */
const setModal = f => { openModal = f; backState(); };
const setMenu = f => { openMenuClose = f; backState(); };
function modalIn(m) {
  const box = m.firstElementChild, dim = el('i', { class: 'dim' });
  m.prepend(dim); document.body.append(m);
  animate(dim, [{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'linear' });
  animate(box, [{ opacity: 0, transform: narrow() ? 'translateY(34px) scale(.97)' : 'translateY(12px) scale(.96)' }, { opacity: 1, offset: .45 }, { opacity: 1, transform: 'none' }], { duration: 300, easing: EASE.move });
}
function modalOut(m) {
  if (reduced() || !uiOn()) { m.remove(); return; }
  m.classList.replace('modal', 'modal-out');
  Promise.all([...m.children].map(c => animate(c, [{ opacity: 1 }, { opacity: 0 }], { duration: 130, easing: 'linear', fill: 'forwards' }))).then(() => m.remove());
}
function menuIn(menu, r, up) {
  const x = clamp(r.left + r.width / 2 - menu.offsetLeft, 0, menu.offsetWidth);
  menu.style.transformOrigin = `${x}px ${up ? '100%' : '0'}`;
  animate(menu, [{ opacity: 0, transform: 'scale(.9)' }, { opacity: 1, offset: .5 }, { opacity: 1, transform: 'none' }], { duration: 240, easing: EASE.move });
}
function menuOut(menu) {
  if (reduced() || !uiOn()) { menu.remove(); return; }
  menu.classList.replace('menu', 'menu-out');
  animate(menu, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 110, easing: 'linear', fill: 'forwards' }).then(() => menu.remove());
}
let openModal = null;
function dialog({ title, text, input, okText = '확인', cancelText = '취소', maxLength = 20 }) {
  return new Promise(resolve => {
    const inp = input != null ? el('input', { type: 'text', value: input, maxlength: String(maxLength) }) : null;
    const prev = openModal;                       // 관리 창 위에 열렸으면 닫을 때 되돌려 준다
    const close = v => { modalOut(m); setModal(prev); resolve(v); };
    const ok = () => close(inp ? inp.value.trim() || null : true);
    const m = el('div', { class: 'modal', onclick: e => { if (e.target === m) close(null); } },
      el('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true' }, el('h3', {}, title), text ? el('p', {}, text) : null, inp,
        el('div', { class: 'acts' }, el('button', { class: 'btn ghost', onclick: () => close(null) }, cancelText), el('button', { class: 'btn primary', onclick: ok }, okText))));
    if (inp) inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    modalIn(m); setModal(() => close(null));
    setTimeout(() => (inp || m.querySelector('.primary')).focus(), 30);
    if (inp) inp.select();
  });
}
let openMenuClose = null;
/** items: [아이콘, 글, 할 일, 오른쪽 작은 글씨?] · null = 구분선 · false = 숨김 */
function openMenu(anchor, items, { align = 'right' } = {}) {
  if (openMenuClose) openMenuClose();
  const menu = el('div', { class: 'menu', role: 'menu' });
  const clean = [];
  for (const it of items) {
    if (it === false || it === undefined) continue;
    if (!it && (!clean.length || !clean[clean.length - 1])) continue;
    clean.push(it);
  }
  while (clean.length && !clean[clean.length - 1]) clean.pop();
  for (const it of clean) {
    if (!it) { menu.append(el('hr')); continue; }
    const [ic, label, fn, hint] = it;
    menu.append(el('button', { role: 'menuitem', title: label, onclick: () => { close(); fn(); } }, icon(ic), el('span', { class: 'lb' }, label), hint ? el('small', {}, hint) : null));
  }
  document.body.append(menu);
  const r = anchor.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = clamp(align === 'left' ? r.left : r.right - mw, 8, innerWidth - mw - 8) + 'px';
  // 아래가 모자라거나, 화면 아래쪽(고르기 막대 등)에서 열면 위로
  const up = r.bottom + 6 + mh > innerHeight || (r.top > innerHeight * 0.6 && r.top - mh - 6 >= 8);
  menu.style.top = (up ? Math.max(8, r.top - mh - 6) : r.bottom + 6) + 'px';
  const onDoc = e => { if (!menu.contains(e.target)) close(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  let shut = false;
  function close() { if (shut) return; shut = true; menuOut(menu); document.removeEventListener('pointerdown', onDoc, true); document.removeEventListener('keydown', onKey); setMenu(null); }
  setTimeout(() => { if (shut) return; document.addEventListener('pointerdown', onDoc, true); document.addEventListener('keydown', onKey); }, 0);
  setMenu(close); menuIn(menu, r, up);
}

/** 작은 창 (재생 속도 등): 메뉴처럼 버튼 근처에 뜨고 바깥을 누르거나 Esc 로 닫힘 */
function openPopover(anchor, box) {
  if (openMenuClose) openMenuClose();
  box.classList.add('menu');
  document.body.append(box);
  const r = anchor.getBoundingClientRect(), mw = box.offsetWidth, mh = box.offsetHeight;
  box.style.left = clamp(r.left + r.width / 2 - mw / 2, 8, innerWidth - mw - 8) + 'px';
  box.style.top = (r.bottom + 8 + mh > innerHeight ? Math.max(8, r.top - mh - 8) : r.bottom + 8) + 'px';
  const onDoc = e => { if (!box.contains(e.target) && !anchor.contains(e.target)) close(); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  let shut = false;
  function close() { if (shut) return; shut = true; menuOut(box); document.removeEventListener('pointerdown', onDoc, true); document.removeEventListener('keydown', onKey); setMenu(null); }
  setTimeout(() => { if (shut) return; document.addEventListener('pointerdown', onDoc, true); document.addEventListener('keydown', onKey); }, 0);
  setMenu(close); menuIn(box, r, r.bottom + 8 + mh > innerHeight);
  const f = box.querySelector('.knob, button'); if (f) f.focus({ preventScroll: true });
}

/* ======================= 키보드 · 끌어놓기 · 뒤로가기 ======================= */
document.addEventListener('keydown', e => {
  if (e.defaultPrevented) return;
  if (openModal) { if (e.key === 'Escape') { e.preventDefault(); openModal(); } return; }   // 맨 위 창만 닫기 (대화상자 → 관리 창 순서)
  if (openMenuClose) return;                     // 메뉴가 열려 있으면 메뉴가 처리 (Esc 로 닫기)
  const tg = e.target;
  if (tg.closest && tg.closest('input[type=text]') && e.key === 'Escape') { if (tg.id === 'searchInput') { toggleSearch(false); tg.blur(); } return; }
  if (tg.closest && (tg.closest('input[type=text], select, .vs, .knob, .menu') || (tg.matches('input[type=range]') && e.key.startsWith('Arrow')))) return;
  if (e.key === 'Enter' && tg.closest && tg.closest('button, [role=button]')) return;
  const a = engine.deck.a, ctrl = e.ctrlKey || e.metaKey;
  if (EDIT.on && e.key === 'Escape') { exitEdit(); return; }
  if (EDIT.on && e.key === 'Delete' && EDIT.sel.size && !shown.virtual) { if (DRAG) DRAG.cancel(); removeTracks(selectedIdx()); return; }
  // Ctrl+A: 목록 화면에서 보이는 곡 모두 고르기
  if (ctrl && e.key.toLowerCase() === 'a' && NAV.view === 'list' && !PL.open && shown.tracks.length) { e.preventDefault(); if (!EDIT.on) enterEdit(); selectAllVisible(true); return; }
  if (e.key === 'Escape') { if (PL.open) closePlayer(); else if (!$('searchBox').hidden) toggleSearch(false); else back(); return; }
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'ArrowRight' && ctrl) { e.preventDefault(); next(); }
  else if (e.key === 'ArrowLeft' && ctrl) { e.preventDefault(); prev(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); seekTo(a.currentTime + 5); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); seekTo(a.currentTime - 5); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); S.volume = clamp(S.volume + 0.05, 0, 1); S.muted = false; engine.setVolume(S.volume, false); renderVolume(); saveSettings(); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); S.volume = clamp(S.volume - 0.05, 0, 1); engine.setVolume(S.volume, S.muted); renderVolume(); saveSettings(); }
  else if (e.key.toLowerCase() === 'm' && !ctrl) { S.muted = !S.muted; engine.setVolume(S.volume, S.muted); renderVolume(); saveSettings(); }
  else if (e.key.toLowerCase() === 'o' && ctrl) { e.preventDefault(); pickFiles(); }
  else if (e.key.toLowerCase() === 'f' && ctrl) { e.preventDefault(); if (PL.open) closePlayer(); toggleSearch(true); }
  else if (e.key.toLowerCase() === 'l' && ctrl) { e.preventDefault(); $('btnLyr').click(); }
});
// 버튼에 포커스가 있어도 스페이스는 '재생/일시정지'로만 동작하게
document.addEventListener('keyup', e => { if (e.key === ' ' && !openModal && e.target.closest && e.target.closest('button') && !e.target.closest('.menu')) e.preventDefault(); }, true);
const dropEl = el('div', { class: 'drop', hidden: true }, '여기에 놓으면 플레이리스트에 추가돼요');
document.body.append(dropEl);
let dragDepth = 0;
const hasFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
window.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; dropEl.textContent = `여기에 놓으면 '${target().name}'에 추가돼요`; dropEl.hidden = false; });
window.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; dropEl.hidden = true; } });
window.addEventListener('drop', async e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; dropEl.hidden = true;
  try { addItems(await platform.fromDrop(e.dataTransfer), { play: !isPlaying(), open: NAV.view !== 'list' }); } catch (err) { toast('파일을 추가하지 못했어요'); }
});
let PREV = null;
// 안드로이드 뒤로 가기: 맨 위에 열린 것부터 닫고, 홈이면 false (앱이 뒤로 감)
window.__ullimBack = () => {
  const p = PREV; PREV = null;                       // 미리 보기 중이었으면 그 자리에서 이어서
  if (openModal) { openModal(); return true; }
  if (openMenuClose) { openMenuClose(); return true; }
  if (EDIT.on) { exitEdit(); return true; }
  if (PL.open) {
    if (p && p.kind === 'tab') p.reset();
    if (narrow() && !pair() && PL.tab) setPlayerTab(null); else closePlayer();
    return true;
  }
  if (!$('searchBox').hidden) { toggleSearch(false); return true; }
  const done = back(p && p.kind === 'view' ? { motion: 'out', at: p.at } : {});
  if (p && p.kind === 'view') p.reset();
  return done;
};
/* 뒤로 가기 미리 보기 (안드로이드 14+): 손가락을 옆에서 끌고 있는 동안 맨 위의 것이 살짝 물러나며 뒤가 비치고, 놓으면 닫히거나 되돌아옴 */
window.__ullimBackStart = () => {
  if (PREV) PREV.reset();
  PREV = null;
  if (reduced() || !uiOn() || EDIT.on || !$('searchBox').hidden && !PL.open && !openModal && !openMenuClose) return;
  if (openModal || openMenuClose) {
    const all = document.querySelectorAll(openModal ? '.modal > .dialog' : '.menu'), n = all[all.length - 1];
    if (n) PREV = { kind: 'pop', set: p => { n.style.transform = `scale(${1 - p * 0.08})`; n.style.opacity = String(1 - p * 0.3); }, reset: () => { n.style.transform = n.style.opacity = ''; } };
  } else if (PL.open && !(narrow() && !pair() && PL.tab)) {
    if (!narrow() || SHEET.run) return;
    cover(false); sheetMeasure(); document.documentElement.classList.add('sheeting');
    PREV = { kind: 'player', set: p => sheetSet(1 - p * 0.2), reset: () => { if (PL.open && !SHEET.run) sheetGo(1); } };
  } else if (PL.open) {
    const n = $('pPanel');
    PREV = { kind: 'tab', set: p => { n.style.transform = `translateY(${p * 26}px)`; n.style.opacity = String(1 - p * 0.45); }, reset: () => { n.style.transform = n.style.opacity = ''; } };
  } else if (NAV.stack.length || NAV.view !== 'home') {
    const n = $(VIEWS[NAV.view]);
    n.classList.add('swiping');
    PREV = { kind: 'view', at: 0, set(p) { this.at = p * 46; n.style.transform = `translateX(${this.at}px)`; n.style.opacity = String(1 - p * 0.28); }, reset: () => { n.classList.remove('swiping'); n.style.transform = n.style.opacity = ''; } };
  }
};
window.__ullimBackProgress = p => { if (PREV) { moving(200); PREV.set(clamp(+p || 0, 0, 1)); } };
window.__ullimBackCancel = () => { const p = PREV; PREV = null; if (p) p.reset(); };
const flush = () => { S.lastPos = P.index >= 0 ? engine.deck.a.currentTime || 0 : 0; store(LS.set, S); savePlaylists(); store(RECENT_KEY, recent); };
window.addEventListener('pagehide', flush);
window.addEventListener('beforeunload', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
// 첫 터치/클릭에 오디오 엔진 깨우기 (브라우저 정책)
const wake = () => { engine.resume(); };
window.addEventListener('pointerdown', wake, { once: true, capture: true });
window.addEventListener('keydown', wake, { once: true, capture: true });

/* ======================= 시작 ======================= */
/** 마지막에 듣던 곡을 그 위치에 (그 곡이 지금 목록에 없으면 — 홈의 최근 · 장르에서 튼 곡 — 그 곡이 든 플레이리스트에서) */
async function restoreLast(key, pos, autoplay) {
  let i = list.findIndex(t => t.key === key);
  if (i < 0) {
    const pl = pls.find(p => p.tracks.some(t => t.key === key));
    if (pl) { playPl = pl; list = pl.tracks; order = []; i = list.findIndex(t => t.key === key); }
  }
  if (i < 0) return false;
  await playIndex(i, { autoplay, startAt: pos });
  return true;
}
async function init() {
  // 안드로이드: 화면 엔진(렌더러)이 죽어 앱이 화면을 새로 띄운 것이면, 듣던 곡을 그 위치부터 바로 이어서 재생 (이어 듣기 설정과 상관없이)
  const hint = platform.resumeHint ? platform.resumeHint() : null;
  const resumeKey = (hint || S.resume) ? S.lastKey : null, resumePos = hint && hint.pos >= 0 ? hint.pos / 1000 : S.lastPos || 0;   // 시작 전에 기억해 둔다
  applyTheme();
  setGlass(S.glass);
  lens($('pbarGlass')); lens($('bnavGlass'));
  window.__ullimPower = watchPower(platform.powerSave);
  renderTransport();
  go('home', { push: false });
  updateBadges();
  await engine.applyAll(S.fx, S.eq, !S.fxOn);
  if (!engine.workletSupported) toast('이 기기에서는 일부 음장 효과를 쓸 수 없어요');
  if (resumeKey && P.index < 0) await restoreLast(resumeKey, resumePos, !!hint);   // 그사이 사용자가 다른 곡을 틀었으면 건드리지 않음
  renderNowPlaying();
  queueMeta(list.filter(t => !t.tagged));
  if (platform.startupFiles) { try { const items = await platform.startupFiles(); if (items.length) addItems(items, { play: true }); } catch (e) { /* noop */ } }
  if (platform.ready) platform.ready();
  VZ.forEach(v => drawViz(v, true));
  if (S.liveSleep === false && platform.opt) platform.opt('liveSleep', false);
  if (S.handoff === false && platform.opt) platform.opt('handoff', false);
  if (platform.sys && platform.sys()) platform.opt('ownCard', S.ownCard !== false);
  pushPip();
  // 음장 · 이퀄라이저 화면은 켠 뒤 한가할 때 하나씩 미리 만들어 둠 (여는 시간도, 그 화면을 처음 열 때도 빠르게)
  const rest = [needFx, needEq];
  const idle = f => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 3000 }) : setTimeout(f, 120));
  const build = () => { const f = rest.shift(); if (f) { f(); idle(build); } };
  setTimeout(() => idle(build), 700);
  if (S.lyrShare) setTimeout(() => { if (lyricsNetOK()) flushFeedback().catch(() => {}); }, 15000);   // 인터넷이 끊겨 못 보낸 가사 의견 다시 보내기 (모바일 데이터면 다음에)
  if (S.lastVersion && S.lastVersion !== VERSION && isNewer(VERSION, S.lastVersion)) setTimeout(() => toast(`울림 ${VERSION}(으)로 업데이트했어요`), 1500);
  if (S.lastVersion !== VERSION) { S.lastVersion = VERSION; saveSettings(); if (platform.update && platform.update.cleanup) platform.update.cleanup(); }
  if (platform.update) {
    setTimeout(() => { if (S.autoUpdate) checkUpdate(); }, 12000);
    setInterval(() => { if (S.autoUpdate) checkUpdate(); }, 6 * 3600 * 1000);
  }
  setTimeout(() => backfillGenres(), 4000);
}

/* ======================= 자동 업데이트 =======================
   Windows: 새 설치 파일을 받아 두었다가 앱을 닫을 때 조용히 설치 (또는 '지금 다시 시작').
   Android: 새 버전이 나오면 알려 주고 [받기] → 브라우저가 GitHub 릴리스의 APK 를 받음 → 받은 파일을 눌러 설치.
   (앱이 직접 APK 를 내려받아 설치하는 기능은 Play 프로텍트가 '유해한 앱'으로 막아서 1.1.1 부터 쓰지 않음) */
const UPD = { state: 'idle', version: null, notes: '', url: '', err: '' };   // idle · checking · downloading · ready · available · installing · latest · error
const ANDROID_UPD = () => platform.name === 'android';
/** 새 버전이 있거나 받는 중인지 */
const updNew = () => ['downloading', 'ready', 'available', 'installing'].includes(UPD.state);
function updateHint() {
  const v = UPD.version;
  return UPD.state === 'checking' ? '새 버전을 확인하는 중이에요…'
    : UPD.state === 'downloading' ? `새 버전 ${v}을(를) 받는 중이에요…`
    : UPD.state === 'ready' ? `새 버전 ${v} 준비됨 — 앱을 닫으면 설치돼요`
    : UPD.state === 'available' ? `새 버전 ${v}이(가) 나왔어요 — [받기]를 누르면 브라우저에서 받아요`
    : UPD.state === 'installing' ? '설치하는 중이에요…'
    : UPD.state === 'latest' ? '최신 버전이에요'
    : UPD.state === 'error' ? '업데이트를 확인하지 못했어요 (인터넷 연결을 확인해 주세요)'
    : 'GitHub 에서 새 버전을 확인해요';
}
function renderUpdate() {
  const bar = $('updBar');
  const show = (UPD.state === 'available' && S.updHidden !== UPD.version) || UPD.state === 'ready' || UPD.state === 'installing';
  bar.hidden = !show;
  if (show) {
    if (UPD.state === 'available') {
      bar.replaceChildren(icon('import'),
        el('div', { class: 'tx' }, el('b', {}, `새 버전 ${UPD.version}`), el('span', {}, ' 나왔어요')),
        el('button', { class: 'btn primary', onclick: openUpdateDownload }, '받기'),
        el('button', { class: 'ib', title: '이 버전은 알리지 않기', 'aria-label': '이 버전은 알리지 않기', onclick: () => { S.updHidden = UPD.version; saveSettings(); renderUpdate(); } }, icon('close')));
    } else {
      const busy = UPD.state === 'installing';
      bar.replaceChildren(icon('import'),
        el('div', { class: 'tx' }, el('b', {}, `새 버전 ${UPD.version}`), el('span', {}, busy ? ' 설치하는 중…' : ' — 닫으면 자동으로 설치돼요')),
        el('button', { class: 'btn primary', disabled: busy, onclick: restartForUpdate }, '지금 다시 시작'));
    }
  }
  if (setOpen('upd')) renderSetPage();
  if (NAV.view === 'set') setSums();
}
function openUpdateDownload() {
  if (!UPD.url) return;
  platform.openExternal(UPD.url);
  toast('브라우저에서 받은 뒤, 받은 파일을 눌러 설치해 주세요 (재생목록 · 설정은 그대로예요)');
}
function restartForUpdate() {
  if (UPD.state !== 'ready') return;
  UPD.state = 'installing'; renderUpdate();
  flush();
  platform.update.restartNow();
}
function discardUpdate() {
  if (!platform.update || ['downloading', 'installing'].includes(UPD.state)) return;
  UPD.state = 'idle'; UPD.version = null; renderUpdate();
  Promise.resolve(platform.update.discard && platform.update.discard()).catch(() => {});
}
async function checkUpdate({ manual = false } = {}) {
  if (!platform.update || ['checking', 'downloading', 'installing'].includes(UPD.state)) return;
  if (UPD.state === 'ready') { if (manual) toast(`새 버전 ${UPD.version}이(가) 이미 준비되어 있어요`); return; }
  UPD.state = 'checking'; renderUpdate();
  try {
    const m = await fetchLatest();
    const newer = m.file && (ANDROID_UPD() ? Number(m.file.versionCode) > platform.update.versionCode() : isNewer(m.version, VERSION));
    if (!newer) { UPD.state = 'latest'; renderUpdate(); if (manual) toast('지금이 최신 버전이에요'); return; }
    UPD.version = m.version; UPD.notes = m.notes; UPD.url = m.file.url;
    if (ANDROID_UPD()) {
      if (manual && S.updHidden === m.version) { S.updHidden = null; saveSettings(); }   // 직접 확인하면 숨겼던 알림도 다시
      UPD.state = 'available'; renderUpdate();
      if (manual || S.updHidden !== m.version) toast(`새 버전 ${m.version}이(가) 나왔어요 — 화면 맨 위 [받기]를 눌러 주세요`);
      return;
    }
    UPD.state = 'downloading'; renderUpdate();
    if (manual) toast(`새 버전 ${m.version}을(를) 받는 중이에요`);
    await platform.update.download(m.file.url, m.file.sha256, Number(m.file.size), m.version);
    UPD.state = 'ready'; renderUpdate();
    toast(`새 버전 ${m.version}을(를) 받아 두었어요 — 앱을 닫으면 설치돼요`);
  } catch (e) {
    UPD.state = 'error'; UPD.err = String((e && e.message) || e); renderUpdate();
    if (manual) toast('업데이트를 확인하지 못했어요');
  }
}
init();

// 개발 · 테스트용
window.__ullim = { engine, S, get list() { return list; }, get pls() { return pls; }, get shown() { return shown; }, get playPl() { return playPl; },
  addItems, playIndex, playFromShown, applySoundPreset, go, back, P, NAV, PL, setTab: t => (t === 'list' ? showPlaylist(shown) : go(t)), showPlaylist, createPlaylist, renamePlaylist, deletePlaylist, duplicatePlaylist,
  addTracksTo, removeTracks, moveTrack, enterEdit, exitEdit, toggleSel, selectAllVisible, newPlaylistFrom, moveTracksTo, pickInto, pickToNew, folderName, suggestName, josa,
  get EDIT() { return EDIT; }, managePlaylists, toM3U, importPlaylists, checkUpdate, UPD, STAB, VQ, FLOW, stabText, LATENCY,
  openPlayer, closePlayer, setPlayerTab, playIn, renderHome, recentPl, genrePl, allSongsPl, genreGroups, library, get recent() { return recent; }, toggleSearch, LY, applyTheme, applyAccent, setPlayGlyph, lights, ACCENTS, get ACC() { return ACC; }, setGlassMode: () => setGlass(S.glass), openSet, renderSettings, SETV, SETS };

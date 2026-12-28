/*
 * 울림 — 플랫폼 연결층
 *   electron : window.ullimNative (preload)
 *   android  : window.UllimAndroid (JavascriptInterface)
 *   web      : 브라우저 (개발 · 미리보기용)
 */
export const AUDIO_EXT = ['mp3', 'm4a', 'm4b', 'mp4', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wav', 'wave', 'webm', 'weba', 'mka',
  // 코덱 엔진(FFmpeg wasm)으로 푸는 형식
  'ape', 'wv', 'tta', 'dsf', 'dff', 'wma', 'aif', 'aiff', 'aifc', 'ac3', 'eac3', 'dts', 'mp2', 'mpc', 'tak', 'shn', 'caf', 'w64'];
export const isAudioName = n => AUDIO_EXT.includes((n.split('.').pop() || '').toLowerCase());
const baseName = p => p.split(/[\\/]/).pop();

const W = window;
const cmdHandlers = [], openHandlers = [];
const emitCmd = (c, a) => cmdHandlers.forEach(f => f(c, a));
const emitOpen = items => openHandlers.forEach(f => f(items));

function webPlatform() {
  const blobs = new Map();
  const pick = (opts) => new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.multiple = true;
    if (opts.dir) inp.webkitdirectory = true; else inp.accept = 'audio/*,' + AUDIO_EXT.map(e => '.' + e).join(',');
    inp.onchange = () => resolve(fromFiles([...inp.files]));
    inp.oncancel = () => resolve(null);
    inp.click();
  });
  const fromFiles = files => files.filter(f => isAudioName(f.name) || /^audio\//.test(f.type))
    .sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name, 'ko', { numeric: true }))
    .map(f => { const u = URL.createObjectURL(f); blobs.set(u, f); return { key: u, name: f.name, temp: true }; });
  return {
    name: 'web', canScan: false, persistent: false,
    mediaUrl: key => key,
    tagSource: key => blobs.get(key) || key,
    pickFiles: () => pick({}),
    pickFolder: () => pick({ dir: true }),
    fromDrop: async dt => fromFiles([...(dt.files || [])]),
    audioOut: { pickSink: true },
  };
}

function electronPlatform() {
  const N = W.ullimNative;
  const items = paths => (paths || []).map(p => ({ key: p, name: baseName(p) }));
  N.onCommand((c, a) => emitCmd(c, a));
  N.onOpenFiles(paths => emitOpen(items(paths)));
  return {
    name: 'electron', canScan: true, scanLabel: '음악 폴더', persistent: true,
    mediaUrl: key => 'app://ullim/media?p=' + encodeURIComponent(key),
    tagSource: key => 'app://ullim/media?p=' + encodeURIComponent(key),
    pickFiles: async () => { const r = await N.pickFiles(); return r == null ? null : items(r); },      // null = 고르지 않고 닫음
    pickFolder: async () => { const r = await N.pickFolder(); return r == null ? null : items(r); },
    scanLibrary: async () => items(await N.scanMusic()),
    fromDrop: async dt => {
      const paths = [...(dt.files || [])].map(f => N.pathForFile(f)).filter(Boolean);
      return items(await N.expandPaths(paths));
    },
    startupFiles: async () => items(await N.startupFiles()),
    nowPlaying: info => N.nowPlaying(info),
    httpGet: url => N.httpGet(url),
    httpPost: (url, body) => N.httpPost(url, body),
    savePlaylist: (name, text) => N.savePlaylist(name, text),
    openPlaylists: () => N.openPlaylists(),
    findLrc: key => N.findLrc(key),
    openExternal: url => N.openExternal(url),
    // 고음질 출력: 출력 장치 고르기는 Web Audio(setSinkId), Windows 소리 설정 열기만 메인 프로세스로
    audioOut: { pickSink: true, openSoundSettings: () => { try { N.openSoundSettings && N.openSoundSettings(); } catch (e) { /* noop */ } } },
    setTheme: (bg, light) => { try { N.setTheme && N.setTheme(bg, light); } catch (e) { /* noop */ } },
    // 창 상태: off = 안 보임(내림 · 숨김 · 화면 잠금), front = 맨 앞에 있음 → 화면 그리는 일을 쉬거나 줄임 (app.js SCR)
    onWindow: f => { if (N.onWindow) N.onWindow(f); },
    // Windows 강조 색
    systemColor: f => { if (N.onAccent) N.onAccent(f); },
    // 미니 창: 창을 작게 줄여 늘 위에 (지금 가사 · 재생 단추)
    pip: N.miniWindow ? { controls: true, enter: () => N.miniWindow(true), exit: () => N.miniWindow(false) } : null,
    onPip: f => { if (N.onMini) N.onMini(f); },
    // 한가할 때 캐시 비우기 (메인 프로세스가 '메모리 부족' 알림을 보내 줌 — desktop/main.js scheduleTrim)
    trimMemory: () => { try { N.trimMemory && N.trimMemory(); } catch (e) { /* noop */ } },
    // 자동 업데이트: 설치 프로그램으로 설치한 앱에서만 (압축 파일 · 개발 실행은 제외)
    update: N.updateSupported ? {
      download: (url, sha256, size, version) => N.updateDownload(url, sha256, size, version),
      discard: () => N.updateDiscard(),
      restartNow: () => N.updateRestart(),
    } : null,
  };
}

function androidPlatform() {
  const A = W.UllimAndroid;
  let seq = 0;
  const pending = new Map();
  W.__ullimResolve = (id, json, err) => {
    const p = pending.get(id); if (!p) return;
    pending.delete(id);
    if (err) p.reject(new Error(err)); else { try { p.resolve(json ? JSON.parse(json) : null); } catch (e) { p.reject(e); } }
  };
  W.__ullimCommand = (c, a) => emitCmd(c, a);
  W.__ullimOpen = json => { try { emitOpen(JSON.parse(json)); } catch (e) { /* noop */ } };
  const netFns = [], outFns = [], pipFns = [], colorFns = [], tileFns = [], nightFns = [];
  const has = m => typeof A[m] === 'function';
  const json = (m, d) => { try { return JSON.parse(A[m]() || 'null') || d; } catch (e) { return d; } };
  const root = document.documentElement;
  /* 화면 가장자리(상태 표시줄 · 카메라 구멍 · 아래 손짓 막대 · 접는 자리): 앱이 알려 준 값을 CSS 로 — env(safe-area-inset-*) 는 웹뷰 판마다 달라서 */
  const setInsets = o => {
    if (!o) return;
    for (const [k, v] of [['--sat', o.t], ['--sar', o.r], ['--sab', o.b], ['--sal', o.l]]) if (v != null) root.style.setProperty(k, v + 'px');
    root.classList.toggle('kb', !!o.kb);                      // 자판이 올라와 있음 → 아래 메뉴 · 재생 막대가 자리를 내줌
  };
  W.__ullimInsets = setInsets;
  if (has('insets')) setInsets(json('insets', null));
  /* 접는 폰: 반쯤 접어 세우면(위 절반 · 아래 절반) 재생 화면이 위에는 그림 · 가사, 아래에는 단추로 나뉨 */
  const setFold = o => {
    const half = !!(o && o.half);
    if (half) root.dataset.fold = o.vertical ? 'v' : 'h'; else delete root.dataset.fold;
    root.style.setProperty('--fold', half ? (o.vertical ? o.x : o.y) + 'px' : '50%');
    W.dispatchEvent(new Event('resize'));
  };
  W.__ullimFold = o => { try { setFold(typeof o === 'string' ? JSON.parse(o) : o); } catch (e) { /* noop */ } };
  W.__ullimPipFail = () => { for (const f of pipFns) { try { f(false, true); } catch (e) { console.warn(e); } } };
  W.__ullimTile = r => { for (const f of tileFns) { try { f(r); } catch (e) { /* noop */ } } };
  const sysFns = [];
  W.__ullimSys = () => { for (const f of sysFns) { try { f(); } catch (e) { /* noop */ } } };
  W.__ullimPip = on => { for (const f of pipFns) { try { f(!!on); } catch (e) { console.warn(e); } } };
  W.__ullimPalette = c => { for (const f of colorFns) { try { f(c || null); } catch (e) { /* noop */ } } };
  W.__ullimNight = on => { for (const f of nightFns) { try { f(!!on); } catch (e) { console.warn(e); } } };
  W.__ullimNet = t => { for (const f of netFns) { try { f(t); } catch (e) { /* noop */ } } };
  W.__ullimAudioOut = json => { let o; try { o = JSON.parse(json); } catch (e) { return; } for (const f of outFns) { try { f(o); } catch (e) { /* noop */ } } };
  const call = (method, ...args) => new Promise((resolve, reject) => {
    const id = 'r' + (++seq);
    pending.set(id, { resolve, reject });
    try { A.call(method, JSON.stringify(args), id); } catch (e) { pending.delete(id); reject(e); }
  });
  const origin = location.origin;
  return {
    name: 'android', canScan: true, scanLabel: '기기 음악', persistent: true,
    mediaUrl: key => origin + '/media?u=' + encodeURIComponent(key),
    tagSource: key => origin + '/media?u=' + encodeURIComponent(key),
    pickFiles: () => call('pickFiles'),
    pickFolder: () => call('pickFolder'),
    scanLibrary: () => call('scanLibrary'),
    httpGet: url => call('httpGet', url),
    httpPost: (url, body) => call('httpPost', url, body),
    openExternal: url => { try { A.openUrl(url); } catch (e) { /* noop */ } },
    fromDrop: async () => [],
    nowPlaying: info => { try { A.nowPlaying(JSON.stringify(info)); } catch (e) { /* noop */ } },
    setTheme: (bg, light) => { try { A.setSystemBars(bg, !!light); } catch (e) { /* noop */ } },
    release: keys => { try { A.release(JSON.stringify(keys)); } catch (e) { /* noop */ } },
    haptic: kind => { try { A.haptic(String(kind || 'long')); } catch (e) { /* noop */ } },          // 손끝 진동 (시스템 터치 진동 설정을 따름). kind: app.js haptic
    // 화면 주사율: 움직이는 동안 'fast', 잠잠하면 'calm' (안드로이드 15+ 에서 배터리를 아낌)
    pace: has('pace') ? p => { try { A.pace(p); } catch (e) { /* noop */ } } : null,
    // 뒤로 갈 곳이 있는지 → 있으면 앱이 뒤로 가기 몸짓을 받아 미리 보여 줌, 없으면 시스템이 홈으로 나가는 모습을 보여 줌
    backState: has('backState') ? v => { try { A.backState(!!v); } catch (e) { /* noop */ } } : null,
    // 이 기기에서 되는 것들 { sdk, oneui, name, live, pip, widgets, lockWidget, coverWidget, tiles, handoff, haptic }
    sys: has('sys') ? () => json('sys', null) : null,
    sysAct: (what, arg) => { try { return !!A.sysAct(String(what), String(arg || '')); } catch (e) { return false; } },
    opt: has('opt') ? (k, v) => { try { A.opt(k, !!v); } catch (e) { /* noop */ } } : null,
    // 수면 타이머를 실시간 정보(상태 표시줄 · 나우 바)로. o: { at } · { end: true } · null
    sleep: has('sleep') ? o => { try { A.sleep(JSON.stringify(o || {})); } catch (e) { /* noop */ } } : null,
    // 홈 · 잠금 화면 위젯과 빠른 설정 버튼에 보여 줄 음장 상태 (app.js pushWidgets)
    widgets: has('widgets') ? o => { try { A.widgets(JSON.stringify(o)); } catch (e) { /* noop */ } } : null,
    pip: has('pip') && json('sys', {}).pip ? { enter: () => { try { A.pip('enter'); } catch (e) { /* noop */ } }, auto: v => { try { A.pip(v ? 'auto' : 'manual'); } catch (e) { /* noop */ } } } : null,
    onPip: f => pipFns.push(f),
    onTile: f => tileFns.push(f),
    onSys: f => sysFns.push(f),
    // 휴대폰이 어두운 화면인지 (안드로이드 10+). 웹뷰의 prefers-color-scheme 는 앱의 바탕 테마만 봐서 휴대폰 설정을 따라가지 않음
    // 지금 값(모르면 null)을 돌려주고, 바뀌면 f 로 알림
    night: f => { nightFns.push(f); const n = json('sys', {}).night; return n == null ? null : !!n; },
    systemColor: f => { colorFns.push(f); if (has('palette')) { try { const c = A.palette(); if (c) f(c); } catch (e) { /* noop */ } } },
    // 화면의 아무 곳에서나 색 뽑기 (안드로이드 17 시스템 스포이트) → '#rrggbb', 고르지 않으면 null
    eyeDropper: json('sys', {}).eyeDropper ? () => call('eyeDropper') : null,
    exit: () => { try { A.exitApp(); } catch (e) { /* noop */ } },
    ready: () => { try { A.ready(); } catch (e) { /* noop */ } },
    // 화면 엔진(렌더러)이 죽어 새로 띄웠을 때: 그때 재생 중이던 위치 { pos: ms } — 한 번만, 없으면 null
    resumeHint: () => { try { const h = A.resumeHint ? A.resumeHint() : ''; return h ? JSON.parse(h) : null; } catch (e) { return null; } },
    powerSave: () => { try { return !!A.powerSave(); } catch (e) { return false; } },
    // 연결 종류: 'wifi' · 'cellular' · 'other' · 'none' · 'unknown' — 바뀌면 onNetwork 로 알림
    network: () => { try { return String(A.net() || 'unknown'); } catch (e) { return 'unknown'; } },
    onNetwork: f => netFns.push(f),
    // 고음질 출력 (DAC): 지금 출력 장치 · USB DAC 형식(안드로이드 14+) — 바뀌면 onChange
    audioOut: {
      info: () => { try { return JSON.parse(A.audioOut() || '{}'); } catch (e) { return {}; } },
      setMode: m => { try { A.setHiRes(String(m)); } catch (e) { /* noop */ } },
      openSwitcher: has('outputSwitcher') ? () => { try { return !!A.outputSwitcher(); } catch (e) { return false; } } : null,
      onChange: f => outFns.push(f),
    },
    // 새 버전 알림만 (받기 · 설치는 브라우저 → 안드로이드 설치 화면)
    update: {
      versionCode: () => { try { return Number(A.versionCode()) || 0; } catch (e) { return 0; } },
    },
  };
}

export const platform = W.ullimNative ? electronPlatform() : W.UllimAndroid ? androidPlatform() : webPlatform();
platform.onCommand = f => cmdHandlers.push(f);
platform.onOpenFiles = f => openHandlers.push(f);

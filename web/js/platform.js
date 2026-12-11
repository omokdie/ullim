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
  const netFns = [], outFns = [];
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
    haptic: () => { try { A.haptic(); } catch (e) { /* noop */ } },          // 길게 눌러 고르기 시작할 때 '툭' (시스템 터치 진동 설정을 따름)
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

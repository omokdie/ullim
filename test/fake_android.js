/* 가짜 UllimAndroid (화면 시험용): 안드로이드 17 · One UI 9 휴대폰인 척하고, 화면이 부른 것을 window.__bridge 에 차례로 적는다.
   window.__fakeSys 를 먼저 넣어 두면 그 기기인 척한다 (예: { sdk: 29 }) */
(() => {
  const log = window.__bridge = [];
  const note = (k, ...a) => { log.push([k, ...a]); };
  const sys = Object.assign({ sdk: 37, oneui: '9.0', name: 'Galaxy S26', live: 'on', promoted: true, pip: true, widgets: true, lockWidget: true, coverWidget: false, tiles: true, handoff: true, haptic: true, eyeDropper: true, card: 'ok' }, window.__fakeSys || {});
  window.__readyCalled = false;
  window.__np = [];
  window.UllimAndroid = {
    call(method, args, id) {
      const a = JSON.parse(args); note('call', method, ...a);
      const done = (v, err) => window.__ullimResolve(id, v === undefined ? null : JSON.stringify(v), err || null);
      if (method === 'scanLibrary') setTimeout(() => done(window.__fakeScan || []), 30);
      else if (method === 'eyeDropper') setTimeout(() => done(window.__fakeColor || '#33aa77'), 30);
      else if (method === 'httpGet') fetch(a[0]).then(r => r.text().then(body => done({ status: r.status, body }))).catch(() => done(undefined, 'offline'));
      else if (method === 'httpPost') done({ status: 200, body: '' });
      else setTimeout(() => done(undefined, 'no'), 10);
    },
    nowPlaying(json) { window.__np.push(JSON.parse(json)); },
    net() { return 'wifi'; }, powerSave() { return !!window.__fakeSaving; }, versionCode() { return 14; },
    setSystemBars(c, l) { window.__bars = [c, l]; },
    ready() { window.__readyCalled = true; }, exitApp() { note('exit'); }, openUrl(u) { note('openUrl', u); }, release() {}, resumeHint() { return ''; },
    audioOut() { return JSON.stringify(window.__fakeOut || {}); }, setHiRes(m) { note('hires', m); },
    insets() { return JSON.stringify(window.__fakeInsets || { t: 40, r: 0, b: 24, l: 0 }); },
    pace(p) { note('pace', p); }, backState(v) { window.__back = v; note('back', v); }, haptic(k) { note('haptic', k); },
    sys() { return JSON.stringify(sys); }, sysAct(w, a) { note('sysAct', w, a); return true; }, opt(k, v) { note('opt', k, v); },
    sleep(json) { note('sleep', JSON.parse(json)); }, pip(m) { note('pip', m); if (m === 'enter') setTimeout(() => window.__ullimPip(true), 20); },
    palette() { return window.__fakePalette || '#6b8f3a'; }, outputSwitcher() { note('switcher'); return true; },
    widgets(json) { note('widgets', JSON.parse(json)); },
  };
})();

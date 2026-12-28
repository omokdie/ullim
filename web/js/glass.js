/*
 * 울림 — 리퀴드 글라스 (유리 재질)
 *
 * 모드 (html[data-glass])
 *   off   : 배터리 절약 — 뒤를 흐리지 않고 거의 불투명하게. 가장자리의 빛은 그대로 (한 번 그려 두면 GPU 일 없음)
 *   light : 은은하게 (기본) — 뒤를 고루 흐리고, 가장자리 16px 만 옅게 휘어 보임
 *   rich  : 진하게 — 덜 흐려서 뒤가 비치고, 가장자리 20px 가 물방울처럼 또렷하게 휘어 보임
 *   auto  : 설정값. light, 배터리 절약 모드 · 배터리 20% 이하(충전 중 아님) · '투명도 줄이기'(Windows 의 투명 효과 끔) 이면 off
 *
 * 굴절: 요소 크기에 맞춘 '변위 지도'(가장자리에서 안쪽 화면을 조금 끌어와, 종이에 얹은 물방울처럼 휘어 보이게)를 만들어
 *       SVG feDisplacementMap 으로 backdrop-filter 에 건다 (Chromium: Electron · 안드로이드 WebView).
 *  - 지도는 크기가 바뀔 때만 한 번 그린다. 움직이는 효과(애니메이션)는 없다.
 *  - 유리 위나 바로 옆(40px)에서 무언가 바뀌면 크롬은 유리를 통째로 다시 계산한다 → 자주 바뀌는 것(진행 막대 · 재생 아이콘 · 시간 글자)은 같은 장면에 모아서 바꾼다 (flow.js).
 */
const NS = 'http://www.w3.org/2000/svg';
let pref = 'auto', saving = false, mode = 'light', seq = 0;
const items = new Map();          // 요소 → { id, w, h, key }
const reduceMq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-transparency: reduce)') : null;

/** 가장자리에서 안쪽으로 u(0~1) 만큼 들어온 자리가 더 안쪽의 화면을 끌어오는 양 0~1. 종이에 얹은 물방울처럼: 맨 가장자리는 두께가 없어 그대로(바깥의 글자가 끊기지 않고 이어짐),
    조금 들어오면 가장 많이, 거기서부터 고르게 줄어 안쪽 끝에서 다시 그대로 */
const RISE = 0.2, bend = u => u < RISE ? Math.sin(Math.PI / 2 * u / RISE) : ((1 - u) / (1 - RISE)) ** 1.2;
/** 가장 많이 끌어오는 거리 = 테두리 두께의 몇 배. 뒤의 글자는 (1 - PULL * 1.2 / (1 - RISE)) 의 역수, 곧 2.2 배까지 늘어나 보임.
    0.66 을 넘으면 안 됨: 바깥쪽이 안쪽보다 더 깊은 곳을 비추게 되어 글자가 거울처럼 뒤집히고, 낮은 막대에서는 위 가장자리와 아래 가장자리가 가운데의 같은 글자를 한 번씩 비춤 (1.5.1 까지 그랬음) */
const PULL = 0.36;
/** 둥근 사각형 가장자리에서 안쪽으로 끌어오는 변위 지도 bend (R = x, G = y, 128 = 그대로) 와, 굴절이 보이는 자리 edge (불투명 = 또렷한 가장자리 → 투명 = 흐린 가운데).
    크롬은 필터에 든 그림을 화면을 그릴 때마다 통째로 그래픽 쪽에 넘기므로 작게 만든다: bend 는 1/2, 부드러운 edge 는 1/4 크기 (늘려도 티가 안 남) */
export function lensMap(w, h, radius, bezel, clear) {
  const R = Math.max(0, Math.min(radius, w / 2, h / 2)), hw = w / 2, hh = h / 2;
  const draw = (s, put) => {
    const W = Math.max(2, Math.round(w * s)), H = Math.max(2, Math.round(h * s)), c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }), img = g.createImageData(W, H);      // 바로 되읽으므로 CPU 캔버스: GPU 에서 되읽기를 기다리면 접고 펼 때 · 돌릴 때 · 창 크기를 바꿀 때 화면이 멈칫함
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const px = (x + 0.5) * w / W, py = (y + 0.5) * h / H, qx = Math.abs(px - hw) - (hw - R), qy = Math.abs(py - hh) - (hh - R);
      const u = (R - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0)) / bezel;      // 가장자리 0 → 안쪽 1
      let nx = 0, ny = 0;                                     // 바깥쪽 방향
      if (qx > 0 && qy > 0) { const L = Math.hypot(qx, qy) || 1; nx = qx / L; ny = qy / L; } else if (qx > qy) nx = 1; else ny = 1;
      put(img.data, (y * W + x) * 4, u, px < hw ? nx : -nx, py < hh ? ny : -ny);
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  };
  return {
    bend: draw(0.5, (d, i, u, nx, ny) => { const m = u < 1 ? bend(Math.max(0, u)) * 127 : 0; d[i] = Math.round(128 + nx * m); d[i + 1] = Math.round(128 + ny * m); d[i + 2] = 128; d[i + 3] = 255; }),      // → 안쪽 화면을 가져옴
    edge: draw(0.25, (d, i, u) => { const k = Math.min(1, Math.max(0, (u - 0.2) / 0.6)); d[i + 3] = Math.round((1 - k * k * (3 - 2 * k)) * 255 * clear); }),      // clear: 가장자리가 얼마나 또렷한지 — 가장 또렷한 곳도 흐린 그림이 섞이게 (휘어 보이는 글자가 위의 글자를 방해하지 않도록)
  };
}

/** 색을 s 배 짙게 (feColorMatrix 의 saturate 와 같음) + 불투명하게. 흐린 그림은 가장자리로 갈수록 옅어져서(바깥에는 섞을 것이 없음), 그대로 두면 그 사이로 흐리지 않은 뒤의 글자가 한 겹 더 비침 */
const vivid = s => [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(on => [.213, .715, .072].map((l, i) => (l + (on[i] - l) * s).toFixed(4)).join(' ') + ' 0 0').join(' ') + ' 0 0 0 0 1';

function apply(el) {
  const it = items.get(el);
  if (!it) return;
  if (mode === 'off') {
    if (it.key) { el.style.backdropFilter = ''; el.style.webkitBackdropFilter = ''; it.key = ''; }
    return;
  }
  const r = el.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height);
  if (!w || !h) return;
  const key = `${w}x${h}:${mode}`;
  if (it.key === key) return;
  it.key = key;
  const rich = mode === 'rich';
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  const bezel = Math.max(6, Math.min(rich ? 20 : 16, h / 2, w / 2));
  let f = document.getElementById(it.id);
  if (!f) { f = document.createElementNS(NS, 'filter'); f.id = it.id; f.setAttribute('color-interpolation-filters', 'sRGB'); document.querySelector('#lgDefs defs').append(f); }
  // 두 겹: 가장자리는 흐리지 않은 뒤 화면을 휘어서(두꺼운 유리), 가운데는 흐리게(간유리). 흐린 그림을 휘는 것보다 그래픽 일이 1/3 넘게 적음
  // (흐린 그림은 작게 줄여 만들 수 있지만, 휘려면 다시 온 크기로 펴야 해서)
  const map = lensMap(w, h, radius, bezel, rich ? .66 : .42), img = (href, name) => `<feImage href="${href}" x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="none" result="${name}"/>`;
  f.innerHTML = img(map.bend, 'map') + img(map.edge, 'rim')
    + `<feDisplacementMap in="SourceGraphic" in2="map" scale="${(bezel * PULL * 2).toFixed(2)}" xChannelSelector="R" yChannelSelector="G" result="bent"/>`
    + `<feComposite in="bent" in2="rim" operator="in" result="edge"/><feGaussianBlur in="SourceGraphic" stdDeviation="${rich ? 10 : 12}" result="soft"/>`
    + `<feMerge result="glass"><feMergeNode in="soft"/><feMergeNode in="edge"/></feMerge><feColorMatrix in="glass" type="matrix" values="${vivid(rich ? 1.7 : 1.35)}"/>`;
  el.style.backdropFilter = el.style.webkitBackdropFilter = `url(#${it.id})`;
}
const resized = new Set();
const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(es => {
  for (const e of es) resized.add(e.target);            // 여러 번 바뀌어도 바뀐 요소는 모두 (창을 대각선으로 끌 때)
  clearTimeout(ro.t);
  ro.t = setTimeout(() => { const els = [...resized]; resized.clear(); for (const el of els) apply(el); }, 120);
}) : null;

/** 굴절을 걸 요소 등록 */
export function lens(el) {
  if (!el || items.has(el)) return;
  items.set(el, { id: 'lg' + (++seq), key: '' });
  if (ro) ro.observe(el);
  apply(el);
}
function resolve() {
  const reduce = reduceMq && reduceMq.matches;
  const m = pref === 'auto' ? (saving || reduce ? 'off' : 'light') : pref;
  document.documentElement.classList.toggle('saving', saving);     // 배터리 절약 중: 재생 버튼 물결 움직임 등도 멈춤
  if (m !== mode || document.documentElement.dataset.glass !== m) {
    mode = m;
    document.documentElement.dataset.glass = m;
  }
  for (const el of items.keys()) apply(el);
  return mode;
}
/** 설정이 바뀔 때 */
export function setGlass(p) { pref = p || 'auto'; return resolve(); }
export function glassMode() { return mode; }
/** '자동' 인데 꺼져 있는 까닭: 'saving' 배터리 절약 · 'reduce' 시스템의 투명 효과 끔 · '' 꺼져 있지 않음 */
export function glassWhy() { return pref !== 'auto' || mode !== 'off' ? '' : saving ? 'saving' : 'reduce'; }
export function isSaving() { return saving; }
const saveFns = [];
/** 배터리 절약이 켜지거나 꺼질 때 (app.js: 움직이는 그림을 쉬게) */
export function onSaving(fn) { saveFns.push(fn); }
function setSaving(s) {
  if (s === saving) return;
  saving = s; resolve();
  for (const f of saveFns) { try { f(s); } catch (e) { console.warn(e); } }
}

/** 배터리: 절약 모드(안드로이드) · 20% 이하이고 충전 중이 아니면 자동으로 끔. 돌려주는 함수는 절약 모드가 바뀌었을 때 부를 것 */
export function watchPower(powerSave) {
  let low = () => false;
  const check = () => setSaving(low() || !!(powerSave && powerSave()));
  if (typeof navigator !== 'undefined' && navigator.getBattery) {
    navigator.getBattery().then(b => {
      low = () => !b.charging && b.level <= 0.2;
      b.addEventListener('levelchange', check); b.addEventListener('chargingchange', check); check();
    }).catch(check);
  } else check();
  if (powerSave) document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  if (reduceMq && reduceMq.addEventListener) reduceMq.addEventListener('change', resolve);
  return check;
}

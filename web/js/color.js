/*
 * 울림 — 색 (앨범 그림 · 시스템 색 · 고른 색을 화면에 맞는 밝기로)
 * OKLCH: 사람 눈에 고른 밝기(L 0~1) · 진하기(C) · 색상(H 도)로 다룸 → 어떤 그림이든 어두운 화면에서는 밝게, 밝은 화면에서는 진하게
 */
export function parse(c) {
  if (!c) return null;
  let m = /^#([0-9a-f]{6})$/i.exec(c.trim());
  if (m) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  m = /^#([0-9a-f]{3})$/i.exec(c.trim());
  if (m) return [...m[1]].map(x => parseInt(x + x, 16));
  m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(c);
  return m ? [+m[1], +m[2], +m[3]] : null;
}
const lin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const gam = v => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
export function toLch([r8, g8, b8]) {
  const r = lin(r8), g = lin(g8), b = lin(b8);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}
function toRgb(L, C, H) {
  const a = C * Math.cos(H * Math.PI / 180), b = C * Math.sin(H * Math.PI / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}
export function fromLch(L, C, H) {
  let rgb = toRgb(L, C, H);
  for (let k = 0; k < 24 && rgb.some(v => v < -0.0005 || v > 1.0005); k++) { C *= 0.92; rgb = toRgb(L, C, H); }      // 화면이 못 내는 색이면 덜 진하게
  return '#' + rgb.map(v => Math.round(Math.min(1, Math.max(0, gam(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, '0')).join('');
}
/** 색상은 그대로 두고 밝기를 [lo, hi], 진하기를 [cLo, cHi] 안으로. 무채색(흑백 그림)은 무채색 그대로 */
export function tone(c, lo, hi, cLo = 0.09, cHi = 0.19) {
  const p = parse(c); if (!p) return null;
  const [L, C, H] = toLch(p);
  return fromLch(Math.min(hi, Math.max(lo, L)), C < 0.018 ? C : Math.min(cHi, Math.max(cLo, C)), H);
}
export const chroma = c => { const p = parse(c); return p ? toLch(p)[1] : 0; };
/** 색상만 deg 도 돌린 색 (물결의 두 번째 색) */
export function mixHue(c, deg) { const p = parse(c); if (!p) return c; const [L, C, H] = toLch(p); return fromLch(L, C, (H + deg + 360) % 360); }
/** 상대 밝기 · 두 색의 대비 (WCAG) */
const lum = c => { const [r, g, b] = parse(c).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** 여러 색이 이어진 바탕 위의 글자색: 흰색 · 짙은 색 가운데 가장 안 보이는 곳에서도 더 잘 보이는 쪽 */
export function inkFor(cs) {
  const [, C, H] = toLch(parse(cs[0])), dark = fromLch(0.19, Math.min(C, 0.05), H), worst = ink => Math.min(...cs.map(c => contrast(ink, c)));
  return worst('#ffffff') >= Math.min(2.8, worst(dark)) ? '#ffffff' : dark;
}
/** 색 하나로 만드는 세 색 그라데이션: 색상을 양옆으로 조금 돌려 이어짐 (시스템 색 · 앨범 색 · 직접 고른 색) */
export function ramp(c) {
  const p = parse(c); if (!p) return null;
  const [L, C, H] = toLch(p);
  if (C < 0.018) return [fromLch(0.52, 0.012, 265), fromLch(0.62, 0.008, 265), fromLch(0.76, 0.01, 230)];      // 무채색: 은빛
  const l = Math.min(0.7, Math.max(0.54, L)), k = Math.min(0.21, Math.max(0.1, C));
  return [fromLch(l - 0.04, k, (H - 22 + 360) % 360), fromLch(l, k, H), fromLch(Math.min(0.78, l + 0.09), k * 0.92, (H + 34) % 360)];
}
/** 그 색 위에 얹을 글자색 */
export function inkOn(c) { const p = parse(c); if (!p) return '#ffffff'; const [L, C, H] = toLch(p); return L > 0.7 ? fromLch(0.2, Math.min(C, 0.05), H) : '#ffffff'; }
/* ---------- 앨범 그림에서 색 뽑기 ----------
   평균 색은 여러 색이 섞여 흐린 회갈색이 되기 쉬움 → 색상(H)을 24칸으로 나눠, 진하고 너무 어둡거나 밝지 않은 점이 가장 많은 칸의 색을 고름. 흑백 그림이면 회색 */
const vividMemo = new Map();
/** 대표 색과, 배경의 빛으로 쓸 색 셋 [대표, 그림 속의 다른 색, 또 다른 색] */
export function vividOf(data) { const r = paletteOf(data); return r && r[0]; }
export function paletteOf(data) {
  const N = 24, w = new Float64Array(N), sa = new Float64Array(N), sb = new Float64Array(N), sl = new Float64Array(N);
  let all = 0, L0 = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const [L, C, H] = toLch([data[i], data[i + 1], data[i + 2]]);
    n++; L0 += L;
    if (C < 0.03) continue;
    const k = Math.min(N - 1, Math.floor(H / 360 * N)), g = C * Math.max(0.05, 1 - Math.abs(L - 0.62) * 1.7);
    w[k] += g; sl[k] += L * g; sa[k] += Math.cos(H * Math.PI / 180) * C * g; sb[k] += Math.sin(H * Math.PI / 180) * C * g; all += g;
  }
  if (!n) return null;
  if (all / n < 0.006) return [fromLch(L0 / n, 0, 0)];
  const out = [], used = [], score = k => w[k] + 0.5 * (w[(k + 1) % N] + w[(k + N - 1) % N]);
  let first = 0;
  while (out.length < 3) {                                   // 가장 많은 색부터, 이미 고른 색과 45도 넘게 떨어진 것만
    let best = -1, top = 0;
    for (let k = 0; k < N; k++) { const v = score(k); if (v > top && used.every(u => Math.min((k - u + N) % N, (u - k + N) % N) >= 3)) { top = v; best = k; } }
    if (best < 0 || (out.length && top < first * 0.07)) break;
    if (!out.length) first = top;
    used.push(best);
    let W = 0, A = 0, B = 0, L = 0;
    for (const k of [best, (best + 1) % N, (best + N - 1) % N]) { W += w[k]; A += sa[k]; B += sb[k]; L += sl[k]; }
    A /= W; B /= W;
    out.push(fromLch(L / W, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360));
  }
  return out;
}
/** 이미 읽은 그림에서 뽑은 색들 (vivid 가 끝난 뒤) */
export const paletteFor = key => vividMemo.get(key) || null;
/** 그림 주소(blob:) → 대표 색 '#rrggbb' (못 읽으면 null). key 로 기억해 같은 곡은 다시 계산하지 않음 */
export async function vivid(key, src) {
  if (vividMemo.has(key)) return (vividMemo.get(key) || [null])[0];
  let c = null;
  try {
    const im = new Image(), read = new Promise((res, rej) => { im.onload = res; im.onerror = rej; });
    im.src = src;
    // decode() 는 앱이 뒤에 있으면 다시 보일 때까지 끝나지 않는 웹뷰가 있음 → 그때는 읽히기만 하면 바로 (그리면서 풀림)
    await (document.hidden ? read : Promise.race([im.decode(), read.then(() => new Promise(r => setTimeout(r, 500)))]));
    const cv = document.createElement('canvas'); cv.width = cv.height = 32;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(im, 0, 0, 32, 32);
    c = paletteOf(g.getImageData(0, 0, 32, 32).data);
  } catch (e) { return null; }
  vividMemo.set(key, c);
  if (vividMemo.size > 80) vividMemo.delete(vividMemo.keys().next().value);
  return c && c[0];
}

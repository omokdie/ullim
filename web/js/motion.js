/*
 * 울림 — 움직임 (부드럽게 · 가볍게)
 *
 *  · 화면을 바꾸는 움직임은 모두 위치 · 크기 · 투명도만 바꾼다 → 합성기(GPU)가 이미 그려 둔 그림을 옮기기만 해서
 *    배치 계산 · 다시 그리기가 없다 (버벅임의 대부분이 이 두 가지)
 *  · 무언가 움직이는 동안에는 html.moving 을 달아 유리의 굴절처럼 무거운 효과를 잠깐 가볍게 하고(css/app.css),
 *    안드로이드에는 '지금은 부드럽게 / 이제 쉬어도 됨' 을 알려 화면 주사율을 올리고 내린다 (platform.pace)
 *  · '움직임 줄이기'(시스템 설정)를 켰으면 움직이지 않고 바로 바꾼다
 */
const root = document.documentElement;
const mqReduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
export const reduced = () => mqReduce.matches;

/** 용수철 곡선: linear() 를 아는 엔진(크롬 113+)은 진짜 용수철, 아니면 비슷한 베지에 */
const hasLinear = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('transition-timing-function', 'linear(0, 1)');
function springCurve(zeta, n = 28) {            // zeta: 1 = 넘치지 않음, 작을수록 통통. 시간은 0~1 로 맞춤
  const w = 9.2, pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let y;
    if (zeta >= 1) y = 1 - Math.exp(-w * t) * (1 + w * t);
    else { const wd = w * Math.sqrt(1 - zeta * zeta); y = 1 - Math.exp(-zeta * w * t) * (Math.cos(wd * t) + (zeta * w / wd) * Math.sin(wd * t)); }
    pts.push(i === n ? 1 : +y.toFixed(4));
  }
  return `linear(${pts.join(', ')})`;
}
export const EASE = {
  out: 'cubic-bezier(.2, .8, .2, 1)',                                                    // 들어오는 것
  in: 'cubic-bezier(.4, 0, 1, 1)',                                                       // 나가는 것
  move: hasLinear ? springCurve(1) : 'cubic-bezier(.22, 1, .36, 1)',                     // 자리를 옮기는 것 (넘치지 않음)
  spring: hasLinear ? springCurve(0.72) : 'cubic-bezier(.3, 1.35, .5, 1)',               // 살짝 통통
};
root.style.setProperty('--ease-move', EASE.move);
root.style.setProperty('--ease-spring', EASE.spring);

/* ---------- 지금 움직이는 중 ---------- */
let until = 0, timer = 0, on = false, pace = null;
/** 안드로이드에 화면 주사율을 알리는 함수 (platform.pace) — 'fast' | 'calm' */
export function onPace(fn) { pace = fn; }
function tick() {
  timer = 0;
  const left = until - performance.now();
  if (left > 8) { timer = setTimeout(tick, left); return; }
  on = false; root.classList.remove('moving');
  if (pace) pace('calm');
}
/** 앞으로 ms 동안 무언가 움직인다 (스크롤 · 화면 옮기기 · 끌기) */
export function moving(ms = 160) {
  const t = performance.now() + ms;
  if (t > until) until = t;
  if (!on) { on = true; root.classList.add('moving'); if (pace) pace('fast'); }
  if (!timer) timer = setTimeout(tick, ms);
}
export const isMoving = () => on;

/** 움직이기: 끝나면 resolve. '움직임 줄이기' 면 바로 끝난 것으로. calm: 색이 스미는 것처럼 느린 것 (화면 주사율을 올리지 않음) */
export function animate(el, frames, { duration = 260, easing = EASE.move, delay = 0, fill = 'none', composite = 'replace', calm = false } = {}) {
  if (!el || reduced() || typeof el.animate !== 'function') return Promise.resolve(null);
  if (!calm) moving(duration + delay + 40);
  const a = el.animate(frames, { duration, easing, delay, fill, composite });
  return a.finished.then(() => a, () => null);
}

/* ---------- 물방울: 고른 자리를 알리는 유리알이 옮겨 갈 때 ----------
   앞쪽 끝이 먼저 가고, 늘어난 뒤쪽 끝이 따라붙으며 살짝 눌렸다가 제 모양으로 돌아옴 */
/** a → b: 유리알의 [왼쪽 끝, 오른쪽 끝] (vertical 이면 [위, 아래]), box: el 이 놓인 자리의 두 끝, cross: 줄이 바뀔 때 다른 방향으로 벌어진 거리. 모두 px */
export function drip(el, a, b, box, { vertical = false, cross = 0, ms = 460 } = {}) {
  const N = 26, w = box[1] - box[0], c = (box[0] + box[1]) / 2, gone = b[0] + b[1] - a[0] - a[1], k = Math.min(1, 1.4 * (b[1] - b[0]) / (Math.abs(gone) / 2 || 1)), frames = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, u = Math.max(0, (t - .1) / .9);
    const lead = i === N ? 1 : 1 - Math.exp(-9 * t) * Math.cos(4.5 * t), lag = i === N ? 1 : 1 - Math.exp(-7 * u) * Math.cos(5.2 * u), tail = lead + (lag - lead) * k;      // k: 멀리 갈수록 덜 늘어나게
    const p = a[0] + (b[0] - a[0]) * (gone >= 0 ? tail : lead), q = a[1] + (b[1] - a[1]) * (gone >= 0 ? lead : tail);
    const s = (q - p) / w, thin = Math.max(.82, 1 - (vertical ? .07 : .26) * (s - 1)), go = (p + q) / 2 - c, side = cross * (1 - lead);
    frames.push({ transform: vertical ? `translate(${side}px, ${go}px) scale(${thin}, ${s})` : `translate(${go}px, ${side}px) scale(${s}, ${thin})` });
  }
  return animate(el, frames, { duration: ms, easing: 'linear' });
}

/* ---------- 손을 놓은 뒤: 손가락의 속도를 이어받는 용수철 ----------
   값들을 미리 셈해 키프레임으로 넘기면 화면 갱신을 합성기가 맡는다 → 그 사이 자바스크립트가 바빠도(곡 바꾸기 · 그림 읽기) 끊기지 않음 */
/** from → to (처음 속도 v: 1초에 얼마씩). { q: [1/60초마다의 값], ms } */
export function springPath(from, to, v = 0, { omega = 16, eps = 0.0015 } = {}) {
  const a = from - to, b = v + omega * a, q = [];
  let t = 0;
  for (; t < 0.9; t += 1 / 60) {
    const x = (a + b * t) * Math.exp(-omega * t);
    q.push(to + x);
    if (t > 0.08 && Math.abs(x) < eps) break;
  }
  q[q.length - 1] = to;
  return { q, ms: (q.length - 1) / 60 * 1000 };
}
/** 용수철로 옮기기. parts: [[요소, 값 → 키프레임, 가만히?], ...] — 모두 같은 시계로. at(): 지금 값, stop(): 그 자리에 멈춤(지금 값 · 속도를 돌려줌)
    가만히?(값 → 참/거짓, 없어도 됨): 그런 앞 · 뒤 구간에는 움직임을 걸지 않는다. 투명도에 쓴다 — 값이 1 이어도 투명도 움직임이 걸려 있는 동안은
    합성기가 장면마다 화면만 한 판을 따로 하나 더 그리고, 그 밑에 다 가려진 화면과 흐린 유리까지 그리기 때문. 그 구간의 값은 요소에 미리 적어 둘 것 */
export function springRun(parts, from, to, v, opt) {
  const { q, ms } = springPath(from, to, v, opt), end = q.length - 1, step = 1000 / 60, as = [];
  moving(ms + 60);
  let done = false, dead = false, timer = 0;
  const play = (el, f, i, j) => { const a = el.animate(q.slice(i, j + 1).map(f), { duration: (j - i) * step, easing: 'linear', fill: j === end ? 'forwards' : 'none' }); as.push(a); return a; };
  for (const [el, f, still] of parts) {
    if (!el) continue;
    let i = 0, j = end;
    if (still) {
      while (i <= end && still(q[i])) i++;
      if (i > end) continue;
      while (still(q[j])) j--;
      i = Math.max(0, i - 1); j = Math.min(end, j + 1);
    }
    if (!i) { play(el, f, 0, j); continue; }
    as[0].ready.then(a => {                               // 나중에 시작할 것: 첫 움직임이 정말 시작된 때부터 재서, 조금 일찍 걸어 두고 시작할 때를 못 박음
      if (dead) return;
      const t = a.startTime + i * step;
      timer = setTimeout(() => { play(el, f, i, j).startTime = t; }, Math.max(0, t - a.timeline.currentTime - 34));
    }, () => {});
  }
  const at = () => {
    const x = (as[0] && as[0].currentTime != null ? as[0].currentTime : ms) / 1000 * 60, i = Math.max(0, Math.min(end, Math.floor(x)));
    const j = Math.min(end, i + 1);
    return { q: q[i] + (q[j] - q[i]) * (x - i), v: (q[j] - q[i]) * 60 };
  };
  const cancel = () => { dead = true; clearTimeout(timer); for (const a of as) a.cancel(); };
  return {
    finished: Promise.all(as.map(a => a.finished)).then(() => { done = true; return true; }, () => false),
    at, cancel, stop() { const s = at(); cancel(); return s; }, get done() { return done; },
  };
}

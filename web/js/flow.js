/*
 * 울림 — 재생 막대의 흐름
 *
 * 재생 막대(PC 의 아래 막대 · 휴대폰 미니 플레이어의 선 · 물결 막대 · 작은 창)가 노래와 함께 끊임없이 흐르게 한다.
 * 한 걸음이 보이지 않게 하는 길은 둘: 잘게 걷거나, 끝을 번지게 하거나. 유리 막대 위에서는 무엇이 바뀌든 유리(흐림 · 굴절)를 통째로 다시 계산하므로 걸음이 잦을수록 배터리를 쓴다
 * → 유리 위의 가는 선(휴대폰 미니 플레이어 · 작은 창)은 끝을 길게 번지게 하고(app.css --tip) 그 길이의 40분의 1씩: 걸음마다 끝의 점들이 2.5% 밝아질 뿐이라 1초에 다섯 걸음으로도 물 흐르듯 보인다.
 *   (1.5.0 은 끝이 또렷한 선을 0.5px = 휴대폰의 화면 점 1.5개씩 옮겨 띡띡 보였다. 끝은 그대로 두고 화면 점의 4분의 1씩 걸으면 매끄럽지만 그리기 일이 세 배)
 *   끝이 또렷한 막대(PC 의 손잡이 · 물결 막대)는 화면 점(기기 픽셀) 반 개씩. 배터리 절약 중에도 똑같다.
 * 걸음은 재생 아이콘의 박자를 고르게 나눈 때에 맞춰 한 장에 함께 그린다. 그만큼 갈 때가 되어야 깨어난다.
 * 자리가 크게 바뀌면(누르기 · 끌기 · 건너뛰기 · 다음 곡) 튀지 않고 그리로 미끄러져 간다.
 * 움직이는 것은 제 층에 올린 조각의 transform 뿐이라 막대나 글자를 새로 칠하지 않는다.
 */
import { reduced } from './motion.js';

const STEP = 0.5, SOFT = 40, FAST = 33, JUMP = 5;     // 한 걸음: 화면 점 반 개 · 번진 끝이면 그 길이의 몇 분의 1 · 아무리 바빠도 1초에 30번(ms) · 이보다 멀면(CSS px) 미끄러져 감
const fine = b => b.soft ? b.soft / SOFT : STEP / Math.max(1, window.devicePixelRatio || 1);      // CSS px
/**
 * bars: [{ el, on(), put(f), soft }] — el 의 폭이 막대의 길이 · soft: 끝이 번지는 길이(CSS px)
 * read(): { f: 지금 자리 0~1, speed: 1초에 가는 만큼(멈췄으면 0), held: 손가락으로 끄는 중 }
 * awake(): 화면이 보이는지 · wait(): 다른 큰 움직임이 끝나기를 기다릴지
 * beat: { len: 박자의 길이(ms), at(): 지난 박자의 시각, 쉬는 중이면 0 } — 박자마다 sync() 를 불러 줌
 * step(): 걸음마다 (시간 글자도 같은 장에 바꾸도록)
 */
export function flow({ bars, read, awake, wait, beat, step }) {
  let timer = 0, raf = 0, last = 0;
  const wide = new Map(), ro = new ResizeObserver(es => { for (const e of es) wide.set(e.target, e.contentRect.width); sync(); });
  for (const b of bars) { b.at = null; b.glide = false; ro.observe(b.el); }
  function halt() { clearTimeout(timer); cancelAnimationFrame(raf); timer = raf = 0; }
  function tick() {
    halt();
    if (!awake()) { for (const b of bars) b.at = null; return; }
    if (wait()) { timer = setTimeout(tick, 80); return; }
    const now = performance.now(), dt = Math.min(50, Math.max(4, now - last)) / 1000, { f, speed, held } = read();
    let far = false, pace = 0;                                             // pace: 1초에 몇 걸음
    last = now;
    for (const b of bars) {
      const w = wide.get(b.el) || 0;
      if (!w || !b.on()) { b.at = null; continue; }                       // 다시 보일 때는 제자리에서 시작
      let x = f;
      const gap = b.at == null || reduced() ? 0 : Math.abs(f - b.at) * w, was = b.glide;
      b.glide = gap > JUMP || (b.glide && gap > 0.4 + speed * w / 12);    // (노래도 그새 흘러가므로 따라잡는 데 드는 만큼은 봐줌)
      if (b.glide) { x = b.at + (f - b.at) * (1 - Math.exp(-(was ? dt : 0.016) * (held ? 34 : 15))); far = true; }
      if (b.at == null || b.glide || !speed || Math.abs(x - b.at) * w > fine(b) / 2) { if (x !== b.at) { b.at = x; b.put(x); } }      // 아주 긴 곡은 박자마다 움직일 만큼도 안 감
      pace = Math.max(pace, speed * w / fine(b));
    }
    step();
    if (far) raf = requestAnimationFrame(tick);
    else if (pace > 0) timer = setTimeout(tick, next(now, pace));
  }
  /** 다음 걸음까지 몇 ms: 박자를 n 으로 고르게 나눈 때. 박자가 칠 차례면 그때 불러 주므로 조금 넉넉히 기다림 */
  function next(now, pace) {
    const at = beat.at(), want = Math.max(FAST, 1000 / pace);
    if (!at) return Math.min(1000, want);
    const n = Math.max(1, Math.ceil(beat.len / want - 0.25)), len = beat.len / n, i = Math.round((now - at) / len) + 1;
    return i >= n ? Math.max(20, at + beat.len + 70 - now) : Math.max(12, at + i * len - now);
  }
  function sync() { if (!raf) tick(); }
  return { sync, stop: halt };
}

const WINDOW = 4, STALL = 2, LOST = 1.5, SLEW = 0.03;      // 초 · 초 · 초 · 빠르기를 바꾸는 폭
/**
 * 노래의 자리를 고르게 흐르는 시계로.
 * 엔진은 노래의 자리를 소리 뭉치만큼씩 건너뛰며 알려 준다. 뭉치는 기기마다 다르고(PC 0.02초 · 휴대폰 0.15초, 블루투스 · 절전 중에는 그 몇 배) 들쭉날쭉해서
 * 그대로 그리면 막대가 띡띡 걷거나, 뭉치가 늦을 때마다 뒷걸음친다.
 * → 지난 몇 초 동안 가장 앞서 있던 때(막 건너뛴 직후가 맞는 값)에 시계를 맞추고, 어긋남은 빠르기를 3% 넘게 바꾸지 않으며 눈에 안 띄게 좁힌다.
 *   뒤로는 가지 않고, 노래가 멈칫하면(곡 읽기가 늦음) 막대도 그 자리에 선다. 시각은 모두 초
 */
export function songClock() {
  let key = null, rate = 1, base = 0, pos = 0, live = false, at = 0, moved = 0, last = 0, seen = [];      // base: 자리 − 시계 · seen: 지난 몇 초의 [시각, 자리 − 시계] 가운데 가장 앞선 것들
  function start(k, x, r, now, from) { key = k; rate = r; pos = from; base = from - now * r; at = x; moved = last = now; seen = [[now, x - now * r]]; live = true; }
  return {
    /** 진짜로 옮겨 감 (건너뛰기 · 처음부터): 다음에는 엔진이 알려 준 자리부터 새로 */
    jump() { key = null; },
    /** 멈춰 있거나 끄는 중: 보이던 자리에 그대로. k: 무엇을 듣는지 · x: 엔진이 알려 준 자리 */
    rest(k, x) { live = false; if (k !== key || Math.abs(x - pos) > LOST) { key = k; pos = x; } return pos; },
    /** 흐르는 중: r 빠르기 · now 지금 → 보여 줄 자리 */
    read(k, x, r, now) {
      const off = x - now * r;
      if (k !== key || Math.abs(x - pos) > LOST + STALL * r) start(k, x, r, now, x);
      else if (!live || r !== rate || now - last > STALL) start(k, x, r, now, Math.abs(x - pos) > LOST ? x : pos);      // 멈췄다 다시: 보이던 자리에서 이어 감
      if (x !== at) { at = x; moved = now; }
      if (now - moved > STALL) { base = pos - now * r; seen = []; }                                                       // 노래가 멈칫함 → 막대도
      else {
        while (seen.length && seen[seen.length - 1][1] <= off) seen.pop();
        seen.push([now, off]);
        while (now - seen[0][0] > WINDOW) seen.shift();
        const most = Math.max(0, now - last) * r * SLEW;
        base += Math.min(most, Math.max(-most, seen[0][1] - base));
        pos = Math.max(pos, now * r + base);
      }
      last = now;
      return pos;
    },
  };
}

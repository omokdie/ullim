/*
 * 울림 — 재생 막대의 흐름
 *
 * 재생 막대(PC 의 아래 막대 · 휴대폰 미니 플레이어의 선 · 물결 막대 · 작은 창)가 노래와 함께 끊임없이 흐르게 한다.
 * 한 걸음은 반 점(0.5px)이 안 됨 — 눈에 걸음이 보이지 않을 만큼만 잘게 나누고, 그만큼 갈 때가 되어야 깨어난다
 * (3분 20초짜리 노래면 1초에 5번쯤. 1초에 60번 그려도 눈에는 같고 배터리만 닳음).
 * 유리 막대 위에서는 무엇이 바뀌든 유리(흐림 · 굴절)를 통째로 다시 계산하므로, 걸음을 재생 아이콘의 박자를 고르게 나눈 때에 맞춰 한 장에 함께 그린다.
 * 자리가 크게 바뀌면(누르기 · 끌기 · 건너뛰기 · 다음 곡) 튀지 않고 그리로 미끄러져 간다.
 * 움직이는 것은 제 층에 올린 조각의 transform 뿐이라 막대나 글자를 새로 칠하지 않는다.
 */
import { reduced } from './motion.js';

const STEP = 0.5, STEP_SAVE = 1, JUMP = 5;            // CSS px: 가장 긴 한 걸음 · 배터리 절약 중 · 이보다 멀면 미끄러져 감
/**
 * bars: [{ el, on(), put(f) }] — el 의 폭이 막대의 길이
 * read(): { f: 지금 자리 0~1, speed: 1초에 가는 만큼(멈췄으면 0), held: 손가락으로 끄는 중 }
 * awake(): 화면이 보이는지 · wait(): 다른 큰 움직임이 끝나기를 기다릴지 · saving(): 배터리를 아끼는 중인지
 * beat: { len: 박자의 길이(ms), at(): 지난 박자의 시각, 쉬는 중이면 0, min(): 한 박자를 적어도 몇으로 나눌지 } — 박자마다 sync() 를 불러 줌
 * step(): 걸음마다 (시간 글자도 같은 장에 바꾸도록)
 */
export function flow({ bars, read, awake, wait, saving, beat, step }) {
  let timer = 0, raf = 0, last = 0;
  const wide = new Map(), ro = new ResizeObserver(es => { for (const e of es) wide.set(e.target, e.contentRect.width); sync(); });
  for (const b of bars) { b.at = null; b.glide = false; ro.observe(b.el); }
  function halt() { clearTimeout(timer); cancelAnimationFrame(raf); timer = raf = 0; }
  function tick() {
    halt();
    if (!awake()) { for (const b of bars) b.at = null; return; }
    if (wait()) { timer = setTimeout(tick, 80); return; }
    const now = performance.now(), dt = Math.min(50, Math.max(4, now - last)) / 1000, { f, speed, held } = read();
    let far = false, pace = 0;
    last = now;
    for (const b of bars) {
      const w = wide.get(b.el) || 0;
      if (!w || !b.on()) { b.at = null; continue; }                       // 다시 보일 때는 제자리에서 시작
      let x = f;
      const gap = b.at == null || reduced() ? 0 : Math.abs(f - b.at) * w, was = b.glide;
      b.glide = gap > JUMP || (b.glide && gap > 0.4 + speed * w / 12);    // (노래도 그새 흘러가므로 따라잡는 데 드는 만큼은 봐줌)
      if (b.glide) { x = b.at + (f - b.at) * (1 - Math.exp(-(was ? dt : 0.016) * (held ? 34 : 15))); far = true; }
      if (b.at == null || b.glide || !speed || Math.abs(x - b.at) * w > 0.15) { if (x !== b.at) { b.at = x; b.put(x); } }      // 아주 긴 곡은 박자마다 움직일 만큼도 안 감
      pace = Math.max(pace, speed * w);
    }
    step();
    if (far) raf = requestAnimationFrame(tick);
    else if (pace > 0) timer = setTimeout(tick, next(now, pace));
  }
  /** 다음 걸음까지 몇 ms: 박자를 n 으로 고르게 나눈 때. 박자가 칠 차례면 그때 불러 주므로 조금 넉넉히 기다림 */
  function next(now, pace) {
    const at = beat.at(), want = (saving() ? STEP_SAVE : STEP) / pace * 1000;
    if (!at) return Math.min(1000, Math.max(33, want));
    const n = Math.min(12, Math.max(beat.min(), Math.ceil(beat.len / want))), len = beat.len / n, i = Math.round((now - at) / len) + 1;
    return i >= n ? Math.max(20, at + beat.len + 70 - now) : Math.max(12, at + i * len - now);
  }
  function sync() { if (!raf) tick(); }
  return { sync, stop: halt };
}

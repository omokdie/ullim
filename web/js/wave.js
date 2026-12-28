/*
 * 울림 — 물결 진행 막대 (폰 · 태블릿의 재생 화면)
 *
 * 지나온 쪽은 음악의 저음 세기에 맞춰 높낮이가 달라지는 물결, 남은 쪽은 곧은 선. 멈추면 물결이 가라앉아 곧은 선이 된다.
 * 누르고 끄는 일은 위에 겹친 투명한 <input type=range> 가 맡고, 여기서는 그리기만 한다.
 * 그리는 때는 app.js 의 '화면 시계'(1초에 30번) 하나가 정한다 — 스스로 돌지 않음.
 */
const TAU = Math.PI * 2;
export function waveBar(canvas) {
  const g = canvas.getContext('2d', { willReadFrequently: true });      // 작은 그림이라 CPU 로 그림: 굽은 선은 그래픽 장치에서 그리면 겹쳐 칠하는 준비가 장마다 들어 전체가 두 배 비쌌음
  let w = 0, h = 0, frac = 0, want = 0, amp = 0, phase = 0, grip = 0, held = false, c1 = '#fff', c2 = '#fff', rest = 'rgba(255,255,255,.22)', knob = '#fff', calm = false;
  function size() {
    const dpr = Math.min(3, window.devicePixelRatio || 1), nw = canvas.clientWidth, nh = canvas.clientHeight;
    if (!nw || !nh) { w = 0; return false; }
    const pw = Math.round(nw * dpr), ph = Math.round(nh * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    w = nw; h = nh;
    return true;
  }
  /** 물결 한 줄: 마루와 골을 곡선 하나씩으로 이음 (2px 마다 점을 찍는 것보다 그리기가 1/3 덜 듦). 양 끝은 가운데로 모여 손잡이와 이어짐 */
  function line(x0, x1, a, len, ph, th, color, alpha) {
    if (x1 - x0 < 0.5) return;
    const y = h / 2;
    g.beginPath(); g.moveTo(x0, y);
    if (a < 0.12) g.lineTo(x1, y);
    else {
      const half = len / 2, off = (ph / TAU + 0.25) * len, k = 0.3642;           // k: 사인 곡선에 가장 가까운 손잡이 길이
      let i = Math.ceil((x0 + 5 - off) / half), px = x0, py = y;
      for (;; i++) {
        const x = i * half + off;
        if (x > x1 - 4) break;
        const yy = y + (i % 2 ? -1 : 1) * a * Math.min(1, (x - x0) / 14, (x1 - x) / 10), d = (x - px) * k;
        g.bezierCurveTo(px + d, py, x - d, yy, x, yy);
        px = x; py = yy;
      }
      const d = (x1 - px) * k;
      g.bezierCurveTo(px + d, py, x1 - d, y, x1, y);
    }
    g.lineWidth = th; g.strokeStyle = color; g.globalAlpha = alpha; g.stroke(); g.globalAlpha = 1;
  }
  function paint() {
    if (!w && !size()) return;
    g.clearRect(0, 0, w, h);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const pad = 4, x = pad + frac * (w - pad * 2), th = 5 + grip * 3;
    line(Math.min(w - pad, x + 11 + grip * 2), w - pad, 0, 1, 0, th, rest, 1);    // 남은 쪽
    let ink = c1;
    if (c1 !== c2) { ink = g.createLinearGradient(pad, 0, Math.max(pad + 40, x), 0); ink.addColorStop(0, c2); ink.addColorStop(1, c1); }
    const end = Math.max(pad, x - 9 - grip * 2);
    line(pad, end, amp * 1.35, 46, phase * 0.72 + 1.3, 2.5, ink, 0.34 * Math.min(1, amp / 2));      // 뒤에 겹친 옅은 물결 (울림)
    line(pad, end, amp, 32, phase, th, ink, 1);
    const kw = 4.5 + grip * 1.5, kh = 20 + grip * 8;                              // 손잡이: 둥근 막대
    g.fillStyle = knob; g.beginPath(); if (g.roundRect) g.roundRect(x - kw / 2, h / 2 - kh / 2, kw, kh, kw / 2); else g.rect(x - kw / 2, h / 2 - kh / 2, kw, kh); g.fill();
  }
  return {
    get w() { return w; },
    size() { const ok = size(); if (ok) paint(); return ok; },
    /** 진행 위치 0~1: 그리는 시계가 쉬는 동안은 바로 그림 */
    to(f) { frac = want = f; paint(); },
    /** 시계가 도는 동안: 다음 장부터 그리로 (멀면 미끄러져 감) */
    aim(f) { want = f; },
    hold(v) { held = v; },
    colors(a, b, r, k) { c1 = a; c2 = b; rest = r; knob = k; if (calm) paint(); },
    /** 한 장 그리기. dt: 지난 시간(초), level: 저음 세기 0~1 (멈췄으면 -1). 아직 움직일 것이 남았으면 true */
    draw(dt, level) {
      if (!w && !size()) return false;
      const on = level >= 0 && !held, target = on ? 1.5 + 5 * level : 0;
      amp += (target - amp) * Math.min(1, dt * (target > amp ? 9 : 6));
      if (!on && amp < 0.12) amp = 0;
      grip += ((held ? 1 : 0) - grip) * Math.min(1, dt * 16);
      if (!held && grip < 0.02) grip = 0;
      if (Math.abs(want - frac) * w < 1) frac = want; else frac += (want - frac) * Math.min(1, dt * (held ? 26 : 15));
      phase = (phase + dt * (on ? 3.4 : 1.2)) % (TAU * 100);
      paint();
      calm = !(on || held || amp > 0 || grip > 0 || frac !== want);
      return !calm;
    },
    rest() { amp = 0; grip = held ? 1 : 0; frac = want; calm = true; paint(); },
  };
}

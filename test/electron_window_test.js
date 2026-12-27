// PC 앱 창 처리: 안 보일 때 그리기를 쉬는지 · 미니 창(늘 위에, 가사 · 재생 단추) · 원래 크기로 되돌리기 · 시스템 강조 색
// xvfb-run -a node test/electron_window_test.js <electron> build/desktop-app
const { _electron: electron } = require('playwright');
const path = require('path'), fs = require('fs'), os = require('os');
(async () => {
  const [exe, appDir] = process.argv.slice(2), bad = [], r = {};
  const check = (name, ok, info) => { r[name] = !!ok; if (!ok) bad.push(name + ' ' + JSON.stringify(info === undefined ? null : info)); };
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ul-win-'));
  const app = await electron.launch({ executablePath: exe, args: [appDir, '--no-sandbox', '--user-data-dir=' + data], env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' } });
  const win = await app.firstWindow(), errs = [];
  win.on('pageerror', e => errs.push(String(e)));
  await win.waitForFunction(() => window.__ullim && window.__ullim.engine, null, { timeout: 15000 });
  const M = path.join(__dirname, 'media');
  const items = ['song.flac', 'song_cbr_v23.mp3', 'song.m4a'].map(f => ({ key: path.join(M, f), name: f, title: f, artist: '가수', tagged: true, genre: '', duration: 24 }));
  await win.evaluate(it => { __ullim.S.lyrAuto = false; __ullim.addItems(it, { play: false }); __ullim.playIndex(0); }, items);
  await win.waitForFunction(() => !__ullim.engine.deck.a.paused);
  const main = (fn, arg) => app.evaluate(({ BrowserWindow }, [src, a]) => new Function('w', 'a', 'return (' + src + ')(w, a)')(BrowserWindow.getAllWindows()[0], a), [fn.toString(), arg]);
  const draws = ms => win.evaluate(ms => new Promise(done => { let n = 0; const o = CanvasRenderingContext2D.prototype.clearRect; CanvasRenderingContext2D.prototype.clearRect = function (...a) { n++; return o.apply(this, a); }; setTimeout(() => { CanvasRenderingContext2D.prototype.clearRect = o; done(n); }, ms); }), ms);
  await win.waitForTimeout(900);
  const shown = await draws(1000);
  check('draws_when_visible', shown > 10 && shown < 45, shown);
  await main(w => w.hide()); await win.waitForTimeout(500);
  const hidden = await draws(800);
  check('rests_when_hidden', hidden === 0, hidden);
  check('asleep_class', await win.evaluate(() => document.documentElement.classList.contains('asleep')));
  check('plays_when_hidden', await win.evaluate(() => !__ullim.engine.deck.a.paused));
  await main(w => w.show()); await win.waitForTimeout(500);
  check('wakes_when_shown', (await draws(800)) > 5);
  // 미니 창
  const b0 = await main(w => w.getBounds());
  await win.evaluate(() => window.ullimNative.miniWindow(true)); await win.waitForTimeout(700);
  const m1 = await main(w => ({ ...w.getBounds(), top: w.isAlwaysOnTop() }));
  check('mini_small_on_top', m1.width <= 420 && m1.height <= 260 && m1.top, m1);
  check('mini_view', await win.evaluate(() => document.documentElement.classList.contains('pip') && getComputedStyle(document.querySelector('.app')).display === 'none' && document.querySelectorAll('#pipCtl button').length === 4));
  await win.evaluate(() => document.getElementById('pipPlay').click()); await win.waitForTimeout(400);
  check('mini_pause', await win.evaluate(() => __ullim.engine.deck.a.paused));
  await win.evaluate(() => document.querySelector('#pipCtl button').click()); await win.waitForTimeout(500);
  if (process.argv[4]) await win.screenshot({ path: process.argv[4] });
  await win.evaluate(() => document.querySelector('#pipCtl button:last-child').click()); await win.waitForTimeout(700);
  const b1 = await main(w => ({ ...w.getBounds(), top: w.isAlwaysOnTop() }));
  check('mini_restores', b1.width === b0.width && b1.height === b0.height && !b1.top, [b0, b1]);
  check('mini_view_gone', await win.evaluate(() => !document.documentElement.classList.contains('pip') && getComputedStyle(document.querySelector('.app')).display !== 'none'));
  // 미니 창인 채로 닫아도 다음에는 원래 크기로
  await win.evaluate(() => window.ullimNative.miniWindow(true)); await win.waitForTimeout(400);
  // 시스템 강조 색
  await main(w => w.webContents.send('accent', '#d05020'));
  await win.evaluate(() => { __ullim.S.accent = 'system'; __ullim.applyTheme(); });
  const c = await win.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  check('system_accent', /^#[c-f]/i.test(c), c);
  check('no_errors', !errs.length, errs);
  await app.close();
  const saved = JSON.parse(fs.readFileSync(path.join(data, 'window.json'), 'utf8'));
  check('saved_full_size', saved.width === b0.width && saved.height === b0.height && saved.mini && saved.mini.width <= 420, saved);
  fs.rmSync(data, { recursive: true, force: true });
  console.log(JSON.stringify(r));
  console.log(bad.length ? 'FAIL ' + bad.join('; ') : 'electron window ok');
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

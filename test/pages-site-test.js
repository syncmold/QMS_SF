// GitHub Pages 把站放在子路徑（/QMS_SF/）下：成品（dist-test/）要開得起來、檔案不缺。先跑 test/build-site.sh。
// 對外連線全部擋掉，不登入、不碰資料庫。
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..', 'dist-test'), base = '/QMS_SF/';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm' };
const fail = [];
const ok = (c, m) => { console.log((c ? '✔ ' : '✘ ') + m); if (!c) fail.push(m); };
(async () => {
  const missing = [];
  const srv = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]);
    const f = path.join(root, p.slice(base.length) || 'index.html');
    if (!p.startsWith(base) || !f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { if (!p.endsWith('favicon.ico')) missing.push(p); r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + srv.address().port, url = origin + base;
  const b = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {}), errs = [];
  const ctx = await b.newContext();
  await ctx.route(u => u.origin !== origin, r => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(e.message));
  await page.goto(url, { waitUntil: 'load' });
  ok(await page.locator('input[type=password]:visible').count() > 0, '首頁顯示登入畫面');
  ok((await page.title()) === 'QMS 品質管理系統 (Beta SF/JS)' && (await page.locator('.login-logo-title').allInnerTexts()).join(' ') === 'QMS 品質管理系統 (Beta SF/JS)' && !/V\d{3}/.test(await page.innerText('#login-screen')), '名稱和正式 QMS 分得開，沒有版本號');
  ok(await page.evaluate(() => typeof testLocalLogin === 'function'), '是測試版（有測試登入替身）');
  for (const f of ['entry', 'standards']) {
    const r = await page.goto(url + 'qc-report/' + f + '.html?embed=1', { waitUntil: 'load' });
    ok(r.status() === 200, 'qc-report/' + f + '.html 開得起來');
    await page.waitForTimeout(500);
  }
  ok(!missing.length, '沒有缺檔 ' + missing.join(' '));
  ok(!errs.length, '沒有程式錯誤 ' + errs.join(' | '));
  for (const f of ['CNAME', 'docs', 'sql', 'test', 'archive']) ok(!fs.existsSync(path.join(root, f)), '成品沒有 ' + f);
  await b.close(); srv.close();
  if (fail.length) { console.error(fail.length + ' 項沒過'); process.exit(1); }
})();

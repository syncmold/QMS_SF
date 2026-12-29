/*
 * 單號不重複（sql/QMS_SF_10_report_no.sql）：真的登入本機資料庫，真的同時送出。只連本機，會寫入本機庫。
 *   先 bash test/local.sh，再：
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] QMS_TEST_PW=<測試密碼> node test/form-no-live-test.js
 * 同時搶號只有真的資料庫測得出來：permission-db-test.js 的資料庫只有一條連線。
 */
'use strict';
const crypto = require('crypto'), { chromium } = require('playwright');
const base = process.env.URL || 'http://localhost:8790/', PW = process.env.QMS_TEST_PW;
let fails = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } };

(async () => {
  const html = await (await fetch(base)).text(), at = /const SUPABASE_URL = '([^']+)'/.exec(html)[1], key = /const SUPABASE_KEY = '([^']+)'/.exec(html)[1];
  if (at !== 'http://127.0.0.1:54321') { console.error('✘ 這個網頁連的不是本機資料庫，停止：' + at); process.exit(2); }
  const call = async (tok, method, path, body) => { const r = await fetch(at + path, { method, headers: { apikey: key, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body && JSON.stringify(body) }), t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { ok: r.ok, status: r.status, t, j }; };
  const login = async (email) => (await call(key, 'POST', '/auth/v1/token?grant_type=password', { email, password: PW })).j.access_token;
  const [qc, lead] = await Promise.all(['sf.qc@test.local', 'sf.lead@test.local'].map(login)); ok(qc && lead, '兩個帳號都登得進去');
  const rows = async (q) => (await call(lead, 'GET', '/rest/v1/qms_fai_records?select=id,form_no,local_key&' + q)).j;

  console.log('• 資料庫：同時要號碼、同時存同一個號碼');
  const P = 'T' + Date.now().toString(36).toUpperCase() + '-OQC-270105-', take = async (tok, id, p) => call(tok, 'POST', '/rest/v1/rpc/qms_sf_take_no', { p_prefix: p || P, p_request: id || crypto.randomUUID() });
  let R = await Promise.all(Array.from({ length: 40 }, (_, i) => take(i % 2 ? qc : lead))), nos = R.map((x) => x.j);
  ok(R.every((x) => x.ok) && new Set(nos).size === 40 && nos.slice().sort().join() === Array.from({ length: 40 }, (_, i) => P + String(i + 1).padStart(4, '0')).join(), '兩個人同時要 40 個：全部不同、不跳號 ' + JSON.stringify([new Set(nos).size, R.find((x) => !x.ok)]));
  const id = crypto.randomUUID(); R = await Promise.all(Array.from({ length: 20 }, () => take(qc, id))); ok(R.every((x) => x.ok) && new Set(R.map((x) => x.j)).size === 1, '同一個 request ID 同時送 20 次：同一個號碼 ' + JSON.stringify(R.map((x) => x.j || x.t).slice(0, 3)));
  const other = await take(lead, id); ok(other.ok && other.j !== R[0].j, '另一個人用同一個 request ID：另一個號碼 ' + other.j);
  const same = P + '0900', put = (tok, k) => call(tok, 'POST', '/rest/v1/qms_fai_records', { local_key: k, form_no: same, site_code: 'SF', process: 'OQC', partno: 'T-NO', header: {} });
  R = await Promise.all(Array.from({ length: 12 }, (_, i) => put(i % 2 ? qc : lead, 'fai_record_' + P + i))); const bad = R.filter((x) => !x.ok), got = await rows('form_no=eq.' + same);
  ok(got.length === 1 && bad.length === 11 && bad.every((x) => /sf-no:taken/.test(x.t) && x.status !== 409), '12 張同時用同一個號碼存：只有一張進得去，其他不能被當成「雲端已經有」 ' + JSON.stringify([got.length, bad.map((x) => x.status + ' ' + x.t.slice(0, 60))[0]]));
  if (got.length) { const again = await put(lead, got[0].local_key); ok(again.status === 409, '同一張重送還是「已經有了」 ' + again.status); await call(lead, 'DELETE', '/rest/v1/qms_fai_records?form_no=eq.' + same); ok(/sf-no:taken/.test((await put(lead, 'fai_record_' + P + 'new')).t), '刪掉的號碼，別張不能用'); }

  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {}), errors = [];
  const enter = async (email) => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); page.setDefaultTimeout(20000); page.on('pageerror', (e) => errors.push(String(e))); page.on('dialog', (d) => d.accept());
    await page.goto(base); await page.fill('#login-email-input', email); await page.fill('#login-password-input', PW); await page.click('#login-btn'); await page.waitForSelector('#qs-nav-fai'); return page;
  };
  const form = async (page) => {   // 打開 OQC 填表頁
    await page.waitForFunction(() => SF.ready && getComputedStyle(document.getElementById('tab-fai')).display === 'none'); await page.click('#qs-nav-fai'); await page.waitForSelector('#sf-frame', { state: 'visible' }); await page.evaluate(() => setProcess('OQC'));
    const f = await (await page.$('#sf-frame')).contentFrame(); await f.waitForFunction(() => window.QcApp && QcApp.state.process === 'OQC' && QcApp.state.r); return f;
  };
  const fill = async (f) => {
    await f.evaluate(() => QcApp.newReport()); await f.fill('[data-path="header.partNo"]', 'SAS.0991002.11GN'); await f.dispatchEvent('[data-path="header.partNo"]', 'change'); await f.waitForTimeout(150); await f.waitForFunction(() => !QcApp.state.stdLoading && QcApp.state.r.items.length);
    const left = await f.evaluate(() => {   // 其他欄位直接填進報告，再由畫面送出（同 audit-live-test.js）
      const r = QcApp.state.r, u = QcApp.state.user, T = QcTemplates.T[r.process], ch = (p, v) => QcReport.change(r, p, v, u, '');
      r.items.forEach((it) => { if (it.kind === 'qual') ch('qual.' + it.seq + '.result', 'pass'); else r.quant[it.seq].values.forEach((x, i) => ch('quant.' + it.seq + '.values.' + i, String(it.lsl != null && it.usl != null ? +((it.lsl + it.usl) / 2).toFixed(it.decimals) : it.lsl != null ? it.lsl : it.usl))); });
      T.blocks.forEach((b) => (Array.isArray(b.rows) ? b.rows : []).forEach((w) => { const v = b.kind === 'okng' ? 'ok' : b.kind === 'okng-ref' ? (w.yesno ? 'yes' : 'ok') : ''; if (v) ch('blocks.' + b.k + '.' + w.k, v); }));
      T.header.forEach((h) => { if (h.req && !r.header[h.k] && h.k !== 'result') ch('header.' + h.k, h.t === 'int' ? '500' : h.t === 'date' ? QcReport.today() : h.t === 'enum' ? QcTemplates.optValue(h.opts, 0) : 'T-' + h.k); });
      QcApp.render(); if (!r.header.result) { ch('header.result', 'pass'); QcApp.render(); } QcApp.refresh(); return QcApp.state.issues.map((x) => x.path + ' ' + x.msg);
    }); ok(!left.length, '可以送出 ' + left.slice(0, 4));
  };
  const press = async (page, f) => { await page.click('#sf-btnSubmit'); await f.waitForFunction(() => !QcApp.state.saving); return f.evaluate(() => ({ status: QcApp.state.r.status, no: QcApp.state.r.header.archiveNo, key: QcApp.state.recordKey, says: document.querySelector('#toast').textContent })); };
  const POST = '**/rest/v1/qms_fai_records', made = [];
  try {
    const [a, b] = await Promise.all([enter('sf.qc@test.local'), enter('sf.lead@test.local')]), [fa, fb] = await Promise.all([form(a), form(b)]);
    console.log('• 兩台電腦同時送出：都拿到號碼以後才放行存檔');
    await fill(fa); await fill(fb); let here = 0, go; const both = new Promise((r) => { go = r; }), gate = async (r) => { if (r.request().method() === 'POST' && ++here === 2) go(); await Promise.race([both, new Promise((x) => setTimeout(x, 8000))]); await r.continue(); };
    await a.route(POST, gate); await b.route(POST, gate); const [x, y] = await Promise.all([press(a, fa), press(b, fb)]); await a.unroute(POST); await b.unroute(POST); made.push(x.no, y.no);
    ok(x.status === 'submitted' && y.status === 'submitted' && x.no !== y.no, '兩張都送出、號碼不同 ' + x.no + ' ' + y.no); for (const z of [x, y]) ok((await rows('form_no=eq.' + z.no)).length === 1, z.no + ' 在雲端只有一張');

    console.log('• 送出途中重新整理：再按一次還是同一張');
    await fill(fa); let kept; const stored = new Promise((r) => { kept = r; }); await a.route(POST, async (r) => { await r.fetch(); kept(); });   // 資料庫存進去了，回應沒回到網頁
    await a.click('#sf-btnSubmit'); await stored; const first = (await rows('order=id.desc&limit=1'))[0].form_no; made.push(first); await a.unroute(POST); await a.reload(); await a.waitForSelector('#qs-nav-fai'); let g = await form(a);
    let z = await press(a, g); ok(z.status === 'submitted' && z.no === first && (await rows('form_no=eq.' + first)).length === 1, '同一個號碼、沒有多一張 ' + JSON.stringify([first, z]));

    console.log('• 同上，但重新整理後改了內容：不蓋掉也不假裝成功，再按一次才當成另一張');
    await fill(g); let kept2; const stored2 = new Promise((r) => { kept2 = r; }); await a.route(POST, async (r) => { await r.fetch(); kept2(); }); await a.click('#sf-btnSubmit'); await stored2; const one = (await rows('order=id.desc&limit=1'))[0]; made.push(one.form_no); await a.unroute(POST); await a.reload(); await a.waitForSelector('#qs-nav-fai'); g = await form(a);
    await g.evaluate(() => { QcReport.change(QcApp.state.r, 'header.customer', '改過的客戶', QcApp.state.user, ''); QcApp.render(); }); z = await press(a, g); ok(z.status === 'draft' && z.says.includes(one.form_no), '擋下來、說出單號 ' + JSON.stringify(z)); ok(!(await a.evaluate((k) => localStorage.getItem(k), one.local_key) || '').includes('改過的客戶'), '這台電腦也沒有多一筆');
    z = await press(a, g); made.push(z.no); ok(z.status === 'submitted' && z.no !== one.form_no && (await rows('form_no=eq.' + z.no)).length === 1, '再按一次是新的號碼 ' + JSON.stringify(z));

    console.log('• 號碼被還沒重新整理的舊網頁用掉');
    await fill(g); await a.route(POST, async (r) => { const no = JSON.parse(r.request().postData()).form_no; made.push(no); await call(lead, 'POST', '/rest/v1/qms_fai_records', { local_key: 'fai_record_old_' + no, form_no: no, site_code: 'SF', process: 'OQC', partno: 'T-NO', header: {} }); await r.continue(); }); z = await press(a, g); await a.unroute(POST);
    const lost = made[made.length - 1]; ok(z.status === 'draft' && z.says.includes(lost), '擋下來 ' + JSON.stringify(z)); z = await press(a, g); made.push(z.no); ok(z.status === 'submitted' && z.no !== lost, '再按一次就送出 ' + JSON.stringify(z));

    console.log('• 連不上資料庫：不自己編號碼，報告留著');
    await fill(g); await a.route('**/rest/v1/**', (r) => r.abort()); z = await press(a, g); await a.unroute('**/rest/v1/**'); ok(z.status === 'draft' && !z.no && !z.key && /單號/.test(z.says), '沒送出、說得出原因 ' + JSON.stringify(z));
    z = await press(a, g); made.push(z.no); ok(z.status === 'submitted' && (await rows('form_no=eq.' + z.no)).length === 1, '恢復後再按就送出 ' + JSON.stringify(z));
    ok(new Set(made.filter(Boolean)).size === made.length, '這一輪每個號碼都不同 ' + made);
  } catch (e) { fails++; console.log('  CRASH', e.stack.slice(0, 900)); }
  await browser.close(); ok(!errors.length, '頁面錯誤：' + errors.slice(0, 3).join(' | '));
  for (const n of made.filter(Boolean)) await call(lead, 'DELETE', '/rest/v1/qms_fai_records?form_no=eq.' + n);
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();

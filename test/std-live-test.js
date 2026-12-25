/*
 * 檢驗標準修改、刪除實測：真的登入本機資料庫，主管在畫面上改一份標準、再刪掉，看資料庫裡留下什麼；品檢、查詢、別廠直接打 API 都要被擋。會寫入本機資料庫（自己的假料號，最後刪掉，備份表留著）。
 *   先跑 bash test/local.sh（網頁在別的埠時設 QMS_BASE），再 NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] QMS_TEST_PW=<.env.local 裡的值> node test/std-live-test.js
 */
'use strict';
const { chromium } = require('playwright');
const PW = process.env.QMS_TEST_PW, base = process.env.QMS_BASE || 'http://localhost:8790/';
if (!PW) { console.error('請設定 QMS_TEST_PW'); process.exit(2); }
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }

(async () => {
  const html = await (await fetch(base)).text(), at = /const SUPABASE_URL = '([^']+)'/.exec(html)[1], key = /const SUPABASE_KEY = '([^']+)'/.exec(html)[1];
  if (at !== 'http://127.0.0.1:54321') { console.error('✘ 這個網頁連的不是本機資料庫，停止：' + at); process.exit(2); }
  const call = async (tok, method, path, body) => { const r = await fetch(at + path, { method, headers: { apikey: key, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body && JSON.stringify(body) }), t = await r.text(); let b = null; try { b = JSON.parse(t); } catch (e) { b = t; } return { ok: r.ok, status: r.status, b, n: r.ok && Array.isArray(b) ? b.length : 0 }; };
  const login = async (who) => (await call(key, 'POST', '/auth/v1/token?grant_type=password', { email: who + '@test.local', password: PW })).b.access_token;
  const [qc, view, lead, gt] = await Promise.all(['sf.qc', 'sf.view', 'sf.lead', 'gt.qc'].map(login)); ok(qc && view && lead && gt, '四個帳號都登得進去');

  const NO = 'TEST-' + Date.now(), T = '/rest/v1/qms_sf_standards', mine = T + '?partno=eq.' + NO, all = async () => (await call(lead, 'GET', mine + '&select=*&order=ver')).b;
  const item = (seq, name, more) => Object.assign({ seq, row: seq, group: '尺寸檢驗', name, unit: '', cls: 'MA', method: '目視', kind: 'qual', form: 'F6', flags: [], no: '', page: '1', spec: name, samp: '' }, more);
  const row = { site_code: 'SF', partno: NO, process: 'FQC', source_type: 'SIP', source_file: 'SIP.pdf', doc_no: 'D-1', doc_rev: 'A1.0', model: 'M1', part_name: '測試支架', part_kind: 'FG', sampling: { plan: 'Z1.4', level: 'S-4', MA: 0.4, MI: 0.65 }, items: [item(1, '寬度', { unit: 'mm', kind: 'quant', lsl: 9.9, usl: 10.1, nominal: 10, decimals: 2, form: 'F1' }), item(2, '毛刺:不可有')] };
  const first = await call(lead, 'POST', T, row); ok(first.n === 1 && first.b[0].ver === 1 && first.b[0].based_on === null, '主管存第一版 ' + JSON.stringify(first.b).slice(0, 200));

  console.log('• 沒有權限的人直接打 API');
  for (const [who, tok] of [['品檢', qc], ['查詢', view], ['別廠主管', gt], ['沒登入', key]]) {
    const d = await call(tok, 'DELETE', mine), u = await call(tok, 'PATCH', mine, { part_name: 'x' }), i = await call(tok, 'POST', T, Object.assign({}, row, { based_on: 1 }));
    ok(!d.n && !u.n && !i.n, who + ' 刪、改、存新版都要擋下 ' + [d.status, u.status, i.status]);
  }
  ok(!(await call(lead, 'PATCH', mine, { part_name: 'x' })).n, '主管也不能直接改舊版');
  ok(!(await call(lead, 'GET', '/rest/v1/qms_sf_standards_deleted?select=id')).ok, '刪除的備份，網頁讀不到');
  ok((await all()).length === 1 && (await all())[0].part_name === '測試支架', '資料原封不動');

  console.log('• 主管在畫面上修改、刪除');
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {}), errors = [], said = [];
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(String(e))); page.on('dialog', (d) => { said.push(d.message()); d.accept(); });
    await page.goto(base); await page.fill('#login-email-input', 'sf.lead@test.local'); await page.fill('#login-password-input', PW); await page.click('#login-btn');
    await page.click('#qs-nav-std'); await page.waitForSelector('#std-frame'); const f = await (await page.$('#std-frame')).contentFrame(); await f.waitForFunction(() => window.QcStdPage && QcStdPage.state.ready);
    const idle = () => f.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving);
    await f.fill('#q', NO); await f.click('#stds tr[data-key] button.link'); await f.click('#btnEdit');
    await f.fill('#items tr[data-row="0"] [data-k="usl"]', '10.2'); await f.click('#items tr[data-row="1"] [data-act="stdAddRow"]'); await f.fill('#items tr[data-row="2"] [data-k="name"]', '新加的項目'); await page.click('#std-bar button >> text="儲存"'); await idle();
    let r = await all(); ok(r.length === 2 && r[1].ver === 2 && r[1].based_on === 1 && r[1].created_by === '蘇州主管(測試)' && r[1].items[0].usl === 10.2 && r[1].items[2].name === '新加的項目', '資料庫多了 V2 ' + JSON.stringify(r[1]).slice(0, 300));
    ok(JSON.stringify(r[0]) === JSON.stringify(first.b[0]), 'V1 一個字都沒變'); ok((await f.innerText('#vers tr.cur')).includes('V2'), '畫面停在 V2');
    if (process.env.SHOTS) await page.screenshot({ path: process.env.SHOTS + '/live_saved.png' });
    await f.click('#btnDel'); await idle(); r = await all(); ok(r.map((x) => x.ver).join() === '1' && /改用 V1/.test(said.pop()), '刪掉 V2，剩 V1');
    await f.click('#btnEdit'); await f.fill('[data-k="part_name"]', '再改一次'); await page.click('#std-bar button >> text="儲存"'); await idle(); r = await all(); ok(r.map((x) => x.ver).join() === '1,3', '刪過的 V2 不再用，下一版是 V3：' + r.map((x) => x.ver));
    await f.click('#btnDel'); await idle(); await f.click('#btnDel'); await f.waitForFunction(() => !QcStdPage.state.open); ok((await all()).length === 0 && /最後一版/.test(said.pop()), '最後一版刪掉，回到清單');
  } catch (e) { fails++; console.log('  CRASH', e.stack.slice(0, 600)); }
  await browser.close(); ok(!errors.length, 'console：' + errors.slice(0, 3).join(' | '));
  await call(lead, 'DELETE', mine);
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();

/*
 * 簽核實測：真的登入本機資料庫。品檢送出一張首件報告 → 主管登入、在畫面上按「簽核」→ 資料庫記下是誰簽的。
 * 規則逐條的測試在 permission-db-test.js；這裡看網頁、登入、API、資料庫接起來對不對。會寫入本機資料庫。
 *   先跑 bash test/local.sh（網頁在別的埠時設 QMS_BASE），再 NODE_PATH=<有 playwright 的 node_modules> [BROWSER=chrome] QMS_TEST_PW=<.env.local 裡的值> node test/signoff-live-test.js
 */
'use strict';
const { chromium } = require('playwright');
const RPT = require('../qc-report/lib/report.js');
const PW = process.env.QMS_TEST_PW, base = process.env.QMS_BASE || 'http://localhost:8790/';
if (!PW) { console.error('請設定 QMS_TEST_PW'); process.exit(2); }
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }

(async () => {
  const html = await (await fetch(base)).text(), at = /const SUPABASE_URL = '([^']+)'/.exec(html)[1], key = /const SUPABASE_KEY = '([^']+)'/.exec(html)[1];
  if (at !== 'http://127.0.0.1:54321') { console.error('✘ 這個網頁連的不是本機資料庫，停止：' + at); process.exit(2); }
  const call = async (tok, path, body) => { const r = await fetch(at + path, { method: body ? 'POST' : 'GET', headers: { apikey: key, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: body && JSON.stringify(body) }); return { ok: r.ok, b: await r.json() }; };
  const login = async (who) => (await call(key, '/auth/v1/token?grant_type=password', { email: who + '@test.local', password: PW })).b.access_token;
  const [qc, view, lead, gt] = await Promise.all(['sf.qc', 'sf.view', 'sf.lead', 'gt.qc'].map(login)); ok(qc && view && lead && gt, '四個帳號都登得進去');

  console.log('• 品檢送出，誰不能簽');
  const no = 'SF-FAI-TEST-' + Date.now(), rp = RPT.newReport('FAI', null, { user: '蘇州品檢(測試)' }); rp.header.partNo = 'P-1'; rp.header.inspector = '蘇州品檢(測試)'; rp.status = 'submitted'; rp.submittedBy = '蘇州品檢(測試)';
  const saved = await call(qc, '/rest/v1/qms_fai_records', { local_key: 'fai_record_' + no, form_no: no, site_code: 'SF', process: 'IPQC1', partno: 'P-1', partname: 'x', inspector: '蘇州品檢(測試)', overall: 'PASS' /* 判定是空的，網頁會重算成 ALERT */, saved_at: new Date().toISOString(),
    header: { process: 'IPQC1', partno: 'P-1', partname: 'x', inspector: '蘇州品檢(測試)', date: '2026-12-22', sf: RPT.pack(rp) }, rows: [] });
  ok(saved.ok, '品檢存單 ' + JSON.stringify(saved.b).slice(0, 200)); const id = saved.ok && saved.b[0].id;
  const sign = (tok, slot) => call(tok, '/rest/v1/rpc/qms_sf_sign', { p_record: id, p_slot: slot }), why = (r) => (r.ok ? 'signed' : r.b.message);
  ok(why(await sign(qc, 'reviewer')) === 'sf-sign:role', '品檢不能審核');
  ok(/not-allowed|role/.test(why(await sign(view, 'reviewer'))), '查詢帳號不能簽');
  ok(why(await sign(qc, 'prodConfirm')) === 'sf-sign:own-report', '自己填的報告自己不能簽');
  ok(/other-site|no-record/.test(why(await sign(gt, 'prodConfirm'))), '別的廠不能簽');

  console.log('• 主管在畫面上簽核');
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {}), errors = [];
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(String(e))); page.on('dialog', (d) => d.accept());
    const wrote = []; page.on('request', (q) => { if (/\/qms_fai_records/.test(q.url()) && q.method() !== 'GET') wrote.push(q.method()); });
    await page.goto(base); await page.fill('#login-email-input', 'sf.lead@test.local'); await page.fill('#login-password-input', PW); await page.click('#login-btn');
    await page.waitForFunction(() => window.SF ? SF.ready : typeof SF !== 'undefined' && SF.ready);
    const k = 'fai_record_' + no; await page.waitForFunction((k) => { try { return !!JSON.parse(localStorage.getItem(k)).dbId; } catch (e) { return false; } }, k);
    await page.evaluate(() => { switchTabForce('hist'); runHistQuery(); }); await page.waitForTimeout(1000);
    ok(await page.evaluate((no) => document.getElementById('hist-tbody').innerText.includes(no), no), '歷史清單看得到這張單');
    const mine = (await call(lead, '/rest/v1/qms_sf_report_editors?select=record_id&record_id=eq.' + id)).b;
    ok(Array.isArray(mine) && !mine.length, '只看清單不算修改：' + JSON.stringify(mine) + '，登入後的寫入 ' + JSON.stringify(wrote));
    await page.evaluate((k) => sfOpenRecord(k, JSON.parse(localStorage.getItem(k))), k);
    const fr = () => page.frames().find((f) => /qc-report\/entry/.test(f.url()));
    await fr().waitForFunction((k) => window.QcApp && QcApp.state.recordKey === k && document.querySelector('[data-sign="reviewer"]:not(.off)'), k);
    await fr().click('[data-sign="reviewer"]');
    await fr().waitForFunction(() => document.querySelector('[data-sign="reviewer"]').parentNode.querySelector('input').value);
    ok((await fr().evaluate(() => document.querySelector('[data-sign="reviewer"]').parentNode.querySelector('input').value)).includes('蘇州主管(測試)'), '審核格顯示主管的名字');
  } catch (e) { fails++; console.log('  CRASH', e.stack.slice(0, 600)); }
  await browser.close(); ok(!errors.length, 'console：' + errors.slice(0, 3).join(' | '));

  console.log('• 資料庫記下來，也不能重複簽');
  const rows = (await call(lead, '/rest/v1/qms_sf_signoffs?select=slot,signer_name&record_id=eq.' + id)).b;
  ok(rows.length === 1 && rows[0].slot === 'reviewer' && rows[0].signer_name === '蘇州主管(測試)', '簽核紀錄 ' + JSON.stringify(rows));
  ok(why(await sign(lead, 'reviewer')) === 'sf-sign:taken', '同一格不能再簽'); ok(why(await sign(lead, 'prodConfirm')) === 'sf-sign:one-slot', '同一人不能簽兩格');
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();

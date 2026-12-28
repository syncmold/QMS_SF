/*
 * 稽核紀錄實測：真的登入本機資料庫。主管在畫面上匯入一個檔，修改、刪除，再由系統管理員在稽核紀錄看到、打開原檔；其他人問紀錄、讀原檔、改紀錄都要被擋。
 * 會寫入本機資料庫（自己的假料號）。紀錄上了鎖，所以跑完會留在稽核紀錄裡；要清就 bash test/local.sh reset。
 *   先跑 bash test/local.sh（網頁在別的埠時設 QMS_BASE），再 NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] QMS_TEST_PW=<.env.local 裡的值> node test/audit-live-test.js
 */
'use strict';
const { chromium } = require('playwright'), crypto = require('crypto'), fs = require('fs'), XLSX = require('../qc-report/vendor/xlsx.full.min.js');
const PW = process.env.QMS_TEST_PW, base = process.env.QMS_BASE || 'http://localhost:8790/', SHOTS = process.env.SHOTS;
if (!PW) { console.error('請設定 QMS_TEST_PW'); process.exit(2); }
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

(async () => {
  const html = await (await fetch(base)).text(), at = /const SUPABASE_URL = '([^']+)'/.exec(html)[1], key = /const SUPABASE_KEY = '([^']+)'/.exec(html)[1];
  if (at !== 'http://127.0.0.1:54321') { console.error('✘ 這個網頁連的不是本機資料庫，停止：' + at); process.exit(2); }
  const call = async (tok, method, path, body, raw) => { const r = await fetch(at + path, { method, headers: Object.assign({ apikey: key, Authorization: 'Bearer ' + tok }, raw ? { 'Content-Type': raw } : { 'Content-Type': 'application/json', Prefer: 'return=representation' }), body: raw ? body : body && JSON.stringify(body) }), b = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(b.toString()); } catch (e) {} return { ok: r.ok, status: r.status, j, b }; };
  const login = async (email) => (await call(key, 'POST', '/auth/v1/token?grant_type=password', { email, password: PW })).j.access_token;
  const [qc, view, lead, gt, admin] = await Promise.all(['sf.qc@test.local', 'sf.view@test.local', 'sf.lead@test.local', 'gt.qc@test.local', 'admin@id.syncmold.com.tw'].map(login)); ok(qc && view && lead && gt && admin, '五個帳號都登得進去');

  const NO = 'TEST-LOG-' + Date.now(), FILE = NO + '_作业标准书~成品.xlsx', wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[NO + '|'], ['', '作業群組', '檢驗項目', '標準值', '規格上限', '規格下限', '單位', '缺陷類別', '檢驗方法'], ['填写规范'], ['', '尺寸檢驗', '寬度', 10, 10.5, 9.5, 'mm', 'MA', '卡尺'], ['', '尺寸檢驗', '高度', 20, 20.5, 19.5, 'mm', 'MA', '卡尺'], ['', '外觀檢驗', '無刮傷', '', '', '', '', 'MI', '目視']]), 'S');
  const xlsx = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })), pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%' + NO);

  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {}), errors = [];
  const enter = async (email) => {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })).newPage(); page.setDefaultTimeout(20000); page.on('pageerror', (e) => errors.push(String(e))); page.on('dialog', (d) => d.accept());
    await page.goto(base); await page.fill('#login-email-input', email); await page.fill('#login-password-input', PW); await page.click('#login-btn'); await page.waitForSelector('#qs-nav-fai'); return page;
  };
  const frame = async (page, tab, obj) => { await page.click('#qs-nav-' + tab); await page.waitForSelector('#' + tab + '-frame'); const f = await (await page.$('#' + tab + '-frame')).contentFrame(); await f.waitForFunction((o) => window[o] && window[o].state.ready, obj); return f; };
  try {
    console.log('• 主管匯入、修改、刪除');
    const boss = await enter('sf.lead@test.local'), f = await frame(boss, 'std', 'QcStdPage');
    ok(!(await boss.isVisible('#qs-nav-log')), '主管的選單沒有稽核紀錄');
    const importIt = async () => { await f.click('#btnStd'); await f.setInputFiles('#impPick', [{ name: FILE, mimeType: '', buffer: xlsx }]); await f.waitForFunction(() => { const s = QcStdImport.state(); return !s.busy && s.docs.length && s.docs.every((d) => d.state !== 'wait' && d.state !== 'read'); }); await f.fill('#imp .partnos', NO); await f.press('#imp .partnos', 'Tab'); };
    await importIt(); await boss.click('#std-bar button.pri'); await f.waitForFunction(() => QcStdImport.state().docs.every((d) => d.state === 'saved'));
    const rows = async () => (await call(admin, 'GET', '/rest/v1/qms_sf_standards?partno=eq.' + NO + '&select=*&order=ver')).j; let r = await rows();
    ok(r.length === 1 && r[0].source_hash === sha(xlsx) && r[0].source_file === FILE, '匯入後，標準上有原檔的指紋 ' + JSON.stringify(r[0] || null).slice(0, 200));
    await boss.click('#std-bar button >> text="關閉"');
    await f.fill('#q', NO); await f.click('#stds tr[data-key] button.link'); await f.click('#btnEdit'); await f.fill('#items tr[data-row="0"] [data-k="usl"]', '10.2'); await f.click('#items tr[data-row="2"] [data-act="stdDelRow"]'); await boss.click('#std-bar button >> text="儲存"');
    await f.waitForFunction(() => !QcStdPage.state.edit && !QcStdPage.state.saving); r = await rows(); ok(r.length === 2 && r[1].made_from === 1 && r[1].source_hash === sha(xlsx), '修改後的版本接得上原檔 ' + JSON.stringify([r[1] && r[1].made_from]));
    const pdfRow = { site_code: 'SF', partno: NO, process: 'OQC', source_type: 'SIP', source_file: NO + '.pdf', doc_no: 'D-1', doc_rev: 'A1.0', items: [{ seq: 1, row: 1, group: '外觀', name: '無刮傷', kind: 'qual', cls: 'MA' }], source_hash: sha(pdf) };
    ok(!(await call(lead, 'POST', '/rest/v1/qms_sf_standards', pdfRow)).ok, '原檔還沒存，標準存不進去');
    await boss.evaluate(([h, b]) => QSF_HOST.srcSave({ hash: h, type: 'application/pdf', data: new Uint8Array(b).buffer }), [sha(pdf), [...pdf]]); await boss.evaluate(([h, b]) => QSF_HOST.srcSave({ hash: h, type: 'application/pdf', data: new Uint8Array(b).buffer }), [sha(pdf), [...pdf]]); ok(true, '同一份存第二次不算錯');
    ok((await call(lead, 'POST', '/rest/v1/qms_sf_standards', pdfRow)).ok, '原檔存好就可以'); ok((await call(lead, 'DELETE', '/rest/v1/qms_sf_standards?partno=eq.' + NO + '&process=eq.OQC')).j.length === 1, '主管刪掉它');

    console.log('• 沒有權限的人');
    const file = '/storage/v1/object/', K = 'qms-sf-source/' + sha(pdf), other = Buffer.from('%PDF-1.4 other ' + NO);
    for (const [who, tok] of [['品檢', qc], ['查詢', view], ['主管', lead], ['別廠主管', gt], ['沒登入', key]]) {
      for (const p of ['authenticated/', 'public/', '']) ok(!(await call(tok, 'GET', file + p + K)).ok, who + ' 讀不到原檔 ' + p); ok(!(await call(tok, 'POST', file + 'sign/' + K, { expiresIn: 60 })).ok, who + ' 拿不到分享連結');
      const l = await call(tok, 'POST', file + 'list/qms-sf-source', { prefix: '' }); ok(!l.ok || !l.j.length, who + ' 列不出原檔');
      for (const [fn, a] of [['qms_sf_log_standards', {}], ['qms_sf_log_reports', {}], ['qms_sf_log_standard', { p_id: r[0].id, p_ver: 1 }]]) ok(!(await call(tok, 'POST', '/rest/v1/rpc/' + fn, a)).ok, who + ' 問不到 ' + fn);
    }
    const why = async (tok) => (await Promise.all([['qms_sf_log_standards', {}], ['qms_sf_log_reports', {}], ['qms_sf_log_standard', { p_id: r[0].id, p_ver: 1 }]].map(([fn, a]) => call(tok, 'POST', '/rest/v1/rpc/' + fn, a)))).map((x) => x.status + ' ' + (x.j && x.j.code || '')).join();
    ok((await why(admin)) === '200 ,200 ,200 ' && (await why(lead)) === '403 42501,403 42501,403 42501', '同樣的問法，系統管理員問得到，主管是因為沒有權限 ' + await why(admin) + '／' + await why(lead));
    ok((await call(admin, 'GET', file + 'authenticated/' + K)).b.equals(pdf) && (await call(admin, 'POST', file + 'list/qms-sf-source', { prefix: '' })).j.length > 0 && !(await call(admin, 'GET', file + 'public/' + K)).ok, '系統管理員讀得到原檔，公開網址連系統管理員也不行');
    for (const [who, tok] of [['品檢', qc], ['查詢', view], ['沒登入', key]]) ok(!(await call(tok, 'POST', file + 'qms-sf-source/' + sha(other), other, 'application/pdf')).ok, who + ' 放不進原檔');
    for (const [who, tok] of [['主管', lead], ['系統管理員', admin]]) {
      ok(!(await call(tok, 'PUT', file + K, other, 'application/pdf')).ok && !(await call(tok, 'DELETE', file + K)).ok, who + ' 不能換、不能刪原檔');
      for (const t of ['qms_sf_standards_deleted', 'qms_sf_audit']) for (const m of ['PATCH', 'DELETE']) { const x = await call(tok, m, '/rest/v1/' + t + '?id=gt.0', m === 'PATCH' ? { partno: 'x' } : undefined); ok(!x.ok, who + ' ' + m + ' ' + t + ' ' + x.status); }
    }
    ok(!(await call(lead, 'POST', file + 'qms-sf-source/' + sha(other), other, 'text/html')).ok, '只收 PDF 和 Excel');

    console.log('• 系統管理員看紀錄、打開原檔');
    const page = await enter('admin@id.syncmold.com.tw'), g = await frame(page, 'log', 'QcLogPage'), shot = (n) => SHOTS && page.screenshot({ path: SHOTS + '/live_' + n + '.png' });
    const list = async () => { await g.waitForTimeout(500); return g.evaluate(() => [...document.querySelectorAll('#std tbody tr[data-id]')].map((t) => [...t.cells].map((c) => c.innerText.replace(/\s+/g, ' ').trim()))); };
    await g.fill('#fPart', NO.toLowerCase()); let L = await list(); await shot('list');
    ok(L.map((x) => x[1] + x[6]).join() === '刪除V1,匯入V1,修改V1 → V2,匯入V1', '四筆，新的在前 ' + JSON.stringify(L.map((x) => x.slice(1, 11)))); ok(L.every((x) => x[2] === '蘇州主管(測試)' && x[3] === 'SF' && /有原檔/.test(x[9])), '人員、廠區、原檔');
    await g.selectOption('#fAct', 'edit'); L = await list(); ok(L.length === 1 && L[0][10] === '2', '依動作篩選，項目數 ' + JSON.stringify(L)); await g.click('#std tbody .link'); await g.waitForSelector('#diff'); await shot('edit');
    const D = await g.evaluate(() => [...document.querySelectorAll('#diff tbody tr')].map((t) => [...t.cells].map((c) => c.innerText.replace(/\s+/g, ' ').trim()).join('|'))); ok(D.length === 2 && D[0] === '寬度 第 1 項|上限|10.50|10.20' && /^無刮傷 第 3 項\|刪除項目/.test(D[1]), '看得出改了什麼 ' + JSON.stringify(D));
    ok(!(await g.$('#fOpen')), 'Excel 沒有「打開」'); let [dl] = await Promise.all([page.waitForEvent('download'), g.click('#fDown')]); ok(dl.suggestedFilename() === FILE && fs.readFileSync(await dl.path()).equals(xlsx), '下載的和匯入的一模一樣 ' + dl.suggestedFilename());
    await g.click('#back'); await g.selectOption('#fAct', 'delete'); await list(); await g.click('#std tbody .link'); await g.waitForSelector('#fOpen'); await shot('deleted');
    ok(/刪除前的內容/.test(await g.innerText('#detail')) && (await g.$$('#items tbody tr')).length === 1 && (await g.innerText('[data-k="logState"] b')) === '已刪除', '刪掉的也看得到內容');
    const [tab] = await Promise.all([page.context().waitForEvent('page'), g.click('#fOpen')]); await tab.waitForURL(/^blob:/); ok(/^blob:/.test(tab.url()), '在新分頁打開 PDF ' + tab.url()); const got = await page.evaluate((h) => QLOG_HOST.srcGet(h).then((b) => [...new Uint8Array(b)]), sha(pdf)); ok(Buffer.from(got).equals(pdf), 'PDF 內容一模一樣');
  } catch (e) { fails++; console.log('  CRASH', e.stack.slice(0, 900)); }
  await browser.close(); ok(!errors.length, '頁面錯誤：' + errors.slice(0, 3).join(' | '));
  await call(lead, 'DELETE', '/rest/v1/qms_sf_standards?partno=eq.' + NO);
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();

/*
 * 稽核紀錄實測：真的登入本機資料庫。主管在畫面上匯入一個檔，修改、刪除，再由系統管理員在稽核紀錄看到、打開原檔；其他人問紀錄、讀原檔、改紀錄都要被擋。
 * 再由品檢填一張報告（中途換料號）送出，主管改值、再送出、刪除，逐筆對照稽核紀錄。
 * 會寫入本機資料庫（自己的假料號）。紀錄上了鎖，所以跑完會留在稽核紀錄裡；要清就 bash test/local.sh reset。
 *   先跑 bash test/local.sh（網頁在別的埠時設 QMS_BASE），再 NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] QMS_TEST_PW=<.env.local 裡的值> node test/audit-live-test.js
 */
'use strict';
const { chromium } = require('playwright'), crypto = require('crypto'), fs = require('fs'), XLSX = require('../qc-report/vendor/xlsx.full.min.js');
const PW = process.env.QMS_TEST_PW, base = process.env.QMS_BASE || 'http://localhost:8790/', SHOTS = process.env.SHOTS;
if (!PW) { console.error('請設定 QMS_TEST_PW'); process.exit(2); }
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
const eq = (got, want, m) => ok(JSON.stringify(got) === JSON.stringify(want), m + '：得到 ' + JSON.stringify(got) + '，應為 ' + JSON.stringify(want));
const SAY = require('../qc-report/lib/i18n.js').S;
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

    console.log('• 檢驗報告：品檢填到一半換料號、送出；主管改、再送出、刪除');
    const from = ((await call(admin, 'GET', '/rest/v1/qms_sf_audit?select=id&order=id.desc&limit=1')).j[0] || { id: 0 }).id;   // 只看這一輪新增的
    const form = async (pg) => { await pg.waitForFunction(() => { const x = document.getElementById('sf-frame'); return x && x.contentWindow.QcApp && x.contentWindow.QcApp.state.r; }); return (await pg.$('#sf-frame')).contentFrame(); };
    const put = async (fr, path, v) => { await fr.fill('[data-path="' + path + '"]', v); await fr.dispatchEvent('[data-path="' + path + '"]', 'change'); await fr.waitForTimeout(60); }, loaded = async (fr) => { await fr.waitForTimeout(150); await fr.waitForFunction(() => !QcApp.state.stdLoading && QcApp.state.r.items.length); };
    const send = async (pg, fr) => { const left = await fr.evaluate(() => { QcApp.refresh(); return QcApp.state.issues.map((x) => x.path + ' ' + x.msg); }); ok(!left.length, '可以送出 ' + left.slice(0, 5)); await pg.click('#sf-btnSubmit'); await fr.waitForFunction(() => !QcApp.state.saving && QcApp.state.r.status === 'submitted'); };
    const toForm = async (pg) => { await pg.waitForFunction(() => SF.ready && getComputedStyle(document.getElementById('tab-fai')).display === 'none'); await pg.click('#qs-nav-fai'); await pg.waitForSelector('#sf-frame', { state: 'visible' }); };
    const pq = await enter('sf.qc@test.local'); await toForm(pq); await pq.evaluate(() => setProcess('OQC'));   // 首頁出來以後才點
    await pq.waitForSelector('#sf-frame', { state: 'visible' }); const e = await form(pq); await e.waitForFunction(() => QcApp.state.process === 'OQC'); await e.evaluate(() => QcApp.newReport());
    const mid = (fr) => fr.evaluate(() => { const i = QcApp.state.r.items.find((x) => x.kind === 'quant' && x.lsl != null && x.usl != null && x.usl > x.lsl); return { seq: i.seq, name: i.name, a: String(+((i.lsl + i.usl) / 2).toFixed(i.decimals)), b: i.usl.toFixed(i.decimals) }; });
    await put(e, 'header.partNo', 'SAS.0991002.11GN'); await loaded(e); const partA = await e.evaluate(() => QcApp.state.r.part), A = await mid(e); await put(e, 'quant.' + A.seq + '.values.0', A.a); await put(e, 'quant.' + A.seq + '.values.0', A.b);
    await put(e, 'header.partNo', 'SAS.0991002.12GN'); await loaded(e); const partB = await e.evaluate(() => QcApp.state.r.part), B = await mid(e), BQ = await e.evaluate(() => { const i = QcApp.state.r.items.find((x) => x.kind === 'qual'); return { seq: i.seq, name: i.name }; });
    await e.evaluate(() => {   // 其他欄位直接填進報告，再由畫面送出（同 sf-report-test.js）
      const r = QcApp.state.r, u = QcApp.state.user, T = QcTemplates.T[r.process], ch = (p, v) => QcReport.change(r, p, v, u, '');
      r.items.forEach((it) => { if (it.kind === 'qual') ch('qual.' + it.seq + '.result', 'pass'); else r.quant[it.seq].values.forEach((x, i) => ch('quant.' + it.seq + '.values.' + i, String(it.lsl != null && it.usl != null ? +((it.lsl + it.usl) / 2).toFixed(it.decimals) : it.lsl != null ? it.lsl : it.usl))); });
      T.blocks.forEach((b) => (Array.isArray(b.rows) ? b.rows : []).forEach((w) => { const v = b.kind === 'okng' ? 'ok' : b.kind === 'okng-ref' ? (w.yesno ? 'yes' : 'ok') : ''; if (v) ch('blocks.' + b.k + '.' + w.k, v); }));
      T.header.forEach((f) => { if (f.req && !r.header[f.k] && f.k !== 'result') ch('header.' + f.k, f.t === 'int' ? '500' : f.t === 'date' ? QcReport.today() : f.t === 'enum' ? QcTemplates.optValue(f.opts, 0) : 'T-' + f.k); });
      QcApp.render(); if (!r.header.result) { ch('header.result', 'pass'); QcApp.render(); }
    });
    await send(pq, e); const rk = await e.evaluate(() => QcApp.state.recordKey), no = await e.evaluate(() => QcApp.state.r.header.archiveNo);
    const pl = await enter('sf.lead@test.local'); await toForm(pl); await pl.waitForFunction((k) => { try { return !!JSON.parse(localStorage.getItem(k)).dbId; } catch (x) { return false; } }, rk); await pl.evaluate((k) => editRecord(k), rk); const h = await form(pl); await h.waitForSelector('#reasonDlg[open]'); await h.fill('#reasonTxt', '複核更正'); await h.click('#reasonOk'); await h.waitForFunction(() => QcApp.state.r.status === 'amending');
    await put(h, 'quant.' + B.seq + '.values.0', B.b);
    const FX = await h.evaluate(() => { const w = QcTemplates.blockOf('OQC', 'appear').rows.find((x) => QcApp.state.r.auto['appear.' + x.k] !== 1); return { k: w.k, l: w.l.tw }; });   // 標準裡沒有對應項目的固定檢查
    await h.click('[data-path="blocks.appear.' + FX.k + '"] button[data-v="ng"]'); await put(h, 'blocks.gp.gpRef', 'RPT-7');
    await h.evaluate((q) => { const r = QcApp.state.r, u = QcApp.state.user; QcReport.change(r, 'qual.' + q + '.result', 'fail', u, QcApp.state.reason); QcReport.change(r, 'qual.' + q + '.ngQty', '2', u, QcApp.state.reason); QcReport.change(r, 'qual.' + q + '.codes', [0, 2], u, QcApp.state.reason); QcReport.change(r, 'header.result', 'reject', u, QcApp.state.reason); QcApp.render(); }, BQ.seq);
    await send(pl, h);
    await page.bringToFront(); await g.click('#back'); await g.click('[data-tab="reports"]'); await g.click('#fClear').catch(() => {}); await g.fill('#fPart', 'SAS.0991002.12GN');
    const reps = async () => { await g.evaluate(() => QcLogPage.reload()); await g.waitForTimeout(500); return g.evaluate(([no, from]) => [...document.querySelectorAll('#rep tbody tr')].filter((t, n) => QcLogPage.state.data.rows[n].id > from).map((t) => [...t.cells].map((c) => c.innerText.replace(/\s+/g, ' ').trim())).filter((c) => c[4].split(' ')[0] === no).map((c) => [c[1], c[2], c[6], c[7], c[8], c[9], c[10]].join('|')), [no, from]); };
    const QC = '蘇州品檢(測試)', LD = '蘇州主管(測試)', W = '複核更正', line = (s) => s.replace(/\s+/g, ' ').trim(), want = [
      ['送出', LD, 'r1', '狀態', '草稿', '已送出', W], ['修改', LD, 'r0', '狀態', '已送出', '修改中', W],
      ['修改', LD, 'r0', line(B.name) + ' 第 1 個讀數', B.a, B.b, W], ['修改', LD, 'r0', FX.l + ' 外觀檢驗', 'OK', 'NG', W], ['修改', LD, 'r0', 'GP判定 報告編號 其他檢驗', '', 'RPT-7', W],
      ['修改', LD, 'r0', line(BQ.name) + ' 檢驗結果', 'OK', 'NG', W], ['修改', LD, 'r0', line(BQ.name) + ' ' + SAY.ngCount[0], '', '2', W], ['修改', LD, 'r0', line(BQ.name) + ' 不良代碼', '', '1. 毛邊、3. 缺料', W], ['修改', LD, 'r0', '判定', '合格', '批退', W],
      ['送出', QC, 'r0', '狀態', '草稿', '已送出', ''], ['修改', QC, 'r0', '檢驗標準', line(partA), line(partB), ''], ['修改', QC, 'r0', '料號', 'SAS.0991002.11GN', 'SAS.0991002.12GN', ''], ['修改', QC, 'r0', '第 ' + A.seq + ' 項 第 1 個讀數', A.a, A.b, '']].map((x) => x.join('|'));
    let G = await reps(); await shot('report'); ok(!want.filter((x) => !G.includes(x)).length, '做過的每一件事都在紀錄裡，字也對；少了 ' + JSON.stringify(want.filter((x) => !G.includes(x)))); ok(!G.some((x) => /\b(header|blocks|sampling|qual|quant)\./.test(x)), '沒有露出代碼');
    ok(!(await call(lead, 'GET', '/rest/v1/qms_fai_records?form_no=eq.' + no + '&select=header')).j.some((x) => x.header.sf.audit), '報告本身不帶紀錄'); await pl.evaluate((k) => deleteRecord(k), rk); for (let i = 0; i < 40 && (await call(lead, 'GET', '/rest/v1/qms_fai_records?form_no=eq.' + no + '&select=id')).j.length; i++) await pl.waitForTimeout(100);
    const pc2 = await enter('sf.qc@test.local'), again = await pc2.evaluate(async () => { await setProcess('OQC'); return [Object.keys(localStorage).filter((k) => k.startsWith(FORMNO_KEY)).length, await QSF_HOST.reserveNo()]; }), num = (x) => Number(x.slice(-4)); ok(again[0] === 0 && again[1].slice(0, -4) === no.slice(0, -4) && num(again[1]) === num(no) + 1, '刪掉的單號不再發給下一張（換一台電腦）' + no + ' → ' + again); await pc2.context().close();
    const was = G; G = await reps(); await shot('report_deleted'); eq(G, ['刪除|' + LD + '|r1|整張報告|||'].concat(was), '刪掉以後多一筆刪除，之前的一筆不少、名稱還在');
  } catch (e) { fails++; console.log('  CRASH', e.stack.slice(0, 900)); }
  await browser.close(); ok(!errors.length, '頁面錯誤：' + errors.slice(0, 3).join(' | '));
  await call(lead, 'DELETE', '/rest/v1/qms_sf_standards?partno=eq.' + NO);
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0);
})();

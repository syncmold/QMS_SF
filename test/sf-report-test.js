/*
 * 蘇州五張報告嵌進「填表」頁的整合測試（登入 → MHR 帶入 → 填寫 → 送出 → 從查詢重開 → 修改）。
 *
 *   先跑 bash test/local.sh（啟動本機資料庫、產生 dist-local）
 *   NODE_PATH=<有 playwright 的 node_modules> BROWSER=msedge QMS_TEST_PW=<環境變數，見 test/README.md，不要寫進檔案> node test/sf-report-test.js
 *
 * 連這台電腦的資料庫；寫入預設全部攔下不送。LIVE=1 才真的寫。
 * ADMIN=1 用管理員身分跑（同一個測試帳號，只在這個瀏覽器把角色換成「全部」，不改資料庫）。
 */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '../dist-local');
const ADMIN = process.env.ADMIN === '1', LIVE = process.env.LIVE === '1', SHOTS = process.env.SHOTS, PW = process.env.QMS_TEST_PW;
if (!PW) { console.error('請設定 QMS_TEST_PW'); process.exit(2); }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mjs': 'application/javascript', '.wasm': 'application/wasm' };
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
const PROCS = ['IQC', 'IPQC1', 'IPQC2', 'FQC', 'OQC'];
const REP = { IQC: 'IQC', IPQC1: 'FAI', IPQC2: 'IPQC', FQC: 'FQC', OQC: 'OQC' };

(async () => {
  const srv = http.createServer((q, s) => {
    const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) { s.writeHead(404); return s.end(); }
    s.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(s);
  }).listen(0);
  const base = process.env.URL || 'http://localhost:' + srv.address().port + '/';
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  /* 程式不帶料號／工單主檔；測試自己帶（Oracle 查不到的工單才會用到） */
  const LK = JSON.parse(fs.readFileSync(path.join(__dirname, '../qc-report/test/lookups.fixture.json'), 'utf8')), lookups = (c) => c.addInitScript((lk) => { window.QC_LOOKUPS = lk; }, LK);
  await lookups(ctx);
  const page = await ctx.newPage();
  const errors = [], writes = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  page.on('dialog', (d) => d.accept());
  /* 寫入攔下時，資料庫觸發器沒機會跑：照 QMS_SF_02_audit.sql 的規則收走紀錄，只給管理員讀 */
  const log = [];
  const takeAudit = (b) => { const a = b.header && b.header.sf && b.header.sf.audit; (a || []).forEach((x) => log.push({ id: log.length + 1, key: b.local_key, entry: x })); };
  if (!LIVE) await ctx.route('**/rest/v1/**', (r) => {
    const q = r.request();
    if (q.method() === 'GET' && /qms_sf_audit/.test(q.url()) && ADMIN) {
      const k = new URL(q.url()).searchParams.get('local_key').slice(3), rows = log.filter((x) => x.key === k);
      return r.fulfill({ status: 200, headers: { 'content-range': (rows.length ? '0-' + (rows.length - 1) : '*') + '/' + rows.length, 'access-control-expose-headers': 'content-range', 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(rows) });
    }
    if (q.method() === 'GET' || q.method() === 'HEAD') return r.continue();
    writes.push({ m: q.method(), u: q.url(), b: q.postData() });
    if (/qms_fai_records/.test(q.url())) takeAudit(JSON.parse(q.postData()));
    const body = /qms_sf_take_no/.test(q.url()) ? JSON.stringify(q.postDataJSON().p_prefix + String(writes.filter((w) => w.u === q.url()).length).padStart(4, '0')) : /qms_mhr_writeback/.test(q.url()) ? '{"ok":true}' : q.method() === 'PATCH' ? '[{"id":1}]' : '[]';
    return r.fulfill({ status: 200, contentType: 'application/json', body });
  });
  /* 檢驗標準用測試自己的，不看資料庫現在有什麼：Column 四種報告有工智聯（三版）和 SIP，Base 只有 SIP */
  const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, '../qc-report/test/standards.fixture.json'), 'utf8')), STDS = FIX.filter((x) => x.process === 'IQC');
  const add = (x, o) => STDS.push(Object.assign({}, x, { id: 100 + STDS.length }, o)), col = FIX.find((x) => x.process === 'FAI'), SIP = { source_type: 'SIP', doc_no: 'SF-IP-QC-9901-03', doc_rev: 'A1.0', source_file: 'SIP.pdf' };
  for (const process of ['FAI', 'IPQC', 'FQC', 'OQC']) {
    add(col, Object.assign({ process, ver: 1 }, SIP)); for (const ver of [2, 3, 4]) add(col, { process, ver }); add(FIX.find((x) => x.process === 'OQC'), Object.assign({ process, ver: 1 }, SIP));
  }
  const serveStd = (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const q = new URL(r.request().url()).searchParams, eq = (k) => (q.get(k) || '').replace(/^eq\./, ''), ids = (q.get('id') || '').replace(/^in\.\(|\)$/g, '').split(',').filter(Boolean).map(Number);
    const rows = STDS.filter((x) => (!eq('partno') || x.partno === eq('partno')) && (!eq('process') || x.process === eq('process')) && (!ids.length || ids.includes(x.id)));
    return r.fulfill({ status: 200, headers: { 'content-range': (rows.length ? '0-' + (rows.length - 1) : '*') + '/' + rows.length, 'access-control-expose-headers': 'content-range', 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(rows) });
  };
  if (!LIVE) await ctx.route('**/rest/v1/qms_sf_standards**', serveStd);
  if (ADMIN) await ctx.route('**/rest/v1/qms_profiles**', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    const res = await r.fetch(), b = await res.json();
    return r.fulfill({ response: res, json: Array.isArray(b) ? b.map((x) => ('qms_role' in x ? Object.assign(x, { qms_role: 'admin' }) : x)) : b });
  });
  /* 稽核紀錄：照常記；填表區不顯示；管理員從查詢打開才看得到；匯出只有紙本那一張，不附 */
  const auditView = async (key) => {
    await st(() => { window.__lastExport = null; });
    await page.evaluate((k) => sfExportRecord(k), key); await fr().waitForFunction(() => window.__lastExport);
    return st(async () => {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(window.__lastExport.buf);
      const n = document.querySelector('#secAudit');
      return { kept: QcApp.state.r.audit.length, log: (QcApp.state.log || []).length, shown: n.getClientRects().length > 0, rows: document.querySelectorAll('#audit tr').length, sheets: wb.worksheets.length };
    });
  };
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const fr = () => page.frames().find((f) => /qc-report\/entry/.test(f.url()));
  const st = (fn, a) => fr().evaluate(fn, a);
  const setF = async (p, v) => { const s = '[data-path="' + p + '"]'; await fr().fill(s, v); await fr().dispatchEvent(s, 'change'); await page.waitForTimeout(60); };
  const stdReady = async () => { await page.waitForTimeout(60); await fr().waitForFunction(() => !QcApp.state.stdLoading, null, { timeout: 20000 }); };
  const goProc = async (p) => { await page.evaluate((x) => { qsGoForm(); setProcess(x); }, p); await page.waitForTimeout(150); };
  /* fill every open item straight in the model, then let the page submit it */
  const fillAll = () => st(() => {
    const r = QcApp.state.r, u = QcApp.state.user, T = QcTemplates.T[r.process], ch = (p, v) => QcReport.change(r, p, v, u, '');
    r.items.forEach((it) => {
      if (it.kind === 'qual') ch('qual.' + it.seq + '.result', 'pass');
      else r.quant[it.seq].values.forEach((x, i) => ch('quant.' + it.seq + '.values.' + i, String(it.lsl != null && it.usl != null ? +((it.lsl + it.usl) / 2).toFixed(it.decimals) : it.lsl != null ? it.lsl : it.usl)));
    });
    T.blocks.forEach((b) => (b.rows && b.rows.forEach ? b.rows : []).forEach((w) => {
      const v = b.kind === 'score' ? 3 : b.kind === 'okng' ? 'ok' : b.kind === 'yesno' ? 'yes' : b.kind === 'okng-ref' ? (w.yesno ? 'yes' : 'ok') : '';
      if (v !== '') ch('blocks.' + b.k + '.' + w.k, v);
    }));
    T.header.forEach((f) => { if (f.req && !r.header[f.k] && f.k !== 'result') ch('header.' + f.k, f.t === 'int' ? '500' : f.t === 'date' ? QcReport.today() : f.t === 'enum' ? QcTemplates.optValue(f.opts, 0) : 'T-' + f.k); });
    QcApp.render();
    if (!r.header.result) { ch('header.result', 'pass'); QcApp.render(); }
    return QcApp.state.issues.map((x) => x.path + '|' + x.msg);
  });
  const submit = async () => { await page.click('#sf-btnSubmit'); await fr().waitForFunction(() => !QcApp.state.saving, null, { timeout: 20000 }); };

  try {
    await page.goto(base);
    ok(!(await page.isVisible('#sf-frame')), '登入前沒有報告頁');
    await page.fill('#login-email-input', 'sf.qc@test.local');
    await page.fill('#login-password-input', PW);
    await page.click('#login-btn');
    await page.waitForFunction(() => SF.ready, null, { timeout: 30000 });
    const user = await page.evaluate(() => getSession().userName);

    console.log('• 檢驗標準：品檢只看得到一行唯讀，「修改」以上才進得去管理頁');
    const stdLine = () => st(() => { const v = (s) => { const e = document.querySelector(s); return e && !e.hidden && !e.parentElement.hidden ? e.textContent : ''; }; return { line: v('#stdInfo'), none: v('#noStd'), pick: !document.querySelector('#stdPick').hidden, n: QcApp.state.r.items.length }; });
    if (!ADMIN) ok(await page.evaluate(() => document.querySelector('#qs-nav-std').style.display === 'none' && document.querySelector('#qs-nav-sys').style.display === 'none'), '品檢的選單沒有檢驗標準管理和設定');
    if (!ADMIN) await page.evaluate(() => switchTab('std')); if (!ADMIN) ok(!(await page.isVisible('#tab-std')) && !(await page.$('#std-frame')), '品檢進不去管理頁');
    if (!ADMIN) ok((await page.evaluate(() => QSF_HOST.saveStandards([]).then(() => 'saved', (e) => e.userMessage))) === '匯入或修改檢驗標準需要「修改」以上權限', '品檢不能匯入');
    await goProc('FQC'); await setF('header.partNo', 'SAS.0991002.11GN'); await stdReady(); await page.waitForTimeout(100);
    let sl = await stdLine(); ok(/^Acme ZX2700QF Column 6E\.99202\.001（工智聯 .* V\d+）$/.test(sl.line) && sl.n === 62 && !sl.pick && !sl.none, '帶出工智聯最新版 ' + JSON.stringify(sl)); await shot('6_form_standard');
    await setF('header.partNo', 'SAS.0991002.12GN'); await stdReady(); await page.waitForTimeout(100); sl = await stdLine(); ok(/（SIP .* V\d+）$/.test(sl.line) && sl.n === 33, '沒有工智聯就用 SIP ' + JSON.stringify(sl));
    await setF('header.partNo', 'NO-SUCH-PART'); await stdReady(); await page.waitForTimeout(100); sl = await stdLine(); ok(sl.none === '此料號尚無檢驗標準，請聯絡管理員匯入' && !sl.n, '查無標準 ' + JSON.stringify(sl)); await shot('6_form_none');
    await fr().evaluate(() => { const r = QcApp.state.r, u = QcApp.state.user; QcReport.change(r, 'header.result', 'pass', u, ''); QcApp.render(); });
    let sent = 0; const cnt = (q) => { if (q.method() !== 'GET' && /qms_fai_records/.test(q.url())) sent++; }; page.on('request', cnt); await fillAll(); await submit(); await page.waitForTimeout(300); page.off('request', cnt);
    ok(!sent && await st(() => QcApp.state.r.status === 'draft' && QcApp.state.issues.map((x) => x.msg).join() === 'noStd'), '沒有檢驗標準：其他都填好也不能送出');
    await st(() => QcApp.newReport()); await setF('header.wo', 'NB2601010001D'); await page.waitForTimeout(800); await stdReady(); await page.waitForTimeout(100);
    sl = await stdLine(); ok(sl.n === 62 && /工智聯/.test(sl.line) && (await st(() => QcApp.state.r.header.partNo)) === 'SAS.0991002.11GN', 'MHR 查不到的工單：料號和檢驗標準一起帶出 ' + JSON.stringify(sl));
    await st(() => QcApp.newReport());

    console.log('• 打完字直接按送出，第一下就要有反應');
    for (const f of ['header.inspQty', 'blocks.otherNote.text']) {
      await st(() => { QcApp.newReport(); document.querySelector('#toast').textContent = ''; });
      await fr().click('[data-path="' + f + '"]'); await page.keyboard.type('12');
      const bb = await page.locator('#sf-btnSubmit').boundingBox(); await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up(); await page.waitForTimeout(200);
      const r = await st((f) => [document.querySelector('#toast').textContent, QcReport.getPath(QcApp.state.r, f)].join('|'), f); ok(r === '還有欄位沒填完或不合規則|12', f + ' → ' + r);
    }
    await st(() => QcApp.newReport());

    console.log('• 五張報告：姓名、日期、班別、語言');
    console.log('• 只有整頁一條捲軸');
    for (const [w, h] of [[1440, 900], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      for (const p of PROCS) {
        await goProc(p); await page.waitForTimeout(250);
        const m = await st(() => ({ inner: document.documentElement.scrollHeight - innerHeight, wide: document.documentElement.scrollWidth - innerWidth }));
        ok(m.inner <= 2, p + ' ' + w + ' 內層還會捲 ' + JSON.stringify(m)); ok(m.wide <= 1, p + ' ' + w + ' 內容超出寬度 ' + m.wide);
        const at = async () => page.evaluate(() => { const r = document.getElementById('sf-bar').getBoundingClientRect(); const d = document.documentElement; const n = document.getElementById('qs-side'); return [Math.round(r.top - (getComputedStyle(n).position === 'sticky' ? n.getBoundingClientRect().bottom : 0)), d.scrollHeight > innerHeight]; });
        await page.evaluate(() => scrollTo(0, 0)); const a0 = (await at())[0]; await page.evaluate(() => scrollTo(0, 400)); await page.waitForTimeout(80); const a = await at();
        const end = await page.evaluate(() => { const d = document.documentElement; return Math.ceil(scrollY) >= d.scrollHeight - innerHeight ? Math.round(scrollY) : 0; });   // a short page ends before the bar reaches the top
        ok(a[1] && (Math.abs(a[0]) <= 2 || (end && a[0] > 0 && Math.abs(a0 - end - a[0]) <= 2)), p + ' ' + w + ' 按鈕列貼在上緣 ' + a); await shot('0_' + w + '_' + p + '_mid');
        await page.evaluate(() => scrollTo(0, 1e6)); await page.waitForTimeout(80); await shot('0_' + w + '_' + p + '_end');
        await page.evaluate(() => scrollTo(0, 0)); await shot('0_' + w + '_' + p + '_top');
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const shift = await page.evaluate(() => qmsShiftNow());
    for (const p of PROCS) {
      await goProc(p);
      const s = await st(() => ({ p: QcApp.state.process, h: QcApp.state.r.header }));
      ok(s.p === REP[p], p + ' → ' + s.p);
      ok(s.h.inspector === user, p + ' 檢查員＝登入者 ' + s.h.inspector);
      ok(s.h.shift === shift, p + ' 班別 ' + s.h.shift);
      for (const [l, k] of [['zh-CN', 'cn'], ['vi', 'vi'], ['th', 'th'], ['zh-TW', 'tw']]) {
        await page.evaluate((x) => setLang(x), l);
        ok((await st(() => QcApp.state.lang)) === k && (await st(() => QcApp.state.process)) === REP[p], p + ' 語言 ' + l);
      }
      if (p !== 'IQC') {
        const bar = await page.locator('#mhr-bridge-bar').boundingBox(), box = await page.locator('#sf-frame').boundingBox();
        ok(bar && bar.y + bar.height <= box.y + 1, p + ' MHR 帶入列在報告上方');
      }
      ok(!(await page.isVisible('.logo-bar')), p + ' 外層舊標題收起');
      await page.waitForTimeout(p === 'IQC' ? 3500 : 0);   // 等同步橫幅收掉
      await shot('1_' + p);
    }

    console.log('• 只有紙本格式');
    ok(!(await page.isVisible('#sf-switch')) && await st(() => !('format' in QcApp.state) && !document.getElementById('fmtSel')), '沒有格式切換');

    console.log('• 原版表單（打開以前用它存的單）：班別');
    await goProc('IPQC1');
    await page.evaluate(() => sfShowOld());
    ok(await page.isVisible('#h-shift') && !(await page.isVisible('#sf-frame')) && await page.isVisible('#sf-btn-old'), '舊單用原版表單開');
    ok((await page.inputValue('#h-shift')) === shift, '原版班別依時間 ' + (await page.inputValue('#h-shift')));
    const pend = await page.evaluate(() => mhrBridgeLoadList('pending')), ship = await page.evaluate(() => mhrBridgeLoadList('shipment'));
    console.log('  待驗單 ' + (pend || []).length + ' 筆、出貨單 ' + (ship || []).length + ' 筆');
    if (pend && pend.length) {
      for (const sh of ['白班', '夜班', '中班']) {
        await page.evaluate(([r, s]) => mhrBridgeApply('pending', Object.assign({}, r, { shift: s })), [pend[0], sh]);
        ok((await page.inputValue('#h-shift')) === (sh === '白班' ? '日班' : sh), '原版 MHR 帶入 ' + sh + ' → ' + (await page.inputValue('#h-shift')));
      }
      await shot('2_old_form_shift');
    }
    await page.evaluate(() => resetData());
    ok((await page.inputValue('#h-shift')) === shift, '清空後班別回到現在班別');
    await page.click('#sf-btn-paper'); ok(!(await page.$('#sf-btn-old')) && await page.isVisible('#sf-frame'), '按格式鈕回到蘇州報告');

    console.log('• MHR 帶入 → 填寫 → 送出');
    const keys = {};
    for (const p of LIVE ? ['IPQC1', 'OQC'] : PROCS) {
      await goProc(p);
      // the made-up MHR parts have no standard (refused, checked above), so the order is filled in for a part that has one
      const mhr = p === 'OQC' ? (ship || [])[0] : p === 'IQC' ? null : (pend || [])[0], row = mhr && Object.assign({}, mhr, { part_no: 'SAS.0991002.11GN', part_name: 'Acme ZX2700QF Column 6E.99202.001' });
      if (row) {
        await page.evaluate(([k, r]) => mhrBridgeApply(k, r), [p === 'OQC' ? 'shipment' : 'pending', row]);
        await page.waitForTimeout(300); await stdReady();
        const h = await st(() => QcApp.state.r.header);
        ok(h.partNo === row.part_no, p + ' 料號 ' + h.partNo);
        if (p !== 'OQC') ok(h.wo === row.order_no, p + ' 工單 ' + h.wo);
        if (row.shift && p !== 'OQC') ok(h.shift === (/白|日/.test(row.shift) ? '日班' : row.shift), p + ' MHR 班別 ' + row.shift + ' → ' + h.shift);
        if (row.customer) ok(h.customer === row.customer, p + ' 客戶 ' + h.customer);
        ok(!!(await page.evaluate(() => MHR_BRIDGE.link)), p + ' 已綁定 MHR');
        await shot('3_mhr_' + p);
      } else if (p === 'IQC') { await setF('header.partNo', 'S52.0991000.1BG01'); await stdReady(); ok((await st(() => QcApp.state.r.items.length)) === 35, 'IQC 料號帶出 35 項'); }
      const left = await fillAll();
      ok(left.length === 0, p + ' 還有未填：' + left.slice(0, 5));
      writes.length = 0;
      await submit();
      const s = await st(() => ({ st: QcApp.state.r.status, key: QcApp.state.recordKey, no: QcApp.state.r.header.archiveNo || QcApp.state.r.header.lotNo, lot: QcApp.state.r.header.lotNo, hash: QcApp.state.r.hash }));
      ok(s.st === 'submitted' && !!s.key && !!s.hash, p + ' 送出 ' + JSON.stringify(s));
      ok(new RegExp('-' + p + '-\\d{6}-\\d+').test(s.no || ''), p + ' 單號 ' + s.no);
      if (p === 'IQC') ok(/^\d{11}$/.test(s.lot || ''), 'IQC 批次管制編碼 ' + s.lot);
      keys[p] = s.key;
      const av = await auditView(s.key);
      ok(av.kept === 0 && (av.log > 0) === ADMIN && !av.shown && av.rows === 0 && av.sheets === 1, p + ' 填表區的稽核紀錄 ' + JSON.stringify(av));
      const rec = await page.evaluate((k) => { const r = getAllRecords().find((x) => x.key === k); return r && { o: r.overall, p: r.process, part: r.partno, d: r.date, ins: r.inspector, sh: r.data.header.shift, n: JSON.stringify(r.data).length }; }, s.key);
      ok(rec && rec.o === 'PASS' && rec.p === p && rec.part && rec.d && rec.ins === user && rec.sh, p + ' 查詢讀得到 ' + JSON.stringify(rec));
      if (!LIVE) {
        await page.waitForTimeout(200);
        const post = writes.filter((w) => w.m === 'POST' && /qms_fai_records/.test(w.u));
        ok(post.length === 1 && JSON.parse(post[0].b).process === p, p + ' 存進 qms_fai_records');
        ok(writes.some((w) => /qms_mhr_writeback/.test(w.u)) === !!row, p + ' MHR 回寫');
      }
      await shot('4_submitted_' + p);
    }

    console.log('• 從查詢重開 → 修改 → 覆蓋原單');
    for (const p of Object.keys(keys)) {
      await goProc(p === 'IQC' ? 'FQC' : 'IQC');
      await page.evaluate(() => switchTab('hist')); await page.waitForTimeout(200);
      if (p === 'IPQC1') await shot('5_history');
      await page.evaluate((k) => editRecord(k), keys[p]); await page.waitForTimeout(300);
      const s = await st(() => ({ p: QcApp.state.process, st: QcApp.state.r.status, ok: QcSha256(QcReport.canonical(QcApp.state.r)) === QcApp.state.r.hash }));
      ok(s.p === REP[p] && s.st === 'submitted', p + ' 重開 ' + JSON.stringify(s)); await fr().click('#reasonDlg button:not(#reasonOk)');
      ok(s.ok, p + ' 內容指紋一致');
      ok(!(await page.evaluate((k) => 'audit' in JSON.parse(localStorage.getItem(k)).header.sf, keys[p])), p + ' 本機那份不留稽核紀錄');
      const av = await auditView(keys[p]);
      ok(av.kept === 0 && av.shown === ADMIN && (av.log > 0) === ADMIN && av.rows === (ADMIN ? av.log + 1 : 0) && av.sheets === 1, p + ' 查詢打開的稽核紀錄 ' + JSON.stringify(av));
      if (SHOTS) { await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300); await shot('6_bottom_' + p); await page.evaluate(() => scrollTo(0, 0)); }
    }
    const last = Object.keys(keys).pop();
    writes.length = 0;
    await page.evaluate((k) => editRecord(k), keys[last]); await page.waitForTimeout(300); await fr().fill('#reasonTxt', '測試修改'); await fr().click('#reasonOk');
    await fr().waitForFunction(() => QcApp.state.r.status === 'amending');
    if (await fr().$('select[data-path="header.result"]')) await fr().selectOption('[data-path="header.result"]', 'reject'); else await fr().click('[data-path="header.result"] button[data-v="reject"]');
    await submit();
    const am = await page.evaluate((k) => { const r = getAllRecords().find((x) => x.key === k); return { o: r.overall, rev: r.data.header.sf.revision, n: getAllRecords().length }; }, keys[last]);
    ok(am.o === 'REJECT' && am.rev === 1, '修改後 ' + JSON.stringify(am));
    if (!LIVE) ok(writes.some((w) => w.m === 'PATCH') && !writes.some((w) => w.m === 'POST' && /qms_fai_records/.test(w.u)), '覆蓋原單，不另開新單');
    await page.evaluate(() => switchTab('hist')); await page.evaluate((k) => editRecord(k), keys[last]); await page.waitForTimeout(300);
    await fr().click('#reasonDlg button:not(#reasonOk)'); const av2 = await auditView(keys[last]), txt = await st(() => document.querySelector('#audit').textContent);
    ok(av2.kept === 0 && (av2.log > 3) === ADMIN && av2.shown === ADMIN && /測試修改/.test(txt) === ADMIN, '改過的單再打開 ' + JSON.stringify(av2));
    if (SHOTS) { await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(300); await shot('7_amended'); }
    console.log('• 系統管理員：檢驗標準管理');
    const actx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 }); await lookups(actx); const ap = await actx.newPage(); ap.on('pageerror', (e) => errors.push(String(e.stack || e))); ap.on('dialog', (d) => d.accept());
    await actx.route('**/rest/v1/**', (r) => (/GET|HEAD/.test(r.request().method()) ? r.continue() : r.fulfill({ status: 200, contentType: 'application/json', body: '[]' })));
    if (!LIVE) await actx.route('**/rest/v1/qms_sf_standards**', serveStd);
    const ashot = async (n) => { if (SHOTS) await ap.screenshot({ path: path.join(SHOTS, n + '.png') }); };
    await ap.goto(base); await ap.fill('#login-email-input', 'admin@id.syncmold.com.tw'); await ap.fill('#login-password-input', PW); await ap.click('#login-btn');
    await ap.waitForSelector('#qs-nav-std', { state: 'visible', timeout: 30000 }); await ap.waitForTimeout(4500);
    await ap.click('#qs-nav-std'); const sf = () => ap.frames().find((f) => /qc-report\/standards/.test(f.url()));
    await ap.waitForFunction(() => { const f = document.getElementById('std-frame'); return f && f.contentWindow.QcStdPage && f.contentWindow.QcStdPage.state.ready; }, null, { timeout: 20000 }); await ap.waitForTimeout(200);
    const row = await sf().innerText('tr[data-key="SAS.0991002.11GN|FQC"]'); ok(/工智聯/.test(row) && /V\d/.test(row), '清單 ' + row.replace(/\s+/g, ' ')); await ashot('7_std_list');
    for (const [l, w] of [['zh-CN', '检验标准管理'], ['vi', 'Quản lý tiêu chuẩn kiểm tra'], ['th', 'จัดการมาตรฐานการตรวจ'], ['zh-TW', '檢驗標準管理']]) { await ap.evaluate((x) => setLang(x), l); await ap.waitForTimeout(150); ok((await sf().innerText('#list h1')) === w && (await ap.innerText('#qs-nav-std')).trim() === w, '管理頁語言 ' + l); }
    await sf().click('tr[data-key="SAS.0991002.11GN|FQC"]'); await sf().waitForFunction(() => document.querySelectorAll('#items tr').length === 63); ok((await sf().locator('#vers .badge.on').count()) === 1 && (await sf().locator('#vers tr').count()) >= 4, '歷次版本，一版生效'); await ashot('7_std_versions');
    await sf().click('#btnBack'); await sf().click('#btnStd'); await ap.waitForSelector('#sf-impSave', { state: 'visible' }); await ashot('7_std_import'); await ap.click('#sf-impClose'); ok(!(await ap.isVisible('#std-bar')), '匯入畫面開關');
    await ap.setViewportSize({ width: 390, height: 844 }); await ap.waitForTimeout(200); ok(await sf().evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, '手機寬度不溢出'); await ashot('7_std_mobile');
    await ap.reload(); await ap.waitForFunction(() => document.getElementById('std-frame') && document.getElementById('tab-std').classList.contains('active') && document.getElementById('login-screen').style.display === 'none' && document.getElementById('std-frame').contentWindow.QcStdPage?.state.ready, null, { timeout: 30000 }).then(() => ok(true, ''), () => ok(false, '重新整理留在管理頁'));
    await actx.close();
    ok(errors.length === 0, 'console：' + errors.slice(0, 3).join(' | '));
  } catch (e) { fails++; console.log('  CRASH', e.stack); await shot('crash'); }
  await browser.close(); srv.close();
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks + (ADMIN ? '（管理員）' : '（一般帳號）') + (LIVE ? '（有寫入本機庫）' : '（寫入已攔截）'));
  process.exit(fails ? 1 : 0);
})();

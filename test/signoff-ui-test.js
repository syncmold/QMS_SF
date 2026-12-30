/*
 * 簽核（審核、核准、班長、生產確認）：填表時鎖住，送出後由本人登入在報告上按「簽核」。假登入、假資料，網路全部攔截，不連資料庫。
 * 也測誰能改已送出的報告：「修改」以上，或「輸入」改自己送出、還沒有人簽的。
 * 這裡只測畫面；誰能簽由資料庫把關，測試在 permission-db-test.js 的「簽核」。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] node test/signoff-ui-test.js
 */
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const RPT = require('../qc-report/lib/report.js'), TPL = require('../qc-report/lib/templates.js');
const ROOT = path.resolve(__dirname, '..'), HOST = 'http://qms.test/', SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }

// 一張檢驗員「測試品檢」送出的首件報告（資料庫 id 101）
const FILLER = '測試品檢', FORM = 'SH-FAI-261222-0001', STORED_AS = 'fai_record_IPQC1_P-1_x';
const packed = (() => { const r = RPT.newReport('FAI', null, { user: FILLER }); r.header.partNo = 'P-1'; r.header.inspector = FILLER; r.status = 'submitted'; r.submittedBy = FILLER; return RPT.pack(r); })();
const ROW = { id: 101, local_key: STORED_AS, form_no: FORM, site_code: 'SH', process: 'IPQC1', partno: 'P-1', partname: 'x', inspector: FILLER, overall: 'PASS', saved_at: '2026-12-22T01:00:00Z',
  header: { process: 'IPQC1', partno: 'P-1', partname: 'x', inspector: FILLER, date: '2026-12-22', sf: packed }, rows: [] };

async function open(browser, user, role, opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), errors = [], calls = [], signs = (opts.signs || []).slice(), writes = [];
  await ctx.route('**/*', (r) => {
    const q = r.request(), u = new URL(q.url()), json = (b, status) => r.fulfill({ status: status || 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/supabase\.co$/.test(u.host)) {
      const at = u.pathname.replace('/rest/v1/', '');
      if (q.method() !== 'GET' && /_records$/.test(at)) writes.push(q.method() + ' ' + at);
      if (at === 'qms_fai_records' && q.method() === 'GET') return json([Object.assign({}, ROW, { site_code: opts.recSite || 'SH' })].concat(opts.rows || []));
      if (at === 'qms_cpk_records' && q.method() === 'GET') return json(opts.cpk || []);
      if (at === 'qms_sf_signoffs') return json(signs.map((s, i) => Object.assign({ id: i + 1, record_id: 101 }, s)));
      if (at === 'qms_sf_report_editors') return json((opts.edited ? [{ record_id: 101 }] : []));
      if (at === 'rpc/qms_sf_sign') {
        const b = q.postDataJSON(); calls.push(b);
        if (opts.refuse) return json({ code: '42501', message: 'sf-sign:' + opts.refuse }, 400);
        const s = { slot: b.p_slot, signer_name: user, signed_at: '2026-12-22T03:00:00Z' }; signs.push(s);
        return json(Object.assign({ record_id: b.p_record }, s));
      }
      return json([]);
    }
    if (u.origin + '/' !== HOST) return r.abort();
    const p = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\//, '') || 'index.html');
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nf' });
    return r.fulfill({ path: p, contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await ctx.addInitScript((s) => {
    if (window !== window.top || sessionStorage.getItem('seeded')) return;
    const t = new Date().toISOString(); sessionStorage.setItem('seeded', '1');
    sessionStorage.setItem('qms_session', JSON.stringify({ userName: s.user, userKey: s.user, email: 'x@t', site: 'SH', role: s.role, sso: true, token: 'x', loginAt: t, firstLoginAt: t, ...s.more }));
    localStorage.setItem('qms_users', JSON.stringify({ SH: { [s.user]: { name: s.user, role: s.role } } }));
  }, { user, role, more: opts.session });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000); const said = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e))); page.on('dialog', (d) => { said.push(d.message()); d.accept(); });
  await page.goto(HOST); await page.waitForFunction(() => getComputedStyle(document.getElementById('main-page')).display !== 'none');
  await page.waitForFunction((k) => { try { return JSON.parse(localStorage.getItem(k)).dbId === 101; } catch (e) { return false; } }, STORED_AS);
  await page.waitForTimeout(400);
  const hist = async (filter) => {
    await page.evaluate((f) => { switchTabForce('hist'); document.getElementById('f-sign').value = f || ''; document.getElementById('f-site').value = ''; /* 有跨廠範圍的人一開始只列本廠 */ runHistQuery(); }, filter);
    return page.evaluate(() => [...document.querySelectorAll('#hist-tbody tr[id^="hr-"]')].map((tr) => ({ text: tr.textContent.replace(/\s+/g, ' '), sign: !!tr.querySelector('.rec-sign'), edit: getComputedStyle(tr.querySelector('.rec-load')).display !== 'none', del: getComputedStyle(tr.querySelector('.rec-del')).display !== 'none' })));
  };
  const frame = async () => { const h = await page.waitForSelector('#sf-frame', { state: 'attached' }); return h.contentFrame(); };
  // 從歷史查詢打開這張報告（「簽核」或沒有按鈕的人用 sfOpenRecord，和「✍ 簽核」同一條路）
  const openRec = async () => {
    // the list is drawn again when a cloud sync ends: a locator finds the button again
    const btn = page.locator('#hist-tbody .rec-sign');
    if (await btn.count()) await btn.first().click(); else await page.evaluate((k) => sfOpenRecord(k, JSON.parse(localStorage.getItem(k))), STORED_AS);
    const f = await frame(); await f.waitForFunction((k) => window.QcApp && QcApp.state.recordKey === k && document.querySelector('[data-sign]'), STORED_AS); return f;
  };
  const cells = (f) => f.evaluate(() => [...document.querySelectorAll('[data-sign]')].map((b) => { const td = b.closest('td'), r = td.getBoundingClientRect(), inp = b.parentNode.querySelector('input');
    return { k: b.dataset.sign, can: !b.classList.contains('off') && getComputedStyle(b).visibility === 'visible', value: inp.value, hint: inp.placeholder, readOnly: inp.readOnly, box: [r.x, r.y, r.width, r.height].map(Math.round).join(), btn: Math.round(b.getBoundingClientRect().width) }; }));
  return { ctx, page, errors, calls, said, signs, writes, hist, openRec, frame, cells, shot: (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, n + '.png'), fullPage: true }) };
}

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  try {
    console.log('• 兩邊的簽核格一致');
    {
      const x = await open(browser, FILLER, 'inspector');
      const host = await x.page.evaluate(() => SF_SIGN_SLOTS);
      for (const p of ['IQC', 'IPQC', 'FAI', 'FQC', 'OQC']) {
        const want = TPL.T[p].sign.filter((f) => f.sign).map((f) => f.k).sort().join();
        ok((host[p] || []).slice().sort().join() === want, p + ' 主程式的簽核格 ' + host[p] + '，報告是 ' + want);
      }

      console.log('• 檢驗員：自己的報告不能簽，填表時欄位鎖住');
      const rows = await x.hist();
      ok(rows.length === 1 && /待簽核 0\/2/.test(rows[0].text) && !rows[0].sign, '清單顯示待簽核 0/2、沒有簽核鈕：' + JSON.stringify(rows));
      ok((await x.hist('mine')).length === 0 && (await x.hist('wait')).length === 1 && (await x.hist('done')).length === 0, '篩選：待我簽核 0、待簽核 1、已簽核 0');
      let f = await x.openRec(), c = await x.cells(f);
      ok(c.length === 2 && c.every((s) => !s.can && s.readOnly && s.value === '' && s.hint === '待簽核'), '自己的報告兩格都不能簽：' + JSON.stringify(c));
      // 新報告：簽核格鎖住，說明送出後簽
      await f.evaluate(() => document.getElementById('btnNew') ? document.getElementById('btnNew').click() : QcApp.state);
      await f.waitForFunction(() => !QcApp.state.recordKey);
      c = await x.cells(f);
      ok(c.length === 2 && c.every((s) => !s.can && s.readOnly && s.hint === '送出後簽核'), '草稿的簽核格鎖住、寫「送出後簽核」：' + JSON.stringify(c));
      ok(await f.evaluate(() => { const i = document.querySelector('[data-path="header.reviewerDate"]'); return !!i && i.readOnly; }), '審核日期也鎖住');
      ok(!(await f.$('text=簽我的名字')), '沒有「簽我的名字」');
      ok(!x.calls.length && !x.errors.length, '沒有簽核請求、沒有頁面錯誤 ' + x.errors.slice(0, 2));
      await x.ctx.close();
    }

    console.log('• 「修改」：可以簽審核，簽了就不能再簽生產確認');
    {
      const x = await open(browser, '審核者', 'editor');
      let rows = await x.hist('mine');
      ok(rows.length === 1 && rows[0].sign, '待我簽核有這張、有簽核鈕');
      const f = await x.openRec(); let c = await x.cells(f);
      ok(c.map((s) => s.k + ':' + s.can).join() === 'reviewer:true,prodConfirm:true', '兩格都可以簽（還沒簽任何一格）：' + JSON.stringify(c));
      await x.shot('signoff-before');
      const before = c;
      await f.click('[data-sign="reviewer"]');
      await f.waitForFunction(() => QcApp.state.signs.reviewer);
      c = await x.cells(f);
      ok(x.said.length === 1 && /審核者/.test(x.said[0]) && /審核/.test(x.said[0]), '簽之前問一次，寫出名字和格子：' + x.said[0]);
      ok(x.calls.length === 1 && x.calls[0].p_record === 101 && x.calls[0].p_slot === 'reviewer', '送到資料庫的是報告 id 和格子：' + JSON.stringify(x.calls));
      ok(c[0].value === '審核者' && !c[0].can, '簽好：審核格是簽的人，按鈕收起');
      ok(!c[1].can && c[1].hint === '待簽核', '一人一格：生產確認不能再簽');
      ok(await f.evaluate(() => document.querySelector('[data-path="header.reviewerDate"]').value === '2026-12-22'), '審核日期是簽的那天');
      ok(c.every((s, i) => s.box === before[i].box && s.btn === before[i].btn), '簽之前、之後格子和按鈕位置大小不變：' + JSON.stringify([before, c]));
      ok(await x.page.evaluate(() => [...document.querySelectorAll('#sf-title .kv')].some((n) => n.textContent.replace(/\s/g, '') === '簽核1/2')), '上方顯示 簽核 1 / 2');
      ok(await f.evaluate(() => { const r = QcApp.state.r; return r.header.reviewer === '審核者' && r.status === 'submitted'; }), '匯出、PDF 用的報告內容有簽的人');
      await x.shot('signoff-after');
      // 每種語言：簽核鈕的位置一樣大，欄位不被擠掉
      const widths = [];
      for (const l of ['zh-CN', 'vi', 'th', 'zh-TW']) {
        await x.page.evaluate((l) => setLang(l), l); await x.page.waitForTimeout(150);
        const g = await (await x.frame()).evaluate(() => [...document.querySelectorAll('[data-sign]')].map((b) => { const i = b.parentNode.querySelector('input'); return Math.round(i.getBoundingClientRect().width) + '/' + (b.scrollWidth <= b.clientWidth + 1); }));
        widths.push(l + ':' + g); ok(g.every((s) => +s.split('/')[0] >= 60 && /true$/.test(s)), l + ' 簽核格的欄位夠寬、按鈕字沒被切：' + g);
      }
      rows = await x.hist();
      ok(/待簽核 1\/2/.test(rows[0].text) && !rows[0].sign, '清單變成待簽核 1/2、沒有簽核鈕：' + rows[0].text);
      ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
    }

    console.log('• 「查詢」帳號（生產端）：只能簽生產確認');
    {
      const x = await open(browser, '生產者', 'query', { signs: [{ slot: 'reviewer', signer_name: '審核者', signed_at: '2026-12-22T03:00:00Z' }] });
      const rows = await x.hist('mine');
      ok(rows.length === 1 && rows[0].sign, '待我簽核有這張');
      const f = await x.openRec(); let c = await x.cells(f);
      ok(c[0].value === '審核者' && !c[0].can && c[1].can, '審核已有人簽；生產確認可以簽：' + JSON.stringify(c));
      await f.press('[data-sign="prodConfirm"]', 'Enter');
      await f.waitForFunction(() => QcApp.state.signs.prodConfirm);
      c = await x.cells(f);
      ok(c[1].value === '生產者' && x.calls.length === 1 && x.calls[0].p_slot === 'prodConfirm', '用鍵盤也能簽');
      ok(/已簽核/.test((await x.hist())[0].text) && (await x.hist('done')).length === 1, '清單變成已簽核');
      ok(!(await f.evaluate(() => document.getElementById('btnSubmit') && !document.getElementById('btnSubmit').disabled)), '查詢帳號不能送出、改不了報告');
      ok(!x.errors.length, '頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
    }

    console.log('• 資料庫擋下時，照代碼說原因；改過報告的人沒有簽核鈕');
    {
      const x = await open(browser, '審核者', 'editor', { refuse: 'own-report' });
      const f = await x.openRec();
      await f.click('[data-sign="reviewer"]');
      await f.waitForFunction(() => /自己/.test(document.getElementById('toast').textContent));
      ok(!(await f.evaluate(() => QcApp.state.signs.reviewer)), '沒簽成就不顯示名字');
      await x.ctx.close();
      const y = await open(browser, '審核者', 'editor', { edited: true });
      const rows = await y.hist();
      ok(!rows[0].sign && (await y.hist('mine')).length === 0, '存過這張報告的人沒有簽核鈕');
      await y.ctx.close();
    }

    // 同廠五筆：自己送出的（101 沒人簽、102 有人簽）、同事送出的、原版表單、CPK
    const more = (id, no, inspector, sf) => Object.assign({}, ROW, { id, form_no: no, local_key: 'fai_record_' + no, inspector, header: Object.assign({}, ROW.header, { inspector, sf }) });
    const MATE = '同事', sfOf = (who) => Object.assign({}, packed, { header: Object.assign({}, packed.header, { inspector: who }) });
    const ROWS = [more(102, 'SH-FAI-261222-0002', FILLER, sfOf(FILLER)), more(103, 'SH-FAI-261222-0003', MATE, sfOf(MATE)), more(104, 'SH-FAI-261222-0004', FILLER, undefined)];
    const CPK = [{ id: 1, local_key: 'cpk_record_P-1_x', partno: 'P-1', partname: 'x', inspector: MATE, site_code: 'SH', date: '2026-12-22', points: [], saved_at: '2026-12-22T01:00:00Z', form_no: 'SH-CPK-261222-0001' }];
    const SIGNED = [{ record_id: 102, slot: 'reviewer', signer_name: '審核者', signed_at: '2026-12-22T03:00:00Z' }];
    const editable = (rows) => rows.filter((r) => r.edit).map((r) => /SH-(?:FAI|CPK)-261222-\d{4}/.exec(r.text)[0].replace('-261222-000', '')).sort().join();
    console.log('• 誰能改已送出的紀錄');
    for (const [role, want] of [['query', ''], ['inspector', 'SH-CPK1,SH-FAI1'], ['editor', 'SH-CPK1,SH-FAI1,SH-FAI2,SH-FAI3,SH-FAI4'], ['supervisor', 'SH-CPK1,SH-FAI1,SH-FAI2,SH-FAI3,SH-FAI4']]) {
      const x = await open(browser, FILLER, role, { rows: ROWS, cpk: CPK, signs: SIGNED }), p = x.page, rows = await x.hist();
      ok(rows.length === 5 && editable(rows) === want, role + ' 清單上能改的是 ' + want + '：' + rows.length + ' 筆 ' + editable(rows));
      ok(rows.every((r) => r.del === (role === 'supervisor')), role + ' 刪除鈕只有「刪除」以上有：' + rows.map((r) => r.del));
      // 展開明細的「帶入編輯」和清單一致
      const open5 = await p.evaluate(() => [...document.querySelectorAll('#hist-tbody tr[id^="hr-"]')].map((tr) => { tr.cells[0].click(); const d = document.querySelector('#hist-tbody .hist-detail'), v = d ? /帶入編輯/.test(d.textContent) + ':' + /唯讀/.test(d.textContent) : 'none'; tr.cells[0].click(); return v; }));
      ok(open5.length === 5 && open5.filter((v) => v === 'true:false').length === want.split(',').filter(Boolean).length && open5.every((v) => v !== 'true:true' && v !== 'false:false'), role + ' 明細和清單一致：' + open5);
      ok(await p.evaluate(() => ncrCanEdit({ site_code: 'SH' })) === (role !== 'query'), role + ' 不合格報告照舊：「輸入」以上能改');
      if (role === 'inspector') {
        await p.evaluate(() => editRecord('fai_record_SH-FAI-261222-0003'));
        ok(/還沒有人簽核/.test(await p.innerText('#no-perm-toast')) && await p.isVisible('#tab-hist'), '從主控台叫也打不開同事的報告，並說明原因');
        // 改到一半有人簽了：存的時候重讀簽核，不送出
        x.signs.push({ record_id: 101, slot: 'reviewer', signer_name: '審核者', signed_at: '2026-12-22T04:00:00Z' });
        const save = (k) => p.evaluate(([k, sf]) => QSF_HOST.save(sf, k).then(() => 'saved', (e) => e.userMessage || String(e)), [k, packed]);
        ok(/還沒有人簽核/.test(await save(STORED_AS)) && !x.writes.length, '改到一半有人簽了，存不進去：' + x.writes);
        x.signs.pop(); ok(await save(STORED_AS) === 'saved' && x.writes.includes('PATCH qms_fai_records'), '沒人簽的照常存 ' + x.writes);
        ok(await p.evaluate(() => { const o = getSession; const s = Object.assign({}, getSession(), { isSupplier: true, supplierCode: 'S1' }); window.getSession = () => s; const r = [qmsCanAmend('fai_record_a', { isRecord: true, site: 'S1', header: {} }), qmsCanAmend('fai_record_a', { isRecord: true, site: 'SH', header: {} })]; window.getSession = o; return r.join(); }) === 'true,false', '供應商的「輸入」照舊：能改自己公司的，不能改別家的');
      }
      ok(!x.errors.length, role + ' 頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
    }

    console.log('• 跨廠查詢範圍：只能看，不能簽也不能改；系統管理員可以簽');
    for (const [name, session, sign] of [['跨廠唯讀的「修改」', { viewSites: ['GT'] }, false], ['系統管理員', { viewSites: ['GT'], sysAdmin: true }, true]]) {
      const x = await open(browser, '審核者', 'editor', { session, recSite: 'GT' }), rows = await x.hist();
      ok(rows.length === 1 && rows[0].sign === sign && !rows[0].edit && !rows[0].del, name + '：看得到、' + (sign ? '有' : '沒有') + '簽核鈕、不能改：' + JSON.stringify(rows));
      ok((await x.hist('mine')).length === (sign ? 1 : 0), name + '：待我簽核');
      const c = await x.cells(await x.openRec()); ok(c.length === 2 && c.every((s) => s.can === sign), name + '：報告上的簽核鈕 ' + JSON.stringify(c.map((s) => s.can)));
      ok(!x.errors.length, name + ' 頁面錯誤 ' + x.errors.slice(0, 2)); await x.ctx.close();
    }
  } finally { await browser.close(); }
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks);
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

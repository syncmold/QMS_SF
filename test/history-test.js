/*
 * 歷史查詢：蘇州報告的明細（單邊規格、定性項目、標題、排序、表頭）。假登入、假資料，網路全部攔截，不連資料庫。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] node test/history-test.js
 */
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), HOST = 'http://qms.test/', SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
function eq(a, b, m) { ok(JSON.stringify(a) === JSON.stringify(b), m + '：' + JSON.stringify(a) + '，應為 ' + JSON.stringify(b)); }

// [序號, 名稱, 等級, 標準值, 上限, 下限, 讀數]
const QUANT = [['5.', '對稱', 'MA', 10, 10.2, 9.8, [10, 10.1, 9.9]], ['16.', '只有下限', 'MA', 0, null, 10, [12.5, 13.5]], ['17.', '只有下限不合格', 'MI', 0, null, 10, [12, 9]],
  ['18.', '只有上限', 'MI', 0, 0.5, null, [0.1, 0.3, 0.2, 0.4, 0.5]], ['19.', '只給範圍', 'MA', 0, 0.5, 0.2, [0.3]]];
const many = []; for (let i = 0; i < 40; i++) many.push([100 + i + '.', '尺寸' + i, 'MA', 10, 11, 9, [10]]);
function rec(proc, no, savedAt, result, quant, qualFail) {
  const items = [['1.', '外觀', '刮傷', '', 'MA', '目視', 'qual'], ['2.', '外觀', '變形', '', 'MI', '目視', 'qual']].concat(quant.map((q) => [q[0], '尺寸', q[1], 'mm', q[2], '卡尺', 'quant', q[3], q[4], q[5], 2]));
  return { isRecord: true, formNo: no, site: 'SH', process: proc, savedAt, header: { process: proc, partno: 'P-1', partname: 'x', date: '2026-12-17', inspector: 'a', supplier: 'ABC',
    sf: { header: { result }, items, qual: { '1.': { result: 'pass', codes: [] }, '2.': qualFail ? { result: 'fail', ngQty: 2, codes: [2], note: '重工' } : { result: 'pass', codes: [] } }, quant: {} } },
    rows: quant.map((q) => ({ fai: q[0], moi: q[1], type: 'FAI', nom: q[3], usl: q[4], lsl: q[5], pt: 0, mt: 0, s: q[6] })) };
}
const RECS = [rec('OQC', 'SH-OQC-261217-0001', '2026-12-17T01:00:00Z', 'pass', QUANT), rec('IQC', 'SH-IQC-261217-0002', '2026-12-17T03:00:00Z', 'reject', QUANT.concat(many), true),
  { isRecord: true, formNo: 'SH-IQC-261217-0001', site: 'SH', process: 'IQC', savedAt: '2026-12-17T02:00:00Z', header: { process: 'IQC', partno: 'OLD', partname: 'x', date: '2026-12-17', inspector: 'a', supplier: 'V' },
    rows: [{ fai: '1', moi: '分厘卡', type: 'FAI', nom: 10, usl: 11, lsl: 9, s: [10, 10.5] }, { fai: '2', moi: '分厘卡', type: 'FAI', nom: 10, usl: 11, lsl: 9, s: [12] }] }];

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }), errors = [];
    await ctx.route('**/*', (r) => {
      const u = new URL(r.request().url());
      if (/supabase\.co$/.test(u.host)) return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
      if (u.origin + '/' !== HOST) return r.abort();
      const p = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\//, '') || 'index.html');
      if (!p.startsWith(ROOT) || !fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nf' });
      return r.fulfill({ path: p, contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
    });
    await ctx.addInitScript((recs) => {
      if (window !== window.top) return;
      const t = new Date().toISOString();
      sessionStorage.setItem('qms_session', JSON.stringify({ userName: '測試品檢', userKey: 'w@t', email: 'w@t', site: 'SH', role: 'inspector', sso: true, token: 'x', loginAt: t, firstLoginAt: t }));
      recs.forEach((d) => localStorage.setItem('fai_record_' + d.formNo, JSON.stringify(d)));
    }, RECS);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(String(e.stack || e))); page.on('dialog', (d) => d.accept());
    // 雲端同步每次完成都會重畫清單、收起展開的明細，所以等請求全部結束（1 秒內沒有新的）才開始
    const wrote = []; page.on('request', (q) => { if (/\/qms_fai_records/.test(q.url()) && q.method() !== 'GET') wrote.push(q.method() + ' ' + new URL(q.url()).search); });
    let busy = 0, last = Date.now(); const cloud = (q) => /supabase\.co\//.test(q.url());
    page.on('request', (q) => { if (cloud(q)) { busy++; last = Date.now(); } });
    for (const e of ['requestfinished', 'requestfailed']) page.on(e, (q) => { if (cloud(q)) { busy--; last = Date.now(); } });
    await page.goto(HOST); await page.waitForFunction(() => SF.ready, null, { timeout: 30000 });
    for (const end = Date.now() + 60000; (busy > 0 || Date.now() - last < 1000) && Date.now() < end;) await page.waitForTimeout(100);
    await page.evaluate(() => { switchTabForce('hist'); runHistQuery(); }); await page.waitForTimeout(500);

    const order = () => page.evaluate(() => [...document.getElementById('hist-tbody').innerText.matchAll(/SH-[A-Z]+-\d+-\d+/g)].map((m) => m[0].slice(3)));
    eq(await order(), ['IQC-261217-0002', 'IQC-261217-0001', 'OQC-261217-0001'], '預設最新在上');
    await page.evaluate(() => document.querySelector('th[data-sort="formNo"]').click()); eq((await order())[0], 'OQC-261217-0001', '按表單編號：先降冪');
    await page.evaluate(() => document.querySelector('th[data-sort="formNo"]').click()); eq((await order())[0], 'IQC-261217-0001', '再按一次：升冪');
    await page.evaluate(() => document.querySelector('th[data-sort="savedAt"]').click());

    const detail = async (no) => { await page.evaluate((k) => toggleHistDetail(k), 'fai_record_' + no); await page.waitForTimeout(200);
      return page.evaluate(() => { const d = document.querySelector('.hist-detail-inner'); return { text: d.innerText, tables: [...d.querySelectorAll('table')].map((t) => [...t.rows].map((r) => [...r.cells].map((c) => c.innerText.trim()))),
        red: [...d.querySelectorAll('table:last-of-type td')].filter((c) => /253, 232, 232/.test(c.style.background)).map((c) => c.innerText) }; }); };
    const oqc = await detail('SH-OQC-261217-0001');
    ok(/客戶：ABC/.test(oqc.text) && !/供應商/.test(oqc.text), '出貨檢寫客戶');
    eq(oqc.tables.length, 2, '定性、定量兩張表');
    eq(oqc.tables[1][0], ['#', '檢驗項目', '缺陷等級', '標準值', 'USL', 'LSL', 'S1', 'S2', 'S3', 'S4', 'S5', 'Mean', '判定'], '定量表頭，讀數欄照最多的那一項');
    const row = (d, s) => d.tables[d.tables.length - 1].find((r) => r[0] === s), pick = (d, s) => { const r = row(d, s); return [r[2], r[3], r[r.length - 2], r[r.length - 1]]; };
    eq(pick(oqc, '5.'), ['MA', '10', '10.000', 'OK'], '對稱公差照舊');
    eq(pick(oqc, '16.'), ['MA', '≥10', '13.000', 'OK'], '只有下限，合格');
    eq(pick(oqc, '17.'), ['MI', '≥10', '10.500', 'Fail'], '只有下限，低於下限要不合格');
    eq(pick(oqc, '18.'), ['MI', '≤0.5', '0.300', 'OK'], '只有上限');
    eq(pick(oqc, '19.'), ['MA', '0.2~0.5', '0.300', 'OK'], '只給範圍的不寫 0');
    eq(oqc.red, ['9'], '超出單邊規格的讀數標紅');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'hist_oqc.png') });
    await page.evaluate(() => toggleHistDetail('fai_record_SH-OQC-261217-0001'));

    const iqc = await detail('SH-IQC-261217-0002');
    ok(/供應商：ABC/.test(iqc.text), '進料檢寫供應商');
    eq(iqc.tables[0][2], ['2.', '變形', 'MI', 'Fail', '2', iqc.tables[0][2][5], '重工'], '不合格的定性項目看得到'); ok(/^3\.\S+/.test(iqc.tables[0][2][5]), '不良代碼帶名稱 ' + iqc.tables[0][2][5]);
    const sticky = await page.evaluate(() => [...document.querySelectorAll('.hist-detail-inner th')].filter((t) => getComputedStyle(t).position !== 'static').length);
    eq(sticky, 0, '明細表頭不凍結，不會跟外層表頭疊在一起');
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'hist_iqc.png') });
    await page.evaluate(() => toggleHistDetail('fai_record_SH-IQC-261217-0002'));

    const old = await detail('SH-IQC-261217-0001');   // 原版表單：欄位與判定都不變
    eq(old.tables, [[['#', '儀器', 'Type', 'Nominal', 'USL', 'LSL', 'S1', 'S2', 'Mean', '判定'], ['1', '分厘卡', 'FAI', '10', '11', '9', '10', '10.5', '10.250', 'OK'], ['2', '分厘卡', 'FAI', '10', '11', '9', '12', '', '—', 'Fail']]], '原版表單的明細');

    const ex = await page.evaluate(() => { const rs = getAllRecords(), f = (n, i) => { const r = rs.find((x) => x.formNo === n); return buildExportDetailRow(r, r.data.rows[i], i, 2, true).slice(6); };
      return [f('SH-OQC-261217-0001', 1), f('SH-IQC-261217-0001', 0)]; });
    eq(ex[0], ['16.', '卡尺', '只有下限', '', '', '', '', '', 10, 12.5, 13.5, 13, '', '', '', 'OK', ''], '匯出：蘇州報告');
    eq(ex[1].slice(0, 5), ['1', '分厘卡', '', 'FAI', 10], '匯出：原版表單');
    // 三張單存的 overall 都是空的，和重算的不同：原版表單照舊回寫，蘇州報告不可以（寫了就被記成改過這張單，不能簽核）
    eq([...new Set(wrote)], ['PATCH ?form_no=eq.SH-IQC-261217-0001'], '只看清單，蘇州報告不寫回雲端');
    eq(errors, [], '頁面錯誤');
  } catch (e) { fails++; console.log('  CRASH', e.stack); }
  await browser.close();
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'PASSED ' + checks + '/' + checks + ' checks'); process.exit(fails ? 1 : 0);
})();

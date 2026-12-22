/*
 * 模擬蘇州實際填表：檢驗標準只從標準檔匯入（SIP、工智聯作業標準書），廠端做好的檢驗報告只當輸入。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [RESOURCE=<資料夾>] node qc-report/test/simulate-reports.js
 * 1. 標準檔和檢驗報告一起丟進匯入頁：報告全部拒收；存下來的標準逐欄等於標準檔（項目、順序、上下限、等級、量具）。
 * 2. 每份檢驗報告照著在填表頁輸入料號、數量、每項結果和讀數，再比對系統判的和原報告寫的。
 * 資料檔不進版控，找不到就跳過。
 */
'use strict';
const path = require('path'), fs = require('fs'), FR = require('./factory-report.js'), STD = require('../lib/standard.js');
const ROOT = path.resolve(__dirname, '..'), RES = process.env.RESOURCE || path.resolve(ROOT, '../Resource');
let fails = 0, checks = 0; const ok = (c, m) => { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } return c; };
const all = FR.files(RES).map((f) => ({ f, name: path.basename(f), rows: FR.rowsOf(f) }));
const reports = all.filter((x) => STD.isReport(x.rows)).map((x) => Object.assign(x, { rep: FR.parse(x.rows) }));
const exported = all.filter((x) => !STD.isReport(x.rows) && /作业标准书/.test(x.name) && !/Lift Hinge|_首末件/.test(x.name));   // the Column has newer files for patrol and first piece
const BYHAND = { 'Acme ZX2700QF Base 6E.99203.011(SKD)': 'SAS.0991002.12GN' };   // named differently in the part list: typed in, as the administrator would
if (!reports.length || !exported.length) { console.log('沒有資料檔，跳過\nPASSED 0/0'); process.exit(0); }
const TY = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript', '.json': 'application/json', '.wasm': 'application/wasm' };
(async () => {
  const { chromium } = require('playwright'), b = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {}), c = await b.newContext({ viewport: { width: 1500, height: 950 } }), B = 'http://localhost:9/';
  await c.route(B + '**', (r) => { const p = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname)); return fs.existsSync(p) ? r.fulfill({ path: p, contentType: TY[path.extname(p)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' }); });
  await c.addInitScript((lk) => { window.QC_LOOKUPS = lk; }, JSON.parse(fs.readFileSync(path.join(__dirname, 'lookups.fixture.json'), 'utf8')));   // master data comes with the test, the program has none
  const p = await c.newPage(), errs = []; p.on('pageerror', (e) => errs.push(String(e.stack))); p.on('dialog', (x) => x.accept());

  console.log(`• 匯入：${exported.length} 份標準書 + ${reports.length} 份檢驗報告一起選`);
  await p.goto(B + 'standards.html'); await p.waitForFunction(() => window.QcStdPage && QcStdPage.state.ready); await p.click('#btnStd');
  // the page skips a second file with the same name and size
  await p.setInputFiles('#impPick', exported.concat(reports).map((x) => x.f)); await p.waitForTimeout(300); await p.waitForFunction(() => !QcStdImport.state().busy, null, { timeout: 60000 });
  const st = await p.evaluate(() => QcStdImport.state().docs.map((d) => ({ file: d.file, state: d.state, type: d.type, doc: !!d.doc, nos: d.groups && d.groups[0].nos, prob: d.doc ? QcStdImport.problems(d) : [] })));
  const refused = st.filter((d) => d.state === 'refused'); ok(refused.length === new Set(reports.map((x) => x.name)).size && refused.every((d) => d.type === 'REC' && !d.doc), '檢驗報告全部拒收 ' + refused.length);
  ok((await p.locator('#impFiles').innerText()).includes('這是檢驗報告，不是檢驗標準，不匯入'), '畫面說明為什麼拒收');
  const good = st.filter((d) => d.state === 'ok'), hand = good.filter((d) => !d.nos); ok(good.length === exported.length && good.every((d) => !d.nos || !d.prob.length), '標準書讀得進來 ' + JSON.stringify(good.map((d) => [d.file, d.nos, d.prob])));
  ok(hand.map((d) => d.file.split(/ *_/)[0]).join() === Object.keys(BYHAND).join(), '料號由品名對到料號主檔，對不到的要手填 ' + hand.map((d) => d.file));
  for (const d of hand) { await p.locator('#impFiles tr', { hasText: d.file }).first().click(); await p.locator('input.partnos').first().fill(BYHAND[d.file.split(/ *_/)[0]]); await p.locator('input.partnos').first().dispatchEvent('change'); }
  await p.click('#impSave'); await p.waitForFunction((n) => QcStdImport.state().docs.filter((d) => d.state === 'saved').length === n, exported.length);
  const saved = await p.evaluate(() => QcStdStore.local().stdAll());
  ok(saved.length === exported.length && saved.every((r) => r.source_type === 'XLSX' && /作业标准书/.test(r.source_file)), '只存了標準書 ' + saved.map((r) => r.process).join());
  const brief = (i) => [i.group, i.name, i.unit, i.cls, i.method, i.kind, i.nominal ?? '', i.usl ?? '', i.lsl ?? ''].join('|');
  for (const x of exported) { const row = saved.find((r) => r.source_file === x.name), src = STD.parseRows(x.rows, {}); ok(row && row.items.map(brief).join('\n') === src.items.map(brief).join('\n'), x.name + ' 存的和標準檔逐項相同、順序相同'); }

  await p.goto(B + 'entry.html'); await p.waitForFunction(() => window.QcApp && QcApp.state.r);
  const put = async (k, v) => {   // as a person would: pick, press or type; a field the system fills is left alone
    const l = p.locator(`[data-path="${k}"]`).first(); if (v === '' || !(await l.count())) return;
    const tag = await l.evaluate((n) => n.tagName);
    if (tag === 'SELECT') await l.selectOption({ label: v }); else if (tag === 'SPAN') await l.locator('button', { hasText: v }).first().click(); else if (await l.isEditable()) { await l.fill(v); await l.dispatchEvent('change'); }
  };
  const table = [];
  for (const { name, rep } of reports) {
    console.log(`• ${name}（${rep.no}，${rep.verdict}）`);
    await p.click('#tabs button[data-proc="' + rep.process + '"]'); await p.evaluate(() => QcApp.newReport()); await put('header.partNo', rep.partNo); await p.waitForTimeout(80);
    const std = await p.evaluate(() => ({ src: QcApp.state.r.standardSource || '', items: QcApp.state.r.items.map((i) => ({ seq: i.seq, kind: i.kind, name: i.name, usl: i.usl ?? null, lsl: i.lsl ?? null, n: i.kind === 'quant' ? QcApp.state.r.quant[i.seq].values.length : 0 })), blocked: QcApp.state.issues.some((i) => i.msg === 'noStd') }));
    const line = { 報告: rep.no, 料號: rep.partNo, 項目: rep.items.length, 標準: std.items.length };
    table.push(line);
    if (!std.items.length) { ok(std.blocked, '沒有標準就不能送出'); line.系統 = '沒有標準檔，不能送出'; console.log('  沒有這個料號＋報告的標準檔 → 不能送出'); continue; }
    ok(!/檢驗報告|record/.test(std.src), '標準來源是標準檔：' + std.src);
    await put('header.wo', rep.wo); await put('header.line', rep.line); await put('header.vendor', rep.vendor); await put('header.timing', rep.timing);
    await put('header.' + (rep.process === 'IQC' ? 'deliveryQty' : 'inspQty'), rep.lot); await put('header.shortQty', rep.short);
    // the items of the report against the standard: same kind, name and limits
    const left = std.items.slice(), pairs = [], extra = [];
    rep.items.forEach((i) => { const n = left.findIndex((x) => FR.key(x) === FR.key(i)); if (n < 0) extra.push(i); else pairs.push([i, left.splice(n, 1)[0]]); });
    const say = (i) => i.name + (i.kind === 'quant' ? ` ${i.lsl}~${i.usl}` : '');
    const list = (l) => l.slice(0, 6).map(say).join('；') + (l.length > 6 ? ` …共 ${l.length} 項` : '');
    if (extra.length) console.log('  報告有、標準沒有：' + list(extra));
    if (left.length) console.log('  標準有、報告沒有：' + list(left));
    let blank = 0, over = 0, typed = 0;
    for (const [i, it] of pairs) {
      if (i.kind === 'qual') {   // a check of the form itself, or a line of the item list; pressing the same answer twice would clear it
        if (await p.evaluate((q) => (QcApp.state.r.qual[q] || {}).result, it.seq) !== i.result) await p.locator(`.seg[data-item~="${it.seq}"] button.${i.result === 'pass' ? 'p' : 'f'}, .seg[data-path="qual.${it.seq}.result"] button.${i.result === 'pass' ? 'p' : 'f'}`).first().click();
        typed++; continue;
      }
      if (i.values.length < it.n) blank += it.n - i.values.length; if (i.values.length > it.n) over += i.values.length - it.n;
      for (let k = 0; k < it.n; k++) { const v = i.values[Math.min(k, i.values.length - 1)]; if (v === undefined) continue; const q = `input.qv[data-path="quant.${it.seq}.values.${k}"]`; await p.locator(q).first().fill(v); await p.locator(q).first().dispatchEvent('change'); typed++; }
    }
    const out = await p.evaluate(() => { const r = QcApp.state.r, o = {}; r.items.forEach((i) => { o[i.seq] = QcReport.itemResult(r, i); }); const s = r.sampling.plan; return { o, d: r.decision, def: r.defects, plan: s && JSON.parse(JSON.stringify(s)), lot: r.sampling.lot }; });
    const diff = pairs.filter(([i, it]) => out.o[it.seq] !== i.result);
    diff.forEach(([i, it]) => console.log(`  判定不同：${say(i)} 讀數 ${i.values.join(', ')} 原報告 ${i.result} 系統 ${out.o[it.seq]}`));
    const cls = (c) => (out.plan ? out.plan.classes[c].ac + '/' + out.plan.classes[c].re : '');
    Object.assign(line, { 對到: pairs.length, 判定不同: diff.length, 原判: rep.verdict, 系統: out.d || '未完成', 不合格項: pairs.filter(([i]) => i.result === 'fail').length, 讀數格: `少 ${blank} 多 ${over}`, 原抽樣: rep.plan.n ? `${rep.plan.n}｜${rep.plan.MA}｜${rep.plan.MI}` : '', 系統抽樣: out.plan ? `${out.plan.n}｜${cls('MA')}｜${cls('MI')}` : '' });
    ok(!diff.length, '每項判定和原報告相同');
    if (extra.length || left.length) { ok(out.d !== 'accept', '和標準對不上的報告不會被判合格'); continue; }
    ok(out.d === (rep.verdict === '合格' ? 'accept' : 'reject'), `整批判定 ${out.d}，原報告 ${rep.verdict}`);
    // what the report does not hold (5S marks, customer, notes of a failed item …) gets a plain answer, then it is submitted
    const rest = await p.evaluate(() => {
      const r = QcApp.state.r, T = QcTemplates.T[r.process], first = QcApp.state.issues.map((x) => x.path), set = (k, v) => QcReport.change(r, k, v, 'SIM', '');
      QcApp.state.issues.slice().forEach((x) => {
        const a = x.path.split('.');
        if (x.msg === 'typoWarn') { const m = r.quant[a[1]]; (m.typoOk = m.typoOk || {})[a[3]] = m.values[a[3]]; } else if (a[0] === 'qual') { set('qual.' + a[1] + '.codes', [0]); set('qual.' + a[1] + '.ngQty', '1'); } else if (a[2] === 'note') set(x.path, 'SIM');
        else if (a[0] === 'header') { const f = T.header.find((h) => h.k === a[1]); set(x.path, f.t === 'int' ? '1' : f.t === 'enum' ? QcTemplates.optValue(f.opts, 0) : f.t === 'date' ? QcReport.today() : 'SIM'); } else if (a[0] === 'blocks') { const k = T.blocks.find((b) => b.k === a[1]).kind, w = T.blocks.find((b) => b.k === a[1]).rows; const row = Array.isArray(w) ? w.find((y) => y.k === a[2]) || {} : {}; set(x.path, k === 'score' ? 3 : k === 'yesno' || k === 'yesno-desc' || row.yesno ? (k === 'yesno-desc' ? 'no' : 'yes') : 'ok'); }
      });
      QcApp.render(); return { first, left: QcApp.state.issues.map((x) => x.path + ' ' + x.msg) };
    });
    await p.click('#btnSubmit'); await p.waitForFunction(() => !QcApp.state.saving);
    const end = await p.evaluate(() => ({ st: QcApp.state.r.status, hash: !!QcApp.state.r.hash, src: QcApp.state.r.standardSource })); line.送出 = end.st;
    ok(end.st === 'submitted' && end.hash, '送出 ' + rest.left.slice(0, 5).join('；')); line.另外補填 = [...new Set(rest.first.map((x) => x.split('.').slice(0, 2).join('.').replace(/^(qual|quant)\..*/, '$1 的不良說明')))].join('、');
  }
  console.table(table);
  ok(errs.length === 0, 'console ' + errs.slice(0, 2).join(' | '));
  await b.close();
})().then(() => { console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0); }, (e) => { console.log('CRASH ' + e.stack); process.exit(1); });

/*
 * Headless self-test for qc-report/entry.html.
 *
 *   NODE_PATH=<dir with playwright> [BROWSER=chrome|msedge] node test/entry-test.js
 *   exceljs comes from vendor/.
 *
 * - Serves the folder through a Playwright route (no web server needed) and
 *   maps the jsdelivr CDN scripts to the local exceljs / xlsx packages.
 * - Every process tab x 4 languages, switching back and forth: no raw i18n key
 *   on screen, language picker always shows native names, no console errors.
 * - Fills a full FQC and IQC report through the UI, checks the auto fields,
 *   Z1.4 sampling, live pass/fail colouring, typo guard, validation, submit
 *   (lock + SHA-256), amend (reason required, revision +1) and the audit log.
 * - Exports filled and empty xlsx and checks the alignment rule:
 *   numbers are numeric cells aligned right, text is aligned left.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const ExcelJS = require(path.join(ROOT, 'vendor/exceljs.min.js'));
const BASE = 'http://qc.test/';
const LANGS = ['tw', 'cn', 'vi', 'th'];
const NATIVE = ['繁體中文', '简体中文', 'Tiếng Việt', 'ไทย'];
// identifiers (customer / vendor codes) are text even when they look numeric
// the program ships no master data: the test brings its own, as window.QC_LOOKUPS
const LK = JSON.parse(fs.readFileSync(path.join(__dirname, 'lookups.fixture.json'), 'utf8'));
const IDS = new Set([].concat(Object.values(LK.workOrders).map((w) => w.custCode), Object.values(LK.vendors).map((v) => v.code || v)).filter(Boolean).map(String));
const PROCS = ['IQC', 'IPQC', 'FAI', 'FQC', 'OQC'];
// the program ships no standards: the test brings its own, stored the way an import stores them
const STDS = fs.readFileSync(path.join(__dirname, 'standards.fixture.json'), 'utf8');
const PART = { IQC: 'S51.0991000.18G02', IPQC: 'SAS.0991002.11GN', FAI: 'SAS.0991002.11GN', FQC: 'SAS.0991002.13GN', OQC: 'SAS.0991002.12GN' };

let fails = 0, checks = 0;
function ok(cond, msg) { checks++; if (!cond) { fails++; console.log('  FAIL ' + msg); } }
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.mjs': 'application/javascript', '.wasm': 'application/wasm' };

async function setup(browser) {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 900 } });
  await ctx.route(BASE + '**', (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\//, '') || 'entry.html';
    const p = path.join(ROOT, rel);
    if (!path.resolve(p).startsWith(ROOT) || !fs.existsSync(p)) return route.fulfill({ status: 404, body: 'nf' });
    return route.fulfill({ path: p, contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await ctx.addInitScript((lk) => { window.QC_LOOKUPS = lk; }, LK);
  await ctx.addInitScript((stds) => {   // clearing the browser in a test keeps the standards, they are not part of a draft
    const clear = Storage.prototype.clear, put = () => localStorage.setItem('qc.standards', stds);
    Storage.prototype.clear = function () { clear.call(this); put(); }; put();
  }, STDS);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('dialog', (d) => d.dismiss());
  await page.goto(BASE + 'entry.html');
  await page.waitForFunction(() => window.QcApp && window.QcApp.state.r);
  return { ctx, page, errors };
}

async function setLang(page, l) { await page.selectOption('#langSel', l); await page.waitForTimeout(30); }
async function tab(page, p) { await page.click('#tabs button[data-proc="' + p + '"]'); await page.waitForTimeout(30); await withPart(page); }
/* an empty report gets the part number that has a standard */
async function withPart(page) {
  await page.evaluate((P) => { const r = QcApp.state.r; if (r.status === 'draft' && !r.header.partNo) { r.header.partNo = P[r.process]; QcApp.recheckStandard(); } }, PART);
  await page.waitForFunction(() => !QcApp.state.stdLoading);
}
async function fresh(page) { await page.evaluate(() => { localStorage.clear(); QcApp.newReport(); }); await withPart(page); }

/* raw i18n keys look like camelCase identifiers; data never does */
async function rawKeys(page) {
  return page.evaluate(() => {
    const S = QcI18n.S, out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n; while ((n = walk.nextNode())) { const s = n.nodeValue.trim(); if (s && S[s] === undefined && /^[a-z][a-zA-Z0-9]*[A-Z_][a-zA-Z0-9_]*$/.test(s)) out.push(s); if (s && S[s] !== undefined) out.push(s); }
    document.querySelectorAll('[placeholder],[title]').forEach((e) => { ['placeholder', 'title'].forEach((a) => { const v = e.getAttribute(a); if (v && S[v] !== undefined) out.push(a + ':' + v); }); });
    return out;
  });
}

async function testLanguages(page, errors) {
  console.log('• 5 tabs x 4 languages, back and forth');
  const seq = ['tw', 'cn', 'vi', 'th', 'cn', 'tw', 'th', 'vi', 'tw'];
  for (const p of PROCS) {
    await tab(page, p);
    for (const l of seq) {
      await setLang(page, l);
      const keys = await rawKeys(page);
      ok(keys.length === 0, p + '/' + l + ' raw keys: ' + keys.slice(0, 5).join(','));
      const opts = await page.$$eval('#langSel option', (o) => o.map((x) => x.textContent));
      ok(JSON.stringify(opts) === JSON.stringify(NATIVE), 'language names not native: ' + opts);
      const title = await page.textContent('#repTitle');
      ok(title && title.trim().length > 2, p + '/' + l + ' empty title');
      const emptyI18n = await page.$$eval('[data-i18n]', (n) => n.filter((x) => !x.textContent.trim()).map((x) => x.getAttribute('data-i18n')));
      ok(emptyI18n.length === 0, p + '/' + l + ' empty labels ' + emptyI18n);
    }
  }
  ok(errors.length === 0, 'console errors: ' + errors.slice(0, 3).join(' | '));
  await setLang(page, 'tw');
}

/* Fill whatever validation still reports, the way a user would. */
async function fillAll(page, quantValue) {
  for (let guard = 0; guard < 400; guard++) {
    const iss = await page.evaluate(() => { QcApp.refresh(); return QcApp.state.issues.map((x) => x.path + '|' + x.msg); });
    if (!iss.length) return [];
    const [p, msg] = iss[0].split('|');
    const sel = '[data-path="' + p.replace(/^quant\.(\d+)\.(\d+)$/, 'quant.$1.values.$2') + '"]';
    if (/^qual\./.test(p)) { await page.click('#allPass'); continue; }
    const node = await page.$(sel);
    if (!node) return iss; // nothing on screen to fix
    const tag = await node.evaluate((n) => n.tagName + ':' + (n.type || '') + ':' + n.className);
    if (tag.startsWith('SELECT')) {
      const v = await node.evaluate((n) => (n.options[1] || {}).value);
      await node.selectOption(v);
    } else if (tag.startsWith('SPAN')) {
      await node.$('button').then((b) => b.click());
    } else if (tag.includes(':date')) {
      await node.fill(new Date(Date.now() - 864e5).toISOString().slice(0, 10)); await node.dispatchEvent('change');
    } else if (/\.values\./.test(sel)) {
      const seq = Number(p.split('.')[1]);
      const v = await page.evaluate((s) => { const it = QcApp.state.r.items.find((x) => x.seq === s); if (it.lsl != null && it.usl != null) return +((it.lsl + it.usl) / 2).toFixed(it.decimals); return it.lsl != null ? it.lsl : it.usl != null ? it.usl : it.nominal; }, seq);
      await node.fill(String(quantValue != null ? quantValue : v)); await node.press('Enter');
    } else if (tag.includes('num')) {
      await node.fill(/short/.test(p) ? '0' : /ecn/.test(p) ? '1' : '500'); await node.dispatchEvent('change');
    } else {
      await node.fill('T-' + p.split('.').pop()); await node.dispatchEvent('change');
    }
  }
  return ['guard', ...(await page.evaluate(() => QcApp.state.issues.slice(0, 5).map((x) => x.path + '|' + x.msg)))];
}

const press = (page, p, v) => page.click('[data-path="' + p + '"] button[data-v="' + v + '"]');
async function readExport(page, click) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(click)]);
  const file = await dl.path();
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(fs.readFileSync(file));
  return { wb, name: dl.suggestedFilename() };
}
function alignCheck(wb, label) {
  const ws = wb.worksheets[0]; let nums = 0, txt = 0, bad = [];
  // the numbers over the readings (1 2 3 …) are headings: text, left (2026-12-18)
  const heads = (row) => {   // merged cells repeat their value: 1 1 1 2 2 2 3 3 3
    // a heading that spans rows (標準值) shows up here too: only the numbers count, and they must run 1 2 3 … (again from 1 on the right half)
    const v = []; row.eachCell((c) => { if (typeof c.value === 'string' && /^\d+$/.test(c.value) && v[v.length - 1] !== c.value) v.push(c.value); });
    let any = false; row.eachCell((c) => { if (typeof c.value === 'number') any = true; });
    return !any && v.length > 1 && v[0] === '1' && v.every((x, i) => i === 0 || +x === +v[i - 1] + 1 || x === '1');
  };
  ws.eachRow((row, r) => { const head = heads(row); row.eachCell((c) => {
    const v = c.value; if (v == null || v === '') return;
    if (r <= 2) return; // the two centred title rows
    const h = (c.alignment || {}).horizontal;
    if (typeof v === 'number') { nums++; if (h !== 'right') bad.push(c.address + '=' + v + ' ' + h); }
    else if (typeof v === 'string') {
      txt++; if (h !== 'left') bad.push(c.address + '="' + v.slice(0, 12) + '" ' + h);
      if (!head && /^-?\d+(\.\d+)?$/.test(v.trim()) && !IDS.has(v.trim())) bad.push(c.address + ' number stored as text "' + v + '"');
    }
  }); });
  ok(bad.length === 0, label + ' alignment: ' + bad.slice(0, 6).join('; '));
  ok(txt > 20, label + ' too little text (' + txt + ')');
  return { nums, txt };
}

/* Text left, numbers right, on the page itself: headings always left. */
async function pageAlign(page, label) {
  const bad = await page.evaluate(() => {
    const out = [], num = /^[-+]?[\d.,\s\/·%—-]*$/, vis = (n) => n.getClientRects().length > 0;
    const right = (n) => /right|end/.test(getComputedStyle(n).textAlign);
    document.querySelectorAll('th').forEach((n) => { if (vis(n) && n.textContent.trim() && !/left|start/.test(getComputedStyle(n).textAlign)) out.push('th ' + n.textContent); });
    document.querySelectorAll('#sheet *, #extra *, #more *, #quant *, #qual *, #audit *').forEach((n) => {
      if (!vis(n)) return;
      if (n.matches('input')) { const v = n.value || n.placeholder; if (v && n.type === 'text' && (num.test(v) && n.value ? n.classList.contains('num') && !right(n) : right(n))) out.push('input ' + n.dataset.path + ' ' + v); return; }
      const own = [...n.childNodes].filter((x) => x.nodeType === 3).map((x) => x.data).join('').trim();
      if (own && !num.test(own) && right(n)) out.push(n.tagName + ' ' + own.slice(0, 20));
    });
    return out;
  });
  ok(bad.length === 0, label + ' page alignment: ' + bad.slice(0, 6).join('; '));
}

async function testFQC(page) {
  console.log('• FQC: fill, judge, submit, amend, export');
  await page.evaluate(() => localStorage.clear());
  await tab(page, 'FQC');
  const r0 = await page.evaluate(() => QcApp.state.r.header);
  ok(r0.partNo === 'SAS.0991002.13GN', 'FQC part: ' + r0.partNo);
  ok(/Riser/.test(r0.desc || ''), 'desc auto-filled from part');
  // work order -> customer/model
  await page.fill('[data-path="header.wo"]', 'NB2601010003D'); await page.dispatchEvent('[data-path="header.wo"]', 'change');
  const h1 = await page.evaluate(() => QcApp.state.r.header);
  ok(/示例客户/.test(h1.customer || ''), 'customer from work order: ' + h1.customer);
  ok(h1.model === 'ZX2700QF', 'model from work order');
  ok(await page.$eval('[data-path="header.customer"]', (n) => n.readOnly && getComputedStyle(n).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(n.closest('td')).backgroundColor === 'rgba(0, 0, 0, 0)'), 'auto field white + readonly');
  // the cell stays white, the text changes colour when somebody fills it in; what the system put there first stays black
  const bgOf = (s) => page.$eval(s, (n) => { const c = getComputedStyle(n); return c.backgroundColor + ' ' + c.color; }), WHITE = 'rgb(255, 255, 255) rgb(15, 23, 42)', DONE = 'rgb(255, 255, 255) rgb(10, 63, 214)';
  ok(await bgOf('[data-path="header.wo"]') === DONE && await bgOf('[data-path="header.inspQty"]') === WHITE, 'a field changes colour when it is filled in');
  ok(await page.evaluate(() => [...document.querySelectorAll('#sheet input.done, #sheet select.done')].every((n) => /^header\.(wo|partNo)$/.test(n.dataset.path))), 'system values and empty fields have no colour');
  // quantity -> sample size
  await page.fill('[data-path="header.inspQty"]', '1200'); await page.dispatchEvent('[data-path="header.inspQty"]', 'change');
  await page.fill('[data-path="header.shortQty"]', '0'); await page.dispatchEvent('[data-path="header.shortQty"]', 'change');
  ok((await page.textContent('#nShow')).trim() === '125', 'lot 1200 level II, MA 0.4 -> J arrows to K, n 125, got ' + await page.textContent('#nShow'));
  ok((await page.evaluate(() => QcApp.state.r.header.actualQty)) === 1200, 'actualQty = inspQty - short');
  // non-number guard
  await page.fill('[data-path="header.shortQty"]', 'abc'); await page.dispatchEvent('[data-path="header.shortQty"]', 'change');
  ok((await page.evaluate(() => QcApp.state.r.header.shortQty)) === '0', 'non-number rejected');
  // short > qty guard
  await page.fill('[data-path="header.shortQty"]', '5000'); await page.dispatchEvent('[data-path="header.shortQty"]', 'change');
  ok(await page.evaluate(() => { QcApp.refresh(); return QcApp.state.issues.some((x) => x.msg === 'shortTooBig'); }), 'short > qty flagged');
  await page.fill('[data-path="header.shortQty"]', '0'); await page.dispatchEvent('[data-path="header.shortQty"]', 'change');

  // live quant colouring: first quant item with both limits
  const it = await page.evaluate(() => QcApp.state.r.items.find((x) => x.kind === 'quant' && x.usl != null && x.lsl != null && x.usl > x.lsl));
  const c0 = '[data-path="quant.' + it.seq + '.values.0"]', c1 = '[data-path="quant.' + it.seq + '.values.1"]';
  await page.fill(c0, String(+((it.usl + it.lsl) / 2).toFixed(it.decimals))); await page.press(c0, 'Enter');
  ok(await page.$eval(c0, (n) => n.classList.contains('pass')), 'in-spec value green');
  ok(await page.evaluate(() => document.activeElement.getAttribute('data-path')) === c1.slice(12, -2), 'Enter moves to next cell');
  const over = +(it.usl + (it.usl - it.lsl) * 0.2).toFixed(it.decimals);
  await page.fill(c1, String(over)); await page.press(c1, 'Enter');
  ok(await page.$eval(c1, (n) => n.classList.contains('fail')), 'out-of-spec value red');
  // typo guard (far outside spec) -> yellow, blocks submit until confirmed
  const far = +(it.usl + (it.usl - it.lsl) * 50).toFixed(it.decimals);
  const c2 = '[data-path="quant.' + it.seq + '.values.2"]';
  await page.fill(c2, String(far)); await page.press(c2, 'Enter');
  ok(await page.$eval(c2, (n) => n.classList.contains('typo')), 'typo value yellow');
  ok(await page.evaluate(() => { QcApp.refresh(); return QcApp.state.issues.some((x) => x.msg === 'typoWarn'); }), 'typo blocks submit');
  await page.fill(c2, String(+((it.usl + it.lsl) / 2).toFixed(it.decimals))); await page.press(c2, 'Enter');
  // no pencil beside an item (2026-12-22): the row for its remark and pictures opens by itself when it fails
  ok(await page.evaluate((s) => ![...document.querySelectorAll('#sheet button')].some((b) => b.textContent === '✎') && !!document.querySelector('#quant tr[data-seq="' + s + '"] [data-photo]'), it.seq), 'no pencil beside items, a failed one opens its remark and pictures');
  // failing item needs a note
  ok(await page.evaluate((s) => QcApp.state.issues.some((x) => x.path === 'quant.' + s + '.note' && x.msg === 'needNote'), it.seq), 'fail needs note');
  await page.fill('[data-path="quant.' + it.seq + '.note"]', '重測 OK 前記錄'); await page.dispatchEvent('[data-path="quant.' + it.seq + '.note"]', 'change');

  // submit too early -> blocked + jump to missing
  await page.click('#btnSubmit');
  ok((await page.evaluate(() => QcApp.state.r.status)) !== 'submitted', 'cannot submit incomplete');
  ok((await page.$$('.issue')).length > 0, 'missing fields highlighted');

  // qual: one fail needs code + qty
  const q = await page.evaluate(() => QcApp.state.r.items.find((x) => x.kind === 'qual').seq);
  await page.click('[data-path="qual.' + q + '.result"] button.f');
  ok(await page.evaluate((s) => { QcApp.refresh(); return QcApp.state.issues.some((x) => x.path === 'qual.' + s && x.msg === 'needCode'); }, q), 'qual fail needs code');
  await page.fill('[data-path="qual.' + q + '.ngQty"]', '2'); await page.dispatchEvent('[data-path="qual.' + q + '.ngQty"]', 'change');
  await page.check('[data-path="qual.' + q + '.codes"] input >> nth=2');

  const left = await fillAll(page);
  ok(left.length === 0, 'FQC fill left issues: ' + left.slice(0, 5));
  const st = await page.evaluate(() => { const r = QcApp.state.r; return { d: r.decision, n: r.sampling.plan && r.sampling.plan.n, def: r.defects, res: r.header.result, rej: r.header.rejectQty }; });
  console.log('  decision', JSON.stringify(st));
  ok(st.d === 'reject' || st.d === 'accept', 'decision computed');
  ok((await page.$$('#decision .badge')).length === 1, 'decision badge shown');

  // export filled (draft) and check alignment
  const e1 = await readExport(page, '#btnExport');
  const a1 = alignCheck(e1.wb, 'FQC filled');
  ok(a1.nums > 100, 'FQC filled has numeric cells (' + a1.nums + ')');
  // values are numbers in the right place
  const ws = e1.wb.worksheets[0]; let found = false;
  ws.eachRow((row) => row.eachCell((c) => { if (c.value === over) found = true; }));
  ok(found, 'entered value ' + over + ' exported as number');
  // exports are plain white since 2026-12-16
  let red = false; ws.eachRow((row) => row.eachCell((c) => { if (c.fill && c.fill.fgColor && /FFC7CE|E2F0D9|FCE4D6/i.test(c.fill.fgColor.argb || '')) red = true; }));
  ok(!red, 'export cells stay white');

  // submit -> lock + hash
  await page.click('#btnSubmit');
  await page.waitForFunction(() => QcApp.state.r.hash);
  const s1 = await page.evaluate(() => ({ st: QcApp.state.r.status, h: QcApp.state.r.hash, rev: QcApp.state.r.revision }));
  ok(s1.st === 'submitted' && /^[0-9a-f]{64}$/.test(s1.h), 'submitted with sha256');
  ok(await page.$eval('#form', (f) => f.disabled), 'form locked after submit');
  ok(!(await page.isHidden('#btnAmend')), 'amend button visible');
  // canonical hash reproducible
  const h2 = await page.evaluate(() => QcSha256(QcReport.canonical(QcApp.state.r)));
  ok(h2 === s1.h, 'hash reproducible from canonical JSON');
  // direct change without reason is refused
  ok(await page.evaluate(() => { try { QcReport.change(QcApp.state.r, 'header.inNo', 'X', 'x', ''); return false; } catch (e) { return /reason/.test(e.message); } }), 'change after submit needs reason');

  // amend: empty reason does nothing
  await page.click('#btnAmend'); await page.click('#reasonOk'); await page.waitForTimeout(100);
  ok(await page.$eval('#reasonDlg', (d) => d.open), 'dialog stays open without reason');
  ok((await page.evaluate(() => QcApp.state.r.status)) === 'submitted', 'amend without reason refused');
  await page.fill('#reasonTxt', '客戶要求補入庫單號'); await page.click('#reasonOk');
  await page.waitForFunction(() => QcApp.state.r.status === 'amending', null, { timeout: 3000 }).catch(() => {});
  ok((await page.evaluate(() => QcApp.state.r.status)) === 'amending', 'amending after reason');
  ok(!(await page.$eval('#form', (f) => f.disabled)), 'form unlocked for amend');
  await page.fill('[data-path="header.inNo"]', 'IN-0001'); await page.dispatchEvent('[data-path="header.inNo"]', 'change');
  await page.click('#btnSubmit');
  await page.waitForFunction(() => QcApp.state.r.status === 'submitted' && QcApp.state.r.hash);
  const s2 = await page.evaluate(() => { const r = QcApp.state.r; const a = r.audit.find((x) => x.path === 'header.inNo'); return { rev: r.revision, h: r.hash, a }; });
  ok(s2.rev === s1.rev + 1, 'revision +1 after amend');
  ok(s2.h !== s1.h, 'hash changed after amend');
  ok(s2.a && s2.a.reason === '客戶要求補入庫單號' && s2.a.val === 'IN-0001', 'audit has reason for amended field');
  ok(await page.evaluate(() => QcApp.state.r.audit.length > 50 && document.querySelector('#secAudit').hidden && !document.querySelector('#audit').textContent), 'audit log kept, not on the form');

  // export submitted in each language -> alignment, one sheet
  for (const l of LANGS) {
    await setLang(page, l);
    const e = await readExport(page, '#btnExport');
    alignCheck(e.wb, 'FQC ' + l);
    ok(e.wb.worksheets.length === 1, l + ' the paper form and nothing else: ' + e.wb.worksheets.map((w) => w.name));
    const at = await page.evaluate(() => QcReport.localTime(new Date(2026, 0, 2, 3, 4, 5).toISOString())); ok(at === '2026-01-02 03:04:05', 'logged times are local: ' + at);
    ok(e.name.endsWith('_r' + s2.rev + '.xlsx'), 'file name has revision: ' + e.name);
  }
  await setLang(page, 'tw');
  // locked report survives reload
  await page.reload(); await page.waitForFunction(() => window.QcApp && QcApp.state.r);
  await tab(page, 'FQC');
  ok((await page.evaluate(() => QcApp.state.r.status)) === 'submitted', 'draft/submitted state persisted');
}

async function testIQC(page) {
  console.log('• IQC: receive qty, sampling, fill, export');
  await tab(page, 'IQC');
  await page.fill('[data-path="header.vendor"]', Object.keys(LK.vendors)[0]); await page.dispatchEvent('[data-path="header.vendor"]', 'change');
  ok(!!(await page.evaluate(() => QcApp.state.r.header.vendorCode)), 'vendor code auto');
  await page.fill('[data-path="header.deliveryQty"]', '520'); await page.dispatchEvent('[data-path="header.deliveryQty"]', 'change');
  await page.fill('[data-path="header.shortQty"]', '20'); await page.dispatchEvent('[data-path="header.shortQty"]', 'change');
  ok((await page.inputValue('[data-path="header.receivedQty"]')) === '500', 'receivedQty 500');
  ok((await page.textContent('#nShow')).trim() === '80', 'lot 500 -> H, MI 0.65 arrows to J, n 80, got ' + await page.textContent('#nShow'));
  ok((await page.textContent('#acMI')).trim() === '1' && (await page.textContent('#reMI')).trim() === '2', 'H / MI 0.65 -> 1/2');
  // AQL change re-plans
  await page.selectOption('[data-path="sampling.aql.MA"]', '1');
  ok((await page.textContent('#acMA')).trim() === '1', 'H / MA 1.0 -> Ac 1, got ' + await page.textContent('#acMA'));
  // future date guard
  const fut = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  await page.fill('[data-path="header.arrivalDate"]', fut); await page.dispatchEvent('[data-path="header.arrivalDate"]', 'change');
  ok(await page.evaluate(() => { QcApp.refresh(); return QcApp.state.issues.some((x) => x.msg === 'futureDate'); }), 'future date flagged');
  await page.fill('[data-path="header.arrivalDate"]', ''); await page.dispatchEvent('[data-path="header.arrivalDate"]', 'change');
  // RoHS report number is optional: the exported reports leave it empty
  ok(await page.evaluate(() => { QcApp.refresh(); return !QcApp.state.issues.some((x) => /rohs/.test(x.path)); }), 'RoHS accepts an empty report no');
  // checks 1-18 of the paper form: the ones the standard has follow that item, the others are 不適用 until picked
  ok((await page.inputValue('[data-path="header.arrivalDate"]')) !== undefined && await page.evaluate(() => QcReport.newReport('IQC') && QcReport.compute(QcReport.newReport('IQC')).header.arrivalDate === QcReport.today()), 'arrival date preset');
  const chk = () => page.evaluate(() => { QcApp.refresh(); const r = QcApp.state.r, c = r.blocks.check; return { c, auto: Object.keys(r.auto).filter((k) => /^check/.test(k) && r.auto[k] === 1).length, na: Object.keys(c).filter((k) => c[k] === 'na').length }; });
  const k0 = await chk(); ok(k0.auto >= 10 && k0.auto + k0.na === 15 && k0.c.c1 === '' && k0.c.c14 === 'na', 'checks linked ' + JSON.stringify(k0));
  const bur = await page.evaluate(() => QcApp.state.r.items.find((x) => x.kind === 'qual' && /^毛[邊边]$/.test(x.name)).seq);
  await press(page, 'blocks.check.c1', 'ng'); ok((await chk()).c.c1 === 'ng' && await page.evaluate((s) => QcApp.state.r.qual[s].result === 'fail' && !!document.querySelector('#qual tr[data-seq="' + s + '"] .codes'), bur), 'check NG = the item failed, its codes open below');
  await press(page, 'blocks.check.c1', 'ok'); ok((await chk()).c.c1 === 'ok', 'passed item -> check OK');
  await page.click('[data-path="blocks.check.c14"] button.p'); ok((await chk()).c.c14 === 'ok', '不適用 can be changed');
  ok(await page.evaluate(() => QcTemplates.OPTS.iqcResult.map((x) => x.tw).join() === '合格,特採,全檢,退貨' && QcTemplates.OPTS.fqcResult.map((x) => x.tw).join() === '合格,批退,特採'), 'verdicts as on paper');
  // 不良數 comes off the received quantity, the sampling lot stays
  await page.fill('[data-path="header.ngQty"]', '125'); await page.dispatchEvent('[data-path="header.ngQty"]', 'change');
  ok((await page.inputValue('[data-path="header.receivedQty"]')) === '375', 'received = delivery - short - ng');
  ok((await page.textContent('#nShow')).trim() === '80', 'sampling lot not changed by ng qty');
  await page.fill('[data-path="header.ngQty"]', ''); await page.dispatchEvent('[data-path="header.ngQty"]', 'change');
  const left = await fillAll(page);
  ok(left.length === 0, 'IQC fill left issues: ' + left.slice(0, 5));
  ok((await page.evaluate(() => QcApp.state.r.decision)) === 'accept', 'IQC all in spec -> accept');
  const e = await readExport(page, '#btnExport');
  alignCheck(e.wb, 'IQC filled');
  // balloon numbers run 1 2 3 … on paper, whatever order the standard file lists them in; other items keep their place (2026-12-18)
  const order = await page.evaluate(() => {
    const q = (seq, name, unit) => ({ seq, kind: 'quant', name, group: '尺寸檢驗', unit: unit || 'mm', nominal: 1, usl: 2, lsl: 0 });
    const r = Object.assign(QcReport.newReport('IQC'), { items: [q(1, '12.'), q(2, '4.'), q(3, '孔徑'), q(4, '1.'), q(5, '10.')], quant: {} });
    return [].concat(...QcForm.rows(r, 'paper')).filter((c) => c.t === 'spec').map((c) => c.it.name);
  });
  // drawn row by row: left column 1. 4. 孔徑, right column 10. 12.
  ok(order.join(' ') === '1. 10. 4. 12. 孔徑', 'IQC paper balloon order: ' + order.join(' '));
  // paper: items of the standard with no box on paper stand in 補充欄位 (page and last Excel sheet), not in 定性 (2026-12-18)
  const loose = await page.evaluate(() => {
    const r = QcApp.state.r, want = r.items.filter((it) => it.kind === 'qual' && !QcForm.holds(r, it)).map((it) => String(it.seq));
    const seqs = (sel) => [...document.querySelectorAll(sel + ' tr[data-seq]')].map((tr) => tr.dataset.seq);
    return { want, more: seqs('#more'), qual: seqs('#qual'), shown: !document.querySelector('#secMore').hidden };
  });
  ok(loose.want.length > 0 && loose.shown && loose.more.join() === loose.want.join(), 'IQC 補充欄位 lists the items with no box: ' + loose.more + ' / ' + loose.want);
  ok(!loose.qual.some((x) => loose.want.includes(x)), 'IQC 定性 does not repeat them');
  ok(e.wb.worksheets.length === 1, 'IQC export is the paper form only: ' + e.wb.worksheets.map((w) => w.name));
  // the balloon numbers run 1, 2, 3 on the exported form
  const detail = await page.evaluate(async () => {
    const q = (seq, name) => ({ seq, kind: 'quant', name, group: '尺寸檢驗', unit: 'mm', nominal: 1, usl: 2, lsl: 0 });
    const r = Object.assign(QcReport.newReport('IQC'), { items: [q(1, '12.'), q(2, '4.'), q(3, '孔徑'), q(4, '1.')] });
    r.quant = {}; r.items.forEach((it) => (r.quant[it.seq] = { values: ['', '', ''] }));
    const ws = QcExport.build(ExcelJS, r, { lang: 'tw' }).worksheets[0], left = [], right = [];
    ws.eachRow((row) => row.eachCell((c) => { const m = c.master === c && /^(12\.|4\.|孔徑|1\.) +1±1mm$/.exec(c.value); if (m) (c.col === 1 ? left : right).push(m[1]); }));
    return { paper: left.concat(right).join(' ') };
  });
  ok(detail.paper === '1. 4. 孔徑 12.', 'exported form balloon order: ' + detail.paper);
  await page.click('#btnSubmit'); await page.waitForFunction(() => QcApp.state.r.hash);
  ok(true, 'IQC submitted');
}

async function testOthers(page) {
  console.log('• IPQC / FAI / OQC fill + empty exports');
  for (const p of ['IPQC', 'FAI', 'OQC']) {
    await tab(page, p);
    if (p === 'OQC') { await page.fill('[data-path="header.inspQty"]', '300'); await page.dispatchEvent('[data-path="header.inspQty"]', 'change'); }
    const left = await fillAll(page);
    ok(left.length === 0, p + ' fill left issues: ' + left.slice(0, 5));
    if (p === 'IPQC') {
      const g = await page.evaluate(() => [QcApp.state.r.blocks.fiveSTotal, QcApp.state.r.blocks.fiveSGrade]);
      ok(g[0] === 0 && g[1] === 'A3', '5S all 0 -> A3, got ' + g);
      for (let i = 1; i <= 10; i++) await page.click('[data-path="blocks.fiveS.s' + i + '"] button >> nth=4');
      const g2 = await page.evaluate(() => [QcApp.state.r.blocks.fiveSTotal, QcApp.state.r.blocks.fiveSGrade]);
      ok(g2[0] === 40 && g2[1] === 'A1', '5S all 4 -> 40 A1, got ' + g2);
    }
    const e = await readExport(page, '#btnExport'); alignCheck(e.wb, p + ' filled'); await pageAlign(page, p + ' filled');
  }
  for (const p of PROCS) {
    await tab(page, p);
    for (const l of ['tw', 'th']) {
      await setLang(page, l); await pageAlign(page, p + ' ' + l);
      const e = await readExport(page, '#btnExport');
      alignCheck(e.wb, p + ' empty ' + l);
      const ws = e.wb.worksheets[0]; let colour = 0;
      ws.eachRow((row) => row.eachCell((c) => { const a = c.fill && c.fill.fgColor && c.fill.fgColor.argb; if (/^FF(E2F0D9|FCE4D6)$/.test(a || '')) colour++; }));
      ok(colour === 0, p + ' empty cells stay white');
    }
  }
  await setLang(page, 'tw');
}

/* 首/末件「綜合判定結果」 has to be given (2026-12-30): marked, refused without it, asked for last, also in a report sent before. */
async function testVerdict(page) {
  console.log('• first / last piece: the overall verdict is required');
  const V = 'header.finalJudge', open = () => page.evaluate(() => { QcApp.refresh(); return QcApp.state.issues.map((x) => x.path + '|' + x.msg); });
  const mark = () => page.evaluate(() => { const td = document.querySelector('#sheet [data-path="header.finalJudge"]').closest('td').previousElementSibling;
    return [td.classList.contains('req'), getComputedStyle(td, '::after').content, td.textContent].join(); });
  await tab(page, 'FAI'); await fresh(page);
  const want = { tw: '綜合判定結果', cn: '综合判定结果', vi: 'Đánh giá tổng hợp', th: 'ผลตัดสินรวม' };
  for (const l of LANGS) { await setLang(page, l); ok(await mark() === 'true," *",' + want[l], l + ' verdict is marked as required: ' + await mark()); }
  await setLang(page, 'tw');
  const all = await open(); ok(all.length > 5 && all.indexOf(V + '|missing') === all.length - 1, 'empty report: the verdict is asked for once, after everything else ' + all.indexOf(V + '|missing') + ' of ' + all.length);
  ok((await fillAll(page)).length === 0, 'filled'); ok(await page.evaluate(() => QcApp.state.r.header.finalJudge) === 'ok' && await page.$eval('#prog', (n) => n.value) === 100, 'all filled in = 100 %');
  await press(page, V, 'ok');   // a second click takes it back
  ok((await open()).join() === V + '|missing' && await page.$eval('#prog', (n) => n.value) < 100, 'taken back: the only one missing ' + await open());
  const refused = () => page.evaluate(() => { const n = document.querySelector('#sheet [data-path="header.finalJudge"]'), b = n.getBoundingClientRect(); return [n.classList.contains('issue'), document.querySelectorAll('.issue').length, b.top >= 0 && b.bottom <= innerHeight, document.querySelector('#toast').textContent === QcI18n.t('cannotSubmit', 'tw')].join(); });
  await page.evaluate(() => scrollTo(0, 0)); await page.click('#btnSubmit');
  ok(await page.evaluate(() => QcApp.state.r.status) === 'draft' && await refused() === 'true,1,true,true', 'refused, goes to the verdict ' + await refused());
  // a reading that looks like a slip and an NG that needs 異常處理 (below the verdict on the paper) come before it too
  const seq = await page.evaluate(() => QcApp.state.r.items.find((x) => x.kind === 'quant' && x.lsl != null && x.usl != null).seq), Q = '[data-path="quant.' + seq + '.values.0"]', was = await page.inputValue(Q);
  await page.fill(Q, '99999'); await page.dispatchEvent(Q, 'change'); const slip = await open();
  ok(slip.some((x) => /typoWarn/.test(x)) && slip.some((x) => /^blocks\.abn\.action/.test(x)) && slip[slip.length - 1] === V + '|missing', 'after a slip and 異常處理 too: ' + slip.join());
  await page.fill(Q, was); await page.dispatchEvent(Q, 'change'); ok((await open()).join() === V + '|missing', 'back to the verdict only ' + await open());
  await press(page, V, 'ng'); await page.click('#btnSubmit'); await page.waitForFunction(() => QcApp.state.r.hash);
  ok(await page.evaluate(() => QcApp.state.r.status + QcApp.state.r.header.finalJudge) === 'submittedng', '不合格 is an answer too');
  // sent before this rule, without a verdict: still opens, and a change of it asks for the verdict
  await page.evaluate(() => { const r = QcApp.state.r; delete r.header.finalJudge; delete r.touched.finalJudge; QcApp.render(); });
  const bar = () => page.evaluate(() => { QcApp.refresh(); return document.querySelector('#prog').value + '|' + /尚未填寫/.test(document.querySelector('#progTxt').textContent); });
  ok(await bar() === '100|false', 'the one who opens it to sign is not told that something is missing ' + await bar());
  await page.click('#btnAmend'); await page.fill('#reasonTxt', '補判定'); await page.click('#reasonOk'); await page.waitForFunction(() => QcApp.state.r.status === 'amending');
  await page.click('#btnSubmit'); ok(await page.evaluate(() => QcApp.state.r.status) === 'amending' && (await open()).join() === V + '|missing', 'an older report: the change is refused without the verdict ' + await open());
  await press(page, V, 'ok'); await page.click('#btnSubmit'); await page.waitForFunction(() => QcApp.state.r.status === 'submitted' && QcApp.state.r.hash);
  ok(await page.evaluate(() => { const a = QcApp.state.r.audit.filter((x) => x.path === 'header.finalJudge').pop(); return QcApp.state.r.revision === 1 && a.val === 'ok' && a.reason === '補判定'; }), 'and is logged with its reason');
  // another part: the readings go, and the verdict on them too
  await fresh(page); ok((await fillAll(page)).length === 0, 'filled again');
  page.removeAllListeners('dialog'); page.once('dialog', (d) => d.accept());
  for (const pn of ['NO-SUCH', PART.FAI]) { await page.fill('[data-path="header.partNo"]', pn); await page.dispatchEvent('[data-path="header.partNo"]', 'change'); await page.waitForFunction((n) => !QcApp.state.stdLoading && QcApp.state.r.items.length === n, pn === PART.FAI ? 62 : 0); }
  page.on('dialog', (d) => d.dismiss());
  ok(await page.evaluate(() => { const r = QcApp.state.r; return !QcReport.hasReadings(r) && r.header.finalJudge === '' && !document.querySelector('[data-path="header.finalJudge"] [aria-pressed="true"]') && !!r.header.timing; }), 'another part: verdict cleared with the readings, the heading stays');
  ok((await open()).pop() === V + '|missing', 'and is asked for again');
  // the other four have no such box
  ok(await page.evaluate(() => QcTemplates.PROCESSES.filter((p) => QcReport.validate(QcReport.newReport(p)).some((x) => x.path === 'header.finalJudge')).join()) === 'FAI', 'only on this report');
  await page.evaluate(() => localStorage.clear());
}

/* Heading left, entry right: on the page and in the Excel file, the two with the same cells. */
async function testPaper(page) {
  console.log('• paper form: heading left of its entry, page = Excel = PDF');
  for (const p of PROCS) {
    await tab(page, p);
    const g = await page.evaluate(() => {
      const bad = [], r = QcApp.state.r, rows = QcForm.rows(r), seen = {};
      const box = (n) => n.getBoundingClientRect(), lab = {};
      rows.forEach((row) => row.forEach((c) => { if (c.t === 'lab' && c.of) lab[c.of] = 1; (c.refs || []).forEach((x) => { seen[x] = (seen[x] || 0) + 1; }); }));
      // every entry has something left of it in the same row, or continues the entry left of it
      document.querySelectorAll('#sheet td.val').forEach((td) => {
        const t = box(td), left = [...document.querySelectorAll('#sheet td')].some((x) => { const b = box(x); return x !== td && Math.abs(b.right - t.left) < 3 && b.top <= t.top + 2 && b.bottom >= t.bottom - 2 || x !== td && Math.abs(b.right - t.left) < 3 && b.top >= t.top - 2 && b.bottom <= t.bottom + 2; });
        if (!left && t.left > box(document.querySelector('#sheet')).left + 5) bad.push(td.innerHTML.slice(0, 60));
      });
      document.querySelectorAll('.grid .fld').forEach((n) => { const a = box(n.children[0]), b = box(n.children[1]); if (a.width && a.right > b.left + 1) bad.push('above: ' + n.textContent); });
      // no row of the grid is too short or too long
      const occ = []; rows.forEach((row, i) => { let c = 0; row.forEach((x) => { occ[i] = occ[i] || []; while (occ[i][c]) c++; for (let a = 0; a < x.h; a++) { occ[i + a] = occ[i + a] || []; for (let b = 0; b < x.w; b++) { if (occ[i + a][c + b]) bad.push('overlap row ' + i); occ[i + a][c + b] = 1; } } c += x.w; }); });
      occ.forEach((o, i) => { if (o.length !== QcForm.COLS || Object.keys(o).length !== QcForm.COLS || i >= rows.length) bad.push('row ' + i + ' width ' + o.length); });
      const T = QcTemplates.T[r.process], all = T.header.concat(T.sign).map((f) => f.k), off = T.extra || [];
      all.forEach((k) => { if ((seen[k] || 0) + off.filter((x) => x === k).length !== 1) bad.push('field ' + k + ' ' + seen[k]); });
      const reads = [].concat(...rows.map((x) => x.filter((c) => c.t === 'read'))).length, want = r.items.filter((x) => x.kind === 'quant').reduce((n, x) => n + r.quant[x.seq].values.length, 0);
      if (reads !== want || document.querySelectorAll('#sheet input.qv').length !== want) bad.push('readings ' + reads + '/' + want);
      const ws = QcExport.build(ExcelJS, r, { lang: 'tw' }).worksheets[0], labs = [].concat(...rows).filter((c) => c.t === 'lab').map((c) => c.l.tw), text = [];
      ws.eachRow((row) => row.eachCell((c) => { if (c.master === c && typeof c.value === 'string') text.push(c.value); }));
      labs.forEach((x) => { if (text.indexOf(x) < 0) bad.push('not in Excel: ' + x); });
      QcApp.printSheet(); const pdf = document.querySelector('#printSheet').textContent; labs.forEach((x) => { if (pdf.indexOf(x) < 0) bad.push('not in PDF: ' + x); });
      return { bad, o: ws.pageSetup.orientation, n: labs.length };
    });
    // what was checked stands on the form itself, so on every print-out too
    const who = await page.evaluate(() => [{}].map(() => {
      const r = JSON.parse(JSON.stringify(QcApp.state.r)), want = ['partNo', 'wo'].filter((k) => QcTemplates.T[r.process].header.some((f) => f.k === k)); want.forEach((k) => { r.header[k] = 'T-' + k; });
      const all = []; QcExport.build(ExcelJS, r, { lang: 'tw' }).worksheets[0].eachRow((row) => row.eachCell((c) => all.push(String(c.value))));
      return want.length + want.filter((k) => !all.some((x) => x.indexOf('T-' + k) >= 0)).join();
    }).join());
    ok(who === (p === 'IQC' ? '1' : '2'), p + ' part number and order on sheet 1: ' + who);
    // the system's form is not the controlled paper document: its number stays off the form and the files
    const doc = await page.evaluate(() => [{}].map(() => { let n = 0; QcExport.build(ExcelJS, QcApp.state.r, { lang: 'tw' }).worksheets.forEach((w) => w.eachRow((row) => row.eachCell((c) => { if (/SFQR-|生效日期/.test(String(c.value))) n++; }))); return n; }).join() + '|' + /SFQR-|生效日期/.test(document.body.innerText));
    ok(doc === '0|false', p + ' no document number on form or export: ' + doc);
    // the frame starts at the first line on every report
    const open = await page.evaluate(() => [...document.querySelector('#sheet tr').children].filter((td) => ['Top', 'Left', 'Right', 'Bottom'].some((s) => /rgba\(.*, 0\)|transparent/.test(getComputedStyle(td)['border' + s + 'Color']) || parseFloat(getComputedStyle(td)['border' + s + 'Width']) < 0.4)).length);
    ok(open === 0, p + ' first line is framed: ' + open);
    ok(g.bad.length === 0 && g.o === 'portrait' && g.n > 10, p + ' ' + g.bad.slice(0, 4).join(' ; ') + ' ' + g.o + ' ' + g.n);
    // paper has 品名/料號 in one box only to save room: never two fields under one heading
    if (p === 'FQC' || p === 'OQC') {
      const two = await page.evaluate(() => { const row = QcForm.rows(QcApp.state.r).filter((x) => x.some((c) => (c.refs || []).indexOf('partNo') >= 0))[0]; return row.map((c) => c.t === 'lab' ? c.l.tw + (c.req ? '*' : '') : c.refs.join('+')).join(); });
      ok(two === '客戶名稱,customer,品名,desc,料號*,partNo,工單號碼' + (p === 'FQC' ? '*' : '') + ',wo', p + ' name and part number apart: ' + two);
    }
  }
}

/* PDF and Ctrl+P: a short report is one page, as on paper; a long one is not cut inside a cell or right under a heading. */
async function testPages(page) {
  console.log('• pages: one page where it fits, no cut cell, no heading left behind');
  for (const p of PROCS) {
    await tab(page, p);
    const bad = await page.evaluate(() => {
      const out = [], keep = QcApp.state.r, H = Math.floor((297 - 16) * 96 / 25.4), W = Math.floor((210 - 16) * 96 / 25.4), box = document.querySelector('#printSheet');
      const item = (seq, kind) => (kind === 'qual' ? { seq, kind, name: '外觀 ' + seq, group: '外觀檢驗' } : { seq, kind, name: ['GAP', '尺寸', '推力'][seq % 3], group: seq % 3 === 2 ? '功能檢驗' : '尺寸檢驗', unit: seq % 3 === 2 ? 'kgf' : 'mm', nominal: 1, usl: 2, lsl: 0 });
      let one = 0, more = 0;
      for (let n = 0; n <= 320; n += n < 160 ? 4 : 16) {
        const r = QcReport.newReport(keep.process); r.items = []; r.quant = {}; r.qual = {};
        for (let k = 1; k <= n; k++) { const it = item(k, k % 4 === 0 ? 'qual' : 'quant'); r.items.push(it); if (it.kind === 'qual') r.qual[k] = { result: 'pass', codes: [] }; else r.quant[k] = { values: ['1', '1', '1'] }; }
        QcApp.state.r = r; QcApp.printSheet();
        box.style.cssText = 'display:block;position:absolute;left:0;top:0;width:' + W + 'px';
        const tb = box.firstChild, rows = [...tb.rows], top = tb.getBoundingClientRect().top, y = rows.map((t) => t.getBoundingClientRect().top - top).concat(tb.getBoundingClientRect().height);
        const cuts = rows.map((t, i) => (t.classList.contains('newpage') ? i : 0)).filter(Boolean), at = [0, ...cuts, rows.length];
        if (cuts.length) more++; else one++;
        for (let i = 1; i < at.length; i++) if (y[at[i]] - y[at[i - 1]] > H + 1) out.push(n + ' items: page ' + i + ' too long');
        cuts.forEach((c) => {
          const td = []; rows.forEach((t, i) => [...t.cells].forEach((d) => { if (i < c && i + d.rowSpan >= c) td.push([d, i + d.rowSpan]); }));
          if (td.every((x) => x[0].hasAttribute('data-head'))) out.push(n + ' items: heading left behind: ' + td.map((x) => x[0].textContent).join());
          td.filter((x) => x[1] > c && x[0].textContent).forEach((x) => { const g = document.createRange(); g.selectNodeContents(x[0]); const b = g.getBoundingClientRect(); if (b.top - top < y[c] - 1 && b.bottom - top > y[c] + 1) out.push(n + ' items: cut through ' + x[0].textContent); });
        });
        box.style.cssText = '';
      }
      QcApp.state.r = keep; box.innerHTML = '';
      return { out, one, more };
    });
    ok(!bad.out.length && bad.one > 0 && bad.more > 0, p + ' ' + bad.one + ' on one page, ' + bad.more + ' on more; ' + bad.out.length + ': ' + bad.out.slice(0, 4).join(' ; '));
  }
}

/* The fields every exported report has, what the system fills, and what stays manual. */
async function testFields(page) {
  console.log('• shift, presets, sources, verdict, pack / unpack');
  ok(await page.evaluate(() => ['07:59:夜班', '08:00:日班', '19:59:日班', '20:00:夜班', '02:00:夜班'].every((x) => {
    const [h, m, s] = x.split(':'); return QcReport.shiftOf(new Date(2026, 0, 5, +h, +m)) === s; })), 'shift by clock');
  ok(await page.evaluate(() => QcReport.normShift('白班') === '日班' && QcReport.normShift('夜班') === '夜班' && QcReport.normShift('??') === ''), 'MHR shift text');
  // 不良數 counts pieces: piece 3 out on two MA items is one bad piece; a failed visual item adds its own count;
  // a class never passes its sample size, 不良率 never passes 100 % (2026-12-18)
  const byPiece = await page.evaluate(() => {
    const mk = (seq, cls, kind) => ({ seq, cls, kind, name: 'x' + seq, nominal: 10, usl: 10.1, lsl: 9.9, samples: 3 });
    const r = { items: [mk(1, 'MA', 'quant'), mk(2, 'MA', 'quant'), mk(3, 'MI', 'qual')], qual: { 3: { result: 'fail', ngQty: '4' } },
      quant: { 1: { values: ['10', '10', '10.5'] }, 2: { values: ['10.5', '10', '10.5'] } }, sampling: { ng: {}, plan: { n: 5, classes: { MA: { n: 5 }, MI: { n: 5 } } } } };
    const a = QcReport.defectsByClass(r);
    r.qual[3].ngQty = '50'; const b = QcReport.defectsByClass(r);
    return [a.MA, a.MI, b.MI];
  });
  ok(byPiece.join() === '2,4,5', 'defects by piece, capped at the sample: ' + byPiece);
  for (const p of PROCS) {
    await tab(page, p); await fresh(page);
    const v = await page.inputValue('[data-path="header.shift"]');
    ok(v === await page.evaluate(() => QcReport.shiftOf(new Date())), p + ' shift preset ' + v);
    for (const l of LANGS) { await setLang(page, l); ok((await page.inputValue('[data-path="header.shift"]')) === v, p + ' shift kept in ' + l); }
    await setLang(page, 'tw');
    ok(!!(await page.inputValue('[data-path="header.inspector"]')), p + ' inspector = user');
  }
  // MHR row: shift wins over the clock, customer locks, changing the order number releases it
  await tab(page, 'FAI');
  await page.evaluate(() => QcApp.applyMhr('pending', { pid: 'P1', part_no: 'SAS.0991002.11GN', part_name: 'X', order_no: 'W1', line: 'BB08', shift: '夜班', customer: 'CUST', model: 'M1' }, { kind: 'pending', key: 'P1', label: 'P1' }));
  let s = await page.evaluate(() => ({ h: QcApp.state.r.header, part: QcApp.state.r.part, n: QcApp.state.r.items.length }));
  ok(s.h.shift === '夜班' && s.h.line === 'BB08' && s.h.customer === 'CUST' && s.h.wo === 'W1', 'MHR row applied ' + JSON.stringify(s.h));
  ok(/Column/.test(s.part) && s.n === 62, 'standard follows the part: ' + s.part);
  ok(await page.$eval('[data-path="header.customer"]', (n) => n.readOnly), 'sourced field locked');
  await page.fill('[data-path="header.wo"]', 'W2'); await page.dispatchEvent('[data-path="header.wo"]', 'change');
  ok(await page.evaluate(() => QcApp.state.r.header.customer === '' && !QcApp.state.r.mhrLink), 'stale MHR value and link dropped');
  ok(!(await page.$eval('[data-path="header.customer"]', (n) => n.readOnly)), 'field without source is editable');
  await page.fill('[data-path="header.customer"]', '手填'); await page.dispatchEvent('[data-path="header.customer"]', 'change');
  ok(await page.evaluate(() => { QcApp.refresh(); return QcApp.state.r.header.customer === '手填'; }), 'typed customer kept');
  // first / last piece: one check per report, the fields of Suzhou's record and no others
  const fai = await page.evaluate(() => ({
    labels: [...document.querySelectorAll('#sheet [data-path^="header."]')].map((n) => n.dataset.path.slice(7)).filter((v, i, a) => a.indexOf(v) === i).join(),
    bar: QcTemplates.cell('FAI', 'barcode').l.tw, n: QcApp.state.r.samples, time: QcApp.state.r.header.inspTime, body: document.body.innerText }));
  ok(fai.labels === 'timing,timingNote,inspDate,line,inspTime,lotNo,customer,wo,prodLot,desc,partNo,barcode,finalJudge,resultNote,inspector,inspectorDate,reviewer,reviewerDate,prodConfirm', 'FAI header ' + fai.labels);
  ok(fai.bar === '條碼' && fai.n === 3 && !!fai.time && !/條碼（末件）|[首末]件檢驗時間|[首末]件判定/.test(fai.body), 'FAI holds one check');
  ok(await page.evaluate(() => !/13\.標識不符|外觀缺點/.test(document.querySelector('#sheet').innerText)), 'FAI: no defect code block on the page');
  const fx = await readExport(page, '#btnExport'), cells = []; fx.wb.worksheets[0].eachRow((row) => row.eachCell((c) => { if (c.master === c && typeof c.value === 'string') cells.push([c.value, row.number, c.col]); }));
  const legend = cells.filter((c) => /^外觀缺點：1\.毛邊；2\.油污；.*；14\.包裝不符$/.test(c[0]));
  ok(legend.length === 1, 'FAI export keeps the legend as one line of text: ' + legend.length);
  await press(page, 'header.timing', '1');
  ok(await page.evaluate((x) => { QcApp.refresh(); return QcApp.state.r.header.inspTime === x; }, fai.time), '收綫 keeps the one time');
  const up = await page.evaluate(() => { const mk = (v, h) => QcReport.upgradeDraft({ process: 'FAI', status: 'draft', samples: 6, header: h, touched: {}, blocks: { codes: { list: [1] } }, quant: { 1: { values: v } }, items: [{ seq: 1, kind: 'quant', name: 'x' }] });
    const a = mk(['', '', '', '4', '5', '6'], { lastTime: '13:30', barcodeLast: 'L' }), b = mk(['1', '2', '3', '4', '5', '6'], { inspTime: '8:20', barcode: 'F', lastTime: '13:30' });
    return [a.quant[1].values.join(), a.header.inspTime, a.header.barcode, b.quant[1].values.join(), b.header.inspTime, b.header.barcode, a.samples, 'lastTime' in b.header, 'codes' in a.blocks].join('|'); });
  ok(up === '4,5,6|13:30|L|1,2,3|8:20|F|3|false|false', 'two-piece draft opens as one check: ' + up);
  ok(await page.evaluate(() => document.querySelectorAll('#sheet .seg[data-path^="blocks.appear."]').length === 8), 'FAI has the 8 appearance checks');
  // readings per item as on paper, old patrol time, old answers
  const rd = await page.evaluate(() => { const n = (p, g, x) => QcTemplates.readings(p, { group: g, name: x });
    return [n('FQC', '尺寸檢驗', '尺寸'), n('FQC', '尺寸檢驗', 'GAP'), n('FQC', '功能檢驗', 'TILT'), n('OQC', '尺寸檢驗', '尺寸'), n('OQC', '尺寸檢驗', 'STEP'), n('OQC', '尺寸檢驗', '升降行程'), n('OQC', '功能檢驗', 'LIFT'), n('FAI', '功能檢驗', 'LIFT')].join(); });
  ok(rd === '3,5,5,3,3,6,6,3', 'readings ' + rd);
  ok(await page.evaluate(() => { const r = { process: 'IPQC', header: { patrolTime: '2026-12-01 09:05' } }, a = QcReport.shown(r, 'inspDate') + '|' + QcReport.shown(r, 'patrolTime') + '|' + r.header.patrolTime; QcReport.splitPatrol(r);
    return a === '2026-12-01|09:05|2026-12-01 09:05' && r.header.inspDate === '2026-12-01' && r.header.patrolTime === '09:05' && QcTemplates.optLabel('fqcResult', 'full').tw === '全檢'; }), 'reports saved earlier still read');
  // part without a standard: empty items, no automatic pass
  await page.fill('[data-path="header.partNo"]', 'NO-SUCH'); await page.dispatchEvent('[data-path="header.partNo"]', 'change');
  ok(await page.evaluate(() => QcApp.state.r.items.length === 0 && QcApp.state.r.header.result === ''), 'no standard -> no verdict');
  ok(await page.isVisible('#noStd'), 'no-standard notice shown');
  // ... and it cannot be submitted, not even with a verdict picked by hand and every other field filled in
  const none = await page.evaluate(() => Object.keys(QcTemplates.T).map((p) => { const r = QcReport.newReport(p); r.header.partNo = 'NO-SUCH'; r.header.result = 'pass';
    return QcReport.validate(r).filter((x) => x.msg === 'noStd').map((x) => x.path).join() + (QcReport.validate(QcReport.newReport(p)).some((x) => x.msg === 'noStd') ? '!' : ''); }).join('|'));
  ok(none === Array(5).fill('header.partNo').join('|'), 'no standard blocks submit on all five: ' + none);
  await page.click('#btnSubmit');
  ok(await page.evaluate(() => QcApp.state.r.status === 'draft' && document.querySelector('#toast').textContent === QcI18n.t('noStd', QcApp.state.lang)), 'submit refused, says why');
  // an order known to the order master only brings the part, and the standard of that part
  const woFor = (p) => { const hit = Object.entries(LK.workOrders).find(([, v]) => v.partNo === PART[p]); return hit && { wo: hit[0], pn: hit[1].partNo }; };
  for (const p of ['FAI', 'IPQC', 'FQC', 'OQC']) {
    const w = woFor(p); ok(w, p + ': an order for the part');
    await tab(page, p); await fresh(page);
    await page.fill('[data-path="header.partNo"]', ''); await page.dispatchEvent('[data-path="header.partNo"]', 'change'); await page.waitForFunction(() => !QcApp.state.stdLoading && !QcApp.state.r.items.length);
    await page.fill('[data-path="header.wo"]', w.wo); await page.dispatchEvent('[data-path="header.wo"]', 'change');
    await page.waitForFunction(() => !QcApp.state.stdLoading);
    const g = await page.evaluate(() => { const r = QcApp.state.r; return { pn: r.header.partNo, n: r.items.length, std: r.part }; });
    ok(g.pn === w.pn && g.n > 0 && g.std.includes('[' + w.pn + ']'), p + ': order brings part and standard ' + JSON.stringify(g));
  }
  await tab(page, 'FAI'); await fresh(page);
  await page.fill('[data-path="header.partNo"]', 'NO-SUCH'); await page.dispatchEvent('[data-path="header.partNo"]', 'change');
  // the form shows only what the paper has: the paper 首/末件 has no verdict box, so it is neither shown nor asked for
  const unseen = await page.evaluate(() => ({ shown: !!document.querySelector('#secExtra') && document.querySelector('#secExtra').offsetParent !== null,
    asked: QcApp.state.issues.some((x) => x.path === 'header.result' || x.path === 'header.shift') }));
  ok(!unseen.shown && !unseen.asked, 'paper: no 補充欄位, nothing asked that the paper does not have ' + JSON.stringify(unseen));
  // signatures: nobody types or signs a name in the report being filled in (signed after submitting, test/signoff-ui-test.js)
  await tab(page, 'OQC');
  const sg = await page.evaluate(() => [...document.querySelectorAll('#sheet [data-sign]')].map((b) => { const i = b.parentNode.querySelector('input'); return b.dataset.sign + ':' + i.readOnly + ':' + getComputedStyle(b).visibility; }).join());
  ok(sg === 'approver:true:hidden,reviewer:true:hidden', 'draft: signature places locked, no sign button ' + sg);
  ok(await page.evaluate(() => !QcApp.state.r.header.approver), 'nobody signed');
  const rt = await page.evaluate(() => { const r = QcApp.state.r, p = QcReport.pack(r), u = QcReport.unpack(JSON.parse(JSON.stringify(p)));
    return { same: QcReport.canonical(u) === QcReport.canonical(r), a: JSON.stringify(p).length, b: JSON.stringify(r).length }; });
  ok(rt.same, 'pack / unpack keeps the hash'); ok(rt.a < rt.b, 'stored copy smaller ' + rt.a + ' < ' + rt.b);
  await page.evaluate(() => localStorage.clear());
}

/* What came up when all five reports were filled in on an empty database. */
async function testRetest(page) {
  console.log('• sampling from the SIP, time of the first result, progress text, defect code boxes');
  await tab(page, 'FQC'); await fresh(page);
  const samp = () => page.evaluate(() => { const s = QcApp.state.r.sampling; return [s.level, s.aql.MA, s.aql.MI]; });
  ok((await samp()).join() === 'II,0.4,1', 'no SIP: level II');
  const withSip = (extra) => page.evaluate(async (extra) => {
    const l = JSON.parse(localStorage.getItem('qc.standards')), x = l.find((r) => r.partno === QcApp.state.r.header.partNo && r.process === 'FQC');
    l.push(Object.assign({}, x, { id: 99, ver: 2, source_type: 'SIP', sampling: { plan: 'Z1.4', level: 'S-4', MA: 0.65, MI: 1.5, CR: null } }));
    localStorage.setItem('qc.standards', JSON.stringify(l)); localStorage.removeItem('qc.draft'); QcApp.newReport(); if (extra) QcReport.change(QcApp.state.r, 'sampling.level', 'III', 'x', '');
  }, extra);
  await withSip(); await withPart(page);
  ok((await samp()).join() === 'S-4,0.65,1.5' && await page.evaluate(() => /XLSX|xlsx/.test(QcApp.state.r.standardSource)), 'items from the XLSX, sampling from the SIP ' + await samp());
  ok((await page.inputValue('[data-path="sampling.level"]')) === 'S-4', 'level shown');
  await page.evaluate(() => localStorage.clear()); await withSip(true); await withPart(page);
  ok((await samp())[0] === 'III', 'a level the user picked stays');
  await page.evaluate(() => localStorage.clear());

  await tab(page, 'IPQC'); await fresh(page);
  await page.evaluate(() => { const r = QcApp.state.r; QcReport.change(r, 'header.line', 'A', 'x', ''); r.header.patrolTime = '01:02'; r.header.inspDate = '2026-01-01'; });
  const it = await page.evaluate(() => QcApp.state.r.items.find((x) => x.kind === 'quant').seq);
  const head = () => page.evaluate(() => [QcApp.state.r.header.patrolTime, QcApp.state.r.header.inspDate]);
  await page.evaluate((s) => QcReport.change(QcApp.state.r, 'quant.' + s + '.values.0', 1, 'x', ''), it);
  ok((await head())[0] !== '01:02' && (await head())[1] !== '2026-01-01', 'time of the first result, not of the heading');
  await page.evaluate((s) => { QcApp.state.r.header.patrolTime = '03:04'; QcReport.change(QcApp.state.r, 'quant.' + s + '.values.1', 1, 'x', ''); }, it);
  ok((await head())[0] === '03:04', 'later results leave it alone');
  await fresh(page);
  await page.evaluate((s) => { const r = QcApp.state.r; QcReport.change(r, 'header.patrolTime', '05:06', 'x', ''); QcReport.change(r, 'quant.' + s + '.values.0', 1, 'x', ''); }, it);
  ok((await head())[0] === '05:06', 'a time the user typed stays');

  await fresh(page); await fillAll(page);
  const q = await page.evaluate(() => QcApp.state.r.items.find((x) => x.kind === 'qual').seq);
  await page.click('[data-path="qual.' + q + '.result"] button.f');
  const p = await page.evaluate(() => { QcApp.refresh(); return [document.getElementById('progTxt').textContent, QcApp.state.issues.map((x) => x.msg)]; });
  ok(p[1].length > 0 && p[1].indexOf('missing') < 0 && /^(\d+) \/ \1 · 待補正 \d+$/.test(p[0]), 'all filled in, one to correct: ' + p[0]);
  const box = await page.evaluate((s) => { const l = document.querySelector('[data-path="qual.' + s + '.codes"] label'), i = l.querySelector('input').getBoundingClientRect(), b = l.getBoundingClientRect(); return [i.width, i.top + i.height / 2 - b.top - b.height / 2]; }, q);
  ok(box[0] < 30 && Math.abs(box[1]) < 3, 'box beside its text ' + box);
  await page.evaluate(() => localStorage.clear());
}

/* Choosing an answer changes the word, never the cell: no box on the form may move, and rows with the same cells keep their lines under each other. */
async function testFixedCells(page) {
  await fresh(page);
  for (const lang of ['tw', 'vi', 'th']) {
    await setLang(page, lang);
    for (const proc of ['IQC', 'IPQC', 'FAI', 'FQC', 'OQC']) {
      await tab(page, proc);
      const r = await page.evaluate(() => {
        const segs = [...document.querySelectorAll('.seg')].filter((s) => s.getClientRects().length), all = [...document.querySelectorAll('#sheet td, .seg, .seg button')];
        const box = () => all.map((n) => { const q = n.getBoundingClientRect(); return [q.left, q.top, q.width, q.height].map((v) => Math.round(v * 10)).join(); });
        const press = (n) => segs.forEach((s) => [...s.children].forEach((b, j) => b.setAttribute('aria-pressed', String(n >= 0 && j === Math.min(n, s.children.length - 1)))));
        press(-1); const base = box(), col = {}; let moved = 0, cut = 0;
        for (let n = 0; n < 5; n++) {
          press(n); box().forEach((v, j) => { if (v !== base[j]) moved++; });
          segs.forEach((s) => { const o = s.getBoundingClientRect(); [...s.children].forEach((b) => { const g = document.createRange(); g.selectNodeContents(b.firstChild); const w = g.getBoundingClientRect(), q = b.getBoundingClientRect(); if (w.left < q.left - 0.5 || w.right > Math.min(q.right, o.right) + 0.5) cut++; }); });
        }
        segs.filter((s) => s.closest('#sheet') && !s.classList.contains('tall')).forEach((s) => {
          const q = s.getBoundingClientRect(), k = [Math.round(q.left), Math.round(q.width), s.classList.contains('na') ? 3 : s.children.length].join();
          (col[k] = col[k] || new Set()).add([...s.children].slice(0, 2).map((b) => Math.round(b.getBoundingClientRect().right)).join());
        });
        QcApp.refresh();
        return { segs: segs.length, moved, cut, crooked: Object.values(col).filter((x) => x.size > 1).length };
      });
      ok(r.segs > 0 && !r.moved && !r.cut && !r.crooked, 'option cells keep their size and line up: ' + proc + ' ' + lang + ' ' + JSON.stringify(r));
    }
  }
  await setLang(page, 'tw'); await tab(page, 'IQC');
  const wide = () => page.$eval('[data-path="sampling.ng.MA"]', (n) => Math.round(n.getBoundingClientRect().width * 10)), w0 = await wide();
  await page.fill('[data-path="sampling.ng.MA"]', '88'); await page.evaluate(() => { document.activeElement.blur(); QcApp.refresh(); });
  ok(await wide() === w0 && await page.textContent('#defMA') === '88', 'the defect count keeps its width when the count beside it grows: ' + w0 + ' ' + await wide());
}

/* An item stands where the standard says (templates.js, placed()); one check of the form can answer for several items. */
async function testPlaces(page) {
  console.log('• items in their field of the form, one check for several items');
  const S = '標注尺寸檢測', PACK = '包裝檢驗';
  await page.evaluate(([S, PACK]) => {
    const it = (seq, group, name, unit, o) => Object.assign({ seq, group, name, unit: unit || '', kind: unit ? 'quant' : 'qual', cls: 'MA', method: '', flags: [], no: '', page: '1' }, unit ? { nominal: 1, lsl: 0, usl: 2, decimals: 2 } : {}, o);
    const items = [it(1, S, '①A GAP a/b', 'mm', { no: '①A' }), it(2, S, '①A STEP a/b', 'mm', { no: '①A' }), it(3, S, '② 寬度', 'mm', { no: '②' }), it(4, 'TILT', '上推', 'kgf'), it(5, PACK, '單體包裝:袋不可破損'), it(6, PACK, '整體包裝:數量'), it(7, PACK, '整體包裝:箱不可破損'), it(8, '外觀', '毛刺:不可有'), it(9, '外觀', '顏色:均勻')];
    return QcStdStore.local().saveStandards(['FQC', 'OQC', 'IPQC'].map((process) => ({ partno: 'PLACE-1', process, source_type: 'SIP', source_file: 'p.pdf', doc_no: 'D', doc_rev: 'A', model: '', part_name: 'p', items })));
  }, [S, PACK]);
  const load = async (proc) => { await tab(page, proc); await page.evaluate(() => QcApp.newReport()); await page.fill('[data-path="header.partNo"]', 'PLACE-1'); await page.dispatchEvent('[data-path="header.partNo"]', 'change'); await page.waitForFunction(() => QcApp.state.r.items.length === 9); };
  const table = () => page.evaluate(() => { const r = QcApp.state.r, out = {}; let area = ''; QcForm.rows(r).forEach((row) => row.forEach((c) => { if (c.t === 'lab' && c.l && /^(尺寸檢驗|功能檢驗)$/.test(c.l.tw)) area = c.l.tw; if (c.t === 'spec') out[c.it.seq] = area + '/' + r.quant[c.it.seq].values.length; })); return JSON.stringify(out); });
  await load('FQC'); let g = await table(); ok(g === '{"1":"功能檢驗/5","2":"功能檢驗/5","3":"尺寸檢驗/3","4":"功能檢驗/5"}', 'FQC: GAP and STEP with a balloon stand under 功能檢驗 with 5 readings: ' + g);
  await load('OQC'); g = await table(); ok(g === '{"1":"功能檢驗/3","2":"功能檢驗/3","3":"尺寸檢驗/3","4":"功能檢驗/6"}', 'OQC: ' + g);
  ok(await page.evaluate(() => QcForm.rows(QcApp.state.r).some((row) => { const s = row.filter((c) => c.t === 'spec').map((c) => c.it.seq); return s.join() === '4,1'; })), 'movement left, GAP / STEP right in the same row');
  for (const [proc, ref, yes, no] of [['FQC', 'appear.a8', 'ok', 'ng'], ['IPQC', 'docs.d7', 'yes', 'no']]) {
    const P = 'blocks.' + ref, st = () => page.evaluate((R) => { const r = QcApp.state.r; return [QcReport.getPath(r, 'blocks.' + R), [5, 6, 7].map((s) => r.qual[s].result || '-').join('/'), [...document.querySelectorAll('#qual tr[data-seq]')].map((x) => x.dataset.seq).join('')].join(' '); }, ref);
    await load(proc); ok(await st() === ' -/-/- ', proc + ' nothing answered yet: ' + await st());
    await press(page, P, yes); ok(await st() === yes + ' pass/pass/pass ', proc + ' OK answers all: ' + await st());
    await press(page, P, no); ok(await st() === no + ' -/-/- 567', proc + ' NG asks which one: ' + await st());
    ok(await page.evaluate(() => { QcApp.refresh(); return QcApp.state.issues.filter((x) => /^qual\.[567]$/.test(x.path)).length === 3; }), proc + ' and cannot be submitted before that');
    await press(page, P, no); ok(await st() === ' -/-/- 567' || await st() === ' -/-/- ', proc + ' a second click takes it back: ' + await st()); await press(page, P, no);
    await page.click('#allPass'); ok(await st() === no + ' -/-/- 567', proc + ' 其餘全部 Pass leaves the open question open: ' + await st());
    await page.evaluate(() => { QcApp.state.shown = {}; QcApp.render(); }); ok(await st() === no + ' -/-/- 567', proc + ' still asked after the page is drawn anew: ' + await st());
    await page.click('#qual tr[data-seq="6"] .seg button.f'); ok(/ pass\/fail\/pass /.test(await st()) && (await st()).startsWith(no), proc + ' the others turn OK, one defect: ' + await st());
    ok(await page.evaluate(() => QcReport.defectsByClass(QcApp.state.r).MA) === 1, proc + ' one defect counted');
    await page.click('#qual tr[data-seq="6"] .seg button.p'); ok((await st()).startsWith(yes + ' pass/pass/pass'), proc + ' put right: ' + await st());
  }
  // another part: the NG belonged to the items of the part before
  await page.evaluate(() => QcStdStore.local().saveStandards([{ partno: 'PLACE-2', process: 'FQC', source_type: 'SIP', source_file: 'q.pdf', doc_no: 'E', doc_rev: 'A', model: '', part_name: 'q', items: [1, 2].map((seq) => ({ seq, group: '包裝檢驗', name: '單體包裝:' + seq, unit: '', kind: 'qual', cls: 'MA', method: '', flags: [], no: '', page: '1' })) }]));
  await load('FQC'); await press(page, 'blocks.appear.a8', 'ng'); ok(await page.evaluate(() => QcReport.hasReadings(QcApp.state.r)), 'an NG not named yet counts as a result, so changing the part asks first');
  await page.evaluate(() => { window.confirm = () => true; }); await page.fill('[data-path="header.partNo"]', 'PLACE-2'); await page.dispatchEvent('[data-path="header.partNo"]', 'change'); await page.waitForFunction(() => QcApp.state.r.items.length === 2);
  ok(await page.evaluate(() => { const r = QcApp.state.r; return r.blocks.appear.a8 === '' && !document.querySelectorAll('#qual tr[data-seq]').length; }), 'the next part starts without the NG of the part before');
  // the time of the check is the time of the first result, also when that is an NG on a check with several items
  await load('IPQC'); await page.evaluate(() => { QcApp.state.r.header.patrolTime = '01:11'; }); await press(page, 'blocks.docs.d7', 'no'); await page.click('#qual tr[data-seq="6"] .seg button.f');
  ok(await page.evaluate(() => QcApp.state.r.header.patrolTime !== '01:11'), 'the first result sets the time');
  // the log says what the answers were before, and nothing about the check itself
  await load('FQC'); await page.click('#allPass'); await press(page, 'blocks.appear.a8', 'ng'); await page.waitForTimeout(120);
  ok(await page.evaluate(() => { const b = document.querySelector('#qual tr[data-seq="5"]').getBoundingClientRect(), bar = [...document.querySelectorAll('body *')].filter((e) => getComputedStyle(e).position === 'fixed' && e.getClientRects().length && e.getBoundingClientRect().top > innerHeight / 2).map((e) => e.getBoundingClientRect().top); return b.top >= 0 && b.bottom <= Math.min(innerHeight, ...bar); }), 'the rows to choose from are on the screen');
  await page.click('#qual tr[data-seq="6"] .seg button.f'); const log = await page.evaluate(() => QcReport.pack(QcApp.state.r).audit.filter((a) => /^(qual|blocks)/.test(a.path)).map((a) => a.path + ' ' + a.old + '>' + a.val).join(', '));
  ok(/qual\.6\.result pass>, .*qual\.6\.result >fail/.test(log) && !/blocks/.test(log), 'log of OK turned NG: ' + log);
  // submitted: the form is locked, what a check stands for can still be read
  await page.evaluate(() => { const r = QcApp.state.r; r.status = 'submitted'; QcApp.state.shown = {}; QcApp.render(); }); const n0 = await page.locator('#qual tr[data-seq]').count(); await page.click('#sheet [data-std="appear.a8"]');
  ok(await page.locator('#qual tr[data-seq]').count() === 3 && n0 === 1 && await page.evaluate(() => document.querySelector('#qual tr[data-seq="5"] .seg button').matches(':disabled')), 'a submitted report still shows the standards of a check, locked');
  await page.focus('#sheet [data-std="appear.a8"]'); await page.keyboard.press('Enter'); ok(await page.locator('#qual tr[data-seq]').count() === 1, 'also with the keyboard');
  await page.evaluate(() => { QcApp.state.r.status = 'draft'; });
  await load('FQC'); await page.click('#sheet [data-std="appear.a8"]'); ok(await page.locator('#qual tr[data-seq]').count() === 3 && await page.getAttribute('#sheet [data-std="appear.a8"]', 'aria-expanded') === 'true', '≡ lists the standards of a check'); await page.click('#sheet [data-std="appear.a8"]'); ok(await page.locator('#qual tr[data-seq]').count() === 0, 'and closes them');
  // a report from before 2026-12-24 has no place: what is measured moves to its right table, answers given by hand stay as they are
  const old = await page.evaluate(() => {
    const r = JSON.parse(JSON.stringify(QcApp.state.r)); r.items.forEach((i) => { delete i.place; }); r.auto = {}; r.blocks.appear.a8 = 'ok'; r.status = 'submitted';
    const h = QcReport.canonical(r), b = QcReport.unpack(QcReport.pack(r)); QcReport.compute(b, {}); return [h === QcReport.canonical(QcReport.unpack(QcReport.pack(r))), b.blocks.appear.a8, b.items.filter((i) => i.kind === 'qual').every((i) => !QcForm.holds(b, i)), !b.items[0].place].join();
  });
  ok(old === 'true,ok,true,true', 'an older report keeps its answers and its hash: ' + old);
  // it may also hold more readings than the table of the item has columns now: none of them may disappear
  for (const [proc, n] of [['FQC', 5], ['OQC', 6]]) {
    const got = await page.evaluate(([proc, n]) => {
      const it = (seq, group, name) => ({ seq, group, name, unit: 'mm', kind: 'quant', cls: 'MA', method: '', flags: [], nominal: 1, lsl: 0, usl: 2, decimals: 2 }), v = (k) => Array.from({ length: k }, (x, i) => (1 + i / 100).toFixed(2));
      const r = Object.assign(QcReport.newReport(proc), { items: [it(1, '功能標注尺寸檢測', '寬度'), it(2, '功能', '間隙 C'), it(3, '標注尺寸檢測', '長度')], quant: { 1: { values: v(n) }, 2: { values: v(n) }, 3: { values: v(3) } } }); r.quant[1].values[3] = '';
      QcReport.upgradeDraft(r); const c = {}; QcForm.rows(r, 'paper').forEach((row) => row.forEach((x) => { if (x.t === 'read') c[x.it.seq] = (c[x.it.seq] || 0) + 1; })); return JSON.stringify(c);
    }, [proc, n]);
    ok(got === JSON.stringify({ 1: n, 2: n, 3: 3 }), proc + ' an older report shows every reading it holds: ' + got);
  }
}

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  const { ctx, page, errors } = await setup(browser);
  try {
    await testLanguages(page, errors);
    await testFQC(page);
    await testIQC(page);
    await testOthers(page);
    await testPaper(page);
    await testPages(page);
    await testFields(page);
    await testRetest(page);
    await testPlaces(page);
    await testFixedCells(page);
    await testVerdict(page);
    await page.screenshot({ path: process.env.SHOT || path.join(require('os').tmpdir(), 'qc-entry.png'), fullPage: false });
    ok(errors.length === 0, 'console errors at end: ' + errors.slice(0, 3).join(' | '));
  } catch (e) { fails++; console.log('  CRASH', e.stack); }
  await ctx.close(); await browser.close();
  console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks + ' checks');
  process.exit(fails ? 1 : 0);
})();

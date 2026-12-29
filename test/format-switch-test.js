/*
 * 填表頁外層：只有紙本格式，沒有格式切換（工智聯格式 2026-12-18 拿掉）；舊單用原版表單開時才出現「紙本格式｜原版表單」。
 * 也測報告上方那一列、Oracle 工單號、歷史查詢的匯出。假登入、假資料，網路全部攔截，不連資料庫。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] node test/format-switch-test.js
 */
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), HOST = 'http://qms.test/', SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }

async function open(browser, form, supplier) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }), errors = [];
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (/qms_v_mhr_orders/.test(u.pathname) && /eq\.NB-1(&|$)/.test(u.search)) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ order_no: 'NB-1', part_no: 'PN-ORA', part_name: 'Acme X Base', model: 'X', customer: '', qty: 4000, line: 'BB02', source: 'ERP', class_code: 'NST_FG_AS', class_desc: '成品裝配量產製令單(非保)' }]) });
    const like = /qms_v_mhr_orders/.test(u.pathname) && /order_no=ilike\.\*([^*&]*)\*/.exec(decodeURIComponent(u.search));
    if (like) return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ order_no: 'NB-12', part_no: 'PN-2', model: 'Y', qty: 10, line: 'BB01' }, { order_no: 'NB-1', part_no: 'PN-ORA', part_name: 'Acme X Base', model: 'X', qty: 4000, line: 'BB02', class_code: 'NST_FG_AS', class_desc: '成品裝配量產製令單(非保)' }].filter((x) => x.order_no.includes(like[1]))) });
    if (/supabase\.co$/.test(u.host)) return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    if (u.origin + '/' !== HOST) return r.abort();
    const p = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\//, '') || 'index.html');
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nf' });
    return r.fulfill({ path: p, contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await ctx.addInitScript(([form, supplier]) => {
    if (window !== window.top) return;
    const t = new Date().toISOString();
    sessionStorage.setItem('qms_session', JSON.stringify(Object.assign({ userName: '測試品檢', userKey: 'w@t', email: 'w@t', site: 'SH', role: 'inspector', sso: true, token: 'x', loginAt: t, firstLoginAt: t }, supplier ? { isSupplier: true } : {})));
    if (form && !localStorage.getItem('qms_sf_form')) localStorage.setItem('qms_sf_form', form);
    // 以前用原版表單存的單（沒有 header.sf）
    localStorage.setItem('fai_record_SH-IQC-261214-0001', JSON.stringify({ isRecord: true, formNo: 'SH-IQC-261214-0001', site: 'SH', process: 'IQC', savedAt: t, header: { process: 'IQC', partno: 'OLD-PART', partname: 'x', date: '2026-12-14', inspector: 'w' }, rows: [{ no: '1', nom: '10', ut: '0.1', lt: '-0.1', s: ['10'] }] }));
  }, [form, supplier]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.stack || e))); page.on('dialog', (d) => d.accept());
  await page.goto(HOST); await page.waitForTimeout(800);
  await page.evaluate(() => { switchTabForce('fai'); setProcess('IQC'); });
  return { ctx, page, errors, fr: () => page.frames().find((f) => /qc-report\/entry/.test(f.url())) };
}

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  try {
    for (const start of [null, 'sf', 'old', 'gzl']) {   // sf、old、gzl＝以前瀏覽器裡記的值，現在一律紙本
      const { ctx, page, errors, fr } = await open(browser, start);
      await page.waitForFunction(() => SF.ready, null, { timeout: 30000 });
      const at = () => page.evaluate(() => [...document.querySelectorAll('#sf-switch button')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join('|'));
      const paper = () => fr().evaluate(() => !('format' in QcApp.state) && !QcApp.setFormat && !document.body.classList.contains('gzl') && !document.getElementById('fmtSel'));
      ok((await paper()) && !(await page.isVisible('#sf-switch')) && (await at()) === '' && (await page.evaluate(() => localStorage.getItem('qms_sf_form'))) === null, '開頁 ' + start + ' → 紙本、沒有格式切換 ' + await at());
      if (start === null) {
        await fr().fill('[data-path="header.vendor"]', 'ABC'); await fr().dispatchEvent('[data-path="header.vendor"]', 'change');
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => { const d = document.getElementById('sf-frame').contentDocument.documentElement; return [d.scrollHeight - d.clientHeight, d.scrollWidth - d.clientWidth]; });
        ok(m[0] <= 2 && m[1] <= 1, '報告框沒有第二條捲軸 ' + m);
        if (SHOTS) { await page.waitForTimeout(3500); await page.screenshot({ path: path.join(SHOTS, 'host_paper.png') }); }
        for (const p of ['IPQC1', 'IPQC2', 'FQC', 'OQC', 'IQC']) { await page.evaluate((x) => setProcess(x), p); await page.waitForTimeout(80); ok((await paper()) && !(await page.isVisible('#sf-switch')), p + ' 紙本、沒有格式切換'); }
        // 報告用滿版面；報告名稱、新報告、送出在報告上方，捲下去也看得到、不被頁首蓋住
        for (const [w, h] of [[1920, 910], [1440, 900], [1100, 800], [390, 844]]) {
          await page.setViewportSize({ width: w, height: h });
          for (const p of ['IQC', 'OQC']) {
            await page.evaluate((x) => { setProcess(x); scrollTo(0, 0); }, p); await page.waitForTimeout(200);
            const m = () => page.evaluate(() => {
              const q = (s) => document.querySelector(s).getBoundingClientRect(), b = q('#sf-bar'), f = q('#sf-frame'), mhr = q('#mhr-bridge-bar'), ti = q('#sf-title'), nb = q('#sf-btnNew'), d = document.getElementById('sf-frame').contentDocument;
              const n = document.querySelector('#sf-btnSubmit'), r = n.getBoundingClientRect(), x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return { above: b.bottom <= f.top + 1, same: mhr.bottom <= ti.top + 1 && mhr.width > 0 && ti.top < b.bottom && b.top < ti.bottom && nb.right <= b.left + 1, hit: x === n, title: ti.bottom <= f.top + 1 && d.querySelector('#layout').getBoundingClientRect().top < 30, side: f.width - d.querySelector('#layout').getBoundingClientRect().width, wide: document.documentElement.scrollWidth - innerWidth };
            });
            const a = await m(); ok(a.above && a.hit && a.title && a.side <= 40 && a.wide <= 0, w + ' ' + p + ' 按鈕、報告名稱在報告上方、報告全寬 ' + JSON.stringify(a));
            if (w === 1920 && p === 'OQC') ok(a.same, 'Oracle 工單號在報告上方；報告名稱、新報告、送出同一列');
            await page.evaluate(() => scrollTo(0, 500)); await page.waitForTimeout(80); ok((await m()).hit, w + ' ' + p + ' 捲下去後送出仍按得到');
          }
        }
        await page.setViewportSize({ width: 1440, height: 900 }); await page.evaluate(() => scrollTo(0, 0));
        await fr().evaluate(() => { const n = [...document.querySelectorAll('#sheet input')].filter((x) => !x.readOnly); n[n.length - 1].focus(); });
        let gap = 1e9;
        for (let i = 0; i < 45; i++) {
          await page.keyboard.press('Shift+Tab'); await page.waitForTimeout(15); const y = await fr().evaluate(() => document.activeElement.getBoundingClientRect().top);
          gap = Math.min(gap, y + await page.evaluate(() => document.getElementById('sf-frame').getBoundingClientRect().top - document.getElementById('sf-bar').getBoundingClientRect().bottom));
        }
        ok(gap >= 0, '往回跳欄位不會躲在按鈕列後面 ' + gap);
        // 換一張報告從最上面開始
        await page.setViewportSize({ width: 1440, height: 500 });   // 空白的紙本 FQC 比 900 高的視窗矮一點，捲不到 600
        await page.evaluate(() => { setProcess('FQC'); scrollTo(0, 600); }); await page.waitForTimeout(150);
        const y0 = await page.evaluate(() => scrollY); await page.evaluate(() => setProcess('IPQC1')); await page.waitForTimeout(150);
        ok(y0 > 300 && (await page.evaluate(() => scrollY)) === 0, '換報告回到最上面 ' + y0 + ' → ' + await page.evaluate(() => scrollY));
        await page.setViewportSize({ width: 1440, height: 900 });
        // Oracle 工單號：上方輸入框、報告裡的工單欄、工作台都帶得進來；查不到就說查不到，照常手填
        const hd = () => fr().evaluate(() => { const h = QcApp.state.r.header; return [h.wo, h.partNo, h.desc, h.model, h.line || h.inspQty].join('|'); });
        const bring = async (q) => { await page.fill('#mhr-bridge-input', q); await page.click('#mhr-bridge-bar .btn'); await page.waitForTimeout(400); };
        await bring('nb-1'); ok((await hd()) === 'NB-1|PN-ORA|Acme X Base|X|BB02', '首件帶入 ' + await hd());
        ok(/工單 NB-1/.test(await page.textContent('#mhr-bridge-bar')), '顯示綁定的工單');
        // 工單類別（Oracle CLASS_CODE）跟著工單帶出來：畫面顯示名稱，報告存代碼和名稱
        const cls = () => fr().evaluate(() => { const m = QcApp.state.r.mhr || {}; return [m.woClass, m.woClassDesc].join('|'); });
        ok(/工單 NB-1・成品裝配量產製令單\(非保\)/.test(await page.textContent('#mhr-bridge-bar')) && (await cls()) === 'NST_FG_AS|成品裝配量產製令單(非保)', '帶出工單類別 ' + await cls());
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'oracle.png') });
        await page.click('#sf-btnNew'); await page.waitForTimeout(200); ok((await hd()) === '||||' && !/NB-1/.test(await page.textContent('#mhr-bridge-bar')), '新報告清空 ' + await hd());
        await page.fill('#mhr-bridge-input', 'NONE-1'); await page.press('#mhr-bridge-input', 'Enter'); await page.waitForTimeout(300);
        ok(/查無工單「NONE-1」/.test(await page.textContent('#save-status')) && (await hd()) === '||||', '查無工單有提示 ' + await page.textContent('#save-status'));
        await fr().fill('[data-path="header.wo"]', 'NB-1'); await fr().dispatchEvent('[data-path="header.wo"]', 'change'); await page.waitForTimeout(400);
        ok((await hd()) === 'NB-1|PN-ORA|Acme X Base|X|BB02', '報告裡打工單號也帶入 ' + await hd());
        ok((await cls()) === 'NST_FG_AS|成品裝配量產製令單(非保)' && /成品裝配量產製令單/.test(await page.textContent('#mhr-bridge-bar')), '報告裡打工單號也帶出類別 ' + await cls());
        await fr().fill('[data-path="header.wo"]', 'NB-9'); await fr().dispatchEvent('[data-path="header.wo"]', 'change'); await page.waitForTimeout(400);
        ok((await cls()) === '|' && !/成品裝配/.test(await page.textContent('#mhr-bridge-bar')), '換成查不到的工單，類別不留 ' + await cls());
        for (const [p, q] of [['FQC', '4000'], ['OQC', '']]) { await page.evaluate((x) => setProcess(x), p); await page.waitForTimeout(150); await bring('NB-1'); ok((await hd()) === 'NB-1|PN-ORA|Acme X Base|X|' + q, p + ' 帶入 ' + await hd()); await page.evaluate((x) => setProcess(x), p); ok(/NB-1/.test(await page.textContent('#mhr-bridge-bar')), p + ' 重選工序後仍顯示綁定'); await page.click('#sf-btnNew'); }
        // 邊打邊列出符合的工單：一個字就列、刪字跟著更新；捲動收起後點回輸入框或按 ↓ 再列出；↑↓＋Enter、點一下都能帶入；沒有符合就說沒有
        await page.evaluate(() => setProcess('IPQC1')); await page.waitForTimeout(150);
        const sug = () => page.evaluate(() => { const b = document.getElementById('mhr-sug'); return b ? b.innerText.replace(/\s+/g, ' ').trim() : null; });
        const n = async () => (await page.$$('#mhr-sug .mhr-sug-i')).length;
        await page.click('#mhr-bridge-input'); await page.keyboard.type('n'); await page.waitForTimeout(400); ok((await n()) === 2, '一個字就列 ' + await sug());
        await page.keyboard.type('b-12'); await page.waitForTimeout(400); ok((await n()) === 1, '打 nb-12 只剩一張 ' + await sug());
        await page.keyboard.press('Backspace'); await page.waitForTimeout(400); ok((await n()) === 2, '刪一個字跟著更新 ' + await sug());
        await page.mouse.move(700, 600); await page.mouse.wheel(0, 300); await page.waitForTimeout(200); ok((await sug()) === null, '捲動收起');
        await page.evaluate(() => scrollTo(0, 0)); await page.click('#mhr-bridge-input'); await page.waitForTimeout(400); ok((await n()) === 2, '點回輸入框再列出 ' + await sug());
        await page.keyboard.press('Escape'); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(400); ok((await n()) === 2, 'Esc 後按 ↓ 再列出');
        await page.click('#sf-title'); await page.waitForTimeout(100); ok((await sug()) === null, '點別的地方收起');
        await page.click('#mhr-bridge-input'); await page.waitForTimeout(400); ok((await n()) === 2, '從別處點回輸入框再列出');
        await page.evaluate(() => scrollTo(0, 1)); await page.waitForTimeout(100); ok((await page.evaluate(() => scrollY)) === 1 && (await n()) === 2, '滾輪停下前的 1px 餘動不收清單'); await page.evaluate(() => scrollTo(0, 0));
        await page.fill('#mhr-bridge-input', ''); await page.keyboard.type('nb-'); await page.waitForTimeout(400);
        ok(/^NB-12 PN-2 · Y · 數量 10 · BB01 NB-1 PN-ORA · X · 數量 4000 · BB02 · 成品裝配量產製令單\(非保\)$/.test(await sug() || ''), '打 nb- 列出兩張（有類別的顯示類別）' + await sug());
        ok(await page.evaluate(() => { const b = document.getElementById('mhr-sug').getBoundingClientRect(), i = document.getElementById('mhr-bridge-input').getBoundingClientRect(); return b.top >= i.bottom && Math.abs(b.left - i.left) < 1; }), '清單在輸入框正下方');
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'suggest.png') });
        await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
        ok((await hd()) === 'NB-1|PN-ORA|Acme X Base|X|BB02' && (await sug()) === null, '↓↓ Enter 帶入第二張並收起清單 ' + await hd());
        await page.click('#sf-btnNew'); await page.waitForTimeout(150);
        await page.click('#mhr-bridge-input'); await page.keyboard.type('zz'); await page.waitForTimeout(400); ok((await sug()) === '沒有符合「ZZ」的工單', '沒有符合有提示 ' + await sug());
        await page.keyboard.press('Escape'); ok((await sug()) === null, 'Esc 收起');
        await page.fill('#mhr-bridge-input', ''); await page.keyboard.type('-1'); await page.waitForTimeout(400);
        await page.click('#mhr-sug .mhr-sug-i:nth-child(2)'); await page.waitForTimeout(400); ok((await hd()) === 'NB-1|PN-ORA|Acme X Base|X|BB02', '點一下帶入 ' + await hd());
        await page.click('#sf-btnNew'); await page.waitForTimeout(150);
        await page.click('#mhr-bridge-input'); await page.keyboard.type('nb'); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
        ok((await sug()) === null && /查無工單「NB」/.test(await page.textContent('#save-status')), '沒選就 Enter 照舊查整個單號，清單不會再跳出來');
        // 成功訊息 3 秒後自己消失，但不能把這 3 秒內後來的訊息一起清掉
        await page.evaluate(() => { setStatus('成功', 'ok'); setStatus('錯誤', 'err'); }); await page.waitForTimeout(3200);
        ok((await page.textContent('#save-status')) === '錯誤', '前一則成功訊息的計時不會清掉後來的錯誤訊息');
        await page.evaluate(() => setStatus('成功', 'ok')); await page.waitForTimeout(3200); ok((await page.textContent('#save-status')) === '', '成功訊息照舊自己消失');
        await page.evaluate(() => { setProcess('IPQC1'); qsShowHome(); }); await page.waitForTimeout(200);
        await page.click('#qs-scan-input'); await page.keyboard.type('nb-1'); await page.waitForTimeout(400);
        await page.click('#mhr-sug .mhr-sug-i:nth-child(2)'); await page.waitForTimeout(500); ok(await page.isVisible('#sf-frame') && (await hd()) === 'NB-1|PN-ORA|Acme X Base|X|BB02', '工作台點清單帶入 ' + await hd());
        await page.click('#sf-btnNew'); await page.waitForTimeout(150);
        await page.evaluate(() => setProcess('IQC')); ok(!(await page.isVisible('#mhr-bridge-bar')), 'IQC 沒有工單，不顯示');
        await page.evaluate(() => { setProcess('IPQC1'); qsShowHome(); }); await page.waitForTimeout(200);
        await page.fill('#qs-scan-input', 'NB-1'); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'home.png') });
        await page.click('.qs-scan button'); await page.waitForTimeout(500); ok(await page.isVisible('#sf-frame') && (await hd()) === 'NB-1|PN-ORA|Acme X Base|X|BB02', '工作台帶入 ' + await hd());
        await page.click('#sf-btnNew'); await page.waitForTimeout(150);
        // 工作台打字途中待驗清單才回來（先扣住回應，打完字再放行）：重畫後游標、文字、清單都還在，續打有效；游標不在輸入框就不搶
        let release; const held = () => new Promise((r) => { release = r; }); let gate = held();
        await page.route(/qms_v_mhr_pending_insp/, async (r) => { await gate; await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ pid: 'PD-1', order_no: 'NB-1', part_no: 'PN-ORA', qty_prod: 5 }]) }); });
        const scan = () => page.evaluate(() => { const i = document.getElementById('qs-scan-input'); return [document.activeElement === i, i.value, i.selectionStart, i.selectionEnd].join('|'); });
        const arrive = async () => { await page.waitForTimeout(1000); release(); await page.waitForFunction(() => !QS_HOME.loading && /PD-1/.test(document.getElementById('tab-home').textContent), null, { timeout: 5000 }); };
        await page.evaluate(() => { setProcess('IPQC1'); qsShowHome(); }); await page.fill('#qs-scan-input', ''); await page.click('#qs-scan-input'); await page.keyboard.type('n-1'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(400);
        const wait0 = !(await page.textContent('#tab-home')).includes('PD-1'); await arrive();
        ok(wait0 && (await scan()) === 'true|n-1|1|1', '清單晚回來，游標和已打的字還在原位 ' + await scan());
        await page.keyboard.type('b'); await page.waitForTimeout(400); ok((await scan()) === 'true|nb-1|2|2' && (await n()) === 2, '重畫後續打有效、清單跟著更新 ' + await scan() + ' ' + await sug());
        gate = held(); await page.evaluate(() => { qsLoadPending(true); }); await page.waitForTimeout(100); await page.keyboard.press('ArrowDown'); await arrive();
        ok((await n()) === 2 && (await page.evaluate(() => MHR_SUG.i)) === 0, '重畫後清單沒收起，選到哪一列也還在 ' + await sug());
        await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(500); ok(await page.isVisible('#sf-frame') && (await hd()) === 'NB-1|PN-ORA|Acme X Base|X|BB02', '重畫後 ↓ Enter 照樣帶入 ' + await hd());
        await page.click('#sf-btnNew'); await page.waitForTimeout(150);
        gate = held(); await page.evaluate(() => { qsShowHome(); }); await page.fill('#qs-scan-input', 'nb'); await page.evaluate(() => document.activeElement.blur()); await arrive(); await page.waitForTimeout(400);
        ok((await scan()).startsWith('false|nb|') && (await sug()) === null, '游標不在輸入框時重畫不搶游標、不跳清單 ' + await scan());
        await page.evaluate(() => { qsGoForm(); });
        // 開關關掉時反灰
        await page.evaluate(() => { MHR_BRIDGE.open = false; mhrBridgeRender(); }); ok(await page.evaluate(() => [...document.querySelectorAll('#mhr-bridge-bar input,#mhr-bridge-bar button')].every((x) => x.disabled)), '關掉開關就反灰');
        await page.evaluate(() => { MHR_BRIDGE.open = true; mhrBridgeRender(); });
        // 提示訊息（顯示中、消失後）都不能擋住底下的按鈕
        ok(await fr().evaluate(() => { const x = document.querySelector('#toast'); x.textContent = '提示'; x.style.top = '300px'; const r = x.getBoundingClientRect(), hit = () => document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== x; const a = hit(); x.classList.add('on'); const b = hit(); x.classList.remove('on'); return r.width > 0 && a && b; }), '提示訊息不擋按鈕');
        await page.evaluate(() => setProcess('IQC'));
        // 填表頁只有送出；匯出、列印、修改在歷史查詢
        ok((await page.evaluate(() => [...document.querySelectorAll('#sf-bar button')].map((b) => b.textContent).join())) === '送出', '填表頁只留送出');
        await fr().click('body'); await page.evaluate(() => SF.frame.contentWindow.dispatchEvent(new Event('beforeprint'))); ok(await fr().evaluate(() => !document.querySelector('#printSheet').children.length), '沒送出的報告印不出來');
        await page.evaluate(() => setProcess('FQC'));
        const SENT = 'fai_record_SH-FQC-261217-0001';
        await fr().evaluate((key) => {
          const r = QcReport.newReport('FQC', null, { user: '測試品檢' }); r.header.partNo = 'PN-SENT'; r.header.archiveNo = 'SH-FQC-261217-0001'; r.status = 'submitted'; r.submittedAt = new Date().toISOString();
          parent.localStorage.setItem(key, JSON.stringify({ isRecord: true, formNo: 'SH-FQC-261217-0001', site: 'SH', process: 'FQC', savedAt: r.submittedAt, header: { process: 'FQC', partno: 'PN-SENT', partname: 'x', date: '2026-12-17', inspector: '測試品檢', sf: QcReport.pack(r) }, rows: [] }));
          window.print = () => { window.__printed = document.querySelector('#printSheet').textContent; };
        }, SENT);
        await fr().fill('[data-path="header.partNo"]', 'PN-DRAFT'); await fr().dispatchEvent('[data-path="header.partNo"]', 'change'); await page.waitForTimeout(200);
        await page.evaluate(() => { switchTab('hist'); runHistQuery(); }); await page.waitForTimeout(300);
        const row = page.locator('#hist-tbody tr', { hasText: 'PN-SENT' }), btn = (n) => row.locator('button', { hasText: n });
        ok((await btn('匯出').count()) === 1 && (await page.locator('#hist-tbody tr', { hasText: 'OLD-PART' }).locator('button', { hasText: '匯出' }).count()) === 0, '蘇州報告才有匯出');
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'history.png') });
        ok((await btn('列印').count()) === 0 && (await page.locator('#hist-tbody tr', { hasText: 'OLD-PART' }).locator('button', { hasText: '列印' }).count()) === 1, '蘇州報告沒有列印，舊單照舊');
        await btn('匯出').click(); const menu = page.locator('#sf-export-menu');
        ok((await menu.locator('button').allTextContents()).join() === 'Excel,PDF', '匯出選單：Excel、PDF');
        await page.keyboard.press('Escape'); ok(!(await menu.count()), 'Esc 關掉選單');
        await btn('匯出').click(); await page.mouse.click(5, 5); ok(!(await menu.count()), '點別處關掉選單');
        await btn('匯出').click();
        const [dl] = await Promise.all([page.waitForEvent('download'), menu.locator('button', { hasText: 'Excel' }).click()]), wb = new (require(path.join(ROOT, 'qc-report/vendor/exceljs.min.js')).Workbook)();
        await wb.xlsx.load(fs.readFileSync(await dl.path())); let txt = ''; wb.worksheets[0].eachRow((r) => r.eachCell((c) => { txt += c.value + '|'; }));
        ok(/^FQC_PN-SENT_r0\.xlsx$/.test(dl.suggestedFilename()) && /PN-SENT/.test(txt) && wb.worksheets.length === 1, '匯出的是那一張，只有紙本表單 ' + dl.suggestedFilename());
        ok(await page.isVisible('#tab-hist') && (await fr().evaluate(() => QcApp.state.r.header.partNo)) === 'PN-DRAFT', '匯出不離開查詢，也不動到填一半的那張');
        await btn('匯出').click();
        const [pd] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), menu.locator('button', { hasText: 'PDF' }).click()]), pdf = fs.readFileSync(await pd.path());
        const pdfPages = (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
        ok(/^FQC_PN-SENT_r0\.pdf$/.test(pd.suggestedFilename()) && pdf.slice(0, 5).toString() === '%PDF-' && /%%EOF\s*$/.test(pdf.toString('latin1')) && pdfPages === 1, 'PDF 直接下載 ' + pd.suggestedFilename() + '，' + pdfPages + ' 頁');
        if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'export.pdf'), pdf);
        ok(await page.isVisible('#tab-hist') && (await fr().evaluate(() => QcApp.state.r.header.partNo)) === 'PN-DRAFT' && (await page.evaluate(() => [...document.querySelectorAll('iframe[title="pdf"]')].map((f) => f.contentDocument.getElementById('pdfSheet').children.length).join())) === '0', 'PDF 不離開查詢、不動到填一半的那張，畫外的版面清掉');
        // 抬頭是那張報告的廠區，不是匯出的人的（登入的是 SH）；沒有正式名稱的廠用系統裡的名稱，管理員沒選廠區送出的（ADMIN）留空，不會變成別廠
        for (const [site, lang, want] of [['ADMIN', 'zh-TW', ''], ['SF', 'zh-TW', '蘇州富鴻齊電子有限公司'], ['JS', 'zh-TW', '中山市富鴻齊電子有限公司'], ['JS', 'zh-CN', '中山市富鸿齐电子有限公司'], ['JS', 'vi', '中山市富鴻齊電子有限公司'], ['CF', 'zh-TW', '重慶富鴻齊電子有限公司'], ['FF', 'zh-CN', '福州富鸿齐电子有限公司'], ['VN', 'vi', 'Công ty TNHH Syncmold Việt Nam'], ['SH', 'zh-TW', '信鋐'], ['toString', 'zh-TW', '']]) {
          await page.evaluate(([k, s, l]) => { const d = JSON.parse(localStorage.getItem(k)); d.site = s; localStorage.setItem(k, JSON.stringify(d)); setLang(l); }, [SENT, site, lang]);
          // 只讀產出的檔案內容，不真的下載：不是使用者按出來的下載連續超過 10 個，Chromium 會擋
          await fr().evaluate(() => { window.__lastExport = null; window.__click = window.__click || HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = () => {}; });
          await page.evaluate((k) => sfExportRecord(k, 'xlsx'), SENT); await fr().waitForFunction(() => window.__lastExport, null, { timeout: 15000 });
          const top = await fr().evaluate(async () => { HTMLAnchorElement.prototype.click = window.__click; const w = new ExcelJS.Workbook(); await w.xlsx.load(window.__lastExport.buf); return String(w.worksheets[0].getCell(1, 1).value || ''); });
          // PDF 和列印畫的是同一張：打開那張單、印出來看第一列
          const paperTop = await page.evaluate((k) => new Promise((done) => sfCall((a) => { const r = a.state.r, key = a.state.recordKey, lg = a.state.lang; a.setLang(QSF_HOST.lang()); a.state.r = SF.frame.contentWindow.QcReport.unpack(JSON.parse(localStorage.getItem(k)).header.sf); a.state.recordKey = k; a.printSheet(); const t = SF.frame.contentDocument.querySelector('#printSheet tr').textContent; a.state.r = r; a.state.recordKey = key; a.setLang(lg); done(t); })), SENT);
          ok(top === want && paperTop === want, site + ' ' + lang + ' 的抬頭：Excel「' + top + '」、列印「' + paperTop + '」，應為「' + want + '」');
        }
        await page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k)); d.site = 'SH'; localStorage.setItem(k, JSON.stringify(d)); setLang('zh-TW'); }, SENT);
        await btn('編輯').click(); await page.waitForTimeout(300);
        ok(await fr().evaluate(() => document.querySelector('#reasonDlg').open), '按編輯直接問修改原因');
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'amend.png') });
        await fr().fill('#reasonTxt', '測試'); await fr().click('#reasonOk'); await page.waitForTimeout(150);
        ok(await fr().evaluate(() => QcApp.state.r.status === 'amending' && !document.querySelector('#form').disabled && QcApp.state.r.header.partNo === 'PN-SENT'), '填完原因就能改');
        // 舊單仍用原版表單開，這時才出現「紙本格式｜原版表單」，按「紙本格式」回到蘇州報告。舊單的檢驗員是手打的，認不出是誰送的，要「修改」以上才能改
        await page.evaluate(() => editRecord('fai_record_SH-IQC-261214-0001')); ok(await page.isVisible('#no-perm-toast') && await page.isVisible('#sf-frame'), '「輸入」不能改舊單');
        await page.evaluate(() => localStorage.setItem('qms_users', JSON.stringify({ SH: { 'w@t': { name: '測試品檢', role: 'editor' } } })));
        await page.evaluate(() => editRecord('fai_record_SH-IQC-261214-0001')); await page.waitForTimeout(200);
        ok(!(await page.isVisible('#sf-frame')) && await page.isVisible('#info-grid') && !(await page.isVisible('#sf-bar')) && await page.isVisible('#sf-switch') && (await at()) === '紙本格式|原版表單*', '舊單用原版表單開 ' + await at());
        for (const [l, n] of [['zh-CN', '纸本格式|原版表单*'], ['vi', 'Mẫu giấy|Biểu mẫu gốc*'], ['th', 'แบบกระดาษ|แบบฟอร์มเดิม*'], ['zh-TW', '紙本格式|原版表單*']]) { await page.evaluate((x) => setLang(x), l); ok((await at()) === n, l + ' ' + await at()); }
        await page.click('#sf-btn-paper'); ok(await page.isVisible('#sf-frame') && !(await page.isVisible('#sf-switch')) && (await paper()), '回到蘇州報告，切換列收起');
      }
      ok(errors.length === 0, start + ' 頁面錯誤：' + errors.slice(0, 3).join(' | '));
      await ctx.close();
    }
    // 單號只用資料庫發的（sql/QMS_SF_10_report_no.sql）；拿不到就不送出，不在瀏覽器自己編。真的同時搶號在 form-no-live-test.js
    const n = await open(browser, 'sf'), asked = []; let say = () => ({ status: 404, body: '{}' });
    await n.page.route('**/rest/v1/rpc/qms_sf_take_no', (r) => { const b = r.request().postDataJSON(); asked.push(b); const x = say(b); return x ? r.fulfill(Object.assign({ status: 200, contentType: 'application/json' }, x)) : r.abort(); });
    const next = (proc, id) => n.page.evaluate(async ([p, id]) => { _sbReady = true; try { return await generateFormNoAsync(p, id); } catch (e) { return '✘ ' + e.userMessage; } }, [proc, id]), ID = '0b0e7c2a-1111-4222-8333-444455556666';
    say = (b) => ({ body: JSON.stringify(b.p_prefix + '0042') }); let no = await next('OQC', ID); ok(/^SH-OQC-\d{6}-0042$/.test(no) && asked[0].p_request === ID, '照資料庫發的，帶著這一次送出的編號 ' + no + JSON.stringify(asked));
    asked.length = 0; await next('CPK'); await next('CPK'); ok(asked.every((x) => /^SH-CPK-\d{6}-$/.test(x.p_prefix) && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x.p_request)) && asked[0].p_request !== asked[1].p_request, '沒帶編號就每次新的 ' + JSON.stringify(asked));
    for (const [w, f] of [['沒有這支函式', () => ({ status: 404, body: '{}' })], ['斷線', () => null], ['回的不是號碼', () => ({ body: '[]' })]]) { say = f; no = await next('OQC', ID); ok(/^✘ 拿不到單號/.test(no), w + '：不自己編號碼 ' + no); }
    // CPK、原版表單也用同一支：拿得到就用那個號碼存，拿不到就不存、說原因
    const store = (pre) => n.page.evaluate((k) => Object.keys(localStorage).filter((x) => x.startsWith(k[0]) && x.includes(k[1])).map((x) => JSON.parse(localStorage.getItem(x)).formNo).join(), pre), told = (id) => n.page.evaluate((x) => document.getElementById(x).textContent, id);
    const cpk = () => n.page.evaluate(async () => { document.getElementById('cpk-partno').value = 'P-CPK'; await _cpkDoSave(null); }), old = () => n.page.evaluate(() => _doSaveNewRecord({ process: 'OQC', partno: 'P-OLD' }, new Date(), 'PASS'));
    say = () => null; await cpk(); ok((await store(['cpk_record_', 'P-CPK'])) === '' && /拿不到單號/.test(await told('cpk-status')), 'CPK 拿不到單號：不存 ' + await told('cpk-status')); await old(); ok((await store(['fai_record_', '_P-OLD_'])) === '' && /拿不到單號/.test(await told('save-status')), '原版表單拿不到單號：不存 ' + await told('save-status'));
    say = (b) => ({ body: JSON.stringify(b.p_prefix + '0007') }); await cpk(); ok(/^SH-CPK-\d{6}-0007$/.test(await store(['cpk_record_', 'P-CPK'])) && /✅/.test(await told('cpk-status')), 'CPK 用發的號碼存 ' + await store(['cpk_record_', 'P-CPK'])); await old(); ok(/^SH-[A-Z0-9]+-\d{6}-0007$/.test(await store(['fai_record_', '_P-OLD_'])) && /0007/.test(await told('save-status')), '原版表單用發的號碼存 ' + await store(['fai_record_', '_P-OLD_']));
    ok(!n.errors.length, '發號頁面錯誤：' + n.errors.slice(0, 3).join(' | ')); await n.ctx.close();
    const s = await open(browser, 'gzl', true);   // 供應商照用原版表單，看不到切換鈕
    ok(!(await s.page.isVisible('#sf-switch')) && !(await s.page.$('#sf-frame')), '供應商不受影響'); await s.ctx.close();
  } catch (e) { fails++; console.log('  CRASH', e.stack); }
  await browser.close();
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'PASSED ' + checks + '/' + checks + ' checks'); process.exit(fails ? 1 : 0);
})();

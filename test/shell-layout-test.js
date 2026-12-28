/*
 * 外層版面：報告種類的切換只在工作台和檢驗填表、使用者選單在左下角、料號規格管理不顯示。假登入、假資料，網路全部攔截，不連資料庫。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SHOTS=<資料夾>] node test/shell-layout-test.js
 */
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), HOST = 'http://qms.test/', SHOTS = process.env.SHOTS;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm' };
const PROCS = ['IQC', 'IPQC1', 'IPQC2', 'FQC', 'OQC'], NAV = ['home', 'fai', 'hist', 'dash', 'cpk', 'std', 'log', 'sys'];
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }

async function open(browser, session, last) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } }), errors = [];
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (/supabase\.co$/.test(u.host)) return r.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    if (u.origin + '/' !== HOST) return r.abort();
    const p = path.join(ROOT, decodeURIComponent(u.pathname).replace(/^\//, '') || 'index.html');
    if (!p.startsWith(ROOT) || !fs.existsSync(p)) return r.fulfill({ status: 404, body: 'nf' });
    return r.fulfill({ path: p, contentType: TYPES[path.extname(p)] || 'application/octet-stream' });
  });
  await ctx.addInitScript(([session, last]) => {
    if (window !== window.top || sessionStorage.getItem('seeded')) return;
    const t = new Date().toISOString(), n = new Date(), d = n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
    sessionStorage.setItem('seeded', '1'); if (last) sessionStorage.setItem('qms_last_tab', last);
    sessionStorage.setItem('qms_session', JSON.stringify(Object.assign({ userKey: 'w@t', email: 'w@t', sso: true, token: 'x', loginAt: t, firstLoginAt: t }, session)));
    for (const [p, o] of [['IQC', 'PASS'], ['IQC', 'REJECT'], ['FQC', 'PASS']]) localStorage.setItem('fai_record_' + p + o, JSON.stringify({ isRecord: true, formNo: 'NO-' + p + '-' + o, site: 'SH', process: p, overall: o, savedAt: t, header: { process: p, partno: 'PN-' + p, partname: 'x', date: d, inspector: 'w' }, rows: [] }));
  }, [session, last]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e.stack || e))); page.on('dialog', (d) => d.accept());
  await page.goto(HOST); await page.waitForTimeout(1500);
  return { ctx, page, errors, fr: () => page.frames().find((f) => /qc-report\/entry/.test(f.url())) };
}
const ADMIN = { userName: '測試管理員', isAdmin: true, sysAdmin: true, site: '__admin__', role: 'admin' }, QC = { userName: '測試品檢', site: 'SH', role: 'inspector' };

(async () => {
  const browser = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {});
  try {
    const { ctx, page, errors, fr } = await open(browser, ADMIN, 'mgr');   // 上次停在已經拿掉的那一頁
    const shot = (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, n + '.png') });
    const seen = () => page.evaluate(() => [...document.querySelectorAll('[data-qs-proc]')].filter((b) => b.getClientRects().length).map((b) => b.dataset.qsProc + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join());
    const want = (p) => PROCS.map((x) => x + (x === p ? '*' : '')).join();
    // 點得到＝畫面上那個位置真的是它，沒被切掉或蓋住
    const reach = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => getComputedStyle(e).display !== 'none').every((e) => { e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && e.contains(x); }), sel);

    ok(await page.isVisible('#tab-home') && !(await page.isVisible('#tab-mgr')), '上次停在料號規格管理：改落在工作台');
    ok(!(await page.$('#qs-nav-mgr')) && await page.isVisible('#qs-nav-std') && await page.isVisible('#qs-nav-sys'), '選單沒有料號規格管理，其他管理項目還在');
    ok(!(await page.$('#qs-top')), '沒有頁首');
    // 滑過、按下時按鈕上的字還看得清楚，格子也不動。每種顏色取一顆複製出來量，不必先走到它在的那一頁
    await page.evaluate(() => { const box = document.createElement('div'); box.id = 'btn-probe'; box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;padding:40px;display:flex;gap:20px;align-items:flex-start'; const seen = {};
      document.querySelectorAll('.btn').forEach((b) => { const k = [...b.classList].filter((c) => /^btn/.test(c)).sort().join(' '); if (seen[k]) return; seen[k] = 1; const c = document.createElement('button'); c.type = 'button'; c.className = k; c.textContent = '開啟修改'; c.style.transition = 'none'; box.appendChild(c); });
      for (const k of ['btn btn-blue', 'btn btn-green', 'btn btn-red']) if (!seen[k]) { const c = document.createElement('button'); c.type = 'button'; c.className = k; c.textContent = '開啟修改'; c.style.transition = 'none'; box.appendChild(c); } document.body.appendChild(box); });
    const look = (b) => b.evaluate((e) => { const n = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number), lum = (c) => { const f = n(c).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; }, c = getComputedStyle(e), x = lum(c.color), y = lum(c.backgroundColor), r = e.getBoundingClientRect(); return { ratio: (Math.max(x, y) + .05) / (Math.min(x, y) + .05), box: [r.x, r.y, r.width, r.height].join() }; });
    for (const b of await page.$$('#btn-probe .btn')) {
      const k = await b.getAttribute('class'); await page.mouse.move(2, 2); const rest = await look(b); await b.hover(); const over = await look(b); await page.mouse.down(); const down = await look(b); await page.mouse.up();
      ok(over.ratio >= 4.5 && down.ratio >= 4.5, k + ' 滑過時看不清楚，對比 ' + over.ratio.toFixed(2) + '／按下 ' + down.ratio.toFixed(2)); ok(rest.box === over.box && rest.box === down.box, k + ' 滑過時位置動了');
    }
    ok((await page.$$('#btn-probe .btn')).length >= 4, '四種顏色都量到'); await page.evaluate(() => document.getElementById('btn-probe').remove());
    for (const n of NAV) {
      await page.click('#qs-nav-' + n); await page.waitForTimeout(700); await shot('wide_' + n);
      ok((await seen()) === (n === 'home' || n === 'fai' ? want('IQC') : ''), n + ' 報告種類切換：' + await seen());
      ok(await page.evaluate((n) => document.querySelectorAll('.qs-nav.on').length === 1 && document.getElementById('qs-nav-' + n).classList.contains('on'), n), n + ' 選單標示目前這頁');
      ok(await page.evaluate(() => !/料號規格管理/.test(document.getElementById('main-page').innerText)), n + ' 畫面上沒有提到料號規格管理');
    }
    await page.click('#qs-nav-cpk'); ok(!(await page.isVisible('.logo-bar')), 'CPK 上方沒有別張報告的標題');
    await page.fill('#cpk-partno', 'NO-SPEC'); await page.waitForTimeout(1000);
    for (const [l, t] of [['zh-TW', '料號「NO-SPEC」沒有可帶入的規格，請手動新增量測點'], ['zh-CN', '料号「NO-SPEC」没有可带入的规格，请手动新增量测点'], ['vi', 'Mã vật tư NO-SPEC không có quy cách để tự điền, hãy thêm điểm đo thủ công'], ['th', 'รหัสชิ้นส่วน NO-SPEC ไม่มีสเปกให้ดึง กรุณาเพิ่มจุดวัดเอง'], ['zh-TW', '料號「NO-SPEC」沒有可帶入的規格，請手動新增量測點']]) {
      await page.evaluate((x) => setLang(x), l); await page.waitForTimeout(100); ok((await page.textContent('#cpk-status')) === t, l + ' CPK 提示 ' + await page.textContent('#cpk-status'));
    }

    // 五種報告都能從檢驗填表開始填；工作台選的和填表開的是同一張
    await page.click('#qs-nav-fai'); await page.waitForFunction(() => SF.ready, null, { timeout: 30000 });
    const rep = { IQC: 'IQC', IPQC1: 'FAI', IPQC2: 'IPQC', FQC: 'FQC', OQC: 'OQC' };
    for (const p of [...PROCS.slice(1), 'IQC']) {
      await page.click('#qs-fai-proc [data-qs-proc="' + p + '"]'); await page.waitForTimeout(150);
      ok((await seen()) === want(p) && (await fr().evaluate(() => QcApp.state.r.process)) === rep[p], p + ' 從填表頁開啟 ' + await fr().evaluate(() => QcApp.state.r.process));
    }
    await page.click('#qs-nav-home');
    for (const [p, n] of [['FQC', '1'], ['OQC', '0'], ['IQC', '2']]) {
      await page.click('#tab-home [data-qs-proc="' + p + '"]'); await page.waitForTimeout(80);
      ok((await seen()) === want(p) && (await page.locator('#tab-home .qs-kpi-v').nth(1).textContent()) === n, '工作台 ' + p + ' 今日完成 ' + n);
      ok(await page.evaluate((p) => document.activeElement.dataset.qsProc === p, p), '重畫後焦點還在 ' + p);
    }
    await page.click('#tab-home [data-qs-proc="FQC"]'); await page.click('#tab-home .qs-h-act .qs-btn.pri'); await page.waitForTimeout(200);
    ok(await page.isVisible('#sf-frame') && (await fr().evaluate(() => QcApp.state.r.process)) === 'FQC', '工作台選 FQC，新增檢驗就開 FQC');

    // 使用者選單
    await page.evaluate(() => { document.getElementById('chg-pwd-btn').style.display = ''; });   // 修改密碼只有本機帳號看得到，這裡打開來量版面
    for (const [w, h] of [[1920, 910], [1440, 900], [1280, 560], [900, 700], [390, 844], [360, 640]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(200); const at = w + 'x' + h;
      for (const n of NAV) {
        await page.click('#qs-nav-' + n); await page.waitForTimeout(250); if (w < 901) await shot(w + '_' + n);
        ok(await reach('#qs-avatar-btn'), at + ' ' + n + ' 使用者選單按得到');
        ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at + ' ' + n + ' 整頁沒有橫向捲動');
        if (n === 'home' || n === 'fai') for (const p of PROCS) ok(await reach((n === 'home' ? '#tab-home ' : '#qs-fai-proc ') + '[data-qs-proc="' + p + '"]'), at + ' ' + n + ' ' + p + ' 按得到');
      }
      // 選了最後一種，重畫後仍看得到選中的那顆；捲到下面，使用者選單還在畫面上
      for (const [n, box] of [['home', '#tab-home '], ['fai', '#qs-fai-proc ']]) {
        await page.click('#qs-nav-' + n); await page.click(box + '[data-qs-proc="OQC"]'); await page.waitForTimeout(150);
        ok(await page.evaluate((s) => { const b = document.querySelector(s), r = b.getBoundingClientRect(), g = b.parentElement.getBoundingClientRect(); return r.left >= g.left - 1 && r.right <= g.right + 1; }, box + '[data-qs-proc="OQC"]'), at + ' ' + n + ' 選中的看得到');
        await page.click(box + '[data-qs-proc="IQC"]');
      }
      for (const n of ['fai', 'hist']) { await page.click('#qs-nav-' + n); await page.waitForTimeout(150); await page.evaluate(() => scrollTo(0, 400)); await page.waitForTimeout(80); ok(await page.evaluate(() => { const r = document.getElementById('qs-avatar-btn').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), at + ' ' + n + ' 捲下去後使用者選單還在'); await page.evaluate(() => scrollTo(0, 0)); }
      const b = await page.locator('#qs-avatar-btn').boundingBox();
      ok(w > 900 ? b.x + b.width <= 216 && b.y + b.height > h - 50 : b.x + b.width > w - 20 && b.y < 20, at + ' 位置 ' + JSON.stringify(b));
      await page.click('#qs-nav-fai'); await page.click('#qs-avatar-btn'); await page.waitForTimeout(100); await shot(w + '_menu');
      ok((await page.getAttribute('#qs-avatar-btn', 'aria-expanded')) === 'true' && await reach('#qs-menu .lang-btn, #qs-menu .qs-mi'), at + ' 選單裡每一項都按得到');
      await page.keyboard.press('Escape'); ok(!(await page.isVisible('#qs-menu')), at + ' Esc 收起');
    }
    await page.setViewportSize({ width: 1440, height: 900 }); await page.click('#qs-nav-fai'); await page.click('#qs-avatar-btn');
    await page.mouse.click(1200, 500); await page.waitForTimeout(200); ok(!(await page.isVisible('#qs-menu')), '點報告內容也會收起選單');
    ok((await page.textContent('#qs-user-name')) === '測試管理員' && !/V\d{3}/.test(await page.innerText('body') + await page.title()), '左下角有姓名，畫面和分頁標題都沒有版本號 ' + await page.textContent('#qs-user-name'));
    for (const [id, l, t] of [['zhcn', '报告种类', '工作台'], ['vi', 'Loại báo cáo', 'Bàn làm việc'], ['th', 'ประเภทรายงาน', 'หน้างาน'], ['zhtw', '報告種類', '工作台']]) {
      await page.click('#qs-avatar-btn'); await page.click('#lang-' + id); await page.waitForTimeout(200);
      ok((await page.textContent('#qs-fai-proc .qs-proc-l')) === l && (await page.textContent('#qs-nav-home')) === t && !(await page.isVisible('#qs-menu')), '從選單換語言 ' + id);
    }
    await page.click('#qs-avatar-btn'); await page.click('#logout-btn'); await page.waitForTimeout(800);
    ok(await page.isVisible('#login-screen') && !(await page.isVisible('#main-page')), '登出');
    ok(errors.length === 0, '頁面錯誤：' + errors.slice(0, 3).join(' | ')); await ctx.close();

    const q = await open(browser, QC); ok((await q.page.textContent('#qs-site-chip')) === 'SH' && (await q.page.textContent('#qs-user-name')) === '測試品檢', '左下角有廠區和姓名');
    ok(!(await q.page.$('#qs-nav-mgr')) && q.errors.length === 0, '一般帳號也沒有料號規格管理 ' + q.errors.join()); await q.ctx.close();
    const s = await open(browser, Object.assign({ isSupplier: true, supplierCode: 'S1' }, QC)); await s.page.click('#qs-nav-fai'); await s.page.click('#qs-fai-proc [data-qs-proc="OQC"]');
    ok(await s.page.isVisible('#info-grid') && (await s.page.evaluate(() => currentProcess)) === 'OQC' && s.errors.length === 0, '供應商的原版表單也能換報告種類 ' + s.errors.join()); await s.ctx.close();
  } catch (e) { fails++; console.log('  CRASH', e.stack); }
  await browser.close();
  console.log(fails ? 'FAILED ' + fails + '/' + checks : 'PASSED ' + checks + '/' + checks + ' checks'); process.exit(fails ? 1 : 0);
})();

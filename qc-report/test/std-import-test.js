/*
 * 檢驗標準的測試：選用規則、匯入（管理頁 standards.html）、填表頁 entry.html 依料號帶入。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SIP=<SIP.pdf>] [SIP_SIDEWAYS=<橫躺的 SIP.pdf>] [DRAWING=<圖紙.pdf>] node qc-report/test/std-import-test.js
 * 規格文字解析一定會測；真的 PDF 不進版控，預設找 Resource/ 裡的 ZX2700QF，沒有就跳過瀏覽器那段。
 */
'use strict';
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..'), SIPJS = require(path.join(ROOT, 'lib/sip.js')), DWG = require(path.join(ROOT, 'lib/drawing.js'));
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
const show = (s) => SIPJS.parseSpec(s).map((i) => i.kind === 'qual' ? 'QUAL' + (i.flags.length ? '!' : '') : [i.label, i.lsl, i.usl, i.unit].join(' ')).join(' | ');
const same = (s, w) => ok(show(s) === w, s + '\n     得到 ' + show(s) + '\n     應為 ' + w);

console.log('• 規格文字 → 上下限');
same('上推/下推：1.2~2.8kgf', '上推 1.2 2.8 kgf | 下推 1.2 2.8 kgf');
same('前傾：-5.0±1°；後仰：21±1°', '前傾 -6 -4 ° | 後仰 20 22 °');
same('左/右推：0.6~1.2kgf；左/右旋：20°±1°', '左推 0.6 1.2 kgf | 右推 0.6 1.2 kgf | 左旋 19 21 ° | 右旋 19 21 °');
same('单体规格：R边：30-32kgf；双边：62~66kgf', 'R边 30 32 kgf | 双边 62 66 kgf');
same('方板天側到鐵卡勾距離：2*121.27±0.15mm', '方板天側到鐵卡勾距離 121.12 121.42 mm');
same('正面规格0.8+0.2/-0mm;反面规格0.3+0.2/-0mm', '正面 0.8 1 mm | 反面 0.3 0.5 mm');
same('0~-0.2mm', ' -0.2 0 mm');
same('-0.3~+0.3mmA狀態 -0.3~0.7mm B狀態', 'A狀態 -0.3 0.3 mm | B狀態 -0.3 0.7 mm');
same('2.0°±1°', ' 1 3 °');
same('左右高低差：≤6mm', '左右高低差 0 6 mm');
same('支架：2.3kg±5%；底盘：0.7kg±5%', '支架 2.185 2.415 kg | 底盘 0.665 0.735 kg');
same('咬花件(黑色咬花MT11015)：2-4°；喷漆件：14-20°', '咬花件(黑色咬花MT11015) 2 4 ° | 喷漆件 14 20 °');
same('参照SFQI-QC19外观检验标准', 'QUAL'); same('面板重量：6.0 KG', 'QUAL!');
same('左/右高低差规格：+90°~+92°/-90°~-92°', '左高低差 90 92 ° | 右高低差 -92 -90 °');
same('-0.3~+0.2A狀態 -0.3+~0.7B狀態', 'A狀態 -0.3 0.2  | B狀態 -0.3 0.7 ');
same('方板天側到鐵卡勾距離120.9+/-0.1mm', '方板天側到鐵卡勾距離 120.8 121 mm');   // the drawing writes ± as +/-

console.log('• SIP 版面：少了左框線、編號和間隙表畫成圖、繁簡重複');
(() => {
  // a made-up page: the table on the right, the GAP & STEP list on the left
  const text = (s, cx, cy, size) => { const z = size || 10, w = s.length * z * 0.6; return { s, x: cx - w / 2, y: cy + z * 0.35, w, size: z, rot: false, dir: 0, cx, cy }; };
  const page = (ocr) => {
    const g = { w: 1000, h: 700, rotation: 270, texts: [], v: [], hl: [], d: [] }, t = (...a) => g.texts.push(text(...a));
    // the left edge of the table (x 500) has no line of its own, only the ends of the rows
    [540, 600, 800, 860, 900, 940, 970].forEach((x) => g.v.push([x, 100, 480])); g.v.push([570, 240, 480]); g.v.push([970, 0, 700]);
    [60, 100, 140, 200, 240, 480].forEach((y) => g.hl.push([y, 500, 970])); [170, 280, 320, 360, 400, 440].forEach((y) => g.hl.push([y, 540, 900]));
    t('首件/成品/出貨檢驗規範', 500, 30); t('檢驗項目', 570, 120); t('檢驗標準', 700, 120); t('方法', 830, 120); t('抽樣數', 880, 120); t('MA', 920, 120); t('MI', 955, 120); t('單位', 100, 650); t('mm', 140, 650);
    t('外觀', 520, 170); t('油污/水漬', 570, 155); t('不允許有', 700, 155); t('油污/水渍', 570, 185); t('不允许有', 700, 185); t('▲', 920, 170);
    t('功能', 520, 220); t('異音', 570, 220); t('無', 700, 220); t('▲', 920, 220);
    t('尺寸', 520, 350); t('圖面上的說明文字', 250, 350); t('螺絲不可', 250, 250); t('脫落', 250, 265); t('1.卡勾不可歪斜', 250, 285); t('無刮傷', 250, 400);
    [500, 530].forEach((y) => g.hl.push([y, 500, 970])); [540, 600, 900, 940].forEach((x) => g.v.push([x, 500, 530])); t('實配', 520, 515); t('組裝檢測', 570, 515); t('實際組裝3PCS檢測確認', 750, 515); t('▲', 955, 515); t('▲', 920, 350); ['目視', '目视'].forEach((s, i) => t(s, 830, 155 + i * 30));
    [['①', '尺寸', '120.9±0.1(左.右两铁卡勾)'], ['②', '尺寸', '177.0±0.3'], ['', '尺寸', '32.5±0.1'], ['', '外觀', '無刮傷'], ['⑤', 'GAP&STEP', '依附表規格檢查'], ['⑥', '尺寸', '8±1']].forEach(([n, a, b], i) => { const y = 260 + i * 40; if (n) t(n, 555, y); t(a, 585, y, 8); t(b, 700, y); });
    [40, 80, 220, 300, 380, 460].forEach((x) => g.v.push([x, 500, 620])); [500, 520, 540, 560, 580, 600, 620].forEach((y) => g.hl.push([y, 40, 460]));
    g.v = g.v.map((l) => (l[0] === 300 || l[0] === 380 ? [l[0], 500, 600] : l)); g.d.push([300, 560, 380, 580]);
    ['甲件&乙件', '乙件&丙件', '丙件&丁件', '丁件&戊件', '戊件合模線'].forEach((s, i) => t(s, 150, 530 + i * 20));
    if (ocr) ocr(g); return g;
  };
  const run = (g) => SIPJS.parse([g], 'x.pdf'), raw = page(), first = run(raw);
  ok(first.items.every((i) => /^(外觀|功能|尺寸|實配|圖面註記)$/.test(i.group)), '分組不混入圖面文字 ' + first.items.map((i) => i.group).join());
  ok(first.items.filter((i) => /油污/.test(i.name)).length === 1, '繁簡同一句只留一項');
  // two pages: the notes of the first page's picture stand at the end of the first page, not after the last page
  const pp2 = SIPJS.parse([page(), page((g) => { g.texts.find((x) => x.s === '177.0±0.3').s = '188.0±0.3'; g.texts.find((x) => x.s === '實際組裝3PCS檢測確認').s = '实际组装3PCS检测确认'; })], 'x.pdf'), tp = pp2.items.map((i) => i.pi);
  ok(tp.indexOf(1) > 0 && tp.every((p, n) => !n || p >= tp[n - 1]), '頁次不往回跳 ' + tp.join(''));
  ok(pp2.items.filter((i) => i.pi === 0).slice(-1)[0].group === '圖面註記' && pp2.items[tp.indexOf(1) - 1].group === '圖面註記', '圖面註記排在自己那一頁的最後 ' + pp2.items.map((i) => i.pi + (i.group === '圖面註記' ? 'n' : '')).join(' '));
  ok(pp2.items.filter((i) => /3PCS/.test(i.spec)).length === 1, '另一頁用簡體寫的同一句併成一項 ' + pp2.items.filter((i) => /3PCS/.test(i.spec)).map((i) => i.pi + i.spec).join());
  const asm = first.items.find((i) => /^組裝檢測/.test(i.name)); ok(asm && asm.cls === 'MI' && asm.samp === '3PCS' && asm.group === '實配', '表格下面的組裝檢測也是一項 ' + JSON.stringify(asm));
  const side = first.items.filter((i) => i.group === '圖面註記'); ok(side.map((i) => i.name).join('|') === '螺絲不可 / 脫落|卡勾不可歪斜' && side.every((i) => i.flags.includes('from-picture') && !i.cls), '圖旁邊的要求預設帶入，表裡已有的不重複 ' + side.map((i) => i.name).join('|'));
  ok(first.notes.map((n) => n.s).join('|').includes('圖面上的說明文字'), '不是要求的文字留在下面');
  ok(first.unread.map((u) => u.kind).join() === 'no,no,gap', '要再看一次的地方 ' + JSON.stringify(first.unread));
  const box = first.unread[2].box; ok(box.l === 40 && box.r === 460 && box.t === 500 && box.b === 620, '間隙表的範圍 ' + JSON.stringify(box));
  // ink: the third row has a drawn number, the fourth has none; in the list one cell is struck through and one cannot be read
  const R = (s, cx, cy) => ({ s, x: cx - s.length * 3, y: cy - 6, w: s.length * 6, h: 12 }), read = [R('GAP', 260, 510), R('STEP', 340, 510), R('B', 60, 550), R('C', 60, 570), R('D', 60, 590), R('0.1~0.5', 260, 530), R('0.1~', 255, 530), R('0~-0.2', 340, 530), R('甲件不可高於乙件', 420, 530), R('0~0.3', 260, 550), R('0.2~0.8', 260, 570), R('0~0.2', 260, 590), R('0-0.06', 340, 610)];
  const ink = (c) => (c.l === 540 ? c.t === 320 : c.l === 40 || (c.l === 300 && (c.t === 540 || c.t === 560)));
  first.unread.forEach((u) => SIPJS.fill(raw, u, u.kind === 'gap' ? read : [], ink)); const d2 = run(raw), got = d2.items.filter((i) => /^⑤/.test(i.no)).map((i) => [i.no, i.name, i.lsl, i.usl].join(' '));
  ok(got.join('|') === '⑤A GAP 甲件&乙件 0.1 0.5|⑤A STEP 甲件&乙件 -0.2 0|⑤A 甲件&乙件:甲件不可高於乙件  |⑤B GAP 乙件&丙件 0 0.3|⑤B STEP 乙件&丙件  |⑤C GAP 丙件&丁件 0.2 0.8|⑤D GAP 丁件&戊件 0 0.2|⑤E 戊件合模線 0 0.06', '間隙表逐列讀出；畫斜線的略過；有東西但讀不出的留空白上下限 ' + JSON.stringify(got));
  ok(d2.items.filter((i) => /^⑤/.test(i.no) && i.usl != null).every((i) => i.flags.includes('ocr-check')), '辨識出來的數字都標示要核對'); ok(!d2.unread.length, '看過一次就不再看');
  const n = (v) => d2.items.find((i) => i.nominal === v); ok(n(32.5).no === '③' && n(32.5).flags.includes('no-guess') && d2.items.find((i) => /刮傷/.test(i.name)).no === '', '畫成圖的編號依順序補，空白的不補');
  ok(n(177).unit === 'mm' && n(8).unit === 'mm', '頁面寫了單位 mm 就用 mm');
  // writing that the file holds as a drawing, read by recognition: it joins the sentence, and the item says so
  const dr = run(page((g) => {
    const t6 = g.texts.find((t) => t.s === '8±1'); t6.s = '螺絲強度≥'; t6.w = 30; t6.x = 685;
    g.texts.push(Object.assign(text('8kgf', 730, t6.cy), { drawn: true, ocr: true }));
    g.v.push([600, 60, 100]); g.texts.push(text('料號', 550, 80), Object.assign(text('Base: 6E.9GN02.001/SAS.0997709.11G', 780, 80), { drawn: true, ocr: true }));
  }));
  const dk = dr.items.find((i) => /螺絲強度/.test(i.spec)) || { flags: [] };
  ok(dk.spec === '螺絲強度≥8kgf' && dk.lsl === 8 && dk.flags.includes('drawn-text'), '畫成圖的「8kgf」接回原句並標示 ' + JSON.stringify([dk.spec, dk.lsl, dk.flags]));
  ok(run(page((g) => { g.texts.push(text('GAP', 260, 510), text('STEP', 340, 510), text('0.1~0.5', 260, 530), text('（內部管控）', 420, 530)); })).notes.some((n) => n.s === '甲件&乙件：（內部管控）'), '間隙表裡不是要求的備註留成說明，不丟掉');
  // a list with GAP alone, known by the heading "位置"; one row line is missing in the column of the letters
  const g1 = run(page((g) => {
    g.hl = g.hl.map((l) => (l[0] === 540 && l[1] === 40 ? [540, 80, 460] : l));
    g.texts.push(text('位置', 150, 510), text('GAP', 260, 510), text('0.5±0.3mm', 260, 530), text('0.5~1.1mm', 260, 550), text('A', 60, 530), text('B', 60, 550));
  })), gi = (d, re) => d.items.find((i) => re.test(i.name)) || {};
  ok(gi(g1, /^GAP 甲件&乙件$/).lsl === 0.2 && gi(g1, /^GAP 甲件&乙件$/).usl === 0.8 && gi(g1, /^GAP 乙件&丙件$/).lsl === 0.5 && gi(g1, /^GAP 乙件&丙件$/).usl === 1.1 && !g1.items.some((i) => /^STEP /.test(i.name) || /依附表/.test(i.spec)),
    '只有 GAP 一欄的附表也展開成列 ' + JSON.stringify(g1.items.filter((i) => /GAP/.test(i.name)).map((i) => [i.no, i.name, i.lsl, i.usl])));
  ok(gi(g1, /^GAP 甲件&乙件$/).no === '⑤A' && gi(g1, /^GAP 乙件&丙件$/).no === '⑤B', '代號那一欄少一條列線，各列還是各取自己的代號 ' + [gi(g1, /^GAP 甲件/).no, gi(g1, /^GAP 乙件/).no]);
  ok(run(page((g) => { g.texts.push(text('GAP', 260, 510), text('0.5±0.3mm', 260, 530)); })).items.some((i) => /依附表/.test(i.spec)), '沒有「位置」表頭、只有 GAP 一個字，不當成附表');
  // headings with their unit, the letter of the row after its name, a range written with a hyphen
  const g2 = run(page((g) => {
    g.texts.find((t) => t.s === '甲件&乙件').s = '甲件&乙件(A)';
    g.texts.push(text('GAP(mm)', 260, 510), text('STEP(mm', 340, 510), text('0.1-0.5', 260, 530));
  }));
  ok(gi(g2, /^GAP 甲件&乙件$/).no === '⑤A' && gi(g2, /^GAP 甲件&乙件$/).lsl === 0.1 && gi(g2, /^GAP 甲件&乙件$/).usl === 0.5, '表頭寫「GAP(mm)」、代號寫在名稱後面「(A)」、範圍用「-」 ' + JSON.stringify(g2.items.filter((i) => /甲件&乙件/.test(i.name)).map((i) => [i.no, i.name, i.lsl, i.usl])));
  ok(dr.items.filter((i) => i.flags.includes('drawn-text')).length === 1 && !first.items.some((i) => i.flags.includes('drawn-text')), '只有含圖形文字的那一項標示');
  ok(dr.products.length === 1 && dr.products[0].nos.includes('SAS.0997709.11G') && dr.warnings.some((w) => w.k === 'partDrawn') && !first.warnings.some((w) => w.k === 'partDrawn'), '畫成圖的料號讀得到，並提醒核對 ' + JSON.stringify([dr.products, dr.warnings.map((w) => w.k)]));
  const two = page((g) => { g.texts.push(text('料號', 50, 80), text('Riser:SAS.1G', 200, 75), text('Base:SAS.2G', 200, 88)); g.v.push([100, 60, 100]); [60, 100].forEach((y) => g.hl.push([y, 0, 500])); g.v.push([400, 60, 100]); }), d3 = run(two), m = (v) => d3.items.find((i) => i.nominal === v);
  ok(m(120.9).applies.join() === 'Riser,Base' && m(120.9).flags.includes('applies-guess') && !m(120.9).flags.includes('applies-open'), '卡勾的尺寸兩個料號都帶，只標示可能只適用支架 ' + JSON.stringify(m(120.9).applies));
  // the drawing: balloons 1, 2 and 9 as text, a lone number above a sentence, a dimension written along the drawing, a bag
  const pic = page((g) => { const tt = (...a) => g.texts.push(text(...a)); tt('1', 100, 180, 14); tt('2', 180, 180, 14); tt('2', 300, 190, 14); tt('9', 400, 180, 14); tt('8', 120, 430, 14); tt('倒角处不可有毛刺', 120, 450);
    tt('规格：珍珠棉袋 L650xW350', 300, 440); g.texts.push(Object.assign(text('99.9±0.1', 420, 300), { rot: true }), Object.assign(text('177.0+/-0.3', 440, 300), { rot: true })); }), d4 = run(pic), q = (re) => d4.items.find((i) => re.test(i.name)) || { flags: [], at: [] };
  ok(d4.figs.length === 1 && d4.figs[0].box.l === 0 && d4.figs[0].box.r <= 540 && d4.figs[0].box.t >= 60 && d4.figs[0].box.b <= 700, '每頁一張附圖：表格左邊的圖面 ' + JSON.stringify(d4.figs));
  const b1 = d4.items.find((i) => i.no === '①'), b2 = d4.items.find((i) => i.no === '②'), b6 = d4.items.find((i) => i.no === '⑥');
  ok(b1.at.length === 1 && b2.at.length === 2 && b2.at.every((p) => p[0] > 0 && p[0] < 1 && p[1] > 0 && p[1] < 1) && !b1.flags.includes('no-balloon'), '球標號碼對到表格的項目，記下在圖上的位置 ' + JSON.stringify([b1.at, b2.at]));
  ok(b6.flags.includes('no-balloon') && !b6.at.length, '表格有、圖上讀不到的球標要標示'); ok(d4.warnings.some((w) => w.k === 'balloonNoRow' && /⑨/.test(w.page) && !/①|②/.test(w.page)), '圖上有、表格沒有的球標要提示 ' + JSON.stringify(d4.warnings));
  ok(first.warnings.some((w) => w.k === 'balloonPicture') && !first.items.some((i) => i.flags.includes('no-balloon')), '球標都畫成圖時只提示一次，不逐項標');
  ok(q(/^倒角处不可有毛刺$/).flags.includes('from-picture') && !d4.items.some((i) => /^8 /.test(i.name)), '球標數字不黏進圖旁的文字'); ok(q(/珍珠棉袋/).group === '圖面註記', '包裝袋規格也是一項');
  ok(q(/^99\.9±0\.1$/).flags.includes('fig-differs') && q(/^99\.9/).at.length === 1 && !d4.items.some((i) => /177\.0\+/.test(i.name)), '圖上的尺寸：表格有同值就不重複，沒有就帶入並標示 ' + JSON.stringify(d4.items.filter((i) => i.group === '圖面註記').map((i) => i.name))); ok(m(177).applies.join() === 'Riser,Base' && m(177).flags.includes('applies-open'), '看不出來的兩個都帶並標示');
  // the same page read from a picture (a scan): everything is marked for a look at the paper, and a bare digit is no balloon
  const sc = run(page((g) => { g.scan = true; g.texts.push(text('9', 400, 180, 14), text('①', 100, 180, 14)); }));
  ok(sc.warnings[0].k === 'scanned' && sc.items.length === first.items.length && sc.items.every((i) => i.flags.includes('scan-read')), '掃描頁：每一項都標示要對照原檔，最前面提示一次 ' + JSON.stringify([sc.warnings, sc.items.length, first.items.length, sc.items.filter((i) => !i.flags.includes('scan-read')).map((i) => i.name), sc.items.map((i) => i.name).filter((n) => !first.items.some((j) => j.name === n))]));
  ok(sc.items.find((i) => i.no === '①').at.length === 1 && !sc.warnings.some((w) => w.k === 'balloonNoRow'), '掃描頁：圖上圈起來的號碼才是球標，單獨的數字不算 ' + JSON.stringify(sc.warnings));
  // two lines of one page with the same dimension and no number read: two items, not one
  const twice = run(page((g) => { g.scan = true; g.texts = g.texts.filter((t) => t.s !== '②'); g.texts.forEach((t) => { if (t.s === '177.0±0.3') t.s = '32.5±0.1'; }); }));
  ok(twice.items.filter((i) => i.spec === '32.5±0.1').length === 2, '同一頁兩列尺寸相同是兩個量測位置，不合併 ' + JSON.stringify(twice.items.filter((i) => /32\.5/.test(i.spec)).map((i) => [i.no, i.spec])));
  // recognition lost the "~" of a range: put back where only one place fits, and the item is marked; a date is left alone
  const lost = (s) => run(page((g) => { g.scan = true; g.texts.forEach((t) => { if (t.s === '8±1') t.s = s; }); })).items.find((i) => i.no === '⑥');
  const m1 = lost('0.61.2'), m2 = lost('10.512.5mm'), m3 = lost('2025.05.23'), m4 = lost('-90°-92°');
  ok(m1.lsl === 0.6 && m1.usl === 1.2 && m1.flags.includes('ocr-check') && m2.lsl === 10.5 && m2.usl === 12.5, '掃描頁：讀丟的 ~ 只有一種補法時補回並標示 ' + JSON.stringify([m1.lsl, m1.usl, m1.flags, m2.lsl, m2.usl]));
  ok(m3.kind !== 'quant' || m3.lsl == null, '掃描頁：日期不當成範圍 ' + JSON.stringify([m3.kind, m3.lsl, m3.usl, m3.spec]));
  ok(m4.lsl === -92 && m4.usl === -90 && m4.flags.includes('ocr-check'), '掃描頁：兩個角度中間的 ~ 也補回 ' + JSON.stringify([m4.lsl, m4.usl, m4.spec]));
  // a second page that says the same thing, read with a letter wrong: one item - but only where the page's part number was read
  const again = (part, o) => page((g) => { g.scan = true; g.texts.forEach((t) => { if (t.s === '實際組裝3PCS檢測確認') t.s = '實際組装3PCS檢測確忍'; }); if (part) { g.texts.push(text('料號', 50, 80), text(part, 200, 80)); g.v.push([100, 60, 100], [400, 60, 100]); [60, 100].forEach((y) => g.hl.push([y, 0, 500])); } if (o) o(g); });
  const p1 = () => page((g) => { g.scan = true; g.texts.push(text('料號', 50, 80), text('SAS.1G', 200, 80)); g.v.push([100, 60, 100], [400, 60, 100]); [60, 100].forEach((y) => g.hl.push([y, 0, 500])); });
  const cnt = (d) => d.items.filter((i) => /^組裝檢測/.test(i.name)).length;
  ok(cnt(SIPJS.parse([p1(), again('SAS.1G')], 'x.pdf')) === 1, '掃描頁：別頁重複的句子差一兩個字還是同一項');
  ok(cnt(SIPJS.parse([p1(), again('')], 'x.pdf')) === 2, '掃描頁：料號沒讀到的那一頁不合併，寧可多不可少');
  ok(cnt(SIPJS.parse([p1(), again('SAS.1G', (g) => g.texts.forEach((t) => { if (/^實際組/.test(t.s)) t.s = '實際組装5PCS檢測確忍'; }))], 'x.pdf')) === 2, '掃描頁：數字不同就是兩項');
})();

console.log('• 掃描檔：格線、歪斜、文字整理、表頭');
(() => {
  const SCAN = require(path.join(ROOT, 'lib/scan.js')), W = 800, H = 600, K = 2;
  const paper = () => ({ width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) });
  const dot = (im, x, y, v) => { if (x >= 0 && y >= 0 && x < W && y < H) { const k = (y * W + x) * 4; im.data[k] = im.data[k + 1] = im.data[k + 2] = v; } };
  const hline = (im, y, x0, x1, v, th, slope, gapEvery) => { for (let x = x0; x <= x1; x++) if (!gapEvery || x % gapEvery > 2) for (let t = 0; t < th; t++) dot(im, x, Math.round(y + (slope || 0) * (x - x0)) + t, v); };
  const vline = (im, x, y0, y1, v, th) => { for (let y = y0; y <= y1; y++) for (let t = 0; t < th; t++) dot(im, x + t, y, v); };
  // a table: a frame, a column, three rows - the middle row line is a grey hairline that noise has broken up
  const im = paper();
  [40, 200, 400, 558].forEach((y) => hline(im, y, 40, 760, 0, 3)); hline(im, 300, 40, 760, 230, 1, 0, 40);
  [40, 300, 758].forEach((x) => vline(im, x, 40, 560, 0, 3));
  vline(im, 120, 200, 300, 0, 2);          // the side of a small cell: from line to line
  vline(im, 500, 206, 296, 0, 2);          // the stroke of a letter: stops short of both lines
  for (let y = 420; y <= 520; y++) hline(im, y, 550, 650, 0, 1);   // a filled shape
  const L = SCAN.lines(im, K), near = (list, pos, len) => list.some((l) => Math.abs(l[0] - pos) <= 1.5 && l[2] - l[1] >= len);
  ok([20.5, 100.5, 200.5, 279.5].every((y) => near(L.hl, y, 350)) && [20.5, 150.5, 379.5].every((x) => near(L.v, x, 250)), '框線、欄線、列線都找到 ' + JSON.stringify([L.hl, L.v]));
  ok(near(L.hl, 150, 350), '淡灰、被雜訊打斷的細線也算一條線 ' + JSON.stringify(L.hl));
  ok(near(L.v, 60.5, 45) && !L.v.some((l) => Math.abs(l[0] - 250.5) < 4), '小格子的邊接到線才算；字的筆劃沒碰到線不算 ' + JSON.stringify(L.v));
  ok(!L.v.some((l) => l[0] > 272 && l[0] < 328 && l[1] > 205) && !L.hl.some((l) => l[0] > 207 && l[0] < 263 && l[1] > 270), '塗滿的色塊不是線');
  const cut = paper(); [100, 200].forEach((y) => hline(cut, y, 100, 500, 0, 2)); [100, 300, 500].forEach((x) => vline(cut, x, 100, 200, 0, 2));
  for (let x = 108; x < 294; x++) dot(cut, x, Math.round(194 - (x - 108) * 86 / 186), 0), dot(cut, x, Math.round(195 - (x - 108) * 86 / 186), 0);
  hline(cut, 150, 330, 470, 0, 3);
  const LC = SCAN.lines(cut, K); ok(LC.struck({ l: 50, r: 150, t: 50, b: 100 }) && !LC.struck({ l: 150, r: 250, t: 50, b: 100 }), '斜線劃掉的格子認得出來，有字的格子不算');
  const c = { l: 150.5, r: 379.5, t: 100.5, b: 150 }; ok(L.count(c, 2).n > 0 && L.count({ l: 21, r: 59, t: 101, b: 149 }, 2).n === 0, '格子裡有沒有墨水：有筆劃的格子有，空格子沒有');
  // the page lies half a degree askew
  const sk = paper(); [60, 140, 220, 300, 380, 460, 540].forEach((y) => hline(sk, y, 30, 770, 0, 2, Math.tan(0.5 * Math.PI / 180)));
  const st = paper(); [60, 140, 220, 300, 380, 460, 540].forEach((y) => hline(st, y, 30, 770, 0, 2));
  ok(Math.abs(SCAN.skew(sk) - 0.5) <= 0.08 && SCAN.skew(st) === 0, '歪半度量得出來，沒歪就是 0：' + SCAN.skew(sk) + ' / ' + SCAN.skew(st));
  // what recognition read: the two readings of one place, a weak reading, and the usual misreadings
  const R = (s, x, y, w, o) => Object.assign({ s, score: 0.95, x, y, w, h: 30, rot: 0 }, o);
  const tx = SCAN.texts([R('2°土0.1°（左.右）', 100, 100, 300), R('2°土0.1', 100, 102, 180, { cut: true }), R('SAS. 0982002. 12G', 100, 200, 300), R('Vesa121.6±0.1', 100, 300, 260), R('gap', 100, 400, 60), R('+90°~+92^°', 400, 400, 200), R('??', 500, 100, 50, { score: 0.3 })], K).map((t) => t.s);
  ok(tx.join('|') === '2°±0.1°（左.右）|SAS.0982002.12G|Vesa 121.6±0.1|+90°~+92°|GAP', '重疊的讀法留完整的；土→±、料號裡的空白、黏住的數字都整理 ' + tx.join('|'));
  const one = (s) => SCAN.texts([R(s, 100, 100, 300)], K)[0].s;
  ok(one('0.6^1.2kgf') === '0.6∼1.2kgf' && one('-5.0^±1°') === '-5.0°±1°' && one('Al.0') === 'A1.0', '「^」是讀壞的 ~ 或 °，「Al.0」是 A1.0 ' + [one('0.6^1.2kgf'), one('-5.0^±1°'), one('Al.0')].join('|'));
  ok(one('-90°^-92°') === '-90°∼-92°' && one('左右角度土38±2°') === '左右角度±38±2°' && one('Gap为Omm') === 'Gap为0mm', '「°^-」「土38」「Omm」 ' + [one('-90°^-92°'), one('左右角度土38±2°'), one('Gap为Omm')].join('|'));
  ok(one('下壓：1.6~2.8kgf：上拉：1.2~2.8kgf：行程：110±5mm') === '下壓：1.6~2.8kgf；上拉：1.2~2.8kgf；行程：110±5mm', '數值後面、下一個名稱前面的冒號是分號 ' + one('下壓：1.6~2.8kgf：上拉：1.2~2.8kgf：行程：110±5mm'));
  ok(SCAN.head([{ s: '文件编號' }, { s: '料号' }]) && SCAN.head([{ s: '包装檢驗規範' }]) && !SCAN.head([{ s: 'DETAIL A' }, { s: 'SCALE 2:1' }]), '從頁首認得出是不是 SIP');
  // the head of the table with letters missing: the labels are put back, and the columns are known
  const text = (s, cx, cy) => ({ s, x: cx - s.length * 3, y: cy + 4, w: s.length * 6, size: 10, rot: false, dir: 0, cx, cy });
  const pg = { w: 1000, h: 700, texts: [], v: [], hl: [] }; [500, 540, 600, 800, 860, 900, 940, 970].forEach((x) => pg.v.push([x, 100, 480])); [100, 140, 200, 480].forEach((y) => pg.hl.push([y, 500, 970]));
  pg.texts.push(text('别', 520, 120), text('驗目', 570, 120), text('驗標', 700, 120), text('方法', 830, 120), text('抽數', 880, 120), text('MA', 920, 120), text('MI', 955, 120), text('外', 520, 160), text('油污', 570, 170));
  SCAN.fix(pg); const at = (x) => pg.texts.filter((t) => Math.abs(t.cx - x) < 25 && Math.abs(t.cy - 120) < 12).map((t) => t.s).join('');
  ok(pg.head && pg.head.kind === 'A' && [at(520), at(570), at(700), at(880)].join('|') === '類別|檢驗項目|檢驗標準|抽樣數', '表頭缺字補回，欄位認得出來 ' + JSON.stringify([pg.head, at(520), at(570), at(700), at(880)]));
  ok(pg.texts.some((t) => t.s === '外觀'), '直排的分組名缺字也補回 ' + pg.texts.map((t) => t.s).join());
  // a page with text of its own: writing that is a drawing is ink where no text stands
  const U = paper(), fill = (x0, y0, x1, y1) => { for (let y = y0 * K; y < y1 * K; y++) hline(U, y, x0 * K, x1 * K - 1, 0, 1); };
  const word = (x0, x1, y0, y1) => { for (let x = x0; x + 6 <= x1; x += 9) fill(x, y0, x + 6, y1); };
  const up = { w: 400, h: 300, texts: [text('螺絲強度≥', 60, 40)], d: [[300, 108, 380, 134]],
    hl: [20, 60, 100, 140].map((y) => [y, 20, 380]), v: [[20, 20, 140], [200, 20, 60], [380, 20, 140], [50, 100, 140], [300, 100, 140], [103, 34, 46]] };
  up.hl.forEach((l) => hline(U, l[0] * K, l[1] * K, l[2] * K, 0, 2)); up.v.slice(0, 5).forEach((l) => vline(U, l[0] * K, l[1] * K, l[2] * K, 0, 2));
  hline(U, 80 * K, 20 * K, 380 * K, 0, 2);                     // a row line that is not among the lines of the file
  word(45, 75, 35, 45);                                        // the text of the file, as it is printed
  word(100, 134, 34, 46);                                      // "8kgf" drawn after it; [103, 34, 46] is the stem of one of its letters
  word(220, 344, 24, 36); word(220, 344, 37, 49); fill(250, 36, 251, 37);   // two lines of a part number that touch in one place
  word(30, 60, 64, 76);                                        // in the upper half of the row that the missing line cuts
  fill(31, 113, 39, 127);                                      // the letter of a row, in a narrow cell
  for (let x = 302; x <= 378; x++) fill(x, Math.round(133 - (x - 302) * 24 / 76), x + 1, Math.round(133 - (x - 302) * 24 / 76) + 1);   // the stroke through an empty cell
  word(30, 84, 200, 212);                                      // beside the drawing: no cell of the form
  const ub = SCAN.untexted(up, U, K, []).sort((a, b) => a.t - b.t || a.l - b.l), bx = (b) => [b.l, b.t, b.r, b.b].join();
  ok(ub.length === 5, '有墨跡沒文字的地方框出 5 處（檔案文字、斜線、圖面旁不算） ' + ub.map(bx).join(' | '));
  ok(ub[0] && ub[0].l >= 218 && ub[0].b <= 37 && ub[2] && ub[2].l >= 218 && ub[2].t >= 36 && ub[2].b >= 48, '黏在一起的兩行切成兩行 ' + [ub[0], ub[2]].map(bx).join(' | '));
  ok(ub[1] && ub[1].l >= 98 && ub[1].r <= 136 && ub[1].beside && !ub[1].narrow, '接在檔案文字後面的那一段，筆畫不把它切開 ' + JSON.stringify(ub[1]));
  ok(ub[3] && ub[3].b <= 78 && !ub[3].beside && ub[4] && ub[4].narrow, '被補上的列線切開的上半格；窄格裡的列代號 ' + JSON.stringify(ub.slice(3)));
  ok(up.hl.some((l) => Math.abs(l[0] - 80) <= 1 && l[1] <= 24 && l[2] >= 376) && !up.v.some((l) => l[0] === 103) && up.v.length === 5, '檔案沒給的列線補進去，字的筆畫從格線裡拿掉 ' + JSON.stringify(up.hl.slice(4)) + ' ' + up.v.length);
  const skip = SCAN.untexted(Object.assign({}, up, { hl: up.hl.slice(), v: up.v.slice() }), U, K, [{ l: 200, t: 20, r: 380, b: 60 }]);
  ok(skip.length === 3, '整塊另外讀的範圍不重複框 ' + skip.length);
  // a row line the file does not list, under the boxes of the text above and below it; thin tall signs ("(", "1")
  const T2 = paper(), f2 = (x0, y0, x1, y1) => { for (let y = y0 * K; y < y1 * K; y++) hline(T2, y, x0 * K, x1 * K - 1, 0, 1); };
  const wide = (cy) => ({ s: '甲乙丙丁', x: 30, y: cy + 6, w: 340, size: 16, rot: false, dir: 0, cx: 200, cy });
  const tp = { w: 400, h: 300, texts: [wide(48), wide(72)], d: [], hl: [20, 100, 140].map((y) => [y, 20, 380]), v: [[20, 20, 140], [380, 20, 140]] };
  tp.hl.forEach((l) => hline(T2, l[0] * K, l[1] * K, l[2] * K, 0, 2)); tp.v.forEach((l) => vline(T2, l[0] * K, l[1] * K, l[2] * K, 0, 2));
  hline(T2, 60 * K, 20 * K, 380 * K, 0, 2);                      // the line between the two rows of text
  f2(100, 112, 102, 128); for (let x = 106; x + 6 <= 142; x += 9) f2(x, 114, x + 6, 126);   // a thin sign, then a word
  f2(250, 112, 252, 128);                                        // a thin sign that stands alone
  const tb = SCAN.untexted(tp, T2, K, []);
  ok(tp.hl.some((l) => Math.abs(l[0] - 60) <= 1.5 && l[1] <= 24 && l[2] >= 376), '兩列文字中間、檔案沒給的列線也補得到 ' + JSON.stringify(tp.hl.slice(3)));
  ok(tb.length === 1 && tb[0].l <= 101 && tb[0].r >= 138, '細長的筆畫接在字旁邊才算字，單獨一條不算 ' + JSON.stringify(tb));
  // what recognition read in such a box
  const D = (s, o, score) => SCAN.drawn(Object.assign({ l: 100, t: 34, r: 134, b: 46 }, o), { s, score: score == null ? 0.99 : score }), ds = (s, o, sc) => (D(s, o, sc) || { s: null }).s;
  ok(D('8kgf').drawn && D('8kgf').ocr && ds('8kgf') === '8kgf' && D('8kgf').cy === 40, '讀到的字成為這一頁的文字，標示是圖形文字');
  ok(ds('8kgf', {}, 0.7) === null && ds('—') === null && ds('9') === null && ds('12') === null && ds('9', { beside: true }) === '9', '讀不清楚的、只有橫線的、單獨的球標數字不收；接在文字後面的數字要收');
  ok(ds('B', { narrow: true }) === 'B' && ds('8', { narrow: true }) === null && ds('頭部', { narrow: true }) === null, '窄格只收列代號');
  ok(ds('6E.9KT01.OO1/SAS.O999111.12G') === '6E.9KT01.001/SAS.0999111.12G' && ds('SAS.0995302.11G(XOT9C)') === 'SAS.0995302.11G(XOT9C)' && ds('ISO9001:2015') === 'ISO9001:2015', '料號裡夾在數字和點之間的 O 是 0，其他英文不動 ' + ds('6E.9KT01.OO1/SAS.O999111.12G'));
})();
const T = (s, o) => Object.assign({ s, score: 0.99, x: 100, y: 100, w: 200, h: 40, rot: 0 }, o);
const d = DWG.parse([T('①117.6±0.1'), T('2-03.1±0.05 *', { y: 300 }), T('<8mm', { x: 1000, y: 500 }), T('±0.05', { x: 1250, y: 500 }), T('4.5', { y: 700 }), T('27.09+0.1', { y: 900 })], 'S51.0991000.18G02 VESA板 Acme ZX2700QF.pdf');
ok(d.products[0].nos[0] === 'S51.0991000.18G02' && d.processes[0] === 'IQC', '圖紙料號來自檔名');
const by = (n) => d.items.find((i) => i.nominal === n) || { flags: [] };
ok(by(117.6).no === '①' && by(117.6).usl === 117.7, '球標與公差'); ok(by(3.1).flags.includes('key') && /2處/.test(by(3.1).name) && by(3.1).flags.includes('dia-guess'), '2-Ø3.1* 標成待確認');
ok(by(4.5).usl === 4.55 && by(4.5).flags.includes('general-tol'), '沒標公差 → 一般公差表'); ok(by(27.09).flags.includes('pm-guess'), '± 讀成 + 要標示');

console.log('• 工智聯檔名；檢驗報告不是標準');
const STDJS = require(path.join(ROOT, 'lib/standard.js'));
for (const [n, w] of [['X___作业标准书~首末.xlsx', 'FAI'], ['X___作业标准书~製中.xlsx', 'IPQC'], ['X___作业标准书~成品.xlsx', 'FQC'], ['X___作业标准书~出貨.xlsx', 'OQC'], ['成品出货检验报告', 'OQC'], ['成品入库检验报告', 'FQC'], ['首/末件檢驗報告', 'FAI'], ['巡检紀錄表', 'IPQC'], ['X_作业标准书_IQC.xlsx', 'IQC']]) ok(STDJS.processFromName(n) === w, n + ' → ' + STDJS.processFromName(n));
ok(STDJS.isReport([['公司'], ['成品入库检验报告'], ['检验详情（定性）'], ['分类', '检验项', '检验工具', '检验结果']]) && !STDJS.isReport([['X'], ['', '作業群組', '檢驗項目']]), '分得出檢驗報告和標準');
const shipped = []; (function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, f.name); if (f.isDirectory()) { if (!/^(test|vendor)$/.test(f.name)) walk(q); } else if (/standards?\.json$|作业标准书|空白表/.test(f.name) || (/\.(json|js|html)$/.test(f.name) && /"(lsl|usl)":/.test(fs.readFileSync(q, 'utf8')))) shipped.push(q); } })(ROOT);
ok(!shipped.length, '程式裡不帶任何檢驗標準，只存在資料庫 ' + shipped);

console.log('• 哪一版生效');
const SS = require(path.join(ROOT, 'lib/stdstore.js')), V = (ver, source_type, model) => ({ id: ver, partno: 'P', ver, source_type, model: model || '' });
const use = (rows) => SS.candidates(rows).map((x) => x.ver).join();
ok(use([V(1, 'XLSX'), V(2, 'SIP'), V(3, 'DRAWING')]) === '1', '工智聯 > SIP > 圖紙，跟匯入先後無關'); ok(use([V(1, 'SIP'), V(2, 'SIP'), V(3, 'DRAWING')]) === '2', '同來源用最新版');
ok(use([]) === '', '沒匯入就沒有標準');
ok(use([V(1, 'SIP', 'M1'), V(2, 'SIP', 'M2'), V(3, 'SIP', 'm1')]) === '3,2', '不同機種各取最新版'); ok(use([V(1, 'SIP', 'M1'), V(2, 'SIP', 'M2'), V(3, 'SIP')]) === '3', '沒寫機種的新版取代舊版');
const two = [V(3, 'SIP', 'ZX2700QF'), V(2, 'SIP', 'ZX2700Q')]; ok(SS.forModel(two, 'Acme ZX2700Q').ver === 2 && SS.forModel(two, 'zx2700qf').ver === 3 && !SS.forModel(two, 'X') && !SS.forModel(two, ''), '機種要整個字相同');

const RES = process.env.RESOURCE || path.resolve(ROOT, '../Resource'); let found = null;
(function walk(p) { if (found || !fs.existsSync(p)) return; for (const f of fs.readdirSync(p, { withFileTypes: true })) { if (f.isDirectory()) walk(path.join(p, f.name)); else if (/SIP\.pdf$/i.test(f.name)) found = path.join(p, f.name); } })(RES);
const SIP = process.env.SIP || found, SIDE = process.env.SIP_SIDEWAYS || '';   // SIP_SIDEWAYS: a SIP printed sideways, with its GAP & STEP list drawn as a picture
(async () => {
  const { chromium } = require('playwright'), TY = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript', '.json': 'application/json', '.wasm': 'application/wasm' };
  const b = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {}), c = await b.newContext({ viewport: { width: 1500, height: 950 } }), B = 'http://localhost:9/';
  await c.route(B + '**', (r) => { const p = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname)); return fs.existsSync(p) ? r.fulfill({ path: p, contentType: TY[path.extname(p)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' }); });
  await c.addInitScript((lk) => { window.QC_LOOKUPS = lk; }, JSON.parse(fs.readFileSync(path.join(__dirname, 'lookups.fixture.json'), 'utf8')));   // master data comes with the test, the program has none
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(10000); p.on('pageerror', (e) => errs.push(String(e.stack))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('dialog', (x) => x.accept());
  const toForm = async () => { await p.goto(B + 'entry.html'); await p.waitForFunction(() => window.QcApp && QcApp.state.r); };
  const toStd = async () => { await p.goto(B + 'standards.html'); await p.waitForFunction(() => window.QcStdPage && QcStdPage.state.ready); };
  const part = async (pr, pn) => { await p.click('#tabs button[data-proc="' + pr + '"]'); await p.fill('[data-path="header.partNo"]', pn); await p.dispatchEvent('[data-path="header.partNo"]', 'change'); await p.waitForTimeout(50); };
  const form = () => p.evaluate(() => { const v = (s) => { const e = document.querySelector(s); return e && e.getClientRects().length ? e.textContent.trim() : null; }; return { line: v('#stdInfo'), pick: v('#stdPick') === null ? null : [...document.querySelectorAll('#stdPick option')].map((o) => o.text), none: v('#noStd'), n: QcApp.state.r.items.length, part: QcApp.state.r.part }; });
  try {
    console.log('• 填表頁：唯讀一行、查無標準、多份才選');
    await toForm(); ok(await p.evaluate(() => !document.querySelector('#stdSel, #btnStd, #impPick')), '填表頁沒有標準下拉和匯入按鈕');
    for (const pr of ['IQC', 'FAI', 'IPQC', 'FQC', 'OQC']) { await part(pr, 'SAS.0991002.11GN'); const e = await form(); ok(!e.n && !e.line && e.none === '此料號尚無檢驗標準，請聯絡管理員匯入', '資料庫是空的：' + pr + ' 沒有標準 ' + JSON.stringify(e)); }
    await part('FQC', 'NO-SUCH'); let f = await form(); ok(f.none === '此料號尚無檢驗標準，請聯絡管理員匯入' && !f.line && !f.pick && !f.n, '查無標準 ' + JSON.stringify(f));
    const mk = (model, name) => p.evaluate(([m, n]) => QcStdStore.local().saveStandards([{ partno: 'NO-SUCH', process: 'FQC', source_type: 'SIP', source_file: n + '.pdf', doc_no: 'D', doc_rev: 'A1', model: m, part_name: n, items: [{ seq: 1, group: '外觀', name: n, kind: 'qual', cls: 'MI', method: '', unit: '', flags: [] }] }]), [model, name]);
    await mk('M1', 'one'); await p.evaluate(() => QcApp.recheckStandard()); await p.waitForTimeout(50); f = await form(); ok(f.line === 'one（SIP D A1 V1）' && !f.none && !f.pick, '管理員匯入後，開著的草稿直接帶入 ' + JSON.stringify(f));
    await mk('M2', 'two'); await part('FQC', 'X'); await part('FQC', 'NO-SUCH'); f = await form(); ok(f.pick && f.pick.length === 3 && !f.n && f.none === '此料號有多份檢驗標準，請在上方選擇', '兩個機種要選 ' + JSON.stringify(f));
    ok(await p.evaluate(() => { QcApp.refresh(); return QcApp.state.issues[0].path === 'standard'; }), '沒選不能送出');
    await p.selectOption('#stdPick', '1'); f = await form(); ok(/^one /.test(f.part) && f.n === 1 && !f.none, '選了就帶入 ' + f.part);
    await p.reload(); await p.waitForFunction(() => window.QcApp && QcApp.state.r); await p.click('#tabs button[data-proc="FQC"]'); await p.waitForTimeout(80); ok(/^one /.test((await form()).part), '重開草稿保留選擇');
    await p.evaluate(() => QcApp.newReport()); await p.evaluate(() => { const r = QcApp.state.r; r.mhr = { partNo: 'NO-SUCH', model: 'M2' }; r.header.model = 'M2'; }); await p.fill('[data-path="header.partNo"]', 'NO-SUCH'); await p.dispatchEvent('[data-path="header.partNo"]', 'change'); await p.waitForTimeout(80);
    f = await form(); ok(/^two /.test(f.part), '機種相符就自動帶入 ' + JSON.stringify(f));
    for (const l of ['cn', 'vi', 'th', 'tw']) { await p.selectOption('#langSel', l); ok(!/std[A-Z]\w+|noStd/.test(await p.evaluate(() => document.querySelector('header').innerText + document.querySelector('main').innerText)), l + ' 填表頁沒有漏翻的鍵'); }
    console.log('• 附圖：項目記頁次、球標和圖，填表時點開');
    const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', H = 'ab'.repeat(32);
    await p.evaluate(([d, h]) => { const S = QcStdStore.local(), it = (seq, name, fig) => ({ seq, group: '外觀', name, kind: 'qual', cls: 'MI', method: '', unit: '', flags: [], page: fig ? '7-2' : '', no: fig ? '②' : '', fig });
      return S.figSave([{ hash: h, data: d }]).then(() => S.saveStandards([{ partno: 'FIG-1', process: 'FQC', source_type: 'SIP', source_file: 'f.pdf', doc_no: 'D', doc_rev: 'A1', model: '', part_name: 'fig', items: [it(1, '有圖', { h, at: [[0.25, 0.75]] }), it(2, '沒圖', undefined)] }])); }, [PNG, H]);
    await p.evaluate(() => QcApp.newReport()); await part('FQC', 'FIG-1'); await p.waitForTimeout(80);
    ok((await p.locator('[data-fig]').count()) >= 1 && (await p.locator('[data-fig="2"]').count()) === 0, '有附圖的項目才有看圖鈕'); await p.locator('[data-fig="1"]').first().click(); await p.waitForSelector('#figDlg[data-state="ok"]');
    ok(await p.evaluate(() => { const g = document.querySelector('#figDlg'), m = g.querySelectorAll('.figmark'); return g.open && m.length === 1 && m[0].style.left === '25%' && m[0].style.top === '75%' && /有圖/.test(g.querySelector('h3').textContent); }), '點開看圖，紅圈在球標位置');
    await p.click('#figDlg p button:last-child'); ok(await p.evaluate(() => !document.querySelector('#figDlg').open), '關得掉');
    const pk = await p.evaluate(() => { const r = QcApp.state.r, a = QcReport.pack(r).items; return { n: a.map((x) => x.length), page: a[0][12], no: a[0][13], h: a[0][14].h, back: QcReport.unpack(QcReport.pack(r)).items.map((i) => [i.page, i.no, i.fig && i.fig.at.join()].join('/')) }; });
    ok(pk.n.join() === '15,12' && pk.page === '7-2' && pk.no === '②' && pk.h === H && pk.back.join('|') === '7-2/②/0.25,0.75|//', '報告逐項記下標準的頁次、球標、附圖；沒有的不多存（舊報告的雜湊不變） ' + JSON.stringify(pk));
    await p.evaluate(() => localStorage.clear());
    console.log('• 管理頁：清單、版次、項目');
    await toStd(); ok((await p.locator('#stds tr[data-key]').count()) === 0 && /沒有符合的檢驗標準/.test(await p.innerText('#stds')), '沒匯入時清單是空的');
    await p.evaluate((x) => localStorage.setItem('qc.standards', x), fs.readFileSync(path.join(__dirname, 'standards.fixture.json'), 'utf8')); await toStd(); ok((await p.locator('#stds tr[data-key]').count()) === 7, '匯入過的都列出來');
    await p.selectOption('#proc', 'IQC'); await p.fill('#q', '壓鑄'); ok((await p.locator('#stds tr[data-key]').count()) === 1, '搜尋與報告篩選'); await p.click('#stds tr[data-key]'); ok((await p.locator('#items tr').count()) === 36 && (await p.locator('#vers .badge.on').count()) === 1, '看得到 35 個項目');
    for (const l of ['cn', 'vi', 'th', 'tw']) { await p.evaluate((x) => QcStdPage.setLang(x), l); ok(!/(std|imp)[A-Z]\w+/.test(await p.evaluate(() => document.querySelector('main').innerText)), l + ' 管理頁沒有漏翻的鍵'); }
    await p.evaluate(() => localStorage.clear());
    console.log('• 匯入確認表：所有欄位都在畫面裡，不用左右捲');
    await toStd(); await p.click('#btnStd');
    const long = '外观:不可有縮水,頂白,刮痕,流痕,燒焦,色澤不均，毛边等瑕疵缺陷，同一料件外觀顏色均勻';
    await p.evaluate((name) => { const it = (o) => Object.assign({ on: true, no: '②', page: '7-1', fig: null, group: '標注尺寸檢測', name, spec: name, unit: '', cls: 'MI', method: '投影/对比样品', kind: 'qual', samp: 'IPQC: 5pcs/2H FQC: 5pcs/栈板 OQC: 10pcs/批', flags: ['applies-guess'], applies: ['Column', 'Base'] }, o);
      const g = (n) => ({ name: n, on: true, nos: 'T-' + n, all: [], kind: 'FG' });
      QcStdImport.state().docs.push({ file: 't.pdf', type: 'SIP', state: 'ok', procs: ['IQC', 'FAI', 'IPQC', 'FQC', 'OQC'], groups: [g('Column'), g('Base')], doc: { file: 't.pdf', docNo: 'D', rev: 'A', model: 'M', name: '', sampling: null, warnings: [], notes: [], items: [it(), it({ kind: 'quant', unit: 'mm', lsl: -122.22, usl: 1122.42 })] } }); }, long);
    for (const l of ['cn', 'vi', 'th', 'tw']) {
      await p.evaluate((x) => QcStdPage.setLang(x), l); if (l === 'cn') { await p.click('#impFiles tr.pickable', { timeout: 5000 }); await p.click('#impCats [data-open]'); }
      for (const w of [1632, 1248, 1078, 992]) {
        await p.setViewportSize({ width: w, height: 950 }); await p.waitForTimeout(60);
        const m = await p.evaluate(() => { const tb = document.querySelector('.impItems'), bx = tb.parentElement; return { over: bx.scrollWidth - bx.clientWidth, right: Math.max(...[...tb.querySelectorAll('label')].map((x) => x.getBoundingClientRect().right)) <= innerWidth, cut: [...tb.querySelectorAll('textarea,input:not([type=checkbox]),td,th')].filter((x) => x.getClientRects().length && (x.scrollWidth > x.clientWidth + 1 || (x.tagName === 'TEXTAREA' && x.scrollHeight > x.clientHeight + 1))).map((x) => x.tagName + '.' + x.className + ' ' + (x.value || x.textContent).slice(0, 12) + ' ' + x.scrollWidth + '/' + x.clientWidth), name: (tb.querySelector('td.w textarea') || {}).value, hint: tb.querySelectorAll('td.w .flag').length }; });
        ok(m.over <= 0 && m.right && !m.cut.length && m.name === long && m.hint === 2, l + ' 寬 ' + w + ' 不用左右捲、文字沒被切 ' + JSON.stringify(m));
      }
    }
    await p.fill('.impItems td.w textarea', '第一行'); await p.press('.impItems td.w textarea', 'Enter'); ok(await p.evaluate(() => QcStdImport.state().docs[0].doc.items[0].name) === '第一行', '按 Enter 是確定，不會換行');
    await p.setViewportSize({ width: 1500, height: 950 });
    if (!SIP) { console.log('  沒有 SIP 檔，跳過匯入測試'); throw 'skip'; }
    console.log('• SIP → 確認 → 存檔 → 依料號自動帶入');
    await toStd(); await p.click('#btnStd');
    const same = path.join(path.dirname(SIP), fs.readdirSync(path.dirname(SIP)).find((f) => /成品/.test(f)) || '');
    const files = [SIP].concat(fs.statSync(same).isFile() ? [same] : []);
    const imp = async () => { await p.setInputFiles('#impPick', files); await p.waitForTimeout(300); await p.waitForFunction(() => !QcStdImport.state().busy, null, { timeout: 180000 }); };   // a SIP with drawn writing is read twice: text, then recognition
    await imp();
    let s = await p.evaluate(() => { const st = QcStdImport.state(), d = st.docs[0]; return { type: d.type, n: d.doc.items.length, rev: d.doc.rev, no: d.doc.docNo, samp: d.doc.sampling, procs: d.procs, skip: st.docs[1] && st.docs[1].state, prob: QcStdImport.problems(d) }; });
    console.log('  ' + JSON.stringify(s));
    ok(s.type === 'SIP' && s.n === 112 && s.rev === 'A1.0', 'SIP 項目數與版本'); ok(s.samp.level === 'S-4' && s.samp.MA === 0.4 && s.samp.MI === 1, '抽樣設定');
    ok(s.procs.join() === 'FAI,IPQC,FQC,OQC', 'SIP 預設 IQC 不勾，其餘四種報告全勾'); if (files[1]) ok(s.skip === 'skip', '已有 SIP 的料號不讀圖紙');
    // every item carries the drawing of its page; the balloon of an item is ringed where the page has the number as text
    const fg = await p.evaluate(() => { const d = QcStdImport.state().docs[0], I = d.doc.items, by = (no, pg) => I.find((i) => i.no === no && i.page === pg); return { figs: d.doc.figs.length, all: I.every((i) => i.fig && /^[0-9a-f]{64}$/.test(i.fig.h)), pics: new Set(I.map((i) => i.fig.h)).size, two: by('②', '7-2').fig.at.length, seven: by('⑦', '7-2').fig.at.length, one: by('①', '7-2').flags.includes('no-balloon'), warn: d.doc.warnings.map((w) => w.k).join() }; });
    ok(fg.figs === 7 && fg.all && fg.pics === 7 && fg.two === 1 && fg.seven === 2 && fg.one && /balloonPicture/.test(fg.warn), '每項都有附圖，球標位置與核對 ' + JSON.stringify(fg));
    await p.click('#impCats [data-open="標注尺寸檢測"]'); await p.locator('.impItems tr', { hasText: '方板天側到鐵卡勾距離' }).locator('.figbtn').click(); await p.waitForSelector('#figDlg[data-state="ok"]');
    ok(await p.evaluate(() => { const g = document.querySelector('#figDlg'), im = g.querySelector('img'); const k = g.querySelector('.figmark').getBoundingClientRect(), bx = g.querySelector('.figbox').getBoundingClientRect(); return g.open && im.naturalWidth > 900 && g.querySelectorAll('.figmark').length === 1 && k.top >= bx.top && k.bottom <= bx.bottom + 1 && im.height <= bx.height && !!g.querySelector('#figChange') && !!g.querySelector('#figRemove'); }), '確認畫面可以點開附圖，整張看得到，紅圈標出球標');
    await p.click('#figDlg .figwrap'); ok(await p.evaluate(() => { const g = document.querySelector('#figDlg'), im = g.querySelector('img'), k = g.querySelector('.figmark').getBoundingClientRect(), bx = g.querySelector('.figbox').getBoundingClientRect(); return im.width === im.naturalWidth && k.top >= bx.top && k.bottom <= bx.bottom && k.left >= bx.left && k.right <= bx.right; }), '點圖放大到原尺寸，捲到球標');
    await p.click('#figDlg p button:last-child');
    // what to check by hand stands on top, a click goes to the field or to the item of that page
    await p.click('#impCats [data-open="標注尺寸檢測"]');
    const seen = () => p.evaluate(() => { const e = document.activeElement, r = e.getBoundingClientRect(), tr = e.closest('tr[data-i]'); return { part: e.dataset.g === undefined ? '' : e.value, page: tr ? QcStdImport.state().docs[0].doc.items[+tr.dataset.i].page : '', fig: e.classList.contains('figbtn'), view: r.top >= 0 && r.bottom <= innerHeight, lit: document.querySelectorAll('#imp .flash').length }; });
    ok(await p.evaluate(() => document.querySelector('#imp').firstElementChild.id === 'impHints' && document.querySelectorAll('#impHints .notice').length === QcStdImport.state().docs[0].doc.warnings.length && !document.querySelector('#impDoc .notice')), '提示都在最上方');
    await p.click('#impHints [data-k="partDrawn"] .link'); let at = await seen(); ok(at.part === 'SAS.0991002.11G' && at.view && at.lit === 2, '點料號提示，跳到料號欄，那一頁寫的兩個料號都標出來 ' + JSON.stringify(at));
    for (const pg of ['7-3', '7-6', '7-7']) { await p.locator('#impHints [data-k="balloonPicture"] .link', { hasText: pg }).last().click(); at = await seen(); ok(at.page === pg && at.fig && at.view && at.lit, '點頁次 ' + pg + '，展開分類並停在那一頁的看圖 ' + JSON.stringify(at)); }
    // a hint goes when it is seen to: every page whose picture was opened, or by hand; its box is as long as its text
    ok(await p.evaluate(() => [...document.querySelectorAll('#impHints .notice')].every((x) => x.offsetWidth < x.parentElement.offsetWidth * 0.7)), '提示框跟文字一樣長');
    ok(/缺陷等級（41 項未填）/.test(await p.innerText('#impMsg')) && /未填的 41 項全部設為/.test(await p.innerText('#impDoc')) && /25 項待補/.test(await p.innerText('#impCats')), '寫清楚是幾項沒填');
    const pages = () => p.evaluate(() => { const x = document.querySelector('#impHints [data-k="balloonPicture"]'); return x ? /（(.*)）/.exec(x.innerText)[1] : ''; });
    for (const [pg, left] of [['7-3', '7-6、7-7'], ['7-6', '7-7'], ['7-7', '']]) { await p.locator('#impHints [data-k="balloonPicture"] .link', { hasText: pg }).last().click(); await p.keyboard.press('Enter'); await p.waitForSelector('#figDlg[data-state="ok"]'); await p.click('#figDlg p button:last-child'); ok((await pages()) === left, '看過 ' + pg + ' 的圖，提示剩下：' + (left || '沒有了')); }
    await p.click('#impHints [data-k="partDrawn"] .hintx'); ok((await p.locator('#impHints .notice').count()) === 0, '按 × 刪掉提示');
    await p.click('#impCats [data-open="外觀"]'); ok((await p.locator('#impHints .notice').count()) === 0, '重畫後不會再出現');
    await p.evaluate(() => { document.querySelectorAll('#impCats [data-open][aria-expanded="true"]').forEach((x) => document.querySelector('#impCats [data-open="' + x.dataset.open + '"]').click()); });
    // one line for each category, every report ticked, the items inside closed: the plant takes off what is not needed
    const sum = () => p.evaluate(() => [...document.querySelectorAll('#impCats [data-sum]')].map((x) => [...x.querySelectorAll('b')].map((y) => +y.textContent)));
    const all0 = await sum();
    ok((await p.locator('#impCats .cat').count()) === 6 && (await p.locator('.impItems').count()) === 0 && await p.evaluate(() => { const x = [...document.querySelectorAll('#impCats .cat .cath input[data-rpt]')]; return x.length === 30 && x.every((i) => i.checked === (i.dataset.rpt !== 'IQC')); }) && all0.join('|') === '0,97,97,97,97|0,99,99,99,99', '六個分類對五種報告，IQC 不勾、其餘全勾，項目收合 ' + all0.join('|'));
    ok(await p.evaluate(() => { const d = QcStdImport.state().docs[0], n = [...document.querySelectorAll('#impCats .todo')].reduce((s, x) => s + +/\d+/.exec(x.textContent)[0], 0); return n > 0 && n === d.doc.items.filter((i) => !i.cls || (i.kind === 'quant' && i.usl == null && i.lsl == null)).length; }), '收合時分類那一列寫出待補幾項');
    await p.uncheck('#impCats .cath input[data-cat="包裝檢驗"][data-rpt="FAI"]'); await p.uncheck('#impCats .cath input[data-cat="包裝檢驗"][data-rpt="IPQC"]');
    ok((await sum()).join('|') === '0,89,89,97,97|0,91,91,99,99', '去掉包裝的首末件和巡檢，項數跟著變 ' + (await sum()).join('|'));
    for (const x of await p.$$eval('#impCats [data-open]', (e) => e.map((y) => y.dataset.open))) await p.click('#impCats [data-open="' + x + '"]');
    ok((await p.locator('.impItems').count()) === 6 && (await p.locator('.impItems tr:not(:first-child)').count()) === 112, '點開分類看得到裡面的項目，一項都沒少');
    // white but for what is still to be filled in
    const need = await p.evaluate(() => { const d = QcStdImport.state().docs[0], I = d.doc.items.filter((i) => i.on), q = (s) => document.querySelectorAll('#imp ' + s), bg = (e) => getComputedStyle(e).backgroundColor;
      const plain = [...q('input:not([type=checkbox]):not([type=file]),textarea,select')].filter((e) => !e.classList.contains('need'));
      return { cls: q('.impItems select.need').length, noCls: I.filter((i) => !i.cls).length, tool: q('.impItems textarea.need').length, noTool: I.filter((i) => !i.method).length, white: plain.every((e) => bg(e) === 'rgb(255, 255, 255)'), tint: bg(q('select.need')[0]) !== 'rgb(255, 255, 255)' }; });
    ok(need.cls === need.noCls && need.cls > 0 && need.tool === need.noTool && need.white && need.tint, '只有沒填的欄位上色 ' + JSON.stringify(need));
    // an item says only where it differs from its category
    const row1 = p.locator('.impItems tr', { hasText: '方板天側到鐵卡勾距離' }).first(), part1 = () => p.evaluate(() => document.querySelector('#impCats .cath input[data-rpt="OQC"]:indeterminate') !== null);
    ok(!/OQC/.test(await row1.locator('td.scope').innerText()), '和分類一樣的項目不寫字');
    await row1.locator('[data-edit]').click(); await p.uncheck('.impItems tr.sub input[data-rpt="OQC"]');
    ok(/不含 OQC/.test(await row1.locator('td.scope .tag').innerText()) && await part1(), '改一項：這項標出不含 OQC，分類那格變成部分');
    await p.click('.impItems tr.sub [data-same]'); ok(!/OQC/.test(await row1.locator('td.scope').innerText()) && (await p.locator('.impItems tr.sub').count()) === 0 && !(await part1()), '還原成同分類');
    // all items of a category taken off: the category stays, so they can be put back
    const fit = p.locator('#impCats .cat', { has: p.locator('[data-open="實配"]') }); await fit.locator('.impItems tr:nth-child(2) td:first-child input').uncheck();
    ok((await fit.count()) === 1 && await fit.locator('.cath input').first().isDisabled(), '整類的項目都取消，分類還在'); await fit.locator('.impItems tr:nth-child(2) td:first-child input').check();
    // kinds of work order that do not check a category: more than one may be picked
    await p.click('#impCats [data-wo="包裝檢驗"]'); await p.click('#impCats [data-nat="OS"]'); await p.click('#impCats [data-nat="RW"]');
    ok(/委外、重工 不驗/.test(await p.locator('#impCats [data-wo="包裝檢驗"]').innerText()) && /全部工單/.test(await p.locator('#impCats [data-wo="外觀"]').innerText()), '工單性質可複選，沒設的是全部工單');
    // 類別 of a part number: a first guess, the plant sets it
    ok(await p.evaluate(() => [...document.querySelectorAll('#imp select[data-kind]')].map((x) => x.value + x.selectedOptions[0].text).join()) === 'FG成品,FG成品', '每個料號有類別，成品報告先猜成品'); await p.selectOption('#imp select[data-kind="1"]', 'SFG');
    ok(s.prob.length === 1, '缺陷等級沒補不能匯入'); await p.click('#impSave'); ok(await p.evaluate(() => QcStdImport.state().docs[0].state === 'ok'), '沒補完按匯入不會存');
    for (const l of ['cn', 'vi', 'th', 'tw']) { await p.evaluate((x) => { QcStdPage.setLang(x); }, l); await p.waitForTimeout(80); ok(!(await p.evaluate(() => /imp[A-Z]_?\w+/.test(document.querySelector('#imp').innerText))), l + ' 沒有漏翻的鍵'); }
    // an unfinished file in the same batch must not hold back a finished one
    await p.evaluate(() => { const d = QcStdImport.state().docs, c = Object.assign({}, d[0]); c.doc = Object.assign({}, d[0].doc, { items: d[0].doc.items.map((i) => Object.assign({}, i)) }); c.file = 'unfinished.pdf'; d.push(c); });
    await p.locator('.near', { hasText: '11GN' }).click(); await p.click('[data-cls="MI"]'); await p.click('#impSave'); await p.waitForFunction(() => QcStdImport.state().docs[0].state === 'saved');
    ok(await p.evaluate(() => { const d = QcStdImport.state().docs; return d[d.length - 1].state === 'ok' && /unfinished/.test(document.querySelector('#toast').textContent); }), '沒補完的留在畫面並提示'); await p.evaluate(() => QcStdImport.state().docs.pop());
    await p.click('#impClose'); ok((await p.locator('#stds tr[data-key="SAS.0991002.11GN|FQC"]').innerText()).includes('SIP'), '匯入後清單更新');
    ok((await p.locator('#stds tr[data-key="SAS.0991002.11GN|FQC"] [data-kind="FG"]').innerText()) === '成品' && (await p.locator('#stds tr[data-key="SAS.0991002.12G|FQC"] [data-kind]').innerText()) === '半成品', '清單看得到類別'); await p.selectOption('#kind', 'SFG');
    ok((await p.locator('#stds tr[data-key]').count()) === 4 && (await p.locator('#stds [data-kind="SFG"]').count()) === 4, '可以依類別篩選'); await p.selectOption('#kind', '');
    await p.click('#stds tr[data-key="SAS.0991002.11GN|FQC"]'); await p.locator('#items [data-fig]').first().click(); await p.waitForSelector('#figDlg[data-state="ok"]'); ok((await p.locator('#items [data-fig]').count()) === 97, '管理頁每一項都能看圖'); await p.click('#figDlg p button:last-child');
    await toForm();
    for (const pr of ['FAI', 'IPQC', 'FQC', 'OQC']) for (const [pn, n] of [['SAS.0991002.11G', /^(FAI|IPQC)$/.test(pr) ? 89 : 97], ['sas.0991002.12g', /^(FAI|IPQC)$/.test(pr) ? 91 : 99]]) {
      await p.click('#tabs button[data-proc="' + pr + '"]'); await p.fill('[data-path="header.partNo"]', pn); await p.dispatchEvent('[data-path="header.partNo"]', 'change'); await p.waitForTimeout(50);
      const r = await p.evaluate(() => { const r = QcApp.state.r, t = r.items.find((i) => /前傾/.test(i.name)); return { n: r.items.length, l: t && t.lsl, u: t && t.usl, src: r.standardSource }; });
      ok(r.n === n && r.l === -6 && r.u === -4 && /^SIP SF-IP-QC-9901-03 A1\.0 · V1/.test(r.src), pr + ' ' + pn + ' 帶出 ' + JSON.stringify(r));
    }
    // the class of the work order leaves out what the import said: outsourced rework drops the packing lines
    const cut = await p.evaluate(async () => {
      const r = QcApp.state.r, all = r.items.length, pack = r.items.filter((i) => i.group === '包裝檢驗').length, marked = r.items.filter((i) => (i.noWo || []).join() === 'OS,RW').length;
      r.mhr = { woClass: 'NOSP_HF_RW', woClassDesc: '' }; const pn = document.querySelector('[data-path="header.partNo"]'); pn.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((f) => setTimeout(f, 150)); const a = QcApp.state.r;
      const cutN = a.items.length, seqOk = a.items.every((i, k) => i.seq === k + 1) && Object.keys(a.qual).length + Object.keys(a.quant).length === cutN, note = document.querySelector('#stdInfo').textContent, kept = !!a.mhr;
      a.mhr = { woClass: 'NST_FG_AS' }; pn.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((f) => setTimeout(f, 150));
      const back = QcApp.state.r.items.length; QcApp.state.r.mhr = null; pn.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((f) => setTimeout(f, 150));
      return { all, pack, marked, cutN, seqOk, note, kept, back, end: QcApp.state.r.items.length };
    });
    ok(cut.pack > 0 && cut.marked === cut.pack && cut.cutN === cut.all - cut.pack && cut.seqOk && new RegExp('不驗的項目數：\\s*' + cut.pack).test(cut.note) && cut.back === cut.all && cut.end === cut.all, '填表：委外重工工單不帶包裝，量產工單全帶 ' + JSON.stringify(cut));
    // the inspector opens the drawing from the form
    const nf = await p.locator('#sheet [data-fig]').count(); await p.locator('#sheet [data-fig]').first().click(); await p.waitForSelector('#figDlg[data-state="ok"]');
    ok(nf > 20 && await p.evaluate(() => document.querySelector('#figDlg img').naturalWidth > 900), '填表頁的項目可以點開附圖 ' + nf); await p.click('#figDlg p button:last-child');
    await p.click('#tabs button[data-proc="IQC"]'); await p.fill('[data-path="header.partNo"]', 'S52.0991000.1BG01'); await p.dispatchEvent('[data-path="header.partNo"]', 'change');
    ok((await p.evaluate(() => QcApp.state.r.items.length)) === 0, 'IQC 沒匯入過，就沒有標準');
    if (SIDE) {
      console.log('• 橫躺的 SIP（SIP_SIDEWAYS）');
      await toStd(); await p.click('#btnStd'); await p.setInputFiles('#impPick', [SIDE]); await p.waitForTimeout(300); await p.waitForFunction(() => !QcStdImport.state().busy, null, { timeout: 120000 });
      const q = await p.evaluate(() => { const d = QcStdImport.state().docs.slice(-1)[0]; return { state: d.state, no: d.doc.docNo, warn: d.doc.warnings, g: d.doc.items.map((i) => i.group), gap: d.doc.items.filter((i) => /^GAP |^STEP /.test(i.name)).map((i) => [i.lsl, i.usl]), prod: d.doc.products.length }; });
      ok(q.state === 'ok' && q.no && q.prod && !q.warn.some((w) => w.k === 'gapUnread'), '讀得出文件編號和料號 ' + JSON.stringify(q)); ok(q.gap.length > 5 && q.gap.every((x) => x[0] != null && x[1] != null), '間隙表有上下限 ' + JSON.stringify(q.gap)); ok(q.g.every((x) => x.length < 8), '分組名稱乾淨');
      await p.evaluate(() => { QcStdImport.state().docs.pop(); }); await p.click('#impClose');
    }
    console.log('• 再匯入一次 → 第 2 版');
    await toStd(); await p.click('#btnStd'); await imp(); await p.locator('.near', { hasText: '11GN' }).click(); await p.click('[data-cls="MI"]'); await p.click('#impSave'); await p.waitForFunction(() => QcStdImport.state().docs[0].state === 'saved'); await p.click('#impClose');
    await p.click('tr[data-key="SAS.0991002.11GN|FQC"]'); await p.waitForTimeout(80); ok(await p.evaluate(() => [...document.querySelectorAll('#vers tr')].slice(1).map((r) => r.cells[0].innerText + r.cells[1].innerText).join() === 'V2生效中,V1保留'), '舊版保留，最新版生效');
    await p.click('#vers tr:nth-child(3)'); ok((await p.locator('#items tr').count()) === 98 && /V1/.test(await p.innerText('#vTitle')), '看得到舊版的項目');
    await toForm(); await p.click('#tabs button[data-proc="FQC"]'); await p.fill('[data-path="header.partNo"]', 'SAS.0991002.11GN'); await p.dispatchEvent('[data-path="header.partNo"]', 'change'); await p.waitForTimeout(50);
    ok(/· V2/.test(await p.evaluate(() => QcApp.state.r.standardSource)), '最新版生效');
    const G = path.join(RES, 'Acme ZX2700QF 工智聯轉出');
    if (fs.existsSync(G)) {
      console.log('• 工智聯匯出檔：優先於 SIP；一起選的檢驗報告拒收（照報告填表的模擬在 simulate-reports.js）');
      await toStd(); await p.click('#btnStd'); await p.setInputFiles('#impPick', fs.readdirSync(G).filter((f) => /^(Acme|檢驗).*xlsx$/.test(f)).map((f) => path.join(G, f)).concat(SIP)); await p.waitForTimeout(300); await p.waitForFunction(() => !QcStdImport.state().busy, null, { timeout: 60000 });
      s = await p.evaluate(() => QcStdImport.state().docs.map((d) => ({ t: d.type, p: d.procs && d.procs.join(), s: d.state, n: d.doc && d.doc.items.length, nos: d.groups && d.groups[0].nos, gauge: d.doc && d.doc.items.filter((i) => i.method).length, prob: d.doc && QcStdImport.problems(d).length, warn: d.doc && d.doc.warnings.map((w) => w.k).join() })));
      const X = s.filter((d) => d.t === 'XLSX'); console.log('  ' + JSON.stringify(X));
      ok(X.map((d) => d.p).sort().join() === 'FAI,FQC,IPQC,OQC', '檔名對到四種報告'); ok(X.every((d) => d.n === 62 && d.nos === 'SAS.0991002.11GN' && !d.prob), '62 項，料號由品名對到主檔，可直接匯入'); ok(X.every((d) => d.gauge === 0), '標準檔沒寫量具就是空的，不從別處補');
      const ui = await p.evaluate(() => { const D = QcStdImport.state().docs, row = (d) => [...document.querySelectorAll('#impFiles tr')].find((r) => r.cells[0].innerText === d.file), x = D.find((d) => d.type === 'XLSX'), sip = D.find((d) => d.type === 'SIP'), o = {};
        for (const [k, d] of [['x', x], ['sip', sip]]) { row(d).click(); document.querySelectorAll('#impCats [data-open][aria-expanded="false"]').forEach((x) => document.querySelector('#impCats [data-open="' + x.dataset.open + '"]').click()); o[k] = { n: row(d).cells[5].innerText, marked: document.querySelectorAll('.impItems tr.chk').length, tool: document.querySelectorAll('.impItems textarea.need').length, txt: document.querySelector('#impDoc').innerText }; } return o; });
      ok(ui.x.n === '23' && ui.x.marked === 23 && ui.x.tool === 62, '缺量具只上色，不算在要確認裡 ' + JSON.stringify([ui.x.n, ui.x.marked, ui.x.tool])); ok(/由品名對到：SAS\.0991002\.11GN/.test(ui.x.txt) && !/文件上的料號/.test(ui.x.txt), '工智聯的料號說明是由品名對到'); ok(ui.sip.n === '53' && /文件上的料號：.*SAS\.0991002\.11G/.test(ui.sip.txt), 'SIP 的料號來自文件 ' + ui.sip.n);
      ok(s.filter((d) => d.t === 'REC').length === 5 && s.filter((d) => d.t === 'REC').every((d) => d.s === 'refused' && d.n == null), '檢驗報告拒收'); ok(/hasSystem/.test(s.find((d) => d.t === 'SIP').warn), 'SIP 提示已有工智聯標準');
      for (const l of ['cn', 'vi', 'th', 'tw']) { await p.evaluate((x) => { QcStdPage.setLang(x); }, l); await p.waitForTimeout(80); ok(!(await p.evaluate(() => /imp[A-Z]_?\w+/.test(document.querySelector('#imp').innerText))), l + ' 沒有漏翻的鍵'); }
      await p.click('#impSave'); await p.waitForFunction(() => QcStdImport.state().docs.filter((d) => d.state === 'saved').length === 4); await p.click('#impClose'); await toForm();
      for (const pr of ['FAI', 'IPQC', 'FQC', 'OQC']) {
        await p.click('#tabs button[data-proc="' + pr + '"]'); await p.fill('[data-path="header.partNo"]', 'SAS.0991002.11GN'); await p.dispatchEvent('[data-path="header.partNo"]', 'change'); await p.waitForTimeout(50);
        const r = await p.evaluate(() => { const r = QcApp.state.r; return { first: r.items[0].name, seq: r.items.every((i, k) => i.seq === k + 1), n: r.items.length, src: r.standardSource }; });
        ok(r.first === '升降行程' && r.seq && r.n === 62 && /^工智聯 \d{4}-\d\d-\d\d · V3 · .*作业标准书~/.test(r.src), pr + ' 用工智聯標準 ' + JSON.stringify(r));
      }
    }
    if (process.env.DRAWING) {
      console.log('• 掃描圖紙 OCR'); await toStd(); await p.click('#btnStd'); await p.setInputFiles('#impPick', process.env.DRAWING); await p.waitForTimeout(300); await p.waitForFunction(() => !QcStdImport.state().busy, null, { timeout: 300000 });
      ok(await p.evaluate(() => { const d = QcStdImport.state().docs.slice(-1)[0]; return d.type === 'DWG' && d.procs.join() === 'IQC' && d.doc.items.length > 20; }), '讀得到尺寸');
    }
    ok(errs.length === 0, 'console ' + errs.slice(0, 2).join(' | '));
  } catch (e) { if (e !== 'skip') { fails++; console.log('  CRASH ' + e.stack); } }
  await b.close();
})().then(() => { console.log((fails ? 'FAILED ' : 'PASSED ') + (checks - fails) + '/' + checks); process.exit(fails ? 1 : 0); });

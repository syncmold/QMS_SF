/*
 * 檢驗標準的測試：選用規則、匯入（管理頁 standards.html）、填表頁 entry.html 依料號帶入。
 *   NODE_PATH=<有 playwright 的 node_modules> [BROWSER=msedge] [SIP=<SIP.pdf>] [SIP_SIDEWAYS=<橫躺的 SIP.pdf>] [DRAWING=<圖紙.pdf>] node qc-report/test/std-import-test.js
 * 規格文字解析一定會測；真的 PDF 不進版控，用環境變數 RESOURCE 指定資料夾才跑，沒有就跳過那段。測試裡的料號是假的，跑真檔要先換回真的（只在本機做）。
 */
'use strict';
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..'), SIPJS = require(path.join(ROOT, 'lib/sip.js')), DWG = require(path.join(ROOT, 'lib/drawing.js'));
let fails = 0, checks = 0;
function ok(c, m) { checks++; if (!c) { fails++; console.log('  FAIL ' + m); } }
const show = (s, c) => SIPJS.parseSpec(s, c).map((i) => i.kind === 'qual' ? 'QUAL' + (i.flags.length ? '!' : '') : [i.label, i.lsl, i.usl, i.unit].join(' ')).join(' | ');
const sameC = (s, w) => ok(show(s, true) === w, '（中山版面）' + s + '\n     得到 ' + show(s, true) + '\n     應為 ' + w);
const same = (s, w) => ok(show(s) === w, s + '\n     得到 ' + show(s) + '\n     應為 ' + w);

console.log('• 標準的項目自動排到報告的哪一格');
{
  const TPL = require(path.join(ROOT, 'lib/templates.js')), at = (p, group, name, unit, no) => TPL.autoPlace(p, { kind: unit === undefined ? 'qual' : 'quant', group, name: (no ? no + ' ' : '') + name, unit, no });
  const eq = (got, want, m) => ok(got === want, m + '：得到 ' + got + '，應為 ' + want), S = '標注尺寸檢測';
  // measured: what the filled-in paper forms do, whatever the SIP calls the category and with or without a balloon before the name
  for (const [g, n, u, no, want] of [[S, 'GAP 前蓋/後蓋', 'mm', '①A', 'gap'], [S, 'STEP 前蓋/後蓋', 'mm', '①A', 'gap'], [S, 'GAP', 'mm', '', 'gap'], [S, 'GAP/Step GAP', 'mm', 'A', 'gap'], [S, 'Tilt蓋/前蓋（底端）', 'mm', '①F', 'gap'], [S, '合模線段差', 'mm', '①J', 'gap'],
    [S, 'GAP 底盤腳墊&桌面', 'mm', '①I', 'size'], [S, '平整度 四周腳墊與平台間Gap', 'mm', '', 'size'], ['功能', '整機 平面度 其他腳墊', 'mm', '', 'func'],
    ['功能', '整機 TILT 上推', 'kgf', '', 'func'], ['TILT', '上推：1~2kgf 上推', 'kgf', '', 'func'], ['角度', '前倾：-5±1° 前倾', '°', '', 'func'], ['高低差', '左右高低差', '°', '', 'func'], ['LIFT', '行程：100±5mm 行程', 'mm', '', 'func'], ['尺寸檢驗', '升降行程', 'mm', '', 'func'],
    [S, '四角螺絲強度', 'kgf', '③', 'size'], [S, '热熔 熱熔強度', 'kgf', '④', 'size'], ['功能标注尺寸检测', 'VESA宽度', 'mm', '①', 'size'], ['功能标注尺寸检测', '卡勾折弯角度', '°', '⑧', 'size'], [S, 'Tilt蓋寬度', 'mm', '②', 'size'], ['尺寸', '11.11±0.05 mm', 'mm', '', 'size']])
    for (const p of ['FQC', 'OQC']) eq(at(p, g, n, u, no), want, p + ' [' + g + '] ' + no + ' ' + n);
  eq(['①A GAP a/b', '① 尺寸', 'TILT'].map((n, i) => TPL.readings('FQC', { kind: 'quant', group: i === 2 ? '功能' : S, name: n }) + '/' + TPL.readings('OQC', { kind: 'quant', group: i === 2 ? '功能' : S, name: n })).join(), '5/3,3/3,5/6', '量測格數跟著位置');
  eq([at('IPQC', '功能', '上推', 'kgf'), at('IPQC', S, '重量 支架', 'g'), at('IPQC', S, '寬度', 'mm'), at('IQC', '尺寸', '螺絲強度', 'kgf'), at('IQC', '尺寸', '牙孔', 'mm'), at('IQC', '尺寸', '折彎', '°'), at('IQC', '尺寸', '長', 'mm')].join(), 'torque,dims,dims,strong,screw,angle,std', '巡檢、IQC 的量測欄');
  eq(['功能(荧幕重量:3.5kg)', '功能', '重量'].map((g) => at('IPQC', g, '下压力', 'kgf')).join(), 'torque,torque,dims', '分類括號裡寫的荧幕重量不是檢驗重量');
  // OK / NG: one check named -> that check; two or none -> left to the plant
  for (const [g, n, fqc, ipqc] of [['外觀', '毛刺:孔位及周邊不可有', 'appear.a1', 'appear.a1'], ['外觀', '油污/水漬:不允許有', 'appear.a2', 'appear.a2'], ['油污/水渍', '不允许有:不允许有', 'appear.a2', 'appear.a2'], ['外觀', '外观:不可有刮痕,毛边等瑕疵', 'more', 'more'], ['外觀', '顏色:均勻', 'more', 'more'],
    ['實配', '組裝檢測:3PCS', 'appear.a4', 'appear.a4'], ['功能', '平整度:最外側腳墊與平台間Gap為0mm', 'appear.a7', 'appear.a5'], ['包裝檢驗', '單體包裝:包裝袋不可有破損、油污', 'appear.a8', 'docs.d7'], ['包裝檢驗', '條碼/標籤:字跡清晰，不可有髒污', 'more', 'docs.d8'], ['外箱標示', '外箱標示:不可有脏污', 'more', 'docs.d8'],
    ['圖面註記', '卡勾不可有毛刺等 / 螺丝不可缺少', 'more', 'more'], ['圖面註記', '防止刮傷底盤', 'more', 'more'], ['圖面註記', '包裝袋印刷清晰', 'appear.a8', 'docs.d7']]) { eq(at('FQC', g, n), fqc, 'FQC ' + n); eq(at('IPQC', g, n), ipqc, '巡檢 ' + n); }
  eq([at('FAI', '外觀', '毛刺:不可有'), at('FAI', '油污/水渍', '不允许有'), at('FAI', '外觀', '顏色:均勻'), at('FAI', S, '寬度', 'mm'), at('FAI', '實配', '組裝檢測:3PCS'), at('FAI', '功能', '平整度:貼地'), at('FAI', '包裝檢驗', '單體包裝:袋'), at('FAI', '圖面註記', '包裝袋印刷清晰')].join(), 'appear.a1,appear.a2' + ',items'.repeat(6), '首末件照紙本：只有外觀在 8 格，組裝、平整度、包裝都是表格裡的一列');
  // the choice of the plant goes first, but never into a field that cannot take it
  const q = { kind: 'quant', group: S, name: '寬度', unit: 'mm' };
  eq([TPL.placeOf('FQC', Object.assign({ place: 'func' }, q)), TPL.placeOf('FQC', Object.assign({ place: 'appear.a1' }, q)), TPL.placeOf('FQC', Object.assign({ place: 'nowhere' }, q))].join(), 'func,size,size', '廠區的選擇優先，放不下的不算');
  for (const p of TPL.PROCESSES) ok(TPL.places(p).every((f) => ['tw', 'cn', 'vi', 'th'].every((l) => f.l[l])) && new Set(TPL.places(p).map((f) => f.k)).size === TPL.places(p).length, p + ' 每一格都有四種語言的名稱');
}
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

same('swivel角度：-26°~-30°/26°~30°', 'swivel角度 -30 -26 ° | swivel角度 26 30 °');
same('管控角度：±90.5°~±93°', '管控角度 90.5 93 ° | 管控角度 -93 -90.5 °');
same('左/右高低差规格：±90.5~±3°', 'QUAL');   // cannot be a range: a misprint is left as it is written
sameC('色差值 L:±1.0 A±0.5 B:±0.5', '色差值 L -1 1  | 色差值 A -0.5 0.5  | 色差值 B -0.5 0.5 ');
same('0.7~1. 3kgf(测试前后推力)', ' 0.7 1.3 kgf'); same('上˚下：20˚±2˚', '上°下 18 22 °');
same('目视时间5~7秒', 'QUAL'); same('旋转3~5次不可有异音', 'QUAL'); same('静止时间≤4秒', '静止时间 0 4  | QUAL'); same('5±1秒', ' 4 6  | QUAL'); same('间隙0.3~0.5 个别位置', '间隙 0.3 0.5  | QUAL'); same('间距3~5mm', '间距 3 5 mm');
same('0~0. 25mm', ' 0 0.25 mm'); same('1)长度20±1. 2)宽度30±1', '1)长度 19 21  | 2)宽度 29 31 ');   // a point that ends a sentence is no decimal point
same('總長L±0.5mm', 'QUAL'); same('孔位B：±0.1mm', 'QUAL');   // no colour: the letter names a dimension
same('長50±1mm，(寬30±1mm)', '長 49 51 mm | (寬 29 31 mm');
same('1.0~2.8kgf，(動態:0.5-2.0kgf)', ' 1 2.8 kgf | (動態 0.5 2 kgf'); same('50±1mm，(寬30-32mm)', ' 49 51 mm | (寬 30 32 mm'); same('50±1，(30+0.1/-0.2)', ' 49 51  | ( 29.8 30.1 ');   // a second value in brackets, however it is written
same('2~3回彈順暢', ' 2 3  | QUAL'); same('0. 7~1.3kgf', ' 0.7 1.3 kgf'); same('1.2~2. 85kgf', ' 1.2 2.85 kgf'); same('-4. 0° ~ -6.0°', ' -6 -4 °'); same('位置度：0.1~0.3', '位置度 0.1 0.3 ');

let paper = null;   // the made-up page, used once more in the browser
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
  const run = (g) => SIPJS.parse([g], 'x.pdf'), raw = page(), first = run(raw); paper = page;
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

let sheetC = null;   // the made-up page of the other layout, used once more in the browser
console.log('• SIP 版面：類別、檢驗項目、檢查工具、檢驗內容（中山）');
(() => {
  const text = (s, cx, cy, o) => { const w = s.length * 6; return Object.assign({ s, x: cx - w / 2, y: cy + 3.5, w, size: 10, rot: false, dir: 0, cx, cy }, o); };
  const C = (l) => l[0] + ' [' + (l[1] == null ? '' : l[1] + '~' + l[2]) + ']';
  const page = (o) => {
    o = Object.assign({ no: 'QT-SIP-PQC-0001', n: '第1页共2页', model: 'DEMO Column/Base/Vesa', rec: ['首/末件', '巡检记录'] }, o);
    const g = { w: 1200, h: 850, rotation: 0, texts: [], v: [], hl: [], d: [], im: [] }, t = (...a) => g.texts.push(text(...a));
    const cell = (l, r, a, b, s, more) => { g.hl.push([a, l, r], [b, l, r]); g.v.push([l, a, b], [r, a, b]); (Array.isArray(s) ? s : [s]).filter(Boolean).forEach((x, i, all) => t(x, (l + r) / 2, (a + b) / 2 + (i - (all.length - 1) / 2) * 16, more)); };
    t(o.title || '制程检验规范', 400, 35, { size: 20 });
    // the head is taller than on the other forms: the part number stands at 0.18 of the page
    [['文件编号', o.no, '页码', o.n], ['版本', 'A1.0', '机种', o.model], ['参照图面', '成品图面', '客户', 'DEMO'], ['料号', '99.T0001.0001', '日期', '']].forEach((r, i) => { const y = 50 + i * 30; [20, 120, 400, 520].forEach((x, k) => cell(x, [120, 400, 520, 800][k], y, y + 30, r[k])); });
    if (o.list === false) return g;
    const H = [[600, 660, '类别'], [660, 760, '检验项目'], [760, 830, '检查工具'], [830, 1030, '检验内容'], [1030, 1070, o.rec[0]], [1070, 1110, o.rec[1]], [1110, 1135, 'CR'], [1135, 1160, 'MAJ'], [1160, 1185, 'MIN']];
    H.forEach((h) => cell(h[0], h[1], 170, 200, h[2]));
    const marks = (a, b, on) => [4, 5, 6, 7, 8].forEach((k) => cell(H[k][0], H[k][1], a, b, on.includes(k) ? '▲' : ''));
    cell(600, 660, 200, 340, '外观'); cell(660, 760, 200, 240, '毛边'); cell(760, 830, 200, 240, '目视'); cell(830, 1030, 200, 240, ['1.边缘不可有毛边;', '2.目视5~7秒']); marks(200, 240, [4, 5, 8]);
    // the sentence runs over the tool column, what stands before it is the tool; below it a table that is a picture
    cell(660, 760, 240, 340, '目视/菲林卡'); cell(760, 1030, 240, 280, '检验要求：目视距离30~50cm'); cell(760, 1030, 280, 340, ''); marks(240, 340, [4, 5, 8]); g.im.push({ l: 764, r: 1026, t: 284, b: 336 });
    cell(600, 660, 340, 460, ['功能', '(荧幕重量:3.5kg)']); cell(660, 760, 340, 400, 'Lift力'); cell(760, 830, 340, 460, '推拉力计'); cell(830, 1030, 340, 400, ['◇下压力：2.0±0.5kgf(底部不测)', '◇上升力：2.2±0.5kgf']); marks(340, 400, [4, 5, 7]);
    cell(660, 760, 400, 460, '角度'); cell(830, 1030, 400, 460, ['◇左右角度:-26°~-30°/26°~30°', '◇旋转角度:±90.5°~±93°']); marks(400, 460, [5, 7]);
    // category and item are one cell, the tool has its make on a second line, a place stands above its values
    cell(600, 760, 460, 540, '间隙/段差'); cell(760, 830, 460, 540, ['厚薄规', 'DEMO']); cell(830, 1030, 460, 540, ['1.甲盖与乙壳', 'GAP:0.3±0.3mm', 'Step:0.0±0.5mm', '2.丙盖与丁壳GAP:0.0~0.6mm']); marks(460, 540, [4, 7]);
    // two sentences side by side
    cell(600, 760, 540, 580, '行程'); cell(760, 830, 540, 580, '量尺'); cell(830, 930, 540, 580, '升降:130±5mm'); cell(930, 1030, 540, 580, '单机:120±4mm'); marks(540, 580, [4, 6]);
    // a line across the whole table: no item, unless it asks for something. A word in a column for marks belongs to no item
    cell(600, 1185, 580, 620, '以下空白行'); cell(600, 1185, 620, 660, '全部螺丝不可漏锁'); cell(600, 760, 660, 700, '条码'); cell(760, 830, 660, 700, '目视'); cell(830, 1030, 660, 700, '条码不可漏贴'); marks(660, 700, [7]); t('备注字', 1050, 680);
    t('支架示意图', 300, 400); if (o.more) o.more(g, cell, t); return g;
  };
  sheetC = page;
  const d = SIPJS.parse([page()], 'x.pdf'), rows = (x) => x.items.filter((i) => i.group !== '圖面註記').map((i) => [i.group, i.name, i.kind === 'quant' ? i.lsl + '~' + i.usl + i.unit : 'OK', i.cls, i.method, i.samp].join('｜'));
  const R = '首/末件、巡检记录', want = ['外观｜毛边:边缘不可有毛边｜OK｜MI｜目视｜' + R, '外观｜毛边:目视5~7秒｜OK｜MI｜目视｜' + R, '外观｜外观:检验要求：目视距离30~50cm｜OK｜MI｜目视/菲林卡｜' + R, '外观｜外观:圖片內容（見附圖）｜OK｜MI｜目视/菲林卡｜' + R,
    '功能(荧幕重量:3.5kg)｜Lift力 下压力 (底部不测)｜1.5~2.5kgf｜MA｜推拉力计｜' + R, '功能(荧幕重量:3.5kg)｜Lift力 上升力｜1.7~2.7kgf｜MA｜推拉力计｜' + R,
    '功能(荧幕重量:3.5kg)｜角度 左右角度 (−)｜-30~-26°｜MA｜推拉力计｜巡检记录', '功能(荧幕重量:3.5kg)｜角度 左右角度 (＋)｜26~30°｜MA｜推拉力计｜巡检记录', '功能(荧幕重量:3.5kg)｜角度 旋转角度 (＋)｜90.5~93°｜MA｜推拉力计｜巡检记录', '功能(荧幕重量:3.5kg)｜角度 旋转角度 (−)｜-93~-90.5°｜MA｜推拉力计｜巡检记录',
    '间隙/段差｜间隙/段差 甲盖与乙壳 GAP｜0~0.6mm｜MA｜厚薄规 DEMO｜首/末件', '间隙/段差｜间隙/段差 甲盖与乙壳 Step｜-0.5~0.5mm｜MA｜厚薄规 DEMO｜首/末件', '间隙/段差｜间隙/段差 丙盖与丁壳GAP｜0~0.6mm｜MA｜厚薄规 DEMO｜首/末件', '行程｜行程 升降｜125~135mm｜CR｜量尺｜首/末件', '行程｜行程 单机｜116~124mm｜CR｜量尺｜首/末件', '条码｜条码:条码不可漏贴｜OK｜MA｜目视｜'];
  want.forEach((w, i) => ok(rows(d)[i] === w, '第 ' + (i + 1) + ' 項：得到 ' + rows(d)[i] + '，應為 ' + w)); ok(rows(d).length === want.length, '項目數 ' + rows(d).length + '，應為 ' + want.length + '：' + rows(d).slice(want.length).join(' / '));
  ok(d.items.every((i) => i.page === '2-1') && d.docNo === 'QT-SIP-PQC-0001' && d.rev === 'A1.0' && d.kind === 'FG' && d.products[0].nos.join() === '99.T0001.0001' && !d.warnings.some((w) => w.k === 'partUnread'), '頁首較高也讀得到料號；頁碼照蘇州寫法 ' + JSON.stringify([d.items[0].page, d.docNo, d.rev, d.kind, d.products]));
  ok(d.processes.join() === 'FAI,IPQC' && d.marked.join() === 'FAI,IPQC' && d.warnings.some((w) => w.k === 'markedReports' && w.procs.join() === 'FAI,IPQC') && !d.warnings.some((w) => w.k === 'someReports') && d.warnings.some((w) => w.k === 'partsFewer'), '打 ▲ 的是哪些報告、料號比零件少，都提示 ' + JSON.stringify(d.warnings));
  { const reps = (x) => x.items.filter((i) => i.group !== '圖面註記').map((i) => (i.reps || []).join('+')).join(), noMark = (x) => { x.texts = x.texts.filter((t) => t.s !== '▲'); return x; };
    ok(reps(d) === 'FAI+IPQC,FAI+IPQC,FAI+IPQC,FAI+IPQC,FAI+IPQC,FAI+IPQC,IPQC,IPQC,IPQC,IPQC,FAI,FAI,FAI,FAI,FAI,', '每一項記得自己的 ▲ 打在哪張報告 ' + reps(d));
    const out = SIPJS.parse([page({ rec: ['入库记录', '出货记录'] })], 'x.pdf'); ok(out.marked.join() === 'FQC,OQC' && reps(out).startsWith('FQC+OQC,'), '入庫、出貨兩欄各是各的報告 ' + reps(out));
    const bare = SIPJS.parse([noMark(page())], 'x.pdf'); ok(!bare.marked.length && bare.warnings.some((w) => w.k === 'someReports' && w.procs.join() === 'FAI,IPQC') && !bare.warnings.some((w) => w.k === 'markedReports'), '一個 ▲ 都沒讀到：不替人決定，只提示表頭寫的報告 ' + JSON.stringify(bare.warnings));
    const one = page({ n: '第1页共2页' }), two = page({ n: '第2页共2页', rec: ['巡检记录', '出货记录'] }), both = SIPJS.parse([one, two], 'x.pdf').items.find((i) => /升降/.test(i.name)); ok([...new Set(both.reps)].join() === 'FAI,IPQC', '同一項寫在兩頁，只留一筆，兩頁的 ▲ 都算 ' + JSON.stringify(both.reps)); }
  ok(d.notes.some((n) => n.s === '以下空白行') && d.notes.some((n) => n.s === '备注字') && d.items.some((i) => i.group === '圖面註記' && i.spec === '全部螺丝不可漏锁') && d.notes.some((n) => n.s === '支架示意图'), '沒變成項目的字留在下面，不丟掉 ' + JSON.stringify(d.notes));
  const pic = d.items.find((i) => i.own), of = d.figs.find((f) => f.own); ok(pic && of && pic.own === of.own && pic.flags.includes('see-picture') && of.box.l === 760 && of.box.t === 280 && d.figs.some((f) => !f.own && f.box.r === 600), '格子裡是圖片：自己一張附圖 ' + JSON.stringify(d.figs));
  ok(!SIPJS.parse([page({ model: 'DEMO Column' })], 'x.pdf').warnings.some((w) => w.k === 'partsFewer'), '只有一種零件就不提示料號');
  // other ways to write a cell: what counts is that no limit stands under a wrong name and no demand goes missing
  const cellOf = (lines, o) => { const g = page(Object.assign({ list: false }, o)), H = [[600, 660, '类别'], [660, 760, '检验项目'], [760, 830, '检查工具'], [830, 1030, '检验内容'], [1030, 1070, '首/末件'], [1070, 1110, '巡检'], [1110, 1135, 'CR'], [1135, 1160, 'MAJ'], [1160, 1185, 'MIN']];
    const cell = (l, r, a, b, s) => { g.hl.push([a, l, r], [b, l, r]); g.v.push([l, a, b], [r, a, b]); (Array.isArray(s) ? s : [s]).filter(Boolean).forEach((x, i, all) => g.texts.push(text(x, (l + r) / 2, (a + b) / 2 + (i - (all.length - 1) / 2) * 16))); };
    H.forEach((h, k) => { cell(h[0], h[1], 170, 200, h[2]); cell(h[0], h[1], 200, 320, ['功能', (o || {}).item || 'Lift力', (o || {}).tool || '推拉力计', lines, '▲', '', (o || {}).two ? '▲' : '', '▲', ''][k]); }); if (o && o.more) o.more(g, cell, (...a) => g.texts.push(text(...a))); return g; };
  const read = (lines, o) => SIPJS.parse([cellOf(lines, o)], 'x.pdf'), short = (l, o) => read(l, o).items.map((i) => i.name + C([i.kind, i.lsl, i.usl]).replace(/^\w+/, '')).join(' | ');
  const is = (l, w, m, o) => { const g = short(l, o); ok(g === w, m + '：得到 ' + g + '，應為 ' + w); };
  is(['下压力', '2.0±0.5kgf', '上升力', '2.2±0.6kgf'], 'Lift力 下压力 [1.5~2.5] | Lift力 上升力 [1.6~2.8]', '名稱在數值上方，沒有編號');
  is(['①甲盖与乙壳', 'GAP:0.3±0.3mm', '②丙盖与丁壳', 'GAP:0.2±0.1mm'], 'Lift力 ①甲盖与乙壳 GAP [0~0.6] | Lift力 ②丙盖与丁壳 GAP [0.1~0.3]', '名稱用圈起來的編號');
  is(['一、甲盖与乙壳', '0.3±0.3mm', '二、丙盖与丁壳', '0.2±0.1mm'], 'Lift力 甲盖与乙壳 [0~0.6] | Lift力 丙盖与丁壳 [0.1~0.3]', '名稱用一、二、');
  is(['下压力:1.5~2.5kgf(底部', '10~20mm不做测试)'], 'Lift力 下压力 (底部 10~20mm不做测试) [1.5~2.5]', '括號換行，裡面的數字不是另一項');
  is(['1.外观颜色均匀', '光泽度:5.0±1.0°'], 'Lift力:外观颜色均匀 [] | Lift力 光泽度 [4~6]', '要求站在數值上方，仍是自己一項');
  is(['0.7~1.3kgf（挡点不可有干涉）'], 'Lift力 (挡点不可有干涉) [0.7~1.3] | Lift力:挡点不可有干涉 []', '括號裡的要求另列一項，才有地方判定');
  is(['(90°)Gap:0.2~0.5mm；Step:-0.3~0.2mm'], 'Lift力 (90°)Gap [0.2~0.5] | Lift力 (90°)Step [-0.3~0.2]', '一行開頭的條件，後面的數值也適用'); is(['间隙：0.3以内'], 'Lift力 间隙 [0~0.3]', '「以内」用量具量，是上限');
  is(['色差值 L：±1.0 A±0.5；光泽度：3°~8°(色差值仅', '供参考）'], 'Lift力 色差值 L (色差值仅供参考) [-1~1] | Lift力 色差值 A (色差值仅供参考) [-0.5~0.5] | Lift力 光泽度 [3~8]', '「色差值仅供参考」跟著色差值，不跟著光澤度');
  // a place without a number above a list of its own; the same place said once for GAP and Step
  is(['注：单机角度', '◇前倾:-4°~0°', '◇后仰:23°~27°', '整机角度', '◇前倾:-5°~0°', '◇后仰:20°~25°'], 'Lift力 单机角度 前倾 [-4~0] | Lift力 单机角度 后仰 [23~27] | Lift力 整机角度 前倾 [-5~0] | Lift力 整机角度 后仰 [20~25]', '第二個沒編號的名稱，下面的數值歸它');
  is(['A面:', '平整度≤0.3mm', 'B面:', '平整度≤0.5mm'], 'Lift力 A面 平整度 [0~0.3] | Lift力 B面 平整度 [0~0.5]', '名稱以冒號結尾');
  is(['左侧', '①50±1mm', '②30±1mm', '右侧', '①51±1mm', '②31±1mm'], 'Lift力 左侧 ① [49~51] | Lift力 左侧 ② [29~31] | Lift力 右侧 ① [50~52] | Lift力 右侧 ② [30~32]', '名稱下面是有編號的數值');
  is(['1.底盘平整度', '≤0.5mm', '2.支架垂直度', '≤1.0mm'], 'Lift力 底盘平整度 [0~0.5] | Lift力 支架垂直度 [0~1]', '「平整度」是名稱，不是要求');
  is(['①四方盖与后壳', 'GAP:0.3±0.3mm', '②顶盖与套筒GAP:0.0~0.8mm'], 'Lift力 ①四方盖与后壳 GAP [0~0.6] | Lift力 ②顶盖与套筒GAP [0~0.8]', '下一個編號不會帶到上一個的名稱');
  is(['1.甲盖与乙壳GAP:0.0~0.6mm', 'Step:-0.5~0.5mm', '2.丙盖与丁壳GAP:0.2~0.8mm；Step:-0.3~0.3mm'], 'Lift力 甲盖与乙壳GAP [0~0.6] | Lift力 甲盖与乙壳 Step [-0.5~0.5] | Lift力 丙盖与丁壳GAP [0.2~0.8] | Lift力 丙盖与丁壳 Step [-0.3~0.3]', '名稱和 GAP 寫在同一行，Step 也是同一處');
  is(['0.3 ~ 0.5mm以内'], 'Lift力 [0.3~0.5] | Lift力:以内 []', '「以内」不蓋掉已經寫好的範圍'); is(['间隙：0.3 ± 0.1mm以内'], 'Lift力 间隙 [0.2~0.4] | Lift力:以内 []', '「以内」不蓋掉公差'); is(['距边缘5mm以内不可有毛刺'], 'Lift力:距边缘5mm以内不可有毛刺 []', '「以内」說的是位置'); is(['推力:1.0~2.8kgf,上下30mm以内不测'], 'Lift力 推力 [1~2.8] | Lift力:上下30mm以内不测 []', '「以内」說的是不測的範圍');
  is(['塑胶件 L：±1.0 A±0.5；光泽度：3°~8°'], '颜色/色差 塑胶件 L [-1~1] | 颜色/色差 塑胶件 A [-0.5~0.5] | 颜色/色差 光泽度 [3~8]', '「色」寫在項目名稱裡', { item: '颜色/色差' });
  is(['1.色差值 L：±1.0 A±0.5(色差值仅供参考)', '2.光泽度：3°~8°(光泽度仅供参考)'], 'Lift力 色差值 L (色差值仅供参考) [-1~1] | Lift力 色差值 A (色差值仅供参考) [-0.5~0.5] | Lift力 光泽度 (光泽度仅供参考) [3~8]', '兩句「仅供参考」各跟各的'); is(['色差值 L：±1.0；', '(色差值仅供参考)'], 'Lift力 色差值 L (色差值仅供参考) [-1~1]', '單獨一行的「仅供参考」不變成空的項目');
  is(['(前倾)-5.0±1.0°；后仰15.0±1.0°'], 'Lift力 前倾 [-6~-4] | Lift力 后仰 [14~16]', '一行開頭的名稱不套到另一個名稱上'); is(['推力:1.0~2.8kgf（距顶部', '以下的', '30mm不测）'], 'Lift力 推力 (距顶部以下的 30mm不测) [1~2.8]', '括號隔兩行才關');
  // a bracket before its value is a name, not the remark of the value above it
  is(['（前倾）-5.0±1.0°', '（后仰）15.0±1.0°'], 'Lift力 前倾 [-6~-4] | Lift力 后仰 [14~16]', '括號寫在數值前面，是下一個的名稱'); is(['(静态)1.0~2.8kgf，(动态)0.5~2.0kgf'], 'Lift力 静态 [1~2.8] | Lift力 动态 [0.5~2]', '同一行、逗號隔開也一樣');
  is(['(单机)', '前倾:-4°~0°', '(整机)', '前倾:-5°~0°'], 'Lift力 (单机) 前倾 [-4~0] | Lift力 (整机) 前倾 [-5~0]', '名稱單獨一行、寫在括號裡');
  // a line that names its own place does not take the place above it
  is(['甲盖与乙壳', 'GAP:0.0~0.6mm', '丙盖与丁壳GAP:0.1~0.8mm；Step:0.0~0.3mm'], 'Lift力 甲盖与乙壳 GAP [0~0.6] | Lift力 丙盖与丁壳GAP [0.1~0.8] | Lift力 丙盖与丁壳 Step [0~0.3]', '自己寫了位置，就不套上一個');
  is(['Tilt推力:', '1.前:1.0~2.8kgf', '2.后:1.0~2.6kgf', 'Pivot推力:0.8~2.0kgf'], 'Lift力 Tilt推力 前 [1~2.8] | Lift力 Tilt推力 后 [1~2.6] | Lift力 Pivot推力 [0.8~2]', '沒編號的下一個不屬於上面那一組');
  is(['1.整机', '(1)前倾:-4°~0°', '(2)后仰:23°~27°', '2.左右高低差:≤4mm'], 'Lift力 整机 前倾 [-4~0] | Lift力 整机 后仰 [23~27] | Lift力 左右高低差 [0~4]', '兩層編號'); is(['1.无孔侧', 'GAP:0.0~0.5mm', '2.有孔侧', 'GAP:0.0~0.6mm'], 'Lift力 无孔侧 GAP [0~0.5] | Lift力 有孔侧 GAP [0~0.6]', '「无孔侧」是名稱，不是要求');
  is(['整机前倾角度：-1°~-5°;整机后仰角度：', '19°~23°'], 'Lift力 整机前倾角度 [-5~-1] | Lift力 整机后仰角度 [19~23]', '名稱在行尾、數值在下一行'); is(['整机顺旋角度90°~94°；逆旋角度-4°~0°'], 'Lift力 整机顺旋角度 [90~94] | Lift力 整机 逆旋角度 [-4~0]', '同一句的第二個也是整機');
  is(['前倾/后仰:-5°±1°/15°±1°'], 'Lift力 前倾 [-6~-4] | Lift力 后仰 [14~16]', '斜線兩邊各有各的數值'); is(['下压/上升力:2.0±0.5kgf/2.2±0.4kgf'], 'Lift力 下压 [1.5~2.5] | Lift力 上升力 [1.8~2.6]', '斜線前後名稱不切壞');
  is(['2-50.5±0.1mm'], 'Lift力 (2處) [50.4~50.6]', '「2-」是兩處，不是下限'); is(['0.2≤GAP≤0.5mm'], 'Lift力 GAP [0.2~0.5]', '名稱夾在上下限中間'); is(['GAP:0.0~0.5mm', 'Step:0.3mm'], 'Lift力 GAP [0~0.5] | Lift力:Step:0.3mm []', '沒寫公差的那一項也要留下來'); is(['塑胶件高度尺寸需＜0.3mm'], 'Lift力 塑胶件高度尺寸 [0~0.3]', '名稱不留「需」');
  ok(read(['3.0~5.0kgf.cm']).items[0].unit === 'kgf.cm' && read(['平面度0.5/100mm以内']).items.every((i) => i.kind === 'qual' && i.flags.includes('split-guess')), '扭力的單位、每 100mm 的平面度');
  const beside = (s) => read(['后仰:15.0±1.0°'], { more: (g) => g.texts.push(text(s, 300, 300)) }).items.filter((i) => i.name === s).map((i) => i.flags.includes('fig-differs')).join(); ok(beside('后仰规格：14.0°±1.0°') === 'true' && beside('后仰规格：15.0°±1.0°') === '' && beside('后仰规格：14.0°~16.0°') === '', '圖上和表格的數值不同要標示，相同就不重複列 ' + [beside('后仰规格：14.0°±1.0°'), beside('后仰规格：15.0°±1.0°')]);
  { const both = (rows, notes) => read(rows, { more: (g) => notes.forEach((s, k) => g.texts.push(text(s, 300, 215 + 35 * k))) }).items.filter((i) => i.group === '圖面註記' && i.flags.includes('fig-differs')).map((i) => i.name).join();
    ok(both(['推力:1.1~2.7kgf'], ['行程规格：1.1~2.7mm']) === '行程规格：1.1~2.7mm', '數字一樣、單位不同，不是同一項');
    ok(both(['前后推力:1.1~2.7kgf'], ['前后推规格：1.1~2.7kgf', '上下推规格：1.1~2.7kgf']) === '上下推规格：1.1~2.7kgf', '圖上兩項同數值、表格只有一列，第二項要留下來');
    ok(both(['前后推力:1.1~2.7kgf', '上下推力:1.1~2.7kgf'], ['前后推规格：1.1~2.7kgf', '上下推规格：1.1~2.7kgf', '前后推规格：1.1~2.7kgf']) === '', '表格有兩列就都不重複列，兩張圖寫同一句也只算一次');
    ok(both(['前倾角度:-4°~4°'], ['后仰规格：-4°~4°']) === '后仰规格：-4°~4°', '方向不同，不是同一項'); }
  // no wording may keep the program from coming to an end (one did: the search was moved back while it ran)
  { const bits = ['(前倾)', '(后仰)', '-5±1°', '21°~25°', '，', ',', '；', '/', '±', '~', '2-', '≤0.5mm', '<', 'GAP', 'Step:', '支架与底盘', '整机', '1.', '①', '◇', '1.0~2.8kgf', '以内', '不可有异音', ' ', '（', '）', 'L:±1.0', '0. 7', 'kgf.cm'], t0 = Date.now(); let seed = 7, n = 0; const rnd = (k) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * k); };
    for (; n < 4000 && Date.now() - t0 < 20000; n++) { const one = () => Array.from({ length: 1 + rnd(9) }, () => bits[rnd(bits.length)]).join(''); SIPJS.parseSpec(one(), true, '颜色'); SIPJS.parseSpec(one()); if (n % 10 === 0) read([one(), one(), one()]); } ok(n === 4000, '亂寫的句子也要讀得完 ' + n); }
  // what was not surely understood is marked, never silent
  const doubt = (l, o) => read(l, o).items.filter((i) => i.flags.includes('split-guess')).length;
  ok(doubt(['◇下压力:2.0±0.5kgf', '底部位置', '◇上升力:2.2±0.5kgf']) === 2 && doubt(['总长L±0.5mm']) === 1 && doubt(['7~1.3kgf']) === 1 && doubt(['左侧前推力:1.0~2.8kgf', '后推力:0.8~2.0kgf']) === 1 && doubt(['支架与底盘', '前推:1.0~2.0kgf', '顶盖与套筒后推:0.8~2.0kgf']) === 1 && !doubt(['◇下压力:2.0±0.5kgf(底部10~20mm不测)', '◇上升力:2.2±0.5kgf', '旋转3~5次不可有异音']), '沒把握的要標示，有把握的不標');
  const dup = read(['GAP:0.0~0.6mm', '外圈处理后再测一次尺寸是否相同', 'GAP:0.2~0.8mm']).items.filter((i) => i.kind === 'quant'); ok(dup.length === 2 && dup.every((i) => i.flags.includes('same-name')), '同名、數值不同：標示名稱重複 ' + JSON.stringify(dup.map((i) => i.name + i.flags)));
  const near2 = read(['2.0±0.5kgf'], { more: (g, cell) => { g.hl = g.hl.filter((l) => !(l[0] === 320 && l[1] === 760)); [600, 660, 760, 830, 1030].forEach((x, k, a) => { if (k < 4 && k !== 2) cell(x, a[k + 1], 320, 440, ['功能', '晃动', '', '1.0±0.5mm'][k]); }); g.v.push([760, 320, 440], [830, 320, 440]); g.hl.push([440, 760, 830]); g.texts = g.texts.filter((t) => t.s !== '推拉力计'); g.texts.push(text('推拉力计', 795, 313), text('卡尺', 795, 327)); } }).items.map((i) => i.method).join(); ok(near2 === '推拉力计 卡尺,推拉力计 卡尺', '量具疊成一塊，兩種都帶 ' + near2);
  const half = SIPJS.parse([page()].map((g) => { g.texts.forEach((t) => { if (t.s === '成品图面') t.s = '半成品图面'; }); return g; }), 'x.pdf'); ok(half.kind === 'SFG', '半成品图面是半成品 ' + half.kind);
  ok(SIPJS.parse([page({ more: (g, cell, t) => t('必须参照附图', 300, 300) })], 'x.pdf').items.some((i) => i.name === '必须参照附图'), '圖旁的「必须参照附图」是要求，不是標題');
  const two = read(['2.0±0.5kgf'], { two: true }).items[0]; ok(two.cls === '' && two.flags.includes('cls-two'), '同時打了 CR 和 MAJ：不替人選 ' + JSON.stringify(two));
  // words of the footer inside a requirement do not end the table; two of them side by side do
  const low = read(['颜色需符合客户', '制定标准'], { more: (g, cell, t) => { [600, 660, 760, 830, 1030].forEach((x, k, a) => k < 4 && cell(x, a[k + 1], 320, 360, ['功能', '生效日期', '目视', '不可漏印'][k])); [['文件编号', 'XX-1', 600, 760], ['版本', 'A1.0', 760, 900], ['修改内容', '不可当成项目', 900, 1185]].forEach((f) => { cell(f[2], f[3], 700, 720, f[0]); cell(f[2], f[3], 720, 740, f[1]); }); } });
  ok(low.items.map((i) => i.spec).join() === '颜色需符合客户制定标准,不可漏印', '內文出現「制定标准」「生效日期」，下面的列照樣讀；頁尾不當成項目 ' + low.items.map((i) => i.spec).join());
  // two pictures under one name, and a table that begins at the left edge
  const pics = page({ more: (g, cell) => { cell(660, 760, 700, 740, '目视/菲林卡'); cell(760, 1030, 700, 740, ''); cell(600, 660, 700, 740, '外观'); g.im.push({ l: 764, r: 1026, t: 702, b: 738 }); } }), dp = SIPJS.parse([pics], 'x.pdf').items.filter((i) => i.own);
  ok(dp.length === 2 && dp[0].own !== dp[1].own, '同名的兩個圖片格各是一項 ' + JSON.stringify(dp.map((i) => i.own)));
  const left = page(); left.texts = left.texts.filter((t) => t.cx > 590 || t.cy < 170); const move = (x) => (x >= 599 ? x - 580 : x); left.texts.forEach((t) => { if (t.cy > 170) { t.x = move(t.x); t.cx = move(t.cx); } }); left.v.forEach((l) => { if (l[1] >= 170) l[0] = move(l[0]); }); left.hl.forEach((l) => { if (l[0] >= 170) { l[1] = move(l[1]); l[2] = move(l[2]); } }); left.im.forEach((m) => { m.l -= 580; m.r -= 580; });
  const dl = SIPJS.parse([left], 'x.pdf'); ok(dl.items.some((i) => i.own) && dl.figs.some((f) => f.own), '表格靠左邊時，圖片格的附圖還在 ' + JSON.stringify(dl.figs));
  // a caption over a drawing is no header, a label in a picture is no part number
  const cap = SIPJS.parse([page({ more: (g, cell, t) => { t('料号', 200, 230); t('88.PIC01.0001', 300, 230); t('四角螺丝不可浮头', 300, 300); } })], 'x.pdf'); ok(cap.products.length === 1 && cap.products[0].nos.join() === '99.T0001.0001' && cap.items.some((i) => i.name === '四角螺丝不可浮头'), '圖裡的「料号」不是這份的料號，圖旁的要求照帶 ' + JSON.stringify(cap.products));
  ok(!SIPJS.parse([page({ more: (g, cell, t) => t('出货图', 300, 300) })], 'x.pdf').items.some((i) => /出货图/.test(i.name)), '圖的標題不是檢驗項目');
  // one tool cell over two rows, each word level with its own row
  const tools = (o) => read(['2.0±0.5kgf'], Object.assign({ more: (g, cell) => { g.hl = g.hl.filter((l) => !(l[0] === 320 && l[1] === 760)); [600, 660, 760, 830, 1030].forEach((x, k, a) => { if (k < 4 && k !== 2) cell(x, a[k + 1], 320, 440, ['功能', '晃动', '', '1.0±0.5mm'][k]); }); g.v.push([760, 320, 440], [830, 320, 440]); g.hl.push([440, 760, 830]); const at = o.at; g.texts = g.texts.filter((t) => t.s !== '推拉力计'); g.texts.push(text('推拉力计', 795, at[0]), text('卡尺', 795, at[1])); } })).items.map((i) => i.method).join();
  ok(tools({ at: [260, 380] }) === '推拉力计,卡尺' && tools({ at: [312, 328] }) === '推拉力计 卡尺,推拉力计 卡尺', '量具合併格：和各列對齊就各用各的，疊在中間就兩個都帶 ' + tools({ at: [260, 380] }) + ' / ' + tools({ at: [312, 328] }));
  // the order of the columns is not fixed: the headings say which is which
  const turned = page(); turned.texts.forEach((t) => { if (t.cx > 760 && t.cx < 1030 && t.cy > 170 && t.cy < 200) t.s = t.s === '检查工具' ? '检验内容' : '检查工具'; }); ok(SIPJS.parse([turned], 'x.pdf').items.some((i) => /推拉力计/.test(i.spec)), '欄位照表頭找，不照固定順序');
  // two levels of sampling: a report has room for one, so none is chosen and the sentence is shown
  const plan = (s) => page({ list: false, n: '第2页共2页', more: null }), withPlan = (l) => { const g = plan(); g.hl.push([700, 20, 1185], [800, 20, 1185]); g.v.push([20, 700, 800], [1185, 700, 800]); l.forEach((s, i) => g.texts.push(text(s, 600, 720 + i * 16))); return SIPJS.parse([page(), g], 'x.pdf'); };
  const s2 = withPlan(['依ANSI/ASQCZ1.4-2003抽样计划表进行抽样检验:', '(1).功能与尺寸依照S-3,AQL=0.4', '(2).外觀依照G-Ⅱ,AQL=1.0']), s1 = withPlan(['依ANSI/ASQCZ1.4-2003抽样检验,S-4,AQL：MAJ=0.4 MIN=1.0']), w2 = s2.warnings.find((w) => w.k === 'sampTwo');
  ok(s2.sampling && !s2.sampling.level && w2 && /S-3/.test(w2.s) && /G-II/.test(w2.s), '兩種抽樣水準：不替廠區選，寫出原文 ' + JSON.stringify([s2.sampling, w2])); ok(s1.sampling.level === 'S-4' && s1.sampling.MA === 0.4 && s1.sampling.MI === 1 && !s1.warnings.some((w) => w.k === 'sampTwo'), '一種就帶入 ' + JSON.stringify(s1.sampling));
  const mix = withPlan(['依GB/T2828.1 II抽样', '功能与尺寸依照S-3']), only2 = withPlan(['按ANSI/ASQCZ1.4-2003，(正常II单次抽样，AQL：CR＝0、MAJ＝0.4、MIN＝1.0）']); ok(!mix.sampling.level && mix.warnings.some((w) => w.k === 'sampTwo') && only2.sampling.level === 'II', '沒寫 G 的一般水準也算一種 ' + JSON.stringify([mix.sampling, only2.sampling]));
  ok(withPlan(['按ANSI/ASQCZ1.4-2003，(正常单次抽样，AQL：CR＝0、MAJ＝0.4、MIN＝1.0）产品需符合QTGI-GS01规定']).sampling.level === '', '文件編號裡的 GI 不是抽樣水準');
  // several SIPs in one file, an empty sheet between them
  const blank = { w: 1200, h: 850, rotation: 0, texts: [], v: [], hl: [], d: [], im: [] }, parts = SIPJS.split([page(), page({ n: '第2页共2页' }), blank, page({ title: '出货检验规范', no: 'QT-SIP-OQC-0002', rec: ['出货记录', ''] })]);
  ok(parts.map((x) => x.no + ':' + x.pages.length).join() === 'QT-SIP-PQC-0001:3,QT-SIP-OQC-0002:1' && SIPJS.parse(parts[1].pages, 'x').processes.join() === 'OQC', '一個檔案裡有兩份 SIP，照文件編號分開 ' + parts.map((x) => x.no + ':' + x.pages.length).join());
  ['共2页第1页', '1/2', '1 OF 2', '01', '1-1'].forEach((n) => ok(SIPJS.split([page(), page({ no: 'QT-SIP-OQC-0002', n })]).length === 2, '頁碼寫「' + n + '」也是新的一份'));
  ok(SIPJS.split([page(), page({ no: 'QT-FORM-9', list: false, n: '第1页共1页' })]).length === 1, '沒有檢驗表的附件跟著前一份');
  const odd = SIPJS.parse([page(), page({ no: 'QT-SIP-PQC-0009', n: '第2页共2页' })], 'x.pdf').warnings.filter((w) => w.k === 'docDiffers'); ok(odd.length === 1 && odd[0].page === '2', '各頁文件編號不同要提示 ' + JSON.stringify(odd));
  const twice = (a, b) => SIPJS.parse([page(Object.assign({ n: '第1页共1页' }, a)), page(Object.assign({ n: '第1页共1页' }, b))], 'x.pdf').warnings.filter((w) => w.k === 'firstAgain').map((w) => w.page).join(); ok(twice({}, { no: '' }) === '2' && twice({}, {}) === '2' && !SIPJS.parse([page(), page({ n: '第2页共2页' })], 'x.pdf').warnings.some((w) => w.k === 'firstAgain'), '又從第 1 頁算起、沒有自己的編號：併在一起，但要提示');
  const sc = SIPJS.parse([page(), page({ no: 'QT-SIP-PQC-0002', n: '第2页共2页' })].map((g) => Object.assign(g, { scan: true })), 'x.pdf').warnings.map((w) => w.k); ok(sc.includes('docDiffers'), '掃描檔不拆，但編號不同一樣要提示 ' + sc);
  ok(SIPJS.split([page(), page({ no: '' })]).length === 1 && SIPJS.split([paper(), paper()]).length === 1, '讀不到文件編號的頁跟著前一頁，不另外分開');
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

const RES = process.env.RESOURCE || ''; let found = null;
(function walk(p) { if (found || !fs.existsSync(p)) return; for (const f of fs.readdirSync(p, { withFileTypes: true })) { if (f.isDirectory()) walk(path.join(p, f.name)); else if (/SIP\.pdf$/i.test(f.name)) found = path.join(p, f.name); } })(RES);
const SIP = process.env.SIP || found, SIDE = process.env.SIP_SIDEWAYS || '';   // SIP_SIDEWAYS: a SIP printed sideways, with its GAP & STEP list drawn as a picture
(async () => {
  console.log('• 看不見的控制字元（「整機」中間的 U+007F）');
  {
    const DEL = '\u007f', TPL = require(path.join(ROOT, 'lib/templates.js')), DIFF = require(path.join(ROOT, 'lib/stddiff.js')), RPT = require(path.join(ROOT, 'lib/report.js')), J = JSON.stringify;
    // the made-up page as pdf.js hands it over: the texts go through readPage, where a PDF comes in; its lines are taken from the page
    const g = paper((g) => {
      const n = g.texts.find((t) => t.s === '異音'), v = g.texts.find((t) => t.s === '無'), bit = (s, x) => Object.assign({}, n, { s, x, w: s.length * 6, cx: x + s.length * 3 });
      g.texts.splice(g.texts.indexOf(n), 1, bit('整', 555), bit(DEL + '機', 566), bit(DEL, 545), bit('\u0001\u009f', 590)); v.s = '上推：1.2~2.8kgf'; v.x = 640;
      g.texts.push(bit('甲\t乙', 20));
    });
    const pdf = { rotate: 0, getViewport: () => ({ width: g.w, height: g.h, transform: [2, 0, 0, -2, 0, g.h] }), getOperatorList: () => Promise.resolve({ fnArray: [], argsArray: [] }),
      getTextContent: () => Promise.resolve({ items: g.texts.map((t) => ({ str: t.s, width: t.w / 2, transform: [t.size / 2, 0, 0, t.size / 2, t.x / 2, (g.h - t.y) / 2] })).concat({ type: 'beginMarkedContent' }) }) };
    const pg = await SIPJS.readPage({ OPS: {} }, pdf), all = pg.texts.map((t) => t.s);
    ok(!/[\u0000-\u0008\u007f-\u009f]/.test(all.join('')) && all.includes('機') && all.length === g.texts.length - 2, '讀 PDF 時就去掉；整段都是這種字元的不留 ' + J(all.filter((s) => /機/.test(s))));
    ok(all.includes('甲\t乙'), 'tab 留著');
    const m = pg.texts.find((t) => t.s === '機'), w = g.texts.find((t) => t.s === DEL + '機'); ok(Math.abs(m.x - w.x) < 0.01 && Math.abs(m.cx - w.cx) < 0.01, '文字的位置不變，不會換格子');
    const it = SIPJS.parse([Object.assign(pg, { v: g.v, hl: g.hl, d: g.d })], 'x.pdf').items.find((i) => i.lsl === 1.2); ok(it && it.name === '整機 上推', '匯入後的項目名稱 ' + J(it && it.name));

    // what was saved before still holds it: the same item, not one taken out and another one added
    const item = (name, o) => Object.assign({ seq: 1, group: '功能', name, kind: 'quant', cls: 'MA', lsl: 1.2, usl: 2.8, nominal: null, unit: 'kgf', method: '推拉力計', decimals: 2, flags: [] }, o);
    const names = ['整機 TILT 上推', '整機 TILT 下推', '整機 角度 前傾'], old = names.map((n) => item(n.replace('整機', '整' + DEL + '機'))), now = names.map((n) => item(n)), said = (a, b) => { const c = DIFF.diff({ items: a }, { items: b }, (i) => TPL.placeOf('FQC', i)); return c.items.map((x) => x.k + ':' + x.name).concat(c.order ? 'order' : []).join(); };
    ok(said(old, now) === '' && said(now, old) === '', '舊版帶隱藏字元、新版沒有：沒有差異 ' + said(old, now));
    ok(said(old, [now[0], item(names[1], { usl: 3 }), now[2], item('整機 LIFT 行程')]) === 'usl:整機 TILT 下推,added:整機 LIFT 行程', '真的改了的照樣列出 ' + said(old, [now[0], item(names[1], { usl: 3 }), now[2], item('整機 LIFT 行程')]));
    ok(!DIFF.diff({ part_name: '整' + DEL + '機', items: [] }, { part_name: '整機', items: [] }).head.length, '標準的品名也一樣');
    // the same field of the form, on every report; also for a report from before the place was stored, which goes by the name
    const qual = (name) => ({ kind: 'qual', group: '外觀', name }), pairs = [[old[0], now[0]], [old[2], now[2]], [qual('毛' + DEL + '邊'), qual('毛邊')], [qual('1.包' + DEL + '裝'), qual('1.包裝')]];
    for (const p of TPL.PROCESSES) for (const [a, b] of pairs) ok(TPL.placeOf(p, a) === TPL.placeOf(p, b) && TPL.placed(p, a) === TPL.placed(p, b), p + ' 有沒有隱藏字元都排在同一格 ' + J([b.name, TPL.placeOf(p, a), TPL.placeOf(p, b)]));
    ok(TPL.placeOf('IQC', pairs[2][0]) === 'check.c1' && TPL.plainName(pairs[3][0]) === '包裝', '帶隱藏字元的名稱認得出是哪個檢查項');
    // a report that was sent is never touched: its fingerprint is made of what it holds
    const r = RPT.newReport('FQC', { part: 'x', source: 'y', items: [Object.assign({ row: 1 }, old[0])] }), back = RPT.unpack(JSON.parse(J(RPT.pack(r))));
    ok(back.items[0].name === old[0].name && RPT.canonical(back) === RPT.canonical(r) && RPT.canonical(r).includes('整' + DEL + '機'), '報告裡存的名稱原樣留著，指紋不變');
  }
  const { chromium } = require('playwright'), TY = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript', '.json': 'application/json', '.wasm': 'application/wasm' };
  const b = await chromium.launch(process.env.BROWSER ? { channel: process.env.BROWSER } : {}), c = await b.newContext({ viewport: { width: 1500, height: 950 } }), B = 'http://localhost:9/';
  await c.route(B + '**', (r) => { const p = path.join(ROOT, decodeURIComponent(new URL(r.request().url()).pathname)); return fs.existsSync(p) ? r.fulfill({ path: p, contentType: TY[path.extname(p)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' }); });
  await c.addInitScript((lk) => { window.QC_LOOKUPS = lk; }, JSON.parse(fs.readFileSync(path.join(__dirname, 'lookups.fixture.json'), 'utf8')));   // master data comes with the test, the program has none
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(30000);   /* on a busy machine the browser can stop drawing for ten seconds */ p.on('filechooser', () => {});   /* from the start: switched on by waitForEvent alone it can come later than the key */ p.on('pageerror', (e) => errs.push(String(e.stack))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); p.on('dialog', (x) => x.accept());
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
    const pk = await p.evaluate(() => { const r = QcApp.state.r, a = QcReport.pack(r).items; const before = Object.assign({}, r, { items: r.items.map((i) => { const c = Object.assign({}, i); delete c.place; return c; }) }); return { n: a.map((x) => x.length), old: QcReport.pack(before).items.map((x) => x.length), place: QcReport.unpack(QcReport.pack(r)).items.map((i) => i.place), page: a[0][12], no: a[0][13], h: a[0][14].h, back: QcReport.unpack(QcReport.pack(r)).items.map((i) => [i.page, i.no, i.fig && i.fig.at.join()].join('/')) }; });
    ok(pk.n.join() === '16,16' && pk.old.join() === '15,12' && pk.place.join() === 'more,more' && pk.page === '7-2' && pk.no === '②' && pk.h === H && pk.back.join('|') === '7-2/②/0.25,0.75|//', '報告逐項記下標準的頁次、球標、附圖；舊報告不多存（雜湊不變） ' + JSON.stringify(pk));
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
      await p.evaluate((x) => QcStdPage.setLang(x), l); if (l === 'cn') { await p.click('#impFiles tr.pickable'); ok(await p.locator('#impForm').count() === 1 && await p.getAttribute('#impView [aria-pressed="true"]', 'data-view') === 'IQC', '先看到的就是報告本身'); await p.click('#impView [data-view=""]'); await p.click('#impCats [data-open]'); }
      for (const w of [1632, 1248, 1078, 992]) {
        await p.setViewportSize({ width: w, height: 950 }); await p.waitForTimeout(60);
        const m = await p.evaluate(() => { const tb = document.querySelector('.impItems'), bx = tb.parentElement; return { over: bx.scrollWidth - bx.clientWidth, right: Math.max(...[...tb.querySelectorAll('label')].map((x) => x.getBoundingClientRect().right)) <= innerWidth, cut: [...tb.querySelectorAll('textarea,input:not([type=checkbox]),td,th')].filter((x) => x.getClientRects().length && (x.scrollWidth > x.clientWidth + 1 || (x.tagName === 'TEXTAREA' && x.scrollHeight > x.clientHeight + 1))).map((x) => x.tagName + '.' + x.className + ' ' + (x.value || x.textContent).slice(0, 12) + ' ' + x.scrollWidth + '/' + x.clientWidth), name: (tb.querySelector('td.w textarea') || {}).value, hint: tb.querySelectorAll('td.w .flag').length }; });
        ok(m.over <= 0 && m.right && !m.cut.length && m.name === long && m.hint === 2, l + ' 寬 ' + w + ' 不用左右捲、文字沒被切 ' + JSON.stringify(m));
      }
    }
    await p.fill('.impItems td.w textarea', '第一行'); await p.press('.impItems td.w textarea', 'Enter'); ok(await p.evaluate(() => QcStdImport.state().docs[0].doc.items[0].name) === '第一行', '按 Enter 是確定，不會換行');
    await p.setViewportSize({ width: 1500, height: 950 });
    console.log('• 報告格式：系統先排，廠區用 ＋／－ 調整');
    await p.evaluate(() => {
      const it = (name, o) => Object.assign({ on: true, no: '', page: '1', fig: null, group: '標注尺寸檢測', name, spec: '', unit: 'mm', cls: 'MA', method: '卡尺', kind: 'quant', lsl: 0, usl: 1, samp: '', flags: [], applies: ['Column'], skip: { IQC: true } }, o), ql = { kind: 'qual', unit: '', lsl: null, usl: null };
      const st = QcStdImport.state(); st.docs.length = 0;
      st.docs.push({ file: 'v.pdf', type: 'SIP', state: 'ok', procs: ['FAI', 'IPQC', 'FQC', 'OQC'], groups: [{ name: 'Column', on: true, nos: 'T-V', all: [], kind: 'FG' }], doc: { file: 'v.pdf', docNo: 'D', rev: 'A', model: 'M', name: '', sampling: null, warnings: [], notes: [], items: [
        it('GAP 前蓋/後蓋', { no: '①A' }), it('寬度', { no: '②' }), it('TILT 上推', { group: '功能', unit: 'kgf' }), it('毛刺:不可有', { group: '外觀', ...ql }), it('外观:不可有刮痕,毛边等瑕疵', { group: '外觀', ...ql }), it('單體包裝:袋不可破損', { group: '包裝檢驗', ...ql }), it('整體包裝:數量', { group: '包裝檢驗', ...ql })] } });
      QcStdPage.setLang('cn'); QcStdPage.setLang('tw');
    });
    await p.locator('#impFiles tr.pickable', { hasText: 'v.pdf' }).click(); await p.click('#impView [data-view="FQC"]');
    const plan = () => p.evaluate(() => { const at = {}; document.querySelectorAll('#impPlan .it[data-at]').forEach((x) => { at[x.dataset.at] = (at[x.dataset.at] || '') + x.dataset.item; }); const out = [...document.querySelectorAll('#impPlan [data-field="out"] .pi')].map((x) => x.dataset.item).join(''); if (out) at.out = out;
      return QcTemplates.places(document.querySelector('#impPlan').dataset.proc).map((x) => x.k).concat('out').filter((k) => at[k]).map((k) => k + '=' + at[k]).join(' '); });
    const sees = async (want, m) => { const g = await plan(); ok(g === want, m + '：' + g); };
    await sees('appear.a1=3 appear.a8=56 size=1 func=2 gap=0 more=4', '系統先排好');
    await p.click('#impPlan [data-out="1"]'); await sees('appear.a1=3 appear.a8=56 func=2 gap=0 more=4 out=1', '－ 從這張報告拿掉，仍列在未帶入');
    ok(await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[1]; return i.on && i.skip.FQC === true && !i.skip.OQC && document.activeElement.dataset.add === 'size'; }), '只動這張報告，焦點留在那一格');
    await p.click('#impPlan [data-in="1"]'); await sees('appear.a1=3 appear.a8=56 size=1 func=2 gap=0 more=4', '未帶入的 ＋ 放回系統排的位置');
    // the printed checks are the same for every part: nothing to set there, the text of the SIP stands under the check
    const adds = () => p.evaluate(() => [...document.querySelectorAll('#impPlan [data-add]')].map((x) => x.dataset.add).join()), cellsOf = (re) => p.evaluate((x) => [...document.querySelectorAll('#impForm td')].filter((c) => new RegExp(x).test(c.textContent)).map((c) => c.innerText.replace(/\n+/g, '|') + (c.querySelector('.pm') ? '+' : '')).join(' ; '), re);
    ok(await adds() === 'size,func,gap,more', '只有量測表和補充欄位有 ＋ ' + await adds()); ok(await cellsOf('^1.毛邊|^8.包裝|^2.刮傷') === '1.毛邊|毛刺:不可有 ; 2.刮傷 ; 8.包裝|單體包裝:袋不可破損|整體包裝:數量', '固定格沒有按鈕，SIP 的要求寫在下面 ' + await cellsOf('^1.毛邊|^8.包裝|^2.刮傷'));
    ok(await p.evaluate(() => [...document.querySelectorAll('#impForm td')].filter((c) => c.textContent === '□OK  □NG').length) === 8 && !(await p.locator('#impForm input, #impForm select').count()), '填單時才勾的格子照紙本印著，不能填');
    await p.click('#impPlan [data-add="more"]'); ok(await p.locator('.ppick [data-pick]').count() === 4 && await p.evaluate(() => document.activeElement.type === 'search'), '補充欄位只列 OK／NG 項目');
    await p.fill('.ppick input[type=search]', '刮痕'); ok(await p.locator('.ppick [data-pick]:visible').count() === 1, '搜尋');
    await p.uncheck('.ppick [data-pick="4"]'); await sees('appear.a1=3 appear.a8=56 size=1 func=2 gap=0 out=4', '取消勾選就是不帶入'); await p.check('.ppick [data-pick="4"]'); await sees('appear.a1=3 appear.a8=56 size=1 func=2 gap=0 more=4', '勾選就帶入這一格'); ok(await p.locator('.ppick').count() === 1, '清單不關');
    const boxes = () => p.evaluate(() => JSON.stringify([...document.querySelectorAll('#impForm td')].map((c) => { const r = c.getBoundingClientRect(); return [r.left, r.top + scrollY, r.width, r.height].map(Math.round); })));
    await p.click('.ppick [data-close]'); const still = await boxes(); await p.click('#impPlan [data-add="func"]'); ok(await boxes() === still && await p.evaluate(() => { const a = document.querySelector('.ppick').getBoundingClientRect(), b = document.querySelector('#impPlan').getBoundingClientRect(); const h = document.querySelector('#impPlan [data-add="func"]').closest('td').getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1 && a.bottom <= b.bottom && a.top >= h.top && a.top <= h.bottom + 40; }), '清單蓋在表單上（緊接在按的那個表頭下面），表單一格都不動'); await p.keyboard.press('Escape'); ok(!(await p.locator('.ppick').count()) && await p.evaluate(() => document.activeElement.dataset.add) === 'func', 'Esc 關掉清單'); await p.click('#impPlan [data-add="func"]'); ok(await p.locator('.ppick [data-pick]').count() === 3 && /4/.test(await p.innerText('.ppick > .muted')), '量測格只列有數值的，並說明其餘為什麼不在'); await p.check('.ppick [data-pick="1"]'); await p.click('.ppick [data-close]');
    await sees('appear.a1=3 appear.a8=56 func=12 gap=0 more=4', '尺寸搬到功能檢驗'); ok(await cellsOf('寬度') === '② 寬度 0~1mm 已調整|－+', '標出改過的項目 ' + await cellsOf('寬度'));
    // the text of an item leads to the place where it can be changed
    await p.click('#impForm .it[data-item="2"]'); ok(await p.evaluate(() => { const e = document.activeElement; return e.tagName === 'TEXTAREA' && e.value === 'TILT 上推'; }) && await p.locator('#impForm').count() === 0, '點項目就到可以改內容的地方'); await p.click('#impView [data-view="FQC"]');
    await p.evaluate(() => { QcStdImport.state().docs[0].doc.items[4].place = { FQC: 'appear.a5' }; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    // what the view shows is what is saved: an item of no part that is on goes nowhere (2026-12-24)
    const msg = () => p.evaluate(() => QcStdImport.problems(QcStdImport.state().docs[0]).join()), inFqc = () => p.evaluate(() => QcStdImport.rowsOf(QcStdImport.state().docs[0]).filter((r) => r.process === 'FQC').map((r) => r.partno + ':' + r.items.length).join(' '));
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.push({ name: 'Base', on: true, nos: 'T-B', all: [], kind: 'FG' }); d.doc.items[0].applies = ['Base']; d.groups[1].on = false; d.doc.items[3].applies = []; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    await sees('appear.a5=4 appear.a8=56 func=12 out=03', '只屬於沒勾的料號、或沒有料號的項目列在未帶入'); ok(await inFqc() === 'T-V:5', '和存檔的一樣 ' + await inFqc());
    const reps = () => p.evaluate(() => QcStdImport.rowsOf(QcStdImport.state().docs[0]).map((r) => r.partno + r.process + r.items.length).join(' ')), base = (on) => p.evaluate((x) => { QcStdImport.state().docs[0].groups[1].on = x; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }, on), both0 = (await base(true), await reps()); await base(false); const one0 = await reps();
    await p.click('#impPlan [data-in="0"]'); await sees('appear.a5=5 appear.a8=67 func=23 gap=1 out=4', '＋ 就真的帶入，原來那一項由它代表'); ok(await inFqc() === 'T-V:6', '存檔也有 ' + await inFqc());
    // (review before the PR) … into this report only, and the part that is switched off keeps what it had
    ok(await reps() === one0.replace('T-VFQC5', 'T-VFQC6'), '只帶進這張報告 ' + one0 + ' → ' + await reps()); await base(true); ok(await reps() === both0.replace('T-VFQC5', 'T-VFQC6'), '沒勾的料號勾回來，四張報告都還在 ' + both0 + ' → ' + await reps()); await base(false);
    await p.click('#impPlan [data-add="gap"]'); ok(await p.locator('.pop [data-pick]').count() === 3 && await p.isChecked('.pop [data-pick="1"]'), '清單裡只列一次'); await p.uncheck('.pop [data-pick="1"]'); ok(await p.evaluate(() => document.activeElement.dataset.pick === '0' && !document.activeElement.checked), '取消勾選，焦點留在那一項'); await p.click('.pop [data-close]'); await sees('appear.a5=4 appear.a8=56 func=12 out=03', '拿掉就和原來一樣'); ok(await reps() === one0 && await p.evaluate(() => QcStdImport.state().docs[0].doc.items.length) === 7, '不留多的項目');
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.length = 1; d.doc.items[0].applies = ['Column']; d.doc.items[0].skip = { IQC: true }; d.doc.items[3].applies = ['Column']; d.doc.items[1].on = false; d.doc.items[1].lsl = d.doc.items[1].usl = null; d.doc.items[1].place = {}; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    ok(await msg() === '', '沒勾的項目缺上下限不影響匯入'); await p.click('#impPlan [data-in="1"]'); ok(/上下限/.test(await msg()) && await p.evaluate(() => { const n = [...document.querySelectorAll('#impForm .need')], c = n[0] && getComputedStyle(n[0]).backgroundColor; return n.length === 1 && /寬度\s+—$/.test(n[0].textContent) && c === 'rgb(255, 243, 205)'; }), '帶入後就要補，表單上標出是哪一格'); await p.click('#impPlan [data-out="1"]'); ok(await msg() === '', '拿掉就回到原來的樣子 ' + await msg());
    await p.click('#impView [data-view=""]'); if (await p.getAttribute('#impCats [data-open="標注尺寸檢測"]', 'aria-expanded') !== 'true') await p.click('#impCats [data-open="標注尺寸檢測"]'); await p.check('tr[data-i="1"] td:first-child input'); ok(await p.evaluate(() => { const s = QcStdImport.state().docs[0].doc.items[1].skip; return ['IQC', 'FAI', 'IPQC', 'FQC', 'OQC'].map((x) => +!!s[x]).join(''); }) === '10000', '在分類裡重新勾選，回到預設的報告');
    await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[1]; i.lsl = 0; i.usl = 1; i.place = { FQC: 'func' }; }); await p.click('#impView [data-view="FQC"]');
    await p.dblclick('#impPlan [data-out="1"]'); await sees('appear.a1=3 appear.a5=4 appear.a8=56 func=2 gap=0 out=1', '連點兩下只拿掉一項'); await p.click('#impPlan [data-in="1"]');
    await p.waitForTimeout(600); await p.click('#impPlan [data-out="2"]'); await p.waitForTimeout(600); await p.click('#impPlan [data-add="more"]'); const gone = await p.evaluate(() => JSON.stringify(QcStdImport.state().docs[0].doc.items.map((i) => !!i.skip.FQC))); await p.dblclick('#impPlan [data-all]');
    ok(!/out=/.test(await plan()) && /true/.test(gone), '連點「全部帶入」不會再動到別項 ' + await plan()); await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[4]; i.place = { FQC: 'appear.a5' }; QcStdImport.state().docs[0].pick = ''; });
    // an item of a printed check has no button there: the part it is for stands under the check, and the focus stays on the page
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.push({ name: 'Base', on: true, nos: 'T-B', all: [], kind: 'FG' }); d.keep = d.doc.items.map((i) => i.applies); d.doc.items.forEach((i, n) => { i.applies = n === 3 ? ['Column'] : ['Column', 'Base']; }); d.doc.items[3].skip = { IQC: true, FQC: true }; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    await p.click('#impPlan [data-in="3"]'); ok(await cellsOf('^1.毛邊') === '1.毛邊|毛刺:不可有（Column）', '固定格下面寫出只適用哪個料號 ' + await cellsOf('^1.毛邊')); ok(await p.evaluate(() => document.activeElement.dataset.view) === 'FQC', '放進固定格後，焦點回到這張報告的按鈕');
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.length = 1; d.doc.items.forEach((i, n) => { i.applies = d.keep[n]; }); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    // what the review of 2026-12-24 found. More text than a cell holds: the first ones, and ≡ opens all; a sentence that stands there for each part is said once
    await p.evaluate(() => { const d = QcStdImport.state().docs[0], mk = (name, o) => Object.assign({}, d.doc.items[5], { name, skip: { IQC: true }, place: {}, applies: ['Column'] }, o); d.groups.push({ name: 'Base', on: true, nos: 'T-B', all: [], kind: 'FG' }); d.all = d.doc.items; d.keep = d.doc.items.map((i) => i.applies); d.doc.items.forEach((i) => { i.applies = ['Column', 'Base']; });
      d.doc.items = d.doc.items.concat(['Column', 'Base'].map((g) => mk('單體包裝:隔板不可破損', { applies: [g] })), [1, 2, 3, 4].map((k) => mk('單體包裝:' + k + '、內盒四角要貼平,膠帶長度與位置依照包裝規範作業', { applies: ['Column', 'Base'] })), mk('3.', { group: '組裝' }), mk('19.', { group: '組裝', applies: ['Column', 'Base'] }), mk('刮傷', { group: '外觀', no: '③', applies: ['Column', 'Base'] }), mk('刮傷', { group: '外觀', applies: ['Base'] }), mk('電鍍', { group: '外觀', applies: ['Column'] }), mk('電鍍', { group: '外觀', applies: ['Column', 'Base'] })); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    ok(await cellsOf('^8.包裝') === '8.包裝≡8|單體包裝:袋不可破損|整體包裝:數量|單體包裝:隔板不可破損+', '放不下就先列前幾項，≡ 寫出共幾項 ' + await cellsOf('^8.包裝')); ok(await cellsOf('^7.組裝|^2.刮傷|^4.電鍍') === '7.組裝|3.（Column）|19. ; 2.刮傷|外观:不可有刮痕,毛边等瑕疵|③ 刮傷|刮傷（Base） ; 4.電鍍', '只有編號、或只適用一個料號的項目也看得到；每個料號都有、又只重複印好的名稱就不寫 ' + await cellsOf('^7.組裝|^2.刮傷|^4.電鍍'));
    const calm = await boxes(); await p.click('#impForm [data-all-of="appear.a8"]'); ok(await p.locator('.pop .it').count() === 8 && !(await p.locator('.pop input, .pop [data-out]').count()) && await boxes() === calm, '≡ 打開全部 8 項，只看不選，表單不動'); await p.click('.pop b'); await p.keyboard.press('Escape'); ok(!(await p.locator('.pop').count()), '點過清單裡的文字，Esc 一樣關得掉');
    await p.click('#impForm [data-all-of="appear.a8"]'); await p.locator('#impForm td').first().click(); ok(!(await p.locator('.pop').count()), '點清單外面就關掉');
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.length = 1; d.doc.items = d.all; d.doc.items.forEach((i, n) => { i.applies = d.keep[n]; }); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    // a double click on an item opens the other view: the second click must not hit what stands there now
    const stand = () => p.evaluate(() => JSON.stringify(QcStdImport.state().docs[0].doc.items)), whole = await stand(); let astray = 0;
    for (let k = 0; k < await p.locator('#impForm button.it').count(); k++) for (const x of [2, 60]) { const e = p.locator('#impForm button.it').nth(k), n = await e.getAttribute('data-item'); await e.dblclick({ position: { x: Math.min(x, (await e.boundingBox()).width - 2), y: 6 } }); if (await p.evaluate(() => (document.activeElement.closest('tr[data-i]') || { dataset: {} }).dataset.i) !== n) astray++; await p.click('#impView [data-view="FQC"]'); }
    ok(await stand() === whole && !astray, '連點兩下項目文字，不會改到資料，游標停在那一項 ' + astray);
    // filled in, then straight back to the form with one click
    await p.click('#impForm .it[data-item="2"]'); await p.fill('tr[data-i="2"] input.num >> nth=0', '-6'); const to = await p.locator('#impView [data-view="FQC"]').boundingBox(); await p.mouse.move(to.x + 5, to.y + 5); await p.mouse.down(); await p.waitForTimeout(80); await p.mouse.up(); await p.waitForTimeout(50);
    ok(await p.locator('#impForm').count() === 1 && /-6~1kgf/.test(await p.innerText('#impForm .it[data-item="2"]')) && await p.evaluate(() => document.activeElement.dataset.view) === 'FQC', '改完數值，按一次就回到表單 ' + await p.evaluate(() => (document.querySelector('#impForm .it[data-item="2"]') || {}).innerText)); await p.evaluate(() => { QcStdImport.state().docs[0].doc.items[2].lsl = 0; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    // out of a check by hand and back
    const a3 = await plan(); await p.click('#impPlan [data-add="more"]'); await p.check('.ppick [data-pick="3"]'); await p.uncheck('.ppick [data-pick="3"]'); await p.click('.ppick [data-close]'); await p.click('#impPlan [data-in="3"]'); ok(await plan() === a3 && /appear.a1=3/.test(a3), '固定格的項目拿掉再帶入，回到原來那一格 ' + await plan());
    // the list stays under the mouse while items are ticked, also when the table above gets shorter
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.all = d.doc.items; d.doc.items = d.all.concat([1, 2, 3].map((k) => Object.assign({}, d.all[1], { name: '高度' + k, place: {}, skip: { IQC: true } }))); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    await p.click('#impPlan [data-add="gap"]'); const popAt = () => p.evaluate(() => { const r = document.querySelector('.pop').getBoundingClientRect(); return [r.left, r.top + scrollY].map(Math.round).join(); }), pop0 = await popAt(), rowsNow = () => p.locator('#impForm tr').count(), rows0 = await rowsNow(); for (const k of [7, 8, 9]) await p.check('.pop [data-pick="' + k + '"]'); ok(await popAt() === pop0 && await rowsNow() !== rows0, '勾選時清單不會跳開 ' + pop0 + ' → ' + await popAt()); await p.click('.pop [data-close]'); await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.doc.items = d.all; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    // opened near the lower edge of the window: the page moves until the whole list is seen; the bar with 全部匯入 stays on top of it
    await p.setViewportSize({ width: 1500, height: 620 }); await p.evaluate(() => { const b = document.querySelector('#impPlan [data-add="func"]'); scrollTo(0, b.getBoundingClientRect().bottom + scrollY - innerHeight + 40); }); await p.click('#impPlan [data-add="func"]');
    ok(await p.evaluate(() => { const r = document.querySelector('.pop').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; }), '在視窗下緣打開，整個清單都看得到'); await p.keyboard.press('Escape'); await p.click('#impPlan [data-add="gap"]'); await p.setViewportSize({ width: 1500, height: 280 }); await p.evaluate(() => { const r = document.querySelector('.pop').getBoundingClientRect(); scrollBy(0, r.top - 20); });
    ok(await p.evaluate(() => { const b = document.querySelector('#impSave'), r = b.getBoundingClientRect(), a = document.querySelector('.pop').getBoundingClientRect(); return a.top < r.bottom && a.right > r.left && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b; }), '清單不會蓋住上方的「全部匯入」'); await p.keyboard.press('Escape'); await p.setViewportSize({ width: 1500, height: 950 });
    // the first/last piece report has the limits in a cell of their own: what is yellow can be clicked, and says what is missing
    await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[0]; i.lsl = i.usl = null; }); await p.click('#impView [data-view="FAI"]'); const gapTo = p.locator('#impForm td.f-spec .it.need'); ok(await gapTo.count() === 1 && await gapTo.innerText() === '—' && await gapTo.getAttribute('title') === '上下限沒填或填反' && /黃底/.test(await p.innerText('#impPlan .hint')), '黃底的說明和提示'); await gapTo.click(); ok(await p.evaluate(() => (document.activeElement.closest('tr[data-i]') || { dataset: {} }).dataset.i) === '0', '首/末件的規格格子點得進去'); await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[0]; i.lsl = 0; i.usl = 1; }); await p.click('#impView [data-view="FQC"]');
    // (review before the PR) an item for one part only, out of its last report and back: still for that part only
    const again2 = () => p.evaluate(() => { QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.push({ name: 'Base', on: true, nos: 'T-B', all: [], kind: 'FG' }); d.all = d.doc.items; d.doc.items = d.all.map((i, n) => Object.assign({}, i, { applies: n === 1 ? ['Column'] : ['Column', 'Base'], skip: n === 1 ? { IQC: true, FAI: true, IPQC: true, OQC: true } : { IQC: true }, place: {} })); }); await again2();
    const both1 = await reps(); await p.click('#impPlan [data-out="1"]'); await p.waitForTimeout(600); await p.click('#impPlan [data-in="1"]'); ok(await reps() === both1 && await cellsOf('寬度') === '② 寬度 0~1mm Column|－+', '只適用一個料號的項目拿掉再帶入，不會跑到另一個料號 ' + both1 + ' → ' + await reps() + ' ' + await cellsOf('寬度'));
    // a requirement without a class behind ≡: the ≡ is yellow
    await p.evaluate(() => { const d = QcStdImport.state().docs[0], mk = (k) => Object.assign({}, d.doc.items[5], { name: '單體包裝:' + k + '、內盒四角要貼平,膠帶長度與位置依照包裝規範作業', applies: [k > 2 ? 'Base' : 'Column'], cls: k === 5 ? '' : 'MA' }); d.doc.items = d.doc.items.concat([1, 2, 3, 4, 5].map(mk)); }); await again2();
    const eq = p.locator('#impForm [data-all-of="appear.a8"]'), yellow = () => eq.evaluate((e) => getComputedStyle(e).backgroundColor + e.title); ok(await yellow() === 'rgb(255, 243, 205)沒有缺陷等級' && await p.locator('#impForm .it.need').count() === 0, '≡ 後面有沒填的，≡ 就是黃底並說明 ' + await yellow());
    await p.evaluate(() => QcStdImport.state().docs[0].doc.items.slice(-1)[0].cls = 'MA'); await again2(); ok(!/243, 205/.test(await yellow()), '補好就不黃 ' + await yellow());
    // the list of a ≡ that is not needed any more shuts
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.doc.items = d.doc.items.filter((i, n) => n !== 5 && n !== 6 && n !== 8); }); await again2(); await eq.click(); ok(await p.locator('.pop .it').count() === 4, '≡4'); await p.locator('#impDoc .imprep input[type=checkbox]').nth(1).uncheck(); ok(!(await eq.count()) && !(await p.locator('.pop').count()), '不需要 ≡ 了，清單跟著關');
    // what is not saved does not stand in the way
    await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items.slice(-1)[0]; i.cls = ''; }); await again2(); ok(await msg() === '' && !(await p.locator('[data-cls="MA"]').count()), '沒勾的料號，項目沒填不擋匯入 ' + await msg()); await base(true); ok(/缺陷等級/.test(await msg()), '勾回來就要填 ' + await msg());
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.length = 1; d.doc.items = d.all; d.groups[0].nos = 'T-V, t-v'; }); ok(await inFqc() === 'T-V:7', '同一個料號填兩次，只存一版 ' + await inFqc()); await p.evaluate(() => { QcStdImport.state().docs[0].groups[0].nos = 'T-V'; }); await again2();
    // a text marked in the list and let go beside it; a click anywhere else shuts it
    await p.click('#impPlan [data-add="size"]'); await p.fill('.pop input[type=search]', '寬'); const sf = await p.locator('.pop input[type=search]').boundingBox(), px = await p.locator('.pop').boundingBox(); await p.mouse.move(sf.x + 30, sf.y + 10); await p.mouse.down(); await p.mouse.move(px.x - 12, sf.y + 12, { steps: 4 }); await p.mouse.up(); ok(await p.locator('.pop').count() === 1 && await p.inputValue('.pop input[type=search]') === '寬', '在清單裡選字、放開時滑到外面，清單不關');
    await p.click('#impDoc h3'); ok(!(await p.locator('.pop').count()), '點表單上方的空白也會關');
    // the mouse let go where the page is not told: the screen goes on
    const bx = await p.locator('#impForm .it').first().boundingBox(); await p.mouse.move(bx.x + 4, bx.y + 6); await p.mouse.down(); await p.evaluate(() => { QcStdImport.state().docs[0].view = 'OQC'; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }); const kept = await p.getAttribute('#impPlan', 'data-proc'); await p.evaluate(() => window.dispatchEvent(new Event('dragend'))); await p.waitForTimeout(40); ok(kept === 'FQC' && await p.getAttribute('#impPlan', 'data-proc') === 'OQC', '按著時不重畫，拖曳結束就重畫 ' + kept); await p.mouse.move(5, 5); await p.mouse.up(); await p.click('#impView [data-view="FQC"]');
    // from one field straight to the next: click, list, tick, Tab
    const low = p.locator('tr[data-i="2"] input.num').nth(0), high = p.locator('tr[data-i="2"] input.num').nth(1), it2 = () => p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[2]; return [i.lsl, i.usl, i.cls].join(); }); await p.click('#impForm .it[data-item="2"]');
    await low.fill('-7'); await high.click(); await p.keyboard.press('Control+a'); await p.keyboard.type('7'); await p.keyboard.press('Tab'); await p.waitForTimeout(40); ok(await it2() === '-7,7,MA' && await p.evaluate(() => document.activeElement.matches('tr[data-i="2"] input.u')), '下限填完直接點上限、再按 Tab，都接得下去 ' + await it2());
    await low.fill('-8'); const sel = await p.locator('tr[data-i="2"] select').elementHandle(); await sel.click(); await p.waitForTimeout(60); ok(await sel.evaluate((e) => e.isConnected && document.activeElement === e), '接著點缺陷等級，選單不會被換掉'); await sel.selectOption('MI'); await p.waitForTimeout(40); ok(await it2() === '-8,7,MI' && await p.evaluate(() => document.activeElement.matches('tr[data-i="2"] select')) && await low.inputValue() === '-8', '選了就算 ' + await it2());
    await low.fill('0'); const tick = await p.locator('tr[data-i="2"] td:first-child input').boundingBox(); await p.mouse.move(tick.x + 5, tick.y + 5); await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); ok(await p.evaluate(() => QcStdImport.state().docs[0].doc.items[2].on) === false, '接著點勾選框，按一次就算'); await p.check('tr[data-i="2"] td:first-child input'); await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[2]; i.usl = 1; i.cls = 'MA'; }); await again2();
    await p.evaluate(() => { const d = QcStdImport.state().docs[0].doc; d.rev = ''; d.warnings = [{ k: 'noRev' }]; }); await again2(); await p.fill('#imp [data-g="0"]', 'T-V2'); await p.click('#impHints button:not(.hintx)'); await p.waitForTimeout(40); ok(await p.evaluate(() => document.activeElement.id === 'impRevIn' && document.activeElement.classList.contains('flash')), '改了料號直接點提示，游標到要補的欄位'); await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.doc.rev = 'A'; d.doc.warnings = []; d.groups[0].nos = 'T-V'; }); await again2(); await p.click('#impView [data-view="FQC"]');
    // scrolled sideways in a small window: stays there after a click. Long values part at ~, never in a number
    await p.setViewportSize({ width: 640, height: 950 }); await p.evaluate(() => { document.querySelector('#impPlan .wide').scrollLeft = 120; }); const sx = () => p.evaluate(() => document.querySelector('#impPlan .wide').scrollLeft); await p.click('#impPlan [data-add="gap"]'); const s1 = await sx(); await p.keyboard.press('Escape'); ok(s1 === 120 && await sx() === 120, '左右捲過的表單，按了按鈕還在原位 ' + s1);
    await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[2]; i.lsl = 110.25; i.usl = 111.75; }); for (const w of [811, 900, 1000, 1200]) { await p.setViewportSize({ width: w, height: 950 }); await again2(); const h = await p.evaluate(() => [...document.querySelectorAll('#impForm .it[data-item="2"] .lim > span')].map((x) => [x.textContent, Math.round(x.getBoundingClientRect().height)])); ok(h.length === 2 && h[0][0] === '110.25~' && h.every((x) => x[1] <= 24), '長的上下限只在 ~ 換行，寬 ' + w + ' ' + JSON.stringify(h)); } await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[2]; i.lsl = 0; i.usl = 1; }); await p.setViewportSize({ width: 1500, height: 950 }); await again2();
    // (second review before the PR) an item and its copy: one part has it once, whatever is ticked
    {
    const two = (f) => p.evaluate((x) => { const d = QcStdImport.state().docs[0], b = d.keep2[0], q = (name, applies) => Object.assign({}, b, { name, no: '', group: '標注尺寸檢測', kind: 'quant', unit: 'mm', cls: 'MA', lsl: 1, usl: 2, applies, skip: { IQC: true }, place: {}, flags: [] }); d.doc.items = [q('長度一', ['Column']), q('長度二', ['Column']), q('長度三', ['Column', 'Base'])]; d.groups = [{ name: 'Column', on: true, nos: 'T-V', all: [], kind: 'FG' }, { name: 'Base', on: true, nos: 'T-B', all: [], kind: 'FG' }]; if (x) x.split(',').forEach((n) => { d.doc.items[+n].cls = ''; d.doc.items[+n].flags = ['no-class']; }); d.view = 'FQC'; d.pick = ''; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }, f || '');
    const part = (n, on) => p.evaluate(([k, x]) => { QcStdImport.state().docs[0].groups[k].on = x; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }, [n, on]), has = (no, proc) => p.evaluate(([a, b]) => QcStdImport.rowsOf(QcStdImport.state().docs[0]).filter((x) => x.partno === a && x.process === b).map((x) => x.items.map((i) => i.name + (i.lsl === 1 ? '' : i.lsl)).join()).join(' + '), [no, proc]);
    const viewOf = (v) => p.click('#impView [data-view="' + v + '"]'), plus = (name) => p.locator('#impPlan [data-field="out"] .pi', { hasText: name }).locator('[data-in]').click(), minus = (name) => p.locator('#impForm td', { hasText: name }).locator('[data-out]').first().click(), catPart = '#impCats [data-cat="標注尺寸檢測"][data-part="';
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.keep2 = d.doc.items; d.keep3 = d.groups; d.keep4 = d.open; d.open = { '標注尺寸檢測': true }; });
    await two(); await part(0, false); await plus('長度一'); ok(await has('T-B', 'FQC') === '長度一,長度三' && await has('T-B', 'OQC') === '長度三', '只帶進這張報告 ' + await has('T-B', 'FQC')); await viewOf('');
    await p.click(catPart + 'Base"]'); ok(await has('T-B', 'FQC') === '長度一,長度二,長度三' && await has('T-B', 'OQC') === '長度一,長度二,長度三' && await p.isChecked(catPart + 'Base"]'), '整個分類給這個料號，每張報告都有、也只有一次 ' + await has('T-B', 'FQC') + ' / ' + await has('T-B', 'OQC'));
    const seen = async (v) => { const sum = await p.innerText('#impCats [data-sum="Base"] [data-rpt="' + v + '"]'); await viewOf(v); const lines = await p.locator('#impForm .it', { hasText: '長度一' }).count(), out = await p.locator('#impPlan [data-field="out"] .pi', { hasText: '長度一' }).count(); await viewOf(''); return [sum, lines, out].join(); };
    ok(await seen('FQC') === '3,1,0' && await seen('OQC') === '3,1,0', '合計和表單也只算一次 ' + await seen('FQC') + ' / ' + await seen('OQC'));
    await p.click(catPart + 'Base"]'); ok(await has('T-B', 'FQC') === '' && !(await p.isChecked(catPart + 'Base"]')), '取消勾選就都沒有 ' + await has('T-B', 'FQC'));
    await two(); await part(0, false); await plus('長度一'); await part(0, true); await viewOf(''); await p.click(catPart + 'Column"]'); if (!(await p.isChecked(catPart + 'Column"]'))) await p.click(catPart + 'Column"]'); ok(await has('T-V', 'FQC') === '長度一,長度二,長度三', '料號勾回來再給整個分類，也只有一次 ' + await has('T-V', 'FQC'));
    await two(); await part(0, false); await plus('長度一'); await viewOf(''); await p.click(catPart + 'Column"]'); if (await p.isChecked(catPart + 'Column"]')) await p.click(catPart + 'Column"]'); await viewOf('FQC'); if (await p.locator('#impPlan [data-all]').count()) await p.click('#impPlan [data-all]'); ok(await has('T-B', 'FQC') === '長度一,長度二,長度三' && !(await p.locator('#impPlan [data-in]').count()), '原來那份沒有料號了，全部帶入也只有一次 ' + await has('T-B', 'FQC'));
    // what was filled in is still there after － and ＋
    await two('0'); await part(0, false); await plus('長度一'); const cp = '#impCats tr[data-i="1"] '; await viewOf(''); await p.locator(cp + 'input.num').nth(0).fill('0.5'); await p.locator(cp + 'select').selectOption('CR'); await p.waitForTimeout(40); await viewOf('FQC'); await minus('長度一'); ok(await has('T-B', 'FQC') === '長度三', '拿掉 ' + await has('T-B', 'FQC')); await p.waitForTimeout(600); await plus('長度一'); ok(await has('T-B', 'FQC') === '長度一0.5,長度三' && await msg() === '', '拿掉再帶入，填過的上下限和等級還在 ' + await has('T-B', 'FQC') + await msg());
    // … and after the part was taken from the whole category and given back: each part gets its own values again, the other part is left alone
    const tickPart = async (g, on) => { await viewOf(''); for (let k = 0; k < 2 && await p.isChecked(catPart + g + '"]') !== on; k++) await p.click(catPart + g + '"]'); };
    for (const [m, extra] of [['一個料號', false], ['兩個料號', true]]) {
      await two(); await p.evaluate(() => { QcStdImport.state().docs[0].doc.items[0].skip.FQC = true; }); const own = [await has('T-V', 'FAI'), await has('T-V', 'FQC')].join('/'); await part(0, false); await plus('長度一'); await viewOf(''); await p.locator(cp + 'input.num').nth(0).fill('0.5'); await p.keyboard.press('Tab'); await p.waitForTimeout(40);
      await tickPart('Base', true); if (extra) await tickPart('Column', false); await tickPart('Base', false); await tickPart('Base', true); ok(await has('T-B', 'FQC') === '長度一0.5,長度二,長度三' && await has('T-B', 'FAI') === '長度一0.5,長度二,長度三', m + '拿掉再給，仍是改過的上下限 ' + await has('T-B', 'FQC') + ' / ' + await has('T-B', 'FAI'));
      if (extra) await tickPart('Column', true); await part(0, true); ok([await has('T-V', 'FAI'), await has('T-V', 'FQC')].join('/') === own, m + '，另一個料號不受影響 ' + own + ' → ' + [await has('T-V', 'FAI'), await has('T-V', 'FQC')].join('/')); }
    await two(); await part(0, false); await plus('長度一'); await viewOf(''); await p.locator(cp + 'input.num').nth(0).fill('0.5'); await p.keyboard.press('Tab'); await p.waitForTimeout(40); await tickPart('Column', false); await tickPart('Base', true); await tickPart('Base', false); await viewOf('FQC'); ok(await has('T-B', 'FQC') === '', '兩個料號都取消，就都沒有'); await p.click('#impPlan [data-all]'); ok(await has('T-B', 'FQC') === '長度一0.5,長度二,長度三', '全部帶入也用改過的那一份 ' + await has('T-B', 'FQC'));
    // the class for all: as many as the line says
    await two('0,1,2'); await part(0, false); ok(/1 項/.test(await p.innerText('#impDoc .imprep:has([data-cls])')), '只問會存的那一項'); await p.click('#impDoc [data-cls="MI"]'); ok(await p.evaluate(() => QcStdImport.state().docs[0].doc.items.map((i) => i.cls).join()) === ',,MI', '「全部設為」只設寫出來的那幾項'); await part(0, true); ok(/2 項/.test(await msg()), '料號勾回來就要填 ' + await msg());
    // one number at two parts, a part without a number, a category for no report
    await two(); await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups[1].nos = 't-v'; d.doc.items[1].applies = ['Base']; }); ok(await has('T-V', 'FQC') === '長度一,長度二,長度三', '兩個料號欄填同一個料號，合成一版 ' + await has('T-V', 'FQC')); await two(); await part(0, false); await plus('長度一'); await part(0, true); await p.evaluate(() => { QcStdImport.state().docs[0].groups[1].nos = 't-v'; }); ok(await has('T-V', 'FQC') === '長度一,長度二,長度三', '其中一項有兩份時，也只存一次 ' + await has('T-V', 'FQC'));
    await two(); await p.evaluate(() => { QcStdImport.state().docs[0].groups[1].nos = ' '; }); ok(/料號/.test(await msg()), '勾選的料號沒填料號，不能匯入 ' + await msg()); await part(1, false); ok(await msg() === '', '不勾就可以 ' + await msg());
    await two('0'); await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[0]; ['IQC', 'FAI', 'IPQC', 'FQC', 'OQC'].forEach((x) => { i.skip[x] = true; }); }); ok(await msg() === '', '哪張報告都不帶的項目，沒填不擋匯入 ' + await msg());
    // half a value: the screen may be drawn again at any time (another file has been read), what is typed stays
    const redraw = () => p.evaluate(() => { QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }), n0 = p.locator('#impCats tr[data-i="0"] input.num').nth(0), it0 = () => p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[0]; return [i.lsl, i.cls].join(); });
    await two(); await viewOf(''); await n0.click(); await p.keyboard.press('Control+a'); for (const c of '-0.15') { await p.keyboard.type(c); await redraw(); } const typed = await n0.inputValue(); await p.keyboard.press('Tab'); await p.waitForTimeout(40); ok(typed === '-0.15' && await it0() === '-0.15,MA', '輸入到一半畫面重畫，數字不會少 ' + typed + ' → ' + await it0()); ok(/-0\.15/.test(await p.evaluate(() => { document.querySelector('#impView [data-view="FQC"]').click(); return document.querySelector('#impForm').innerText; })), '離開之後就照新的值畫'); await viewOf('');
    // the class with the keyboard: two steps, two letters, and only then the line may leave the list
    const c0 = p.locator('#impCats tr[data-i="0"] select'); await two('0'); await viewOf(''); await p.check('#impOnly'); await p.keyboard.press('Tab'); await c0.focus(); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(40); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(40); const mid = await it0(); await p.keyboard.press('Tab'); await p.waitForTimeout(40); ok(mid === '1,MA' && !(await p.locator('#impCats tr[data-i="0"]').count()), '用方向鍵選等級，按兩下就是第二個，離開才從待核對拿掉 ' + mid); await p.uncheck('#impOnly');
    await two('0'); await viewOf(''); await c0.focus(); await p.keyboard.type('MI'); await p.waitForTimeout(40); ok(await it0() === '1,MI', '打字選等級 ' + await it0()); await p.keyboard.press('Tab'); await p.waitForTimeout(40);
    const sx0 = await c0.elementHandle(); await sx0.click(); await p.waitForTimeout(40); await redraw(); ok(await sx0.evaluate((e) => e.isConnected), '選單打開時畫面重畫，選單不會被換掉'); await p.keyboard.press('Escape'); await p.click('#impDoc h3'); await p.waitForTimeout(40);
    await p.evaluate(() => { QcStdImport.state().docs[0].doc.notes = [{ s: '註一', page: '1' }, { s: '註二', page: '1' }]; }); await redraw(); await p.click('#impDoc details summary'); await redraw(); await p.locator('#impDoc details .note button').first().click(); ok(await p.locator('#impDoc details[open] .note').count() === 1, '圖面註記加入一條，清單還開著'); await p.click('#impDoc details summary'); await redraw(); ok(!(await p.locator('#impDoc details[open]').count()), '關掉就關掉');
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.doc.notes = []; d.doc.items = d.keep2; d.groups = d.keep3; d.open = d.keep4; }); await redraw(); await viewOf('FQC');
    // pressed once more while it is still saving: stored once
    await p.evaluate(() => { const o = QcStdImport.open; window.reOpen = o; window.saves = 0; QcStdImport.open = (app) => { app.save = (rows) => { window.saves++; window.sent = rows; return new Promise((go) => { window.endSave = () => go([]); }); }; o(app); }; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    // a picture just chosen is still being made smaller: the save waits for it
    await viewOf(''); if (!(await p.locator('#impCats .figadd').count())) await p.locator('#impCats [data-open]').first().click(); await p.evaluate(() => { const was = QcFigure.shrink; QcFigure.shrink = (f) => new Promise((go, no) => { window.shrunk = () => { QcFigure.shrink = was; was(f).then(go, no); }; }); });
    { const row2 = p.locator('#impCats tr[data-i]:has(.figadd)').nth(1), i2 = await row2.getAttribute('data-i'), [late] = await Promise.all([p.waitForEvent('filechooser'), row2.locator('.figadd').click()]);
      const i0 = await p.locator('#impCats tr[data-i]:has(.figadd)').first().getAttribute('data-i'), [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator('#impCats .figadd').first().click()]); await fc.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); await p.waitForFunction(() => window.shrunk); await p.click('#impSave'); await p.waitForTimeout(60); const early = await p.evaluate(() => window.saves); await p.evaluate(() => shrunk()); await p.waitForFunction(() => window.saves === 1);
      ok(early === 0 && await p.evaluate((k) => { const i = QcStdImport.state().docs[0].doc.items[k], r = window.sent.map((r) => r.items.find((x) => x.name.endsWith(i.name))).filter(Boolean); return !!i.fig && r.length > 0 && r.every((x) => x.fig && x.fig.h === i.fig.h); }, +i0), '剛選的附圖還在處理就按匯入，會等它，圖一起存進去 ' + early);
      await late.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); await p.waitForTimeout(400); ok(await p.evaluate((k) => !QcStdImport.state().docs[0].doc.items[k].fig && document.querySelector('#toast').textContent === QcI18n.t('impLocked', 'tw'), +i2), '存檔途中才選好的附圖不會放上去，並說明原因 ' + await p.textContent('#toast')); await p.evaluate((k) => { delete QcStdImport.state().docs[0].doc.items[k].fig; }, +i0); }
    await viewOf('OQC'); const off = await p.isDisabled('#impSave'); await p.evaluate(() => { document.querySelector('#impSave').click(); }); await p.waitForTimeout(40); ok(off && await p.evaluate(() => window.saves) === 1, '還在存的時候換一張報告，「全部匯入」不能再按一次 ' + await p.evaluate(() => window.saves));
    ok(await p.evaluate(() => [...document.querySelectorAll('#impDoc input:not(#impOnly), #impDoc select, #impDoc textarea')].every((e) => e.disabled) && !document.querySelector('#impPlan [data-out], #impPlan [data-in], #impPlan [data-add]')), '還在存的時候，正在存的檔案不能再改'); await viewOf(''); if (!(await p.locator('#impCats tr[data-i]').count())) await p.locator('#impCats [data-open]').first().click(); ok(await p.locator('#impCats tr[data-i]').count() > 0 && await p.evaluate(() => [...document.querySelectorAll('#impCats input, #impCats select, #impCats textarea')].every((e) => e.disabled)), '依分類看也一樣'); await viewOf('OQC');
    await p.evaluate(() => { window.endSave(); }); await p.waitForFunction(() => QcStdImport.state().docs[0].state === 'saved'); await p.evaluate(() => { QcStdImport.open = window.reOpen; QcStdImport.state().docs[0].state = 'ok'; delete QcStdImport.state().docs[0].saved; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }); await p.waitForTimeout(40); ok(await p.isEnabled('#impSave'), '存完就能再按'); await viewOf('FQC');
    }
    // (small things of the first try) what the user was using is still in use after the screen is drawn anew
    {
    const redraw = () => p.evaluate(() => { QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }), W = async (t) => { await p.waitForTimeout(t || 40); await p.evaluate(() => new Promise((go) => requestAnimationFrame(() => setTimeout(go, 0)))); },   // and a frame: a window says that it was shut together with the next one
       viewOf = (v) => p.click('#impView [data-view="' + v + '"]');
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.kept = [d.doc.items, d.groups, d.open, d.doc.notes, d.doc.warnings, d.doc.rev, d.edit, d.view, d.only]; });
    const fresh = (v, more) => p.evaluate(([v, more]) => {
      const d = QcStdImport.state().docs[0], b = d.kept[0][0], q = (name, x) => Object.assign({}, b, { name, no: '', page: '1', group: '尺寸', kind: 'quant', unit: 'mm', cls: 'MA', method: '卡尺', lsl: 1, usl: 2, spec: name + ' 的規格文字', applies: ['Column', 'Base'], skip: { IQC: true }, place: {}, flags: [], fig: null, of: undefined, was: undefined }, x);
      d.doc.items = [q('長一'), q('長二', { cls: '', flags: ['no-class'] }), q('重一', { group: '重量', unit: 'g', skip: { IQC: true, FQC: true } }), q('長三', { cls: '', flags: ['no-class'], lsl: null, usl: null }), q('毛刺:不可有', { group: '外觀', kind: 'qual', unit: '', lsl: null, usl: null }), q('長四', { applies: ['Column'] })];
      d.groups = [{ name: 'Column', on: true, nos: 'T-V', all: [], kind: 'FG' }, { name: 'Base', on: true, nos: 'T-B', all: [], kind: 'FG' }]; d.open = { 尺寸: true, 重量: true }; d.doc.notes = [{ s: '註一', page: '1' }, { s: '註二', page: '1' }, { s: '註三', page: '2' }]; d.notesOpen = true; d.doc.rev = 'A';
      d.doc.warnings = [{ k: 'noGeneral' }, { k: 'gapUnread', page: '1' }, { k: 'hasSystem', page: 'x.xlsx' }]; d.only = false; d.edit = null; d.woOpen = null; d.pick = d.find = ''; d.view = v; Object.assign(d, more || {}); if (d.edit === 0) d.edit = d.doc.items[0]; QcStdPage.setLang('cn'); QcStdPage.setLang('tw');
    }, [v, more]);
    const DATA = () => p.evaluate(() => { const d = QcStdImport.state().docs[0]; return JSON.stringify([d.doc.items.map((i) => [i.name, i.on, i.applies, i.skip, i.cls, i.lsl, i.usl, i.place]), d.groups, d.doc.notes.length, d.wo]); });
    // every button and every tick, one after the other: Space or Enter, once and once more
    const ALL = '#impHints button, #impDoc button, #impDoc input[type=checkbox], #impDoc summary', lost = [], strayed = []; let tried = 0;
    const here = () => p.evaluate(() => { const a = document.activeElement, box = a.closest('tr[data-i], .pi[data-item], [data-field], [data-box], #impHints, #impView, #impDoc'); return { body: a === document.body, tag: a.tagName + (a.type ? ':' + a.type : ''), what: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 30) + JSON.stringify(a.dataset), box: box ? box.id || JSON.stringify(box.dataset) : '' }; });
    for (const [name, v, more] of [['依分類', '', {}], ['依分類，改', '', { edit: 0, woOpen: '尺寸' }], ['只看待核對', '', { only: true }], ['FQC', 'FQC', {}], ['FQC，清單打開', 'FQC', { pick: 'more' }], ['IQC', 'IQC', {}]]) {
      await fresh(v, more); const n = await p.locator(ALL).count();
      for (let k = 0; k < n; k++) {
        await fresh(v, more); const e = p.locator(ALL).nth(k), tag = await e.evaluate((x) => x.tagName + (x.type === 'checkbox' ? ':checkbox' : '')); if (await e.evaluate((x) => x.disabled || x.matches('.figadd') || !x.getClientRects().length)) continue;
        await e.focus(); const was = await here(), key = tag === 'INPUT:checkbox' ? 'Space' : 'Enter'; await p.keyboard.press(key); await W(5); tried++; const one = await here(); if (one.body) { lost.push(name + ' ' + was.what); continue; }
        // when the button is gone, pressing again changes nothing (＋ and － of one item take turns, as before)
        if (key === 'Enter' && one.what !== was.what) { const d1 = await DATA(); await p.keyboard.press('Enter'); await W(5); if (await DATA() !== d1 && !/data-(in|out)|"(in|out)":/.test(was.what)) strayed.push(name + ' ' + was.what + ' → ' + one.what); }
      }
    }
    ok(tried > 150 && !lost.length, '每個按鈕和勾選框用鍵盤按過，游標都還在（試了 ' + tried + ' 個）' + lost.slice(0, 12).join(' ｜ ')); ok(!strayed.length, '按鈕不見了，再按一次 Enter 不會動到別的 ' + strayed.slice(0, 8).join(' ｜ '));
    const on = (css) => p.evaluate((c) => document.activeElement.matches(c), css), focus = (css) => p.locator(css).first().focus(), press = async (k) => { await p.keyboard.press(k); await W(); };
    await fresh(''); await focus('#impCats [data-open="外觀"]'); await press('Enter'); ok(await on('#impCats [data-open="外觀"][aria-expanded="true"]'), '打開分類，游標還在那個分類'); await press('Tab'); ok(await on('#impCats [data-cat="外觀"]'), '再按 Tab 就到它的下一格');
    await fresh(''); await focus('#impHints .hintx'); await press('Enter'); ok(await p.locator('#impHints .notice').count() === 2 && await on('#impHints'), '關掉一條提示，游標停在提示區'); await press('Tab'); ok(await on('#impHints .notice button'), '按 Tab 到下一條提示');
    await fresh(''); await focus('#impDoc details .note button'); await press('Enter'); await press('Enter'); ok(await p.locator('#impDoc details .note').count() === 2, '註記加入一條，再按一次 Enter 不會多加');
    await fresh('', { only: true }); await focus('tr[data-i="1"] select'); await p.keyboard.type('MA'); await press('Tab'); ok(!(await p.locator('tr[data-i="1"]').count()) && !(await on('body')), '只看待核對：填完那一項就離開清單，游標沒有跑掉');
    await fresh('', { edit: 0 }); await focus('[data-same]'); await press('Enter'); ok(await on('tr[data-i="0"] [data-edit]'), '「與分類相同」按完，游標回到那一項的「改」');
    for (const [css, what] of [['tr[data-i="0"] textarea', '項目名稱'], ['tr[data-i="0"] input.num', '下限'], ['#impRevIn', '版本']]) { await fresh(''); await focus(css); await press('End'); await p.keyboard.type('5'); await press('Enter'); ok(await on(css) && await p.evaluate(() => document.activeElement.selectionStart === document.activeElement.value.length), what + '打完按 Enter，游標留在那一格'); }
    ok(await p.evaluate(() => QcStdImport.state().docs[0].doc.rev) === 'A5', '也已經記下來');
    await fresh('FQC'); await focus('#impPlan [data-in]'); const d0 = await DATA(); await p.evaluate(() => { const b = document.activeElement; for (let k = 0; k < 3; k++) { const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, repeat: true }); if (b.dispatchEvent(e)) b.click(); } }); ok(await DATA() === d0, 'Enter 按住不放，不會連續按下去');
    // a text that is marked stays marked
    const words = (css) => p.evaluate((c) => { const e = document.querySelector(c), r = document.createRange(); r.selectNodeContents(e); e.scrollIntoView({ block: 'center' }); const b = r.getClientRects()[0]; return [b.left + 1, b.top + b.height / 2, b.right - 1]; }, css), marked = () => p.evaluate(() => String(getSelection()));
    const drag = async (css, back) => { const m = await words(css), [x, z] = back ? [m[2], m[0]] : [m[0], m[2]]; await p.mouse.move(x, m[1]); await p.mouse.down(); await p.mouse.move((x + z) / 2, m[1], { steps: 3 }); await p.mouse.move(z, m[1], { steps: 3 }); await p.mouse.up(); await W(60); return marked(); };
    for (const back of [false, true]) { await fresh(''); await p.locator('tr[data-i="0"] input.num').first().fill('-7'); const m = await drag('tr[data-i="0"] .c-impSpec', back); ok(/規格文/.test(m) && await p.evaluate(() => QcStdImport.state().docs[0].doc.items[0].lsl) === -7 && await p.evaluate(() => { const s = getSelection(); return s.anchorNode.isConnected; }), '改完欄位馬上選規格文字，選到的還在' + (back ? '（由右往左）' : '') + ' ' + m); await redraw(); ok(await marked() === m, '畫面再重畫也還在 ' + await marked()); const dir = await p.evaluate(() => { const s = getSelection(); return s.anchorOffset > s.focusOffset; }); ok(dir === back, '選的方向不變'); }
    { const m = await words('tr[data-i="0"] .c-impSpec'); await p.mouse.click(m[0] + 8, m[1], { clickCount: 3 }); await W(); const t3 = (await marked()).trim(); await redraw(); ok(/長一 的規格文字/.test(t3) && (await marked()).trim() === t3, '按三下選整格，重畫後還在 ' + t3); }
    await p.evaluate(() => { const i = QcStdImport.state().docs[0].doc.items[0]; i.spec = '換掉的文字'; }); await redraw(); ok(await marked() === '', '文字換掉了就不再選 ' + await marked()); await fresh(''); await drag('tr[data-i="0"] .c-impSpec'); await p.mouse.click(5, 5); await W(); ok(await marked() === '', '點旁邊就取消選取');
    await fresh(''); await focus('tr[data-i="0"] textarea'); await p.keyboard.press('Control+a'); await redraw(); ok(await on('tr[data-i="0"] textarea') && await p.evaluate(() => document.activeElement.selectionEnd - document.activeElement.selectionStart) === 2, '欄位裡選的字也還在');
    // the table stays where it was pushed to, each category by itself
    await p.setViewportSize({ width: 700, height: 900 }); await fresh(''); const side = () => p.evaluate(() => [...document.querySelectorAll('.impItems')].map((e) => Math.round(e.parentElement.scrollLeft))); await p.evaluate(() => { [...document.querySelectorAll('.impItems')].forEach((e, k) => { e.parentElement.scrollLeft = [150, 60][k]; }); }); const s0 = await side(); await p.locator('tr[data-i="0"] input.num').nth(1).evaluate((e) => e.focus({ preventScroll: true })); await p.keyboard.press('Control+a'); await p.keyboard.type('9'); await press('Enter'); ok(s0.join() === '150,60' && (await side()).join() === '150,60', '視窗較窄時，填完一格，每個分類的表都停在原來的位置 ' + s0 + ' → ' + await side());
    await p.click('#impCats [data-open="外觀"]'); ok((await side()).slice(0, 2).join() === '150,60' || (await side()).join().indexOf('150') === 0, '打開別的分類也不會捲回去 ' + await side()); await p.setViewportSize({ width: 1500, height: 950 });
    // the end of a long page: drawing anew does not push the page up
    await fresh('FQC'); await p.evaluate(() => scrollTo(0, 1e6)); const y0 = await p.evaluate(() => scrollY); await p.evaluate(() => document.querySelector('#impFiles tr.pickable').click()); ok(y0 > 100 && await p.evaluate(() => scrollY) === y0, '捲到最下面時重畫，頁面不會跳 ' + y0 + ' → ' + await p.evaluate(() => scrollY));
    // (review of the small things) hints above a page that is pushed down a little; a mark is taken away by a click on it; every file has its own places
    await fresh(''); await p.evaluate(() => scrollTo(0, 40)); await p.locator('tr[data-i="0"] input[type=checkbox]').first().evaluate((e) => e.click()); ok(await p.evaluate(() => scrollY) === 40, '捲下去一點時按勾選框，頁面不會跳 40 → ' + await p.evaluate(() => scrollY));
    for (const [css, v, more] of [['#impFiles tr.pickable td', '', {}], ['.ppick .pt', 'FQC', { pick: 'size' }]]) { await fresh(v, more); const m = await drag(css); await W(600); const c = await words(css); await p.mouse.click(c[0] + 4, c[1]); await W(80); ok(m.length > 1 && await marked() === '', '點一下選到的字，就取消選取 ' + m + ' → ' + await marked()); }
    { await fresh(''); await p.locator('tr[data-i="0"] input.num').first().fill('-7'); const z = await words('tr[data-i="1"] .c-impSpec'), sel = await p.locator('tr[data-i="1"] select').boundingBox(); await p.mouse.move(z[0], z[1]); await p.mouse.down(); await p.mouse.move(sel.x + 4, sel.y + 8, { steps: 6 }); const held = (await marked()).trim(); await p.mouse.up(); await W(80); ok(/長二 的規格文字/.test(held) && (await marked()).trim() === held, '選到缺陷類別上面才放開，選到的還在 ' + held.slice(0, 40) + ' → ' + (await marked()).slice(0, 40)); }
    { await fresh(''); await p.evaluate(() => { const r = document.createRange(), s = getSelection(); r.selectNodeContents(document.querySelector('tr[data-i="1"]').parentElement); s.removeAllRanges(); s.addRange(r); }); const m = await marked(); await p.locator('tr[data-i="1"] .figadd').click(); await W(80); ok(m.length > 10 && await marked() === m, '選到的字中間有按鈕，按了按鈕，選到的還在'); }
    { await fresh(''); const t0 = await words('#imp .imphead h2'), z = await words('#impFiles tr.pickable td'); await p.mouse.move(t0[0], t0[1]); await p.mouse.down(); await p.mouse.move(z[2], z[1], { steps: 6 }); await p.mouse.up(); await W(80); const m = await marked(); await p.evaluate(() => { document.querySelector('#impFiles tr.pickable').click(); }); await W(); ok(m.length > 10 && await marked() === m, '從標題選到檔名，重畫後選的還是同一段 ' + JSON.stringify([m.length, (await marked()).length])); }
    await p.evaluate(() => { const D = QcStdImport.state().docs, d = D[0]; D.push(Object.assign({}, d, { file: 'zz-other.pdf', kept: undefined, groups: d.groups.map((g) => Object.assign({}, g)), doc: Object.assign({}, d.doc, { items: d.doc.items.map((i) => Object.assign({}, i)) }) })); }); await p.setViewportSize({ width: 700, height: 900 }); await fresh(''); await p.evaluate(() => { document.querySelector('.impItems').parentElement.scrollLeft = 150; }); await p.locator('tr[data-i="0"] input.num').first().evaluate((e) => e.focus({ preventScroll: true })); await p.locator('#impFiles tr.pickable').nth(1).evaluate((e) => e.click()); await W();
    ok(await p.evaluate(() => document.querySelector('.impItems').parentElement.scrollLeft) === 0, '換到另一個檔案，表格從最左邊開始'); ok(await on('body'), '游標不會跑到另一個檔案的同一格'); await p.evaluate(() => { document.querySelector('#impFiles tr.pickable').click(); QcStdImport.state().docs.splice(-1); }); await p.setViewportSize({ width: 560, height: 900 }); await fresh('', { open: {} }); await p.evaluate(() => { document.querySelector('#impCats').scrollLeft = 60; }); await p.locator('#impCats input[type=checkbox]').first().evaluate((e) => e.click()); ok(await p.evaluate(() => document.querySelector('#impCats').scrollLeft) === 60, '視窗很窄時，分類總表也停在原來的位置'); await p.setViewportSize({ width: 1500, height: 950 });
    { await fresh(''); await focus('#imp [data-g="0"]'); await p.keyboard.press('End'); await p.keyboard.type(Array.from({ length: 9 }, (_, k) => ', LONG-NUMBER-' + k).join('')); const at = () => p.evaluate(() => { const e = document.querySelector('#imp [data-g="0"]'); return Math.round(e.scrollWidth - e.clientWidth - e.scrollLeft); }), x0 = await at(); await press('Enter'); ok(x0 <= 2 && await at() <= 2 && await on('#imp [data-g="0"]'), '很長的料號按 Enter 後，還看得到游標那一段 ' + [x0, await at()]); }
    { await fresh(''); await focus('tr[data-i="0"] .figadd'); const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.keyboard.press('Enter')]); await fc.setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') }); await p.waitForSelector('tr[data-i="0"] .figbtn');
      { await p.evaluate(() => { const D = QcStdImport.state().docs, d = D[0]; D.push(Object.assign({}, d, { file: 'zz-other.pdf', kept: undefined, groups: d.groups.map((g) => Object.assign({}, g)), doc: Object.assign({}, d.doc, { items: d.doc.items.map((i) => Object.assign({}, i)) }) })); }); await redraw(); await focus('tr[data-i="0"] .figbtn'); await press('Enter'); await p.waitForSelector('#figDlg[data-state="ok"]'); await p.locator('#impFiles tr.pickable').nth(1).evaluate((e) => e.click()); await p.keyboard.press('Escape'); await W(60); const there = await p.locator('tr[data-i="0"] .figbtn').count(); ok(there === 1 && await on('body'), '看圖時換到另一個檔案，關掉後游標不會跑到那個檔案的同一格 ' + there + JSON.stringify(await here())); await p.evaluate(() => { document.querySelector('#impFiles tr.pickable').click(); QcStdImport.state().docs.splice(-1); }); await redraw(); }
      for (const [how, end] of [['Escape', '.figbtn'], ['figRemove', '']]) { await focus('tr[data-i="0"] .figbtn'); await press('Enter'); await p.waitForSelector('#figDlg[data-state="ok"]'); await redraw(); if (end) await press(how); else { await p.focus('#' + how); await press('Enter'); } await W(60); ok(await on('tr[data-i="0"]' + (end ? ' ' + end : '')) && !(await p.evaluate(() => document.querySelector('#figDlg').open)), '看圖時畫面重畫過，' + (end ? '按 Esc 關掉，游標回到那個按鈕' : '移除附圖，游標停在那一列') + ' ' + JSON.stringify(await here())); } }
    { await fresh('IQC'); const d1 = p.locator('#impPlan [data-field="out"] [data-in="4"]'); if (await d1.count()) { await d1.focus(); await press('Enter'); ok(!(await on('body')) && !(await on('#impView *')), '沒帶入的清單按 ＋，游標不會跳到最上面的報告按鈕'); } else ok(false, '沒帶入的清單裡要有外觀那一項'); }
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; [d.doc.items, d.groups, d.open, d.doc.notes, d.doc.warnings, d.doc.rev, d.edit, d.view, d.only] = d.kept; delete d.kept; d.woOpen = null; d.wo = {}; d.pick = ''; }); await redraw(); await viewOf('FQC');
    }
    // a file that is saved: nothing on the screen speaks of buttons that are not there
    await p.evaluate(() => { QcStdImport.state().docs[0].state = 'saved'; document.querySelector('#impFiles tr.pickable').click(); }); await p.click('#impView [data-view="IQC"]'); ok(!(await p.locator('#impPlan .pm').count()) && /還沒有帶入項目/.test(await p.innerText('#impPlan .none')) && !/＋|全部帶入/.test(await p.innerText('#impPlan')), '匯入後的檔案不再叫人按按鈕'); await p.evaluate(() => { QcStdImport.state().docs[0].state = 'ok'; document.querySelector('#impFiles tr.pickable').click(); }); await p.click('#impView [data-view="FQC"]');
    // a part that is switched off for a while keeps its items in all its reports
    const perRep = () => p.evaluate(() => QcStdImport.rowsOf(QcStdImport.state().docs[0]).map((r) => r.partno + r.process + r.items.length).join(' '));
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.push({ name: 'Base', on: true, nos: 'T-B', all: [], kind: 'FG' }); d.keep = d.doc.items.map((i) => i.applies); d.doc.items.forEach((i, n) => { i.applies = n < 2 ? ['Base'] : ['Column', 'Base']; }); d.doc.items[2].skip = { IQC: true, FQC: true }; });
    const was = await perRep(); await p.evaluate(() => { QcStdImport.state().docs[0].groups[1].on = false; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }); await p.click('#impPlan [data-all]');
    ok(/out=01$/.test(await plan()) && !(await p.locator('#impPlan [data-all]').count()), '「全部帶入」不會把另一個料號的項目塞進來 ' + await plan());
    await p.evaluate(() => { QcStdImport.state().docs[0].groups[1].on = true; }); ok(await perRep() === was.replace('T-VFQC4', 'T-VFQC5').replace('T-BFQC6', 'T-BFQC7'), '再勾回來，每張報告的項目都還在 ' + was + ' → ' + await perRep());
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.forEach((g) => { g.on = false; }); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }); const none = await p.evaluate(() => JSON.stringify(QcStdImport.state().docs[0].doc.items)); await p.click('#impPlan [data-in="0"]'); ok(await p.evaluate(() => JSON.stringify(QcStdImport.state().docs[0].doc.items)) === none, '一個料號都沒勾時，＋ 不改任何東西'); ok(/料號/.test(await p.innerText('#toast')) && await p.isVisible('#toast'), '並說明要先補料號 ' + await p.innerText('#toast'));
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.groups.length = 1; d.groups[0].on = true; d.doc.items.forEach((i, n) => { i.applies = d.keep[n]; }); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); }); await sees('appear.a1=3 appear.a5=4 appear.a8=56 func=12 gap=0', '回到原來的樣子');
    const rows = () => p.evaluate(() => QcStdImport.rowsOf(QcStdImport.state().docs[0]).map((r) => r.process + ':' + r.items.map((i) => i.place || '-').join()).join(' '));
    ok(await rows() === 'FAI:-,-,-,-,-,-,- IPQC:-,-,-,-,-,-,- FQC:-,func,-,-,appear.a5,-,- OQC:-,-,-,-,-,-,-', '只存廠區改過的位置，別張報告不受影響 ' + await rows());
    await p.click('#impView [data-view="IQC"]'); ok(/^out=0123456$/.test(await plan()) && /還沒有帶入項目/.test(await p.innerText('#impPlan .none')) && await p.locator('#impPlan [data-all]').count() === 1 && !/不適用/.test(await p.innerText('#impForm')), 'IQC 預設全部未帶入，最上面就說明 ' + await plan()); await p.click('#impPlan [data-all]'); ok(!/out=/.test(await plan()) && !(await p.locator('#impPlan .none').count()), '全部帶入');
    ok(await adds() === 'std,angle,hard,screw,strong,more' && await p.evaluate(() => { const c = [...document.querySelectorAll('#impForm td')], after = (x) => c[c.findIndex((y) => y.firstChild && y.firstChild.textContent === x) + 1].textContent; return after('1.毛邊') === '□OK  □NG' && after('4.電鍍') === '不適用' && after('12.綠色供應商') === '不適用'; }), 'IQC：標準沒有的固定項目顯示不適用，和填表頁一樣 ' + await adds()); await p.evaluate(() => QcStdImport.state().docs[0].doc.items.forEach((i) => { i.skip.IQC = true; }));
    await p.evaluate(() => { const it = QcStdImport.state().docs[0].doc.items; it[3].skip.FQC = true; it[4].place = {}; });   // something in both lists below the form
    await p.click('#impView [data-view="FQC"]');
    for (const l of ['cn', 'vi', 'th', 'tw']) {
      await p.evaluate((x) => QcStdPage.setLang(x), l);
      for (const w of [1500, 1100, 992]) {
        await p.setViewportSize({ width: w, height: 950 }); await p.waitForTimeout(40);
        const m = await p.evaluate(() => { const b = document.querySelector('#impPlan'), xs = (s) => new Set([...b.querySelectorAll(s)].map((e) => Math.round(e.getBoundingClientRect().left))).size; return { over: document.documentElement.scrollWidth - innerWidth, lines: [xs('.pb'), xs('.pb .pt'), xs('.pb .pl')].join(), cut: [...document.querySelectorAll('#impPlan .ph, #impPlan .pt, #impPlan .pl, #impForm td, #impView .btn')].filter((e) => e.scrollWidth > e.clientWidth + 1).length, key: /\bimp[A-Z]\w+/.test(document.querySelector('#imp').innerText) }; });
        ok(m.over <= 0 && m.lines === '1,1,1' && !m.cut && !m.key, '報告格式 ' + l + ' 寬 ' + w + ' ' + JSON.stringify(m));
      }
    }
    // a small window: the form keeps its width and scrolls by itself, and no value is broken in two
    await p.evaluate(() => { const d = QcStdImport.state().docs[0]; d.all = d.doc.items; d.doc.items = d.all.concat(Object.assign({}, d.all[1], { name: '前後孔中心距離尺寸', lsl: 135.94, usl: 136.24, nominal: 136.09, place: {}, skip: {} })); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
    for (const w of [640, 811, 1000, 1500]) { await p.setViewportSize({ width: w, height: 950 }); await p.waitForTimeout(40); const m = await p.evaluate(() => { const a = document.querySelector('#impPlan .wide'), l = [...document.querySelectorAll('#impForm .lim')]; return { side: document.documentElement.scrollWidth - innerWidth, own: a.scrollWidth > a.clientWidth, form: document.querySelector('#impForm').offsetWidth >= 760, split: l.filter((x) => x.getBoundingClientRect().height > 24).map((x) => x.textContent), has: l.some((x) => x.textContent === '136.09±0.15mm') }; }); ok(m.side <= 0 && m.form && m.own === (w < 780) && !m.split.length && m.has, '視窗寬 ' + w + '：表單自己捲、數值不拆開 ' + JSON.stringify(m)); }
    await p.evaluate(() => { const d = QcStdImport.state().docs[0], it = d.doc.items = d.all; it[3].skip.FQC = false; it[4].place = { FQC: 'appear.a5' }; }); await p.setViewportSize({ width: 1500, height: 950 });
    // saved -> shown on the management page -> the report stands as chosen
    await p.evaluate(() => { const S = QcStdStore.local(), rows = QcStdImport.rowsOf(QcStdImport.state().docs[0]); return S.saveStandards(rows); });
    await p.goto(B + 'entry.html'); await p.waitForFunction(() => window.QcApp && QcApp.state.r); await part('FQC', 'T-V'); await p.waitForTimeout(80);
    const fq = await p.evaluate(() => { const r = QcApp.state.r; return r.items.map((i) => i.place + (i.kind === 'quant' ? ':' + r.quant[i.seq].values.length : '')).join() + ' | ' + [...document.querySelectorAll('#sheet [data-std]')].map((b) => b.dataset.std + b.textContent).join(); });
    ok(fq === 'gap:5,func:5,func:5,appear.a1,appear.a5,appear.a8,appear.a8 | appear.a1≡1,appear.a5≡1,appear.a8≡2', '填表照廠區選的位置 ' + fq);
    console.log('• 文字辨識失敗：說得出來、可以重讀，不當成圖紙');
    {
      // a made-up SIP as a scan: one picture per page, no text in the file
      const pdfOf = (jpg, w, h, n) => {
        const parts = [], off = []; let at = 0; const put = (x) => { x = Buffer.isBuffer(x) ? x : Buffer.from(x, 'latin1'); parts.push(x); at += x.length; }, obj = (i, ...x) => { off[i] = at; put(i + ' 0 obj\n'); x.forEach(put); put('\nendobj\n'); };
        const kids = Array.from({ length: n }, (_, k) => k + 5), draw = 'q 842 0 0 595 0 0 cm /I Do Q';
        put('%PDF-1.4\n'); obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, '<</Type/Pages/Count ' + n + '/Kids[' + kids.map((k) => k + ' 0 R').join(' ') + ']>>');
        obj(3, '<</Type/XObject/Subtype/Image/Width ' + w + '/Height ' + h + '/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ' + jpg.length + '>>\nstream\n', jpg, '\nendstream'); obj(4, '<</Length ' + draw.length + '>>\nstream\n' + draw + '\nendstream');
        kids.forEach((k) => obj(k, '<</Type/Page/Parent 2 0 R/MediaBox[0 0 842 595]/Resources<</XObject<</I 3 0 R>>>>/Contents 4 0 R>>'));
        const x = at, size = n + 5; put('xref\n0 ' + size + '\n0000000000 65535 f \n'); for (let i = 1; i < size; i++) put(String(off[i]).padStart(10, '0') + ' 00000 n \n'); put('trailer<</Size ' + size + '/Root 1 0 R>>\nstartxref\n' + x + '\n%%EOF'); return Buffer.concat(parts);
      };
      const c2 = await b.newContext({ viewport: { width: 1500, height: 950 } }), hit = []; let stop = () => null;   // stop: which file of the recognition does not come this time ('abort') or comes as an error page (404)
      await c2.route(B + '**', (r) => {
        const u = decodeURIComponent(new URL(r.request().url()).pathname), f = path.join(ROOT, u), how = /\/vendor\/ocr\//.test(u) ? stop(path.basename(u)) : null; if (how) hit.push(path.basename(u));
        return how === 'abort' ? r.abort('failed') : how || !fs.existsSync(f) ? r.fulfill({ status: 404, body: '<html>not found</html>' }) : r.fulfill({ path: f, contentType: TY[path.extname(f)] || 'application/octet-stream' });
      });
      const once = (re, how) => { let n = 0; hit.length = 0; stop = (f) => (re.test(f) && !n++ ? how || 'abort' : null); }, q = await c2.newPage(), bad = []; q.setDefaultTimeout(30000); q.on('pageerror', (e) => bad.push(String(e.stack)));
      const jpg = Buffer.from((await q.evaluate(() => {
        const W = 3368, H = 2380, c = document.createElement('canvas'), g = c.getContext('2d'); c.width = W; c.height = H; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.strokeStyle = g.fillStyle = '#000'; g.lineWidth = 4;
        const T = (s, x, y, z) => { g.font = (z || 34) + 'px "Noto Sans TC", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif'; g.fillText(s, x, y); }, R = (...a) => g.strokeRect(...a), X = [1700, 1960, 2760, 3000, 3260];
        T('成品檢驗規範書', 1400, 100, 64); [['文件編號', 'QA-000'], ['版本', 'A1'], ['機種', 'DEMO'], ['料號', 'TEST-0001']].forEach((a, i) => { R(100 + i * 780, 150, 240, 90); R(340 + i * 780, 150, 540, 90); T(a[0], 120 + i * 780, 208); T(a[1], 360 + i * 780, 208); });
        [['類別', '檢驗標準', '檢驗方法', '抽樣數'], ['尺寸', '117.6±0.1', '卡尺', '5'], ['尺寸', '32.5±0.1', '卡尺', '5'], ['尺寸', '8.0±0.2', '卡尺', '5'], ['尺寸', '45.2±0.3', '卡尺', '5'], ['外觀', '不可有刮傷', '目視', '5']].forEach((r, j) => r.forEach((s, i) => { R(X[i], 300 + j * 110, X[i + 1] - X[i], 110); T(s, X[i] + 24, 370 + j * 110); }));
        R(100, 300, 1600, 1900); R(500, 800, 800, 700); T('117.6±0.1', 800, 780); T('32.5±0.1', 1320, 1150); return c.toDataURL('image/jpeg', 0.9);
      })).split(',')[1], 'base64'), scan = { name: 'demo-scan.pdf', mimeType: 'application/pdf', buffer: pdfOf(jpg, 3368, 2380, 1) };
      const read = async (f) => { await q.goto(B + 'standards.html'); await q.waitForFunction(() => window.QcStdPage && QcStdPage.state.ready); await q.click('#btnStd'); if (f) await f(); };
      const rest = async () => { await q.waitForTimeout(200); await q.waitForFunction(() => !QcStdImport.state().busy && !/%/.test(document.querySelector('#impFiles').innerText), null, { timeout: 300000 }); await q.waitForTimeout(50); };
      const look = () => q.evaluate(() => { const d = QcStdImport.state().docs[0] || {}, tr = document.querySelectorAll('#impFiles tr')[1], td = tr ? [...tr.cells].map((x) => x.innerText.trim()) : []; return { state: d.state, type: d.type, n: d.doc ? d.doc.items.length : null, src: td[1], count: td[4], say: td[6] || '', again: tr ? tr.querySelectorAll('button[data-again]').length : 0, save: !document.querySelector('#impSave').disabled, err: d.error || '' }; });
      const cols = () => q.evaluate(() => [...document.querySelectorAll('#impFiles th')].map((x) => Math.round(x.getBoundingClientRect().left)).join());
      const failed = (r) => r.state === 'fail' && r.n === null && !r.src && !r.count && /讀取失敗/.test(r.say) && /文字辨識/.test(r.say) && !/fetch|Error|wasm|http/i.test(r.say) && r.again === 1 && !r.save;
      // the first request is lost, the next one would work: this is how a SIP became a drawing without a word
      once(/^ort\.wasm\.min\.mjs$/); await read(); await q.setInputFiles('#impPick', [scan]); await rest(); let r = await look();
      ok(hit.length === 1 && failed(r), '元件第一次沒載進來：顯示失敗、沒有帶出項目、不寫圖紙 ' + JSON.stringify(r));
      const says = {}; for (const l of ['cn', 'vi', 'th', 'tw']) { await q.evaluate((x) => QcStdPage.setLang(x), l); await q.waitForTimeout(60); says[l] = (await look()).say; for (const w of [1632, 1248, 992, 811]) { await q.setViewportSize({ width: w, height: 950 }); await q.waitForTimeout(40); const m = await q.evaluate(() => { const x = document.querySelector('#impFiles'), y = x.querySelector('button[data-again]'); return { over: x.scrollWidth - x.clientWidth, cut: y ? y.scrollWidth - y.clientWidth : -1, line: y ? Math.round(y.getBoundingClientRect().height) : 0 }; }); ok(m.over <= 0 && m.cut <= 0 && m.cut > -1 && m.line < 34, l + ' 寬 ' + w + ' 失敗的說明和按鈕都看得到 ' + JSON.stringify(m)); } }
      await q.setViewportSize({ width: 1500, height: 950 }); ok(new Set(Object.values(says)).size === 4 && Object.values(says).every((x) => x && !/imp[A-Z]\w+/.test(x)), '切換語言，失敗的檔案還在，四種語言都有說明 ' + JSON.stringify(says));
      const before = await cols();
      // lost again in another place: what broke once must not stand in the way of the next try
      if (r.again) {
        once(/^ort-wasm-simd-threaded\.mjs$/); await q.click('[data-again]'); await rest(); r = await look(); ok(hit.length === 1 && failed(r), '重讀時又失敗，還是失敗，還能再試 ' + JSON.stringify(r));
        stop = () => null; const t0 = Date.now(); await q.click('[data-again]'); await rest(); r = await look(); console.log('  重讀 ' + Math.round((Date.now() - t0) / 1000) + ' 秒 ' + JSON.stringify(r));
        ok((await cols()) === before, '失敗的說明出現或消失，清單的欄位都不移動 ' + before + ' / ' + (await cols()));
        ok(r.state === 'ok' && r.type === 'SIP' && r.n >= 5 && r.src === 'SIP' && !r.err && !r.again && /^請確認$/.test(r.say), '按重新讀取就讀出來，是 SIP ' + JSON.stringify(r));
        await q.evaluate(() => { QcStdImport.state().docs[0].groups[0].nos = 'SAS.0000000.11GN, S52.0000000.1BG01'; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); });
        for (const w of [1500, 1078, 992, 811]) {
          await q.setViewportSize({ width: w, height: 950 }); await q.waitForTimeout(40);
          const two = await q.evaluate(() => { const n = document.querySelectorAll('#impFiles tr')[1].cells[2].firstChild; return [...n.data.matchAll(/[A-Z0-9.]+/g)].filter((m) => { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1; }).map((m) => m[0]); });
          ok(!two.length, '寬 ' + w + ' 清單的料號不會從中間斷開 ' + two.join());
        }
        await q.setViewportSize({ width: 1500, height: 950 });
      } else ok(false, '沒有重新讀取的按鈕');
      // an error page instead of the list of characters: without a check everything "reads" as nothing
      once(/^keys\.txt$/, 404); await read(); await q.setInputFiles('#impPick', [scan]); await rest(); r = await look(); ok(hit.length === 1 && failed(r), '字表拿到錯誤頁：顯示失敗，不是 0 項的圖紙 ' + JSON.stringify(r));
      // a drawing: the look for a SIP went well, reading the drawing itself did not
      await read(); await q.evaluate(() => { let k = 0; QcScan.head = () => false; QcOcr.read = () => (k++ < 2 ? Promise.resolve([]) : Promise.reject(Object.assign(new Error('lost'), { ocr: true }))); }); stop = () => null; await q.setInputFiles('#impPick', [scan]); await rest(); r = await look(); ok(failed(r), '掃描的圖紙讀到一半失敗：也是失敗、可以重讀，不寫圖紙 ' + JSON.stringify(r));
      // the program that reads scans did not come at all
      await read(); await q.evaluate(() => { window.QcScan = undefined; }); stop = () => null; await q.setInputFiles('#impPick', [scan]); await rest(); r = await look(); ok(failed(r), '讀掃描檔的程式沒載入：顯示失敗，不當成圖紙 ' + JSON.stringify(r));
      // a SIP with text: what stands in it as a drawing could not be read. The rest is brought in, and the page is named
      const three = { name: 'demo-text.pdf', mimeType: 'application/pdf', buffer: pdfOf(jpg, 3368, 2380, 3) }, sheets = [1, 2, 3].map((k) => paper((g) => { g.rotation = 0; g.texts.find((t) => t.s === '177.0±0.3').s = (170 + k) + '.0±0.3'; }));
      const mixed = async (boxes, stub) => {
        await read(); await q.evaluate(([l, boxes]) => { const own = (x) => JSON.parse(JSON.stringify(x)); QcSip.readPage = (P, pg) => Promise.resolve(own(l[pg.pageNumber - 1])); let k = 0; QcScan.untexted = () => (boxes.indexOf(++k) >= 0 ? [{ l: 610, t: 245, r: 690, b: 275 }] : []); }, [sheets, boxes]);
        if (stub) await q.evaluate(stub); await q.setInputFiles('#impPick', [three]); await rest();
        return q.evaluate(() => { const d = QcStdImport.state().docs[0], w = (k) => (d.doc ? d.doc.warnings : []).filter((x) => x.k === k).map((x) => x.page).join(' + '), h = (k) => { const e = document.querySelector('#impHints [data-k="' + k + '"]'); return e ? e.innerText.replace(/\s*×\s*$/, '').trim() : ''; }; return { state: d.state, type: d.type, n: d.doc && d.doc.items.length, drawn: w('drawnUnread'), gap: w('gapUnread'), sayDrawn: h('drawnUnread'), sayGap: h('gapUnread'), tries: window.tries }; });
      };
      stop = () => 'abort'; let m = await mixed([2]);
      ok(m.state === 'ok' && m.type === 'SIP' && m.n >= 8 && m.drawn === '2' && /畫成圖的字/.test(m.sayDrawn) && /（2）$/.test(m.sayDrawn), '有文字的 SIP：畫成圖的字沒讀到，上方寫出是哪一頁 ' + JSON.stringify(m));
      ok(m.gap === '1, 2, 3' && /（1、2、3）$/.test(m.sayGap), '間隙表沒讀到，也寫出是哪幾頁 ' + JSON.stringify(m.gap));
      await q.click('#impHints [data-k="drawnUnread"] .link >> nth=-1'); ok(await q.evaluate(() => { const tr = document.activeElement.closest('tr[data-i]'); return !!tr && QcStdImport.state().docs[0].doc.items[+tr.dataset.i].page === '2'; }), '點頁次，跳到那一頁的項目');
      m = await mixed([2, 3], () => { window.tries = 0; QcOcr.box = () => (window.tries++ ? Promise.resolve({ s: '測試文字', score: 0.99 }) : Promise.reject(new Error('lost once'))); });
      ok(m.drawn === '2' && m.tries === 2, '一頁失敗，後面的頁照讀，只提示失敗的那一頁 ' + JSON.stringify(m));
      m = await mixed([]); ok(m.state === 'ok' && !m.drawn && !m.sayDrawn, '沒有畫成圖的字，就不提示 ' + JSON.stringify(m));
      // two SIPs in one file: a line for each, checked and saved by itself, with the pictures of its own pages
      const pair = [sheetC(), sheetC({ n: '第2页共2页' }), sheetC({ title: '出货检验规范', no: 'QT-SIP-OQC-0002', n: '第1页共1页', rec: ['出货记录', ''] })];
      await read(); await q.evaluate((l) => { window.drawn = []; QcSip.readPage = (P, pg) => { const pr = Object.getPrototypeOf(pg); if (!pr.was) { pr.was = pr.render; pr.render = function (o) { window.drawn.push(this.pageNumber); return pr.was.call(this, o); }; } return Promise.resolve(JSON.parse(JSON.stringify(l[pg.pageNumber - 1]))); }; QcScan.untexted = () => []; }, pair);
      stop = () => null; await q.setInputFiles('#impPick', [three]); await rest(); await q.waitForFunction(() => QcStdImport.state().docs.every((d) => d.state === 'ok'));
      const pr = await q.evaluate(() => { const D = QcStdImport.state().docs; return { list: [...document.querySelectorAll('#impFiles tr')].slice(1).map((x) => x.cells[0].innerText), n: D.map((d) => d.doc.docNo + ':' + d.doc.items.length + ':' + d.doc.processes.join('+')), figs: D.map((d) => d.doc.items.every((i) => i.fig && i.fig.h)), own: D.map((d) => new Set(d.doc.items.filter((i) => i.pi === 0).map((i) => i.fig.h)).size), drawn: window.drawn.join(), kind: D.map((d) => d.groups[0].kind).join(), rows: D.map((d) => QcStdImport.rowsOf(d).map((r) => r.process + r.doc_no.slice(-1)).join('+')), hints: [...document.querySelectorAll('#impHints .notice')].map((x) => x.innerText.replace(/\s*×\s*$/, '').trim()) }; });
      ok(pr.list.join('|') === 'demo-text.pdf · QT-SIP-PQC-0001|demo-text.pdf · QT-SIP-OQC-0002' && /^QT-SIP-PQC-0001:\d+:FAI\+IPQC$/.test(pr.n[0]) && /^QT-SIP-OQC-0002:\d+:OQC$/.test(pr.n[1]), '一個檔案兩份 SIP：清單各一列 ' + JSON.stringify([pr.list, pr.n]));
      ok(pr.figs.every(Boolean) && pr.own.join() === '2,2' && /^1,2,1,.*3,3,3$/.test(pr.drawn) && !/3.*[12]/.test(pr.drawn) && pr.kind === 'FG,FG', '附圖取自自己的頁，圖片格另有一張 ' + JSON.stringify([pr.figs, pr.own, pr.drawn, pr.kind]));
      ok(pr.rows.join('|') === 'FAI1+IPQC1|OQC2', '只勾打 ▲ 的報告：同料號的兩份不會互相蓋掉 ' + pr.rows.join('|')); ok(pr.hints.some((x) => /只勾了 SIP 上打 ▲ 的報告/.test(x) && !/undefined|FAI/.test(x)) && pr.hints.some((x) => /零件比讀到的料號多/.test(x)), '提示寫得出報告名稱 ' + JSON.stringify(pr.hints));
      const said = new Set(); for (const l of ['cn', 'vi', 'th', 'tw']) { await q.evaluate((x) => QcStdPage.setLang(x), l); await q.waitForTimeout(40); const x = await q.evaluate(() => ['partsFewer', 'markedReports'].map((k) => document.querySelector('#impHints [data-k="' + k + '"] span').innerText.split(/[：:]/)[0])); ok(x.length === 2 && !/impW_/.test(x.join()), l + ' 提示都有翻譯'); x.forEach((s) => said.add(s)); }
      ok(said.size === 8, '四種語言的提示各不相同 ' + JSON.stringify([...said]));
      // the missing part numbers are typed in: the hint goes. Saved, one of the two deleted, the same file picked again: that one comes back
      const rest2 = await q.evaluate(async () => {
        const S = QcStdImport.state(), D = S.docs; D[0].groups[0].nos += ', 99.T0001.0002, 99.T0001.0003'; QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); await new Promise((r) => setTimeout(r, 60)); const hint = !!document.querySelector('#impHints [data-k="partsFewer"]');
        D.forEach((d) => d.doc.items.forEach((i) => { i.cls = i.cls || 'MA'; })); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); return { hint, open: D.map((d) => QcStdImport.problems(d).length).join() };
      });
      ok(!rest2.hint && rest2.open === '0,0', '料號補齊，提示就消失 ' + JSON.stringify(rest2));
      await q.click('#impSave'); await q.waitForFunction(() => QcStdImport.state().docs.every((d) => d.state === 'saved'));
      const own = await q.evaluate(() => QcStdImport.state().docs.map((d) => d.saved.length + ':' + d.saved.map((s) => s.split('#')[1]).filter((v, i, a) => a.indexOf(v) === i).join('/'))); ok(own.join() === '6:1,1:1', '兩份各記各的版本 ' + own.join());
      const back = await q.evaluate(() => { const D = QcStdImport.state().docs, s = D[0].saved[0].split(' '), ver = +s.pop().slice(1), process = s.pop(), partno = s.pop(); D[1].state = 'ok'; QcStdImport.forget({ partno, process, ver }); return QcStdImport.state().docs.map((d) => d.part).join(); });
      ok(back === 'QT-SIP-OQC-0002', '刪掉第一份的版本，只移除那一列 ' + back); await q.setInputFiles('#impPick', []); await q.setInputFiles('#impPick', [three]); await rest(); await q.waitForFunction(() => QcStdImport.state().docs.every((d) => d.state === 'ok'));
      const again2 = await q.evaluate(() => QcStdImport.state().docs.map((d) => d.part + ':' + d.doc.docNo).join()); ok(again2 === 'QT-SIP-OQC-0002:QT-SIP-OQC-0002,QT-SIP-PQC-0001:QT-SIP-PQC-0001', '再選同一個檔案，缺的那一份讀回來 ' + again2);
      // the layout of Suzhou, two SIPs in one file for different parts, and a drawing of the second part: the SIPs come first
      const sz = (no, part, title, n) => paper((g) => { g.rotation = 0; g.texts = g.texts.filter((t) => !/檢驗規範|检验规范/.test(t.s)); g.texts.push({ s: title, x: 100, y: 20, w: 120, size: 20, rot: false, dir: 0, cx: 160, cy: 16 }); [['文件編號', no, 0], ['頁碼', n, 240], ['料號', part, 480]].forEach(([k, v, x]) => { [[k, x], [v, x + 80]].forEach(([s, l], i) => { g.texts.push({ s, x: l + 4, y: 50, w: 60, size: 10, rot: false, dir: 0, cx: l + 34, cy: 46 }); g.v.push([l, 36, 60], [l + (i ? 160 : 80), 36, 60]); }); g.hl.push([36, x, x + 240], [60, x, x + 240]); }); });
      await read(); await q.evaluate((l) => { QcSip.readPage = (P, pg) => Promise.resolve(JSON.parse(JSON.stringify(l[pg.pageNumber - 1]))); QcScan.untexted = () => []; }, [sz('QA-1', '99.T0001.0001', '製程檢驗規範', '1/2'), sz('QA-1', '99.T0001.0001', '製程檢驗規範', '2/2'), sz('QA-2', '99.T0002.0002', '出貨檢驗規範', '1/1')]);
      await q.setInputFiles('#impPick', [three]); await rest(); await q.waitForFunction(() => QcStdImport.state().docs.every((d) => d.state === 'ok'));
      const old2 = await q.evaluate(() => QcStdImport.state().docs.map((d) => d.doc.docNo + ':' + (d.doc.warnings.find((w) => w.k === 'someReports') || { procs: [] }).procs.join('+')).join()); ok(old2 === 'QA-1:IPQC,QA-2:OQC', '蘇州版面一個檔案兩份，也提示各是寫給哪些報告 ' + old2);
      const hints = () => q.evaluate(async () => { QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); await new Promise((r) => setTimeout(r, 60)); return [...document.querySelectorAll('#impHints [data-k]')].map((x) => x.dataset.k).filter((k) => /Reports/.test(k)).join(); });
      const tick = (n, off) => q.evaluate(([k, l]) => { QcStdImport.state().docs[k].doc.items.forEach((i) => { i.skip = { IQC: true }; l.forEach((p) => { i.skip[p] = true; }); }); }, [n, off]);
      const h1 = await hints(); await tick(0, ['FAI', 'FQC', 'OQC']); const h2 = await hints(); ok(h1 === 'someReports' && h2 === '', '只勾它寫的報告之後，提示就消失 ' + h1 + '→' + h2);
      // both titles name no report and the part is the same: saved one after the other, the second would replace the first in every report
      await read(); await q.evaluate((l) => { QcSip.readPage = (P, pg) => Promise.resolve(JSON.parse(JSON.stringify(l[pg.pageNumber - 1]))); QcScan.untexted = () => []; }, [sz('QA-1', '99.T0001.0001', '檢驗規範', '1/1'), sz('QA-2', '99.T0001.0001', '檢驗規範', '1/2'), sz('QA-2', '99.T0001.0001', '檢驗規範', '2/2')]);
      await q.setInputFiles('#impPick', [three]); await rest(); await q.waitForFunction(() => QcStdImport.state().docs.length === 2 && QcStdImport.state().docs.every((d) => d.state === 'ok'));
      const h3 = await hints(); await tick(0, ['FQC', 'OQC']); const h4 = await hints(); await tick(1, ['FAI', 'IPQC']); const h5 = await hints(); ok(h3 === 'sameReports' && h4 === 'sameReports' && h5 === '', '同料號、同報告的兩份要提示，分開勾就消失 ' + [h3, h4, h5].join('→'));
      // two classes marked on the paper are not filled in with the rest. The same number typed into both: each line still knows its own versions
      const cls2 = await q.evaluate(async () => {
        const D = QcStdImport.state().docs; [0, 1].forEach((k) => D[k].doc.items.forEach((i) => { i.skip = { IQC: true }; i.cls = ''; })); D[0].doc.items[0].flags.push('cls-two'); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); await new Promise((r) => setTimeout(r, 60));
        document.querySelector('#impDoc [data-cls="MA"]').click(); await new Promise((r) => setTimeout(r, 60)); const left = D[0].doc.items.filter((i) => !i.cls), told = /不只一個缺陷等級/.test(document.querySelector('#impDoc').innerHTML);
        D.forEach((d) => { d.doc.docNo = 'SAME-1'; d.doc.rev = 'A1'; d.doc.items.forEach((i) => { i.cls = i.cls || 'MA'; }); }); QcStdPage.setLang('cn'); QcStdPage.setLang('tw'); await new Promise((r) => setTimeout(r, 60)); return { left: left.map((i) => i.flags.includes('cls-two')).join(), told, open: D.map((d) => QcStdImport.problems(d).join()).join('|') };
      });
      ok(cls2.left === 'true' && cls2.told, '「全部設為 MA」不動打了兩個等級的項目，畫面說得出來 ' + JSON.stringify(cls2));
      await q.click('#impSave'); await q.waitForFunction(() => QcStdImport.state().docs.every((d) => d.state === 'saved'));
      const vers = await q.evaluate(() => { const D = QcStdImport.state().docs, v = D.map((d) => d.saved.map((s) => s.split('#')[1]).join('')); QcStdImport.forget({ partno: '99.T0001.0001', process: 'FAI', ver: +D[0].saved[0].split('#')[1] }); return v.concat(QcStdImport.state().docs.map((d) => d.part)).join(); });
      ok(/^\d{4},\d{4},QA-2$/.test(vers) && [0, 1, 2, 3].every((k) => +vers[k + 5] === +vers[k] + 1), '兩份打了同一個文件編號，版本各記各的 ' + vers);
      ok(!bad.length, '沒有程式錯誤 ' + bad.slice(0, 2).join(' | ')); await c2.close();
    }
    if (!SIP) { console.log('  沒有 SIP 檔，跳過匯入測試'); throw 'skip'; }
    console.log('• SIP → 確認 → 存檔 → 依料號自動帶入');
    await toStd(); await p.click('#btnStd');
    const same = path.join(path.dirname(SIP), fs.readdirSync(path.dirname(SIP)).find((f) => /成品/.test(f)) || '');
    const files = [SIP].concat(fs.statSync(same).isFile() ? [same] : []);
    const imp = async () => { await p.setInputFiles('#impPick', files); await p.waitForTimeout(300); await p.waitForFunction(() => !QcStdImport.state().busy, null, { timeout: 180000 }); await p.click('#impView [data-view=""]'); };   // a SIP with drawn writing is read twice: text, then recognition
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
        for (const [k, d] of [['x', x], ['sip', sip]]) { row(d).click(); document.querySelector('#impView [data-view=""]').click(); document.querySelectorAll('#impCats [data-open][aria-expanded="false"]').forEach((x) => document.querySelector('#impCats [data-open="' + x.dataset.open + '"]').click()); o[k] = { n: row(d).cells[5].innerText, marked: document.querySelectorAll('.impItems tr.chk').length, tool: document.querySelectorAll('.impItems textarea.need').length, txt: document.querySelector('#impDoc').innerText }; } return o; });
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

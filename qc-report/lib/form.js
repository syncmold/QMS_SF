/* The five reports as grids, laid out like the paper forms (the only format since 2026-12-18; the 工智聯 one was dropped).
 * ONE description, drawn three times: the entry page, the first
 * sheet of the Excel export, and the PDF (which is drawn from that sheet). So the three cannot differ.
 *
 * rows(r) returns rows of cells on a grid of COLS units. A cell: { w, h, t, ... }
 *   t: 'lab'   a heading, always LEFT of what it names (never above it)
 *      'val'   refs: what is filled in here (names of templates.js `cell`)
 *      'text'  fixed text        'head'  column heading of a measurement table
 *      'spec'  an inspection item: number / name and tolerance     'name' its name alone
 *      'read'  reading `i` of an item      'judge' its result      'qual' result of a 定性 item
 *      'off'   nothing to fill in here
 *   ord: the order Enter walks through the readings, down one column and then the next
 *   plain: no border (the line below the frame). exportOnly: not on the entry page.
 * What the paper forms do not have is in `extra` (templates.js), never in here.
 */
(function (root) {
  'use strict';
  var TPL = root.QcTemplates || require('./templates.js');
  var L = TPL.L, COLS = 48;

  var W = {
    po: L('採購單號明細', '采购单号明细', 'Chi tiết số PO', 'รายละเอียดใบสั่งซื้อ'), aql: L('AQL', 'AQL', 'AQL', 'AQL'),
    ng: L('不良數', '不良数', 'Số lỗi', 'จำนวนเสีย'), std: L('標準值', '标准值', 'Giá trị chuẩn', 'ค่ามาตรฐาน'), meas: L('量測值', '量测值', 'Giá trị đo', 'ค่าที่วัด'),
    angle: L('角度', '角度', 'Góc', 'มุม'), screw: L('螺孔', '螺孔', 'Lỗ ren', 'รูเกลียว'), hard: L('硬度', '硬度', 'Độ cứng', 'ความแข็ง'), strong: L('強度', '强度', 'Độ bền', 'ความแข็งแรง'),
    content: L('● 檢查內容', '● 检查内容', '● Nội dung kiểm tra', '● รายการตรวจ'), what: L('檢查項目', '检查项目', 'Hạng mục', 'รายการ'), score: L('評分', '评分', 'Điểm', 'คะแนน'),
    dims: L('四、重要尺度的度量', '四、重要尺度的度量', 'IV. Đo kích thước quan trọng', '4) วัดขนาดสำคัญ'), torque: L('五、扭力檢測記錄', '五、扭力检测记录', 'V. Ghi lực siết', '5) บันทึกแรงบิด'),
    draw: L('圖面尺寸 mm', '图面尺寸 mm', 'Kích thước bản vẽ mm', 'ขนาดตามแบบ mm'), real: L('實測值 mm', '实测值 mm', 'Giá trị đo mm', 'ค่าที่วัด mm'),
    spTorque: L('規格扭力', '规格扭力', 'Lực tiêu chuẩn', 'แรงบิดมาตรฐาน'), rcTorque: L('量測記錄', '量测记录', 'Ghi kết quả đo', 'บันทึกค่าที่วัด'), judge: L('判定', '判定', 'Đánh giá', 'ผลตัดสิน'),
    item: L('檢驗項目', '检验项目', 'Hạng mục kiểm tra', 'รายการตรวจ'), drawSpec: L('圖面尺寸／規格扭力／角度', '图面尺寸／规格扭力／角度', 'Kích thước / lực / góc chuẩn', 'ขนาด / แรงบิด / มุมมาตรฐาน'),
    results: L('檢驗結果（尺寸單位：mm；扭力單位：kgf-cm；推拉力單位：kgf；角度單位：°）', '检验结果（尺寸单位：mm；扭力单位：kgf-cm；推拉力单位：kgf；角度单位：°）', 'Kết quả kiểm (kích thước: mm; lực siết: kgf-cm; lực đẩy kéo: kgf; góc: °)', 'ผลการตรวจ (ขนาด: mm; แรงบิด: kgf-cm; แรงดันดึง: kgf; มุม: °)'), verdict: L('判定結果', '判定结果', 'Kết quả đánh giá', 'ผลตัดสิน'),
    final: L('綜合判定結果', '综合判定结果', 'Đánh giá tổng hợp', 'ผลตัดสินรวม'),
    lvl: L('檢驗水準', '检验水准', 'Mức AQL', 'ระดับ AQL'),
    ma: L('主要缺點', '主要缺点', 'Lỗi chính', 'ข้อบกพร่องหลัก'), mi: L('次要缺點', '次要缺点', 'Lỗi phụ', 'ข้อบกพร่องรอง'), ac: L('AC', 'AC', 'AC', 'AC'), re: L('RE', 'RE', 'RE', 'RE'),
    size: L('尺寸檢驗', '尺寸检验', 'Kiểm kích thước', 'ตรวจขนาด'), msize: L('量測尺寸', '量测尺寸', 'Kích thước đo', 'ขนาดที่วัด'), func: L('功能檢驗', '功能检验', 'Kiểm chức năng', 'ตรวจการทำงาน'),
    spec: L('規格', '规格', 'Quy cách', 'ข้อกำหนด'), act: L('實測值', '实测值', 'Giá trị đo', 'ค่าที่วัด'), other: L('其他檢驗', '其他检验', 'Kiểm tra khác', 'การตรวจอื่นๆ')
  };
  function plus(a, b, s) { return L(a.tw + s + b.tw, a.cn + s + b.cn, a.vi + s + b.vi, a.th + s + b.th); }

  function lab(l, w, h, o) { return more({ t: 'lab', l: l, w: w, h: h || 1 }, o); }
  function text(l, w, h, o) { return more({ t: 'text', l: l, w: w, h: h || 1 }, o); }
  function off(w, h, o) { return more({ t: 'off', w: w, h: h || 1 }, o); }
  function head(l, w, h) { return { t: 'head', l: l, w: w, h: h || 1 }; }
  function more(c, o) { for (var k in o || {}) c[k] = o[k]; return c; }
  function flat(a) { return [].concat.apply([], a); }
  function title(l) { return [text(l, COLS, 1, { bar: true })]; }

  /* Items of the part's standard that stand in the form itself; the others are listed below it. */
  function linkedItems(r, row) {
    return r.items.filter(function (it) { return it.kind === 'qual' && row.m && row.m.test(TPL.plainName(it)); });
  }
  function holds(r, it) {
    if (it.kind === 'quant' || r.process === 'FAI') return true;
    return TPL.T[r.process].blocks.some(function (b) { return Array.isArray(b.rows) && b.rows.some(function (row) { return row.m && row.m.test(TPL.plainName(it)); }); });
  }

  /* On paper the measured items named only by the drawing's balloon number (1. 2. 12.) run 1, 2, 3 …;
   * the standard file lists them in another order. Those take the places such items hold, in number order;
   * every other item keeps its place from the standard file (decided 2026-12-18), on the form and on its detail page. */
  function bubble(it) { var m = /^\s*(\d+)\s*[.．、]?\s*$/.exec(String(it.name || '')); return m ? Number(m[1]) : null; }
  function byBubble(list) {
    var nums = list.filter(function (it) { return bubble(it) != null; }).sort(function (a, b) { return bubble(a) - bubble(b); }), k = 0;
    return list.map(function (it) { return bubble(it) != null ? nums[k++] : it; });
  }
  function cols() { return COLS; }
  function rows(r) {
    var p = r.process, out = [];
    function val(refs, w, h, o) { refs = [].concat(refs); return more({ t: 'val', refs: refs, cells: refs.map(function (x) { return TPL.cell(p, x); }), w: w, h: h || 1 }, o); }
    function labOf(ref, w, h, o) { var c = TPL.cell(p, ref); return lab(c.l, w, h, more({ of: ref, req: c.kind === 'field' && !!c.f.req, pre: c.kind === 'field' && c.f.src === 'preset' }, o)); }
    /* heading left, entry right */
    function F(ref, lw, vw, h, o) { return [labOf(ref, lw, h, o), val(ref, vw, h, o)]; }
    function row() { out.push(flat([].slice.call(arguments))); }
    var tables = 0, quant = byBubble(r.items.filter(function (it) { return it.kind === 'quant'; }));

    /* Two measurement columns side by side, filled downwards like on paper.
     * g: { items, spec, n, w, judge } = widths of the spec and of each of the n readings */
    function side(g, i, ord) {
      var it = g.items[i], c = [], k, label = it && it.slot ? it.slot : null;
      if (it && it.it) it = it.it; else if (label) it = null;
      c.push(it ? { t: 'spec', it: it, slot: label, w: g.spec, h: 1 } : label ? lab(label, g.spec) : off(g.spec));
      for (k = 0; k < g.n; k++) c.push(it && k < readingsOf(it) ? { t: 'read', it: it, i: k, w: g.w, h: 1, ord: ord + i * 10 + k } : off(g.w, 1, { dash: !!it }));
      if (g.judge) c.push(it ? { t: 'judge', it: it, w: g.judge, h: 1 } : off(g.judge));
      return c;
    }
    function readingsOf(it) { return ((r.quant[it.seq] || {}).values || []).length; }
    function heads(g, a, b) { return [head(a, g.spec, 2), head(b, g.w * g.n)].concat(g.judge ? [head(W.judge, g.judge, 2)] : []); }
    function nums(g) { var c = []; for (var k = 1; k <= g.n; k++) c.push({ t: 'head', num: k, w: g.w, h: 1 }); return c; }
    function table(left, right, a, b, name, least) {
      var n = Math.max(left.items.length, right.items.length, least || 0);
      row(name ? lab(name, 4, n + 2) : [], heads(left, a, b), heads(right, a, b));
      row(nums(left), nums(right));
      for (var i = 0; i < n; i++) row(side(left, i, tables * 10000), side(right, i, tables * 10000 + 5000));
      tables++;
    }
    function halves(list) { var k = Math.ceil(list.length / 2); return [list.slice(0, k), list.slice(k)]; }
    function pair(list, g) { var h = halves(list); return [more({ items: h[0] }, g), more({ items: h[1] }, g)]; }
    function checks(refs, lw, vw) { return flat(refs.map(function (x) { return F(x, lw, vw); })); }

    if (p === 'IQC') {
      // on paper the first line stands above the frame; here every form is framed from its first line (decided 2026-12-17)
      row(F('lotNo', 6, 10), F('arrivalDate', 6, 10), F('archiveNo', 6, 10));
      row(F('vendor', 6, 16), F('deliveryQty', 4, 6), lab(W.po, 6, 3), val('po1', 10));
      row(F('vendorCode', 6, 16), F('shortQty', 4, 6), val('po2', 10));
      row(F('partNo', 6, 16), F('ngQty', 4, 6), val('po3', 10));
      row(F('desc', 6, 16), F('receivedQty', 4, 6), F('outWhQty', 6, 10));
      row(labOf('@std', 6), val(['@std', '@level'], 16), F('specVer', 4, 6), labOf('receiver', 16));
      row(lab(W.aql, 6), F('@aqlMA', 4, 4, 1, { l: L('主缺 Ma', '主缺 Ma', 'Lỗi chính Ma', 'หลัก Ma') }), F('@aqlMI', 4, 4, 1, { l: L('次缺 Mi', '次缺 Mi', 'Lỗi phụ Mi', 'รอง Mi') }), F('result', 4, 6, 3), val('receiver', 16, 3));
      row(F('@n', 6, 16));
      row(lab(W.ng, 6), val('@ngMA', 8), val('@ngMI', 8));
      row(checks(['check.c1', 'check.c6', 'check.c11', 'count.assy3'], 6, 6));
      [['2', '7', '12', 'rohs'], ['3', '8', '13', 'rohs'], ['4', '9', '14', 'thirdParty'], ['5', '10', '15', 'thirdParty']].forEach(function (x, i) {
        var ref = 'count.' + x[3];
        row(checks([0, 1, 2].map(function (k) { return 'check.c' + x[k]; }), 6, 6),
          i % 2 ? val(ref, 6) : [labOf(ref, 6, 2, { l: plus(TPL.cell(p, ref).l, TPL.cell(p, ref + 'Ref').l, ' ') }), val(ref + 'Ref', 6)]);
      });
      // 角度, 螺孔, 硬度 and 強度 have a printed row of their own
      var slots = { angle: [], screw: [], hard: [], strong: [] }, dims = [];
      quant.forEach(function (it) {
        var s = it.group + ' ' + it.name, k = /[螺牙]/.test(s) ? 'screw' : it.unit === '°' || /角度/.test(s) ? 'angle' : /硬度/.test(s) ? 'hard' : /[強强]度/.test(s) ? 'strong' : null;
        (k ? slots[k] : dims).push(it);
      });
      var fill = function (list, n) { list = list.slice(); while (list.length < n) list.push(null); return list; };
      var slot = function (k) { return slots[k].length ? slots[k].map(function (it) { return { slot: W[k], it: it }; }) : [{ slot: W[k] }]; };
      var h = halves(dims), n = Math.max(h[0].length, 1), g = { spec: 12, n: 3, w: 4 };
      table(more({ items: fill(h[0], n).concat(slot('angle'), slot('screw')) }, g), more({ items: fill(h[1], n).concat(slot('hard'), slot('strong')) }, g), W.std, W.meas);
      row(lab(TPL.blockOf(p, 'remark').l, 4, 4), F('remark.trace', 6, 7), F('remark.traceDesc', 6, 25));
      row(F('remark.ecn', 6, 7), F('remark.stock', 6, 25));
      row(F('remark.lotAbn', 6, 7), F('remark.lotAbnDesc', 6, 15), F('remark.ngRate', 5, 5));
      row(F('remark.other', 6, 38));
      row(F('reviewer', 6, 18), F('inspector', 6, 18));
    }

    if (p === 'IPQC') {
      var fs = TPL.blockOf(p, 'fiveS'), scale = {}, lang;
      for (lang in fs.notes[0]) scale[lang] = fs.notes[0][lang].replace(/(；|; )/g, '\n');
      // paper has no part number and no order, but they decide the standard and say what was checked (decided 2026-12-17)
      row(F('partNo', 4, 12), F('wo', 4, 8), F('archiveNo', 7, 13));
      row(F('line', 4, 7), F('model', 5, 9), F('inspDate', 3, 7), F('patrolTime', 5, 8));
      row(title(W.content)); row(title(fs.l));
      row(head(W.what, 16), head(W.score, 8), head(W.what, 16), head(W.score, 8));
      for (var i = 1; i <= 7; i++) row(F('fiveS.s' + i, 16, 8), i <= 3 ? F('fiveS.s' + (i + 7), 16, 8) : i === 4 ? text(scale, 24, 3) : i === 7 ? flat([F('fiveS.total', 6, 6), F('fiveS.grade', 6, 6)]) : []);
      row(text(fs.notes[1], COLS));
      row(title(TPL.blockOf(p, 'docs').l));
      for (i = 1; i <= 4; i++) row(F('docs.d' + i, 17, 7), F('docs.d' + (i + 4), 17, 7));
      row(title(TPL.blockOf(p, 'appear').l));
      row(checks(['appear.a1', 'appear.a2', 'appear.a3', 'appear.a4'], 4, 6), F('appear.a5', 3, 5));
      row(checks(['appear.a6', 'appear.a7', 'appear.a8', 'appear.a9'], 4, 6), off(8));
      var force = function (it) { return /^(kgf|n$|n[·.\-]?|g$)/i.test(it.unit || ''); }, m = { spec: 9, n: 3, w: 4, judge: 3 };
      var a = pair(quant.filter(function (it) { return !force(it); }), m), b = pair(quant.filter(force), m);
      row(title(W.dims)); table(a[0], a[1], W.draw, W.real, null, 2);
      row(title(W.torque)); table(b[0], b[1], W.spTorque, W.rcTorque, null, 2);
      row(lab(TPL.blockOf(p, 'extra').l, 4, 3), F('extra.e1', 14, 7), labOf('otherNote.text', 4, 3), val('otherNote.text', 19, 3));
      row(F('extra.e2', 14, 7)); row(F('extra.e3', 14, 7));
      row(F('reviewer', 4, 12), F('leader', 4, 12), F('inspector', 4, 12));
    }

    if (p === 'FAI') {
      row(labOf('timing', 5), val(['timing', 'timingNote'], 43));
      row(F('inspDate', 4, 8), F('line', 5, 8), F('inspTime', 5, 6, 2), F('lotNo', 5, 7));
      row(F('customer', 4, 8), F('wo', 5, 8), F('prodLot', 5, 7));
      row(F('desc', 4, 8), F('partNo', 5, 8), F('barcode', 5, 18));
      row(head(W.item, 15, 2), head(W.drawSpec, 12, 2), head(W.results, 15), head(W.verdict, 6, 2));
      row([1, 2, 3].map(function (k) { return { t: 'head', num: k, w: 5, h: 1 }; }));
      // measured items first, then the ones that are only OK / NG, as on paper
      quant.concat(r.items.filter(function (it) { return it.kind === 'qual'; })).forEach(function (it, j) {
        if (it.kind === 'qual') return row({ t: 'name', it: it, w: 27, h: 1 }, { t: 'qual', it: it, w: 15, h: 1 }, { t: 'judge', it: it, w: 6, h: 1 });
        row({ t: 'name', it: it, w: 15, h: 1 }, { t: 'spec', it: it, bare: true, w: 12, h: 1 }, [0, 1, 2].map(function (k) { return { t: 'read', it: it, i: k, w: 5, h: 1, ord: j * 10 + k }; }), { t: 'judge', it: it, w: 6, h: 1 });
      });
      if (!r.items.length) for (i = 0; i < 5; i++) row(off(15), off(12), off(5), off(5), off(5), off(6));
      appearance();
      row(lab(W.final, 8, 3), val('finalJudge', 12), F('resultNote', 4, 24));
      row(labOf('inspector', 5, 1, { l: plus(TPL.cell(p, 'inspector').l, TPL.cell(p, 'inspectorDate').l, '/') }), val('inspector', 8), val('inspectorDate', 7),
        labOf('reviewer', 5, 1, { l: plus(TPL.cell(p, 'reviewer').l, TPL.cell(p, 'reviewerDate').l, '/') }), val('reviewer', 8), val('reviewerDate', 7));
      row(F('prodConfirm', 5, 15), off(20));
      row(labOf('abn.action', 8), val(['abn.action', 'abn.other'], 40));
      var act = [['measure', 18], ['dept', 7], ['signer', 7], ['due', 8], ['done', 8]];
      row(act.map(function (x) { return head(TPL.cell(p, 'abn.rows.0.' + x[0]).l, x[1]); }));
      [0, 1].forEach(function (k) { row(act.map(function (x) { return val('abn.rows.' + k + '.' + x[0], x[1]); })); });
      var codes = TPL.blockOf(p, 'codes'), leg = {};
      for (lang in codes.l) leg[lang] = codes.l[lang] + '：' + codes.list.map(function (x, k) { return (k + 1) + '.' + x[lang]; }).join('；');
      row(text(leg, COLS, 1, { plain: true, exportOnly: true }));   // only the legend of the codes: nothing to fill in
    }

    function appearance() {
      row(lab(TPL.blockOf(p, 'appear').l, 8, 2), checks(['appear.a1', 'appear.a2', 'appear.a3', 'appear.a4'], 4, 6));
      row(checks(['appear.a5', 'appear.a6', 'appear.a7', 'appear.a8'], 4, 6));
    }

    if (p === 'FQC' || p === 'OQC') {
      row(F('archiveNo', 4, 32), F('reportDate', 4, 8));
      // paper has 品名/料號 in one box only to save room: two fields here (decided 2026-12-17)
      row(F('customer', 4, 6), F('desc', 3, 12), F('partNo', 4, 7), F('wo', 4, 8));
      row(lab(W.lvl, 4), F('@aqlMA', 4, 4, 1, { l: W.ma }), F('@aqlMI', 4, 4, 1, { l: W.mi }), labOf('@std', 5), val(['@std', '@level'], 23));
      row(lab(W.aql, 4, 4), head(W.ac, 4), head(W.re, 4), head(W.ac, 4), head(W.re, 4), head(TPL.cell(p, '@n').l, 5), F('inspQty', 6, 7), F('result', 4, 6, 4));
      row(val('@acMA', 4, 3), val('@reMA', 4, 3), val('@acMI', 4, 3), val('@reMI', 4, 3), val('@n', 5, 3), F('shortQty', 6, 7));
      row(F('rejectQty', 6, 7)); row(F('actualQty', 6, 7));
      appearance();
      var gap = function (it) { return /^(gap|step)/i.test(it.name || ''); };
      var fn = quant.filter(function (it) { return /^功能/.test(it.group || '') || /行程/.test(it.name || ''); });
      var gs = quant.filter(function (it) { return gap(it) && fn.indexOf(it) < 0; });
      var dm = pair(quant.filter(function (it) { return fn.indexOf(it) < 0 && gs.indexOf(it) < 0; }), { spec: 10, n: 3, w: 4 });
      table(dm[0], dm[1], W.draw, W.msize, W.size, 1);
      row(lab(W.other, 4, 2), F('gp.gp', 4, 7, 2), F('gp.gpRef', 4, 9, 2), F('barcode', 5, 15));
      row(F(p === 'FQC' ? 'inNo' : 'salesNo', 5, 15));
      table(p === 'FQC' ? { items: fn, spec: 7, n: 5, w: 3 } : { items: fn, spec: 7, n: 6, w: 3 }, p === 'FQC' ? { items: gs, spec: 7, n: 5, w: 3 } : { items: gs, spec: 7, n: 3, w: 4 }, W.spec, W.act, W.func, 1);
      row(F('otherNote.text', 4, 44));
      row(F('approver', 4, 12), F('reviewer', 4, 12), F('inspector', 4, 12));
    }
    return out;
  }

  /* Tolerance the way it is written on paper: 222±0.3, 40.31 +0.05/-0.1, 1.5~2.5, ≤0.4 */
  function tolerance(it) {
    function x(v) { return String(+Number(v).toFixed(4)); }
    var n = it.nominal, u = it.usl, l = it.lsl, unit = it.unit || '';
    if (u == null && l == null) return (n == null ? '' : x(n)) + unit;
    if (u == null) return '≥' + x(l) + unit;
    if (l == null) return '≤' + x(u) + unit;
    if (u === l) return x(u) + unit;
    var a = n == null ? null : +(u - n).toFixed(4), b = n == null ? null : +(n - l).toFixed(4);
    if (a != null && a === b) return (n ? x(n) : '') + '±' + x(a) + unit;
    if (n && a >= 0 && b >= 0) return x(n) + ' +' + x(a) + '/-' + x(b) + unit;
    return x(l) + '~' + x(u) + unit;
  }
  function itemName(it) { return /^\d+$/.test(it.name) ? it.name + '.' : String(it.name || ''); }

  var api = { COLS: COLS, cols: cols, rows: rows, holds: holds, linkedItems: linkedItems, tolerance: tolerance, itemName: itemName, byBubble: byBubble };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcForm = api;
})(typeof window !== 'undefined' ? window : this);

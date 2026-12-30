/* Report model shared by the entry page and the Excel export.
 * A report = template (fixed per process) + standard items (per part) + user inputs.
 * Everything the system can work out is computed here, never typed by the user.
 */
(function (root) {
  'use strict';
  var Z = root.QcZ14 || (typeof require !== 'undefined' ? require('./z14.js') : null);
  var STD = root.QcStandard || (typeof require !== 'undefined' ? require('./standard.js') : null);
  var TPL = root.QcTemplates || (typeof require !== 'undefined' ? require('./templates.js') : null);

  function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
  function today(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2); }
  /* A logged moment (UTC) as the clock on the wall shows it. */
  function localTime(iso) { var d = iso ? new Date(iso) : new Date(); return isNaN(d) ? String(iso) : today(d) + ' ' + nowTime(d) + ':' + pad(d.getSeconds(), 2); }
  function nowTime(d) { d = d || new Date(); return pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2); }

  /* Shift from the clock: 'HH:MM' start of each shift, in order. Suzhou has not confirmed
   * the hours yet, so they sit in this one place (index.html passes its own copy in). */
  var SHIFT_HOURS = [['08:00', '日班'], ['20:00', '夜班']];
  function shiftOf(d, hours) {
    var now = nowTime(d), list = hours || SHIFT_HOURS, hit = list[list.length - 1][1];
    list.forEach(function (x) { if (now >= x[0]) hit = x[1]; });
    return hit;
  }
  /* MHR writes 白班 / 夜班, other sites D / N. Unknown text gives '' (keep the clock's value). */
  function normShift(v) {
    v = String(v == null ? '' : v).trim();
    if (/^(日|白|早|day|d$|ca ngày)/i.test(v)) return '日班';
    if (/^(中|mid|ca chiều)/i.test(v)) return '中班';
    if (/^(夜|晚|night|n$|ca đêm)/i.test(v)) return '夜班';
    return '';
  }

  function newReport(process, standard, opts) {
    opts = opts || {};
    var tpl = TPL.T[process];
    if (!tpl) throw new Error('Unknown process ' + process);
    var r = {
      v: 1, process: process, status: 'draft', revision: 0,
      createdAt: new Date().toISOString(), user: opts.user || '',
      part: standard ? standard.part : '', standardSource: standard ? standard.source : '',
      header: {}, auto: {}, touched: {}, blocks: {}, sampling: { std: 'Z1.4', aql: {}, ng: {} },
      samples: tpl.samples,   // columns of the table; an item can need fewer, see TPL.readings
      items: [], qual: {}, quant: {}, audit: []
    };
    setItems(r, standard);
    return r;
  }
  /* Swap the inspection items (another part was picked); header and blocks stay. */
  function setItems(r, standard) {
    r.part = standard ? standard.part : ''; r.standardSource = standard ? standard.source : '';
    // the report keeps where each item stands: a rule that learns more later on does not move the items of a report
    r.items = standard ? standard.items.map(function (it) { return Object.assign({}, it, { place: TPL.placeOf(r.process, it) }); }) : []; r.qual = {}; r.quant = {};
    // an answer that belonged to the items of the part before goes with them
    Object.keys(r.auto || {}).forEach(function (k) { if (r.auto[k] === 1 && k.indexOf('.') > 0 && getPath(r, 'blocks.' + k) != null) { setPath(r, 'blocks.' + k, ''); delete r.auto[k]; } });
    // so does the verdict that was given on them
    TPL.T[r.process].header.forEach(function (f) { if (f.last && r.header && r.header[f.k]) { r.header[f.k] = ''; delete (r.touched || {})[f.k]; } });
    setSampling(r, standard && standard.sampling);
    r.items.forEach(function (it) {
      if (it.kind === 'quant') r.quant[it.seq] = { values: new Array(TPL.readings(r.process, it)).fill(''), note: '' };
      else r.qual[it.seq] = { result: '', ngQty: '', codes: [], note: '' };
    });
    return r;
  }
  /* Level and AQL as the standard says, else the usual ones; what the user picked stays. */
  function setSampling(r, s) {
    var t = r.touched || {}, usual = { CR: 0, MA: 0.4, MI: r.process === 'IQC' ? 0.65 : 1.0 };
    s = s || {};
    if (!t['sampling.level']) r.sampling.level = Z.LEVELS.indexOf(s.level) >= 0 ? s.level : 'II';
    Object.keys(usual).forEach(function (c) { if (!t['sampling.aql.' + c]) r.sampling.aql[c] = s[c] === 0 || Z.AQLS.map(Number).indexOf(s[c]) >= 0 ? s[c] : usual[c]; });
  }
  function answered(r) {
    return r.items.some(function (it) {
      return it.kind === 'qual' ? !!(r.qual[it.seq] || {}).result : r.quant[it.seq].values.some(function (v) { return v !== '' && v != null; });
    });
  }
  /* Is there something to lose? Also an NG on a check whose item is not named yet. */
  function hasReadings(r) { return answered(r) || Object.keys(r.auto || {}).some(function (k) { return r.auto[k] === 1 && /^(ng|no)$/.test(getPath(r, 'blocks.' + k) || ''); }); }

  /* Fields the system fills first and the user may change. Until the first entry they follow
   * the clock, so a page left open overnight does not carry yesterday's date. The first result sets them
   * once more (change()): the time of the check is when it is measured, not when the heading was filled in. */
  function stamp(r, now, hours) {
    var h = r.header, keep = r.touched || {};
    function put(k, v) { if (!keep[k]) h[k] = v; }
    put('shift', shiftOf(now, hours));
    if (r.process === 'FQC' || r.process === 'OQC') put('reportDate', today(now));
    if (r.process === 'IQC') put('arrivalDate', today(now));
    if (r.process === 'IPQC') { put('inspDate', today(now)); put('patrolTime', nowTime(now)); }
    if (r.process === 'FAI') { put('inspDate', today(now)); put('inspTime', nowTime(now)); put('inspectorDate', today(now)); }
  }

  /* A draft from before a template change gets today's sample columns. Saved reports stay as they are.
   * For a while the first / last piece report held both pieces (values 1-3 and 4-6, two times, two
   * bar codes): such a draft keeps the piece that was filled in, the first one if both were. */
  /* 日期 and 巡回時間 of the patrol report were one field once. */
  function splitPatrol(r) {
    var m = r.process === 'IPQC' && /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)/.exec(r.header.patrolTime || '');
    if (m) { r.header.inspDate = r.header.inspDate || m[1]; r.header.patrolTime = m[2]; }
    return r;
  }
  /* A header value as the form shows it; a saved report is not changed for that. */
  function shown(r, k) {
    var v = r.header[k], p = r.process === 'IPQC' && (k === 'inspDate' || k === 'patrolTime') ? String(r.header.patrolTime || '') : '';
    if (p.length > 10) return k === 'patrolTime' ? p.slice(11, 16) : v || p.slice(0, 10);
    return v == null ? '' : v;
  }
  function upgradeDraft(r) {
    var n = TPL.T[r.process].samples, h = r.header, t = r.touched || {};
    if (r.status !== 'draft') return r;
    if (r.process === 'FAI') {
      delete r.blocks.codes;   // the defect code legend could be ticked once
      var rows = Object.keys(r.quant).map(function (k) { return r.quant[k]; });
      var has = function (a, b) { return rows.some(function (m) { return m.values.slice(a, b).some(function (v) { return v !== '' && v != null; }); }); };
      if (!has(0, 3) && (has(3, 6) || (h.lastTime && !h.inspTime))) {
        rows.forEach(function (m) { m.values = m.values.slice(3); });
        if (h.lastTime) h.inspTime = h.lastTime;
        if (h.barcodeLast) h.barcode = h.barcodeLast;
      }
      rows.forEach(function (m) { m.values.length = Math.min(m.values.length, n); });
      ['lastTime', 'barcodeLast', 'firstResult', 'lastResult'].forEach(function (k) { delete h[k]; delete t[k]; });
    }
    r.samples = n;
    r.items.forEach(function (it) {
      if (it.kind !== 'quant') return;
      var v = r.quant[it.seq].values, want = TPL.readings(r.process, it);
      // readings already taken stay, even if the form asks for fewer now
      while (v.length > want && (v[v.length - 1] === '' || v[v.length - 1] == null)) v.pop();
      while (v.length < want) v.push('');
    });
    return splitPatrol(r);
  }

  /* One MHR row (pending inspection, order or shipment) into the header.
   * typed = the user typed the order number into this report: what was typed elsewhere stays. */
  function applyMhr(r, kind, row, user, typed) {
    function put(path, v) { if (v != null && String(v).trim() !== '') change(r, path, String(v).trim(), user, r.status === 'amending' ? 'MHR' : ''); }
    function fill(k, v) {   // line and quantity: never over a value the user typed
      if (v == null || String(v).trim() === '') return;
      var cur = r.header[k];
      if (typed && cur !== '' && cur != null && cur !== (r.mhrFill || {})[k]) return;
      put('header.' + k, v); r.mhrFill = r.mhrFill || {}; r.mhrFill[k] = r.header[k];
    }
    var m = { wo: row.order_no || '', partNo: row.part_no || '', desc: row.part_name || '', customer: row.customer || '', custCode: row.cust_code || '', custPn: row.cust_pn || '', model: row.model || '' };
    // the kind of work order (Oracle CLASS_CODE): which items of the standard apply will hang on it
    if (row.class_code) { m.woClass = String(row.class_code); m.woClassDesc = String(row.class_desc || ''); }
    if (kind === 'order2') {   // OQC: the second part of the shipment
      r.mhr2 = m; put('header.wo2', m.wo); put('header.partNo2', m.partNo);
      return;
    }
    if (typed && !m.customer && r.mhr && r.mhr.partNo === m.partNo) m.customer = r.mhr.customer;
    r.mhr = m;
    put('header.partNo', row.part_no);
    var qty = row.qty_prod != null ? row.qty_prod : row.qty;
    if (kind === 'shipment') {
      put('header.salesNo', row.ship_no || row.ship_id);
      put('header.shipDate', String(row.ship_date || '').slice(0, 10));
      put('header.inspQty', row.qty);
    } else {
      put('header.wo', row.order_no);
      if (r.process === 'FQC') fill('inspQty', qty);
      if (r.process === 'FAI' || r.process === 'IPQC') fill('line', row.line || row.machine);
      put('header.shift', normShift(row.shift));
    }
  }

  /* Another order number: what the last one filled in is no longer true. */
  function dropFilled(r, user, reason) {
    Object.keys(r.mhrFill || {}).forEach(function (k) { if (r.header[k] === r.mhrFill[k]) change(r, 'header.' + k, '', user, reason); });
    delete r.mhrFill;
  }

  function n(v) { if (v === '' || v == null) return null; var x = Number(v); return isFinite(x) ? x : null; }

  /* Count defective units per class. A quantitative item counts each failing sample once. */
  /* 不良數 counts pieces, not readings (2026-12-18 decision): a measured piece is the n-th reading of each item,
     and it counts once in its class however many items it fails. A failed visual item counts the pieces
     written in its 不良數. A class never has more bad pieces than were sampled for it. */
  function defectsByClass(r) {
    var out = { CR: 0, MA: 0, MI: 0 }, bad = { CR: {}, MA: {}, MI: {} };
    r.items.forEach(function (it) {
      var cls = it.cls || 'MI';
      if (it.kind === 'qual') {
        var q = r.qual[it.seq];
        if (q && q.result === 'fail') out[cls] += Math.max(1, n(q.ngQty) || 0);
      } else {
        var m = r.quant[it.seq];
        if (!m) return;
        m.values.forEach(function (v, i) { if (STD.judgeValue(it, v) === 'fail') bad[cls][i] = true; });
      }
    });
    var plan = r.sampling.plan, hand = r.sampling.ng || {};
    ['CR', 'MA', 'MI'].forEach(function (c) {
      out[c] += Object.keys(bad[c]).length;
      var cap = plan && plan.classes && plan.classes[c] ? plan.classes[c].n : plan ? plan.n : null;
      if (cap) out[c] = Math.min(out[c], cap);
      // the paper form also has hand-counted 不良數 per class; the larger count decides
      if (c !== 'CR') out[c] = Math.max(out[c], n(hand[c]) || 0);
    });
    return out;
  }

  function itemResult(r, it) {
    if (it.kind === 'qual') { var q = r.qual[it.seq]; return q ? (q.result || null) : null; }
    var m = r.quant[it.seq]; if (!m) return null;
    var res = m.values.map(function (v) { return STD.judgeValue(it, v); });
    if (res.some(function (x) { return x === 'fail'; })) return 'fail';
    if (res.every(function (x) { return x === 'pass'; })) return 'pass';
    return null;
  }

  /* Checks of the form that answer for items of the part's standard (templates.js, placed()) take their
   * answer from there. r.auto marks a linked check; a mark 'na' = 不適用 set by the system.
   * One check can answer for several items. NG on such a check does not yet say which one: it stays NG
   * and the items stay open until one of them is marked (settle()). */
  function linkChecks(r) {
    TPL.T[r.process].blocks.forEach(function (b) {
      (Array.isArray(b.rows) ? b.rows : []).forEach(function (row) {
        var mark = b.k + '.' + row.k, res = itemsAt(r, mark).map(function (it) { return (r.qual[it.seq] || {}).result; });
        if (!row.m && !res.length && !r.auto[mark]) return;
        var bv = r.blocks[b.k] = r.blocks[b.k] || {}, yesno = b.kind === 'yesno' || row.yesno, bad = yesno ? 'no' : 'ng';
        if (res.length) {
          bv[row.k] = res.indexOf('fail') >= 0 ? bad : res.every(function (x) { return x === 'pass'; }) ? (yesno ? 'yes' : 'ok') : res.length > 1 && bv[row.k] === bad ? bad : '';
          r.auto[mark] = 1;
        } else {
          if (r.auto[mark] === 1 || (r.auto[mark] === 'na' && !r.items.length)) { bv[row.k] = ''; delete r.auto[mark]; }
          if (b.kind === 'okng-na' && r.items.length && !bv[row.k]) { bv[row.k] = 'na'; r.auto[mark] = 'na'; }
        }
      });
    });
  }
  function itemsAt(r, ref) { return r.items.filter(function (it) { return it.kind === 'qual' && TPL.placed(r.process, it) === ref; }); }
  function linked(r, b, row) { return (r.auto || {})[b.k + '.' + row.k] === 1; }

  /* Fill every green (auto) field. lookups: { parts, workOrders, vendors } maps. */
  function compute(r, lookups, now) {
    lookups = lookups || {};
    var h = r.header, parts = lookups.parts || {};
    r.auto = r.auto || {}; r.touched = r.touched || {};
    if (!r.started && r.status === 'draft') stamp(r, now, lookups.shiftHours);

    // MHR values count only while the report still shows that order and part
    var wo = (lookups.workOrders || {})[h.wo] || {};
    if (wo.partNo && !h.partNo) h.partNo = wo.partNo;
    if (r.status !== 'submitted' && wo.line && !h.line && !r.touched.line && (r.process === 'FAI' || r.process === 'IPQC')) h.line = wo.line;
    var wo2 = r.process === 'OQC' ? (lookups.workOrders || {})[h.wo2] || {} : {};
    if (r.status !== 'submitted' && wo2.partNo && !h.partNo2) h.partNo2 = wo2.partNo;
    var m = r.mhr || {};
    if ((m.partNo && h.partNo !== m.partNo) || (m.wo && h.wo !== m.wo)) { r.mhr = null; r.mhrLink = null; m = {}; }
    var part = parts[h.partNo] || {}, part2 = parts[h.partNo2] || {};

    // A value from a source wins and locks the field. When the source goes away, its value goes too.
    function src(k, v) {
      if (v) { h[k] = v; r.auto[k] = 1; }
      else if (r.auto[k]) { h[k] = ''; delete r.auto[k]; }
    }
    src('desc', part.desc || m.desc);
    src('custPn', part.custPn || m.custPn);
    src('customer', m.customer || wo.customer || part.customer);
    src('custCode', m.custCode || wo.custCode || part.custCode);
    src('model', m.model || wo.model || part.model);
    if (r.process === 'OQC') { var m2 = r.mhr2 && r.mhr2.partNo === h.partNo2 ? r.mhr2 : {}; src('desc2', part2.desc || m2.desc); src('custPn2', part2.custPn || m2.custPn); }
    if (r.process === 'IQC') { src('vendorCode', ((lookups.vendors || {})[h.vendor] || {}).code); src('specVer', part.specVer); }
    h.inspector = r.user || h.inspector || '';

    var dq = n(h.deliveryQty), sq = n(h.shortQty) || 0, iq = n(h.inspQty);
    if (r.process === 'IQC') h.receivedQty = dq != null ? dq - sq - (n(h.ngQty) || 0) : '';
    if (r.process === 'FQC' || r.process === 'OQC') h.actualQty = iq != null ? iq - sq - (n(h.rejectQty) || 0) : '';

    // Sampling goes by what is really there: less the missing pieces, before rejected ones are taken out.
    var lot = r.process === 'IQC' ? (dq != null ? dq - sq : null) : TPL.T[r.process].lotQtyKey && iq != null ? iq - sq : null;
    r.sampling.lot = lot;
    r.sampling.plan = (lot && lot >= 2) ? Z.plan(lot, r.sampling.level, r.sampling.aql) : null;

    if (r.status !== 'submitted') linkChecks(r);

    var d = defectsByClass(r);
    r.defects = d;

    var all = r.items.map(function (it) { return itemResult(r, it); });
    var complete = all.length > 0 && all.every(function (x) { return x != null; });
    var anyFail = all.some(function (x) { return x === 'fail'; });
    var decision = null;
    if (r.sampling.plan) decision = Z.decide(r.sampling.plan, d);
    else if (complete || anyFail) decision = anyFail ? 'reject' : 'accept';
    if (decision && !complete && decision === 'accept') decision = null;
    r.decision = decision;
    // 檢驗判定 follows the calculation until the user picks one (特採, 全檢, ...)
    if (!r.touched.result) h.result = decision === 'accept' ? 'pass' : decision === 'reject' ? 'reject' : '';

    // IPQC 5S total + grade
    if (r.process === 'IPQC') {
      var s = r.blocks.fiveS || {}, tot = 0, filled = 0;
      for (var k = 1; k <= 10; k++) { var v = n(s['s' + k]); if (v != null) { tot += v; filled++; } }
      r.blocks.fiveSTotal = filled ? tot : '';
      r.blocks.fiveSGrade = filled === 10 ? (tot >= 37 ? 'A1' : tot >= 29 ? 'A2' : 'A3') : '';
    }
    // IQC defect rate: bad pieces of the sample. A piece bad in two classes cannot be told apart, so never over 100 %.
    if (r.process === 'IQC' && r.sampling.plan) {
      var sn = r.sampling.plan.n;
      r.blocks.ngRate = sn ? Math.round(Math.min(sn, d.CR + d.MA + d.MI) / sn * 10000) / 100 : '';
    }
    return r;
  }

  /* Rules that block submit. Returns [{path, msg}] with msg = i18n key. */
  function validate(r, now) {
    var issues = [], tpl = TPL.T[r.process], h = r.header;
    // without a standard there is nothing to check the part against, so no verdict may be submitted
    if (!r.items.length && h.partNo) issues.push({ path: 'header.partNo', msg: 'noStd' });
    tpl.header.concat(tpl.sign || []).forEach(function (f) {
      if (f.src === 'auto' && !f.lookup) return;
      var v = h[f.k];
      if (f.req && (v === '' || v == null)) issues.push({ path: 'header.' + f.k, msg: 'missing' });
      if ((f.t === 'int' || f.t === 'num') && v !== '' && v != null) {
        var x = Number(v);
        if (!isFinite(x) || (f.t === 'int' && (Math.floor(x) !== x || x < 0))) issues.push({ path: 'header.' + f.k, msg: 'notNumber' });
      }
      if (f.t === 'date' && !f.future && v && v > today(now)) issues.push({ path: 'header.' + f.k, msg: 'futureDate' });
    });
    ['MA', 'MI'].forEach(function (c) { var v = (r.sampling.ng || {})[c]; if (v && !/^\d+$/.test(v)) issues.push({ path: 'sampling.ng.' + c, msg: 'notNumber' }); });
    if (r.process === 'IQC' && n(h.shortQty) > n(h.deliveryQty)) issues.push({ path: 'header.shortQty', msg: 'shortTooBig' });
    if ((r.process === 'FQC' || r.process === 'OQC') && n(h.shortQty) > n(h.inspQty)) issues.push({ path: 'header.shortQty', msg: 'shortTooBig' });

    r.items.forEach(function (it) {
      if (it.kind === 'qual') {
        var q = r.qual[it.seq];
        if (!q.result) issues.push({ path: 'qual.' + it.seq, msg: 'missing' });
        else if (q.result === 'fail' && (!q.codes.length || !(n(q.ngQty) > 0))) issues.push({ path: 'qual.' + it.seq, msg: 'needCode' });
      } else {
        var m = r.quant[it.seq];
        m.values.forEach(function (v, i) {
          if (v === '' || v == null) issues.push({ path: 'quant.' + it.seq + '.' + i, msg: 'missing' });
          else if (!isFinite(Number(v))) issues.push({ path: 'quant.' + it.seq + '.' + i, msg: 'notNumber' });
        });
        if (itemResult(r, it) === 'fail' && !String(m.note || '').trim()) issues.push({ path: 'quant.' + it.seq + '.note', msg: 'needNote' });
      }
    });

    (tpl.blocks || []).forEach(function (b) {
      var bv = r.blocks[b.k] || {};
      if (b.kind === 'okng' || b.kind === 'okng-na' || b.kind === 'yesno' || b.kind === 'score') {
        b.rows.forEach(function (row) { if (!linked(r, b, row) && (bv[row.k] === '' || bv[row.k] == null)) issues.push({ path: 'blocks.' + b.k + '.' + row.k, msg: 'missing' }); });
      }
      if (b.kind === 'okng-ref') {
        b.rows.forEach(function (row) {
          var v = bv[row.k];
          // the exported reports leave the RoHS / GP report number empty, so it is optional
          if (!v && !linked(r, b, row)) issues.push({ path: 'blocks.' + b.k + '.' + row.k, msg: 'missing' });
        });
      }
      if (b.kind === 'yesno-desc') {
        b.rows.forEach(function (row) {
          var v = bv[row.k];
          if (v === 'yes' && !row.ecn && !String(bv[row.k + 'Desc'] || '').trim()) issues.push({ path: 'blocks.' + b.k + '.' + row.k + 'Desc', msg: 'missing' });
        });
      }
      if (b.kind === 'actions' && r.decision === 'reject') {
        if (!bv.action) issues.push({ path: 'blocks.' + b.k + '.action', msg: 'missing' });
        if (!String((bv.rows && bv.rows[0] && bv.rows[0].measure) || '').trim()) issues.push({ path: 'blocks.' + b.k + '.rows.0.measure', msg: 'missing' });
      }
    });
    return issues;
  }

  /* Stable JSON for hashing: keys sorted, audit excluded. */
  function canonical(r) {
    function sort(x) {
      if (Array.isArray(x)) return x.map(sort);
      if (x && typeof x === 'object') { var o = {}; Object.keys(x).sort().forEach(function (k) { if (k !== 'audit' && k !== 'hash') o[k] = sort(x[k]); }); return o; }
      return x;
    }
    // items go in as in pack(), so the hash still matches after a trip through the database
    var o = {}; Object.keys(r).forEach(function (k) { o[k] = r[k]; });
    o.items = packItems(r.items);
    return JSON.stringify(sort(o));
  }
  /* Two packed reports say the same; when and by whom they were sent does not count. */
  function sameContent(a, b) {
    function text(o) { var r = unpack(o); delete r.submittedAt; delete r.submittedBy; return canonical(r); }
    return text(a) === text(b);
  }

  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) { return o == null ? undefined : o[k]; }, obj);
  }
  function setPath(obj, path, val) {
    var ks = path.split('.'), o = obj;
    for (var i = 0; i < ks.length - 1; i++) { if (o[ks[i]] == null) o[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [] : {}; o = o[ks[i]]; }
    o[ks[ks.length - 1]] = val;
  }
  /* Every change is logged. After submit a reason is required. */
  function change(r, path, val, user, reason) {
    var old = getPath(r, path);
    if (old === val || (old == null && val === '')) return false;
    if (r.status === 'submitted' && !String(reason || '').trim()) throw new Error('reason-required');
    if (r.status === 'draft' && (!r.started || (/^(qual|quant)\./.test(path) && !answered(r)))) { stamp(r, null, r.shiftHours); r.started = true; }
    setPath(r, path, val);
    r.touched = r.touched || {};
    if (path.slice(0, 7) === 'header.') r.touched[path.slice(7)] = 1;
    else if (path.slice(0, 9) === 'sampling.') r.touched[path] = 1;
    r.audit.push({ at: new Date().toISOString(), user: user || r.user || '', path: path,
                   old: old == null ? '' : old, val: val, rev: r.revision, reason: reason || '' });
    return true;
  }

  /* Compact copy for the database: items as arrays, and of the audit only real changes
   * (first entry of a value is already the value itself). */
  // page, no (balloon) and fig say where the item stands in the standard it was judged by (2026-12-20), place where it
  // stands on the form (2026-12-24). A new key goes to the end, never in between. A report saved
  // before has 12 values per item: what is not there is not written, so its hash stays what it was.
  var ITEM_KEYS = ['seq', 'group', 'name', 'unit', 'cls', 'method', 'kind', 'nominal', 'usl', 'lsl', 'decimals', 'flags', 'page', 'no', 'fig', 'place'];
  function packItems(items) { return items.map(function (it) { var a = ITEM_KEYS.map(function (k) { return it[k] === undefined || it[k] === '' && /^(page|no)$/.test(k) ? null : it[k]; }); while (a.length > 12 && a[a.length - 1] === null) a.pop(); return a; }); }
  function pack(r) {
    var o = JSON.parse(JSON.stringify(r));
    o.items = packItems(r.items);
    var kept = {};   // what follows a change that is kept is part of it: OK -> open -> NG
    o.audit = (r.audit || []).filter(function (a) { return (kept[a.path] = kept[a.path] || a.rev > 0 || a.path === 'status' || (a.old !== '' && a.old != null) || !!(a.reason && a.reason.indexOf('bulk') !== 0)); });
    return o;
  }
  function unpack(o) {
    var r = JSON.parse(JSON.stringify(o));
    r.audit = r.audit || [];   // a stored report comes without its log, see QMS_SF_02_audit.sql
    r.items = (o.items || []).map(function (a) { if (!Array.isArray(a)) return a; var it = {}; ITEM_KEYS.forEach(function (k, i) { if (a[i] !== null) it[k] = a[i]; }); it.flags = it.flags || []; return it; });
    return r;
  }

  /* Up to three pictures per item. The log says that a picture changed, not its bytes. */
  function setPhoto(r, kind, seq, i, data, user, reason) {
    if (r.status === 'submitted') throw new Error('reason-required');
    var it = r[kind][seq], ph = (it.photos || []).slice(), had = !!ph[i];
    while (ph.length < 3) ph.push('');
    ph[i] = data || '';
    if (!r.started && r.status === 'draft') { stamp(r, null, r.shiftHours); r.started = true; }
    if (ph.some(Boolean)) it.photos = ph; else delete it.photos;
    r.audit.push({ at: new Date().toISOString(), user: user || '', path: kind + '.' + seq + '.photos.' + i, old: had ? '圖片' : '', val: data ? '圖片' : '', rev: r.revision, reason: reason || '' });
  }

  var api = { setItems: setItems, upgradeDraft: upgradeDraft, splitPatrol: splitPatrol, shown: shown, linked: linked, dropFilled: dropFilled, setPhoto: setPhoto, hasReadings: hasReadings, applyMhr: applyMhr, shiftOf: shiftOf, normShift: normShift, SHIFT_HOURS: SHIFT_HOURS, pack: pack, unpack: unpack,
              newReport: newReport, compute: compute, validate: validate, defectsByClass: defectsByClass,
              itemResult: itemResult, canonical: canonical, sameContent: sameContent, change: change, getPath: getPath, setPath: setPath, today: today, localTime: localTime };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcReport = api;
})(typeof window !== 'undefined' ? window : this);

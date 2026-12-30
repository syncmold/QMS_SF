/* What changed between two versions of an inspection standard (audit log page, audit.html).
 *
 * The items of a standard have no lasting number: seq is counted again at every change and a part number may hold the same
 * name several times. So they are matched in steps, the surest first: the same in everything, the same name in the same
 * category, the same name, then what stands at the same place between two matched ones and is still alike (a new name).
 * What is left was taken out or added.
 *
 *   diff(before, after, place) -> { head: [{ k, was, now }], items: [{ seq, name, k, was, now }], order }
 *   k: the field, or 'added' / 'removed' (was / now is then the whole item). place(item): the field of the report it stands in.
 */
(function (root) {
  'use strict';
  var TPL = root.QcTemplates || require('./templates.js');
  var HEAD = ['doc_no', 'doc_rev', 'model', 'part_name', 'part_kind', 'source_type', 'source_file', 'sampling'];
  var KEYS = ['name', 'group', 'cls', 'kind', 'lsl', 'usl', 'nominal', 'unit', 'method', 'samp', 'place', 'noWo', 'fig'];
  function text(v) { return TPL.visible(v).trim(); }   // "整機" with a hidden character in it, as it was imported before 2026-12-30, is the same name
  /* One value in a form that can be compared: empty, null and missing are the same, 1 and 1.0 as well. */
  function norm(it, k, place) {
    var v = it[k];
    if (k === 'place') return place ? text(place(it)) : text(v);
    if (k === 'noWo') return (v || []).slice().sort().join();
    if (k === 'fig') return v && v.h ? v.h + '|' + JSON.stringify(v.at || []) : '';
    if (k === 'lsl' || k === 'usl' || k === 'nominal') return it.kind !== 'quant' || v == null || v === '' ? '' : String(Number(v));
    return text(v);
  }
  function plan(s) { return s ? ['plan', 'level', 'MA', 'MI'].map(function (k) { return text(s[k]); }).join('|') : ''; }
  function bare(s) { return text(s).replace(/^[\u2460-\u2473\u3251-\u325f\u32b1-\u32bf]\S*\s+/, ''); }   // without the balloon in front

  function match(a, b, place) {
    var to = b.map(function () { return -1; }), used = {}, sig = function (it, keys) { return keys.map(function (k) { return norm(it, k, place); }).join('\u0001'); };
    function step(key) {
      var free = {}; a.forEach(function (it, i) { if (!used[i]) { var s = key(it); if (s != null) (free[s] = free[s] || []).push(i); } });
      b.forEach(function (it, j) { if (to[j] >= 0) return; var s = key(it), l = s != null && free[s]; if (l && l.length) { to[j] = l.shift(); used[to[j]] = 1; } });
    }
    step(function (it) { return sig(it, KEYS); });
    step(function (it) { return text(it.name) ? sig(it, ['name', 'group', 'kind']) : null; });
    step(function (it) { return text(it.name) ? sig(it, ['name']) : null; });
    step(function (it) { return bare(it.name) ? bare(it.name) : null; });
    // a new name: between the same neighbours, as many on both sides, and more alike than not
    var j = 0;
    while (j < b.length) {
      if (to[j] >= 0) { j++; continue; }
      var e = j; while (e < b.length && to[e] < 0) e++;
      var from = j ? to[j - 1] + 1 : 0, end = e < b.length ? to[e] : a.length, gap = [];
      for (var i = from; i < end; i++) if (!used[i]) gap.push(i);
      if (gap.length === e - j) for (var n = 0; n < gap.length; n++) if (alike(a[gap[n]], b[j + n], place)) { to[j + n] = gap[n]; used[gap[n]] = 1; }
      j = e;
    }
    return { to: to, used: used };
  }
  function alike(x, y, place) {
    if (x.kind !== y.kind) return false;
    var keys = KEYS.filter(function (k) { return k !== 'name' && k !== 'kind' && (norm(x, k, place) || norm(y, k, place)); }), same = keys.filter(function (k) { return norm(x, k, place) === norm(y, k, place); }).length;
    return keys.length > 0 && same * 2 > keys.length;
  }

  function diff(before, after, place) {
    var a = before.items || [], b = after.items || [], m = match(a, b, place), items = [], last = -1, order = false;
    b.forEach(function (it, j) {
      var o = a[m.to[j]];
      if (!o) return items.push({ seq: j + 1, name: it.name, k: 'added', was: null, now: it });
      if (m.to[j] < last) order = true; last = Math.max(last, m.to[j]);
      KEYS.forEach(function (k) { if (norm(o, k, place) !== norm(it, k, place)) items.push({ seq: j + 1, name: it.name, k: k, was: o, now: it }); });
    });
    a.forEach(function (it, i) { if (!m.used[i]) items.push({ seq: i + 1, name: it.name, k: 'removed', was: it, now: null }); });
    var head = HEAD.filter(function (k) { return k === 'sampling' ? plan(before[k]) !== plan(after[k]) : text(before[k]) !== text(after[k]); }).map(function (k) { return { k: k, was: before[k], now: after[k] }; });
    return { head: head, items: items, order: order };
  }

  var api = { diff: diff, KEYS: KEYS, HEAD: HEAD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcStdDiff = api;
})(typeof window !== 'undefined' ? window : this);

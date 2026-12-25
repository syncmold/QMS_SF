/* Which inspection standard applies. Used by the report page (entry.html) and the management page (standards.html),
 * so "in force" on one is what the other brings in.
 *
 * A saved standard is a row of qms_sf_standards: { id, partno, process, ver, source_type, doc_no, doc_rev, model, items, ... }.
 * Standards live in the database only, nothing ships with the program.
 * What Suzhou's own system exported (XLSX) wins over SIP and drawings; within one source the newest version.
 */
(function (root) {
  'use strict';
  var RANK = ['XLSX', 'SIP', 'DRAWING'];
  function up(s) { return String(s == null ? '' : s).trim().toUpperCase(); }
  /* rows: every saved version for one part number and one report. Returns what may be used, normally one:
   * the newest version of the strongest source. Several only when that source holds standards for different models;
   * a version without a model counts for every model, so it replaces what is older. A version that was changed (based_on of a
   * later one) is out, also when the change was the model: else the old model would stay in force next to the new one. What it
   * had replaced before stays replaced, so correcting a model never brings an even older version back. */
  function candidates(rows) {
    var old = rows.map(function (r) { return r.based_on; }).filter(Boolean), changed = function (r) { return old.indexOf(r.ver) >= 0; };
    var list = rows.slice().sort(function (a, b) { return RANK.indexOf(a.source_type) - RANK.indexOf(b.source_type) || b.ver - a.ver; });
    var top = list.filter(function (r) { return !changed(r); })[0], newer = [];
    return list.filter(function (r) {
      if (!top || r.source_type !== top.source_type) return false;
      var replaced = newer.some(function (k) { return !up(k.model) || !up(r.model) || up(k.model) === up(r.model); });
      newer.push(r);
      return !replaced && !changed(r);
    });
  }
  /* The one made for this model. The report may put the brand in front of the model; the standard has the model only. */
  function forModel(list, model) {
    var words = [up(model)].concat(up(model).split(/[\s,，;；/]+/)).filter(Boolean);
    var hit = list.filter(function (s) { return up(s.model) && words.indexOf(up(s.model)) >= 0; });
    return hit.length === 1 ? hit[0] : null;
  }

  /* The kinds of work order an item may be left out of (set at import, lib/stdimport.js): mass production, trial run,
   * outsourced, rework, disassembly. An Oracle class code may be two at once ("NOSP_HF_RW": outsourced rework).
   * A code that reads as none of them leaves nothing out. */
  var NATURES = ['MP', 'TP', 'OS', 'RW', 'DS'];
  function natures(code) {
    var c = up(code), out = [];
    if (/^N?STD?_/.test(c)) out.push('MP');
    if (/^N?TP_/.test(c)) out.push('TP');
    if (/^N?OSP_/.test(c)) out.push('OS');
    if (/^N?RW_/.test(c) || /_RW$/.test(c)) out.push('RW');
    if (/^N?RK_/.test(c)) out.push('DS');
    return out;
  }
  /* The standard as an order of this class checks it: without the items its kind of order leaves out. left: how many. */
  function forOrder(std, code) {
    if (!std || !std.items) return std;
    var n = natures(code), off = std.items.filter(function (i) { return (i.noWo || []).some(function (k) { return n.indexOf(k) >= 0; }); });
    if (!off.length) return std;
    var s = Object.assign({}, std);
    s.items = std.items.filter(function (i) { return off.indexOf(i) < 0; }).map(function (i, k) { return Object.assign({}, i, { seq: k + 1, row: k + 1 }); });
    s.left = off.length;
    return s;
  }

  /* The sampling plan (level, AQL) is printed on the SIP, the files of Suzhou's own system have none. So a standard
   * without one takes it from the newest saved version of the same part and report that has it (planOf: which version that is). */
  function planOf(rows) { return rows.filter(function (r) { return r.sampling && r.sampling.level; }).sort(function (a, b) { return b.ver - a.ver; })[0] || null; }
  function samplingOf(rows) { return (planOf(rows) || {}).sampling || null; }

  function typeName(type, t) { return { SIP: 'SIP', DRAWING: t('impTypeDWG'), XLSX: t('impTypeXLSX') }[type] || type; }
  /* A saved row as the report uses it. */
  function fromRow(row, t) {
    var src = typeName(row.source_type, t);
    return { id: 'D' + row.id, partNo: row.partno, process: row.process, model: row.model || '', kind: row.part_kind || '', ver: row.ver, title: row.part_name, items: row.items, sampling: row.sampling,
      part: row.part_name + ' [' + row.partno + '] ' + [src, row.doc_rev, 'V' + row.ver].filter(Boolean).join(' '),
      source: [src, row.doc_no, row.doc_rev].filter(Boolean).join(' ') + ' · V' + row.ver + ' · ' + row.source_file };
  }
  /* "name（version）" from what a report stores, so reports saved earlier read the same. */
  function label(part, source) {
    if (!part) return '';
    var m = /^(.*?) · V(\d+) · /.exec(source || '');
    return m ? part.replace(/ \[[^\]]*\] .*$/, '') + '（' + m[1] + ' V' + m[2] + '）' : part;
  }

  /* Without the QMS page around it (trying out, tests) the saved versions live in this browser. Same calls as QSF_HOST. */
  function local() {
    var KEY = 'qc.standards', FKEY = 'qc.figures', mem = null;
    function figs() { if (!mem) { try { mem = JSON.parse(localStorage.getItem(FKEY)) || {}; } catch (e) { mem = {}; } } return mem; }
    function all() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
    function of(partNo, process) { return all().filter(function (r) { return r.partno === up(partNo) && r.process === process; }); }
    return {
      parts: function () { return Promise.resolve([]); },
      stdAll: function () { return Promise.resolve(all()); },
      stdList: function (partNo, process) { return Promise.resolve(of(partNo, process)); },
      stdItems: function (ids) { return Promise.resolve(all().filter(function (r) { return ids.indexOf(r.id) >= 0; })); },
      sourceOf: function (nos) { return Promise.resolve(all().filter(function (r) { return nos.indexOf(r.partno) >= 0; }).sort(function (a, b) { return RANK.indexOf(a.source_type) - RANK.indexOf(b.source_type) || b.ver - a.ver; })[0] || null); },
      // pictures of the items: what does not fit this browser's store stays for this page only, the standards go first
      figSave: function (list) {
        var m = figs(); list.forEach(function (f) { m[f.hash] = f.data; });
        try { var j = JSON.stringify(m); if (j.length > 2500000) throw new Error('big'); localStorage.setItem(FKEY, j); } catch (e) { try { localStorage.removeItem(FKEY); } catch (x) {} }
        return Promise.resolve(list.length);
      },
      figGet: function (h) { return Promise.resolve(figs()[h] || ''); },
      saveStandards: function (rows) {
        var list = all(), saved = rows.map(function (r) {
          var row = Object.assign({ id: list.reduce(function (m, x) { return Math.max(m, x.id); }, 0) + 1, ver: list.filter(function (x) { return x.partno === r.partno && x.process === r.process; }).reduce(function (m, x) { return Math.max(m, x.ver); }, 0) + 1, created_at: new Date().toISOString(), created_by: '' }, r);
          list.push(row); return row;
        });
        try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { return Promise.reject(e); }
        return Promise.resolve(saved);
      },
      deleteStandard: function (id) {
        try { localStorage.setItem(KEY, JSON.stringify(all().filter(function (r) { return r.id !== id; }))); } catch (e) { return Promise.reject(e); }
        return Promise.resolve();
      }
    };
  }

  var api = { RANK: RANK, candidates: candidates, forModel: forModel, samplingOf: samplingOf, planOf: planOf, fromRow: fromRow, label: label, typeName: typeName, local: local, NATURES: NATURES, natures: natures, forOrder: forOrder };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcStdStore = api;
})(typeof window !== 'undefined' ? window : this);

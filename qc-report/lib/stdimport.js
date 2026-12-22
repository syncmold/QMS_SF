/* 匯入檢驗標準: many PDFs at once -> read -> the user checks -> one saved version per part number and report.
 *
 * What Suzhou exported from their own system (工智聯 xlsx) comes first, then the SIP, then the 2D drawing. A drawing is read
 * only when neither of the others covers its part number (in this batch or already saved).
 * Only these are standards. A finished inspection report (檢驗報告) is refused and nothing in it reaches a standard.
 *
 * Everything the file says is brought in and ticked; the plant decides which part number and which report an item
 * is for and takes out what it does not need (2026-12-20). Every item of a SIP carries the drawing of its page (附圖).
 *
 * A standard belongs to one plant (2026-12-22). sites() says which: { own, pick, list, name(code) }; pick: the user may
 * choose (system administrator), everybody else imports for the own plant. Without sites() there are no plants.
 *
 *   QcStdImport.open({ t, lang, el, toast, parts(), host, process, sites(), save(rows), saveFigs(list), view(), onSaved(rows) })
 */
(function (root) {
  'use strict';
  var A = null, docs = [], cur = null, busy = false, site = '', PROCS = ['IQC', 'FAI', 'IPQC', 'FQC', 'OQC'], NATS = ['MP', 'TP', 'OS', 'RW', 'DS'];   // NATS: kinds of work order, see natures() in stdstore.js
  var $ = function (s) { return document.querySelector('#imp ' + s); };
  function t(k) { return A.t(k); }
  function el() { return A.el.apply(null, arguments); }
  function up(s) { return String(s || '').trim().toUpperCase(); }

  /* ---------- reading ---------- */
  var pdfjs = null;
  function loadPdf() {
    if (!pdfjs) {
      var dir = new URL('vendor/pdfjs/', document.baseURI).href;
      pdfjs = import(dir + 'pdf.min.mjs').then(function (P) { P.GlobalWorkerOptions.workerSrc = dir + 'pdf.worker.min.mjs'; return { P: P, dir: dir }; });
      pdfjs.catch(function () { pdfjs = null; });
    }
    return pdfjs;
  }
  function addFiles(list) {
    var add = Array.prototype.slice.call(list).filter(function (f) { return /\.(pdf|xlsx)$/i.test(f.name) && !docs.some(function (d) { return d.file === f.name && d.size === f.size; }); })
      .map(function (f) { return { file: f.name, size: f.size, blob: f, state: 'wait', pct: 0, type: '' }; });
    docs = docs.concat(add); draw();
    if (!busy) run();
  }
  /* First look at every file, SIPs included, then the drawings: only then it is known which parts have no SIP. */
  function run() {
    busy = true;
    var each = function (list, fn) { return list.reduce(function (p, d) { return p.then(function () { return fn(d); }).catch(function (e) { console.error(d.file, e); d.state = 'fail'; d.error = String(e.message || e); }).then(draw); }, Promise.resolve()); };
    return each(docs.filter(function (d) { return d.state === 'wait'; }), look).then(function () {
      return each(docs.filter(function (d) { return d.state === 'drawing'; }), function (d) { return covered(d, /SIP|XLSX/).then(function (by) { if (by && !d.force) { d.state = 'skip'; d.by = by; return; } return readDrawing(d); }); });
    }).then(function () { return Promise.all(docs.filter(function (d) { return d.state === 'ok' && d.type !== 'XLSX' && !d.noted; }).map(noteSystem)); }).catch(function (e) { console.error(e); }).then(function () { busy = false; if (docs.some(function (d) { return d.state === 'wait' || d.state === 'drawing'; })) return run(); if (!cur) cur = docs.filter(function (d) { return d.doc; })[0] || null; draw(); });
  }
  function look(d) {
    d.state = 'read'; draw();
    if (/\.xlsx$/i.test(d.file)) return d.blob.arrayBuffer().then(function (buf) {
      var wb = XLSX.read(buf, { type: 'array' }), rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      if (QcStandard.isReport(rows)) { d.type = 'REC'; d.state = 'refused'; return; }
      d.type = 'XLSX'; done(d, fromXlsx(rows, d.file, d.blob.lastModified));
    });
    return Promise.all([loadPdf(), d.blob.arrayBuffer()]).then(function (r) {
      var P = r[0].P;
      return P.getDocument({ data: new Uint8Array(r[1]), cMapUrl: r[0].dir + 'cmaps/', cMapPacked: true, useSystemFonts: true, isEvalSupported: false }).promise.then(function (pdf) {
        d.pdf = pdf; d.pages = pdf.numPages; var pages = [], p = Promise.resolve();
        for (var i = 1; i <= pdf.numPages; i++) (function (n) {
          p = p.then(function () { return pdf.getPage(n); }).then(function (pg) { return QcSip.readPage(P, pg); }).then(function (x) { pages.push(x); d.pct = n / pdf.numPages; draw(); });
        })(i);
        return p.then(function () {
          if (QcSip.isSip(pages)) { d.type = 'SIP'; return readSip(d, pdf, pages).then(function (doc) { return figures(d, pdf, pages, doc); }).then(function (doc) { done(d, doc); }); }
          var drawing = function () { d.type = 'DWG'; d.nos = QcDrawing.fromName(d.file).nos; d.hasText = pages[0].texts.length > 60; d.texts = pages[0].texts; d.state = 'drawing'; d.pct = 0; };
          // no text, or text without the lines of a form: a scan. A scanned SIP is read from its picture; anything else is a drawing.
          var bare = pages.every(function (x) { return x.texts.length < 12; }) || pages[0].v.length + pages[0].hl.length < 20;
          if (!bare || !window.QcScan) return drawing();
          d.state = 'ocr'; d.pct = 0; draw();
          return scanTurn(d, pdf).catch(function (e) { console.error(d.file, e); return -1; }).then(function (turn) {
            if (turn < 0) return drawing();
            return readScan(d, pdf, turn).then(function (seen) {
              if (!QcSip.isSip(seen)) return drawing();
              d.type = 'SIP'; d.scan = true;
              return figures(d, pdf, seen, QcSip.parse(seen, d.file)).then(function (doc) { seen.forEach(function (g) { g.canvas = null; g.inkIn = null; }); done(d, doc); });
            });
          });
        });
      });
    });
  }
  /* A scan has no text to read: each page is drawn as a picture, 1684 x 1190 page units for an A4 sheet like a page of text,
   * SCAN_K pixels to the unit. */
  var SCAN_K = 2;
  function scanCanvas(pdf, n, turn) {
    return pdf.getPage(n).then(function (page) {
      var rot = (page.rotate + turn) % 360, v1 = page.getViewport({ scale: 1, rotation: rot }), vp = page.getViewport({ scale: 1684 * SCAN_K / Math.max(v1.width, v1.height), rotation: rot });
      var c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      var g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      return page.render({ canvasContext: g, viewport: vp }).promise.then(function () { return c; });
    });
  }
  /* Which way up the first page reads like a SIP (0, 90, 180 or 270), or -1: only the top of the page is read for this. */
  function scanTurn(d, pdf) {
    return pdf.getPage(1).then(function (page) {
      var v = page.getViewport({ scale: 1 });
      return (v.width >= v.height ? [0, 180] : [90, 270]).reduce(function (p, turn, k, all) {
        return p.then(function (found) {
          if (found >= 0) return found;
          return scanCanvas(pdf, 1, turn).then(function (c) {
            var top = document.createElement('canvas'); top.width = c.width; top.height = Math.round(c.height * 0.2);
            top.getContext('2d', { willReadFrequently: true }).drawImage(c, 0, 0);
            return QcOcr.read(top, function (x) { d.pct = (k + x) / all.length * 0.05; draw(true); }, { rot: false });
          }).then(function (l) { return QcScan.head(l) ? turn : -1; });
        });
      }, Promise.resolve(-1));
    });
  }
  function readScan(d, pdf, turn) {
    var seen = [], p = Promise.resolve();
    for (var i = 1; i <= pdf.numPages; i++) (function (n) {
      p = p.then(function () { return scanCanvas(pdf, n, turn); }).then(function (c) { return QcScan.page(c, SCAN_K, function (x) { d.pct = 0.05 + 0.95 * (n - 1 + x) / pdf.numPages; draw(true); }); }).then(function (pg) { seen.push(pg); });
    })(i);
    return p.then(function () { return seen; });
  }
  /* Most of a SIP is text. What was drawn as a picture instead (a GAP & STEP list, a balloon number) is looked at once more. */
  function readSip(d, pdf, pages) {
    // a list of gaps whose numbers are pictures is read as a whole further on: it is left alone here
    var skip = {}; QcSip.parse(pages, d.file).unread.forEach(function (u) { if (u.kind === 'gap') (skip[u.page] = skip[u.page] || []).push(u.box); });
    return drawnText(d, pdf, pages, skip).then(function () { return readRest(d, pdf, pages); });
  }
  /* Writing that the file holds as a drawing ("8kgf" behind "螺絲強度≥", a part number in outlined letters) is not in its
   * text. Each page is drawn once; ink in the cells of the form where no text stands is read by recognition and joins the
   * texts of the page, marked. A file where recognition cannot run is read as before. */
  function drawnText(d, pdf, pages, skip) {
    if (!window.QcScan || !QcScan.untexted) return Promise.resolve();
    var K = 3;
    return pages.reduce(function (p, pg, k) {
      return p.then(function () { return pdf.getPage(k + 1); }).then(function (page) {
        var vp = page.getViewport({ scale: 2 * K, rotation: pg.rotation }), c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        var g = c.getContext('2d', { willReadFrequently: true });
        return page.render({ canvasContext: g, viewport: vp }).promise.then(function () {
          var boxes = QcScan.untexted(pg, g.getImageData(0, 0, c.width, c.height), K, skip[k] || []);
          if (boxes.length) { d.state = 'ocr'; d.pct = k / pages.length; draw(true); }
          // m: white paper left and right of the piece. A sign that touches the edge of what is read can get lost
          function cut(b, m) {
            var x = Math.max(0, Math.round((b.l - 2) * K)), y = Math.max(0, Math.round((b.t - 2) * K)), w = Math.round((b.r - b.l + 4) * K), h = Math.round((b.b - b.t + 4) * K);
            var k = document.createElement('canvas'); k.width = w + 2 * m; k.height = h;
            var q = k.getContext('2d'); q.fillStyle = '#fff'; q.fillRect(0, 0, k.width, k.height); q.drawImage(c, x, y, w, h, m, 0, w, h);
            return QcOcr.box(k, { x: 0, y: 0, w: k.width, h: k.height });
          }
          function read(list) {
            return list.reduce(function (q, b) {
              return q.then(function () { return cut(b, b.narrow ? 4 * K : 0); }).then(function (r) {
                // a number does not begin with a point: its first figure stood at the edge ("0.1-0.5" came back ".1-0.5"). Read again with room
                if (b.narrow || !/^\.\d/.test(String(r.s || '').trim())) return r;
                return cut(b, 4 * K).then(function (r2) { var s1 = r.s.trim(), s2 = String(r2.s || '').trim(); return /^\d\./.test(s2) && s2.slice(1) === s1 ? r2 : r; });
              }).then(function (r) { var t = QcScan.drawn(b, r); if (t) pg.texts.push(t); });
            }, Promise.resolve());
          }
          return read(boxes.filter(function (b) { return !b.narrow; })).then(function () {
            // the letters of the rows of a list of gaps stand in a narrow column left of it
            var gp = pg.texts.filter(function (t) { return /^GAP(\(mm\)?)?$/.test(t.s); })[0], sp = pg.texts.filter(function (t) { return /^STEP(\(mm\)?)?$/.test(t.s); })[0];
            if (gp && sp && (gp.drawn || sp.drawn)) return read(boxes.filter(function (b) { return b.narrow && b.t > gp.cy && b.r < gp.x; }).slice(0, 40));
          });
        });
      });
    }, Promise.resolve()).catch(function (e) { console.error(d.file, e); });
  }
  function readRest(d, pdf, pages) {
    var doc = QcSip.parse(pages, d.file), byPage = {}, K = 3;
    if (!doc.unread.length) return Promise.resolve(doc);
    doc.unread.forEach(function (u) { (byPage[u.page] = byPage[u.page] || []).push(u); });
    d.state = 'ocr'; d.pct = 0; draw();
    return Object.keys(byPage).reduce(function (p, k) {
      return p.then(function () { return pdf.getPage(+k + 1); }).then(function (page) {
        var pg = pages[k], vp = page.getViewport({ scale: 2 * K, rotation: pg.rotation }), c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        var g = c.getContext('2d', { willReadFrequently: true });
        function ink(b) {
          var x = Math.round((b.l + 3) * K), y = Math.round((b.t + 3) * K), w = Math.round((b.r - b.l - 6) * K), h = Math.round((b.b - b.t - 6) * K), n = 0; if (w < 2 || h < 2) return false;
          var px = g.getImageData(x, y, w, h).data; for (var i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] < 660) n++;
          return n > 25;
        }
        return page.render({ canvasContext: g, viewport: vp }).promise.then(function () {
          return byPage[k].reduce(function (q, u) {
            return q.then(function () {
              if (u.kind !== 'gap') return [];
              var cut = document.createElement('canvas'), b = u.box; cut.width = Math.round((b.r - b.l) * K); cut.height = Math.round((b.b - b.t) * K);
              cut.getContext('2d', { willReadFrequently: true }).drawImage(c, b.l * K, b.t * K, cut.width, cut.height, 0, 0, cut.width, cut.height);
              return QcOcr.read(cut, function (x) { d.pct = x; draw(true); }).then(function (l) {
                return l.filter(function (t) { return !t.rot && !t.cut; }).map(function (t) { return { s: t.s, x: b.l + t.x / K, y: b.t + t.y / K, w: t.w / K, h: t.h / K }; });
              });
            }).then(function (texts) { QcSip.fill(pg, u, texts, ink); });
          }, Promise.resolve());
        });
      });
    }, Promise.resolve()).then(function () { return QcSip.parse(pages, d.file); }).catch(function (e) {
      // without recognition the rest of the file is still good, but nobody may think the list was read
      console.error(d.file, e); doc.warnings.push({ k: 'gapUnread', page: doc.unread.map(function (u) { return u.page + 1; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).join(', ') }); return doc;
    });
  }
  /* The drawing side of each page as a picture. Every item of the page opens it; a ring shows the balloon where the
   * page carries its number as text. One picture per page, named by its SHA-256, so it is stored once. */
  var figData = {};   // hash -> JPEG data URL, for every file on this screen
  function figures(d, pdf, pages, doc) {
    var of = d.figOf = {};
    // src: the page as a picture, s pixels to the page unit
    function keep(f, src, s, k) {
      var b = f.box, cut = document.createElement('canvas'); cut.width = Math.round((b.r - b.l) * k); cut.height = Math.round((b.b - b.t) * k);
      var g = cut.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cut.width, cut.height); g.drawImage(src, b.l * s, b.t * s, (b.r - b.l) * s, (b.b - b.t) * s, 0, 0, cut.width, cut.height);
      var data = cut.toDataURL('image/jpeg', 0.72); if (data.length > 1800000) data = cut.toDataURL('image/jpeg', 0.45);
      var h = QcSha256(data); figData[h] = data; of[f.pi] = h;
    }
    return (doc.figs || []).filter(function (f) { return doc.items.some(function (i) { return i.pi === f.pi; }); }).reduce(function (p, f) {
      var pg = pages[f.pi], b = f.box, k = Math.min(1.6, 1500 / (b.r - b.l));
      if (pg.canvas) return p.then(function () { keep(f, pg.canvas, pg.K, Math.min(pg.K, k)); });   // a scan: the picture is already there
      return p.then(function () { return pdf.getPage(f.pi + 1); }).then(function (page) {
        var vp = page.getViewport({ scale: 2 * k, rotation: pg.rotation });
        var c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.then(function () { keep(f, c, k, k); });
      });
    }, Promise.resolve()).catch(function (e) { console.error(d.file, e); doc.warnings.push({ k: 'figFail' }); }).then(function () {
      doc.items.forEach(function (i) { i.fig = of[i.pi] ? { h: of[i.pi], at: i.at || [] } : null; });
      return doc;
    });
  }
  /* A source of one of these types that already covers the part: in this batch first, then saved or built in. */
  function covered(d, types, near) {
    var nos = (d.nos || (d.groups || []).reduce(function (l, g) { return l.concat(nosOf(g)); }, [])).map(up);
    if (near) nos = nos.concat(A.parts().map(function (x) { return up(x.no); }).filter(function (x) { return nos.some(function (n) { return x !== n && x.indexOf(n) === 0; }); }));
    // a file of this batch that was saved for another plant covers nothing here
    var hit = docs.filter(function (o) { return o !== d && types.test(o.type) && o.doc && !(o.state === 'saved' && o.site !== site) && o.groups.some(function (g) { return g.all.map(up).concat(nosOf(g)).some(function (n) { return nos.indexOf(n) >= 0; }); }); })[0];
    if (hit) return Promise.resolve(hit.file);
    if (!nos.length) return Promise.resolve('');
    return A.source(nos, site).then(function (r) { return r && types.test(r.source_type) ? r.source_file || r.source_type : ''; });
  }
  /* The old system's standard stays in force: say so before anybody checks 80 lines for nothing. */
  function noteSystem(d) { d.noted = true; return covered(d, /XLSX/, true).then(function (by) { if (by) d.doc.warnings.push({ k: 'hasSystem', page: by }); }); }
  function readDrawing(d) {
    d.state = 'ocr'; draw();
    if (d.hasText) { done(d, QcDrawing.parse(d.texts.map(function (x) { return { s: x.s, score: 1, x: x.x * 2, y: (x.y - x.size) * 2, w: x.w * 2, h: x.size * 2, rot: x.rot ? 1 : 0 }; }), d.file)); return Promise.resolve(); }
    return d.pdf.getPage(1).then(function (pg) {
      var v1 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: 3450 / Math.max(v1.width, v1.height) }), c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      return pg.render({ canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport: vp }).promise.then(function () { return QcOcr.read(c, function (x) { d.pct = x; draw(true); }); });
    }).then(function (texts) { d.raw = texts; done(d, QcDrawing.parse(texts, d.file)); if (d.pages > 1) d.doc.warnings.push({ k: 'onlyPage1' }); });
  }
  function flat(x) { return String(x || '').replace(/\s/g, ''); }
  function day(ms) { var x = new Date(ms || Date.now()), two = function (n) { return (n < 10 ? '0' : '') + n; }; return x.getFullYear() + '-' + two(x.getMonth() + 1) + '-' + two(x.getDate()); }
  function fromXlsx(rows, file, ms) {
    var s = QcStandard.parseRows(rows, { source: file }), count = {}, p = QcStandard.processFromName(file) || A.process();
    var nos = A.parts().filter(function (x) { return x.desc && flat(x.desc) === flat(s.title); }).map(function (x) { return x.no; });
    s.items.forEach(function (i) { if (i.kind === 'quant') count[i.name] = (count[i.name] || 0) + 1; });
    // the export carries no revision: the day of the file stands in for it
    return { type: 'XLSX', file: file, docNo: '', rev: day(ms), model: '', name: s.title, products: [{ name: s.title, nos: nos }], notes: [], warnings: [{ k: 'exportRev' }], sampling: null, processes: p ? [p] : [],
      items: s.items.map(function (i) { return Object.assign({}, i, { no: '', page: String(i.row), samp: '', applies: [s.title], flags: i.flags.concat(count[i.name] > 1 && i.kind === 'quant' ? ['same-name'] : []),
        spec: i.kind === 'quant' ? [2, 3, 4].map(function (k) { return rows[i.row - 1][rows[1].map(String).indexOf('作業群組') + k]; }).join(' / ') : '' }); }) };
  }
  function done(d, doc) {
    d.doc = doc; d.state = 'ok'; d.wo = {};   // wo: category -> kinds of work order that do not check it
    // the reports of a file are what its items are ticked for: one place to set, see the table of drawDoc
    Object.defineProperty(d, 'procs', { enumerable: true, configurable: true, get: function () { return procsOf(d); } });
    // customer part numbers stay visible, but a standard is filed under our own part numbers
    d.groups = (doc.products.length ? doc.products : [{ name: doc.name, nos: [] }]).map(function (p) {
      var known = A.parts().map(function (x) { return up(x.no); });
      var own = p.nos.filter(function (n) { return known.indexOf(up(n)) >= 0 || /^S[A-Z0-9]{2}\./i.test(n); });
      return { name: p.name, nos: (own.length ? own : p.nos).join(', '), all: p.nos, on: true, kind: kindOf(doc.processes) };
    });
    if (!doc.products.length) doc.items.forEach(function (i) { i.applies = [doc.name]; });
    doc.items.forEach(function (i) { i.on = true; i.skip = i.skip || {}; PROCS.forEach(function (p) { if (d.type === 'SIP' ? p === 'IQC' : doc.processes.indexOf(p) < 0) i.skip[p] = true; }); });   // a SIP starts with every report but IQC, the plant takes off what is not needed; the other files are made for certain reports
    if (!cur) cur = d;
  }

  /* ---------- checks ---------- */
  var HARD = ['no-balloon', 'fig-differs', 'no-class', 'no-tolerance', 'ocr-low', 'ocr-check', 'scan-read', 'drawn-text', 'pm-guess', 'dia-guess', 'key-no-tol', 'applies-guess', 'applies-open', 'no-guess', 'from-picture', 'see-picture', 'no-unit', 'general-tol', 'usl-equals-lsl', 'one-sided-upper', 'same-name'];
  function flagsOf(i) {
    return HARD.filter(function (f) {
      if (i.flags.indexOf(f) < 0) return false;
      if (f === 'usl-equals-lsl') return i.kind === 'quant' && i.usl === i.lsl; if (f === 'one-sided-upper') return i.usl == null;
      if (f === 'no-class') return !i.cls; if (f === 'no-unit') return !i.unit;
      if (f === 'no-tolerance') return i.kind === 'qual' || (i.usl == null && i.lsl == null) || i.usl === i.lsl;
      return true;
    });
  }
  /* 類別 of a part number: finished, semi-finished or raw material. A first guess by the reports of the file; the plant sets it. */
  var KINDS = ['FG', 'SFG', 'RM'];
  function kindOf(procs) { return procs.indexOf('FQC') >= 0 || procs.indexOf('OQC') >= 0 ? 'FG' : procs.join() === 'IQC' ? 'RM' : procs.length ? 'SFG' : ''; }
  function procsOf(d) { return PROCS.filter(function (p) { return d.doc.items.some(function (i) { return i.on && !(i.skip || {})[p]; }); }); }
  function nosOf(g) { return g.nos.split(/[,，;；\s]+/).map(up).filter(Boolean); }
  function count(k, n) { return t(k).replace('{n}', n); }
  function problems(d) {
    var out = [];
    if (!d.groups.some(function (g) { return g.on && nosOf(g).length; })) out.push(t('impNeedPart'));
    if (!procsOf(d).length) out.push(t('impNeedProc'));
    if (!String(d.doc.rev).trim()) out.push(t('impNeedRev'));
    var on = d.doc.items.filter(function (i) { return i.on; });
    if (!on.length) out.push(t('impNeedItem'));
    var nc = on.filter(function (i) { return !i.cls; }).length; if (nc) out.push(count('impNeedCls', nc));
    var nl = on.filter(function (i) { return i.kind === 'quant' && i.usl == null && i.lsl == null; }).length; if (nl) out.push(count('impNeedLimit', nl));
    var bad = on.filter(function (i) { return i.kind === 'quant' && i.usl != null && i.lsl != null && i.usl < i.lsl; }).length; if (bad) out.push(count('impBadLimit', bad));
    return out;
  }

  /* ---------- saving ---------- */
  function dec() { var d = 0; Array.prototype.forEach.call(arguments, function (v) { if (v != null) d = Math.max(d, (String(v).split('.')[1] || '').length); }); return Math.max(2, Math.min(4, d)); }
  function sampFor(s, p) { var m = new RegExp((p === 'FAI' ? 'IPQC' : p) + '\\s*[:：]\\s*(.+?)(?=\\s*(?:IQC|IPQC|FQC|OQC)\\s*[:：]|$)').exec(s || ''); return m ? m[1].trim() : /(IPQC|FQC|OQC)\s*[:：]/.test(s || '') ? '' : s || ''; }
  function rowsOf(d) {
    var rows = [];
    d.groups.forEach(function (g) {
      if (!g.on) return;
      var all = d.doc.items.filter(function (i) { return i.on && i.applies.indexOf(g.name) >= 0; });
      nosOf(g).forEach(function (no) {
        procsOf(d).forEach(function (p) {
          var items = all.filter(function (i) { return !(i.skip || {})[p]; });   // the plant ticks which report an item is for
          if (!items.length) return;
          rows.push({ partno: no, process: p, source_type: d.type === 'DWG' ? 'DRAWING' : d.type, source_file: d.file, doc_no: d.doc.docNo || '', doc_rev: String(d.doc.rev).trim(), model: d.doc.model || '', part_name: partName(d, g, no), part_kind: g.kind || '', sampling: d.doc.sampling,
            items: items.map(function (i, k) {
              var q = i.kind === 'quant', it = { seq: k + 1, row: k + 1, group: i.group, name: (i.no ? i.no + ' ' : '') + i.name, unit: i.unit, cls: i.cls, method: i.method, kind: i.kind, form: QcStandard.formType(i.group, i.name, i.unit, i.kind), flags: [], no: i.no, page: i.page, spec: i.spec, samp: sampFor(i.samp, p) };
              if (q) { it.nominal = i.nominal == null ? null : i.nominal; it.usl = i.usl; it.lsl = i.lsl; it.decimals = dec(i.nominal, i.usl, i.lsl); }
              if (!i.method) it.flags.push('no-method');
              if (i.fig) it.fig = { h: i.fig.h, at: i.fig.at || [] };
              var x = (d.wo || {})[i.group]; if (x && x.length) it.noWo = x.slice();   // not checked on these kinds of work order
              return it;
            }) });
        });
      });
    });
    return rows;
  }
  /* What one part number brings into one report, and what a kind of work order leaves out of it. */
  function countFor(d, g, p, nat) {
    var n = 0, off = {};
    d.doc.items.forEach(function (i) {
      if (!i.on || i.applies.indexOf(g.name) < 0 || (i.skip || {})[p]) return;
      if (nat && ((d.wo || {})[i.group] || []).indexOf(nat) >= 0) off[i.group] = (off[i.group] || 0) + 1; else n++;
    });
    return { n: n, off: off };
  }
  function partName(d, g, no) { var p = A.parts().filter(function (x) { return up(x.no) === no; })[0]; return (p && p.desc) || (d.type === 'SIP' ? [d.doc.model, d.doc.name, g.name].filter(function (x, i, a) { return x && a.indexOf(x) === i; }).join(' ') : g.name); }
  function saveAll() {
    var ready = docs.filter(function (d) { return d.doc && d.state === 'ok'; }), bad = ready.filter(function (d) { return problems(d).length; });
    if (!ready.length) return A.toast(t('impNothing'));
    if (A.sites && !site) { $('#impSite').focus(); return A.toast(t('impNeedSite')); }
    // what is complete is saved; a file that still misses something stays on the screen
    ready = ready.filter(function (d) { return bad.indexOf(d) < 0; });
    function left() { if (bad.length) { cur = bad[0]; draw(); } return bad.length ? t('impLeft') + '：' + bad.map(function (d) { return d.file + '（' + problems(d).join('、') + '）'; }).join('；') : ''; }
    if (!ready.length) return A.toast(left());
    var rows = [].concat.apply([], ready.map(rowsOf)), to = site; if (to) rows.forEach(function (r) { r.site_code = to; });
    $('#impSave').disabled = true;
    var used = {}; rows.forEach(function (r) { r.items.forEach(function (i) { if (i.fig && figData[i.fig.h]) used[i.fig.h] = 1; }); });
    // the pictures first: a standard never points to a picture that is not there
    Promise.resolve(A.saveFigs ? A.saveFigs(Object.keys(used).map(function (h) { return { hash: h, data: figData[h] }; })) : 0).then(function () { return A.save(rows); }).then(function (saved) {
      ready.forEach(function (d) { d.state = 'saved'; d.site = to; d.saved = saved.filter(function (r) { return r.source_file === d.file; }).map(function (r) { return [to, r.partno, r.process, '#' + r.ver].filter(Boolean).join(' '); }); });
      draw(); A.onSaved(saved); var rest = left(); A.toast((to ? to + '　' : '') + t('impSaved') + ' ' + saved.length + (rest ? '。' + rest : ''));
    }).catch(function (e) { console.error(e); A.toast((e && e.userMessage) || t('saveFailed')); draw(); });
  }

  /* ---------- screen ---------- */
  /* Which plant the files are for. Another plant has other standards on file: what was left out or noted because of them is looked at again. */
  function setSite(v) {
    site = v;
    docs.forEach(function (d) {
      if (d.state === 'skip') { d.state = 'drawing'; d.by = ''; }
      if (d.doc && d.state === 'ok' && d.noted) { d.noted = false; d.doc.warnings = d.doc.warnings.filter(function (w) { return w.k !== 'hasSystem'; }); }
    });
    if (docs.length && !busy) run(); draw();
  }
  function drawSite() {
    var b = $('#impSiteBox'), S = A.sites && A.sites(); b.innerHTML = ''; if (!S) return;
    var full = function (c) { return [c, S.name(c)].filter(Boolean).join(' '); };
    b.appendChild(document.createTextNode(t('impSite') + ' '));
    b.appendChild(S.pick ? el('select', { id: 'impSite', class: site ? '' : 'need', disabled: busy, onchange: function (e) { setSite(e.target.value); } }, (S.own ? [] : ['']).concat(S.list).map(function (c) { return el('option', { value: c, selected: c === site, text: c ? full(c) : '— ' + t('pick') + ' —' }); }))
      : el('b', { id: 'impSite', tabindex: '-1', text: full(site) || '—' }));
  }
  function draw(light) {
    if (!A) return;
    drawSite();
    var box = $('#impFiles'); box.innerHTML = '';
    if (docs.length) box.appendChild(el('table', {}, [el('tr', {}, ['impFile', 'impSource', 'partNoShort', 'impRev', 'impCount', 'impCheck', 'impState'].map(function (k) { return el('th', { text: t(k) }); }))].concat(docs.map(function (d) {
      var n = d.doc ? d.doc.items.filter(function (i) { return i.on; }) : [], st;
      if (d.state === 'read') st = t('impReading') + ' ' + Math.round(d.pct * 100) + '%'; else if (d.state === 'ocr') st = t('impOcr') + ' ' + Math.round(d.pct * 100) + '%';
      else st = t({ wait: 'impWait', drawing: 'impWait', ok: 'impReady', saved: 'impDone', skip: 'impSkip', refused: 'impRefused', fail: 'impFail' }[d.state]);
      var tr = el('tr', { class: (d === cur && docs.length > 1 ? 'cur ' : '') + (d.doc ? 'pickable' : ''), onclick: function () { if (d.doc) { cur = d; draw(); } } }, [
        el('td', { class: 'txt', text: d.file }), el('td', { class: 'txt', text: d.type ? t('impType' + d.type) : '' }),
        el('td', { class: 'txt', text: d.groups ? d.groups.filter(function (g) { return g.on; }).map(function (g) { return g.nos; }).join(', ') : (d.nos || []).join(', ') }), el('td', { class: 'txt', text: d.doc ? d.doc.rev : '' }),
        el('td', { class: 'num', text: d.doc ? String(n.length) : '' }), el('td', { class: 'num', text: d.doc ? String(n.filter(function (i) { return flagsOf(i).length; }).length) : '' }),
        el('td', { class: 'txt' }, [st, d.state === 'skip' ? el('span', { class: 'muted', text: '（' + d.by + '）' }) : null, d.error ? el('span', { class: 'muted', text: ' ' + d.error }) : null,
          d.state === 'skip' ? el('button', { type: 'button', class: 'btn sm', text: t('impForce'), onclick: function (e) { e.stopPropagation(); d.force = true; d.state = 'drawing'; if (!busy) run(); else draw(); } }) : null,
          d.saved ? el('div', { class: 'muted', text: d.saved.join('　') }) : null])]);
      return tr;
    }))));
    $('#impSave').disabled = busy || !docs.some(function (d) { return d.doc && d.state === 'ok'; });
    if (!light) drawDoc();
    if (A.onDraw) A.onDraw();
  }
  function drawDoc() {
    var b = $('#impDoc'); b.innerHTML = ''; $('#impHints').innerHTML = ''; var d = cur; if (!d || !d.doc) return;
    var doc = d.doc, ro = d.state === 'saved'; d.wo = d.wo || {};
    function inp(v, set, cls, ph) { return el('input', { value: v == null ? '' : v, class: cls || 'txt', placeholder: ph, disabled: ro, onchange: function (e) { set(e.target.value.trim()); status(); } }); }
    /* white unless something is missing: a field that is still to be filled in carries the only colour */
    function lack(e, on) { e.classList.toggle('need', !!on && !ro); return e; }
    // a text that wraps in its cell, so a long one is seen whole; still one line of data
    function area(v, set) { return el('textarea', { text: v == null ? '' : v, class: 'txt', rows: 1, disabled: ro, onkeydown: function (e) { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }, onchange: function (e) { set(e.target.value.replace(/\s*\n\s*/g, ' ').trim()); status(); } }); }
    var status = function () { var p = problems(d), s = $('#impMsg'); s.textContent = ro ? '' : p.length ? t('impTodo') + '：' + p.join('、') : t('impOk'); s.className = p.length && !ro ? 'bad' : 'good'; drawHints(); };
    b.appendChild(el('h3', { text: doc.file }));
    var meta = el('div', { class: 'grid' }, [
      el('label', { class: 'fld' }, [el('span', { text: t('impDocNo') }), inp(doc.docNo, function (v) { doc.docNo = v; })]),
      el('label', { class: 'fld' }, [el('span', { text: t('impRev') }), (function () { var e = inp(doc.rev, function (v) { doc.rev = v; lack(e, !v); }); e.id = 'impRevIn'; return lack(e, !String(doc.rev || '').trim()); })()]),
      el('label', { class: 'fld' }, [el('span', { text: t('impModel') }), inp(doc.model, function (v) { doc.model = v; })]),
      el('label', { class: 'fld' }, [el('span', { text: t('sampling') }), el('span', { class: 'auto', text: doc.sampling ? [doc.sampling.plan, doc.sampling.level, doc.sampling.MA != null && 'MA ' + doc.sampling.MA, doc.sampling.MI != null && 'MI ' + doc.sampling.MI].filter(Boolean).join(' · ') : t('impNotIn') })])]);
    b.appendChild(meta);
    d.groups.forEach(function (g, gi) {
      var have = nosOf(g), near = A.parts().filter(function (x) { return have.indexOf(up(x.no)) < 0 && g.all.some(function (n) { return up(x.no).indexOf(up(n)) === 0 || (x.custPn || '').split(/[,\s/]+/).map(up).indexOf(up(n)) >= 0; }); });
      b.appendChild(el('div', { class: 'imprep' }, [el('label', {}, [el('input', { type: 'checkbox', checked: g.on, disabled: ro, onchange: function (e) { g.on = e.target.checked; draw(); } }), el('b', { text: g.name || t('partNoShort') })]),
        (function () { var i = inp(g.nos, function (v) { g.nos = v; draw(); }, 'txt partnos', t('partNoShort')); i.setAttribute('data-g', gi); return lack(i, g.on && !have.length); })(),
        el('label', { class: 'kind' }, [t('stdKind'), el('select', { 'data-kind': gi, disabled: ro, onchange: function (e) { g.kind = e.target.value; status(); } }, [''].concat(KINDS).map(function (k) { return el('option', { value: k, selected: (g.kind || '') === k, text: k ? t('stdKind_' + k) : '—' }); }))]), g.all.length ? el('span', { class: 'muted', text: t(d.type === 'XLSX' ? 'impByName' : 'impOnPaper') + '：' + g.all.join(' / ') }) : null]
        .concat(ro ? [] : near.map(function (x) { return el('button', { type: 'button', class: 'btn sm near', title: [x.desc, t('impNear')].filter(Boolean).join('\n'), text: '＋ ' + x.no, onclick: function () { g.nos = nosOf(g).concat([up(x.no)]).join(', '); draw(); } }); }))));
    });
    /* What to check by hand stands above everything. A click goes to the field, or to the first item of the page it names. */
    function first(f) { return doc.items.filter(f)[0]; }
    function spot(w, page) {
      if (/^(noRev|exportRev|revDiffers)$/.test(w.k)) return { css: '#imp #impRevIn' };
      var on = page ? doc.items.filter(function (i) { return i.page === page; }) : [];
      if (/^(noPart|partDrawn|partDiffers|hasSystem)$/.test(w.k)) {   // the parts this page is about
        var g = d.groups.map(function (x, k) { return k; }).filter(function (k) { return on.some(function (i) { return i.applies.indexOf(d.groups[k].name) >= 0; }); });
        return { css: g.length ? g.map(function (k) { return '#imp [data-g="' + k + '"]'; }).join(',') : '#imp [data-g]' };
      }
      var i = page ? on[0] : w.k === 'figFail' ? first(function (x) { return !x.fig; }) : w.k === 'noGeneral' ? first(function (x) { return x.kind === 'quant' && badLimit(x); }) : w.k === 'scanned' ? doc.items[0] : null;
      return i ? { item: i, fig: /^balloon/.test(w.k) } : null;
    }
    function go(s) {
      if (s.item) { d.only = false; d.open[s.item.group] = true; drawDoc(); }
      var all = document.querySelectorAll(s.css || '#imp tr[data-i="' + doc.items.indexOf(s.item) + '"]'), e = all[0]; if (!e) return;
      var f = s.item ? (s.fig && e.querySelector('.figbtn')) || e.querySelector('textarea') : e;
      if (f) f.focus({ preventScroll: true });
      e.scrollIntoView({ block: 'center' }); Array.prototype.forEach.call(all, function (x) { x.classList.add('flash'); setTimeout(function () { x.classList.remove('flash'); }, 2500); });
    }
    /* A hint goes away by itself once it is seen to: the field is filled in, the picture of the page was opened. What the
     * program cannot know (was the number compared?) is taken away by hand. */
    function settled(w) {
      if (w.done) return true;
      if (w.k === 'exportRev' && w.was === undefined) w.was = String(doc.rev);
      return w.k === 'noRev' ? !!String(doc.rev || '').trim() : w.k === 'exportRev' ? String(doc.rev) !== w.was && !!String(doc.rev).trim() : w.k === 'noPart' ? d.groups.some(function (g) { return g.on && nosOf(g).length; })
        : w.k === 'figFail' ? doc.items.every(function (i) { return i.fig; }) : w.k === 'noGeneral' ? !doc.items.some(function (i) { return i.on && i.kind === 'quant' && badLimit(i); }) : false;
    }
    function sawPicture(page) {
      doc.warnings.forEach(function (w) {
        if (w.k !== 'balloonPicture') return;
        var left = String(w.page).split(/,\s*/).filter(function (x) { return x !== page; });
        if (left.length) w.page = left.join(', '); else w.done = true;
      });
      drawHints();
    }
    var shown = null;
    function drawHints() {
      var list = doc.warnings.filter(function (w) { return !settled(w); }), now = list.map(function (w) { return w.k + (w.page || ''); }).join('|');
      if (now === shown) return;   // drawn anew only when something changed: a click on a hint must not lose its button
      shown = now; $('#impHints').innerHTML = ''; list.forEach(drawHint);
    }
    function drawHint(w) {
      // a list that could not be read is known by its place in the file, the items by the page number printed on the sheet
      var pages = w.page && !/^(revDiffers|hasSystem)$/.test(w.k) ? String(w.page).split(/,\s*/).map(function (x) { var f = w.k === 'gapUnread' && (doc.figs || []).filter(function (y) { return y.pi === +x - 1; })[0]; return { text: f ? f.page : x, page: f ? f.page : x.split(' ')[0] }; }) : [];
      var to = pages.length ? pages.map(function (x) { return spot(w, x.page); }) : [spot(w)], head = to.filter(Boolean)[0];
      function link(text, s) { return s ? el('button', { type: 'button', class: 'link', text: text, onclick: function () { go(s); } }) : el('span', { text: text }); }
      var kids = [link(t('impW_' + w.k), head)];
      if (pages.length) pages.forEach(function (x, k) { kids.push(k ? '、' : '（', link(x.text, to[k])); }); else if (w.page) kids.push('（' + w.page);
      if (w.page) kids.push('）');
      $('#impHints').appendChild(el('div', { class: 'notice', 'data-k': w.k }, [el('span', {}, kids), el('button', { type: 'button', class: 'hintx', title: t('impHintDone'), 'aria-label': t('impHintDone'), text: '×', onclick: function () { w.done = true; drawHints(); } })]));
    }
    var noCls = doc.items.filter(function (i) { return i.on && !i.cls; }).length;
    b.appendChild(el('div', { class: 'imprep' }, [el('span', { id: 'impMsg' }),
      noCls && !ro ? el('span', {}, [count('impSetCls', noCls) + ' ', el('button', { type: 'button', class: 'btn sm', 'data-cls': 'MA', text: 'MA', onclick: function () { setCls('MA'); } }), ' ', el('button', { type: 'button', class: 'btn sm', 'data-cls': 'MI', text: 'MI', onclick: function () { setCls('MI'); } })]) : null,
      el('label', {}, [el('input', { type: 'checkbox', id: 'impOnly', checked: !!d.only, onchange: function (e) { d.only = e.target.checked; drawDoc(); } }), t('impOnlyCheck')])]));
    function setCls(c) { doc.items.forEach(function (i) { if (!i.cls) i.cls = c; }); draw(); }
    var many = d.groups.length > 1;
    /* One line for each category with a tick for every report; its items are inside, closed until they are needed.
     * An item that differs from its category says so in its own line. */
    var cats = []; doc.items.forEach(function (i) { if (cats.indexOf(i.group) < 0) cats.push(i.group); });
    var parts = many ? d.groups.map(function (g) { return { g: g.name, text: g.name }; }) : [], rpts = PROCS.map(function (p) { return { p: p, text: A.procName(p) }; }), cols = parts.concat(rpts);
    d.open = d.open || {};
    function val(i, c) { return c.g ? i.applies.indexOf(c.g) >= 0 : !(i.skip || {})[c.p]; }
    function put(i, c, v) { if (c.g) i.applies = i.applies.filter(function (x) { return x !== c.g; }).concat(v ? [c.g] : []); else { i.skip = i.skip || {}; i.skip[c.p] = !v; } }
    function inCat(c) { return doc.items.filter(function (i) { return i.on && i.group === c; }); }
    function usual(mine, c) { return mine.filter(function (i) { return val(i, c); }).length * 2 >= mine.length; }   // what most of the category has
    function badLimit(i) { return i.kind === 'quant' && ((i.usl == null && i.lsl == null) || (i.usl != null && i.lsl != null && i.usl < i.lsl)); }
    function mark(cb, c) { cb.setAttribute(c.g ? 'data-part' : 'data-rpt', c.g || c.p); return cb; }
    function catTick(c, mine, col) {
      var n = mine.filter(function (i) { return val(i, col); }).length, cb = mark(el('input', { type: 'checkbox', checked: n > 0 && n === mine.length, disabled: ro || !mine.length, 'data-cat': c, 'aria-label': c + ' ' + col.text,
        onchange: function (e) { mine.forEach(function (i) { put(i, col, e.target.checked); }); draw(); } }), col);
      cb.indeterminate = n > 0 && n < mine.length;
      return cb;
    }
    function catBox(c) {
      var mine = inCat(c), x = d.wo[c] || [], todo = mine.filter(function (i) { return !i.cls || badLimit(i); }).length;
      var open = d.only ? doc.items.some(function (i) { return i.group === c && flagsOf(i).length; }) : !!d.open[c];
      return el('section', { class: 'cat' }, [el('div', { class: 'cath' }, [
        el('button', { type: 'button', class: 'catn', 'data-open': c, 'aria-expanded': String(open), onclick: function () { d.open[c] = !open; d.only = false; drawDoc(); } }, [el('span', { class: 'arr', text: open ? '▼' : '▶' }), el('b', { text: c }), el('span', { class: 'muted', text: String(mine.length) }), todo && !ro ? el('span', { class: 'need todo', text: count('impLack', todo) }) : null])]
        .concat(rpts.map(function (r) { return el('label', {}, [catTick(c, mine, r)]); }), [el('span', {}, [el('button', { type: 'button', class: 'btn sm' + (x.length ? ' set' : ''), 'data-wo': c, 'aria-expanded': String(d.woOpen === c),
          text: x.length ? x.map(function (n) { return t('woN_' + n); }).join('、') + ' ' + t('impWoNot') : t('impWoAll'), onclick: function () { d.woOpen = d.woOpen === c ? null : c; drawDoc(); } })])])),
        d.woOpen === c ? el('div', { class: 'imprep catx' }, [el('span', { class: 'muted', text: t('impWoPick') })].concat(NATS.map(function (n) {
          var on = x.indexOf(n) >= 0;
          return el('button', { type: 'button', class: 'btn sm chip' + (on ? ' on' : ''), 'data-nat': n, 'aria-pressed': String(on), disabled: ro, text: t('woN_' + n),
            onclick: function () { d.wo[c] = NATS.filter(function (y) { return y === n ? !on : x.indexOf(y) >= 0; }); drawDoc(); } });
        }))) : null,
        open && many ? el('div', { class: 'imprep catx' }, [el('span', { class: 'muted', text: t('partNoShort') })].concat(parts.map(function (g) { return el('label', {}, [catTick(c, mine, g), g.text]); }))) : null,
        open ? el('div', { style: 'overflow-x:auto' }, [itemTable(c)]) : null]);
    }
    function scopeCell(i) {
      var mine = inCat(i.group), out = [];
      if (i.on) cols.forEach(function (c) { var v = val(i, c); if (usual(mine, c) !== v) out.push(t(v ? 'impPlus' : 'impMinus') + ' ' + c.text); });
      return el('td', { class: 'nw scope' }, [out.length ? el('span', { class: 'tag', text: out.join('、') }) : null,
        ro || !i.on ? null : el('button', { type: 'button', class: 'btn sm', 'data-edit': '', 'aria-expanded': String(d.edit === i), text: t('impEdit'), onclick: function () { d.edit = d.edit === i ? null : i; drawDoc(); } })]);
    }
    function scopeRow(i) {
      return el('tr', { class: 'sub' }, [el('td', { colspan: 12 }, cols.map(function (c) {
        return el('label', {}, [mark(el('input', { type: 'checkbox', checked: val(i, c), onchange: function (e) { put(i, c, e.target.checked); draw(); } }), c), c.text]);
      }).concat([el('button', { type: 'button', class: 'btn sm', 'data-same': '', text: t('impBack'), onclick: function () { var mine = inCat(i.group), u = cols.map(function (c) { return usual(mine, c); }); cols.forEach(function (c, k) { put(i, c, u[k]); }); d.edit = null; draw(); } })]))]);
    }
    function figCell(i) {
      function pick() {
        var f = el('input', { type: 'file', accept: 'image/*' });
        f.onchange = function () { if (f.files[0]) QcFigure.shrink(f.files[0]).then(function (data) { var h = QcSha256(data); figData[h] = data; i.fig = { h: h, at: [] }; draw(); }, function () { A.toast(t('photoFail')); }); };
        f.click();
      }
      if (i.fig && figData[i.fig.h]) return el('td', { class: 'fig' }, [el('button', { type: 'button', class: 'btn sm figbtn', text: t('figView') + (i.fig.at.length ? ' ◎' : ''), onclick: function () {
        sawPicture(i.page);
        QcFigure.show({ src: figData[i.fig.h], at: i.fig.at, title: [i.page, i.no, i.name].filter(Boolean).join(' '), view: A.view, close: t('impClose'), hint: t(i.fig.at.length ? 'figMarked' : 'figWhole'),
          buttons: ro ? [] : [{ text: t('figChange'), id: 'figChange', click: pick }, { text: t('figRemove'), id: 'figRemove', click: function () { i.fig = null; draw(); } }] });
      } })]);
      return el('td', { class: 'fig' }, ro ? [] : [el('button', { type: 'button', class: 'btn sm figadd', title: t('figAdd'), 'aria-label': t('figAdd'), text: '＋', onclick: pick })]);
    }
    function itemTable(cat) {
    var tb = el('table', { class: 'impItems' });
    tb.appendChild(el('tr', {}, ['', 'impBalloon', 'item', 'impSpec', 'lsl', 'usl', 'unit', 'impGauge', 'cls', 'impSamp', 'impFig'].concat(['impApplies']).map(function (k) { return el('th', { class: 'c-' + (k || 'on'), text: k ? t(k) : '' }); })));
    doc.items.forEach(function (i) {
      var fl = flagsOf(i); if (i.group !== cat || (d.only && !fl.length)) return;
      var hint = fl.filter(function (f) { return f !== 'no-class'; }).map(function (f) { return t('impF_' + f); }).join('、');   // under the item: a column of its own was off the screen
      function num(k) { return el('td', {}, [i.kind === 'quant' ? lack(inp(i[k], function (v) { i[k] = v === '' || isNaN(+v) ? null : +v; draw(); }, 'num', '—'), i.on && badLimit(i)) : '']); }
      tb.appendChild(el('tr', { 'data-i': doc.items.indexOf(i), class: (i.on ? '' : 'off ') + (fl.length ? 'chk' : '') }, [
        el('td', {}, [el('input', { type: 'checkbox', checked: i.on, disabled: ro, onchange: function (e) { i.on = e.target.checked; draw(); } })]),
        el('td', { class: 'txt', text: [i.page, i.no].filter(Boolean).join(' ') }), el('td', { class: 'w' }, [area(i.name, function (v) { i.name = v; }), i.spec ? el('div', { class: 'spec under', text: t('impSpec') + '：' + i.spec }) : null, hint ? el('div', { class: 'flag', text: hint }) : null]), el('td', { class: 'txt spec c-impSpec', text: i.spec }),
        num('lsl'), num('usl'), el('td', {}, [inp(i.unit, function (v) { var k = i.kind; i.unit = v; i.kind = v ? 'quant' : i.usl != null || i.lsl != null ? 'quant' : 'qual'; if (k !== i.kind && i.kind === 'quant') { i.usl = i.lsl = i.nominal = null; } draw(); }, 'txt u')]), el('td', {}, [lack(area(i.method, function (v) { i.method = v; draw(); }), i.on && !i.method)]),
        el('td', {}, [(function () { var s = el('select', { disabled: ro, onchange: function (e) { i.cls = e.target.value; draw(); } }, ['', 'CR', 'MA', 'MI'].map(function (c) { return el('option', { value: c, text: c, selected: i.cls === c }); })); return lack(s, i.on && !i.cls); })()]),
        el('td', { class: 'txt spec', text: i.samp }), figCell(i), scopeCell(i)]));
      if (d.edit === i && i.on && !ro) tb.appendChild(scopeRow(i));
    });
    return tb;
    }
    if (cats.length) b.appendChild(el('div', { id: 'impCats' }, [el('div', { class: 'cath hd' }, [el('span', { text: t('category') })].concat(rpts.map(function (r) { return el('span', { text: r.text }); }), [el('span', { text: t('impWo') })]))]
      .concat(cats.map(catBox), d.groups.filter(function (g) { return g.on; }).map(function (g) {   // what each part brings into each report
        return el('div', { class: 'cath sum', 'data-sum': g.name }, [el('span', { text: [t('impTotal'), many ? g.name : ''].filter(Boolean).join('　') })].concat(rpts.map(function (r) { return el('b', { 'data-rpt': r.p, text: String(countFor(d, g, r.p).n) }); }), [el('span', {})]));
      }))));
    if (doc.notes.length) {
      b.appendChild(el('details', {}, [el('summary', { text: t('impNotes') + ' (' + doc.notes.length + ')' })].concat(doc.notes.map(function (n) {
        return el('div', { class: 'note' }, [el('span', { class: 'muted', text: n.page + ' ' }), n.s, n.unread ? el('span', { class: 'flag', text: ' ' + t('impUnread') }) : null,
          ro ? null : el('button', { type: 'button', class: 'btn sm', text: t('impAdd'), onclick: function () { doc.notes = doc.notes.filter(function (x) { return x !== n; }); var f = (doc.figs || []).filter(function (x) { return x.page === n.page; })[0], h = f && (d.figOf || {})[f.pi]; doc.items.push({ on: true, no: '', page: n.page, fig: h ? { h: h, at: [] } : null, group: '圖面註記', name: n.s, spec: n.s, unit: '', cls: '', method: '', kind: 'qual', samp: '', flags: ['no-class', 'no-method'], applies: d.groups.map(function (g) { return g.name; }), skip: (function () { var s = {}, live = procsOf(d); PROCS.forEach(function (p) { if (live.indexOf(p) < 0) s[p] = true; }); return s; })() }); draw(); } })]);
      }))));
    }
    status();
  }
  function open(app) {
    A = app;
    var dlg = document.getElementById('imp');
    if (!dlg) {
      dlg = document.createElement('section'); dlg.id = 'imp'; dlg.hidden = true;
      dlg.innerHTML = '<div id="impHints"></div><div class="imphead"><h2></h2><label id="impSiteBox"></label><span class="grow"></span><label class="btn pri"><span class="pick"></span><input type="file" id="impPick" accept=".pdf,.xlsx" multiple hidden></label> <button type="button" class="btn pri" id="impSave"></button> <button type="button" class="btn" id="impClose"></button></div><div id="impFiles"></div><div id="impDoc"></div>';
      document.body.appendChild(dlg);
      $('#impPick').onchange = function (e) { addFiles(e.target.files); e.target.value = ''; };
      dlg.addEventListener('dragover', function (e) { e.preventDefault(); }); dlg.addEventListener('drop', function (e) { e.preventDefault(); addFiles(e.dataTransfer.files); });
      $('#impClose').onclick = function () { show(false); }; $('#impSave').onclick = saveAll;
    }
    if (docs.length && docs.every(function (d) { return d.state === 'saved' || d.state === 'skip' || d.state === 'refused' || d.state === 'fail'; })) { docs = []; cur = null; }
    var S = A.sites && A.sites();   // files still open keep the plant they were read for
    if (!S) site = ''; else if (!S.pick || !docs.length || S.list.indexOf(site) < 0) site = S.own;
    dlg.querySelector('h2').textContent = t('loadStd'); $('.pick').textContent = t('impPick'); $('#impSave').textContent = t('impSaveAll'); $('#impClose').textContent = t('impClose');
    show(true); draw();
  }
  /* takes the place of the report, so there is one scroll bar */
  function show(on) { document.getElementById('imp').hidden = !on; document.body.classList.toggle('importing', on); if (A.onToggle) A.onToggle(); }
  root.QcStdImport = { open: open, state: function () { return { docs: docs, busy: busy, cur: cur }; }, rowsOf: rowsOf, problems: problems, countFor: countFor };
})(window);

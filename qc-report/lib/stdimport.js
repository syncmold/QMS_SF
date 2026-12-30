/* 匯入檢驗標準: many PDFs at once -> read -> the user checks -> one saved version per part number and report.
 *
 * What Suzhou exported from their own system (工智聯 xlsx) comes first, then the SIP, then the 2D drawing. A drawing is read
 * only when neither of the others covers its part number (in this batch or already saved).
 * Only these are standards. A finished inspection report (檢驗報告) is refused and nothing in it reaches a standard.
 *
 * Everything the file says is brought in and ticked; the plant decides which part number and which report an item
 * is for and takes out what it does not need (2026-12-20). Where the SIP marks its own reports with ▲ (Zhongshan), only
 * those are ticked and the plant adds the others (2026-12-30). Every item of a SIP carries the drawing of its page (附圖).
 * Seen by report (依報告欄位) the same ticks stand field by field as on the paper form: the program puts every item into a
 * field (templates.js, autoPlace), the plant takes items in (＋) or out (－) per field (2026-12-24).
 *
 * A standard belongs to one plant (2026-12-22). sites() says which: { own, pick, list, name(code) }; pick: the user may
 * choose (system administrator), everybody else imports for the own plant. Without sites() there are no plants.
 *
 *   QcStdImport.open({ t, lang, el, toast, parts(), host, process, sites(), save(rows), saveFigs(list), saveSource({ hash, type, data }), view(), onSaved(rows) })
 */
(function (root) {
  'use strict';
  var A = null, docs = [], cur = null, busy = false, site = '', want = '', PROCS = ['IQC', 'FAI', 'IPQC', 'FQC', 'OQC'], NATS = ['MP', 'TP', 'OS', 'RW', 'DS'];   // NATS: kinds of work order, see natures() in stdstore.js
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
    var add = [], line = function (f, part, parts) { add.push({ file: f.name, size: f.size, blob: f, state: 'wait', pct: 0, type: '', part: part, parts: parts }); };
    Array.prototype.slice.call(list).filter(function (f) { return /\.(pdf|xlsx)$/i.test(f.name); }).forEach(function (f) {
      var here = docs.filter(function (d) { return d.file === f.name && d.size === f.size; }), parts = here.length && here[0].parts;
      if (!here.length) line(f);
      // one SIP of several was taken off the list (its version was deleted): that one is read again
      else if (parts) parts.forEach(function (x) { if (!here.some(function (d) { return d.part === x; })) line(f, x, parts); });
    });
    docs = docs.concat(add); draw();
    if (!busy) run();
  }
  /* First look at every file, SIPs included, then the drawings: only then it is known which parts have no SIP. */
  function run() {
    busy = true; soon();
    var step = function (d, fn) { return Promise.resolve().then(function () { return fn(d); }).catch(function (e) { console.error(d.file, e); d.state = 'fail'; d.error = String((e && e.message) || e); d.why = e && e.ocr ? 'impOcrFail' : ''; if (d.why) d.type = ''; }).then(soon); };   // why: a reason the user can act on, in the language of the screen. What kind of file it is stays open then
    // what waits is looked up each time: a PDF with several SIPs adds lines while it is read, and they come before the drawings too
    var each = function (state, fn) { var d = docs.filter(function (x) { return x.state === state; })[0]; return d ? step(d, fn).then(function () { if (d.state === state) d.state = 'fail'; return each(state, fn); }) : Promise.resolve(); };
    return each('wait', look).then(function () {
      return each('drawing', function (d) { return covered(d, /SIP|XLSX/).then(function (by) { if (by && !d.force) { d.state = 'skip'; d.by = by; return; } return readDrawing(d); }); });
    }).then(function () { return Promise.all(docs.filter(function (d) { return d.state === 'ok' && d.type !== 'XLSX' && !d.noted; }).map(noteSystem)); }).catch(function (e) { console.error(e); }).then(function () { busy = false; if (want !== site) toWant(); if (docs.some(function (d) { return d.state === 'wait' || d.state === 'drawing' || (d.state === 'ok' && d.type !== 'XLSX' && !d.noted); })) return run(); if (!cur) cur = docs.filter(function (d) { return d.doc; })[0] || null; draw(); });
  }
  /* A file that failed is read once more from the beginning: nothing of the first try is kept. */
  function again(d) {
    ['error', 'why', 'nos', 'hasText', 'texts', 'raw', 'scan'].forEach(function (k) { delete d[k]; });
    d.type = ''; d.pct = 0; d.state = 'wait'; if (!busy) run(); draw();
  }
  function look(d) {
    d.state = 'read'; soon();
    if (/\.xlsx$/i.test(d.file)) return d.blob.arrayBuffer().then(function (buf) {
      var wb = XLSX.read(buf, { type: 'array' }), rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      if (QcStandard.isReport(rows)) { d.type = 'REC'; d.state = 'refused'; return; }
      d.type = 'XLSX'; done(d, fromXlsx(rows, d.file, d.blob.lastModified));
    });
    // without the program for pictures nobody could tell a scanned SIP from a drawing, or what a text lacks
    if (!window.QcScan || !window.QcOcr) return Promise.reject(Object.assign(new Error('lib/scan.js or lib/ocr.js did not load'), { ocr: true }));
    return Promise.all([loadPdf(), d.blob.arrayBuffer()]).then(function (r) {
      var P = r[0].P;
      return P.getDocument({ data: new Uint8Array(r[1]), cMapUrl: r[0].dir + 'cmaps/', cMapPacked: true, useSystemFonts: true, isEvalSupported: false }).promise.then(function (pdf) {
        d.pdf = pdf; d.pages = pdf.numPages; var pages = [], p = Promise.resolve();
        for (var i = 1; i <= pdf.numPages; i++) (function (n) {
          p = p.then(function () { return pdf.getPage(n); }).then(function (pg) { return QcSip.readPage(P, pg); }).then(function (x) { pages.push(x); d.pct = n / pdf.numPages; soon(); });
        })(i);
        return p.then(function () {
          if (QcSip.isSip(pages)) { d.type = 'SIP'; pages = partOf(d, pages); return readSip(d, pdf, pages).then(function (doc) { return figures(d, pdf, pages, doc); }).then(function (doc) { done(d, doc); }); }
          var drawing = function () { d.type = 'DWG'; d.nos = QcDrawing.fromName(d.file).nos; d.hasText = pages[0].texts.length > 60; d.texts = pages[0].texts; d.state = 'drawing'; d.pct = 0; };
          // no text, or text without the lines of a form: a scan. A scanned SIP is read from its picture; anything else is a drawing.
          var bare = pages.every(function (x) { return x.texts.length < 12; }) || pages[0].v.length + pages[0].hl.length < 20;
          if (!bare) return drawing();
          d.state = 'ocr'; d.pct = 0; soon();
          // recognition that fails says nothing about the file: it ends as failed (see each), never as a drawing (2026-12-25)
          return scanTurn(d, pdf).then(function (turn) {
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
  /* Several SIPs in one PDF (制程, 入庫 and 出貨 one after the other), each with its own 文件編號: a line in the list for each,
   * checked and saved by itself. The file is read once for every one of them. A scan is not taken apart. */
  function partOf(d, pages) {
    pages.forEach(function (x, k) { x.n = k + 1; });   // the page in the file, whatever is left out
    var parts = QcSip.split(pages); if (parts.length < 2) return pages;
    if (!d.part) {
      d.parts = parts.map(function (x, k) { return x.no || String(k + 1); }); d.part = d.parts[0];
      docs.splice.apply(docs, [docs.indexOf(d) + 1, 0].concat(d.parts.slice(1).map(function (x) { return { file: d.file, size: d.size, blob: d.blob, state: 'wait', pct: 0, type: '', part: x, parts: d.parts }; })));
    }
    return (parts[d.parts.indexOf(d.part)] || parts[0]).pages;
  }
  function nameOf(d) { return d.file + (d.part ? ' · ' + d.part : ''); }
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
    return drawnText(d, pdf, pages, skip).then(function (lost) {
      return readRest(d, pdf, pages).then(function (doc) { if (lost.length) doc.warnings.push({ k: 'drawnUnread', page: lost.join(', ') }); doc.at = pages.map(function (x) { return x.n; }); return doc; });
    });
  }
  /* Writing that the file holds as a drawing ("8kgf" behind "螺絲強度≥", a part number in outlined letters) is not in its
   * text. Each page is drawn once; ink in the cells of the form where no text stands is read by recognition and joins the
   * texts of the page, marked. Where that fails the text of the page still stands and the other pages are read; the pages
   * that may lack something are handed back (1, 2, ...), so that the screen names them. */
  function drawnText(d, pdf, pages, skip) {
    var K = 3, lost = [];
    return pages.reduce(function (p, pg, k) {
      var boxes = null;
      return p.then(function () { return pdf.getPage(pg.n); }).then(function (page) {
        var vp = page.getViewport({ scale: 2 * K, rotation: pg.rotation }), c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        var g = c.getContext('2d', { willReadFrequently: true });
        return page.render({ canvasContext: g, viewport: vp }).promise.then(function () {
          boxes = QcScan.untexted(pg, g.getImageData(0, 0, c.width, c.height), K, skip[k] || []);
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
      }).catch(function (e) { console.error(d.file, e); if (!boxes || boxes.length) lost.push(k + 1); });
    }, Promise.resolve()).then(function () { return lost; });
  }
  function readRest(d, pdf, pages) {
    var doc = QcSip.parse(pages, d.file), byPage = {}, K = 3;
    if (!doc.unread.length) return Promise.resolve(doc);
    doc.unread.forEach(function (u) { (byPage[u.page] = byPage[u.page] || []).push(u); });
    d.state = 'ocr'; d.pct = 0; soon();
    return Object.keys(byPage).reduce(function (p, k) {
      return p.then(function () { return pdf.getPage(pages[k].n); }).then(function (page) {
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
   * page carries its number as text. One picture per page, named by its SHA-256, so it is stored once. An item whose text
   * is a picture in its cell opens that picture (own). */
  var figData = {};   // hash -> JPEG data URL, for every file on this screen
  function figures(d, pdf, pages, doc) {
    var of = d.figOf = {};
    // src: the page as a picture, s pixels to the page unit
    function keep(f, src, s, k) {
      var b = f.box, cut = document.createElement('canvas'); cut.width = Math.round((b.r - b.l) * k); cut.height = Math.round((b.b - b.t) * k);
      var g = cut.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cut.width, cut.height); g.drawImage(src, b.l * s, b.t * s, (b.r - b.l) * s, (b.b - b.t) * s, 0, 0, cut.width, cut.height);
      var data = cut.toDataURL('image/jpeg', 0.72); if (data.length > 1800000) data = cut.toDataURL('image/jpeg', 0.45);
      var h = QcSha256(data); figData[h] = data; of[f.own || f.pi] = h;
    }
    return (doc.figs || []).filter(function (f) { return doc.items.some(function (i) { return f.own ? i.own === f.own : i.pi === f.pi; }); }).reduce(function (p, f) {
      var pg = pages[f.pi], b = f.box, k = Math.min(1.6, 1500 / (b.r - b.l));
      if (pg.canvas) return p.then(function () { keep(f, pg.canvas, pg.K, Math.min(pg.K, k)); });   // a scan: the picture is already there
      return p.then(function () { return pdf.getPage(pg.n); }).then(function (page) {
        var vp = page.getViewport({ scale: 2 * k, rotation: pg.rotation });
        var c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.then(function () { keep(f, c, k, k); });
      });
    }, Promise.resolve()).catch(function (e) { console.error(d.file, e); doc.warnings.push({ k: 'figFail' }); }).then(function () {
      doc.items.forEach(function (i) { var h = of[i.own] || of[i.pi]; i.fig = h ? { h: h, at: i.at || [] } : null; });
      return doc;
    });
  }
  /* A source of one of these types that already covers the part: in this batch first, then saved or built in. */
  function covered(d, types, near) {
    var nos = (d.nos || (d.groups || []).reduce(function (l, g) { return l.concat(nosOf(g)); }, [])).map(up);
    if (near) nos = nos.concat(A.parts().map(function (x) { return up(x.no); }).filter(function (x) { return nos.some(function (n) { return x !== n && x.indexOf(n) === 0; }); }));
    // a file of this batch that was saved, or is being saved, for another plant covers nothing here
    var hit = docs.filter(function (o) { return o !== d && types.test(o.type) && o.doc && !((o.state === 'saved' || o.saving) && o.site !== site) && o.groups.some(function (g) { return g.all.map(up).concat(nosOf(g)).some(function (n) { return nos.indexOf(n) >= 0; }); }); })[0];
    if (hit) return Promise.resolve(hit.file);
    if (!nos.length) return Promise.resolve('');
    return A.source(nos, site).then(function (r) { return r && types.test(r.source_type) ? r.source_file || r.source_type : ''; });
  }
  /* The old system's standard stays in force: say so before anybody checks 80 lines for nothing. */
  function noteSystem(d) { d.noted = true; return covered(d, /XLSX/, true).then(function (by) { if (by) d.doc.warnings.push({ k: 'hasSystem', page: by }); }).catch(function (e) { console.error(d.file, e); }); }   // one that fails does not end the round while others are still asked: they would answer for the plant before
  function readDrawing(d) {
    d.state = 'ocr'; soon();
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
    // one of several SIPs of a file says which reports it is for, whatever its layout: the others have their own
    if (d.part && doc.processes.length < 4 && !doc.warnings.some(function (w) { return /^(some|marked)Reports$/.test(w.k); })) doc.warnings.push({ k: 'someReports', procs: doc.processes.slice() });
    else if (d.part && doc.processes.length === 4) doc.warnings.push({ k: 'sameReports' });   // its title names no report: shown while another one of the file is for the same
    d.doc = doc; d.state = 'ok'; d.wo = {};   // wo: category -> kinds of work order that do not check it
    // the reports of a file are what its items are ticked for: one place to set, see the table of drawDoc
    Object.defineProperty(d, 'procs', { enumerable: true, configurable: true, get: function () { return procsOf(d); } });
    // customer part numbers stay visible, but a standard is filed under our own part numbers
    d.groups = (doc.products.length ? doc.products : [{ name: doc.name, nos: [] }]).map(function (p) {
      var known = A.parts().map(function (x) { return up(x.no); });
      var own = p.nos.filter(function (n) { return known.indexOf(up(n)) >= 0 || /^S[A-Z0-9]{2}\./i.test(n); });
      return { name: p.name, nos: (own.length ? own : p.nos).join(', '), all: p.nos, on: true, kind: doc.kind || kindOf(doc.processes) };
    });
    if (!doc.products.length) doc.items.forEach(function (i) { i.applies = [doc.name]; });
    doc.items.forEach(function (i) { i.on = true; i.skip = i.skip || {}; firstReports(d, i); });
    if (!cur) cur = d;
  }

  /* ---------- checks ---------- */
  var HARD = ['no-balloon', 'fig-differs', 'split-guess', 'cls-two', 'no-class', 'no-tolerance', 'ocr-low', 'ocr-check', 'scan-read', 'drawn-text', 'pm-guess', 'dia-guess', 'key-no-tol', 'applies-guess', 'applies-open', 'no-guess', 'from-picture', 'see-picture', 'no-unit', 'general-tol', 'usl-equals-lsl', 'one-sided-upper', 'same-name'];
  function flagsOf(i) {
    return HARD.filter(function (f) {
      if (i.flags.indexOf(f) < 0) return false;
      if (f === 'usl-equals-lsl') return i.kind === 'quant' && i.usl === i.lsl; if (f === 'one-sided-upper') return i.usl == null;
      if (f === 'no-class' || f === 'cls-two') return !i.cls; if (f === 'no-unit') return !i.unit;
      if (f === 'no-tolerance') return i.kind === 'qual' || (i.usl == null && i.lsl == null) || i.usl === i.lsl;
      return true;
    });
  }
  /* 類別 of a part number: finished, semi-finished or raw material. A first guess by the reports of the file; the plant sets it. */
  var KINDS = ['FG', 'SFG', 'RM'];
  function kindOf(procs) { return procs.indexOf('FQC') >= 0 || procs.indexOf('OQC') >= 0 ? 'FG' : procs.join() === 'IQC' ? 'RM' : procs.length ? 'SFG' : ''; }
  /* The reports an item starts in. A SIP: every one but IQC, the plant takes off what is not needed. One that marks its
   * reports with ▲ (中山): only those (2026-12-30), so that the SIP of the line and that of the shipment, of one part number,
   * do not replace each other. A row without a ▲ goes where the rest of the file goes. Other files are made for certain reports. */
  function firstReports(d, i) {
    var m = d.type !== 'SIP' ? d.doc.processes || [] : (d.doc.marked || []).length ? i.reps || d.doc.marked : PROCS.filter(function (p) { return p !== 'IQC'; });
    PROCS.forEach(function (p) { if (m.indexOf(p) < 0) i.skip[p] = true; });
  }
  function noReport(i) { return PROCS.every(function (q) { return (i.skip || {})[q]; }); }
  /* Does the item go into a standard at all: is it on, for a part that is on? */
  function hasPart(d, i) { return d.groups.some(function (g) { return g.on && i.applies.indexOf(g.name) >= 0; }); }
  function live(d, i) { return i.on && hasPart(d, i); }
  function procsOf(d) { return PROCS.filter(function (p) { return d.doc.items.some(function (i) { return i.on && !(i.skip || {})[p]; }); }); }
  /* Where an item stands on the form of a report: i.place[p] when the plant moved it, else the rule. */
  function ofForm(i, p) { return { kind: i.kind, group: i.group, name: i.name, no: i.no, unit: i.unit, place: (i.place || {})[p] }; }
  function placeIn(i, p) { return QcTemplates.placeOf(p, ofForm(i, p)); }
  function moved(i, p) { return placeIn(i, p) !== QcTemplates.autoPlace(p, ofForm(i, p)); }
  /* An item whose own parts are all switched off. Brought in for the parts that are on, it gets a copy of its own (i.of): the
   * original stays as it is, its part may be switched on again. Until then the copy stands for both. A part belongs to one of
   * them only, so no report gets the item twice; i.was: the parts it had, so that a part that is given back finds its own values. */
  function ofPartOff(d, i) { return i.applies.length > 0 && !hasPart(d, i); }
  function others(d, i) { return d.doc.items.filter(function (x) { return x !== i && (x.of || x) === (i.of || i); }); }
  function copyOf(d, i) { return others(d, i).filter(function (x) { return hasPart(d, x); })[0]; }
  function had(i, name) { return !!(i.was || {})[name]; }
  function hadPart(d, i) { return d.groups.some(function (g) { return g.on && had(i, g.name); }); }
  function stoodFor(d, i) { return !hasPart(d, i) && others(d, i).some(function (x) { return hasPart(d, x); }); }
  function edited(i) { return ['name', 'unit', 'kind', 'cls', 'method', 'lsl', 'usl', 'fig'].some(function (k) { return i[k] !== i.of[k]; }) || JSON.stringify(i.place || {}) !== JSON.stringify(i.of.place || {}); }
  function without() { var s = {}; PROCS.forEach(function (q) { s[q] = true; }); return s; }
  /* What goes into a standard, so what has to be complete. With no part switched on yet: every item that is on. */
  function counted(d) { var any = d.groups.some(function (g) { return g.on; }); return d.doc.items.filter(function (i) { return (any ? live(d, i) : i.on) && !noReport(i); }); }
  /* Into field k of report p, for the parts that are on. An item that went nowhere comes back for this report only, and for
   * its own parts; one of no part at all goes to all that are on. Gives back the item that stands there now. */
  function putAt(d, i, p, k) {
    var parts = d.groups.filter(function (g) { return g.on; }).map(function (g) { return g.name; });
    if (!parts.length) { A.toast(t('impTodo') + '：' + t('impNeedPart')); return i; }
    if (!hasPart(d, i)) {
      var c = copyOf(d, i);
      if (!c && i.applies.length) { c = Object.assign({}, i, { of: i.of || i, on: true, applies: parts, was: {}, skip: without(), place: Object.assign({}, i.place), flags: i.flags.slice() }); d.doc.items.splice(d.doc.items.indexOf(i) + 1, 0, c); }
      i = c || i;
    }
    i.skip = i.skip || {}; i.place = i.place || {};
    if (!live(d, i)) { i.on = true; i.skip = without(); if (!i.applies.length) i.applies = parts; }
    i.skip[p] = false;
    if (k) i.place[p] = k; if (!moved(i, p)) delete i.place[p];
    return i;
  }
  function takeOut(d, i, p) {
    i.skip = i.skip || {}; i.skip[p] = true; if (noReport(i)) i.on = false;
    if (i.kind === 'qual' && i.place) delete i.place[p];   // a printed check has no ＋: brought in again, the item goes back to its check
    if (i.on || !i.of || !ofPartOff(d, i.of) || edited(i)) return i;
    d.doc.items.splice(d.doc.items.indexOf(i), 1); return i.of;   // the copy is out of every report: as before it was made. One that was filled in stays, switched off
  }
  function nosOf(g) { return g.nos.split(/[,，;；\s]+/).map(up).filter(function (x, k, all) { return x && all.indexOf(x) === k; }); }   // each number once: twice would be saved as two versions
  function count(k, n) { return t(k).replace('{n}', n); }
  /* Another SIP of the same file that would be saved for the same part and report: the later one takes the place of this one. */
  function rival(d) {
    var on = function (x) { return x.groups.reduce(function (l, g) { return l.concat(g.on ? nosOf(g) : []); }, []); }, nos = on(d), procs = procsOf(d);
    return docs.some(function (o) { return o !== d && o.part && o.file === d.file && o.size === d.size && o.doc && on(o).some(function (n) { return nos.indexOf(n) >= 0; }) && procsOf(o).some(function (p) { return procs.indexOf(p) >= 0; }); });
  }
  function problems(d) {
    var out = [];
    var parts = d.groups.filter(function (g) { return g.on; }); if (!parts.length || parts.some(function (g) { return !nosOf(g).length; })) out.push(t('impNeedPart'));   // a part without a number would be stored nowhere
    if (!procsOf(d).length) out.push(t('impNeedProc'));
    if (!String(d.doc.rev).trim()) out.push(t('impNeedRev'));
    if (A.saveSource && d.size > FILE_MAX) out.push(t('impTooBig'));
    var on = counted(d);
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
      nosOf(g).forEach(function (no) {
        var same = d.groups.filter(function (x) { return x.on && nosOf(x).indexOf(no) >= 0; }); if (same[0] !== g) return;   // a number that stands at two parts: one standard with the items of both
        var all = d.doc.items.filter(function (i) { return i.on && same.some(function (x) { return i.applies.indexOf(x.name) >= 0; }); });
        procsOf(d).forEach(function (p) {
          var items = all.filter(function (i) { return !(i.skip || {})[p]; }).filter(function (i, k, l) { return !l.slice(0, k).some(function (x) { return (x.of || x) === (i.of || i); }); });   // the plant ticks which report an item is for
          if (!items.length) return;
          rows.push({ partno: no, process: p, source_type: d.type === 'DWG' ? 'DRAWING' : d.type, source_file: d.file, doc_no: d.doc.docNo || '', doc_rev: String(d.doc.rev).trim(), model: d.doc.model || '', part_name: partName(d, g, no), part_kind: g.kind || '', sampling: d.doc.sampling,
            items: items.map(function (i, k) {
              var it = stored(i, k, p);
              if (moved(i, p)) it.place = placeIn(i, p);   // only what the plant changed: the rest follows the rule, also when it learns more
              var x = (d.wo || {})[i.group]; if (x && x.length) it.noWo = x.slice();   // not checked on these kinds of work order
              return it;
            }) });
        });
      });
    });
    return rows;
  }
  /* Item i as number k + 1 of the standard for report p. */
  function stored(i, k, p) {
    var q = i.kind === 'quant', it = { seq: k + 1, row: k + 1, group: i.group, name: (i.no ? i.no + ' ' : '') + i.name, unit: i.unit, cls: i.cls, method: i.method, kind: i.kind, form: QcStandard.formType(i.group, i.name, i.unit, i.kind), flags: [], no: i.no, page: i.page, spec: i.spec, samp: sampFor(i.samp, p) };
    if (q) { it.nominal = i.nominal == null ? null : i.nominal; it.usl = i.usl; it.lsl = i.lsl; it.decimals = dec(i.nominal, i.usl, i.lsl); }
    if (!i.method) it.flags.push('no-method');
    if (i.fig) it.fig = { h: i.fig.h, at: i.fig.at || [] };
    return it;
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
  var making = [];   // pictures that are being made smaller: a save waits for them, or it would go without
  /* The file itself is kept as well (2026-12-28), under the SHA-256 of what is in it: the same file is stored once. Without
   * it nothing is saved. A file that was changed or moved since it was chosen cannot be read any more, so what is kept is what was read. */
  var FILE_MAX = 50 * 1024 * 1024;   // the limit of the store, sql/QMS_SF_09_audit_log.sql
  function keepFiles(ready, per) {
    var failed = function (e) { if (e && !e.userMessage) e.userMessage = t('impSrcFail'); throw e; };
    return ready.reduce(function (p, d, n) {
      return p.then(function () {
        if (!A.saveSource || d.hash) return;
        return d.blob.arrayBuffer().then(function (buf) {
          return QcSha256.file(buf).then(function (h) { return A.saveSource({ hash: h, type: /\.xlsx$/i.test(d.file) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf', data: buf }).then(function () { d.hash = h; }); });
        }).catch(failed);
      }).then(function () { if (d.hash) per[n].forEach(function (r) { r.source_hash = d.hash; }); });
    }, Promise.resolve());
  }
  function saveAll() {
    if (making.length) return void Promise.all(making).then(saveAll);
    var ready = docs.filter(function (d) { return d.doc && d.state === 'ok'; }), bad = ready.filter(function (d) { return problems(d).length; });
    if (busy || saving) return; if (!ready.length) return A.toast(t('impNothing'));
    if (A.sites && !site) { $('#impSite').focus(); return A.toast(t('impNeedSite')); }
    // what is complete is saved; a file that still misses something stays on the screen
    ready = ready.filter(function (d) { return bad.indexOf(d) < 0; });
    function left() { bad = bad.filter(function (d) { return problems(d).length; }); if (bad.length && !(cur && cur.doc && cur.state === 'ok' && problems(cur).length)) { cur = bad[0]; draw(); } return bad.length ? t('impLeft') + '：' + bad.map(function (d) { return nameOf(d) + '（' + problems(d).join('、') + '）'; }).join('；') : ''; }
    if (!ready.length) return A.toast(left());
    var per = ready.map(rowsOf), rows = [].concat.apply([], per), to = site; if (to) rows.forEach(function (r) { r.site_code = to; });
    // what is being saved cannot be changed meanwhile: the screen would show what was not saved
    function hold(on) { saving = on; ready.forEach(function (d) { d.saving = on; if (on) d.site = to; }); }
    hold(true); draw(); $('#impSave').disabled = true;
    var used = {}; rows.forEach(function (r) { r.items.forEach(function (i) { if (i.fig && figData[i.fig.h]) used[i.fig.h] = 1; }); });
    // the files and the pictures first: a standard never points to one that is not there
    keepFiles(ready, per).then(function () { return A.saveFigs ? A.saveFigs(Object.keys(used).map(function (h) { return { hash: h, data: figData[h] }; })) : 0; }).then(function () { return A.save(rows); }).then(function (saved) {
      hold(false);
      // each row to its own line of the list, in the order they were saved: two lines can carry the same number
      var free = saved.slice().sort(function (a, b) { return a.ver - b.ver; });
      ready.forEach(function (d, n) { d.state = 'saved'; d.site = to; d.saved = per[n].map(function (r) { var x = free.filter(function (y) { return y.partno === r.partno && y.process === r.process && y.source_file === r.source_file && (y.doc_no || '') === r.doc_no; })[0]; if (x) free.splice(free.indexOf(x), 1); return x; }).filter(Boolean).map(function (r) { return [to, r.partno, r.process, '#' + r.ver].filter(Boolean).join(' '); }); });
      draw(); A.onSaved(saved); var rest = left(); A.toast((to ? to + '　' : '') + t('impSaved') + ' ' + saved.length + (rest ? '。' + rest : ''));
    }).catch(function (e) { hold(false); console.error(e); A.toast((e && e.userMessage) || t('saveFailed')); draw(); });
  }

  /* ---------- screen ---------- */
  /* Which plant the files are for. Another plant has other standards on file: what was left out or noted because of them is
   * looked at again. While files are read (busy) the choice (want) waits: they are compared with the standards of one plant
   * from beginning to end. Nothing can be saved before both are the same. */
  function setSite(v) { want = v; if (!busy) { toWant(); if (docs.length) run(); } draw(); }
  function toWant() {
    site = want;
    docs.forEach(function (d) {
      if (d.state === 'skip') { d.state = 'drawing'; d.by = ''; }
      if (d.doc && d.state === 'ok' && d.noted) { d.noted = false; d.doc.warnings = d.doc.warnings.filter(function (w) { return w.k !== 'hasSystem'; }); }
    });
  }
  var shownSite = '';
  function drawSite() {
    var b = $('#impSiteBox'), S = A.sites && A.sites(), full = function (c) { return [c, S.name(c)].filter(Boolean).join(' '); };
    var list = !S ? [] : S.pick ? (S.own ? [] : ['']).concat(S.list).map(function (c) { return [c, c ? full(c) : '— ' + t('pick') + ' —']; }) : full(site) || '—', now = S ? JSON.stringify([t('impSite'), list]) : '';
    if (now !== shownSite || !b.firstChild) {   // the list itself stays: the keys go through it, or it is open
      shownSite = now; b.innerHTML = ''; if (!S) return;
      b.appendChild(document.createTextNode(t('impSite') + ' '));
      b.appendChild(S.pick ? el('select', { id: 'impSite', onchange: function (e) { setSite(e.target.value); } }, list.map(function (x) { return el('option', { value: x[0], text: x[1] }); }))
        : el('b', { id: 'impSite', tabindex: '-1', text: list }));
    }
    if (S && S.pick) { var x = $('#impSite'); if (x.value !== want) x.value = want; x.classList.toggle('need', !want); }
  }
  /* Leaving a field draws again. That waits until the mouse is let go, or until the next field has the focus: what is
   * replaced between press and release gets no click, and a list that is open would shut. */
  var pressed = false, late = false, saving = false, keys = false;   // keys: the last thing used was the keyboard
  var typing = null, choice = null;   // a field with something typed that is not confirmed yet ("-", "1."), a <select> that is open or that the keys go through: neither is drawn anew before it is left
  function settle() { pressed = false; choice = null; if (late) draw(); }
  function letGo() { pressed = false; if (late) setTimeout(function () { if (late) draw(); }, 0); }
  ['mouseup', 'dragend'].forEach(function (k) { window.addEventListener(k, letGo, true); }); window.addEventListener('blur', letGo);
  window.addEventListener('mousemove', function (e) { if (pressed && !(e.buttons & 1)) letGo(); }, true);   // let go where nobody said so
  /* Drawing anew replaces what the user is using. keep() notes the control in use (with the cursor), the marked text and how
   * far each list is pushed; what it returns puts that back. A control is found again by what it is and by the row it is in,
   * never by its place alone: another button in its place would do something else at the next Enter. When it is gone, its row
   * (or the box around that) has the focus: Enter does nothing there, Tab goes on from there. Another file is another thing,
   * also where it has the same rows: nothing is carried over to it. */
  var BOX = 'tr[data-i], .pi[data-item], [data-field], [data-box], [id]', DRAWN = '#impSiteBox, #impFiles, #impHints, #impDoc';
  function boxesOf(n) {   // from the row outwards, as selectors
    var out = [], e = (n.nodeType === 1 ? n : n.parentElement).closest(BOX);
    for (; e && e.id !== 'imp'; e = e.parentElement.closest(BOX)) out.push(e.id ? '#' + CSS.escape(e.id) : ['data-i', 'data-item', 'data-field', 'data-box'].filter(function (k) { return e.hasAttribute(k); }).map(function (k) { return '#imp ' + e.tagName + '[' + k + '="' + CSS.escape(e.getAttribute(k)) + '"]'; })[0]);
    return out;
  }
  function boxOf(n) { return boxesOf(n)[0]; }
  function outside() { try { return !!window.frameElement && window.parent.document.activeElement !== window.frameElement; } catch (e) { return false; } }   // the QMS page around this one is in use
  function keep() {
    var push = {}, back = [], doc = shownDoc;
    function add(f, n) { var e = n.nodeType === 1 ? n : n.parentElement, own = e.closest('#impDoc, #impHints'); back.push(function () { if (f && (!own || doc === shownDoc)) f(); }); }
    Array.prototype.forEach.call(document.querySelectorAll('#impDoc [data-push]'), function (e) { if (e.scrollLeft || e.scrollTop) push[e.getAttribute('data-push')] = [e.scrollLeft, e.scrollTop]; });
    var a = document.activeElement, field = a && /^(INPUT|TEXTAREA)$/.test(a.tagName); if (a && a.closest(DRAWN)) add(keepFocus(a), a);
    var s = window.getSelection(); if (s && s.rangeCount && !s.isCollapsed && !(field && /^(text|textarea|search)$/.test(a.type))) add(keepMark(s), s.getRangeAt(0).commonAncestorContainer);
    return function () {
      if (doc === shownDoc) Array.prototype.forEach.call(document.querySelectorAll('#impDoc [data-push]'), function (e) { var x = push[e.getAttribute('data-push')]; if (x) { e.scrollLeft = x[0]; e.scrollTop = x[1]; } });
      back.forEach(function (f) { f(); });
    };
  }
  function keepFocus(a) {
    var stands = a.matches(BOX) && !a.matches('button, input, select, textarea, summary'), boxes = boxesOf(stands ? a : a.parentElement), from = a.selectionStart, to = a.selectionEnd, way = a.selectionDirection, side = a.scrollLeft;
    function what(e) { var td = e.closest('td'); return [e.type, td && td.cellIndex, e.getAttribute('aria-label'), JSON.stringify(e.dataset)].join('|'); }
    var me = what(a);
    function like() { return a.id ? [document.getElementById(a.id)] : Array.prototype.filter.call(document.querySelectorAll(boxes[0] + ' ' + a.tagName), function (e) { return what(e) === me && boxOf(e.parentElement) === boxes[0]; }); }
    var was = stands ? [] : like(), n = was.indexOf(a);
    return function () {
      if (a.isConnected || document.activeElement !== document.body || outside()) return;
      var now = stands ? [] : like(), x = now.length === was.length && now[n];
      if (x && !x.disabled) { x.focus({ preventScroll: true }); if (from != null) { x.setSelectionRange(from, to, way); x.scrollLeft = side; } return; }
      if (!keys && !stands) return;
      x = boxes.map(function (c) { return document.querySelector(c); }).filter(Boolean)[0]; if (!x) return;
      x.tabIndex = -1; x.addEventListener('blur', function () { x.removeAttribute('tabindex'); }, { once: true }); x.focus({ preventScroll: true });
    };
  }
  function keepMark(s) {
    var r = s.getRangeAt(0), root = r.commonAncestorContainer, text = String(s).trim(), turned = s.anchorNode !== r.startContainer || (s.focusNode === r.startContainer && s.focusOffset < s.anchorOffset);
    if (!(root.nodeType === 1 ? root : root.parentElement).closest('#imp')) return null;
    function texts(e, fn) { var w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), l = [], n = e.nodeType === 3 ? e : w.nextNode(); for (; n; n = w.nextNode()) if (fn(n)) l.push(n); return l; }
    var all = texts(root, function (n) { return n.data.trim() && !n.parentElement.closest('textarea, select') && r.intersectsNode(n); }), one = all[0], two = all[all.length - 1]; if (!one) return null;
    function place(n) {   // the same words in the same row; what is never made anew (the title) is still there itself
      if (!n.parentElement.closest(DRAWN)) return function () { return n; };
      var box = boxOf(n), data = n.data, l = function () { var e = document.querySelector(box); return e ? texts(e, function (x) { return x.data === data && boxOf(x) === box; }) : []; }, k = l().indexOf(n);
      return function () { return l()[k]; };
    }
    var p = place(one), q = place(two), x = one === r.startContainer ? r.startOffset : 0, y = two === r.endContainer ? r.endOffset : two.data.length;
    return function () {
      if (one.isConnected && two.isConnected) return;
      var m = p(), n = q(); if (!m || !n) return s.removeAllRanges();   // or the browser goes on with another mark
      if (turned) s.setBaseAndExtent(n, y, m, x); else s.setBaseAndExtent(m, x, n, y);
      if (String(s).trim() !== text) s.removeAllRanges();
    };
  }
  /* While files are read several things end at the same moment: one drawing for all of them. */
  var timer = 0;
  function soon() { if (!timer) timer = setTimeout(function () { draw(); }, 0); }
  function draw(light) {
    if (!A) return; if (!light) { clearTimeout(timer); timer = 0; }
    var a = document.activeElement;
    if (pressed) { late = late || !light; return; }
    if (a && (a === typing || a === choice)) { late = late || !light; light = true; } else if (!light) late = false;
    var back = keep(); drawSite();
    var box = $('#impFiles'); box.innerHTML = '';
    if (docs.length) box.appendChild(el('table', {}, [el('tr', {}, ['impFile', 'impSource', 'partNoShort', 'impRev', 'impCount', 'impCheck', 'impState'].map(function (k) { return el('th', { text: t(k) }); }))].concat(docs.map(function (d) {
      var n = d.doc ? d.doc.items.filter(function (i) { return i.on; }) : [], st;
      if (d.state === 'read') st = t('impReading') + ' ' + Math.round(d.pct * 100) + '%'; else if (d.state === 'ocr') st = t('impOcr') + ' ' + Math.round(d.pct * 100) + '%';
      else st = t({ wait: 'impWait', drawing: 'impWait', ok: 'impReady', saved: 'impDone', skip: 'impSkip', refused: 'impRefused', fail: 'impFail' }[d.state]);
      var tr = el('tr', { class: (d === cur && docs.length > 1 ? 'cur ' : '') + (d.doc ? 'pickable' : ''), onclick: function () { if (d.doc) { cur = d; draw(); } } }, [
        el('td', { class: 'txt', text: nameOf(d) }), el('td', { class: 'txt', text: d.type ? t('impType' + d.type) : '' }),
        el('td', { class: 'txt', text: d.groups ? d.groups.filter(function (g) { return g.on; }).map(function (g) { return g.nos; }).join(', ') : (d.nos || []).join(', ') }), el('td', { class: 'txt', text: d.doc ? d.doc.rev : '' }),
        el('td', { class: 'num', text: d.doc ? String(n.length) : '' }), el('td', { class: 'num', text: d.doc ? String(n.filter(function (i) { return flagsOf(i).length; }).length) : '' }),
        el('td', { class: 'txt' }, [st, d.state === 'skip' ? el('span', { class: 'muted', text: '（' + d.by + '）' }) : null, d.error ? el('span', { class: 'muted', text: ' ' + (d.why ? t(d.why) : d.error) + ' ' }) : null,
          d.state === 'fail' ? el('button', { type: 'button', class: 'btn sm', text: t('impAgain'), 'data-again': d.file, onclick: function (e) { e.stopPropagation(); again(d); } }) : null,
          d.state === 'skip' ? el('button', { type: 'button', class: 'btn sm', text: t('impForce'), 'data-force': d.file, onclick: function (e) { e.stopPropagation(); d.force = true; d.state = 'drawing'; if (!busy) run(); draw(); } }) : null,
          d.saved ? el('div', { class: 'muted', text: d.saved.join('　') }) : null])]);
      return tr;
    }))));
    $('#impSave').disabled = busy || saving || !docs.some(function (d) { return d.doc && d.state === 'ok'; });
    if (!light) makeDoc();
    back();
    if (A.onDraw) A.onDraw();
  }
  function drawDoc() { var back = keep(); makeDoc(); back(); }
  var shownDoc = null;
  function makeDoc() {
    var b = $('#impDoc'); shownDoc = cur; b.innerHTML = ''; $('#impHints').innerHTML = ''; var d = cur; if (!d || !d.doc) return;
    var doc = d.doc, ro = d.state === 'saved' || !!d.saving; d.wo = d.wo || {};
    if (d.view === undefined) d.view = procsOf(d)[0] || '';   // first the report itself, as it will be filled in (2026-12-24)
    function inp(v, set, cls, ph) { return el('input', { value: v == null ? '' : v, class: cls || 'txt', placeholder: ph, disabled: ro, onchange: function (e) { set(e.target.value.trim()); status(); } }); }
    /* white unless something is missing: a field that is still to be filled in carries the only colour */
    function lack(e, on) { e.classList.toggle('need', !!on && !ro); return e; }
    // a text that wraps in its cell, so a long one is seen whole; still one line of data
    function area(v, set) { return el('textarea', { text: v == null ? '' : v, class: 'txt', rows: 1, disabled: ro, onkeydown: function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.target.blur(); e.target.focus({ preventScroll: true }); } }, onchange: function (e) { set(e.target.value.replace(/\s*\n\s*/g, ' ').trim()); status(); } }); }
    var status = function () { var p = problems(d), s = $('#impMsg'); s.textContent = ro ? '' : p.length ? t('impTodo') + '：' + p.join('、') : t('impOk'); s.className = p.length && !ro ? 'bad' : 'good'; drawHints(); };
    b.appendChild(el('h3', { text: nameOf(d) }));
    var meta = el('div', { class: 'grid' }, [
      el('label', { class: 'fld' }, [el('span', { text: t('impDocNo') }), inp(doc.docNo, function (v) { doc.docNo = v; })]),
      el('label', { class: 'fld' }, [el('span', { text: t('impRev') }), (function () { var e = inp(doc.rev, function (v) { doc.rev = v; lack(e, !v); }); e.id = 'impRevIn'; return lack(e, !String(doc.rev || '').trim()); })()]),
      el('label', { class: 'fld' }, [el('span', { text: t('impModel') }), inp(doc.model, function (v) { doc.model = v; })]),
      el('label', { class: 'fld' }, [el('span', { text: t('sampling') }), el('span', { class: 'auto', text: doc.sampling ? [doc.sampling.plan, doc.sampling.level, doc.sampling.MA != null && 'MA ' + doc.sampling.MA, doc.sampling.MI != null && 'MI ' + doc.sampling.MI].filter(Boolean).join(' · ') : t('impNotIn') })])]);
    b.appendChild(meta);
    d.groups.forEach(function (g, gi) {
      var have = nosOf(g), near = A.parts().filter(function (x) { return have.indexOf(up(x.no)) < 0 && g.all.some(function (n) { return up(x.no).indexOf(up(n)) === 0 || (x.custPn || '').split(/[,\s/]+/).map(up).indexOf(up(n)) >= 0; }); });
      b.appendChild(el('div', { class: 'imprep', 'data-box': 'part' + gi }, [el('label', {}, [el('input', { type: 'checkbox', 'data-on': gi, checked: g.on, disabled: ro, onchange: function (e) { g.on = e.target.checked; draw(); } }), el('b', { text: g.name || t('partNoShort') })]),
        (function () { var i = inp(g.nos, function (v) { g.nos = v; draw(); }, 'txt partnos', t('partNoShort')); i.setAttribute('data-g', gi); return lack(i, g.on && !have.length); })(),
        el('label', { class: 'kind' }, [t('stdKind'), el('select', { 'data-kind': gi, disabled: ro, onchange: function (e) { g.kind = e.target.value; status(); } }, [''].concat(KINDS).map(function (k) { return el('option', { value: k, selected: (g.kind || '') === k, text: k ? t('stdKind_' + k) : '—' }); }))]), g.all.length ? el('span', { class: 'muted', text: t(d.type === 'XLSX' ? 'impByName' : 'impOnPaper') + '：' + g.all.join(' / ') }) : null]
        .concat(ro ? [] : near.map(function (x) { return el('button', { type: 'button', class: 'btn sm near', 'data-near': x.no, title: [x.desc, t('impNear')].filter(Boolean).join('\n'), text: '＋ ' + x.no, onclick: function () { g.nos = nosOf({ nos: g.nos + ',' + x.no }).join(', '); draw(); } }); }))));
    });
    /* What to check by hand stands above everything. A click goes to the field, or to the first item of the page it names. */
    function first(f) { return doc.items.filter(f)[0]; }
    function spot(w, page) {
      if (/^(noRev|exportRev|revDiffers)$/.test(w.k)) return { css: '#imp #impRevIn' };
      var on = page ? doc.items.filter(function (i) { return i.page === page; }) : [];
      if (/^(noPart|partDrawn|partDiffers|partsFewer|hasSystem)$/.test(w.k)) {   // the parts this page is about
        var g = d.groups.map(function (x, k) { return k; }).filter(function (k) { return on.some(function (i) { return i.applies.indexOf(d.groups[k].name) >= 0; }); });
        return { css: g.length ? g.map(function (k) { return '#imp [data-g="' + k + '"]'; }).join(',') : '#imp [data-g]' };
      }
      var i = page ? on[0] : w.k === 'figFail' ? first(function (x) { return !x.fig; }) : w.k === 'noGeneral' ? first(function (x) { return x.kind === 'quant' && badLimit(x); }) : w.k === 'scanned' ? doc.items[0] : null;
      return i ? { item: i, fig: /^balloon/.test(w.k) } : null;
    }
    function go(s) {
      if (late) draw();   // first what waits, or it takes the place of the field that is shown
      if (s.item) { d.only = false; d.view = ''; d.open[s.item.group] = true; draw(); jumped = true; }
      var all = document.querySelectorAll(s.css || '#imp tr[data-i="' + doc.items.indexOf(s.item) + '"]'), e = all[0]; if (!e) return;
      var f = s.item ? (s.fig && e.querySelector('.figbtn')) || e.querySelector('textarea') : e;
      if (f) f.focus({ preventScroll: true });
      e.scrollIntoView({ block: 'center' }); Array.prototype.forEach.call(all, function (x) { x.classList.add('flash'); setTimeout(function () { x.classList.remove('flash'); }, 2500); });
    }
    /* A hint goes away by itself once it is seen to: the field is filled in, the picture of the page was opened. What the
     * program cannot know (was the number compared?) is taken away by hand. */
    function settled(w) {
      if (w.done || (w.k === 'hasSystem' && want !== site)) return true;   // the plant is changed already: said of the one before
      if (w.k === 'exportRev' && w.was === undefined) w.was = String(doc.rev);
      return w.k === 'noRev' ? !!String(doc.rev || '').trim() : w.k === 'exportRev' ? String(doc.rev) !== w.was && !!String(doc.rev).trim() : w.k === 'noPart' ? d.groups.some(function (g) { return g.on && nosOf(g).length; })
        : w.k === 'markedReports' ? procsOf(d).some(function (p) { return w.procs.indexOf(p) < 0; }) : w.k === 'someReports' ? procsOf(d).every(function (p) { return w.procs.indexOf(p) >= 0; }) : w.k === 'sameReports' ? !rival(d) : w.k === 'partsFewer' ? d.groups.reduce(function (n, g) { return n + (g.on ? nosOf(g).length : 0); }, 0) >= w.n : w.k === 'figFail' ? doc.items.every(function (i) { return i.fig; }) : w.k === 'noGeneral' ? !doc.items.some(function (i) { return i.on && i.kind === 'quant' && badLimit(i); }) : false;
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
      var back = shown !== null && keep(); shown = now; $('#impHints').innerHTML = ''; list.forEach(drawHint); if (back) back();   // the first time makeDoc() is at work, that is kept already
    }
    function drawHint(w) {
      // a list that could not be read is known by its place in the file, the items by the page number printed on the sheet
      var pages = w.page && !/^(revDiffers|docDiffers|firstAgain|hasSystem)$/.test(w.k) ? String(w.page).split(/,\s*/).map(function (x) { var f = /^(gap|drawn)Unread$/.test(w.k) && (doc.figs || []).filter(function (y) { return y.pi === +x - 1; })[0]; return { text: f ? f.page : /^(gap|drawn)Unread$/.test(w.k) && doc.at ? String(doc.at[+x - 1]) : x, page: f ? f.page : x.split(' ')[0] }; }) : [];
      var to = pages.length ? pages.map(function (x) { return spot(w, x.page); }) : [spot(w)], head = to.filter(Boolean)[0];
      function link(text, s) { return s ? el('button', { type: 'button', class: 'link', text: text, onclick: function () { go(s); } }) : el('span', { text: text }); }
      var kids = [link(t('impW_' + w.k), head)];
      if (pages.length) pages.forEach(function (x, k) { kids.push(k ? '、' : '（', link(x.text, to[k])); }); else if (w.page) kids.push('（' + w.page);
      if (w.page) kids.push('）');
      var more = w.s || (w.procs || []).map(A.procName).join('、'); if (more) kids.push('：' + more);
      $('#impHints').appendChild(el('div', { class: 'notice', 'data-k': w.k, 'data-box': 'hint' + w.k + (w.page || '') }, [el('span', {}, kids), el('button', { type: 'button', class: 'hintx', title: t('impHintDone'), 'aria-label': t('impHintDone'), text: '×', onclick: function () { w.done = true; drawHints(); } })]));
    }
    // two classes marked on the paper: chosen one by one, not with the rest
    function plainNo(i) { return !i.cls && i.flags.indexOf('cls-two') < 0; }
    var due = counted(d), noCls = due.filter(plainNo).length;
    b.appendChild(el('div', { class: 'imprep', 'data-box': 'todo' }, [el('span', { id: 'impMsg' }),
      noCls && !ro ? el('span', {}, [count('impSetCls', noCls) + ' ', el('button', { type: 'button', class: 'btn sm', 'data-cls': 'MA', text: 'MA', onclick: function () { setCls('MA'); } }), ' ', el('button', { type: 'button', class: 'btn sm', 'data-cls': 'MI', text: 'MI', onclick: function () { setCls('MI'); } })]) : null,
      el('label', {}, [el('input', { type: 'checkbox', id: 'impOnly', checked: !!d.only, onchange: function (e) { d.only = e.target.checked; if (d.only) d.view = ''; drawDoc(); } }), t('impOnlyCheck')])]));
    function setCls(c) { due.forEach(function (i) { if (plainNo(i)) i.cls = c; }); draw(); }   // as many as the line says
    var many = d.groups.length > 1;
    /* One line for each category with a tick for every report; its items are inside, closed until they are needed.
     * An item that differs from its category says so in its own line. */
    var cats = []; doc.items.forEach(function (i) { if (cats.indexOf(i.group) < 0) cats.push(i.group); });
    var parts = many ? d.groups.map(function (g) { return { g: g.name, text: g.name }; }) : [], rpts = PROCS.map(function (p) { return { p: p, text: A.procName(p) }; }), cols = parts.concat(rpts);
    d.open = d.open || {};
    function val(i, c) { return c.g ? i.applies.indexOf(c.g) >= 0 : !(i.skip || {})[c.p]; }
    function put(i, c, v) { if (c.g && v) others(d, i).forEach(function (x) { x.applies = x.applies.filter(function (y) { return y !== c.g; }); }); if (c.g && !v && val(i, c)) (i.was = i.was || {})[c.g] = true; if (c.g) i.applies = i.applies.filter(function (x) { return x !== c.g; }).concat(v ? [c.g] : []); else { i.skip = i.skip || {}; i.skip[c.p] = !v; } }
    function inCat(c) { return doc.items.filter(function (i) { return i.on && i.group === c; }); }
    function usual(mine, c) { return mine.filter(function (i) { return val(i, c); }).length * 2 >= mine.length; }   // what most of the category has
    function badLimit(i) { return i.kind === 'quant' && ((i.usl == null && i.lsl == null) || (i.usl != null && i.lsl != null && i.usl < i.lsl)); }
    function mark(cb, c) { cb.setAttribute(c.g ? 'data-part' : 'data-rpt', c.g || c.p); return cb; }
    function catTick(c, mine, col) {
      function holder(i) { return col.g && others(d, i).filter(function (x) { return x.on && val(x, col); })[0]; }   // the one that has the part already
      function give(i, v) {
        if (!v || !col.g) return put(i, col, v); if (val(i, col)) return;
        var h = holder(i) || (had(i, col.g) ? null : others(d, i).filter(function (x) { return x.on && had(x, col.g); })[0]); if (!h) return put(i, col, true);
        put(h, col, true); if (!i.of) PROCS.forEach(function (p) { if (!(i.skip || {})[p]) h.skip[p] = false; });   // a copy was made for one report: with the category it goes to those of the original too
      }
      var n = mine.filter(function (i) { return val(i, col) || holder(i); }).length, cb = mark(el('input', { type: 'checkbox', checked: n > 0 && n === mine.length, disabled: ro || !mine.length, 'data-cat': c, 'aria-label': c + ' ' + col.text,
        onchange: function (e) { mine.forEach(function (i) { give(i, e.target.checked); }); draw(); } }), col);
      cb.indeterminate = n > 0 && n < mine.length;
      return cb;
    }
    function catBox(c) {
      var mine = inCat(c), x = d.wo[c] || [], todo = mine.filter(function (i) { return due.indexOf(i) >= 0 && (!i.cls || badLimit(i)); }).length;
      var open = d.only ? doc.items.some(function (i) { return i.group === c && flagsOf(i).length; }) : !!d.open[c];
      return el('section', { class: 'cat', 'data-box': 'cat' + c }, [el('div', { class: 'cath' }, [
        el('button', { type: 'button', class: 'catn', 'data-open': c, 'aria-expanded': String(open), onclick: function () { d.open[c] = !open; d.only = false; drawDoc(); } }, [el('span', { class: 'arr', text: open ? '▼' : '▶' }), el('b', { text: c }), el('span', { class: 'muted', text: String(mine.length) }), todo && !ro ? el('span', { class: 'need todo', text: count('impLack', todo) }) : null])]
        .concat(rpts.map(function (r) { return el('label', {}, [catTick(c, mine, r)]); }), [el('span', {}, [el('button', { type: 'button', class: 'btn sm' + (x.length ? ' set' : ''), 'data-wo': c, 'aria-expanded': String(d.woOpen === c),
          text: x.length ? x.map(function (n) { return t('woN_' + n); }).join('、') + ' ' + t('impWoNot') : t('impWoAll'), onclick: function () { d.woOpen = d.woOpen === c ? null : c; drawDoc(); } })])])),
        d.woOpen === c ? el('div', { class: 'imprep catx' }, [el('span', { class: 'muted', text: t('impWoPick') })].concat(NATS.map(function (n) {
          var on = x.indexOf(n) >= 0;
          return el('button', { type: 'button', class: 'btn sm chip' + (on ? ' on' : ''), 'data-nat': n, 'aria-pressed': String(on), disabled: ro, text: t('woN_' + n),
            onclick: function () { d.wo[c] = NATS.filter(function (y) { return y === n ? !on : x.indexOf(y) >= 0; }); drawDoc(); } });
        }))) : null,
        open && many ? el('div', { class: 'imprep catx' }, [el('span', { class: 'muted', text: t('partNoShort') })].concat(parts.map(function (g) { return el('label', {}, [catTick(c, mine, g), g.text]); }))) : null,
        open ? el('div', { style: 'overflow-x:auto', 'data-push': 'cat' + c }, [itemTable(c)]) : null]);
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
      }).concat([el('button', { type: 'button', class: 'btn sm', 'data-same': '', text: t('impBack'), onclick: function () { var mine = inCat(i.group), u = cols.map(function (c) { return usual(mine, c); }); cols.forEach(function (c, k) { put(i, c, u[k]); }); d.edit = null; draw(); var e = document.querySelector('#imp tr[data-i="' + doc.items.indexOf(i) + '"] [data-edit]'); if (e) e.focus({ preventScroll: true }); } })]))]);
    }
    function shut() { if (d.saving || d.state === 'saved') { A.toast(t('impLocked')); return true; } }   // the picture window can be open since before the save
    function figCell(i) {
      function pick() {
        var f = el('input', { type: 'file', accept: 'image/*' });
        f.onchange = function () {
          if (!f.files[0] || shut()) return;
          var p = QcFigure.shrink(f.files[0]).then(function (data) { var h = QcSha256(data); figData[h] = data; i.fig = { h: h, at: [] }; draw(); }).catch(function () { A.toast(t('photoFail')); });
          making.push(p); p.then(function () { making.splice(making.indexOf(p), 1); });
        };
        f.click();
      }
      if (i.fig && figData[i.fig.h]) return el('td', { class: 'fig' }, [el('button', { type: 'button', class: 'btn sm figbtn', text: t('figView') + (i.fig.at.length ? ' ◎' : ''), onclick: function (e) {
        var back = keepFocus(e.currentTarget), at = shownDoc; sawPicture(i.page);
        QcFigure.show({ src: figData[i.fig.h], at: i.fig.at, title: [i.page, i.no, i.name].filter(Boolean).join(' '), view: A.view, close: t('impClose'), closed: function () { if (at === shownDoc) back(); }, hint: t(i.fig.at.length ? 'figMarked' : 'figWhole'),
          buttons: ro ? [] : [{ text: t('figChange'), id: 'figChange', click: pick }, { text: t('figRemove'), id: 'figRemove', click: function () { if (shut()) return; i.fig = null; draw(); } }] });
      } })]);
      return el('td', { class: 'fig' }, ro ? [] : [el('button', { type: 'button', class: 'btn sm figadd', title: t('figAdd'), 'aria-label': t('figAdd'), text: '＋', onclick: pick })]);
    }
    function itemTable(cat) {
    var tb = el('table', { class: 'impItems' });
    tb.appendChild(el('tr', {}, ['', 'impBalloon', 'item', 'impSpec', 'lsl', 'usl', 'unit', 'impGauge', 'cls', 'impSamp', 'impFig'].concat(['impApplies']).map(function (k) { return el('th', { class: 'c-' + (k || 'on'), text: k ? t(k) : '' }); })));
    doc.items.forEach(function (i) {
      var fl = flagsOf(i); if (i.group !== cat || (d.only && !fl.length)) return;
      var hint = fl.filter(function (f) { return f !== 'no-class'; }).map(function (f) { return t('impF_' + f); }).join('、');   // under the item: a column of its own was off the screen
      function num(k) { return el('td', {}, [i.kind === 'quant' ? lack(inp(i[k], function (v) { i[k] = v === '' || isNaN(+v) ? null : +v; draw(); }, 'num', '—'), due.indexOf(i) >= 0 && badLimit(i)) : '']); }
      tb.appendChild(el('tr', { 'data-i': doc.items.indexOf(i), class: (i.on ? '' : 'off ') + (fl.length ? 'chk' : '') }, [
        el('td', {}, [el('input', { type: 'checkbox', checked: i.on, disabled: ro, onchange: function (e) { i.on = e.target.checked; if (i.on && noReport(i)) { i.skip = {}; firstReports(d, i); } draw(); } })]),
        el('td', { class: 'txt', text: [i.page, i.no].filter(Boolean).join(' ') }), el('td', { class: 'w' }, [area(i.name, function (v) { i.name = v; }), i.spec ? el('div', { class: 'spec under', text: t('impSpec') + '：' + i.spec }) : null, hint ? el('div', { class: 'flag', text: hint }) : null]), el('td', { class: 'txt spec c-impSpec', text: i.spec }),
        num('lsl'), num('usl'), el('td', {}, [inp(i.unit, function (v) { var k = i.kind; i.unit = v; i.kind = v ? 'quant' : i.usl != null || i.lsl != null ? 'quant' : 'qual'; if (k !== i.kind && i.kind === 'quant') { i.usl = i.lsl = i.nominal = null; } draw(); }, 'txt u')]), el('td', {}, [lack(area(i.method, function (v) { i.method = v; draw(); }), i.on && !i.method)]),
        el('td', {}, [(function () { var s = el('select', { disabled: ro, onchange: function (e) { i.cls = e.target.value; draw(); } }, ['', 'CR', 'MA', 'MI'].map(function (c) { return el('option', { value: c, text: c, selected: i.cls === c }); })); return lack(s, due.indexOf(i) >= 0 && !i.cls); })()]),
        el('td', { class: 'txt spec', text: i.samp }), figCell(i), scopeCell(i)]));
      if (d.edit === i && i.on && !ro) tb.appendChild(scopeRow(i));
    });
    return tb;
    }
    /* The same items by report: the report itself (form.js), as it will stand when somebody fills it in. What the plant decides
     * is the measured items (＋ at the heading, － at the item) and what is listed below the form. The printed checks are the
     * same for every part: nothing to set there, the text of the document is only shown under the check it belongs to. */
    function limits(i) {
      if (i.kind !== 'quant') return 'OK／NG';
      var u = i.unit ? ' ' + i.unit : '';
      return i.lsl == null && i.usl == null ? '—' : i.lsl == null ? '≤ ' + i.usl + u : i.usl == null ? '≥ ' + i.lsl + u : i.lsl + ' ~ ' + i.usl + u;
    }
    function redo(css) {   // draw again and go on where the user was: same button, same place in the list
      var pop = /^\[data-pick/.test(css || '') && document.querySelector('#impPlan > .pop'), at = pop && { left: pop.style.left, top: pop.style.top }; draw();
      if (at) overForm(at);   // the table above may have got or lost a row: the list stays under the mouse
      var e = css && (document.querySelector('#impPlan ' + css) || (document.activeElement === document.body && document.querySelector('#impView [aria-pressed="true"]'))); if (e) e.focus({ preventScroll: true });   // an item of a printed check has no － to go to
      var l = /^\.ppick/.test(css || '') && document.querySelector('#impPlan .ppick'); if (l) l.scrollIntoView({ block: 'nearest' });   // just opened: all of it is to be seen
    }
    function formView(p) {
      var fields = QcTemplates.places(p), used = doc.items.filter(function (i) { return live(d, i) && !(i.skip || {})[p]; }), left = doc.items.filter(function (i) { return used.indexOf(i) < 0 && !stoodFor(d, i); }), rest = left.filter(function (i) { return !ofPartOff(d, i); });   // 全部帶入 does not give one part the items of another
      var nameOf = {}; fields.forEach(function (f) { nameOf[f.k] = A.pick(f.l); });
      function idx(i) { return doc.items.indexOf(i); }
      function partsOf(i) { return many && i.applies.length < d.groups.length ? i.applies.join('、') : ''; }   // said wherever the item stands
      function about(i, open) {   // number, text and limits: the same three columns in every list
        var some = partsOf(i);
        return [el('span', { class: 'pn', text: [i.page, i.no].filter(Boolean).join(' ') }), el('span', { class: 'pt' }, [open ? edit(i, i.name) : i.name, some ? el('span', { class: 'muted', text: '　' + some }) : null]), el('span', { class: 'pl', text: limits(i) })];
      }
      function line(i, f) {
        return el('div', { class: 'pi', 'data-item': idx(i) }, [ro ? el('span') : minus(i, f.k)]
          .concat(about(i, true), [el('span', { class: 'pw', text: moved(i, p) ? t('impMoved') : '' })]));
      }
      function pickList(f) {
        var all = doc.items.filter(function (i) { return !stoodFor(d, i); }), fit = all.filter(function (i) { return !f.kind || i.kind === f.kind; }), rest = all.length - fit.length, group = null, rows = [];
        fit.forEach(function (i) {
          var here = used.indexOf(i) >= 0, k = here ? placeIn(i, p) : '', n = idx(i);
          if (i.group !== group) { group = i.group; rows.push(el('div', { class: 'pg', text: group })); }
          rows.push(el('label', { class: 'pi', 'data-find': [i.no, i.name, i.group].join(' ').toLowerCase() }, [el('input', { type: 'checkbox', 'data-pick': n, checked: here && k === f.k, onchange: function (e) {
            var x = e.target.checked ? putAt(d, i, p, f.k) : takeOut(d, i, p);
            redo('[data-pick="' + idx(x) + '"]');
          } })].concat(about(i), [el('span', { class: 'pw', text: !here ? t('impLeftOut') : k === f.k ? '' : nameOf[k] })])));
        });
        var list = el('div', { class: 'plist', 'data-push': 'list' + f.k }, rows), find = el('input', { type: 'search', class: 'txt', placeholder: t('impFind'), 'aria-label': t('impFind'), value: d.find || '', oninput: function (e) { d.find = e.target.value; seek(); } });
        function seek() { var s = String(d.find || '').trim().toLowerCase(); Array.prototype.forEach.call(list.children, function (x) { x.hidden = !!s && (x.getAttribute('data-find') || '').indexOf(s) < 0; }); }
        seek();
        function shut() { d.pick = d.find = ''; redo('[data-add="' + f.k + '"]'); }
        return el('div', { class: 'ppick' + (f.k === 'more' ? '' : ' pop') }, [el('div', { class: 'imprep' }, [find, el('span', { class: 'muted', text: t('impPickHint') }), el('button', { type: 'button', class: 'btn sm', 'data-close': '', text: t('impClose'), onclick: shut })]), list,
          f.kind === 'quant' && rest ? el('div', { class: 'muted', text: count('impNeedNum', rest) }) : null]);
      }
      function asked(ref) {   // everything the document wants of one printed check, to read
        var mine = used.filter(function (i) { return placeIn(i, p) === ref; });
        return el('div', { class: 'ppick pop' }, [el('div', { class: 'imprep' }, [el('b', { text: nameOf[ref] + ' ≡' + mine.length }), el('button', { type: 'button', class: 'btn sm', 'data-close': '', text: t('impClose'), onclick: function () { d.pick = ''; redo('[data-all-of="' + ref + '"]'); } })]),
          el('div', { class: 'plist', 'data-push': 'list=' + ref }, mine.map(function (i) { return el('div', { class: 'pi' }, [el('span')].concat(about(i, true))); }))]);
      }
      function lacks(i) { return !ro && (!i.cls || badLimit(i)); }
      function wanting(i) { return [i.cls ? '' : t(i.flags.indexOf('cls-two') >= 0 ? 'impF_cls-two' : 'impF_no-class'), badLimit(i) ? t('impLackLimit') : ''].filter(Boolean).join('、'); }
      function plus(k) { var on = d.pick === k; return el('button', { type: 'button', class: 'pm', 'data-add': k, title: t('impPutIn'), 'aria-label': t('impPutIn') + ' ' + nameOf[k], 'aria-expanded': String(on), text: '＋', onclick: function () { d.pick = on ? '' : k; d.find = ''; redo(on ? '[data-add="' + k + '"]' : '.ppick input'); } }); }
      function minus(i, k) { return el('button', { type: 'button', class: 'pm', 'data-out': idx(i), title: t('impTakeOut'), 'aria-label': t('impTakeOut') + ' ' + i.name, text: '－', onclick: function () { takeOut(d, i, p); redo('[data-add="' + k + '"]'); } }); }
      function edit(i, text, lim) { return el('button', { type: 'button', class: 'it' + (lacks(i) ? ' need' : ''), 'data-item': idx(i), 'data-at': placeIn(i, p), title: lacks(i) ? wanting(i) : t('impOpenItem'), onclick: function () { go({ item: i }); } }, [text, lim ? el('span', { class: 'lim' }, lim.replace(/~/g, '~\n').replace(/±/g, '\n±').split('\n').filter(Boolean).map(function (x) { return el('span', { text: x }); })) : null]); }
      function sheet() {
        var rep = { process: p, items: [], quant: {} }, from = {}, F = QcForm, pick = A.pick;
        used.forEach(function (i, k) { var it = stored(i, k, p); it.place = placeIn(i, p); from[it.seq] = i; rep.items.push(it); if (it.kind === 'quant') rep.quant[it.seq] = { values: new Array(QcTemplates.readings(p, it)) }; });
        function boxes(list) { return list.map(function (x) { return '□' + x; }).join('  '); }
        function printed(c) {   // what stands in a cell on paper before anybody writes in it
          var opts = c.kind === 'enum' ? c.opts : c.kind === 'field' && c.f.t === 'enum' ? c.f.opts : '';
          if (opts) return boxes(QcTemplates.OPTS[opts].map(pick));
          if (c.na && rep.items.length && !F.linkedItems(rep, c.path.slice(7)).length) return t('na');   // as report.js sets it: the standard does not have this check
          return c.kind === 'okng' ? boxes([t('ok'), t('ng')]) : c.kind === 'yesno' ? boxes([t('yes'), t('no')]) : c.kind === 'have' ? boxes([t('have'), t('none')]) : c.key === 'std' ? QcTemplates.sampStd(p) : '';
        }
        function flat(s) { return String(s || '').replace(/[\s:：]/g, '').replace(/汙/g, '污'); }
        /* The text of the document under its check, unless it only repeats the name that is printed there. A sentence that
         * stands there for each part is said once. A cell holds about five lines: with more than that the first ones are
         * shown, and ≡ opens all of them (the same mark as on the page where the report is filled in). It is yellow when one
         * that is not shown lacks something. */
        function wants(c) {
          var all = F.linkedItems(rep, c.of), said = [], shown = [], room = 48, more = [];
          all.forEach(function (it) {
            var i = from[it.seq], same = said.filter(function (x) { return flat(x.name) === flat(it.name); })[0];
            if (!same) said.push({ i: i, name: it.name, n: flat(QcTemplates.plainName(it)), of: i.applies }); else { same.of = same.of.concat(i.applies); if (!lacks(same.i)) same.i = i; }
          });
          said = said.filter(function (x) {
            x.part = many ? d.groups.filter(function (g) { return x.of.indexOf(g.name) >= 0; }).map(function (g) { return g.name; }) : [];
            if (x.part.length === d.groups.length) x.part = [];
            return lacks(x.i) || x.part.length || !/[^\d.、．]/.test(x.n) || (flat(c.l.tw).indexOf(x.n) < 0 && flat(c.l.cn).indexOf(x.n) < 0);
          });
          said.forEach(function (x) {
            var s = x.name + (x.part.length ? '（' + x.part.join('、') + '）' : '');
            room -= s.replace(/[\u2e80-\uffff]/g, '**').length / 2; if (room >= 0) shown.push(edit(x.i, s)); else more.push(x.i);
          });
          return (more.length ? [seeAll(c.of, all.length, more.filter(lacks)[0])] : []).concat(shown);
        }
        function seeAll(ref, n, bad) { var on = d.pick === '=' + ref; return el('button', { type: 'button', class: 'pm all' + (bad ? ' need' : ''), 'data-all-of': ref, title: bad ? wanting(bad) : t('seeStd'), 'aria-label': t('seeStd') + ' ' + nameOf[ref], 'aria-expanded': String(on), text: '≡' + n, onclick: function () { d.pick = on ? '' : '=' + ref; redo(on ? '[data-all-of="' + ref + '"]' : '.ppick [data-close]'); } }); }
        function entry(it, text, c, lim) {   // an item with its buttons
          var i = from[it.seq], note = [partsOf(i), moved(i, p) ? t('impMoved') : ''].filter(Boolean).join('　');
          return el('div', { class: 'ent' }, [el('span', {}, [edit(i, text, lim), note ? el('span', { class: 'muted', text: ' ' + note }) : null]), c.add && !ro ? plus(c.add) : null, ro ? null : minus(i, placeIn(i, p))]);
        }
        function limit(it) { return badLimit(from[it.seq]) ? '—' : F.tolerance(it); }
        function cellOf(c) {
          var it = c.it, label = c.l ? pick(c.l) : c.num ? String(c.num) : '', kids = [label], cls = 'f-' + c.t + (c.bar ? ' f-bar' : '');
          if (c.t === 'spec') kids = c.bare ? [edit(from[it.seq], '', limit(it))] : [entry(it, (c.slot ? pick(c.slot) + '  ' : '') + F.itemName(it) + '  ', c, limit(it))];
          else if (c.t === 'name') kids = [entry(it, F.itemName(it), c)];
          else if (c.t === 'qual') kids = [boxes([t('ok'), t('ng')])];
          else if (c.t === 'val') kids = [c.cells.map(printed).filter(Boolean).join('  ')];
          else if (c.add && !ro) kids = [el('div', { class: 'ent' }, [el('span', { text: label }), plus(c.add)])];
          else if (c.t === 'lab') kids = [label].concat(wants(c));
          return el('td', { class: cls, colspan: c.w, rowspan: c.h > 1 ? c.h : null }, kids);
        }
        return el('table', { id: 'impForm' }, [el('colgroup', {}, Array.apply(null, Array(F.cols())).map(function () { return el('col'); }))].concat(F.rows(rep).filter(function (r) { return !r.some(function (c) { return c.exportOnly; }); }).map(function (r) { return el('tr', {}, r.map(cellOf)); })));
      }
      function row(f) {
        var mine = used.filter(function (i) { return placeIn(i, p) === f.k; }), on = d.pick === f.k && !ro;
        return el('div', { class: 'pf', 'data-field': f.k }, [el('div', { class: 'ph' }, [el('b', { text: nameOf[f.k] }), el('span', { class: 'muted', text: t('impMoreNote') })]),
          el('div', { class: 'pb' }, mine.map(function (i) { return line(i, f); })),
          ro ? el('span') : plus(f.k),
          on ? pickList(f) : null]);
      }
      function allIn() { return el('button', { type: 'button', class: 'btn sm', 'data-all': '', text: t('impAllIn'), onclick: function () { [true, false].forEach(function (own) { rest.forEach(function (i) { if (hadPart(d, i) === own) putAt(d, i, p); }); }); redo(); } }); }
      var over = !ro && fields.filter(function (f) { return f.k === d.pick && f.k !== 'more'; })[0], ask = /^=/.test(d.pick || '') && d.pick.slice(1);
      var plan = el('div', { id: 'impPlan', 'data-proc': p }, [used.length ? null : el('div', { class: 'imprep none' }, [el('b', { text: t('impNoneIn') + (ro ? '' : t('impNoneDo')) }), ro || !rest.length ? null : allIn()]), el('div', { class: 'imprep hint' }, [ro ? null : el('span', { text: t('impFormDo') }), el('span', { text: t('impFormHint') }),
        ro || !doc.items.some(function (i) { return moved(i, p); }) ? null : el('button', { type: 'button', class: 'btn sm', 'data-reset': '', text: t('impResetPlace'), onclick: function () { doc.items.forEach(function (i) { if (i.place) delete i.place[p]; }); redo(); } })])]
        .concat([el('div', { class: 'wide', 'data-push': 'form' }, [sheet()])], over ? [pickList(over)] : ask && used.some(function (i) { return placeIn(i, p) === ask; }) ? [asked(ask)] : [], fields.filter(function (f) { return f.k === 'more'; }).map(row), left.length ? [el('div', { class: 'pf', 'data-field': 'out' }, [el('div', { class: 'ph' }, [el('b', { text: t('impLeftOut') }), ro || !rest.length || !used.length ? null : allIn()]),
          el('div', { class: 'pb' }, left.map(function (i) {
            return el('div', { class: 'pi', 'data-item': idx(i) }, [ro ? el('span') : el('button', { type: 'button', class: 'pm', 'data-in': idx(i), title: t('impPutIn'), 'aria-label': t('impPutIn') + ' ' + i.name, text: '＋', onclick: function () { var x = putAt(d, i, p); redo('[data-out="' + idx(x) + '"]'); } })].concat(about(i), [el('span', { class: 'pw', text: nameOf[placeIn(i, p)] })]));
          })), el('span')])] : []));
      // everything moves after a click: the second half of a double click would hit another item
      plan.addEventListener('click', function (e) { if (e.detail > 1) { e.stopPropagation(); e.preventDefault(); } }, true);
      return plan;
    }
    function viewBtn(v, text) { return el('button', { type: 'button', class: 'btn', 'data-view': v, 'aria-pressed': String(d.view === v), text: text, onclick: function () { view(v); } }); }
    if (cats.length) b.appendChild(el('div', { id: 'impView', class: 'imprep', role: 'group' }, [el('span', { class: 'muted', text: t('impByForm') })].concat(rpts.map(function (r) { return viewBtn(r.p, r.text); }), [viewBtn('', t('impByCat'))])));
    function view(v) { d.view = v; d.only = false; d.pick = d.find = ''; draw(); var e = document.querySelector('#impView [data-view="' + v + '"]'); if (e) e.focus({ preventScroll: true }); }
    if (cats.length && d.view) { b.appendChild(formView(d.view)); }
    else if (cats.length) b.appendChild(el('div', { id: 'impCats', 'data-push': 'cats' }, [el('div', { class: 'cath hd' }, [el('span', { text: t('category') })].concat(rpts.map(function (r) { return el('span', { text: r.text }); }), [el('span', { text: t('impWo') })]))]
      .concat(cats.map(catBox), d.groups.filter(function (g) { return g.on; }).map(function (g) {   // what each part brings into each report
        return el('div', { class: 'cath sum', 'data-sum': g.name }, [el('span', { text: [t('impTotal'), many ? g.name : ''].filter(Boolean).join('　') })].concat(rpts.map(function (r) { return el('b', { 'data-rpt': r.p, text: String(countFor(d, g, r.p).n) }); }), [el('span', {})]));
      }))));
    if (doc.notes.length) {
      doc.notes.forEach(function (n, k) { if (n.at === undefined) n.at = k; });
      b.appendChild(el('details', { open: !!d.notesOpen, 'data-box': 'notes' }, [el('summary', { text: t('impNotes') + ' (' + doc.notes.length + ')', onclick: function (e) { d.notesOpen = !e.target.parentNode.open; } })].concat(doc.notes.map(function (n) {
        return el('div', { class: 'note' }, [el('span', { class: 'muted', text: n.page + ' ' }), n.s, n.unread ? el('span', { class: 'flag', text: ' ' + t('impUnread') }) : null,
          ro ? null : el('button', { type: 'button', class: 'btn sm', 'data-note': n.at, text: t('impAdd'), onclick: function () { doc.notes = doc.notes.filter(function (x) { return x !== n; }); var f = (doc.figs || []).filter(function (x) { return x.page === n.page; })[0], h = f && (d.figOf || {})[f.pi]; doc.items.push({ on: true, no: '', page: n.page, fig: h ? { h: h, at: [] } : null, group: '圖面註記', name: n.s, spec: n.s, unit: '', cls: '', method: '', kind: 'qual', samp: '', flags: ['no-class', 'no-method'], applies: d.groups.map(function (g) { return g.name; }), skip: (function () { var s = {}, live = procsOf(d); PROCS.forEach(function (p) { if (live.indexOf(p) < 0) s[p] = true; }); return s; })() }); draw(); } })]);
      }))));
    }
    status(); if (cats.length && d.view) overForm({});   // it measures: last, when everything is there
  }
  /* The list of a table lies over the form, under the ＋ that opened it: nothing on the form moves. */
  function overForm(keep) {
    var pop = document.querySelector('#impPlan > .pop'), b = pop && document.querySelector('#impForm [aria-expanded="true"]'); if (!pop) return;
    if (!b) { cur.pick = ''; pop.remove(); return; }   // all of it fits in the cell now, there is no ≡ to stand under
    var plan = pop.parentNode, r = plan.getBoundingClientRect(), q = b.getBoundingClientRect(); plan.style.minHeight = '';
    pop.style.left = keep.left || Math.max(0, Math.min(q.left - r.left - 24, plan.clientWidth - pop.offsetWidth)) + 'px'; pop.style.top = keep.top || (q.bottom - r.top + 6) + 'px';
    plan.style.minHeight = (pop.offsetTop + pop.offsetHeight + 12) + 'px';   // the frame of the QMS page is as tall as this page
  }
  window.addEventListener('resize', function () { overForm({}); });
  document.addEventListener('keydown', function (e) { var x = e.key === 'Escape' && document.querySelector('#imp:not([hidden]) #impPlan [data-close]'); if (x) x.click(); });
  /* A click beside the list shuts it. Not one that began in the list (a text is marked there and let go outside), and not one on a control. */
  var began = null, CONTROL = '.pop, button, input, select, textarea, label, a, summary, tr.pickable';
  document.addEventListener('mousedown', function (e) { began = e.target; }, true);
  document.addEventListener('click', function (e) { var x = document.querySelector('#imp:not([hidden]) #impPlan .pop [data-close]'); if (x && !e.target.closest(CONTROL) && !(began && began.closest && began.closest(CONTROL))) x.click(); });
  var jumped = false;   // go() put something else under the mouse: the rest of a double click must not hit it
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
      dlg.addEventListener('mousedown', function (e) { if (e.detail <= 1) jumped = false; keys = false; pressed = e.button === 0; choice = pressed ? e.target.closest('#impDoc select') : null; }, true);
      dlg.addEventListener('keydown', function (e) { keys = true; if (e.repeat && e.key === 'Enter' && e.target.tagName === 'BUTTON') e.preventDefault(); }, true);   // Enter held down presses once
      dlg.addEventListener('input', function (e) { if (/^(text|textarea)$/.test(e.target.type) && e.target.closest('#impDoc')) typing = e.target; }, true);
      dlg.addEventListener('change', function (e) {
        var x = e.target; typing = null;
        if (keys && x.closest('#impDoc select')) { pressed = false; choice = x; return; }   // the next key goes on from here. The list of plants is never made anew, it needs no care
        if (/^(checkbox|file)$/.test(x.type) || (pressed && x.tagName !== 'SELECT')) return;
        pressed = true; setTimeout(settle, 0);
      }, true);
      dlg.addEventListener('focusout', function (e) { var x = e.target; if (!x || (x !== choice && x !== typing)) return; if (x === typing) typing = null; else choice = null; if (!pressed) setTimeout(settle, 0); });
      /* A click on marked text takes the mark away. The browser does that after the click: by then the text is drawn anew, and marked again. */
      var onMark = null;
      dlg.addEventListener('mousedown', function (e) {
        var s = window.getSelection(); onMark = null;
        if (e.button || e.detail !== 1 || e.shiftKey || !s.rangeCount || s.isCollapsed || e.target.closest('input, textarea, select, button, summary')) return;
        if (Array.prototype.some.call(s.getRangeAt(0).getClientRects(), function (r) { return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; })) onMark = [e.clientX, e.clientY];
      }, true);
      dlg.addEventListener('mouseup', function (e) { if (onMark && Math.abs(e.clientX - onMark[0]) < 4 && Math.abs(e.clientY - onMark[1]) < 4) window.getSelection().removeAllRanges(); onMark = null; }, true);
      ['mousedown', 'click'].forEach(function (k) { dlg.addEventListener(k, function (e) { if (jumped && e.detail > 1) { e.preventDefault(); e.stopPropagation(); } }, true); });
    }
    // opened again: what is finished goes. A change of language only draws anew, a file that failed is still there to be read again
    if (dlg.hidden && docs.length && docs.every(function (d) { return d.state === 'saved' || d.state === 'skip' || d.state === 'refused' || d.state === 'fail'; })) { docs = []; cur = null; }
    var S = A.sites && A.sites();   // files still open keep the plant they were read for
    if (!S) site = ''; else if (!S.pick || (dlg.hidden && !docs.length) || S.list.indexOf(site) < 0) site = S.own;   // not hidden: only the language changed
    if (!busy || !docs.length) want = site;
    dlg.querySelector('h2').textContent = t('loadStd'); $('.pick').textContent = t('impPick'); $('#impSave').textContent = t('impSaveAll'); $('#impClose').textContent = t('impClose');
    show(true); draw();
  }
  /* A saved version was deleted: its file is no longer "saved" here, so it can be picked again. */
  function forget(r) { docs = docs.filter(function (d) { return d.state !== 'saved' || d.saved.indexOf([d.site, r.partno, r.process, '#' + r.ver].filter(Boolean).join(' ')) < 0; }); if (docs.indexOf(cur) < 0) cur = docs.filter(function (d) { return d.doc; })[0] || null; }
  /* takes the place of the report, so there is one scroll bar */
  function show(on) { document.getElementById('imp').hidden = !on; document.body.classList.toggle('importing', on); if (A.onToggle) A.onToggle(); }
  root.QcStdImport = { open: open, forget: forget, state: function () { return { docs: docs, busy: busy, cur: cur }; }, rowsOf: rowsOf, problems: problems, countFor: countFor };
})(window);

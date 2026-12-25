/* The picture of an inspection item (附圖): the drawing of its SIP page, with a ring where its balloon is.
 *
 * A standard item carries { h, at }: h = SHA-256 of the picture (a JPEG data URL), at = [[x, y], ...] places 0..1 in it.
 * The pictures are kept apart from the standards (qms_sf_figures, one row per picture), because every item of a page
 * shows the same picture and every part number and report of a SIP too. They are fetched when somebody opens one.
 *
 *   QcFigure.show({ src, at, title, view, close, buttons, closed })   closed(): after the window is shut; src: data URL or a promise of one; view(): { top, height } inside a long frame
 *   QcFigure.shrink(file) -> promise of a JPEG data URL (a picture the user picked)
 *   QcFigure.cached(load) -> load(h) that asks only once per picture
 */
(function (root) {
  'use strict';
  var CSS = '#figDlg{border:1px solid #cbd5e1;border-radius:8px;padding:12px;max-width:96vw}' +
    '#figDlg h3{margin:0 0 8px;font-size:15px;font-weight:600;display:flex;gap:8px;align-items:center}#figDlg h3 span{flex:1}' +
    '#figDlg .figbox{max-width:92vw;max-height:74vh;overflow:auto;background:#fff}' +
    '#figDlg .figwrap{position:relative;display:inline-block;line-height:0;cursor:zoom-in}#figDlg .figwrap.zoom{cursor:zoom-out}' +
    '#figDlg img{display:block;max-width:min(90vw,1100px);max-height:none}#figDlg .zoom img{max-width:none}' +
    '#figDlg .figmark{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border:3px solid #dc2626;border-radius:50%;box-shadow:0 0 0 2px rgba(255,255,255,.85);pointer-events:none}' +
    '#figDlg p{margin:8px 0 0;display:flex;gap:8px;justify-content:flex-end;align-items:center}#figDlg .figmsg{flex:1;color:#64748b;font-size:13px}' +
    '#figDlg button{padding:5px 12px;border:1px solid #cbd5e1;border-radius:4px;background:#fff;cursor:pointer;font:inherit}';
  function make() {
    var dlg = document.getElementById('figDlg'); if (dlg) return dlg;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    dlg = document.createElement('dialog'); dlg.id = 'figDlg';
    dlg.innerHTML = '<h3><span></span></h3><div class="figbox"><div class="figwrap"><img alt=""></div></div><p><span class="figmsg"></span></p>';
    document.body.appendChild(dlg);
    // the whole drawing first, so every ring is in sight; a click shows it full size, at the first ring
    dlg.querySelector('.figwrap').onclick = function () {
      var box = dlg.querySelector('.figbox'), m = this.querySelector('.figmark'); this.classList.toggle('zoom'); fit(dlg);
      if (this.classList.contains('zoom') && m) { box.scrollTop = m.offsetTop - box.clientHeight / 2; box.scrollLeft = m.offsetLeft - box.clientWidth / 2; }
    };
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });   // a click beside the picture closes it
    return dlg;
  }
  function fit(dlg) {
    var box = dlg.querySelector('.figbox'), zoom = dlg.querySelector('.figwrap').classList.contains('zoom');
    dlg.querySelector('img').style.maxHeight = zoom ? 'none' : ((parseFloat(box.style.maxHeight) || window.innerHeight * 0.74) - 2) + 'px';
  }
  function show(o) {
    var dlg = make(), wrap = dlg.querySelector('.figwrap'), img = dlg.querySelector('img'), foot = dlg.querySelector('p'), msg = dlg.querySelector('.figmsg');
    dlg.querySelector('h3 span').textContent = o.title || '';
    wrap.classList.remove('zoom'); wrap.querySelectorAll('.figmark').forEach(function (n) { n.remove(); });
    foot.querySelectorAll('button').forEach(function (n) { n.remove(); });
    (o.buttons || []).concat([{ text: o.close || 'OK', click: function () {} }]).forEach(function (b) {
      var n = document.createElement('button'); n.type = 'button'; n.textContent = b.text; if (b.id) n.id = b.id;
      n.onclick = function () { dlg.close(); b.click(); }; foot.appendChild(n);
    });
    function place() {
      if (!o.view) return; var v = o.view(); if (!v) return;
      dlg.style.position = 'absolute'; dlg.style.top = (v.top + Math.max(8, (v.height - dlg.offsetHeight) / 2)) + 'px'; dlg.style.bottom = 'auto'; dlg.style.margin = '0 auto';
      dlg.querySelector('.figbox').style.maxHeight = Math.max(160, v.height - 120) + 'px'; fit(dlg);
    }
    img.removeAttribute('src'); msg.textContent = o.wait || '…'; dlg.setAttribute('data-state', 'wait');
    dlg.onclose = function () { if (dlg.contains(document.activeElement)) document.activeElement.blur(); if (o.closed) o.closed(); };   // the focus goes back by itself only when the button that opened this is still there
    if (!dlg.open) dlg.showModal(); fit(dlg); place();
    Promise.resolve(o.src).then(function (src) {
      if (!src) throw new Error('no picture');
      img.onload = function () { place(); dlg.setAttribute('data-state', 'ok'); };
      img.src = src; msg.textContent = o.hint || '';
      (o.at || []).forEach(function (p) { var m = document.createElement('span'); m.className = 'figmark'; m.style.left = (p[0] * 100) + '%'; m.style.top = (p[1] * 100) + '%'; wrap.appendChild(m); });
    }).catch(function (e) { console.error(e); msg.textContent = o.fail || 'x'; dlg.setAttribute('data-state', 'fail'); });
  }
  /* A picture the user picked, small enough for a database row. */
  function shrink(file, max) {
    return new Promise(function (done, fail) {
      var u = URL.createObjectURL(file), im = new Image();
      im.onerror = function () { URL.revokeObjectURL(u); fail(new Error('image')); };
      im.onload = function () {
        var k = Math.min(1, (max || 1600) / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.naturalWidth * k)); c.height = Math.max(1, Math.round(im.naturalHeight * k));
        var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u); done(c.toDataURL('image/jpeg', 0.72));
      };
      im.src = u;
    });
  }
  function cached(load) {
    var have = {};
    return function (h) { return have[h] || (have[h] = Promise.resolve(load(h)).then(function (d) { if (!d) { delete have[h]; throw new Error('no picture ' + h); } return d; }, function (e) { delete have[h]; throw e; })); };
  }
  root.QcFigure = { show: show, shrink: shrink, cached: cached };
})(window);

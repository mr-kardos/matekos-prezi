// Formatting marks (the eye button): green signs drawn ABOVE the text in their own layer – they never take
// space in the document, cannot be clicked and are never printed or exported.
const SKIP = '.math,.lm,.pg-sp,.pg-spb,.ibar,.isize,.ih,.mpending,.pagebreak,.tab';
const CM = 96 / 2.54;
const cm = px => (Math.round(px / CM * 100) / 100).toString().replace('.', ',');

let cellFilter = null;                  // td -> is it in the column the cursor is in
export function setCellFilter(fn) { cellFilter = fn; }
export function drawMarks(layer, editorDom, stackEl, scale, styles = null, famLabel = f => f, blank = false) {
  const sr = stackEl.getBoundingClientRect();
  const X = v => (v - sr.left) / scale, Y = v => (v - sr.top) / scale;
  const out = [];
  // the marks grow with the text they belong to (fs: the text's font size in px)
  const put = (cls, x, y, txt, extra = '', fs = 0) => out.push(`<span class="mk-${cls}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;${fs ? `font-size:${(fs * ({sp: 1.15, nb: 1.15, par: 1, br: 1, tab: .85}[cls] || 1)).toFixed(1)}px;` : ''}${extra}">${txt}</span>`);
  const fsOf = el => parseFloat(getComputedStyle(el).fontSize) || 16;
  const range = document.createRange();
  // spaces
  const tw = document.createTreeWalker(editorDom, NodeFilter.SHOW_TEXT, { acceptNode: t => t.parentElement && t.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  while (tw.nextNode()) {
    const n = tw.currentNode, d = n.data; let nfs = 0;
    for (let i = 0; i < d.length; i++) {
      const c = d[i];
      if (c !== ' ' && c !== '\u00a0') continue;
      range.setStart(n, i); range.setEnd(n, i + 1);
      const r = range.getBoundingClientRect(); if (!r.width && !r.height) continue;
      put(c === ' ' ? 'sp' : 'nb', X(r.left + r.width / 2), Y(r.top + r.height / 2), c === ' ' ? '·' : '°', '', nfs ||= fsOf(n.parentElement));
    }
  }
  // tabs: "tab" and where they end (cm from the left margin)
  const col = editorDom.getBoundingClientRect();
  for (const t of editorDom.querySelectorAll('span.tab')) {
    const r = t.getBoundingClientRect(), h = parseFloat(getComputedStyle(t.parentElement).fontSize) || 16;
    const end = t.dataset.stop ? String(+t.dataset.stop).replace('.', ',') : cm((r.right - col.left) / scale);
    put('tab', X(r.left), Y(r.bottom) - h * 0.45, `<s>tab</s><b>${end}</b>`, `width:${Math.max(18, r.width / scale)}px;`, h);
  }
  // table cells with hidden borders: dashed lines
  for (const c of editorDom.querySelectorAll('td,th')) {
    if (c.closest('.pg-row')) continue;
    const cs = getComputedStyle(c), r = c.getBoundingClientRect();
    const hid = side => cs['border' + side + 'Style'] === 'hidden' || cs['border' + side + 'Style'] === 'none' || !parseFloat(cs['border' + side + 'Width']);
    const x0 = X(r.left), y0 = Y(r.top), w = r.width / scale, h = r.height / scale;
    if (hid('Top')) out.push(`<span class="mk-cb h" style="left:${x0}px;top:${y0}px;width:${w}px"></span>`);
    if (hid('Bottom')) out.push(`<span class="mk-cb h" style="left:${x0}px;top:${y0 + h}px;width:${w}px"></span>`);
    if (hid('Left')) out.push(`<span class="mk-cb v" style="left:${x0}px;top:${y0}px;height:${h}px"></span>`);
    if (hid('Right')) out.push(`<span class="mk-cb v" style="left:${x0 + w}px;top:${y0}px;height:${h}px"></span>`);
  }
  // line breaks (Shift+Enter) and paragraph ends (Enter)
  for (const br of editorDom.querySelectorAll('br:not(.ProseMirror-trailingBreak)')) {
    if (br.closest(SKIP)) continue;
    const blk = br.parentElement;                       // the only thing in an empty paragraph: just its filler, no line break
    if (blk && !blk.textContent.replace(/\u200b/g, '').length && !blk.querySelector('.math, img:not(.ProseMirror-separator)') && [...blk.querySelectorAll('br')].length === 1) continue;
    let r = null;
    const prev = br.previousSibling;
    if (prev && prev.nodeType === 3 && prev.data.length) { range.setStart(prev, prev.data.length - 1); range.setEnd(prev, prev.data.length); const q = range.getClientRects(); r = q[q.length - 1]; if (r) r = { left: r.right, top: r.top, height: r.height }; }
    if (!r) { const q = br.getClientRects()[0] || br.getBoundingClientRect(); r = { left: q.left, top: q.top, height: q.height || 16 }; }
    put('br', X(r.left) + 1, Y(r.top + r.height / 2), '↵', '', fsOf(br.parentElement));
  }
  for (const b of editorDom.querySelectorAll('p,h1,h2,h3')) {
    if (b.closest('.hf')) continue;
    if (b.classList.contains('lm-collapsed') || b.closest('li[data-ghost]') === b.parentElement && b === b.parentElement.firstElementChild && b.parentElement.hasAttribute('data-ghost') || b.getBoundingClientRect().height < 1) continue;   // hidden holder lines
    range.selectNodeContents(b);
    const rects = Array.from(range.getClientRects()).filter(q => q.width > 0 || q.height > 0);
    const last = rects[rects.length - 1], br = b.getBoundingClientRect(), cs = getComputedStyle(b);
    let x, y;
    // a formula at the end of the paragraph: the sign goes after it (its picture is not part of the text rects)
    let lastKid = b.lastChild;
    while (lastKid && ((lastKid.nodeType === 3 && !lastKid.data.length) || (lastKid.nodeType === 1 && (lastKid.matches('br.ProseMirror-trailingBreak, img.ProseMirror-separator, .math-caret'))))) lastKid = lastKid.previousSibling;
    const mathEnd = lastKid && lastKid.nodeType === 1 && (lastKid.matches('.math') ? lastKid : null);
    // the formula's own pieces (a formula that may break is one picture per line piece; MathJax draws some parts – e.g.
    // growing brackets – as pictures inside the picture, which are no ends): the rightmost piece of its last line
    const pieces = mathEnd ? [...mathEnd.querySelectorAll('mjx-container > svg')].map(s => s.getBoundingClientRect()).filter(q => q.width) : [];
    // (pieces of one line have different heights – an exponent makes one taller: the line is what overlaps the lowest)
    const low = pieces.length ? pieces.reduce((a, q) => (q.bottom > a.bottom ? q : a)) : null;
    const msvg = low ? pieces.filter(q => q.top < low.bottom - 1 && q.bottom > low.top + 1).sort((a, b) => b.right - a.right)[0] : null;
    if (msvg) { const q = msvg; x = X(q.right) + 1; y = Y(q.top + q.height / 2); }
    else if (last && b.textContent.length) { x = X(last.right) + 1; y = Y(last.top + last.height / 2); }
    else {
      const al = cs.textAlign, l = br.left + (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.textIndent) || 0), r = br.right - (parseFloat(cs.paddingRight) || 0);
      x = X(al === 'center' ? (l + r) / 2 : al === 'right' || al === 'end' ? r - 6 : l);
      y = Y(br.top + (parseFloat(cs.paddingTop) || 0)) + (parseFloat(cs.lineHeight) || 20) / 2;
    }
    put('par', x, y, '¶', '', parseFloat(cs.fontSize) || 16);
    // in a table: indents and spacing only in the column being worked in (otherwise they would cover the table)
    const cellEl = b.closest('td,th');
    if (cellEl && !(cellFilter && cellFilter(cellEl))) continue;
    // indentation: from the margin to where the text starts, at the height of the text; labels in the margins
    const ml = parseFloat(cs.marginLeft) || 0, mr = parseFloat(cs.marginRight) || 0, ti = parseFloat(cs.textIndent) || 0, hang = parseFloat(b.getAttribute('data-hang')) || 0;
    const pl = parseFloat(cs.paddingLeft) || 0;
    const LF = `--lf:${Math.max(10, Math.min(40, (parseFloat(cs.fontSize) || 16) * 0.4)).toFixed(1)}px;`;   // labels follow the size of their text
    const first = rects[0], mid = first ? Y(first.top + first.height / 2) : Y(br.top + (parseFloat(cs.paddingTop) || 0)) + (parseFloat(cs.lineHeight) || 20) / 2;
    const second = rects.find(q => first && q.top > first.bottom - 1), mid2 = second ? Y(second.top + second.height / 2) : mid;
    if (ml > 0.5) out.push(`<span class="mk-ind lft" style="${LF}left:${X(br.left) - ml}px;top:${(ti < -0.5 || hang) ? mid2 : mid}px;width:${ml}px"><i>behúzás ${cm(ml)}</i></span>`);
    if (mr > 0.5) out.push(`<span class="mk-ind rgt" style="${LF}left:${X(br.right)}px;top:${mid}px;width:${mr}px"><i>jobb behúzás ${cm(mr)}</i></span>`);
    if (Math.abs(ti) > 0.5) out.push(`<span class="mk-ind lft fl" style="${LF}left:${X(br.left) + pl + Math.min(0, ti)}px;top:${mid}px;width:${Math.abs(ti)}px"><i>${ti < 0 ? 'függő ' : 'első sor '}${cm(Math.abs(ti))}</i></span>`);
    if (hang > 0) out.push(`<span class="mk-ind lft fl" style="${LF}left:${X(br.left)}px;top:${mid2}px;width:${pl}px"><i>függő ${cm(pl)}</i></span>`);
    // differences from the template's paragraph style
    if (styles) {
      const inCell = !!b.closest('td,th');
      const st = styles[b.tagName === 'P' ? 'p' : b.tagName.toLowerCase()];
      const notes = [];
      const lh = b.getAttribute('data-lh'), sb = b.getAttribute('data-sb'), sa = b.getAttribute('data-sa');
      if (!blank && !inCell && st && lh != null && Math.abs(+lh - (+st.line || 0)) > 0.001) notes.push('sorköz ' + String(+lh).replace('.', ','));
      // space before / after: always shown when it is not 0 (whatever sets it: the paragraph, its style, a list…)
      const ptOf = v => { const m = /^(-?[\d.]+)(pt|px)?$/.exec(String(v).trim()); if (!m) return 0; return m[2] === 'px' ? +m[1] * 0.75 : +m[1]; };
      const csb = ptOf(cs.getPropertyValue('--sb') || '0'), csa = ptOf(cs.getPropertyValue('--sa') || cs.getPropertyValue('--after') || '0');
      const fmt = v => String(Math.round(v * 10) / 10).replace('.', ',');
      // as the paragraph style says: white label; different from it: green label
      // green only when the paragraph has its own value, different from its style; anything else comes from the template
      const same = [];
      const own = (v, k) => v != null && st && Math.abs(+v - (+st[k] || 0)) > 0.01;
      if (Math.abs(csb) > 0.05) (own(sb, 'spaceBefore') ? notes : same).push('előtte ' + fmt(csb) + ' pt');
      if (Math.abs(csa) > 0.05) (own(sa, 'spaceAfter') ? notes : same).push('utána ' + fmt(csa) + ' pt');
      if (notes.length || same.length) out.push(`<span class="mk-devs${inCell ? ' incell' : ''}" style="${LF}left:${inCell ? X(br.right) - 2 : X(br.right) + 22}px;top:${Y(br.top) + 1}px">${notes.length ? `<span class="mk-dev">${notes.join(' · ')}</span>` : ''}${same.length ? `<span class="mk-same">${same.join(' · ')}</span>` : ''}</span>`);
      // text runs with their own font, size or letter spacing
      if (st && !inCell) for (const sp of b.querySelectorAll('span[style]')) {
        if (sp.closest(SKIP)) continue;
        const ss = sp.style, n2 = [];
        if (ss.fontSize && !blank) { const v = parseFloat(ss.fontSize); if (Math.abs(v - (+st.size || 0)) > 0.01) n2.push(String(v).replace('.', ',') + ' pt'); }
        if (ss.fontFamily && !blank) n2.push(famLabel(ss.fontFamily));   // no template: font, size, line spacing are not 'differences'
        if (ss.letterSpacing && ss.letterSpacing !== 'normal') { const v = parseFloat(ss.letterSpacing); if (Math.abs(v - (+st.letter || 0)) > 0.01) n2.push('betűköz ' + String(v).replace('.', ',') + ' pt'); }
        if (!n2.length) continue;
        const rs = Array.from(sp.getClientRects()).filter(q => q.width > 0);
        const rf = `--lf:${Math.max(10, Math.min(40, (parseFloat(getComputedStyle(sp).fontSize) || 16) * 0.4)).toFixed(1)}px;`;
        rs.forEach((q, k) => out.push(`<span class="mk-run" style="${rf}left:${X(q.left)}px;top:${Y(q.top)}px;width:${q.width / scale}px;height:${q.height / scale}px">${k === 0 ? `<i>${n2.join(' · ')}</i>` : ''}</span>`));
      }
    }
  }
  layer.innerHTML = out.join('');
}

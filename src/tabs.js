// Tab layout: every tab span gets the width that takes the following text to the next tab stop.
// Stops are measured from the start of the text column (or of the header/footer box), like in Word.
const CM = 96 / 2.54;
export const DEFAULT_STEP = 1.25;   // cm

let styleTabsOf = null;                 // block -> the tab stops of its paragraph style (template), if any
export function setStyleTabs(fn) { styleTabsOf = fn; }
function stopsOf(block, boxW) {
  let v = block.getAttribute('data-tabs');
  if (!v && styleTabsOf) { const st = styleTabsOf(block); if (st && st.length) v = JSON.stringify(st); }
  if (v === 'hf') return [{ pos: boxW / 2, align: 'center' }, { pos: boxW, align: 'right' }];
  if (!v) return [];
  // a right stop at (or a hair beyond) the right margin is the margin itself – it ends exactly where justified text ends
  try { return JSON.parse(v).map(s => ({ pos: (+s.pos || 0) * CM, align: s.align || 'left', leader: s.leader || '' })).map(s => (s.align === 'right' && Math.abs(s.pos - boxW) < 0.3 * CM) ? { ...s, pos: boxW } : s).filter(s => s.pos > 0).sort((a, b) => a.pos - b.pos); }
  catch (e) { return []; }
}
/** Trim trailing spaces on the last text node inside `r` ONLY when no non-text inline element (`.math`, `img`, `svg`, `.msym`)
 *  follows it in the same tab segment (otherwise trimming `lastT` truncates the trailing formula/image out of `r`). */
export function trimTrailingSpace(block, r, next) {
  try {
    const tw = document.createTreeWalker(block, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let lastT = null, lastIsText = false;
    while (tw.nextNode()) {
      const n = tw.currentNode;
      if (n === next) break;
      if (!r.intersectsNode(n)) continue;
      if (n.nodeType === Node.TEXT_NODE) {
        if (n.parentElement && n.parentElement.closest('.math, .msym, svg')) continue;
        if (n.data.trim()) { lastT = n; lastIsText = true; }
      } else if (n.nodeType === Node.ELEMENT_NODE) {
        const tag = n.tagName.toUpperCase();
        if (n.classList.contains('math') || n.classList.contains('msym') || tag === 'IMG' || tag === 'SVG') {
          lastIsText = false;
        }
      }
    }
    if (lastIsText && lastT && !(next && (lastT.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_PRECEDING))) {
      const m = lastT.data.match(/\s+$/);
      if (m && r.comparePoint(lastT, lastT.data.length - m[0].length) <= 0) {
        r.setEnd(lastT, lastT.data.length - m[0].length);
      }
    }
  } catch (e) { /* keep the whole range */ }
}
/** Width of the content after a tab, up to the next tab or the end of its line. The content may sit in other
 *  elements (marks such as line shading, formulas…), so the range runs through the block in document order. */
function segWidth(tab, scale) {
  const block = tab.closest('p,h1,h2,h3,li,td,th') || tab.parentElement;
  const tabs = Array.from(block.querySelectorAll('span.tab')), next = tabs[tabs.indexOf(tab) + 1];
  const r = document.createRange();
  r.setStartAfter(tab);
  if (next) r.setEndBefore(next); else r.setEnd(block, block.childNodes.length);
  // spaces at the end do not count: the last real character ends at the stop (a space may run past the margin)
  trimTrailingSpace(block, r, next);
  const t = tab.getBoundingClientRect(), y = (t.top + t.bottom) / 2;
  const rects = Array.from(r.getClientRects()).filter(q => q.width > 0 && y >= q.top - 2 && y <= q.bottom + 2);   // same line as the tab
  if (!rects.length) return 0;
  const l = Math.min(...rects.map(q => q.left)), rr = Math.max(...rects.map(q => q.right));
  return (rr - l) / scale;
}
/** Width of the text after a wrapped tab, on the line of its spacer. */
function segWidthAt(tab, sp, scale) {
  const block = tab.closest('p,h1,h2,h3,li,td,th') || tab.parentElement;
  const tabs = Array.from(block.querySelectorAll('span.tab')), next = tabs[tabs.indexOf(tab) + 1];
  const r = document.createRange(); r.setStartAfter(tab);
  if (next) r.setEndBefore(next); else r.setEnd(block, block.childNodes.length);
  trimTrailingSpace(block, r, next);
  const q = sp.getBoundingClientRect(), y = (q.top + q.bottom) / 2;
  const rects = Array.from(r.getClientRects()).filter(x => x.width > 0 && y >= x.top - 3 && y <= x.bottom + 3);
  if (!rects.length) return 0;
  return (Math.max(...rects.map(x => x.right)) - q.right) / scale;
}
/** Lay out the tabs of every block inside root. originOf(block) -> client x of the column / box start.
 *  only: a set of blocks (p, h1–h3, li, td, th) – just their tabs are laid out (e.g. the paragraphs a change touched).
 *
 *  Speed: a tab's width depends only on its own line, so the blocks are laid out side by side in rounds – in every
 *  round each block first reads what it needs (positions), then all the blocks write their widths together. The
 *  browser then lays the page out once per round (about as many rounds as tabs in one paragraph), not once per tab:
 *  with a thousand tabs that is a few hundredths of a second instead of many seconds. */
export function layoutTabs(root, scale = 1, originOf = null, only = null) {
  let tabs = Array.from(root.querySelectorAll('span.tab'));
  if (only) tabs = tabs.filter(t => only.has(t.closest('p,h1,h2,h3,li,td,th')));
  if (!tabs.length) return;
  for (const t of tabs) { t.style.width = '0px'; if (t.classList.contains('wrapped')) { t.classList.remove('wrapped'); t.textContent = ''; } }
  const blocks = new Set(); for (const t of tabs) { const b = t.closest('p,h1,h2,h3,li,td,th'); if (b) blocks.add(b); }
  let jobs = [...blocks].map(b => blockTabs(b, root, scale, originOf));
  for (let round = 0; jobs.length && round < 400; round++) {
    const writes = [], next = [];
    for (const j of jobs) { const r = j.next(); if (!r.done) { writes.push(r.value); next.push(j); } }   // reads
    for (const w of writes) w();                                                                         // writes
    jobs = next;
  }
}
/** The tabs of one block, one after the other. Reads the layout; every change is yielded as a function, so that
 *  the caller can apply the changes of all blocks together (and the next reads see them). */
function* blockTabs(b, root, scale, originOf) {
  if (!(scale > 0)) scale = 1;
  const cell = b.closest('td,th');
  const host = originOf ? originOf(b) : (cell && root.contains(cell) ? cell : null);
  const hr = (host || root).getBoundingClientRect();
  let x0 = hr.left, boxW = hr.width / scale;
  if (host && (host.tagName === 'TD' || host.tagName === 'TH')) {
    const cs = getComputedStyle(host);
    const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
    const borL = parseFloat(cs.borderLeftWidth) || 0, borR = parseFloat(cs.borderRightWidth) || 0;
    x0 = hr.left + (padL + borL) * scale;
    boxW = Math.max(0, hr.width / scale - padL - padR - borL - borR);
  }
  const stops = stopsOf(b, boxW);
  for (const t of b.querySelectorAll('span.tab')) {
    if (t.closest('p,h1,h2,h3,li,td,th') !== b) continue;
    const x = (t.getBoundingClientRect().left - x0) / scale;
    // the first stop that really moves the text on (a right / centre stop the text already passed is skipped,
    // so two tabs can never end at the same place)
    const step = DEFAULT_STEP * CM, nextDefault = from => (Math.floor(from / step + 1e-6) + 1) * step;
    let w = 0, stop = null, endPos = null, wrapStop = null, wrapSeg = 0;
    for (const s2 of stops) {
      if (s2.pos <= x + 0.5) continue;
      if (s2.align === 'left') { stop = s2; w = s2.pos - x; break; }
      const seg = segWidth(t, scale), ww = s2.align === 'right' ? s2.pos - x - seg : s2.pos - x - seg / 2;
      if (ww > 1) { stop = s2; w = ww; break; }
      // a right / centre stop the line's text does not leave room for: the tab and its text go on to the next
      // line, to exactly that stop (text wrapping, not a line break of the document)
      if (!wrapStop && s2.pos <= boxW + 0.5) { wrapStop = s2; wrapSeg = seg; }
    }
    if (!stop && wrapStop) { yield* wrapTab(t, wrapStop, wrapSeg, x0, scale); continue; }
    if (!stop) { endPos = nextDefault(x + 0.5); w = endPos - x; }
    yield () => {
      t.dataset.stop = String(Math.round((stop ? stop.pos : endPos) / CM * 100) / 100);
      // a hair less than the exact width: rounding must never push the text over the margin
      t.style.width = Math.max(0, stop && stop.align !== 'left' ? w - 0.15 : w) + 'px';
      if (stop && stop.leader) t.dataset.leader = stop.leader; else delete t.dataset.leader;
    };
    // check: once widened, the line may break differently (e.g. the word before the tab moves back up) –
    // if the text after a right / centre tab does not end at its stop, it goes on to the next line, to the stop
    if (stop && stop.align !== 'left') {
      // where the text after the tab really ends (its last character, trailing spaces left out)
      const lastR = textEnd(t);
      const tr = t.getBoundingClientRect();
      const want = stop.align === 'right' ? x0 + stop.pos * scale : null;
      const otherLine = lastR && lastR.top > tr.bottom - 2;                    // the text went on to a later line
      const off = lastR && want != null && Math.abs(lastR.right - want) > 1.5 * scale;
      if (otherLine || off || t.getClientRects().length > 1) {
        yield () => { t.style.width = '0px'; };
        const seg = segWidth(t, scale);
        yield* wrapTab(t, stop, seg, x0, scale);
      }
    }
  }
}
/** The screen rectangle of the last character of the text after a tab (up to the next tab). */
function textEnd(tab) {
  const block = tab.closest('p,h1,h2,h3,li,td,th') || tab.parentElement;
  const tabs = Array.from(block.querySelectorAll('span.tab')), next = tabs[tabs.indexOf(tab) + 1];
  const r = document.createRange(); r.setStartAfter(tab);
  if (next) r.setEndBefore(next); else r.setEnd(block, block.childNodes.length);
  trimTrailingSpace(block, r, next);
  const rs = Array.from(r.getClientRects()).filter(q => q.width > 0.5);
  return rs.length ? rs[rs.length - 1] : null;
}
/** A right / centre tab whose text does not fit on the line: a line break inside the tab, then a spacer to the stop.
 *  (A step of blockTabs: yields its changes.) */
function* wrapTab(t, wrapStop, wrapSeg, x0, scale) {
  yield () => { t.classList.add('wrapped'); t.innerHTML = '<br><span class="tab-sp"></span>'; };
  const sp = t.lastChild, xs = (sp.getBoundingClientRect().left - x0) / scale;
  const segNow = segWidthAt(t, sp, scale) || wrapSeg;
  const ww = wrapStop.align === 'right' ? wrapStop.pos - xs - segNow : wrapStop.pos - xs - segNow / 2;
  yield () => {
    sp.style.width = Math.max(0, ww - 0.15) + 'px';
    t.style.width = '';
    t.dataset.stop = String(Math.round(wrapStop.pos / CM * 100) / 100);
    if (wrapStop.leader) t.dataset.leader = wrapStop.leader; else delete t.dataset.leader;
  };
}

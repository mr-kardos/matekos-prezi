// Pictures: text wrap, free placement by drag, corner resize, cropping, captions – and freely placed pictures and
// tables ("pinned") with the text kept clear of them.
import { Extension, Node } from '@tiptap/core';
import { Plugin, PluginKey, NodeSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { numOrNull } from './shared.js';


/* ------------------------------------------------------------------ */
/* Images: text wrap, free placement by drag, corner resize            */
/* ------------------------------------------------------------------ */
const WRAPS = ['wl', 'wr', 'ctr', 'inl'];
/* ------------------------------------------------------------------ */
/* Freely placed pictures and tables ("pinned"): drawn on their own   */
/* layer at a fixed place of a page (pg, px, py – from the top left   */
/* corner of the page's text area), independent of the text; the text */
/* wraps around them through invisible floats (see setPinSpacers).    */
/* ------------------------------------------------------------------ */
export const PIN_ATTRS = {
  pin: { default: false, parseHTML: el => el.getAttribute('data-pin') === '1', renderHTML: a => a.pin ? { 'data-pin': '1' } : {} },
  pg: { default: 0, parseHTML: el => +(el.getAttribute('data-pg') || 0), renderHTML: a => a.pin ? { 'data-pg': a.pg } : {} },
  px: { default: 0, parseHTML: el => +(el.getAttribute('data-px') || 0), renderHTML: a => a.pin ? { 'data-px': a.px } : {} },
  py: { default: 0, parseHTML: el => +(el.getAttribute('data-py') || 0), renderHTML: a => a.pin ? { 'data-py': a.py } : {} },
  // rel: placed relative to the paragraph it is anchored in (moves with the text, as in Word): px from the left margin,
  // py from the top of that paragraph
  rel: { default: false, parseHTML: el => el.getAttribute('data-rel') === '1', renderHTML: a => a.rel ? { 'data-rel': '1' } : {} }
};
let pinTopFn = null;                     // (page, py) -> top in the editor's own coordinates (set by the app)
export function setPinTop(fn) { pinTopFn = fn; }
export function placePinned(el, a, pinTop = pinTopFn) {
  pinTop = pinTop || pinTopFn;
  if (!a.pin) { if (el.classList.contains('pinned')) { el.classList.remove('pinned'); el.style.position = ''; el.style.left = ''; el.style.top = ''; } return; }
  el.classList.add('pinned');
  el.dataset.pg = a.pg; el.dataset.px = a.px; el.dataset.py = a.py;
  if (a.rel) el.dataset.rel = '1'; else delete el.dataset.rel;
  el.style.position = 'absolute';
  el.style.left = (a.px || 0) + 'px';
  el.style.top = (pinTop ? pinTop(a.pg || 0, a.py || 0) : (a.py || 0)) + 'px';
  // the app measures and corrects the exact place, and keeps the text clear of it
  requestAnimationFrame(() => el.isConnected && el.dispatchEvent(new CustomEvent('kv-pin', { bubbles: true })));
}
/** The table the cursor is in gets a class: its invisible borders show as dashed lines while working in it. */
export const ActiveTable = Extension.create({
  name: 'activeTable',
  addProseMirrorPlugins() {
    return [new Plugin({ props: { decorations(state) {
      const $f = state.selection.$from;
      for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === 'table') return DecorationSet.create(state.doc, [Decoration.node($f.before(d), $f.after(d), { class: 'tbl-active' })]);
      return null;
    } } })];
  }
});
export const pinKey = new PluginKey('pins');
export const Pins = Extension.create({
  name: 'pins',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: pinKey,
      state: { init: () => DecorationSet.empty, apply(tr, old) { const m = tr.getMeta(pinKey); if (m) return m; return old.map(tr.mapping, tr.doc); } },
      props: { decorations(st) { return pinKey.getState(st); } }
    })];
  }
});
/**
 * Compute the rigid horizontal shift (in screen px) needed to keep all wrapped blocks clear of a
 * pinned object while preserving every block's relative left, first-line, hanging, and list indentation.
 *
 * Each entry in `items`:
 *   { cbL, cbR, ti, firstLine, markLeft }
 *   - cbL / cbR: block content-box left / right (screen px)
 *   - ti: computed text-indent (screen px; negative for hanging indent)
 *   - firstLine: whether the block's first line is beside the object
 *   - markLeft: horizontal extent of list marker(s) to the left of cbL when on firstLine (screen px)
 *
 * Returns the float width (in screen px) to place on `side` ('left' or 'right'), or 0.
 */
export function computeWrapShift(items, imgBound, textLeft) {
  if (!items || !items.length) return 0;
  if (textLeft) {
    const outerR = Math.max(...items.map(it => it.cbR));
    return Math.max(0, outerR - imgBound);
  }
  let outerL = Infinity;
  for (const it of items) {
    let visL = it.cbL;
    if (it.firstLine) {
      if (it.ti < 0) visL = Math.min(visL, it.cbL + it.ti);
      if (it.markLeft > 0) visL = Math.min(visL, it.cbL - it.markLeft);
    }
    if (visL < outerL) outerL = visL;
  }
  return Number.isFinite(outerL) ? Math.max(0, imgBound - outerL) : 0;
}

/** specs: [{pos, side: 'left'|'right', w, h, dy, key}] -> invisible floats that keep the text clear */
export function setPinSpacers(view, specs) {
  const decos = specs.map(sp => Decoration.widget(sp.pos, () => {
    const d = document.createElement('span');
    d.className = 'pin-sp'; d.contentEditable = 'false';
    d.style.cssText = `float:${sp.side};clear:${sp.side};width:${sp.w}px;height:${sp.h}px;margin-top:${sp.dy}px;`;   // never beside another one
    return d;
  }, { side: sp.after ? 0 : -2, key: sp.key, ignoreSelection: true }));   // before / after a page-break spacer at the same place
  view.dispatch(view.state.tr.setMeta(pinKey, DecorationSet.create(view.state.doc, decos)).setMeta('addToHistory', false));
}
setPinSpacers.computeWrapShift = computeWrapShift;

let imgMoveSeq = 0;
const imgStyle = a => {
  const st = [];
  if (a.width) st.push(`width:${a.width}px`);
  if (a.wrap === 'wl') st.push(`margin-left:${a.dx || 0}px`, `margin-top:calc(.2em + ${a.dy || 0}px)`);
  if (a.wrap === 'wr') st.push(`margin-right:${a.dx || 0}px`, `margin-top:calc(.2em + ${a.dy || 0}px)`);
  return st.join(';');
};
export const KvImage = Node.create({
  name: 'image',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,
  addOptions() { return { getScale: () => 1, onChange: null, pageBox: null, pinTop: null, anchorAt: null }; },
  addAttributes() {
    return {
      src: { default: '' },
      alt: { default: '' },
      width: { default: null, parseHTML: el => numOrNull(el.getAttribute('data-w')) || parseFloat(el.style.width) || numOrNull(el.getAttribute('width')) },
      wrap: { default: 'wl', parseHTML: el => el.getAttribute('data-wrap') || WRAPS.find(w => el.classList.contains(w)) || 'wl' },
      dx: { default: 0, parseHTML: el => numOrNull(el.getAttribute('data-dx')) || 0 },
      dy: { default: 0, parseHTML: el => numOrNull(el.getAttribute('data-dy')) || 0 },
      cmt: { default: null },                // id of a comment attached to the picture
      crop: { default: null, parseHTML: el => { try { return el.getAttribute('data-crop') ? JSON.parse(el.getAttribute('data-crop')) : null; } catch (e) { return null; } } },   // {l, t, r, b}: the parts cut off, as fractions
      opacity: { default: 1, parseHTML: el => el.hasAttribute('data-op') ? +el.getAttribute('data-op') : 1 },
      radius: { default: 0, parseHTML: el => +(el.getAttribute('data-rad') || 0) },                // corner rounding, % of the smaller side
      // captions: a line of text above and / or below the picture, centred to it; they move with the picture
      capTop: { default: '', parseHTML: el => el.getAttribute('data-cap-top') || '' },
      capBot: { default: '', parseHTML: el => el.getAttribute('data-cap-bot') || '' },
      ...PIN_ATTRS
    };
  },
  parseHTML() { return [{ tag: 'img[src]' }]; },
  renderHTML({ node }) {
    const a = node.attrs;
    return ['img', { src: a.src, alt: a.alt || '', 'data-wrap': a.wrap, 'data-dx': a.dx || 0, 'data-dy': a.dy || 0, ...(a.pin ? { 'data-pin': '1', 'data-pg': a.pg, 'data-px': a.px, 'data-py': a.py, ...(a.rel ? { 'data-rel': '1' } : {}) } : {}), ...(a.crop ? { 'data-crop': JSON.stringify(a.crop) } : {}), ...(a.opacity != null && a.opacity < 1 ? { 'data-op': a.opacity } : {}), ...(a.radius ? { 'data-rad': a.radius } : {}), ...(a.width ? { 'data-w': a.width } : {}), ...(a.capTop ? { 'data-cap-top': a.capTop } : {}), ...(a.capBot ? { 'data-cap-bot': a.capBot } : {}), class: a.wrap, style: imgStyle(a) || null }];
  },
  addNodeView() {
    const ext = this;
    return ({ node, getPos, editor }) => {
      let cur = node, selected = false;
      const dom = document.createElement('span');
      dom.draggable = false;
      const img = document.createElement('img');
      img.draggable = false;
      // the picture sits in its own clipping box (cropping, rounded corners), so the captions outside it stay visible
      const clip = document.createElement('span'); clip.className = 'imgclip';
      clip.appendChild(img); dom.appendChild(clip);
      const capT = document.createElement('span'), capB = document.createElement('span');
      capT.className = 'icap top'; capB.className = 'icap bot'; capT.hidden = capB.hidden = true;
      dom.append(capT, capB);
      // the captions hang outside the picture's box; the room they need is kept free around it (--capT / --capB)
      let capH = '0|0';
      const fitCaps = () => {
        const t = capT.hidden ? 0 : capT.offsetHeight, b = capB.hidden ? 0 : capB.offsetHeight;
        dom.style.setProperty('--capT', t + 'px'); dom.style.setProperty('--capB', b + 'px');
        dom.dataset.capT = t; dom.dataset.capB = b;
        if (capH !== t + '|' + b) { capH = t + '|' + b; ext.options.onChange && ext.options.onChange(); try { editor.view.dom.dispatchEvent(new CustomEvent('kv-relayout', { bubbles: true })); } catch (e) { /* the view is not ready yet */ } }
      };
      const capWatch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fitCaps()) : null;
      if (capWatch) { capWatch.observe(capT); capWatch.observe(capB); }
      // cropping: the frame (dom) shows only a part of the picture; the picture inside is larger and shifted
      const applyCrop = (c = cur.attrs.crop, w = cur.attrs.width) => {
        img.style.opacity = cur.attrs.opacity != null && cur.attrs.opacity < 1 ? cur.attrs.opacity : '';
        // corner rounding: a share of the shorter side (the same in the PDF)
        if (cur.attrs.radius && w && img.naturalWidth) {
          const cc = c || { l: 0, t: 0, r: 0, b: 0 }, fw0 = w / Math.max(0.05, 1 - cc.l - cc.r), h0 = fw0 * img.naturalHeight / img.naturalWidth * Math.max(0.05, 1 - cc.t - cc.b);
          dom.style.borderRadius = Math.min(w, h0) * cur.attrs.radius / 100 + 'px';
        } else dom.style.borderRadius = cur.attrs.radius ? cur.attrs.radius + '%' : '';
        dom.dataset.rad = cur.attrs.radius || 0;
        dom.classList.toggle('rounded', !!cur.attrs.radius);
        if (!c || !w || !img.naturalWidth) { dom.classList.remove('cropped'); img.style.width = ''; img.style.maxWidth = ''; img.style.marginLeft = ''; img.style.marginTop = ''; if (!c) dom.style.height = ''; return; }
        const fw = w / Math.max(0.05, 1 - c.l - c.r), fh = fw * img.naturalHeight / img.naturalWidth;
        dom.classList.add('cropped');
        img.style.width = fw + 'px'; img.style.maxWidth = 'none';
        img.style.marginLeft = -c.l * fw + 'px'; img.style.marginTop = -c.t * fh + 'px';
        dom.style.height = fh * Math.max(0.05, 1 - c.t - c.b) + 'px';
      };
      const paint = () => {
        const inSel = dom.classList.contains('pic-in-sel');
        dom.className = 'imgw ' + (cur.attrs.pin ? 'pinned' + (cur.attrs.wrap === 'over' ? ' over' : cur.attrs.wrap === 'under' ? ' under' : '') : (cur.attrs.wrap || 'wl')) + (selected ? ' ProseMirror-selectednode' : '') + (inSel ? ' pic-in-sel' : '');
        if (cur.attrs.cmt) dom.dataset.cmt = cur.attrs.cmt; else delete dom.dataset.cmt;
        if (img.getAttribute('src') !== cur.attrs.src) img.src = cur.attrs.src;
        img.alt = cur.attrs.alt || '';
        dom.style.cssText = cur.attrs.pin ? (cur.attrs.width ? `width:${cur.attrs.width}px` : '') : imgStyle(cur.attrs);
        capT.textContent = cur.attrs.capTop || ''; capT.hidden = !cur.attrs.capTop;
        capB.textContent = cur.attrs.capBot || ''; capB.hidden = !cur.attrs.capBot;
        fitCaps();
        applyCrop();
        placePinned(dom, cur.attrs);
        ext.options.onChange && ext.options.onChange();
      };
      paint();
      const view = () => editor.view;
      img.addEventListener('load', () => { if (cur.attrs.crop || cur.attrs.radius) { applyCrop(); ext.options.onChange && ext.options.onChange(); } });
      img.addEventListener('load', () => {
        if (!cur.attrs.width && img.naturalWidth) {
          const col = view().dom.clientWidth || 600;
          const w = Math.round(Math.min(img.naturalWidth, col * 0.45));
          const pos = getPos();
          if (typeof pos === 'number') view().dispatch(view().state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, width: w }).setMeta('addToHistory', false).setMeta('kvInternal', true));
        }
        view().dom.dispatchEvent(new CustomEvent('kv-relayout', { bubbles: true }));
      });
      const setAttrs = attrs => { const pos = getPos(); if (typeof pos === 'number') view().dispatch(view().state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, ...attrs })); };
      const reselect = () => { const p = getPos(); if (typeof p === 'number') { view().dispatch(view().state.tr.setSelection(NodeSelection.create(view().state.doc, p))); if (!view().hasFocus()) view().dom.focus({ preventScroll: true }); } };
      // corner handles: resize (keeps proportions); the opposite corner stays where it is, and a free picture
      // never grows beyond the page margins
      const resize = (e, h, size) => {
        const scale = ext.options.getScale() || 1;
        const r0 = dom.getBoundingClientRect(), sx = e.clientX, startW = r0.width / scale, ratio = r0.height / (r0.width || 1);
        const east = h.includes('e'), south = h.includes('s'), sign = east ? 1 : -1;
        const pinned = !!cur.attrs.pin && ext.options.pageBox;
        const bx = pinned ? ext.options.pageBox(r0.top + 1) : null;
        // room towards the dragged corner (from the fixed corner to the margin)
        let maxW = view().dom.clientWidth;
        if (bx) {
          const roomX = (east ? bx.right - r0.left : r0.right - bx.left) / scale;
          const roomY = (south ? bx.bottom - r0.top : r0.bottom - bx.top) / scale / (ratio || 1);
          maxW = Math.max(16, Math.floor(Math.min(roomX, roomY)));
        }
        const fixL = r0.left, fixR = r0.right, fixT = r0.top, fixB = r0.bottom;
        let w = startW;
        const mv = ev => {
          w = Math.max(16, Math.min(maxW, startW + sign * (ev.clientX - sx) / scale)); if (bx) w = Math.floor(w);
          dom.style.width = Math.round(w) + 'px';
          if (cur.attrs.crop || cur.attrs.radius) applyCrop(cur.attrs.crop, w);
          if (bx) {                           // keep the fixed corner in place while dragging
            const hNew = w * ratio;
            const left = east ? fixL : fixR - w * scale, top = south ? fixT : fixB - hNew * scale;
            dom.style.left = (parseFloat(dom.style.left) || 0) + (left - dom.getBoundingClientRect().left) / scale + 'px';
            dom.style.top = (parseFloat(dom.style.top) || 0) + (top - dom.getBoundingClientRect().top) / scale + 'px';
          }
          if (size) size.textContent = Math.round(w / (96 / 25.4)) + ' mm';
          ext.options.onChange && ext.options.onChange();
        };
        const up = () => {
          removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
          if (size) size.textContent = '';
          if (bx) {
            const r = dom.getBoundingClientRect();
            // a picture that moves with its paragraph keeps its offset from that paragraph (not from the page)
            const host = cur.attrs.rel && dom.parentElement && dom.parentElement.closest('p,h1,h2,h3');
            const py = host ? (r.top - host.getBoundingClientRect().top) / scale : (r.top - bx.top) / scale;
            setAttrs({ width: Math.round(w), px: Math.round((r.left - bx.left) / scale * 10) / 10, py: Math.round(py * 10) / 10, pg: bx.page });
          } else setAttrs({ width: Math.round(w) });
          reselect();
        };
        addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
      };

      // body: click selects (nothing else changes); drag moves the picture freely
      const move = e => {
        const v = view(), scale = ext.options.getScale() || 1;
        const r0 = dom.getBoundingClientRect(), ox = e.clientX - r0.left, oy = e.clientY - r0.top;
        const sx = e.clientX, sy = e.clientY;
        let ghost = null, ind = null, last = { clientX: e.clientX, clientY: e.clientY };
        const wrapped = cur.attrs.pin || cur.attrs.wrap === 'wl' || cur.attrs.wrap === 'wr' || cur.attrs.wrap === 'over' || cur.attrs.wrap === 'under';
        // the system's own drag & drop must not take over while the picture is being moved (it would swallow the drop)
        const noNative = ev => ev.preventDefault();
        document.addEventListener('dragstart', noNative, true);
        try { if (e.target && e.target.setPointerCapture && e.pointerId != null) e.target.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
        const mv = ev => {
          last = { clientX: ev.clientX, clientY: ev.clientY };
          if (!ghost) {
            if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
            // the ghost is the frame as it is seen (a cropped picture: only its visible part, at its own place in the frame)
            ghost = document.createElement('div'); ghost.className = 'img-ghost';
            ghost.style.width = r0.width + 'px'; ghost.style.height = r0.height + 'px'; ghost.style.overflow = 'hidden';
            ghost.style.borderRadius = getComputedStyle(dom).borderRadius;
            { const ir = img.getBoundingClientRect(), gi = img.cloneNode();
              gi.removeAttribute('style'); gi.style.cssText = `position:absolute;display:block;max-width:none;margin:0;left:${ir.left - r0.left}px;top:${ir.top - r0.top}px;width:${ir.width}px;height:${ir.height}px;opacity:${getComputedStyle(img).opacity}`;
              ghost.appendChild(gi); }
            document.body.appendChild(ghost);
            if (!wrapped) { ind = document.createElement('div'); ind.className = 'drop-ind'; document.body.appendChild(ind); }
            dom.classList.add('moving');
            ext.options.onChange && ext.options.onChange('moving');
          }
          let gx = ev.clientX - ox, gy = ev.clientY - oy;
          if (wrapped && ext.options.pageBox) {
            const bx = ext.options.pageBox(ev.clientY);
            if (bx) { gx = Math.min(Math.max(gx, bx.left), Math.max(bx.left, bx.right - r0.width)); gy = Math.min(Math.max(gy, bx.top), Math.max(bx.top, bx.bottom - r0.height)); }
          }
          ghost.style.left = gx + 'px'; ghost.style.top = gy + 'px';
          if (ind) {
            const hit = v.posAtCoords({ left: ev.clientX, top: ev.clientY });
            if (hit) { const c = v.coordsAtPos(hit.pos); ind.style.left = c.left + 'px'; ind.style.top = c.top + 'px'; ind.style.height = (c.bottom - c.top) + 'px'; }
          }
          const ws = document.getElementById('ws');
          if (ws) { const wr = ws.getBoundingClientRect(); if (ev.clientY < wr.top + 40) ws.scrollTop -= 14; else if (ev.clientY > wr.bottom - 40) ws.scrollTop += 14; }
        };
        const up = ev0 => {
          removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
          document.removeEventListener('dragstart', noNative, true);
          dom.classList.remove('moving');
          if (!ghost) return;
          // a cancelled pointer (e.g. the system started a drag anyway): place it where the mouse last was
          const ev = ev0.type === 'pointercancel' ? { ...last, type: 'pointerup' } : ev0;
          if (ev0.type === 'pointercancel') mv(last);
          ext.options.onChange && ext.options.onChange();
          const gr = ghost.getBoundingClientRect();
          ghost.remove(); if (ind) ind.remove();
          const pos = getPos(); if (typeof pos !== 'number' || ev.type === 'pointercancel') return;
          if (wrapped && ext.options.pageBox) {
            const bx = ext.options.pageBox(gr.top + 1);
            if (bx) {
              const sc = ext.options.getScale() || 1;
              const px = Math.round((gr.left - bx.left) / sc * 10) / 10;
              const anchor = ext.options.anchorAt ? ext.options.anchorAt(gr.top + 1, dom) : null;
              let trp;
              if (anchor) {                       // into the paragraph at that height: it moves with the text from now on
                const nn = cur.type.create({ ...cur.attrs, pin: true, rel: true, pg: bx.page, px, py: Math.round((gr.top - anchor.top) / sc * 10) / 10 });
                trp = v.state.tr.delete(pos, pos + cur.nodeSize);
                const at = trp.mapping.map(anchor.pos);
                trp.insert(at, nn); trp.setSelection(NodeSelection.create(trp.doc, at));
              } else {
                trp = v.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, pin: true, rel: false, pg: bx.page, px, py: Math.round((gr.top - bx.top) / sc * 10) / 10 });
                trp.setSelection(NodeSelection.create(trp.doc, pos));
              }
              v.dispatch(trp);
              if (!v.hasFocus()) v.dom.focus({ preventScroll: true });
              // the text flows anew once the picture has left its old place (the lines it pushed aside close up), so its
              // paragraph – and the picture with it – may move: correct the offset until it sits where it was let go
              const atPos = trp.selection.from, wantOff = gr.top - v.dom.getBoundingClientRect().top, mySeq = ++imgMoveSeq;
              let expectedNode = v.state.doc.nodeAt(atPos);
              const settle = tries => {
                if (mySeq !== imgMoveSeq) return;
                const n = v.state.doc.nodeAt(atPos); if (!n || n !== expectedNode || n.type.name !== 'image' || !n.attrs.pin) return;
                const nd = v.nodeDOM(atPos); if (!nd || !nd.isConnected) return;
                const sc2 = ext.options.getScale() || 1, err = (v.dom.getBoundingClientRect().top + wantOff - nd.getBoundingClientRect().top) / sc2;
                if (Math.abs(err) <= 0.5) return;
                const t2 = v.state.tr.setNodeMarkup(atPos, undefined, { ...n.attrs, py: Math.round(((n.attrs.py || 0) + err) * 10) / 10 }).setMeta('addToHistory', false);
                v.dispatch(t2);
                expectedNode = v.state.doc.nodeAt(atPos);
                if (tries > 0) requestAnimationFrame(() => requestAnimationFrame(() => settle(tries - 1)));
              };
              requestAnimationFrame(() => requestAnimationFrame(() => settle(3)));
              setTimeout(() => settle(1), 500);                 // once more after the pages have been laid out again
              return;
            }
          }
          const er = v.dom.getBoundingClientRect();
          let target, attrs = { ...cur.attrs };
          if (wrapped) {
            // anchor the picture to the start of the line at its new top edge (found with the picture itself taken out
            // of the layout, so it cannot get in the way), and keep the exact offset from that line and the margin
            const oldDisplay = dom.style.display;
            dom.style.display = 'none';
            void v.dom.offsetHeight;
            const er2 = v.dom.getBoundingClientRect();
            const y = Math.min(Math.max(gr.top + 1, er2.top + 1), er2.bottom - 2);
            // a text line outside tables at that height, or the nearest one above it (over a table, a display formula…)
            const okAt = h => { if (!h) return false; const $h = v.state.doc.resolve(h.pos); if (!$h.parent.isTextblock) return false; for (let d = $h.depth; d > 0; d--) if ($h.node(d).type.spec.tableRole) return false; return true; };
            let hit = null;
            for (let yy = y; yy > er2.top - 1 && !hit; yy -= 6) { const h = v.posAtCoords({ left: er2.left + 3, top: yy }); if (okAt(h)) hit = h; }
            let lineTop = null;
            if (hit) { target = hit.pos; try { lineTop = v.coordsAtPos(target, 1).top; } catch (err) { lineTop = null; } }
            dom.style.display = oldDisplay;
            if (!hit || lineTop == null || !v.state.doc.resolve(target).parent.isTextblock) return;
            if (target > pos && target <= pos + cur.nodeSize) target = pos;      // its own place
            const colW = er.width / scale, w = gr.width / scale;
            const leftX = (gr.left - er.left) / scale;
            const toLeft = leftX + w / 2 < colW / 2;
            attrs.wrap = toLeft ? 'wl' : 'wr';
            attrs.dx = Math.round(Math.max(0, Math.min(colW - w, toLeft ? leftX : colW - leftX - w)));
            // the picture's top edge = line top + .2em (its margin) + dy
            const em = parseFloat(getComputedStyle(dom.parentElement || v.dom).fontSize) || 16;
            attrs.dy = Math.round(Math.max(0, (gr.top - lineTop) / scale - 0.2 * em));
          } else {
            const hit = v.posAtCoords({ left: ev.clientX, top: ev.clientY });
            if (!hit) return;
            target = hit.pos;
            if (target >= pos && target <= pos + cur.nodeSize) return;
          }
          const tr = v.state.tr;
          const newNode = cur.type.create(attrs);
          tr.delete(pos, pos + cur.nodeSize);
          const at = tr.mapping.map(target);
          tr.insert(at, newNode);
          tr.setSelection(NodeSelection.create(tr.doc, at));
          v.dispatch(tr);
          if (!v.hasFocus()) v.dom.focus({ preventScroll: true });
          if (wrapped) {
            // measure where it really is and correct the offsets until it sits exactly where it was released
            const want = { left: gr.left, top: gr.top }, mySeq = ++imgMoveSeq;
            let curPos = at, expectedNode = v.state.doc.nodeAt(at);                                    // the moved picture is a new node with a new view
            const fix = tries => {
              if (mySeq !== imgMoveSeq) return;
              const p = curPos;
              const n = v.state.doc.nodeAt(p); if (!n || n !== expectedNode || n.type.name !== 'image') return;
              const nd = v.nodeDOM(p); if (!nd || !nd.isConnected) return;
              const r = nd.getBoundingClientRect(), sc = ext.options.getScale() || 1;
              const dyErr = (want.top - r.top) / sc, dxErr = (n.attrs.wrap === 'wl' ? want.left - r.left : r.left - want.left) / sc;
              const a2 = { ...n.attrs };
              if (Math.abs(dxErr) > 0.5) a2.dx = Math.max(0, Math.round((n.attrs.dx || 0) + dxErr));
              if (Math.abs(dyErr) > 0.5) {
                const ndy = (n.attrs.dy || 0) + dyErr;
                if (ndy >= 0) a2.dy = Math.round(ndy);
                else {                                          // its line starts below the wanted place: one line earlier
                  const hit = v.posAtCoords({ left: v.dom.getBoundingClientRect().left + 3, top: want.top - 2 });
                  if (hit && hit.pos < p && v.state.doc.resolve(hit.pos).parent.isTextblock && tries > 0) {
                    const t2 = v.state.tr.delete(p, p + n.nodeSize), at2 = t2.mapping.map(hit.pos);
                    t2.insert(at2, n.type.create({ ...a2, dy: 0 })); t2.setSelection(NodeSelection.create(t2.doc, at2)); t2.setMeta('addToHistory', false);
                    v.dispatch(t2); curPos = at2; expectedNode = v.state.doc.nodeAt(at2); requestAnimationFrame(() => fix(tries - 1)); return;
                  }
                  a2.dy = 0;
                }
              }
              if (a2.dx !== n.attrs.dx || a2.dy !== n.attrs.dy) { v.dispatch(v.state.tr.setNodeMarkup(p, undefined, a2).setMeta('addToHistory', false)); expectedNode = v.state.doc.nodeAt(p); if (tries > 0) requestAnimationFrame(() => fix(tries - 1)); }
            };
            requestAnimationFrame(() => requestAnimationFrame(() => fix(4)));
            setTimeout(() => fix(2), 450);                    // once more after the pages have been laid out again
          }
        };
        addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
      };

      dom.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const p = getPos();
        if (typeof p === 'number' && !selected) view().dispatch(view().state.tr.setSelection(NodeSelection.create(view().state.doc, p)));
        if (!view().hasFocus()) view().dom.focus({ preventScroll: true });
        move(e);
      });
      // used by the selection frame (drawn outside the text so it can never move anything)
      // a click selects the picture; it can be moved by dragging only once it is selected (then its frame takes the drag)
      img.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        if (e.detail > 1) return;
        if (selected) move(e); else reselect();
      });
      dom._kv = {
        img, move, resize, node: () => cur,
        // an older wrapped picture (text-anchored float): becomes freely placed where it is now
        cropDrag: (e, h) => {
          const sc = ext.options.getScale() || 1, c0 = { l: 0, t: 0, r: 0, b: 0, ...(cur.attrs.crop || {}) };
          const w0 = cur.attrs.width || dom.getBoundingClientRect().width / sc;
          const fw = w0 / (1 - c0.l - c0.r), fh = fw * (img.naturalHeight || 1) / (img.naturalWidth || 1);
          const sx = e.clientX, sy = e.clientY;
          const left0 = parseFloat(dom.style.left) || 0, top0 = parseFloat(dom.style.top) || 0;
          let c = { ...c0 };
          const mv = ev => {
            const dx = (ev.clientX - sx) / sc, dy = (ev.clientY - sy) / sc, MIN = 0.05;
            c = { ...c0 };
            if (h.includes('w')) c.l = Math.min(Math.max(0, c0.l + dx / fw), 1 - c0.r - MIN);
            if (h.includes('e')) c.r = Math.min(Math.max(0, c0.r - dx / fw), 1 - c0.l - MIN);
            if (h.includes('n')) c.t = Math.min(Math.max(0, c0.t + dy / fh), 1 - c0.b - MIN);
            if (h.includes('s')) c.b = Math.min(Math.max(0, c0.b - dy / fh), 1 - c0.t - MIN);
            const w = fw * (1 - c.l - c.r);
            dom.style.width = w + 'px'; applyCrop(c, w);
            if (cur.attrs.pin) {             // the picture itself stays where it is: the frame edge moves over it
              dom.style.left = left0 + (c.l - c0.l) * fw + 'px'; dom.style.top = top0 + (c.t - c0.t) * fh + 'px';
            }
            ext.options.onChange && ext.options.onChange();
          };
          const up = () => {
            removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
            const pos = getPos(); if (typeof pos !== 'number') return;
            const w = Math.round(fw * (1 - c.l - c.r) * 10) / 10;
            const crop = c.l + c.t + c.r + c.b > 0.0005 ? { l: c.l, t: c.t, r: c.r, b: c.b } : null;
            const extra = cur.attrs.pin ? { px: Math.round(((cur.attrs.px || 0) + (c.l - c0.l) * fw) * 10) / 10, py: Math.round(((cur.attrs.py || 0) + (c.t - c0.t) * fh) * 10) / 10 } : {};
            const trc = view().state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, crop, width: w, ...extra });
            trc.setSelection(NodeSelection.create(trc.doc, pos)); view().dispatch(trc);
          };
          addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
        },
        uncrop: () => {
          const c = cur.attrs.crop; if (!c) return;
          const denom = Math.max(0.05, 1 - c.l - c.r);
          const colW = view().dom.clientWidth || 0;
          const rawFw = (cur.attrs.width || 0) / denom;
          const fw = colW > 0 ? Math.min(rawFw, colW) : rawFw;
          const fh = fw * (img.naturalHeight || 1) / (img.naturalWidth || 1);
          const extra = cur.attrs.pin ? { px: Math.max(0, (cur.attrs.px || 0) - c.l * fw), py: cur.attrs.rel ? (cur.attrs.py || 0) - c.t * fh : Math.max(0, (cur.attrs.py || 0) - c.t * fh) } : {};
          setAttrs({ crop: null, width: Math.round(fw), ...extra }); reselect();
        },
        setRadius: v => { setAttrs({ radius: v }); reselect(); },
        previewRadius: v => {
          const rad = Math.min(50, Math.max(0, v || 0));
          const w = cur.attrs.width || dom.offsetWidth;
          if (rad && w && img.naturalWidth) {
            const cc = cur.attrs.crop || { l: 0, t: 0, r: 0, b: 0 }, fw0 = w / Math.max(0.05, 1 - cc.l - cc.r), h0 = fw0 * img.naturalHeight / img.naturalWidth * Math.max(0.05, 1 - cc.t - cc.b);
            dom.style.borderRadius = Math.min(w, h0) * rad / 100 + 'px';
          } else dom.style.borderRadius = rad ? rad + '%' : '';
          dom.classList.toggle('rounded', !!rad);
        },
        setOpacity: v => { setAttrs({ opacity: Math.min(1, Math.max(0.05, v)) }); reselect(); },
        replace: url => { setAttrs({ src: url }); reselect(); },
        makeRel: () => {
          if (!cur.attrs.pin || cur.attrs.rel) return false;
          const host = dom.parentElement && dom.parentElement.closest('p,h1,h2,h3'), pos = getPos();
          if (!host || typeof pos !== 'number') return false;
          const sc = ext.options.getScale() || 1, r = dom.getBoundingClientRect(), ht = host.getBoundingClientRect().top;
          view().dispatch(view().state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, rel: true, py: Math.round((r.top - ht) / sc * 10) / 10 }).setMeta('addToHistory', false).setMeta('kvInternal', true));
          return true;
        },
        pinHere: () => {
          if (cur.attrs.pin || !(cur.attrs.wrap === 'wl' || cur.attrs.wrap === 'wr' || cur.attrs.wrap === 'over' || cur.attrs.wrap === 'under') || !ext.options.pageBox) return false;
          const r = dom.getBoundingClientRect(); if (!r.width) return false;
          const bx = ext.options.pageBox(r.top + 1), sc = ext.options.getScale() || 1, pos = getPos();
          if (!bx || typeof pos !== 'number') return false;
          const px = Math.min(Math.max(0, (r.left - bx.left) / sc), Math.max(0, (bx.right - bx.left - r.width) / sc));
          const py = Math.min(Math.max(0, (r.top - bx.top) / sc), Math.max(0, (bx.bottom - bx.top - r.height) / sc));
          view().dispatch(view().state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, dx: 0, dy: 0, pin: true, pg: bx.page, px: Math.round(px * 10) / 10, py: Math.round(py * 10) / 10 }).setMeta('addToHistory', false).setMeta('kvInternal', true));
          return true;
        },
        setWrap: w => {
          // text wrapping: the picture is placed freely at its present place on the page (left / right edge of the text)
          if ((w === 'wl' || w === 'wr' || w === 'over' || w === 'under') && ext.options.pageBox) {
            const r = dom.getBoundingClientRect(), bx = ext.options.pageBox(r.top + 1), sc = ext.options.getScale() || 1;
            if (bx) {
              const px = Math.min(Math.max(0, (r.left - bx.left) / sc), Math.max(0, (bx.right - bx.left - r.width) / sc));
              const py = Math.min(Math.max(0, (r.top - bx.top) / sc), Math.max(0, (bx.bottom - bx.top - r.height) / sc));
              const host = dom.parentElement && dom.parentElement.closest('p,h1,h2,h3');
              if (host) { const ht = host.getBoundingClientRect().top; setAttrs({ wrap: w, dx: 0, dy: 0, pin: true, rel: true, pg: bx.page, px: Math.round(px * 10) / 10, py: Math.round((r.top - ht) / sc * 10) / 10 }); reselect(); return; }
              setAttrs({ wrap: w, dx: 0, dy: 0, pin: true, rel: false, pg: bx.page, px: Math.round(px * 10) / 10, py: Math.round(py * 10) / 10 }); reselect(); return;
            }
          }
          if (w === 'ctr') {
            const pos = getPos(), v = view();
            if (typeof pos === 'number') {
              const st = v.state, $p = st.doc.resolve(pos), parent = $p.parent;
              const imgNode = cur.type.create({ ...cur.attrs, wrap: 'ctr', dx: 0, dy: 0, pin: false, rel: false });
              if (parent.isTextblock) {
                const pStart = $p.start(), pPos = $p.before();
                const before = parent.content.cut(0, pos - pStart);
                const after = parent.content.cut(pos - pStart + cur.nodeSize);
                if (before.size > 0 || after.size > 0) {
                  const blocks = [];
                  if (before.size > 0) blocks.push(parent.type.create(parent.attrs, before));
                  const imgPara = st.schema.nodes.paragraph.create({ textAlign: 'center' }, imgNode);
                  blocks.push(imgPara);
                  if (after.size > 0) blocks.push(parent.type.create(parent.attrs, after));
                  const tr = st.tr.replaceWith(pPos, pPos + parent.nodeSize, blocks);
                  const newImgPos = pPos + (before.size > 0 ? blocks[0].nodeSize : 0) + 1;
                  tr.setSelection(NodeSelection.create(tr.doc, newImgPos));
                  v.dispatch(tr);
                  if (!v.hasFocus()) v.dom.focus({ preventScroll: true });
                  return;
                }
                const tr = st.tr.setNodeMarkup(pos, undefined, imgNode.attrs);
                if (parent.type.name === 'paragraph' && !parent.attrs.textAlign) {
                  tr.setNodeMarkup(pPos, undefined, { ...parent.attrs, textAlign: 'center' });
                }
                tr.setSelection(NodeSelection.create(tr.doc, pos));
                v.dispatch(tr);
                if (!v.hasFocus()) v.dom.focus({ preventScroll: true });
                return;
              }
            }
          }
          setAttrs({ wrap: w, dx: 0, dy: 0, pin: false, rel: false }); reselect();
        },
        remove: () => { const pos = getPos(); if (typeof pos === 'number') view().dispatch(view().state.tr.delete(pos, pos + cur.nodeSize)); }
      };
      return {
        dom,
        update(n) { if (n.type !== cur.type) return false; cur = n; paint(); return true; },
        destroy() { if (capWatch) capWatch.disconnect(); },
        selectNode() { selected = true; dom.classList.add('ProseMirror-selectednode'); },
        deselectNode() { selected = false; dom.classList.remove('ProseMirror-selectednode'); },
        stopEvent: e => e.type.startsWith('pointer') || e.type.startsWith('mouse') || e.type.startsWith('drag'),
        ignoreMutation: () => true
      };
    };
  },
  addProseMirrorPlugins() {
    const type = this.type;
    return [new Plugin({
      props: {
        decorations(state) {
          const sel = state.selection;
          if (sel.empty || sel instanceof NodeSelection) return null;
          const decos = [];
          state.doc.nodesBetween(sel.from, sel.to, (n, pos) => {
            if (n.type === type && pos >= sel.from && pos < sel.to) {
              decos.push(Decoration.node(pos, pos + n.nodeSize, { class: 'pic-in-sel' }));
            }
          });
          return decos.length ? DecorationSet.create(state.doc, decos) : null;
        }
      }
    })];
  },
  addCommands() {
    return { insertImage: attrs => ({ commands }) => commands.insertContent({ type: this.name, attrs }) };
  }
});


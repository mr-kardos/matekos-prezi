// Tables: cells (fill, vertical alignment, borders), table width, row height, the table around the cursor.
import { Table, TableRow, TableCell, TableHeader, TableView } from '@tiptap/extension-table';
import { CellSelection, TableMap } from '@tiptap/pm/tables';
import { numOrNull } from './shared.js';
import { PIN_ATTRS, placePinned } from './pictures.js';


/* ------------------------------------------------------------------ */
/* Table cells: fill colour and vertical alignment                     */
/* ------------------------------------------------------------------ */
const cellAttrs = {
  background: {
    default: null,
    parseHTML: el => el.getAttribute('data-bg') || el.style.backgroundColor || null,
    renderHTML: a => a.background ? { 'data-bg': a.background, style: `background-color:${a.background}` } : {}
  },
  vAlign: {
    default: 'top',
    parseHTML: el => el.getAttribute('data-valign') || el.style.verticalAlign || 'top',
    renderHTML: a => a.vAlign && a.vAlign !== 'top' ? { 'data-valign': a.vAlign, style: `vertical-align:${a.vAlign}` } : {}
  }
};
cellAttrs.cmt = { default: null, parseHTML: el => el.getAttribute('data-cmt') || null, renderHTML: a => a.cmt ? { 'data-cmt': a.cmt } : {} };
cellAttrs.borderWidth = {
  default: null,
  parseHTML: el => numOrNull(el.getAttribute('data-bw')),
  renderHTML: a => a.borderWidth == null ? {} : { 'data-bw': a.borderWidth, style: a.borderWidth > 0 ? `border-width:${a.borderWidth}pt;border-style:solid` : 'border-style:hidden' }
};
cellAttrs.borderColor = {
  default: null,
  parseHTML: el => el.getAttribute('data-bc') || null,
  renderHTML: a => a.borderColor ? { 'data-bc': a.borderColor, style: `border-color:${a.borderColor}` } : {}
};
export const KvTableCell = TableCell.extend({ addAttributes() { return { ...this.parent?.(), ...cellAttrs }; } });
export const KvTableHeader = TableHeader.extend({ addAttributes() { return { ...this.parent?.(), ...cellAttrs }; } });


/* ------------------------------------------------------------------ */
/* Tables: width, row height                                           */
/* ------------------------------------------------------------------ */
class KvTableView extends TableView {
  constructor(node, cellMinWidth, view, attrs) { super(node, cellMinWidth, view, attrs); this.kv(node); }
  update(node) { const ok = super.update(node); if (ok) this.kv(node); return ok; }
  kv(node) {
    const w = node.attrs.width;
    if (node.attrs.pin) {                  // free: the frame takes the width (share of the text width), the table fills it
      this.dom.style.width = (w || 60) + '%'; this.table.style.width = '100%';
    } else {
      this.dom.style.width = '';
      if (w && (!this.table.style.width || this.table.style.width.endsWith('%'))) this.table.style.width = w + '%';
      else if (!w && this.table.style.width.endsWith('%')) this.table.style.width = '';
    }
    placePinned(this.dom, node.attrs);
    // cell margins of the whole table (mm): inner space between the cell borders and the text
    if (node.attrs.padV != null) this.table.style.setProperty('--cpv', node.attrs.padV + 'mm'); else this.table.style.removeProperty('--cpv');
    if (node.attrs.padH != null) this.table.style.setProperty('--cph', node.attrs.padH + 'mm'); else this.table.style.removeProperty('--cph');
    const al = node.attrs.align || 'left';
    this.table.style.marginLeft = al === 'left' ? '0' : 'auto';
    this.table.style.marginRight = al === 'right' ? '0' : 'auto';
  }
}
export const KvTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: { default: null, parseHTML: el => numOrNull(el.getAttribute('data-width')), renderHTML: a => a.width ? { 'data-width': a.width, style: `width:${a.width}%` } : {} },
      ...PIN_ATTRS,
      padV: { default: null, parseHTML: el => numOrNull(el.getAttribute('data-padv')), renderHTML: a => a.padV != null ? { 'data-padv': a.padV, style: `--cpv:${a.padV}mm` } : {} },
      padH: { default: null, parseHTML: el => numOrNull(el.getAttribute('data-padh')), renderHTML: a => a.padH != null ? { 'data-padh': a.padH, style: `--cph:${a.padH}mm` } : {} },
      align: {
        default: 'left',
        parseHTML: el => el.getAttribute('data-align') || 'left',
        renderHTML: a => a.align && a.align !== 'left' ? { 'data-align': a.align, style: a.align === 'center' ? 'margin-left:auto;margin-right:auto' : 'margin-left:auto;margin-right:0' } : {}
      }
    };
  }
}).configure({ View: KvTableView, resizable: false, cellMinWidth: 24 });
export const KvTableRow = TableRow.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      height: { default: null, parseHTML: el => numOrNull(el.getAttribute('data-h')), renderHTML: a => a.height ? { 'data-h': a.height, style: `height:${a.height}mm` } : {} }
    };
  }
});

/** Find the table around the selection: { table, pos, map, rect (selected cell rectangle) } */
export function tableContext(state) {
  const sel = state.selection;
  const $p = sel instanceof CellSelection ? sel.$anchorCell : sel.$from;
  for (let d = $p.depth; d > 0; d--) {
    const n = $p.node(d);
    if (n.type.spec.tableRole === 'table') {
      const pos = $p.before(d), map = TableMap.get(n), start = pos + 1;
      let rect;
      if (sel instanceof CellSelection) rect = map.rectBetween(sel.$anchorCell.pos - start, sel.$headCell.pos - start);
      else {
        let cellPos = null;
        for (let e = $p.depth; e > d; e--) if ($p.node(e).type.spec.tableRole && $p.node(e).type.spec.tableRole.includes('cell')) { cellPos = $p.before(e); break; }
        rect = cellPos == null ? { left: 0, top: 0, right: 1, bottom: 1 } : map.findCell(cellPos - start);
      }
      return { table: n, pos, start, map, rect };
    }
  }
  return null;
}


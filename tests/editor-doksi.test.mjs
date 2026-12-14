// The editor tests of Matekos Doksi (its tests/editor.test.mjs), run on Prezi's copy of the same editor modules: typing,
// lists, list levels, hanging indents, tables, pictures. (Hyphenation is left out: Prezi has no hyphenation.)
// typing corrections, which characters start a list, and the look of the list symbols.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>', { pretendToBeVisual: true });
for (const k of ['window', 'document', 'Node', 'Element', 'HTMLElement', 'MutationObserver', 'getComputedStyle', 'DOMParser', 'NodeFilter', 'requestAnimationFrame', 'cancelAnimationFrame', 'InputEvent', 'KeyboardEvent', 'ClipboardEvent', 'Range', 'Selection', 'CSS', 'Event', 'CustomEvent']) { if (dom.window[k]) globalThis[k] = dom.window[k]; }
const ZERO_RECT = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} };
if (!dom.window.Element.prototype.getClientRects) dom.window.Element.prototype.getClientRects = () => [ZERO_RECT];
if (!dom.window.Range.prototype.getClientRects) dom.window.Range.prototype.getClientRects = () => [ZERO_RECT];
if (!dom.window.Range.prototype.getBoundingClientRect) dom.window.Range.prototype.getBoundingClientRect = () => ZERO_RECT;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
after(() => server.close());
const X = await server.ssrLoadModule('/src/editor/extensions.js');
const { Editor } = await server.ssrLoadModule('@tiptap/core');
const { default: StarterKit } = await server.ssrLoadModule('@tiptap/starter-kit');
const { ListItem } = await server.ssrLoadModule('@tiptap/extension-list');
const { TextStyle, Color, FontSize } = await server.ssrLoadModule('@tiptap/extension-text-style');
const { default: TextAlign } = await server.ssrLoadModule('@tiptap/extension-text-align');
const { TextSelection } = await server.ssrLoadModule('@tiptap/pm/state');

const EMPTY = { type: 'doc', content: [{ type: 'paragraph' }] };
const ed = new Editor({
  element: document.getElementById('host'), content: EMPTY,
  extensions: [StarterKit.configure({ bulletList: false, orderedList: false, listItem: false, link: false, trailingNode: false }),
    ListItem, X.KvBulletList, X.KvOrderedList, X.ListMarkers, X.ListItemAttrs, X.ListJoin, X.HunTyping, X.KvImage, X.Hyphens, X.ParaFormat, X.PageBreak, X.KvTable, X.KvTableRow, X.KvTableHeader, X.KvTableCell, X.TabNode, X.LineShade, X.FontOverrides, TextStyle, Color, FontSize, TextAlign.configure({ types: ['paragraph', 'heading'] })]
});
/** Type text the way the keyboard does (so the typing rules run). */
const type = t => { for (const ch of t) { const { from, to } = ed.state.selection; if (!ed.view.someProp('handleTextInput', f => f(ed.view, from, to, ch))) ed.view.dispatch(ed.state.tr.insertText(ch, from, to)); } };
const fresh = () => ed.commands.setContent(EMPTY);
const first = () => ed.getJSON().content[0];
const textOf = n => (n.content || []).map(c => c.type === 'text' ? c.text : textOf(c)).join('');

test('typing: Hungarian quotation marks and dash, but never inside a formula being typed', () => {
  fresh(); type('Azt mondta: "szia" -- és ("így") $f"(x)');
  assert.equal(textOf(first()), 'Azt mondta: „szia” – és („így”) $f"(x)');
});

test('typing "- " starts a list; "+ ", "* " and "1. " do not', () => {
  fresh(); type('- elem'); assert.equal(first().type, 'bulletList'); assert.equal(textOf(first()), 'elem');
  for (const t of ['+ 2x', '* y', '1. z']) { fresh(); type(t); assert.equal(first().type, 'paragraph', t); assert.equal(textOf(first()), t); }
});

test('a list symbol takes the size and colour its item starts with', () => {
  const item = marks => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'szöveg', ...(marks ? { marks } : {}) }] }] });
  ed.commands.setContent({ type: 'doc', content: [{ type: 'bulletList', content: [item([{ type: 'textStyle', attrs: { color: '#ff0000', fontSize: '40pt' } }]), item(null)] }] });
  const look = [...document.getElementById('host').querySelectorAll('.lm')].map(m => [m.style.color, m.style.fontSize]);
  assert.deepEqual(look, [['rgb(255, 0, 0)', '40pt'], ['', '']]);
});

test('picture captions: drawn above / below the picture, kept in the document, the picture in its own clipping box', () => {
  const PIC = 'data:image/png;base64,iVBORw0KGgo=';
  ed.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src: PIC, width: 200, wrap: 'ctr', capTop: 'A kör', capBot: 'Forrás: saját ábra' } }, { type: 'image', attrs: { src: PIC, width: 100, wrap: 'inl' } }] }] });
  const [a, b] = document.getElementById('host').querySelectorAll('.imgw');
  assert.equal(a.querySelector('.icap.top').textContent, 'A kör'); assert.equal(a.querySelector('.icap.top').hidden, false);
  assert.equal(a.querySelector('.icap.bot').textContent, 'Forrás: saját ábra');
  assert.ok(a.querySelector(':scope > .imgclip > img'), 'the picture is inside the clipping box');
  assert.equal(b.querySelector('.icap.top').hidden, true); assert.equal(b.querySelector('.icap.bot').hidden, true);
  // saved and read back
  const html = ed.getHTML();
  assert.match(html, /data-cap-top="A kör"/); assert.match(html, /data-cap-bot="Forrás: saját ábra"/);
  ed.commands.setContent(html);
  const img = ed.getJSON().content[0].content[0];
  assert.equal(img.attrs.capTop, 'A kör'); assert.equal(img.attrs.capBot, 'Forrás: saját ábra');
  assert.equal(ed.getJSON().content[0].content[1].attrs.capTop, '');
});

test('a line of the table of contents keeps its mark when saved and read back', () => {
  ed.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', attrs: { toc: 2, indentLeft: 0.6 }, content: [{ type: 'text', text: 'Cím' }] }] });
  const html = ed.getHTML(); assert.match(html, /data-toc="2"/);
  ed.commands.setContent(html);
  assert.equal(first().attrs.toc, 2);
});

test('HunTyping ignores escaped dollar signs (\\$)', () => {
  fresh(); type('Az ár 5 \\$ és "szöveg" -- kész');
  assert.equal(textOf(first()), 'Az ár 5 \\$ és „szöveg” – kész');
});

test('PageBreak is disallowed inside table cells and allowed at top level', () => {
  ed.commands.setContent({
    type: 'doc',
    content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] }] }] }]
  });
  ed.commands.setTextSelection(4);
  assert.equal(ed.commands.setPageBreak(), false, 'refused inside table');
  assert.equal(ed.getJSON().content[0].content[0].content[0].content.some(n => n.type === 'pageBreak'), false);

  fresh();
  assert.equal(ed.commands.setPageBreak(), true, 'allowed at top level');
  assert.ok(ed.getJSON().content.some(n => n.type === 'pageBreak'));
});

test('ghost listItem un-ghosts on text input and skips empty ghost paragraph on cursor navigation', () => {
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'orderedList',
      content: [{
        type: 'listItem', attrs: { ghost: true },
        content: [
          { type: 'paragraph' },
          { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Első' }] }] }] }
        ]
      }]
    }]
  });
  // Trying to put cursor inside the empty ghost paragraph (pos 3) skips out into 'Első'
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 3)));
  assert.ok(ed.state.selection.from > 4, 'cursor skipped past empty ghost paragraph');
  // Inserting text directly into the ghost paragraph automatically clears ghost: false
  ed.view.dispatch(ed.state.tr.insertText('Látható', 3));
  assert.equal(ed.getJSON().content[0].content[0].attrs.ghost, false);
});

test('deleteEmptyListItem ignores ghost items when restoring cursor position', () => {
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'orderedList',
      content: [{
        type: 'listItem', attrs: { ghost: true },
        content: [
          { type: 'paragraph' },
          {
            type: 'orderedList',
            content: [
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Első' }] }] },
              { type: 'listItem', content: [{ type: 'paragraph' }] }
            ]
          }
        ]
      }]
    }]
  });
  // Place cursor in the empty second inner item
  let emptyPos = null;
  ed.state.doc.descendants((n, pos) => { if (n.type.name === 'paragraph' && !n.content.size && pos > 4) emptyPos = pos + 1; });
  assert.ok(emptyPos != null);
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, emptyPos)));
  assert.equal(X.deleteEmptyListItem(ed.view), true);
  // Cursor must land in 'Első', NOT in the ghost paragraph (pos 3)
  assert.equal(ed.state.selection.$from.parent.textContent, 'Első');
});

test('ListJoin respects gap/bulletSize and merges default decimal numStyle', () => {
  // Different gap -> must stay two separate bullet lists
  ed.commands.setContent({
    type: 'doc',
    content: [
      { type: 'bulletList', attrs: { gap: 1.5 }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] }] },
      { type: 'bulletList', attrs: { gap: null }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] }] }
    ]
  });
  ed.view.dispatch(ed.state.tr.insertText('x', 4));
  assert.equal(ed.getJSON().content.length, 2, 'different gaps do not merge');

  // numStyle: null + explicit decimal -> should merge when decimal is default
  ed.commands.setContent({
    type: 'doc',
    content: [
      { type: 'orderedList', attrs: { numStyle: null }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '1' }] }] }] },
      { type: 'orderedList', attrs: { numStyle: 'decimal' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '2' }] }] }] }
    ]
  });
  ed.view.dispatch(ed.state.tr.insertText('a', 4));
  assert.equal(ed.getJSON().content.length, 1, 'null and default decimal ordered lists merge');
});

test('pinned/wrapped picture gets .pic-in-sel when spanned by a text selection and clears when deselected', () => {
  const PIC = 'data:image/png;base64,iVBORw0KGgo=';
  ed.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'image', attrs: { src: PIC, width: 120, wrap: 'wl', pin: true, rel: true, pg: 0, px: 0, py: 0 } },
          { type: 'text', text: 'Körbefuttatott bekezdés' }
        ]
      },
      { type: 'paragraph', content: [{ type: 'text', text: 'Második bekezdés' }] }
    ]
  });
  const imgWrap = () => document.getElementById('host').querySelector('.imgw');
  // Collapsed cursor inside the paragraph: not in range selection
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 3)));
  assert.equal(imgWrap().classList.contains('pic-in-sel'), false, 'collapsed cursor does not mark picture as range-selected');
  // Selecting across the whole anchor paragraph (includes image at pos 1)
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 1, 10)));
  assert.equal(imgWrap().classList.contains('pic-in-sel'), true, 'range selection spanning picture adds .pic-in-sel');
  // Selecting only text after the image (pos 2..10) does not include the image at pos 1
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 2, 10)));
  assert.equal(imgWrap().classList.contains('pic-in-sel'), false, 'range selection excluding image clears .pic-in-sel');
});

test('ParaFormat hanging indent sets --pl and negative text-indent without modifying indentLeft', () => {
  ed.commands.setContent({
    type: 'doc',
    content: [{ type: 'paragraph', attrs: { firstLine: -1.5 }, content: [{ type: 'text', text: 'Függő bekezdés' }] }]
  });
  const html = ed.getHTML();
  assert.match(html, /data-fl="-1\.5"/);
  assert.match(html, /text-indent:\s*-1\.5cm/);
  assert.match(html, /--pl:\s*1\.5cm/);
  assert.doesNotMatch(html, /data-il=/, 'indentLeft is not added automatically');
  ed.commands.setContent(html);
  assert.equal(first().attrs.firstLine, -1.5);
  assert.equal(first().attrs.indentLeft, null);
});

test('KvImage setWrap("ctr") puts image in its own paragraph without blank rows and supports alignment & spacing', () => {
  const PIC = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Előtte ' },
        { type: 'image', attrs: { src: PIC, width: 120, wrap: 'wl' } },
        { type: 'text', text: ' utána' }
      ]
    }]
  });
  let imgPos = -1;
  ed.state.doc.descendants((n, pos) => { if (n.type.name === 'image') imgPos = pos; });
  assert.ok(imgPos >= 0);
  const imgDom = ed.view.nodeDOM(imgPos);
  imgDom._kv.setWrap('ctr');
  const json = ed.getJSON();
  assert.equal(json.content.length, 3, 'splits cleanly into 3 paragraphs with no blank rows');
  assert.equal(json.content[0].content[0].text, 'Előtte ');
  assert.equal(json.content[1].attrs.textAlign, 'center');
  assert.equal(json.content[1].content.length, 1);
  assert.equal(json.content[1].content[0].type, 'image');
  assert.equal(json.content[1].content[0].attrs.wrap, 'ctr');
  assert.equal(json.content[2].content[0].text, ' utána');
  ed.commands.setTextAlign('right');
  ed.commands.setParaAttrs({ spaceBefore: 12, spaceAfter: 18 });
  const after = ed.getJSON();
  assert.equal(after.content[1].attrs.textAlign, 'right');
  assert.equal(after.content[1].attrs.spaceBefore, 12);
  assert.equal(after.content[1].attrs.spaceAfter, 18);
  assert.equal(after.content[0].attrs.textAlign, null);
});

test('Undo after ListJoin restores deleted paragraph between two lists (and un-ghosting is undoable)', () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const localEd = new Editor({
    element: host,
    content: {
      type: 'doc',
      content: [
        { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }] }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Mid' }] },
        { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Two' }] }] }] }
      ]
    },
    extensions: [
      StarterKit.configure({ bulletList: false, orderedList: false, listItem: false, link: false, trailingNode: false }),
      ListItem, X.KvBulletList, X.KvOrderedList, X.ListMarkers, X.ListItemAttrs, X.ListJoin
    ]
  });
  const doc = localEd.state.doc;
  const midStart = doc.child(0).nodeSize;
  const midEnd = midStart + doc.child(1).nodeSize;
  localEd.view.dispatch(localEd.state.tr.delete(midStart, midEnd));
  // ListJoin should have merged the two orderedLists into one
  assert.equal(localEd.getJSON().content.length, 1, 'adjacent orderedLists merged');
  assert.equal(localEd.getJSON().content[0].content.length, 2, 'merged list has 2 items');
  // Undo must restore the deleted paragraph and both separate lists
  assert.equal(localEd.commands.undo(), true, 'undo succeeded');
  const restored = localEd.getJSON().content;
  assert.equal(restored.length, 3, 'all 3 top-level blocks restored');
  assert.equal(restored[1].type, 'paragraph');
  assert.equal(textOf(restored[1]), 'Mid', 'deleted middle paragraph text restored');

  // Un-ghosting a ghost listItem via text input must also be cleanly undoable
  const ghostEd = new Editor({
    element: host,
    content: {
      type: 'doc',
      content: [{
        type: 'orderedList',
        content: [{
          type: 'listItem', attrs: { ghost: true },
          content: [
            { type: 'paragraph' },
            { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sub' }] }] }] }
          ]
        }]
      }]
    },
    extensions: [
      StarterKit.configure({ bulletList: false, orderedList: false, listItem: false, link: false, trailingNode: false }),
      ListItem, X.KvBulletList, X.KvOrderedList, X.ListItemAttrs
    ]
  });
  ghostEd.view.dispatch(ghostEd.state.tr.insertText('Hi', 3));
  assert.equal(ghostEd.getJSON().content[0].content[0].attrs.ghost, false);
  assert.equal(ghostEd.commands.undo(), true);
  assert.equal(ghostEd.getJSON().content[0].content[0].attrs.ghost, true, 'undo restores ghost attribute');
  localEd.destroy();
  ghostEd.destroy();
  host.remove();
});

test('Enter exits top-level list inside a table cell, outdents nested list, and Shift-Tab outside list is consumed', () => {
  // 1. Top-level list inside a table cell: Enter on empty item must exit the list
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'table',
      content: [{
        type: 'tableRow',
        content: [{
          type: 'tableCell',
          content: [{
            type: 'orderedList',
            content: [
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First' }] }] },
              { type: 'listItem', content: [{ type: 'paragraph' }] }
            ]
          }]
        }]
      }]
    }]
  });
  let emptyPos = null;
  ed.state.doc.descendants((n, pos) => { if (n.type.name === 'paragraph' && !n.content.size) emptyPos = pos + 1; });
  assert.ok(emptyPos != null);
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, emptyPos)));
  assert.equal(ed.state.selection.$from.depth, 6, 'depth is 6 inside table > tr > td > ol > li > p');
  assert.equal(X.changeListLevel(ed.view, -1), false, 'changeListLevel returns false when item is already at level 0');
  const enterEvt = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  ed.view.someProp('handleKeyDown', f => f(ed.view, enterEvt));
  const cellChildren = ed.getJSON().content[0].content[0].content[0].content;
  assert.equal(cellChildren.length, 2, 'Enter exited top-level list inside table cell');
  assert.equal(cellChildren[0].type, 'orderedList');
  assert.equal(cellChildren[1].type, 'paragraph');

  // 2. Nested list inside a table cell: Enter on empty nested item outdents to level 0 inside the cell
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'table',
      content: [{
        type: 'tableRow',
        content: [{
          type: 'tableCell',
          content: [{
            type: 'orderedList',
            content: [{
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Outer' }] },
                { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }
              ]
            }]
          }]
        }]
      }]
    }]
  });
  emptyPos = null;
  ed.state.doc.descendants((n, pos) => { if (n.type.name === 'paragraph' && !n.content.size) emptyPos = pos + 1; });
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, emptyPos)));
  const enterNested = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  ed.view.someProp('handleKeyDown', f => f(ed.view, enterNested));
  const cellList = ed.getJSON().content[0].content[0].content[0].content;
  assert.equal(cellList.length, 1);
  assert.equal(cellList[0].content.length, 2, 'nested empty item outdented to level 0 inside the cell list');

  // 3. List inside table inside outer list: indenting inner item must NOT modify outer list
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'orderedList',
      content: [{
        type: 'listItem',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Outer exercise' }] },
          {
            type: 'table',
            content: [{
              type: 'tableRow',
              content: [{
                type: 'tableCell',
                content: [{
                  type: 'orderedList',
                  content: [
                    { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell 1' }] }] },
                    { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cell 2' }] }] }
                  ]
                }]
              }]
            }]
          }
        ]
      }]
    }]
  });
  let cell2Pos = null;
  ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'Cell 2') cell2Pos = pos; });
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, cell2Pos)));
  assert.equal(X.changeListLevel(ed.view, 1), true);
  const outerItems = ed.getJSON().content[0].content;
  assert.equal(outerItems.length, 1, 'outer list untouched');
  const innerList = outerItems[0].content[1].content[0].content[0].content[0];
  assert.equal(innerList.content.length, 1, 'Cell 2 nested under Cell 1 inside table cell');
  assert.equal(innerList.content[0].content[1].type, 'orderedList');

  // 4. Shift+Tab outside a list or table must be consumed (return true) so focus stays in editor
  fresh();
  ed.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Plain' }] }] });
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 3)));
  const shiftTab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
  const handled = ed.view.someProp('handleKeyDown', f => f(ed.view, shiftTab));
  assert.equal(handled, true, 'Shift-Tab outside list is consumed by ProseMirror');
  assert.equal(textOf(first()), 'Plain');
});

test('lists: preserve start/restart, post-sublist block order, clear stale sameLine, ghost-only ends, and rejoin b.cont', () => {
  // 1. Block ordering after a sublist is preserved across changeListLevel
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'orderedList',
      content: [
        {
          type: 'listItem',
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Intro' }] },
            { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sub' }] }] }] },
            { type: 'paragraph', content: [{ type: 'text', text: 'After' }] }
          ]
        },
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second' }] }] }
      ]
    }]
  });
  let secondPos = null;
  ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'Second') secondPos = pos; });
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, secondPos)));
  assert.equal(X.changeListLevel(ed.view, 1), true);
  const firstLiKids = ed.getJSON().content[0].content[0].content;
  assert.equal(firstLiKids[0].type, 'paragraph');
  assert.equal(textOf(firstLiKids[0]), 'Intro');
  assert.equal(firstLiKids[1].type, 'orderedList');
  assert.equal(firstLiKids[2].type, 'paragraph');
  assert.equal(textOf(firstLiKids[2]), 'After', 'post-sublist paragraph stayed after the sublist');

  // 2. Preserves start/restart boundaries in nested lists during changeListLevel
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'orderedList',
      content: [{
        type: 'listItem',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Outer' }] },
          { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sub1' }] }] }] },
          {
            type: 'orderedList', attrs: { start: 5, restart: true },
            content: [
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sub5' }] }] },
              { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Sub6' }] }] }
            ]
          }
        ]
      }]
    }]
  });
  let sub6Pos = null;
  ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'Sub6') sub6Pos = pos; });
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, sub6Pos)));
  assert.equal(X.changeListLevel(ed.view, 1), true);
  const outerLi = ed.getJSON().content[0].content[0];
  assert.equal(outerLi.content.length, 3, 'two nested orderedLists kept separate');
  assert.equal(outerLi.content[2].attrs.start, 5, 'start=5 preserved');
  assert.equal(outerLi.content[2].attrs.restart, true, 'restart=true preserved');
  assert.equal(outerLi.content[2].attrs.cont, false, 'cont not set on restarted list');

  // 3. Clearing stale sameLine when outdenting its sub-item removes the sublist
  ed.commands.setContent({
    type: 'doc',
    content: [{
      type: 'orderedList',
      content: [{
        type: 'listItem', attrs: { sameLine: true },
        content: [
          { type: 'paragraph' },
          { type: 'orderedList', attrs: { numStyle: 'lower-alpha' }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Alpha' }] }] }] }
        ]
      }]
    }]
  });
  let alphaPos = null;
  ed.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'Alpha') alphaPos = pos; });
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, alphaPos)));
  assert.equal(X.changeListLevel(ed.view, -1), true);
  assert.equal(ed.getJSON().content[0].content[0].attrs.sameLine, false, 'stale sameLine cleared after outdent');

  // 4. Ghost-only orderedList does not reset ends[sty] for subsequent cont=true list
  ed.commands.setContent({
    type: 'doc',
    content: [
      {
        type: 'orderedList',
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'One' }] }] },
          { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Two' }] }] }
        ]
      },
      { type: 'paragraph', content: [{ type: 'text', text: 'Sep' }] },
      {
        type: 'orderedList',
        content: [{
          type: 'listItem', attrs: { ghost: true },
          content: [
            { type: 'paragraph' },
            { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bullet' }] }] }] }
          ]
        }]
      },
      {
        type: 'orderedList', attrs: { cont: true },
        content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Three' }] }] }]
      }
    ]
  });
  const markers = [...document.getElementById('host').querySelectorAll('.lm')].map(m => m.textContent);
  assert.ok(markers.includes('3.'), `expected continuation marker "3.", got ${JSON.stringify(markers)}`);

  // 5. ListJoin rejoins adjacent compatible orderedLists when the second has cont=true (but not restart=true)
  ed.commands.setContent({
    type: 'doc',
    content: [
      { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] }] },
      { type: 'orderedList', attrs: { cont: true }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] }] }
    ]
  });
  ed.view.dispatch(ed.state.tr.insertText('!', 4));
  assert.equal(ed.getJSON().content.length, 1, 'split cont=true continuation list rejoined');
  assert.equal(ed.getJSON().content[0].content.length, 2);

  // restart=true must still stay separate
  ed.commands.setContent({
    type: 'doc',
    content: [
      { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'A' }] }] }] },
      { type: 'orderedList', attrs: { restart: true }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'B' }] }] }] }
    ]
  });
  ed.view.dispatch(ed.state.tr.insertText('!', 4));
  assert.equal(ed.getJSON().content.length, 2, 'restart=true list stays separate');
});

test('FontOverrides caches own-shade decorations across cursor moves and recomputes on doc changes', () => {
  ed.commands.setContent({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Shaded', marks: [{ type: 'lineShade', attrs: { color: '#dbe9ee' } }] }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Plain' }] }
    ]
  });
  const plugin = ed.state.plugins.find(p => p.spec.key && p.spec.key.key && p.spec.key.key.startsWith('fontOverridesOwnShade'));
  assert.ok(plugin, 'fontOverridesOwnShade plugin registered');
  const set1 = plugin.getState(ed.state);
  assert.equal(set1.find().length, 1, 'one own-shade decoration');
  // Selection-only transaction must reuse the exact same DecorationSet instance
  ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, 2)));
  const set2 = plugin.getState(ed.state);
  assert.strictEqual(set2, set1, 'selection move reuses cached DecorationSet without rescanning');
  // Doc change removing lineShade updates decorations
  ed.commands.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Plain' }] }] });
  assert.equal(plugin.getState(ed.state).find().length, 0, 'doc change clears own-shade decoration');
});

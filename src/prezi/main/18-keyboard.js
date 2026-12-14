/* ================================================================== keyboard */
let nudgeT = 0;
addEventListener('keydown', e => {
  const mod = (e.ctrlKey || e.metaKey) && !e.altKey, k = e.key.toLowerCase();
  if (sh) {
    // a number and Enter: jump to that slide; Home / End: first / last slide
    if (/^[0-9]$/.test(k) && !mod && !e.altKey) { e.preventDefault(); sh.num = ((sh.num || '') + k).slice(-4); info(); return; }
    const num = sh.num; sh.num = '';
    if (k === 'enter' && num) { e.preventDefault(); loadShowSlide(Math.max(1, Math.min(doc.slides.length, +num)) - 1, 0, true); return; }
    if (k === 'home' || k === 'end') { e.preventDefault(); loadShowSlide(k === 'home' ? 0 : doc.slides.length - 1, 0, true); return; }
    if (num) info();
    if (['arrowright', 'arrowdown', ' ', 'pagedown', 'enter'].includes(k)) { e.preventDefault(); showNext(); }
    else if (['arrowleft', 'arrowup', 'pageup', 'backspace'].includes(k)) { e.preventDefault(); showPrev(); }
    else if (k === 'escape') stopShow();
    return;
  }
  // Ctrl+M a second time closes the formula editor (the first one, typed in a text, opened it during this same key press)
  if (isMathEditorOpen() && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'm' && !e.target.closest?.('.ProseMirror')) { e.preventDefault(); applyMathEditor(); return; }
  if (isMathEditorOpen() || !$('#cfm').hidden || !$('#helpBox').hidden) return;
  if (k === 'f1' || (mod && (k === '/' || e.code === 'Slash') && !e.shiftKey && !e.target.closest?.('input, textarea'))) { e.preventDefault(); showShortcuts(); return; }
  if (mod && k === 'n' && !e.shiftKey) { e.preventDefault(); closePops(); newPresentation(); return; }
  if (!$('#home').hidden) { if (mod && k === 'o') { e.preventDefault(); doOpen(); } return; }
  // zoom: by the character (+ = -) or by the key's place (the keys right of 0, the number pad) – so it also works on a
  // Hungarian keyboard, where + and = need Shift (as in Matekos Doksi)
  const zIn = k === '+' || k === '=' || e.code === 'NumpadAdd' || e.code === 'Equal', zOut = k === '-' || e.code === 'NumpadSubtract' || e.code === 'Minus', z0 = k === '0' || e.code === 'Numpad0';
  if (mod && (zIn || zOut || z0)) { e.preventDefault(); const pct = Math.round(scale * 100); setZoom(z0 ? 'auto' : zOut ? pct / 1.25 : pct * 1.25); return; }
  if (mod && k === 's') { e.preventDefault(); doSave(e.shiftKey); return; }
  if (mod && k === 'o') { e.preventDefault(); doOpen(); return; }
  if (k === 'f5') { e.preventDefault(); startShow(cur); return; }
  // superscript: Ctrl+H, also with Shift (⌘+H hides the app on a Mac: ⌘+Shift+H there); subscript: Ctrl+L
  // (in an opened box the editor's own keys do it – done here too, it was switched on and straight off again)
  if (mod && (k === 'h' || (k === 'l' && !e.shiftKey)) && (editing || isTextLike(selObj()))) {
    if (editing && e.target.closest?.('.ProseMirror')) return;
    e.preventDefault(); withEditor(c => (k === 'h' ? c.toggleSuperscript() : c.toggleSubscript()).run()); updateRibbon(); return;
  }
  if (mod && k === 'f') { e.preventDefault(); openFind(); return; }
  if (editing) { if (mod && k === 'm') { e.preventDefault(); openMath(null, null); } return; }   // the editor handles the rest
  if (e.target.closest('input, select, textarea')) return;
  if (mod && k === 'm') { e.preventDefault(); openMath(null, null); return; }
  if (mod && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === 'y') { e.preventDefault(); redo(); return; }
  if (mod && 'biu'.includes(k) && isTextLike(selObj())) { e.preventDefault(); COMMANDS[{b: 'bold', i: 'italic', u: 'underline'}[k]](); return; }
  if (mod && k === 'a') { e.preventDefault(); setSel(tgt().objects.filter(q => !q.locked).map(q => q.id)); drawSelection(); renderProps(); updateRibbon(); return; }
  if (mod && k === 'g') { e.preventDefault(); e.shiftKey ? ungroupSelected() : groupSelected(); return; }
  const o = selObj();
  if (mod && k === 'd' && selIds.length) {
    e.preventDefault(); duplicateSel(); return;
  }
  if ((k === 'delete' || k === 'backspace') && selIds.length) { e.preventDefault(); deleteSelected(); return; }
  if (k === 'escape' || (k === 'enter' && cropping)) { if (cropping) { endCrop(); return; } if (painter) { COMMANDS.painter(); return; } select(null); return; }
  if (k === 'enter' && isTextLike(o) && !o.locked && !(mode === 'template' && o.placeholder)) { e.preventDefault(); enterEdit(o.id); return; }
  // Ctrl/⌘ + ↑ / ↓: the current slide moves one place up / down (as in PowerPoint) – not only by dragging its thumbnail
  if (mod && (k === 'arrowup' || k === 'arrowdown') && mode === 'slides' && (!selIds.length || slideFocus)) {
    e.preventDefault(); const to = cur + (k === 'arrowup' ? -1 : 1);
    if (to >= 0 && to < doc.slides.length) { moveSlide(cur, to); slideFocus = true; }
    return;
  }
  if ((k === 'arrowup' || k === 'arrowdown') && mode === 'slides' && (!selIds.length || slideFocus)) {
    e.preventDefault(); const to = cur + (k === 'arrowup' ? -1 : 1);
    if (to >= 0 && to < doc.slides.length) { gotoSlide(to); slideFocus = true; }
    return;
  }
  if (selIds.length && k.startsWith('arrow')) {
    e.preventDefault(); const d = e.shiftKey ? 10 : 1;
    const dx = k === 'arrowleft' ? -d : k === 'arrowright' ? d : 0, dy = k === 'arrowup' ? -d : k === 'arrowdown' ? d : 0;
    for (const q of selIds.map(objById)) { if (!q || q.locked) continue; moveObject(q, dx, dy); if (q.placeholder && mode === 'slides') q.phMoved = true; updateObjLive(q, true); }
    drawSelection(); drawBadges(); if (o) syncGeometryInputs(o);
    clearTimeout(nudgeT); nudgeT = setTimeout(commit, 400); return;
  }
  // typing while one text box is selected (not opened): the box opens and the letters go in at its end – they were lost
  // before, or worse, became shapes through the one-letter shortcuts below
  if (!mod && !e.altKey && e.key.length === 1 && selIds.length === 1 && isTextLike(o) && !o.locked && !(mode === 'template' && o.placeholder)) {
    e.preventDefault();
    enterEdit(o.id);
    if (editing === o.id && ed) ed.chain().focus('end').insertContent(e.key).run();
    return;
  }
  if (!mod && !e.altKey) { if (k === 't') addText(); else if (k === 'r') addShape('rect'); else if (k === 'e') addShape('ellipse'); else if (k === 'a') addShape('arrow'); else if (k === 'l') addShape('line'); }
});
addEventListener('beforeunload', e => { if (dirty && !isTauri()) e.preventDefault(); });


/* help: the keyboard shortcuts and a few tips (F1, Ctrl+/, Fájl menu) – as in Matekos Doksi */
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
function showShortcuts() {
  closePops();
  const M = IS_MAC ? '⌘' : 'Ctrl', S = IS_MAC ? '⇧' : 'Shift';
  const groups = [
    ['Fájl', [[`${M}+N`, 'Új bemutató'], [`${M}+O`, 'Megnyitás'], [`${M}+S`, 'Mentés'], [`${M}+${S}+S`, 'Mentés másként'], ['F5', 'Lejátszás az aktuális diától']]],
    ['Szerkesztés', [[`${M}+Z`, 'Visszavonás'], [`${M}+${S}+Z / ${M}+Y`, 'Mégis'], [`${M}+F`, 'Keresés és csere (az összes dián)'], [`${M}+C / ${M}+X / ${M}+V`, 'Objektum vagy dia másolása, kivágása, beillesztése'],
      [`${M}+D`, 'A kijelölt objektumok kettőzése (az animációikkal)'], [`${M}+A`, 'Minden objektum kijelölése a dián'], [`${M}+G / ${M}+${S}+G`, 'Csoportosítás / csoport bontása'], ['Delete', 'A kijelölt objektumok törlése']]],
    ['Objektumok', [['T', 'Szövegdoboz'], ['R / E', 'Téglalap / ellipszis'], ['A / L', 'Nyíl / vonal'], ['Nyilak', 'Mozgatás 1 px-lel (Shift: 10 px)'], ['Alt húzás közben', 'Illesztés kikapcsolása'],
      ['Enter vagy gépelés', 'A kijelölt szövegdoboz szerkesztése'], ['Esc', 'Szerkesztés vége, kijelölés megszüntetése'], ['↑ / ↓', 'Előző / következő dia (ha nincs kijelölés)'], [`${M}+↑ / ${M}+↓`, 'Az aktuális dia mozgatása előre / hátra']]],
    ['Szöveg', [[`${M}+B`, 'Félkövér (képletekre is)'], [`${M}+I`, 'Dőlt'], [`${M}+U`, 'Aláhúzott'], [IS_MAC ? `⌘+${S}+H` : 'Ctrl+H', 'Felső index'], [`${M}+L`, 'Alsó index'],
      ['Tab / ' + S + '+Tab', 'Listában: szint beljebb / kijjebb']]],
    ['Képletek', [['$ … $', 'Írd a képletet két $ jel közé – a második $ után képlet lesz'], [`${M}+M`, 'Képletszerkesztő'], ['Enter', 'A képletszerkesztőben: kész'],
      [`${S}+Enter`, 'A képletszerkesztőben: új sor (az = jelek egymás alá kerülnek)'], [IS_MAC ? `⌘+${S}+H / ⌘+L` : 'Ctrl+H / Ctrl+L', 'A képletszerkesztőben: kitevő / alsó index'], ['Dupla kattintás', 'Képlet szerkesztése']]],
    ['Lejátszás', [['→ / Szóköz / Enter', 'Következő lépés'], ['← / Backspace', 'Előző lépés'], ['Home / End', 'Első / utolsó dia'], ['Szám + Enter', 'Ugrás arra a diára'], ['Esc', 'Kilépés']]],
    ['Nézet', [[`${M}+ +`, 'Nagyítás'], [`${M}+ −`, 'Kicsinyítés'], [`${M}+0`, 'Illesztés az ablakhoz'], [`${M}+görgetés`, 'Nagyítás az egérrel'], ['F1', 'Ez a súgó'], ['Esc', 'Menü, ablak bezárása']]]
  ];
  const tips = [
    'Másolt TeX-szöveg ($…$, $$…$$, \\(…\\), \\[…\\], \\begin{align}…) beillesztéskor magától képletté alakul; a Wordből (MathType és Word-egyenlet) és weboldalakról másolt képletek is.',
    'A PowerPoint-bemutatók a Fájl menüből importálhatók: a diák, a szövegek, a képek, az animációk és a képletek (MathType és PowerPoint-egyenlet) is átkerülnek.',
    'A hibás képlet pirosan látszik; ha fölé viszed az egeret, magyarul kiírja, mi a hiba. Exportálás előtt a program szól, ha van ilyen.',
    'A Lektor mód (szem gomb) megmutatja a diáról lelógó szöveget, a diaváltáskor „ugró” objektumokat és a változtatás nélkül megkettőzött diákat.'
  ];
  $('#helpBody').innerHTML = groups.map(([t, rows]) => `<section><h3>${esc(t)}</h3><table>${rows.map(([k2, d2]) => `<tr><td><kbd>${esc(k2)}</kbd></td><td>${esc(d2)}</td></tr>`).join('')}</table></section>`).join('')
    + `<section class="help-tips"><h3>Tippek</h3><ul>${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></section>`;
  const box = $('#helpBox'), back = document.activeElement;
  box.hidden = false; $('#helpClose').focus();
  const close = () => { box.hidden = true; removeEventListener('keydown', key, true); try { back && back.focus && back.focus({preventScroll: true}); } catch (err) { /* gone */ } };
  const key = ev => { if (ev.key === 'Escape' || ev.key === 'F1') { ev.preventDefault(); ev.stopPropagation(); close(); } else if (ev.key === 'Tab') { ev.preventDefault(); $('#helpClose').focus(); } else ev.stopPropagation(); };
  addEventListener('keydown', key, true);
  $('#helpClose').onclick = close; box.onclick = ev => { if (ev.target === box) close(); };
}
$('#fHelp').addEventListener('click', showShortcuts);

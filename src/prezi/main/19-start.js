/* ================================================================== start */
(async function init() {
  if (lsGet(LS.panel) === '0') { mainEl.classList.add('noprops'); document.body.classList.add('noprops-on'); }
  addEventListener('mathjax-failed', () => alertBox('A képletek megjelenítője nem indult el, ezért a képletek most TeX-kódként látszanak (a bemutató tartalma nem sérült). Zárd be és indítsd újra a programot; ha így marad, telepítsd újra.'));
  // a window opened from the File menu (as in Matekos Doksi): ?action=new – a new presentation, ?open=<path> – a file.
  // The address is cleared at once, so a reload of this window (a font change) continues its own state instead.
  const startParams = new URLSearchParams(location.search), startNew = startParams.get('action') === 'new', startOpen = startParams.get('open');
  if (startParams.has('action') || startParams.has('open')) { try { window.history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ } }
  let saved = await loadAutosave(startNew || !!startOpen);
  // the last session ended with "quit without saving": the presentation is opened again from its file
  if (saved && saved.reopen && !saved.doc) {
    try { const r = await openPathFile(saved.reopen), u = await unpackMprezi(r.data); saved = {doc: u.doc, media: u.media, path: r.path, title: r.name.replace(/\.mprezi$/i, ''), dirty: false}; }
    catch (e) { saved = null; }
  }
  if (saved?.doc) { try { cleanDoc(saved.doc); saved.media = cleanMedia(saved.media); } catch (e) { saved = null; } }
  let fontKey = FONT_SETS[saved?.doc?.font] ? saved.doc.font : DEFAULT_FONT;
  startMathJax(FONT_SETS[fontKey].math);
  loadTextFamily('bonum');                         // the logo
  const fontLoad = applyTextFont(fontKey);
  registerAllFamilies();
  if (saved?.doc) { try { doc = ensureSlide(migrate(saved.doc)); media = saved.media || {}; doc.title = saved.title || doc.title; } catch (e) { demoDoc(); } }
  else if (startNew || startOpen) { blankDoc(); doc.slides.push(newSlide('cimdia')); }     // (no sample shown before the file)
  else demoDoc();
  doc.font = fontKey;
  resetHistory();
  if (saved?.path) {
    setCurrentPath(saved.path);
    // renamed or moved outside the app since the last session: the old place is no longer used
    if (!await currentFileExists()) { toast(`A(z) „${saved.path.split(/[\\/]/).pop()}” fájl már nincs a korábbi helyén – mentéskor új helyet kérdez.`); setCurrentPath(null); }
    else titleFromFile();
  }
  if (saved?.handle) setCurrentHandle(saved.handle);
  if (saved?.dirty) { dirty = true; setStatus(); }
  fitStage(); renderAll();
  if (sessionStorage.getItem('mp.skipHome') || startNew) sessionOpen = true;
  else if (!startOpen || !isTauri()) showHome(true);
  sessionStorage.removeItem('mp.skipHome');
  fontLoad.then(() => { measureTexts(); drawSelection(); drawBadges(); thumbCache.clear(); renderThumbs(); });   // list gaps and tabs were laid out with the fallback font
  mathReady.then(() => setTimeout(() => { measureTexts(); drawSelection(); drawBadges(); }, 100));
  // a font that arrives later (bold or italic faces, the signs' faces load when first used) moves the text: the boxes
  // are measured again and the marks (¶, spacing labels) follow – they stayed where the text had been
  let fontT = 0;
  document.fonts.addEventListener('loadingdone', () => { clearTimeout(fontT); fontT = setTimeout(() => { measureTexts(); drawSelection(); drawBadges(); }, 40); });
  // signs typed as text (= + − < ≤ ° ′ brackets…) drawn with the glyphs of the formulas, as in Matekos Doksi
  Promise.all([mathReady, fontLoad]).then(makeSymbols).catch(e => console.warn('symbols', e));
  if (isTauri()) {
    try {
      const {getCurrentWindow} = await import('@tauri-apps/api/window'), win = getCurrentWindow();
      win.onCloseRequested(async ev => {
        if (!dirty) return;
        ev.preventDefault();
        const r = await quitBox();
        if (r === 'stay') return;
        if (r === 'save') { await doSave(false); if (dirty) return; }
        // quit without saving: the changes are really thrown away – next time the presentation comes back from its
        // file as it is on the disk (one never saved starts afresh)
        clearTimeout(autoT);
        const p = getCurrentPath();
        if (r === 'quit') await autosave(p ? {reopen: p, title: doc.title, dirty: false, media: {}} : {title: doc.title, dirty: false, discarded: true, media: {}});
        else await autosave({...autoValue(), dirty: false});
        await win.destroy();
      });
    } catch (e) { /* not available */ }
    // a Matekos Prezi Sablon (.mpsab) opened from the system: a new presentation with that template
    const openSys = async path => {
      if (/\.mpsab$/i.test(path)) {
        try { const {readFile} = await import('@tauri-apps/plugin-fs'); const buf = (await readFile(path)).buffer; if (!await newPresentation()) return false; await templateFromFile({buf, name: path.split(/[\\/]/).pop(), path}); return true; }
        catch (e) { toast('A sablon nem nyitható meg: ' + errText(e)); return false; }
      }
      if (!await okToReplace('A nem mentett módosítások elvesznek. Megnyitod a másik bemutatót?', 'Megnyitás')) return false;
      try { return await openResult(await openPathFile(path)); }
      catch (e) { toast('A fájl nem nyitható meg: ' + errText(e)); return false; }
    };
    // the file this window was opened for; when it cannot be opened, the home screen comes instead
    if (startOpen && !await openSys(startOpen)) showHome(true);
    let openQueue = Promise.resolve();                 // files arriving one after the other open one after the other
    const enqueue = p => (openQueue = openQueue.then(() => openSys(p)).catch(() => {}));
    try { const p = await watchOpenedFiles(enqueue); if (p) await enqueue(p); }
    catch (e) { /* not available */ }
  }
})();

// hooks for automated tests
setMediaLookup(k => media[k]);
window.mprezi = {runUpdateCheck, insertVideo: (data, name) => insertVideo({data, name}), dbgRender: (o, cb) => renderForImport(o, cb), importBuffer: (data, name) => importPowerPoint({data, name}), snapshotTest: async () => { const c = await slideCanvas(doc, tgt(), renderSlide, layoutOf); return [...c.getContext('2d').getImageData(640, 5, 1, 1).data]; }, get doc() { return doc; }, get media() { return media; }, get editor() { return ed; }, get sel() { return sel; }, set sel(v) { select(v); }, get selIds() { return selIds; }, setSel: ids => { setSel(ids); drawSelection(); renderProps(); updateRibbon(); }, groupSelected, ungroupSelected, addShape, addTable, toggleLock,
  gotoSlide, enterEdit, exitEdit, commit, renderAll, buildPptx: () => buildPptx(doc, renderSlide, layoutOf, () => {}),
  buildPdf: m => buildPdf(doc, renderSlide, layoutOf, m, () => {}), renderSlide, packMprezi, unpackMprezi, loadDocument, Anim};
// for the tests that run the app in a browser (tests/app.e2e.mjs)
Object.assign(window.mprezi, {startShow, showNext, stopShow, splitAllSteps, mergeAllSteps, commit: () => commit(), openBuffer: (data, name) => openResult({data, name}), packMprezi: async () => { const blob = await packMprezi(); return new Uint8Array(await blob.arrayBuffer()); }});
Object.defineProperty(window.mprezi, 'slideCount', {get: () => doc.slides.length});

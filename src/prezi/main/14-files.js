/* ================================================================== files */
const EXT = {'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v'};
function usedMedia() {
  const keys = new Set();
  if (doc.master.background) keys.add(doc.master.background);
  for (const t of Object.values(doc.templates)) if (t.background) keys.add(t.background);
  for (const g of [doc.master, ...Object.values(doc.templates), ...doc.slides]) for (const o of flatObjects(g.objects)) { if (o.media) keys.add(o.media); if (o.poster) keys.add(o.poster); }
  if (doc.customTpl?.data) for (const k of tplMedia(doc.customTpl.data)) keys.add(k);
  return [...keys];
}
/** The release that brings Doksi's paragraph spacing (version 5 files). */
const SPACING_VERSION = '1.7.0';
async function packMprezi() {
  const z = new JSZip(), files = {};
  for (const k of usedMedia()) {
    const m = media[k]?.match(/^data:([^;]+);base64,(.*)$/); if (!m) continue;
    const name = `media/${k}.${EXT[m[1]] ?? 'bin'}`; z.file(name, m[2], {base64: true, compression: /svg/.test(m[1]) ? 'DEFLATE' : 'STORE'}); files[k] = name;   // pictures and videos are compressed already
  }
  // effects that older versions do not know (every paragraph a piece, only some pieces, applied before the slide):
  // the file says which version it needs, so a newer file is not shown wrongly without a word
  // a file that already needed a newer version keeps saying so (this version may not know everything in it)
  let needs = doc.slides.some(sl => sl.anims.some(x => x.byParagraph === 'deep' || Array.isArray(x.pieces) || x.pre)) ? '1.5.8' : null;
  // Doksi's paragraph spacing (version 5): older versions would draw it wrongly – said from the release that brings it
  if (doc.version >= 5 && !versionNewer(SPACING_VERSION, APP_VERSION) && (!needs || versionNewer(SPACING_VERSION, needs))) needs = SPACING_VERSION;
  if (doc.minVersion && (!needs || versionNewer(doc.minVersion, needs))) needs = doc.minVersion;
  const {minVersion: _old, ...plain} = doc;
  z.file('manifest.json', JSON.stringify({...plain, app: 'matekos-prezi', ...(needs ? {minVersion: needs} : {}), media: files}, null, 1));
  return z.generateAsync({type: 'blob', mimeType: 'application/zip', compression: 'DEFLATE'});
}
/** Is version x (e.g. "1.5.10") newer than y? */
function versionNewer(x, y) {
  const a = String(x).split('.').map(Number), b = String(y).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return false;
}
/** The pictures and videos of a .mprezi / .mpsab zip. A missing or unreadable one is left out (and counted), so one
 *  damaged picture never keeps the whole presentation from opening. */
async function unpackMedia(z, list) {
  const md = {}; let missing = 0;
  for (const [k, name] of Object.entries(list && typeof list === 'object' ? list : {})) {
    const ext = String(name).split('.').pop(), mime = Object.keys(EXT).find(x => EXT[x] === ext) ?? 'application/octet-stream';
    const f = typeof name === 'string' ? z.file(name) : null;
    try { if (f) { md[k] = `data:${mime};base64,` + await f.async('base64'); continue; } } catch (e) { /* counted below */ }
    missing++;
  }
  return {md: cleanMedia(md), missing};
}
/** A short Hungarian note about what had to be left out of an opened file (empty when nothing). */
function damageNote(missing, cleaned) {
  const p = [];
  if (missing) p.push(`${missing} kép vagy videó hiányzik a fájlból vagy nem olvasható – a helyükön üres keret van`);
  if (cleaned) p.push(`${cleaned} hibás vagy gyanús beállítást kihagytam (pl. érvénytelen színt)`);
  return p.join('; ');
}
async function unpackMprezi(buf) {
  let z, m;
  try { z = await JSZip.loadAsync(buf); } catch (e) { throw new Error('a fájl sérült, vagy nem Matekos Prezi bemutató'); }
  const mf = z.file('manifest.json');
  if (!mf) throw new Error('nem Matekos Prezi bemutató (hiányzik a tartalomjegyzéke)');
  try { m = JSON.parse(await mf.async('string')); } catch (e) { throw new Error('a bemutató tartalomjegyzéke sérült'); }
  if (!m || m.format !== 'mprezi') throw new Error('nem Matekos Prezi bemutató');
  if (!Array.isArray(m.slides) || !m.templates || typeof m.templates !== 'object') throw new Error('a bemutató tartalomjegyzéke hiányos');
  const {md, missing} = await unpackMedia(z, m.media);
  delete m.media; delete m.app;
  const report = {n: 0};
  try { cleanDoc(migrate(m), report); } catch (e) { throw new Error('a bemutató tartalomjegyzéke sérült'); }
  const note = damageNote(missing, report.n);
  if (note) setTimeout(() => toast('Figyelem: ' + note + '.', 9000), 700);
  if (m.minVersion != null && !/^\d+(\.\d+){0,2}$/.test(String(m.minVersion))) delete m.minVersion;
  return {doc: m, media: md, newer: m.minVersion && versionNewer(m.minVersion, APP_VERSION) ? m.minVersion : null};
}
/** The title box always shows the presentation's file name (after Save as, opening, renaming). */
function titleFromFile() {
  const f = currentFileName(); if (!f) return;
  doc.title = f.replace(/\.mprezi$/i, ''); $('#docTitle').value = doc.title;
}
/** Title box changed: a saved presentation's file is renamed to match. */
async function renameFromTitle(v) {
  const t = v.trim() || 'Névtelen bemutató';
  if (!currentFileName()) { doc.title = t; saveSoon(); return; }
  try {
    const n = await renameCurrentFile(t);
    if (n) { doc.title = n.replace(/\.mprezi$/i, ''); $('#docTitle').value = doc.title; toast('Átnevezve: ' + n); saveSoon(); }
    else { doc.title = t; saveSoon(); }
  } catch (e) { toast('Az átnevezés nem sikerült: ' + errText(e)); titleFromFile(); }
}
let saving = false;
async function doSave(saveAs) {
  if (editing) exitEdit(); closePops();
  if (saving) return; saving = true;
  try {
    // another window or program changed the file since it was opened / saved here: ask before overwriting it
    if (!saveAs && await changedElsewhere() && !await confirmBox(`A(z) „${currentFileName()}” fájlt a megnyitása óta egy másik ablak vagy program módosította. Felülírod a mostani változattal? (A „Mentés másként” paranccsal külön fájlba is mentheted.)`, 'Felülírás')) return;
    const saved = JSON.stringify(doc), msg = await savePresentation(await packMprezi(), doc.title, saveAs);
    if (msg === 'Mentve') { const later = JSON.stringify(doc) !== saved; titleFromFile(); dirty = later; saveSoon(); setStatus(); }     // edits made during the save dialog stay unsaved
    else { setStatus(msg); toast(msg); setTimeout(() => setStatus(), 2500); }
  } catch (e) {
    const m = 'A mentés nem sikerült: ' + errText(e) + '. A korábban mentett fájl nem változott.';
    setStatus('A mentés nem sikerült'); alertBox(m);
  } finally { saving = false; }
}
/** A presentation always has a slide: the editor cannot delete the last one, but a file from elsewhere (a template saved
 *  as a presentation, another program) may have none – it gets an empty title slide (another layout when it has no
 *  title layout). A file without any layout is left as it is. */
function ensureSlide(d) {
  if (d.slides?.length) return d;
  const keys = Object.keys(d.templates || {}); if (!keys.length) return d;
  d.slides = [makeSlide(d, keys.includes('cimdia') ? 'cimdia' : keys[0])];
  return d;
}
function loadDocument(d, m, name, path, handle, asDirty) {
  ensureSlide(d);
  setCurrentHandle(handle ?? null);
  doc = d; media = m; if (name) doc.title = name.replace(/\.(mprezi|pptx)$/i, '');   // the file's own name
  doc.font = FONT_SETS[doc.font] ? doc.font : DEFAULT_FONT;
  if (doc.font !== activeMathFont()) { setCurrentPath(path ?? null); resetHistory(); if (asDirty) dirty = true; restartWithFont(doc.font); return; }
  mode = 'slides'; cur = 0; setSel([]); curAnim = null; setCurrentPath(path ?? null);
  resetHistory(); if (asDirty) { dirty = true; setStatus(); } renderAll(); fitStage();
}
/** Opens a picked / given file in this window. True when it opened. */
async function openResult(r) {
  if (!r) return false;
  sessionOpen = true; showHome(false);
  try {
    const {doc: d, media: m, newer} = await unpackMprezi(r.data);
    if (newer && !await confirmBox(`Ez a bemutató a Matekos Prezi ${newer} vagy újabb verziójával készült, ez a program pedig a ${APP_VERSION}-s. Egyes részei (animációk, szövegek) itt hiányozhatnak vagy hibásan jelenhetnek meg. Frissítsd a programot! Megnyitod így is?`, 'Megnyitás így is')) return false;
    loadDocument(d, m, r.name, r.path, r.handle); saveSoon(); toast('Megnyitva: ' + r.name); setStatus('Megnyitva: ' + r.name);
    return true;
  }
  catch (e) { toast('A fájl nem nyitható meg: ' + errText(e)); return false; }
}
/** May this window's presentation be replaced by another one? Unsaved work made in this session asks first; a draft
 *  that only came back from the last session (and was not touched) is put aside as a recoverable draft instead. */
async function okToReplace(msg, yes) {
  if (editing) exitEdit();
  if (!dirty) return true;
  if (editedNow) return confirmBox(msg, yes);
  if (await shelveDraft(autoValue())) { toast('Az előző, nem mentett bemutató megmaradt – a kezdőképernyőn állítható vissza.'); return true; }
  return confirmBox(msg, yes);
}
async function doOpen() {
  if (editing) exitEdit();
  if (dirty && editedNow && !await confirmBox('A nem mentett módosítások elvesznek. Megnyitsz egy másik bemutatót?', 'Megnyitás')) return;
  const r = await openPresentation(); if (!r) return;
  if (dirty && !editedNow && await shelveDraft(autoValue())) toast('Az előző, nem mentett bemutató megmaradt – a kezdőképernyőn állítható vissza.');   // only once a file was really chosen
  showHome(false); openResult(r);
}
/** Home screen: a recently used presentation. */
async function openRecent(path) {
  if (!await okToReplace('A nem mentett módosítások elvesznek. Megnyitsz egy másik bemutatót?', 'Megnyitás')) return;
  let r = null;
  try { r = await openPathFile(path); }
  catch (e) {
    const n = path.split(/[\\/]/).pop(), why = errText(e);
    // only a file that is really gone leaves the list (not one on a drive that is just not connected, or locked)
    if (/nem található/.test(why)) { forgetRecent(path); renderHomeLists(); toast(`A(z) „${n}” fájl már nincs a korábbi helyén.`); }
    else toast(`A(z) „${n}” nem nyitható meg: ${why}.`);
    return;
  }
  openResult(r);
}
/** Home screen: continue an unsaved presentation of a window that is no longer running. */
async function openDraft(id) {
  if (!await okToReplace('A mostani bemutató nem mentett módosításai elvesznek. Visszaállítod a másikat?', 'Visszaállítás')) return;
  const v = await takeDraft(id);
  if (!v?.doc) { renderHomeLists(); toast('Ez a bemutató már nem állítható vissza (lehet, hogy egy másik ablakban van nyitva).'); return; }
  sessionOpen = true; showHome(false);
  try {
    let path = v.path || null;
    if (path) { setCurrentPath(path); if (!await currentFileExists()) path = null; }
    loadDocument(cleanDoc(migrate(v.doc)), cleanMedia(v.media), v.title || null, path, v.handle, true);
    if (path) titleFromFile();
    saveSoon(); toast(path ? 'Visszaállítva – a módosítások még nincsenek a fájlba mentve.' : 'Visszaállítva – még nincs fájlba mentve.');
  } catch (e) { toast('A bemutató nem állítható vissza: ' + errText(e)); }
}
function busy(msg) { $('#busyMsg').textContent = msg || ''; $('#busy').hidden = !msg; }
async function doExport(kind) {
  closePops(); if (editing) exitEdit();
  busy('Exportálás előkészítése…');
  try {
    if (mathFailed()) throw new Error('a képletek megjelenítője nem indult el – indítsd újra a programot');
    await mathReady; await document.fonts.ready;
    const blob = kind === 'pptx' ? await buildPptx(doc, renderSlide, layoutOf, busy) : await buildPdf(doc, renderSlide, layoutOf, kind === 'pdfSteps' ? 'steps' : 'slides', busy);
    busy('');
    // formulas with a TeX error (exported as red TeX code) or not ready in time: said before the file is saved
    const iss = exportIssues();
    if (iss.length) {
      const br = iss.filter(x => x.broken), pd = iss.filter(x => x.pending), at = l => l.map(x => x.slide).join(', ');
      const parts = [];
      if (br.length) parts.push(`${br.reduce((a, x) => a + x.broken, 0)} hibás képlet van a bemutatóban (dia: ${at(br)}) – ezek a fájlban piros TeX-kódként jelennek meg`);
      if (pd.length) parts.push(`${pd.reduce((a, x) => a + x.pending, 0)} képlet nem készült el időben (dia: ${at(pd)}) – ezek kimaradnak`);
      if (!await confirmBox(parts.join('; ') + '. Elmented így is az exportot?', 'Mentés így is')) { setStatus(); return; }
    }
    const msg = kind === 'pptx' ? await saveExport(blob, doc.title, 'pptx', 'PowerPoint-bemutató') : await saveExport(blob, (doc.title || 'bemutato') + (kind === 'pdfSteps' ? ' (lépésenként)' : ''), 'pdf', 'PDF');
    setStatus(msg); toast(msg);
  } catch (e) { console.error(e); busy(''); toast('Az exportálás nem sikerült: ' + errText(e)); }
}
$('#bFile').onclick = e => showPop('popFile', e.currentTarget);
$('#expPptx2').onclick = () => doExport('pptx');
$('#expPdf2').onclick = () => doExport('pdf');
$('#expPdfSteps2').onclick = () => doExport('pdfSteps');
/* File menu (as in Matekos Doksi): a new presentation and the presentations opened from the "Megnyitás" submenu come in
   a window of their own in the desktop app – the one in this window stays as it is */
$('#fNew').onclick = async () => {
  closePops();
  if (isTauri()) { try { await openNewWindow({mode: 'new'}); return; } catch (e) { toast(errText(e)); } }
  newPresentation();
};
/* "Megnyitás" submenu: hover or click opens it – Browse (the open dialog) and the recently used presentations */
const openSub = $('#popOpenSub');
let openSubT = 0;
function hideOpenSub() {
  clearTimeout(openSubT);
  openSub.hidden = true;
  $('#fOpen').classList.remove('sub-on'); $('#fOpen').setAttribute('aria-expanded', 'false');
}
function showOpenSub() {
  clearTimeout(openSubT);
  if ($('#popFile').hidden) return;
  const rc = isTauri() ? recentFiles().slice(0, 8) : [];
  openSub.innerHTML = `<button class="pitem mitem" data-open="browse"><span class="cico">${svgIcon('folderOpen')}</span><span class="clbl">Tallózás a fájlböngészőből…</span></button>`
    + (rc.length ? '<div class="psep"></div><div class="ptitle">Legutóbbi bemutatók</div>' + rc.map(r => {
      const n = r.path.split(/[\\/]/).pop();
      return `<button class="pitem mitem" data-open-path="${esc(r.path)}" title="${esc(r.path)}"><span class="clbl">${esc(n.replace(/\.mprezi$/i, ''))}</span><span class="phint">${esc(homeDate(r.at))}</span></button>`;
    }).join('') : '');
  const fr = $('#fOpen').getBoundingClientRect();
  openSub.hidden = false;
  let left = fr.right + 4;
  if (left + openSub.offsetWidth > innerWidth - 8) left = Math.max(8, fr.left - openSub.offsetWidth - 4);
  openSub.style.left = left + 'px';
  openSub.style.top = Math.min(Math.max(8, fr.top - 4), Math.max(8, innerHeight - openSub.offsetHeight - 8)) + 'px';
  $('#fOpen').classList.add('sub-on'); $('#fOpen').setAttribute('aria-expanded', 'true');
}
$('#fOpen').addEventListener('pointerenter', showOpenSub);
$('#fOpen').addEventListener('click', e => { e.stopPropagation(); showOpenSub(); const b = openSub.querySelector('.pitem'); if (b && popByKey) b.focus(); });
$('#popFile').addEventListener('pointerover', e => {
  const it = e.target.closest('.pitem');
  if (it && it.id !== 'fOpen') { clearTimeout(openSubT); openSubT = setTimeout(hideOpenSub, 120); }
});
openSub.addEventListener('pointerenter', () => clearTimeout(openSubT));
openSub.addEventListener('click', async e => {
  const b = e.target.closest('[data-open], [data-open-path]'); if (!b) return;
  closePops();
  if (!isTauri()) { if (b.dataset.open === 'browse') doOpen(); else openRecent(b.dataset.openPath); return; }
  try {
    const path = b.dataset.open === 'browse' ? await pickPresentationPath() : b.dataset.openPath;
    if (path) await openNewWindow({path});
  } catch (err) { toast('A fájl nem nyitható meg: ' + errText(err)); }
});
$('#fImport').onclick = () => { closePops(); importPowerPoint(); };
$('#fSaveAs').onclick = () => { closePops(); doSave(true); };
document.querySelector('.splitdd').onclick = e => showPop('popSave', e.currentTarget);
$('#bSave').onclick = () => doSave(false);

$('#bPlay').onclick = () => startShow(cur);
$('#bZoom').onclick = e => showPop('popZoom', e.currentTarget);
$('#popZoom').onopen = () => { for (const b of $$('#popZoom [data-zoom]')) b.classList.toggle('on', b.dataset.zoom === String(zoom)); };
/** Set the zoom ('auto' = fit, or a percentage). `at` (screen point): that point of the slide stays under the pointer. */
function setZoom(z, at) {
  const r0 = stage.getBoundingClientRect(), k0 = scale;
  zoom = z === 'auto' ? 'auto' : Math.max(25, Math.min(400, Math.round(z)));
  $('#zoomLabel').textContent = zoom === 'auto' ? '' : zoom + '%'; $('#bZoom').classList.toggle('pct', zoom !== 'auto');
  fitStage();
  if (at && zoom !== 'auto') { const r = stage.getBoundingClientRect(); work.scrollLeft += r.left + (at.x - r0.left) / k0 * scale - at.x; work.scrollTop += r.top + (at.y - r0.top) / k0 * scale - at.y; }
  drawSelection(); drawBadges(); drawFind();
}
$('#popZoom').addEventListener('click', e => { const b = e.target.closest('[data-zoom]'); if (!b) return; closePops(); setZoom(b.dataset.zoom === 'auto' ? 'auto' : +b.dataset.zoom); });
/* Zoom at the pointer: Ctrl/⌘ + mouse wheel, Ctrl/⌘ + two-finger scroll and pinching on a touchpad.
   Windows (WebView2) and Chrome report a pinch as a wheel event with Ctrl; the Mac (WebKit) as gesture events. */
let zoomRun = null;                  // exact (not rounded) zoom while a wheel / pinch sequence lasts
function zoomBy(factor, at) {
  const pct = Math.round(scale * 100);
  if (!zoomRun || zoomRun.shown !== pct) zoomRun = {v: pct};
  zoomRun.v = Math.max(25, Math.min(400, zoomRun.v * factor));
  setZoom(zoomRun.v, at); zoomRun.shown = Math.round(scale * 100);
}
const zoomable = e => !sh && $('#home').hidden && e.target instanceof Node && work.contains(e.target);
window.addEventListener('wheel', e => {
  if (!(e.ctrlKey || e.metaKey) || !zoomable(e)) return;
  e.preventDefault(); e.stopPropagation();
  let d = e.deltaY || e.deltaX; if (e.deltaMode === 1) d *= 33; else if (e.deltaMode === 2) d *= 300;
  if (!d) return;
  zoomBy(Math.abs(d) >= 50 ? (d < 0 ? 1.1 : 1 / 1.1) : Math.exp(-d * 0.01), {x: e.clientX, y: e.clientY});   // a wheel notch: 10%; a touchpad: smooth
}, {passive: false, capture: true});
let pinch = null;
window.addEventListener('gesturestart', e => { if (!zoomable(e)) return; e.preventDefault(); pinch = Math.round(scale * 100); }, {passive: false, capture: true});
window.addEventListener('gesturechange', e => { if (pinch == null) return; e.preventDefault(); setZoom(pinch * (e.scale || 1), {x: e.clientX, y: e.clientY}); }, {passive: false, capture: true});
window.addEventListener('gestureend', e => { if (pinch != null) e.preventDefault(); pinch = null; }, {passive: false, capture: true});
$('#bExport').onclick = e => showPop('popExport', e.currentTarget);
let titleBusy = false;
$('#docTitle').addEventListener('keydown', async e => {
  if (e.key === 'Escape') { e.target.value = doc.title; e.target.blur(); return; }
  if (e.key !== 'Enter') return; e.preventDefault();
  titleBusy = true; const v = e.target.value; e.target.blur();
  if (!currentFileName()) { doc.title = v.trim() || 'Névtelen bemutató'; await doSave(false); }   // a new presentation: ask where to save it now
  else await renameFromTitle(v);
  titleBusy = false;
});
$('#docTitle').onchange = e => { if (!titleBusy && e.target.value.trim() !== doc.title) renameFromTitle(e.target.value); };
/* ---------- PowerPoint import ---------- */
let impHost = null;
async function waitMath(el) {
  await mathReady;
  for (let i = 0; i < 200 && el.querySelector('.math .mpending:not(.merr)'); i++) await new Promise(r => setTimeout(r, 25));
}
/** Render a text object off-screen exactly like on the slide; `cb(textRoot, left, top)` reads the layout. */
async function renderForImport(o, cb) {
  if (!impHost) {
    impHost = document.createElement('div'); impHost.className = 'slide imphost';
    Object.assign(impHost.style, {position: 'fixed', left: '-6000px', top: '0', width: W + 'px', height: H + 'px', transform: 'none', visibility: 'hidden', pointerEvents: 'none'});
    document.body.appendChild(impHost);
  }
  const fams = new Set([fontSet(doc.font).text]); if (o.font) fams.add(o.font);
  JSON.stringify(o.doc).replace(/MP ([a-z0-9]+)/g, (_, f) => fams.add(f));
  await Promise.all([...fams].map(f => loadTextFamily(f)));
  impHost.innerHTML = '';
  const el = objEl({...o, rot: 0, x: 0, y: 0}, 'thumb'); el.style.visibility = 'visible'; impHost.appendChild(el);
  await waitMath(el);
  try {
    if (cb) { const r = el.getBoundingClientRect(); return cb(el.querySelector('.txt'), r.left, r.top); }
    return el.firstChild.offsetHeight;
  } finally { impHost.innerHTML = ''; }
}
async function measureMath(tex) {
  if (!impHost) await renderForImport({id: 'x', type: 'text', x: 0, y: 0, w: 10, h: 10, size: 10, color: '#000', doc: emptyDoc()});
  const sp = document.createElement('span'); sp.style.fontSize = '100px'; impHost.appendChild(sp);
  await mathReady; await new Promise(res => renderInto(sp, tex, false, res));
  const r = (sp.querySelector('svg') || sp).getBoundingClientRect(); sp.remove();
  return {h: r.height / 100 || 1.2, w: r.width / 100 || 1};
}
/** A report (the lines are HTML built by the caller from escaped parts). */
function showReport(title, lines) { return alertBox(`<b>${esc(title)}</b>` + lines.map(l => `<br>${l}`).join(''), true); }
async function importPowerPoint(given) {
  if (editing) exitEdit();
  if (!given && !await okToReplace('Az importált fájl új bemutatóként nyílik meg; a mostani nem mentett módosításai elvesznek. Folytatod?', 'Importálás')) return;
  const f = given || await pickFile('PowerPoint-bemutató', ['pptx']); if (!f) return;
  busy('PowerPoint-fájl beolvasása…');
  try {
    const {importPptx, placeContent} = await import('./importPptx.js');
    const r = await importPptx(f.data, {onProgress: m => busy(m)});
    if (!r.doc.slides.length) throw new Error('nem találtam diát');
    // the boxes are laid out with the space after their paragraphs they will keep (0.3 em of their size, as before)
    for (const g of [r.doc.master, ...Object.values(r.doc.templates || {}), ...r.doc.slides].filter(Boolean)) for (const o of flatObjects(g.objects || [])) if ((o.type === 'text' || o.type === 'table') && o.spaceAfter == null) o.spaceAfter = Math.round(0.3 * (+o.size || 29.33) * PT * 10) / 10;
    document.documentElement.removeAttribute('data-lctx');   // list items 2 pt apart, as before (renderAll sets it back)
    await placeContent(r.doc, {renderText: renderForImport, measureMath, onProgress: m => busy(m), textJSON: r.textJSON, boxStyle: r.boxStyle, report: r.report});
    const d = r.doc;
    d.font = doc.font || DEFAULT_FONT; d.styles = defaultStyles(); d.styles.body.listCtx = false; d.title = f.name.replace(/\.pptx$/i, '');
    d.version = 5;                                 // the spacing is already the new one (nothing to convert)
    for (const s_ of d.slides) { const ids = new Set(flatObjects(s_.objects).map(o => o.id)); s_.anims = (s_.anims || []).filter(a => ids.has(a.target)); if (!s_.transition) delete s_.transition; }
    if (!Object.keys(d.templates).length) d.templates = PRESETS.ures.build().templates;
    for (const s_ of d.slides) if (!d.templates[s_.template]) s_.template = Object.keys(d.templates)[0];
    loadDocument(migrate(d), r.media, f.name.replace(/\.pptx$/i, '.mprezi'), null);
    sessionOpen = true; showHome(false); dirty = true; setStatus(); saveSoon();
    busy('');
    const rep_ = r.report, lines = [`${rep_.slides} dia beolvasva.`];
    if (rep_.formulas) lines.push(`Képletek: ${rep_.formulas} – ebből ${rep_.inline} a szövegbe illesztve, ${rep_.standalone} önálló képletdobozként.`);
    if (rep_.failed.length) lines.push(`<span style="color:var(--accent)">Nem sikerült átalakítani ${rep_.failed.length} képletet</span> (dia: ${[...new Set(rep_.failed.map(x => x.slide))].join(', ')}). Ezek a helyükön képként vagy piros „[képlet – írd be újra]” jelöléssel maradtak.`);
    if (rep_.skipped.length) { const c = {}; for (const x of rep_.skipped) c[x.what] = (c[x.what] || 0) + 1; lines.push('Kihagyva / egyszerűsítve: ' + Object.entries(c).map(([w, n]) => `${w} ×${n}`).join(', ') + '.'); }
    lines.push('Az eredeti PowerPoint-fájl nem változott. Mentéskor új .mprezi fájl készül.');
    showReport('PowerPoint importálása kész', lines);
  } catch (e) { console.error(e); busy(''); applyListCtx(); toast('Az importálás nem sikerült: ' + errText(e)); }
}
let editedNow = false;                 // changes made since the app started (a restored draft alone does not count)
/** Unsaved changes when the window is closed: save / quit without saving / stay. */
function quitBox() {
  return dialogBox('A bemutatóban nem mentett módosítások vannak. Mentsem kilépés előtt?',
    [{label: 'Mégse', value: 'stay'}, {label: 'Kilépés mentés nélkül', value: 'quit', cls: 'danger'}, {label: 'Mentés és kilépés', value: 'save', cls: 'primary'}], 'save', 'stay');
}
async function newPresentation() {
  if (!await okToReplace('Új bemutatót kezdesz. A mostani nem mentett módosításai elvesznek. Folytatod?', 'Új bemutató')) return false;
  if (editing) stopEditor();
  blankDoc(); doc.slides.push(newSlide('cimdia')); loadDocument(doc, media, null, null); saveSoon(); sessionOpen = true; editedNow = false; showHome(false); return true;
}
/* home screen (as in Matekos Doksi) */
function showHome(show) {
  $('#home').hidden = !show;
  if (show) {
    const f = currentFileName();
    // also an unsaved presentation that came back from the last session can be continued
    $('#homeResumeBox').hidden = !(sessionOpen || f || dirty);
    $('#homeResume b').textContent = f ? f.replace(/\.mprezi$/i, '') : (doc.title || 'Névtelen bemutató');
    $('#homeResume span').textContent = dirty ? (f ? 'nem mentett módosításokkal' : 'még nincs fájlba mentve') : sessionOpen ? 'megnyitva' : 'legutóbb megnyitva';
    $('#homeResumeBox').classList.toggle('unsaved', !!dirty);
    renderHomeLists();
  }
  else fitStage();
}
const homeDate = t => t ? new Date(t).toLocaleString('hu-HU', {year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}) : '';
/** Home screen lists: recoverable unsaved presentations and recently used files. */
function renderHomeLists() {
  const dr = recoverableDrafts(), box = $('#homeDrafts');
  box.hidden = !dr.length;
  box.innerHTML = dr.length ? '<h2>Nem mentett munka visszaállítása</h2>' + dr.map(d => `<div class="hrow"><button class="hitem" data-draft="${esc(d.id)}" title="Megnyitás ebben az ablakban"><b>${esc(d.title)}</b><span>${esc(homeDate(d.at))}</span></button><button class="hx" data-dropdraft="${esc(d.id)}" title="Elvetés">${svgIcon('xmark')}</button></div>`).join('') : '';
  const here = getCurrentPath(), rc = isTauri() ? recentFiles().filter(r => r.path !== here).slice(0, 6) : [], rb = $('#homeRecent');
  rb.hidden = !rc.length;
  rb.innerHTML = rc.length ? '<h2>Legutóbbi bemutatók</h2>' + rc.map(r => { const n = r.path.split(/[\\/]/).pop(); return `<div class="hrow"><button class="hitem" data-recent="${esc(r.path)}" title="${esc(r.path)}"><b>${esc(n.replace(/\.mprezi$/i, ''))}</b><span>${esc(homeDate(r.at))}</span></button><button class="hx" data-droprecent="${esc(r.path)}" title="Eltávolítás a listából">${svgIcon('xmark')}</button></div>`; }).join('') : '';
}
$('#home').addEventListener('click', async e => {
  const b = e.target.closest('[data-draft], [data-dropdraft], [data-recent], [data-droprecent]'); if (!b) return;
  if (b.dataset.draft) return openDraft(b.dataset.draft);
  if (b.dataset.recent) return openRecent(b.dataset.recent);
  if (b.dataset.droprecent) { forgetRecent(b.dataset.droprecent); renderHomeLists(); return; }
  if (await confirmBox('Biztosan elveted ezt a nem mentett bemutatót? Később már nem állítható vissza.', 'Elvetés')) { await dropDraft(b.dataset.dropdraft); renderHomeLists(); }
});
$('#homeVer').textContent = 'v' + APP_VERSION;
$('#homeNew').onclick = newPresentation;
$('#homeOpen').onclick = doOpen;
$('#homePptx').onclick = () => importPowerPoint();
$('#homeResume').onclick = () => { sessionOpen = true; showHome(false); };
let sessionOpen = false;            // a presentation was opened / created / continued in this session
/* colour theme: dark (default on every platform) or light; also the desktop window's own title bar */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('matekosprezi.theme', t); } catch (e) { /* ignore */ }
  $('#fTheme').innerHTML = `<span class="cico">${svgIcon(t === 'dark' ? 'sun' : 'moon')}</span><span class="clbl">${t === 'dark' ? 'Világos mód' : 'Sötét mód'}</span>`;
  if (isTauri()) import('@tauri-apps/api/window').then(m => m.getCurrentWindow().setTheme(t)).catch(() => {});
}
applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
$('#fTheme').onclick = () => { closePops(); applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); };
$('#fVer').textContent = 'v' + APP_VERSION;
$('#fUpdates').onclick = () => { closePops(); openLink('https://github.com/mr-kardos/matekos-prezi/releases'); };
/* a message at the bottom: long enough on screen to be read (longer messages stay longer, as in Matekos Doksi);
   a click closes it */
function toast(t, ms) {
  const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove('on'), ms || Math.min(10000, Math.max(3200, String(t).length * 65)));
}
$('#toast').addEventListener('click', () => { const el = $('#toast'); clearTimeout(el._t); el.classList.remove('on'); });
/* the error messages of the system, the file plugin or the ZIP library (often English) -> short Hungarian ones */
const ERR_HU = [
  [/forbidden path|not allowed on the scope|permission denied|access is denied|os error 5\b|EACCES|EPERM/i, 'a programnak nincs hozzáférése ehhez a fájlhoz vagy mappához'],
  [/no such file|cannot find the (file|path)|os error [23]\b|ENOENT|not found/i, 'a fájl nem található (lehet, hogy áthelyezték vagy törölték)'],
  [/disk (is )?full|no space|os error (39|112)\b|ENOSPC|quota/i, 'megtelt a lemez'],
  [/being used by another process|os error 32\b|EBUSY|locked/i, 'a fájlt egy másik program használja (zárd be ott)'],
  [/read-only|os error 19\b|EROFS/i, 'a hely csak olvasható'],
  [/end of data|corrupted zip|can't find end of central directory|is this a zip file|invalid signature/i, 'a fájl sérült, vagy nem a várt formátumú'],
  [/unexpected token|json|unexpected end of/i, 'a fájl tartalma nem olvasható (sérült vagy más formátumú)'],
  [/network|failed to fetch|timed? ?out/i, 'hálózati hiba'],
  [/invalid string length|allocation failed|out of memory|array buffer allocation/i, 'a fájl túl nagy a programnak (túl sok vagy túl hosszú videó)']
];
function errText(e) {
  const m = String(e && e.message || e || '').trim();
  if (!m) return 'ismeretlen hiba';
  if (!/[a-z]{3}/i.test(m) || /[áéíóöőúüű]/i.test(m)) return m;          // already Hungarian (our own messages)
  const hit = ERR_HU.find(([re]) => re.test(m));
  return hit ? hit[1] : m;
}


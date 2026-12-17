# Matekos Prezi 1.7.3

Presentation editor with live inline TeX, the twin of **Matekos Doksi**. Built with **TipTap**
(text editor), **MathJax 4** (formulas), **MathLive** (visual formula editor) and **Tauri 2**
(Windows/macOS app). The formula editor, `$…$` typing, pasted TeX, tables, lists and fonts are
the same code as in Matekos Doksi.

Each presentation uses one of 9 font sets (text font + matching MathJax 4 math font), chosen in the
top bar: TeX Gyre Bonum (default), Pagella, Termes, Schola, Latin Modern, New Computer Modern, STIX Two,
Fira Sans, DejaVu Serif. Every text font and math font was tested for the Hungarian letters ő ű Ő Ű (also
inside formulas, `\text{…}`, bold and italic); Computer Modern (MathJax "tex") and Asana Math failed and
are not offered. Switching the font set restarts the editor with the same presentation (MathJax picks its
math font at start-up). Slides are 1280 × 720 px
(16:9, exactly PowerPoint's slide size: 1 px = 9525 EMU = 0.75 pt).

## Installers without a terminal

See **HOW-TO-MAKE-INSTALLERS.md**: GitHub builds the Windows setup wizard and the Mac .dmg for you.

## Build the desktop app yourself

You build on the system you are targeting (Windows installer on Windows, Mac app on a Mac).
One-time setup: Node.js LTS, Rust (`rustup`), and on Windows the "Microsoft C++ Build Tools"
(Desktop development with C++); on macOS `xcode-select --install`.

```
npm install
npm run tauri build
```

The installer ends up in `src-tauri/target/release/bundle/`. Development with hot reload: `npm run tauri dev`.
Browser test version: `npm run build:web` → one self-contained `dist-web/index.html` (needs internet for MathJax).

## Features

* Text boxes, pictures, rectangles, ellipses, arrows; move (also by the ✥ handle), resize, rotate
  (right panel sliders), recolour, stacking order (buttons and drag-and-drop list).
* Text: Doksi editor – bold/italic/underline/strike, super/subscript, colour, highlight, headings,
  lists, line spacing, tables, formulas. `$…$` becomes a formula when the closing `$` is typed
  (live preview under the cursor); pasted `$…$`, `$$…$$`, `\(…\)`, `\[…\]` become formulas automatically.
* Templates (like PowerPoint's slide master): a master (background, logo, footer) and layouts with
  placeholders. New slides are created from layouts.
* Animations: entrance, emphasis and exit effects; on click / with previous / after previous;
  duration and delay; whole text or paragraph by paragraph (both can be combined on one object).
  Beúszás / Kiúszás (Fly In/Out) in 8 directions, Belebegés / Kilebegés (Float In/Out) up or down –
  exported as PowerPoint's own presets (2 with subtypes, 42 / 47).
* Slide transitions (Áttűnés, Áttűnés feketén át, Eltolás, Takarás, Felfedés, Törlés, Szétválás, Nagyítás)
  with direction and exact duration – exported as PowerPoint transitions (`p14:dur`), previewed in the app.
* Saving: "Mentés" writes the presentation's own file (asks only the first time), "Mentés másként" writes a new
  file and leaves the previous one unchanged.
  Coloured sequence numbers on the slide (can be hidden) and a timeline in the right panel.
* Layers: show/hide (eye) and lock each object, drag to reorder, group / ungroup.
* Colours: every colour picker has white, #D8D8D8, black and #DA291C, the colours saved in the presentation
  (`doc.colors`, stored in the .mprezi file), a custom colour with OK / Mentés (save to this presentation)
  and an eyedropper (the browser's own where available, otherwise picking from a picture of the slide).
* Template builder: automatic slide number and date fields (master or layouts); text styles for headlines
  and normal text (size, colour, bold, italic) that update the placeholders and new text boxes.
* Home screen (new / open / continue), in-app confirmation before deleting a non-empty slide or starting a
  new presentation, ↑/↓ to move between slides.
* Built-in templates: Üres (default of every new file), Elearning and Maraton (`src/presets/*.mprezi`: opening,
  content and closing slide types); Elmélet is shown locked until it is finished.
  Applying a template keeps the slides' content.
* PowerPoint import (Fájl → PowerPoint importálása): slides, layouts and backgrounds, text with fonts / colours /
  sizes / lists, shapes, pictures, tables, groups, animations and transitions. MathType and Equation Editor 3.0
  objects are decoded (MTEF, `src/prezi/mtef.js`) into editable TeX and put into the text where the old slide left
  room for them (runs of spaces or tabs, a text box split in two, a formula at a line end); otherwise they become
  formula boxes of the same size. A report lists what could not be converted.
* Clipboard: objects and whole slides (select the slide in the left panel) can be copied / cut / pasted
  between slides, presentations and Matekos Prezi windows; pictures and text paste from other programs;
  pictures, text, layer rows and slide thumbnails can be dragged into another window.
* Pictures: crop (undoable), replace; every object has an opacity setting (also imported / exported).
* Find and replace (Ctrl/⌘+F) across all slides.
* Formulas take the font of the text around them (math-capable fonts use their own math letters, each through
  its own MathJax document in the page (loaded on first use, with its own queue); other fonts use the presentation's) and its boldness.
* Formatting a selected, closed text box applies to all of its text and formulas; opening it turns the box
  formatting into ordinary formatting of the text, so parts can then be changed one by one.
* Comments (right panel, as in Matekos Doksi): on selected text, on objects, or on the slide; replies, done,
  hide marks; saved in the file (older files simply have none).
* Lists as in Matekos Doksi: the text starts 0,8 cm after the symbol (where the next level's symbol stands), start
  numbers, Tab / Shift+Tab change the level next to the symbol or with several items selected, otherwise Tab inserts
  a tabulator; tab stops per paragraph (left / centre / right, dotted or line leader).
* Spell checking (Hunspell WebAssembly + Magyar Ispell, public/spell), eye mode (formatting marks, and objects that
  would jump between neighbouring slides), the app's own right-click menu, closable left panel.
* Template files: Matekos Prezi Sablon (.mpsab) – save, import, update; opening one from the system starts a new
  presentation with it.
* Formula editor: "Kedvencek" tab with the user's favourite buttons (kept by the app for every presentation).
* The title box always shows the file name: Save as, renaming in the title box (renames the file) and files
  renamed outside the app stay in step.
* Videos (MP4 recommended): start on click / automatically, trimming, crop, rounded corners; played in the
  slideshow and exported to PowerPoint (video file, trim, play command in the timing).
* Lines: arrow heads at both ends; solid / dashed / dotted / dash-dot outlines; rounded corners for polygons
  and pictures (PowerPoint: rounded-rectangle picture geometry).
* Formulas may break into lines at the edge of their text box (per formula; MathJax inline line breaking).
* PowerPoint import: charts, SmartArt and EMF/WMF pictures become marked boxes of the same size and position.
* Slideshow preview inside the app.
* Safety (1.4.5): every window keeps its own automatic draft (pictures and videos are stored once, not with every
  change); unsaved presentations of windows that are no longer running can be restored from the home screen; saving
  writes a temporary file first and then swaps it in, so an interrupted save cannot damage the previous version.
  The home screen lists the recently used presentations (desktop app).
* Reviewing (1.4.6): comments and replies carry the reviewer's name (typed once in the comments panel, kept by the
  app); the panel can list only the open comments and step to the next / previous open one; slide thumbnails show the
  number of open comments (a click opens the first one); copies of slides and objects never share comments with the original.
* Editing (1.4.7): snapping also when resizing and when moving several or rotated objects (Alt switches it off);
  Ctrl/⌘+D duplicates every selected object together with its animations; grouping / ungrouping asks before
  animations are removed; find also looks into the TeX code of formulas (search only – replace never changes a formula);
  zoom with Ctrl/⌘ + wheel or a touchpad pinch and Ctrl/⌘ + plus / minus / 0 (fit); typing in a text box makes undo
  steps of its own, so Ctrl/⌘+Z after leaving the box goes back step by step.
* Formulas part by part (1.4.8): an animation of a text box can also reveal its formulas in parts ("Képletek
  részenként is" in the animation's settings) – a new step starts at every new row (`\\`) of a multi-line formula,
  after a wide space (`\quad`, `\qquad`) and after an implication arrow (⇒, ⇔; `\Rightarrow`, `\implies`,
  `\iff`, …). Exported to PowerPoint / PDF as one picture per part with the chosen effect; the in-app preview
  fades the parts in. Slideshow: Home / End jump to the first / last slide, a number + Enter to that slide.
  Slide thumbnails are redrawn only when their slide changed.
* 1.4.9: zooming with Ctrl/⌘ + two-finger scroll and with a touchpad pinch (Windows and Mac); a profile icon in the
  reviewer's own colour before the names in the comments. Automated tests (`npm test`, in `tests/`): where formulas
  are cut into parts and that the markers do not change their layout, animation order, automatic drafts and recovery.
* 1.5.0 (no change in the app itself – the built app is byte for byte the same as it would be without the split): the
  editor's code, formerly one 250 KB file, is in `src/prezi/main/`, one file per topic (rendering, pointer, ribbon,
  files, …). `src/prezi/main.js` lists them and `vite.config.js` joins them into one module when building, so
  they still share one scope. `npm test` also checks that no part is forgotten and that no file uses a name that
  does not exist (ESLint).
* 1.5.1 – text and checking:
  * lists: the symbol takes the size and colour its item's text starts with; the indent buttons do what Tab /
    Shift+Tab do; only `- ` starts a list while typing (`+ ` and `* ` do not); lists pasted from Word, PowerPoint
    or the web stay lists, with their levels (`src/prezi/paste.js`);
  * text formatting (font, size, colour, bold…, alignment, lists, spacing) works on every selected text box at once;
  * typing: `"` becomes „ or ”, `--` becomes – (not inside a `$…` formula; Backspace undoes the correction);
  * eye mode: also reports nudged placeholders, members of groups and the same text with a different look; a click
    on a report fixes it; text that leaves the slide is marked in red; the thumbnails show the number of reports;
  * PDF export: an invisible text layer over the outlines – the text can be searched, selected and copied (a
    formula's hidden text is its TeX code);
  * home screen: "continue" looks like the recent files; the "new version" notice has a red outline.
* 1.5.2: eye mode – for every selected text box, green labels at the end of its paragraphs show the space before /
  after that is not 0 and a line spacing that differs from the template's; formula editor – the "Egyéb" tab holds
  Space, Nagy space (`\quad`), Óriás space (`\qquad`) and the frame (`\boxed`).
* 1.5.3: the spacing labels also appear in tables, for the column the cursor is in.
* 1.5.4: formula editor – the Space and Óriás space buttons show their names.
* 1.5.5:
  * "⋯ További funkciók" (end of the ribbon): "Minden lépés külön diára" and "A lépések egy diára, animációval" – the
    click steps of the slides become slides of their own (no slide transition between them; a step's effects start
    when its slide appears), or consecutive slides that are steps of one another become one slide with click
    animations. Asked first; one undo step. The slideshow looks the same either way (checked screen by screen; only
    the slide / step counter differs). Slides with a video are left as they are. Code: `src/prezi/steps.js`, with
    two additions to the animation model: `pieces` (only some pieces of a box revealed in parts) and `pre` (applied
    before the slide is shown);
  * ribbon as in Matekos Doksi: one alignment button with a menu (its icon shows the alignment in effect, highlighted
    for every alignment but left), then paragraph, tab stops, the lists, and the two indent buttons;
  * left panel: the transition button is the size of the others, without an arrow, with a clearer icon; the four
    buttons stay in one row;
  * no extra empty line under a list at the end of a text box (files saved before lose the one that was added);
  * the eye button is called "Lektor mód".
* 1.5.6:
  * steps: a text box revealed paragraph by paragraph is cut up too – every step slide has the box with only the
    paragraphs / list items it shows; the other way round, the same text box growing paragraph by paragraph on
    consecutive slides becomes one box with one "by paragraph" effect (checked screen by screen in the slideshow,
    both ways);
  * the indent buttons move by 0.8 cm;
  * Lektor mód: the labels of indents, spacing and line spacing follow the size of the text they belong to.
* 1.5.7:
  * merging steps finds the step slides that only add to the slide before: text boxes are compared without the
    settings that are only written in some files (null / false), and a box that grows in any other way – text added
    inside a list item or at the end of a paragraph, a box made wider – is changed at the click (the old box goes,
    the new one comes in the same moment, exactly as the change of slides looked); a slide that takes something away
    or changes it is not a step;
  * left panel: the buttons under the selected slide are as wide as the slide – they go into more rows when the panel
    is narrow.
* 1.5.8: merging steps makes one text box of a box that grows from slide to slide (it continues the box before
  paragraph by paragraph – also a paragraph added inside a list item –, at any width: the merged box has the last
  width): the box is revealed piece by piece, never two boxes on top of each other, and nothing is made to disappear.
  New piece kind `byParagraph: 'deep'`: every paragraph is a piece, also inside list items (used when a step ends in
  the middle of a list item).
* 1.5.9: the animation numbers on the canvas: one number for every click an object has effects at (pieces that
  appear together: one number), following numbers as one range; a file with effects older versions do not know
  says which version it needs (`minVersion`), and an older version warns when opening it.
* 1.6.0:
  * safety: a presentation or template file from someone else is checked before use (colours, ids, numbers and
    media names that would end up in the page as markup are dropped – `src/prezi/sanitize.js`); content security
    policy; the desktop app may read and write only the files the user chose (persisted scope); saving is atomic in
    Rust (temporary file, flushed, renamed – never an unsafe fallback), warns when another window or program changed
    the file since, and keeps edits made during the save dialog unsaved; "quit without saving" really discards (the
    next start reopens the file as it is on the disk); a file from a newer version asks before opening, keeps its
    `minVersion`, and text this version does not know is shown with a notice, never edited and saved unchanged; one
    missing picture no longer blocks the whole file; autosave failures stay visible; dialogs start on the safe button
    (Enter presses the focused one), queue and keep Tab inside; errors in Hungarian; longer messages stay longer;
  * formulas as in Matekos Doksi: Hungarian TeX error messages (red TeX on the slide, the reason in its tooltip and
    under the formula editor's preview; the export asks before saving broken or unfinished formulas, and draws a
    broken one as red TeX instead of leaving it out), primes and degrees, brackets that grow with their content
    (`src/texfix.js` – the formula parts of animations are never cut inside such a pair), integral limits above and
    below, upright Greek and STIX Two Greek with Bonum, bold inside environments; the formula editor's "Többsoros"
    tab, Shift+Enter for a new row, preview in the formula's real font and weight; `$…$` takes the formatting it is
    typed in;
  * paste: Word equations, MathType objects from Word (clipboard RTF, also on the Mac), MathML of web pages,
    `\begin{align}…` and other environments, super- and subscripts; Word / Excel / OneNote text pasted into an open
    text box stays in that box; a formula copied out of the app carries its `$TeX$` (Word, e-mail…);
  * PowerPoint import: equations of PowerPoint's own equation editor become formulas, merged table cells, links, slide
    number and date fields; export: links (PDF link areas; in PowerPoint the picture opens its first link), characters
    the text font lacks are drawn from STIX Two / DejaVu, the PDF text layer of rotated boxes; links open in the
    slideshow;
  * editing: "Számozás újrakezdése" works; Ctrl+Z inside a text box goes on past the box's own steps; typing while a
    box is selected goes into the box; Lektor mód reports text boxes that grew over each other; Ctrl/⌘ + ↑ / ↓ moves
    the current slide; Esc closes popups and menus (arrow keys move in them); help and shortcuts (F1, Ctrl+/, Fájl
    menu); Ctrl+N; Ctrl+Shift+H superscript (⌘+H hides the app on a Mac); zoom on a Hungarian keyboard; one name for
    each thing (elrendezés, kettőzés, lejátszás, Sorrend); deleting a comment with replies asks first;
  * development: `npm run lint`, `npm run test:app` (the whole app in a headless Chrome, older presentations opened
    and saved without loss – also your own with `MPREZI_COMPAT`), the **Tests** workflow on every push, the installer
    build only after lint and tests, `npm run set-version`, `.gitignore`, no known vulnerable dependency.
* 1.6.1:
  * signs typed as text (`= + − < > ≤ ≥ ≠ ° ′ ″ ( ) [ ] · ∈ → …`) are drawn with the glyphs of the formulas, and a space
    next to them is as wide as in a formula (`src/symbols.js`, `src/editor/symbolSpacing.js` – from Matekos Doksi's math
    kit); Greek in Bonum text comes from STIX Two, upright also in italic text; the PowerPoint / PDF export draws them the
    same way;
  * the recent presentations on the home screen open again (files from before 1.6.0, which the app had no access to
    any more – it may reach its own remembered .mprezi / .mpsab files again, nothing else).
* 1.6.2:
  * signs typed without spaces ("a=1", "3x+2=8") get the room TeX gives them in a formula: a thick space beside a
    relation, a medium one beside a binary operation, none for the sign of a number (−3, y=−3) or between two
    relations (<=) – only the look changes, the text stays as it was typed;
  * the cursor keeps its height at a space and the lines below no longer jump when a space is typed (every space at the
    end of a text was taken for one next to a sign, and the space fonts had other line metrics than the text font).
* 1.6.3:
  * space after paragraphs: 0 by default in new presentations (`paraGap` of the presentation); presentations made
    before keep their 0.3 em; the paragraph dialog shows the space really drawn, as Lektor mód does;
  * Lektor mód: the ¶ of a paragraph that ends in a formula stands after the formula (the rightmost piece of its last
    line; a taller piece – an exponent – no longer left out), and the marks follow when a font arrives later.
* 1.7.0 – the look and the text editing of Matekos Doksi:
  * home screen, File menu (with an "Open" submenu of the recent presentations), Export menu and the folding
    "Sablonok" box as in Matekos Doksi; New and a recent presentation open in a new window;
  * text boxes edit exactly like Doksi: its editor modules (`src/editor/` – lists, tables, formulas, sign spacing), its
    formula drawing (the real ° glyph, centred brackets, growing absolute-value bars, Hungarian intervals, even operator
    spacing in broken and justified formulas), its formula editor (broken TeX refused with the reason), punctuation that
    never starts a line alone, Ctrl/⌘+Shift+Space for a no-break space, "1. a)" on one line, its tab stops and spell
    check rules (x-szel, 5-től, sin…);
  * paragraph spacing as in Doksi: line spacing 1.25 and space before / after; the text styles (Cím, Alcím, Szöveg) get
    space before / after, "no space between paragraphs of the same style" and "no space between list items"; older
    presentations are converted once on opening (file format 5: the hidden gap under paragraphs and a larger line
    spacing become space after), so their slides keep their look; files with the new spacing need 1.7.0;
  * Lektor mód as in Doksi: its marks, labels and colours (grown with the text), its menu (text formatting, paragraph
    formatting, formulas highlighted), the edited paragraph redrawn at once while typing; the slide's own reports stay.
* 1.7.1:
  * Lektor mód: text boxes over each other are no longer reported; the labels grow with the text only up to the size
    of 20 pt text (the space and ¶ signs keep growing); the paragraph labels (indents, spacing) only on the selected or
    edited box, beside it, also past the slide's edge – fitting to the window leaves room for them, the same on every
    slide; a slide that is an unchanged copy of the one before it is reported (on the slide and its thumbnail);
  * a click after the end of a line with a formula puts the cursor at the end (it went right after the formula);
  * Ctrl+H / Ctrl+L work in an opened text box (superscript / subscript were switched on and straight off);
  * search (Ctrl/⌘+F) moved into the "További funkciók" menu; the ribbon's labels stand level with their icons; the
    template editor's "Speciális mezők" (was "Helykitöltő, mező") stands before "Szöveg";
  * template editor: the + button has no text, the options under the selected layout are as wide as its picture, the
    close button follows the left panel's width; the left panel has 15 % less room beside the slide pictures;
  * right-click in a table: "Táblázat törlése".
* 1.7.2:
  * Paragraph popup: a list item's space before / after is the one really drawn (2 pt between items in older files),
    the same as Lektor mód shows;
  * Template editor: the master and the layouts stand in the middle of the left panel;
  * Lektor mód: less room left beside the slide when fitting to the window.
* 1.7.3:
  * formula editor: only names that stay words are converted while typing (function names such as `sin`, `tg`,
    `lg`, `log`, `lim`, `max`; `dx`; the units `mm`, `cm`, `dm`, `km`, `kg`, `dkg` as upright text) – no Greek
    letters, symbols or structures from typed names any more; `<=` → ≤, `>=` → ≥;
  * formula editor: a letter typed in an index or exponent is no longer joined with the letter before it (`p_i`
    no longer becomes π); MathLive's `\imaginaryI`, `\exponentialE`, `\differentialD` and `\differencedelta`
    are written and drawn as plain TeX (they showed as red TeX);
  * formula palette: the two "…" buttons moved to Egyéb, with a new "Álló szöveg" (upright text, `\text`) button
    (→ at its end goes back to the formula); the three bracket buttons have their names; ° also among the Greek letters.
  * formula editor: a Mértékegységek tab (lengths, areas, volumes, capacities, masses, times, km/h, m/s, °C, Ft) – units
    are upright text after a space (`\text{ cm}`), typed or from the buttons; typed `ml`, `lnko`/`LNKO`, `lkkt`/`LKKT`;
    new signs: ‰, repeating decimals (a dot over the digit), ℝ₀⁺, ℤ₀⁺, ⇏, ∎, ∦; the text button is "Szöveg";
  * an angle is always drawn as ∢ (`\angle` and `\measuredangle` too, also in older files);
  * unsaved changes when closing: Mégse, Kilépés mentés nélkül, Mentés és kilépés – only the last one red.
  * the constants e and i are always plain italic letters: `\mathrm{e}`, `\mathrm{i}` (also in pasted TeX and older
    formulas) and MathLive's `\exponentialE`, `\imaginaryI` become e, i;
  * "Frissítések keresése" in the File menu is light red while a newer version is out; the update links open the
    latest release (`…/releases/latest`).

## Export

* **PowerPoint (.pptx)** – every text box, formula and shape is placed on the slide as an SVG picture
  (with a PNG copy for viewers without SVG support), drawn from the very same font files, so it looks
  identical everywhere without installing fonts. Animations are PowerPoint's own preset effects in the
  slide timing tree, so they play in PowerPoint's slideshow. Paragraph-by-paragraph text is exported as
  one picture per paragraph. (Text is not editable in PowerPoint – by design.)
* **PDF** – vector, one page per slide (final state) or one page per click step.

Code: `src/prezi/export.js`. Text layout is taken from the rendered slide (every glyph at the position the
browser placed it), so the export always matches the editor.

## File format

`.mprezi` is a zip: `manifest.json` (master, layouts, slides, animations; text as TipTap JSON) and
`media/` (pictures). Older prototype files are converted when opened (`src/prezi/model.js`).

## Fonts

Text fonts: `src/fonts/families/<name>/{r,b,i,bi}.(ttf|otf)`; math fonts: the `@mathjax/mathjax-<name>-font`
packages (copied into `public/mathjax/fonts` at build time).

| Set | Text font | Licence |
|---|---|---|
| bonum, pagella, termes, schola | TeX Gyre (GUST e-foundry) | GUST Font License |
| modern | Latin Modern Roman | GUST Font License |
| newcm | New Computer Modern | GUST Font License |
| stix2 | STIX Two Text | SIL Open Font License |
| fira | Fira Sans | SIL Open Font License |
| dejavu | DejaVu Serif | Bitstream Vera / DejaVu licence (free) |

Other text fonts (no math version – formulas next to them use the base font's math): Liberation Sans/Mono
(OFL), Carlito (OFL), Caladea (Apache 2.0), Roboto (Apache 2.0), Open Sans (OFL), Lato (OFL), Montserrat (OFL),
Inter (OFL), Noto Sans/Serif (OFL), Linux Libertine (OFL/GPL), Ubuntu (Ubuntu Font Licence), Atkinson
Hyperlegible (OFL), Comic Neue (OFL), JetBrains Mono (OFL). All four styles, Hungarian letters checked; the files
are subset to Latin, Greek and common symbols.

Licence texts: `fonts-official/`.

# Code Review — Magic ReWrite

A Wails (v2, Go) desktop app for Windows. Reviewed and remediated between
2026-09-04 and 2026-12-13. This file records how the app is put together
and why, what was found and fixed, what was left alone and why, and notes
for whoever is next. The README describes the app itself.

## The desktop shell

### Shape

The interface is `frontend/` (`index.html`, `css/`, `js/`, `vendor/`),
embedded in the executable with `go:embed` and shown by WebView2. It has no
build step, so `wails.json` names no frontend install or build command, and
the generated bindings go to `build/wailsjs/` (ignored), not into
`frontend/`. The page calls Go through `window.go.main.App` directly.

Go does one thing: `SaveDocx` in `app.go`. Everything else stays in the
page, because it already worked there and is what the 239 node checks test.

- **Saving.** Tried first without Go, in a build with no bindings: the
  page's `<a download>` does work inside WebView2, but it writes
  `<name>_revised.docx` straight into the Downloads folder with no chance
  to choose where. So Download hands the bytes to `SaveDocx`, which shows
  the Windows Save dialog (offering the same name, `*.docx` filter), adds
  `.docx` when the name typed has none, and writes through a temporary file
  renamed into place. A failed write shows a message box (the page has
  nowhere to show an error) and leaves any existing file untouched.
  Cancelling resolves to `""`, and the button returns to the label it had.
  Bytes cross as base64, the JSON form of Go's `[]byte`. Without a Go side
  (jsdom, the Chrome suite) `save.js` falls back to the anchor, so those
  suites run unchanged.
- **Opening.** The page's own `<input type=file>` shows the Windows Open
  dialog in WebView2, from the button and from Ctrl+O (both checked in the
  built app). No Go needed.
- **Drag and drop.** Wails' runtime calls `preventDefault` on file drags
  over the whole window, so a stray drop cannot navigate the WebView, and
  leaves the page's own handler on the document pane working.
  `EnableFileDrop` stays off; the page reads the dropped file itself.
- **Right-click.** `EnableDefaultContextMenu: true`. Wails' runtime then
  shows WebView2's menu only on editable or selected text (its
  `--default-contextmenu: auto`), so the paste canvases have Paste and the
  rest of the window has nothing to reload or print with.
- **Font.** The interface asks for Aptos, then Nunito. Nunito ships in
  `frontend/vendor/fonts/` (the variable font from
  `@fontsource-variable/nunito` 5.3.1, five subsets, upright and italic,
  under the family name the stylesheet already uses), so the app makes no
  network request at all and looks the same offline. A test holds the files
  byte-identical to the pinned package.
- **Window.** Opens maximised (1280×800 when restored), on the page's own
  background colour, so there is no white flash. The icon is Twemoji's
  detective (CC-BY 4.0).
- **Executable.** `build/bin/magic-rewrite.exe`, 13 MB, one file: Wails'
  Go WebView2 loader is compiled in, so nothing sits beside it.

### Look

Checked in headless Chrome at 1100×530 and 1920×950, empty, with the
reference document open, and on the Insert tab with a revision pasted:
the interface drawn with the bundled Nunito is pixel-identical to the same
interface drawn with the Nunito Google Fonts serves, except for the Insert
tab's pulsing dot and the ribbon's rounded corners mid colour-transition,
both animations caught at a different frame. The built app was checked at
1100×530 on both tabs and maximised at 1366×720, and matches.

Not checked inside the app at 1920×950: the display here is 1366×768 and
Windows will not size a window past it. WebView2 is the same Chromium
engine the 1920×950 comparison ran in.

### Tests

- `npm test`: 239 checks, about 20 s. Two jsdom cases cover the Go side:
  Download hands the pipeline's exact file to `SaveDocx` as base64, and a
  cancelled dialog leaves the button as it was. `vendor.test.mjs` has four
  checks for the font, and the "only its own files" case covers scripts,
  stylesheets and fonts.
- `go test ./...`: 11 tests of `SaveDocx` and its helpers, with the dialog
  and message box replaced: writes where the dialog says, cancel writes
  nothing, dialog errors pass through, the extension is added, an existing
  file is replaced with no temporary left behind, non-zip data is refused
  before any dialog, a failed rename is reported and changes nothing, names
  with path separators or reserved characters are cleaned.
- `npm run test:browser`: 8 checks in headless Chrome, including that no
  request leaves loopback and that the interface is drawn in the bundled
  Nunito.
- `npm run test:app`: 8 checks against the built exe. See below.

### Why the in-app suite uses UI Automation

The other desktop apps in this archive are driven over WebView2's DevTools
port. That is not possible here. Wails v2 exposes no option for WebView2
browser arguments, and its Go WebView2 loader (`go-webview2`,
`webviewloader/env_create.go`) deliberately sets every `WEBVIEW2_*`
environment variable to empty before creating the environment, which also
disables the registry overrides. So `--remote-debugging-port` cannot reach
WebView2 by any route.

`tests/app/drive.ps1` drives the window through Windows UI Automation
instead, as a user would. WebView2 exposes each element's `id` as its
AutomationId and its `class` as its ClassName, which is how buttons and
canvases are found. Two things needed care:

- The Open dialog belongs to WebView2's browser process, and UI Automation
  lists its controls without patterns. `tests/app/FileDialog.cs` sets the
  file name with `WM_SETTEXT` and presses Open/Save/Cancel with a posted
  `BM_CLICK`; a bare `WM_COMMAND IDOK` is ignored by the dialog. WebView2
  also keeps a hidden, untitled `#32770` under the window, which the driver
  skips.
- Open Document is on screen before the page's script has wired it, so the
  driver presses it until the dialog appears.

It covers: Open dialog, extraction, each canvas's copy button and the
clipboard, Ctrl+V into the Insert canvases, Download and the Save dialog's
offered name, the saved file's `document.xml` against the pipeline, every
cited paragraph revised, and Download → Cancel writing nothing.

### Not verified

- **A real drag from Explorer.** That needs the mouse; the code path is the
  page's (tested in jsdom and Chrome) plus Wails' `preventDefault`, read in
  its source.
- **The save-failure message box** is tested with the box replaced; it has
  not been seen on screen.
- **The in-app suite on GitHub's Windows runner** depends on that runner
  having an interactive desktop, which it does; if it ever stops passing for
  no code reason, look there first.

## Defects found and fixed in review

Each with a regression case that failed on the code before its fix.

1. **Cited paragraphs were never revised.** In any section of two or more
   paragraphs, a paragraph carrying an in-text citation kept its wording in
   the saved file and the preview: the writer looked paragraphs up by their
   raw text, which still carries the citation, while the extracted line had
   it stripped. On the reference document, 0 of 12 cited paragraphs were
   revised. One `matchKey()` is now used by writer, preview and alignment;
   that exposed and fixed a double restore of every citation.
2. **Paragraphs containing `&`, `<`, `>`, or Word's non-breaking or soft
   hyphen were not revised in the saved file.** The writer compared escaped
   `<w:t>` text with mammoth's decoded text.
3. **Word refused the saved file** when a revised paragraph began or ended
   with a hyperlink, tracked insertion, content control or smart tag: the
   run surgery dropped one of a wrapper's tags. Now every text run is
   removed wherever it is and the new run goes where the first one was. A
   paragraph that is not one balanced `<w:p>` (a text box) is left alone.
4. **Soft line breaks glued words together** ("blocksecond"): mammoth
   reports `break`, not `lineBreak`.
5. **A Word tab glued words together** and split preview from saved file.
   A tab is now a space in extraction and in the writer, which matches only
   a run's bare `<w:tab/>`, never a tab stop.
6. **Paragraphs holding a symbol-font character, or a simple field, were
   never revised in the saved file.** The writer now reads `<w:sym>` as
   mammoth does (resolved against the placed keys) and leaves a
   `<w:fldSimple>` result out of the text it compares.
7. **Non-Latin text could not be revised:** `tokenSet()` kept only
   `[a-z0-9]`.
8. **Nested tables were rewritten:** a table's range ended at the inner
   table's `</w:tbl>`.
9. **Canvases exceeded their word budget:** the oversized-section fallback
   split at `\n\n`, which sections do not contain.
10. **The Insert tab went stale** after a Free/Paid switch, a re-extract or
    a second document: old paste canvases stayed on screen with text the
    app had discarded, and Download did nothing.
11. **Opening an unreadable file** set it as the current file before mammoth
    tried it, leaving the previous document's extraction under its name.
12. **Dates and ISBNs were rewritten as ranges:** `2025-08-16` became
    `2025–08–16`.
13. **Three badges were missing a space** ("headingsstripped"). *This changed
    on-screen text*; recorded in the archive's `CLEANUP-LOG.md`.

mammoth and JSZip are vendored, pinned exactly, and held byte-identical to
the npm packages the tests run.

## Left alone, and why

- **Download re-enables itself 2.5 s after a save**, whatever happened in
  between; closing the document in that window leaves it enabled. The
  label it returns to reads "Download .docx", while the page starts with
  "Download docx". Both are the interface as it is; not changed.
- **Citations placed by sentence index.** A rewrite that splits or merges
  sentences can put a citation on the wrong clause. Documented; solving it
  needs sentence alignment.
- **Reference-manager fields** (Zotero, Mendeley, EndNote): the field is
  left empty and the citation restored as plain text, so a field refresh in
  Word may add it again. Reasoned from the surgery, not tested in Word.
- **Low similarity threshold (0.08)** in matching by wording: with a partial
  paste, a piece whose own block is claimed can take an unrelated block.
  Only matters when a canvas's line count differs.
- **The bibliography heuristic in `skP`** and the table-cell deduplication
  can drop a body paragraph that looks like a reference entry or repeats a
  table cell. Not demonstrated to bite.
- **The TOC-line check in `skP`** (`/\t\d+$/`) can never match, since no tab
  reaches it; TOC entries are skipped by style.
- **`w:cr` and `w:ptab`** are dropped by mammoth, gluing the words either
  side. The writer agrees, so the paragraph is still revised.
- **Phone numbers like `555-1234`** become en-dash ranges; they cannot be
  told apart from `10-20`.
- The DOM ids `humanized*` stay as they are (interface).

## Notes for whoever is next

- Nothing has been opened in **Word**. Output is checked with xmldom and read
  back by mammoth, but Word validates more strictly. The ten minutes worth
  spending: revise a document with a hyperlink at the start of a paragraph
  and a tracked change, and open the saved file in Word.
- To add a regression case, put it in `cases.mjs` or `app-cases.mjs` with
  `regression: true` and run it against the unfixed code first.
- `tests/helpers/app.mjs` has two jsdom workarounds (images never load;
  JSZip's `setImmediate` polyfill never fires under jsdom's `postMessage`).
  Neither is an app bug.
- Run `npm run test:app` with hands off the keyboard: it brings the window
  forward, sends Ctrl+V and overwrites the clipboard.
- After a Wails upgrade, check `go-webview2` still blanks the `WEBVIEW2_*`
  variables; if a browser-arguments option appears, the in-app suite could
  move to the DevTools protocol like the others.

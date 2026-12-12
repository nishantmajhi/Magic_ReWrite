# Code Review — Magic ReWrite

First reviewed 2026-09-04. Remediated 2026-09-30 on branch `cleanup/2026-09-30`
(not pushed). The author's update was imported and brought up to standard on
2026-11-28, on `cleanup/2026-11-28` (not pushed); that pass comes first below.
The 2026-09-30 record follows it, then the original findings and checklist.

## 2026-11-28: the author's update, imported and checked

The author's GitHub download of 2026-11-19 (`Magic_ReWrite-main.zip`) was
imported untouched as the first commit on the branch. It places revised lines
by their recorded position instead of by wording (`placement.js`), replaces
Re-extract with **Extract Highlighted** (`highlight.js`), replaces Re-combine
with **Refresh Locations**, and adds four test files. The ignored
`tests/scenarios/*/actual_output*.docx` were confirmed to be what each
scenario run writes (gitignored since 2026-09-30) and are not in any commit.

### Fixed

Each with a regression case that failed on the commit before the fix.

1. **A Word tab glued words together and split preview from download.**
   `gtxt()` returned nothing for mammoth's `tab` element, so "Step
   one:<Tab>mix" was extracted as "Step one:mix". The writer read it the same
   glued way and still found the paragraph, but mammoth writes the tab into
   its HTML, so the preview did not, and showed that paragraph unrevised while
   the download had it revised. A tab is now a space in `gtxt()` and in the
   writer, which matches only the bare `<w:tab/>` of a run, never a tab stop in
   `<w:pPr><w:tabs>` (same element name, always with `w:val`/`w:pos`).
2. **Paragraphs holding a symbol-font character were never revised in the
   download.** mammoth reads `<w:sym>` as the Unicode character its font maps
   it to; the writer did not read it, so the paragraph's key differed and the
   paragraph kept its wording (the preview revised it). The mapping table is
   inside mammoth, so the writer reads a symbol as a placeholder and resolves
   the key against the placed keys. A symbol run now counts as text, or the
   character came out twice; formatting is taken from a run of letters.
3. **Paragraphs holding a simple field were never revised in the download.**
   mammoth ignores `<w:fldSimple>` and its result, so the extracted line read
   "figure of the report" and the writer "figure 3 of". The writer now leaves
   the field's text out when reading and leaves the field in place, as it
   does other runs whose text was never in the extracted line. Emptying it
   instead would delete content the user was never shown; the field ends up
   after the revised text (README, Limitations).

### Test suite, and the "Initial commit" trap

`original.test.mjs` and `app-original.test.mjs` fetched commit `6f06d5a` (the
code before the 2026-09-30 fixes) to prove every regression case failed there.
The author's quick-push leaves one `Initial commit` of fixed code, so that
commit no longer exists and all 48 tests skipped on every run. No copy of the
original survives to keep as a fixture: checked the git objects, the
`os.tmpdir()` cache the helper used, the Done zips and the scratch folders.
Both files are gone; the suite checks fixed behaviour only, so it keeps
working through future quick-pushes. The `regression` flag stays as a label.
Regression cases added from now on are run against the unfixed code by hand
before the fix is committed, as the three above were.

The test helpers now open documents with the app's own `collectElems()` and
highlight style map instead of a hand copy of the collector, which had
drifted (it never collected highlighted passages).

- Before: 228 passed, 43 skipped (271). After the import's own suite plus
  this pass's cases: **233 passed, 0 skipped**, about 17 seconds.
- `npm run test:browser`: 7 of 7 in real Chrome, from a fresh clone.

### Tidy

`processElements()` still built `calloutKeys` and `citationIndex`, and
`buildAlignmentMap()` still accepted them, but since the update nothing passed
or read them (each line record carries its own citations and label, and
`placement.js` restores them). Both, with `buildCitationIndex`, `getCitations`,
`normKey` and `restoreFor`, are removed. Two comments naming the removed
buttons were updated.

### Web pass

- `overscroll-behavior: none` on `html, body` and on the four scrolling panes
  (the page itself never scrolls).
- Description, canonical, Open Graph and Twitter card tags; `robots.txt`;
  `sitemap.xml`. No image asset exists, so the card is `summary`. The
  `<title>` is unchanged.
- `.github/workflows/pages.yml` deploys the page (only `index.html`, `css/`,
  `js/`, `vendor/`, `robots.txt`, `sitemap.xml`, `LICENSE`) to
  <https://nishantmajhi.github.io/Magic_ReWrite/>. Not deployed: Pages must be
  set to "GitHub Actions" in the repository settings.
- npm: `@xmldom/xmldom` 0.9.10 → 0.9.12 (deprecated, high-severity advisories)
  and `jsdom` 30 → 31 (a vulnerable `undici`). Clean `npm ci`: no warnings, 0
  vulnerabilities. mammoth and JSZip stay pinned: the page runs vendored copies
  that a test holds byte-identical to them, and neither has an advisory.

### Left alone

- **Download re-enables itself 2.5 s after a download**, whatever happened in
  between. Closing the document or emptying a canvas in that window leaves it
  enabled (clicking then does nothing, or downloads a partial revision).
  Pre-existing and narrow; not changed.
- **`w:cr` and `w:ptab`** (rare carriage-return and positional-tab elements)
  are dropped by mammoth, gluing the words either side together in the
  extracted line. The writer agrees, so the paragraph is still revised.
- **The TOC-line check in `skP`** (`/\t\d+$/`) can never match, since no tab
  reaches it. TOC entries are skipped by style. Making it live would also drop
  body lines that end in a tab and a number, so it was left.
- The browser suite is not in CI: its Linux run could not be checked here.
- Everything in "Left alone" under 2026-09-30 still applies, except that the
  low similarity threshold now only matters when a canvas's line count
  differs.

---

**The 2026-09-30 record follows.** Where it describes running cases against
`6f06d5a`, `original.test.mjs` or the 197-check count, it is superseded by the
2026-11-28 section above: that commit is gone and those tests were removed.

## Corrections to the first review

The first review called this "the best-engineered web project in the archive",
said the test suite was why, and found "very little to criticise". Three parts
of that were wrong, and the praise is the reason nobody looked further.

1. **The suite could not run, and reported success.** Every one of the twelve
   suites opened its fixture with `new URL(..., import.meta.url).pathname`,
   which on Windows resolves to `E:\E:\...With%20Libraries\...`. The `%20`
   alone breaks it on any OS, because this project lives under "With
   Libraries". All twelve crashed with ENOENT before making a check, and
   `run-all.sh` printed their names and exited 0. Measured on 2026-09-30:
   `npm test` green, zero checks run.

2. **The suite passed because of what it did not cover.** It called
   `patchDocumentXml` with four arguments; the app passes five, the fifth
   being the citation index. The citation round trip, the feature the README
   leads with, was tested only as `stripCitations`/`restoreCitations` in
   isolation, never through the writer or the preview. That is where the
   worst defect was (item 1 below).

3. **"Nothing to remove … no committed build output" was not true.** Tracked
   were: a 657 KB `liveserver.exe` (a pre-fix build of the author's own
   `C/Live Server`, whose live reload never worked); twelve
   `actual_output*.docx` files that every test run rewrote; a full copy of
   `js/modules/` under `tests/auto/_shared/` that `run-all.sh` re-copied on
   every run; a `tests/manual/` directory byte-identical to scenario 01's
   fixtures; `integration-check.mjs`, which read its document from
   `/home/claude/work/Evidence/...`; and `manual_check.mjs`, which read a file
   that does not exist. There was no `.gitignore`.

The review's two P2 findings were real and are fixed (vendoring, version pins).

## What was fixed

Eleven defects, each with regression tests confirmed failing against the
original code (commit `6f06d5a`) in the same run — see "Tests" below.

1. **Cited paragraphs were never revised.** In any section of two or more
   paragraphs, a paragraph carrying an in-text citation kept its original
   wording in the download and in the preview, while the citation "round
   trip" restored citations into unrevised text. On the project's own
   reference document (scenario 12): 54 of 66 lines revised, and **0 of the
   12 cited paragraphs**. The writer looked paragraphs up by their raw text,
   which still carries the citation; the extracted line had it stripped.
   Fixed with one `matchKey()` used by writer, preview and alignment. Fixing
   it exposed a latent double restore (every citation twice), also fixed.
2. **Paragraphs containing `&`, `<` or `>`, or Word's non-breaking or soft
   hyphen, were not revised in the download.** The writer compared
   XML-escaped `<w:t>` text (`R&amp;D`) with mammoth's text (`R&D`), and did
   not see the hyphen elements mammoth reads as characters. The preview was
   unaffected for `&`, so preview and download disagreed.
3. **Word refused the downloaded file** when a revised paragraph began or
   ended with a hyperlink, tracked insertion, content control or smart tag.
   The run surgery kept "everything before the first text run" and
   "everything after the last run", dropping what lay between, so a wrapper
   lost one of its tags. It also dropped `<w:bookmarkStart>`s between runs.
   Now every text run is removed wherever it is and the new run goes where
   the first one was; everything else stays in place. A paragraph that is
   not one balanced `<w:p>` (a text box) is left untouched.
4. **Soft line breaks glued words together** in the extracted text
   ("blocksecond"). `gtxt()` tested for a `lineBreak` type mammoth does not
   have; mammoth reports `break`. Writer and preview now read breaks as
   spaces too.
5. **Non-Latin text could not be revised.** `tokenSet()` kept only
   `[a-z0-9]`, so a Cyrillic or Devanagari paragraph had no tokens and matched
   nothing unless pasted back unchanged.
6. **Nested tables were rewritten.** A table's range ended at the first
   `</w:tbl>`, i.e. an inner table's, so the outer table's later cells were
   treated as body text.
7. **Canvases exceeded their word budget.** The oversized-section fallback
   split at `\n\n`, but paragraphs within a section are joined by `\n`, so it
   split nothing; a long *first* section never reached the fallback. A 1,500
   word section became one "≤ 1,000 word" Free canvas.
8. **The Revise tab went stale.** After pasting, a Free/Paid switch or
   Re-extract on the File tab, or opening a second document, left the old
   paste canvases on screen with text the app had discarded and Download
   enabled — and Download then did nothing. Confirmed by driving the real
   page: 1 canvas holding 28,514 characters shown, 5 empty ones stored.
9. **Opening an unreadable file** set it as the current file before mammoth
   tried it, leaving the previous document's extraction under the broken
   file's name.
10. **Dates and ISBNs were rewritten as ranges**: `2025-08-16` came out as
    `2025–08–16`.
11. **Three badges were missing a space**: "headingsstripped",
    "tablesdecomposed", "citationsheld". *This changes on-screen text*; it is
    recorded in `CLEANUP-LOG.md` as such.

Also: mammoth and JSZip are vendored in `vendor/` (the page loaded mammoth
1.8.0 from cdnjs with no integrity check, and JSZip on first download), the
page runs the same mammoth (1.12.0) the tests do, and a test holds the two
byte-identical. The 114 original checks pass against 1.8.0 and 1.12.0 alike.

## Tests

`npm test` — 197 checks, about ten seconds, no browser needed. Every commit on
the branch was checked out into its own worktree and tested there.
`npm run test:browser` — 6 checks in a real headless Chrome.

- `tests/scenarios/` — the original twelve suites, now running (114 checks),
  importing `js/modules/` directly.
- `tests/cases.mjs` — 30 cases on generated documents and the reference document.
- `tests/app-cases.mjs` — 8 cases that drive `index.html` and `app.js` in
  jsdom, including a differential: the page's Download must write
  byte-for-byte the `document.xml` the module pipeline produces.
- Both case lists run twice, against this tree and against `6f06d5a` fetched
  with `git show`. **A `regression` case must fail against the original; every
  other case must pass there.** 28 regression cases (22 + 6), all failing against the
  original. This caught two of my own cases that did not test what they said
  (a content control placed where the original survived it; a soft-break
  download case the original also passed), and one fixture that failed for
  an unrelated reason.
- `tests/browser/run.mjs` — serves the project on loopback, fails every
  request to another origin, and runs open → paste → download in Chrome. The
  page needs nothing from the network; Chrome's file matches the pipeline's.

## Left alone, and why

- **No licence.** The author's decision.
- **Citations placed by sentence index.** A rewrite that splits or merges
  sentences can put a citation on the wrong clause. Documented; solving it
  needs sentence alignment, which is a design change.
- **Reference-manager fields** (Zotero, Mendeley, EndNote citations). The
  field's result text is replaced like any text and the citation restored as
  plain text, leaving an empty field; a field refresh in Word may then add it
  again. Reasoned from the surgery, not tested against Word.
- **Paragraphs holding a text box** are not revised (left byte-identical).
- **Low similarity threshold (0.08).** With a partial paste, a piece whose
  own block is already claimed can take an unrelated block. The orphan
  reattachment handles a complete paste, which is the normal case, and a test
  shows a section split across canvases comes back whole.
- **The bibliography heuristic in `skP`** and the table-cell deduplication
  (`ct.has(raw)`) can drop a body paragraph that looks like a reference entry
  or repeats a table cell. Not demonstrated to bite; not changed.
- **Phone numbers like `555-1234`** still become en-dash ranges; they cannot
  be told apart from `10-20`.
- The DOM ids `humanized*` are left as they are (UI).

## Notes for whoever is next

- Nothing has been opened in **Word**. Well-formedness is checked with xmldom
  and mammoth reads every output back, but Word validates more strictly
  (element order, which scenario 10 covers). The one check worth ten
  minutes: open a document with a hyperlink at the start of a paragraph and a
  tracked change, revise it, and open the download in Word.
- To prove a regression test, add it to `cases.mjs` or `app-cases.mjs` with
  `regression: true`; `original.test.mjs` fails if it passes on `6f06d5a`.
- `tests/helpers/app.mjs` has two jsdom workarounds (images never load;
  JSZip's `setImmediate` polyfill never fires under jsdom's `postMessage`).
  Neither is an app bug; the Chrome run shows the page works without them.
- The whole `npm test` needs full git history for the original-code halves;
  in a shallow clone they skip rather than fail.

---

## Original review (2026-09-04)

### Findings

1. The mammoth script has no subresource integrity. — **Fixed by vendoring.**
2. The application and the tests are on different mammoth versions. —
   **Fixed; pinned exactly and held identical by a test.**
3. The CDN dependency defeats offline use. — **Fixed; verified in Chrome with
   the network cut off.**
4. No way to run the suite from the project root; no CI. — **Fixed:** root
   `package.json`, `.github/workflows/test.yml`.
5. `tests/manual/` undocumented. — **Removed:** it duplicated scenario 01.
6. No `LICENSE`. — **Open:** the author's decision.

### Action checklist

- [x] **P2** Add subresource integrity to the mammoth script tag, or vendor the library.
- [x] **P2** Align the runtime and test mammoth versions; pin the test dependency exactly.
- [x] **P3** Add a root `package.json` test script and a CI workflow running the twelve suites.
- [x] **P3** Document `tests/manual/` (removed as a duplicate instead).
- [ ] **P3** Add a `LICENSE` — the author's decision.

## Licence, 2026-10-02

The author chose one licence for all of their projects: free for personal,
non-commercial use, modifiable for the user's own use, and not to be
distributed, original or modified. No standard licence says that, so `LICENSE`
is a short custom text, the same in every project apart from the year and what
it excludes. The README's licence section says the same, and `package.json`
declares `SEE LICENSE IN LICENSE`, npm's form for a licence with no SPDX
identifier. Anything above that calls the licence an open question, or calls
the project MIT, is superseded.

## CI, 2026-10-02

The existing `.github/workflows/test.yml` was checked and left unchanged: run
from a fresh clone on Ubuntu 24.04 with full history, as it asks, 197 of 197.
The 11-check browser suite is not in it; adding a second job with `npm run
test:browser`, as the other web projects now have, would cover it.

## Scroll sync removed, 2026-10-04

At the author's request, the two panes on each tab now scroll independently.
They used to be linked by `js/modules/scroll-sync.js`, which moved the other
pane to the matching paragraph. That module is deleted, along with everything
that existed only to feed it: the `data-blk` attributes stamped by
`preview.js` (including the whole of `tagOriginalHtmlBlocks`, run on every
open and re-extract), `entryExtIdx` from `buildAlignmentMap` and
`buildRevisedHtml`, and `state.revisedEntryExtIdx`. None of these affected the
preview's text or the downloaded file. The browser suite gains a check that
scrolling one pane leaves the other where it was on both tabs. It fails
against the old code (the extracted text moved 210px) and passes now. Unit
tests: 197 of 197. Browser: 7 of 7.

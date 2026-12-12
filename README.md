# Magic ReWrite

Revise the body text of a Word document in a plain-text tool, and get the
original `.docx` back with the new wording in it.

You open a `.docx` in the browser. Magic ReWrite takes out the body
paragraphs (no headings, captions, table of contents, tables or reference
list) and holds back the in-text citations. You copy that text into whatever
tool you revise with, and paste the result back. The page shows a live
preview, then writes the revised paragraphs into a copy of the original
file. Formatting, styles, footnotes, tables, images and everything else in
the file stay as they were, and the citations go back into the revised
sentences.

Everything happens in the page. The document is never uploaded, and the page
works with no network connection.

**Live demo:** <https://nishantmajhi.github.io/Magic_ReWrite/> (published by
`.github/workflows/pages.yml` once GitHub Pages is set to deploy from GitHub
Actions in the repository settings).

## Requirements

- A current browser (Chrome, Edge, Firefox or Safari).
- Any static file server to run it locally. The page is built from ES
  modules, and browsers will not load those from a `file://` URL.
- Node.js 24 or newer, only to run the tests.

## Running it

```bash
npx serve .                   # or
python3 -m http.server 3000
```

Then open the address the server prints. There is no build step: mammoth and
JSZip are already in `vendor/`.

## Using it

**File tab.** Open a document with **Open Document**, Ctrl+O, or by dropping
it on the document pane. The left pane shows the document. The right pane
shows the text that will be revised, split into canvases, each with a copy
button and a word count. The badges above them say what was left out:
headings stripped, tables decomposed, citations held.

List items start with `•`, or with their number in a numbered list. A
bullet, hyphen or number the rewriter leaves on a list item is not written
into the document; Word draws the bullet itself.

- **Paid / Free** sets the canvas size: at most 5,000 words (Paid, the
  default) or 1,000 (Free). Whole sections are kept together where they fit;
  a section longer than the limit is divided between paragraphs.
- **Extract Highlighted** reads the file again and extracts only the text
  highlighted in Word, one line for each highlighted passage. A passage is a
  stretch of highlighted text within one paragraph; highlighted words with
  only spaces between them are one passage. Only those passages are
  rewritten: the rest of each paragraph stays exactly as it is, and the
  revised passage keeps its highlighting. Highlighted headings and table text
  are left out, since neither is ever written to. A document with nothing
  highlighted keeps the extraction it has. To go back to the whole text, open
  the document again.
- **Close Document** clears everything.

Changing the canvas size, extracting the highlighted text or opening another
document starts the Insert tab again, since a revision pasted against the
old canvases no longer lines up with the new ones.

A canvas can be edited before it is copied: a line deleted or reworded. When
a canvas is copied, with its copy button or by selecting all of it and
pressing Ctrl+C, the app keeps that text and works out again which paragraph
each of its lines came from.

**Insert tab.** Paste the revised text for each canvas into the matching
canvas on the left. The preview on the right updates as you paste, so a
half-finished revision previews correctly.

- Every line remembers the paragraph it was copied from. When a canvas comes
  back with the same number of non-blank lines it went out with, each line
  goes straight back to its own paragraph, however heavily it was reworded.
  When the count differs (a merged or split paragraph, a line the rewriter
  added) the lines are matched to paragraphs by the words they share
  instead. Blank lines do not count, so a rewriter that puts a blank line
  between paragraphs is fine.
- **Refresh Locations** works out the line locations again for every canvas:
  from the copy kept when a canvas was copied, otherwise from the canvas as
  it now reads. What has been pasted stays. A line that was deleted leaves
  its paragraph as it was; a line typed in that was never in the document is
  counted and written nowhere.
- **Download docx** is enabled once every canvas has text, and saves
  `<name>_revised.docx`.

Footnotes and endnotes are shown on a separate page below the document in
both previews. mammoth, which renders the document, appends them to the end
of the body with no heading, where they would read as part of the last
section. The downloaded file is not affected by this.

## What the downloaded file contains

Only the text of body paragraphs changes. For each paragraph a revised line
was placed in:

- the text runs are replaced by one run carrying the formatting of the
  paragraph's first run of text;
- footnote and endnote references, fields, drawings, bookmarks, comment
  anchors and tracked-change markup stay in the paragraph. Those that sat
  between sentences end up after the new text, in their original order,
  since the sentences they sat between no longer exist;
- a bold `Label: text` paragraph keeps its label bold;
- citations are put back, each into the sentence it was taken from, before
  the full stop;
- a hyphen between two numbers becomes an en dash (`10–20`), and a spaced
  hyphen an em dash. Dates and other chains of numbers (`2025-08-16`, ISBNs)
  are left alone.

Headings, the table of contents, captions, tables (including nested ones)
and paragraphs nothing was placed in are written back byte for byte.

## How it works

The code is in `js/modules/`; `js/app.js` wires it to the page.

**Extraction** (`extractor.js`, `mammoth-helpers.js`). mammoth parses the
document. Paragraphs are dropped if their style is a heading, title, TOC
entry, caption, footnote or bibliography style, if they are a bare reference
number, or if they sit in a reference section. A reference section starts at
a heading such as *References*, *Bibliography* or *Works Cited* and runs to
the next heading at the same level or shallower, or to one such as
*Appendix*. Tables are flattened column by column. The result is one string
in which sections are separated by four newlines, a paragraph after a
stripped bold label by two, and ordinary paragraphs by one. Soft line breaks
and tabs inside a paragraph are read as spaces.

**Citations** (`citations.js`). `(Smith 2020)`, `(OAIC 2025a)`,
`(Kennedys 2025; Rigby Cooke Lawyers 2025)` and `[1]`, `[1-3]` are removed
from the extracted text and recorded with the index of the sentence they
were in. `(Cth)`, `(see Smith 2020)`, `(Schedule 2, … 2025)` and `[2022]`
are not citations and stay in the text.

**Canvases** (`splitIntoCanvases` in `extractor.js`). Sections are packed
greedily into canvases up to the word limit. A section over the limit is cut
at the coarsest boundary that brings each piece under it. A single paragraph
over the limit stays whole.

**Locations** (`extractor.js`). Each extracted line is recorded with the
paragraph it came from: its text as `matchKey()` reads it (citations
removed, spacing collapsed, lower case), and how many paragraphs before it
had the same text. The writer and the preview count paragraphs the same way
as they walk the document, so they find a line's paragraph by that location
without looking at the revised wording. A body paragraph left out because a
table cell repeats its text is given to that table line.

**Placing** (`placement.js`). A canvas whose pasted text has as many
non-blank lines as it was copied with is placed by position: line *i* goes
to the paragraph of line *i*. Table lines take a slot but are never written.
Canvases whose count differs are matched by wording, together with any
canvases left empty, so text pasted into the wrong canvas is still found.
`relocate()` rebuilds a canvas's line records from the text actually copied.

**Matching by wording** (`alignment.js`), the fallback. The pasted text is
cut at blank lines and each piece is matched to a section of the extracted
text: exact matches first, then every remaining pair scored by word overlap
(Jaccard similarity over words of three or more letters, in any script) and
assigned best score first, so the order pieces are pasted in does not
matter. A piece that matches nothing but follows one that did, while that
section still has unfilled paragraphs, is attached to it. Within a section,
revised lines are paired with original paragraphs by position when the
counts agree and by word overlap when they do not.

**Writing** (`docx-writer.js`). JSZip opens the original file, and each
`<w:p>` in `word/document.xml` is located as above. The writer reads a
paragraph's text the way mammoth does: entities decoded, Word's
non-breaking and soft hyphens as characters, breaks and tabs as spaces, a
symbol-font character (`<w:sym>`) as the character mammoth maps it to, and
a simple field's result (`<w:fldSimple>`), which mammoth does not read, left
out. A paragraph that is not one balanced `<w:p>` element, such as one
containing a text box, is left untouched rather than rewritten.

**Preview** (`preview.js`). The same placement, applied to mammoth's HTML:
text nodes are replaced and element nodes (bold, links, footnote markers)
are kept.

## Limitations

- **Heavy rewrites can misplace citations.** A citation returns to the
  sentence with the same index. If the rewrite splits a sentence, it may land
  on the wrong clause; if it merges sentences, the merged one keeps all of
  them. Nothing is dropped, but read the citations after a heavy rewrite.
- **Placing by position trusts the order.** If a rewriter reorders lines but
  keeps their number, each line still goes to the paragraph in its position.
  Keep one line per line copied, in the same order.
- **When matched by wording** (the line count differs), very short
  paragraphs (fewer than three words of three letters or more) may not match
  and are left as they were, and languages written without spaces (Chinese,
  Japanese, Thai) match poorly, because a whole sentence counts as one word.
- **Paragraphs holding a text box** are not revised.
- **Soft line breaks and tabs** inside a revised paragraph are not kept: the
  new text is a single run.
- **Fields.** A simple field (a figure number, say) is not in the extracted
  text, because mammoth does not read it; it stays in the paragraph, after
  the revised text. A citation inserted by Zotero, Mendeley or EndNote is a
  complex field: the revised paragraph gets the citation back as plain text,
  and the field is left with no text in it, so refreshing fields in Word may
  add the citation a second time.
- **Tables are never revised.** Their text is offered for context and
  written back unchanged.
- The preview shows the pasted text as it is; the dash conversion described
  above happens only in the downloaded file.

## Tests

```bash
npm install
npm test                # 233 checks, about twenty seconds, no browser
npm run test:browser    # the round trip in a real headless Chrome
```

- `tests/scenarios/` has twelve end-to-end scenarios, each a real `.docx`
  with the text a user would paste back and assertions on the resulting XML.
  See `tests/scenarios/README.md`. Each run writes `actual_output*.docx`
  beside its scenario so a failure can be opened in Word; those files are
  gitignored.
- `tests/cases.mjs` holds cases built from small generated documents
  (`tests/helpers/docx.mjs`); `tests/app-cases.mjs` and
  `tests/app-refresh.test.mjs` drive the real page in jsdom
  (`tests/helpers/app.mjs`). `highlight.test.mjs`, `refresh.test.mjs` and
  `citations.test.mjs` cover Extract Highlighted, line relocation and
  citation restoring.
- A case marked `regression` describes a defect that was fixed. Each was
  shown to fail against the code before its fix when it was written; that
  code is not kept, so now they check the fixed behaviour.
- `tests/vendor.test.mjs` checks that the libraries in `vendor/` are
  byte-identical to the exactly pinned npm packages the tests use.
- `tests/browser/run.mjs` serves the folder on loopback, cuts off every
  other origin, and drives open, paste and download in Chrome. It skips if
  Chrome is not found; set `CHROME` to its path.

CI (`.github/workflows/test.yml`) runs `npm test` on every push.

## Files

```
index.html            the page
css/style.css
js/app.js             event wiring: tabs, buttons, download
js/modules/
  state.js            shared application state
  ui.js               element references and small UI helpers
  file-processor.js   open a document, extract its highlighted text
  mammoth-helpers.js  text, tables and highlighted passages from mammoth's tree
  extractor.js        body-text and highlighted-text extraction, canvas splitting
  highlight.js        grouping a paragraph's highlighted passages
  citations.js        citation stripping and restoring
  constants.js        style lists, reference-heading patterns, word limits
  placement.js        placing revised lines by position or by wording;
                      relocating lines after a canvas is edited
  alignment.js        matching revised text to extracted text by wording
  preview.js          the live preview
  docx-writer.js      writing the revision into document.xml
  canvases.js         the canvases on both tabs
  footnotes.js        the separate footnotes page
vendor/               mammoth 1.12.0 and JSZip 3.10.1, with their licences
tests/
robots.txt, sitemap.xml
```

## Dependencies

| Library | Version | Licence | Used for |
| --- | --- | --- | --- |
| [mammoth](https://github.com/mwilliamson/mammoth.js) | 1.12.0 | BSD-2-Clause | reading the `.docx` into HTML and a document tree |
| [JSZip](https://stuk.github.io/jszip/) | 3.10.1 | MIT or GPLv3 | reading and rewriting the `.docx` archive |

Both are served from `vendor/`. The Nunito font is loaded from Google Fonts
when there is a connection. That is the page's only network request, and it
falls back to Segoe UI or the system sans-serif without one. The tests also
use jsdom and @xmldom/xmldom (development dependencies only).

## Licence

Source-available under a personal-use licence; this is not open source. You
may use, study and modify this software for yourself, but you may not use it
commercially, and you may not share or publish it, in its original form or
modified. See [LICENSE](LICENSE) for the full terms.

mammoth and JSZip, in `vendor/`, keep their own licences, which are beside
them.

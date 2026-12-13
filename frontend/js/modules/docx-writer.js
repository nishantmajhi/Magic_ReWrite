"use strict";

import { matchKey } from "./alignment.js";
import { locationOf } from "./placement.js";
import { groupHighlighted, edgeSpace } from "./highlight.js";

/* ═══════════════════════════════════════════════
     DOCX WRITER
     Footnote-aware: preserves <w:footnoteReference>
     and other special runs while replacing text runs.
  ═══════════════════════════════════════════════ */

/** Dynamically load an external script (idempotent). */
export function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      res();
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.onload = res;
    s.onerror = rej;
    document.head.appendChild(s);
  });
}

/** Escape special XML characters. */
function xmlEsc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function xmlUnesc(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== "#") return XML_ENTITIES[e] ?? m;
    const hex = e[1] === "x" || e[1] === "X";
    return String.fromCodePoint(parseInt(e.slice(hex ? 2 : 1), hex ? 16 : 10));
  });
}

// mammoth reads a <w:sym> as the Unicode character its symbol font maps it
// to, from a table this module does not have. The writer reads it as SYM,
// and symbolKey() resolves a paragraph key holding one.
const SYM = "";

// A tab in a run is always the bare <w:tab/>; a tab stop in the paragraph
// properties shares the name but always carries w:val and w:pos, and is not
// text.
const PARA_TEXT_RE =
  /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(noBreakHyphen|softHyphen|br)\b[^>]*\/>|<w:(tab)\s*\/>|<w:(sym)\b[^>]*\/>/g;
const PARA_TEXT_ELEMENTS = { noBreakHyphen: "‑", softHyphen: "­", br: " ", tab: " ", sym: SYM };

// mammoth does not read <w:fldSimple> at all, so a simple field's result was
// never part of the extracted line.
const SIMPLE_FIELD_RE = /<w:fldSimple\b[^>]*>[\s\S]*?<\/w:fldSimple>/g;

/** A run the revision replaces: one carrying text that was in the
 *  extracted line. */
const isTextRun = (r) => !r.inField && /<w:t[\s>]|<w:sym\b/.test(r.xml);

/**
 * A paragraph's text as mammoth reads it, which is the text the extracted
 * lines were made from. <w:t> content is still XML-escaped in the file -
 * "R&amp;D" where mammoth saw "R&D" - and the two hyphen elements are text
 * to mammoth but invisible to a <w:t> scan. Either difference was enough
 * for a paragraph to match nothing and keep its original wording. A break
 * is a space, as it is in gtxt().
 */
function paragraphText(paraBlock) {
  const xml = paraBlock.replace(SIMPLE_FIELD_RE, "");
  let text = "";
  let m;
  PARA_TEXT_RE.lastIndex = 0;
  while ((m = PARA_TEXT_RE.exec(xml)) !== null)
    text += m[1] !== undefined ? xmlUnesc(m[1]) : PARA_TEXT_ELEMENTS[m[2] || m[3] || m[4]];
  return text;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The placed key that a paragraph key holding SYM stands for: the one that
 *  matches it with any single character, or none, where each SYM is. */
function symbolKey(key, placedKeys) {
  const re = new RegExp("^" + key.split(SYM).map(escapeRe).join(".?") + "$", "u");
  for (const k of placedKeys) if (re.test(k)) return k;
  return key;
}

// Writing tools commonly hand back dashes as a plain hyphen, but the
// correct typographic character depends on what the hyphen is doing:
//   - A NUMERIC RANGE ("3 - 5 seconds", "10-20 items") should become an
//     en dash with no surrounding spaces: "3\u20135 seconds" - this is the
//     convention Word's own AutoCorrect and most style guides use.
//   - A PARENTHETICAL ASIDE ("here - including scaling - should") should
//     become an em dash with spaces kept: "here \u2014 including scaling
//     \u2014 should".
// The numeric-range check runs first since it's the more specific case;
// whatever spaced hyphens are left after that are asides, not ranges.
// Compound words ("encoder-decoder") and dashes already typed correctly
// are untouched either way, since neither pattern requires an unspaced
// non-numeric hyphen. Neither are chains of three or more numbers - an
// ISO date "2025-08-16", an ISBN - which are identifiers, not ranges; the
// range rule used to rewrite every hyphen in them.
function normalizeTypography(s) {
  return s
    .replace(/(?<![\d-])(\d+)\s*-\s*(\d+)(?![-\d])/g, "$1\u2013$2")
    .replace(/ - /g, " \u2014 ");
}

// OOXML's CT_RPr schema requires run-property children in a fixed order
// (ECMA-376). Only the elements that can legitimately precede <w:b>/<w:bCs>
// matter here - everything else is safe to leave after. Word validates
// this order strictly on load; inserting <w:b/> in the wrong position
// (e.g. before an existing <w:rFonts>) produces a file Word reports as
// corrupted, even though lenient parsers (mammoth, LibreOffice) don't mind.
const RPR_LEADING_TAGS = new Set(["w:ins", "w:del", "w:rStyle", "w:rFonts"]);

/** Insert <w:b/><w:bCs/> into an existing <w:rPr>...</w:rPr> block at the
 *  schema-correct position (after rStyle/rFonts if present, before
 *  everything else), or build a fresh minimal one if rPrBlock is empty. */
function ensureBold(rPrBlock) {
  if (!rPrBlock) return "<w:rPr><w:b/><w:bCs/></w:rPr>";
  if (/<w:b[\s\/]/.test(rPrBlock)) return rPrBlock; // already bold
  const inner = rPrBlock.replace(/^<w:rPr[^>]*>/, "").replace(/<\/w:rPr>$/, "");
  const children =
    inner.match(/<w:[a-zA-Z]+(?:\s[^>]*)?(?:\/>|>[\s\S]*?<\/w:[a-zA-Z]+>)/g) ||
    [];
  let insertAt = 0;
  for (let i = 0; i < children.length; i++) {
    const tagM = children[i].match(/^<(w:[a-zA-Z]+)/);
    if (tagM && RPR_LEADING_TAGS.has(tagM[1])) insertAt = i + 1;
    else break;
  }
  children.splice(insertAt, 0, "<w:b/>", "<w:bCs/>");
  return "<w:rPr>" + children.join("") + "</w:rPr>";
}

/** Remove any <w:b>/<w:bCs> elements (self-closing, with attributes, or
 *  with explicit open/close tags) from an rPr block. */
function stripBold(rPrBlock) {
  if (!rPrBlock) return "";
  return rPrBlock
    .replace(/<w:b(?:\s[^>]*)?\/>/g, "")
    .replace(/<w:b(?:\s[^>]*)?>[\s\S]*?<\/w:b>/g, "")
    .replace(/<w:bCs(?:\s[^>]*)?\/>/g, "")
    .replace(/<w:bCs(?:\s[^>]*)?>[\s\S]*?<\/w:bCs>/g, "")
    .replace(/<w:rPr>\s*<\/w:rPr>/, "");
}

const TAG_RE = /<(\/?)([A-Za-z][\w.-]*(?::[\w.-]+)?)\b[^>]*?(\/?)>/g;

/**
 * Locate every run in a paragraph, and for each the start of the paragraph's
 * direct child that holds it - the run itself, or the <w:hyperlink>,
 * <w:ins>, <w:sdt> or other wrapper around it.
 *
 * Returns null unless `paraBlock` is exactly one balanced <w:p> element. The
 * paragraph regex below is lazy, so a paragraph containing a text box ends
 * at the text box's own </w:p>; such a fragment is left alone rather than
 * rewritten into something Word cannot open.
 */
function scanRuns(paraBlock) {
  const stack = [];
  const runs = [];
  let topStart = 0;
  TAG_RE.lastIndex = 0;
  let m;
  while ((m = TAG_RE.exec(paraBlock)) !== null) {
    const [tag, closing, name, selfClosing] = m;
    const end = m.index + tag.length;
    if (closing) {
      const open = stack.pop();
      if (!open || open.name !== name) return null;
      if (name === "w:r")
        runs.push({
          start: open.start,
          end,
          topStart: open.topStart,
          direct: stack.length === 1,
          inField: stack.some((s) => s.name === "w:fldSimple"),
        });
      if (!stack.length && end !== paraBlock.length) return null;
    } else {
      if (stack.length === 1) topStart = m.index;
      if (!stack.length && name !== "w:p") return null;
      if (!selfClosing) stack.push({ name, start: m.index, topStart });
    }
  }
  if (stack.length) return null;
  for (const r of runs) r.xml = paraBlock.slice(r.start, r.end);
  return runs;
}

/** Whether a run carries highlighting of its own, as mammoth reads it:
 *  <w:highlight> in its run properties with a colour other than "none". */
function isHighlighted(runXml) {
  const rPr = runXml.match(/<w:rPr[\s>][\s\S]*?<\/w:rPr>/);
  const m = rPr && rPr[0].match(/<w:highlight\b[^>]*\bw:val="([^"]*)"/);
  return !!m && m[1] !== "none";
}

/**
 * Replace highlighted passages of one paragraph, leaving the rest of it
 * exactly as it is. Each passage's text runs are removed and its revision
 * goes in as one run where the first of them was, with that run's
 * formatting - so it is still highlighted, and still inside the hyperlink
 * or tracked change the passage began in.
 *
 * @param {string} paraBlock
 * @param {Map<number, string>} spans - passage number → revised text
 */
function patchSpans(paraBlock, spans) {
  const scanned = scanRuns(paraBlock);
  if (!scanned) return paraBlock;
  // A simple field's runs are not in mammoth's reading of the paragraph, so
  // they are not in the passages numbered from it either.
  const runs = scanned.filter((r) => !r.inField);
  const found = groupHighlighted(
    runs.map((r) => ({ text: paragraphText(r.xml), hl: isHighlighted(r.xml) })),
  );
  const edits = [];
  for (const [idx, value] of spans) {
    const span = found[idx];
    if (!span) continue;
    const textRuns = runs.slice(span.from, span.to + 1).filter(isTextRun);
    if (!textRuns.length) continue;
    const first = textRuns[0];
    const styleRun = textRuns.find((r) => isHighlighted(r.xml)) || first;
    const rPrMatch = styleRun.xml.match(/<w:rPr[\s>][\s\S]*?<\/w:rPr>/);
    const { lead, trail } = edgeSpace(span.text);
    const text = xmlEsc(lead + normalizeTypography(value) + trail);
    edits.push({
      start: first.start,
      end: first.end,
      xml: `<w:r>${rPrMatch ? rPrMatch[0] : ""}<w:t xml:space="preserve">${text}</w:t></w:r>`,
    });
    for (const r of textRuns.slice(1))
      edits.push({ start: r.start, end: r.end, xml: "" });
  }
  // Last first, so the offsets of the edits still to make stay true.
  edits.sort((a, b) => b.start - a.start);
  let out = paraBlock;
  for (const e of edits) out = out.slice(0, e.start) + e.xml + out.slice(e.end);
  return out;
}

/**
 * Perform XML surgery on word/document.xml: replace paragraph text runs with
 * revised replacements while preserving footnotes, rPr formatting, and
 * special runs (bookmarks, proofErr, etc.).
 *
 * Each paragraph is found by its location - its text and how many paragraphs
 * before it had the same text - which is how the extractor recorded where
 * every line came from. Nothing is matched by wording here.
 *
 * @param {string} rawXml   - raw XML string from the docx zip
 * @param {Map}    placements - from placeRevision(): location → {value, label}
 * @returns {string}        - patched XML string
 */
export function patchDocumentXml(rawXml, placements) {
  if (!placements || !placements.size) return rawXml;

  /* ── Table range pre-scan ─────────────────────────────────────────── */
  // Outermost tables only, matched by nesting depth. Taking the first
  // </w:tbl> after each <w:tbl> ended an outer table at its inner table's
  // close, and the outer table's later cells were then rewritten as body text.
  const tableRanges = [];
  {
    const tblRe = /<w:tbl[ >]|<\/w:tbl>/g;
    let m,
      depth = 0,
      start = 0;
    while ((m = tblRe.exec(rawXml)) !== null) {
      if (m[0] !== "</w:tbl>") {
        if (depth++ === 0) start = m.index;
      } else if (depth > 0 && --depth === 0) {
        tableRanges.push([start, m.index + m[0].length]);
      }
    }
  }
  function isInTable(offset) {
    for (const [s, e] of tableRanges)
      if (offset >= s && offset < e) return true;
    return false;
  }

  const seen = new Map();
  let placedKeys = null;

  /* ── Paragraph replacement ────────────────────────────────────────── */
  // A self-closing <w:p .../> is matched on its own so it cannot open a
  // match that runs on to the next paragraph's </w:p>.
  return rawXml.replace(
    /<w:p(?:\s[^>]*[^/>])?>[\s\S]*?<\/w:p>|<w:p(?:\s[^>]*)?\/>/g,
    function (paraBlock, offset) {
      if (paraBlock.endsWith("/>") || isInTable(offset)) return paraBlock;

      // Count every paragraph the extractor counted, headings included,
      // before deciding whether to touch it.
      let key = matchKey(paragraphText(paraBlock).trim());
      if (!key) return paraBlock;
      if (key.includes(SYM)) {
        placedKeys ??= new Set(
          [...placements.keys()].map((loc) => loc.slice(0, loc.lastIndexOf("\u0000"))),
        );
        key = symbolKey(key, placedKeys);
      }
      const occ = seen.get(key) || 0;
      seen.set(key, occ + 1);
      const placed = placements.get(locationOf(key, occ));
      if (!placed) return paraBlock;

      const styleM = paraBlock.match(/<w:pStyle\s+w:val="([^"]+)"/);
      if (
        styleM &&
        /^(heading|Heading|title|Title|TOC|toc|Caption|caption|Subtitle|subtitle)/i.test(
          styleM[1],
        )
      )
        return paraBlock;

      if (placed.spans) return patchSpans(paraBlock, placed.spans);

      const resolvedClean = normalizeTypography(placed.value);
      const newText = xmlEsc(resolvedClean);

      // Footnote-aware run surgery. Every run carrying text is removed and
      // the revised text goes in once, where the first of them was. Runs
      // without text (footnote and endnote references, breaks, fields,
      // drawings) and everything that is not a run (bookmarks, comment
      // ranges, the tags of a hyperlink or tracked change) stay where they
      // are, so every tag keeps its partner.
      const runs = scanRuns(paraBlock);
      if (!runs) return paraBlock;
      const textRuns = runs.filter(isTextRun);
      if (!textRuns.length) return paraBlock;

      const firstTR = textRuns[0];
      // Formatting comes from a run directly in the paragraph where there is
      // one, so a paragraph that opens with a link does not turn into one
      // long link-styled run; and from a run of letters, not a symbol run,
      // whose font may be Symbol or Wingdings.
      const lettered = textRuns.filter((r) => /<w:t[\s>]/.test(r.xml));
      const styleRun = lettered.find((r) => r.direct) || lettered[0] || firstTR;
      const rPrMatch = styleRun.xml.match(/<w:rPr[\s\S]*?<\/w:rPr>/);
      const rPrBlock = rPrMatch ? rPrMatch[0] : "";

      // Callout paragraphs need two runs: bold label + plain body
      const calloutLabel = placed.label;
      let newRuns;
      if (calloutLabel) {
        const boldRPr = ensureBold(rPrBlock);
        const plainRPr = stripBold(rPrBlock);
        const labelText = xmlEsc(calloutLabel + ": ");
        newRuns =
          `<w:r>${boldRPr}<w:t xml:space="preserve">${labelText}</w:t></w:r>` +
          (plainRPr
            ? `<w:r>${plainRPr}<w:t xml:space="preserve">${newText}</w:t></w:r>`
            : `<w:r><w:t xml:space="preserve">${newText}</w:t></w:r>`);
      } else {
        newRuns = `<w:r>${rPrBlock}<w:t xml:space="preserve">${newText}</w:t></w:r>`;
      }

      // No text run can start before firstTR.topStart: it is the start of
      // the element holding the first one.
      let rest = "";
      let pos = firstTR.topStart;
      for (const r of textRuns) {
        rest += paraBlock.slice(pos, r.start);
        pos = r.end;
      }
      rest += paraBlock.slice(pos);

      return paraBlock.slice(0, firstTR.topStart) + newRuns + rest;
    },
  );
}

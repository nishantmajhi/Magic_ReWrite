"use strict";

import { groupHighlighted } from "./highlight.js";

/* ═══════════════════════════════════════════════
     MAMMOTH HELPERS
     Utilities for walking the mammoth AST and
     extracting text / metadata from its nodes.
  ═══════════════════════════════════════════════ */

/** Recursively extract plain text from a mammoth element. */
export function gtxt(el) {
  if (!el) return "";
  if (el.type === "text") return el.value || "";
  // mammoth reports Shift+Enter, page and column breaks as type "break".
  // A space, not "\n": a newline inside a paragraph would make it two lines
  // of extracted text, neither of which matches the one paragraph it came
  // from when the revision is written back.
  // A tab is a space for the same reason, and because dropping it glued the
  // words either side together ("Step one:mix"), which also left the
  // preview, where mammoth writes the tab out, unable to find the paragraph.
  if (el.type === "break" || el.type === "tab") return " ";
  if (el.children && el.children.length) return el.children.map(gtxt).join("");
  return "";
}

/**
 * Returns:
 *   true  - all runs are bold
 *   false - no runs are bold
 *   null  - mixed (some bold, some not)
 */
export function bFlag(p) {
  const r = (p.children || []).filter((c) => c.type === "run");
  if (!r.length) return false;
  const bc = r.filter((x) => x.bold === true).length;
  if (bc === 0) return false;
  if (bc === r.length) return true;
  return null;
}

/** Extract cell values from a mammoth table element as a 2-D array. */
export function tVals(t) {
  return (t.children || []).map((row) =>
    (row.children || []).map((cell) =>
      (cell.children || [])
        .filter((p) => p.type === "paragraph")
        .map((p) => gtxt(p).trim())
        .filter(Boolean)
        .join(" "),
    ),
  );
}

/** Every run in a paragraph, in order, wherever it sits (a hyperlink holds
 *  its runs one level down). */
function runPieces(el, out) {
  if (el.type === "run") out.push({ text: gtxt(el), hl: !!el.highlight });
  else for (const c of el.children || []) runPieces(c, out);
  return out;
}

/** The text of each highlighted passage in a paragraph. */
export const hlSpans = (p) =>
  groupHighlighted(runPieces(p, [])).map((s) => s.text);

/**
 * The mammoth transformDocument callback that fills `elems` with one
 * descriptor per body paragraph and table, which is what the extractor
 * works from.
 */
export function collectElems(elems) {
  return (doc) => {
    for (const ch of doc.children || []) {
      if (ch.type === "paragraph")
        elems.push({
          type: "p",
          st: ch.styleName || ch.styleId || "Normal",
          raw: gtxt(ch).trim(),
          bold: bFlag(ch),
          isList: !!ch.numbering,
          ni: ch.numbering?.numId ?? null,
          lv: ch.numbering?.level ?? 0,
          spans: hlSpans(ch),
        });
      else if (ch.type === "table") elems.push({ type: "t", v: tVals(ch) });
    }
    return doc;
  };
}

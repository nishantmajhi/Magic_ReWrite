// Shared test harness - runs the REAL app pipeline (unmodified source
// modules from js/modules/) against an input .docx + revised paragraph
// array, and returns everything a test might want to assert on.
import fs from "fs";
import mammoth from "mammoth";
import JSZip from "jszip";
import { collectElems } from "../../frontend/js/modules/mammoth-helpers.js";
import { HIGHLIGHT_STYLE_MAP } from "../../frontend/js/modules/highlight.js";
import { processElements } from "../../frontend/js/modules/extractor.js";
import { patchDocumentXml } from "../../frontend/js/modules/docx-writer.js";
import { placeRevision } from "../../frontend/js/modules/placement.js";

/**
 * @param {string} docxPath        - path to input .docx
 * @param {string[]} revisedParas  - array of revised paragraph strings (already split)
 * @returns {{ extracted, lines, status, pills, nW, inputXml, outputXml, outputBuf, extractOutputText }}
 */
export async function runPipeline(docxPath, revisedParas) {
  const buf = fs.readFileSync(docxPath);
  const elems = [];
  await mammoth.convertToHtml(
    { buffer: buf },
    { transformDocument: collectElems(elems), styleMap: HIGHLIGHT_STYLE_MAP },
  );
  const { out, lines, pills, nW } = processElements(elems);

  // Everything pasted into one canvas.
  const { placements, status } = placeRevision([lines], [revisedParas.join("\n\n")]);

  const zip = await JSZip.loadAsync(buf);
  const inputXml = await zip.file("word/document.xml").async("string");
  const outputXml = patchDocumentXml(inputXml, placements);
  zip.file("word/document.xml", outputXml);
  const outputBuf = await zip.generateAsync({ type: "nodebuffer" });

  return {
    extracted: out,
    lines,
    status,
    pills,
    nW,
    inputXml,
    outputXml,
    outputBuf,
    async extractOutputText() {
      const { value } = await mammoth.extractRawText({ buffer: outputBuf });
      return value;
    },
  };
}

/** Split a flat revised-text blob into paragraphs the way app.js does
 *  (2+ newlines = paragraph boundary). */
export function splitRevisedParas(text) {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** Extract all <w:tbl>...</w:tbl> blocks from a document.xml string. */
export function extractTables(xml) {
  const re = /<w:tbl[ >][\s\S]*?<\/w:tbl>/g;
  return xml.match(re) || [];
}

/** Extract all w:footnoteReference ids in document order. */
export function extractFootnoteIds(xml) {
  const re = /<w:footnoteReference\s+w:id="(-?\d+)"/g;
  const ids = [];
  let m;
  while ((m = re.exec(xml)) !== null) ids.push(m[1]);
  return ids;
}

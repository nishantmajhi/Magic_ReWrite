// Cases that drive the real page, run by app.test.mjs. `regression` means
// what it does in cases.mjs. They share one app, in order, and each starts
// by closing the document.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import mammoth from "mammoth";
import { buildDocx, download, open, para, run, text } from "./helpers/docx.mjs";
import { ROOT, loadModules } from "./helpers/roots.mjs";

const fixture = (f) => fs.readFileSync(path.join(ROOT, "tests/scenarios", f));
// 4,096 extracted words: one canvas on Paid, five on Free.
const REFERENCE = fixture("12-citations-and-references/input.docx");
const LISTS = fixture("05-lists/input.docx");

const EMPTY_PREVIEW = /The document preview will appear here/;
const textOf = async (buf) => (await mammoth.extractRawText({ buffer: buf })).value;

export const appCases = [
  {
    name: "Download writes exactly the document.xml the pipeline produces for the same paste",
    async run(app) {
      const mods = await loadModules(app.root);
      const buf = fixture("01-baseline-full-revision/input.docx");
      const revised = fixture("01-baseline-full-revision/revised.txt").toString("utf8");
      await app.open(buf, "baseline.docx");
      app.click("insertTab");
      assert.equal(app.canvases().length, 1);
      app.paste(0, revised);
      assert.equal(app.$("downloadHumanizedBtn").disabled, false);
      const file = await app.download();
      assert.equal(file.name, "baseline_revised.docx");
      const written = await (await JSZip.loadAsync(file.buf)).file("word/document.xml").async("string");
      const expected = await download(mods, await open(mods, buf), revised);
      assert.ok(written === expected.xml, "the page and the pipeline disagree about document.xml");
      assert.notEqual(written, expected.inputXml, "and it is a revision, not the original");
    },
  },
  {
    name: "on the reference document every paragraph, cited or not, is revised in the downloaded file",
    regression: true,
    async run(app) {
      await app.open(REFERENCE, "reference.docx");
      app.click("insertTab");
      app.state.canvasTexts.forEach((c, i) => app.paste(i, c.replace(/^(?=\S)/gm, "Revised ")));
      const out = (await textOf((await app.download()).buf)).split(/\n+/);
      const cited = out.filter((p) => /\([A-Z][^()]*\d{4}[a-z]?\)/.test(p));
      assert.ok(cited.length >= 12, `${cited.length} cited paragraphs found`);
      const unrevised = cited.filter((p) => !p.startsWith("Revised "));
      assert.deepEqual(unrevised, [], "cited paragraphs left with their original wording");
    },
  },
  {
    name: "switching to Free on the File tab after pasting leaves the Revise tab matching the new canvases",
    regression: true,
    async run(app) {
      await app.open(REFERENCE, "reference.docx");
      app.click("insertTab");
      app.paste(0, app.state.canvasTexts[0].replace(/^(?=\S)/gm, "Revised "));
      app.click("fileTab");
      app.click("freeAcctBtn");
      app.click("insertTab");
      try {
        const shown = app.canvases();
        assert.equal(app.state.canvasTexts.length, 5);
        assert.equal(shown.length, app.state.canvasTexts.length, "one paste canvas per extracted canvas");
        assert.deepEqual(shown.map((c) => c.textContent), app.state.revisedTexts, "what is shown is what is stored");
        assert.equal(app.$("downloadHumanizedBtn").disabled, true, "Download must not offer a file it cannot write");
      } finally {
        app.click("paidAcctBtn");
      }
    },
  },
  {
    name: "switching to Free on the Revise tab gives one empty paste canvas per new canvas",
    async run(app) {
      await app.open(REFERENCE, "reference.docx");
      app.click("insertTab");
      app.paste(0, "Some revised text.");
      app.click("freeAcctBtn");
      try {
        assert.equal(app.canvases().length, 5);
        assert.ok(app.canvases().every((c) => !c.textContent));
        assert.equal(app.$("downloadHumanizedBtn").disabled, true);
      } finally {
        app.click("paidAcctBtn");
      }
    },
  },
  {
    name: "Extract Highlighted on the File tab after pasting leaves the Revise tab matching what is stored",
    regression: true,
    async run(app) {
      // The button extracts again only when there is highlighted text to
      // extract, so the document has some.
      const HL = '<w:rPr><w:highlight w:val="yellow"/></w:rPr>';
      const buf = await buildDocx(
        para(run("A plain opening sentence. ") + run("A highlighted sentence to revise.", HL)) +
          text("A second paragraph with nothing highlighted in it at all."),
      );
      await app.open(buf, "highlighted.docx");
      app.click("insertTab");
      app.paste(0, "A revision that Extract Highlighted is about to discard.");
      app.click("fileTab");
      app.click("reextBtn");
      await new Promise((r) => setTimeout(r, 50));
      await app.until("re-extraction", () => app.$("loadOv").style.display === "none");
      app.click("insertTab");
      assert.deepEqual(app.canvases().map((c) => c.textContent), app.state.revisedTexts);
      assert.equal(app.$("downloadHumanizedBtn").disabled, true);
    },
  },
  {
    name: "opening a second document clears the first one's revision and preview",
    regression: true,
    async run(app) {
      await app.open(REFERENCE, "first.docx");
      app.click("insertTab");
      app.paste(0, "A revision meant for the first document only.");
      app.click("fileTab");
      await app.open(LISTS, "second.docx");
      app.click("insertTab");
      assert.deepEqual(app.canvases().map((c) => c.textContent), app.state.revisedTexts);
      assert.ok(app.canvases().every((c) => !c.textContent), "no text left over from the first document");
      assert.match(app.$("humanizedDocHtml").textContent, EMPTY_PREVIEW);
      assert.equal(app.$("downloadHumanizedBtn").disabled, true);
    },
  },
  {
    name: "a file that cannot be read leaves the document that was open as it was",
    regression: true,
    async run(app) {
      await app.open(LISTS, "good.docx");
      const extracted = app.state.curExtracted;
      await app.open(Buffer.from("this is not a zip archive"), "broken.docx");
      assert.equal(app.state.curFile.name, "good.docx", "the file Download would read");
      assert.equal(app.state.curExtracted, extracted);
      assert.equal(app.$("tbTitle").textContent, "Document - good.docx");
    },
  },
  {
    name: "a file that cannot be read, with nothing open, leaves nothing open",
    regression: true,
    async run(app) {
      await app.open(Buffer.from("this is not a zip archive"), "broken.docx");
      assert.equal(app.state.curFile, null);
      assert.equal(app.$("tbTitle").textContent, "Magic ReWrite");
      app.click("insertTab");
      assert.equal(app.state.insertMode, false, "the Revise tab stays shut with no document");
    },
  },
  {
    name: "in the app's window Download hands the file to the Go side, which saves it",
    async run(app) {
      const mods = await loadModules(app.root);
      const buf = fixture("01-baseline-full-revision/input.docx");
      const revised = fixture("01-baseline-full-revision/revised.txt").toString("utf8");
      const calls = [];
      app.window.go = { main: { App: { SaveDocx: async (name, data) => (calls.push({ name, data }), "C:\\Docs\\" + name) } } };
      try {
        await app.open(buf, "baseline.docx");
        app.click("insertTab");
        app.paste(0, revised);
        app.click("downloadHumanizedBtn");
        await app.until("the save", () => calls.length === 1 && /Downloaded!/.test(app.$("downloadHumanizedBtn").textContent));
        assert.equal(calls[0].name, "baseline_revised.docx");
        assert.equal(typeof calls[0].data, "string", "bytes go to Go as base64, the form its []byte takes");
        const written = await (await JSZip.loadAsync(Buffer.from(calls[0].data, "base64"))).file("word/document.xml").async("string");
        const expected = await download(mods, await open(mods, buf), revised);
        assert.ok(written === expected.xml, "the file given to Go is the pipeline's");
      } finally {
        delete app.window.go;
      }
    },
  },
  {
    name: "a cancelled save dialog leaves Download as it was, ready to press again",
    async run(app) {
      let calls = 0;
      app.window.go = { main: { App: { SaveDocx: async () => (calls++, "") } } };
      try {
        await app.open(LISTS, "lists.docx");
        app.click("insertTab");
        app.paste(0, app.state.canvasTexts[0]);
        const btn = app.$("downloadHumanizedBtn");
        await app.until("Download to settle", () => !btn.disabled && !btn.classList.contains("ok"), 5000);
        const label = btn.innerHTML;
        btn.click();
        await app.until("the dialog", () => calls === 1 && !btn.disabled);
        assert.equal(btn.innerHTML, label);
        assert.equal(btn.classList.contains("ok"), false);
      } finally {
        delete app.window.go;
      }
    },
  },
];

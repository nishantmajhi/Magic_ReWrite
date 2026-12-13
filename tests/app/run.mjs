// The built app, driven in its own window: open a document through the Open
// dialog, copy its canvases, paste a revision, save it through the Save
// dialog, and check the file the app wrote.
//
//   wails build            (builds build/bin/magic-rewrite.exe)
//   npm run test:app
//
// tests/app/drive.ps1 does the driving, through Windows UI Automation and
// the clipboard, and reports what it saw; this file checks it against the
// pipeline the other suites test. The app's window comes to the front and
// the clipboard is overwritten while it runs. Prints SKIP and exits 0 off
// Windows or with no built executable, which is why it is not part of
// `npm test`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import mammoth from "mammoth";
import "../helpers/dom.mjs";
import { download, open } from "../helpers/docx.mjs";
import { ROOT, FRONTEND, loadModules } from "../helpers/roots.mjs";

const EXE = path.join(ROOT, "build", "bin", "magic-rewrite.exe");
const FIXTURE = path.join(ROOT, "tests", "scenarios", "12-citations-and-references", "input.docx");

if (process.platform !== "win32") {
  console.log("SKIP: the app is a Windows app");
  process.exit(0);
}
if (!fs.existsSync(EXE)) {
  console.log(`SKIP: no ${path.relative(ROOT, EXE)}; run \`wails build\` first`);
  process.exit(0);
}

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(true);
    console.log(`ok   ${name}`);
  } catch (e) {
    results.push(false);
    console.log(`FAIL ${name}\n     ${e.message.split("\n").join("\n     ")}`);
  }
}

const cache = path.join(ROOT, ".cache");
fs.mkdirSync(cache, { recursive: true });
const work = fs.mkdtempSync(path.join(cache, "app-"));
const docx = path.join(work, "reference.docx");
const saveAs = path.join(work, "saved", "out.docx");
const resultFile = path.join(work, "result.json");
fs.copyFileSync(FIXTURE, docx);
fs.mkdirSync(path.dirname(saveAs));

console.log("driving the app...");
try {
  execFileSync("powershell.exe", [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "tests", "app", "drive.ps1"),
    "-Exe", EXE, "-Docx", docx, "-SaveAs", saveAs, "-Result", resultFile,
  ], { stdio: "inherit", timeout: 300000 });
} catch (e) {
  console.log(`drive.ps1 failed: ${e.message}`);
}
const seen = fs.existsSync(resultFile) ? JSON.parse(fs.readFileSync(resultFile, "utf8").replace(/^﻿/, "")) : { error: "drive.ps1 wrote no result" };

const mods = await loadModules(FRONTEND);
const input = fs.readFileSync(docx);
const xmlOf = async (buf) => (await JSZip.loadAsync(buf)).file("word/document.xml").async("string");

await check("the app ran the whole round trip", () => assert.equal(seen.error, undefined, seen.error));

await check("the window is titled Magic ReWrite", () => assert.equal(seen.windowTitle, "Magic ReWrite"));

await check("Open Document shows the Open dialog", () => assert.equal(seen.openDialogTitle, "Open"));

await check("the canvases the app extracted are the pipeline's text", async () => {
  const doc = await open(mods, input);
  assert.ok(seen.canvases?.length >= 1, "no canvas was copied");
  assert.equal(seen.canvases.join("\n\n\n\n").trim(), doc.out.trim());
});

await check("Download asks where to save, offering <name>_revised.docx", () => {
  assert.equal(seen.saveDialogTitle, "Save the revised document");
  assert.equal(seen.offeredName, "reference_revised.docx");
  assert.match(seen.savedLabel ?? "", /Downloaded!/);
});

await check("the saved file has exactly the document.xml the pipeline produces for the same paste", async () => {
  assert.ok(fs.existsSync(saveAs), "nothing was saved");
  const expected = await download(mods, await open(mods, input), seen.revised.join("\n\n\n\n"));
  assert.ok((await xmlOf(fs.readFileSync(saveAs))) === expected.xml, "the app and the pipeline disagree");
});

await check("in the saved file every cited paragraph comes back revised", async () => {
  const paras = (await mammoth.extractRawText({ path: saveAs })).value.split(/\n+/);
  const cited = paras.filter((p) => /\([A-Z][^()]*\d{4}[a-z]?\)/.test(p));
  assert.ok(cited.length >= 12, `${cited.length} cited paragraphs`);
  assert.deepEqual(cited.filter((p) => !p.startsWith("Revised ")), []);
});

await check("cancelling the Save dialog writes nothing and leaves Download ready", () => {
  const c = seen.cancel ?? {};
  assert.equal(c.enabled, true);
  assert.equal(c.labelAfter, c.labelBefore);
  assert.equal(c.fileUnchanged, true);
  assert.deepEqual(c.filesInFolder, ["out.docx"], "no file but the one saved, and no temporary file left");
});

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
if (!failed) fs.rmSync(work, { recursive: true, force: true });
else console.log(`work files kept in ${path.relative(ROOT, work)}`);
process.exitCode = failed ? 1 : 0;

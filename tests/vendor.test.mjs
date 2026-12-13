// The app runs frontend/vendor/*.min.js; the tests run the npm packages.
// They are only the same library if the files are the same bytes. The
// Nunito font files are held to their npm package the same way.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { test } from "node:test";
import { ROOT, FRONTEND } from "./helpers/roots.mjs";

const require = createRequire(import.meta.url);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const VENDOR = path.join(FRONTEND, "vendor");
const same = (a, b) => fs.readFileSync(a).equals(fs.readFileSync(b));
const packageDir = (name) => path.dirname(require.resolve(`${name}/package.json`));

for (const [name, vendored, built] of [
  ["mammoth", "mammoth.browser.min.js", "mammoth.browser.min.js"],
  ["jszip", "jszip.min.js", "dist/jszip.min.js"],
]) {
  const installed = require(`${name}/package.json`).version;

  test(`${name} is pinned to one exact version`, () => {
    assert.match(pkg.devDependencies[name], /^\d+\.\d+\.\d+$/);
    assert.equal(installed, pkg.devDependencies[name]);
  });

  test(`vendor/${vendored} is the ${name} ${installed} build the tests run`, () => {
    assert.ok(same(path.join(VENDOR, vendored), path.join(packageDir(name), built)));
  });

  test(`${name}'s licence is shipped beside it`, () => {
    assert.ok(fs.readdirSync(VENDOR).some((f) => f.startsWith(`${name}.LICENSE`)));
  });
}

const NUNITO = "@fontsource-variable/nunito";
const FONTS = path.join(VENDOR, "fonts");

test("Nunito is pinned to one exact version", () => {
  assert.match(pkg.devDependencies[NUNITO], /^\d+\.\d+\.\d+$/);
  assert.equal(require(`${NUNITO}/package.json`).version, pkg.devDependencies[NUNITO]);
});

test("every Nunito face the stylesheet names is the npm package's file", () => {
  const css = fs.readFileSync(path.join(FONTS, "nunito.css"), "utf8");
  const files = [...css.matchAll(/url\(([^)]+)\)/g)].map((m) => m[1]);
  const shipped = fs.readdirSync(FONTS).filter((f) => f.endsWith(".woff2"));
  assert.equal(files.length, 10, "five subsets, upright and italic");
  assert.deepEqual([...files].sort(), shipped.sort(), "the stylesheet and the folder name the same files");
  for (const f of files) assert.ok(same(path.join(FONTS, f), path.join(packageDir(NUNITO), "files", f)), `${f} differs`);
});

test("the stylesheet gives the faces the family name the app's CSS asks for", () => {
  const css = fs.readFileSync(path.join(FONTS, "nunito.css"), "utf8");
  const families = new Set([...css.matchAll(/font-family:\s*([^;]+);/g)].map((m) => m[1].trim()));
  assert.deepEqual([...families], ['"Nunito"']);
  assert.match(fs.readFileSync(path.join(FRONTEND, "css", "style.css"), "utf8"), /"Nunito"/);
  assert.match(fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8"), /href="vendor\/fonts\/nunito\.css"/);
});

test("Nunito's licence is shipped beside it", () => {
  assert.match(fs.readFileSync(path.join(FONTS, "nunito.LICENSE"), "utf8"), /SIL Open Font License/);
});

// Where the project and its frontend live, and the app's modules loaded
// from a frontend folder.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const FRONTEND = path.join(ROOT, "frontend");

/** Import the app's modules from a frontend folder. Preview code needs
 *  DOMParser and Node as globals; see dom.mjs. */
export async function loadModules(root) {
  const load = (f) => import(pathToFileURL(path.join(root, "js", "modules", f)).href);
  return {
    root,
    extractor: await load("extractor.js"),
    writer: await load("docx-writer.js"),
    preview: await load("preview.js"),
    helpers: await load("mammoth-helpers.js"),
    alignment: await load("alignment.js"),
    footnotes: await load("footnotes.js"),
    constants: await load("constants.js"),
    placement: await load("placement.js"),
    highlight: await load("highlight.js"),
  };
}

"use strict";

/**
 * Save the revised document. In the app's window the Go side asks where to
 * save it and writes it there (app.go, SaveDocx); the promise resolves to
 * the path written, or "" if the dialog was cancelled. With no Go side, as
 * in the jsdom and Chrome test suites, the file is handed to the browser as
 * a download and the promise resolves to the file name.
 */
export async function saveDocx(blob, name) {
  const app = window.go && window.go.main && window.go.main.App;
  if (app) return app.SaveDocx(name, toBase64(await blob.arrayBuffer()));

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  return name;
}

/** Bytes as base64, the form Go's []byte takes from JSON. */
export function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

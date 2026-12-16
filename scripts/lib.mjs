// Shared helpers for the render scripts.
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export function findChrome() {
  const chrome =
    process.env.CHROME_PATH ??
    [
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/usr/bin/google-chrome",
    ].find(existsSync);
  if (!chrome) throw new Error("Chrome not found. Set CHROME_PATH.");
  return chrome;
}

const baseFlags = (w, h) => [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--allow-file-access-from-files",
  "--force-device-scale-factor=1",
  `--window-size=${w},${h}`,
  "--virtual-time-budget=3000",
];

export function screenshot(chrome, htmlPath, pngPath, w, h) {
  execFileSync(chrome, [...baseFlags(w, h), `--screenshot=${pngPath}`, pathToFileURL(htmlPath).href], { stdio: "ignore" });
}

// Loads the page and returns the final DOM as text (used to read QA results).
export function dumpDom(chrome, htmlPath, w, h) {
  return execFileSync(chrome, [...baseFlags(w, h), "--dump-dom", pathToFileURL(htmlPath).href], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

export const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const unesc = (s = "") =>
  s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// Minimal CSV parser: header row, comma separated, double-quoted fields with "" escapes.
export function parseCsv(text) {
  const records = [];
  let field = "", rec = [], q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { rec.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      rec.push(field); field = "";
      if (rec.some((f) => f !== "")) records.push(rec);
      rec = [];
    } else field += ch;
  }
  rec.push(field);
  if (rec.some((f) => f !== "")) records.push(rec);
  const [head, ...body] = records;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

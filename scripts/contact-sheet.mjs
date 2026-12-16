// Build a contact sheet PNG of the final renders of one or more jobs, labelled from copy.csv.
// Tiles that failed a layout check (from the job's raw/qa.json) get a red FAIL label with the reasons.
//
// Usage:
//   node scripts/contact-sheet.mjs --out <sheet.png> [--size 1080x1350] <job folder> [more job folders...]
// --size picks one size; without it every size in copy.csv is included.
// With one job and no --out, the sheet is saved to that job's raw/ folder.
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { resolve, basename, join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { findChrome, screenshot, esc, parseCsv } from "./lib.mjs";

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const out = opt("--out") ? resolve(opt("--out")) : null;
const onlySize = opt("--size");
const jobs = args.filter((a, i) => !a.startsWith("--") && !["--out", "--size"].includes(args[i - 1]));
if (!jobs.length) {
  console.error("Usage: node scripts/contact-sheet.mjs --out <sheet.png> [--size WxH] <job folder>...");
  process.exit(1);
}
if (!out && jobs.length > 1) throw new Error("Several jobs: give --out so files are not mixed into one client's folder.");
const outPath = out ?? join(resolve(jobs[0]), "raw", `contact-sheet${onlySize ? "_" + onlySize : ""}.png`);

const tiles = [];
for (const j of jobs) {
  const jobDir = resolve(j);
  const client = basename(resolve(jobDir, "..", ".."));
  const qaPath = join(jobDir, "raw", "qa.json");
  const qa = existsSync(qaPath) ? JSON.parse(readFileSync(qaPath, "utf8")) : {};
  for (const row of parseCsv(readFileSync(join(jobDir, "copy.csv"), "utf8"))) {
    for (const size of (row.size || "1080x1350").split(/[\s|;]+/).filter(Boolean)) {
      if (onlySize && size !== onlySize) continue;
      const file = `${client}_${row.concept}_${row.variant}_${size}.png`;
      const png = join(jobDir, "final", file);
      if (!existsSync(png)) { console.warn(`Missing render: ${png}`); continue; }
      const [w, h] = size.split("x").map(Number);
      const fails = qa[file]?.fails ?? ["no check results: re-render this job"];
      tiles.push({ png, w, h, fails, title: `${client} · ${row.concept}-${row.variant} · ${size}`, meta: `${row.layout} · ${row.style_pack} · ${row.text_position}` });
    }
  }
}
if (!tiles.length) throw new Error("No renders found.");

const failed = tiles.filter((t) => t.fails.length).length;
const cols = Math.min(4, tiles.length);
const tileW = 400, gap = 32, pad = 48, caption = 96;
const tileH = Math.max(...tiles.map((t) => Math.round((tileW * t.h) / t.w)));
const rowsN = Math.ceil(tiles.length / cols);
const W = pad * 2 + cols * tileW + (cols - 1) * gap;
const H = pad * 2 + 64 + rowsN * (tileH + caption) + (rowsN - 1) * gap;

const status = failed
  ? `<span class="bad">${failed} failed checks</span>`
  : `<span class="good">All ${tiles.length} passed the layout checks</span>`;
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0}
body{width:${W}px;height:${H}px;background:#1b1b1d;color:#eee;font-family:"Segoe UI",Arial,sans-serif;padding:${pad}px}
h1{font-size:22px;font-weight:600;height:64px;color:#fff}
h1 span{font-size:16px;margin-left:14px;padding:4px 10px;border-radius:4px;vertical-align:2px}
.good{background:#1f5132;color:#c8f0d4}.bad{background:#7a1d1d;color:#ffd6d6}
.grid{display:grid;grid-template-columns:repeat(${cols},${tileW}px);gap:${gap}px;align-items:start}
figure{position:relative}
figure img{width:${tileW}px;display:block;box-shadow:0 0 0 1px #333}
figure.fail img{box-shadow:0 0 0 4px #e0393e}
.flag{position:absolute;top:10px;left:10px;right:10px;background:#e0393e;color:#fff;font-size:14px;font-weight:600;padding:6px 10px;border-radius:4px;line-height:1.35}
figcaption{height:${caption}px;padding-top:10px;font-size:15px;line-height:1.4}
figcaption b{display:block;color:#fff;font-weight:600}
figcaption span{color:#9a9aa0}
</style></head><body>
<h1>Contact sheet${onlySize ? ` · ${esc(onlySize)}` : ""} · ${tiles.length} ads ${status}</h1>
<div class="grid">${tiles
  .map((t) => `<figure class="${t.fails.length ? "fail" : ""}"><img src="${pathToFileURL(t.png).href}">${
    t.fails.length ? `<div class="flag">FAIL: ${t.fails.map(esc).join("<br>")}</div>` : ""
  }<figcaption><b>${esc(t.title)}</b><span>${esc(t.meta)}</span></figcaption></figure>`)
  .join("")}</div></body></html>`;

const tmp = mkdtempSync(join(tmpdir(), "ad-sheet-"));
try {
  const htmlPath = join(tmp, "sheet.html");
  writeFileSync(htmlPath, html);
  screenshot(findChrome(), htmlPath, outPath, W, H);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(`Contact sheet (${tiles.length} ads, ${failed} failed) -> ${outPath}`);

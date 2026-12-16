// Render every row of a job's copy.csv to PNG with headless Chrome.
//
// Usage:
//   node scripts/render.mjs clients/<client>/jobs/<job>            -> final/<client>_<concept>_<variant>_<size>.png
//   node scripts/render.mjs clients/<client>/jobs/<job> --debug    -> raw/..._debug.png (safe area + boxes drawn on)
//
// copy.csv columns:
//   concept, variant, tests, layout, style_pack, text_position, size, image, eyebrow, headline, button, badge
//   layout:        product-hero | full-bleed | split | badge-offer   (folders in templates/)
//   style_pack:    refined | bold | friendly | clean                 (files in styles/)
//   text_position: bottom-left | bottom-right | centre
//   image:         path inside the client folder, e.g. inputs/product.png
//   badge:         badge-offer only
//   fine_print:    optional terms line under the button
//   image_focus:   optional "x% y%" of the subject in the image; split keeps it centred in the crop
//   image_place:   optional, full-bleed and badge-offer: "x% y%" on the canvas where the image_focus point lands.
//                  Uncovered canvas takes the photo's edge colour and the photo's inner edges fade out (60px).
//   image_scale:   optional, with image_place: size as a multiple of the cover size (default 1)
//
// product-hero with a photo that is not transparent: the ad background becomes the photo's edge colour and
// the photo edges fade out (60px), so the product sits in the scene, not in a frame. Automatic.
//
// Style pack sets type and shapes. brand.json colours and fonts always override the pack.
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { resolve, dirname, basename, join, sep } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";
import { findChrome, screenshot, dumpDom, esc, unesc, parseCsv } from "./lib.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const debug = args.includes("--debug");
const jobArg = args.find((a) => !a.startsWith("--"));
if (!jobArg) {
  console.error("Usage: node scripts/render.mjs clients/<client>/jobs/<job> [--debug]");
  process.exit(1);
}

const jobDir = resolve(jobArg);
const clientDir = resolve(jobDir, "..", "..");
const client = basename(clientDir);
if (basename(dirname(jobDir)) !== "jobs" || basename(dirname(clientDir)) !== "clients") {
  throw new Error(`Not a job folder: ${jobArg} (expected clients/<client>/jobs/<job>)`);
}

const brand = JSON.parse(readFileSync(join(clientDir, "brand.json"), "utf8"));
const rows = parseCsv(readFileSync(join(jobDir, "copy.csv"), "utf8"));

const LAYOUTS = ["product-hero", "full-bleed", "split", "badge-offer"];
const POSITIONS = ["bottom-left", "bottom-right", "centre"];
const LIMITS = { eyebrow: 28, headline: 32, button: 18, badge: 24 };

const isTB = (v) => v == null || v === "TB" || (Array.isArray(v) && v.every((x) => x === "TB"));
const list = (v) => (isTB(v) ? [] : v);
const stack = (fonts) => fonts.map((f) => (/^(serif|sans-serif|monospace|cursive|system-ui)$/.test(f) ? f : `"${f}"`)).join(", ");
const rgb = (hex) => {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? [...h].map((c) => c + c).join("") : h, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};
const clientAsset = (p) => {
  const abs = resolve(clientDir, p);
  if (!abs.startsWith(clientDir + sep)) throw new Error(`Asset outside the client folder: ${p}`);
  if (!existsSync(abs)) throw new Error(`Asset not found: ${p}`);
  return pathToFileURL(abs).href;
};
const starburst = (points = 18, inner = 0.84) => {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (Math.PI * i) / points - Math.PI / 2;
    const r = i % 2 ? 50 * inner : 50;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(2)}% ${(50 + r * Math.sin(a)).toFixed(2)}%`);
  }
  return `polygon(${pts.join(", ")})`;
};

const baseCss = readFileSync(join(root, "templates", "_shared", "base.css"), "utf8");
const qaJs = readFileSync(join(root, "templates", "_shared", "qa.js"), "utf8");
const logoJs = readFileSync(join(root, "templates", "_shared", "logo.js"), "utf8");
const imageJs = readFileSync(join(root, "templates", "_shared", "image.js"), "utf8");
const logoFlags = [];
const chrome = findChrome();
const outDir = join(jobDir, debug ? "raw" : "final");
mkdirSync(outDir, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "ad-render-"));
let warnings = 0;
const report = {}; // per output file: failed checks and notes, saved to raw/qa.json for the contact sheet

// The size column can list several sizes, e.g. "1080x1080 1080x1350 1080x1920": one render per size
const jobsToRender = rows.flatMap((r) => (r.size || "1080x1350").split(/[\s|;]+/).filter(Boolean).map((size) => ({ ...r, size })));

try {
  for (const row of jobsToRender) {
    const label = `${row.concept}-${row.variant} ${row.size} [tests: ${row.tests || "TB"}]`;
    const fails = [], notes = [];
    const warn = (msg) => { warnings++; fails.push(msg); console.warn(`FAIL ${label}: ${msg}`); };
    const note = (msg) => { notes.push(msg); console.warn(`NOTE ${label}: ${msg}`); };

    const layout = row.layout || "product-hero";
    const position = row.text_position || "bottom-right";
    const packName = row.style_pack || "clean";
    if (!LAYOUTS.includes(layout)) throw new Error(`${label}: unknown layout "${layout}"`);
    if (!POSITIONS.includes(position)) throw new Error(`${label}: unknown text_position "${position}"`);
    const packPath = join(root, "styles", `${packName}.json`);
    if (!existsSync(packPath)) throw new Error(`${label}: unknown style_pack "${packName}"`);
    const pack = JSON.parse(readFileSync(packPath, "utf8"));
    // The client's brand guide wins: brand.json typography overrides the pack's weights, case and spacing
    for (const part of ["headline", "eyebrow", "button"]) {
      const o = brand.typography?.[part];
      if (o && !isTB(o)) pack[part] = { ...pack[part], ...Object.fromEntries(Object.entries(o).filter(([, v]) => !isTB(v))) };
    }

    // Copy checks
    for (const [k, max] of Object.entries(LIMITS)) {
      if ((row[k] ?? "").length > max) warn(`${k} is ${row[k].length} chars (max ${max})`);
    }
    const allCopy = [row.eyebrow, row.headline, row.button, row.badge, row.fine_print].join(" ");
    if (/—/.test(allCopy)) warn("copy contains an em dash");
    for (const w of list(brand.banned_words)) {
      if (allCopy.toLowerCase().includes(w.toLowerCase())) warn(`banned word: "${w}"`);
    }
    const ctas = list(brand.cta_options);
    if (ctas.length && !ctas.includes(row.button)) warn(`button "${row.button}" is not in cta_options`);
    if (layout === "badge-offer" && !row.badge) warn("badge-offer layout with an empty badge column");
    // Product naming: an image of a product must name that product, never another one; mood shots name none
    const copyText = [row.eyebrow, row.headline, row.button, row.badge, row.fine_print].join(" ").toLowerCase();
    const products = Array.isArray(brand.products) ? brand.products : [];
    const shown = products.find((p) => (p.images ?? []).includes(row.image));
    for (const p of products) {
      const named = copyText.includes(p.name.toLowerCase());
      if (shown === p && !named) warn(`image shows ${p.name} but the copy does not name it`);
      if (shown !== p && named) warn(`copy names ${p.name} but the image ${shown ? "shows " + shown.name : "is not that product"}`);
    }
    if ((brand.mood_images ?? []).includes(row.image) && products.some((p) => copyText.includes(p.name.toLowerCase()))) {
      warn("mood shot used with a product name: mood images must not stand in for a product");
    }
    if (brand.show_price === false && /[£$€]\s?\d|\d+(\.\d+)?\s?(gbp|usd|eur)\b/i.test(copyText)) warn("copy shows a price, but brand.json says no prices");
    if (/placeholder/i.test(`${row.image} ${brand.logo}`)) note("uses placeholder assets, not for delivery");

    // Size and safe area
    const [width, height] = (row.size || "1080x1350").split("x").map(Number);
    const s = width / 1080;
    const story = height / width >= 1.7;
    const px = (n) => `${+(n * s).toFixed(2)}px`;
    const padTop = story ? Math.max(250, 81 * s) : 81 * s;
    const padBottom = story ? Math.max(340, 81 * s) : 81 * s;

    // Colours: defaults < style pack < brand.json
    const col = { scrim: "#000000", on_image_text: "#ffffff", ...pack.colours, ...brand.colours };
    col.panel ??= col.button_bg;
    col.panel_text ??= col.button_text;
    col.accent ??= col.button_bg;
    col.accent_text ??= col.button_text;
    col.button_on_image_bg ??= col.button_bg;
    col.button_on_image_text ??= col.button_text;

    // Fonts: brand font (if set) goes in front of the pack's stack
    const headlineFonts = stack([...(isTB(brand.fonts?.headline) ? [] : [brand.fonts.headline]), ...pack.fonts.headline]);
    const bodyFonts = stack([...(isTB(brand.fonts?.body) ? [] : [brand.fonts.body]), ...pack.fonts.body]);

    // Badge geometry from the pack
    const b = pack.badge;
    const badge = {
      circle: { w: px(b.size), h: px(b.size), hNum: b.size, radius: "50%", clip: "none", pad: px(26) },
      starburst: { w: px(b.size), h: px(b.size), hNum: b.size, radius: "0", clip: starburst(), pad: px(44) },
      tag: { w: "auto", h: "auto", hNum: 90, radius: px(b.radius ?? 4), clip: "none", pad: `${px(18)} ${px(26)}` },
    }[b.shape];
    if (!badge) throw new Error(`${packName}: unknown badge shape "${b.shape}"`);
    // A tilted badge's corners swing outwards: inset it so the rotated box stays inside the safe area
    const rad = (Math.abs(b.rotate) * Math.PI) / 180;
    const badgeInset = b.shape === "tag" ? 0 : ((b.size * (Math.sin(rad) + Math.cos(rad))) - b.size) / 2;

    const vars = {
      "--w": `${width}px`, "--h": `${height}px`, "--s": s,
      "--margin": px(81), "--pad-top": `${padTop}px`, "--pad-bottom": `${padBottom}px`,
      "--bg-top": col.background_top, "--bg-bottom": col.background_bottom ?? col.background_top,
      "--text": col.text, "--panel": col.panel, "--panel-text": col.panel_text,
      "--btn-bg": col.button_bg, "--btn-text": col.button_text,
      "--btn-img-bg": col.button_on_image_bg, "--btn-img-text": col.button_on_image_text,
      "--panel-btn-bg": col.panel_button_bg ?? col.panel_text, "--panel-btn-text": col.panel_button_text ?? col.panel,
      "--logo-h": px(Math.max(56, isTB(brand.logo_height) ? 56 : Number(brand.logo_height) || 56)),
      "--on-image-text": col.on_image_text, "--scrim-rgb": rgb(col.scrim), "--scrim": pack.scrim,
      "--headline-font": headlineFonts, "--body-font": bodyFonts,
      "--headline-weight": pack.headline.weight, "--headline-case": pack.headline.case,
      "--headline-tracking": pack.headline.tracking, "--headline-line": pack.headline.line_height,
      "--headline-scale": pack.headline.scale, "--headline-stretch": pack.headline.stretch,
      "--eyebrow-weight": pack.eyebrow.weight, "--eyebrow-case": pack.eyebrow.case, "--eyebrow-tracking": pack.eyebrow.tracking,
      "--button-weight": pack.button.weight, "--button-case": pack.button.case,
      "--button-tracking": pack.button.tracking, "--button-radius": px(pack.button.radius),
      "--badge-w": badge.w, "--badge-h": badge.h, "--badge-h-num": badge.hNum, "--badge-pad": badge.pad,
      "--badge-inset": px(badgeInset), "--badge-radius": badge.radius, "--badge-clip": badge.clip, "--badge-rotate": `${b.rotate}deg`,
      "--badge-bg": b.fill === "accent" ? col.accent : "transparent",
      "--badge-color": b.fill === "accent" ? col.accent_text : col.on_image_text,
      "--badge-border": px(b.border), "--badge-font": b.font === "headline" ? headlineFonts : bodyFonts,
      "--badge-weight": b.weight, "--badge-case": b.case, "--badge-tracking": b.tracking, "--badge-text": px(b.text_size),
    };
    // Brand font files (in the client's inputs/) are loaded with @font-face
    const fontFaces = (brand.font_files ?? []).map((ff) =>
      `  @font-face { font-family: "${ff.family}"; src: url("${clientAsset(ff.file)}") format("woff2"); font-weight: ${ff.weight ?? "100 900"}; font-style: normal; }`).join("\n");
    const varsCss = (fontFaces ? fontFaces + "\n" : "") + `  :root {\n${Object.entries(vars).map(([k, v]) => `    ${k}: ${v};`).join("\n")}\n  }`;

    const onImage = layout === "full-bleed" || layout === "badge-offer";
    const pct = (v) => String(v).trim().split(/\s+/).map((p) => parseFloat(p) / 100);
    let placeJs = "";
    if (row.image_place) {
      if (!onImage) warn("image_place only works with full-bleed and badge-offer");
      else placeJs = `window.__PLACE = ${JSON.stringify({ focus: pct(row.image_focus || "50% 50%"), place: pct(row.image_place), scale: Number(row.image_scale) || 1 })};\n`;
    }
    const subjectBox = shown?.subject_box && !isTB(shown.subject_box) ? pct(shown.subject_box) : null;
    const subjectJs = subjectBox ? `window.__SUBJECT = ${JSON.stringify({ box: subjectBox })};\n` : "";
    const hasLogoVariants = Array.isArray(brand.logo_variants) && brand.logo_variants.length > 0;
    const logo = onImage && brand.logo_on_image ? brand.logo_on_image : brand.logo;
    const tokens = {
      VARS: varsCss,
      BASE_CSS: baseCss,
      // Logo picker runs first when the brand has alternative logo versions
      QA_SCRIPT: placeJs + subjectJs + imageJs + "\n" + (hasLogoVariants
        ? `window.__LOGO = ${JSON.stringify({
            colour: brand.logo_colour,
            min: brand.logo_min_contrast ?? 3,
            variants: brand.logo_variants.map((v) => ({ src: clientAsset(v.file), colour: v.colour, name: v.name ?? basename(v.file) })),
          })};\n` + logoJs + "\n"
        : "") + qaJs,
      // logo-picker: brands with logo versions get no scrim or gradient behind the logo
      BODY_CLASS: [debug && "debug", story && "story", height / width <= 1.1 && "square", hasLogoVariants && "logo-picker"].filter(Boolean).join(" "),
      POSITION: position,
      ALIGN: position === "bottom-left" ? "left" : position === "centre" ? "centre" : "right",
      LOGO: clientAsset(logo),
      LOGO_ALT: esc(brand.name ?? client),
      IMAGE: clientAsset(row.image),
      IMAGE_ALT: esc(layout === "product-hero" ? "Product" : "Background image"),
      EYEBROW: esc(row.eyebrow),
      HEADLINE: esc(row.headline),
      BUTTON: esc(row.button),
      BADGE: esc(row.badge),
      FINE_PRINT: esc(row.fine_print),
      IMAGE_FOCUS: esc(row.image_focus || "50% 50%"),
    };

    let html = readFileSync(join(root, "templates", layout, "template.html"), "utf8");
    html = html.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in tokens ? String(tokens[k]) : m));
    const leftover = html.match(/\{\{\w+\}\}/g);
    if (leftover) throw new Error(`Unfilled tokens: ${[...new Set(leftover)].join(", ")}`);

    const name = `${client}_${row.concept}_${row.variant}_${width}x${height}${debug ? "_debug" : ""}`;
    const htmlPath = join(tmp, `${name}.html`);
    const pngPath = join(outDir, `${name}.png`);
    writeFileSync(htmlPath, html);

    // Layout QA: measured in the real page
    const dom = dumpDom(chrome, htmlPath, width, height);
    const qaMatch = dom.match(/data-qa="([^"]*)"/);
    const logoMatch = dom.match(/data-logo="([^"]*)"/);
    let logoUsed = null;
    if (logoMatch) {
      logoUsed = JSON.parse(unesc(logoMatch[1]));
      const all = Object.entries(logoUsed.all).map(([k, v]) => `${k} ${v}`).join(", ");
      console.log(`  logo: ${logoUsed.used} ${logoUsed.ratio}:1 on ${logoUsed.on} ${logoUsed.bg} (${all})`);
      const min = brand.logo_min_contrast ?? 3;
      if (logoUsed.ratio < min) {
        // No scrim is added behind the logo: flag it for review instead
        note(`logo contrast only ${logoUsed.ratio}:1 (min ${min}:1), even with the best version. Flagged in review-notes.md`);
        logoFlags.push(`- ${name}.png: best logo version (${logoUsed.used}) reaches only ${logoUsed.ratio}:1 on ${logoUsed.bg}, below ${min}:1. All versions: ${all}.`);
      }
    } else if (hasLogoVariants) warn("logo picker did not run");
    if (!qaMatch) warn("layout QA did not run");
    else {
      const qa = JSON.parse(unesc(qaMatch[1]));
      if (qa.headlineLines > 3) warn(`headline runs to ${qa.headlineLines} lines (max 3)`);
      // Stacked single words read badly from 3 words up; a 2-word headline on 2 lines is fine
      if (qa.headlineWords > 2 && qa.headlineLines >= qa.headlineWords) warn("headline is one word per line");
      if (qa.outsideSafe?.length) warn(`outside the safe area: ${qa.outsideSafe.join(", ")}`);
      if (qa.overlap?.length) warn(`text overlaps the product: ${qa.overlap.join(", ")}`);
      if (qa.headlineOnProduct > 0.1) warn(`headline overlaps the product by ${Math.round(qa.headlineOnProduct * 100)}% (max 10%)`);
      else if (qa.headlineOnProduct != null) console.log(`  headline over product: ${Math.round(qa.headlineOnProduct * 100)}%`);
      // product should fill about 44% of the canvas height (600px on 1080x1350)
      const minProduct = Math.round((0.444 * height) / s);
      // a wide product that already spans 60%+ of the canvas width counts as big enough
      if (layout === "product-hero" && qa.productHeight < minProduct && qa.productWidthShare < 0.6) warn(`product is only ${qa.productHeight}px tall (min ${minProduct}px)`);
      if (qa.badgeOverflow) warn("badge text does not fit the badge");
      if (qa.panelFill != null) {
        // 1:1 panels are tall and narrow, so the bar is lower there
        const minFill = height / width <= 1.1 ? 0.35 : 0.5;
        if (qa.panelFill < minFill) warn(`copy fills only ${Math.round(qa.panelFill * 100)}% of the panel height (min ${minFill * 100}%)`);
        if (qa.panelFill > 1.01) warn(`copy overflows the panel (${Math.round(qa.panelFill * 100)}%)`);
        console.log(`  panel: copy fills ${Math.round(qa.panelFill * 100)}% of height, headline ${qa.headlinePx}px, ${qa.headlineLines} lines, ${Math.round(qa.headlineWidthShare * 100)}% of panel width`);
      }
      for (const t of qa.tooSmall ?? []) warn(`text too small: ${t}`);
      for (const f of qa.faint ?? []) warn(`text too faint: ${f}`);
    }

    screenshot(chrome, htmlPath, pngPath, width, height);
    report[basename(pngPath)] = { concept: row.concept, variant: row.variant, size: row.size, layout, style_pack: packName, text_position: position, logo: logoUsed?.used ?? "default", fails, notes };
    console.log(`Rendered ${label} ${layout}/${packName}/${position} -> ${pngPath}`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
if (!debug) {
  mkdirSync(join(jobDir, "raw"), { recursive: true });
  writeFileSync(join(jobDir, "raw", "qa.json"), JSON.stringify(report, null, 2) + "\n");
  // Logo contrast flags go into review-notes.md, in a section the render rewrites each time
  const notesPath = join(jobDir, "review-notes.md");
  if (existsSync(notesPath) || logoFlags.length) {
    const head = "## Render flags (written by render.mjs)";
    let md = existsSync(notesPath) ? readFileSync(notesPath, "utf8") : "# Review notes\n";
    const at = md.indexOf(head);
    if (at >= 0) md = md.slice(0, at).trimEnd() + "\n";
    if (logoFlags.length) md = md.trimEnd() + `\n\n${head}\n\nLogo contrast below the minimum. No scrim is added behind the logo, so these need a decision.\n\n${logoFlags.join("\n")}\n`;
    writeFileSync(notesPath, md);
  }
}
if (warnings) console.warn(`${warnings} failed check(s). Look at the renders before calling them done.`);
else console.log("All layout checks passed. Look at the renders before calling them done.");

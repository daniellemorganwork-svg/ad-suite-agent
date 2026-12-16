// Logo version picker, inlined before qa.js when brand.json has logo_variants.
// Measures the colour behind the logo (photo pixels, with the scrim, or the solid background) and swaps to
// the variant with the best contrast when the default logo falls below the brand's minimum (3:1 by default).
// Result goes to <body data-logo="...">.
(() => {
  const cfg = window.__LOGO;
  if (!cfg) return;
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (rgb) => {
    const c = rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const parseColour = (s) => (s.match(/[\d.]+/g) || []).slice(0, 4).map(Number);

  // Average colour of an <img> (object-fit: cover) under a rectangle, in page coordinates
  const sampleImage = (img, r) => {
    const box = img.getBoundingClientRect();
    const nw = img.naturalWidth, nh = img.naturalHeight;
    const k = Math.max(box.width / nw, box.height / nh);
    const pos = getComputedStyle(img).objectPosition.split(" ");
    const off = (v, free) => (v.endsWith("%") ? (parseFloat(v) / 100) * free : parseFloat(v));
    const ox = off(pos[0], box.width - nw * k), oy = off(pos[1] ?? "50%", box.height - nh * k);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(r.width)); c.height = Math.max(1, Math.round(r.height));
    const x = c.getContext("2d");
    x.drawImage(img, (r.left - box.left - ox) / k, (r.top - box.top - oy) / k, r.width / k, r.height / k, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const sum = [0, 0, 0]; let n = 0;
    for (let i = 0; i < d.length; i += 4) { sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; n++; }
    return sum.map((v) => v / n);
  };

  const run = () => {
    const logoImg = document.querySelector(".logo img");
    if (!logoImg) return;
    const r = logoImg.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const under = document.elementsFromPoint(cx, cy).filter((e) => !e.closest(".logo") && !e.classList.contains("safe"));
    let bg = null, source = "";
    for (const e of under) {
      if (e.tagName === "IMG") { bg = sampleImage(e, r); source = "photo"; break; }
      const c = parseColour(getComputedStyle(e).backgroundColor);
      if (c.length >= 3 && (c[3] === undefined || c[3] > 0.5)) { bg = c.slice(0, 3); source = "solid"; break; }
      if (e.classList.contains("ad")) {
        bg = hex(getComputedStyle(document.documentElement).getPropertyValue("--bg-top").trim()); source = "gradient"; break;
      }
    }
    if (!bg) return;
    // Darken by the top scrim, if the logo sits on a photo with one (strength 0.45 x pack scrim, fading out by 22-28% height)
    if (source === "photo") {
      const root = getComputedStyle(document.documentElement);
      const strength = parseFloat(root.getPropertyValue("--scrim")) * 0.45;
      const fade = Math.max(0, 1 - cy / (window.innerHeight * 0.25));
      const a = strength * fade;
      const sc = root.getPropertyValue("--scrim-rgb").trim().split(/\s+/).map(Number);
      bg = bg.map((v, i) => v * (1 - a) + sc[i] * a);
    }
    const options = [{ src: logoImg.getAttribute("src"), colour: cfg.colour, name: "default" }, ...cfg.variants];
    const scored = options.map((o) => ({ ...o, ratio: contrast(hex(o.colour), bg) }));
    let pick = scored[0];
    if (pick.ratio < cfg.min) pick = scored.reduce((a, b) => (b.ratio > a.ratio ? b : a));
    if (pick !== scored[0]) logoImg.src = pick.src;
    document.body.setAttribute("data-logo", JSON.stringify({
      used: pick.name, ratio: +pick.ratio.toFixed(2), default_ratio: +scored[0].ratio.toFixed(2), on: source,
      bg: "#" + bg.map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""),
    }));
  };
  // Run after fonts and images are ready, and before the QA script measures anything
  document.fonts.ready.then(() => {
    const imgs = [...document.images].filter((i) => !i.complete);
    Promise.all(imgs.map((i) => new Promise((res) => { i.onload = i.onerror = res; }))).then(run);
  });
})();

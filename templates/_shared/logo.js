// Logo version picker, inlined before qa.js when brand.json has logo_variants.
// Measures the colour behind the logo (photo pixels, with the scrim, or the solid background). If the default
// logo is below the brand minimum (3:1 by default), it uses the version that needs the least soft dark scrim
// behind it to reach the minimum, adding that scrim only when needed.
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
    // For each version, the lightest soft scrim behind the logo (alpha 0 to 0.8) that reaches the minimum.
    // The brand guide asks for a soft dark scrim behind the logo on busy photos.
    const sc = getComputedStyle(document.documentElement).getPropertyValue("--scrim-rgb").trim().split(/\s+/).map(Number);
    const blend = (a) => bg.map((v, i) => v * (1 - a) + (sc[i] ?? 0) * a);
    const scored = options.map((o) => {
      let a = 0;
      while (a <= 0.8 && contrast(hex(o.colour), blend(a)) < cfg.min) a = +(a + 0.05).toFixed(2);
      return { ...o, ratio0: contrast(hex(o.colour), bg), alpha: a <= 0.8 ? a : null };
    });
    const reachable = scored.filter((o) => o.alpha !== null);
    // Prefer no scrim with the default; otherwise the version that needs the least scrim
    const pick = reachable.length
      ? reachable.reduce((p, o) => (o.alpha < p.alpha ? o : p))
      : scored.reduce((p, o) => (o.ratio0 > p.ratio0 ? o : p));
    const alpha = pick.alpha ?? 0;
    if (pick.src !== logoImg.getAttribute("src")) logoImg.src = pick.src;
    if (alpha > 0) {
      const holder = logoImg.parentElement;
      if (getComputedStyle(holder).position === "static") holder.style.position = "relative";
      const s = document.createElement("div");
      s.className = "logo-scrim";
      const w = r.width * 2.4 + r.height * 0.8, h = r.height * 2;
      Object.assign(s.style, {
        position: "absolute", pointerEvents: "none",
        left: `${r.width / 2 - w / 2}px`, top: `${r.height / 2 - h / 2}px`, width: `${w}px`, height: `${h}px`,
        background: `radial-gradient(closest-side, rgb(${sc.join(" ")} / ${alpha}) 45%, rgb(${sc.join(" ")} / 0) 100%)`,
      });
      holder.insertBefore(s, logoImg);
      logoImg.style.position = "relative";
    }
    const ratio = contrast(hex(pick.colour), blend(alpha));
    document.body.setAttribute("data-logo", JSON.stringify({
      used: pick.name, ratio: +ratio.toFixed(2), default_ratio: +scored[0].ratio0.toFixed(2), on: source,
      scrim: alpha, bg: "#" + bg.map((v) => Math.round(v).toString(16).padStart(2, "0")).join(""),
    }));
  };
  // Run after fonts and images are ready, and before the QA script measures anything
  document.fonts.ready.then(() => {
    const imgs = [...document.images].filter((i) => !i.complete);
    Promise.all(imgs.map((i) => new Promise((res) => { i.onload = i.onerror = res; }))).then(run);
  });
})();

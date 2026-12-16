// Image prep, inlined first in every render. Runs before the logo picker and the QA checks (window.__ready).
// 1. product-hero: if the product image is not transparent (a photo, not a cut-out), sample the colour at its
//    edges, use it as the ad background and feather the photo edges, so the bottle sits in the scene, not a frame.
// 2. full-bleed / badge-offer with image_place: scale the image (image_scale x cover size) and move it so the
//    image_focus point lands at image_place on the canvas. Uncovered canvas takes the photo's edge colour and
//    the photo edges are feathered the same way.
window.__ready = (async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].filter((i) => !i.complete)
    .map((i) => new Promise((res) => { i.onload = i.onerror = res; })));
  const root = getComputedStyle(document.documentElement);
  const s = parseFloat(root.getPropertyValue("--s")) || 1;
  const FEATHER = 60 * s;

  // Pixels of an image at its natural size, or null if the canvas is blocked
  const pixels = (img) => {
    try {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext("2d");
      x.drawImage(img, 0, 0);
      return { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data };
    } catch { return null; }
  };
  // Average colour of the border strips on the given sides, and whether any edge pixel is see-through.
  // inset: how far in (natural px) to sample. Sampling where the feather ends matches the colour the eye
  // sees at the seam, which avoids a band where a photo darkens towards its edges.
  const edges = (p, sides = ["top", "right", "bottom", "left"], strip = 8, inset = 0) => {
    const sum = [0, 0, 0]; let n = 0, clear = 0;
    const add = (x, y) => {
      const i = (y * p.w + x) * 4;
      if (p.d[i + 3] < 250) clear++;
      sum[0] += p.d[i]; sum[1] += p.d[i + 1]; sum[2] += p.d[i + 2]; n++;
    };
    for (let k = 0; k < strip; k++) {
      for (let x = 0; x < p.w; x += 2) {
        if (sides.includes("top")) add(x, inset + k);
        if (sides.includes("bottom")) add(x, p.h - 1 - inset - k);
      }
      for (let y = 0; y < p.h; y += 2) {
        if (sides.includes("left")) add(inset + k, y);
        if (sides.includes("right")) add(p.w - 1 - inset - k, y);
      }
    }
    return { rgb: sum.map((v) => Math.round(v / n)), clearShare: clear / n };
  };
  // Soft fade on the given sides only (sides cut off by the canvas edge stay sharp)
  const feather = (el, sides = ["top", "right", "bottom", "left"]) => {
    const f = `${FEATHER}px`;
    const on = (side) => sides.includes(side);
    const m = `linear-gradient(to right, ${on("left") ? "transparent, #000 " + f : "#000, #000"}, ${on("right") ? "#000 calc(100% - " + f + "), transparent" : "#000"}), ` +
              `linear-gradient(to bottom, ${on("top") ? "transparent, #000 " + f : "#000, #000"}, ${on("bottom") ? "#000 calc(100% - " + f + "), transparent" : "#000"})`;
    el.style.maskImage = m; el.style.webkitMaskImage = m;
    el.style.maskComposite = "intersect"; el.style.webkitMaskComposite = "source-in";
  };
  const info = {};

  // 1. product-hero photo blending
  const prod = document.querySelector(".product");
  if (prod) {
    const p = pixels(prod);
    if (p) {
      const e = edges(p);
      if (e.clearShare < 0.02) {
        const k = prod.getBoundingClientRect().width / p.w;
        const fill = edges(p, undefined, 8, Math.round(FEATHER / k));
        document.querySelector(".ad").style.background = `rgb(${fill.rgb.join(" ")})`;
        feather(prod);
        info.product = { blended: true, edge: fill.rgb };
      }
    }
  }

  // 2. placed background image
  const place = window.__PLACE;
  const bg = document.querySelector(".bg");
  if (place && bg) {
    const W = window.innerWidth, H = window.innerHeight;
    const nw = bg.naturalWidth, nh = bg.naturalHeight;
    const k = Math.max(W / nw, H / nh) * place.scale;
    const w = nw * k, h = nh * k;
    const left = place.place[0] * W - place.focus[0] * w;
    const top = place.place[1] * H - place.focus[1] * h;
    Object.assign(bg.style, { inset: "auto", left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px`, objectFit: "fill" });
    // Sample only the photo sides that end up inside the canvas, as those meet the background
    const sides = [left > 0.5 && "left", left + w < W - 0.5 && "right", top > 0.5 && "top", top + h < H - 0.5 && "bottom"].filter(Boolean);
    if (sides.length) {
      const p = pixels(bg);
      // Extend the photo's own edge colours across the gap, row by row (or column by column), so a photo that
      // changes colour along its edge (amber wall above, darker floor below) carries on naturally
      if (p) {
        const inset = Math.round(FEATHER / k);
        const c = document.createElement("canvas"); c.width = W; c.height = H;
        const x = c.getContext("2d");
        x.fillStyle = `rgb(${edges(p, sides, 8, inset).rgb.join(" ")})`; x.fillRect(0, 0, W, H);
        const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
        const block = (ix, iy, bw, bh) => { // average colour of a block of natural pixels
          const x0 = clamp(Math.round(ix), 0, p.w - 1), y0 = clamp(Math.round(iy), 0, p.h - 1);
          const x1 = clamp(x0 + bw, 1, p.w), y1 = clamp(y0 + bh, 1, p.h);
          const sum = [0, 0, 0]; let n = 0;
          for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
            const i = (yy * p.w + xx) * 4; sum[0] += p.d[i]; sum[1] += p.d[i + 1]; sum[2] += p.d[i + 2]; n++;
          }
          return sum.map((v) => v / Math.max(1, n));
        };
        // Top and bottom gaps: one colour, the median of that edge. Extending column by column would drag
        // anything touching the edge (a reflection, a shadow) down the canvas as a streak.
        const median = (iy) => {
          const ch = [[], [], []];
          for (let xx = 0; xx < p.w; xx += 2) for (let yy = iy; yy < iy + 8; yy++) {
            const i = (yy * p.w + xx) * 4; ch[0].push(p.d[i]); ch[1].push(p.d[i + 1]); ch[2].push(p.d[i + 2]);
          }
          return ch.map((c) => c.sort((m, n) => m - n)[c.length >> 1]);
        };
        const rgbs = (c) => `rgb(${c.map(Math.round).join(" ")})`;
        const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
        const T = sides.includes("top") ? median(inset) : null;
        const B = sides.includes("bottom") ? median(p.h - inset - 8) : null;
        if (T) { x.fillStyle = rgbs(T); x.fillRect(0, 0, W, top + FEATHER); }
        if (B) { x.fillStyle = rgbs(B); x.fillRect(0, top + h - FEATHER, W, H); }
        // Left and right gaps: extend the photo's edge row by row, easing into the top and bottom colours
        // over twice the feather distance, so the joins have no visible line
        const STEP = 4, SPAN = 24; // canvas px per band; natural px averaged along the edge
        const ease = (y, c) => {
          if (T && y < top + FEATHER * 2) c = mix(c, T, clamp((top + FEATHER * 2 - y) / (FEATHER * 2), 0, 1));
          if (B && y > top + h - FEATHER * 2) c = mix(c, B, clamp((y - (top + h - FEATHER * 2)) / (FEATHER * 2), 0, 1));
          return rgbs(c);
        };
        for (let y = 0; y < H; y += STEP) {
          const iy = (y - top) / k - SPAN / 2;
          if (sides.includes("left")) { x.fillStyle = ease(y, block(inset, iy, 8, SPAN)); x.fillRect(0, y, left + FEATHER, STEP); }
          if (sides.includes("right")) { x.fillStyle = ease(y, block(p.w - inset - 8, iy, 8, SPAN)); x.fillRect(left + w - FEATHER, y, W, STEP); }
        }
        const ad = document.querySelector(".ad");
        ad.style.background = `url(${c.toDataURL()}) 0 0 / 100% 100% no-repeat`;
        window.__bgCanvas = c; // the logo picker samples this
      }
      feather(bg, sides);
    }
    // With a known product box (brand.json subject_box), keep the copy column clear of the product
    const subj = window.__SUBJECT, copy = document.querySelector(".copy");
    if (subj && copy) {
      const pLeft = left + subj.box[0] * w, pRight = left + subj.box[2] * w;
      const margin = parseFloat(root.getPropertyValue("--margin")), gap = 24 * s;
      const main = document.querySelector("main");
      const room = main.classList.contains("pos-bottom-left") ? pLeft - margin - gap
        : main.classList.contains("pos-bottom-right") ? W - pRight - margin - gap : null;
      // Only narrow the copy if the product reaches down (or up) into the copy's rows
      const cr = copy.getBoundingClientRect();
      const pTop = top + subj.box[1] * h, pBottom = top + subj.box[3] * h;
      const sharesRows = pBottom > cr.top && pTop < cr.bottom;
      if (sharesRows && room !== null && room > 200 * s) copy.style.maxWidth = `${Math.min(room, copy.getBoundingClientRect().width || room)}px`;
      info.copyRoom = room && Math.round(room);
    }
    info.placed = { left: Math.round(left), top: Math.round(top), width: Math.round(w), height: Math.round(h), sides };
  }
  document.body.setAttribute("data-image", JSON.stringify(info));
})();

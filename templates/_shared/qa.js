// Layout QA, inlined into every render. Writes results to <body data-qa="..."> for render.mjs to read.
// Waits for image.js and logo.js (window.__ready) so it measures the final layout.
(window.__ready ?? document.fonts.ready).then(() => {
  const root = getComputedStyle(document.documentElement);
  const s = parseFloat(root.getPropertyValue("--s")) || 1;
  const tol = 10 * s; // allows for letter-spacing and glyph overhang
  const q = {};

  const h = document.querySelector(".headline");
  if (h) {
    const lh = parseFloat(getComputedStyle(h).lineHeight);
    q.headlineLines = Math.round(h.getBoundingClientRect().height / lh);
    q.headlineWords = h.textContent.trim().split(/\s+/).length;
  }

  const safe = document.querySelector(".safe").getBoundingClientRect();
  const texty = [...document.querySelectorAll(".eyebrow, .headline, .button, .fine-print, .badge, .logo img")]
    .filter((e) => e.getClientRects().length); // skip hidden (empty) elements
  q.outsideSafe = texty
    .filter((e) => {
      const r = e.getBoundingClientRect();
      return r.left < safe.left - tol || r.right > safe.right + tol || r.top < safe.top - tol || r.bottom > safe.bottom + tol;
    })
    .map((e) => e.className || e.tagName.toLowerCase());

  const prod = document.querySelector(".product");
  if (prod) {
    const p = prod.getBoundingClientRect();
    q.productHeight = Math.round(p.height / s);
    q.productWidthShare = +(p.width / window.innerWidth).toFixed(2);
    q.overlap = [...document.querySelectorAll(".eyebrow, .headline, .button")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return !(r.right <= p.left || r.left >= p.right || r.bottom <= p.top || r.top >= p.bottom);
      })
      .map((e) => e.className);
  }

  // Minimum type sizes at 1080 width, so everything reads on a phone
  const MIN = { ".eyebrow": 26, ".button": 26, ".badge": 28, ".fine-print": 20 };
  q.tooSmall = [];
  for (const [sel, min] of Object.entries(MIN)) {
    for (const e of document.querySelectorAll(sel)) {
      if (!e.textContent.trim()) continue;
      const size = parseFloat(getComputedStyle(e).fontSize) / s;
      if (size < min - 0.1) q.tooSmall.push(`${sel.slice(1)} ${size.toFixed(1)}px (min ${min}px)`);
    }
  }
  // Fine print must be at least 70% opacity, counting any faded parent
  q.faint = [];
  for (const e of document.querySelectorAll(".fine-print")) {
    if (!e.textContent.trim()) continue;
    let op = 1;
    for (let n = e; n && n.nodeType === 1; n = n.parentElement) op *= parseFloat(getComputedStyle(n).opacity);
    if (op < 0.7) q.faint.push(`fine-print opacity ${Math.round(op * 100)}% (min 70%)`);
  }

  // Text panel (split): the copy should fill at least half the panel's usable height
  // (panel height minus its padding, which holds the safe margins and 9:16 UI zones)
  const panel = document.querySelector(".panel");
  const copyBlock = document.querySelector(".copy");
  if (panel && copyBlock) {
    const ps = getComputedStyle(panel);
    const usable = panel.clientHeight - parseFloat(ps.paddingTop) - parseFloat(ps.paddingBottom);
    q.panelFill = +(copyBlock.getBoundingClientRect().height / usable).toFixed(2);
    q.headlineWidthShare = +(document.querySelector(".headline").getBoundingClientRect().width / panel.clientWidth).toFixed(2);
    q.headlinePx = Math.round(parseFloat(getComputedStyle(document.querySelector(".headline")).fontSize) / s);
  }

  // Headline over the main product: brand.json gives the product's box in its photo (subject_box, in %).
  // Map it onto the canvas through the image's object-fit and position, and measure how much of the headline covers it.
  const subj = window.__SUBJECT;
  const photo = document.querySelector(".bg, .media img, .product");
  if (subj && photo && h) {
    const box = photo.getBoundingClientRect();
    const st = getComputedStyle(photo);
    const nw = photo.naturalWidth, nh = photo.naturalHeight;
    let kx, ky, ox = 0, oy = 0;
    if (st.objectFit === "fill") { kx = box.width / nw; ky = box.height / nh; }
    else {
      kx = ky = (st.objectFit === "contain" ? Math.min : Math.max)(box.width / nw, box.height / nh);
      const pos = st.objectPosition.split(" ");
      const off = (v, free) => (v.endsWith("%") ? (parseFloat(v) / 100) * free : parseFloat(v));
      ox = off(pos[0], box.width - nw * kx); oy = off(pos[1] ?? "50%", box.height - nh * ky);
    }
    const [x1, y1, x2, y2] = subj.box;
    const p = { left: box.left + ox + x1 * nw * kx, right: box.left + ox + x2 * nw * kx, top: box.top + oy + y1 * nh * ky, bottom: box.top + oy + y2 * nh * ky };
    const r = h.getBoundingClientRect();
    const ix = Math.max(0, Math.min(r.right, p.right) - Math.max(r.left, p.left));
    const iy = Math.max(0, Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top));
    q.headlineOnProduct = +((ix * iy) / (r.width * r.height)).toFixed(2);
    q.productBox = [p.left, p.top, p.right, p.bottom].map((v) => Math.round(v / s));
  }

  const badge = document.querySelector(".badge");
  if (badge) q.badgeOverflow = badge.scrollHeight > badge.clientHeight + 1 || badge.scrollWidth > badge.clientWidth + 1;

  document.body.setAttribute("data-qa", JSON.stringify(q));
});

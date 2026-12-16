// Layout QA, inlined into every render. Writes results to <body data-qa="..."> for render.mjs to read.
document.fonts.ready.then(() => {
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

  const badge = document.querySelector(".badge");
  if (badge) q.badgeOverflow = badge.scrollHeight > badge.clientHeight + 1 || badge.scrollWidth > badge.clientWidth + 1;

  document.body.setAttribute("data-qa", JSON.stringify(q));
});

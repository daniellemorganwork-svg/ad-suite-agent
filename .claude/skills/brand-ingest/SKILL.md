---
name: brand-ingest
description: Read a client's brand guide, intake form and images from clients/<client>/inputs/ and build their brand.json, personas.md and brand-notes.md. Use when setting up a new client or when a client sends an updated brand guide.
---

# Brand ingest

## Steps
1. Ask which client folder to use if it isn't clear.
2. Read everything in clients/<client>/inputs/. For .docx files, extract the text with the mammoth npm package (install it if missing). PDFs and images can be read directly. Read intake-form.docx too if it exists.
3. Build clients/<client>/brand.json using the same structure as clients/test-brand/brand.json. Fill colours (hex), fonts, logo file and rules, tone words, tagline, banned words, CTA options, default style pack and preferred layouts.
4. Only use what the sources say. Anything missing or unclear is "TB". Never invent facts, prices, claims or offers.
5. Fonts: if they are Google Fonts, set them up so the templates load them. If not, pick the closest Google Font, mark it as a substitute and tell me.
6. Contrast: check the text and button colour pairings against WCAG AA (4.5:1 for small text, 3:1 for large headlines). List any that fail and suggest a safe pairing.
7. Images: list every image with its size and a short description, sort them into logo, product, lifestyle and scene, and flag anything under 1080px wide. If the logo has a solid background, make a transparent PNG copy in inputs/ and say so.
8. Write clients/<client>/personas.md with 2 or 3 customer personas based only on the sources. Mark guesses as TB.
9. Write clients/<client>/brand-notes.md: one page with the palette, fonts, voice, do's and don'ts, claims to avoid, and a "TB, needs client confirmation" list.
10. Finish with a 5-bullet read-back and ask me to confirm before anything is used in ads.

## Rules
- The client's brand guide always wins over style pack defaults.
- No em dashes in anything you write.
- Do not commit client inputs to git.

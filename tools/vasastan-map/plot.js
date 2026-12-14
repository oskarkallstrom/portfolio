// Diagnostic top-down plot of the processed map data (a check for whoever edits the map, not part of the site).
// usage: node plot.js <data.json> <out.png> x0 z0 x1 z1 [px per m]
import fs from 'node:fs';
import { chromium } from '@playwright/test';
const [, , DATA, OUT, X0, Z0, X1, Z1, SC] = process.argv;
// Names come from the OpenStreetMap download: escape them before they go into the SVG.
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const d = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const x0 = +X0,
  z0 = +Z0,
  x1 = +X1,
  z1 = +Z1,
  sc = +(SC || 1);
const W = Math.round((x1 - x0) * sc),
  H = Math.round((z1 - z0) * sc);
const pt = (x, z) => `${((x - x0) * sc).toFixed(1)},${((z - z0) * sc).toFixed(1)}`;
const ring = (f) => {
  const a = [];
  for (let i = 0; i < f.length; i += 2) a.push(pt(f[i], f[i + 1]));
  return a.join(' ');
};
let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" style="background:#f4f1ea;font-family:sans-serif">`;
const GC = ['#b8d9a0', '#cfe6b8', '#e6d3a0', '#a8d8b0', '#8fbf7a'];
for (const g of d.g) s += `<polygon points="${ring(g[1])}" fill="${GC[g[0]] || '#cde'}" stroke="none"/>`;
for (const w of d.w)
  s += w[0]
    ? `<polygon points="${ring(w[2])}" fill="#9cc7e8"/>`
    : `<polyline points="${ring(w[2])}" fill="none" stroke="#9cc7e8" stroke-width="${w[1] * sc}"/>`;
for (const b of d.b)
  s += `<polygon points="${ring(b[4])}" fill="${b[2] & 2 ? '#e08a5a' : b[2] & 1 ? '#8a7fb8' : '#9a958c'}" stroke="#6a665e" stroke-width="0.4"/>`;
const SWD = d.sw || [2.5, 8, 4.5, 8, 10, 12, 15];
const hi = { Gästrikegatan: '#d22', Hälsingegatan: '#22c', 'made-up': '#f80' };
for (const st of d.s) {
  const c = hi[st[0]] || (st[1] === 0 ? '#ddd' : '#fff');
  s += `<polyline points="${ring(st[2])}" fill="none" stroke="${c}" stroke-width="${Math.max(1, (st[1] === 0 ? 1.5 : SWD[st[1]] * 0.8) * sc)}" stroke-linecap="round" opacity="0.95"/>`;
}
const seen = new Set();
for (const st of d.s) {
  if (!st[0] || st[1] < 3 || seen.has(st[0])) continue;
  const p = st[2],
    n = p.length / 2,
    m = Math.floor(n / 2) * 2;
  const x = p[m],
    z = p[m + 1];
  if (x < x0 || x > x1 || z < z0 || z > z1) continue;
  seen.add(st[0]);
  s += `<text x="${(x - x0) * sc}" y="${(z - z0) * sc}" font-size="${11}" fill="${hi[st[0]] || '#333'}" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(st[0])}</text>`;
}
for (const [k, v] of Object.entries(d.lm || {})) {
  const [x, z] = v;
  if (x < x0 || x > x1 || z < z0 || z > z1) continue;
  s += `<circle cx="${(x - x0) * sc}" cy="${(z - z0) * sc}" r="4" fill="#000"/><text x="${(x - x0) * sc + 6}" y="${(z - z0) * sc + 4}" font-size="12" font-weight="bold" fill="#000" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(k)}</text>`;
}
// grid every 100 m
for (let gx = Math.ceil(x0 / 100) * 100; gx <= x1; gx += 100)
  s += `<line x1="${(gx - x0) * sc}" y1="0" x2="${(gx - x0) * sc}" y2="${H}" stroke="#000" stroke-opacity="0.12"/><text x="${(gx - x0) * sc + 2}" y="10" font-size="9">${gx}</text>`;
for (let gz = Math.ceil(z0 / 100) * 100; gz <= z1; gz += 100)
  s += `<line x1="0" y1="${(gz - z0) * sc}" x2="${W}" y2="${(gz - z0) * sc}" stroke="#000" stroke-opacity="0.12"/><text x="2" y="${(gz - z0) * sc - 2}" font-size="9">${gz}</text>`;
if (d.house) {
  const [hx, hz] = d.house.c;
  s += `<circle cx="${(hx - x0) * sc}" cy="${(hz - z0) * sc}" r="6" fill="none" stroke="#f0f" stroke-width="3"/>`;
}
s += '</svg>';
(async () => {
  // CHROME_PATH (optional) points to a Chrome or Chromium binary, as for the tests and the PDF step.
  const br = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const pg = await br.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await pg.setContent(`<html><body style="margin:0">${s}</body></html>`);
  await pg.screenshot({ path: OUT });
  await br.close();
  console.log('wrote', OUT, W, H);
})();

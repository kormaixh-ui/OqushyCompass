// Trains W.E.E.K's intent model and writes ../week-model.js. Plain Node, no packages: node training/train.js
'use strict';
const fs = require('fs');
const path = require('path');
const W = require('../week.js');
const { templates, fill, heldOut, fresh } = require('./data.js');

let seed = 7;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

const labels = Object.keys(templates);
const H = 24, C = labels.length, D = W.DIM, PER_CLASS = 900, EPOCHS = 14;

function typo(s) {
  if (rnd() > 0.15 || s.length < 6) return s;
  const i = 1 + Math.floor(rnd() * (s.length - 2));
  return rnd() < 0.5 ? s.slice(0, i) + s.slice(i + 1) : s.slice(0, i) + s[i + 1] + s[i] + s.slice(i + 2);
}
const rows = [];
labels.forEach((l, y) => {
  for (let i = 0; i < PER_CLASS; i++) rows.push({ f: W.features(typo(fill(pick(templates[l]), pick))), y });
});

const w1 = Float64Array.from({ length: D * H }, () => (rnd() - 0.5) * 0.3);
const w2 = Float64Array.from({ length: H * C }, () => (rnd() - 0.5) * 0.5);
const b1 = new Float64Array(H), b2 = new Float64Array(C);

for (let e = 0; e < EPOCHS; e++) {
  const lr = 0.25 * (1 - e / EPOCHS) + 0.01;
  let loss = 0;
  for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  for (const { f, y } of rows) {
    // Dropping some features each time stops the net from leaning on one word.
    const idx = f.idx.filter(() => rnd() > 0.25), v = f.value;
    const h = b1.slice(), o = b2.slice();
    for (const x of idx) for (let j = 0; j < H; j++) h[j] += w1[x * H + j] * v;
    for (let j = 0; j < H; j++) if (h[j] > 0) for (let c = 0; c < C; c++) o[c] += h[j] * w2[j * C + c];
    const max = Math.max(...o), ex = o.map((z) => Math.exp(z - max)), sum = ex.reduce((a, b) => a + b);
    const g = ex.map((z, c) => z / sum - (c === y ? 0.95 : 0.05 / (C - 1)));
    loss -= Math.log(ex[y] / sum + 1e-12);
    for (let j = 0; j < H; j++) {
      if (h[j] <= 0) continue;
      let gh = 0;
      for (let c = 0; c < C; c++) { gh += g[c] * w2[j * C + c]; w2[j * C + c] -= lr * g[c] * h[j]; }
      b1[j] -= lr * gh * 0.1;
      for (const x of idx) w1[x * H + j] -= lr * gh * v;
    }
    for (let c = 0; c < C; c++) b2[c] -= lr * g[c] * 0.1;
  }
  console.log('epoch', e + 1, 'loss', (loss / rows.length).toFixed(3));
}

function quantize(w) {
  let max = 0; for (const x of w) max = Math.max(max, Math.abs(x));
  const s = max / 127;
  return { b64: Buffer.from(Int8Array.from(w, (x) => Math.round(x / s)).buffer).toString('base64'), s: Number(s.toPrecision(6)) };
}
const q1 = quantize(w1), q2 = quantize(w2), r = (a) => Array.from(a, (x) => Number(x.toFixed(4)));
const model = { labels, hidden: H, w1: q1.b64, s1: q1.s, b1: r(b1), w2: q2.b64, s2: q2.s, b2: r(b2) };
fs.writeFileSync(path.join(__dirname, '..', 'week-model.js'),
  '// Made by training/train.js. Do not edit by hand.\nwindow.WEEK_MODEL = ' + JSON.stringify(model) + ';\n');

W.loadModel(model);
for (const [name, set] of [['checked while tuning', heldOut], ['fresh, never used for tuning', fresh]]) {
  let ok = 0, n = 0;
  for (const [l, list] of Object.entries(set)) for (const s of list) {
    const c = W.classify(s); n++;
    if (c.intent === l) ok++; else console.log('  wrong:', s, '| expected', l, 'got', c.intent, c.sure.toFixed(2));
  }
  console.log(`${name}: ${ok} of ${n} right`);
}

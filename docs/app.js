'use strict';
/* Retail Lens interface. Calculations live in model.js; the Customers view lives in customers.js (Diego Delgado).
   Plotly is loaded after the page content, so the headline and main action appear first. */
const $ = id => document.getElementById(id), R = window.Retail;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SNAPSHOT = document.documentElement.classList.contains('snapshot');
// Validated categorical palette (first three slots pass all-pair colour-vision checks in both themes)
const PALETTE = {
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  // Neapolitan: blueberry, chocolate, strawberry, then caramel, mint, orange, grape, pistachio (validated for colour-blind readers on #fffdf9)
  light: ['#5b6fd6', '#93491f', '#e0577a', '#b07d00', '#0f8a6e', '#c2410c', '#8d5bc6', '#5f8a12'],
};
const KNOWN = ['Electronics', 'Clothing', 'Beauty'];
const SEQ = {
  light: [[0, '#fbe9ec'], [.25, '#f4bcc7'], [.5, '#e57f96'], [.75, '#c23e58'], [1, '#7a1e33']],
  dark: [[0, '#0e2244'], [.25, '#1757ac'], [.5, '#257de0'], [.75, '#6aabf1'], [1, '#cce3fd']],
};
const METRICS = { revenue: { name: 'Revenue', dec: 0 }, count: { name: 'Transactions', dec: 0 }, units: { name: 'Units sold', dec: 0 }, aov: { name: 'Average purchase', dec: 2 } };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TABS = ['overview', 'explore', 'compare', 'customers', 'whatif', 'transactions'];
const HAS_GL = (() => { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); } catch (e) { return false; } })();
const CAMS = {
  iso: { eye: { x: 1.38, y: 1.38, z: 0.74 }, up: { x: 0, y: 0, z: 1 }, center: { x: 0, y: 0, z: -0.2 } },
  top: { eye: { x: 0, y: 0.001, z: 2.5 }, up: { x: 0, y: 1, z: 0 }, center: { x: 0, y: 0, z: 0 } },
  front: { eye: { x: 0, y: -2.4, z: 0.25 }, up: { x: 0, y: 0, z: 1 }, center: { x: 0, y: 0, z: 0 } },
  side: { eye: { x: 2.4, y: 0, z: 0.25 }, up: { x: 0, y: 0, z: 1 }, center: { x: 0, y: 0, z: 0 } },
};

let data = window.RETAIL_DATA, uploadedData = false, current = [], page = 0, COLORS = {}, base = {}, plotlyReady = false;
let MONTHS = [], MI = new Map(), CATS = [], GENDERS = [], AGES = [18, 64];
const S = { tab: 'overview', m0: 0, m1: 0, cats: new Set(), genders: new Set(), a0: 18, a1: 64, metric: 'revenue', split: false,
  sort: 'date', dir: -1, A: null, B: null, pick: 'A', ax: 'age', ay: 'month', az: 'amount', jitter: true, scn: {}, surfaceCat: null, selected: null };

/* ---------- Small helpers ---------- */
const theme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const signed = (n, d = 0) => (n > 0 ? '+' : n < 0 ? '−' : '±') + fmt(Math.abs(n), d);
const kfmt = n => Math.abs(n) >= 1000 ? fmt(n / 1000, 1) + 'k' : fmt(n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const label = m => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const longLabel = m => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const short = m => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
const weekday = r => (new Date(r.date + 'T00:00:00Z').getUTCDay() + 6) % 7;
const color = c => COLORS[c] || css('--neutral');
const hexA = (hex, a) => { const h = hex.replace('#', ''), n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
const config = { responsive: true, displaylogo: false, displayModeBar: 'hover', modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d'], toImageButtonOptions: { format: 'png', scale: 2 } };
const minMax = arr => arr.reduce((a, v) => [Math.min(a[0], v), Math.max(a[1], v)], [Infinity, -Infinity]);
function jit(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 1000 / 1000 - .5) * .44; }

function setColors() {
  const p = PALETTE[theme()], extra = CATS.filter(c => !KNOWN.includes(c)).sort();
  COLORS = {};
  KNOWN.forEach((c, i) => { if (CATS.includes(c) || data === window.RETAIL_DATA) COLORS[c] = p[i]; });
  extra.forEach((c, i) => COLORS[c] = p[Math.min(3 + i, p.length - 1)]);
}
function makeBase() {
  const muted = css('--muted'), grid = css('--grid'), text = css('--text');
  base = {
    paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: css('--font'), color: muted, size: 11 },
    margin: { l: 56, r: 20, t: 24, b: 44 },
    xaxis: { showgrid: false, zeroline: false, linecolor: grid, tickcolor: grid },
    yaxis: { gridcolor: grid, zeroline: false, tickformat: ',~s' },
    hoverlabel: { bgcolor: css('--tip'), bordercolor: css('--border-strong'), font: { color: text, family: css('--font'), size: 12 } },
    legend: { font: { color: muted } },
  };
}
function plot(id, traces, extra = {}) {
  if (!plotlyReady) return;
  const el = $(id); if (!el) return;
  return Plotly.react(el, traces, { ...base, ...extra }, config);
}
function axis3(title, extra = {}) {
  const g = css('--grid-solid'), m = css('--muted');
  return { title: { text: title, font: { size: 12, color: css('--text'), family: css('--font') } }, gridcolor: g, gridwidth: 1, zeroline: false, linecolor: css('--border-strong'), linewidth: 2, showline: true,
    showbackground: true, backgroundcolor: css('--plane-solid'), tickfont: { size: 10, color: m }, nticks: 7, ticklen: 0, showspikes: false, ...extra };
}
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }

/* ---------- KPI tiles: count-up + sparkline ---------- */
const lastShown = {};
function kpi(name, value, note, spark) {
  const m = String(value).match(/^([+−-]?)([\d,]*\.?\d+)(%?)$/);
  const dec = m && m[2].includes('.') ? m[2].split('.')[1].length : 0;
  const attrs = m ? ` data-target="${m[2].replace(/,/g, '')}" data-dec="${dec}" data-pre="${m[1]}" data-suf="${m[3]}"` : '';
  return `<div class="kpi tilt" data-key="${esc(name)}"><div class="kpi-label">${esc(name)}</div><div class="kpi-value"${attrs}>${esc(value)}</div><div class="kpi-note">${esc(note)}</div>${spark ? sparkline(spark) : ''}</div>`;
}
function sparkline(vals) {
  const n = vals.length, pts = vals.map((y, i) => Number.isFinite(y) ? [i, y] : null).filter(Boolean);
  if (pts.length < 2) return '';
  const [lo, hi] = minMax(pts.map(p => p[1]));
  const xy = pts.map(([i, y]) => [(i / (n - 1)) * 100, 27 - ((y - lo) / (hi - lo || 1)) * 22]);
  const d = 'M' + xy.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' L');
  return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path class="spark-area" d="${d} L${xy.at(-1)[0].toFixed(1)} 30 L${xy[0][0].toFixed(1)} 30Z"/><path class="spark-line" d="${d}"/></svg>`;
}
function animateNumbers(root) {
  root.querySelectorAll('[data-target]').forEach(el => {
    const key = el.closest('[data-key]').dataset.key, to = +el.dataset.target, dec = +el.dataset.dec, pre = el.dataset.pre, suf = el.dataset.suf;
    const from = lastShown[key] ?? 0; lastShown[key] = to;
    if (reduceMotion || from === to) return;
    const t0 = performance.now(), dur = 600;
    const f = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = pre + fmt(from + (to - from) * e, dec) + suf; if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  });
}

/* ---------- 3D camera helpers ---------- */
function getCam(id) {
  const el = $(id);
  try { const c = el._fullLayout.scene._scene.getCamera(); return { eye: { ...c.eye }, up: { ...c.up }, center: { ...c.center } }; } catch (e) { }
  try { const c = el.layout.scene.camera; if (c && c.eye) return JSON.parse(JSON.stringify(c)); } catch (e) { }
  return null;
}
const flights = {};
function flyTo(id, to, dur = 650) {
  const el = $(id); if (!plotlyReady || !el || !el._fullLayout) return;
  cancelAnimationFrame(flights[id]);
  const from = getCam(id) || to;
  if (reduceMotion) { Plotly.relayout(el, { 'scene.camera': to }); return; }
  const t0 = performance.now(); let busy = false;
  const lerp = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k });
  const step = now => {
    const k = Math.min(1, (now - t0) / dur), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    if (!busy || k === 1) {
      busy = true;
      Plotly.relayout(el, { 'scene.camera': { eye: lerp(from.eye, to.eye, e), up: lerp(from.up, to.up || from.up, e), center: lerp(from.center, to.center || from.center, e) } }).then(() => busy = false, () => busy = false);
    }
    if (k < 1) flights[id] = requestAnimationFrame(step);
  };
  flights[id] = requestAnimationFrame(step);
}
function rotateBy(id, deg, tilt = 0) {
  const c = getCam(id); if (!c) return;
  const r = Math.hypot(c.eye.x, c.eye.y), th = Math.atan2(c.eye.y, c.eye.x) + deg * Math.PI / 180;
  flyTo(id, { ...c, eye: { x: r * Math.cos(th), y: r * Math.sin(th), z: Math.max(.15, Math.min(2.4, c.eye.z + tilt)) } }, 450);
}
const spins = {}, visible = {};
function setSpin(id, on) {
  cancelAnimationFrame(spins[id]); delete spins[id];
  const btn = $('cloudSpin');
  if (btn) btn.setAttribute('aria-pressed', String(!!on));
  if (!on || !plotlyReady || !HAS_GL || SNAPSHOT) return;
  let last = 0, busy = false;
  const tick = now => {
    spins[id] = requestAnimationFrame(tick);
    if (busy || now - last < 33 || document.hidden || visible[id] === false) return;
    const el = $(id); if (!el.offsetParent || !el._fullLayout) return;
    const c = getCam(id); if (!c) return;
    const dt = last ? Math.min(80, now - last) : 33; last = now;
    const r = Math.hypot(c.eye.x, c.eye.y), th = Math.atan2(c.eye.y, c.eye.x) + 0.0042 * dt / 16;
    busy = true;
    Plotly.relayout(el, { 'scene.camera.eye': { x: r * Math.cos(th), y: r * Math.sin(th), z: c.eye.z } }).then(() => busy = false, () => busy = false);
  };
  spins[id] = requestAnimationFrame(tick);
}

/* ================= HERO: the 3D revenue skyline (Three.js scene lives in hero3d.js) ================= */
const HERO = { ms: [], cats: [], cells: {}, spots: [], story: [], active: null, activeIndex: null, scene: null, mode: null };
const H3 = () => HERO.scene;
function heroData() {
  const rows = window.RETAIL_DATA, ms = [...new Set(rows.map(r => r.date.slice(0, 7)))].sort().filter(m => m <= '2023-12');
  const cats = KNOWN.filter(c => rows.some(r => r.category === c)), inRange = rows.filter(r => r.date.slice(0, 7) <= '2023-12');
  const cells = {}; cats.forEach(c => cells[c] = ms.map(m => R.stats(inRange.filter(r => r.category === c && r.date.startsWith(m)))));
  const totals = ms.map((m, i) => cats.reduce((s, c) => s + cells[c][i].revenue, 0)), s = R.stats(inRange);
  Object.assign(HERO, { ms, cats, cells, totals, stats: s });
  const peak = cats.flatMap((c, j) => ms.map((m, i) => ({ c, j, i, v: cells[c][i].revenue }))).sort((a, b) => b.v - a.v)[0];
  const best = totals.indexOf(Math.max(...totals)), worst = totals.indexOf(Math.min(...totals)), last = ms.length - 1;
  const catRev = cats.map(c => ({ c, v: cells[c].reduce((t, x) => t + x.revenue, 0) })).sort((a, b) => b.v - a.v), top = catRev[0], topJ = cats.indexOf(top.c);
  const high = R.stats(inRange.filter(r => r.price >= 300)), mid = (ms.length - 1) / 2, avg = s.revenue / ms.length;
  const tallest = i => cats.map((c, j) => [j, cells[c][i].revenue]).sort((a, b) => b[1] - a[1])[0][0];
  const month = i => cats.map((_, j) => [i, j]), row = j => ms.map((_, i) => [i, j]);
  const near = (i, j, extra = {}) => ({ i, j, theta: .38 + (i - mid) / ms.length * .8, phi: .98, radius: j == null ? 13.5 : 11.5, y: 1.6, ...extra });
  const HOME = { theta: .62, phi: 1.04, radius: 20, i: null, j: null, y: 1.5 };
  const tag = (title, value) => ({ html: `<b>${esc(title)}</b><span>${esc(value)}</span>` });
  HERO.spots = [
    { title: 'Peak tower', sub: `${peak.c} · ${short(ms[peak.i])}`, c: color(peak.c), view: near(peak.i, peak.j), focus: [[peak.i, peak.j]], ann: { i: peak.i, j: peak.j, ...tag('Peak tower', fmt(peak.v)) },
      h: `${peak.c} in ${longLabel(ms[peak.i])}`, p: `The single biggest category-month of the year: ${fmt(cells[peak.c][peak.i].count)} transactions averaging ${fmt(cells[peak.c][peak.i].aov)} each.`, big: fmt(peak.v), bigSub: 'revenue' },
    { title: 'Best month', sub: longLabel(ms[best]), c: css('--accent'), view: near(best, null), focus: month(best), ann: { i: best, j: tallest(best), ...tag(longLabel(ms[best]), fmt(totals[best]) + ' total') },
      h: `${longLabel(ms[best])} sold the most`, p: `${fmt((totals[best] / avg - 1) * 100, 0)}% above the monthly average of ${fmt(avg)} across all three categories.`, big: fmt(totals[best]), bigSub: 'total revenue' },
    { title: 'Slowest month', sub: longLabel(ms[worst]), c: css('--neutral'), view: near(worst, null), focus: month(worst), ann: { i: worst, j: tallest(worst), ...tag(longLabel(ms[worst]), fmt(totals[worst]) + ' total') },
      h: `${longLabel(ms[worst])} was the quietest`, p: `${fmt((1 - totals[worst] / avg) * 100, 0)}% below the monthly average. Open Compare months to see whether fewer sales or smaller baskets caused the dip.`, big: fmt(totals[worst]), bigSub: 'total revenue', action: { label: 'Compare this month', tab: 'compare', A: Math.max(0, worst - 1), B: worst } },
    { title: 'Top category', sub: top.c, c: color(top.c), view: { i: null, j: topJ, theta: 1.42, phi: .96, radius: 17, y: 1.5 }, focus: row(topJ), ann: { i: cells[top.c].map(x => x.revenue).indexOf(Math.max(...cells[top.c].map(x => x.revenue))), j: topJ, ...tag(top.c, fmt(top.v / s.revenue * 100, 1) + '% of revenue') },
      h: `${top.c} leads, just`, p: `${fmt(top.v / s.revenue * 100, 1)}% of revenue. The three categories are within a few points of each other, so no single line dominates.`, big: fmt(top.v), bigSub: 'revenue in 2023' },
    { title: 'Price drives revenue', sub: `${fmt(high.revenue / s.revenue * 100, 0)}% from 300+ items`, c: css('--accent'), view: HOME, focus: null, ann: null,
      h: 'Expensive items carry the year', p: `Items priced 300 or 500 are ${fmt(high.count / s.count * 100, 0)}% of transactions but ${fmt(high.revenue / s.revenue * 100, 0)}% of revenue. That is why towers jump between months: a few big baskets move the total.`, big: fmt(high.revenue / s.revenue * 100, 0) + '%', bigSub: 'of revenue', action: { label: 'See price tiers', tab: 'customers' } },
  ];
  const reb = Math.min(last, worst + 1), pct = (a, b) => fmt((a / b - 1) * 100, 0);
  HERO.story = [
    { title: '2023 at a glance', p: `${fmt(s.count)} transactions brought in ${fmt(s.revenue)} across ${cats.length} categories. Each tower is one category in one month; taller means more revenue.`, big: kfmt(s.revenue), bigSub: 'revenue in 2023', view: HOME, focus: null, c: css('--accent') },
    { title: 'The year opens', p: `January brings in ${fmt(totals[0])}, ${totals[0] >= avg ? 'above' : 'below'} the monthly average of ${fmt(avg)}.`, big: fmt(totals[0]), bigSub: longLabel(ms[0]), view: near(0, null), focus: month(0), ann: { i: 0, j: tallest(0), ...tag(longLabel(ms[0]), fmt(totals[0])) }, c: css('--accent') },
    ...HERO.spots.slice(0, 3).map(sp => ({ title: sp.h, p: sp.p, big: sp.big, bigSub: sp.bigSub, view: sp.view, focus: sp.focus, ann: sp.ann, c: sp.c })),
    ...(reb !== worst ? [{ title: `${longLabel(ms[reb])} bounces back`, p: `Revenue recovers to ${fmt(totals[reb])}, up ${pct(totals[reb], totals[worst])}% on ${longLabel(ms[worst])}.`, big: '+' + pct(totals[reb], totals[worst]) + '%', bigSub: 'month on month', view: near(reb, null), focus: month(reb), ann: { i: reb, j: tallest(reb), ...tag(longLabel(ms[reb]), fmt(totals[reb])) }, c: css('--accent') }] : []),
    { title: 'The year closes', p: `${longLabel(ms[last])} finishes on ${fmt(totals[last])}.`, big: fmt(totals[last]), bigSub: longLabel(ms[last]), view: near(last, null), focus: month(last), ann: { i: last, j: tallest(last), ...tag(longLabel(ms[last]), fmt(totals[last])) }, c: css('--accent') },
    { title: 'Neck and neck', p: catRev.map(x => `${x.c} ${fmt(x.v / s.revenue * 100, 1)}%`).join(' · ') + '. No category runs away with the year.', big: top.c, bigSub: 'leads by a whisker', view: { i: null, j: null, theta: 1.5, phi: .92, radius: 18, y: 1.5 }, focus: null, c: color(top.c) },
    { title: 'Now explore it yourself', p: 'Open the dashboard to filter by month, category, gender and age, compare any two months, and test what-if scenarios.', big: '6', bigSub: 'interactive views', view: HOME, focus: null, c: css('--accent'), action: { label: 'Explore the dashboard', href: '#app' } },
  ];
  $('heroFacts').innerHTML = `<div><b>${kfmt(s.revenue)}</b><span>revenue in 2023</span></div><div><b>${fmt(s.count)}</b><span>transactions</span></div><div><b>${cats.length}</b><span>categories</span></div><div><b>${ms.length}</b><span>months</span></div>`;
  $('sceneLegend').innerHTML = cats.map(c => `<span><i style="--c:${color(c)}"></i>${esc(c)}</span>`).join('');
  $('spots').innerHTML = HERO.spots.map((s, k) => `<button class="spot" type="button" data-spot="${k}" aria-pressed="false"><span class="num">${k + 1}</span><span><small>${esc(s.title)}</small><b>${esc(s.sub)}</b></span></button>`).join('');
}
function spotCard(s) {
  const card = $('spotCard');
  const act = s.action ? (s.action.href ? `<p style="margin-top:8px"><a class="btn sm primary" href="${s.action.href}" data-spot-action>${esc(s.action.label)} →</a></p>` : `<p style="margin-top:8px"><button class="btn sm" type="button" data-spot-action>${esc(s.action.label)} →</button></p>`) : '';
  card.innerHTML = `<span class="swatch" style="--c:${s.c}"></span><div><h3>${esc(s.h || s.title)}</h3><p>${esc(s.p)}</p>${act}</div><div class="big">${esc(s.big)}<small>${esc(s.bigSub)}</small></div>`;
  card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
}
function showOnScene(s, fly = true) {
  const sc = H3(); if (!sc) return;
  sc.highlight(s.focus || null); sc.annotate(s.ann || null);
  if (fly) { sc.setSpin(false); syncSpin(); sc.view(s.view || sc.home, 1200); }
}
function selectSpot(k, fly = true) {
  if (HERO.mode) stopHeroModes();
  const s = HERO.spots[k]; HERO.active = s; HERO.activeIndex = k;
  document.querySelectorAll('[data-spot]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.spot === k)));
  spotCard(s); showOnScene(s, fly);
}
function selectTower(i, j) {
  const c = HERO.cats[j], m = HERO.ms[i]; if (!c || !m) return;
  if (HERO.mode) stopHeroModes();
  HERO.activeIndex = null;
  const st = HERO.cells[c][i], catTotal = HERO.cells[c].reduce((t, x) => t + x.revenue, 0);
  HERO.active = { c: color(c), h: `${c} · ${longLabel(m)}`, p: `${fmt(st.count)} transactions, ${fmt(st.units)} units, average purchase ${fmt(st.aov)}. ${fmt(st.revenue / catTotal * 100, 1)}% of ${c}'s year.`, big: fmt(st.revenue), bigSub: 'revenue',
    focus: [[i, j]], ann: { i, j, html: `<b>${esc(c)} · ${esc(short(m))}</b><span>${fmt(st.revenue)}</span>` } };
  document.querySelectorAll('[data-spot]').forEach(b => b.setAttribute('aria-pressed', 'false'));
  spotCard(HERO.active); showOnScene(HERO.active, false);
}
function syncSpin() { const sc = H3(); $('spinBtn').setAttribute('aria-pressed', String(!!(sc && sc.spinning))); }

/* ---------- Story tour ---------- */
const STORY = { i: 0, timer: null, paused: false, dwell: 5200 };
function storyUI() {
  const bar = $('storyBar'), n = HERO.story.length;
  $('storyProgress').innerHTML = HERO.story.map((_, k) => `<span class="${k < STORY.i ? 'done' : k === STORY.i ? 'now' : ''}" style="--d:${STORY.dwell}ms"></span>`).join('');
  bar.classList.toggle('paused', STORY.paused);
  $('storyCount').textContent = (STORY.i + 1) + ' / ' + n;
  $('storyPause').textContent = STORY.paused ? '▶ Play' : '❚❚ Pause';
  $('storyPause').setAttribute('aria-label', STORY.paused ? 'Resume story' : 'Pause story');
  $('storyPrev').disabled = STORY.i === 0; $('storyNext').textContent = STORY.i === n - 1 ? 'Finish' : 'Next ›';
}
function storyGo(k) {
  clearTimeout(STORY.timer);
  const n = HERO.story.length; if (k >= n) return stopHeroModes();
  STORY.i = Math.max(0, k); const s = HERO.story[STORY.i];
  spotCard(s); showOnScene(s, true); storyUI();
  if (!STORY.paused) STORY.timer = setTimeout(() => storyGo(STORY.i + 1), STORY.dwell + 600);
}
function playStory() {
  stopHeroModes(); HERO.mode = 'story'; STORY.paused = false;
  document.querySelectorAll('[data-spot]').forEach(b => b.setAttribute('aria-pressed', 'false'));
  $('scene').classList.add('touched', 'in-story'); $('storyBar').hidden = false; $('storyBtn').setAttribute('aria-pressed', 'true');
  storyGo(0); $('storyPause').focus({ preventScroll: true });
}
function pauseStory(p = !STORY.paused) { STORY.paused = p; clearTimeout(STORY.timer); if (!p) STORY.timer = setTimeout(() => storyGo(STORY.i + 1), STORY.dwell); storyUI(); }

/* ---------- Time-lapse ---------- */
let LAPSE = null;
function playTimelapse() {
  const sc = H3(); if (!sc) return;
  stopHeroModes(); HERO.mode = 'lapse'; $('lapseBtn').setAttribute('aria-pressed', 'true'); $('lapseBtn').textContent = '■ Stop';
  $('scene').classList.add('touched'); sc.highlight(null); sc.annotate(null); sc.setSpin(false); syncSpin(); sc.view({ ...sc.home, theta: .3 }, 900);
  let run = 0; const counter = $('sceneCounter'); counter.hidden = false;
  LAPSE = sc.timelapse(k => {
    run += HERO.totals[k];
    counter.innerHTML = `<small>${esc(longLabel(HERO.ms[k]))}</small><b>${fmt(run)}</b><span>revenue so far</span>`;
    counter.classList.remove('tick'); void counter.offsetWidth; counter.classList.add('tick');
  }, reduceMotion ? 400 : 650);
  LAPSE.done.then(ok => { if (!ok || HERO.mode !== 'lapse') return; HERO.mode = null; LAPSE = null; resetLapseBtn();
    spotCard({ c: css('--accent'), h: 'The full year, built month by month', p: (() => { const t = HERO.totals, hi = t.indexOf(Math.max(...t)), lo = t.indexOf(Math.min(...t)); return `${HERO.ms.length} months, ${fmt(HERO.stats.count)} transactions. ${longLabel(HERO.ms[hi])} is the tallest step and ${longLabel(HERO.ms[lo])} the shortest.`; })(), big: fmt(HERO.stats.revenue), bigSub: 'revenue in 2023' });
    setTimeout(() => { if (!HERO.mode) counter.hidden = true; }, 2500); });
}
function resetLapseBtn() { $('lapseBtn').setAttribute('aria-pressed', 'false'); $('lapseBtn').textContent = '◷ Time-lapse'; }
function stopHeroModes() {
  if (HERO.mode === 'story') { clearTimeout(STORY.timer); $('storyBar').hidden = true; $('scene').classList.remove('in-story'); $('storyBtn').setAttribute('aria-pressed', 'false'); const sc = H3(); if (sc) { sc.highlight(null); sc.annotate(null); } }
  if (HERO.mode === 'lapse' && LAPSE) { LAPSE.cancel(); LAPSE = null; $('sceneCounter').hidden = true; resetLapseBtn(); }
  HERO.mode = null;
}

/* ---------- Loading the Three.js scene ---------- */
function loadHero() {
  if (!HAS_GL) { $('sceneStatus').textContent = 'Static preview · 3D is unavailable in this browser'; $('sceneStatus').hidden = false; document.querySelector('.scene-cue').hidden = true; document.querySelectorAll('.scene-controls,.scene-actions').forEach(e => e.hidden = true); return; }
  import('./hero3d.js?v=10').then(mod => {
    const H = HERO;
    HERO.scene = mod.createHero({
      mount: $('skyline'), overlay: $('sceneOverlay'), months: H.ms, monthLabels: H.ms.map(short), cats: H.cats,
      values: H.cats.map(c => H.cells[c].map(x => x.revenue)), colors: COLORS, theme: theme(), reduceMotion, snapshot: SNAPSHOT,
      tipFor: (i, j) => { const c = H.cats[j], st = H.cells[c][i]; return `<b>${esc(c)}</b> · ${esc(label(H.ms[i]))}<br>Revenue <b>${fmt(st.revenue)}</b><br>${fmt(st.count)} transactions`; },
      onPick: (i, j) => selectTower(i, j),
      onInteract: () => { $('scene').classList.add('touched'); if (HERO.mode === 'story') pauseStory(true); syncSpin(); },
    });
    syncSpin();
    if (HERO.active) showOnScene(HERO.active, false);
    setTimeout(() => $('scene').classList.add('ready'), 60);
    onHeroScroll();
  }).catch(err => { console.warn('3D scene unavailable', err); $('sceneStatus').textContent = 'Static preview · the 3D scene could not load'; $('sceneStatus').hidden = false; });
}
let scrollQueued = false;
function onHeroScroll() {
  if (scrollQueued) return; scrollQueued = true;
  requestAnimationFrame(() => { scrollQueued = false; const sc = H3(); if (!sc) return; const h = $('home').offsetHeight || 1; sc.setScroll(Math.max(0, Math.min(1, scrollY / (h * .85)))); });
}

/* ================= Filters & state ================= */
function defaultM1() { const dec = MONTHS.indexOf('2023-12'); return !uploadedData && dec >= 0 ? dec : MONTHS.length - 1; }
function initDims() {
  MONTHS = [...new Set(data.map(r => r.date.slice(0, 7)))].sort(); MI = new Map(MONTHS.map((m, i) => [m, i]));
  CATS = [...new Set(data.map(r => r.category))].sort((a, b) => ((KNOWN.indexOf(a) + 1) || 99) - ((KNOWN.indexOf(b) + 1) || 99) || a.localeCompare(b));
  GENDERS = [...new Set(data.map(r => r.gender))].sort();
  AGES = minMax(data.map(r => r.age));
  setColors(); resetFilters(); buildFilters();
  $('quality').textContent = fmt(data.length) + ' records passed the validation checks. ' + fmt(new Set(data.map(r => r.customer)).size) + ' unique customer IDs.';
}
function resetFilters() {
  S.m0 = 0; S.m1 = defaultM1(); S.cats = new Set(CATS); S.genders = new Set(GENDERS); S.a0 = AGES[0]; S.a1 = AGES[1];
  S.A = null; S.B = null; S.pick = 'A'; S.scn = {}; S.surfaceCat = null; page = 0;
}
function buildFilters() {
  for (const id of ['m0', 'm1']) { $(id).min = 0; $(id).max = Math.max(0, MONTHS.length - 1); }
  for (const id of ['a0', 'a1']) { $(id).min = AGES[0]; $(id).max = AGES[1]; }
  $('catChips').innerHTML = CATS.map(c => `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="true" title="Click to toggle, double-click to show only this one"><span class="dot"></span>${esc(c)}</button>`).join('');
  $('genderChips').innerHTML = GENDERS.map(g => `<button type="button" class="chip" data-gender="${esc(g)}" aria-pressed="true">${esc(g)}</button>`).join('');
  $('scenarioControls').dataset.built = '';
}
function fill(id, lo, hi, min, max) { const el = $(id).querySelector('.dual-fill'), span = (max - min) || 1; el.style.left = (lo - min) / span * 100 + '%'; el.style.width = (hi - lo) / span * 100 + '%'; }
function updateFilterUI() {
  $('m0').value = S.m0; $('m1').value = S.m1; $('a0').value = S.a0; $('a1').value = S.a1;
  $('m0').setAttribute('aria-valuetext', label(MONTHS[S.m0])); $('m1').setAttribute('aria-valuetext', label(MONTHS[S.m1]));
  $('monthOut').textContent = S.m0 === S.m1 ? label(MONTHS[S.m0]) : label(MONTHS[S.m0]) + ' – ' + label(MONTHS[S.m1]);
  $('ageOut').textContent = S.a0 + '–' + S.a1;
  fill('monthRange', S.m0, S.m1, 0, MONTHS.length - 1); fill('ageRange', S.a0, S.a1, AGES[0], AGES[1]);
  document.querySelectorAll('[data-cat]').forEach(b => { b.setAttribute('aria-pressed', String(S.cats.has(b.dataset.cat))); b.querySelector('.dot').style.setProperty('--c', color(b.dataset.cat)); });
  document.querySelectorAll('[data-gender]').forEach(b => b.setAttribute('aria-pressed', String(S.genders.has(b.dataset.gender))));
  const cmp = S.tab === 'compare';
  $('monthGroup').style.opacity = cmp ? .45 : ''; $('m0').disabled = $('m1').disabled = cmp;
}
function rowsFor({ months = true } = {}) {
  const lo = MONTHS[S.m0], hi = MONTHS[S.m1];
  return data.filter(r => { const m = r.date.slice(0, 7); return (!months || (m >= lo && m <= hi)) && S.cats.has(r.category) && S.genders.has(r.gender) && r.age >= S.a0 && r.age <= S.a1; });
}
function updateScope() {
  const cmp = S.tab === 'compare', rows = cmp ? rowsFor({ months: false }) : current;
  const parts = [fmt(rows.length) + ' of ' + fmt(data.length) + ' transactions'];
  if (!cmp) parts.push($('monthOut').textContent);
  parts.push(S.cats.size === CATS.length ? 'all categories' : [...S.cats].join(', '));
  if (S.genders.size !== GENDERS.length) parts.push([...S.genders].join(', '));
  if (S.a0 !== AGES[0] || S.a1 !== AGES[1]) parts.push('ages ' + S.a0 + '–' + S.a1);
  $('scope').textContent = parts.join(' · ');
  $('partial').textContent = cmp ? 'The month slider does not apply here.' : (!uploadedData && MONTHS[S.m1] >= '2024-01' ? 'January 2024 has only one recorded day.' : '');
}
let queued = false;
function scheduleRender() { if (queued) return; queued = true; setTimeout(() => { queued = false; render(); }, 16); }
function render() {
  current = rowsFor(); updateFilterUI(); updateScope(); writeHash();
  ({ overview, explore, compare: comparison, customers: () => customers(), whatif, transactions: table })[S.tab]();
}
function toggleIn(set, all, v, solo) {
  if (solo) return set.size === 1 && set.has(v) ? new Set(all) : new Set([v]);
  const n = new Set(set); n.has(v) ? n.delete(v) : n.add(v);
  return n.size ? n : new Set(all);
}
function soloCat(c) { S.cats = toggleIn(S.cats, CATS, c, true); page = 0; render(); toast(S.cats.size === 1 ? 'Showing ' + c + ' only · click again to show all' : 'Showing all categories'); }

/* ---------- Hash (shareable state) ---------- */
function writeHash() {
  if (SNAPSHOT || uploadedData) return;
  const p = new URLSearchParams(); p.set('view', S.tab);
  if (S.m0 !== 0 || S.m1 !== defaultM1()) p.set('m', MONTHS[S.m0] + '_' + MONTHS[S.m1]);
  if (S.cats.size !== CATS.length) p.set('cat', [...S.cats].join(','));
  if (S.genders.size !== GENDERS.length) p.set('g', [...S.genders].join(','));
  if (S.a0 !== AGES[0] || S.a1 !== AGES[1]) p.set('age', S.a0 + '_' + S.a1);
  const h = '#' + p.toString();
  if (location.hash !== h && (location.hash.includes('view=') || p.toString() !== 'view=overview')) history.replaceState(null, '', h);
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1)); if (!p.has('view')) return false;
  if (TABS.includes(p.get('view'))) S.tab = p.get('view');
  const m = (p.get('m') || '').split('_'); if (MI.has(m[0]) && MI.has(m[1])) { S.m0 = Math.min(MI.get(m[0]), MI.get(m[1])); S.m1 = Math.max(MI.get(m[0]), MI.get(m[1])); }
  const c = (p.get('cat') || '').split(',').filter(x => CATS.includes(x)); if (c.length) S.cats = new Set(c);
  const g = (p.get('g') || '').split(',').filter(x => GENDERS.includes(x)); if (g.length) S.genders = new Set(g);
  const a = (p.get('age') || '').split('_').map(Number); if (a.length === 2 && a.every(Number.isFinite)) { S.a0 = Math.max(AGES[0], Math.min(a[0], a[1])); S.a1 = Math.min(AGES[1], Math.max(a[0], a[1])); }
  return true;
}

/* ================= Overview ================= */
function overview() {
  const s = R.stats(current), ms = MONTHS.slice(S.m0, S.m1 + 1), mon = R.monthly(current, ms[0] + '-01', ms.at(-1) + '-01');
  $('kpis').innerHTML = kpi('Total revenue', fmt(s.revenue), 'Dataset currency units', mon.map(m => m.revenue)) +
    kpi('Transactions', fmt(s.count), fmt(new Set(current.map(r => r.customer)).size) + ' unique customers', mon.map(m => m.count)) +
    kpi('Units sold', fmt(s.units), fmt(s.unitValue, 2) + ' revenue per unit', mon.map(m => m.units)) +
    kpi('Average purchase', fmt(s.aov, 2), 'Revenue ÷ transactions', mon.map(m => m.count ? m.aov : null));
  animateNumbers($('kpis'));
  $('empty').hidden = !!s.count; $('overviewBody').hidden = !s.count;
  if (!s.count) return;
  insights(s, mon); scorecard(s);
  const M = METRICS[S.metric], top = mon.reduce((a, b) => b[S.metric] > a[S.metric] ? b : a);
  $('trendCaption').textContent = longLabel(top.key) + ' has the highest ' + M.name.toLowerCase() + ': ' + fmt(top[S.metric], M.dec) + '.';
  if (!plotlyReady) return;
  trend(mon); categoriesChart(s); heatmap(ms); weekdays();
}
function trend(mon) {
  const metric = S.metric, M = METRICS[metric], keys = mon.map(m => m.key), surf = css('--surface-solid');
  const val = m => metric === 'aov' && !m.count ? null : m[metric];
  const traces = S.split
    ? CATS.filter(c => S.cats.has(c)).map(c => { const mm = R.monthly(current.filter(r => r.category === c), keys[0] + '-01', keys.at(-1) + '-01');
      return { x: mm.map(m => m.key), y: mm.map(val), name: c, type: 'scatter', mode: 'lines+markers', line: { color: color(c), width: 2 }, marker: { size: 8, color: color(c), line: { color: surf, width: 2 } }, hovertemplate: esc(c) + ': %{y:,.' + M.dec + 'f}<extra></extra>' }; })
    : [{ x: keys, y: mon.map(val), name: M.name, type: 'scatter', mode: 'lines+markers', line: { color: css('--accent'), width: 2 }, marker: { size: 8, color: css('--accent'), line: { color: surf, width: 2 } }, fill: 'tozeroy', fillcolor: hexA(css('--accent'), .12), hovertemplate: M.name + ': %{y:,.' + M.dec + 'f}<extra></extra>' }];
  plot('trend', traces, { hovermode: 'x unified', showlegend: S.split, legend: { orientation: 'h', x: 0, y: 1.14, font: { color: css('--muted') } },
    xaxis: { ...base.xaxis, type: 'category', tickvals: keys, ticktext: keys.map(short), showspikes: true, spikemode: 'across', spikethickness: 1, spikecolor: css('--border-strong'), spikedash: 'dot' },
    yaxis: { ...base.yaxis, rangemode: 'tozero' }, margin: { ...base.margin, t: S.split ? 40 : 16 } });
  const el = $('trend'); el.removeAllListeners && el.removeAllListeners('plotly_click');
  el.on('plotly_click', e => { const i = MI.get(e.points[0].x); if (i != null) { S.m0 = S.m1 = i; page = 0; render(); toast('Zoomed to ' + longLabel(MONTHS[i]) + ' · press R to reset'); } });
}
function categoriesChart(s) {
  const metric = S.metric, M = METRICS[metric], cats = R.group(current, r => r.category).sort((a, b) => a[metric] - b[metric]);
  plot('categories', [{ type: 'bar', orientation: 'h', y: cats.map(c => c.key), x: cats.map(c => c[metric]), marker: { color: cats.map(c => color(c.key)), cornerradius: 4 },
    text: cats.map(c => fmt(c[metric], M.dec)), textposition: 'outside', cliponaxis: false, textfont: { color: css('--text'), size: 11 },
    hovertemplate: '%{y}<br>' + M.name + ': %{x:,.' + M.dec + 'f}<br><i>Click to focus</i><extra></extra>' }],
    { margin: { l: 86, r: 56, t: 8, b: 24 }, xaxis: { ...base.yaxis, rangemode: 'tozero', showticklabels: false, showgrid: false }, yaxis: { ...base.xaxis, type: 'category' }, bargap: .42 });
  const el = $('categories'); el.removeAllListeners && el.removeAllListeners('plotly_click');
  el.on('plotly_click', e => soloCat(e.points[0].y));
  const lead = [...cats].sort((a, b) => b.revenue - a.revenue)[0];
  $('categoryCaption').textContent = lead.key + ' brings ' + fmt(lead.revenue / s.revenue * 100, 1) + '% of revenue in this selection.';
}
function heatmap(ms) {
  const metric = S.metric, M = METRICS[metric], cats = CATS.filter(c => S.cats.has(c));
  const z = cats.map(c => ms.map(m => { const st = R.stats(current.filter(r => r.category === c && r.date.startsWith(m))); return metric === 'aov' && !st.count ? null : st[metric]; }));
  plot('heatmap', [{ type: 'heatmap', x: ms, y: cats, z, colorscale: SEQ[theme()], xgap: 3, ygap: 3, hovertemplate: '%{y} · %{x}<br>' + M.name + ': %{z:,.' + M.dec + 'f}<extra></extra>',
    colorbar: { thickness: 8, len: .8, outlinewidth: 0, tickfont: { size: 9, color: css('--muted') }, tickformat: ',~s' } }],
    { margin: { l: 86, r: 16, t: 8, b: 36 }, xaxis: { ...base.xaxis, type: 'category', tickvals: ms, ticktext: ms.map(short) }, yaxis: { ...base.xaxis, type: 'category' } });
  const el = $('heatmap'); el.removeAllListeners && el.removeAllListeners('plotly_click');
  el.on('plotly_click', e => { const p = e.points[0], i = MI.get(p.x); S.m0 = S.m1 = i; S.cats = new Set([p.y]); page = 0; render(); toast(p.y + ' in ' + longLabel(p.x) + ' · press R to reset'); });
}
function weekdays() {
  const metric = S.metric, M = METRICS[metric], g = WEEKDAYS.map((d, i) => R.stats(current.filter(r => weekday(r) === i)));
  const vals = g.map(s => metric === 'aov' && !s.count ? 0 : s[metric]), mx = Math.max(...vals);
  plot('weekday', [{ type: 'bar', x: WEEKDAYS, y: vals, marker: { color: vals.map(v => v === mx ? css('--accent') : hexA(css('--accent'), .45)), cornerradius: 4 },
    text: vals.map(v => v === mx ? fmt(v, M.dec) : ''), textposition: 'outside', cliponaxis: false, textfont: { color: css('--text'), size: 11 },
    hovertemplate: '%{x}<br>' + M.name + ': %{y:,.' + M.dec + 'f}<extra></extra>' }],
    { margin: { l: 44, r: 8, t: 22, b: 30 }, xaxis: { ...base.xaxis, type: 'category' }, yaxis: { ...base.yaxis, rangemode: 'tozero' }, bargap: .35 });
}
function insights(s, mon) {
  const M = METRICS[S.metric], withData = mon.filter(m => m.count), top = withData.reduce((a, b) => b[S.metric] > a[S.metric] ? b : a), avg = withData.reduce((t, m) => t + m[S.metric], 0) / withData.length;
  const cats = R.group(current, r => r.category).sort((a, b) => b.revenue - a.revenue), lead = cats[0];
  const high = R.stats(current.filter(r => r.price >= 300));
  const card = (icon, title, body, note) => `<div class="insight tilt"><span class="icon" aria-hidden="true">${icon}</span><div><b>${title}</b><p>${body}</p>${note ? `<small>${note}</small>` : ''}</div></div>`;
  $('insights').innerHTML =
    card('▲', esc(longLabel(top.key)) + ' leads', `${M.name}: ${fmt(top[S.metric], M.dec)}, ${fmt((top[S.metric] / avg - 1) * 100, 0)}% above the monthly average.`, withData.length < 2 ? 'Only one month selected.' : '') +
    card('◆', esc(lead.key) + ' is the top category', `${fmt(lead.revenue / s.revenue * 100, 1)}% of revenue from ${fmt(lead.count)} transactions.`, cats.length > 1 ? 'Gap to #2: ' + fmt((lead.revenue - cats[1].revenue) / s.revenue * 100, 1) + ' points.' : '') +
    card('●', 'Big-ticket items rule', `Items priced 300+ are ${fmt(s.count ? high.count / s.count * 100 : 0, 0)}% of transactions but ${fmt(s.revenue ? high.revenue / s.revenue * 100 : 0, 0)}% of revenue.`, 'Descriptive findings, not forecasts.');
}
function scorecard(s) {
  const cats = R.group(current, r => r.category).sort((a, b) => b.revenue - a.revenue), mx = cats[0] ? cats[0].revenue / s.revenue : 1;
  $('scorecard').innerHTML = cats.map(c => `<tr><td><span class="tag"><span class="dot" style="--c:${color(c.key)}"></span>${esc(c.key)}</span></td><td class="num">${fmt(c.revenue)}</td><td><span class="share"><i style="--c:${color(c.key)};width:${(c.revenue / s.revenue) / mx * 90}px"></i>${fmt(c.revenue / s.revenue * 100, 1)}%</span></td><td class="num">${fmt(c.units)}</td><td class="num">${fmt(c.count)}</td><td class="num">${fmt(c.unitValue, 2)}</td><td class="num">${fmt(c.aov, 2)}</td></tr>`).join('');
}

/* ================= 3D explorer ================= */
const DIMS = {
  age: { name: 'Age', get: r => r.age },
  month: { name: 'Month', get: r => MI.get(r.date.slice(0, 7)), jit: true, ticks: () => ({ tickvals: MONTHS.map((_, i) => i), ticktext: MONTHS.map(short) }) },
  weekday: { name: 'Day of week', get: weekday, jit: true, ticks: () => ({ tickvals: [0, 1, 2, 3, 4, 5, 6], ticktext: WEEKDAYS }) },
  quantity: { name: 'Units', get: r => r.quantity, jit: true, ticks: () => ({ dtick: 1 }) },
  price: { name: 'Unit price', get: r => r.price },
  amount: { name: 'Total amount', get: r => r.amount },
};
const CLOUD = { pos: null, key: '', raf: 0 };
function explore() {
  if (!plotlyReady) return;
  if (!HAS_GL) { $('cloud').innerHTML = '<div class="no3d">3D needs WebGL, which is turned off in this browser. Every other view still works.</div>'; return; }
  const X = DIMS[S.ax], Y = DIMS[S.ay], Z = DIMS[S.az], surf = css('--surface-solid');
  const v = (D, key, r) => D.get(r) + (D.jit && S.jitter ? jit(r.id + key) : 0);
  const pt = (r, k) => [v(X, 'x', r), v(Y, 'y', r), v(Z, 'z', r)][k];
  const traces = CATS.filter(c => S.cats.has(c)).map(c => { const rs = current.filter(r => r.category === c);
    return { type: 'scatter3d', mode: 'markers', name: c, x: rs.map(r => pt(r, 0)), y: rs.map(r => pt(r, 1)), z: rs.map(r => pt(r, 2)), customdata: rs.map(r => r.id),
      text: rs.map(r => `<b>#${esc(r.id)}</b> · ${esc(c)}<br>${r.date} · ${esc(r.gender)}, ${r.age}<br>${r.quantity} × ${fmt(r.price)} = <b>${fmt(r.amount)}</b>`), hoverinfo: 'text',
      hoverlabel: { bgcolor: css('--tip'), bordercolor: color(c), font: { color: css('--text'), family: css('--font'), size: 12 } },
      // Soft floor shadows under every dot give the cloud depth without adding clutter
      projection: { z: { show: true, opacity: .13, scale: .7 } },
      marker: { size: rs.map(r => 4 + r.quantity * 1.6), color: color(c), opacity: .95, line: { color: surf, width: 1 } } }; });
  // Fixed axis ranges, so points glide instead of the axes rescaling under them
  const rng = k => { const vals = traces.flatMap(t => t[k]); if (!vals.length) return [0, 1]; const [lo, hi] = minMax(vals), pad = (hi - lo || 1) * .05; return [lo - pad, hi + pad]; };
  const ranges = { x: rng('x'), y: rng('y'), z: rng('z') };
  const sel = S.selected && current.find(r => r.id === S.selected);
  const selTrace = sel ? [{ type: 'scatter3d', mode: 'markers', name: 'Selected', showlegend: false, hoverinfo: 'skip', x: [pt(sel, 0)], y: [pt(sel, 1)], z: [pt(sel, 2)], marker: { size: 16, color: 'rgba(0,0,0,0)', line: { color: css('--text'), width: 3 }, symbol: 'circle-open' } }] : [];
  const layout = { margin: { l: 0, r: 0, t: 0, b: 0 }, showlegend: true, legend: { orientation: 'h', x: 0, y: 1, font: { color: css('--muted'), size: 12 }, itemsizing: 'constant', bgcolor: 'rgba(0,0,0,0)' }, uirevision: 'cloud', hoverdistance: 14,
    scene: { xaxis: axis3(X.name, { ...(X.ticks ? X.ticks() : {}), range: ranges.x, autorange: false }), yaxis: axis3(Y.name, { ...(Y.ticks ? Y.ticks() : {}), range: ranges.y, autorange: false }), zaxis: axis3(Z.name, { ...(Z.ticks ? Z.ticks() : {}), range: ranges.z, autorange: false }),
      aspectmode: 'manual', aspectratio: { x: 1.15, y: 1.15, z: .8 }, domain: { x: [0, 1], y: [0, .96] }, camera: getCam('cloud') || CAMS.iso, bgcolor: 'rgba(0,0,0,0)' } };
  const key = [S.ax, S.ay, S.az, S.jitter].join('|');
  const fly = !reduceMotion && (CLOUD.pos === null || CLOUD.key !== key);
  const prev = CLOUD.pos, center = [(ranges.x[0] + ranges.x[1]) / 2, (ranges.y[0] + ranges.y[1]) / 2, (ranges.z[0] + ranges.z[1]) / 2];
  CLOUD.pos = new Map(); traces.forEach(t => t.customdata.forEach((id, k) => CLOUD.pos.set(id, [t.x[k], t.y[k], t.z[k]]))); CLOUD.key = key;
  cancelAnimationFrame(CLOUD.raf);
  const wire = () => { const el = $('cloud');
    if (!el.dataset.wired) { el.dataset.wired = '1'; el.on('plotly_click', e => { const id = e.points[0].customdata; const r = data.find(x => x.id === id); if (r) { S.selected = id; inspect(r); explore(); } });
      el.addEventListener('pointerdown', () => setSpin('cloud', false)); } };
  if (sel) inspect(sel); else inspectorHome();
  if (!fly) { plot('cloud', [...traces, ...selTrace], layout).then(wire); return; }
  // Particles fly from their previous positions (or burst out of the centre on first view) to the new ones
  const from = traces.map(t => t.customdata.map((id, k) => { const p = prev && prev.get(id); if (p) return p; const s = jit(id + 'burst') * .3; return [center[0] + (ranges.x[1] - ranges.x[0]) * s, center[1] + (ranges.y[1] - ranges.y[0]) * jit(id + 'b2') * .3, center[2] + (ranges.z[1] - ranges.z[0]) * jit(id + 'b3') * .3]; }));
  const frame = e => traces.map((t, ti) => [0, 1, 2].map(a => t.customdata.map((_, k) => from[ti][k][a] + ([t.x, t.y, t.z][a][k] - from[ti][k][a]) * e)));
  const startTraces = traces.map((t, ti) => { const f = frame(0); return { ...t, x: f[ti][0], y: f[ti][1], z: f[ti][2] }; });
  const idx = traces.map((_, i) => i);
  plot('cloud', startTraces, layout).then(() => {
    wire();
    const t0 = performance.now(), dur = 900; let busy = false;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      if (!busy || k === 1) { busy = true; const f = frame(e); Plotly.restyle('cloud', { x: f.map(a => a[0]), y: f.map(a => a[1]), z: f.map(a => a[2]) }, idx).then(() => busy = false, () => busy = false); }
      if (k < 1) CLOUD.raf = requestAnimationFrame(step); else plot('cloud', [...traces, ...selTrace], layout);
    };
    CLOUD.raf = requestAnimationFrame(step);
  });
  if (sel) inspect(sel);
}
function context(r) {
  const peers = current.filter(x => x.category === r.category), avg = peers.length ? R.stats(peers).aov : 0;
  const month = current.filter(x => x.date.slice(0, 7) === r.date.slice(0, 7)).sort((a, b) => b.amount - a.amount), rank = month.findIndex(x => x.id === r.id) + 1;
  return { avg, rank, of: month.length };
}
function detailHTML(r) {
  const c = context(r);
  return `<div><span class="tag"><span class="dot" style="--c:${color(r.category)}"></span>${esc(r.category)}</span></div>
    <div class="amount">${fmt(r.amount)}</div>
    <p style="color:var(--muted)">${r.quantity} × ${fmt(r.price)}${c.avg ? ` · ${signed((r.amount / c.avg - 1) * 100, 0)}% vs the average ${esc(r.category)} purchase (${fmt(c.avg)})` : ''}</p>
    <dl class="facts-list"><dt>Transaction</dt><dd>#${esc(r.id)}</dd><dt>Date</dt><dd>${esc(r.date)} (${WEEKDAYS[weekday(r)]})</dd><dt>Customer</dt><dd>${esc(r.customer)}</dd><dt>Gender</dt><dd>${esc(r.gender)}</dd><dt>Age</dt><dd>${r.age}</dd>${c.rank ? `<dt>Rank in month</dt><dd>${c.rank} of ${c.of}</dd>` : ''}</dl>`;
}
function inspect(r) { $('pointDetail').innerHTML = `<div class="detail-head"><h2>Transaction #${esc(r.id)}</h2><button class="btn sm" type="button" data-home>Top purchases</button></div>` + detailHTML(r); }
// With nothing selected, the Inspector shows a short guide and the biggest purchases in the current view
function inspectorHome() {
  const top = [...current].filter(r => S.cats.has(r.category)).sort((a, b) => b.amount - a.amount || a.id - b.id).slice(0, 6);
  $('pointDetail').innerHTML = `<h2>Inspector</h2>
    <div class="legend-key"><span><i class="k-dot" style="background:conic-gradient(${CATS.map((c, i, a) => `${color(c)} ${i / a.length * 100}% ${(i + 1) / a.length * 100}%`).join(',')})"></i>Colour: category</span><span><i class="k-size"></i>Size: units bought</span><span><i class="k-shadow"></i>Shadow: position on the floor</span></div>
    <p class="detail-sub">Biggest purchases in this view. Pick one to circle it in the 3D view, or click any dot.</p>
    <ol class="top-list">${top.map(r => `<li><button type="button" data-pick="${esc(r.id)}"><span class="dot" style="--c:${color(r.category)}"></span><span class="t"><b>${fmt(r.amount)}</b><small>${esc(r.category)} · ${r.quantity} × ${fmt(r.price)} · ${esc(short(r.date.slice(0, 7)))}</small></span><span class="id">#${esc(r.id)}</span></button></li>`).join('')}</ol>
    <button class="btn sm" type="button" data-random>Surprise me</button>`;
}

/* ================= Compare months ================= */
function comparison() {
  const rows = rowsFor({ months: false }), per = MONTHS.map(m => R.stats(rows.filter(r => r.date.startsWith(m))));
  if (S.A == null || S.B == null || S.A >= MONTHS.length || S.B >= MONTHS.length) { const a = MONTHS.indexOf('2023-09'), b = MONTHS.indexOf('2023-10'); S.A = a >= 0 ? a : 0; S.B = b >= 0 ? b : Math.min(1, MONTHS.length - 1); }
  const maxRev = Math.max(1, ...per.map(p => p.revenue));
  $('monthStrip').style.setProperty('--n', MONTHS.length);
  $('monthStrip').innerHTML = MONTHS.map((m, i) => `<button type="button" class="mcell${i === S.A ? ' is-a' : ''}${i === S.B ? ' is-b' : ''}" data-i="${i}" aria-pressed="${i === S.A || i === S.B}" aria-label="${esc(longLabel(m))}, revenue ${fmt(per[i].revenue)}${i === S.A ? ', selected as A' : ''}${i === S.B ? ', selected as B' : ''}"><span class="mbar"><span style="height:${Math.max(2, per[i].revenue / maxRev * 100)}%"></span></span><span class="mname">${short(m)}${m.startsWith('2024') ? ' ’24' : ''}</span><span class="mval">${kfmt(per[i].revenue)}</span>${i === S.A ? '<span class="badge">A</span>' : ''}${i === S.B ? '<span class="badge b">B</span>' : ''}</button>`).join('');
  $('pickHint').textContent = 'Next click sets ' + (S.pick === 'A' ? 'A (baseline)' : 'B (comparison)');
  const a = per[S.A], b = per[S.B], d = R.decompose(a, b), am = MONTHS[S.A], bm = MONTHS[S.B];
  const partial = m => !uploadedData && m === '2024-01';
  $('compareKpis').innerHTML = kpi('A · ' + label(am), fmt(a.revenue), partial(am) ? 'Partial month' : fmt(a.count) + ' transactions') + kpi('B · ' + label(bm), fmt(b.revenue), partial(bm) ? 'Partial month' : fmt(b.count) + ' transactions') +
    kpi('Revenue change', signed(b.revenue - a.revenue), a.revenue ? signed((b.revenue / a.revenue - 1) * 100, 1) + '% vs A' : 'No revenue in A') + kpi('Average purchase change', signed(b.aov - a.aov, 2), fmt(a.aov, 2) + ' → ' + fmt(b.aov, 2));
  animateNumbers($('compareKpis'));
  $('compareInsight').innerHTML = '<span class="icon" aria-hidden="true">⇄</span><div>' + (d ? `<b>Revenue ${b.revenue >= a.revenue ? 'rose' : 'fell'} by ${fmt(Math.abs(d.change))} from ${esc(longLabel(am))} to ${esc(longLabel(bm))}.</b><p>${Math.abs(d.countEffect) >= Math.abs(d.valueEffect) ? 'Mostly because of the number of transactions' : 'Mostly because of the size of each purchase'}: transaction count contributes ${signed(d.countEffect)} and average purchase contributes ${signed(d.valueEffect)}.</p>` : '<b>Pick two months that both have transactions.</b>') +
    '<small>Full-month totals also reflect month length. January 2024 has one recorded day.</small></div>';
  if (!plotlyReady) return;
  if (d) plot('waterfall', [{ type: 'waterfall', x: ['A · ' + label(am), 'Transaction count', 'Average purchase', 'B · ' + label(bm)], y: [a.revenue, d.countEffect, d.valueEffect, 0], measure: ['absolute', 'relative', 'relative', 'total'],
    connector: { line: { color: css('--border-strong'), dash: 'dot' } }, increasing: { marker: { color: css('--accent') } }, decreasing: { marker: { color: css('--neg') } }, totals: { marker: { color: css('--neutral') } },
    text: [fmt(a.revenue), signed(d.countEffect), signed(d.valueEffect), fmt(b.revenue)], textposition: 'outside', cliponaxis: false, textfont: { color: css('--text') }, hovertemplate: '%{x}<br>%{y:,.2f}<extra></extra>' }],
    { showlegend: false, xaxis: { ...base.xaxis, type: 'category' }, yaxis: { ...base.yaxis, rangemode: 'tozero' }, margin: { ...base.margin, t: 30 } });
  else plot('waterfall', [], { xaxis: { visible: false }, yaxis: { visible: false }, annotations: [{ text: 'Both months need transactions for this breakdown.', showarrow: false, x: .5, y: .5, xref: 'paper', yref: 'paper', font: { color: css('--muted') } }] });
  const cs = CATS.filter(c => S.cats.has(c)).map(c => ({ key: c, change: R.stats(rows.filter(r => r.category === c && r.date.startsWith(bm))).revenue - R.stats(rows.filter(r => r.category === c && r.date.startsWith(am))).revenue })).sort((x, y) => x.change - y.change);
  plot('contributions', [{ type: 'bar', orientation: 'h', y: cs.map(c => c.key), x: cs.map(c => c.change), marker: { color: cs.map(c => c.change >= 0 ? css('--accent') : css('--neg')), cornerradius: 4 },
    text: cs.map(c => signed(c.change)), textposition: 'outside', cliponaxis: false, textfont: { color: css('--text') }, hovertemplate: '%{y}<br>Change: %{x:,.0f}<extra></extra>' }],
    { margin: { l: 86, r: 60, t: 10, b: 36 }, xaxis: { ...base.yaxis, zeroline: true, zerolinecolor: css('--border-strong') }, yaxis: { ...base.xaxis, type: 'category' }, bargap: .45 });
}

/* ================= What-if ================= */
function whatif() {
  const cats = CATS.filter(c => S.cats.has(c));
  cats.forEach(c => S.scn[c] = S.scn[c] || { p: 0, v: 0 });
  if (!cats.includes(S.surfaceCat)) S.surfaceCat = cats[0];
  const box = $('scenarioControls'), sig = cats.join('|');
  if (box.dataset.built !== sig) {
    box.dataset.built = sig;
    box.innerHTML = cats.map(c => `<div class="scn" data-c="${esc(c)}"><div class="scn-head"><span class="dot" style="--c:${color(c)}"></span><b>${esc(c)}</b></div>
      <label class="slider">Price change <output data-o="p"></output><input type="range" min="-30" max="30" step="1" data-k="p" value="${S.scn[c].p}"></label>
      <label class="slider">Volume change <output data-o="v"></output><input type="range" min="-50" max="50" step="1" data-k="v" value="${S.scn[c].v}"></label></div>`).join('');
    $('surfaceCat').innerHTML = cats.map(c => `<option${c === S.surfaceCat ? ' selected' : ''}>${esc(c)}</option>`).join('');
  }
  box.querySelectorAll('.scn').forEach(el => el.querySelector('.dot').style.setProperty('--c', color(el.dataset.c)));
  whatifUpdate();
}
function whatifUpdate(mode = 'full') {
  const cats = CATS.filter(c => S.cats.has(c)), actual = {}, scen = {};
  cats.forEach(c => { const rv = R.stats(current.filter(r => r.category === c)).revenue, k = S.scn[c]; actual[c] = rv; scen[c] = rv * (1 + k.p / 100) * (1 + k.v / 100); });
  $('scenarioControls').querySelectorAll('.scn').forEach(el => { const k = S.scn[el.dataset.c]; el.querySelector('[data-o=p]').textContent = signed(k.p) + '%'; el.querySelector('[data-o=v]').textContent = signed(k.v) + '%'; });
  const A = cats.reduce((t, c) => t + actual[c], 0), B = cats.reduce((t, c) => t + scen[c], 0);
  $('scenarioKpis').innerHTML = kpi('Actual revenue', fmt(A), 'Current filters') + kpi('Scenario revenue', fmt(B), 'With your changes') + kpi('Difference', signed(B - A), A ? signed((B / A - 1) * 100, 1) + '%' : '–');
  animateNumbers($('scenarioKpis'));
  if (!plotlyReady) return;
  plot('scenarioBars', [
    { type: 'bar', name: 'Actual', x: cats, y: cats.map(c => actual[c]), marker: { color: css('--neutral'), cornerradius: 4 }, hovertemplate: '%{x}<br>Actual: %{y:,.0f}<extra></extra>' },
    { type: 'bar', name: 'Scenario', x: cats, y: cats.map(c => scen[c]), marker: { color: cats.map(c => color(c)), cornerradius: 4 }, text: cats.map(c => signed(scen[c] - actual[c])), textposition: 'outside', cliponaxis: false, textfont: { color: css('--text') }, hovertemplate: '%{x}<br>Scenario: %{y:,.0f}<extra></extra>' },
  ], { barmode: 'group', bargap: .35, bargroupgap: .08, showlegend: true, legend: { orientation: 'h', x: 0, y: 1.12, font: { color: css('--muted') } }, margin: { ...base.margin, t: 40 }, xaxis: { ...base.xaxis, type: 'category' }, yaxis: { ...base.yaxis, rangemode: 'tozero' } });
  if (mode === 'marker') surfaceMarker(actual); else if (mode === 'full') surface(actual);
}
function surface(actual) {
  if (!HAS_GL) { $('surface').innerHTML = '<div class="no3d">3D needs WebGL, which is turned off in this browser.</div>'; return; }
  const c = S.surfaceCat; if (!c) return;
  const ps = [], vs = []; for (let p = -30; p <= 30; p += 2.5) ps.push(p); for (let v = -50; v <= 50; v += 5) vs.push(v);
  const rv = actual[c], z = vs.map(v => ps.map(p => rv * (1 + p / 100) * (1 + v / 100))), k = S.scn[c];
  plot('surface', [
    { type: 'surface', x: ps, y: vs, z, colorscale: SEQ[theme()], showscale: false, opacity: .95, hovertemplate: 'Price %{x:+}%<br>Volume %{y:+}%<br>Revenue %{z:,.0f}<extra></extra>',
      contours: { z: { show: true, usecolormap: true, project: { z: true }, width: 1 } }, lighting: { ambient: .7, diffuse: .6, specular: .1 } },
    { type: 'scatter3d', mode: 'markers+text', x: [k.p], y: [k.v], z: [rv * (1 + k.p / 100) * (1 + k.v / 100)], text: ['Your scenario'], textposition: 'top center', textfont: { color: css('--text'), size: 12 },
      marker: { size: 8, color: color(c), line: { color: css('--text'), width: 2 } }, hovertemplate: 'Your scenario<br>%{z:,.0f}<extra></extra>', showlegend: false },
  ], { margin: { l: 0, r: 0, t: 0, b: 0 }, uirevision: 'surface',
    scene: { xaxis: axis3('Price change %', { ticksuffix: '%' }), yaxis: axis3('Volume change %', { ticksuffix: '%' }), zaxis: axis3('Revenue', { tickformat: ',~s' }),
      aspectmode: 'manual', aspectratio: { x: 1.4, y: 1.4, z: .8 }, camera: getCam('surface') || { eye: { x: -1.5, y: -1.6, z: .9 } }, bgcolor: 'rgba(0,0,0,0)' } });
}
function surfaceMarker(actual) {
  const c = S.surfaceCat, el = $('surface'); if (!el._fullData || !HAS_GL) return surface(actual);
  const k = S.scn[c]; Plotly.restyle(el, { x: [[k.p]], y: [[k.v]], z: [[actual[c] * (1 + k.p / 100) * (1 + k.v / 100)]] }, [1]);
}

/* ================= Transactions ================= */
const COLS = [['id', 'Transaction'], ['date', 'Date'], ['customer', 'Customer'], ['gender', 'Gender'], ['age', 'Age', 1], ['category', 'Category'], ['quantity', 'Units', 1], ['price', 'Unit price', 1], ['amount', 'Total', 1]];
const PER_PAGE = 12;
function buildHead() {
  $('thead').innerHTML = COLS.map(([k, n, num]) => `<th${num ? ' class="num"' : ''} data-col="${k}"><button type="button" data-sort="${k}">${n}<span class="sort-ind" aria-hidden="true"></span></button></th>`).join('');
}
function tableRows() {
  const rows = R.search(current, $('search').value).slice(), k = S.sort, d = S.dir;
  const numeric = k === 'id' ? rows.every(r => /^\d+$/.test(r.id)) : typeof (rows[0] || {})[k] === 'number';
  return rows.sort((a, b) => (numeric ? Number(a[k]) - Number(b[k]) : String(a[k]).localeCompare(String(b[k]))) * d || (Number(a.id) - Number(b.id)));
}
function hl(text) { const q = $('search').value.trim(); const s = esc(text); if (!q) return s; const i = String(text).toLowerCase().indexOf(q.toLowerCase()); if (i < 0) return s; return esc(String(text).slice(0, i)) + '<mark>' + esc(String(text).slice(i, i + q.length)) + '</mark>' + esc(String(text).slice(i + q.length)); }
function table() {
  const rows = tableRows(), pages = Math.max(1, Math.ceil(rows.length / PER_PAGE)); page = Math.max(0, Math.min(page, pages - 1));
  document.querySelectorAll('#thead th').forEach(th => { const on = th.dataset.col === S.sort; th.toggleAttribute('aria-sort', on); if (on) th.setAttribute('aria-sort', S.dir > 0 ? 'ascending' : 'descending'); th.querySelector('.sort-ind').textContent = on ? (S.dir > 0 ? '↑' : '↓') : ''; });
  $('rows').innerHTML = rows.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE).map(r => `<tr tabindex="0" data-id="${esc(r.id)}" aria-label="Transaction ${esc(r.id)}, open details"><td>#${hl(r.id)}</td><td>${hl(r.date)}</td><td>${hl(r.customer)}</td><td>${esc(r.gender)}</td><td class="num">${r.age}</td><td><span class="tag"><span class="dot" style="--c:${color(r.category)}"></span>${hl(r.category)}</span></td><td class="num">${fmt(r.quantity)}</td><td class="num">${fmt(r.price)}</td><td class="num"><b>${fmt(r.amount)}</b></td></tr>`).join('') ||
    '<tr><td colspan="9" style="text-align:center;padding:48px;color:var(--muted)">No matching transactions.</td></tr>';
  $('tableCount').textContent = fmt(rows.length) + ' results · page ' + (page + 1) + ' of ' + pages;
  $('prev').disabled = page === 0; $('next').disabled = page >= pages - 1;
}

/* ---------- Drawer ---------- */
let lastFocus = null;
function openDrawer(r) {
  lastFocus = document.activeElement;
  const d = $('drawer');
  d.innerHTML = `<div class="drawer-head"><h2 id="drawerTitle">Transaction #${esc(r.id)}</h2><button class="btn icon sm" type="button" data-close aria-label="Close details">✕</button></div>${detailHTML(r)}
    <div class="tools"><button class="btn primary" type="button" data-show3d="${esc(r.id)}">Show in 3D explorer →</button></div>`;
  d.classList.add('open'); d.setAttribute('aria-hidden', 'false'); $('scrim').classList.add('open');
  d.querySelector('[data-close]').focus();
}
function closeDrawer() {
  const d = $('drawer'); if (!d.classList.contains('open')) return;
  d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); $('scrim').classList.remove('open');
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}

/* ================= Tabs, theme, export, upload ================= */
function switchTab(t, scroll = false) {
  if (!TABS.includes(t)) return;
  S.tab = t;
  document.querySelectorAll('.tab').forEach(b => { const on = b.dataset.tab === t; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
  TABS.forEach(id => $(id).hidden = id !== t);
  setSpin('cloud', false);
  render();
  if (scroll) $('app').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
}
function setTheme(t) {
  document.documentElement.dataset.theme = t; try { localStorage.setItem('rl-theme-v2', t); } catch (e) { }
  document.querySelector('meta[name=theme-color]').content = t === 'light' ? '#fbf5ee' : '#07090f';
  $('themeBtn').setAttribute('aria-label', 'Switch to ' + (t === 'light' ? 'dark' : 'light') + ' theme');
  setColors(); makeBase();
  const k = HERO.activeIndex, mode = HERO.mode; heroData();
  if (H3()) H3().setTheme(t, COLORS);
  if (!mode && k != null) selectSpot(k, false);
  render();
}
function exportCSV() {
  const rows = S.tab === 'transactions' ? tableRows() : S.tab === 'compare' ? rowsFor({ months: false }) : current;
  const url = URL.createObjectURL(new Blob(['﻿' + R.csv(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'retail-sales-filtered.csv'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000); toast('Exported ' + fmt(rows.length) + ' rows');
}
async function loadFile(f) {
  if (!f) return;
  try {
    if (f.size > 10 * 1024 * 1024) throw Error('Choose a file smaller than 10 MB.');
    const next = R.parseCSV(await f.text());
    data = next; uploadedData = true; history.replaceState(null, '', location.pathname); initDims(); S.selected = null; render();
    $('uploadStatus').textContent = 'Loaded ' + fmt(data.length) + ' valid transactions from ' + f.name + '. The dashboard now shows your data.';
    toast('Your CSV is loaded'); $('app').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
  } catch (err) { $('uploadStatus').textContent = err.message + ' The current dataset has been kept.'; }
}

/* ---------- Tilt (pointer-driven depth on small cards) ---------- */
let tiltEl = null;
function resetTilt(el) { if (el) { el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); } }
document.addEventListener('pointermove', e => {
  if (reduceMotion || e.pointerType !== 'mouse') return;
  const el = e.target.closest && e.target.closest('.tilt');
  if (tiltEl && tiltEl !== el) resetTilt(tiltEl);
  tiltEl = el; if (!el) return;
  const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  el.style.setProperty('--rx', ((.5 - y) * 7).toFixed(2) + 'deg'); el.style.setProperty('--ry', ((x - .5) * 9).toFixed(2) + 'deg');
  el.style.setProperty('--gx', (x * 100).toFixed(1) + '%'); el.style.setProperty('--gy', (y * 100).toFixed(1) + '%');
}, { passive: true });
document.addEventListener('pointerleave', () => resetTilt(tiltEl));


/* ---------- Glow that follows the pointer on cards ---------- */
document.addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return;
  const el = e.target.closest && e.target.closest('.card,.member,.pipe-step,.spot-card'); if (!el) return;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', (e.clientX - r.left).toFixed(0) + 'px'); el.style.setProperty('--my', (e.clientY - r.top).toFixed(0) + 'px');
}, { passive: true });

/* ---------- How we built this: pipeline tabs ---------- */
function pipeSelect(k, focus = false) {
  const tabs = [...document.querySelectorAll('.pipe-step')]; k = (k + tabs.length) % tabs.length;
  tabs.forEach((t, i) => { const on = i === k; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; $('pipePanel' + i).hidden = !on; });
  if (focus) tabs[k].focus();
}
function wirePipeline() {
  const box = $('pipeline'), tabs = [...box.querySelectorAll('.pipe-step')];
  tabs.forEach((t, i) => t.addEventListener('click', () => pipeSelect(i)));
  box.querySelector('[role=tablist]').addEventListener('keydown', e => {
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    const k = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (k == null) return; e.preventDefault(); pipeSelect(k, true);
  });
  if (reduceMotion || SNAPSHOT || !('IntersectionObserver' in window)) return;
  box.classList.add('anim');
  const io = new IntersectionObserver(es => { if (es.some(x => x.isIntersecting)) { box.classList.add('seen'); io.disconnect(); } }, { threshold: .25 });
  io.observe(box);
}

/* ================= Wiring ================= */
function dual(boxId, a, b, onChange) {
  const box = $(boxId), A = $(a), B = $(b);
  box.addEventListener('pointerdown', e => {
    const r = box.getBoundingClientRect(), min = +A.min, max = +A.max, v = min + (e.clientX - r.left) / r.width * (max - min);
    let nearA = Math.abs(v - A.value) < Math.abs(v - B.value) || (Math.abs(v - A.value) === Math.abs(v - B.value) && v < +A.value);
    if (+A.value === +B.value) nearA = v < +A.value || (+A.value === max);
    A.style.zIndex = nearA ? 3 : 2; B.style.zIndex = nearA ? 2 : 3;
  }, true);
  A.addEventListener('input', () => { if (+A.value > +B.value) A.value = B.value; onChange(+A.value, +B.value); });
  B.addEventListener('input', () => { if (+B.value < +A.value) B.value = A.value; onChange(+A.value, +B.value); });
}
function wire() {
  wirePipeline();
  dual('monthRange', 'm0', 'm1', (lo, hi) => { S.m0 = lo; S.m1 = hi; page = 0; scheduleRender(); });
  dual('ageRange', 'a0', 'a1', (lo, hi) => { S.a0 = lo; S.a1 = hi; page = 0; scheduleRender(); });
  let clickTimer = null;
  $('catChips').addEventListener('click', e => { const b = e.target.closest('[data-cat]'); if (!b) return; clearTimeout(clickTimer); const c = b.dataset.cat;
    if (e.detail === 2) { S.cats = new Set([c]); page = 0; render(); return; }
    clickTimer = setTimeout(() => { S.cats = toggleIn(S.cats, CATS, c); page = 0; render(); }, e.detail ? 180 : 0); });
  $('genderChips').addEventListener('click', e => { const b = e.target.closest('[data-gender]'); if (!b) return; S.genders = toggleIn(S.genders, GENDERS, b.dataset.gender); page = 0; render(); });
  $('reset').onclick = () => { const t = S.tab; resetFilters(); S.tab = t; render(); toast('Filters reset'); };
  $('tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) switchTab(b.dataset.tab); });
  $('tabs').addEventListener('keydown', e => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; e.preventDefault(); let i = TABS.indexOf(S.tab);
    i = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length; switchTab(TABS[i]); $('tab-' + TABS[i]).focus(); });
  $('metric').onchange = e => { S.metric = e.target.value; render(); };
  $('splitBtn').onclick = e => { S.split = !S.split; e.currentTarget.setAttribute('aria-pressed', String(S.split)); render(); };
  // Hero
  $('spots').addEventListener('click', e => { const b = e.target.closest('[data-spot]'); if (b) { $('scene').classList.add('touched'); selectSpot(+b.dataset.spot); } });
  $('spotCard').addEventListener('click', e => { const el = e.target.closest('[data-spot-action]'); if (!el) return;
    const a = (HERO.mode === 'story' ? HERO.story[STORY.i] : HERO.active || {}).action; if (!a) return;
    if (a.href) { stopHeroModes(); return; }
    if (a.A != null && !uploadedData) { S.A = a.A; S.B = a.B; S.pick = 'A'; } switchTab(a.tab, true); });
  const touch = () => $('scene').classList.add('touched');
  document.querySelectorAll('[data-rot]').forEach(b => b.onclick = () => { touch(); const sc = H3(); if (sc) { sc.rotate(30 * +b.dataset.rot); syncSpin(); } });
  $('spinBtn').onclick = () => { const sc = H3(); if (sc) { sc.setSpin(!sc.spinning); syncSpin(); } };
  $('resetView').onclick = () => { const sc = H3(); if (sc) { sc.reset(); } };
  $('storyBtn').onclick = () => HERO.mode === 'story' ? stopHeroModes() : playStory();
  $('lapseBtn').onclick = () => HERO.mode === 'lapse' ? (stopHeroModes(), H3() && H3().view(H3().home, 600)) : playTimelapse();
  $('storyPrev').onclick = () => storyGo(STORY.i - 1);
  $('storyNext').onclick = () => storyGo(STORY.i + 1);
  $('storyPause').onclick = () => pauseStory();
  $('storyExit').onclick = () => { stopHeroModes(); $('storyBtn').focus({ preventScroll: true }); };
  $('scene').addEventListener('keydown', e => {
    const sc = H3(); if (!sc) return;
    if (HERO.mode === 'story' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && e.target.closest('.storybar')) return;
    if (e.target !== $('scene')) return;
    const map = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, .12], ArrowDown: [0, -.12] };
    if (map[e.key]) { e.preventDefault(); touch(); if (HERO.mode === 'story') pauseStory(true); sc.rotate(map[e.key][0], map[e.key][1]); syncSpin(); }
  });
  window.addEventListener('scroll', onHeroScroll, { passive: true });
  // Explorer
  const opts = Object.entries(DIMS).map(([k, d]) => `<option value="${k}">${d.name}</option>`).join('');
  ['ax', 'ay', 'az'].forEach(id => { $(id).innerHTML = opts; $(id).value = S[id]; $(id).onchange = e => { S[id] = e.target.value; explore(); }; });
  document.querySelectorAll('[data-cam]').forEach(b => b.onclick = () => { setSpin('cloud', false); flyTo('cloud', CAMS[b.dataset.cam], 700); });
  $('cloudSpin').onclick = () => setSpin('cloud', $('cloudSpin').getAttribute('aria-pressed') !== 'true');
  $('jitterBtn').onclick = e => { S.jitter = !S.jitter; e.currentTarget.setAttribute('aria-pressed', String(S.jitter)); explore(); };
  $('pointDetail').addEventListener('click', e => {
    const pick = e.target.closest('[data-pick]'), rnd = e.target.closest('[data-random]'), home = e.target.closest('[data-home]');
    if (home) { S.selected = null; explore(); return; }
    let id = pick ? pick.dataset.pick : null;
    if (rnd) { const pool = current.filter(r => S.cats.has(r.category)); if (pool.length) id = pool[Math.floor(Math.random() * pool.length)].id; }
    if (id) { S.selected = id; const r = data.find(x => x.id === id); if (r) { inspect(r); explore(); } }
  });
  // Compare
  $('monthStrip').addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (!b) return; const i = +b.dataset.i;
    if (S.pick === 'A') { S.A = i; S.pick = 'B'; } else { S.B = i; S.pick = 'A'; } comparison(); const nb = $('monthStrip').querySelector(`[data-i="${i}"]`); nb && nb.focus(); });
  $('swap').onclick = () => { [S.A, S.B] = [S.B, S.A]; comparison(); };
  // What-if
  $('scenarioControls').addEventListener('input', e => { const inp = e.target.closest('[data-k]'); if (!inp) return; const c = inp.closest('.scn').dataset.c;
    S.scn[c][inp.dataset.k] = +inp.value; whatifUpdate(c === S.surfaceCat ? 'marker' : 'none'); });
  $('scenarioReset').onclick = () => { S.scn = {}; $('scenarioControls').dataset.built = ''; whatif(); };
  $('surfaceCat').onchange = e => { S.surfaceCat = e.target.value; whatifUpdate(); };
  // Transactions
  buildHead();
  $('thead').addEventListener('click', e => { const b = e.target.closest('[data-sort]'); if (!b) return; const k = b.dataset.sort; S.dir = S.sort === k ? -S.dir : (['date', 'amount', 'price', 'quantity', 'age'].includes(k) ? -1 : 1); S.sort = k; page = 0; table(); });
  $('search').addEventListener('input', () => { page = 0; table(); });
  $('prev').onclick = () => { page--; table(); }; $('next').onclick = () => { page++; table(); };
  const openRow = tr => { const r = data.find(x => x.id === tr.dataset.id); if (r) openDrawer(r); };
  $('rows').addEventListener('click', e => { const tr = e.target.closest('tr[data-id]'); if (tr) openRow(tr); });
  $('rows').addEventListener('keydown', e => { const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openRow(tr); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling; n && n.focus(); } });
  $('drawer').addEventListener('click', e => { if (e.target.closest('[data-close]')) closeDrawer();
    const s = e.target.closest('[data-show3d]'); if (s) { S.selected = s.dataset.show3d; closeDrawer(); switchTab('explore'); const r = data.find(x => x.id === S.selected); if (r) inspect(r); } });
  $('scrim').onclick = closeDrawer;
  // Global
  $('export').onclick = exportCSV;
  $('share').onclick = async () => { writeHash(); try { await navigator.clipboard.writeText(location.href); toast('Link copied: it opens this exact view'); } catch (e) { toast('Copy the address bar to share this view'); } };
  $('themeBtn').onclick = () => setTheme(theme() === 'light' ? 'dark' : 'light');
  $('helpBtn').onclick = () => $('help').showModal();
  $('ctaExplore').addEventListener('click', () => setTimeout(() => $('tab-' + S.tab).focus({ preventScroll: true }), reduceMotion ? 0 : 500));
  $('upload').onchange = e => { loadFile(e.target.files[0]); e.target.value = ''; };
  const dz = $('dropZone');
  ['dragenter', 'dragover'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach(t => dz.addEventListener(t, e => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', e => loadFile(e.dataTransfer.files[0]));
  $('restore').onclick = () => { data = window.RETAIL_DATA; uploadedData = false; initDims(); S.selected = null; render(); $('uploadStatus').textContent = 'Original Kaggle dataset restored.'; };
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (HERO.mode && !$('drawer').classList.contains('open')) stopHeroModes(); closeDrawer(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,select,textarea,[contenteditable]') || $('help').open) return;
    if (/^[1-6]$/.test(e.key)) { switchTab(TABS[+e.key - 1], true); }
    else if (e.key === '/') { e.preventDefault(); switchTab('transactions', true); setTimeout(() => $('search').focus({ preventScroll: true }), 50); }
    else if (e.key === 't' || e.key === 'T') setTheme(theme() === 'light' ? 'dark' : 'light');
    else if (e.key === 'r' || e.key === 'R') $('reset').click();
    else if (e.key === '?') $('help').showModal();
  });
  window.addEventListener('hashchange', () => { if (readHash()) switchTab(S.tab); });
}
function loadPlotly() {
  const s = document.createElement('script'); s.src = 'vendor/plotly.min.js'; s.async = true;
  s.onload = () => { plotlyReady = true; makeBase(); render(); };
  s.onerror = () => toast('Charts could not load. Check your connection and refresh.');
  document.head.appendChild(s);
}
function init() {
  $('themeBtn').setAttribute('aria-label', 'Switch to ' + (theme() === 'light' ? 'dark' : 'light') + ' theme');
  initDims(); heroData(); makeBase(); wire();
  readHash();
  selectSpot(0, false);
  switchTab(S.tab);
  window.retailReady = true;
  // Essential content first, then the 3D scene, then the dashboard charts
  // A plain #anchor link (#built, #team) lands before the dashboard has its full height, so jump again once laid out
  const anchor = /^#[\w-]+$/.test(location.hash) && document.getElementById(location.hash.slice(1));
  let moved = false; ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach(t => addEventListener(t, () => { moved = true; }, { once: true, passive: true }));
  const toAnchor = () => anchor && !moved && anchor.scrollIntoView({ block: 'start' });
  if (anchor) setTimeout(toAnchor, 0);
  const later = () => { loadHero(); setTimeout(() => { loadPlotly(); setTimeout(toAnchor, 400); }, 150); };
  if (document.readyState === 'complete') setTimeout(later, 0); else window.addEventListener('load', () => setTimeout(later, 0), { once: true });
}
init();

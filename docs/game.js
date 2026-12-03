/* Retail Lens: "How well did you read the skyline?"
   Visitors sketch 2023's monthly revenue as 12 bars (drag, tap or keyboard), then reveal the real
   year beside their guesses and get an accuracy score they can share. Uses helpers from app.js. */
(function () {
  const svg = $('gameSvg'); if (!svg) return;
  const NS = 'http://www.w3.org/2000/svg';
  const VB = { w: 760, h: 340 }, P = { l: 58, r: 12, t: 26, b: 34 };
  let PW = 0, PH = 0;
  // Phones get a narrower drawing so labels stay readable once the SVG is scaled down
  const layout = () => { const n = matchMedia('(max-width: 760px)').matches; VB.w = n ? 400 : 760; VB.h = n ? 330 : 340; P.l = n ? 38 : 58; PW = VB.w - P.l - P.r; PH = VB.h - P.t - P.b; svg.setAttribute('viewBox', `0 0 ${VB.w} ${VB.h}`); };
  const G = { ms: [], real: [], guess: [], max: 1, step: 1, focus: 0, revealed: false, painting: false };

  const el = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (parent) parent.appendChild(n); return n; };
  const x0 = i => P.l + i * PW / G.ms.length, bw = () => PW / G.ms.length;
  const y = v => P.t + PH - v / G.max * PH;
  const valAt = py => Math.max(0, Math.min(G.max, (P.t + PH - py) / PH * G.max));

  function setup() {
    G.ms = HERO.ms.slice(); G.real = HERO.totals.slice();
    const top = Math.max(...G.real); G.tick = Math.pow(10, Math.floor(Math.log10(top))); G.max = Math.ceil(top * 1.12 / G.tick) * G.tick; G.step = G.tick / 20;
    G.guess = G.ms.map(() => null); G.revealed = false; G.focus = 0;
    draw(); update();
  }

  let guessEls = [], realEls = [], groupEls = [];
  function draw() {
    layout(); svg.innerHTML = '';
    const grid = el('g', { class: 'g-grid' }, svg);
    for (let v = 0; v <= G.max + 1e-6; v += G.tick) {
      const yy = y(v);
      el('line', { x1: P.l, x2: VB.w - P.r, y1: yy, y2: yy }, grid);
      el('text', { x: P.l - 10, y: yy + 4, 'text-anchor': 'end' }, grid).textContent = v >= 1000 ? Math.round(v / 1000) + 'k' : String(v);
    }
    const avg = G.real.reduce((a, b) => a + b, 0) / G.real.length;
    const ay = y(avg);
    el('line', { class: 'g-avg', x1: P.l, x2: VB.w - P.r, y1: ay, y2: ay }, svg);
    gameAvg.textContent = 'Monthly average (' + kfmt(avg) + ')';
    guessEls = []; realEls = []; groupEls = [];
    G.ms.forEach((m, i) => {
      const g = el('g', { class: 'g-month', role: 'slider', tabindex: i === G.focus ? 0 : -1, 'aria-label': longLabel(m) + ' guess', 'aria-valuemin': 0, 'aria-valuemax': Math.round(G.max), 'data-i': i }, svg);
      el('rect', { class: 'g-hit', x: x0(i), y: P.t, width: bw(), height: PH }, g);
      const w = bw() * .36, gx = x0(i) + bw() * .12;
      el('rect', { class: 'g-slot', x: gx, y: P.t + PH - 3, width: w, height: 3, rx: 1.5 }, g);
      guessEls.push(el('rect', { class: 'g-guess', x: gx, y: P.t + PH, width: w, height: 0, rx: 4 }, g));
      realEls.push(el('rect', { class: 'g-real', x: gx + w + 3, y: P.t + PH, width: w, height: 0, rx: 4 }, g));
      el('text', { class: 'g-mlabel', x: x0(i) + bw() / 2, y: VB.h - 12, 'text-anchor': 'middle' }, g).textContent = short(m);
      groupEls.push(g);
    });
    el('g', { class: 'g-marks', id: 'gameMarks' }, svg);
    const em = el('g', { class: 'g-empty', id: 'gameEmpty', 'aria-hidden': 'true' }, svg);
    const ew = Math.min(400, PW - 16);
    el('rect', { x: P.l + PW / 2 - ew / 2, y: P.t + PH / 2 - 26, width: ew, height: 52, rx: 26 }, em);
    el('text', { x: P.l + PW / 2, y: P.t + PH / 2 + 5, 'text-anchor': 'middle' }, em).textContent = VB.w < 500 ? 'Drag up to draw your guess' : 'Drag up across the months to draw your guess';
  }

  function update() {
    const set = G.guess.filter(v => v != null).length;
    G.guess.forEach((v, i) => {
      const r = guessEls[i], h = v == null ? 0 : PH - (y(v) - P.t);
      r.setAttribute('y', P.t + PH - h); r.setAttribute('height', Math.max(0, h));
      groupEls[i].classList.toggle('set', v != null);
      groupEls[i].setAttribute('aria-valuenow', v == null ? 0 : Math.round(v));
      groupEls[i].setAttribute('aria-valuetext', v == null ? 'not set' : fmt(v));
    });
    $('gameEmpty').classList.toggle('gone', set > 0 || G.revealed);
    $('gameProgress').textContent = G.revealed ? '' : set === G.ms.length ? 'All 12 months set' : `${set} of ${G.ms.length} months guessed`;
    $('gameReveal').disabled = G.revealed || set < G.ms.length; $('gameReveal').hidden = G.revealed;
    $('gameReset').textContent = G.revealed ? 'Play again' : 'Clear';
  }

  /* ---------- Painting with pointer ---------- */
  function svgPoint(e) { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); }
  function paint(e) {
    const p = svgPoint(e), i = Math.floor((p.x - P.l) / bw());
    if (i < 0 || i >= G.ms.length) return;
    G.guess[i] = Math.round(valAt(p.y) / G.step) * G.step; G.focus = i; update();
  }
  svg.addEventListener('pointerdown', e => { if (G.revealed) return; G.painting = true; svg.setPointerCapture(e.pointerId); paint(e); e.preventDefault(); });
  svg.addEventListener('pointermove', e => { if (G.painting) paint(e); else if (G.revealed) tip(e); });
  const stop = () => { G.painting = false; };
  svg.addEventListener('pointerup', stop); svg.addEventListener('pointercancel', stop);
  svg.addEventListener('pointerleave', () => { $('gameTip').hidden = true; });

  /* ---------- Keyboard: roving focus across months ---------- */
  svg.addEventListener('keydown', e => {
    const g = e.target.closest('.g-month'); if (!g || G.revealed && !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    let i = +g.dataset.i, v = G.guess[i] == null ? G.real.reduce((a, b) => a + b, 0) / G.real.length : G.guess[i];
    const moves = { ArrowLeft: -1, ArrowRight: 1 }, deltas = { ArrowUp: G.step, ArrowDown: -G.step, PageUp: G.step * 5, PageDown: -G.step * 5 };
    if (moves[e.key] != null || e.key === 'Home' || e.key === 'End') {
      i = e.key === 'Home' ? 0 : e.key === 'End' ? G.ms.length - 1 : Math.max(0, Math.min(G.ms.length - 1, i + moves[e.key]));
    } else if (deltas[e.key] != null) { G.guess[i] = Math.max(0, Math.min(G.max, Math.round((v + deltas[e.key]) / G.step) * G.step)); update(); }
    else if (e.key === 'Enter' && !$('gameReveal').disabled) { reveal(); }
    else return;
    e.preventDefault(); G.focus = i;
    groupEls.forEach((n, k) => n.setAttribute('tabindex', k === i ? 0 : -1)); groupEls[i].focus();
  });

  /* ---------- Reveal and score ---------- */
  function reveal() {
    G.revealed = true; svg.classList.add('revealed'); update();
    G.real.forEach((v, i) => setTimeout(() => {
      const h = PH - (y(v) - P.t), r = realEls[i]; r.style.y = (P.t + PH - h) + 'px'; r.style.height = h + 'px'; r.setAttribute('y', P.t + PH - h); r.setAttribute('height', h);
    }, reduceMotion ? 0 : i * 70));
    const err = G.real.map((a, i) => Math.abs(G.guess[i] - a) / a);
    const score = Math.max(0, Math.min(100, Math.round(100 - err.reduce((a, b) => a + b, 0) / err.length * 200)));
    const peak = G.real.indexOf(Math.max(...G.real)), myPeak = G.guess.indexOf(Math.max(...G.guess));
    const best = err.indexOf(Math.min(...err));
    const marks = $('gameMarks'); marks.innerHTML = '';
    const pk = el('g', { class: 'g-peak' }, marks), px = x0(peak) + bw() * .12 + bw() * .36 + 3 + bw() * .18;
    el('text', { x: px, y: y(G.real[peak]) - 10, 'text-anchor': 'middle' }, pk).textContent = 'Peak';
    const tier = score >= 85 ? ['Skyline whisperer', 'You read the year almost perfectly.'] : score >= 70 ? ['Sharp eye', 'Most months were close to the real thing.'] : score >= 50 ? ['Getting there', 'The shape is there; a few months surprised you.'] : ['Retail is hard to predict', 'The year was bumpier than it looked. Try again?'];
    const peakLine = peak === myPeak ? `You found the peak month: <b>${esc(longLabel(G.ms[peak]))}</b>.` : `The peak was <b>${esc(longLabel(G.ms[peak]))}</b>; your tallest bar was ${esc(longLabel(G.ms[myPeak]))}.`;
    const r = $('gameResult');
    r.innerHTML = `<div class="score"><b data-n="${score}">0</b><span>% accurate</span></div>
      <div class="verdict"><h3>${tier[0]}</h3><p>${tier[1]} ${peakLine} Your closest month was ${esc(longLabel(G.ms[best]))}, within ${fmt(err[best] * 100, 0)}%.</p></div>
      <div class="share"><button class="btn primary" type="button" id="gameShare">Share my score</button><a class="btn" href="#app">Explore the real data →</a></div>`;
    r.hidden = false; G.score = score;
    const b = r.querySelector('[data-n]'), t0 = performance.now(), dur = reduceMotion ? 0 : 900;
    const tick = () => { const k = dur ? Math.min(1, (performance.now() - t0) / dur) : 1; b.textContent = Math.round(score * (1 - Math.pow(1 - k, 3))); if (k < 1) setTimeout(tick, 16); };
    tick();
    $('gameShare').onclick = share;
    $('gameHint').textContent = 'Hover or tap a month to compare your guess with the real revenue.';
  }
  async function share() {
    const url = location.origin + location.pathname + '#game';
    const text = `I scored ${G.score}% sketching a year of retail sales from a 3D skyline. Can you beat me?`;
    try { if (navigator.share) { await navigator.share({ title: 'Retail Lens', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text + ' ' + url); toast('Score and link copied'); } catch (e) { toast('Copy the address bar to share'); }
  }
  function tip(e) {
    const p = svgPoint(e), i = Math.floor((p.x - P.l) / bw()), t = $('gameTip');
    if (i < 0 || i >= G.ms.length) { t.hidden = true; return; }
    const d = G.guess[i] - G.real[i];
    t.innerHTML = `<b>${esc(longLabel(G.ms[i]))}</b><br>Actual <b>${fmt(G.real[i])}</b><br>Your guess ${fmt(G.guess[i])} (${d >= 0 ? '+' : '−'}${fmt(Math.abs(d) / G.real[i] * 100, 0)}%)`;
    const box = svg.getBoundingClientRect(), sx = box.width / VB.w;
    t.style.left = Math.min(box.width - 170, (x0(i) + bw()) * sx + 6) + 'px'; t.style.top = Math.max(0, (y(Math.max(G.real[i], G.guess[i])) * sx) - 10) + 'px'; t.hidden = false;
  }
  svg.addEventListener('click', e => { if (G.revealed) tip(e); });

  matchMedia('(max-width: 760px)').addEventListener('change', () => { if (!G.revealed) { draw(); update(); } });
  $('gameReveal').onclick = reveal;
  $('gameReset').onclick = () => { svg.classList.remove('revealed'); $('gameResult').hidden = true; $('gameTip').hidden = true; $('gameHint').textContent = 'Tip: drag across the chart to paint several months at once.'; setup(); };
  setup();
})();

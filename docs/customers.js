/* Customers tab: who buys, and how. Built from customer_patterns.ipynb.
   Uses the helpers defined in app.js ($, R, plot, base, kpi, fmt, esc, color, COLORS, css, hexA, current, theme, PALETTE, reduceMotion). */
'use strict';

// Same age groups as the notebook (dataset ages run from 18 to 64)
const AGE_GROUPS = [
  { label: '18-25', min: 18, max: 25 },
  { label: '26-35', min: 26, max: 35 },
  { label: '36-45', min: 36, max: 45 },
  { label: '46-55', min: 46, max: 55 },
  { label: '56-64', min: 56, max: 64 },
];
const ageGroup = r => (AGE_GROUPS.find(g => r.age >= g.min && r.age <= g.max) || { label: 'Other' }).label;

// Unit prices are 25, 30, 50, 300 or 500, so they split cleanly into two tiers
const HIGH_PRICE = 300;

// Metrics the toggles switch between
const CUST_METRICS = {
  aov: { name: 'Average purchase', short: 'avg purchase', get: s => s.aov, fmt: v => fmt(v), tick: ',.0f' },
  revenue: { name: 'Revenue', short: 'revenue', get: s => s.revenue, fmt: v => kfmt(v), tick: ',~s' },
  count: { name: 'Transactions', short: 'transactions', get: s => s.count, fmt: v => fmt(v), tick: ',.0f' },
};
const CUST = { age: 'aov', gender: 'revenue' };

// Women and men get the palette's spare violet and amber, so they never look like a category
const genderColors = () => { const p = PALETTE[theme()]; return { Female: p[6], Male: p[3] }; };

// Bars grow in on first draw and glide between states after that
function grow(id, traces, layout, axis) {
  const el = $(id); if (!plotlyReady || !el) return;
  const transition = { duration: reduceMotion ? 0 : 600, easing: 'cubic-in-out' };
  if (!el.data && !reduceMotion && axis) {
    const zero = traces.map(t => t.type === 'bar' ? { ...t, [axis]: t[axis].map(() => 0), text: t[axis].map(() => '') } : t);
    return plot(id, zero, layout).then(() => plot(id, traces, { ...layout, transition }));
  }
  return plot(id, traces, { ...layout, transition });
}

function segToggle(groupId, key) {
  const g = $(groupId); if (!g || g.dataset.wired) return; g.dataset.wired = '1';
  g.addEventListener('click', e => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    CUST[key] = b.dataset.m;
    g.querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    customers();
  });
}

function customers() {
  const rows = current;
  const s = R.stats(rows);
  $('customerEmpty').hidden = !!s.count;
  $('customerCharts').hidden = !s.count;
  const highRows = rows.filter(r => r.price >= HIGH_PRICE);
  const high = R.stats(highRows);
  const people = new Set(rows.map(r => r.customer)).size;
  const avgAge = s.count ? rows.reduce((t, r) => t + r.age, 0) / s.count : 0;
  segToggle('ageMetric', 'age'); segToggle('genderMetric', 'gender');

  $('customerKpis').innerHTML =
    kpi('Customers', fmt(people), 'Each buys once in this dataset') +
    kpi('Average age', fmt(avgAge, 1), 'Of customers in this selection') +
    kpi('Average purchase', fmt(s.aov, 2), 'Revenue ÷ transactions') +
    kpi('High-price revenue', s.revenue ? fmt(high.revenue / s.revenue * 100, 1) + '%' : '–', 'Items priced 300 or more');
  if (!s.count) return;

  const cats = Object.keys(COLORS).filter(c => rows.some(r => r.category === c));
  const surf = css('--surface-solid'), text = css('--text'), muted = css('--muted'), grid = css('--grid'), accent = css('--accent');
  const ages = R.group(rows, ageGroup);
  const byAge = AGE_GROUPS.map(g => ages.find(a => a.key === g.label)).filter(Boolean);

  // 1. Category mix: one 100% bar per age group, plus an "All ages" reference row on top
  const mixRows = [{ key: 'All ages', rows }, ...byAge.map(a => ({ key: a.key, rows: rows.filter(r => ageGroup(r) === a.key) }))];
  const mixY = mixRows.map(m => m.key);
  grow('ageMix', cats.map(c => {
    const vals = mixRows.map(m => { const tot = R.stats(m.rows).revenue, v = R.stats(m.rows.filter(r => r.category === c)).revenue; return { v, p: tot ? v / tot * 100 : 0 }; });
    return {
      name: c, type: 'bar', orientation: 'h', y: mixY, x: vals.map(o => o.p), customdata: vals.map(o => o.v),
      marker: { color: color(c), line: { color: surf, width: 2 } },
      text: vals.map(o => o.p >= 9 ? fmt(o.p, 0) + '%' : ''), textposition: 'inside', insidetextanchor: 'middle',
      textfont: { color: '#fff', size: 12, family: css('--font') },
      hovertemplate: '<b>' + esc(c) + '</b> · %{y}<br>%{x:.1f}% of the group\'s revenue<br>%{customdata:,.0f} in revenue<extra></extra>',
    };
  }), {
    barmode: 'stack', bargap: .32, showlegend: true,
    legend: { orientation: 'h', x: 0, y: 1.12, font: { size: 12, color: muted }, traceorder: 'normal' },
    margin: { l: 70, r: 12, t: 36, b: 28 },
    xaxis: { range: [0, 100], ticksuffix: '%', showgrid: false, zeroline: false, tickfont: { size: 10 }, fixedrange: true },
    yaxis: { type: 'category', autorange: 'reversed', showgrid: false, tickfont: { size: 12, color: text }, fixedrange: true },
    shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: .5, y1: .5, line: { color: css('--border-strong'), width: 1, dash: 'dot' } }],
  }, 'x');

  // 2. Age groups by the chosen metric: the strongest group carries the accent, the rest step back
  const AM = CUST_METRICS[CUST.age], vals = byAge.map(a => AM.get(a)), top = Math.max(...vals);
  const avg = CUST.age === 'aov' ? s.aov : vals.reduce((t, v) => t + v, 0) / (vals.length || 1);
  $('ageSpendTitle').textContent = AM.name + ' by age';
  grow('ageSpend', [{
    x: byAge.map(a => a.key), y: vals, type: 'bar',
    marker: { color: vals.map(v => v === top ? accent : hexA(accent, .38)), cornerradius: 6 },
    text: vals.map(AM.fmt), textposition: 'outside', cliponaxis: false, textfont: { color: text, size: 12 },
    customdata: byAge.map(a => [a.count, a.revenue, a.aov]),
    hovertemplate: '<b>Age %{x}</b><br>Transactions: %{customdata[0]:,}<br>Revenue: %{customdata[1]:,.0f}<br>Average purchase: %{customdata[2]:,.2f}<extra></extra>',
  }], {
    margin: { l: 44, r: 10, t: 30, b: 34 }, bargap: .38,
    xaxis: { ...base.xaxis, type: 'category', fixedrange: true, tickfont: { size: 11 } },
    yaxis: { ...base.yaxis, range: [0, top * 1.18], tickformat: AM.tick, fixedrange: true },
    shapes: [{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: avg, y1: avg, line: { color: muted, width: 1.5, dash: 'dash' } }],
  }, 'y');
  const best = byAge[vals.indexOf(top)], low = Math.min(...vals), worst = byAge[vals.indexOf(low)];
  $('ageSpendNote').textContent = best && worst && low ? `${best.key} lead with ${AM.fmt(top)}, ${fmt((top / low - 1) * 100, 0)}% above ${worst.key}. Dashed line: ${CUST.age === 'aov' ? 'overall' : 'group'} average (${AM.fmt(avg)}).` : '';

  // 3. Women vs men: a dumbbell per category (plus all categories), so the gap is the length of the line
  const GM = CUST_METRICS[CUST.gender], gc = genderColors(), genders = ['Female', 'Male'].filter(g => rows.some(r => r.gender === g));
  // Totals would dwarf the categories on a revenue or count scale, so the overall row only joins for averages
  const dRows = CUST.gender === 'aov' ? [...cats, 'All categories'] : cats;
  const val = (g, c) => GM.get(R.stats(rows.filter(r => r.gender === g && (c === 'All categories' || r.category === c))));
  const conn = { x: [], y: [] };
  dRows.forEach(c => { conn.x.push(...genders.map(g => val(g, c)), null); conn.y.push(...genders.map(() => c), null); });
  const gMax = Math.max(1, ...dRows.flatMap(c => genders.map(g => val(g, c))));
  const gMin = Math.min(...dRows.flatMap(c => genders.map(g => val(g, c))));
  plot('genderMix', [
    { type: 'scatter', mode: 'lines', x: conn.x, y: conn.y, hoverinfo: 'skip', showlegend: false, line: { color: css('--border-strong'), width: 6 } },
    ...genders.map(g => ({
      type: 'scatter', mode: 'markers', name: g === 'Female' ? 'Women' : 'Men', x: dRows.map(c => val(g, c)), y: dRows,
      marker: { size: 16, color: gc[g], line: { color: surf, width: 2.5 } },
      hovertemplate: '<b>' + (g === 'Female' ? 'Women' : 'Men') + '</b> · %{y}<br>' + GM.name + ': %{x:,.' + (CUST.gender === 'aov' ? 2 : 0) + 'f}<extra></extra>',
    })),
  ], {
    showlegend: true, legend: { orientation: 'h', x: 0, y: 1.16, font: { size: 12, color: muted } },
    margin: $('genderMix').clientWidth < 480 ? { l: 82, r: 50, t: 34, b: 30 } : { l: 104, r: 64, t: 34, b: 30 },
    xaxis: { ...base.yaxis, showgrid: true, gridcolor: grid, range: [gMin - (gMax - gMin) * .25 - (CUST.gender === 'count' ? 5 : 0), gMax + (gMax - gMin) * .25 + (CUST.gender === 'count' ? 5 : 0)], tickformat: GM.tick, fixedrange: true },
    yaxis: { type: 'category', autorange: 'reversed', showgrid: false, tickfont: { size: 12, color: text }, fixedrange: true },
    annotations: genders.length === 2 ? dRows.map(c => { const f = val('Female', c), m = val('Male', c), d = m ? (f / m - 1) * 100 : 0;
      return { xref: 'paper', x: 1, xanchor: 'left', xshift: 8, y: c, showarrow: false, text: (Math.abs(d) < .5 ? 'even' : (d > 0 ? 'W ' : 'M ') + '+' + fmt(Math.abs(d), 0) + '%'), font: { size: 11, color: Math.abs(d) < .5 ? muted : (d > 0 ? gc.Female : gc.Male) } }; }) : [],
    transition: { duration: reduceMotion ? 0 : 600, easing: 'cubic-in-out' },
  });
  $('genderNote').textContent = GM.name + ' for women and men. The longer the line, the bigger the gap; the right column shows who leads and by how much.';

  // 4. Price tiers: two 100% bars (transactions, revenue) and a band showing how the expensive share swells
  const lowS = R.stats(rows.filter(r => r.price < HIGH_PRICE));
  const pc = (v, t) => t ? v / t * 100 : 0;
  const tierY = ['Transactions', 'Revenue'];
  const lowX = [pc(lowS.count, s.count), pc(lowS.revenue, s.revenue)], highX = [pc(high.count, s.count), pc(high.revenue, s.revenue)];
  const neutral = css('--neutral'), h = .3;
  grow('priceTiers', [
    { name: 'Items under 300', type: 'bar', orientation: 'h', y: tierY, x: lowX, marker: { color: neutral, line: { color: surf, width: 2 } },
      text: lowX.map(v => v >= 8 ? fmt(v, 1) + '%' : ''), textposition: 'inside', insidetextanchor: 'middle', textfont: { color: text, size: 12 },
      hovertemplate: '<b>Items under 300</b><br>%{x:.1f}% of %{y}<extra></extra>' },
    { name: 'Items 300 or more', type: 'bar', orientation: 'h', y: tierY, x: highX, marker: { color: accent, line: { color: surf, width: 2 } },
      text: highX.map(v => v >= 8 ? fmt(v, 1) + '%' : ''), textposition: 'inside', insidetextanchor: 'middle', textfont: { color: '#fff', size: 13 },
      hovertemplate: '<b>Items 300 or more</b><br>%{x:.1f}% of %{y}<extra></extra>' },
  ], {
    barmode: 'stack', bargap: 1 - 2 * h, showlegend: true,
    legend: { orientation: 'h', x: 0, y: 1.18, font: { size: 12, color: muted }, traceorder: 'normal' },
    margin: { l: 92, r: 14, t: 34, b: 28 },
    xaxis: { range: [0, 100], ticksuffix: '%', showgrid: false, zeroline: false, tickfont: { size: 10 }, fixedrange: true },
    yaxis: { type: 'category', autorange: 'reversed', showgrid: false, tickfont: { size: 12, color: text }, fixedrange: true },
    shapes: [{ type: 'path', layer: 'below', path: `M ${lowX[0]} ${h} L 100 ${h} L 100 ${1 - h} L ${lowX[1]} ${1 - h} Z`, fillcolor: hexA(accent, .16), line: { width: 0 } },
      { type: 'line', layer: 'below', x0: lowX[0], x1: lowX[1], y0: h, y1: 1 - h, line: { color: hexA(accent, .7), width: 1.5, dash: 'dot' } }],
  }, 'x');

  $('customerInsight').innerHTML = '<span class="icon" aria-hidden="true">◉</span><div><b>Price, not people, drives revenue.</b><p> Items priced 300 or more are ' +
    fmt(high.count / s.count * 100, 1) + '% of transactions but ' + fmt(high.revenue / s.revenue * 100, 1) +
    '% of revenue. Differences between age groups and genders are small.</p>' +
    '<small>Statistical tests on all 1,000 transactions (customer_patterns.ipynb) found none of the age, gender or weekday differences significant (every p-value above 0.2), so treat these gaps as descriptive.</small></div>';
}

// Page code: reads the controls, asks the API, draws the answer.
(function () {
  'use strict';
  const L = window.Logic, $ = id => document.getElementById(id);
  const HOUR = 3600000, DAY = 24 * HOUR;
  const REGIONS = ['North Scotland', 'South Scotland', 'North West England', 'North East England', 'Yorkshire',
    'North Wales & Merseyside', 'South Wales', 'West Midlands', 'East Midlands', 'East England',
    'South West England', 'South England', 'London', 'South East England'];
  // Hours and kWh are editable starting points, not measurements.
  const JOBS = [
    { name: 'Washing machine', hours: 2, kwh: 1 },
    { name: 'Dishwasher', hours: 2, kwh: 1 },
    { name: 'Tumble dryer', hours: 2, kwh: 2 },
    { name: 'Electric car top-up', hours: 4, kwh: 28 },
    { name: 'Laptop charge', hours: 1.5, kwh: 0.1 },
    { name: '3D print', hours: 6, kwh: 0.6 },
  ];

  let slots = [], best = null, request = 0, fetchedAt = 0, focusSlot = 0;

  const fmt = opts => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...opts });
  const time = ms => L.london(ms).time;
  const weekday = ms => fmt({ weekday: 'long' }).format(ms);
  const dayWord = ms => {
    const d = L.london(ms).day;
    if (d === L.london(Date.now()).day) return 'today';
    if (d === L.london(Date.now() + DAY).day) return 'tomorrow';
    return weekday(ms);
  };
  const grams = g => (g >= 1000 ? `${(g / 1000).toFixed(1)} kg` : `${Math.round(g)} g`);
  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };

  // --- remembered choices ---
  const load = () => { try { return JSON.parse(localStorage.getItem('carbon-window')) || {}; } catch { return {}; } };
  const save = () => { try { localStorage.setItem('carbon-window', JSON.stringify({ region: regionId(), job: $('job').value, hours: $('hours').value, kwh: $('kwh').value, limit: $('limit').value })); } catch { /* private mode: nothing is remembered */ } };
  const regionId = () => Number($('region').value);

  function setUp() {
    $('region').append(...REGIONS.map((name, i) => new Option(name, i + 1)));
    $('job').append(...JOBS.map((j, i) => new Option(j.name, i)), new Option('Something else', 'other'));
    const s = load();
    const asked = Number(new URLSearchParams(location.search).get('region'));
    const valid = id => Number.isInteger(id) && id >= 1 && id <= 14;
    $('region').value = valid(asked) ? asked : valid(s.region) ? s.region : 5;
    $('job').value = s.job in JOBS || s.job === 'other' ? s.job : 0;
    $('hours').value = s.hours || JOBS[0].hours;
    $('kwh').value = s.kwh || JOBS[0].kwh;
    $('limit').value = ['12', '24', '48'].includes(s.limit) ? s.limit : '24';
  }

  // --- answer ---
  function showAnswer() {
    const hours = Number($('hours').value), kwh = Number($('kwh').value), limit = Number($('limit').value);
    if (!slots.length) return;
    const bad = !(hours >= 0.5 && hours <= 12) ? 'Hours must be between 0.5 and 12.'
      : !(kwh > 0 && kwh <= 100) ? 'Energy must be between 0 and 100 kWh.' : '';
    $('formNote').textContent = bad;
    if (bad) return;
    save();
    const n = Math.ceil(hours * 2);
    const nowWindow = L.windowAt(slots, 0, n);
    best = L.bestWindow(slots, n, slots[0].from + limit * HOUR);
    const name = REGIONS[regionId() - 1];
    if (!best || !nowWindow) {
      best = null;
      $('answer').textContent = `No ${hours}-hour window available for ${name}`;
      $('why').textContent = 'The forecast has a gap, or the job is longer than your limit. Try a later finish or a shorter job.';
    } else {
      const s = L.saving(nowWindow, best, kwh);
      const avg = Math.round(best.mean);
      if (best.start === 0) {
        $('answer').textContent = `${name}: start now`;
        $('why').textContent = `The next ${hours === 1 ? 'hour averages' : hours + ' hours average'} ${avg} gCO₂/kWh. No later start within ${limit} hours is forecast to be lower.`;
      } else {
        const crosses = L.london(best.from).day !== L.london(best.to).day;
        $('answer').textContent = `${name}: start ${dayWord(best.from)} at ${time(best.from)}`;
        $('why').textContent = `Until ${crosses ? dayWord(best.to) + ' ' : ''}${time(best.to)} the forecast averages ${avg} gCO₂/kWh, against ${Math.round(nowWindow.mean)} if you start now. For ${kwh} kWh that is ${grams(s.then)} of CO₂ instead of ${grams(s.now)}, or ${Math.round(s.percent)}% less.`;
      }
    }
    draw();
  }

  // --- chart ---
  function draw() {
    const svg = $('svg'), W = svg.clientWidth, H = 300;
    if (!W || !slots.length) return;
    const top = 30, bottom = 44, left = 34, plotH = H - top - bottom;
    const peak = Math.max(50, ...slots.map(s => s.value));
    const step = [25, 50, 100, 200].find(s => peak / s <= 4) || 400;
    const max = Math.ceil(peak / step) * step;
    const first = slots[0].from, count = Math.round((slots[slots.length - 1].to - first) / L.SLOT_MS);
    const bw = (W - left) / count, x = ms => left + ((ms - first) / L.SLOT_MS) * bw, y = v => top + plotH * (1 - v / max);
    const inBest = s => best && s.from >= best.from && s.to <= best.to;
    let out = '';
    for (let v = 0; v <= max; v += step) out += `<line x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="var(--grid)"/><text x="${left - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
    for (const s of slots) {
      const h = Math.max(1, y(0) - y(s.value)), w = Math.max(1, bw - (bw > 6 ? 2 : 1));
      out += `<rect x="${x(s.from)}" y="${y(0) - h}" width="${w}" height="${h}" rx="${Math.min(2, w / 2)}" fill="var(${inBest(s) ? '--best' : '--bar'})"/>`;
    }
    const every = W < 560 ? 12 : 6;
    for (const s of slots) {
      const t = time(s.from), h = Number(t.slice(0, 2)), px = x(s.from);
      if (t.endsWith(':00') && h % every === 0 && px < W - 34 && px > left) {
        out += `<text x="${px}" y="${H - 24}">${t}</text>`;
        if (h === 0) out += `<text x="${px}" y="${H - 6}" font-weight="700">${fmt({ weekday: 'short', day: 'numeric' }).format(s.from)}</text>`;
      }
    }
    if (best) {
      const mid = Math.min(W - 50, Math.max(left + 50, (x(best.from) + x(best.to)) / 2));
      out += `<text x="${mid}" y="16" text-anchor="middle" font-weight="700">Best window</text><path d="M${x(best.from)} 22H${x(best.to) - 1}" stroke="var(--best)" stroke-width="4"/>`;
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.innerHTML = out + '<path id="cursor" stroke="var(--ink)" stroke-dasharray="3 3"/>';
    svg.geometry = { left, bw, first, x, top, H, bottom, W };
  }

  function point(i) {
    const g = $('svg').geometry;
    if (!g || !slots[i]) return;
    focusSlot = i;
    const s = slots[i], px = g.x(s.from) + g.bw / 2;
    $('cursor').setAttribute('d', `M${px} ${g.top}V${g.H - g.bottom}`);
    const tip = $('tip');
    tip.replaceChildren(el('strong', `${Math.round(s.value)} gCO₂/kWh`), el('br'), document.createTextNode(`${fmt({ weekday: 'short' }).format(s.from)} ${time(s.from)}–${time(s.to)}`), el('br'), document.createTextNode(s.index || ''));
    tip.hidden = false;
    tip.style.left = `${px + 184 > g.W ? Math.max(0, px - 184) : px + 12}px`;
  }
  function unpoint() { $('tip').hidden = true; $('cursor')?.removeAttribute('d'); }

  function fillTable() {
    $('rows').replaceChildren(...slots.map(s => {
      const tr = el('tr');
      tr.append(el('td', `${fmt({ weekday: 'short', day: 'numeric' }).format(s.from)}, ${time(s.from)}`), el('td', Math.round(s.value)), el('td', s.index || ''));
      return tr;
    }));
  }

  function bar(tag, name, value, share) {
    const r = el(tag, null, 'row'), i = el('i');
    i.style.setProperty('--w', `${Math.max(0, Math.min(100, share))}%`);
    r.append(el('span', name), i, el('b', value));
    return r;
  }

  function showMix() {
    $('mixTitle').textContent = `What is powering ${REGIONS[regionId() - 1]} now`;
    const mix = slots[0].mix.filter(m => Number.isFinite(m.perc) && m.perc > 0).sort((a, b) => b.perc - a.perc);
    $('mix').replaceChildren(...(mix.length
      ? mix.map(m => bar('div', m.fuel[0].toUpperCase() + m.fuel.slice(1), `${m.perc.toFixed(m.perc < 10 ? 1 : 0)}%`, m.perc))
      : [el('p', 'The API gave no generation mix for this half hour.')]));
  }

  // --- loading ---
  async function loadRegion() {
    const mine = ++request, id = regionId(), now = Date.now();
    $('problem').hidden = true;
    $('fresh').textContent = 'Fetching the live forecast…';
    try {
      const got = L.upcoming(L.toSlots(L.firstRegion(await window.Api.forecast(id, now)).data), now);
      if (mine !== request) return; // the visitor has already moved to another region
      if (!got.length) throw new Error('The data service returned no forecast');
      slots = got; fetchedAt = now;
      $('chartBox').hidden = false;
      unpoint(); showAnswer(); fillTable(); showMix(); markRegion();
      $('fresh').textContent = `Live from NESO. Fetched ${dayWord(now)} at ${time(now)} UK time, forecast runs to ${dayWord(slots[slots.length - 1].to)} ${time(slots[slots.length - 1].to)}. It refreshes every half hour.`;
      try { const u = new URL(location.href); u.searchParams.set('region', id); history.replaceState(null, '', u); } catch { /* opened as a local file */ }
    } catch (e) {
      if (mine !== request) return;
      // Never leave old or invented numbers on screen looking live.
      slots = []; best = null;
      $('chartBox').hidden = true;
      $('answer').textContent = 'No live forecast right now';
      $('why').textContent = '';
      $('fresh').textContent = '';
      $('mix').replaceChildren(el('p', 'Not available without the live forecast.'));
      $('problem').textContent = `Could not load data from the Carbon Intensity API (${e.name === 'AbortError' ? 'it took too long' : e.message}). It will try again in one minute.`;
      $('problem').hidden = false;
    }
    schedule();
  }

  let timer;
  function schedule() {
    clearTimeout(timer);
    const now = Date.now();
    const wait = slots.length ? Math.max(60000, slots[0].to - now + 60000) : 60000;
    timer = setTimeout(refresh, wait);
  }
  function refresh() { loadRegion(); loadRegions(); }

  function markRegion() {
    for (const b of $('regions').querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.id) === regionId()));
  }

  async function loadRegions() {
    try {
      const json = await window.Api.allRegions();
      const list = json.data[0].regions
        .filter(r => r.regionid >= 1 && r.regionid <= 14 && Number.isFinite(r.intensity.forecast))
        .sort((a, b) => a.intensity.forecast - b.intensity.forecast);
      const peak = Math.max(1, ...list.map(r => r.intensity.forecast));
      $('regions').replaceChildren(...list.map(r => {
        const b = bar('button', REGIONS[r.regionid - 1], r.intensity.forecast, (100 * r.intensity.forecast) / peak);
        b.type = 'button'; b.dataset.id = r.regionid;
        b.addEventListener('click', () => { $('region').value = r.regionid; loadRegion(); scrollTo({ top: 0 }); });
        return b;
      }));
      markRegion();
    } catch { $('regions').replaceChildren(el('p', 'Could not load the other regions.')); }
  }

  async function loadCheck() {
    const box = $('check');
    try {
      const now = Date.now();
      const { data } = await window.Api.national(now - 13 * DAY, now);
      const a = L.accuracy(data), b = L.backtest(data, 4);
      if (!a || !b) throw new Error('not enough data');
      const facts = el('div', null, 'facts');
      const fact = (big, small) => { const d = el('div'); d.append(el('strong', big), document.createTextNode(small)); return d; };
      facts.append(
        fact(`${Math.round(a.mae)} g`, `per kWh, average gap between forecast and estimated actual, over ${a.n} half hours`),
        fact(`${Math.round(b.picked)} g`, `per kWh, estimated actual, in the two-hour windows this method picks (${b.days} complete days)`),
        fact(`${Math.round(b.sixPm)} g`, 'per kWh, estimated actual, if you had started at 18:00 on those days'),
        fact(`${Math.round(b.ideal)} g`, 'per kWh in the best windows possible with hindsight'));
      box.replaceChildren(facts, el('p', 'Figures cover the last 13 days, wherever the API has both values. The window test uses only complete days. All of it uses national figures, because the API publishes no actual values per region. The archived forecast may be a late update made close to the time, so expect a forecast for tomorrow or later to be less accurate than this.'));
    } catch { box.replaceChildren(el('p', 'Could not load past figures, so there is no accuracy check to show.')); }
  }

  // --- events ---
  setUp();
  $('region').addEventListener('change', () => { save(); loadRegion(); });
  $('job').addEventListener('change', () => { const j = JOBS[$('job').value]; if (j) { $('hours').value = j.hours; $('kwh').value = j.kwh; } showAnswer(); });
  for (const id of ['hours', 'kwh']) $(id).addEventListener('change', () => { $('job').value = 'other'; showAnswer(); });
  $('limit').addEventListener('change', showAnswer);
  $('controls').addEventListener('submit', async e => {
    e.preventDefault();
    if (!$('postcode').value.trim()) return;
    const code = L.outwardCode($('postcode').value);
    if (!code) { $('formNote').textContent = 'That does not look like a UK postcode. Try the first half, such as S10.'; return; }
    if (code.startsWith('BT')) { $('formNote').textContent = 'Northern Ireland runs on a separate grid that this data does not cover.'; return; }
    $('formNote').textContent = `Looking up ${code}…`;
    try {
      const id = L.firstRegion(await window.Api.regionForPostcode(code)).regionid;
      if (!REGIONS[id - 1]) throw new Error();
      $('region').value = id;
      $('formNote').textContent = `${code} is in ${REGIONS[id - 1]}.`;
      const note = $('formNote').textContent;
      await loadRegion();
      if (slots.length) $('formNote').textContent = note;
    } catch { $('formNote').textContent = `Could not find a region for ${code}. Choose one from the list instead.`; }
  });
  $('chart').addEventListener('pointermove', e => {
    const g = $('svg').geometry; if (!g) return;
    const ms = g.first + ((e.clientX - $('svg').getBoundingClientRect().left - g.left) / g.bw) * L.SLOT_MS;
    const i = slots.findIndex(s => ms >= s.from && ms < s.to);
    if (i >= 0) point(i);
  });
  $('chart').addEventListener('pointerleave', unpoint);
  $('chart').addEventListener('blur', unpoint);
  $('chart').addEventListener('focus', () => point(Math.min(focusSlot, slots.length - 1)));
  $('chart').addEventListener('keydown', e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); point(Math.max(0, Math.min(slots.length - 1, focusSlot + d))); }
  });
  const resize = new ResizeObserver(() => { unpoint(); draw(); });
  resize.observe($('svg'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - fetchedAt > L.SLOT_MS) refresh(); });

  refresh();
  loadCheck();
})();

// Pure calculations: no network, no page. Works in the browser (window.Logic)
// and in Node (require), so the tests run exactly the code the site runs.
(function (root) {
  'use strict';
  const SLOT_MS = 30 * 60 * 1000;

  // The API documents `data` as a list of regions, but some regional endpoints
  // return a single region object. Accept both and return one region.
  function firstRegion(json) {
    const d = json && json.data;
    const region = Array.isArray(d) ? d[0] : d;
    if (!region || !Array.isArray(region.data)) throw new Error('Unexpected reply from the data service');
    return region;
  }

  // Raw API periods -> { from, to, value, index, mix }, sorted, with unusable rows dropped.
  // Zero is a real value (a region can run on wind alone), so only non-numbers are dropped.
  function toSlots(rows, field = 'forecast') {
    return rows
      .map(r => ({
        from: Date.parse(r.from),
        to: Date.parse(r.to),
        value: r.intensity ? r.intensity[field] : null,
        index: r.intensity ? r.intensity.index : null,
        mix: r.generationmix || [],
      }))
      .filter(s => Number.isFinite(s.from) && Number.isFinite(s.to) && Number.isFinite(s.value))
      .sort((a, b) => a.from - b.from);
  }

  // Keep the half hour we are in now and everything after it.
  const upcoming = (slots, now) => slots.filter(s => s.to > now);

  const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length;

  // Average of `n` consecutive slots starting at position i, or null when the
  // run is too short or has a gap in it.
  function windowAt(slots, i, n) {
    const run = slots.slice(i, i + n);
    if (run.length < n) return null;
    for (let k = 1; k < n; k++) if (run[k].from - run[k - 1].from !== SLOT_MS) return null;
    return { start: i, from: run[0].from, to: run[n - 1].to, mean: mean(run.map(s => s.value)) };
  }

  // Try every possible start time and keep the lowest average. On a tie the
  // earliest wins, because there is no reason to wait longer for the same result.
  function bestWindow(slots, n, latestEnd = Infinity) {
    let best = null;
    for (let i = 0; i < slots.length; i++) {
      const w = windowAt(slots, i, n);
      if (w && w.to <= latestEnd && (!best || w.mean < best.mean)) best = w;
    }
    return best;
  }

  // Grams of CO2 for `kwh` used evenly across each window.
  function saving(startNow, best, kwh) {
    const now = startNow.mean * kwh, then = best.mean * kwh;
    return { now, then, grams: now - then, percent: now > 0 ? (100 * (now - then)) / now : 0 };
  }

  // "s10 2tn" -> "S10". Returns null when it is not a postcode.
  // Only this first half is ever sent to the API.
  function outwardCode(text) {
    const s = String(text).toUpperCase().replace(/\s+/g, '');
    const out = '[A-Z]{1,2}\\d[A-Z\\d]?';
    if (new RegExp(`^${out}$`).test(s)) return s;
    const full = s.match(new RegExp(`^(${out})\\d[A-Z]{2}$`));
    return full ? full[1] : null;
  }

  // Forecast against measured, for the national figures (the API has no
  // measured value per region).
  function accuracy(rows) {
    const errors = rows
      .map(r => r.intensity || {})
      .filter(i => Number.isFinite(i.forecast) && Number.isFinite(i.actual))
      .map(i => i.forecast - i.actual);
    if (!errors.length) return null;
    return { n: errors.length, mae: mean(errors.map(Math.abs)), bias: mean(errors) };
  }

  const londonParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  function london(ms) {
    const p = Object.fromEntries(londonParts.formatToParts(ms).map(x => [x.type, x.value]));
    return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  }

  // Replay whole past days: choose the window from the forecast, then score that
  // choice with the measured values. Compared with starting at 18:00 and with
  // the best window anyone could have picked knowing the measured values.
  function backtest(rows, n) {
    const days = new Map();
    for (const r of rows) {
      const i = r.intensity || {};
      if (!Number.isFinite(i.forecast) || !Number.isFinite(i.actual)) continue;
      const from = Date.parse(r.from), { day, time } = london(from);
      if (!days.has(day)) days.set(day, []);
      days.get(day).push({ from, to: Date.parse(r.to), time, forecast: i.forecast, actual: i.actual });
    }
    const as = (slots, key) => slots.map(s => ({ ...s, value: s[key] }));
    const results = [];
    for (const [day, slots] of days) {
      if (slots.length < 46) continue; // 46 slots on the spring clock change; fewer means a part day
      slots.sort((a, b) => a.from - b.from);
      const actual = as(slots, 'actual');
      const pick = bestWindow(as(slots, 'forecast'), n);
      const six = windowAt(actual, slots.findIndex(s => s.time === '18:00'), n);
      const ideal = bestWindow(actual, n);
      const picked = pick && windowAt(actual, pick.start, n);
      if (picked && six && ideal) results.push({ day, picked: picked.mean, sixPm: six.mean, ideal: ideal.mean });
    }
    if (!results.length) return null;
    const avg = k => mean(results.map(r => r[k]));
    return { days: results.length, picked: avg('picked'), sixPm: avg('sixPm'), ideal: avg('ideal') };
  }

  const Logic = { SLOT_MS, firstRegion, toSlots, upcoming, windowAt, bestWindow, saving, outwardCode, accuracy, backtest, london };
  if (typeof module !== 'undefined' && module.exports) module.exports = Logic;
  else root.Logic = Logic;
})(this);

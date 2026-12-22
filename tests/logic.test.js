// Run with: node --test
// Every number here is made up so the right answer can be worked out by hand.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/logic.js');

const T0 = Date.parse('2026-01-10T00:00Z');
const make = (values, start = T0) => values.map((value, i) => ({ from: start + i * L.SLOT_MS, to: start + (i + 1) * L.SLOT_MS, value }));
const row = (ms, forecast, actual) => ({ from: new Date(ms).toISOString(), to: new Date(ms + L.SLOT_MS).toISOString(), intensity: { forecast, actual } });

test('finds the lowest average, not the lowest single half hour', () => {
  // 10 is the lowest slot, but the pair 40+40 beats 200+10 and 10+200.
  const w = L.bestWindow(make([100, 200, 10, 200, 40, 40]), 2);
  assert.equal(w.start, 4);
  assert.equal(w.mean, 40);
});

test('earliest window wins a tie', () => assert.equal(L.bestWindow(make([50, 20, 50, 20]), 1).start, 1));

test('respects the finish limit', () => {
  const s = make([90, 80, 10]);
  assert.equal(L.bestWindow(s, 1, s[1].to).start, 1);
  assert.equal(L.bestWindow(s, 4), null);
});

test('never joins slots across a gap', () => {
  const s = make([200, 10, 10, 200, 60, 60]);
  s.splice(2, 1); // remove one of the cheap slots
  assert.equal(L.bestWindow(s, 2).mean, 60);
});

test('zero is kept as real data and missing values are dropped', () => {
  const rows = [row(T0, 0), row(T0 + L.SLOT_MS, null), { from: 'x', to: 'y' }];
  assert.deepEqual(L.toSlots(rows).map(s => s.value), [0]);
});

test('keeps the half hour we are in', () => {
  const s = make([1, 2, 3]);
  assert.deepEqual(L.upcoming(s, s[1].from + 60000).map(x => x.value), [2, 3]);
});

test('saving by hand: 2 kWh at 200 then 50 g/kWh', () => {
  assert.deepEqual(L.saving({ mean: 200 }, { mean: 50 }, 2), { now: 400, then: 100, grams: 300, percent: 75 });
  assert.equal(L.saving({ mean: 0 }, { mean: 0 }, 2).percent, 0);
});

test('postcodes are cut to the first half', () => {
  for (const [input, want] of [['S10 2TN', 'S10'], ['s102tn', 'S10'], ['SW1A 1AA', 'SW1A'], ['S1', 'S1'], ['M1 1AE', 'M1'], ['hello', null], ['', null]]) assert.equal(L.outwardCode(input), want, input);
});

test('accepts a region as a list or as one object', () => {
  const region = { regionid: 5, data: [] };
  assert.equal(L.firstRegion({ data: [region] }), region);
  assert.equal(L.firstRegion({ data: region }), region);
  assert.throws(() => L.firstRegion({ error: {} }));
});

test('UK time follows the clock change', () => {
  assert.equal(L.london(Date.parse('2026-01-10T18:00Z')).time, '18:00');
  assert.equal(L.london(Date.parse('2026-07-10T17:00Z')).time, '18:00');
  assert.equal(L.london(Date.parse('2026-07-10T23:00Z')).day, '2026-07-11');
});

test('accuracy: errors +10 and -30 give mean size 20 and bias -10', () => {
  assert.deepEqual(L.accuracy([row(T0, 110, 100), row(T0, 70, 100), row(T0, 70, null)]), { n: 2, mae: 20, bias: -10 });
});

test('backtest scores the forecast pick with actual values and skips part days', () => {
  // Forecast says slots 4-7 are cheapest, but in reality they were 60 and slots 10-13 were 50.
  const day = Array.from({ length: 48 }, (_, i) => {
    const forecast = i >= 4 && i < 8 ? 40 : 100;
    const actual = i >= 4 && i < 8 ? 60 : i >= 10 && i < 14 ? 50 : i >= 36 && i < 40 ? 200 : 100;
    return row(T0 + i * L.SLOT_MS, forecast, actual);
  });
  const partDay = [row(T0 + 48 * L.SLOT_MS, 1, 1)];
  assert.deepEqual(L.backtest([...day, ...partDay], 4), { days: 1, picked: 60, sixPm: 200, ideal: 50 });
});

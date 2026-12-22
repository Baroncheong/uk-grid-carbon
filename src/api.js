// Everything that talks to the NESO Carbon Intensity API. No key is needed.
(function (root) {
  'use strict';
  const BASE = 'https://api.carbonintensity.org.uk';
  const stamp = ms => new Date(ms).toISOString().slice(0, 16) + 'Z';

  async function get(path) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 20000);
    try {
      const res = await fetch(BASE + path, { headers: { Accept: 'application/json' }, signal: stop.signal });
      if (!res.ok) throw new Error(`The data service answered with error ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  root.Api = {
    forecast: (regionId, now) => get(`/regional/intensity/${stamp(now)}/fw48h/regionid/${regionId}`),
    allRegions: () => get('/regional'),
    regionForPostcode: outward => get(`/regional/postcode/${encodeURIComponent(outward)}`),
    national: (from, to) => get(`/intensity/${stamp(from)}/${stamp(to)}`),
  };
})(this);

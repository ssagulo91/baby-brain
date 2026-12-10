/* Ricerca dei luoghi: OpenStreetMap (sempre) + Google Places (se c'è una chiave). */
(function (root) {
  /* Server pubblici di OpenStreetMap, provati a turno. Il principale è più affidabile, gli altri fanno da riserva. */
  const OVERPASS = [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.private.coffee/api/interpreter'
  ];
  const RETRY_WAIT = [0, 2000, 5000, 9000];   // attese prima di ogni tentativo
  const OSM_TIMEOUT = 50000;                   // per tentativo
  const OSM_BUDGET = 100000;                   // tempo massimo complessivo
  const CACHE_KEY = 'bb.osmcache', CACHE_TTL = 12 * 3600e3, CACHE_MAX = 4;
  const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
  const GOOGLE = 'https://places.googleapis.com/v1/places:searchNearby';

  const GOOGLE_TYPES = {
    food: ['restaurant', 'pizza_restaurant', 'fast_food_restaurant'],
    bar: ['cafe', 'coffee_shop', 'bar', 'ice_cream_shop'],
    play: ['playground', 'amusement_park', 'amusement_center']
  };
  const GOOGLE_FIELDS = [
    'places.id', 'places.displayName', 'places.location', 'places.shortFormattedAddress',
    'places.primaryTypeDisplayName', 'places.currentOpeningHours.openNow',
    'places.regularOpeningHours.weekdayDescriptions', 'places.regularOpeningHours.periods', 'places.rating', 'places.userRatingCount',
    'places.googleMapsUri', 'places.goodForChildren', 'places.restroom', 'places.menuForChildren'
  ].join(',');

  function distance(a, b) {
    const R = 6371000, r = x => x * Math.PI / 180;
    const dLat = r(b.lat - a.lat), dLon = r(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /* Ricerca a riquadro (bbox): molto più leggera per i server del raggio circolare.
     I posti fuori dal cerchio vengono scartati dopo, in base alla distanza. */
  function bbox(c, radius) {
    const dLat = radius / 111320, dLon = radius / (111320 * Math.cos(c.lat * Math.PI / 180));
    return [c.lat - dLat, c.lon - dLon, c.lat + dLat, c.lon + dLon].map(x => x.toFixed(5)).join(',');
  }
  function overpassQuery(c, radius, cats) {
    const q = [];
    const am = [];
    if (cats.includes('food')) am.push('restaurant', 'fast_food');
    if (cats.includes('bar')) am.push('cafe', 'bar', 'ice_cream', 'pub');
    if (am.length) q.push(`nwr["amenity"~"^(${am.join('|')})$"];`);
    if (cats.includes('bar')) q.push('nwr["amenity"="toilets"]["changing_table"="yes"];');
    if (cats.includes('play')) {
      q.push('nwr["leisure"~"^(playground|trampoline_park|indoor_play)$"];');
      q.push('nwr["tourism"="theme_park"];');
      q.push('nwr["attraction"~"^(carousel|amusement_ride)$"];');
    }
    return `[out:json][timeout:45][bbox:${bbox(c, radius)}];(${q.join('')});out center tags;`;
  }

  function osmKind(t) {
    const a = t.amenity;
    if (a === 'restaurant') return /pizza/.test(t.cuisine || '') ? ['food', 'Pizzeria'] : ['food', 'Ristorante'];
    if (a === 'fast_food') return ['food', 'Fast food'];
    if (a === 'cafe') return ['bar', 'Caffetteria'];
    if (a === 'bar' || a === 'pub') return ['bar', 'Bar'];
    if (a === 'ice_cream') return ['bar', 'Gelateria'];
    if (a === 'toilets') return ['bar', 'Bagno pubblico'];
    const l = t.leisure;
    if (l === 'playground') return ['play', 'Parco giochi'];
    if (l === 'trampoline_park') return ['play', 'Tappeti elastici'];
    if (l === 'indoor_play') return ['play', 'Area giochi al coperto'];
    if (t.tourism === 'theme_park') return ['play', 'Parco divertimenti'];
    if (t.attraction === 'carousel' || t.attraction === 'amusement_ride') return ['play', 'Giostra'];
    return null;
  }

  const yn = v => v === 'yes' ? true : v === 'no' ? false : null;

  function fromOsm(el, now) {
    const t = el.tags || {};
    if (/^(private|no)$/.test(t.access || '')) return null;
    const k = osmKind(t);
    if (!k) return null;
    const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
    if (lat == null || lon == null) return null;
    const street = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(' ');
    return {
      id: `osm:${el.type}/${el.id}`, src: 'osm', cat: k[0], kind: k[1],
      name: t.name || k[1], unnamed: !t.name,
      lat, lon, addr: [street, t['addr:city']].filter(Boolean).join(', '),
      oh: t.opening_hours || null, open: null, today: null,
      changing: yn(t.changing_table) ?? yn(t.diaper),
      kids: { highchair: yn(t.highchair), kidsArea: yn(t.kids_area), menu: null, good: null, restroom: yn(t.toilets) },
      phone: t.phone || t['contact:phone'] || null,
      web: t.website || t['contact:website'] || null,
      rating: null, gmaps: null,
      osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`
    };
  }

  function fromGoogle(p, cat, now) {
    return {
      id: `g:${p.id}`, src: 'google', cat, kind: p.primaryTypeDisplayName?.text || '',
      name: p.displayName?.text || 'Senza nome', unnamed: false,
      lat: p.location.latitude, lon: p.location.longitude, addr: p.shortFormattedAddress || '',
      gOpenNow: p.currentOpeningHours?.openNow ?? null,
      gPeriods: p.regularOpeningHours?.periods || null,
      gDesc: p.regularOpeningHours?.weekdayDescriptions || null,
      open: null, today: null,
      changing: null,
      kids: { highchair: null, kidsArea: null, menu: p.menuForChildren ?? null, good: p.goodForChildren ?? null, restroom: p.restroom ?? null },
      phone: null, web: null,
      rating: p.rating ? { v: p.rating, n: p.userRatingCount || 0 } : null,
      gmaps: p.googleMapsUri || null, osmUrl: null
    };
  }

  const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\b(ristorante|pizzeria|bar|caffe|trattoria|osteria|gelateria|il|la|lo|da|di|del|della|the)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();

  function samePlace(a, b) {
    if (a.cat !== b.cat || distance(a, b) > 80) return false;
    if (b.unnamed) return a.cat === 'play' && distance(a, b) < 40;
    const x = norm(a.name), y = norm(b.name);
    if (!x || !y) return false;
    return x === y || x.includes(y) || y.includes(x) || x.split(' ').some(w => w.length > 3 && y.split(' ').includes(w));
  }

  /* Google ha la precedenza (dati di orario e recensioni), OSM aggiunge fasciatoio e seggiolone. */
  function merge(google, osm) {
    const out = google.slice();
    for (const o of osm) {
      const g = out.find(p => p.src === 'google' && !p.osmId && samePlace(p, o));
      if (!g) { out.push(o); continue; }
      g.osmId = o.id; g.osmUrl = o.osmUrl;
      g.changing = o.changing;
      g.kids.highchair = o.kids.highchair; g.kids.kidsArea = o.kids.kidsArea;
      g.oh = o.oh;
      g.phone = o.phone; g.web = o.web;
    }
    return out;
  }

  /* Google: aperto in un dato momento secondo gli orari settimanali (periods, giorno 0 = domenica). */
  function googleOpenAt(periods, when) {
    if (!periods || !periods.length) return null;
    const W = 7 * 1440;
    const t = when.getDay() * 1440 + when.getHours() * 60 + when.getMinutes();
    for (const pr of periods) {
      if (!pr.close) return true; // aperto sempre
      const a = pr.open.day * 1440 + (pr.open.hour || 0) * 60 + (pr.open.minute || 0);
      let b = pr.close.day * 1440 + (pr.close.hour || 0) * 60 + (pr.close.minute || 0);
      if (b <= a) b += W;
      if ((t >= a && t < b) || (t + W >= a && t + W < b)) return true;
    }
    return false;
  }

  /* Ricalcola aperto/chiuso e orari del giorno per il momento scelto. isNow: usa lo stato "aperto adesso" di Google (include chiusure straordinarie). */
  function applyTime(places, when, isNow) {
    for (const p of places) {
      let open = null, today = null;
      if (p.src === 'google') {
        open = isNow && p.gOpenNow != null ? p.gOpenNow : googleOpenAt(p.gPeriods, when);
        const d = p.gDesc && p.gDesc[(when.getDay() + 6) % 7];
        today = d ? d.replace(/^[^:]+:\s*/, '') : null;
      }
      if (open == null && p.oh) {
        const h = root.Hours.status(p.oh, when);
        open = h.open; today = today || h.today || p.oh;
      }
      p.open = open; p.today = today;
    }
    return places;
  }

  async function fetchJson(url, opts, ms = 30000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const r = await fetch(url, { ...opts, signal: ctrl.signal });
      if (!r.ok) {
        let msg = '';
        try { msg = (await r.json())?.error?.message || ''; } catch (e) { /* risposta non JSON */ }
        const err = new Error(msg || `HTTP ${r.status}`); err.status = r.status; throw err;
      }
      return await r.json();
    } finally { clearTimeout(t); }
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* Un tentativo su un server: errore "ripetibile" se il server è occupato o risponde con qualcosa che non è JSON. */
  async function overpassOnce(url, body, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    let r, text;
    try {
      r = await fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ctrl.signal });
      text = await r.text();
    } catch (e) {
      const err = new Error(e.name === 'AbortError' ? 'il server non ha risposto in tempo' : 'connessione non riuscita');
      err.retry = true; throw err;
    } finally { clearTimeout(timer); }
    let j = null;
    try { j = JSON.parse(text); } catch (e) { /* pagina d'errore HTML/XML o testo */ }
    if (!r.ok || !j) {
      const err = new Error(r.status === 429 || r.status >= 500 ? `server occupato (${r.status})` : `risposta non valida (${r.status})`);
      err.retry = r.status !== 400; throw err;
    }
    if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark) && !(j.elements || []).length) {
      const err = new Error('il server ha interrotto la ricerca'); err.retry = true; throw err;
    }
    return j.elements || [];
  }

  /* Memoria delle ultime ricerche: stessa zona e stesso raggio non pesano di nuovo sui server. */
  const cacheId = (c, radius, cats) => `${c.lat.toFixed(3)},${c.lon.toFixed(3)},${radius},${cats.slice().sort().join('')}`;
  function cacheRead() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || []; } catch (e) { return []; } }
  function cacheGet(id) { return cacheRead().find(x => x.id === id) || null; }
  function cachePut(id, els) {
    const slim = els.map(e => ({ type: e.type, id: e.id, lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, tags: e.tags }));
    let list = [{ id, t: Date.now(), els: slim }, ...cacheRead().filter(x => x.id !== id)].slice(0, CACHE_MAX);
    while (list.length) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(list)); return; } catch (e) { list = list.slice(0, -1); }
    }
  }

  async function searchOsm(center, radius, cats, now, onStatus = () => {}) {
    const id = cacheId(center, radius, cats);
    const cached = cacheGet(id);
    if (cached && Date.now() - cached.t < CACHE_TTL) {
      return { places: cached.els.map(e => fromOsm(e, now)).filter(Boolean), note: null };
    }
    const body = 'data=' + encodeURIComponent(overpassQuery(center, radius, cats));
    const start = Date.now();
    let last;
    for (let i = 0; i < OVERPASS.length; i++) {
      if (RETRY_WAIT[i]) {
        if (Date.now() - start + RETRY_WAIT[i] > OSM_BUDGET) break;
        onStatus(`OpenStreetMap è molto richiesto in questo momento. Riprovo (tentativo ${i + 1} di ${OVERPASS.length})…`);
        await sleep(RETRY_WAIT[i]);
      }
      const left = OSM_BUDGET - (Date.now() - start);
      if (left < 5000) break;
      try {
        const els = await overpassOnce(OVERPASS[i], body, Math.min(OSM_TIMEOUT, left));
        cachePut(id, els);
        return { places: els.map(e => fromOsm(e, now)).filter(Boolean), note: null };
      } catch (e) {
        last = e;
        if (!e.retry) break;
      }
    }
    if (cached) {
      const h = Math.round((Date.now() - cached.t) / 3600e3);
      return { places: cached.els.map(e => fromOsm(e, now)).filter(Boolean), note: `OpenStreetMap non risponde: mostro i risultati salvati ${h < 24 ? h + ' ore' : Math.round(h / 24) + ' giorni'} fa.` };
    }
    throw last || new Error('nessun server disponibile');
  }

  async function searchGoogle(key, center, radius, cats, now) {
    const calls = cats.map(cat => fetchJson(GOOGLE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': GOOGLE_FIELDS },
      body: JSON.stringify({
        includedTypes: GOOGLE_TYPES[cat], maxResultCount: 20, languageCode: 'it', regionCode: 'IT',
        locationRestriction: { circle: { center: { latitude: center.lat, longitude: center.lon }, radius: Math.min(radius, 50000) } }
      })
    }).then(j => (j.places || []).map(p => fromGoogle(p, cat, now))));
    const res = await Promise.all(calls);
    const seen = new Set();
    return res.flat().filter(p => !seen.has(p.id) && seen.add(p.id));
  }

  async function geocode(q) {
    const url = `${NOMINATIM}?format=jsonv2&countrycodes=it&limit=5&accept-language=it&q=${encodeURIComponent(q)}`;
    const j = await fetchJson(url, {}, 15000);
    return j.map(r => ({ lat: +r.lat, lon: +r.lon, label: r.display_name }));
  }

  /* Cerca e unisce. Restituisce { places, warnings } */
  async function search({ center, radius, cats, googleKey, now = new Date(), when = null, onStatus }) {
    const warnings = [];
    let osmError = null, osmNote = null;
    const [osm, google] = await Promise.all([
      searchOsm(center, radius, cats, now, onStatus)
        .then(r => { osmNote = r.note; return r.places; })
        .catch(e => { osmError = e; return []; }),
      googleKey ? searchGoogle(googleKey, center, radius, cats, now).catch(e => { warnings.push('Google Places: ' + e.message); return []; }) : Promise.resolve([])
    ]);
    /* Se OpenStreetMap fallisce ma Google ha trovato posti, niente avviso: solo una nota discreta (info).
       L'avviso resta quando non c'è alcun risultato da mostrare. */
    let info = null;
    if (osmError) {
      if (google.length) info = 'Risultati solo da Google: OpenStreetMap non risponde, quindi fasciatoio e seggiolone non sono indicati.';
      else warnings.push(`I server gratuiti di OpenStreetMap sono sovraccarichi (${osmError.message}). Riprova tra qualche minuto${googleKey ? '' : ', oppure aggiungi una chiave Google nelle impostazioni per avere una seconda fonte'}.`);
    } else if (osmNote) {
      if (google.length) info = osmNote; else warnings.push(osmNote);
    }
    const places = applyTime(merge(google, osm), when || now, !when)
      .map(p => ({ ...p, dist: distance(center, p) }))
      .filter(p => p.dist <= radius * 1.05)
      .sort((a, b) => a.dist - b.dist);
    return { places, warnings, info };
  }

  /* Meteo delle prossime 6 ore (Open-Meteo, gratuito e senza chiave). Restituisce { tMin, tMax, rain } o null. */
  async function weather(c, now = new Date()) {
    const days = Math.ceil((now - new Date()) / 864e5) + 2;
    if (days > 16) return null; // oltre l'orizzonte delle previsioni
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${c.lat.toFixed(4)}&longitude=${c.lon.toFixed(4)}` +
      `&hourly=temperature_2m,precipitation_probability&forecast_days=${Math.max(2, days)}&timezone=auto`;
    const j = await fetchJson(url, {}, 12000);
    const pad = n => String(n).padStart(2, '0');
    const key = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:00`;
    const start = j.hourly.time.indexOf(key);
    if (start < 0) return null;
    const t = j.hourly.temperature_2m.slice(start, start + 6).filter(v => v != null);
    const r = j.hourly.precipitation_probability.slice(start, start + 6).filter(v => v != null);
    if (!t.length) return null;
    return { tMin: Math.round(Math.min(...t)), tMax: Math.round(Math.max(...t)), rain: r.length ? Math.max(...r) : 0 };
  }

  root.Data = { search, geocode, weather, applyTime, googleOpenAt, merge, samePlace, fromOsm, fromGoogle, overpassQuery, distance };
  if (typeof module !== 'undefined') module.exports = root.Data;
})(typeof window !== 'undefined' ? window : globalThis);

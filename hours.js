/* Parser semplificato del tag OSM opening_hours.
   Copre i formati più comuni (giorni, fasce orarie, off, 24/7, oltre mezzanotte).
   Se incontra qualcosa che non capisce restituisce null: meglio "orari non chiari" che un dato sbagliato. */
(function (root) {
  const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const DAY_RE = '(?:Mo|Tu|We|Th|Fr|Sa|Su)';
  const SEL_RE = new RegExp('^(' + DAY_RE + '(?:-' + DAY_RE + ')?(?:,\\s*(?:' + DAY_RE + '(?:-' + DAY_RE + ')?|PH|SH))*)\\s*(.*)$');

  function toMin(t) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
    if (!m) return null;
    const h = +m[1], mi = +m[2];
    if (h > 48 || mi > 59) return null;
    return h * 60 + mi;
  }

  function parseDays(sel) {
    const out = new Set();
    for (const part of sel.split(',')) {
      const p = part.trim();
      if (p === 'PH' || p === 'SH') continue;
      const [a, b] = p.split('-');
      const i = DAYS.indexOf(a);
      if (i < 0) return null;
      if (!b) { out.add(i); continue; }
      const j = DAYS.indexOf(b);
      if (j < 0) return null;
      for (let k = i; ; k = (k + 1) % 7) { out.add(k); if (k === j) break; }
    }
    return out;
  }

  function parseTimes(s) {
    s = s.trim().replace(/"[^"]*"/g, '').trim();
    if (s === '' ) return null;
    if (/^(off|closed)$/i.test(s)) return [];
    const ranges = [];
    for (const r of s.split(',')) {
      const m = /^\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\+?\s*$/.exec(r);
      if (!m) return null;
      let a = toMin(m[1]), b = toMin(m[2]);
      if (a == null || b == null) return null;
      if (b <= a) b += 1440; // chiude dopo mezzanotte
      ranges.push([a, b]);
    }
    return ranges;
  }

  /* Restituisce un array di 7 giorni (0 = lunedì) con le fasce [inizio, fine] in minuti, oppure null. */
  function parse(str) {
    if (!str || typeof str !== 'string') return null;
    const s = str.trim();
    if (s === '24/7') return DAYS.map(() => [[0, 1440]]);
    const week = DAYS.map(() => []);
    let any = false;
    for (let rule of s.split(/;|\|\|/)) {
      rule = rule.trim();
      if (!rule) continue;
      if (/^(PH|SH)\b/.test(rule)) continue; // festivi: ignorati
      let days, times;
      const m = SEL_RE.exec(rule);
      if (m) {
        days = parseDays(m[1]);
        if (!days) return null;
        times = m[2].trim() === '' ? null : parseTimes(m[2]);
        if (m[2].trim() === '24/7') times = [[0, 1440]];
      } else {
        days = new Set([0, 1, 2, 3, 4, 5, 6]);
        times = parseTimes(rule);
      }
      if (times == null) return null;
      for (const d of days) week[d] = times.slice();
      any = true;
    }
    return any ? week : null;
  }

  const pad = n => String(n).padStart(2, '0');
  const fmt = m => { m = m % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };

  /* now: Date. Restituisce { open: true|false|null, today: testo|null } */
  function status(str, now) {
    const week = parse(str);
    if (!week) return { open: null, today: null };
    const d = (now.getDay() + 6) % 7;
    const prev = (d + 6) % 7;
    const mins = now.getHours() * 60 + now.getMinutes();
    let open = week[d].some(([a, b]) => mins >= a && mins < b) ||
               week[prev].some(([a, b]) => b > 1440 && mins < b - 1440);
    const today = week[d].length
      ? week[d].map(([a, b]) => (a === 0 && b === 1440) ? 'Sempre aperto' : fmt(a) + '–' + fmt(b)).join(', ')
      : 'Chiuso tutto il giorno';
    return { open, today };
  }

  root.Hours = { parse, status };
  if (typeof module !== 'undefined') module.exports = root.Hours;
})(typeof window !== 'undefined' ? window : globalThis);

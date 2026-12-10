/* La borsa: checklist personale con consigli in base a destinazione, posto scelto e meteo. */
(function (root) {
  const RULES = {
    always: 'Sempre',
    changing: 'Se non c\'è un fasciatoio',
    eating: 'Se mangiate fuori',
    snack: 'Se non ci sono bar aperti',
    playing: 'Se andate ai giochi',
    cold: 'Se fa fresco',
    rain: 'Se piove',
    manual: 'Decido io'
  };

  const DEFAULT_ITEMS = [
    ['Cambio vestiti', 'always'],
    ['Fasciatoio portatile', 'changing'],
    ['Cuscino alzasedia per il ristorante', 'eating'],
    ['Riduttore per il wc', 'always'],
    ['Merenda', 'snack'],
    ['Borraccia d\'acqua', 'playing'],
    ['Pannolini', 'always'],
    ['Salviette', 'always'],
    ['Felpa o copertina', 'cold'],
    ['Asciugamano', 'rain'],
    ['Varie ed eventuali', 'manual']
  ].map(([name, rule], i) => ({ id: 'd' + i, name, rule }));

  const NEAR = 500;
  const need = why => ({ level: 'need', why });
  const opt = why => ({ level: 'opt', why });
  const check = why => ({ level: 'check', why });

  /* ctx: { center, place, places, weather, changingOf, distance, now } */
  function evaluate(rule, ctx) {
    const { place, center } = ctx;
    const ref = place || center;
    const near = ref ? (ctx.places || []).filter(p => p !== place && ctx.distance(ref, p) <= NEAR) : [];
    const month = (ctx.now || new Date()).getMonth() + 1;

    switch (rule) {
      case 'always': return need('');
      case 'manual': return check('Decidi tu');
      case 'changing': {
        if (!ref) return check('Scegli una destinazione');
        if (place) {
          const c = ctx.changingOf(place);
          if (c && c.v) return opt(`${place.name} ha il fasciatoio`);
        }
        const n = near.filter(p => { const c = ctx.changingOf(p); return c && c.v; });
        if (n.length) return opt(`${n.length === 1 ? '1 posto' : n.length + ' posti'} con fasciatoio entro 500 m`);
        return need(place ? `Fasciatoio non segnalato qui né nei dintorni` : 'Nessun fasciatoio segnalato nei dintorni');
      }
      case 'eating': {
        if (place) {
          if (place.cat !== 'food') return opt('Il posto scelto non è un ristorante');
          if (place.kids && place.kids.highchair) return opt(`${place.name} ha il seggiolone`);
          return need('Mangiate qui e il seggiolone non è segnalato');
        }
        if (!ref) return check('Se pranzate o cenate fuori');
        const f = near.filter(p => p.cat === 'food').length;
        return check(f ? `Se mangiate fuori: ${f} ristoranti entro 500 m` : 'Se mangiate fuori: pochi ristoranti vicini');
      }
      case 'snack': {
        if (!ref) return check('Scegli una destinazione');
        const bars = near.filter(p => p.cat === 'bar' && p.kind !== 'Bagno pubblico');
        const open = bars.filter(p => p.open === true).length;
        if (open) return opt(`${open === 1 ? '1 bar aperto' : open + ' bar aperti'} entro 500 m`);
        const unknown = bars.filter(p => p.open == null).length;
        if (unknown) return check(`${unknown} bar vicini con orari non noti`);
        return need('Nessun bar aperto nei dintorni');
      }
      case 'playing': {
        if (place) return place.cat === 'play' ? need('Andate ai giochi') : check('Ci sono giochi vicino?');
        if (!ref) return check('Se andate ai giochi');
        const g = near.filter(p => p.cat === 'play').length;
        return g ? need(`${g === 1 ? '1 area giochi' : g + ' aree giochi'} entro 500 m`) : opt('Nessuna area giochi vicina');
      }
      case 'cold': {
        const w = ctx.weather;
        if (w) return w.tMin < 17 ? need(`Minima ${w.tMin}° nelle prossime ore`) : opt(`Fino a ${w.tMax}°, minima ${w.tMin}°`);
        return (month >= 10 || month <= 4) ? need('Stagione fresca (meteo non disponibile)') : check('Meteo non disponibile');
      }
      case 'rain': {
        const w = ctx.weather;
        if (!w) return check('Meteo non disponibile');
        return w.rain >= 40 ? need(`Pioggia probabile (${w.rain}%)`) : opt(`Pioggia poco probabile (${w.rain}%)`);
      }
      default: return check('');
    }
  }

  function suggest(items, ctx) {
    return items.map(it => ({ ...it, ...evaluate(it.rule, ctx) }));
  }

  root.Bag = { RULES, DEFAULT_ITEMS, suggest, evaluate };
  if (typeof module !== 'undefined') module.exports = root.Bag;
})(typeof window !== 'undefined' ? window : globalThis);

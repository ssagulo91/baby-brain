{
  /* ---------- memoria locale ---------- */
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('bb.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('bb.' + k, JSON.stringify(v)); } catch (e) { /* storage pieno o bloccato */ } }
  };
  const prefs = LS.get('prefs', { radius: 2000, cats: ['food', 'bar', 'play'], open: false, changing: false });
  let favs = LS.get('favs', {});
  let notes = LS.get('notes', {});
  const bag = LS.get('bag', { items: Bag.DEFAULT_ITEMS, packed: {} });
  const saveBag = () => LS.set('bag', bag);

  const state = { center: null, label: '', places: [], warnings: [], tab: 'res', sel: null, loading: false, req: 0, weather: null, bagPlace: null, bagEdit: false, when: null, status: '', limit: 150 };
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isApple = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;

  /* ---------- icone ---------- */
  const ICON = {
    food: '<svg viewBox="0 0 24 24"><path d="M7 2v8a2 2 0 0 0 2 2v10M5 2v6M9 2v6M17 22V2c-2.5 1-4 3.5-4 7v4h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    bar: '<svg viewBox="0 0 24 24"><path d="M4 8h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8zM16 10h1.5a2.5 2.5 0 0 1 0 5H16M7 2v3M11 2v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M5 22V6M5 6h4l10 16M5 12h5M5 17h7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7" cy="3" r="1.6" fill="currentColor"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" fill="currentColor"/></svg>',
    starO: '<svg viewBox="0 0 24 24"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'
  };
  const CAT_NAME = { food: 'ristoranti', bar: 'bar e merende', play: 'giochi' };

  /* ---------- mappa ---------- */
  const map = L.map('map', { zoomControl: true }).setView([42.6, 12.5], 6);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  let homeLayer = L.layerGroup().addTo(map);
  const markers = new Map();

  const pinIcon = (p, sel) => L.divIcon({
    className: '', iconSize: [30, 30], iconAnchor: [4, 30],
    html: `<div class="pin cat-${p.cat}${sel ? ' sel' : ''}">${ICON[p.cat]}</div>`
  });

  /* ---------- utilità ---------- */
  const km = m => m < 1000 ? Math.round(m / 10) * 10 + ' m' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
  const whenDate = () => state.when || new Date();
  function whenLabel(d) {
    const t = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(d) - day(new Date())) / 864e5);
    if (diff === 0) return 'oggi alle ' + t;
    if (diff === 1) return 'domani alle ' + t;
    return d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + t;
  }
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3500);
  }
  const noteOf = p => notes[p.id] || (p.osmId && notes[p.osmId]) || null;
  function changingOf(p) {
    const n = noteOf(p);
    if (n && n.changing) return { v: n.changing === 'yes', mine: true };
    if (p.changing != null) return { v: p.changing, mine: false };
    return null;
  }
  const isFav = p => !!(favs[p.id] || (p.osmId && favs[p.osmId]));

  function savePrefs() { LS.set('prefs', prefs); }

  /* ---------- filtro ---------- */
  function visible() {
    const src = state.tab === 'fav'
      ? Object.values(favs).map(p => ({ ...p, dist: state.center ? Data.distance(state.center, p) : null }))
          .sort((a, b) => (a.dist ?? 0) - (b.dist ?? 0))
      : state.places;
    let hiddenUnknown = 0;
    const out = src.filter(p => {
      if (!prefs.cats.includes(p.cat)) return false;
      if (prefs.changing) { const c = changingOf(p); if (!c || !c.v) return false; }
      if (prefs.open && state.tab === 'res') {
        if (p.open == null) { hiddenUnknown++; return false; }
        if (!p.open) return false;
      }
      return true;
    });
    return { out, hiddenUnknown };
  }

  /* ---------- rendering lista ---------- */
  function tagsHtml(p) {
    const t = [];
    const c = changingOf(p);
    if (c) t.push(`<span class="tag ${c.v ? 'yes' : 'no'}${c.mine ? ' mine' : ''}">${c.v ? 'Fasciatoio' : 'Niente fasciatoio'}${c.mine ? ' (tua nota)' : ''}</span>`);
    if (p.kids.highchair) t.push('<span class="tag">Seggiolone</span>');
    if (p.kids.menu) t.push('<span class="tag">Menù bimbi</span>');
    if (p.kids.kidsArea) t.push('<span class="tag">Angolo giochi</span>');
    if (p.kids.good) t.push('<span class="tag">Adatto ai bambini</span>');
    if (p.kids.restroom) t.push('<span class="tag">Bagno</span>');
    if (p.rating) t.push(`<span class="tag">★ ${esc(p.rating.v.toFixed(1).replace('.', ','))} (${esc(p.rating.n)})</span>`);
    return t.length ? `<div class="tags">${t.join('')}</div>` : '';
  }
  function hoursHtml(p) {
    if (p.open == null && !p.today) return '<div class="hours small">Orari non indicati</div>';
    const at = state.when ? 'all\'uscita' : 'ora';
    const st = p.open === true ? `<span class="st on">Aperto ${at}</span>` : p.open === false ? `<span class="st off">Chiuso ${at}</span>` : '';
    return `<div class="hours">${st}${st && p.today ? ' · ' : ''}${p.today ? p.today.split(', ').map(t => `<span class="nw">${esc(t)}</span>`).join(', ') : ''}</div>`;
  }
  function cardHtml(p) {
    const fav = isFav(p);
    return `<article class="card cat-${p.cat}${state.sel === p.id ? ' sel' : ''}" data-id="${esc(p.id)}" tabindex="0">
      <div class="badge-ico">${ICON[p.cat]}</div>
      <div><h3>${esc(p.name)}</h3>
        <div class="meta">${[p.dist != null ? `<span class="dist">${km(p.dist)}</span>` : '', esc(p.unnamed ? p.addr : p.kind)].filter(Boolean).join(' · ')}</div>
        ${hoursHtml(p)}${tagsHtml(p)}</div>
      <button class="fav" data-fav="${esc(p.id)}" aria-pressed="${fav}" aria-label="${fav ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}">${fav ? ICON.star : ICON.starO}</button>
    </article>`;
  }

  /* ---------- borsa ---------- */
  const LEVELS = [['need', 'Da portare'], ['check', 'Da valutare'], ['opt', 'Puoi lasciarlo a casa']];
  function bagHtml() {
    const ctx = { center: state.center, place: state.bagPlace, places: state.places, weather: state.weather,
      changingOf, distance: Data.distance, now: whenDate() };
    let head = '<div class="bag-head">';
    if (state.bagPlace) {
      head += `<div class="bag-for">Borsa per <strong>${esc(state.bagPlace.name)}</strong> <button type="button" class="link" data-bag="unplace">usa tutta la zona</button></div>`;
    } else if (state.center) {
      head += `<div class="bag-for">Borsa per <strong>${esc(state.label)}</strong>. Per consigli su un posto preciso, aprilo e tocca "Prepara la borsa".</div>`;
    } else {
      head += '<div class="bag-for">Cerca una destinazione per ricevere consigli su cosa portare.</div>';
    }
    if (state.when) head += `<div class="small">Uscita ${esc(whenLabel(state.when))}</div>`;
    if (state.weather) head += `<div class="small">Meteo ${state.when ? 'dall\'uscita' : 'delle prossime'} per 6 ore: ${state.weather.tMin}–${state.weather.tMax}°, pioggia ${state.weather.rain}%</div>`;
    else if (state.center && state.when && state.when - new Date() > 15 * 864e5) head += '<div class="small">Il meteo è disponibile solo per i prossimi 15 giorni.</div>';
    head += '</div>';

    if (state.bagEdit) {
      const opts = Object.entries(Bag.RULES);
      return head + `<div class="bag-edit">${bag.items.map(it => `
        <div class="erow" data-id="${esc(it.id)}">
          <input type="text" data-edit="name" value="${esc(it.name)}" placeholder="Nome oggetto" aria-label="Nome oggetto">
          <select data-edit="rule" aria-label="Quando portarlo">${opts.map(([k, l]) => `<option value="${k}"${it.rule === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
          <button type="button" class="icon-btn" data-bag="del" aria-label="Elimina ${esc(it.name)}"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>
        </div>`).join('')}
        <div class="bag-actions"><button type="button" class="btn ghost" data-bag="add">Aggiungi oggetto</button>
        <button type="button" class="btn primary" data-bag="done">Fatto</button></div></div>`;
    }

    const items = Bag.suggest(bag.items.filter(it => it.name.trim()), ctx);
    const relevant = items.filter(it => it.level !== 'opt');
    const packed = relevant.filter(it => bag.packed[it.id]).length;
    let body = `<div class="summary">${packed} di ${relevant.length} nella borsa</div>`;
    for (const [lv, title] of LEVELS) {
      const group = items.filter(it => it.level === lv);
      if (!group.length) continue;
      body += `<h3 class="bag-h lv-${lv}">${title}</h3>` + group.map(it => `
        <label class="bitem${bag.packed[it.id] ? ' done' : ''}">
          <input type="checkbox" data-pack="${esc(it.id)}"${bag.packed[it.id] ? ' checked' : ''}>
          <span><span class="bname">${esc(it.name)}</span>${it.why ? `<span class="why">${esc(it.why)}</span>` : ''}</span>
        </label>`).join('');
    }
    body += `<div class="bag-actions"><button type="button" class="btn ghost" data-bag="edit">Modifica la lista</button>
      <button type="button" class="btn ghost" data-bag="reset">Svuota la borsa</button></div>`;
    return head + body;
  }

  function render() {
    $('#nFav').textContent = Object.keys(favs).length ? `(${Object.keys(favs).length})` : '';
    $('#nRes').textContent = state.places.length ? `(${state.places.length})` : '';
    const list = $('#list');
    if (state.loading && state.tab !== 'bag') {
      list.innerHTML = `<div class="loading"><span class="dot"></span><span class="dot"></span><span class="dot"></span>${esc(state.status || 'Cerco nei dintorni…')}</div>`;
      return;
    }
    if (state.tab === 'bag') { list.innerHTML = bagHtml(); drawMarkers(state.center ? state.places.filter(p => prefs.cats.includes(p.cat)) : []); return; }
    if (state.tab === 'res' && !state.center) { list.innerHTML = $('#list').dataset.empty; drawMarkers([]); return; }
    const { out, hiddenUnknown } = visible();
    let head = state.warnings.map(w => `<div class="warn">${esc(w)}</div>`).join('');
    if (state.tab === 'res') {
      head += `<div class="summary">${out.length} posti entro ${km(prefs.radius)} da ${esc(state.label)}${state.when ? ` · orari per ${esc(whenLabel(state.when))}` : ''}${hiddenUnknown ? ` · ${hiddenUnknown} con orari sconosciuti nascosti` : ''}</div>`;
      if (state.info) head += `<div class="info">${esc(state.info)}</div>`;
    } else {
      head += `<div class="summary">${out.length} preferiti${state.center ? ', ordinati per distanza dalla destinazione' : ''}</div>`;
    }
    let body;
    const shown = out.slice(0, state.limit);
    if (out.length) {
      body = shown.map(cardHtml).join('');
      if (out.length > shown.length) body += `<button type="button" class="btn ghost more" data-more>Mostra altri ${Math.min(150, out.length - shown.length)} (ne restano ${out.length - shown.length})</button>`;
    }
    else if (state.tab === 'fav') body = '<div class="empty"><p><strong>Nessun preferito.</strong> Tocca la stella accanto a un posto per ritrovarlo qui, anche senza rifare la ricerca.</p></div>';
    else body = `<div class="empty"><p><strong>Nessun posto con questi filtri.</strong> Prova ad allargare il raggio o a togliere un filtro${prefs.changing ? ': il fasciatoio è segnalato di rado' : ''}.</p></div>`;
    list.innerHTML = head + body;
    drawMarkers(shown);
  }

  function drawMarkers(list) {
    layer.clearLayers(); markers.clear();
    for (const p of list) {
      const m = L.marker([p.lat, p.lon], { icon: pinIcon(p, state.sel === p.id), title: p.name, keyboard: false })
        .on('click', () => select(p.id, { open: true, scroll: true }));
      m.addTo(layer); markers.set(p.id, m);
    }
  }

  /* ---------- selezione e dettaglio ---------- */
  const findPlace = id => state.places.find(p => p.id === id) || favs[id];

  function select(id, { open, scroll, pan } = {}) {
    const prev = state.sel; state.sel = id;
    for (const pid of [prev, id]) {
      const p = pid && findPlace(pid), m = pid && markers.get(pid);
      if (p && m) { m.setIcon(pinIcon(p, pid === id)); if (pid === id) m.setZIndexOffset(1000); else m.setZIndexOffset(0); }
    }
    document.querySelectorAll('.card.sel').forEach(c => c.classList.remove('sel'));
    const card = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (card) { card.classList.add('sel'); if (scroll) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    const p = findPlace(id);
    if (p && pan) map.panTo([p.lat, p.lon]);
    if (p && open) openDetail(p);
  }

  function openDetail(p) {
    const n = noteOf(p) || {};
    const ch = p.changing === true ? 'sì' : p.changing === false ? 'no' : 'non indicato';
    const g = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`;
    const a = `https://maps.apple.com/?daddr=${p.lat},${p.lon}`;
    const navs = [[g, 'Google Maps'], [a, 'Mappe Apple']];
    if (isApple) navs.reverse();
    const fav = isFav(p);
    $('#detailBody').innerHTML = `
      <button class="icon-btn close" data-close aria-label="Chiudi"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>
      <h2>${esc(p.name)}</h2>
      <div class="meta">${esc(p.kind)}${p.dist != null ? ' · ' + km(p.dist) + ' dalla destinazione' : ''}</div>
      ${p.addr ? `<div class="small">${esc(p.addr)}</div>` : ''}
      ${hoursHtml(p)}${tagsHtml(p)}
      <h3 class="sec">Percorso</h3><div class="nav" style="margin-top:8px">${navs.map(([u, l], i) => `<a class="btn ${i ? 'ghost' : 'primary'}" href="${esc(u)}" target="_blank" rel="noopener">${l}</a>`).join('')}</div>
      <div class="sec">
        <h3>Fasciatoio</h3>
        <p class="small">Secondo OpenStreetMap: <strong>${ch}</strong>. Se ci sei stato, segna cosa hai trovato: la nota resta su questo telefono.</p>
        <div class="seg3" role="group" aria-label="La tua verifica">
          <button type="button" data-ch="yes" aria-pressed="${n.changing === 'yes'}">C'è</button>
          <button type="button" data-ch="no" aria-pressed="${n.changing === 'no'}">Non c'è</button>
          <button type="button" data-ch="" aria-pressed="${!n.changing}">Non verificato</button>
        </div>
        <label class="sr" for="noteTxt">Nota personale</label>
        <textarea id="noteTxt" placeholder="Es. fasciatoio nel bagno disabili, chiedere la chiave al banco">${esc(n.text || '')}</textarea>
      </div>
      <div class="sec">
        <button type="button" class="btn primary" data-prep>Prepara la borsa per questo posto</button>
        <button type="button" class="btn ghost" data-fav="${esc(p.id)}" aria-pressed="${fav}">${fav ? ICON.star + ' Nei preferiti' : ICON.starO + ' Aggiungi ai preferiti'}</button>
        <div class="links">
          ${p.phone ? `<a href="tel:${esc(p.phone.replace(/\s/g, ''))}">Tel. ${esc(p.phone)}</a>` : ''}
          ${p.web ? `<a href="${esc(p.web)}" target="_blank" rel="noopener">Sito web</a>` : ''}
          ${p.gmaps ? `<a href="${esc(p.gmaps)}" target="_blank" rel="noopener">Scheda Google</a>` : ''}
          ${p.osmUrl ? `<a href="${esc(p.osmUrl)}" target="_blank" rel="noopener">Correggi su OpenStreetMap</a>` : ''}
        </div>
      </div>`;
    const dlg = $('#detail');
    dlg.dataset.id = p.id;
    if (!dlg.open) dlg.showModal();
  }

  function setNote(p, patch) {
    const cur = { ...(noteOf(p) || {}), ...patch, ts: Date.now() };
    const empty = !cur.changing && !cur.text;
    for (const id of [p.id, p.osmId].filter(Boolean)) { if (empty) delete notes[id]; else notes[id] = cur; }
    LS.set('notes', notes);
    if (favs[p.id]) { favs[p.id] = snapshot(p); LS.set('favs', favs); }
  }

  const snapshot = p => { const { dist, ...rest } = p; return rest; };
  function toggleFav(id) {
    const p = findPlace(id); if (!p) return;
    const key = favs[p.id] ? p.id : (p.osmId && favs[p.osmId]) ? p.osmId : null;
    if (key) { delete favs[key]; toast('Tolto dai preferiti'); }
    else { favs[p.id] = snapshot(p); toast('Aggiunto ai preferiti'); }
    LS.set('favs', favs);
  }

  /* ---------- ricerca ---------- */
  async function setCenter(c, label) {
    state.center = c; state.label = label; state.sel = null; state.bagPlace = null; state.weather = null;
    loadWeather();
    homeLayer.clearLayers();
    L.marker([c.lat, c.lon], { icon: L.divIcon({ className: '', html: '<div class="home"></div>', iconSize: [22, 22], iconAnchor: [11, 11] }), title: 'Destinazione', interactive: false }).addTo(homeLayer);
    const circle = L.circle([c.lat, c.lon], { radius: prefs.radius, color: '#1b2b36', weight: 2, dashArray: '6 6', fill: false, interactive: false }).addTo(homeLayer);
    map.fitBounds(circle.getBounds(), { padding: [10, 10] });
    await runSearch();
  }

  async function runSearch() {
    if (!state.center) return;
    const my = ++state.req;
    state.loading = true; state.status = ''; state.limit = 150; if (state.tab === 'fav') state.tab = 'res'; syncTabs(); render();
    const res = await Data.search({
      center: state.center, radius: prefs.radius, cats: ['food', 'bar', 'play'],
      googleKey: LS.get('gkey', ''), when: state.when,
      onStatus: msg => { if (my === state.req) { state.status = msg; render(); } }
    });
    if (my !== state.req) return;
    state.places = res.places; state.warnings = res.warnings; state.info = res.info; state.loading = false;
    render();
  }

  async function doGeocode(q) {
    $('#suggest').hidden = true;
    if (!q.trim()) return;
    let r;
    try { r = await Data.geocode(q); } catch (e) { toast('Ricerca indirizzo non riuscita: controlla la connessione.'); return; }
    if (!r.length) { toast('Indirizzo non trovato. Prova ad aggiungere la città.'); return; }
    if (r.length === 1) { setCenter(r[0], shortLabel(r[0].label)); return; }
    const box = $('#suggest');
    box.innerHTML = r.map((x, i) => `<button type="button" data-i="${i}">${esc(x.label)}</button>`).join('');
    box.hidden = false;
    box.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const x = r[+b.dataset.i]; box.hidden = true;
      $('#q').value = shortLabel(x.label); setCenter(x, shortLabel(x.label));
    };
    box.querySelector('button').focus();
  }
  const shortLabel = s => s.split(',').slice(0, 2).join(',').trim();

  function useGps() {
    if (!navigator.geolocation) { toast('Questo browser non dà accesso alla posizione.'); return; }
    toast('Cerco la tua posizione…');
    navigator.geolocation.getCurrentPosition(
      pos => setCenter({ lat: pos.coords.latitude, lon: pos.coords.longitude }, 'la tua posizione'),
      err => toast(err.code === 1 ? 'Posizione negata: attivala nelle impostazioni del browser.' : 'Posizione non disponibile. Scrivi un indirizzo.'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 }
    );
  }

  /* ---------- controlli ---------- */
  function loadWeather() {
    const c = state.center, w = state.when;
    state.weather = null;
    if (!c) return;
    Data.weather(c, whenDate()).then(res => {
      if (state.center === c && state.when === w) { state.weather = res; if (state.tab === 'bag') render(); }
    }).catch(() => { /* meteo facoltativo */ });
  }

  /* ---------- quando uscite ---------- */
  const toLocalInput = d => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 6e4); return z.toISOString().slice(0, 16); };
  function setWhen(d) {
    state.when = d;
    $('#whenNow').setAttribute('aria-pressed', !d);
    $('#whenLater').setAttribute('aria-pressed', !!d);
    $('#whenInput').hidden = !d;
    $('#filters [data-f=open]').textContent = d ? 'Aperto all\'uscita' : 'Aperto ora';
    Data.applyTime(state.places, whenDate(), !d);
    loadWeather(); render();
  }
  $('#whenNow').addEventListener('click', () => setWhen(null));
  $('#whenLater').addEventListener('click', () => {
    const inp = $('#whenInput');
    const now = new Date();
    if (!inp.value || new Date(inp.value) < now) {
      const d = new Date(now.getTime() + 60 * 6e4); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
      inp.value = toLocalInput(d);
    }
    inp.min = toLocalInput(now);
    inp.max = toLocalInput(new Date(now.getTime() + 60 * 864e5));
    setWhen(new Date(inp.value));
  });
  $('#whenInput').addEventListener('change', e => {
    const d = new Date(e.target.value);
    if (isNaN(d)) return;
    if (d < new Date()) { toast('Scegli un orario futuro. Per adesso tocca "Adesso".'); return; }
    setWhen(d);
  });

  function syncControls() {
    document.querySelectorAll('#radius button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.r === prefs.radius));
    document.querySelectorAll('#cats .chip').forEach(b => b.setAttribute('aria-pressed', prefs.cats.includes(b.dataset.cat)));
    document.querySelectorAll('#filters .chip').forEach(b => b.setAttribute('aria-pressed', !!prefs[b.dataset.f]));
  }
  function syncTabs() {
    $('#tabRes').setAttribute('aria-selected', state.tab === 'res');
    $('#tabFav').setAttribute('aria-selected', state.tab === 'fav');
    $('#tabBag').setAttribute('aria-selected', state.tab === 'bag');
  }

  $('#list').dataset.empty = $('#list').innerHTML;
  $('#searchForm').addEventListener('submit', e => { e.preventDefault(); $('#q').blur(); doGeocode($('#q').value); });
  $('#btnGps').addEventListener('click', useGps);
  $('#radius').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    prefs.radius = +b.dataset.r; savePrefs(); syncControls();
    if (state.center) setCenter(state.center, state.label);
  });
  $('#cats').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    const c = b.dataset.cat;
    prefs.cats = prefs.cats.includes(c) ? prefs.cats.filter(x => x !== c) : [...prefs.cats, c];
    if (!prefs.cats.length) prefs.cats = [c];
    savePrefs(); syncControls(); render();
  });
  $('#filters').addEventListener('click', e => {
    const b = e.target.closest('.chip'); if (!b) return;
    prefs[b.dataset.f] = !prefs[b.dataset.f]; state.limit = 150; savePrefs(); syncControls(); render();
  });
  $('#tabRes').addEventListener('click', () => { state.tab = 'res'; syncTabs(); render(); });
  $('#tabFav').addEventListener('click', () => { state.tab = 'fav'; syncTabs(); render(); });
  $('#tabBag').addEventListener('click', () => { state.tab = 'bag'; syncTabs(); render(); });

  $('#list').addEventListener('change', e => {
    const pk = e.target.closest('[data-pack]');
    if (pk) { if (pk.checked) bag.packed[pk.dataset.pack] = true; else delete bag.packed[pk.dataset.pack]; saveBag(); render(); return; }
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      const it = bag.items.find(x => x.id === ed.closest('.erow').dataset.id);
      if (it) { it[ed.dataset.edit] = ed.value; saveBag(); }
    }
  });
  $('#list').addEventListener('click', e => {
    const b = e.target.closest('[data-bag]'); if (!b) return;
    const a = b.dataset.bag;
    if (a === 'edit') state.bagEdit = true;
    else if (a === 'done') { bag.items = bag.items.filter(it => it.name.trim()); saveBag(); state.bagEdit = false; }
    else if (a === 'reset') { bag.packed = {}; saveBag(); toast('Borsa svuotata'); }
    else if (a === 'unplace') state.bagPlace = null;
    else if (a === 'add') {
      const id = 'u' + Date.now().toString(36);
      bag.items.push({ id, name: '', rule: 'always' }); saveBag(); render();
      document.querySelector(`.erow[data-id="${id}"] input`).focus(); return;
    } else if (a === 'del') {
      const id = b.closest('.erow').dataset.id;
      bag.items = bag.items.filter(it => it.id !== id); delete bag.packed[id]; saveBag();
    }
    render();
  });

  $('#list').addEventListener('click', e => {
    const f = e.target.closest('[data-fav]');
    if (f) { e.stopPropagation(); toggleFav(f.dataset.fav); render(); return; }
    if (e.target.closest('[data-more]')) { state.limit += 150; render(); return; }
    const c = e.target.closest('.card'); if (c) select(c.dataset.id, { open: true, pan: true });
  });
  $('#list').addEventListener('keydown', e => {
    const c = e.target.closest('.card');
    if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); select(c.dataset.id, { open: true, pan: true }); }
  });

  const dlg = $('#detail');
  dlg.addEventListener('click', e => {
    if (e.target === dlg || e.target.closest('[data-close]')) { dlg.close(); return; }
    const p = findPlace(dlg.dataset.id); if (!p) return;
    const ch = e.target.closest('[data-ch]');
    if (ch) { setNote(p, { changing: ch.dataset.ch || null }); openDetail(p); render(); return; }
    if (e.target.closest('[data-prep]')) { state.bagPlace = p; state.bagEdit = false; state.tab = 'bag'; syncTabs(); dlg.close(); $('.tabs').scrollIntoView({ block: 'start' }); return; }
    const f = e.target.closest('[data-fav]');
    if (f) { toggleFav(p.id); openDetail(p); render(); }
  });
  dlg.addEventListener('input', e => {
    if (e.target.id !== 'noteTxt') return;
    const p = findPlace(dlg.dataset.id); if (!p) return;
    clearTimeout(dlg.t); const v = e.target.value;
    dlg.t = setTimeout(() => setNote(p, { text: v.trim() }), 400);
  });
  dlg.addEventListener('close', () => {
    const t = $('#noteTxt'); const p = findPlace(dlg.dataset.id);
    if (t && p) { clearTimeout(dlg.t); setNote(p, { text: t.value.trim() }); }
    render();
  });

  const sdlg = $('#settings');
  $('#btnSettings').addEventListener('click', () => { $('#gkey').value = LS.get('gkey', ''); sdlg.showModal(); });
  sdlg.addEventListener('click', e => { if (e.target === sdlg) sdlg.close(); });
  $('#settingsForm').addEventListener('submit', () => {
    const k = $('#gkey').value.trim(); const changed = k !== LS.get('gkey', '');
    LS.set('gkey', k);
    toast(k ? 'Chiave salvata: le prossime ricerche useranno anche Google.' : 'Uso solo OpenStreetMap.');
    if (changed && state.center) runSearch();
  });
  $('#btnWipe').addEventListener('click', () => {
    if (!sdlg.dataset.confirm) { sdlg.dataset.confirm = '1'; $('#btnWipe').textContent = 'Tocca di nuovo per confermare'; return; }
    favs = {}; notes = {}; LS.set('favs', favs); LS.set('notes', notes);
    delete sdlg.dataset.confirm; $('#btnWipe').textContent = 'Cancella preferiti e note';
    toast('Preferiti e note cancellati'); render();
  });
  sdlg.addEventListener('close', () => { delete sdlg.dataset.confirm; $('#btnWipe').textContent = 'Cancella preferiti e note'; });
  document.addEventListener('click', e => { if (!e.target.closest('#suggest, #searchForm')) $('#suggest').hidden = true; });

  window.addEventListener('resize', () => map.invalidateSize());
  syncControls(); render();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* l'app funziona anche senza */ });
  }

  /* agganci per i test */
  window.BabyBrain = { state, setCenter, render, setPlaces(list, center, label) { state.center = center; state.label = label; state.places = list; render(); } };
}

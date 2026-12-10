# Baby Brain

Web app (PWA) per trovare, nel raggio di 1–5 km da una destinazione in Italia:

- **ristoranti** (con seggiolone e menù bimbi, quando il dato esiste);
- **bar, caffè, gelaterie e bagni pubblici**, con evidenza del **fasciatoio**;
- **giochi**: parchi giochi, tappeti elastici, aree gioco al coperto, giostre, parchi divertimenti;
- **la borsa**: la tua checklist di cose da portare, con il consiglio su cosa serve davvero per quel posto.

Funzioni: ricerca per indirizzo o GPS, orario di uscita ("Adesso" o "Più tardi"), mappa + lista ordinata per distanza, filtri "Aperto ora" e "Con fasciatoio",
preferiti, note personali sul fasciatoio, percorso con Google Maps o Mappe Apple. Si installa sul telefono come un'app.

## File

| File | Cosa fa |
|---|---|
| `index.html` | Struttura della pagina |
| `styles.css` | Grafica responsive (telefono in colonna, schermo largo con pannello + mappa) |
| `app.js` | Interfaccia, mappa, preferiti, note |
| `data.js` | Ricerca su OpenStreetMap (Overpass + Nominatim) e Google Places, unione dei risultati |
| `bag.js` | Regole della borsa: cosa portare in base a posto, dintorni e meteo |
| `hours.js` | Interpreta gli orari di OpenStreetMap per "Aperto ora" |
| `manifest.webmanifest`, `sw.js`, `icons/` | Installazione come app e avvio rapido |

Nessuna build: sono file statici. Per provarla in locale serve un server (non basta aprire il file):
`python3 -m http.server 8000` e poi `http://localhost:8000`. Il GPS funziona solo in HTTPS o su localhost.

## Pubblicarla gratis su GitHub Pages

1. Crea un repository pubblico su GitHub, per esempio `baby-brain`.
2. Carica tutti i file di questa cartella nella radice del repository (Add file → Upload files).
3. Settings → Pages → Source: *Deploy from a branch*, Branch: `main`, cartella `/ (root)` → Save.
4. Dopo un paio di minuti l'app è su `https://TUO-UTENTE.github.io/baby-brain/`.
5. Dal telefono: aprila nel browser → Condividi → "Aggiungi alla schermata Home" (iPhone) o menu → "Installa app" (Android).

## Quando uscite

Di base l'app ragiona su **adesso**. Con "Più tardi" scegli data e ora dell'uscita, fino a 60 giorni avanti, e cambiano:

- **aperto/chiuso** di locali e parchi, calcolato su quel giorno e quell'ora (il filtro diventa "Aperto all'uscita");
- il **meteo**, preso per le 6 ore dall'uscita in poi;
- i consigli della **borsa**, che usano i due dati sopra.

Cambiare l'orario non rifà la ricerca: ricalcola subito sui risultati già trovati.

Limiti: per un orario futuro valgono gli orari settimanali, quindi festivi, ferie e chiusure straordinarie possono sfuggire.
"Adesso" usa invece lo stato in tempo reale di Google, quando c'è la chiave. Il meteo copre circa 15 giorni: oltre, la borsa usa la stagione.

## La borsa

Ogni oggetto della lista ha una regola che decide quando consigliarlo:

| Regola | Da portare quando… | Puoi lasciarlo a casa quando… |
|---|---|---|
| Sempre | sempre | mai |
| Se non c'è un fasciatoio | il posto scelto e i dintorni (500 m) non hanno fasciatoi segnalati | il posto o un locale vicino ha il fasciatoio (anche da tua nota) |
| Se mangiate fuori | il posto scelto è un ristorante senza seggiolone segnalato | il ristorante ha il seggiolone, o il posto non è un ristorante |
| Se non ci sono bar aperti | nessun bar aperto entro 500 m | c'è almeno un bar aperto vicino |
| Se andate ai giochi | il posto scelto è un'area giochi, o ce ne sono entro 500 m | non ci sono giochi vicini |
| Se fa fresco | la minima nelle 6 ore dall'uscita è sotto i 17° | fa più caldo |
| Se piove | la pioggia nelle 6 ore dall'uscita è probabile al 40% o più | la pioggia è poco probabile |
| Decido io | mai: resta "da valutare" | — |

Senza destinazione, o quando un dato manca (orari sconosciuti, meteo non raggiungibile), l'oggetto finisce in "Da valutare".
Il meteo arriva da Open-Meteo (gratuito, senza chiave).
La lista si modifica con "Modifica la lista": puoi rinominare, aggiungere, eliminare e cambiare regola a ogni oggetto.

## Attivare Google Places (facoltativo)

Senza chiave l'app usa solo OpenStreetMap. Con la chiave aggiunge i locali di Google, con orari e recensioni.

1. Google Cloud Console → nuovo progetto → attiva **Places API (New)** e la fatturazione.
2. Credenziali → Crea chiave API → **Limita la chiave**:
   - Restrizione applicazione: *Siti web* → `https://TUO-UTENTE.github.io/*`
   - Restrizione API: solo *Places API (New)*
3. Imposta un **budget con avviso** (Fatturazione → Budget e avvisi), per esempio 5 €.
4. Nell'app: ingranaggio → incolla la chiave → Salva. La chiave resta solo su quel dispositivo.

Costi: ogni ricerca fa 3 chiamate (una per categoria). I campi "menù bimbi", "adatto ai bambini" e "bagno" ricadono nella
fascia di prezzo più alta di Places. Google offre una quota gratuita mensile per fascia, ma importi e soglie cambiano:
verificali sulla pagina prezzi di Google Maps Platform prima di attivare la fatturazione.

## Limiti da conoscere

- **Fasciatoio**: nessuna fonte pubblica lo copre bene. OpenStreetMap ha il tag `changing_table`, ma in Italia è raro;
  Google non ha un campo dedicato. Per questo ci sono le note personali. Se aggiungi il dato su OpenStreetMap
  (link "Correggi su OpenStreetMap" nella scheda), lo vedranno tutti, app compresa.
- **Google**: al massimo 20 risultati per categoria, ordinati per popolarità.
- **Overpass** (i server gratuiti di OpenStreetMap) è spesso sovraccarico la sera: l'app prova fino a 4 volte su server diversi, per al massimo 100 secondi, e ricorda le ultime 4 ricerche per 12 ore. Se tutto fallisce, mostra i risultati salvati in precedenza o un avviso. Con la chiave Google hai comunque una seconda fonte.
- **Orari OSM**: vengono interpretati i formati comuni; quelli stagionali o complessi appaiono come testo e non contano per "Aperto ora".
- Le mappe usano i server di OpenStreetMap, adatti a un uso personale, non a un'app con migliaia di utenti.
- Note, preferiti e borsa vivono nel browser del telefono: cambiando telefono o cancellando i dati del browser si perdono.

## Idee per la versione 2

- Note sul fasciatoio condivise tra genitori (backend gratuito tipo Supabase).
- Filtro "ha area giochi" per i ristoranti.
- Ricerca lungo il percorso (soste in autostrada).

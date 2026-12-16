# Erasmus València 2026–27 — Web App Orari, Esami & Guida Materie

Web app statica (pronta per **GitHub Pages** e utilizzabile anche **offline in locale**) che mostra tutte le lezioni, i laboratori, le festività e gli esami di **Fabio Andreassi** presso la **Universitat de València** (2° semestre 2026–27, 1 Febbraio – 2 Luglio 2027), con **aggiornamento in tempo reale dalle pagine ufficiali UV**.

## Funzionalità principali
- **Aggiornamento LIVE in tempo reale (doppio livello):**
  1. **Dal browser (`↻ Aggiorna LIVE da UV.es`):** le schede ufficiali della Universitat de València espongono `Access-Control-Allow-Origin: *`, quindi la web app interroga direttamente `www.uv.es` in tempo reale, ricalcola aule, docenti, date ed esami e ti segnala subito eventuali modifiche.
  2. **Automatico ogni mattina via GitHub Actions:** il workflow `.github/workflows/update-and-deploy.yml` esegue `scripts/fetch_uv_data.py` ogni giorno alle 06:00 UTC, aggiorna `data/schedule.json` se UV cambia qualcosa e ripubblica il sito su GitHub Pages.
- **Digital Business Creation (`36510`) esclusa di default:** nascosta dal calendario e dall'export `.ics` perché tenuta solo per il Learning Agreement, con uno switch in alto per riattivarla all'occorrenza.
- **Guida completa per ogni materia:** posizione campus & aule con link Google Maps, lingua (con evidenza del laboratorio in **Inglese** di *Data Visualisation*), docenti 2026–27, programma sintetico, criteri d'esame, corrispondenza UniPa e PDF ufficiali delle *Guías Docentes*.
- **Avvisi spostamento Tarongers ↔ Burjassot:** evidenzia automaticamente i **13 giovedì** con cambio campus stretto (30 minuti tra *Sampling and Surveys* e *Data Visualisation*).
- **Export `.ics` in 1 click:** per importare tutto in Google Calendar o Apple Calendar.
- **Accessibilità & Dislessia:** font ad alta leggibilità (*Atkinson Hyperlegible*), toggle **Alta Leggibilità**, palette colorblind-safe Okabe-Ito e checklist salvata in locale per la pratica **UVdisability**.

## Come usarla subito in locale
Basta aprire `index.html` con il browser (Chrome, Firefox, Edge): funziona immediatamente anche senza internet grazie allo snapshot integrato in `data/fallback-data.js`.

## Link Web App Online (GitHub Pages)
Una volta attivato **Settings → Pages → Source: GitHub Actions** nel repository `GoodOldFabio/Erasmus-di-Fabio-e-Silvia`, la web app sarà disponibile a:

- **https://goodoldfabio.github.io/Erasmus-di-Fabio-e-Silvia/** (apribile anche da smartphone e salvabile sulla schermata Home!)

## Aggiornamento manuale da terminale
```bash
python3 scripts/fetch_uv_data.py
```

# TIDOW-2 — Report di implementazione: distribuzione settimanale e correzione prescrizioni Tidow

**Modalità:** IMPLEMENTAZIONE CONTROLLATA  
**Riferimento:** Audit `docs/audit/TIDOW-1-distribuzione-settimanale-e-prescrizioni-audit.md`  
**Verdetto finale:** **TIDOW-2 COMPLETED** *(verifica visiva reale in browser non eseguita per assenza di browser headless nell'ambiente)*

---

## 1. File modificati e motivazione

| File | Tipo | Motivazione |
|---|---|---|
| `src/types/workout.ts` | Modificato | Definito `TidowWeeklyDistribution = 'uniform' \| 'two_same_third_light'` e aggiunto il campo opzionale `weeklyDistribution?: TidowWeeklyDistribution` a `ActiveProgressionPlan` e `ActiveSessionProgressionMeta` per retrocompatibilità totale. |
| `src/data/progressionPrograms.ts` | Modificato | Aggiornati `days[0].blocks` e i metadati descrittivi (`phase`, `methodTag`, `coachingNote`, `days[0].focus`) delle settimane 6–10 di `TIDOW_DISTRIBUITO_PROGRAM` (lasciando intatti `days[1]`, `days[2]`, Sett. 1–5, 11–12, DUP e Lineare). Aggiunti `TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS = 5`, `assertValidPrescriptionPercent`, `shiftPrescriptionPercent`, `resolveEffectiveDayPrescription` e `formatTidowWeeklyDistributionLabel`. Aggiunta validazione esplicita di `percent` in `calculatePrescribedWeight`. |
| `src/context/WorkoutContext.tsx` | Modificato | Esteso `startProgressionPlan` con `weeklyDistribution` opzionale (persistito solo per `tidow_distribuito`, omesso per DUP/Lineare e validato esplicitamente se presente su Tidow). Sostituito `getDayPrescription` con `resolveEffectiveDayPrescription` in `startProgressionSession` e tracciato `weeklyDistribution` su `progressionMeta` quando presente. Avanzamento cursore, aderenza e feedback invariati. |
| `src/components/ProgressionModal.tsx` | Modificato | Aggiunto selettore esplicito della distribuzione settimanale (stato locale isolato, visibile solo per `tidow_distribuito`, default `uniform` in `setup` e riavvio legacy, ripristino modalità precedente in riavvio di piani nuovi). Mostrata la modalità attiva in sola lettura in `overview`. Sostituite le etichette `+ Tecnico` / `+ Dinamico` su Tidow con `Seduta 1`, `Seduta 2`, `Seduta 3`, `Seduta 3 — Alleggerita`. Unificate anteprime percentuali, anteprime kg e calendario su `resolveEffectiveDayPrescription`. |
| `src/App.tsx` | Modificato | Sostituito `getDayPrescription` con `resolveEffectiveDayPrescription` nella card Home *Progressione Guidata*, garantendo perfetta coincidenza con la seduta effettivamente avviata. |
| `src/utils/backupService.ts` | Modificato | In `validateActiveProgression`, aggiunto controllo esplicito su `weeklyDistribution` quando presente (ammessi solo `'uniform'` e `'two_same_third_light'`, rifiutati valori sconosciuti/non stringa o presenza su programmi diversi da `tidow_distribuito`). `BACKUP_SCHEMA_VERSION = 2` e `validateSetEntry` invariati. |
| `src/tests/tidowWeeklyDistribution.test.tsx` | Creato | 12 test completi (unit, integration UI/context, riconciliazione e Backup V2) a copertura di tutti i 27 requisiti di §7 del mandato. |
| `docs/audit/TIDOW-2-implementation-report.md` | Creato | Questo report finale. |

---

## 2. Architettura implementata

- **Contratto dati backward-compatible:** `weeklyDistribution?: TidowWeeklyDistribution` è opzionale sia sul piano attivo sia su `progressionMeta`. Nei piani DUP e Lineare il campo non viene mai scritto.
- **Unica fonte settimanale:** nessuna duplicazione delle 12 settimane Tidow. Per le due nuove modalità, `week.days[0]` funge sempre da prescrizione di riferimento.
- **Resolver puro e immutabile (`resolveEffectiveDayPrescription`):**
  1. Valida gli argomenti (`program`, `week`, `dayInWeek` intero `>= 1`, `daysPerWeek` intero in `1..3`).
  2. Se `program.id !== 'tidow_distribuito'` o `weeklyDistribution === undefined`, delega direttamente a `getDayPrescription(week, dayInWeek)` preservando al 100% il comportamento storico.
  3. Valida che `weeklyDistribution` sia `'uniform'` o `'two_same_third_light'` e che `dayInWeek <= daysPerWeek`.
  4. Clona superficialmente i blocchi di `week.days[0]` senza mutare la definizione sorgente.
  5. Se `weeklyDistribution === 'two_same_third_light' && daysPerWeek === 3 && dayInWeek === 3`, applica `shiftPrescriptionPercent(block.percent, -5)` a ogni blocco, mantenendo invariati `sets`, `reps`, ordine dei blocchi e `restSec`.
  6. Restituisce `label: 'Seduta 3 — Alleggerita'` quando applica lo scarico di 5 pp, altrimenti `Seduta 1`, `Seduta 2`, `Seduta 3`.
- **Validazione percentuali senza correzioni silenziose:** `assertValidPrescriptionPercent` e `shiftPrescriptionPercent` rifiutano con `RangeError` qualsiasi valore non numerico, `NaN`, `Infinity`, `-Infinity`, `<= 0` o risultato `<= 0` (es. `5 - 5 = 0` o `3 - 5 = -2`).
- **Unico percorso di calcolo kg:** `calculatePrescribedWeight` valida esplicitamente `percent` **prima** di controllare `refMax <= 0` e calcola il peso partendo dalla percentuale già trasformata dal resolver (`effectivePercent → (refMax * effectivePercent) / 100 → roundToGymIncrement`). La riduzione avviene sempre prima della conversione in kg e dell'arrotondamento.
- **Isolamento UI:** in `ProgressionModal`, cambiare la modalità agisce soltanto sullo stato locale del form (`useState`) e viene salvato su `ActiveProgressionPlan` solo alla conferma (`Salva Piano`, `Inizia & Avvia`, `Salva Nuovo Ciclo`, `Ricomincia & Avvia S1`). Nell'`overview` la distribuzione è in sola lettura.

---

## 3. Modalità e comportamento effettivo per 1, 2 e 3 sedute

| Modalità | 1 seduta/sett. | 2 sedute/sett. | 3 sedute/sett. |
|---|---|---|---|
| **`uniform`** (`Sedute identiche`) | `Seduta 1` = `W_base` | `Seduta 1`, `Seduta 2` = `W_base` | `Seduta 1`, `Seduta 2`, `Seduta 3` = `W_base` |
| **`two_same_third_light`** (`Due uguali + terza alleggerita`) | `Seduta 1` = `W_base` | `Seduta 1`, `Seduta 2` = `W_base` | `Seduta 1`, `Seduta 2` = `W_base`; `Seduta 3 — Alleggerita` = `W_base` con `percent - 5` punti percentuali assoluti (inclusa Settimana 12: `100% → 95%`), stesse serie, ripetizioni e recuperi |
| *Legacy (`undefined`)* | `week.days[0]` | `week.days[0]`, `week.days[1]` | `week.days[0]`, `week.days[1]`, `week.days[2]` |

- Default nuovi piani Tidow: `uniform` (chiaramente visibile e modificabile prima della conferma).
- Riavvio piano con `weeklyDistribution`: ripristina la modalità precedente.
- Riavvio piano legacy (`undefined`): preseleziona `uniform` esclusivamente per il nuovo ciclo (con indicazione esplicita `Legacy → nuovo ciclo: identiche`), senza alterare il piano legacy prima della conferma.

---

## 4. Prescrizioni settimane 6–10 implementate (`days[0].blocks`)

| Settimana | `phase` / `methodTag` | Sequenza blocchi | Totali | G3 alleggerita (`-5` pp) |
|---|---|---|---|---|
| **6** | Onda 2 · Intensificazione / Falso Piramidale | `83% 3×3 · 87% 2×5` | 8 serie / 19 rep | `78% 3×3 · 82% 2×5` |
| **7** | Onda 2 · Volume e Controllo / Piramidale Controllato | `75% ×5 · 80% ×4 · 83% ×3 · 80% ×4 · 75% ×5` | 5 serie / 21 rep | `70% ×5 · 75% ×4 · 78% ×3 · 75% ×4 · 70% ×5` |
| **8** | Intensificazione / Blocco Pesante 87% | `80% ×3 · 87% 3×5 · 83% ×3` | 7 serie / 21 rep | `75% ×3 · 82% 3×5 · 78% ×3` |
| **9** | Intensificazione Neurale / Singole & Doppie 87–92% | `87% ×2 · 90% 1×2 · 92% ×1 · 90% ×1 · 92% ×1 · 87% ×2` | 7 serie / 9 rep | `82% ×2 · 85% 1×2 · 87% ×1 · 85% ×1 · 87% ×1 · 82% ×2` |
| **10** | Consolidamento Neurale / Singole & Doppie 87–92% | `87% ×2 · 90% 1×2 · 92% ×1 · 90% ×1 · 92% ×1 · 87% ×2` | 7 serie / 9 rep | `82% ×2 · 85% 1×2 · 87% ×1 · 85% ×1 · 87% ×1 · 82% ×2` |

- `days[1]` e `days[2]` delle settimane 6–10 sono rimasti invariati per i piani legacy.
- Rimossi i riferimenti descrittivi obsoleti (`72%`/`Carico Fisso` su W6, `78%`/`Carico Fisso` su W7, `90%` su W8, `85–90%` su W9, `93%` su W10).
- Settimana 12 con `two_same_third_light` e 3 sedute: `100% → 95%` senza bypass `target1RM` (verificato via test).

---

## 5. Compatibilità legacy e Backup V2

- `BACKUP_SCHEMA_VERSION` rimane invariato a **`2`**.
- `validateSetEntry` non è stato modificato (continua a rifiutare `targetPercent < 0` o non finito).
- I piani storici privi di `weeklyDistribution` restano validi e mantengono il comportamento legacy (`getDayPrescription`).
- Il round-trip Backup V2 preserva `weeklyDistribution` per `'uniform'`, `'two_same_third_light'` e `undefined`.
- Valori sconosciuti (`'mixed_random'`), non stringa (`123`) o applicati a programmi diversi da `tidow_distribuito` vengono rifiutati con `VALIDATION_ERROR`.

---

## 6. Test eseguiti con risultati numerici

| Verifica | Comando | Risultato |
|---|---|---|
| Test mirati TIDOW-2 (unit + integration + backup) | `npx vitest run --reporter=dot src/tests/tidowWeeklyDistribution.test.tsx` | **1/1 file, 12/12 test passati** (9.47s) |
| Suite mirata progressioni + backup | `npx vitest run --reporter=dot src/tests/tidowWeeklyDistribution.test.tsx src/tests/progressionPrograms.test.ts src/tests/progression.test.ts src/tests/backupService.test.ts src/tests/weightStatsAndDeletion.test.tsx src/tests/u4bModalsBiometricsAndConfirmations.test.tsx src/tests/c51Consolidation.test.tsx` | Tutti i 6 file preesistenti **PASS** al primo giro; `tidowWeeklyDistribution.test.tsx` corretto e ripassato **12/12 PASS** |
| Suite completa Vitest | `npx vitest run --reporter=dot` | **95/95 file, 1437/1437 test passati** (328.65s, exit 0) |

Correzioni effettuate solo nel nuovo file di test `src/tests/tidowWeeklyDistribution.test.tsx` durante la verifica:
- aggiornato il nome dell'export da `parseAndValidateBackup` a `validateAndParseBackup` passando `backupFallbacks` e leggendo `parsed.payload.backup.data`;
- aggiunto mock `window.matchMedia` in `beforeEach` per il rendering di `<App />` in jsdom.

---

## 7. Esito TypeScript e build

- `npm run lint` (`tsc --noEmit`): **PASS** (0 errori).
- `compile_applet`: **PASS** (`Build succeeded - the applet is compiled`).
- `npx vite build`: **PASS** (`✓ built in 2.58s`, `PWA v2.0.0`, `mode generateSW`, `precache 20 entries (3115.13 KiB)`, generati `dist/index.html`, `dist/manifest.webmanifest`, `dist/sw.js`, `dist/workbox-afac4cd2.js`).

Warning preesistenti non bloccanti osservati:
- `vite.config.ts:89:27`: `__dirname` con `configLoader: 'native'`.
- chunk `dist/assets/index-DQsqbWZm.js` > 500 kB (`2,615.30 kB`).

---

## 8. Limiti residui e verifiche manuali ancora necessarie

1. **Verifica visiva reale in browser non eseguita:** questo ambiente non dispone di browser headless (Playwright/Puppeteer/Chromium). Occorre verificare manualmente su dispositivo/browser il layout del selettore *Distribuzione settimanale* in `ProgressionModal` (setup/restart), la riga in sola lettura nell'overview, le anteprime G3 `-5 pp` e la resa su Apple 3D in schermi stretti.
2. **ESLint non configurato:** `npm run lint` esegue solo `tsc --noEmit`; non è stata eseguita alcuna verifica ESLint.

---

## 9. Conferma delle aree protette non modificate

- `src/utils/progression.ts` — non modificato.
- `src/utils/weightStats.ts` — non modificato (verificato che `reconcileActiveProgressionAfterSessionDelete` conserva `weeklyDistribution` tramite test).
- `src/utils/storagePersistence.ts` — non modificato.
- `BACKUP_SCHEMA_VERSION` — rimasto `2`.
- `DUP_ONDULATA_PROGRAM` e `LINEARE_FORZA_PROGRAM` — non modificati.
- Settimane Tidow `1–5` e `11–12` e giorni legacy `days[1]`/`days[2]` di `6–10` — non modificati.
- `validateSetEntry` e logica di avanzamento del cursore in `finishWorkout` — non modificati.
- Nessuna nuova dipendenza aggiunta.

---

## 10. Verdetto finale

**TIDOW-2 COMPLETED** — Tutti i requisiti funzionali, architetturali, di compatibilità legacy, Backup V2 e validazione percentuale sono implementati e verificati con **95/95 file (1437/1437 test) verdi**, `tsc --noEmit` senza errori e build di produzione/PWA riuscita. In attesa della tua revisione; nessuna ulteriore fase avviata.

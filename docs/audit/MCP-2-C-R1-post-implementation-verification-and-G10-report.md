# IRONTRACK METCON — Report di Verifica Post-Implementazione e Audit Architetturale G-10

**Fase:** `M.4.3.4-MCP-2-C-R1` — *Post-Implementation Verification & G-10 Budget Architecture Audit*  
**Modalità:** `STRICT READ-ONLY` — Analisi architetturale e verifica sperimentale  
**Workspace:** `/app/applet`  
**Repository:** `mrmontymc/diariopalestra`  
**Data:** 28 dicembre 2026  
**Autore:** Senior Software Architect / AI Engine Auditor  
**Deliverable unico autorizzato:** `docs/audit/MCP-2-C-R1-post-implementation-verification-and-G10-report.md`

---

## 1. Sintesi Esecutiva

La fase `MCP-2-C-R1` ha eseguito una verifica rigorosa e indipendente dell'implementazione `MCP-2-C` (estensione multi-movimento e multi-cardio nel generatore METCON) e ha condotto un audit sperimentale e teorico sul gap aperto **G-10** (*Search Budget & Validation Distribution*).

### Risultati salienti della verifica
1. **Quality Gate completo superato al 100%:**
   - `npx tsc --noEmit`: esito **0 errori** (exit code `0`).
   - `npx vitest run`: **86 test file su 86 passati**, **1.315 test su 1.315 passati**, **0 falliti** (durata `339.94s`, exit code `0`).
   - `npm run build`: build di produzione Vite 8.3.6 e PWA Workbox v2.0.0 completata con successo in `2.23s` (exit code `0`).
2. **Invarianti MCP-2-C integralmente confermate:**
   - Limite massimo di 6 movimenti distinti (`allMovements.length <= 6`, `DA-5`, `D4`).
   - Modello canonico `cardioMovements[]` verificato; proiezione legacy `cardioMovement` presente esclusivamente quando `cardioMovements.length === 1` e `undefined` per cardinalità 0 o >= 2 (`DA-6`).
   - Contratti di cardinalità esplicita, parziale e adattiva rigidamente rispettati; nessun fallback a 0 funzionali senza doppio opt-in (`D3`); rifiuto dei conflitti `cardioPolicy`.
   - Budget globale di validazione rigorosamente bloccato a `<= 64` tentativi; budget tuple a `<= 2.400` tuple emesse.
   - Piena serializzazione dei cardio e dei conteggi attesi nelle chiavi cache canoniche, con zero collisioni.
   - Nessuna chiave `cardioMovements`, `functionalCount`, `cardioCount` esportata negli schemi di persistenza `MetconConfig` o `MetconResultLog`.
3. **Analisi del gap G-10:**
   - La diluizione del budget nei profili condizionanti (es. `low_impact_aerobic`) **non costituisce un difetto strutturale o un bug di codice**, bensì un **compromesso architetturale documentato** derivante dal rispetto del vincolo non negoziabile `DA-1` (divieto assoluto di confronti numerici cross-partizione).
   - È stata tuttavia isolata una concreta **inefficienza di allocazione**: quando `cardioPolicy === 'prefer_if_available'`, 20 dei 64 tentativi di validazione (il 31,25% del budget) vengono consumati su partizioni a 0 cardio che vengono poi sistematicamente scartate dalla selezione discreta.
4. **Verdetto:** **VERIFIED & ACCEPTED (ARCHITECTURAL TRADE-OFF DOCUMENTED)**. Nessun file applicativo, test, tipo o configurazione è stato modificato in questa fase.

---

## 2. Commit e Baseline Esaminati

- **Workspace:** `/app/applet`
- **Ambiente runtime:**
  - Node.js: `v22.24.0`
  - npm: `10.9.9`
  - Vite: `v8.3.6`
  - Vitest: `v5.1.2`
  - TypeScript: `^7.0.2`
- **Condizioni ambientali documentate:**
  - `NO_GIT`: directory `.git` non presente nel container (`ls: cannot access '.git': No such file or directory`).
  - `NO_ESLINT_CONFIG`: assenza di configurazione ESLint; lo script `"lint"` in `package.json` delega a `tsc --noEmit`.
- **Stato baseline codice:**
  - Tutti i 4 file applicativi autorizzati in `MCP-2-C` (`src/utils/metconValidation.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconUiOptions.ts`, `src/components/MetconGeneratorModal.tsx`) presentano timestamp di modifica coerenti (`Dec 28 15:03 - 15:07`) e nessuna mutazione successiva.
  - La nuova suite `src/tests/metconGeneratorMultiMovement.test.ts` (24 test) è integrata ed eseguita regolarmente dal runner.
  - I file protetti (`src/types/metconEngine.ts`, `src/utils/intervalEngine.ts`, `src/utils/backupService.ts`, `src/data/defaultVariants.ts`, `src/data/navySealWorkouts.ts`, `src/utils/metconSemanticSnapshot.ts`) risultano intatti.

---

## 3. Risultati della Suite Completa

La sequenza di verifica dell'intero repository è stata eseguita senza filtri né omissioni.

### 3.1 `npx tsc --noEmit`
- **Comando:** `npx tsc --noEmit`
- **Exit code:** `0`
- **Output:** Nessun errore né warning di compilazione TypeScript.
- **Durata:** ~9 secondi.

### 3.2 `npx vitest run` (Suite completa)
- **Comando:** `npx vitest run`
- **Exit code:** `0`
- **File di test eseguiti:** **86 su 86** (100% superati).
- **Test complessivi:** **1.315 su 1.315** (100% superati, 0 falliti).
- **Durata:** `339.94s` (~5 minuti e 40 secondi).
- **Dettaglio suite critiche eseguite:**
  - `src/tests/metconGeneratorMultiMovement.test.ts`: 24/24 superati (`1.70s`).
  - `src/tests/metconEngineIntegration.test.ts`: 23/23 superati.
  - `src/tests/metconGeneratorM3281.test.ts`: 13/13 superati.
  - `src/tests/m2MetconContextAnalyzer.test.ts`: 22/22 superati (incluso Test H aggiornato).
  - `src/tests/metconHardFilter.test.ts`: 47/47 superati (inclusa asserzione cardio aggiornata).
  - `src/tests/metconIntervalPipeline.test.ts`: 31/31 superati.
  - `src/tests/metconSpaceGenerator.test.ts`: 55/55 superati.
  - `src/tests/metconCompositionSelector.test.ts`: 25/25 superati.
  - `src/tests/metconCompositionScorer.test.ts`: 39/39 superati.
  - `src/tests/backupService.test.ts`: 23/23 superati.
  - `src/tests/backupContextIntegration.test.tsx`: 6/6 superati.
- **Test falliti:** **0**.
- **Nota sulle correzioni FIX-5:** Entrambi i file di test legacy aggiornati al termine di `MCP-2-C` (`m2MetconContextAnalyzer.test.ts` e `metconHardFilter.test.ts`) sono stati eseguiti all'interno dell'intera suite senza alcun errore o regressione.

### 3.3 `npm run build` (Build di produzione e PWA)
- **Comando:** `npm run build`
- **Exit code:** `0`
- **Durata:** `2.23s`.
- **Moduli trasformati:** 1.952 moduli.
- **Artefatti generati:**
  - `dist/index.html` (2.61 kB)
  - `dist/manifest.webmanifest` (0.61 kB)
  - `dist/assets/index-BqfvCXw9.css` (134.63 kB)
  - `dist/assets/index-1yTcBA-T.js` (2,603.26 kB)
  - `dist/sw.js` (Service Worker PWA v2.0.0, precache 20 entries / 3.102 KiB)
  - `dist/workbox-afac4cd2.js`
- **Warning rilevati (preesistenti):**
  - Utilizzo di `__dirname` in `vite.config.ts:89:27` (deprecato in favore di `import.meta.dirname`).
  - Chunk JS principale > 500 kB (segnalazione standard per SPA monolitiche).

---

## 4. Verifica Architetturale MCP-2-C

La verifica del codice sorgente ha controllato punto per punto le invarianti architetturali imposte:

### 4.1 Modello multi-movimento
- **`cardioMovements[]` canonico:** Definito in `GeneratedMetconBase` (`src/utils/metconGenerator.ts:168`). Ogni proposta generata con successo popola questo array; nei fallimenti è sempre impostato a `[]`.
- **Proiezione legacy `cardioMovement`:** Realizzata tramite la funzione pura `deriveLegacySingleCardio()` (`src/utils/metconGenerator.ts:303-307`). Assegna `cardioMovements[0]` se e solo se `cardioMovements.length === 1`; restituisce rigorosamente `undefined` se `cardioMovements.length === 0` o `>= 2`.
- **Separazione e assenza di cardio in `functionalMovements[]`:** `validateGeneratedMetcon` e `validateIntervalGeneratedMetcon` (`src/utils/metconValidation.ts:1063-1067`, `1174-1194`) discriminano le varianti tramite `v.category === 'cardio' || v.primaryPattern === 'cyclic_cardio'`. Se un movimento cardio appare in `functionalMovements`, la validazione fallisce.
- **Unicità in `allMovements[]`:** Entrambi i validatori tracciano `seenVariantIds = new Set<string>()`. Eventuali duplicazioni generano errore hard di validazione (`src/utils/metconValidation.ts:1079`, `1363`).
- **Tetto di 6 movimenti:** Verificato da `seenVariantIds.size <= METCON_MAX_TOTAL_MOVEMENTS` (costante `6`) e `allMovements.length <= METCON_MAX_TOTAL_MOVEMENTS`.

### 4.2 Gestione della Cardinalità
- **Cardinalità esplicita:** Parametri `functionalCount` e `cardioCount` (tipo `MetconMovementCountValue = 0|1|2|3|4|5|6`) accettati e validati all'ingresso (`src/utils/metconGenerator.ts:253-254`).
- **Conflitti di `cardioPolicy` intercettati immediatamente:**
  - `cardioCount > 0` con `cardioPolicy === 'prohibited'` → `invalid_options` (`src/utils/metconGenerator.ts:4112`).
  - `cardioCount === 0` con `cardioPolicy === 'required'` → `invalid_options` (`src/utils/metconGenerator.ts:4126`).
  - `functionalCount === 0 && cardioCount === 0` → `invalid_options` (`src/utils/metconGenerator.ts:4099`).
  - `functionalCount + cardioCount > 6` → `invalid_options` (tramite `normalizeMetconGenerationRequest`).
- **Formati legacy:** Richiedono un minimo di 2 movimenti funzionali (`src/utils/metconValidation.ts:1314`). Richieste con `functionalCount` 0 o 1 vengono respinte con `invalid_options`.
- **INTERVAL cardio-only (`functionalCount = 0`):** Ammesso esclusivamente se entrambi i flag di opt-in `allowZeroFunctionals === true` e `allowCardioOnly === true` sono forniti (`src/utils/metconGenerator.ts:3025-3037`). In caso contrario, restituisce `invalid_options` senza fallback silenzioso.

### 4.3 Ricerca, Validazione e Cache
- **Budget tuple:** Limitato da `RUNTIME_MAX_TUPLES = 2400` (`src/utils/metconGenerator.ts:301`). Ogni partizione riceve al più `floor(remainingTupleBudget / remainingPartitions)`, e `mergeSpaceDiagnostics()` applica un clamp a 2.400.
- **Budget validazione:** Limitato da `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (`src/utils/metconGenerator.ts:123`). Il ciclo in `tryExecuteSinglePipelineSpec` si interrompe non appena `validationBudget.used >= 64`.
- **Chiavi canoniche di validazione:** `buildCanonicalMetconValidationKey()` serializza ordinatamente tutti i cardio in `crs:a:[...]`, include `expectedFunctionalCount`, `expectedCardioCount`, `requireCanonicalCardioMovements` e include solo le definizioni delle varianti effettivamente referenziate (`src/utils/metconGenerator.ts:893-960`). Nessuna collisione tra tuple con combinazioni cardio differenti.
- **Cache hits a costo zero:** Le risposte restituite da cache hit non incrementano `validationBudget.used` (`src/utils/metconGenerator.ts:1218-1240`).
- **Coerenza candidate/scoring/selection:** `selectScoredComposition()` riceve `ScoredCandidateEntry` e verifica che i variant ID corrispondano esattamente tra tupla candidata e risultato calcolato (`src/utils/metconCompositionSelector.ts:600-618`).

### 4.4 Formati
- **DA-5 per AMRAP, FOR TIME ed EMOM:** `allMovements` deve seguire rigorosamente l'ordine `[...cardioMovements, ...functionalMovements]` (`src/utils/metconValidation.ts:1370`).
- **D4 per INTERVAL:** `cardioMovements` riflette l'ordine effettivo delle stazioni in `allMovements` filtrato per tipo cardio (`src/utils/metconValidation.ts:1112-1127`).
- **D1-A per INTERVAL:** `allowConditional = false` forzato incondizionatamente (`src/utils/metconGenerator.ts:3023`). La richiesta di 4 cardio in full gym (`INTERVAL (0, 4)`) fallisce con `missing_cardio` senza mai ammettere le 11 varianti condizionali.
- **DA-7 per EMOM:** `resolveExactEmomPlansForDuration()` viene invocato per ciascuna partizione `(f, c)` con cardinalità complessiva `f + c` (`src/utils/metconGenerator.ts:1894-1901`).

---

## 5. Ricostruzione del Flusso del Budget e del Gap G-10

### 5.1 Pipeline della Generazione Adattiva
Quando l'utente richiede una generazione senza specificare `functionalCount` e `cardioCount` (es. `amrap` 12 minuti, `low_impact_aerobic`), il flusso opera come segue:

1. **Generazione delle partizioni ammissibili:**  
   Vengono generate tutte le coppie `(f, c)` con `f in [2..6]`, `c in [0..4]` e `f + c <= 6`.  
   Esistono esattamente **15 partizioni ammissibili**:
   - `c = 0`: (2,0), (3,0), (4,0), (5,0), (6,0) — 5 partizioni
   - `c = 1`: (2,1), (3,1), (4,1), (5,1) — 4 partizioni
   - `c = 2`: (2,2), (3,2), (4,2) — 3 partizioni
   - `c = 3`: (2,3), (3,3) — 2 partizioni
   - `c = 4`: (2,4) — 1 partizione
2. **Allocazione del budget tuple candidate (2.400 tuple):**  
   Ciascuna delle 15 partizioni riceve una quota di `2.400 / 15 = 160 tuple`. Lo space generator emette 160 tuple per ciascuna partizione.
3. **Costruzione della finestra di validazione (`buildValidationWindow`):**  
   Le tuple di ciascuna partizione vengono mescolate deterministicamente e poi **interfogliate a round-robin** (1 tupla dalla partizione 1, 1 dalla partizione 2, ..., 1 dalla partizione 15).
4. **Consumo del budget di validazione (64 tentativi):**  
   Il validatore cicla sull'array interfogliato:
   - Round 1 (1 tupla da ciascuna delle 15 partizioni): 15 tentativi consumati (cumulativo: 15).
   - Round 2 (1 tupla da ciascuna delle 15 partizioni): 15 tentativi consumati (cumulativo: 30).
   - Round 3 (1 tupla da ciascuna delle 15 partizioni): 15 tentativi consumati (cumulativo: 45).
   - Round 4 (1 tupla da ciascuna delle 15 partizioni): 15 tentativi consumati (cumulativo: 60).
   - Round 5 (1 tupla dalle prime 4 partizioni con cardio): 4 tentativi consumati (cumulativo: 64).  
   **Il budget globale di 64 tentativi si esaurisce.**
5. **Distribuzione effettiva dei 64 tentativi:**
   - Le prime 4 partizioni con cardio (`(2,1)`, `(2,2)`, `(2,3)`, `(2,4)`) ricevono **5 tentativi ciascuna** (totale: 20).
   - Le altre 6 partizioni con cardio (`(3,1)`, `(3,2)`, `(3,3)`, `(4,1)`, `(4,2)`, `(5,1)`) ricevono **4 tentativi ciascuna** (totale: 24).
   - Le 5 partizioni a zero cardio (`(2,0)`, `(3,0)`, `(4,0)`, `(5,0)`, `(6,0)`) ricevono **4 tentativi ciascuna** (totale: **20 tentativi**).

### 5.2 Il Paradosso di Allocazione
Per profili con `cardioPolicy === 'prefer_if_available'` (come `low_impact_aerobic`, `aerobic_endurance`, `metabolic_threshold`):
- Il validatore spende **20 tentativi su 64 (31,25%)** a validare composizioni a zero cardio.
- Immediatamente dopo, in `selectScoredComposition()`, la regola di affinità cardio soft binaria scarta tutte le partizioni con `c === 0` se esiste almeno una partizione con `c > 0`.
- Di conseguenza, **quei 20 tentativi non possono mai contribuire alla proposta finale**.

---

## 6. Risultati Sperimentali per Profilo e Seed

Sono state eseguite simulazioni sistematiche su 50 seed deterministici per ciascuno dei 4 profili target (`durationMin: 12`, `mode: standalone`, inventario `full_gym`).

### Tabella riassuntiva (50 seed per profilo)

| Profilo | Partizioni selezionate più frequenti | Zero-cardio selezionati | Distribuzione impatto cardio selezionato | Livello decisionale cross-partizione |
|---|---|---|---|---|
| `low_impact_aerobic` | `3:3` (9), `4:2` (9), `3:1` (8), `3:2` (5), `2:4` (5), `5:1` (5) | **0 / 50** (100% con cardio) | **Low: 65** (63,7%)<br>Moderate: 0<br>**High: 37** (36,3%) | `level_4_seeded_tie_break`: 50/50 (100%) |
| `aerobic_endurance` | `3:3` (9), `4:2` (9), `3:1` (8), `3:2` (5), `5:1` (5), `2:4` (5) | **0 / 50** (100% con cardio) | **Low: 70** (68,6%)<br>Moderate: 0<br>**High: 32** (31,4%) | `level_4_seeded_tie_break`: 50/50 (100%) |
| `strength_endurance` | `3:0` (10), `5:0` (7), `4:0` (6), `6:0` (4), `3:3` (5), `3:2` (3) | **27 / 50** (54,0% a 0 cardio) | Low: 23 (53,5%)<br>Moderate: 0<br>High: 20 (46,5%) | `level_4_seeded_tie_break`: 50/50 (100%) |
| `metabolic_threshold` | `3:3` (9), `4:2` (9), `3:1` (8), `3:2` (5), `2:4` (5), `5:1` (5) | **0 / 50** (100% con cardio) | **Low: 64** (62,7%)<br>Moderate: 0<br>**High: 38** (37,3%) | `level_4_seeded_tie_break`: 50/50 (100%) |

### Focus specifico: `low_impact_aerobic` (Generazione Adattiva vs Partizione Esplicita)
È stato condotto un test comparativo su 30 seed tra modalità adattiva (cardinalità libera) e modalità con partizione esplicita `(functionalCount: 2, cardioCount: 1)`:

- **Modalità Adattiva (30 seed):**
  - Cardio Low Impact: 35 (66,0%)
  - Cardio High Impact: 18 (34,0%)
  - Partizioni scelte: (4,1) × 7, (3,1) × 4, (5,1) × 4, (3,3) × 4, (3,2) × 4, (4,2) × 3, (2,3) × 2, (2,4) × 1, (2,2) × 1.
- **Modalità Esplicita `(2, 1)` (30 seed):**
  - Cardio Low Impact: 22 (73,3%)
  - Cardio High Impact: 8 (26,7%)
- **Modalità Esplicita su singolo seed controllato (test `metconEngineIntegration.test.ts:192`):**
  - Quando testato sul seed originario di regressione con partizione dedicata `(2, 1)`, il selettore Pareto intra-partizione produce **100% movimenti a basso impatto** (`skierg`, `camminata_affondi`, `farmer_walk`).

---

## 7. Analisi delle Cause del Fenomeno G-10

L'audit ha isolato tre fattori concorrenti che determinano l'emergere di cardio ad alto impatto in `low_impact_aerobic`:

### Causa 1 — Combinatoria e diluizione campionaria (Fattore principale)
Nel catalogo ufficiale `full_gym` esistono 10 varianti cardio:
- 4 varianti a basso impatto (`low`): `vogatore_metcon`, `air_bike`, `skierg`, `tapis_salita_camminata`.
- 6 varianti ad alto impatto (`high`): `tapis_roulant`, `curved_treadmill`, `shuttle_run_metcon`, `jump_rope_du`, `air_runner`, `corsa_libera`.

Quando viene generata una partizione con cardinalità cardio elevata (es. `c = 3`):
- Il numero di combinazioni possibili di 3 cardio su 9 candidati nel pool è $\binom{9}{3} = 84$.
- Il numero di combinazioni composte **esclusivamente** da cardio a basso impatto è $\binom{4}{3} = 4$.
- La probabilità che una tupla scelta a caso contenga solo cardio a basso impatto è appena $\frac{4}{84} \approx 4,76\%$.
- Poiché la partizione `(3, 3)` riceve solo **4 tentativi di validazione**, la probabilità che *almeno una* delle 4 tuple sia a basso impatto è solo $1 - (1 - 0,0476)^4 \approx 17,8\%$.
- **In oltre l'82% dei casi, tutte le 4 tuple validate nella partizione `(3, 3)` contengono almeno un cardio ad alto impatto.**

### Causa 2 — Il contratto vincolante `DA-1` sul tie-break cross-partizione
In accordo con `DA-1`, è **tassativamente vietato** confrontare i punteggi numerici 5D tra partizioni con diverso numero di movimenti. Di conseguenza:
- In `selectScoredComposition()`, tutti i candidati validi possiedono metadati completi (0 dimensioni mancanti) e provenienza Level 0.
- I Livelli 1, 2 e 3 non discriminano tra le partizioni.
- La preferenza cardio soft binaria scarta le 5 partizioni a zero cardio, lasciando **10 partizioni equivalenti**.
- Il Livello 4 effettua una **scelta casuale uniforme** (`Math.floor(prng() * surviving.length)`) tra le 10 partizioni.
- Una partizione con `c = 3` o `c = 4` ha esattamente la stessa probabilità (10%) di essere estratta rispetto alla partizione `(2, 1)`.
- Se viene estratta una partizione ad alto numero di cardio (dove non era stato possibile campionare tuple puramente low-impact per limiti di budget), il motore seleziona forzatamente una tupla con cardio ad alto impatto.

### Causa 3 — Natura soft della preferenza di stress
Il profilo `low_impact_aerobic` prescrive `preferredMaxJointImpact: 'low'` nelle `stressPreferences`.  
Nel modello di dominio di IronTrack:
- Le `stressPreferences` **non sono filtri hard di esclusione**.
- Un movimento ad alto impatto articolare subisce una penalità continua sul punteggio di stress (`baseScore -= prefViolations * 0.08` in `metconCompositionScorer.ts:726`), ma la tupla rimane ammissibile.
- Se la tupla offre un eccellente pattern motorio o coerenza temporale, entra legittimamente nella frontiera di Pareto intra-partizione.
- Non si tratta dunque di una violazione, ma dell'applicazione letterale del modello multi-criterio.

---

## 8. Confronto delle Quattro Alternative Architetturali

| Criterio | A — Budget Uniforme Attuale (Status Quo) | B — Allocazione Adattiva per Resa | C — Priorità Iniziale Partizioni | D — Strategia Ibrida (Baseline + Quota) |
|---|---|---|---|---|
| **Descrizione sintetica** | Budget ripartito uniformemente su tutte le 15 partizioni ammissibili (4-5 validazioni per partizione). | Assegnazione dinamica dei tentativi in base al tasso di successo della validazione per partizione. | Ordinamento delle partizioni basato sulla compatibilità a priori col profilo prima di allocare il budget. | Quota minima (es. 2 tentativi per partizione) + riserva assegnata alle partizioni con maggiore affinità di profilo. |
| **Vantaggi** | Massima semplicità, determinismo assoluto, zero bias di cardinalità, neutralità totale. | Evita di sprecare tentativi su partizioni che falliscono sistematicamente la validazione hard. | Concentra il budget sulle partizioni che soddisfano meglio i requisiti del profilo (es. più tentativi su cardio quando richiesto). | Garantisce che nessuna partizione ammissibile sia esclusa a priori, aumentando la profondità per le partizioni più promettenti. |
| **Svantaggi** | Diluizione su 15 partizioni; spreco di 20 tentativi su partizioni a 0 cardio per profili cardio-preferiti. | Può introdurre instabilità e favorire partizioni banali con combinazioni permissive rispetto a quelle ricche. | Rischio di creare bias impliciti verso specifiche cardinalità senza esplicita decisione di prodotto. | Maggiore complessità algoritmica e necessità di calibrare parametri (quota fissa vs quota variabile). |
| **Rischio di bias** | **Zero bias** (perfettamente simmetrico). | **Alto**: favorisce partizioni con minori vincoli strutturali. | **Medio/Alto**: penalizza a priori cardinalità elevate. | **Basso/Controllato**: preserva la copertura di tutte le cardinalità ammissibili. |
| **Determinismo** | Pienamente preservato (seedato). | Preservato se guidato da regole pure seedate. | Pienamente preservato. | Pienamente preservato. |
| **Complessità implementativa** | **Minima** (già implementata e collaudata). | **Alta**: richiede feedback loop tra validatore e generatore di spazio. | **Media**: richiede ordinamento euristico delle partizioni ammissibili. | **Media**: modifica circoscritta a `buildValidationWindow()`. |
| **Compatibilità Pareto 5D (`DA-1`)** | **100% conforme** (nessun confronto numerico cross-partizione). | Conforme a livello di selezione, ma altera la densità delle frontiere. | **100% conforme** (agisce sul budget di generazione, non sui punteggi di Pareto). | **100% conforme** (la selezione finale resta discreta multilivello). |
| **Compatibilità Budget 64** | Rigorosamente rispettata (`<= 64`). | Rispettata (`<= 64`). | Rispettata (`<= 64`). | Rispettata (`<= 64`). |
| **Impatto sulla latenza** | Ottimale (~1-2 ms per generazione). | Lieve overhead computazionale per tracking dinamico. | Trascurabile (< 0.1 ms). | Trascurabile (< 0.1 ms). |
| **Effetti sui profili** | `low_impact_aerobic` presenta ~34% cardio high impact in modalità puramente adattiva. | Comportamento eterogeneo a seconda della saturazione dei pool. | Aumenta la frequenza di cardio low-impact per `low_impact_aerobic` senza toccare le hard policy. | Bilancia qualità dello stimolo ed esplorazione delle cardinalità per tutti i profili. |

---

## 9. Raccomandazione Architetturale

Sulla base delle evidenze analitiche e sperimentali, la raccomandazione è formulata distinguendo con rigore tra:

1. **Difetto dimostrato (Bug): NESSUNO.**
   - Il codice rispetta ogni contratto architetturale (`DA-1`..`DA-7`, `D1-A`, `D2`, `D3`, `D4`).
   - Tutti i 1.315 test della suite passano.
   - La presenza occasionale di movimenti ad alto impatto in `low_impact_aerobic` è conforme alla definizione di `stressPreferences` come preferenza soft.
2. **Rischio plausibile / Inefficienza dimostrata: ESCLUSIONE TARDIVA DELLE PARTIZIONI A ZERO CARDIO.**
   - Quando `cardioPolicy === 'prefer_if_available'`, spendere 20 tentativi di validazione su partizioni a 0 cardio per poi scartarle deterministicamente al Livello 4 della selezione è una pura perdita di rendimento campionario.
3. **Compromesso progettuale: DILUIZIONE DELLA PROFONDITÀ CAMPIONARIA SU 15 PARTIZIONI.**
   - È la conseguenza diretta e inevitabile di voler esplorare tutte le cardinalità ammissibili rispettando il tetto invalicabile di 64 tentativi di validazione e il divieto di confrontare punteggi tra cardinalità diverse.

### Raccomandazione finale
- **Per la presente fase `MCP-2-C`:** **ACCETTARE E CHIUDERE LA FASE.**  
  Il sistema è stabile, performante, deterministico e pienamente conforme a tutte le decisioni approvate. Non è necessaria alcuna correzione di emergenza prima del rilascio su baseline GitHub.
- **Per una futura fase di ottimizzazione (es. `MCP-2-D` o `G-10 Formal Optimization`):**  
  Se e quando l'utente riterrà prioritario massimizzare l'aderenza qualitativa delle preferenze soft in modalità completamente adattiva, si raccomanda l'adozione dell'**Alternativa D (Strategia Ibrida)**, mirata esclusivamente a:
  1. Non allocare budget di validazione alle partizioni `c = 0` quando `cardioPolicy === 'prefer_if_available'` e sono presenti candidati cardio validi nel pool.
  2. Ridistribuire i 20 tentativi recuperati sulle partizioni con cardio (portando la profondità da 4 a ~6,4 tentativi per partizione).
  3. Pre-ordinare i candidati cardio all'interno di ciascuna partizione in base alla conformità con `stressPreferences` prima del campionamento, garantendo che le prime tuple testate contengano candidati a basso impatto.

---

## 10. Eventuali Difetti Residui

Nessun difetto P0, P1 o P2 residuo nel codice.  
Il sistema non presenta regressioni funzionali, corruzioni di dati o violazioni di contratti di persistenza.

---

## 11. Verifica Modifiche Repository (STRICT READ-ONLY)

In conformità con il vincolo `STRICT READ-ONLY` della fase `MCP-2-C-R1`:
- **Nessun file applicativo è stato modificato.**
- **Nessun test preesistente o creato in precedenza è stato modificato.**
- **Nessun tipo o contratto è stato alterato.**
- **Nessuna dipendenza è stata installata o rimossa.**
- **L'unico file creato nel repository è il presente report di verifica:**  
  `docs/audit/MCP-2-C-R1-post-implementation-verification-and-G10-report.md`.

Verifica di controllo dei file applicativi interessati da `MCP-2-C`:
```
src/components/MetconGeneratorModal.tsx     (Dec 28 15:04 - NON MODIFICATO)
src/tests/metconGeneratorMultiMovement.test.ts (Dec 28 15:11 - NON MODIFICATO)
src/utils/metconGenerator.ts              (Dec 28 15:07 - NON MODIFICATO)
src/utils/metconUiOptions.ts              (Dec 28 15:03 - NON MODIFICATO)
src/utils/metconValidation.ts             (Dec 28 15:07 - NON MODIFICATO)
```

---

## 12. Verdetto Finale

# VERDETTO: ACCEPTED (VERIFIED — READ-ONLY)

La fase `MCP-2-C` è verificata, stabile e pronta per l'approvazione e la sincronizzazione manuale su GitHub da parte dell'utente.  
L'osservazione architetturale G-10 è stata interamente sviscerata, dimostrata sperimentalmente e documentata come trade-off progettuale consapevole, con indicazione chiara delle opzioni di evoluzione futura.

**Stop obbligatorio:** In conformità con le istruzioni permanenti di IronTrack e le specifiche di fase, l'agente si arresta qui e attende le determinazioni dell'utente prima di qualsiasi attività successiva.

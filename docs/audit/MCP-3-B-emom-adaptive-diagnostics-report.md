# MCP-3-B — EMOM Adaptive Feasibility Diagnostics Report

**Fase:** `M.4.3.4-MCP-3-B`  
**Modalità:** CONTROLLED IMPLEMENTATION — STRICT SCOPE  
**Workspace:** `/app/applet`  
**Data:** 29 dicembre 2026  
**Baseline regole generatore:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (invariata)  
**Budget validazione globale:** `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (invariato)  
**Backup schema:** `BACKUP_SCHEMA_VERSION = 2` (invariato)

**Gate documentale preliminare (letto e verificato integralmente):**
- `docs/adr/ADR-M434-MCP-3-temporal-policy-decisions.md`
- `docs/audit/MCP-3-DA-R1-runtime-contract-and-decision-formalization-report.md`
- `docs/audit/MCP-0-decision-matrix-and-roadmap.md`
- `docs/audit/MCP-3-A-temporal-policy-implementation-report.md`

---

## 1. Riepilogo esecutivo

Corretta la diagnostica di infeasibilità temporale EMOM in `src/utils/metconGenerator.ts` (ramo `format === 'emom' && anyCandidatePartitionEvaluated && !anyExactEmomPlanFound`), sostituendo il calcolo basato sulla sola prima cardinalità (`sortedTargetFnCounts[0]`) con il tracciamento puntuale delle cardinalità effettivamente valutate (`funzionali`, `cardio` e `totali`).

Non sono stati introdotti nuovi tipi pubblici, nuovi moduli, modifiche al resolver matematico `resolveExactEmomPlansForDuration()`, modifiche al ceiling MCP-3-A (`35 min / 2100s`), warning UX per EMOM a 6 movimenti (`MCP-3-D`) né modifiche a file protetti.

Tutti i quality gate eseguibili sono stati superati:
- `npx tsc --noEmit`: exit `0`
- Suite EMOM mirata (3 file): exit `0` (`50/50` test superati)
- Suite completa Vitest: exit `0` (`86/86` file, `1328/1328` test superati, `+6` test rispetto ai `1322` di MCP-3-A)
- `npm run build`: exit `0` (Vite v8.3.6 + PWA v2.0.0 `generateSW`)

---

## 2. Problema diagnosticato e causa tecnica

Nel ramo di fallimento EMOM di `tryExecuteSinglePipelineSpec()` (`src/utils/metconGenerator.ts`, prima della modifica righe `1930–1943`), quando nessuna partizione valutata produceva un piano EMOM esatto (`anyCandidatePartitionEvaluated && !anyExactEmomPlanFound`), il messaggio diagnostico ricavava un solo numero scalare `reqCount`:

- usava sempre e soltanto `sortedTargetFnCounts[0]`;
- deduceva il cardio in modo statico (`explicitCardioCount`, altrimenti `1` se `baseCardioPolicy === 'required'`, altrimenti `0`), ignorando i valori di `c` effettivamente iterati in `cValues`;
- emetteva un messaggio del tipo `Impossibile comporre un EMOM esatto di ${durationMin} minuti con ${reqCount} movimenti e i parametri EMOM richiesti.`.

Questo produceva diagnosi incomplete o fuorvianti:
- in modalità adattiva (es. `functionalCount` omesso), dichiarava infattibile la sola prima cardinalità (es. `2` o `3`) anche quando il generatore aveva valutato tutte le partizioni fino a `6`;
- in presenza di cardio esplicito o adattivo (`prefer_if_available` / `required`), non distingueva movimenti totali, funzionali e cardio e poteva omettere cardinalità cardio realmente valutate (es. `c = 0, 1` su `functionalCount: 2` esplicito).

---

## 3. File modificati

| File | Tipo modifica | Motivazione |
|---|---|---|
| `src/utils/metconGenerator.ts` | Correzione mirata | Aggiunto helper privato puro `formatEmomInfeasibilityError()`, raccolti `evaluatedFunctionalCounts`, `evaluatedCardioCounts` e `evaluatedTotalCounts` strettamente nel ciclo `for (const c of cValues)` quando `format === 'emom'`, e sostituito `reqCount` basato su `sortedTargetFnCounts[0]` nella diagnostica `invalid_options`. |
| `src/tests/metconGeneratorM3281.test.ts` | Test di regressione e copertura MCP-3-B | Aggiunto il blocco `T10 — MCP-3-B: Diagnostica EMOM adattiva, distinzione errori e matrice 24 min` (6 test end-to-end e resolver), riusando `normalizeVariantMetconMetadata` da `src/utils/metconCatalog.ts` per filtrare le varianti cardio in modo canonico. |

### Deliverable documentale creato
- `docs/audit/MCP-3-B-emom-adaptive-diagnostics-report.md` (questo file).

### File intenzionalmente NON modificati
- `src/utils/metconTiming.ts` (`resolveExactEmomPlansForDuration` invariato: nessun difetto matematico dimostrato)
- `src/utils/metconDurationPolicy.ts` (ceiling MCP-3-A di 35 min / 2100s invariato e non duplicato)
- `src/utils/intervalEngine.ts`
- `src/utils/metconIntervalComposer.ts`
- `src/context/WorkoutContext.tsx` e tutti i componenti UI
- `src/utils/backupService.ts` e schema Backup V2 (`BACKUP_SCHEMA_VERSION = 2`)
- `src/data/defaultVariants.ts`, `catalogFingerprint`, WOD benchmark/predefiniti
- `reasons[]`, `temporalFeasibility.rationale`, Pareto 5D, budget `64`, limite `2400` tuple, `METCON_GENERATOR_RULES_VERSION`, `G-10`, `E1-SF`, `MCP-R4C`, `isActivatableLive`, `MCP-3-C`, `MCP-3-D`

---

## 4. Comportamento precedente e comportamento nuovo

| Scenario | Comportamento precedente | Comportamento nuovo |
|---|---|---|
| `11 min`, `alternating_station`, `60s`, cardio `prohibited`, `functionalCount` omesso | Dichiarava solo la prima cardinalità (`con 2 movimenti` oppure `con 3 movimenti`) | `Impossibile comporre un EMOM esatto di 11 minuti per le cardinalità valutate: 2, 3, 4, 5, 6 movimenti totali (funzionali: 2, 3, 4, 5, 6; cardio: 0) con i parametri EMOM richiesti.` (oppure `3, 4, 5, 6` se `nominalCount === 3`) |
| `11 min`, `alternating_station`, `cardioPolicy: 'required'`, `1` cardio nel pool, `functionalCount` omesso | Dichiarava solo `3` o `4` movimenti | Riporta i soli `funzionali` realmente valutati (fino a `5`; **`6` escluso** perché `6 + 1 > 6` non produce `cValues`) e `cardio: 1`, con i `totali` distinti |
| `11 min`, `alternating_station`, `60s`, `functionalCount: 2`, `cardioCount: 1` | `...con 3 movimenti e i parametri EMOM richiesti.` (nessuna distinzione funzionali/cardio) | `Impossibile comporre un EMOM esatto di 11 minuti con 3 movimenti totali (funzionali: 2; cardio: 1) e i parametri EMOM richiesti.` |
| `11 min`, `alternating_station`, `60s`, `functionalCount: 2`, `prefer_if_available`, `1` cardio | `...con 2 movimenti...` (nascondeva `(2, 1)`) | `Impossibile comporre un EMOM esatto di 11 minuti per le cardinalità valutate: 2, 3 movimenti totali (funzionali: 2; cardio: 0, 1) con i parametri EMOM richiesti.` |
| `11 min`, `alternating_station`, `60s`, `cardioCount: 2`, `functionalCount` omesso | Dichiarava solo `4` o `5` movimenti | Riporta `cardio: 2`, `funzionali` fino a `4` (mai `5`/`6`) e i `totali` `4, 5, 6` (o `5, 6`) |
| Piano EMOM esatto esiste ma mancano candidati funzionali o cardio, o fallisce il prefilter unità secondi | `insufficient_candidates` / `missing_cardio` | **Invariato:** nessuna falsa diagnosi temporale (`invalid_options`) |

---

## 5. Logica diagnostica adottata

1. Dentro `tryExecuteSinglePipelineSpec()` vengono inizializzati tre `Set<number>` locali (`evaluatedFunctionalCounts`, `evaluatedCardioCounts`, `evaluatedTotalCounts`).
2. I tre insiemi vengono popolati **esclusivamente** dentro `for (const c of cValues)` quando `format === 'emom'`, nello stesso esatto punto in cui `anyCandidatePartitionEvaluated = true` e immediatamente prima della chiamata a `resolveExactEmomPlansForDuration()`. Di conseguenza:
   - nessuna cardinalità non valutata (es. `f = 6` con `c >= 1` richiesto) può entrare nel messaggio;
   - nessuna cardinalità effettivamente valutata viene omessa.
3. `formatEmomInfeasibilityError()` (helper privato locale, non esportato) ordina numericamente in senso crescente tutti e tre i set (`(a, b) => a - b`), garantendo messaggi:
   - strettamente deterministici e indipendenti dall'ordine del catalogo;
   - privi di ambiguità su eventuali gap (elencando esplicitamente i valori interi effettivamente valutati; poiché il massimo è `6`, ogni lista ha al più 5 valori);
   - chiari nella distinzione tra `movimenti totali`, `funzionali` e `cardio`, con forma singola dedicata quando è stata valutata un'unica partizione `(f, c)` e forma aggregata quando ne sono state valutate più di una.
4. La precedenza tra `invalid_options`, `missing_cardio` e `insufficient_candidates`, così come la semantica di `anyExactEmomPlanFound` e `runControlledFallbackForFormat()`, resta completamente invariata.

---

## 6. Matrice dei casi verificati

| Caso | Parametri chiave | Esito verificato |
|---|---|---|
| Adattivo multi-cardinalità (start `f=2` e `f=3`) | `11'`, `alternating_station`, `60s`, `prohibited`, `functionalCount` omesso | `invalid_options`, elenca `2, 3, 4, 5, 6` oppure `3, 4, 5, 6` + `cardio: 0` |
| Esclusione cardinalità non valutate (`f=6` con `1` cardio) | `11'`, `alternating_station`, `required`, pool con solo `air_bike` | `invalid_options`, `cardio: 1`, `funzionali` fino a `5` (assenza verificata di `6`) |
| Singola partizione esplicita `2F + 1C` | `11'`, `alternating_station`, `60s`, `f=2`, `c=1` | `invalid_options`, messaggio esatto `3 movimenti totali (funzionali: 2; cardio: 1)` |
| `f=2` esplicito + cardio adattivo (`1` cardio) | `11'`, `alternating_station`, `60s`, `prefer_if_available` | `invalid_options`, messaggio esatto `2, 3 movimenti totali (funzionali: 2; cardio: 0, 1)` |
| `c=2` esplicito + `f` adattivo | `11'`, `alternating_station`, `60s`, `c=2` | `invalid_options`, `cardio: 2`, `funzionali` fino a `4` (assenza `5`/`6`), `totali` `4, 5, 6` o `5, 6` |
| Piano esatto presente, pochi funzionali | `12'`, `alternating_station`, `60s`, `f=3`, solo 2 varianti funzionali | `insufficient_candidates`, nessun messaggio temporale |
| Piano esatto presente, cardio mancante | `12'`, `alternating_station`, `60s`, `f=2`, `required`, 0 cardio | `missing_cardio`, nessun messaggio temporale |
| Piano esatto presente, fallimento prefilter `secondi` | `11'`, `all_movements`, `30s`, `f=2`, `required`, `plank_isometrico` (min `20s > 10s/mov`) | `insufficient_candidates`, nessun messaggio temporale |
| `alternating_station`, `24 min`, `3` movimenti | Resolver + end-to-end su `60s`, `30s`, `120s` | **Fattibile:** `60s×8r (24 int)`, `30s×16r (48 int)`, `120s×4r (12 int)`, tutti `1440s` (`complete`) |
| `alternating_station`, `24 min`, `6` movimenti | Resolver + end-to-end su `60s`, `30s`, `120s` | **Fattibile:** `60s×4r (24 int)`, `30s×8r (48 int)`, `120s×2r (12 int)`, tutti `1440s` (`complete`) |
| Compatibilità ceiling MCP-3-A `35 min` | `35'` (`5` mov `alt 60s`), `36'` (`6` mov `alt 60s`), resolver diretto `40'` (`4` mov `alt 60s`) | `35'` → `complete` (`2100s`); `36'` → `invalid_options` (`35 minuti`); resolver `40'` → `1` piano (`2400s`) |
| Determinismo diagnostico | Stesso seed, catalogo originale vs invertito, spy su `Math.random` | Identico `status` e identica stringa `error`, `Math.random` mai invocato |

---

## 7. Test aggiunti

Tutti i 6 nuovi test sono in `src/tests/metconGeneratorM3281.test.ts` (`describe('T10 — MCP-3-B: Diagnostica EMOM adattiva, distinzione errori e matrice 24 min', ...)`):
1. `riporta tutte le cardinalità effettivamente valutate in modalità adattiva (non solo sortedTargetFnCounts[0])`
2. `esclude cardinalità non valutate e distingue movimenti totali, funzionali e cardio`
3. `preserva la distinzione tra invalid_options, missing_cardio e insufficient_candidates (nessuna falsa diagnosi temporale)`
4. `conferma la fattibilità esatta per alternating_station 24 minuti con 3 e 6 movimenti (intervalli 60s, 30s, 120s)`
5. `resta compatibile con il ceiling MCP-3-A di 35 minuti senza limitare il resolver matematico generale`
6. `produce messaggi diagnostici deterministici e indipendenti dall ordine varianti e da Math.random`

Nota di sviluppo: durante la prima esecuzione del nuovo test erano presenti due riferimenti a proprietà inesistenti su `MetconExerciseMetadata` nella fixture locale (`v.metconMetadata?.category` e `v.metconMetadata?.primaryPattern`), corretti riutilizzando il campo reale `v.category` e l'helper canonico `normalizeVariantMetconMetadata(v).primaryPattern`. Nessun errore nel codice applicativo `src/utils/metconGenerator.ts`.

---

## 8. Risultati delle verifiche finali

| Comando | Exit code | Esito e dettagli |
|---|---|---|
| `npx tsc --noEmit` | `0` | Nessun errore TypeScript (0 output). |
| `npx vitest run src/tests/metconGeneratorM3281.test.ts src/tests/metconEmomModes.test.tsx src/tests/metconEmomChelseaR2.test.tsx` | `0` | `3 passed (3)` file, `50 passed (50)` test, durata `17.29s` (`M3281`: `19`, `EmomModes`: `21`, `EmomChelseaR2`: `10`). |
| `npx vitest run` | `0` | `86 passed (86)` file, `1328 passed (1328)` test, durata `301.56s` (output centrale troncato dal buffer terminale; riepilogo finale completo verificato). |
| `npm run build` | `0` | `vite v8.3.6`, `1952` moduli trasformati, build in `2.58s`, `PWA v2.0.0` `generateSW`, `precache 20 entries (3107.34 KiB)`, generati `dist/sw.js` e `dist/workbox-afac4cd2.js`. |

### Warning preesistenti (fuori scope)
1. Vite native config warning su `__dirname` in `vite.config.ts:89:27`.
2. Vite reporter warning: chunk `dist/assets/index-D4bzssZ5.js` (`2,608.20 kB`, gzip `632.72 kB`) superiore a `500 kB`.

### Limitazioni ambientali dichiarate
- **`NO_GIT`:** directory `.git` assente in `/app/applet`; nessun `git diff` eseguito né dichiarato.
- **`NO_ESLINT_CONFIG`:** `npm run lint` (`package.json:11`) esegue `"tsc --noEmit"` e **non** un linter ESLint reale.
- Nessuna verifica manuale in browser reale né installazione PWA su dispositivo fisico eseguita in questa fase.

---

## 9. Invarianti architetturali preservate

- `resolveExactEmomPlansForDuration()` rimane l'unica fonte di verità matematica, priva di clamp e priva di limiti hardcoded a 35 minuti.
- Ceiling MCP-3-A (`35 min / 2100s`) attivo esclusivamente nella policy/generatore (`src/utils/metconDurationPolicy.ts` e punti di ingresso già integrati).
- Nessuna modifica a `METCON_GENERATOR_RULES_VERSION` (`2.3.0`), `catalogFingerprint`, `BACKUP_SCHEMA_VERSION` (`2`), Pareto 5D, budget `64`, limite `2400` tuple, `reasons[]`, `temporalFeasibility.rationale`, `intervalEngine.ts`, `WorkoutContext.tsx` o UI.
- Nessun `isActivatableLive`, nessuna anticipazione di `MCP-3-C` o `MCP-3-D`.
- Nessuna regressione su tutti gli 86 file di test esistenti.

---

## 10. Eventuali problemi residui e raccomandazioni

- **Osservazione sul loop di enumerazione `f` in `tryExecuteSinglePipelineSpec()`:** il controllo preliminare alla riga `1794` verifica `pools.functionalCandidates.length < sortedTargetFnCounts[0]`, ma il ciclo `for (const f of sortedTargetFnCounts)` non filtra individualmente `f > pools.functionalCandidates.length`. In `MCP-3-B` il ciclo è stato intenzionalmente lasciato invariato per evitare di alterare la semantica di `anyExactEmomPlanFound` (es. distinguere `insufficient_candidates` da `invalid_options` quando un piano esatto esiste per una cardinalità superiore alla dimensione del pool) e i set diagnostici riportano fedelmente ogni `(f, c)` realmente valutato dal resolver. Se in una futura fase si volesse vincolare anche `f <= pools.functionalCandidates.length`, andrà deciso esplicitamente con test dedicati sul confine `invalid_options` vs `insufficient_candidates`.
- **Fasi successive differite (NON avviate):**
  - `MCP-3-C` (allineamento `isPersistableToRoutine` a `toMetconConfig()`, senza `isActivatableLive`);
  - `MCP-3-D` (nota informativa non bloccante per EMOM `all_movements` a 6 movimenti e verifica diagnostica UI);
  - `B-1` (enforcement live `timeCapSec` su `INTERVAL`), `E1-SF`, `MCP-R4C`, `G-10`, `MCP-4`.

# M.4.3.4-R5.2.2-C — Interval Validation, Cache Key, Global Budget 64 & D2 Temporal Contract (Implementation Report)

**Fase:** `M.4.3.4-R5.2.2-C`  
**Modalità:** `ACT — CONTROLLED IMPLEMENTATION`  
**Workspace:** `/app/applet`  
**Progetto:** IronTrack / `diariopalestra`  
**Documenti vincolanti di riferimento:**
- `docs/audit/R5-2-2-integration-preimplementation-analysis.md`
- `docs/audit/R5-2-2-B-hard-filter-adapter-mono-cardio-report.md`  
**Baseline precedente:** `M.4.3.4-R5.2.2-B — COMPLETED — ACCEPTED` (`83/83` file, `1197/1197` test)  
**Verdetto finale:** **`R5.2.2-C COMPLETED — ACCEPTED`**

---

## 1. Baseline, stato ambiente e perimetro

| Voce | Valore verificato |
|---|---|
| Workspace | `/app/applet` |
| Baseline TypeScript pre-modifica | `npx tsc --noEmit` → exit **`0`** (`BASELINE_TSC_EXIT=0`) |
| Suite test post-`R5.2.2-B` | `83/83` file, `1197/1197` test |
| Suite test post-`R5.2.2-C` | **`84/84` file, `1208/1208` test** (`+1` nuovo file di test, `+11` nuovi test) |
| TypeScript post-modifica | `npx tsc --noEmit` → exit **`0`** |
| Build di produzione + PWA | `npm run build` (`vite v8.3.6` + `PWA v2.0.0 generateSW`) → exit **`0`** |
| Git | **`NO_GIT`** (`.git` assente; nessuna operazione Git eseguita; diff Git non ispezionato) |
| ESLint | **`NO_ESLINT_CONFIG`** (assenza di `eslint.config.*`/`.eslintrc*`; `package.json` mappa `"lint": "tsc --noEmit"`, quindi TypeScript non viene confuso con ESLint) |
| Sottofasi successive | `R5.2.2-D..F` e `R5.3` **non iniziate** |

---

## 2. File creati, modificati ed eliminati

### 2.1 File di produzione modificati (2 file — stretto perimetro C)

| File | Motivazione |
|---|---|
| `src/utils/metconGenerator.ts` | Estesi i contratti in memoria **D2** (`MetconRuntimeValidationFormat`, `GeneratedMetconBase`, `LegacyGeneratedMetcon`, `IntervalGeneratedMetcon`, `AnyGeneratedMetcon`, `isIntervalGeneratedMetcon`, `isLegacyGeneratedMetcon`, mantenendo `GeneratedMetcon extends LegacyGeneratedMetcon` per compatibilità sincrona fino a `R5.2.2-E`). Estesa `buildCanonicalMetconValidationKey()` con namespace collision-free `v2|interval|...` lasciando `v1|...` byte-identico sui formati legacy. Estratti ed esportati `ValidationBudgetState`, `createGlobalValidationBudget()`, `getGlobalBudgetDiagnosticsFields()` e `validateCandidateWithGlobalBudget()` per applicare il budget globale unico da `64` tentativi su `amrap | for_time | emom | interval` senza alcun secondo budget o reset. |
| `src/utils/metconValidation.ts` | Esteso `MetconValidationContext` con `expectedFormat?: MetconRuntimeValidationFormat`, `intervalOptions?: MetconIntervalOptions`, `precomputedIntervalPlan?: IntervalExecutionPlan`. Implementato il ramo dedicato `type === 'interval'` (`validateIntervalGeneratedMetcon()`, `verifyPrecomputedIntervalPlanMatchesSequence()`, `validateIntervalDurationSummaryMatch()`, `validateIntervalOptionsCoherence()`) con supporto `N >= 1`, mono-cardio (D3), cardio in qualsiasi indice `0..N-1` (D4), nullabilità D2 (zero sentinelle `0`, zero promozione durata parziale/cap, zero invenzione `timeCapSec`), riuso del piano pre-calcolato senza reinvocare `buildIntervalExecutionPlan()`, coerenza `intervalOptions`, hard filter D1-A (`format: 'interval'`) e unicità `variantId` / `redundancyGroup`. Mantenuta intatta la validazione legacy `amrap`/`for_time`/`emom`, con rifiuto esplicito di `intervalSequence` su formati legacy. |

### 2.2 File di test creati/modificati (3 file)

| File | Variazione | Copertura aggiunta |
|---|---|---|
| `src/tests/metconIntervalPipeline.test.ts` | **Creato** (`+9` test) | Validazione dedicata `type === 'interval'`: `N=1` mono-cardio, `evaluable`/`partially_evaluable`/`not_evaluable`, cardio in indici `0`, `1`, `N-1` (D4), riuso di `precomputedIntervalPlan` (spy `0` chiamate vs `1` chiamata quando assente + rifiuto piani manomessi), rifiuti D2 (`0`, promozione parziale/cap, cap inventato, `targetDurationSec`, campi EMOM spuri), D1-A hard filter & unicità (`vogatore_metcon`, `front_squat`, duplicati, `redundancyGroup`), mismatch `desiredDurationSec` e `prescriptionUnitMode`, `intervalSequence` su legacy, discrimination `AnyGeneratedMetcon`, budget globale unico `64` condiviso tra tutti e `4` i formati con blocco pre-validazione al `65°` tentativo e cache hit esenti da consumo budget. |
| `src/tests/metconGeneratorDeterminism.test.ts` | Modificato (`+1` test, sez. `9.8`) | Invarianza `v1|` per formati legacy, namespace `v2|interval|` privo di collisioni su `repeatMode`, `restMode`, `rounds`, `stationRoundsByVariantId`, `restAfterSec`, `restAfterByVariantId`, `restAfterSequenceSec`, `restBetweenRoundsSec`, `includeFinalRest`, `prescriptionUnitMode`, `timeCapSec`, `precomputedIntervalPlan` manomesso, e indipendenza dall'ordine delle chiavi delle mappe (`cacheHit: true`). |
| `src/tests/metconTemporalPrescriptionG04.test.ts` | Modificato (`+1` test, sez. `4`) | Invarianza numerica legacy (`durationMin`/`timeCapSec` positivi su `emom`, rifiuto di `0` e `null`) vs contratto temporale D2 `interval`. |

### 2.3 File creati di documentazione (1 file)

- `docs/audit/R5-2-2-C-validation-cache-budget-d2-report.md`

### 2.4 File eliminati

Nessuno.

---

## 3. Dettaglio tecnico e aderenza alle decisioni D1–D6

### 3.1 Ramo `type === 'interval'` in `validateGeneratedMetcon()` (C.1)

- **Struttura & D3 / D4:** accetta `allMovements.length >= 1`, incluso mono-cardio (`functionalMovements: []`). Il movimento cardio (se presente) è ammesso in **qualsiasi** posizione `0..N-1` di `allMovements` e `intervalSequence.stations`; verifica la corrispondenza 1:1 con le stazioni ordinate per `order`, rifiuta cardio classificato erroneamente in `functionalMovements` e verifica `cardioPolicy` (`required` / `prohibited` / `optional`).
- **Piano pre-calcolato senza ricalcolo:** quando `context.precomputedIntervalPlan` è presente, `verifyPrecomputedIntervalPlanMatchesSequence()` controlla strutturalmente `effectiveIncludeFinalRest`, `durationSummary`, `stationSlots` e ogni singolo `step` (`kind`, `durationSec`, `restReason`, `isFinalRest`, `stationId`, `stationOrder`, `roundNumber`, `totalRounds`, `stationRepetition`, `totalStationRepetitions`, `stationResultIndex`, `movements`) **senza** chiamare `buildIntervalExecutionPlan()`. Solo quando `precomputedIntervalPlan` è `undefined` viene invocato `buildIntervalExecutionPlan(seq)`. Piani manomessi vengono rifiutati esplicitamente.
- **Nullabilità D2 rigorosa:** rifiuta `0`, `NaN`, `Infinity`, `<= 0` sia su `durationMin` sia su `timeCapSec`. Richiede `durationMin === prescribedDurationSec / 60` quando `durationEvaluability === 'evaluable'` e impone strettamente `durationMin === null` quando `durationEvaluability === 'partially_evaluable'` o `'not_evaluable'` (nessuna promozione di `deterministicKnownDurationSec` o `timeCapSec`).
- **Coerenza `intervalOptions`:** verifica `repeatMode`, `restMode`, `rounds`, `includeFinalRest`, `restAfterSequenceSec`, `restBetweenRoundsSec`, `restAfterSec` / `restAfterByVariantId`, `stationRoundsByVariantId`, `prescriptionUnitMode`, `desiredDurationSec`, `timeCapSec` esplicito (vieta `timeCapSec` inventato e vieta l'alias `targetDurationSec`).
- **Hard filter D1-A:** valida tutte le varianti tramite `evaluateCandidateHardConstraints(variant, { ...hardFilterContext, format: 'interval', allowConditional })` e impone unicità di `variantId` e `redundancyGroup`.

### 3.2 Contratto D2 e confine di compatibilità fino a `R5.2.2-E` (C.2)

Come previsto dalla Sezione 15 di `docs/audit/R5-2-2-integration-preimplementation-analysis.md`:
- Sono esportati `LegacyGeneratedMetcon`, `IntervalGeneratedMetcon` (`durationMin: number | null`, `timeCapSec: number | null`, campi effimeri composer/timing/feasibility) e `AnyGeneratedMetcon = LegacyGeneratedMetcon | IntervalGeneratedMetcon`.
- `GeneratedMetcon` continua temporaneamente a estendere `LegacyGeneratedMetcon` affinché i consumer e gli adapter `toMetconConfig()` / `toMetconResultLog()` (di competenza esclusiva di **`R5.2.2-E`**) non vengano modificati anticipatamente. La conversione pubblica di `GeneratedMetcon` avverrà in sincronia in `R5.2.2-E`.

### 3.3 Chiave canonica `buildCanonicalMetconValidationKey()` (C.3)

- **Legacy (`amrap` / `for_time` / `emom` senza `expectedFormat === 'interval'` né `intervalSequence` spuria):** emette esattamente il formato `v1|${headerKey}|cr:...|fn:...|all:...|${baseContextKey}` invariato.
- **Interval (`v2|interval|...`):** serializza in forma canonica deterministica (ordinamento lessicografico delle chiavi per oggetti/mappe quali `stationRoundsByVariantId` e `restAfterByVariantId`) `intervalSequence`, `intervalOptions`, `timingContract`, `intervalDurationSummary`, `temporalFeasibility` e `precomputedIntervalPlan`.

### 3.4 Budget globale unico `64` (C.4)

- `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` è il solo tetto globale condiviso tra tutti i formati runtime (`amrap`, `for_time`, `emom`, `interval`).
- `validateCandidateWithGlobalBudget()` controlla `validationBudget.used >= validationBudget.maxAttempts` **prima** di validare, incrementa `used` esclusivamente su cache miss (`!cacheHit`) e non resetta mai il contatore al cambio formato.

---

## 4. Verifiche eseguite, comandi e risultati reali

| Controllo | Comando esatto | Exit | Risultato |
|---|---|---:|---|
| Baseline TypeScript pre-edit | `npx tsc --noEmit` | `0` | Nessun errore |
| Baseline Vitest mirato pre-edit | `npx vitest run src/tests/metconGeneratorDeterminism.test.ts src/tests/metconTemporalPrescriptionG04.test.ts src/tests/metconFormatsAndTiming.test.tsx src/tests/metconIntervalR4.test.tsx src/tests/metconIntervalComposer.test.ts` | `0` | `5/5` file, `82/82` test |
| TypeScript finale post-edit | `npx tsc --noEmit` | `0` | Nessun errore |
| Vitest mirato post-edit | `npx vitest run src/tests/metconIntervalPipeline.test.ts src/tests/metconGeneratorDeterminism.test.ts src/tests/metconTemporalPrescriptionG04.test.ts src/tests/metconFormatsAndTiming.test.tsx src/tests/metconIntervalR4.test.tsx src/tests/metconIntervalComposer.test.ts` | `0` | `6/6` file, `93/93` test (`13.52s`) |
| Suite completa Vitest | `npx vitest run` | `0` | **`84/84` file, `1208/1208` test** (`276.94s`) |
| Build di produzione + PWA | `npm run build` | `0` | Vite `v8.3.6` (`1951` moduli in `2.11s`), PWA `v2.0.0 generateSW` (`20` entries, `3039.39 KiB`, `dist/sw.js` e `dist/workbox-afac4cd2.js` generati). Warning chunk size Vite pre-esistente (`> 500 kB`). |
| Check ambiente Git / ESLint | `test -d .git && echo HAS_GIT \|\| echo NO_GIT; ls -la eslint* .eslintrc* 2>/dev/null \|\| echo NO_ESLINT_CONFIG` | `0` | `NO_GIT`, `NO_ESLINT_CONFIG` |

---

## 5. Invarianti preservate e limitazioni dichiarate

### 5.1 Invarianti preservate
- `defaultVariants.ts`, `catalogFingerprint`, snapshot `S1-R`, `formulaVersion: 1`, `VALID_ALLOWED_FORMATS` e `backupService.ts` non modificati.
- Nessuna modifica anticipata a `generateRandomMetcon()` per cablaggio `'interval'` (`R5.2.2-D`) né a `toMetconConfig()` / `toMetconResultLog()` / UI (`R5.2.2-E..F`).
- Nessuna dipendenza aggiunta; nessun `Math.random()` nel core; zero sentinelle `0`; zero `any` o cast forzati nel codice di produzione.

### 5.2 Limitazioni della verifica
- `NO_GIT`: diff Git non verificabile via VCS.
- `NO_ESLINT_CONFIG`: controllo sintassi/tipi eseguito tramite `tsc --noEmit` (`npm run lint`), non tramite ESLint separato.
- Verifica manuale in browser/device PWA non eseguita in questa fase (solo verifica build + Workbox SW generation).

---

**Prossimo passo consentito solo su approvazione esplicita dell'utente:** `M.4.3.4-R5.2.2-D` (Wiring controllato della generazione `'interval'` in `metconGenerator.ts` con supporto opt-in mono-cardio `allowZeroFunctionals` nel composer/pipeline).

---

## 6. R1 — Cache Lookup Before Budget Enforcement

**Verdetto tecnico R1:** **`R5.2.2-C-R1 — COMPLETED`**  
*(L'accettazione formale della fase C resta riservata alla revisione indipendente successiva.)*

### 6.1 Descrizione del finding originale
In `validateCandidateWithGlobalBudget()` (`src/utils/metconGenerator.ts`), il controllo preventivo:
```ts
if (validationBudget.used >= validationBudget.maxAttempts) { ... }
```
veniva eseguito **prima** della consultazione della `validationCache`. Di conseguenza, quando il budget globale aveva raggiunto il limite di `64` tentativi (`validationBudget.used === 64`), una nuova richiesta per un candidato già validato e presente in cache veniva erroneamente bloccata come budget esaurito anziché restituire l'esito già memorizzato.

### 6.2 Causa tecnica
La precedente interfaccia `MetconValidationCache` esponeva unicamente `validate(candidate, context)`, che combinava in un unico metodo ricerca cache ed esecuzione di `validateGeneratedMetcon()` + memorizzazione su miss. Per evitare che una cache miss potesse validare oltre il tetto di `64`, `validateCandidateWithGlobalBudget()` eseguiva il blocco sul budget prima ancora di interrogare la cache, rendendo irraggiungibili le cache hit una volta raggiunto `used === maxAttempts`.

### 6.3 Architettura della correzione
Senza duplicare la costruzione della chiave canonica né introdurre una seconda cache o nuovi contatori:
1. In `createMetconValidationCache()` (`src/utils/metconGenerator.ts`) è stata estratta la funzione interna unica `resolveKey(candidate, context)`.
2. `MetconValidationCache` è stata estesa con due operazioni atomiche separate che condividono la stessa `entries: Map<string, ...>` e `resolveKey`:
   - `lookupCached(candidate, context): MetconValidationCacheLookup`: esegue una ricerca esclusivamente cache-only (incrementa `hits` su hit; nessun side effect né creazione entry su miss).
   - `storeValidationResult(key, result)`: memorizza l'esito della validazione effettiva (incrementando `misses` e scrivendo su `entries` solo per `key !== null`, oppure `uncacheableUniqueCalls`).
3. `validationCache.validate(candidate, context)` delega a `lookupCached` → `metconValidation.validateGeneratedMetcon` → `storeValidationResult`, mantenendo retrocompatibilità totale.
4. `validateCandidateWithGlobalBudget()` implementa la sequenza esplicita in 5 passi:
   - Passo 1: `lookupCached()` (se hit, restituisce subito l'esito cached — valido o invalido — con `cacheHit: true`, `consumedValidationAttempt: false`, `budgetExhaustedBeforeValidation: false`, anche quando `used === 64` o `exhausted === true`).
   - Passo 2: verifica `validationBudget.used >= validationBudget.maxAttempts` **solo su cache miss** (se esaurito, imposta `exhausted = true` e ritorna bloccato senza validare e senza scrivere nella cache).
   - Passo 3: esegue `metconValidation.validateGeneratedMetcon(candidate, validationContext)`.
   - Passo 4: incrementa una sola volta `validationBudget.used` e `validationBudget.attemptsByFormat[format]`.
   - Passo 5: chiama `validationCache.storeValidationResult(cachedLookup.key, validation)`.

### 6.4 Differenze rispetto al flusso precedente

| Situazione | Flusso precedente (C iniziale) | Flusso corretto (C-R1) |
|---|---|---|
| Cache hit con `used < 64` | Restituito dalla cache, nessun consumo | Identico: restituito dalla cache, nessun consumo |
| Cache hit con `used === 64` | **Bloccato erroneamente prima della cache** | **Restituito dalla cache** (`cacheHit: true`, `consumedValidationAttempt: false`, `budgetExhaustedBeforeValidation: false`), anche dopo `exhausted === true` e per esiti invalidi cached |
| Cache miss con `used < 64` | Valida 1 volta, consuma 1, memorizza | Identico: valida 1 volta, consuma 1, memorizza |
| Cache miss con `used === 64` | Bloccato senza validare | Identico: bloccato prima di validare, nessuna chiamata a `validateGeneratedMetcon()`, nessuna entry cache creata |

### 6.5 Descrizione dei test A–E (`src/tests/metconIntervalPipeline.test.ts`)
- **Test A (`Test A: restituisce cache hit (anche per esito invalido) con budget globale a 64 senza validare né incrementare`):** valida e memorizza un candidato valido e uno invalido (`durationMin: 0`), satura il budget esattamente a `64` con 62 altri candidati distinti, poi con spy su `validateGeneratedMetcon` richiede il candidato valido a `used === 64`, provoca `exhausted = true` tramite una miss distinta, e richiede infine il candidato invalido cached verificando `cacheHit === true`, `consumedValidationAttempt === false`, `budgetExhaustedBeforeValidation === false`, zero chiamate al validatore e `budget.used === 64`.
- **Test B (`Test B: blocca cache miss con budget a 64 senza invocare validateGeneratedMetcon né creare entry in cache`):** con `budget.used === 64`, richiede un candidato non presente in cache verificando `ok: false`, `budgetExhaustedBeforeValidation: true`, `consumedValidationAttempt: false`, `cacheHit: false`, zero chiamate a `validateGeneratedMetcon()`, `budget.used === 64` e `cache.getStats()` / `lookupCached()` invariati (nessuna entry creata).
- **Test C (`Test C: più cache hit successive non incrementano mai validationBudget.used`):** esegue `1` validazione reale (`used === 1`) seguita da `5` richieste ripetute dello stesso candidato verificando `used === 1`, `hits === 5`, `misses === 1` e zero chiamate al validatore.
- **Test D (`Test D: cache miss con budget < 64 esegue esattamente una validazione e consuma un solo tentativo`):** verifica che una miss con budget disponibile invochi `validateGeneratedMetcon` esattamente `1` volta, porti `used` da `0` a `1`, imposti `consumedValidationAttempt === true` e memorizzi la entry in cache.
- **Test E (`Test E: preserva chiavi v1| legacy, v2|interval|, isolamento contesti e riutilizzo/invalidazione precomputedIntervalPlan`):** verifica attraverso la pipeline reale `validateCandidateWithGlobalBudget()` + `buildCanonicalMetconValidationKey()` la persistenza dei prefissi `v1|` e `v2|interval|`, l'assenza di false hit al variare del contesto (`cardioPolicy`), l'invalidazione su `precomputedIntervalPlan` manomesso e il riutilizzo del piano pre-calcolato senza chiamare `buildIntervalExecutionPlan()`.

### 6.6–6.8 Evidenze dei casi limite verificati (superati in `metconIntervalPipeline.test.ts`)
- **Caso limite `used === 64`:** dopo `64` miss uniche, `budget.used === 64` e `cache.getStats().uniqueInputs === 64`.
- **Cache hit senza incremento:** su `Test A` e `Test C` lo spy su `metconValidation.validateGeneratedMetcon` registra `0` chiamate aggiuntive e `budget.used` resta fermo a `64` (Test A) e `1` (Test C).
- **Cache miss bloccata senza validazione né scrittura cache:** su `Test B` `budgetExhaustedBeforeValidation === true`, `validatorSpy` ha `0` chiamate e `cache.getStats()` resta identico a prima della chiamata bloccata (`lookupCached` continua a restituire `cacheHit: false`).

### 6.9 Risultati dei controlli successivi (eseguiti dopo la correzione R1)

| Controllo | Comando eseguito | Exit | Esito / Metriche |
|---|---|---:|---|
| Verifica statica TypeScript | `npx tsc --noEmit` | `0` | Nessun errore |
| Test mirati R1 (`3` file) | `npx vitest run src/tests/metconIntervalPipeline.test.ts src/tests/metconGeneratorDeterminism.test.ts src/tests/metconTemporalPrescriptionG04.test.ts` | `0` | **`3/3` file, `45/45` test superati** (`6.53s`) |
| Suite completa | `npx vitest run` | `0` | **`84/84` file, `1213/1213` test superati** (`274.73s`) |
| Build di produzione + verifica PWA | `npm run build && ls -la dist/sw.js dist/workbox-*.js dist/manifest.webmanifest` | `0` | Vite `v8.3.6` (`1951` moduli in `1.89s`), PWA `v2.0.0 generateSW` (`20` entries, `3039.84 KiB`), generati `dist/sw.js` (`5036 B`), `dist/workbox-afac4cd2.js` (`174524 B`), `dist/manifest.webmanifest` (`613 B`). Warning pre-esistente Vite chunk size (`> 500 kB`) e `configLoader` `__dirname` (`vite.config.ts`). |

### 6.10 Elenco esatto dei file modificati in R1
1. `src/utils/metconGenerator.ts`
2. `src/tests/metconIntervalPipeline.test.ts`
3. `docs/audit/R5-2-2-C-validation-cache-budget-d2-report.md`

### 6.11 Limitazioni ambientali e verifiche non eseguibili
- **`NO_GIT`:** repository privo di `.git`; nessuna operazione Git o ispezione diff Git eseguibile.
- **`NO_ESLINT_CONFIG`:** nessuna configurazione ESLint nel repository (`package.json` esegue `tsc --noEmit` su `npm run lint`).
- Verifica manuale interattiva in browser/dispositivo PWA non eseguita (verificata esclusivamente la generazione build + Workbox SW).
- Tutte le invarianti precedenti (budget unico `64`, zero budget paralleli/reset, nessuna modifica a `intervalEngine.ts`, `defaultVariants.ts`, `catalogFingerprint`, `BACKUP_SCHEMA_VERSION = 2`, snapshot S1-R `formulaVersion: 1`, Pareto 5D, UI/UX o persistenza) risultano preservate.


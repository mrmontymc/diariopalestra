# MCP-2 — Multi-Movement Engine: Pre-Implementation Design Gate

**Data:** 28 dicembre 2026  
**Workspace:** `/app/applet` (`mrmontymc/diariopalestra`)  
**Fase:** `MCP-2 — Multi-Movement Engine Design`  
**Modalità:** `STRICT READ-ONLY — ARCHITECTURAL ANALYSIS`  
**Riferimenti baseline:** `MCP-0` (ADR `ADR-M434-MCP-0-movement-count-and-duration-policy.md`, `MCP-0-decision-matrix-and-roadmap.md`), `MCP-1` (`MCP-1-contracts-and-initial-duration-implementation-report.md`), `MCP-1-R1` (`MCP-1-R1-legacy-adaptive-cardinality-fix-report.md`)  
**Verdetto:** `MCP-2 DESIGN COMPLETED — READY FOR ARCHITECT REVIEW`

> **Conformità READ-ONLY:** nessun file sorgente, tipo, test, configurazione, catalogo, persistenza, UI, ADR o report precedente è stato modificato. Nessuna build (`npm run build` / `compile_applet`) è stata eseguita per non sovrascrivere `dist/`. Unico artefatto creato: questo report in `docs/audit/MCP-2-multi-movement-engine-design-report.md`.  
> **Ambiente verificato:** `NO_GIT` (`.git` assente), `NO_ESLINT_CONFIG` (`package.json` usa `tsc --noEmit` come script `"lint"`), Node `v22.24.0`, npm `10.9.9`.

---

## 1. Executive Summary

Questo documento definisce il progetto tecnico verificabile per evolvere il motore METCON di IronTrack dall'attuale limite strutturale **mono-cardio** (`0..1`) e `functionalCount` ristretto (`0..3` / `2..3`) verso una composizione **multi-movimento e multi-cardio fino a 6 movimenti distinti complessivi** (`functionalCount + cardioCount <= 6`, con `6` tetto massimo e non obiettivo, senza preset obbligatori di distribuzione).

### Sintesi delle conclusioni architetturali

1. **Modello canonico multi-cardio (`OQ-1`):** `cardios: readonly MetconCandidate[]` in `CandidateTuple` e `cardioMovements: readonly MetconMovementItem[]` in `GeneratedMetconBase` diventano la **sola fonte di verità** interna. Le proprietà singolari `cardio` e `cardioMovement` vengono mantenute solo come proiezioni **read-only derivate** quando `length === 1` (`undefined` sia per `0` sia per `>= 2`).
2. **Esenzione strutturale del catalogo `interval` sotto `D1-A` (finding critico):** sul catalogo reale corrente (`101` varianti totali, `57` `eligible`, `16` `conditional`, `0` `excluded`), solo **3 varianti cardio** hanno `allowedFormats: null` e sono ammissibili D1-A per `interval` (`air_bike`, `shuttle_run_metcon`, `jump_rope_du`, tutte in `secondi`). Le altre **7 varianti cardio `eligible`** sono limitate a `['amrap', 'for_time', 'rounds_cap', 'emom']`. Pertanto, **sul catalogo attuale**, su `interval` il massimo fattibile è `C = 3` (le combinazioni `(0,6)`, `(1,5)`, `(2,4)`, `(0,4)`, `(1,4)` risultano matematicamente infattibili senza espansione catalogo).
3. **Esplosione combinatoria verificata (`F=18, C=4`):** rispetto all'attuale `RUNTIME_MAX_TUPLES = 2400`, le tuple teoriche senza pruning crescono fino a **`34.272`** per `(5,1)` (`14,28×`), **`18.564`** per `(6,0)` (`7,74×`) e **`18.360`** per `(4,2)` (`7,65×`). La strategia raccomandata è **D — Ibrida**: enumerazione/generazione guidata per partizione `(f, c)` con pruning anticipato (redundancy group, inventory, formato, `distinct <= 6`) + esplorazione deterministica seedata e allocazione **fair / round-robin** del budget globale condiviso (`64`).
4. **Pareto 5D invariato + partizionamento `(f, c)` (`OQ-5`):** nessuna 6ª dimensione, nessun peso composito (`totalScore === null`). Il confronto Pareto avviene **solo dentro la stessa partizione `(f, c)`**. Per la selezione *cross-partizione* vengono formalizzate e messe a confronto due alternative concrete prive di somme pesate o 6ª dimensione (§8).
5. **Vincoli non negoziabili preservati:** budget globale `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` invariato, `RUNTIME_MAX_TUPLES = 2400` invariato, cache lookup **prima** del consumo budget, `D1-A` (`allowConditional === false`) assoluto su `interval`, nessuna riduzione silenziosa di conteggi **espliciti**, `BACKUP_SCHEMA_VERSION = 2` invariato, WOD predefiniti esenti (`D6`), `E1-SF` lasciato **OPEN / SEPARATE**, nessuna anticipazione di `MCP-3`, `MCP-4`, `MCP-R4C` o UI.

---

## 2. Baseline Verificata

Tutti i riferimenti sottostanti sono stati verificati direttamente sui file live del repository (stato identico alla chiusura di `MCP-1-R1`).

### 2.1 Costanti e contratti chiave

| Simbolo | Valore attuale | File e riga verificati |
|---|---|---|
| `METCON_GENERATOR_RULES_VERSION` | `'2.3.0'` | `src/utils/metconGenerator.ts:120` |
| `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS` | `64` | `src/utils/metconGenerator.ts:121` |
| `RUNTIME_MAX_FUNCTIONAL_POOL_SIZE` | `18` | `src/utils/metconGenerator.ts:295` |
| `RUNTIME_MAX_CARDIO_POOL_SIZE` | `4` | `src/utils/metconGenerator.ts:296` |
| `RUNTIME_MAX_TUPLES` | `2400` | `src/utils/metconGenerator.ts:297` |
| `METCON_MAX_TOTAL_MOVEMENTS` | `6` | `src/utils/metconProfiles.ts:143` |
| `METCON_INITIAL_MAX_DURATION_MIN` | `35` | `src/utils/metconDurationPolicy.ts:216` |
| `MAX_EXACT_PERMUTATION_STATIONS` | `6` (`6! = 720`) | `src/utils/metconIntervalComposer.ts:131` |
| `BACKUP_SCHEMA_VERSION` | `2` | `src/utils/backupService.ts:82` |
| `LEGACY_V1_BACKUP_SCHEMA_VERSION` | `1` | `src/utils/backupService.ts:83` |

### 2.2 Stato dei contratti `MCP-1` / `MCP-1-R1`

- `src/types/metconEngine.ts`: `MetconMovementCountValue` (`0..6`), `functionalCount?: MetconMovementCountValue`, `cardioCount?: MetconMovementCountValue` presenti in `MetconGenerationRequest` e `NormalizedMetconGenerationRequest` (linee `208, 217-218, 246-251`).
- `src/utils/metconProfiles.ts`: `normalizeMetconGenerationRequest()` valida `functionalCount` e `cardioCount`, normalizza `undefined -> null` (adattivo), preserva `0` esplicito (`-0 -> 0`), impone `functionalCount + cardioCount <= 6`, e con `MCP-1-R1` applica `minFunctionalCount = isIntervalRequest ? 0 : 2` anche quando `functionalCount` è adattivo (`undefined`/`null`), rifiutando `cardioCount > 4` sui formati non-`interval` (inclusi omesso, `'random'`, `null`) senza emettere diagnostica secondaria spuria se `functionalCount` esplicito è invalido.
- **Nota architetturale `MCP-1-R1`:** `deriveRequestedCardinalityBounds()` in `src/utils/metconProfiles.ts` non accetta `preferredFormat`. Il motore in `MCP-2` dovrà quindi continuare a far valere esplicitamente `minFunctionalCount = 2` nei formati non-`interval` (e `0` in `interval`) quando genera la scala adattiva.

### 2.3 Inventario catalogo reale e WOD predefiniti (eseguito via `npx tsx -e`, exit `0`)

- **Varianti totali catalogo:** `101`
  - `eligible`: `57` (`47` funzionali + `10` cardio)
  - `conditional`: `16` (bloccate su `interval` da `D1-A`)
  - `excluded`: `0`
- **Cardio `eligible` (`10` varianti):**
  - `7` con `allowedFormats: ['amrap', 'for_time', 'rounds_cap', 'emom']`: `vogatore_metcon`, `skierg`, `tapis_roulant`, `curved_treadmill`, `air_runner`, `tapis_salita_camminata`, `corsa_libera` (di cui `curved_treadmill` e `air_runner` condividono `redundancyGroup: "curved_treadmill"`, quindi **`9` gruppi distinti non ridondanti** sui formati legacy).
  - `3` con `allowedFormats: null` (ammissibili D1-A anche su `interval`): `air_bike`, `shuttle_run_metcon`, `jump_rope_du` — tutte e 3 prescritte in `'secondi'`.
- **Idoneità `interval` sotto D1-A:** `43` varianti (`40` funzionali + `3` cardio). Di queste, `timedInterval = 3` (**`3` cardio, `0` funzionali**).
- **Gruppi di ridondanza con `> 1` variante `eligible` (`6` gruppi, `12` varianti):** `renegade_row` (2), `kettlebell_swing` (2), `goblet_squat` (2), `db_walking_lunges` (2), `db_push_press` (2), `curved_treadmill` (2).
- **WOD predefiniti (`ALL_CROSSFIT_WODS`, `src/data/navySealWorkouts.ts:416`):** `64` totali (`CROSSFIT_BENCHMARK_WODS`: `46` in `src/data/crossfitBenchmarkWods.ts:3`, `NAVY_SEAL_WORKOUTS`: `18`, `multi_event`: `0`).

### 2.4 Suite di test esistenti rilevanti (ispezione read-only via `grep`)

- `src/tests/metconProfiles.test.ts` — copertura contratti `MCP-1` / `MCP-1-R1` (`24` test confermati nella chiusura `MCP-1-R1`).
- `src/tests/metconDurationPolicy.test.ts` — verifica `METCON_INITIAL_MAX_DURATION_MIN === 35`, `METCON_GENERATOR_RULES_VERSION === '2.3.0'`, `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS === 64`.
- `src/tests/metconCompositionSelector.test.ts` — Pareto 5D, `totalScore === null`, `allowCardioOnly` opt-in, determinismo e completezza.
- `src/tests/metconIntervalPipeline.test.ts` — budget `64`, cache hit valido/invalido a tentativo `64` (`budgetExhaustedBeforeValidation`), mono-cardio E2E con Pareto 5D.
- `src/tests/metconGeneratorDeterminism.test.ts` — invarianza chiavi cache su riordino mappe, `cacheHit`, `cardioMovement`.
- `src/tests/metconIntervalComposer.test.ts` — `durationEvaluability` (`evaluable` / `not_evaluable`), `temporalFeasibility.status === 'not_feasible'`.
- `src/tests/metconIntervalPersistence.test.ts`, `src/tests/metconCompletionR3.test.tsx`, `src/tests/metconCompletionR31.test.tsx`, `src/tests/metconEmomModes.test.tsx`, `src/tests/metconFormatsAndTiming.test.tsx`, `src/tests/metconIntervalIntegrationR42.test.tsx`, `src/tests/heartRateLifecycle.test.tsx` — verifica `BACKUP_SCHEMA_VERSION === 2`.
- `src/tests/metconDiagnosticsBanner.test.tsx` — verifica filtro note interne Pareto / `tie-break` dalla UI diagnostica.

---

## 3. Discrepanze Verificate tra Codice e Documentazione

| # | Tema | Cosa riportavano i documenti / attese precedenti | Stato reale verificato nel codice | Impatto su `MCP-2` |
|---|---|---|---|---|
| **D-1** | Modulo `metconScoring.ts` | Citato occasionalmente come modulo unico di scoring. | **NON esiste** `src/utils/metconScoring.ts`. Lo scoring e la selezione sono divisi in `src/utils/metconCompositionScorer.ts` e `src/utils/metconCompositionSelector.ts`. | Usare esclusivamente i due file reali nella mappa file (§16). |
| **D-2** | Conteggio WOD `> 35'` | `ADR-M434-MCP-0` riga `84` citava `"8 WOD > 35'"`. | Live via `npx tsx`: **`8`** con `durationMin > 35` (`seal_murph` 45, `seal_glen` 45, `cf_eva` 40, `cf_chad` 50, `cf_clovis` 60, `cf_bert` 45, `cf_bull` 40, `cf_luce` 40), ma **`12`** con `timeCapSec > 2100` (gli 8 sopra + `cf_barbara`, `cf_the_seven`, `cf_holleyman` a `2400s/35'` e `cf_whitten` a `2700s/35'`), e **`3`** con `movements.length > 6` (`seal_daniel`: 7, `cf_the_seven`: 7, `cf_filthy_fifty`: 10). | Documentare esattamente la distinzione tra `durationMin > 35` e `timeCapSec > 2100` per l'esenzione D6 e la futura `MCP-3`. |
| **D-3** | Cardio disponibili per `interval` sotto D1-A | Il modello concettuale ipotizza combinazioni fino a `(0,6)` / `(2,4)` / `(3,3)`. | Solo **`3`** varianti cardio `eligible` hanno `allowedFormats: null` (`air_bike`, `shuttle_run_metcon`, `jump_rope_du`). Le altre `7` escludono `interval`. | Su `interval` D1-A corrente, `C <= 3` è un limite fisico del catalogo; ogni richiesta esplicita `cardioCount >= 4` deve restituire fallimento diagnostico onesto, **non** sbloccare conditional né ignorare `allowedFormats`. |
| **D-4** | Disallineamento `GeneratorOptions` vs `MetconGenerationRequest` | `MCP-1` ha aggiornato `MetconGenerationRequest` (`0..6`, `cardioCount`). | Atteso post-MCP-1: `src/utils/metconGenerator.ts:250` dichiara ancora `functionalCount?: 0 \| 1 \| 2 \| 3` e **non** ha `cardioCount`. Le linee `3587-3604` e `3696-3714` non inoltrano `cardioCount` a `normalizeMetconGenerationRequest()`. | È parte integrante dell'aggiornamento `MCP-2` sul layer motore. |
| **D-5** | `metconIntervalComposer.ts` già pronto per multi-cardio | Si potrebbe assumere il composer limitato a 1 cardio. | `IntervalComposerInput.cardioCandidates?: readonly IntervalComposerCandidate[]` (linea `94`) accetta già un **array**, con `MAX_EXACT_PERMUTATION_STATIONS = 6` (`6! = 720`, linea `131`). È invece il chiamante `metconGenerator.ts:2990-2992` che passa al massimo `[toIntervalComposerCandidate(tuple.cardio)]`. | Riutilizzare direttamente il composer esistente senza riscriverne l'algoritmo di ordinamento. |
| **D-6** | Vincolo posizionale cardio nel validatore legacy | Implicitamente si presuppone libertà posizionale cardio. | `metconGenerator.ts:2425-2427` colloca `cardioMovement` all'indice `0` di `allMovements`; `metconValidation.ts:1399-1404` **vieta** varianti cardio a qualsiasi indice `i > 0` sui formati legacy. Su `interval` (`metconValidation.ts:1070-1097`) il cardio è ammesso a qualsiasi indice, ma il validatore segnala errore se manca la proprietà singolare `cardioMovement` quando `resolvedCardioMovements.length >= 1`. | In `MCP-2` va aggiornato **entrambi** i validatori (legacy: blocco cardio contiguo in testa o set coerente senza limite `i === 0`; `interval`: controllo `cardioMovements[]` + proiezione singolare `undefined` se `length >= 2`). Nessuno dei due validatori impone ancora `distinctCount <= 6`. |

---

## 4. Analisi del Modello Single-Cardio e Contratto Multi-Cardio Target

### 4.1 Mappa verificata di tutti i punti single-cardio (`src/` esclusi test)

| Modulo | Righe verificate | Ruolo / accoppiamento single-cardio attuale |
|---|---|---|
| `src/utils/metconSpaceGenerator.ts` | `23-25`, `738-750`, `767-817`, `1069-1141` | `CandidateTuple.cardio?: MetconCandidate` singolare; `makeTuple` accetta un solo cardio; `emitTuplesAtLeaf` itera `0..cardioCount` locali (linee `1092-1102`) emettendo al massimo 1 cardio per tupla. |
| `src/utils/metconGenerator.ts` | `166`, `438`, `503`, `3822`, `4126`, `4202` | `GeneratedMetconBase.cardioMovement?: MetconMovementItem` e failure builder impostati a `undefined`. |
| `src/utils/metconGenerator.ts` | `876-878`, `914-915`, `973`, `976` | `buildCanonicalMetconValidationKey`: serializza `cr:${cardioKey}` singolare nei namespace `v1|` (legacy) e `v2|interval|`. |
| `src/utils/metconGenerator.ts` | `1287`, `1440`, `1469-1495` | `CandidateAssemblyInput.cardioMovement`, `getCanonicalTupleKey` (`crKey = tuple.cardio ? tuple.cardio.variantId : ''`), `buildValidationWindow` (chiave canonica singolare). |
| `src/utils/metconGenerator.ts` | `1612-1684`, `1714-1728`, `1824`, `1840-1845`, `1896-1910`, `2064` | `tryExecuteSinglePipelineSpec`: pianificazione EMOM assume `targetCount + 1` (linea `1628, 1653, 1671, 1721`), `usesCardio = tuple.cardio !== undefined`, single lookup in `prefilteredCardio.movementById`. |
| `src/utils/metconGenerator.ts` | `2414`, `2425-2427`, `2515-2538`, `2584` | `assembleAndValidateCandidate`: `allMovements = [cardioMovement, ...functionalMovements]`; testi `instructions` AMRAP / EMOM hardcoded per una sola stazione cardio. |
| `src/utils/metconGenerator.ts` | `2990-2997`, `3021-3029`, `3072` | `tryExecuteSingleIntervalPipelineSpec`: avvolge `tuple.cardio` in array da 1 elemento per `composeIntervalSequence()`; estrae un solo `cardioVariantId`. |
| `src/utils/metconCompositionScorer.ts` | `56`, `122-123`, `839-870`, `1530` | `getCanonicalMovements` aggiunge `tuple.cardio`; `hasCardio` booleano in `scoreProfileAffinity()` e `ScoredCompositionResult`. |
| `src/utils/metconCompositionSelector.ts` | `247-248` | Controllo `structurallyValid` quando `functionals.length === 0` verifica solo `entry.tuple.cardio`. Nessun partizionamento per `(f, c)`. |
| `src/utils/metconValidation.ts` | `1072-1097` (`interval`), `1218-1235`, `1399-1404` (legacy) | `interval` pretende `cardioMovement` presente appena c'è una stazione cardio; legacy impone `[cardioMovement, ...functionalMovements]` e vieta cardio con `i > 0`. Nessun controllo `<= 6`. |
| `src/components/MetconGeneratorModal.tsx` | `100-103, 129, 157, 177, 186, 197, 255, 266, 407, 460, 493, 752` e `980-1046` | Filtro UI `functionalCountFilter: 2 \| 3 \| 'random'`; rendering hardcoded `currentMetcon.cardioMovement` (`"1 Cardio + "`, offset indice `+ (cardioMovement ? 2 : 1)`). *(Fuori scope `MCP-2`, fase `MCP-5`.)* |

**Moduli verificati con ZERO occorrenze single-cardio** (`grep` exit `1`):  
`metconCandidateAdapter.ts`, `metconHardFilter.ts`, `metconTiming.ts`, `metconUiOptions.ts`, `metconContextAnalyzer.ts`, `metconContextBridge.ts`, `metconConstraintBuilder.ts`, `intervalEngine.ts`, `backupService.ts`, `calorieCalculator.ts`.

### 4.2 Contratto target source-of-truth (`OQ-1`)

- **Unica fonte di verità interna:**
  - `CandidateTuple.cardios: readonly MetconCandidate[]` (ordine canonico per `variantId`, duplicati vietati).
  - `GeneratedMetconBase.cardioMovements: readonly MetconMovementItem[]` (array sempre definito, vuoto `[]` quando non ci sono cardio).
- **Proiezioni singolari read-only (retrocompatibilità senza doppia verità):**
  - `tuple.cardio`: `cardios.length === 1 ? cardios[0] : undefined` (getter o campo derivato in modo immutabile solo dai helper costruttori, **mai** scritto indipendentemente da `cardios`).
  - `generated.cardioMovement`: `cardioMovements.length === 1 ? cardioMovements[0] : undefined`.
  - Con `cardioMovements.length === 0` → `cardioMovement === undefined`.
  - Con `cardioMovements.length >= 2` → **`cardioMovement === undefined`** (nessuna promozione silenziosa del primo elemento!).
- **Compatibilità consumer:**
  - Persistenza (`toMetconConfig` / `toMetconResultLog`): già basata su `movements: MetconMovementItem[]` piatto (+ `intervalSequence.stations[].movements`). Nessuna dipendenza dalla singolarità.
  - UI `MetconGeneratorModal.tsx` (in attesa di `MCP-5`): finché non verrà aggiornata, se `MCP-2` restituisse `>= 2` cardio, la UI attuale leggerebbe `cardioMovement === undefined` e li perderebbe dalla vista separata (o mostrerebbe solo funzionali). **Mitigazione obbligatoria:** documentare il cutover esplicito in §18 e mantenere protetta l'esposizione multi-cardio verso la UI fino a `MCP-5`.

---

## 5. Analisi Cardinalità (Esplicito vs Adattivo)

### 5.1 Matrice 2×2 delle richieste (`functionalCount × cardioCount`)

| `functionalCount` \ `cardioCount` | **Esplicito (`0..6`)** | **Adattivo (`undefined` / `null`)** |
|---|---|---|
| **Esplicito (`0..6`)** | Coppia esatta `(f, c)`. Richiede `f + c <= 6` e `f >= minF` (`2` legacy, `0` interval). **Zero riduzione silenziosa**: se infattibile → fallimento diagnostico. | `f` fisso, `c` adattivo in `[cMin..min(6 - f, maxCardioFeasible)]` (con `cMin` rispettando `cardioPolicy`: `1` se `required`, `0` se `optional`/`prohibited`). `f` **non** viene mai ridotto silenziosamente. |
| **Adattivo (`undefined` / `null`)** | `c` fisso, `f` adattivo in `[minF..min(6 - c, maxFuncFeasible)]` (`minF = 2` legacy ⇒ `c <= 4` garantito da `MCP-1-R1`; `minF = 0` interval). `c` **non** viene mai ridotto silenziosamente. | Entrambi adattivi in `f + c <= 6`, `f >= minF`, `c >= cMin` (`cardioPolicy`). Nessun preset obbligatorio. |

### 5.2 Regole inderogabili di cardinalità

1. **Limite complessivo:** `distinctVariantIds(functionals ∪ cardios) <= 6`. I duplicati tra funzionali e cardio o intra-array sono proibiti a livello di tupla e validatore (nessun `variantId` ripetuto può mascherare o gonfiare la cardinalità).
2. **`6` è un ceiling, non un target:** il motore non deve mai forzare la selezione verso `6` movimenti quando pool, profilo, formato o qualità compositiva suggeriscono cardinalità minori.
3. **Nessun preset rigido di distribuzione:** non introdurre elenchi hardcoded del tipo "se 6 movimenti allora sempre 4F+2C". La scelta adattiva deriva dalle partizioni ammissibili `(f, c)` per formato, `cardioPolicy`, disponibilità pool e profilo.
4. **Invariante `MCP-1-R1` nel motore:** poiché `deriveRequestedCardinalityBounds()` non riceve `preferredFormat`, `metconGenerator.ts` deve passare esplicitamente `minFunctionalCount = isInterval ? 0 : 2` al pianificatore delle partizioni adattive.
5. **Tracciabilità diagnostica:** distinguere sempre `requestedCardinality` (cosa ha chiesto l'utente, preservando `null` = adattivo e `0` = zero esplicito), `selectedCardinality` (partizione `(f, c)` tentata/selezionata) e `actualCardinality` (conteggio effettivo `variantId` distinti nel risultato).
6. **Zero bypass su `cardioPolicy`:**
   - `cardioPolicy === 'prohibited'` → `c = 0` obbligatorio (se `cardioCount > 0` esplicito → conflitto / errore).
   - `cardioPolicy === 'required'` → `c >= 1` obbligatorio (se `cardioCount === 0` esplicito → conflitto / errore).
   - `cardioPolicy === 'optional'` / `'prefer_if_available'` → `c >= 0` ammissibile; con `allowCardioOnly === false` su `interval` o sui formati legacy, resta `f >= minF`.

---

## 6. Analisi Combinatoria (Numeri Verificati)

Calcolo esatto effettuato via script read-only `npx tsx -e` (exit `0`) **senza** pruning per gruppi di ridondanza (`C(F, f) × C(C, c)`).

### 6.1 Con i bound runtime attuali (`RUNTIME_MAX_FUNCTIONAL_POOL_SIZE = 18`, `RUNTIME_MAX_CARDIO_POOL_SIZE = 4`, `RUNTIME_MAX_TUPLES = 2400`)

| Partizione `(f, c)` | Totale | Combinazioni `C(18,f) × C(4,c)` | Rapporto vs `2400` | Note |
|---|---:|---:|---:|---|
| `(2, 0)` | 2 | `153` | `0,06×` | Interamente enumerabile |
| `(2, 1)` | 3 | `612` | `0,26×` | Interamente enumerabile |
| `(3, 0)` | 3 | `816` | `0,34×` | Interamente enumerabile |
| `(3, 1)` | 4 | `3.264` | `1,36×` | Supera `2400` (già bounded oggi) |
| `(4, 0)` | 4 | `3.060` | `1,28×` | Supera `2400` |
| `(4, 1)` | 5 | `12.240` | `5,10×` | Richiede pruning / sampling seedato |
| `(4, 2)` | 6 | `18.360` | `7,65×` | Richiede pruning / sampling seedato |
| `(5, 0)` | 5 | `8.568` | `3,57×` | Richiede pruning / sampling seedato |
| **`(5, 1)`** | **6** | **`34.272`** | **`14,28×`** | **Picco assoluto con `F=18, C=4`** |
| `(6, 0)` | 6 | `18.564` | `7,74×` | Richiede pruning / sampling seedato |
| `(3, 3)` | 6 | `3.264` | `1,36×` | Supera `2400` |
| `(2, 4)` | 6 | `153` | `0,06×` | Solo legacy (non fattibile su `interval` D1-A) |
| `(1, 4)` | 5 | `18` | `0,01×` | Solo se ammesso (non fattibile su `interval` D1-A) |
| `(0, 4)` | 4 | `1` | `<0,01×` | Non fattibile su `interval` D1-A |
| `(1, 3)` | 4 | `72` | `0,03×` | Fattibile su `interval` D1-A |
| `(0, 3)` | 3 | `4` | `<0,01×` | Fattibile su `interval` D1-A |

### 6.2 Sul catalogo reale non limitato (contesto teorico senza cap pool `18 / 4`)

- **Legacy (`F=47, C=10`, prima dei gruppi di ridondanza):** `(6,0) = 10.737.573`, `(5,1) = 15.339.390`, `(4,2) = 8.026.425`, `(3,3) = 1.945.800`, `(2,4) = 227.010`.
- **Interval D1-A (`F=40, C=3`):** `(6,0) = 3.838.380`, `(5,1) = 1.974.024`, `(4,2) = 274.170`, `(3,3) = 9.880`, `(1,3) = 40`, `(0,3) = 1`.

### 6.3 Osservazioni operative (nessun benchmark eseguito)

- *Avvertenza metodologica:* **nessun benchmark runtime è stato eseguito** in questa fase read-only; non vengono riportati tempi in millisecondi stimati o inventati.
- Con `RUNTIME_MAX_TUPLES = 2400` e `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64`, l'enumerazione integrale è matematicamente impossibile per `(4,0)`, `(4,1)`, `(4,2)`, `(5,0)`, `(5,1)`, `(6,0)`, `(3,1)` e `(3,3)`.
- Un eventuale aumento di `RUNTIME_MAX_CARDIO_POOL_SIZE` oltre `4` (es. per sfruttare tutti i `9` cardio non ridondanti legacy) moltiplicherebbe rapidamente `(4,2)` e `(3,3)`: sul catalogo `F=18, C=9`, `C(9,3) = 84` vs `C(4,3) = 4` (`21×`). Questa decisione va valutata separatamente (§18).

---

## 7. Confronto delle Strategie di Ricerca

Valutazione comparata su **10 criteri**: determinismo, qualità esplorativa, copertura cardinalità, rispetto budget `64`, rispetto tetto `2400` tuple, resilienza a vincoli stretti (EMOM/inventory), semplicità implementativa, risk di bias verso `n` basso o alto, testabilità, manutenibilità.

| Criterio | A — Enumerazione completa + pruning | B — Progressiva per cardinalità | C — Campionamento deterministico bounded | **D — Ibrida (partizionata + pruning + sampling seedato)** |
|---|---|---|---|---|
| **Determinismo** | Alto (ordinamento canonico) | Alto | Alto (PRNG locale da seed) | **Alto** (PRNG per partizione + ordine canonico) |
| **Qualità esplorativa** | Ottima su spazi piccoli; **impossibile** su `34.272+` | Buona per la 1ª cardinalità, povera per le successive | Buona se diversificata; rischia omissioni su pool ridotti | **Ottima**: esaustiva su partizioni piccole, stratificata/seedata su grandi |
| **Copertura cardinalità** | Nulla sulle partizioni oltre `2400` se non troncate | **Squilibrata** (esaurisce budget sulle prime `f+c`) | Casuale se non stratificata per `(f, c)` | **Equilibrata**: allocazione *round-robin* tra partizioni ammissibili |
| **Rispetto budget `64`** | OK se troncata | Rischio monopolio prima partizione | OK | **Nativo** (finestra globale costruita su partizioni) |
| **Rispetto tetto `2400`** | **FALLISCE** per `(5,1)=34.272`, `(6,0)=18.564` | OK solo per singola partizione piccola | OK | **Nativo** (quota tuple `<= 2400` ripartita tra `(f, c)` ammissibili) |
| **Resilienza vincoli stretti** | Alta se spazio fattibile | Fragile (si blocca su prima `(f, c)` stretta) | Media (campioni possono fallire tutti EMOM) | **Alta** (pruning `redundancy` + pre-check fattibilità formato per `(f, c)`) |
| **Semplicità** | Alta | Media | Media | **Media-Alta** (estende `metconSpaceGenerator.ts` già budget-stratified) |
| **Assenza bias su `n`** | Basso su spazi piccoli | **Alto bias** verso ordine fisso | Dipende dal campionamento | **Controllato** (quota per partizione + seed per ordine di visita) |
| **Testabilità** | Alta | Alta | Media | **Alta** (funzioni pure per enumerazione, quota e intersezione) |
| **Manutenibilità** | Bassa al crescere del catalogo | Media | Media | **Alta** (riusa architettura esistente `computeMaxExplorationBudget`) |

### Raccomandazione: **Strategia D — Ibrida**

Estende in modo naturale il modello *budget-stratified* già esistente in `metconSpaceGenerator.ts`:
1. **Pre-filtra le partizioni `(f, c)` ammissibili** (richiesta esplicita/adattiva, `cardioPolicy`, `minF`, disponibilità effettiva del pool, pre-check formato es. divisibilità EMOM `all_movements` / `alternating`).
2. **Ripartisce `RUNTIME_MAX_TUPLES` (`2400`)** tra le partizioni ammissibili in modo deterministico, dando enumerazione **esaustiva** alle partizioni piccole (`combinazioni <= quota`) e ridistribuendo l'avanzo alle partizioni più grandi (dove applica esplorazione deterministica seedata con diversificazione dei gruppi di ridondanza e rotazione cardio).
3. **Mantiene `isBounded`** e il pruning anticipato (`redundancyGroup`, `variantId` distinti, `<= 6`).

---

## 8. Strategia Pareto e Selezione tra Cardinalità

### 8.1 Invarianti non negoziabili (`OQ-5`)

- Le **5 dimensioni Pareto** in `SCORE_DIMENSIONS` (`src/utils/metconCompositionSelector.ts:65-71`) restano invariate: nessuna 6ª dimensione, nessun peso composito, **`totalScore === null`**.
- **Rivalutazione `hasCardio` booleano (`metconCompositionScorer.ts:839-870`):** oggi `scoreProfileAffinity()` distingue solo `hasCardio` (`true/false`). Con `>= 2` cardio, restando invariato il numero di dimensioni (`5`), si dovrà definire un contratto puro e verificabile che distingua `0` vs `1` vs `>= 2` cardio rispetto all'affinità di profilo (es. `profile_affinity` interna già presente senza creare nuove dimensioni Pareto). Questa calibrazione deve essere esplicitamente approvata prima di scrivere codice di scoring.
- **Partizionamento obbligatorio intra-`(f, c)`:** prima di invocare `computeParetoFrontier()` / `selectScoredComposition()`, i candidati **devono** essere raggruppati per chiave canonica `${f}:${c}`. Il confronto di dominanza Pareto tra `(2, 1)` e `(5, 1)` è vietato per eliminare bias strutturali `O(n)` vs `O(n²)` (penalità pairwise `0.04` / `0.02` in `metconCompositionScorer.ts:435, 441, 489, 1259-1286`).
- **Ordinamento stazioni esterno allo scoring:** su `interval`, l'ordine sequenziale (`stationOrderingApplied` di `metconIntervalComposer.ts`) resta strettamente successivo e separato dal punteggio compositivo.

### 8.2 Alternative concrete per la selezione **cross-partizione** (senza 6ª dimensione né somme pesate)

Quando la richiesta è **adattiva** e più partizioni `(f, c)` hanno almeno una composizione valida e Pareto-ottima, occorre scegliere un unico vincitore in modo deterministico, trasparente e privo di punteggio composito globale.

| Alternativa | Meccanismo | Pro | Contro / Trade-off |
|---|---|---|---|
| **Alternativa 1 — Ordine deterministico seedato delle partizioni + vincitore Pareto intra-partizione** | 1) Si costruisce la lista delle partizioni ammissibili che dispongono di un candidato valido (e che superano il pre-check formato). 2) Si ordina la lista con shuffle deterministico derivato dal `seed` (opzionalmente stratificato prima per completezza di valutabilità `all_evaluable` vs `partial` se non si vuole degradare la qualità informativa). 3) Si seleziona la prima partizione valida e si prende il vincitore della sua frontiera Pareto 5D. | Zero bias fisso verso `n=2` o `n=6`; massima trasparenza e diversità tra seed; nessun confronto numerico illegittimo tra `O(n)` e `O(n²)`; compatibile al 100% col concetto "6 è un tetto, non un obiettivo". | Non privilegia attivamente una cardinalità più "ricca" per un profilo rispetto a un'altra, a meno di non introdurre vincoli di idoneità profilo espliciti (approvabili). |
| **Alternativa 2 — Meta-selezione discreta a tier (completezza / validabilità) + ordine deterministico seedato** | 1) Per ogni partizione `(f, c)` con vincitore Pareto 5D validato, si assegna un **solo tier discreto** derivato dai contratti esistenti (es. Tier A: tutte le 5 dimensioni `evaluable` e durata deterministica se richiesta; Tier B: valutabilità parziale; Tier C: fallback L1/L2). 2) Si filtrano le sole partizioni nel miglior tier non vuoto. 3) Tra le partizioni sopravvissute si applica tie-break deterministico da `seed`. | Impedisce che una partizione con dati parziali/incompleti batta casualmente una partizione interamente valutabile; preserva il divieto assoluto di somme pesate e 6ª dimensione; usa solo proprietà semantiche già esistenti. | Rischio lieve di favorire partizioni più piccole (`n=2..3`) se i metadati catalogo sono più completi su certe famiglie di esercizi o su `timedInterval`. |

### Raccomandazione

Si raccomanda l'**Alternativa 2** (con tier limitati a: *(1) non-fallback vs fallback L1/L2*, *(2) completezza valutabilità 5D / temporale già definita dal selettore esistente*, e *(3) tie-break deterministico da `seed` sulle partizioni sopravvissute*).  
**Richiede approvazione esplicita dell'architetto** (§18) prima dell'implementazione `MCP-2`.

---

## 9. Strategia di Fallback

### 9.1 Fallback differenziato esplicito vs adattivo (`OQ-6`)

| Caso | Livello 1 (riduzione cardinalità) | Livello 2 (ammissione `conditional`) |
|---|---|---|
| **`functionalCount` E `cardioCount` espliciti** | **VIETATO.** Nessuna riduzione silenziosa né sostituzione cardio↔funzionale. Se infattibile → fallimento diagnostico chiaro. | **Legacy:** invariato (`allowConditional === undefined` soltanto). **`interval`:** **VIETATO** in assoluto da `D1-A`. |
| **`functionalCount` esplicito, `cardioCount` adattivo** | **Solo `c`** può essere variato tra le partizioni ammissibili con lo stesso `f`. **`f` resta bloccato.** | Come sopra (`interval` vietato). |
| **`functionalCount` adattivo, `cardioCount` esplicito** | **Solo `f`** può essere variato tra le partizioni ammissibili con lo stesso `c` (`f >= minF`). **`c` resta bloccato.** | Come sopra (`interval` vietato). |
| **Entrambi adattivi** | Riduzione/esplorazione controllata lungo la scala delle partizioni ammissibili (`f + c <= 6`, `f >= minF`, rispettando `cardioPolicy`). Rimuove l'hardcoding `initialTargetCount === 3 -> 2` (`metconGenerator.ts:2309-2317`). | Come sopra (`interval` vietato). |

### 9.2 Invariante `D1-A` su `interval`

- `runControlledFallbackForInterval()` (`src/utils/metconGenerator.ts:3294-3465`) mantiene **`allowConditional = false`** in ogni circostanza (indipendentemente da `options.allowConditional`, profilo, inventory, scarsità candidati o cardinalità).
- Nessuna richiesta `interval` con `cardioCount >= 4` potrà mai attivare un fallback per raggiungere `conditional` o bypassare `allowedFormats`.

---

## 10. Budget Globale (`64`), Finestra Fair e Cache Key

### 10.1 Allocazione del budget globale condiviso (`METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64`)

- Il tetto **resta `64` condiviso** su tutta la chiamata `generateRandomMetcon()` (non si introducono budget separati `64` per cardinalità né si alza il tetto).
- La **cache lookup** avviene **sempre prima** dell'addebito del budget (preservando la garanzia `R5.2.2-C-R1`, già coperta da `metconIntervalPipeline.test.ts:1141-1175`).
- **Finestra fair (`buildValidationWindow`):** anziché ordinare tutte le tuple globalmente per `getCanonicalTupleKey()` (che darebbe monopolio alle partizioni lessicograficamente prime o più piccole), `buildValidationWindow` deve costruire una sequenza **interleaved / round-robin** tra le partizioni `(f, c)` ammissibili (con l'ordine delle partizioni derivato deterministicamente dal `seed`, e all'interno di ogni partizione il best/Pareto order locale).
- **Comportamento su esaurimento budget (`64`):** arresto pulito dell'esplorazione delle partizioni restanti; restituzione della migliore composizione validata trovata (secondo §8.2), oppure fallimento diagnostico con flag `budgetExhausted` coerente se nessuna composizione valida è emersa.

### 10.2 Evoluzione della chiave cache canonica e della chiave tupla

- **`getCanonicalTupleKey(tuple)` (`metconGenerator.ts:1435-1440`):**
  - Oggi: `cr:${tuple.cardio ? tuple.cardio.variantId : ''}`
  - Target: `cr:${tuple.cardios.map(c => c.variantId).sort().join(',')}` (deterministico, invariante rispetto all'ordine di inserimento).
- **`buildCanonicalMetconValidationKey(...)` (`metconGenerator.ts:876-878, 914-915, 973, 976`):**
  - Oggi: serializza solo `candidate.cardioMovement` nel segmento `cr:` (sia `v1|` legacy sia `v2|interval|`).
  - Target: serializza l'array ordinato canonicamente `candidate.cardioMovements` (es. join canonico dei movimenti serializzati + registrazione di **tutti** i `variantId` in `refIds` per l'invarianza `allowConditional`!).
  - *Nota di versione cache:* poiché la semantica di `cr:` cambia da oggetto opzionale a lista canonica (per `length === 0` e `length === 1` va evitata qualsiasi ambiguità di collisione con `length >= 2`), usare prefisso delimitato o versione di formato chiave interna alla singola generazione (la cache è già per-chiamata, mai persistita né condivisa tra generazioni — `metconGenerator.ts:1019`).
  - *Invarianza `allowConditional`:* **tutti** i movimenti in `cardioMovements` devono essere controllati in `refIds` (riga `914-915`), così se uno qualsiasi dei cardio fosse `conditional` sul percorso legacy, il flag `allowConditional === true` viene preservato esattamente.

---

## 11. Compatibilità Formati

| Formato | `minF` | `cardioCount` teorico | Limite catalogo reale D1-A / legacy | Vincoli chiave multi-cardio |
|---|---:|---:|---:|---|
| **`amrap`** | `2` | `0..4` (`f+c<=6`) | `F=47, C=10` (`9` non ridondanti) | Posizionamento e rendering `allMovements` (`[...cardioMovements, ...functionalMovements]` o ordine definito); istruzioni AMRAP dinamiche per `0`, `1` o `N` cardio. |
| **`for_time`** | `2` | `0..4` (`f+c<=6`) | `F=47, C=10` (`9` non ridondanti) | Come sopra; `targetRounds` e durata compatibili con `MCP-3` (`OQ-4` resta fuori da `MCP-2`). |
| **`emom` (`all_movements`)** | `2` | `0..4` (`f+c<=6`) | `F=47, C=10` (`9` non ridondanti) | Sostituire `targetCount + 1` (`metconGenerator.ts:1628, 1653, 1671, 1721`) con `targetCount + selectedCardioCount` (`f + c`). Istruzioni devono elencare tutte le stazioni cardio prescritte. |
| **`emom` (`alternating_station`)** | `2` | `0..4` (`f+c<=6`) | `F=47, C=10` (`9` non ridondanti) | **Divisibilità critica:** `emomTotalIntervals % (f + c) === 0` (con `f + c` fino a `6`, es. 12'/18'/24'/30' con intervallo 60s dividono per 6; 10'/15'/20' non dividono per 6!). Le istruzioni non possono più dire `"intervallo 1 cardio, successivi funzionali"` quando `cardioMovements.length >= 2`. |
| **`interval`** | `0` | `0..6` (`f+c<=6`) | **`F=40, C=3` (sotto D1-A!)** | `metconIntervalComposer.ts` **supporta già** `cardioCandidates[]` e permutazione esatta fino a `MAX_EXACT_PERMUTATION_STATIONS = 6` (`6! = 720`). `metconGenerator.ts:2990-2992` dovrà passare **tutti** i `tuple.cardios` mappati tramite `toIntervalComposerCandidate()`. Verificare che `dedup` delle stazioni non accetti duplicati `variantId`. Runtime R4 resta l'unica fonte canonica della timeline. |

### Nota sul validatore legacy (`src/utils/metconValidation.ts:1218-1235, 1399-1404`)

- Oggi legacy impone `expectedAll = [candidate.cardioMovement, ...candidate.functionalMovements]` e vieta `isVariantCardio` per qualsiasi `i > 0`.
- In `MCP-2`:
  - Legacy: verificare `allMovements` coerente con `[...cardioMovements, ...functionalMovements]` (cardio ammessi nel prefisso `0..cardioMovements.length - 1` senza duplicati `variantId`), e verificare `distinctCount <= 6`.
  - `interval`: verificare corrispondenza 1:1 tra le stazioni cardio in `allMovements` e `candidate.cardioMovements` (a qualsiasi indice), `distinctCount <= 6`, e che `candidate.cardioMovement` sia **definito se e solo se** `cardioMovements.length === 1`.
  - Entrambi: verificare `cardioPolicy === 'required' => cardioMovements.length >= 1` e `cardioPolicy === 'prohibited' => cardioMovements.length === 0`.

---

## 12. Durata e Dipendenze `MCP-3`

`MCP-2` **non implementa** la policy temporale completa (assegnata a `MCP-3`), ma deve rispettarne i confini:

- **`METCON_INITIAL_MAX_DURATION_MIN = 35` (`2100s`)**: già definito come helper puro in `src/utils/metconDurationPolicy.ts:216` (`MCP-1`). Non è un limite permanente: costituisce il tetto iniziale senza storico affidabile (`OQ-8`). L'applicazione attiva su tutti e 4 i formati spetta a `MCP-3`.
- **Nessuna stima arbitraria di durata:** vietato inventare secondi stimati per stazioni `prescription_only` o introdurre sentinelle numeriche `0` al posto di `null`.
- **`OQ-4` (`for_time` alias):** la compatibilità `durationMin` / `MetconConfig.durationSec` come alias storico di `timeCapSec` resta invariata fino a `MCP-3` / eventuale Backup V3.
- **`OQ-3` (`isPersistableToRoutine` vs `toMetconConfig`):** il disallineamento esistente su `interval` non deterministico con `timeCapSec > 0` (`metconGenerator.ts:3043-3050` vs `4410-4436`) resta invariato in `MCP-2` e sarà trattato in `MCP-3` / `MCP-5`.
- **`OQ-7` (`intervalEngine.ts:374`):** `estimatedDurationSec: prescribedDurationSec` resta invariato e confinato alla fase isolata `MCP-R4C`.
- **Nota `emom` multi-cardio:** la validazione di divisibilità per `f + c` è un prerequisito strutturale di correttezza del formato e rientra in `MCP-2`; il cap `<= 35'` e la gestione `maxDurationSec` rimangono in `MCP-3`.

---

## 13. WOD Preimpostati (`D6` Exemption)

Verifica eseguita direttamente su `ALL_CROSSFIT_WODS` (`npx tsx -e`, exit `0`):

| Metrica | Valore verificato | Elenco esatto |
|---|---:|---|
| WOD totali (`ALL_CROSSFIT_WODS`) | **`64`** | `46` `CROSSFIT_BENCHMARK_WODS` + `18` `NAVY_SEAL_WORKOUTS` (`multi_event`: `0`) |
| `movements.length > 6` | **`3`** | `seal_daniel` (`7`), `cf_the_seven` (`7`), `cf_filthy_fifty` (`10`) |
| `durationMin > 35` | **`8`** | `seal_murph` (`45`), `seal_glen` (`45`), `cf_eva` (`40`), `cf_chad` (`50`), `cf_clovis` (`60`), `cf_bert` (`45`), `cf_bull` (`40`), `cf_luce` (`40`) |
| `timeCapSec > 2100` (`> 35'`) | **`12`** | gli `8` sopra + `cf_barbara` (`2400s/35'`), `cf_the_seven` (`2400s/35'`), `cf_holleyman` (`2400s/35'`), `cf_whitten` (`2700s/35'`) |

- **Percorsi consumatori verificati:** `RoutineEditorModal.tsx`, `MetconHubModal.tsx`, `MetconCustomizerModal.tsx`, `NavySealWodsModal.tsx` — completamente separati dal generatore procedurale `metconGenerator.ts`.
- **Decisione `D6`:** nessuna modifica e nessuna validazione `<= 6` o `<= 35'` deve essere applicata ai 64 WOD predefiniti, storici o legacy.

---

## 14. Persistenza e Snapshot-First

- **`BACKUP_SCHEMA_VERSION = 2`** (`src/utils/backupService.ts:82`): **invariato**. Nessuna migrazione schema né nuovo campo persistente obbligatorio.
- **`toMetconConfig()` e `toMetconResultLog()`** (`src/utils/metconGenerator.ts:4332-4477`): consumano già `movements: MetconMovementItem[]` piatto (+ `intervalSequence.stations[].movements` per `interval`). I WOD multi-cardio generati da `MCP-2` sono intrinsecamente compatibili con il round-trip Backup V2 senza cambiare `backupService.ts`.
- **Nessuno stato runtime prematuro:** non creare `intervalState` né `MetconCompletionRecord` in fase di generazione.
- **Finding `E1-SF` (`OPEN / SEPARATE`):** `resolveIntervalMovementForPersistence()` (`src/utils/metconGenerator.ts:4242-4262`) delega a `buildMetconMovementSemanticSnapshot()` (`src/utils/metconSemanticSnapshot.ts:130-140`), che mantiene il fallback nominale se `variantId` è assente/vuoto. Resta **completamente fuori perimetro** da `MCP-2` e non va modificato in questa fase.

---

## 15. Architettura Raccomandata (18 Punti di Design)

Nessun codice di produzione viene introdotto in questo documento; si definiscono contratti e responsabilità concettuali.

1. **Stato attuale:** tupla e output mono-cardio (`cardio?` / `cardioMovement?`), `GeneratorOptions.functionalCount` limitato a `0..3`, nessuna partizione Pareto per `(f, c)`, fallback hardcodato `3 -> 2`, cache key `cr:` singolare, validatori senza tetto `<= 6`.
2. **Stato target:** `cardios[]` / `cardioMovements[]` come unica fonte di verità, proiezioni singolari `undefined` per `0` e `>= 2`, cardinalità `f + c <= 6` esplicita/adattiva, ricerca ibrida partizionata (D), Pareto 5D intra-`(f, c)`, finestra fair sul budget globale `64`, `interval` collegato direttamente a `cardioCandidates[]`.
3. **Confini dei moduli:** nessuna modifica a `metconHardFilter.ts`, `defaultVariants.ts`, `intervalEngine.ts`, `backupService.ts`, WOD predefiniti o UI (`MetconGeneratorModal.tsx`).
4. **Tipo `CandidateTuple` (`metconSpaceGenerator.ts`):** sostituire `cardio?: MetconCandidate` come fonte primaria con `cardios: readonly MetconCandidate[]` (ordinate per `variantId`), più getter/proiezione read-only `cardio` quando `cardios.length === 1`.
5. **Generazione combinatoria multi-cardio (`metconSpaceGenerator.ts`):** generalizzare `makeTuple` e `emitTuplesAtLeaf` per emettere sottoinsiemi di cardinalità `c` (non solo `0` o `1`) da `searchOrderCardio`, rispettando `redundancyGroup` e `variantId` distinti.
6. **Budget di esplorazione per partizione (`metconSpaceGenerator.ts`):** estendere `computeMaxExplorationBudget` per supportare una coppia `(f, c)` e la ripartizione della quota `<= 2400` tra le partizioni ammissibili con ridistribuzione dell'avanzo delle partizioni piccole.
7. **Estensione `GeneratorOptions` (`metconGenerator.ts`):** allineare `functionalCount?: MetconMovementCountValue` e aggiungere `cardioCount?: MetconMovementCountValue`, inoltrando entrambi a `normalizeMetconGenerationRequest()`.
8. **Pianificatore delle partizioni ammissibili (`metconGenerator.ts`):** funzione pura che riceve richiesta normalizzata, formato (`isInterval`), `cardioPolicy`, dimensioni reali dei pool filtrati e restituisce la lista ordinata di coppie `(f, c)` fattibili (enforcing `minF = 2` legacy e `minF = 0` interval, più pre-check divisibilità EMOM `f + c`).
9. **Modello `GeneratedMetconBase` (`metconGenerator.ts`):** aggiungere `cardioMovements: readonly MetconMovementItem[]` come fonte primaria e derivare `cardioMovement` read-only solo quando `length === 1`. Aggiornare i failure builder con `cardioMovements: []` e `cardioMovement: undefined`.
10. **Cache key & tuple key (`metconGenerator.ts`):** serializzare `cardios[]` / `cardioMovements[]` ordinati canonicamente in `getCanonicalTupleKey` e `buildCanonicalMetconValidationKey`, registrando tutti i `variantId` cardio in `refIds` per l'invarianza `allowConditional`.
11. **Finestra fair (`buildValidationWindow`):** costruire un iteratore *round-robin* deterministico tra le partizioni `(f, c)` così che il budget globale `64` venga condiviso equamente anziché monopolizzato da un'unica cardinalità.
12. **Scoring (`metconCompositionScorer.ts`):** aggiornare `getCanonicalMovements` per includere tutti gli elementi di `tuple.cardios`; generalizzare `hasCardio` / `scoreProfileAffinity` per riconoscere `cardioCount` (`0` / `1` / `>= 2`) senza alterare le 5 dimensioni né `totalScore: null`.
13. **Selector Pareto (`metconCompositionSelector.ts`):** partizionare i candidati per `(f, c)` prima di `computeParetoFrontier()`, mantenere intatte le 5 dimensioni e `allowCardioOnly` opt-in; implementare la selezione cross-partizione discreta scelta dall'architetto (§8.2) senza somme pesate.
14. **Assembly & istruzioni (`metconGenerator.ts`):** in `tryExecuteSinglePipelineSpec` e `assembleAndValidateCandidate`, sostituire ogni assunzione `targetCount + 1` e ogni testo singolare con `cardioMovements.length` e descrizione di tutte le stazioni cardio.
15. **Pipeline `interval` (`metconGenerator.ts`):** in `tryExecuteSingleIntervalPipelineSpec`, mappare `tuple.cardios.map(toIntervalComposerCandidate)` verso `composeIntervalSequence()` e costruire `cardioMovements` da tutti gli elementi di `tuple.cardios`, preservando `D1-A` (`allowConditional = false`).
16. **Fallback L1/L2 (`metconGenerator.ts`):** rimuovere `initialTargetCount === 3 -> 2` e applicare la matrice esplicito/adattivo di §9.1 sia per formati legacy sia per `interval`, mantenendo `D1-A` assoluto su `interval`.
17. **Validazione (`metconValidation.ts`):** estendere sia `validateGeneratedMetcon` sia `validateIntervalGeneratedMetcon` a `cardioMovements[]`, verificare unicità `variantId`, `distinctCount <= 6`, proiezione singolare `cardioMovement` coerente (`undefined` quando `length !== 1`), e `cardioPolicy`.
18. **Dipendenze, rischi & test richiesti:** nessuna nuova dipendenza npm; rischio principale di disallineamento temporaneo verso `MetconGeneratorModal.tsx` (da mitigare tenendo il path UI protetto fino a `MCP-5`); copertura test obbligatoria secondo la matrice in §17.

---

## 16. Mappa dei File per la Futura Implementazione `MCP-2`

*(Nessuno di questi file è stato modificato in questo design gate.)*

| File | Tipo intervento previsto | In scope `MCP-2`? |
|---|---|---|
| `src/utils/metconSpaceGenerator.ts` | `CandidateTuple.cardios[]` + proiezione `cardio`, combinazioni multi-cardio, quote partizionate `<= 2400`, pruning anticipato | **Sì** |
| `src/utils/metconCompositionScorer.ts` | `getCanonicalMovements` su `cardios[]`, affinità profilo multi-cardio (`5D`, `totalScore: null`) | **Sì** |
| `src/utils/metconCompositionSelector.ts` | Partizionamento intra-`(f, c)` per Pareto 5D, controllo `allowCardioOnly` su `cardios[]`, meta-selezione cross-partizione (§8.2) | **Sì** |
| `src/utils/metconValidation.ts` | Supporto `cardioMovements[]`, proiezione singolare esatta, unicità `variantId`, `distinctCount <= 6`, regole legacy e `interval` | **Sì** |
| `src/utils/metconGenerator.ts` | `GeneratorOptions` (`0..6` + `cardioCount`), pianificatore partizioni, `GeneratedMetconBase.cardioMovements[]`, cache key canonica multi-cardio, finestra fair su budget `64`, EMOM `f + c`, `interval` → `cardioCandidates[]`, fallback L1/L2 differenziato | **Sì** |
| `src/tests/metconSpaceGenerator.test.ts` (o suite dedicata) | Test combinatori multi-cardio, `redundancyGroup`, determinismo e cap `2400` | **Sì** |
| `src/tests/metconCompositionScorer.test.ts` / `metconCompositionSelector.test.ts` | Test Pareto intra-`(f, c)`, assenza bias cross-cardinalità, `totalScore === null`, `allowCardioOnly` | **Sì** |
| `src/tests/metconGeneratorDeterminism.test.ts` / `metconIntervalPipeline.test.ts` | Cache key multi-cardio, budget `64` fair, cache-before-budget, `D1-A` | **Sì** |
| `src/types/metconEngine.ts` / `src/utils/metconProfiles.ts` | Solo se necessario per tipi condivisi proiezione `cardioMovements` / diagnostica cardinalità (preferibilmente evitare cambi a contratti `MCP-1` già accettati) | Minimal / solo se approvato |
| `src/utils/metconDurationPolicy.ts`, `src/utils/metconTiming.ts`, `src/utils/intervalEngine.ts` | Policy durata `35'`, `OQ-3`, `OQ-4`, `OQ-7` | **NO** (`MCP-3` / `MCP-R4C`) |
| `src/utils/metconHardFilter.ts`, `src/data/defaultVariants.ts` | Catalogo e policy D1-A | **NO** |
| `src/utils/backupService.ts`, `src/utils/metconSemanticSnapshot.ts` | Schema Backup V2 e `E1-SF` | **NO** |
| `src/components/MetconGeneratorModal.tsx`, `src/utils/metconUiOptions.ts` | Rendering `cardioMovements[]` e filtri UI | **NO** (`MCP-5`) |
| `src/data/crossfitBenchmarkWods.ts`, `src/data/navySealWorkouts.ts` | WOD predefiniti (`D6`) | **NO** |

---

## 17. Matrice di Accettazione Tecnica (20 Scenari)

*(Stato basato sui test reali rilevati in `src/tests/` alla data odierna.)*

| # | Scenario | Risultato atteso | Copertura test esistente | Test da aggiungere/estendere in `MCP-2` |
|---|---|---|---|---|
| 1 | `6F + 0C` legacy (`amrap`/`for_time`/`emom`) | Valido se pool & divisibilità EMOM ok; `cardioMovements=[]`, `cardioMovement=undefined` | Assente (oggi `max F=3`) | Nuovo test E2E + validator |
| 2 | `5F + 1C` legacy | Valido; `cardioMovements.length===1`, `cardioMovement===cardioMovements[0]` | Assente | Nuovo test E2E + proiezione |
| 3 | `4F + 2C` legacy | Valido; `cardioMovements.length===2`, **`cardioMovement===undefined`** | Assente | Nuovo test E2E + validator |
| 4 | `3F + 3C` legacy | Valido; `cardioMovements.length===3`, `cardioMovement===undefined` | Assente | Nuovo test E2E + validator |
| 5 | `2F + 4C` legacy | Valido; `cardioMovements.length===4`, `cardioMovement===undefined` | Solo normalizzazione (`metconProfiles.test.ts:684`) | Nuovo test E2E motore |
| 6 | `2F + 5C` o `4F + 3C` (`total = 7`) | Rifiutato esplicitamente (`invalid_movement_count` / validator) | Normalizzazione (`metconProfiles.test.ts:710`) | Estendere validator legacy e `interval` |
| 7 | `cardioCount: 4` su `interval` D1-A (catalogo corrente `C=3`) | Fallimento diagnostico onesto, **zero** bypass `conditional` o `allowedFormats` | Assente (solo normalizzazione `MCP-1-R1`) | Nuovo test E2E `interval` D1-A |
| 8 | `0F + 3C` / `1F + 3C` su `interval` | Valido se `allowCardioOnly` / policy coerente; `cardioCandidates` multipli passati al composer | Mono-cardio (`metconIntervalPipeline.test.ts:1713`) | Nuovo test multi-cardio `interval` |
| 9 | `functionalCount` esplicito + `cardioCount` esplicito infattibile | Zero riduzione silenziosa; diagnostica chiara | Parziale legacy (`2..3`) | Estendere fallback test |
| 10 | `functionalCount` adattivo + `cardioCount: 5` su `amrap` / `'random'` | Rifiuto `MCP-1-R1` preservato | Presente (`metconProfiles.test.ts:652-774`) | Regressione invariata |
| 11 | `functionalCount` adattivo + `cardioCount` adattivo (`null, null`) | Sceglie una partizione `(f, c)` ammissibile (`f>=2` legacy, `f+c<=6`) senza preset rigido | Assente multi-cardio | Nuovo test E2E adattivo |
| 12 | Duplicato `variantId` tra cardio e funzionali o intra-cardio | Rifiutato da space generator e validator | Parziale mono-cardio | Estendere validator test |
| 13 | Pareto 5D intra-`(f, c)` e zero dominanza cross-cardinalità | `(2,1)` e `(5,1)` mai confrontati per dominanza; `totalScore === null` | Solo single-pool (`metconCompositionSelector.test.ts`) | Nuovo test partizionamento |
| 14 | `emom` `alternating_station` con `n=6` e durata divisibile/non divisibile | `12'/18'/24'` ammessi; `10'/15'/20'` rifiutati o partizione scartata; istruzioni plurali | Assente (`targetCount+1` oggi) | Nuovo test EMOM `f+c` |
| 15 | Budget globale `64` esaurito tra più partizioni | Arresto pulito a `64` validazioni uniche, nessuna partizione monopolizza | Cache/budget (`metconIntervalPipeline.test.ts:1028-1175`) | Estendere fair-window test |
| 16 | Cache hit valido/invalido a tentativo `64` con multi-cardio | Cache lookup prima dell'addebito budget (`budgetExhaustedBeforeValidation === false`) | Presente mono-cardio (`metconIntervalPipeline.test.ts:1141, 1175`) | Estendere chiave `cr:` multi-cardio |
| 17 | Determinismo riordino mappe e pool multi-cardio | Chiave cache, tupla e vincitore identici a parità di seed | Presente mono-cardio (`metconGeneratorDeterminism.test.ts:696-720`) | Estendere a `>= 2` cardio |
| 18 | Fallback L2 `conditional` su `interval` | Sempre bloccato (`allowConditional === false`) | Presente (`metconIntervalPipeline.test.ts`) | Regressione invariata |
| 19 | Round-trip Backup V2 di WOD multi-cardio appena generato | `schemaVersion === 2`, tutti i movimenti preservati in `movements[]` | Presente mono-cardio (`metconIntervalPersistence.test.ts:623`) | Nuovo test round-trip multi-cardio |
| 20 | WOD predefiniti `D6` (`cf_filthy_fifty`, `seal_daniel`, `cf_the_seven`, `cf_clovis`) | Nessun impatto, nessuna validazione `<= 6` / `<= 35'` applicata | Separazione architetturale verificata | Smoke test regressione D6 |

---

## 18. Rischi e Decisioni Architetturali Ancora Necessarie

| ID | Rischio / Decisione aperta | Impatto | Opzioni / Azione richiesta prima di codificare `MCP-2` |
|---|---|---|---|
| **DA-1** | **Politica di selezione cross-partizione (§8.2)** | Determina quale `(f, c)` vince nelle richieste adattive senza violare il Pareto 5D. | Confermare formalmente **Alternativa 2** (tier completezza/fallback + tie-break seedato) vs **Alternativa 1** (puro ordine seedato) o eventuali preferenze profilo approvate. |
| **DA-2** | **Calibrazione `hasCardio` in `scoreProfileAffinity()` (`metconCompositionScorer.ts:839-870`)** | Oggi booleano (`0` vs `>=1`). Con `>=2` cardio serve evitare di appiattire `(4,2)` e `(5,1)` o premiare involontariamente il cardio. | Approvare la semantica esatta della sotto-metrica interna di affinità cardio (`0`, `1`, `>=2`) preservando le 5 dimensioni invariate e `totalScore: null`. |
| **DA-3** | **Gap catalogo `interval` D1-A (`C max = 3`)** | Le richieste `interval` con `cardioCount >= 4` sono matematicamente impossibili sul catalogo corrente. | Confermare che in `MCP-2` restituiscano errore diagnostico pulito; eventuale ampliamento `allowedFormats` sul catalogo resta una fase separata di data curation. |
| **DA-4** | **`RUNTIME_MAX_CARDIO_POOL_SIZE = 4` vs `9` cardio unici legacy** | Mantenendo `4`, anche con `cardioCount: 4` il motore vede solo 4 cardio pre-selezionati (spazio `(2,4)` ridotto a `1` sola combinazione cardio). | Confermare se restare a `4` in `MCP-2` (coerente col vincolo di non aumentare budget/pool senza approvazione) o rivedere il pool size con pruning sui `9` gruppi non ridondanti. |
| **DA-5** | **Posizionamento cardio in `allMovements` legacy** | `metconValidation.ts:1399` oggi ammette cardio solo all'indice `0`. | Confermare prefisso contiguo `[...cardioMovements, ...functionalMovements]` per i formati legacy (compatibilità ordinamento/testo) vs libertà posizionale anche legacy. |
| **DA-6** | **Cutover UI `MetconGeneratorModal.tsx` (`MCP-5`)** | La UI attuale legge solo `currentMetcon.cardioMovement` (`undefined` quando `length >= 2`). | Mantenere il filtro UI attuale invariato (non esporre selettori multi-cardio in UI finché `MCP-5` non è completata) e documentare la protezione lato UI/adapter. |
| **DA-7** | **Divisibilità `emom` con `n = 5..6` e cap `35'` (`MCP-3`)** | Con durata richiesta `10' / 15' / 20'`, `alternating_station` non divide `6`. | Confermare che la partizione non divisibile venga scartata in pre-check (in adattivo) o restituisca errore diagnostico esplicito (in esplicito). |

---

## 19. Proposta di Sequenza Implementativa in Sottofasi Verificabili

*(Sequenza allineata alla roadmap esistente `docs/audit/MCP-0-decision-matrix-and-roadmap.md`, senza introdurre nuovi ID permanenti né avviare alcuna implementazione.)*

1. **Pre-gate architettonico (decisione utente su `DA-1`–`DA-7`):** conferma scritta di selezione cross-partizione, affinità `scoreProfileAffinity` multi-cardio, cap pool cardio `4` vs altro, e posizionamento cardio legacy.
2. **Sottofase A — Spazio di ricerca & tuple canoniche (`metconSpaceGenerator.ts`):** `cardios[]` source-of-truth + proiezione `cardio`, combinazioni multi-cardio con `redundancyGroup`, ripartizione quota `<= 2400` per `(f, c)`, test unitari dedicati.
3. **Sottofase B — Scoring, Selector Pareto e Validazione (`metconCompositionScorer.ts`, `metconCompositionSelector.ts`, `metconValidation.ts`):** `getCanonicalMovements` multi-cardio, partizionamento intra-`(f, c)`, meta-selezione cross-partizione approvata, validatori legacy e `interval` (`cardioMovements[]`, `distinctCount <= 6`, proiezione singolare esatta), test unitari.
4. **Sottofase C — Integrazione pipeline, cache key, budget fair e fallback (`metconGenerator.ts`):** `GeneratorOptions` (`0..6`, `cardioCount`), pianificatore partizioni (`minF = 2` legacy / `0` interval), EMOM `f + c`, `interval` → `cardioCandidates[]`, cache key canonica multi-cardio, finestra fair `64`, fallback L1/L2 differenziato (`D1-A` intatto), test E2E + determinismo + round-trip Backup V2.
5. **Verifica di chiusura `MCP-2`:** `npx tsc --noEmit`, suite mirata, suite completa Vitest, `npm run build` (PWA/Workbox), verifica invarianti `D6`, `D1-A`, `totalScore === null`, `BACKUP_SCHEMA_VERSION === 2`, prima di passare a **`MCP-3`**.

*(Restano su binari separati e non modificati: **`MCP-3`**, **`MCP-R4C`**, **`MCP-4`**, **`MCP-5`**, **`MCP-6`**, e il finding **`E1-SF`**.)*

---

## Verdetto Finale

**`MCP-2 DESIGN COMPLETED — READY FOR ARCHITECT REVIEW`**

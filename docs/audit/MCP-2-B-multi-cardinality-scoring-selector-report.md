# MCP-2-B — Multi-Cardinality Scoring & Pareto Selector — Deliverable Report

**Data:** 2026-12-28  
**Fase:** `MCP-2-B` (Multi-Cardinality Scoring & Pareto Selector)  
**Modalità:** Implementazione controllata a perimetro rigoroso  
**Verdetto:** **MCP-2-B COMPLETED — READY FOR ARCHITECT REVIEW**

---

## 1. File modificati e creati

### File applicativi modificati
1. `src/utils/metconCompositionScorer.ts`
2. `src/utils/metconCompositionSelector.ts`

### File di test modificati
3. `src/tests/metconCompositionScorer.test.ts`
4. `src/tests/metconCompositionSelector.test.ts`

### File documentale creato
5. `docs/audit/MCP-2-B-multi-cardinality-scoring-selector-report.md`

Nessun altro file è stato creato, modificato o eliminato. Tutti i moduli fuori perimetro (`metconSpaceGenerator.ts`, `metconGenerator.ts`, `metconValidation.ts`, UI, persistenza, Backup V2, preset WOD, `metconDurationPolicy.ts`, `defaultVariants.ts`) sono rimasti intatti.

---

## 2. Contratti implementati e aggiornati

### 2.1 Scorer (`src/utils/metconCompositionScorer.ts`)
- `ScorableCandidateTuple` supporta sia il modello canonico `CandidateTuple` (`cardios: readonly MetconCandidate[]`) sia la forma legacy (`cardios?`, `cardio?`).
- `getCanonicalCardios()`, `getCanonicalMovements()` e `getCanonicalFunctionals()` applicano guardie `Array.isArray(...)` e ordinamento canonico per `variantId`, rendendo tutte le valutazioni indipendenti dall'ordine di input.
- `candidateVariantIds` è costruito tramite `Array.from(new Set(canonicalAllMovements.map(m => m.variantId)))`, garantendo tutti gli ID distinti di funzionali + tutti i cardio in ordine canonico.
- `scoreMotorPattern()` e `scoreMuscleDistribution()` operano esclusivamente sui movimenti funzionali (`canonicalFunctionals`), senza contaminazione dai cardio.
- `hasCardio = canonicalCardios.length > 0` resta strettamente binario in `scoreProfileAffinity()` (DA-2: nessun premio automatico per `cardios.length >= 2` rispetto a `1`).
- `scoreJointSpinalStress()` e `scoreContextSynergy()` valutano tutti i movimenti della tupla (`canonicalAllMovements`), distinguendo nel rationale di contesto tra singola stazione (`"una stazione cardio aggiuntiva"`) e più stazioni (`"${cardioStationCount} stazioni cardio aggiuntive"`), senza alcuna penalizzazione o bonus numerico aggiuntivo.
- `totalScore` resta rigorosamente `null`, con preservazione delle 5 dimensioni (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`) e degli stati `fully_evaluable`, `partially_evaluable`, `not_evaluable`, `not_applicable` senza mai convertire `null` in `0`.

### 2.2 Selector (`src/utils/metconCompositionSelector.ts`)
- **Metadati di selezione non persistenti:**
  - `SelectionFallbackLevel`: `'none' | 'level_1_count_reduction' | 'level_2_conditional_admission'`
  - `SelectionTemporalEvaluability`: `'evaluable' | 'fully_evaluable' | 'partially_evaluable' | 'not_applicable' | 'not_evaluable'`
  - `CandidateSelectionMetadata`: `{ readonly fallbackLevel?: SelectionFallbackLevel; readonly temporalEvaluability?: SelectionTemporalEvaluability }`
  - `ScoredCandidateEntry<TTuple extends ScorableCandidateTuple = CandidateTuple>` include `readonly selectionMetadata?: CandidateSelectionMetadata`.
- **Parametri e cardinalità esplicita/adattiva:**
  - `MetconCompositionSelectorParams<TTuple>` introduce `requestedFunctionalCount?: MetconMovementCountValue | null` e `requestedCardioCount?: MetconMovementCountValue | null` (`null`/`undefined` = adattivo; `0..6` = esplicito, senza riduzione silenziosa se nessuna partizione soddisfa la richiesta).
- **Diagnostica estesa in modo non-breaking:**
  - `PartitionCardinality`, `CrossPartitionSelectionTier`, `PartitionExclusionReason`, `ExcludedPartitionDiagnostic`.
  - Campi opzionali aggiunti a `MetconSelectionDiagnostics`: `examinedPartitionCount`, `validPartitionCount`, `nonEmptyFrontierPartitionCount`, `selectedPartition`, `crossPartitionDecisionLevel`, `tieBreakReason`, `excludedPartitions` (mantenuti opzionali per non rompere i builder di errore in `metconGenerator.ts`, rimasto non modificato).
- **Validazione strutturale:**
  - Supporto sia a `cardios[]` canonico sia a `cardio` legacy tramite `resolveTupleCardios()`.
  - Conservazione di `allowCardioOnly` opt-in (`false` di default), controllo unicità `variantId`, verifica `isCardio` per ciascun array e tetto complessivo `totalMovements <= METCON_MAX_TOTAL_MOVEMENTS` (`6`).

---

## 3. Strategia Pareto 5D intra-partizione (DA-1)

1. I candidati strutturalmente validi vengono raggruppati per partizione di cardinalità `(f, c) = (functionals.length, cardios.length)`.
2. Le partizioni incompatibili con `requestedFunctionalCount`, `requestedCardioCount` o con `effectiveCardioPolicy` (`required` / `prohibited`) vengono escluse e tracciate in `excludedPartitions` senza riduzioni silenziose.
3. `paretoDominates()` resta esclusivamente 5-dimensionale (nessuna somma pesata, nessuna 6ª dimensione, nessun confronto di cardinalità).
4. `computeParetoFrontier()` viene invocato separatamente su ciascuna partizione ammissibile con almeno una dimensione numerica valutabile: una tupla con cardinalità `(2, 1)` non può mai dominare o eliminare per Pareto una tupla `(5, 1)` o viceversa.
5. Quando tutte le dimensioni sono non valutabili, nessuna frontiera numerica viene inventata (`frontier: []`, `allDimensionsNonEvaluable: true`) e la selezione prosegue tramite criteri discreti e tie-break deterministico strutturale.

---

## 4. Strategia discreta cross-partizione (DA-1 / DA-2)

Dopo il narrowing intra-partizione (`narrowPoolByDiscreteTiers()`), la scelta tra le partizioni ammissibili procede esclusivamente su livelli discreti ordinati, senza pesi compositi:

1. **Livello 1 — Provenienza fallback (`fallbackLevel`):**  
   `none` (rank 0) > `level_1_count_reduction` (rank 1) > `level_2_conditional_admission` (rank 2) > non specificato (rank 3). Un metadato omesso non viene mai promosso a `'none'`.
2. **Livello 2 — Valutabilità temporale (`temporalEvaluability`):**  
   `evaluable` / `fully_evaluable` (rank 0) > `partially_evaluable` (rank 1) > `not_applicable` (rank 2) > `not_evaluable` (rank 3) > non specificato (rank 4). Un metadato omesso non viene mai promosso a `'evaluable'`.
3. **Livello 3 — Completezza valutativa 5D:**  
   Partizioni con almeno una dimensione valutabile prevalgono su partizioni totalmente non valutabili; a parità, prevale il minor numero di dimensioni applicabili in stato `'partially_evaluable'` o `'not_evaluable'` (`'not_applicable'` non viene mai conteggiato come dato mancante).
4. **Preferenza cardio soft binaria (`prefer_if_available` con `!hadPriorContextCardio`):**  
   Privilegia partizioni con `cardioCount > 0` rispetto a `cardioCount === 0`, senza mai premiare `cardioCount >= 2` rispetto a `cardioCount === 1`. Se `hadPriorContextCardio === true`, mantiene il confronto neutro tra partizioni con e senza cardio aggiuntivo.
5. **Livello 4 — Tie-break deterministico da seed:**  
   Se più partizioni sopravvivono equivalenti, la partizione vincente è scelta deterministicamente sulle partizioni ordinate canonicamente per `(functionalCount, cardioCount)` tramite `${seed}::pareto_partition`; il candidato vincente all'interno del pool della partizione è scelto tramite `${seed}::pareto_selector`.

---

## 5. Alimentazione dei metadati `selectionMetadata` in `MCP-2-C`

Il contratto `CandidateSelectionMetadata` è volutamente puro, opzionale e non persistente in `MCP-2-B`. Nella futura fase `MCP-2-C`, `metconGenerator.ts` dovrà popolare `selectionMetadata` al momento della costruzione dei `ScoredCandidateEntry`:
- **`fallbackLevel`**: mappato direttamente dal `MetconFallbackLevelId` (`'none' | 'level_1_count_reduction' | 'level_2_conditional_admission'`) realmente applicato al tentativo/partizione durante l'orchestrazione di generazione (mai dedotto dalla cardinalità della tupla).
- **`temporalEvaluability`**:
  - per il formato `interval`, derivato da `metcon.intervalDurationSummary?.durationEvaluability`;
  - per i formati `amrap`, `emom`, `for_time` (e gli altri protocolli validati), mappato dal contratto reale di durata/validazione effettivamente verificato dal formato (es. `'evaluable'` quando la durata prescritta/time cap è deterministica e validata, `'not_applicable'` quando il formato non prevede una durata deterministica applicabile), senza inventare stime o deduzioni dalla cardinalità.

---

## 6. Test aggiunti

### `src/tests/metconCompositionScorer.test.ts` — `describe('MCP-2-B — Multi-Cardio Scoring & DA-2 Invariants', ...)`
- Valutazione corretta di 0, 1, 2, 3 e 4 cardio in `cardios[]`.
- Inclusione di tutti gli ID distinti in `candidateVariantIds` in ordine canonico.
- Isolamento di `motorPattern` e `muscleDistribution` sui soli funzionali.
- Indipendenza completa dall'ordine sia per `functionals` sia per `cardios`.
- Invarianza binaria `DA-2` in `profileAffinity` per `c >= 2` vs `c === 1` su tutti e 5 i profili canonici (`aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, `low_impact_aerobic`).
- Valutazione di `jointSpinalStress` e `contextSynergy` su tutti i cardio + `totalScore === null`.
- Preservazione stretta degli stati `fully_evaluable`, `partially_evaluable`, `not_evaluable`, `not_applicable` senza coercizione `null -> 0`.

### `src/tests/metconCompositionSelector.test.ts` — `describe('MCP-2-B — Multi-Cardinality Pareto & Discrete Cross-Partition Selector', ...)`
- Calcolo Pareto rigorosamente intra-partizione (nessuna dominanza tra `(2,1)` e `(5,1)`; eliminazione di tuple dominate solo dentro la stessa partizione).
- Gerarchia discreta cross-partizione:
  - Livello 1: `'none' > 'level_1_count_reduction' > 'level_2_conditional_admission' > unspecified`;
  - Livello 2: `'evaluable' > 'partially_evaluable' > 'not_applicable' > 'not_evaluable' > unspecified`;
  - Livello 3: completezza 5D (`not_applicable` non conteggiato come mancante).
- Determinismo seedato e indipendenza dall'ordine di input, senza bias verso 6 movimenti o preset.
- Rispetto di cardinalità esplicita completa (`f, c`), parziale (`f, null` / `null, c`), e rifiuto senza riduzione silenziosa se nessuna partizione soddisfa la richiesta esplicita, con registrazione in `excludedPartitions`.
- Supporto `allowCardioOnly` opt-in, `cardioPolicy` (`required`, `prohibited`, `prefer_if_available` strettamente binario senza premio `c >= 2` su `c === 1`).
- Gestione di tutte le dimensioni non valutabili senza punteggi inventati e compatibilità con chiamanti legacy `ScorableCandidateTuple` con `cardio` singolare.

---

## 7. Verifiche eseguite ed esiti reali

| Controllo | Comando | Exit Code | Esito osservato |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | `0` | Nessun errore |
| Test mirati Scorer & Selector | `npx vitest run src/tests/metconCompositionScorer.test.ts src/tests/metconCompositionSelector.test.ts` | `0` | `2/2` file, `54/54` test superati (`39` scorer + `15` selector), durata `1.52s` |
| Suite completa | `npm run test` | `0` | `85/85` file, `1281/1281` test superati, durata `283.77s` |
| Build di produzione + PWA | `npm run build` | `0` | `vite v8.3.6`, `1952 modules transformed`, `2.04s`; `PWA v2.0.0` (`generateSW`, `precache 20 entries`, `3091.73 KiB`, `dist/sw.js`) |
| ESLint | — | N/A | **NO_ESLINT_CONFIG**: nessuna configurazione ESLint nel repository (`npm run lint` esegue `tsc --noEmit`; TypeScript non viene riportato come ESLint) |
| Diff Git | — | N/A | **NO_GIT**: directory `.git` assente nel workspace `/app/applet` |

---

## 8. Note residue e confini

- `MCP-2-C` (orchestrazione in `metconGenerator.ts` e alimentazione runtime multi-cardio) **non** è stata avviata.
- Nessun gap o deviazione all'interno del perimetro `MCP-2-B`.

---

**VERDETTO FINALE:** `MCP-2-B COMPLETED — READY FOR ARCHITECT REVIEW`

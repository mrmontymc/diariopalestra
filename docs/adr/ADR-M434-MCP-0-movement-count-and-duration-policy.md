# ADR-M434-MCP-0 — Formalizzazione Architetturale: Cardinalità Movimenti (max 6, multi-cardio) e Policy Durata METCON (35' iniziale + progressione storica)

- **Identificativo:** `ADR-M434-MCP-0`
- **Fase:** `MCP-0` (*Architectural Decision Formalization & Contract Definition*)
- **Data:** 28 dicembre 2026
- **Stato:** `formalized (pending independent review & user authorization)`
- **Modalità della fase:** `STRICT READ-ONLY` su codice, tipi, test, configurazioni, catalogo, persistenza, UI e Backup V2.
- **Documenti collegati:**
  - `docs/audit/METCON-MOVEMENT-COUNT-DURATION-ARCHITECTURAL-AUDIT.md` (audit di base)
  - `docs/audit/MCP-0-decision-matrix-and-roadmap.md` (matrice OQ-1–OQ-8 e roadmap tecnica proposta)
  - `docs/audit/MCP-0-formalization-report.md` (report conclusivo MCP-0)
  - `docs/adr/001-metcon-engine-boundaries.md`, `002-metcon-engine-design-decisions.md`, `003-metcon-engine-context-and-profile-contracts.md`
  - `docs/adr/ADR-M434-B4-001-metcon-domain-and-duration-architecture.md`
  - `docs/adr/ADR-M434-R5-P1-metcon-interval-generator-architecture.md`
  - `docs/adr/ADR-M434-R5-P2-metcon-interval-technical-specification.md`
  - `docs/audit/R5-2-2-E1-persistence-adapter-implementation-report.md` (finding E1 **separato**, non risolto)

> **Convenzione epistemica adottata in questo ADR:**
> - `[PROD-APPROVED]` Decisione di prodotto esplicitamente approvata dall'utente.
> - `[ARCH-FORMALIZED]` Decisione architetturale formalizzata in `MCP-0` (non ancora implementata).
> - `[VERIFIED]` Comportamento verificato direttamente nel codice reale al 28/12/2026.
> - `[TO-VERIFY]` Aspetto che richiede verifica aggiuntiva in fasi successive.
> - `[PROPOSED]` Proposta tecnica non ancora approvata.
> - `[NOT-IMPLEMENTED]` Non presente nel codice corrente.

---

## 1. Contesto

L'audit `METCON-MOVEMENT-COUNT-DURATION-ARCHITECTURAL-AUDIT.md` e la verifica diretta del codice hanno dimostrato che il motore METCON attuale (`METCON_GENERATOR_RULES_VERSION = '2.3.0'`, `src/utils/metconGenerator.ts:120`) presenta limiti strutturali rispetto alle nuove decisioni di prodotto:

1. **Rappresentazione cardio singolare `[VERIFIED]`:** `CandidateTuple.cardio?: MetconCandidate` (`src/utils/metconSpaceGenerator.ts:23-26`) e `GeneratedMetconBase.cardioMovement?: MetconMovementItem` (`src/utils/metconGenerator.ts:166`).
2. **Cardinalità funzionale rigida e assenza di cap superiore `[VERIFIED]`:** `functionalCount?: 0 | 1 | 2 | 3` (`src/types/metconEngine.ts:211`, `src/utils/metconGenerator.ts:250`, `src/utils/metconProfiles.ts:577-595`); nessun tetto massimo nei validatori (`src/utils/metconValidation.ts:979, 1211-1215`).
3. **Assenza di limite iniziale di durata `[VERIFIED]`:** `validateRequestedDurationMin()` (`src/utils/metconDurationPolicy.ts:187-197`) verifica solo numero finito `> 0`.
4. **Accoppiamento `for_time` tra `durationMin` e `timeCapSec` `[VERIFIED]`:** `src/utils/metconGenerator.ts:2435` (`timeCapSec = requestedDurationMin * 60`), `src/utils/metconValidation.ts:1180`, `src/utils/metconGenerator.ts:4457-4459` (`toMetconConfig`).
5. **Discrepanza `isPersistableToRoutine` vs `toMetconConfig()` su `interval` `[VERIFIED]`:** `src/utils/metconGenerator.ts:3043-3050` marca `isPersistableToRoutine = true` se esiste `timeCapSec > 0` anche con `prescribedDurationSec === null`, ma `toMetconConfig()` (`src/utils/metconGenerator.ts:4427-4436`, strategia E1 Strict D2) lancia errore se `prescribedDurationSec` non è deterministica.
6. **Discrepanza `estimatedDurationSec` in runtime R4 `[VERIFIED]`:** `src/utils/intervalEngine.ts:374` imposta `estimatedDurationSec: prescribedDurationSec`, unico punto di produzione non-null in `src/`, mentre `src/utils/metconDurationPolicy.ts:353, 361, 373, 646` mantiene sempre `estimatedDurationSec: null`.
7. **Esplosione combinatoria `[VERIFIED]`:** `RUNTIME_MAX_FUNCTIONAL_POOL_SIZE = 18`, `RUNTIME_MAX_CARDIO_POOL_SIZE = 4`, `RUNTIME_MAX_TUPLES = 2400` (`src/utils/metconGenerator.ts:295-297`), budget globale di validazione `64` (`src/utils/metconGenerator.ts:121`).
8. **Scarsità del catalogo `interval` temporizzato sotto D1-A `[VERIFIED]`:** su `101` varianti in `INITIAL_EXERCISE_VARIANTS`, le `eligible` senza `allowedFormats` sono `43` (`40` funzionali + `3` cardio); quelle con prescrizione `unit === 'secondi'` sono solo `3` (`3` cardio e **`0` funzionali**).

---

## 2. Decisioni Architetturali Formalizzate (`OQ-1` – `OQ-8`)

### OQ-1 — Supporto multi-cardio canonico basato su array `[PROD-APPROVED]` `[ARCH-FORMALIZED]` `[NOT-IMPLEMENTED]`

**Evidenza attuale `[VERIFIED]`:**
- `src/utils/metconSpaceGenerator.ts:23-26`: `CandidateTuple` espone `readonly cardio?: MetconCandidate`.
- `src/utils/metconGenerator.ts:166, 875-879, 914-916, 2425, 2584, 3021-3029`: `cardioMovement` singolare è usato in assemblaggio, cache key (`cr:${cardioKey}`), diagnostica (`2064`) e nel ramo `interval` (`3021-3029`).
- `src/utils/metconCompositionScorer.ts:56, 120-127, 839`: `getCanonicalMovements()` aggiunge il singolo `tuple.cardio`; `hasCardio` è un booleano derivato da `tuple.cardio !== undefined`.
- `src/utils/metconValidation.ts:1072-1097` (`interval`) e `1218-1234, 1399-1404` (legacy): impongono al più 1 cardio (a indice `0` nei legacy).
- `src/components/MetconGeneratorModal.tsx:980-1046`: consumer UI diretto (`51` occorrenze complessive di `cardioMovement` in `src/` esclusi i test).

**Decisione formalizzata (valutazione `cardios[]` vs `cardioMovements[]`):**
Per rispettare la simmetria lessicale già presente in ciascun layer ed evitare **una doppia fonte di verità**:

| Layer | Campo canonico (unico source of truth) | Campo parallelo esistente | Proiezione legacy read-only (derivata) |
|---|---|---|---|
| Spazio candidati (`CandidateTuple`) | `readonly cardios: readonly MetconCandidate[]` | `readonly functionals: readonly MetconCandidate[]` | `readonly cardio?: MetconCandidate` — popolata **solo** se `cardios.length === 1`; `undefined` per `0` o `>= 2`. |
| Output generatore (`GeneratedMetconBase`) | `cardioMovements: MetconMovementItem[]` | `functionalMovements: MetconMovementItem[]` | `cardioMovement?: MetconMovementItem` — popolata **solo** se `cardioMovements.length === 1`; `undefined` per `0` o `>= 2`. |

**Regole vincolanti del contratto:**
- **Unica fonte di verità:** `cardios` (spazio candidati) e `cardioMovements` (output generato). Gli adapter, i validatori e la cache key devono leggere **solo** gli array canonici.
- **Zero duplicazioni scrivibili:** `cardio` e `cardioMovement` sono proiezioni **derivate in sola lettura**, mai accettate come input autonomo conflittuale.
- **Normalizzazione:**
  - `0` cardio → `[]`, proiezione singolare `undefined`.
  - `1` cardio → `[c0]`, proiezione singolare `c0` (compatibilità consumer esistenti).
  - `>= 2` cardio → `[c0, c1, ...]` in ordine canonico ASCII `variantId` dentro la tupla; proiezione singolare `undefined` (**mai** promuovere silenziosamente `cardios[0]` a `cardioMovement`!).
- **Confine adapter (`metconCandidateAdapter.ts`):** resta invariato nella conversione singola `ExerciseVariant -> MetconCandidate -> IntervalComposerCandidate` (`toIntervalComposerCandidate`, linee `725-756`); non deve inventare array o trasformazioni implicite.
- **Compatibilità consumer:** i consumer legacy (UI modale, test storici) vanno migrati in fase dedicata verso `cardioMovements`; durante la transizione, un consumer legacy che legge `cardioMovement` vedrà `undefined` quando i cardio sono `>= 2` (quindi la UI non deve essere abilitata a produrre `>= 2` cardio prima dell'adeguamento della modale).
- **Persistenza:** `MetconConfig` e `MetconResultLog` salvano già `movements: MetconMovementItem[]` piatto (+ `intervalSequence.stations[].movements` su `interval`). **Nessuna modifica richiesta allo schema Backup V2.**
- **Strategia di test:** round-trip canonico `0`, `1`, `2`, `3` cardio; rifiuto incoerenza tra `allMovements` e `functionalMovements + cardioMovements`; invariante `cardioMovement === undefined` quando `cardioMovements.length >= 2`; cache key invariante per permutazioni dell'array `cardios`.

---

### OQ-2 — Cardinalità funzionali e cardio (`<= 6` distinti, adattiva) `[PROD-APPROVED]` `[ARCH-FORMALIZED]` `[NOT-IMPLEMENTED]`

**Decisione di prodotto:**
- **Massimo 6 movimenti distinti complessivi** (`funzionali + cardio`) per ogni nuovo METCON generato su `amrap`, `for_time`, `emom`, `interval`.
- **`6` è un tetto massimo, non un obiettivo né un obbligo.**
- **Nessuna distribuzione predefinita obbligatoria:** combinazioni come `6+0`, `5+1`, `4+2`, `3+3` sono semplici casi possibili, **mai preset vincolanti**.
- Il motore sceglie autonomamente il numero e la distribuzione dei movimenti in funzione di stimolo, formato, durata, profilo, inventario, fattibilità e qualità della composizione.
- **Unicità:** un movimento ripetuto in più round o stazioni conta **una sola volta** (`distinctCount` per `variantId` univoco nei workout generati).
- **Esenzione D6 `[VERIFIED]`:** Benchmark CrossFit (`46`), Navy SEAL (`18`), `ALL_CROSSFIT_WODS` (`64`, inclusi `seal_daniel`, `cf_the_seven`, `cf_filthy_fifty` con `7–10` movimenti e `8` WOD `> 35'`), workout salvati, storici e legacy sono **totalmente esclusi** dal limite di 6.

**Contratto formalizzato:**
- Due sole proprietà di conteggio indipendenti opzionali in ingresso:
  - `functionalCount?: number` (intero `>= 0`, `<= 6`; rispetta vincoli specifici del formato, es. `0` ammesso solo con opt-in mono-cardio approvato);
  - `cardioCount?: number` (intero `>= 0`, `<= 6`; coerente con `cardioPolicy`).
- **Cardinalità totale SEMPRE derivata:** `totalDistinctCount = functionalCount + cardioCount` (funzione pura / getter derivato). **Vietato** aggiungere un terzo campo input indipendente `totalMovementCount` che possa contraddire la coppia `(functionalCount, cardioCount)`.
- **Vincolo hard universale sui nuovi workout generati:** `totalDistinctCount <= 6` (e `>= 1` per `interval` / `>= 2` per legacy salvo future autorizzazioni esplicite).
- **Triplice distinzione contrattuale obbligatoria (es. in diagnostica / metadata interni):**
  1. `requestedCardinality`: `{ functionalCount?: number; cardioCount?: number }` (solo se esplicitamente richiesto dall'utente; assente = scelta adattiva).
  2. `selectedCardinality`: `{ functionalCount: number; cardioCount: number }` (scelta internamente dal motore per lo specifico tentativo di generazione).
  3. `actualCardinality`: `{ functionalCount: number; cardioCount: number; totalDistinctCount: number }` (derivata dall'output generato contando i movimenti distinti per `variantId`).
- **UI:** `functionalCount` e `cardioCount` **non devono diventare controlli obbligatori**. L'utente deve poter lasciare la scelta completamente adattiva al motore.

---

### OQ-3 — Durata `interval` non deterministica `[PROD-APPROVED]` `[ARCH-FORMALIZED]` `[VERIFIED GAP]`

**Evidenza attuale `[VERIFIED]`:**
- `buildIntervalExecutionPlan()` (`src/utils/intervalEngine.ts:350-361`) calcola `durationEvaluability` (`evaluable | partially_evaluable | not_evaluable`), `deterministicKnownDurationSec` e `prescribedDurationSec` (`null` se non `evaluable`).
- **Incoerenza rilevata tra generatore e adapter persistenza E1:**
  - `src/utils/metconGenerator.ts:3043-3050`: `isPersistableToRoutine = hasDeterministicTotalDuration || (effectiveTimeCapSec > 0)`.
  - `src/utils/metconGenerator.ts:4427-4436` (`toMetconConfig()`): **lancia eccezione** quando `hasDeterministicDuration === false` anche se `timeCapSec > 0`, per rispettare Strict D2 e Backup V2 invariato (`MetconConfig.durationSec` obbligatorio `>= 0` in `src/utils/backupService.ts:1357`).
  - `src/utils/metconGenerator.ts:4342-4361` (`toMetconResultLog()`): **riesce** con `timeCapSec > 0` omettendo `durationSec`.

**Decisione formalizzata:**
1. Se `durationEvaluability === 'evaluable'` e `prescribedDurationSec > 0`: usare **exclusivamente** `prescribedDurationSec` calcolata da `buildIntervalExecutionPlan()` come durata prescritta canonica. Se supera il limite temporale applicabile (`maxDurationSec`, es. `2100s` iniziale), **rifiutare** la composizione.
2. Se `durationEvaluability !== 'evaluable'` (`partially_evaluable` o `not_evaluable`):
   - `prescribedDurationSec` resta **`null`** (mai `0`, mai sentinelle, mai durate stimate spacciate per prescritte).
   - Se `deterministicKnownDurationSec > maxDurationSec` (lower bound già oltre il limite): **rifiutare** matematicamente la composizione.
   - Altrimenti, quando il protocollo ammette la modalità vincolata da cap, la generazione temporale **richiede un `timeCapSec` esplicito, finito e positivo** (`<= maxDurationSec` in regime baseline).
   - `timeCapSec` **non sostituisce mai** `prescribedDurationSec` né `durationSec`.
3. **Allineamento contrattuale da eseguire in fase futura (non ora):** separare chiaramente «attivabile live (`toMetconResultLog`)» da «persistibile in routine (`toMetconConfig` / Backup V2)», oppure allineare `isPersistableToRoutine` al contratto Strict D2 di `toMetconConfig()`. Oggi `isPersistableToRoutine` sovra-promette persistibilità in routine per sequenze non deterministiche con `timeCapSec > 0`.

---

### OQ-4 — Compatibilità temporale `for_time` `[PROD-APPROVED]` `[ARCH-FORMALIZED]`

**Evidenza attuale `[VERIFIED]`:**
- `src/utils/metconGenerator.ts:2435`: `let timeCapSec = requestedDurationMin * 60;` per tutti i formati legacy incluso `for_time`.
- `src/utils/metconGenerator.ts:2439-2447`: `targetRounds` è derivato unicamente da `intensity` (`3` controlled, `4` default/challenging, `5` peak), indipendente da `durationMin` e `n` movimenti.
- `src/utils/metconValidation.ts:1180`: nel validatore legacy, `Math.abs(candidate.timeCapSec - candidate.durationMin * 60) > FLOAT_EPSILON` è errore hard.
- `src/utils/metconGenerator.ts:4457-4459` (`toMetconConfig()` legacy): salva `durationSec: gen.timeCapSec` **e** `timeCapSec: gen.timeCapSec`.
- `src/utils/metconGenerator.ts:4380` (`toMetconResultLog()` legacy): salva `timeCapSec: gen.timeCapSec` (senza `durationSec`).
- `src/utils/metconTiming.ts:666-668`: nei consumatori di dominio runtime, per `for_time` il cap è opzionale (`hasValidTimeCap ? metcon.timeCapSec : undefined`, nessun default `600s`).
- `src/components/MetconCustomizerModal.tsx:970, 994-995`: tratta `timeCapSec` come cap opzionale modificabile.
- **Nota legacy sui fallimenti:** `src/utils/metconGenerator.ts:501-502, 3820-3821` usano ancora `durationMin: 0, timeCapSec: 0` come sentinelle in esiti legacy `invalid_options` / `inventory_*` (non nei risultati `complete`, né su `interval` che usa `null`).

**Decisione formalizzata:**
- **Semantica legacy effettiva documentata:** nei `for_time` prodotti dal generatore legacy attuale, `durationMin` e `MetconConfig.durationSec` sono storicamente **alias del `timeCapSec`**, **non** durate stimate né prescritte di completamento.
- **Transizione sicura senza rotture:**
  - Non modificare lo schema `Backup V2` in questa fase e non invalidare record storici o già prodotti.
  - Nel **modello interno** (`MetconTimingContract`), mantenere sempre `desiredDurationSec`, `prescribedDurationSec` (assente/`undefined` per `for_time` task-based), `estimatedDurationSec` (`null`), `timeCapSec` e `actualElapsedSec` rigorosamente separati.
  - Non imporre una corrispondenza universale tra `durationMin` e `timeCapSec` come regola di dominio per nuovi protocolli o future revisioni del modello `for_time`.
  - Finché `MetconConfig.durationSec` resta obbligatorio in Backup V2, la proiezione di compatibilità legacy mantiene invariato il mapping storico in `toMetconConfig()` (`MCP-3` documenterà il confine senza forzare una migrazione Backup V2).
  - La futura separazione completa di `durationSec` vs `timeCapSec` nei record `for_time` persistiti richiederà una fase specifica con valutazione esplicita di compatibilità Backup V2.

---

### OQ-5 — Pareto 5D e cardinalità `[PROD-APPROVED]` `[ARCH-FORMALIZED]` `[NOT-IMPLEMENTED]`

**Evidenza attuale `[VERIFIED]`:**
- `src/utils/metconCompositionSelector.ts:65-71`: esattamente 5 dimensioni (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`).
- `src/utils/metconCompositionScorer.ts:53, 1525` e `src/utils/metconCompositionSelector.ts:236`: invariante `totalScore === null`.
- `src/utils/metconCompositionScorer.ts:201-206, 378-443`: penalità a coppie `O(n²)` (`0.04` primario/secondario, `0.02` secondario/secondario) e rapporti lineari `O(n)` generano bias sistematico se si confrontano tuple di cardinalità diversa (es. `n = 2` → 1 coppia vs `n = 6` → 15 coppie).
- `src/utils/metconCompositionSelector.ts:24-32` (`selectScoredComposition`): **oggi NON partiziona per `(functionalCount, cardioCount)`**; confronta in un'unica frontiera tutte le entry passate.
- `src/utils/metconIntervalComposer.ts:1330`: l'ordinamento sequenziale delle stazioni (`stationOrderingApplied`) è **già** separato dallo scoring.

**Decisione formalizzata:**
- **Nessuna sesta dimensione Pareto** (né per cardinalità né per alternanza stazioni).
- **`totalScore: null` invariante end-to-end.**
- **Comparabilità ristretta alla stessa coppia `(functionalCount, cardioCount)`:**
  - I candidati devono essere partizionati per chiave esatta `${tuple.functionals.length}:${tuple.cardios.length}` prima della dominanza di Pareto.
  - Il contratto di `selectScoredComposition()` (o il livello chiamante nel generatore) deve essere evoluto nella fase dedicata affinché non si mescolino mai tuple con cardinalità diversa nella stessa frontiera di dominanza.
  - L'ordinamento sequenziale delle stazioni resta esterno allo scoring, puro e deterministico (come `stationOrderingApplied` nel composer `interval`).

---

### OQ-6 — Fallback e cardinalità `[PROD-APPROVED]` `[ARCH-FORMALIZED]` `[NOT-IMPLEMENTED]`

**Evidenza attuale `[VERIFIED]`:**
- Legacy L1 (`src/utils/metconGenerator.ts:2146, 2204-2226`) e `interval` L1 (`src/utils/metconGenerator.ts:3376-3404`): saltano correttamente L1 se `explicitCount !== undefined`, ma sono hardcodati a `initialTargetCount === 3 -> 2`.
- Legacy L2 (`src/utils/metconGenerator.ts:2279-2327`): ammette `conditional` solo se `options.allowConditional === undefined`.
- `interval` L2 (`src/utils/metconGenerator.ts:3449-3456`): **sempre escluso** (`reason: 'd1a_interval_excludes_conditional'`).

**Decisione formalizzata:**

| Modalità | Cardinalità | Comportamento obbligatorio in caso di non fattibilità |
|---|---|---|
| **A. Esplicita** (`requestedCardinality` specificata dall'utente) | `functionalCount` e/o `cardioCount` forniti esplicitamente | **Nessuna riduzione silenziosa** del numero di movimenti e **nessuna sostituzione arbitraria** della distribuzione funzionale/cardio. Restituire fallimento esplicito con diagnostica verificabile. |
| **B. Adattiva** (nessuna cardinalità esplicita richiesta) | Scelta internamente dal motore | Può esplorare in modo ordinato e deterministico alternative a cardinalità inferiore (`selectedCardinality` ridotta), rispettando sempre: (1) budget globale `64`, (2) tutti i vincoli hard (D1-A incluso), (3) coerenza dello stimolo, (4) soglie minime di protocollo (`>= 2` legacy, `>= 1` `interval`). Non usare la riduzione per accettare composizioni qualitativamente scadenti. |

**Nota su L2 (`conditional`):**
- Su `interval`: D1-A resta invariato (`conditional` sempre vietato anche in fallback).
- Su legacy: nessuna modifica alle regole L2 approvate in `B1B`/`B1C`.

---

### OQ-7 — Runtime `INTERVAL` R4 (`estimatedDurationSec` vs `prescribedDurationSec`) `[PROD-APPROVED]` `[ARCH-FORMALIZED]` `[PENDING DEDICATED PHASE]`

**Evidenza verificata al 100% `[VERIFIED]`:**
- `src/types/metconDomain.ts:198` (`MetconTimingContract`) e `345` (`MetconIntervalDurationSummary`): entrambi dichiarano `readonly estimatedDurationSec: number | null`.
- `src/utils/intervalEngine.ts:360-376`:
  - `prescribedDurationSec = durationEvaluability === 'evaluable' ? deterministicKnownDurationSec : null;`
  - **`estimatedDurationSec: prescribedDurationSec` (riga `374`)** — **unico** sito in tutta `src/` (esclusi i test) che assegna un valore numerico a `estimatedDurationSec`.
- `src/utils/metconDurationPolicy.ts:353, 361, 373, 646`: restituisce sempre `estimatedDurationSec: null`.
- `src/utils/metconDomainContracts.ts:559-564`: ammette `null` oppure numero finito `> 0`, ma vieta numero se `durationEvaluability === 'not_evaluable'`.
- `src/tests/metconIntervalR4.test.tsx:364` verifica `estimatedDurationSec === null` solo per il caso `partially_evaluable`; linea `401` usa una fixture manuale `MetconDomainWorkout` con `estimatedDurationSec: 60` per testare `validateDomainWorkoutContracts`.

**Semantica corretta (D5):**
- `prescribedDurationSec`: durata **deterministica** prescritta dalle stazioni temporizzate e dai recuperi (`buildIntervalExecutionPlan()`).
- `estimatedDurationSec`: stima **probabilistica/euristica** dello sforzo reale quando non deterministico; in assenza di un modello di stima validato deve restare **`null`**.

**Rischio modifica:** modificare riga `374` di `intervalEngine.ts` altera un campo pubblico di `MetconIntervalDurationSummary` restituito dal runtime R4 e richiede audit mirato dei test/consumer R4 (incluso verificare eventuali asserzioni in `metconIntervalR4.test.tsx` / `metconIntervalComposer.test.ts`). **Non viene modificato in `MCP-0`.** Resta tracciato per una **fase dedicata isolata (`MCP-R4C`)**, e nessuna timeline deve essere duplicata fuori da `buildIntervalExecutionPlan()`.

---

### OQ-8 — Progressione della durata attraverso lo storico `[PROD-APPROVED (solo principio)]` `[NOT-IMPLEMENTED]`

**Decisione approvata:**
- **In assenza di storico METCON registrato e utilizzabile:** limite massimo iniziale **`35` minuti (`2100s`) per il solo blocco METCON** (esclusi riscaldamento, defaticamento e lavoro accessorio).
- `35'` non è una durata obbligatoria né un tetto permanente.
- **Principio di progressione:** il limite può crescere progressivamente **solo** sulla base di dati realmente registrati e affidabili, distinguendo lavoro completato da pianificato, senza dedurre RPE/fatica/capacità da dati mancanti e senza incrementi arbitrari.

**Inventario verificato dei dati storici effettivamente disponibili (`src/types/workout.ts`, `src/utils/metconContextAnalyzer.ts:1125-1210`, `src/utils/backupService.ts:1191-1350`):**

| Campo | Utilizzabilità per futura progressione D3 | Motivo verificato |
|---|---|---|
| `WorkoutSessionLog.durationSec` | **NON utilizzabile** | Copre l'intera seduta (pesi + cardio + recuperi + METCON). |
| `MetconResultLog.elapsedTimeSec` | **Utilizzabile con guardia** | Solo se abbinato a completamento verificato e controlli anti-anomalia. |
| `MetconResultLog.completionRecord` | **Sorgente primaria** | `timerOutcome`, `completionState`, `evidenceKind` (`objective_complete \| objective_incomplete \| insufficient_evidence \| user_confirmed`), `manualConfirmationApplied`, `finishedBeforeCap`. |
| `MetconResultLog.executionStatus` | **Filtro obbligatorio** | Esclude `planned` e `skipped`. |
| `MetconResultLog.intervalState.stationResults` | **Utilizzabile (`interval`)** | Distingue `completed_by_timer`, `confirmed_manual`, `skipped`, `pending`. |
| `MetconResultLog.timeCapSec` / `targetRounds` / `roundsCompleted` | **Contesto utile** | Non sostituiscono la verifica del completamento. |
| `MetconResultLog.movements[].semanticSnapshot` | **Utilizzabile (S1-R)** | Permette conteggio movimenti distinti senza reinterpretare S2/S3 dal catalogo corrente. |
| `MetconResultLog.rpe` | **Opzionale / spesso assente** | Assenza ≠ `0`; non richiedere né inferire. |
| Record legacy privi di `executionStatus`/`completionRecord` | **Non affidabili per sblocco** | `metconContextAnalyzer.ts:1144-1151` usa euristica `finishedBeforeCap \|\| session.completed === true`, insufficiente per sbloccare durate `> 35'`. |

**Parametri ESPLICITAMENTE NON approvati (da non inventare — decisioni successive `MCP-4`):**
- algoritmo di progressione;
- numero minimo di sedute richieste;
- finestra temporale storica;
- soglie di completamento / tolleranza e gestione di `user_confirmed` vs `objective_complete`;
- ampiezza degli incrementi ed eventuale tetto superiore assoluto;
- regole di mantenimento e regressione;
- gestione di sedute interrotte, incomplete, anomale (timer lasciato aperto) o WOD esterni/importati.

---

## 3. Analisi dello spazio di ricerca e del budget (`64` / `RUNTIME_MAX_TUPLES = 2400`)

**Parametri verificati `[VERIFIED]`:**
- `RUNTIME_MAX_FUNCTIONAL_POOL_SIZE = 18` (`src/utils/metconGenerator.ts:295`)
- `RUNTIME_MAX_CARDIO_POOL_SIZE = 4` (`src/utils/metconGenerator.ts:296`)
- `RUNTIME_MAX_TUPLES = 2400` (`src/utils/metconGenerator.ts:297`)
- `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (`src/utils/metconGenerator.ts:121`)
- `MAX_EXACT_PERMUTATION_STATIONS = 6` (`src/utils/metconIntervalComposer.ts:131`, `6! = 720`).

**Crescita combinatoria teorica (caso peggiore con `F = 18`, `C = 4`, senza pruning di ridondanza):**

| Cardinalità `(f, c)` | Totale `n` | Formula | Tuple teoriche | Rapporto vs `2400` |
|---|---:|---|---:|---:|
| `(3, 0)` + `(3, 1)` (attuale max) | `3–4` | `C(18,3) × 5` | `4.080` | `1,7×` |
| `(6, 0)` | `6` | `C(18,6)` | `18.564` | `7,7×` |
| `(5, 1)` | `6` | `C(18,5) × 4` | `34.272` | `14,3×` |
| `(4, 2)` | `6` | `C(18,4) × C(4,2)` | `18.360` | `7,65×` |
| `(3, 3)` | `6` | `C(18,3) × C(4,3)` | `3.264` | `1,36×` |
| `(2, 4)` | `6` | `C(18,2) × C(4,4)` | `153` | `0,06×` |
| `(1, 4)` | `5` | `18 × 1` | `18` | `<0,01×` |

**Fattori che riducono lo spazio reale:**
- Hard filter applicati **prima** dell'espansione combinatoria (inventario, contesto, livello, `bodyweightOnly`, D1-A).
- Catalogo reale: su `57` `eligible`, `12` condividono `6` `redundancyGroup` distinti (pruning DFS intra-tupla).
- Su `interval` D1-A: pool `43` (`40` funzionali + `3` cardio); con prescrizione `'secondi'` solo `3` cardio e **`0` funzionali**.
- Cache semantica (lookup **prima** dell'addebito budget `64`, namespace isolati `v1|` e `v2|interval|`).

**Strategie deterministiche di riduzione dello spazio (proposte per `MCP-2`, senza aumentare `64` né `2400` arbitrariamente):**
1. **Prefiltro buildability prima dell'espansione DFS:** escludere candidati che non producono una prescrizione valida per il `(formato, durata)` corrente.
2. **Pruning DFS anticipato per `redundancyGroup` e vincoli hard:** tagliare rami appena si genera collisione di gruppo o incompatibilità cardio/attrezzatura.
3. **Esplorazione vincolata per singola coppia `(f, c)`** (coerente con OQ-5): evita di mescolare tuple di cardinalità diversa nello stesso budget di `2400` tuple.
4. **Campionamento deterministico seed-driven:** quando `(f, c)` eccede il budget di tuple, applicare ordinamento canonico + shuffle deterministico / interleaving bilanciato (estensione del meccanismo già usato in `buildValidationWindow`, `metconGenerator.ts:1469-1513`), mantenendo esplicita la diagnostica `tupleBudgetExhausted` / `explorationBudgetExhausted`.
5. **Limite di completezza esplicitamente dichiarato:** con `budget = 64` e `maxTuples = 2400`, **non è garantita la completezza esaustiva** per `n = 5..6` su pool larghi. Se in futuro emergesse un reale tasso di falsi `insufficient_candidates` non risolvibile col pruning puro, si dovrà sottoporre una decisione architetturale esplicita (es. ricerca a fasi o rivalutazione budget con benchmark), **senza aumenti automatici ora**.

---

## 4. Finding E1 separato (NON parte di MCP-0)

In `src/utils/metconGenerator.ts:4242-4262`, `resolveIntervalMovementForPersistence()` invoca:
```ts
buildMetconMovementSemanticSnapshot({
  variantId: mov.variantId,
  name: mov.name,
  variants: targetVariants
})
```
Nonostante il commento alla riga `4253` reciti `"delegate to canonical ID-only builder"`, `buildMetconMovementSemanticSnapshot()` (`src/utils/metconSemanticSnapshot.ts:130-140`) esegue **un fallback nominale per `name`** quando `variantId` è assente/vuoto e trova un match univoco in `variants`.

- **Stato:** **`OPEN — TRACKED SEPARATELY`** (fuori dal perimetro `MCP-0`, **non modificato**, **non considerato risolto**).
- **Azione richiesta:** fase correttiva dedicata indipendente da cardinalità e durata.

---

## 5. Invarianti globali confermate (22/22)

Tutte le decisioni formalizzate in questo ADR preservano integralmente: (1) motore puro, deterministico e UI-indipendente; (2) seed e `catalogFingerprint` coerenti; (3) catalogo esistente fonte primaria; (4) nessun catalogo parallelo; (5) hard filter non compensabili; (6) nessun dato mancante trasformato in zero; (7) nessuna deduzione fisiologica non supportata; (8) nessun rapporto lavoro/recupero imposto; (9) nessun template rigido obbligatorio per `interval`; (10) nessuna duplicazione del runtime R4; (11) esattamente 5 dimensioni Pareto (`totalScore: null`); (12) budget globale di validazione `64`; (13) Snapshot-First; (14) `formulaVersion: 1` S1-R immutata; (15) Backup Schema V2 invariato; (16) nessuna creazione prematura di `intervalState`; (17) nessuna creazione prematura di `completionRecord`; (18) nessuna regressione legacy; (19) nessuna modifica automatica del lavoro completato; (20) massimo `6` movimenti distinti nei nuovi workout generati (con esenzione D6); (21) massimo iniziale `35'` METCON senza storico utilizzabile; (22) progressione D3 basata solo su dati attendibili.

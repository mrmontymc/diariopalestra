# ADR-M434-R5-P2 — Specifica Tecnica Esecutiva & Matrice di Accettazione

- **Identificativo:** `ADR-M434-R5-P2`
- **Revisione:** `R5-P2.1` (Corrective Specification Review & Acceptance Matrix Reconciliation)
- **Titolo:** M.4.3.4-R5-P2 — Specifica Tecnica Esecutiva per l'Integrazione del Protocollo INTERVAL nel Generatore METCON, la Centralizzazione della Policy Temporale e la Matrice di Accettazione
- **Data creazione:** 27 dicembre 2026
- **Data revisione R5-P2.1:** 27 dicembre 2026
- **Stato:** `revised (technical specification — pending user approval)`
- **Fase corrente:** `M.4.3.4-R5-P2.1` (Documentation-Only — Controlled Update)
- **Documenti collegati e dipendenze:**
  - `docs/adr/ADR-M434-R5-P1-metcon-interval-generator-architecture.md` (con nota di rettifica R5-P2.1)
  - `docs/audit/R5-P2-metcon-acceptance-matrix.md` (66 scenari riconciliati)
  - `docs/adr/ADR-M434-B4-001-metcon-domain-and-duration-architecture.md`
  - `docs/adr/001-metcon-engine-boundaries.md`
  - `docs/adr/002-metcon-engine-design-decisions.md`
  - `docs/adr/003-metcon-engine-context-and-profile-contracts.md`

---

## 0. Registro delle Rettifiche R5-P2.1

Questa revisione risolve i 9 finding emersi dalla verifica indipendente rispetto al codice effettivo del repository:

| Finding | Problema Originale (R5-P2) | Correzione Applicata (R5-P2.1) |
|---|---|---|
| **F-01** | Soglie temporali e rapporti W:R non approvati indicati come vincoli hard (AMRAP ≥ 180s, EMOM ≤ 85%, INTERVAL 10–180s, W:R 2:1 / 1:1 / 1:3). | Rimossi come vincoli hard in tutte le sezioni e nei test. Qualsiasi esempio numerico è esplicitamente marcato come esempio non vincolante. |
| **F-02** | Incoerenze aritmetiche in `TC-DUR-01` e assunzione implicita in `TC-CMP-06` senza `includeFinalRest`. | Specificati tutti i campi canonici (`repeatMode`, `restMode`, `sequence.rounds`, `workSec`, `restAfterSec`, `includeFinalRest`) con durate verificate rispetto alla logica reale di `buildIntervalExecutionPlan()`. |
| **F-03** | `temporalFeasibility` elencato dentro `MetconTimingContract`, `prescribedDurationSec: null` attribuito a `MetconTimingContract`, e `timeCapSec === durationMin * 60` trattato come universale. | Ripristinato il contratto canonico a 6 campi (`src/types/metconDomain.ts:195–202`); esplicitata la conversione `null → undefined` da `durationSummary`; limitata l'invariante `timeCapSec === durationMin * 60` ai soli protocolli pertinenti. |
| **F-04** | Profili descritti come filtri hard o soglie W:R; `power_sprint` marcato `compatible` senza condizioni; `low_impact_aerobic` trattato come hard filter automatico. | Riallineata la semantica dichiarativa di `ConditioningProfileRuleSet` (`src/types/metconEngine.ts:160–178`); `power_sprint` + INTERVAL marcato `conditionally_compatible`; esplicitata la separazione tra preferenza profilo, scelta utente, hard filter e diagnostica. |
| **F-05** | Campi inventati nello snapshot S1-R (`stressLoads`, `loadMode`) e classificazione errata (`category: 'S1'`, `status: 'reliable'`). | Riallineati i campi reali di `ResolvedMetconMovementSemanticSnapshot` e l'output reale di `classifyMetconMovementSemanticSnapshot()` (`status: 'resolved'`, `category: 'S1-R'`, `formulaVersion: 1`). |
| **F-06** | Budget 64 confuso con tutte le chiamate a `buildIntervalExecutionPlan()`; stima non misurata `< 0.1 ms`. | Documentato il funzionamento effettivo di `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (solo cache miss di `validateGeneratedMetcon()`); rimossa la stima temporale non misurata. |
| **F-07** | Pipeline descritta come "7 stadi" mentre `metconGenerator.ts:2203–2214` ne documenta 10. | Aggiunta tabella di mappatura esplicita tra macro-fasi concettuali, i 10 passaggi concreti (+ `0a`/`0b`) e il punto di innesto del composer INTERVAL. |
| **F-08** | Campo inesistente `engineId` in `MetconGenerationMetadata`. | Riallineato ai 5 campi reali (`engine`, `rulesVersion`, `seed`, `seedOrigin`, `catalogFingerprint`) e alla relativa propagazione/validazione. |
| **F-09** | Persistenza V2 descritta come già completa end-to-end per i workout generati. | Separata chiaramente la compatibilità di schema/backup V2 (già implementata) dalla propagazione in `GeneratedMetcon`, `toMetconConfig()` e `toMetconResultLog()` (da implementare in R5.2). |

---

## 1. Baseline Verificata e Stato del Repository

La baseline tecnica è stata verificata direttamente nel workspace `/app/applet`:

- **Ambiente Git:** Directory `.git` assente (`NO_GIT`). Nessun comando di scrittura Git è stato eseguito né sono formulate assunzioni su cronologia commit, branch o diff Git. `[VERIFIED]`
- **Versione regole motore generatore:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (`src/utils/metconGenerator.ts:97`). `[VERIFIED]`
- **ID engine generatore:** `METCON_GENERATOR_ENGINE_ID = 'irontrack_metcon_generator'` (`src/utils/metconGenerator.ts:96`). `[VERIFIED]`
- **Budget massimo validazioni finali:** `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (`src/utils/metconGenerator.ts:98`). `[VERIFIED]`
- **Versione schema di backup:** `BACKUP_SCHEMA_VERSION = 2`, `LEGACY_V1_BACKUP_SCHEMA_VERSION = 1` (`src/utils/backupService.ts:82–83`). `[VERIFIED]`
- **Compilazione TypeScript:** `npx tsc --noEmit` → codice di uscita `0` nella baseline verificata. `[VERIFIED]`
- **Suite di Test Vitest (snapshot baseline):** 81 file di test, 1.145 test superati, 0 falliti, 0 saltati alla data della verifica iniziale (non usato come soglia rigida futura: i gate richiedono zero regressioni sull'intera suite presente al momento dell'esecuzione). `[VERIFIED]`
- **Modulo Runtime INTERVAL R4:** `src/utils/intervalEngine.ts` (841 righe), esporta `buildIntervalExecutionPlan`, `createInitialIntervalExecutionState`, `advanceIntervalStateByTimeWithElapsed`, `confirmPrescriptionStation`, `skipCurrentIntervalStep`, `computeIntervalTimerOutcome` e helper correlati. `[VERIFIED]`
- **Contratti di Dominio R1/R4:** `src/types/metconDomain.ts` (381 righe) e `src/utils/metconDomainContracts.ts` (1.018 righe). `[VERIFIED]`
- **Snapshot semantici METCON:** `src/utils/metconSemanticSnapshot.ts` (454 righe), `src/types/workout.ts:262–326`. `[VERIFIED]`

---

## 2. Decisioni Architetturali Vincolanti (R5-P1)

Le decisioni già approvate restano invariate e vincolanti per tutte le fasi R5:

1. **D1 — Dedicated Composer (`metconIntervalComposer.ts`):** La composizione del protocollo INTERVAL è demandata a un modulo puro dedicato `src/utils/metconIntervalComposer.ts`, orchestrato dalla pipeline comune esistente in `src/utils/metconGenerator.ts`. Nessun generatore parallelo e nessun refactoring generalizzato dei flussi AMRAP, For Time ed EMOM salvo quanto strettamente necessario per la policy temporale. `[APPROVED]`
2. **D2 — Protocol-Specific Duration Policy:** Eliminazione del vincolo globale `9–15 minuti` (`src/utils/metconGenerator.ts:2242–2255, 2452`) e introduzione di una gestione temporale specifica per protocollo senza nuovi range universali arbitrari. Distinzione netta tra durata richiesta, prescritta, stimata, effettiva e time cap. `[APPROVED]`
3. **D3 — Explicit Conditional Profile Compatibility:** Compatibilità esplicita e condizionata tra profili e protocolli. `power_sprint` può preferire INTERVAL quando la struttura del workout è coerente con lo stimolo richiesto, senza associazione automatica incondizionata. Nessun rapporto lavoro/recupero numerico è approvato come vincolo universale o fisiologico. `[APPROVED]`
4. **D4 — Runtime Reuse R4:** Riuso diretto del runtime canonico `src/utils/intervalEngine.ts` (`buildIntervalExecutionPlan()`). Divieto assoluto di introdurre un secondo modello INTERVAL o di duplicare la costruzione della timeline. `[APPROVED]`
5. **D5 — Persistence Schema V2:** Mantenimento di `BACKUP_SCHEMA_VERSION = 2`, senza migrazione preventiva a V3. Piena preservazione dei principi Snapshot-First (`S1-R` / `S1-U` / `S2` / `S3`) e di tutte le invarianti R4. `[APPROVED]`

Principi trasversali già confermati:
- Determinismo a parità di input, seed, `rulesVersion` e `catalogFingerprint`. `[APPROVED]`
- Inventario come vincolo hard obbligatorio; nessuna compensazione tramite scoring. `[APPROVED]`
- Nessuna reinterpretazione retroattiva di record storici `S2`/`S3`. `[APPROVED]`
- Nessuna dipendenza React, DOM, storage, AI esterna o API remote nel core del motore. `[APPROVED]`
- Identità distinte preservate per `amrap`, `for_time`, `rounds_for_time`, `rounds_cap`, `emom`, `tabata`, `interval`, `free`, `navy_seal`, `multi_event`. La generazione automatica di `tabata` e `rounds_cap` **non è autorizzata** in R5. `[APPROVED]`

---

## 3. Contratto Canonico INTERVAL R4 Verificato

Nessun enum alternativo o campo equivalente è ammesso. I tipi canonici in `src/types/metconDomain.ts` e validati da `validateIntervalSequence()` (`src/utils/metconDomainContracts.ts:357–520`) sono:

### 3.1 `MetconIntervalRepeatMode` (`src/types/metconDomain.ts:113`)
```typescript
export type MetconIntervalRepeatMode = 'full_sequence' | 'per_station';
```
- `'full_sequence'`: `sequence.rounds` ripete l'intera sequenza ordinata di stazioni; ogni stazione è eseguita una volta per round; `station.rounds` **non è ammesso** (`metconDomainContracts.ts:419–427`).
- `'per_station'`: `sequence.rounds` è il valore predefinito di ripetizioni per stazione; `station.rounds` (se presente) sovrascrive tale valore per la singola stazione; ogni stazione completa tutte le ripetizioni consecutive prima di passare alla successiva, senza riposo implicito tra le ripetizioni della stessa stazione (`intervalEngine.ts:295–310`).

### 3.2 `MetconIntervalRestMode` (`src/types/metconDomain.ts:118–122`)
```typescript
export type MetconIntervalRestMode =
  | 'none'
  | 'after_each_station'
  | 'after_sequence'
  | 'between_rounds';
```
- `'none'`: nessun recupero previsto; `includeFinalRest: true` è rifiutato (`metconDomainContracts.ts:510–514`). Default effettivo: `false`.
- `'after_each_station'`: recupero dopo il completamento delle ripetizioni della stazione (una sola volta per stazione anche in `per_station`, dopo tutte le ripetizioni consecutive, `intervalEngine.ts:312–331`). Richiede almeno una stazione con `restAfterSec > 0`. Default effettivo `includeFinalRest`: `false` (sovrascrivibile a `true`).
- `'after_sequence'`: recupero dopo l'esecuzione dell'intera sequenza (`intervalEngine.ts:264–277, 334–346`). Richiede `restAfterSequenceSec > 0`. Default effettivo `includeFinalRest`: `true` (sovrascrivibile a `false`).
- `'between_rounds'`: recupero collocato strettamente **tra** i round della sequenza completa (`intervalEngine.ts:279–292`). Richiede `restBetweenRoundsSec > 0`. `includeFinalRest: true` è rifiutato (`metconDomainContracts.ts:515–519`). Default effettivo: `false`.
- **Incompatibilità hard D2:** `repeatMode === 'per_station'` combinato con `restMode === 'between_rounds'` è sempre respinto (`metconDomainContracts.ts:378–382`). `[VERIFIED]`

### 3.3 `MetconStation` e `completionTrigger` (`src/types/metconDomain.ts:129–148`)
- `completionTrigger: 'duration'`: richiede `workSec` finito e `> 0`.
- `completionTrigger: 'prescription'`: vieta `workSec` (nessuna durata implicita inventata).
- Per l'esecuzione runtime (`buildIntervalExecutionPlan`, `intervalEngine.ts:118`), `requireStationIds: true` rende obbligatori `station.id` stringa non vuota e univoci.

### 3.4 `MetconIntervalDurationSummary` (`src/types/metconDomain.ts:334–347`)
```typescript
export interface MetconIntervalDurationSummary {
  readonly totalRounds: number;
  readonly totalWorkStations: number;
  readonly timedStationsCount: number;
  readonly prescriptionStationsCount: number;
  readonly totalTimedWorkSec: number;
  readonly totalPrescribedRestSec: number;
  readonly includesFinalRest: boolean;
  readonly finalRestSec: number;
  readonly prescribedDurationSec: number | null;
  readonly deterministicKnownDurationSec: number;
  readonly estimatedDurationSec: number | null;
  readonly durationEvaluability: MetconDurationEvaluability;
}
```
La classificazione di `durationEvaluability` in `intervalEngine.ts:349–361` è deterministica:
- `timedStationsCount === 0` o `totalWorkStations === 0` → `'not_evaluable'`, `prescribedDurationSec: null`.
- `prescriptionStationsCount === 0` e `timedStationsCount > 0` → `'evaluable'`, `prescribedDurationSec: deterministicKnownDurationSec`.
- Altrimenti (sequenza mista) → `'partially_evaluable'`, `prescribedDurationSec: null`. `[VERIFIED]`

---

## 4. Pipeline Effettiva di `metconGenerator.ts` e Innesto INTERVAL

### 4.1 Mappatura Esplicita: Macro-Stadi Architetturali vs 10 Passaggi Concreti (`src/utils/metconGenerator.ts:2203–2214`) `[VERIFIED]`

I precedenti documenti sintetizzavano la pipeline in 7 macro-stadi; il codice reale di `generateRandomMetcon()` documenta **2 pre-validazioni (`0a`/`0b`) + 10 passaggi operativi**:

| Macro-Fase Concettuale | Passaggi Concreti nel Codice (`metconGenerator.ts:2203–2214`) | Funzione / Modulo Reale | Innesto R5 |
|---|---|---|---|
| **Pre-check** | **0a/0b.** Seed & option validation (`2221–2255`) | `normalizeGeneratorSeed`, check `mode`, `durationMin` | R5.1 sostituisce il blocco `9–15` con la validazione `MetconDurationPolicy`. |
| **Goal / Stimulus** | **1.** Request & seed normalization | `normalizeMetconGenerationRequest` (`metconProfiles.ts`) | R5.2 estende il formato supportato con `'interval'` (dopo decisione su `OD-R5-02` per selezione automatica in R5.3). |
| **Context** | **2.** Context bridging (mai ri-esegue `analyzeMetconContext`) | `bridgeMetconContextAnalysis` (`metconContextBridge.ts`) | Invariato. |
| **Constraints** | **3.** Constraint synthesis | `buildMetconConstraints` (`metconConstraintBuilder.ts`) | Invariato. |
| **Candidate Selection** | **4.** Hard filtering & inventory authority gate | `filterMetconCandidatesWithDiagnostics` (`metconHardFilter.ts`) | Invariato; nessuna variante `not_eligible` o inventario incompatibile può passare. |
| **Candidate Selection** | **5.** Adaptation & prescriptive feasibility pre-filtering (D5) | `adaptMetconCandidatePools` (`metconCandidateAdapter.ts`) | Invariato per i formati esistenti; per INTERVAL fornisce candidati adattati coerenti con il dominio. |
| **Candidate Selection** | **6.** Bounded deterministic combinatorial space generation | `generateCandidateSpaceWithDiagnostics` (`metconSpaceGenerator.ts`) | Riusato dalla pipeline comune per produrre `CandidateTuple[]`. |
| **Composition & Hard Validation** | **7.** Prescription assembly & structural validation **prima** dello scoring (DA-03) | `assembleAndValidateCandidate`, `validationCache.validate` → `validateGeneratedMetcon` (`metconValidation.ts`) | **Punto di innesto R5.2:** per `format === 'interval'`, il ramo di assemblaggio delega la costruzione di `MetconIntervalSequenceSpec` + piano a `metconIntervalComposer.ts` (che riusa `buildIntervalExecutionPlan`), quindi passa il risultato alla validazione finale `validateGeneratedMetcon()`. |
| **Scoring / Ranking** | **8.** Multidimensional scoring (`totalScore: null`) solo sulle composizioni validate | `scoreComposition` (`metconCompositionScorer.ts`) | Invariato (5 dimensioni, indipendente dall'ordine delle stazioni). |
| **Scoring / Ranking** | **9.** Deterministic Pareto frontier selection | `selectScoredComposition` (`metconCompositionSelector.ts`) | Invariato (nessuna 6ª dimensione Pareto). |
| **Explanation & Fallback** | **10.** Structured DA-05 explainability & 2-level fallback (L1, L2) | `runControlledFallbackForFormat` (`metconGenerator.ts:1641–1900`) | Invariato nella semantica L1/L2 (v. Sezione 9). |

### 4.2 Confini e Contratto Concettuale di `metconIntervalComposer.ts`

Il nuovo modulo `src/utils/metconIntervalComposer.ts` è rigorosamente **puro** e privo di accessi a React, DOM, `localStorage`, storico, backup, timer di esecuzione o stato della seduta attiva.

- **Input concettuale:**
  - `tuple: CandidateTuple` (già filtrata da hard filter e inventario);
  - `desiredDurationSec?: number` (target richiesto dall'utente, se presente — nessun default nascosto obbligatorio);
  - `profile: ConditioningProfileRuleSet | null` (preferenze dichiarative, mai override hard);
  - `intensity: MetconIntensityLevel | null`;
  - `userLevel: TechnicalComplexityLevel`;
  - `prng: () => number` (PRNG locale seed-based);
  - `seed: string`.
  - *(Opzionali espliciti se forniti dal caller)*: vincoli strutturali espliciti (`repeatMode`, `restMode`, `includeFinalRest`, `completionTrigger`).
- **Output concettuale (successo / fallimento esplicito):**
  ```typescript
  export interface IntervalComposerSuccess {
    readonly ok: true;
    readonly sequenceSpec: MetconIntervalSequenceSpec;
    readonly executionPlan: IntervalExecutionPlan;
    readonly durationSummary: MetconIntervalDurationSummary;
    /** Mapped strictly from durationSummary: number when evaluable, omitted (undefined) when null. */
    readonly timingContract: MetconTimingContract;
    /** Optional descriptive label only; never drives hard rules or mandatory presets. */
    readonly descriptiveLabel?: string;
    readonly diagnostics: readonly MetconEngineDiagnostic[];
  }

  export interface IntervalComposerFailure {
    readonly ok: false;
    readonly errorCode:
      | 'unsupported_temporal_target'
      | 'station_composition_failed'
      | 'interval_plan_validation_failed'
      | 'profile_format_incompatibility';
    readonly message: string;
    readonly diagnostics: readonly MetconEngineDiagnostic[];
  }

  export type IntervalComposerResult = IntervalComposerSuccess | IntervalComposerFailure;
  ```
- **Regole inderogabili del composer (`R5-P2.1`):**
  1. Non impone template numerici obbligatori né un numero fisso universale di stazioni o round.
  2. Non introduce rapporti lavoro/recupero rigidi o fisiologici.
  3. Non usa `Math.round()` per forzare una durata che non coincide con la struttura temporale risultante.
  4. Non comprime né altera arbitrariamente i recuperi per centrare il target richiesto: se nessuna configurazione strutturalmente valida raggiunge il target, restituisce `IntervalComposerFailure` (`unsupported_temporal_target`).
  5. Non introduce una nuova dimensione di scoring né campi aggiuntivi al contratto `MetconIntervalSequenceSpec` R4.
  6. Riutilizza `buildIntervalExecutionPlan()` di `src/utils/intervalEngine.ts` senza replicare l'espansione dei passi o il calcolo della durata.
  7. Mappa `durationSummary.prescribedDurationSec: number | null` in `timingContract.prescribedDurationSec?: number` omettendo il campo quando il valore nel summary è `null` (mai `prescribedDurationSec: null` in `MetconTimingContract`).

---

## 5. Specifica Concettuale di `MetconDurationPolicy`

### 5.1 Contratti Canonici Separati (`src/types/metconDomain.ts:186–234`) `[VERIFIED]`

Il modulo concettuale `src/utils/metconDurationPolicy.ts` rispetta rigorosamente la separazione definita in R1/R4:

1. **`MetconTimingContract` (esattamente 6 campi — `src/types/metconDomain.ts:195–202`):**
   | Campo | Tipo Reale | Significato |
   |---|---|---|
   | `desiredDurationSec` | `number \| undefined` | Target temporale richiesto dall'utente o dal contesto. |
   | `prescribedDurationSec` | `number \| undefined` | Durata esatta imposta dalla struttura del protocollo (omessa/`undefined` se non determinata dalla struttura; **non** `null`). |
   | `estimatedDurationSec` | `number \| null` | Stima derivata, esplicitamente distinta dalla misura reale; `null` quando non disponibile o quando `durationEvaluability === 'not_evaluable'`. |
   | `timeCapSec` | `number \| undefined` | Limite massimo oltre il quale il timer ferma la seduta (vietato per protocollo `free`, `metconDomainContracts.ts:552–554`). |
   | `actualElapsedSec` | `number \| undefined` | Tempo effettivamente misurato al cronometro durante/dopo l'esecuzione. |
   | `durationEvaluability` | `'evaluable' \| 'partially_evaluable' \| 'not_evaluable'` | Grado di valutabilità della durata sulla base dei dati espliciti. |

2. **`temporalFeasibility` (`MetconDomainValidationReport.temporalFeasibility`, `src/types/metconDomain.ts:215–234`):**
   È una **dimensione distinta** del report di validazione (`{ status: 'feasible' | 'not_feasible' | 'not_applicable', violations: readonly string[] }`), **NON** un settimo campo di `MetconTimingContract`. `[VERIFIED]`

3. **Conversione `durationSummary` ↔ `MetconTimingContract`:**
   `MetconIntervalDurationSummary.prescribedDurationSec` ha tipo `number | null` (`src/types/metconDomain.ts:343`). Quando viene costruito `MetconTimingContract`:
   - se `durationSummary.prescribedDurationSec !== null`, impostare `timingContract.prescribedDurationSec = durationSummary.prescribedDurationSec`;
   - se `durationSummary.prescribedDurationSec === null`, **omettere** `timingContract.prescribedDurationSec` (`undefined`), preservando `durationSummary.prescribedDurationSec === null` sul summary del runtime R4.

### 5.2 Ripartizione delle Responsabilità
- **Composer (`metconIntervalComposer.ts`):** propone struttura (`MetconIntervalSequenceSpec`), richiama `buildIntervalExecutionPlan()`, verifica la coerenza rispetto al target senza alterare silenziosamente i parametri.
- **Policy Temporale (`metconDurationPolicy.ts`):** valida i parametri temporali richiesti rispetto alle regole intrinseche del protocollo selezionato, costruisce/verifica `MetconTimingContract` e riporta esplicitamente `not_feasible` se il target è irraggiungibile.
- **Validatore di Dominio (`metconDomainContracts.ts` / `metconValidation.ts`):** applica i controlli hard sui contratti strutturali (`structuralValidity`), sulla fattibilità temporale (`temporalFeasibility`) e sull'invariante `timeCapSec === durationMin * 60` **solo** per i protocolli dove costituisce un'invariante reale.
- **Runtime (`intervalEngine.ts` / timer):** gestisce esecuzione, avanzamento cronometro, `actualElapsedSec` e `timerOutcome` (mai confuso con `completionState`).

### 5.3 Regole Temporali per Protocollo (Senza Soglie Arbitrarie)

| Protocollo | Parametri Temporali Esistenti | `prescribedDurationSec` | `timeCapSec` | `durationEvaluability` | Condizioni di Non Fattibilità / Nota Real-Code |
|---|---|---|---|---|---|
| **AMRAP** | `durationMin`, `timeCapSec` (`= durationMin * 60`) | Pari alla finestra del countdown (`timeCapSec`). | Coincide con la finestra del countdown. | Finestra prescritta: nota; pacing per giro: `not_evaluable` in `evaluateContinuousTemporalFeasibility` (`metconTiming.ts:1160–1175`). | Valore `durationMin` non finito o `<= 0`. **Nessun minimo arbitrario da 180s/3 min** (nota: `metconCandidateAdapter.ts:178` usa `< 3` solo dentro `computeEffectiveEmomMovementWindowSec` per calcolare la finestra EMOM, non come minimo AMRAP). |
| **For Time** | `targetRounds`, `timeCapSec` opzionale | Omesso (`undefined`) in `MetconTimingContract` (tempo dipendente dall'atleta). | Limite massimo opzionale (`timeCapSec` ≠ durata prescritta). | `not_evaluable` (`metconTiming.ts:1162`). | `timeCapSec` non finito o `<= 0` se presente; oppure vincoli espliciti incompatibili con le prescrizioni. |
| **Rounds For Time** | `targetRounds`, `timeCapSec` opzionale | Omesso (`undefined`). Distinto da `for_time`. | Limite massimo opzionale. | `not_evaluable` senza durate esplicite / benchmark. | `targetRounds` non intero positivo o `timeCapSec` invalido se presente. Non generato automaticamente come protocollo separato in R5. |
| **EMOM** | `emomMode`, `emomIntervalSec`, `targetRounds`, `emomTotalIntervals` | Esatta: `emomTotalIntervals * emomIntervalSec` (`tryComputeEmomTiming`). | Coincide con `prescribedDurationSec`. | Dipendente dalle prescrizioni per movimento (`evaluateEmomTemporalFeasibility`). | `durationMin` non finito / `<= 0`, incoerenza tra `totalDurationSec` e `durationMin`, oppure prescrizione `secondi >` finestra disponibile dell'intervallo. **Nessuna soglia fissa dell'85% approvata.** |
| **INTERVAL** | `intervalSequence` (`repeatMode`, `restMode`, `rounds`, `station.rounds`, `workSec`, `restAfterSec`, `restAfterSequenceSec`, `restBetweenRoundsSec`, `includeFinalRest`) | Se tutte le stazioni sono `duration`: `durationSummary.prescribedDurationSec` (positivo). Se misto o solo `prescription`: **omesso (`undefined`)** in `MetconTimingContract` (`null` in `durationSummary`). | Se presente, limite massimo esplicito; non confondere con `prescribedDurationSec` nelle sequenze miste/prescrizione. | `evaluable` (solo `duration`), `partially_evaluable` (misto), `not_evaluable` (solo `prescription`). | Violazioni di `validateIntervalSequence()`, o target richiesto non raggiungibile tramite una struttura valida senza comprimere i recuperi o forzare arrotondamenti. **Nessun range fisso 10–180s per stazione approvato.** |
| **Tabata** | Struttura specifica Tabata (`tabata_20_10`) | Determinata dai blocchi/round del protocollo se esplicitati (`metconDomainContracts.ts:580–585`). | Coincide con la struttura Tabata quando definita. | `evaluable` se durata o round presenti, altrimenti `not_evaluable`. | Mantiene identità distinta. Generazione automatica **non autorizzata** in R5. |
| **Navy SEAL** | Blocchi/round/eventi specifici del template | Solo se interamente esplicitata nel template. | Opzionale per evento/blocco. | Dipendente dalle prescrizioni esplicite dei blocchi. | Non generato in R5; strutture storiche preservate. |
| **Multi-event** | Sequenza di eventi/blocchi multi-stage | Solo se ogni evento è temporizzato esplicitamente. | Opzionale per evento o aggregato. | Tipicamente `partially_evaluable` o `not_evaluable` se presenti eventi a prestazione. | Non generato in R5; non appiattibile in stazioni INTERVAL. |
| **Free** | `elapsedTimeSec` misurato | Omesso (`undefined`). | Vietato (`metconDomainContracts.ts:552–554`). | `not_evaluable`. | Presenza di `timeCapSec`. |

### 5.4 Matrice di Rimozione del Vincolo Globale 9–15 Minuti

| Modulo / File | Comportamento Attuale | Comportamento Richiesto (R5.1) | Test da Verificare / Aggiornare |
|---|---|---|---|
| `src/utils/metconGenerator.ts:176` | Commento `durationMin?: number; // 9 to 15` | Commento e contratto delegati alla `MetconDurationPolicy` | `src/tests/metconGeneratorDeterminism.test.ts` |
| `src/utils/metconGenerator.ts:2242–2255` | Rifiuto hard `options.durationMin < 9 \|\| options.durationMin > 15` | Validazione `typeof === 'number' && Number.isFinite && > 0` + verifica specifica per protocollo via `MetconDurationPolicy` (nessun nuovo range universale) | `src/tests/metconGeneratorDeterminism.test.ts:443` |
| `src/utils/metconGenerator.ts:2452` | `const availableDurations = [9, 10, 11, 12, 13, 14, 15] as const;` | Gestione durata default/selezionata coerente con la policy di protocollo (senza nuovo tetto globale arbitrario) | `src/tests/metconProtocolTimingP0.test.ts:39, 95` |
| `src/utils/metconValidation.ts:186–213` | Controllo `Math.abs(candidate.timeCapSec - candidate.durationMin * 60) > 1e-6` per tutti i formati ammessi (`amrap`, `for_time`, `emom`) | Verificare l'invariante `timeCapSec === durationMin * 60` soltanto per i protocolli dove costituisce una reale invariante (es. `amrap`, `emom`); non confondere `timeCapSec` di protocolli a completamento o `interval` misti con `prescribedDurationSec` | `src/tests/metconEngineIntegration.test.ts`, `src/tests/metconProtocolTimingP0.test.ts` |
| `src/components/MetconGeneratorModal.tsx:586–613` | Etichetta fissa `"Durata (range 9 - 15 minuti)"` e chip `[9, 10, 12, 14, 15]` | Subordinato alla decisione utente `OD-R5-01` (raccomandazione: chip dinamici contestuali + input personalizzato) | `src/tests/metconGeneratorModal.test.tsx` |
| `src/utils/metconTiming.ts:1287–1288` | Messaggio hard-coded che cita `"9-15 minuti"` / `"9–15'"` | Aggiornamento testo diagnostico in R5.3 per riflettere l'assenza del limite globale 9–15 e l'eventuale disponibilità di INTERVAL | `src/tests/metconProtocolTimingP0.test.ts`, `src/tests/metconFormatsAndTiming.test.tsx` |

*Nota:* `src/utils/metconCandidateAdapter.ts:178` (`if (durationMin < 3)`) riguarda esclusivamente il fallback finestra EMOM in `computeEffectiveEmomMovementWindowSec` e non deve essere interpretato come limite minimo globale o AMRAP.

---

## 6. Semantica Dichiarativa dei Profili & Matrice Profilo/Protocollo

### 6.1 Separazione dei Cinque Livelli Concettuali (`src/types/metconEngine.ts:160–178`) `[VERIFIED]`

`ConditioningProfileRuleSet` contiene **esclusivamente preferenze dichiarative**: nessun peso di scoring, nessuna soglia fisiologica, nessuna esclusione hard e nessun override implicito delle scelte esplicite dell'utente (`metconProfiles.ts:162–165, 190–193, 220–223, 248–251, 271–274`).

Occorre mantenere rigorosamente distinti:
1. **Compatibilità del profilo:** grado di coerenza strutturale tra `workRestCharacter` / caratteristiche del profilo e il protocollo.
2. **Preferenza del formato:** `profile.preferredFormats` (influenza soft nella selezione automatica, non vincolo hard).
3. **Formato esplicitamente richiesto dall'utente:** `options.preferredType` / `preferredFormat` — **mai sovrascritto silenziosamente**.
4. **Vincolo hard di generazione:** inventario, idoneità catalogo (`not_eligible` / `conditional` bloccate), `bodyweightOnly`, `userLevel`, `excludeHighImpactPostFatigue`, contratti `validateIntervalSequence()`.
5. **Diagnostica di incompatibilità:** avviso o esito esplicito (`protocolCoherence` / errore di generazione) quando la combinazione richiesta è incoerente o insoddisfacibile.

### 6.2 Matrice di Compatibilità Profilo / Protocollo (Riveduta R5-P2.1)

| Profilo (`ConditioningProfileId`) | `amrap` | `for_time` | `rounds_for_time` | `emom` | `tabata` | `interval` (Proposto R5) | Condizioni / Evidenza Reale |
|---|---|---|---|---|---|---|---|
| `aerobic_endurance` (`continuous_sustainable`) | `compatible` `[VERIFIED]` | `conditionally_compatible` `[VERIFIED]` | `not_assessed` | `compatible` `[VERIFIED]` | `not_assessed` | `conditionally_compatible` `[PROPOSED]` | Preferenze dichiarative orientate alla sostenibilità e continuità. **Nessun rapporto W:R obbligatorio (es. `2:1` non è vincolo approvato).** Eventuali esempi di recuperi brevi sono solo illustrativi non vincolanti. |
| `metabolic_threshold` (`high_density_minimal_rest`) | `compatible` `[VERIFIED]` | `compatible` `[VERIFIED]` | `not_assessed` | `conditionally_compatible` `[VERIFIED]` | `not_assessed` | `conditionally_compatible` `[PROPOSED]` | In `metconTiming.ts:1221–1237`, `for_time`/`amrap` sono `aligned`, mentre `emom` è `soft_mismatch` (può introdurre pause non controllate). Su INTERVAL la compatibilità dipende dalla struttura lavoro/recupero senza rapporto fisso obbligatorio (es. `1:1` non è vincolo approvato). |
| `strength_endurance` (`volume_controlled_transitions`) | `conditionally_compatible` `[VERIFIED]` | `conditionally_compatible` `[VERIFIED]` | `not_assessed` | `compatible` `[VERIFIED]` | `not_assessed` | `conditionally_compatible` `[PROPOSED]` | In `metconTiming.ts:1238–1253`, `emom` è `aligned`, mentre `amrap`/`for_time` sono `soft_mismatch`. Su INTERVAL la compatibilità dipende dalla possibilità di gestire transizioni e volume in sicurezza con l'inventario disponibile. |
| `power_sprint` (`short_burst_high_rest`) | `not_compatible` `[VERIFIED]` | `not_compatible` `[VERIFIED]` | `not_assessed` | `conditionally_compatible` `[VERIFIED]` | `not_assessed` | `conditionally_compatible` `[PROPOSED]` | In `metconTiming.ts:1272–1290`, `emom` è `partial_approximation` e i formati continui sono `incompatible`. INTERVAL diventa adatto **solo condizionatamente** a una composizione coerente con sforzi brevi e recuperi adeguati e ai vincoli di inventario/livello tecnico. **Nessuna garanzia incondizionata e nessun rapporto W:R massimo fisso (es. `1:3` non è vincolo approvato).** |
| `low_impact_aerobic` (`controlled_low_impact_steady`) | `compatible` `[VERIFIED]` | `conditionally_compatible` `[VERIFIED]` | `not_assessed` | `compatible` `[VERIFIED]` | `not_assessed` | `conditionally_compatible` `[PROPOSED]` | `stressPreferences` (`preferredMaxJointImpact: 'low'`, `lumbar: 'low'`, `axial: 'low'`) sono **preferenze dichiarative** (`metconProfiles.ts:265–274`), **NON** un hard filter automatico. Esclusioni hard derivano solo da vincoli espliciti (`excludeHighImpactPostFatigue`, `declaredLimitations`, ecc.) o hard filter esistenti. |

*Nota:* `rounds_for_time` e `tabata` restano `not_assessed` ai fini del generatore R5 perché la generazione automatica di tali protocolli non è autorizzata in R5.

---

## 7. Selezione Automatica del Formato (`OD-R5-02` — `[OPEN]`)

Attualmente `selectCandidateFormatOrder()` (`src/utils/metconGenerator.ts:854–900`) gestisce la scelta tra `'amrap'`, `'for_time'` ed `'emom'`, dando priorità a `'emom'` quando `profile.workRestCharacter === 'short_burst_high_rest'`.

Quando `options.preferredType` è omesso o `'random'`, le alternative per l'integrazione di `'interval'` sono:
- **Alternativa A — Solo esplicito:** `interval` generato soltanto se scelto esplicitamente dall'utente.
- **Alternativa B — Guidata da profilo, compatibilità e stimolo *(Raccomandazione Architect, stato `[OPEN]`)*:** il profilo orienta la preferenza tra i protocolli compatibili (es. consentendo di privilegiare `interval` su `power_sprint` quando la struttura lo giustifica), senza mapping automatico incondizionato e senza sovrascrivere i vincoli obbligatori o la scelta esplicita dell'utente.
- **Alternativa C — Multi-criterio dinamica:** scelta guidata congiuntamente da stimolo, profilo, inventario, durata richiesta e composizione.

---

## 8. Scoring Multi-Obiettivo & Ordine delle Stazioni

### 8.1 Dimensioni Reali (`src/utils/metconCompositionScorer.ts:39–58`) `[VERIFIED]`
Lo scorer mantiene **esattamente 5 dimensioni** indipendenti e `totalScore: null`:
1. `motorPattern`
2. `muscleDistribution`
3. `jointSpinalStress`
4. `profileAffinity`
5. `contextSynergy`

La selezione avviene sulla Frontiera di Pareto tramite `selectScoredComposition()` (`src/utils/metconCompositionSelector.ts:211`). Nessuno score composito ponderato è ammesso e nessuno score può compensare violazioni hard (`metconHardFilter.ts`, `validateIntervalSequence()`, inventario).

### 8.2 Copertura delle 7 Dimensioni Qualitative

| Dimensione Qualitativa | Stato Reale nel Sistema | Gestione Prevista per INTERVAL |
|---|---|---|
| Compatibilità movimenti con il profilo | Già rappresentata (`profileAffinity`) | Riuso invariato. |
| Alternanza pattern motori | Parzialmente rappresentata (`motorPattern`, **indipendente dall'ordine** via `getCanonicalMovements`, `metconCompositionScorer.ts:120–133`) | **Nessuna 6ª dimensione Pareto.** Ordinamento sequenziale deterministico separato nel composer quando esistono alternative valide. |
| Ridondanza muscolare e biomeccanica | Già rappresentata (`muscleDistribution` + `redundancyGroups` hard) | Riuso invariato. |
| Coerenza lavoro/recupero | Non nello scorer; valutata da `evaluateWorkRestCharacterFormatCoherence` / policy temporale | Controllo di coerenza / diagnostica (non peso Pareto arbitrario né rapporto W:R fisso). |
| Compatibilità attrezzatura | Hard filter (`metconHardFilter.ts`) | Vincolo hard invalicabile, mai trasformato in score. |
| Volume complessivo | Non nello scorer; gestito in assemblaggio/prescrizione | Determinato da stazioni/round e vincoli espliciti. |
| Coerenza temporale | Non nello scorer; gestita da validazione hard (`validateGeneratedMetcon` / `buildIntervalExecutionPlan`) | Validazione hard, mai compensata da score. |

Gli score interni sono euristiche algoritmiche deterministiche, non misure fisiologiche validate.

---

## 9. Candidate Selection, Fallback L1/L2 & Budget di Validazione (`64`)

### 9.1 Funzionamento Effettivo del Budget `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` `[VERIFIED]`
Dalla verifica di `src/utils/metconGenerator.ts:671–820, 2157–2199`:
- `validationBudget.used` viene incrementato **esclusivamente** quando `validationCache.validate(candidate, validationContext)` registra un **cache miss** (`!cacheHit`) ed esegue realmente `validateGeneratedMetcon()`.
- Le **cache hit** restituiscono `cacheHit: true`, `consumedValidationAttempt: false`, non chiamano `validateGeneratedMetcon()` e **non** incrementano `validationBudget.used`.
- Le chiamate interne a `buildIntervalExecutionPlan()` dentro `metconIntervalComposer.ts` **non** corrispondono automaticamente al contatore del budget finale: la terminazione deterministica della ricerca nel composer è garantita dalla struttura finita e limitata delle tuple (`buildableTuples`, `validationWindow`) e dalla generazione analitica non-ricorsiva di una proposta per tupla (nessun retry illimitato).
- Il valore `64` **resta invariato**. Non viene introdotto alcun secondo budget numerico arbitrario né alcuna affermazione non misurata sui tempi di esecuzione in millisecondi.

### 9.2 Regole Esatte dei Fallback Controllati (`src/utils/metconGenerator.ts:1641–1648`) `[VERIFIED]`
- **Level 0 (nominale):** conteggio nominale/richiesto, `conditional` disabilitato salvo richiesta esplicita, selezione Pareto.
- **Level 1 (`level_1_count_reduction`):** riduzione funzionali `3 → 2` **solo se** `options.functionalCount === undefined`.
- **Level 2 (`level_2_conditional_admission`):** ammissione di varianti `conditional` eleggibili **solo se** `options.allowConditional === undefined` (preservando il blocco delle 11 varianti conditional protette per `heavy_barbell_cycling` e `low_fatigue_context`).
- **Divieti assoluti:** nessun fallback può ammettere varianti `not_eligible`, violare l'inventario, alterare il profilo o cambiare silenziosamente un formato esplicitamente richiesto.

---

## 10. Snapshot-First S1-R, Metadati di Riproducibilità & Persistenza V2

### 10.1 Struttura Reale dello Snapshot Semantico S1-R (`src/types/workout.ts:262–326`, `src/utils/metconSemanticSnapshot.ts:150–189, 419–453`) `[VERIFIED]`
I campi ammessi in `ResolvedMetconMovementSemanticSnapshot` (chiusi in `ALLOWED_RESOLVED_SNAPSHOT_KEYS`, `metconSemanticSnapshot.ts:192–214`) sono:
- **Obbligatori:** `formulaVersion: 1`, `variantResolved: true`, `resolvedVariantId`, `originalName`, `category`, `equipment`, `primaryMuscleGroup`.
- **Opzionali:** `primaryPattern`, `secondaryPatterns`, `secondaryMuscles`, `jointImpact`, `lumbarLoad`, `axialLoad`, `technicalComplexity`, `eligibility`, `eligibilityRestrictions`, `allowedFormats`, `eligibilityNotes`, `prescriptions`, `isBodyweight`, `isCardio`.
- **NON esistono** i campi `stressLoads` o `loadMode` nello snapshot (non devono essere richiesti né introdotti).
- **Output del classificatore `classifyMetconMovementSemanticSnapshot()`:**
  - `{ status: 'resolved', category: 'S1-R', snapshot }` (unico caso valido S1-R);
  - `{ status: 'unresolved', category: 'S1-U', snapshot }` (non accettabile come S1-R);
  - `{ status: 'legacy_missing', category: 'S2' }` (non accettabile come S1-R);
  - `{ status: 'invalid', category: 'S3', error, rawSnapshot }` (non valido).

### 10.2 Contratto Reale `MetconGenerationMetadata` (`src/types/workout.ts:254–260`) `[VERIFIED]`
```typescript
export interface MetconGenerationMetadata {
  engine: 'irontrack_metcon_generator';
  rulesVersion: string;
  seed: string;
  seedOrigin: MetconSeedOrigin; // 'auto' | 'explicit'
  catalogFingerprint: string;
}
```
- **NON esiste** alcun campo `engineId` in questo contratto.
- `validateMetconGenerationMetadata()` (`src/utils/backupService.ts:780–806`) valida esattamente questi 5 campi.
- `toMetconConfig()` (`src/utils/metconGenerator.ts:2813–2847`) e `toMetconResultLog()` (`src/utils/metconGenerator.ts:2772–2808`) propagano già `generationMetadata` e `emomMode`. `[VERIFIED]`

### 10.3 Persistenza Backup V2: Stato Implementato vs Lavoro R5 `[VERIFIED]`

| Livello / Flusso | Stato Attuale Verificato | Lavoro Richiesto in R5 |
|---|---|---|
| **1. Modello & Schema Backup V2** (`MetconConfig`, `MetconResultLog`, `backupService.ts:1366–1380, 1731–1763, 2449–2475`) | **Già implementato.** `intervalSequence` obbligatoria per `type: 'interval'`, `intervalState` opzionale su `MetconResultLog`, entrambi rifiutati in Backup V1. Nessuna migrazione V3 necessaria. | Nessuno (solo test end-to-end sui nuovi workout generati). |
| **2. Risultato generato (`GeneratedMetcon`)** (`metconGenerator.ts:135–172`) | **Non ancora integrato.** `GeneratedMetcon` non contiene ancora `intervalSequence` (né `type: 'interval'`). | R5.2 estende il tipo e popola il campo per i workout generati con `type === 'interval'`. |
| **3. Propagazione nella routine (`toMetconConfig`)** (`metconGenerator.ts:2813–2847`) | **Non ancora integrata** per `intervalSequence` (già integra `generationMetadata` e `semanticSnapshot`). | R5.2 propaga `intervalSequence` quando `gen.type === 'interval'`. |
| **4. Propagazione nella sessione attiva (`toMetconResultLog`)** (`metconGenerator.ts:2772–2808`) | **Non ancora integrata** per `intervalSequence`. | R5.2 propaga `intervalSequence` quando `gen.type === 'interval'`. |
| **5. Persistenza stato esecuzione (`intervalState`, `completionRecord`)** | **Già implementata** per i workout INTERVAL manuali/esistenti in R4/R4.2. | Verifica integrativa in R5.2/R5.4 sui workout generati. |
| **6. Round-trip Export/Import Backup V2** | Verificato per INTERVAL R4/R4.2; non ancora eseguibile per INTERVAL generati finché R5.2 non è completata. | Verifica in R5.4 sui workout generati. |

---

## 11. Interfaccia Utente (`MetconGeneratorModal.tsx`) — Sintesi `OD-R5-01`

In `src/components/MetconGeneratorModal.tsx:586–613` è presente l'etichetta fissa `"Durata (range 9 - 15 minuti)"` con chip statici `[9, 10, 12, 14, 15]`. Le alternative (`A`: input numerico contestuale; `B`: chip dinamici; `C`: ibrida chip dinamici + input personalizzato) sono documentate come decisione aperta `OD-R5-01` nella Sezione 13. Nessuna modifica UI viene eseguita in questa fase.

---

## 12. Roadmap Esecutiva R5 & Dipendenze

Le quattro fasi restano rigorosamente separate; nessuna attività di R5.2/R5.3 viene anticipata dentro R5.1.

- **M.4.3.4-R5.1 — Policy Temporale & Rimozione Vincolo Globale 9–15:**
  - *Prerequisito:* approvazione specifica R5-P2.1 e decisione utente su `OD-R5-01`.
  - *Perimetro:* creazione `src/utils/metconDurationPolicy.ts`, rimozione del vincolo `9–15` in `metconGenerator.ts` (`2242–2255, 2452`), aggiornamento controlli di `timeCapSec` in `metconValidation.ts` solo dove costituisce invariante effettiva, eventuale aggiornamento UI durata se approvato in `OD-R5-01`, aggiornamento test mirati di durata.
  - *Esclusi:* composer INTERVAL, profili, scoring, backup V2 schema.
- **M.4.3.4-R5.2 — INTERVAL Composer & Integrazione Pipeline:**
  - *Prerequisito:* completamento R5.1 + decisioni su `OD-R5-03`, `OD-R5-05`, `OD-R5-06`.
  - *Perimetro:* creazione `src/utils/metconIntervalComposer.ts`, estensione `MetconEngineFormat` / `MetconSupportedGeneratorFormat` con `'interval'`, integrazione nel ramo di assemblaggio del passaggio 7 in `metconGenerator.ts`, aggiunta `intervalSequence` a `GeneratedMetcon`, propagazione in `toMetconConfig()` e `toMetconResultLog()`, validazione tramite `buildIntervalExecutionPlan()`.
  - *Esclusi:* modifica schema backup V2, refactoring AMRAP/For Time/EMOM, generazione automatica Tabata o Rounds Cap.
- **M.4.3.4-R5.3 — Compatibilità Profili, Selezione Formato & Allineamento Scoring:**
  - *Prerequisito:* completamento R5.2 + decisioni su `OD-R5-02`, `OD-R5-04`.
  - *Perimetro:* aggiornamento dichiarativo `metconProfiles.ts` (senza trasformare i profili in hard filter o soglie W:R), aggiornamento messaggio diagnostico `metconTiming.ts:1287–1288`, eventuale integrazione selezione automatica formato (se approvata in `OD-R5-02`), verifica Pareto e ordinamento stazioni.
- **M.4.3.4-R5.4 — Audit Indipendente Finale (`STRICT READ-ONLY`):**
  - *Prerequisito:* completamento R5.3.
  - *Perimetro:* verifica indipendente dei 66 scenari della matrice, non-regressione completa sull'intera suite presente, TypeScript, build Vite/PWA, determinismo, persistenza e round-trip Backup V2.

---

## 13. Decisioni Approvate (`[APPROVED]`)

Tutte e sei le decisioni aperte di `R5-P2.1` sono state formalmente **`[APPROVED]`** dall'utente prima dell'avvio esecutivo di `M.4.3.4-R5.1`.

| ID | Domanda / Problema | Alternative | Scelta Approvata | Conseguenze / Rischi | Fase Applicativa | Stato |
|---|---|---|---|---|---|---|
| **OD-R5-01** | Quale pattern UI adottare per la durata in `MetconGeneratorModal.tsx` dopo la rimozione di 9–15 min? | **A:** input numerico contestuale. **B:** chip dinamici per protocollo. **C:** ibrida (chip dinamici + input personalizzato). | **C** — chip dinamici contestuali + input personalizzato. | Maggiore chiarezza su formati diversi; leggero incremento spazio UI gestito su mobile. | **R5.1 (implementata)** | `[APPROVED]` |
| **OD-R5-02** | Come selezionare il formato in modalità standalone quando non è specificato esplicitamente dall'utente? | **A:** richiedere sempre scelta esplicita. **B:** guidata da profilo, compatibilità e stimolo (senza mapping incondizionato). **C:** multi-criterio avanzata. | **B** — selezione guidata da profilo, compatibilità e stimolo, senza override incondizionati. | Equilibrio tra usabilità e controllo; evita di forzare INTERVAL quando non giustificato. | R5.3 (non ancora implementata) | `[APPROVED]` |
| **OD-R5-03** | Quale strategia adottare per comporre le stazioni e le durate di lavoro/recupero in INTERVAL? | **A:** preset strutturali fissi. **B:** completamente dinamica. **C:** composizione progressiva/adattiva senza preset obbligatori o rapporti numerici fissi. | **C** — composizione progressiva/adattiva, senza preset obbligatori o rapporti numerici fissi. | Rispetto di D2/D3/D4; richiede gestione esplicita di `unsupported_temporal_target`. | R5.2 (non ancora implementata) | `[APPROVED]` |
| **OD-R5-04** | Introdurre una 6ª dimensione Pareto per l'alternanza sequenziale delle stazioni? | **A:** aggiungere dimensione nello scorer. **B:** nessuna nuova dimensione; ordinamento deterministico separato nel composer. | **B** — nessuna nuova dimensione Pareto; ordinamento deterministico separato. | Preserva invariato lo scorer `totalScore: null` e l'indipendenza dall'ordine della tupla. | R5.3 (non ancora implementata) | `[APPROVED]` |
| **OD-R5-05** | Come persistere i metadati di riproducibilità sui workout INTERVAL generati? | **A:** nuovo schema metadati. **B:** riutilizzare `MetconGenerationMetadata` esistente (`engine`, `rulesVersion`, `seed`, `seedOrigin`, `catalogFingerprint`). | **B** — riutilizzare i metadati esistenti, senza introdurre campi duplicati o `engineId`. | Piena compatibilità con Backup V2 (`validateMetconGenerationMetadata`) e zero migrazioni. | R5.2 (non ancora implementata) | `[APPROVED]` |
| **OD-R5-06** | Modificare il budget globale `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64`? | **A:** aumentarlo. **B:** mantenerlo a 64, con perimetro e contabilità chiariti (solo cache miss di `validateGeneratedMetcon`). | **B** — mantenere 64 con perimetro e contabilità chiariti. | Mantiene prestazioni prevedibili e invarianti esistenti; monitorabile in R5.4. | Invariato a `64` | `[APPROVED]` |

### 13.1 Decisioni Approvate per il Composer INTERVAL (`DD-R5.2-01` .. `DD-R5.2-08` — `M.4.3.4-R5.2.1`)

Le seguenti otto decisioni emerse dall'audit `R5.2-D0` sono formalmente **`[APPROVED]`** e vincolanti per `R5.2.1` e fasi successive:

| ID | Decisione Approvata | Vincoli Chiave | Perimetro Attuativo | Stato |
|---|---|---|---|---|
| **DD-R5.2-01** | **Recuperi esclusivamente espliciti** | Nessun recupero inventato dal composer; nessun campo `restSec`/`workSec`/`recoverySec` presunto nel catalogo; default `restMode: 'none'` se non specificato; validazione rigorosa R4 senza correzioni automatiche (`per_station + between_rounds` vietato; `none` e `between_rounds` vietano `includeFinalRest: true`). | R5.2.1 (composer puro) | `[APPROVED]` |
| **DD-R5.2-02** | **Compatibilità `allowedFormats`: `'interval'` deve essere esplicito** | Nessun bypass di `allowedFormats`, nessuna conversione silenziosa di formati legacy, rispetto integrale di `specific_formats_only`; nessuna modifica agli snapshot storici `S1-R` / `formulaVersion: 1`. Modifica catalogo e integrazione filtri rinviate a `R5.2.2`. | R5.2.1 (rifiuto input non conformi) / R5.2.2 (catalogo e filtri) | `[APPROVED]` |
| **DD-R5.2-03** | **Contratto opzionale `intervalOptions` in `GeneratorOptions`** | Oggetto tipizzato `MetconIntervalOptions` isolato dagli altri formati e privo di dipendenze circolari; non utilizzato nella pipeline in `R5.2.1`. | R5.2.1 (contratto) / R5.2.2 (pipeline) | `[APPROVED]` |
| **DD-R5.2-04** | **Modalità di selezione unità configurabile (`timed_if_available` default)** | Tre modalità: `timed_if_available` (default), `prescription_only`, `timed_only`. Nessuna conversione arbitraria di ripetizioni/metri/calorie in secondi né stime non approvate. | R5.2.1 (composer puro) | `[APPROVED]` |
| **DD-R5.2-05** | **Durata desiderata canonica (`desiredDurationSec`)** | Nome canonico `desiredDurationSec` (nessun alias `targetDurationSec`); nessun pool casuale, nessun `Math.round()` forzato, nessuna alterazione di round/recuperi. Richiede corrispondenza esatta su sequenza 100% valutabile; rifiuto esplicito se mista/non valutabile, se irraggiungibile o se mancano sia `desiredDurationSec` sia round deterministici. `timeCapSec` resta distinto da `desiredDurationSec`. | R5.2.1 (composer puro) | `[APPROVED]` |
| **DD-R5.2-06** | **Nullabilità e compatibilità contratti (no sentinel `0`)** | Nessun sentinel numerico `0` per valori sconosciuti/assenti. Non modificare `MetconConfig.durationSec` se rompe la validazione Backup V2 (`backupService.ts:1354`) o richiede migrazione schema V3. `GeneratedMetcon.durationMin`/`timeCapSec` restano invariati in `R5.2.1` finché tutti i consumatori UI/pipeline non vengono adeguati in `R5.2.2`. | R5.2.1 (verifica) / R5.2.2 (adeguamento consumatori) | `[APPROVED]` |
| **DD-R5.2-07** | **Coerenza diagnostica minima `power_sprint` senza recuperi espliciti** | Quando `power_sprint` riceve una struttura INTERVAL senza recuperi espliciti (`restMode === 'none'`), `satisfiesWorkRestCharacter: false` e diagnostica `partial_approximation`; nessun rapporto W:R obbligatorio né recuperi inventati. Selezione automatica e compatibilità avanzata rinviate a `R5.3`. | R5.2.1 (diagnostica minima) / R5.3 (profili avanzati) | `[APPROVED]` |
| **DD-R5.2-08** | **Report discriminato `IntervalTemporalFeasibilityReport`** | Aggiunto alla union `MetconTemporalFeasibilityReport` con `protocolType: 'interval'`, `status`, `prescribedDurationSec: number \| null`, `deterministicKnownDurationSec`, `temporalViolations`, `missingData`, `hasHardViolations`, `isCertifiedFeasible`, `rationale`. Non duplica i 6 campi di `MetconTimingContract`; `isCertifiedFeasible` non può mai essere `true` quando `status !== 'evaluable'` o in presenza di violazioni hard. | R5.2.1 (tipo e composer) | `[APPROVED]` |

---

## 14. Sintesi dei Gate di Accettazione (`docs/audit/R5-P2-metcon-acceptance-matrix.md`)

La matrice completa contiene **66 scenari verificabili** suddivisi in 9 aree:

| Area | ID Scenari | Conteggio | Copertura Principale | Fase Principale |
|---|---|---|---|---|
| **A. Contratti INTERVAL R4** | `TC-CON-01` .. `TC-CON-07` | 7 | `repeatMode`, `restMode`, `station.rounds`, `includeFinalRest`, `completionTrigger`, `after_sequence`/`between_rounds` | R5.2.1 |
| **B. Policy Temporale** | `TC-DUR-01` .. `TC-DUR-09` | 9 | Rimozione 9–15 min, matematica verificata, `MetconTimingContract` (6 campi) vs `durationSummary` vs `temporalFeasibility`, assenza soglie arbitrarie, invariante `timeCapSec` non universale | R5.1 / R5.2.1 / R5.2.2 |
| **C. Profili & Compatibilità** | `TC-PRF-01` .. `TC-PRF-06` | 6 | Compatibilità condizionata, nessun W:R fisso, `low_impact_aerobic` dichiarativo, preservazione formato esplicito, standalone default | R5.3 |
| **D. Composizione Stazioni** | `TC-CMP-01` .. `TC-CMP-06` | 6 | Stazioni variabili, ID univoci, alternanza condizionata, inventario, `bodyweightOnly`, calcolo round esatto con `includeFinalRest` | R5.2.1 / R5.2.2 |
| **E. Determinismo & Metadati** | `TC-DET-01` .. `TC-DET-05` | 5 | Riproducibilità seed, indipendenza ordine catalogo, seed diversi, normalizzazione seed, `MetconGenerationMetadata` reale (5 campi) | R5.2.1 / R5.2.2 |
| **F. Fallback & Budget 64** | `TC-FLB-01` .. `TC-FLB-05` | 5 | L1 solo con `functionalCount === undefined`, L2 solo con `allowConditional === undefined`, divieto `not_eligible`, errore esplicito, contabilità cache hit/miss del budget 64 | R5.2.2 |
| **G. Scoring & Pareto** | `TC-SCR-01` .. `TC-SCR-04` | 4 | 5 dimensioni e `totalScore: null`, frontiera Pareto, nessun bypass vincoli hard, `partially_evaluable`/`not_evaluable` non coerciti a 0, indipendenza dall'ordine | R5.3 |
| **H. Persistenza, Lifecycle & S1-R** | `TC-PST-01` .. `TC-PST-10` | 10 | Snapshot S1-R reale (`classifyMetconMovementSemanticSnapshot`), `toMetconConfig`, `toMetconResultLog`, `RoutineEditor`, `MetconCustomizer`, sessione attiva & ripristino, `intervalState`, `completionRecord`, Backup V2, migrazione V1 → V2 | R5.2.2 / R5.4 |
| **I. Non-Regressione** | `TC-REG-01` .. `TC-REG-14` | 14 | AMRAP, For Time, Rounds For Time distinto, EMOM Alternating/All Movements (Chelsea), Tabata preesistente, Navy SEAL, Multi-event, Free, Cardio, Rest Timer, Progressioni, Storico & PDF, suite completa (zero regressioni) | R5.1 .. R5.4 |
| **TOTALE** | | **66** | | |

---

*Documento aggiornato in fase `M.4.3.4-R5.2.1` per formalizzare `DD-R5.2-01..08` (`APPROVED`) e riallineare le fasi della sintesi di accettazione.*

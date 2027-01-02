# METCON-NEXT-PRIORITY-0 — Engine Evolution Assessment & Next Priority Audit

**Workspace:** `/app/applet`  
**Repository di riferimento:** `mrmontymc/diariopalestra`  
**Data audit:** 1 gennaio 2027  
**Modalità operativa:** STRICT READ-ONLY — Audit architetturale e funzionale  
**Esito:** `METCON-NEXT-PRIORITY-0 — COMPLETED`

---

## 1. Executive summary

Dopo la chiusura delle fasi di stabilizzazione del sottosistema METCON (`CATALOG-1B`, `METCON-RESET-ATOMIC-1` / `-1-R1`, `METCON-STATE-GUARDS-1`, `METCON-INPUT-VALIDATION-1`, `METCON-RESULTS-1` / `-1-R1`), l'architettura core del generatore è strutturalmente sana: determinismo basato su seed e fingerprint, separazione netta tra dominio puro e UI/storage, hard filtering fail-closed precedente al ranking, Pareto 5D esplicito (`totalScore: null`), Snapshot-First S1-R, lifecycle di reset atomico e stato di esecuzione rigoroso risultano presenti e verificati nel codice e nei test.

Tuttavia, l'analisi comparativa delle sei aree evolutive (con verifiche dirette sul codice, statistiche reali sul catalogo e simulazioni eseguite con `generateRandomMetcon`) dimostra che **il collo di bottiglia principale attuale NON è la dimensione quantitativa del catalogo né l'assenza di una sesta dimensione Pareto**, bensì **Area 3 — Prescrizione e scaling (volume, giri, intensità, livello atleta e carico guidato)**, strettamente seguita (per dipendenza funzionale) da **Area 5 — Coerenza temporale e protocolli**.

Evidenze decisive emerse nel codice attuale:
1. **Zero prescrizione di carico (`weightKg`):** `metconCandidateAdapter.ts:630` (`defaultWeightKg = undefined`), `metconGenerator.ts:424` (`weightKg: undefined`) e `metconIntervalComposer.ts:399-401` non emettono mai alcun carico in kg su nessuna delle `40` varianti attive con `loadMode: 'required'`.
2. **`For Time` completamente cieco a durata, intensità, livello e numero di stazioni:** `scalePrescriptionForDuration` (`metconCandidateAdapter.ts:309-313`) usa il midpoint fisso `0.5`, mentre `targetRounds` (`metconGenerator.ts:2705-2712`) è fisso su `3 / 4 / 5` dalla sola intensità. Nella sonda live su `full_gym`, un `For Time` da **6 minuti** (`peak`, `advanced`) genera **5 giri × 4 stazioni** (345 ripetizioni/calorie totali, fisicamente irrealizzabili in 6 minuti), mentre un `For Time` da **30 minuti** (`peak`, `advanced`) genera **5 giri × 3 stazioni** (215 ripetizioni totali, ~7 minuti di lavoro).
3. **`userLevel` non scala le dosi:** `beginner`, `intermediate` e `advanced` filtrano soltanto `technicalComplexity` in `metconHardFilter.ts:975-983`, lasciando identiche ripetizioni, calorie, metri, secondi e giri. Una sonda `EMOM` `all_movements` 12 minuti `beginner` su `bodyweight_only` ha prodotto **46 ripetizioni dentro ogni singolo minuto** per 12 round (`552` reps totali).
4. **`INTERVAL` in composizione libera / con `desiredDurationSec` fallisce sui pool ordinari:** `metconIntervalComposer.ts:328-359` estrae un intero casuale uniforme nel range senza calibrarlo su intensità/livello/durata, richiede `secondi` per risolvere `desiredDurationSec`, ma solo **15** varianti su 101 hanno `secondi` (10 cardio, 4 carry, 1 plank conditional escluso da `interval`) — causando `invalid_options` su tutte le sonde live `desiredDurationSec` su `full_gym` e `home_gym_essential`, oltre al fatto che l'accesso UI al generatore `INTERVAL` resta bloccato (`MetconGeneratePanel.tsx:67-75`, `MetconWorkspaceModal.tsx:509-513`).

**Priorità unica raccomandata:** **Area 3 — Motore di prescrizione e scaling (calibrazione deterministica di ripetizioni/volumi, giri, unità temporali, livello utente, intensità e supporto carico guidato senza inventare formule `%1RM`/`e1RM`)**, che funge da prerequisito diretto per abilitare successivamente **Area 5** (stima conservativa dei tempi e fattibilità `for_time`/`amrap`/`emom` e sblocco UX `interval`) senza far collassare il budget di validazione (`64` tentativi).

---

## 2. Commit e baseline analizzata

- **Stato repository VCS:** **`NO_GIT`** — Nel workspace `/app/applet` non è presente alcuna directory `.git` né storia commit consultabile localmente (`git rev-parse` non applicabile; gestione Git eseguita manualmente dall'utente fuori dal workspace).
- **Identificazione della baseline tramite artefatti verificabili nel repository:**
  - `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (`src/utils/metconGenerator.ts:125`)
  - `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (`src/utils/metconGenerator.ts:126`)
  - `METCON_INITIAL_MAX_DURATION_MIN = 35` (`src/utils/metconDurationPolicy.ts:216`)
  - Snapshot S1-R: `formulaVersion = 1` (`src/utils/metconSemanticSnapshot.ts`)
  - Documentazione di fase più recente presente in `docs/audit/` (63 file): `METCON-CATALOG-1B-implementation-report.md`, `METCON-RESET-ATOMIC-1-R1-interval-evidence-fix-report.md`, `METCON-STATE-GUARDS-1-implementation-report.md`, `METCON-INPUT-VALIDATION-1-implementation-report.md`, `METCON-RESULTS-0-results-history-statistics-audit.md`, `METCON-RESULTS-1-p0-results-and-history-implementation-report.md`, `METCON-RESULTS-1-R1-completion-evidence-fix-report.md`, `MCP-0-decision-matrix-and-roadmap.md`.
- **Verifiche read-only eseguite direttamente durante questo audit:**
  - TypeScript (`lint_applet` → `tsc --noEmit`): **0 errori (exit 0)**.
  - Suite mirata Vitest core METCON Engine / CATALOG-1B (18 file: `metconHardFilter`, `metconCandidateAdapter`, `metconCompositionScorer`, `metconCompositionSelector`, `metconGeneratorDeterminism`, `metconEngineIntegration`, `metconIntervalComposer`, `metconIntervalPipeline`, `metconFormatsAndTiming`, `metconProfiles`, `metconDurationPolicy`, `metconContextBridge`, `metconSemanticSnapshot`, `metconTemporalPrescriptionG04`, `metconProtocolTimingP0`, `metconUiDiagnosticsMapper`, `metconSpaceGenerator`, `metconLateralityParity`): **18/18 file passati, 475/475 test passati (exit 0)**.
  - Ispezione programmatica non-scrivente del catalogo e di `generateRandomMetcon` tramite `npx tsx -e`.

---

## 3. Stato effettivo delle fasi precedenti

Per ciascuna macro-area e fase di stabilizzazione recente vengono distinti rigorosamente i quattro livelli richiesti.

### 3.1 Catalogo, `INTERVAL` Eligibility & Snapshot (`CATALOG-1B` e `MCP-0`)
1. **Decisione approvata:** Abilitare `'interval'` per le 6 varianti Gruppo A; mantenere escluse le 8 Gruppo B, le 16 `conditional` e le varianti con lateralità ambigua; mantenere `formulaVersion: 1` su S1-R tramite Strategia S-A (proiezione solo formati legacy nello snapshot); tetto iniziale generatore `35 min` (`D3` bloccato in `OPEN-PARAMS`); nessuna formula `%1RM`/`e1RM` e nessun rapporto `W:R` universale non approvato (`MCP-0`).
2. **Implementazione dichiarata:** `METCON-CATALOG-1B-implementation-report.md` dichiara 8 file di produzione aggiornati, Strategia S-A attiva, bridge `interval` allineato, backup V2 compatibile, 1.465/1.465 test verdi.
3. **Implementazione verificata direttamente:** Confermato in `src/types/workout.ts:356-374`, `src/utils/metconCatalog.ts:124-136`, `src/utils/metconSemanticSnapshot.ts:76,176-184,367-377`, `src/utils/metconContextBridge.ts:497-500`, `src/utils/backupService.ts:2472-2510`, `src/data/defaultVariants.ts:987-2445`, `src/utils/metconDurationPolicy.ts:216`. Pool live `full_gym` `advanced` per `interval` verificato a **46** (`7 cardio + 39 funzionali`).
4. **Limitazione ancora aperta:**
   - **Disallineamento residuo verificato in `src/utils/metconHardFilter.ts:944-949`:** nel ramo `specific_formats_only` è rimasto `else if (!policy.format || policy.format === 'interval' || !effectiveAllowedFormats!.includes(policy.format))`. Non impatta le 6 varianti Gruppo A (nessuna ha `specific_formats_only`), ma blocca qualsiasi variante `specific_formats_only` verso `interval` anche qualora venisse aggiunto `'interval'` a `allowedFormats` (in contrasto con `metconIntervalComposer.ts:290-302`).
   - Le 3 varianti attive `eligible` (`thruster_kettlebell`, `kettlebell_clean_jerk`, `sandbag_clean`) restano prive di `laterality` (escluse da `interval`).
   - Il canale UI di generazione casuale/guidata `INTERVAL` resta non esposto (`MetconGeneratePanel.tsx:67-75`, `MetconWorkspaceModal.tsx:509-513`).
   - `D3` (progressione >35 min) e `OPEN-PARAMS` di `MCP-0` restano sospesi in attesa di approvazione esplicita.

### 3.2 Reset atomico alla riconfigurazione (`METCON-RESET-ATOMIC-1` e `METCON-RESET-ATOMIC-1-R1`)
1. **Decisione approvata:** Garantire reset atomico di timer, score, note e stato esecutivo quando si applica una nuova configurazione senza evidenze di esecuzione; proteggere le sessioni con lavoro reale avviato/eseguito; correggere il falso positivo per `INTERVAL` mai avviato (`R1`).
2. **Implementazione dichiarata:** Lifecycle centralizzato in `metconContextLifecycle.ts` con riuso di `hasIntervalExecutionProgress` da `intervalEngine.ts`.
3. **Implementazione verificata direttamente:** Confermato in `src/components/MetconWorkspaceModal.tsx`, `src/utils/metconContextLifecycle.ts` (report `METCON-RESET-ATOMIC-1-R1` verificato) e `src/utils/intervalEngine.ts`.
4. **Limitazione ancora aperta:** Verifica basata su suite unit/component senza prova manuale in browser reale.

### 3.3 Macchina a stati e guardrail di esecuzione (`METCON-STATE-GUARDS-1`)
1. **Decisione approvata:** Impedire azioni incoerenti pre-avvio, post-scadenza e post-interruzione (`not_started`, `running`, `paused`, `completed`, `expired`, `interrupted`), proteggere `Skip` EMOM e `Completa Giro` For Time.
2. **Implementazione dichiarata:** Classificatore puro `resolveMetconExecutionGuards` e helper `resolveEmomSkipTransition` in `metconExecutionGuards.ts`, integrati in `MetconSection.tsx`, fix di `getEmomIntervalSnapshot` in `metconTiming.ts`, 1.495/1.495 test verdi.
3. **Implementazione verificata direttamente:** Report `METCON-STATE-GUARDS-1-implementation-report.md` e test core `metconFormatsAndTiming.test.tsx` rieseguiti e verdi.
4. **Limitazione ancora aperta:** Nessuna modalità esplicita di correzione post-scadenza per AMRAP (confermata fuori perimetro); nessuna verifica manuale in browser reale.

### 3.4 Validazione numerica e integrità campi editor (`METCON-INPUT-VALIDATION-1`)
1. **Decisione approvata:** Eliminare conversioni implicite e clamp silenziosi su editor Metcon (`"2.5" -> "25"`, `"0"`, `"9999"`), bloccare movimenti senza nome, preservare titoli lunghi.
2. **Implementazione dichiarata:** `metconInputValidation.ts`, `StrictNumericInput.tsx`, validazione in `metconEditorUtils.ts`, `MetconEditorPanel.tsx`, `MetconEditorMovementRow.tsx`, `MetconWorkspaceModal.tsx`; 1.509/1.509 test verdi (in 2 shard).
3. **Implementazione verificata direttamente:** Report `METCON-INPUT-VALIDATION-1-implementation-report.md` e policy `METCON_INITIAL_MAX_DURATION_MIN = 35` in `metconDurationPolicy.ts:216` lasciata intatta.
4. **Limitazione ancora aperta:** Gap documentali lasciati invariati per decisione di prodotto: assenza di tetto massimo per `title` (`METCON_TITLE_MAX_LENGTH = null`) e discrepanza limite reps tra editor (`200`) e benchmark catalog (`300`/`1000` con `allowCatalogRepCounts`). I controlli rapidi `+/-` runtime in `MetconSection.tsx` restano non testuali.

### 3.5 Presentazione risultati e storico (`METCON-RESULTS-0`, `METCON-RESULTS-1`, `METCON-RESULTS-1-R1`)
1. **Decisione approvata:** Risolvere i bug P0 `MR-P0-1..4` (riepilogo solo-Metcon senza `"0 serie · 0 kg"`, distinzione `elapsedTimeSec` / `Score For Time` / `Time Cap` / `session.durationSec`, note movimento in storico, nessuna equiparazione automatica tra timer terminato `protocol_finished` e completamento quando `completionState === 'unverified'` / `insufficient_evidence`).
2. **Implementazione dichiarata:** `metconResultPresentation.ts`, aggiornamenti a `WorkoutHistoryView.tsx` e `ActiveWorkoutView.tsx`, correzione `R1` per `awaiting_verification` (0% invece di 100%).
3. **Implementazione verificata direttamente:** Report `METCON-RESULTS-1` e `METCON-RESULTS-1-R1` verificati con i dettagli puntuali di mapping su `ActiveWorkoutView.tsx` e `WorkoutHistoryView.tsx`.
4. **Limitazione ancora aperta:** Le attività **P1/P2** censite in `METCON-RESULTS-0` (es. analisi dettagliate storico `INTERVAL`, statistiche longitudinali per protocollo/movimento) restano intenzionalmente fuori perimetro di `RESULTS-1`.

---

## 4. Verifica CATALOG-1B

L'ispezione diretta dei file sorgente e il controllo programmatico su `INITIAL_EXERCISE_VARIANTS` confermano i seguenti fatti:

| Verifica richiesta | Esito diretto nel codice | Dettaglio verificato |
|---|---|---|
| **6 varianti Gruppo A** (`vogatore_metcon`, `skierg`, `curved_treadmill`, `dball_carry`, `farmer_walk`, `tapis_salita_camminata`) | **CONFERMATO** | Tutte hanno `'interval'` in `metconMetadata.allowedFormats` (`defaultVariants.ts:1005,1065,1131,1848,2162,2434`), `eligibility: 'eligible'`, `laterality` definita (`bilateral`) e nessuna restrizione bloccante verso `interval`. |
| **8 varianti Gruppo B** | **CONFERMATO** | Mantengono `['amrap', 'for_time', 'rounds_cap', 'emom']` (senza `'interval'`). Tra queste `tapis_roulant` (`1098`), `farmer_walk_suitcase` (`2194`), `farmer_walk_rack` (`2226`) e `air_runner` / `corsa_libera` restano escluse da `interval`. |
| **16 varianti `conditional` e 3 senza `laterality`** | **CONFERMATO** | `interval` forza `allowConditional: false` (`metconGenerator.ts:4200,4308`); `thruster_kettlebell`, `kettlebell_clean_jerk`, `sandbag_clean` non hanno `laterality` e sono escluse dal composer `interval`. |
| **Strategia S-A su Snapshot S1-R** (`formulaVersion: 1`) | **CONFERMATO** | `metconSemanticSnapshot.ts:76,176-184,367-377` proietta `allowedFormats` filtrando su `VALID_METCON_FORMAT_SET` (solo i 6 formati legacy) e imposta `undefined` se resta vuoto. |
| **Tipi `workout.ts`, `metconCatalog.ts`, `metconContextBridge.ts`, `metconContextLifecycle.ts`, `backupService.ts`** | **CONFERMATO** | Separazione netta `LegacyMetconProtocolType` vs `MetconCatalogAllowedFormat` (`workout.ts:356-374`); bridge ammette `type === 'interval'` (`metconContextBridge.ts:497-500`); backup V1 rifiuta `interval` mentre V2 lo preserva (`backupService.ts:2472-2510`). |
| **Coerenza `metconHardFilter.ts` vs `metconIntervalComposer.ts`** | **ANOMALIA RESIDUA MINORE** | `metconHardFilter.ts:932-938` ammette `'interval'` quando è in `effectiveAllowedFormats`, ma `metconHardFilter.ts:944-949` (ramo `specific_formats_only`) contiene ancora il controllo hardcoded `policy.format === 'interval' ||`, in contraddizione col report `CATALOG-1B` §2.3 e con `metconIntervalComposer.ts:290-302`. Non blocca oggi nessuna delle 4 varianti `specific_formats_only` perché nessuna di esse dichiara `'interval'` in `allowedFormats`. |
| **Esposizione UI `interval` nel generatore** | **DISCONNESSO IN UI** | `MetconGeneratePanel.tsx:67-75` offre solo `Casuale / AMRAP / For Time / EMOM`; `MetconWorkspaceModal.tsx:177-178,509-513` blocca qualsiasi output `interval` del generatore (`INTERVAL_RANDOM_UNSUPPORTED_MESSAGE`). |

---

## 5. Mappa della pipeline attuale

Il percorso end-to-end parte dall'unico caller applicativo (`MetconWorkspaceModal.tsx:489` → `generateRandomMetcon` in `metconGenerator.ts:3995`). Il core di generazione/analisi non importa React né `localStorage`.

1. **Raccolta contesto & UI (`MetconWorkspaceModal.tsx:462-490`, `MetconGenerationOptionsPanel.tsx`, `MetconGeneratePanel.tsx`)**
   - *Input:* singola `session` (modalità `executed`) o `routine` (modalità `planned` con `metcon: undefined`) o `standalone`; `inventory`, `intensity`, `userLevel`, `profileId`, `durationMin`, `preferredType`.
   - *Dipendenze / Punti deboli:* nessuna storia multi-seduta viene letta o passata; `preferredType` non include `interval`.
2. **Context Analyzer (`metconContextAnalyzer.ts:1798-2110`) → Bridge (`metconContextBridge.ts`)**
   - *Output:* `MetconContextAnalysis` → `MetconEngineContext` (pattern esposti, muscoli, cardio eseguito/pianificato, eventuale metcon `S1-R`, qualità dati `completeness`, `playedVolleyballFriday`, `declaredLimitations`).
   - *Vincoli:* distinzione stretta `executed`/`planned`/`standalone`, `null` preservato su dati assenti, S1-R obbligatorio.
   - *Punti deboli:* nessuna estrazione di `rpe`/`sensations`/`weightKg` METCON; singolo evento (nessuna finestra temporale multi-giorno).
3. **Normalizzazione richiesta, profili e vincoli (`metconProfiles.ts`, `metconConstraintBuilder.ts`, `metconDurationPolicy.ts`)**
   - *Output:* `NormalizedMetconGenerationRequest`, `ConditioningProfileRuleSet` (5 profili), `MetconConstraintSet`, `METCON_INITIAL_MAX_DURATION_MIN = 35`.
   - *Punti deboli:* il profilo decide l'ordine preferito dei formati, la `cardioPolicy`, la priorità `secondi` in EMOM `power_sprint` e il scoring `profileAffinity`, ma non calibra volumi, carichi o tempi di lavoro.
4. **Hard Filter (`metconHardFilter.ts`) & Candidate Adapter (`metconCandidateAdapter.ts`)**
   - *Output:* candidati ammessi/esclusi con `MetconHardFilterReport` deterministico.
   - *Vincoli verificati:* hard filter fail-closed eseguito prima dello scoring (`inventory`, `environment`, `userLevel`, `allowedFormats`, `allowConditional`, `high_impact_excluded_post_fatigue`, `low_fatigue_context` fail-closed, `heavy_barbell_cycling` sempre escluso).
   - *Punti deboli:* bug residuo su `specific_formats_only` (`metconHardFilter.ts:946`); `low_fatigue_context` privo di modello verificabile (sempre escluso).
5. **Generazione spazio di tuple (`metconSpaceGenerator.ts`) & Fallback D-06 (`metconGenerator.ts:2357-2500+`)**
   - *Output:* tuple uniche `(cardios, functionals)` entro la finestra deterministica (`2.400` candidati max nello spazio, fino a `64` tentativi di validazione globale condivisi tramite `globalValidationBudget`).
   - *Vincoli verificati:* niente rilassamento dei vincoli hard, niente soglie di compensazione soft; escalation solo L1 (riduzione conteggio funzionali a 2 se non esplicito) → L2 (`conditional` se non esplicito, escluso per `interval`).
6. **Prescrizione & Composizione per formato (`metconCandidateAdapter.ts:204-328`, `metconGenerator.ts:371-432,2677-2900`, `metconIntervalComposer.ts`)**
   - *Output:* `MetconMovementItem[]` assemblati in formato continuo (`amrap`/`for_time`), `emom` (`alternating_station`/`all_movements`), o `interval` (`MetconIntervalSequenceSpec` + `IntervalExecutionPlan`).
   - *Punti deboli critici:* prescrizione statica o disconnessa da durata/livello/profilo/numero stazioni; `weightKg: undefined`; concatenazione fissa cardio-prima nel builder legacy (`metconGenerator.ts:2692`); `interval` casuale senza calibrazione e bloccato su `desiredDurationSec` se mancano varianti in `secondi`.
7. **Validazione strutturale e temporale PRE-scoring (`metconValidator`, `metconTiming.ts`, `metconDurationPolicy.ts`)**
   - *Vincoli verificati:* eseguita prima di `scoreComposition` (ADR 002 DA-03); nessuna compensazione da punteggio alto verso vincoli hard.
   - *Punti deboli:* `evaluateContinuousTemporalFeasibility` sempre `'not_evaluable'` (`metconTiming.ts:1110-1184`); `evaluateEmomTemporalFeasibility` valuta solo movimenti in `'secondi'` (`metconTiming.ts:882-1018`); `emom` richiede divisibilità esatta di durata/intervallo per il numero di stazioni in `alternating_station`.
8. **Scoring Pareto 5D & Selezione (`metconCompositionScorer.ts`, `metconCompositionSelector.ts`)**
   - *Vincoli verificati:* `totalScore: null` (`metconCompositionScorer.ts:1532`), Pareto puro 5D intra-partizione con tie-break a 4 livelli (`metconCompositionSelector.ts:742-849`), determinismo assoluto a parità di `(input, seed, rulesVersion, catalogFingerprint)`.
   - *Punti deboli:* `intensity` viene passato ma ignorato in `scoreComposition` (`1505`); l'ordine dei movimenti è ignorato (ordinamento ASCII `140-147`); `CompositionScoreBreakdown` viene scartato prima di costruire `GeneratedMetcon` (`2855-2882`).
9. **Spiegabilità & UI (`metconGenerator.ts:4512-4566`, `metconUiOptions.ts`, `MetconDiagnosticsDetailsPanel.tsx`)**
   - *Output:* `reasons`, `profileSource`, `protocolCoherence`, `temporalFeasibility`, `fallbackDiagnostics`, `selectionDiagnostics`.
   - *Punti deboli:* mancata esposizione dei punteggi 5D delle dimensioni Pareto; `mapTemporalFeasibilityToUi` restituisce `null` per `interval` (`metconUiOptions.ts:736-738`).

---

## 6. Analisi dettagliata delle sei aree

### Area 1 — Qualità della composizione
- **Stato attuale:** Il motore implementa 5 dimensioni Pareto (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`) in `src/utils/metconCompositionScorer.ts` (`166-1504`) con `totalScore: null` (`1532`) e selezione deterministica in `src/utils/metconCompositionSelector.ts` (`699, 742-849`). Nessuna sesta dimensione Pareto è presente né necessaria in questa analisi.
- **Limiti verificati:**
  1. **`intensity` parametro fantasma:** `ScoreCompositionParams` (`metconCompositionScorer.ts:72`) dichiara `intensity`, e `metconGenerator.ts:2188,3620` la passano esplicitamente, ma `scoreComposition` (`1505`) non estrae né usa `intensity` in nessuna delle 5 dimensioni.
  2. **Scoring cieco a formato, durata, livello e ordine esecutivo:** `scoreComposition` ordina i movimenti alfabeticamente per `variantId` (`140-147`) e assegna gli stessi punteggi a una composizione usata in `AMRAP 25'` o `For Time 5'` o `EMOM`, per un principiante o un avanzato.
  3. **Ordine stazioni subottimale nei formati legacy:** `metconGenerator.ts:2692` forza `const allMovements = [...cardioMovements, ...functionalMovements]` (cardio sempre in testa, poi ordine del generatore spazio), senza ottimizzare l'alternanza di pattern muscolari adiacenti come invece fa `metconIntervalComposer.ts:411-500` (`orderCandidatesDeterministically` che minimizza collisioni adiacenti di `primaryPattern`).
  4. **Frontiere Pareto molto ampie (tie frequenti):** nelle sonde reali eseguite su `full_gym` e `bodyweight_only`, la frontiera Pareto (`paretoFrontierCount / evaluatedCount`) contiene spesso **39–70%** dei candidati validati (es. `45/64` in `ft_6m_peak_adv_full`, `39/64` in `amrap_25m_peak_adv_full`, `23/42` in `rand_12m_low_impact_bw`), lasciando al PRNG di Livello 4 o a bucket discreti l'ultima parola su scelte che potrebbero essere differenziate se le dimensioni riflettessero intensità/dose/densità.
  5. **`low_impact_aerobic` senza filtro su `jointImpact: 'moderate'`:** la sonda `rand_12m_low_impact_bw` (`low_impact_aerobic`, `bodyweight_only`) ha selezionato `burpees_classici` (`jointImpact: 'moderate'`, `defaultVariants.ts:2519`), poiché l'esclusione hard riguarda solo `high_impact_excluded_post_fatigue` e l'impatto nello scorer non riceve vincoli rigidi da `low_impact_aerobic` quando il pool bodyweight è minimo.

### Area 2 — Catalogo e copertura degli esercizi
Dall'ispezione programmatica di `INITIAL_EXERCISE_VARIANTS` (`101` varianti totali, `0` archiviate, `101/101` con `metconMetadata`):
- **Distribuzione generale:**
  - `eligibility`: **`57` `eligible`**, **`16` `conditional`**, **`28` `not_eligible`**.
  - Categorie: `funzionale` (33), `metabolico` (28), `fondamentale` (19), `cardio` (10), `braccia` (5), `core` (4), `accessorio` (2).
  - Unità di prescrizione su 73 varianti ammissibili (`eligible` + `conditional`): `ripetizioni` (60), `secondi` (15), `metri` (14), `calorie` (7). Zero varianti con prescrizioni mancanti.
  - `loadMode` su 73 ammissibili: `required` (40), `none` (28), `optional` (5).
  - `laterality` su 73 ammissibili: `bilateral` (59), `alternating` (8), `unilateral` (2), `composite_symmetric` (1), **mancante (`undefined`) su 3 varianti `eligible`** (`thruster_kettlebell`, `kettlebell_clean_jerk`, `sandbag_clean`).
- **Copertura reale per preset inventario × livello × formato (`admittedCardio + admittedFunctional = totale`, `strict` / `+conditional`):**
  - **`full_gym`**:
    - `beginner`: `9+26=35` (`amrap`/`for_time`), `9+26=35`→`9+30=39` (`emom`), **`6+24=30` (`interval`)**.
    - `intermediate`: `10+44=54` (`amrap`/`for_time`), `10+44=54`→`10+48=58` (`emom`), **`7+39=46` (`interval`)**.
    - `advanced`: `10+44=54`→`10+46=56` (`amrap`), `10+44=54`→`10+45=55` (`for_time`), `10+44=54`→`10+49=59` (`emom`), **`7+39=46` (`interval`)**.
  - **`home_gym_essential`** (`manubri` + `kettlebell`):
    - `beginner`: **`0+13=13`** (`amrap`/`for_time`/`interval`), `0+13`→`0+17` (`emom`).
    - `intermediate`/`advanced`: **`0+24=24`** (`amrap`/`for_time`), `0+24`→`0+28/29` (`emom`), **`0+22=22` (`interval`)**. **0 varianti `cardio`.**
  - **`bodyweight_only`**:
    - `beginner`: **`0+6=6`** (`amrap`/`for_time`/`interval`), `0+6`→`0+8` (`emom`).
    - `intermediate`/`advanced`: **`0+7=7`** (`amrap`/`for_time`/`interval`), `0+7`→`0+9` (`emom`). **0 varianti `cardio`.**
- **Conclusione su Area 2:** Il catalogo in `full_gym` (`35–59` esercizi su 12 pattern attivi) e `home_gym_essential` (`13–29` esercizi funzionali) è **già sufficientemente ampio** per generare WOD molto variati. Le uniche vere carenze localizzate sono **di copertura per sotto-scenari specifici**, non di massa generale:
  1. **Corpo libero ridotto (`6–7` varianti) e `0 cardio` senza corda/attrezzi** (`jumping_jacks`, `shuttle_run` libero o varianti calisteniche basse-medie come `mountain_climber`, `hollow_hold`, `superman` non sono nel pool `eligible` senza attrezzatura, e `corsa_libera` richiede ambiente/tapis o verifica).
  2. **Quasi totale assenza di prescrizioni in `'secondi'` sui movimenti funzionali:** su `15` varianti con `secondi`, **10** sono `cardio`, **4** sono `carry`, **1** è `plank_isometrico` (`conditional`, esclusa da `interval`). **0 esercizi funzionali a corpo libero o con manubri/KB (squat, push-up, burpees, swing, lunge, core dinamico) hanno unità `'secondi'`** — dato che spiega perché `INTERVAL` con `desiredDurationSec` fallisce su `bodyweight_only`, `home_gym_essential` e persino `full_gym` appena estrae stazioni funzionali.
  3. **3 varianti `eligible` prive di `laterality`** e **4 varianti `conditional` con `specific_formats_only`** ancora toccate dal controllo obsoleto in `metconHardFilter.ts:946`.

### Area 3 — Prescrizione e scaling (COLLO DI BOTTIGLIA CRITICO VERIFICATO)
Tutte le simulazioni e l'audit diretto dei moduli mostrano che la prescrizione delle dosi è il punto più debole e scollegato dell'intero generatore:
1. **Zero carichi (`weightKg`) prescritti:**
   - `metconCandidateAdapter.ts:630`: `const defaultWeightKg = undefined;`
   - `metconGenerator.ts:424`: `weightKg: undefined;`
   - `metconIntervalComposer.ts:399-401`: copia `baseMovement?.weightKg` (sempre `undefined` da generatore).
   - **Impatto:** Tutte le `40` varianti con `loadMode: 'required'` (`kb_swing`, `thruster_manubri`, `farmer_walk`, `dball_carry`, `push_press_manubri`, ecc.) escono senza alcuna indicazione di carico né fascia orientativa, lasciando l'utente senza target reale sul WOD generato (pur restando vincolati a non inventare formule arbitrarie di `%1RM`/`e1RM` senza approvazione).
2. **`For Time` non scala con `durationMin` / `timeCapSec`, `userLevel`, `profileId` né numero di stazioni:**
   - In `scalePrescriptionForDuration` (`metconCandidateAdapter.ts:309-313`), per `type === 'for_time'` `effectiveRatio` è letteralmente **fisso a `0.5`** (`// For Time: non dipende dal timer fisso; usa midpoint con leggerissima apertura`). Né `durationMin` né `intensity` influenzano le reps del singolo movimento!
   - In `metconGenerator.ts:2705-2712`, `targetRounds` è hardcoded **`3` (`controlled`) / `4` (`challenging`) / `5` (`peak`)** ignorando totalmente se il `timeCapSec` richiesto è `5 min` o `35 min`, e quanti movimenti ci sono (2 vs 6)!
   - Risultato misurato in sonda reale (`seed: 'probe-1'`):
     - `For Time 6'` `peak` `advanced`: **5 giri × (`17 cal Air Runner + 23 Air Squat + 11 Burpee Box Jump + 18 KB Swing`)** = `85 cal + 260 reps` da finire in 6 minuti.
     - `For Time 30'` `peak` `advanced`: **5 giri × (`13 Burpees + 18 Walking Lunges + 12 Push-up`)** = `215 reps` totali in un cap di 30 minuti!
3. **`AMRAP` ignora `durationMin`, `userLevel`, `profileId` e numero di stazioni:**
   - `scalePrescriptionForDuration` (`metconCandidateAdapter.ts:231-236,309-314`) applica solo `0.5 + intensityOffset` (`0.3` / `0.5` / `0.7`). Una stazione in `AMRAP 6'` e in `AMRAP 25'` riceve esattamente le stesse ripetizioni per giro a parità di intensità, indipendentemente da profilo (`power_sprint` vs `aerobic_endurance`) e dal fatto che il circuito abbia 2 o 6 stazioni.
4. **`EMOM` non scala né verifica la fatica per `ripetizioni`/`calorie`/`metri` né il livello:**
   - Solo le unità `'secondi'` sono adattate al singolo `intervalSec` (`20–60s` su finestra `15–120s`, `metconCandidateAdapter.ts:241-300`); gli altri esercizi restano al rapporto fisso `0.3/0.5/0.7`.
   - In modalità `all_movements`, ogni stazione viene prescritta **come se fosse sola nell'intervallo**, senza dividere il budget di lavoro per il numero di movimenti! Risultato misurato in sonda reale (`emom_12m_beg_bw`): un **principiante** in `EMOM 12'` `all_movements` riceve **`12 affondi + 10 air squat + 6 burpees + 8 push-up + 10 sit-up` (= 46 reps ogni 60 secondi per 12 giri consecutivi)**.
5. **`INTERVAL` sorteggia prescrizioni casuali e non calibra i tempi di lavoro:**
   - `metconIntervalComposer.ts:328-359` estrae uniformemente dal range `[min, max]` tramite PRNG, ignorando `intensity`, `userLevel`, `profileId` e `desiredDurationSec`. Inoltre, quando `desiredDurationSec` è specificato, cerca un numero intero di round su tempi già fissati a caso invece di adattare `workSec` o segnalare l'assenza di prescrizioni in `secondi` prima dell'assemblaggio (`iv_10m_power_adv_full`, `iv_10m_ctrl_beg_full`, `iv_15m_home_gym` e `iv_600s_sec_only_check` sono tutti falliti con `invalid_options`).
6. **`userLevel` non influenza nessuna prescrizione numerica:** in tutto `metconCandidateAdapter.ts` e `metconIntervalComposer.ts`, `userLevel` (`beginner`/`intermediate`/`advanced`) non applica alcun fattore di scala o fascia di volume.

### Area 4 — Context Analyzer e storico
- **Punti di forza verificati (`metconContextAnalyzer.ts`, `metconContextBridge.ts`):**
  - Distinzione impeccabile tra `standalone`, `executed` (`WorkoutSessionLog`) e `planned` (`WorkoutRoutine`); nessuna conversione di dati mancanti in zero (`null` esplicito); Snapshot-First `S1-R` rigoroso su movimenti METCON con degradazione esplicita su `S1-U`, `S2`, `S3`; validazione inventario conflittuale o assente.
  - Il scorer `scoreContextSynergy` (`metconCompositionScorer.ts:990-1504`) legge correttamente pattern, muscoli e presenza cardio dal `MetconEngineContext` passato.
- **Limiti e dipendenze verificati:**
  1. **Orizzonte rigorosamente mono-seduta:** `MetconWorkspaceModal.tsx:462-487` passa ad `analyzeMetconContext` esclusivamente la singola `session` corrente (`executed`) o la `routine` corrente (`planned`, con `metcon: undefined` per non auto-contaminare la generazione). **Nessuno storico multi-seduta o multi-giorno** (sessioni dei 2–7 giorni precedenti, accumulo settimanale, ripetizione stimoli recenti) raggiunge oggi l'analizzatore o `contextSynergy`.
  2. **Indicatori METCON ignorati nel contesto eseguito:** `extractExecutedMetcon` (`metconContextAnalyzer.ts:1125-1173`) non legge `rpe`, `sensations`, né i carichi `weightKg` o il volume effettivo delle stazioni completate (`grep` su `metconContextAnalyzer.ts` restituisce 0 occorrenze di `weightKg`, `rpe`, `sensations`).
  3. **`low_fatigue_context` non risolvibile:** `metconHardFilter.ts:987-989` rifiuta sempre le varianti con restrizione `low_fatigue_context` (`low_fatigue_context_unverifiable`), poiché non esiste ancora un segnale verificato di fatica acuta/storica affidabile.
  4. **Progressione longitudinale >35 min (`D3` / `MCP-4`) non attiva:** `metconDurationPolicy.ts:216` blocca tutte le durate generate sopra i `35` minuti (`METCON_INITIAL_MAX_DURATION_MIN = 35`), in coerenza con `MCP-0` (`OPEN-PARAMS`), in attesa di approvazione formale di `D3` e di dati storici affidabili (`C.8.2-D`, `C.8.2-E`, `U.4-D.1`).

### Area 5 — Coerenza temporale e protocolli
- **Stato attuale verificato in `metconTiming.ts`, `metconProfiles.ts`, `metconIntervalComposer.ts`:**
  - `amrap` e `for_time`: `evaluateContinuousTemporalFeasibility` (`metconTiming.ts:1110-1184`) restituisce **sempre** `status: 'not_evaluable'`, `isCertifiedFeasible: false`. È una scelta conservativa onesta (non inventa tempi falsi), ma priva il motore di qualsiasi controllo anche su casi palesemente incoerenti (es. 5 giri × 4 movimenti in un cap di 6 minuti).
  - `emom`: `evaluateEmomTemporalFeasibility` (`metconTiming.ts:788-1018`) verifica il tempo occupato **solo** per movimenti in `'secondi'`; tutti i movimenti a `ripetizioni` / `calorie` / `metri` producono `occupiedWorkSec: null` e `status: 'not_evaluable'` o `'partially_evaluable'` (`emom_10m_3func_full`: 4 su 5 movimenti non valutabili; `emom_12m_beg_bw`: `not_evaluable`). Inoltre, in `alternating_station`, la generazione richiede divisibilità esatta di `durationSec` per `movementsCount * intervalSec` (un EMOM da 10 minuti con 3 stazioni viene forzato ad `all_movements` o fallisce).
  - `interval`: protocollo e motore (`intervalEngine.ts`, che resta intatto) solidi sul piano esecutivo/timer, ma scollegati dalla generazione utente:
    1. non è selezionabile in `MetconGeneratePanel.tsx:67-75` né applicabile in `MetconWorkspaceModal.tsx:509-513`;
    2. senza `desiredDurationSec` o `rounds` espliciti fallisce con `missing_rounds_or_duration` (`metconIntervalComposer.ts:1017-1020`, verificato su 4 sonde `iv_default_*`);
    3. con `desiredDurationSec` fallisce su `full_gym` / `home_gym` non appena una stazione usa unità diverse da `'secondi'` (`iv_10m_power_adv_full`, `iv_10m_ctrl_beg_full`, `iv_15m_home_gym`, `iv_600s_sec_only_check`).
  - `protocolCoherence` (`metconTiming.ts:1194+`): segnala onestamente i limiti (`partial_approximation` / `not_certifiable`), es. `power_sprint` abbinato a `for_time`/`amrap` o `aerobic_endurance` abbinato a `emom`.
  - **Formati non generati dal motore guidato:** `rounds_cap`, `tabata`, `free` e i preset benchmark (`crossfitBenchmarkWods`, `navySealWorkouts`) restano gestiti in editor/catalogo statico, non da `generateRandomMetcon` (supporta solo `amrap`, `for_time`, `emom`, `interval`). Anche su `interval`, l'eventuale adozione di rapporti W:R dedicati resta subordinata a regole di dominio esplicite approvate (senza inventare rapporti universali).

### Area 6 — Spiegabilità e verificabilità
- **Già emesso e verificabile oggi:**
  - `MetconGenerationOptionsPanel.tsx` / `MetconDiagnosticsDetailsPanel.tsx` / `metconUiOptions.ts` espongono con chiarezza `profileSource`, `protocolCoherence`, `fallbackDiagnostics` (`D-06` L1/L2), `temporalFeasibility` per `emom` (finestra per movimento / recupero residuo su unità in secondi) e lo stato onesto `not_evaluable` per `amrap`/`for_time`.
  - I motivi testuali `reasons` documentano fallback ed esclusioni cardio.
- **Scarti tra calcolato internamente ed esposto:**
  1. **`CompositionScoreBreakdown` scartato:** `metconGenerator.ts:2184-2190,3616-3622` calcola le 5 valutazioni Pareto (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`), **ma non le allega a `GeneratedMetcon`** (`2855-2882`, `3516-3549`). Solo `paretoFrontierCount` ed `evaluatedCount` entrano in `selectionDiagnostics`, e persino i messaggi interni di pareto/tie-break vengono soppressi dalla UI in `MetconDiagnosticsDetailsPanel.tsx:89-93`.
  2. **`interval` oscurato nella diagnostica UI:** `mapTemporalFeasibilityToUi` (`metconUiOptions.ts:736-738`) restituisce esplicitamente `null` quando `report.protocolType === 'interval'`.
  3. **Spiegazione delle dosi inesistente:** non esiste traccia decisionale sul perché di una determinata quantità (ripetizioni, round, durata stimata, carico assente), proprio perché oggi la prescrizione non dipende da livello, durata o carico.

---

## 7. Problemi verificati e relativa evidenza

| # | Area | Problema verificato | Evidenza esatta nel codice (file, simbolo, righe) & verifica live |
|---|---|---|---|
| V1 | Area 3 | **Nessun carico in kg (`weightKg`) mai prescritto**, incluse le 40 varianti con `loadMode: 'required'` | `src/utils/metconCandidateAdapter.ts:630` (`defaultWeightKg = undefined`); `src/utils/metconGenerator.ts:424` (`weightKg: undefined`); `src/utils/metconIntervalComposer.ts:399-401`. Tutte le sonde live hanno restituito `weightKg: undefined`. |
| V2 | Area 3 | **`For Time` ignora `durationMin`/`timeCapSec`, `intensity`, `userLevel`, `profileId` e numero stazioni** nelle dosi e nei giri | `src/utils/metconCandidateAdapter.ts:309-313` (`scalePrescriptionForDuration` forza `0.5` su `for_time`); `src/utils/metconGenerator.ts:2705-2712` (`targetRounds` fisso `3/4/5`). Sonda `ft_6m_peak_adv_full`: 5 giri × 4 stazioni (345 cal/reps) per cap 6'; `ft_30m_peak_adv_full`: 5 giri × 3 stazioni (215 reps) per cap 30'. |
| V3 | Area 3 | **`AMRAP` ignora `durationMin`, `userLevel`, `profileId` e numero stazioni** | `src/utils/metconCandidateAdapter.ts:231-236,309-314` (applica solo `0.3/0.5/0.7` da `intensity`). Sonde `amrap_6m` vs `amrap_25m`. |
| V4 | Area 3 | **`EMOM` non scala le dosi su `all_movements` né su `userLevel`**, generando volumi impossibili per principianti | `src/utils/metconCandidateAdapter.ts:241-300`; `src/utils/metconGenerator.ts:371-432`. Sonda `emom_12m_beg_bw`: `beginner` in `EMOM 12'` `all_movements` con 5 esercizi = 46 reps/min × 12 (`552` reps totali). |
| V5 | Area 3 / 5 | **`INTERVAL` estrae prescrizioni casuali non calibrate e fallisce con `desiredDurationSec` su pool ordinari** | `src/utils/metconIntervalComposer.ts:328-359` (`selectDeterministicPrescriptionValue` usa PRNG uniforme), `:150-165`, `:1017-1020`, `:1128+`. Sonde `iv_10m_power_adv_full`, `iv_10m_ctrl_beg_full`, `iv_15m_home_gym`, `iv_600s_sec_only_check` tutte fallite (`invalid_options` / `not_evaluable`); solo 15 varianti nel catalogo hanno unità `secondi` (0 esercizi funzionali non-carry). |
| V6 | Area 5 | **Stima/fattibilità temporale assente per `amrap` e `for_time` e cieca su non-`secondi` in `EMOM`** | `src/utils/metconTiming.ts:1110-1184` (`evaluateContinuousTemporalFeasibility` sempre `not_evaluable`); `src/utils/metconTiming.ts:882-1018` (`evaluateEmomTemporalFeasibility` valuta solo `prescriptionUnit === 'secondi'`). |
| V7 | Area 5 / UI | **Generazione `INTERVAL` disconnessa dall'interfaccia utente** | `src/components/metconWorkspace/MetconGeneratePanel.tsx:67-75` (4 bottoni: `random`, `amrap`, `for_time`, `emom`); `src/components/MetconWorkspaceModal.tsx:177-178,509-513` (`INTERVAL_RANDOM_UNSUPPORTED_MESSAGE`). |
| V8 | Area 1 | **`scoreComposition` dichiara e riceve `intensity` ma non la legge**; **scoring agnostico su ordine e durata** | `src/utils/metconCompositionScorer.ts:72` (`ScoreCompositionParams.intensity`) vs `:1505` (non distrutturata né usata); `:140-147` (ordinamento ASCII ignora sequenza). `src/utils/metconGenerator.ts:2692` (`[...cardioMovements, ...functionalMovements]` forza cardio-prima). |
| V9 | Area 1 / 6 | **Frontiere Pareto ampie non risolte & scarto del breakdown 5D da `GeneratedMetcon`** | Sonde: `paretoCount/evaluatedCount` = `45/64`, `39/64`, `23/42`. `src/utils/metconGenerator.ts:2184-2190,2855-2882` non includono il `CompositionScoreBreakdown` in `GeneratedMetcon`; `src/utils/metconUiOptions.ts:736-738` ritorna `null` per `interval` in `mapTemporalFeasibilityToUi`. |
| V10 | Area 4 | **Contesto limitato alla sola seduta corrente; ignorati `rpe`, `sensations` e carichi METCON; `low_fatigue_context` non risolto** | `src/components/MetconWorkspaceModal.tsx:462-487` passa una sola `session`/`routine`; `src/utils/metconContextAnalyzer.ts:1125-1173` (`extractExecutedMetcon`, 0 riferimenti a `rpe`/`sensations`/`weightKg`); `src/utils/metconHardFilter.ts:987-989` (`low_fatigue_context_unverifiable`). |
| V11 | Area 2 / HardFilter | **Residuo bug `specific_formats_only` verso `interval` & 3 varianti senza `laterality`** | `src/utils/metconHardFilter.ts:944-949` (`policy.format === 'interval' ||` ancora presente in `specific_formats_only`); `src/data/defaultVariants.ts`: `thruster_kettlebell`, `kettlebell_clean_jerk`, `sandbag_clean` prive di `laterality`; `bodyweight_only` con `6–7` funzionali e `0` cardio. |

---

## 8. Problemi soltanto ipotizzati o non verificabili

1. **Storia Git e integrità dei singoli commit passati (`NO_GIT`):** non essendo presente `.git` nel workspace, non è possibile ricostruire chiavi di commit, diff storici o l'ordine temporale exact di merge su `mrmontymc/diariopalestra`.
2. **Qualità percettiva reale in allenamento / uso live su browser mobile e PWA:** nessuna sessione interattiva utente su dispositivo mobile, né misure reali di tempo per ripetizione degli utenti su dati di produzione reali sono osservabili dal codice statico.
3. **Completezza semantica di dati storici reali negli export utente (`C.8.2-D`, `C.8.2-E`, `U.4-D.1`):** l'effettiva percentuale di `S2` (legacy senza snapshot) vs `S1-R` nei database `localStorage` reali degli utenti non è determinabile dal solo repository.
4. **Esito attuale delle restanti ~81 suite Vitest non-engine in questa esatta run:** in questa sessione è stato eseguito con esito verde (`18/18` file, `475/475` test) il perimetro core METCON Engine / CATALOG-1B + `lint_applet` (`tsc --noEmit`: 0 errori). Le restanti suite UI/non-METCON risultavano passate (`99/99` file in 2 shard / `1.509+` test) nei report recenti di `METCON-INPUT-VALIDATION-1` e `METCON-RESULTS-1-R1`, ma non sono state rieseguite integralmente in questa sessione read-only.
5. **Efficacia reale di eventuali nuove formule di stima durata (`for_time`/`amrap`):** qualsiasi tempo di completamento senza taratura empirica per utente resta una stima euristica con banda d'incertezza (come correttamente documentato nei principi in `metconTiming.ts` e nel documento di continuità).

---

## 9. Matrice comparativa delle priorità

| Area | Stato attuale | Gravità delle carenze | Impatto sul risultato (WOD generato) | Rischio tecnico | Dipendenze | Beneficio atteso | Verificabilità |
|---|---|---|---|---|---|---|---|
| **Area 3 — Prescrizione e scaling** | `weightKg` assente (`undefined`), `For Time` fisso a `0.5` e `3/4/5` giri, `userLevel` e `profileId` non scalano dosi, `EMOM all_movements` non divide volume, `INTERVAL` casuale | **Critica (Alta)** | **Massimo** — determina direttamente se un WOD è eseguibile, sicuro per un beginner, coerente col time cap e completo di carico | **Medio** (richiede regole chiare di scala e unità; nessun `%1RM`/`e1RM` arbitrario) | Basata su catalogo e profili già presenti; sblocca Area 5 | Trasforma subito il output da combinazione astratta a seduta realmente dosata per durata, livello e attrezzatura | **Alta** (test deterministici di monotonicità, range, cap e carichi) |
| **Area 5 — Coerenza temporale e protocolli** | `amrap`/`for_time` `not_evaluable`; `emom` cieco su non-`secondi`; `interval` escluso da UI e rigido su `desiredDurationSec`; `rounds_cap`/`tabata` non generati | **Alta** | **Alto** — evita WOD temporalmente impossibili e rende usabile `INTERVAL` | **Medio-Alto** (rischia esaurimento budget `64` se applicata prima di Area 3) | **Dipende da Area 3** (senza scaling dinamico di reps/rounds, i controlli temporali rigettano senza adattare) | Eliminazione WOD fisicamente impossibili e fruibilità reale di `INTERVAL` ed `EMOM` misti | **Alta** (invarianti di durata, bound conservativi, test budget) |
| **Area 1 — Qualità della composizione** | Pareto 5D solido ma ignora `intensity`, ordine esecuzione legacy (`cardio` sempre prima), frontiere Pareto ampie (40–70% tie) | **Media** | **Medio-Alto** — migliora flusso e aderenza allo stimolo, ma non cura dosi/tempi errati | **Medio** (tocca scorer/selettore già molto testati) | Più efficace dopo che Area 3 definisce dosi/densità per profilo e intensità | Riduzione pareggi in frontiera e sequenze più intelligenti senza sesta dimensione | **Alta** (test di sensibilità a `intensity`, alternanza pattern) |
| **Area 2 — Catalogo e copertura esercizi** | 101 varianti ben annotate (`full_gym` 35–59, `home_gym` 13–29); carenza mirata su `bodyweight_only` (6–7, 0 cardio) e unità `'secondi'` sui funzionali (`0` non-carry); 3 `laterality` mancanti; bug residuo `:946` | **Media (localizzata)** | **Medio** (alto solo su `bodyweight_only` e `interval` a tempo; basso su `full_gym`) | **Basso** (estensione dati + snapshot compatibility) | Da mirare dopo aver definito come Area 3/5 usano `'secondi'` e unità funzionali | Sblocca `interval` a tempo su `bodyweight`/`home_gym` e aumenta varietà a corpo libero | **Molto Alta** (test di copertura pool per preset e integrità catalogo) |
| **Area 4 — Context Analyzer e storico** | Analyzer mono-seduta molto rigoroso (`executed`/`planned`/`standalone`, `S1-R`), zero storico multi-giorno, `rpe`/`sensations` ignorati, `low_fatigue_context` bloccato, `D3` (>35') sospeso | **Media** (alta per evoluzione intelligente lungo periodo) | **Medio** (nullo in standalone; alto solo su programmazioni contestuali reali) | **Alto** (dipende da qualità dati storici `S1-R`/`S2`, `U.4-D.1`, `C.8.2-D`, `C.8.2-E`) | Dipende da `U.4-D.1`, `C.8.2-D`, `C.8.2-E`, approvazione `D3` e da **Area 3** per tradurre fatica in calo di volume/carico | Programmazione adattiva su storico reale multi-seduta | **Media** (richiede fixture storiche e verifica compatibilità legacy) |
| **Area 6 — Spiegabilità e verificabilità** | Diagnostica onesta su profilo/coerenza/fallback; scarta `CompositionScoreBreakdown` da `GeneratedMetcon`; `interval` timing `null` in UI | **Bassa-Media** | **Medio-Basso** (non cambia il WOD, migliora fiducia, debugging e trasparenza utente) | **Basso** | Dipende dai nuovi dati di Area 3, 5 e 1 per avere motivazioni ricche da esporre | Tracciabilità completa di punteggi, stime e prescrizioni | **Molto Alta** (contratti dati e test UI diagnostics) |

---

## 10. Priorità principale raccomandata

**Unica priorità principale raccomandata:** **Area 3 — Motore di prescrizione, scaling multi-fattore e calibrazione carico/volume**.

**Perimetro concettuale della prossima fase (da dettagliare e approvare prima di implementare):**
1. **Scaling multi-fattore esplicito delle prescrizioni continue ed EMOM/INTERVAL** in funzione deterministica di:
   - `userLevel` (`beginner` / `intermediate` / `advanced`);
   - `intensity` (`controlled` / `challenging` / `peak`);
   - `profileId` (coerenza con carattere stimolo e densità);
   - durata/finestra disponibile (`durationMin` / `timeCapSec` / `intervalSec`) e numero effettivo di stazioni (in particolare `For Time` targetRounds × volume per giro ed `EMOM all_movements` diviso sul numero di movimenti).
2. **Modello esplicito e non-arbitrario di prescrizione carico (`weightKg` / indicazione operativa per `loadMode: 'required'` e `'optional'`):** senza inventare formule `%1RM`/`e1RM` non presenti, definire con decisione di prodotto un contratto esplicito (es. fasce di carico nominali conservative per attrezzo/livello/pattern dichiarate come riferimento operativo modificabile dall'utente, oppure suggerimento esplicito basato su inventario/storico esplicito se disponibile, mai spacciato per `%1RM`).
3. **Calibrazione delle stazioni `INTERVAL` su `(intensity, userLevel, profile, desiredDurationSec)`** al posto del sorteggio uniforme PRNG isolato, integrando in forma trasparente unità basate su durata vs prescrizione.

---

## 11. Motivazione tecnica e di prodotto

1. **Perché Area 3 viene prima di Area 2 (Catalogo):**
   Su `full_gym` il motore dispone già di `35–59` esercizi ammissibili e su `home_gym_essential` di `13–29`. Anche triplicando il catalogo oggi, ogni nuovo esercizio con `loadMode: 'required'` continuerebbe a uscire con `weightKg: undefined`, un `For Time` da 6 minuti continuerebbe a produrre 5 giri impossibili mentre uno da 30 minuti resterebbe sotto-dosato, e un principiante continuerebbe a ricevere gli stessi volumi di un atleta avanzato (`46` reps/minuto in `EMOM`). Estendere il catalogo prima di correggere le regole di dosaggio moltiplicherebbe output mal calibrati e richiederebbe poi di riannotare o ripensare le prescrizioni del nuovo catalogo.
2. **Perché Area 3 viene prima di Area 5 (Coerenza temporale):**
   `Area 5` non può certificare o imporre vincoli temporali su `for_time`, `amrap` o `emom` non-`secondi` finché il livello di prescrizione (`Area 3`) è rigido (`0.5` fisso su `for_time`, `3/4/5` giri fissi, nessuna riduzione su `emom all_movements`, nessuna adattabilità `workSec` su `interval`): imporre un validatore temporale più severo sopra dosi non adattive porterebbe semplicemente a esaurire i `64` tentativi del `globalValidationBudget` rifiutando tuple altrimenti buone. Con `Area 3`, la composizione si **adatta in partenza** alla finestra disponibile; poi `Area 5` la verifica e stima la durata con banda di incertezza.
3. **Perché Area 3 viene prima di Area 1 (Composizione) e Area 4 (Context/Storico):**
   `scoreComposition` e il `Context Analyzer` sono già architetturalmente avanzati (Pareto 5D, Snapshot-First S1-R, separazione planned/executed). Tuttavia, ottimizzare di pochi punti la scelta della tupla (`Area 1`) o leggere 7 giorni di storico (`Area 4`) produce un beneficio limitato finché il motore non sa tradurre intensità, fatica o livello utente in meno ripetizioni, meno giri o carichi più leggeri (`Area 3`). Inoltre, `Area 4` ha dipendenze aperte di integrità dati (`U.4-D.1`, `C.8.2-D`, `C.8.2-E`) e approvazioni di prodotto (`D3` >35 min).
4. **Impatto diretto di prodotto:** per l'utente finale di IronTrack, ottenere un WOD con carichi chiari (dove richiesti), un numero di giri/ripetizioni realistico rispetto al tempo scelto (`6'` vs `30'`) e proporzionato al proprio livello (`Principiante` vs `Avanzato`) è il salto più percepibile tra "generatore casuale con filtri" e "motore di programmazione del condizionamento".

---

## 12. Possibili fasi successive, ordinate per dipendenza

1. **Fase A (Priorità 1) — `METCON-PRESCRIPTION-SCALING` (Area 3 + fix mirato `metconHardFilter.ts:946` e 3 `laterality`):**
   - Contratto di scaling deterministico su `(format, durationMin/timeCapSec, intensity, userLevel, profileId, stationsCount)` + decisione prodotto su carico guidato (`loadMode: 'required'`/`'optional'`, senza `%1RM`/`e1RM`) + calibrazione prescrizioni `INTERVAL`.
2. **Fase B (Priorità 2) — `METCON-TIMING-AND-INTERVAL-UX` (Area 5 + completamento mirato Area 2 su `'secondi'`):**
   - Stima conservativa con banda di incertezza per `for_time`/`amrap` e controlli di densità per `emom` non-`secondi`; gestione `emom` multi-stazione su durate non multiple (es. 10' con 3 stazioni) o supporto `rounds_cap`/`tabata`; aggiunta unità `'secondi'` alle varianti funzionali/bodyweight idonee in catalogo; esposizione guidata del formato `INTERVAL` in `MetconGeneratePanel` / `MetconWorkspaceModal` (senza modificare `intervalEngine.ts` né inventare W:R universali non approvati).
3. **Fase C (Priorità 3) — `METCON-COMPOSITION-TUNING` (Area 1):**
   - Utilizzo reale di `intensity` dentro `scoreComposition`; ordinamento intelligente delle stazioni nei formati continui/EMOM (evitando cardio-sempre-in-testa e collisioni di pattern adiacenti); riduzione dei pareggi nella frontiera Pareto mantenendo strettamente `5` dimensioni e `totalScore: null`.
4. **Fase D (Priorità 4, condizionata a integrità dati) — `METCON-CONTEXT-HISTORY` (Area 4):**
   - Solo dopo chiusura verificata di `U.4-D.1`, `C.8.2-D`, `C.8.2-E` e approvazione di `D3`: passaggio controllato di una finestra storica multi-seduta al `Context Analyzer`, utilizzo reale di `rpe`/`sensations`/`weightKg` storici se affidabili, risoluzione modello di `low_fatigue_context` e sblocco progressivo oltre 35 min.
5. **Fase E (Priorità 5 / trasversale) — `METCON-EXPLAINABILITY-AND-CATALOG-BREADTH` (Area 6 + ampliamento catalogo `bodyweight_only`/funzionale):**
   - Esposizione controllata su `GeneratedMetcon` di breakdown 5D sintetico, banda durata stimata, spiegazione delle dosi/carichi e diagnostica UI per `interval`; arricchimento controllato di varianti `bodyweight_only` (es. cardio senza attrezzi / core dinamico) verificando snapshot e test.

---

## 13. File che potrebbero essere coinvolti in una futura fase

*(Elenco informativo derivato dall'audit; **nessun file applicativo è stato modificato**).*

- **Per Area 3 (Fase A — candidata principale):**
  - `src/utils/metconCandidateAdapter.ts` (`scalePrescriptionForDuration`, default `weightKg`)
  - `src/utils/metconGenerator.ts` (`buildMovementFromCandidate`, `targetRounds` For Time, `emom` `all_movements`, assemblaggio e diagnostica)
  - `src/utils/metconIntervalComposer.ts` (`selectDeterministicPrescriptionValue`, calibrazione per `desiredDurationSec` / intensità / livello)
  - `src/utils/metconProfiles.ts` / `src/types/metconEngine.ts` / `src/types/metconDomain.ts` (parametri regola di dosaggio espliciti e versionati)
  - `src/utils/metconHardFilter.ts` (fix puntuale riga `946` su `specific_formats_only`)
  - `src/data/defaultVariants.ts` (eventuale allineamento `laterality` sulle 3 varianti mancanti, se incluso nel perimetro minimo)
- **Per fasi successive (Area 5, 1, 2, 4, 6):**
  - `src/utils/metconTiming.ts`, `src/utils/metconDurationPolicy.ts`
  - `src/utils/metconCompositionScorer.ts`, `src/utils/metconCompositionSelector.ts`
  - `src/utils/metconContextAnalyzer.ts`, `src/utils/metconContextBridge.ts`
  - `src/utils/metconUiOptions.ts`, `src/components/MetconDiagnosticsDetailsPanel.tsx`, `src/components/MetconWorkspaceModal.tsx`, `src/components/metconWorkspace/MetconGeneratePanel.tsx`

---

## 14. Invarianti da preservare

Qualsiasi evoluzione successiva dovrà preservare rigorosamente:
1. **Determinismo e riproducibilità:** a parità di `(options, seed, METCON_GENERATOR_RULES_VERSION, catalogFingerprint)`, output identico byte-per-byte; nessuna lettura di `Date.now()` / `Math.random()` nel core.
2. **Isolamento del dominio:** zero dipendenze da React, DOM o `localStorage` nei moduli `src/utils/metcon*` del motore e dell'analyzer.
3. **Hard-before-scoring e nessuna compensazione soft:** nessuna composizione non valida entra in `scoreComposition`; nessun punteggio alto può aggirare inventario, ambiente, `userLevel`, formati ammessi o `laterality` parity.
4. **Pareto 5D puro (`totalScore: null`):** nessuna reintroduzione di punteggi scalari opachi né aggiunta arbitraria di una sesta dimensione Pareto senza decisione dedicata.
5. **Snapshot-First S1-R & compatibilità legacy/Backup V2:** `formulaVersion: 1` compatibile via Strategia S-A, nessuna reinterpretazione retroattiva di record `S2`, nessuna mutazione di dati eseguiti/salvati da parte del generatore.
6. **Separazione pianificato/eseguito e `null` vs `0`:** il contesto pianificato non deve essere trattato come eseguito; dati mancanti non diventano zeri o stime spacciate per misure.
7. **Integrità di `intervalEngine.ts` e Lifecycle Fase 1/2/3:** mantenere intatti i guardrail esecutivi (`metconExecutionGuards.ts`), il reset atomico (`metconContextLifecycle.ts`) e la validazione numerica stretta editor (`metconInputValidation.ts`).
8. **Distinzione contrattuale dei formati temporali:** mantenere rigorosamente distinti finestra continua (`amrap`), cap opzionale (`for_time`), durata totale (`emom`), durata prescritta (`interval`) e durata stimata futura (`estimatedDuration`).

---

## 15. Test e criteri di accettazione suggeriti

Per la fase prioritaria raccomandata (Area 3) e le successive verifiche di qualità:
1. **Test comportamentali di monotonicità e aderenza temporale (Area 3):**
   - A parità di seed/pool, `beginner` <= `intermediate` <= `advanced` per volume/complessità di prescrizione su tutti i formati (`amrap`, `for_time`, `emom`, `interval`).
   - `For Time`: variazione coerente di `(targetRounds × volume per stazione)` tra `durationMin: 6` e `durationMin: 30` (eliminazione dell'anomalia 6' con più lavoro di 30').
   - `EMOM all_movements`: il volume combinato di `N` stazioni (2..6) in un singolo intervallo decresce proporzionalmente al numero di movimenti senza produrre carichi insostenibili (`46 reps/min` per `beginner`).
   - `loadMode: 'required'`: ogni movimento con carico obbligatorio emette una prescrizione esplicita coerente col contratto approvato (zero `weightKg: undefined` non motivati), mantenendo la parità/coerenza di unità (`kg` vs `kg_lato`).
   - `INTERVAL`: la prescrizione delle stazioni varia deterministicamente con `intensity`/`userLevel` e non fallisce silenziosamente per mismatch evitabili su `desiredDurationSec`.
2. **Test di invariante e regressione:**
   - Riconferma del determinism suite (`metconGeneratorDeterminism.test.ts`), Pareto 5D (`totalScore === null`), budget globale `64`, `CATALOG-1B` Snapshot S1-R e Backup V2 roundtrip, `metconLateralityParity.test.ts`, oltre a `tsc --noEmit` e `vite build`.
3. **Soglie benchmark su scenari reali:**
   - Eseguire una batteria fissa di almeno 12 scenari (`bodyweight_only`, `home_gym_essential`, `full_gym` × `beginner`/`advanced` × `amrap`/`for_time`/`emom`/`interval`) verificando zero `weightKg` mancanti su `required`, nessuna inversione temporale 6' > 30' e percentuale di successo generazione >= soglia definita.

---

## 16. Limitazioni dell'audit

- **Modalità strict read-only:** nessun file applicativo, test, catalogo, schema o documento esistente è stato modificato; l'unico file creato è questo report.
- **Assenza repository Git (`NO_GIT`):** non è stato possibile verificare hash di commit, author/date reali dei merge o diff incrementali rispetto al remote `mrmontymc/diariopalestra`.
- **Verifiche runtime parziali:** le 18 suite Vitest core (`475/475` test) e `tsc --noEmit` sono state eseguite direttamente su disco; l'intera suite completa da ~99 file (~1.500+ test) e i flussi UI interattivi in browser/PWA offline non sono stati rieseguiti end-to-end in questa sessione.
- **Perimetro dei dati reali:** le valutazioni sui dati storici degli utenti (`S1-R` vs `S2`, frequenza d'uso dei preset inventario) si basano esclusivamente sulla struttura di codice, tipi e test presenti nel repository.

---

**METCON-NEXT-PRIORITY-0 — COMPLETED**

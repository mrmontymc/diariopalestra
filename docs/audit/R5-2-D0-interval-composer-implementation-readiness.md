# M.4.3.4-R5.2-D0 — INTERVAL Composer: Implementation Readiness & Algorithm Contract

- **Fase:** `M.4.3.4-R5.2-D0`
- **Modalità:** `STRICT READ-ONLY — ANALISI TECNICA E FORMALIZZAZIONE`
- **Workspace:** `/app/applet` (repository `diariopalestra` / IronTrack)
- **Data:** 27 dicembre 2026
- **Fase precedente verificata:** `M.4.3.4-R5.1.1` (`ACCEPTED`, report `docs/audit/R5-1-1-final-full-suite-verification-report.md`)
- **Fase successiva obiettivo (non avviata):** `M.4.3.4-R5.2 — INTERVAL Composer & Pipeline Integration`
- **Modulo target previsto per R5.2 (non creato):** `src/utils/metconIntervalComposer.ts`
- **Verdetto:** **`B — R5.2-D0 COMPLETED — OPEN DESIGN DECISIONS`**

---

## 1. Baseline e Preflight

| Verifica | Comando / Ispezione | Stato verificato |
|---|---|---|
| Workspace | `/app/applet` | Verificato |
| Presenza `.git` | `test -d .git` | **`NO_GIT`** (nessuna operazione Git eseguita) |
| Modulo `src/utils/metconIntervalComposer.ts` | `test -f src/utils/metconIntervalComposer.ts` | **`NO_COMPOSER`** (assente, non creato) |
| Configurazione ESLint | `ls -1 eslint.config.* .eslintrc*` | **`NO_ESLINT_CONFIG`** (assente) |
| File di test `src/tests/*.test.*` | `ls -1 src/tests/*.test.* \| wc -l` | **`82`** |
| `METCON_GENERATOR_ENGINE_ID` | `src/utils/metconGenerator.ts:100` | `'irontrack_metcon_generator'` |
| `METCON_GENERATOR_RULES_VERSION` | `src/utils/metconGenerator.ts:101` | `'2.3.0'` |
| `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS` | `src/utils/metconGenerator.ts:102` | `64` |
| `BACKUP_SCHEMA_VERSION` | `src/utils/backupService.ts:82` | `2` |
| `LEGACY_V1_BACKUP_SCHEMA_VERSION` | `src/utils/backupService.ts:83` | `1` |
| Decisioni approvate bloccate | `OD-R5-01=C`, `OD-R5-02=B`, `OD-R5-03=C`, `OD-R5-04=B`, `OD-R5-05=B`, `OD-R5-06=B` | Preservate integralmente, nessuna riaperta |

**Baseline di verifica ereditata da R5.1.1** (`DICHIARATO` / report `R5-1-1`):
- `npx vitest run`: exit `0` — 82/82 file, 1.162/1.162 test superati, 0 falliti, 0 skippati (`259.45s`).
- `npx tsc --noEmit`: exit `0`.
- `npm run build`: exit `0` (Vite v8.3.6, PWA v2.0.0, 20 voci precache).
- In R5.2-D0 non è stata eseguita alcuna build né modifica di codice/test/configurazioni.

---

## 2. Architettura Effettiva dei Moduli

| Layer | Modulo | Ruolo verificato | Supporto `interval` attuale |
|---|---|---|---|
| **Types (Domain)** | `src/types/metconDomain.ts` | Contratti R4: `MetconIntervalSequenceSpec`, `MetconStation`, `MetconIntervalExecutionState`, `MetconIntervalStationResult`, `MetconIntervalDurationSummary`, `MetconTimingContract`, `MetconProtocolKind` | **Completo** |
| **Types (Workout)** | `src/types/workout.ts` | `LegacyMetconProtocolType` (`:349–355`, 6 valori), `MetconProtocolType` (`:360`, include `'interval'`), `MetconConfig` (`:362–375`), `MetconResultLog` (`:454–475`), `MetconMovementItem` (`:328–341`, con `durationSec?: number` `:338`) | **Completo** su `Config`/`ResultLog`; `LegacyMetconProtocolType` esclude `'interval'` |
| **Types (Engine)** | `src/types/metconEngine.ts` | `MetconEngineFormat = LegacyMetconProtocolType` (`:47`), `MetconEngineSupportedProfileFormat` (`:49–54`), `MetconTemporalFeasibilityReport` (`:590–592`), `MetconProtocolProfileCoherenceReport` (`:602–614`) | **Assente** (`interval` non presente nei tipi engine) |
| **Catalogo** | `src/data/defaultVariants.ts` + `src/utils/metconCatalog.ts` | 101 varianti; `isVariantMetconAutoEligible` (`metconCatalog.ts:736–756`, `format?: LegacyMetconProtocolType`) | **Assente** (`allowedFormats` usa solo i 6 valori legacy; 0 metadati di rest/work) |
| **Hard Policy** | `src/utils/metconHardFilter.ts` | `resolveHardFilterInventory` (`:379–475`), `resolveHardFilterPolicyFromConstraints` (`:682–855`), `evaluateMetadataAgainstHardPolicy` (`:883–965`) | **Assente** (`format?: LegacyMetconProtocolType` a `:73, :598, :613`) |
| **Adapter** | `src/utils/metconCandidateAdapter.ts` | `adaptMetconCandidatePools` (`:553–654`), `scalePrescriptionForDuration` (`:197–306`), `computeMetconReferenceCatalogFingerprint` (`:489–514`) | **Assente** (`format?: LegacyMetconProtocolType` a `:53, :200`) |
| **Contratti R4** | `src/utils/metconDomainContracts.ts` | `validateIntervalSequence` (`:357–523`), `resolveEffectiveIncludeFinalRest` (`:222–235`), `validateTimingContract` (`:529+`), `PROTOCOL_DEFAULT_TIMER_STRATEGY` (`:71–84`, `interval: 'structured_intervals'`) | **Completo** |
| **Runtime R4** | `src/utils/intervalEngine.ts` | `buildIntervalExecutionPlan` (`:115–387`), `createInitialIntervalExecutionState` (`:476–482`), `resetIntervalState` (`:484–490`), `advanceIntervalStateByTimeWithElapsed` (`:502–616`), `confirmPrescriptionStation` (`:682–717`), `skipCurrentIntervalStep` (`:723–760`), `countCompletedIntervalStations` (`:779–816`), `computeIntervalTimerOutcome` (`:818–827`) | **Completo** |
| **Duration Policy (R5.1)** | `src/utils/metconDurationPolicy.ts` | `resolveDefaultRandomDurationMin` (`:203–207`), `parseCustomDurationMinutesInput` (`:217–242`), `buildProtocolTimingContract` (`interval` branch `:539–596` con mapping rigoroso `null → undefined` a `:553–556`) | **Completo** sul contratto temporale; UI filter (`:244`) copre solo `amrap \| for_time \| emom \| random` |
| **Timing & Coerenza** | `src/utils/metconTiming.ts` | `evaluateWorkRestCharacterFormatCoherence` (`:1230–1291`), `evaluateProtocolProfileCoherence` (`:1293–1353`, `format: 'amrap' \| 'for_time' \| 'emom'`) | **Assente** (nessun ramo `interval`) |
| **Profili** | `src/utils/metconProfiles.ts` | `CONDITIONING_PROFILE_REGISTRY` (`:141–276`), 5 profili dichiarativi (`aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, `low_impact_aerobic`) | **Assente** (`preferredFormats` usa solo `MetconEngineSupportedProfileFormat`) |
| **Scoring / Selezione** | `src/utils/metconCompositionScorer.ts` + `metconCompositionSelector.ts` | 5 dimensioni Pareto (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`), `totalScore: null` (`:53`) | **Indipendente dal formato** (opera su `CandidateTuple`) |
| **Snapshot-First** | `src/utils/metconSemanticSnapshot.ts` | `buildMetconMovementSemanticSnapshot` (`:107–190`), `ALLOWED_RESOLVED_SNAPSHOT_KEYS` (`:192–214`), `validateMetconMovementSemanticSnapshot` (`:223–405`), `classifyMetconMovementSemanticSnapshot` (`:419–453`) | **Completo** (agn. rispetto a `interval`; `allowedFormats` resta legacy `formulaVersion: 1`) |
| **Validation** | `src/utils/metconValidation.ts` | `validateMovementItem` (`:47–151`), `validateGeneratedMetcon` (`:159–443`) | **Assente** (`:173–179` rifiuta qualsiasi `type !== 'amrap' && type !== 'for_time' && type !== 'emom'`) |
| **Generatore** | `src/utils/metconGenerator.ts` | Orchestratore pipeline, `SUPPORTED_GENERATOR_FORMATS` (`:200–204`), `createMetconValidationCache` (`:691–740`), `toMetconResultLog` (`:2771–2807`), `toMetconConfig` (`:2812–2846`) | **Assente** |
| **Persistenza / Backup** | `src/utils/backupService.ts` | Schema V2 (`:82`), validazione `intervalSequence`/`intervalState`/`completionRecord` (`:1253–1292, :1367–1378, :1731–1761`), rifiuto campi `interval` in V1 (`:2449–2470`) | **Completo** |
| **UI / Context / PDF** | `WorkoutContext.tsx`, `MetconSection.tsx`, `RoutineEditorModal.tsx`, `MetconCustomizerModal.tsx`, `WorkoutHistoryView.tsx`, `pdfExport.ts` | Runtime, salvataggio routine, storico e metriche stazioni `interval` già cablati; `MetconCustomizerModal` blocca la modifica strutturale di `interval` (`:1656–1874`) | **Runtime completo**; **editor generazione non espone `interval`** |

---

## 3. Contratti R4 Verificati

Le regole vincolanti di `validateIntervalSequence(seq, { requireStationIds, requireStrictMovementPrescriptions })` (`src/utils/metconDomainContracts.ts:357–523`) sono:

1. **Modalità di ripetizione (`repeatMode`, D1):**
   - `'full_sequence'` (round sulla sequenza ordinata di stazioni) oppure `'per_station'` (tutte le ripetizioni consecutive di una stazione prima della successiva, senza pause interne implicite).
   - `station.rounds` (intero `>= 1`) è consentito **esclusivamente** con `repeatMode === 'per_station'` (`:419–427`); in `'full_sequence'` genera errore esplicito.
2. **Matrice dei recuperi (`restMode`, D2):**
   - Ammessi: `'none' | 'after_each_station' | 'after_sequence' | 'between_rounds'`.
   - **`'per_station' + 'between_rounds'` è rifiutata** (`:378–382`).
   - `'after_sequence'` richiede `restAfterSequenceSec > 0` (`:494–496`).
   - `'between_rounds'` richiede `restBetweenRoundsSec > 0` (`:497–499`).
   - `'after_each_station'` richiede almeno una stazione con `restAfterSec > 0` (`:500–507`).
   - Ogni campo di recupero `> 0` non coerente con il `restMode` attivo genera errore (`:463–492`).
3. **Recupero finale (`includeFinalRest`, D3):**
   - `'none'`: sempre `false`; `true` rifiutato (`:226–227, :511–514`).
   - `'between_rounds'`: sempre `false`; `true` rifiutato (`:232–233, :515–519`).
   - `'after_each_station'`: default `false`, `true` ammesso (`:228–229`).
   - `'after_sequence'`: default `true`, `false` ammesso (`:230–231`).
4. **Identità e ordinamento stazioni:**
   - `stations.length >= 1` (`:387–390`).
   - `station.order`: intero `>= 0`, univoco (`:410–416`).
   - `station.id`: con `requireStationIds: true`, stringa non vuota e univoca (`:398–408`).
   - `station.movements`: array non vuoto (`:429–431`).
5. **Trigger di completamento (`completionTrigger`):**
   - `'duration'`: richiede `workSec` finito `> 0` (`:433–436`). Con `prescriptionUnit === 'secondi'`, `durationSec` deve essere finito `> 0` e coerente con `repsOrDist` entro `1e-6` (`:334–347`). Inoltre `metconDurationPolicy.ts:561–580` verifica che nessun movimento né la somma dei movimenti temporizzati di una stazione superi `station.workSec`.
   - `'prescription'`: **vieta** `workSec` sulla stazione (`:437–442`), **vieta** `prescriptionUnit === 'secondi'` (`:329–333`) e **vieta** `durationSec` quando `prescriptionUnit === undefined` (`:262–269`).
6. **Piano esecutivo (`buildIntervalExecutionPlan`, `src/utils/intervalEngine.ts:115–387`):**
   - Chiama internamente `validateIntervalSequence(seq, { requireStationIds: true })` (`:118`).
   - Ordina le stazioni per `order` crescente (`:127`).
   - Calcola `durationSummary` senza inventare velocità per stazioni a prescrizione (`:349–376`):
     - `timedStationsCount === 0` → `durationEvaluability = 'not_evaluable'`, `prescribedDurationSec = null`.
     - `prescriptionStationsCount === 0` → `durationEvaluability = 'evaluable'`, `prescribedDurationSec = totalTimedWorkSec + totalPrescribedRestSec`.
     - Entrambi `> 0` → `durationEvaluability = 'partially_evaluable'`, `prescribedDurationSec = null`, `deterministicKnownDurationSec = totalTimedWorkSec + totalPrescribedRestSec`.
   - **Nota verificata su `durationSummary.estimatedDurationSec`:** in `intervalEngine.ts:374` è valorizzato a `prescribedDurationSec` (non `null` quando `evaluable`), mentre `metconDurationPolicy.ts:557` imposta rigorosamente `effectiveEstimatedDurationSec = null` su `MetconTimingContract` e mappa `summary.prescribedDurationSec === null ? undefined : summary.prescribedDurationSec` (`:553–556`). Il composer **deve** utilizzare la mappatura di `metconDurationPolicy.ts` per `MetconTimingContract` e non modificare `intervalEngine.ts`.

---

## 4. Ricostruzione della Pipeline Esistente

Flusso reale verificato in `src/utils/metconGenerator.ts`:

```text
generateRandomMetcon(options)
  ├─ 1. Normalizzazione richiesta, seed, profile, inventory guard fail-closed (:2385–2446)
  ├─ 2. PRNG locale Mulberry32 su seed normalizzato (:2449)
  ├─ 3. durationMin = options.durationMin ?? resolveDefaultRandomDurationMin(prng) (:2452–2455)
  ├─ 4. nominalCount = options.functionalCount ?? (prng() > 0.45 ? 3 : 2) (:2458–2459)
  ├─ 5. formatSelection = explicit [preferredType] | selectCandidateFormatOrder({ profile, prng }) (:2462–2470)
  ├─ 6. Budget globale 64 + cache locale createMetconValidationCache (:2481–2500)
  └─ 7. Loop su candidateFormats (:2502–2538)
       └─ runControlledFallbackForFormat (:1710–1915)
            ├─ L0: nominale (targetCount, allowConditional base)
            ├─ L1: level_1_count_reduction (3 → 2 solo se options.functionalCount === undefined)
            ├─ L2: level_2_conditional_admission (solo se options.allowConditional === undefined)
            └─ tryExecuteSinglePipelineSpec (:1055–1390+)
                 ├─ buildMetconConstraints
                 ├─ filterMetconCandidatesWithDiagnostics (Hard Filter)
                 ├─ adaptMetconCandidatePools
                 ├─ prefilterBuildableCandidates (buildMovementFromCandidate)
                 ├─ generateCandidateSpaceWithDiagnostics (space generator bounded)
                 ├─ buildValidationWindow (ordine canonico/interleaved)
                 ├─ assembleAndValidateCandidate (:1917–2180+)
                 │    ├─ build candidate GeneratedMetcon
                 │    ├─ temporalFeasibility
                 │    └─ validationCache.validate(candidate, validationContext) [consuma budget 64 solo su cache miss]
                 ├─ metconScorer.scoreComposition (5 dimensioni Pareto, totalScore: null)
                 └─ selectScoredComposition (frontiera di Pareto + tie-break deterministico)
  ├─ 8. evaluateProtocolProfileCoherence + reason di trasparenza (:2545–2598)
  └─ 9. Return GeneratedMetcon
```

**Punti di accoppiamento attuali che bloccano `interval`:**
- `SUPPORTED_GENERATOR_FORMATS` contiene solo `['amrap', 'for_time', 'emom']` (`:200–204`).
- `buildInvalidOptionsResult` e il guard inventario fanno fallback a `'amrap'` (`:350–352, :2397–2401`).
- `createMetconValidationCache` / `buildCanonicalMetconValidationKey` (`:646–666`) non includono `intervalSequence` nella chiave canonica.
- `validateGeneratedMetcon` (`src/utils/metconValidation.ts:173–179`) rifiuta `'interval'`.
- `prefilterBuildableCandidates` (`:941–973`) e `buildMovementFromCandidate` (`:282–338`) scelgono un'unica unità per variante; per `interval` la scelta tra `secondi` e `ripetizioni`/`metri`/`calorie` determina direttamente `completionTrigger`.
- `toMetconResultLog` (`:2771–2807`) e `toMetconConfig` (`:2812–2846`) non propagano `intervalSequence`.

---

## 5. Analisi dei Dati Reali del Catalogo (`src/data/defaultVariants.ts`)

Verifica programmatica eseguita via `npx tsx` su `INITIAL_EXERCISE_VARIANTS` (read-only):

| Metrica | Valore verificato | Implicazione per INTERVAL |
|---|---|---|
| Totale varianti | **`101`** | Tutte presenti in `defaultVariants.ts` |
| `eligibility === 'eligible'` | **`57`** | Pool base nominale (L0/L1) |
| `eligibility === 'conditional'` | **`16`** | Ammissibili solo con opt-in o L2; **11** restano bloccate da `heavy_barbell_cycling` / `low_fatigue_context` |
| `eligibility === 'not_eligible'` | **`28`** | Sempre escluse (tutte hanno `loadMode` mancante) |
| `loadMode`: `none` / `optional` / `required` / `missing` | **`28` / `5` / `40` / `28`** | `bodyweightOnly` continua a basarsi esclusivamente su `loadMode === 'none'` |
| Prescrizioni con `unit: 'secondi'` (totale) | **`15`** | **14 `eligible`** + **1 `conditional`** (`plank_isometrico`) |
| — di cui `eligible` cardio con `secondi` | **`10`** | `vogatore_metcon` (30–180s), `air_bike` (20–120s), `skierg` (20–120s), `tapis_roulant` (30–180s), `curved_treadmill` (20–120s), `shuttle_run_metcon` (20–90s), `jump_rope_du` (20–60s), `air_runner` (20–120s), `tapis_salita_camminata` (30–180s), `corsa_libera` (45–360s) |
| — di cui `eligible` funzionali con `secondi` | **`4`** | `dball_carry`, `farmer_walk`, `farmer_walk_suitcase`, `farmer_walk_rack` (tutte 20–60s) |
| — di cui `conditional` con `secondi` | **`1`** | `plank_isometrico` (20–60s, con `specific_formats_only: ['tabata', 'emom']`) |
| Varianti `eligible` **PRIVE** di `unit: 'secondi'` | **`43 / 57` (`75,4%`)** | Possono generare **solo** stazioni `completionTrigger: 'prescription'` senza inventare durate |
| Metadati recupero/lavoro (`restSec`, `workSec`, `restAfterSec`, `recoverySec`, ecc.) | **`0`** | Nessun dato di recupero nel catalogo |
| Frequenze `allowedFormats` | `emom`: `30`, `rounds_cap`: `29`, `for_time`: `26`, `amrap`: `26`, `tabata`: `2`, **`interval`: `0`** | `allowedFormats` è `LegacyMetconProtocolType[]`; **0** varianti dichiarano `'interval'` |
| Varianti con `allowedFormats` valorizzato | `eligible`: **`14`**, `conditional`: **`16`** | Sarebbero **tutte escluse** da `metconHardFilter.ts:928–934` se si passasse `format: 'interval'` senza regola esplicita |
| `conditional` con `specific_formats_only` | **`4`** | `goblet_squat_pausa` (`emom`, `rounds_cap`), `plank_isometrico` (`tabata`, `emom`), `floor_press_manubri` (`emom`, `amrap`, `rounds_cap`), `air_squat_fermo` (`emom`, `tabata`, `rounds_cap`) |

**Nota critica sui dati reali:** in `defaultVariants.ts` non esiste alcuna sorgente per i recuperi (`restAfterSec`, `restAfterSequenceSec`, `restBetweenRoundsSec`). L'unico match lessicale della regex `/rest|work|recovery|interval/i` sulle chiavi di `metconMetadata` è la chiave non correlata `eligibilityRestrictions`.

---

## 6. Algoritmo Proposto di Composizione (`src/utils/metconIntervalComposer.ts`)

> Nota: algoritmo **PROPOSTO** per R5.2, subordinato alla chiusura delle decisioni aperte della Sezione 13. Non introduce preset obbligatori, conteggi fissi universali, rapporti W:R fissi né coefficienti fisiologici (`OD-R5-03 = C`).

### 6.1 Principi architetturali
- Funzione pura, deterministica, zero dipendenze da React, DOM, storage, timer o `Math.random()`.
- Riutilizzo diretto di `validateIntervalSequence()` (`metconDomainContracts.ts`) e `buildIntervalExecutionPlan()` (`intervalEngine.ts`) senza duplicare la matematica dei passi o dei recuperi.
- Nessuna modifica alla frontiera di Pareto a 5 dimensioni (`OD-R5-04 = B`): l'ordinamento delle stazioni vive separatamente dentro il composer.

### 6.2 Trasformazione `CandidateTuple → MetconIntervalSequenceSpec`
1. **Validazione input composer:** verificare `tuple.functionals.length >= 1` (e assenza di duplicati `variantId`), `seed` non vuoto, e validità di eventuali parametri opzionali espliciti (`repeatMode`, `restMode`, `rounds`, `stationRounds`, `restAfterSec`, `restAfterSequenceSec`, `restBetweenRoundsSec`, `includeFinalRest`, `targetDurationSec`).
2. **Numero e organizzazione stazioni (senza preset obbligatori):**
   - Ogni movimento della `CandidateTuple` produce **1 stazione distinta** (nessuna stazione sintetica e nessuna duplicazione/omissione):
     - tupla senza cardio con `N` funzionali → `N` stazioni (`N = 2` o `3` dalla pipeline corrente);
     - tupla con cardio + `N` funzionali → `N + 1` stazioni (`3` o `4`).
   - **Ordinamento deterministico separato (non Pareto):**
     - Generare le permutazioni delle stazioni (per `N+1 <= 4` sono al massimo `4! = 24` permutazioni).
     - Valutare ogni permutazione secondo il criterio strutturale ordinato:
       1. minimizzare adiacenze consecutive con lo stesso `primaryPattern` (includendo eventualmente il wrap-around ultimo→primo in `full_sequence`);
       2. in caso di parità, privilegiare `cardio` come stazione `order: 0` (se presente e se coerente con l'alternanza);
       3. in caso di ulteriore parità, ordinamento lessicografico ASCII dei `variantId`.
     - Se tutti i movimenti condividono lo stesso pattern (alternanza impossibile), **non** fallire: restituire l'ordinamento canonico deterministico (`TC-CMP-03b`).
   - **ID e ordine canonici:** `order: 0, 1, ..., K-1`; `id` stabile e univoco derivato da posizione e `variantId` (es. `station_${order}_${variantId}` — zero UUID casuali).
3. **Scelta di `completionTrigger`:**
   - **Regola basata strettamente sui dati del movimento:**
     - Se il movimento selezionato ha `prescriptionUnit === 'secondi'` e `durationSec` finito `> 0` → `completionTrigger: 'duration'`, `workSec = movement.durationSec`.
     - Se il movimento ha `prescriptionUnit` in `{'ripetizioni', 'metri', 'calorie'}` → `completionTrigger: 'prescription'`, `workSec` **omesso** (`undefined`), `durationSec` **omesso**.
   - È vietato convertire ripetizioni/metri/calorie in secondi o inventare `workSec` per stazioni a prescrizione (`TC-CON-06`, `TC-DUR-09`).
   - Rimane **aperta** (`DD-R5.2-04`) la regola di priorità dell'unità quando una stessa variante offre sia `secondi` sia altre unità (es. `air_bike`, `vogatore_metcon`, `farmer_walk`).
4. **Origine di `workSec`, `rest*`, `rounds`, `repeatMode`, `includeFinalRest`:**
   - `workSec`: solo da prescrizione `secondi` esplicita del catalogo (o override esplicito dell'utente, se approvato in `DD-R5.2-03`).
   - `restMode`, `restAfterSec`, `restAfterSequenceSec`, `restBetweenRoundsSec`, `includeFinalRest`: **nessun valore inventato**. Senza input esplicito (o senza arricchimento catalogo approvato in `DD-R5.2-01`), l'unica configurazione priva di valori arbitrari è `restMode: 'none'` (con `includeFinalRest` omesso / effettivo `false`).
   - `repeatMode`: `'full_sequence'` per default se omesso, oppure il valore esplicito approvato (`'per_station'` ammette `station.rounds` opzionale e vieta `restMode: 'between_rounds'`).
   - `rounds`: se fornito esplicitamente dall'utente, usato senza override; se omesso con target temporale esplicito (`desiredDurationSec`) e sequenza `100% duration`, calcolato esattamente (vedi punto 5).
5. **Utilizzo del target temporale senza forzature artificiali:**
   - Sia `S(r)` la funzione che costruisce la sequenza per `r` round interi `>= 1` e chiama `buildIntervalExecutionPlan(seq)`.
   - Per una sequenza `100% duration` (`durationEvaluability === 'evaluable'`):
     - La durata `prescribedDurationSec(r)` è strettamente crescente in `r` (poiché ogni stazione ha `workSec > 0` e i recuperi sono `>= 0`).
     - Con target `desiredDurationSec` esplicito e `rounds` omesso: cercare il valore intero `r >= 1` tale che `Math.abs(prescribedDurationSec(r) - desiredDurationSec) <= 1e-6` (ricerca esatta, **senza** `Math.round()`, **senza** tolleranze arbitrarie, **senza** comprimere recuperi o inserire frazioni).
     - Arresto immediato e deterministico non appena `prescribedDurationSec(r) > desiredDurationSec`.
     - Se nessun `r` esatto esiste → errore esplicito `{ ok: false, code: 'unsupported_temporal_target' }` (`TC-DUR-04`).
     - Con `rounds` e `desiredDurationSec` entrambi espliciti: verificare `Math.abs(prescribedDurationSec(rounds) - desiredDurationSec) <= 1e-6`; in caso contrario restituire `unsupported_temporal_target`.
   - Per una sequenza mista (`partially_evaluable`) o interamente a prescrizione (`not_evaluable`):
     - Il target temporale **non** viene confrontato con durate stimate (non esistono stime di velocità rip); se l'utente richiede un `desiredDurationSec` come durata prescritta esatta, la fattibilità va disciplinata dalla decisione `DD-R5.2-05` (`timeCapSec` opzionale vs `unsupported_temporal_target`).
6. **Validazione strutturale e runtime finale:**
   - Eseguire `validateIntervalSequence(sequence, { requireStationIds: true, requireStrictMovementPrescriptions: true })`.
   - Eseguire `buildIntervalExecutionPlan(sequence)`.
   - In caso di errori → `{ ok: false, code: 'interval_plan_validation_failed', errors }`.
   - Calcolare il `MetconTimingContract` riutilizzando `buildProtocolTimingContract({ protocolKind: 'interval', intervalSequence, desiredDurationSec, timeCapSec })` (`metconDurationPolicy.ts:539–596`).
7. **Determinismo e tie-break:**
   - Nessuna chiamata a `Math.random()`, `Date.now()` o `crypto.randomUUID()`.
   - L'eventuale selezione tra più configurazioni candidate valide (es. quando in futuro fossero autorizzate più scelte di `workSec` all'interno di `[min, max]`) usa un PRNG locale derivato dal seed (`createMulberry32Prng(hashSeedToUint32(...))`) e ordinamento canonico ASCII sui `variantId`.

---

## 7. Contratto TypeScript Proposto per `src/utils/metconIntervalComposer.ts`

```ts
export type IntervalComposerErrorCode =
  | 'invalid_composer_input'
  | 'station_composition_failed'
  | 'unsupported_temporal_target'
  | 'interval_plan_validation_failed'
  | 'profile_format_incompatibility';

export interface IntervalComposerRequest {
  readonly repeatMode?: MetconIntervalRepeatMode;
  readonly restMode?: MetconIntervalRestMode;
  readonly rounds?: number;
  readonly stationRoundsByVariantId?: Readonly<Record<string, number>>;
  readonly restAfterSec?: number;
  readonly restAfterByVariantId?: Readonly<Record<string, number>>;
  readonly restAfterSequenceSec?: number;
  readonly restBetweenRoundsSec?: number;
  readonly includeFinalRest?: boolean;
  readonly desiredDurationSec?: number;
  readonly timeCapSec?: number;
}

export interface IntervalComposerInput {
  readonly tuple: CandidateTuple;
  readonly movementsByVariantId: ReadonlyMap<string, MetconMovementItem>;
  readonly seed: string;
  readonly profile: ConditioningProfileRuleSet | null;
  readonly intensity: MetconIntensityLevel | null;
  readonly request?: IntervalComposerRequest;
}

export interface IntervalComposerSuccess {
  readonly ok: true;
  readonly intervalSequence: MetconIntervalSequenceSpec;
  readonly executionPlan: IntervalExecutionPlan;
  readonly timingContract: MetconTimingContract;
  readonly temporalFeasibility: MetconTemporalFeasibilityResult;
  readonly stationOrderingApplied: 'pattern_alternated' | 'canonical_fallback';
  readonly diagnostics: readonly string[];
}

export interface IntervalComposerFailure {
  readonly ok: false;
  readonly code: IntervalComposerErrorCode;
  readonly error: string;
  readonly errors: readonly string[];
  readonly diagnostics: readonly string[];
}

export type IntervalComposerResult =
  | IntervalComposerSuccess
  | IntervalComposerFailure;

export function composeIntervalSequence(
  input: IntervalComposerInput
): IntervalComposerResult;
```

> Nota: `IntervalComposerRequest` dipende dalle decisioni `DD-R5.2-01` e `DD-R5.2-03` prima di essere aggiunto a `GeneratorOptions`. Non sono introdotti campi non approvati in `MetconTimingContract` né in `MetconGenerationMetadata`.

---

## 8. Semantica Temporale

| Caso | `durationEvaluability` | `durationSummary.prescribedDurationSec` | `MetconTimingContract.prescribedDurationSec` | `MetconTimingContract.estimatedDurationSec` | `timeCapSec` |
|---|---|---|---|---|---|
| 100% `duration` (es. 2 round × 3 stazioni × 20s + rest) | `'evaluable'` | numero esatto (es. `360` o `320`) | numero esatto (identico) | `null` | opzionale; se usato come finestra fissa coincide con `prescribedDurationSec`, altrimenti può restare distinto |
| Misto (`duration` + `prescription`) | `'partially_evaluable'` | `null` (`deterministicKnownDurationSec` valorizzato) | **`undefined` (omesso)** | `null` | eventuale tetto massimo distinto (mai eguagliato forzatamente a `prescribedDurationSec`) |
| 100% `prescription` | `'not_evaluable'` | `null` (`deterministicKnownDurationSec = 0`) | **`undefined` (omesso)** | `null` | eventuale tetto massimo distinto; **vietato** valorizzare `0` come durata sconosciuta |

**Invarianti temporali vincolanti:**
- **Conversione `null → undefined`:** sempre eseguita quando si popola `MetconTimingContract` (`metconDurationPolicy.ts:553–556`).
- **Divieto di `Math.round()` e tolleranze arbitrarie:** il matching di `desiredDurationSec` è esatto (`<= 1e-6` solo per sicurezza floating-point su multipli/decimali).
- **Nessuna soglia universale 9–15 min:** un `interval` valido da `320s` (5'20") o `360s` (6'00") o `> 15 min` è ammesso (`TC-DUR-01`, `TC-DUR-07`).
- **Target `options.durationMin` esplicito vs omesso:** se `options.durationMin` è fornito, non viene sovrascritto; per `interval` va deciso (`DD-R5.2-05`) come gestire `options.durationMin === undefined` senza introdurre forzature basate sul pool `[6..20]` (`resolveDefaultRandomDurationMin`) su sequenze a prescrizione o con round espliciti.
- **Conflitto tipologico attuale:** `GeneratedMetcon.durationMin: number`, `GeneratedMetcon.timeCapSec: number` (`src/utils/metconGenerator.ts:143–144`) e `MetconConfig.durationSec: number` (`src/types/workout.ts:366`) non sono nullable/opzionali (`DD-R5.2-06`).

---

## 9. Integrazione con Validazione, Scoring, Cache, Budget 64 e Fallback L1/L2

1. **Nessuna auto-selezione di `interval` (`OD-R5-02 = B`):**
   - `selectCandidateFormatOrder` (`src/utils/metconGenerator.ts:860–939`) **non** deve inserire `'interval'` nel pool automatico finché non sarà autorizzata `R5.3`.
   - In R5.2, `'interval'` sarà attivabile **solo** su richiesta esplicita `options.preferredType === 'interval'`.
2. **Validazione finale (`metconValidation.ts`):**
   - Estendere `validateGeneratedMetcon` (`:159–443`) per:
     - accettare `candidate.type === 'interval'`;
     - richiedere `candidate.intervalSequence` valida (`validateIntervalSequence(seq, { requireStationIds: true, requireStrictMovementPrescriptions: true })`);
     - eseguire `buildIntervalExecutionPlan(candidate.intervalSequence)` e verificare coerenza con `allMovements` (tutti i movimenti di `intervalSequence.stations` corrispondono agli elementi in `allMovements` e possiedono snapshot `S1-R`);
     - verificare l'assenza di campi incompatibili (`emomMode`, `emomIntervalSec`, `emomTotalIntervals`, `targetRounds`);
     - applicare i controlli di `metconDurationPolicy.ts:561–580` (nessun movimento `durationSec` oltre `station.workSec`);
     - **non** imporre `timeCapSec === durationMin * 60` su `interval` a prescrizione/misto (`TC-DUR-08`).
3. **Cache e Budget 64 (`OD-R5-06 = B`):**
   - `buildCanonicalMetconValidationKey` (`src/utils/metconGenerator.ts:646–666`) deve includere `intervalSequence` serializzata canonicamente (includendo `repeatMode`, `restMode`, `rounds`, `includeFinalRest`, `restAfterSequenceSec`, `restBetweenRoundsSec` e tutte le stazioni ordinate con `id`, `order`, `rounds`, `completionTrigger`, `workSec`, `restAfterSec`, `movements`).
   - `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS` resta **`64`**.
   - `validationBudget.used` si incrementa **solo** sui cache miss che invocano `validateGeneratedMetcon()`; le chiamate interne a `buildIntervalExecutionPlan()` fatte dal composer non consumano il budget 64 (`TC-FLB-05`).
4. **Scoring Pareto (`OD-R5-04 = B`):**
   - `metconCompositionScorer.ts` resta invariato (5 dimensioni, `totalScore: null`).
   - L'alternanza dei pattern nel composer è una fase post-tupla separata e non modifica la frontiera di Pareto né introduce una 6ª dimensione.
5. **Fallback controllati L1 / L2:**
   - L1 (`level_1_count_reduction`: `3 → 2`) si applica **solo** se `options.functionalCount === undefined` (`TC-FLB-01`).
   - L2 (`level_2_conditional_admission`) si applica **solo** se `options.allowConditional === undefined` (`TC-FLB-02`); le 11 varianti `heavy_barbell_cycling` / `low_fatigue_context` restano bloccate.
   - Varianti `not_eligible` sempre vietate (`TC-FLB-03`).
   - Se `unsupported_temporal_target` riguarda un vincolo esplicito e immutabile dell'utente, nessun fallback deve alterare i parametri espliciti per forzare una durata.
6. **Coerenza profilo-formato (`metconTiming.ts`):**
   - `evaluateProtocolProfileCoherence` (`:1293–1353`) dovrà gestire `format === 'interval'` (completo in `R5.3`, minimo diagnostico non bloccante in `R5.2`) senza mai imporre rapporti W:R fissi né convertire `stressPreferences` in hard filter (`TC-PRF-01..04`).
   - Nota per `power_sprint`: senza recuperi espliciti (`restMode === 'none'`), non è corretto dichiarare `satisfiesWorkRestCharacter: true` per `short_burst_high_rest`.

---

## 10. Propagazione `GeneratedMetcon → Config → Routine → Sessione → ResultLog → Storico → PDF → Backup`

| Passaggio | File / Linee verificate | Stato attuale | Intervento richiesto in R5.2 |
|---|---|---|---|
| `GeneratedMetcon` | `src/utils/metconGenerator.ts:139–176` | Non include `intervalSequence?` né `durationEvaluability` / `intervalDurationSummary` | Aggiungere `intervalSequence?: MetconIntervalSequenceSpec` (e decidere `DD-R5.2-06` per `durationMin`/`timeCapSec`) |
| `toMetconConfig()` | `src/utils/metconGenerator.ts:2812–2846` | Non propaga `intervalSequence` | Propagare `intervalSequence` clonata (se presente) e `generationMetadata` + snapshot S1-R su stazioni e `movements` |
| `toMetconResultLog()` | `src/utils/metconGenerator.ts:2771–2807` | Non propaga `intervalSequence` | Propagare `intervalSequence` clonata (se presente), `generationMetadata`, `roundsCompleted: 0`, `partialReps: 0`, `elapsedTimeSec: 0` |
| `MetconGeneratorModal` | `src/components/MetconGeneratorModal.tsx:490, 508, 526` | Chiama già `toMetconConfig` / `toMetconResultLog`; UI filtro non ha `interval` | Aggiungere opzione esplicita `interval` (solo quando approvato) e input opzionali `DD-R5.2-03` |
| `RoutineEditorModal` | `src/components/RoutineEditorModal.tsx:637, 662–664, 913–923, 1441, 1604–1653, 2598, 2968–3030` | Preserva già `intervalSequence` e valida via `buildIntervalExecutionPlan`; chiama `toMetconConfig(gen, variants)` a `:1441` | Verificare round-trip salvataggio/rilettura `TC-PST-04`; nessuna rimozione campi residui errata |
| `MetconCustomizerModal` | `src/components/MetconCustomizerModal.tsx:631–661, 698–741, 778, 1656–1899` | Preserva `intervalSequence` (`:733–735`) e `timeCapSec` da `prescribedDurationSec ?? undefined` (`:726–729`); editing campi protetto per `interval` | Verificare `TC-PST-05` senza mutare record storici completati |
| `WorkoutContext` | `src/context/WorkoutContext.tsx:738–808, 1911–2011, 2216–2252, 2441–2442, 2541–2542` | Clona e valida già `intervalSequence` e inizializza `intervalState` via `buildIntervalExecutionPlan` | Nessuna modifica strutturale prevista (verifica runtime in R5.4) |
| `MetconSection` | `src/components/MetconSection.tsx:97–105, 191–436, 660, 735, 1771–1840` | Già esegue `interval` con `intervalEngine.ts` e `resetIntervalState` | Verifica runtime in R5.4 (`TC-PST-06`, `TC-PST-07`, `TC-PST-08`) |
| `WorkoutHistoryView` | `src/components/WorkoutHistoryView.tsx:570–580, 1355, 1831` | Già legge `getIntervalMetconStationMetrics` e mostra `interval` separato dai round continui | Verifica non-regressione in R5.4 (`TC-REG-13`) |
| `pdfExport.ts` | `src/utils/pdfExport.ts:805–813` | Gestisce già il ramo `s.metconLog.type === 'interval'` tramite `getIntervalMetconStationMetrics` | Verifica non-regressione in R5.4 (`TC-REG-13`) |
| `backupService.ts` | `src/utils/backupService.ts:82, 780, 1253–1292, 1367–1378, 1731–1761, 2449–2470` | Validazione V2 completa già attiva; V1 rifiuta campi `interval` | Nessuna modifica schema richiesta (`BACKUP_SCHEMA_VERSION = 2` invariato) |

---

## 11. Snapshot-First e Backup V2

- **Snapshot S1-R reale (`src/utils/metconSemanticSnapshot.ts:150–214`):**
  - Tutti i movimenti generati sia in `allMovements` sia in `intervalSequence.stations[].movements[]` devono avere `formulaVersion: 1` e `variantResolved: true`.
  - Campi obbligatori reali: `resolvedVariantId`, `originalName`, `category`, `equipment`, `primaryMuscleGroup`.
  - Campi opzionali reali: `primaryPattern`, `secondaryPatterns`, `secondaryMuscles`, `jointImpact`, `lumbarLoad`, `axialLoad`, `technicalComplexity`, `eligibility`, `eligibilityRestrictions`, `allowedFormats`, `eligibilityNotes`, `prescriptions`, `isBodyweight`, `isCardio`.
  - Classificazione obbligatoria: `{ status: 'resolved', category: 'S1-R', snapshot }`. Snapshot `S1-U` / `S2` / `S3` non sono accettati come `S1-R` (`TC-PST-01`).
  - **Nota `allowedFormats` in S1-R:** `VALID_ALLOWED_FORMATS` (`metconSemanticSnapshot.ts:76`) resta legato a `METCON_FORMAT_TYPES` (6 valori legacy); **non** deve essere alterato in R5.2 per non rompere la compatibilità `formulaVersion: 1` dei record storici.
- **`MetconGenerationMetadata` (`OD-R5-05 = B`):**
  - Exact 5 campi: `engine: 'irontrack_metcon_generator'`, `rulesVersion`, `seed`, `seedOrigin: 'explicit' | 'auto'`, `catalogFingerprint`.
  - Validi per `validateMetconGenerationMetadata()` (`src/utils/backupService.ts:780`).
- **Backup V2 invariato:**
  - `BACKUP_SCHEMA_VERSION` resta **`2`** (nessuna migrazione V3).
  - Record V1 senza `intervalSequence` / `intervalState` / `completionRecord` migrano lasciando tali campi assenti (`TC-PST-10`).
  - Payload V1 contenenti campi `interval` continuano a essere rifiutati (`backupService.ts:2449–2470`).

---

## 12. Matrice di Copertura dei 66 Scenari (`docs/audit/R5-P2-metcon-acceptance-matrix.md`)

Verifica completa: `7 + 9 + 6 + 6 + 5 + 5 + 4 + 10 + 14 = 66 scenari` (nessuno omesso).

### Area A — Contratti di Dominio INTERVAL R4 (7 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-CON-01** | READY | Già garantito da `validateIntervalSequence` e `buildIntervalExecutionPlan` |
| **TC-CON-02** | READY | Errore esplicito `metconDomainContracts.ts:424` |
| **TC-CON-03** | READY | D1/D2/D3 implementati in `intervalEngine.ts:294–347` |
| **TC-CON-04** | READY | Rifiuto esplicito `metconDomainContracts.ts:378–382` |
| **TC-CON-05** | READY | `resolveEffectiveIncludeFinalRest` (`:222–235`) + validazione (`:510–520`) |
| **TC-CON-06** | READY | `metconDomainContracts.ts:437–442, 329–333` |
| **TC-CON-07** | READY | `metconDomainContracts.ts:494–499` |

### Area B — Policy Temporale & Rimozione Vincolo 9–15 Minuti (9 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-DUR-01** | OPEN (`DD-R5.2-01`, `DD-R5.2-03`) | Matematica R4 pronta (`360s` / `320s`), ma la generazione di rest `40s` richiede decisione sorgente recuperi |
| **TC-DUR-02** | VERIFIED R5.1 | Già verificato nella baseline R5.1/R5.1.1 |
| **TC-DUR-03** | VERIFIED R5.1 | Già verificato nella baseline R5.1/R5.1.1 |
| **TC-DUR-04** | READY (in composer) | Errore `unsupported_temporal_target` senza `Math.round()` |
| **TC-DUR-05** | READY (policy) / R5.2 (composer) | `metconDurationPolicy.ts:539–596` mantiene 6 campi canonici separati da `temporalFeasibility` |
| **TC-DUR-06** | READY | `null → undefined` già implementato in `metconDurationPolicy.ts:553–556` |
| **TC-DUR-07** | VERIFIED R5.1 (policy) / R5.2 (composer) | Nessuna soglia arbitraria `10–180s` o `9–15 min` nel composer |
| **TC-DUR-08** | OPEN (`DD-R5.2-06`) | `metconValidation.ts` e `GeneratedMetcon` richiedono separazione `durationMin` / `timeCapSec` per `interval` |
| **TC-DUR-09** | READY | `not_evaluable` senza stima fittizia (`intervalEngine.ts:351–361`) |

### Area C — Profili, Semantica Dichiarativa & Compatibilità Condizionata (6 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-PRF-01** | DEFERRED R5.3 + OPEN (`DD-R5.2-01`, `DD-R5.2-07`) | Nessun W:R fisso; compatibilità `power_sprint` + `interval` senza rest non certificabile |
| **TC-PRF-02** | DEFERRED R5.3 | Comportamento preservato in `metconTiming.ts:1272–1289` |
| **TC-PRF-03** | DEFERRED R5.3 | Nessun rapporto fisso `2:1` o `1:1` |
| **TC-PRF-04** | DEFERRED R5.3 | `stressPreferences` restano soft preferences |
| **TC-PRF-05** | READY / R5.3 | `standalone_default_profile_applied` già attivo in `metconGenerator.ts` |
| **TC-PRF-06** | DEFERRED R5.3 (`OD-R5-02 = B`) | Nessuna auto-selezione `interval` in R5.2 |

### Area D — Composizione Stazioni & Regole di Dominio (6 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-CMP-01** | READY | Mapping 1-to-1 tupla → stazioni con `id` univoci e `order: 0..K-1` |
| **TC-CMP-02** | READY | 1 cardio + 3 funzionali → 4 stazioni |
| **TC-CMP-03** | READY | Permutazioni deterministiche separate dal ranking Pareto, fallback canonico |
| **TC-CMP-04** | OPEN (`DD-R5.2-02`) | Hard filter inventario pronto; **da risolvere** la regola `allowedFormats` vs `'interval'` |
| **TC-CMP-05** | OPEN (`DD-R5.2-02`) | `loadMode === 'none'` pronto; soggetto alla stessa regola `allowedFormats` |
| **TC-CMP-06** | READY (in R4) / OPEN (`DD-R5.2-01`, `DD-R5.2-03`) | Calcolo esatto R4 (`720s` / `700s` / `690s`) verificato; sorgente `restMode`/`rest*` da approvare |

### Area E — Determinismo, Seed & Metadati di Riproducibilità (5 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-DET-01** | READY | Purezza + PRNG locale garantiscono output `deepEqual` |
| **TC-DET-02** | READY | Ordinamento ASCII + `computeMetconReferenceCatalogFingerprint` |
| **TC-DET-03** | READY | Varietà tramite PRNG seedato nella pipeline |
| **TC-DET-04** | READY | `normalizeGeneratorSeed` già attivo; zero `Math.random()` nel composer |
| **TC-DET-05** | READY | 5 campi canonici di `MetconGenerationMetadata` (`OD-R5-05 = B`) |

### Area F — Fallback Controllati & Budget di Validazione 64 (5 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-FLB-01** | READY | L1 solo con `options.functionalCount === undefined` |
| **TC-FLB-02** | OPEN (`DD-R5.2-02`) | L2 preservato + 11 `conditional` bloccate; `plank_isometrico` ha `specific_formats_only: ['tabata', 'emom']` |
| **TC-FLB-03** | READY | `not_eligible` sempre escluse |
| **TC-FLB-04** | READY | `exhaustedAllPermittedLevels = true` su esaurimento deterministico |
| **TC-FLB-05** | READY (richiede patch chiave cache) | Aggiornare `buildCanonicalMetconValidationKey` per includere `intervalSequence` |

### Area G — Scoring Multi-Obiettivo & Frontiera di Pareto (4 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-SCR-01** | READY / R5.3 | `totalScore === null`, 5 dimensioni canoniche invariate (`OD-R5-04 = B`) |
| **TC-SCR-02** | READY / R5.3 | `selectScoredComposition` invariato |
| **TC-SCR-03** | READY / R5.3 | `validateIntervalSequence` + `validateGeneratedMetcon` a monte della promozione |
| **TC-SCR-04** | READY / R5.3 | Scorer puro e indipendente dall'ordine della tupla |

### Area H — Persistenza, Lifecycle & Snapshot-First (10 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-PST-01** | READY | `buildMetconMovementSemanticSnapshot` produce `S1-R` reale |
| **TC-PST-02** | READY (richiede patch `toMetconConfig`) | Propagare `intervalSequence` in `metconGenerator.ts:2812–2846` |
| **TC-PST-03** | READY (richiede patch `toMetconResultLog`) | Propagare `intervalSequence` in `metconGenerator.ts:2771–2807` |
| **TC-PST-04** | READY (verifica R5.2/R5.4) | `RoutineEditorModal.tsx` preserva già `intervalSequence` |
| **TC-PST-05** | READY (verifica R5.2/R5.4) | `MetconCustomizerModal.tsx` preserva già `intervalSequence` |
| **TC-PST-06** | READY (verifica R5.4) | `intervalEngine.ts` + `MetconSection.tsx` già cablati |
| **TC-PST-07** | READY (verifica R5.4) | `WorkoutContext.tsx` riprende già `intervalState` da storage |
| **TC-PST-08** | READY (verifica R5.4) | `resolveCompletionOutcome()` e cross-validation `backupService.ts:1253–1292` |
| **TC-PST-09** | READY (verifica R5.4) | Backup V2 già valida `intervalSequence`, `intervalState`, `completionRecord`, `generationMetadata` |
| **TC-PST-10** | READY (verifica R5.4) | V1 → V2 preserva assenza campi e rifiuta campi `interval` infiltrati |

### Area I — Non-Regressione dei Moduli Esistenti (14 scenari)
| ID | Stato Readiness D0 | Note / Dipendenza |
|---|---|---|
| **TC-REG-01** | READY | AMRAP invariato |
| **TC-REG-02** | READY | For Time invariato |
| **TC-REG-03** | READY | `rounds_for_time` distinto da `for_time` |
| **TC-REG-04** | READY | EMOM `alternating_station` invariato |
| **TC-REG-05** | READY | EMOM `all_movements` (`cf_chelsea`, 30×60s = 1800s) invariato |
| **TC-REG-06** | READY | Tabata non generato automaticamente e non convertito in `interval` |
| **TC-REG-07** | READY | Navy SEAL invariato |
| **TC-REG-08** | READY | `multi_event` invariato |
| **TC-REG-09** | READY | `free` senza `timeCapSec` invariato |
| **TC-REG-10** | READY | `calorieCalculator.ts` usa solo `elapsedTimeSec` effettivo |
| **TC-REG-11** | READY | `restTimerEngine.ts` / `RestTimerContext` isolati |
| **TC-REG-12** | READY | `progression.ts` / `progressionPrograms.ts` isolati |
| **TC-REG-13** | READY | `WorkoutHistoryView.tsx` e `pdfExport.ts` gestiscono già `interval` |
| **TC-REG-14** | READY | Gate `npx tsc --noEmit` + `npx vitest run` (+ build PWA in R5.4) |

---

## 13. Gap Analysis e Decisioni Aperte

| ID | Questione | Evidenza codice | Proposta tecnica | Conseguenza | Stato |
|---|---|---|---|---|---|
| **DD-R5.2-01** | **Origine dei recuperi (`restMode`, `restAfterSec`, `restAfterSequenceSec`, `restBetweenRoundsSec`)** | `src/data/defaultVariants.ts`: **0** metadati `rest*`/`work*`/`recovery*` su 101 varianti. `OD-R5-03 = C` vieta rapporti W:R fissi o pause inventate. | **Opzione A:** in assenza di pause esplicite utente, generare solo `restMode: 'none'` (consentendo pause solo se fornite in `GeneratorOptions`). **Opzione B:** arricchire `metconMetadata` nel catalogo in una fase dati dedicata prima di R5.2. | Con A, la generazione automatica senza input rest non copre intervalli lavoro/pausa (incl. `TC-DUR-01` / `power_sprint`); con B, serve una nuova fase autorizzata sui metadati del catalogo. | **OPEN (DOMAIN DATA GAP)** |
| **DD-R5.2-02** | **Compatibilità `allowedFormats` legacy (6 valori) vs `'interval'`** | `metconHardFilter.ts:73,598,613,928–942` e `metconCatalog.ts:726,751–753` usano `LegacyMetconProtocolType`. In `defaultVariants.ts`, **14 `eligible`** e **16 `conditional`** hanno `allowedFormats` senza `'interval'`; **4 `conditional`** hanno `specific_formats_only`. | **Opzione A:** per `format: 'interval'` saltare il filtro `allowedFormats` per le varianti prive di `specific_formats_only` e mantenere bloccate le 4 `specific_formats_only`. **Opzione B:** estendere il catalogo/tipi con supporto `'interval'` esplicito (senza toccare gli snapshot `formulaVersion: 1`). **Opzione C:** fail-closed totale su qualsiasi variante con `allowedFormats` valorizzato. | Con C vengono escluse 14 `eligible` e tutte le 16 `conditional`; con A si preservano le `eligible` compatibili senza modificare il catalogo; con B si ha semantica esplicita completa ma perimetro catalogo più ampio. | **OPEN (DOMAIN DATA GAP)** |
| **DD-R5.2-03** | **Estensione di `GeneratorOptions` con parametri opzionali `interval`** | `src/utils/metconGenerator.ts:178–198` non prevede `repeatMode`, `restMode`, `rounds`, `stationRounds`, `restAfterSec`, `restAfterSequenceSec`, `restBetweenRoundsSec`, `includeFinalRest`. | Aggiungere un oggetto opzionale `intervalOptions?: IntervalComposerRequest` in `GeneratorOptions` (ignorato dagli altri formati, validato rigorosamente se `preferredType === 'interval'`). | Mantiene puliti i flussi AMRAP/For Time/EMOM e consente test/UI espliciti per `TC-DUR-01`, `TC-DUR-04`, `TC-CMP-06`. | **OPEN (DESIGN DECISION)** |
| **DD-R5.2-04** | **Scelta `completionTrigger` / unità su varianti con più prescrizioni** | **14 `eligible` + 1 `conditional`** hanno `unit: 'secondi'`; **43/57 `eligible` (`75,4%`)** non hanno `secondi`. Alcune varianti (es. `air_bike`, `vogatore_metcon`, `farmer_walk`) supportano sia `secondi` sia altre unità (`calorie`/`metri`/`ripetizioni`). | **Opzione A:** in `interval` preferire `'secondi'` (`completionTrigger: 'duration'`) quando disponibile nel catalogo e usare `'prescription'` sulle altre varianti. **Opzione B:** esporre una preferenza esplicita `timed_if_available \| prescription_only \| timed_only` in `intervalOptions`. **Opzione C:** riutilizzare lo stesso ordine di unità di AMRAP/For Time (rischio di oscurare 13/15 varianti temporali come già emerso prima di B3). | Determina se le proposte `interval` generano prevalentemente sequenze `evaluable`, `partially_evaluable` o `not_evaluable`. | **OPEN (DESIGN DECISION)** |
| **DD-R5.2-05** | **Semantica di `options.durationMin` su `interval` (esplicito vs omesso e misti/prescrizione)** | `generateRandomMetcon` (`:2452–2455`) assegna sempre `resolveDefaultRandomDurationMin(prng)` se `options.durationMin === undefined`. Un `interval` a prescrizione o misto non ha durata prescritta confrontabile. | Per `interval`: (a) se `options.durationMin === undefined`, non imporre un target temporale dal pool random (usare `rounds` espliciti o richiedere `rounds`/`durationMin`); (b) se `options.durationMin` è esplicito e la sequenza è `evaluable`, applicare matching esatto (`unsupported_temporal_target` se impossibile); (c) se è `partially_evaluable`/`not_evaluable`, decidere se trattare `durationMin` come `timeCapSec` opzionale oppure restituire `unsupported_temporal_target`. | Evita sia il fallimento spurio con `options.durationMin` omesso sia l'invenzione di stime temporali su movimenti a ripetizioni. | **OPEN (DESIGN DECISION)** |
| **DD-R5.2-06** | **Tipi non-nullable `GeneratedMetcon.durationMin`, `timeCapSec` e `MetconConfig.durationSec`** | `src/utils/metconGenerator.ts:143–144` richiede `durationMin: number` e `timeCapSec: number`; `src/types/workout.ts:366` richiede `MetconConfig.durationSec: number`. `Backup V2` valida `MetconConfig.durationSec`. | Definire la convenzione senza usare `0` come sentinel: (a) per `GeneratedMetcon`: rendere `durationMin`/`timeCapSec` opzionali per `interval` non valutabile (o introdurre campo `durationEvaluability` + `intervalDurationSummary`), e (b) verificare l'impatto minimo su `MetconConfig.durationSec` in `backupService.ts` senza migrazione V3. | Previene la violazione dell'invariante "`null`/`undefined`/mancante ≠ `0`". | **OPEN (CONTRACT DECISION)** |
| **DD-R5.2-07** | **Comportamento diagnostico `power_sprint` + `interval` senza rest** | `metconTiming.ts:1272–1289` gestisce solo `amrap`/`for_time`/`emom`; `power_sprint` ha `workRestCharacter: 'short_burst_high_rest'`. | Fino a R5.3, riportare `compatibility: 'partial_approximation'` e `satisfiesWorkRestCharacter: false` quando `interval` non ha recuperi espliciti; nessuna soglia W:R hard (`TC-PRF-01`). | Mantiene coerenza diagnostica onesta senza bloccare generazioni strutturalmente valide né inventare criteri fisiologici. | **OPEN (DESIGN DECISION)** |
| **DD-R5.2-08** | **Estensione `MetconTemporalFeasibilityReport` per `interval`** | `src/types/metconEngine.ts:590–592` prevede solo `emom` o `amrap \| for_time`. | Estendere la union con `IntervalTemporalFeasibilityReport` (`protocolType: 'interval'`, `status`, `prescribedDurationSec: number \| null`, `deterministicKnownDurationSec`, `temporalViolations`, `missingData`, `hasHardViolations`, `isCertifiedFeasible`, `rationale`) coerente con `metconDurationPolicy.ts`. | Evita cast impropri e consente la validazione completa del report in `metconGenerator.ts` e nei test. | **OPEN (CONTRACT DECISION)** |

---

## 14. Sequenza Esecutiva Consigliata per R5.2 (dopo approvazione `DD-R5.2-01..08`)

1. **R5.2.1 — Contratti e Composer puro:**
   - Creare `src/utils/metconIntervalComposer.ts` (zero React/DOM/storage/timer, riuso di `validateIntervalSequence`, `buildIntervalExecutionPlan`, `buildProtocolTimingContract`).
   - Estendere `src/types/metconEngine.ts` con `IntervalTemporalFeasibilityReport` (se `DD-R5.2-08` approvato).
   - Test unitari puri sul composer (`TC-CON-01..07`, `TC-CMP-01..03`, `TC-CMP-06`, `TC-DUR-01`, `TC-DUR-04`, `TC-DUR-06`, `TC-DUR-09`, `TC-DET-01..04`).
2. **R5.2.2 — Integrazione Pipeline, Cache e Validatore (solo `preferredType === 'interval'` esplicito):**
   - Estendere `metconHardFilter.ts` / `metconCatalog.ts` secondo `DD-R5.2-02` senza alterare `formulaVersion: 1` né sbloccare le 11 varianti conditional bloccate.
   - Estendere `metconValidation.ts` per `type === 'interval'`.
   - Estendere `buildCanonicalMetconValidationKey` in `metconGenerator.ts` con `intervalSequence`.
   - Integrare `composeIntervalSequence()` in `metconGenerator.ts` con `intervalOptions` (`DD-R5.2-03`), senza auto-selezione (`OD-R5-02 = B`), preservando budget 64 e fallback L1/L2.
   - Propagare `intervalSequence` in `GeneratedMetcon`, `toMetconConfig()` e `toMetconResultLog()` (`TC-PST-01..03`).
   - Test di integrazione pipeline, cache/budget 64, snapshot S1-R, determinismo e fallback (`TC-DET-05`, `TC-FLB-01..05`, `TC-CMP-04..05`, `TC-DUR-05`, `TC-DUR-08`).
3. **R5.2.3 — Non-regressione & Gate completi:**
   - Verificare `TC-REG-01..14`, `npx tsc --noEmit`, suite Vitest completa e `npm run build` (senza toccare Backup V2 schema version).
   - Rimandare a **R5.3** la coerenza profili/auto-selezione (`TC-PRF-01..06`, `TC-SCR-01..04`) e a **R5.4** la verifica end-to-end runtime/UI/Backup V2 (`TC-PST-04..10`).

---

## 15. Criteri di Accettazione Verificabili per R5.2

La futura implementazione `R5.2` sarà accettabile solo se:
1. `src/utils/metconIntervalComposer.ts` è puro, deterministico, senza `Math.random()`, React, DOM o storage, e riusa direttamente `validateIntervalSequence()` e `buildIntervalExecutionPlan()`.
2. Tutte le decisioni approvate `OD-R5-01..06` restano invariate (`BACKUP_SCHEMA_VERSION = 2`, `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64`, 5 dimensioni Pareto con `totalScore: null`, nessuna auto-selezione `interval`, nessun preset obbligatorio o rapporto W:R fisso).
3. Le 11 varianti `conditional` con `heavy_barbell_cycling` / `low_fatigue_context` e le 28 `not_eligible` restano bloccate; `bodyweightOnly` resta basato solo su `loadMode === 'none'`.
4. Tutti i movimenti generati in `allMovements` e `intervalSequence.stations[].movements[]` passano `classifyMetconMovementSemanticSnapshot()` come **`S1-R`**.
5. `buildCanonicalMetconValidationKey()` serializza `intervalSequence` e i cache hit non consumano il budget 64.
6. `toMetconConfig()` e `toMetconResultLog()` propagano fedelmente `intervalSequence`, `generationMetadata` e snapshot S1-R.
7. Nessun `0` sintetico sostituisce una durata sconosciuta (`partially_evaluable` / `not_evaluable`); conversione `null → undefined` rispettata su `MetconTimingContract`.
8. `npx tsc --noEmit`, test mirati R5.2, suite Vitest completa e `npm run build` terminano con exit code `0` e zero regressioni sui flussi `amrap`, `for_time`, `rounds_for_time`, `emom` (incl. `cf_chelsea`), `tabata`, `navy_seal`, `multi_event`, `free`, cardio, rest timer, progressioni, storico e PDF.

---

## Verdetto Finale

**`B — R5.2-D0 COMPLETED — OPEN DESIGN DECISIONS`**

**Motivazione sintetica:**
- I contratti di dominio R4 (`validateIntervalSequence`), il runtime (`buildIntervalExecutionPlan`), la policy temporale R5.1 (`metconDurationPolicy.ts`), lo Snapshot-First S1-R e la persistenza Backup V2 sono **già pronti** e coerenti.
- Tuttavia, la composizione automatica `interval` **non** può essere implementata in `R5.2` senza assumere decisioni non autorizzate: il catalogo (`src/data/defaultVariants.ts`) presenta **0 metadati di recupero (`restSec`/`workSec`)**, **0 token `'interval'` in `allowedFormats`** (14 `eligible` e 16 `conditional` con `allowedFormats` legacy, 4 `conditional` con `specific_formats_only`) e **43/57 varianti `eligible` (75,4%) prive di prescrizione in `secondi`**. Inoltre restano da approvare i contratti `DD-R5.2-01..08` (opzioni `GeneratorOptions`, scelta unità, gestione `durationMin` e campi temporali su `GeneratedMetcon`/`MetconConfig`, estensione `MetconTemporalFeasibilityReport`).

**STOP OBBLIGATORIO:** questa fase si conclude qui in modalità `STRICT READ-ONLY`. Nessun codice è stato creato o modificato. Si attende la revisione e la decisione esplicita dell'utente su `DD-R5.2-01..08` prima di autorizzare `M.4.3.4-R5.2`.

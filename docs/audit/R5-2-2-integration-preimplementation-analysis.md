# M.4.3.4-R5.2.2 — Analisi Pre-Implementativa di Integrazione del Composer INTERVAL nella Pipeline METCON

**Progetto:** IronTrack (`diariopalestra`)  
**Workspace:** `/app/applet`  
**Fase:** `M.4.3.4-R5.2.2 — INTEGRATION PRE-IMPLEMENTATION ANALYSIS` (con integrazione **Architectural Clarifications & Roadmap Reconciliation**)  
**Modalità:** **STRICT READ-ONLY** (nessuna modifica a codice applicativo, test, configurazioni, ADR, matrice di accettazione, versioni o dipendenze)  
**Deliverable autorizzato:** esclusivamente questo documento (`docs/audit/R5-2-2-integration-preimplementation-analysis.md`)

> **Legenda epistemologica obbligatoria**
> - **`FATTO VERIFICATO`**: comportamento, conteggio o firma ispezionata direttamente nel repository corrente durante questa analisi.
> - **`DEDUZIONE ARCHITETTURALE`**: conseguenza tecnica derivata logicamente dai fatti verificati.
> - **`RACCOMANDAZIONE`**: proposta progettuale non ancora approvata dall'utente.
> - **`DECISIONE RICHIESTA ALL'UTENTE`**: scelta architetturale o di prodotto bloccante che richiede approvazione esplicita prima dell'implementazione.

---

## 1. Intestazione e Baseline

| Campo | Valore | Stato |
|---|---|---|
| Baseline precedente | `M.4.3.4-R5.2.1` — `R5.2.1 COMPLETED — ACCEPTED` | DICHIARATO / contesto di ingresso |
| R4 (runtime INTERVAL) | Accettata (`intervalEngine.ts`, Backup V2) | FATTO VERIFICATO (presente nel codice) |
| R5.1 (policy temporale modulare) | Accettata (`metconDurationPolicy.ts`, rimozione hardcap globale 9–15 min) | FATTO VERIFICATO (presente nel codice) |
| R5.2.1 (composer puro) | `src/utils/metconIntervalComposer.ts` + contratti in `src/types/metconEngine.ts` + `src/tests/metconIntervalComposer.test.ts` (26 test) | FATTO VERIFICATO (presente nel codice) |
| `BACKUP_SCHEMA_VERSION` | `2` (`src/utils/backupService.ts:82`) | FATTO VERIFICATO |
| `LEGACY_V1_BACKUP_SCHEMA_VERSION` | `1` (`src/utils/backupService.ts:83`) | FATTO VERIFICATO |
| `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS` | `64` (`src/utils/metconGenerator.ts:103`) | FATTO VERIFICATO |
| `formulaVersion` snapshot semantico S1-R | `1` (`src/utils/metconSemanticSnapshot.ts:96, 151, 230`) | FATTO VERIFICATO |
| `intervalOptions` su `GeneratorOptions` | Campo già presente ma attualmente non consumato in pipeline | FATTO VERIFICATO (R5.2.1) |

**Nota sui risultati di verifica precedenti (`R5.2.1`):** questa fase è `STRICT READ-ONLY` e non ha rieseguito test o build. I risultati riportati nella baseline R5.2.1 (`83/83` file / `1.188/1.188` test prima del fix di literal TS; dopo il fix: `npx tsc --noEmit` exit `0`, `26/26` test mirati composer, `npm run build` exit `0`, Vite v8.3.6, PWA v2.0.0, 20 precache entries, 3017.01 KiB) sono **DICHIARATI dal report R5.2.1** e non riverificati in questa analisi.

---

## 2. Stato Git e Lint

- **Stato Git:** **`NO_GIT`** — **`FATTO VERIFICATO`** tramite `test -d .git && echo HAS_GIT || echo NO_GIT` (exit `0`, output `NO_GIT`). Non è stato possibile ispezionare alcun diff Git né tentarne la ricostruzione.
- **Stato ESLint:** **`NO_ESLINT_CONFIG`** — **`FATTO VERIFICATO`** tramite `ls -1 eslint.config.* .eslintrc*` (nessun file trovato, output `NO_ESLINT_CONFIG`). TypeScript (`tsc --noEmit`) resta distinto da un eventuale lint statico.

---

## 3. Inventario File Analizzati

Conteggi riga rilevati con `wc -l` su `/app/applet` (**`FATTO VERIFICATO`**; per file privi di newline finale `view_file` può riportare `+1` rispetto a `wc -l`):

| File | Righe (`wc -l`) | Ruolo nella pipeline / integrazione INTERVAL |
|---|---:|---|
| `src/utils/metconGenerator.ts` | 2852 | Orchestratore pipeline (`generateRandomMetcon`), `validationCache`, `validationBudget`, adapter output (`toMetconResultLog`, `toMetconConfig`) |
| `src/utils/metconIntervalComposer.ts` | 1313 | Composer INTERVAL puro (R5.2.1), `composeIntervalSequence()` |
| `src/utils/metconValidation.ts` | 443 | Validatore finale `validateGeneratedMetcon()` |
| `src/utils/metconCatalog.ts` | 812 | `METCON_FORMAT_TYPES`, `VALID_METCON_FORMAT_SET`, `isVariantMetconAutoEligible()` |
| `src/utils/metconHardFilter.ts` | 1266 | Predicato hard policy centralizzato, `MetconHardFilterContext`, `evaluateCandidateHardConstraints()` |
| `src/utils/metconCandidateAdapter.ts` | 673 | `MetconCandidate`, `adaptMetconCandidatePools()`, `computeMetconReferenceCatalogFingerprint()` |
| `src/utils/metconSpaceGenerator.ts` | 1202 | `CandidateTuple`, `resolveCardioPolicy()`, `generateCandidateSpaceWithDiagnostics()` |
| `src/utils/metconConstraintBuilder.ts` | 702 | `buildMetconConstraints()`, gestione `preferredFormat` e `specific_formats_only` |
| `src/utils/metconProfiles.ts` | 743 | `VALID_FORMAT_SET`, `normalizeMetconGenerationRequest()`, profili condizionamento |
| `src/utils/metconCompositionScorer.ts` | 1535 | Scoring multi-dimensione su 5 assi, `totalScore: null` |
| `src/utils/metconCompositionSelector.ts` | 382 | Selezione Pareto pura sulle 5 dimensioni canoniche |
| `src/utils/metconTiming.ts` | 1479 | Timing EMOM, `parsePrescribedSecondsValue()`, `evaluateProtocolProfileCoherence()` |
| `src/utils/metconDurationPolicy.ts` | 668 | Policy temporale modulare R5.1, `requiresDurationEqualsTimeCap()`, `evaluateProtocolDurationContract()` |
| `src/utils/metconSemanticSnapshot.ts` | 453 | Snapshot semantici S1-R (`formulaVersion: 1`), `VALID_ALLOWED_FORMATS` |
| `src/utils/metconUiOptions.ts` | 988 | Mapping diagnostiche UI (`mapTemporalFeasibilityToUi` con guardia esaustiva R5.2.1) |
| `src/utils/intervalEngine.ts` | 840 | Runtime INTERVAL R4 (`buildIntervalExecutionPlan`, validazione/pianificazione) |
| `src/utils/backupService.ts` | 3021 | Backup V2 (`BACKUP_SCHEMA_VERSION = 2`), validazione `MetconConfig` / `MetconResultLog` / V1→V2 |
| `src/types/workout.ts` | 736 | `LegacyMetconProtocolType`, `MetconProtocolType`, `MetconConfig`, `MetconResultLog`, `MetconExerciseMetadata`, `ResolvedMetconMovementSemanticSnapshot` |
| `src/types/metconEngine.ts` | 670 | `MetconEngineFormat`, `MetconIntervalOptions`, `IntervalProfileCoherenceDiagnostic`, `MetconProtocolProfileCoherenceReport` |
| `src/types/metconDomain.ts` | 380 | Contratti dominio / durata / fattibilità temporale |
| `src/data/defaultVariants.ts` | 2753 | Catalogo varianti (contiene `allowedFormats` e `specific_formats_only`) |

---

## 4. Architettura Attuale della Pipeline

**`FATTO VERIFICATO`** (`src/utils/metconGenerator.ts`):

- `MetconSupportedGeneratorFormat = 'amrap' | 'for_time' | 'emom'` (`:105`), `SUPPORTED_GENERATOR_FORMATS` (`:206–210`), `isSupportedGeneratorFormat()` (`:229–233`).
- `generateRandomMetcon(options)` (`:2225–2772`) segue gli stadi seguenti:
  - **Stage 0a** (`:2232–2240`): `normalizeGeneratorSeed`.
  - **Stage 0b** (`:2242–2323`): validazione esplicita opzioni (`mode`, `durationMin` via `validateRequestedDurationMin`, `preferredType` rifiuta qualsiasi valore diverso da `SUPPORTED_GENERATOR_FORMATS` o `'random'`, `functionalCount`, `emomMode`, `emomIntervalSec`, `cardioPolicy`).
  - **Stage 0c** (`:2333–2369`): `normalizeMetconGenerationRequest` — in `metconProfiles.ts:531–544` rifiuta qualsiasi `preferredFormat` non appartenente a `VALID_FORMAT_SET` (`MetconEngineFormat = LegacyMetconProtocolType`, `src/types/metconEngine.ts:51`, senza `'interval'`).
  - **Stage 0d** (`:2372–2375`): `bridgeMetconContextAnalysis`.
  - **Stage 0e** (`:2378–2452`): `resolveHardFilterInventory` (`inventory_unspecified | inventory_invalid | inventory_conflicting`).
  - **Stage 1–3** (`:2458–2482`): `prng` per singola generazione, `durationMin` (da `resolveDefaultRandomDurationMin` solo se omesso), `nominalCount` (`2 | 3`), ordine formati (`[options.preferredType]` se esplicito, altrimenti `selectCandidateFormatOrder` `:864–945`).
  - **Budget e Cache globali** (`:2487–2506`): creati **una sola volta per chiamata** (`METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64`, `createGlobalValidationBudget` `:796–809`, `createMetconValidationCache` `:697–783`).
  - **Loop formati** (`:2508–2544`) → `runControlledFallbackForFormat` (`:1659–1921`): L0 nominale, L1 riduzione `3→2` solo se `options.functionalCount === undefined`, L2 `allowConditional: true` solo se `options.allowConditional === undefined`.
  - **`tryExecuteSinglePipelineSpec`** (`:1061–1648`):
    1. `buildMetconConstraints` (`:1123–1127`).
    2. `filterMetconCandidatesWithDiagnostics` (`:1142–1145`).
    3. `adaptMetconCandidatePools` (`:1147–1152`).
    4. `resolveCardioPolicy` (`:1154–1156`).
    5. Risoluzione piano EMOM esatto (`:1170–1230`, solo per `emom`).
    6. `prefilterBuildableCandidates` (`:1260–1363`).
    7. `generateCandidateSpaceWithDiagnostics` (`:1368–1381`, max 18 funzionali / 4 cardio / 2400 tuple).
    8. `buildValidationWindow` (`:1421–1427`, `sliceToMaxCount: false` così i cache hit non troncano la coda).
    9. Loop sulle tuple (`:1437–1503`) → `assembleAndValidateCandidate` (`:1923–2210`): controlla budget (`:2170–2181`), esegue `validationCache.validate()` (`:2183–2186`), incrementa `validationBudget.used` **solo su `!cacheHit`** (`:2188–2192`).
    10. Stage 10 (`:1510–1520`): `metconScorer.scoreComposition` (5 dimensioni) → `selectScoredComposition` (`:1574–1581`).
    11. Stage 11 (`:1603–1647`): explainability e `finalizedMetcon`.
  - **Coerenza post-loop** (`:2551–2605`): `evaluateProtocolProfileCoherence` (`metconTiming.ts:1293–1353`, tipizzato con `selectedFormat: MetconEngineFormat`).
  - **Adapter di uscita** (`:2777–2852`): `toMetconResultLog` (`:2777–2813`) e `toMetconConfig` (`:2818–2852`). Nessuno dei due copia `intervalSequence`. `toMetconConfig` assegna `durationSec: gen.timeCapSec` (`:2832`).

```mermaid
flowchart TD
    A[Input: GeneratorOptions] --> B[Stage 0a-0b: normalizeGeneratorSeed<br/>& Validazione Esplicita Opzioni]
    B --> C[Stage 0c: normalizeMetconGenerationRequest<br/>metconProfiles.ts - rifiuta 'interval']
    C --> D[Stage 0d-0e: bridgeMetconContextAnalysis<br/>& resolveHardFilterInventory]
    D --> E[Stage 1-3: prng, durationMin,<br/>nominalCount, formatOrder]
    E --> F[Creazione singola Budget=64<br/>& validationCache]
    F --> G[Loop Formati -> runControlledFallbackForFormat<br/>L0 nominale / L1 3->2 / L2 conditional]
    G --> H[tryExecuteSinglePipelineSpec]
    H --> H1[buildMetconConstraints]
    H1 --> H2[filterMetconCandidatesWithDiagnostics<br/>HardFilter: LegacyMetconProtocolType]
    H2 --> H3[adaptMetconCandidatePools<br/>& resolveCardioPolicy]
    H3 --> H4[EMOM Plan / prefilterBuildableCandidates<br/>& generateCandidateSpaceWithDiagnostics]
    H4 --> H5[buildValidationWindow<br/>sliceToMaxCount: false]
    H5 --> H6[assembleAndValidateCandidate<br/>+ validationCache.validate]
    H6 --> H7[Budget check: used++ solo su !cacheHit]
    H7 --> H8[Stage 10: scoreComposition 5 assi<br/>& selectScoredComposition Pareto]
    H8 --> H9[Stage 11: Explainability<br/>& finalizedMetcon]
    H9 --> I[Post-loop: evaluateProtocolProfileCoherence]
    I --> J[Output: GeneratedMetcon]
    J --> K1[toMetconResultLog<br/>non copia intervalSequence]
    J --> K2[toMetconConfig<br/>durationSec = gen.timeCapSec,<br/>non copia intervalSequence]
    J -. Punto d'innesto R5.2.2<br/>preferredType='interval' .-> X[composeIntervalSequence<br/>metconIntervalComposer.ts]
```

---

## 5. Analisi del Composer `metconIntervalComposer.ts`

**`FATTO VERIFICATO`** (`src/utils/metconIntervalComposer.ts:63–127`, `:643`):

- **Input (`IntervalComposerInput`, `:92–102`):**
  - `functionalCandidates: readonly IntervalComposerCandidate[]`
  - `cardioCandidates?: readonly IntervalComposerCandidate[]`
  - `seed: string | number`
  - `options?: MetconIntervalOptions` (`src/types/metconEngine.ts`, incl. `repeatMode`, `restMode`, `rounds`, `stationRoundsByVariantId`, `restAfterSec`, `restAfterByVariantId`, `restAfterSequenceSec`, `restBetweenRoundsSec`, `includeFinalRest`, `desiredDurationSec`, `timeCapSec`, `prescriptionUnitMode`)
  - `profile?: ConditioningProfileRuleSet | null`
  - `intensity?: MetconIntensityLevel | null`
  - `sourceVariants?: readonly ExerciseVariant[]`
  - `generationMetadata?: MetconGenerationMetadata`
  - `preserveInputOrder?: boolean`
- **Elemento candidato (`IntervalComposerCandidate`, `:78–90`):** `variantId`, `name`, `primaryPattern`, `prescriptions`, `isCardio?`, `allowedFormats?: readonly MetconProtocolType[]`, `eligibility?`, `eligibilityRestrictions?`, `note?`, `movement?`, `variant?`.
  - **Osservazione chiave (`FATTO VERIFICATO`):** `IntervalComposerCandidate.allowedFormats` accetta già `readonly MetconProtocolType[]` (include `'interval'`), mentre `MetconCandidate.allowedFormats` (`metconCandidateAdapter.ts:44`) accetta solo `LegacyMetconProtocolType[]`.
- **Output successo (`IntervalComposerSuccess`, `:104–115`):**
  - `intervalSequence: MetconIntervalSequenceSpec`
  - `executionPlan: IntervalExecutionPlan`
  - `durationSummary: MetconIntervalDurationSummary`
  - `timingContract: MetconTimingContract`
  - `temporalFeasibility: IntervalTemporalFeasibilityReport`
  - `stationOrderingApplied: 'pattern_alternated' | 'canonical_fallback' | 'explicit_order'`
  - `profileCoherenceDiagnostic?: IntervalProfileCoherenceDiagnostic`
  - `generationMetadata?: MetconGenerationMetadata`
  - `diagnostics: readonly string[]`
- **Output errore (`IntervalComposerFailure`, `:117–123`) e codici (`IntervalComposerErrorCode`, `:63–71`):**
  - `'invalid_composer_input'`
  - `'candidate_incompatible'`
  - `'prescription_unit_unavailable'`
  - `'missing_rounds_or_duration'`
  - `'station_composition_failed'`
  - `'unsupported_temporal_target'`
  - `'interval_plan_validation_failed'`
  - `'profile_format_incompatibility'`
- **Mapping da `MetconCandidate` / `CandidateTuple` (`DEDUZIONE ARCHITETTURALE`):**
  - Un adattatore puro `toIntervalComposerCandidate(candidate: MetconCandidate): IntervalComposerCandidate` può mappare `tuple.functionals` e `tuple.cardio` senza duplicare logica di catalogo.
  - Il composer gestisce già `N >= 1` stazioni, ordinamento deterministico con alternanza di `primaryPattern` (`orderCandidatesDeterministically`, `:427`), e validazione interna tramite `buildIntervalExecutionPlan()` (R4) e contratto di durata (R5.1).
  - **Gap di adattamento:** (1) `MetconCandidate.allowedFormats` è ristretto a `LegacyMetconProtocolType`; (2) `metconGenerator.ts` non costruisce `IntervalComposerInput` né gestisce `IntervalComposerFailure` nella diagnostica di fallback/rifiuto; (3) `composeIntervalSequence()` esegue già `validateIntervalSequence()`/`buildIntervalExecutionPlan()` internamente, quindi la pipeline non deve rieseguirli in modo ridondante.

---

## 6. Analisi del Catalogo e Hard Filter

### 6.1 Bottleneck di tipo P0: `LegacyMetconProtocolType` vs `'interval'`

**`FATTO VERIFICATO`:**

| Simbolo | File:Riga | Tipo attuale | Include `'interval'`? |
|---|---|---|---|
| `LegacyMetconProtocolType` | `src/types/workout.ts:349` | 6 formati legacy (`amrap`, `for_time`, `emom`, `tabata`, `rounds_cap`, `custom`) | NO |
| `MetconProtocolType` | `src/types/workout.ts:360` | `LegacyMetconProtocolType \| 'interval'` | SÌ |
| `MetconEngineFormat` | `src/types/metconEngine.ts:51` | alias di `LegacyMetconProtocolType` | NO |
| `MetconExerciseMetadata.allowedFormats` | `src/types/workout.ts:185` | `LegacyMetconProtocolType[]` | NO |
| `ResolvedMetconMovementSemanticSnapshot.allowedFormats` | `src/types/workout.ts:279` | `LegacyMetconProtocolType[]` | NO |
| `VALID_ALLOWED_FORMATS` | `src/utils/metconSemanticSnapshot.ts:76` | `new Set<LegacyMetconProtocolType>(METCON_FORMAT_TYPES)` | NO |
| `MetconSupportedGeneratorFormat` | `src/utils/metconGenerator.ts:105` | `'amrap' \| 'for_time' \| 'emom'` | NO |
| `MetconProtocolProfileCoherenceReport.selectedFormat` | `src/types/metconEngine.ts:661` | `MetconEngineFormat` | NO |
| `MetconHardFilterContext.format` / `ResolvedMetconHardPolicy.format` / `MetconCandidate.allowedFormats` / `MetconCandidateFilterOptions.format` | `metconHardFilter.ts`, `metconCandidateAdapter.ts` | `LegacyMetconProtocolType` | NO |
| `VALID_FORMAT_SET` (`normalizeMetconGenerationRequest`) | `src/utils/metconProfiles.ts:531–544` | `MetconEngineFormat` | NO |

### 6.2 `src/data/defaultVariants.ts` e le 4 varianti `specific_formats_only`

**`FATTO VERIFICATO`** (`grep` su `src/data/defaultVariants.ts`):

- **Zero** varianti dichiarano `'interval'` in `allowedFormats`.
- **4 varianti** dichiarano `eligibility: 'conditional'` + `eligibilityRestrictions: ['specific_formats_only']` con `allowedFormats` che esclude `'interval'`:
  - Riga `824–825`: `allowedFormats: ['emom', 'rounds_cap']`
  - Riga `906–907`: `allowedFormats: ['tabata', 'emom']`
  - Riga `2082–2083`: `allowedFormats: ['emom', 'amrap', 'rounds_cap']`
  - Riga `2256–2257`: `allowedFormats: ['emom', 'tabata', 'rounds_cap']`
- **`isVariantMetconAutoEligible`** (`src/utils/metconCatalog.ts:736–756`): se `options.format` è valorizzato e `allowedFormats` è non vuoto, restituisce `allowedFormats.includes(options.format)`. Quindi per qualsiasi variante con `allowedFormats` esplicito e non vuoto, passare `format: 'interval'` senza aggiornare la politica la **escluderebbe automaticamente**; mentre le varianti **senza** `allowedFormats` esplicito risulterebbero ammesse (salvo altri vincoli hard).

### 6.3 Accoppiamento critico S1-R (`VALID_ALLOWED_FORMATS`) e `catalogFingerprint`

**`FATTO VERIFICATO`**:
- `buildMetconMovementSemanticSnapshot` (`src/utils/metconSemanticSnapshot.ts:150–187`, spec. `:176–179`) copia `normalized.metadata?.allowedFormats` direttamente nello snapshot risolto con `formulaVersion: 1`.
- `validateMetconMovementSemanticSnapshot` (`src/utils/metconSemanticSnapshot.ts:362–372`) **rifiuta** qualsiasi valore in `allowedFormats` non presente in `VALID_ALLOWED_FORMATS` (i soli 6 valori legacy), bloccando l'importazione di Backup V2!
- `ALLOWED_RESOLVED_SNAPSHOT_KEYS` (`src/utils/metconSemanticSnapshot.ts:192–214`) è una allowlist chiusa: qualunque nuova chiave nello snapshot con `formulaVersion: 1` verrebbe rigettata da `validateMetconMovementSemanticSnapshot` (`:260–267`).
- `computeMetconReferenceCatalogFingerprint` (`src/utils/metconCandidateAdapter.ts:500–514`, versione 2) include i metadati di catalogo: alterare `allowedFormats` nel catalogo **modifica il `catalogFingerprint`**.

**`DEDUZIONE ARCHITETTURALE` (Rischio P0):**
Inserire `'interval'` direttamente in `defaultVariants.ts` senza decidere la strategia snapshot/catalogo romperebbe la validazione S1-R e Backup V2 per ogni movimento salvato. Al tempo stesso, per preservare la compatibilità storica (nessuna riscrittura degli snapshot `formulaVersion: 1` salvati), occorre una **decisione esplicita dell'utente** (Sezione 17, D1) tra:
1. mantenere `allowedFormats` / snapshot `formulaVersion: 1` **strettamente legacy** e far sì che l'hard filter di `'interval'` applichi le regole di eleggibilità senza aggiungere `'interval'` a `allowedFormats` (con eventuali varianti `specific_formats_only` trattate come escluse di default da `'interval'` fino a opt-in esplicito);
2. introdurre un nuovo campo opt-in di metadati catalogo (es. fuori da `formulaVersion: 1`, lasciando invariato S1-R per i record esistenti);
3. estendere `allowedFormats` a `MetconProtocolType` con bumping esplicito di `formulaVersion` / migrazione retrocompatibile della validazione S1-R (impatto elevato su Backup V2 e fingerprint).

**`RACCOMANDAZIONE`:** Opzione 1 (impatto minimo, zero rotture S1-R, zero cambiamento retroattivo a `defaultVariants.ts` e `catalogFingerprint`, conservazione rigorosa delle 16 varianti conditional e delle 4 varianti `specific_formats_only`).

### 6.4 Approfondimento Quantitativo D1-A sul Catalogo Reale (`src/data/defaultVariants.ts`)

**`FATTO VERIFICATO`** (calcolato staticamente in modalità read-only importando `INITIAL_EXERCISE_VARIANTS`, `normalizeVariantMetconMetadata`, `hasCompleteMetconEquipmentMetadata` e `isVariantMetconAutoEligible` tramite `npx tsx -e`, senza modificare alcun file):

#### Tabella 1 — Partizione disgiunta del catalogo (somma esatta = `101`, zero doppi conteggi)

| # | Categoria (mutuamente esclusiva) | Conteggio | Note / dettaglio verificato |
|---|---|---:|---|
| 1 | Varianti totali in `INITIAL_EXERCISE_VARIANTS` | **101** | Totale catalogo corrente |
| 1a | Varianti archiviate (`isArchived === true`) | **0** | Nessuna |
| 1b | `not_eligible` (tutte prive di metadati equipaggiamento completi) | **28** | `incompleteNorm = 0`, `missingEquip = 28`, `completeAndEquip = 0` |
| 1c | `conditional` con `specific_formats_only` | **4** | `goblet_squat_pausa`, `plank_isometrico`, `floor_press_manubri`, `air_squat_fermo` — tutte con `allowedFormats` esplicito privo di `'interval'` |
| 1d | `conditional` con altri `allowedFormats` espliciti (senza `specific_formats_only`) | **12** | `front_squat`, `stacco_manubri`, `stacco_rumeno_manubri`, `power_clean_bilanciere`, `kb_snatch`, `stacco_terra_bilanciere`, `push_press_bilanciere`, `handstand_pushup`, `clean_and_jerk_bilanciere`, `overhead_squat`, `snatch_bilanciere`, `muscle_up` — tutte prive di `'interval'` |
| 1e | `conditional` senza `allowedFormats` esplicito | **0** | Tutte le 16 `conditional` dichiarano `allowedFormats` esplicito |
| 1f | `eligible` con `allowedFormats` esplicito privo di `'interval'` | **14** | **Escluse da D1-A:** 7 cardio classici (`vogatore_metcon`, `skierg`, `tapis_roulant`, `curved_treadmill`, `air_runner`, `tapis_salita_camminata`, `corsa_libera`) + 7 funzionali (`thruster_bilanciere`, `devil_press`, `dball_carry`, `man_makers_db`, `farmer_walk`, `farmer_walk_suitcase`, `farmer_walk_rack`) |
| 1g | `eligible` senza `allowedFormats` — funzionali (potenzialmente eleggibili D1-A) | **40** | Tutte con `prescriptions` presenti e valide |
| 1h | `eligible` senza `allowedFormats` — cardio (potenzialmente eleggibili D1-A) | **3** | `air_bike`, `shuttle_run_metcon`, `jump_rope_du` |
| — | **Somma di controllo partizione (`1a..1h`)** | **101** | `0 + 28 + 4 + 12 + 0 + 14 + 40 + 3 = 101` |

#### Tabella 2 — Rilevazioni trasversali non disgiunte (esplicite per evitare doppi conteggi)

| Metrica trasversale | Conteggio | Confronto / contesto |
|---|---:|---|
| Varianti con `allowedFormats` esplicito non vuoto | **30** | `4` (1c) + `12` (1d) + `14` (1f); nessuna contiene `'interval'` |
| Varianti con `allowedFormats` array vuoto `[]` | **0** | Nessuna |
| Varianti con `allowedFormats === undefined` | **71** | `28` (1b `not_eligible`) + `40` (1g) + `3` (1h) |
| `isVariantMetconAutoEligible(v, { format: 'amrap' / 'emom' / 'for_time' })` | **57** | Per ciascuno dei 3 formati legacy (`allowConditional: false`) |
| `isVariantMetconAutoEligible(v, {})` / `{ allowConditional: true }` | **57 / 73** | Senza filtro formato |
| `isVariantMetconAutoEligible(v, { format: 'interval' })` | **43** | `40` funzionali + `3` cardio (`-14` rispetto ai formati legacy) |
| `isVariantMetconAutoEligible(v, { format: 'interval', allowConditional: true })` | **43** | **0 varianti conditional sbloccate**, perché tutte e 16 hanno `allowedFormats` esplicito senza `'interval'` |

#### Distinzione dei livelli di eleggibilità sulle 43 varianti potenzialmente eleggibili D1-A (`FATTO VERIFICATO`)

1. **Eleggibilità teorica (statica D1-A):** **43 varianti** (`40` funzionali + `3` cardio). Tutte possiedono `prescriptions` (`ripetizioni`: 42 occorrenze, `metri`: 3, `secondi`: 3, `calorie`: 1; 3 varianti hanno prescrizione in `'secondi'`). `technicalComplexity`: `beginner` 24, `intermediate` 19. `jointImpact`: `low` 29, `moderate` 9, `high` 5.
2. **Eleggibilità condizionata da `inventory`, `environment`, `bodyweightOnly`, `userLevel`, `excludeHighImpactPostFatigue` (dipende dai parametri utente a runtime):**
   - `loadMode`: `none` 19, `required` 21, `optional` 3 (in modalità `bodyweightOnly: true` il pool teorico si riduce al massimo a **19** varianti).
   - `environmentRequirements`: `[]` 38, `['linear_space']` 3, `['elevated_surface']` 1, `['wall_target']` 1.
   - `equipmentRequirements` vuoti (`[]`, zero attrezzatura): **9** varianti totali (`push_up`, `push_up_piedi_rialzati`, `sit_up`, `shuttle_run_metcon`, `hand_release_pushup`, `v_up`, `air_squat`, `burpees_classici`, `affondi_corpo_libero`).
   - Combinazione `loadMode === 'none'` + `equipmentRequirements = []` + `environmentRequirements = []`: **7** varianti funzionali e **0 varianti cardio** (`shuttle_run_metcon` richiede `linear_space`, `air_bike` richiede `air_bike`, `jump_rope_du` richiede `corda`).
   - `equipmentRequirements` distinti sulle 43 varianti: **12** set distinti.
3. **Eleggibilità effettiva in generazione:** **non determinabile staticamente** perché dipende da `inventory` utente, `contextAnalysis`, `userLevel`, `bodyweightOnly`, `excludeHighImpactPostFatigue`, `excludedRedundancyGroups`, `cardioPolicy` e unità richiesta da `intervalOptions.prescriptionUnitMode`. Per verificarla occorre eseguire i test mirati di `filterMetconCandidatesWithDiagnostics` e `generateRandomMetcon` su profili inventory rappresentativi (da eseguire in `R5.2.2-B` / `R5.2.2-F`).

#### Riutilizzo di `isVariantMetconAutoEligible()` e `evaluateMetadataAgainstHardPolicy()` (`FATTO VERIFICATO`)

- `isVariantMetconAutoEligible()` (`src/utils/metconCatalog.ts:736–756`) **può** essere riusata come semantica coerente con D1-A (allargando la firma di `options.format` da `LegacyMetconProtocolType` a `MetconProtocolType`), perché:
  - rifiuta `eligibility === 'not_eligible'` (`:746`);
  - rifiuta `eligibility === 'conditional'` salvo `allowConditional === true` (`:747–749`);
  - quando `options.format` è valorizzato e `allowedFormats` è non vuoto, restituisce `allowedFormats.includes(options.format)` (`:751–753`) → esclude automaticamente sia le 14 `eligible` con `allowedFormats` legacy sia tutte le 16 `conditional` (incluse le 4 `specific_formats_only`).
- `evaluateMetadataAgainstHardPolicy()` (`src/utils/metconHardFilter.ts:883–970`, spec. `:928–942`) applica **già** la medesima regola fail-closed: se `policy.format` è valorizzato e `effectiveAllowedFormats` è non vuoto, esclude con `'format_incompatible'` (`:928–934`); e per `'specific_formats_only'` esclude anche se `allowedFormats` mancasse (`:936–942`). Non occorre alcun bypass né ramo permissivo ad hoc.
- **Nota sul conteggio conditional storico:** nelle linee precedenti si citava «11 varianti conditional» come riferimento storico di B1B/B1C; nel catalogo live corrente `defaultVariants.ts` sono presenti **16** varianti con `eligibility: 'conditional'` (di cui **4** con `specific_formats_only`), tutte con `allowedFormats` esplicito senza `'interval'`. Quindi con D1-A **0** di quelle 16 varianti possono entrare in `'interval'`, nemmeno con `allowConditional: true`.

#### Valutazione conclusiva su sufficienza del catalogo D1-A (`DEDUZIONE ARCHITETTURALE` + `RACCOMANDAZIONE`)

- **Sufficienza per validare R5.2.2 (integrazione tecnica senza rotture S1-R):** **SÌ.** 43 varianti (`40` funzionali su tutti i pattern principali + `3` cardio con prescrizioni variegate `calorie`/`metri`/`ripetizioni`/`secondi`) sono tecnicamente sufficienti per testare e usare l'integrazione end-to-end preservando `formulaVersion: 1` e `catalogFingerprint`.
- **Limite funzionale noto e documentato per R5.3 / fase catalogo dedicata:** l'esclusione delle **7 varianti cardio più iconiche** (`vogatore_metcon`, `skierg`, `tapis_roulant`, `curved_treadmill`, `air_runner`, `tapis_salita_camminata`, `corsa_libera`) e di **7 funzionali classici** (`thruster_bilanciere`, `devil_press`, `farmer_walk*`, ecc.) rappresenta un compromesso di prodotto sensibile — soprattutto per **INTERVAL mono-cardio**, dove un utente con vogatore o corsa ma senza `air_bike`/`corda`/`linear_space` non vedrebbe stazioni cardio ammesse finché non verrà aperta una fase esplicita di aggiornamento catalogo/snapshot.
- **Raccomandazione:** confermare **D1-A** per chiudere **R5.2.2** in sicurezza (zero rotture Backup V2/S1-R) e registrare come debito di prodotto esplicito per una futura fase dedicata l'ammissione controllata delle 14 varianti `eligible` oggi escluse da `allowedFormats` legacy.

---

## 7. Analisi Validazione (`metconValidation.ts`) e `validationCache`

### 7.1 Incompatibilità attuali in `validateGeneratedMetcon()`

**`FATTO VERIFICATO`** (`src/utils/metconValidation.ts:159–443`):

| Regola attuale | Riga | Compatibilità con `'interval'` |
|---|---|---|
| Rifiuta `type` diverso da `'amrap' \| 'for_time' \| 'emom'` | `:173–179` | **Incompatibile** — va estesa con ramo dedicato `'interval'` |
| Richiede `durationMin > 0` finito | `:187–189` | **Incompatibile** se `'interval'` è `not_evaluable` o `partially_evaluable` senza durata prescritta |
| Richiede `timeCapSec > 0` finito | `:191–193` | **Incompatibile** se l'utente non ha prescritto `timeCapSec` (nessun sentinel `0`) |
| `timeCapSec === durationMin * 60` | `:195–216` | Già condizionato da `requiresDurationEqualsTimeCap` per `amrap`/`emom` e legacy `for_time`; non va applicato a `'interval'` |
| `context.requestedDurationMin` deve uguagliare `candidate.durationMin` | `:218–227` | **Incompatibile** con `desiredDurationSec` in secondi (es. `45s`, `90s`, `330s`); serve ramo dedicato basato su `intervalOptions.desiredDurationSec` / `timingContract` |
| `functionalMovements.length < 2` e `allMovements.length < 2` | `:229–234` | **Incompatibile** con `metconIntervalComposer.ts` che ammette `N >= 1` stazione |
| `cardioMovement` obbligatoriamente all'indice `0` di `allMovements` | `:236–254`, `:422–427` | **Incompatibile** con l'ordinamento a stazioni alternate per `primaryPattern` del composer (la stazione cardio può trovarsi a qualsiasi indice!) |
| Uniqueness `variantId`, `redundancyGroup`, `evaluateCandidateHardConstraints` | `:387–437` | **Compatibile**, previa estensione di `hardFilterContextForCandidate.format` al tipo `'interval'` |

### 7.2 Chiave canonica `buildCanonicalMetconValidationKey()` e rischio collisioni

**`FATTO VERIFICATO`** (`src/utils/metconGenerator.ts:560–672`):
- La chiave corrente serializza: `status`, `type`, `durationMin`, `timeCapSec`, `targetRounds`, `emomMode`, `emomIntervalSec`, `emomTotalIntervals`, `requestedDurationMin`, `expectedFormat`, `expectedEmomMode`, `expectedEmomIntervalSec`, `cardioPolicy`, `hardFilterFormat`, `effectiveAllowConditional`, più `cardioMovement`, `functionalMovements`, `allMovements` e contesto varianti/inventory/contextAnalysis.
- **NON include** `intervalSequence` né alcun campo di `intervalOptions` (`repeatMode`, `restMode`, `rounds`, `stationRoundsByVariantId`, `restAfterSec`, `restAfterByVariantId`, `restAfterSequenceSec`, `restBetweenRoundsSec`, `includeFinalRest`, `desiredDurationSec`, `timeCapSec`, `prescriptionUnitMode`).

**`DEDUZIONE ARCHITETTURALE` (Rischio P0):**
Senza estendere la chiave canonica (`v2|...` oppure sezione `interval:{...}` inclusa solo per `type === 'interval'` / `expectedFormat === 'interval'` per non rompere test legacy sulla forma della chiave), due sequenze `interval` con stessi movimenti ma diversi recuperi, round, `repeatMode`, `restMode`, `includeFinalRest` o `desiredDurationSec` produrrebbero la **stessa chiave** e subirebbero una **falsa collisione in `validationCache`** (riutilizzando un esito `ok: true` o `ok: false` sbagliato).

**`RACCOMANDAZIONE`:**
- Includere nella chiave canonica (quando `candidate.type === 'interval'` o `context.expectedFormat === 'interval'`): serializzazione canonica completa di `candidate.intervalSequence` e di `context.expectedIntervalOptions` (tutti i campi di `MetconIntervalOptions`).
- Preservare la chiave `v1|...` inalterata per `amrap`, `for_time`, `emom` così da garantire zero regressioni sui test esistenti di cache/determinismo.

---

## 8. Analisi Budget Globale `64`

**`FATTO VERIFICATO`** (`src/utils/metconGenerator.ts:103, 785–809, 2170–2192, 2487–2544`):
- `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` è istanziato **una sola volta per chiamata** a `generateRandomMetcon` ed è condiviso tra tutti i formati e tutti i livelli di fallback (L0/L1/L2).
- `validationBudget.used` viene incrementato **solo se `!cacheHit`** (`:2188–2192`).
- `ValidationBudgetState` (`:785–794`) tipizza `attemptsByFormat`, `rejectedByFormat`, `attemptedFormats`, `skippedFormatsDueToBudget` con `MetconSupportedGeneratorFormat` (che oggi esclude `'interval'`).

**Rischio di doppia validazione / lavoro sprecato:**
- `composeIntervalSequence()` chiama già `buildIntervalExecutionPlan()` (R4) e la validazione temporale (R5.1). Se la pipeline esegue `composeIntervalSequence()` su ogni tupla e poi `validateGeneratedMetcon()` richiama di nuovo `buildIntervalExecutionPlan()`, la CPU raddoppia su ogni tentativo (pur contando un solo `budget.used` su cache miss).
- **Non va mai creato un secondo budget separato per `'interval'`.**

**`RACCOMANDAZIONE`:**
1. Estendere `MetconSupportedGeneratorFormat` (o introdurre il tipo runtime dei formati generabili includendo `'interval'`) in `ValidationBudgetState`.
2. Comporre e validare **una sola volta** per cache miss; passare opzionalmente `precomputedIntervalPlan` (o un token derivato solo internamente da `composeIntervalSequence()`) a `validateGeneratedMetcon()`, lasciando la riesecuzione del planner solo se il validatore viene chiamato standalone da test o terzi.
3. Mantenere rigorosamente il limite globale `64` condiviso.

---

## 9. Analisi Scoring e Selezione Pareto

**`FATTO VERIFICATO`** (`src/utils/metconCompositionScorer.ts:39–53, 120–133`, `src/utils/metconCompositionSelector.ts:64–70, 118, 227–229`):
- Esattamente **5 dimensioni canoniche**: `motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`.
- `totalScore: null` rigorosamente imposto.
- Scoring indipendente dall'ordine di input (`getCanonicalMovements` / `getCanonicalFunctionals` ordinano per `variantId` ASCII).
- Nessuna coercizione di `null` / `'not_applicable'` / `'partially_evaluable'` / `'not_evaluable'` a `0`.
- `metconCompositionSelector.ts:229` verifica **`entry.tuple.functionals.length > 0`** (**ATTENZIONE — rettifica rispetto alla stesura precedente:** questa guardia è compatibile con `>= 1` funzionale, **MA ESCLUDE** le composizioni mono-stazione esclusivamente cardio `functionals: []`, `cardio: c`! Vedi Sezione 9.1).
- `selectCandidateFormatOrder` (`metconGenerator.ts:864–945`) gestisce la selezione automatica del formato quando `preferredType === 'random'` o omesso.

**`DEDUZIONE ARCHITETTURALE`:**
- Il modello di scoring **non richiede alcuna 6ª dimensione** né ripesature o bias per `'interval'`.
- L'ordine sequenziale delle stazioni calcolato da `composeIntervalSequence()` (`primaryPattern` alternato) è ortogonale al vettore Pareto (che è indipendente dall'ordine): si possono valutare le tuple valide nello stesso selettore Pareto a 5 assi senza alterare la logica di scoring.
- La selezione **automatica** di `'interval'` in `selectCandidateFormatOrder` appartiene a **R5.3** (`OD-R5-02`), NON a R5.2.2.

### 9.1 Approfondimento D3 — Percorso Completo INTERVAL Mono-Stazione Cardio

Traccia end-to-end di una composizione con `functionalCandidates = []`, `cardioCandidates = [un candidato cardio valido]`, **1 stazione complessiva**, opzioni temporali valide e seed deterministico:

| # | Stadio | File / funzione / riga | Comportamento attuale (`FATTO VERIFICATO`) | Stato per mono-cardio |
|---|---|---|---|---|
| 1 | `CandidateTuple` | `src/utils/metconSpaceGenerator.ts:23–26, 737–749` | Tipo strutturale `{ functionals: readonly MetconCandidate[]; cardio?: MetconCandidate }`. `makeTuple([], cardio, true)` è **già rappresentabile** a livello di tipo. | OK (tipo) |
| 2 | Generazione spazio candidati | `src/utils/metconSpaceGenerator.ts:891–893, 944–946, 1117–1120` | **BLOCCO 1:** `if (targetFunctionalCount <= 0)` ritorna vuoto (`:891`); `if (validFunctionalsAll.length < targetFunctionalCount)` ritorna vuoto (`:944`); il DFS emette solo quando `currentSelection.length === targetFunctionalCount` (`:1117`). Non esiste emissione di `{ functionals: [], cardio }`. | **BLOCCANTE** |
| 3 | `MetconCandidate` / adapter | `src/utils/metconCandidateAdapter.ts:44, 53` | `allowedFormats` e `filter.format` sono tipizzati `LegacyMetconProtocolType`. `adaptMetconCandidatePools` separa correttamente `cardioCandidates` e `functionalCandidates`. | Richiede estensione tipo (D1) |
| 4 | Hard filter | `src/utils/metconHardFilter.ts:73, 613, 928–942` | Valuta singolarmente ogni variante (cardio incluso) senza richiedere presenza di movimenti funzionali. Bloccato solo dal tipo `LegacyMetconProtocolType`. | Richiede estensione tipo (D1) |
| 5 | Constraint builder | `src/utils/metconConstraintBuilder.ts:254–262` | Propaga `preferredFormat` come vincolo hard senza imporre presenza di funzionali. | Richiede estensione tipo (D5) |
| 6 | Orchestratore pipeline (`targetCount`, prefilter) | `src/utils/metconGenerator.ts:182, 1069, 1291, 1348, 1667, 2278–2284` | **BLOCCO 2:** `functionalCount` ammette solo `2 \| 3` (`:182, 2278–2284`), `targetCount: 2 \| 3` (`:1069`), `if (crBuild.buildable.length > 0 && fnBuild.buildable.length >= targetCount)` (`:1291`), `if (buildableFunctionals.length < targetCount) return insufficient_candidates` (`:1348`). | **BLOCCANTE** |
| 7 | Scoring Pareto (5 dimensioni) | `src/utils/metconCompositionScorer.ts:147, 325, 542–553, 743, 1484–1534` | **NON blocca e NON inventa valori:** con `functionals = []`, `scoreMotorPattern` (`:147`), `scoreMuscleDistribution` (`:325`) e `scoreProfileAffinity` (`:743`) restituiscono `evaluability: 'not_evaluable', score: null`; `scoreJointSpinalStress` (`:542`) e `scoreContextSynergy` (`:1488`) valutano `canonicalAllMovements` (= `[cardio]`). `totalScore` resta `null`, zero coercizioni a `0`! | **OK (nessuna modifica)** |
| 8 | Selettore Pareto | `src/utils/metconCompositionSelector.ts:222–230, 268–314` | **BLOCCO 3:** `structurallyValid` filtra `entry.tuple.functionals.length > 0` (`:229`), **scartando ogni tupla mono-cardio**! Se il filtro venisse esteso a `entry.tuple.functionals.length + (entry.tuple.cardio ? 1 : 0) > 0` solo quando consentito dal chiamante/formato, il selettore saprebbe già gestire sia candidati parzialmente valutabili sia candidati con tutte le dimensioni `not_evaluable` (`:268–314`). | **BLOCCANTE** |
| 9 | Composer + Validatore + Output | `src/utils/metconIntervalComposer.ts:92–102` / `src/utils/metconValidation.ts:229–234, 422–427` / `src/utils/metconGenerator.ts:140–177` | Il composer gestisce già `functionalCandidates: []` + `cardioCandidates: [c]` (`N >= 1`). `validateGeneratedMetcon` blocca oggi `< 2` movimenti (`:229–234`) e impone `cardioMovement` a indice `0`. | Composer OK; validatore/output da aggiornare (D3/D4/D2) |

#### Verdetto Esplicito Mono-Cardio

**`MONO-CARDIO INTERVAL REQUIRES CONTROLLED CHANGE`**

**Motivazione sintetica (`DEDUZIONE ARCHITETTURALE`):** il composer `composeIntervalSequence()` e lo scorer a 5 dimensioni supportano già `functionals: [], cardio: [c]` senza inventare valori né alterare `totalScore: null`. Tuttavia il percorso end-to-end è oggi bloccato in **tre punti puntuali** (oltre a `metconValidation.ts` già tracciato in D3):
1. `metconSpaceGenerator.ts` (`:891, 944, 1117`) non consente `targetFunctionalCount === 0` con `cardioPolicy === 'required'`;
2. `metconCompositionSelector.ts` (`:229`) esclude `entry.tuple.functionals.length === 0`;
3. `metconGenerator.ts` (`:182, 1069, 1291, 1348, 2278–2284`) restringe `functionalCount`/`targetCount` a `2 | 3`.

**Modifica minima e circoscritta richiesta (zero impatto sui formati legacy):**
- `metconSpaceGenerator.ts`: abilitare emissione di `{ functionals: [], cardio }` **solo** quando `targetFunctionalCount === 0 && effectiveCardioPolicy !== 'prohibited'` (preferibilmente dietro opzione esplicita `allowZeroFunctionals?: boolean` default `false`, così tutti i chiamanti legacy mantengono il comportamento identico).
- `metconCompositionSelector.ts`: estendere la guardia di riga `:229` con parametro opzionale `allowCardioOnly?: boolean` (default `false`) → se `true`, ammette `entry.tuple.functionals.length > 0 || entry.tuple.cardio !== undefined`.
- `metconGenerator.ts`: per il solo ramo `type === 'interval'`, permettere `targetCount` `0` (con `cardioPolicy === 'required'` o stazione singola cardio richiesta) / `1` / `2` / `3` senza toccare la validazione `2 | 3` dei formati `amrap`/`for_time`/`emom`.
- **Nota operativa su D1-A:** con D1-A, le stazioni mono-cardio selezionabili da catalogo sono oggi le **3** varianti `air_bike`, `shuttle_run_metcon` e `jump_rope_du` (mentre `vogatore_metcon`, `corsa_libera`, `skierg`, `tapis_roulant` ecc. restano escluse finché non si apre una fase catalogo).
- **Test end-to-end richiesti:**
  1. spazio candidati con `allowZeroFunctionals: true`, `targetFunctionalCount: 0`, `cardioCandidates: [air_bike]` → emette esattamente 1 tupla `{ functionals: [], cardio: air_bike }`; con `allowZeroFunctionals` omesso/`false` → `0` tuple (invarianza legacy);
  2. `scoreComposition` + `selectScoredComposition` con `allowCardioOnly: true` → seleziona la tupla mono-cardio, `motorPattern`/`muscleDistribution`/`profileAffinity` restano `not_evaluable` con `score: null`, `totalScore: null`, zero coercizioni a `0`; con `allowCardioOnly` omesso/`false` → esclusa (invarianza legacy);
  3. `generateRandomMetcon({ preferredType: 'interval', cardioPolicy: 'required', ... })` con solo cardio valido → output `complete`, deterministico, validato da `validateGeneratedMetcon` e compatibile con `buildIntervalExecutionPlan()`.

---

## 10. Analisi Contratti di Output

**`FATTO VERIFICATO`:**
- `GeneratedMetcon` (`src/utils/metconGenerator.ts:140–177`): ha `durationMin: number` e `timeCapSec: number` non opzionali; **non** espone `intervalSequence`, `timingContract`, `durationSummary`, `temporalFeasibility`, `stationOrderingApplied`, `profileCoherenceDiagnostic`.
- `toMetconResultLog` (`:2777–2813`) e `toMetconConfig` (`:2818–2852`) non propagano `intervalSequence` (obbligatoria per `type === 'interval'` secondo Backup V2: `backupService.ts:1367–1369` e `:1731–1735`!).
- `toMetconConfig` assegna `durationSec: gen.timeCapSec` (`:2832`), e `MetconConfig.durationSec` (`src/types/workout.ts:366`) è `number` obbligatorio, validato come `isNonNegativeFinite` in `backupService.ts:1354` (e `WorkoutSessionLog.durationSec` in `:1659`).
- `MetconGenerationMetadata` validato in `backupService.ts:780–806` richiede esattamente i 5 campi: `engine`, `rulesVersion`, `seed`, `seedOrigin`, `catalogFingerprint`. Non va inquinato con metadati specifici di composizione senza necessità.
- I consumer UI principali (`src/components/MetconGeneratorModal.tsx:809–812, 1114`, `src/components/MetconCustomizerModal.tsx:960–961`, `src/components/RoutinesView.tsx:231`) assumono oggi `durationMin` e `timeCapSec` numerici positivi!

**`DEDUZIONE ARCHITETTURALE` (Rischio P0 — divieto sentinel `0`):**
Per un INTERVAL `not_evaluable` o `partially_evaluable` privo di `timeCapSec` esplicito, `DD-R5.2-06` vieta di inventare un sentinel `0` o una durata fittizia. Tuttavia:
- `GeneratedMetcon.durationMin` / `timeCapSec` sono `number` obbligatori;
- `MetconConfig.durationSec` è `number` obbligatorio (`>= 0`) in Backup V2.

Per questo punto è obbligatoria una **decisione esplicita dell'utente** (Sezione 17, D2).

### 10.1 Specifica Dettagliata della Proposta D2 (Contratti, Nullability, Guardia di Persistenza, Consumer)

**`RACCOMANDAZIONE`** (nessuna modifica a `BACKUP_SCHEMA_VERSION = 2` né a `MetconConfig.durationSec` persistente):

1. **Quali tipi cambiano (solo contratti in-memory di generazione, NON persistenti):**
   - `GeneratedMetcon` (`src/utils/metconGenerator.ts:140–177`):
     - `durationMin: number | null` (`null` consentito **solo** per `type === 'interval'` quando non esiste una durata totale deterministica né una durata prescritta);
     - `timeCapSec: number | null` (`null` consentito **solo** per `type === 'interval'` quando non è stato prescritto alcun cap esplicito — **mai** riempito copiando la durata totale o con `0`);
     - nuovi campi opzionali effimeri: `intervalSequence?: MetconIntervalSequenceSpec`, `timingContract?: MetconTimingContract`, `intervalDurationSummary?: MetconIntervalDurationSummary`, `temporalFeasibility?: IntervalTemporalFeasibilityReport`, `stationOrderingApplied?: IntervalStationOrderingApplied`, `intervalProfileCoherenceDiagnostic?: IntervalProfileCoherenceDiagnostic`, `isPersistableToRoutine?: boolean`, `persistenceBlockReason?: string`.
   - **Invarianti legacy preservate:** per `amrap`, `for_time`, `emom` (in `validateGeneratedMetcon` e a livello di type guard `isLegacyGeneratedMetcon` o discriminated check) `durationMin` e `timeCapSec` restano obbligatoriamente numeri finiti `> 0`.
2. **Distinzione errore di composizione vs risultato generato non persistibile:**
   - Una composizione `interval` valida con stazioni a ripetizioni/distanza senza `timeCapSec` **non è un errore di composizione**: `generateRandomMetcon()` restituisce `status: 'complete'` con `durationMin: null` / `timeCapSec: null` (o con `durationMin` valorizzato solo se `durationSummary.totalDurationSec` è deterministico/completo), `isPersistableToRoutine: false` e `persistenceBlockReason` esplicito.
   - Una durata minima conosciuta (`deterministicKnownDurationSec` in presenza di stazioni non valutabili in secondi) **non** viene mai promossa a durata totale né a `MetconConfig.durationSec`.
3. **Dove e come viene applicata la guardia di persistenza:**
   - **`toMetconConfig(gen, variants)`** (`src/utils/metconGenerator.ts:2818–2852`):
     - per `gen.type === 'interval'`:
       - verifica presenza di `gen.intervalSequence` (altrimenti lancia errore esplicito);
       - calcola `persistedDurationSec` esclusivamente da `gen.intervalDurationSummary?.exactTotalDurationSec` (se durata totale deterministica e completa) **oppure** da `gen.timeCapSec` (se cap esplicito `> 0`);
       - se **nessuno** dei due è disponibile → **rifiuta la persistenza con errore esplicito** (nessun sentinel `0`, nessun cast silenzioso);
       - propaga `timeCapSec: gen.timeCapSec ?? undefined` (non inventa mai un `timeCapSec` dalla durata totale).
   - **`toMetconResultLog(gen, variants)`** (`src/utils/metconGenerator.ts:2777–2813`):
     - clona `intervalSequence` (obbligatoria per Backup V2 in `:1731–1735`), **non** crea `intervalState`, propaga `timeCapSec: gen.timeCapSec ?? undefined`.
4. **Consumer UI esistenti (`FATTO VERIFICATO`):**
   - `src/components/MetconGeneratorModal.tsx:809–812, 1114` e `src/components/MetconCustomizerModal.tsx:960–961` leggono oggi `durationMin` e `timeCapSec` come `number`.
   - **Nota:** in `R5.2.2` non si introducono modifiche UX o chip dinamici (appartenenti a R5.3). Eventuali guardie TypeScript minime sui consumer (`!== null`) si eseguono esclusivamente in `R5.2.2-E` se `GeneratedMetcon` espone `number | null`, lasciando invariata la UI per i formati legacy. (In alternativa, per isolare totalmente i consumer fino a R5.3, `GeneratedMetcon` potrebbe essere modellato come unione discriminata `LegacyGeneratedMetcon | IntervalGeneratedMetcon` — scelta implementativa dettagliata da fissare al momento di approvare D2.)
5. **Preservazione Backup V2:** `BACKUP_SCHEMA_VERSION = 2`, `MetconConfig.durationSec` (`src/types/workout.ts:366`, validato `isNonNegativeFinite` in `backupService.ts:1354`) e `MetconGenerationMetadata` (5 campi) restano **totalmente invariati**.

---

## 11. Analisi Runtime R4

**`FATTO VERIFICATO`:**
- Il composer R5.2.1 produce già un `MetconIntervalSequenceSpec` validato con `buildIntervalExecutionPlan()` (`src/utils/intervalEngine.ts`).
- `backupService.ts` valida già `MetconConfig.intervalSequence` (`:1366–1374`) e `MetconResultLog.intervalSequence` + `intervalState` (`:1730–1750`) riusando `validateAndPlanMetconIntervalSequenceStrict()` e `validateMetconIntervalStateStrict()`.
- **Zero modifiche richieste a `src/utils/intervalEngine.ts`**, a condizione che `toMetconConfig` e `toMetconResultLog` propaghino `intervalSequence` fedelmente (clonata, priva di mutazioni) e non creino `intervalState` fittizi alla generazione (stato di esecuzione creato solo a runtime).

---

## 12. Analisi Backup V2 e Persistenza

**`FATTO VERIFICATO`** (`src/utils/backupService.ts`):
- `BACKUP_SCHEMA_VERSION = 2` (`:82`), `LEGACY_V1_BACKUP_SCHEMA_VERSION = 1` (`:83`).
- `migrateBackupV1ToV2` (`:2485`) rifiuta esplicitamente payload V1 con `type === 'interval'`, `intervalSequence` o `intervalState` (`:2445–2474`) e non inventa mai campi INTERVAL su record legacy (`:2483`).
- `validateMetconConfig` (`:1347–1392`):
  - richiede `isNonNegativeFinite(value.durationSec)` (`:1354`);
  - richiede `intervalSequence` obbligatoria quando `type === 'interval'` (`:1366–1374`) e la vieta sugli altri tipi (`:1375–1380`);
  - valida `generationMetadata` con esattamente i 5 campi canonici (`:780–806`, `:1384–1390`).
- `validateMetconResultLog` (`:1705–1789`):
  - richiede `intervalSequence` obbligatoria per `type === 'interval'` (`:1730–1742`);
  - valida `intervalState` se presente (`:1743–1750`) e coerenza con `completionRecord` (`:1253–1292`);
  - vieta `intervalSequence`/`intervalState` sugli altri tipi (`:1751–1764`).
- `validateMetconMovements` (`:751–765`): valida `durationSec` su `MetconMovementItem` se definito (coerenza con unità `'secondi'` e `repsOrDist`).
- **Distinzione netta generazione vs persistenza (`DEDUZIONE ARCHITETTURALE`):** `timingContract`, `intervalDurationSummary`, `temporalFeasibility`, `stationOrderingApplied` e `intervalProfileCoherenceDiagnostic` devono restare **ephemeral/derivati** (non aggiunti a `MetconConfig` né `MetconResultLog` in R5.2.2) per mantenere `BACKUP_SCHEMA_VERSION = 2` inalterato ed evitare campi persistenti superflui.

---

## 13. Matrice dei Rischi

| ID | Severità | Area | Descrizione | Mitigazione proposta |
|---|---|---|---|---|
| R-01 | **P0** | Snapshot S1-R / Backup V2 | Aggiungere `'interval'` a `allowedFormats` in `defaultVariants.ts` rompe `VALID_ALLOWED_FORMATS` (`metconSemanticSnapshot.ts:76, 368`) e invalida snapshot `formulaVersion: 1` e import Backup V2. | Approvare D1 (raccomandata Opzione 1: `allowedFormats` resta legacy, nessun mutamento `defaultVariants.ts` / `formulaVersion: 1`). |
| R-02 | **P0** | `validationCache` | `buildCanonicalMetconValidationKey` (`:560–672`) non serializza `intervalSequence` né `intervalOptions` → false collisioni di cache tra configurazioni INTERVAL diverse con stessi movimenti. | Estendere la chiave canonica per `'interval'` (lasciando invariata `v1\|...` per formati legacy) prima di abilitare la pipeline. |
| R-03 | **P0** | Contratti temporali / sentinel `0` | `GeneratedMetcon.durationMin`/`timeCapSec` e `MetconConfig.durationSec` sono `number` obbligatori; `not_evaluable`/`partially_evaluable` senza `timeCapSec` non possono usare sentinel `0`. | Approvare D2 (es. opzionalità controllata / guardia esplicita negli adapter verso Backup V2). |
| R-04 | **P1** | `metconValidation.ts` | Richiede `>= 2` movimenti (`:229–234`) e `cardioMovement` sempre all'indice `0` (`:236–254, 422–427`), confliggendo con il composer (`N >= 1`, alternanza `primaryPattern`). | Approvare D3 e D4; creare ramo di validazione dedicato per `candidate.type === 'interval'`. |
| R-05 | **P1** | Budget `64` / ridondanza | Chiamare `composeIntervalSequence()` e poi rieseguire `buildIntervalExecutionPlan()` in `validateGeneratedMetcon()` duplica il lavoro computazionale. | Riusare il `plan` precomputato dal composer nel validatore di pipeline senza creare budget separati. |
| R-06 | **P1** | `toMetconConfig` / `toMetconResultLog` | Oggi non copiano `intervalSequence` (`:2777–2852`): qualsiasi salvataggio/attivazione di un `'interval'` generato verrebbe rigettato da Backup V2 (`:1367, 1731`). | Aggiornare entrambi gli adapter nella sottofase `R5.2.2-E` con test round-trip Backup V2. |
| R-07 | **P1** | Consumer UI esistenti | `MetconGeneratorModal.tsx:809–812, 1114` e `MetconCustomizerModal.tsx:960–961` presumono `durationMin`/`timeCapSec` sempre numerici positivi. | Verificare compatibilità tipi TypeScript qualora `durationMin`/`timeCapSec` diventassero nullable/opzionali (senza anticipare UI R5.3). |
| R-08 | **P2** | `catalogFingerprint` | Qualunque modifica ai metadati `defaultVariants.ts` cambia l'hash `fingerprintFormatVersion: 2`. | Evitare modifiche a `defaultVariants.ts` in R5.2.2 (Opzione 1 di D1). |
| R-09 | **P2** | `metconProfiles.ts` | `normalizeMetconGenerationRequest` rifiuta `preferredFormat: 'interval'` (`:531–544`) e `evaluateProtocolProfileCoherence` tipizza `selectedFormat: MetconEngineFormat` (`:661`). | Estendere in modo controllato i contratti per `preferredFormat: 'interval'` esplicito senza abilitare la auto-selezione R5.3. |
| R-10 | **P2** | `specific_formats_only` | Le 4 varianti con `specific_formats_only` non elencano `'interval'`. | Mantenere il blocco conservativo (escluse da `'interval'`) salvo futura decisione esplicita di catalogo. |
| R-11 | **P1** | Mono-cardio D3 | `metconSpaceGenerator.ts` (`:891, 944, 1117`), `metconCompositionSelector.ts` (`:229`) e `metconGenerator.ts` (`:182, 1069, 1291, 1348, 2278–2284`) impediscono oggi `functionals: [], cardio: [c]`. | Applicare le tre guardie opt-in retrocompatibili descritte in Sezione 9.1 (`allowZeroFunctionals`, `allowCardioOnly`, arity `0..3` solo per `'interval'`). |
| R-12 | **P2** | Copertura catalogo D1-A | D1-A esclude 14 varianti `eligible` (7 cardio classici tra cui `vogatore_metcon`, `skierg`, `corsa_libera`, `tapis_roulant` e 7 funzionali) lasciando 3 cardio (`air_bike`, `shuttle_run_metcon`, `jump_rope_du`) e 0 cardio bodyweight senza vincoli ambiente. | Documentare esplicitamente il limite in R5.2.2; pianificare eventuale revisione catalogo/snapshot in una fase dedicata successiva. |

---

## 14. Matrice dei Test (12 Aree Obbligatorie)

File di test esistenti verificati in `src/tests/` (**`FATTO VERIFICATO`**): 44 file matching `metcon|interval|backup`.

| # | Area | Stato | File di test coinvolti / da introdurre |
|---|---|---|---|
| 1 | Contratti formato e `preferredType: 'interval'` | **Da aggiornare / aggiungere** | `metconProfiles.test.ts`, nuovo `metconIntervalPipeline.test.ts` (verifica accettazione esplicita e NON auto-selezione su `'random'`) |
| 2 | Catalogo, hard filter, D1-A (43 ammesse, 14 `eligible` + 16 `conditional` escluse) | **Da aggiornare + invariati** | `metconHardFilter.test.ts`, `m1MetconCatalogEnrichment.test.ts`, `metconSemanticSnapshot.test.ts` (invariant S1-R `formulaVersion: 1`, `allowConditional: true` non sblocca nessuna delle 16 conditional) |
| 3 | Adattamento `MetconCandidate` / `CandidateTuple` → composer (incl. mono-cardio `allowZeroFunctionals`) | **Da aggiungere** | `metconSpaceGenerator.test.ts`, `metconIntervalComposer.test.ts`, nuovo `metconIntervalPipeline.test.ts` |
| 4 | Validazione `validateGeneratedMetcon` (`type='interval'`, `N>=1`, cardio non-index-0, nullability D2) | **Da aggiornare / aggiungere** | nuovo `metconIntervalPipeline.test.ts`, invarianza di `metconTemporalPrescriptionG04.test.ts` e `metconFormatsAndTiming.test.ts` |
| 5 | `validationCache` key & prevenzione collisioni INTERVAL | **Da aggiungere** | `metconGeneratorDeterminism.test.ts` (due opzioni INTERVAL diverse con stessi movimenti → cache miss distinti) |
| 6 | Budget globale `64` e cache hit/miss | **Da aggiungere / verificare** | `metconGeneratorDeterminism.test.ts`, `metconIntervalPipeline.test.ts` (`used <= 64`, nessun budget parallelo) |
| 7 | Scoring Pareto 5 dimensioni (`totalScore: null`, order independence, mono-cardio `allowCardioOnly`) | **Da aggiungere + invariati** | `metconCompositionScorer.test.ts`, `metconCompositionSelector.test.ts` (verifica `not_evaluable`/`score: null` su mono-cardio senza coercizione a `0`) |
| 8 | Determinismo seed / ripetibilità / fallback L0-L1-L2 | **Da aggiungere** | `metconIntervalPipeline.test.ts`, invarianza `metconGeneratorDeterminism.test.ts` |
| 9 | Diagnostica `temporalFeasibility` / `durationSummary` / `timingContract` / `isPersistableToRoutine` | **Da aggiungere** | `metconIntervalPipeline.test.ts`, `metconUiDiagnosticsMapper.test.ts` (guardia esaustiva già verificata in R5.2.1) |
| 10 | Output adapter `toMetconConfig` / `toMetconResultLog` (D2: guardia persistenza, nessun sentinel `0`) | **Da aggiungere** | `metconIntervalPipeline.test.ts` (rifiuto esplicito se privo di durata totale/cap; propagazione corretta se deterministica; separazione da errore di composizione) |
| 11 | Compatibilità runtime R4 (`buildIntervalExecutionPlan`, `intervalState`) | **Invariati + integrazione** | `metconIntervalR4.test.ts`, `metconIntervalIntegrationR42.test.tsx`, round-trip su output generato (incl. mono-cardio) |
| 12 | Compatibilità Backup V2 & migrazione V1→V2 & S1-R | **Invariati + integrazione** | `backupService.test.ts`, `backupContextIntegration.test.tsx` (round-trip `MetconConfig`/`MetconResultLog` generati, rifiuto V1) |

---

## 15. Roadmap Atomica R5.2.2 Riconciliata (Una Sottofase per Prompt ACT)

La sequenza `R5.2.2-A..F` è stata riconciliata per eliminare l'incongruenza precedente su **D2** in `R5.2.2-A`: **D2** NON richiede modifiche di tipo anticipate in `R5.2.2-A` (nessun impatto su `GeneratedMetcon` né sui consumer in A); viene implementata esclusivamente in **`R5.2.2-C`** (validazione nullability/temporal contract) e **`R5.2.2-E`** (adapter di output, guardia di persistenza `toMetconConfig`, eventuali guardie di tipo sui consumer). L'adattamento opt-in per mono-cardio **D3** è collocato in **`R5.2.2-B`** (spazio candidati + selettore Pareto) e **`R5.2.2-C`/`D`** (validatore e arity pipeline). Nessuna sottofase anticipa R5.3.

### `R5.2.2-A` — Contratti Formato e Coerenza Profilo (solo ingresso esplicito)
- **Decisioni necessarie:** **D1, D5** (D2 esplicitamente **NON** richiesta in questa fase; nessuna modifica a `GeneratedMetcon` né ai consumer).
- **Sottofasi precedenti:** nessuna.
- **Obiettivo:** allineare i tipi per accettare `preferredFormat: 'interval'` esplicito e aggiornare `selectedFormat` in `MetconProtocolProfileCoherenceReport`, senza abilitare la auto-selezione (`'random'`).
- **File coinvolti:** `src/types/metconEngine.ts`, `src/utils/metconProfiles.ts`, `src/utils/metconTiming.ts` (solo firma `evaluateProtocolProfileCoherence`).
- **File esplicitamente esclusi:** `src/data/defaultVariants.ts`, `src/utils/metconSemanticSnapshot.ts`, `src/utils/metconGenerator.ts`, `src/components/*`, `src/utils/intervalEngine.ts`, `src/utils/backupService.ts`.
- **Test richiesti:** `metconProfiles.test.ts`, `metconDomainContracts.test.ts`.
- **Criteri di completamento:** `tsc --noEmit` exit `0`, test mirati verdi, `'interval'` non presente tra i formati auto-selezionabili.
- **Condizioni di STOP:** emergere di dipendenze su `defaultVariants.ts`, `formulaVersion: 1` o consumer UI.

### `R5.2.2-B` — Hard Filter, Constraint Builder, Candidate Adapter e Supporto Opt-in Mono-Cardio
- **Decisioni necessarie:** **D1, D3** (se D3 = `N >= 1` mono-cardio incluso).
- **Sottofasi precedenti:** `R5.2.2-A`.
- **Obiettivo:** applicare la politica D1-A (riutilizzo `isVariantMetconAutoEligible` / `evaluateMetadataAgainstHardPolicy`, zero sblocchi conditional o `specific_formats_only`), aggiungere `toIntervalComposerCandidate(candidate: MetconCandidate)`, e introdurre le due guardie opt-in retrocompatibili (`allowZeroFunctionals` in `metconSpaceGenerator.ts`, `allowCardioOnly` in `metconCompositionSelector.ts`).
- **File coinvolti:** `src/utils/metconCatalog.ts` (solo allargamento firma `options.format` se necessario), `src/utils/metconHardFilter.ts`, `src/utils/metconConstraintBuilder.ts`, `src/utils/metconCandidateAdapter.ts`, `src/utils/metconSpaceGenerator.ts`, `src/utils/metconCompositionSelector.ts`.
- **File esplicitamente esclusi:** `src/data/defaultVariants.ts`, `src/utils/metconSemanticSnapshot.ts`, `src/utils/metconCompositionScorer.ts` (le 5 dimensioni restano intatte!), `src/utils/intervalEngine.ts`, `src/utils/backupService.ts`, `src/components/*`.
- **Test richiesti:** `metconHardFilter.test.ts`, `metconConstraintBuilder.test.ts`, `metconCandidateAdapter.test.ts`, `metconSpaceGenerator.test.ts`, `metconCompositionSelector.test.ts` (verifica 43 ammesse / 14+16 escluse sotto D1-A, mono-cardio opt-in con `allowZeroFunctionals`/`allowCardioOnly` e rifiuto quando `false`/omesso).
- **Criteri di completamento:** `catalogFingerprint` invariato, tutte le 16 conditional e le 14 `eligible` con `allowedFormats` legacy escluse, mono-cardio preservato con `totalScore: null` senza coercizione `null -> 0`.
- **Condizioni di STOP:** qualsiasi variazione del `catalogFingerprint`, sblocco di varianti conditional, alterazione dei punteggi legacy.

### `R5.2.2-C` — Validatore `validateGeneratedMetcon`, Chiave `validationCache`, Budget `64` e Contratto D2
- **Decisioni necessarie:** **D2, D3, D4**.
- **Sottofasi precedenti:** `R5.2.2-B`.
- **Obiettivo:** introdurre il ramo di validazione `'interval'` (`N >= 1`, cardio a qualsiasi indice, riuso piano precomputato, nullability D2 senza sentinel `0`, invarianti legacy intatte), estendere `buildCanonicalMetconValidationKey` con `intervalSequence` + `intervalOptions` (preservando `v1|...` per legacy) e aggiornare `ValidationBudgetState` mantenendo il budget globale unico `64`.
- **File coinvolti:** `src/utils/metconValidation.ts`, `src/utils/metconGenerator.ts` (solo tipi `GeneratedMetcon` per D2, `buildCanonicalMetconValidationKey`, `ValidationBudgetState`, tipi condivisi `MetconSupportedGeneratorFormat` o tipo runtime esteso).
- **File esplicitamente esclusi:** `src/data/defaultVariants.ts`, `src/utils/metconSemanticSnapshot.ts`, `src/utils/intervalEngine.ts`, `src/utils/backupService.ts`, `src/utils/metconCompositionScorer.ts`. *(Se la nullability D2 su `GeneratedMetcon` richiede guardie TS immediate sui consumer per mantenere `tsc --noEmit` verde, isolare solo la modifica minima di tipo oppure rinviare il cambio firma pubblica di `GeneratedMetcon` a `R5.2.2-E` usando un'estensione compatibile — raccomandata unione discriminata o aggiornamento sincrono dichiarato in `R5.2.2-E`.)*
- **Test richiesti:** nuovi test mirati su cache key (zero collisioni), budget globale `64`, `validateGeneratedMetcon` per `N=1` mono-cardio e cardio non-index-0, invarianti `durationMin`/`timeCapSec` per `amrap`/`for_time`/`emom`; invarianza `metconGeneratorDeterminism.test.ts`, `metconTemporalPrescriptionG04.test.ts`.
- **Criteri di completamento:** zero false cache hit su opzioni INTERVAL distinte, `budget.used <= 64`, `tsc --noEmit` exit `0`.
- **Condizioni di STOP:** modifica del budget `64`, introduzione di un secondo budget, collisione di cache o sentinel `0`.

### `R5.2.2-D` — Integrazione Pipeline (`preferredType: 'interval'` Esplicito)
- **Decisioni necessarie:** **D3, D5** (con D1/D2/D4 già implementate in A–C).
- **Sottofasi precedenti:** `R5.2.2-C`.
- **Obiettivo:** collegare `composeIntervalSequence()` in `generateRandomMetcon()` esclusivamente quando `options.preferredType === 'interval'`, abilitando `targetCount` `0..3` per solo `'interval'` (mono-cardio con `allowZeroFunctionals`/`allowCardioOnly`), preservando L0/L1/L2, scoring Pareto a 5 assi, `totalScore: null` e `selectCandidateFormatOrder` intatto (no auto-selezione R5.3).
- **File coinvolti:** `src/utils/metconGenerator.ts`.
- **File esplicitamente esclusi:** `src/utils/metconIntervalComposer.ts` (composer già puro!), `src/utils/metconCompositionScorer.ts`, `src/utils/intervalEngine.ts`, `src/utils/backupService.ts`, `src/data/defaultVariants.ts`, `src/components/*`.
- **Test richiesti:** nuovo `src/tests/metconIntervalPipeline.test.ts` (multi-stazione, mono-funzionale, mono-cardio, determinismo da seed, errori espliciti `IntervalComposerFailure`, non auto-selezione con `preferredType: 'random'` o omesso, fallback L0/L1/L2).
- **Criteri di completamento:** generazione deterministica completa, nessuna regressione su `amrap`/`for_time`/`emom`, `budget.used <= 64`.
- **Condizioni di STOP:** necessità di modificare `metconIntervalComposer.ts` o `selectCandidateFormatOrder`.

### `R5.2.2-E` — Adapter Output (`toMetconConfig`, `toMetconResultLog`), Guardie D2 e Consumer
- **Decisioni necessarie:** **D2**.
- **Sottofasi precedenti:** `R5.2.2-D`.
- **Obiettivo:** propagare `intervalSequence` (clonata, priva di `intervalState`) in `toMetconConfig` e `toMetconResultLog`; applicare la guardia di persistenza D2 (`toMetconConfig` rifiuta salvataggio se non esiste durata totale deterministica né `timeCapSec`, zero sentinel `0`, `timeCapSec` mai inventato); aggiornare le guardie minime nei consumer UI che leggono `.durationMin`/`.timeCapSec` se nullable (nessuna UX R5.3).
- **File coinvolti:** `src/utils/metconGenerator.ts` (`toMetconConfig`, `toMetconResultLog`), guardie TS minime in `src/components/MetconGeneratorModal.tsx` / `src/components/MetconCustomizerModal.tsx` solo se rese necessarie dai tipi D2.
- **File esplicitamente esclusi:** `src/utils/backupService.ts`, `src/types/workout.ts` (`MetconConfig.durationSec` invariato), `src/utils/intervalEngine.ts`, `src/utils/metconSemanticSnapshot.ts`.
- **Test richiesti:** round-trip `toMetconConfig` / `toMetconResultLog` → `backupService` validation (Backup V2), verifica rifiuto persistenza senza durata totale/cap, verifica distinzione da errore di composizione, round-trip runtime R4 `buildIntervalExecutionPlan`.
- **Criteri di completamento:** `BACKUP_SCHEMA_VERSION = 2` e `MetconGenerationMetadata` (5 campi) invariati, zero `intervalState` inventato alla generazione, zero sentinel `0`.
- **Condizioni di STOP:** necessità di cambiare `BACKUP_SCHEMA_VERSION` o aggiungere campi persistenti non autorizzati.

### `R5.2.2-F` — Audit Finale, Regressione Completa e Chiusura R5.2.2
- **Decisioni necessarie:** **D6** (chiusura della sequenza).
- **Sottofasi precedenti:** `R5.2.2-E`.
- **Obiettivo:** eseguire verifica end-to-end (tutte le 12 aree di test), `npx tsc --noEmit`, suite completa Vitest, `npm run build` PWA e verificare tutte le 15 invarianti non negoziabili.
- **File coinvolti:** solo `src/tests/metconIntervalPipeline.test.ts` (completamento casi) e nuovo report finale di chiusura R5.2.2.
- **File esplicitamente esclusi:** qualsiasi file di produzione salvo fix autorizzati da un'eventuale regressione.
- **Test richiesti:** `npx tsc --noEmit`, suite completa Vitest, `npm run build`.
- **Criteri di completamento:** 0 errori TS, 100% test verdi, build exit `0`, zero regressioni sui formati legacy e sui flussi Backup V2/R4.
- **Condizioni di STOP:** qualsiasi test fallito, errore build o violazione di una delle 15 invarianti.

### 15.1 Grafo delle Dipendenze (`D1–D6` → `R5.2.2-A..F`)

```mermaid
flowchart LR
    D1[D1-A: allowedFormats legacy<br/>& S1-R formulaVersion=1] --> A
    D5[D5: preferredType='interval'<br/>solo esplicito - no R5.3] --> A
    D1 --> B
    D3[D3: N >= 1<br/>+ mono-cardio opt-in] --> B
    D2[D2: nullability in-memory<br/>+ guardia toMetconConfig] --> C
    D3 --> C
    D4[D4: cardio non vincolato<br/>a indice 0] --> C
    D3 --> D
    D5 --> D
    D2 --> E
    D6[D6: Approvazione sequenza<br/>atomica A..F] --> F

    A[R5.2.2-A<br/>Contratti Formato & Profilo<br/>NO modifiche D2] --> B[R5.2.2-B<br/>Hard Filter, Adapter &<br/>Mono-Cardio opt-in]
    B --> C[R5.2.2-C<br/>Validazione, Cache Key,<br/>Budget 64 & Contratto D2]
    C --> D[R5.2.2-D<br/>Integrazione Pipeline<br/>composeIntervalSequence]
    D --> E[R5.2.2-E<br/>Adapter Output, Guardie D2<br/>& Consumer minimi]
    E --> F[R5.2.2-F<br/>Audit Finale, Full Suite<br/>& Build PWA]
```

**Nota di verifica coerenza:** `D2` è stata rimossa dalle dipendenze/obiettivo di `R5.2.2-A` ed esplicitamente assegnata a `R5.2.2-C` (contratti/validatore) e `R5.2.2-E` (adapter `toMetconConfig`/`toMetconResultLog` e consumer). Ogni sottofase è atomica e mantiene isolabili eventuali regressioni.

---

## 16. Decisioni Già Approvate e Vincoli Non Negoziabili

- **`OD-R5-01`..`OD-R5-06`** (approvate in R5.1, registrate in ADR): policy temporale modulare, rimozione hardcap globale 9–15 min, selezione formato dinamica rinviata a R5.3 (`OD-R5-02`).
- **`DD-R5.2-01`..`DD-R5.2-08`** (approvate e formalizzate in R5.2.1):
  - nessuna prescrizione W:R inventata e nessun recupero inventato;
  - `desiredDurationSec` distinto da `timeCapSec` (`DD-R5.2-05`);
  - nessun sentinel `0` per durate sconosciute o non valutabili (`DD-R5.2-06`);
  - coerenza profilo/INTERVAL diagnostica e non bloccante per assenza di W:R (`DD-R5.2-07`);
  - determinismo totale con seed e ordinamento canonico ASCII.
- **Vincoli permanenti non negoziabili:**
  - preservare il blocco sulle 11 varianti conditional (`heavy_barbell_cycling`, `low_fatigue_context` e le 4 `specific_formats_only`);
  - non modificare `durationSec` su `MetconMovementItem` (B3 chiusa);
  - non modificare `intervalEngine.ts` (R4);
  - non modificare `BACKUP_SCHEMA_VERSION = 2` né `formulaVersion = 1` senza autorizzazione esplicita;
  - mantenere i 5 campi canonici di `MetconGenerationMetadata`;
  - mantenere il budget globale unico `64` (`METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS`);
  - mantenere invariate le 5 dimensioni di scoring Pareto con `totalScore: null`.

---

## 17. Matrice D1–D6 Riconciliata e Registro Decisioni (`DECISIONE RICHIESTA ALL'UTENTE`)

| Decisione | Scelta proposta (`RACCOMANDAZIONE`) | Motivazione | Sottofasi coinvolte | Vincoli non negoziabili |
|---|---|---|---|---|
| **D1** | **Opzione A** — `allowedFormats` resta legacy, zero modifiche a `defaultVariants.ts`, `VALID_ALLOWED_FORMATS` e `catalogFingerprint` | Evita rotture S1-R `formulaVersion: 1` e Backup V2; lascia **43** varianti potenzialmente eleggibili (`40` funzionali + `3` cardio), escludendo tutte le **16** conditional e le **14** `eligible` con `allowedFormats` legacy (inclusi 7 cardio classici come debito noto post-R5.2.2) | `R5.2.2-A`, `R5.2.2-B` | Zero sblocco conditional / `specific_formats_only`; `formulaVersion: 1` e `catalogFingerprint` invariati |
| **D2** | **Nullability in-memory + guardia esplicita `toMetconConfig()`** (`BACKUP_SCHEMA_VERSION = 2` invariato) | Rispetta `DD-R5.2-06` (zero sentinel `0`), distingue «non persistibile» da «errore di composizione», propaga solo durata totale deterministica o `timeCapSec` esplicito senza inventare cap | `R5.2.2-C`, `R5.2.2-E` *(non A)* | Invarianti legacy `durationMin`/`timeCapSec > 0` intatte; nessuna modifica a `MetconConfig.durationSec` |
| **D3** | **`N >= 1` stazioni**, incluso percorso **mono-cardio** tramite guardie opt-in retrocompatibili | Allinea pipeline al composer puro; sblocca i 3 blocchi verificati (`metconSpaceGenerator`, `metconCompositionSelector`, `metconGenerator`) senza toccare formati legacy né scoring a 5 assi | `R5.2.2-B`, `R5.2.2-C`, `R5.2.2-D` | Zero modifiche alle 5 dimensioni Pareto; `totalScore: null`; default legacy invariati |
| **D4** | **Nessun vincolo di indice `0` per `cardioMovement`** in `type === 'interval'` | Preserva l'ordinamento deterministico ad alternanza di `primaryPattern` prodotto da `composeIntervalSequence()` | `R5.2.2-C` | Solo per `'interval'`; invariato per `amrap`/`for_time`/`emom` |
| **D5** | **`preferredType: 'interval'` esclusivamente esplicito** | Isola R5.2.2 dal lavoro UX e auto-selezione di R5.3 (`OD-R5-02`); `selectCandidateFormatOrder` non modificata | `R5.2.2-A`, `R5.2.2-D` | Zero auto-selezione su `'random'` o omesso |
| **D6** | **Esecuzione sequenziale atomica `R5.2.2-A` → `R5.2.2-F`** (un prompt ACT per sottofase) | Isola rischi e regressioni, facilita verifica per step e rollback | `R5.2.2-A..F` | Nessun accorpamento che riduca verificabilità; STOP su ogni violazione invarianti |

### 17.1 Registro Decisioni Ancora da Approvare

Stato al termine di questa revisione: **tutte `DECISIONE RICHIESTA ALL'UTENTE` — NESSUNA ancora approvata.**

- [ ] **D1** (Opzione A — politica `allowedFormats` legacy + debito documentato sulle 14 `eligible` escluse)
- [ ] **D2** (Nullability `GeneratedMetcon` per `'interval'` + guardia di persistenza `toMetconConfig()` + scelta implementativa tipo `GeneratedMetcon` / unione discriminata in `R5.2.2-C`/`E`)
- [ ] **D3** (`N >= 1` stazioni + 3 guardie opt-in retrocompatibili per mono-cardio)
- [ ] **D4** (Nessun vincolo `cardioMovement` all'indice `0` per `'interval'`)
- [ ] **D5** (`preferredType: 'interval'` solo esplicito, nessuna auto-selezione R5.3)
- [ ] **D6** (Sequenza atomica `R5.2.2-A..F`)

### 17.2 Verifiche Non Eseguibili in Modalità `STRICT READ-ONLY`

1. Esecuzione runtime di `filterMetconCandidatesWithDiagnostics` e `generateRandomMetcon` su profili reali di `inventory` utente, `contextAnalysis` e `intervalOptions` (verificabile solo dopo l'implementazione in `R5.2.2-B` / `R5.2.2-D`).
2. Verifica dell'effettiva copertura della suite Vitest, `npx tsc --noEmit` e `npm run build` post-integrazione (non eseguiti perché nessun codice è stato modificato; i risultati R5.2.1 restano **DICHIARATI** dal report precedente).
3. Verifica manuale nel browser / PWA reale.
4. Ispezione del diff Git (`NO_GIT` nel workspace `/app/applet`).
5. Verifica lint ESLint (`NO_ESLINT_CONFIG` nel workspace `/app/applet`).

---

## 18. Verdetto Tecnico Finale

**`R5.2.2 CLARIFICATIONS COMPLETED — READY FOR ARCHITECTURAL APPROVAL`**

Motivazione sintetica:
1. **D1-A quantificata senza doppi conteggi** (`101 = 0 + 28 + 4 + 12 + 0 + 14 + 40 + 3`): **43** varianti potenzialmente eleggibili (`40` funzionali + `3` cardio), **0** sblocchi sulle 16 conditional (anche con `allowConditional: true`), **14** varianti `eligible` escluse (inclusi 7 cardio classici) documentate come limite noto per fase catalogo dedicata.
2. **Fattibilità mono-cardio determinata con verdetto inequivocabile:** **`MONO-CARDIO INTERVAL REQUIRES CONTROLLED CHANGE`** — composer e scoring a 5 dimensioni sono già pronti, mentre `metconSpaceGenerator.ts`, `metconCompositionSelector.ts` e `metconGenerator.ts` richiedono 3 modifiche minime opt-in e retrocompatibili (mappate in `R5.2.2-B` e `R5.2.2-D`).
3. **Dipendenze D1–D6 e roadmap `R5.2.2-A..F` riconciliate** (eliminata l'incongruenza D2 in `R5.2.2-A`, aggiunto grafo Mermaid, file esclusi e condizioni STOP per ogni sottofase).
4. **Tutti i rischi P0** (S1-R `VALID_ALLOWED_FORMATS`, chiave `validationCache`, sentinel `0` su `durationMin`/`timeCapSec`/`durationSec`) dispongono di mitigazioni esplicite.

---

## STOP OBBLIGATORIO

Approfondimento **`M.4.3.4-R5.2.2 — Architectural Clarifications & Roadmap Reconciliation`** completato in modalità **STRICT READ-ONLY**.  
È stato aggiornato esclusivamente `docs/audit/R5-2-2-integration-preimplementation-analysis.md`: **nessun codice applicativo, test, configurazione, dipendenza, catalogo, snapshot o schema di persistenza è stato modificato.**  
**STOP** — non iniziare `R5.2.2-A` né produrre prompt ACT fino alla revisione e approvazione esplicita di **D1–D6** da parte dell'utente.


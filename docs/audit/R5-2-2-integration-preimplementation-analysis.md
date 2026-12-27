# M.4.3.4-R5.2.2 — Analisi Pre-Implementativa di Integrazione del Composer INTERVAL nella Pipeline METCON

**Progetto:** IronTrack (`diariopalestra`)  
**Workspace:** `/app/applet`  
**Fase:** `M.4.3.4-R5.2.2 — INTEGRATION PRE-IMPLEMENTATION ANALYSIS`  
**Modalità:** **STRICT READ-ONLY** (nessuna modifica a codice applicativo, test, configurazioni, ADR, matrice di accettazione, versioni o dipendenze)  
**Deliverable autorizzato:** esclusivamente questo documento (`docs/audit/R5-2-2-integration-preimplementation-analysis.md`)

> **Legenda epistemologica obbligatoria**
> - **`FATTO VERIFICATO`**: comportamento o firma ispezionata direttamente nel repository corrente durante questa analisi.
> - **`DEDUZIONE ARCHITETTURALE`**: conseguenza tecnica derivata logicamente dai fatti verificati.
> - **`RACCOMANDAZIONE`**: proposta progettuale non ancora approvata dall'utente.
> - **`DECISIONE DA SOTTOPORRE ALL'UTENTE`**: scelta architetturale o di prodotto bloccante che richiede approvazione esplicita prima dell'implementazione.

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

**`RACCOMANDAZIONE`:** Opzione 1 (impatto minimo, zero rotture S1-R, zero cambiamento retroattivo a `defaultVariants.ts` e `catalogFingerprint`, conservazione rigorosa del blocco sulle 4 varianti `specific_formats_only` e sulle 11 varianti conditional).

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
- `metconCompositionSelector.ts:229` verifica `entry.tuple.functionals.length > 0` (già compatibile con `N >= 1` stazione!).
- `selectCandidateFormatOrder` (`metconGenerator.ts:864–945`) gestisce la selezione automatica del formato quando `preferredType === 'random'` o omesso.

**`DEDUZIONE ARCHITETTURALE`:**
- Il modello di scoring **non richiede alcuna 6ª dimensione** né ripesature o bias per `'interval'`.
- L'ordine sequenziale delle stazioni calcolato da `composeIntervalSequence()` (`primaryPattern` alternato) è ortogonale al vettore Pareto (che è indipendente dall'ordine): si possono valutare le tuple valide nello stesso selettore Pareto a 5 assi senza alterare la logica di scoring.
- La selezione **automatica** di `'interval'` in `selectCandidateFormatOrder` appartiene a **R5.3** (`OD-R5-02`), NON a R5.2.2.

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

**Campi aggiuntivi raccomandati su `GeneratedMetcon` (opzionali, non persistenti finché non mappati dagli adapter):**
- `intervalSequence?: MetconIntervalSequenceSpec` (propagato da `toMetconConfig` e `toMetconResultLog`)
- `timingContract?: MetconTimingContract`
- `intervalDurationSummary?: MetconIntervalDurationSummary`
- `temporalFeasibility?: IntervalTemporalFeasibilityReport`
- `stationOrderingApplied?: IntervalStationOrderingApplied`
- `intervalProfileCoherenceDiagnostic?: IntervalProfileCoherenceDiagnostic`
- Nessun campo extra dentro `MetconGenerationMetadata` (mantenuti i 5 campi canonici).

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

---

## 14. Matrice dei Test (12 Aree Obbligatorie)

File di test esistenti verificati in `src/tests/` (**`FATTO VERIFICATO`**): 44 file matching `metcon|interval|backup`.

| # | Area | Stato | File di test coinvolti / da introdurre |
|---|---|---|---|
| 1 | Contratti formato e `preferredType: 'interval'` | **Da aggiornare / aggiungere** | `metconProfiles.test.ts`, nuovo `metconIntervalPipeline.test.ts` (verifica accettazione esplicita e NON auto-selezione su `'random'`) |
| 2 | Catalogo, hard filter, `specific_formats_only`, varianti conditional | **Da aggiornare + invariati** | `metconHardFilter.test.ts`, `m1MetconCatalogEnrichment.test.ts`, `metconSemanticSnapshot.test.ts` (invariant S1-R `formulaVersion: 1`) |
| 3 | Adattamento `MetconCandidate` / `CandidateTuple` → composer | **Da aggiungere** | `metconIntervalComposer.test.ts` o nuovo `metconIntervalPipeline.test.ts` |
| 4 | Validazione `validateGeneratedMetcon` (`type='interval'`, `N>=1`, cardio non-index-0) | **Da aggiornare / aggiungere** | nuovo `metconIntervalPipeline.test.ts`, invarianza di `metconTemporalPrescriptionG04.test.ts` e `metconFormatsAndTiming.test.ts` |
| 5 | `validationCache` key & prevenzione collisioni INTERVAL | **Da aggiungere** | `metconGeneratorDeterminism.test.ts` (due opzioni INTERVAL diverse con stessi movimenti → cache miss distinti) |
| 6 | Budget globale `64` e cache hit/miss | **Da aggiungere / verificare** | `metconGeneratorDeterminism.test.ts`, `metconIntervalPipeline.test.ts` (`used <= 64`, nessun budget parallelo) |
| 7 | Scoring Pareto 5 dimensioni (`totalScore: null`, order independence) | **Invariati + verifica** | `metconCompositionScorer.test.ts`, `metconCompositionSelector.test.ts` |
| 8 | Determinismo seed / ripetibilità / fallback L0-L1-L2 | **Da aggiungere** | `metconIntervalPipeline.test.ts`, invarianza `metconGeneratorDeterminism.test.ts` |
| 9 | Diagnostica `temporalFeasibility` / `durationSummary` / `timingContract` | **Da aggiungere** | `metconIntervalPipeline.test.ts`, `metconUiDiagnosticsMapper.test.ts` (guardia esaustiva già verificata in R5.2.1) |
| 10 | Output adapter `toMetconConfig` / `toMetconResultLog` (nessun sentinel `0`) | **Da aggiungere** | `metconIntervalPipeline.test.ts` |
| 11 | Compatibilità runtime R4 (`buildIntervalExecutionPlan`, `intervalState`) | **Invariati + integrazione** | `metconIntervalR4.test.ts`, `metconIntervalIntegrationR42.test.tsx`, round-trip su output generato |
| 12 | Compatibilità Backup V2 & migrazione V1→V2 & S1-R | **Invariati + integrazione** | `backupService.test.ts`, `backupContextIntegration.test.tsx` (round-trip `MetconConfig`/`MetconResultLog` generati, rifiuto V1) |

---

## 15. Roadmap Atomica R5.2.2 (Una Sottofase per Prompt ACT)

Ogni sottofase è atomica, verificabile, reversibile e non anticipa R5.3 (UI chip dinamici / selezione automatica `preferredType: 'random'`).

### `R5.2.2-A` — Contratti Formato, Coerenza Profilo e Strategia S1-R
- **Obiettivo:** allineare i tipi per accettare `'interval'` esplicito in ingresso alla pipeline secondo le decisioni D1 e D2 approvate.
- **File coinvolti:** `src/types/metconEngine.ts`, `src/utils/metconProfiles.ts`, `src/utils/metconTiming.ts` (solo firma `evaluateProtocolProfileCoherence`).
- **Modifiche:** consentire `preferredFormat: 'interval'` (senza inserirlo nei formati auto-selezionabili di R5.3); aggiornare `selectedFormat` in `MetconProtocolProfileCoherenceReport` per gestire `'interval'`.
- **Dipendenze:** approvazione **D1** e **D5**.
- **Rischi:** rottura test `metconProfiles.test.ts` se viene alterata la lista formati supportati in modalità `'random'`.
- **Test:** `metconProfiles.test.ts`, `metconDomainContracts.test.ts`.
- **Criteri di completamento:** `tsc --noEmit` exit `0`, test mirati verdi, nessuna modifica a `defaultVariants.ts` / `metconSemanticSnapshot.ts`.
- **Decisioni richieste:** D1, D5.

### `R5.2.2-B` — Adattamento Hard Filter, Constraint Builder e Candidate Adapter
- **Obiettivo:** permettere al filtro hard, al builder dei vincoli e all'adattatore di valutare candidati per `format: 'interval'` preservando tutti i blocchi conditional / `specific_formats_only` / inventario.
- **File coinvolti:** `src/utils/metconHardFilter.ts`, `src/utils/metconConstraintBuilder.ts`, `src/utils/metconCandidateAdapter.ts`.
- **Modifiche:** supportare `format: MetconProtocolType` (o branch controllato per `'interval'`); aggiungere helper puro `toIntervalComposerCandidate(candidate: MetconCandidate)`.
- **Dipendenze:** `R5.2.2-A`, approvazione **D1**.
- **Rischi:** sblocco involontario delle 11 varianti conditional o delle 4 `specific_formats_only`.
- **Test:** `metconHardFilter.test.ts`, `metconConstraintBuilder.test.ts`, `metconCandidateAdapter.test.ts`.
- **Criteri di completamento:** tutte le esclusioni esistenti preservate, `catalogFingerprint` invariato (se Opzione 1 di D1), `tsc --noEmit` exit `0`.
- **Decisioni richieste:** D1.

### `R5.2.2-C` — Validatore `validateGeneratedMetcon`, Chiave `validationCache` e Budget `64`
- **Obiettivo:** aggiungere il ramo di validazione `'interval'` senza sentinel `0`, estendere la chiave canonica della cache per evitare collisioni e tipizzare `ValidationBudgetState` mantenendo il budget globale `64`.
- **File coinvolti:** `src/utils/metconValidation.ts`, `src/utils/metconGenerator.ts` (solo `buildCanonicalMetconValidationKey`, `ValidationBudgetState`, tipi condivisi).
- **Modifiche:** validazione `'interval'` (`N >= 1` se D3 approvato, cardio a qualsiasi indice se D4 approvato, riuso piano precomputato, controlli `intervalSequence`); estensione chiave cache con `intervalSequence` + `intervalOptions` (mantenendo invariata `v1\|...` per formati legacy).
- **Dipendenze:** `R5.2.2-B`, approvazione **D2, D3, D4**.
- **Rischi:** collisioni in `validationCache`, doppia validazione costosa, rottura test sui formati legacy.
- **Test:** nuovi test mirati cache key + validation + budget; invariati test determinism e G04.
- **Criteri di completamento:** zero false cache hit su opzioni INTERVAL distinte, `budget.used <= 64`, `tsc --noEmit` exit `0`.
- **Decisioni richieste:** D2, D3, D4.

### `R5.2.2-D` — Innesto `composeIntervalSequence()` nella Pipeline (`preferredType: 'interval'` Esplicito)
- **Obiettivo:** collegare `composeIntervalSequence()` dentro `generateRandomMetcon()` esclusivamente quando `options.preferredType === 'interval'`, preservando L0/L1/L2, scoring Pareto a 5 dimensioni e `totalScore: null`.
- **File coinvolti:** `src/utils/metconGenerator.ts`.
- **Modifiche:** accettare `'interval'` solo se esplicito in Stage 0b (`selectCandidateFormatOrder` NON toccato → R5.3); invocare `composeIntervalSequence()` sulle tuple della `validationWindow`; collegare il risultato validato al selettore Pareto a 5 assi invariato; mappare `IntervalComposerFailure` nella diagnostica di rifiuto/fallback; popolare i campi diagnostici INTERVAL su `GeneratedMetcon`.
- **Dipendenze:** `R5.2.2-C`.
- **Rischi:** regressioni sui flussi `amrap`/`for_time`/`emom`, alterazione dell'ordine canonico o superamento budget `64`.
- **Test:** nuovo `src/tests/metconIntervalPipeline.test.ts` (determinismo, errori espliciti, fallback, zero auto-selezione su `'random'`).
- **Criteri di completamento:** generazione deterministica `'interval'` completa e fallimenti puliti senza fallback silenziosi.
- **Decisioni richieste:** D5.

### `R5.2.2-E` — Propagazione Output (`toMetconConfig`, `toMetconResultLog`) e Compatibilità Consumer
- **Obiettivo:** rendere sicuro il salvataggio e l'attivazione di un `'interval'` generato propagando `intervalSequence` e rispettando rigorosamente la decisione D2 per `durationSec`/`durationMin`/`timeCapSec`.
- **File coinvolti:** `src/utils/metconGenerator.ts` (`toMetconConfig`, `toMetconResultLog`, eventuale interfaccia `GeneratedMetcon`), eventuali guardie di compatibilità tipi minime nei consumer che leggono `.durationMin`/`.timeCapSec` (solo se reso opzionale da D2, senza modifiche di UX).
- **Modifiche:** clonare `intervalSequence` in `toMetconConfig` e `toMetconResultLog`; non aggiungere campi effimeri ai tipi persistenti né modificare `MetconGenerationMetadata` (5 campi); non inventare `intervalState` alla generazione.
- **Dipendenze:** `R5.2.2-D`, approvazione **D2**.
- **Rischi:** rifiuto in Backup V2 o sentinel `0` involontario per INTERVAL privi di `timeCapSec`.
- **Test:** round-trip `toMetconConfig` / `toMetconResultLog` → `backupService` validation (Backup V2), compatibilità runtime R4 `buildIntervalExecutionPlan`.
- **Criteri di completamento:** nessun sentinel `0`, `BACKUP_SCHEMA_VERSION = 2` invariato, round-trip completo verde.
- **Decisioni richieste:** D2.

### `R5.2.2-F` — Verifica End-to-End, Regressione Completa e Audit Finale R5.2.2
- **Obiettivo:** validare l'intera suite applicativa, TypeScript, build PWA e round-trip R4/Backup V2 e produrre il report finale di chiusura R5.2.2.
- **File coinvolti:** solo suite di test `src/tests/metconIntervalPipeline.test.ts` (completamento copertura 12 aree) e documento di audit finale.
- **Modifiche:** nessuna modifica al codice applicativo salvo fix autorizzati.
- **Dipendenze:** `R5.2.2-E`.
- **Rischi:** regressioni latenti su `metconGeneratorModal.test.tsx`, `backupService.test.ts`, `metconFormatsAndTiming.test.ts`.
- **Test:** `npx tsc --noEmit`, suite completa Vitest, `npm run build` (inclusa generazione PWA).
- **Criteri di completamento:** 0 errori TS, 100% test verdi, build exit `0`, zero modifiche non autorizzate a R4/R5.1/Backup V2.
- **Decisioni richieste:** nessuna (verifica conclusiva).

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

## 17. Questioni Ancora Aperte (`DECISIONE DA SOTTOPORRE ALL'UTENTE`)

Prima di autorizzare **`R5.2.2-A`**, occorre approvazione esplicita su queste **6 decisioni**:

1. **D1 — Strategia `allowedFormats` vs snapshot S1-R (`formulaVersion: 1`) e `catalogFingerprint` (P0):**
   - **Opzione A (Raccomandata):** lasciare `allowedFormats`, `defaultVariants.ts`, `VALID_ALLOWED_FORMATS` (`formulaVersion: 1`) e `catalogFingerprint` **invariati**. In `format: 'interval'`, l'hard filter applica tutte le regole di eleggibilità standard e continua a escludere le varianti marcate `specific_formats_only` (che non elencano `'interval'`) e le `conditional` non sbloccate.
   - **Opzione B:** introdurre un campo metadati catalogo separato e opt-in fuori dallo snapshot `formulaVersion: 1`.
   - **Opzione C:** estendere `allowedFormats` a `MetconProtocolType` con bumping di `formulaVersion` nello snapshot S1-R e gestione migrazione retrocompatibile Backup V2.

2. **D2 — Contratto temporale `GeneratedMetcon.durationMin`/`timeCapSec` e `MetconConfig.durationSec` per INTERVAL `not_evaluable` / `partially_evaluable` (P0):**
   - **Opzione A (Raccomandata):** su `GeneratedMetcon` rendere chiari i valori mancanti (`durationMin: number | null` / `timeCapSec: number | null` solo per `'interval'`, oppure campo `hasPrescribedDuration` + esplicita opzionalità), e in `toMetconConfig` **rifiutare con errore esplicito** il salvataggio di un `'interval'` generato senza `timeCapSec` e privo di durata deterministica totale finché l'utente non imposta un cap o una durata — zero sentinel `0`, zero cambio schema Backup V2.
   - **Opzione B:** valorizzare `MetconConfig.durationSec` con `deterministicKnownDurationSec` (dichiarando semanticamente che in presenza di stazioni a ripetizioni/distanza è un limite inferiore noto, non una durata totale).
   - **Opzione C:** rinviare il salvataggio di INTERVAL `not_evaluable` a una futura evoluzione `BACKUP_SCHEMA_VERSION = 3` con `durationSec` opzionale.

3. **D3 — Numero minimo di stazioni in `validateGeneratedMetcon()` per `type === 'interval'` (P1):**
   - **Opzione A (Raccomandata):** consentire `>= 1` stazione (allineato a `metconIntervalComposer.ts` che supporta intervalli mono-stazione, es. ripetute Run/Row/AirBike).
   - **Opzione B:** imporre `>= 2` stazioni anche per `'interval'` (allineato ai formati legacy).

4. **D4 — Posizione di `cardioMovement` in `allMovements` per `type === 'interval'` (P1):**
   - **Opzione A (Raccomandata):** non imporre `cardioMovement` all'indice `0` per `'interval'`; rispettare fedelmente l'ordine delle stazioni prodotto da `composeIntervalSequence()` (alternanza `primaryPattern`) verificando solo corrispondenza d'insieme (1:1 per `variantId`/prescrizione).
   - **Opzione B:** forzare sempre `cardioMovement` all'indice `0` anche per `'interval'`.

5. **D5 — Perimetro R5.2.2 rispetto alla selezione formato (P2):**
   - **Opzione A (Raccomandata):** in R5.2.2 abilitare `'interval'` **esclusivamente** su richiesta esplicita (`preferredType: 'interval'`). Lasciare intatto `selectCandidateFormatOrder` per `'random'` / omesso (che appartiene a **R5.3** / `OD-R5-02`).

6. **D6 — Approvazione sequenza atomica `R5.2.2-A` → `R5.2.2-F`:**
   - Confermare l'esecuzione sequenziale con un singolo prompt ACT per sottofase (`R5.2.2-A` come prima fase esecutiva).

---

## 18. Verdetto Tecnico Finale

**`R5.2.2 ANALYSIS COMPLETED — READY FOR ARCHITECTURAL APPROVAL`**

Motivazione sintetica: l'architettura attuale, il composer `metconIntervalComposer.ts`, il runtime R4 e la validazione Backup V2 sono integralmente mappati e compatibili con l'integrazione. Non emergono impossibilità tecniche, ma sono stati isolati con precisione tre punti **P0** (S1-R `VALID_ALLOWED_FORMATS`, chiave `validationCache` e sentinel `0` su `durationSec`/`durationMin`/`timeCapSec`) e i relativi compromessi decisionali (**D1–D6**).

---

## STOP OBBLIGATORIO

Analisi **`M.4.3.4-R5.2.2`** completata in modalità **STRICT READ-ONLY**. Nessun file applicativo, test, configurazione, ADR o schema di persistenza è stato modificato.  
**STOP** in attesa di revisione utente e approvazione esplicita delle decisioni **D1–D6** prima di avviare `R5.2.2-A`.

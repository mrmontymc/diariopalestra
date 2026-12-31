# METCON-CATALOG-1B — Audit ammissibilità INTERVAL e compatibilità Snapshot

**Data:** 2026-12-31  
**Workspace:** `/app/applet`  
**Modalità:** STRICT READ-ONLY — Audit architetturale e Decision Matrix  
**Stato baseline verificata:** 101 varianti in `INITIAL_EXERCISE_VARIANTS` (`57 eligible`, `16 conditional`, `28 not_eligible`); `METCON_GENERATOR_RULES_VERSION = '2.3.0'`; `FORMULA_VERSION = 1` per Snapshot S1-R; `BACKUP_SCHEMA_VERSION = 2`.  
**Nota ambiente:** repository `.git` assente nel workspace; `"lint"` in `package.json` esegue `tsc --noEmit` (nessuna configurazione ESLint presente). Nessun file di codice, test, tipo, configurazione o persistenza è stato modificato; nessuna build (`vite build` / `compile_applet`) è stata eseguita.

---

## Sintesi esecutiva

1. **Percorso di esclusione reale in `format: 'interval'`:** tutte le esclusioni su `INITIAL_EXERCISE_VARIANTS` avvengono ai livelli pre-composer:
   - `metconGenerator.ts` impone la decisione **D1-A** (`allowConditional = false` forzato per `preferredType === 'interval'`).
   - `metconHardFilter.ts` esclude qualsiasi variante con `allowedFormats` valorizzato se `policy.format === 'interval'` (`format_incompatible`), e blocca le 3 varianti ambigue prive di `laterality` con `incomplete_metadata`.
   - `metconCatalog.ts` (`isVariantMetconAutoEligible`) applica un secondo blocco speculare `options.format !== 'interval'` quando `allowedFormats` è valorizzato.
   - Al contrario, **`metconIntervalComposer.ts` (`validateCandidateCompatibility`, righe 278–312) è già predisposto** a verificare `candidate.allowedFormats.includes('interval')`, ma non riceveva mai candidati con `allowedFormats` popolato perché bloccati a monte da Stage 4 e Stage 5.
2. **Conteggio esatto verificato sul codice corrente (`full_gym`, `userLevel: 'advanced'`):**
   - **40 ammesse** (`37` funzionali + `3` cardio: `air_bike`, `jump_rope_du`, `shuttle_run_metcon`).
   - **14 `eligible` bloccate unicamente da `format_incompatible`**: `7` cardio (`vogatore_metcon`, `skierg`, `tapis_roulant`, `curved_treadmill`, `air_runner`, `tapis_salita_camminata`, `corsa_libera`), `4` carry (`dball_carry`, `farmer_walk`, `farmer_walk_suitcase`, `farmer_walk_rack`), `3` funzionali (`thruster_bilanciere`, `devil_press`, `man_makers_db`). Tutte e 14 avevano ricevuto `allowedFormats: ['amrap', 'for_time', 'rounds_cap', 'emom']` in fase `M1 / CAT-005` per escluderle da Tabata, prima che il generatore supportasse `interval`.
   - **3 `eligible` ambigue bloccate da `incomplete_metadata`** (assenza di `laterality` su unità `ripetizioni`): `thruster_kettlebell`, `kettlebell_clean_jerk`, `sandbag_clean`.
   - **16 `conditional` bloccate** (D1-A `conditional_not_admitted` + `format_incompatible` su tutte e 16; `11` hanno inoltre blocchi B1B/B1C `heavy_barbell_cycling` / `low_fatigue_context` / `machine_or_rack_setup`, mentre `5` non hanno blocchi B1B/B1C: `goblet_squat_pausa`, `plank_isometrico`, `kb_snatch`, `floor_press_manubri`, `air_squat_fermo`).
   - **28 `not_eligible`**: correttamente escluse in tutti i formati.
   - **Totale:** `40 + 14 + 3 + 16 + 28 = 101` (`33` non ammesse tra `eligible` e `conditional`). Il numero storico «14 varianti bloccate» corrisponde esattamente al sottoinsieme `eligible` bloccato solo da `format_incompatible`.
3. **Criticità bloccante rilevata su Snapshot S1-R (`formulaVersion: 1`) e Backup V2:**
   - `MetconExerciseMetadata.allowedFormats` (`src/types/workout.ts:191`), `ResolvedMetconMovementSemanticSnapshot.allowedFormats` (`src/types/workout.ts:286`), `metconCatalog.ts:431` (`VALID_METCON_FORMAT_SET`) e `metconSemanticSnapshot.ts:76,368` (`VALID_ALLOWED_FORMATS`) accettano **soltanto i 6 formati legacy** (`METCON_FORMAT_TYPES`, senza `'interval'`).
   - `buildMetconMovementSemanticSnapshot` (`metconSemanticSnapshot.ts:176-179`) copia `normalized.metadata.allowedFormats` nello snapshot S1-R **senza filtrarlo**. Pertanto, aggiungere `'interval'` a `allowedFormats` di una variante senza disaccoppiare o filtrare lo snapshot produrrebbe snapshot S1-R autoinvalidanti (classificati come **S3** da `classifyMetconMovementSemanticSnapshot` e respinti da Backup V2).
   - **Difetto collaterale individuato durante l'ispezione (`metconContextBridge.ts:497`):** `isValidMetconSection` valida `analyzedMetcon.type` contro `VALID_METCON_FORMAT_SET` (che esclude `'interval'`). Se nel contesto è presente un `MetconResultLog` o `MetconConfig` con `type: 'interval'`, il bridge invalida l'intero `MetconContextAnalysis`.

---

## 1. Verifica completa del percorso reale di ammissione INTERVAL

### 1.1 Ordine effettivo dei controlli nella pipeline

| Fase | Modulo e righe | Responsabilità e comportamento su `format: 'interval'` | Esito sui candidati con `allowedFormats` legacy |
|---|---|---|---|
| **1. Normalizzazione richiesta** | `src/utils/metconProfiles.ts:218-222, 652-655`<br>`src/utils/metconGenerator.ts:4045-4276` | `VALID_REQUEST_FORMAT_SET` include `'interval'`; `VALID_FORMAT_SET` e tutti i 5 `preferredFormats` dei profili restano solo legacy (`'interval'` non è mai auto-selezionato da `random`). | Passa |
| **2. Guard D1-A a livello generatore** | `src/utils/metconGenerator.ts:3114, 4200, 4308` | Quando `preferredType === 'interval'`, `allowConditional` viene forzato a `false` indipendentemente dall'input utente (`allowConditional: true` ignorato). | Forza esclusione di tutte le 16 `conditional` |
| **3. Inventario obbligatorio & Context Bridge** | `src/utils/metconGenerator.ts:4283-4360`<br>`src/utils/metconContextBridge.ts:497` | Richiede `availabilityState === 'specified'`. Traduce `contextAnalysis` (`isValidMetconSection` rigetta `type === 'interval'` per uso di `VALID_METCON_FORMAT_SET`). | Blocco globale se inventario assente/invalido |
| **4. Constraint Builder & Policy Resolution** | `src/utils/metconConstraintBuilder.ts:429`<br>`src/utils/metconHardFilter.ts:756-850` | Genera `allowed_format` con `value: 'interval'`. `resolveHardFilterPolicyFromConstraints` ammette esplicitamente `'interval'` (`riga 784`). `MetconHardFilterPolicy.allowedFormats` è tipizzato `readonly LegacyMetconProtocolType[] | null` (`riga 614`). | `policy.format = 'interval'` |
| **5. Hard Filter per candidato (Stage 4)** | `src/utils/metconHardFilter.ts:865-1131`<br>(`evaluateCandidateHardConstraints` → `evaluateMetadataAgainstHardPolicy`) | Ordine esatto dei gate:<br>1. `isArchived === true` → `archived`<br>2. `normalizeVariantMetconMetadata` + `hasCompleteMetconEquipmentMetadata` + `hasCompleteMetconLateralityMetadata` → `invalid_metadata` / `incomplete_metadata`<br>3. `eligibility === 'not_eligible'` → `not_eligible`<br>4. `eligibility === 'conditional' && !policy.allowConditional` → `conditional_not_admitted`<br>5. **Gate formato (`righe 933-939`):** se `effectiveAllowedFormats.length > 0`, `policy.format === 'interval' \|\| !effectiveAllowedFormats.includes(policy.format)` → `format_incompatible`<br>6. **Gate `specific_formats_only` (`righe 941-951`):** se `policy.format === 'interval'` → `format_incompatible`<br>7. `hasValidPrescriptions` → `missing_valid_prescription`<br>8. `bodyweightOnly` (`loadMode !== 'none'`) → `bodyweight_filter_mismatch`<br>9. `excludeHighImpactPostFatigue` & `high_impact_excluded_post_fatigue` → `explicit_context_restriction`<br>10. `technicalComplexity` vs `userLevel` → `technical_complexity_exceeded`<br>11. `low_fatigue_context` → `low_fatigue_context_unverifiable`<br>12. `heavy_barbell_cycling` → `heavy_barbell_cycling_unverifiable`<br>13. `machine_or_rack_setup` → `machine_or_rack_setup_unsupported`<br>14. `isolation_non_metcon` → `isolation_non_metcon_excluded`<br>15. `redundancyGroup`, `equipmentRequirements`, `environmentRequirements`, `loadMode`. | **Blocca tutte le 14 `eligible` + le 16 `conditional`** con `format_incompatible`; **blocca le 3 ambigue** con `incomplete_metadata` |
| **6. Candidate Adapter & Fingerprint (Stage 5)** | `src/utils/metconCandidateAdapter.ts:49, 378, 576-677`<br>`src/utils/metconCatalog.ts:907-928` | `adaptMetconCandidatePools` richiama `isVariantMetconAutoEligible(variant, { format: 'interval', allowConditional: false })`, che a `metconCatalog.ts:923-925` ripete `options.format !== 'interval' && allowedFormats.includes(options.format)`. `MetconCandidate.allowedFormats` è tipizzato `LegacyMetconProtocolType[]`. | Doppio blocco speculare a Stage 4 |
| **7. Space Generator (Stage 6)** | `src/utils/metconSpaceGenerator.ts:313, 373, 475, 504, 550-1495` | Riesegue `evaluateMetconCandidateHardPolicy` per ogni candidato, impone unicità di `redundancyGroup` nelle tuple, partiziona il budget globale di `2400` tuple (`RUNTIME_MAX_TUPLES`) tra `(f, c)` ammissibili (con `f = 0` ammesso solo con doppio opt-in `allowZeroFunctionals && allowCardioOnly`). | Opera solo sulle 40 ammesse |
| **8. INTERVAL Composer (Stage 7)** | `src/utils/metconIntervalComposer.ts:86, 150-165, 278-359, 680-1366` | `IntervalComposerCandidate.allowedFormats` è già `readonly MetconProtocolType[]` (`riga 86`). `validateCandidateCompatibility` (`righe 294-309`) richiede già esplicitamente `!candidate.allowedFormats.includes('interval')` se `allowedFormats` è definito (o con `specific_formats_only`). Seleziona unità con priorità `UNIT_PRIORITY_BY_MODE`: default `'timed_if_available'` (`secondi > ripetizioni > metri > calorie`), `'prescription_only'` (`ripetizioni > metri > calorie`), `'timed_only'` (`secondi`). Applica parità pari su `unilateral`/`alternating` in `ripetizioni` (`riga 339`). Ordina le stazioni minimizzando collisioni di `primaryPattern` adiacenti. | Già pronto a verificare `'interval'` in `allowedFormats` |
| **9. Validazione finale & Scoring 5D (Stage 8–9)** | `src/utils/metconValidation.ts:769-1242`<br>`src/utils/metconGenerator.ts:3452-3615` | Verifica `validateIntervalSequence`, `buildIntervalExecutionPlan` (`intervalEngine.ts`), `evaluateIntervalDurationAgainstPolicy`, `evaluateIntervalRoutinePersistence` (D2: `isPersistableToRoutine` richiede `durationEvaluability === 'evaluable'`), `validateMovementItem` (inclusa parità lateralità e coerenza `durationSec`), e riesegue `evaluateCandidateHardConstraints(..., { format: 'interval' })` (`riga 1073`). Scoring Pareto 5D con `totalScore: null` solo dopo validazione. | Verifica finale coerente con Hard Filter |

### 1.2 Copertura attuale per preset inventario (verificata)

| Preset inventario | `amrap` ammesse (fn + cardio) | `interval` ammesse (fn + cardio) | Cardio disponibili in `interval` |
|---|---|---|---|
| `bodyweight_only` (`eq: []`, `env: []`) | `7` (`7 + 0`) | `7` (`7 + 0`) | Nessuna (`shuttle_run_metcon` e `corsa_libera` richiedono `linear_space`) |
| `home_gym_essential` (`eq: ['manubri', 'kettlebell']`, `env: []`) | `24` (`24 + 0`) | `22` (`22 + 0`) | Nessuna (`devil_press` e `man_makers_db` esclusi da `interval`) |
| `full_gym` (tutti i token) | `54` (`44 + 10`) | `40` (`37 + 3`) | `air_bike`, `jump_rope_du`, `shuttle_run_metcon` |

---

## 2. Censimento e matrice individuale di tutte le varianti bloccate

### 2.1 Gruppo A — Le 14 varianti `eligible` bloccate unicamente da `format_incompatible`

Tutte e 14 hanno `eligibility: 'eligible'`, `allowedFormats: ['amrap', 'for_time', 'rounds_cap', 'emom']`, `laterality` già valorizzata e metadati completi.

| ID / Nome | Cat. | Pattern (`primary` + sec.) | Unità e range prescrittivi | Laterality | `loadMode` | Attrezzatura (`eq` / `env`) | `allowedFormats` attuale | Restrizioni | Complessità (`tech` / imp. / lomb. / ax.) | Motivi blocco attuali (`interval`) | Valutazione compatibilità tecnica con INTERVAL | Proposta |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `vogatore_metcon` — Vogatore Concept2 (RowErg) | `cardio` | `cyclic_cardio`, `pull_horizontal`, `hinge` | `metri [200,1000]`, `calorie [10,30]`, `secondi [30,180]` | `bilateral` | `none` | `[['vogatore']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `beginner` / `low` / `moderate` / `none` | `format_incompatible` | Eccellente: `secondi` `[30,180]` rende la stazione `duration` e 100% evaluable; basso impatto; ergometro canonico. | **A** |
| `skierg` — SkiErg Concept2 | `cardio` | `cyclic_cardio`, `pull_vertical`, `core_dynamic` | `metri [150,800]`, `calorie [8,25]`, `secondi [20,120]` | `bilateral` | `none` | `[['skierg']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `beginner` / `low` / `low` / `none` | `format_incompatible` | Eccellente: `secondi` `[20,120]` compatibile con intervalli brevi/medi; basso impatto; non ridondante con `air_bike`/`vogatore_metcon`. | **A** |
| `tapis_salita_camminata` — Tapis in salita a camminata (low impact) | `cardio` | `cyclic_cardio`, `locomotion` | `calorie [8,25]`, `metri [150,500]`, `secondi [30,180]` | `bilateral` | `none` | `[['tapis_roulant']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `beginner` / `low` / `low` / `none` | `format_incompatible` | Buona per `low_impact_aerobic` e stazioni `secondi [30,180]`; notare condivisione token `[['tapis_roulant']]` con `tapis_roulant` senza `redundancyGroup`. | **A** |
| `curved_treadmill` — Tapis roulant curvo / Skillmill | `cardio` | `cyclic_cardio`, `locomotion` | `calorie [10,25]`, `metri [150,600]`, `secondi [20,120]` | `bilateral` | `none` | `[['curved_treadmill']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `high_impact_excluded_post_fatigue` | `beginner` / `high` / `low` / `low` | `format_incompatible` | Ottima per intervalli/sprint (`secondi [20,120]`, auto-regolato senza latenza motore); `redundancyGroup: 'curved_treadmill'`. | **A** |
| `air_runner` — Air runner meccanico | `cardio` | `cyclic_cardio`, `locomotion` | `calorie [8,25]`, `metri [150,600]`, `secondi [20,120]` | `bilateral` | `none` | `[['curved_treadmill']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `high_impact_excluded_post_fatigue` | `beginner` / `high` / `low` / `low` | `format_incompatible` | Tecnicamente compatibile (`secondi [20,120]`), ma quasi identico a `curved_treadmill` su identico token e `redundancyGroup: 'curved_treadmill'`. | **B** |
| `tapis_roulant` — Tapis roulant (Corsa) | `cardio` | `cyclic_cardio`, `locomotion` | `metri [200,800]`, `calorie [10,25]`, `secondi [30,180]` | `bilateral` | `none` | `[['tapis_roulant']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `high_impact_excluded_post_fatigue` | `beginner` / `high` / `low` / `low` | `format_incompatible` | Compatibile ma con attrito operativo su cambi velocità in intervalli brevi motorizzati e sovrapposizione attrezzatura con `tapis_salita_camminata` (`redundancyGroup: null`). | **B** |
| `corsa_libera` — Corsa (strada / pista) | `cardio` | `cyclic_cardio`, `locomotion` | `metri [200,1600]`, `secondi [45,360]` | `bilateral` | `none` | `[]` / `['linear_space']` | `['amrap','for_time','rounds_cap','emom']` | `high_impact_excluded_post_fatigue` | `beginner` / `high` / `low` / `low` | `format_incompatible` | Richiede attenzione: `secondi` arriva a `360s` (6 min per singola stazione) e `metri` a `1600m`; transizione outdoor/pista poco fluida in circuiti misti con macchine/pesi. | **B** |
| `dball_carry` — D-Ball / Sandbag carry al petto | `funzionale` | `carry`, `core_stability`, `locomotion` | `metri [20,60]`, `secondi [20,60]` | `bilateral` | `required` | `[['sandbag_o_dball']]` / `['linear_space']` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `beginner` / `low` / `moderate` / `moderate` | `format_incompatible` | Molto adatto a stazioni INTERVAL (`secondi [20,60]`, bilaterale, basso impatto). Prescrizione carico in kg assente (G-02). | **A** |
| `farmer_walk` — Farmer walk (manubri o kettlebell) | `metabolico` | `carry`, `core_stability`, `locomotion` | `metri [20,80]`, `secondi [20,60]` | `bilateral` | `required` | `[['manubri'],['kettlebell']]` / `['linear_space']` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `beginner` / `low` / `low` / `moderate` | `format_incompatible` | Ottimo carrier base per INTERVAL (`secondi [20,60]`, basso impatto). Attenzione alla mancanza di `redundancyGroup` condiviso tra i 3 farmer walk. | **A** |
| `farmer_walk_suitcase` — Suitcase carry (1 braccio) | `metabolico` | `carry`, `core_stability`, `locomotion` | `metri [20,60]`, `secondi [20,60]` | `unilateral` | `required` | `[['manubri'],['kettlebell']]` / `['linear_space']` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `beginner` / `low` / `moderate` / `moderate` | `format_incompatible` | `unilateral`: con `secondi`/`metri` non attiva la regola di parità (valida solo per `ripetizioni`), quindi in `timed_if_available` una singola stazione a tempo non gestisce cambio lato automatico/esplicito; inoltre manca `redundancyGroup` rispetto a `farmer_walk`. | **B** |
| `farmer_walk_rack` — Rack walk (pesi al petto) | `metabolico` | `carry`, `core_stability`, `locomotion` | `metri [20,60]`, `secondi [20,60]` | `bilateral` | `required` | `[['kettlebell'],['manubri']]` / `['linear_space']` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `beginner` / `low` / `moderate` / `moderate` | `format_incompatible` | Compatibile (`secondi [20,60]`), ma ridondante con `farmer_walk` senza `redundancyGroup` in una stessa sequenza INTERVAL multi-stazione. | **B** |
| `thruster_bilanciere` — Thruster con bilanciere | `funzionale` | `squat`, `push_vertical`, `ballistic_power` | `ripetizioni [6,21]` | `bilateral` | `required` | `[['bilanciere']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `intermediate` / `moderate` / `moderate` / `high` | `format_incompatible` | Criticità multiple: solo `ripetizioni` (genera stazioni `prescription` → `partially_evaluable` / non persistibile in routine secondo D2); `axialLoad: high`; nessuna prescrizione kg (G-02) e mancanza di `heavy_barbell_cycling` rispetto a `front_squat`/`push_press_bilanciere`. | **B** |
| `devil_press` — Devil press con 2 manubri | `funzionale` | `ballistic_power`, `push_horizontal`, `hinge`, `locomotion` | `ripetizioni [5,14]` | `bilateral` | `required` | `[['manubri']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `intermediate` / `moderate` / `high` / `moderate` | `format_incompatible` | Solo `ripetizioni` (no `secondi`, quindi non `evaluable` in `timed_if_available` / non persistibile D2); `lumbarLoad: high`, densità sistemica elevata e fatica cumulativa senza scala carichi (G-02). | **B** |
| `man_makers_db` — Man makers completi con 2 manubri | `funzionale` | `ballistic_power`, `push_horizontal`, `pull_horizontal`, `squat`, `push_vertical` | `ripetizioni [4,10]` | `composite_symmetric` | `required` | `[['manubri']]` / `[]` | `['amrap','for_time','rounds_cap','emom']` | `[]` | `intermediate` / `moderate` / `high` / `moderate` | `format_incompatible` | Movimento molto lungo (5 pattern per rep), solo `ripetizioni` (non `evaluable` / non persistibile D2), `lumbarLoad: high`, assenza scaling kg (G-02). | **B** |

### 2.2 Gruppo B — Le 3 varianti `eligible` bloccate da `incomplete_metadata`

| ID / Nome | Cat. | Pattern | Unità e range | Laterality | `loadMode` | Attrezzatura | `allowedFormats` | Restrizioni | Complessità | Motivo blocco | Proposta |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `thruster_kettlebell` — Thruster con kettlebell | `funzionale` | `squat`, `push_vertical`, `ballistic_power` | `ripetizioni [8,16]` | `undefined` (mancante) | `required` | `[['kettlebell']]` / `[]` | `undefined` | `[]` | `intermediate` / `moderate` / `moderate` / `moderate` | `incomplete_metadata` (manca `laterality`) | **D** |
| `kettlebell_clean_jerk` — Clean & jerk con kettlebell | `funzionale` | `ballistic_power`, `hinge`, `push_vertical` | `ripetizioni [6,16]` | `undefined` (mancante) | `required` | `[['kettlebell']]` / `[]` | `undefined` | `[]` | `intermediate` / `moderate` / `moderate` / `moderate` | `incomplete_metadata` (manca `laterality`) | **D** |
| `sandbag_clean` — Clean con sacca zavorrata / D-Ball | `funzionale` | `ballistic_power`, `hinge`, `squat` | `ripetizioni [5,15]` | `undefined` (mancante) | `required` | `[['sandbag_o_dball']]` / `[]` | `undefined` | `[]` | `intermediate` / `low` / `high` / `moderate` | `incomplete_metadata` (manca `laterality`) | **D** |

### 2.3 Gruppo C — Le 16 varianti `conditional` (bloccate da D1-A + `format_incompatible` ± blocchi B1B/B1C)

Tutte e 16 vengono escluse dal generatore `interval` già per D1-A (`conditional_not_admitted`) e dichiarano un `allowedFormats` esplicito che non include `'interval'` (`format_incompatible`). Si distinguono due sottogruppi:

1. **Sottogruppo C1 — 5 varianti `conditional` senza blocchi B1B/B1C (`allowConditional=true` mostrerebbe solo `format_incompatible`):**
   - `goblet_squat_pausa` (`metabolico`, `squat`/`core_stability`, `ripetizioni [6,12]`, `bilateral`, `required`, `[['kettlebell'],['manubri']]`, `allowedFormats: ['emom','rounds_cap']`, `restrictions: ['specific_formats_only']`, `beginner`) → **C**
   - `plank_isometrico` (`metabolico`, `core_stability`, `secondi [20,60]`, `bilateral`, `optional`, `[]`/`[]`, `allowedFormats: ['tabata','emom']`, `restrictions: ['specific_formats_only']`, `beginner`) → **C** *(nota tecnica: unica variante `conditional` con prescrizione pura in `secondi` e basso stress, candidata naturale per eventuale fase futura su `conditional` in `interval`, ma da non sbloccare in `CATALOG-1B` per preservare D1-A).*
   - `kb_snatch` (`funzionale`, `ballistic_power`/`hinge`/`push_vertical`, `ripetizioni [8,20]`, `unilateral`, `required`, `[['kettlebell']]`, `allowedFormats: ['emom','amrap','for_time','rounds_cap']`, `restrictions: ['technical_skill_required']`, `advanced`, `lumbarLoad: high`) → **C**
   - `floor_press_manubri` (`metabolico`, `push_horizontal`, `ripetizioni [8,16]`, `bilateral`, `required`, `[['manubri']]`, `allowedFormats: ['emom','amrap','rounds_cap']`, `restrictions: ['specific_formats_only']`, `beginner`) → **C**
   - `air_squat_fermo` (`metabolico`, `squat`/`mobility`, `ripetizioni [8,15]`, `bilateral`, `none`, `[]`/`[]`, `allowedFormats: ['emom','tabata','rounds_cap']`, `restrictions: ['specific_formats_only']`, `beginner`) → **C**

2. **Sottogruppo C2 — 11 varianti `conditional` con blocchi B1B/B1C (`heavy_barbell_cycling` / `low_fatigue_context` / `machine_or_rack_setup`):**
   - `front_squat` (`['emom','for_time','rounds_cap']`, `heavy_barbell_cycling`, `machine_or_rack_setup`) → **D**
   - `stacco_manubri` (`['emom','rounds_cap','amrap','for_time']`, `low_fatigue_context`) → **D**
   - `stacco_rumeno_manubri` (`['emom','rounds_cap','amrap','for_time']`, `low_fatigue_context`) → **D**
   - `power_clean_bilanciere` (`['emom','for_time','rounds_cap','amrap']`, `technical_skill_required`, `heavy_barbell_cycling`) → **D**
   - `stacco_terra_bilanciere` (`['emom','for_time','rounds_cap','amrap']`, `heavy_barbell_cycling`, `low_fatigue_context`) → **D**
   - `push_press_bilanciere` (`['emom','for_time','rounds_cap','amrap']`, `heavy_barbell_cycling`, `technical_skill_required`) → **D**
   - `handstand_pushup` (`['emom','for_time','rounds_cap','amrap']`, `technical_skill_required`, `low_fatigue_context`) → **D**
   - `clean_and_jerk_bilanciere` (`['emom','for_time','rounds_cap','amrap']`, `technical_skill_required`, `heavy_barbell_cycling`) → **D**
   - `overhead_squat` (`['emom','for_time','rounds_cap','amrap']`, `technical_skill_required`, `heavy_barbell_cycling`) → **D**
   - `snatch_bilanciere` (`['emom','for_time','rounds_cap','amrap']`, `technical_skill_required`, `heavy_barbell_cycling`) → **D**
   - `muscle_up` (`['emom','for_time','rounds_cap','amrap']`, `technical_skill_required`, `low_fatigue_context`) → **D**

*(Le 28 varianti `not_eligible` restano permanentemente escluse da ogni generazione METCON.)*

---

## 3. Analisi dedicata delle varianti cardio bloccate

### 3.1 Comportamento comune nel composer INTERVAL (`metconIntervalComposer.ts`)

In `composeIntervalSequence`:
- In modalità default (`prescriptionUnitMode = 'timed_if_available'`), la priorità è **`secondi > ripetizioni > metri > calorie`** (`metconIntervalComposer.ts:153-158`). Tutte e 7 le varianti cardio bloccate possiedono un range `secondi`, quindi in default generano sempre stazioni **`completionTrigger: 'duration'`** (`workSec = valore selezionato`) con `durationEvaluability: 'evaluable'` e piena persistibilità routine D2.
- In modalità **`prescription_only`**, la priorità diventa **`ripetizioni > metri > calorie`** (`righe 159-163`): nessuna di queste 7 ha `ripetizioni`, quindi vengono scelti `metri` (presente su tutte e 7, quindi **vince sempre su `calorie`**!) e la stazione diventa `completionTrigger: 'prescription'` (`not_evaluable` / `partially_evaluable` rispetto alla durata totale, zero conversioni arbitrarie metri→secondi o cal→secondi).
- In modalità **`timed_only`**, tutte e 7 restano pienamente compatibili grazie al range `secondi`.

### 3.2 Analisi puntuale delle 7 cardio bloccate rispetto alle 3 cardio già ammesse

Le 3 cardio già ammesse in `interval` sono:
- `air_bike` (`[['air_bike']]`, `low` impact, `calorie [8,25]`, `secondi [20,120]`, no `metri`)
- `shuttle_run_metcon` (`[]` + `['linear_space']`, `high` impact, `metri [40,200]`, `ripetizioni [4,16]`, `secondi [20,90]`)
- `jump_rope_du` (`[['corda']]`, `high` impact, `intermediate`, `ripetizioni [25,80]`, `secondi [20,60]`)

Confronto puntuale delle 7 bloccate:

| Variante | Modalità misura più affidabile in INTERVAL | Compatibilità unità (`calorie` / `metri` / `secondi`) | Attrezzatura & preset inventario | Rappresentazione stazione (`workSec` vs `prescription`) | Problemi di prescrizione/conversione | Ridondanza vs cardio già ammesse |
|---|---|---|---|---|---|---|
| `vogatore_metcon` | **`secondi [30,180]`** (in `timed_if_available`/`timed_only`); **`metri [200,1000]`** in `prescription_only` | Tutte e 3 coerenti (`secondi`, `metri`, `calorie [10,30]`). In `prescription_only` sceglie sempre `metri` (prima di `calorie`). | `[['vogatore']]`: disponibile solo in `full_gym` / `custom`. | `duration` (`workSec 30..180`) in default; `prescription` in `prescription_only`. Nessuna ambiguità. | Nessun problema; `desiredDurationSec` fino a `300s`/`600s` può fallire se `workSec` estratto (es. `173s`) non divide esattamente il target, comportamento già gestito da `composeIntervalSequence`. | **Nessuna ridondanza**: unico ergometro a tirata orizzontale + catena posteriore (`pull_horizontal`, `hinge`, `low` impact). |
| `skierg` | **`secondi [20,120]`**; **`metri [150,800]`** in `prescription_only` | Tutte e 3 coerenti (`metri`, `calorie [8,25]`, `secondi`). | `[['skierg']]`: solo `full_gym` / `custom`. | `duration` (`workSec 20..120`) in default. | Nessuno (notare range minimo `20s`, adatto anche a intervalli brevi tipo `power_sprint`). | **Nessuna ridondanza**: unico ergometro `pull_vertical` + `core_dynamic`, `low` impact. |
| `tapis_salita_camminata` | **`secondi [30,180]`**; **`metri [150,500]`** in `prescription_only` | Tutte e 3 coerenti (`calorie`, `metri`, `secondi`). | `[['tapis_roulant']]`: solo `full_gym` / `custom`. | `duration` (`workSec 30..180`) in default. | In `prescription_only`, camminata in salita per `metri [150,500]` richiede tempi molto più lunghi di una corsa di pari distanza, ma il motore non converte metri→secondi e marca `not_evaluable`. | **Nessuna ridondanza reale** con `air_bike` (`low` impact) né con `shuttle_run_metcon` (`high` impact); però **condivide `[['tapis_roulant']]` con `tapis_roulant` senza `redundancyGroup`**. |
| `curved_treadmill` | **`secondi [20,120]`**; **`metri [150,600]`** in `prescription_only` | Tutte e 3 coerenti (`calorie [10,25]`, `metri`, `secondi`). | `[['curved_treadmill']]`: solo `full_gym` / `custom`. | `duration` (`workSec 20..120`) in default. | Nessuno: pedana curva passiva/meccanica si accelera e frena istantaneamente, ideale per intervalli. | Complementare a `air_bike` (`high` impact, `locomotion`, vs `air_bike` `low` impact); complementare a `shuttle_run_metcon` (richiede macchina invece di `linear_space`). **`redundancyGroup: 'curved_treadmill'` condiviso con `air_runner`.** |
| `air_runner` | **`secondi [20,120]`**; **`metri [150,600]`** in `prescription_only` | Identiche a `curved_treadmill` salvo `calorie` min `8` vs `10`. | `[['curved_treadmill']]`: solo `full_gym` / `custom`. | Identica a `curved_treadmill`. | Nessuno sul piano numerico. | **Quasi-duplicato** di `curved_treadmill` (`redundancyGroup: 'curved_treadmill'`, stessi pattern `['cyclic_cardio','locomotion']`, stesso token attrezzatura). |
| `tapis_roulant` | **`secondi [30,180]`**; **`metri [200,800]`** in `prescription_only` | Tutte e 3 coerenti. | `[['tapis_roulant']]`: solo `full_gym` / `custom`. | `duration` (`workSec 30..180`) in default. | Su tapis motorizzato, accelerazione e arresto del nastro introducono latenza operativa nelle transizioni di stazioni brevi (`30–45s`), assorbendo parte del `workSec` o del recupero. | Si sovrappone sul piano `locomotion` + `high` impact a `shuttle_run_metcon` e `curved_treadmill`, e condivide `[['tapis_roulant']]` con `tapis_salita_camminata` **senza `redundancyGroup`** (una stessa seduta potrebbe contenere entrambi sullo stesso tapis). |
| `corsa_libera` | **`secondi [45,360]`**; **`metri [200,1600]`** in `prescription_only` | Solo `metri` e `secondi` (no `calorie`). | `[]` / `['linear_space']`: richiede spazio lineare (non disponibile in `bodyweight_only` / `home_gym_essential`). | `duration` fino a `360s` (6 min per stazione!) oppure `prescription` fino a `1600m`. | Range `[45,360]` e `[200,1600]` molto ampi per un formato a stazioni alternate multi-round; forte attrito logistico outdoor ↔ sala pesi rispetto a `shuttle_run_metcon` (`20..90s`, `40..200m`). | **Sovrapposizione parziale** con `shuttle_run_metcon` su `linear_space` + `locomotion` + `high` impact (`redundancyGroup` diverso/assente). |

---

## 4. Compatibilità con Snapshot S1-R e Backup V2

### 4.1 Risposte puntuali alle 8 verifiche richieste

1. **Snapshot `formulaVersion: 1` (`ResolvedMetconMovementSemanticSnapshot`) e valore `'interval'` in `allowedFormats`:**
   - **Contratto attuale verificato:**
     - `src/types/workout.ts:191`: `MetconExerciseMetadata.allowedFormats?: LegacyMetconProtocolType[]`
     - `src/types/workout.ts:286`: `ResolvedMetconMovementSemanticSnapshot.allowedFormats?: LegacyMetconProtocolType[]`
     - `src/utils/metconCatalog.ts:123-130, 159`: `METCON_FORMAT_TYPES` e `VALID_METCON_FORMAT_SET` contengono esattamente `['amrap', 'for_time', 'rounds_cap', 'emom', 'tabata', 'free']` (`LegacyMetconProtocolType`, 6 valori).
     - `src/utils/metconSemanticSnapshot.ts:76`: `export const VALID_ALLOWED_FORMATS = new Set<LegacyMetconProtocolType>(METCON_FORMAT_TYPES);`
     - `src/utils/metconSemanticSnapshot.ts:176-179`: `buildMetconMovementSemanticSnapshot` **copia verbatim** `normalized.metadata?.allowedFormats` dentro `snapshot.allowedFormats`.
     - `src/utils/metconSemanticSnapshot.ts:362-372`: `validateMetconMovementSemanticSnapshot` fallisce con `'formato metcon non valido'` se un elemento di `snapshot.allowedFormats` non appartiene a `VALID_ALLOWED_FORMATS`.
   - **Implicazione critica:** se si aggiungesse `'interval'` a `allowedFormats` nel catalogo senza adeguare `buildMetconMovementSemanticSnapshot`, qualsiasi movimento generato o salvato con quella variante riceverebbe uno snapshot con `'interval'` che **auto-fallisce la validazione locale e diventa immediatamente S3 (`invalid`)** in `classifyMetconMovementSemanticSnapshot` e in Backup V2 (`metconContextBridge.ts:436` + `backupService.ts:776`).

2. **Come `buildMetconMovementSemanticSnapshot` deve gestire `'interval'` in `allowedFormats` (senza incrementare `formulaVersion`):**
   - Sono confrontabili due strategie tecniche sotto `formulaVersion: 1`:
     - **Strategia S-A (Raccomandata — Proiezione S1-R conservativa):**
       - Mantenere `ResolvedMetconMovementSemanticSnapshot.allowedFormats?: LegacyMetconProtocolType[]` e `VALID_ALLOWED_FORMATS` **invariati sui 6 formati legacy** (`formulaVersion: 1` immutabile anche verso parser preesistenti).
       - In `buildMetconMovementSemanticSnapshot` (`metconSemanticSnapshot.ts:176-179`), filtrare `normalized.metadata.allowedFormats` trattenendo solo i valori appartenenti a `VALID_ALLOWED_FORMATS`; se l'array risultante è vuoto, omettere `allowedFormats` (`undefined`) anziché emettere `[]`.
       - *Pro:* zero cambiamenti allo schema S1-R `formulaVersion: 1`; retrocompatibilità e forward-compatibility totale con qualsiasi Backup V2 (anche esportato e reimportato su build precedenti); nessuna regressione nei test `metconSemanticSnapshot.test.tsx` / `metconIntervalPersistence.test.ts`; i consumatori di contesto storico (`metconContextAnalyzer.ts`, `metconContextBridge.ts`) leggono pattern, muscoli, stress load, impatto, complessità, restrizioni, `isBodyweight` e `isCardio`, **non usano `snapshot.allowedFormats` per filtrare**.
       - *Contro:* lo snapshot storico non registra l'informazione ridondante che la variante ammetteva `'interval'` (informazione comunque già implicita nel fatto che il `MetconConfig`/`MetconResultLog` genitore ha `type: 'interval'` e `intervalSequence`).
     - **Strategia S-B (Alternativa — Estensione enum dentro `formulaVersion: 1`):**
       - Estendere `ResolvedMetconMovementSemanticSnapshot.allowedFormats` e `VALID_ALLOWED_FORMATS` a `MetconProtocolType[]` (7 valori incluso `'interval'`).
       - *Pro:* lo snapshot conserva fedelmente anche `'interval'` in `allowedFormats`.
       - *Contro:* modifica il contratto di validazione di `formulaVersion: 1` (`metconSemanticSnapshot.ts:76,368` e `metconContextBridge.ts:436`) e rende un Backup V2 con snapshot `'interval'` non importabile da una versione precedente dell'app che usa `formulaVersion: 1` a 6 valori.

3. **Come `validateMetconMovementSemanticSnapshot` gestisce record vecchi e futuri:**
   - **Record vecchi (pre-1B, `allowedFormats` assente o subset dei 6 legacy):** validi in entrambi gli approcci; restano S1-R senza alterazione.
   - **Record legacy senza `semanticSnapshot` (S2) o non risolti (S1-U):** restano rigorosamente S2 e S1-U (`metconSemanticSnapshot.ts:407-454`).
   - **Record futuri in Strategia S-A:** `snapshot.allowedFormats` contiene solo i 6 formati legacy → `validateMetconMovementSemanticSnapshot` resta invariato e non rigetta mai snapshot generati da varianti abilitate a `'interval'`.

4. **Backup V2 (`BACKUP_SCHEMA_VERSION = 2`) — Export/Import di `ExerciseVariant`, `WorkoutRoutine.metcon`, `WorkoutSessionLog.metcon`, `intervalSequence`, `semanticSnapshot`:**
   - `backupService.ts:1479-1485` valida ogni `ExerciseVariant` importata (sia built-in sia custom!) tramite `validateVariantMetconClassification` → `validateMetconExerciseMetadata` (`metconCatalog.ts:417-441`).
   - Attualmente `metconCatalog.ts:431` controlla `!VALID_METCON_FORMAT_SET.has(fmt)` (solo 6 valori legacy). Pertanto:
     - **In ogni caso (`S-A` o `S-B`)**, se `ExerciseVariant.metconMetadata.allowedFormats` ammette `'interval'`, `metconCatalog.ts` (`validateMetconExerciseMetadata` al rigo `431`) **deve accettare `'interval'`** tramite un nuovo set/tipo dedicato per l'eleggibilità di catalogo (`MetconCatalogAllowedFormat = MetconProtocolType` o `VALID_METCON_CATALOG_FORMAT_SET`), altrimenti Backup V2 rifiuterebbe l'import di qualsiasi backup contenente le varianti built-in aggiornate o varianti custom con `'interval'`!
   - `backupService.ts:776-780` valida `semanticSnapshot` su `movements` (sia di `WorkoutRoutine.metcon` sia di `WorkoutSessionLog.metcon` sia delle stazioni in `intervalSequence` validate tramite `validateMetconConfig` / `validateIntervalSequence`). Con Strategia S-A, nessuna modifica è richiesta ai validatori snapshot di `backupService.ts` e `BACKUP_SCHEMA_VERSION` resta `2`.

5. **Impatto sul `catalogFingerprint` (`metconCandidateAdapter.ts:358-560`):**
   - `buildCanonicalFingerprintEntry` (`righe 378, 422-425, 457`) include `af: canonicalAllowedFormats` (`metadata.allowedFormats` ordinato ASCII) e `computeMetconReferenceCatalogFingerprint` usa `fingerprintFormatVersion: 2` (`riga 532`).
   - **Effetto atteso:** non appena una o più varianti di `INITIAL_EXERCISE_VARIANTS` aggiungeranno `'interval'` a `allowedFormats`, il `catalogFingerprint` deterministico dell'intero catalogo cambierà in un nuovo hash `fnv1a_<8hex>` (stabile rispetto all'ordine di input).
   - **Compatibilità storica:** `backupService.ts:805-810` e `metconIntervalComposer.ts:268-274` validano `generationMetadata.catalogFingerprint` tramite formato regex (`/^fnv1a_[0-9a-f]{8}$/`), non confrontandolo con l'hash corrente. I record storici con il vecchio fingerprint restano 100% validi e non vengono invalidati.
   - Nota di tipizzazione: `CanonicalCatalogFingerprintEntry.af` (`metconCandidateAdapter.ts:378`) va aggiornato da `LegacyMetconProtocolType[] | null` a `MetconProtocolType[] | null`.

6. **Impatto su `metconContextLifecycle.ts` (snapshot di contesto editor/routine):**
   - `RoutineMetconMetadataSnapshot.allowedFormats` (`src/utils/metconContextLifecycle.ts:89, 254, 412`) è tipizzato `readonly LegacyMetconProtocolType[] | undefined`. Andrà aggiornato a `readonly MetconProtocolType[] | undefined` per riflettere il dominio reale delle varianti senza alterare alcun dato persistito (`RoutineMetconContextSnapshot` è puramente in-memory per dirty-tracking UI).

7. **Impatto su `metconContextBridge.ts` e `metconContextAnalyzer.ts`:**
   - **Nessun impatto da `allowedFormats` sui movimenti:** `bridgeMetconMovement` (`metconContextBridge.ts:160-197`) estrae solo `primaryPattern`, `secondaryPatterns`, `primaryMuscleGroup`, `secondaryMuscles`, `jointImpact`, `lumbarLoad`, `axialLoad`, `technicalComplexity`, `eligibilityRestrictions`, `isBodyweight`, `isCardio`.
   - **Bug latente confermato su `analyzedMetcon.type` (`metconContextBridge.ts:497`):** `metconContextAnalyzer.ts:1163, 1192` copia `m.type` (`MetconProtocolType | null`, che include `'interval'`), mentre `metconContextBridge.ts:497` verifica `VALID_METCON_FORMAT_SET.has(value.type as never)`, che esclude `'interval'`. Quando un utente genera/salva una seduta o routine `interval` e poi la usa come contesto, il bridge rifiuta l'intero `contextAnalysis`. È opportuno includere la correzione (`VALID_METCON_FORMAT_SET.has(...) || value.type === 'interval'`) nella fase attuativa (o subito prima).

8. **Riepilogo garanzie senza `formulaVersion` bump:**
   - Adottando Strategia S-A, **non serve** introdurre `formulaVersion: 2`, **non serve** migrare dati locali o `BACKUP_SCHEMA_VERSION = 2`, **non si alterano** i record S1-R/S1-U/S2/S3 già salvati e tutti i test esistenti su `metconSemanticSnapshot.test.tsx` e `metconIntervalPersistence.test.ts` rimangono soddisfatti.

---

## 5. Decision Matrix A / B / C / D per candidato

**Legenda:**
- **A** = Ammettere in `interval` nella prossima fase `CATALOG-1B` (aggiungendo `'interval'` a `allowedFormats` della variante).
- **B** = Ammettere solo con condizioni esplicite (indicate puntualmente).
- **C** = Rimandare a una fase successiva dedicata (con motivazione).
- **D** = Mantenere esclusa in modo permanente (o fino a rimozione del blocco strutturale di sicurezza/classificazione).

**Profili di condizionamento:** i 5 profili esistenti (`aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, `low_impact_aerobic`) restano **invariati**; nessuna espansione a 8 profili è autorizzata o necessaria.

### 5.1 Tabella decisionale completa (`33` varianti non ammesse tra `eligible` e `conditional`)

| Gruppo | ID variante | Cat. | Scelta | Condizioni esplicite (per B) / Motivazione (per C o D) |
|---|---|---|---|---|
| **Eligible — Cardio (7)** | `vogatore_metcon` | `cardio` | **A** | `secondi [30,180]`, basso impatto, non ridondante, coerente con `aerobic_endurance`, `metabolic_threshold`, `low_impact_aerobic`, `power_sprint` (`workSec` brevi). |
| **Eligible — Cardio (7)** | `skierg` | `cardio` | **A** | `secondi [20,120]`, basso impatto, non ridondante (`pull_vertical`), compatibile con tutti i regimi a intervalli. |
| **Eligible — Cardio (7)** | `tapis_salita_camminata` | `cardio` | **A** | `secondi [30,180]`, `low` impact (unica alternativa camminata indoor per `low_impact_aerobic` con tapis); ammissibile fin da 1B accettando la coesistenza sullo stesso token `[['tapis_roulant']]` con `tapis_roulant` (se `tapis_roulant` resta B/escluso o con `redundancyGroup` esplicito). |
| **Eligible — Cardio (7)** | `curved_treadmill` | `cardio` | **A** | `secondi [20,120]`, pedana non motorizzata istantanea per sprint/intervalli, protetta da `high_impact_excluded_post_fatigue` e `redundancyGroup: 'curved_treadmill'`. |
| **Eligible — Cardio (7)** | `air_runner` | `cardio` | **B** | Ammettere **solo se** si accetta esplicitamente un secondo alias quasi-identico sul medesimo token `[['curved_treadmill']]`; **obbligatorio** mantenere `redundancyGroup: 'curved_treadmill'` per impedirne la co-presenza con `curved_treadmill` e verificare l'assenza di sbilanciamento nei pesi di campionamento del pool cardio (2 voci con identica attrezzatura raddoppiano la probabilità di sorteggio di `curved_treadmill` vs `vogatore`/`skierg`/`air_bike`!). In alternativa, mantenerlo escluso (**C**) in attesa di consolidamento catalogo (G-07). |
| **Eligible — Cardio (7)** | `tapis_roulant` | `cardio` | **B** | Ammettere **solo se**: (1) si accetta l'attrito operativo del tapis motorizzato nei cambi passo in stazioni brevi (`>= 30s`), **oppure** (2) si definisce un `redundancyGroup` condiviso con `tapis_salita_camminata` (o almeno se ne verifica l'accettabilità di co-presenza in `2+` stazioni cardio sullo stesso attrezzo `tapis_roulant`); mantiene `high_impact_excluded_post_fatigue`. |
| **Eligible — Cardio (7)** | `corsa_libera` | `cardio` | **B** | Ammettere **solo se** si valuta l'impatto del range `secondi [45,360]` / `metri [200,1600]` nelle stazioni INTERVAL (fino a 6 minuti in un singolo blocco di un circuito) e l'attrito di transizione outdoor ↔ palestra; senza cap o scelta dedicata del range per `interval`, meglio mantenerla **B** con validazione di durata stazione o rimandarla a una revisione range. |
| **Eligible — Carry (4)** | `dball_carry` | `funzionale` | **A** | `secondi [20,60]`, bilaterale, `low` impact, `[['sandbag_o_dball']]` + `['linear_space']`; ottima stazione di condizionamento/core in INTERVAL. |
| **Eligible — Carry (4)** | `farmer_walk` | `metabolico` | **A** | `secondi [20,60]`, bilaterale, `low` impact, `[['manubri'],['kettlebell']]` + `['linear_space']`; carrier canonico in INTERVAL (anche `home_gym_essential` se l'utente aggiunge `linear_space` in `custom`). |
| **Eligible — Carry (4)** | `farmer_walk_suitcase` | `metabolico` | **B** | Ammettere **solo se**: (1) si accetta che con `secondi [20,60]` (non soggetto alla regola di parità su `ripetizioni`) il cambio braccio a metà durata sia lasciato a cue/esecuzione utente senza suddivisione timer destra/sinistra, e (2) si evita la co-selezione multipla di carry simili nella stessa seduta (`redundancyGroup` attualmente `null` rispetto a `farmer_walk` e `farmer_walk_rack`). |
| **Eligible — Carry (4)** | `farmer_walk_rack` | `metabolico` | **B** | Ammettere **solo se** si accetta l'assenza di `redundancyGroup` condiviso con `farmer_walk` (altrimenti una tupla multi-stazione può estrarre insieme `farmer_walk` + `farmer_walk_rack` + `farmer_walk_suitcase` sugli stessi manubri/kettlebell). |
| **Eligible — Functional (3)** | `thruster_bilanciere` | `funzionale` | **B** | Ammettere **solo se**: (1) si accetta che in `timed_if_available` produca stazioni `prescription` (`ripetizioni [6,21]`, senza `secondi`), rendendo il WOD `partially_evaluable`/`not_evaluable` e **non persistibile a routine secondo D2**, **e** (2) si accetta l'assenza di prescrizione carico in kg (G-02) su un esercizio a `axialLoad: 'high'` privo di `heavy_barbell_cycling`. Finché non esistono carico prescritto (G-02) o opzione `secondi`, è più sicuro tenerlo fuori da `interval` o ammetterlo solo con esplicita accettazione utente di tali limiti. |
| **Eligible — Functional (3)** | `devil_press` | `funzionale` | **B** | Ammettere **solo se** si accetta la natura puramente a `ripetizioni [5,14]` (stazioni `prescription`, non evaluable/persistibile in routine secondo D2 in `timed_if_available`) e l'alto stress lombare/sistemico senza scaling di carico in kg (G-02). |
| **Eligible — Functional (3)** | `man_makers_db` | `funzionale` | **B** | Ammettere **solo se** si accetta la natura puramente a `ripetizioni [4,10]` (stazioni `prescription`, non persistibile in routine secondo D2), il costo temporale elevato per singola rep (5 pattern composti) e l'assenza di scaling di carico (G-02). |
| **Eligible — Ambigue (3)** | `thruster_kettlebell` | `funzionale` | **D** | Esclusa per `incomplete_metadata` (manca `laterality` su unità `ripetizioni`). Non classificare né sbloccare in `CATALOG-1B`. |
| **Eligible — Ambigue (3)** | `kettlebell_clean_jerk` | `funzionale` | **D** | Esclusa per `incomplete_metadata` (manca `laterality` su unità `ripetizioni`). Non classificare né sbloccare in `CATALOG-1B`. |
| **Eligible — Ambigue (3)** | `sandbag_clean` | `funzionale` | **D** | Esclusa per `incomplete_metadata` (manca `laterality` su unità `ripetizioni`). Non classificare né sbloccare in `CATALOG-1B`. |
| **Conditional senza B1B/B1C (5)** | `plank_isometrico` | `metabolico` | **C** | Rimandare a fase dedicata alla revisione `conditional` in `interval` (D1-A impone `allowConditional=false`); tecnicamente compatibile (`secondi [20,60]`), ma non sbloccare `conditional` in `CATALOG-1B`. |
| **Conditional senza B1B/B1C (5)** | `goblet_squat_pausa` | `metabolico` | **C** | Rimandare: `eligibility: 'conditional'`, `specific_formats_only` pensato per lavoro controllato `emom`/`rounds_cap`, bloccata da D1-A. |
| **Conditional senza B1B/B1C (5)** | `floor_press_manubri` | `metabolico` | **C** | Rimandare: `eligibility: 'conditional'`, `specific_formats_only` (`emom`/`amrap`/`rounds_cap`), bloccata da D1-A. |
| **Conditional senza B1B/B1C (5)** | `air_squat_fermo` | `metabolico` | **C** | Rimandare: `eligibility: 'conditional'`, `specific_formats_only` (`emom`/`tabata`/`rounds_cap`), bloccata da D1-A. |
| **Conditional senza B1B/B1C (5)** | `kb_snatch` | `funzionale` | **C** | Rimandare: `eligibility: 'conditional'`, `technical_skill_required` (`advanced`), `lumbarLoad: high`, `unilateral`, bloccata da D1-A. |
| **Conditional con B1B/B1C (11)** | `front_squat`, `stacco_manubri`, `stacco_rumeno_manubri`, `power_clean_bilanciere`, `stacco_terra_bilanciere`, `push_press_bilanciere`, `handstand_pushup`, `clean_and_jerk_bilanciere`, `overhead_squat`, `snatch_bilanciere`, `muscle_up` | varie | **D** | Mantenere rigorosamente escluse: soggette sia a D1-A (`conditional`) sia ai blocchi B1B/B1C (`heavy_barbell_cycling`, `low_fatigue_context`, `machine_or_rack_setup`), che non vanno mai aggirati. |

### 5.2 Impatto sintetico sulle opzioni A vs B per `CATALOG-1B`

- **Pacchetto minimo ad alta sicurezza (solo le `6` decisioni `A`):** `vogatore_metcon`, `skierg`, `tapis_salita_camminata`, `curved_treadmill`, `dball_carry`, `farmer_walk`.
  - **Vantaggi:** **100% dotate di `secondi`** → in modalità default `timed_if_available` generano esclusivamente stazioni `duration` (`evaluable`, persistibili a routine D2), zero conflitti di `redundancyGroup`, zero incremento di tuple `partially_evaluable`, raddoppio reale delle macchine cardio da `3` a **`7` (`+4` cardio distinte)** e introduzione dei primi `2` carry a tempo (`+2` funzionali).
- **Pacchetto esteso (`A` + selezione di `B` previa approvazione condizioni):**
  - Se si includono anche `farmer_walk_suitcase` / `farmer_walk_rack`, occorre accettare (o risolvere con `redundancyGroup` in fase dedicata G-07) la possibile compresenza di più varianti di walk nella stessa seduta.
  - Se si includono `thruster_bilanciere` / `devil_press` / `man_makers_db` senza aggiunta di prescrizioni `secondi`, aumenteranno le sequenze generate in modalità `prescription_only` o miste `partially_evaluable` (`isPersistableToRoutine: false` in `timed_if_available`), perché in `full_gym` il budget tuple (`2400`) e il validation budget (`64`) esamineranno anche combinazioni con stazioni non temporizzate quando `desiredDurationSec` non è richiesto (es. `intervalOptions: { rounds: 3 }`).

---

## 6. Problema separato: note delle 3 varianti ambigue

Verificato direttamente nei file correnti:

1. **`DEFAULT_METCON_NOTES` in `src/utils/metconCandidateAdapter.ts:74-116`:**
   - `sandbag_clean` (`riga 105`): `'Sollevamento da terra a spalla alternata'` — descrive una **esecuzione alternata** ("a spalla alternata"), mentre `laterality` su `sandbag_clean` (`src/data/defaultVariants.ts`) è attualmente **`undefined`** (non classificata).
   - `kettlebell_clean_jerk` (`riga 91`): `'Girata al petto e spinta ad incastro'` — nota generica che non specifica se 1KB (unilateral/alternating) o 2KB (bilateral), coerente con l'attuale stato di ambiguità non risolta.
   - `thruster_kettlebell`: **assente** da `DEFAULT_METCON_NOTES` e privo di `defaultMetconNote` su `defaultVariants.ts`, anche qui per mancata disambiguazione tra esecuzione a 1 KB e 2 KB.
2. **Stato confermato in questo audit:** nessuna delle tre note né la `laterality` delle tre varianti è stata modificata. Il problema resta isolato e rimandato a una fase dedicata di disambiguazione di catalogo (eventuale `CATALOG-1C` o `G-07`).

---

## 7. Impatto architetturale e blueprint per la futura fase `CATALOG-1B`

### 7.1 File da modificare (solo se approvati nella fase esecutiva successiva)

| File | Modifica minima prevista | Motivazione |
|---|---|---|
| `src/types/workout.ts` | Estendere `MetconExerciseMetadata.allowedFormats` a `MetconProtocolType[]` (o mantenere commento JSDoc chiaro distinguendo `ResolvedMetconMovementSemanticSnapshot.allowedFormats?: LegacyMetconProtocolType[]`). | Permettere a livello di tipi TS `'interval'` in `variant.metconMetadata.allowedFormats` lasciando immutato il contratto S1-R `formulaVersion: 1`. |
| `src/utils/metconCatalog.ts` | Aggiungere `METCON_CATALOG_FORMAT_TYPES` / `VALID_METCON_CATALOG_FORMAT_SET` (i 6 formati legacy + `'interval'`) e usarli in `validateMetconExerciseMetadata` (`riga 431`); aggiornare `isVariantMetconAutoEligible` (`riga 924`) rimuovendo la negazione `options.format !== 'interval'` e controllando semplicemente `allowedFormats.includes(options.format)` (`METCON_FORMAT_TYPES` / `VALID_METCON_FORMAT_SET` restano a 6 valori!). | Consente sia la validazione Backup V2 delle varianti con `'interval'` sia l'ammissione in `adaptMetconCandidatePools`, preservando i 6 formati legacy ovunque servano. |
| `src/utils/metconHardFilter.ts` | Aggiornare `MetconHardFilterPolicy.allowedFormats` (`riga 614`) a `readonly MetconProtocolType[] \| null`; in `evaluateMetadataAgainstHardPolicy` (`righe 933-951`) rimuovere la clausola `policy.format === 'interval' \|\|` sostituendola con `!effectiveAllowedFormats.includes(policy.format)` (mantenendo inalterato il blocco `conditional_not_admitted` e tutti i blocchi B1B/B1C). | Permette l'ammissione solo alle varianti che elencano esplicitamente `'interval'` in `allowedFormats`, bloccando tuttora tutte quelle che elencano solo formati legacy o che sono `conditional`. |
| `src/utils/metconCandidateAdapter.ts` | Aggiornare `MetconCandidate.allowedFormats` (`riga 49`) e `CanonicalCatalogFingerprintEntry.af` (`riga 378`) a `MetconProtocolType[]`. | Coerenza di tipo con `MetconExerciseMetadata.allowedFormats` e con `IntervalComposerCandidate.allowedFormats`. |
| `src/utils/metconSemanticSnapshot.ts` | In `buildMetconMovementSemanticSnapshot` (`righe 176-179`), filtrare `normalized.metadata.allowedFormats` con `VALID_ALLOWED_FORMATS.has(...)` (Strategia S-A) ed emettere `undefined` se il risultato filtrato è vuoto. | Impedisce che `'interval'` in catalogo generi snapshot S1-R invalidi (`S3`), preservando `formulaVersion: 1` e Backup V2 al 100%. |
| `src/utils/metconContextLifecycle.ts` | Aggiornare `RoutineMetconMetadataSnapshot.allowedFormats` (`riga 89`) a `readonly MetconProtocolType[] \| undefined`. | Allineamento di tipo per il dirty-tracking editor routine. |
| `src/utils/metconContextBridge.ts` | Correggere `isValidMetconSection` (`riga 497`) accettando `value.type === 'interval'` oltre a `VALID_METCON_FORMAT_SET`. | Evita che un `MetconContextAnalysis` contenente un METCON `interval` venga invalidato dal bridge. |
| `src/data/defaultVariants.ts` | Aggiungere `'interval'` ad `allowedFormats` **esclusivamente** delle varianti approvate (es. le 6 `A` e le eventuali `B` approvate esplicitamente dall'utente). | Espone in modo esplicito e controllato le varianti scelte a `interval`. |
| Test da aggiornare/aggiungere | Aggiornare le asserzioni puntuali sui conteggi `40` (`37 + 3`) e sui fixture/esempi che usavano `vogatore_metcon` come «legacy senza interval» in:<br>- `src/tests/metconHardFilter.test.ts` (`righe 1518-1650`)<br>- `src/tests/metconCandidateAdapter.test.ts` (`righe 854-922`)<br>- `src/tests/metconIntervalPipeline.test.ts` (`righe 577-624`)<br>- `src/tests/m1MetconCatalogEnrichment.test.ts` (`righe 728-741` se asserisce esplicitamente l'array a 4 elementi senza `'interval'`)<br>Aggiungere test dedicati su: S1-R projection & Backup V2 round-trip per varianti con `'interval'`, `metconContextBridge` con `type: 'interval'`, e determinismo/scoring/D2 sulla nuova ammissione. | Evitare falsi positivi sui vecchi conteggi hardcoded `40` mantenendo test rigorosi sulle varianti ancora escluse. |

### 7.2 File che NON devono essere modificati in `CATALOG-1B`

- `src/utils/intervalEngine.ts` (motore esecuzione INTERVAL invariato).
- `src/utils/metconIntervalComposer.ts` (`validateCandidateCompatibility` già verifica `.includes('interval')`, nessuna modifica necessaria).
- `src/utils/metconProfiles.ts` (restano i 5 profili e i relativi `preferredFormats`).
- `src/utils/metconCompositionScorer.ts` & `src/utils/metconCompositionSelector.ts` (scoring Pareto 5D e `totalScore: null` invariati).
- `src/utils/backupService.ts` (`BACKUP_SCHEMA_VERSION = 2` invariato; valida varianti via `validateVariantMetconClassification` aggiornato in `metconCatalog.ts` e snapshot via `validateMetconMovementSemanticSnapshot` invariato con S-A).
- `src/utils/metconDurationPolicy.ts`, `src/utils/metconValidation.ts` (eventuali solo check se necessario, nessun cambio regole durata/D2), benchmark WODs, note fallback delle 3 varianti ambigue (`DEFAULT_METCON_NOTES.sandbag_clean`).

### 7.3 Rischi di retrocompatibilità e assenza di migrazioni

- **Nessuna migrazione richiesta:** né `BACKUP_SCHEMA_VERSION = 2` né `formulaVersion: 1` vengono modificati.
- **Impatto sui test esistenti già mappato:** almeno 4 suite hanno aspettative esplicite sui vecchi numeri D1-A (`40 = 37 + 3`, `vogatore_metcon` usato come esempio escluso, e `m1MetconCatalogEnrichment.test.ts:731` che verifica `allowedFormats` delle 14 varianti `CAT-005` con `.toEqual(['amrap','for_time','rounds_cap','emom'])`). Andranno aggiornate chirurgicamente solo per le varianti effettivamente approvate.
- **Impatto sul `catalogFingerprint`:** cambierà in modo deterministico; nessuna regressione sui dati salvati perché il fingerprint è verificato sintatticamente e non confrontato contro quello corrente nei record storici.

---

## 8. Verifica di preservazione degli invarianti (§8)

| Invariante | Stato nella baseline verificata | Impatto con `CATALOG-1B` proposto |
|---|---|---|
| Massimo `6` movimenti per seduta | `METCON_MAX_TOTAL_MOVEMENTS = 6` (`metconProfiles.ts:143`, `metconValidation.ts:1098`) | Preservato al 100% |
| Massimo `35` min senza storico affidabile | Policy in `metconDurationPolicy.ts` / `metconGenerator.ts` | Preservato al 100% |
| Budget di validazione `64` tentativi | `metconGenerator.ts:3146, 3386-3420` | Preservato al 100% |
| Limite `2400` tuple | `RUNTIME_MAX_TUPLES` (`metconGenerator.ts:3331`) | Preservato al 100% |
| Pareto 5D con `totalScore: null` | `metconCompositionScorer.ts:53,1557`, `metconCompositionSelector.ts:254,477` | Preservato al 100% |
| Hard filter prima dello scoring | `metconGenerator.ts:3189-3609` | Preservato al 100% |
| Determinismo a parità di seed | PRNG locale + ordinamento canonico ASCII | Preservato al 100% (aggiornamento deterministico del `catalogFingerprint`) |
| Principio Snapshot-First (S1-R / S1-U / S2 / S3) | `metconSemanticSnapshot.ts` + `metconContextBridge.ts` | Preservato al 100% con Strategia S-A (`formulaVersion: 1` intatto) |
| Retrocompatibilità record legacy | S2 e vecchi `catalogFingerprint` restano validi | Preservato al 100% |
| Zero prescrizioni in kg | Nessuna prescrizione carico introdotta (G-02 invariato) | Preservato al 100% |
| Benchmark WOD invariati | Fuori perimetro catalogo auto-generato | Preservato al 100% |
| `intervalEngine.ts` invariato | Nessuna dipendenza da `allowedFormats` | Preservato al 100% |
| Backup V2 invariato | `BACKUP_SCHEMA_VERSION = 2` mantenuto | Preservato al 100% |
| 3 varianti ambigue non classificate | `laterality` assente e note intatte | Preservato al 100% |

---

## 9. Verifiche eseguite durante questo audit (READ-ONLY)

Tutti i controlli sono stati eseguiti senza alcuna modifica ai file di codice, configurazione, test o persistenza, e senza eseguire `vite build` / `compile_applet`:

1. **Ispezione statica diretta dei moduli:** `src/types/workout.ts`, `src/utils/metconCatalog.ts`, `src/utils/metconHardFilter.ts`, `src/utils/metconCandidateAdapter.ts`, `src/utils/metconIntervalComposer.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconSpaceGenerator.ts`, `src/utils/metconValidation.ts`, `src/utils/metconSemanticSnapshot.ts`, `src/utils/metconContextBridge.ts`, `src/utils/metconContextAnalyzer.ts`, `src/utils/metconContextLifecycle.ts`, `src/utils/metconInventory.ts`, `src/utils/metconProfiles.ts`, `src/utils/intervalEngine.ts`, `src/utils/backupService.ts` e delle suite `src/tests/metconHardFilter.test.ts`, `src/tests/metconCandidateAdapter.test.ts`, `src/tests/metconIntervalPipeline.test.ts`, `src/tests/metconDomainContracts.test.ts`, `src/tests/metconSemanticSnapshot.test.tsx`, `src/tests/m1MetconCatalogEnrichment.test.ts`.
2. **Query read-only sul catalogo (`npx tsx -e`):** verificati conteggi esatti su `INITIAL_EXERCISE_VARIANTS` (`101` totali = `57` `eligible` + `16` `conditional` + `28` `not_eligible`), conteggi di ammissione su tutti i preset (`bodyweight_only`: `7`, `home_gym_essential`: `22`, `full_gym`: `40 = 37 + 3`), e classificazione completa di tutte le `33` varianti non ammesse tra `eligible` e `conditional`.
3. **Controllo versione ambiente e TypeScript:**
   - `npx vitest --version`: `vitest/5.1.2` (exit code `0`)
   - `node -v`: `v22.24.0` (exit code `0`)
   - `npm -v`: `10.9.9` (exit code `0`)
   - `npx tsc --noEmit`: exit code `0`, zero errori TypeScript.
   - *Nota:* non è stata eseguita l'intera suite Vitest in questa fase audit né alcuna build (`dist/` non toccato); `"lint"` di progetto coincide con `tsc --noEmit` (nessun ESLint configurato).

---

## 10. Chiusura audit e decisioni richieste all'utente prima di avviare `CATALOG-1B`

Prima di autorizzare la fase esecutiva `METCON-CATALOG-1B`, sono richieste al committente le seguenti conferme esplicite:

1. **Perimetro varianti da ammettere in `CATALOG-1B`:**
   - Confermare l'ammissione del **pacchetto `A` (6 varianti a tempo 100% `evaluable`):** `vogatore_metcon`, `skierg`, `tapis_salita_camminata`, `curved_treadmill`, `dball_carry`, `farmer_walk`?
   - Decidere per ciascuna delle **8 varianti `B`** se includerla in `1B` (accettando le condizioni indicate) o rimandarla (`C`):
     - Cardio: `air_runner` (alias `curved_treadmill`), `tapis_roulant` (lavoro motorizzato + coesistenza con `tapis_salita_camminata`), `corsa_libera` (range fino a `360s` / `1600m`);
     - Carry: `farmer_walk_suitcase` (unilaterale a tempo senza split automatico destra/sinistra), `farmer_walk_rack` (coesistenza con `farmer_walk`);
     - Funzionali a sole `ripetizioni` (generano stazioni non temporizzate / non persistibili a routine D2 in `timed_if_available`, senza prescrizione kg G-02): `thruster_bilanciere`, `devil_press`, `man_makers_db`.
2. **Conferma strategia Snapshot S1-R (`formulaVersion: 1`):**
   - Approvare la **Strategia S-A** (filtrare `'interval'` da `snapshot.allowedFormats` in `buildMetconMovementSemanticSnapshot` mantenendo S1-R rigorosamente sui 6 valori `LegacyMetconProtocolType` per piena compatibilità Backup V2 cross-versione), oppure preferire **Strategia S-B** (ammettere `'interval'` in `VALID_ALLOWED_FORMATS` dentro `formulaVersion: 1`)?
3. **Conferma fix collaterale `metconContextBridge.ts:497`:**
   - Approvare l'inclusione nel perimetro minimo di `CATALOG-1B` dell'allineamento `isValidMetconSection` (`value.type === 'interval'`) affinché il Context Bridge non invalidi contesti con precedenti sedute/routine `interval`?
4. **Conferma blocco `C` / `D`:**
   - Confermare che le `16` varianti `conditional` (incluse le `5` prive di blocchi B1B/B1C) e le `3` varianti ambigue (`thruster_kettlebell`, `kettlebell_clean_jerk`, `sandbag_clean` + `DEFAULT_METCON_NOTES.sandbag_clean`) restano escluse e intatte in `CATALOG-1B`.

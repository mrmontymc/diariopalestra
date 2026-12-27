# M.4.3.4-R5.2.2-B — Hard Filter, Candidate Adapter & Mono-Cardio Opt-in (Implementation Report)

**Fase:** `M.4.3.4-R5.2.2-B`  
**Modalità:** `ACT — CONTROLLED IMPLEMENTATION`  
**Workspace:** `/app/applet`  
**Progetto:** IronTrack / `diariopalestra`  
**Documento architetturale di riferimento:** `docs/audit/R5-2-2-integration-preimplementation-analysis.md`  
**Baseline precedente:** `M.4.3.4-R5.2.2-A — COMPLETED — ACCEPTED` (`1190/1190` test)  
**Verdetto finale:** **`R5.2.2-B COMPLETED — ACCEPTED`**

---

## 1. Baseline e ambiente

| Voce | Valore verificato |
|---|---|
| Workspace | `/app/applet` |
| Baseline TypeScript pre-modifica | `npx tsc --noEmit` → exit **`0`** (`BASELINE_TSC_EXIT=0`) |
| Suite test post-`R5.2.2-A` | `83/83` file, `1190/1190` test |
| Suite test post-`R5.2.2-B` | **`83/83` file, `1197/1197` test** (`+7` nuovi test mirati) |
| Catalogo attivo (`INITIAL_EXERCISE_VARIANTS`) | `101` varianti totali (`0` archiviate) |
| Decisioni vincolanti preservate | **D1-A**, **D2** (C/E), **D3** (opt-in B), **D4** (C), **D5**, **D6** |
| Sottofasi successive | `R5.2.2-C..F` e `R5.3` **non iniziate** |

---

## 2. Stato Git e lint

- **Git:** **`NO_GIT`** (`.git` assente nel workspace; nessuna operazione Git di scrittura eseguita e nessun diff Git ispezionato).
- **ESLint:** **`NO_ESLINT_CONFIG`** (nessun file `eslint.config.*` o `.eslintrc*` presente nel workspace; si segnala che `package.json` mappa `"lint": "tsc --noEmit"`, quindi TypeScript **non** è confuso con ESLint).

---

## 3. File modificati e motivazione individuale

### 3.1 File di produzione modificati (5 file)

| File | Motivazione |
|---|---|
| `src/utils/metconCatalog.ts` | Importato `MetconProtocolType`, esteso `MetconAutoEligibilityOptions.format` a `MetconProtocolType` e aggiornato il controllo `allowedFormats` in `isVariantMetconAutoEligible()` affinché `'interval'` sia escluso contro `allowedFormats` legacy espliciti e non vuoti (D1-A), senza modificare `VALID_METCON_FORMAT_SET` né la validazione persistente. |
| `src/utils/metconHardFilter.ts` | Importato `MetconProtocolType`, estesi `MetconHardFilterContext.format` e `ResolvedMetconHardPolicy.format` a `MetconProtocolType`, accettato `'interval'` come `allowed_format` in `resolveHardFilterPolicyFromConstraints()` (senza modificare `VALID_METCON_FORMAT_SET`), e aggiornato `evaluateMetadataAgainstHardPolicy()` affinché `'interval'` venga marcato `'format_incompatible'` rispetto a `allowedFormats` legacy espliciti e `specific_formats_only`. |
| `src/utils/metconCandidateAdapter.ts` | Esteso `MetconCandidateFilterOptions.format` a `MetconProtocolType` (lasciando `MetconCandidate.allowedFormats` e `CanonicalCatalogFingerprintEntry.af` legacy), e implementato l'adattatore puro, deterministico e immutabile `toIntervalComposerCandidate(candidate: MetconCandidate): IntervalComposerCandidate` con clonazione difensiva dei metadati e della variante. |
| `src/utils/metconSpaceGenerator.ts` | Aggiunta l'opzione esplicita opt-in `allowZeroFunctionals?: boolean` a `MetconSpaceGeneratorOptions` (default `false`): quando `true` e `targetFunctionalCount === 0`, emette esclusivamente tuple mono-cardio `{ functionals: [], cardio }` validate contro hard policy e `cardioPolicy !== 'prohibited'`, impedendo tuple vuote prive di cardio e lasciando invariati i target non nulli e il comportamento legacy. |
| `src/utils/metconCompositionSelector.ts` | Aggiunta l'opzione esplicita opt-in `allowCardioOnly?: boolean` a `MetconCompositionSelectorParams` (default `false`): quando `true`, ammette tuple con `functionals: []` solo se `tuple.cardio` è un candidato cardio valido (`cardio.isCardio === true`) e `scored.totalScore === null`. Cinque dimensioni Pareto, dominanza, pesi (assenti), gestione non valutabili e ordinamento legacy restano inalterati. |

### 3.2 File autorizzati ispezionati e non modificati (1 file)

- `src/utils/metconConstraintBuilder.ts`: ispezionato integralmente; già emette correttamente `hard_allowed_format` (`value: 'interval'`), preserva `hard_policy_specific_formats_only` (`'requires_explicit_allowed_formats'`), emette `profile_format_mismatch_soft` senza fallback né sovrascrittura del formato esplicito e mantiene `soft_profile_preferred_formats` privo di `'interval'`. Nessuna modifica necessaria (verificato con test dedicato).

### 3.3 File di test modificati (5 file)

1. `src/tests/metconHardFilter.test.ts` (`+2` test)
2. `src/tests/metconConstraintBuilder.test.ts` (`+1` test)
3. `src/tests/metconCandidateAdapter.test.ts` (`+2` test)
4. `src/tests/metconSpaceGenerator.test.ts` (`+1` test)
5. `src/tests/metconCompositionSelector.test.ts` (`+1` test)

### 3.4 File creati (1 file di report)

1. `docs/audit/R5-2-2-B-hard-filter-adapter-mono-cardio-report.md`

### 3.5 File eliminati

Nessuno.

---

## 4. Implementazione D1-A e conteggi quantitativi

La politica **D1-A** è stata applicata riutilizzando esclusivamente i predicati condivisi esistenti:
- `isVariantMetconAutoEligible()` in `src/utils/metconCatalog.ts` (usata anche da `adaptMetconCandidatePools()` in `src/utils/metconCandidateAdapter.ts`);
- `evaluateMetadataAgainstHardPolicy()` in `src/utils/metconHardFilter.ts` (usata sia da `evaluateCandidateHardConstraints()` sia da `evaluateMetconCandidateHardPolicy()`).

Nessuna seconda implementazione indipendente della logica di eleggibilità è stata introdotta.

**Partizione quantitativa verificata sia tramite analisi statica (`npx tsx`) sia tramite test automatici (`metconHardFilter.test.ts` e `metconCandidateAdapter.test.ts`) su tutte le `101` varianti di `INITIAL_EXERCISE_VARIANTS` con inventario completo (attrezzatura + ambiente) e `userLevel: 'advanced'`:**

| Categoria | Conteggio | Modalità verifica |
|---|---:|---|
| Totale varianti catalogo | **101** | Statico + test automatico |
| Varianti archiviate | **0** | Statico |
| Varianti incomplete / `not_eligible` (senza metadati C.2 completi) | **28** | Statico + test automatico |
| Varianti `conditional` escluse (tutte con `allowedFormats` legacy esplicito) | **16** | Statico + test automatico |
| Varianti `eligible` escluse per `allowedFormats` legacy incompatibile | **14** | Statico + test automatico |
| Varianti `eligible` ammesse per `'interval'` | **43** | Statico + test automatico |
| — di cui funzionali | **40** | Statico + test automatico |
| — di cui cardio (`air_bike`, `jump_rope_du`, `shuttle_run_metcon`) | **3** | Statico + test automatico |

Controllo di disgiunzione senza doppi conteggi: **`43 + 14 + 16 + 28 = 101`**.

Nessuna variante tra le 43 ammesse ha `technicalComplexity: 'advanced'` o restrizioni diverse da `high_impact_excluded_post_fatigue` (che resta applicata quando attiva nel contesto/richiesta).

---

## 5. Verifica delle 16 conditional e delle 14 eligible escluse

### 5.1 16 varianti conditional escluse (anche con `allowConditional: true`)

Verificate tramite test automatico (`metconHardFilter.test.ts` e `metconCandidateAdapter.test.ts`) e analisi statica:
- **4 con `specific_formats_only`:** `goblet_squat_pausa`, `plank_isometrico`, `floor_press_manubri`, `air_squat_fermo`.
- **12 con `allowedFormats` legacy esplicito (senza `specific_formats_only`):** `front_squat`, `stacco_manubri`, `stacco_rumeno_manubri`, `power_clean_bilanciere`, `kb_snatch`, `stacco_terra_bilanciere`, `push_press_bilanciere`, `handstand_pushup`, `clean_and_jerk_bilanciere`, `overhead_squat`, `snatch_bilanciere`, `muscle_up`.

Con `allowConditional: true` e `userLevel: 'advanced'`, tutte e 16 restituiscono motivo `format_incompatible` in `filterMetconCandidatesWithDiagnostics()` e risultano assenti in `adaptMetconCandidates(..., { format: 'interval', allowConditional: true })`.

### 5.2 14 varianti eligible escluse per `allowedFormats` legacy esplicito

- **7 cardio:** `vogatore_metcon`, `skierg`, `tapis_roulant`, `curved_treadmill`, `air_runner`, `tapis_salita_camminata`, `corsa_libera`.
- **7 funzionali:** `thruster_bilanciere`, `devil_press`, `dball_carry`, `man_makers_db`, `farmer_walk`, `farmer_walk_suitcase`, `farmer_walk_rack`.

Tutte restituiscono motivo `format_incompatible` per `format: 'interval'` e restano invece valutate normalmente per i formati legacy (es. `vogatore_metcon` ammessa per `amrap`).

---

## 6. Implementazione dell'adattatore `toIntervalComposerCandidate`

`toIntervalComposerCandidate(candidate: MetconCandidate): IntervalComposerCandidate` è stato aggiunto in `src/utils/metconCandidateAdapter.ts` con import solo-tipo (`import type { IntervalComposerCandidate } from './metconIntervalComposer'`, nessuna dipendenza circolare runtime).

Caratteristiche verificate:
- Mapping esatto e privo di cast forzati di `variantId`, `name`, `primaryPattern`, `prescriptions`, `isCardio`, `allowedFormats` (con fallback a `metadata.allowedFormats` se `candidate.allowedFormats` è `undefined`), `eligibility`, `eligibilityRestrictions`, `note` e `variant`.
- Nessun `movement` fittizio generato, nessuna prescrizione o metadata inventati, nessun valore `'interval'` aggiunto ad `allowedFormats`.
- Clonazione difensiva pura di `prescriptions`, `allowedFormats`, `eligibilityRestrictions` e `variant` (inclusi `secondaryPatterns`, `secondaryMuscles`, `metconMetadata` e relativi array annidati) tramite `cloneMetconExerciseMetadata()` e `cloneExerciseVariantForAdapter()`.
- Preserva `undefined` quando `allowedFormats`, `eligibilityRestrictions`, `note` o `variant` non sono presenti (non converte `undefined` in `[]`).
- Deterministica, priva di effetti collaterali e non invoca `composeIntervalSequence()`.

---

## 7. Implementazione `allowZeroFunctionals`

In `src/utils/metconSpaceGenerator.ts`:
- Aggiunto `readonly allowZeroFunctionals?: boolean;` a `MetconSpaceGeneratorOptions` (default `false`).
- Guard espliciti:
  - `!Number.isInteger(targetFunctionalCount) || targetFunctionalCount < 0` → restituisce `buildEmptyResult(0)`.
  - `targetFunctionalCount === 0 && !allowZeroFunctionals` → restituisce `buildEmptyResult(0)` (comportamento legacy identico).
- Quando `targetFunctionalCount === 0 && allowZeroFunctionals === true`:
  - `searchOrderFunctionals` resta `[]` (`boundedFunctionalPoolCount: 0`); `candidatesRejectedByConstraints` conteggia i soli candidati cardio scartati dalle hard policy.
  - Se `effectiveCardioPolicy === 'prohibited'` oppure `searchOrderCardio.length === 0`, restituisce risultato vuoto senza emettere tuple.
  - In `emitTuplesAtLeaf()`, per `isZeroFunctionalMode === true`, emette esclusivamente `{ functionals: [], cardio }` per ogni `cardio` compatibile, senza mai emettere `{ functionals: [], cardio: undefined }` (nemmeno con `cardioPolicy: 'optional'` o `'prefer_if_available'`).
- Quando `targetFunctionalCount > 0`, `allowZeroFunctionals` non rilassa mai il conteggio dei movimenti funzionali.

---

## 8. Implementazione `allowCardioOnly`

In `src/utils/metconCompositionSelector.ts`:
- Aggiunto `readonly allowCardioOnly?: boolean;` a `MetconCompositionSelectorParams` (default `false`).
- Filtro `structurallyValid`:
  - Richiede sempre `entry`, `entry.tuple`, `entry.scored`, `entry.scored.totalScore === null` e `Array.isArray(entry.tuple.functionals)`.
  - Se `entry.tuple.functionals.length > 0`, ammette come nel comportamento legacy.
  - Se `entry.tuple.functionals.length === 0`, ammette esclusivamente se `allowCardioOnly === true` **e** `entry.tuple.cardio` è un oggetto valido con `cardio.isCardio === true`.
  - Composizioni completamente vuote (`functionals: []`, `cardio: undefined`) o con `cardio.isCardio !== true` sono sempre escluse.

---

## 9. Verifica di compatibilità legacy

- Tutti i 6 formati legacy (`amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `free`) restano inalterati in `metconCatalog.ts`, `metconHardFilter.ts`, `metconConstraintBuilder.ts`, `metconCandidateAdapter.ts`.
- `catalogFingerprint` su `INITIAL_EXERCISE_VARIANTS` rimane bit-for-bit identico tra chiamate standard e chiamate con `{ format: 'interval' }` / `{ format: 'interval', allowConditional: true }`.
- Con `allowZeroFunctionals` omesso o `false`, `generateCandidateSpaceWithDiagnostics()` mantiene invariato il comportamento legacy.
- Con `allowCardioOnly` omesso o `false`, `selectScoredComposition()` mantiene invariato il comportamento legacy.
- L'intera suite esistente (inclusi `metconDurationPolicy.test.ts`, `metconIntervalR4.test.ts`, `metconIntervalComposer.test.ts`, `metconSemanticSnapshot.test.tsx`, `backupService.test.ts` e tutti i test UI) è superata senza modifiche.

---

## 10. Verifica delle cinque dimensioni Pareto e di `totalScore: null`

- `SCORE_DIMENSIONS` (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`), `paretoDominates()`, `computeParetoFrontier()`, il tie-break deterministico da seed e la gestione di `allDimensionsNonEvaluable` non sono stati modificati.
- `entry.scored.totalScore !== null` continua a essere escluso.
- Nessun valore `null`, `'not_evaluable'`, `'partially_evaluable'` o `'not_applicable'` viene convertito in `0` (verificato esplicitamente nel test `allowCardioOnly` con tutte le dimensioni non valutabili).
- Nessun punteggio sintetico o peso viene introdotto per composizioni mono-cardio.

---

## 11. Test eseguiti con risultati effettivi

| Esecuzione | Comando | Exit code | Risultato |
|---|---|---:|---|
| Test mirati (5 file autorizzati) | `npx vitest run src/tests/metconHardFilter.test.ts src/tests/metconConstraintBuilder.test.ts src/tests/metconCandidateAdapter.test.ts src/tests/metconSpaceGenerator.test.ts src/tests/metconCompositionSelector.test.ts` | **`0`** | **`5 passed (5)` file, `133 passed (133)` test**, durata **`10.61s`** (`metconHardFilter`: 47, `metconCandidateAdapter`: 23, `metconSpaceGenerator`: 43, `metconConstraintBuilder`: 12, `metconCompositionSelector`: 8) |
| Suite completa Vitest | `npx vitest run` | **`0`** | **`83 passed (83)` file, `1197 passed (1197)` test**, durata **`264.70s`** (`+7` rispetto a `1190` di `R5.2.2-A`) |

---

## 12. TypeScript e build

| Controllo | Comando | Exit code | Risultato |
|---|---|---:|---|
| TypeScript baseline | `npx tsc --noEmit` | **`0`** | `BASELINE_TSC_EXIT=0` |
| TypeScript finale | `npx tsc --noEmit` | **`0`** | `TSC_EXIT=0` (dopo correzione del cast readonly nel solo test di immutabilità in `metconCandidateAdapter.test.ts`) |
| ESLint | — | N/D | **`NO_ESLINT_CONFIG`** (non eseguito, non dichiarato superato) |
| Build di produzione + PWA | `npm run build` (`vite build`) | **`0`** | `vite v8.3.6`, **`1951 modules transformed`**, durata **`1.95s`**, **`PWA v2.0.0`**, `mode: generateSW`, **`precache 20 entries (3017.88 KiB)`**, generati `dist/sw.js` e `dist/workbox-afac4cd2.js` |

**Warning non bloccanti rilevati in build:**
- Warning Vite su `__dirname` (`vite.config.ts:89:27`) legato al loader nativo futuro.
- Warning bundle size > 500 kB (`dist/assets/index-B8TO0EsP.js`: 2,516.59 kB | gzip: 611.67 kB).

---

## 13. Invarianti verificate

| Invariante | Stato |
|---|---|
| `src/data/defaultVariants.ts` invariato | **VERIFICATA** |
| Snapshot semantici S1-R e `formulaVersion: 1` invariati | **VERIFICATA** |
| `VALID_ALLOWED_FORMATS` e `VALID_METCON_FORMAT_SET` invariati | **VERIFICATA** |
| `catalogFingerprint` e versione invariati | **VERIFICATA** |
| 16 varianti conditional escluse (anche con `allowConditional: true`) | **VERIFICATA** |
| 14 varianti eligible con `allowedFormats` legacy escluse | **VERIFICATA** |
| 5 dimensioni Pareto e `totalScore: null` invariati | **VERIFICATA** |
| Zero coercizione `null` / `not_evaluable` / `partially_evaluable` / `not_applicable` → `0` | **VERIFICATA** |
| Comportamenti legacy AMRAP, For Time, EMOM invariati | **VERIFICATA** |
| Contratti e normalizzazione R5.2.2-A preservati | **VERIFICATA** |
| Composer puro R5.2.1 e `intervalEngine.ts` invariati | **VERIFICATA** |
| Backup V2 e `BACKUP_SCHEMA_VERSION = 2` invariati | **VERIFICATA** |
| 5 campi canonici `MetconGenerationMetadata` invariati | **VERIFICATA** |

---

## 14. Eventuali limitazioni o deviazioni

1. **Stato ambiente:** `NO_GIT` e `NO_ESLINT_CONFIG`; warning build non bloccanti su `__dirname` e chunk size.
2. **Verifica runtime/browser:** non eseguita manualmente su browser in questa fase; la generazione `'interval'` nella pipeline non è ancora abilitata (fasi C/D/E).
3. **Output troncato di Vitest:** l'output della suite completa ha superato il buffer di visualizzazione nelle prime righe, ma il riepilogo finale è stato riportato integralmente (`83 passed (83)`, `1197 passed (1197)`, exit `0`, durata `264.70s`).
4. **Cast locale nel solo test di immutabilità:** `src/tests/metconCandidateAdapter.test.ts` usa un cast `as unknown as Array<...>` esclusivamente per tentare una mutazione runtime sulle proprietà `readonly` restituite da `toIntervalComposerCandidate()` e verificare che il candidato sorgente resti intatto. Nessun `any` o cast forzato nei moduli di produzione.
5. **Nessun file extra modificato:** tutte le modifiche sono strettamente contenute nel perimetro autorizzato dalla Sezione 3.

---

## 15. File non modificati e conferma del rispetto del perimetro

Confermati **non modificati** (zero scritture effettuate):
- `src/utils/metconGenerator.ts`
- `src/utils/metconCompositionScorer.ts`
- `src/utils/metconIntervalComposer.ts`
- `src/utils/intervalEngine.ts`
- `src/utils/backupService.ts`
- `src/utils/metconSemanticSnapshot.ts`
- `src/data/defaultVariants.ts`
- `src/components/*`
- `src/utils/metconConstraintBuilder.ts` *(ispezionato, già conforme)*
- `src/utils/metconValidation.ts` e `src/types/workout.ts`

Nessuna integrazione è stata introdotta in `generateRandomMetcon()`, nessun `preferredType: 'interval'` è stato collegato alla generazione effettiva e nessuna modifica appartenente alle fasi C, D, E o F è stata anticipata.

---

## Verdetto finale

**`R5.2.2-B COMPLETED — ACCEPTED`**

- La politica **D1-A**, l'adattatore puro `toIntervalComposerCandidate()`, `allowZeroFunctionals` e `allowCardioOnly` sono implementati e verificati senza alterare catalogo, snapshot, fingerprint, scoring Pareto, composer R5.2.1 o comportamenti legacy.
- `npx tsc --noEmit` → exit `0`; test mirati → `5/5` file, `133/133` test (`10.61s`); suite completa → `83/83` file, `1197/1197` test (`264.70s`); `npm run build` → exit `0` con PWA `v2.0.0`.

---

**STOP FINALE** — Fase `M.4.3.4-R5.2.2-B` conclusa. In attesa della revisione del report e dell'approvazione esplicita dell'utente prima di avviare `R5.2.2-C`.

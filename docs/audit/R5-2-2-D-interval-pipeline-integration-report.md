# M.4.3.4-R5.2.2-D-R1 — INTERVAL Generator Pipeline Integration & Contract Unblocking Report

- **Progetto:** IronTrack (`mrmontymc/diariopalestra`)
- **Workspace:** `/app/applet`
- **Fase:** `M.4.3.4-R5.2.2-D-R1` (`CONTROLLED IMPLEMENTATION` — estensione correttiva di `M.4.3.4-R5.2.2-D`)
- **Data report:** 2026-12-28
- **Stato Git:** `NO_GIT` (nessuna cartella `.git`; nessun diff Git simulabile o ispezionabile)
- **Stato ESLint:** `NO_ESLINT_CONFIG` (`npm run lint` esegue `tsc --noEmit`, non ESLint)
- **Esito fase:** **`R5.2.2-D-R1 — COMPLETED`**

---

## 1. Sintesi esecutiva

I 3 blocchi architetturali e contrattuali individuati nella precedente iterazione `M.4.3.4-R5.2.2-D` (`BLOCKED`) sono stati risolti restando rigorosamente nel perimetro autorizzato di **10 file**, senza modificare file READ-ONLY, senza duplicare composer/pipeline/budget e senza introdurre `any` o cast forzati:

1. **Composer puro (`composeIntervalSequence`)**: aggiunto supporto **opt-in esplicito** `allowCardioOnly?: boolean` per composizioni mono-cardio (`functionalCandidates: []` con almeno un candidato cardio valido); liste entrambe vuote e candidati non-cardio in modalità mono-cardio continuano a essere rifiutati.
2. **Contratti di normalizzazione (`metconEngine.ts`, `metconProfiles.ts`)**: `functionalCount` esteso a `0 | 1 | 2 | 3` **esclusivamente** quando `preferredFormat === 'interval'`; i formati legacy (`amrap`, `for_time`, `emom`), `'random'` e omesso restano vincolati a `2 | 3` con errore `invalid_movement_count`.
3. **Integrazione pipeline comune (`generateRandomMetcon`)**: integrato `composeIntervalSequence()` nel ramo `preferredType: 'interval'` riusando integralmente `filterMetconCandidatesWithDiagnostics()`, `generateMetconCandidateSpace()`, `metconCompositionScorer`, `selectScoredComposition()` (Pareto 5D con `totalScore: null`), `validateGeneratedMetcon()`, cache canonica `v2|interval|...` e budget globale unico `64`, con overload TypeScript sound (`IntervalGeneratedMetcon` per `'interval'`, `GeneratedMetcon` per legacy/`'random'`/omesso, `AnyGeneratedMetcon` per unioni generali).
4. **Guardie UI minime (3 consumer)**: `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx` e `RoutineEditorModal.tsx` tipizzano esplicitamente `AnyGeneratedMetcon` e rifiutano in modo non distruttivo i risultati `isIntervalGeneratedMetcon(...)` senza toccare `toMetconConfig()` / `toMetconResultLog()` (riservati a `R5.2.2-E`).

---

## 2. Baseline e ambiente di verifica

- **Workspace:** `/app/applet`
- **Stato Git:** `NO_GIT`
- **ESLint reale:** `NO_ESLINT_CONFIG`
- **Bundler / Test runner verificati:** `vite v8.3.6`, `PWA v2.0.0` (`generateSW`), `vitest v5.1.2`
- **Baseline di riferimento:** `M.4.3.4-R5.2.2-C-R1` accettata; `M.4.3.4-R5.2.2-D` inizialmente fermata come `BLOCKED` (baseline `npx tsc --noEmit` exit `0`).
- **Nota nominale confermata:** l'unica funzione esportata dal composer puro (`src/utils/metconIntervalComposer.ts`) è `composeIntervalSequence()`, non `composeMetconInterval()`.

---

## 3. Verifica del perimetro autorizzato (10 file)

| # | File | Stato | Ruolo nella fase `D-R1` |
|---|---|---|---|
| 1 | `src/utils/metconGenerator.ts` | Modificato | Integrazione ramo `'interval'`, overload sound `generateRandomMetcon()`, validazioni D2/D3/D4/D5, riuso pipeline/cache/budget 64 |
| 2 | `src/utils/metconIntervalComposer.ts` | Modificato | Opt-in `allowCardioOnly?: boolean` su `IntervalComposerInput` per `functionalCandidates: []` |
| 3 | `src/types/metconEngine.ts` | Modificato | `functionalCount?: 0 \| 1 \| 2 \| 3` e `functionalCount: 0 \| 1 \| 2 \| 3 \| null` |
| 4 | `src/utils/metconProfiles.ts` | Modificato | `functionalCount` `0 \| 1` ammesso solo con `preferredFormat === 'interval'` (narrowing senza cast) |
| 5 | `src/components/MetconGeneratorModal.tsx` | Modificato | Tipizzazione `AnyGeneratedMetcon` e guardia `isIntervalGeneratedMetcon(...)` non distruttiva |
| 6 | `src/components/MetconCustomizerModal.tsx` | Modificato | Tipizzazione `AnyGeneratedMetcon` e guardia `isIntervalGeneratedMetcon(...)` non distruttiva |
| 7 | `src/components/RoutineEditorModal.tsx` | Modificato | Tipizzazione `AnyGeneratedMetcon` e guardia `isIntervalGeneratedMetcon(...)` non distruttiva |
| 8 | `src/tests/metconIntervalPipeline.test.ts` | Modificato | Sezione `8. R5.2.2-D-R1` (8 nuovi test E2E su `generateRandomMetcon({ preferredType: 'interval' })`) |
| 9 | `src/tests/metconIntervalComposer.test.ts` | Modificato | Sezione `I. Mono-cardio opt-in e validazioni` (5 nuovi test unitari su `composeIntervalSequence()`) |
| 10 | `docs/audit/R5-2-2-D-interval-pipeline-integration-report.md` | Aggiornato | Questo report conclusivo `R5.2.2-D-R1` |

### File READ-ONLY preservati integralmente (nessuna modifica)
`metconCandidateAdapter.ts`, `metconValidation.ts`, `intervalEngine.ts`, `metconHardFilter.ts`, `metconSpaceGenerator.ts`, `metconCompositionSelector.ts`, `metconCompositionScorer.ts`, `metconSemanticSnapshot.ts`, `metconTiming.ts`, `backupService.ts`, `defaultVariants.ts` e **tutti** gli altri file di test esistenti (inclusi `metconGeneratorM3291.test.ts` e `routineEditorMetconContextLifecycleB4.test.tsx`).

---

## 4. Dettaglio delle modifiche per intervento (A–D)

### A. `src/utils/metconIntervalComposer.ts`
- Aggiunto `readonly allowCardioOnly?: boolean;` a `IntervalComposerInput`.
- Validazione esplicita di tipo booleano quando definito.
- `functionalCandidates: []` consentito **solo** quando `allowCardioOnly === true` e `cardioCandidates.length > 0`.
- Input con entrambe le liste vuote rifiutato con `station_composition_failed`.
- Candidati non-cardio (`isCardio !== true`) in modalità mono-cardio rifiutati con `invalid_composer_input`.
- Preservati ordinamento deterministico, compatibilità D1-A e contratti R4/R5.1.

### B. `src/types/metconEngine.ts` e `src/utils/metconProfiles.ts`
- `MetconGenerationRequest.functionalCount` esteso a `0 | 1 | 2 | 3` e `NormalizedMetconGenerationRequest.functionalCount` a `0 | 1 | 2 | 3 | null`.
- `normalizeMetconGenerationRequest()` ammette `0 | 1` esclusivamente quando `preferredFormat === 'interval'`; per `amrap`, `for_time`, `emom`, `random` o formato omesso emette diagnostica `invalid_movement_count`.
- Narrowing esplicito basato su confronti di valore (`rawCount === 2 || rawCount === 3`, `isIntervalRequest && (rawCount === 0 || rawCount === 1)`) senza alcun cast.

### C. `src/utils/metconGenerator.ts`
- Esteso `GeneratorOptions` con:
  - `preferredType?: MetconRuntimeValidationFormat | 'random'`
  - `functionalCount?: 0 | 1 | 2 | 3`
  - `allowZeroFunctionals?: boolean`
  - `allowCardioOnly?: boolean`
  - mantenuto `contextAnalysis?: MetconContextAnalysis` (allineato a tutti i consumer e test READ-ONLY).
- Aggiunti helper interni dedicati al ramo `'interval'`: `buildIntervalFailureResult()`, `buildEffectiveIntervalOptions()`, `buildIntervalTitleAndInstructions()`, `tryExecuteSingleIntervalPipelineSpec()`, `runControlledFallbackForInterval()`.
- `buildInvalidOptionsResult()` restituisce `IntervalGeneratedMetcon` (`durationMin: null`, `timeCapSec: null`, `isPersistableToRoutine: false`) quando `preferredType === 'interval'` o `resolvedType === 'interval'`.
- Validazione rigorosa delle opzioni `'interval'`:
  - `allowZeroFunctionals` e `allowCardioOnly` rifiutati sui formati legacy;
  - `functionalCount: 0` richiede doppio opt-in (`allowZeroFunctionals === true && allowCardioOnly === true`) e `cardioPolicy !== 'prohibited'`;
  - rifiuto dell'alias `targetDurationSec` e di conflitti tra `durationMin` e `desiredDurationSec`;
  - nei rami `inventory_unspecified` / `inventory_invalid` / `inventory_conflicting`, `missing_cardio`, `insufficient_candidates` e `invalid_options`, il formato `'interval'` restituisce `IntervalGeneratedMetcon` con durate `null` (zero sentinel `0`).
- Overload pubblici **sound** su `generateRandomMetcon`:
  1. `(options: GeneratorOptions & { preferredType: 'interval' }): IntervalGeneratedMetcon`
  2. `(options?: GeneratorOptions & { preferredType?: MetconSupportedGeneratorFormat | 'random' }): GeneratedMetcon`
  3. `(options?: GeneratorOptions): AnyGeneratedMetcon`
- `selectCandidateFormatOrder()`, `validateCandidateWithGlobalBudget()`, `MetconValidationCache`, budget globale `64`, `toMetconConfig()` e `toMetconResultLog()` lasciati intatti.
- Correzioni di narrowing TypeScript emerse nella verifica finale (`explicitCount: 2 | 3 | undefined` nel fallback legacy, `invalidComposerError` per correlare il controllo di nullabilità su `lastComposerFailure`, narrowing diretto `options.preferredType === 'interval'` in `filterMetconCandidatesWithDiagnostics`).

### D. Consumer UI (guardie minime)
- **Perché `isIntervalGeneratedMetcon(gen)` invece di `!isLegacyGeneratedMetcon(gen)`:**
  - Durante la suite completa è emerso che `src/tests/routineEditorMetconContextLifecycleB4.test.tsx` (READ-ONLY) usa mock `GeneratedMetcon` con `type: 'rounds_cap'` e `type: 'tabata'`.
  - Poiché `isLegacyGeneratedMetcon()` ammette solo `'amrap' | 'for_time' | 'emom'`, `!isLegacyGeneratedMetcon(gen)` rigettava anche quei mock legacy preesistenti (3 test falliti in `routineEditorMetconContextLifecycleB4.test.tsx`).
  - L'uso di `if (isIntervalGeneratedMetcon(gen))` restringe il tipo esattamente allo stesso `LegacyGeneratedMetcon` a compile time (grazie all'unione discriminata `AnyGeneratedMetcon = LegacyGeneratedMetcon | IntervalGeneratedMetcon`), blocca ogni risultato `'interval'` a runtime in modo non distruttivo e preserva al 100% i test esistenti.
- `MetconGeneratorModal.tsx`: gestisce sia l'inizializzazione che `commitGenerationResult` (se esiste già una proposta valida imposta `invalid_options` preservandola; altrimenti restituisce stato esplicito non supportato).
- `MetconCustomizerModal.tsx`: preserva `prevDiagnostics` e imposta `generatorFeedbackStatus('invalid_options')`.
- `RoutineEditorModal.tsx`: chiama `handleMetconGenerationFailure('invalid_options')` prima di `toMetconConfig(gen, variants)`.

---

## 5. Invarianti architetturali preservate

| Decisione | Stato | Evidenza |
|---|---|---|
| **D1-A** (Hard filter INTERVAL senza toccare catalogo/snapshot/fingerprint) | **PRESERVATA** | Test `D-R1-12/13`: esclude varianti con `allowedFormats` legacy e varianti `conditional`; `defaultVariants.ts` e `formulaVersion = 1` intatti |
| **D2** (`AnyGeneratedMetcon`, zero sentinel `0`, nessuna durata parziale promossa a totale) | **PRESERVATA** | Test `D-R1-16/17`: `prescription_only` produce `durationMin: null`, `timeCapSec: null`, `isPersistableToRoutine: false`; `timeCapSec: 600` resta distinto da `durationMin: null` con `isPersistableToRoutine: true` |
| **D3** (`functionalCount: 0..3` su `'interval'`, `2 \| 3` legacy, doppio opt-in mono-cardio) | **PRESERVATA** | Test `D-R1-04/05/06/07/08/09/11` |
| **D4** (Cardio ammesso in qualsiasi posizione) | **PRESERVATA** | Test `D-R1-10`: stazione cardio valida anche a indice `1` |
| **D5** (Nessuna auto-selezione di `'interval'`) | **PRESERVATA** | Test `D-R1-01/02/03/14`: `selectCandidateFormatOrder()` intatta; `undefined` e `'random'` non selezionano mai `'interval'` |
| **D6** (Unico composer `composeIntervalSequence`) | **PRESERVATA** | Nessun composer alternativo né pipeline parallela |
| **R5.2.2-C-R1** (Cache-before-budget, chiave `v2\|interval\|...`, budget globale `64`) | **PRESERVATA** | Test `R1 A–E` + `D-R1-18/19/20` |
| **Pareto 5D & `totalScore: null`** | **PRESERVATA** | Test `D-R1-07/23` |
| **Separazione Fase E** (`toMetconConfig` / `toMetconResultLog` solo legacy) | **PRESERVATA** | Nessuna modifica ai due adapter |

---

## 6. Mappatura test `D-R1-01…24`

### `src/tests/metconIntervalComposer.test.ts` (31/31 test — 5 nuovi in sezione `I`)
- `D-R1-07`: sequenza mono-cardio valida con `functionalCandidates: []` e `allowCardioOnly: true`.
- `D-R1-11`: rifiuto `functionalCandidates: []` senza `allowCardioOnly: true`.
- `D-R1-08`: rifiuto input completamente vuoti anche con `allowCardioOnly: true`.
- `D-R1-09`: rifiuto candidati non-cardio/invalidi in modalità mono-cardio.
- Regressione mista + rifiuto `allowCardioOnly` non booleano.

### `src/tests/metconIntervalPipeline.test.ts` (22/22 test — 8 nuovi in sezione `8`, più test `R1 A–E` preesistenti)
- `D-R1-01/02/03/14`: generazione `'interval'` solo esplicita; legacy, omesso e `'random'` mai `'interval'`.
- `D-R1-04/05/06/11`: normalizzazione/validazione `functionalCount` `0/1/2/3` e doppio opt-in mono-cardio.
- `D-R1-07/23`: mono-cardio E2E attraverso `generateRandomMetcon()` con Pareto 5D e `totalScore: null`.
- `D-R1-10`: cardio accettato in posizione non-0 decisa da `composeIntervalSequence()`.
- `D-R1-12/13`: enforcement D1-A ed esclusione `conditional`.
- `D-R1-16/17`: contratto temporale D2 (nessuna promozione parziale, zero sentinel `0`, inventario assente senza sentinel `0`, distinzione `timeCapSec` vs `durationMin`).
- `D-R1-21/24`: determinismo da seed e tipizzazione pubblica `AnyGeneratedMetcon`.
- `D-R1-18/19/20`: rispetto del budget globale unico `64` (nessun budget parallelo); copertura cache-hit-at-64 invariata nella sezione `R1 A–E` dello stesso file.

*(Nota fixture: in `buildTimedCardioFixture()` la proprietà non valida `requiredEquipmentAnyOf` e `environment` su `MetconExerciseMetadata` e `isCardio` su `ExerciseVariant` sono state sostituite con il campo reale `category: 'cardio'` verificato in `src/utils/metconCandidateAdapter.ts:466-467`.)*

---

## 7. Audit dei call-site `generateRandomMetcon(` e audit `any` / cast

### Call-site di produzione verificati (`grep -rnIE 'generateRandomMetcon\(' src/ --exclude-dir=node_modules --exclude-dir=tests`)
1. `src/components/MetconGeneratorModal.tsx:93` — tipizzato `AnyGeneratedMetcon` + guardia `isIntervalGeneratedMetcon`.
2. `src/components/MetconCustomizerModal.tsx:935` — tipizzato `AnyGeneratedMetcon` + guardia `isIntervalGeneratedMetcon`.
3. `src/components/RoutineEditorModal.tsx:1410` — tipizzato `AnyGeneratedMetcon` + guardia `isIntervalGeneratedMetcon`.

Tutti i call-site di test esistenti restano verdi senza modifiche grazie agli overload sound di `generateRandomMetcon()`.

### Audit `any` / `as unknown as` sui 7 file sorgente/UI modificati
Comando: `grep -rnIE '\bas any\b|:\s*any\b|\bas unknown as\b' ...`
- **Nuovi `any` o `as unknown as` introdotti:** **0**.
- Occorrenze preesistenti su righe non toccate:
  - `src/utils/metconProfiles.ts:68` (`cloned as unknown as NormalizedMetconGenerationRequest['inventory']`)
  - `src/components/RoutineEditorModal.tsx:1894` (`handleDayChange(e.target.value as any)`)

---

## 8. Quality gates realmente eseguiti

| Verifica | Comando esatto | Exit code | Risultato verificato |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | `0` | Zero errori (incluso `src/tests/*`, perché `tsconfig.json` esclude solo `dist`) |
| ESLint reale | — | — | **NON ESEGUITO** (`NO_ESLINT_CONFIG`) |
| Test mirati UI + pipeline + composer | `npx vitest run src/tests/routineEditorMetconContextLifecycleB4.test.tsx src/tests/metconIntervalPipeline.test.ts src/tests/metconIntervalComposer.test.ts src/tests/metconGeneratorModal.test.tsx src/tests/metconHubCustomizerLifecycleB3.test.tsx` | `0` | **`5/5` file, `115/115` test superati** (`36.52s`) |
| Suite completa Vitest | `npx vitest run` | `0` | **`84/84` file, `1226/1226` test superati** (`286.94s`) |
| Build di produzione + PWA | `npm run build && ls -la dist/sw.js dist/manifest.webmanifest dist/workbox-*.js` | `0` | `vite v8.3.6`, `1952 modules transformed`, built in `5.55s`; `PWA v2.0.0` (`generateSW`, `20 entries`, `3081.73 KiB`); verificati `dist/manifest.webmanifest` (`613` B), `dist/sw.js` (`5036` B), `dist/workbox-afac4cd2.js` (`174524` B) |
| Diff Git | — | — | **NON ESEGUITO** (`NO_GIT`) |

### Warning osservati (non bloccanti, preesistenti)
- `vite.config.ts:89:27`: warning deprecazione `__dirname` con futuro `configLoader: 'native'`.
- `vite-reporter`: chunk `dist/assets/index-haDsZWfT.js` > 500 kB (`2,581.98 kB` / gzip `626.33 kB`).

### Regressioni riscontrate e risolte nella sessione
- Durante la prima run della suite completa post-edit, `src/tests/routineEditorMetconContextLifecycleB4.test.tsx` aveva riportato `3` fallimenti causati da `!isLegacyGeneratedMetcon(gen)` che rigettava i mock `rounds_cap` e `tabata`. Risolto sostituendo la guardia con `isIntervalGeneratedMetcon(gen)` in tutti e 3 i consumer UI; ri-verificata l'intera suite `84/84` file, `1226/1226` test con exit `0`.

---

## 9. Limitazioni e verifiche non eseguite

1. **`NO_GIT`:** nessun diff Git ispezionabile localmente.
2. **`NO_ESLINT_CONFIG`:** nessun ESLint reale configurato nel progetto (`npm run lint` esegue solo `tsc --noEmit`).
3. **Nessuna verifica manuale browser / dispositivo reale:** build PWA e generazione di `sw.js`/`manifest.webmanifest` non equivalgono a un test runtime su browser o installazione su smartphone.
4. **Adapter di persistenza e UI INTERVAL:** `toMetconConfig()`, `toMetconResultLog()` e qualsiasi flusso UX di creazione/esecuzione `'interval'` restano intenzionalmente fuori perimetro (riservati alle fasi successive `R5.2.2-E` / `R5.3`).

---

## 10. Verdetto finale e STOP

**`R5.2.2-D-R1 — COMPLETED`**

- Tutti i 3 blocchi della precedente fase `D` risultano sbloccati e verificati entro il perimetro autorizzato di 10 file.
- `npx tsc --noEmit`, suite mirata (`5/5`, `115/115`), suite completa (`84/84`, `1226/1226`) e `npm run build` + verifica artefatti PWA hanno terminato tutti con exit code **`0`**.
- **STOP obbligatorio:** la fase `M.4.3.4-R5.2.2-E` (e qualsiasi lavoro successivo su persistenza o UI `INTERVAL`) **non** è stata avviata ed è in attesa di revisione e autorizzazione esplicita dell'utente.

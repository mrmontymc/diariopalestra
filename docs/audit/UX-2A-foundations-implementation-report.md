# UX-2A — METCON Workspace: fondazioni tecniche, stato UI e adapter

**Fase:** `UX-2A` (`CONTROLLED IMPLEMENTATION — SCOPE STRICT`)  
**Data:** 30 dicembre 2026  
**Workspace:** `/app/applet`  
**Riferimenti decisionali:**
- `docs/audit/UX-1-R1-consolidated-decision-and-implementation-readiness.md`
- `docs/audit/UX-1-unified-metcon-workspace-specification.md`
- `docs/adr/ADR-M434-MCP-3-temporal-policy-decisions.md`
- `docs/audit/MCP-3-F-interval-temporal-semantic-cleanup-report.md`

**Verdetto finale:** **UX-2A COMPLETED WITH LIMITATIONS**  
*(Tutte le fondazioni pure, gli adapter, i test e la build sono superati; limitazioni d'ambiente documentate: `NO_GIT`, `NO_ESLINT_CONFIG`, nessuna verifica manuale browser richiesta né prevista per una fase senza modifiche UI.)*

---

## 1. File creati e modificati

### Creati
- `src/utils/metconContextLifecycle.ts` — Helper puri di snapshot di contesto routine, rilevazione modifiche strutturali, evidenze di esecuzione, sincronizzazione timing EMOM e sanitizzazione `timeCapSec` per `INTERVAL` (MCP-3-F). Zero dipendenze React/DOM/Context/storage.
- `src/utils/metconWorkspaceState.ts` — Modello di stato puro e reducer deterministico (`createInitialMetconWorkspaceState`, `metconWorkspaceReducer`, selettori puri) per il futuro METCON Workspace (`'generate' | 'catalog' | 'edit'`, contesti `'standalone' | 'planned' | 'executed'`). Zero chiamate al generatore, zero `localStorage`, zero conversione `'auto'`.
- `src/utils/metconWorkspaceAdapter.ts` — Adapter tipizzati e puri verso i contratti esistenti di `WorkoutContext` e `ActiveWorkoutView` (`applyStandaloneMetcon`, `applyPlannedMetconToRoutine`, `applyExecutedSessionMetcon`, `convertWorkspaceDraftToMetconConfig`, `cloneMetconResultLogPreservingEmpty`).
- `src/tests/metconWorkspaceFoundations.test.ts` — Suite mirata da 10 test che copre transizioni, stato vuoto, preservazione cross-tab, invalidazione D1, preservazione metadata, staleness D3, adapter `standalone`/`planned`/`executed`, gate `INTERVAL`, evidenze di esecuzione e compatibilità re-export.
- `docs/audit/UX-2A-foundations-implementation-report.md` — Questo report.

### Modificati (solo estrazione + re-export compatibili, zero modifiche visibili UI)
- `src/components/RoutineEditorModal.tsx` — Sostituito blocco inline puro (righe 112–786) con import e re-export compatibili da `../utils/metconContextLifecycle`.
- `src/components/MetconCustomizerModal.tsx` — Sostituito blocco inline puro (righe 122–180) con import e re-export compatibili da `../utils/metconContextLifecycle`; sostituito controllo inline `INTERVAL` su `timeCapSec` (righe 730–738) con chiamata a `resolveIntervalTimeCapSecForEdit(currentMetcon)`.

### File vietati (non modificati)
Confermato non modificati: `src/utils/metconGenerator.ts`, `src/utils/metconDurationPolicy.ts`, `src/utils/metconContextAnalyzer.ts`, `src/utils/metconConstraintBuilder.ts`, `src/utils/metconHardFilter.ts`, `src/utils/intervalEngine.ts`, `src/components/MetconSection.tsx`, `src/context/WorkoutContext.tsx`, `src/utils/backupService.ts` (Backup V2 invariato), cataloghi esercizi/WOD, `src/types/*`, `src/utils/storagePersistence.ts`.

---

## 2. Helper estratti vs mantenuti inline (con motivazione)

| Helper | Origine | Stato UX-2A | Motivazione |
|---|---|---|---|
| `RoutineMetconContextSnapshot` (+ tipi snapshot privati) | `RoutineEditorModal.tsx` | Estratto in `metconContextLifecycle.ts` + re-export | Puro, zero React, necessario per staleness D3 nel workspace |
| `createRoutineMetconContextSnapshot` | `RoutineEditorModal.tsx` | Estratto + re-export | Puro, importato da test `routineEditorMetconContextLifecycleB4` |
| `areRoutineMetconContextSnapshotsEqual` | `RoutineEditorModal.tsx` | Estratto + re-export | Puro, riutilizzato dal reducer `metconWorkspaceState.ts` |
| `hasStructuralMetconMovementChange` | `RoutineEditorModal.tsx` | Estratto + re-export | Puro, riutilizzato da `hasStructuralDraftChange` e `areIntervalSequencesEqual` |
| `areIntervalSequencesEqual` | `RoutineEditorModal.tsx` | Estratto + re-export | Puro, importato da `metconIntervalIntegrationR42` |
| `hasStructuralMetconConfigChange` | `RoutineEditorModal.tsx` | Estratto + re-export | Puro, importato da `metconIntervalIntegrationR42` |
| `computeNextRoutineMetconForTypeChange` | `RoutineEditorModal.tsx` | Estratto + re-export | Puro, importato da `metconIntervalIntegrationR42` |
| `syncRoutineEmomTiming` | `RoutineEditorModal.tsx` | Estratto + import interno | Evita duplicazione (`computeNextRoutineMetconForTypeChange` e corpo `RoutineEditorModal`) |
| `normalizeOptionalPositiveMetric` | `RoutineEditorModal.tsx` | Estratto + import interno | Evita duplicazione (`hasStructuralMetconMovementChange` e riga ~1529 di `RoutineEditorModal`) |
| `hasStructuralMovementChange` | `MetconCustomizerModal.tsx` | Estratto + re-export | Semantica **intenzionalmente distinta** da `hasStructuralMetconMovementChange` (preservata verbatim senza merge) |
| `hasMetconExecutionEvidence` | `MetconCustomizerModal.tsx` | Estratto + re-export | Puro, riutilizzato da `metconWorkspaceState.ts` e `metconWorkspaceAdapter.ts` |
| `sanitizeExplicitPositiveTimeCapSec` / `resolveIntervalTimeCapSecForEdit` | `MetconCustomizerModal.tsx` (MCP-3-F) | Estratto + re-export + riusato nel call site | Sanitizzazione esplicita `timeCapSec` per `INTERVAL`; mai copia `prescribedDurationSec`/`durationSec` |
| `toComparableCustomizerSnapshot`, `deriveInitialCustomizerGenOptions` | `MetconCustomizerModal.tsx` | Mantenuti inline | Specifici di props/inizializzazione UI della modale legacy, non condivisi fuori dal componente |

---

## 3. Firme e contratti preservati

- Tutti gli export storici di `RoutineEditorModal.tsx` sono mantenuti con identità referenziale (`===`):
  - `RoutineMetconContextSnapshot` (type)
  - `createRoutineMetconContextSnapshot`
  - `areRoutineMetconContextSnapshotsEqual`
  - `hasStructuralMetconMovementChange`
  - `areIntervalSequencesEqual`
  - `hasStructuralMetconConfigChange`
  - `computeNextRoutineMetconForTypeChange`
- Export compatibili su `MetconCustomizerModal.tsx` (con identità referenziale `===`):
  - `hasStructuralMovementChange`
  - `hasMetconExecutionEvidence`
  - `resolveIntervalTimeCapSecForEdit`
- Differenza semantica preservata verbatim:
  - `hasStructuralMetconMovementChange` confronta `variantId`, `name`, `repsOrDist`, `prescriptionUnit`, `repsNum`, `durationSec`, e metriche finite-positive (`weightKg`, `caloriesKcal`, `distanceMeters`).
  - `hasStructuralMovementChange` confronta `name`, `repsOrDist`, `durationSec`, `weightKg`, `caloriesKcal` e `distanceMeters` (`> 0` senza `Number.isFinite`), senza `variantId`/`prescriptionUnit`/`repsNum`.
- `MetconGenerationUiOptions` invariato (nessuna persistenza `localStorage`, nessuna conversione `'auto'`, differita a `UX-2F`).

---

## 4. Modello di stato e transizioni (`src/utils/metconWorkspaceState.ts`)

- Tipi principali:
  - `MetconWorkspaceTab`: `'generate' | 'catalog' | 'edit'`
  - `MetconWorkspaceContextMode`: `'standalone' | 'planned' | 'executed'` (riusa `MetconUiModeContext`)
  - `MetconDraftOrigin`: `'new_empty' | 'existing' | 'generated' | 'wod_catalog' | 'template'`
  - `MetconGeneratorFilterDraft`: `durationFilter`, `customDurationInput`, `functionalCountFilter`, `typeFilter`, `bodyweightOnlyFilter`
- Inizializzazione (`createInitialMetconWorkspaceState`):
  - Senza `existingMetcon`: `activeTab: 'generate'`, `draftOrigin: 'new_empty'`, `draftMetcon: null`, zero movimenti di default, zero generazione automatica.
  - Con `existingMetcon`: `activeTab: 'edit'`, `draftOrigin: 'existing'`, deep clone di `movements` (array `[]` preservato come `[]`), `initialHadExecutionEvidence` calcolato da `hasMetconExecutionEvidence`.
- Transizioni (`metconWorkspaceReducer`):
  - `SWITCH_TAB`: aggiorna solo `activeTab`, preserva integralmente bozza, filtri, opzioni, `lastGeneratedResult`, `diagnostics`, snapshot e metadata.
  - `UPDATE_GENERATOR_FILTERS` / `UPDATE_GENERATOR_OPTIONS`: aggiorna i parametri senza invocare il generatore e ricalcola `isProposalStale` (D3).
  - `MARK_CONTEXT_CHANGED`: aggiorna `currentContextSnapshot` e ricalcola `isProposalStale` via `areRoutineMetconContextSnapshotsEqual` (o flag esplicito `hasContextChanged`) senza rigenerare.
  - `COMMIT_GENERATED_PROPOSAL`: rifiuta proposte incomplete (`incomplete_proposal`) e blocca sovrascrittura non confermata in `executed` con evidenze (`execution_evidence_protected`); azzera `isProposalStale` e `hasStructuralManualEdits`, incrementa `proposalRevision`.
  - `SELECT_WOD_CATALOG_METCON` / `APPLY_TEMPLATE_METCON`: clona bozza preservando `movements: []`, azzera stato di generazione/diagnostiche/snapshot/metadata; protetto in `executed` se presenti evidenze.
  - `UPDATE_DRAFT_METADATA`: aggiorna `title`, `instructions`, `sensations`, `rpe` preservando `diagnostics`, `proposalOptionsSnapshot`, `proposalContextSnapshot`, `generationMetadata` e `hasStructuralManualEdits`.
  - `UPDATE_DRAFT_STRUCTURE`: su `interval` rifiuta modifiche strutturali (`interval_read_only`) preservando `intervalSequence`, `intervalState` e `timeCapSec` sanitizzato; su altri protocolli invalida D1 (`lastGeneratedResult`, `diagnostics`, snapshot, `generationMetadata`) solo in presenza di modifica strutturale effettiva.
  - `CLEAR_DRAFT_TO_EMPTY`: azzera la bozza a `new_empty` preservando filtri/opzioni (protetto in `executed` con evidenze).

---

## 5. Adapter e limiti noti (`src/utils/metconWorkspaceAdapter.ts`)

- Tutte le operazioni restituiscono una discriminated union `WorkspaceAdapterResult<T>` (`ok: true` oppure `ok: false` con `code` e `message`) senza fallback silenziosi.
- `applyStandaloneMetcon`: invoca `callbacks.startMetconWorkout(payload, sessionTitle)`; usa `toMetconResultLog` se `draftOrigin === 'generated' && !hasStructuralManualEdits && lastGeneratedResult`.
- `applyPlannedMetconToRoutine` / `convertWorkspaceDraftToMetconConfig`:
  - Invoca `callbacks.applyMetconToRoutine(routineId, config)`.
  - Dopo `Genera -> Modifica` (`hasStructuralManualEdits === true` o origine diversa da `'generated'`), converte da `draftMetcon` invece che da `lastGeneratedResult` obsoleto.
  - Per `INTERVAL`: delega a `toMetconConfig` quando generato non modificato (rispettando `isPersistableToRoutine === true`); altrimenti valida `intervalSequence` tramite `buildIntervalExecutionPlan()` ed esige `durationEvaluability === 'evaluable'` e `prescribedDurationSec` finito `> 0`. Vieta sentinel `0` e conflazione `timeCapSec -> durationSec`.
- `applyExecutedSessionMetcon`:
  - Non invoca mai `startMetconWorkout`.
  - Blocca `sourceAction === 'replace'` su `currentSessionMetcon` con evidenze di esecuzione salvo `confirmOverwriteExecutionEvidence === true`.
  - Su `sourceAction === 'edit'` preserva `elapsedTimeSec`, `roundsCompleted`, `partialReps`, `sensations` (se il patch è stringa vuota), `executionStatus`, `finishedBeforeCap`, `completionRecord` (a parità di protocollo) e `intervalState` (quando entrambi sono `'interval'`).
- **Limite intenzionale UX-2A:** gli adapter non sono ancora collegati alla UI né a `WorkoutContext` (collegamento previsto nelle sottofasi UX-2B+). La persistenza delle 3 preferenze stabili e la conversione `'auto'` restano differite a `UX-2F`.

---

## 6. Test eseguiti e risultati effettivi

### Test mirato iniziale (`src/tests/metconWorkspaceFoundations.test.ts` + 4 suite di regressione)
- Prima esecuzione: `npx vitest run src/tests/metconWorkspaceFoundations.test.ts src/tests/routineEditorMetconContextLifecycleB4.test.tsx src/tests/metconHubCustomizerLifecycleB3.test.tsx src/tests/mcp3fIntervalTemporalCleanup.test.tsx src/tests/metconIntervalIntegrationR42.test.tsx` -> **exit code 1** (`80 passed | 2 failed`, causati solo da 4 fixture errate nel nuovo test: `prescriptionUnit: 'reps'` invece di `'ripetizioni'`, `profileSource: 'explicit'` invece di `'explicit_user'`, preset ID `home_bodyweight`/`commercial_gym` invece di `bodyweight_only`/`full_gym`). Le 4 suite di regressione esistenti hanno superato 100% già al primo avvio.
- Fix applicato esclusivamente alle fixture di `src/tests/metconWorkspaceFoundations.test.ts`.
- Verifica mirata post-fix: `npx vitest run src/tests/metconWorkspaceFoundations.test.ts` -> **exit code 0** (`1 passed`, `10/10 tests passed`, `3.97s`).

### Copertura dei 10 casi richiesti in `metconWorkspaceFoundations.test.ts`
1. Transizioni tra `'generate'`, `'catalog'`, `'edit'`.
2. Apertura `new_empty` (0 movimenti, nessuna iniezione) vs `existing`.
3. Preservazione di `movements: []` su METCON esistente e catalogo.
4. Preservazione proposta, filtri, opzioni e diagnostica al cambio tab.
5. Invalidazione D1 su modifica strutturale e protezione read-only / sanitizzazione `timeCapSec` per `INTERVAL`.
6. Preservazione diagnostica e metadata su modifiche non strutturali (`title`, `instructions`, `sensations`).
7. Staleness D3 su cambio filtri/opzioni/contesto senza rigenerazione automatica.
8. Separazione adapter `standalone` / `planned` / `executed`, `Salva in scheda` post-edit e gate `INTERVAL` (deterministico ok, non deterministico bloccato, `isPersistableToRoutine: false` bloccato, zero sentinel `0`).
9. Protezione evidenze di esecuzione (`hasMetconExecutionEvidence`) e preservazione di `elapsedTimeSec`, `roundsCompleted`, `partialReps`, `sensations`, `completionRecord`, `intervalState` in `executed`.
10. Compatibilità re-export (`===`) da `RoutineEditorModal.tsx` e `MetconCustomizerModal.tsx`, semantica distinta tra i due comparatori di movimento, e sanitizzazione `INTERVAL` `timeCapSec`.

---

## 7. TypeScript, lint, suite completa e build

| Verifica | Comando / Strumento | Exit code | Risultato |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | `0` | Nessun errore (0 errori) |
| Lint | `lint_applet` (`npm run lint` -> `tsc --noEmit`) | `0` | Superato (`tsc --noEmit`; **`NO_ESLINT_CONFIG`**) |
| Suite completa | `npx vitest run` | `0` | **88/88 file superati, 1354/1354 test superati**, durata `310.00s` |
| Build di produzione | `compile_applet` (Vite build) | `0` | `Build succeeded - the applet is compiled` |

---

## 8. Invarianti preservate

- Zero modifiche visibili all'interfaccia.
- Zero modifiche a `WorkoutContext.tsx`, motore di generazione, `MetconSection.tsx`, `Backup V2`, cataloghi o `src/types/*`.
- Nessuna auto-generazione all'apertura o al cambio di filtri/opzioni/contesto.
- Nessun movimento di default iniettato su `new_empty` o `existing` con `movements: []`.
- Contratto `MCP-3-F` preservato: nessuna copia `prescribedDurationSec`/`durationSec` in `timeCapSec`, nessun sentinel `0`.
- Compatibilità completa dei re-export legacy verso tutti i consumer e test esistenti.
- Semantica distinta tra `hasStructuralMetconMovementChange` e `hasStructuralMovementChange` preservata integralmente.

---

## 9. Limitazioni dell'ambiente e della verifica

- **`NO_GIT`:** directory `.git` assente in `/app/applet` (`test -d .git` ha restituito `NO_GIT`); diff Git non ispezionabile dall'ambiente.
- **`NO_ESLINT_CONFIG`:** lo script `npm run lint` in `package.json` esegue `tsc --noEmit` (nessuna configurazione ESLint dedicata).
- **Nessuna verifica manuale browser:** non applicabile/non eseguita perché `UX-2A` non introduce alcuna modifica visibile alla UI.
- **Output troncato:** l'output esteso di `npx vitest run` (42 KB+) è stato troncato dalla console nel log intermedio, mantenendo visibile il riepilogo finale completo (`88 passed (88)`, `1354 passed (1354)`, `exit code 0`).

---

## 10. Prossimo passo (NON avviato)

**STOP obbligatorio al termine di `UX-2A`.**  
In attesa di revisione utente e aggiornamento GitHub manuale prima di qualsiasi autorizzazione per `UX-2B`.

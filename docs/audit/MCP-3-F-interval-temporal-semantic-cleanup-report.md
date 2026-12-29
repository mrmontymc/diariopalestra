# MCP-3-F — INTERVAL Temporal Semantic Cleanup

**Fase:** `M.4.3.4-MCP-3-F`  
**Modalità:** CONTROLLED IMPLEMENTATION — STRICT SCOPE  
**Workspace:** `/app/applet`  
**Esito / Verdict:** **`MCP-3-F COMPLETED WITH LIMITATIONS`**

---

## 1. Sommario esecutivo

Sono state risolte tutte e tre le incoerenze semantiche `INTERVAL` emerse nell'audit conclusivo `MCP-3-E` (**F-01**, **F-02**, **F-03**), mantenendo rigorosamente invariati tutti i moduli esclusi dallo scope (`intervalEngine.ts`, Backup V2 / `BACKUP_SCHEMA_VERSION = 2`, `backupService.ts`, Snapshot-First S1-R, `defaultVariants.ts`, `metconGenerator.ts`, `metconDurationPolicy.ts`, `metconIntervalComposer.ts`, `B-1`, `MCP-4`, `MCP-R4C`, `E1-SF`, `G-10`).

- **F-01 (`src/components/MetconCustomizerModal.tsx`):** `handleApply()` non copia più `intervalPlanRes.value.durationSummary.prescribedDurationSec` dentro `draftLog.timeCapSec`. Quando `type === 'interval'`, `timeCapSec` conserva esclusivamente un eventuale `currentMetcon.timeCapSec` esplicito, numerico, finito e `> 0`; altrimenti rimane `undefined`.
- **F-02 (`src/context/WorkoutContext.tsx`):** `startWorkout()` per `mcType === 'interval'` non ricade più su `mc.durationSec` (`mc.timeCapSec || (mc.durationSec > 0 ? mc.durationSec : undefined)`). `timeCapSec` in `activeSession.metconLog` resta `undefined` salvo presenza di `mc.timeCapSec` esplicito, numerico, finito e `> 0`.
- **F-03 (`src/context/WorkoutContext.tsx` + `src/components/ActiveWorkoutView.tsx`):** `saveSessionAsRoutine()` blocca la conversione di una sessione `INTERVAL` in routine riutilizzabile (`addRoutine` non invocata, sessione originale intatta) ogniqualvolta manchi `intervalSequence`, `buildIntervalExecutionPlan()` fallisca o `prescribedDurationSec` non sia deterministico (`durationEvaluability !== 'evaluable'` o `prescribedDurationSec === null` / `<= 0` / non finito), senza mai emettere `durationSec: 0` né sostituire `timeCapSec`. Il chiamante UI `ActiveWorkoutView.tsx` intercetta il blocco, mostra all'utente una notifica chiara tramite `showToast` (`ToastContext`) e completa comunque `finishWorkout()` così la sessione rimane salvata nello storico.

**Limitazioni residue di ambiente/verifica (motivo di `COMPLETED WITH LIMITATIONS`):**
1. Directory `.git` assente (`NO_GIT`): non è stato possibile eseguire `git diff` né `git status`.
2. ESLint non configurato in `package.json` (`"lint": "tsc --noEmit"`, `NO_ESLINT_CONFIG`): la verifica statica eseguita è TypeScript (`npx tsc --noEmit`), non ESLint.
3. Nessuna esecuzione manuale in browser reale (verifiche UI eseguite tramite `@testing-library/react` / `jsdom`).

---

## 2. Documentazione e codice verificati preliminarmente

Documenti letti integralmente prima di qualsiasi modifica:
1. `docs/adr/ADR-M434-MCP-3-temporal-policy-decisions.md`
2. `docs/adr/ADR-M434-MCP-0-movement-count-and-duration-policy.md`
3. `docs/audit/MCP-3-DA-R1-runtime-contract-and-decision-formalization-report.md`
4. `docs/audit/MCP-3-A-temporal-policy-implementation-report.md`
5. `docs/audit/MCP-3-B-emom-adaptive-diagnostics-report.md`
6. `docs/audit/MCP-3-C-persistence-contract-alignment-report.md`
7. `docs/audit/MCP-3-D-diagnostic-ui-and-regression-report.md`
8. `docs/audit/MCP-3-P0-temporal-policy-preimplementation-design-report.md`
9. `docs/audit/MCP-0-decision-matrix-and-roadmap.md`

File sorgente e test ispezionati prima della modifica:
- `src/components/MetconCustomizerModal.tsx`
- `src/context/WorkoutContext.tsx`
- `src/components/ActiveWorkoutView.tsx`
- `src/context/ToastContext.tsx`
- `src/components/ui/ToastBanner.tsx`
- `src/utils/calorieCalculator.ts`
- `src/utils/metconTiming.ts`
- `src/tests/metconFormatsAndTiming.test.tsx`
- `src/tests/metconIntervalPersistence.test.ts`
- `src/tests/metconIntervalR4.test.tsx`
- `src/tests/metconHubCustomizerLifecycleB3.test.tsx`

Ricerca globale via `grep` sui chiamanti di `saveSessionAsRoutine` in `src/`:
- **Unico chiamante produttivo:** `src/components/ActiveWorkoutView.tsx` (riga `3837`, dentro `ConfirmDialog` `onConfirm` di chiusura allenamento quando `isCustomEmptySession && saveAlsoAsRoutine && !isSessionEmpty`).
- **Chiamanti nei test esistenti:** `src/tests/metconMetadataPropagation.test.tsx`, `src/tests/metconEmomModes.test.tsx`, `src/tests/metconFormatsAndTiming.test.tsx`, `src/tests/u4cMetconConsolidation.test.tsx` (tutti tipizzati sul ritorno sincrono `WorkoutRoutine`).

---

## 3. Analisi delle tre correzioni

### F-01 — `MetconCustomizerModal.tsx`
- **Difetto preesistente (linee `730–733`):** alla conferma del modale (`handleApply`) per `type === 'interval'`, `draftLog.timeCapSec` veniva valorizzato con `intervalPlanRes.value.durationSummary.prescribedDurationSec ?? undefined`, promuovendo la durata prescritta deterministica a `timeCapSec` e sovrascrivendo un eventuale `timeCapSec` esplicito diverso.
- **Comportamento post-fix:** `draftLog.timeCapSec` per `type === 'interval'` legge solo `currentMetcon?.type === 'interval' && typeof currentMetcon.timeCapSec === 'number' && Number.isFinite(currentMetcon.timeCapSec) && currentMetcon.timeCapSec > 0 ? currentMetcon.timeCapSec : undefined`.
- **Impatto collaterale verificato:** `isUnchangedForCompletion` usa `getEffectiveMetconTimeCapSec()` (che per `interval` risolve `prescribedDurationSec`), quindi `intervalState`, `completionRecord`, `elapsedTimeSec` e `activeTimerStartedAt` restano preservati su modifiche non strutturali (titolo/note). Nessuna alterazione per gli altri protocolli (`amrap`, `for_time`, `emom`, `tabata`, `rounds_cap`, `free`).

### F-02 — `WorkoutContext.tsx` (`startWorkout`)
- **Difetto preesistente (linee `1907–1908`):** `: mcType === 'interval' ? mc.timeCapSec || (mc.durationSec > 0 ? mc.durationSec : undefined)` copiava `mc.durationSec` in `timeCapSec` quando `mc.timeCapSec` era assente, e tramite falsy-check `||` poteva lasciar passare valori negativi se presenti in `mc.timeCapSec`.
- **Comportamento post-fix:** per `mcType === 'interval'`, `resolvedTimeCapSec` accetta esclusivamente `typeof mc.timeCapSec === 'number' && Number.isFinite(mc.timeCapSec) && mc.timeCapSec > 0 ? mc.timeCapSec : undefined`. Nessun fallback da `mc.durationSec`. `clonedIntervalSeq`, `intervalPlanRes`, `initialIntervalState` e tutti gli altri rami di protocollo restano invariati.

### F-03 — `WorkoutContext.tsx` (`saveSessionAsRoutine`) e `ActiveWorkoutView.tsx`
- **Difetto preesistente (linee `2215–2247`):** in `saveSessionAsRoutine()`, una sessione `INTERVAL` con `prescribedDurationSec: null` (mista o solo prescrizione), priva di `intervalSequence` o con sequenza invalida creava comunque una routine con `metcon.durationSec = 0`, in contrasto con i contratti di persistenza e compatibilità routine già formalizzati in `MCP-3-C`. Inoltre `m.timeCapSec` per `interval` veniva copiato senza sanitizzazione `> 0` / finito.
- **Comportamento post-fix:**
  1. Prima di costruire la routine o invocare `addRoutine()`, se `session.metconLog?.type === 'interval'`:
     - assenza di `intervalSequence` -> lancia `Error` esplicito;
     - `buildIntervalExecutionPlan(m.intervalSequence)` con `ok: false` -> lancia `Error` esplicito includendo `errors[0]`;
     - `durationSummary.durationEvaluability !== 'evaluable'` o `prescribedDurationSec` `null` / non numerico / non finito / `<= 0` (anche in presenza di `timeCapSec`) -> lancia `Error` esplicito;
     - il messaggio spiega che **la sessione può rimanere nello storico, ma non può essere trasformata in una routine riutilizzabile finché la durata prescritta non è deterministica**.
  2. La firma pubblica `saveSessionAsRoutine(...): WorkoutRoutine` è preservata per compatibilità con i consumer esistenti.
  3. Quando `INTERVAL` ha `prescribedDurationSec` deterministico (`> 0`, finito, `durationEvaluability === 'evaluable'`), la routine salva `durationSec: prescribedDurationSec` e `timeCapSec` sanitizzato (`> 0` e finito, altrimenti `undefined`).
  4. In `src/components/ActiveWorkoutView.tsx` (righe `3836–3853`), il chiamante avvolge `saveSessionAsRoutine(...)` in `try / catch`: in caso di blocco, notifica l'utente tramite `showToast({ tone: 'warning', title: 'Scheda non salvata', message })` (`ToastContext`), non aggiunge alcuna scheda e lascia proseguire `finishWorkout(...)` per salvare integralmente la sessione nello storico (`sessionLogs`).

---

## 4. Elenco dei file toccati e motivazione

| File | Stato | Motivazione |
|---|---|---|
| `src/components/MetconCustomizerModal.tsx` | Modificato (F-01) | Eliminata la copia di `prescribedDurationSec` in `draftLog.timeCapSec` per `type === 'interval'`; preservazione esclusiva di `currentMetcon.timeCapSec` valido positivo finito (`undefined` altrimenti). |
| `src/context/WorkoutContext.tsx` | Modificato (F-02, F-03) | Rimosso fallback `mc.durationSec -> timeCapSec` in `startWorkout()` per `interval`; aggiunto gate esplicito in `saveSessionAsRoutine()` per bloccare conversione `INTERVAL` senza `prescribedDurationSec` deterministico (o sequenza mancante/invalida) senza emettere `durationSec: 0` e sanitizzando `timeCapSec` della routine. |
| `src/components/ActiveWorkoutView.tsx` | Modificato (F-03 UI) | Intercettazione `try/catch` attorno all'unica chiamata produttiva di `saveSessionAsRoutine()` per mostrare `showToast` informativo (`tone: 'warning'`) senza impedire il salvataggio della sessione nello storico tramite `finishWorkout()`. |
| `src/tests/mcp3fIntervalTemporalCleanup.test.tsx` | Creato | Suite dedicata di `11` test unitari e UI a copertura di F-01, F-02, F-03 e non-regressione degli altri formati. |
| `docs/audit/MCP-3-F-interval-temporal-semantic-cleanup-report.md` | Creato | Deliverable documentale conclusivo della fase `MCP-3-F`. |

Nessun file protetto è stato modificato (`src/utils/intervalEngine.ts`, `src/utils/backupService.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconDurationPolicy.ts`, `src/utils/metconIntervalComposer.ts`, `src/data/defaultVariants.ts`, `docs/adr/*`, `docs/audit/MCP-0-decision-matrix-and-roadmap.md`).

---

## 5. Verifica delle invarianti e dei moduli protetti

| Invariante / Modulo protetto | Stato verificato |
|---|---|
| `src/utils/intervalEngine.ts` non modificato | **VERIFICATO** (nessun edit applicato; 13/13 test `metconIntervalR4.test.tsx` verdi) |
| `BACKUP_SCHEMA_VERSION = 2` e `src/utils/backupService.ts` non modificati | **VERIFICATO** (`grep` conferma `BACKUP_SCHEMA_VERSION = 2`; `metconIntervalPersistence.test.ts` e `backupContextIntegration.test.tsx` verdi) |
| `METCON_GENERATOR_RULES_VERSION = '2.3.0'` e `src/utils/metconGenerator.ts` non modificati | **VERIFICATO** (`grep` conferma `'2.3.0'`; tutti i test generatore verdi) |
| Snapshot-First (`S1-R`), `defaultVariants.ts`, `catalogFingerprint` non alterati | **VERIFICATO** (nessuna modifica ai file di catalogo o snapshot) |
| Nessuna promozione `durationSec` / `prescribedDurationSec` <-> `timeCapSec` su `INTERVAL` | **VERIFICATO** (F-01, F-02, F-03 testati e ispezionati) |
| Nessun `durationSec: 0` emesso per routine `INTERVAL` | **VERIFICATO** (blocco attivo su `prescribedDurationSec === null`, sequenza mancante o invalida) |
| Sessione originale e storico preservati su blocco routine | **VERIFICATO** (test contesto + UI `ActiveWorkoutView`) |
| `B-1` (live enforcement `timeCapSec` su `INTERVAL`), `MCP-4`, `MCP-R4C`, `E1-SF`, `G-10` non avviati | **VERIFICATO** (fuori scope) |

---

## 6. Tabella test aggiunti e matrice di copertura

File aggiunto: `src/tests/mcp3fIntervalTemporalCleanup.test.tsx` (**11 test**, tutti superati):

1. `F-01`: `MetconCustomizerModal` mantiene `timeCapSec === undefined` su `INTERVAL` deterministica (`120s`) senza cap esplicito, preservando `intervalSequence` e `intervalState`.
2. `F-01`: `MetconCustomizerModal` preserva `timeCapSec` esplicito valido (`600s`) senza sovrascriverlo con `prescribedDurationSec` (`120s`).
3. `F-01`: `MetconCustomizerModal` mantiene `timeCapSec === undefined` su `INTERVAL` mista (`prescribedDurationSec === null`) e sanifica `timeCapSec` invalidi (`0`, `-30`, `NaN`, `Infinity`).
4. `F-01` (controllo): `MetconCustomizerModal` preserva `timeCapSec` su `amrap`, `emom` e `for_time` senza cap.
5. `F-02`: `WorkoutContext.startWorkout()` lascia `timeCapSec === undefined` in `activeSession.metconLog` per routine `INTERVAL` con `durationSec: 120` e nessun `timeCapSec`.
6. `F-02`: `WorkoutContext.startWorkout()` rifiuta `timeCapSec` invalidi (`0`, `-60`, `NaN`, `Infinity`) e preserva `timeCapSec: 600` esplicito.
7. `F-02` (controllo): `WorkoutContext.startWorkout()` preserva il comportamento su `amrap` e `emom`.
8. `F-03`: `WorkoutContext.saveSessionAsRoutine()` crea la routine per `INTERVAL` deterministica (`durationSec: 120`), sanifica `timeCapSec: 0 -> undefined` e preserva `timeCapSec: 600`.
9. `F-03`: `WorkoutContext.saveSessionAsRoutine()` blocca il salvataggio (nessuna chiamata ad `addRoutine`, sessione intatta, errore esplicito con riferimento allo storico) per `INTERVAL` mista, `INTERVAL` solo prescrizione con `timeCapSec: 600`, `INTERVAL` priva di `intervalSequence` anche con `timeCapSec: 300`, e `INTERVAL` con `intervalSequence` invalida.
10. `F-03` (controllo): `WorkoutContext.saveSessionAsRoutine()` preserva il comportamento esistente per `free` (`durationSec: 0`, `timeCapSec: undefined`) e `for_time` senza cap (`durationSec: 0`, `timeCapSec: undefined`).
11. `F-03` (UI): `ActiveWorkoutView` alla chiusura di una sessione custom con `INTERVAL` mista e checkbox `"Salva anche tra le Schede per i prossimi allenamenti"` spuntata non crea alcuna routine, mostra il toast `role="alert"` (`"Scheda non salvata"` con menzione di storico e durata prescritta non deterministica) e salva comunque la sessione nello storico (`sessionLogs`).

---

## 7. Quality Gate eseguiti e risultati effettivi

| Verifica | Comando esatto | Esito | Exit code | Output / Conteggi osservati |
|---|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | **PASS** | `0` | Nessun errore né warning TypeScript |
| Lint configurato (`package.json`) | `lint_applet` (`npm run lint` -> `tsc --noEmit`) | **PASS** | `0` | `NO_ESLINT_CONFIG` (`npm run lint` esegue `tsc --noEmit`, ESLint non installato/configurato) |
| Test mirati | `npx vitest run src/tests/mcp3fIntervalTemporalCleanup.test.tsx src/tests/metconFormatsAndTiming.test.tsx src/tests/metconIntervalPersistence.test.ts src/tests/metconIntervalR4.test.tsx src/tests/metconMetadataPropagation.test.tsx src/tests/metconEmomModes.test.tsx src/tests/u4cMetconConsolidation.test.tsx` | **PASS** | `0` | **7/7** file, **98/98** test superati (`29.19s`) |
| Suite completa Vitest | `npx vitest run` | **PASS** | `0` | **87/87** file, **1.344/1.344** test superati (`307.50s`) |
| Build di produzione + PWA | `npm run build` (`vite build`) | **PASS** | `0` | `1.952` moduli trasformati in `5.00s`; PWA Workbox v2.0.0 `generateSW`: `dist/sw.js`, `dist/workbox-afac4cd2.js`, `20 entries (3110.63 KiB)` |
| Compilazione applet | `compile_applet` | **PASS** | `0` | `Build succeeded - the applet is compiled` |
| Verifica Git diff/status | `ls -la .git` | **NON ESEGUIBILE (`NO_GIT`)** | N/A | `No such file or directory` — nessun repository `.git` nell'ambiente |

---

## 8. Regressioni riscontrate o risolte

- Durante l'implementazione dei nuovi test UI (`mcp3fIntervalTemporalCleanup.test.tsx`) erano inizialmente falliti 3 assert solo per configurazione del test harness (`HeartRateProvider` mancante per `ActiveWorkoutView`, fase iniziale `'work'` anziché `'ready'` su `createInitialIntervalExecutionState`, selettore placeholder invece di display value sul titolo `MetconCustomizerModal`). Corretti i soli setup del nuovo file di test senza modificare alcuna logica applicativa né test preesistenti.
- Zero regressioni sui `1.333` test preesistenti (`86/86` file precedenti tutti superati dopo le modifiche finali).

---

## 9. Compatibilità retroattiva e dati legacy

- Record `INTERVAL` legacy privi di `timeCapSec` continuano a essere caricati ed eseguiti senza vedersi attribuire `timeCapSec` derivati da `durationSec` o `prescribedDurationSec`.
- Record storici `INTERVAL` già salvati in `sessionLogs` (inclusi misti / solo prescrizione / senza sequenza) restano integralmente consultabili e ripristinabili da Backup V2; semplicemente non possono essere convertiti in routine riutilizzabili finché non hanno una `prescribedDurationSec` deterministica.
- Le routine preesistenti `free`, `for_time`, `amrap`, `emom`, `tabata`, `rounds_cap` mantengono invariata la semantica di `startWorkout()`, `MetconCustomizerModal` e `saveSessionAsRoutine()`.

---

## 10. Limitazioni della verifica

- **Assenza `.git`:** verifica dei file modificati effettuata tramite ispezione diretta e `grep`, non via `git diff`.
- **Assenza ESLint dedicato:** `npm run lint` esegue `tsc --noEmit`; nessuna regola ESLint aggiuntiva è presente nel progetto.
- **Assenza verifica browser manuale / device:** la verifica UI end-to-end del Toast e della modale è stata svolta in `jsdom` tramite Vitest + Testing Library; il SW PWA (`dist/sw.js`) è verificato in build ma non installato su dispositivo fisico.

---

## 11. Impatto sul workstream MCP-3 e su `B-1`

- Con la risoluzione di **F-01**, **F-02** e **F-03**, i tre debiti semantici residui segnalati nell'audit conclusivo `MCP-3-E` sono chiusi.
- La separazione concettuale tra **`prescribedDurationSec`** (durata prescritta deterministica di `INTERVAL`) e **`timeCapSec`** (tetto temporale opzionale esplicito) è ora coerente su customizer, `startWorkout`, `saveSessionAsRoutine` e UI di chiusura seduta.
- **`B-1`** (enforcement live di `timeCapSec` su `INTERVAL`) rimane **BLOCKED / fuori scope**, pronto per essere eventualmente progettato/deciso in una fase futura separata su contratto chiaro.

---

## 12. Decisione / Prossimo passo suggerito

- **Verdetto `MCP-3-F`:** **`MCP-3-F COMPLETED WITH LIMITATIONS`** (tutte e tre le correzioni implementate e verificate da TypeScript, `1.344/1.344` test e build PWA; sole limitazioni dovute ad ambiente privo di `.git`, ESLint dedicato e browser manuale).
- **Azione immediata:** consegna della presente relazione e **STOP**, in attesa di revisione utente e aggiornamento manuale della baseline su GitHub prima di qualsiasi eventuale apertura di `MCP-4` o fasi successive.

# METCON-RESULTS-1-R1 — Corrective Completion Evidence & Result Presentation Report

**Data:** 1 gennaio 2027  
**Workspace:** `/app/applet`  
**Fase:** `METCON-RESULTS-1-R1`  
**Modalità:** Controlled Implementation — Narrow Scope

---

## 1. Finding originale

Nella verifica indipendente di `METCON-RESULTS-1` è emerso un difetto semantico in `src/utils/metconResultPresentation.ts`: il ramo `cr.timerOutcome === 'protocol_finished'` poteva classificare come `'completed'` un risultato con `completionState === 'unverified'` ed `evidenceKind === 'insufficient_evidence'`.

Caso concreto riprodotto:
- protocollo `amrap` con timer scaduto (`timerOutcome: 'protocol_finished'`);
- zero round completati e zero ripetizioni parziali;
- nessuna conferma manuale;
- `resolveCompletionOutcome()` restituisce correttamente `completionState: 'unverified'` e `evidenceKind: 'insufficient_evidence'`.

Con il fallback precedente (`else { statusKind = 'completed'; }`), la UI presentava il risultato come `Completato` e `ActiveWorkoutView.tsx` portava la barra di progresso (`workoutProgressPercent`) al `100%`.

---

## 2. Causa tecnica verificata

Ispezione di `src/utils/metconDomainContracts.ts` (`resolveCompletionOutcome()`, righe 858–1001), `src/types/metconDomain.ts`, `src/utils/calorieCalculator.ts` (`deriveMetconTimerOutcome`, righe 448–545) e `src/components/ActiveWorkoutView.tsx` (righe 1237–1257):

- `resolveCompletionOutcome()` rispetta già il contratto:
  - **`amrap` + `protocol_finished`**: restituisce `completed` (`objective_complete`) solo se `roundsCompleted > 0 || partialReps > 0`; altrimenti `unverified` (`insufficient_evidence`) salvo conferma utente esplicita (`user_confirmed`).
  - **`rounds_cap` + `protocol_finished`**: restituisce `completed` (`objective_complete`) solo con `targetRounds` valido e `roundsCompleted >= targetRounds`; `partial` (`objective_incomplete`) se `< targetRounds` o `missingVolumeKnown`; `unverified` (`insufficient_evidence`) se `targetRounds` o `roundsCompleted` mancano.
  - **`interval` + `protocol_finished`**: deriva strettamente da `stationResults`; senza `stationResults` o con evidenza insufficiente restituisce `unverified` (`insufficient_evidence`).
  - **`emom` / `tabata` / `free` + `protocol_finished`**: senza conferma utente né incompletezza oggettiva restituiscono `unverified` (`insufficient_evidence`); con `missingVolumeKnown: true` restituiscono `partial` (`objective_incomplete`).
- In `src/utils/metconResultPresentation.ts`, prima della correzione, il ramo `else if (cr.timerOutcome === 'protocol_finished')`:
  1. aveva un `else` finale che assegnava `'completed'` anche a `unverified` / `insufficient_evidence` (impattando `amrap` senza lavoro e `rounds_cap` senza target/round);
  2. nel caso `interval`, trasformava assenza di `stationResults` (evidenza insufficiente) in `'partial'` e non verificava coerenza con `cr.completionState === 'completed' && cr.evidenceKind === 'objective_complete'`;
  3. nel caso `emom` / `tabata`, non distingueva `completionState === 'partial'` / `evidenceKind === 'objective_incomplete'` da `awaiting_verification`;
  4. nel caso `free`, restituiva sempre `'partial'` anche in presenza di `unverified` / `insufficient_evidence`.

**Nota osservativa (fuori scope, non modificata):**
- Per `for_time` senza `targetRounds` ma con `finishedBeforeCap: true`, `elapsedTimeSec > 0` e `completionRecord` con `unverified` / `insufficient_evidence`, la riga `hasPositiveForTimeProof` blocca già correttamente `'completed'` grazie a `cr?.completionState !== 'unverified'`; il ramo successivo `else if (hasProgress)` in `for_time` lo mostra come `'partial'` perché `elapsedSec > 0`. Comportamento non alterato per mantenere rigorosamente il perimetro del finding.
- Non è stata necessaria alcuna modifica a `resolveCompletionOutcome()`, ai componenti UI né ai contratti persistiti.

---

## 3. File modificati

1. `src/utils/metconResultPresentation.ts`
2. `src/tests/metconResultsPresentation.test.tsx`
3. `docs/audit/METCON-RESULTS-1-R1-completion-evidence-fix-report.md` (creato)

---

## 4. Correzione applicata

In `src/utils/metconResultPresentation.ts` (ramo `else if (cr.timerOutcome === 'protocol_finished')`, righe 291–345):

- **`emom` / `tabata`:** `'partial'` se `cr.completionState === 'partial' || cr.evidenceKind === 'objective_incomplete'`, altrimenti `'awaiting_verification'`.
- **`interval`:**
  - `'partial'` se `cr.completionState === 'partial' || cr.evidenceKind === 'objective_incomplete'`;
  - `'completed'` solo se `cr.completionState === 'completed' && cr.evidenceKind === 'objective_complete'` e tutte le stazioni in `stationSummary` risultano completate (`total > 0 && completed === total`);
  - `'awaiting_verification'` se `cr.completionState === 'unverified' || cr.evidenceKind === 'insufficient_evidence'` (o se non esistono stazioni completate/saltate);
  - `'partial'` se esistono evidenze oggettive di stazioni completate/saltate senza prova di completamento totale.
- **`free`:** `'awaiting_verification'` se `cr.completionState === 'unverified' || cr.evidenceKind === 'insufficient_evidence'`, altrimenti `'partial'`.
- **Ramo generale (`amrap`, `rounds_cap`, ecc.):**
  - `'partial'` se `cr.completionState === 'partial' || cr.evidenceKind === 'objective_incomplete'`;
  - `'completed'` solo se `cr.completionState === 'completed' && cr.evidenceKind === 'objective_complete'`;
  - `'awaiting_verification'` in ogni altro caso (inclusi `unverified`, `insufficient_evidence` o record incoerenti con `completed` + `insufficient_evidence`).

Non è stato introdotto alcun nuovo tipo, stato persistito o valore di evidenza: viene riutilizzato lo stato di presentazione già esistente `'awaiting_verification'` (`'Timer terminato · da verificare'`, tone `'warning'`).

Poiché `ActiveWorkoutView.tsx` calcola `workoutProgressPercent = 100` esclusivamente quando `statusKind === 'completed' || statusKind === 'manual_confirmed'`, il caso `awaiting_verification` produce automaticamente `workoutProgressPercent === 0` (verificato nel test T1).

---

## 5. Semantica prima / dopo (`timerOutcome === 'protocol_finished'`)

| Protocollo | `completionState` / `evidenceKind` | Prima | Dopo |
|---|---|---|---|
| `amrap` (0 round, 0 reps) | `unverified` / `insufficient_evidence` | `completed` (`100%`) | `awaiting_verification` (`0%`) |
| `amrap` (lavoro > 0) | `completed` / `objective_complete` | `completed` | `completed` |
| `amrap` (incoerente) | `completed` / `insufficient_evidence` | `completed` | `awaiting_verification` |
| `amrap` (conferma utente) | `completed` / `user_confirmed` | `manual_confirmed` | `manual_confirmed` |
| `rounds_cap` (target raggiunto) | `completed` / `objective_complete` | `completed` | `completed` |
| `rounds_cap` (< target) | `partial` / `objective_incomplete` | `partial` | `partial` |
| `rounds_cap` (senza target/round) | `unverified` / `insufficient_evidence` | `completed` | `awaiting_verification` |
| `interval` (tutte le stazioni ok) | `completed` / `objective_complete` | `completed` | `completed` |
| `interval` (stazioni saltate/pendenti) | `partial` / `objective_incomplete` | `partial` | `partial` |
| `interval` (senza `stationResults`) | `unverified` / `insufficient_evidence` | `partial` | `awaiting_verification` |
| `interval` (incoerente con stazioni ok) | `unverified` / `insufficient_evidence` | `completed` | `awaiting_verification` |
| `emom` / `tabata` (fine timer senza conferma) | `unverified` / `insufficient_evidence` | `awaiting_verification` | `awaiting_verification` |
| `emom` / `tabata` (`missingVolumeKnown`) | `partial` / `objective_incomplete` | `awaiting_verification` | `partial` |
| `free` (senza evidenza) | `unverified` / `insufficient_evidence` | `partial` | `awaiting_verification` |

---

## 6. Test aggiunti e risultati

Esteso `src/tests/metconResultsPresentation.test.tsx` con la nuova suite `METCON-RESULTS-1-R1 — Evidenza di completamento e ramo protocol_finished` (7 nuovi test `T1`–`T7`, totale file: **16 test**):

- **T1:** AMRAP terminato con zero round e zero reps parziali tramite `resolveCompletionOutcome()` — verifica `awaiting_verification` in `history` e `pre_save`, barra di progresso `0%` in `ActiveWorkoutView`, assenza di `Completato` nel `ConfirmDialog` (`alertdialog`) e nella card `WorkoutHistoryView`.
- **T2:** Caso generico incoerente (`completed` + `insufficient_evidence`) su `protocol_finished` — verifica `awaiting_verification`, mai `completed`.
- **T3:** Completamento oggettivo valido (`amrap` con lavoro, `rounds_cap` con target raggiunto) — verifica `completed`.
- **T4:** Conferma manuale valida (`user_confirmed`) — verifica `manual_confirmed`.
- **T5:** Risultati parziali con evidenza valida (`rounds_cap` incompleto, `emom` con `missingVolumeKnown: true`) — verifica `partial`.
- **T6:** Altri protocolli su `protocol_finished` con evidenza insufficiente (`rounds_cap` senza target, `interval` senza `stationResults`, `free` unverified, `emom`/`tabata` unverified, `interval` incoerente con stazioni completate ma `unverified`/`insufficient_evidence`) — verifica `awaiting_verification`.
- **T7:** Regressioni legacy (`amrap` vuoto senza `completionRecord` -> `undetermined`, `rounds_cap` legacy senza `timeCapSec` -> `partial` senza cap o score inventati).

*(Durante la prima esecuzione di T1 l'asserzione su `'Timer terminato · da verificare'` in `ActiveWorkoutView` cercava il testo nell'header sticky invece che dentro il `ConfirmDialog` pre-salvataggio; corretto il test per aprire `Termina` e verificare dentro `alertdialog`, senza toccare `ActiveWorkoutView.tsx`.)*

---

## 7. Quality gate completi (eseguiti sull'esatto codice finale)

### A. Risultati effettivamente verificati dagli strumenti

| Controllo | Comando / Tool | Esito | Dettagli |
|---|---|---|---|
| Test mirati | `npx vitest run src/tests/metconResultsPresentation.test.tsx` | **PASS (exit 0)** | 1/1 file, **16/16 test** (6.60s) |
| TypeScript | `lint_applet` (`tsc --noEmit`) | **PASS (exit 0)** | 0 errori (eseguito post-modifica e co-eseguito con build finale) |
| Suite completa — Shard 1/2 | `npx vitest run --shard=1/2 --reporter=dot` | **PASS (exit 0)** | 50/50 file, **671/671 test** (207.44s) |
| Suite completa — Shard 2/2 | `npx vitest run --shard=2/2 --reporter=dot` | **PASS (exit 0)** | 50/50 file, **869/869 test** (163.68s) |
| **Totale suite completa** | Shard 1/2 + Shard 2/2 sullo stesso codice finale | **PASS** | **100/100 file, 1.540/1.540 test** |
| Build di produzione | `compile_applet` (`vite build`) | **PASS** | `Build succeeded - the applet is compiled` |
| Artefatti PWA generati | `list_dir` su `/dist` post-build | **PASS** | Presenti `manifest.webmanifest`, `sw.js`, `workbox-835c8c05.js`, `index.html`, icone PWA (`pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png`, `apple-touch-icon.png`, `icon.svg`, `favicon.ico`) |

### B. Warning / note degli strumenti
- Durante la suite test jsdom compare il noto messaggio innocuo `Not implemented: Window's scrollTo() method`.
- Nessun errore TypeScript, nessun test fallito, nessun errore di build.

### C. Verifiche non eseguite (limitazioni)
- Verifica manuale su browser reale / dispositivo mobile non eseguita in questo ambiente.
- Verifica installazione runtime del service worker su dispositivo non eseguita (verificata solo la presenza degli artefatti generati in `/dist`).
- Nessun ESLint separato eseguito (`lint_applet` esegue `tsc --noEmit`).
- Nessuna ispezione `git diff` eseguita (ambiente senza operazioni Git di scrittura).

---

## 8. Verifica delle regressioni

Tutti i **100 file di test (1.540 test)** sono stati eseguiti sul codice finale dopo l'ultima modifica a `src/utils/metconResultPresentation.ts` e `src/tests/metconResultsPresentation.test.tsx`, inclusi:
- `metconIntervalIntegrationR42.test.tsx`
- `metconCompletionR3.test.tsx` / `metconCompletionR31.test.tsx`
- `metconDomainContracts.test.ts`
- `metconIntervalR4.test.tsx`
- `metconStateGuards.test.tsx`
- `metconAtomicReset.test.ts`
- `workoutHistoryFiltersAndCalories.test.tsx`
- `c81a2WorkoutHistorySnapshotFirst.test.tsx`
- `plannedVsExecutedActivities.test.tsx`
- `ux3aSingleThemeAndMetconConsistency.test.tsx`

Zero regressioni rilevate.

---

## 9. Limitazioni residue

- Restano fuori perimetro le osservazioni secondarie non correlate al bug P0/R1 (es. gestione `for_time` senza `targetRounds` con `elapsedSec > 0`, eventuali miglioramenti P1/P2 di `METCON-RESULTS-0`).
- La distinzione tra `completed` e `awaiting_verification` è applicata allo strato di presentazione senza alterare record storici già salvati né la logica runtime di `resolveCompletionOutcome()`.

---

## 10. File protetti verificati come non modificati in questa fase

In questa fase `METCON-RESULTS-1-R1` sono stati modificati esclusivamente `src/utils/metconResultPresentation.ts` e `src/tests/metconResultsPresentation.test.tsx` (più la creazione del presente report). Sono rimasti intatti:
- `src/utils/metconDomainContracts.ts`
- `src/types/metconDomain.ts`
- `src/types/workout.ts`
- `src/components/ActiveWorkoutView.tsx`
- `src/components/WorkoutHistoryView.tsx`
- `src/utils/intervalEngine.ts`
- `src/context/WorkoutContext.tsx`
- `src/utils/backupService.ts`
- `src/utils/calorieCalculator.ts`
- generatore METCON, catalogo esercizi, snapshot S1-R, progressione TIDOW, schema Backup V2.

---

**Stato finale fase:** **COMPLETED (in attesa di revisione e approvazione utente).**  
Nessuna ulteriore modifica o fase successiva avviata.

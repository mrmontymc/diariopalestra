# IRONTRACK / METCON — METCON-RESET-ATOMIC-1-R1
## Report di implementazione: correzione del falso positivo nelle evidenze di esecuzione INTERVAL

**Modalità operativa:** Controlled Implementation — Strict Scope  
**Data:** 1 gennaio 2027  
**Stato:** Completata — in attesa di revisione utente  

---

## 1. Causa del falso positivo

In `src/utils/metconContextLifecycle.ts`, la funzione `hasMetconExecutionEvidence()` considerava evidenza di esecuzione qualsiasi `intervalState` che soddisfacesse almeno una tra:

- `intervalState.stationResults.length > 0`
- `intervalState.cursorIndex > 0`
- `intervalState.phase === 'completed'`
- `intervalState.phase === 'work'`
- `intervalState.phase === 'rest'`

Tuttavia, `createInitialIntervalExecutionState()` (e `resetIntervalState()`) in `src/utils/intervalEngine.ts` costruisce lo stato iniziale tramite `buildStateForCursor()` impostando già:

- `stationResults` pre-popolato con tutti gli slot della sequenza in stato `pending`;
- `phase` impostato a `'work'`, `'rest'` oppure `'awaiting_prescription'` (per sequenze la cui prima stazione è a prescrizione);
- `cursorIndex: 0`;
- `phaseStartedAtMs: undefined`;
- `phaseRemainingSec === phaseDurationSec` (oppure entrambi `null` per `awaiting_prescription`);
- `totalRestSecExecuted: 0`.

Di conseguenza, una configurazione `INTERVAL` appena creata o resettata e mai avviata veniva classificata erroneamente come contenente evidenza di esecuzione, bloccando la riconfigurazione con `execution_evidence_protected`.

---

## 2. Regola di rilevamento prima e dopo

### Prima (`src/utils/metconContextLifecycle.ts`)
```ts
if (
  metcon.intervalState &&
  (metcon.intervalState.stationResults.length > 0 ||
    metcon.intervalState.cursorIndex > 0 ||
    metcon.intervalState.phase === 'completed' ||
    metcon.intervalState.phase === 'work' ||
    metcon.intervalState.phase === 'rest')
) {
  return true;
}
```

### Dopo (`src/utils/metconContextLifecycle.ts`)
La verifica riutilizza il predicato canonico puro già presente in `src/utils/intervalEngine.ts` (`hasIntervalExecutionProgress`), senza introdurre una nuova fonte di verità e senza modificare `intervalEngine.ts`:

```ts
if (metcon.intervalState) {
  const intervalState = metcon.intervalState;
  const normalizedStartedAtMs =
    typeof intervalState.phaseStartedAtMs === 'number' &&
    Number.isFinite(intervalState.phaseStartedAtMs) &&
    intervalState.phaseStartedAtMs > 0
      ? intervalState.phaseStartedAtMs
      : undefined;
  const candidateState =
    normalizedStartedAtMs === intervalState.phaseStartedAtMs
      ? intervalState
      : { ...intervalState, phaseStartedAtMs: normalizedStartedAtMs };

  if (hasIntervalExecutionProgress(candidateState)) {
    return true;
  }
  if (
    typeof intervalState.totalRestSecExecuted === 'number' &&
    Number.isFinite(intervalState.totalRestSecExecuted) &&
    intervalState.totalRestSecExecuted > 0
  ) {
    return true;
  }
  if (
    Array.isArray(intervalState.stationResults) &&
    intervalState.stationResults.some(
      sr =>
        (typeof sr.actualWorkSec === 'number' &&
          Number.isFinite(sr.actualWorkSec) &&
          sr.actualWorkSec > 0) ||
        (typeof sr.completedAtMs === 'number' &&
          Number.isFinite(sr.completedAtMs) &&
          sr.completedAtMs > 0)
    )
  ) {
    return true;
  }
}
```

---

## 3. Distinzione tra stato iniziale e progresso reale

| Condizione `intervalState` | Evidenza rilevata |
|---|---|
| `phase: 'work' \| 'rest' \| 'awaiting_prescription'`, `cursorIndex: 0`, `phaseStartedAtMs` assente/non valido (`0`, `-1`, `NaN`, `Infinity`), `phaseRemainingSec === phaseDurationSec` (o `null`), `totalRestSecExecuted: 0`, tutte le stazioni `pending` | **No (`false`)** |
| `phaseStartedAtMs` finito e `> 0` | **Sì (`true`)** |
| `cursorIndex > 0` | **Sì (`true`)** |
| `phase === 'completed'` | **Sì (`true`)** |
| `phaseDurationSec !== null && phaseRemainingSec !== null && phaseRemainingSec < phaseDurationSec` (es. pausa dopo progresso parziale) | **Sì (`true`)** |
| Almeno uno `stationResults` con `status !== 'pending'` (`confirmed_manual`, `completed_by_timer`, ecc.) | **Sì (`true`)** |
| `totalRestSecExecuted` finito e `> 0` | **Sì (`true`)** |
| Almeno uno `stationResults` con `actualWorkSec` o `completedAtMs` finito e `> 0` | **Sì (`true`)** |

Tutte le altre condizioni non-`INTERVAL` di `hasMetconExecutionEvidence()` (`executionStatus`, `roundsCompleted`, `partialReps`, `elapsedTimeSec`, `finishedBeforeCap`, `activeTimerStartedAt`, `completionRecord.timerOutcome !== 'not_started'`) sono rimaste invariate.

---

## 4. Perimetro delle modifiche

- **File modificati:**
  - `src/utils/metconContextLifecycle.ts` — import di `hasIntervalExecutionProgress` da `./intervalEngine` e sostituzione del solo blocco `if (metcon.intervalState ...)` dentro `hasMetconExecutionEvidence()`. Nessuna modifica ad altre funzioni o protocolli.
  - `src/tests/metconAtomicReset.test.ts` — aggiunto il blocco `describe('6. METCON-RESET-ATOMIC-1-R1: Evidenze di esecuzione INTERVAL (stato iniziale vs progresso reale)', ...)` con i 14 test richiesti più un test dedicato a `totalRestSecExecuted`, `actualWorkSec` e `completedAtMs`.
- **File creati:**
  - `docs/audit/METCON-RESET-ATOMIC-1-R1-interval-evidence-fix-report.md` (questo report).
- **File eliminati:** nessuno.
- **File vietati non toccati:** `src/utils/intervalEngine.ts`, `src/utils/metconWorkspaceAdapter.ts`, `src/components/MetconWorkspaceModal.tsx`, `src/components/MetconSection.tsx`, `src/utils/metconExecutionGuards.ts`, Backup V2, generatore Metcon, catalogo esercizi, altri protocolli.

---

## 5. Test aggiunti (`src/tests/metconAtomicReset.test.ts`)

1. `createInitialIntervalExecutionState()` su sequenza temporizzata non produce evidenza.
2. `resetIntervalState()` su sequenza temporizzata non produce evidenza.
3. Stato iniziale con `phase: 'work'`, `cursorIndex: 0` e senza timestamp non produce evidenza.
4. Stato iniziale con `phase: 'rest'`, `cursorIndex: 0` e senza timestamp non produce evidenza.
5. Stato iniziale con `stationResults` popolato ma tutte le stazioni `'pending'` non produce evidenza (incluse verifiche su `phaseStartedAtMs` non validi `0`, `-1`, `NaN`, `Infinity` e su stato iniziale `awaiting_prescription`).
6. `INTERVAL` avviato con `phaseStartedAtMs` valido produce evidenza.
7. `INTERVAL` con `cursorIndex > 0` produce evidenza.
8. `INTERVAL` con stazione completata manualmente (`confirmed_manual`) produce evidenza.
9. `INTERVAL` con stazione completata dal timer (`completed_by_timer`) produce evidenza.
10. `INTERVAL` completato (`phase: 'completed'`) produce evidenza.
11. `INTERVAL` interrotto dopo progresso reale produce evidenza (sia dalla sola pausa con `phaseRemainingSec < phaseDurationSec`, sia con `completionRecord.timerOutcome === 'interrupted'`).
12. Test aggiuntivo: evidenza rilevata anche da `totalRestSecExecuted`, `actualWorkSec` e `completedAtMs` finiti e positivi.
13. (`12.`) Riconfigurare un `INTERVAL` iniziale mai avviato in `AMRAP` tramite `applyExecutedSessionMetcon` non restituisce `execution_evidence_protected` e applica stato pulito.
14. (`13.`) Riconfigurare un `INTERVAL` con progresso reale in `AMRAP` senza conferma restituisce `execution_evidence_protected` senza invocare `updateActiveSessionMetcon`.
15. (`14.`) Riconfigurare un `INTERVAL` con progresso reale in `AMRAP` con `confirmOverwriteExecutionEvidence: true` applica uno stato `AMRAP` pulito (`elapsedTimeSec: 0`, `executionStatus: 'planned'`, assenza di `intervalSequence`/`intervalState`, `completionRecord`, `activeTimerStartedAt`, `finishedBeforeCap`).

Nota sui test 12–14: `computeDraftForProtocolChange()` gestisce intenzionalmente solo le transizioni tra protocolli legacy e restituisce `current` invariato se `current.type === 'interval'`; i test 12–14 costruiscono quindi un draft `AMRAP` esplicito coerente con il test preesistente `Interval completato → AMRAP`. Per i test temporizzati del blocco 6 è stata usata una helper locale `makeValidTimedIntervalSequence()` con `prescriptionUnit: 'secondi'` e `repsNum: undefined` conforme a `validateStationMovementPrescription()`.

---

## 6. Quality gate eseguiti

| Controllo | Comando / Tool | Esito | Dettagli |
|---|---|---|---|
| Test mirato (`metconAtomicReset.test.ts`) | `npx vitest run src/tests/metconAtomicReset.test.ts` | PASS (exit 0) | 1 file, **33/33 test** superati (2,13s) |
| Test mirati correlati (run precedente prima del fix di `makeValidTimedIntervalSequence`) | `npx vitest run` su 9 file (`metconAtomicReset`, `metconIntervalPipeline`, `metconIntervalPersistence`, `metconIntervalIntegrationR42`, `metconIntervalR4`, `metconWorkspaceFoundations`, `metconWorkspaceIntegration`, `metconWorkspaceModal`, `metconStateGuards`) | PASS su 8/9 (138/138); il 9° file (`metconAtomicReset`) poi rilanciato e passato 33/33 | Totale effettivo 9/9 file, **171/171 test** superati |
| Suite completa — shard 1/2 | `npx vitest run --shard=1/2 --reporter=default` | PASS (exit 0) | 50/50 file, **667/667 test** superati (215,06s) |
| Suite completa — shard 2/2 | `npx vitest run --shard=2/2 --reporter=default` | PASS (exit 0) | 49/49 file, **857/857 test** superati (169,71s) |
| Totale suite completa | Somma shard 1/2 + shard 2/2 | **PASS** | **99/99 file, 1.524/1.524 test** superati (+15 rispetto alla baseline 1.509) |
| TypeScript | `lint_applet` (`tsc --noEmit`) | PASS (exit 0) | Nessun errore |
| Build di produzione / PWA | `compile_applet` | PASS | Eseguito insieme a `lint_applet` al termine della fase (esito confermato nella risposta finale) |

---

## 7. Invarianti preservate e limitazioni dichiarate

- **Invarianti preservate:** nessun nuovo campo persistito, nessuno stato introdotto, nessuna duplicazione della fonte di verità (`hasIntervalExecutionProgress` riutilizzato direttamente da `intervalEngine.ts`), nessuna modifica ai comportamenti non-`INTERVAL`, nessuna modifica al contratto di reset atomico.
- **Limitazioni dichiarate:**
  - La suite completa è stata eseguita in due shard (`--shard=1/2` e `--shard=2/2`) per evitare il timeout HTTP di 6 minuti dello streaming remoto.
  - Nessun ESLint separato configurato (`lint_applet` esegue `tsc --noEmit`).
  - Nessun test manuale su browser o dispositivo fisico.
  - Nessuna operazione Git di scrittura né verifica `git diff` eseguita.

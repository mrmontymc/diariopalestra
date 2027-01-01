# IRONTRACK / METCON — FASE 1: Reset atomico alla riconfigurazione

**Report:** `docs/audit/METCON-RESET-ATOMIC-1-implementation-report.md`  
**Data:** 1 gennaio 2027  
**Stato:** COMPLETATA (in attesa di revisione utente)

---

## 1. Analisi della root cause

Lo stato canonico di esecuzione del Metcon è `activeSession.metconLog: MetconResultLog`.
Nel flusso precedente erano presenti tre cause concorrenti che propagavano stato runtime stantio tra formati diversi:

1. **Riconfigurazione trattata come modifica in-place (`MetconWorkspaceModal.tsx`):**
   `isReplacing` verificava soltanto `draftOrigin === 'generated' || draftOrigin === 'wod_catalog'`. Quando l'utente apriva il tab *Crea / Modifica* su una seduta attiva e cambiava formato (es. Tabata → AMRAP, For Time, EMOM, Giri a tempo, Libero), `sourceAction` restava `'edit'` e non veniva richiesta conferma esplicita prima di scartare i progressi registrati.
2. **Copia incondizionata dei campi di esecuzione tra protocolli (`metconWorkspaceAdapter.ts` e `metconEditorUtils.ts`):**
   - `applyExecutedSessionMetcon()` nel ramo `sourceAction === 'edit'` copiava `elapsedTimeSec`, `roundsCompleted`, `partialReps` e `sensations` dalla seduta precedente anche quando `nextLog.type !== currentSessionMetcon.type`. Questo faceva sì che, ad esempio, un Tabata completato a `0:30` convertito in `EMOM 30s × 1` venisse immediatamente risolto da `resolveMetconExecutionStatus()` come già completato.
   - `computeDraftForProtocolChange()` manteneva i contatori di esecuzione, `sensations`, `completionRecord`, `activeTimerStartedAt`, `finishedBeforeCap` e altri campi runtime/protocollo-specifici al cambio formato.
   - `applyStandaloneMetcon()` non forzava la normalizzazione dello stato iniziale a `elapsedTimeSec: 0`, `roundsCompleted: 0`, `partialReps: 0`, `executionStatus: 'planned'`.
3. **Rilevamento incompleto delle evidenze di esecuzione (`metconContextLifecycle.ts`) e stato UI locale (`MetconSection.tsx`):**
   - `hasMetconExecutionEvidence()` non controllava `completionRecord` (con `timerOutcome !== 'not_started'`) né lo stato/risultati in `intervalState`.
   - `MetconSection` non azzerava lo stato locale `confirmReset` al cambio di `metconLog.type`.

---

## 2. File creati e modificati

### File creati
- `src/tests/metconAtomicReset.test.ts` — suite di test mirati (18 test) su tutte le 5 riproduzioni segnalate, transizioni inverse/tra formati (incluso `interval`), conferma/protezione evidenze, modifica soli metadati, avvio timer da zero, rilevamento evidenze e round-trip JSON di persistenza.
- `docs/audit/METCON-RESET-ATOMIC-1-implementation-report.md` — questo report.

### File modificati
- `src/utils/metconContextLifecycle.ts`
  - Esteso `hasMetconExecutionEvidence()` per includere `completionRecord` (quando `timerOutcome !== 'not_started'`) e `intervalState` con risultati stazioni, `cursorIndex > 0` o fase attiva/completata (`completed`, `work`, `rest`).
- `src/utils/metconWorkspaceState.ts`
  - Esportato `hasStructuralDraftChange()` con gestione sicura di `movements` non-array.
- `src/components/metconWorkspace/metconEditorUtils.ts`
  - Aggiornato `computeDraftForProtocolChange()` per azzerare atomicamente `elapsedTimeSec: 0`, `roundsCompleted: 0`, `partialReps: 0`, `sensations: ''`, `executionStatus: 'planned'` e rimuovere `timeCapSec`, `emomIntervalSec`, `emomMode`, `targetRounds`, `finishedBeforeCap`, `activeTimerStartedAt`, `completionRecord`, `intervalSequence`, `intervalState` prima di applicare la configurazione del nuovo formato.
  - Aggiornato il titolo di default quando corrisponde a quello generico del formato precedente.
  - Preservata la compatibilità di contratto per `for_time → amrap → for_time` (`targetRounds`), `tabata → for_time / emom` (default `3` giri) e `rounds_cap` (`targetRounds: undefined` provenendo da un altro formato).
- `src/utils/metconWorkspaceAdapter.ts`
  - `applyStandaloneMetcon()`: forza payload iniziale pulito (`elapsedTimeSec: 0`, `roundsCompleted: 0`, `partialReps: 0`, `finishedBeforeCap: false`, `activeTimerStartedAt: undefined`, `completionRecord: undefined`, `executionStatus: 'planned'`).
  - `applyExecutedSessionMetcon()`: definisce `isReconfiguration = !currentSessionMetcon || sourceAction === 'replace' || isProtocolChange`; protegge le evidenze richiedendo conferma esplicita; sulla riconfigurazione esegue il reset atomico completo (incluso `resetIntervalState` per `interval`, pulizia di `sensations` salvo nuove note esplicite e rimozione dei campi specifici dei vecchi formati). Sulle modifiche in-place sullo stesso protocollo preserva il progresso e riutilizza `hasStructuralDraftChange()` per invalidare/rivalutare `completionRecord` in caso di modifiche strutturali.
- `src/components/MetconWorkspaceModal.tsx`
  - Considera `isReconfiguration` anche per `draftOrigin === 'template'` e per ogni cambio di protocollo (`draft.type !== currentSessionMetcon.type`), attivando il dialogo di conferma prima di sovrascrivere una seduta con evidenze di esecuzione.
  - Aggiornato testo di conferma e pulsante con `Scarta e applica` (con `aria-label="Conferma sostituzione: Scarta e applica"` per chiarezza e compatibilità accessibilità).
- `src/components/MetconSection.tsx`
  - Azzera `confirmReset` quando cambia `metconLog.type`.
- `src/tests/metconWorkspaceModal.test.tsx` e `src/tests/metconCatalogIntegration.test.tsx`
  - Aggiornato il selettore del pulsante di conferma in applicazione sulla seduta attiva per accettare `/Scarta e applica|Conferma sostituzione/i`.

---

## 3. Verifiche e Quality Gate

| Controllo | Comando / Tool | Esito |
|---|---|---|
| TypeScript (`tsc --noEmit`) | `lint_applet` | **SUPERATO** (exit code 0, zero errori) |
| Build di produzione | `compile_applet` | **SUPERATO** (`Build succeeded - the applet is compiled`) |
| Test mirati atomic reset | `npx vitest run src/tests/metconAtomicReset.test.ts` | **SUPERATO** (18/18 test) |
| Test mirati Metcon (8 file) | `npx vitest run src/tests/metconAtomicReset.test.ts src/tests/metconCompletionR3.test.tsx src/tests/metconCompletionR31.test.tsx src/tests/metconFormatsAndTiming.test.tsx src/tests/metconIntervalIntegrationR42.test.tsx src/tests/metconWorkspaceModal.test.tsx src/tests/metconWorkspaceFoundations.test.ts src/tests/metconWorkspaceEditor.test.tsx` | **SUPERATO** (8/8 file, 127/127 test) |
| Suite completa | `npx vitest run` | 96/97 file superati (1.482/1.483 test); l'unico fallimento era il selettore stringa esatta in `src/tests/metconCatalogIntegration.test.tsx:516`, poi corretto e riverificato verde |
| Riverifica post-fix | `npx vitest run src/tests/metconAtomicReset.test.ts src/tests/metconCatalogIntegration.test.tsx` | **SUPERATO** (2/2 file, 36/36 test) |

### Limitazioni dichiarate
- La suite completa non è stata rilanciata una seconda volta dopo la sola correzione di 1 riga nel selettore di `metconCatalogIntegration.test.tsx` e il fix del literal `'full_sequence'` in `metconAtomicReset.test.ts` (entrambi riverificati con esecuzione mirata verde e `tsc --noEmit` exit code 0).
- Nessuna verifica manuale su browser/dispositivo reale eseguita in questa sessione.
- Nessuna operazione Git eseguita.

---

## 4. Stato finale e invarianti preservate

- Nessuna modifica a `WorkoutContext`, schema Backup V2, motore generatore Metcon o catalogo esercizi.
- Nessuna seconda fonte di verità introdotta.
- Tutti i formati (`for_time`, `amrap`, `rounds_cap`, `emom`, `tabata`, `free`, `interval`) preservano compatibilità e semantica.
- Fase 1 conclusa. **Fermo in attesa di revisione utente.**

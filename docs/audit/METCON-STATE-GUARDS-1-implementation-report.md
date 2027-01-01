# IRONTRACK / METCON — FASE 2: Implementation Report
## Macchina a stati rigorosa e protezione delle azioni (`METCON-STATE-GUARDS-1`)

**Modalità:** Controlled Implementation — Strict Scope  
**Stato:** COMPLETATA (fermo per revisione utente; Fase 3 validazione numerica NON avviata)  
**File helper introdotto:** `src/utils/metconExecutionGuards.ts`  
**Suite di test introdotta:** `src/tests/metconStateGuards.test.tsx`

---

## 1. Modello di stato canonico e mapping

È stato introdotto un unico classificatore puro e deterministico (`resolveMetconExecutionGuards`) in `src/utils/metconExecutionGuards.ts`, privo di dipendenze React, riutilizzato sia per lo stato `disabled` della UI sia come precondizione atomica negli updater `onUpdate(prev => ...)` di `MetconSection`.

| Fase canonica (`MetconExecutionPhase`) | Mapping `ActivityExecutionStatus` | Mapping `MetconTimerOutcome` | Condizione / Semantica |
|---|---|---|---|
| `not_started` | `planned` | `not_started` | Timer fermo, nessun progresso, nessuna interruzione. Configurazione strutturale modificabile. |
| `running` | `started` | `running` | `activeTimerStartedAt` valorizzato e stato non terminale. |
| `paused` | `started` | `running` | Timer fermo dopo avvio/progresso, non interrotto e non terminale. |
| `completed` | `completed` | `protocol_finished` / `time_cap_reached` / `interrupted` | Completamento oggettivo del protocollo/target oppure conferma manuale applicata (`completionState === 'completed'`). |
| `expired` | `completed` (finestra terminata) | `protocol_finished` / `time_cap_reached` | Finestra temporale, cap o sequenza conclusa senza completamento pieno (`partial` o `unverified`, es. AMRAP a 0 lavoro, For Time al Time Cap, EMOM/Tabata in attesa conferma). |
| `interrupted` | `started` | `interrupted` | Interruzione esplicita registrata con timer fermo. Risultato parziale preservato; nessuna ripresa implicita o modifica ordinaria. |

La root di `MetconSection` espone ora anche `data-execution-phase={guards.phase}` accanto agli attributi esistenti (`data-timer-outcome`, `data-completion-state`, `data-evidence-kind`).

---

## 2. Difetti corretti e transizioni protette

### 2.1 Centralizzazione dei permessi (`resolveMetconExecutionGuards`)
Flag esposti dal contratto unico:
- `canStartOrResume` (consentito solo in `not_started` o `paused` con config valida; bloccato in `completed`, `expired`, `interrupted`; in `interval` bloccato su `awaiting_prescription`).
- `canPause` (consentito in `running`, anche in caso di configurazione EMOM/Tabata divenuta invalida per permettere l'arresto di sicurezza).
- `canToggleTimer` (`isRunning ? canPause : canStartOrResume`).
- `canInterrupt` (`paused` con `elapsedSec > 0` o progresso interval).
- `canScoreWork` (AMRAP / Rounds Cap: solo `running` o `paused`).
- `canCompleteForTimeRound` (For Time: solo `running` o `paused` **e** `elapsedSec > 0`).
- `canSkipEmomInterval` (EMOM: solo `running` o `paused`, config valida, `elapsedSec < totalDurationSec`).
- `canConfirmIntervalStation` (Interval: `phase === 'awaiting_prescription'` e stato non terminale/non interrotto).
- `canSkipIntervalStep` (Interval: stato non terminale/non interrotto, bloccato prima dell'avvio sulle stazioni a tempo; consentito su `awaiting_prescription`).
- `canEditStructure` (durata AMRAP, frazione/rotazioni EMOM, target giri For Time: consentito solo in `not_started`).
- `canConfirmManualCompletion` (invariato rispetto al contratto R3: solo `unverified` su `protocol_finished`, `time_cap_reached` o `interrupted`).

### 2.2 Bug specifici del retest risolti
1. **For Time (`handleForTimeRoundComplete`):** pulsante `Completa Giro` disabilitato prima dell'avvio e quando `elapsedSec === 0` (impossibile completare a `0:00` anche subito dopo il click di avvio); handler protegge nuovamente su `prev`. Target giri (`adjustForTimeRounds`) bloccato durante `running`, `paused`, `completed`, `expired` e `interrupted`.
2. **AMRAP & Rounds Cap (`updateWorkWithCompletionSync`, `setAmrapCapMinutes`):** `+1 Giro Completo`, `Correggi Giro (-1)` e ripetizioni parziali `-`/`+` disabilitati e rifiutati in `not_started`, `completed`, `expired` e `interrupted`. Dopo eventuale conferma manuale (`user_confirmed`), tutti i controlli di punteggio restano disabilitati. Il selettore rapido `Durata:` è bloccato fuori da `not_started`.
3. **EMOM (`handleSkipToNextEmomInterval`, `resolveEmomSkipTransition`, `getEmomIntervalSnapshot`):**
   - `Skip` disabilitato e rifiutato prima dell'avvio (`not_started`), dopo fine (`expired`/`completed`) e dopo `interrupted`.
   - Pulsante Avvia/Pausa EMOM ora disabilitato quando `!guards.canToggleTimer` (in precedenza privo di `disabled`).
   - **Fix bug temporale critico in `src/utils/metconTiming.ts` (`getEmomIntervalSnapshot`):** a `elapsedSec >= totalDurationSec`, `safeElapsed % intervalSec === 0` faceva tornare `secondsLeftInCurrentInterval = intervalSec` e `progressPct = 0` invece di `0` e `100`. Ora a fine EMOM il tempo residuo è esattamente `0s` e la barra di avanzamento è `100%`.
   - **Protezione race doppio-avanzamento:** `resolveEmomSkipTransition(prev, nowMs, expectedIntervalIdx)` viene ricalcolato dentro `onUpdate(prev => ...)` rispetto allo stato reale `prev` e confrontato con l'indice di intervallo atteso al momento del click; se un tick del timer ha già attraversato il confine d'intervallo o arriva un doppio click rapido prima del re-render, lo skip restituisce `prev` senza avanzare di due intervalli.
   - Controlli strutturali (`setEmomIntervalFraction`, `adjustEmomRounds`) bloccati fuori da `not_started`.
4. **Tabata / Free / Interval / `interrupted`:** rimossi i rami in `toggleTimer` che cancellavano silenziosamente `completionRecord.timerOutcome === 'interrupted'` consentendo la ripresa implicita di una seduta interrotta. `handleConfirmIntervalStation` e `handleSkipIntervalStep` ora rifiutano anche lo stato `interrupted`. Tutti i pulsanti disabilitati applicano `disabled:opacity-40 disabled:cursor-not-allowed`.

---

## 3. File creati e modificati

### Creati
- `src/utils/metconExecutionGuards.ts` — classificatore `resolveMetconExecutionGuards` e helper atomico `resolveEmomSkipTransition`.
- `src/tests/metconStateGuards.test.tsx` — 12 test mirati sui guardrail di stato per tutti i 6 protocolli e sulla race condition Skip + tick EMOM.
- `docs/audit/METCON-STATE-GUARDS-1-implementation-report.md` — questo report.

### Modificati
- `src/components/MetconSection.tsx` — collegamento di `guards` a tutti gli handler e controlli UI (`disabled`, feedback `title`, `data-execution-phase`), rimozione ripresa implicita da `interrupted`, protezione race Skip EMOM.
- `src/utils/metconTiming.ts` — correzione `getEmomIntervalSnapshot` quando `isFinished === true` (`secondsLeftInCurrentInterval: 0`, `progressPct: 100`).
- `src/tests/metconCompletionR3.test.tsx` — aggiornato il test UI `AMRAP terminato con 0 lavoro...` al contratto Fase 2 (pulsante `+1 Giro Completo` disabilitato dopo scadenza, mantenendo la verifica di dominio su `resolveMetconCompletionRecord`).
- `src/tests/metconCompletionR31.test.tsx` — aggiornato `Scenario 2 & 3` al contratto Fase 2 (pulsanti di punteggio disabilitati dopo conferma manuale in UI, mantenendo le verifiche di dominio dirette su `resolveMetconCompletionRecord`).

### Non modificati (fuori perimetro)
- Generatore Metcon, catalogo esercizi, varianti conditional, Backup V2, reset atomico Fase 1, validazione numerica Fase 3.

---

## 4. Nota sui test R3 / R3.1 aggiornati

Due test precedenti asserivano esplicitamente che i pulsanti `+1 Giro Completo` / `Aumenta ripetizioni parziali` rimanessero cliccabili dopo la scadenza del cap o dopo `Conferma completamento`:
- `src/tests/metconCompletionR3.test.tsx` (AMRAP scaduto con 0 lavoro).
- `src/tests/metconCompletionR31.test.tsx` (Scenario 2 & 3: Rounds Cap e AMRAP dopo conferma manuale).

Poiché la Fase 2 approva il blocco di tutte le normali modifiche di punteggio dopo scadenza/completamento/conferma manuale (senza introdurre nuove modalità di correzione), i test sono stati aggiornati per verificare il nuovo blocco UI mantenendo invariata la copertura delle invarianti pure di dominio tramite `resolveMetconCompletionRecord`.

---

## 5. Quality Gate eseguiti

1. **Test mirati Fase 2 + regressione Metcon**
   - Comando: `npx vitest run src/tests/metconStateGuards.test.tsx src/tests/metconCompletionR3.test.tsx src/tests/metconCompletionR31.test.tsx src/tests/metconEmomModes.test.tsx src/tests/metconFormatsAndTiming.test.tsx src/tests/metconIntervalR4.test.tsx src/tests/metconIntervalIntegrationR42.test.tsx src/tests/metconAtomicReset.test.ts`
   - Exit code: `0`
   - Risultato: **8/8 file superati, 127/127 test superati** (durata 26.99s)
2. **Suite completa Vitest**
   - Comando: `npx vitest run --reporter=dot`
   - Exit code: `0`
   - Risultato: **98/98 file superati, 1.495/1.495 test superati** (durata 346.67s)
3. **TypeScript (`lint_applet`)**
   - Comando: `tsc --noEmit`
   - Exit code: `0`
   - Risultato: **0 errori**
4. **Build di produzione (`compile_applet`)**
   - Esito: **Build succeeded - the applet is compiled**

---

## 6. Limitazioni e note residue

- Nessuna verifica manuale interattiva in browser.
- `lint_applet` esegue `tsc --noEmit`; non è presente un ESLint separato verificato in questa fase.
- Nessun diff Git ispezionato/modificato (gestione Git lasciata all'utente).
- Una prima esecuzione parallela di `npx vitest run` insieme a `lint_applet` e `compile_applet` ha subito timeout di stream del controllo remoto; la riesecuzione isolata con `--reporter=dot` è terminata con exit code `0` e `1.495/1.495` test superati.
- **Fase 3 (validazione numerica) NON avviata**, in attesa di revisione e approvazione dell'utente.

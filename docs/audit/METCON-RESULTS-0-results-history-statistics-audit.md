# IRONTRACK / METCON — METCON-RESULTS-0
## Audit del modello risultati, riepilogo sessione, storico e statistiche

**Modalità operativa:** STRICT READ-ONLY — Audit architetturale e funzionale  
**Data:** 1 gennaio 2027  
**Stato:** Audit completato — nessun file applicativo o test modificato — in attesa di approvazione utente  

---

## 1. Executive Summary

L'audit dimostra che **non è necessario introdurre un nuovo modello risultati**: `MetconResultLog`, `MetconMovementItem`, `MetconCompletionRecord`, `MetconIntervalExecutionState` e `WorkoutSessionLog` **contengono e persistono già** la quasi totalità dei dati necessari a rappresentare correttamente riepilogo pre-salvataggio, dettaglio storico e statistiche per i 7 protocolli (`for_time`, `amrap`, `rounds_cap`, `emom`, `tabata`, `free`, `interval`).

Le cause dei problemi segnalati nel retest manuale del 1 gennaio 2027 sono **gap di presentazione/aggregazione**, non perdite di dati nella persistenza:

1. **Riepilogo pre-salvataggio (`ActiveWorkoutView.tsx:3748-3764`, `:1228-1233`, `:1353-1355`):** **BUG DIMOSTRATO (logica cieca al Metcon).** Il modale di conferma salvataggio mostra letteralmente `Completate {completedSets} serie su {totalSets} in {formatSecs(workoutDurationSec)}`, e la barra superiore mostra `{completedSets}/{totalSets} · Rip. {formatSecs(totalActualRestSec)}` con barra di avanzamento allo `0%`. Entrambi leggono esclusivamente `exerciseLogs`, ignorando completamente `activeSession.metconLog` e `cardioLog`. *(Nota di accuratezza: la stringa letterale `"0 serie · 0 kg"` non è presente nel codice corrente; le stringhe reali equivalenti sono `Completate 0 serie su 0 in ...` nel pre-salvataggio e `0 kg · 0 serie` nella tab Statistiche di `WorkoutHistoryView.tsx:1992`.)*
2. **Dettaglio storico e score For Time (`WorkoutHistoryView.tsx:1263`, `:1347-1394`, `:1824-1881`):** **BUG DIMOSTRATO (omissione di `elapsedTimeSec` e confusione con `durationSec`).** Nella card di una seduta solo Metcon, la cella `"Durata"` stampa `log.durationSec` (durata complessiva della seduta), mentre nel cassetto espanso Metcon viene mostrato solo `{roundsCompleted} giri (+{partialReps})` (o `done/total stazioni` per `interval`). I campi già persistiti `metconLog.elapsedTimeSec`, `timeCapSec`, `finishedBeforeCap`, `executionStatus`, `completionRecord` e `instructions` **non vengono mai letti né renderizzati** in `WorkoutHistoryView.tsx`. *(Nota di accuratezza: la stringa letterale `"Tempo 0:42"` non è presente nel codice corrente — le etichette reali sono `"Durata"` nella card, `"Tempo totale"` nelle statistiche, e `formatSecsToDuration()` restituisce formati come `42s` / `1m 05s`.)*
3. **Note dei singoli movimenti (`MetconMovementItem.note`):** **BUG DIMOSTRATO (dato persistito ma mai renderizzato).** La nota del movimento viene editata (`MetconEditorMovementRow.tsx:354-364`), visualizzata solo nell'anteprima del pannello Genera (`MetconGeneratePanel.tsx:221-223`), clonata e preservata da `cloneMovementItem` (`metconWorkspaceAdapter.ts:76-83`) e `cloneMetconMovementItem` (`RoutineEditorModal.tsx:93-100`), e conservata nella serializzazione JSON e in Backup V2 (`backupService.ts`). Non viene tuttavia **mai renderizzata** né nello storico (`WorkoutHistoryView.tsx:1859-1873`) né durante l'esecuzione (`MetconSection.tsx:1540-1565`, `:1935-1942`, `:2178-2187`). Anche `metconLog.instructions` è visibile in esecuzione (`MetconSection.tsx:2191-2196`) ma assente nello storico.
4. **Statistiche (`WorkoutHistoryView.tsx:513-873`, `:1964-2420` e `pdfExport.ts:783-816`, `:1860-1877`):** **LIMITE FUNZIONALE DIMOSTRATO (separazione parziale).** Le statistiche separano già `Metcon & Circuiti` dal volume in `kg` e dalle serie tradizionali (comportamento corretto da preservare!), ma: (a) aggregano `roundsCompleted` di protocolli eterogenei (`for_time`, `amrap`, `rounds_cap`, `emom`, `tabata`, `free`) in un unico contatore `round` privo di breakdown per formato; (b) non espongono il tempo Metcon (`metconLog.elapsedTimeSec`) separato dal `Tempo totale` di seduta (`session.durationSec`); (c) la sezione KPI primaria (`0 kg · 0 serie`) e la classifica `Carichi & Volume per Esercizio` (`0 esercizi`) sono tarate solo su `exerciseLogs`, lasciando la sensazione che una seduta solo Metcon non sia rappresentata.

**Nota metodologica sull'ambiente:** audit condotto esclusivamente tramite lettura statica del codice sorgente (nessuna modifica a file, nessun comando di build/lint/test che sovrascriva artefatti). Non è stato eseguito un test manuale live su browser per ri-osservare le stringhe esatte `"0 serie · 0 kg"` e `"Tempo 0:42"`: ove il testo segnalato differisce dalle etichette presenti nel codice corrente, la discrepanza è indicata esplicitamente come **da riconfermare su UI/versione esatta testata**.

---

## 2. Mappa dei dati Metcon e modello risultati

### 2.1 Tipi principali verificati

| Tipo | File e righe | Ruolo effettivo |
|---|---|---|
| `MetconMovementItem` | `src/types/workout.ts:335-348` | Singolo movimento: `variantId?`, `name`, `repsOrDist`, `prescriptionUnit?`, `repsNum?`, `weightKg?`, `caloriesKcal?`, `distanceMeters?`, `durationSec?` (durata **prescritta**, finita e `> 0`), `note?`, `semanticSnapshot?`. |
| `MetconConfig` | `src/types/workout.ts:375-388` | Configurazione **pianificata** su `WorkoutRoutine`: contiene `durationSec`, `targetRounds?`, `timeCapSec?`, `emomIntervalSec?`, `emomMode?`, `intervalSequence?`, `movements`, `instructions`, `generationMetadata?`. |
| `MetconResultLog` | `src/types/workout.ts:467-488` | Oggetto **unico** usato sia come draft editor che come log eseguito/archiviato in `WorkoutSessionLog.metconLog`: `title`, `type`, `movements`, `roundsCompleted`, `partialReps`, `elapsedTimeSec`, `sensations`, `instructions?`, `rpe?`, `finishedBeforeCap?`, `targetRounds?`, `timeCapSec?`, `emomIntervalSec?`, `emomMode?`, `intervalSequence?`, `intervalState?`, `executionStatus?`, `completionRecord?`, `activeTimerStartedAt?`, `generationMetadata?`. |
| `MetconIntervalExecutionState` | `src/types/metconDomain.ts:316-328` | Stato runtime persistito di `interval`: `currentRound`, `currentStationId`, `currentStationOrder`, `currentStationRepetition`, `cursorIndex`, `phase`, `phaseRemainingSec`, `phaseDurationSec`, `phaseStartedAtMs?` (rimosso al salvataggio in `finishWorkout`), `stationResults[]` (status: `pending` \| `completed_by_timer` \| `confirmed_manual` \| `skipped`, `actualWorkSec?`, `completedAtMs?`), `totalRestSecExecuted?`. |
| `MetconCompletionRecord` | `src/types/metconDomain.ts:352-364` | Esito disaccoppiato timer vs completamento: `timerOutcome`, `completionState`, `evidenceKind`, `manualConfirmationApplied`, `confirmationRejectedReason?`, `roundsCompleted?`, `targetRounds?`, `partialReps?`, `finishedBeforeCap?`, `blockResults?`, `stationResults?`. |
| `WorkoutSessionLog` | `src/types/workout.ts:577-610` | Contenitore seduta: `durationSec` (durata totale da `startTime` a `endTime`), `exerciseLogs`, `metconLog?`, `cardioLog?`, `generalNotes?`, `totalActualRestSec`, `averageRestSec`, `restPeriods`, `heartRateData?`, `estimatedCaloriesKcal?`, `calorieSource?`. |

### 2.2 Distinzione semantica obbligatoria dei campi temporali e di esito

| Concetto | Campo canonico | Fonte nel codice | Note critiche |
|---|---|---|---|
| **1. Tempo trascorso durante il Metcon** | `metconLog.elapsedTimeSec` | `calorieCalculator.ts:305-356` (`resolveMetconElapsedSec`); finalizzato in `WorkoutContext.tsx:2595, 2616` | È il tempo effettivo del cronometro Metcon (con cap per formati limitati diversi da `free`). **Non** include il tempo speso prima/dopo il WOD nella seduta. |
| **2. Time cap prescritto** | `metconLog.timeCapSec` (effettivo via `resolveMetconTimeCapSec`) | `metconTiming.ts:638-680` | Per `for_time`: opzionale (nessun default 600s). Per `amrap`/`rounds_cap`: limite della finestra (fallback legacy 480s / 600s). Per `free`: sempre `undefined`. Per `interval`: derivato da `prescribedDurationSec` solo in `resolveMetconTimeCapSec`, ma **non** copiato in `timeCapSec` durante edit/reset. |
| **3. Durata prescritta del protocollo** | `emom`/`tabata`: derivata via `resolveEmomTimingForRuntime` / `getTabataTotalDurationSec`; `interval`: `plan.durationSummary.prescribedDurationSec`; `MetconConfig.durationSec`; movimento: `MetconMovementItem.durationSec` | `metconTiming.ts:650-662`, `workout.ts:344-345, 379` | Distinta dal tempo effettivamente eseguito. Per `interval` con stazioni a prescrizione `prescribedDurationSec` è `null` (durata non determinabile). |
| **4. Score For Time** | `metconLog.elapsedTimeSec` **se** `finishedBeforeCap === true` o `roundsCompleted >= targetRounds` (con `completionRecord.timerOutcome === 'protocol_finished'`); altrimenti risultato parziale `{roundsCompleted}/{targetRounds} giri` entro `timeCapSec` o tempo interrotto `elapsedTimeSec` | `MetconSection.tsx:616-639`, `:1151-1170`; `calorieCalculator.ts:380-394` | Nessun campo `scoreSec` separato è necessario: `elapsedTimeSec` al completamento dell'ultimo giro congela già lo score (`activeTimerStartedAt: undefined`). **Manca** invece un registro per-giro (split For Time). |
| **5. Durata complessiva della seduta** | `WorkoutSessionLog.durationSec` | `WorkoutContext.tsx:2527, 2537` (`Math.round((now - startTime) / 1000)`) | Include riscaldamento, attese pre-start, pause, transizioni e tempo post-WOD prima di premere "Termina e Salva". Nel retest: `0:42` è `durationSec`, mentre `0:03` è `metconLog.elapsedTimeSec`. |
| **6. Tempo di recupero o pause** | Pesi: `WorkoutSessionLog.totalActualRestSec`, `averageRestSec`, `restPeriods[]`; `interval`: `intervalState.totalRestSecExecuted`; EMOM: recupero implicito nella finestra; Tabata: 10s/ciclo | `workout.ts:596-598`, `metconDomain.ts:327` | Non esiste un campo di pause spontanee separate dal timer per `for_time`, `amrap`, `rounds_cap`, `free` (in pausa `activeTimerStartedAt` viene azzerato e `elapsedTimeSec` resta congelato). |

### 2.3 Flusso end-to-end dei dati Metcon

```text
Editor / Generatore / Scheda (MetconConfig)
   └─ movements[].note, instructions, timeCapSec, targetRounds, emomIntervalSec, emomMode, intervalSequence
        ↓ cloneMetconMovementItem (RoutineEditorModal.tsx:93-100) / toMetconResultLog (metconGenerator.ts:4973)
        ↓ cloneMovementItem (metconWorkspaceAdapter.ts:76-83) — preserva note e durationSec
ActiveWorkoutView.activeSession.metconLog (MetconResultLog)
   ├─ Esecuzione: MetconSection.tsx
   │    ├─ Aggiorna: elapsedTimeSec, roundsCompleted, partialReps, finishedBeforeCap,
   │    │            activeTimerStartedAt, completionRecord, intervalState, sensations
   │    └─ NON visualizza: movements[].note (visualizza solo instructions e sensations)
   ├─ Pre-salvataggio: ActiveWorkoutView.tsx:3748-3764
   │    └─ LEGGE SOLO: completedSets, totalSets, workoutDurationSec, totalActualRestSec, calorieEstimate
   │       (IGNORA metconLog!)
   ↓ finishWorkout (WorkoutContext.tsx:2513-2640)
   ├─ Finalizza activeTimerStartedAt -> undefined
   ├─ Finalizza elapsedTimeSec = resolveMetconElapsedSec(metconLog, now)
   ├─ Finalizza intervalState (rimuove phaseStartedAtMs)
   ├─ Calcola executionStatus & completionRecord (timerOutcome: 'interrupted' se in corso con progresso)
   ├─ Se executionStatus === 'planned' || 'skipped' → scarta metconLog (resolvedMetconLog = undefined)
   └─ Salva durationSec = Math.round((now - startTime) / 1000)
        ↓ localStorage (STORAGE_KEYS.SESSION_LOGS) & Backup V2 (BACKUP_SCHEMA_VERSION = 2)
WorkoutHistoryView.tsx
   ├─ Card seduta solo Metcon (righe 1347-1394):
   │    ├─ Durata = log.durationSec  (NON metconLog.elapsedTimeSec!)
   │    ├─ Giri chiusi / Stazioni = roundsCompleted (+partialReps) / stationResults
   │    └─ Formato = type.replace('_', ' ')
   ├─ Dettaglio espanso Metcon (righe 1824-1881):
   │    ├─ Intestazione = title + roundsCompleted (+partialReps) / stationResults
   │    ├─ Movimenti = m.name + formatMetconMovementMeta(m)  (OMETTE m.note!)
   │    ├─ Sensazioni = log.metconLog.sensations
   │    └─ OMETTE: elapsedTimeSec, timeCapSec, finishedBeforeCap, executionStatus,
   │               completionRecord, instructions, risultati per singola stazione interval
   └─ Statistiche (righe 513-873, 1964-2420) & PDF (pdfExport.ts:783-816, 1860-1877):
        ├─ KPI 2x2: Volume kg + serie, Tempo totale (session.durationSec), Riposo medio, Sedute
        ├─ Conditioning: Metcon & Circuiti (sessioni + somma grezza round o stazioni interval)
        └─ Classifica esercizi: SOLO exerciseLogs (0 esercizi per solo Metcon)
```

---

## 3. Analisi del riepilogo pre-salvataggio

### 3.1 Componenti coinvolti ed evidenza dal codice

- **Modale di conferma salvataggio:** `src/components/ActiveWorkoutView.tsx:3748-3764` (`ConfirmDialog` con `isOpen={showFinishConfirm}`).
  ```tsx
  description={
    <>
      Completate {completedSets} serie su {totalSets} in {formatSecs(workoutDurationSec)}.{' '}
      <span className="text-emerald-400 font-semibold">
        Riposo effettivo: {formatSecs(totalActualRestSec)}
      </span>
      {' · '}
      <span className="text-amber-400 font-semibold">
        ~{calorieEstimate.totalKcal} kcal stimate
      </span>
    </>
  }
  ```
- **Calcolo dei contatori:** `src/components/ActiveWorkoutView.tsx:1228-1233`:
  ```ts
  const totalSets = activeSession.exerciseLogs.reduce((acc, log) => acc + log.sets.length, 0);
  const completedSets = activeSession.exerciseLogs.reduce(
    (acc, log) => acc + log.sets.filter(s => s.completed).length,
    0
  );
  const workoutProgressPercent = totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0;
  ```
- **Barra sticky in testa alla seduta attiva:** `src/components/ActiveWorkoutView.tsx:1353-1355`:
  ```tsx
  <span className="text-[10px] font-mono text-zinc-500 shrink-0 tabular-nums">
    {completedSets}/{totalSets} · Rip. {formatSecs(totalActualRestSec)}
  </span>
  ```

### 3.2 Verifica specifica

| Domanda | Risposta verificata |
|---|---|
| Da quale oggetto legge? | Direttamente da `activeSession` (stato live aggiornato, **non** uno snapshot stantio). |
| Quali attività considera? | **Solo** `activeSession.exerciseLogs` (pesi/esercizi tradizionali) e la stima `calorieEstimate`. Ignora `metconLog` e `cardioLog`/`cardioLiveState` nel testo riepilogativo. |
| `metcon` viene ignorato? | **Sì** nel testo descrittivo e nella barra di progresso. Curiosamente `onConfirm` (`ActiveWorkoutView.tsx:3845-3849`) calcola già `hasExecutedMetcon`, ma **dopo** che l'utente ha premuto conferma, non per costruire il riepilogo! |
| Esiste già una rappresentazione separata? | **No.** |
| Discrepanza rispetto al report `"0 serie · 0 kg"` | La stringa esatta `"0 serie · 0 kg"` non è presente in `ActiveWorkoutView.tsx` né in `WorkoutHistoryView.tsx` (la più vicina è `0 kg · 0 serie` in `WorkoutHistoryView.tsx:1992` e `Completate 0 serie su 0 in ...` in `ActiveWorkoutView.tsx:3755`). La **causa di fondo** (riepilogo pre-salvataggio cieco al Metcon) è comunque **confermata dal codice**. |

### 3.3 Proposta di rappresentazione (senza forzare serie/kg)

Usare lo stato live già calcolato con `resolveMetconElapsedSec(activeSession.metconLog, now)`, `resolveMetconExecutionStatus(activeSession.metconLog, now)` e `getIntervalMetconStationMetrics(activeSession.metconLog)`:

- **Se solo Metcon** (`totalSets === 0 && activeSession.metconLog`): sostituire la frase `"Completate 0 serie su 0..."` con una riga dedicata al Metcon (formato, stato completato/parziale/non avviato, score o risultato pertinente, tempo Metcon **distinto** dalla durata totale della seduta, kcal stimate). Esempio For Time completato: `For Time completato · Score 0:03 (3/3 giri) · Durata seduta 0:42 · ~X kcal stimate`.
- **Se seduta mista** (`totalSets > 0 && hasExecutedMetcon`): mantenere la riga serie pesi e aggiungere una seconda riga compatta dedicata al Metcon.
- **Se Metcon `planned` / non avviato:** avvisare esplicitamente che il Metcon non è stato avviato e non verrà archiviato (coerente con `WorkoutContext.tsx:2623-2639`).
- **Non inventare uno score** quando il protocollo non lo prevede (es. `emom`, `tabata`, `free`, `interval`).

---

## 4. Analisi dello storico e dettaglio

### 4.1 Componenti responsabili ed evidenza dal codice

| Elemento | File e righe | Cosa legge attualmente | Cosa manca / è errato |
|---|---|---|---|
| Header card seduta | `WorkoutHistoryView.tsx:1256-1286` | `log.routineTitle`, `dateText`, `log.durationSec`, `sessionCaloriesKcal`, `log.exerciseLogs.length` (solo se non pureCardio/pureMetcon), `cardioEquipmentName` | Correttamente usa `log.durationSec` per la seduta, ma non segnala formato/stato Metcon se seduta mista. |
| Riga metriche card — **solo Metcon** | `WorkoutHistoryView.tsx:1347-1394` | Col 1 `Durata`: `log.durationSec`. Col 2 `Giri chiusi` (o `Stazioni` per `interval`): `roundsCompleted (+partialReps)` / `completed/total`. Col 3 `Formato`: `type.replace('_', ' ')`. | **BUG DIMOSTRATO:** non espone `metconLog.elapsedTimeSec` (né lo score For Time). Un utente vede solo `0:42` (`durationSec`) senza alcun riferimento a `0:03` (`elapsedTimeSec`). Non espone lo stato (completato/parziale/time cap). |
| Riga metriche card — **mista** | `WorkoutHistoryView.tsx:1396-1567` | Solo `Volume`, `Serie`, `Riposo`. Se una sessione ha `exerciseLogs.length > 0` (anche con 0 serie completate) o cardio + Metcon, cade qui e mostra `0 kg` / `0` / `0m`. | Non mostra la presenza né il risultato del Metcon nelle card miste (la condizione `isPureMetcon` a riga 1173 è vera **solo** se `exerciseLogs.length === 0 && !hasExecutedCardio`). |
| Dettaglio espanso Metcon | `WorkoutHistoryView.tsx:1824-1881` | Titolo `Metcon · {title}`, conteggio giri/stazioni in alto a destra, elenco `movements` (`m.name` + `formatMetconMovementMeta(m)`), `sensations`. | **BUG DIMOSTRATO:** non mostra `elapsedTimeSec`, `timeCapSec`, `finishedBeforeCap`, `executionStatus`, `completionRecord.timerOutcome`/`completionState`/`evidenceKind`, `instructions`, `m.note`, né il dettaglio delle singole stazioni `interval`. |
| Note generali seduta | `WorkoutHistoryView.tsx:1943-1948` | `log.generalNotes` | Ok, ma separate dalle note Metcon. |
| Eliminazione seduta | `WorkoutHistoryView.tsx:2452-2455` | `sessionToDelete.durationSec` | Corretto (durata della seduta). |
| Provenienza `"Tempo"` / `"0:42"` | `WorkoutHistoryView.tsx:1263`, `:1352`, `:2016` | **Unicamente `WorkoutSessionLog.durationSec`** | Confermato: `log.metconLog.elapsedTimeSec` non compare **mai** in `WorkoutHistoryView.tsx` (verifica `grep` eseguita: 0 occorrenze). La parola `"Tempo"` esatta nel dettaglio non compare nel codice attuale (etichetta reale: `"Durata"` nella card, `"Tempo totale"` nelle statistiche). |

### 4.2 Matrice di visualizzazione raccomandata per protocollo (solo dati già disponibili)

| Protocollo | Dati realmente disponibili oggi in `MetconResultLog` | Visualizzazione corretta in storico | Limiti attuali del modello (non inventare!) |
|---|---|---|---|
| **FOR TIME** | `elapsedTimeSec`, `roundsCompleted`, `targetRounds?`, `timeCapSec?`, `finishedBeforeCap?`, `executionStatus`, `completionRecord` | **Score temporale** (`elapsedTimeSec`) se completato (`finishedBeforeCap` o `roundsCompleted >= targetRounds`); giri `roundsCompleted/targetRounds`; badge stato (`Completato` / `Time Cap` / `Interrotto` / `Parziale`); `timeCapSec` se presente; **etichetta separata** per durata totale seduta (`session.durationSec`). | Nessun campo split per giro (`splitTimesSec[]`). Non dedurre pause interne. |
| **AMRAP** | `elapsedTimeSec`, `timeCapSec` (eff. 480s legacy fallback), `roundsCompleted`, `partialReps`, `executionStatus`, `completionRecord` | `roundsCompleted giri (+partialReps rip)` • Durata effettiva `elapsedTimeSec` / Time cap `timeCapSec` • Stato (`Completato` / `Interrotto` / `Conferma manuale`). | **Non introdurre `totalReps` adesso:** vedi rischio sotto (movimenti in metri/cal/sec o unità miste o `repsNum` assente impediscono la somma universale). |
| **ROUNDS CAP** | `roundsCompleted`, `targetRounds?`, `partialReps`, `elapsedTimeSec`, `timeCapSec` (eff. 600s legacy fallback), `finishedBeforeCap?`, `completionRecord` | Giri completati (`roundsCompleted` vs `targetRounds` se definito, `+partialReps`) • Tempo trascorso `elapsedTimeSec` / Finestra `timeCapSec` • Stato (`Completato` / `Target non definito` / `Parziale` / `Interrotto`). | Nessun dettaglio split per giro. |
| **EMOM** | `emomIntervalSec`, `emomMode?`, `targetRounds?`, `movements.length`, `elapsedTimeSec`, `completionRecord` (`evidenceKind`, `timerOutcome`) | Configurazione (`emomIntervalSec`, modalità alternata/tutti, intervalli previsti via `resolveEmomTimingForRuntime`) • Tempo trascorso `elapsedTimeSec` / Durata prevista • Esito (`Timer terminato — da verificare` vs `Confermato manualmente` vs `Interrotto`). | **Limite noto:** il modello attuale **non** registra per ogni intervallo se è stato completato, saltato (`handleSkipToNextEmomInterval` avanza solo `elapsedTimeSec` a `MetconSection.tsx:522`!) o perso. Non mostrare un conteggio "intervalli completati" spacciandolo per misurato! |
| **TABATA** | `targetRounds` (default 8), `elapsedTimeSec`, durata prescritta (20s/10s × round), `completionRecord` | Cicli/round previsti vs durata effettiva `elapsedTimeSec` / prescritta • Stato finale (`Confermato manualmente` / `Timer terminato — da verificare` / `Interrotto`). | Non registra le ripetizioni per singolo ciclo Tabata né distingue cicli effettivamente eseguiti da tempo solo trascorso. |
| **FREE** | `elapsedTimeSec`, `roundsCompleted`, `partialReps`, `sensations`, `executionStatus`, `completionRecord` | Tempo trascorso `elapsedTimeSec` • Giri/reps solo se `> 0` • Stato sessione (`Parziale` / `Interrotto` / `Conferma manuale`) • Note/sensazioni. | Nessun target temporale o di giri prescritto: non inventare cap né percentuali di completamento. |
| **INTERVAL** | `intervalSequence`, `intervalState` (`stationResults[]`, `phase`, `totalRestSecExecuted`), `elapsedTimeSec`, `completionRecord.stationResults?` | Durata prescritta (solo se determinabile, altrimenti `Non determinabile` per stazioni a prescrizione) • Tempo effettivo `elapsedTimeSec` • Stazioni `completed/total` + `skipped` + `pending` • Eventuale dettaglio per stazione (`status`, `actualWorkSec` se finito `> 0`, `totalRestSecExecuted` se `> 0`). | Non stimare la durata di stazioni a prescrizione (`reps`/`cal`/`m`). |

### 4.3 Nota specifica su `totalReps` AMRAP

Non è sempre semanticamente valido derivare `totalReps` da `roundsCompleted`, `partialReps` e `movements`:
- alcuni movimenti sono prescritti in `metri`, `calorie`, `secondi` o `minuti` (non sommabili con `ripetizioni`);
- alcuni movimenti legacy possono avere `repsNum` assente o `repsOrDist` testuale non univoco;
- i movimenti `unilateral`/`alternating` potrebbero avere semantica per lato vs totale non omogenea sui record legacy.

Pertanto `totalReps` deve restare in **P2** e solo con predicato esplicito che restituisca `null` quando non tutti i movimenti sono omogenei in `ripetizioni`.

---

## 5. Analisi delle note dei movimenti

### 5.1 Percorso completo del campo `MetconMovementItem.note`

| Fase | File e righe | Comportamento verificato |
|---|---|---|
| Definizione tipo | `src/types/workout.ts:346` | `note?: string;` presente su `MetconMovementItem`. |
| Generazione | `src/utils/metconGenerator.ts:425` | `note: candidate.note` popolato nella generazione. |
| Editor | `src/components/metconWorkspace/MetconEditorMovementRow.tsx:354-364` | Input collegato a `movement.note ?? ''` (`onUpdate(index, { note: e.target.value })`). |
| Normalizzazione editor | `src/components/metconWorkspace/metconEditorUtils.ts:779-780` | Elimina `note` solo se stringa vuota/soli spazi (`trim() === ''`). Comportamento corretto. |
| Anteprima genera | `src/components/metconWorkspace/MetconGeneratePanel.tsx:221-223` | **Visualizzata** (`{item.note && ...}`). |
| Clonazione workspace | `src/utils/metconWorkspaceAdapter.ts:76-83` | `...item` **preserva `note`**. |
| Clonazione routine | `src/components/RoutineEditorModal.tsx:93-100` | `...item` **preserva `note`**. |
| Esecuzione live | `src/components/MetconSection.tsx:1540-1565`, `:1935-1942`, `:2178-2187` | **NON visualizzata** in nessuna vista (usa solo `formatMetconMovementMeta`, che non legge `note`, vedi `metconTiming.ts:694-701`). |
| Salvataggio & Storage | `src/context/WorkoutContext.tsx:2614-2638`, `:542` | Spread `...metconBase` **preserva `movements[].note`** in `localStorage`. |
| Backup V2 | `src/utils/backupService.ts:733-784` | `validateMetconMovements` non scarta `m.note` (ma non ne valida il tipo stringa); JSON export/import (`cloneData`) lo preserva. |
| Storico | `src/components/WorkoutHistoryView.tsx:1859-1873` | **NON visualizzata** (renderizza solo `m.name` e `formatMetconMovementMeta(m, { calorieUnit: 'kcal' })`). |

### 5.2 Distinzione delle tre categorie di note

| Campo | Semantica corretta | Stato in Editor | Stato in Esecuzione (`MetconSection`) | Stato in Storico (`WorkoutHistoryView`) |
|---|---|---|---|---|
| `metconLog.instructions` | Note/istruzioni generali del circuito (pianificazione / template) | Sì (`MetconEditorPanel.tsx:442`) | Sì (`MetconSection.tsx:2191-2196`, `"Note circuito:"`) | **Assente** |
| `metconLog.sensations` | Nota del risultato/esecuzione scritta dall'atleta | N/A (runtime) | Sì (`MetconSection.tsx:2199-2211`) | Sì (`WorkoutHistoryView.tsx:1875-1879`) |
| `metconLog.movements[].note` | Nota specifica del singolo movimento (tecnica, scaling, variante) | Sì (`MetconEditorMovementRow.tsx:354-364`) | **Assente** | **Assente** |

### 5.3 Punto minimo di correzione

**Nessuna modifica alla persistenza è necessaria**: i dati sono già salvati. Basta renderizzare `m.note` come sottotitolo compatto sotto la riga del movimento in `WorkoutHistoryView.tsx:1862-1871` (e, opzionalmente come miglioramento separato di coerenza in P1, anche nelle liste movimenti di `MetconSection.tsx`), più mostrare `log.metconLog.instructions` con etichetta distinta da `log.metconLog.sensations` nel dettaglio storico (`WorkoutHistoryView.tsx:1875`).

---

## 6. Analisi delle statistiche

### 6.1 Comportamento attuale verificato

In `src/components/WorkoutHistoryView.tsx:513-873` (specchiato in `src/utils/pdfExport.ts:783-816`, `:1860-1877`):

1. **Sedute analizzate (`sessionsCount`):** conta tutte le `displayedSessions` (include correttamente la seduta solo Metcon → `1 seduta`).
2. **Volume sollevato & serie (`volumeSummary.verifiedVolumeKg`, `totalSetsCompleted`):** legge esclusivamente `s.exerciseLogs` → per solo Metcon mostra `0 kg · 0 serie`. **Semanticamente corretto** non sommare giri Metcon alle serie o ai kg dei pesi, ma manca un contesto testuale quando le sedute sono solo Metcon/Cardio (altrimenti `0 kg · 0 serie` sembra un errore).
3. **Tempo totale (`totalDurationSec`, `avgDurationMin`):** somma `s.durationSec` (durata seduta intera, non `metconLog.elapsedTimeSec`).
4. **Conditioning & Telemetria → Metcon & Circuiti (`lines 568-580`, `2119-2154`):**
   - **Già separato** dalle metriche tradizionali dei pesi!
   - Conta `metconSessionsCount`, `intervalMetconSessionsCount`, `intervalStationsCompleted`, `intervalStationsTotal` e `totalMetconRounds`.
   - **Limiti dimostrati:**
     - Somma `roundsCompleted` di protocolli incompatibili (`for_time` + `amrap` + `rounds_cap` + `emom` + `tabata` + `free`) in un unico numero `round` (`1 giro Metcon` nel retest può significare 1 round For Time, 1 round AMRAP, 1 minuto EMOM o 1 ciclo Tabata).
     - Non accumula né visualizza `metconLog.elapsedTimeSec` (tempo Metcon effettivo).
     - Non espone il conteggio per formato (es. `1 For Time · 2 AMRAP · 1 Interval`).
     - Non distingue sessioni Metcon completate da parziali/interrotte.
5. **Carichi & Volume per Esercizio (`totalExerciseBucketsCount`, `lines 2185-2214`):** conta esclusivamente i bucket da `s.exerciseLogs` (`0 esercizi` per solo Metcon). **Semanticamente corretto** non trasformare automaticamente i movimenti Metcon in esercizi di forza tradizionali, ma il sottotitolo `"Nessun esercizio registrato con i filtri selezionati."` (riga 2201) risulta fuorviante quando la seduta contiene un Metcon.

### 6.2 Separazione semantica raccomandata (senza KPI arbitrari)

- **Allenamento con pesi / forza:** volume verificato (`kg` e `kg/lato` separati), serie completate, esercizi distinti (solo da `exerciseLogs`).
- **Metcon & Condizionamento (sezione dedicata già esistente, da affinare in P1):**
  - numero sessioni Metcon (completate vs parziali/interrotte);
  - tempo Metcon effettivo totale (somma di `elapsedTimeSec` finiti e `> 0`), distinto dal `Tempo totale` sedute (`session.durationSec`);
  - breakdown per protocollo (`For Time`, `AMRAP`, `Rounds Cap`, `EMOM`, `Tabata`, `Libero`, `Interval`) anziché sommare indiscriminatamente i `round` tra formati diversi;
  - stazioni `Interval` (`completed/total`, `skipped`).
- **Nessuna somma** tra giri Metcon e serie tradizionali; **nessuna conversione** di movimenti Metcon in `exerciseLogs`.

---

## 7. Compatibilità e persistenza

| Aspetto | Verifica nel codice | Esito |
|---|---|---|
| Persistenza `sessionLogs` | `WorkoutContext.tsx:542` (`safeSetJson(STORAGE_KEYS.SESSION_LOGS, sessionLogs)`) | Serializzazione JSON integrale di `metconLog` (inclusi `elapsedTimeSec`, `timeCapSec`, `finishedBeforeCap`, `executionStatus`, `completionRecord`, `instructions`, `sensations`, `movements[].note`, `intervalSequence`, `intervalState`). |
| Finalizzazione in `finishWorkout` | `WorkoutContext.tsx:2591-2640` | Rimuove campi transitori (`activeTimerStartedAt`, `phaseStartedAtMs`), salva `elapsedTimeSec = resolveMetconElapsedSec(metconLog, now)`, `executionStatus`, `completionRecord`. Se `planned` o `skipped`, non archivia `metconLog`. |
| Compatibilità record storici (legacy) | `MetconResultLog` ha molti campi opzionali (`executionStatus?`, `completionRecord?`, `instructions?`, `finishedBeforeCap?`, `note?`) | La UI deve applicare fallback espliciti senza inventare dati (es. `elapsedTimeSec` presente e finito -> mostrarlo; assente/non valido -> `—` o omettere; `completionRecord` assente -> non inventare `timerOutcome`). |
| Compatibilità Backup V2 | `backupService.ts:83` (`BACKUP_SCHEMA_VERSION = 2`), `:733-784`, `:1711-1790` | **Nessun cambio necessario a `BACKUP_SCHEMA_VERSION`**. Valida già `elapsedTimeSec`, `roundsCompleted`, `partialReps`, `emomIntervalSec`, `emomMode`, `intervalSequence`, `intervalState`, `completionRecord`, `instructions`, `sensations`. Nota minore: `validateMetconMovements` non controlla il tipo di `m.note` (lo preserva passivamente come proprietà JSON; un futuro hardening opzionale può verificare `m.note === undefined || typeof m.note === 'string'`, fuori scope P0). |
| Rischio migrazioni | Nessun nuovo campo persistito richiesto per P0 e P1 | **Zero migrazioni richieste.** |

---

## 8. Matrice P0 / P1 / P2

| ID | Priorità | Problema | Causa individuata | File coinvolti | Dati già disponibili | Nuovi campi | Impatto persistenza | Test necessari | Rischio regressione | Dipendenze |
|---|---|---|---|---|---|---|---|---|---|---|
| **MR-P0-1** | **P0** | Dettaglio storico e card solo Metcon non mostrano lo score For Time (`elapsedTimeSec`) né distinguono chiaramente durata seduta vs durata/score Metcon | `WorkoutHistoryView.tsx:1352` stampa solo `log.durationSec`; `WorkoutHistoryView.tsx:1824-1881` non legge `elapsedTimeSec`, `timeCapSec`, `finishedBeforeCap`, `completionRecord` | `src/components/WorkoutHistoryView.tsx` (eventuale helper puro condiviso se opportuno, es. in `src/utils/metconTiming.ts`) | `elapsedTimeSec`, `timeCapSec`, `targetRounds`, `roundsCompleted`, `partialReps`, `finishedBeforeCap`, `executionStatus`, `completionRecord` | Nessuno | Nessuno | Test rendering card e dettaglio per For Time completato (es. 0:03 vs seduta 0:42), For Time cap/interrotto, e fallback legacy | Basso | Nessuna |
| **MR-P0-2** | **P0** | Riepilogo pre-salvataggio ignora la presenza del Metcon (`Completate 0 serie su 0...`) | `ActiveWorkoutView.tsx:3753-3763` e `:1353-1355` leggono solo `completedSets`/`totalSets` da `exerciseLogs` | `src/components/ActiveWorkoutView.tsx` | `activeSession.metconLog`, `resolveMetconElapsedSec`, `resolveMetconExecutionStatus`, `getIntervalMetconStationMetrics` | Nessuno | Nessuno | Test pre-save solo Metcon (For Time/AMRAP/Interval/non avviato) e seduta mista pesi+Metcon | Basso | Coerenza formattazione con MR-P0-1 |
| **MR-P0-3** | **P0** | Note dei singoli movimenti (`m.note`) e `instructions` non visibili nello storico | `WorkoutHistoryView.tsx:1859-1880` renderizza solo `m.name`, `formatMetconMovementMeta` e `sensations` | `src/components/WorkoutHistoryView.tsx` | `metconLog.movements[].note`, `metconLog.instructions`, `metconLog.sensations` | Nessuno | Nessuno | Test presenza e distinzione visiva di `instructions`, `sensations` e `m.note` (e assenza pulita quando vuote) | Minimo | Nessuna |
| **MR-P0-4** | **P0** | Stato finale del Metcon (completato / parziale / time cap / interrotto / conferma manuale) invisibile nello storico | `WorkoutHistoryView.tsx:1347-1394`, `:1824-1881` non leggono `executionStatus` / `completionRecord` | `src/components/WorkoutHistoryView.tsx` | `executionStatus`, `completionRecord`, `finishedBeforeCap` | Nessuno | Nessuno | Test tutti i `timerOutcome` / `evidenceKind` / record legacy senza `completionRecord` | Basso | MR-P0-1 |
| **MR-P1-1** | **P1** | Visualizzazione specifica e coerente per tutti i 7 protocolli in storico (inclusi dettagli stazioni `interval`, distinzione prescritto vs effettivo vs cap) e card miste | Solo ramo `isPureMetcon` dedicato; `interval` mostra solo il conteggio aggregato `done/total` | `src/components/WorkoutHistoryView.tsx` (e opz. `src/components/MetconSection.tsx` per `m.note` in esecuzione) | Tutti i campi già in `MetconResultLog` e `intervalState.stationResults` | Nessuno | Nessuno | Test matrix completa sui 7 protocolli e card mista pesi+Metcon | Medio | MR-P0-1..4 |
| **MR-P1-2** | **P1** | Statistiche sommano `round` tra formati incompatibili, non mostrano tempo Metcon (`elapsedTimeSec`), copy `0 esercizi`/`0 kg · 0 serie` fuorviante su sedute solo Metcon | `WorkoutHistoryView.tsx:568-580`, `:1992`, `:2119-2154`, `:2201` e `pdfExport.ts:783-816`, `:1860-1877` | `src/components/WorkoutHistoryView.tsx`, `src/utils/pdfExport.ts` | `metconLog.type`, `elapsedTimeSec`, `roundsCompleted`, `intervalState` | Nessuno | Nessuno | Test statistiche solo Metcon, miste e multi-formato (For Time + AMRAP + Interval) | Medio | MR-P0-1 |
| **MR-P2-1** | **P2** | Derivazione `totalReps` AMRAP | Non sempre semanticamente valida con unità miste/tempo/metri/cal | Helper dominio puro + storico | `roundsCompleted`, `partialReps`, `movements[]` | Nessuno (derivato o `null`) | Nessuno | Unit test unità omogenee vs miste/mancanti | Basso | Decisione prodotto |
| **MR-P2-2** | **P2** | RPE strutturato Metcon | Campo `rpe?: number` esiste già in `MetconResultLog` (`workout.ts:476`), ma non è esposto in UI/validazione backup | `MetconSection`, `backupService`, `WorkoutHistoryView` | `rpe?` già nel tipo | Verifica range e UI | Validazione backup (no bump schema se opzionale) | Round-trip & validazione range | Medio | Decisione prodotto |
| **MR-P2-3** | **P2** | Carico reale distinto dal carico prescritto | `MetconMovementItem.weightKg` è solo prescritto | Tipi + UI esecuzione + backup + storico | Solo prescritto | Sì (nuovi campi espliciti) | Sì (compatibilità legacy obbligatoria) | Round-trip & legacy | Alto | Fase dedicata |
| **MR-P2-4** | **P2** | Split per giro For Time | Solo tempo finale salvato | Tipi + `MetconSection` + backup + storico | Solo `elapsedTimeSec` finale | Sì (`roundSplitsSec?`) | Sì (compatibilità legacy) | Timer pause/resume/reset + round-trip | Alto | Fase dedicata |
| **MR-P2-5** | **P2** | Registro intervalli EMOM completati / saltati / persi | `handleSkipToNextEmomInterval` (`MetconSection.tsx:522`) sposta solo `elapsedTimeSec` | Tipi + `MetconSection` + backup + storico | Solo `elapsedTimeSec` + `completionRecord` | Sì (`emomIntervalResults?`) | Sì (compatibilità legacy) | Skip/timeout/pause/round-trip | Alto | Fase dedicata |

---

## 9. Roadmap incrementale

1. **Fase P0 (`METCON-RESULTS-1` — Scope UI puro, zero persistenza):**
   - Introdurre un piccolo formatter puro condiviso (solo se evita duplicazioni tra pre-salvataggio e storico) per leggere stato/score/tempo/note di `MetconResultLog` senza mai confondere `session.durationSec` con `metconLog.elapsedTimeSec`.
   - Aggiornare `ActiveWorkoutView.tsx` (modale di conferma pre-salvataggio e indicatore compatto).
   - Aggiornare `WorkoutHistoryView.tsx` (card solo Metcon, dettaglio espanso con score/durata Metcon/stato/cap/`instructions`/`m.note`).
   - Nessun cambio a `WorkoutContext.tsx`, `intervalEngine.ts`, `backupService.ts`, tipi o generatore.
2. **Fase P1 (`METCON-RESULTS-2` — Chiarezza protocolli, card miste e statistiche):**
   - Card miste pesi+Metcon con riga/badge Metcon dedicato.
   - Dettaglio per-stazione `interval` nello storico e visualizzazione `m.note` anche in `MetconSection.tsx`.
   - Separazione breakdown per formato e tempo Metcon effettivo in `WorkoutHistoryView.tsx` e `pdfExport.ts`, più copy contestuale quando una vista contiene solo sedute Metcon.
3. **Fase P2 (valutazione separata previa approvazione):** `totalReps` AMRAP condizionale, `rpe` strutturato, split For Time, registro intervalli EMOM, carico reale vs prescritto.

---

## 10. Test di accettazione proposti (per P0)

1. **For Time completato (score 0:03, seduta 0:42):** pre-salvataggio mostra score `0:03`, stato completato e durata seduta `0:42` distinti; storico (card + dettaglio) espone `0:03` come risultato For Time e `42s` come durata della seduta senza sovrapporli.
2. **For Time con time cap raggiunto / interrotto:** mostra giri `k/N`, tempo `elapsedTimeSec`, badge stato coerente (`Time Cap` o `Interrotto`), mai `"Completato"`.
3. **Seduta solo Metcon nel pre-salvataggio:** non mostra `"Completate 0 serie su 0"`; mostra il riepilogo del protocollo Metcon e kcal stimate.
4. **Seduta mista (pesi + Metcon) nel pre-salvataggio:** mostra sia serie completate pesi sia stato/risultato Metcon separati.
5. **Metcon `planned` mai avviato nel pre-salvataggio:** informa che il Metcon non sarà archiviato perché non avviato (coerente con `WorkoutContext.tsx:2623`).
6. **Note nello storico:** una sessione con `instructions`, `sensations` e `movements[].note` diversi li mostra tutti e tre con ruoli ed etichette chiaramente distinti; se vuoti non lascia righe vuote o placeholder.
7. **Legacy senza `completionRecord` / `executionStatus`:** non genera crash e non inventa esiti o timestamp.
8. **Assenza di regressioni:** invariati `durationSec`, calcolo volume pesi/PR/S1-S2-S3, reset atomico, guardrail di stato, validazione numerica e Backup V2.

---

## 11. Rischi e dipendenze

- **Rischio basso (P0):** interventi puramente read-only sulla presentazione di campi già persistiti (`WorkoutHistoryView.tsx`, `ActiveWorkoutView.tsx`).
- **Attenzione su card `AMRAP` / `ROUNDS CAP` legacy:** `resolveMetconTimeCapSec()` applica default legacy (`480s` / `600s`) se `timeCapSec` manca; quando si visualizza un cap legacy non esplicito conviene non presentarlo come dato misurato se `timeCapSec` era assente.
- **Attenzione su `INTERVAL` non determinabile:** se `prescribedDurationSec === null` (stazioni a prescrizione), mostrare `"Durata prescritta n/d"` anziché `0:00`.
- **Attenzione su `EMOM` e `TABATA`:** evitare etichette che suggeriscano completamento oggettivo quando `completionRecord.evidenceKind !== 'user_confirmed'`.
- **Discrepanza testuale da verificare:** nel retest erano riportate le stringhe `"0 serie · 0 kg"` e `"Tempo 0:42"`; nel codice corrente le etichette reali trovate sono `Completate 0 serie su 0 in ...` / `0 kg · 0 serie` e `Durata` / `Tempo totale`. Se lo screenshot del retest proveniva da una build o schermata diversa non presente in questo snapshot, segnalarlo prima di chiudere il copy P0.
- **File protetti rispettati:** nessuna dipendenza da modifiche a `src/utils/intervalEngine.ts`, generatore METCON, catalogo esercizi, Snapshot S1-R, Backup V2 o progressione Tidow.

---

## 12. Decisioni richieste all'utente

Prima di redigere e avviare il prompt esecutivo `METCON-RESULTS-1` (P0), confermare:

1. **Formato temporale coerente nel riepilogo e nello storico Metcon:** preferisci il formato cronometrico `M:SS` (es. `0:03`, `4:15`) per gli **score / tempi Metcon** (mantenendo `42s` / `1m 05s` per la durata seduta), oppure `M:SS` su entrambi?
2. **Card seduta solo Metcon (`WorkoutHistoryView`):** nelle 3 colonne principali preferisci `Score/Tempo Metcon | Giri/Stazioni | Formato` (spostando la durata totale seduta nella sottotitolo header `date · 42s · ~X kcal`, dove è già presente!) così da eliminare ogni ambiguità tra `0:03` e `0:42`?
3. **Note movimenti in esecuzione (`MetconSection.tsx`):** preferisci mantenerle fuori da P0 (solo nello storico in `METCON-RESULTS-1` per scope minimo) e portarle in esecuzione in P1, oppure includere la visualizzazione di `m.note` anche in `MetconSection.tsx`?
4. **Conferma screenshot/stringhe:** puoi confermare se `"0 serie · 0 kg"` e `"Tempo 0:42"` si riferivano al modale `"Ottimo lavoro!"` e alla card/dettaglio di `WorkoutHistoryView` (o se esiste un altro punto dell'app che li mostrava)?
5. **Approvazione perimetro P0:** confermi di procedere solo con P0 (`MR-P0-1..4`) lasciando P1 (breakdown statistiche + PDF + card miste) e P2 a fasi successive?

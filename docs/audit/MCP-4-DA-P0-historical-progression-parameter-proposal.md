# MCP-4-DA-P0 — Proposta di Parametrizzazione e Decisione della Progressione Storica METCON (`D3`)

**Progetto:** IronTrack — METCON Engine  
**Fase:** `M.4.3.4-MCP-4-DA-P0`  
**Modalità:** `STRICT READ-ONLY — ARCHITECTURAL / PRODUCT DECISION DESIGN`  
**Workspace verificato:** `/app/applet`  
**Baseline GitHub dichiarata:** `32263458c900d3395fa9d3962e8709e801b466dc` *(Nota: `.git` non presente nella root del workspace ispezionato; baseline verificata direttamente sui file su disco)*  
**Stato documento:** `PROPOSED / AWAITING PRODUCT APPROVAL` — **Nessuna modifica al codice autorizzata**

> **Legenda epistemica obbligatoria:**  
> - **APPROVATO:** decisione già confermata dall'utente e non riapribile in questa fase.  
> - **IMPLEMENTATO:** comportamento effettivamente presente nel codice su disco.  
> - **VERIFICATO:** fatto controllato tramite lettura diretta dei file o esecuzione read-only.  
> - **PROPOSTO:** soluzione tecnica suggerita in questo documento, non ancora approvata.  
> - **DA APPROVARE:** parametro numerico, soglia o scelta di prodotto sottoposta a decisione esplicita prima di `MCP-4`.  
> - **NON DETERMINATO:** informazione non ricavabile dai dati o dal codice corrente.

---

## 1. Sommario esecutivo

Con la chiusura della fase `MCP-3` (inclusa `MCP-3-F`), IronTrack applica in modo deterministico il tetto iniziale di **`35 minuti` (`2100s`)** al solo blocco METCON generato (`METCON_INITIAL_MAX_DURATION_MIN = 35`), mantenendo la separazione semantica tra durata richiesta, prescritta, stimata (`null`), time cap e durata effettiva, ma **non** dispone ancora di alcuna regola approvata né di alcun modulo che sblocchi soglie superiori sulla base dello storico (`D3`).

L'ispezione diretta del repository evidenzia che lo storico (`sessionLogs: WorkoutSessionLog[]`) presenta fonti affidabili recenti introdotte dai contratti `R3`/`R4` (`MetconCompletionRecord`, `intervalState.stationResults`, `semanticSnapshot`), ma anche **quattro criticità strutturali** che renderebbero pericolosa qualsiasi progressione automatica ingenua:

1. **Record legacy senza `completionRecord` (`S2` / pre-R3):** in `extractExecutedMetcon()` (`src/utils/metconContextAnalyzer.ts:1144-1151`), se `executionStatus` manca, un METCON viene considerato `'completed'` semplicemente quando `finishedBeforeCap || session.completed === true`. Poiché `finishWorkout()` imposta sempre `session.completed = true` (`src/context/WorkoutContext.tsx:2512`), i record legacy e i backup V1 migrati rischierebbero falsi sblocchi immediati.
2. **Asimmetria di `resolveCompletionOutcome` su EMOM/Tabata (`VERIFICATO`):** in `resolveMetconCompletionRecord()` (`src/utils/calorieCalculator.ts:575-592`), per `emom` e `tabata` non viene passato `targetRounds`; pertanto `resolveCompletionOutcome()` (`src/utils/metconDomainContracts.ts:981-988`) **non può mai emettere `evidenceKind: 'objective_complete'`** per `emom`, producendo al massimo `'user_confirmed'` (o `'insufficient_evidence'`/`'unverified'` senza conferma manuale). Richiedere globalmente `objective_complete` escluderebbe il 100% degli EMOM.
3. **Vulnerabilità di manipolazione/timer e gap di provenienza (`VERIFICATO`):**
   - `MetconSection.tsx:504-538` consente il salto rapido tra intervalli EMOM (`handleSkipToNextEmomInterval`), portando `elapsedTimeSec` fino a `totalDurationSec` e facendo scattare `protocol_finished` in pochi secondi reali;
   - `MetconSection.tsx:591-630` consente di registrare round `for_time` in tempi irrealistici;
   - `resolveMetconElapsedSec()` (`src/utils/calorieCalculator.ts:345-355`) **non limita** `for_time` senza `timeCapSec`, `free`, né `interval` non deterministico (`prescribedDurationSec === null`), consentendo accumuli anomali se il timer resta aperto;
   - né `WorkoutSessionLog` né `MetconResultLog` persistono oggi un flag di importazione da backup (`isImported`) né un campo strutturato `originKind` / `externalWodId` per i WOD predefiniti (`64` WOD tra Navy SEAL e CrossFit).
4. **`WorkoutSessionLog.durationSec` copre l'intera seduta (`VERIFICATO`):** include riscaldamento, forza, recuperi, cardio e pause (`src/context/WorkoutContext.tsx:2501, 2511`) ed è quindi inutilizzabile come durata del blocco METCON.

**Proposta centrale (`D3-CONF-v1` — `PROPOSTO` / `DA APPROVARE`):**  
Adottare una **macchina a stati deterministica a replay cronologico a gradini discreti (Step-Wise Gated Progression con isteresi asimmetrica)**:
- Baseline: **`35 min` (`2100s`)** (**APPROVATO**); passo fisso **`Δ = +5 min` (`+300s`)** (**PROPOSTO**); tetto massimo automatico **`60 min` (`3600s`)** (**DA APPROVARE**).
- Sblocco del gradino successivo solo dopo **`K = 3` evidenze qualificate in giorni di calendario distinti** entro una finestra mobile di **`W_days = 56` giorni**, ciascuna con durata METCON dimostrata **`>= (C - 5) min`** (almeno `30'` per passare da `35'` a `40'`, almeno `35'` per `40' -> 45'`, ecc.).
- Regole specifiche per formato (`amrap`, `for_time`, `emom`, `interval`, `rounds_cap`), esclusione rigida di `planned`, `skipped`, `free`, `tabata`, record legacy privi di `completionRecord`, snapshot `S3`, e blocchi con anomalie temporali (`wallSpanSec < elapsed * 0.85` contro fast-forward EMOM, timer aperto `> 7200s`, 0 lavoro su AMRAP).
- **Regressione con isteresi asimmetrica:** 1 fallimento isolato non penalizza; **`2` fallimenti su tentativi sostenuti (`>= C - 10 min`)** oppure **inattività > `42` giorni** riducono il ceiling di `-5 min` (mai sotto `35'`).
- **WOD esterni (64 WOD):** nessun salto di livello (*no tier-skipping*): completare `Murph` (45') o `Clovis` (60') a ceiling `35'` vale al più come **1 evidenza** verso `40'`.

---

## 2. Baseline tecnica verificata

Tutti i punti seguenti sono stati verificati direttamente sul codice su disco (`VERIFICATO`):

| Area / Simbolo | Stato | Evidenza diretta nel codice |
|---|---|---|
| Ceiling iniziale `35'` (`2100s`) | **APPROVATO · IMPLEMENTATO · VERIFICATO** | `src/utils/metconDurationPolicy.ts:216-233` (`METCON_INITIAL_MAX_DURATION_MIN = 35`, `resolveInitialMaxMetconDurationMin()`, `resolveInitialMaxMetconDurationSec()`). |
| Hook di validazione parametrica già predisposto | **IMPLEMENTATO · VERIFICATO** | `validateDurationMinutesAgainstPolicy(value, maxDurationMin?)` (`src/utils/metconDurationPolicy.ts:324-364`), `validateDurationSecondsAgainstPolicy(value, field, maxDurationMin?)` (`370-411`), `evaluateIntervalDurationAgainstPolicy({ ..., maxDurationMin? })` (`418-523`). |
| Punto di ingresso corrente nel generatore | **IMPLEMENTATO · VERIFICATO** | `generateRandomMetcon()` (`src/utils/metconGenerator.ts:4028-4038`) chiama `validateDurationMinutesAgainstPolicy(options.durationMin)` senza passare un `maxDurationMin` progressivo; analogamente `2981`, `2993`, `3004`, `3447` usano il default `35'`. |
| Invocazione UI del generatore | **IMPLEMENTATO · VERIFICATO** | `src/components/MetconGeneratorModal.tsx:98-114` invoca `analyzeMetconContext({ mode: 'standalone', ... })` senza passare `sessionLogs` al generatore né all'analizzatore di progressione. |
| Analizzatore contesto storico/pianificato | **IMPLEMENTATO · VERIFICATO** | `src/utils/metconContextAnalyzer.ts:1125-1173` (`extractExecutedMetcon`) accetta un singolo `session` in `mode: 'executed'` (non l'intero array `sessionLogs` cronologico) e non implementa alcuna progressione `D3`. |
| Runtime `INTERVAL` R4 e limitazione `B-1` | **IMPLEMENTATO · VERIFICATO** | `src/utils/metconDurationPolicy.ts:275, 441-522`: `runtimeTimeCapEnforced` è sempre `false`; `buildIntervalExecutionPlan()` (`src/utils/intervalEngine.ts`) è l'unica fonte canonica della timeline. |
| Contratti di completamento canonici | **IMPLEMENTATO · VERIFICATO** | `resolveCompletionOutcome()` (`src/utils/metconDomainContracts.ts:858-1001`) e `resolveMetconCompletionRecord()` (`src/utils/calorieCalculator.ts:554-593`). |
| Finalizzazione sessione in `WorkoutContext` | **IMPLEMENTATO · VERIFICATO** | `finishWorkout()` (`src/context/WorkoutContext.tsx:2487-2636`) calcola `duration = Math.round((now - finalizedSession.startTime) / 1000)`, scarta METCON `planned`/`skipped` (`2597`), risolve `executionStatus` e `completionRecord` (`2593-2612`). |
| Immutabilità storica in UI | **VERIFICATO** | `src/components/WorkoutHistoryView.tsx` consente consultazione ed eliminazione (`deleteSessionLog`, righe `143`, `2438`), senza editing post-salvataggio dei campi temporali METCON. |
| Catalogo WOD esterni predefiniti | **VERIFICATO** | `ALL_CROSSFIT_WODS` = **64 WOD** totali (`18` Navy SEAL + `46` CrossFit Benchmark in `src/data/navySealWorkouts.ts` e `src/data/crossfitBenchmarkWods.ts`); `8` WOD hanno `durationMin > 35` e `12` WOD hanno `timeCapSec > 2100`. |

---

## 3. Mappa delle fonti dati

### 3.1 Strutture persistenti rilevanti su `WorkoutSessionLog` e `MetconResultLog`

| Campo / Sotto-struttura | Sorgente (file/tipo) | Cosa rappresenta realmente | Usabilità per `D3` |
|---|---|---|---|
| `session.id`, `session.date`, `session.startTime`, `session.endTime` | `WorkoutSessionLog` (`src/types/workout.ts`) | Identificativo, data ISO e timestamp ms inizio/fine dell'intera seduta (`WorkoutContext.tsx:2501, 2510`). | **SÌ (solo ordinamento, finestra temporale e lower-bound fisico di plausibilità `endTime - startTime`).** |
| `session.durationSec` | `WorkoutSessionLog` | Durata totale della seduta (forza + recuperi + cardio + METCON + eventuali pause) o override manuale. | **VIETATO (`APPROVATO`)** come misura della durata METCON. |
| `session.completed` | `WorkoutSessionLog` | Booleano impostato a `true` su **ogni** seduta salvata da `finishWorkout()` (`WorkoutContext.tsx:2512`). | **NON AFFIDABILE** per dedurre che il blocco METCON sia stato completato. |
| `metconLog.type` | `MetconResultLog` | `'amrap' \| 'for_time' \| 'rounds_cap' \| 'emom' \| 'tabata' \| 'interval' \| 'free'`. | **SÌ**, determina la semantica e i requisiti di eligibilità per formato (`D3-E`). |
| `metconLog.executionStatus` | `MetconResultLog` | `'planned' \| 'started' \| 'completed' \| 'skipped'` (`undefined` in record legacy). | **NECESSARIO ma NON SUFFICIENTE** (richiede verifica con `completionRecord`). |
| `metconLog.completionRecord` | `MetconCompletionRecord` (`src/types/metconDomain.ts`, `metconDomainContracts.ts:858-1001`) | Contiene `timerOutcome`, `completionState` (`completed \| partial \| unverified`), `evidenceKind` (`objective_complete \| objective_incomplete \| insufficient_evidence \| user_confirmed`), `manualConfirmationApplied`, `finishedBeforeCap`, `roundsCompleted`, `targetRounds`, `stationResults`. | **FONTE PRIMARIA OBBLIGATORIA per `D3-E`.** |
| `metconLog.elapsedTimeSec` | `MetconResultLog` + `resolveMetconElapsedSec()` (`calorieCalculator.ts:304-356`) | Secondi effettivamente registrati sul timer METCON (con cap automatico su `amrap`, `emom`, `tabata`, `rounds_cap`, `for_time` con cap e `interval` `evaluable`; **non cappato** su `for_time` senza cap, `free` e `interval` non deterministico). | **SÌ**, soggetto a controlli anti-anomalia `D3-F`. |
| `metconLog.timeCapSec` / `resolveMetconTimeCapSec()` | `MetconResultLog` / `metconTiming.ts:634-676` | Finestra/cap per `amrap` (default legacy `480s`), `rounds_cap` (default legacy `600s`), `for_time` (opzionale, `undefined` se assente), durata totale calcolata per `emom`/`tabata`/`interval` deterministico. | **SÌ**, come denominatore/finestra prescritta per `amrap`/`rounds_cap`/`emom` e limite superiore su `for_time` con cap. |
| `metconLog.targetRounds`, `roundsCompleted`, `partialReps`, `finishedBeforeCap` | `MetconResultLog` | Target e lavoro registrato su `for_time`, `amrap`, `rounds_cap`. | **SÌ**, obbligatori per verificare lavoro positivo (`amrap`) e completamento target (`for_time`/`rounds_cap`). |
| `metconLog.emomIntervalSec`, `emomMode`, `targetRounds` | `MetconResultLog` + `resolveEmomTimingForRuntime()` | Parametri temporali EMOM (`workSec` totale = `rotations * intervalSec` o `rotations * movementsCount * intervalSec`). | **SÌ**, obbligatorio per verificare consistenza e durata prescritta EMOM. |
| `metconLog.intervalSequence`, `metconLog.intervalState` | `MetconResultLog` + `buildIntervalExecutionPlan()` | Specifica strutturale `INTERVAL` e stato per stazione (`stationResults`: `completed_by_timer \| confirmed_manual \| skipped \| pending`, `actualWorkSec`). | **SÌ**, fonte canonica per `interval` (`D3-E`/`D3-F`). |
| `metconLog.movements[].semanticSnapshot` | `MetconMovementItem` | Snapshot semantico `S1-R` (`resolved`), `S1-U` (`unresolved`), `S2` (`legacy_missing`), `S3` (`invalid`). | **SÌ**, per rilevare snapshot corrotti (`S3`) o record legacy senza snapshot (`S2`). |
| `metconLog.generationMetadata` | `MetconResultLog` | Presente solo se il METCON proviene dal generatore interno (`source: 'irontrack_metcon_generator'`); **assente** su WOD manuali e sui 64 WOD esterni. | **PARZIALE** (vedi gap `originKind` in Sez. 4). |
| `IronTrackBackupData` / `session.isImported` | `src/utils/backupService.ts` | Gestisce V2 (`version: 2`), V1 migrati (`migrateBackupV1ToV2`) e v0 legacy (`isLegacyUnversionedBackup`). **Non salva alcun flag `isImported` su `WorkoutSessionLog`.** | **NON PRESENTE** nello schema persistente corrente (`VERIFICATO`). |

---

## 4. Limiti e affidabilità dei dati storici

L'audit diretto di `backupService.ts`, `metconContextAnalyzer.ts`, `metconDomainContracts.ts`, `calorieCalculator.ts`, `MetconSection.tsx` e `navySealWorkouts.ts` evidenzia **sette limiti strutturali** che il motore `D3` deve gestire esplicitamente:

1. **Record legacy privi di `completionRecord` (`S2` / Backup V1 / v0):**
   - `migrateBackupV1ToV2()` (`src/utils/backupService.ts:2480-2550`) preserva correttamente i record storici senza inventare `completionRecord` né `intervalState`.
   - In `extractExecutedMetcon()` (`src/utils/metconContextAnalyzer.ts:1149-1151`), l'assenza di `executionStatus` cade nell'euristica `m.finishedBeforeCap || session.completed === true ? 'completed' : 'started'`.
   - **Impatto `D3`:** questi record non distinguono un METCON realmente completato da una sessione chiusa con METCON appena avviato o interrotto. Devono essere **conservati intatti** nello storico ma classificati **`non_eligible_legacy`** ai fini dello sblocco positivo `D3`.

2. **Asimmetria `resolveCompletionOutcome()` per `emom`, `tabata` e `rounds_cap` senza target (`VERIFICATO`):**
   - In `src/utils/calorieCalculator.ts:575-592`, `targetRounds` viene passato a `resolveCompletionOutcome` **solo** per `for_time` e `rounds_cap`.
   - Di conseguenza (`src/utils/metconDomainContracts.ts:981-988`), un `emom` arrivato a `timerOutcome === 'protocol_finished'` produce:
     - `completionState: 'unverified'`, `evidenceKind: 'insufficient_evidence'` finché l'utente non conferma manualmente (`manualConfirmationApplied: true`);
     - `completionState: 'completed'`, `evidenceKind: 'user_confirmed'` dopo conferma esplicita.
   - Analogamente, un `rounds_cap` senza `targetRounds` positivo non può mai raggiungere `objective_complete`.
   - **Impatto `D3`:** `D3-E` non può usare una regola unica `evidenceKind === 'objective_complete'` per tutti i formati, pena escludere tutti gli EMOM. Occorre una regola **per-formato** che ammetta `user_confirmed` **esclusivamente** su `emom` con `timerOutcome === 'protocol_finished'`, timing runtime valido e verifica anti-fast-forward.

3. **Assenza di `runtimeTimeCapEnforced` su `interval` (`B-1` ancora aperta):**
   - Come verificato in `src/utils/metconDurationPolicy.ts:275, 441-522`, su `interval` `timeCapSec` non interrompe il runtime live e per composizioni non deterministiche (`partially_evaluable` / `not_evaluable`) `prescribedDurationSec` è `null` (`resolveMetconTimeCapSec()` restituisce `undefined`, `src/utils/metconTiming.ts:653-658`).
   - Inoltre, quando `prescribedDurationSec === null`, `resolveMetconElapsedSec()` (`src/utils/calorieCalculator.ts:345-350`) non applica alcun cap superiore.
   - **Impatto `D3`:** un `interval` non deterministico può accumulare ore se lasciato aperto. Nella fase iniziale di `MCP-4` è molto più sicuro accettare come prova positiva `interval` **solo** composizioni deterministiche (`durationEvaluability === 'evaluable'` con `prescribedDurationSec` finito), dove ogni stazione ha durata deterministica e l'esito `objective_complete` richiede 0 stazioni `skipped` e 0 `pending`.

4. **Vulnerabilità UI di avanzamento rapido / tap multipli (`MetconSection.tsx`):**
   - `handleSkipToNextEmomInterval()` (`src/components/MetconSection.tsx:504-538`) avanza `elapsedTimeSec` direttamente all'inizio dell'intervallo successivo fino al completamento finale, permettendo di raggiungere `protocol_finished` su un EMOM da `35'` in meno di `30` secondi reali di orologio.
   - `handleForTimeRoundComplete()` (`src/components/MetconSection.tsx:591-630`) incrementa `roundsCompleted` ad ogni tap senza un tempo minimo per round.
   - `adjustEmomRounds`, `setAmrapCapMinutes`, `adjustForTimeRounds` (`MetconSection.tsx:465, 562, 632`) consentono di modificare cap/round in corso d'opera.
   - **Impatto `D3`:** il controllo `wallSpanSec = (endTime - startTime) / 1000` (quando entrambi presenti e `endTime > startTime`) come **limite inferiore fisico di plausibilità** (`wallSpanSec >= provenDurationSec * 0.85`) neutralizza il fast-forward artificiale senza mai usare `WorkoutSessionLog.durationSec` come misura del METCON.

5. **Timer dimenticato aperto su `for_time` senza cap e `free` (`calorieCalculator.ts:351-355`):**
   - Se `for_time` non ha `timeCapSec`, `resolveMetconElapsedSec()` cresce indefinitamente. Un allenamento lasciato aperto per 6 ore prima di premere "Termina" produrrebbe `elapsedTimeSec = 21600`.
   - **Impatto `D3`:** serve un limite massimo plausibile di blocco METCON (`MAX_PLAUSIBLE_METCON_ELAPSED_SEC = 7200s` = `120'` oppure `timeCapSec + 5s` se `timeCapSec` è presente).

6. **Assenza di provenienza persistita per backup importati e WOD esterni (`VERIFICATO`):**
   - `WorkoutSessionLog` non ha un campo `isImported` o `importedAt`; `toNavySealMetconResultLog()` (`src/data/navySealWorkouts.ts:431-457`) non salva `externalWodId` né `originKind` su `MetconResultLog` (l'unico indizio oggi è il prefisso stringa `'Navy SEAL: '` / `'CrossFit: '` in `title`).
   - Inoltre, i 64 WOD esterni includono formati `rounds_cap`, `for_time` con schema discendente codificato con `targetRounds: 3` (es. `21-15-9`), chipper con `targetRounds: 1`, `8` WOD con `durationMin > 35` e `12` WOD con `timeCapSec > 2100` (`Murph` 45', `Eva` 40', `Chad` 50'/cap 60', `Clovis` 60'/cap 90', `Barbara` 35'/cap 40', ecc.).
   - **Impatto `D3`:** il vincolo anti-tier-skipping (`+5 min` per livello) deve valere **a prescindere** dal fatto che il WOD sia generato, manuale o esterno; la distinzione persistente `isImported` / `originKind` va sottoposta esplicitamente ad approvazione se si desidera bloccare/separare i backup importati in `MCP-4`.

7. **Rivalutazione della storicità (`S1-R` / `S1-U` / `S2` / `S3`):**
   - L'analisi `D3` non deve mai reinterpretare `S2` o `S3` tramite lookup sul catalogo corrente (`INITIAL_EXERCISE_VARIANTS`). Qualsiasi movimento con `semanticSnapshot` classificato `'invalid'` (`S3`) invalida la sessione ai fini di `D3`.

---

## 5. Analisi delle alternative

### 5.1 Alternative per il modello di progressione (`D3-A`)

| Alternativa | Descrizione sintetica | Pro | Contro / Rischi | Valutazione |
|---|---|---|---|---|
| **Alt A1 — Step-wise Gated Progression a Replay Cronologico + Isteresi (RACCOMANDATA)** | Stato deterministico calcolato in ordine cronologico partendo da `C = 35'`. Sblocco a scatti fissi `+5'` solo dopo `K = 3` evidenze valide in giorni distinti entro `56` giorni con durata `>= (C - 5)'`. Regressione `-5'` solo dopo `2` fallimenti sostenuti o `> 42` giorni di inattività. | Impossibile saltare livelli (*no tier-skipping*); resistente a sessioni brevi intercalate; deterministico e ispezionabile fase-per-fase; asimmetrico verso la prudenza. | Richiede ordinamento cronologico deterministico (`date/startTime/id`) e un parametro esplicito `asOfMs` per valutare l'inattività recente. | **OTTIMALE (`PROPOSTO`)** |
| **Alt A2 — Rolling Window pura sugli ultimi `N` METCON (es. `max` su ultimi `8` METCON)** | Prende le ultime `N` sessioni METCON e assegna il ceiling pari al max o percentile + margine. | Semplice da scrivere senza macchina a stati. | Fragile a outlier o a WOD esterni lunghi (un singolo `Clovis` o `Murph` farebbe saltare `35' -> 50'/60'`); sensibile alla diluizione se l'utente fa molti WOD brevi tra due WOD lunghi (`W` si riempie di sprint da `12'`); nessuna isteresi naturale su regressione. | **SCARTATA** |
| **Alt A3 — Media mobile / EWM sulle durate METCON completate** | Media esponenziale pesata delle durate effettive delle ultime sedute. | Regolare e continua. | Introduce durate continue non allineate agli step del generatore (`37.4 min`); poche sedute brevi ad alta intensità (`Fran` 6') abbasserebbero artificialmente il ceiling di un atleta abituato a `45'`; mescola intensità e durata senza controllo su formati diversi. | **SCARTATA** |
| **Alt A4 — Sblocco basato su soglie fisse cumulative (lifetime count)** | Es. "3 WOD completati -> 40', 10 WOD -> 45', 25 WOD -> 50'". | Facile da spiegare. | Non verifica **nessuna** capacità temporale reale (25 AMRAP da `8'` sbloccherebbero `50'`) né gestisce la regressione dopo mesi di pausa. | **SCARTATA** |

### 5.2 Alternative per la finestra (`D3-C`: contatore sedute vs finestra in giorni + deduplicazione giornaliera)

- **Finestra basata su ultime `W` sedute METCON (es. `W = 6`):** se un atleta esegue 3 WOD da `32'` e nel frattempo fa 4 sprint brevi da `10'`, i 3 WOD da `32'` escono dalla finestra pur essendo stati fatti nella stessa settimana. Penalizza la varietà di allenamento.
- **Finestra temporale in giorni (`W_days = 56` giorni / 8 settimane) + massimo `1` evidenza per giorno di calendario (`PROPOSTO`):** protegge lo stimolo recente reale senza penalizzare i giorni di sprint o tecnica brevi, impedendo al contempo di accumulare `3` evidenze nella stessa giornata.

### 5.3 Alternative per `INTERVAL` (`D3-E`)

- **Alt I1 — Solo `interval` con `durationEvaluability === 'evaluable'` (`PROPOSTO`):** durata prescritta deterministica dal runtime `R4` (`prescribedDurationSec !== null`), 0 stazioni `skipped`/`pending` (`objective_complete`). Piena tracciabilità e zero ambiguità mentre `B-1` è aperta.
- **Alt I2 — Includere `partially_evaluable` usando `deterministicKnownDurationSec`:** consentirebbe anche interval misti `duration + reps`, ma `deterministicKnownDurationSec` esclude per definizione la durata delle stazioni a `reps/cal/dist` e con `B-1` aperta non esiste enforcement runtime del time cap. Rimandabile a una fase successiva post-`B-1`.

---

## 6. Parametri `D3` proposti (`D3-A` .. `D3-H`)

Tutti i parametri numerici e le scelte di policy seguenti hanno stato **`PROPOSTO` / `DA APPROVARE`**, salvo dove indicato **`APPROVATO`**.

| ID | Parametro / Regola | Valore proposto | Stato | Motivazione tecnica e comportamentale |
|---|---|---|---|---|
| **D3-A** | **Modello algoritmico** | Macchina a stati deterministica a replay cronologico (`35' -> 40' -> ...`) con soglia di lavoro qualificata `provenDurationSec >= (C - 5) * 60` | **PROPOSTO** (`DA APPROVARE`) | Impedisce salti di livello e sblocchi basati su WOD brevi; isola il contesto di ogni epoca temporale; completamente puro e privo di side-effect. |
| **D3-B** | **Numero minimo di evidenze valide (`K`)** | **`K = 3`** evidenze qualificate in giorni distinti | **PROPOSTO** (`DA APPROVARE`) | `K = 1` è troppo vulnerabile a un singolo WOD occasionale; `K = 2` permette sblocchi troppo rapidi in una settimana; `K = 3` (su almeno 3 giorni diversi) dimostra ripetibilità minima senza rendere la progressione frustrante (`3` settimane a 1 WOD lungo/sett. o `1–2` settimane ad alta frequenza). Alternative valutabili in approvazione: `2` o `4`. |
| **D3-C** | **Finestra temporale (`W`) e spaziatura minima** | **`W_days = 56` giorni** (8 settimane) dalla prima all'ultima evidenza nel buffer + **max `1` evidenza contata per giorno di calendario (`YYYY-MM-DD`)** | **PROPOSTO** (`DA APPROVARE`) | Impedisce sia l'accumulo in giornata ("same-day farming") sia l'unione di evidenze vecchie di mesi tra loro scollegate. Sessioni forza/cardio o METCON brevi nel mezzo non degradano la finestra. |
| **D3-D** | **Incremento per step (`Δ`) e tetto massimo automatico (`C_max`)** | **`Δ = +5 min` (`+300s`)**; **`C_max = 60 min` (`3600s`)** (`35 → 40 → 45 → 50 → 55 → 60`) | **PROPOSTO** (`DA APPROVARE`) | `+5'` allinea gli sblocchi alle tipiche durate di programmazione METCON senza creare salti bruschi (`+10'` esporrebbe da `35'` a `45'` subito); `60'` copre la quasi totalità dei blocchi METCON generati mantenendo sicuro il dominio (i WOD esterni manuali come `Clovis 90'` restano comunque avviabili dall'utente fuori dal generatore). |
| **D3-E** | **Criteri per formato & durata minima di prova** | Soglia prova: `provenDurationSec >= (C - 5) * 60` (es. `>= 1800s / 30'` al ceiling `35'`). Regole per formato nella tabella 6.1 sottostante. | **PROPOSTO** (`DA APPROVARE`) | Garantisce che si dimostri lavoro sostenuto vicino al proprio limite attuale prima di alzare il limite. Risolve l'asimmetria `user_confirmed` di `emom`. |
| **D3-F** | **Gestione outlier, anomalie, legacy e importati** | - Max plausibile METCON: **`7200s` (120')**; per cap presenti, `elapsed <= timeCapSec + 5s`.<br>- Lower bound fisico su orologio: se `startTime` e `endTime` validi (`endTime > startTime`), **`wallSpanSec >= provenDurationSec * 0.85`**.<br>- Esclusione `S3` (`invalid`), record legacy senza `completionRecord` (`S2` pre-R3), `amrap` con `0` lavoro, `interval` non deterministico.<br>- **Importati V2:** se strutturalmente validi (`completionRecord` valido e ri-verificato), **proposta A:** accettati con gli stessi vincoli `D3-E`/`D3-F` (o **proposta B:** introdurre `importSource` su Backup V2 per escluderli/filtrarli — vedi Sez. 11). | **PROPOSTO** (`DA APPROVARE`) | Neutralizza timer dimenticati aperti (5h), bug di fast-forward EMOM (`MetconSection.tsx:504`), click a vuoto `for_time`, snapshot corrotti `S3` e record legacy euristici. |
| **D3-G** | **Regressione e retention** | - **Isteresi fallimenti:** `F = 2` fallimenti su tentativi sostenuti (`scope >= (C - 10) * 60`) senza un completamento valido intermedio `>= (C - 10) * 60` → **`-5 min`** (floor **`35'`**). `1` solo fallimento non fa scendere il ceiling.<br>- **Decadimento per inattività:** dopo **`D_decay = 42` giorni** (6 settimane) senza alcun METCON valido `>= (C - 10) * 60`, step-down **`-5 min` ogni `42` giorni** (floor `35'`). | **PROPOSTO** (`DA APPROVARE`) | Una singola giornata negativa o un infortunio lieve su un WOD non azzera lo stato; tuttavia fallimenti ripetuti o lunghe pause riportano gradualmente il ceiling verso il basso. |
| **D3-H** | **WOD esterni / predefiniti (`64` WOD)** | Nessuna corsia preferenziale e **nessun salto di livello (*no tier-skipping*)**. Se un WOD esterno soddisfa `D3-E` e `D3-F`, vale al massimo **`1` evidenza** (con `provenDurationSec` limitata al solo ruolo di superare `thresholdSec`) per il singolo step successivo `+5'`. | **PROPOSTO** (`DA APPROVARE`) | Evita che completare `Murph` (45') o `Clovis` (60') porti il generatore istantaneamente a 45'–60', mantenendo separati WOD storici avviati manualmente (`D6`) e capacità dimostrata nel generatore. |

### 6.1 Tabella di dettaglio `D3-E` per singolo protocollo (`MetconConfig['type']`)

| Formato | Condizioni `completionRecord` & lavoro | Come si ricava `provenDurationSec` | Esito se incompleto / non verificato |
|---|---|---|---|
| **`amrap`** | `completionState === 'completed'`, `evidenceKind === 'objective_complete'`, `timerOutcome === 'protocol_finished'`, `(roundsCompleted > 0 \|\| partialReps > 0)`, `effectiveCapSec > 0`, `elapsedTimeSec >= effectiveCapSec - 1`. | `Math.min(elapsedTimeSec, effectiveCapSec)` (deve essere `>= thresholdSec`). | Se `0` rounds e `0` reps, o `interrupted`/`running`, o `user_confirmed` senza lavoro positivo: **escluso**. |
| **`for_time`** | `completionState === 'completed'`, `evidenceKind === 'objective_complete'`, `timerOutcome === 'protocol_finished'` (`timerOutcome !== 'time_cap_reached'`), `targetRounds >= 1` intero, `roundsCompleted >= targetRounds`, `elapsedTimeSec > 0`. Se presente `timeCapSec`, `elapsedTimeSec <= timeCapSec + 5`. | `elapsedTimeSec` (deve essere `>= thresholdSec` e `<= 7200`). *(Nota: finire un WOD con cap 40' in 18' prova 18', non 40'!)* | Se `time_cap_reached` (`roundsCompleted < targetRounds`) o `interrupted`: **non sblocca**; se scope cap `>= (C - 10) * 60`, attiva **`regression_failure`** (`D3-G`). |
| **`rounds_cap`** | `completionState === 'completed'`, `evidenceKind === 'objective_complete'`, `timerOutcome === 'protocol_finished'`, `targetRounds >= 1` intero, `roundsCompleted >= targetRounds`, `effectiveCapSec > 0`, `elapsedTimeSec > 0`. | `elapsedTimeSec` (se `targetRounds` raggiunto prima del cap) oppure `effectiveCapSec` se coincide con il termine finestra; deve essere `>= thresholdSec`. | Se manca `targetRounds` (`insufficient_evidence` / `user_confirmed`) o `time_cap_reached` senza completamento: **escluso** (o **`regression_failure`** se `time_cap_reached` con target valido e cap `>= (C - 10) * 60`). |
| **`emom`** | `completionState === 'completed'`, **`evidenceKind === 'user_confirmed'`** (`manualConfirmationApplied === true`), `timerOutcome === 'protocol_finished'`, `resolveEmomTimingForRuntime(m).ok === true`, `Math.abs(elapsedTimeSec - totalDurationSec) <= 1`. | `totalDurationSec` (deve essere `>= thresholdSec`). | Se `unverified` (`insufficient_evidence`), `interrupted`, o `wallSpanSec < totalDurationSec * 0.85` (fast-forward): **escluso** (`interrupted` con `>= 60s` e `totalDurationSec >= (C - 10) * 60` → **`regression_failure`**). |
| **`interval`** | `completionState === 'completed'`, `evidenceKind === 'objective_complete'` (tutti gli elementi di `stationResults` in `'completed_by_timer' \| 'confirmed_manual'`, `0` skipped, `0` pending), `buildIntervalExecutionPlan(intervalSequence).ok === true`, **`durationEvaluability === 'evaluable'`**, `prescribedDurationSec !== null`, `elapsedTimeSec >= prescribedDurationSec * 0.85`, `elapsedTimeSec <= 7200`. | `prescribedDurationSec` (deve essere `>= thresholdSec`). | Se `partially_evaluable` / `not_evaluable`: **escluso** in questa prima fase (`B-1`). Se `partial` (`objective_incomplete` / stazioni `skipped` o `pending`) su piano `>= (C - 10) * 60`: **`regression_failure`**. |
| **`tabata`** | Normalmente `4 min` (`240s`); ammesso teoricamente solo se custom con durata prescritta `>= thresholdSec` + `timerOutcome === 'protocol_finished'` + `user_confirmed` + `wallSpanSec` valido. | `tabataTotalSec` (`< 1800s` nei casi standard → mai qualificante). | `tabata` standard da 4' non raggiunge mai `30'` (`valid_short_or_maintenance` solo sotto il profilo completamento, irrilevante per sblocchi `>= 30'`). |
| **`free`** | **Sempre escluso** da sblocchi e regressione (`unsupported_protocol_free`). | `null` | Non ha struttura, target né finestra prescritta verificabile. |

---

## 7. Algoritmo completo in pseudocodice

L'algoritmo è **100% puro, deterministico e privo di accesso a `Date.now()`, `localStorage` o React**. Tutti gli input temporali e di contesto sono passati esplicitamente.

```ts
// === COSTANTI DI CONFIGURAZIONE PROPOSTE (D3-CONF-v1) ===
const MS_PER_DAY = 86_400_000;
const BASE_CEILING_MIN = 35;            // APPROVATO (2100s)
const STEP_MIN = 5;                     // PROPOSTO (300s)
const ABSOLUTE_MAX_CEILING_MIN = 60;    // DA APPROVARE (3600s)
const REQUIRED_EVIDENCES_K = 3;         // PROPOSTO
const EVIDENCE_WINDOW_DAYS = 56;        // PROPOSTO (8 settimane)
const INACTIVITY_DECAY_DAYS = 42;       // PROPOSTO (6 settimane)
const FAILURE_HYSTERESIS_COUNT = 2;     // PROPOSTO
const MAX_PLAUSIBLE_ELAPSED_SEC = 7200; // PROPOSTO (120 min)
const MIN_WALL_SPAN_RATIO = 0.85;       // PROPOSTO (anti fast-forward / clock spoof)
const MIN_INTERRUPTED_FAILURE_SEC = 60; // PROPOSTO (ignora abort accidentali < 60s)

// === TIPI PURI ===
type ProgressionClassification =
  | { kind: 'ignored_non_metcon' }
  | { kind: 'rejected_excluded'; reasonCode: string }
  | { kind: 'regression_failure'; reasonCode: string; scopeDurationSec: number }
  | { kind: 'valid_completed'; provenDurationSec: number; dayKey: string; isExternalWodGuess: boolean };

interface UnlockEvidenceItem {
  readonly sessionId: string;
  readonly timestampMs: number;
  readonly dayKey: string;
  readonly provenDurationSec: number;
}

interface ProgressiveMetconCeilingResult {
  readonly effectiveMaxDurationMin: number;
  readonly effectiveMaxDurationSec: number;
  readonly currentTierIndex: number;               // 0 = 35', 1 = 40', ...
  readonly unlockProgressCount: number;            // 0 .. K-1 nel buffer attivo verso il prossimo step
  readonly requiredEvidencesForNextTier: number;   // K
  readonly nextTierThresholdSec: number | null;    // null se al tetto massimo 60'
  readonly failureStrikes: number;                 // 0 .. F-1
  readonly activeEvidences: readonly UnlockEvidenceItem[];
  readonly lastCapacityRetainingTimestampMs: number | null;
  readonly excludedOrRejectedCount: number;
  readonly anomalyCount: number;
  readonly regressionEventCount: number;
  readonly decayEventCount: number;
}

// === HELPER PURI DI SUPPORTO ===
function resolveCanonicalSessionTimestampMs(session: WorkoutSessionLog): number | null {
  if (typeof session.date === 'string' && session.date.trim().length > 0) {
    const parsed = Date.parse(session.date);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (typeof session.startTime === 'number' && Number.isFinite(session.startTime) && session.startTime > 0) {
    return session.startTime;
  }
  return null;
}

function resolveCalendarDayKey(timestampMs: number, session: WorkoutSessionLog, tzOffsetMin: number): string {
  // Se la data ISO comincia con YYYY-MM-DD ed è coerente, oppure applicando tzOffsetMin deterministico:
  const localMs = timestampMs - tzOffsetMin * 60_000;
  return new Date(localMs).toISOString().slice(0, 10);
}

function hasAnyInvalidSemanticSnapshot(metcon: MetconResultLog): boolean {
  if (!Array.isArray(metcon.movements) || metcon.movements.length === 0) return true;
  for (const mv of metcon.movements) {
    if (mv.semanticSnapshot !== undefined) {
      const cls = classifyMetconMovementSemanticSnapshot(mv.semanticSnapshot);
      if (cls.status === 'invalid') return true; // S3 hard-reject; S2/S1-U gestiti a valle
    }
  }
  return false;
}

function resolvePhysicalWallSpanSec(session: WorkoutSessionLog): number | null {
  if (
    typeof session.startTime === 'number' && Number.isFinite(session.startTime) && session.startTime > 0 &&
    typeof session.endTime === 'number' && Number.isFinite(session.endTime) &&
    session.endTime > session.startTime
  ) {
    return (session.endTime - session.startTime) / 1000;
  }
  return null;
}

function resolveAttemptedScopeSecForRegression(
  metcon: MetconResultLog,
  elapsedSec: number | null
): number | null {
  if (metcon.type === 'interval' && metcon.intervalSequence) {
    const planRes = buildIntervalExecutionPlan(metcon.intervalSequence);
    if (planRes.ok && planRes.value.durationSummary.prescribedDurationSec !== null) {
      return planRes.value.durationSummary.prescribedDurationSec;
    }
    if (planRes.ok && planRes.value.durationSummary.deterministicKnownDurationSec !== null) {
      return Math.max(planRes.value.durationSummary.deterministicKnownDurationSec, elapsedSec ?? 0);
    }
  }
  const resolvedCap = resolveMetconTimeCapSec(metcon);
  if (typeof resolvedCap === 'number' && Number.isFinite(resolvedCap) && resolvedCap > 0) {
    return resolvedCap;
  }
  return elapsedSec !== null && elapsedSec > 0 ? elapsedSec : null;
}

// === CLASSIFICATORE DETERMINISTICO DELLA SINGOLA SESSIONE ===
function classifySessionForProgression(
  session: WorkoutSessionLog,
  timestampMs: number,
  currentCeilingMin: number,
  tzOffsetMin: number
): ProgressionClassification {
  const m = session.metconLog;
  if (!m) return { kind: 'ignored_non_metcon' };
  if (m.executionStatus === 'planned' || m.executionStatus === 'skipped') {
    return { kind: 'rejected_excluded', reasonCode: 'planned_or_skipped' };
  }
  if (m.type === 'free') {
    return { kind: 'rejected_excluded', reasonCode: 'unsupported_protocol_free' };
  }
  if (hasAnyInvalidSemanticSnapshot(m)) {
    return { kind: 'rejected_excluded', reasonCode: 'invalid_semantic_snapshot_s3' };
  }
  if (!m.completionRecord) {
    // Record legacy S2 / pre-R3 senza completionRecord: preservato in storico ma mai promosso
    return { kind: 'rejected_excluded', reasonCode: 'legacy_missing_completion_record' };
  }

  // Ri-verifica deterministica contro il dominio canonico (anti-tamper / coerenza Backup V2)
  const expectedCr = resolveMetconCompletionRecord(m, timestampMs);
  if (
    m.completionRecord.completionState !== expectedCr.completionState ||
    m.completionRecord.evidenceKind !== expectedCr.evidenceKind
  ) {
    return { kind: 'rejected_excluded', reasonCode: 'completion_record_mismatch' };
  }

  const cr = m.completionRecord;
  const wallSpanSec = resolvePhysicalWallSpanSec(session);
  const elapsed = typeof m.elapsedTimeSec === 'number' && Number.isFinite(m.elapsedTimeSec)
    ? m.elapsedTimeSec
    : null;

  if (elapsed === null || elapsed <= 0 || elapsed > MAX_PLAUSIBLE_ELAPSED_SEC) {
    return { kind: 'rejected_excluded', reasonCode: 'anomaly_elapsed_out_of_bounds' };
  }
  if (wallSpanSec !== null && elapsed > wallSpanSec + 60 && m.type === 'for_time' && !m.timeCapSec) {
    return { kind: 'rejected_excluded', reasonCode: 'anomaly_uncapped_elapsed_exceeds_wall' };
  }

  const isExternalWodGuess =
    typeof m.title === 'string' &&
    (m.title.startsWith('Navy SEAL: ') || m.title.startsWith('CrossFit: '));

  const dayKey = resolveCalendarDayKey(timestampMs, session, tzOffsetMin);
  const nearCeilingRegressionFloorSec = Math.max(0, (currentCeilingMin - 10) * 60);

  // --- Controllo esiti di FALLIMENTO / INCOMPLETEZZA per regressione D3-G ---
  if (cr.completionState === 'partial' || cr.timerOutcome === 'interrupted') {
    const scopeSec = resolveAttemptedScopeSecForRegression(m, elapsed);
    const isGenuineAttempt = elapsed >= MIN_INTERRUPTED_FAILURE_SEC;
    if (
      currentCeilingMin > BASE_CEILING_MIN &&
      isGenuineAttempt &&
      scopeSec !== null &&
      scopeSec >= nearCeilingRegressionFloorSec
    ) {
      return {
        kind: 'regression_failure',
        reasonCode: cr.timerOutcome === 'time_cap_reached'
          ? 'failure_time_cap_reached'
          : cr.timerOutcome === 'interrupted'
            ? 'failure_interrupted'
            : 'failure_partial_incomplete',
        scopeDurationSec: scopeSec,
      };
    }
    return { kind: 'rejected_excluded', reasonCode: 'incomplete_or_interrupted' };
  }

  if (cr.completionState !== 'completed') {
    return { kind: 'rejected_excluded', reasonCode: 'unverified_completion' };
  }

  // --- Controlli specifici PER FORMATO (D3-E + D3-F) ---
  if (m.type === 'amrap') {
    if (cr.evidenceKind !== 'objective_complete' || cr.timerOutcome !== 'protocol_finished') {
      return { kind: 'rejected_excluded', reasonCode: 'amrap_not_objective_complete' };
    }
    const effectiveCap = getEffectiveMetconTimeCapSec(m);
    const hasWork = (m.roundsCompleted ?? 0) > 0 || (m.partialReps ?? 0) > 0;
    if (!effectiveCap || effectiveCap <= 0 || !hasWork || elapsed < effectiveCap - 1) {
      return { kind: 'rejected_excluded', reasonCode: 'amrap_missing_work_or_cap' };
    }
    const proven = Math.min(elapsed, effectiveCap);
    if (wallSpanSec !== null && wallSpanSec < proven * MIN_WALL_SPAN_RATIO) {
      return { kind: 'rejected_excluded', reasonCode: 'anomaly_wall_clock_mismatch' };
    }
    return { kind: 'valid_completed', provenDurationSec: proven, dayKey, isExternalWodGuess };
  }

  if (m.type === 'for_time' || m.type === 'rounds_cap') {
    if (cr.evidenceKind !== 'objective_complete' || cr.timerOutcome !== 'protocol_finished') {
      return { kind: 'rejected_excluded', reasonCode: 'task_protocol_not_objective_complete' };
    }
    const hasValidTarget =
      typeof m.targetRounds === 'number' && Number.isInteger(m.targetRounds) && m.targetRounds >= 1;
    if (!hasValidTarget || (m.roundsCompleted ?? 0) < m.targetRounds!) {
      return { kind: 'rejected_excluded', reasonCode: 'task_protocol_target_not_met' };
    }
    const cap = resolveMetconTimeCapSec(m);
    if (cap !== undefined && elapsed > cap + 5) {
      return { kind: 'rejected_excluded', reasonCode: 'anomaly_elapsed_exceeds_cap' };
    }
    if (wallSpanSec !== null && wallSpanSec < elapsed * MIN_WALL_SPAN_RATIO) {
      return { kind: 'rejected_excluded', reasonCode: 'anomaly_wall_clock_mismatch' };
    }
    return { kind: 'valid_completed', provenDurationSec: elapsed, dayKey, isExternalWodGuess };
  }

  if (m.type === 'emom') {
    // NOTA VERIFICATA: resolveCompletionOutcome non emette mai objective_complete per EMOM
    if (
      cr.evidenceKind !== 'user_confirmed' ||
      cr.manualConfirmationApplied !== true ||
      cr.timerOutcome !== 'protocol_finished'
    ) {
      return { kind: 'rejected_excluded', reasonCode: 'emom_missing_user_confirmation_or_finish' };
    }
    const timing = resolveEmomTimingForRuntime(m);
    if (!timing.ok) {
      return { kind: 'rejected_excluded', reasonCode: 'emom_invalid_runtime_timing' };
    }
    const totalSec = timing.value.totalDurationSec;
    if (Math.abs(elapsed - totalSec) > 1) {
      return { kind: 'rejected_excluded', reasonCode: 'emom_elapsed_mismatch' };
    }
    // Guardia critica anti-fast-forward (MetconSection.tsx:504)
    if (wallSpanSec !== null && wallSpanSec < totalSec * MIN_WALL_SPAN_RATIO) {
      return { kind: 'rejected_excluded', reasonCode: 'anomaly_emom_fast_forward_suspected' };
    }
    return { kind: 'valid_completed', provenDurationSec: totalSec, dayKey, isExternalWodGuess };
  }

  if (m.type === 'interval') {
    if (cr.evidenceKind !== 'objective_complete') {
      return { kind: 'rejected_excluded', reasonCode: 'interval_not_objective_complete' };
    }
    if (!m.intervalSequence) {
      return { kind: 'rejected_excluded', reasonCode: 'interval_missing_sequence' };
    }
    const planRes = buildIntervalExecutionPlan(m.intervalSequence);
    if (!planRes.ok) {
      return { kind: 'rejected_excluded', reasonCode: 'interval_invalid_plan' };
    }
    const summary = planRes.value.durationSummary;
    if (summary.durationEvaluability !== 'evaluable' || summary.prescribedDurationSec === null) {
      return { kind: 'rejected_excluded', reasonCode: 'interval_non_deterministic_excluded' };
    }
    const prescribedSec = summary.prescribedDurationSec;
    if (elapsed < prescribedSec * MIN_WALL_SPAN_RATIO) {
      return { kind: 'rejected_excluded', reasonCode: 'interval_elapsed_too_short' };
    }
    if (wallSpanSec !== null && wallSpanSec < prescribedSec * MIN_WALL_SPAN_RATIO) {
      return { kind: 'rejected_excluded', reasonCode: 'anomaly_wall_clock_mismatch' };
    }
    return { kind: 'valid_completed', provenDurationSec: prescribedSec, dayKey, isExternalWodGuess };
  }

  if (m.type === 'tabata') {
    if (cr.evidenceKind !== 'user_confirmed' || cr.timerOutcome !== 'protocol_finished') {
      return { kind: 'rejected_excluded', reasonCode: 'tabata_unconfirmed' };
    }
    const totalSec = getTabataTotalDurationSec(m);
    if (!totalSec || totalSec <= 0 || Math.abs(elapsed - totalSec) > 1) {
      return { kind: 'rejected_excluded', reasonCode: 'tabata_invalid_timing' };
    }
    if (wallSpanSec !== null && wallSpanSec < totalSec * MIN_WALL_SPAN_RATIO) {
      return { kind: 'rejected_excluded', reasonCode: 'anomaly_wall_clock_mismatch' };
    }
    return { kind: 'valid_completed', provenDurationSec: totalSec, dayKey, isExternalWodGuess };
  }

  return { kind: 'rejected_excluded', reasonCode: 'unsupported_protocol' };
}

// === MOTORE DI VALUTAZIONE PROGRESSIVA (REPLAY CRONOLOGICO PURO) ===
function evaluateProgressiveMetconMaxDuration(params: {
  readonly sessionLogs: readonly WorkoutSessionLog[];
  readonly asOfMs: number;
  readonly timezoneOffsetMin?: number;
}): ProgressiveMetconCeilingResult {
  const tzOffsetMin = params.timezoneOffsetMin ?? 0;

  // 1. Filtra record con timestamp valido e <= asOfMs; ordina deterministicamente (ts ASC, id ASC)
  const datedMetconSessions = params.sessionLogs
    .map(session => ({ session, ts: resolveCanonicalSessionTimestampMs(session) }))
    .filter((x): x is { session: WorkoutSessionLog; ts: number } =>
      x.ts !== null && x.ts <= params.asOfMs && x.session.metconLog !== undefined
    )
    .sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.session.id.localeCompare(b.session.id)));

  let currentCeilingMin = BASE_CEILING_MIN;
  let unlockBuffer: UnlockEvidenceItem[] = [];
  let failureStrikes = 0;
  let lastRetainingTs: number | null = null;
  let decayAnchorTs: number | null = null;

  let excludedOrRejectedCount = 0;
  let anomalyCount = 0;
  let regressionEventCount = 0;
  let decayEventCount = 0;

  function applyInactivityDecayUpTo(targetTs: number): void {
    if (currentCeilingMin <= BASE_CEILING_MIN || decayAnchorTs === null) return;
    const gapDays = (targetTs - decayAnchorTs) / MS_PER_DAY;
    if (gapDays <= INACTIVITY_DECAY_DAYS) return;

    const steps = Math.floor(gapDays / INACTIVITY_DECAY_DAYS);
    if (steps <= 0) return;

    const nextCeiling = Math.max(BASE_CEILING_MIN, currentCeilingMin - steps * STEP_MIN);
    if (nextCeiling < currentCeilingMin) {
      currentCeilingMin = nextCeiling;
      unlockBuffer = [];
      failureStrikes = 0;
      decayEventCount += steps;
    }
    decayAnchorTs = decayAnchorTs + steps * INACTIVITY_DECAY_DAYS * MS_PER_DAY;
  }

  for (const { session, ts } of datedMetconSessions) {
    // 2a. Controlla decadimento per inattività prima di valutare la seduta corrente
    applyInactivityDecayUpTo(ts);

    // 2b. Classifica la seduta contro lo stato corrente
    const cls = classifySessionForProgression(session, ts, currentCeilingMin, tzOffsetMin);

    if (cls.kind === 'ignored_non_metcon') continue;

    if (cls.kind === 'rejected_excluded') {
      excludedOrRejectedCount += 1;
      if (cls.reasonCode.startsWith('anomaly_')) anomalyCount += 1;
      continue;
    }

    if (cls.kind === 'regression_failure') {
      failureStrikes += 1;
      if (failureStrikes >= FAILURE_HYSTERESIS_COUNT && currentCeilingMin > BASE_CEILING_MIN) {
        currentCeilingMin = Math.max(BASE_CEILING_MIN, currentCeilingMin - STEP_MIN);
        failureStrikes = 0;
        unlockBuffer = [];
        decayAnchorTs = ts;
        regressionEventCount += 1;
      }
      continue;
    }

    // cls.kind === 'valid_completed'
    const qualifyThresholdSec = (currentCeilingMin - STEP_MIN) * 60; // es. 30' a ceiling 35'
    const retainThresholdSec = Math.max(0, (currentCeilingMin - 2 * STEP_MIN) * 60); // es. 30' a ceiling 40'

    if (cls.provenDurationSec >= retainThresholdSec) {
      failureStrikes = 0;
      lastRetainingTs = ts;
      decayAnchorTs = ts;
    }

    if (
      currentCeilingMin < ABSOLUTE_MAX_CEILING_MIN &&
      cls.provenDurationSec >= qualifyThresholdSec
    ) {
      // Finestra mobile in giorni (W_days = 56) rispetto al timestamp corrente
      const minWindowTs = ts - EVIDENCE_WINDOW_DAYS * MS_PER_DAY;
      unlockBuffer = unlockBuffer.filter(ev => ev.timestampMs >= minWindowTs);

      // Deduplicazione stessa giornata di calendario (D3-F)
      const alreadyHasDay = unlockBuffer.some(ev => ev.dayKey === cls.dayKey);
      if (!alreadyHasDay) {
        unlockBuffer.push({
          sessionId: session.id,
          timestampMs: ts,
          dayKey: cls.dayKey,
          provenDurationSec: cls.provenDurationSec,
        });
      }

      if (unlockBuffer.length >= REQUIRED_EVIDENCES_K) {
        currentCeilingMin = Math.min(ABSOLUTE_MAX_CEILING_MIN, currentCeilingMin + STEP_MIN);
        unlockBuffer = []; // Reset completo: zero carryover, nessun salto multiplo (D3-H)
        failureStrikes = 0;
        decayAnchorTs = ts;
      }
    }
  }

  // 3. Controllo finale inattività fino ad `asOfMs` e scadenza evidenze vecchie rispetto a `asOfMs`
  applyInactivityDecayUpTo(params.asOfMs);
  const finalMinWindowTs = params.asOfMs - EVIDENCE_WINDOW_DAYS * MS_PER_DAY;
  unlockBuffer = unlockBuffer.filter(ev => ev.timestampMs >= finalMinWindowTs);

  return {
    effectiveMaxDurationMin: currentCeilingMin,
    effectiveMaxDurationSec: currentCeilingMin * 60,
    currentTierIndex: Math.round((currentCeilingMin - BASE_CEILING_MIN) / STEP_MIN),
    unlockProgressCount: unlockBuffer.length,
    requiredEvidencesForNextTier: REQUIRED_EVIDENCES_K,
    nextTierThresholdSec:
      currentCeilingMin < ABSOLUTE_MAX_CEILING_MIN
        ? (currentCeilingMin - STEP_MIN) * 60
        : null,
    failureStrikes,
    activeEvidences: unlockBuffer,
    lastCapacityRetainingTimestampMs: lastRetainingTs,
    excludedOrRejectedCount,
    anomalyCount,
    regressionEventCount,
    decayEventCount,
  };
}
```

---

## 8. Matrice di simulazione

Ogni scenario seguente è stato eseguito esattamente passo-passo secondo lo pseudocodice della Sezione 7 (`K = 3`, `W_days = 56`, `Δ = +5'`, `C_max = 60'`, `D_decay = 42g`, `F = 2`, `MIN_WALL_SPAN_RATIO = 0.85`). I giorni sono indicati in offset rispetto a `D0` (`2026-11-01T10:00:00Z`).

| ID | Scenario | Sequenza eventi / Storico sintetico | Ceiling atteso | Buffer / Strike finali | Motivo & invarianti verificate |
|---|---|---|---|---|---|
| **S01** | **Cold start (storico vuoto)** | `sessionLogs = []`, `asOf = D30`. | **`35'`** (`2100s`) | `0/3`, strikes `0` | Baseline iniziale intatta (`APPROVATO`). |
| **S02** | **Solo Forza/Cardio + METCON `planned`/`skipped`** | `10` sessioni forza+cardio senza METCON + `D2` METCON `planned` + `D5` METCON `skipped`, `asOf = D10`. | **`35'`** (`2100s`) | `0/3`, strikes `0` | Nessuna promozione da `WorkoutSessionLog.durationSec`, `planned` o `skipped`. |
| **S03** | **Ripetizione di WOD brevi (`15'–20'`)** | `6` AMRAP in giorni distinti (`D1, D3, D5, D8, D10, D12`), tutti `objective_complete` con `cap = 15'–20'` (`900s–1200s`). | **`35'`** (`2100s`) | `0/3`, strikes `0` | `provenDurationSec < 1800s` (`30'`). Gli sprint brevi non sbloccano mai tier superiori. |
| **S04** | **Sblocco `35' -> 40'` con 3 evidenze valide** | `D1`: AMRAP `30'` (`1800s`, 6 rd, `objective_complete`); `D4`: ForTime `cap 35'` (`targetRounds=4`, `roundsCompleted=4`, `elapsed=1920s=32'`); `D9`: AMRAP `32'` (`1920s`, 5 rd). `asOf = D10`. | **`40'`** (`2400s`) | `0/3` (resettato), strikes `0` | `3/3` in giorni distinti entro `56g` con `>= 30'` → sblocco `+5'` (`40'`) e azzeramento buffer. |
| **S05** | **`EMOM`: `unverified` scartato vs `user_confirmed` valido** | `D1`: EMOM `32'` `protocol_finished`, `evidenceKind='insufficient_evidence'` (no conferma); `D4, D8, D12`: EMOM `32'` `protocol_finished`, `evidenceKind='user_confirmed'`, `wallSpan = 2000s >= 1632s`. `asOf = D14`. | **`40'`** (`2400s`) | `0/3`, strikes `0` | `D1` respinto; `D4, D8, D12` accettati secondo `D3-E` (fix asimmetria `calorieCalculator.ts:575-592`). |
| **S06** | **Anomalia EMOM `FastForward` (`D3-F`)** | `D1, D4`: AMRAP `30'` validi (`2/3`). `D7`: EMOM `35'` (`2100s`) `user_confirmed`, `protocol_finished`, ma `endTime - startTime = 25s` (`< 2100 * 0.85 = 1785s`). `asOf = D8`. | **`35'`** (`2100s`) | `2/3`, anomalies `1` | `D7` respinto per `anomaly_emom_fast_forward_suspected` (`wallSpanSec = 25s`). Lo sblocco resta bloccato. |
| **S07** | **`INTERVAL` deterministico vs 1 stazione `skipped`** | `D1`: `INTERVAL` `evaluable` `prescribed=1920s` (32'), `objective_complete` (0 skip/pending); `D4`: `INTERVAL` `32'` con 1 stazione `skipped` (`partial`, `objective_incomplete`). `asOf = D5`. | **`35'`** (`2100s`) | `1/3`, strikes `0` | `D1` conta `1/3`; `D4` rifiutato come evidenza positiva. (Al ceiling `40'`, `D4` incrementerebbe `failureStrikes` a `1`). |
| **S08** | **`For Time`: chiuso in `18'` vs `34'` vs `time_cap_reached`** | `D1`: ForTime `cap 35'` finito in `18'` (`1080s`); `D4`: ForTime `cap 35'` finito in `34'` (`2040s`); `D7`: ForTime `cap 35'` `time_cap_reached` (`3/5` rd). `asOf = D8`. | **`35'`** (`2100s`) | `1/3`, strikes `0` | `D1` prova solo `18'` (`< 30'`); solo `D4` qualifica (`1/3`); `D7` è `time_cap_reached` (`objective_incomplete`) e non qualifica. |
| **S09** | **Timer dimenticato aperto (`5h`) e protocollo `free`** | `D1`: ForTime senza cap con `elapsedTimeSec = 18000s` (5h); `D3`: `free` con `elapsed = 14400s` (4h). `asOf = D4`. | **`35'`** (`2100s`) | `0/3`, anomalies `1` | `D1` respinto (`elapsed > 7200s`: `anomaly_elapsed_out_of_bounds`); `D3` respinto (`unsupported_protocol_free`). |
| **S10** | **Same-day spam (3 WOD nello stesso giorno)** | `D1` (`2026-11-02`): 3 AMRAP da `30'` validi alle 09:00, 14:00 e 19:00 (`elapsed=1800s`). `asOf = D2`. | **`35'`** (`2100s`) | `1/3`, strikes `0` | Deduplicazione per `dayKey = '2026-11-02'` conta al più `1` evidenza giornaliera. |
| **S11** | **Isteresi regressione a tier `45'`** | Stato pregresso a `D18`: tier **`45'`** (`decayAnchor = D18`). `D20`: ForTime `cap 40'` incompleto (`time_cap_reached`, `scope=40' >= 35'`); `D23`: AMRAP `12'` completato; `D26`: `INTERVAL 36'` interrotto (`elapsed=1500s`, `scope=36' >= 35'`). `asOf = D27`. | **`40'`** (`2400s`) | `0/3`, strikes `0`, regressions `1` | A `D20` strikes=`1` (resta **`45'`**); `D23` (`12' < 35'`) non resetta strikes; a `D26` strikes=`2` → step-down **`45' -> 40'`**. |
| **S12** | **Legacy V1 / pre-R3 senza `completionRecord`** | `5` sedute V1 con `session.durationSec = 5400`, `metconLog.executionStatus = undefined`, `completionRecord = undefined`, `finishedBeforeCap = true`. `asOf = D20`. | **`35'`** (`2100s`) | `0/3`, rejected `5` | `legacy_missing_completion_record`: zero promozione retroattiva, record preservati intatti. |
| **S13** | **WOD esterni lunghi (`Murph` 45' e `Clovis` 60')** | Utente a `35'`. `D1`: `Navy SEAL: Murph` (`45'`, `elapsed=2640s`, `objective_complete`); `D5`: `CrossFit: Clovis` (`60'`, `elapsed=3540s`, `objective_complete`); `D9`: AMRAP `31'`. `asOf = D10`. | **`40'`** (`2400s`) | `0/3`, strikes `0` | **Anti-tier-skipping (`D3-H`):** nonostante `Murph` (45') e `Clovis` (60'), `35'` sale di un solo gradino a **`40'`**. |
| **S14** | **Decadimento per inattività (`> 42` giorni) + scadenza finestra (`56g`)** | Utente raggiunge **`45'`** il `D10` e accumula 2 evidenze verso `50'` (`40'` e `42'`) il `D14` e `D18`. Poi pausa fino a `asOf = D80` (gap `62g > 42g`). | **`40'`** (`2400s`) | `0/3`, decays `1` | `steps = floor(62 / 42) = 1` → scende `45' -> 40'` e azzera buffer (`D14, D18` ormai scaduti e reset per cambio tier). |
| **S15** | **Raggiungimento hard cap superiore (`60'`)** | Utente al tier **`60'`** completa `3` AMRAP da `56'–60'` in `D1, D4, D8`. `asOf = D10`. | **`60'`** (`3600s`) | `0/3`, `nextTierThresholdSec = null` | Rispetta `ABSOLUTE_MAX_CEILING_MIN = 60` senza superare il limite. |

---

## 9. Casi limite e rischi

1. **Modifiche utente in corso di WOD (`MetconSection.tsx:465, 542, 562, 632`):** se l'utente riduce il cap AMRAP da `35'` a `10'` durante l'esecuzione, `metconLog.timeCapSec` diventa `600s` (`10'`): correttamente non produrrà una prova `>= 30'`. Se invece aumenta manualmente il cap a `40'` in corso d'opera su AMRAP e completa tutta la finestra con lavoro positivo e `wallSpanSec` coerente, è lavoro effettivamente svolto nella finestra finale.
2. **Fuso orario e cambi di mezzanotte (`timezoneOffsetMin`):** se si usa UTC grezzo per `dayKey`, un allenamento serale italiano (`23:30 CET` = `22:30 UTC`) e uno della mattina seguente (`08:00 CET` = `07:00 UTC`) hanno date UTC diverse ma un allenamento alle `00:30 CET` (`23:30 UTC` del giorno prima) colliderebbe con la mattina precedente. **Mitigazione:** passare esplicitamente `timezoneOffsetMin` dal layer applicativo (oppure preservare il prefisso locale se disponibile) mantenendo il motore puro.
3. **Backup V2 importati da altri dispositivi/utenti (`backupService.ts`):** oggi non esiste alcun flag persistente `isImported` su `WorkoutSessionLog`. Se un utente ripristina un proprio backup V2 autentico, è corretto che mantenga la propria progressione; se importa lo storico di un altro atleta, in assenza di flag potrebbe ereditarne il ceiling (`DA APPROVARE` in Sez. 11 se introdurre `importSource` in futuro o se considerare i backup V2 ripristinati come storico dell'utente).
4. **Soglie `interval` non deterministiche (`partially_evaluable`):** nella proposta iniziale vengono escluse. Un utente che esegue solo `interval` misti (durata + ripetizioni) non sbloccherebbe tier superiori finché non svolge anche formati deterministici (`amrap`, `for_time`, `emom`, `interval` `evaluable`). Questo trade-off è esplicito per proteggere l'integrità dei dati finché `B-1` è aperta.
5. **Confronto `For Time` ad alta intensità breve (`Fran` 4'–8') vs capacità aerobica (`40'`):** un utente potrebbe avere decine di benchmark veloci e mai superare `35'`. Questo è **desiderato**: il ceiling `> 35'` misura tolleranza al volume temporale esteso, non potenza lattacida su 5 minuti.
6. **Orologio di sistema alterato / sessioni aperte in pausa notturna (`wallSpanSec` molto grande):** `wallSpanSec = endTime - startTime` è usato **solo** come *lower bound* (`wallSpanSec >= proven * 0.85`), **mai** come *upper bound* contro pause legittime tra la parte forza e il METCON; per il caso "timer METCON dimenticato aperto" si usa invece il cap del formato o `MAX_PLAUSIBLE_ELAPSED_SEC = 7200s` su `metconLog.elapsedTimeSec`.

---

## 10. Matrice dei test necessari per `MCP-4`

Quando i parametri `D3` saranno approvati e partirà la fase esecutiva `MCP-4`, la suite dovrà includere test unitari puri, property/edge-case test e test di integrazione col generatore e con `backupService.ts`:

| Suite / Categoria test | Casi obbligatori da coprire | Target moduli previsti |
|---|---|---|
| **1. Unità pura — Replay e determinismo** | Storico vuoto (`35'`); ordine mescolato in input `sessionLogs` (stesso risultato indipendente dall'ordine array); tie-break deterministico per `id` a parità di timestamp; purezza (zero mutazione di `sessionLogs`, zero dipendenza da `Date.now()`). | Nuovo helper puro o estensione read-only `metconContextAnalyzer.ts` |
| **2. Unità pura — Sblocco step-wise (`D3-A..D3-D`)** | Tutti i `15` scenari della Matrice Sez. 8 (`S01`–`S15`); blocco a `60'` (`S15`); reset buffer ad ogni sblocco (zero carryover tra `40'` e `45'`); finestra mobile `56g` (evidenze di `57g` prima scadono). | Engine `D3` |
| **3. Unità pura — Semantica per formato (`D3-E`)** | `amrap` con `0` lavoro respinto; `for_time` chiuso in `18'` vs `34'` vs `time_cap_reached`; `rounds_cap` con/senza `targetRounds`; `emom` `user_confirmed` accettato vs `unverified` respinto; `interval` `evaluable` accettato vs `partially_evaluable` respinto vs `1` stazione `skipped` respinto; `free` e `tabata` 4' esclusi. | Engine `D3` + contratti `metconDomainContracts.ts` |
| **4. Unità pura — Anti-anomalia (`D3-F`)** | EMOM fast-forward (`wallSpanSec = 25s`, `elapsed = 2100s`) respinto; `for_time` senza cap con `elapsed = 18000s` respinto; snapshot `S3` (`invalid`) respinto; record legacy senza `completionRecord` (`S2`) respinto; `completionRecord` manomesso/incoerente con `resolveMetconCompletionRecord` respinto; same-day spam (3 validi stesso giorno = `1` sola evidenza); `planned` / `skipped` esclusi. | Engine `D3` |
| **5. Unità pura — Regressione & Inattività (`D3-G`)** | `1` solo fallimento mantiene ceiling; `2` fallimenti su tentativi `>= C - 10` riducono di `-5'`; `1` fallimento + completamento `>= C - 10` azzerano lo strike; tentativo breve `12'` fallito o completato non falsa gli strike; decadimento di `1` step a `43g–83g` e `2` steps a `85g`, floor fisso a `35'`. | Engine `D3` |
| **6. Integrazione WOD esterni & Backup (`D3-H`)** | `Murph` (`45'`) e `Clovis` (`60'`) al ceiling `35'` al massimo `+1` evidenza verso `40'`; round-trip Backup V1 migrato (`migrateBackupV1ToV2`) produce sempre `35'` e non promuove euristiche legacy; Backup V2 valido mantiene progressione deterministica. | `metconDurationPolicy.ts`, `backupService.ts` (read-only verification) |
| **7. Integrazione generatore & diagnostica UI (`MCP-3`/`MCP-4`)** | `generateRandomMetcon` riceve `maxDurationMin` risolto da `D3`: a `40'` sblocca richieste `36'–40'` sui 4 formati e rifiuta `41'` senza clamp; a `35'` rifiuta `36'` senza clamp; UI mostra spiegazione chiara dello stato progressione senza alterare storico. | `metconGenerator.ts`, `metconDurationPolicy.ts`, `MetconGeneratorModal.tsx` |

---

## 11. Elenco delle decisioni che richiedono approvazione

### A. Decisioni GIÀ APPROVATE (non riapribili — contesto vincolante)
1. Baseline iniziale: **`35 min` (`2100s`)** applicata al solo blocco METCON; è un ceiling e non una durata-obiettivo.
2. Nessun clamp silenzioso delle richieste superiori al ceiling corrente.
3. Nessun aumento automatico senza evidenza storica affidabile; assenza di dato ≠ `0`.
4. `WorkoutSessionLog.durationSec`, record `planned`, `skipped`, incompleti o ambigui non provano capacità METCON.
5. Nessuna inferenza arbitraria di RPE/fatica/capacità, nessuna riscrittura o reinterpretazione retroattiva dello storico `S1-R`/`S2`/`S3`.

### B. Decisioni sottoposte ad APPROVAZIONE ESPLICITA (`DA APPROVARE` prima di `MCP-4`)

| ID Decisione | Domanda di prodotto / architettura | Opzione raccomandata | Alternative da valutare |
|---|---|---|---|
| **DEC-D3-01** | **Modello algoritmico (`D3-A`):** approvare la macchina a stati a replay cronologico step-wise rispetto a una finestra semplice? | Replay cronologico step-wise deterministico (`D3-A`). | Finestra semplice (sconsigliata per rischio tier-skipping/oscillazioni). |
| **DEC-D3-02** | **Numero di evidenze per step (`D3-B`):** confermare **`K = 3`** evidenze valide in giorni distinti? | **`K = 3`** | `K = 2` (più veloce) oppure `K = 4` (più conservativo). |
| **DEC-D3-03** | **Finestra temporale e deduplicazione (`D3-C`):** confermare **`W_days = 56` giorni** + max `1` evidenza/giorno? | **`56` giorni**, max `1`/giorno | `42` giorni (6 sett.) oppure `84` giorni (12 sett.). |
| **DEC-D3-04** | **Step e tetto massimo automatico (`D3-D`):** confermare **`Δ = +5 min`** e tetto superiore **`C_max = 60 min`**? | **`Δ = +5 min`**, **`C_max = 60 min`** | `C_max = 50'`, `55'` oppure `75'`. |
| **DEC-D3-05** | **Soglia minima di durata dimostrata (`D3-E`):** confermare `provenDurationSec >= (C - 5) min` (es. `>= 30'` al livello `35'`)? | **`C - 5` minuti** | `C - 3` min (più restrittivo) oppure `C - 10` min (troppo permissivo: `25'` sbloccherebbe `40'`). |
| **DEC-D3-06** | **Regola `EMOM` (`D3-E`):** approvare `user_confirmed` + `protocol_finished` + guard `wallSpanSec >= 0.85 * totalSec` (poiché EMOM non emette `objective_complete` in `resolveCompletionOutcome`)? | **SÌ** (accetta `emom` con conferma + anti-fast-forward). | Escludere `emom` finché non esiste logging per-minuto. |
| **DEC-D3-07** | **Regola `INTERVAL` (`D3-E`):** limitare `D3` ai soli `interval` `evaluable` (durata deterministica) finché `B-1` è aperta? | **SÌ (`evaluable` only)** | Includere `partially_evaluable` tramite `deterministicKnownDurationSec`. |
| **DEC-D3-08** | **Backup V2 importati (`D3-F`):** considerare i record V2 importati che superano la ri-validazione `completionRecord` + `D3-F` come validi, oppure richiedere un nuovo flag persistente `importSource` per escluderli/filtrarli? | **Accettare V2 se strutturalmente validi (`completionRecord` verificato); legacy V1/v0 sempre esclusi**. *(Zero modifiche a Backup V2 in `MCP-4`)* | Aggiungere campo `importSource` in Backup V2 (richiederebbe estensione schema Backup V2). |
| **DEC-D3-09** | **Isteresi regressione e inattività (`D3-G`):** confermare `F = 2` fallimenti su tentativi `>= C - 10'` e decadimento `-5'` ogni `D_decay = 42` giorni di inattività? | **`F = 2`**, **`D_decay = 42` giorni** | `F = 3`, `D_decay = 56` giorni, oppure disabilitare decadimento temporale. |
| **DEC-D3-10** | **WOD esterni lunghi (`D3-H`):** confermare che un WOD esterno (`Murph` 45', `Clovis` 60', ecc.) valga al massimo **1 evidenza** verso il solo gradino `+5'` successivo (zero salto di livello)? | **SÌ (nessun tier-skipping)** | Escludere completamente i WOD esterni dalla progressione (richiederebbe tagging strutturato `originKind` in `navySealWorkouts.ts` / `MetconResultLog`). |

---

## 12. Raccomandazione conclusiva

Si raccomanda di approvare in blocco la configurazione unica **`D3-CONF-v1`** così definita:

- **Algoritmo:** replay cronologico puro a gradini discreti con isteresi asimmetrica.
- **Scala:** base **`35 min`** (`APPROVATO`) → **`+5 min`** per livello → tetto automatico **`60 min`** (`35 / 40 / 45 / 50 / 55 / 60`).
- **Sblocco:** **`K = 3` evidenze** in **giorni di calendario distinti** entro **`W_days = 56` giorni**, ciascuna con durata provata **`>= (C - 5) min`** (almeno `30'` a livello `35'`, `35'` a `40'`, ecc.).
- **Eligibilità (`D3-E`) & Anti-anomalia (`D3-F`):**
  - `amrap`: `objective_complete` + `protocol_finished` + lavoro `> 0`.
  - `for_time` / `rounds_cap`: `objective_complete` + `protocol_finished` + `targetRounds >= 1` raggiunto + `elapsed <= 7200s` (e `<= timeCapSec + 5s` se presente).
  - `emom`: `user_confirmed` + `protocol_finished` + `resolveEmomTimingForRuntime` valido + controllo fisico `wallSpanSec >= 0.85 * totalDurationSec` contro fast-forward UI.
  - `interval`: `objective_complete` (`0` skip, `0` pending) + piano `evaluable` (`prescribedDurationSec` finito).
  - Esclusi sempre: `planned`, `skipped`, `free`, record legacy privi di `completionRecord` (`S2`), snapshot `S3` invalidi, manomissioni `completionRecord` e timer fuori limite (`> 7200s`).
- **Protezione regressione (`D3-G`):** **`2` fallimenti** su tentativi sostenuti (`>= C - 10'`) senza completamento valido intermedio oppure **`42` giorni** di inattività riducono il ceiling di `-5'` (mai sotto `35'`).
- **WOD esterni (`D3-H`):** soggetti alle medesime regole e limitati a `+1` evidenza verso lo step successivo (nessun salto di livello).

**Prossimo passo suggerito:** sottoporre a decisione le voci **`DEC-D3-01` .. `DEC-D3-10`** della Sezione 11; solo dopo approvazione scritta autorizzare l'avvio della fase esecutiva **`MCP-4`**.

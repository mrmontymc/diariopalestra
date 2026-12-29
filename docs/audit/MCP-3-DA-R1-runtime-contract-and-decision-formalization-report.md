# MCP-3-DA-R1 — Runtime Contract Verification & Decision Formalization Report

**Fase:** `M.4.3.4-MCP-3-DA-R1`  
**Data:** 29 dicembre 2026  
**Workspace:** `/app/applet`  
**Modalità:** **STRICT READ-ONLY** — Verifica contratti runtime e formalizzazione decisioni  
**ADR collegato:** `docs/adr/ADR-M434-MCP-3-temporal-policy-decisions.md`  
**Audit revisionato:** `docs/audit/MCP-3-P0-temporal-policy-preimplementation-design-report.md`

---

## 1. Sintesi esecutiva

La verifica runtime condotta direttamente sul codice sorgente ha prodotto tre risultati decisivi prima dell'avvio di `MCP-3`:

1. **`timeCapSec` NON è rispettato durante l'esecuzione live di `INTERVAL`.** Tutti e quattro i livelli di runtime (`resolveMetconTimeCapSec`, `syncMetconTimer`, `resolveMetconElapsedSec`, `isMetconExecutionCompleted` / `deriveMetconTimerOutcome` / `computeIntervalTimerOutcome`) e `MetconSection.tsx` ignorano `metcon.timeCapSec` quando `type === 'interval'`. Di conseguenza, **imporre oggi `timeCapSec` obbligatorio sugli `interval` non deterministici produrrebbe una falsa garanzia**: la decisione resta **bloccata (`B-1`)** finché non verrà affrontata in una fase runtime separata.
2. **Contraddizione EMOM `d = 24` risolta in modo definitivo.** Il resolver effettivo `resolveExactEmomPlansForDuration()` conferma che `alternating_station` con `d = 24 min (1440s)` è **FATTIBILE** sia per `n = 3` sia per `n = 6` (3 piani esatti con `60s`, `30s` e `120s`; esclusi solo `45s` e `90s`). La segnalazione di infattibilità nel testo di `MCP-3-P0` era un refuso documentale.
3. **Formalizzate tutte le altre decisioni senza aprire nuovi contratti:**
   - warning informativo non bloccante per EMOM `all_movements` con `n = 6` veicolabile tramite `reasons[]` e `temporalFeasibility.rationale` esistenti;
   - `isPersistableToRoutine` allineato rigorosamente all'effettiva convertibilità via `toMetconConfig()`;
   - `isActivatableLive` **non** introdotto in `MCP-3-C`;
   - `for_time` legacy, `WorkoutContext.tsx`, `E1-SF` e `MCP-R4C` confermati fuori perimetro `MCP-3`.

---

## 2. Verifica obbligatoria: percorso live `INTERVAL` e `timeCapSec`

### 2.1 Tracciatura end-to-end verificata sul codice

| Strato | File e righe | Comportamento effettivo su `type === 'interval'` |
|---|---|---|
| Generazione / flag | `src/utils/metconGenerator.ts:3380–3392` | `effectiveTimeCapSec = intervalOptions.timeCapSec ?? null`. Oggi calcola `isPersistableToRoutine = hasDeterministicTotalDuration \|\| (effectiveTimeCapSec > 0)` (disallineato da `toMetconConfig()`). |
| Payload persistenza | `src/utils/metconGenerator.ts:4700–4754` (`prepareIntervalPersistencePayload`) | Valida `gen.intervalSequence` con `buildIntervalExecutionPlan()`, clona stazioni e movimenti (`resolveIntervalMovementForPersistence`, `E1-SF` invariato), restituisce `validTimeCapSec` se numero finito `> 0`. |
| Conversione log live | `src/utils/metconGenerator.ts:4760–4789` (`toMetconResultLog`) | Richiede solo `gen.status === 'complete'` e payload valido. Se `validTimeCapSec !== undefined`, copia `timeCapSec`; altrimenti lo omette. Non crea `intervalState` né `activeTimerStartedAt`. |
| Attivazione UI | `src/components/MetconGeneratorModal.tsx:564–572` | Chiama `toMetconResultLog()`, poi `startMetconWorkout()`, chiude il modale. Nessun controllo su `timeCapSec`. |
| Attivazione da Hub | `src/components/MetconHubModal.tsx:246–249` | Passa il log personalizzato direttamente a `startMetconWorkout()`. |
| Creazione sessione attiva | `src/context/WorkoutContext.tsx:1958–2025` (`startMetconWorkout`) | Clona `intervalSequence`, costruisce `intervalPlan`, inizializza `intervalState`. Non verifica `timeCapSec`. Con `metcon.activeTimerStartedAt` assente (caso di `toMetconResultLog()`), `intervalCanRun` resta `false` e `activeTimerStartedAt` rimane `undefined`. |
| Avvio / esecuzione UI | `src/components/MetconSection.tsx:96–138, 191–247, 288–375` | Gestisce Play/Pausa/Conferma/Skip esclusivamente via `intervalEngine.ts` (`startOrResumeIntervalState`, `pauseIntervalState`, `advanceIntervalStateByTime`, `confirmPrescriptionStation`, `skipCurrentIntervalStep`). Non legge `effectiveCapSec` nel ramo `interval`. |
| Risoluzione cap effettivo | `src/utils/metconTiming.ts:653–658` (`resolveMetconTimeCapSec`, chiamata da `getEffectiveMetconTimeCapSec` in `calorieCalculator.ts:301–303`) | Per `interval` **ignora completamente `metcon.timeCapSec`**: restituisce `planRes.value.durationSummary.prescribedDurationSec ?? undefined`. Su `interval` non deterministico restituisce sempre **`undefined`**. |
| Loop timer background | `src/context/WorkoutContext.tsx:738–855` (`syncMetconTimer`) | Avanza lo stato via `advanceIntervalStateByTime()`, ferma il timer solo su `phase === 'awaiting_prescription' \|\| phase === 'completed'` ed esegue **`return;` alla riga `854`**. Non raggiunge mai `capToReach` (`857–858`) né il blocco di arresto al cap (`917–943`). |
| Calcolo tempo trascorso | `src/utils/calorieCalculator.ts:318–350` (`resolveMetconElapsedSec`) | Limita `computed` solo a `plan.durationSummary.prescribedDurationSec` (righe `345–348`), che è `null` sui non deterministici. Ignora `metcon.timeCapSec`. |
| Stato di completamento e outcome | `src/utils/calorieCalculator.ts:414–417` (`isMetconExecutionCompleted`), `537–539` (`deriveMetconTimerOutcome`); `src/utils/intervalEngine.ts:818–839` (`computeIntervalTimerOutcome`) | Valutano solo `countCompletedIntervalStations(metcon.intervalState)` e `state.phase === 'completed'`. Nessun controllo di `timeCapSec`, nessun esito `'time_cap_reached'` per `interval`. |
| Finalizzazione sessione | `src/context/WorkoutContext.tsx:2535–2584` | Sincronizza `intervalState` via `advanceIntervalStateByTime()`, calcola `resolveMetconElapsedSec()` e `resolveMetconCompletionRecord()` senza verificare `timeCapSec`. |

### 2.2 Risposte dirette alle 5 domande obbligatorie

1. **`timeCapSec` viene effettivamente rispettato durante l'esecuzione live?**  
   **NO.** È ignorato in `resolveMetconTimeCapSec`, `syncMetconTimer`, `resolveMetconElapsedSec`, `isMetconExecutionCompleted`, `deriveMetconTimerOutcome`, `computeIntervalTimerOutcome` e `MetconSection.tsx`.
2. **Il runtime interrompe o termina il lavoro quando viene raggiunto?**  
   **NO.** L'esecuzione si ferma solo su `phase === 'awaiting_prescription'` (pausa manuale per stazione a prescrizione) oppure `phase === 'completed'` (fine timeline stazioni).
3. **È possibile attivare un `INTERVAL` non deterministico senza un cap?**  
   **SÌ.** `toMetconResultLog()` (`4770–4789`) omette `timeCapSec` quando assente/non valido e `startMetconWorkout()` (`1958–2025`) attiva comunque la sessione.
4. **La presenza di un cap nel `MetconResultLog` garantisce realmente un limite temporale?**  
   **NO.** Oggi è un campo puramente descrittivo/informativo che non vincola timer, elapsed né terminazione.
5. **È possibile imporre `timeCapSec <= 2100` senza modificare R4 e senza introdurre una falsa garanzia?**  
   **NO come requisito obbligatorio con pretesa di arresto live.** Senza estendere il runtime (`WorkoutContext.tsx`, `metconTiming.ts`, `calorieCalculator.ts` e/o `intervalEngine.ts` + `MetconSection.tsx`), il massimo che `MCP-3` può garantire onestamente è validare `timeCapSec <= 2100` **quando fornito esplicitamente**, senza dichiararlo garantito a runtime e senza renderlo obbligatorio sugli `interval` non deterministici.

### 2.3 Limitazione architetturale e proposta separata (`B-1`)

Per ottenere un reale rispetto live del `timeCapSec` su `interval` occorrerebbe una fase dedicata separata (non autorizzata qui) che intervenga in modo coordinato su:
- `resolveMetconTimeCapSec()` (`metconTiming.ts:653–658`);
- `syncMetconTimer()` (`WorkoutContext.tsx:738–855`);
- `resolveMetconElapsedSec()`, `isMetconExecutionCompleted()` e `deriveMetconTimerOutcome()` (`calorieCalculator.ts`);
- `computeIntervalTimerOutcome()` (`intervalEngine.ts`, oggi **read-only**);
- visualizzazione e feedback in `MetconSection.tsx`.

Fino ad allora `B-1` resta **bloccata**.

---

## 3. Verifica EMOM: warning informativo non bloccante (`all_movements`, `n = 6`)

È stato verificato che i contratti esistenti permettono già di veicolare il warning senza nuovi tipi né modifiche a UI/scoring:

- `GeneratedMetcon.reasons: string[]` (`src/utils/metconGenerator.ts:2748–2767`) è già letto da `extractAdditionalDiagnosticNotes()` (`src/utils/metconUiOptions.ts:777–832`) e visualizzato in `MetconDiagnosticsDetailsPanel.tsx` (righe `122, 472`) senza richiedere nuove chiavi `MetconEngineDiagnosticCode`.
- `MetconTemporalFeasibilityReport.rationale` (`src/utils/metconTiming.ts:1052–1054`) include già esplicitamente `finestra per movimento ${availableWorkWindowSecPerMovement}s`.
- Il valore `availableSecPerMovement` va preso esclusivamente dal piano reale (`EmomExactPlan.availableSecPerMovement` in `metconTiming.ts:208, 313–316` o `availableWorkWindowSecPerMovement` in `metconTiming.ts:1084`).
- Nessuna soglia fisiologica arbitraria, nessuna velocità inventata, nessun impatto su `evaluateEmomTemporalFeasibility()`, scoring Pareto o hard filter.

**Decisione formalizzata:** `D3-3` (**APPROVATO**).

---

## 4. Verifica `isPersistableToRoutine` e `toMetconConfig()`

Confronto diretto tra `metconGenerator.ts:3385–3389` e `metconGenerator.ts:4824–4880`:

| Condizione verificata | `isPersistableToRoutine` attuale (`3385–3389`) | `toMetconConfig()` attuale (`4700–4880`) | Contratto formalizzato (`D3-4`) |
|---|---|---|---|
| `gen.status === 'complete'` | Implicito (impostato nel ramo `complete`) | Controllato (`4828`) | Obbligatorio |
| `gen.intervalSequence` presente | Implicito | Controllato (`4710`) | Obbligatorio |
| `buildIntervalExecutionPlan(intervalSequence).ok` | Implicito (dalla composizione) | Controllato (`4715–4721`) | Obbligatorio |
| `durationEvaluability === 'evaluable'` | Solo in `OR` con `timeCapSec > 0` (**BUG**) | Obbligatorio (`4849–4864`) | Obbligatorio |
| `prescribedDurationSec` finito e `> 0` | Solo in `OR` con `timeCapSec > 0` (**BUG**) | Obbligatorio (`4851–4853`) | Obbligatorio |
| `timeCapSec > 0` da solo | Rendeva **`true`** (**BUG**) | **Lancia eccezione** (`4856–4860`) | **Deve dare `false`** |
| Promozione `timeCapSec -> durationSec` o sentinella `0` | Vietato nei contratti D2 | Vietato (`4858, 4870`) | Vietato |

La verifica evidenzia inoltre che oggi nessun componente UI in `src/components/` controlla `isPersistableToRoutine` prima di chiamare `toMetconConfig()` (`MetconGeneratorModal.tsx:548`, `RoutineEditorModal.tsx:1450`). Il riallineamento di `isPersistableToRoutine` in `MCP-3-C` ristabilisce l'invariante `isPersistableToRoutine === true ⇔ toMetconConfig() ammissibile` (a parità di integrità degli snapshot, con `E1-SF` invariato e separato).

---

## 5. Verifica `isActivatableLive`

`toMetconResultLog()` (`metconGenerator.ts:4760–4789`) **non è condizione sufficiente** per garantire una corretta attivazione ed esecuzione live di un `interval`:
- non crea `intervalState` né `activeTimerStartedAt`;
- non verifica il comportamento di `WorkoutContext.startMetconWorkout()` (`1958–2025`, dove `intervalCanRun` parte a `false` su un log nuovo);
- non garantisce la gestione delle transizioni `awaiting_prescription` in `MetconSection.tsx`;
- non garantisce l'applicazione di `timeCapSec` (vedi §2).

**Decisione formalizzata:** `D3-5` (**APPROVATO**) — non introdurre `isActivatableLive` in `MCP-3-C`.

---

## 6. Verifica definitiva della matrice EMOM (`resolveExactEmomPlansForDuration`)

Eseguito probe read-only diretto con `npx tsx -e` sull'implementazione reale `src/utils/metconTiming.ts:218–322`.  
`EMOM_SUPPORTED_INTERVALS_SEC`: `[30, 45, 60, 90, 120]`.  
Priorità `alternating_station`: `[60, 45, 90, 30, 120]` (`metconTiming.ts:211`).

### 6.1 Dettaglio verifica `d = 24 min (1440s)` in `alternating_station`

| `n` | Esito | Piani restituiti (in ordine di priorità) | Intervalli esclusi e motivo matematico |
|---|---|---|---|
| **`3`** | **FATTIBILE (`3` piani)** | 1. `60s`, `targetRounds=8`, `totalIntervals=24`, `1440s (24 min)`, `avail=60s`<br>2. `30s`, `targetRounds=16`, `totalIntervals=48`, `1440s (24 min)`, `avail=30s`<br>3. `120s`, `targetRounds=4`, `totalIntervals=12`, `1440s (24 min)`, `avail=120s` | `45s` (`rot=135s`, `1440 % 135 = 90 ≠ 0`)<br>`90s` (`rot=270s`, `1440 % 270 = 90 ≠ 0`) |
| **`6`** | **FATTIBILE (`3` piani)** | 1. `60s`, `targetRounds=4`, `totalIntervals=24`, `1440s (24 min)`, `avail=60s`<br>2. `30s`, `targetRounds=8`, `totalIntervals=48`, `1440s (24 min)`, `avail=30s`<br>3. `120s`, `targetRounds=2`, `totalIntervals=12`, `1440s (24 min)`, `avail=120s` | `45s` (`rot=270s`, `1440 % 270 = 90 ≠ 0`)<br>`90s` (`rot=540s`, `1440 % 540 = 360 ≠ 0`) |

**Rettifica al report `MCP-3-P0`:** l'indicazione in prosa che definiva `24` infattibile per `n = 3` e `n = 6` era errata; la lista `{3,6,9,12,15,18,21,24,27,30,33}` era corretta.

### 6.2 Matrice completa verificata (`d = 1..35`)

| Modalità | `n` | Conteggio | Durate fattibili (`OK`) | Durate infattibili (`KO`) |
|---|---|---|---|---|
| `alternating_station` | `1` *(1)* | `35/35` | `1..35` | `[]` |
| `alternating_station` | `2` | `35/35` | `1..35` | `[]` |
| `alternating_station` | `3` | `11/35` | `3,6,9,12,15,18,21,24,27,30,33` | `1,2,4,5,7,8,10,11,13,14,16,17,19,20,22,23,25,26,28,29,31,32,34,35` |
| `alternating_station` | `4` | `23/35` | `2,3,4,6,8,9,10,12,14,15,16,18,20,21,22,24,26,27,28,30,32,33,34` | `1,5,7,11,13,17,19,23,25,29,31,35` |
| `alternating_station` | `5` | `7/35` | `5,10,15,20,25,30,35` | `1,2,3,4,6,7,8,9,11,12,13,14,16,17,18,19,21,22,23,24,26,27,28,29,31,32,33,34` |
| `alternating_station` | `6` | `11/35` | `3,6,9,12,15,18,21,24,27,30,33` | `1,2,4,5,7,8,10,11,13,14,16,17,19,20,22,23,25,26,28,29,31,32,34,35` |
| `all_movements` | `1..6` *(1)* | `35/35` | `1..35` (ogni `n`) | `[]` |

*(1) Resta valido il vincolo legacy `functionalMovements.length >= 2` in `src/utils/metconValidation.ts:1314`.*

---

## 7. Decisioni `FOR TIME` e cleanup separati

Confermati **fuori perimetro `MCP-3`** (nessuna sottofase creata in `MCP-3`):
- `MetconConfig.durationSec = timeCapSec` su `for_time` resta proiezione legacy per Backup V2; separazione semantica completa rimandata a eventuale migrazione Backup V3.
- `targetRounds` su `for_time` resta invariato (`3 / 4 / 5` per intensità), senza stima della durata.
- `WorkoutContext.tsx:1908` (promozione `mc.durationSec -> timeCapSec` su `interval`) e `2229–2231` (sentinella `prescribedDurationSec ?? 0`) restano fuori scope.
- `E1-SF` (`metconGenerator.ts:4670–4690`) resta tracciato separatamente.
- `MCP-R4C / OQ-7` (`intervalEngine.ts:374`) resta fase isolata separata.

---

## 8. Piano `MCP-3` aggiornato (PROPOSTO — NON AUTORIZZATO)

| Sottofase | Responsabilità | File autorizzabili | Dipendenze | Test | Criteri di accettazione | Condizioni di STOP |
|---|---|---|---|---|---|---|
| **`MCP-3-A`** | Policy ceiling statico `35 min (2100s)` in policy, normalizzazione e validatore (nessun clamp). | `src/utils/metconDurationPolicy.ts`, `src/utils/metconProfiles.ts`, `src/utils/metconValidation.ts`, test mirati duration/timing. | Approvazione `ADR-M434-MCP-3`. | Boundary `35`, `35.001`, `36`, `60`, `0`, `-1`, `NaN`, `Infinity`; `tsc`. | Rifiuto esplicito `> 35'` senza clamp; unica fonte `resolveInitialMaxMetconDurationMin()`; Backup V2 invariato. | Test di policy che richiedano `> 35'` senza motivazione legacy/esenzione. |
| **`MCP-3-B`** | Fattibilità EMOM (`d = 24` testato, fix diagnostica adattiva `1926–1940`, nota informativa `all_movements` `n=6` via `reasons[]`) e ceiling `INTERVAL` (`desiredDurationSec`, `prescribedDurationSec`, `deterministicKnownDurationSec`, `timeCapSec` se presente — **senza** renderlo obbligatorio finché `B-1` aperta). | `src/utils/metconTiming.ts`, `src/utils/metconIntervalComposer.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconValidation.ts`, test EMOM e INTERVAL. | `MCP-3-A`. | Matrice EMOM incl. `n=3,6, d=24`; EMOM adattivo `d=11`; nota `all_movements n=6`; `interval` `evaluable > 2100s`, `mixed known > 2100s`, `timeCapSec > 2100s` esplicito e assenza cap consentita. | Zero falsa garanzia di cap runtime; nessuna velocità inventata; `G-10` (`64`/`2400`) e `E1-SF` invariati. | Qualsiasi necessità di modificare `intervalEngine.ts` o `WorkoutContext.tsx`. |
| **`MCP-3-C`** | Coerenza persistenza: riallineare `isPersistableToRoutine` a tutte le condizioni di `toMetconConfig()` (nessun `isActivatableLive`). | `src/utils/metconGenerator.ts` (calcolo `isPersistableToRoutine` e `persistenceBlockReason`), test `metconIntervalPersistence.test.ts`, `metconGeneratorMultiMovement.test.ts`. | `MCP-3-B`. | `interval` non deterministico con `timeCapSec` → `isPersistableToRoutine === false` e `toMetconConfig()` lancia; `evaluable` valido → `true` e conversione OK; nessun sentinel `0`. | Corrispondenza esatta tra flag e conversione reale in `MetconConfig`. | Dipendenze impreviste da `isPersistableToRoutine` in file fuori perimetro. |
| **`MCP-3-D`** | Verifica diagnostica UI (nessun redesign), verifica che la nota EMOM `all_movements n=6` sia visibile e che non compaiano false garanzie `timeCapSec`, regression suite completa e build. | `src/utils/metconUiOptions.ts` (solo se necessario), `src/components/MetconGeneratorModal.tsx` (solo binding minimo), test UI mapper/modale. | `MCP-3-C`. | `npx tsc --noEmit`, suite Vitest completa, build PWA. | Zero regressioni P0/P1 su WOD D6, S1/S2/S3, Backup V2 e determinismo. | Qualsiasi modifica richiesta a Backup V2, R4 o `WorkoutContext.tsx`. |

---

## 9. Verifiche eseguite e limiti ambientali

### 9.1 File creati / aggiornati (sola documentazione)
- **Creato:** `docs/adr/ADR-M434-MCP-3-temporal-policy-decisions.md`
- **Creato:** `docs/audit/MCP-3-DA-R1-runtime-contract-and-decision-formalization-report.md`
- **Aggiornato:** `docs/audit/MCP-0-decision-matrix-and-roadmap.md` (aggiornamento chirurgico delle righe `OQ-3` e `MCP-3` per allinearle a `ADR-M434-MCP-3` e alla questione bloccante `B-1`).

### 9.2 File NON modificati
- Zero modifiche a `src/`, test, tipi, configurazioni, UI, Backup V2 (`BACKUP_SCHEMA_VERSION = 2`), `src/utils/intervalEngine.ts`, catalogo, `catalogFingerprint`, WOD predefiniti, `E1-SF`, `MCP-R4C`, `G-10`, budget `64` o limite `2.400` tuple.

### 9.3 Verifiche read-only eseguite
- Ispezioni mirate e grep su `src/context/WorkoutContext.tsx`, `src/components/MetconSection.tsx`, `src/components/MetconGeneratorModal.tsx`, `src/components/MetconHubModal.tsx`, `src/components/MetconDiagnosticsDetailsPanel.tsx`, `src/utils/calorieCalculator.ts`, `src/utils/metconTiming.ts`, `src/utils/intervalEngine.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconUiOptions.ts`, `src/types/metconEngine.ts`.
- Probe read-only `npx tsx -e` su `resolveExactEmomPlansForDuration()` (`alternating_station` e `all_movements`, `n = 1..6`, `d = 1..35`, dettaglio `n = 3, 6` con `d = 24`) — exit code `0`.

### 9.4 Limitazioni ambientali dichiarate
- `NO_GIT` (assenza `.git`; nessun `git diff` eseguito né dichiarato).
- `NO_ESLINT_CONFIG` (`npm run lint` esegue `tsc --noEmit`).
- Suite Vitest completa e build non eseguite (fase documentale STRICT READ-ONLY).

**ARRESTO OBBLIGATORIO:** nessuna fase implementativa (`MCP-3-A..D`) è autorizzata. In attesa di revisione utente e decisione su `B-1` prima di procedere.

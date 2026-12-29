# ADR-M434-MCP-3 — Decisioni Architetturali sulla Policy Temporale METCON

**Codice:** `ADR-M434-MCP-3`  
**Fase:** `M.4.3.4-MCP-3-DA-R1`  
**Data:** 29 dicembre 2026  
**Workspace:** `/app/applet`  
**Stato documento:** `FORMALIZED — STRICT READ-ONLY (NO IMPLEMENTATION AUTHORIZED)`  
**Audit di input:** `docs/audit/MCP-3-P0-temporal-policy-preimplementation-design-report.md`  
**Audit di verifica associato:** `docs/audit/MCP-3-DA-R1-runtime-contract-and-decision-formalization-report.md`

---

## 1. Contesto e vincoli invariabili

Questa ADR formalizza le decisioni architetturali e di prodotto necessarie prima di autorizzare l'implementazione della policy temporale `MCP-3`.

Restano confermati e non riaperti:
- `MCP-2-C` = **ACCEPTED**;
- `G-10` = **OPEN** (trade-off documentato; budget `64`, limite `2.400` tuple, DA-1/DA-2 e Pareto 5D invariati);
- `E1-SF` = **OPEN** (finding separato in `resolveIntervalMovementForPersistence()`);
- `MCP-R4C / OQ-7` = **OPEN** (discrepanza `src/utils/intervalEngine.ts:374`, fase separata);
- `BACKUP_SCHEMA_VERSION = 2` invariato;
- `src/utils/intervalEngine.ts` (runtime R4) read-only in tutto il perimetro `MCP-3`;
- catalogo (`defaultVariants.ts`), `catalogFingerprint` e libreria dei 64 WOD predefiniti invariati;
- nessuna progressione storica D3 (`MCP-4`) né utilizzo di `WorkoutSessionLog.durationSec`.

---

## 2. Decisioni APPROVATE

### D3-1 — Ceiling iniziale di 35 minuti (`2100s`), senza clamp silenzioso
- **Stato:** **APPROVATO**
- La durata massima iniziale del blocco METCON è **35 minuti (`2100s`)**.
- Il valore è un **ceiling massimo**, mai una durata-obiettivo.
- Richieste con `durationMin > 35`, `desiredDurationSec > 2100`, `timeCapSec > 2100`, `prescribedDurationSec > 2100` o `deterministicKnownDurationSec > 2100` devono essere **rifiutate esplicitamente** con diagnostica strutturata.
- È vietato qualsiasi clamp silenzioso a `35 min` / `2100s`.
- Unica fonte di verità runtime: `resolveInitialMaxMetconDurationMin()` (o wrapper applicabile) in `src/utils/metconDurationPolicy.ts`.

### D3-2 — Separazione rigorosa dei concetti temporali e cardinalità
- **Stato:** **APPROVATO**
- Restano distinti senza promozioni reciproche: `requestedDurationMin` / `desiredDurationSec`, `prescribedDurationSec`, `estimatedDurationSec`, `timeCapSec` e durata effettiva (`elapsedTimeSec` / `actualElapsedSec`).
- `null` / `undefined` non equivalgono a `0`; nessun valore sentinella `0` su output `complete`.
- La durata viene valutata congiuntamente alla cardinalità (`<= 6` movimenti distinti complessivi, funzionali + cardio) e alla struttura del protocollo (`amrap`, `for_time`, `emom`, `interval`).

### D3-3 — Warning informativo non bloccante per EMOM `all_movements` a 6 movimenti
- **Stato:** **APPROVATO**
- Quando un piano EMOM generato ha `emomMode === 'all_movements'` e `movementsCount === 6`, il generatore può emettere un **nota/warning informativo non bloccante** che riporti il valore reale di `availableSecPerMovement` derivato da `EmomExactPlan` / `MetconTemporalFeasibilityReport.availableWorkWindowSecPerMovement`.
- Vincoli tassativi:
  - nessuna soglia fisiologica arbitraria (es. nessuna soglia inventata tipo «sotto X secondi è pericoloso»);
  - nessuna velocità esecutiva inventata per movimenti a ripetizioni, calorie o distanza;
  - i movimenti non in `secondi` restano `not_evaluable` (`occupiedWorkSec = null`, `residualRestSec = null`);
  - non modifica il piano, non influenza scoring né selezione Pareto e **non è un hard filter**.
- **Veicolo diagnostico selezionato:** riutilizzo dei canali già esistenti senza nuovi contratti complessi:
  - `reasons: string[]` su `GeneratedMetcon` (`src/utils/metconGenerator.ts:2748–2767`), automaticamente esposto da `extractAdditionalDiagnosticNotes()` (`src/utils/metconUiOptions.ts:777–832`) in `MetconDiagnosticsDetailsPanel.tsx`;
  - in aggiunta, `temporalFeasibility.rationale` (`src/utils/metconTiming.ts:1052–1054`) riporta già `finestra per movimento ${availableWorkWindowSecPerMovement}s`.

### D3-4 — Contratto canonico di `isPersistableToRoutine`
- **Stato:** **APPROVATO**
- `isPersistableToRoutine` su `IntervalGeneratedMetcon` rappresenta esclusivamente l'**effettiva convertibilità in `MetconConfig` tramite `toMetconConfig()`**.
- Condizioni congiunte obbligatorie per `isPersistableToRoutine === true` su `interval`:
  1. output con `status === 'complete'`;
  2. `intervalSequence` presente e valida rispetto a `buildIntervalExecutionPlan(intervalSequence).ok === true`;
  3. `durationEvaluability === 'evaluable'` nel `durationSummary` restituito dal piano canonico;
  4. `prescribedDurationSec` numerico, finito e strettamente `> 0`;
  5. nessuna promozione di `timeCapSec` a `durationSec` e nessun valore sentinella `0`.
- Un `interval` non deterministico (`partially_evaluable` / `not_evaluable`) deve **sempre** avere `isPersistableToRoutine === false`, anche in presenza di un `timeCapSec > 0` valido.
- `toMetconConfig()` mantiene invariati tutti i suoi controlli difensivi runtime (`status`, `intervalSequence`, `buildIntervalExecutionPlan`, `durationEvaluability`, `prescribedDurationSec > 0`).
- La validità dell'output generato, l'ammissibilità semantica della sequenza e la possibilità effettiva di conversione in `MetconConfig` restano concetti distinti.

### D3-5 — `isActivatableLive` NON introdotto in `MCP-3-C`
- **Stato:** **APPROVATO**
- Il flag `isActivatableLive` **non verrà introdotto** in `MCP-3-C`.
- Motivazione verificata sul codice: `toMetconResultLog()` verifica solo `status === 'complete'`, validità di `intervalSequence` / `buildIntervalExecutionPlan()` e snapshot dei movimenti, ma **non** esegue il lifecycle runtime di `WorkoutContext.startMetconWorkout()` (che inizializza `intervalState`, lascia `activeTimerStartedAt` spento finché l'utente avvia il timer da `MetconSection.tsx` e non garantisce il rispetto di `timeCapSec` su `interval`).
- La capacità di costruire un `MetconResultLog` resta distinta dalla capacità di avviare e governare correttamente un allenamento live.

---

## 3. Decisioni APPROVATE CON CONDIZIONI

### D3-6 — Applicazione del ceiling 35' su `INTERVAL` per la parte effettivamente garantibile
- **Stato:** **APPROVATO CON CONDIZIONI**
- Si applica il ceiling `2100s` in `MCP-3` ai soli valori **effettivamente controllabili dal generatore/validatore senza alterare R4**:
  - `desiredDurationSec > 2100` → rifiuto esplicito;
  - `timeCapSec > 2100` (quando fornito esplicitamente) → rifiuto esplicito;
  - `prescribedDurationSec > 2100` (per `interval` deterministico `evaluable`) → rifiuto esplicito;
  - `deterministicKnownDurationSec > 2100` (per `interval` non deterministico) → rifiuto esplicito.
- **Condizione vincolante:** la diagnostica e la UI non devono mai dichiarare che `timeCapSec` garantisce l'arresto automatico del timer live sugli `interval`, finché non sarà implementata la fase separata sul runtime di esecuzione (vedi §5).

### D3-7 — Correzione matrice EMOM (`d = 24`) e diagnostica adattiva
- **Stato:** **APPROVATO CON CONDIZIONI**
- La verifica su `resolveExactEmomPlansForDuration()` conferma che `alternating_station` con `d = 24 min (1440s)` è **FATTIBILE** sia per `n = 3` (intervalli `60s×8r`, `30s×16r`, `120s×4r`) sia per `n = 6` (`60s×4r`, `30s×8r`, `120s×2r`), con esclusione dei soli intervalli `45s` e `90s`.
- In `MCP-3-B` va corretta la diagnostica adattiva EMOM (`src/utils/metconGenerator.ts:1926–1940`) affinché riporti tutte le cardinalità valutate (non solo `sortedTargetFnCounts[0]`), mantenendo la separazione da `budgetHit`.
- **Condizione:** nessun test o codice del resolver `resolveExactEmomPlansForDuration()` viene modificato in `MCP-3-DA-R1`; i test di regressione su `d = 24` entreranno solo in `MCP-3-B`.

---

## 4. Decisioni RINVIATE (fuori perimetro `MCP-3`)

| Tema | Stato | Motivo del rinvio / Fase futura |
|---|---|---|
| Separazione semantica persistente `for_time` (`MetconConfig.durationSec` vs `timeCapSec`) | **RINVIATO** | `MetconConfig.durationSec = timeCapSec` resta proiezione legacy; la separazione richiede eventuale migrazione Backup V3 dedicata. |
| `targetRounds` dinamici su `for_time` in funzione della durata | **RINVIATO** | Resta cablato sull'intensità (`3 / 4 / 5`) per non inventare ritmi di completamento. |
| Promozioni improprie in `WorkoutContext.tsx:1908` e `2229–2231` | **RINVIATO** | Cleanup isolato di `WorkoutContext.tsx` fuori dal perimetro `MCP-3`. |
| `E1-SF` (`resolveIntervalMovementForPersistence` fallback per `name`) | **RINVIATO** | Tracciato separatamente dal workstream `MCP`. |
| `MCP-R4C / OQ-7` (`intervalEngine.ts:374` `estimatedDurationSec: prescribedDurationSec`) | **RINVIATO** | Fase isolata runtime R4; `intervalEngine.ts` è read-only. |
| Progressione storica dinamica D3 (`> 35 min`) | **RINVIATO** | Bloccata finché non vengono approvati i parametri `MCP-4`. |
| `G-10` (distribuzione budget `64` tra partizioni adattive) | **RINVIATO (`OPEN`)** | Trade-off documentato da `MCP-2-C-R2`. |

---

## 5. Questione ancora BLOCCANTE

### B-1 — Obbligatorietà di `timeCapSec <= 2100` su `INTERVAL` non deterministico
- **Stato:** **BLOCCATO — IN ATTESA DI DECISIONE / FASE RUNTIME DEDICATA**
- **Evidenza verificata (`MCP-3-DA-R1`):** il runtime di esecuzione live **NON applica** `timeCapSec` per `type === 'interval'`:
  - `src/utils/metconTiming.ts:653–658` (`resolveMetconTimeCapSec`) ignora `metcon.timeCapSec` su `interval`;
  - `src/context/WorkoutContext.tsx:738–855` (`syncMetconTimer`) esegue `return;` alla riga `854` senza mai controllare `capToReach`;
  - `src/utils/calorieCalculator.ts:318–350` (`resolveMetconElapsedSec`) non applica `metcon.timeCapSec` su `interval`;
  - `src/utils/calorieCalculator.ts:414–417, 537–539` e `src/utils/intervalEngine.ts:818–839` non prevedono terminazione per `time_cap_reached` su `interval`.
- **Conseguenza vincolante:** rendere oggi `timeCapSec` obbligatorio su ogni `interval` non deterministico **introdurrebbe una falsa garanzia temporale**.
- **Soluzione proposta (richiede autorizzazione separata prima di eventuale esecuzione):**
  - introdurre una fase runtime dedicata (es. `MCP-R4-CAP` o analoga, separata da `MCP-3`) per estendere `resolveMetconTimeCapSec` / `syncMetconTimer` / `computeIntervalTimerOutcome` / `MetconSection.tsx` all'effettivo arresto al `timeCapSec` su `interval` — oppure, in alternativa, mantenere `timeCapSec` **strettamente opzionale e puramente informativo** fino ad allora.
- Finché `B-1` resta aperta, in `MCP-3-B` **`timeCapSec` NON deve essere reso obbligatorio sugli `interval` non deterministici** (ma se fornito esplicitamente dall'utente deve comunque essere `finite > 0` e `<= 2100s`).

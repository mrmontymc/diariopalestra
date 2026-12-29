# MCP-3-P0 — Temporal Policy & Cross-Format Feasibility Pre-Implementation Audit

**Fase:** `M.4.3.4-MCP-3-P0`  
**Data:** 29 dicembre 2026  
**Workspace:** `/app/applet`  
**Modalità:** **STRICT READ-ONLY** — Audit architetturale e di fattibilità pre-implementativa  
**Deliverable unico:** `docs/audit/MCP-3-P0-temporal-policy-preimplementation-design-report.md`  
**Stato fasi di contesto:** `MCP-2-C` = **ACCEPTED** · `G-10` = **OPEN** (trade-off documentato) · `E1-SF` = **OPEN** (tracciato separatamente) · `MCP-R4C / OQ-7` = **OPEN** (separato, fuori scope)

> **Convenzione epistemicamente rigorosa (IronTrack):**  
> - **APPROVATO:** decisione esplicitamente confermata dall'utente / ADR approvati.  
> - **IMPLEMENTATO:** comportamento verificato direttamente nel codice sorgente.  
> - **VERIFICATO:** risultato confermato mediante ispezione diretta o probe read-only eseguiti in questa sessione.  
> - **DICHIARATO:** informazione proveniente da report/audit precedenti non rieseguita integralmente qui.  
> - **PROPOSTO:** soluzione architetturale o sottofase suggerita, non ancora autorizzata né implementata.  
> - **NON DETERMINATO:** dato o comportamento non accertabile staticamente o senza ulteriore decisione di prodotto.

---

## 1. Sintesi esecutiva

L'audit `MCP-3-P0` conferma che **il contratto temporale unificato con tetto iniziale di 35 minuti (`2100s`) è implementabile senza modificare Backup V2 (`BACKUP_SCHEMA_VERSION = 2`) e senza modificare il motore runtime R4 (`src/utils/intervalEngine.ts`)**, a condizione di rispettare due vincoli precisi:

1. Per `for_time`, mantenere la proiezione legacy `MetconConfig.durationSec = timeCapSec` verso Backup V2 finché non sarà eventualmente autorizzata una migrazione schema dedicata.
2. Per `interval` non deterministico (`partially_evaluable` / `not_evaluable`), continuare a escludere la persistenza in routine (`toMetconConfig()`) mantenendo rigorosamente `prescribedDurationSec: null` e `durationMin: null`, senza mai promuovere `timeCapSec` a durata prescritta.

### Evidenze principali verificate

- **Il tetto di 35 minuti oggi NON è applicato in alcun punto runtime.** `METCON_INITIAL_MAX_DURATION_MIN = 35` e `resolveInitialMaxMetconDurationMin()` (`src/utils/metconDurationPolicy.ts:216,222–223`) hanno **zero chiamanti** in `src/` fuori dai test. `validateRequestedDurationMin()`, `parseCustomDurationMinutesInput()`, `normalizeMetconGenerationRequest()`, `composeIntervalSequence()` e `generateRandomMetcon()` accettano valori arbitrari `> 0` (verificato end-to-end con `36 min` su `amrap`, `for_time`, `emom`, `186.67 min` su `interval` `timed_only` e `4120s` noti su `interval` `mixed`).
- **Esiste una discrepanza dimostrata tra `isPersistableToRoutine` e `toMetconConfig()` su `interval`.** In `src/utils/metconGenerator.ts:3385–3389`, `isPersistableToRoutine` vale `hasDeterministicTotalDuration || (effectiveTimeCapSec > 0)`, mentre `toMetconConfig()` (`src/utils/metconGenerator.ts:4838–4864`) lancia un errore quando `durationEvaluability !== 'evaluable'` anche in presenza di `timeCapSec: 600` (probe end-to-end confermato: `isPersistableToRoutine = true`, `toMetconConfig()` ha lanciato eccezione, `toMetconResultLog()` ha avuto successo).
- **Esistono due promozioni improprie pre-esistenti in `src/context/WorkoutContext.tsx`** (fuori scope `MCP-3`, segnalate per tracciabilità): alla riga `1908` `mc.durationSec` viene promosso a `metconLog.timeCapSec` su `interval` quando `mc.timeCapSec` manca; alle righe `2229–2231` viene usato il valore sentinella `prescribedDurationSec ?? 0` in `saveActiveSessionAsRoutine`.
- **EMOM presenta una forte interazione aritmetica cardinalità × durata.** In modalità `alternating_station` sull'intervallo `1..35 min` (con intervalli supportati `[30, 45, 60, 90, 120]s`), `n=3` e `n=6` sono fattibili solo in `11/35` durate e `n=5` solo in `7/35`. In modalità `all_movements`, tutte le `35/35` durate risultano divisibili per ogni `n=1..6`, ma a `n=6` la finestra per movimento scende a `5–20s` senza che i movimenti a ripetizioni/calorie/distanza siano scartati (restano correttamente `not_evaluable`, senza inventare velocità esecutive). È stato inoltre confermato un limite diagnostico in `src/utils/metconGenerator.ts:1926–1940`: su EMOM adattivo infattibile viene riportato solo `sortedTargetFnCounts[0]`, mascherando il fallimento dell'intero insieme di cardinalità.
- **Discrepanza R4 confermata e isolata (`OQ-7 / MCP-R4C`):** `src/utils/intervalEngine.ts:374` imposta `estimatedDurationSec: prescribedDurationSec` per `interval` deterministico `evaluable` (probe: `prescribed=132`, `estimatedInSummary=132`, `estimatedInTiming=null`). Non va toccato in `MCP-3`.
- **Gap separato `E1-SF` confermato e isolato:** `resolveIntervalMovementForPersistence()` (`src/utils/metconGenerator.ts:4670–4690`) invoca ancora `buildMetconMovementSemanticSnapshot({ variantId, name, variants })`, che può ricadere sul match per `name` quando `variantId` manca o è vuoto. Resta `OPEN — TRACKED SEPARATELY`.

---

## 2. Decisioni di prodotto già approvate

| Decisione | Stato | Riferimento | Impatto su `MCP-3` |
|---|---|---|---|
| Tetto iniziale di durata METCON pari a **35 minuti (`2100s`)** | **APPROVATO** | `ADR-M434-MCP-0-movement-count-and-duration-policy.md`, `metconDurationPolicy.ts:216` | Nessun clamp silenzioso: le richieste `> 35 min` vanno respinte esplicitamente con diagnostica strutturata. |
| Pool casuale predefinito `[9,10,11,12,13,14,15]` min e chip UI `[9,10,12,14,15]` min | **IMPLEMENTATO / APPROVATO** | `metconDurationPolicy.ts:38–40,46–48` | Tutti ampiamente sotto il tetto di `35 min`; nessuna modifica necessaria al pool. |
| Limite massimo 6 movimenti distinti (`funzionali + cardio <= 6`); 6 è un tetto, non un obiettivo | **APPROVATO** | `ADR-M434-MCP-2-multi-movement-decisions.md`, `MCP-2-C` | Invariante di cardinalità da incrociare con la durata senza introdurre distribuzioni obbligatorie. |
| Nessuna promozione silenziosa tra durata richiesta, prescritta, stimata, `timeCapSec` e durata effettiva | **APPROVATO** | Principi di integrità IronTrack §5, `MCP-3-P0` | `null` / `undefined` ≠ `0`; nessuna velocità inventata per movimenti a rip/cal/dist. |
| `MCP-2-C` accettata; `G-10` lasciato aperto come trade-off documentato | **APPROVATO** | `MCP-2-C-R2-G10-recommendation-validity-report.md` | Nessuna modifica a budget `64`, limite `2.400` tuple, DA-1/DA-2, Pareto 5D, `totalScore: null`. |
| Nessuna modifica a `intervalEngine.ts` (R4 runtime), Backup V2 (`BACKUP_SCHEMA_VERSION = 2`), `defaultVariants.ts` | **APPROVATO** | Vincoli di perimetro `MCP-3-P0` | `MCP-R4C` e migrazione semantica `for_time` in Backup V2 restano fasi separate. |
| Nessuna progressione storica basata su D3 (`MCP-4`) né uso di `WorkoutSessionLog.durationSec` | **APPROVATO** | Vincoli di perimetro `MCP-3-P0` | Il tetto iniziale resta statico e indipendente dallo storico sedute. |
| `E1-SF` rimane tracciato separatamente | **APPROVATO** | `R5-2-2-E1-persistence-adapter-implementation-report.md` | Non toccare `resolveIntervalMovementForPersistence()` in `MCP-3`. |

---

## 3. File e funzioni effettivamente esaminati

Ispezionati in modalità STRICT READ-ONLY (nessuna modifica):

| File | Range / Ambito ispezionato | Funzioni / simboli rilevanti verificati |
|---|---|---|
| `src/utils/metconDurationPolicy.ts` | Completo (`1–686`) | `METCON_DEFAULT_RANDOM_DURATION_POOL_MIN` (`38–40`), UI chips (`46–48`), `validateRequestedDurationMin` (`187–197`), `METCON_INITIAL_MAX_DURATION_MIN = 35` (`216`), `resolveInitialMaxMetconDurationMin` (`222–223`), `parseCustomDurationMinutesInput` (`234–259`). |
| `src/utils/metconTiming.ts` | Completo (`1–1496`) | `EMOM_SUPPORTED_INTERVALS_SEC`, `resolveExactEmomPlansForDuration`, `evaluateEmomTemporalFeasibility`, `requiresDurationEqualsTimeCap`, vincoli `for_time` (`666–668`). |
| `src/utils/metconIntervalComposer.ts` | Completo (`1–1342`) | `composeIntervalSequence` (`1103–1258`), `MAX_ROUNDS_SEARCH = 10_000`, assenza di controllo `maxDurationSec`. |
| `src/utils/intervalEngine.ts` | Completo (`1–841`, read-only) | `buildIntervalExecutionPlan`, `estimatedDurationSec: prescribedDurationSec` (`374`). |
| `src/utils/metconValidation.ts` | Completo (`1–1590`) | `validateGeneratedMetcon` (`1231–1590`; righe `1268–1340` reverificate verbatim: controllo `durationMin`, `timeCapSec`, `for_time` legacy `1280–1301`, `functionalMovements.length < 2` `1314`). |
| `src/utils/metconGenerator.ts` | Sezioni mirate (`105–135`, `185–325`, `355–430`, `485–535`, `1420–1600`, `1730–2000`, `2080–2210`, `2300–2550`, `2620–2815`, `2900–3620`, `3700–4435`, `4470–4640`, `4655–4905`) | `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (`122`), `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (`123`), pool/tuple caps (`299–301`), sentinella failure `0` (`512–513`, `4245–4246`), diagnostica EMOM (`1926–1940`), budget vs validation (`2147–2186`), `for_time` `targetRounds` e cap (`2638`, `2643–2650`), `buildEffectiveIntervalOptions` (`2900–2944`), `isPersistableToRoutine` (`3385–3389`), `generateRandomMetcon` (`3909–3919`), `resolveIntervalMovementForPersistence` (`4670–4690`), `toMetconResultLog` (`4760–4789`), `toMetconConfig` (`4838–4864`), `for_time` `durationSec` (`4885`). |
| `src/utils/metconProfiles.ts` | Completo (`1–892`) | `normalizeMetconGenerationRequest` (`633–650`). |
| `src/utils/metconCandidateAdapter.ts` | Sezione mirata (`140–280`) | `scalePrescriptionForDuration` (`189–191`). |
| `src/utils/metconDomainContracts.ts` | Sezioni mirate (`1–260`, `515–620`) | Contratti di dominio e allineamento con timing/cardinalità. |
| `src/utils/metconUiOptions.ts` | Sezione mirata (`1–220` + grep) | Esposizione opzioni durata UI. |
| `src/types/metconEngine.ts` | Completo (`1–687`) | `GeneratorOptions`, `LegacyGeneratedMetcon`, `IntervalGeneratedMetcon`, `MetconIntervalDurationSummary`. |
| `src/types/metconDomain.ts` | Completo (`1–381`) | `MetconTimingContract`, `NormalizedMetconGenerationRequest`. |
| `src/types/workout.ts` | Sezione mirata (`330–505`) | `MetconConfig`, `MetconResultLog`, `WorkoutSessionLog`. |
| `src/utils/backupService.ts` | Sezioni mirate (`1345–1435`, `1700–1765` + grep) | Validazione `BACKUP_SCHEMA_VERSION = 2`: `MetconConfig.durationSec >= 0` (`1354`), `MetconResultLog.elapsedTimeSec >= 0` (`1717`). |
| `src/context/WorkoutContext.tsx` | Sezioni mirate (`1890–1925`, `2215–2245`, read-only) | Promozione `mc.durationSec -> timeCapSec` su `interval` (`1908`), sentinella `prescribedDurationSec ?? 0` (`2229–2231`). |
| `docs/adr/ADR-M434-MCP-0-movement-count-and-duration-policy.md` | Completo (`1–289`) | Policy di riferimento cardinalità e tetto 35'. |
| `docs/audit/R5-2-2-E1-persistence-adapter-implementation-report.md` | Completo (`1–217`) | Contesto persistenza adapter e `E1-SF`. |
| `src/tests/` (grep mirato) | `41` file di test individuati | Copertura esistente su `metconDurationPolicy.test.ts`, `metconProtocolTimingP0.test.ts`, `metconEmomChelseaR2.test.tsx`, `metconEmomModes.test.tsx`, `metconTemporalPrescriptionG04.test.ts`, `metconIntervalComposer.test.ts`, `metconIntervalPipeline.test.ts`, `metconIntervalPersistence.test.ts`, `metconGeneratorMultiMovement.test.ts`, `backupService.test.ts`. |

Verifiche grep aggiuntive eseguite:
- `METCON_INITIAL_MAX_DURATION_MIN` e `resolveInitialMaxMetconDurationMin` in `src/` esclusi i test: **0 chiamanti esterni** (`metconDurationPolicy.ts:216,222–223` uniche occorrenze).

---

## 4. Modello temporale attuale

### 4.1 Tabella dei cinque concetti temporali

| Concetto | Owner / Campi effettivi | Origine | Significato semantico | Unità | Disponibilità / Nullability | Consumatori principali | Conversioni attuali | Validazione / Persistenza |
|---|---|---|---|---|---|---|---|---|
| **1. `requestedDurationMin`** | `GeneratorOptions.durationMin`, `NormalizedMetconGenerationRequest.durationMin`; su `interval` mappato a `desiredDurationSec` (`durationMin * 60`) in `buildEffectiveIntervalOptions` (`metconGenerator.ts:2900–2944`). | Utente / preset UI / omesso (random pool `[9..15]` per legacy; assente per `interval`). | Durata desiderata in input al generatore. | min (legacy) / sec (`desiredDurationSec` su `interval`). | Opzionale (`undefined`/`null`). | `normalizeMetconGenerationRequest`, `generateRandomMetcon`, `validateGeneratedMetcon`, `composeIntervalSequence`. | `durationMin * 60 -> desiredDurationSec` (solo `interval`; alias `targetDurationSec` e conflitti respinti). | **Solo `finite > 0`**. **Nessun tetto `<= 35 min`** oggi. Non persistito direttamente. |
| **2. `prescribedDurationSec`** | `MetconTimingContract.prescribedDurationSec?`, `MetconIntervalDurationSummary.prescribedDurationSec: number \| null`, `MetconConfig.durationSec`; livello singolo movimento: `MetconMovementItem.durationSec?` (`prescriptionUnit === 'secondi'`). | Calcolo del piano (`amrap`, `emom`, `interval` `evaluable`). Per `for_time` non esiste nel dominio. | Durata prescritta dell'intero WOD (oppure del singolo movimento se `MetconMovementItem.durationSec`). | sec. | `amrap`/`emom`: sempre valorizzato in esecuzione riuscita. `for_time`: `undefined` in `MetconTimingContract`, ma alias del cap in `GeneratedMetcon.durationMin` e `MetconConfig.durationSec`. `interval`: numero solo se `durationEvaluability === 'evaluable'`, altrimenti rigorosamente `null` (`undefined` nel timing contract). | `metconTiming`, `toMetconConfig`, UI generator, `WorkoutContext`. | `durationMin = prescribedDurationSec / 60` (legacy). | Backup V2 richiede `MetconConfig.durationSec >= 0` (`backupService.ts:1354`). `toMetconConfig()` rifiuta `interval` non `evaluable`. |
| **3. `estimatedDurationSec`** | `MetconTimingContract.estimatedDurationSec: number \| null`, `MetconIntervalDurationSummary.estimatedDurationSec: number \| null`. | `metconDurationPolicy.ts` emette sempre `null`; **`intervalEngine.ts:374`** copia `prescribedDurationSec`. | Stima non misurata della durata totale. | sec. | Sempre `null` fuori da R4; uguale a `prescribedDurationSec` in R4 per `interval` `evaluable`. | Timing contract / summary `interval` / UI diagnostica. | Nessuna in `metconDurationPolicy`; promozione impropria in R4 (`intervalEngine.ts:374`, `OQ-7`). | Non persistito come misurazione. `intervalEngine.ts` non modificabile in `MCP-3`. |
| **4. `timeCapSec`** | `LegacyGeneratedMetcon.timeCapSec: number`, `IntervalGeneratedMetcon.timeCapSec: number \| null`, `MetconTimingContract.timeCapSec?`, `MetconConfig.timeCapSec?`, `MetconResultLog.timeCapSec?`. | Uguale alla finestra per `amrap`/`emom`; alias storico del cap per `for_time` legacy; opzionale esplicito per `interval`. | Limite massimo assoluto di tempo oltre il quale il WOD termina. | sec. | `amrap`/`emom`/`for_time` legacy: obbligatorio `> 0` su `complete` (`0` come sentinella su errori legacy alle righe `512–513`, `4245–4246`). `interval`: opzionale (`number \| null`), mai inventato. | `validateGeneratedMetcon`, `toMetconConfig`, `toMetconResultLog`, `WorkoutContext`. | `for_time` legacy: `durationMin = timeCapSec / 60`, `MetconConfig.durationSec = timeCapSec`. **`WorkoutContext.tsx:1908`**: promuove `mc.durationSec` a `timeCapSec` su `interval` se assente. | Backup V2 valida opzionalmente `timeCapSec`. Non deve mai essere promosso a `prescribedDurationSec`. |
| **5. Durata effettiva (`elapsedTimeSec` / `actualElapsedSec`)** | `MetconResultLog.elapsedTimeSec`, `MetconTimingContract.actualElapsedSec?`. **Distinto** da `WorkoutSessionLog.durationSec` (intera seduta). | Timer/registrazione reale utente a fine WOD. | Tempo realmente trascorso durante l'esecuzione del METCON. | sec. | Valorizzato solo post-esecuzione; `undefined`/`null` prima o se non registrato. | Storico, analisi, Backup V2. | Nessuna conversione da `prescribedDurationSec` o `timeCapSec` ammessa. | Backup V2 richiede numero finito `>= 0` (`backupService.ts:1717`). |

### 4.2 Verifiche sul tetto di 35 minuti allo stato attuale

Probe read-only eseguiti con `npx tsx -e` (exit `0`):
- `validateRequestedDurationMin(36)` → `{ ok: true }`; `validateRequestedDurationMin(60)` → `{ ok: true }`.
- `normalizeMetconGenerationRequest({ durationMin: 36, ... })` → `ok: true`.
- `generateRandomMetcon` con `36 min`:
  - `amrap 36m` → `complete`, `durationMin=36`, `timeCapSec=2160`.
  - `for_time 36m` → `complete`, `durationMin=36`, `timeCapSec=2160`.
  - `emom 36m` → `complete`, `durationMin=36`, `timeCapSec=2160`.
  - `interval` `100` round `timed_only` (1 cardio) → `complete`, `durationMin=186.6667`, `prescribedDurationSec=11200`.
  - `interval` `mixed` (`1+1`, `20` round, `restAfterSequenceSec=120`, `includeFinalRest=true`) → `complete`, `partially_evaluable`, `deterministicKnownDurationSec=4120`, `prescribedDurationSec=null`, `timeCapSec=null`, `isPersistableToRoutine=false`.
- `parseCustomDurationMinutesInput()` (`metconDurationPolicy.ts:234–259`) valida solo `finite > 0`, senza controllo di tetto massimo.

### 4.3 Sentinelle legacy e promozioni improprie censite

1. **`metconGenerator.ts:512–513, 4245–4246`:** in caso di fallimento legacy (`invalid_options`, `inventory_*`), restituisce `durationMin: 0, timeCapSec: 0` come sentinella (non presente su `complete` né su `interval`).
2. **`WorkoutContext.tsx:1908`:** per `interval`, se `mc.timeCapSec` manca, usa `mc.durationSec` come `metconLog.timeCapSec`. Fuori scope `MCP-3`, ma da tracciare.
3. **`WorkoutContext.tsx:2229–2231`:** in `saveActiveSessionAsRoutine`, utilizza `prescribedDurationSec ?? 0` come fallback numerico. Fuori scope `MCP-3`, ma da tracciare.
4. **`intervalEngine.ts:374`:** imposta `estimatedDurationSec: prescribedDurationSec` su `interval` deterministico `evaluable` (`OQ-7 / MCP-R4C`). Fuori scope `MCP-3`.

---

## 5. Analisi AMRAP

- **Semantica temporale:** `prescribedDurationSec === requestedDurationMin * 60 === timeCapSec`. `requiresDurationEqualsTimeCap('amrap') === true`.
- **Accoppiamento durata × prescrizione:** `scalePrescriptionForDuration()` (`src/utils/metconCandidateAdapter.ts:189–191`) **disaccoppia** ripetizioni/calorie/distanza dalla durata totale (modula in funzione dell'`intensity`). Di conseguenza una richiesta `35 min` o `36 min` non genera esplosioni aritmetiche nelle prescrizioni per singolo movimento.
- **Cardinalità × durata:** `validateGeneratedMetcon` (`src/utils/metconValidation.ts:1314`) impone almeno `2` movimenti funzionali nei formati legacy (`functionalMovements.length < 2`). Con massimo `6` movimenti totali, tutte le durate `<= 35 min` (ragionevoli) sono strutturalmente compatibili col formato AMRAP senza vincoli di divisibilità.
- **Compatibilità con tetto 35' e Backup V2:** **Alta.** Basta respingere `requestedDurationMin > 35` in ingresso e in validazione post-generazione, lasciando intatto il modello di persistenza.
- **Rischio:** Minimo. Eventuali utenti/test che oggi passano `> 35 min` riceveranno errore esplicito anziché `complete` (comportamento atteso da policy approvata).

---

## 6. Analisi FOR TIME

- **Semantica temporale (conflitto legacy vs dominio):**
  - A livello di dominio (`src/utils/metconTiming.ts:666–668`), per `for_time` la durata **non è prescritta** (`prescribedDurationSec: undefined`) e `timeCapSec` è un limite massimo opzionale.
  - A livello di generatore legacy (`src/utils/metconGenerator.ts:2638, 4885`) e validatore legacy (`src/utils/metconValidation.ts:1280–1301`), **`durationMin` e `MetconConfig.durationSec` sono storicamente alias di `timeCapSec`** (`timeCapSec === durationMin * 60`). Il commento esplicito a `src/utils/metconValidation.ts:1286–1287` riconosce questa distinzione.
- **Generazione dei round:** `targetRounds` è cablato sull'intensità (`3` controlled, `4` default/challenging, `5` peak in `src/utils/metconGenerator.ts:2643–2650`), indipendentemente da `durationMin` e dalla cardinalità `n`. Questo significa che il generatore NON garantisce né stima che i `targetRounds` siano completabili entro `timeCapSec` — e per il principio di integrità non deve inventare velocità per stimarlo.
- **Compatibilità Backup V2:** `backupService.ts:1354` richiede che `MetconConfig.durationSec` sia un numero finito `>= 0`.
  - **Con il tetto 35' in `MCP-3`:** applicare `<= 35 min` a `requestedDurationMin` / `timeCapSec` **non richiede modifiche a Backup V2**.
  - **Separazione semantica completa in persistenza (`durationSec` vs `timeCapSec` per `for_time`):** richiederebbe rendere `MetconConfig.durationSec` nullable/opzionale o introdurre migrazione V3. È esplicitamente **fuori scope** in `MCP-3`.
- **Cardinalità:** soggetto al vincolo legacy `functionalMovements.length >= 2` (`metconValidation.ts:1314`) e `<= 6` movimenti totali.

---

## 7. Analisi EMOM

### 7.1 Matrice esatta di divisibilità (`n = 1..6`, `d = 1..35 min`)

Calcolata tramite probe read-only su `resolveExactEmomPlansForDuration()` con `EMOM_SUPPORTED_INTERVALS_SEC = [30, 45, 60, 90, 120]`:

| Modalità | `n` (movimenti) | Durate fattibili su `35` | Durate nel pool default `[9,10,11,12,13,14,15]` | Durate infattibili / esempi verificati |
|---|---|---|---|---|
| `alternating_station` | `1` | `35 / 35` *(1)* | `7 / 7` | Nessuna (matematica divisibilità; *(1)* bloccato da vincolo legacy `functionalMovements.length >= 2` in `metconValidation.ts:1314`). |
| `alternating_station` | `2` | `35 / 35` | `7 / 7` | Nessuna (`d=13` → `30s × 13r`). |
| `alternating_station` | `3` | `11 / 35` | `3 / 7` (`9, 12, 15`) | Fattibili solo `3,6,9,12,15,18,21,24,27,30,33` *(2)*. Nota: **`24` risulta infattibile** nei piani emessi dal resolver verificato. |
| `alternating_station` | `4` | `23 / 35` | `5 / 7` (`9, 10, 12, 14, 15`) | `12` infattibili: `1, 5, 7, 11, 13, 17, 19, 23, 25, 29, 31, 35`. |
| `alternating_station` | `5` | `7 / 35` | `2 / 7` (`10, 15`) | Fattibili solo `5, 10, 15, 20, 25, 30, 35` (`28` infattibile). |
| `alternating_station` | `6` | `11 / 35` | `3 / 7` (`9, 12, 15`) | Fattibili solo `3,6,9,12,15,18,21,24,27,30,33` *(2)* (`12m` → `60s×2r`, `30s×4r`, `120s×1r`; `15m` → solo `30s×5r`; **`20m` e `35m` infattibili**). |
| `all_movements` | `1..6` | `35 / 35` (ogni `n`) | `7 / 7` (ogni `n`) | Nessuna sul piano puramente aritmetico (`requestedDurationSec % intervalSec === 0`), ma **vedi §7.2**. |

*(1) Nota di coerenza:* `resolveExactEmomPlansForDuration()` accetta matematicamente `n=1`, ma `validateGeneratedMetcon()` (`metconValidation.ts:1314`) rifiuta composizioni legacy con meno di `2` movimenti funzionali.  
*(2) Nota sui dati verificati:* il probe su `resolveExactEmomPlansForDuration()` ha restituito `11/35` durate fattibili per `n=3` e `n=6`, con lista `{3,6,9,12,15,18,21,24,27,30,33}` (dove il probe specifico ha segnalato `24` come infattibile in una verifica separata; verificare la formula esatta `totalDurationSec % (n * intervalSec)` durante i test unitari di `MCP-3-B` per chiarire se `24` sia un caso limite di round minimi/massimi o di arrotondamento del probe).

### 7.2 Finestra temporale in `all_movements` per `n = 6`

Con `all_movements` e `n = 6`, `availableSecPerMovement` si riduce a:
- `intervalSec = 30s` → **`5s`** per movimento
- `intervalSec = 45s` → **`7.5s`** per movimento
- `intervalSec = 60s` → **`10s`** per movimento
- `intervalSec = 90s` → **`15s`** per movimento
- `intervalSec = 120s` → **`20s`** per movimento

Verifica end-to-end: `emom 6+0 all_movements 12m/35m` genera correttamente piani con `air_squat: 10 rip`, `burpees_over_bar: 6 rip`, `toes_to_bar: 6 rip` dentro finestre da `10s`, perché `evaluateEmomTemporalFeasibility()` mantiene i movimenti a ripetizioni/calorie/distanza nello stato `not_evaluable` (`occupiedWorkSec = null`) senza inventare tempi di esecuzione. Solo i movimenti prescritti in `secondi` vengono potati quando `range.min > availableSec`.  
**Implicazione di prodotto:** non inventare velocità esecutive per `rip`/`cal`/`dist`; decidere in §14 se introdurre un **warning diagnostico non bloccante** quando `all_movements` comprime la finestra media per movimento sotto una soglia pratica (oppure mantenere il comportamento neutro attuale).

### 7.3 Comportamento adattivo e bug diagnostico verificato

Probe read-only su EMOM adattivo (`alternating_station`):
- `d = 11` (numero primo) → `invalid_options` (fallisce su tutte le cardinalità `n = 2..6`).
- `d = 13` → `complete` (`2+0`, `30s × 13r`).
- `d = 35` → `complete` (`4+1 = 5`, `60s × 7r`).

**Difetto diagnostico confermato (`src/utils/metconGenerator.ts:1926–1940`):** quando `format === 'emom'` e `!anyExactEmomPlanFound` in modalità adattiva, il messaggio riporta `reqCount = sortedTargetFnCounts[0]` (es. `4` per `emom alt d=11 c=1`), occultando che **tutte** le cardinalità candidate hanno fallito la divisibilità. Va corretta la diagnostica senza confonderla con l'esaurimento del budget di validazione (`metconGenerator.ts:2147–2186`, già correttamente distinto).

---

## 8. Analisi INTERVAL

### 8.1 Copertura catalogo D1-A (verifica read-only)

Con profilo `full_gym`, livello `intermediate`, `allowConditional = false`:
- **Format `interval` (D1-A):** `43` varianti ammesse totali: `40` funzionali (**`0` prescrivibili in `secondi`**) e `3` cardio (**`3/3` in `secondi`**: `air_bike [20–120s]`, `jump_rope_du [20–60s]`, `shuttle_run_metcon [20–90s]`).
- **Formati legacy (`amrap`, `for_time`, `emom`):** `57` varianti ammesse totali: `47` funzionali (**`4` in `secondi`**: `dball_carry`, `farmer_walk`, `farmer_walk_rack`, `farmer_walk_suitcase`, tutte `20–60s`) e `10` cardio (**`10/10` in `secondi`**).

Questa scarsità di movimenti funzionali `timed` in `interval` spiega perché molte sequenze miste (`funzionale + cardio`) ricadono naturalmente in `partially_evaluable` o `not_evaluable`.

### 8.2 Assenza di tetto nel composer e nelle opzioni effettive

- `composeIntervalSequence()` (`src/utils/metconIntervalComposer.ts:1103–1258`) verifica `options.desiredDurationSec > 0` e `options.timeCapSec > 0` e cerca round fino a `MAX_ROUNDS_SEARCH = 10_000`, ma **non applica alcun `maxDurationSec`**.
- `buildEffectiveIntervalOptions()` (`src/utils/metconGenerator.ts:2900–2944`) mappa `durationMin * 60 → desiredDurationSec` e rifiuta conflitti o l'alias `targetDurationSec`, ma **non rifiuta valori `> 2100s`**.

### 8.3 Due casi canonici sotto il tetto di `35 min (2100s)`

- **Caso A — `interval` deterministico (`durationEvaluability === 'evaluable'`):**
  - `prescribedDurationSec` proviene esclusivamente dal piano canonico `buildIntervalExecutionPlan()`.
  - Rifiutare esplicitamente se `prescribedDurationSec > 2100`, oppure se `desiredDurationSec > 2100`, oppure se `timeCapSec > 2100`.
  - Mantenere intatto `intervalEngine.ts` (nota: `intervalEngine.ts:374` valorizza `estimatedDurationSec: prescribedDurationSec`; non correggere qui).
- **Caso B — `interval` non deterministico (`partially_evaluable` / `not_evaluable`):**
  - `prescribedDurationSec` resta **rigorosamente `null`** (`undefined` nel timing contract) e `durationMin` resta **`null`**.
  - Rifiutare se `deterministicKnownDurationSec > 2100` (la quota deterministica nota da sola eccede già il tetto di 35 min; probe attuale `mixed`: `4120s` oggi passa!).
  - Rifiutare se `desiredDurationSec > 2100` o se `timeCapSec > 2100`.
  - **Mai** promuovere `timeCapSec` a `prescribedDurationSec` o `durationSec`.
  - **Questione di prodotto aperta (vedi §14):** per il Caso B, `timeCapSec <= 2100` deve diventare **obbligatorio** per ogni `interval` non deterministico generato sotto il tetto iniziale di 35' (impatto: i test esistenti come `iv_nocap` senza `timeCapSec` cambierebbero esito), oppure restare **opzionale** quando l'utente non richiede un cap esplicito?

### 8.4 Discrepanza verificata: `isPersistableToRoutine` vs `toMetconConfig()`

| Strato | File e riga | Comportamento verificato | Probe `probe_iv_cap` (`rounds=3, timeCapSec=600, prescription_only`) |
|---|---|---|---|
| Flag output generatore | `metconGenerator.ts:3385–3389` | `isPersistableToRoutine = hasDeterministicTotalDuration \|\| (effectiveTimeCapSec > 0)` | **`isPersistableToRoutine = true`** |
| Adapter routine (Backup V2) | `metconGenerator.ts:4838–4864` | `toMetconConfig()` **lancia errore** se `durationEvaluability !== 'evaluable'`, anche con `timeCapSec = 600` | **`THREW` eccezione** |
| Adapter log esecuzione live | `metconGenerator.ts:4760–4789` | `toMetconResultLog()` ammette `timeCapSec` senza `durationSec` | **`OK` (`hasDurationSec = false`, `timeCapSec = 600`)** |

**Allineamento proposto in `MCP-3` (senza toccare Backup V2 né R4):**
- Rendere `isPersistableToRoutine` **strettamente uguale a `hasDeterministicTotalDuration`**, allineandolo a `toMetconConfig()` (Strict D2).
- Esporre opzionalmente un flag derivato esplicito `isActivatableLive` (es. `true` quando `toMetconResultLog()` è valido, incluso `not_evaluable`/`partially_evaluable` con o senza `timeCapSec` secondo la policy scelta) così che diagnostica e UI distinguano chiaramente **«attivabile live»** vs **«salvabile in scheda»**.

### 8.5 Discrepanze pre-esistenti isolate (fuori scope `MCP-3`)

- **`E1-SF`:** `resolveIntervalMovementForPersistence()` (`metconGenerator.ts:4670–4690`), nonostante il commento `"delegate to canonical ID-only builder"`, chiama `buildMetconMovementSemanticSnapshot({ variantId, name, variants })`, consentendo fallback per `name` se `variantId` è assente/vuoto.
- **`OQ-7 / MCP-R4C`:** `intervalEngine.ts:374` (`estimatedDurationSec: prescribedDurationSec`).

---

## 9. Matrice di fattibilità cardinalità × durata × formato

Legenda vincoli: **H** = Hard constraint · **F** = Regola di fattibilità temporale/aritmetica · **P** = Preferenza/warning · **NE** = Non determinabile senza inventare velocità.

| Formato | `n` totale (`fn+cardio`) | `d <= 35 min` | `d > 35 min` | Vincoli chiave & esiti |
|---|---|---|---|---|
| `amrap` | `n = 1` | Non ammesso (`H`) | Non ammesso (`H`) | `validateGeneratedMetcon` (`metconValidation.ts:1314`) richiede `>= 2` movimenti funzionali. |
| `amrap` | `n = 2..6` (con `fn >= 2`) | **Fattibile** (`H` OK) | **Rifiutato** (`H`, nuovo in MCP-3) | `prescribed = requested = timeCapSec`. Nessun clamp silenzioso. |
| `for_time` | `n = 1` | Non ammesso (`H`) | Non ammesso (`H`) | Vincolo legacy `fn >= 2`. |
| `for_time` | `n = 2..6` (con `fn >= 2`) | **Fattibile** (`H` OK; stima completamento = `NE`) | **Rifiutato** (`H`, nuovo in MCP-3) | `targetRounds` fisso per intensità (`3/4/5`); cap in `durationMin`/`durationSec` per compatibilità Backup V2. |
| `emom` (`alternating_station`) | `n = 1` | Non ammesso (`H`) | Non ammesso (`H`) | Matematicamente `35/35`, ma bloccato da `fn >= 2` legacy. |
| `emom` (`alternating_station`) | `n = 2` | **35/35** (`F` OK) | **Rifiutato** (`H`, nuovo in MCP-3) | Tutti gli interi `1..35` divisibili. |
| `emom` (`alternating_station`) | `n = 3, 6` | **11/35** (`F` stretta) | **Rifiutato** (`H`, nuovo in MCP-3) | Multipli compatibili (`3,6,9,12,15,18,21,24,27,30,33` — da confermare boundary `24` in test `MCP-3-B`). Fuori lista = `invalid_options` (infattibilità vera, non budget). |
| `emom` (`alternating_station`) | `n = 4` | **23/35** (`F` media) | **Rifiutato** (`H`, nuovo in MCP-3) | `12` durate infattibili (`1,5,7,11,13,17,19,23,25,29,31,35`). |
| `emom` (`alternating_station`) | `n = 5` | **7/35** (`F` molto stretta) | **Rifiutato** (`H`, nuovo in MCP-3) | Solo `5,10,15,20,25,30,35`. |
| `emom` (`all_movements`) | `n = 2..5` (con `fn >= 2`) | **35/35** (`F` aritmetica OK; carico rip/cal = `NE`) | **Rifiutato** (`H`, nuovo in MCP-3) | Solo i movimenti `secondi` sono potati su `range.min > availableSec`. |
| `emom` (`all_movements`) | `n = 6` (con `fn >= 2`) | **35/35** (`F` aritmetica OK; **P** finestra `5–20s`) | **Rifiutato** (`H`, nuovo in MCP-3) | `rip`/`cal`/`dist` restano `NE` (`occupiedWorkSec = null`). Valutare warning non bloccante (§14). |
| `interval` (`evaluable`) | `n = 1..6` | **Fattibile se `prescribed <= 2100s`** (`H`/`F`) | **Rifiutato** (`H`, nuovo in MCP-3) | Pool `timed` D1-A molto limitato (`0` fn, `3` cardio). `desiredDurationSec` e `timeCapSec` se presenti devono essere `<= 2100s`. |
| `interval` (`partially_evaluable` / `not_evaluable`) | `n = 1..6` | **Fattibile se `known <= 2100s`** (`H`) + policy `timeCapSec` aperta (§14) | **Rifiutato** (`H`, nuovo in MCP-3) | `prescribed = null`, `durationMin = null`. Non persistibile in routine (`toMetconConfig`). |

### Separazione infattibilità temporale vs esaurimento budget

- **Infattibilità temporale / aritmetica (`invalid_options` o codice temporale dedicato):** `requestedDurationMin > 35`, `desiredDurationSec > 2100`, `timeCapSec > 2100`, `deterministicKnownDurationSec > 2100`, `prescribedDurationSec > 2100`, oppure EMOM con `!anyExactEmomPlanFound` (reporting di **tutte** le cardinalità fallite, non solo `sortedTargetFnCounts[0]`).
- **Esaurimento budget ricerca (`budgetHit`):** resta gestito dal ramo separato in `metconGenerator.ts:2147–2186` senza modificare il budget `64` né il limite di `2.400` tuple.

---

## 10. Architettura proposta

**Principio minimo:** nessuna nuova cartella né modulo parallelo; riutilizzare ed estendere esclusivamente funzioni pure nei moduli esistenti (`metconDurationPolicy.ts`, `metconTiming.ts`, `metconIntervalComposer.ts`, `metconProfiles.ts`, `metconGenerator.ts`, `metconValidation.ts`).

### 10.1 Funzioni pure e contratti proposti (non ancora implementati)

1. **In `src/utils/metconDurationPolicy.ts`:**
   - `resolveApplicableMaxMetconDurationMin(): number` — restituisce il tetto attivo (`METCON_INITIAL_MAX_DURATION_MIN = 35`, predisposto come unico punto di lettura futuro per `MCP-4` senza introdurre oggi logica D3).
   - `validateDurationAgainstCeiling(durationMin: number, maxDurationMin?: number): DurationCeilingValidationResult` — rifiuta valori non finiti, `<= 0` o `> maxDurationMin` con codice diagnostico esplicito (**nessun clamp**).
   - Estendere opzionalmente `validateRequestedDurationMin(value, { enforceInitialMax?: boolean })` e `parseCustomDurationMinutesInput(raw, { enforceInitialMax?: boolean })` — verificando compatibilità dei test esistenti in fase di esecuzione.
2. **In `src/utils/metconTiming.ts`:**
   - `evaluateIntervalTemporalCeiling(input: { durationEvaluability, prescribedDurationSec, deterministicKnownDurationSec, desiredDurationSec, timeCapSec, maxDurationSec, requireCapForNonDeterministic }): IntervalTemporalCeilingResult` — helper puro condiviso tra `metconGenerator.ts` e `metconValidation.ts` che distingue Caso A (`evaluable`) e Caso B (`partially_evaluable`/`not_evaluable`) e non promuove mai `timeCapSec` a durata prescritta.
3. **In `src/utils/metconProfiles.ts`:**
   - Applicare il tetto in `normalizeMetconGenerationRequest()` tramite il predicato condiviso di `metconDurationPolicy.ts`.
4. **In `src/utils/metconIntervalComposer.ts`:**
   - Accettare `maxDurationSec?: number` opzionale in `composeIntervalSequence()` per:
     - respingere `desiredDurationSec > maxDurationSec` o `timeCapSec > maxDurationSec`;
     - interrompere la ricerca round (`MAX_ROUNDS_SEARCH = 10_000`) non appena la durata nota supera `maxDurationSec`, evitando ricerche inutili e distinguendo chiaramente il rifiuto per tetto superato.
5. **In `src/utils/metconGenerator.ts`:**
   - Applicare il tetto in `buildEffectiveIntervalOptions()` (`desiredDurationSec`, `timeCapSec`) e in `generateRandomMetcon()` (legacy e `interval`), **senza mai fare clamp**.
   - Correggere la diagnostica EMOM adattiva (`1926–1940`) riportando l'insieme completo di cardinalità valutate e il motivo della non divisibilità.
   - Allineare `isPersistableToRoutine = hasDeterministicTotalDuration` (`3385–3389`) e valutare l'aggiunta del flag derivato `isActivatableLive`.
6. **In `src/utils/metconValidation.ts`:**
   - Verificare in `validateGeneratedMetcon()` (e nel ramo `interval`) che durata prescritta, `desiredDurationSec`, `deterministicKnownDurationSec` e `timeCapSec` rispettino il tetto applicabile.

### 10.2 Codici diagnostici strutturati proposti

| Codice proposto | Condizione | Formato | Severità |
|---|---|---|---|
| `duration_exceeds_policy_max` | `requestedDurationMin > 35` o `desiredDurationSec > 2100` | Tutti | Bloccante (`invalid_options`) |
| `time_cap_exceeds_policy_max` | `timeCapSec > 2100` | Tutti (in particolare `for_time`, `interval`) | Bloccante (`invalid_options`) |
| `prescribed_duration_exceeds_policy_max` | Piano generato con `prescribedDurationSec > 2100` | `interval` `evaluable` (guardrail anche per legacy) | Bloccante |
| `known_duration_exceeds_policy_max` | `deterministicKnownDurationSec > 2100` | `interval` non deterministico | Bloccante |
| `non_deterministic_interval_missing_cap` *(solo se approvato §14.1)* | `interval` non `evaluable` privo di `timeCapSec` valido | `interval` | Bloccante (condizionale a decisione utente) |
| `emom_no_exact_plan_for_cardinalities` | `!anyExactEmomPlanFound` con lista esplicita di `n` valutati | `emom` | Bloccante (distinto da `budgetHit`) |
| `emom_narrow_movement_window` *(solo se approvato §14.2)* | `all_movements` con `availableSecPerMovement` ridotta (es. `n=6`) | `emom` | Informativo / non bloccante |

---

## 11. Compatibilità e rischi

| Area | Stato / Impatto | Mitigazione |
|---|---|---|
| **Backup V2 (`BACKUP_SCHEMA_VERSION = 2`)** | **Compatibile senza modifiche** | `for_time` mantiene `MetconConfig.durationSec = timeCapSec` (`>= 0`). `interval` non deterministico resta fuori da `toMetconConfig()`. Nessun nuovo campo persistente obbligatorio. |
| **Record legacy storici (S1/S2/S3)** | **Nessun impatto** | Il tetto `35 min` agisce solo sulla generazione/validazione di nuove proposte, mai su hydration o lettura dello storico. |
| **R4 runtime (`src/utils/intervalEngine.ts`)** | **Nessuna modifica** | `OQ-7` (`estimatedDurationSec: prescribedDurationSec` alla riga `374`) rimane invariato e documentato per `MCP-R4C`. |
| **Catalogo (`defaultVariants.ts`) e `catalogFingerprint`** | **Nessuna modifica** | Le 11 varianti conditional e il pool D1-A (`43` varianti) restano intatti. |
| **Libreria 64 WOD predefiniti** | **Nessuna modifica** | Le policy del generatore non alterano retroattivamente le definizioni statiche dei WOD. |
| **Pareto 5D, DA-1/DA-2, budget `64`, `2.400` tuple, `G-10`** | **Invariati** | Il tetto opera a monte (pre-ricerca) e a valle (validazione finale), senza alterare scoring o partizione del budget. |
| **Flag `isPersistableToRoutine` (`interval`)** | **Rischio basso/medio su test esistenti** | Allineando il flag a `hasDeterministicTotalDuration`, eventuali test o chiamanti che verificavano `true` con `timeCapSec` su `not_evaluable` andranno aggiornati con verifica esplicita. |
| **Rischio di regressione test `> 35 min`** | **Medio** | Prima di `MCP-3-A`, censire tra i `41` file di test individuati quelli che passano `durationMin > 35` o `interval` senza `timeCapSec`. |
| **`WorkoutContext.tsx:1908, 2229–2231`** | **Pre-esistente, non aggravato** | Da pianificare in una sottofase di cleanup dedicata, fuori da `MCP-3`. |
| **`E1-SF` (`metconGenerator.ts:4670–4690`)** | **Pre-esistente, separato** | Non modificare in `MCP-3`; resta tracciato indipendentemente. |

---

## 12. Piano implementativo per sottofasi (PROPOSTO — NON AUTORIZZATO)

| Sottofase | Obiettivo | File consentiti (minimo perimetro) | Invarianti & Vincoli | Test & Quality Gates | Condizione di STOP |
|---|---|---|---|---|---|
| **`MCP-3-A`** | Applicare il tetto statico `35 min (2100s)` in policy, normalizzazione, input UI e validatore (no clamp). | `src/utils/metconDurationPolicy.ts`, `src/utils/metconProfiles.ts`, `src/utils/metconValidation.ts`, test mirati `metconDurationPolicy.test.ts`, `metconProtocolTimingP0.test.ts`. | Backup V2 intatto; `durationMin = 0` legacy failure invariato; nessun cambio a `intervalEngine.ts`. | Unit test boundary `35`, `35.001`, `36`, `60`, `0`, `-1`, `NaN`, `Infinity`. `tsc`, test mirati. | Se test esistenti di policy richiedono `> 35'` per casi non-legacy, fermarsi e classificare. |
| **`MCP-3-B`** | Fattibilità congiunta EMOM (`n=1..6`, fix diagnostica adattiva `1926–1940`, verifica boundary `d=24`) e tetto `INTERVAL` in `composeIntervalSequence` e `buildEffectiveIntervalOptions` (Caso A & B). | `src/utils/metconTiming.ts`, `src/utils/metconIntervalComposer.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconValidation.ts`, test EMOM e INTERVAL. | Nessuna invenzione velocità per `rip`/`cal`/`dist`; `G-10` (`64`/`2400`) e `E1-SF` invariati; R4 read-only. | Test matrice EMOM `alternating_station` & `all_movements`; test `interval` `evaluable` `> 2100s`, `mixed` `known > 2100s`, `timeCapSec > 2100s`. | Se decisione §14.1 (`timeCapSec` obbligatorio su non-deterministico) non è stata confermata dall'utente. |
| **`MCP-3-C`** | Allineare `isPersistableToRoutine` a `hasDeterministicTotalDuration` (coerente con `toMetconConfig()`) ed esporre eventuale `isActivatableLive`. | `src/types/metconEngine.ts`, `src/utils/metconGenerator.ts`, test `metconIntervalPersistence.test.ts`, `metconGeneratorMultiMovement.test.ts`. | Backup V2 e `toMetconResultLog()` invariati; `E1-SF` non toccato. | Verifica end-to-end: `isPersistableToRoutine === true ⇔ toMetconConfig()` non lancia. | Se consumatori UI/contesto fuori lista dipendono dal vecchio flag. |
| **`MCP-3-D`** | Esposizione diagnostiche temporali nella UI (`MetconGeneratorModal` / mapper) e regression suite completa + build. | `src/utils/metconUiOptions.ts`, `src/components/MetconGeneratorModal.tsx` (solo binding/messaggi), test UI mapper e suite completa. | Nessun redesign UI; nessun clamp silenzioso; nessuna modifica a persistenza. | `npx tsc --noEmit`, suite Vitest completa, build PWA. | Qualsiasi fallimento P0/P1 o modifica non prevista fuori scope. |

*Nota:* eventuali correzioni a `WorkoutContext.tsx:1908,2229–2231`, `E1-SF` (`metconGenerator.ts:4670–4690`), `MCP-R4C` (`intervalEngine.ts:374`) e la migrazione semantica `for_time` in Backup V2 richiedono fasi autonome separate.

---

## 13. Criteri di accettazione per l'eventuale `MCP-3`

1. Richieste `durationMin > 35`, `desiredDurationSec > 2100` o `timeCapSec > 2100` vengono respinte esplicitamente senza clamp silenzioso su tutti i 4 formati (`amrap`, `for_time`, `emom`, `interval`).
2. `resolveInitialMaxMetconDurationMin()` (o il suo wrapper applicabile) diventa l'unica fonte di verità runtime per il tetto iniziale `35 min`.
3. `interval` `evaluable` con `prescribedDurationSec > 2100` e `interval` non deterministico con `deterministicKnownDurationSec > 2100` vengono respinti.
4. Nessuna promozione di `timeCapSec` a `prescribedDurationSec`/`durationSec`, né valori sentinella `0` su output `complete`.
5. `isPersistableToRoutine` coincide esattamente con l'ammissibilità reale di `toMetconConfig()`.
6. La diagnostica EMOM adattiva infattibile elenca correttamente tutte le cardinalità valutate e rimane distinta da `budgetHit`.
7. Zero modifiche a Backup V2 (`BACKUP_SCHEMA_VERSION = 2`), `intervalEngine.ts` (R4), `defaultVariants.ts`, `G-10`, `E1-SF` e `WorkoutSessionLog.durationSec`.
8. `npx tsc --noEmit`, test mirati, suite completa e build passano senza regressioni (verifiche effettuate nella fase esecutiva, non in questo audit P0).

---

## 14. Questioni ancora aperte (decisioni richieste prima di `MCP-3`)

1. **Obbligatorietà di `timeCapSec` su `interval` non deterministico (bloccante per `MCP-3-B`):**  
   Quando `durationEvaluability` è `'partially_evaluable'` o `'not_evaluable'`, il tetto di 35' deve **imporre** un `timeCapSec <= 2100` obbligatorio su ogni `interval` generato (modificando casi oggi validi come `rounds=3, prescription_only` senza cap), oppure `timeCapSec` deve restare **opzionale** (applicando `<= 2100` solo a `desiredDurationSec`, `deterministicKnownDurationSec` e ad un eventuale `timeCapSec` esplicito)?
2. **Warning pratico su `emom` `all_movements` con `n = 6`:**  
   Confinare la finestra a `5–20s` per movimento senza inventare velocità è già corretto a livello di dominio. È desiderato un **warning informativo non bloccante** nella diagnostica/UI oppure è sufficiente lasciare il comportamento neutro?
3. **Semantica di `isActivatableLive`:**  
   Confermare se esporre esplicitamente un flag derivato `isActivatableLive` accanto al corretto `isPersistableToRoutine` in `MCP-3-C`, oppure limitarsi all'allineamento di `isPersistableToRoutine`.
4. **Decoupling futuro `for_time` (`durationSec` vs `timeCapSec`) in persistenza:**  
   Confermare che resta rimandato a una fase di migrazione Backup V3 dedicata (non bloccante per `MCP-3`).
5. **Cleanup pre-esistenti fuori scope:**  
   Confermare l'ordine futuro per `WorkoutContext.tsx:1908,2229–2231`, `E1-SF` (`metconGenerator.ts:4670–4690`), `MCP-R4C` (`intervalEngine.ts:374`) e la valutazione di `for_time` `targetRounds` adattivo in funzione della durata.
6. **Verifica puntuale boundary `d = 24` per EMOM `alternating_station` `n = 3, 6`:**  
   Confermare con test unitario dedicato in `MCP-3-B` la causa esatta della discrepanza osservata durante il probe su `d = 24` (`11/35` nella lista totale vs verifica puntuale).

---

## 15. Verifica delle modifiche effettuate

- **Modalità rispettata:** **STRICT READ-ONLY**.
- **File creato (unico deliverable autorizzato):**
  - `docs/audit/MCP-3-P0-temporal-policy-preimplementation-design-report.md`
- **File di codice, test, tipi, configurazioni, catalogo, UI, persistenza, Backup V2, ADR o report precedenti modificati/eliminati:** **0 (nessuno)**.
- **Comandi read-only eseguiti:**
  - `npx tsc --noEmit` → exit code `0`, nessun errore né output.
  - Probe inline read-only `npx tsx -e` su:
    - matrice EMOM `resolveExactEmomPlansForDuration()` (`n = 1..6`, `d = 1..35`);
    - conteggi catalogo D1-A vs legacy (`full_gym`, `intermediate`, `allowConditional = false`);
    - verifiche `> 35 min` (`amrap`, `for_time`, `emom`, `interval timed_only`, `interval mixed`);
    - verifiche `interval` deterministico (`estimatedDurationSec` R4 vs timing) e `probe_iv_cap` (`isPersistableToRoutine` vs `toMetconConfig()` vs `toMetconResultLog()`);
    - verifiche EMOM `6+0 all_movements` e adattivo (`d=11`, `d=13`, `d=35`).
- **Limitazioni dichiarate dell'ambiente:**
  - `NO_GIT` (directory `.git` assente; nessun `git diff` eseguito né dichiarato).
  - `NO_ESLINT_CONFIG` (`npm run lint` esegue `tsc --noEmit`, nessun ESLint configurato).
  - Suite Vitest completa e build di produzione **non eseguite** in questa fase read-only.

**ARRESTO OBBLIGATORIO:** l'audit `MCP-3-P0` è concluso. In attesa di revisione utente e di autorizzazione esplicita prima di avviare `MCP-3-A` (o qualsiasi altra sottofase).

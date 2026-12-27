# ADR-M434-R5-P1 — M.4.3.4-R5-P1 — Architectural Decision Record & Domain Contract

- **Identificativo:** `ADR-M434-R5-P1`
- **Titolo:** M.4.3.4-R5-P1 — Architectural Decision Record & Domain Contract: Integrazione del protocollo INTERVAL nel generatore METCON, rimozione del vincolo globale 9–15 minuti e contrattualizzazione canonica del dominio
- **Data:** 2026-12-26
- **Stato:** `formalized (architecture & contracts)`
- **Fase corrente:** `M.4.3.4-R5-P1` (Architectural Decisions & Domain Contract Verification)
- **Documenti di riferimento:**
  - `docs/adr/ADR-M434-B4-001-metcon-domain-and-duration-architecture.md`
  - `docs/adr/001-metcon-engine-boundaries.md`
  - `docs/adr/002-metcon-engine-design-decisions.md`
  - `docs/adr/003-metcon-engine-context-and-profile-contracts.md`

---

## 1. Baseline Verificata

La verifica preliminare condotta direttamente nel workspace `/app/applet` ha rilevato lo stato effettivo dell'ambiente:

- **Repository e Git `[VERIFIED]`:** La directory `.git` non è presente nel workspace (`NO_GIT`). Nessun comando di scrittura Git è stato eseguito né sono formulate asserzioni su commit, rami o diff Git.
- **Versione regole generatore METCON `[VERIFIED]`:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (`src/utils/metconGenerator.ts:97`).
- **Versione schema di backup `[VERIFIED]`:** `BACKUP_SCHEMA_VERSION = 2`, `LEGACY_V1_BACKUP_SCHEMA_VERSION = 1` (`src/utils/backupService.ts:82, 83`).
- **Integrità TypeScript `[VERIFIED]`:** Il comando `npx tsc --noEmit` è stato eseguito con codice di uscita `0` (zero errori diagnostici o di tipo).
- **Integrità Suite di Test `[VERIFIED]`:** La suite Vitest completa esegue 81 file di test con 1.145 test passati, 0 falliti, 0 saltati (`vitest run`).
- **Presenza modulo runtime `intervalEngine.ts` `[VERIFIED]`:** Presente in `src/utils/intervalEngine.ts` (841 righe), implementa runtime, espansione della timeline deterministica, tracciamento degli stati per stazione e computazione esatta di `durationSummary`.
- **Contratti di dominio R1/R4 `[VERIFIED]`:** Presenti e stabili in `src/types/metconDomain.ts` e `src/utils/metconDomainContracts.ts`.
- **Persistenza runtime R4 `[VERIFIED]`:** `src/types/workout.ts` estende `MetconProtocolType` con `'interval'` e include `intervalSequence?: MetconIntervalSequenceSpec` sia in `MetconConfig` sia in `MetconResultLog`.

---

## 2. Evidenze e Riferimenti ai File

Le verifiche analitiche si fondano sui seguenti riferimenti ispezionati riga per riga nel codice:

| Modulo / File | Righe di Riferimento | Costrutto o Simbolo Verificato | Stato nel Codice |
|---|---|---|---|
| `src/types/metconDomain.ts` | 31–41 | `MetconProtocolKind` (10 identità distinte: amrap, for_time, rounds_for_time, rounds_cap, emom, tabata, interval, free, navy_seal, multi_event) | `[VERIFIED]` |
| `src/types/metconDomain.ts` | 110–123 | `MetconIntervalRepeatMode = 'full_sequence' \| 'per_station'`, `MetconIntervalRestMode = 'none' \| 'after_each_station' \| 'after_sequence' \| 'between_rounds'` | `[VERIFIED]` |
| `src/types/metconDomain.ts` | 129–149 | `MetconStation` (discriminated union su `completionTrigger: 'duration' \| 'prescription'`) | `[VERIFIED]` |
| `src/types/metconDomain.ts` | 153–161 | `MetconIntervalSequenceSpec` (contratto canonico sequenza a intervalli) | `[VERIFIED]` |
| `src/types/metconDomain.ts` | 186–202 | `MetconDurationEvaluability`, `MetconTimingContract` (separazione 6 concetti temporali) | `[VERIFIED]` |
| `src/types/metconDomain.ts` | 239–250 | `MetconTimerOutcome` (orologio), `MetconCompletionState` (lavoro oggettivo) | `[VERIFIED]` |
| `src/utils/metconDomainContracts.ts` | 222–235 | `resolveEffectiveIncludeFinalRest` (default canonici per restMode) | `[VERIFIED]` |
| `src/utils/metconDomainContracts.ts` | 357–520 | `validateIntervalSequence` (validazione hard delle combinazioni e restrizioni D1–D4) | `[VERIFIED]` |
| `src/utils/intervalEngine.ts` | 74–88 | `IntervalTimelineStep`, `IntervalExecutionPlan`, `BuildIntervalPlanResult` | `[VERIFIED]` |
| `src/utils/intervalEngine.ts` | 115–375 | `buildIntervalExecutionPlan` (espansione deterministica e calcolo `durationSummary`) | `[VERIFIED]` |
| `src/types/workout.ts` | 346–361 | `LegacyMetconProtocolType` (6 valori legacy), `MetconProtocolType` (estesa a `'interval'`) | `[VERIFIED]` |
| `src/types/workout.ts` | 362–375, 454–475 | `MetconConfig` e `MetconResultLog` (già dotati di `intervalSequence` e `intervalState`) | `[VERIFIED]` |
| `src/types/metconEngine.ts` | 47–55 | `MetconEngineFormat`, `MetconEngineSupportedProfileFormat` (mancano ancora di `'interval'`) | `[VERIFIED]` |
| `src/utils/metconGenerator.ts` | 100, 219–223 | `MetconSupportedGeneratorFormat`, `isSupportedGeneratorFormat` (limitati ad amrap, for_time, emom) | `[VERIFIED]` |
| `src/utils/metconGenerator.ts` | 2246–2248 | `options.durationMin < 9 \|\| options.durationMin > 15` (blocco hard durata universale) | `[VERIFIED]` |
| `src/utils/metconGenerator.ts` | 2452 | `availableDurations = [9, 10, 11, 12, 13, 14, 15] as const` (scelte discrete cablate) | `[VERIFIED]` |
| `src/utils/metconProfiles.ts` | 141–276 | `CONDITIONING_PROFILE_REGISTRY` (5 profili implementati; `'interval'` assente nei `preferredFormats`) | `[VERIFIED]` |
| `src/utils/metconTiming.ts` | 1272–1290 | `evaluateWorkRestCharacterFormatCoherence` (paradosso `power_sprint`: AMRAP 9–15 min strutturalmente incompatibile) | `[VERIFIED]` |
| `src/utils/metconCompositionScorer.ts` | 39–59 | `CompositionScoreBreakdown` (5 dimensioni; `totalScore: null`, eliminati score compositi arbitrari) | `[VERIFIED]` |
| `src/utils/metconCompositionSelector.ts` | 55–70 | `MetconSelectionResult` (selezione su Frontiera di Pareto multi-obiettivo) | `[VERIFIED]` |
| `src/utils/metconValidation.ts` | 172–178 | Validazione formati ammessa solo per `'amrap' \| 'for_time' \| 'emom'` | `[VERIFIED]` |
| `src/components/MetconGeneratorModal.tsx` | 586–613 | UI generatore con range rigido "Durata (range 9 - 15 minuti)" | `[VERIFIED]` |

---

## 3. Finding Rispetto al Report R5-D0

L'ispezione indipendente del codice rispetto a quanto riportato nel precedente report esplorativo R5-D0 evidenzia tre discrepanze fondamentali che richiedono rettifica formale:

### Finding F-D0-01: Discrepanza nei valori enum di `repeatMode` e `restMode` `[VERIFIED]`
- **Nel report R5-D0 (Sezione F):** Venivano descritti valori informali:
  - `repeatMode: 'station_by_station' | 'round_by_round'`
  - `restMode: 'fixed_rest_after_station' | 'rest_after_round_only' | 'no_rest'`
- **Nel codice reale verificato:** I tipi canonici approvati in R4 e implementati in `src/types/metconDomain.ts:113, 118` sono tassativamente:
  ```typescript
  export type MetconIntervalRepeatMode = 'full_sequence' | 'per_station';
  export type MetconIntervalRestMode =
    | 'none'
    | 'after_each_station'
    | 'after_sequence'
    | 'between_rounds';
  ```
- **Rettifica vincolante:** È vietato introdurre un secondo modello o enum alternativi. Il generatore R5 deve utilizzare unicamente i tipi canonici R4 `[APPROVED]`.

### Finding F-D0-02: Assunzione di range temporali universali arbitrari `[VERIFIED]`
- **Nel report R5-D0 (Sezione E):** Era stata ipotizzata una tabella con minimi e massimi rigidi (es. Tabata 4–8 min, Interval 6–20 min, AMRAP 7–25 min).
- **Decisione approvata D2:** Non sono autorizzati range universali arbitrari (quali 6–25 o minimi generali di 4 o 6 min). La gestione temporale deve basarsi sui vincoli intrinseci e discreti di ciascun protocollo e sulla fattibilità dello stimolo, non su nuove gabbie rigide `[APPROVED]`.

### Finding F-D0-03: Appiattimento di Tabata e protocolli specializzati su INTERVAL `[VERIFIED]`
- **Nel report R5-D0 (Sezione D & J):** Tabata veniva trattato come mero sotto-caso di un compositore a intervalli generico.
- **Decisione approvata:** Tabata, Rounds For Time, Navy SEAL e Multi-Event mantengono contratti e identità distinte (`MetconProtocolKind`). La generazione automatica di Tabata e Rounds Cap **non è autorizzata** in R5 `[APPROVED]`.

---

## 4. Contratto Canonico INTERVAL R4 Verificato

Il contratto approvato per il protocollo INTERVAL si articola sui seguenti pilastri inderogabili:

### 4.1 MetconIntervalRepeatMode
Definisce la modalità di ripetizione delle stazioni ordinate:
1. `'full_sequence'`:
   - `sequence.rounds` rappresenta il numero di volte in cui l'intera sequenza di stazioni viene ripetuta.
   - Ogni stazione viene eseguita esattamente una volta per round.
   - `station.rounds` **non è consentito**: se presente viene rigettato da `validateIntervalSequence` con l'errore: `"${stationLabel}.rounds è consentito solo con repeatMode=\"per_station\"."`.
2. `'per_station'`:
   - Ogni stazione completa tutte le proprie ripetizioni consecutive prima di passare alla stazione successiva.
   - `sequence.rounds` funge da numero di ripetizioni predefinito per stazione.
   - `station.rounds`, se presente sulla singola stazione, sovrascrive il valore predefinito per quella specifica stazione.
   - Non vi è alcun riposo implicito tra le ripetizioni consecutive della stessa stazione.

### 4.2 MetconIntervalRestMode
Definisce la collocazione strutturale dei recuperi prescritti:
1. `'none'`: nessun recupero previsto nella sequenza. `includeFinalRest = true` è esplicitamente rigettato.
2. `'after_each_station'`: prevede un recupero dopo il completamento delle ripetizioni della stazione. Con `repeatMode = 'per_station'`, il recupero avviene una sola volta, al termine di tutte le ripetizioni consecutive della stazione. Richiede almeno una stazione con `restAfterSec > 0`.
3. `'after_sequence'`: prevede un blocco di recupero dopo l'esecuzione dell'intera sequenza di stazioni. Richiede `restAfterSequenceSec > 0`.
4. `'between_rounds'`: prevede un recupero collocato rigorosamente **tra** i round completi della sequenza. Richiede `restBetweenRoundsSec > 0`. Non si applica mai dopo l'ultimo round (`includeFinalRest = true` è rigettato).
5. **Incompatibilità semantica hard D2:** La combinazione `repeatMode = 'per_station'` insieme a `restMode = 'between_rounds'` è semanticamente ambigua ed è respinta con errore:
   `"Combinazione non ammessa: repeatMode=\"per_station\" con restMode=\"between_rounds\" è semanticamente ambigua."`.

### 4.3 MetconStation e Completion Trigger
La stazione è definita da una discriminated union pura su `completionTrigger`:
- **Stazione temporizzata (`completionTrigger: 'duration'`):** `workSec` è obbligatorio, finito e $> 0$. I movimenti interni possono dichiarare `durationSec` coerente con `workSec`.
- **Stazione a prescrizione manuale (`completionTrigger: 'prescription'`):** Il completamento è demandato all'esecuzione del volume (ripetizioni, metri, calorie). `workSec` **non deve essere presente** (vietato inventare durate implicite).

### 4.4 Default Canonici di `includeFinalRest` (`resolveEffectiveIncludeFinalRest`)
- `none` $\rightarrow$ tassativamente `false`.
- `after_each_station` $\rightarrow$ predefinito `false` (sovrascrivibile a `true` se `seq.includeFinalRest === true`).
- `after_sequence` $\rightarrow$ predefinito `true` (sovrascrivibile a `false` se `seq.includeFinalRest === false`).
- `between_rounds` $\rightarrow$ tassativamente `false`.

### 4.5 Riutilizzo del Runtime `intervalEngine.ts`
Il generatore R5 **non deve** replicare l'espansione temporale o il calcolo dei singoli secondi. La funzione pura:
```typescript
buildIntervalExecutionPlan(seq: MetconIntervalSequenceSpec): BuildIntervalPlanResult
```
è il validatore e costruttore ufficiale. Se restituisce `{ ok: true, value: IntervalExecutionPlan }`, la timeline, il conteggio degli slot per stazione e il `durationSummary` sono certificati.

---

## 5. Architettura Proposta (Decisione D1)

Si conferma l'adozione dell'architettura **Dedicated Composer Orchestrated by Pipeline** (Alternativa 2):

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        ARCHITETTURA GENERATORE METCON R5                               │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│   [metconGenerator.ts] (Pipeline Orchestrator a 7 Stadi)                              │
│         │                                                                              │
│         ├── Stage 1: Request Normalization & Goal/Format Resolution                   │
│         │              │                                                               │
│         │              └── invoca [metconDurationPolicy.ts] (Validazione temporale)    │
│         │                                                                              │
│         ├── Stage 2: Candidate Space & Hard Filters ([metconSpaceGenerator.ts])        │
│         │                                                                              │
│         ├── Stage 3: Movement Tuples Assembly (2..4 movimenti compatibili)             │
│         │                                                                              │
│         ├── Stage 4: Multi-Objective Scoring & Pareto Frontier Selection               │
│         │              │                                                               │
│         │              └── invoca [metconCompositionScorer.ts] & Selector              │
│         │                                                                              │
│         ├── Stage 5: Protocol-Specific Composition & Prescriptions                     │
│         │              │                                                               │
│         │              ├── se format === 'amrap' \| 'for_time' ──> logica continua    │
│         │              ├── se format === 'emom' ───────────────> logica EMOM           │
│         │              └── se format === 'interval' ───────────> [NUOVO COMPOSITORE]   │
│         │                                                           │                  │
│         │                                            [metconIntervalComposer.ts]       │
│         │                                            - stazioni / round / riposi       │
│         │                                            - buildIntervalExecutionPlan()    │
│         │                                                                              │
│         ├── Stage 6: Hard Feasibility & Validation ([metconValidation.ts])             │
│         │                                                                              │
│         └── Stage 7: Output Emission, Snapshot-First (S1-R) & Result Construction      │
│                                                                                        │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

### Principi Architetturali
1. **Pipeline comune preservata:** Candidate selection, filtri di inventario, Pareto frontier e ordinamento dei candidati restano centralizzati e condivisi.
2. **Nessun refactoring opportunistico:** AMRAP, For Time ed EMOM continuano a funzionare con la logica attuale, salvo l'adeguamento alla nuova policy di durata.
3. **Isolamento della complessità a intervalli:** La costruzione di `MetconIntervalSequenceSpec` risiede interamente in `metconIntervalComposer.ts`.

---

## 6. Responsabilità dei Componenti

| Componente | File | Responsabilità Primaria | Cosa NON deve fare |
|---|---|---|---|
| **Pipeline Orchestrator** | `src/utils/metconGenerator.ts` | Normalizzazione richieste, coordinamento stadi 1–7, gestione seed PRNG, emissione workout finale e diagnostica. | Non contiene la logica di calcolo dettagliata delle stazioni intervallate. |
| **Interval Composer** | `src/utils/metconIntervalComposer.ts` | Riceve tupla candidata, target temporale e profilo; determina stazioni, round, repeatMode, restMode e work/rest; produce `MetconIntervalSequenceSpec` e convalida con `buildIntervalExecutionPlan`. | Non accede direttamente allo storage o a React; non altera i filtri di catalogo. |
| **Duration Policy** | `src/utils/metconDurationPolicy.ts` | Valuta la compatibilità temporale tra richiesta utente e vincoli intrinseci del protocollo; distingue i 6 concetti temporali; dichiara l'incompatibilità temporale. | Non impone range universali arbitrari; non forza combinazioni matematicamente impossibili. |
| **Validation Engine** | `src/utils/metconValidation.ts` & `src/utils/metconDomainContracts.ts` | Verifica i vincoli hard di livello 1 (strutturali) e livello 2 (temporali); impedisce l'emissione di workout non conformi. | Nessun punteggio o euristica può sanare un fallimento di validazione. |
| **Composition Scorer** | `src/utils/metconCompositionScorer.ts` | Valuta le 5 dimensioni indipendenti della tupla candidata (motorPattern, muscleDistribution, jointSpinalStress, profileAffinity, contextSynergy). | Non produce punteggi compositi totali arbitrari (`totalScore: null`). |
| **Selector & Frontier** | `src/utils/metconCompositionSelector.ts` | Estrae la frontiera di Pareto multi-obiettivo e seleziona deterministicamente il candidato migliore tramite seed. | Non applica pesi arbitrari; non rilassa vincoli di inventario. |
| **Persistence & Snapshot** | `src/utils/metconSemanticSnapshot.ts` & `src/utils/backupService.ts` | Crea snapshot S1-R immutabili per ogni movimento; garantisce round-trip in Backup Schema V2. | Non altera record legacy S2/S3. |

---

## 7. Contratto Concettuale della Policy Temporale (`MetconDurationPolicy`)

In ossequio alla decisione approvata **D2**, la policy temporale centralizza la gestione temporale senza range globali arbitrari.

### 7.1 Distinzione delle Dimensioni Temporali (D3 / ADR-M434-B4-001)
La policy distingue formalmente:
1. `desiredDurationSec`: la durata richiesta esplicitamente dall'utente o dal contesto di sessione.
2. `prescribedDurationSec`: la durata fissata deterministicamente dalla struttura del workout (finita e $>0$ per AMRAP, EMOM e INTERVAL completamente temporizzati; `null` per formati a prestazione pura).
3. `estimatedDurationSec`: stima euristica o statistica, esplicitamente contrassegnata come stima e mai confusa con una misura.
4. `actualElapsedSec`: il tempo reale registrato dal cronometro a fine sessione.
5. `timeCapSec`: il limite temporale invalicabile oltre il quale l'esecuzione viene interrotta dal timer.
6. `durationEvaluability`: stato di valutabilità canonico (`evaluable`, `partially_evaluable`, `not_evaluable`).
7. `temporalFeasibility`: stato di fattibilità fisica rispetto alle capacità umane (`feasible`, `not_feasible`, `not_applicable`).

### 7.2 Regole per Protocollo

| Protocollo | Durata Prescritta (`prescribedDurationSec`) | Time Cap (`timeCapSec`) | Valutabilità (`durationEvaluability`) | Condizioni di Non Fattibilità Esplicita |
|---|---|---|---|---|
| `amrap` | Uguale alla finestra temporale prescritta (`timeCapSec`). | Coincide con la durata del countdown. | `evaluable` | Durata $< 3$ minuti (insufficiente per accumulo ciclico) o non finita. |
| `for_time` | Assente (`null`). Il tempo dipende dalla velocità dell'atleta. | Opzionale o richiesto come tetto massimo di salvaguardia. | `not_evaluable` (salvo benchmark storici noti). | Time cap irrealisticamente basso rispetto al volume prescritto. |
| `emom` | Determinata esattamente da: $\text{totaleIntervalli} \times \text{intervalloSec}$. | Coincide con la durata totale dell'EMOM. | `evaluable` | Durata richiesta non divisibile per la struttura degli intervalli o recupero stimato $< 0$. |
| `interval` | Determinata esattamente da `durationSummary.prescribedDurationSec` se tutte le stazioni sono a tempo. | Coincide con la durata prescritta (se timed) o time cap dedicato. | `evaluable` se 100% timed; `partially_evaluable` se include stazioni a prescrizione. | Il target richiesto non è raggiungibile con combinazioni intere di stazioni, round e riposi; oppure lavoro per stazione irrealistico. |
| `tabata` | Esattamente 240 secondi (8 intervalli 20" work / 10" rest) per blocco singolo. | 240 secondi per blocco. | `evaluable` | Non generato in R5 (mantiene identità autonoma protetta). |

### 7.3 Principio di Rifiuto Esplicito
Se la durata richiesta non può essere composta in modo atleticamente valido (ad esempio, un utente che richiede 7 minuti per un interval a 4 stazioni con round minimi che richiederebbero almeno 8 minuti), la policy **rifiuta la generazione** restituendo una diagnostica esplicita di non fattibilità (`temporalFeasibility = 'not_feasible'`). È tassativamente vietato comprimere arbitrariamente i riposi o alterare i movimenti pur di forzare il target temporale `[APPROVED]`.

---

## 8. Matrice di Compatibilità Profilo / Protocollo

L'analisi dei 5 profili implementati (`CONDITIONING_PROFILE_REGISTRY`) rispetto ai protocolli stabilisce la seguente matrice motivata:

| Profilo di Condizionamento | AMRAP | For Time | EMOM | INTERVAL (Nuovo) | Motivazione Fisiologica e Strutturale Verificata |
|---|---|---|---|---|---|
| `aerobic_endurance` | `compatible` `[VERIFIED]` | `conditionally_compatible` `[VERIFIED]` | `compatible` `[VERIFIED]` | `conditionally_compatible` `[PROPOSED]` | **Condizioni INTERVAL:** Rapporto Lavoro:Riposo elevato ($W:R \ge 2:1$, es. 40s/20s o 45s/15s); stazioni a basso impatto o cardio ciclico; volume complessivo sostenibile. |
| `metabolic_threshold` | `compatible` `[VERIFIED]` | `compatible` `[VERIFIED]` | `compatible` `[VERIFIED]` | `conditionally_compatible` `[PROPOSED]` | **Condizioni INTERVAL:** Rapporto Lavoro:Riposo bilanciato ($W:R \approx 1:1$, es. 30s/30s); alta densità e coinvolgimento muscolare diffuso. |
| `strength_endurance` | `compatible` `[VERIFIED]` | `compatible` `[VERIFIED]` | `compatible` `[VERIFIED]` | `conditionally_compatible` `[PROPOSED]` | **Condizioni INTERVAL:** Stazioni con varianti di forza controllata; recuperi tra stazioni sufficienti a prevenire il decadimento tecnico esecutivo. |
| `power_sprint` | `not_compatible` `[VERIFIED]` | `not_compatible` `[VERIFIED]` | `conditionally_compatible` `[VERIFIED]` | **`compatible`** `[PROPOSED]` | **Risoluzione del paradosso `metconTiming.ts:1287`:** INTERVAL è il solo protocollo in grado di garantire sforzi brevi ad alta esplosività con ampio recupero ($W:R \le 1:3$, es. 15s sprint / 45s riposo). AMRAP e For Time continui sono certificati come strutturalmente incompatibili. |
| `low_impact_aerobic` | `compatible` `[VERIFIED]` | `conditionally_compatible` `[VERIFIED]` | `compatible` `[VERIFIED]` | `conditionally_compatible` `[PROPOSED]` | **Condizioni INTERVAL:** Stazioni rigorosamente filtrate per `jointImpact = 'low'` e carichi lombari/assiali minimi (es. vogatore, bike, carry, core statico). |

*Nota di rigore scientifico:* I rapporti $W:R$ sopra indicati sono linee guida euristiche di programmazione dell'allenamento, non parametri fisiologici scientificamente validati o universali `[APPROVED]`.

---

## 9. Analisi delle Dimensioni di Scoring (`metconCompositionScorer.ts`)

L'analisi esaustiva di `src/utils/metconCompositionScorer.ts` e `metconCompositionSelector.ts` rispetto alle 7 dimensioni di qualità evidenzia:

1. **Compatibilità dei movimenti con il profilo:**  
   **GIÀ RAPPRESENTATA `[VERIFIED]`** dalla dimensione `profileAffinity` (`scoreProfileAffinity()`), che valuta la corrispondenza dei pattern primari e secondari, il ruolo del cardio ciclico e la complessità tecnica.
2. **Alternanza dei pattern motori:**  
   **RAPPRESENTATA PARZIALMENTE `[VERIFIED]`** dalla dimensione `motorPattern`, che penalizza la duplicazione di pattern all'interno della tupla (spinta, trazione, accovacciata, cerniera). Tuttavia, l'alternanza sequenziale ordinata (stazione $i$ vs stazione $i+1$) è gestita a valle nell'ordinamento e non come criterio di selezione della tupla.
3. **Ridondanza muscolare e biomeccanica:**  
   **GIÀ RAPPRESENTATA `[VERIFIED]`** dalla dimensione `muscleDistribution` (sovrapposizione distrettuale) e a livello hard dai `redundancyGroups` di catalogo.
4. **Coerenza tra lavoro e recupero:**  
   **NON RAPPRESENTATA NELLO SCORER / GESTITA COME VINCOLO HARD `[VERIFIED]`**. In `metconTiming.ts:evaluateWorkRestCharacterFormatCoherence`, la coerenza lavoro/riposo è un filtro di ammissibilità, non uno score morbido.
5. **Compatibilità dell'attrezzatura:**  
   **NON RAPPRESENTATA NELLO SCORER / GESTITA COME HARD FILTER `[VERIFIED]`**. L'attrezzatura è un vincolo binario invalicabile (`matchesInventory` in `metconHardFilter.ts`). Non può essere trasformata in uno score continuo.
6. **Volume complessivo:**  
   **NON RAPPRESENTATA NELLO SCORER / GESTITA IN FASE DI PRESCRIZIONE `[VERIFIED]`**.
7. **Coerenza temporale:**  
   **NON RAPPRESENTATA NELLO SCORER / GESTITA IN FASE DI VALIDAZIONE HARD `[VERIFIED]`**.

### Conclusione per il Composer INTERVAL
Il composer INTERVAL riutilizzerà lo scoring multi-obiettivo esistente per selezionare la tupla ottimale di movimenti sulla frontiera di Pareto, senza introdurre punteggi compositi arbitrari o moltiplicare inutilmente le dimensioni di scoring `[APPROVED]`.

---

## 10. Candidate Selection, Inventario e Fallback

Il futuro `metconIntervalComposer.ts` dovrà sottostare rigorosamente alle seguenti regole:
- **Inventario e Bodyweight:** Se richiesto `bodyweightOnly`, sono ammesse solo varianti con `loadMode === 'none'` `[APPROVED]`. Nessun esercizio con bilanciere o manubri può essere selezionato se l'attrezzatura non è presente nell'inventario utente.
- **Varianti Idonee:** Il catalogo conta 101 varianti: 57 `eligible`, 16 `conditional`, 28 `not_eligible`. Nessun fallback può ammettere varianti `not_eligible` `[VERIFIED]`.
- **Politica dei Fallback:**
  - Fallback L0: composizione standard (es. 3 o 4 stazioni da candidati `eligible`).
  - Fallback L1: riduzione del numero di stazioni a 2.
  - Fallback L2: ammissione controllata di varianti `conditional` ammesse (preservando il blocco assoluto delle varianti `heavy_barbell_cycling` e `low_fatigue_context`).
- **Determinismo e Seed:** Ogni scelta discreta (numero stazioni, selezione varianti dalla frontiera di Pareto, assegnazione tempi) deve essere governata dal generatore PRNG locale seed-based (`createMulberry32Prng`). A parità di input e seed, l'output deve risultare rigorosamente identico `[APPROVED]`.

---

## 11. Compatibilità con Persistenza e Snapshot-First

### 11.1 Principio Snapshot-First (S1-R / S2 / S3)
- Ogni movimento inserito nelle stazioni generate deve ricevere uno snapshot semantico di livello **S1-R** (`formulaVersion: 1`), contenente: `variantId`, `pattern`, `muscleGroup`, `jointImpact`, `stressLoads`, `technicalComplexity`, `loadMode`.
- È vietato emettere movimenti privi di snapshot semantico affidabile `[APPROVED]`.

### 11.2 Compatibilità con lo Schema di Backup V2
- Lo schema di backup `BACKUP_SCHEMA_VERSION = 2` include già il supporto completo per il campo `intervalSequence?: MetconIntervalSequenceSpec` sia all'interno di `WorkoutRoutine.metcon` (`MetconConfig`), sia all'interno di `WorkoutSession.metconResult` (`MetconResultLog`) `[VERIFIED]`.
- L'introduzione della generazione INTERVAL **non richiede una migrazione a Schema V3** `[VERIFIED]`.
- I record storici legacy continuano a essere interpretati senza reinterpretazioni retroattive.

---

## 12. Matrice dei Vincoli Obbligatori

| Ambito | Vincolo Inderogabile | Meccanismo di Controllo |
|---|---|---|
| **Dati** | `null` e `undefined` non equivalgono a zero. Nessun dato inventato. | Type guard finite e contratti null-safe in TypeScript. |
| **Durata** | Distinzione rigorosa tra durata richiesta, prescritta, stimata e misurata. | Contratto `MetconTimingContract`. |
| **Timer vs Lavoro** | La scadenza del timer non equivale a lavoro completato. | Separazione `MetconTimerOutcome` e `MetconCompletionState`. |
| **Contratti INTERVAL** | `repeatMode`: solo `'full_sequence'` o `'per_station'`. `restMode`: solo `'none'`, `'after_each_station'`, `'after_sequence'`, `'between_rounds'`. | `validateIntervalSequence` in `metconDomainContracts.ts`. |
| **Catalog Policy** | Varianti `not_eligible` e varianti conditional bloccate restano escluse. | Hard Filter centralizzato in `metconHardFilter.ts`. |
| **Architettura** | Nessun refactoring generalizzato della pipeline esistente. | Integrazione modulare tramite `metconIntervalComposer.ts`. |
| **Determinismo** | Risultati 100% riproducibili a parità di seed. | PRNG locale `createMulberry32Prng`. |

---

## 13. Sequenza R5 e Dipendenze

La scomposizione controllata della fase R5 è strutturata come segue:

```
[R5-P1] (ATTUALE) Architectural Decisions & Domain Contract Verification (ADR READ-ONLY)
   │
   ▼
[R5-P2] Technical Specification & Detailed Acceptance Matrix (Specifica tecnica esecutiva)
   │
   ▼
[R5.1]  Modular Duration Policy & Removal of Global 9–15 Min Hardcap
        - Creazione `src/utils/metconDurationPolicy.ts`
        - Aggiornamento validazione durata in `metconGenerator.ts` e `metconValidation.ts`
        - Test mirati di durata per protocollo
   │
   ▼
[R5.2]  Interval Sequence Composer & Pipeline Integration
        - Creazione `src/utils/metconIntervalComposer.ts`
        - Aggiornamento tipi in `src/types/metconEngine.ts` (aggiunta `'interval'`)
        - Integrazione nello Stage 5 di `metconGenerator.ts`
        - Validazione con `buildIntervalExecutionPlan`
   │
   ▼
[R5.3]  Conditioning Profiles & Scoring Alignment (Power Sprint)
        - Inclusione condizionata di `'interval'` nei `preferredFormats` di `power_sprint`
        - Aggiornamento diagnostica coerenza protocollo/profilo
        - Validazione Snapshot-First S1-R per stazioni
   │
   ▼
[R5.4]  Independent Acceptance Audit & Final Verification (STRICT READ-ONLY)
        - Audit completo regressioni, TypeScript, test suite, build Vite e PWA
```

---

## 14. Decisioni Approvate

Le seguenti decisioni costituiscono la baseline concettuale confermata per R5:
- **ADR-R5-D1 `[APPROVED]`:** Adozione dell'Alternativa 2 (Compositore INTERVAL dedicato `metconIntervalComposer.ts` orchestrato dalla pipeline comune di `metconGenerator.ts`).
- **ADR-R5-D2 `[APPROVED]`:** Eliminazione del vincolo globale 9–15 minuti; introduzione di una gestione della durata protocollo-dipendente senza range universali arbitrari; distinzione delle 6 dimensioni temporali di D3.
- **ADR-R5-D3 `[APPROVED]`:** Preservazione assoluta dell'identità canonica dei protocolli (Tabata, Rounds For Time, Navy SEAL e Multi-Event mantengono contratti e timer distinti; generazione di Tabata e Rounds Cap non autorizzata in R5).
- **ADR-R5-D4 `[APPROVED]`:** Adozione esclusiva del contratto canonico INTERVAL R4 (`repeatMode: 'full_sequence' | 'per_station'`, `restMode: 'none' | 'after_each_station' | 'after_sequence' | 'between_rounds'`, `completionTrigger: 'duration' | 'prescription'`).
- **ADR-R5-D5 `[APPROVED]`:** Riuso di `intervalEngine.ts` come motore di espansione e validazione temporale per il compositore.
- **ADR-R5-D6 `[APPROVED]`:** Mantenimento dello schema di backup V2 senza migrazioni di versione.

---

## 15. Questioni Ancora Aperte (Open Decisions)

Le seguenti questioni rimangono aperte per definizione formale prima delle fasi esecutive:

1. **OD-R5-01 (Interfaccia UI Durata nel Modal del Generatore) `[OPEN]`:**  
   Come presentare la selezione della durata in `MetconGeneratorModal.tsx` una volta rimosso il vincolo fisso 9–15 minuti?  
   *Opzioni:* (A) Input numerico con validazione contestuale al formato; (B) Chip dinamici suggeriti in base al protocollo scelto; (C) Selettore a intervalli predefiniti.
2. **OD-R5-02 (Criterio di selezione automatica di INTERVAL) `[OPEN]`:**  
   In modalità standalone senza preferenza esplicita di formato, quando il motore deve preferire INTERVAL rispetto ad AMRAP o EMOM?  
   *Proposta:* Preferire INTERVAL primariamente quando il profilo è `power_sprint`, oppure su richiesta esplicita dell'utente (`preferredType = 'interval'`).
3. **OD-R5-03 (Struttura di default per stazioni INTERVAL) `[OPEN]`:**  
   Quale range di stazioni e round considerare fisiologicamente canonico per il generatore automatico (es. 2–4 stazioni con 3–5 round)?

---

## 16. Rischi e Dipendenze Tecniche

- **Rischio R-01 (Aggiornamento test sui vincoli 9–15 min) `[PROPOSED]`:** La suite esistente include test specifici (es. `metconGeneratorDeterminism.test.ts`) che asseriscono il rifiuto di durate $< 9$ o $> 15$. La fase R5.1 dovrà aggiornare questi test per riflettere le nuove regole della policy senza creare falle di regressione.
- **Rischio R-02 (Complessità combinatoria delle stazioni) `[PROPOSED]`:** La moltiplicazione di stazioni e round potrebbe aumentare i tentativi di validazione. Il riuso del budget esistente (`METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64`) e l'assemblaggio di tuple da 2 a 4 movimenti garantiscono che l'esplorazione rimanga entro $< 10$ ms.
- **Rischio R-03 (Snapshot S1-R per stazioni) `[PROPOSED]`:** È necessario assicurare che ogni movimento all'interno di ciascuna stazione mantenga l'integrità del proprio snapshot semantico e della `prescriptionUnit`.

---

## 17. Matrice Preliminare di Accettazione per R5

| ID Criterio | Ambito di Verifica | Criterio di Accettazione Misurabile |
|---|---|---|
| **AC-R5-01** | Contratti di Dominio | `MetconIntervalSequenceSpec` generata utilizza esclusivamente i tipi canonici R4 (`full_sequence`/`per_station`, `none`/`after_each_station`/`after_sequence`/`between_rounds`). |
| **AC-R5-02** | Validazione Timeline | Ogni workout a intervalli generato passa `buildIntervalExecutionPlan(seq)` con esito `ok: true`. |
| **AC-R5-03** | Flessibilità Durata | Il generatore accetta durate valide specifiche per protocollo (es. 4 min per sprint intervallati o durate estese per endurance) rifiutando durate incoerenti. |
| **AC-R5-04** | Risoluzione Power Sprint | Il profilo `power_sprint` è in grado di generare workout a intervalli con rapporto lavoro:riposo adeguato senza incorrere in incompatibilità strutturali. |
| **AC-R5-05** | Snapshot-First | Il 100% dei movimenti generati possiede uno snapshot semantico valido di livello S1-R. |
| **AC-R5-06** | Determinismo | Due generazioni con medesimo seed e identiche opzioni producono output identico al carattere. |
| **AC-R5-07** | Persistenza e Backup | I workout a intervalli generati superano il round-trip di export/import in Backup Schema V2. |
| **AC-R5-08** | Regressioni Zero | AMRAP, For Time ed EMOM preesistenti conservano inalterato il loro comportamento e la suite di test completa passa con zero errori. |

---

*Documento formalizzato in modalità READ-ONLY. Nessun codice applicativo o file di test è stato modificato.*

---

## Nota di Rettifica Formale (`M.4.3.4-R5-P2.1`)

Senza modificare le decisioni architetturali approvate **ADR-R5-D1..D6**, si annotano le seguenti precisazioni formali rispetto al codice reale verificate in `M.4.3.4-R5-P2.1`:

1. **Snapshot semantico S1-R (Sezione 11.1):** i campi reali di `ResolvedMetconMovementSemanticSnapshot` (`src/types/workout.ts:262–284`, `src/utils/metconSemanticSnapshot.ts:150–189`) includono `resolvedVariantId`, `originalName`, `category`, `equipment`, `primaryMuscleGroup`, `primaryPattern`, `secondaryPatterns`, `secondaryMuscles`, `jointImpact`, `lumbarLoad`, `axialLoad`, `technicalComplexity`, `isBodyweight`, `isCardio` (non esistono `stressLoads` né `loadMode`).
2. **Pipeline del generatore (Sezione 5):** il commento architetturale effettivo in `src/utils/metconGenerator.ts:2203–2214` descrive **10 passaggi concreti** (+ pre-validazioni `0a`/`0b`); la mappatura esplicita con i macro-stadi architetturali è riportata in `docs/adr/ADR-M434-R5-P2-metcon-interval-technical-specification.md` (Sezione 4.1).
3. **Budget di validazione `64` (Sezione 16):** `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` conta esclusivamente i cache miss che eseguono `validateGeneratedMetcon()`; nessuna stima temporale non misurata va assunta come requisito.
4. **Riferimento normativo operativo:** per tutti i dettagli tecnici, i contratti esatti e la matrice di accettazione riconciliata fare riferimento a `docs/adr/ADR-M434-R5-P2-metcon-interval-technical-specification.md` e `docs/audit/R5-P2-metcon-acceptance-matrix.md`.
5. **Stato Decisioni Aperte (`M.4.3.4-R5.1`):** l'utente ha formalmente approvato **`OD-R5-01..06`** (`C`, `B`, `C`, `B`, `B`, `B`). In `R5.1` è stata implementata esclusivamente `OD-R5-01` (UI durata in `MetconGeneratorModal.tsx`); le restanti decisioni restano pianificate per `R5.2`/`R5.3` (con budget invariato a `64`).

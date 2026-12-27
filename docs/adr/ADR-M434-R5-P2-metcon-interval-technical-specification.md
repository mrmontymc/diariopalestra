# ADR-M434-R5-P2 — Specifica Tecnica Esecutiva & Matrice di Accettazione

- **Identificativo:** `ADR-M434-R5-P2`
- **Titolo:** M.4.3.4-R5-P2 — Specifica Tecnica Esecutiva per l'Integrazione del Protocollo INTERVAL nel Generatore METCON, la Centralizzazione della Policy Temporale e la Matrice di Accettazione
- **Data:** 27 dicembre 2026
- **Stato:** `formalized (technical specification)`
- **Fase corrente:** `M.4.3.4-R5-P2` (Technical Specification & Acceptance Matrix)
- **Documenti collegati e dipendenze:**
  - `docs/adr/ADR-M434-R5-P1-metcon-interval-generator-architecture.md`
  - `docs/audit/R5-P2-metcon-acceptance-matrix.md`
  - `docs/adr/ADR-M434-B4-001-metcon-domain-and-duration-architecture.md`
  - `docs/adr/001-metcon-engine-boundaries.md`
  - `docs/adr/002-metcon-engine-design-decisions.md`
  - `docs/adr/003-metcon-engine-context-and-profile-contracts.md`

---

## 1. Baseline Verificata e Stato del Repository

La baseline tecnica è stata verificata direttamente nel workspace `/app/applet`:

- **Ambiente Git:** Directory `.git` assente (`NO_GIT`). Nessun comando di scrittura Git è stato eseguito né sono formulate assunzioni su cronologia commit o rami.
- **Versione regole motore generatore:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (`src/utils/metconGenerator.ts:97`) `[VERIFIED]`.
- **Versione schema di backup:** `BACKUP_SCHEMA_VERSION = 2`, `LEGACY_V1_BACKUP_SCHEMA_VERSION = 1` (`src/utils/backupService.ts:82, 83`) `[VERIFIED]`.
- **Compilazione TypeScript:** `npx tsc --noEmit` completato con codice di uscita `0` (zero errori diagnostici) `[VERIFIED]`.
- **Suite di Test Vitest:** 81 file di test eseguiti, 1.145 test superati, 0 falliti, 0 saltati (`vitest run`, tempo esecuzione: 268.66s) `[VERIFIED]`.
- **Modulo Runtime INTERVAL R4:** `src/utils/intervalEngine.ts` pienamente implementato e testato (`IntervalExecutionPlan`, `buildIntervalExecutionPlan`, `advanceIntervalStateByTimeWithElapsed`) `[VERIFIED]`.
- **Contratti di Dominio R1/R4:** `src/types/metconDomain.ts` e `src/utils/metconDomainContracts.ts` stabili e conformi all'ADR-M434-B4-001 `[VERIFIED]`.

---

## 2. Decisioni Architetturali Vincolanti R5-P1

Le decisioni confermate nell'ADR R5-P1 costituiscono i principi inderogabili di questa specifica:

1. **D1 — Dedicated Composer Orchestrated by Pipeline:** La generazione del protocollo INTERVAL è demandata a un modulo puro dedicato `src/utils/metconIntervalComposer.ts`. La pipeline comune a 7 stadi di `src/utils/metconGenerator.ts` resta l'unico orchestratore dell'applicazione. Nessun generatore parallelo, nessun refactoring dei composer continui ed EMOM esistenti salvo quanto necessario per l'adeguamento temporale `[APPROVED]`.
2. **D2 — Protocol-Specific Duration Policy:** Rimozione del vincolo globale 9–15 minuti (`src/utils/metconGenerator.ts:2246–2248`). Centralizzazione della gestione temporale in `src/utils/metconDurationPolicy.ts`. Nessun nuovo range universale arbitrario (es. divieto di gabbie 6–25 min). Separazione rigorosa tra durata richiesta, prescritta, stimata, misurata e time cap `[APPROVED]`.
3. **D3 — Conditional Profile Compatibility & Resolution of Power Sprint:** Associazione esplicita e condizionata tra profili e protocolli. INTERVAL è il protocollo deputato a risolvere l'incompatibilità strutturale di `power_sprint` (`metconTiming.ts:1287`) consentendo sforzi brevi ad alto recupero ($W:R \le 1:3$) `[APPROVED]`.
4. **D4 — Runtime Reuse:** Riuso diretto del motore puro `src/utils/intervalEngine.ts` (`buildIntervalExecutionPlan`). Divieto assoluto di introdurre un secondo modello INTERVAL o di duplicare il calcolo della timeline al secondo `[APPROVED]`.
5. **D5 — Schema V2 Persistence:** Lo schema di backup `BACKUP_SCHEMA_VERSION = 2` è già contrattualmente e strutturalmente predisposto per accogliere `intervalSequence?: MetconIntervalSequenceSpec`. Nessuna migrazione V3 preventiva `[APPROVED]`.
6. **Snapshot-First & Domain Invariants:** Ogni movimento inserito nelle stazioni possiede uno snapshot semantico immutabile di livello **S1-R** (`formulaVersion: 1`). I filtri di inventario sono vincoli hard. Nessun punteggio di scoring può compensare violazioni hard o inventario mancante `[APPROVED]`.

---

## 3. Contratto Canonico INTERVAL R4

Il generatore INTERVAL deve produrre esclusivamente istanze valide di `MetconIntervalSequenceSpec` conformi ai tipi e validatori canonici di `src/types/metconDomain.ts` e `src/utils/metconDomainContracts.ts`:

### 3.1 repeatMode
```typescript
export type MetconIntervalRepeatMode = 'full_sequence' | 'per_station';
```
- `'full_sequence'`: `sequence.rounds` ripete l'intera sequenza ordinata di stazioni. Ciascuna stazione viene eseguita 1 volta per round. `station.rounds` **non è ammesso** (rifiutato da `validateIntervalSequence`).
- `'per_station'`: ogni stazione esegue tutte le proprie ripetizioni consecutive prima di passare alla stazione successiva. `sequence.rounds` definisce il numero di ripetizioni predefinito; `station.rounds` (se dichiarato sulla singola stazione) lo sovrascrive per quella stazione. Nessun recupero implicito tra le ripetizioni consecutive della medesima stazione.

### 3.2 restMode
```typescript
export type MetconIntervalRestMode =
  | 'none'
  | 'after_each_station'
  | 'after_sequence'
  | 'between_rounds';
```
- `'none'`: nessun riposo prescritto. `includeFinalRest = true` è rigettato.
- `'after_each_station'`: riposo collocato dopo il completamento delle ripetizioni di ogni stazione. Richiede almeno una stazione con `restAfterSec > 0`. `includeFinalRest` default: `false`.
- `'after_sequence'`: riposo collocato dopo l'esecuzione della sequenza completa di stazioni. Richiede `restAfterSequenceSec > 0`. `includeFinalRest` default: `true`.
- `'between_rounds'`: riposo collocato rigorosamente **tra** i round della sequenza completa. Richiede `restBetweenRoundsSec > 0`. Non si applica mai dopo l'ultimo round (`includeFinalRest = true` è rigettato).
- **Incompatibilità semantica hard D2:** La combinazione `repeatMode = 'per_station'` con `restMode = 'between_rounds'` è semanticamente ambigua ed è respinta come violazione strutturale `[APPROVED]`.

### 3.3 Completion Trigger
```typescript
export type MetconStation =
  | {
      readonly id?: string;
      readonly order: number;
      readonly label?: string;
      readonly rounds?: number;
      readonly completionTrigger: 'duration';
      readonly workSec: number; // Obbligatorio finito > 0
      readonly restAfterSec?: number;
      readonly movements: readonly MetconMovementItem[];
    }
  | {
      readonly id?: string;
      readonly order: number;
      readonly label?: string;
      readonly rounds?: number;
      readonly completionTrigger: 'prescription'; // workSec ASSENTE
      readonly restAfterSec?: number;
      readonly movements: readonly MetconMovementItem[];
    };
```

---

## 4. Specifica Tecnica della Pipeline di Generazione

La generazione mantiene l'orchestrazione a 7 stadi deterministici in `src/utils/metconGenerator.ts`:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        PIPELINE DI GENERAZIONE DETERMINISTICA                          │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│   [Stadio 1: Normalizzazione e Risoluzione Obiettivo/Formato]                         │
│   Input: MetconGenerationRequest (modalità, profilo, durata, seed, inventario)         │
│   Logica: Normalizza input, valida seed, invoca MetconDurationPolicy                   │
│   Output: NormalizedMetconGenerationRequest, Formato Target, Policy Temporale          │
│                                                                                        │
│   [Stadio 2: Spazio dei Candidati e Filtri Hard]                                      │
│   Input: Catalogo (101 varianti), Inventario utente, Limitazioni dichiarate            │
│   Logica: Filtro hard inventory, idoneità (57 eligible, conditional ammesse)          │
│   Output: Functional Candidate Pool (max 18), Cardio Candidate Pool (max 4)            │
│                                                                                        │
│   [Stadio 3: Assemblaggio delle Tuple di Movimenti]                                   │
│   Input: Pool candidati, target movimento count (2..4), cardio policy                 │
│   Logica: Combinatoria deterministica ordinata per fingerprint catalogo                │
│   Output: CandidateTuple[] (funzionali + eventuale cardio)                             │
│                                                                                        │
│   [Stadio 4: Ottimizzazione Multi-Obiettivo e Frontiera di Pareto]                    │
│   Input: CandidateTuple[], Profilo di condizionamento, Contesto sessione               │
│   Logica: Valutazione 5 dimensioni (motorPattern, muscleDistribution, stress,         │
│           profileAffinity, contextSynergy). totalScore = null. Estrazione Pareto.     │
│   Output: ScoredCandidateEntry[] sulla Frontiera di Pareto, Selezione con Seed         │
│                                                                                        │
│   [Stadio 5: Composizione Specifica per Protocollo e Prescrizioni]                    │
│   Input: Tupla selezionata, Formato target, Durata richiesta, Profilo, PRNG            │
│   Logica: Branching sul protocollo:                                                    │
│           - 'amrap' | 'for_time' ──> logica continua esistente                       │
│           - 'emom' ───────────────> logica EMOM esistente                             │
│           - 'interval' ───────────> DELEGA A metconIntervalComposer.ts                 │
│   Output: Configurazione movimenti / MetconIntervalSequenceSpec                       │
│                                                                                        │
│   [Stadio 6: Validazione Hard e Coerenza Temporale]                                   │
│   Input: Workout generato, MetconValidationContext                                     │
│   Logica: Validazione strutturale e temporale (buildIntervalExecutionPlan)            │
│   Output: MetconValidationResult { ok: boolean, errors: string[] }                    │
│                                                                                        │
│   [Stadio 7: Emissione Output, Snapshot Semantici e Diagnostica]                      │
│   Input: Workout validato, Fingerprint catalogo, Seed risolto                          │
│   Logica: Creazione snapshot S1-R per ogni movimento, metadati determinismo           │
│   Output: GeneratedMetconResult { success: true, workout: GeneratedMetcon }            │
│                                                                                        │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

### 4.1 Contratto Concettuale di `metconIntervalComposer.ts`

```typescript
export interface IntervalComposerInput {
  readonly tuple: CandidateTuple;
  readonly desiredDurationSec?: number;
  readonly profile: ConditioningProfileRuleSet | null;
  readonly intensity: MetconIntensityLevel | null;
  readonly userLevel: TechnicalComplexityLevel;
  readonly inventoryConstraints: MetconConstraintSet | null;
  readonly prng: () => number;
  readonly seed: string;
}

export interface IntervalComposerSuccess {
  readonly ok: true;
  readonly sequenceSpec: MetconIntervalSequenceSpec;
  readonly executionPlan: IntervalExecutionPlan;
  readonly prescribedDurationSec: number;
  readonly timingContract: MetconTimingContract;
  readonly templateKind: 'custom_proportional' | 'standard_work_rest' | 'density_circuit';
  readonly diagnostics: readonly MetconEngineDiagnostic[];
}

export interface IntervalComposerFailure {
  readonly ok: false;
  readonly errorCode:
    | 'unsupported_temporal_target'
    | 'station_composition_failed'
    | 'interval_plan_validation_failed'
    | 'profile_work_rest_incompatible';
  readonly message: string;
  readonly diagnostics: readonly MetconEngineDiagnostic[];
}

export type IntervalComposerResult = IntervalComposerSuccess | IntervalComposerFailure;
```

---

## 5. Specifica Dettagliata di `MetconDurationPolicy`

Il modulo puro `src/utils/metconDurationPolicy.ts` centralizza la logica di validazione e valutazione temporale per ciascun protocollo:

### 5.1 Distinzione dei Concetti Temporali
1. `desiredDurationSec` ($T_{req}$): durata desiderata dall'utente o dal piano di sessione (in secondi).
2. `prescribedDurationSec` ($T_{pres}$): durata determinata in modo esatto dalla struttura del protocollo. Finita e positiva per AMRAP, EMOM e INTERVAL temporizzati; `null` per For Time e stazioni a prescrizione manuale.
3. `estimatedDurationSec` ($T_{est}$): stima euristica o statistica basata su benchmark storici. Mai spacciata per misura reale.
4. `actualElapsedSec` ($T_{act}$): tempo reale trascorso al cronometro a fine allenamento.
5. `timeCapSec` ($T_{cap}$): soglia temporale limite oltre la quale il timer interrompe la sessione.
6. `durationEvaluability`: `'evaluable' | 'partially_evaluable' | 'not_evaluable'`.
7. `temporalFeasibility`: `'feasible' | 'not_feasible' | 'not_applicable'`.

### 5.2 Regole Temporali per Protocollo

| Protocollo | Durata Prescritta ($T_{pres}$) | Time Cap ($T_{cap}$) | Valutabilità Canonica | Condizioni di Rifiuto Esplicito (`not_feasible`) |
|---|---|---|---|---|
| **AMRAP** | Coincide esattamente con la durata del countdown ($T_{pres} = T_{req}$). | Coincide con $T_{pres}$. | `evaluable` | $T_{req} < 180\text{ s}$ (3 min, tempo minimo per stimolo di accumulo ciclico continuo). |
| **For Time** | Non applicabile (`null`). | Opzionale o impostato a salvaguardia ($T_{cap} \ge T_{req}$). | `not_evaluable` (nessun ricalcolo forzato). | $T_{cap}$ dichiarato insufficiente per completare il volume minimo prescritto. |
| **Rounds For Time** | Non applicabile (`null`). Autonomo da For Time. | Impostato su time cap a round. | `not_evaluable`. | Volume di round incompatibile con il time cap prescritto. |
| **EMOM** | $\text{totaleIntervalli} \times \text{intervalloSec}$. | Coincide con $T_{pres}$. | `evaluable`. | $T_{req}$ non divisibile per la cadenza, oppure tempo stimato di lavoro $> 85\%$ dell'intervallo (assenza di recupero minimo). |
| **INTERVAL** | Determinata da `buildIntervalExecutionPlan`: $T_{work} + T_{rest}$. | Coincide con $T_{pres}$ (se 100% timed) o cap specifico. | `evaluable` (se 100% timed) / `partially_evaluable` (se misto). | $T_{req}$ non raggiungibile con combinazioni discrete intere di stazioni, round e riposi; oppure lavoro per stazione irrealistico ($< 10\text{ s}$ o $> 180\text{ s}$). |
| **Tabata** | 240 secondi fissi per blocco singolo (8 round 20" work / 10" rest). | 240 secondi per blocco. | `evaluable`. | Non generato in R5 (identità protetta). |
| **Navy SEAL** | Dipendente dai blocchi composti della specifica prova. | Time cap a blocchi multipli. | `partially_evaluable` / `evaluable`. | Non generato in R5 (strutture storiche fisse). |
| **Multi-event** | Somma dei tempi massimi degli eventi composti. | Time cap aggregato multi-stage. | `partially_evaluable`. | Non generato in R5. |

### 5.3 Matrice di Rimozione del Vincolo Globale 9–15 Minuti

| Modulo / File | Comportamento Attuale (Legacy 9–15 min) | Comportamento Richiesto (R5 Duration Policy) | File di Test da Aggiornare |
|---|---|---|---|
| `src/utils/metconGenerator.ts:176` | Commento `durationMin?: number; // 9 to 15` | Tipo flessibile validato da `MetconDurationPolicy` | `src/tests/metconGeneratorDeterminism.test.ts` |
| `src/utils/metconGenerator.ts:2246–2248` | `if (options.durationMin < 9 \|\| options.durationMin > 15)` con errore bloccante | Controllo delegato a `validateProtocolDurationFeasibility(format, durationMin)` | `src/tests/metconGeneratorDeterminism.test.ts:443` |
| `src/utils/metconGenerator.ts:2452` | `const availableDurations = [9, 10, 11, 12, 13, 14, 15] as const;` | Risoluzione dinamica/contestuale per formato e seed | `src/tests/metconProtocolTimingP0.test.ts:39, 95` |
| `src/utils/metconValidation.ts:186–213` | Convalida rigidamente `timeCapSec === durationMin * 60` | Valida $T_{cap}$ e $T_{pres}$ in base al protocollo (continui, EMOM, INTERVAL) | `src/tests/metconEngineIntegration.test.ts` |
| `src/components/MetconGeneratorModal.tsx:586–613` | Label fissa "Durata (range 9 - 15 minuti)" e bottoni `[9, 10, 12, 14, 15]` | Visualizzazione contestuale (chip dinamici o input contestuale in base a decisione aperta OD-R5-01) | `src/tests/metconGeneratorModal.test.tsx` |

---

## 6. Matrice Profilo / Protocollo e Risoluzione `power_sprint`

I 5 profili implementati in `src/utils/metconProfiles.ts` si relazionano ai protocolli secondo la seguente matrice analitica:

| Profilo | AMRAP | For Time | RFT | EMOM | Tabata | INTERVAL (Nuovo) | Evidenza di Codice e Regole di Dominio |
|---|---|---|---|---|---|---|---|
| `aerobic_endurance` | `compatible` | `conditionally_compatible` | `conditionally_compatible` | `compatible` | `not_compatible` | `conditionally_compatible` | **Regole INTERVAL:** $W:R \ge 2:1$ (es. 40s work / 20s rest); stazioni cardio ciclico o funzionali ad alto rendimento aerobico; volume totale continuo sostenibile. |
| `metabolic_threshold` | `compatible` | `compatible` | `compatible` | `compatible` | `conditionally_compatible` | `conditionally_compatible` | **Regole INTERVAL:** $W:R \approx 1:1$ (es. 30s work / 30s rest o 40s/20s); alta densità e coinvolgimento di grandi masse muscolari. |
| `strength_endurance` | `compatible` | `compatible` | `compatible` | `compatible` | `not_compatible` | `conditionally_compatible` | **Regole INTERVAL:** Stazioni con movimenti a corpo libero o con sovraccarico controllato; riposi adeguati a preservare la tecnica esecutiva sotto fatica cumulativa. |
| `power_sprint` | `not_compatible` | `not_compatible` | `not_compatible` | `conditionally_compatible` | `conditionally_compatible` | **`compatible`** | **Risoluzione del blocco:** `metconTiming.ts:1287` dichiara: *"continuous formats of 9-15 min inherently violate alactic requirements without structured work/rest"*. INTERVAL risolve organicamente il requisito: frazioni di lavoro esplosivo breve (10–20s) abbinate a recuperi estesi ($W:R \le 1:3$, es. 15s lavoro / 45s riposo). |
| `low_impact_aerobic` | `compatible` | `conditionally_compatible` | `conditionally_compatible` | `compatible` | `not_compatible` | `conditionally_compatible` | **Regole INTERVAL:** Solo stazioni con `jointImpact = 'low'` e carichi lombari/assiali minimi (es. vogatore, bike, camminata/locomozione, plank/core statico). |

---

## 7. Processo di Composizione INTERVAL & Gestione Template

Il nuovo modulo `metconIntervalComposer.ts` adotta un processo di composizione progressiva in 9 stadi deterministici:

```
[1. Target & Stimulus Analysis] ──> Calcolo budget temporale (lavoro + riposo atteso)
                │
[2. Station Count Resolution] ────> Determinazione stazioni (default 2..4 in base alla durata)
                │
[3. Candidate Tuple Assignment] ──> Assegnazione movimenti della tupla alle stazioni
                │
[4. Work/Rest Ratio Selection] ───> Calcolo workSec e restAfterSec in base al profilo
                │
[5. Rounds Calculation] ──────────> Calcolo round = round(desiredDurationSec / roundDurationSec)
                │
[6. Spec Assembly] ───────────────> Costruzione MetconIntervalSequenceSpec canonica
                │
[7. Plan Expansion] ──────────────> Invocazione pura buildIntervalExecutionPlan(seq)
                │
[8. Feasibility & Checks] ────────> Verifica durata effettiva vs target, tolleranza accettabilità
                │
[9. Return Result] ───────────────> Restituzione al generator per snapshot e validazione finale
```

### Struttura delle Stazioni Generate
- **Numero stazioni ($N_{stazioni}$):** derivato deterministicamente dal numero di movimenti della tupla (tipicamente 3 o 4; 2 in caso di Fallback L1).
- **Modalità di Ripetizione (`repeatMode`):** predefinito `'full_sequence'` per garantire l'alternanza dei distretti muscolari round dopo round. `'per_station'` ammesso se richiesto esplicitamente o per blocchi di accumulo mono-stazione.
- **Modalità di Riposo (`restMode`):** predefinito `'after_each_station'` per circuiti classici work/rest; oppure `'between_rounds'` per blocchi compatti con recupero completo a fine sequenza.

---

## 8. Scoring Multi-Obiettivo & Selezione Pareto

La valutazione qualitativa della tupla candidata rispetta il sistema multi-obiettivo puro di `src/utils/metconCompositionScorer.ts`:
- **`totalScore: null`:** È categoricamente vietato reintrodurre score totali ponderati arbitrari.
- **Frontiera di Pareto:** La selezione estrae le configurazioni non dominate lungo le 5 dimensioni:
  1. `motorPattern`
  2. `muscleDistribution`
  3. `jointSpinalStress`
  4. `profileAffinity`
  5. `contextSynergy`

### Matrice delle Dimensioni Qualitative per INTERVAL

| Dimensione Qualitativa | Trattamento nel Motore | Livello di Controllo | Motivazione Tecnica |
|---|---|---|---|
| **Compatibilità con il Profilo** | `profileAffinity` in `metconCompositionScorer.ts` | Soft Optimization (Pareto) | Premia la corrispondenza con i pattern motori e la presenza cardio gradita al profilo. |
| **Alternanza Pattern Motori** | `motorPattern` + ordinamento stazioni | Pareto + Heuristic Ordering | Evita la vicinanza sequenziale di pattern identici tra stazione $i$ e stazione $i+1$. |
| **Ridondanza Biomeccanica** | `muscleDistribution` + `redundancyGroups` | Hard Constraint + Pareto | Esclude a monte movimenti con gruppi ridondanti vietati dal catalogo. |
| **Coerenza Lavoro / Recupero** | `metconDurationPolicy.ts` | **Hard Constraint** | Se il profilo impone $W:R \le 1:3$, una sequenza con $W:R = 2:1$ è rigettata a priori. |
| **Compatibilità Inventario** | `metconHardFilter.ts` | **Hard Constraint Invalicabile** | Nessun movimento privo di attrezzatura può essere ammesso o compensato da score. |
| **Volume Complessivo** | `metconIntervalComposer.ts` | Hard Feasibility | Limiti minimi e massimi di lavoro per round e totali. |
| **Coerenza Temporale** | `buildIntervalExecutionPlan` | **Hard Validation** | Verifica esatta al secondo della somma dei tempi di lavoro e di riposo. |

---

## 9. Budget di Validazione (64 Tentativi) & Gestione Fallback

Il budget runtime `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (`src/utils/metconGenerator.ts:98`) viene rigorosamente preservato:

### 9.1 Strategia Anti-Esaurimento del Budget
1. **Zero Validation Leak:** La selezione della tupla di movimenti dalla Frontiera di Pareto non consuma tentativi di validazione.
2. **Deterministic Pruning:** Il compositore INTERVAL calcola round e tempi tramite formule analitiche prima di invocare `buildIntervalExecutionPlan`.
3. **Validazione Anticipata:** `buildIntervalExecutionPlan` è una funzione pura in-memory che richiede $< 0.1\text{ ms}$. Se la sequenza non soddisfa la tolleranza temporale o i vincoli, il compositore rettifica round o recuperi deterministicamente prima di restituire il risultato allo Stadio 6.

### 9.2 Livelli di Fallback Controllati
- **Fallback L0 (Standard):** 3 o 4 stazioni da candidati `eligible`, template coerente con il profilo.
- **Fallback L1 (Count Reduction):** Riduzione a 2 stazioni funzionali mantenendo il rapporto $W:R$ richiesto.
- **Fallback L2 (Conditional Admission):** Ammissione di varianti `conditional` consentite dall'inventario (mantenendo rigorosamente bloccate le 11 varianti conditional relative a `heavy_barbell_cycling` e `low_fatigue_context`).
- **Nessuna Violazione Ammessa:** È tassativamente vietato ammettere varianti `not_eligible`, ignorare vincoli di inventario o forzare composizioni assurde pur di generare un workout. In caso di fallimento, il generatore restituisce un errore diagnostico esplicito `[APPROVED]`.

---

## 10. Persistenza, Snapshot-First & Compatibilità Backup V2

### 10.1 Garanzie Snapshot-First
- Ogni movimento inserito nelle stazioni di `intervalSequence` include il campo:
  ```typescript
  semanticSnapshot: MetconMovementSemanticSnapshot (S1-R)
  ```
- Lo snapshot garantisce che il workout storicizzato o inserito in routine non dipenda dalle future mutazioni del catalogo esercizi o del profilo biometrico utente.

### 10.2 Persistenza Senza Migrazione V3
- `src/types/workout.ts:371` già dichiara `intervalSequence?: MetconIntervalSequenceSpec` su `MetconConfig`.
- `src/types/workout.ts:469–470` già dichiara `intervalSequence?: MetconIntervalSequenceSpec` e `intervalState?: MetconIntervalExecutionState` su `MetconResultLog`.
- `src/utils/backupService.ts` (`BACKUP_SCHEMA_VERSION = 2`) valida e serializza già questi campi senza perdita di informazione.
- **Conclusione verificata:** Nessun incremento a Schema V3 è richiesto per la fase R5 `[VERIFIED]`.

---

## 11. Roadmap delle Fasi Esecutive R5

La roadmap di implementazione si articola in quattro sottomoduli progressivi e verificabili:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                              ROADMAP ESECUTIVA R5                                      │
├────────────────────────────────────────────────────────────────────────────────────────┤
│                                                                                        │
│   [M.4.3.4-R5.1]  Modular Duration Policy & Removal of Global 9–15 Min Hardcap         │
│                   - Creazione src/utils/metconDurationPolicy.ts                        │
│                   - Sostituzione blocco 9-15 min in metconGenerator.ts e validation    │
│                   - Aggiornamento test suite sui controlli di durata                   │
│                   - Gate: TypeScript 0 errori, 1.145 test passati                      │
│                                                                                        │
│   [M.4.3.4-R5.2]  INTERVAL Sequence Composer & Pipeline Integration                    │
│                   - Creazione src/utils/metconIntervalComposer.ts                      │
│                   - Integrazione nello Stadio 5 di metconGenerator.ts                  │
│                   - Aggiornamento MetconEngineFormat con 'interval'                    │
│                   - Validazione tramite buildIntervalExecutionPlan                     │
│                   - Gate: test mirati su generazione e determinismo INTERVAL           │
│                                                                                        │
│   [M.4.3.4-R5.3]  Conditioning Profiles & Scoring Alignment (Power Sprint)             │
│                   - Associazione condizionata INTERVAL in metconProfiles.ts            │
│                   - Risoluzione diagnostica incompatibilità power_sprint               │
│                   - Verifica ordinamento pattern e generazione snapshot S1-R           │
│                   - Gate: zero violazioni strutturali per power_sprint                 │
│                                                                                        │
│   [M.4.3.4-R5.4]  Independent Acceptance Audit & Final Verification (READ-ONLY)        │
│                   - Verifica esaustiva Matrice di Accettazione (TC-CON..TC-REG)        │
│                   - Build Vite, PWA service worker check, determinismo PRNG            │
│                   - Round-trip persistenza Backup V2                                   │
│                                                                                        │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 12. Questioni Ancora Aperte (Open Decisions per l'Utente)

Le seguenti sei decisioni di prodotto e architettura restano classificate come `[OPEN]` e richiedono conferma esplicita dell'utente prima delle rispettive fasi esecutive:

### OD-R5-01: Pattern UI per la Selezione della Durata in `MetconGeneratorModal.tsx` `[OPEN]`
- **Problema:** Una volta rimosso il vincolo globale 9–15 minuti, l'interfaccia con chip rigidi `9'`, `10'`, `12'`, `14'`, `15'` diventa inadeguata (es. per INTERVAL brevi o sessioni aerobiche prolungate).
- **Alternative:**
  - *Opzione A:* Input numerico libero con validazione e limiti contestuali mostrati a video.
  - *Opzione B:* Chip dinamici specifici che cambiano in base al formato selezionato (es. per Interval: `6'`, `8'`, `12'`, `16'`, `20'`; per AMRAP: `8'`, `10'`, `12'`, `15'`, `20'`).
  - *Opzione C (Raccomandata):* Soluzione ibrida: chip dinamici consigliati per il protocollo attivo + pulsante per inserimento durata personalizzata.
- **Momento decisionale:** Prima della fase R5.1.

### OD-R5-02: Strategia di Selezione Automatica del Formato `[OPEN]`
- **Problema:** In modalità standalone senza indicazione esplicita del formato (`preferredType` non valorizzato), come deve comportarsi il generatore?
- **Alternative:**
  - *Opzione A:* Richiedere sempre la selezione esplicita del formato da parte dell'utente.
  - *Opzione B (Raccomandata):* Selezione guidata dal profilo di condizionamento: se il profilo è `power_sprint`, preferire `interval`; se `aerobic_endurance`, preferire `amrap`/`emom`; con fallback deterministico seed-based.
  - *Opzione C:* Selezione algoritmica multi-criterio basata su durata, inventario e varietà storica.
- **Momento decisionale:** Prima della fase R5.3.

### OD-R5-03: Strategia di Composizione delle Stazioni INTERVAL `[OPEN]`
- **Problema:** Come calcolare la proporzione tra lavoro e riposo per le stazioni generate?
- **Alternative:**
  - *Opzione A (Template-driven):* Utilizzo di preset classici come base (es. sprint 15/45, aerobico 40/20, densità 30/30) adattati al target temporale.
  - *Opzione B (Full Dynamic):* Calcolo continuo al secondo di workSec e restSec in base a una formula di ottimizzazione matematica.
  - *Opzione C (Raccomandata):* Ibrida: template strutturali di riferimento selezionati in base al profilo, con scalatura discreta dei round per centrare la durata target.
- **Momento decisionale:** Prima della fase R5.2.

### OD-R5-04: Criteri Aggiuntivi di Scoring per Stazioni `[OPEN]`
- **Problema:** È necessario introdurre un punteggio esplicito sull'alternanza dei pattern motori tra stazioni consecutive?
- **Raccomandazione dell'Architect:** No. L'alternanza è garantita dall'ordinamento deterministico a valle (`orderMovementsForExecution`). Non è necessario appesantire la Frontiera di Pareto con un sesto score.
- **Momento decisionale:** Prima della fase R5.3.

### OD-R5-05: Metadati di Riproducibilità nella Persistenza `[OPEN]`
- **Problema:** Persistere esplicitamente `seed`, `rulesVersion` e `catalogFingerprint` all'interno di `generationMetadata` in `MetconConfig`.
- **Raccomandazione dell'Architect:** Sì, il campo opzionale `generationMetadata?: MetconGenerationMetadata` è già presente in `MetconConfig` (`src/types/workout.ts:374`) ed è già supportato da Backup Schema V2.
- **Momento decisionale:** Durante la fase R5.2.

### OD-R5-06: Eventuale Aumento del Budget di Validazione `[OPEN]`
- **Problema:** Valutare se il budget di 64 tentativi necessiti di incremento.
- **Raccomandazione dell'Architect:** Mantenere 64 tentativi invariati. L'analisi tecnica ha dimostrato che la generazione deterministica e il pruning in-memory eliminano le combinazioni non conformi senza consumare tentativi di validazione pipeline.
- **Momento decisionale:** Confermato durante R5.2.

---

## 13. Sintesi della Matrice di Accettazione Tecnica

La matrice di accettazione esaustiva con tutti i 52 scenari di test dettagliati è formalizzata nel documento supplementare:
`docs/audit/R5-P2-metcon-acceptance-matrix.md`.

### Sintesi dei Gate di Accettazione per Area

| Area | Identificativo Test | Scenari Coperti | Livello di Test | Fase Responsabile |
|---|---|---|---|---|
| **A. Contratti INTERVAL** | `TC-CON-01` .. `TC-CON-06` | repeatMode (`full_sequence`, `per_station`), restMode, `per_station + between_rounds` rigettato, `includeFinalRest`, completionTrigger | Unit & Domain Contracts | R5.2 |
| **B. Policy Temporale** | `TC-DUR-01` .. `TC-DUR-08` | Rimozione hardcap 9-15 min, durate brevi ($< 9'$), durate lunghe ($> 15'$), rifiuto durate impossibili, esattezza temporale EMOM/INTERVAL | Integration & Validation | R5.1 |
| **C. Profili & Power Sprint** | `TC-PRF-01` .. `TC-PRF-05` | Risoluzione blocco `power_sprint`, coerenza fisiologica $W:R \le 1:3$, profili condizionati, profili non supportati | Generator Integration | R5.3 |
| **D. Composizione Stazioni** | `TC-CMP-01` .. `TC-CMP-06` | Costruzione 2..4 stazioni, calcolo round deterministico, alternanza pattern push/pull/legs/cardio, rispetto inventario | Interval Composer Unit | R5.2 |
| **E. Determinismo & Seed** | `TC-DET-01` .. `TC-DET-05` | Stesso seed produce sequenza identica al byte, indipendenza ordine varianti catalogo, variazione seed produce varianti distinte | Determinism Suite | R5.2 |
| **F. Fallback Controllati** | `TC-FLB-01` .. `TC-FLB-04` | Fallback L1 (riduzione a 2 stazioni), Fallback L2 (conditional), divieto varianti `not_eligible`, errore esplicito su inventario nullo | Generator Fallback Suite | R5.2 |
| **G. Scoring & Pareto** | `TC-SCR-01` .. `TC-SCR-04` | Frontiera di Pareto multi-obiettivo invariata, `totalScore: null` garantito, nessun bypass di vincoli hard tramite score | Composition Scorer Suite | R5.3 |
| **H. Persistenza & Backup V2** | `TC-PST-01` .. `TC-PST-05` | Round-trip serializzazione/deserializzazione `MetconConfig` e `MetconResultLog`, snapshot S1-R intatti, export/import Backup V2 | Storage & Backup Suite | R5.2 / R5.4 |
| **I. Non-Regressione** | `TC-REG-01` .. `TC-REG-10` | AMRAP continuo intatto, For Time intatto, EMOM Alternating/All Movements intatto, Tabata e Navy SEAL intatti, calcolo calorie, rest timer | Full Repository Regression | R5.1 .. R5.4 |

---

*Specifica tecnica formalizzata in conformità con i vincoli STRICT READ-ONLY. Nessun codice applicativo è stato modificato.*

# IRONTRACK — METCON-PRESCRIPTION-SCALING-0
## Audit del Modello di Prescrizione, Scaling e Contratti del METCON Engine

**Stato:** Audit architetturale e funzionale (STRICT READ-ONLY)  
**Dipendenza:** `METCON-NEXT-PRIORITY-0 — COMPLETED`  
**Priorità:** P0 — Progettazione del modello di prescrizione  
**Versione regole motore corrente (`METCON_GENERATOR_RULES_VERSION`):** `2.3.0`  

---

## 1. Executive Summary

L'audit del sottosistema METCON conferma quanto emerso in `METCON-NEXT-PRIORITY-0`: il motore dispone oggi di fondamenta solide su filtraggio deterministico, integrità temporale dei protocolli, composer `INTERVAL` (`metconIntervalComposer.ts`) e selezione multi-obiettivo Pareto 5D (`metconCompositionScorer.ts` / `metconCompositionSelector.ts`), ma **non possiede ancora un vero modello di prescrizione e scaling**.

### Evidenze principali verificate nel codice ed eseguite in runtime (read-only)

1. **`AMRAP` e `FOR TIME` ignorano durata/time cap, numero di stazioni, profilo e caratteristiche del movimento nella quantità per stazione:**
   - `scalePrescriptionForDuration()` (`src/utils/metconCandidateAdapter.ts:204-328`) fissa `AMRAP` a `ratio = 0.5 ± 0.20` (solo in base a `intensity`, completamente invariante a `durationMin`, `stationsCount`, `profileId`, `userLevel`) e fissa `FOR TIME` a `effectiveRatio = 0.5` costante per *qualsiasi* durata e *qualsiasi* intensità.
   - `assembleAndValidateCandidate()` (`src/utils/metconGenerator.ts:2704-2713`) assegna a `FOR TIME` `targetRounds` hardcoded (`3` / `4` / `5`) solo in base a `intensity`, ignorando `timeCapSec` (`durationMin`) e il numero/peso dei movimenti. Riproduzione verificata con `seed: 's42'`: un `FOR TIME` con `timeCapSec = 360s` (`6 min`) e `intensity = 'peak'` genera **5 round** ciascuno da **900m Corsa + 14 Box Jump + 40m Bear Hug Carry + 40m Rack Walk + 14 Thruster bilanciere** (4,5 km di corsa + 140 ripetizioni funzionali + 400m carry in 6 minuti).
2. **`EMOM all_movements` genera sovraccarichi cumulativi fisicamente implausibili su 4–6 movimenti:**
   - `scalePrescriptionForDuration()` divide `intervalSec / movementsCount` (`metconCandidateAdapter.ts:174-184`) e calcola indipendentemente `timeRatio = clamp((availableSec - 15) / 105, 0, 1)`. Da 4 movimenti in poi su intervallo da 60s (`availableSec <= 15s`), ogni movimento non temporizzato scivola a `range.min` *indipendentemente dagli altri*. Riproduzione verificata su `seed: 's42-emom'` (`all_movements`, `60s`, 6 movimenti): **25 Double Under + 40m Shuttle Run + 10 cal Row + 6 Burpee Box Jump Over + 10 KB Swing + 8 DB Push Press** da completare *tutti entro lo stesso minuto* per 12 minuti, accompagnati solo da una nota testuale informativa (`metconGenerator.ts:2308-2322`).
3. **`INTERVAL` ignora `intensity`, `profileId`, `userLevel` e `desiredDurationSec` nella scelta della dose per stazione:**
   - `selectDeterministicPrescriptionValue()` (`src/utils/metconIntervalComposer.ts:328-359`) estrae un valore uniforme tramite PRNG `rng()` su `[range.min, range.max]`, ignorando `intensity`, `profile` e divisibilità con `desiredDurationSec`. Riproduzione verificata (`seed: 's42-int'`, `rounds: 4`, `profileId: 'power_sprint'`): `controlled` e `peak` producono valori **identici al secondo** (`Air bike: 101s`, `SkiErg: 103s`). Inoltre, con `desiredDurationSec` impostato, estrazioni casuali non divisibili falliscono nel solver dei round (`unsupported_temporal_target`) senza consumare `globalValidationBudget`, esponendo il loop fino a `RUNTIME_MAX_TUPLES = 2400`.
4. **Carichi (`weightKg`) assenti ovunque e non derivabili dai dati correnti:**
   - `weightKg` è hardcoded `undefined` sia nel builder legacy (`metconGenerator.ts:424`), sia nell'adapter `INTERVAL` (`metconCandidateAdapter.ts:630`), sia nella validazione (`metconValidation.ts:854`). Il catalogo possiede `loadMode` (`required: 40`, `optional: 5`, `none: 28`), ma nessuna fascia di carico METCON; `suggestedStepKg` (73 varianti) e `variantWeights` (`ExerciseVariantStats`) appartengono esclusivamente al tracking forza/palestra e non vanno adattati con formule arbitrarie.
5. **Assenza di input di capacità atletica distinta da `userLevel`:**
   - `userLevel` (`beginner | intermediate | advanced`) è oggi documentato ed usato come gate di complessità tecnica. Confonderlo con capacità aerobica, soglia di lavoro o forza relativa introdurrebbe stime arbitrarie (es. volume crescente `beginner <= intermediate <= advanced`).

### Raccomandazione sintetica (Anticipazione Sezione 15)

- **Modello consigliato:** **Modello Parametrico Puro Pre-Tupla / Intra-Composer (`metconPrescriptionEngine.ts`)**, a 3 livelli ortogonali (`Target Operativo del Formato/Profilo/Intensità` → `Budget di Stazione / Allocazione Unità` → `Calibrazione Deterministica & Guardrail di Compatibilità`), eseguito *a monte* della validazione e dentro `composeIntervalSequence`, **senza** pipeline parallele, **senza** toccare il scoring Pareto 5D né `intervalEngine.ts`, e proteggendo rigorosamente `globalValidationBudget = 64` e `RUNTIME_MAX_TUPLES = 2400`.
- **Sottofasi ordinate proposte:** `M.PS-1` (Contratti & Decisioni Dominio/Profili) → `M.PS-2` (Motore Parametrico Unificato `EMOM` & `AMRAP`/`FOR TIME`) → `M.PS-3` (Calibrazione Deterministica `INTERVAL`) → `M.PS-4` (Guida Qualitativa Carico & Trasparenza UI/Diagnostica, mantenendo `weightKg` non inventato).

---

## 2. Commit e Baseline

| Voce | Valore verificato nel workspace | Note / Limiti di accesso |
|---|---|---|
| Repository / Branch | `mrmontymc/diariopalestra` / `main` | Dichiarato nel contesto operativo |
| Workspace fisico | `/app/applet` | Directory `.git` assente (`NO_GIT` verificato via `test -d .git`) |
| Commit SHA corrente | Non determinabile su disco | Assenza `.git` in `/app/applet`; nessuna inferenza effettuata |
| Versione regole generatore | `METCON_GENERATOR_RULES_VERSION = '2.3.0'` | Verificato in `src/utils/metconGenerator.ts:3991` (e allineato nei test) |
| Controllo TypeScript (`npx tsc --noEmit`) | **PASS (exit code 0)** | Eseguito in read-only durante l'audit |
| Test Vitest core prescrizione/profili/interval | **108 / 108 PASS** (5 file) | `metconProtocolTimingP0.test.ts` (15), `metconCandidateAdapter.test.ts` (23), `metconIntervalComposer.test.ts` (31), `metconTemporalPrescriptionG04.test.ts` (15), `metconProfiles.test.ts` (24) |
| Catalogo `INITIAL_EXERCISE_VARIANTS` | **101 varianti totali / 101 attive** | `eligible: 57`, `conditional: 16`, `not_eligible: 28` |

### Separazione metodologica applicata in questo report

- **Verificato nel codice:** comportamento direttamente osservato nei sorgenti letti e/o riprodotto tramite esecuzione read-only (`npx tsx -e` / `vitest`).
- **Ipotesi / Limite osservato:** comportamento o impatto dedotto per combinazioni non testate esaustivamente o dipendente da scelte di prodotto aperte.
- **Proposta:** contratti, regole parametriche e architettura suggeriti per approvazione prima di qualunque fase implementativa.

---

## 3. Stato Attuale dei Contratti

### 3.1 Contratti di richiesta e normalizzazione

| Contratto / Modulo | Campi rilevanti per la prescrizione | Comportamento attuale verificato |
|---|---|---|
| `MetconGenerationRequest` (`src/types/metconEngine.ts:24-40`) | `mode`, `userLevel?`, `profileId?`, `intensity?`, `preferredType?`, `durationMin?`, `functionalCount?`, `cardioCount?`, `allowZeroFunctionals?`, `allowCardioOnly?`, `intervalOptions?`, `emomMode?`, `emomIntervalSec?`, `bodyweightOnly?` | `userLevel` è di tipo `TechnicalComplexityLevel` (`'beginner' \| 'intermediate' \| 'advanced'`). Non esiste alcun campo per capacità atletica / aerobica / work capacity o massimali di forza. |
| `NormalizedMetconGenerationRequest` (`src/types/metconEngine.ts:42-55`, `src/utils/metconProfiles.ts:534-891`) | `userLevel` (default `'intermediate'`), `intensity` (`'controlled' \| 'challenging' \| 'peak' \| null`), `profileId` (`standalone` default `'aerobic_endurance'`; `executed`/`planned` default `null`), `profileSource` | `normalizeIntensity()` mappa alias legacy (`moderate -> controlled`, `high -> challenging`, `beast -> peak`) e mantiene `null` se omesso. **Manca** normalizzazione/target quantitativo di prescrizione derivato dalla tripla `(format, profileId, intensity)`. |
| `MetconConditioningProfile` / `ConditioningProfileRuleSet` (`src/types/metconEngine.ts:116-147`, `src/utils/metconProfiles.ts:224-359`) | `preferredFormats`, `avoidFormats`, `movementCategoryWeights`, `preferredPatterns`, `preferredCardioModes`, `maxTechnicalComplexity`, `allowHighJointImpact`, `cardioShare`, `requireSingleMovementPurity` | Regole puramente **qualitative e di selezione esercizi**. **Nessun** campo regola volume, round, finestre di lavoro/recupero, densità target, fascia di carico o frazione del range `[min, max]`. Inoltre `preferredFormats` usa `MetconEngineSupportedProfileFormat` (esclude `'interval'` e include `'rounds_cap' \| 'tabata'` che vengono poi filtrati da `metconGenerator.ts:283, 1363-1367`). |
| `MetconGenerationUiOptions` & `MetconGeneratePanel` (`src/utils/metconUiOptions.ts`, `src/components/metconWorkspace/MetconGeneratePanel.tsx:67-75`, `src/components/MetconGenerationOptionsPanel.tsx`) | `profileId`, `intensity`, `userLevel`, `typeFilter`, `durationFilter`, `functionalCountFilter`, `bodyweightOnlyFilter` | La UI espone `Obiettivo di condizionamento` (`profileId`), `Livello di sforzo` (`intensity`), `Esperienza` (`userLevel`), più formato (`Casuale`, `AMRAP`, `For Time`, `EMOM` — **non** espone `interval` nella griglia di generazione) e durata. Non espone alcuna scelta/controllo per carico o capacità atletica. |

### 3.2 Contratti catalogo, candidati, prescrizione ed esecuzione

| Contratto / Modulo | Campi rilevanti | Comportamento attuale verificato |
|---|---|---|
| `ExerciseVariant` & `MetconExerciseMetadata` (`src/types/workout.ts:154-260`) | `prescriptions?: MetconPrescriptionRange[]`, `laterality?`, `loadMode?`, `technicalComplexity`, `jointImpact`, `lumbarLoad`, `axialLoad`, `eligibility`, `eligibilityRestrictions?`, `allowedFormats?`, `suggestedStepKg?`, `defaultUnit?` | `prescriptions` contiene coppie `{ unit, min, max }` curate per stazione/giro; nessun campo contiene tempo stimato per ripetizione, velocità ergometro, tempo di transizione o fascia di carico METCON. `suggestedStepKg` è per progressione forza in palestra. |
| `MetconMovementItem` (`src/types/workout.ts:310-335`) | `variantId?`, `name`, `repsOrDist`, `prescriptionUnit?`, `repsNum?`, `caloriesKcal?`, `distanceMeters?`, `durationSec?`, `weightKg?`, `note?`, `semanticSnapshot?` | `weightKg` è sempre `undefined` in output del generatore (`metconGenerator.ts:424`, `metconCandidateAdapter.ts:630`). Nessun campo esprime una guida qualitativa di carico distinta da `weightKg` numerico. |
| `MetconAdaptedCandidate` / `IntervalComposerCandidate` (`src/utils/metconCandidateAdapter.ts:12-63`, `src/utils/metconIntervalComposer.ts:61-82`) | `prescriptions`, `laterality`, `technicalComplexity`, `defaultWeightKg?`, `baseMovement` | `adaptMetconCandidates()` calcola `scalePrescriptionForDuration(...)` **una sola volta per candidato prima della generazione delle tuple** in `prefilterBuildableCandidates()` (`metconGenerator.ts:1433-1465`). Di conseguenza, nella pipeline legacy una stessa variante non può variare prescrizione in base alle altre stazioni della tupla! |
| `MetconIntervalOptions` & `IntervalComposerInput` (`src/types/metconEngine.ts`, `src/utils/metconIntervalComposer.ts:84-122`) | `profile?`, `intensity?`, `options?: { repeatMode, restMode, rounds, desiredDurationSec, stationTimingMode, ... }` | `intensity` e `profile` vengono passati in input al composer (`metconGenerator.ts:3439`) ma **non sono mai letti** dentro `selectDeterministicPrescriptionValue()` (`metconIntervalComposer.ts:328-359`). |
| `ExerciseVariantStats` (`src/types/workout.ts:744-760`, `src/context/WorkoutContext.tsx`) | `lastUsedWeightKg`, `prKg`, `history...` | Stato persistente del tracking carichi forza/sessioni; **zero bridge** verso il generatore METCON (`MetconWorkspaceModal.tsx` passa `variantWeights` solo a `MetconEditorPanel` per riferimento manuale nell'editor, mai a `generateRandomMetcon`). |
| `toMetconResultLog` / `toMetconConfig` (`src/utils/metconGenerator.ts:4973-5114`) | Mappatura proposta → log/configurazione routine | Mantiene `timeCapSec`, `targetRounds`, `emomIntervalSec`, `emomMode`, `intervalSequence`, `movements` (incluso `weightKg` se valorizzato) e `generationMetadata`. |

### 3.3 Flusso attuale della prescrizione nella pipeline

```text
MetconGenerationRequest
  └─► normalizeMetconGenerationRequest()        [metconProfiles.ts:534]
        └─► filterMetconCandidates()            [metconHardFilter.ts]
              ├─► Legacy (AMRAP / FOR_TIME / EMOM)
              │     ├─► resolveExactEmomPlansForDuration()         [metconTiming.ts]
              │     ├─► prefilterBuildableCandidates()             [metconGenerator.ts:1433]
              │     │     └─► buildMovementFromCandidate() -> scalePrescriptionForDuration()
              │     │         (UNA volta per variante × piano EMOM o 1 volta per 'continuous')
              │     ├─► generateCandidateSpaceWithDiagnostics()    [metconSpaceGenerator.ts, cap 2400]
              │     ├─► validationWindow (top 40/80) + globalBudget=64
              │     │     └─► assembleAndValidateCandidate()       [metconGenerator.ts:2640]
              │     │           ├─► FOR TIME: targetRounds = 3|4|5 solo da intensity
              │     │           ├─► EMOM/Cont: temporalFeasibility + validateGeneratedMetcon()
              │     └─► scoreComposition() (5D Pareto, non legge intensity) -> selectScoredComposition()
              └─► INTERVAL
                    ├─► adaptMetconCandidatePools()                [metconCandidateAdapter.ts]
                    ├─► generateCandidateSpaceWithDiagnostics()    [cap 2400]
                    └─► Loop tuple -> composeIntervalSequence()    [metconIntervalComposer.ts]
                          ├─► selectDeterministicPrescriptionValue() [PRNG puro rng() su [min, max]]
                          ├─► solve rounds per desiredDurationSec [1..10000]
                          └─► validateCandidateWithGlobalBudget(64) -> scoreComposition() -> selectScoredComposition()
```

---

## 4. Distinzione tra Livello Tecnico, Intensità, Profilo e Capacità Atletica

Questa separazione è il prerequisito semantico dell'intero modello di prescrizione.

### 4.1 Tabella di responsabilità ortogonali

| Dimensione | Tipo attuale | Cosa **DEVE** controllare | Cosa **NON DEVE MAI** controllare |
|---|---|---|---|
| **Livello tecnico (`userLevel`)** | `'beginner' \| 'intermediate' \| 'advanced'` | 1. **Gate di ammissibilità tecnica** delle varianti (`technicalComplexity <= maxAllowed`, già esistente in `metconHardFilter.ts`).<br>2. **Guardrail conservativo anti-degradazione tecnica** su movimenti ad alta complessità (`advanced` o `technical_skill_required`, es. olimpici/ginnastica skill): evitare di spingere le serie singole nella fascia alta del range sotto alta fatica o blocchi lunghi/densi, per preservare la qualità esecutiva del gesto. | **Mai** la tolleranza al volume totale, **mai** il livello aerobico o la capacità lattacida, **mai** il carico assoluto (`kg`). **Vietata** qualsiasi regola monotona `beginner <= intermediate <= advanced` su reps/calorie/metri/round! Un utente `advanced` tecnicamente può eseguire un blocco `controlled` o a basse ripetizioni/alta densità tecnica, mentre un `beginner` può avere una buona base aerobica su movimenti semplici (ergometri, air squat). |
| **Capacità atletica / Work capacity** | **MANCANTE** (`missing` nel contratto corrente) | Quantità sostenibile di lavoro per unità di tempo, densità tollerabile in blocchi ciclici/misti, tolleranza al volume di lavoro per livello condizionale (`low / moderate / high` conditioning readiness, o storica validata). | **Mai** dedotta silenziosamente da `userLevel`, né da età/peso corporeo, né dai massimali forza in sala pesi. Fino all'eventuale introduzione di un campo dedicato esplicito (o storico METCON certificato), il motore deve operare su una **baseline conservativa neutra e dichiarata**, evitando di sovrastimare la capacità dell'utente. |
| **Intensità (`intensity`)** | `'controlled' \| 'challenging' \| 'peak' \| null` | **Stimolo operativo interno al formato/profilo**: gestione del margine di recupero, dimensione del set rispetto alla finestra, densità delle stazioni, pacing sostenibile vs spinta sub-massimale vs picco breve. Se `null`, applica una baseline neutra centrale (equivalente operativo a `'challenging'` o baseline intermedia esplicitamente documentata come default di intensità non specificata). | **Mai** sinonimo meccanico di "più ripetizioni possibili": nel formato `INTERVAL` o su profilo `power_sprint`, `peak` richiede sforzi brevi/esplosivi ad alta richiesta con recupero sufficiente, quindi una durata stazione *inferiore* o ripetizioni *compatte* con recupero più ampio rispetto a uno sforzo `controlled` lungo e continuo! |
| **Profilo (`profileId`)** | `ConditioningProfileId` (5 profili + `null` in contesto) | **Qualità dello stimolo di programmazione**: bilanciamento lavoro/margine, preferenza di fascia dentro `[min, max]` (sforzi prolungati sostenibili vs set compatti di forza resistente vs picchi brevi), struttura delle stazioni e unità preferite (`secondi` vs `calorie/metri` vs `ripetizioni`), numero target di stazioni/round coerente col formato. | **Mai** presentato come misura o garanzia fisiologica del sistema energetico dominante (es. "attiva il sistema alattacido al 100%" o stime lattato/VO2max). Le etichette rappresentano **intenzioni di programmazione** (`ConditioningProfileId`). |

### 4.2 Matrice Operativa: 5 Profili × 4 Formati (Intento di Programmazione e Leve di Prescrizione)

> Nota: `ConditioningProfileRuleSet` (`metconProfiles.ts`) oggi guida **solo** la selezione degli esercizi e l'ordine di preferenza dei formati (`preferredFormats` / `avoidFormats`), ma non contiene leve quantitative di prescrizione. La matrice seguente definisce le leve operative che il modello proposto dovrà associare a ciascuna coppia valida (e come gestire le combinazioni esplicitamente richieste dall'utente ma segnate non ideali/incompatibili dalla coerenza profilo-formato).

| Profilo (`profileId`) | `AMRAP` | `FOR TIME` | `EMOM` | `INTERVAL` |
|---|---|---|---|---|
| **`aerobic_endurance`** *(Capacità aerobica / ritmo sostenibile)* | Dosi **moderate-medio-basse per giro** (evitare set a cedimento muscolare locale), continuità tra stazioni, favorendo unità cicliche (`calorie`, `metri`, `secondi` su lavoro lungo) quando coerenti. | Round e volume per giro dimensionati per un ritmo **continuo e regolare**; sconsigliati set ad alta fatica locale; `timeCapSec` trattato come tetto ampio, non sprint. | Preferibile `alternating_station` con finestre `60s`/`90s` e lavoro fluido con buon margine residuo; in `all_movements` max poche stazioni semplici e dose leggera per preservare la continuità aerobica. | Stazioni di durata medio-lunga (nella fascia medio-alta di `[min, max]` temporizzato o distanze/cal sostenibili), recuperi brevi/contenuti se configurati (`restMode`), più round continui. |
| **`metabolic_threshold`** *(Densità metabolica / ritmo sostenuto)* | Dosi **centrali / medio-alte** per giro compatibili con il numero di stazioni per sostenere densità costante nella finestra. | Struttura densa (couplet/triplet o chipper multi-round equilibrato); round calibrati in base a intensità e dimensione della sequenza rispetto al cap. | Adatto a `alternating_station` (`45s`/`60s`/`90s`) o `all_movements` (con budget cumulativo controllato su 2–3 movimenti) ad alta regolarità di turno. | Lavoro medio-denso (fascia centrale `[0.45..0.75]` dei range) con recuperi strutturati proporzionati (se forniti in `intervalOptions`), evitando sia micro-sprint da 10s sia stazioni troppo lunghe/passive. |
| **`strength_endurance`** *(Resistenza alla forza locale)* | Set **compatti e ripetibili** su movimenti resistivi/carico (fascia bassa/media del range per evitare crolli di esecuzione e lunghi tempi morti), privilegiando rep target gestibili rispetto a corse/ergometri lunghi. | Pochi movimenti ma densi per round o round moderati con focus su ripetizioni di forza resistente; attenzione a movimenti tecnici sotto fatica (`technical_skill_required`). | Eccellente su `alternating_station` (`60s`/`90s`), ove ciascuna stazione consente set puliti con ampio margine prima del cambio; in `all_movements` fortemente restrittivo sul numero di stazioni. | Lavoro a stazione controllato (fascia medio-bassa se `peak` per qualità tecnica, medio-alta per densità locale se `controlled`), con eventuale supporto a `per_station` o recuperi tra stazioni. |
| **`power_sprint`** *(Sforzi brevi esplosivi con margine di recupero)* | *Profilo già marcato incompatibile/non coerente in `metconTiming.ts`*: se forzato dall'utente, applicare **dosi brevi e compatte** (fascia bassa del range) per contenere il decadimento qualitativo, senza mai fingere recuperi alattacidi completi. | *Marcato incoerente da `evaluateProtocolProfileCoherence()`* (continuo): se forzato, privilegiare round compatti e dosi basse per stazione invece di accumuli ad alto volume. | Preferenza su `alternating_station` con finestre di lavoro **brevi** (`20-30s` o poche rep esplosive in intervalli da `60s-90s`) così da garantire ampio margine residuo nello slot, soprattutto con `peak` che **riduce** la durata di lavoro per alzare l'output istantaneo! | Formato d'elezione insieme a `EMOM`: lavoro **breve nella fascia bassa-medio-bassa** (`[0.10..0.40]` del range `secondi`/rep esplosive) su `controlled -> challenging -> peak`, lasciando che la struttura `restMode` regga il recupero effettivo quando configurata. |
| **`low_impact_aerobic`** *(Aerobico a basso impatto articolare)* | Dosi **costanti e controllate** (fascia medio-bassa / centrale), zero picchi bruschi di densità su articolazioni o lombare. | Round sostenibili e dosi regolari su movimenti `low` impact; evitare volumi per giro che trasformino la seduta in grind ad alta tensione. | Finestre ampie (`60s`/`90s`/`120s`) con lavoro moderato e buon margine di recupero; privilegiare `alternating_station`. | Lavoro fluido e sostenibile (fascia medio-alta del range a sforzo `controlled`, moderata a `challenging`), senza picchi esplosivi. |

> **Nota su `userLevel` e Capacità:** Finché non esisterà un campo separato `workCapacity` / `conditioningLevel`, la selezione di fascia all'interno della matrice sopra si appoggia a una **baseline conservativa neutra**, mentre `userLevel` interviene *esclusivamente* per frenare la dose massima per serie sui movimenti tecnicamente complessi (es. limitando il tetto di fascia su `technicalComplexity === 'advanced'` o `heavy_barbell_cycling` in `FOR TIME` / `AMRAP` lunghi).

---

## 5. Analisi per Formato (`AMRAP`, `FOR TIME`, `EMOM`, `INTERVAL`)

### 5.1 `AMRAP` — As Many Rounds As Possible

#### Stato attuale verificato
- Prescrizione calcolata in `scalePrescriptionForDuration()` (`src/utils/metconCandidateAdapter.ts:309-314`):
  - `ratio = clamp(0.5 + intensityOffset, 0, 1)`, con `controlled: -0.20` (`0.30`), `challenging`/`null`: `0` (`0.50`), `peak: +0.20` (`0.70`).
  - Completamente cieco a `durationMin` (`6'` vs `24'` hanno identiche ripetizioni al centesimo, verificato nel run live con `seed: 's42'`), a `stationsCount` (`2` movimenti vs `6` movimenti), a `profileId` e alla complessità/categoria del singolo movimento.
- Inoltre, essendo precalcolata in `prefilterBuildableCandidates()` (`metconGenerator.ts:1441-1465`) sulla chiave `'continuous'`, ogni esercizio ha la medesima prescrizione in qualsiasi composizione venga inserito.
- `temporalFeasibility` è correttamente impostata a `'not_evaluable'` (`isCertifiedFeasible: false`), poiché il ritmo dell'utente durante un AMRAP non è noto.

#### Analisi critica e regole di dominio corrette
1. **Distinzione contrattuale fondamentale:**
   - **Quantità per stazione/giro:** ciò che il generatore prescrive (`12 Trazioni`, `15 Push Press`, `16 Calorie`).
   - **Giri completati (`targetRounds` assente in AMRAP; risultato a runtime `roundsCompleted` + `partialReps`):** sconosciuti a priori.
   - **Volume teorico:** non calcolabile senza conoscere quanti giri l'utente completerà nella finestra `durationMin`.
   - **Score eseguito:** esclusivamente ciò che l'utente registra dopo l'esecuzione.
2. **Perché un AMRAP più lungo (`25'`) NON implica aumentare le ripetizioni per giro:**
   - In un AMRAP lungo (`20–30 min`), alzare le ripetizioni per giro spinge l'atleta al cedimento muscolare locale nei primi giri e trasforma la seduta in pause lunghe. Al contrario, un AMRAP breve (`6–8 min`) con pochi movimenti può sostenere set leggermente più spinti o ad alta continuità, mentre un AMRAP lungo (`20–30 min`) o con **molte stazioni (`5–6`)** beneficia di **dosi per stazione leggermente più compatte/sostenibili** per preservare il ritmo ciclico del giro.
3. **Effetto di `stationsCount` (`N`):**
   - Con `N = 2` (couplet) l'utente ritorna su ciascun movimento molto frequentemente; con `N = 5` o `6` ogni singolo giro dura molto di più prima di completare il round. Il budget di dose della singola stazione dovrebbe includere un fattore correttivo moderato legato a `N` (in base alla combinazione effettiva di movimenti della tupla o del profilo, mantenendo sempre i valori strettamente dentro `[range.min, range.max]` del catalogo!).
4. **Effetto di `intensity` in AMRAP:**
   - Non è "più ripetizioni = più intenso": con `controlled` l'obiettivo è lasciare margine per non andare in crisi locale (set contenuti e regolari, specie su movimenti resistenti o tecnici), con `challenging` si lavora al centro del target di profilo, con `peak` (su movimenti ciclici/semplici) si tollera densità più alta per giro compatibilmente col profilo, mentre su movimenti ad alto impatto tecnico/barbell si frena lo stesso la dimensione del set per evitare crollo di velocità.
5. **Invariante test esistente da tenere in conto (`metconProtocolTimingP0.test.ts:48-92, 95-128`):**
   - I test P0 M.4.3.3.3 verificano oggi che `AMRAP` a `9'` vs `15'` mantenga invariata la prescrizione *per evitare l'errore opposto* (ovvero far crescere linearmente le ripetizioni al crescere della finestra fino a renderle impossibili). Il nuovo modello **non** deve reintrodurre crescita lineare con `durationMin`, ma applicare una modulazione *ragionata e non lineare* (es. riduzione morbida di densità per giro sulle finestre lunghe `>= 18–20 min` per sostenibilità, con eventuale aggiornamento controllato di quel test P0 nella sottofase approvata).

---

### 5.2 `FOR TIME`

#### Stato attuale verificato
- Prescrizione per movimento (`metconCandidateAdapter.ts:309-313`): `effectiveRatio = 0.5` costante per **qualsiasi** `durationMin` e **qualsiasi** `intensity`.
- Numero di round (`metconGenerator.ts:2704-2713`): `targetRounds = intensity === 'controlled' ? 3 : intensity === 'peak' ? 5 : 4`.
- Il `timeCapSec` (`durationMin * 60`) è trattato solo come metadata informativo nelle istruzioni e come campo salvato; **non** vincola né `targetRounds` né il volume complessivo.
- Riproduzione live verificata (`seed: 's42'`):
  - `FOR TIME 6' peak`: `timeCapSec: 360`, `targetRounds: 5`, con `900m Corsa + 14 Box Jump + 40m Bear Hug Carry + 40m Rack Walk + 14 Thruster` × 5 round (= 4.500m + 140 rep + 400m carry in 6 minuti!).
  - `FOR TIME 30' controlled`: `timeCapSec: 1800`, `targetRounds: 3`, con `18 cal + 23 Air Squat + 14 Box Jump + 40m Bear Hug Carry + 10 Trazioni` × 3 round.

#### Analisi critica e regole di dominio corrette
1. **`timeCapSec` è un limite massimo (`cap`), NON la durata target:**
   - Un `FOR TIME` con `timeCapSec = 1800s` (`30'`) **non** deve prescrivere `5×` il volume di un `FOR TIME` con `timeCapSec = 360s` (`6'`). Un utente può completare un lavoro in `16'` sotto un cap di `30'`.
   - Tuttavia, il `timeCapSec` stabilisce un **tetto superiore di plausibilità**: generare 5 round di corsa da 900m + 4 stazioni funzionali sotto un cap di `6'` viola la plausibilità pratica di qualsiasi essere umano e rende il `timeCapSec` privo di significato operativo.
2. **Separazione rigorosa tra i 5 stati temporali in `FOR TIME`:**
   - **Prescrizione:** `targetRounds` + quantità per stazione (dichiara *cosa* va eseguito).
   - **Stima di durata:** oggi **`null` / non calcolabile deterministicamente**, perché nel catalogo mancano velocità di esecuzione per ripetizione/metro/caloria e tempi di transizione.
   - **Banda di incertezza / Plausibilità grossolana (solo tramite bound fisicamente certi o assenza dichiarata):** se *anche solo le stazioni già espresse in `secondi`*, sommate sui `targetRounds` senza contare nemmeno transizioni né le altre stazioni a rep/cal, superano `timeCapSec`, allora si tratta di **`incompatibilità matematica certa`**! Per stazioni a rep/metri/calorie, senza inventare tempi per rep (`1.8s/rep`), si può solo:
     - evitare combinazioni macroscopicamente assurde tramite **budget di volume complessivo adattivo** (`targetRounds × stationsCount × fascia_dose` regolati sulla fascia del cap: es. cap breve `<= 8'` limita i round possibili a `2–3` e seleziona quantità nella fascia compatta/media o poche stazioni, anziché forzare sempre 5 round a prescindere dal cap!);
     - dichiarare esplicitamente `temporalFeasibility = 'not_evaluable'` quando i movimenti non sono tutti temporizzati, senza mai mostrare finte stime di completamento (preservando l'invariante P0 di `metconProtocolTimingP0.test.ts:154-160`).
3. **Eliminare la rigidità `controlled=3 / challenging=4 / peak=5` disaccoppiata dal resto:**
   - I `targetRounds` in `FOR TIME` devono derivare dalla combinazione di `(timeCapSec, stationsCount, profileId, intensity, fascia di volume dei movimenti)`: es. sotto un cap breve (`6-8'`) e con 5 stazioni di cui una corsa da 900m, `5` round è assurdo anche con `intensity='peak'`; viceversa, in un couplet breve e leggero sotto `15'`, `4-5` round compatti possono essere perfettamente coerenti.

---

### 5.3 `EMOM` — Every Minute On the Minute

#### Stato attuale verificato
- `resolveExactEmomPlansForDuration()` (`src/utils/metconTiming.ts:211-319`):
  - Se `emomMode` non è specificato, prova prima `['alternating_station', 'all_movements']`.
  - `alternating_station` richiede `requestedDurationSec % (movementsCount * intervalSec) === 0`, provando `[60, 45, 90, 30, 120]`.
  - `all_movements` richiede `requestedDurationSec % intervalSec === 0`, provando `[60, 90, 45, 120, 30]`.
- `scalePrescriptionForDuration()` (`src/utils/metconCandidateAdapter.ts:148-300`):
  - Calcola `availableSec = emomMode === 'all_movements' ? intervalSec / movementsCount : intervalSec`.
  - Calcola `timeRatio = clamp((availableSec - 15) / (120 - 15), 0, 1)` e `ratio = clamp(timeRatio + intensityOffset, 0, 1)`.
  - Per `unit === 'secondi'`: applica il tetto `min(range.max, floor(availableSec))` (restituisce `null` se `range.min > availableSec`).
  - Per `ripetizioni | calorie | metri`: applica `ratio` su `[range.min, range.max]` **per ciascun movimento singolarmente**.
- `evaluateEmomTemporalFeasibility()` (`src/utils/metconTiming.ts:788-1102`):
  - Valuta rigorosamente le 4 grandezze temporali (`availableSlotSec`, `occupiedWorkSec`, `residualRestSec`, `status`) **solo** quando tutte le stazioni sono espresse in `'secondi'`. Altrimenti imposta `status = 'not_evaluable'`, `occupiedWorkSec = null`, `residualRestSec = null`.
- `metconGenerator.ts:2308-2322`: emette solo una nota informativa su `emomMode === 'all_movements' && allMovements.length === 6`, senza ridurre i movimenti né scalare cumulativamente le dosi.

#### Analisi critica dettagliata (`2..6` movimenti × `30 / 45 / 60 / 90 / 120s`)

| Modalità EMOM | `intervalSec` | Movimenti (`N`) | `availableSec` per stazione | Comportamento attuale | Difetto verificato / Analisi di dominio |
|---|---|---|---|---|---|
| **`alternating_station`** | `30s` | `2..6` | `30s` | `timeRatio = (30-15)/105 = 0.143`; con `controlled` -> `ratio = 0`; con `peak` -> `0.343`. Per `secondi`, cap `<= 30s`. | Per stazioni a `ripetizioni`/`calorie`, `range.min` potrebbe già riempire quasi tutti i `30s` senza margine residuo di transizione; in `alternating_station` almeno c'è 1 solo esercizio per slot. |
| **`alternating_station`** | `45s` / `60s` / `90s` / `120s` | `2..6` | `45s` / `60s` / `90s` / `120s` | `timeRatio`: `0.286` (`45s`), `0.429` (`60s`), `0.714` (`90s`), `1.000` (`120s`). | Su `60s`, con `peak`, `ratio = 0.629` porta stazioni non temporizzate vicino ai 2/3 superiori del range di catalogo, lasciando potenzialmente poco recupero per profili come `power_sprint`. Viceversa su `120s` con `peak`, `ratio = 1.0` porta **al massimo assoluto (`range.max`)** ogni singolo movimento (es. `120s` su `120s` se `secondi` = 0s di recupero residuo!). |
| **`all_movements`** | `30s` | `2..6` | `15s` (`N=2`) → `5s` (`N=6`) | `timeRatio = 0` per tutti gli `N >= 2`. Con `challenging` (`offset=0`) o `controlled`: **tutti** i movimenti prendono `range.min`! | **Implausibile già con `N=2` non temporizzato** (due movimenti a `range.min` + cambio stazione in 30s totali!). Con `secondi` in `all_movements` a 30s, praticamente nessuna variante in catalogo ha `min <= 15s` (il minimo in catalogo per `'secondi'` è `20s`, verificato!). |
| **`all_movements`** | `45s` / `60s` | `2` | `22.5s` / `30s` | `timeRatio = 0.071` (`45s`) o `0.143` (`60s`). | Con 2 movimenti semplici e dosi molto contenute in `60s` può funzionare (es. couplet compatto), ma con `range.min` fino a 12-15 rep o 10-15 cal su ciascuno, l'uso indipendente dei range rischia comunque di saturare i `60s` senza margine. |
| **`all_movements`** | `45s` / `60s` | `4..6` | `7.5s..15s` (`45s/60s`) | `timeRatio = 0`: **ogni** stazione prende `range.min` senza alcuna riduzione né blocco! | **Difetto critico confermato:** la densità cumulativa reale esplode linearmente con `N`, perché `N` esercizi ciascuno al proprio `range.min` (pensato per una stazione singola, non per 1/5 o 1/6 di minuto!) si sommano nella stessa finestra da `45s` o `60s` insieme a `N-1` transizioni. |
| **`all_movements`** | `90s` / `120s` | `3..6` | `15s..40s` | Con `N=5,6` su `90s` (`availableSec=18s/15s`), `timeRatio ~ 0..0.029`, ma ancora `N` volte `range.min` nella stessa finestra. | Più gestibile su `N=2..3` a `90s/120s`, ma rimane indispensabile distinguere `secondi` (somma aritmetica esatta <= `intervalSec` minus margine configurato) da non-temporizzati (tetto massimo di stazioni in `all_movements` o regole di compatibilità esplicite). |

#### Regole distinte tra unità `secondi` e unità non temporizzate (`ripetizioni` / `calorie` / `metri`)
- **Quando tutti i movimenti sono in `'secondi'`:** la fattibilità è **aritmeticamente esatta** (`sum(station_i.durationSec) <= intervalSec`), con possibilità per profilo/intensità di imporre un **margine minimo di recupero residuo nella finestra** (es. in `power_sprint` o `controlled` un `residualRestSec === 0` non è coerente col target anche se `validateEmomTiming` lo permette come limite estremo; occorre separare *validità tecnica dell'EMOM* da *target operativo di recupero residuo per profilo/intensità*).
- **Quando i movimenti sono in `'ripetizioni' | 'calorie' | 'metri'`:** poiché non esistono tempi per ripetizione/caloria nel catalogo, **non si possono inventare** stime di secondi/rep. Le uniche leve solide e oneste sono:
  1. **Disciplina strutturale su `all_movements`:** limitare `all_movements` a un numero massimo di stazioni coerente con `intervalSec` (es. in `60s` max 2 stazioni, eventualmente 3 solo in finestre >= `90s-120s` o se temporizzate entro il budget) e **non** applicare mai la stessa soglia indipendente `range.min` per 4–6 esercizi nello stesso minuto! (Oppure segnalare chiaramente la non certificabilità / ridurre `N` o spostare il piano su `alternating_station` quando l'utente non forza esplicitamente `all_movements` con `N` alto).
  2. **Riduzione proporzionale di stazione (`effectiveStationShare`)** per non-temporizzati in `all_movements` rispetto a `alternating_station`: anche con `N=2` in `60s`, la dose target di ciascuna stazione non può essere uguale a quella di un intero minuto singolo.

---

### 5.4 `INTERVAL`

#### Stato attuale verificato
- File dedicati: `src/utils/metconIntervalComposer.ts` (1367 righe) + `src/utils/intervalEngine.ts` (esecuzione pura).
- `composeIntervalSequence()` riceve `input.intensity` e `input.profile` (`lines 100-101`), ma `selectDeterministicPrescriptionValue()` (`lines 328-359`):
  1. Per unit `'ripetizioni'`: se `requiresEvenRepCount(...)` sceglie con `rng()` uniforme un elemento di `getEvenIntegersInRange(min, max)`; altrimenti `Math.floor(rng() * (max - min + 1)) + min`.
  2. Per `'secondi' | 'calorie' | 'metri'`: `Math.round(min + rng() * (max - min))` (quindi numeri arbitrari non arrotondati, es. `101s`, `103s`).
  3. **Ignora completamente** `intensity`, `profile`, `userLevel` e `desiredDurationSec`!
- Solver della durata totale (`lines 1200-1279`):
  - Cerca un intero `rounds` in `[1..10000]` tale che `prescribedDurationSec === desiredDurationSec` (con `durationEvaluability === 'evaluable'`).
  - Se la somma casuale estratta dal PRNG per `workSec` + `rest` non divide esattamente `desiredDurationSec` (es. 2 stazioni estratte `[37s, 53s]` con recupero `20s` = `110s` per giro su `desiredDurationSec = 600s`), fallisce con `unsupported_temporal_target` e forza `metconGenerator.ts` a ciclare sulla tupla successiva, **senza decrementare `globalValidationBudget`** (`metconGenerator.ts:3445-3470`), rischiando di scansionare fino a tutte le `2400` tuple!
- Inoltre, `metconHardFilter.ts:946` esclude erroneamente `policy.format === 'interval'` per tutte le varianti con restrizione `'specific_formats_only'` (anche quelle che hanno `'interval'` in `allowedFormats`, contraddicendo `metconIntervalComposer.ts:294-302`).

#### Regole di dominio corrette (senza inventare rapporti lavoro:recupero universali)
1. **`INTERVAL` deve preservare intatto `intervalEngine.ts`:** `intervalEngine.ts` esegue qualunque `MetconIntervalSequenceSpec` valida; il problema è interamente a monte nella *scelta delle dosi* dentro `metconIntervalComposer.ts` (e nell'adattatore/prescrittore condiviso).
2. **Stazioni temporizzate (`completionTrigger === 'duration'`, `secondi`):**
   - La durata di lavoro `workSec` della stazione deve essere guidata da `(profileId, intensity)` dentro `[range.min, range.max]` su una **griglia discreta pulita** (es. step da `5s` o `10s`, salvo range stretti dove l'unica opzione è `min..max`), invece di `101s` / `103s` da PRNG uniforme!
   - Quando `desiredDurationSec` è specificato senza `rounds` esplicito, la calibrazione dei `workSec` delle stazioni **deve co-progettare** i valori (insieme ai recuperi richiesti da `restMode`) in modo che esistano `rounds` interi compatibili con `desiredDurationSec`, eliminando il fallimento fortuito `unsupported_temporal_target` causato dall'estrazione cieca PRNG.
3. **Stazioni a completamento (`completionTrigger === 'prescription'`, `ripetizioni` / `calorie` / `metri`):**
   - La dose va calibrata con la stessa logica `(profileId, intensity, stationsCount, technicalGuardrail)` dentro `[range.min, range.max]` (rispettando la parità pari di `laterality`).
   - **Divieto assoluto:** non convertire mai `ripetizioni` in `secondi` per forzare `durationEvaluability = 'evaluable'`. Se ci sono stazioni `prescription`, la sequenza resta onestamente `partially_evaluable` o `not_evaluable` (`intervalEngine.ts` avanza su completamento manuale della stazione).
4. **Nessun rapporto lavoro:recupero (`W:R`) universale inventato:**
   - In `INTERVAL`, `restMode` è già configurato esplicitamente da `options` (`none | between_rounds | after_each_station | after_sequence`) senza inventare recuperi nascosti (`DD-R5.2-01`). Quando l'utente non specifica un recupero fisso (o richiede una generazione guidata futura con default di profilo), ogni eventuale suggerimento di `restSec` dovrà essere **esplicito e visibile** nello `IntervalSequenceSpec` (come già previsto dal contratto), mai implicito o spacciato per legge fisiologica universale.

---

## 6. Analisi del Modello di Carico (`loadMode`, `weightKg`)

### 6.1 Stato reale verificato nel repository

| Elemento | Evidenza verificata in `/app/applet` | Impatto per la prescrizione |
|---|---|---|
| **Catalogo `INITIAL_EXERCISE_VARIANTS`** (101 totali) | `loadMode === 'required'`: **40** varianti (es. `front_squat`, `kb_swing`, `thruster_bilanciere`, `push_press_manubri`, `farmer_walk`).<br>`loadMode === 'optional'`: **5** varianti.<br>`loadMode === 'none'`: **28** varianti.<br>`loadMode` non valorizzato: **28** varianti (coincide esattamente con le 28 `not_eligible`). | Il catalogo sa **se** un movimento richiede carico, ma **non** contiene alcun range di carico METCON (es. né kg leggeri/medi/pesanti di riferimento né distinzione manubrio singolo vs bilanciere vs KB). |
| **`ExerciseVariant.suggestedStepKg`** (73 varianti) | Campo di progressione per l'allenamento di forza (es. `+2.5 kg` bilanciere, `+2 kg` manubri), usato in `ProgressionModal`, `ActiveWorkoutView`, `weightTrackingPresentation`. | Rappresenta uno **step di incremento**, non un carico iniziale né una percentuale di lavoro metabolico. |
| **`variantWeights: Record<string, ExerciseVariantStats>`** (`WorkoutContext.tsx:378`, `src/types/workout.ts:744`) | Memorizza `lastUsedWeightKg` e PR derivati dalle sedute salvate (prevalentemente serie di forza in `ActiveWorkoutView`). Non è nemmeno passato a `generateRandomMetcon` in `MetconWorkspaceModal.tsx:489`. | Un `lastUsedWeightKg` fatto per `3×5` Front Squat di forza pesante **non** è applicabile a un METCON metabolico da `15` ripetizioni × `4` giri! Usarlo automaticamente sarebbe pericoloso e semanticamente scorretto. |
| **`MetconMovementItem.weightKg`** | Hardcoded `undefined` in `metconGenerator.ts:424` e `metconCandidateAdapter.ts:630`. Escluso persino dalla chiave di validazione (`metconValidation.ts:854`). | Oggi il motore non genera alcun carico numerico e non esiste un campo di guida qualitativa del carico separato da `weightKg`. |

### 6.2 Valutazione comparativa delle 4 opzioni richieste

| Opzione | Fattibilità oggi (con i dati reali) | Pro | Contro / Rischi | Verdetto |
|---|---|---|---|---|
| **1. Guida qualitativa** *(es. "leggero fluido", "moderato sostenibile", "impegnativo tecnico" / `loadIntent`)* | **Immediata e sicura** (derivabile da `loadMode`, `profileId`, `intensity`, `technicalComplexity`, `format`). | Nessun numero inventato; rispetta sicurezza e integrità; chiarisce all'utente *come* scegliere il peso in palestra; compatibile al 100% con i dati attuali. | Non precompila un valore numerico automatico in kg per chi vorrebbe un numero pronto. | **DA ADOTTARE SUBITO come livello base** (separato da `weightKg`, es. campo metadato/nota guida strutturata, mai scritto dentro `weightKg`). |
| **2. Carico modificabile dall'utente** *(mantenendo `weightKg?: number` editabile nel workspace / pre-start)* | **Già parzialmente presente nell'editor METCON** (`MetconEditorPanel` riceve `variantWeights`, l'utente può editare `weightKg` manualmente sul movimento). | Totale sovranità all'utente; zero rischi di sovrastima; preserva il principio "il generatore propone, l'utente decide". | Richiede che la UI sia chiara sul fatto che il generatore non impone kg automatici; in `MetconGeneratePanel` (solo anteprima prima dell'editor) `weightKg` non è ancora regolabile inline. | **DA PRESERVARE E RAFFORZARE** mantenendo `weightKg` sempre distinto e modificabile dall'utente prima/durante la configurazione. |
| **3. Fascia nominale da catalogo** *(es. `nominalLoadBandKg` per beginner/intermediate o leggere/medie)* | **NON disponibile oggi** (richiederebbe estensione manuale/curata di almeno 40 varianti `loadMode='required'` + `5` `'optional'`). | Offrirebbe benchmark pratici standardizzati (es. stile Rx/Scaled per KB/Wall Ball/Manubri) per movimenti con attrezzi standardizzati. | Rischio forte di arbitrarietà per bilanciere/esercizi molto dipendenti da forza individuale e corporatura; richiede decisione di prodotto + curation dedicata del catalogo. | **POSTICIPATA / OPZIONALE SOLO CON DECISIONE DI PRODOTTO ESPLICITA** (non inventare mai %1RM né fasce non curate). |
| **4. Suggerimento da storico affidabile** *(derivato da precedenti `MetconResultLog` o da stime validate)* | **NON fattibile in sicurezza oggi**: `variantWeights` aggrega sessioni di forza senza semantica METCON e manca una storia strutturata di `weightKg` eseguiti *in METCON* per variante + intensità/reps. | Nel lungo periodo sarebbe il segnale più personalizzato (usare ciò che l'utente ha effettivamente sollevato *in un METCON comparabile*). | Rischio elevatissimo di confondere carico di forza massimale (`5RM`) con carico METCON (`15-20 rep/round`) o di usare dati legacy sporchi (`C.8.2-D`). | **ESCLUSA ORA**; subordinata in futuro alla risoluzione della dipendenza storica (`C.8.2-D`) e alla disponibilità di log METCON omogenei con `weightKg` + esito reale. |

### 6.3 Raccomandazione chiara sul modello di carico
- **Non auto-popolare `MetconMovementItem.weightKg` oggi.** Lasciare `weightKg: undefined` in output del generatore finché non esista un dato affidabile esplicito (scelta dell'utente o fascia nominale approvata o storico METCON certificato).
- **Introdurre una guida qualitativa di carico esplicita (`loadGuidance` / `loadIntent`)** *soltanto* per i movimenti con `loadMode === 'required' | 'optional'`, derivata deterministicamente da `(profileId, intensity, loadMode, technicalComplexity, format)`:
  - Esempio: in `aerobic_endurance` o `AMRAP` lungo → carico *leggero/fluido per continuità*; in `strength_endurance` → carico *moderato-impegnativo ma sempre controllabile tecnicamente*; in `power_sprint` + `heavy_barbell_cycling` → carico *compatto da eseguire con massima velocità/qualità tecnica senza cedimento*.
- Non introdurre **mai** stime di `%1RM`, `e1RM` o conversioni dai pesi delle sedute di forza in palestra.

---

## 7. Analisi delle Unità di Prescrizione (`ripetizioni`, `secondi`, `calorie`, `metri`)

### 7.1 Inventario reale verificato nel catalogo (`INITIAL_EXERCISE_VARIANTS`)

| Unità (`MetconPrescriptionUnit`) | Varianti `eligible`/`conditional` che la supportano | Caratteristiche e ruolo nel motore |
|---|---|---|
| **`ripetizioni`** | **60** varianti | Unità dominante dei movimenti funzionali. Richiede `laterality` esplicita e **parità pari (`value >= 2 && value % 2 === 0`)** per `unilateral` e `alternating` (`metconCatalog.ts:198-258`). |
| **`secondi`** | **15** varianti *(solo 1 funzionale puro `plank_isometrico`, 2 miste rep/sec `jump_rope_du` e `shuttle_run_metcon`, 4 carry, 8 cardio/locomozione)* | Unica unità che rende un movimento **temporalmente valutabile con certezza matematica** (`EMOM`, `INTERVAL`). Tutte e 15 hanno `min >= 20s` (o `30s`/`45s` su ergometri/corsa). |
| **`metri`** | **14** varianti (corsa, shuttle run, carry, affondi in camminata, ergometri lineari) | Unità spaziale/distanza. Non temporalmente evaluabile in modo certo senza velocità nota. |
| **`calorie`** | **7** varianti (ergometri e tapis roulant) | Unità metabolica/macchina. Non convertibile deterministicamente in `secondi` né in `metri`. |

- **Varianti multi-unità `ripetizioni` + `secondi`:** soltanto **2** (`shuttle_run_metcon` e `jump_rope_du`).
- **Implicazione critica verificata su `selectScoredComposition()`:** in `src/utils/metconCompositionSelector.ts`, il **Livello 2 di ordinamento cross-partizione** è `temporalEvaluability` (`evaluable > partially_evaluable > not_applicable > not_evaluable`). Di conseguenza, scegliere `'secondi'` invece di `'metri'`/`'calorie'`/`'ripetizioni'` su un movimento in `EMOM` o `INTERVAL` **non cambia solo il testo**, ma **cambia la valutabilità temporale e può promuovere l'intera tupla sopra altre composizioni**!

### 7.2 Regole per la scelta e lo scaling delle unità

1. **Mai convertire unità in modo implicito** (es. mai trasformare `15 ripetizioni -> 30 secondi` o `15 calorie -> 45 secondi`). Si possono selezionare esclusivamente le unità esplicitamente presenti in `variant.metconMetadata.prescriptions`.
2. **Regole per formato e contesto:**
   - **`INTERVAL`:** quando `stationTimingMode === 'timed_only'` o `'timed_if_available'` (o quando `desiredDurationSec` richiede una sequenza deterministica), dare priorità a `'secondi'` se disponibile in `prescriptions`; in stazioni `prescription_only`, mantenere la preferenza di profilo/movimento (`calorie`/`metri` per cardio secondo `cardioPolicy`, `ripetizioni` per funzionali).
   - **`EMOM`:** in `power_sprint` su cardio/ballistic/core/carry o su `core_stability`/`carry` in generale, `'secondi'` resta prioritaria (coerente con i test `metconTemporalPrescriptionG04.test.ts`). Inoltre, su `all_movements`, solo se *tutti* i movimenti scelgono `'secondi'` è possibile certificare l'occupazione esatta dentro `intervalSec` (`sum <= intervalSec`); per non-temporizzati vale il budget di carico stazioni.
   - **`AMRAP` e `FOR TIME`:** rispettare l'unità naturale del gesto (`ripetizioni` per forza/ginnastica, `metri` per carry/corsa — preservando `farmer_walk -> metri` verificato in `metconTemporalPrescriptionG04.test.ts:181-187` — `calorie` o `metri` per ergometri). Evitare di trasformare un AMRAP o un For Time in un timer nascosto usando `'secondi'` salvo isometrie pure (`plank_isometrico`, che comunque in `specific_formats_only` oggi è ristretto a `['tabata', 'emom']`).
3. **Granularità e arrotondamento per unità (evitando valori bizzarri come `101s` o `48 metri`):**
   - `ripetizioni`: interi dentro `[min, max]`, con **parità pari obbligatoria** se `unilateral | alternating` (verificando che dopo eventuale scaling esista almeno un pari valido in range, tramite `snapToNearestEvenInBounds`).
   - `secondi`: multipli puliti di `5s` quando il range lo consente (altrimenti `10s` su range ampi cardio `>= 45s`, oppure valore esatto se il range è ristretto es. `[20, 25]`), sempre rigorosamente `>= range.min` e `<= range.max` e `<= availableSlotSec`.
   - `metri`: arrotondamento a multipli coerenti con la scala del movimento (`5m` o `10m` per carry/shuttle `20-100m`, `50m` o `100m` per corsa/vogatore `200-1000m`), sempre clampato in `[range.min, range.max]`.
   - `calorie`: interi puliti (eventualmente pari o step `1–2 cal`) strettamente in `[range.min, range.max]`.

---

## 8. Proposta Architetturale

### 8.1 Principi architetturali vincolanti

1. **Un solo flusso canonico (niente pipeline parallela):** non creare un secondo generatore né duplicare spazio candidati, hard filter o scoring.
2. **Separazione netta rispetto a scoring e esecuzione:**
   - `scoreComposition()` e `selectScoredComposition()` (Pareto 5D su *scelta e qualità della combinazione di movimenti*) restano **intoccati** nella loro geometria a 5 dimensioni (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`).
   - `intervalEngine.ts` resta **intoccato**.
3. **Protezione rigorosa dei budget (`2400` tuple e `64` validazioni):**
   - **Divieto del pattern "genera casualmente -> valida -> scarta":** in particolare in `INTERVAL` con `desiredDurationSec` e in `FOR TIME` / `EMOM all_movements`, la prescrizione deve essere **calcolata e calibrata prima** di invocare `validateCandidateWithGlobalBudget()`, così che quasi ogni tupla validata sia già temporalmente e quantitativamente coerente, riducendo gli sprechi del budget `64` e del cap `2400`.
4. **Spostamento della calibrazione dalla fase pre-tupla cieca (`prefilterBuildableCandidates`) alla composizione tupla-aware:**
   - Oggi `prefilterBuildableCandidates` fissa la quantità di ogni esercizio *prima* di sapere se la tupla conterrà 2 o 6 stazioni, o quali unità avranno i compagni.
   - Nel modello proposto:
     - **Step pre-tupla (filtro puro):** `prefilterBuildableCandidates()` verifica solo che ogni candidato abbia almeno un'unità ammissibile e un range valido (per `EMOM` con `unit === 'secondi'`, che `range.min <= availableSec`!). Non congela ancora la quantità finale per `AMRAP` / `FOR TIME` / `EMOM` multi-stazione.
     - **Step intra-assemble / intra-composer (calibrazione parametrico-contestuale):** il nuovo modulo puro `metconPrescriptionEngine.ts` calcola le dosi (e i `targetRounds` per `FOR TIME` / `rounds` + `workSec` per `INTERVAL`) conoscendo finalmente **la tupla completa (`stationsCount`, lista dei movimenti, loro `technicalComplexity`, `loadMode`, `units` scelte, `emomPlan`, `profileId`, `intensity`, `userLevel`, `durationMin`)**.

### 8.2 Pipeline di Prescrizione a 9 Passi (Modello D-P1)

```text
[Tupla selezionata dalla validationWindow + MetconPrescriptionContext]
  │
  1. Resolve Effective Baseline Context
     └─ intensity ?? 'challenging' (esplicitato come default neutro),
        profileId, userLevel, durationMin / timeCapSec, emomPlan / intervalOptions
  │
  2. Resolve Profile × Format Operational Spec
     └─ Estrae fascia target [minRatio, maxRatio], target margine EMOM,
        sensibilità a stationsCount, regole cap For Time / AMRAP
  │
  3. Select Unit per Station
     └─ Deterministica su prescriptions[] reali del candidato, senza conversioni;
        tiene conto di format, stationTimingMode (INTERVAL), profile, motorPattern
  │
  4. Resolve Structural Rounds & Station Budget (Format-Specific)
     ├─ AMRAP: budget dose per stazione modulato da (profile, intensity, N, finestra lunga)
     ├─ FOR TIME: calcolo congiunto (targetRounds, fascia dose) coerente con timeCapSec e N
     ├─ EMOM alternating: slot = intervalSec; margine target per profilo/intensità
     ├─ EMOM all_movements: budget condiviso su intervalSec (somma per secondì, cap stazioni/share per rep/cal)
     └─ INTERVAL: calcolo griglia (workSec / reps) compatibile con desiredDurationSec & restMode
  │
  5. Apply Per-Movement Modifiers (Non-Monotonic Guardrails)
     └─ userLevel SOLO per guardrail tecnico su movimenti 'advanced' / 'technical_skill_required'
        (frena fascia alta sotto alta densità/fatica, senza scalare il volume per livello atletico!)
  │
  6. Quantize & Enforce Parity / Unit Step Bounds
     └─ Multipli puliti (5s/10s, 5m/10m/50m, interi, pari obbligatori per unilateral/alternating)
        strettamente entro [range.min, range.max]
  │
  7. Attach Load Guidance (Qualitative Only, weightKg = undefined)
     └─ Se loadMode in ['required', 'optional']: loadGuidance derivata da (profile, intensity, technicalComplexity)
        weightKg resta undefined finché non esiste dato utente/catalogo certificato
  │
  8. Emit Explicit Evaluability & Compatibility Flags (No Fabrication)
     └─ Segnala incompatibilità matematiche certe (es. sum(secondi) > slot/cap) o
        non-valutabilità onesta per stazioni non temporizzate (zero stime inventate)
  │
  9. Hand-off to Existing Hard Validator & Unchanged 5D Pareto Scorer
     └─ Costruisce MetconMovementItem[] / MetconIntervalSequenceSpec ->
        validateCandidateWithGlobalBudget(64) -> scoreComposition() -> selectScoredComposition()
```

### 8.3 Impatto su `INTERVAL` e protezione dei budget `64` / `2400`

- Nella pipeline legacy (`AMRAP`, `FOR TIME`, `EMOM`), la calibrazione avviene dentro `assembleAndValidateCandidate()` su ciascuna tupla scelta dalla `validationWindow` (`top 40/80`): costo **O(N)** con `N <= 6` per tupla, impatto su `globalValidationBudget` **nullo o migliorativo** (meno rigetti tardivi in `validateEmomTiming` / `validateGeneratedMetcon`).
- In `INTERVAL`, `composeIntervalSequence()` chiama direttamente `metconPrescriptionEngine` **prima** di risolvere `rounds`:
  - Se `desiredDurationSec` è specificato su stazioni temporizzate, il Passo 4 sceglie i `workSec` su griglia discreta dentro `[min, max]` cercando un vettore vicino alla fascia target di `(profile, intensity)` la cui somma ciclo `(sum(workSec) + cycleRestSec)` divida esattamente `(desiredDurationSec - tailAdjustment)` con `rounds >= 1`. Se *nessun* vettore dentro i `[min, max]` della tupla può dividere `desiredDurationSec`, lo si sa in tempo O(N) *prima* di costruire piani d'esecuzione superflui; inoltre si raccomanda di contabilizzare le failure strutturali ripetute o filtrare le somme impossibili così da non far girare a vuoto tutte le `2400` tuple.

---

## 9. Matrice delle Decisioni

| Tema / Parametro | Stato attuale dei dati | Derivabile deterministicamente oggi? | Decisione di prodotto necessaria prima dell'implementazione | Limite non superabile (senza nuovi dati) |
|---|---|---|---|---|
| **Distanza semantica `userLevel` vs Capacità atletica** | `userLevel` presente (`beginner \| intermediate \| advanced`); capacità atletica **assente**. | **No** (vietato dedurre capacità da `userLevel`). | Decidere se mantenere sola baseline condizionale neutra oppure aggiungere un campo opzionale esplicito in `MetconGenerationRequest` (es. `conditioningCapacity` con default conservativo). | Non è possibile personalizzare il carico metabolico/volume assoluto dell'utente finché non dichiara o registra tale capacità. |
| **Parametri quantitativi dei 5 profili (`ConditioningProfileRuleSet`)** | Presenti solo regole qualitative e preferenza formato (`metconProfiles.ts`). | **Parzialmente** (fasce relative in `[0..1]` derivabili come regole di dominio esplicite/versionabili). | Approvare la tabella ufficiale delle fasce target `5 profili × 4 formati` e le eventuali soglie di margine minimo EMOM per profilo (`controlled / challenging / peak`). | Le etichette restano **intenti di programmazione**, mai soglie fisiologiche validate clinicamente. |
| **`EMOM all_movements` con `4–6` movimenti non temporizzati** | Oggi genera sempre (a `range.min`), risultando fisicamente implausibile. | **Sì (regola strutturale)**: limite max stazioni in `all_movements` per unità/finestra oppure downgrade a `alternating_station` / errore esplicito. | Scegliere il comportamento UX desiderato quando l'utente forza `all_movements` + `4..6` movimenti a `45s/60s`: (A) bloccare/ridurre stazioni `all_movements` non-timed a max 2–3, oppure (B) accettare `alternating_station` come fallback diagnostico. | Senza tempi per ripetizione non si può "calcolare" se 3 esercizi a reps entrino esattamente in 60s. |
| **`FOR TIME` relazione `targetRounds` ↔ `timeCapSec`** | Oggi completamente disaccoppiati (`3/4/5` fisso vs `durationMin`). | **Sì**, mediante fasce strutturali `(timeCapSec, N, profile, intensity)` e compatibilità aritmetica per i blocchi `secondi`. | Approvare l'evoluzione controllata della regola `A3/A4` in `metconProtocolTimingP0.test.ts` (mantenendo intatto il divieto di *aumentare* il lavoro all'infinito col cap, ma permettendo al cap *breve* di contenere round/volume irragionevoli come `5` round in `6'`). | Non si può stimare la durata reale di completamento di un `FOR TIME` con esercizi a reps/calorie. |
| **`INTERVAL` con `desiredDurationSec` e griglia `workSec`** | Oggi PRNG casuale `[min, max]`, alta probabilità di mancata divisibilità su `desiredDurationSec`. | **Sì**, risolvibile deterministicamente con ricerca su griglia discreta (`5s`/`10s`) vicina al target di `(profile, intensity)`. | Confermare priorità tra: mantenere fisso esattamente `desiredDurationSec` adattando lievemente i `workSec` dentro la fascia, oppure tolleranza/rounds preferiti. | Con range rigidi (`min === max`) non compatibili col target temporale, nessuna calibrazione può rendere divisibile `desiredDurationSec`. |
| **Carichi (`loadMode` / `weightKg`)** | `40` `required`, `5` `optional`, `weightKg: undefined`. | **Solo guida qualitativa** (`loadGuidance`); **NO** kg numerici. | Confermare adozione di `loadGuidance` qualitativa testuale/strutturata separata da `weightKg` (e rimandare eventuali `nominalLoadBandKg` a una fase futura di curation catalogo). | Impossibile proporre `kg` sicuri senza massimali/fasce METCON o storico METCON certificato. |
| **Esposizione formato `INTERVAL` in UI (`MetconGeneratePanel`)** | Generatore backend completo, UI lo nasconde (`FORMAT_OPTIONS` ha solo `Casuale / AMRAP / For Time / EMOM`). | N/A (decisione UI/prodotto). | Decidere se l'audit/fase prescrizione lavora sull'engine `INTERVAL` (test/API) lasciando la UI invariata oppure se pianificare l'apertura UI in fase successiva. | Non collegato direttamente al calcolo della dose, ma limita la verificabilità da interfaccia utente. |

---

## 10. Matrice dei Casi di Test (Proposta per le Fasi Implementative)

Ogni caso futuro dovrà verificare proprietà strutturali, non-monotonia di `userLevel`, assenza di falsi positivi e determinismo.

| ID | Scenario | Input chiave | Comportamento atteso verificabile | Invariante / Anti-pattern verificato |
|---|---|---|---|---|
| **T-01** | **Non-monotonia `userLevel` (Principiante vs Avanzato su gesto semplice)** | `AMRAP 12'`, `intensity: 'challenging'`, `profile: 'aerobic_endurance'`, solo movimenti `technicalComplexity: 'beginner'` (es. Air Squat, Row, KB Swing, Push-up) con `userLevel: 'beginner'` vs `'advanced'`. | **Nessuna** regola `beginner < advanced` sui numeri di reps/calorie. A parità di profilo, intensità e capacità non dichiarata, la dose base può coincidere o restare nella stessa fascia sostenibile. | Previene l'errore concettuale `userLevel == fitness`. |
| **T-02** | **Guardrail tecnico su `userLevel` + movimento complesso** | `FOR TIME 16'` o `AMRAP 16'`, movimento `advanced` / `heavy_barbell_cycling` con `userLevel: 'advanced'`, `intensity: 'peak'`. | Il movimento tecnico non viene spinto al top assoluto (`range.max`) sotto alta fatica accumulata, mentre eventuali movimenti ciclici semplici nella stessa tupla mantengono la loro fascia target. | Protegge la qualità esecutiva tecnica senza penalizzare arbitrariamente il blocco. |
| **T-03** | **`AMRAP` breve vs lungo (`6'` vs `25'`)** | Stesso profilo (`metabolic_threshold`), `intensity: 'challenging'`, `durationMin: 6` vs `25`, stesso `seed`. | L'AMRAP a `25'` **non** ha ripetizioni per giro superiori a quello da `6'`; semmai mantiene o riduce leggermente la densità per giro per garantire ripetibilità nei molti giri attesi. | Impedisce l'anti-pattern lineare "più minuti = più rep/giro". |
| **T-04** | **`AMRAP` couplet vs 5-6 stazioni** | `durationMin: 15`, `intensity: 'challenging'`, `N = 2` vs `N = 5` stazioni. | Le singole dosi per stazione (o il bilancio complessivo del giro) non ignorano il numero di stazioni; ogni quantità resta in `[range.min, range.max]`. | Sensibilità strutturale a `stationsCount`. |
| **T-05** | **`FOR TIME` cap breve (`6' peak`)** | `preferredType: 'for_time'`, `durationMin: 6`, `intensity: 'peak'`, `N = 4..5` stazioni miste (es. con corsa/carry). | **Non** genera più `5 round × (900m corsa + 4 stazioni)`! Riduce `targetRounds` (es. `2–3`) e modula le quantità compatibilmente col cap breve, mantenendo `temporalFeasibility = 'not_evaluable'` se presenti unità non temporizzate. | Elimina il bug riprodotto su `seed: 's42'` e preserva `A3` (nessuna stima falsa). |
| **T-06** | **`FOR TIME` cap ampio (`30' controlled`)** | `preferredType: 'for_time'`, `durationMin: 30`, `intensity: 'controlled'`, `profile: 'aerobic_endurance'`. | **Non** moltiplica il volume per `30/6 = 5×`! Genera un lavoro coerente con intensità e profilo (`targetRounds` e dosi sostenibili) rispettando che `30'` è un cap superiore e non un target di riempimento. | `timeCapSec` è un limite massimo, non un target di durata. |
| **T-07** | **`EMOM alternating` con `power_sprint` (`controlled` vs `peak` in `secondi`)** | `EMOM 12'`, `alternating_station`, `intervalSec: 60`, movimenti `secondi`, `profile: 'power_sprint'`. | In `peak` la stazione `secondi` **non** sale a `60s` (`residualRestSec = 0`): mantiene durata compatta lasciando ampio margine di recupero nella finestra, inferiore o pari a `controlled` se orientato all'esplosività breve. | Verifica che `peak !== durata/volume massimo`. |
| **T-08** | **`EMOM all_movements` `60s` con 2 vs 5–6 movimenti** | `EMOM 12'`, `all_movements`, `intervalSec: 60`, `N = 2` vs `N = 6` movimenti misti (rep/cal/m). | Con `N = 2` produce dosi condivise ridotte coerenti con metà minuto a stazione; con `N = 5..6` **non** emette più 6 movimenti a `range.min` nello stesso minuto (blocco strutturale / tetto stazioni / fallback controllato secondo decisione di prodotto). | Elimina il sovraccarico cumulativo verificato su `all_movements`. |
| **T-09** | **`INTERVAL` `controlled` vs `peak` su `power_sprint`** | `INTERVAL`, `profile: 'power_sprint'`, `stationTimingMode: 'timed_only'`, `rounds: 4`, stesso `seed`, `controlled` vs `peak`. | Output **differente** tra `controlled` e `peak` (oggi identico al secondo: `101s / 103s`), su griglia pulita (multipli `5s`/`10s`), con `workSec` di `peak` appropriato allo stimolo esplosivo breve. | Elimina il difetto dell'estrazione cieca PRNG in `metconIntervalComposer.ts`. |
| **T-10** | **`INTERVAL` solvibilità deterministica `desiredDurationSec`** | `INTERVAL`, `desiredDurationSec: 600`, `restMode: 'between_rounds'`, `restBetweenRoundsSec: 30`, vari `seed`. | Alta percentuale di successo alla prima composizione della tupla senza fallimenti casuali `unsupported_temporal_target` da numeri primi/dispari, mantenendo `prescribedDurationSec === 600` esatto e invariato il determinismo a parità di `seed`. | Protegge `globalValidationBudget = 64` e `RUNTIME_MAX_TUPLES = 2400`. |
| **T-11** | **Unilateral / Alternating Parity + Arrotondamenti** | Qualsiasi formato con movimenti `unilateral`/`alternating` in `ripetizioni` (es. `affondi_indietro_manubri`, `dumbbell_snatch_alt`). | Ogni quantità prescritta dopo lo scaling resta intera, **pari (`% 2 === 0`, `>= 2`)** e strettamente contenuta in `[range.min, range.max]`. | Preserva `isPrescriptionParityValid()` senza eccezioni post-scaling. |
| **T-12** | **Carico (`loadMode`) e Assenza di Invenzione `weightKg`** | Mix di movimenti `loadMode: 'required'`, `'optional'`, `'none'` con `variantWeights` di palestra popolati in storage. | `weightKg` rimane `undefined` (nessuna contaminazione dai pesi `5RM` di palestra); movimenti `required`/`optional` ricevono `loadGuidance` qualitativa coerente, `'none'` nessuna guida di carico esterno. | Integrità del modello carico e separazione forza/METCON. |
| **T-13** | **Determinismo & Reproducibilità sotto Fallback/Contesto Incompleto** | Stessi input, `seed` esplicito, `intensity: null`, `contextAnalysis` con dati mancanti o solo `planned`. | Output bit-per-bit identico a parità di input e `seed`; assenza di trasformazione `missing -> 0` e nessuna contaminazione del lavoro `planned` come `executed`. | Invarianti trasversali di affidabilità. |

---

## 11. Dati Mancanti e Limiti Non Superabili

1. **Velocità esecutive e tempi per ripetizione / transizione:**
   - Nessuna variante in `defaultVariants.ts` contiene cadenze medie (`sec/rep`), velocità su ergometro/corsa o costi di transizione tra attrezzi.
   - **Limite non superabile:** finché tali dati (o metriche storiche calibrate) non esistono, il motore **non può** e **non deve** calcolare stime numeriche di durata per `AMRAP`, `FOR TIME` o stazioni `INTERVAL` non temporizzate, né garantire con certezza aritmetica che `N` esercizi a ripetizioni entrino in un `EMOM`.
2. **Capacità atletica / condizionale dell'utente:**
   - Non esiste né nel profilo utente (`UserProfile`) né in `MetconGenerationRequest` un indicatore di condizionamento cardiovascolare o tolleranza al volume METCON.
   - **Limite non superabile:** il motore può solo calibrare rispetto a una **baseline neutra**, modulata dai parametri dichiarati (`profileId`, `intensity`, `format`, `durationMin`) e dai vincoli tecnici (`userLevel`).
3. **Fasce di carico METCON e storico carichi METCON affidabile:**
   - `MetconExerciseMetadata` non include range di carico (`kg`), e `ExerciseVariantStats` misura solo il tracking di forza tradizionale (`lastUsedWeightKg`, `prKg`), non prestazioni METCON contestualizzate per reps/densità.
   - **Limite non superabile:** il motore non può suggerire numeri in `kg` sicuri e personalizzati senza rischiare prescrizioni clinicamente o tecnicamente inadeguate.
4. **Copertura limitata di `'secondi'` nel catalogo funzionale:**
   - Solo **15/73** varianti `eligible`/`conditional` possiedono `'secondi'` (di cui appena 1 esercizio puramente isometrico a corpo libero e 4 carry per gli esercizi non-cardio).
   - **Limite non superabile:** nei formati che dipendono da `'secondi'` per certificazione temporale stretta (`INTERVAL` con `timed_only` o `EMOM` temporizzato), il pool funzionale disponibile rimane molto ristretto a prescindere dal modello matematico adottato.

---

## 12. Dipendenze e Prerequisiti

È essenziale separare i **prerequisiti veri per implementare il modello di prescrizione** dalla **manutenzione tecnica pregressa** osservata nel repository.

### 12.1 Prerequisiti reali per `METCON-PRESCRIPTION-SCALING`

1. **Approvazione delle decisioni di prodotto della Sezione 9** (in particolare: gestione `userLevel` vs capacità mancante, policy `EMOM all_movements` oltre 2–3 movimenti, svincolo controllato di `FOR TIME` dai test statici `3/4/5` round di `metconProtocolTimingP0.test.ts` per i cap brevi, adozione `loadGuidance` qualitativa con `weightKg: undefined`).
2. **Audit/adeguamento esplicito dei test preesistenti che fissano il vecchio comportamento:**
   - `src/tests/metconCandidateAdapter.test.ts:147-162` e `src/tests/metconProtocolTimingP0.test.ts:39-92` asseriscono esattamente l'invarianza di `scalePrescriptionForDuration` per `for_time` (`0.5` fisso) e per `amrap` (`0.3/0.5/0.7`); `metconProtocolTimingP0.test.ts:183-243` asserisce `targetRounds` sempre `3/4/5`. La manutenzione di quei test deve avvenire contestualmente alla sottofase corrispondente, **mantenendo intatti** tutti gli invarianti P0 di veridicità temporale (nessuna stima finta, nessuna crescita lineare del volume con `timeCapSec`).
3. **Integrità storica (`C.8.2-D` / snapshot semantici):** già consolidata nella pipeline `toMetconConfig` / `toMetconResultLog`, non blocca la progettazione del motore di prescrizione standalone/contestuale finché eventuali suggerimenti di carico da storico rimangono disattivati (come raccomandato in Sezione 6).

### 12.2 Manutenzione tecnica pregressa (NON confondere con il modello di prescrizione, da gestire in task dedicati o pulizia mirata)

1. **`metconHardFilter.ts:946` — Esclusione hard di `'interval'` su `'specific_formats_only'`:**
   - In `src/utils/metconHardFilter.ts:946`, la condizione `else if (!policy.format || policy.format === 'interval' || !effectiveAllowedFormats!.includes(policy.format))` rigetta *sempre* `policy.format === 'interval'` per le 4 varianti con restrizione `'specific_formats_only'` (`goblet_squat_pausa`, `plank_isometrico`, `floor_press_manubri`, `air_squat_fermo`), anche se una di esse dichiarasse `'interval'` in `allowedFormats`. Contraddice direttamente `metconIntervalComposer.ts:294-302` (`D1-A`). Bug di filtro puro, indipendente dal modello di prescrizione.
2. **3 varianti `eligible` prive di `laterality` nel catalogo:**
   - Verificato sullo snapshot live di `INITIAL_EXERCISE_VARIANTS`: `thruster_kettlebell`, `kettlebell_clean_jerk` e `sandbag_clean` hanno `eligibility: 'eligible'` e `units: ['ripetizioni']` ma `laterality` mancante (`metconCatalog.ts:594-622` le blocca dall'auto-eleggibilità via `hasCompleteMetconLateralityMetadata`). Pulizia di catalogo pregressa, non parte del motore di prescrizione.
3. **Esposizione UI di `INTERVAL` in `MetconGeneratePanel.tsx`:**
   - Oggi `FORMAT_OPTIONS` (`MetconGeneratePanel.tsx:67-75`) offre solo `Casuale / AMRAP / For Time / EMOM` e `MetconWorkspaceModal.tsx:509-513` blocca `isIntervalGeneratedMetcon` nella generazione casuale. È un tema di integrazione UI/prodotto successivo alla qualità del motore (`Priority: Engine`).
4. **Copertura di `'secondi'` nel catalogo funzionale:**
   - Ampliamento eventuali varianti funzionali con range `'secondi'` (oggi solo 15 totali); intervento separato di curation catalogo.

---

## 13. Proposta di Suddivisione in Sottofasi Implementative

Sequenza ordinata in **4 sottofasi incrementali**, piccole, verificabili e isolate per rischio:

| Sottofase | Nome proposto | Perimetro esatto | Test & Gate di uscita |
|---|---|---|---|
| **Sottofase 1 (`M.PS-1`)** | **Contratti Prescrizione & Specifica Profilo × Formato** | Introdurre i tipi puri di contesto/risultato prescrizione (`metconEngine.ts`), estendere `ConditioningProfileRuleSet` (`metconProfiles.ts`) con le regole parametriche dichiarative per `AMRAP` / `FOR TIME` / `EMOM` / `INTERVAL` e le tabelle `intensity × profile`, più il campo opzionale qualitativo di guida carico su `MetconMovementItem`. Nessun cambio ancora all'algoritmo di generazione. | Unit test puri su contratti e coerenza della matrice `5 profili × 4 formati`; `tsc --noEmit` + suite esistenti 100% verdi. |
| **Sottofase 2 (`M.PS-2`)** | **Motore Parametrico Unificato (`metconPrescriptionEngine.ts`) per `EMOM`, `AMRAP` e `FOR TIME`** | Implementare il modulo puro a 9 passi; spostare in `metconGenerator.ts` la calibrazione quantitativa da `prefilterBuildableCandidates` (pre-tupla cieca) ad `assembleAndValidateCandidate` (tupla-aware); risolvere il sovraccarico cumulativo `EMOM all_movements` (`N=2..6`), il cap `FOR TIME` (eliminando `5 round in 6'` e la rigidità `3/4/5`), la modulazione `AMRAP` per finestra lunga/`N`, e l'arrotondamento per unità + guardrail tecnico `userLevel`. | Tutti gli scenari `T-01..T-08`, `T-11`, `T-13`; benchmark comparativo `6' vs 24' AMRAP`, `6' vs 30' FOR TIME`, `EMOM all_movements 2..6`; aggiornamento controllato e documentato delle sole asserzioni obsolete in `metconCandidateAdapter.test.ts` / `metconProtocolTimingP0.test.ts`. |
| **Sottofase 3 (`M.PS-3`)** | **Calibrazione Deterministica `INTERVAL` & Protezione Budget** | Integrare `metconPrescriptionEngine.ts` in `composeIntervalSequence()` (`metconIntervalComposer.ts`): usare `(profile, intensity, userLevel guardrail)` per scegliere fascia e griglia discreta (`5s/10s`), co-progettare `workSec` rispetto a `desiredDurationSec` per evitare fallimenti PRNG `unsupported_temporal_target`, e contabilizzare/proteggere il budget tuple in `tryExecuteSingleIntervalPipelineSpec`. `intervalEngine.ts` intatto. | Scenari `T-09`, `T-10` + regressione completa `metconIntervalComposer.test.ts` + verifica runtime budget `< 64` e tempo medio di generazione. |
| **Sottofase 4 (`M.PS-4`)** | **Guida Qualitativa al Carico (`loadGuidance`) & Trasparenza Diagnostica** | Attivare l'emissione di `loadGuidance` qualitativa sulle proposte (`loadMode: required | optional`) mantendo `weightKg: undefined`, esporre la spiegazione sintetica nella diagnostica/proposta (senza toccare `MetconGeneratePanel` format grid se non richiesto) e aggiornare `METCON_GENERATOR_RULES_VERSION`. | Scenari `T-12`, regressione `MetconGeneratePanel` / `MetconWorkspaceModal` / persistence `toMetconConfig` & `toMetconResultLog`. |

---

## 14. Invarianti da Preservare

1. **Determinismo e Riproducibilità:** a parità di richiesta normalizzata, catalogo, contesto e `seed`, il risultato deve essere identico bit-per-bit; nessun uso di `Math.random()` né fonti di entropia esterne.
2. **Hard Filter prima dello Scoring:** nessun vincolo non negoziabile (attrezzatura, sicurezza lombare/articolare, restrizioni, formato, `laterality`, tempo `EMOM` per `secondi`, limite `desiredDurationSec` in `INTERVAL`) può essere compensato da un punteggio elevato.
3. **Integrità del Pareto 5D:** `scoreComposition()` e `selectScoredComposition()` mantengono le 5 dimensioni pure e `totalScore: null`; nessuna trasformazione in media ponderata arbitraria.
4. **Protezione dei Budget di Motore:** `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` e `RUNTIME_MAX_TUPLES = 2400` devono restare invariati o meglio rispettati (calibrazione preventiva *prima* di validare, zero loop genera-e-scarta).
5. **Parità `Laterality` Obbligatoria:** qualsiasi prescrizione in `'ripetizioni'` per varianti `unilateral` o `alternating` dopo eventuale scaling o arrotondamento deve restare un intero pari `>= 2` contenuto in `[range.min, range.max]`.
6. **Onestà Temporale (Invariante P0 `M.4.3.3.3`):** non inventare mai tempi per ripetizione/caloria/metro, non trasformare unità non temporizzate in `'secondi'`, non promuovere `timeCapSec` a stima di completamento e mantenere `temporalFeasibility = 'not_evaluable'` quando le stazioni non sono certificabili aritmeticamente.
7. **Distinzione `userLevel` ≠ Capacità & Separazione Carichi:** nessuna scala monotona di volume per `userLevel`; nessuna contaminazione automatica di `weightKg` dai pesi di palestra (`variantWeights`).
8. **Separazione Pianificato / Proposto / Eseguito & Stabilità Runtime:** `intervalEngine.ts` invariato; `MetconGenerationRequest` / proposta non modifica mai il lavoro già completato o registrato nello storico.

---

## 15. Raccomandazione Conclusiva

Si raccomanda di approvare un **unico modello** e una **sola sequenza ordinata di implementazione**:

- **Modello scelto:** **Modello Parametrico Puro Pre-Validazione / Intra-Composer (`metconPrescriptionEngine.ts`) — Modello D-P1**, che centralizza le regole dichiarative `(formato × profilo × intensità × numero stazioni × finestra temporale)` con guardrail tecnici per `userLevel`, arrotondamento per unità e guida qualitativa al carico (`loadGuidance` distinta da `weightKg: undefined`), operando a valle della scelta della tupla (dentro `assembleAndValidateCandidate` e `composeIntervalSequence`) senza creare pipeline parallele, senza alterare il Pareto 5D e proteggendo i budget `64` / `2400`.
- **Sequenza approvata proposta:** **`M.PS-1` → `M.PS-2` → `M.PS-3` → `M.PS-4`** (mantenendo fuori ambito i debiti manutentivi separati elencati nella Sezione 12.2: bug `'interval'` in `metconHardFilter.ts:946`, 3 varianti senza `laterality`, apertura UI `INTERVAL`).

---

**METCON-PRESCRIPTION-SCALING-0 — COMPLETED**

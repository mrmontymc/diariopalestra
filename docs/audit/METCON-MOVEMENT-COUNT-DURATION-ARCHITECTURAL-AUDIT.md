# Audit Architetturale — METCON Movement Count & Duration Policy (`M.4.3.4`)

**Data:** 28 dicembre 2026  
**Workspace:** `/app/applet` (`mrmontymc/diariopalestra`)  
**Modalità:** **STRICT READ-ONLY — Analisi architetturale e formalizzazione**  
**Stato Git / Lint:** `NO_GIT`, `NO_ESLINT_CONFIG`  
**Unico file prodotto:** `docs/audit/METCON-MOVEMENT-COUNT-DURATION-ARCHITECTURAL-AUDIT.md`  
**Verdetto:** **`COMPLETED WITH FINDINGS`**

---

## 1. Sintesi esecutiva

Questo audit analizza in modalità strettamente read-only l'architettura attuale del motore METCON di IronTrack rispetto alle decisioni di prodotto approvate **D1–D6** sul numero massimo di movimenti (**6 distinti totali, funzionali + cardio**) e sulla durata massima iniziale (**35 minuti per il solo blocco METCON, con rilassamento progressivo basato su storico**), prima di qualsiasi implementazione e prima di ogni eventuale ampliamento del catalogo.

L'ispezione del codice reale dimostra che **D1 e D2 non possono essere introdotte come modifiche numeriche superficiali** (es. alzare `functionalCount` da `3` a `6` o inserire un tetto fisso `<= 35` nella validazione generica):

1. **Tetto cardio singolo strutturale (bloccante per D1 completo):** `CandidateTuple` (`src/utils/metconSpaceGenerator.ts:23-26`), `GeneratedMetconBase` (`src/utils/metconGenerator.ts:166`), `scoreComposition` / `scoreProfileAffinity` (`src/utils/metconCompositionScorer.ts:839, 1479-1488`) e `validateGeneratedMetcon` (`src/utils/metconValidation.ts:1077-1097, 1218-1223, 1399-1404`) assumono un solo movimento cardio opzionale (`cardio?: MetconCandidate`, `cardioMovement?: MetconMovementItem`). Oggi una combinazione come «4 funzionali + 2 cardio = 6 movimenti» è **strutturalmente non rappresentabile**.
2. **Assenza di limite superiore e hardcoding `2 | 3`:** il generatore, la normalizzazione, la UI e i fallback D-06 Livello 1 (`3 -> 2`) non impongono alcun tetto superiore ai movimenti e codificano in modo rigido la cardinalità funzionale `2 | 3` (con `0 | 1` consentito solo su `interval`).
3. **Bias cross-cardinalità nello scoring Pareto 5D:** `scoreMotorPattern` e `scoreMuscleDistribution` usano normalizzazioni `O(n)` combinate con bonus piatti e penalità a coppie `O(n²)` (`primarySecondaryOverlaps * 0.04`, `secondarySecondaryOverlaps * 0.02`). Senza decisioni esplicite sulla comparazione cross-cardinalità, tuple da 2–6 movimenti competerebbero in modo asimmetrico sulla stessa frontiera di Pareto.
4. **Esplosione combinatoria del pool:** con `RUNTIME_MAX_FUNCTIONAL_POOL_SIZE = 18` e `RUNTIME_MAX_CARDIO_POOL_SIZE = 4` (`src/utils/metconGenerator.ts:295-296`), già `C(18, 6) = 18.564` supera di `7,7×` `RUNTIME_MAX_TUPLES = 2400` (`src/utils/metconGenerator.ts:297`). Inoltre la ricerca esatta del composer `interval` ha già `MAX_EXACT_PERMUTATION_STATIONS = 6` (`src/utils/metconIntervalComposer.ts:131`), coerente con D1.
5. **Scarsità del catalogo `interval` temporizzato sotto D1-A:** nel catalogo `INITIAL_EXERCISE_VARIANTS` (**101** varianti), i candidati `eligible` senza `allowedFormats` (ammessi da D1-A per `interval`) sono **43** (`40` funzionali + `3` cardio), ma quelli con prescrizione in `'secondi'` sono solo **3** (**`3` cardio e `0` funzionali**).
6. **Inesistenza di un tetto massimo durata e accoppiamenti da sciogliere (D2):** `validateRequestedDurationMin` (`src/utils/metconDurationPolicy.ts:187-197`) verifica solo numero finito `> 0`. Su `for_time`, `durationMin` viene fatto coincidere con `timeCapSec / 60` (`src/utils/metconGenerator.ts:2435`, `src/utils/metconValidation.ts:1180`). Su `interval`, sequenze a sola prescrizione o miste hanno `prescribedDurationSec === null`. È inoltre emersa una **discrepanza minore di nomenclatura/semantica**: `src/utils/intervalEngine.ts:374` assegna `estimatedDurationSec: prescribedDurationSec`, mentre `src/utils/metconDurationPolicy.ts:402-635` mantiene sempre `effectiveEstimatedDurationSec = null`.
7. **Storico D3 parzialmente adeguato:** `WorkoutSessionLog.durationSec` copre l'intera seduta (non il solo METCON). Esistono però già campi granulari (`metconLog.elapsedTimeSec`, `completionRecord`, `intervalState`, `executionStatus`, `finishedBeforeCap`, `timeCapSec`, `roundsCompleted`, `targetRounds`) utili come base per una futura policy progressiva, ma mancano ancora tutte le soglie e regole approvate di D3.
8. **Protezione D6 verificata quantitativamente:** i WOD predefiniti (`ALL_CROSSFIT_WODS`: **64** WOD totali = **18** `NAVY_SEAL_WORKOUTS` + **46** `CROSSFIT_BENCHMARK_WODS`) passano da percorsi totalmente separati da `generateRandomMetcon()`. **3 WOD superano i 6 movimenti** (`seal_daniel`, `cf_the_seven`, `cf_filthy_fifty`) e **8 WOD superano i 35 minuti** (`seal_murph`, `seal_glen`, `cf_eva`, `cf_chad`, `cf_clovis`, `cf_bert`, `cf_bull`, `cf_luce`). Nessuno deve essere tagliato o alterato.
9. **Workstream autonomo:** la roadmap proposta utilizza identificativi dedicati non conflittuali (`M.4.3.4-MCP-0` … `MCP-5`), separata da `R5.3` e dalla revisione E1/E2.

---

## 2. Decisioni di prodotto approvate (input vincolanti D1–D6)

| ID | Decisione approvata | Stato | Precisazione vincolante |
|---|---|---|---|
| **D1** | Numero massimo **6 movimenti distinti** per workout generato su `amrap`, `for_time`, `emom`, `interval`. | **APPROVATO** | Include **sia funzionali sia cardio** (il cardio non è escluso dal conteggio). Stazioni/ripetizioni dello stesso movimento non raddoppiano il conteggio. `6` è un **tetto massimo**, non un target né un obbligo. |
| **D2** | Durata massima iniziale **35 minuti** per il **solo blocco METCON** (esclusi warm-up e cool-down) quando l'utente non dispone di storico METCON sufficientemente affidabile. | **APPROVATO** | `35` è un **tetto massimo iniziale**, non un target fisso e non un range universale obbligatorio. |
| **D3** | Rilassamento progressivo del tetto di 35 minuti in base allo storico METCON dell'utente. | **APPROVATO** (solo principio) | **Non approvati:** algoritmo, numero minimo di sedute, soglie di completamento, finestra storica, entità degli incrementi, regole di mantenimento/regressione, gestione di sedute interrotte/incomplete/anomale. |
| **D4** | Numero di movimenti e durata devono essere valutati **congiuntamente**. | **APPROVATO** | Vietati rapporti universali arbitrari tra numero di movimenti, round, stazioni, lavoro e recupero. |
| **D5** | Mantenere rigorosamente distinte le **5 durate**: desiderata, prescritta, stimata, time cap, effettivamente trascorsa. | **APPROVATO** | Nessun valore sconosciuto deve essere camuffato da stima o sostituito da sentinelle numeriche. |
| **D6** | Il limite di 6 movimenti riguarda **esclusivamente** i workout prodotti dal generatore automatico. | **APPROVATO** | Vietato troncare/mutilare Benchmark CrossFit, Navy SEAL WOD, protocolli predefiniti, allenamenti storici, salvati o sequenze legacy. |

---

## 3. Stato effettivo del repository

### 3.1 Ambiente e vincoli di verifica
- **Runtime verificato:** Node.js `v22.24.0`, npm `10.9.9`.
- **Controllo versione:** `NO_GIT` (`.git` assente nel workspace; nessun diff ispezionabile).
- **Linter statico:** `NO_ESLINT_CONFIG` (nessun file `eslint*` / `.eslintrc*`).
- **Versione regole generatore verificata:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (`src/utils/metconGenerator.ts:120`).
- **Stato audit esistenti in `docs/audit/` (12 file):** `R5-1`, `R5-1-1`, `R5-2-D0`, `R5-2-1`, `R5-2-2-A`, `R5-2-2-B`, `R5-2-2-C`, `R5-2-2-D`, `R5-2-2-E0`, `R5-2-2-E1`, `R5-2-2-integration-preimplementation-analysis.md`, `R5-P2-metcon-acceptance-matrix.md`. La sigla `R5.3` resta riservata ad altre evoluzioni; questo workstream adotta il prefisso autonomo **`MCP`** (*Movement Count & Duration Policy*).

### 3.2 Nota di stato sulla fase `R5.2.2-E1` (NON toccata)
- La fase precedente `M.4.3.4-R5.2.2-E1` risulta presente nel repository con il relativo report (`docs/audit/R5-2-2-E1-persistence-adapter-implementation-report.md`).
- **Caveat aperto segnalato nella revisione indipendente di E1:** resta da verificare il comportamento Snapshot-First nella ricostruzione quando `variantId` è assente e `name` coincide con un esercizio del catalogo. **E1 non viene considerata automaticamente chiusa né accettata da questo audit**, e non è stata modificata in alcun modo.

### 3.3 Inventario verificato del catalogo (`src/data/defaultVariants.ts`)
Misurazione eseguita in sola lettura su `INITIAL_EXERCISE_VARIANTS` (**101** varianti totali):

| Sottoinsieme | Totale | Cardio | Funzionali |
|---|---:|---:|---:|
| Tutte le varianti | 101 | 10 | 91 |
| `eligibility === 'eligible'` | 57 | 10 | 47 |
| `eligibility === 'conditional'` | 16 | 0 | 16 |
| `eligibility === 'not_eligible'` | 28 | 0 | 28 |
| `eligible` con `allowedFormats` assente/vuoto (pool **D1-A `interval`**) | **43** | **3** | **40** |
| `eligible` con prescrizione `unit === 'secondi'` | 14 | 10 | 4 |
| `eligible` senza `allowedFormats` **e** con `unit === 'secondi'` | **3** | **3** | **0** |
| `eligible` con `loadMode === 'none'` (`bodyweightOnly`) | 26 | 10 | 16 |
| `eligible` senza `allowedFormats` **e** `loadMode === 'none'` | 19 | 3 | 16 |
| `conditional` con `unit === 'secondi'` | 1 | 0 | 1 |
| Ammesse da `allowedFormats` su `amrap` / `for_time` / `emom` (senza filtri eq./contesto) | 57 | 10 | 47 |

Ulteriori dati strutturali verificati:
- Varianti con `allowedFormats` non vuoto: **30**; valori presenti nell'insieme: `['emom', 'for_time', 'rounds_cap', 'amrap', 'tabata']` (**nessuna** include `'interval'`).
- Varianti `eligible` con `redundancyGroup`: **12** distribuite su **6** gruppi distinti; varianti `eligible` prive di `redundancyGroup`: **45**.
- Le 10 varianti cardio `eligible`: `vogatore_metcon`, `air_bike`, `skierg`, `tapis_roulant`, `curved_treadmill`, `shuttle_run_metcon`, `jump_rope_du`, `air_runner`, `tapis_salita_camminata`, `corsa_libera`.

### 3.4 Inventario verificato dei WOD predefiniti (`D6`)
Misurazione eseguita in sola lettura su `NAVY_SEAL_WORKOUTS`, `CROSSFIT_BENCHMARK_WODS`, `ALL_CROSSFIT_WODS`:

| Raccolta | File | Totale WOD | Max movimenti | WOD `> 6` movimenti | Max durata | WOD `> 35` min |
|---|---|---:|---:|---|---:|---|
| `NAVY_SEAL_WORKOUTS` | `src/data/navySealWorkouts.ts:40` | 18 | 7 | `seal_daniel` (7 voci, 4 nomi distinti, 22') | 45' | `seal_murph` (45'), `seal_glen` (45') |
| `CROSSFIT_BENCHMARK_WODS` | `src/data/crossfitBenchmarkWods.ts:3` | 46 | 10 | `cf_the_seven` (7 distinti, 35'/cap 2400s), `cf_filthy_fifty` (10 distinti, 30'/cap 2100s) | 60' | `cf_eva` (40'), `cf_chad` (50'), `cf_clovis` (60'), `cf_bert` (45'), `cf_bull` (40'), `cf_luce` (40') |
| `ALL_CROSSFIT_WODS` | `src/data/navySealWorkouts.ts:416` | 64 | 10 | I 3 sopra | 60' | Gli 8 sopra |

---

## 4. Mappatura completa dei componenti coinvolti (pipeline A–Z)

| Fase pipeline | File e simbolo (righe verificate) | Limite / comportamento attuale | Impatto D1 (`max 6`) | Impatto D2/D3 (`max 35'` + storico) | Punto di intervento futuro |
|---|---|---|---|---|---|
| 1. Contratti input | `src/types/metconEngine.ts:211, 236` (`MetconGenerationRequest`, `NormalizedMetconGenerationRequest`) | `functionalCount?: 0 \| 1 \| 2 \| 3` (normalizzato `\| null`). Nessun campo `maxTotalMovements` né `durationPolicy`. | Alto: non esprime 4–6 né tetto totale inclusivo di cardio. | Medio: nessun campo opzionale per contesto storico/cap effettivo. | Estendere tipi input con contratto retrocompatibile opt-in. |
| 2. Normalizzazione richiesta | `src/utils/metconProfiles.ts:558-595, 738-739` (`normalizeMetconGenerationRequest`) | `durationMin`: solo finito `> 0`. `functionalCount`: `0 \| 1` solo se `preferredFormat === 'interval'`, legacy solo `2 \| 3`. | Alto: respinge `4..6`. | Alto: nessun controllo di cap durata iniziale/progressivo. | Aggiornare validazione input in funzione di formato e policy. |
| 3. Entry-point generatore | `src/utils/metconGenerator.ts:250, 3485-3960` (`GeneratorOptions`, `generateRandomMetcon`) | `functionalCount?: 0 \| 1 \| 2 \| 3`; `nominalCount: 2 \| 3` (`3848-3853`). `durationMin` via `resolveDefaultRandomDurationMin(prng)` (`3842-3845`). | Alto: tetto `3` hardcodato + passaggio `options.functionalCount ?? nominalCount` su `interval` (`3921`). | Alto: accetta qualsiasi `durationMin > 0` senza check D2. | Risoluzione esplicita policy cardinalità e tetto durata pre-pipeline. |
| 4. Policy durata | `src/utils/metconDurationPolicy.ts:38-40, 68-161, 187-204, 402-635` | Pool default `[9..15]` min. `validateRequestedDurationMin`: solo finito `> 0`. `effectiveEstimatedDurationSec` sempre `null`. | Nullo. | Alto: sede naturale del tetto D2 (separato dal pool random `[9..15]`). | Nuovi helper puri per risoluzione cap D2/D3 e motivazione diagnostica. |
| 5. Selezione formato | `src/utils/metconGenerator.ts:1318-1399` (`selectCandidateFormatOrder`) | Solo `amrap`, `for_time`, `emom` (mai `interval`, invariante D5 di R5.2.2). | Nullo. | Basso: considerare compatibilità durata con formato (es. divisibilità EMOM). | Invariato per `interval`; valutazione coerenza durata per legacy. |
| 6. Hard filter | `src/utils/metconHardFilter.ts:928-960` (`evaluateCandidateHardConstraints`) | D1-A: su `interval` esclude qualsiasi variante con `allowedFormats` non vuoto e ogni `conditional`. | Basso: filtro per singola variante invariato; impatta la taglia del pool (43 su `interval`). | Nullo (salvo futuri filtri dipendenti da durata). | **NON sbloccare** `conditional` né `allowedFormats` su `interval` senza nuova decisione esplicita. |
| 7. Spazio combinatorio | `src/utils/metconSpaceGenerator.ts:23-26` (`CandidateTuple`) e `src/utils/metconGenerator.ts:295-297` | `cardio?: MetconCandidate` singolare. Pool runtime: `18` funz., `4` cardio, max `2400` tuple. | **Critico:** impedisce `2+` cardio; `C(18,6)=18564 > 2400`. | Nullo. | Generalizzare `CandidateTuple` (opzione multi-cardio) e controllare budget esplorazione. |
| 8. Scoring 5D | `src/utils/metconCompositionScorer.ts:53, 201-206, 378-443, 839, 1479-1529` | `totalScore: null`. `hasCardio` booleano (`tuple.cardio !== undefined`). Pattern/muscoli `O(n)` vs overlap `O(n²)`. | **Alto:** biased tra cardinalità diverse e cieco a `cardio.length > 1`. | Nullo (nessuna dimensione durata in 5D). | Preservere 5D + `totalScore: null`; decidere confronto intra- o cross-cardinalità. |
| 9. Selezione Pareto | `src/utils/metconCompositionSelector.ts:66-70, 118, 204, 236, 294, 354` | 5 dimensioni fisse; filtra su `entry.scored.hasCardio`. | Medio: verificare compatibilità se `hasCardio` evolve o se cardinalità mista entra in frontiera. | Nullo. | Invariato nelle 5 dimensioni e nell'invariante `totalScore === null`. |
| 10. Pre-filtro e finestra validazione | `src/utils/metconGenerator.ts:1401-1513` (`prefilterBuildableCandidates`, `buildValidationWindow`) | `getCanonicalTupleKey` (`1435-1442`) serializza un solo `tuple.cardio`. Interleaving binario cardio/no-cardio (`1489-1509`). | Alto: aggiornare chiave canonica e interleaving se multi-cardio. | Nullo. | Estendere serializzazione tupla e bilanciamento campionario. |
| 11. Timing EMOM / Continuous | `src/utils/metconTiming.ts:211-322, 1308-1369` (`resolveExactEmomPlansForDuration`, `evaluateProtocolProfileCoherence`) | Priorità intervalli: alternating `[60,45,90,30,120]`, all `[60,90,45,120,30]`. | Medio: con 6 stazioni alternating @ 60s, ciclo = 6 min (`35` non divisibile). | Alto: verificare fattibilità temporale di `<= 35'` e interazione con `n` movimenti (D4). | Check congiunto `n × intervalSec × rounds <= maxDurationSec`. |
| 12. Composer `interval` | `src/utils/metconIntervalComposer.ts:131-132, 465, 790, 995-1150` | `MAX_EXACT_PERMUTATION_STATIONS = 6`. `MAX_ROUNDS_SEARCH = 10_000`. Match esatto su `desiredDurationSec`. | Basso: già ottimo fino a 6 stazioni (`6! = 720`). | Alto: nessun tetto su `desiredDurationSec` o `timeCapSec` in caso di round espliciti. | Introdurre vincolo massimo opzionale in ingresso al composer/generatore. |
| 13. Runtime `interval` (R4) | `src/utils/intervalEngine.ts:115-387` (`buildIntervalExecutionPlan`) | Calcola `prescribedDurationSec`, `deterministicKnownDurationSec`, **`estimatedDurationSec: prescribedDurationSec` (`374`)**. | Nullo (indipendente dal numero di stazioni, salvo limiti UI/memoria). | Medio: chiarire discrepanza semantica di `estimatedDurationSec` (v. §7.2). | **Protetto** in questo workstream salvo approvazione esplicita su riga `374`. |
| 14. Assemblaggio & budget/cache | `src/utils/metconGenerator.ts:121, 852-976, 1153-1251, 2380-2648, 2672-2761` | `cardioMovement` singolare (`166, 2414, 2425, 2584`). Budget globale `64`, cache prima del budget. Namespace `v1\|` e `v2\|interval\|`. | Alto: `allMovements` e testi EMOM/AMRAP assumono 0 o 1 cardio; `cardioKey` nella cache key (`876-878`). | Basso: aggiungere eventuale vincolo cap nella chiave se influenza l'esito di validazione. | Preservare cache-before-budget e namespace esistenti. |
| 15. Fallback D-06 | `src/utils/metconGenerator.ts:2107-2379` (legacy) e `3294-3465` (`interval`) | **L1 riduce solo `3 -> 2`** (`2204-2226`, `3376-3404`). L2 vietato su `interval` (`3449-3456`: `d1a_interval_excludes_conditional`). | Alto: se target iniziale è `4..6`, oggi L1 verrebbe saltato! | Medio: chiarire se il fallback possa mai ridurre durata o solo movimenti (mai violando D2). | Ridefinire scala L1 esplicita (da approvare); **preservare** blocco L2 su `interval`. |
| 16. Validazione finale | `src/utils/metconValidation.ts:979-1120` (`interval`), `1180-1420` (legacy) | `interval`: `>= 1`, nessun tetto max, check `resolvedCardioMovements.length === 1` (`1092`). Legacy: `>= 2`, nessun tetto max, `cardio` solo a index `0` (`1399-1404`). `for_time`: `timeCapSec === durationMin * 60` (`1180`). | **Critico:** nessun cap `<= 6`; assunzione cardio singolare. | Alto: nessun cap D2; accoppiamento `for_time` tra `durationMin` e `timeCapSec`. | Validazione simmetrica `distinctMovementCount <= 6` e vincolo D2. |
| 17. Contesto storico | `src/utils/metconContextAnalyzer.ts:1125-1210`, `src/utils/metconContextBridge.ts:482-501, 868-882` | Legge `executionStatus`, `elapsedTimeSec`, `roundsCompleted`, `timeCapSec`, `targetRounds`, ma non classifica esplicitamente l'affidabilità per D3. | Basso. | **Alto:** sorgente primaria per la futura progressione D3. | Estrattore puro dedicato di metriche storiche affidabili METCON-only. |
| 18. Persistenza / Backup V2 | `src/utils/backupService.ts:1191-1387, 1705-1785, 2449-2483` | Valida `intervalSequence`, `intervalState`, `completionRecord`, `generationMetadata`, `finishedBeforeCap`. | Verificare che multi-movimento/multi-cardio non violi vincoli su `MetconConfig`/`MetconResultLog`. | Nessuna migrazione richiesta per D2 iniziale; D3 non deve salvare soglie effimere senza schema approvato. | **Protetto** fino a eventuale decisione esplicita su metadata persistenti. |
| 19. UI Generatore | `src/components/MetconGeneratorModal.tsx:174-245, 657-785`, `src/utils/metconUiOptions.ts:51, 755-761` | `functionalCountFilter: 2 \| 3 \| 'random'`. Testi hardcoded `"da 3 a 2"`. `typeFilter` non espone `'interval'`. Nessun cap D2 su input custom. | Alto: esporrà solo scelte approvate e testi non hardcoded. | Alto: feedback chiaro sul tetto 35' iniziale (senza blocchi opachi). | Intervento UI solo **dopo** stabilizzazione engine e approvazione UX. |
| 20. Export PDF | `src/utils/pdfExport.ts:315-361` | Gestisce `executionStatus`, `intervalState`/`completionRecord`, `elapsedTimeSec`, `finishedBeforeCap`. | Basso (verifica visualizzazione fino a 6 movimenti). | Basso. | Verifica smoke test a valle. |

---

## 5. Analisi separata dei quattro formati

### 5.1 `amrap`
- **Semantica temporale:** `window_duration` (`metconDurationPolicy.ts`). `durationMin` definisce la finestra fissa di lavoro (`timeCapSec = durationMin * 60`).
- **Movimenti attuali:** `2 | 3` funzionali + `0 | 1` cardio (totale attuale `2..4`).
- **Con D1 (max 6):** fattibile fino a 6 movimenti distinti; oltre 4–5 movimenti con finestra breve (es. 9–10 min) aumenta la densità di transizione e riduce il numero di giri completi (**D4**: valutazione congiunta).
- **Con D2 (max 35'):** applicazione lineare e pulita: `windowDurationSec <= 2100s` nella baseline iniziale.

### 5.2 `for_time`
- **Semantica temporale:** `optional_time_cap` nel contratto di dominio (`metconDurationPolicy.ts`), **MA nel generatore legacy** (`metconGenerator.ts:2435`, `metconValidation.ts:1180`) **`timeCapSec` è forzato uguale a `durationMin * 60`** (`Math.abs(timeCapSec - durationMin * 60) <= FLOAT_EPSILON`).
- **Anomalia D4 attuale:** `targetRounds` è fissato unicamente dall'intensità (`3` controlled, `4` default/challenging, `5` peak), indipendentemente da `durationMin` e dal numero di movimenti. Con 6 movimenti × 5 round, un cap basso può risultare aritmeticamente stretto; con 2 movimenti × 3 round, un cap di 35' può risultare eccessivamente largo.
- **Con D2 (max 35'):** finché `durationMin === timeCapSec / 60`, applicare D2 a `durationMin` limita automaticamente anche `timeCapSec <= 2100s`. Occorre decidere esplicitamente se questa coincidenza resti valida o se separare durata stimata/target e `timeCapSec` (v. §12).

### 5.3 `emom`
- **Semantica temporale:** `total_protocol_duration` (`metconDurationPolicy.ts`). Richiede **divisibilità esatta** in `resolveExactEmomPlansForDuration` (`metconTiming.ts:218-322`) usando `DEFAULT_ALTERNATING_INTERVAL_PRIORITY = [60, 45, 90, 30, 120]` e `DEFAULT_ALL_MOVEMENTS_INTERVAL_PRIORITY = [60, 90, 45, 120, 30]`.
- **Interazione critica D1 × D2 × D4:**
  - In `alternating_station` con `n = 6` movimenti e intervallo `60s`, **1 rotazione completa = `360s = 6'`** → a `<= 35'` le durate esatte sono `6, 12, 18, 24, 30'` (**35' non è divisibile**).
  - Con `n = 6` e `45s`: 1 rotazione = `270s = 4,5'` → max esatto `<= 35'` è `31,5'` (`7` rotazioni).
  - Con `n = 6` e `30s`: 1 rotazione = `180s = 3'` → max esatto `<= 35'` è `33'` (`11` rotazioni).
  - Con `n = 5` e `60s`: 1 rotazione = `300s = 5'` → `35'` esatti (`7` rotazioni).
  - In `all_movements`, eseguire 5–6 movimenti dentro un singolo intervallo da `30–60s` è quasi sempre temporalmente irrealistico (rischio di saturazione della fattibilità temporale).

### 5.4 `interval` (composer R5.2.1 + runtime R4)
- **Separazione architetturale:** il composer (`src/utils/metconIntervalComposer.ts`) è puro e già tarato su `MAX_EXACT_PERMUTATION_STATIONS = 6` (`131`). Il runtime (`src/utils/intervalEngine.ts`) espande `MetconIntervalSequenceSpec` in step `work | awaiting_prescription | rest`.
- **Movimenti attuali:** `functionalCount` ammette `0..3` (mono-cardio opt-in solo con `allowZeroFunctionals` + `allowCardioOnly` e `cardioPolicy !== 'prohibited'`, `metconGenerator.ts:3581`). Oggi il massimo effettivo è `3 + 1 = 4` movimenti.
- **Scarsità critica del catalogo (D1-A):** l'esclusione `allowedFormats` + `conditional` lascia **43** varianti totali (`40` funzionali + `3` cardio) e **0 funzionali con prescrizione `'secondi'`**. Sequenze interamente temporizzate (`durationEvaluability === 'evaluable'`) non possono superare **3 stazioni cardio** usando le prescrizioni in secondi del catalogo attuale, salvo modalitá work-duration definita dal composer/utente o futura espansione autorizzata del catalogo.
- **Semantica temporale (D2):**
  - Se `desiredDurationSec` è specificato: il composer cerca un match esatto intero (`MAX_ROUNDS_SEARCH = 10_000`). Con D2 occorre verificare `desiredDurationSec <= maxDurationSec` **e** che la durata prescritta risultante non superi `maxDurationSec`.
  - Se `desiredDurationSec` è omesso e si passano round espliciti:
    - per sequenze `evaluable`: verificare `prescribedDurationSec <= maxDurationSec`;
    - per sequenze `partially_evaluable` o `not_evaluable`: `prescribedDurationSec === null`. **Non va inventata una durata stimata** per forzare il confronto con `35'`; occorre decidere la policy esplicita (v. §12: controllo su `deterministicKnownDurationSec` / `timeCapSec` obbligatorio / avviso `duration_unverifiable` / blocco).
- **UI:** oggi `MetconGeneratorModal.tsx:768-773` non espone ancora `'interval'` (`207-222` mostra messaggio di non supporto).

---

## 6. Analisi del conteggio dei movimenti (`D1`)

### 6.1 Stato attuale dei campi di conteggio
- `functionalCount`: `0 | 1 | 2 | 3` (`metconEngine.ts:211`, `metconGenerator.ts:250`).
- `cardio` / `cardioMovement`: **al massimo 1**, opzionale e separato da `functionalCount` (`metconSpaceGenerator.ts:25`, `metconGenerator.ts:166`).
- `allMovements`: concatenazione `[cardioMovement, ...functionalMovements]` nei legacy; lista movimenti di stazione in `interval` (`metconValidation.ts:986-1119`).
- **Dedup:**
  - `metconValidation.ts:1030-1034` (`interval`) e `1378-1382` (legacy) verificano unicità di `variantId` in `allMovements` (`seenVariantIds`).
  - `metconValidation.ts:1057-1064` e `1406-1413` verificano unicità di `redundancyGroup`.
  - **Nota per `intervalSequence`:** se una stessa stazione viene ripetuta più volte (`repeatMode: 'full_sequence'` o `per_station` con `station.rounds > 1`), D1 conta i **movimenti distinti** (per `variantId` univoco; se `variantId` mancasse su un record legacy/custom, per identità strutturale — nel generatore tutti i candidati possiedono `variantId`).

### 6.2 Perché alzare semplicemente `functionalCount` da `3` a `6` sarebbe architetturalmente errato
1. **Violerebbe D1 sul totale:** `functionalCount = 6` + `1 cardioMovement` genererebbe **7 movimenti distinti**, violando il tetto approvato di 6.
2. **Escluderebbe combinazioni valide multi-cardio:** con `cardio?: MetconCandidate` singolare, combinazioni come `4 funzionali + 2 cardio` o `2 funzionali + 2 cardio` (es. bike + row + 2 funzionali) resterebbero impossibili.
3. **Romperebbe i validatori:** `metconValidation.ts:1092-1097` (`interval`) verifica `resolvedCardioMovements.length === 1` rispetto al campo singolare `cardioMovement`; `metconValidation.ts:1399-1404` (legacy) fallisce per qualsiasi variante cardio a indice `> 0`.
4. **Esploderebbe lo spazio combinatorio:** con `RUNTIME_MAX_FUNCTIONAL_POOL_SIZE = 18` e `RUNTIME_MAX_CARDIO_POOL_SIZE = 4`:
   - `C(18, 6) = 18.564` tuple (solo funzionali);
   - `C(18, 5) × 4 = 34.272` tuple (`5F + 1C`);
   - `C(18, 4) × C(4, 2) = 18.360` tuple (`4F + 2C`);
   - Il cap `RUNTIME_MAX_TUPLES = 2400` verrebbe saturato istantaneamente con copertura parziale e non uniforme dello spazio.
5. **Creerebbe incongruenza UI/fallback:** `MetconFunctionalCountFilter = 2 | 3 | 'random'` (`metconUiOptions.ts:51`), i fallback L1 (`3 -> 2`) e i messaggi diagnostici (`metconGenerator.ts:2541`, `metconUiOptions.ts:757, 760`) resterebbero incoerenti.
6. **Sbilancerebbe lo scoring 5D:** v. §9.1.

### 6.3 Definizione canonica proposta per il conteggio D1
Un predicato puro condiviso (fuori da UI e duplicazioni) dovrebbe calcolare:
- `distinctMovementIds = new Set(allMovements.map(m => m.variantId))` (per output generati);
- `totalDistinctMovements = distinctMovementIds.size` (`<= 6` hard constraint);
- separazione trasparente tra `functionalCount` e `cardioCount` tali che **`functionalCount + cardioCount <= 6`**.

---

## 7. Analisi temporale (`D2`, `D4`, `D5`)

### 7.1 Le 5 durate di D5 nel codice attuale

| Durata D5 | Stato e mappatura attuale nel codice | Criticità |
|---|---|---|
| **1. Desiderata** (`desired`) | `options.durationMin` (legacy), `intervalOptions.desiredDurationSec` (`interval`, `metconGenerator.ts:2696-2714`). | Nessun tetto D2. Conflitto tra `durationMin` e `desiredDurationSec` già rigettato (`2699-2704`). |
| **2. Prescritta** (`prescribed`) | `emom`: `emomTiming.totalDurationSec` (esatto); `amrap`: `durationMin * 60` (finestra); `interval`: `durationSummary.prescribedDurationSec` (intero se `evaluable`, `null` altrimenti). | Su `for_time` non esiste una durata prescritta distinta dal cap. |
| **3. Stimata** (`estimated`) | `metconDurationPolicy.ts:402-635`: `effectiveEstimatedDurationSec = null` ovunque. | **Discrepanza:** `src/utils/intervalEngine.ts:374` imposta `estimatedDurationSec: prescribedDurationSec`! Questo confonde durata *prescritta* e *stimata*. |
| **4. Time cap** (`timeCap`) | `GeneratedMetcon.timeCapSec` (`for_time`, `amrap`, `emom`), `intervalOptions.timeCapSec` (`interval`, distinto da `prescribedDurationSec`). | Su `for_time`, `timeCapSec` è forzato pari a `durationMin * 60` (`metconValidation.ts:1180`). Su `interval`, nessun tetto D2 su `timeCapSec`. |
| **5. Effettiva** (`actualElapsed`) | `MetconResultLog.elapsedTimeSec`, `stationResults[].actualWorkSec`, `totalRestSecExecuted`. | Affidabilità eterogenea in base a `completionRecord.evidenceKind` e `timerOutcome`. |

### 7.2 Dettaglio discrepanza `intervalEngine.ts:374`
In `buildIntervalExecutionPlan()` (`src/utils/intervalEngine.ts:359-376`):
```ts
const deterministicKnownDurationSec = totalTimedWorkSec + totalPrescribedRestSec;
const prescribedDurationSec =
  durationEvaluability === 'evaluable' ? deterministicKnownDurationSec : null;
...
  prescribedDurationSec,
  deterministicKnownDurationSec,
  estimatedDurationSec: prescribedDurationSec,
  durationEvaluability,
```
Per **D5**, la presenza di `estimatedDurationSec: prescribedDurationSec` è ambigua: un consumatore futuro potrebbe trattarla come stima di sforzo invece che come copia della durata prescritta deterministica. **Non è stata modificata** (file protetto in questo audit READ-ONLY); si raccomanda di valutarne il chiarimento contrattuale (es. mantenere solo per retrocompatibilità documentata o separare nettamente i campi in un passaggio approvato).

### 7.3 `durationEvaluability` e tetto di 35 minuti (`D2`)
Per `interval`:
- `evaluable` (tutte stazioni `duration`): `prescribedDurationSec` è deterministico → confrontabile esattamente con `maxDurationSec` (`2100s` iniziale).
- `partially_evaluable` (misto `duration` + `prescription`): si conosce solo un **lower bound deterministico** `deterministicKnownDurationSec`. Se già `deterministicKnownDurationSec > maxDurationSec`, la violazione di D2 è **matematicamente certa**; se `<= maxDurationSec`, la durata totale effettiva resta **non determinabile**.
- `not_evaluable` (solo `prescription`): `prescribedDurationSec === null`. Non è possibile certificare il rispetto di D2 senza una policy esplicita (es. `timeCapSec` obbligatorio `<= maxDurationSec` oppure segnalazione esplicita senza stime inventate).

### 7.4 Punti di inserimento puliti per D2 (senza sentinelle né range universali)
1. **Risoluzione del cap effettivo** in un modulo puro (es. helper in `metconDurationPolicy.ts` o nuovo modulo di policy dedicato): restituisce `{ maxDurationMin: number; source: 'initial_baseline' | 'history_unlocked' | 'explicit_user_override'; historyEvidenceSummary: ... }` — **nessun valore magico nascosto**.
2. **Pre-check non distruttivo in `generateRandomMetcon()`** prima di costruire `globalValidationBudget`:
   - se l'utente richiede esplicitamente `durationMin > effectiveMaxDurationMin` (o `desiredDurationSec > effectiveMaxSec`), restituire rifiuto esplicito/diagnostica (o gestire eventuale override esplicito se approvato) — **mai silenziosamente clampare** a `35'`.
3. **Random default separato dal tetto:** `METCON_DEFAULT_RANDOM_DURATION_POOL_MIN = [9, 10, 11, 12, 13, 14, 15]` resta la fascia conservativa di default quando l'utente non specifica durata; non deve essere confuso con il tetto massimo D2 (`35'`).
4. **Controllo congiunto D4:** durante la pianificazione temporale per `amrap` / `for_time` / `emom` / `interval`, verificare sempre la fattibilità del blocco `(cardinalità, durata, formato)` senza introdurre rapporti fissi arbitrari.

---

## 8. Analisi dello storico e della progressione (`D3`)

### 8.1 Mappatura dei dati storici reali e classificazione di affidabilità

| Campo / Sorgente | Disponibilità nel tipo | Significato | Utilizzabilità per D3 |
|---|---|---|---|
| `WorkoutSessionLog.durationSec` | Presente (`src/types/workout.ts`) | Durata dell'**intera seduta** (pesi + cardio + recuperi + METCON) | **NON utilizzabile per D3** (viola D2: non isola il blocco METCON). |
| `MetconResultLog.elapsedTimeSec` | Presente (`metconLog`) | Secondi effettivamente trascorsi nel solo METCON | **Utilizzabile con guardia** (richiede stato di completamento verificato). |
| `MetconResultLog.timeCapSec` | Opzionale | Time cap configurato al momento della seduta | **Utilizzabile** come contesto della seduta. |
| `MetconResultLog.type` | Presente | Formato eseguito (`amrap`, `for_time`, `emom`, `interval`, ecc.) | **Utilizzabile** per stratificazione o filtri. |
| `MetconResultLog.executionStatus` | Opzionale (`planned \| started \| completed \| skipped`) | Stato di esecuzione (assente sui legacy) | **Critico:** escludere sempre `planned` e `skipped`. |
| `MetconResultLog.completionRecord` | Opzionale (`MetconCompletionRecord`) | `timerOutcome`, `completionState`, `evidenceKind`, `manualConfirmationApplied`, `finishedBeforeCap` | **Sorgente primaria di affidabilità** per distinguere completato oggettivo / manuale / parziale / non verificato. |
| `MetconResultLog.intervalState.stationResults` | Opzionale (`interval`) | Stato per singola stazione (`completed_by_timer`, `confirmed_manual`, `skipped`, `pending`), `actualWorkSec` | **Utilizzabile** per verificare assenza di skip in `interval`. |
| `MetconResultLog.movements` / `semanticSnapshot` | Presente / opzionale | Movimenti eseguiti e snapshot S1-R/S1-U/S2/S3 | **Utilizzabile** per conteggio movimenti distinti (senza reinterpretare S2/S3 dal catalogo corrente). |
| `MetconResultLog.rpe` | Opzionale | Sforzo percepito dichiarato | **Spesso mancante:** assenza ≠ 0; non richiedere obbligatoriamente né dedurre. |
| `MetconResultLog.generationMetadata` | Opzionale | Motore, versione regole, seed, fingerprint | Utile per distinguere workout generati vs manuali/benchmark (solo se presente). |

**Limiti storici attuali:**
- I record **legacy privi di `completionRecord` o `executionStatus`** non permettono sempre di distinguere un METCON completato integralmente da uno interrotto anticipatamente (`metconContextAnalyzer.ts:1144-1151` inferisce `'completed'` da `finishedBeforeCap || session.completed === true`, euristica sufficiente per contesto ma **non rigorosa** per sbloccare durate maggiori in D3!).
- `MetconResultLog` non conserva oggi una distinzione uniforme fra durata *desiderata* e *prescritta* nei record legacy `for_time`.
- Non esistono ancora metriche aggregate precalcolate né finestre temporali approvate.

### 8.2 Alternative tecniche per D3 (NESSUNA approvata — solo confronto)

| Opzione | Meccanismo concettuale | Pro | Contro | Dati necessari |
|---|---|---|---|---|
| **A. Gate a soglie cumulative (Baseline)** | Tetto iniziale `35'`; sblocco a step discreti (es. `+Δ min`) dopo `K` sedute METCON affidabili e completate vicino al tetto corrente entro finestra `W` giorni. | Semplice, deterministico, spiegabile all'utente, zero over-fitting. | Sensibile alla scelta dei parametri (`K`, `W`, `Δ`, soglia vicinanza). | `elapsedTimeSec`, `completionRecord`, `executionStatus`, data seduta, `timeCapSec`. |
| **B. Rolling quantile / max verificato** | Il tetto deriva da `max(35', f(durate effettive completate con alta evidenza))` negli ultimi `W` giorni, con tetto superiore assoluto opzionale. | Si adatta fluidamente alla storia reale (es. utente che importa/registra WOD da 45' completati). | Rischio outlier (singola seduta anomala o timer dimenticato acceso!). | Come A + protezioni anti-outlier e distinzione timer lasciato in background. |
| **C. Modello a livelli / tier espliciti** | Pochi tier nominati (es. Base `35'`, Intermedio, Esteso) sbloccati da criteri oggettivi multipli (sedute completate + formati distinti). | UX chiarissima e stabile; zero oscillazioni continue. | Meno granulare; può risultare rigido per utenti esperti. | Come A + distribuzione `type` / `movementsCount`. |
| **D. Baseline `35'` + sblocco assistito su evidenza manuale** | Il sistema propone `35'` finché non c'è evidenza sufficiente; mostra all'utente perché una durata maggiore non è ancora sbloccata e consente eventuale override esplicito separato. | Rispetta pienamente «il motore propone, l'utente decide». | Richiede design UX chiaro per distinguere suggerimento vs override. | Evidenza storica + eventuale flag esplicito utente non persistito nello storico. |

### 8.3 Parametri D3 esplicitamente NON ancora approvati (da non inventare)
Restano tutti **`PROPOSTO / NON DETERMINATO`** e vietati in implementazione senza approvazione scritta:
- algoritmo esatto (A / B / C / D o ibrido);
- numero minimo di sedute richieste (`K`);
- finestra temporale storica (`W` giorni o ultime `N` sedute);
- soglia minima di completamento (`evidenceKind` accettati: solo `objective_complete` o anche `user_confirmed`? Quale ratio `roundsCompleted/targetRounds` o stazioni saltate?);
- ampiezza dell'incremento (`Δ` minuti) ed eventuale tetto massimo assoluto;
- regole di mantenimento e regressione dopo inattività;
- gestione di sedute interrotte, parziali, con timer anomalo, legacy senza `completionRecord`, o benchmark/WOD esterni importati.

---

## 9. Analisi scoring, Pareto e fallback

### 9.1 Bias strutturale cross-cardinalità nello scoring Pareto 5D
Il contratto `totalScore: null` (`src/utils/metconCompositionScorer.ts:53, 1525`; `src/utils/metconCompositionSelector.ts:236`) e le 5 dimensioni fisse (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`, `src/utils/metconCompositionSelector.ts:66-70`) devono essere preservati. Tuttavia emergono tre effetti misurabili passando da `n ∈ {2, 3}` a `n ∈ {1..6}`:

1. **`scoreMotorPattern` (`metconCompositionScorer.ts:201-206`):** calcola `distinctPrimaryCount / validFunctionals.length` (lineare `O(n)`) con bonus complementarietà piatti; con `n = 4..6`, la probabilità di centrare bonus di complementarietà aumenta, mentre la probabilità di mantenere il rapporto `distinct / n = 1.0` diminuisce quando il pool ha pattern ripetuti.
2. **`scoreMuscleDistribution` (`metconCompositionScorer.ts:378-443`):** calcola `distinctCount / validFunctionals.length` **meno** penalità a coppie **`primarySecondaryOverlaps * 0.04`** e **`secondarySecondaryOverlaps * 0.02`**. Poiché il numero di coppie cresce come **`n(n - 1) / 2`**:
   - per `n = 2`: `1` coppia;
   - per `n = 3`: `3` coppie;
   - per `n = 4`: `6` coppie;
   - per `n = 5`: `10` coppie;
   - per `n = 6`: `15` coppie (**`5×` rispetto a `n = 3`, `15×` rispetto a `n = 2`**).
   A parità di qualità relativa, una tupla da 5–6 movimenti subisce penalità non normalizzate molto più pesanti.
3. **`hasCardio` booleano (`metconCompositionScorer.ts:56, 839`):** `tuple.cardio !== undefined` non distingue `1` movimento cardio da `2+` movimenti cardio, impedendo a `scoreProfileAffinity` e al tie-break di `metconCompositionSelector.ts:294, 354` di ragionare sulla quota cardio effettiva.

**Implicazione:** non è sicuro far competere nella stessa frontiera di Pareto tuple di cardinalità diversa senza prima scegliere una strategia (es. selezione a cardinalità fissata / stratificata per cardinalità, oppure normalizzazione approvata delle penalità `O(n²)`).

### 9.2 Fallback D-06 Livello 1 e Livello 2
- **Livello 1 legacy (`metconGenerator.ts:2107-2226`) e `interval` (`metconGenerator.ts:3376-3404`):** riduce **unicamente `3 -> 2`** e solo quando `options.functionalCount === undefined`. Se `initialTargetCount` è `4`, `5` o `6`, la guardia `if (initialTargetCount !== 3)` **salta completamente il Livello 1**.
  - **Nota importante:** il fallback L1 deve comunque preservare la scelta esplicita dell'utente se richiesta (`explicitCount !== undefined`), e non deve mai violare D1-A o scendere sotto il minimo valido (`1` per `interval`, `2` per legacy salvo opt-in mono-cardio).
- **Livello 2 (`conditional`):**
  - Legacy: consentito solo se `options.allowConditional === undefined`.
  - `interval`: **sempre vietato** (`d1a_interval_excludes_conditional`, `metconGenerator.ts:3449-3456`). **Invariante assoluto da preservare.**
- **Budget globale `64` e cache (`metconGenerator.ts:121, 852-976, 1153-1251`):** restano invariati. Se lo spazio di tuple per `n = 4..6` diventa 10× più grande, occorre garantire copertura campionaria deterministica e seed-independent prima dell'esecuzione della finestra di validazione, senza ampliare arbitrariamente il budget di 64 tentativi.

---

## 10. Matrice dipendenze e rischi

| Componente | Stato attuale | Impatto D1 (`max 6`) | Impatto D2/D3 (`max 35'` + storico) | Rischio | Fase proposta |
|---|---|---|---|---|---|
| `src/types/metconEngine.ts` | `functionalCount?: 0..3`; no duration policy | Alto | Medio | Medio (rottura chiamanti) | `MCP-1` |
| `src/utils/metconProfiles.ts` | Valida `0..3` / `2..3`; durata solo `> 0` | Alto | Alto | Medio | `MCP-1` |
| `src/utils/metconSpaceGenerator.ts` | `cardio?` singolare; spazio non stratificato | **Critico** | Nullo | **Alto** (esplosione combinatoria) | `MCP-2` |
| `src/utils/metconHardFilter.ts` | D1-A + `allowedFormats` + `conditional` | Basso (pool `43`, `0` func `secondi`) | Nullo | Basso (invariante protetto) | Protetto (nessuna modifica) |
| `src/utils/metconDurationPolicy.ts` | Pool `[9..15]`; nessun max cap; `estimated = null` | Nullo | **Alto** | Medio | `MCP-1` / `MCP-3` |
| `src/utils/metconTiming.ts` | EMOM esatto; no cap congiunto con `n` | Medio | Alto | Medio | `MCP-2` / `MCP-3` |
| `src/utils/metconIntervalComposer.ts` | `MAX_EXACT_PERMUTATION_STATIONS = 6`; match esatto | Basso (già ok ≤ 6) | Alto (`desiredDurationSec` / round) | Medio | `MCP-2` / `MCP-3` |
| `src/utils/intervalEngine.ts` | Runtime R4; riga `374` `estimated = prescribed` | Nullo | Basso/Medio (semantica D5) | Medio (rischio regressione R4) | Protetto (chiarimento solo su approvazione) |
| `src/utils/metconCompositionScorer.ts` | `totalScore: null`; overlap `O(n²)`; `hasCardio` bool | **Alto** | Nullo | **Alto** (bias Pareto) | `MCP-2` |
| `src/utils/metconCompositionSelector.ts` | 5D Pareto; `hasCardio` bool | Medio | Nullo | Medio | `MCP-2` |
| `src/utils/metconGenerator.ts` | `cardioMovement` sing.; L1 `3->2`; budget 64; cache | **Critico** | **Alto** | **Alto** | `MCP-2` / `MCP-3` |
| `src/utils/metconValidation.ts` | No max cap; `cardio` sing. (`1092`, `1399`); `for_time` cap=`durationMin` | **Critico** | Alto | **Alto** | `MCP-2` / `MCP-3` |
| `src/utils/metconContextAnalyzer.ts` & Bridge | Analizza sedute eseguite/pianificate; inferenza legacy | Basso | **Alto** (base D3) | Medio (falsi positivi storici) | `MCP-4` |
| `src/utils/backupService.ts` | Schema V2 rigoroso | Basso (round-trip) | Nullo/Basso | **Alto** se modificato impropriamente | Protetto (solo test round-trip) |
| `src/data/navySealWorkouts.ts` & `crossfitBenchmarkWods.ts` | 64 WOD (3 `>6` mov, 8 `>35'`) | Nullo (**D6**) | Nullo (**D6**) | **P0** se alterati | **Protetto assoluto** |
| `src/data/defaultVariants.ts` | 101 varianti (43 D1-A, 3 `secondi` D1-A) | Informativo | Nullo | Alto (fingerprint) | **Protetto** (fuori scope) |
| `src/components/MetconGeneratorModal.tsx` & `metconUiOptions.ts` | `2 \| 3 \| random`; testi `"3 a 2"`; no `interval` | Alto (UX) | Alto (UX) | Medio | `MCP-5` |
| Suite test Vitest (`src/tests/**`) | Verifica contratti vigenti | Medio | Medio | Basso | Estensione mirata per fase |

---

## 11. Invarianti da preservare e file protetti

### Invarianti obbligatori
1. **D1-A `interval`:** esclusione totale di `conditional` e delle varianti con `allowedFormats` valorizzato, in ogni livello di fallback (`d1a_interval_excludes_conditional`).
2. **D5 & R5.2.2-B3:** integrità di `durationSec`, distinzione tra le 5 durate, divieto di sentinelle numeriche o stime inventate.
3. **Budget globale e cache:** `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64`, lookup cache prima dell'addebito budget, namespace isolati `v1|...` e `v2|interval|...`.
4. **Determinismo:** seed esplicito/auto, PRNG locale Mulberry32, ordinamento canonico, `catalogFingerprint`.
5. **Pareto 5D:** esattamente 5 dimensioni invarianti e `totalScore === null` end-to-end.
6. **Snapshot-First & Backup V2:** nessuna reinterpretazione retroattiva di S2/S3, nessuna perdita di compatibilità dei backup esistenti.
7. **D6:** nessun troncamento o alterazione di WOD Benchmark, Navy SEAL, storico, sedute salvate o sequenze legacy.
8. **Separazione da `R5.3` e `E1`/`E2`:** questo workstream non assorbe né chiude i task E1/E2 o R5.3.

### File protetti (fuori modifica fino ad autorizzazione specifica)
- `src/data/defaultVariants.ts`
- `src/data/navySealWorkouts.ts`
- `src/data/crossfitBenchmarkWods.ts`
- `src/utils/metconHardFilter.ts`
- `src/utils/intervalEngine.ts` (inclusa riga `374` finché non autorizzata)
- `src/utils/backupService.ts` (nessuna alterazione schema V2)
- `src/context/WorkoutContext.tsx`
- `src/types/workout.ts` e `src/types/metconDomain.ts` (nessun nuovo campo persistente implicito)

---

## 12. Decisioni tecniche ancora aperte (da approvare prima di codificare)

| ID | Domanda tecnica aperta | Opzioni principali | Raccomandazione Architect |
|---|---|---|---|
| **OQ-1** | **Contratto multi-cardio (`CandidateTuple` e output)** | (a) Evolvere `CandidateTuple` a `cardios: readonly MetconCandidate[]` + `cardioMovements?: MetconMovementItem[]` mantenendo `cardioMovement` opzionale solo quando `length === 1` per retrocompatibilità; (b) Mantenere `0..1` cardio nei legacy e consentire `0..N` cardio solo in `interval`; (c) Tenere `0..1` cardio temporaneamente (contraddice però l'esempio esplicito di D1 «4 funzionali + 2 cardio»). | **(a)** con strategia retrocompatibile e senza rompere consumatori legacy; richiede verifica impatto `Backup V2` / UI prima della fase `MCP-2`. |
| **OQ-2** | **Semantica API cardinalità (`functionalCount` vs `totalMovementCount`)** | (a) Aggiungere `totalMovementCount` / `cardioCount` opzionali accanto a `functionalCount`; (b) Solo `functionalCount: 0..6` con vincolo `functionalCount + cardioCount <= 6`; (c) Preset controllati nella UI (`2..6` o `random` con pesatura) mantenendo il motore generale fino a `6`. | **(a)** nel motore puro per esprimere esplicitamente vincoli congiunti senza ambiguità. |
| **OQ-3** | **Policy `interval` quando `prescribedDurationSec === null`** (`not_evaluable` / `partially_evaluable`) rispetto al tetto D2 `35'` | (a) Rifiutare la generazione automatica se non è presente un `timeCapSec <= maxDurationSec`; (b) Consentire la generazione con flag esplicito `durationUnverifiedByCap` (solo controllo `deterministicKnownDurationSec <= maxDurationSec`); (c) Vietare `prescription_only` sotto regime D2 attivo. | **(a)** oppure **(b)** con contratto esplicito — **mai** inventare durate medie per ripetizione. |
| **OQ-4** | **Accoppiamento `for_time`: `durationMin` vs `timeCapSec` e `targetRounds`** | (a) Mantenere `timeCapSec = durationMin * 60` e limitare entrambi a `<= maxDurationSec`, rivalutando la fattibilità di `targetRounds` per `n = 4..6` (D4); (b) Separare nel modello `durationMin` (target) da `timeCapSec` (cap). | **(a)** come passo minimo sicuro per non toccare lo schema di persistenza V2. |
| **OQ-5** | **Fairness Pareto cross-cardinalità** | (a) Generare e selezionare sempre all'interno di una singola cardinalità `(f, c)` per chiamata; (b) Normalizzare penalità muscolari `O(n²)` su `n(n-1)/2` e aggiornare `cardioAffinity` a quota `cardioCount / totalCount` prima di consentire confronto cross-cardinalità. | **(a)** nel breve periodo (azzera il bias senza modificare le formule 5D); valutare **(b)** solo con test dedicati di regressione scoring. |
| **OQ-6** | **Scala di fallback D-06 Livello 1 per `n > 3`** | (a) Riduzione graduale `n -> n-1 -> ... -> 2` solo se cardinalità non esplicita; (b) Singolo step `n -> max(2, n-1)`; (c) Nessun fallback automatico da `4..6` (fallire esplicitamente con diagnostica chiara). | **(b)** o **(c)** controllata dal budget `64`, preservando sempre la scelta esplicita dell'utente. |
| **OQ-7** | **Discrepanza `intervalEngine.ts:374` (`estimatedDurationSec: prescribedDurationSec`)** | (a) Lasciare invariato e documentare che `estimatedDurationSec` in `MetconIntervalDurationSummary` è un alias legacy della durata prescritta; (b) Impostare a `null` in una fase dedicata coordinata con i test R4. | Decidere prima della fase `MCP-3` (fuori dal perimetro di questo audit). |
| **OQ-8** | **Parametri completi di progressione D3** | Tutti i parametri elencati al §8.3 (`algoritmo`, `K`, `W`, `Δ`, soglie `evidenceKind`, regressione, outlier, legacy, override manuale). | Nessuno va implementato finché non esplicitamente approvato dall'utente. |

---

## 13. Roadmap proposta (autonoma, separata da `R5.3` e `E1`/`E2`)

> Prefisso proposto non conflittuale: **`M.4.3.4-MCP-*`**. Ogni fase richiede autorizzazione esplicita separata dopo revisione.

| Fase | Titolo & Obiettivo | Prerequisiti | File previsti (indicativi) / File protetti | Decisioni necessarie | Test di accettazione principali | Rischi & gate di uscita |
|---|---|---|---|---|---|---|
| **`MCP-0`** | **Formalizzazione ADR & Policy Contracts (docs/design)** | Approvazione di questo audit | Solo `docs/audit/` o ADR approvati. Zero codice. | OQ-1 … OQ-8 (almeno OQ-1..OQ-6 per avviare MCP-1/2). | Revisione e approvazione utente delle decisioni aperte. | Gate bloccante: nessuna codifica prima dell'ok su OQ-1..OQ-6. |
| **`MCP-1`** | **Contratti puri cardinalità & tetto durata D2** (senza cambiare comportamento default legacy `2\|3` / `[9..15]`) | `MCP-0` | `metconEngine.ts`, `metconProfiles.ts`, `metconDurationPolicy.ts`. Protetti: `defaultVariants`, `backupService`, `intervalEngine`, WOD. | OQ-2, OQ-3, OQ-4. | Unit test normalizzazione `1..6`, rifiuto `>6`, rifiuto `durationMin > 35` in baseline, retrocompatibilità default `2\|3` e pool `[9..15]`. | `tsc` + test mirati + suite completa. |
| **`MCP-2`** | **Engine D1: spazio multi-movimento/multi-cardio, validazione `<= 6`, fallback L1 & Pareto fairness** | `MCP-1` | `metconSpaceGenerator.ts`, `metconCompositionScorer.ts`, `metconCompositionSelector.ts`, `metconValidation.ts`, `metconGenerator.ts`, `metconTiming.ts` (se necessario). Protetti: `metconHardFilter.ts` (D1-A), `defaultVariants.ts`, WOD. | OQ-1, OQ-5, OQ-6. | Test `4F+2C=6`, rifiuto `7` su tutti i 4 formati, dedup stazioni ripetute `interval`, preservazione D1-A/budget 64/cache/determinismo/5D `totalScore: null`, round-trip Backup V2. | Rischio combinatorio e regressione scoring; gate: suite completa verde + invarianti R5.2.2 invariati. |
| **`MCP-3`** | **Engine D2 + D4: applicazione tetto iniziale `35'` e coerenza congiunta movimenti×durata su 4 formati** | `MCP-1`, `MCP-2` | `metconGenerator.ts`, `metconValidation.ts`, `metconIntervalComposer.ts` (solo check opzionale), `metconTiming.ts` (+ `intervalEngine.ts` solo se OQ-7 approva). Protetti: `backupService.ts`, WOD. | OQ-3, OQ-4, OQ-7. | Test `amrap/for_time/emom/interval` `<= 35'`, rifiuto esplicito `>35'` (nessun clamp silenzioso), EMOM `n=6` divisibilità, `interval` `not_evaluable`/`partially_evaluable` senza stime inventate. | Rischio rottura match esatto `interval` o `for_time`; gate: suite completa verde. |
| **`MCP-4`** | **History Eligibility Analyzer & Policy D3 (Progressione)** | `MCP-3` + approvazione OQ-8 | Nuovo helper puro (o estensione read-only `metconContextAnalyzer.ts`). Protetti: storico/backup esistenti, `WorkoutContext.tsx`. | **OQ-8 completo** (obbligatorio). | Test con storico vuoto (`35'`), sedute `planned`/`skipped`/`partial`/legacy/anomale ignorate, sblocco solo con evidenza approvata, invarianza `WorkoutSessionLog.durationSec`. | Rischio falsi sblocchi su dati sporchi; gate: audit casi limite + suite completa. |
| **`MCP-5`** | **UI & Explainability (`MetconGeneratorModal`, `metconUiOptions`)** | `MCP-2`, `MCP-3` (e `MCP-4` se si espone D3) | `metconUiOptions.ts`, `MetconGeneratorModal.tsx` (senza toccare flussi Benchmark/Navy SEAL). | Scelte UX su selettore movimenti/cardio e spiegazione cap durata. | Smoke test manuale browser/UI, assenza testi `"3 a 2"` obsoleti, accessibilità input durata, verifica visiva D6 sui WOD predefiniti. | Build PWA + verifica manuale esplicita. |

---

## 14. Matrice preliminare dei test di accettazione

| Area | Caso di test richiesto | Risultato atteso |
|---|---|---|
| **D1 — Limite superiore** | Generazione con richiesta totale `6` movimenti (`6F+0C`, `5F+1C`, `4F+2C`, `3F+3C` dove catalog-feasible) | Accettato; `distinctMovements <= 6` su `amrap`, `for_time`, `emom`, `interval`. |
| **D1 — Rifiuto `> 6`** | Richiesta o candidato assemblato con `7` movimenti distinti (es. `6F+1C`, `5F+2C`, `7` stazioni `interval`) | Rifiutato in modo esplicito dal validatore e dal generatore; nessun troncamento silenzioso. |
| **D1 — Stazioni ripetute** | Sequenza `interval` con `4` movimenti distinti ripetuti su `3` round (`12` step work) | Conteggio D1 = `4` (`<= 6`), accettato. |
| **D1 — Ceiling, non target** | Richiesta default senza cardinalità esplicita | Continua a poter generare 2–3 movimenti (nessuna spinta artificiale a 6). |
| **D1-A — Invariante `interval`** | Generazione `interval` con pool scarso / `n = 6` / `secondi` | `conditional` e `allowedFormats` restano sempre esclusi (`d1a_interval_excludes_conditional`). |
| **D2 — Baseline `35'`** | Nessuno storico METCON; richieste `<= 35'` e `> 35'` su `amrap`, `for_time`, `emom`, `interval` | `<= 35'` consentito (se fattibile); `> 35'` rifiutato esplicitamente senza clamp silenzioso. |
| **D2 — `interval` non valutabile** | Sequenza `interval` `prescription_only` o mista in regime D2 | Non inventa durate; applica esattamente la policy OQ-3 approvata. |
| **D3 — Igiene storico** | Sedute `planned`, `skipped`, incomplete, `WorkoutSessionLog.durationSec = 60'` con METCON `15'`, legacy ambigui | **Nessuno** di questi sblocca una durata `> 35'`. |
| **D4 — Congiunto** | EMOM `n = 6` @ `60s` con richiesta `35'` | Segnala non divisibilità / sceglie alternativa esatta `<= 35'` (o rifiuta se esplicito). |
| **D5 — 5 durate** | Output generati e riassunti runtime | `desired`, `prescribed`, `estimated`, `timeCap`, `actualElapsed` restano distinti; nessun `estimated = prescribed` implicito. |
| **D6 — WOD predefiniti** | Caricamento e conversione di `seal_daniel` (7), `cf_the_seven` (7), `cf_filthy_fifty` (10), `seal_murph` (45'), `cf_clovis` (60') | Intatti al 100%, zero tagli, zero blocchi del generatore applicati. |
| **Invarianti R5.2.2** | Cache hit a budget `64` esaurito, determinismo seed, `totalScore === null`, namespace `v1\|` / `v2\|interval\|`, Backup V2 round-trip | Tutti preservati integralmente. |

---

## 15. Raccomandazione conclusiva dell'Architect

Si raccomanda di **NON procedere direttamente all'implementazione né all'ampliamento del catalogo**, ma di chiudere nell'ordine:

1. **Decisione utente sulle questioni aperte OQ-1 … OQ-6** (in particolare contratto multi-cardio, semantica `interval` non valutabile sotto D2, policy `for_time` e fairness Pareto cross-cardinalità).
2. **Separata verifica del punto ancora aperto su `R5.2.2-E1`** (Snapshot-First con `variantId` assente e `name` corrispondente al catalogo), così da evitare sovrapposizioni con il workstream `MCP`.
3. **Avvio ordinato da `MCP-0` → `MCP-1` → `MCP-2` → `MCP-3`**, tenendo `MCP-4` (D3) bloccata finché i parametri completi di progressione storica (OQ-8) non siano approvati esplicitamente, e valutando l'ampliamento del catalogo solo dopo aver osservato la resa reale del motore con il catalogo esistente (tenendo conto del dato critico: **0 funzionali `secondi` eligibili sotto D1-A** in `interval`).

---

## Appendice — Riepilogo verifiche read-only eseguite

- **Comando diagnostico TypeScript:** eseguito al termine della stesura (riferito nel report finale di consegna).
- **Controlli `npx tsx -e` in sola lettura:** inventario `INITIAL_EXERCISE_VARIANTS` (`101` varianti) e raccolte WOD (`NAVY_SEAL_WORKOUTS` `18`, `CROSSFIT_BENCHMARK_WODS` `46`, `ALL_CROSSFIT_WODS` `64`).
- **Stato modifiche:** solo creazione del presente file `docs/audit/METCON-MOVEMENT-COUNT-DURATION-ARCHITECTURAL-AUDIT.md`. Nessun file di codice, test, tipo, configurazione, catalogo, persistenza o UI è stato modificato.

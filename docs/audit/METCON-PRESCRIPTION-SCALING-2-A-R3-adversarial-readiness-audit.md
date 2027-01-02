# IRONTRACK — METCON-PRESCRIPTION-SCALING
## Fase M.PS-2-A-R3 — Adversarial Algorithm Readiness Audit

**Data:** 2 gennaio 2027  
**Repository di riferimento:** `mrmontymc/diariopalestra` (`main`)  
**Modalità:** STRICT READ-ONLY — Audit tecnico avversariale di prontezza implementativa  
**Documenti riesaminati:**
- `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-algorithm-design-and-calibration-audit.md` (`M.PS-2-A`)
- `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-R1-algorithm-design-review-report.md` (`M.PS-2-A-R1`)
- `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-R2-specification-closure-report.md` (`M.PS-2-A-R2`)

**Stato Git / Branch verificato:** **Non determinabile in questo workspace** — `.git` assente (`/app/applet` restituisce `fatal: not a git repository (or any of the parent directories): .git`). Nessun hash di commit o diff Git è verificabile.  
**Test applicativi eseguiti:** **Nessuno** (fase strettamente read-only). Sono stati eseguiti unicamente script read-only `npx tsx -e` sui dati reali di `INITIAL_EXERCISE_VARIANTS` e sulle regole/formule di `R2` per riprodurre e falsificare numericamente i casi limite.  
**Modifiche al codice, test, tipi, catalogo, `intervalEngine.ts`, contratti `M.PS-1-R1`, `METCON_GENERATOR_RULES_VERSION = '2.3.0'` o report precedenti:** **Nessuna.**

---

## 1. Sintesi esecutiva e verdetto globale

### Verdetto globale: **NOT READY per avviare integralmente `M.PS-2-B` così come specificato in `R2`**

`M.PS-2-A-R2` risolve efficacemente due incoerenze macroscopiche di `R1` (la formulazione a 4 livelli di `power_sprint + EMOM` e il buco `(480, 540)` s in `FOR TIME`) e verifica correttamente il catalogo reale (`101` varianti, `96` prescrizioni, `0` disallineamenti estremi su `metri`/`secondi`, `10/96` collisioni).

Tuttavia, una revisione avversariale diretta sul pseudocodice di `R2 §6` e sul codice reale dimostra che **la specifica `R2` non è ancora chiusa per un'implementazione priva di interpretazioni arbitrarie**, né per il nucleo completo né tantomeno per le sottofasi successive (`FOR TIME`, `EMOM`, `INTERVAL`):

1. **Tre `BLOCKER` algoritmici / di contratto dimostrati sul codice reale:**
   - **`ADV-01` (`EMOM` — divisibilità intera mancante):** `R2 §6` (righe `310-312`) divide `totalDurationSec` per `emomIntervalSec * stationsCount` (`alternating_station`) o `emomIntervalSec` (`all_movements`) **senza** verificare che il quoziente sia un intero positivo. `validateMetconPrescriptionContext()` (`src/utils/metconPrescriptionSpec.ts:967-986`) verifica solo `> 0`. Caso minimo: `totalDurationSec = 600, emomIntervalSec = 60, N = 4` → `structuralRounds = 2.5`, violando `validateMetconPrescriptionResultInvariants()` (`metconPrescriptionSpec.ts:1278-1286`).
   - **`ADV-02` (Esplosione combinatoria multi-stazione in `EMOM all_movements` e `INTERVAL`):** `R2` non definisce alcun algoritmo polinomiale (DP o greedy/water-filling) per il solver congiunto su `k <= 6` stazioni `'secondi'`. Sulle `6` prescrizioni `'secondi'` reali più ampie in `INITIAL_EXERCISE_VARIANTS`, il prodotto cartesiano ingenuo vale **`840.821.184`** tuple (`step = 5s`) e **`11.098.407.635.716`** (`1,11×10^13`, `step = 1s`).
   - **`ADV-03` (Saturazione silente fino a `RUNTIME_MAX_TUPLES = 2400` senza consumare il budget `64`):** in `src/utils/metconGenerator.ts:1290`, `validationBudget.used` (`max 64`, riga `126`) viene incrementato **solo** quando viene eseguita `validateGeneratedMetcon()`. Gli scarti precoci di assemblaggio (`metconGenerator.ts:2157-2165`, `2715-2739`) restituiscono `consumedValidationAttempt: false`, lasciando `validationBudget.rejected` invariato e permettendo al ciclo di iterare fino a tutte le **`2400`** tuple (`metconGenerator.ts:304`).
2. **Incompletezza sostanziale di 9 funzioni richiamate nel pseudocodice `R2 §6`:** solo `2` componenti concettuali sono vicine alla prontezza con guardrails; **`solveIndependentOrCappedSum()` e `solveIntervalExactWithBandFallback()` non hanno alcun corpo algoritmico definito in `R2`**, e le altre hanno lacune esplicite di precedenza, fallback o mappatura campi (v. §3).
3. **Anomalia di monotonicità in `FOR TIME` (`R2 §4.3`):** la verifica esaustiva sulla tabella `F1/F2/F3` mostra **`32` combinazioni `(profilo, intensità, N)`** (assumendo `isHighVolumeCyclicOrDense = (N >= 4)`) in cui `structuralRounds` **cresce al crescere di `timeCapSec`**, con **salti discontinui di `+2` round** nel passaggio `480s → 481s` (`F1 → F2`) e crescita `F2 → F3` per `power_sprint (N=1,2)` e `unspecified (N=1..4)` (v. §4).
4. **Sovrapposizioni `DoseBand` (`C1`) fino all'ancora della banda adiacente:** `short_explosive` (`high = 0.28`) tocca esattamente `anchorRatio` di `compact_low` (`0.28`), e `moderate_sustainable` (`high = 0.55`) tocca esattamente `anchorRatio` di `balanced_central` (`0.55`). Non è un errore matematico, ma costituisce una **`OPEN DECISION`** di progettazione da confermare esplicitamente prima di approvare `C1` (v. §6).
5. **Nessuna auto-approvazione:** tutti i parametri **Categoria C (`C1..C9`)**, inclusi `C1` (`DoseBand`) e `C2` (griglie pratiche), restano rigorosamente **`PENDING`** e non approvati da questo audit.

---

## 2. Verifica file, stato Git e perimetro read-only

| Elemento verificato | Evidenza diretta | Stato |
|---|---|---|
| Stato Git / branch / commit | `git` restituisce `fatal: not a git repository (or any of the parent directories): .git` | **Non determinabile (`NO_GIT`)** |
| Report precedenti (`M.PS-2-A`, `R1`, `R2`) | `R2` letto integralmente (`458` righe, `53.841` byte); `R1` e `2-A` riesaminati tramite i riferimenti incrociati e verifiche dirette sui sorgenti | Verificato (invariato) |
| `src/utils/metconPrescriptionSpec.ts` | Ispezionati: `buildRule` / matrice `5×4` (`148-260`), `validateMetconPrescriptionContext()` (`880-1020`), `validateMetconPrescriptionResultInvariants()` (`1234-1545`) | Verificato |
| `src/utils/metconGenerator.ts` | Ispezionati: costanti (`124-127`, `302-304`), `validationBudget.used++` (`1290`), gestione `!assembled.ok` (`2157-2165`), `FOR TIME` `3/4/5` (`2704-2713`), `EMOM` failure (`2715-2739`) | Verificato |
| `src/utils/metconTiming.ts` | Ispezionato `evaluateEmomTemporalFeasibility()` (`788-860`, conferma `intervalSec / safeMovements.length` alla riga `849` in floating-point senza `Math.floor`) | Verificato |
| `src/utils/metconIntervalComposer.ts` | Ispezionato `UNIT_PRIORITY_BY_MODE` (`150-165`), `composeIntervalSequence()` e chiamate `1045`/`1056` | Verificato |
| `src/utils/metconCatalog.ts` | `requiresEvenRepCount`, `isPrescriptionParityValid` usati direttamente in `npx tsx -e` e richiamati da `metconPrescriptionSpec.ts:1523-1534` | Verificato |
| `src/data/defaultVariants.ts` | Conteggio reale via `npx tsx -e` su `v.metconMetadata.prescriptions`: `101` varianti, `96` prescrizioni (`ripetizioni: 60`, `metri: 14`, `secondi: 15`, `calorie: 7`) | Verificato |
| Test applicativi (`npm test`, ecc.) | **Non eseguiti** (audit strettamente read-only; nessun file applicativo modificato) | Dichiarato esplicitamente |

---

## 3. Audit completo delle 9 funzioni di `R2 §6`

Di seguito l'audit avversariale di **tutte e 9** le funzioni richiamate nel pseudocodice `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-R2-specification-closure-report.md:253-360`.

### 3.1 `resolveStationUnitsAndParity(context, rule)` (`R2:267`)
- **Input / Output attesi:** `(context: MetconPrescriptionContext, rule: MetconProfileFormatPrescriptionRule) -> StationMeta[]` (con `chosenUnit`, `range`, `evenParityRequired`, `requiresTechnicalGuardrail`, griglia/step preferito).
- **Vincoli obbligatori:** unità scelta presente in `mov.availablePrescriptions`; zero conversioni `rep/cal/m <-> secondi`; `evenParityRequired = requiresEvenRepCount(mov.laterality, chosenUnit)` (coerente con `metconPrescriptionSpec.ts:1523-1528`); `range.min > 0 && range.min <= range.max`.
- **Algoritmo deterministico in `R2`:** **NON definito.** Manca completamente la tabella di precedenza tra:
  1. `intervalOptions.prescriptionUnitMode` (`timed_if_available`, `prescription_only`, `timed_only` — `metconIntervalComposer.ts:150-165`);
  2. `rule.unitPreferenceHint` (`favor_cyclic_distance_or_calories`, `favor_timed_seconds_when_available`, `favor_reps_for_resistance`, `natural_movement_unit` — es. `metconPrescriptionSpec.ts:190`);
  3. modalità `EMOM` / `cardio` vs `functional`;
  4. priorità tra `calorie` e `metri` quando entrambe disponibili (es. `air_bike`/`vogatore_metcon`);
  5. definizione booleana esatta di `st.requiresTechnicalGuardrail` (`R2:284`).
- **Casi limite:** movimento multi-unità senza `'secondi'` in `INTERVAL timed_only`; variante con sola unità `'ripetizioni'` ma `rule.unitPreferenceHint === 'favor_cyclic_distance_or_calories'`; movimento `unilateral`/`alternating` in unità `'metri'` o `'secondi'` (`evenParityRequired` deve essere `false`, non `true`).
- **Errori e fallback:** `R2` non specifica se una stazione priva di unità compatibile con `timed_only` restituisca `incompatible` direttamente da questa funzione o via lista `issues`.
- **Test necessari:** test di precedenza per tutti i `4` `unitPreferenceHint` × `3` `prescriptionUnitMode` × formati `amrap/for_time/emom/interval`; test assenza conversioni; test `evenParityRequired` su tutte le combinazioni `(laterality, unit)`.
- **Stato:** **`OPEN DECISION`** *(dipendenza funzionale bloccante per `M.PS-2-B` completo e per tutte le sottofasi).*

### 3.2 `pickNearestValidInBand(st, band, targetRatio, mode)` (`R2:286`)
- **Input / Output attesi:** `(st: StationMeta, band: DoseBand, targetRatio: number, mode: 'preferred_then_fallback' | ...) -> number`.
- **Vincoli obbligatori:** risultato dentro `[minEff, maxEff]`; intero se `'ripetizioni'`; pari `>= 2` se `evenParityRequired`; se `minEff === maxEff` restituire quell'unico valore; tie-breaker al valore valido minore (`R2:211-214`).
- **Algoritmo deterministico in `R2`:** **Parziale.** Mancano:
  1. definizione della firma e di tutte le varianti di `mode` (citato solo `'preferred_then_fallback'`);
  2. definizione del comportamento quando `C_band` (i punti su griglia **dentro** `[minEff + span*lowRatio, minEff + span*highRatio]`) è vuoto ma `[minEff, maxEff]` ha punti validi: `R2:124` dice *"include il punto valido in `[minEff, maxEff]` più vicino a `targetValueRaw`"*, ma **non** specifica se prima si prova il fallback griglia `50 -> 25 -> 20 -> 10 -> 5 -> 1` **dentro la banda** oppure si esce subito dalla banda mantenendo la griglia preferita! Le due scelte producono output diversi (es. `metri [15, 30]` con `short_explosive` o `secondi [37, 42]`).
  3. tolleranza floating-point (`EPS`) nel confronto di equidistanza (`Math.abs(d1 - d2) <= EPS`) per evitare errori binari IEEE-754 (es. `0.28 * 100`, `0.15 * 60`).
- **Casi limite:** `range.min === range.max` non allineato alla griglia (es. `37s`); `evenParityRequired` su range `[11, 13]` (un solo pari: `12`); range dispari senza alcun pari valido (es. `[3, 3]` o `[5, 5]` — difetto di input, deve essere intercettato fail-closed); `targetRatio` fuori `[lowRatio, highRatio]` per arrotondamento float.
- **Errori e fallback:** manca la specifica esplicita del diagnostic emesso quando `C_band` è vuoto e avviene l'uscita/fallback.
- **Test necessari:** test `min === max`, test `C_band === []` con griglia preferita vs fallback `1`, test parità pari su range stretti `[11, 13]`/`[10, 12]`, test tie-break IEEE-754 (`13.0`, `22.5`, `27.5`), test custom `[152, 158]m` e `[37, 42]s`.
- **Stato:** **`READY WITH GUARDRAILS`** *(logica chiara nei principi, da fissare ordine `fallback griglia vs uscita banda`, `EPS` e `mode` enum prima di scrivere il codice).*

### 3.3 `resolveIntraBandTargetRatio(band, flags)` (`R2:281-285`)
- **Input / Output attesi:** `(band: DoseBand, flags: { isLongWindow: boolean; stationsCount: number; isTechnical: boolean }) -> number`.
- **Vincoli obbligatori:** output `r` deve soddisfare `band.lowRatio <= r <= band.highRatio`; invariante per `AMRAP <= 960s` (`16'`, opzione `A1`).
- **Algoritmo deterministico in `R2`:** **Parziale / non specificato.** `R2` descrive solo qualitativamente *"sposta `targetRatio` verso `lowRatio` rimanendo dentro la banda"* (`R2:399`, `C3`), ma **non** fornisce la formula esatta: quanto si sposta per ciascun flag (`isLongWindow`, `stationsCount >= 4`, `isTechnical`)? Cosa succede se sono attivi tutti e `3` contemporaneamente? È `lowRatio`, `(lowRatio + anchorRatio) / 2`, o un interpolatore pesato?
- **Casi limite:** `isLongWindow === false` ma `stationsCount === 6`; `stationsCount === 4` con `isTechnical === true`; `16' < windowDurationSec < 20'` (`961s..1199s` — **buco non esplicitato** in `C3`: `invariato <= 960s`, `sposta >= 1200s`, cosa succede a `1080s` = `18'`?!).
- **Errori e fallback:** nessuno specificato per flag contrastanti o per la fascia intermedia `(960, 1200)` s.
- **Test necessari:** test di confine su `960s`, `1080s`, `1200s`; test combinazione `2^3 = 8` stati booleani `(isLongWindow, N>=4, isTechnical)`; assert invariante `lowRatio <= r <= highRatio`.
- **Stato:** **`OPEN DECISION`** *(dipende da `C3` e `C8`, oltre al gap `(960, 1200)` s).*

### 3.4 `solveIndependentOrCappedSum(stationsMeta, band, targetRatio, perRoundTimedCap, issues)` (`R2:306`)
- **Input / Output attesi:** `(stationsMeta: StationMeta[], band: DoseBand, targetRatio: number, perRoundTimedCap: number | null, issues: Issue[]) -> number[]`.
- **Vincoli obbligatori:** se `perRoundTimedCap !== null` e $T = \{i : \text{chosenUnit}_i = \text{'secondi'}\} \neq \emptyset$, allora $\sum_{i \in T} q_i \le \text{perRoundTimedCap}$ (oltre a `min_i <= q_i <= max_i` e parità). Le stazioni **non `'secondi'`** non partecipano al vincolo somma.
- **Algoritmo deterministico in `R2`:** **Completamente ASSENTE.** `R2` la invoca alla riga `306` senza fornire nemmeno uno schema di allocazione quando $\sum_{i \in T} q_i^{\text{init}} > \text{perRoundTimedCap}$:
  - si riduce proporzionalmente, round-robin, partendo dalla stazione con deviazione relativa maggiore o dall'indice `N-1`?
  - si rispetta prima `C_band` (Anello 1) e poi si rilassa a `[minEff, maxEff]` (Anello 2)?
  - quale `code` di `compatibilityIssue` viene aggiunto quando Anello 2 si attiva (`band_relaxed_for_exact_timing` o un codice distinto per `FOR TIME`)?
  - si riducono i `secondi` sulla griglia `5s` con fallback `1s`?
- **Casi limite:** `T = []` (tutte non `'secondi'`); misto `T` e non-`T` (`k` su `N` in `'secondi'`); `sum(min_i) <= perRoundTimedCap` ma `sum(grid_5s_ceil(min_i)) > perRoundTimedCap` (richiede fallback `1s`, altrimenti falso `incompatible`!); `k = 6` stazioni `'secondi'` (prodotto cartesiano vietato, v. §7).
- **Errori e fallback:** non specificato se la funzione può restituire `null` o lanciare errore se `sum(min_i) > perRoundTimedCap`.
- **Test necessari:** test misto timed/non-timed, test `T=[]`, test riduzione `perRoundTimedCap` che richiede Anello 2 e fallback `1s`, test determinismo e anti-asimmetria su `k=2..6`, test `sum(q_i) <= perRoundTimedCap` con riduzione di `candidateR`.
- **Stato:** **`BLOCKER`** *(corpo algoritmico assente in `R2`; non implementabile senza scelte arbitrarie).*

### 3.5 `solveEmomWithSeparatedMargin(stationsMeta, context, band, perStationRuntimeCap, emomIntervalSec, emomMode, issues)` (`R2:327-329`)
- **Input / Output attesi:** `(stationsMeta, context, band, perStationRuntimeCap, emomIntervalSec, emomMode, issues) -> number[]`.
- **Vincoli obbligatori:**
  - `alternating_station`: `q_i <= emomIntervalSec` su tutte le stazioni `'secondi'`;
  - `all_movements`: `q_i <= Math.floor(emomIntervalSec / N)` **e** $\sum_{i \in T} q_i \le \text{emomIntervalSec}$ su tutte le stazioni `'secondi'`.
  - `residualRestSec === 0` valido aritmeticamente (`prescribed_with_warnings`, mai `incompatible`).
- **Algoritmo deterministico in `R2`:** **Parziale.** Definito solo il caso singolo `power_sprint + alternating_station` (`Alternativa 1`, `R2:86-107`). Mancano:
  1. algoritmo **polinomiale** (non cartesiano) per ripartire il budget in `all_movements` quando ci sono `k = 2..6` stazioni `'secondi'`;
  2. comportamento di `power_sprint` in modalità **`all_movements`** (si applica `floor(slot * 0.50)` allo slot intero o alla singola quota `perStationRuntimeCap`, oppure non si applica?);
  3. gestione del `residualRestSec < marginEuristico` **non `power_sprint`** (`C6`: `>= 10s` su `60s`, `>= 5s` su `30s`, ma **non** specifica le soglie su `45s`, `90s`, `120s`!);
  4. gestione della griglia quando `perStationRuntimeCap` non è multiplo di `5s` (`22s`, `11s`, `7s` — v. §5);
  5. controllo di **divisibilità intera di `structuralRounds`** nel chiamante (`R2:310-312` — **BUG `ADV-01`**!).
- **Casi limite:** `emomIntervalSec = 45, N = 2` (`perStationRuntimeCap = 22s`); `emomIntervalSec = 45, N = 4` (`perStationRuntimeCap = 11s < min 20s` di tutto il catalogo reale → `incompatible`); `power_sprint` + `slot = 30s` (`slotCap = 15s < 20s`); `residualRestSec = 0s` (`3 × 20s = 60s`); misto `secondi` + `ripetizioni`.
- **Errori e fallback:** manca la codifica esatta per `heuristic_margin_not_met` vs `heuristic_profile_margin_not_met` (nel testo `R2` compaiono entrambi i nomi: riga `76` usa `heuristic_profile_margin_not_met`, riga `101`/`186`/`229` usa `heuristic_margin_not_met`!).
- **Test necessari:** test divisibilità intera `structuralRounds`, test `45s` con `N=2/4/6`, test `30/60/90/120s` `power_sprint` sia `alternating` sia `all_movements`, test `S-14` (`3×20s=60s` warning non bloccante), test non-timed `N>=4` (`S-06`), test `partially_evaluable`.
- **Stato:** **`BLOCKER`** *(per `ADV-01` divisibilità, assenza solver `all_movements` polinomiale e incongruenza nomi warning / regole `C5`/`C6`/`C7`).*

### 3.6 `resolveDeterministicForTimeRounds(fascia, context, stationsMeta)` (`R2:292`)
- **Input / Output attesi:** `(fascia: 'F1' | 'F2' | 'F3', context: MetconPrescriptionContext, stationsMeta: StationMeta[]) -> number` (`>= 1`).
- **Vincoli obbligatori:** funzione totale su `timeCapSec > 0`, deterministica, indipendente da tempi/velocità inventate, coerente con `profileId === null` e con `effectiveIntensity.status === 'unspecified'`.
- **Algoritmo deterministico in `R2`:** **Parziale e con anomalie strutturali.**
  1. **Anomalia monotonicità (`ADV-04`):** dettagliata in §4 (in `32` casi i round *aumentano* col cap, con salti `+2` tra `480s` e `481s`).
  2. **Raggruppamento profili non esplicitato:** `R2 §4.3` separa solo `power_sprint` dal resto, senza confermare esplicitamente che `aerobic_endurance`, `glycolytic_conditioning`, `muscle_endurance`, `mixed_modal` e `profileId === null` condividano esattamente la stessa colonna.
  3. **Definizione `isHighVolumeCyclicOrDense`:** `R2:154` controlla `m.chosenUnit === 'metri' && m.max >= 500`, ma **non** chiarisce se la stessa flag valga quando un esercizio di corsa (`corsa_libera`) è stato assegnato in `'secondi'` anziché `'metri'`.
- **Casi limite:** `timeCapSec = 480` vs `481`; `N = 1` vs `N = 6`; `profileId = null` con `intensity = 'peak'`; `power_sprint` con `N = 2` vs `N = 3` in `F3`.
- **Errori e fallback:** `R2` non gestisce esplicitamente l'eventuale `targetRounds` esplicito utente se mai presente; inoltre la riduzione di `candidateR` in `R2:301-303` verifica `candidateR * minTimedSum > timeCapSec` **solo** usando `min_i`, poi `solveIndependentOrCappedSum()` gestisce `floor(timeCapSec / R)` — manca l'esplicitazione del caso in cui `timeCapSec = 100s` e `minTimedSum = 40s` → `R=2` ok (`40 <= 50`), vs `minTimedSum = 55s` → `R=1`.
- **Test necessari:** test esaustivo sui `3` confini `480/481/900/901`, `N=1..6`, tutti i `5` profili + `null`, `4` stati intensità (`controlled`, `unspecified`, `challenging`, `peak`), invariante `cap=1200` === `cap=2100` === `cap=3600`, `minTimedSum > timeCapSec`.
- **Stato:** **`OPEN DECISION`** *(dipende da `C4` e dalla risoluzione dell'anomalia di monotonicità `ADV-04`).*

### 3.7 `solveIntervalExactWithBandFallback(stationsMeta, timeWindow, intervalOptions, band, issues)` (`R2:337`)
- **Input / Output attesi:** `(stationsMeta, timeWindow, intervalOptions, band, issues) -> { ok: true; rounds: number; quantities: number[] } | { ok: false; reasons: string[] }`.
- **Vincoli obbligatori:** rispetto esatto di `buildIntervalExecutionPlan()` (`src/utils/intervalEngine.ts:350-387`) per tutti i `restMode` (`none`, `after_each_station`, `between_rounds`, `both`) e `includeFinalRest`; rispetto `repeatMode` (`per_station` vs `full_sequence`); nessuna assunzione di `rest` nascosti; zero esplosione cartesiana.
- **Algoritmo deterministico in `R2`:** **Completamente ASSENTE.** Non specifica:
  1. intervallo ammissibile $[R_{\min}, R_{\max}]$ per la ricerca dei round `R`;
  2. gestione di `desiredDurationSec === null` (es. `rounds` espliciti utente o `timeCapSec` in `INTERVAL`);
  3. gestione di `intervalOptions === null` o malformato — **nota critica verificata nel codice:** `validateMetconPrescriptionContext()` (`src/utils/metconPrescriptionSpec.ts:987-1010`) **NON valida affatto `context.intervalOptions`!** (controlla solo `desiredDurationSec` e `timeCapSec`!);
  4. algoritmo polinomiale per trovare $(w_0, \dots, w_{k-1})$ tale che $\sum w_i = W_{\text{round}}(R)$ dentro `C_band` (Anello 1) e poi dentro `[minEff, maxEff]` (Anello 2) minimizzando la chiave lessicografica di `R2:214`;
  5. gestione del caso misto (`partially_evaluable`) con `desiredDurationSec` non-null (deve dichiarare `incompatible` o usare fallback non-temporizzato?).
- **Casi limite:** `repeatMode: 'per_station'`, `after_each_station` con `includeFinalRest === true` vs `false`, `between_rounds` con `R=1` (`0` recuperi), `desiredDurationSec` che richiede `step = 1s`, `N = 6` stazioni `'secondi'` ampie.
- **Errori e fallback:** solo `return buildIncompatibleResult('interval', solved.reasons)` senza definire l'elenco dei `reasons` canonici.
- **Test necessari:** test di equivalenza esatta contro `buildIntervalExecutionPlan()` su tutti i `4` `restMode` × `includeFinalRest` × `2` `repeatMode`; test `N = 6` su range ampi con budget tempo bounded; test validazione `intervalOptions`.
- **Stato:** **`BLOCKER`** *(rinviato a `M.PS-3`, ma la funzione non ha specifica implementabile in `R2`; inoltre va colmata la lacuna di validazione `intervalOptions` in `metconPrescriptionSpec.ts` o nel caller).*

### 3.8 `computeDeterministicClockDuration(context, structuralRounds, chosenQuantities)` (`R2:351`)
- **Input / Output attesi:** `(context, structuralRounds: number, chosenQuantities: number[]) -> number` (`> 0`).
- **Vincoli obbligatori:** invocata **solo** quando `temporalEvaluability === 'evaluable'` (`EMOM` o `INTERVAL` con tutte stazioni `'secondi'`). Mai chiamata per `AMRAP` o `FOR TIME`.
- **Algoritmo deterministico in `R2`:** **Corpo omesso in `R2 §6`.** Per `EMOM` deve restituire `context.timeWindow.totalDurationSec` (dopo verifica di integrità `structuralRounds` intero, v. `ADV-01`); per `INTERVAL` **non** deve reimplementare la formula ma delegare direttamente a `buildIntervalExecutionPlan()` in `src/utils/intervalEngine.ts` così da evitare derive rispetto all'orologio runtime.
- **Casi limite:** `EMOM` con `totalDurationSec` non multiplo di `emomIntervalSec`; `INTERVAL` `between_rounds` con `R = 1`.
- **Errori e fallback:** non definiti in `R2` (es. assert `> 0` e coerenza con `desiredDurationSec` se presente).
- **Test necessari:** uguaglianza esatta con `tryComputeEmomTiming().totalDurationSec` (`EMOM`) e `buildIntervalExecutionPlan().totalDurationSec` (`INTERVAL`).
- **Stato:** **`READY WITH GUARDRAILS`** *(contratto banale e univoco se si delega ai motori esistenti `metconTiming.ts` e `intervalEngine.ts`, evitando reimplementazioni).*

### 3.9 `assemblePrescriptionResult(payload)` (`R2:354-357`)
- **Input / Output attesi:** assembla `MetconPrescriptionResult` completo e chiama `validateMetconPrescriptionResultInvariants(result, context.movements)` (`metconPrescriptionSpec.ts:1234-1544`).
- **Vincoli obbligatori:** `stations.length === sharedStationBudget.stationsCount === context.movements.length`; `allocatedWindowSec` non-null solo su `'secondi'` (`metconPrescriptionSpec.ts:1476-1486`); `arithmeticVerificationKind === 'exact_seconds_sum'` consentito solo se `temporalEvaluability === 'evaluable'` e formato `!== 'amrap'` (`metconPrescriptionSpec.ts:1413-1429`).
- **Algoritmo deterministico in `R2`:** **Parziale.** Mancano:
  1. mappatura esatta dei campi di `sharedStationBudget` (`slotWindowSec`, `perStationNominalWindowSec`, `arithmeticVerificationKind`), `allocatedWindowSec`, `appliedTechnicalGuardrail`, `stationShareScope`;
  2. regola di precedenza di `result.status` tra `'prescribed'`, `'prescribed_with_warnings'` e `'incompatible'` (quali `severity` in `issues` fanno scattare `'prescribed_with_warnings'`? Solo `'warning'` o anche `'info'`?);
  3. **Edge case critico su contesto invalido (`ADV-05`):** alla riga `R2:256`, quando `!validCtx.ok` (es. `context.movements.length === 0` oppure `7`), il pseudocodice restituisce `buildIncompatibleResult(context.format, validCtx.diagnostics)`. Ma `validateMetconPrescriptionResultInvariants()` (`metconPrescriptionSpec.ts:1247-1272`) **impone** `1 <= stations.length <= 6` e `sharedStationBudget.stationsCount >= 1`! Quindi un `MetconPrescriptionResult` costruito su `0` o `7` movimenti **non può** soddisfare il validatore d'invarianti corrente: occorre un contratto esplicito (es. `buildIncompatibleResult` non chiama l'invariante per errori strutturali di input, oppure il motore restituisce un discriminated union `{ ok: false, diagnostics }` prima di costruire `MetconPrescriptionResult`).
- **Casi limite:** `movements.length === 0`; `movements.length === 7`; `issues` contenenti solo `severity: 'info'` (`band_relaxed_for_exact_timing`); `FOR TIME` misto `'secondi' + 'ripetizioni'` (che `arithmeticVerificationKind` dichiarare?).
- **Errori e fallback:** manca la specifica esatta di `buildIncompatibleResult()`.
- **Test necessari:** test su `0` e `7` movimenti; test precedenza `status` con `info` vs `warning`; test invarianti completi `M.PS-1-R1` su tutti i `4` formati.
- **Stato:** **`READY WITH GUARDRAILS`** *(definire mappatura esatta campi, precedenza `status`, e contratto per input invalidi `N=0` / `N>6` prima di implementare `M.PS-2-B`).*

---

## 4. Audit specifico `FOR TIME`

Verifica esaustiva della tabella `R2 §4.3` sui cap `[360, 480, 500, 510, 540, 900, 960, 2100]`, per `N = 1..6`, `power_sprint` vs `other / profileId: null`, e tutte le intensità (`controlled`, `unspecified`, `challenging`, `peak`):

### 4.1 Copertura e partizione
- `360s`, `480s` → **`F1`** (`0 < cap <= 480`).
- `500s`, `510s`, `540s`, `900s` → **`F2`** (`480 < cap <= 900`). **Il gap `(480, 540)` di `R1` è effettivamente chiuso.**
- `960s`, `2100s` → **`F3`** (`cap > 900`).
- Confermata invarianza per `cap > 900s`: `960s`, `1200s`, `2100s`, `3600s` danno tutti lo stesso `structuralRounds`.

### 4.2 Anomalia di monotonicità e salti discontinui (`ADV-04`)
Applicando fedelmente la tabella `R2:156-160` (con `isHighVolumeCyclicOrDense = (N >= 4)`), **ben `32` combinazioni `(profilo, intensità, N)`** presentano un **aumento** di `structuralRounds` al crescere del `timeCapSec`, inclusi **salti discontinui di `+2` round** a `480s → 481s`:

| Profilo / Intensità | `N` | `F1 (<=480s)` | `F2 (481..900s)` | `F3 (>900s)` | Discontinuità osservata |
|---|---|---|---|---|---|
| `power_sprint` (tutte le intensità) | `1, 2` | `2` | `2` | **`3`** | **`+1` da `F2` a `F3`** (cresce col cap!) |
| `other/null`, `controlled` | `1..6` | `2` | **`3`** | `3` | `+1` da `F1` a `F2` |
| `other/null`, `unspecified` | `1..3` | `3` | `3` | **`4`** | **`+1` da `F2` a `F3`** |
| `other/null`, `unspecified` | `4` | `2` | **`3`** | **`4`** | `+1` poi ancora `+1` |
| `other/null`, `challenging` | `4` | **`2`** | **`4`** | `4` | **Salto `+2` a `480s → 481s`!** |
| `other/null`, `challenging` | `5, 6` | `2` | **`3`** | **`4`** | `+1` poi ancora `+1` |
| `other/null`, `peak` | `1..3` | **`3`** | **`5`** | `5` | **Salto `+2` a `480s → 481s`!** |
| `other/null`, `peak` | `4..6` | **`2`** | **`4`** | `4` | **Salto `+2` a `480s → 481s`!** |

*Valutazione tecnica:* in programmazione `FOR TIME`, far crescere i round passando da `8'` a `10'` può avere senso come *euristica strutturale* (più cap consente più giri), ma **contraddice** l'affermazione testuale di `R2:162` (*"zero crescita proporzionale con `timeCapSec`"*) se non si chiarisce che si tratta di *scelta a gradini non-lineare*, **e** il salto netto di **`+2` round** da `480s` (`8'00"`) a `481s` (`8'01"`) — ad es. `peak, N=3: 3 → 5 giri` per 1 secondo di cap! — è una discontinuità eccessiva che richiede revisione o esplicita accettazione utente in `C4`.

### 4.3 Altri vincoli `FOR TIME` verificati
- **Lower bound aritmetico `R * sum(q_i) <= timeCapSec` su sole stazioni `'secondi'`:** corretto (`R2:297-305`), ma manca il corpo di `solveIndependentOrCappedSum()` per assegnare `q_i` senza eccedere `perRoundTimedCap = Math.floor(timeCapSec / R)`.
- **Riduzione di `R`:** il ciclo `while (candidateR > 1 && candidateR * minTimedSum > timeCapSec)` (`R2:301-303`) termina sicuramente, ma non emette alcun `compatibilityIssue` / riga di `rationale` che tracci la riduzione automatica di `R`!
- **`profileId: null` e `intensity: null/unspecified`:** `R2:162` conferma il fallback alla colonna `effectiveIntensity`, ma non elenca esplicitamente i `4` profili diversi da `power_sprint`.
- **Preservazione `not_evaluable`:** verificato coerente (`R2:346-349`) sia per stazioni miste sia per sole non-`'secondi'` sia per tutte `'secondi'` (`prescribedDurationSec: null`, `estimatedDurationSec: null`).

---

## 5. Audit specifico `EMOM`

### 5.1 Bug bloccante di divisibilità intera (`ADV-01`)
In `R2:310-312`:
```ts
structuralRounds = emomMode === 'alternating_station'
  ? totalDurationSec / (emomIntervalSec * context.stationsCount)
  : totalDurationSec / emomIntervalSec;
```
Mentre `validateMetconPrescriptionContext()` (`src/utils/metconPrescriptionSpec.ts:967-986`) controlla **soltanto** che `emomIntervalSec` e `totalDurationSec` siano finiti e `> 0`.
- **Controesempio reale:** `emomMode = 'alternating_station'`, `totalDurationSec = 600` (`10'`), `emomIntervalSec = 60`, `stationsCount = 4` → `structuralRounds = 600 / 240 = 2.5`.
- **Controesempio 2:** `emomMode = 'all_movements'`, `totalDurationSec = 660` (`11'`), `emomIntervalSec = 45` → `structuralRounds = 14.6667`.
- **Conseguenza:** fallimento diretto di `validateMetconPrescriptionResultInvariants()` (`metconPrescriptionSpec.ts:1278-1286`: richiede `Number.isInteger(result.structuralRounds) && result.structuralRounds >= 1`).

### 5.2 Slot `intervalSec / N` non divisibili (verifica esaustiva su `[30, 45, 60, 90, 120]s`, `N = 1..6`)
`evaluateEmomTemporalFeasibility()` (`src/utils/metconTiming.ts:849`) calcola `intervalSec / safeMovements.length` in floating-point esatto. `R2:315` usa `Math.floor(emomIntervalSec / N)`, che è **strettamente sicuro** (`q_i <= floor <= exact` per `q_i` intero). Tuttavia emergono casi critici con la griglia `step = 5s` e con `min >= 20s` del catalogo reale:

| `emomIntervalSec` | `N` | `intervalSec / N` esatto | `floor` | Compatibilità con catalogo reale `'secondi'` (`min >= 20s`, `max_min = 45s`) |
|---|---|---|---|---|
| `30s` | `4` | `7.5s` | `7s` | **`incompatible`** (`7s < 20s`) |
| `45s` | `2` | `22.5s` | **`22s`** | Compatibile solo per `min = 20s` (`20s` ok su `5s`, `22s` richiederebbe fallback `1s`; `sum = 40s`, `rest = 5s`) |
| `45s` | `4` | `11.25s` | `11s` | **`incompatible`** (`11s < 20s`) |
| `45s` | `6` | `7.5s` | `7s` | **`incompatible`** (`7s < 20s`) |
| `90s` | `4` | `22.5s` | **`22s`** | Come `45/2`: `20s` ok, `22s` solo via `step = 1s`; `4×20s = 80s`, `rest = 10s` |
| `60s` | `1..6` | `60, 30, 20, 15, 12, 10` | identici | Esatti interi; `N >= 4` → `incompatible` su catalogo reale `'secondi'` |
| `120s` | `1..6` | `120, 60, 40, 30, 24, 20` | identici | Esatti interi; tutti compatibili con `min = 20s` |

### 5.3 Altri punti `EMOM` verificati
- **Doppio vincolo `all_movements`:** confermato allineamento `q_i <= intervalSec / N` **e** `sum <= intervalSec` rispetto a `metconTiming.ts:849` e test P0 `B3/B5`.
- **Margine residuo nullo (`residualRestSec === 0`):** correttamente trattato come **`prescribed_with_warnings`**, mai `incompatible`. Da uniformare il codice warning (`heuristic_profile_margin_not_met` vs `heuristic_margin_not_met` citati entrambi in `R2`).
- **`power_sprint` su `[30, 45, 60, 90, 120]s`:** `Alternativa 1` (`R2 §4.1`) è aritmeticamente corretta in `alternating_station`, ma **non specifica** il comportamento in `all_movements` (es. `slot = 60s, N = 2`, `perStationRuntimeCap = 30s`: `floor(slot * 0.50)` applicato a `60s` darebbe `30s` lasciando `0s` di recupero! Deve applicarsi a `perStationRuntimeCap` oppure restare non applicabile senza decisione esplicita).
- **Unità non-timed e miste:** corretta classificazione `not_evaluable` / `partially_evaluable`; `prescribedDurationSec: null`. Su `all_movements` non-timed con `N >= 4` in `<= 60s`, resta aperta la scelta `C7` (`prescribed_with_warnings` vs veto UX).

---

## 6. Audit `DoseBand` (`C1`) e quantizzazione (`C2`)

### 6.1 Verifica sovrapposizioni `DoseBand` (`C1` — `PENDING`, NON approvata)
Calcolo esatto delle sovrapposizioni tra bande adiacenti proposte in `R2:397`:

| Coppia di bande adiacenti | `high_1` | `low_2` | `anchor_2` | Sovrapposizione (`high_1 - low_2`) | `high_1 >= anchor_2`? |
|---|---|---|---|---|---|
| `short_explosive [0.00, 0.15, 0.28]` ↔ `compact_low [0.15, 0.28, 0.40]` | `0.28` | `0.15` | `0.28` | **`0.13`** | **SÌ (`high_1 === anchor_2`)** |
| `compact_low [0.15, 0.28, 0.40]` ↔ `moderate_sustainable [0.30, 0.42, 0.55]` | `0.40` | `0.30` | `0.42` | `0.10` | No (`0.40 < 0.42`) |
| `moderate_sustainable [0.30, 0.42, 0.55]` ↔ `balanced_central [0.42, 0.55, 0.68]` | `0.55` | `0.42` | `0.55` | **`0.13`** | **SÌ (`high_1 === anchor_2`)** |
| `balanced_central [0.42, 0.55, 0.68]` ↔ `moderate_high_density [0.58, 0.72, 0.85]` | `0.68` | `0.58` | `0.72` | `0.10` | No (`0.68 < 0.72`) |

- **Impatto:** in due coppie su quattro, **l'Anello 1** (ricerca *nella* banda) consente a una banda inferiore (`short_explosive` o `moderate_sustainable`) di emettere esattamente l'**ancora nominale** della banda superiore adiacente (`0.28` o `0.55`). Non viola nessuna regola matematica, ma è un compromesso di programmazione da accettare (o restringere) esplicitamente in **`C1`**.

### 6.2 Verifica catalogo reale (`96` prescrizioni) e griglie (`C2` — `PENDING`, NON approvata)
Script read-only `npx tsx -e` confermato su `INITIAL_EXERCISE_VARIANTS`:
- `101` varianti totali, **`96` prescrizioni** (`ripetizioni: 60`, `metri: 14`, `secondi: 15`, `calorie: 7`).
- **`0` disallineamenti** di estremi su `metri` (`5/20/50m`) e `secondi` (`5s`).
- **`86/96`** prescrizioni producono `5` valori distinti sulle `5` ancore `[0.15, 0.28, 0.42, 0.55, 0.72]`; esattamente **`10/96`** collidono:
  - `EVEN` (`5`): `renegade_row [8,20] -> [10,12,14,14,16]`, `affondi_indietro_manubri [10,20] -> [12,12,14,16,18]`, `camminata_affondi [12,24] -> [14,16,18,18,20]`, `kb_snatch [8,20] -> [10,12,14,14,16]`, `renegade_row_db [8,18] -> [10,10,12,14,16]`.
  - Range stretti `ripetizioni` (`3`): `goblet_squat_pausa [6,12] -> [7,8,9,9,10]`, `man_makers_db [4,10] -> [5,6,7,7,8]`, `muscle_up [2,8] -> [3,4,5,5,6]`.
  - Range stretti `metri` (`2`): `camminata_affondi [15,30] -> [15,20,20,25,25]`, `walking_lunges_db [15,30] -> [15,20,20,25,25]`.

### 6.3 Separazione epistemica e rischi residui
- **Matematica del catalogo (certa):** estremi `[min, max]`, interi per `ripetizioni`, parità pari `>= 2` su `unilateral`/`alternating`, collisioni inevitabili su `10/96` range.
- **Preferenza di programmazione (euristica da approvare — Cat. C):** ancore `[0.15, 0.28, 0.42, 0.55, 0.72]`, ampiezza bande, griglie `5s` e `5/20/50m`, tie-break al minore.
- **Fisiologia non dimostrata (ESCLUSA):** le **`86/96`** differenziazioni **non** dimostrano che `14` vs `16` rep o `25s` vs `30s` siano fisiologicamente ottimali o percettivamente distinti.
- **Gap su range custom/degeneri:** manca in `R2` il comportamento esplicito quando `evenParityRequired === true` e `[min, max]` contiene `0` pari (es. `[5, 5]`), e manca la scelta tra *"fallback griglia intra-banda"* vs *"uscita immediata dalla banda"*.

---

## 7. Audit del costo computazionale e interazione budget `2400` / `64`

### 7.1 Complessità per modulo e dimostrazione di esplosione cartesiana (`ADV-02`)
Verifica diretta via `npx tsx -e` sulle `8` prescrizioni `'secondi'` reali più ampie di `INITIAL_EXERCISE_VARIANTS`:
- `corsa_libera [45..360]`: `n5 = 64`, `n1 = 316`
- `vogatore_metcon`, `tapis_roulant`, `tapis_salita_camminata [30..180]`: `n5 = 31`, `n1 = 151` ciascuna
- `air_bike`, `skierg`, `curved_treadmill`, `air_runner [20..120]`: `n5 = 21`, `n1 = 101` ciascuna

| Caso | Dimensione spazio ricerca ingenuo (prodotto cartesiano) | Valutazione runtime |
|---|---|---|
| Singola stazione (`pickNearestValidInBand`) | `O(span / step)` (max `316` passi a `step=1`) | Trascurabile |
| `EMOM all_movements` / `INTERVAL` (`6` stazioni `[20..120]`, `step=5s`) | `21^6 =` **`85.766.121`** tuple | **Inaccettabile / blocco browser** |
| `EMOM all_movements` / `INTERVAL` (`6` stazioni `[20..120]`, `step=1s`) | `101^6 =` **`1.061.520.150.601`** (`1,06×10^12`) tuple | **Inaccettabile / hang certo** |
| Top-6 più ampie reali (`step=5s`) | `64 × 31^3 × 21^2 =` **`840.821.184`** tuple | **Inaccettabile / OOM-hang** |
| Top-6 più ampie reali (`step=1s`) | `316 × 151^3 × 101^2 =` **`11.098.407.635.716`** (`1,11×10^13`) tuple | **Inaccettabile / hang certo** |

**Soluzione obbligatoria prima dell'implementazione di `EMOM all_movements` / `INTERVAL`:**
- **Proibire esplicitamente la ricerca cartesiana.**
- Adottare un algoritmo polinomiale esatto (**programmazione dinamica limitata sulla somma residua**, `O(N · S · maxCand)` dove `S <= 120s` per `EMOM` e `S <= 2100s` per `INTERVAL`) oppure **proiezione proporzionale + riparazione a coordinate deterministica** (con verifica di ottimalità / bound locale), documentando la scelta per `M.PS-2-C3` e `M.PS-3`.

### 7.2 Interazione con `RUNTIME_MAX_TUPLES = 2400` e `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (`ADV-03`)
Nel codice reale di `src/utils/metconGenerator.ts`:
- `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (riga `126`) viene incrementato **solo** inside `validateCandidateWithGlobalBudget()` (riga `1290`), dopo la chiamata a `validateGeneratedMetcon()`.
- `RUNTIME_MAX_TUPLES = 2400` (riga `304`) limita il numero totale di tuple candidate iterate dal ciclo.
- Quando l'assemblaggio fallisce **prima** di `validateGeneratedMetcon()` (es. `metconGenerator.ts:2715-2739`, piano EMOM mancante o invalido), restituisce **`consumedValidationAttempt: false`**, e alla riga `2158` `validationBudget.rejected` **non viene incrementato**.
- **Conseguenza:** se nella futura integrazione (`M.PS-2-C1/C2/C3`) il motore di prescrizione restituisce `status: 'incompatible'` con `consumedValidationAttempt: false`, il generatore può invocare `prescribeMetconComposition()` fino a **`2.400` volte** sullo stesso pool senza consumare nemmeno `1` tentativo del budget `64` — trasformando errori di fattibilità in iterazione silente (e con un eventuale solver costoso, in forte latenza UI).
- **Mitigazione richiesta:** (1) prefiltrare in `prefilterBuildableCandidates()` le impossibilità aritmetiche certe prima della generazione di tuple (`min_i > cap` o `sum(min_i) > intervalSec`), (2) fissare un tetto e un contatore esplicito per rigetti di prescrizione (separato o raccordato al budget `64`, senza falsificare le metriche di validazione esistenti).

---

## 8. Tabella finale dei verdetti (`READY` | `READY WITH GUARDRAILS` | `OPEN DECISION` | `BLOCKER`)

| ID | Problema | Evidenza nel codice o nella specifica | Conseguenza | Soluzione raccomandata | Fase di risoluzione |
|---|---|---|---|---|---|
| **ADV-01** | `EMOM`: calcolo `structuralRounds` senza check di divisibilità intera | `R2:310-312`; `metconPrescriptionSpec.ts:967-986` controlla solo `> 0`; `metconPrescriptionSpec.ts:1278-1286` esige intero `>= 1` | `600/(60*4) = 2.5` o `660/45 = 14.67` produce invariante violato / crash runtime | Aggiungere controllo `totalDurationSec % denom === 0` (`incompatible` con codice esplicito se fallisce) nel motore `EMOM` (e valutare guardrail nel validatore di contesto) | Prima di `M.PS-2-C3` (meglio chiarire subito in chiusura pre-`2-B`) |
| **ADV-02** | Esplosione combinatoria multi-stazione (`EMOM all_movements` e `INTERVAL`) | `R2` omette solver non-cartesiano; verifica `npx tsx -e` su top-6 `'secondi'` reali: **`840.821.184`** (`5s`) e **`1,11×10^13`** (`1s`) tuple | Blocco/hang browser su `N = 4..6` stazioni `'secondi'` | Specificare DP limitata sulla somma (o proiezione + coordinate repair deterministica) vietando enumerazione cartesiana | Prima di `M.PS-2-C3` e `M.PS-3` |
| **ADV-03** | Interazione `2400` / `64`: fallimenti pre-validazione non consumano budget | `metconGenerator.ts:126, 304, 1290, 2157-2165, 2715-2739` (`consumedValidationAttempt: false`) | Fino a `2.400` chiamate `prescribeMetconComposition()` silenti senza toccare `validationBudget.used` | Prefilter aritmetico in `prefilterBuildableCandidates()` + contatore/tetto esplicito per rigetti di prescrizione | Prima di `M.PS-2-C1/C2/C3` |
| **ADV-04** | `FOR TIME`: `32` casi di crescita round col cap e salti `+2` a `480s → 481s` | Verifica esaustiva tabella `R2:156-160` (`peak N=3: 3→5`, `challenging N=4: 2→4`, `power_sprint N=1,2: F2=2→F3=3`) | Contraddice claim `"zero crescita"` e introduce gradini bruschi di `+2` round per `1s` di cap | Rivedere e rendere liscia la tabella `F1/F2/F3` o approvare esplicitamente i salti in `C4`; esplicitare `4` profili + `profileId: null` e gestione corsa in `'secondi'` | **`C4`** / prima di `M.PS-2-C2` |
| **ADV-05** | `buildIncompatibleResult` su input invalido (`N=0` o `N>6`) incompatibile con `validateMetconPrescriptionResultInvariants()` | `R2:256` vs `metconPrescriptionSpec.ts:1247-1272` (`1 <= stations.length <= 6`) | Impossibile restituire `MetconPrescriptionResult` che passi l'invariante quando `movements` ha `0` o `7` elementi | Dichiarare contratto esplicito (discriminated union pre-result `{ ok: false, diagnostics }` oppure esenzione documentata dell'invariante su input invalido) | Prima di `M.PS-2-B` |
| **ADV-06** | `solveIndependentOrCappedSum()` non specificata | `R2:306` la richiama senza algoritmo di allocazione, gestione fallback `1s`, ni `code` diagnostic per Anello 2 | Implementazione arbitraria di `FOR TIME` con `'secondi'` | Specificare algoritmo deterministico di riduzione + fallback `1s` + codici warning + tracciamento riduzione `R` | Prima di `M.PS-2-C2` |
| **ADV-07** | `solveIntervalExactWithBandFallback()` non specificata + `intervalOptions` non validato | `R2:337` omette `[R_min, R_max]`, `restMode`, `repeatMode`, `desiredDurationSec=null`; `metconPrescriptionSpec.ts:987-1010` ignora `intervalOptions` | Non implementabile senza assunzioni nascoste; rischio input invalidi in `INTERVAL` | Specificare contratto completo e delegare validazione/calcolo a `intervalEngine.ts` in `M.PS-3` | `M.PS-3` |
| **ADV-08** | `resolveStationUnitsAndParity()` priva di precedenza unica | `R2:267` vs `metconIntervalComposer.ts:150-165` e `metconPrescriptionSpec.ts:190` | Scelta ambigua dell'unità su varianti multi-unità (es. `calorie` vs `metri` vs `secondi`) | Fissare tabella di precedenza totale `(format, prescriptionUnitMode, unitPreferenceHint, unitDisponibili)` + definizione booleana `requiresTechnicalGuardrail` | Prima di `M.PS-2-B` |
| **ADV-09** | `DoseBand` `C1`: `high1 === anchor2` in 2 coppie su 4 (`0.28`, `0.55`) | `R2:397` verificato numericamente (`overlap = 0.13` su entrambe le coppie) | Banda inferiore può emettere l'ancora nominale della banda superiore in Anello 1 | Conferma esplicita utente in `C1` (accettare `0.13` vs restringere bande) | **`C1`** / prima di `M.PS-2-B` |
| **ADV-10** | `pickNearestValidInBand()`: ordine fallback griglia vs uscita banda + `EPS` non definiti | `R2:124` vs `R2:204-209` | Output differenti su range stretti/custom e potenziali jitter floating-point | Fissare ordine unico (consigliato: fallback griglia intra-banda prima di uscire), `EPS = 1e-9` e tipi `mode` | Prima di `M.PS-2-B` (core quantizzazione) |
| **ADV-11** | `resolveIntraBandTargetRatio()`: formula non esplicita e gap `(960, 1200)` s | `R2:281-285` e `R2:399` (`C3`: `<= 960s` vs `>= 1200s`) | Comportamento indefinito per `AMRAP 17'–19'` e combinazione multi-flag | Fissare soglia singola (`<= 960s` vs `> 960s` oppure `>= 1200s`) e formula chiusa per i 3 flag | **`C3` + `C8`** / prima di `M.PS-2-C1` |
| **ADV-12** | `EMOM`: nomi warning incoerenti (`heuristic_margin_not_met` vs `heuristic_profile_margin_not_met`), `power_sprint` in `all_movements`, soglie `C6` per `45/90/120s` | `R2:76` vs `R2:101, 186, 229`; `R2:402` (`C6`) | Incoerenza diagnostica e ambiguità applicativa fuori da `60s`/`alternating` | Unificare enum `code`, precisare `power_sprint` su `all_movements` e tabellare `C6` per tutti gli slot `[30, 45, 60, 90, 120]s` | **`C5` + `C6` + `C7`** / prima di `M.PS-2-C3` |
| **ADV-13** | `computeDeterministicClockDuration()` corpo omesso | `R2:351` | Rischio divergenza da `intervalEngine.ts` / `metconTiming.ts` | Delegare obbligatoriamente a `buildIntervalExecutionPlan()` (`INTERVAL`) e `totalDurationSec` verificato (`EMOM`) | Prima di `M.PS-2-C3` / `M.PS-3` |
| **ADV-14** | `assemblePrescriptionResult()` privo di tabella campi e precedenza `status` | `R2:354-357` | Ambiguità su `info` vs `warning` per `'prescribed_with_warnings'` e campi `sharedStationBudget` | Tabellare mapping campi + regola `hasWarningSeverity => 'prescribed_with_warnings'` | Prima di `M.PS-2-B` |
| **ADV-15** | Non-divisibilità `intervalSec / N` con `step = 5s` (`45/2 -> 22`, `90/4 -> 22`, `45/4 -> 11`) | `metconTiming.ts:849` vs `R2:315` e verifica `npx tsx -e` | Safe (`floor <= exact`), ma su range futuri `[22..60]` `step=5s` perderebbe il massimo ammissibile `22s` | Confermare obbligo fallback `1s` quando `perStationRuntimeCap % 5 !== 0` | `M.PS-2-B` / `M.PS-2-C3` |
| **ADV-16** | `C2` (griglie pratiche) e parità `evenParityRequired` su range degeneri `[5, 5]` | `R2:200-209`, `R2:398` | Errori se un range custom non contiene alcun pari valido | Fail-closed in validazione input; `C2` resta `PENDING` | **`C2`** / prima di `M.PS-2-B` |
| **ADV-17** | Assenza `.git` nel workspace | `git` → `not a git repository` | Tracciabilità revisioni solo per path/contenuto file | Segnalare in ogni audit finché non si opera in repo Git completo | Operativo / esterno |
| **ADV-18** | Integrità contratti `M.PS-1-R1`, matrice `5×4`, `0` disallineamenti catalogo reale, `10/96` collisioni verificate | `metconPrescriptionSpec.ts`, `defaultVariants.ts` | Baseline contrattuale e dati catalogo solidi | Mantenere invariati | **`READY`** |

---

## 9. Conclusione sulla roadmap

Tra le tre opzioni possibili richieste dall'audit:

1. **Avviare subito il nucleo puro completo `M.PS-2-B`:** **NO (`NOT READY`).** Le voci `C1` e `C2` non sono approvate e permangono lacune di specifica bloccanti per il core (`ADV-05`, `ADV-08`, `ADV-10`, `ADV-14`).
2. **Avviare subito *solo* il micro-strato di quantizzazione/parità privo di parametri numerici non approvati:** **Tecnicamente possibile solo come opzione intermedia minima**, se l'utente desidera anticipare utility pure a zero-parametri (`getValidQuantizedCandidates`, `pickNearestWithTieBreakSmaller`, check `evenParityRequired` / `min === max`) completamente disaccoppiate da `C1`, `C2` e dai solver dei formati. Non costituisce però `M.PS-2-B` completo.
3. **Richiedere un ultimo step breve e mirato di chiusura specifica (`M.PS-2-A-R4` / Addendum pre-`2-B`) prima di `M.PS-2-B`:** **RACCOMANDATO.**

### Perimetro minimo di chiusura raccomandato prima di autorizzare `M.PS-2-B`
1. Approvazione esplicita utente su **`C1`** (inclusa la decisione su `high1 === anchor2` in `ADV-09`) e **`C2`** (griglie + fallback).
2. Fissare i `4` contratti mancanti del core:
   - `ADV-05`: ritorno fail-closed su input invalidi (`N=0`, `N>6`) compatibile con `validateMetconPrescriptionResultInvariants()`.
   - `ADV-08`: tabella di precedenza totale di `resolveStationUnitsAndParity()` + definizione `requiresTechnicalGuardrail`.
   - `ADV-10`: ordine fallback griglia vs uscita banda + `EPS`.
   - `ADV-14`: mapping campi `MetconPrescriptionResult` e precedenza `status` (`info` vs `warning`).
3. Confermare le specifiche di protezione per le sottofasi successive (non necessarie per scrivere le sole utility di `M.PS-2-B`, ma **obbligatorie** prima di `C1/C2/C3`/`M.PS-3`): `ADV-01` (divisibilità `EMOM`), `ADV-02` (solver polinomiale non-cartesiano), `ADV-03` (budget `2400`/`64` + prefilter), `ADV-04` (tabella `FOR TIME` `C4`), `ADV-06` (`solveIndependentOrCappedSum`), `ADV-07` (`INTERVAL`), `ADV-11` (`C3`/`C8`), `ADV-12` (`C5`/`C6`/`C7`).

---

## 10. Conferma esplicita read-only e STOP OBBLIGATORIO

- **File creato (unico):** `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-R3-adversarial-readiness-audit.md`.
- **File applicativi, test, tipi, catalogo, `intervalEngine.ts`, contratti `M.PS-1-R1`, configurazioni, persistenza e report precedenti modificati:** **Nessuno.**
- **Parametri `C1..C9` auto-approvati:** **Nessuno** — restano tutti **`PENDING`**.
- **Test applicativi eseguiti:** **Nessuno** (solo script read-only `npx tsx -e`).
- **Stato Git:** `.git` assente nel workspace (`/app/applet`) — branch/commit non verificabili.

**STOP OBBLIGATORIO — Fase `M.PS-2-A-R3` completata in modalità STRICT READ-ONLY. In attesa di revisione indipendente e delle decisioni esplicite dell'utente prima di qualsiasi implementazione (`M.PS-2-B` o eventuale chiusura mirata).**

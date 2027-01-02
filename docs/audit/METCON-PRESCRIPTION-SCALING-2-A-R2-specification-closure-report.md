# IRONTRACK — METCON-PRESCRIPTION-SCALING
## Fase M.PS-2-A-R2 — Algorithm Specification Closure & Implementation Readiness

**Data:** 2 gennaio 2027  
**Repository di riferimento:** `mrmontymc/diariopalestra` (`main`)  
**Modalità:** STRICT READ-ONLY — Chiusura delle incoerenze residue e specifica algoritmica pronta per l'implementazione  
**Documenti riesaminati:** `M.PS-2-A` (`docs/audit/METCON-PRESCRIPTION-SCALING-2-A-algorithm-design-and-calibration-audit.md`) e `M.PS-2-A-R1` (`docs/audit/METCON-PRESCRIPTION-SCALING-2-A-R1-algorithm-design-review-report.md`)  
**Stato Git / Branch verificato:** **Non determinabile in questo workspace** — l'esecuzione read-only di `git rev-parse --abbrev-ref HEAD && git rev-parse HEAD && git status -s` ha restituito `fatal: not a git repository (or any of the parent directories): .git`. Nessun commit è quindi leggibile né è stato creato.  
**Test applicativi eseguiti:** **Nessuno** (fase esclusivamente documentale read-only). Sono stati eseguiti unicamente script read-only `npx tsx -e` di verifica aritmetica sul catalogo `INITIAL_EXERCISE_VARIANTS` e sulle formule proposte.

---

## 1. Sintesi esecutiva

`M.PS-2-A-R2` chiude le incoerenze residue di `M.PS-2-A-R1` e consolida una specifica algoritmica **priva di contraddizioni interne, deterministica e verificabile** per il futuro modulo puro `src/utils/metconPrescriptionEngine.ts`, mantenendo invariati i contratti `M.PS-1`/`M.PS-1-R1`, la matrice congelata `5×4`, `intervalEngine.ts` e la versione generatore `2.3.0`.

Cinque chiusure chiave rispetto a `R1`:

1. **Risoluzione della contraddizione `power_sprint` + `EMOM`:** dimostrata formalmente la discrepanza tra ancora `0.15` su range grezzo (`35s` su `air_bike [20..120s]`), tetto `50%` slot (`30s` su `60s`) e target narrativo `20–25s`. Confrontate **tre alternative numericamente verificate** su tutti gli intervalli `[30, 45, 60, 90, 120]s`, raccomandando l'**Alternativa 1 (re-scaling della `DoseBand` dentro `[min, effectiveMax]` con `slotCap` esplicito come euristica di profilo separata dal vincolo aritmetico)**, senza introdurre coefficienti fisiologici né costanti extra non necessarie.
2. **Chiusura del buco in `FOR TIME`:** corretta la lacuna `(480, 540)` s presente in `R1` definendo una **partizione totale, esaustiva e disgiunta** di ogni `timeCapSec > 0` (`F1: (0, 480]`, `F2: (480, 900]`, `F3: (900, +∞)`) e una procedura deterministica a 3 livelli completamente disaccoppiata da velocità/tempi inventati.
3. **Semantica formale e non ambigua delle `DoseBand`:** definiti rigorosamente `lowRatio`, `anchorRatio`, `highRatio`, `targetPosition`, ricerca discreta, gestione delle **`10/96` collisioni reali** verificate su `INITIAL_EXERCISE_VARIANTS` (con tie-breaker deterministico all'intero minore, coerente con `snapToNearestEvenInBounds` in `metconCatalog.ts`) e preservazione logica `unspecified !== challenging` sulla matrice `5×4` invariata.
4. **Riconferma diretta su codice dei vincoli `EMOM` e degli offset reali di file:** verificato che `evaluateEmomTemporalFeasibility()` (`metconTiming.ts:788-1102`) impone sia $\sum q_i \le \text{intervalSec}$ sia $q_i \le \text{intervalSec} / N$ in `all_movements` (`B3 Caso 2`, `B5 Scenario B/C`), e corretto il riferimento riga di `composeIntervalSequence()` (`metconIntervalComposer.ts:656`, non `1030`, che chiama `selectPrescriptionRange` alla riga `1045` e `selectDeterministicPrescriptionValue` alla `1056`).
5. **Piano implementativo incrementale senza ambiguità:** la matrice **A/B/C/D** identifica esattamente quali decisioni **bloccano `M.PS-2-B`** e quali sono rinviabili alle sottofasi (`AMRAP`, `FOR TIME`, `EMOM`), a `M.PS-3` (`INTERVAL`) o a `M.PS-4` (`loadGuidance` qualitativa).

---

## 2. File effettivamente ispezionati

Tutti i riferimenti tecnici presenti in questo documento sono stati verificati direttamente nel codice corrente:

| File | Aree verificate | Note / Riferimenti esatti |
|---|---|---|
| `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-algorithm-design-and-calibration-audit.md` | Specifica originale `B+C`, `DoseBand`, `S-01..S-15`, `§8` | Riferimento storico riesaminato |
| `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-R1-algorithm-design-review-report.md` | Correzioni `R1`, `FOR TIME`, `EMOM`, `DoseBand`, `Matrice C` | Oggetto di chiusura in `R2` |
| `src/types/metconEngine.ts` | Contratti `M.PS-1` (`650-1021`): `MetconEffectiveIntensityState`, `MetconPrescriptionContext`, `MetconPrescriptionResult`, `MetconPrescriptionDoseBand` | Invariati |
| `src/utils/metconPrescriptionSpec.ts` | Matrice `5×4`, `UNSPECIFIED_PROFILE_FORMAT_BASELINE`, `validateMetconPrescriptionContext()`, `validateMetconPrescriptionResultInvariants()` (`1-1545`) | Verificata unicità e copertura `24/24` celle |
| `src/utils/metconTiming.ts` | `resolveExactEmomPlansForDuration()` (`218-322`), `evaluateEmomTemporalFeasibility()` (`788-1102`), `evaluateContinuousTemporalFeasibility()` (`1110-1184`), `evaluateWorkRestCharacterFormatCoherence()` (`1194+`) | Confermati vincoli `q_i <= intervalSec / N`, `sum <= intervalSec`, `residualRestSec === 0` valido |
| `src/utils/metconDurationPolicy.ts` | `METCON_PROTOCOL_DURATION_POLICY` (`68-161`), `METCON_INITIAL_MAX_DURATION_MIN = 35` (`216`) | `2100s` confermato solo come ceiling iniziale |
| `src/utils/metconCandidateAdapter.ts` | `computeEffectiveEmomMovementWindowSec()` (`148-190`), `scalePrescriptionForDuration()` (`204-260`) | Baseline legacy `0.5`, offset `±0.20` |
| `src/utils/metconGenerator.ts` | `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (`125`), `prefilterBuildableCandidates()` (`1433-1465`), `assembleAndValidateCandidate()` (`2644-2755`) | `FOR TIME` usa `rounds = 3/4/5` hardcodati alle righe `2704-2713` |
| `src/utils/metconIntervalComposer.ts` | `selectPrescriptionRange()` (`314`), `selectDeterministicPrescriptionValue()` (`328`), `composeIntervalSequence()` (`656`, chiamate `1045`/`1056`) | Corretto riferimento riga riportato in `M.PS-2-A` |
| `src/utils/intervalEngine.ts` | `buildIntervalExecutionPlan()` (`350-387` e contesto `D(R)`) | Confermati `between_rounds` senza rest finale, `after_each_station` con `includeFinalRest === true` |
| `src/utils/metconDomainContracts.ts` | `resolveEffectiveIncludeFinalRest()` (`1-250`) | Confermato |
| `src/utils/metconCatalog.ts` | `requiresEvenRepCount`, `getEvenIntegersInRange`, `isPrescriptionParityValid`, `snapToNearestEvenInBounds` (`150-300`) | Tie-break verso l'intero pari minore confermato |
| `src/tests/metconProtocolTimingP0.test.ts` | `A1..A4` (`39-260`), `B2..B5` (`400-785`), `C1..C5` (`787-971`), `D1` (`973-1022`) | Verificate tutte le asserzioni P0 rilevanti |
| `src/tests/metconCandidateAdapter.test.ts` | `scalePrescriptionForDuration`, determinismo, `interval` (`1-959`) | Verificato |
| `src/data/defaultVariants.ts` | Verifica read-only via `npx tsx -e` su tutte le `101` varianti / `96` prescrizioni | `14` `metri`, `15` `secondi`, `7` `calorie`, `60` `ripetizioni` |

---

## 3. Correzioni rispetto a M.PS-2-A-R1

| Punto in `M.PS-2-A-R1` | Limite / incoerenza residua trovata | Chiusura definitiva in `M.PS-2-A-R2` |
|---|---|---|
| **`power_sprint + EMOM` (`§5.3`, `§8 S-07`, `§10 Cat. C #1 e #5`)** | Coesistevano tre numeri non riconciliati: `20–25s` (obiettivo narrativo `S-07`), `<= 50%` slot (`30s` su `60s`, `45s` su `90s`, `60s` su `120s`), `anchor = 0.15` su `[20..120]` (`35s`), più un'ulteriore costante opzionale `0.08` non giustificata. Inoltre non era definito il caso `slot = 30s` dove `min = 20s > 15s`. | Formalizzati 4 livelli distinti (`DoseBand`, modulazione di profilo, margine operativo, limite aritmetico runtime), confrontate **3 alternative esatte** su `[30, 45, 60, 90, 120]s`, eliminato `0.08` dalla proposta raccomandata (bastano `0.15`/`0.28` re-scalati su `[min, effectiveMax]`) e specificato `slot = 30s` come `evaluable` con `prescribed_with_warnings` (`heuristic_margin_not_met`). |
| **Intervallo scoperto `FOR TIME` (`§3.2`, `§10 Cat. C #3`)** | Le fasce erano `<= 480s`, `540..900s`, `> 900s`, lasciando scoperto **`(480, 540)` s** (es. `8.5' = 510s` o `500s`). Mancava una regola totale per `N = 1..6`, `profileId = null` e `intensity = unspecified`. | Partizione **esaustiva e disgiunta** di `(0, +∞)`: `F1 = (0, 480]`, `F2 = (480, 900]`, `F3 = (900, +∞)`. Funzione totale deterministica definita esplicitamente in tabella e pseudocodice (§5 e §8). |
| **Quantizzazione & estremi del catalogo (`§7.1`)** | `R1` segnalava correttamente i problemi di `100m`, `25m`, `2 cal`, ma non aveva ancora verificato tutte le `96` prescrizioni contro la nuova griglia proposta (`5m/20m/50m`, `5s`, `1 cal`). | Verifica esaustiva eseguita su tutte le `101` varianti / `96` prescrizioni: **`0` disallineamenti di estremi** su tutte le `14` varianti `metri` e su tutte le `15` varianti `secondi`; conteggio esatto delle collisioni su ancore = **`10/96`** prescrizioni. |
| **Tie-breaker e collisioni `DoseBand` (`§5.2`, `§7.2`)** | Segnalava le collisioni su range stretti ma non formalizzava il tie-breaker unico né la regola contro l'attribuzione di significati fittizi a quantità uguali. | Tie-breaker unico fissato: **intero valido minore** (coerente con `snapToNearestEvenInBounds`), con regola esplicita che due configurazioni producenti la stessa quantità hanno **medesimo valore prescrittivo** (cambia solo il contesto di tracciatura `baselineKind` / `rationale`, mai il significato della dose). |
| **Riferimento riga `metconIntervalComposer.ts` (`M.PS-2-A` ripreso in `R1`)** | `composeIntervalSequence()` era indicata a righe `1030-1283` anziché dalla definizione alla riga `656`. | Riferimento corretto (`656`, chiamate prescrizione alle righe `1045` e `1056`). |
| **Stato bloccante Matrice C (`§10`)** | Elencava tutte le voci `Cat. C` come generiche "richiede approvazione", senza distinguere quali bloccano **`M.PS-2-B`** rispetto a `AMRAP`, `FOR TIME`, `EMOM` o `M.PS-3`. | Ogni voce `Cat. C` riporta valore proposto, motivazione, alternativa, conseguenze, stato (`PENDING`) e flag esplicito **`Blocca M.PS-2-B?`**. |
| **Stato Git** | Non esplicitato in `R1`. | Verificato direttamente: workspace privo di `.git` (`not a git repository`). Commit non determinabile. |

---

## 4. Risoluzione delle incoerenze

### 4.1 `Power Sprint` + `EMOM`: riconciliazione dei 4 livelli

Per eliminare qualsiasi ambiguità, i quattro livelli coinvolti in `power_sprint + EMOM` restano sempre separati:

1. **Limite aritmetico del runtime (Categoria A — certo e insuperabile):**
   - `alternating_station`: `q_i <= intervalSec` (altrimenti `hasHardViolations: true` in `evaluateEmomTemporalFeasibility()`).
   - `all_movements`: `q_i <= intervalSec / N` **E** `sum(q_i) <= intervalSec`.
2. **Margine operativo euristico (Categoria B/C — preferenza di programmazione, NON legge fisiologica):**
   - In `power_sprint` + `alternating_station` (solo unità `'secondi'`): tetto operativo preferito `slotCap = Math.floor(slot * 0.50)`. **Non** viene mai presentato come rapporto lavoro/recupero fisiologico ottimale né come vincolo matematico.
   - Se `range.min > slotCap` (es. `air_bike [20..120]` o `shuttle_run_metcon [20..90]` su `slot = 30s`, dove `slotCap = 15s < 20s`): il piano **non è** matematicamente incompatibile perché `20s <= 30s` (lascia `10s` residui). Se esistono piani alternativi compatibili (`45s/60s/90s`), il selettore li preferisce; se lo slot `30s` è forzato dall'utente, emette `20s` con `status: 'prescribed_with_warnings'`, `temporalEvaluability: 'evaluable'`, `prescribedDurationSec` esatto e warning `heuristic_profile_margin_not_met`.
3. **Modulazione specifica del profilo (`power_sprint`) sulla finestra effettiva:**
   - È il meccanismo che riconcilia `short_explosive` (`0.15`) con il fatto che il range grezzo di catalogo (`air_bike [20..120]`, `shuttle_run [20..90]`) include anche durate aerobiche lunghe.
4. **`DoseBand` generale (Categoria C — uniforme su tutti i profili):**
   - `short_explosive`: `[low: 0.00, anchor: 0.15, high: 0.28]`
   - `compact_low`: `[low: 0.15, anchor: 0.28, high: 0.40]`
   - *(nessun coefficiente extra `0.08` nella proposta raccomandata).*

#### Confronto tra tre alternative numericamente verificate (`air_bike [20..120]` e `shuttle_run_metcon [20..90]`)

- **Alternativa 1 — Re-scaling della `DoseBand` nel dominio effettivo `[min, effectiveMax]` con `effectiveMax = min(range.max, floor(slot * 0.50))` (RACCOMANDATA):**
  - Formula (`min <= effectiveMax`):
    $$\text{raw} = \min + (\text{effectiveMax} - \min) \cdot \text{anchorRatio}$$
    poi quantizzata a `5s` (`Math.round`, tie-break verso il basso) dentro `[min, effectiveMax]`.
  - Nessuna costante extra oltre a `0.50` (`slotCap`, Cat. C) e `0.15`/`0.28` (`DoseBand`, Cat. C).
- **Alternativa 2 — Scaling sul range grezzo `[min, max]` seguito da clamp `<= floor(slot * 0.50)`:**
  - Formula: `raw = min + (max - min) * anchorRatio`, poi `Math.floor(Math.min(raw, effectiveMax) / 5) * 5`.
  - Più semplice ma perde risoluzione su `60s` (`controlled === challenging === peak === 30s`).
- **Alternativa 3 — Nessun `slotCap = 50%`; solo `DoseBand` grezza con `peak = lowRatio (0.00)` e clamp aritmetico a `slot`:**
  - Non introduce il parametro `0.50`, ma su `slot = 60s` produce `controlled = 45s` (`15s` rest) vs `challenging = 35s` (`25s` rest) vs `peak = 20s` (`40s` rest), e su `slot = 30s` arriva a `30s` (`0s` rest) per `controlled`/`challenging` — debole rispetto all'intento `ample_recovery_margin` di `power_sprint`.

#### Tabella comparativa verificata (`air_bike [20..120s]`, identica struttura su `shuttle_run_metcon [20..90s]` salvo dove indicato)

| Slot (`s`) | `slotCap` (`50%`) | `Alternativa 1` (`re-scale`, senza `0.08`) *(raccomandata)* | `Alternativa 2` (`clamp` dopo scaling grezzo) | `Alternativa 3` (no `50%` cap, `peak = 0.00`) |
|---|---|---|---|---|
| **`30s`** | `15s < min(20)` | **`20s`** (rest `10s`) + `warning` `heuristic_margin_not_met` *(evaluable)* | **`20s`** (rest `10s`) + `warning` `heuristic_margin_not_met` *(evaluable)* | `ctrl=30s (r0)`, `chal=30s (r0)`, `peak=20s (r10)` |
| **`45s`** | `22s` (`effMax=22`) | `ctrl=20s (r25)`, `chal/peak=20s (r25)` | `ctrl=20s (r25)`, `chal/peak=20s (r25)` | `ctrl=45s (r0)` / shuttle `35s (r10)`, `chal=35s (r10)` / shuttle `30s (r15)`, `peak=20s (r25)` |
| **`60s`** | `30s` (`effMax=30`) | **`ctrl=25s (r35)`, `chal/peak=20s (r40)`** | `ctrl=30s (r30)`, `chal/peak=30s (r30)` *(collassati)* | `ctrl=45s (r15)` / shuttle `35s (r25)`, `chal=35s (r25)` / shuttle `30s (r30)`, `peak=20s (r40)` |
| **`90s`** | `45s` (`effMax=45`) | **`ctrl=25s (r65)`, `chal/peak=25s (r65)`** *(raw `27.0` vs `23.75`)* | `ctrl=45s (r45)` / shuttle `35s (r55)`, `chal/peak=35s (r55)` / shuttle `30s (r60)` | `ctrl=45s (r45)` / shuttle `35s (r55)`, `chal=35s (r55)` / shuttle `30s (r60)`, `peak=20s (r70)` |
| **`120s`** | `60s` (`effMax=60`) | **`ctrl=30s (r90)`, `chal/peak=25s (r95)`** *(raw `31.2` vs `26.0`)* | `ctrl=45s (r75)` / shuttle `35s (r85)`, `chal/peak=35s (r85)` / shuttle `30s (r90)` | `ctrl=45s (r75)` / shuttle `35s (r85)`, `chal=35s (r85)` / shuttle `30s (r90)`, `peak=20s (r100)` |

*Nota di trasparenza:* l'Alternativa 1 spiega finalmente in modo coerente da dove esce **`20–25s` su `60–90–120s`** usando le stesse ancore `0.15` / `0.28` di `DoseBand`, senza alcuna costante nascosta aggiuntiva. Se invece si desidera distinguere `peak` da `challenging` anche su `90s` (`20s` vs `25s`), tale distinzione va approvata esplicitamente in Categoria C (es. usando `lowRatio = 0.00` solo per `peak` in `power_sprint`, ottenendo `20s` su tutti gli slot `>= 45s` senza introdurre un numero nuovo come `0.08`!).

---

### 4.2 Semantica definitiva delle `DoseBand`

Ogni banda `B = { lowRatio, anchorRatio, highRatio }` soddisfa `0 <= lowRatio <= anchorRatio <= highRatio <= 1` e viene mappata su un dominio effettivo `[minEff, maxEff]` (con `minEff = range.min`, `maxEff = range.max`, salvo eventuale `slotCap` in `EMOM` `'secondi'` o `maxEff` imposto dal profilo).

1. **Significato formale dei tre parametri:**
   - `lowRatio`: bordo inferiore preferenziale della finestra di ricerca discreta associata alla banda.
   - `anchorRatio`: posizione target nominale (`targetRatio`) quando nessuna modulazione intra-banda è attiva.
   - `highRatio`: bordo superiore preferenziale della finestra di ricerca discreta associata alla banda.
2. **`targetPosition` (`effectiveTargetRatio`):**
   - Valore iniziale: `anchorRatio` della banda restituita da `rule.intensityDoseBands[level]` (se `effectiveIntensity.status === 'specified'`) oppure da `rule.unspecifiedIntensityDoseBand` (se `status === 'unspecified'`).
   - Qualsiasi modulazione euristica approvata (es. `AMRAP` lungo `>= 20'`, cardinalità `N >= 4`, guardrail tecnico) **deve restare vincolata entro `[lowRatio, highRatio]`** (regola `A1` raccomandata), così da evitare doppi sconti cumulativi fuori controllo fino a `range.min`.
   - `targetValueRaw = minEff + (maxEff - minEff) * effectiveTargetRatio`.
3. **Ricerca discreta a 2 anelli:**
   - **Anello 1 (primario — nella banda):** costruisce l'insieme discreto `C_band` dei valori validi su griglia (v. §6) compresi in `[minEff + span * lowRatio, minEff + span * highRatio]` (se `C_band` è vuoto per quantizzazione stretta, include il punto valido in `[minEff, maxEff]` più vicino a `targetValueRaw`).
   - **Anello 2 (fallback — sull'intero range effettivo):** attivato **solo** se l'Anello 1 non produce alcuna soluzione ammissibile rispetto ai vincoli aritmetici del formato (`INTERVAL desiredDurationSec`, `EMOM all_movements`, `FOR TIME` su `'secondi'`). Rilassa i limiti alla coppia `[minEff, maxEff]` emettendo `compatibilityIssue` (`code: 'band_relaxed_for_exact_timing'`, `severity: 'info' | 'warning'`) e riga esplicita in `rationale`.
   - **Esito nullo:** se neppure l'Anello 2 contiene soluzioni ammissibili, restituisce `status: 'incompatible'` con `prescribedQuantity: null`.
4. **Distinzione `unspecified` vs `challenging` sulla matrice congelata `5×4`:**
   - La matrice `5×4` resta **invariata**.
   - Quando `effectiveIntensity.status === 'unspecified'`, il motore **legge esclusivamente `rule.unspecifiedIntensityDoseBand`** e non promuove mai lo stato a `'challenging'`.
   - Nelle **`7/24` celle** in cui `unspecifiedIntensityDoseBand !== intensityDoseBands.challenging`, la differenza emerge anche sulla banda.
   - Nelle **`17/24` celle** in cui coincidono nominalmente (o nei **`10/96` range** con collisione dopo quantizzazione), la quantità numerica è legittimamente identica: il motore **non** attribuisce significati diversi al medesimo numero, ma conserva fedelmente `baselineKind: 'neutral_unspecified_baseline'` vs `'explicit'` nei metadati e nel `rationale`.
5. **Collisioni dopo quantizzazione (verifica esaustiva su `96` prescrizioni reali):**
   - Con le ancore candidate `[0.15, 0.28, 0.42, 0.55, 0.72]`, **`86/96` (`89.6%`)** prescrizioni producono `5` valori distinti; esattamente **`10/96`** presentano almeno una collisione tra fasce adiacenti:
     - `EVEN` (`ripetizioni` alternate/unilaterali, `5–7` soli valori pari): `renegade_row [8,20]`, `affondi_indietro_manubri [10,20]`, `camminata_affondi [12,24]`, `kb_snatch [8,20]`, `renegade_row_db [8,18]`.
     - Range `ripetizioni` stretti (`span = 6`): `goblet_squat_pausa [6,12]`, `man_makers_db [4,10]`, `muscle_up [2,8]`.
     - Range `metri` stretti (`4` soli punti `5m`): `camminata_affondi [15,30]`, `walking_lunges_db [15,30]`.
   - Tali collisioni sono **ineludibili per granularità del catalogo** e non giustificano né l'alterazione dei range né l'introduzione di decimali o numeri dispari su esercizi laterali.

---

### 4.3 `FOR TIME`: partizione esaustiva di `timeCapSec` e separazione in 3 livelli

Corretta la lacuna `(480, 540)` s presente in `R1`, ogni `timeCapSec` valido (`Number.isFinite(timeCapSec) && timeCapSec > 0`) ricade esattamente in **una sola** fascia:

| Fascia | Dominio `timeCapSec` (s) | Copertura (min) | Invariante di partizione |
|---|---|---|---|
| **`F1` — Cap breve** | `0 < timeCapSec <= 480` | `(0, 8]` min | Include `360s (6')`, `420s (7')`, `480s (8')` |
| **`F2` — Cap intermedio** | `480 < timeCapSec <= 900` | `(8, 15]` min | Include **`500s`, `510s (8.5')`, `540s (9')`, `600s (10')`, `720s (12')`, `900s (15')`** |
| **`F3` — Cap esteso** | `timeCapSec > 900` | `> 15` min | Include `960s`, `1200s (20')`, `1800s (30')`, `2100s (35')` e ogni cap valido superiore |

#### Procedura deterministica per `structuralRounds` (Livello 1 — *proposta euristica Categoria C*, **zero** stime temporali)

Definita la flag strutturale puramente da catalogo:
- `isHighVolumeCyclicOrDense = (stationsCount >= 4) || movements.some(m => m.chosenUnit === 'metri' && m.max >= 500)`

| Fascia `timeCapSec` | `power_sprint` *(override su incompatibile)* | `controlled` | `unspecified` (`null`) | `challenging` | `peak` |
|---|---|---|---|---|---|
| **`F1` (`0 < cap <= 480`)** | `2` | `2` | `2` se `isHighVolumeCyclicOrDense`, altrimenti `3` | `2` se `isHighVolumeCyclicOrDense`, altrimenti `3` | `2` se `isHighVolumeCyclicOrDense`, altrimenti `3` |
| **`F2` (`480 < cap <= 900`)** | `2` | `3` | `3` | `4` *(o `3` se `stationsCount >= 5`)* | `4` se `isHighVolumeCyclicOrDense`, altrimenti `5` |
| **`F3` (`cap > 900`)** | `2` *(o `3` se `N <= 2`)* | `3` | `4` *(o `3` se `stationsCount >= 5`)* | `4` | `5` *(o `4` se `isHighVolumeCyclicOrDense`)* |

*(Proprietà garantite: funzione totale su tutto `(0, +∞)`, zero sovrapposizioni, zero buchi, zero crescita proporzionale con `timeCapSec` — es. `1800s` e `3600s` producono lo stesso `structuralRounds` di `1200s`! Nota: per `profileId === null` si applica la colonna corrispondente a `effectiveIntensity`, esattamente come `UNSPECIFIED_PROFILE_FORMAT_BASELINE`.)*

#### Separazione rigorosa dei 3 livelli `FOR TIME`
1. **Livello 1 — Scelta strutturale `(structuralRounds, q_i)`:** utilizza la tabella sopra (Categoria C) + `DoseBand` (in `F1`, preferenza intra-banda sul tratto `[lowRatio, anchorRatio]` come guardia strutturale anti-volume, mai come stima di durata).
2. **Livello 2 — Verifica aritmetica:**
   - Verifica `range.min <= q_i <= range.max`, interi, parità pari, `structuralRounds >= 1`.
   - Sia $T = \{i : \text{chosenUnit}_i = \text{'secondi'}\}$.
   - Se $T \neq \emptyset$: verifica $R \cdot \sum_{i \in T} q_i \le \text{timeCapSec}$. Se violata, tenta prima riduzione discreta di `q_i` (Anello 2) e poi riduzione di `R` da `structuralRounds` fino a `1`; se anche $1 \cdot \sum_{i \in T} \min_i > \text{timeCapSec}$, restituisce **`status: 'incompatible'`** (`prescribedQuantity: null`, `temporalEvaluability: 'not_evaluable'`).
   - Se $T = \emptyset$: nessuna relazione aritmetica lega `R` e `q_i` a `timeCapSec`.
3. **Livello 3 — Valutazione temporale:**
   - Ogni volta che almeno una stazione ha `chosenUnit !== 'secondi'`: `temporalEvaluability: 'not_evaluable'`, `prescribedDurationSec: null`, `estimatedDurationSec: null`, `arithmeticVerificationKind: 'unverifiable_non_timed_units'`.
   - Anche se tutte le stazioni sono in `'secondi'`, `FOR TIME` non ha un orologio deterministico di transizione tra stazioni: `prescribedDurationSec: null` e `estimatedDurationSec: null` (il `timeCapSec` resta esclusivamente il tetto massimo, **mai** durata stimata o prescritta).

---

### 4.4 `EMOM`: allineamento integrale con `metconTiming.ts` e test P0

Verifica diretta su `src/utils/metconTiming.ts:788-1102` e `src/tests/metconProtocolTimingP0.test.ts`:

| Caso | Condizione sui dati | Esito in `evaluateEmomTemporalFeasibility()` | Esito in `metconPrescriptionEngine.ts` |
|---|---|---|---|
| **Incompatibilità matematica (`alternating_station`)** | Esiste stazione `'secondi'` con `min_i > intervalSec` | `hasHardViolations: true`, `isCertifiedFeasible: false` | **`status: 'incompatible'`**, `prescribedQuantity: null`, `temporalEvaluability: 'not_evaluable'` |
| **Incompatibilità matematica (`all_movements`)** | Esiste stazione `'secondi'` con `min_i > intervalSec / N` **OPPURE** `sum_{i in T}(min_i) > intervalSec` | `hasHardViolations: true`, `isCertifiedFeasible: false` (`B3 Caso 2`, `B5 Scenario C`) | **`status: 'incompatible'`**, `prescribedQuantity: null`, `temporalEvaluability: 'not_evaluable'` |
| **Margine residuo nullo (`all_movements`, tutte `'secondi'`)** | `q_i <= intervalSec / N` e `sum(q_i) === intervalSec` (es. `3 × 20s = 60s`, `S-14`) | `status: 'evaluable'`, `hasHardViolations: false`, `isCertifiedFeasible: true`, `intervalResidualRestSec: 0` (`B5 Scenario B`) | **NON è `incompatible`!** Preferisce piani alternativi con margine (`90s`); se `60s` è l'unico o è forzato, restituisce **`status: 'prescribed_with_warnings'`** (`heuristic_zero_residual_margin`), `temporalEvaluability: 'evaluable'`, `prescribedDurationSec: totalDurationSec` |
| **Margine operativo euristico non soddisfatto (`secondi`)** | Rispettati i limiti runtime ma `residualRestSec < marginEuristico` (es. `air_bike 20s` su `slot = 30s` in `power_sprint`) | `status: 'evaluable'`, `hasHardViolations: false`, `isCertifiedFeasible: true` | **NON è `incompatible`!** Preferisce piani migliori; se forzato, **`status: 'prescribed_with_warnings'`** (`heuristic_profile_margin_not_met`), `temporalEvaluability: 'evaluable'` |
| **Unità miste (`partially_evaluable`)** | Almeno una stazione `'secondi'` e almeno una non `'secondi'` (`B2`) | `status: 'partially_evaluable'`, `isCertifiedFeasible: false`, `hasHardViolations: false` se le sole `'secondi'` stanno entro finestra | `temporalEvaluability: 'partially_evaluable'`, `prescribedDurationSec: null`, `estimatedDurationSec: null`; i soli vincoli aritmetici certi valgono sul sottoinsieme `'secondi'` |
| **Sole unità non temporizzate (`rep/cal/m`)** | Zero stazioni `'secondi'` (`S-06`, `B2`) | `status: 'not_evaluable'`, `hasHardViolations: false`, `isCertifiedFeasible: false` | **`temporalEvaluability: 'not_evaluable'`**, `prescribedDurationSec: null`, `estimatedDurationSec: null`. Default automatico: preferisce `alternating_station`; su override esplicito `all_movements` con `N >= 4` in `<= 60s`: **`prescribed_with_warnings`** (`heuristic_all_movements_density_warning`) *(salvo approvazione esplicita in Cat. C di un veto UX non-temporale)* |

---

### 4.5 Gerarchia di ricerca discreta e quantizzazione (con tie-breaker unico)

Ordine stretto e non invertibile dei 5 livelli:

1. **Rispetto assoluto del range reale `[range.min, effectiveMax]`** (`> 0`, e se `range.min === effectiveMax` restituisce quell'unico valore senza arrotondarlo mai).
2. **Granularità nativa e parità:** interi per `'ripetizioni'`; se `evenParityRequired === true` (`unilateral` / `alternating`), solo interi pari `>= 2` in `[range.min, effectiveMax]`.
3. **Esattezza aritmetica del protocollo:** in `INTERVAL desiredDurationSec` e `EMOM` `'secondi'`, qualsiasi griglia pratica è subordinata all'esistenza di una soluzione esatta; se la griglia `5s` fallisce, è obbligatorio il fallback alla griglia **`1s`** prima di dichiarare `incompatible`.
4. **Griglia pratica preferita per unità (verificata senza perdita estremi sulle `96` prescrizioni di `INITIAL_EXERCISE_VARIANTS`):**
   - `'ripetizioni'`: `step = 1` (o `2` se `evenParityRequired`).
   - `'calorie'`: `step = 1`.
   - `'secondi'`: `step = 5`. (`0/15` varianti reali hanno estremi disallineati).
   - `'metri'`: `step = 5` se `max <= 100`; `step = 20` se `100 < max <= 250`; `step = 50` se `max > 250`. (`0/14` varianti reali hanno estremi disallineati).
5. **Fallback deterministico fino alla granularità minima (`1`):** se la griglia preferita produce `< 2` candidati su un range con `max - min > 0` (es. range custom utente), scala lungo la catena fissa:
   - `'metri'`: `50 → 25 → 20 → 10 → 5 → 1`
   - `'secondi'`: `5 → 1`
   - `'calorie'`: `1` (già minima)
   - `'ripetizioni'`: `2` (se `evenParityRequired`) oppure `1`.
   - *Nota:* gli estremi `minEff` e `maxEff` vengono sempre verificati e mai scartati se validi in caso di fallback.

**Regola unica di tie-break deterministico:**
- Distanza minima da `targetValueRaw` (`Math.abs(candidate - targetValueRaw)`).
- A parità esatta di distanza (es. `13.0` equidistante tra `12` e `14`, o `22.5` tra `20` e `25`), sceglie **il valore numericamente minore** — pienamente coerente con `snapToNearestEvenInBounds()` in `src/utils/metconCatalog.ts`.
- Nelle ricerche congiunte multi-stazione (`EMOM all_movements` / `INTERVAL`), la chiave lessicografica canonica è: `(1) inBand ? 0 : 1`, `(2) maxRelativeDeviation` (anti-asimmetria), `(3) sumSquaredNormalizedDistance`, `(4) orderedTuple` (valori crescenti dalla stazione `0` a `N-1`).
- **Coerenza semantica:** nessuna quantità numericamente identica prodotta da due bande diverse (es. `14` rep in `renegade_row`) riceve etichette fisiologiche o significati quantitativi differenti.

---

## 5. Esempi numerici verificati

Tutti i numeri sono stati riprodotti via `npx tsx -e` sui range reali di `INITIAL_EXERCISE_VARIANTS` (senza inventare velocità o carichi):

1. **`power_sprint + EMOM alternating` (`air_bike [20..120s]`, `Alternativa 1`, no `0.08`):**
   - `slot = 60s`, `effMax = min(120, 30) = 30s`:
     - `controlled` (`0.28`): `20 + 10 × 0.28 = 22.8s` → **`25s`** (`35s` recupero residuo).
     - `challenging`/`peak` (`0.15`): `20 + 10 × 0.15 = 21.5s` → **`20s`** (`40s` recupero residuo).
   - `slot = 90s`, `effMax = 45s`: `controlled`: `27.0 → 25s` (`65s` rest); `challenging`/`peak`: `23.75 → 25s` (`65s` rest).
   - `slot = 120s`, `effMax = 60s`: `controlled`: `31.2 → 30s` (`90s` rest); `challenging`/`peak`: `26.0 → 25s` (`95s` rest).
   - `slot = 30s`, `slotCap = 15s < 20s`: **`20s`** (`10s` rest) + `warning` `heuristic_margin_not_met` (`temporalEvaluability: 'evaluable'`).
2. **Range custom non allineato con griglia estetica (`fallback` §4.5):**
   - `metri [152, 158]`: `step 50 → []`, `step 25 → []`, `step 10 → []`, `step 5 → [155]` (`1 < 2`), **fallback `step 1 → [152, 153, 154, 155, 156, 157, 158]`** (`7` candidati validi, zero esclusione di estremi).
   - `secondi [37, 42]`: `step 5 → [40]` (`1 < 2`), **fallback `step 1 → [37, 38, 39, 40, 41, 42]`** (`6` candidati validi).
3. **`FOR TIME` copertura gap `510s` (`8.5'`):**
   - `cap = 510s` → fascia **`F2` (`480 < 510 <= 900`)**. Con `N=3`, `challenging`, profilo `metabolic_threshold`: `structuralRounds = 4` (deterministico, nessun gap); `temporalEvaluability: 'not_evaluable'`, `estimatedDurationSec: null`.
   - `cap = 360s` (`6'`) con `N=5` (`corsa_libera` presente) → fascia **`F1`**: `structuralRounds = 2` (guardrail strutturale non-temporale).
   - `cap = 1800s` (`30'`) con `N=2`, `controlled` → fascia **`F3`**: `structuralRounds = 3` (identico a `cap = 1200s`, nessuna scalatura lineare sul cap).
4. **`EMOM all_movements` `S-14` (`plank_isometrico [20..60]`, `farmer_walk [20..60]`, `shuttle_run_metcon [20..90]`):**
   - `60s`: `availablePerMov = 20s`, `(20, 20, 20)` → `sum = 60s`, `residualRestSec = 0s`, aritmeticamente **valido** (`isCertifiedFeasible = true` per `metconTiming.ts`), ma genera `warning` di margine nullo se non esistono piani migliori.
   - `90s`: `availablePerMov = 30s`, `(20, 20, 25)` → `sum = 65s`, `residualRestSec = 25s`, valido aritmeticamente ed operativamente preferito a `60s`.
5. **`INTERVAL` `S-08` (`air_bike [20..120]`, `skierg [20..120]`, `restMode: 'between_rounds'`, `B=40s`, `desiredDurationSec: 600`):**
   - Equazione esatta `intervalEngine.ts`: `D(R) = R * (w0 + w1) + (R - 1) * 40 = 600`.
   - `R = 8`: `W_round = (600 - 280) / 8 = 40s` → `(20, 20)` esatto su griglia `5s`, dentro `short_explosive` (`[20..48s]`). Verifica: `8 * 40 + 7 * 40 = 600s`.
6. **Collisioni reali verificate su `INITIAL_EXERCISE_VARIANTS` (`10/96`):**
   - `renegade_row (ripetizioni [8, 20] EVEN)`: `[10, 12, 14, 14, 16]` (`moderate_sustainable` e `balanced_central` collidono su `14`).
   - `camminata_affondi (metri [15, 30])`: `[15, 20, 20, 25, 25]` (`4` soli punti `5m`).
   - `muscle_up (ripetizioni [2, 8])`: `[3, 4, 5, 5, 6]`.

---

## 6. Pseudocodice deterministico

```ts
function prescribeMetconComposition(context: MetconPrescriptionContext): MetconPrescriptionResult {
  // 1. Validazione input (M.PS-1-R1, fail-closed)
  const validCtx = validateMetconPrescriptionContext(context);
  if (!validCtx.ok) return buildIncompatibleResult(context.format, validCtx.diagnostics);

  // 2. Matrice 5×4 invariata (distinzione esplicita unspecified !== challenging)
  const rule = getProfileFormatPrescriptionRule(context.profileId, context.format);
  const bandId = context.effectiveIntensity.status === 'specified'
    ? rule.intensityDoseBands[context.effectiveIntensity.level]
    : rule.unspecifiedIntensityDoseBand;
  const baselineKind = context.effectiveIntensity.baselineKind;
  const band = DOSE_BAND_TABLE[bandId]; // Categoria C

  // 3. Risoluzione unità reali (zero conversioni) + parità laterale
  const stationsMeta = resolveStationUnitsAndParity(context, rule);

  // 4. Calcolo per formato (separando sempre struttura / aritmetica / valutabilità)
  let structuralRounds: number | null = null;
  let roundsSemantics: MetconPrescriptionRoundsSemantics = 'not_applicable';
  let chosenQuantities: number[] | null = null;
  const issues: MetconPrescriptionCompatibilityIssue[] = collectProfileCoherenceIssues(rule);

  if (context.format === 'amrap') {
    structuralRounds = null;
    roundsSemantics = 'not_applicable';
    // Modulazione intra-banda A1 (Categoria C): invariante per window <= 960s
    const isLongWindow = context.timeWindow.windowDurationSec >= LONG_AMRAP_THRESHOLD_SEC;
    chosenQuantities = stationsMeta.map(st => {
      const targetRatio = resolveIntraBandTargetRatio(band, {
        isLongWindow,
        stationsCount: context.stationsCount,
        isTechnical: st.requiresTechnicalGuardrail,
      });
      return pickNearestValidInBand(st, band, targetRatio, 'preferred_then_fallback');
    });
  } else if (context.format === 'for_time') {
    roundsSemantics = 'target_rounds';
    const timeCapSec = context.timeWindow.timeCapSec;
    const fascia = timeCapSec <= 480 ? 'F1' : timeCapSec <= 900 ? 'F2' : 'F3';
    let candidateR = resolveDeterministicForTimeRounds(fascia, context, stationsMeta); // §4.3
    const targetRatio = fascia === 'F1' ? (band.lowRatio + band.anchorRatio) / 2 : band.anchorRatio;
    const timedIndices = stationsMeta.filter(s => s.chosenUnit === 'secondi');

    // Livello 2: verifica aritmetica solo su eventuali stazioni 'secondi'
    const minTimedSum = timedIndices.reduce((acc, s) => acc + s.range.min, 0);
    if (timedIndices.length > 0 && minTimedSum > timeCapSec) {
      return buildIncompatibleResult('for_time', ['min_seconds_sum_exceeds_time_cap']);
    }
    while (timedIndices.length > 0 && candidateR > 1 && candidateR * minTimedSum > timeCapSec) {
      candidateR -= 1;
    }
    structuralRounds = candidateR;
    const perRoundTimedCap = timedIndices.length > 0 ? Math.floor(timeCapSec / structuralRounds) : null;
    chosenQuantities = solveIndependentOrCappedSum(stationsMeta, band, targetRatio, perRoundTimedCap, issues);
  } else if (context.format === 'emom') {
    const { emomMode, emomIntervalSec, totalDurationSec } = context.timeWindow;
    roundsSemantics = emomMode === 'alternating_station' ? 'emom_rotations' : 'emom_intervals';
    structuralRounds = emomMode === 'alternating_station'
      ? totalDurationSec / (emomIntervalSec * context.stationsCount)
      : totalDurationSec / emomIntervalSec;
    const perStationRuntimeCap = emomMode === 'alternating_station'
      ? emomIntervalSec
      : Math.floor(emomIntervalSec / context.stationsCount);

    // Vincolo duro runtime su stazioni 'secondi' (metconTiming.ts)
    const timedMeta = stationsMeta.filter(s => s.chosenUnit === 'secondi');
    if (timedMeta.some(s => s.range.min > perStationRuntimeCap)) {
      return buildIncompatibleResult('emom', ['min_exceeds_emom_station_window']);
    }
    if (emomMode === 'all_movements' && timedMeta.reduce((a, s) => a + s.range.min, 0) > emomIntervalSec) {
      return buildIncompatibleResult('emom', ['min_sum_exceeds_emom_interval']);
    }

    // Solve con margine euristico separato dal vincolo duro (Alternativa 1 per power_sprint)
    chosenQuantities = solveEmomWithSeparatedMargin(
      stationsMeta, context, band, perStationRuntimeCap, emomIntervalSec, emomMode, issues
    );
    // Warning non bloccante per non-timed denso in all_movements
    if (emomMode === 'all_movements' && timedMeta.length === 0 && context.stationsCount >= 4 && emomIntervalSec <= 60) {
      issues.push({ code: 'heuristic_all_movements_density_warning', severity: 'warning', message: '...' });
    }
  } else {
    // M.PS-3 — INTERVAL (preserva integralmente intervalEngine.ts)
    roundsSemantics = 'interval_rounds';
    const solved = solveIntervalExactWithBandFallback(stationsMeta, context.timeWindow, context.intervalOptions, band, issues);
    if (!solved.ok) return buildIncompatibleResult('interval', solved.reasons);
    structuralRounds = solved.rounds;
    chosenQuantities = solved.quantities;
  }

  // 5. Classificazione onesta di temporalEvaluability & durate
  const allTimed = stationsMeta.every(s => s.chosenUnit === 'secondi');
  const anyTimed = stationsMeta.some(s => s.chosenUnit === 'secondi');
  const temporalEvaluability =
    context.format === 'amrap' || (context.format === 'for_time')
      ? 'not_evaluable'
      : allTimed ? 'evaluable' : anyTimed ? 'partially_evaluable' : 'not_evaluable';
  const prescribedDurationSec =
    temporalEvaluability === 'evaluable' ? computeDeterministicClockDuration(context, structuralRounds!, chosenQuantities!) : null;

  // 6. Assemblaggio + auto-verifica invarianti M.PS-1-R1
  const result = assemblePrescriptionResult({
    context, rule, baselineKind, stationsMeta, chosenQuantities, structuralRounds,
    roundsSemantics, temporalEvaluability, prescribedDurationSec, estimatedDurationSec: null, issues
  });
  assertEmpty(validateMetconPrescriptionResultInvariants(result, context.movements));
  return result;
}
```

---

## 7. Matrice decisionale conclusiva (A / B / C / D)

### Categoria A — Vincoli certi (contratti, codice, aritmetica)
*(Implementabili senza discrezionalità numerica)*

| ID | Regola / Vincolo | Fonte verificata | Blocca `M.PS-2-B`? |
|---|---|---|---|
| A1 | Contratti I/O `MetconPrescriptionContext`/`Result` + validatori `M.PS-1-R1` | `src/types/metconEngine.ts`, `src/utils/metconPrescriptionSpec.ts` | No (già presenti) |
| A2 | Matrice `5×4` congelata + separazione `unspecified` vs `challenging` | `src/utils/metconPrescriptionSpec.ts` | No (già presenti) |
| A3 | `range.min <= q_i <= range.max`, `q_i > 0`, mai `0` per dato mancante/incompatibile | `metconPrescriptionSpec.ts`, `metconCatalog.ts` | No |
| A4 | Interi per `'ripetizioni'`; parità pari `>= 2` su `unilateral`/`alternating` | `src/utils/metconCatalog.ts` | No |
| A5 | Tie-breaker equidistanti verso intero valido minore | `snapToNearestEvenInBounds` (`metconCatalog.ts`) | No |
| A6 | `EMOM`: `q_i <= intervalSec` (`alternating_station`); `q_i <= intervalSec / N` **e** `sum <= intervalSec` (`all_movements`); `residualRestSec === 0` aritmeticamente valido | `metconTiming.ts:846-1038`, test P0 `B3`, `B5` | No |
| A7 | `FOR TIME`: lower bound certo `R * sum_{i in T}(q_i) <= timeCapSec` su sole stazioni `'secondi'`; `not_evaluable` e durate `null` se presente qualsiasi unità non `'secondi'` | Aritmetica certa + `metconTiming.ts:1110-1184` | No |
| A8 | `INTERVAL`: equazione esatta di `intervalEngine.ts` senza rest nascosti | `intervalEngine.ts`, `metconDomainContracts.ts` | No (rinviato a `M.PS-3`) |
| A9 | Nessuna conversione `rep/cal/m` ↔ `secondi`; `estimatedDurationSec: null` in assenza di telemetria | `metconPrescriptionSpec.ts` | No |

### Categoria B — Euristiche di programmazione (non verità fisiologiche)

| ID | Regola euristica | Motivazione | Blocca `M.PS-2-B`? |
|---|---|---|---|
| B1 | Architettura ibrida **B + C** (`DoseBand` → ricerca discreta in banda → fallback `[min, max]` tracciato) | Bilancia coerenza col profilo e soddisfacimento vincoli | **Sì** (conferma architetturale `M.PS-2-B`) |
| B2 | `Alternativa 1` per `power_sprint + EMOM`: re-scaling dentro `[min, effectiveMax]` + warning su `slot` troppo breve (`30s`) | Elimina la contraddizione `0.15` vs `20–25s` vs `50%` senza creare falsi `incompatible` | No per `M.PS-2-B` core; **Sì** prima della sottofase `EMOM` |
| B3 | Redirect preferenziale `EMOM alternating_station` in generazione non forzata; `prescribed_with_warnings` su override manuale `all_movements` non-timed (`N >= 4`) | Evita WOD assurdi in default senza inventare incompatibilità matematiche (`S-06`) | No per `M.PS-2-B`; **Sì** prima della sottofase `EMOM` |
| B4 | Partizione esaustiva `FOR TIME` (`F1/F2/F3`) come guardia strutturale non-temporale (mai moltiplicare sul cap) | Copre tutto `(0, +∞)` senza gap e blocca casi tipo `5 × 900m` in `6'` | No per `M.PS-2-B`; **Sì** prima della sottofase `FOR TIME` |
| B5 | Gerarchia quantizzazione a 5 livelli con griglia pratica (`5s`, `5/20/50m`, `1 cal`) e fallback garantito fino a `1` | `0` estremi esclusi sul catalogo reale + garanzia su custom | **Sì** (nucleo `M.PS-2-B`) |
| B6 | Penale anti-asimmetria in ricerca discreta congiunta (`EMOM`/`INTERVAL`) | Evita coppie estreme (`20s+60s` invece di `40s+40s`) | No (`EMOM` / `M.PS-3`) |

### Categoria C — Parametri numerici da approvare esplicitamente

| ID | Parametro numerico | Valore proposto | Motivazione | Alternativa | Conseguenza della scelta | Stato | Blocca `M.PS-2-B`? |
|---|---|---|---|---|---|---|---|
| **C1** | **Tabella 5 `DoseBand` (`[low, anchor, high]`)** | `short_explosive [0.00, 0.15, 0.28]`; `compact_low [0.15, 0.28, 0.40]`; `moderate_sustainable [0.30, 0.42, 0.55]`; `balanced_central [0.42, 0.55, 0.68]`; `moderate_high_density [0.58, 0.72, 0.85]` | `86/96` prescrizioni senza collisioni; evita estremi assoluti `1.00` dato `athleticCapacity` mancante | Bande più strette senza sovrapposizione (es. ampiezza `0.15`) | Bande larghe agevolano `INTERVAL`/`EMOM`, ma riducono leggermente la distanza tra livelli adiacenti | **PENDING** | **SÌ — BLOCCA `M.PS-2-B`** |
| **C2** | **Griglie pratiche preferite** | `ripetizioni`: `1` (`2` se even); `calorie`: `1`; `secondi`: `5` (fallback `1`); `metri`: `5` (`max<=100`), `20` (`100<max<=250`), `50` (`max>250`) + fallback `25/20/10/5/1` | `0` disallineamenti di estremi sulle `96` prescrizioni reali | `step = 1` ovunque (perde leggibilità `23m`/`37s`) oppure `100m`/`25m` (esclude `150m`/`40m`) | Pulizia UX senza escludere range reali o custom | **PENDING** | **SÌ — BLOCCA `M.PS-2-B`** |
| **C3** | **Modulazione `AMRAP` (finestra lunga e `N`)** | **Opzione A1:** invariato `<= 960s` (`16'`); se `>= 1200s` (`20'`) o `N >= 4`, sposta `targetRatio` verso `lowRatio` rimanendo **dentro la banda** (no `+0.03` su `N=2`, no `-0.12` fuori banda) | Preserva test P0 `9' vs 15'`, evita doppio sconto `-0.24` fino a `min` | **Opzione A2:** offset continui `M.PS-2-A` (`>16'`, fino `-0.12`; `N`: `+0.03..-0.12`) | `A1` mantiene stabilità e coerenza di banda; `A2` comprime molto gli AMRAP lunghi a `6` stazioni | **PENDING** | **No** (blocca sottofase **`AMRAP`**) |
| **C4** | **Tabella `structuralRounds` `FOR TIME` (`F1/F2/F3`)** | Partizione `(0,480] / (480,900] / (900,+∞)` e valori di §4.3 | Zero gap su `timeCapSec`, elimina `5 × 900m` in `6'`, nessuna crescita proporzionale al cap | Mantenere `3/4/5` fissi ovunque (non risolve `s42` su cap brevi) | Richiede aggiornamento chirurgico dei test `A3/A4` per i soli casi `cap <= 8'` e `N >= 4` | **PENDING** | **No** (blocca sottofase **`FOR TIME`**) |
| **C5** | **`power_sprint + EMOM` (`slotCap = 50%`) e scelta Alt. 1 vs 2 vs 3** | **Alt. 1** (`re-scaling` su `[min, floor(0.50*slot)]`, solo `0.15`/`0.28`, warning su `30s`; opz. `peak = lowRatio 0.00`) | Unico schema che produce `20–25s` coerenti su `60/90/120s` senza costanti inventate | Alt. 2 (`clamp`) o Alt. 3 (no `50%` cap) | Alt. 1 differenzia `controlled` vs `challenging` su `60s`; Alt. 2 collassa entrambi a `30s` | **PENDING** | **No** (blocca sottofase **`EMOM`**) |
| **C6** | **Margini operativi `EMOM` (non `power_sprint`)** | Preferire `residualRestSec >= 10s` su `60s` (`>= 5s` su `30s`) in ranking piani; ammettere `0s` con warning se unico esatto | Protegge usabilità (`90s` preferito a `60s` in `S-14`) senza falsificare `B5` | Nessun margine operativo (`residualRestSec = 0s` accettato senza warning) | Senza warning `3×20s = 60s` verrebbe proposto anche con `90s` disponibile | **PENDING** | **No** (blocca sottofase **`EMOM`**) |
| **C7** | **Politica `EMOM all_movements` non-timed (`N >= 4`, `<= 60s`)** | **Scelta 1:** redirect default a `alternating_station` + `prescribed_with_warnings` se forzato | Rispetta onestà `not_evaluable` (`B2`) | **Scelta 2:** veto UX non-temporale (`max 2` in `45s`, `2-3` in `60s`, `3` in `90s`, `4` in `120s`) | La Scelta 2 impedisce all'utente override espliciti anche se fisicamente possibili | **PENDING** | **No** (blocca sottofase **`EMOM`**) |
| **C8** | **Guardrail tecnico `userLevel` / `heavy_barbell_cycling`** | Limitare `targetRatio` al tratto `[lowRatio, anchorRatio]` per stazioni `advanced` o `heavy_barbell_cycling` (senza costanti extra `0.45/0.35`) | Protegge qualità esecutiva rispettando `D1` (`userLevel !== athleticCapacity`) | Soglie numeriche `0.45` / `0.35` di `M.PS-2-A` | La versione intra-banda evita nuove soglie arbitrarie | **PENDING** | **No** (rinviabile a **`AMRAP`/`FOR TIME`/`EMOM`**) |
| **C9** | **Politica vincolo per-stazione `EMOM all_movements` in `metconTiming.ts`** | Mantenere `q_i <= intervalSec / N` invariato | Piena compatibilità col codice e con i test P0 `B3/B5` | Modificare `metconTiming.ts` per consentire somme eterogenee (`35+20 <= 60`) | Fuori scope `M.PS-2`; richiederebbe revisione dedicata di `B3` | **PENDING (consigliato: mantenere invariato)** | **No** |

### Categoria D — Dati non disponibili (esclusi da `M.PS-2` e `M.PS-3`)
1. Velocità esecutive individuali (`sec/rep`, `m/s`, `cal/s`).
2. Tempi reali di transizione tra postazioni in palestra.
3. Capacità atletica/aerobica/lattacida (`athleticCapacity.status === 'missing'`).
4. Carichi numerici METCON (`weightKg`, `%1RM`, `e1RM`).
5. Rapporti fisiologici `W:R` universali o stime metaboliche validate.
6. Durata stimata di completamento (`estimatedDurationSec`) per protocolli non-timed o continui.

---

## 8. Roadmap implementativa incrementale

| Fase | File coinvolti | Responsabilità | Test unitari / integrazione | Regressioni da proteggere | Decisioni Cat. C richieste |
|---|---|---|---|---|---|
| **`M.PS-2-B` — Nucleo prescrittivo puro** | *Nuovo:* `src/utils/metconPrescriptionEngine.ts` (solo core puro + helper quantizzazione/banda) + `src/tests/metconPrescriptionEngineCore.test.ts` | Tabella `DoseBand`, validazione input `M.PS-1-R1`, gerarchia quantizzazione a 5 livelli con fallback `1`, tie-breaker deterministico, gestione `unspecified !== challenging`, auto-verifica `validateMetconPrescriptionResultInvariants()`. **Non** tocca ancora `metconGenerator.ts`. | Unit test su tutte le `5` bande, `96` prescrizioni reali, collisioni `10/96`, custom `[152,158]m` e `[37,42]s`, `min === max`, `EVEN` parity, determinismo senza `Math.random`. | Nessun impatto su runtime legacy `2.3.0`; `M.PS-1-R1` invariato. | **C1, C2** (+ OK architetturale B1, B5) |
| **`M.PS-2-C1` — Sottofase `AMRAP`** | `src/utils/metconPrescriptionEngine.ts` + hook in `src/utils/metconGenerator.ts` (`assembleAndValidateCandidate`) + `src/tests/metconPrescriptionAmrap.test.ts` | Ramo `amrap` con modulazione intra-banda `A1`, `structuralRounds: null`, `temporalEvaluability: 'not_evaluable'`, bump controllato versione regole se previsto dal progetto. | Unit + integrazione su `S-01`, `S-02`, `S-11`, invarianza `9' vs 15'`, `N=2..6`, override `power_sprint`. | `A1/A2` (invarianza `9' vs 15'`), `C3`, `D1` (determinismo). | **C3** (e **C8** se attivo) |
| **`M.PS-2-C2` — Sottofase `FOR TIME`** | `src/utils/metconPrescriptionEngine.ts` + `src/utils/metconGenerator.ts` + `src/tests/metconPrescriptionForTime.test.ts` + aggiornamento mirato `A3/A4` se approvato | Partizione esaustiva `F1/F2/F3`, selezione strutturale `rounds`, lower bound aritmetico su `'secondi'`, `not_evaluable` su non-timed. | Unit + integrazione su `S-03`, `S-04`, `S-15`, `cap = 510s`, `cap = 360s` vs `1800s`, zero crescita proporzionale al cap. | `A3` (nessuna falsa promessa pacing), `C3`, `C4`. | **C4** (e **C8** se attivo) |
| **`M.PS-2-C3` — Sottofase `EMOM`** | `src/utils/metconPrescriptionEngine.ts` + `src/utils/metconGenerator.ts` (`prefilterBuildableCandidates` + `assembleAndValidateCandidate`) + `src/utils/metconTiming.ts` *(solo opzionale `preferredModeOrder` in `resolveExactEmomPlansForDuration`)* + `src/tests/metconPrescriptionEmom.test.ts` | Ramo `emom` con separazione netta tra vincoli runtime (`<= intervalSec / N`, `sum <= intervalSec`), margini operativi euristici, `power_sprint` Alt. 1 e policy `all_movements` non-timed (`S-06`). | Unit + integrazione su `S-05`, `S-06`, `S-07`, `S-12`, `S-14`, `slot = 30/45/60/90/120s`, ranking `90s` vs `60s`. | **`B2`, `B3`, `B4`, `B5`, `C2`, `C5`** intatti. | **C5, C6, C7, C9** |
| **`M.PS-3` — Integrazione `INTERVAL`** | `src/utils/metconPrescriptionEngine.ts` (solver esatto `D(R, w)`) + `src/utils/metconIntervalComposer.ts` (`composeIntervalSequence` riga `656`) + test dedicati | Sostituisce `selectPrescriptionRange`/`selectDeterministicPrescriptionValue` con ricerca discreta `DoseBand` + fallback `1s` su `desiredDurationSec`, preservando **`src/utils/intervalEngine.ts` integralmente invariato**. | Unit + integrazione su `S-08`, `S-09`, `S-10`, `S-13`, tutti i `restMode` + `includeFinalRest`. | Tutti i test esistenti di `intervalEngine.ts` e `metconIntervalComposer.ts`. | **C1, C2** (+ conferma fallback `1s` e penale anti-asimmetria B6) |
| **`M.PS-4` — Guida qualitativa carichi** | Modulo puro dedicato a valle di `MetconPrescriptionResult` (non tocca `engine`) | `loadGuidance` qualitativa per `loadMode ∈ {'required', 'optional'}`; **`weightKg` resta `undefined`**, nessun kg/%1RM inventato. | Test assenza di kg automatici e coerenza con `loadMode`. | `metconCandidateAdapter.test.ts` test #10 (`weightKg === undefined`). | Nessuna di `C1..C9` (specifica dedicata futura) |

---

## 9. Criteri di accettazione

Verifica finale di `M.PS-2-A-R2`:
- [x] Nessuna contraddizione interna residua (`power_sprint + EMOM` riconciliato su 4 livelli con 3 alternative; `FOR TIME` partizione totale senza gap `(480, 540)` s; `EMOM all_movements` allineato a `metconTiming.ts` e test P0 `B3/B5`).
- [x] Ogni esempio numerico verificato e riproducibile sui range reali di `INITIAL_EXERCISE_VARIANTS` (via script read-only `npx tsx -e`).
- [x] Ogni vincolo matematico/contrattuale (Cat. A) nettamente distinto da euristiche (Cat. B) e parametri numerici pendenti (Cat. C).
- [x] Ogni parametro numerico non approvato esplicitamente identificato con stato `PENDING`, impatto, alternativa e indicazione di blocco per `M.PS-2-B`.
- [x] Contratti `M.PS-1-R1`, matrice `5×4`, `intervalEngine.ts` e test P0 preservati senza modifiche.
- [x] Specifica e pseudocodice sufficientemente precisi per guidare l'implementazione di `M.PS-2-B` senza interpretazioni arbitrarie.
- [x] Nessun file applicativo, test, tipo, catalogo o documento precedente modificato.

---

## 10. Rischi residui

1. **Assenza di `.git` nel workspace corrente:** non è stato possibile verificare branch/HEAD né produrre un hash commit. La tracciabilità delle revisioni si basa esclusivamente sui percorsi file e sul contenuto letto su disco.
2. **Collisioni strutturali su `10/96` prescrizioni reali:** legate ai range stretti o alla parità pari obbligatoria nel catalogo; non eliminabili senza modificare i range (fuori scope) o violare la parità.
3. **Interazione con il budget `2400` / `64` in `metconGenerator.ts`:** nella futura sottofase `M.PS-2-C3`, occorrerà evitare cicli muti scartando in anticipo in `prefilterBuildableCandidates()` solo le tuple con impossibilità aritmetica certa (`min_i > intervalSec / N` o `sum(min_i) > intervalSec` su `'secondi'`), contabilizzando esplicitamente eventuali rigetti di prescrizione.
4. **Test legacy `A1/A4` in `metconProtocolTimingP0.test.ts` e `metconCandidateAdapter.test.ts`:** quando `M.PS-2-C1/C2` collegheranno il motore al generatore, le sole asserzioni che congelavano `0.5` fisso (`For Time`) o `3/4/5` indipendenti da cap breve dovranno essere aggiornate in modo chirurgico senza toccare `B1..B5`, `C1..C5`, `D1`.
5. **Scarsità di movimenti `'secondi'` nel pool funzionale (`15` prescrizioni reali):** in `EMOM`/`INTERVAL timed_only`, alcuni pool con attrezzatura limitata continueranno legittimamente a restituire `insufficient_candidates`.

---

**Conferma finale Read-Only:** nessun sorgente TypeScript, test, tipo, catalogo, configurazione, persistenza, `intervalEngine.ts` o documento precedente è stato modificato. È stato creato esclusivamente `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-R2-specification-closure-report.md`.  
**Test applicativi eseguiti:** nessuno (verifica documentale e aritmetica read-only).  
**Commit / Branch:** `.git` assente nel workspace (`/app/applet`) — hash commit non determinabile.

**STOP OBBLIGATORIO — Fase `M.PS-2-A-R2` completata in modalità STRICT READ-ONLY. In attesa di revisione indipendente e approvazione esplicita dei parametri bloccanti (`C1`, `C2`, `B1`, `B5`) prima di avviare `M.PS-2-B`.**

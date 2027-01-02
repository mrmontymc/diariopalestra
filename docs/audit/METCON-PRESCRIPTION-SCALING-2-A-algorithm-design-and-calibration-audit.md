# IRONTRACK — METCON-PRESCRIPTION-SCALING — M.PS-2-A
## Prescription Algorithm Design & Calibration Audit

**Fase:** `METCON-PRESCRIPTION-SCALING — M.PS-2-A`  
**Modalità:** `STRICT READ-ONLY — ANALISI, PROGETTAZIONE E FORMALIZZAZIONE`  
**Dipendenze completate:** `M.PS-0`, `M.PS-1`, `M.PS-1-R1`  
**Versione regole generatore invariata:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'`  
**Workspace:** `/app/applet`

---

## 1. Sintesi Esecutiva

L'audit di progettazione `M.PS-2-A` definisce l'architettura algoritmica, le regole per formato, le politiche di quantizzazione per unità e i limiti di calibrabilità del futuro modulo puro `src/utils/metconPrescriptionEngine.ts`, appoggiandosi integralmente ai contratti tipizzati e ai validatori già induriti in `M.PS-1` e `M.PS-1-R1` (`src/types/metconEngine.ts`, `src/utils/metconPrescriptionSpec.ts`, `src/utils/metconProfiles.ts`).

### Diagnosi architetturale sintetica

1. **Frammentazione della prescrizione attuale in due percorsi disallineati:**
   - Nei formati legacy (`AMRAP`, `FOR TIME`, `EMOM`), le quantità sono calcolate **prima** della formazione delle tuple in `prefilterBuildableCandidates()` (`src/utils/metconGenerator.ts:1433-1465, 1848-1908`) tramite `scalePrescriptionForDuration()` (`src/utils/metconCandidateAdapter.ts:204-328`), mentre i `targetRounds` del `FOR TIME` sono assegnati in modo rigido (`3 / 4 / 5`) solo in `assembleAndValidateCandidate()` (`src/utils/metconGenerator.ts:2704-2713`).
   - In `INTERVAL`, `composeIntervalSequence()` (`src/utils/metconIntervalComposer.ts:314-359, 1044-1067`) ignora completamente `scalePrescriptionForDuration()`, `profile`, `intensity`, `userLevel` e `desiredDurationSec`, estraendo una quantità uniforme tramite PRNG su `[min, max]` e tentando a posteriori una scansione lineare `rounds = 1..10000`.
2. **Difetti strutturali dimostrati:**
   - `AMRAP` ignora `durationMin`, `stationsCount`, `profileId` e mescola `intensity: null` con `'challenging'`.
   - `FOR TIME` ignora `timeCapSec`, `intensity`, `profileId` e `stationsCount` nella dose (`0.5` fisso) e fissa `targetRounds` a `3/4/5` a prescindere da cap e composizione.
   - `EMOM all_movements` tratta ogni stazione indipendentemente: da `N >= 4` su slot da `60s` (`availableSec <= 15s`) ogni stazione non temporizzata scivola al proprio `range.min`, creando sovraccarichi cumulativi fisicamente implausibili; per `secondi`, `peak` può saturare `availableSec` lasciando `0s` di recupero residuo anche in `power_sprint`.
   - `INTERVAL` produce valori identici fra `controlled` e `peak`, genera durate non arrotondate (`101s`) e brucia candidati su `unsupported_temporal_target` fuori dal `globalValidationBudget` (esponendo la ricerca fino a `RUNTIME_MAX_TUPLES = 2400`).
3. **Strategia algoritmica raccomandata:**
   - **Strategia Ibrida (B + C): Ancoraggio Semantico su `DoseBand` (Profilo × Intensità × Formato) + Ricerca Discreta Vincolata Congiunta (`(unità, dose quantizzata, round/slot)`).**
   - Spostamento della calibrazione quantitativa dal pre-filtraggio cieco pre-tupla alla fase **tupla-aware post-composizione e pre-validazione**, lasciando intatti: `metconHardFilter.ts` (salvo bug pregresso noto fuori scope), `metconCompositionScorer.ts` (Pareto 5D con `totalScore: null`), `metconCompositionSelector.ts`, `intervalEngine.ts`, persistenza e UI.

---

## 2. Analisi delle Logiche Attuali

### 2.1 Percorso Legacy (`AMRAP`, `FOR TIME`, `EMOM`)

| Fase / Modulo | Funzione / Riferimento | Comportamento attuale verificato | Criticità / Gap rispetto ai contratti M.PS-1 |
|---|---|---|---|
| **Pre-filtraggio & costruzione item** | `prefilterBuildableCandidates()` (`metconGenerator.ts:1433-1465`) chiamato in `tryExecuteSinglePipelineSpec()` (`1848-1908`) | Per `AMRAP` e `FOR TIME`, memorizza i candidati una sola volta sotto la chiave `'continuous'` **senza conoscere `movementsCount` né i compagni di tupla**. Per `EMOM`, memorizza per `(emomMode, intervalSec, movementsCount)`. | Rende impossibile qualsiasi calibrazione congiunta per numero effettivo di stazioni (`2..6`), mix di unità o carico cumulativo su `AMRAP`/`FOR TIME`. |
| **Selezione unità** | `resolvePreferredPrescriptionUnits()` (`metconGenerator.ts:343-369`) | Ordine base `ripetizioni > metri > secondi > calorie` (o `calorie > metri > secondi > ripetizioni` se `preferCalories = true`). In `EMOM`, promuove `'secondi'` solo per pattern intrinsecamente temporizzati (`core_stability`, `carry`) o in `power_sprint` su cardio/ballistic/locomotion/core/carry. | Ignora `unitPreferenceHint` della `METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX` (es. `aerobic_endurance` che favorisce `calorie/metri`, o `strength_endurance` che favorisce `ripetizioni`), e non gestisce coerenza multi-stazione su `EMOM all_movements` (dove tutte le stazioni devono essere `'secondi'` per certificare il budget aritmetico). |
| **Scaling quantitativo** | `scalePrescriptionForDuration()` (`metconCandidateAdapter.ts:204-328`) | `intensityOffset = controlled(-0.20) \| peak(+0.20) \| else(0)`. | Conflitto con D1: `intensity: null` è trattato esattamente come `'challenging'` (`0`). Nessun uso di `profileId`, `technicalComplexity`, `userLevel`, `loadMode`. |
| **`AMRAP` in `scalePrescriptionForDuration`** | `metconCandidateAdapter.ts:309-314` | `effectiveRatio = clamp01(0.5 + intensityOffset)` (`0.30 / 0.50 / 0.70`), arrotondato a `1` (o `25` per `metri` se `span >= 100`), poi snap pari se `unilateral`/`alternating`. | Ignora `durationMin`, `stationsCount`, profilo e complessità tecnica. |
| **`FOR TIME` in `scalePrescriptionForDuration` + `assembleAndValidateCandidate`** | `metconCandidateAdapter.ts:309-313`; `metconGenerator.ts:2704-2713` | Dose fissa a `effectiveRatio = 0.5` (ignora sia `durationMin` sia `intensity` sia `stationsCount`). `targetRounds` hardcoded a `controlled: 3`, `peak: 5`, `challenging/null: 4`. | Disaccoppiamento totale da `timeCapSec` e composizione: un cap da `6'` con `peak` e 5 stazioni genera comunque 5 round con dosi medie (es. `900m` corsa × 5 round in `6'`). |
| **`EMOM` in `resolveExactEmomPlansForDuration` + `scalePrescriptionForDuration`** | `metconTiming.ts:218-322`; `metconCandidateAdapter.ts:148-300` | `resolveExactEmomPlansForDuration` prova sempre `['alternating_station', 'all_movements']` con `[60,45,90,30,120]` / `[60,90,45,120,30]`. `availableSec = intervalSec` (`alternating`) o `intervalSec / movementsCount` (`all_movements`). `ratio = clamp01((availableSec - 15) / 105)`, `effectiveRatio = clamp01(ratio + intensityOffset)`. | 1. Ignora `rule.emomModePreference` (`metabolic_threshold` non preferisce `all_movements_with_cumulative_cap`).<br>2. In `all_movements` con `N >= 4` su `60s` (`availableSec <= 15s`), `ratio = 0` manda **tutte** le `N` stazioni non-timed a `range.min` contemporaneamente (`metconGenerator.ts:2308-2322` aggiunge solo una nota informativa).<br>3. Per `'secondi'`, `peak` su `60s` o `120s` può spingere `durationSec` fino a `floor(availableSec)`, azzerando il recupero residuo anche per `power_sprint`. |
| **Scoring 5D** | `scoreComposition()` (`metconCompositionScorer.ts:1505-1567`) | Riceve `(tuple, profile, context)` e restituisce `totalScore: null` sulle 5 dimensioni (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`). Nota: `metconGenerator.ts:2188` gli passa `intensity`, ma `scoreComposition()` non la legge intenzionalmente (commento riga 1500). | **Corretto e riutilizzabile intatto**: la qualità della combinazione di movimenti resta ortogonale alla prescrizione quantitativa. |

### 2.2 Percorso `INTERVAL`

| Fase / Modulo | Funzione / Riferimento | Comportamento attuale verificato | Criticità / Gap |
|---|---|---|---|
| **Selezione range & unità** | `selectPrescriptionRange()` (`metconIntervalComposer.ts:314-326`) | Sceglie il primo match in `UNIT_PRIORITY_BY_MODE[unitMode]` (`timed_if_available`: `secondi > ripetizioni > metri > calorie`; `prescription_only`: `ripetizioni > metri > calorie`; `timed_only`: `secondi`). | Ignora `profileId` e `unitPreferenceHint` per stazioni `prescription`. |
| **Scelta quantità** | `selectDeterministicPrescriptionValue()` (`metconIntervalComposer.ts:328-359`) | Estrazione PRNG uniforme su `[range.min, range.max]` (o su `getEvenIntegersInRange` se laterale). | **Ignora `intensity`, `profile`, `userLevel`, `desiredDurationSec` e `restMode`.** `controlled` e `peak` generano gli stessi identici valori; valori non su griglia (`101s`, `103s`). |
| **Risoluzione round & target temporale** | `composeIntervalSequence()` (`metconIntervalComposer.ts:1164-1283`) | Se `desiredDurationSec` è impostato senza `rounds`, prova `r = 1..10000` finché `prescribedDurationSec === desiredDurationSec`. | Poiché i `workSec` sono estratti a caso dal PRNG prima di guardare `desiredDurationSec`, quasi tutte le somme non dividono `desiredDurationSec`, generando fallimenti `unsupported_temporal_target`. |
| **Gestione budget in `metconGenerator.ts`** | `tryExecuteSingleIntervalPipelineSpec()` (`metconGenerator.ts:3419-3470`) | I fallimenti di `composeIntervalSequence()` e `evaluateIntervalDurationAgainstPolicy()` fanno `continue` **senza consumare `validationBudget.used` (`64`)**, potendo ciclare su tutte le tuple di `validationWindow` (fino a `2400`). | Spreco computazionale ed esaurimento di tuple valide per sola sfortuna PRNG. |

### 2.3 Dati Reali Verificati nel Catalogo (`INITIAL_EXERCISE_VARIANTS`)

Verifica read-only eseguita sull'intero catalogo corrente:
- **Totale varianti:** `101` (`eligible: 57`, `conditional: 16`, `not_eligible: 28`). Varianti con `prescriptions` valide: **`73`** (`96` record di range totali).
- **Distribuzione per unità e scale reali:**
  - `ripetizioni`: **`60` varianti** (`min: 2..25`, `max: 8..80`, `span: 6..55`). Di queste, **`9`** richiedono parità pari (`laterality: 'unilateral' | 'alternating'`), tutte con almeno 6 interi pari disponibili nel range (`8..18` fino a `12..30`).
  - `secondi`: **`15` varianti** (`min: 20..45`, `max: 60..360`, `span: 40..315`). Solo `1` core isometrico (`plank_isometrico`: `20..60s`), `4` carry (`20..60s`), `2` miste rep/sec (`jump_rope_du`: `20..60s`, `shuttle_run_metcon`: `20..90s`), `8` cardio (`20..120s`, `30..180s`, `45..360s`).
  - `metri`: **`14` varianti** su tre ordini di grandezza distinti: micro-distanze affondi/carry (`15..30m`, `20..60m`, `20..80m`), shuttle (`40..200m`) ed ergometri/corsa (`150..500m`, `150..600m`, `200..800m`, `150..800m`, `200..1000m`, `200..1600m`).
  - `calorie`: **`7` varianti** (`min: 8..10`, `max: 25..30`, `span: 15..20`), esclusivamente su cardio/tapis.
- **Range fissi (`min === max`):** `0` nel catalogo predefinito corrente, ma ammessi formalmente da `validateMetconPrescriptionContext()` (`metconPrescriptionSpec.ts:1098-1110`) per possibili varianti future o custom.
- **Restrizioni tecniche e carico (`73` varianti):** `technicalComplexity`: `beginner: 41`, `intermediate: 25`, `advanced: 7`. `loadMode`: `required: 40`, `optional: 5`, `none: 28`. Restrizioni rilevanti per guardrail: `technical_skill_required` (`8`), `heavy_barbell_cycling` (`7`), `low_fatigue_context` (`5`).

---

## 3. Matrice delle Responsabilità (Pre-Selezione vs Post-Selezione Tupla)

### 3.1 Cosa è noto prima vs dopo la selezione della composizione

| Informazione | Disponibile **prima** della scelta tupla (`prefilter` / `spaceGenerator`) | Disponibile **solo sulla tupla / composizione** (`assemble` / `composer`) | Ruolo nel futuro motore |
|---|---|---|---|
| `format`, `profileId`, `profileRuleSet`, `effectiveIntensity`, `userLevel` | Sì | Sì | Determinano fascia target (`DoseBand`), margine EMOM e regole formato. |
| `timeWindow` (`windowDurationSec`, `timeCapSec`, `emomPlan`, `desiredDurationSec`) | Sì (`emomPlan` solo per `f+c` possibili) | Sì (esatto per la tupla) | Orienta `targetRounds` (`FOR TIME`), budget slot (`EMOM`), divisibilità (`INTERVAL`). |
| `availablePrescriptions[]`, `laterality`, `technicalComplexity`, `loadMode` del **singolo** movimento | Sì | Sì | Pre-filtraggio unità minime compatibili; guardrail tecnico individuale in sede di calcolo finale. |
| **`stationsCount` reale (`N = f + c`)** *(quando `functionalCount` o `cardioCount` non è fissato)* | **No** (solo intervallo di partizioni) | **Sì (esatto)** | Modula la quota per stazione in `AMRAP`, il bilancio `rounds × dose` in `FOR TIME`, e il budget cumulativo in `EMOM all_movements`. |
| **Mix esatto delle unità scelte sulle `N` stazioni** | **No** | **Sì (esatto)** | Verifica se `EMOM` o `INTERVAL` sia `evaluable`, `partially_evaluable` o `not_evaluable`; abilita `sum(secondi) <= slot` in `EMOM all_movements` e somma ciclo in `INTERVAL`. |
| **Copresenza di movimenti pesanti/tecnici/ciclici nella tupla** | **No** | **Sì (esatto)** | Evita di accumulare dosi alte insieme su più stazioni ad alto costo tecnico/locomotorio o `heavy_barbell_cycling` nello stesso giro. |
| **`selectScoredComposition()` (Pareto 5D + Cross-Partition)** | N/A | **Dopo** la validazione / prescrizione | Ordina le composizioni **già** prescritte e validate (Tier 2 usa `temporalEvaluability` reale della prescrizione emessa). |

### 3.2 Componenti riutilizzabili vs da sostituire / rifattorizzare

| Componente esistente | Stato / Azione prevista | Motivazione tecnica |
|---|---|---|
| `src/types/metconEngine.ts` (righe 688–1021), `src/utils/metconPrescriptionSpec.ts`, `src/utils/metconProfiles.ts` | **RIUTILIZZARE INTEGRALMENTE** | Contratti `MetconPrescriptionContext`, `MetconPrescriptionResult`, `METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX`, `METCON_FORMAT_DOMAIN_POLICIES`, `buildMetconPrescriptionContext`, `validateMetconPrescriptionContext`, `validateMetconPrescriptionResultInvariants` già completi e verificati. |
| `src/utils/metconCatalog.ts` (`requiresEvenRepCount`, `getEvenIntegersInRange`, `isPrescriptionParityValid`, `snapToNearestEvenInBounds`) | **RIUTILIZZARE INTEGRALMENTE** | Sorgente canonica della validità di unità e parità laterale. |
| `src/utils/metconHardFilter.ts`, `metconSpaceGenerator.ts`, `metconCompositionScorer.ts`, `metconCompositionSelector.ts`, `intervalEngine.ts`, `metconDurationPolicy.ts` | **LASCIARE INTATTI** | Responsabilità ortogonali già verificate (nessun accoppiamento col calcolo quantitativo). |
| `scalePrescriptionForDuration()` (`metconCandidateAdapter.ts:204-328`) | **SOSTITUIRE / INCAPSULARE** | Logica statica monostazione incompatibile con `profile`, `stationsCount`, `FOR TIME` cap, `EMOM all_movements` cumulativo e `intensity: null`. Mantenere eventualmente solo come wrapper compatibile verso il nuovo motore se esportata per test legacy, oppure aggiornare i call-site e i test dedicati in `M.PS-2`. |
| `prefilterBuildableCandidates()` (`metconGenerator.ts:1433-1465`) | **RIFATTORIZZARE IN PURO GATE DI AMMISSIBILITÀ** | Non deve più congelare le dosi finali per `'continuous'` (e per `EMOM all_movements` non deve precalcolare dosi indipendenti); deve verificare solo che la variante disponga di almeno una unità costruibile rispetto al formato/slot (`min <= availableSec` per `secondi`). |
| `assembleAndValidateCandidate()` (`metconGenerator.ts:2644-2937`) | **DELEGARE A `metconPrescriptionEngine`** | Sostituire `rounds = 3/4/5` (`2705-2712`) e la lettura di `movementById` congelato con invocazione di `buildMetconPrescriptionContext()` → `prescribeMetconComposition()`. |
| `selectPrescriptionRange()` / `selectDeterministicPrescriptionValue()` + loop `rounds` (`metconIntervalComposer.ts:314-359, 1044-1283`) | **DELEGARE A `metconPrescriptionEngine` (in `M.PS-3`)** | Sostituire l'estrazione PRNG uniforme cieca con il prescrittore `INTERVAL` calibrato su `(profile, intensity, unitMode, restMode, desiredDurationSec)`. |

---

## 4. Proposta Algoritmica per Formato, Matrice 5×4 e Quantizzazione

### 4.1 Mappatura Semantica delle `DoseBand` (Senza Formule Fisiologiche)

I contratti `M.PS-1` definiscono 5 `MetconPrescriptionDoseBand`:
`compact_low` < `moderate_sustainable` < `balanced_central` < `moderate_high_density` — più `short_explosive` (banda breve/esplosiva distinta per `power_sprint`).

Ogni `DoseBand` non rappresenta un numero fisso assoluto, ma una **finestra relativa normalizzata `[lowRatio, highRatio] ⊆ [0, 1]`** all'interno dell'intervallo ammissibile del movimento (`[min, max]`, eventualmente ridotto da `slotCap` in `EMOM`), da cui il motore ricava una **posizione target (`anchorRatio`)** e un **intervallo di ricerca discreta (`[bandMinRatio, bandMaxRatio]`)** per ottimizzazione/arrotondamento:

> **Principio cardine (D1):** `intensity: null` risolve a `effectiveIntensity.status === 'unspecified'` e usa esplicitamente `rule.unspecifiedIntensityDoseBand` della matrice (che in diversi profili, ad es. `strength_endurance.amrap` = `compact_low` e `UNSPECIFIED_PROFILE_FORMAT_BASELINE` = `moderate_sustainable`, è **conservativamente inferiore** a `'challenging'` = `balanced_central`). Non esiste alcuna promozione silenziosa `null -> 'challenging'`.

---

### 4.2 Algoritmo `AMRAP`

**Vincoli contrattuali (`METCON_FORMAT_DOMAIN_POLICIES.amrap`):**
- `structuralRounds = null`, `roundsSemantics = 'not_applicable'`.
- `temporalEvaluability = 'not_evaluable'`, `prescribedDurationSec = null`, `estimatedDurationSec = null`.
- Divieto assoluto di crescita lineare delle dosi al crescere di `windowDurationSec`.

**Pipeline deterministica per tupla `(movements[0..N-1], windowDurationSec)`:**
1. **Risoluzione fascia base da matrice:** `baseBand = resolveRuleDoseBand(rule, effectiveIntensity)` → `baseAnchorRatio`.
2. **Fattore di sostenibilità non lineare su `windowDurationSec` (damping per finestre lunghe):**
   - Finestre brevi (`<= 8 min = 480s`): nessuna riduzione (o micro-bias positivo solo su gesti ciclici semplici se il profilo lo ammette, mai sopra il tetto della banda).
   - Finestre medie (`8..16 min`): fattore neutro (`0` offset).
   - Finestre lunghe (`> 16 min = 960s`, fino a `35 min = 2100s` policy ceiling): **riduzione negativa monotona moderata** (`durationDensityOffset < 0`) per evitare cedimenti locali precoci nei primi giri (es. non alzare le rep per giro passando da 9' a 24', garantendo continuità).
3. **Fattore di cardinalità `stationsCount = N` (`2..6`):**
   - Con `N = 2` (couplet, alta frequenza di ritorno sulla stessa stazione) o `N >= 4` (giro lungo, fatica accumulata prima di completare un giro): `N >= 4` applica una riduzione leggera alla dose per stazione per mantenere scorrevolezza del giro; `N = 2` mantiene l'ancora di profilo (con freno su gesti muscolari pesanti se `strength_endurance` o `power_sprint`).
4. **Guardrail tecnico per stazione (non-monotono rispetto a `userLevel`):**
   - **Nessuna regola `beginner < intermediate < advanced` sul volume.**
   - Se una stazione ha `technicalComplexity === 'advanced'` o restrizioni `technical_skill_required` / `heavy_barbell_cycling`: applica un tetto massimo di ratio (`technicalCeilingRatio`), e in presenza di `windowDurationSec >= 15 min` o profilo non-`strength_endurance` frena ulteriormente verso `compact_low` per proteggere la qualità tecnica sotto fatica.
5. **Selezione unità & quantizzazione:** vedi §4.6–§4.7.

---

### 4.3 Algoritmo `FOR TIME`

**Vincoli contrattuali (`METCON_FORMAT_DOMAIN_POLICIES.for_time`):**
- `structuralRounds >= 1`, `roundsSemantics = 'target_rounds'`.
- `timeCapSec` è esclusivamente un **limite massimo superiore (`cap`)**, mai un target di durata da riempire proporzionalmente.
- `temporalEvaluability = 'not_evaluable'` salvo future stazioni tutte certificate; `estimatedDurationSec = null` (nessuna cadenza rep/m/cal inventata).

**Pipeline deterministica congiunta `(structuralRounds, dose_i)`:**
1. **Spazio discreto dei round candidati:** invece di `3/4/5` fisso su `intensity`, il motore costruisce un insieme ordinato di `candidateRounds ∈ {2, 3, 4, 5}` (estendibile a `1` solo per chipper espliciti o emergenze di cap strettissimo con molte stazioni, e `<= 5` per evitare ripetitività eccessiva in cap normali) filtrato da:
   - **Regola cap breve (`timeCapSec <= 480s`, es. 6'–8'):** con `N >= 4` stazioni, o in presenza di stazioni lunghe (`corsa_libera`, `vogatore_metcon` in `metri`, doppie stazioni `carry`), esclude `rounds >= 4` (o limita a `2..3` round compatti), eliminando l'assurdità `5 × (900m + 4 stazioni)` in `6'`.
   - **Regola cap ampio (`timeCapSec >= 1200s`, es. 20'–35'):** consente `3..5` round secondo profilo e intensità **senza mai moltiplicare le ripetizioni per stazione proporzionalmente al cap** (mantenendo la dose ancorata alla `DoseBand` del profilo × intensità).
   - **Regola profilo × intensità:**
     - `power_sprint`: se forzato dall'utente su `for_time`, privilegia `2..3` round + `doseBand = short_explosive / compact_low` (`warning` di coerenza preservato).
     - `strength_endurance` / `low_impact_aerobic`: round contenuti (`3..4`), mai picchi ad alto volume in `N >= 4`.
     - `metabolic_threshold`: couplet/triplet (`N=2..3`) tollera `3..5` round con dose centrale se `timeCapSec >= 600s`.
2. **Calibrazione congiunta del carico ciclo (`cycleDoseBand`):**
   - Dato `R = candidateRounds` e `N = stationsCount`, la fascia di dose per stazione è modulata inversamente a `R × N` entro la banda ammessa dal profilo (più round o più stazioni → dosi per giro verso la parte inferiore della banda; couplet `2–3` stazioni in `3` round → centro/alto della banda), sempre entro `[min, max]`.
3. **Controllo aritmetico certo per stazioni in `'secondi'`:**
   - Sia $T_{\text{sec}} = \sum_{i \in \text{timed}} q_i$ la somma delle stazioni espresse in `'secondi'` in un giro.
   - Vincolo **hard matematico**: $R \cdot T_{\text{sec}} \le \text{timeCapSec}$ (e se tutte le stazioni non sono `secondi`, comunque le sole `secondi` non possono già sforare il cap!). Se già con `q_i = min_i` e `R = 1` (o `R_min`) vale $R \cdot \sum \min_i > \text{timeCapSec}$, la tupla è dichiarata **`status: 'incompatible'`**.
   - Se invece tutte le stazioni sono non-temporizzate (`ripetizioni`, `calorie`, `metri`), l'algoritmo non stima durate: garantisce la coerenza strutturale `(R, N, timeCapSec, DoseBand)` tramite i limiti discreti sopra definiti e restituisce `temporalEvaluability: 'not_evaluable'`, `estimatedDurationSec: null`.

---

### 4.4 Algoritmo `EMOM` (`alternating_station` vs `all_movements`)

**Vincoli contrattuali (`METCON_FORMAT_DOMAIN_POLICIES.emom`):**
- `alternating_station`: `roundsSemantics = 'emom_rotations'`, `structuralRounds = targetRounds` (rotazioni complete delle `N` stazioni), `sharedStationBudget.model = 'independent_per_station'`, `slotWindowSec = intervalSec`, `perStationNominalWindowSec = intervalSec`.
- `all_movements`: `roundsSemantics = 'emom_intervals'`, `structuralRounds = totalIntervals` (`totalDurationSec / intervalSec`), `sharedStationBudget.model = 'shared_cumulative_slot'`, `slotWindowSec = intervalSec`, `perStationNominalWindowSec = intervalSec / N`.
- Separazione netta tra stazioni `'secondi'` (verifica aritmetica esatta) e stazioni non temporizzate (`unverifiable_non_timed_units`).

#### Passo 0 — Ordinamento `emomMode` guidato dal profilo (`emomModePreference`)
Oggi `resolveExactEmomPlansForDuration` (`metconTiming.ts:262-265`) prova sempre `['alternating_station', 'all_movements']` ignorando il profilo. Il motore di prescrizione / coordinatore piani deve rispettare `rule.emomModePreference`:
- `alternating_station_preferred` (`aerobic_endurance`, `strength_endurance`, `power_sprint`, `low_impact_aerobic`, `null`): prova `alternating_station` prima di `all_movements`.
- `all_movements_with_cumulative_cap` (`metabolic_threshold`, quando non forzato `emomMode` dall'utente): può valutare `all_movements` prioritariamente **solo per `N` entro il cap cumulativo** (e se `N` supera il cap per non-timed, degrada su `alternating_station` con diagnosi).

#### Caso A — `EMOM alternating_station` (1 stazione attiva per slot da `intervalSec`)
- **Stazioni in `'secondi'`:**
  - Vincolo **hard**: `range.min <= availableWorkCeilingSec`, dove `availableWorkCeilingSec = intervalSec - minResidualRestSec(profile, intensity, intervalSec)`.
  - Se `range.min > intervalSec` → **incompatibilità matematica**.
  - Se `range.min <= intervalSec` ma viola il margine operativo minimo del profilo (`minResidualRestSec`, es. `power_sprint` che su `60s` richiede margine ampio di recupero anziché `58s` di lavoro): prova prima la fascia `short_explosive` dentro `[range.min, min(range.max, intervalSec - targetMarginSec)]`; se `range.min` già lascia meno del margine desiderato ma `<= intervalSec`, emette `status: 'prescribed_with_warnings'` (o scarta il piano se un altro intervallo `90s`/`120s` soddisfa il margine!).
  - **Nota critica su `power_sprint` + `peak`:** `effectiveRatio` punta a `short_explosive` (fascia bassa-compatta, es. `20–30s` su `60s`), assicurando che `peak` **riduca** la durata della finestra di lavoro rispetto a `controlled` sostenibile, lasciando un ampio `residualRestSec`!
- **Stazioni non temporizzate (`ripetizioni | calorie | metri`):**
  - Finestra per stazione = `intervalSec`. Il rapporto di finestra `windowRatio` non porta più automaticamente a `1.0` su `120s + peak`, ma viene **composto** (capping / media pesata) con la `DoseBand` del `(profile, intensity)` così che su `60s` una stazione `strength_endurance` o `power_sprint` non esca dal proprio target di ripetibilità/margine.

#### Caso B — `EMOM all_movements` (`N` stazioni nello stesso slot da `intervalSec`)
1. **Caso B1 — Tutte le `N` stazioni sono in `'secondi'` (es. cardio + plank + carry):**
   - Vincolo **hard esatto (`exact_seconds_sum`)**:
     $$\sum_{i=0}^{N-1} q_i \le \text{intervalSec} - M_{\text{margin}}(\text{profile}, \text{intensity}, \text{intervalSec})$$
     (e vincolo assoluto insormontabile $\sum_{i=0}^{N-1} \min_i \le \text{intervalSec}$).
   - Se $\sum \min_i > \text{intervalSec}$ → **`status: 'incompatible'`** immediato (oggi in `metconCandidateAdapter` ciascuna delle 4 stazioni ha `min = 20s` → `4 × 20s = 80s > 60s`: la pre-verifica fallisce solo tardi in `validateGeneratedMetcon`).
   - Allocazione del **budget cumulativo totale** $B_{\text{slot}} = \text{intervalSec} - M_{\text{margin}}$ fra le $N$ stazioni proporzionalmente ai rispettivi intervalli ammissibili $[\min_i, \max_i]$, con controllo che ogni $q_i \in [\min_i, \max_i]$ dopo quantizzazione.
2. **Caso B2 — Stazioni non temporizzate (`ripetizioni | calorie | metri`) o miste in `all_movements`:**
   - **Problema critico da risolvere:** senza cadenze note non è calcolabile se `N` esercizi a rep/cal entrino in `intervalSec`, ma `N = 4..6` in `45s/60s` al proprio `range.min` individuale è empiricamente implausibile (inoltre ogni cambio stazione richiede transizione).
   - **Regola strutturale di budget cumulativo (3 opzioni di policy da confermare in §10):**
     - **Opzione EMOM-1 (Raccomandata — Cap strutturale + Share cumulativo):**
       - Imporre un tetto massimo di stazioni non temporizzate in `all_movements` dipendente da `intervalSec`:
         - `intervalSec <= 45s`: max `2` stazioni (preferibilmente `alternating_station`);
         - `intervalSec = 60s`: max `2` stazioni (o `3` solo se almeno 1 è micro-dose semplice `beginner` e profilo `metabolic_threshold`, mai `4..6`);
         - `intervalSec = 90s`: max `3` stazioni;
         - `intervalSec >= 120s`: max `4` stazioni.
       - Se l'utente **non** ha forzato `emomMode = 'all_movements'`, `resolveExactEmomPlansForDuration` scarta il piano `all_movements` oltre soglia e seleziona `alternating_station`. Se l'utente **forza** esplicitamente `all_movements` con `N` oltre soglia per unità non-timed, il motore restituisce `status: 'incompatible'` (con diagnostica esplicita di incompatibilità cumulativa) invece di produrre `6` movimenti a `range.min` in `60s`!
       - Per `N` ammessi (`2..3` dentro cap), ogni stazione riceve una quota frazionata `effectiveShare = (1 / N)` con riduzione di transizione (`transitionReserve`) applicata alla fascia di profilo, invece di applicare un `timeRatio` indipendente cieco.
   - **Stato temporale:** finché almeno 1 stazione non è `'secondi'`, `temporalEvaluability` è `'partially_evaluable'` (se mista) o `'not_evaluable'` (se zero `'secondi'`), `prescribedDurationSec = null`, `estimatedDurationSec = null`, `arithmeticVerificationKind = 'unverifiable_non_timed_units'`.

---

### 4.5 Algoritmo `INTERVAL`

**Vincoli contrattuali (`METCON_FORMAT_DOMAIN_POLICIES.interval` & `intervalEngine.ts`):**
- Distinzione rigorosa tra stazioni `completionTrigger = 'duration'` (`secondi`, `workSec` noto) e `completionTrigger = 'prescription'` (`ripetizioni | calorie | metri`).
- `restMode`, `restAfterEachStationSec`, `restBetweenRoundsSec`, `restAfterSequenceSec`, `includeFinalRest` provengono **esclusivamente** da `intervalOptions`: **vietato inventare pause implicite o rapporti W:R universali quando `restMode === 'none'`**.
- `repeatMode`: `'full_sequence'` vs `'per_station'` (rispetta vincoli D1/D2 di `intervalEngine.ts`: `per_station + between_rounds` vietato; `per_station + after_each_station` applica 1 pausa per stazione dopo le sue `stationRounds` consecutive).

**Formula esatta della durata deterministica di `intervalEngine.ts` (verificata alle righe 223–371):**
Quando **tutte** le `N` stazioni sono `duration` (`secondi`), con `workSec` $w_0, \dots, w_{N-1}$:
- Se `repeatMode === 'full_sequence'` con `rounds = R >= 1`:
  - $\text{WorkPerRound} = \sum_{i=0}^{N-1} w_i$
  - Se `restMode === 'none'`: $D(R) = R \cdot \sum w_i$
  - Se `restMode === 'between_rounds'` (pausa $B$, `includeFinalRest` sempre `false`): $D(R) = R \cdot \sum w_i + (R - 1) \cdot B$
  - Se `restMode === 'after_sequence'` (pausa $S$, `includeFinalRest` default `true`): $D(R) = R \cdot \sum w_i + (R - 1 + \mathbb{I}_{\text{final}}) \cdot S$
  - Se `restMode === 'after_each_station'` (pausa $r_i$ dopo stazione $i$, `includeFinalRest` default `false`): $D(R) = R \cdot \left(\sum w_i + \sum r_i\right) - (1 - \mathbb{I}_{\text{final}}) \cdot r_{N-1}$
- Se `repeatMode === 'per_station'` con ripetizioni $k_i = \text{stationRounds}_i$ (default $R$):
  - $D = \sum_{i=0}^{N-1} k_i \cdot w_i + \text{Rest}_\text{afterEach}(r_i) + \mathbb{I}_{\text{final}} \cdot S$

**Pipeline calibrata in 4 passi:**
1. **Separazione unità per stazione (rispettando `prescriptionUnitMode`):**
   - `timed_only` → solo `'secondi'`; se assente su qualsiasi stazione → `incompatible` (`prescription_unit_unavailable`).
   - `timed_if_available` → preferisce `'secondi'` se disponibile (e se `desiredDurationSec` è richiesto, **deve** verificare se la tupla risulti interamente `secondi`, altrimenti `partially_evaluable`/`not_evaluable` rende `desiredDurationSec` insoddisfacibile per `evaluateIntervalDurationAgainstPolicy`!).
   - `prescription_only` → esclude `'secondi'`; applica `unitPreferenceHint` del profilo tra `ripetizioni`, `metri`, `calorie`.
2. **Calcolo quantità per stazioni `prescription`:**
   - Usa la `DoseBand` di `(profile, effectiveIntensity, N)` + guardrail tecnico `userLevel` + quantizzazione pulita + parità pari. Non converte mai in `secondi` e mantiene `allocatedWindowSec = null`.
3. **Calcolo `workSec` + `rounds` per stazioni `duration`:**
   - **Caso 3a — `desiredDurationSec === null` (`rounds` fissato o default):**
     - Sceglie `workSec` per ogni stazione all'interno della propria `DoseBand` (`short_explosive` per `power_sprint`, medio-lungo per `aerobic_endurance`, ecc.), quantizzato su griglia pulita (`5s` / `10s`, §4.7). Determinismo garantito via tie-break su `seed` solo a parità di distanza dall'ancora di profilo, eliminando la casualità uniforme su `[min, max]`.
   - **Caso 3b — `desiredDurationSec = T_target` con `rounds` esplicito `R` (`per_station` o `full_sequence`):**
     - Calcola la somma target dei lavori per giro: $W_{\text{target}} = \frac{T_{\text{target}} - \text{RestTotale}(R)}{R}$ (in `full_sequence`).
     - Se $W_{\text{target}}$ non è intero positivo o cade fuori da $[\sum \min_i, \sum \max_i]$ → `status: 'incompatible'` immediato in $O(N)$!
     - Altrimenti cerca un vettore discreto su griglia $(w_0, \dots, w_{N-1})$ con $w_i \in [\min_i, \max_i]$ tale che $\sum w_i = W_{\text{target}}$, minimizzando la distanza dalle ancore di `DoseBand` di ciascuna stazione.
   - **Caso 3c — `desiredDurationSec = T_target` con `rounds` NON specificato (`full_sequence`):**
     - Determina l'intervallo matematico esatto dei round ammissibili $[R_{\min}, R_{\max}]$ dai limiti reali dei range della tupla:
       $$C_{\min} = \sum \min_i + \text{cycleRest}, \quad C_{\max} = \sum \max_i + \text{cycleRest}$$
       da cui $R_{\min} = \max(1, \lceil (T_{\text{target}} + \text{tailAdjust}) / C_{\max} \rceil)$, $R_{\max} = \lfloor (T_{\text{target}} + \text{tailAdjust}) / C_{\min} \rfloor$.
     - Per ciascun $R \in [R_{\min}, R_{\max}]$ (tipicamente poche unità, es. `2..12` round — costo quasi nullo rispetto al vecchio `1..10000`!), calcola il $W_{\text{target}}(R)$ esatto:
       - Valuta il vettore quantizzato $(w_0, \dots, w_{N-1})$ su griglia `5s` (fallback `1s` se necessario per centrare esattamente $T_{\text{target}}$ entro `[min_i, max_i]`) che realizza $\sum w_i = W_{\text{target}}(R)$ con il punteggio migliore rispetto a `DoseBand(profile, intensity)` e uniformità/equilibrio tra le stazioni.
     - Se per nessun $R$ esiste somma esatta dentro $[\sum \min_i, \sum \max_i]$ (es. `min === max` che non divide $T_{\text{target}}$) → `status: 'incompatible'` deterministico in $O(N)$!
4. **Coerenza `restMode` vs `profileId` (senza invenzioni):**
   - Il motore non aggiunge pause nascoste se `restMode === 'none'`; se `profileId === 'power_sprint'` con `restMode === 'none'` (o recupero insufficiente rispetto al profilo), mantiene `explicitUserOverrideAllowed: true` e segnala `warning` di coerenza in `compatibilityIssues` (già supportato da `evaluateIntervalProfileCoherence()` in `metconIntervalComposer.ts`).

---

### 4.6 Analisi Interazioni della Matrice `5 Profili × 4 Formati` + Baseline `profileId === null`

Tutte le 20 celle e le 4 baseline nulle di `METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX` e `UNSPECIFIED_PROFILE_FORMAT_BASELINE` (`metconPrescriptionSpec.ts:175-814`) interagiscono con l'algoritmo secondo la tabella operativa seguente:

| Profilo | Formato | Stato coerenza (`M.PS-1`) | Stimolo & `DoseBand` (`ctrl / chal / peak / unspec`) | Leve algoritmiche specifiche | Trigger `warning` | Causa certa di `incompatible` matematica |
|---|---|---|---|---|---|---|
| **`aerobic_endurance`** | `amrap` | `aligned` | `compact_low / moderate_sustainable / balanced_central / moderate_sustainable` | Damping su finestre `>= 16'`; priorità unità cicliche (`cal/m`); riduce dose per `N >= 4`. | `intensity === 'peak'` su movimenti ad alta fatica locale con finestra `>= 20'`. | `movements` vuoto/invalido o range non valido. |
| **`aerobic_endurance`** | `for_time` | `soft_mismatch` | `compact_low / moderate_sustainable / balanced_central / moderate_sustainable` | `rounds` contenuti (`2..4`) dentro `timeCapSec`; dosi regolari senza picchi; privilegia `cal/m`. | `soft_mismatch` ereditato da matrice (pressione cronometrica For Time su stimolo continuo). | `R * sum(secondi) > timeCapSec` con valori `min`. |
| **`aerobic_endurance`** | `emom` | `aligned` | `compact_low / moderate_sustainable / balanced_central / moderate_sustainable` | Preferenza `alternating_station` (`60s/90s`); margine residuo costante nello slot; cap stretto su `all_movements`. | `all_movements` con `N=3` non-timed su `90s`. | `sum(min_secondi) > intervalSec` o `all_movements` oltre cap stazioni non-timed. |
| **`aerobic_endurance`** | `interval` | `partial_approximation` | `moderate_sustainable / balanced_central / moderate_high_density / moderate_sustainable` | Favorisce `secondi` medio-lunghi su griglia `5s/10s`; se `desiredDurationSec`, punta a `rounds` medio-alti continui. | `restMode` molto lungo rispetto al profilo o `partially_evaluable` su stazioni miste. | `timed_only` mancante `secondi`; `desiredDurationSec` irraggiungibile nei `[min, max]`. |
| **`metabolic_threshold`** | `amrap` | `aligned` | `moderate_sustainable / balanced_central / moderate_high_density / balanced_central` | Densità sostenuta (specie `N=2..3`); unit `natural_movement_unit`; frena solo stazioni `advanced`/`heavy_barbell`. | Movimento `heavy_barbell_cycling` o `advanced` frenato sotto tetto tecnico. | Range/input invalido. |
| **`metabolic_threshold`** | `for_time` | `aligned` | `moderate_sustainable / balanced_central / moderate_high_density / balanced_central` | Calibrazione congiunta `(rounds 2..5, dose)` per mantenere turnover costante entro `timeCapSec`. | `timeCapSec` molto stretto rispetto a `N >= 4` stazioni lunghe (riduzione a `2` round). | `R_min * sum(min_secondi) > timeCapSec`. |
| **`metabolic_threshold`** | `emom` | `soft_mismatch` | `moderate_sustainable / balanced_central / moderate_high_density / balanced_central` | `emomModePreference: all_movements_with_cumulative_cap`; margine residuo ridotto ma non zero; quota `1/N` stretta. | `soft_mismatch` (frammentazione a intervalli); margine stretto in `peak`. | `sum(min_secondi) > intervalSec` o `all_movements` non-timed oltre cap (`>= 4` in `60s`). |
| **`metabolic_threshold`** | `interval` | `partial_approximation` | `moderate_sustainable / balanced_central / moderate_high_density / balanced_central` | Lavoro denso centrato sul target di soglia; griglia `5s` su `secondi`. | `partial_approximation` / `restMode` eccessivamente lungo o `none` con `peak`. | `desiredDurationSec` matematicamente impossibile nei bounds. |
| **`strength_endurance`** | `amrap` | `soft_mismatch` | `compact_low / moderate_sustainable / balanced_central / compact_low` | Privilegia `ripetizioni` su resistivi; set compatti (`compact_low` anche per `unspecified`); forte freno su `advanced`. | `soft_mismatch` (assenza di recuperi strutturati tra serie resistivo-muscolari). | Range/parità pari impossibile. |
| **`strength_endurance`** | `for_time` | `soft_mismatch` | `compact_low / moderate_sustainable / balanced_central / moderate_sustainable` | Preferisce round moderati (`2..4`) e set puliti per evitare cedimento tecnico su movimenti con carico (`required`). | `soft_mismatch`; presenza di movimenti `heavy_barbell_cycling` frenati. | `R_min * sum(min_secondi) > timeCapSec`. |
| **`strength_endurance`** | `emom` | `aligned` | `compact_low / moderate_sustainable / balanced_central / moderate_sustainable` | Formato d'elezione in `alternating_station` (`60s/90s`), dose pulita con margine di transizione ordinato. | `all_movements` forzato con `>= 3` stazioni resistivo-carico. | `sum(min_secondi) > intervalSec` o `all_movements` oltre cap. |
| **`strength_endurance`** | `interval` | `partial_approximation` | `compact_low / moderate_sustainable / balanced_central / moderate_sustainable` | Supporta `prescription` (`ripetizioni`) con `restMode` esplicito; guardrail tecnico attivo su `advanced`. | `restMode === 'none'` con `recoveryMarginIntent = explicit_rest_required`; `not_evaluable` con solo `prescription`. | `desiredDurationSec` richiesto su sequenza non interamente `secondi`. |
| **`power_sprint`** | `amrap` | `incompatible` *(override ammesso)* | `compact_low / short_explosive / short_explosive / short_explosive` | Contenimento assoluto nella fascia bassa/esplosiva; non tenta volumi alti nemmeno su `peak`. | **Obbligatorio:** `profile_format_mismatch` (`short_burst_high_rest` incompatibile con AMRAP continuo). | Solo vincoli aritmetici di range/parità. |
| **`power_sprint`** | `for_time` | `incompatible` *(override ammesso)* | `compact_low / short_explosive / short_explosive / short_explosive` | `rounds` minimi (`2..3`) + dosi minime-compatte; forte freno su balistici/olimpici. | **Obbligatorio:** `profile_format_mismatch` (`For Time` continuo). | `R_min * sum(min_secondi) > timeCapSec`. |
| **`power_sprint`** | `emom` | `partial_approximation` | `compact_low / short_explosive / short_explosive / short_explosive` | Priorità `'secondi'` per cardio/ballistic/core/carry; `peak` accorcia lavoro (`short_explosive`) garantendo ampio margine residuo (`>= 45–50%` slot su `alternating_station`). | `partial_approximation` (nessun W:R clinico certificato); slot corto (`30s`) con margine sotto soglia. | `range.min > intervalSec` oppure `all_movements` dove `sum(min_secondi) > intervalSec` o non-timed `N >= 3`. |
| **`power_sprint`** | `interval` | `partial_approximation` | `compact_low / short_explosive / short_explosive / short_explosive` | Seleziona parte bassa-esplosiva di `[min, max]` (mai il massimo); con `peak` durata stazione `<= controlled` per qualità neuromuscolare. | `restMode === 'none'` (assenza recupero esplicito richiesto da profilo). | `desiredDurationSec` richiesto con `rounds` fissato tale da esigere `workSec > short_explosive` o fuori `[min, max]`. |
| **`low_impact_aerobic`** | `amrap` | `aligned` | `compact_low / moderate_sustainable / balanced_central / moderate_sustainable` | Damping morbido su finestre lunghe; favorisce `cal/m` e riduce accumulo per stazione ad alto `N`. | Nessuno (salvo `high_impact` già filtrato a monte). | Range invalido. |
| **`low_impact_aerobic`** | `for_time` | `soft_mismatch` | `compact_low / moderate_sustainable / balanced_central / compact_low` | Round contenuti (`2..3..4`), dosi moderate senza urgenza cronometrica eccessiva. | `soft_mismatch` (pressione tempo su basso impatto). | `R_min * sum(min_secondi) > timeCapSec`. |
| **`low_impact_aerobic`** | `emom` | `aligned` | `compact_low / moderate_sustainable / balanced_central / moderate_sustainable` | `alternating_station` (`60s/90s/120s`) con ampio margine residuo; `all_movements` molto conservativo. | `all_movements` denso. | `sum(min_secondi) > intervalSec` o `all_movements` oltre cap. |
| **`low_impact_aerobic`** | `interval` | `partial_approximation` | `moderate_sustainable / balanced_central / balanced_central / moderate_sustainable` | Lavoro ciclico regolare su griglia (`peak` limitato a `balanced_central`, niente picchi esplosivi). | `restMode === 'none'` su finestra totale lunga. | `desiredDurationSec` irraggiungibile. |
| **`null` (Contestuale)** | `amrap / for_time / emom / interval` | `null` (`coherent: true`) | `unspecified` → `moderate_sustainable` (`compact_low / balanced_central / moderate_high_density` per `amrap/for_time/interval`; `compact_low / moderate_sustainable / balanced_central` per `emom`) | Nessuna inferenza di profilo; modulazione pura su `(format, effectiveIntensity, N, timeWindow, technicalGuardrail)`. | Solo se violazioni margine EMOM o non-valutabilità parziale. | Identiche cause matematiche per formato. |

---

### 4.7 Regole Esplicite di Selezione Unità e Quantizzazione

#### Selezione dell'unità (zero conversioni implicite)
1. **Ambito consentito:** solo le unità realmente presenti in `movement.availablePrescriptions` (mai convertire `rep <-> sec` o `cal <-> m`).
2. **Precedenza deterministica per formato & profilo:**
   - **`INTERVAL`:** rispetta prima `prescriptionUnitMode` (`timed_only` → solo `secondi`; `timed_if_available` → `secondi` se disponibile, ma se `desiredDurationSec` è impostato e almeno una stazione manca di `secondi`, la sequenza resta non valutabile e fallisce `desiredDurationSec`; `prescription_only` → esclude `secondi` e applica l'ordine profilo).
   - **`EMOM`:** se `profileId === 'power_sprint'` su cardio/ballistic/locomotion/core/carry, o se il pattern è intrinsecamente temporizzato (`core_stability`, `carry`), prioritizza `'secondi'`; inoltre in `all_movements`, se **tutte** le stazioni della tupla possiedono `'secondi'`, valuta prioritariamente l'uso unificato di `'secondi'` per consentire la verifica aritmetica esatta `exact_seconds_sum`.
   - **`AMRAP` / `FOR TIME`:** rispetta l'unità naturale (non trasformare in timer nascosto con `'secondi'` salvo movimenti solo-`secondi` come isometrie); applica `rule.unitPreferenceHint`:
     - `favor_cyclic_distance_or_calories` (`aerobic_endurance`, `low_impact_aerobic`): su cardio preferisce `calorie` / `metri` (secondo `preferCalories` o alternanza deterministica) rispetto a `secondi`;
     - `favor_reps_for_resistance` (`strength_endurance`): su varianti miste non cardio preferisce `ripetizioni`;
     - `natural_movement_unit`: conserva la precedenza naturale (`farmer_walk -> metri`, cardio `calorie > metri`, funzionali `ripetizioni`).

#### Quantizzazione per unità (invariante assoluto: $q \in [\min, \max] \land q > 0$)

| Unità | Regola di griglia proposta | Gestione casi limite (`min === max`, span ridotto, parità) | Esempi concreti dal catalogo reale |
|---|---|---|---|
| **`ripetizioni`** | Interi (`step = 1`). Se `requiresEvenRepCount(laterality, 'ripetizioni')` (`unilateral` \| `alternating`): restringe i candidati esclusivamente a `getEvenIntegersInRange(min, max)` e seleziona l'intero pari più vicino al target (tie-break verso il basso per sicurezza/margine se equidistante). | Se `min === max`: restituisce direttamente `min` (validando parità pari se laterale; se nessun pari esiste, errore già bloccato da `validateMetconPrescriptionContext`). Mai `< 1` né `< min`. | `camminata_affondi` (`alternating`, `[12, 24]`): target `15.4` → `16` (o `14` se guardrail/damping); `muscle_up` (`bilateral`, `[2, 8]`): `3..6`. |
| **`secondi`** | **Griglia adattiva allo span:**<br>- Se esistono multipli di `10s` (almeno 3 punti) e `span >= 40s` in `INTERVAL`/`EMOM` ampio → preferenza `5s` (o `10s` per `span >= 90s` fuori da fine-tuning `desiredDurationSec`).<br>- Altrimenti **griglia `5s`** (`{v ∈ [min, max] : v % 5 === 0}`), purché il set non sia vuoto e non collassi a 1 solo punto quando `span >= 5`.<br>- Fallback `1s` se nessun multiplo di `5s` cade in `[min, max]` **oppure** nella ricerca esatta di `desiredDurationSec` in `INTERVAL` solo se la griglia `5s` non trova soluzione esatta. | Se `min === max` (es. `37s` custom): restituisce esattamente `37s` senza arrotondamento forzato a `35s` o `40s`! Clamp rigoroso a `<= min(max, slotCap)`. Mai `0s`. | `air_bike` (`[20, 120]`): griglia `5s` (`20, 25, 30, ..., 120`), con `power_sprint + peak` → `20s` o `25s` anziché `101s`! Range custom `[22, 24]` → griglia `1s` (`22, 23, 24`). |
| **`metri`** | **Griglia multi-scala sul valore `max` / `span` del movimento:**<br>- Scala piccola (`max <= 100` e `span <= 80`, es. carry/affondi): **step `5m`** (`15, 20, 25, 30` o `10m` per carry `[20..80]` → `20, 30, 40, 50, 60, 70, 80`).<br>- Scala media (`100 < max <= 250`, es. `shuttle_run_metcon` `40..200`): **step `20m` o `25m`** (`40, 60, 80, 100, ...` o `50, 75, 100...`).<br>- Scala grande (`max > 250`, es. `vogatore` `200..1000`, `corsa_libera` `200..1600`): **step `50m`** (o `100m` se `span >= 600`).<br>Fallback a step dimezzato (`25m -> 10m -> 5m -> 1m`) se la griglia non produce punti validi dentro `[min, max]`. | Se `min === max` (es. `75m` o `33m`): restituisce `min`. Evita valori assurdi come `23m` o `48m` su `farmer_walk` (`20..80`). | `camminata_affondi` (`[15, 30]`): griglia `5m` → `{15, 20, 25, 30}`.<br>`farmer_walk` (`[20, 80]`): griglia `10m` → `{20, 30, 40, 50, 60, 70, 80}`.<br>`corsa_libera` (`[200, 1600]`): griglia `50m`/`100m`. |
| **`calorie`** | **Interi (`step = 1`, opzionale `step = 2` solo se `span >= 14`):** dato che tutte le `7` varianti reali hanno `min ∈ {8, 10}`, `max ∈ {25, 30}` e `span ∈ [15, 20]`, uno step fisso `5 cal` lascierebbe solo 3–4 valori totali (perdendo risoluzione fra `controlled`, `challenging`, `peak` e `N`). Lo step `1 cal` (o `2 cal` per span `>= 14` con fallback `1 cal` su span stretti) garantisce granularità reale senza uscire dal range. | Se `min === max`: restituisce `min`. Mai `0 cal`. | `air_bike` (`[8, 25]`): `controlled` (`10–12`), `challenging` (`14–16`), `peak` (`18–20`) invece che un salto grezzo `10 -> 15 -> 20`. |

---

## 5. Strategia Preferenziale e Alternative Confrontate

| Criterio | **Strategia A — Scaling Parametrico Continuo sui Range** *(estensione lineare di `scalePrescriptionForDuration`)* | **Strategia B — Lookup Semantico Discreto (`DoseBand` → Ratio Fissi)** | **Strategia C — Ricerca Discreta Vincolata Congiunta (CSP puro)** | **Strategia Raccomandata — Ibrida B + C (`Band-Anchored Bounded Joint Search`)** |
|---|---|---|---|---|
| **Meccanismo** | Calcola un singolo `ratio ∈ [0, 1]` con somma pesata di offset (`profile + intensity + duration + N`), poi arrotonda indipendentemente. | Mappa `(profile, format, intensity)` a una `DoseBand` (`compact_low`, ecc.) e sceglie direttamente l'ancora centrale della banda su griglia. | Esplora combinazioni `(unit_i, dose_i, rounds)` dentro i vincoli hard (`EMOM sum`, `INTERVAL desiredDurationSec`, `For Time cap`) ottimizzando una funzione obiettivo di equilibrio. | **Fase 1 (B):** `(profile, format, intensity, window, N, technicalGuardrail)` fissano per ciascuna stazione una `DoseBand` target (ancora + banda ammissibile su griglia quantizzata).<br>**Fase 2 (C):** Su `FOR TIME`, `EMOM all_movements` e `INTERVAL desiredDurationSec`, esegue una ricerca discreta **limitata ai candidati su griglia nella banda (e fallback nell'intero `[min, max]`)** per soddisfare esattamente budget cumulativo / round / `desiredDurationSec`. |
| **Gestione `FOR TIME` cap & `EMOM all_movements`** | Scarsa: il calcolo stazione-per-stazione non vede la somma cumulativa né accoppia `(rounds, dose)`. | Media: sa modulare la banda ma non risolve esattamente un vincolo di somma `sum(secondi) <= slot`. | Ottima sui vincoli aritmetici, ma senza `DoseBand` di partenza tende a oscillare arbitrariamente tra soluzioni matematicamente equivalenti (es. `20s+60s` vs `40s+40s`). | **Ottima:** le ancore `DoseBand` guidano la distribuzione equa tra stazioni; il solver discreto garantisce rispetto aritmetico del budget cumulativo/cap. |
| **Gestione `INTERVAL desiredDurationSec`** | Inefficace (fallisce sui divisori). | Inefficace (una sola ancora fissa spesso non divide `desiredDurationSec`). | Rischia di deformare le stazioni pur di trovare un divisore, perdendo coerenza col profilo. | **Ottima:** cerca `R` nel range esatto $[R_{\min}, R_{\max}]$ e sceglie i `workSec` su griglia `5s` (fallback `1s`) più vicini alle ancore `DoseBand` del profilo. |
| **Determinismo & complessità computazionale** | $O(N)$, deterministica. | $O(N)$, deterministica. | Potenzialmente esponenziale su `N=6` se non limitata su griglia/bande. | **$O(N)$ per `AMRAP` / `EMOM alternating`; $O(N \cdot |R|)$ / ricerca bounded (< 1 ms per tupla con `N <= 6` su griglie discrete)**, 100% deterministica con tie-break lessicografico/`seed`. |
| **Impatto su budget `64` / `2400`** | Basso, ma produce scarti `INTERVAL` / `EMOM` tardi. | Ridotto ma non elimina `unsupported_temporal_target`. | Riduce gli scarti ma aumenta il costo per tupla se non limitata. | **Minimo consumo di budget:** pre-calcola prescrizioni già valide rispetto ai vincoli aritmetici/temporali prima di `validateCandidateWithGlobalBudget(64)`. |
| **Rischio di regressione test esistenti** | Basso (ma non risolve i difetti P0). | Medio (richiede aggiornamento test statici legacy). | Alto se non ancorata semanticamente. | **Controllato:** preserva tutti gli invarianti temporali P0, richiede solo l'aggiornamento mirato dei vecchi test che asserivano `0.5` fisso (`For Time`) e `rounds = 3/4/5` fissi (`metconProtocolTimingP0.test.ts`, `metconCandidateAdapter.test.ts`). |

**Verdetto:** Adottare la **Strategia Ibrida B + C** come architettura unica di `metconPrescriptionEngine.ts`.

---

## 6. Matrice di Simulazione Estesa

> Nota metodologica: nella colonna *Esito temporale & quantità attese* non compaiono **mai** stime numeriche inventate di durata di completamento per movimenti non in `'secondi'`, né carichi numerici `weightKg`. Dove la quantità è esemplificata, deriva rigorosamente dai range reali di `INITIAL_EXERCISE_VARIANTS` (§2.3) applicando le griglie (§4.7) e i contratti `M.PS-1`.

| ID | Profilo | Formato | Intensità | `N` & Composizione / Unità | Range / Finestra | Stato `temporalEvaluability` & Output Strutturale Atteso | Comportamento Prescrittivo Atteso (Modello Ibrido B+C) |
|---|---|---|---|---|---|---|---|
| **S-01** | `aerobic_endurance` | `amrap` | `challenging` | `N=3`: Vogatore (`cal 10..30`), Air Squat (`rep 10..35`), Push-up (`rep 6..20`) | Finestra `20'` (`1200s`) | `not_evaluable`, `structuralRounds: null`, `prescribedDurationSec: null`, `estimatedDurationSec: null` | Vogatore sceglie `'calorie'` (hint ciclico). Damping per finestra `>= 16'` porta dosi su fascia `compact_low/moderate_sustainable` (es. `14 cal`, `18 Air Squat`, `10 Push-up`) per continuità non-lineare senza crollo locale. |
| **S-02** | `aerobic_endurance` | `amrap` | `null` *(unspecified)* | Stessa composizione `S-01` | Finestra `10'` (`600s`) | `not_evaluable`, `structuralRounds: null` | `effectiveIntensity.status = 'unspecified'` → usa `unspecifiedIntensityDoseBand` (`moderate_sustainable`), distinta da `challenging` se diverso nel profilo; nessun damping da finestra lunga (`<= 16'`). |
| **S-03** | `metabolic_threshold` | `for_time` | `peak` | `N=5`: Corsa (`metri 200..1600`), Box Jump (`rep 8..20`), Bear Hug (`metri 20..60`), Rack Walk (`metri 20..60`), Thruster (`rep 5..15`) | `timeCapSec: 360s` (`6'`) | `not_evaluable`, `structuralRounds: 2` (o `3` max compatto), `estimatedDurationSec: null` | **Elimina bug `s42` (`5 round × 900m`)**: cap breve `6'` + `N=5` con corsa+2 carry riduce `structuralRounds` a `2` e contiene corsa/carry nella fascia bassa-centrale (`200–300m`, `20–30m`) + guardrail su Thruster; `timeCapSec` trattato solo come cap. |
| **S-04** | `metabolic_threshold` | `for_time` | `controlled` | `N=2`: KB Swing (`rep 10..25`), Burpee (`rep 6..20`) | `timeCapSec: 1800s` (`30'`) | `not_evaluable`, `structuralRounds: 3..4`, `estimatedDurationSec: null` | Cap ampio `30'` **non** moltiplica per `5×` né i round né le rep; resta su fascia `moderate_sustainable` (`14–16` Swing, `10–12` Burpee × `3–4` round), lasciando il `30'` come tetto di sicurezza. |
| **S-05** | `strength_endurance` | `emom` | `controlled` | `N=3` (`alternating`): Front Squat (`rep 5..12`, `advanced/conditional`), Push Press DB (`rep 6..16`), Farmer Walk (`sec 20..60` o `m 20..80`) | `12'`, `intervalSec: 60s`, `4` rotazioni | `not_evaluable` (presenti `rep`), `structuralRounds: 4` (`emom_rotations`) | `alternating_station_preferred`: dosi `compact_low` (`6` Front Squat con guardrail tecnico, `8` Push Press, `30s` o `30m` Farmer Walk) lasciando ampio margine ordinato nello slot `60s`. |
| **S-06** | `strength_endurance` | `emom` | `peak` | `N=4` (`all_movements` forzato dall'utente): tutto in `'ripetizioni'` (es. Squat, Push-up, Row, V-up) | `12'`, `intervalSec: 60s` | **`status: 'incompatible'`**, `temporalEvaluability: 'not_evaluable'`, `prescribedQuantity: null` | Violazione della regola cumulativa `all_movements`: `4` stazioni non-timed in `60s` eccede il tetto di sicurezza stazioni condivise (`max 2–3`). Non emette `4 × range.min` né coercisce a `0`. |
| **S-07** | `power_sprint` | `emom` | `peak` vs `controlled` | `N=2` (`alternating`): Air Bike (`sec 20..120`), Shuttle Run (`sec 20..90`) | `10'`, `intervalSec: 60s`, `5` rotazioni | **`evaluable`**, `prescribedDurationSec: 600`, `estimatedDurationSec: null`, `arithmeticVerificationKind: 'exact_seconds_sum'` | Con `controlled` (`compact_low`): `25–30s` lavoro (`30–35s` recupero residuo). Con `peak` (`short_explosive`): `20s` lavoro (`40s` recupero residuo = 67% margine!). `peak` **non** spinge a `60s`. |
| **S-08** | `power_sprint` | `interval` | `peak` | `N=2` (`timed_only`): Air Bike (`sec 20..120`), SkiErg (`sec 20..120`), `restMode: 'between_rounds'`, `restBetweenRoundsSec: 40` | `desiredDurationSec: 600` (`rounds` omesso) | **`evaluable`**, `structuralRounds: R` esatto, `prescribedDurationSec: 600` | Su griglia `5s` cerca `workSec` nella banda `short_explosive` (`20..35s`). Esempio valido: `w0=20s, w1=20s` → ciclo `40s + 40s rest = 80s`, se `T=600` (no final rest: `R*40 + (R-1)*40 = 80R - 40 = 600` → **`R = 8` esatto**!). Risolto in 1 colpo senza fallimenti PRNG! |
| **S-09** | `low_impact_aerobic` | `interval` | `challenging` | `N=3` (**misto** `timed_if_available`): Vogatore (`sec 30..180`), Farmer Walk (`sec 20..60`), Air Squat (`rep 10..35`) | `rounds: 4`, `restMode: 'after_each_station'`, `rest: 15s`, `desiredDurationSec: null` | **`partially_evaluable`**, `prescribedDurationSec: null`, `estimatedDurationSec: null`, `arithmeticVerificationKind: 'unverifiable_non_timed_units'` | Vogatore & Farmer Walk usano `secondi` (`60–75s` / `35–40s` su griglia `5s`); Air Squat resta `ripetizioni` (`18–20` rep) e **non** viene convertito in `secondi`. |
| **S-10** | `strength_endurance` | `interval` | `controlled` | `N=2` (`prescription_only`): Renegade Row (`alternating`, `rep 8..20`), Walking Lunges DB (`alternating`, `metri 15..30` o `rep 10..24`) | `rounds: 3`, `restMode: 'none'` | `not_evaluable`, `prescribedDurationSec: null`, **warning** `explicit_rest_required` con `restMode='none'` | `evenParityRequired = true`: quantità rigorosamente pari (`10` o `12` rep per Renegade Row; `20m` o `12/14` rep per Affondi). |
| **S-11** | `power_sprint` | `amrap` *(override utente)* | `challenging` | `N=2`: KB Swing (`rep 10..25`), Box Jump (`rep 8..20`) | Finestra `8'` (`480s`) | `not_evaluable`, `structuralRounds: null`, `status: 'prescribed_with_warnings'` (`profileFormatCompatibility: 'incompatible'`) | Override utente rispettato (`explicitUserOverrideAllowed: true`); emette warning esplicito di incompatibilità `short_burst_high_rest` su AMRAP, contenendo le dosi in `short_explosive` (`10–12` Swing, `8–10` Box Jump). |
| **S-12** | `null` | `emom` | `null` | `N=6` (`all_movements`): tutti `secondi` custom con `[min=15, max=15]` (range fisso `min === max`) | `6'`, `intervalSec: 60s` | **`status: 'incompatible'`**, `temporalEvaluability: 'not_evaluable'` | `6 × 15s = 90s > 60s`: impossibilità aritmetica certa rilevata prima della validazione senza coercire alcun numero a `0`. |
| **S-13** | Qualsiasi | `interval` | `challenging` | `N=2` (`timed_only`): due stazioni con range fisso `min === max = 25s`, `restMode: 'none'` | `desiredDurationSec: 120s` | **`status: 'incompatible'`**, `temporalEvaluability: 'not_evaluable'` | Ciclo fisso `25 + 25 = 50s`. Nessun intero `R` soddisfa `50 * R = 120` (`R=2 -> 100s`, `R=3 -> 150s`). Rigetto istantaneo in $O(1)$. |
| **S-14** | `metabolic_threshold` | `emom` | `challenging` | `N=3` (`all_movements`): Plank (`sec 20..60`), Farmer Walk (`sec 20..60`), Shuttle Run (`sec 20..90`) | `12'`, `intervalSec: 60s` | **`status: 'incompatible'`** su `60s` (o successo su `90s`/`120s`) | Su `60s`: `20s + 20s + 20s = 60s` (`0s` transizione residua!). Se il profilo impone margine minimo `> 0s` in `all_movements`, scarta `60s` e seleziona `90s` (`exactPlan` successivo) dove `sum(20+20+25)=65s` con `25s` margine! |
| **S-15** | `aerobic_endurance` | `for_time` | `challenging` | `N=2` (tutto `'secondi'` custom `min=100, max=200`), `R_min=2` | `timeCapSec: 180s` (`3'`) | **`status: 'incompatible'`**, `temporalEvaluability: 'not_evaluable'` | Con `R=2`: `2 × (100+100) = 400s > 180s`; persino con `R=1`: `200s > 180s`. Violazione aritmetica certa di cap inferiore rilevata subito. |

---

## 7. Contratto del Futuro Modulo `src/utils/metconPrescriptionEngine.ts`

### 7.1 Firma e Pipeline Interna Pura (Zero Side-Effect)

Il futuro modulo puro esporrà una funzione principale deterministica (più helper granulari esportati per unit test):

```ts
export interface PrescribeMetconOptions {
  readonly seed?: string; // usato esclusivamente per tie-break deterministici a parità di distanza
  readonly applyTechnicalGuardrail?: boolean; // default true
}

export function prescribeMetconComposition(
  context: MetconPrescriptionContext,
  options?: PrescribeMetconOptions
): MetconPrescriptionResult
```

**Flusso interno a 8 stadi (riusando integralmente i contratti `M.PS-1` / `M.PS-1-R1`):**
1. **Validazione strutturale input (`validateMetconPrescriptionContext(context)`):**
   - Fail-closed su `format`, `profileId`, `movements.length === stationsCount`, `effectiveIntensity`, `athleticCapacity.status === 'missing'`, range `min > 0`, `max >= min`, parità pari esistente.
   - Se `!ctxRes.ok`: restituisce `MetconPrescriptionResult` con `status: 'incompatible'`, `prescribedQuantity: null` sulle stazioni, `temporalEvaluability: 'not_applicable'`.
2. **Risoluzione Policy & Regola Matrice (`getFormatDomainPolicy(format)` + `getProfileFormatPrescriptionRule(profileId, format)`):**
   - Determina `activeDoseBand` usando `effectiveIntensity.status === 'specified' ? rule.intensityDoseBands[level] : rule.unspecifiedIntensityDoseBand` (rispettando `null !== 'challenging'`).
   - Emette eventuale `compatibilityIssue` (`profile_format_mismatch` / `soft_mismatch`) coerente con `rule.coherenceStatus` senza mai bloccare l'override utente.
3. **Selezione Unità per Stazione (`resolveStationUnits(context, rule)`):**
   - Seleziona `chosenUnit` reale in `availablePrescriptions` (no conversioni), rispettando `intervalOptions.prescriptionUnitMode`, `EMOM` timing/profile rules e `rule.unitPreferenceHint`.
   - Determina subito `evenParityRequired = requiresEvenRepCount(laterality, chosenUnit)`.
4. **Calcolo `structuralRounds` e Budget Condiviso (`solveFormatStructureAndBudget(...)`):**
   - `amrap`: `structuralRounds = null`, modula le finestre `DoseBand` per `windowDurationSec` (damping > 16') e `N`.
   - `for_time`: seleziona `structuralRounds` congiunto a `timeCapSec`, `N`, `rule`, verifica bound aritmetico certo per eventuali stazioni `secondi`.
   - `emom`: separa `alternating_station` (margine per slot) da `all_movements` (somma esatta `<= intervalSec - margin` su `secondi`, oppure controllo cap `N` + share cumulativo `1/N` su non-timed).
   - `interval`: separa `duration` da `prescription`, applica equazione esatta di `intervalEngine.ts` per risolvere `(workSec_i, rounds)` rispetto a `desiredDurationSec` e `restMode`.
5. **Applicazione Guardrail Tecnico `userLevel` (`applyTechnicalExecutionGuardrail(...)`):**
   - Esclusivamente per stazioni con `technicalComplexity === 'advanced'` o restrizioni `technical_skill_required` / `heavy_barbell_cycling`: limita l'ancora massima di banda (es. non oltre il tetto tecnico della fascia) sotto alta fatica/finestre lunghe o `FOR TIME`/`AMRAP`, **senza** mai creare progressioni monotone di volume su `userLevel`.
6. **Quantizzazione & Snap Parità (`quantizeStationQuantity(...)`):**
   - Quantizza sulle griglie di §4.7 dentro `[range.min, effectiveMax]`, preservando `min === max`, parità pari obbligatoria e divieto assoluto di valori `<= 0`.
7. **Assemblaggio `MetconPrescriptionResult` & Diagnostica Tracciabile:**
   - Popola `stations`, `sharedStationBudget`, `temporalEvaluability` (`evaluable | partially_evaluable | not_evaluable`), `prescribedDurationSec` (solo se `evaluable`), `estimatedDurationSec: null`, `decisionSummary` e `rationale`.
8. **Auto-verifica Invarianti (`validateMetconPrescriptionResultInvariants(result, context.movements)`):**
   - Asserisce in uscita (e nei test) che l'oggetto prodotto soddisfi al 100% tutte le regole contrattuali `M.PS-1-R1`.

### 7.2 Punti Esatti di Integrazione Futura (Non Modificati in M.PS-2-A)

1. **Integrazione `M.PS-2` (Legacy: `AMRAP`, `FOR TIME`, `EMOM` in `src/utils/metconGenerator.ts`):**
   - **`prefilterBuildableCandidates()` (`1433-1465`):** trasformato in controllo leggero di *esistenza almeno 1 unità ammissibile* (per `EMOM`: `min <= availableSec` su `'secondi'`, e pre-check di cap `N` in `all_movements`), rimuovendo la costruzione congelata di `MetconMovementItem` prima della tupla.
   - **`resolveExactEmomPlansForDuration()` (`metconTiming.ts:218-322`):** opzionale parametro `preferredModeOrder?: readonly MetconEmomMode[]` guidato da `rule.emomModePreference` (preservando la precedenza quando `options.emomMode` è esplicito).
   - **`assembleAndValidateCandidate()` (`metconGenerator.ts:2644-2937`):** costruisce `MetconPrescriptionMovementDescriptor[]` dai `CandidateTuple` (per `cardio` + `functional`), chiama `buildMetconPrescriptionContext(...)` → `prescribeMetconComposition(...)`, popola `targetRounds` (`FOR TIME`) e `MetconMovementItem[]` prima di `validateCandidateWithGlobalBudget()`.
   - **Nota sui budget (`2400` / `64`):** se in `EMOM all_movements` o `FOR TIME` la tupla dovesse risultare `incompatible` prima di chiamare `validateCandidateWithGlobalBudget()`, è necessario decidere contabilmente se incrementare o tracciare il rigetto di prescrizione (evitando cicli muti su `2400` tuple, esattamente come raccomandato in `M.PS-0`).
2. **Integrazione `M.PS-3` (`INTERVAL` in `src/utils/metconIntervalComposer.ts`):**
   - **`composeIntervalSequence()` (`1030-1283`):** sostituisce `selectPrescriptionRange()` + `selectDeterministicPrescriptionValue()` + ciclo cieco `1..10000` con chiamata a `buildMetconPrescriptionContext({ format: 'interval', ... })` → `prescribeMetconComposition()`, ricevendo `stations[]` (già quantizzate/divisibili) e `structuralRounds`. Costruisce quindi `MetconIntervalSequenceSpec` e lo verifica una sola volta tramite `buildIntervalExecutionPlan()`.
3. **Integrazione `M.PS-4` (`loadGuidance` qualitativa):**
   - A valle del `MetconPrescriptionResult`, mapperà `loadMode ∈ {'required', 'optional'}` in guida qualitativa testuale/strutturata lasciando `weightKg: undefined`.

---

## 8. Parametri Numerici e Relative Giustificazioni

Per impedire che soglie euristiche vengano scambiate per leggi fisiologiche o certezze statistiche, tutti i parametri proposti sono classificati in **tre livelli rigorosi**:

### Categoria A — Parametri Già Ancorati ai Contratti o Aritmeticamente Certi
| Parametro | Valore / Dominio | Fonte verificata |
|---|---|---|
| Limite stazioni totali `N` | `1..6` (`METCON_MAX_TOTAL_MOVEMENTS = 6`) | `src/utils/metconProfiles.ts` |
| Durata massima policy protocollo | `2100s` (`35 min`) | `src/utils/metconDurationPolicy.ts` |
| Intervalli EMOM standard | `[30, 45, 60, 90, 120]` s | `src/utils/metconTiming.ts:211-212` |
| Somma massima EMOM `secondi` (`all_movements`) | $\sum q_i \le \text{intervalSec}$ (hard insuperabile) | `evaluateEmomTemporalFeasibility()` (`metconTiming.ts`) |
| Equazione esatta `INTERVAL` `desiredDurationSec` | Formula ciclo di `intervalEngine.ts` (errore `<= 1e-6`) | `src/utils/intervalEngine.ts:223-371` |
| Parità pari laterale | `value >= 2 && value % 2 === 0` (`unilateral`/`alternating`, `ripetizioni`) | `src/utils/metconCatalog.ts` |
| Margini e range per variante | `[range.min, range.max]` reali delle `73` varianti | `src/data/defaultVariants.ts` |

### Categoria B — Parametri Euristici di Taratura Proposti *(Richiedono Approvazione Utente prima di `M.PS-2`)*

| Parametro proposto | Valore / Tabella candidata | Giustificazione di dominio (non fisiologica) |
|---|---|---|
| **Finestre `[lowRatio, highRatio]` delle 5 `DoseBand` dentro `[min, max]`** | - `short_explosive`: `[0.00, 0.28]` (ancora `0.15`)<br>- `compact_low`: `[0.15, 0.40]` (ancora `0.28`)<br>- `moderate_sustainable`: `[0.30, 0.55]` (ancora `0.42`)<br>- `balanced_central`: `[0.42, 0.68]` (ancora `0.55`)<br>- `moderate_high_density`: `[0.58, 0.85]` (ancora `0.72`) | Offre 5 zone distinte e sovrapposte in modo morbido dentro i range reali (es. su `air_bike [20..120s]`: `short_explosive` ≈ `25–45s` / `20–35s` con margini, `compact_low` ≈ `35–60s`, `moderate_sustainable` ≈ `50–75s`, `balanced_central` ≈ `60–90s`, `moderate_high_density` ≈ `80–105s`), evitando gli estremi `0.0` (sempre minimo) e `1.0` (sempre massimo assoluto). |
| **Damping finestra lunga `AMRAP`** | Soglia inizio damping: `> 960s` (`16 min`); riduzione lineare fino a `-0.12` (sulle `2100s` = `35 min`), clampata entro `[0, 1]`. | Garantisce invarianza/sostenibilità tra `9'` e `15'` (coerente con i test P0 esistenti) e contiene leggermente la densità per giro su `20'–35'`. |
| **Riduzione per cardinalità `N` (`AMRAP` / `FOR TIME`)** | `N=2`: `+0.03` (se non resistivo/tecnico); `N=3`: `0`; `N=4`: `-0.05`; `N=5`: `-0.09`; `N=6`: `-0.12`. | Compensa l'aumento della durata del singolo giro al crescere di `N` senza comprimere tutto a `range.min`. |
| **Matrice `structuralRounds` candidato in `FOR TIME`** | - Cap `<= 480s` (`<= 8'`): `N <= 3` → `{2, 3, 4}` (preferito `3`); `N >= 4` → `{2, 3}` (preferito `2` se presenti `corsa`/`carry`).<br>- Cap `540..900s` (`9–15'`): `{3, 4}` (o `{2, 3}` con `power_sprint`).<br>- Cap `> 900s` (`> 15'`): `{3, 4, 5}` modulati da profilo/intensità (mai moltiplicando per `cap`). | Elimina l'assurdità `5 round in 6'` preservando i cap ampi come tetti superiori e non obiettivi di riempimento. |
| **Margini operativi minimi residui `EMOM` (solo per stazioni `secondi`)** | - `alternating_station`: `power_sprint + peak` → lavoro max `<= 50%` slot (o margine min `>= 25s` su `60s`, `>= 15s` su `30s`, `>= 40s` su `90s`); altri profili → margine minimo transizione `>= 10s` (o `15%` slot con `controlled`, `5s..10s` minimo assoluto su `30s`).<br>- `all_movements`: riserva di transizione tra stazioni `(N - 1) * 3s` + margine fine slot `>= 8s..10s`. | Impedisce `60s` di lavoro su `60s` di slot e tiene conto del cambio reale tra postazioni in `all_movements`. Nota: sono **margini di programmazione**, non soglie fisiologiche di recupero. |
| **Tetto stazioni non temporizzate in `EMOM all_movements`** | `intervalSec <= 45s` → max `2` stazioni; `60s` → max `2` (`3` solo se `metabolic_threshold` senza gesti complessi); `90s` → max `3`; `120s` → max `4`. | Previene l'impossibilità empirica di `4..6` movimenti a `rep/cal` dentro un solo minuto. |
| **Guardrail tecnico `userLevel` (`advanced` / `technical_skill_required` / `heavy_barbell_cycling`)** | Limita `anchorRatio` massimo della stazione tecnica a `<= 0.50` (o `<= 0.35` in `AMRAP >= 16'` / `FOR TIME >= 4` round / `N >= 4`), senza mai alzare il volume per `advanced` su esercizi semplici. | Protegge la qualità esecutiva dei gesti complessi sotto fatica senza violare D1 (`userLevel != athleticCapacity`). |
| **Step di quantizzazione per `metri` / `secondi` / `calorie`** | `secondi`: `5s` (`10s` su span >= 90s se non serve fine-tuning `desiredDurationSec`, fallback `1s`).<br>`metri`: `5m` (`max <= 100`), `25m`/`20m` (`100 < max <= 250`), `50m`/`100m` (`max > 250`).<br>`calorie`: `1 cal` (oppure `2 cal` se `span >= 14`). | Elimina output bizzarri (`101s`, `38m`) rispettando tutte le scale reali (`15..30m` fino a `200..1600m`). |

### Categoria C — Parametri NON Determinati (Assenti nei Dati / Vietati Senza Telemetria Reale)

| Parametro | Stato corrente | Trattamento obbligatorio |
|---|---|---|
| Velocità esecutiva (`sec/rep`), velocità corsa/ergometro (`m/s`), tempo `cal/sec` | **Non determinato** | Nessuna stima di completamento; `temporalEvaluability` resta `not_evaluable` / `partially_evaluable`; `estimatedDurationSec = null`. |
| Tempi esatti di transizione fisica in palestra (layout stanza/attrezzi) | **Non determinato** | Solo riserva convenzionale di slot in `EMOM all_movements` dichiarata come parametro euristico di programmazione. |
| Capacità atletica / aerobica / soglia lattacida individuale | **Non determinato** (`athleticCapacity.status = 'missing'`) | Baseline conservativa neutra; nessuna deduzione da `userLevel`, peso o forza. |
| Carichi numerici METCON (`weightKg`, `%1RM`, `e1RM`) | **Non determinato** | `weightKg` resta `undefined` fino a `M.PS-4` (`loadGuidance` qualitativa) o input esplicito utente. |
| Rapporti fisiologici `W:R` ottimali universali per età/obiettivo | **Non determinato** | In `INTERVAL` si usa solo `restMode` esplicito; nessun rest nascosto. |

---

## 9. Rischi, Limiti e Separazione dei Livelli di Validità

### 9.1 Separazione rigorosa dei 5 piani di valutazione

Il futuro `metconPrescriptionEngine.ts` e la relativa documentazione diagnostica devono mantenere separati cinque concetti che non vanno mai confusi tra loro:

1. **Fattibilità aritmetica:** verifica certa sulle grandezze dichiarate (`min <= q <= max`, parità pari laterale, `sum(secondi) <= slot EMOM`, `R * sum(secondi) <= timeCapSec`, ciclo `INTERVAL` che divide `desiredDurationSec`). È binaria e deterministica.
2. **Fattibilità temporale certificata (`temporalEvaluability`):** proprietà di `MetconPrescriptionResult` che vale `'evaluable'` **solo** quando tutte le stazioni sono in `'secondi'` con orologio deterministico (`EMOM` o `INTERVAL`), `'partially_evaluable'` su sequenza mista (`INTERVAL` o `EMOM`), `'not_evaluable'` negli altri casi (incluso sempre `AMRAP`).
3. **Plausibilità fisiologica:** **NON misurabile né garantita dal motore** senza dati individuali (VO2, soglia, frequenza cardiaca, capacità di recupero, carichi effettivi). Il motore usa regole di programmazione conservative, non modelli fisiologici.
4. **Qualità dello stimolo di programmazione (`profileFormatCompatibility` + `DoseBand`):** allineamento tra l'intento dichiarato dal profilo (`aerobic_endurance`, `power_sprint`, ecc.) e la struttura del formato/quantità (es. `power_sprint + AMRAP` resta stimolo di scarsa coerenza anche se aritmeticamente valido).
5. **Stima della durata di completamento (`estimatedDurationSec`):** oggi **sempre `null`** per `AMRAP`, `FOR TIME` e sequenze non interamente temporizzate. `timeCapSec` in `FOR TIME` non va mai presentato come durata stimata.

### 9.2 Rischi tecnici residui

1. **Scarsità di `'secondi'` nel catalogo funzionale (`15/73` varianti):** in `INTERVAL timed_only` o `EMOM all_movements` certificato `'evaluable'`, molte combinazioni si riducono a cardio + carry + `plank_isometrico`/`jump_rope_du`/`shuttle_run`. Il motore deve gestire con grazia `insufficient_candidates` senza rilassare i vincoli di unità.
2. **Test storici che congelano il vecchio comportamento (`M.PS-0 §12.1`):** `src/tests/metconCandidateAdapter.test.ts` (asserzioni su `0.5` fisso per `FOR TIME` e `0.3/0.5/0.7` per `AMRAP`) e `src/tests/metconProtocolTimingP0.test.ts` (asserzioni su `3/4/5` round fissi indipendenti da cap breve) dovranno essere aggiornati in modo trasparente durante `M.PS-2` **senza** indebolire le asserzioni P0 di veridicità temporale.
3. **Consumo di tuple in `INTERVAL` / `EMOM` se l'incompatibilità emerge tardi:** se una tupla viene rigettata solo in fase di prescrizione *senza* consumare il budget o prima della finestra di validazione, rischia di far ciclare fino a `2400` tuple. Occorre contabilizzare esplicitamente o filtrare a monte le somme impossibili (`sum(min_secondi) > slot` in `EMOM`, bounds `min/max` incompatibili con `desiredDurationSec` in `INTERVAL`).
4. **Bug pregresso `metconHardFilter.ts:946` e visibilità UI `INTERVAL`:** restano fuori dal perimetro del motore di prescrizione (da gestire in task mirati separati o prima/dopo `M.PS-3`).

---

## 10. Decisioni Richieste all'Utente (Matrice di Approvazione Pre-`M.PS-2`)

| Area | Decisione / Voce | Classificazione | Proposta da approvare | Impatto se bloccante |
|---|---|---|---|---|
| **Architettura motore** | Contratti `MetconPrescriptionContext` / `Result` / `Matrix 5×4` (`M.PS-1` + `M.PS-1-R1`) | **Già supportato dai contratti** | Confermare riuso diretto dei contratti esistenti come unica I/O boundary di `metconPrescriptionEngine.ts`. | Nessuno (già implementato). |
| **Strategia algoritmica** | Modello Ibrido **B + C** (`DoseBand` + ricerca discreta bounded) post-tupla | **Decisione algoritmica raccomandata** | Approvare l'abbandono della prescrizione pre-tupla in `prefilterBuildableCandidates()` a favore della calibrazione tupla-aware in `assembleAndValidateCandidate()` (`M.PS-2`) e `composeIntervalSequence()` (`M.PS-3`). | **BLOCCANTE per `M.PS-2`** |
| **Capacità atletica (`athleticCapacity`)** | Mantenere `status: 'missing'` (baseline neutra) vs aggiungere campo esplicito | **Richiede dati reali** | Mantenere `status: 'missing'` (`conservative_neutral`) in `M.PS-2/M.PS-3` senza dedurre da `userLevel` o `variantWeights`; eventuale campo `conditioningCapacity` solo in fase futura separata. | **BLOCCANTE per `M.PS-2`** |
| **Policy `EMOM all_movements` (`4..6` stazioni non-timed)** | Cap stazioni (`<= 2` in `45s`, `<= 2..3` in `60s`, `<= 3` in `90s`, `<= 4` in `120s`) + deviazione su `alternating_station` se non forzato; `incompatible` se forzato | **Decisione algoritmica raccomandata / Trade-off UX** | Approvare il tetto esplicito + rifiuto deterministico su override forzato oltre soglia (invece di emettere `6 × range.min` in `60s`). | **BLOCCANTE per `M.PS-2`** |
| **Parametri numerici Categoria B** | Bande `[0..0.28 / 0.15..0.40 / 0.30..0.55 / 0.42..0.68 / 0.58..0.85]`, damping AMRAP `> 16'`, round `FOR TIME` su cap, margini EMOM `secondi`, griglie quantizzazione (`5s`, `5/20/50m`, `1-2 cal`) | **Parametri numerici da approvare** | Approvare i valori della tabella in §8 Categoria B come baseline iniziale tarata sul catalogo reale (`v2.4.0` futura) e soggetta a benchmark `T-01..T-13`. | **BLOCCANTE per `M.PS-2`** |
| **Evoluzione controllata test legacy** | Aggiornamento delle asserzioni `0.5` fisso (`For Time`) e `3/4/5` round rigidi per cap brevi (`metconCandidateAdapter.test.ts`, `metconProtocolTimingP0.test.ts`) | **Rischio / Trade-off** | Autorizzare la revisione mirata di quelle sole asserzioni obsolete in `M.PS-2`, mantenendo intatti tutti gli invarianti temporali P0. | **BLOCCANTE per `M.PS-2`** |
| **Strategia `INTERVAL desiredDurationSec` (`M.PS-3`)** | Ricerca esatta su griglia `5s` (fallback `1s` nei `[min, max]` se necessario) guidata da `DoseBand` | **Decisione algoritmica raccomandata** | Approvare priorità assoluta a `prescribedDurationSec === desiredDurationSec` adattando i `workSec` dentro `[min, max]`, prima della fallback `1s`, e rigetto $O(N)$ se impossibile. | Necessaria prima di `M.PS-3` (può essere approvata contestualmente). |
| **Guida carico & bug filtro `interval`** | `loadGuidance` qualitativa (`M.PS-4`); bug `metconHardFilter.ts:946` | **Fuori perimetro `M.PS-2`** | Mantenere `weightKg: undefined` e rimandare `loadGuidance` a `M.PS-4`; decidere separatamente se risolvere il bug `specific_formats_only + interval` prima di `M.PS-3`. | Non blocca `M.PS-2`. |

---

## 11. Elenco Completo dei File Esaminati

### Sorgenti applicativi ispezionati (read-only)
1. `src/types/metconEngine.ts` (righe 1–1021)
2. `src/utils/metconPrescriptionSpec.ts` (righe 1–1545)
3. `src/utils/metconProfiles.ts` (righe 1–967)
4. `src/utils/metconCandidateAdapter.ts` (righe 1–783)
5. `src/utils/metconGenerator.ts` (righe 1–5114)
6. `src/utils/metconIntervalComposer.ts` (righe 1–1367)
7. `src/utils/metconCompositionScorer.ts` (righe 1–1568)
8. `src/utils/metconCompositionSelector.ts` (righe 1–912)
9. `src/utils/metconTiming.ts` (righe 1–1500)
10. `src/utils/metconDurationPolicy.ts` (righe 1–985)
11. `src/utils/metconHardFilter.ts` (righe 1–1275)
12. `src/utils/metconValidation.ts` (righe 1–1613)
13. `src/utils/metconCatalog.ts` (righe 1–994)
14. `src/utils/intervalEngine.ts` (righe 1–841)
15. `src/data/defaultVariants.ts` (ispezione read-only via `npx tsx -e` sulle 101 varianti `INITIAL_EXERCISE_VARIANTS`)

### Documentazione di continuità esaminata
16. `docs/audit/METCON-PRESCRIPTION-SCALING-0-prescription-model-and-contract-audit.md`
17. `docs/audit/METCON-PRESCRIPTION-SCALING-1-domain-contracts-report.md`
18. `docs/audit/METCON-PRESCRIPTION-SCALING-1-R1-contract-validation-hardening-report.md`

---

## 12. Conferma Esplicita Read-Only (Nessun Codice Modificato)

Si conferma formalmente che durante l'intera fase **`M.PS-2-A`**:
- **nessun** file applicativo (`.ts`, `.tsx`), test, tipo, catalogo (`defaultVariants.ts`), configurazione, persistenza, Backup V2 o documentazione preesistente è stato modificato;
- **nessuna** formula di scaling o runtime del futuro `metconPrescriptionEngine.ts` è stata implementata;
- è stato creato **esclusivamente** il presente documento di analisi e progettazione architetturale (`docs/audit/METCON-PRESCRIPTION-SCALING-2-A-algorithm-design-and-calibration-audit.md`).

---

**STOP OBBLIGATORIO — Fase `M.PS-2-A` completata in modalità STRICT READ-ONLY. In attesa di revisione e approvazione delle decisioni di Sezione 10 prima di avviare `M.PS-2`.**

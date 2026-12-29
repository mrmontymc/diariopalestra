# IRONTRACK METCON — Report di Verifica Validità Raccomandazioni G-10 e Semantica DA-2

**Fase:** `M.4.3.4-MCP-2-C-R2` — *G-10 Recommendation Validity & DA-2 Semantic Verification*  
**Modalità:** `STRICT READ-ONLY`  
**Workspace:** `/app/applet`  
**Data:** 29 dicembre 2026  
**Documento oggetto di verifica:** `docs/audit/MCP-2-C-R1-post-implementation-verification-and-G10-report.md`  
**Unico deliverable creato:** `docs/audit/MCP-2-C-R2-G10-recommendation-validity-report.md`

---

## 1. Sintesi Esecutiva

Questa verifica indipendente ha esaminato direttamente nel codice sorgente due punti critici delle conclusioni e delle raccomandazioni G-10 formulate nel report `MCP-2-C-R1`:

1. **La compatibilità semantica della pre-esclusione delle partizioni `c = 0` sotto `cardioPolicy === 'prefer_if_available'`.**
2. **La coerenza tra il catalogo cardio (`10` varianti in `full_gym`), il tetto runtime (`RUNTIME_MAX_CARDIO_POOL_SIZE = 9`), il numero reale di partizioni esplorate e i calcoli combinatori presentati in R1.**

### Esiti principali (tutti dimostrati sul codice reale)

- **La pre-esclusione preventiva delle partizioni `c = 0` proposta in R1 (Alternativa D, punto 1) è INCOMPATIBILE con l'attuale contratto `DA-2`.** In `selectScoredComposition()`, i livelli discreti **1 (fallback provenance)**, **2 (temporal evaluability)** e **3 (5D evaluability completeness)** precedono la preferenza cardio soft binaria; inoltre, quando `hadPriorContextCardio === true` (dimostrato end-to-end su `executed`: **`11/30` vincitori con `c = 0`** anche con `low_impact_aerobic` e `prefer_if_available`), la preferenza cardio binaria viene completamente saltata.
- **Individuata un'inesattezza fattuale in R1 sul numero di partizioni e sui tentativi `c = 0`:** il report R1 descrive sempre `15` partizioni (`20/64` tentativi su `c = 0`, `31,25%`). Nel codice reale (`src/utils/metconGenerator.ts:4274–4278`), `nominalCount` è estratto dal seed (`prng() > 0.45 ? 3 : 2`):
  - con `nominalCount = 2` (**`25/50`** seed del campione R1): `15` partizioni (`10` cardio + `5` zero-cardio) → **`20/64` (`31,25%`)** tentativi su `c = 0`;
  - con `nominalCount = 3` (**`25/50`** seed del campione R1): `10` partizioni (`6` cardio + `4` zero-cardio) → **`24/64` (`37,50%`)** tentativi su `c = 0`;
  - media effettiva sui `50` seed di R1: **`22,0/64` (`34,375%`)**;
  - in `emom` `12'` `alternating_station`, le partizioni ammissibili scendono a `7`.
- **Verifica del pool cardio e della formula `C(9,3) = 84`:**
  - Nel catalogo `full_gym` esistono `10` varianti cardio (`4 low`, `6 high`), ma **`air_runner` e `curved_treadmill` condividono `redundancyGroup: 'curved_treadmill'`**.
  - Sul pool ammesso grezzo di `10` varianti, le combinazioni 3-cardio valide per ridondanza sono **`C(10,3) - C(8,1) = 112`** (`4/112 = 3,57%` all-low), **non `84`**.
  - `buildStratifiedSearchOrder()` (Pass 1) preserva sempre tutte le `8` varianti prive di `redundancyGroup` (incluse **tutte e `4` le `low`-impact**) più **1** fra `{air_runner, curved_treadmill}` (esclusione verificata su `50` seed: `air_runner: 23`, `curved_treadmill: 27`). Solo **dopo** il taglio a `9` il pool risulta privo di conflitti interni di ridondanza e vale `C(9,3) = 84` (`4/84 = 4,76%`).
  - La probabilità `1 - (1 - 4/84)^4 ≈ 17,8%` citata in R1 assumeva campionamento **con reimmissione** su `84` tuple; nella pipeline reale per `(3, 3)` con `perPartMaxTuples = 160` vengono valutate solo **`2` foglie funzionali** (`K ∈ [6, 8]` tuple all-low su `N = 160`, media `7,60/160 = 4,75%`) e `buildValidationWindow()` campiona **`k = 4` senza reimmissione** (ipergeometrica: **`14,30%`–`18,71%`**).
  - La formula `C(9,3)` non si applica a `interval` (`D1-A`: sole `3` varianti cardio, `1 low` e `2 high`) né a `excludeHighImpactPostFatigue: true` (sole `4` varianti `low`).
- **Il riordino dei candidati cardio per `stressPreferences` (R1 Alternativa D, punto 3) non è un'ottimizzazione neutrale:** introduce un bias di campionamento verso specifiche varianti e può ridurre la diversità sulle altre dimensioni Pareto.
- **Verdetto su `MCP-2-C`:** rimane **`ACCEPTED`** (nessun bug funzionale o violazione dei contratti `DA-1`/`DA-2`; `npx tsc --noEmit` exit code `0`).
- **Verdetto su `G-10`:** **non adottare l'Alternativa D di R1**; mantenere **`G-10` APERTO come trade-off architetturale documentato** (non bloccante per `MCP-2-C`).

---

## 2. File e Funzioni Esaminati

| File | Funzioni / sezioni ispezionate |
|---|---|
| `src/utils/metconCompositionSelector.ts` | `countPartialOrMissingApplicableDims()` (166–178), `getFallbackProvenanceRank()` (187–195), `getTemporalEvaluabilityRank()` (205–214), `narrowPoolByDiscreteTiers()` (357–408), `selectScoredComposition()` (425–910) |
| `src/utils/metconGenerator.ts` | `RUNTIME_MAX_CARDIO_POOL_SIZE = 9` (300), `prefilterBuildableCandidates()` (1425–1457), `buildValidationWindow()` (1496–1559), `tryExecuteSinglePipelineSpec()` (1750–2284, partizioni 1875–1924 e budget tuple 1979–2023), `runControlledFallbackForFormat()` (2295–2340), `tryExecuteSingleIntervalPipelineSpec()` (3162–3225), `generateRandomMetcon()` (`nominalCount` 4274–4278, `hadPriorContextCardio` 4502) |
| `src/utils/metconConstraintBuilder.ts` | `buildMetconConstraints()` (`profile_cyclic_cardio` 580–588, `profile_stress_preferences` 597–606, `context_cardio_presence_to_consider` 632–670) |
| `src/utils/metconProfiles.ts` | `CONDITIONING_PROFILE_REGISTRY` (224–359): `aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, `low_impact_aerobic` |
| `src/utils/metconCandidateAdapter.ts` | `adaptMetconCandidatePools()` (555–620) |
| `src/utils/metconSpaceGenerator.ts` | `resolveCardioPolicy()` (621–652), `buildStratifiedSearchOrder()` (670–758), `computeMaxExplorationBudget()` (816–904), `generateCandidateSpaceWithDiagnostics()` (926–1464) |
| `src/utils/metconContextAnalyzer.ts` | `analyzeMetconContext()` (1798–1826), gestione `session.cardioLog` (763–835) |
| `docs/audit/MCP-2-C-R1-post-implementation-verification-and-G10-report.md` | Verificato come oggetto di audit (non modificato) |

**Verifica TypeScript eseguita (READ-ONLY):**
- `npx tsc --noEmit` → **exit code `0`**, nessun errore o warning.
- Suite completa non rieseguita (già certificata in `MCP-2-C-R1`: `86/86` file, `1.315/1.315` test superati; nessuna modifica applicativa intervenuta).

---

## 3. Ricostruzione Verificabile della Gerarchia DA-2

In `src/utils/metconCompositionSelector.ts:741–849`, dopo il filtraggio delle partizioni ammissibili (righe `625–650`, che esclude `c > 0` solo per `prohibited` e `c === 0` solo per `required`) e il calcolo delle frontiere Pareto 5D **strettamente intra-partizione** (riga `699`), la selezione cross-partition segue questo ordine esatto:

| Ordine | Livello | Codice (`metconCompositionSelector.ts`) | Metrica di confronto |
|---|---|---|---|
| **1** | Fallback provenance | Righe `750–763` (`getFallbackProvenanceRank`, `187–195`) | `0` = `'none'`, `1` = `'level_1_count_reduction'`, `2` = `'level_2_conditional_admission'`, `3` = non specificato |
| **2** | Temporal evaluability | Righe `765–778` (`getTemporalEvaluabilityRank`, `205–214`) | `0` = `'evaluable' \| 'fully_evaluable'`, `1` = `'partially_evaluable'`, `2` = `'not_applicable'`, `3` = `'not_evaluable'`, `4` = non specificato |
| **3** | 5D evaluability completeness | Righe `780–801` (`countPartialOrMissingApplicableDims`, `166–178`) | Partizioni con almeno una dimensione numerica valutabile prima di `allDimensionsNonEvaluable`; a parità, minimo `minMissingDims` sulle 5 dimensioni |
| **4 (pre-tie-break)** | Binary soft cardio preference | Righe `804–819` | **Solo se** `effectiveCardioPolicy === 'prefer_if_available' && !hadPriorContextCardio`: se tra le **sopravvissute** esistono sia `c > 0` sia `c === 0`, mantiene solo `c > 0` (senza premiare `c >= 2` rispetto a `c === 1`) |
| **5 (Level 4)** | Seeded tie-break | Righe `822–849` | Ordinamento canonico `(f, c)` e selezione uniforme tramite `hashSeedToUint32('${seed}::pareto_partition')` |

### Dimostrazione di controesempi (eseguiti in-memory su `selectScoredComposition`)

Con `cardioPolicy: 'prefer_if_available'`, `profileId: 'low_impact_aerobic'`, `hadPriorContextCardio: false`, una partizione `c = 0` **vince legittimamente** prima che il livello di preferenza cardio venga raggiunto:

- **Livello 1 (`fallbackRank`):** `(2, 0)` con `fallbackLevel: 'none'` batte `(2, 1)` con `fallbackLevel: 'level_1_count_reduction'` → `winner = { functionalCount: 2, cardioCount: 0 }`, `tier = 'level_1_fallback_provenance'`.
- **Livello 2 (`temporalRank`):** `(2, 0)` con `temporalEvaluability: 'evaluable'` batte `(2, 1)` con `temporalEvaluability: 'partially_evaluable'` → `winner = { functionalCount: 2, cardioCount: 0 }`, `tier = 'level_2_temporal_evaluability'`.
- **Livello 3 (`minMissingDims`):** `(2, 0)` con 5/5 dimensioni valutabili batte `(2, 1)` con `jointSpinalStress.evaluability = 'partially_evaluable'` (`score: null`) → `winner = { functionalCount: 2, cardioCount: 0 }`, `tier = 'level_3_dimension_completeness'`.

### Risposta alla domanda architetturale obbligatoria

> *È possibile escludere preventivamente le partizioni `c = 0` durante la generazione delle tuple senza modificare i risultati che la gerarchia DA-2 potrebbe legittimamente selezionare?*

**NO.** La pre-esclusione delle partizioni `c = 0` sotto `prefer_if_available` **non è semanticamente equivalente** al contratto `DA-2` attuale, per due ragioni indipendenti dimostrate dal codice:

1. I livelli discreti **1, 2 e 3** precedono la preferenza cardio soft binaria (`metconCompositionSelector.ts:750–801`): eliminare `c = 0` a monte impedisce a una partizione puramente funzionale più affidabile (non-fallback, temporalmente valutabile o dimensionalmente completa) di prevalere su una partizione `c > 0` degradata.
2. Quando `hadPriorContextCardio === true`, il ramo `prefer_if_available` non filtra affatto le partizioni `c = 0` (`metconCompositionSelector.ts:804, 815–819`).

Pertanto, l'esclusione preventiva delle partizioni `c = 0` è **incompatibile** con il contratto `DA-2` vigente; introdurla richiederebbe una modifica esplicita della gerarchia tramite nuovo ADR approvato.

---

## 4. Analisi della Condizione `hadPriorContextCardio`

1. **Origine (`src/utils/metconConstraintBuilder.ts:632–670`):**
   - Viene emesso il soft preference item `{ kind: 'context_cardio_presence_to_consider' }` **solo** quando:
     - `isModeAligned && (context.status === 'ready' || context.status === 'incomplete')` (`contextCanExposeConditions === true`);
     - `context.requestedMode === 'executed' || context.requestedMode === 'planned'`;
     - `context.cardio && context.cardio.activities.length > 0`.
   - In modalità `standalone`, `hadPriorContextCardio` è sempre `false`.
2. **Consumo (`src/utils/metconCompositionSelector.ts:442–445, 804–819`):**
   - Se `hadPriorContextCardio === false` e `effectiveCardioPolicy === 'prefer_if_available'`: dopo i livelli 1–3, le partizioni `c = 0` vengono rimosse se sopravvive almeno una partizione `c > 0`.
   - Se `hadPriorContextCardio === true` e `effectiveCardioPolicy === 'prefer_if_available'`: viene registrato il messaggio `'Attività cardio già presente nel contesto: mantenuto il confronto discreto tra partizioni con e senza cardio aggiuntivo.'` e **tutte** le partizioni sopravvissute (`c = 0` e `c > 0`) accedono al tie-break deterministico Level 4.
3. **Verifica end-to-end (`generateRandomMetcon`, `mode: 'executed'`, `profileId: 'low_impact_aerobic'`, `preferredType: 'amrap'`, `durationMin: 12`, `30` seed `exec_prior_0..29`):**
   - Sessione con `completed: true`, `exerciseLogs: []`, `cardioLog: { equipment: 'vogatore', durationMin: 15, caloriesKcal: 150, executionStatus: 'completed' }`.
   - Risultato reale:
     - `hadPriorContextCardio === true`: **`30/30`**
     - Preferenza cardio soft saltata: **`30/30`**
     - Vincitori con `c = 0`: **`11/30` (`36,7%`)** — partizioni: `4:0` (`3`), `6:0` (`3`), `3:0` (`3`), `2:0` (`1`), `5:0` (`1`).

Questo dimostra empiricamente che anche per `low_impact_aerobic` (`prefer_if_available`), `c = 0` è una partizione legittimamente vincente in oltre un terzo dei casi quando il contesto contiene già lavoro cardio.

---

## 5. Ricostruzione del Pool Cardio Effettivo

Percorso effettivo verificato end-to-end:

`Catalogo (INITIAL_EXERCISE_VARIANTS)` → `filterMetconCandidatesWithDiagnostics()` → `adaptMetconCandidatePools()` → `prefilterBuildableCandidates()` → `buildStratifiedSearchOrder()` (tetto `RUNTIME_MAX_CARDIO_POOL_SIZE = 9`) → `generateCandidateSpaceWithDiagnostics()`.

### 5.1 Le `10` varianti cardio nel catalogo (`full_gym`)

| ID variante | `primaryPattern` | `jointImpact` | `redundancyGroup` | `allowedFormats` | Ammessa in `interval` (`D1-A`) |
|---|---|---|---|---|---|
| `vogatore_metcon` | `cyclic_cardio` | `low` | — | `amrap, for_time, rounds_cap, emom` | NO |
| `air_bike` | `cyclic_cardio` | `low` | — | *illimitato* | **SÌ** |
| `skierg` | `cyclic_cardio` | `low` | — | `amrap, for_time, rounds_cap, emom` | NO |
| `tapis_salita_camminata` | `cyclic_cardio` | `low` | — | `amrap, for_time, rounds_cap, emom` | NO |
| `tapis_roulant` | `cyclic_cardio` | `high` | — | `amrap, for_time, rounds_cap, emom` | NO |
| `curved_treadmill` | `cyclic_cardio` | `high` | **`curved_treadmill`** | `amrap, for_time, rounds_cap, emom` | NO |
| `air_runner` | `cyclic_cardio` | `high` | **`curved_treadmill`** | `amrap, for_time, rounds_cap, emom` | NO |
| `shuttle_run_metcon` | **`locomotion`** | `high` | — | *illimitato* | **SÌ** |
| `jump_rope_du` | `cyclic_cardio` | `high` | — | *illimitato* | **SÌ** |
| `corsa_libera` | `cyclic_cardio` | `high` | — | `amrap, for_time, rounds_cap, emom` | NO |

### 5.2 Sovrapposizioni di `redundancyGroup` e filtro formato/inventario

- **Sovrapposizione cardio ↔ funzionali:** **nessuna** (`[]`).
- **Sovrapposizione interna cardio:** `air_runner` e `curved_treadmill` condividono `redundancyGroup: 'curved_treadmill'`.
- **Per formato (`full_gym`, `allowConditional: false`):**
  - `amrap`, `for_time`, `emom`: **`10` ammesse** (`4 low`, `6 high`).
  - `interval` (`D1-A`): **`3` ammesse** (`air_bike` `low`, `jump_rope_du` `high`, `shuttle_run_metcon` `high`).
- **Con `excludeHighImpactPostFatigue: true`:** **`4` ammesse** (sole `4` varianti `low`: `air_bike`, `skierg`, `tapis_salita_camminata`, `vogatore_metcon`).

### 5.3 Comportamento del limite `RUNTIME_MAX_CARDIO_POOL_SIZE = 9`

In `buildStratifiedSearchOrder()` (`src/utils/metconSpaceGenerator.ts:670–758`):
- **Pass 1** seleziona candidati alternando `primaryPattern` e dando priorità a `redundancyGroup` distinti.
- Nel caso `full_gym` legacy (10 ammesse, 9 slot disponibili):
  - vengono **sempre** selezionate le `8` varianti prive di `redundancyGroup` (incluse **tutte e `4` le varianti `low`-impact** + `shuttle_run_metcon`, `corsa_libera`, `jump_rope_du`, `tapis_roulant`), più **1 sola** tra `air_runner` e `curved_treadmill` scelta deterministicamente dal seed (`hashSeedToUint32`).
  - La composizione del pool dipende quindi da **seed** (quale tra `air_runner` e `curved_treadmill` entra), **formato** (`interval` scende a 3), **inventario** e **vincoli hard** (`excludeHighImpactPostFatigue` scende a 4), **non dal profilo**.
  - Verifica sperimentale su **`50` seed** per `(3, 3)` (`maxCardioPoolSize = 9`, `maxTuples = 160`): variante esclusa **`air_runner: 23`**, **`curved_treadmill: 27`**.
  - Il pool limitato a `9` contiene quindi sempre `4 low + 5 high` e **zero collisioni interne di `redundancyGroup`** (per `full_gym` legacy quando tutte le 10 superano il prefiltro di prescrizione).

---

## 6. Verifica Matematica delle Combinazioni e delle Probabilità

Occorre distinguere rigorosamente gli strati del funnel:

| Strato | Valore verificato (`full_gym`, `AMRAP 12'`, `(3, 3)`) | Note |
|---|---|---|
| Pool ammesso grezzo (`10` varianti, `curved_treadmill` RG attiva) | `C(10,3) - C(8,1) = 120 - 8 = 112` combinazioni 3-cardio valide; `C(4,3) = 4` all-low (**`3,57%`**) | R1 citava `C(9,3) = 84` senza distinguere tra pool grezzo e pool limitato a 9. |
| Pool runtime limitato (`9` varianti: `4 low + 5 high`, zero collisioni RG) | **`C(9,3) = 84`** combinazioni 3-cardio valide: `4` all-low (**`4,76%`**), `30` (2L+1H), `40` (1L+2H), `10` (0L+3H) | Valido solo per `full_gym` legacy dopo il taglio a `9`; non valido per `interval` (`3` cardio) o `excludeHighImpactPostFatigue: true` (`4` cardio). |
| Tuple emesse con `perPartMaxTuples = 160` (`nominalCount = 2`, 15 partizioni) | **`160` tuple esatte** provenienti da sole **`2` foglie funzionali** (`84 + 76`); all-low osservati su `50` seed: **`min = 6`, `max = 8`, media `7,60/160` (`4,75%`)**, `0/50` seed con 0 tuple all-low | Il campione non copre uniformemente le `C(18,3) = 816` foglie funzionali. |
| Probabilità di almeno 1 tupla all-low nei `k = 4` tentativi di validazione | **Ipergeometrica senza reimmissione** da `N = 160`: `K = 6 → 14,30%`, `K = 7 → 16,53%`, `K = 8 → 18,71%` (`N = 84, K = 4 → 18,03%`) | R1 riportava `1 - (1 - 4/84)^4 ≈ 17,73%` (binomiale **con reimmissione**, approssimazione impropria). |
| Probabilità in `(2, 1)` su `50` seed (`8.000` tuple emesse) | `3.547/8.000 = 44,34%` low-impact (teorico `4/9 = 44,44%`) | Coerente con `4 low` su `9` nel pool runtime. |
| Esito finale empirico `low_impact_aerobic` `AMRAP 12'` (`50` seed) | `c=1`: `11` all-low / `0` mixed / `8` all-high (`19`); `c=2`: `7` / `7` / `1` (`15`); `c=3`: `2` / `8` / `1` (`11`); `c=4`: `0` / `5` / `0` (`5`) | Frequenze empiriche **non** sovrapponibili alla sola probabilità teorica di campionamento perché mediate da `Pareto 5D` intra-partizione e tie-break Level 4. |

**Nota metodologica:** i tassi teorici (ipergeometrici) descrivono la sola presenza nella finestra di validazione, **non** la probabilità di vittoria finale in Pareto 5D (dove una tupla all-low può comunque perdere o condividere la frontiera con una tupla mixed/high migliore su pattern o distribuzione muscolare).

---

## 7. Verifica dei "20 Tentativi Contestati"

### 7.1 Correzione quantitativa rispetto a R1

Il codice (`src/utils/metconGenerator.ts:4274–4278`) estrae:
```ts
const nominalCount: 2 | 3 =
  options.functionalCount === 2 || options.functionalCount === 3
    ? options.functionalCount
    : prng() > 0.45 ? 3 : 2;
```
Di conseguenza, il numero di partizioni esaminate e i tentativi di validazione dedicati a `c = 0` **non sono fissi a `15` e `20`**:

| Caso | `l0Counts` | Partizioni esaminate | `c > 0` / `c = 0` | Quota tuple per partizione | Tentativi validazione su `c = 0` (round-robin su 64) | Frequenza nel campione R1 (`50` seed) |
|---|---|---|---|---|---|---|
| `nominalCount = 2` | `[2,3,4,5,6]` | **`15`** | `10` / `5` | `160` | **`20/64` (`31,25%`)** | **`25/50` (`50%`)** |
| `nominalCount = 3` | `[3,4,5,6]` | **`10`** | `6` / `4` | `240` | **`24/64` (`37,50%`)** | **`25/50` (`50%`)** |
| Media campione R1 | misto | `12,5` | — | — | **`22,0/64` (`34,375%`)** | `50/50` |
| `emom` `12'` `alternating_station` | dipende da divisori | **`7`** (probe verificato) | variabile | variabile | variabile | caso formato-specifico |

### 7.2 Classificazione semantica dei tentativi `c = 0`

I tentativi allocati alle partizioni `c = 0` **non** sono "sempre inutili":

- **Situazione A — Partizione `c = 0` esclusa dalla preferenza cardio soft binaria:** avviene **solo** quando `effectiveCardioPolicy === 'prefer_if_available'`, `hadPriorContextCardio === false`, almeno una partizione `c > 0` è sopravvissuta ai livelli 1–3, e nessuna partizione `c = 0` ha un rango migliore nei livelli 1–3. Solo in questo sottoinsieme i tentativi `c = 0` risultano ex post non influenti sul vincitore finale.
- **Situazione B — Partizione `c = 0` già esclusa ai livelli 1–3:** può avvenire se una partizione `c = 0` ha fallback peggiore, valutabilità temporale peggiore o più dimensioni mancanti rispetto alle partizioni `c > 0`. In tal caso il ruolo dei suoi tentativi era quello di verificare oggettivamente tale inferiorità discreta.
- **Situazione C — Partizione `c = 0` che sopravvive ai livelli 1–3 ed è legittimamente selezionabile:** avviene in due casi reali:
  1. `hadPriorContextCardio === true` (dimostrato: **`11/30`** vincitori `c = 0` anche con `low_impact_aerobic` e `prefer_if_available`);
  2. una partizione `c = 0` batte le partizioni `c > 0` a **Livello 1** (`fallbackRank`), **Livello 2** (`temporalRank`) o **Livello 3** (`minMissingDims`), oppure nessuna partizione `c > 0` supera la validazione hard.

In sintesi, l'affermazione di R1 secondo cui *"quei 20 tentativi non possono mai contribuire alla proposta finale"* è **imprecisa sia sul piano quantitativo (`20` o `24` in base a `nominalCount`, media `22,0` sui seed R1) sia sul piano semantico (valgono solo nella Situazione A, mai nella Situazione C)**.

---

## 8. Analisi delle Alternative A, B, C e D

| Alternativa | Compatibilità `DA-1` / `DA-2` | Determinismo | Bias e rischi | Giudizio |
|---|---|---|---|---|
| **A — Esclusione preventiva partizioni `c = 0` (sotto `prefer_if_available`)** | **INCOMPATIBILE con `DA-2`** (impedisce a `c = 0` di vincere ai livelli 1–3 e viola il comportamento con `hadPriorContextCardio === true`, salvo restringerla al solo `!hadPriorContextCardio`, che comunque viola ancora i livelli 1–3). | Preservato | Elimina legittimi candidati funzionali migliori per affidabilità/completezza; altera retroattivamente i risultati di selezione rispetto alla gerarchia approvata. | **Scartare** in assenza di un nuovo ADR che modifichi `DA-2`. |
| **B — Riordino dei candidati cardio per `stressPreferences`** | Formalmente compatibile con `DA-1`/`DA-2` (non modifica la selezione né i pesi Pareto), ma altera la distribuzione in ingresso allo spazio di ricerca. | Preservato (se basato su regole pure + seed) | **Non neutrale:** introduce un bias di campionamento verso candidati a basso impatto, riduce la diversità delle tuple campionate (es. solo `2` foglie in `(3,3)`) e può penalizzare indirettamente `motorPattern`, `muscleDistribution` o `contextSynergy` nella frontiera Pareto; sfuma il confine concettuale tra preferenza soft e ordinamento strutturale. | **Non raccomandata senza decisione di prodotto esplicita e ADR dedicata.** |
| **C — Budget adattivo per partizione** | Rischia di falsare l'equità della copertura tra partizioni prima della selezione discreta `DA-1`/`DA-2`. | Preservato se puro e seedato | Alta complessità e rischio concreto di bias verso partizioni più permissive (che validano più facilmente) a scapito di partizioni più vincolate o informative; interazione complessa con il tetto globale di `64` validazioni. | **Scartare** nella fase attuale. |
| **D — Mantenimento dello status quo** | **100% conforme** a `DA-1`, `DA-2`, Pareto 5D, `totalScore: null`, `64` validazioni, `2.400` tuple, `D1-A`, separazione hard/soft. | **Pienamente preservato** | Mantiene il trade-off di diluizione campionaria su `10`/`15` partizioni (e lo spreco ex post nella sola Situazione A), compensato da totale neutralità, assenza di bias impliciti e zero rischio di regressione. | **Raccomandata.** |

---

## 9. Rischi di Regressione e Compatibilità Architetturale

- **Nessun rischio introdotto da `MCP-2-C-R2`** (fase STRICT READ-ONLY, zero codice modificato).
- **Rischi evitati respingendo l'Alternativa D di R1:**
  - rottura silenziosa della precedenza dei livelli 1–3 su `prefer_if_available`;
  - potenziale regressione in modalità `executed`/`planned` con `hadPriorContextCardio === true`;
  - bias non dichiarato nella generazione delle tuple cardio tramite riordino pre-campionamento;
  - apertura di un precedente che offusca il confine tra soft preferences e vincoli di ricerca.

---

## 10. Raccomandazione Conclusiva

1. **Confermare `MCP-2-C` come `ACCEPTED`:** l'implementazione corrente rispetta integralmente `DA-1`, `DA-2`, `DA-3`, `DA-4`, `DA-5`, `DA-6`, `DA-7`, `D1-A`, `D2`, `D3`, `D4`, il tetto di `6` movimenti, il budget `64`/`2.400`, la separazione della persistenza e il superamento della suite completa (`86/86` file, `1.315/1.315` test certificati in `MCP-2-C-R1`; `npx tsc --noEmit` exit `0` riconfermato qui).
2. **Non implementare le raccomandazioni di ottimizzazione dell'Alternativa D di R1** (pre-esclusione `c = 0` e pre-ordinamento cardio per `stressPreferences`).
3. **Mantenere `G-10` APERTO come trade-off architetturale documentato** (non bloccante per `MCP-2-C`). Qualsiasi futura modifica al budget o alla priorità delle partizioni dovrà essere preceduta da un nuovo ADR esplicitamente approvato dall'utente.

---

## 11. Questioni Ancora Aperte

1. **Rifinitura formale `G-10` (futuro ADR dedicato):** valutare eventualmente, con dati misurati su tutti e `5` i profili e in modalità `standalone`/`executed`/`planned`, se introdurre una strategia esplicita per la Situazione A — **solo** dopo avere deciso formalmente se modificare `DA-2` oppure accettare una riallocazione deterministica senza pre-esclusione hard.
2. **Copertura foglie in partizioni grandi (`(3, 3)`):** sotto `T = 160` o `240` tuple, il DFS emette tutte le combinazioni di sole `2–3` foglie funzionali invece di stratificare le foglie. Eventuale tema per `G-10` futuro, separato da `DA-2`.
3. **Impatto della variabilità di `nominalCount` (`2` vs `3`):** oggi `nominalCount = prng() > 0.45 ? 3 : 2` determina se le partizioni ammissibili sono `15` oppure `10`, generando una variazione del budget `c = 0` (`20` vs `24` tentativi). Documentato ma invariato.
4. **Rettifica documentale opzionale:** questo report rettifica puntualmente le imprecisioni di `MCP-2-C-R1` senza alterare il file storico precedente (in conformità al vincolo READ-ONLY).

---

## 12. Verifica delle Modifiche Effettuate

- **Modalità rispettata:** `STRICT READ-ONLY`.
- **Unico file creato:** `docs/audit/MCP-2-C-R2-G10-recommendation-validity-report.md`.
- **File applicativi, test, tipi, configurazioni, catalogo, UI, persistenza, Backup V2, runtime R4, ADR e report precedenti modificati:** **NESSUNO (`0`)**.
- **Nota ambientale:** `NO_GIT` (`git status` / `git diff` non disponibili); nessun file temporaneo è stato salvato nel repository (tutti gli script di verifica sono stati eseguiti inline via `npx tsx -e`).

---

## Verdetto Finale

- **`MCP-2-C`:** **`ACCEPTED`** (confermato)
- **Raccomandazione R1 (Alternativa D: pre-esclusione `c = 0` + pre-ordinamento cardio):** **`NOT VALID / NOT ADOPTED`** (incompatibile con `DA-2` e non neutrale)
- **Gap `G-10`:** **`OPEN` — trade-off architetturale documentato** (non bloccante)
- **Stop obbligatorio:** nessuna implementazione eseguita; nessuna fase successiva (`MCP-3`, `MCP-R4C`, `MCP-4`) avviata.

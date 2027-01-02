# IRONTRACK — METCON-PRESCRIPTION-SCALING
## Fase M.PS-2-A-R1 — Algorithm Design Review & Calibration Corrections

**Data:** 2 gennaio 2027  
**Repository:** `mrmontymc/diariopalestra` (`main`)  
**Modalità:** STRICT READ-ONLY — Revisione critica, verifica matematica e correzione della specifica algoritmica  
**Documento di partenza riesaminato:** `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-algorithm-design-and-calibration-audit.md`  
**Dipendenze contrattuali verificate:** `M.PS-1`, `M.PS-1-R1`, `metconProtocolTimingP0.test.ts`, `metconCandidateAdapter.test.ts`, `intervalEngine.ts`, `metconTiming.ts`, `defaultVariants.ts`

---

## 1. Sintesi esecutiva

La direzione architetturale **Ibrida B + C** proposta in `M.PS-2-A` (**Fase 1:** `DoseBand` + guardrail per fissare una zona obiettivo per stazione; **Fase 2:** ricerca discreta vincolata post-tupla per round/budget cumulativi/divisibilità `INTERVAL`) è confermata come impostazione valida per il futuro `src/utils/metconPrescriptionEngine.ts`.

Tuttavia, la verifica indipendente su codice, contratti `M.PS-1`/`M.PS-1-R1`, test `P0` e tutte le `101` varianti di `INITIAL_EXERCISE_VARIANTS` ha individuato **sei criticità di progettazione e calibrazione** nel documento `M.PS-2-A` che impediscono l'approvazione diretta senza correzioni:

1. **Falsa certificazione di incompatibilità in `EMOM all_movements` (`S-06`):** `M.PS-2-A` classifica `4` stazioni in `'ripetizioni'` su `EMOM 60s all_movements` come `status: 'incompatible'` tramite un tetto rigido (`max 2-3`), confondendo l'**incertezza empirica di velocità esecutiva** (`temporalEvaluability: 'not_evaluable'`) con l'**impossibilità matematica**. Ciò contraddice il contratto `evaluateEmomTemporalFeasibility()` (`metconTiming.ts` e test `B2` in `metconProtocolTimingP0.test.ts`).
2. **Separazione incompleta in `FOR TIME` (`§4.3`, `S-03`, `S-04`):** il filtraggio dei `structuralRounds` rispetto a `timeCapSec` (`<= 480s`, `540..900s`, `> 900s`) è stato formulato mescolando igiene di programmazione strutturale ed esclusioni pseudo-temporali senza separare nettamente i tre piani: (a) scelta strutturale, (b) verifica aritmetica, (c) verifica temporale.
3. **Conflitto non rilevato in `EMOM all_movements` con `metconTiming.ts` (`S-14` e `B3`):** `evaluateEmomTemporalFeasibility()` verifica **attualmente** ogni stazione in `all_movements` rispetto a `availableWorkWindowSec = intervalSec / movements.length` (test P0 `B3 Caso 2`: `35s + 20s = 55s` in `60s` produce `hasHardViolations: true` perché `35s > 30s`), mentre per `3 × 20s = 60s` (`S-14`) restituisce `isCertifiedFeasible: true` con `intervalResidualRestSec: 0` (`test B5`). `M.PS-2-A` ha ignorato entrambi i vincoli reali del codice.
4. **Errori fattuali nei range reali del catalogo e calcoli incoerenti nelle simulazioni (`S-01`, `S-03`, `S-05`, `S-07`, `S-08`, `S-15`):**
   - range citati in tabella non coincidenti con `defaultVariants.ts` (`push_up` è `[8, 25]`, non `[6, 20]`; `thruster_bilanciere` è `[6, 21]`, non `[5, 15]`; `push_press_db` è `[8, 18]`, non `[6, 16]`; `burpee` id reale `burpees_classici`; `bear_hug` non esiste — la variante reale è `dball_carry`);
   - `S-07` riportava `25-30s` (`controlled`) e `20s` (`peak`) su `Air Bike [20..120s]`, laddove le formule di `§8` producevano `48s -> 50s` e `35s`;
   - `S-08` citava `short_explosive` come `20..35s` su `[20..120s]`, ma `highRatio = 0.28` dà `20 + 100×0.28 = 48s` (`35s` è l'ancora `0.15`), e il valore `w0 = 20, w1 = 20` deriva dal bordo inferiore (`0.00`) della banda per centrare `R = 8`.
5. **Parametri euristici non derivati presentati senza separazione di stato (`AMRAP > 16' / -0.12`, offset `N` `+0.03..-0.12`, margini `EMOM`):** numeri inventati in `§8 Categoria B` vanno dichiarati esplicitamente come **proposte euristiche sperimentali**, valutando alternative più sobrie (es. modulazione solo entro banda o tie-breaker, preservando l'invarianza `9' vs 15'` dei test P0).
6. **Griglie di quantizzazione che escludono estremi reali `[min, max]` (`§4.7`):** step `100m` taglia `150m` (`tapis_salita_camminata`, `curved_treadmill`, `skierg`, `air_runner`), step `25m` taglia `40m` (`shuttle_run_metcon`), step `2 cal` taglia `25 cal` (`air_bike`, `skierg`, `air_runner`, `tapis_salita_camminata`), e la preferenza estetica `5s` non può precedere la divisibilità `1s` in `INTERVAL desiredDurationSec`.

---

## 2. Correzioni rispetto a M.PS-2-A

| Area / Riferimento in `M.PS-2-A` | Difetto o ambiguità rilevata | Correzione definita in `M.PS-2-A-R1` |
|---|---|---|
| **EMOM `all_movements` non-timed (`§4.4`, `S-06`, `§8 Cat. B`, `§10`)** | Classifica `N = 4` in `60s` (`rep/cal/m`) come `status: 'incompatible'` usando un tetto numerico (`2/3/4`) presentato come regola di sicurezza. | Separazione netta: su `rep/cal/m` la durata è `not_evaluable` e **non** può generare `incompatible` matematico. Il tetto su `N` è classificato come **euristica di programmazione opzionale** (preferendo `alternating_station` se non forzato dall'utente; su override esplicito: emissione con `warning` oppure blocco esplicito **solo se approvato in Matrice C**, mai etichettato come violazione temporale certa). |
| **EMOM `metconTiming.ts` & `S-14` (`§4.4`, `S-14`)** | Ignora che `evaluateEmomTemporalFeasibility()` impone per `all_movements` il check per-stazione `occupiedWorkSec <= intervalSec / N` (test P0 `B3`) e accetta `residualRestSec === 0` (`3×20s = 60s`, test P0 `B5`). Marca `S-14` su `60s` come `incompatible`. | `S-14` (`3×20s = 60s`) è **aritmeticamente valido** per `metconTiming.ts` (`residualRestSec = 0`, `isCertifiedFeasible = true`), sebbene operativamente privo di margine di transizione. Il motore deve rispettare l'invariante `q_i <= intervalSec / N` in `all_movements` (o proporre separatamente la revisione di `metconTiming.ts`) e distinguere il limite duro (`<= intervalSec`) dal **margine operativo euristico**. |
| **FOR TIME (`§4.3`, `S-03`, `S-04`, `§8 Cat. B`)** | Accorpa la scelta `rounds` su `timeCapSec` in una regola semi-temporale che sembra stimare la capienza in minuti (`<= 8'` -> `2` round). | Separazione formale in **3 livelli**: (1) Scelta strutturale (round e dosi per profilo/intensità + guardia euristica non-temporale anti-volume patologico), (2) Verifica aritmetica (`bounds`, interi, parità, `R * sum(secondi_i) <= timeCapSec` solo per `'secondi'`), (3) Verifica temporale (`not_evaluable` se presente qualsiasi unità non `'secondi'`, `estimatedDurationSec = null`). |
| **DoseBand — Collisioni & `null !== challenging` (`§4.2`, `§8`)** | Non verifica le collisioni reali sui range stretti del catalogo (`15..30m`, `5..12`, `8..20`, `12..24`) né i `17/24` casi della matrice `5×4` in cui `unspecifiedIntensityDoseBand` e `challenging` condividono nominalmente la stessa `DoseBand` (es. `moderate_sustainable`) o `power_sprint` dove `challenging === peak === short_explosive`. | Aggiunta matrice completa di verifica su `6` famiglie di range reali, analisi puntuale delle collisioni di discretizzazione e regola esplicita per preservare la tracciabilità `effectiveIntensity.status === 'unspecified'` distinta da `'challenging'` senza alterare la matrice congelata `5×4`. |
| **AMRAP (`§4.2`, `§8 Cat. B`, `S-01`)** | Damping `> 16' (-0.12)` e modificatori `N (+0.03 .. -0.12)` presentati come taratura naturale, senza giustificare la soglia `16'` né valutare l'alternativa senza offset continui arbitrari. | Esplicitazione che `16'`, `-0.12` e `+0.03..-0.12` sono **euristiche arbitrarie non derivate**; confronto tra damping continuo e **selezione conservativa discreta dentro la banda `[lowRatio, anchorRatio]`**, mantenendo invarianza `9' vs 15'` (test `A1/A2`) e nessuna falsa stima metabolica. |
| **Quantizzazione (`§4.7`)** | Propone step `25m` (`40..200`), `100m` (`150..500`), `2 cal` (`8..25`) e `5s` che tagliano fuori estremi reali del catalogo (`40m`, `150m`, `25 cal`) o possono impedire soluzioni esatte `desiredDurationSec`. | Gerarchia rigorosa a `5` livelli: `[min, effectiveMax]` e `min === max` > granularità nativa e parità > esattezza aritmetica (`INTERVAL` / `EMOM`) > griglia pratica priva di perdita estremi (`5m`, `20m`, `50m`, `1 cal`, `5s`) > fallback progressivo garantito fino a `1`. |
| **Dati reali di catalogo nelle simulazioni (`S-01..S-15`)** | Range inesatti su `Push-up (6..20 -> 8..25)`, `Thruster (5..15 -> 6..21)`, `Push Press DB (6..16 -> 8..18)`, ID inesistenti (`Burpee`, `Bear Hug`) e incoerenze aritmetiche su `S-07`, `S-08`, `S-15`. | Ricalcolo completo e verificato su varianti e range esatti di `INITIAL_EXERCISE_VARIANTS` e sull'equazione esatta di `intervalEngine.ts`. |

---

## 3. Revisione FOR TIME

### 3.1 Separazione rigorosa nei tre livelli

Nel formato `FOR TIME`, `timeCapSec` è per contratto (`METCON_FORMAT_DOMAIN_POLICIES.for_time` in `src/utils/metconPrescriptionSpec.ts:90-108`) un **limite superiore massimo (cap)**, mai una durata obiettivo né una stima di completamento. Quando almeno una stazione utilizza `ripetizioni`, `metri` o `calorie`, `timeCapSec` **non permette** di calcolare la durata di completamento perché il motore non possiede cadenze esecutive (`sec/rep`, `m/s`, `cal/s`) né dati di capacità individuale (`athleticCapacity.status === 'missing'`).

Il design corretto separa il calcolo `FOR TIME` in tre livelli indipendenti e non sovrapponibili:

1. **Livello 1 — Scelta strutturale `(structuralRounds, stationQuantities)`:**
   - Determinata dal profilo (`DoseBand` da matrice `5×4`), da `effectiveIntensity` (`controlled` / `challenging` / `peak` / `unspecified`), dal guardrail tecnico di `userLevel` e dalla struttura della tupla (`stationsCount = N`, presenza di unità cicliche ad ampia scala come `corsa_libera`/`vogatore` o `carry` in metri).
   - **Regola di guardia strutturale sul cap (euristica esplicita, non temporale):** un `timeCapSec` ridotto (es. `<= 480s`) può attivare **esclusivamente** una preferenza strutturale per tuple/configurazioni compatte (es. `structuralRounds` in `{2, 3}` con `N >= 4` o in presenza di stazioni cicliche lunghe, evitando strutture multi-round ad alto volume come `5 round × 900m`), dichiarandola esplicitamente come **regola euristica di contenimento strutturale del volume**, **non** come stima del tempo di esecuzione.
   - Al crescere di `timeCapSec` (es. `>= 1200s–1800s`), il cap **non** deve mai agire come moltiplicatore né dei `structuralRounds` né delle quantità per giro (`A3` in `metconProtocolTimingP0.test.ts:130-165`).

2. **Livello 2 — Verifica aritmetica (binaria, deterministica, senza cadenze inventate):**
   - Ogni stazione soddisfa `range.min <= q_i <= range.max`, `q_i > 0`, integer per `'ripetizioni'`, `q_i % 2 === 0` se `evenParityRequired === true`.
   - `structuralRounds` è intero `>= 1` con `roundsSemantics === 'target_rounds'`.
   - **Controllo aritmetico sul cap (`secondi`):**
     - se **tutte** le stazioni hanno `chosenUnit === 'secondi'`: il tempo totale di puro lavoro è certo `W_tot = R * sum(q_i)` (con transizioni fisiche non note ma non nulle). È **aritmeticamente incompatibile** (`status: 'incompatible'`) se `R * sum(q_i) > timeCapSec` (impossibilità certa di rispettare il cap anche a transizione zero);
     - se **solo un sottoinsieme** $T \subset \{0..N-1\}$ usa `'secondi'`: vale il solo lower bound aritmetico certo `R * sum_{i in T}(q_i) <= timeCapSec`. Se già `R * sum_{i in T}(min_i) > timeCapSec`, è **aritmeticamente incompatibile** anche per `R = 1`; altrimenti resta aritmeticamente non violato ma temporalmente non certificabile;
     - se **nessuna** stazione usa `'secondi'`: nessun vincolo aritmetico può legare `q_i` e `R` a `timeCapSec`.

3. **Livello 3 — Verifica temporale (`temporalEvaluability` & durate):**
   - In presenza di **anche una sola** stazione non in `'secondi'`: `temporalEvaluability = 'not_evaluable'`, `prescribedDurationSec = null`, `estimatedDurationSec = null`, `arithmeticVerificationKind = 'unverifiable_non_timed_units'`.
   - Se **tutte** le stazioni sono in `'secondi'`: il lavoro prescritto totale è `R * sum(q_i)` (noto), ma i tempi di transizione tra stazioni in `FOR TIME` **non sono governati da un timer a slot**. Pertanto, salvo diversa decisione contrattuale esplicita su `FOR TIME` pure-seconds, `prescribedDurationSec` resta `null` (il `timeCapSec` non è la durata prescritta e l'atleta può chiudere in un tempo maggiore di `R * sum(q_i)` a causa delle transizioni) e `estimatedDurationSec` resta `null`! *(Nota: su questo `M.PS-1-R1` già impone `prescribedDurationSec: null` se `temporalEvaluability !== 'evaluable'`, ed `EMOM`/`INTERVAL` sono gli unici protocolli con orologio deterministico di transizione).*

### 3.2 Come evitare combinazioni sproporzionate rispetto al cap senza simulare velocità esecutive

Per eliminare anomalie come il bug `s42` (`5 round × 900m corsa` in `timeCapSec = 360s`) senza inventare `sec/rep` o `m/s`, il livello strutturale deve combinare due sole leve trasparenti e puramente strutturali:

- **Guardrail 1 — Riduzione della coppia `(structuralRounds, bandPosition)` su cap stretti (`timeCapSec <= 480s`):**
  - Se `timeCapSec <= 480s`, `structuralRounds` viene selezionato su un insieme ristretto `{2, 3}` (e `2` se `N >= 4` oppure se sono presenti stazioni cicliche con `max >= 500m` o `carry` cumulativo), mentre la ricerca discreta sulle stazioni sceglie nel tratto `[lowRatio, anchorRatio]` della `DoseBand` (evitando la metà superiore dei range ciclici su cap corti).
- **Guardrail 2 — Segnalazione esplicita della non certificabilità e impossibilità di riempire il cap:**
  - Su cap lunghi (`>= 1200s`) il motore fissa comunque `structuralRounds` da `(profile, intensity, N)` nell'insieme compatto `{3, 4}` (o `{2, 3}` per `power_sprint`, `{4, 5}` solo se stazioni compatte e `intensity === 'peak'` con `N <= 3` — parametro soggetto ad approvazione in Sezione 10), trattando `timeCapSec` esclusivamente come limite superiore.

---

## 4. Revisione EMOM

### 4.1 Separazione netta tra Caso A (`'secondi'`) e Caso B (`ripetizioni`, `metri`, `calorie`)

#### Caso A — Stazioni in `'secondi'`
Occorre distinguere **tre grandezze** che `M.PS-2-A` aveva mescolato, e integrare un vincolo reale del codice oggi presente in `src/utils/metconTiming.ts:846-989`:

1. **Limite aritmetico duro del contratto attuale (`metconTiming.ts` + P0 `B3`):**
   - `alternating_station`: per ogni stazione `i`, `q_i <= intervalSec`.
   - `all_movements`: **attenzione al comportamento reale di `evaluateEmomTemporalFeasibility()` (`metconTiming.ts:846-849, 952-989, 1024-1038`)!** Oggi `metconTiming.ts` verifica **due** disuguaglianze:
     - somma di slot: $\sum_{i=0}^{N-1} q_i \le \text{intervalSec}$;
     - quota uniforme per movimento: per ciascuna stazione $i$, $q_i \le \text{intervalSec} / N$ (`availableWorkWindowSecPerMovement`).
   - Il test `B3 Caso 2` (`src/tests/metconProtocolTimingP0.test.ts:488-513`) dimostra che `all_movements` con `2` stazioni in `60s` (`35s + 20s = 55s <= 60s`) produce **`hasHardViolations: true`** perché `35s > 60/2 = 30s`!
   - **Conseguenza architetturale per `M.PS-2`:** fino a eventuale modifica esplicita e approvata di `metconTiming.ts` (e del test P0 `B3`), il solver `EMOM all_movements` in `'secondi'` deve imporre `q_i <= Math.floor(intervalSec / N)` (oltre a $\sum q_i \le \text{intervalSec}$), altrimenti `validateGeneratedMetcon()` rigetterà la composizione prodotta da `metconPrescriptionEngine.ts`!
2. **Recupero residuo aritmetico (`residualRestSec`):**
   - È la differenza esatta `intervalSec - sum(q_i)` (in `all_movements`) o `intervalSec - q_i` (in `alternating_station`).
   - Come dimostrato dal test `B5 Scenario B` (`metconProtocolTimingP0.test.ts` su `3 × 20s = 60s`), `residualRestSec === 0` è **aritmeticamente valido** (`isWithinWindow: true`, `hasHardViolations: false`, `isCertifiedFeasible: true`). Non è quindi mai `incompatible` sul piano aritmetico.
3. **Margine operativo minimo euristico (`operationalMarginSec`):**
   - È un criterio opzionale di programmazione (es. lasciare almeno `>= 10s` o `>= 15%` di slot per transizione/recupero in `controlled`, o `>= 50%` slot in `power_sprint + peak` in `alternating_station`).
   - **Deve restare separato** dal limite aritmetico: se `sum(min_i) <= intervalSec` ma non soddisfa il margine operativo preferito (come `3 × 20s = 60s` in `S-14`), l'esito su quello slot è una preferenza di ranking (scegliere il piano successivo `90s` in `resolveExactEmomPlansForDuration()`, se disponibile) oppure `prescribed_with_warnings` (`margine residuo pari a 0s`), **mai** una falsa `incompatible` aritmetica.

#### Caso B — Stazioni non temporizzate (`ripetizioni`, `metri`, `calorie`)
- **Non è possibile** convertire `rep`, `metri` o `calorie` in `secondi`.
- **Non è possibile** certificare la fattibilità temporale: `temporalEvaluability` è sempre `'not_evaluable'` (o `'partially_evaluable'` se mista con almeno una stazione `'secondi'` valida), `isCertifiedFeasible = false`, `prescribedDurationSec = null`, `estimatedDurationSec = null`.
- In caso di tupla mista (`all_movements` con una stazione in `'secondi'` `q_0` e stazioni in `rep`), il motore conosce solo `q_0 <= intervalSec / N` (e `q_0` sottratto a `intervalSec`), ma **non** può certificare la somma totale.

### 4.2 Valutazione critica dei limiti di stazioni in `EMOM all_movements` (`N = 4..6` su `rep/cal/m`)

In `M.PS-2-A` (`§4.4`, `S-06`, `§8 Categoria B`), la regola `intervalSec = 60s -> max 2-3 stazioni non-timed`, `45s -> max 2`, `90s -> max 3`, `120s -> max 4` veniva applicata come filtro `incompatible` duro. Questa scelta va sottoposta a critica rigorosa confrontando quattro opzioni:

| Opzione | Comportamento | Pro | Contro / Rischi | Verdetto |
|---|---|---|---|---|
| **1. Eliminare del tutto il limite in `all_movements`** | Permette `all_movements` con `N = 4..6` non-timed applicando solo riduzione di dose dentro `DoseBand`/`[min, max]` (`not_evaluable`). | Nessun numero arbitrario; totale coerenza con `metconTiming.ts` (`B2`: non-timed non ha hard violations). | Rischio concreto di generare WOD poco realistici (es. `6` movimenti in `60s` anche ai rispettivi minimi: `10 Squat + 8 Push-up + 10 Swing + ...` in un minuto singolo). | Troppo permissiva in generazione automatica; accettabile solo se si garantisce selezione `alternating_station` di default. |
| **2. Euristica esplicita di preferenza / programmazione (soft per utente, redirect automatico)** | Di default il motore seleziona `alternating_station` (già previsto da `emomModePreference` in 4/5 profili). Se l'utente **forza** `all_movements` con `N >= 4` su `intervalSec <= 60s` e unità non-timed, emette la prescrizione alle dosi `compact_low`/`range.min` con **`status: 'prescribed_with_warnings'`** (`rischio_saturazione_slot_non_verificabile`) invece di `incompatible`, **oppure** applica la soglia come guardrail bloccante **solo dietro approvazione esplicita** in Matrice C. | Non mente mai (`not_evaluable`, zero falsa incompatibilità matematica), rispetta `explicitUserOverrideAllowed`, impedisce alla generazione automatica non vincolata di proporre `6` esercizi in `60s`. | Se l'utente forza davvero `4..6` esercizi a rep in `EMOM 60s all_movements` e l'opzione non blocca, il risultato può comunque risultare denso se l'utente non legge il warning. | **RACCOMANDATA** (redirect automatico verso `alternating_station` + `prescribed_with_warnings` su override manuale, oppure blocco esplicito **solo se** confermato dall'utente come regola di sicurezza UI). |
| **3. Regola dipendente da profilo, formato e unità** | In `metabolic_threshold` (`all_movements_with_cumulative_cap`) consente fino a `N=3` in `60s` / `N=4` in `90s`; negli altri profili preferisce `alternating_station` oltre `N >= 3`. | Rispecchia l'intento della matrice `5×4` senza hardcoding uniforme. | Le soglie numeriche (`2`, `3`, `4`) restano comunque euristiche non validate da telemetria reale. | Integrabile nell'Opzione 2 come criterio di preferenza tra piani `resolveExactEmomPlansForDuration()`, **non** come `incompatible` matematico. |
| **4. Rinvio alla calibrazione su dati reali (telemetria futura)** | Rimanda eventuali limiti quantitativi `all_movements` a quando esisteranno tempi medi storici per movimento/utente. | Massima onestà epistemica. | Lascia scoperto nell'immediato il caso `all_movements` non forzato se non si usa il redirect `alternating_station`. | Complementare all'Opzione 2 per la calibrazione futura di soglie numeriche oggi assenti. |

**Conclusione operativa per EMOM:**
- In generazione automatica (`emomMode` non forzato dall'utente): dare priorità a `alternating_station` per tutti i profili con `alternating_station_preferred` (4/5 profili + `null` baseline) e, anche su `metabolic_threshold`, quando `N >= 4` su `intervalSec <= 60s` con unità non-timed, preferire piani `90s/120s` o `alternating_station` come **scelta di qualità del motore**.
- Quando `all_movements` è esplicitamente richiesto dall'utente su stazioni non-timed (`S-06`): **non** restituire `status: 'incompatible'` spacciandolo per vincolo temporale certo. Se si vuole un blocco su `N >= 4` in `<= 60s`, deve essere deciso e approvato dall'utente come **vincolo di prodotto/programmazione esplicito** (`Categoria C`) con codice diagnostico non temporale (`heuristic_all_movements_density_cap`); altrimenti, il comportamento contrattualmente più pulito è scalare verso la fascia bassa (`compact_low`/`short_explosive`) ed emettere `status: 'prescribed_with_warnings'` mantenendo `temporalEvaluability: 'not_evaluable'`.

---

## 5. Revisione DoseBand

### 5.1 Analisi delle finestre candidate e dei gap / sovrapposizioni

Le 5 fasce candidate da `M.PS-2-A` erano:

| `MetconPrescriptionDoseBand` | `lowRatio` | `anchorRatio` | `highRatio` | Ampiezza banda | Passo tra ancore | Sovrapposizione con adiacente |
|---|---|---|---|---|---|---|
| `short_explosive` | `0.00` | `0.15` | `0.28` | `0.28` | — | con `compact_low`: `0.13` (`0.15..0.28`) |
| `compact_low` | `0.15` | `0.28` | `0.40` | `0.25` | `+0.13` | con `moderate_sustainable`: `0.10` (`0.30..0.40`) |
| `moderate_sustainable` | `0.30` | `0.42` | `0.55` | `0.25` | `+0.14` | con `balanced_central`: `0.13` (`0.42..0.55`) |
| `balanced_central` | `0.42` | `0.55` | `0.68` | `0.26` | `+0.13` | con `moderate_high_density`: `0.10` (`0.58..0.68`) |
| `moderate_high_density` | `0.58` | `0.72` | `0.85` | `0.27` | `+0.17` | — |

**Osservazioni matematiche critiche sui valori proposti:**
1. **Spaziatura delle ancore ragionevole ma non dimostrata:** il passo `0.13–0.17` evita collassi sui range medio-ampi (`span >= 15`), ma sui range molto stretti (`span <= 15` o con step grossi) produce collisioni dirette tra fasce adiacenti.
2. **Sovrapposizione elevata (`0.10..0.13`) tra bande adiacenti:** nella ricerca discreta (`Fase 2`), consentire a una banda di scorrere fino a `lowRatio`/`highRatio` può far sì che `compact_low` (`high = 0.40`) invada quasi tutta la metà inferiore di `moderate_sustainable` (`anchor = 0.42`). Ciò riduce la separazione tra `controlled` e `challenging` quando la ricerca discreta spinge verso il bordo.
3. **Asimmetria agli estremi:** `short_explosive` arriva a `0.00` (ammettendo esattamente `min`), mentre `moderate_high_density` si ferma a `0.85` (evitando di spingere automaticamente a `range.max` = `1.00`, scelta prudente dato `athleticCapacity.status = 'missing'`). Tuttavia, `short_explosive` (`0.15` anchor) su `air_bike [20..120s]` dà `35s`, valore già moderato-lattacido più che esplosivo (`20–25s`) in un contesto `power_sprint + peak`!

### 5.2 Tabella comparativa su esempi reali del catalogo (`INITIAL_EXERCISE_VARIANTS`)

Tutti i valori sotto sono calcolati sui **range reali** verificati in `src/data/defaultVariants.ts`, usando quantizzazione che non viola gli estremi `[min, max]`:

| Tipologia range | Variante reale `[min, max]` | `short_explosive` `(0.15 [0..0.28])` | `compact_low` `(0.28 [0.15..0.40])` | `moderate_sustainable` `(0.42 [0.30..0.55])` | `balanced_central` `(0.55 [0.42..0.68])` | `moderate_high_density` `(0.72 [0.58..0.85])` | Collisioni / Note critiche |
|---|---|---|---|---|---|---|---|
| **Ripetizioni bilaterali (ampio)** | `air_squat [10, 35]` (`span=25`) | `14 [10..17]` | `17 [14..20]` | `21 [18..24]` | `24 [21..27]` | `28 [25..31]` | Nessuna collisione sulle ancore (`14/17/21/24/28`). |
| **Ripetizioni bilaterali (stretto)** | `front_squat [5, 12]` (`span=7`) | `6 [5..7]` | `7 [6..8]` | `8 [7..9]` | `9 [8..10]` | `10 [9..11]` | Bande contigue differiscono di `1` sola rep; gli intervalli `[low..high]` si sovrappongono su 2 punti su 3. |
| **Ripetizioni bilaterali (medio)** | `thruster_bilanciere [6, 21]` (`span=15`) | `8 [6..10]` | `10 [8..12]` | `12 [11..14]` | `14 [12..16]` | `17 [15..19]` | Separazione netta `8/10/12/14/17`. |
| **Ripetizioni bilaterali (medio)** | `push_up [8, 25]` (`span=17`) | `11 [8..13]` | `13 [11..15]` | `15 [13..17]` | `17 [15..20]` | `20 [18..22]` | Separazione netta `11/13/15/17/20`. |
| **Ripetizioni alternate / unilaterali (`EVEN`)** | `db_snatch_alt [10, 24]` (`8` pari) | `12 [10..14]` | `14 [12..16]` | `16 [14..18]` | `18 [16..20]` | `20 [18..22]` | Separazione netta `12/14/16/18/20`. |
| **Ripetizioni alternate (`EVEN`, stretto)** | `renegade_row [8, 20]` (`7` pari) | `10 [8..12]` | `12 [10..12]` | **`14` `[12..14]`** | **`14` `[14..16]`** | `16 [14..18]` | **COLLISIONE:** `moderate_sustainable` (`13.0 -> 14`, o `12` per tie-break) e `balanced_central` (`14.6 -> 14`) collidono su `14`! (`camminata_affondi rep [12, 24]`: `18` su entrambe!) |
| **Secondi (ergometro)** | `air_bike [20, 120]` (`5s`) | `35 [20..50]` | `50 [35..60]` | `60 [50..75]` | `75 [60..90]` | `90 [80..105]` | In `power_sprint`, ancora `35s` in `[20..50]` è **troppo alta** se l'intento è sforzo breve esplosivo (`20-25s`). |
| **Secondi (isometria / corda)** | `plank_isometrico [20, 60]` (`5s`) | `25 [20..30]` | `30 [25..35]` | `35 [30..40]` | `40 [35..45]` | `50 [45..55]` | Progressione regolare `25/30/35/40/50`. |
| **Secondi (corsa)** | `corsa_libera [45, 360]` (`5s`) | `90 [45..135]` | `135 [90..170]` | `175 [140..220]` | `220 [175..260]` | `270 [230..315]` | Ampia risoluzione (`45s` di passo). |
| **Metri (scala piccola)** | `camminata_affondi [15, 30]` (`5m`, `4` punti) | `15 [15..20]` | **`20` `[15..20]`** | **`20` `[20..25]`** | **`25` `[20..25]`** | **`25` `[25..30]`** | **COLLISIONE DOPPIA:** `4` soli multipli di `5m` (`15, 20, 25, 30`) causano collasso su `20m` e `25m` tra coppie di bande. |
| **Metri (scala piccola-media)** | `farmer_walk [20, 80]` (`5m` vs `10m`) | `30` (`5m`) / `30` (`10m`) | `35` (`5m`) / `40` (`10m`) | `45` (`5m`) / `50` (`10m`) | `55` (`5m`) / `50` (`10m`) | `65` (`5m`) / `60` (`10m`) | Con `step=10m`, `45.2->50` e `53.0->50` collidono su `50m`; **con `step=5m` niente collisioni (`30/35/45/55/65`)!** |
| **Metri (scala media)** | `shuttle_run_metcon [40, 200]` (`20m`) | `60 [40..80]` | `80 [60..100]` | `100 [80..120]` | `120 [100..140]` | `160 [140..180]` | Con `step=20m` (`40,60,80,...,200`) **nessuna collisione** e tutti gli estremi inclusi! |
| **Metri (scala grande)** | `tapis_salita_camminata [150, 500]` (`50m`) | `200 [150..250]` | `250 [200..300]` | `300 [250..350]` | `350 [300..400]` | `400 [350..450]` | Con `step=50m` separazione pulita `200/250/300/350/400` e `150` incluso. (`100m` perderebbe `150`). |
| **Metri (scala grande)** | `corsa_libera [200, 1600]` (`50m`) | `400 [200..600]` | `600 [400..750]` | `800 [600..950]` | `950 [800..1150]` | `1200 [1000..1400]` | Separazione netta `400/600/800/950/1200`. |
| **Calorie** | `air_bike [8, 25]` (`1 cal`) | `11 [8..13]` | `13 [11..15]` | `15 [13..17]` | `17 [15..20]` | `20 [18..22]` | Con `step=1 cal` separazione pulita `11/13/15/17/20`. (`2 cal` taglierebbe `25`). |

### 5.3 Audit sulla matrice congelata `5×4` (`null !== 'challenging'` e collisioni `peak === challenging`)

L'ispezione di tutte le `24` celle (`METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX` + `UNSPECIFIED_PROFILE_FORMAT_BASELINE`) mostra un fatto contrattuale critico:

1. **In `7/24` celle**, `unspecifiedIntensityDoseBand` è esplicitamente **più basso** di `intensityDoseBands.challenging`:
   - `aerobic_endurance.interval`, `low_impact_aerobic.interval`, `NULL.amrap`, `NULL.for_time`, `NULL.interval`: `unspecified = moderate_sustainable` vs `challenging = balanced_central`;
   - `strength_endurance.amrap`, `low_impact_aerobic.for_time`: `unspecified = compact_low` vs `challenging = moderate_sustainable`.
2. **In `17/24` celle**, la matrice congelata `5×4` assegna lo stesso identificatore `DoseBand` a `unspecified` e `challenging` (es. `metabolic_threshold.*`: `balanced_central`; `aerobic_endurance.{amrap, for_time, emom}`: `moderate_sustainable`; `strength_endurance.{for_time, emom, interval}`: `moderate_sustainable`; `power_sprint.*`: `short_explosive`).
3. **In `5/20` celle**, anche `challenging` e `peak` condividono lo stesso identificatore `DoseBand` (`power_sprint.*` → `short_explosive`; `low_impact_aerobic.interval` → `balanced_central`).

**Regola di progettazione correttiva (senza modificare la matrice congelata):**
- Il motore **non deve mai** collassare `context.effectiveIntensity` a `'challenging'` quando `status === 'unspecified'`. Deve sempre leggere `rule.unspecifiedIntensityDoseBand` e registrare nel `rationale` `baseline neutra non specificata` (`operationalBaseline: 'neutral_unspecified_baseline'`).
- Nei casi in cui `unspecified` e `challenging` mappano allo stesso nome `DoseBand`, o quando `challenging` e `peak` mappano entrambi a `short_explosive` (`power_sprint`), occorre decidere se mantenere la stessa ancora `anchorRatio` (trattando la fascia come equivalente in quel profilo specifico e differenziando solo in `AMRAP`/`FOR TIME` o margini EMOM) oppure applicare una differenziazione intra-banda (es. in `power_sprint + peak` usare la porzione inferiore `[lowRatio..anchorRatio]` di `short_explosive`, ~`0.05..0.10`, per ridurre la durata del burst e massimizzare il recupero residuo, come previsto da `engineLevers` in `metconPrescriptionSpec.ts:562, 587`).
- **Tutti i numeri della tabella `DoseBand`** (`0.00..0.28`, `0.15..0.40`, ecc., e l'eventuale posizione `0.05..0.10` per `power_sprint + peak`) restano **parametri euristici sperimentali da approvare in Matrice C**, **non** valori validati empiricamente.

---

## 6. Revisione AMRAP

### 6.1 Analisi critica delle proposte di `M.PS-2-A`

In `M.PS-2-A` (`§4.2` e `§8 Categoria B`) erano stati introdotti due insiemi di parametri numerici senza alcuna derivazione dal codice:
1. **Damping sulla finestra lunga AMRAP:** soglia `> 960s` (`16 min`) con riduzione lineare fino a `-0.12` a `2100s` (`35 min`).
2. **Modificatori per cardinalità `N`:** `N=2 -> +0.03`, `N=3 -> 0`, `N=4 -> -0.05`, `N=5 -> -0.09`, `N=6 -> -0.12`.

**Esito della verifica critica:**
- **Perché `16 min` e `-0.12` sono arbitrari:** nel repository non esiste alcun dato né soglia `16 min` (la policy in `metconDurationPolicy.ts` ha limite globale `2100s = 35 min`, e i test P0 `A1/A2` verificano esclusivamente l'invarianza tra `9'` e `15'`). Presentare `16'` e `-0.12` come "continuità calibrata" maschera una scelta numerica puramente euristica.
- **Perché `-0.12` + `N=6 (-0.12)` sommano `-0.24` di spostamento fuori controllo:** se applicati entrambi in sottrazione al `ratio` (`compact_low` `anchor = 0.28 -> 0.28 - 0.24 = 0.04`), spingono sistematicamente l'AMRAP lungo a `6` stazioni vicino al `range.min` assoluto (comprimendo quasi ogni stazione al minimo anche quando non serve), oppure forzano la prescrizione fuori dal bordo inferiore `lowRatio` della `DoseBand` scelta!
- **Differenza reale tra categorie di movimento in `AMRAP`:**
  - *Movimenti ciclici (`calorie` / `metri` ergometri e corsa):* i range del catalogo (`corsa 200..1600m`, `vogatore 200..1000m`) hanno un margine superiore molto elevato pensato anche per lavori isolati; su `AMRAP` con `N >= 4` stazioni, una dose sopra `0.50` del range allunga enormemente il singolo giro riducendo la rotazione tra stazioni. Qui il contenimento al crescere di `N` ha una reale ragione strutturale (evitare giri eccessivamente lunghi).
  - *Movimenti resistivi (`kettlebell`, `manubri`, `bilanciere`) e tecnici (`advanced`, `heavy_barbell_cycling`):* il vincolo è l'integrità esecutiva della singola stazione; un `+0.03` per `N = 2` rischia al contrario di alzare troppo i set solo perché le stazioni sono 2! (Lo stesso `M.PS-2-A` aveva dovuto aggiungere l'eccezione "se non resistivo/tecnico").

### 6.2 Alternativa più sobria e verificabile per `AMRAP`

Si propongono e confrontano due opzioni di implementazione per `AMRAP`:

- **Alternativa A1 (Conservativa intra-banda — RACCOMANDATA per prima implementazione):**
  1. **La durata `windowDurationSec` NON modifica la `DoseBand` per `duration <= 15'–16'`** (preserva strettamente l'invarianza di `metconProtocolTimingP0.test.ts` A1/A2 su `9' vs 15'`).
  2. **Su finestre lunghe (`>= 20'` = `>= 1200s`, oppure `> 16'`)**, invece di un `-0.12` continuo che sfonda la banda, la finestra lunga agisce solo come **spostamento entro i limiti `[lowRatio, anchorRatio]`** della stessa `DoseBand` (es. usando `lowRatio` invece di `anchorRatio`), senza mai scendere sotto `lowRatio` della fascia (salvo guardrail tecnico `advanced`).
  3. **La cardinalità `N`** agisce solo in riduzione conservativa per evitare giri ipertrofici su `N >= 4` (rimuovendo il `+0.03` su `N = 2`!) e mantenendo la dose quantizzata dentro `[lowRatio, highRatio]` della banda attiva (o al più un passo discreto verso il bordo inferiore della banda per `N = 5..6` e unità cicliche lunghe `metri`).
- **Alternativa A2 (Offset parametrici di `M.PS-2-A`):** usare `> 960s -> -0.12` e `+0.03..-0.12`. Richiede approvazione numerica esplicita e introduce il rischio di doppio sconto `-0.24` fino al minimo del range.

In entrambe le alternative, **nessun** numero in `AMRAP` può essere presentato come stima di consumo energetico, soglia fisiologica o previsione di round completabili.

---

## 7. Revisione quantizzazione

La regola di `M.PS-2-A §4.7` aveva introdotto griglie estetiche (`100m`, `25m`, `2 cal`, `5s`) che **escludono estremi reali del catalogo** se applicate rigidamente come multipli assoluti di `0`.

### 7.1 Errori dimostrati sulle griglie di `M.PS-2-A` sul catalogo reale
Verifica esaustiva su `INITIAL_EXERCISE_VARIANTS` (`60` `ripetizioni`, `15` `secondi`, `14` `metri`, `7` `calorie`):
- **`metri` `[150, 500]` (`tapis_salita_camminata`), `[150, 600]` (`curved_treadmill`, `air_runner`), `[150, 800]` (`skierg`):** uno step `100m` ammette `{200, 300, ...}` e **taglia fuori `150m`** (`range.min`)! Lo step **`50m`** include `150m` e copre `{150, 200, 250, ...}` in modo pulito.
- **`metri` `[40, 200]` (`shuttle_run_metcon`):** uno step `25m` ammette `{50, 75, 100, 125, 150, 175, 200}` e **taglia fuori `40m`** (`range.min`)! Lo step **`20m`** include esattamente `{40, 60, 80, 100, 120, 140, 160, 180, 200}`.
- **`metri` `[20, 80]` (`farmer_walk`):** lo step `10m` causa collisione tra bande (`45.2 -> 50` e `53.0 -> 50`); lo step **`5m`** mantiene 13 punti puliti senza collisioni.
- **`metri` `[15, 30]` (`camminata_affondi`, `walking_lunges_db`):** con `5m` restano solo `4` punti (`15, 20, 25, 30`). Va accettato esplicitamente che la scala piccola `<= 30m` ha risoluzione limitata a `5m` (oppure `1m` solo per eventuali disambiguazioni custom).
- **`calorie` `[8, 25]` (`air_bike`, `skierg`, `air_runner`, `tapis_salita_camminata`) e `[10, 25]` (`tapis_roulant`, `curved_treadmill`):** uno step `2 cal` pari taglia fuori `25` (`max`), mentre `step = 1 cal` preserva l'intero `[8..25]` con risoluzione pulita tra tutte e 5 le `DoseBand`.
- **`secondi` `[45, 360]` (`corsa_libera`):** un passo `10s` taglia fuori `45s` (`range.min`). E in `INTERVAL desiredDurationSec`, qualsiasi griglia `5s` o `10s` è **solo preferenza iniziale**: se non produce divisori esatti di `desiredDurationSec`, il solver **deve** scendere a passo `1s` all'interno di `[min, max]`.

### 7.2 Gerarchia obbligatoria di quantizzazione (Precisione > Estetica)

Per ogni stazione, i livelli di priorità sono fissati in ordine stretto e non invertibile:

1. **Livello 1 — Dominio chiuso `[range.min, effectiveMax]` e casi singoletto (`min === max`):** qualsiasi candidato generato deve trovarsi nell'intervallo reale della variante ed essere `> 0`. Se `min === max`, il valore è unico e non viene mai arrotondato a una griglia esterna.
2. **Livello 2 — Granularità nativa e vincoli strutturali duri:**
   - `'ripetizioni'`: esclusivamente interi; se `evenParityRequired === true` (`unilateral` / `alternating`), esclusivamente interi **pari `>= 2`** in `[min, max]` tramite `getEvenIntegersInRange` / `snapToNearestEvenInBounds` (`src/utils/metconCatalog.ts`).
   - `'calorie'`, `'metri'`, `'secondi'`: interi `>= 1` come granularità nativa minima di base (salvo range custom con `min`/`max` non multipli della griglia estetica).
3. **Livello 3 — Esattezza aritmetica del protocollo (`INTERVAL desiredDurationSec`, `EMOM sum <= intervalSec` e `<= intervalSec / N`):**
   - In `INTERVAL` con `desiredDurationSec !== null`, la griglia estetica `5s` è provata **per prima**; se nessuna combinazione su griglia `5s` soddisfa esattamente `D(R) === desiredDurationSec`, **è obbligatorio il fallback alla griglia `1s`** dentro `[min, max]` (e solo in mancanza di soluzioni a `1s` si dichiara `incompatible`).
   - In `EMOM all_movements`, se la griglia `5s` supera `intervalSec` o `intervalSec / N`, il solver cerca verso il basso su `5s` e, se necessario dentro `[min, max]`, fino a `1s`.
4. **Livello 4 — Griglia pratica preferita per unità (solo se genera punti validi dentro `[min, max]`):**
   - `'ripetizioni'`: `step = 1` (o `step = 2` imposto solo da `evenParityRequired`).
   - `'calorie'`: **`step = 1` fisso** (niente `step = 2` arbitrario).
   - `'secondi'`: **`step = 5` preferito**, **con estremo superiore/inferiore ammesso anche se non multiplo di `5`**.
   - `'metri'`: scala su `(range.min, range.max)`:
     - `max <= 100`: `step = 5m` (se entrambi gli estremi o punti interni sono multipli di 5; altrove fallback `1m`);
     - `100 < max <= 250`: `step = 20m` (se `min % 20 === 0` e `max % 20 === 0`, come `40..200`), altrimenti `10m` o `5m`;
     - `max > 250`: `step = 50m` (se copre gli estremi/punti dentro `[min, max]`, evitando `100m` come default che taglia `150m`).
5. **Livello 5 — Fallback deterministico di griglia:** se la griglia preferita produce meno di `2` punti distinti in un range con `max - min > 0` (es. range custom `152..158m` o `37..42s`), scala deterministicamente nella catena `50m -> 25m -> 10m -> 5m -> 1m` e `5s -> 1s`. Nessun range valido del contratto `M.PS-1-R1` deve mai restituire `empty candidate set`.

---

## 8. Verifica matematica S-01...S-15

Ogni scenario di `M.PS-2-A` viene qui riesaminato sui range reali di `INITIAL_EXERCISE_VARIANTS` e sulle formule esatte del codice.

### S-01 (`aerobic_endurance`, `amrap`, `challenging`, `20'`, `N=3`)
- **Varianti e range reali verificati:** `vogatore_metcon` (`metri [200..1000]`, `calorie [10..30]`, `secondi [30..180]`), `air_squat` (`ripetizioni [10..35]`), `push_up` (**corretto: `[8..25]`**, non `[6..20]`).
- **Verifica banda:** matrice `aerobic_endurance.amrap.challenging` → `moderate_sustainable` (`0.42`, `[0.30..0.55]`).
- **Calcoli senza damping (ancora `0.42`):** `vogatore = 18 cal` (`18.4`), `air_squat = 21 rep` (`20.5`), `push_up = 15 rep` (`15.1`). Con opzione conservativa intra-banda `20'` (`lowRatio = 0.30`): `vogatore = 16 cal`, `air_squat = 18 rep`, `push_up = 13 rep`.
- **Esito:** `status: 'prescribed'`, `structuralRounds: null`, `temporalEvaluability: 'not_evaluable'`, `prescribedDurationSec: null`, `estimatedDurationSec: null`.
- **Errore corretto rispetto a M.PS-2-A:** corretto il range `push_up [8..25]` (e la quantità corrispondente: `13..15`, non `10`) e separata la natura euristica dell'attenuazione su `20'`.

### S-02 (`aerobic_endurance`, `amrap`, `null`, `10'`, `N=3`)
- **Verifica contratto:** `effectiveIntensity.status = 'unspecified'`, `level = null`, `operationalBaseline = 'neutral_unspecified_baseline'`.
- **Nota critica matrice:** in `aerobic_endurance.amrap`, `unspecifiedIntensityDoseBand` nella matrice congelata `5×4` vale **`moderate_sustainable`**, cioè lo stesso nome di `challenging` (`S-02` di `M.PS-2-A` usava la stessa etichetta, mentre differiscono in `7/24` celle come `aerobic_endurance.interval` o `NULL.amrap`). Il motore deve comunque tracciare `baselineKind: 'neutral_unspecified_baseline'` distinto da `'explicit'`.
- **Calcoli su `10'` (invarianza `<= 15'`):** `vogatore = 18 cal`, `air_squat = 21 rep`, `push_up = 15 rep`. `temporalEvaluability: 'not_evaluable'`.

### S-03 (`metabolic_threshold`, `for_time`, `peak`, `timeCapSec: 360`, `N=5`)
- **Varianti e range reali verificati:** `corsa_libera` (`metri [200..1600]`, `secondi [45..360]`), `box_jump` (`[8..20]`), `dball_carry` (nome reale di `Bear Hug`, `metri [20..60]`, `secondi [20..60]`), `farmer_walk_rack` (`metri [20..60]`, `secondi [20..60]`), `thruster_bilanciere` (**corretto: `ripetizioni [6..21]`**, non `[5..15]`, `technicalComplexity: 'intermediate'`).
- **Correzione di livello rispetto a M.PS-2-A:** `M.PS-2-A` affermava che `360s` "elimina i round >= 4". In realtà, **nessun calcolo temporale** può stabilire se `2` o `4` round entrano in `360s` perché tutte le unità possono essere `metri`/`ripetizioni`. La selezione di **`structuralRounds = 2`** (con dosi compatte nella banda bassa dell'intervallo ammissibile, es. `200–400m Corsa`, `10–12 Box Jump`, `20–30m` carry, `8–10 Thruster`) va motivata come **regola strutturale euristica anti-volume eccessivo su cap corto + `N = 5`**, lasciando `temporalEvaluability: 'not_evaluable'` e `estimatedDurationSec: null`.
- **Assunzione nascosta rimossa:** il `2` round non certifica che il WOD finisca entro `6'`.

### S-04 (`metabolic_threshold`, `for_time`, `controlled`, `timeCapSec: 1800`, `N=2`)
- **Varianti e range reali verificati:** `kb_swing` (`[10..25]`), `burpees_classici` (**ID corretto**, `[6..20]`).
- **Verifica:** `metabolic_threshold.for_time.controlled` → `moderate_sustainable` (`0.42`): `kb_swing = 16 rep`, `burpees_classici = 12 rep`. Con `structuralRounds = 3` (coerente con `controlled` + `for_time`, mai moltiplicato per `1800s / 360s = 5×`).
- **Esito:** `temporalEvaluability: 'not_evaluable'`, `estimatedDurationSec: null`.

### S-05 (`strength_endurance`, `emom`, `controlled`, `12'`, `60s`, `N=3`)
- **Varianti e range reali verificati:** `front_squat` (`conditional`, `[5..12]`, `['heavy_barbell_cycling', 'machine_or_rack_setup']` — richiede `allowConditional: true` altrimenti filtrato a monte), `push_press_db` (**corretto: `[8..18]`**, non `[6..16]`), `farmer_walk` (`metri [20..80]`, `secondi [20..60]`).
- **Verifica EMOM:** `resolveExactEmomPlansForDuration` (`requestedDurationMin: 12`, `movementsCount: 3`, `intervalSec: 60`) → `alternating_station`, `targetRounds = 4` (`4 × 3 × 60s = 720s`).
- **Dosi su `compact_low` (`0.28`):** `front_squat = 7 rep` (o `6` con guardrail `heavy_barbell_cycling`), `push_press_db = 11 rep`, `farmer_walk = 35m` (o `35s` in `secondi`).
- **Esito:** `temporalEvaluability: 'not_evaluable'` (se sono presenti `rep`/`metri`), `structuralRounds: 4` (`emom_rotations`), `prescribedDurationSec: null`.

### S-06 (`strength_endurance`, `emom all_movements` forzato dall'utente, `12'`, `60s`, `N=4` in `'ripetizioni'`)
- **ERRORE GRAVE DI `M.PS-2-A` CORRETTO:** `M.PS-2-A` dichiarava `status: 'incompatible'` sostenendo che "`4` stazioni non-timed in `60s` eccede il tetto di sicurezza".
- **Verifica su codice e contratti:**
  - nessuna stazione è in `'secondi'`;
  - `evaluateEmomTemporalFeasibility()` (`metconTiming.ts` + test `B2`) su `4` stazioni in `'ripetizioni'` restituisce **`status: 'not_evaluable'`, `hasHardViolations: false`, `isCertifiedFeasible: false`**;
  - dichiararlo matematicamente `incompatible` viola il divieto di dedurre tempi di esecuzione non presenti nel dominio! (Esempio contro-fattuale: `5 Air Squat + 5 Push-up + 4 V-up + 4 Row` possono benissimo entrare in `60s`, o anche no — non è decidibile senza telemetria).
- **Esito corretto secondo il modello rivisto:**
  - con redirect automatico di generazione (`emomMode` non forzato): preferisce `alternating_station` (`4 × 3 × 60s = 720s` per `N=3` o `3 × 4 × 60s = 720s` per `N=4`, tutto `alternating_station` valido);
  - se l'utente **forza** `all_movements` con `N=4` in `60s` su `rep`: `status: 'prescribed_with_warnings'`, `temporalEvaluability: 'not_evaluable'`, `structuralRounds: 12` (`emom_intervals`), dosi contenute verso `[range.min .. compact_low.low]` + **warning esplicito di alta densità/non certificabilità** nello slot condiviso da `60s` *(salvo espressa scelta di prodotto in Matrice C di introdurre un veto euristico non temporale)*.

### S-07 (`power_sprint`, `emom alternating`, `peak` vs `controlled`, `10'`, `60s`, `N=2`)
- **Varianti e range reali verificati:** `air_bike` (`secondi [20..120]`, `span=100`), `shuttle_run_metcon` (`secondi [20..90]`, `span=70`).
- **INCOERENZA NUMERICA DI `M.PS-2-A` CORRETTA:** `M.PS-2-A` aveva scritto "`controlled` -> `25-30s`, `peak` -> `20s`" senza applicare le proprie formule di `§8`! Infatti:
  - Applicando `compact_low` (`0.28`) grezzo a `Air Bike [20..120]`: `20 + 100 × 0.28 = 48s -> 50s` (solo `10s` di recupero su `60s`!). Su `Shuttle Run [20..90]`: `20 + 70 × 0.28 = 39.6s -> 40s` (`20s` recupero).
  - Applicando `short_explosive` (`0.15`) grezzo a `Air Bike [20..120]`: `20 + 100 × 0.15 = 35s` (`25s` recupero). Su `Shuttle Run [20..90]`: `20 + 70 × 0.15 = 30.5 -> 30s` (`30s` recupero).
  - **Causa del bug di ragionamento in `M.PS-2-A`:** in `EMOM`, il tetto effettivo del movimento non è solo `range.max` (`120s`), ma `effectiveMax = min(range.max, availableSlotSec - heuristicMarginSec)`. E su `power_sprint`, l'intento dichiarato dalla matrice `5×4` (`short_burst_with_recovery`, `ample_recovery_margin`, `collega peak -> accorciare la finestra`) richiede un **limite operativo di slot in `power_sprint`** (es. `<= 30s` in `60s` con `controlled` e `<= 20..25s` con `peak`, cioè porzione inferiore della banda `short_explosive`, compatibile con `min = 20s` di `air_bike` e `shuttle_run`).
- **Esito:** `status: 'prescribed'`, `temporalEvaluability: 'evaluable'`, `prescribedDurationSec: 600`, `estimatedDurationSec: null` (o `600` solo se `intervalEngine`/`EMOM` espone la durata totale prescritta certificata; in `MetconPrescriptionResult` il contratto `M.PS-1` impone `prescribedDurationSec: 600` ed `estimatedDurationSec: null` se si separa la durata prescritta dalla stima di completamento), `arithmeticVerificationKind: 'exact_seconds_sum'`.

### S-08 (`power_sprint`, `interval timed_only`, `peak`, `desiredDurationSec: 600`, `restMode: 'between_rounds'`, `restBetweenRoundsSec: 40`, `N=2`)
- **Varianti e range reali verificati:** `air_bike` (`secondi [20..120]`), `skierg` (`secondi [20..120]`).
- **Verifica algebrica esatta su `src/utils/intervalEngine.ts`:**
  - `resolveEffectiveIncludeFinalRest` per `restMode: 'between_rounds'` restituisce **sempre `false`** (`metconDomainContracts.ts:232-233`).
  - L'equazione esatta della durata totale è:
    $$D(R, w_0, w_1) = R \cdot (w_0 + w_1) + (R - 1) \cdot B$$
    con $B = 40\text{s}$ (obbligatorio e fornito esplicitamente in `intervalOptions`, mai inventato).
  - Risoluzione esaustiva per $R \in \{1..15\}$ con $w_0, w_1 \in [20, 120]$:
    - $R = 4$: $W_{\text{round}} = (600 - 120)/4 = 120\text{s}$ → $(60, 60)$ (fuori da `short_explosive [20..48s]`).
    - $R = 5$: $W_{\text{round}} = (600 - 160)/5 = 88\text{s}$ → es. $(44, 44)$ (nessuna coppia su griglia `5s` somma a `88` perché `88 % 5 !== 0`; inoltre `44s` è vicino al limite superiore `48s` di `short_explosive`, lontano dall'intento `peak`).
    - $R = 6$: $400 / 6$ non intero (nessuna soluzione).
    - $R = 7$: $360 / 7$ non intero (nessuna soluzione).
    - **$R = 8$**: $W_{\text{round}} = (600 - 280)/8 = 320 / 8 = 40\text{s}$ → **$(w_0=20, w_1=20)$**! Verifica: $8 \times (20 + 20) + 7 \times 40 = 320 + 280 = 600\text{s}$ esatti, griglia `5s`, dentro `short_explosive` (`[20..48s]`)!
    - $R = 9$: $280 / 9$ non intero.
    - $R = 10$: $W_{\text{round}} = 24\text{s}$ → $(12, 12) < 20\text{s}$ (sotto `range.min`).
- **Errore di testo corretto in `M.PS-2-A`:** `M.PS-2-A` aveva scritto "banda `short_explosive` (`20..35s`)" confondendo l'ancora `0.15` (`35s`) con l'estremo superiore `0.28` (`48s`). In realtà $(20, 20)$ cade esattamente al **bordo inferiore (`0.00`)** della banda `short_explosive` (`[20..48s]`), unica soluzione simmetrica su griglia `5s` dentro la banda! Verifica esatta superata al 100%.

### S-09 (`low_impact_aerobic`, `interval`, `challenging`, `rounds: 4`, `restMode: 'after_each_station'`, `rest: 15s`, `N=3` misto)
- **Varianti e range reali verificati:** `vogatore_metcon` (`secondi [30..180]`), `farmer_walk` (`secondi [20..60]`), `air_squat` (`ripetizioni [10..35]`).
- **Verifica unità:** in `timed_if_available`, `vogatore_metcon` e `farmer_walk` selezionano `'secondi'` (`balanced_central 0.55` per `low_impact_aerobic.interval.challenging` → `vogatore = 115s` `[95..130]`, `farmer_walk = 40s` `[35..45]`; *nota: `M.PS-2-A` aveva scritto `60-75s` che corrispondeva erroneamente a `compact_low/moderate_sustainable` anziché a `balanced_central` della cella matrice!*), mentre `air_squat` mantiene `'ripetizioni'` (`24` rep su `balanced_central`).
- **Verifica `intervalEngine.ts`:** `includeFinalRest` per `'after_each_station'` è `seq.includeFinalRest === true` (default `false` se non specificato). Con stazione 2 in `'prescription'`, `durationEvaluability = 'partially_evaluable'`, `prescribedDurationSec: null`, `estimatedDurationSec: null`.
- **Nota `low_impact_aerobic.interval`:** verificare in `M.PS-2` se `balanced_central` (`115s`) su Vogatore sia opportuno per `low_impact_aerobic` o se convenga mantenerlo dentro `[95..130]` rispettando la cella congelata.

### S-10 (`strength_endurance`, `interval`, `controlled`, `rounds: 3`, `restMode: 'none'`, `N=2`)
- **Varianti e range reali verificati:** `renegade_row` (`alternating`, `ripetizioni [8..20]`, `EVEN`), `walking_lunges_db` (`alternating`, `ripetizioni [10..24] EVEN` o `metri [15..30]`).
- **Verifica parità:** in `compact_low` (`0.28`): `renegade_row` → `11.4` → snap pari **`12`**; `walking_lunges_db`: in `favor_reps_for_resistance`, `10..24` con `0.28` → `13.9` → snap pari **`14`** (oppure `20m` in `'metri'`).
- **Verifica warning:** `strength_endurance.interval` ha `recoveryMarginIntent: 'explicit_rest_required'`; con `restMode: 'none'` il motore **non inventa** recupero e segnala warning esplicito di coerenza (`explicit_rest_required`). `temporalEvaluability: 'not_evaluable'`.

### S-11 (`power_sprint`, `amrap`, `challenging`, `8'`, `N=2`)
- **Varianti e range reali verificati:** `kb_swing` (`[10..25]`), `box_jump` (`[8..20]`).
- **Verifica matrice:** `power_sprint.amrap` ha `coherenceStatus = 'incompatible'` (`short_burst_high_rest` su continuo) ma `explicitUserOverrideAllowed = true`.
- **Dosi `short_explosive` (`0.15`):** `kb_swing = 12 rep` (`12.3`), `box_jump = 10 rep` (`9.8`).
- **Esito:** `status: 'prescribed_with_warnings'`, `profileFormatCompatibility: 'incompatible'`, `temporalEvaluability: 'not_evaluable'`, `structuralRounds: null`. Verifica pienamente coerente.

### S-12 (`profileId: null`, `emom all_movements`, `6'`, `60s`, `N=6` custom `[15..15s]`)
- **Verifica aritmetica:** $6 \times 15\text{s} = 90\text{s} > 60\text{s}$ (e anche per-stazione $15\text{s} > 60/6 = 10\text{s}$).
- **Esito:** `status: 'incompatible'`, `temporalEvaluability: 'not_evaluable'` (`validateMetconPrescriptionResultInvariants`: una prescrizione `incompatible` non può essere `evaluable`), `prescribedQuantity: null` sulle stazioni, nessuna coercizione a `0`. Verifica aritmetica certa al 100%.

### S-13 (qualsiasi profilo, `interval timed_only`, `desiredDurationSec: 120`, `restMode: 'none'`, `N=2` custom `[25..25s]`)
- **Verifica algebrica (`intervalEngine.ts`):** `D(R) = R * (25 + 25) = 50R`. Con `50R = 120` → $R = 2.4 \notin \mathbb{Z}^+$ (`R=2 -> 100s`, `R=3 -> 150s`).
- **Esito:** `status: 'incompatible'`, `temporalEvaluability: 'not_evaluable'`, rigetto deterministico immediato. Verifica algebrica certa al 100%.

### S-14 (`metabolic_threshold`, `emom all_movements`, `challenging`, `12'`, `N=3` tutto `'secondi'`)
- **Varianti e range reali verificati:** `plank_isometrico` (`[20..60]`), `farmer_walk` (`[20..60]`), `shuttle_run_metcon` (`[20..90]`).
- **CORREZIONE RISPETTO A `M.PS-2-A`:**
  - **Su piano `intervalSec = 60s` (`12 × 60s = 720s`):**
    - somma minimi: `20 + 20 + 20 = 60s <= 60s`;
    - quota per stazione in `metconTiming.ts`: `60 / 3 = 20s`, e ogni stazione ha `min = 20s <= 20s`;
    - quindi per **`evaluateEmomTemporalFeasibility()`** (`B5` test) la combinazione `20s + 20s + 20s` in `60s` è **aritmeticamente valida ed `evaluable`** (`hasHardViolations: false`, `isCertifiedFeasible: true`, `intervalResidualRestSec: 0`)! Non è matematicamente `incompatible`.
    - Tuttavia ha **`residualRestSec = 0s`** (`0` secondi tra 3 esercizi in `60s`), quindi **viola solo un eventuale margine operativo euristico** (se configurato `> 0s`).
  - **Su piano alternativo `intervalSec = 90s` (`8 × 90s = 720s`) in `resolveExactEmomPlansForDuration`:**
    - `availableWorkWindowSecPerMovement = 90 / 3 = 30s`;
    - con ancora `balanced_central` (`0.55`): verrebbe `42s / 42s / 59s` (`sum = 143s > 90s` e `> 30s` per stazione — inammissibile), quindi il solver riduce nella banda `balanced_central` → poi entro `[min, 30s]`: es. `20s + 20s + 25s = 65s` (tutte `<= 30s`, `residualRestSec = 25s`, valido su entrambi i criteri!).
  - **Conseguenza:** il selettore di piani EMOM deve classificare `90s` (`25s` margine residuo) come preferibile a `60s` (`0s` margine residuo), ma **solo** dopo avere riconosciuto che `60s` con `3 × 20s` è aritmeticamente ammissibile (e in assenza di piani migliori, al più `prescribed_with_warnings`, non falsa incompatibilità matematica!).

### S-15 (`aerobic_endurance`, `for_time`, `challenging`, `timeCapSec: 180`, `N=2` custom `secondi [100..200]`)
- **Verifica algebrica esatta:** anche al minimo assoluto dei range ($100\text{s}, 100\text{s}$) e persino con $R = 1$:
  $$1 \times (100 + 100) = 200\text{s} > 180\text{s} \quad (\text{e per } R = 2:\ 400\text{s} > 180\text{s})$$
- **Esito:** `status: 'incompatible'`, `temporalEvaluability: 'not_evaluable'`, violazione aritmetica certa di cap inferiore su stazioni interamente in `'secondi'`. Verifica certa al 100%.

---

## 9. Strategia B+C definitiva proposta

L'architettura definitiva raccomandata per `src/utils/metconPrescriptionEngine.ts` è **Ibrida B + C (Band-Anchored Bounded Joint Search)** con separazione esplicita dei 7 livelli:

### 9.1 Cosa decide `DoseBand` (Fase B)
- Traduce `(profileId, format, effectiveIntensity)` tramite la matrice `5×4` congelata in una fascia semantica iniziale (`short_explosive`, `compact_low`, `moderate_sustainable`, `balanced_central`, `moderate_high_density`), mantenendo distinto `effectiveIntensity.status === 'unspecified'` (`neutral_unspecified_baseline`) da `'challenging'`.
- Fissa per ciascuna stazione `i`:
  - la **posizione target preferita (`anchorRatio`)**, eventualmente spostata verso `lowRatio` in presenza di finestra lunga `AMRAP` (solo se `>= 20'` per preservare l'invarianza `9'..15'`), `N >= 4` o guardrail tecnico su varianti `advanced` / `heavy_barbell_cycling`;
  - la **finestra ammissibile primaria** `[lowRatio, highRatio]` dentro `[range.min, range.max]`, usata come funzione di penalità di distanza nella ricerca discreta.

### 9.2 Cosa decide la ricerca discreta (Fase C)
Agisce congiuntamente sulle tuple già formate:
- **In `INTERVAL` con `desiredDurationSec !== null`:** enumera tutti gli interi $R \in [R_{\min}, R_{\max}]$ compatibili con `intervalEngine.ts` (`restMode`, `effectiveIncludeFinalRest`), risolve la somma di lavoro richiesta $W_{\text{round}}(R)$, ripartisce $W_{\text{round}}(R)$ tra le $N$ stazioni minimizzando la somma pesata delle distanze dalle rispettive ancore quantizzate su griglia `5s` (e fallback `1s` se nessuna soluzione `5s` esiste), entro `[min_i, max_i]`.
- **In `EMOM all_movements` (`secondi`):** cerca `(q_0..q_{N-1})` su griglia `5s` (fallback `1s`) minimizzando la distanza dalle ancore sotto i vincoli $\sum q_i \le \text{intervalSec} - \text{margin}$ e $q_i \le \lfloor \text{intervalSec} / N \rfloor$ (con fallback controllato a `margin = 0` + `warning` se l'unica soluzione valida ha `residualRestSec === 0`).
- **In `FOR TIME`:** sceglie congiuntamente `(structuralRounds, q_0..q_{N-1})` dentro l'insieme strutturale ammesso per `(profile, intensity, N, timeCapSec)`, verificando in caso di stazioni in `'secondi'` che $R \cdot \sum q_{i,\text{sec}} \le \text{timeCapSec}$.

### 9.3 Vincoli duri insuperabili (Hard Constraints)
Nessun punteggio può compensare la violazione di uno dei seguenti invarianti:
1. Validità del contesto `validateMetconPrescriptionContext(context)` (`M.PS-1-R1`).
2. `range.min <= q_i <= range.max`, `q_i > 0`, mai `0` su dati mancanti o incompatibili.
3. Unità `'ripetizioni'` sempre intera; `evenParityRequired === true` sempre intero pari `>= 2`.
4. `EMOM`: su stazioni `'secondi'`, `q_i <= intervalSec` (`alternating_station`), $\sum q_i \le \text{intervalSec}$ e (finché vigente in `metconTiming.ts`) $q_i \le \text{intervalSec} / N$ (`all_movements`).
5. `FOR TIME`: su eventuale sottoinsieme in `'secondi'`, $R \cdot \sum_{i \in T} q_i \le \text{timeCapSec}$.
6. `INTERVAL desiredDurationSec`: esattezza della durata totale $D(R, w) \equiv \text{desiredDurationSec}$ (errore `0s` sugli interi) secondo l'equazione di `intervalEngine.ts`, senza mai aggiungere rest nascosti.
7. Nessuna conversione tra unità (`rep/cal/m` ↔ `secondi`) e piena conformità a `validateMetconPrescriptionResultInvariants()`.

### 9.4 Regole euristiche esplicite (Dichiarate e Separabili)
- Tutte le modulazioni su `AMRAP` (finestra lunga, `N`), la selezione di `structuralRounds` su cap brevi/medi/lunghi in `FOR TIME`, l'eventuale margine operativo di transizione su slot `EMOM` (`> 0s`) e il guardrail tecnico su `userLevel`/`heavy_barbell_cycling` sono isolati in una struttura di configurazione euristica esplicita (non mescolata ai vincoli duri), con tracciatura nel campo `rationale`.

### 9.5 Output certificabili vs non valutabili
- **Certificabile (`temporalEvaluability: 'evaluable'`):** solo `EMOM` e `INTERVAL` con `100%` delle stazioni in `'secondi'` che soddisfano i vincoli aritmetici (rispettivamente `totalDurationSec` ed esatta sequenza `buildIntervalExecutionPlan`). Popola `prescribedDurationSec`. `estimatedDurationSec` resta `null` quando non è una stima di completamento separata (o pari al valore deterministico solo dove previsto esplicitamente dal contratto `intervalEngine.ts`; in `MetconPrescriptionResult` il contratto `M.PS-1` impone `estimatedDurationSec: null` per ogni prescrizione priva di telemetria di esecuzione).
- **Non valutabile / parzialmente valutabile (`'not_evaluable'` | `'partially_evaluable'`):** sempre in `AMRAP`, sempre in `FOR TIME` con qualsiasi stazione non `'secondi'`, sempre in `EMOM`/`INTERVAL` con unità miste o interamente non temporizzate. `prescribedDurationSec: null`, `estimatedDurationSec: null`, `arithmeticVerificationKind: 'unverifiable_non_timed_units'`.

### 9.6 Protezione contro deformazione eccessiva della `DoseBand`, fallback e incoerenza profilo-formato
1. **Protezione anti-deformazione in ricerca discreta (Fase C):**
   - La Fase C cerca **prima** all'interno della banda `[lowRatio, highRatio]` della `DoseBand` attiva (`livello 1`), massimizzando l'aderenza alle ancore `anchorRatio` e penalizzando quadraticamente lo scostamento asimmetrico tra stazioni (es. impedendo soluzioni sperequate come `20s + 60s` al posto di `40s + 40s` a parità di somma).
   - **Solo se** la ricerca dentro `[lowRatio, highRatio]` non produce alcuna soluzione ammissibile (es. per soddisfare `INTERVAL desiredDurationSec` o `EMOM sum <= slot`), la ricerca attiva il **fallback esplicito sull'intero `[range.min, range.max]`** (`livello 2`), emettendo una nota esplicita nel `rationale` e un `MetconPrescriptionCompatibilityIssue` di severità `'info'` o `'warning'` (`band_relaxed_for_exact_timing`) se lo scostamento supera una soglia definita (es. oltre i limiti della banda del profilo).
   - Se neanche il fallback `[min, max]` contiene soluzioni (es. `S-12`, `S-13`, `S-15`), restituisce `status: 'incompatible'` con `prescribedQuantity: null`.
2. **Segnalazione obbligatoria di incoerenza profilo-formato:**
   - Quando `rule.coherenceStatus` è `'incompatible'` (es. `power_sprint` su `amrap`/`for_time`, `S-11`) o `'soft_mismatch'` / `'partial_approximation'`, il motore **non** blocca mai l'override esplicito dell'utente (`explicitUserOverrideAllowed: true`), popola `profileFormatCompatibility = rule.coherenceStatus`, aggiunge il corrispondente `compatibilityIssue` (`severity: 'warning'` o `'info'`) e imposta `status: 'prescribed_with_warnings'` sui casi `'incompatible'` o `'soft_mismatch'` critici, applicando la `DoseBand` di mitigazione già codificata nella matrice `5×4`.

---

## 10. Matrice delle decisioni

### Categoria A — Già confermati da contratti, catalogo o aritmetica
*(Implementabili direttamente in `M.PS-2`/`M.PS-3` senza discrezionalità numerica)*

| Voce / Regola | Base certa verificata | Stato per `M.PS-2` |
|---|---|---|
| Contratti I/O `MetconPrescriptionContext`, `Result`, `validateMetconPrescriptionContext()`, `validateMetconPrescriptionResultInvariants()` | `src/types/metconEngine.ts`, `src/utils/metconPrescriptionSpec.ts` (`M.PS-1`, `M.PS-1-R1`) | **Implementabile direttamente** |
| Matrice dichiarativa `5×4` + `UNSPECIFIED_PROFILE_FORMAT_BASELINE` (`null !== 'challenging'`) | `src/utils/metconPrescriptionSpec.ts` | **Implementabile direttamente** |
| Limite stazioni `1..6` (`METCON_MAX_TOTAL_MOVEMENTS = 6`) e policy globale `2100s` | `metconProfiles.ts`, `metconDurationPolicy.ts` | **Implementabile direttamente** |
| Range reali `[min, max]` delle `101` varianti e parità pari (`>= 2 && % 2 === 0` per `unilateral`/`alternating` in `ripetizioni`) | `defaultVariants.ts`, `metconCatalog.ts` | **Implementabile direttamente** |
| Equazione esatta `INTERVAL` (`restMode`, `resolveEffectiveIncludeFinalRest`, `D(R, w)`) | `intervalEngine.ts`, `metconDomainContracts.ts` | **Implementabile direttamente** |
| Limiti aritmetici `EMOM`: `alternating_station` `q_i <= intervalSec`; `all_movements` `sum(q_i) <= intervalSec` e `q_i <= intervalSec / N` (contratto attuale `metconTiming.ts`) | `metconTiming.ts:846-1038`, test P0 `B3`, `B5` | **Implementabile direttamente** (rispettando `q_i <= intervalSec / N` finché vigente in `metconTiming.ts`) |
| Lower bound aritmetico `FOR TIME` su stazioni `'secondi'`: `R * sum(q_i) <= timeCapSec` | Aritmetica certa (`min_i > 0`, `R >= 1`) | **Implementabile direttamente** |
| `temporalEvaluability` (`evaluable`, `partially_evaluable`, `not_evaluable`) e `estimatedDurationSec: null` senza telemetria | `metconPrescriptionSpec.ts`, `metconTiming.ts` | **Implementabile direttamente** |
| Gerarchia quantizzazione: `[min, max]` e `min === max` > granularità nativa e parità pari > divisibilità `1s` fallback `INTERVAL` > griglia estetica senza perdita estremi (`50m` per `max > 250`, `20m` per `40..200`, `5m` per `max <= 100`, `1 cal`, `5s`) | Verifica esaustiva su tutti i `96` range unitari reali di `INITIAL_EXERCISE_VARIANTS` | **Implementabile direttamente** (dopo conferma dell'inclusione di `1 cal` e `50m/20m/5m` al posto di `100m/25m/2 cal`) |

### Categoria B — Regole euristiche raccomandate
*(Struttura logica raccomandata per `M.PS-2`; non costituiscono leggi fisiologiche)*

| Regola / Meccanismo | Descrizione | Stato per `M.PS-2` |
|---|---|---|
| Pipeline Ibrida **B + C** (`DoseBand` → ricerca discreta in `[lowRatio, highRatio]` → fallback `[min, max]` con nota) | Evita sia l'arbitrarietà continua sia le deformazioni del solo CSP. | **Raccomandata (richiede OK architetturale)** |
| Preferenza automatica `EMOM alternating_station` in generazione non forzata + `prescribed_with_warnings` su `all_movements` non-timed (`N >= 4`) | Rispetta l'onestà `not_evaluable` senza creare false `incompatible` matematiche come `S-06`. | **Raccomandata al posto del blocco duro** (alternativa da confermare in Cat. C) |
| Guardrail tecnico su `userLevel` e restrizioni (`heavy_barbell_cycling`, `advanced`): tetto verso il basso su singole stazioni complesse senza mai incrementare il volume per livello | Rispetta `D1` (`userLevel !== athleticCapacity`). | **Raccomandata (soglia da confermare in Cat. C)** |
| Guardia strutturale non-temporale `FOR TIME`: restringere `structuralRounds` e metà banda su `timeCapSec` brevi (`<= 480s`) con `N >= 4` o ciclici/carry | Previene `5 × 900m` in `6'` senza stimare velocità. | **Raccomandata (soglie `480s` e round da confermare in Cat. C)** |
| Penale anti-asimmetria in Fase C (`INTERVAL`/`EMOM`) + mantenimento separazione logica `unspecified` vs `challenging` | Evita ripartizioni estreme `20s+60s` a parità di somma. | **Raccomandata** |

### Categoria C — Parametri numerici che richiedono approvazione esplicita dell'utente prima di `M.PS-2`

| Parametro numerico | Valori proposti / Alternative | Nota decisionale per `M.PS-2` |
|---|---|---|
| **1. `DoseBand` (`[lowRatio, anchorRatio, highRatio]`)** | Proposta base `M.PS-2-A`: `short_explosive [0.00, 0.15, 0.28]`, `compact_low [0.15, 0.28, 0.40]`, `moderate_sustainable [0.30, 0.42, 0.55]`, `balanced_central [0.42, 0.55, 0.68]`, `moderate_high_density [0.58, 0.72, 0.85]`. *Correzione opzionale su `power_sprint + peak`: posizionamento nella metà inferiore `[0.00..0.15]` (es. anchor `0.08`) per burst brevi effettivi (es. `25-30s` anziché `35s` su `Air Bike`).* | **Richiede approvazione esplicita** |
| **2. Modulazione `AMRAP` su finestra lunga e cardinalità `N`** | **Opzione A1 (raccomandata):** invariato `<= 16'` (preserva `9' vs 15'` P0), spostamento solo intra-banda verso `lowRatio` per `>= 20'` e per `N >= 4` (rimuovendo `+0.03` su `N=2` e `-0.12` cumulativo fuori banda).<br>**Opzione A2:** offset continui `M.PS-2-A` (`>16'` fino `-0.12`; `N`: `+0.03 / 0 / -0.05 / -0.09 / -0.12`). | **Richiede approvazione esplicita (scelta A1 vs A2)**; in assenza di scelta, **A1** evita il rischio di doppio sconto `-0.24` fino al minimo assoluto. |
| **3. Tabella `structuralRounds` `FOR TIME`** | Cap `<= 480s` → `{2, 3}` (`2` con `N >= 4` o `corsa`/`carry`); Cap `540..900s` → `{2, 3, 4}` (modulato da profilo/intensità); Cap `> 900s` → `{3, 4, 5}` (mai proporzionale al cap). Richiede revisione dei test `A4` (`3/4/5` fissi solo per `cap 12'` su `N=3`) per i casi cap `<= 8'`. | **Richiede approvazione esplicita** |
| **4. Politica e soglie `EMOM all_movements` non-timed (`S-06`)** | **Scelta 1 (raccomandata):** nessuna incompatibilità matematica su `rep/cal/m`; redirect automatico a `alternating_station` in default e `prescribed_with_warnings` se `all_movements` forzato dall'utente con `N >= 4` in `<= 60s`.<br>**Scelta 2:** veto esplicito di programmazione (`max 2` in `45s`, `2-3` in `60s`, `3` in `90s`, `4` in `120s`) dichiarato come regola UX non-temporale. | **Richiede approvazione esplicita (Scelta 1 vs Scelta 2)** |
| **5. Margini operativi `EMOM` su `'secondi'`** | `alternating_station`: `power_sprint + peak` → lavoro max `<= 50%` slot (`<= 30s` su `60s`); altri profili → margine preferito `>= 10s` su `60s` (`>= 5s` su `30s`). `all_movements`: preferire piani con `residualRestSec >= 10s` (es. `90s` rispetto a `60s` in `S-14`), ammettendo `0s` solo con warning se è l'unica opzione esatta disponibile. | **Richiede approvazione esplicita** |
| **6. Soglia numerica del guardrail tecnico (`userLevel` / `heavy_barbell_cycling`)** | Tetto `anchorRatio <= 0.45` / `0.35` su stazioni `advanced` o `heavy_barbell_cycling` in `AMRAP >= 20'` o `FOR TIME >= 4 round`. | **Richiede approvazione esplicita** *(in alternativa: restrizione discreta al tratto `[lowRatio, anchorRatio]` senza costante numerica aggiuntiva).* |
| **7. Regola per-stazione in `EMOM all_movements` in `metconTiming.ts`** | Mantenere l'attuale vincolo `q_i <= intervalSec / N` (compatibile con test P0 `B3`) vs autorizzare in una task dedicata future ripartizioni eterogenee `sum(q_i) <= intervalSec`. | **Per `M.PS-2` mantenere `q_i <= intervalSec / N`**; ogni modifica a `metconTiming.ts` va lasciata fuori dalla prima implementazione `M.PS-2`. |

### Categoria D — Informazioni oggi non disponibili e non inferibili
*(Devono restare rigorosamente fuori dalla prima implementazione `M.PS-2`/`M.PS-3`)*

1. **Velocità esecutive reali** (`sec/rep`, `m/s` su corsa/ergometri, `cal/s`) per movimento e per utente.
2. **Tempi di transizione reali** tra postazioni in palestra (`FOR TIME`, `AMRAP`, `EMOM all_movements`).
3. **Capacità atletica/aerobica/lattacida individuale** (`athleticCapacity` resta `'missing'` con baseline neutra conservativa; nessuna inferenza da `userLevel`, peso corporeo o carichi di forza).
4. **Carichi numerici METCON (`weightKg`, `%1RM`)**: fuori fino a `M.PS-4` (`loadGuidance` qualitativa) o input utente.
5. **Rapporti fisiologici `W:R` universali o soglie energetiche certificate**.
6. **Stime di durata di completamento (`estimatedDurationSec`)** per unità non in `'secondi'` o protocolli senza orologio deterministico (`AMRAP`, `FOR TIME`).

---

## 11. Rischi residui

1. **Collisioni su range molto stretti e discreti:** su `camminata_affondi` `metri [15, 30]` (`4` soli punti `5m`), `front_squat [5, 12]` o `renegade_row [8, 20]` (`7` punti pari), bande contigue continueranno legittimamente a produrre la medesima quantità quantizzata. È un limite fisico della granularità del catalogo, non un difetto del motore.
2. **Sovrascrittura dei test legacy (`metconCandidateAdapter.test.ts` e `metconProtocolTimingP0.test.ts`):** l'aggiornamento controllato di `A1/A4` in `M.PS-2` (es. cap brevi `FOR TIME` o modulazione per profilo in `AMRAP`/`FOR TIME`) dovrà essere chirurgico per non indebolire nessuna asserzione di veridicità temporale P0 (`B1..B5`, `C1..C5`).
3. **Interazione con `evaluateEmomTemporalFeasibility()` (`metconTiming.ts:846-849`):** se `metconPrescriptionEngine.ts` in `all_movements` assegnasse durate eterogenee (es. `35s + 20s` in `60s`), `validateGeneratedMetcon()` solleverebbe un errore finché vige `q_i <= intervalSec / N`. Il vincolo va quindi rispettato direttamente nel solver `EMOM`.
4. **Scarsità di movimenti `'secondi'` nel pool funzionale (`15/73`):** in `EMOM`/`INTERVAL timed_only`, molti pool utente con attrezzatura limitata continueranno a produrre `insufficient_candidates`. È preferibile una diagnostica chiara piuttosto che rilassare silenziosamente le unità.
5. **Allineamento `loadMode` / `heavy_barbell_cycling` in `INITIAL_EXERCISE_VARIANTS`:** varianti come `thruster_bilanciere` hanno `technicalComplexity: 'intermediate'` ed `eligibilityRestrictions: undefined`, quindi un guardrail basato solo su `advanced` o `eligibilityRestrictions` non le intercetterebbe automaticamente salvo controllo esplicito su `loadMode !== 'none'` + attrezzatura `'bilanciere'` o valutazione separata in `M.PS-4`.

---

## 12. File esaminati

1. `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-algorithm-design-and-calibration-audit.md` (documento completo sotto revisione)
2. `src/types/metconEngine.ts` (contratti `M.PS-1`)
3. `src/utils/metconPrescriptionSpec.ts` (matrice `5×4`, `UNSPECIFIED_PROFILE_FORMAT_BASELINE`, validatori `M.PS-1` / `M.PS-1-R1`)
4. `src/utils/metconDomainContracts.ts` (`resolveEffectiveIncludeFinalRest` e politiche protocollo)
5. `src/utils/metconCatalog.ts` (`requiresEvenRepCount`, `getEvenIntegersInRange`, `isPrescriptionParityValid`, `snapToNearestEvenInBounds`)
6. `src/utils/metconTiming.ts` (`resolveExactEmomPlansForDuration`, `evaluateEmomTemporalFeasibility`)
7. `src/utils/intervalEngine.ts` (`buildIntervalExecutionPlan`, equazioni di durata e stati)
8. `src/tests/metconProtocolTimingP0.test.ts` (suite P0 `A1..A4`, `B1..B5`, `C1..C5`, `D1`)
9. `src/tests/metconCandidateAdapter.test.ts` (suite `scalePrescriptionForDuration`, determinismo, `interval`)
10. `src/data/defaultVariants.ts` (ispezione read-only via `npx tsx -e` su tutte le `101` varianti e `96` prescrizioni di `INITIAL_EXERCISE_VARIANTS`)
11. *(Riferimenti già verificati nella baseline di sessione senza modifiche)*: `src/utils/metconProfiles.ts`, `src/utils/metconCandidateAdapter.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconIntervalComposer.ts`, `src/utils/metconDurationPolicy.ts`.

---

## 13. Conferma esplicita di assenza di modifiche al codice

Si conferma formalmente che nella fase **`M.PS-2-A-R1`**:
- **nessun** file di codice sorgente (`.ts`, `.tsx`), test, tipo, catalogo (`defaultVariants.ts`), validatore (`metconPrescriptionSpec.ts`, `metconTiming.ts`, `intervalEngine.ts`), generatore (`metconGenerator.ts`), matrice `5×4`, versione generatore (`2.3.0`) o configurazione è stato modificato;
- **nessuna** implementazione del futuro `metconPrescriptionEngine.ts` è stata scritta;
- è stato prodotto **esclusivamente** il presente documento di revisione: `docs/audit/METCON-PRESCRIPTION-SCALING-2-A-R1-algorithm-design-review-report.md`.

---

**STOP OBBLIGATORIO — Fase `M.PS-2-A-R1` completata in modalità STRICT READ-ONLY. In attesa di revisione e approvazione esplicita della Matrice delle decisioni (Sezione 10, in particolare Categoria C) prima di avviare `M.PS-2`.**

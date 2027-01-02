# IRONTRACK — METCON-PRESCRIPTION-SCALING — M.PS-1
## Prescription Domain Contracts & Profile × Format Specification — Report Finale

**Fase:** `METCON-PRESCRIPTION-SCALING — M.PS-1`  
**Dipendenza:** `METCON-PRESCRIPTION-SCALING-0 — COMPLETED`  
**Stato:** Contratti di dominio puri, specifica dichiarativa `5 profili × 4 formati`, helper puri e suite unit test completati; **nessuna modifica agli algoritmi di generazione, scoring, filtri, catalogo, persistenza o UI**.  
**Workspace:** `/app/applet`  

---

## 1. File modificati/creati e motivazione

Nel rigoroso rispetto del perimetro autorizzato per `M.PS-1`:

| File | Azione | Motivazione |
|---|---|---|
| `src/types/metconEngine.ts` | Modificato (solo aggiunte additive, righe 688–1021) | Definizione dei contratti canonici puri per il futuro `metconPrescriptionEngine.ts`: separazione delle dimensioni (`MetconPrescriptionDimensionContract`, `MetconEffectiveIntensityState`, `MetconMissingAthleticCapacityDeclaration`), input context (`MetconPrescriptionContext`, `MetconPrescriptionTimeWindow`, `MetconPrescriptionMovementDescriptor`, `MetconPrescriptionResolvedConstraints`), risultato puro (`MetconPrescriptionResult`, `MetconPrescriptionStationTarget`, `MetconPrescriptionSharedStationBudget`, `MetconPrescriptionCompatibilityIssue`, `MetconPrescriptionTemporalEvaluability`) e specifica dichiarativa (`MetconProfileFormatPrescriptionRule`, `MetconFormatDomainPolicySpec`, enumerazioni semantiche pure). Nessuna alterazione ai tipi esistenti. |
| `src/utils/metconProfiles.ts` | Modificato (solo aggiunte additive, righe 1–19 e 896–965) | Esposizione di `MISSING_ATHLETIC_CAPACITY_DECLARATION`, `METCON_PRESCRIPTION_DIMENSION_CONTRACT` e `resolveEffectiveIntensityState()`, garantendo che `intensity: null` risolva a `neutral_unspecified_baseline` e resti esplicitamente distinto da `'challenging'`. `CONDITIONING_PROFILE_REGISTRY`, `normalizeMetconIntensity()`, `resolveConditioningProfileSelection()` e `normalizeMetconGenerationRequest()` restano invariati. |
| `src/utils/metconPrescriptionSpec.ts` | Creato (nuovo modulo puro, 1175 righe) | Contiene `METCON_PRESCRIPTION_FORMATS`, `METCON_FORMAT_DOMAIN_POLICIES` (D5), la matrice completa congelata `METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX` (`5 profili × 4 formati = 20` celle, allineata via `evaluateWorkRestCharacterFormatCoherence()` di `metconTiming.ts`), `UNSPECIFIED_PROFILE_FORMAT_BASELINE` (`profileId === null`), i selettori puri (`getFormatDomainPolicy`, `getProfileFormatPrescriptionRule`), il costruttore `buildMetconPrescriptionContext()`, e i validatori di invarianti `validateMetconPrescriptionContext()` e `validateMetconPrescriptionResultInvariants()`. Zero coefficienti numerici, zero percentuali, zero rapporti W:R inventati. |
| `src/tests/metconPrescriptionContracts.test.ts` | Creato (nuova suite unit test, 8 blocchi di test) | Verifica esaustiva dei 5 profili, della matrice `5 × 4` e baseline nulla, della separazione `userLevel` / `profileId` / `intensity` / `athleticCapacity` assente, di `intensity: null`, delle 4 unità (`ripetizioni`, `secondi`, `calorie`, `metri`) e parità laterale, della valutabilità temporale, del divieto di coercizioni a `0` o stime inventate e della non regressione sui contratti legacy (`MetconMovementItem` privo di `loadGuidance`) e su `generateRandomMetcon` (`v2.3.0`). |
| `docs/audit/METCON-PRESCRIPTION-SCALING-1-domain-contracts-report.md` | Creato | Presente report di chiusura della fase `M.PS-1`. |

### File esplicitamente NON modificati (come da perimetro M.PS-1)
- `src/utils/metconGenerator.ts` (versione regole invariata: `2.3.0`)
- `src/utils/metconCandidateAdapter.ts`
- `src/utils/metconIntervalComposer.ts`
- `src/utils/metconCompositionScorer.ts`
- `src/utils/metconCompositionSelector.ts`
- `src/utils/metconHardFilter.ts`
- `src/utils/intervalEngine.ts`
- `src/data/defaultVariants.ts`
- `src/types/workout.ts` (nessun campo `loadGuidance` aggiunto a `MetconMovementItem` — riservato a `M.PS-4`)
- Tutti i moduli di persistenza, backup, snapshot, UI React.

---

## 2. Nuovi contratti e responsabilità

### 2.1 Separazione delle dimensioni (D1)
- **`MetconPrescriptionDimensionContract` / `METCON_PRESCRIPTION_DIMENSION_CONTRACT`**: fissa formalmente i ruoli ortogonali:
  - `userLevel`: `'technical_complexity_gate_and_execution_guardrail'` (non determina fitness/capacità aerobica né volume base).
  - `profileId`: `'conditioning_stimulus_intent'`.
  - `intensity`: `'operational_effort_modulation'`.
  - `athleticCapacity`: `MISSING_ATHLETIC_CAPACITY_DECLARATION` (`status: 'missing'`, `inferredFromUserLevel: false`, `inferredFromBodyweightOrStrengthLogs: false`, `fallbackBaseline: 'conservative_neutral'`).
- **`MetconEffectiveIntensityState` / `resolveEffectiveIntensityState()`**:
  - Se `intensity` è specificata (`'controlled' | 'challenging' | 'peak'`): `status: 'specified'`, `baselineKind: 'explicit'`, `source: 'explicit_canonical' | 'legacy_mapped'`.
  - Se `intensity` è `null` o `undefined`: `status: 'unspecified'`, `level: null`, `source: 'unspecified'`, `operationalBaseline: 'neutral_unspecified_baseline'`, `baselineKind: 'neutral_unspecified_baseline'`. Non viene mai promossa silenziosamente a `'challenging'`.
- **Assenza di `conditioningCapacity`**: nessun campo `conditioningCapacity` è stato introdotto in `NormalizedMetconGenerationRequest` o `MetconPrescriptionContext` in questa fase.

### 2.2 Contratto di input (`MetconPrescriptionContext`)
- Composto dal costruttore puro `buildMetconPrescriptionContext()` e validato da `validateMetconPrescriptionContext()`:
  - `format`: `MetconPrescriptionFormat` (`'amrap' | 'for_time' | 'emom' | 'interval'`).
  - `profileId`, `profileSource`, `profileRuleSet`: preservano `null` in modalità contestuale (`executed` / `planned`) senza inferenza forzata.
  - `effectiveIntensity`: stato separato (`specified` vs `unspecified`).
  - `userLevel`, `userLevelSource` e `athleticCapacity` (`status: 'missing'`).
  - `stationsCount` (`1..6`, allineato a `METCON_MAX_TOTAL_MOVEMENTS`) e `movements: readonly MetconPrescriptionMovementDescriptor[]` (riusano i metadati di `workout.ts` e le 4 unità `MetconPrescriptionUnit` senza importare `weightKg` / `variantWeights` da palestra).
  - `timeWindow`: unione discriminata per formato (`amrap.windowDurationSec`, `for_time.timeCapSec`, `emom.{emomMode, emomIntervalSec, totalDurationSec}`, `interval.{desiredDurationSec, timeCapSec}`), con validazione rigorosa contro coercizione a `0` (`> 0` oppure `null` ove opzionale).
  - `intervalOptions` e `resolvedConstraints`.

### 2.3 Contratto di output (`MetconPrescriptionResult`)
- Verificato negli invarianti tramite `validateMetconPrescriptionResultInvariants()`:
  - `status`: `'prescribed' | 'prescribed_with_warnings' | 'incompatible'`.
  - `stations: readonly MetconPrescriptionStationTarget[]`: distingue `chosenUnit`, `prescribedQuantity: number | null` (mai `0` in caso di incompatibilità), `evenParityRequired`, `appliedTechnicalGuardrail`, `stationShareScope`, `allocatedWindowSec: number | null` (ammesso solo per `'secondi'`).
  - `structuralRounds: number | null` + `roundsSemantics`: in `amrap` deve restare `null` / `'not_applicable'`.
  - `sharedStationBudget`: distingue esplicitamente `independent_per_station`, `shared_cumulative_slot` (`EMOM all_movements`), `cycle_per_round` (`For Time`), `structured_interval_sequence` (`INTERVAL`), e traccia `arithmeticVerificationKind` (`exact_seconds_sum` vs `unverifiable_non_timed_units` vs `not_applicable`).
  - `temporalEvaluability: MetconPrescriptionTemporalEvaluability` (`'evaluable' | 'partially_evaluable' | 'not_evaluable' | 'not_applicable'`): impedisce di dichiarare `'evaluable'` in presenza di stazioni `ripetizioni` / `calorie` / `metri`, impone `'partially_evaluable'` in `interval` misto, e vieta di valorizzare `prescribedDurationSec` o `estimatedDurationSec` quando `temporalEvaluability !== 'evaluable'`.
  - `profileFormatCompatibility` e `compatibilityIssues`: rappresentano incompatibilità senza falsi numerici né blocco arbitrario della scelta esplicita utente.

---

## 3. Matrice completa `5 profili × 4 formati` (D4)

Ogni cella della `METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX` è puramente semantica (zero coefficienti numerici, zero percentuali, zero W:R), deriva `coherenceStatus` tramite `evaluateWorkRestCharacterFormatCoherence()` in `metconTiming.ts` e garantisce `explicitUserOverrideAllowed: true`.

| Profilo (`workRestCharacter`) | `AMRAP` | `FOR TIME` | `EMOM` | `INTERVAL` |
|---|---|---|---|---|
| **`aerobic_endurance`** (`continuous_sustainable`) | **Coerenza:** `aligned`<br>**Dose:** `moderate_sustainable` (`controlled: compact_low`, `challenging: moderate_sustainable`, `peak: balanced_central`, `unspecified: moderate_sustainable`)<br>**Stile:** `continuous_steady`<br>**Focus:** favorire unità cicliche, evitare crescita lineare sulle finestre lunghe | **Coerenza:** `soft_mismatch`<br>**Dose:** `moderate_sustainable` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: moderate_sustainable`)<br>**Stile:** `continuous_steady`<br>**Focus:** calibrare `structuralRounds` e dose rispetto a `timeCapSec` (solo cap) | **Coerenza:** `aligned`<br>**Dose:** `moderate_sustainable` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: moderate_sustainable`)<br>**EMOM pref.:** `alternating_station_preferred`<br>**Focus:** margine residuo costante, budget cumulativo in `all_movements` | **Coerenza:** `partial_approximation`<br>**Dose:** `moderate_sustainable` (`moderate_sustainable / balanced_central / moderate_high_density`, `unspecified: moderate_sustainable`)<br>**Focus:** durate stazione medio-lunghe su griglia pulita rispettando `desiredDurationSec` |
| **`metabolic_threshold`** (`high_density_minimal_rest`) | **Coerenza:** `aligned`<br>**Dose:** `balanced_central` (`moderate_sustainable / balanced_central / moderate_high_density`, `unspecified: balanced_central`)<br>**Stile:** `sustained_threshold`<br>**Focus:** high turnover su couplet/triplet contenendo stalli tecnici | **Coerenza:** `aligned`<br>**Dose:** `balanced_central` (`moderate_sustainable / balanced_central / moderate_high_density`, `unspecified: balanced_central`)<br>**Stile:** `sustained_threshold`<br>**Focus:** bilanciare round e densità al crescere/ridursi del cap | **Coerenza:** `soft_mismatch`<br>**Dose:** `balanced_central` (`moderate_sustainable / balanced_central / moderate_high_density`, `unspecified: balanced_central`)<br>**EMOM pref.:** `all_movements_with_cumulative_cap`<br>**Focus:** tetto cumulativo stretto in `all_movements` | **Coerenza:** `partial_approximation`<br>**Dose:** `balanced_central` (`moderate_sustainable / balanced_central / moderate_high_density`, `unspecified: balanced_central`)<br>**Focus:** fasce centrali di soglia su griglia, nessun rest non richiesto |
| **`strength_endurance`** (`volume_controlled_transitions`) | **Coerenza:** `soft_mismatch`<br>**Dose:** `compact_low` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: compact_low`)<br>**Stile:** `controlled_muscular_sets`<br>**Focus:** set ripetibili compatti, guardrail su gesti complessi | **Coerenza:** `soft_mismatch`<br>**Dose:** `moderate_sustainable` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: moderate_sustainable`)<br>**Stile:** `controlled_muscular_sets`<br>**Focus:** poche stazioni, evitare stalli su carichi resistivi | **Coerenza:** `aligned`<br>**Dose:** `moderate_sustainable` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: moderate_sustainable`)<br>**EMOM pref.:** `alternating_station_preferred`<br>**Focus:** formato d'elezione con transizioni ordinate e margine | **Coerenza:** `partial_approximation`<br>**Dose:** `moderate_sustainable` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: moderate_sustainable`)<br>**Focus:** supporto a stazioni `prescription` con recupero esplicito |
| **`power_sprint`** (`short_burst_high_rest`) | **Coerenza:** `incompatible` (`explicitUserOverrideAllowed: true`)<br>**Dose:** `short_explosive` (`compact_low / short_explosive / short_explosive`, `unspecified: short_explosive`)<br>**Focus:** se forzato dall'utente, raffiche brevi senza mai rivendicare stimolo alattacido | **Coerenza:** `incompatible` (`explicitUserOverrideAllowed: true`)<br>**Dose:** `short_explosive` (`compact_low / short_explosive / short_explosive`, `unspecified: short_explosive`)<br>**Focus:** round e dosi molto compatti entro cap, guardrail forte su balistici/olimpici | **Coerenza:** `partial_approximation`<br>**Dose:** `short_explosive` (`compact_low / short_explosive / short_explosive`, `unspecified: short_explosive`)<br>**EMOM pref.:** `alternating_station_preferred`<br>**Focus:** `peak` = finestra breve esplosiva (`short_explosive`) con ampio margine residuo nello slot | **Coerenza:** `partial_approximation`<br>**Dose:** `short_explosive` (`compact_low / short_explosive / short_explosive`, `unspecified: short_explosive`)<br>**Focus:** `peak` seleziona la fascia breve/esplosiva in `[min, max]`, non il massimo temporale |
| **`low_impact_aerobic`** (`controlled_low_impact_steady`) | **Coerenza:** `aligned`<br>**Dose:** `moderate_sustainable` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: moderate_sustainable`)<br>**Stile:** `low_impact_continuous`<br>**Focus:** ritmo uniforme senza accumulo lombare/articolare | **Coerenza:** `soft_mismatch`<br>**Dose:** `compact_low` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: compact_low`)<br>**Stile:** `low_impact_continuous`<br>**Focus:** round contenuti e dosi moderate sotto pressione cronometrica | **Coerenza:** `aligned`<br>**Dose:** `moderate_sustainable` (`compact_low / moderate_sustainable / balanced_central`, `unspecified: moderate_sustainable`)<br>**EMOM pref.:** `alternating_station_preferred`<br>**Focus:** slot confortevoli con ampio margine e transizioni ordinate | **Coerenza:** `partial_approximation`<br>**Dose:** `moderate_sustainable` (`moderate_sustainable / balanced_central / balanced_central`, `unspecified: moderate_sustainable`)<br>**Focus:** lavoro ciclico regolare su griglia senza picchi esplosivi |

### Baseline contestuale senza profilo (`UNSPECIFIED_PROFILE_FORMAT_BASELINE`, `profileId === null`)
Copre tutti e 4 i formati con `coherenceStatus: null`, `isCoherentCombination: true`, `explicitUserOverrideAllowed: true` e modulazione affidata esclusivamente a `effectiveIntensity`, `stationsCount`, `timeWindow`, vincoli tecnici e politica di formato (D5).

---

## 4. Decisioni formalizzate in `M.PS-1`

1. **D1 (Ortogonalità delle dimensioni):** separazione contrattuale esplicita di `userLevel` (gate tecnico), `profileId` (intento condizionante), `intensity` (modulazione dello sforzo, con `null` mappato a `neutral_unspecified_baseline` distinta da `'challenging'`) e `athleticCapacity` (`status: 'missing'`, mai dedotta da `userLevel`, peso corporeo o carichi di forza).
2. **D2 (Contesto puro):** `MetconPrescriptionContext` raccoglie solo dati normalizzati e descrittori di movimento compatibili con il catalogo esistente, senza alcun riferimento a `variantWeights`, `weightKg` o `suggestedStepKg`.
3. **D3 (Risultato puro ed esplicita non-valutabilità):** `MetconPrescriptionResult` separa quantità prescritta, round strutturali, `sharedStationBudget`, `temporalEvaluability`, `prescribedDurationSec` e `estimatedDurationSec`, impedendo ogni coercizione a `0` di dati mancanti/incompatibili o conversioni artificiali `rep/cal/m -> secondi`.
4. **D4 (Matrice `5 × 4` dichiarativa senza numeri arbitrari):** tutte le 20 combinazioni + i 4 fallback `profileId === null` sono tipizzate semanticamente e agganciate alla sorgente unica di coerenza (`evaluateWorkRestCharacterFormatCoherence` in `metconTiming.ts`), con `explicitUserOverrideAllowed: true` su ogni combinazione.
5. **D5 (Politiche per formato in `METCON_FORMAT_DOMAIN_POLICIES`):** formalizzate responsabilità e divieti per `AMRAP` (nessun `structuralRounds` obbligatorio, nessuna crescita lineare per giro), `FOR TIME` (`timeCapSec` solo cap superiore, calibrazione congiunta round + dose), `EMOM` (budget cumulativo per `all_movements` distinto da `alternating_station`) e `INTERVAL` (separazione `duration` vs `prescription` e `partially_evaluable`).
6. **Perimetro conservativo di `M.PS-1`:** né `conditioningCapacity` né `MetconMovementItem.loadGuidance` sono stati aggiunti in questa fase; restano riservati alle fasi approvate successive (`M.PS-4` per `loadGuidance`).

---

## 5. Decisioni ancora aperte (prima di `M.PS-2` / `M.PS-3` / `M.PS-4`)

Le seguenti decisioni di prodotto e taratura restano aperte dall'audit `M.PS-0` e dovranno essere approvate prima dell'implementazione numerica in `M.PS-2+`:

1. **Capacità atletica (`conditioningCapacity`) vs sola baseline neutra:** decidere se mantenere la sola baseline conservativa neutra in `M.PS-2` o introdurre in futuro un input opzionale esplicito di capacità condizionante.
2. **Coefficienti/fasce parametriche numeriche in `M.PS-2`:** approvare i range operativi concreti corrispondenti ai band semantici (`compact_low`, `moderate_sustainable`, `balanced_central`, `moderate_high_density`, `short_explosive`) e i margini EMOM minimi.
3. **Policy `EMOM all_movements` oltre 2–3 movimenti non temporizzati:** scegliere tra (A) blocco/limite stazioni non-timed in `all_movements` su finestre da `45s/60s` o (B) fallback diagnostico controllato verso `alternating_station`.
4. **Svincolo controllato dei test storici in `M.PS-2`:** approvare l'aggiornamento mirato delle asserzioni preesistenti che fissano il vecchio comportamento (`scalePrescriptionForDuration` in `metconCandidateAdapter.test.ts` e `3/4/5` round rigidi in `metconProtocolTimingP0.test.ts` per cap brevi), mantenendo intatti tutti gli invarianti P0 di veridicità temporale.
5. **Strategia `INTERVAL` su `desiredDurationSec` (`M.PS-3`):** confermare la priorità della ricerca su griglia discreta (`5s/10s`) e dell'eventuale tolleranza/rounds rispetto ai vincoli `[min, max]` delle stazioni.
6. **Modello qualitativo di `loadGuidance` (`M.PS-4`) ed esposizione UI di `INTERVAL`:** approvare la tassonomia qualitativa `loadGuidance` su `MetconMovementItem` (mantenendo `weightKg: undefined`) e l'eventuale esposizione UI successiva di `INTERVAL` in `MetconGeneratePanel`.

---

## 6. Test eseguiti e risultati effettivi

Tutti i comandi seguenti sono stati eseguiti realmente dopo l'ultima modifica al codice sorgente e ai test:

| Verifica | Comando eseguito | Esito | Dettagli |
|---|---|---|---|
| **TypeScript check** | `npx tsc --noEmit` | **PASS (exit 0)** | 0 errori di compilazione su tutto il repository. |
| **Test mirati M.PS-1 + Profili** | `npx vitest run src/tests/metconPrescriptionContracts.test.ts src/tests/metconProfiles.test.ts` | **PASS (exit 0)** | **2/2 file verdi**, **32/32 test passati** (`8` nuovi test contrattuali M.PS-1 + `24` test preesistenti `metconProfiles.test.ts`). |
| **Suite completa `.test.ts` (motore/dominio)** | `npx vitest run src/tests/*.test.ts` | **PASS (exit 0)** | **40/40 file verdi**, **789/789 test passati** (durata `93.92s`). |
| **Suite `.test.tsx` (batch `[a-l]*.test.tsx`)** | `npx vitest run src/tests/[a-l]*.test.tsx` | **PASS (exit 0)** | **22/22 file verdi**, **255/255 test passati** (durata `81.98s`). |
| **Suite `.test.tsx` (batch `m*.test.tsx`)** | `npx vitest run src/tests/m*.test.tsx` | **PASS (exit 0)** | **26/26 file verdi**, **367/367 test passati** (durata `109.24s`). |
| **Suite `.test.tsx` (batch `[n-z]*.test.tsx`)** | `npx vitest run src/tests/[n-z]*.test.tsx` | **PASS (exit 0)** | **13/13 file verdi**, **137/137 test passati** (durata `76.44s`). |
| **Totale suite Vitest coperta** | Somma dei 4 batch esaustivi su `src/tests/` | **101/101 file verdi** | **1548/1548 test passati**, 0 fallimenti (`src/tests/setup.ts` è il solo file non-test nella directory). |
| **Build di produzione + PWA** | `npm run build` | **PASS (exit 0)** | `vite build` completata in `2.24s` (1965 moduli trasformati); PWA Workbox `dist/sw.js` generato (`20 entries`, `3150.49 KiB`). |

*(Nota: un'esecuzione unica monolitica di `npx vitest run` su tutti i 101 file aveva superato il timeout HTTP del runner remoto dopo la maggior parte dei test UI; la suddivisione deterministica in 4 batch disgiunti ha eseguito e verificato al 100% tutti i 101 file di test senza alcuna esclusione o skip).*

---

## 7. Regressioni o incompatibilità individuate

- **Nessuna regressione rilevata** su contratti legacy, `CONDITIONING_PROFILE_REGISTRY`, `metconProfiles.test.ts`, generator deterministico (`METCON_GENERATOR_RULES_VERSION = '2.3.0'`), `intervalEngine`, persistenza o UI.
- **Note tecniche verificate durante l'allineamento:**
  1. `normalizeMetconGenerationRequest` accetta i valori canonici di modalità `'standalone' | 'executed' | 'planned'` (`MetconContextMode`); non esistono modalità prefissate `'contextual_*'`.
  2. In `MetconPrescriptionMovementDescriptor`, il pattern canonico è `'core_stability' | 'core_dynamic'` (derivato da `MovementPattern` in `src/types/workout.ts`), non `'core'`.
  3. Durante il test deterministico di regressione su `generateRandomMetcon`, due chiamate consecutive con lo stesso `seed` producono output identici su tutte le proprietà di dominio; l'unica differenza attesa resta `id` (contatore progressivo `metcon_gen_<n>_...`) e la richiesta con `preferredType: 'interval'` senza stazioni temporizzate non può usare `desiredDurationSec` come obiettivo (come già imposto da `MCP-3-F` / `durationEvaluability="not_evaluable"`).

---

## 8. Commit SHA

- **Non disponibile (`NO_GIT`)**: la directory `.git` non è presente nel workspace `/app/applet` (verificato con `test -d .git`), pertanto non esiste alcun commit SHA locale interrogabile. Il caricamento su GitHub resta a cura manuale dell'utente al termine della fase.

---

## 9. Limiti della verifica

1. **Perimetro intenzionalmente dichiarativo (`M.PS-1`):** questa fase non implementa ancora `src/utils/metconPrescriptionEngine.ts` né collega il motore di scaling alla pipeline `metconGenerator.ts` / `metconIntervalComposer.ts`; pertanto i test di comportamento quantitativo (`T-01..T-13` dell'audit M.PS-0) potranno essere eseguiti solo a partire dalle fasi `M.PS-2`, `M.PS-3` e `M.PS-4`.
2. **Assenza di runtime browser E2E interattivo:** la verifica copre `tsc --noEmit`, tutta la suite unit/integration Vitest (101 file, jsdom/Node) e la build Vite + PWA; non è stata eseguita un'ispezione manuale in browser live perché nessuna UI è stata modificata in questa fase.
3. **Dipendenza dall'approvazione delle decisioni aperte:** il passaggio a `M.PS-2` richiede la revisione e l'approvazione esplicita da parte dell'utente delle scelte riportate nella Sezione 5.

---

**STOP — Fase `M.PS-1` completata. Nessuna modifica applicata al motore di generazione (`M.PS-2+`), in attesa di revisione e approvazione utente.**

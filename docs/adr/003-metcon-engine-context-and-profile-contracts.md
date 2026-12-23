# ADR 003 — Contratti del motore METCON, Conditioning Profiles, ContextBridge e ConstraintBuilder (M.3.2.9.2)

- **Identificativo:** ADR 003
- **Titolo:** Contratti canonici del motore METCON, 5 profili di condizionamento, `ContextBridge` e `ConstraintBuilder`
- **Data:** 2026-12-20 (riallineamento `M.4.3.2` e specifica `M.4.3.3.2`: 2026-12-22)
- **Stato:** `accepted` (contratti P0 di `§7` implementati in `M.4.3.3.3` e rifiniti in `M.4.3.3.3-R2`; restano future le estensioni `workSec`/`restSec` dedicato, Duration Engine completo e rendering UI diagnostico)
- **Fase di adozione:** `M.3.2.9.2` (allineamento: `M.4.3.2`; specifica *Protocol & Timing Contracts*: `M.4.3.3.2`; implementazione P0 e correzioni post-audit: `M.4.3.3.3` / `M.4.3.3.3-R2`)
- **Baseline applicativa storica (`M.3.2.9.2`):** `METCON_GENERATOR_RULES_VERSION = '1.0.2'` (all'epoca della stesura originaria, prima dell'integrazione nel generatore)
- **Baseline applicativa precedente (`M.4.1`–`M.4.3.3.2` / `M.4.3.3.3`):** `'2.0.0'` (fino a `M.4.3.3.2`), poi `'2.1.0'` (`M.4.3.3.3`).
- **Baseline applicativa corrente (`M.4.3.3.3-R2`):** `METCON_GENERATOR_RULES_VERSION = '2.2.0'` (`src/utils/metconGenerator.ts:97`), con disaccoppiamento dell'intensità dalle prescrizioni `for_time`, valutazione temporale EMOM e diagnostica `protocolCoherence` / `temporalFeasibility` in memoria.
- **Ambito originario (`M.3.2.9.2`):**
  - `src/types/metconEngine.ts`
  - `src/utils/metconProfiles.ts`
  - `src/utils/metconContextBridge.ts`
  - `src/utils/metconConstraintBuilder.ts`
  - `src/tests/metconProfiles.test.ts`
  - `src/tests/metconContextBridge.test.ts`
  - `src/tests/metconConstraintBuilder.test.ts`

---

## 1. Contesto e obiettivo

In seguito ad `ADR 002` (decisioni `D-01` .. `D-06` e `DA-01` .. `DA-05`) e al consolidamento dell'hard filter `restriction-aware` della fase `M.3.2.9.1`, la fase `M.3.2.9.2` ha introdotto i moduli di dominio puri e deterministici che costituiscono l'ingresso canonico della pipeline del motore di composizione METCON. Nelle fasi successive (`M.3.2.9.3.x`, `M.4.1`, `M.4.2`) tali moduli sono stati collegati a `metconGenerator.ts`, `metconCompositionScorer.ts`, `metconCompositionSelector.ts`, `metconSpaceGenerator.ts` e ai modali UI. Questo documento è stato riallineato in `M.4.3.2` per distinguere fedelmente proprietà implementate/operative, proprietà dichiarative, limiti correnti e direzioni future.

---

## 2. Contratti canonici (`src/types/metconEngine.ts`)

I tipi canonici riutilizzano direttamente le unioni esistenti in `src/types/workout.ts` e `src/types/metconContext.ts` senza duplicarle:

- **`ConditioningProfileId`:** insieme chiuso di esattamente 5 profili (`aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, `low_impact_aerobic`).
- **`MetconIntensityLevel`:** valori canonici `controlled | challenging | peak`.
- **`LegacyMetconIntensityInput`:** valori legacy `moderate | high | beast`, mappati esplicitamente via adapter senza alterare la semantica storica né introdurre nuovi valori legacy in UI.
- **`MetconGenerationRequest` / `NormalizedMetconGenerationRequest`:** separazione esplicita tra richiesta grezza e richiesta normalizzata, validata e profondamente immutabile.
- **`MetconEngineContext`:** rappresentazione canonica del contesto tradotto da `MetconContextAnalysis`.
- **`MetconConstraintSet`:** separazione netta tra `hardConstraints`, `softPreferences` e `unresolvedConstraints`.

---

## 3. Conditioning Profiles e normalizzazione (`src/utils/metconProfiles.ts`)

1. **Registry immutabile a 5 ID canonici (Amendment `D-05` `M.4.3.2`):** ogni profilo e ogni struttura annidata (`stressPreferences`, `preferredFormats`, `preferredPatterns`, `secondaryPatterns`, `notes`) sono congelati ricorsivamente (`deepFreeze`). I **quattro profili principali di stimolo** sono `aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`. Il quinto ID `low_impact_aerobic` è **mantenuto temporaneamente per compatibilità**; la direzione futura è estrarre il basso impatto come modificatore trasversale. Nessun nuovo ID (`general_conditioning`, `aerobic_power`, `alactic_power`, `mixed_modal`, `work_capacity`) è ammesso nella fase corrente.
2. **Solo preferenze dichiarative:** nessun peso numerico di scoring nel registry, nessuna soglia fisiologica, nessuna esclusione hard derivata dal profilo da solo, nessun override del formato esplicito, nessuna inferenza del livello tecnico o dell'intensità.
3. **Supporto dichiarativo vs runtime ai formati:** `rounds_cap` e `tabata` sono ammessi in `preferredFormats` e nella normalizzazione, ma **non sono generati da `metconGenerator.ts`**, il quale supporta esclusivamente `SUPPORTED_GENERATOR_FORMATS = ['amrap', 'for_time', 'emom']` (`src/utils/metconGenerator.ts:188-192`). I formati preferiti non supportati vengono esclusi dalla selezione e riportati in `filteredUnsupportedProfileFormats`. *(Nota: `src/utils/metconTiming.ts` dispone già di helper di timer runtime per `tabata` 20"/10" e `rounds_cap`, ma ciò non equivale a generazione automatica nel motore).*
4. **Limiti attuali su durata, `power_sprint` e Tabata:**
   - Dalla versione `'2.1.0'`, per i formati non-EMOM `scalePrescriptionForDuration()` (`src/utils/metconCandidateAdapter.ts`) è disaccoppiata da `durationMin` (usa baseline neutra `0.5`); dalla `'2.2.0'`, `for_time` è disaccoppiato anche da `intensity`.
   - `power_sprint` dichiara `workRestCharacter: 'short_burst_high_rest'` e `preferredFormats: ['tabata', 'emom', 'for_time']`. **Oggi il motore non garantisce recuperi alattacidi adeguati** né un modello esplicito work/rest; EMOM rappresenta soltanto una `partial_approximation` (`satisfiesWorkRestCharacter: false`) e **Tabata 20"/10" non è un protocollo alattacido**.
5. **Distinzione tra proprietà dichiarative e proprietà effettivamente lette a runtime (`M.4.3.2`):**

| Proprietà / Input | Stato operativo verificato nel codice | Riferimenti verificati |
|---|---|---|
| `id` | **Operativa:** identità, lookup, diagnostica, label rationale | `metconProfiles.ts`, `metconGenerator.ts`, `metconCompositionScorer.ts`, `metconCompositionSelector.ts` |
| `label`, `targetStimulus` | **Solo UI** (nessun effetto sul motore) | `metconUiOptions.ts`, `MetconGenerationOptionsPanel.tsx` |
| `notes` | **Puramente dichiarativa** (non letta a runtime) | `metconProfiles.ts` |
| `workRestCharacter` | **Operativa (priorità formato e diagnostica, non scoring composizione):** letta da `evaluateWorkRestCharacterFormatCoherence()`, `evaluateProtocolProfileCoherence()` e `selectCandidateFormatOrder()`. Non usata in `metconCompositionScorer.ts`/`metconCompositionSelector.ts`. EMOM è solo `partial_approximation` per `short_burst_high_rest` | `metconTiming.ts`, `metconGenerator.ts`, `metconConstraintBuilder.ts:554-560` |
| `preferredFormats` | **Operativa (soft):** peso maggiore per formati supportati (`amrap`, `for_time`, `emom`) coerenti col profilo; `rounds_cap` e `tabata` esclusi e segnalati | `metconGenerator.ts:800-881`, `metconConstraintBuilder.ts:552,614` |
| `preferredPatterns`, `secondaryPatterns` | **Operativa (soft):** 50% di Dimensione D (`scoreProfileAffinity`) | `metconCompositionScorer.ts:761-791` |
| `prefersCyclicCardio`, `cyclicCardioRole` | **Operativa (soft):** mappata in `metconSpaceGenerator.ts` e 30% di Dimensione D. **Nota:** il ramo `else` (`prefersCyclicCardio === false`) a `L866-874` è **irraggiungibile** perché `strength_endurance` usa `cyclicCardioRole: 'optional'` | `metconSpaceGenerator.ts:799-808`, `metconCompositionScorer.ts:842-874` |
| `complexityPreference` | **Operativa (soft):** 20% di Dimensione D | `metconCompositionScorer.ts:877-890` |
| `stressPreferences` | **Operativa (soft):** penalità `-0.08` per violazione in Dimensione C (`scoreJointSpinalStress`) | `metconCompositionScorer.ts:570-643, 703-710` |
| `muscleFocusHint` | **Operativa (soft):** bonus in Dimensione B; solo `posterior_and_conditioning` usa `POSTERIOR_CHAIN_MUSCLES`, mentre gli altri 4 hint si sovrappongono su combinazioni upper+lower/full-body | `metconCompositionScorer.ts:448-520` |
| `intensity` | **Operativa (non da profilo):** su `amrap`/default/EMOM modula la prescrizione (`controlled` `-0.20`, `peak` `+0.20`); su `for_time` (`2.2.0`) modula **solo** i round (`3 / 4 / 5`) senza alterare la prescrizione per movimento; aggiorna la nota di pacing | `metconCandidateAdapter.ts:222-227,289-294`, `metconGenerator.ts:1911-1920,1970-1983` |

6. **Regole di normalizzazione:**
   - `userLevel` omesso -> `'intermediate'` (`source: 'default_intermediate'`); valore esplicito non valido -> errore strutturato.
   - `profileId` esplicito -> preservato (`source: 'explicit_user'`); omesso in `standalone` -> **`'aerobic_endurance'`** (`DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID`, `source: 'standalone_default'`, confermato da `M.4.3.2`); omesso in `executed | planned` -> `null` (`source: 'unspecified'`, nessuna inferenza automatica); `suggestedProfileId` sempre `null` per tenere distinto profilo suggerito e profilo scelto.
   - `intensity` omessa -> `null` (`source: 'unspecified'`, nessun valore inventato); legacy -> mappata con diagnostica `legacy_intensity_mapped`; esplicita non valida -> errore strutturato.
   - `seed` omesso resta `null` (`seedOrigin: 'unspecified'`) per garantire purezza e determinismo della normalizzazione senza generare entropia; `seed` esplicito validato tramite `normalizeGeneratorSeed()`.
   - L'oggetto `inventory` del chiamante viene clonato superficialmente (inclusi gli array) prima del freeze così da non mutare mai l'input esterno.
7. **Stato della persistenza dei metadati di generazione (`M.4.3.2`):**
   - `GeneratedMetcon` espone in memoria `profileId`, `profileSource` e `intensity`.
   - `MetconGenerationMetadata` (`src/types/workout.ts:248-254`) contiene **soltanto** `engine`, `rulesVersion`, `seed`, `seedOrigin`, `catalogFingerprint`.
   - Pertanto `toMetconConfig()` e `toMetconResultLog()` (`src/utils/metconGenerator.ts:2631-2706`) **non persistono** `profileId`, `profileSource` né `intensity` in schede, sedute, storico, backup o PDF. La loro eventuale persistenza opzionale retrocompatibile è una **questione aperta** per una fase dedicata.

---

## 4. ContextBridge (`src/utils/metconContextBridge.ts`)

`bridgeMetconContextAnalysis()` è un traduttore puro da `MetconContextAnalysis` a `MetconEngineContext`:

- **Nessuna ri-analisi e nessun catalogo:** non chiama `analyzeMetconContext()`, non legge `INITIAL_EXERCISE_VARIANTS` e non ricostruisce snapshot.
- **Controllo rigoroso della modalità:** se `requestedMode !== contextAnalysis.identity.mode`, restituisce `status: 'mode_mismatch'` senza mai ripiegare su `standalone` e senza esporre alcuna esposizione (`patternExposures`, `muscleExposures`, `observableVolume`, `cardio`, `metcon`, `equipmentContext` vuoti/`null`).
- **Assenza e invalidità esplicite:** `contextAnalysis` assente produce `missing_analysis`; struttura invalida o `sourceKind: 'invalid_source'` produce `invalid_analysis`.
- **Preservazione `S1-R` / `S1-U` / `S2` / `S3`:** solo `S1-R` (`resolved` con snapshot valido) trasferisce metadati semantici; `S1-U`, `S2` e `S3` mantengono tutti i campi semantici a `null`/`[]` (con `snapshotError` preservato per `S3`).
- **Integrità quantitativa:** preserva la distinzione tra `0` esplicito e `null`, tra `kg` e `kg_lato`, e tra lavoro `executed` e `planned`.
- **Nessun parsing testuale:** `explanation` non viene letta e `notes` non viene mai analizzata per estrarre vincoli (`hasFreeTextNotes` espone solo la presenza booleana).

---

## 5. ConstraintBuilder (`src/utils/metconConstraintBuilder.ts`)

`buildMetconConstraints()` costruisce un `MetconConstraintSet` puro e immutabile mantenendo tre collezioni disgiunte:

1. **`hardConstraints`:** cap tecnico utente, gate `allowConditional`, formato esplicito, `bodyweightOnly`, esclusione alto impatto post-fatica, limitazioni esplicite dichiarate, `excludedRedundancyGroups`, inventario validato e coerente, policy per le restrizioni hard del catalogo (`isolation_non_metcon`, `machine_or_rack_setup`, `technical_skill_required`, `specific_formats_only`).
2. **`softPreferences`:** preferenze dichiarative del profilo (se presente), `intensity` target (se presente) ed esposizioni contestuali `executed` o `planned` mantenute chiaramente distinte.
3. **`unresolvedConstraints`:** `low_fatigue_context` (`unverifiable`), `heavy_barbell_cycling` (`requires_composition_evaluation`), inventario assente/invalido/in conflitto, contesto assente/incompleto/disallineato/invalido, snapshot METCON incompleti (`S1-U`/`S2`/`S3`), `intensity` e `profileId` contestuali non specificati.

**Riuso diretto:** l'attivazione di `excludeHighImpactPostFatigue` riutilizza esclusivamente `shouldExcludeHighImpactPostFatigue()` da `src/utils/metconHardFilter.ts` senza duplicare la lista dei token.

**Limiti espliciti:** nessun `fatigueScore`, nessun peso di scoring, nessuna soglia fisiologica e nessuna affermazione su recupero o fatica reale dell'utente.

---

## 6. Stato implementativo vs fasi future / questioni aperte (aggiornato in M.4.3.2)

### Implementato e integrato dopo `M.3.2.9.2` (fino a `M.4.3.3.3-R2`)
- Collegamento dei contratti `metconProfiles`, `metconContextBridge`, `metconConstraintBuilder` dentro `metconGenerator.ts` (`METCON_GENERATOR_RULES_VERSION = '2.2.0'`).
- Scoring multidimensionale e selezione **Pareto pura** (`totalScore === null`) con degradazione controllata a **soli due livelli di fallback oltre a `L0` (`L1`, `L2`)**. **Il vecchio Livello 3 (`L3`) è stato rimosso definitivamente in `M.3.2.9.3.7` (`ADR 002` D-06).**
- Deduplicazione semantica delle validazioni tra `L0`/`L1`/`L2` (`M.3.2.9.3.8`), coerenza semantica e sinergia contesto (`M.4.1`).
- Integrazione UI delle opzioni core (`profileId`, `intensity`, `userLevel`), trasparenza di `profileSource` e diagnostica `filteredUnsupportedProfileFormats` (`M.4.2`: `metconUiOptions.ts`, `MetconGenerationOptionsPanel.tsx`, `MetconGeneratorModal.tsx`, `RoutineEditorModal.tsx`, `MetconCustomizerModal.tsx`).
- Implementazione dei contratti P0 Protocol & Timing (`M.4.3.3.3` e `M.4.3.3.3-R2`): `evaluateEmomTemporalFeasibility()`, `evaluateContinuousTemporalFeasibility()`, `evaluateWorkRestCharacterFormatCoherence()`, `evaluateProtocolProfileCoherence()`, blocco violazioni hard EMOM in `validateGeneratedMetcon()`, disaccoppiamento `amrap`/`for_time` da `durationMin`, singola leva `intensity` sui round `for_time` (3/4/5) e segnalazione esplicita delle violazioni hard in `rationale`.

### Non ancora implementato — direzione futura e questioni aperte
- **Estensioni `M.4.3.3` residue:** protocollo intervallato `workSec`/`restSec` dedicato per `power_sprint`, decisione definitiva su `rounds_cap` e `tabata`, durate coerenti oltre il range 9–15 min e visualizzazione UI dei campi diagnostici (`reasons`, `temporalFeasibility`, `protocolCoherence`, `engineCapabilityLimit`).
- **Duration Engine:** motore deterministico per valutare la fattibilità temporale reale delle composizioni (senza assumere che durata nominale e durata reale coincidano).
- **Low Impact Modifier:** contratto trasversale `low_impact` combinabile coi profili principali, compatibilità transitoria con `low_impact_aerobic`, distinzione tra preferenza soft e limitazione esplicitamente dichiarata (senza soglie fisiologiche/cliniche arbitrarie).
- **Generation Metadata Persistence (questione aperta):** valutazione della persistenza opzionale retrocompatibile di `profileId`, `profileSource` e `intensity` in `MetconGenerationMetadata` (storico, backup, PDF).
- **Altre voci aperte:** prevenzione ulteriore delle sovrapposizioni in `muscleFocusHint`, risoluzione del ramo morto `prefersCyclicCardio === false` in `scoreProfileAffinity`, valutazione composita di `heavy_barbell_cycling`, criteri validati per `low_fatigue_context`, e suggerimenti automatici di profilo (`suggestedProfileId`).

---

## 7. Specifica Protocol & Timing Contracts (`M.4.3.3.2`, aggiornata a stato implementativo `M.4.3.3.3-R2`)

> **Stato aggiornato:** i contratti P0 descritti in `§7.3–§7.6` sono ora implementati in `metconTiming.ts`, `metconCandidateAdapter.ts`, `metconValidation.ts` e `metconGenerator.ts` (`METCON_GENERATOR_RULES_VERSION = '2.2.0'`). Restano proposte future il protocollo dedicato `workSec`/`restSec`, la risoluzione di `rounds_cap`, il Duration Engine esteso e l'esposizione UI della diagnostica.

### 7.1 Verifica baseline e chiarimento dei quattro livelli di durata / `timeCapSec` / `durationSec`

L'analisi incrociata di `metconTiming.ts`, `metconGenerator.ts`, `metconValidation.ts`, `WorkoutContext.tsx`, `MetconSection.tsx`, `RoutineEditorModal.tsx`, `RoutinesView.tsx`, `metconContextAnalyzer.ts` e `src/data/defaultProgram.ts` conferma che **non esiste contraddizione tra `480s`, `720s`, `900s` e `undefined`**: essi appartengono a quattro livelli distinti:

| Livello | Valore / Comportamento verificato | Sorgente esatta |
|---|---|---|
| **1. Default del resolver** | Fallback runtime usato **solo** quando `metconLog.timeCapSec` è assente o non valido: `amrap` → `480s` (`AMRAP_DEFAULT_DURATION_SEC`), `rounds_cap` → `600s` (`ROUNDS_CAP_DEFAULT_WINDOW_SEC`), `for_time` → `undefined`, `free` → `undefined`, `emom`/`tabata` → derivati dai resolver specifici (`undefined` se invalidi). | `src/utils/metconTiming.ts:410-411, 613-643` |
| **2. Valore esplicito della generazione** | Per ogni WOD generato (AMRAP, For Time), `timeCapSec = requestedDurationMin * 60` (`720s` per `12'`, `900s` per `15'`). Per EMOM deriva da `tryComputeEmomTiming()`. `validateGeneratedMetcon()` impone `|timeCapSec - durationMin * 60| <= 1e-6`. | `src/utils/metconGenerator.ts:1863, 1909-1910`; `src/utils/metconValidation.ts:165-173` |
| **3. Valore persistito (`MetconConfig`)** | `toMetconConfig()` imposta sia `durationSec` sia `timeCapSec` a `gen.timeCapSec`; anche `RoutineEditorModal.tsx` (AMRAP/Rounds Cap `L2032,2059`, Tabata `L1926-1927`) li aggiorna insieme. **Eccezione verificata:** nei 4 preset `rounds_cap` di `src/data/defaultProgram.ts` (`L261-263, 297-299, 350-352, 413-415`) coesistono `durationSec: 540` (9' nominali, *"cap 9-10'"*) e `timeCapSec: 600` (10' cap). | `src/utils/metconGenerator.ts:2686-2688`; `src/components/RoutineEditorModal.tsx:1926-1927, 2024-2060`; `src/data/defaultProgram.ts:261-263` |
| **4. Valore consumato dal runtime / timer** | In avvio seduta `WorkoutContext.tsx:1747-1760` converte `MetconConfig` → `MetconResultLog.timeCapSec` (che **non** possiede `durationSec`): `free` → `undefined`; `for_time` → `mc.timeCapSec > 0 ? mc.timeCapSec : undefined` (ignora `durationSec`); `tabata` → `mc.timeCapSec`, oppure `mc.durationSec` solo se `targetRounds === undefined`; altri → `mc.timeCapSec \|\| mc.durationSec` (`timeCapSec` prevale). I timer (`WorkoutContext.tsx:712,779`; `MetconSection.tsx:54-56`) leggono **sempre** `getEffectiveMetconTimeCapSec()` → `resolveMetconTimeCapSec()`. In lettura contesto/UI: `metconContextAnalyzer.ts:1198-1199` usa `m.timeCapSec ?? m.durationSec`; `RoutinesView.tsx:231` usa `timeCapSec \|\| durationSec \|\| 600`. | `src/context/WorkoutContext.tsx:712,779,1747-1760`; `src/components/MetconSection.tsx:54-56`; `src/utils/metconContextAnalyzer.ts:1198-1199`; `src/components/RoutinesView.tsx:231` |

#### Cinque grandezze temporali formalmente distinte (senza modificare i campi esistenti)
1. **`durationMin`:** durata nominale richiesta o dichiarata in fase di generazione (minuti).
2. **`timeCapSec`:** limite temporale massimo (o durata totale nei protocolli a griglia EMOM/Tabata), in secondi.
3. **`durationSec`:** campo persistito storico su `MetconConfig` (coincide con `timeCapSec` sui generati/editati, ma può divergere nei preset legacy come `defaultProgram.ts`). *Non modificare retroattivamente.*
4. **`estimatedDurationSec` (concetto futuro, non implementato):** eventuale stima pre-esecuzione del tempo atteso di completamento; distinta da cap e durata nominale.
5. **`elapsedTimeSec`:** unica durata effettiva misurata durante/dopo l'esecuzione (`MetconResultLog`).

**Nota finestra attuale:** il generatore opera oggi prevalentemente nella finestra **9–15 minuti** (pool random `[9..15]`, chip UI `9',10',12',14',15'`). La futura architettura dovrà consentire durate coerenti col protocollo (es. blocchi brevi per potenza, durate più estese per lavoro aerobico) **senza fissare nuovi limiti o range arbitrari in questa fase**.

### 7.2 Due famiglie temporali: Lavoro continuo vs Lavoro intervallato

1. **Lavoro continuo** (*AMRAP*, *For Time*, eventuali formati continui futuri): nessun recupero esplicito imposto dal protocollo (l'assenza di recupero prescritto **non** implica assenza di pause spontanee dell'atleta). Distingue obbligatoriamente: durata nominale, `timeCapSec`, volume prescritto, completamento effettivo e `elapsedTimeSec`.
2. **Lavoro intervallato** (fasi esplicite di lavoro e recupero):
   - *Informazioni concettuali obbligatorie:* `workSec`, `restSec`, numero di ripetizioni dell'intervallo, durata complessiva nominale (derivabile dalla struttura).
   - *Informazioni concettuali opzionali:* organizzazione in blocchi, numero di intervalli per blocco, recupero tra blocchi (`interBlockRestSec`), eventuale recupero finale previsto dal protocollo.
   - *Scelta architetturale proposta rispetto a `CardioIntervalConfig` (`src/types/workout.ts:360-366`):* **definire un contratto temporale METCON autonomo**, anziché riutilizzare direttamente `CardioIntervalConfig` (che appartiene al dominio cardio continuo/intervallato con campi specifici `warmupSec`/`cooldownSec` e accoppiamento con `CardioSessionConfig`). Una futura condivisione potrà eventualmente avvenire solo tramite primitive pure di dominio prive di dipendenze React/UI e senza accoppiare i due moduli.

### 7.3 Contratto operativo per `workRestCharacter`

*(Stato attuale `M.4.3.3.3-R2`: operativo in `evaluateWorkRestCharacterFormatCoherence()`, `evaluateProtocolProfileCoherence()` e `selectCandidateFormatOrder()`; non ancora usato nello scoring di composizione né renderizzato in UI. Per `short_burst_high_rest`, EMOM è solo `partial_approximation` e i formati continui restano `incompatible`.)*

| Valore | Famiglie compatibili | Famiglie potenzialmente incoerenti | Tipo di preferenza (futuro) | Note / conflitti / dati insufficienti |
|---|---|---|---|---|
| `continuous_sustainable` | Continuo sostenibile (AMRAP, For Time a ritmo gestibile, EMOM ampio/alternato) | Intervalli esplosivi brevi ad alto recupero; densità estrema | Preferenza *soft* (non override di formato esplicito) | Se la durata o il formato esplicito dell'utente contrasta, preservare la scelta esplicita e segnalare disallineamento soft. |
| `high_density_minimal_rest` | For Time / AMRAP intensi, intervalli brevi a recupero incompleto | Lavoro esplosivo puro ad ampio recupero; continuo prolungato a bassa densità | Preferenza *soft* | Nessuna soglia fisiologica o di lattato implicita; la densità dipende anche dal livello tecnico. |
| `volume_controlled_transitions` | EMOM strutturato, blocchi con transizioni ordinate, For Time/circuiti controllati | Sprint massimali continui o transizioni frenetiche su carichi pesanti | Preferenza *soft* | Senza tempi di transizione noti, valutare solo vincoli strutturali/dichiarativi (stato `not_evaluable` sul piano temporale). |
| `short_burst_high_rest` | **Lavoro intervallato esplicito** con sforzi brevi e recuperi adeguati | **WOD continui 9–15 min** (AMRAP/For Time sostenuti) e **Tabata 20"/10"** (non alattacido) | Preferenza *soft* verso protocollo dedicato; **mai** dichiarare `power_sprint` alattacido senza tale protocollo | **Gap critico attuale:** EMOM è la sola approssimazione intervallata (`partial_approximation`, `satisfiesWorkRestCharacter: false`); in fallback continuo il risultato è `incompatible`. |
| `controlled_low_impact_steady` | Continuo controllato / EMOM sostenibile (in continuità transitoria con `low_impact_aerobic`) | Intervalli esplosivi ad alto impatto/alta densità | Preferenza *soft* (distinta da limitazione dichiarata hard) | In futura evoluzione verso modificatore trasversale `low_impact` (`ADR 002` D-05 amendment `M.4.3.2`). |

### 7.4 Contratti distinti AMRAP vs For Time e nota di pacing

- **AMRAP:** la **durata è il vincolo temporale principale**; i round completati dipendono dal lavoro effettivamente svolto dall'atleta. `durationMin` non aumenta automaticamente le ripetizioni per movimento; `intensity` modula le prescrizioni su baseline neutra `0.5` (`-0.20 / 0 / +0.20`).
- **For Time (decisione `M.4.3.3.3-R2`, `rulesVersion = '2.2.0'`):** il **volume totale è prescritto**; `timeCapSec` è un limite massimo, **non una garanzia di completabilità**. `intensity` modula esclusivamente i round (`controlled: 3`, `challenging: 4`, `peak: 5`), mentre la quantità prescritta per movimento resta indipendente sia da `intensity` sia da `durationMin`.
- **Requisiti della nota di pacing** (`metconGenerator.ts:1992-1994`): qualificata esplicitamente come riferimento puramente aritmetico del cap (`formatEmomDurationLabel(Math.round(timeCapSec / roundsForText))`), senza troncamento `Math.floor` e senza stime del tempo reale di completamento.

### 7.5 Contratto EMOM e recupero residuo esplicito

Per entrambe le modalità esistenti (`alternating_station` e `all_movements`), il contratto futuro distingue cinque grandezze:
1. Durata totale dell'intervallo (`intervalSec`).
2. Finestra disponibile per il lavoro (`intervalSec` in `alternating_station`; `intervalSec / movementsCount` in `all_movements`).
3. Tempo effettivamente occupato dalla prescrizione (*noto* solo per unità `secondi`, *sconosciuto* per `ripetizioni`/`calorie`/`metri`).
4. **Recupero residuo** (`finestra disponibile - tempo di lavoro`), **concetto distinto dal tempo di lavoro**: calcolabile solo quando il tempo di lavoro è noto; **esplicitamente non valutabile** quando il tempo di lavoro è sconosciuto.
5. Eventuale recupero minimo richiesto *(nessuna percentuale o soglia arbitraria fissata in questo documento)*.

Separazione obbligatoria: *vincolo strutturale* (exactness matematica `totalDurationSec === durationMin * 60`) vs *vincolo temporale certo* (`secondi <= finestra disponibile`) vs *preferenza di recupero* (soft) vs *dato sconosciuto* (non presumere recupero sufficiente).

### 7.6 Stati di `Temporal Feasibility`

| Stato | Significato | Regola di integrità |
|---|---|---|
| `evaluable` | Fattibilità verificabile sulla base di dati temporali espliciti e sufficienti. | Non usare per euristiche non validate. |
| `partially_evaluable` | Alcuni vincoli temporali sono verificabili (es. prescrizioni in `secondi` o griglia EMOM), ma altri restano sconosciuti (es. rip/metri/calorie). | Segnalare esplicitamente le parti non verificate. |
| `not_evaluable` | Dati disponibili insufficienti per una valutazione temporale attendibile. | **Mai** convertire assenza di dati in stima positiva o in `0`. |

> **Confine `isCertifiedFeasible` (`M.4.3.3.3-R2`):** `isCertifiedFeasible === true` attesta esclusivamente che tutte le prescrizioni EMOM hanno durata esplicita in `secondi` e rispettano la finestra temporale disponibile senza violazioni hard; **non** certifica l'adeguatezza fisiologica dello stimolo (`satisfiesWorkRestCharacter` può restare `false`, es. `power_sprint` su EMOM).

Struttura implementata in `src/types/metconEngine.ts` (`MetconTemporalFeasibilityReport`): `status`, `temporalViolations`, `missingData`, `hasHardViolations`, `isCertifiedFeasible`, `rationale` (più il dettaglio per movimento su EMOM). Una soft preference non compensa mai una violazione hard.

### 7.7 Tabata, Rounds Cap e separazione concettuale di `targetRounds`

- **Tabata (proposta di mantenimento temporaneo — non approvazione definitiva):** resta disponibile nei soli flussi manuali/editor/timer esistenti (`MetconSection.tsx`, `MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx`, `metconTiming.ts`); **nessuna generazione automatica** in questa fase; resta distinto da un protocollo `work/rest` generico; **non** viene associato automaticamente a `metabolic_threshold` o `power_sprint` e **non** è considerato alattacido. Motivazioni verificate: rifiutato da `validateGeneratedMetcon()`, escluso dal generatore, solo 2 varianti opt-in esplicite in `defaultVariants.ts` (`plank_isometrico`, `air_squat_fermo`), assenza di regole multi-esercizio e pause inter-blocco.
- **Rounds Cap (decisione sospesa):** non integrato nel generatore; non dichiarato equivalente a `for_time`; non assume recuperi obbligatori tra round. Per giustificarne in futuro lo stato di protocollo autonomo occorrerà definire formalmente: round fissi, `timeCapSec`, eventuale recupero obbligatorio/pause strutturate e differenza netta rispetto a `for_time`.
- **Separazione futura di `targetRounds` (senza modificare dati legacy):** oggi il campo rappresenta round (`for_time`/`rounds_cap`), rotazioni complete (`emom` `alternating_station`), intervalli (`emom` `all_movements`) o cicli da 30s (`tabata`). In futuro la logica di dominio dovrà distinguere concettualmente `rounds`, `intervals`, `rotations` e `blocks` tramite **adattatore in lettura/scrittura** che preservi integralmente il significato storico di `targetRounds` nei record e backup esistenti (nessuna migrazione prevista ora).

### 7.8 Architettura futura a quattro responsabilità pure e deterministiche

| Responsabilità | Input concettuali | Output concettuali | Dipendenze ammesse | Dipendenze vietate / non-responsabilità | Riuso moduli esistenti |
|---|---|---|---|---|---|
| **A. Protocol Definition** | Formato richiesto, `workRestCharacter`, durata/intervalli richiesti | Definizione strutturale (famiglia continua/intervallata, fasi, round/rotazioni/intervalli/blocchi) | Contratti puri di dominio | React/UI, catalogo completo, scoring, selezione candidati | `metconTiming.ts` (parte pura), `metconEngine.ts` |
| **B. Movement Prescription** | Candidati ammessi, Protocol Definition, `intensity`, profilo, complessità tecnica | Prescrizioni coerenti col protocollo (`ripetizioni`/`calorie`/`metri`/`secondi`, carico eventuale) | Contratti di dominio, `Protocol Definition` | Timer UI, stato persistito, modifica diretta del catalogo | `metconCandidateAdapter.ts` (evoluzione `scalePrescriptionForDuration`) |
| **C. Temporal Feasibility** | Composizione prescritta, Protocol Definition | Stato `evaluable`/`partially_evaluable`/`not_evaluable`, vincoli verificati/mancanti/violazioni | Contratti puri di dominio | React/UI, euristiche fisiologiche non dichiarate, fallback `null → 0` | Convenzioni di evaluabilità di `metconCompositionScorer.ts` |
| **D. Protocol Validation** | Candidato assemblato, Protocol Definition, Temporal Feasibility, HardFilter context | Esito booleano + errori strutturali e temporali certi | `Protocol Definition`, `Temporal Feasibility`, `metconHardFilter.ts` | Modifica del candidato, fallback silenziosi, React/UI | `metconValidation.ts` |

Il determinismo continua a basarsi esclusivamente su `src/utils/metconSeed.ts` (`createMulberry32Prng`, `hashSeedToUint32`, `normalizeGeneratorSeed`).

### 7.9 Determinismo, versionamento e compatibilità legacy

- Invarianti permanenti: stesso input + stessa `rulesVersion` + stesso `seed` = stesso output; nessuna dipendenza React nel motore; nessuna chiamata API/AI esterna; nessuna mutazione di sessioni attive o storico; preservazione integrale di `S1-R`/`S1-U`/`S2`/`S3`.
- **Stato versionale:** `METCON_GENERATOR_RULES_VERSION` è stato aggiornato da `'2.0.0'` a `'2.1.0'` in `M.4.3.3.3` e a **`'2.2.0'`** in `M.4.3.3.3-R2` (a seguito del disaccoppiamento dell'intensità dalle prescrizioni per movimento in `for_time`). Ogni ulteriore modifica che alteri prescrizioni, composizione, selezione, compatibilità `workRestCharacter` o validazione temporale richiederà un ulteriore bump controllato, test di regressione, determinismo e compatibilità legacy.

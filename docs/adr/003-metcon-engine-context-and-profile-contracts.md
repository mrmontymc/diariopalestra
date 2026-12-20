# ADR 003 — Contratti del motore METCON, Conditioning Profiles, ContextBridge e ConstraintBuilder (M.3.2.9.2)

- **Identificativo:** ADR 003
- **Titolo:** Contratti canonici del motore METCON, 5 profili di condizionamento, `ContextBridge` e `ConstraintBuilder`
- **Data:** 2026-12-20
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.9.2`
- **Baseline applicativa:** `METCON_GENERATOR_RULES_VERSION = '1.0.2'` (invariata in questa fase; nessuna modifica al generatore o alla UI)
- **Ambito introdotto:**
  - `src/types/metconEngine.ts`
  - `src/utils/metconProfiles.ts`
  - `src/utils/metconContextBridge.ts`
  - `src/utils/metconConstraintBuilder.ts`
  - `src/tests/metconProfiles.test.ts`
  - `src/tests/metconContextBridge.test.ts`
  - `src/tests/metconConstraintBuilder.test.ts`

---

## 1. Contesto e obiettivo

In seguito ad `ADR 002` (decisioni `D-01` .. `D-06` e `DA-01` .. `DA-05`) e al consolidamento dell'hard filter `restriction-aware` della fase `M.3.2.9.1`, la fase `M.3.2.9.2` introduce i moduli di dominio puri e deterministici che costituiranno l'ingresso canonico della futura pipeline del motore di composizione METCON, senza modificare `metconGenerator.ts`, `metconHardFilter.ts`, `metconContextAnalyzer.ts`, il catalogo, lo storage o l'interfaccia utente.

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

1. **Registry immutabile a 5 profili:** ogni profilo e ogni struttura annidata (`stressPreferences`, `preferredFormats`, `preferredPatterns`, `secondaryPatterns`, `notes`) sono congelati ricorsivamente (`deepFreeze`).
2. **Solo preferenze dichiarative:** nessun peso numerico di scoring, nessuna soglia fisiologica, nessuna esclusione hard derivata dal profilo da solo, nessun override del formato esplicito, nessuna inferenza del livello tecnico o dell'intensità.
3. **Supporto dichiarativo ai formati futuri:** `rounds_cap` e `tabata` sono ammessi nelle preferenze di formato e nella normalizzazione senza implementarne ancora la generazione in `metconGenerator.ts`.
4. **Regole di normalizzazione:**
   - `userLevel` omesso -> `'intermediate'` (`source: 'default_intermediate'`); valore esplicito non valido -> errore strutturato.
   - `profileId` esplicito -> preservato (`source: 'explicit_user'`); omesso in `standalone` -> `'aerobic_endurance'` (`source: 'standalone_default'`); omesso in `executed | planned` -> `null` (`source: 'unspecified'`, nessuna inferenza automatica); `suggestedProfileId` sempre `null` per tenere distinto profilo suggerito e profilo scelto.
   - `intensity` omessa -> `null` (`source: 'unspecified'`, nessun valore inventato); legacy -> mappata con diagnostica `legacy_intensity_mapped`; esplicita non valida -> errore strutturato.
   - `seed` omesso resta `null` (`seedOrigin: 'unspecified'`) per garantire purezza e determinismo della normalizzazione senza generare entropia; `seed` esplicito validato tramite `normalizeGeneratorSeed()`.
   - L'oggetto `inventory` del chiamante viene clonato superficialmente (inclusi gli array) prima del freeze così da non mutare mai l'input esterno.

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

## 6. Cosa resta demandato alle fasi successive

Questa fase **non** implementa e **non** integra in runtime:
- Candidate Scoring e prevenzione del double counting (`DA-02`);
- Composition Engine, degradazione controllata L1/L2/L3 e ottimizzazione prescrizioni;
- valutazione composita di `heavy_barbell_cycling` o criteri validati per `low_fatigue_context`;
- generazione runtime dei formati `rounds_cap` e `tabata`;
- suggerimenti automatici di profilo (`suggestedProfileId`);
- collegamento di questi moduli dentro `metconGenerator.ts` o nei modali UI.

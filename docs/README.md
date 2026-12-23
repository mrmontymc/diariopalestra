# Documentazione tecnica di IronTrack

IronTrack è una Progressive Web App offline-first sviluppata con **React 19**, **TypeScript** e **Vite** (con Workbox / `vite-plugin-pwa`), basata su persistenza locale senza backend attivo.

---

## 1. Architettura principale

- `src/types/`: contratti di dominio (`workout.ts`, `metconContext.ts`, `metconEngine.ts`).
- `src/data/`: cataloghi predefiniti, programmi settimanali, template e WOD CrossFit / Navy SEAL.
- `src/utils/`: logica pura di dominio e servizi locali:
  - `metconCatalog.ts` e `metconCandidateAdapter.ts`: classificazione varianti e adattamento candidati.
  - `metconSemanticSnapshot.ts`: costruzione, validazione e classificazione S1-R / S1-U / S2 / S3 degli snapshot METCON.
  - `metconContextAnalyzer.ts` e `metconContextBridge.ts`: analisi deterministica del contesto (`standalone`, `executed`, `planned`) e traduzione canonica verso `MetconEngineContext`.
  - `metconProfiles.ts` e `metconConstraintBuilder.ts`: registry immutabile dei 5 ID di profilo, normalizzazione richieste e costruzione di `MetconConstraintSet`.
  - `metconHardFilter.ts`, `metconSpaceGenerator.ts`, `metconCompositionScorer.ts`, `metconCompositionSelector.ts`, `metconValidation.ts`: filtraggio hard, generazione spazio candidati, scoring multidimensionale, selezione Pareto pura e validazione finale.
  - `metconGenerator.ts`, `metconSeed.ts`, `metconTiming.ts`, `metconUiOptions.ts`: generazione deterministica (`METCON_GENERATOR_RULES_VERSION = '2.2.0'`), timing EMOM/Tabata/rounds_cap, fattibilità temporale e coerenza profilo/protocollo, opzioni UI e conversione verso `MetconConfig` / `MetconResultLog`.
  - `calorieCalculator.ts`, `weightStats.ts`, `backupService.ts`, `storagePersistence.ts`: statistiche, stime caloriche, backup e persistenza.
- `src/context/`: provider React (`WorkoutContext`, `HeartRateContext`, `TabUiStateContext`, `ThemeContext`, `ToastContext`).
- `src/components/`: interfaccia utente e modali operativi (`MetconGeneratorModal`, `MetconCustomizerModal`, `RoutineEditorModal`, `MetconGenerationOptionsPanel`, `ActiveWorkoutView`, ecc.).
- `src/tests/`: suite di test unitari e di integrazione componentistica in Vitest (+ Testing Library / jsdom).
- `docs/adr/`: Architectural Decision Records (`001-metcon-engine-boundaries.md`, `002-metcon-engine-design-decisions.md`, `003-metcon-engine-context-and-profile-contracts.md`).

---

## 2. Comandi operativi verificati (`package.json`)

| Comando | Script sottostante | Scopo |
|---|---|---|
| `npm run dev` | `vite --port=3000 --host=0.0.0.0` | Server di sviluppo locale su porta 3000 |
| `npm run lint` | `tsc --noEmit` | Controllo statico dei tipi TypeScript sull'intero progetto |
| `npm run test` | `vitest run` | Esecuzione della suite completa Vitest (eseguibile anche in batch mirati con `npx vitest run <file...>`) |
| `npm run build` | `vite build` | Build di produzione e generazione asset PWA/Workbox in `dist/` |

---

## 3. Stato corrente della documentazione e delle fasi METCON

- **Implementati e verificati (`M.3.1` + `M.3.1-C`):**
  - **Intervento A:** collegamento di `metconContextAnalyzer.ts` (+ `src/types/metconContext.ts`) a `classifyMetconMovementSemanticSnapshot()` per la classificazione `S1-R` / `S1-U` / `S2` / `S3`.
  - **Intervento B:** aggiornamento controllato dello snapshot su rinomina manuale in `MetconCustomizerModal.tsx` e `RoutineEditorModal.tsx` (passaggio da `S1-R` a `S1-U` con tracciamento di `originalVariantId`, nessuna auto-risoluzione per nome, preservazione `S2` legacy).
  - **Intervento C (`M.3.1-C`):** integrazione del gate calorico in `src/utils/calorieCalculator.ts` (`isMetconMovementBodyweight()` via `classifyMetconMovementSemanticSnapshot()`): `S1-R` usa `isBodyweight === true`, `S1-U` e `S3` restituiscono `false` senza fallback, `S2` preserva `isBodyweightExerciseName(mv.name)`.
  - **Intervento D:** passaggio delle `variants` vive a `toMetconConfig(..., variants)` e `toMetconResultLog(..., variants)` in `MetconGeneratorModal.tsx` e `RoutineEditorModal.tsx`.
  - **Intervento E:** creazione di `docs/adr/001-metcon-engine-boundaries.md` e `docs/README.md` e rimozione di cast `as any` nei componenti METCON modificati.
- **Implementati e verificati (`M.3.2.x` – `M.4.2`):**
  - `M.3.2.1-D`: formalizzazione originaria di `docs/adr/002-metcon-engine-design-decisions.md`.
  - `M.3.2.1-C` – `M.3.2.9.2`: catalogo `INITIAL_EXERCISE_VARIANTS`, hard filter restriction-aware, contratti `src/types/metconEngine.ts`, `metconProfiles.ts`, `metconContextBridge.ts`, `metconConstraintBuilder.ts` (`docs/adr/003-metcon-engine-context-and-profile-contracts.md`).
  - `M.3.2.9.3.1` – `M.3.2.9.3.8`: scoring multidimensionale, selezione **Pareto pura** con rimozione definitiva del vecchio Livello 3 (`M.3.2.9.3.7`, degradazione `L0`/`L1`/`L2`), budget globale e deduplicazione semantica delle validazioni (`M.3.2.9.3.8`).
  - `M.4.1`: coerenza semantica, sinergia contesto e coerenza scoring (`METCON_GENERATOR_RULES_VERSION = '2.0.0'` all'epoca del rilascio).
  - `M.4.2`: integrazione UI delle opzioni core (`profileId`, `intensity`, `userLevel`), trasparenza `profileSource` e diagnostica dei formati preferiti non supportati (`MetconGenerationOptionsPanel.tsx`, `metconUiOptions.ts`, `MetconGeneratorModal.tsx`, `RoutineEditorModal.tsx`, `MetconCustomizerModal.tsx`).
- **Audit read-only completati:**
  - `M.4.0`: audit tecnico-funzionale del motore METCON.
  - `M.4.3.1`: audit del registry profili e della tassonomia di condizionamento.
  - `M.4.3.3.1`: audit *Protocol Semantics* (temporizzazione, protocolli, `workRestCharacter`, prescrizione e fattibilità temporale).
  - `M.4.3.3.3-R1`: audit di coerenza post-implementazione (`APPROVATA CON RISERVE`).
- **Documentazione architetturale completata (`M.4.3.2` e `M.4.3.3.2`):**
  - Amendment di `D-05` in `ADR 002` (5 ID canonici: 4 principali + `low_impact_aerobic` transitorio; `aerobic_endurance` default standalone; chiarimento `power_sprint`/Tabata; direzione futura `low_impact`).
  - Chiarimento concettuale in `ADR 001` (`§2.3`) e contratti *Protocol & Timing* in `ADR 002` (`§6`) e `ADR 003` (`§7`).
- **Implementati in `M.4.3.3.3` e `M.4.3.3.3-R2` (`METCON_GENERATOR_RULES_VERSION = '2.2.0'`):**
  - `M.4.3.3.3` (`'2.1.0'`): disaccoppiamento `amrap`/`for_time` da `durationMin`, nota di pacing `for_time` aritmetica senza `Math.floor`, `evaluateEmomTemporalFeasibility()`, `evaluateContinuousTemporalFeasibility()`, `workRestCharacter` operativo per priorità formato e diagnostica `protocolCoherence` (EMOM solo `partial_approximation` per `short_burst_high_rest`; `isCertifiedFeasible` non certifica lo stimolo fisiologico), propagazione violazioni hard EMOM in `validateGeneratedMetcon()`.
  - `M.4.3.3.3-R2` (`'2.2.0'`): singola leva `intensity` su `for_time` (round `3/4/5`, prescrizione per movimento indipendente da `intensity` e `durationMin`), segnalazione esplicita delle violazioni temporali hard EMOM in `evaluateProtocolProfileCoherence()`, test EMOM 3×15/20/21s + 2/3 parsabili + fallback `power_sprint`, riallineamento ADR 002/003 e `docs/README.md`.
- **Fasi future / questioni aperte (non ancora implementate né avviate):**
  - Esposizione UI della diagnostica `reasons`, `temporalFeasibility`, `protocolCoherence` ed `engineCapabilityLimit` (attualmente solo in memoria su `GeneratedMetcon`).
  - *Duration Engine* — valutazione deterministica della fattibilità temporale reale delle composizioni.
  - *Low Impact Modifier* — contratto trasversale `low_impact` combinabile coi profili principali (distinguendo preferenza soft da limitazione dichiarata).
  - *Generation Metadata* — valutazione persistenza opzionale retrocompatibile di `profileId`, `profileSource` e `intensity` (storico, backup, PDF).
  - Voci residue: `heavy_barbell_cycling`, `low_fatigue_context`, `suggestedProfileId`, sovrapposizioni `muscleFocusHint` e ramo morto `prefersCyclicCardio === false`.

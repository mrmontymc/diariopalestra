# Documentazione tecnica di IronTrack

IronTrack è una Progressive Web App offline-first sviluppata con **React 19**, **TypeScript** e **Vite** (con Workbox / `vite-plugin-pwa`), basata su persistenza locale senza backend attivo.

---

## 1. Architettura principale

- `src/types/`: contratti di dominio (`workout.ts`, `metconContext.ts`).
- `src/data/`: cataloghi predefiniti, programmi settimanali, template e WOD CrossFit / Navy SEAL.
- `src/utils/`: logica pura di dominio e servizi locali:
  - `metconCatalog.ts` e `metconCandidateAdapter.ts`: classificazione varianti e adattamento candidati.
  - `metconSemanticSnapshot.ts`: costruzione, validazione e classificazione S1-R / S1-U / S2 / S3 degli snapshot METCON.
  - `metconContextAnalyzer.ts`: analisi deterministica del contesto (`standalone`, `executed`, `planned`).
  - `metconGenerator.ts`, `metconSeed.ts`, `metconTiming.ts`: generazione deterministica, timing EMOM/Tabata e conversione verso `MetconConfig` / `MetconResultLog`.
  - `calorieCalculator.ts`, `weightStats.ts`, `backupService.ts`, `storagePersistence.ts`: statistiche, stime caloriche, backup e persistenza.
- `src/context/`: provider React (`WorkoutContext`, `HeartRateContext`, `TabUiStateContext`, `ThemeContext`, `ToastContext`).
- `src/components/`: interfaccia utente e modali operativi (`MetconGeneratorModal`, `MetconCustomizerModal`, `RoutineEditorModal`, `ActiveWorkoutView`, ecc.).
- `src/tests/`: suite di test unitari e di integrazione componentistica in Vitest (+ Testing Library / jsdom).
- `docs/adr/`: Architectural Decision Records (`001-metcon-engine-boundaries.md`).

---

## 2. Comandi operativi verificati (`package.json`)

| Comando | Script sottostante | Scopo |
|---|---|---|
| `npm run dev` | `vite --port=3000 --host=0.0.0.0` | Server di sviluppo locale su porta 3000 |
| `npm run lint` | `tsc --noEmit` | Controllo statico dei tipi TypeScript sull'intero progetto |
| `npm run test` | `vitest run` | Esecuzione della suite completa Vitest (eseguibile anche in batch mirati con `npx vitest run <file...>`) |
| `npm run build` | `vite build` | Build di produzione e generazione asset PWA/Workbox in `dist/` |

---

## 3. Stato della fase M.3.1

- **Completati:**
  - **Intervento A:** collegamento di `metconContextAnalyzer.ts` (+ `src/types/metconContext.ts`) a `classifyMetconMovementSemanticSnapshot()` per la classificazione `S1-R` / `S1-U` / `S2` / `S3`.
  - **Intervento B:** aggiornamento controllato dello snapshot su rinomina manuale in `MetconCustomizerModal.tsx` e `RoutineEditorModal.tsx` (passaggio da `S1-R` a `S1-U` con tracciamento di `originalVariantId`, nessuna auto-risoluzione per nome, preservazione `S2` legacy).
  - **Intervento C (`M.3.1-C`):** integrazione del gate calorico in `src/utils/calorieCalculator.ts` (`isMetconMovementBodyweight()` via `classifyMetconMovementSemanticSnapshot()`): `S1-R` usa `isBodyweight === true`, `S1-U` e `S3` restituiscono `false` senza fallback, `S2` preserva `isBodyweightExerciseName(mv.name)`.
  - **Intervento D:** passaggio delle `variants` vive a `toMetconConfig(..., variants)` e `toMetconResultLog(..., variants)` in `MetconGeneratorModal.tsx` e `RoutineEditorModal.tsx`.
  - **Intervento E:** creazione di `docs/adr/001-metcon-engine-boundaries.md` e `docs/README.md` e rimozione di cast `as any` nei componenti METCON modificati.
- **Fuori perimetro / fasi successive:**
  - **M.3.2+** (scoring, `ContextBridge`, filtri avanzati, lock/swap) non è stata avviata.

# Report Conclusivo — `MCP-0` (Architectural Decision Formalization & Contract Definition)

- **Data:** 28 dicembre 2026
- **Workspace:** `/app/applet` (`mrmontymc/diariopalestra`)
- **Fase:** `MCP-0`
- **Modalità:** `STRICT READ-ONLY` su tutto il codice, test, tipi, configurazioni, catalogo, persistenza, UI e Backup V2 (sole creazioni documentali in `docs/adr/` e `docs/audit/`).
- **Verdetto:** **`COMPLETED — PENDING REVIEW & AUTHORIZATION`**

---

## 1. Documenti prodotti (percorsi esatti)

Nessun file preesistente è stato modificato o sovrascritto; sono stati creati tre documenti nuovi coerenti con la struttura esistente di `docs/`:

1. `docs/adr/ADR-M434-MCP-0-movement-count-and-duration-policy.md` — ADR formale (`OQ-1`–`OQ-8`, invarianti 1–22, spazio combinatorio e budget `64`, finding E1 separato).
2. `docs/audit/MCP-0-decision-matrix-and-roadmap.md` — Matrice delle decisioni `OQ-1`–`OQ-8` e roadmap tecnica proposta (`M.4.3.4-MCP-1` … `MCP-6` + `MCP-R4C`, separata da `R5.3` e da `E1-SF`).
3. `docs/audit/MCP-0-formalization-report.md` — Il presente report conclusivo.

---

## 2. File applicativi e documentali ispezionati

- **Documentazione esistente:** `docs/README.md`, `docs/audit/METCON-MOVEMENT-COUNT-DURATION-ARCHITECTURAL-AUDIT.md`, elenco `docs/adr/` (6 ADR esistenti) e `docs/audit/` (13 file incluso l'audit MCP).
- **Motore e contratti METCON:**
  - `src/utils/metconGenerator.ts` (linee chiave: `120-121`, `145-298`, `472-520`, `850-980`, `1318-1514`, `2107-2379`, `2425-2762`, `3020-3100`, `3294-3465`, `3800-3960`, `4225-4478`)
  - `src/utils/metconSpaceGenerator.ts` (`1-120` + grep budget/cardio)
  - `src/utils/metconCompositionScorer.ts` (`40-145`, `201-206`, `378-443`, `839`, `1479-1529`)
  - `src/utils/metconCompositionSelector.ts` (`1-90`, `236`, `294`, `354`)
  - `src/utils/metconValidation.ts` (`979-1421`)
  - `src/utils/metconTiming.ts` (`211-322`, `660-685`, `1290-1496`)
  - `src/utils/metconDurationPolicy.ts` (completo + grep `estimatedDurationSec`)
  - `src/utils/metconIntervalComposer.ts` (`131-132`, `465`, `790`, `995-1150`, `1330`)
  - `src/utils/intervalEngine.ts` (completo)
  - `src/utils/metconDomainContracts.ts` (`550-580`)
  - `src/utils/metconCandidateAdapter.ts` (completo)
  - `src/utils/metconSemanticSnapshot.ts` (completo)
  - `src/utils/metconHardFilter.ts` (`928-960`)
  - `src/utils/metconProfiles.ts` (`558-595`, `738-739`)
  - `src/utils/metconContextAnalyzer.ts` (`1120-1215`) e `src/utils/metconContextBridge.ts` (grep campi eseguiti)
  - `src/utils/backupService.ts` (`1191-1390`, `1705-1785`, `2449-2483`)
  - `src/types/metconEngine.ts` (`211`, `236`), `src/types/metconDomain.ts` (`160-225`, `325-370`), `src/types/workout.ts` (grep `durationSec` e tipi METCON)
- **UI & Test verificati (sola lettura):**
  - `src/components/MetconGeneratorModal.tsx` (`170-260`, `655-785`, `975-1055`)
  - `src/components/MetconCustomizerModal.tsx`, `ActiveWorkoutView.tsx`, `WorkoutHistoryView.tsx`, `RoutineEditorModal.tsx` (grep `timeCapSec`/`durationSec`)
  - `src/tests/metconIntervalR4.test.tsx` (`350-420`), grep su `metconIntervalPersistence.test.ts` e consumer di `CandidateTuple` / `cardioMovement` / `estimatedDurationSec`.

---

## 3. Evidenze tecniche rilevanti emerse / confermate in `MCP-0`

1. **`E1-SF` confermato nel codice (non toccato):** `resolveIntervalMovementForPersistence()` (`src/utils/metconGenerator.ts:4242-4262`) delega a `buildMetconMovementSemanticSnapshot()` (`src/utils/metconSemanticSnapshot.ts:130-140`), che esegue effettivamente fallback nominale per `name` quando `variantId` è assente/vuoto, contraddicendo il commento ID-only alla riga `4253`. Tracciato come finding **separato**.
2. **Disallineamento `isPersistableToRoutine` vs `toMetconConfig()` (`OQ-3`):** `metconGenerator.ts:3043-3050` imposta `isPersistableToRoutine = true` con solo `timeCapSec > 0` su sequenze non deterministiche, ma `toMetconConfig()` (`metconGenerator.ts:4427-4436`, E1 Strict D2) **lancia errore** se `prescribedDurationSec` non è deterministica. (`toMetconResultLog()` invece riesce omettendo `durationSec`.)
3. **Unico sito non-null di `estimatedDurationSec` (`OQ-7`):** in tutto `src/` (esclusi test), solo `src/utils/intervalEngine.ts:374` assegna `estimatedDurationSec: prescribedDurationSec`.
4. **Consumer UI/codice di `cardioMovement` (`OQ-1`):** `51` occorrenze complessive in `src/` esclusi test (`metconGenerator.ts`, `metconValidation.ts`, `MetconGeneratorModal.tsx`), inclusa la diramazione `interval` (`metconGenerator.ts:3021-3029`).
5. **Pareto selector (`OQ-5`):** `selectScoredComposition()` non partiziona oggi per `(functionalCount, cardioCount)`.
6. **Sentinelle legacy su fallimenti (`OQ-4`):** `metconGenerator.ts:501-502, 3820-3821` restituiscono `durationMin: 0, timeCapSec: 0` sui soli esiti legacy `invalid_options` / `inventory_*` (non su `complete`, né su `interval` che usa `null`).
7. **Spazio combinatorio `n = 6`:** con `F = 18`, `C = 4`, `(5, 1)` = `34.272` tuple (`14,3×` oltre `RUNTIME_MAX_TUPLES = 2400`), `(6, 0)` = `18.564` (`7,7×`), `(4, 2)` = `18.360` (`7,65×`). Nessun aumento automatico di `64` o `2400`.
8. **Allineamento con `METCON-MOVEMENT-COUNT-DURATION-ARCHITECTURAL-AUDIT.md`:** tutte le evidenze principali dell'audit sono state confermate e raffinate con i nuovi dettagli (`isPersistableToRoutine`, `resolveIntervalMovementForPersistence`, conteggio `51` occorrenze `cardioMovement`, `selectScoredComposition`, `metconIntervalR4.test.tsx`).

---

## 4. Decisioni formalizzate vs questioni aperte

- **Formalizzate (non ancora implementate):** `OQ-1` (array canonici `cardios[]` / `cardioMovements[]` + proiezione singolare solo per `length === 1`), `OQ-2` (`functionalCount` + `cardioCount`, somma derivata `<= 6`, ceiling non target, esenzione D6), `OQ-3` (`interval` non deterministico con `timeCapSec` esplicito e senza stime inventate), `OQ-4` (compatibilità legacy `for_time`, Backup V2 invariato), `OQ-5` (5D Pareto invariato, `totalScore: null`, confronto intra-`(f, c)`), `OQ-6` (fallback differenziato esplicito vs adattivo), `OQ-7` (runtime R4 unica fonte timeline; discrepanza tracciata per fase dedicata).
- **Principio approvato con parametri ancora aperti:** `OQ-8` (baseline iniziale `35'` approvata; tutti i parametri di progressione D3 — algoritmo, `K`, finestra `W`, `Δ`, soglie `evidenceKind`, gestione outlier/legacy/regressione/WOD esterni — restano **`OPEN-PARAMS`**, da NON inventare né implementare).
- **Separato e ancora aperto:** `E1-SF` (`resolveIntervalMovementForPersistence()` / `buildMetconMovementSemanticSnapshot()`).

---

## 5. Rischi architetturali principali

1. **Alto — Incompletezza combinatoria su `n = 5..6`** entro `budget = 64` e `RUNTIME_MAX_TUPLES = 2400` senza pruning anticipato e campionamento per `(f, c)`.
2. **Alto — Scarsità del catalogo `interval` temporizzato sotto D1-A** (`0` varianti funzionali con `'secondi'` senza `allowedFormats`).
3. **Medio — Disallineamento UX/adapter `OQ-3`** (`isPersistableToRoutine` vs `toMetconConfig()`).
4. **Medio — Regressività dei consumer legacy `cardioMovement`** se non migrati congiuntamente prima di abilitare `cardioMovements.length >= 2` in UI.
5. **Medio — Modifica non isolata a `intervalEngine.ts:374`** (`OQ-7`) e rischio falsi sblocchi D3 su storico legacy euristico (`OQ-8`).

---

## 6. Controlli di coerenza e verifiche ambiente

- **Coerenza incrociata:** verificata tra `ADR-M434-MCP-0`, `MCP-0-decision-matrix-and-roadmap.md` e `MCP-0-formalization-report.md` (nessuna contraddizione con le 22 invarianti, nessuna proposta spacciata per approvata, fasi non sovrapposte e distinte da `R5.3` e `E1-SF`).
- **Conferma `STRICT READ-ONLY`:** nessun file di codice, test, tipo, configurazione, catalogo, Backup V2 o UI è stato modificato.
- **Comandi eseguiti:** ispezioni read-only (`grep`, `sed`, `find`, `ls`) e `npx tsc --noEmit` (eseguito a chiusura; esito verificato in risposta finale).
- **Limitazioni ambiente:** `NO_GIT` (nessun diff Git disponibile), `NO_ESLINT_CONFIG` (`npm run lint` in `package.json` esegue `tsc --noEmit`, non ESLint).

---

## 7. `STOP`

La fase **`MCP-0`** è conclusa. **Nessuna implementazione delle fasi successive (`MCP-1` … `MCP-6`, `MCP-R4C`, `E1-SF`) è stata avviata.** Si attende revisione indipendente dell'Architect e autorizzazione esplicita dell'utente.

# MCP-2-A — Canonical Multi-Cardio Candidate Model & Search-Space Foundation

**Fase:** `MCP-2-A`  
**Repository:** `mrmontymc/diariopalestra`  
**Workspace:** `/app/applet`  
**Baseline di riferimento:** `MCP-0`, `MCP-1`, `MCP-1-R1`, `MCP-2`, `MCP-2-DA-R1` (`docs/adr/ADR-M434-MCP-2-multi-movement-decisions.md`)  
**Verdict:** **`MCP-2-A COMPLETED — READY FOR ARCHITECT REVIEW`**

---

## 1. Obiettivo e Perimetro Rispettato

`MCP-2-A` implementa esclusivamente la fondazione canonica multi-cardio nello spazio di ricerca METCON e il relativo allineamento strutturale in scorer e selector, mantenendo **invariato il comportamento operativo mono-cardio** in `generateRandomMetcon()` e in tutti i caller che non passano `targetCardioCount`.

### File applicativi modificati (strictly in scope)
1. `src/utils/metconSpaceGenerator.ts`
2. `src/utils/metconCompositionScorer.ts`
3. `src/utils/metconCompositionSelector.ts`

### File di test modificati (strictly in scope)
1. `src/tests/metconSpaceGenerator.test.ts`
2. `src/tests/metconCompositionScorer.test.ts`
3. `src/tests/metconCompositionSelector.test.ts`

### Documento creato
1. `docs/audit/MCP-2-A-canonical-multi-cardio-search-space-report.md`

### File vietati NON modificati
- `src/utils/metconGenerator.ts` (`generateRandomMetcon()` rimane strettamente mono-cardio)
- `src/utils/metconValidation.ts`
- `src/components/MetconGeneratorModal.tsx`
- `src/utils/metconTiming.ts`, `src/utils/intervalEngine.ts`, `src/utils/metconHardFilter.ts`
- `src/data/defaultVariants.ts`, `src/utils/backupService.ts`
- `src/tests/metconEngineIntegration.test.ts` e tutti gli altri file fuori perimetro

---

## 2. Modifiche Implementate

### 2.1 Modello canonico `CandidateTuple` (`src/utils/metconSpaceGenerator.ts`)
- `CandidateTuple` espone sempre:
  - `readonly functionals: readonly MetconCandidate[]` (ordinato ASCII per `variantId`)
  - `readonly cardios: readonly MetconCandidate[]` (sempre definito, `[]` se nessun cardio, ordinato ASCII per `variantId`)
  - `readonly cardio?: MetconCandidate` come **sola proiezione read-only di compatibilità** definita tramite getter non configurabile (`Object.defineProperty`) in `makeTuple()`: restituisce `cardios[0]` esclusivamente quando `cardios.length === 1`, e `undefined` quando `cardios.length === 0` oppure `cardios.length >= 2`.
- Eliminata qualsiasi seconda sorgente di verità indipendente: ogni tentativo di assegnazione diretta su `tuple.cardio` fallisce con `TypeError` in strict mode.

### 2.2 Ricerca singola partizione `(functionalCount, cardioCount)` (`src/utils/metconSpaceGenerator.ts`)
- Esteso `GenerateMetconSpaceParams` con `readonly targetCardioCount?: number` opzionale.
- Quando `targetCardioCount === undefined`, `generateCandidateSpaceWithDiagnostics()` e `computeMaxExplorationBudget()` preservano integralmente la semantica e le formule mono-cardio (`0` o `1` cardio) per tutti i caller esistenti (`metconGenerator.ts`, `generatePrunedCandidateTuples`, test esistenti).
- Quando `targetCardioCount !== undefined`:
  - Valida rigorosamente `targetFunctionalCount >= 0`, `targetCardioCount >= 0`, `allowZeroFunctionals` se `targetFunctionalCount === 0`, somma `> 0` e `<= METCON_MAX_TOTAL_MOVEMENTS` (`6`).
  - Valida compatibilità con `cardioPolicy` (`prohibited` incompatibile con `targetCardioCount > 0`, `required` incompatibile con `targetCardioCount === 0`) e disponibilità pool minimi senza alcun rilassamento silenzioso.
  - Esegue backtracking combinatorio deterministico per i movimenti cardio (`backtrackCardio`) con pruning immediato su `variantId` duplicati (intra-cardio e cross funzionali-cardio) e `redundancyGroup` (funzionali-cardio e cardio-cardio), ordinamento stratificato seedato e limiti `maxTuples` (`<= 2400`) e `maxExplorationBudget` (derivato combinatorialmente su `C(C, c)`).
- Aggiunti su `MetconSpaceGenerationDiagnostics` i campi additivi `requestInfeasible: boolean` e `infeasibleReason: MetconSpaceInfeasibleReason | null` per distinguere formalmente una richiesta irrealizzabile dall'esaurimento del budget di esplorazione (`explorationBudgetExhausted`).

### 2.3 Compatibilità multi-cardio nello scorer (`src/utils/metconCompositionScorer.ts`)
- Introdotto `getCanonicalCardios(tuple)` e aggiornato `getCanonicalMovements(tuple)` per includere tutti gli elementi di `cardios[]` in ordine canonico ASCII per `variantId`.
- Aggiornato `scoreProfileAffinity()` e `scoreComposition()` affinché `hasCardio` sia derivato da `cardios.length > 0`, mantenendo la valutazione binaria presenza/assenza secondo **DA-2** (nessun bonus automatico per `cardios.length >= 2`).
- Preservato il comportamento isolato sui soli `functionals` per `motorPattern` e `muscleDistribution`, e la valutazione completa di tutti i `cardios[]` in `candidateVariantIds`, `jointSpinalStress` e `contextSynergy`, con `totalScore: null` e assenza di coercizione `null -> 0`.
- **Nota di compatibilità:** `ScoreCompositionParams.tuple` accetta `ScorableCandidateTuple` (`CandidateTuple` canonico o shape compatibile opzionale) per preservare la compilazione di caller esterni fuori perimetro (`src/tests/metconEngineIntegration.test.ts:1995-2107`) senza modificare file fuori scope.

### 2.4 Validazione strutturale nel selector (`src/utils/metconCompositionSelector.ts`)
- Aggiornato il filtro `structurallyValid` in `selectScoredComposition()` per validare `tuple.cardios[]` come array canonico:
  - totale movimenti `functionals.length + cardios.length` compreso in `1..METCON_MAX_TOTAL_MOVEMENTS` (`6`);
  - ogni elemento di `functionals` con `isCardio === false` e ogni elemento di `cardios` con `isCardio === true`, con `variantId` distinti su tutta la tupla;
  - `allowCardioOnly: true` supporta tuple `0F + >=1C` (incluso multi-cardio) e continua a rifiutare tuple vuote o con movimenti non-cardio o `> 6` movimenti.
- Nessun partizionamento Pareto o selezione cross-partizione introdotto (rinviati a `MCP-2-B`).

---

## 3. Verifiche Eseguite

| Controllo | Comando esatto | Esito | Exit Code | Note |
|---|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | Superato | `0` | Zero errori su tutto il repository (incluso `metconEngineIntegration.test.ts` non modificato) |
| ESLint | — | Non eseguito | N/A | `NO_ESLINT_CONFIG` (nessun file `eslint*` / `.eslintrc*` presente nel repository) |
| Test mirati | `npx vitest run src/tests/metconSpaceGenerator.test.ts src/tests/metconCompositionScorer.test.ts src/tests/metconCompositionSelector.test.ts` | Superato (`3/3` file, `92/92` test) | `0` | Durata `2.86s` (`48` + `35` + `9` test) |
| Suite completa | `npm run test` | Superato (`85/85` file, `1264/1264` test) | `0` | Durata `294.37s`; inclusa non-regressione `metconGenerator`, `metconEngineIntegration`, `metconIntervalR4`, `backupService` |
| Build produzione + PWA | `npm run build` | Superato | `0` | Vite `v8.3.6` (`2.40s`), PWA `v2.0.0` `generateSW` (`20` precache entries, `dist/sw.js`, `dist/workbox-afac4cd2.js`) |
| Git status / diff | `ls -la .git` | Non disponibile | N/A | `NO_GIT` (directory `.git` assente nel workspace) |

---

## 4. Copertura Test Aggiunta

- `src/tests/metconSpaceGenerator.test.ts` (`5` nuovi test `MCP-2-A`, totale `48`): modello canonico `cardios[]` + getter read-only `cardio`, partizioni `6+0`, `5+1`, `4+2`, `3+3`, `0+2`, `0+3`, rifiuto `> 6` e `0+0`, unicità `variantId` e `redundancyGroup` funzionali-cardio e cardio-cardio, distinzione `requestInfeasible` vs `explorationBudgetExhausted`, nessun rilassamento silenzioso, determinismo/order-independence, cap `maxTuples`, preservazione mono-cardio quando `targetCardioCount` è omesso.
- `src/tests/metconCompositionScorer.test.ts` (`3` nuovi test `MCP-2-A` + aggiornamento literal `CandidateTuple`, totale `35`): inclusione di tutti i `cardios[]` in `candidateVariantIds`, `jointSpinalStress` e `contextSynergy`, isolamento di `motorPattern` e `muscleDistribution`, affinità binaria **DA-2** (`profileAffinity` identica per `1`, `2`, `3` cardio), metadati mancanti su cardio aggiuntivo (`partially_evaluable` / `score: null`), cardio-only multi-cardio, `totalScore === null`.
- `src/tests/metconCompositionSelector.test.ts` (`1` nuovo test `MCP-2-A` + aggiornamento literal `CandidateTuple`, totale `9`): validazione strutturale multi-cardio con e senza funzionali (`allowCardioOnly`), rifiuto di non-cardio/duplicati/`> 6`, conservazione 5 dimensioni Pareto e `totalScore === null`.

---

## 5. Stato di Accettazione e Prossimo Passo

- La fondazione multi-cardio nello spazio di ricerca è completa, deterministica, testata e compatibile con la pipeline mono-cardio esistente.
- Nessuna modifica è stata applicata a `metconGenerator.ts`, al validatore, alla UI, a `backupService.ts` o ai dataset WOD.
- Il lavoro si ferma qui in attesa di review prima di qualsiasi autorizzazione per `MCP-2-B`.

**`MCP-2-A COMPLETED — READY FOR ARCHITECT REVIEW`**

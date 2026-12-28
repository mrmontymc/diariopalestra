# MCP-2-A-R1 — Bounded Search, True Infeasibility Diagnostics & Cardio Pool Cardinality Fix

**Fase:** `MCP-2-A-R1`  
**Repository:** `mrmontymc/diariopalestra`  
**Workspace:** `/app/applet`  
**Modalità:** Implementazione controllata — correzione circoscritta  
**Verdict:** **`MCP-2-A-R1 COMPLETED — READY FOR ARCHITECT REVIEW`**

---

## 1. Descrizione dei Tre Problemi Individuati in `MCP-2-A`

1. **Possibilità di esplorazione multi-cardio senza limite (Correzione A):**  
   Quando `targetCardioCount` era specificato esplicitamente senza `options.maxTuples` né `options.maxExplorationSteps`, `maxTuplesBudget` rimaneva `null` e `computeMaxExplorationBudget()` restituiva `null`, consentendo una ricerca combinatoria illimitata. Inoltre, un valore `options.maxTuples > 2400` non veniva contenuto al tetto `RUNTIME_MAX_TUPLES = 2400`.
2. **Mancata diagnosi di infattibilità reale a ricerca completata (Correzione B):**  
   Se la ricerca completava l'esplorazione dell'intero pool valido con `0` tuple emesse a causa di conflitti `redundancyGroup` (funzionale-cardio o cardio-cardio) o incompatibilità strutturali, le diagnostiche finali impostavano sempre `requestInfeasible: false` e `infeasibleReason: null`.
3. **Falsa insufficienza cardio con `maxCardioPoolSize < targetCardioCount` (Correzione C):**  
   A differenza di `maxFunctionalPoolSize` (che adottava `Math.max(targetFunctionalCount, options.maxFunctionalPoolSize)`), `maxCrPool` utilizzava `options.maxCardioPoolSize` senza garantire `>= targetCardioCount`. Di conseguenza, un `maxCardioPoolSize` inferiore a `targetCardioCount` su un pool valido sufficiente troncava `searchOrderCardio` e produceva una falsa diagnosi `insufficient_cardio_candidates`. Inoltre, un sotto-pool ristretto da cap configurato che produceva `0` tuple non deve classificare come impossibile l'intero pool valido originale.

---

## 2. Soluzione Implementata (`src/utils/metconSpaceGenerator.ts`)

### 2.1 Correzione A — Ricerca multi-cardio sempre limitata (`<= 2400`)
- Introdotta la costante esportata `METCON_SPACE_MAX_TUPLES = 2400 as const`.
- Nel percorso multi-cardio (`targetCardioCount !== undefined`):
  - `maxTuplesBudget` è sempre finito e limitato tramite `Math.min(parsedPositiveMaxTuples ?? METCON_SPACE_MAX_TUPLES, METCON_SPACE_MAX_TUPLES)`, impedendo di superare `2400` anche quando `maxTuples` è omesso, non valido o superiore a `2400`.
  - In `computeMaxExplorationBudget()`, quando `targetCardioCount !== undefined` (e `explicitMaxExplorationSteps` non è fornito), `effectiveT` è sempre limitato a `[1..2400]` con default `2400` anche su chiamate dirette con `maxTuplesBudget: null`.
  - Quando `options.maxExplorationSteps` è specificato, viene rispettato come `maxExplorationBudget` tramite l'unico meccanismo di arresto (`consumeExplorationStep()`), senza creare budget paralleli.
- Il percorso legacy mono-cardio (`targetCardioCount === undefined`) conserva invariato il comportamento precedente (inclusi `maxTuplesBudget: null` e `maxExplorationBudget: null` quando non richiesti).
- Nessuna modifica al budget globale di validazione `64` in `metconGenerator.ts`.

### 2.2 Correzione B — Diagnostica reale dell'infattibilità
- Aggiunto `'no_compatible_combination'` a `MetconSpaceInfeasibleReason`.
- Al termine della DFS (`backtrack(0)`):
  - **Caso 1 (richiesta realmente impossibile):** se `resultTuples.length === 0 && !stoppedEarly && !hasFnPoolCap && !hasCrPoolCap`, la ricerca ha esplorato integralmente i pool validi senza trovare alcuna combinazione compatibile -> `requestInfeasible = true`, `infeasibleReason = 'no_compatible_combination'`, `explorationBudgetExhausted = false`.
  - **Caso 2 (ricerca interrotta per budget):** se `explorationBudgetExhausted` (o `stoppedEarly`) è `true` con `0` tuple -> `requestInfeasible = false`, `infeasibleReason = null`, `explorationBudgetExhausted = true`.
  - **Caso 3 (risultati validi):** se `resultTuples.length > 0` -> `requestInfeasible = false`, `infeasibleReason = null`, preservando `tupleBudgetExhausted` ed `explorationBudgetExhausted`.

### 2.3 Correzione C — Coerenza `maxCardioPoolSize` e distinzione pool cap vs insufficienza reale
- Allineato `maxCrPool` a `maxFnPool` quando `targetCardioCount !== undefined`:
  `targetCardioCount !== undefined ? Math.max(targetCardioCount, options.maxCardioPoolSize) : options.maxCardioPoolSize`.
- Se il pool valido dopo i filtri hard ha meno di `targetCardioCount` candidati (`validCardioAll.length < targetCardioCount`), la richiesta fallisce esplicitamente prima del bounding con `requestInfeasible: true, infeasibleReason: 'insufficient_cardio_candidates'` senza ridurre silenziosamente `targetCardioCount`.
- Se il pool valido dopo i filtri hard è sufficiente (`>= targetCardioCount`), `searchOrderCardio` dispone di almeno `targetCardioCount` candidati mantenendo attivi filtri hard, unicità `variantId` e vincoli `redundancyGroup`.
- Quando un cap sul pool di ricerca (`hasFnPoolCap || hasCrPoolCap`) restringe i candidati esplorati rispetto al pool valido originale e il sotto-pool restituisce `0` tuple senza `stoppedEarly`, la richiesta non viene classificata falsamente come impossibile sull'intero pool originale (`requestInfeasible: false, infeasibleReason: null`).

---

## 3. Comportamento Prima / Dopo

| Scenario | Prima (`MCP-2-A`) | Dopo (`MCP-2-A-R1`) |
|---|---|---|
| `targetCardioCount` esplicito senza `maxTuples` / `maxExplorationSteps` | `maxTuplesBudget = null`, `maxExplorationBudget = null` (ricerca potenzialmente illimitata) | `maxTuplesBudget = 2400`, `maxExplorationBudget` finito derivato |
| `targetCardioCount` esplicito con `maxTuples = 5000` | Accettava `5000` oltre `2400` | Contenuto a `2400` (`maxTuplesBudget = 2400`, `tuples.length <= 2400`) |
| Ricerca completa con `0` tuple per conflitti `redundancyGroup` | `requestInfeasible: false`, `infeasibleReason: null` | `requestInfeasible: true`, `infeasibleReason: 'no_compatible_combination'`, `explorationBudgetExhausted: false` |
| Ricerca interrotta per `maxExplorationSteps` / budget con `0` tuple | `requestInfeasible: false`, `explorationBudgetExhausted: true` | Invariato (`requestInfeasible: false`, `infeasibleReason: null`, `explorationBudgetExhausted: true`) |
| `maxCardioPoolSize: 2` con `targetCardioCount: 3` e `5` cardio validi | Troncava `searchOrderCardio` a `2` -> falsa `insufficient_cardio_candidates` | Espande `maxCrPool` a `3`, esplora ed emette tuple valide `3C` |
| `maxCardioPoolSize: 2` con `targetCardioCount: 3` e solo `2` cardio validi post hard-filter | `insufficient_cardio_candidates` | `requestInfeasible: true`, `infeasibleReason: 'insufficient_cardio_candidates'` |
| `targetCardioCount` omesso (mono-cardio legacy) | Comportamento legacy | Strettamente invariato |

---

## 4. Test Aggiunti (`src/tests/metconSpaceGenerator.test.ts`)

Aggiunta la suite `MCP-2-A-R1 — Bounded Multi-Cardio Search, True Infeasibility Diagnostics & Cardio Pool Cap Fix` con 5 nuovi test (`A1`, `A2`, `B1`, `B2`, `C`), portando il file a `53` test complessivi:
- **`A1`**: verifica limite automatico a `2400` tuple e `maxExplorationBudget` finito su ricerca multi-cardio senza `maxTuples`/`maxExplorationSteps`, oltre alla chiamata diretta a `computeMaxExplorationBudget` con `maxTuplesBudget: null`.
- **`A2`**: verifica contenimento di `maxTuples = 5000` a `2400`, rispetto di `maxExplorationSteps = 35` senza budget paralleli, e preservazione del percorso legacy mono-cardio quando `targetCardioCount` è omesso.
- **`B1` (Caso 1)**: verifica `requestInfeasible: true`, `infeasibleReason: 'no_compatible_combination'`, `explorationBudgetExhausted: false` su conflitto totale `redundancyGroup` funzionale-cardio e su conflitto totale `redundancyGroup` cardio-cardio.
- **`B2` (Caso 2 & Caso 3)**: verifica che l'interruzione per budget (`0` tuple) mantenga `requestInfeasible: false, infeasibleReason: null, explorationBudgetExhausted: true` e che risultati validi (`> 0` tuple con stop per budget) mantengano `requestInfeasible: false, infeasibleReason: null`.
- **`C`**: verifica espansione sicura di `maxCardioPoolSize < targetCardioCount` su pool valido sufficiente (`5 >= 3`), insufficienza reale dopo esclusione hard attrezzatura (`skierg`), assenza di riduzione silenziosa e non-falsa-infattibilità quando il pool esplorato è ristretto da cap.

---

## 5. Risultati delle Verifiche

| Controllo | Comando esatto | Esito | Exit Code | Note |
|---|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | Superato | `0` | Zero errori sull'intero codebase |
| ESLint | — | Non eseguito | N/A | `NO_ESLINT_CONFIG` (nessun file `eslint*` / `.eslintrc*` presente nel repository) |
| Test mirati | `npx vitest run src/tests/metconSpaceGenerator.test.ts` | Superato (`1/1` file, `53/53` test) | `0` | Durata `1.71s` |
| Suite completa | `npm run test` | Superato (`85/85` file, `1269/1269` test) | `0` | Durata `295.03s` |
| Build produzione + PWA | `npm run build` | Superato | `0` | Vite `v8.3.6` (`2.90s`), PWA `v2.0.0` `generateSW` (`20` precache entries, `dist/sw.js`, `dist/workbox-afac4cd2.js`) |
| Git status / diff | — | Non disponibile | N/A | `NO_GIT` (`.git` assente nell'ambiente) |

---

## 6. Conferma Perimetro e Problemi Residui

- **Perimetro rigorosamente rispettato:** modificati esclusivamente `src/utils/metconSpaceGenerator.ts`, `src/tests/metconSpaceGenerator.test.ts` e il presente report `docs/audit/MCP-2-A-R1-search-diagnostics-correction-report.md`.
- Nessuna modifica a `metconCompositionScorer.ts`, `metconCompositionSelector.ts`, `metconGenerator.ts`, `metconValidation.ts`, UI, persistenza/Backup V2, catalogo, WOD predefiniti, runtime R4 o gestione durata.
- Nessun inizio di `MCP-2-B`.
- **Problemi residui:** nessuno noto dentro il perimetro `MCP-2-A-R1`. Resta confermato il vincolo già noto: se un chiamante imposta manualmente `maxFunctionalPoolSize` o `maxCardioPoolSize` più piccoli del pool valido disponibile e tale sotto-pool non produce tuple entro la fine dell'esplorazione, il generatore non può dimostrare l'impossibilità globale sui candidati esclusi dal cap e lascia `requestInfeasible: false`.

**`MCP-2-A-R1 COMPLETED — READY FOR ARCHITECT REVIEW`**

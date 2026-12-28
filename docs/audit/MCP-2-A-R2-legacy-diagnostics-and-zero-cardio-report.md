# MCP-2-A-R2 — Preserve Legacy Diagnostics & Correct Zero-Cardio Infeasibility Detection

**Fase:** `MCP-2-A-R2`  
**Repository:** `mrmontymc/diariopalestra`  
**Workspace:** `/app/applet`  
**Modalità:** Implementazione controllata — correzione circoscritta  
**Verdict:** **`MCP-2-A-R2 COMPLETED — READY FOR ARCHITECT REVIEW`**

---

## 1. Descrizione dei Due Problemi Individuati in `MCP-2-A-R1`

1. **Modifica collaterale della diagnostica legacy mono-cardio (Correzione A):**  
   In `generateCandidateSpaceWithDiagnostics()` (`src/utils/metconSpaceGenerator.ts`), `isTrueInfeasibleCombination` non verificava che la richiesta fosse in modalità multi-cardio esplicita (`targetCardioCount !== undefined`). Di conseguenza, quando sul percorso legacy mono-cardio (`targetCardioCount === undefined`) la ricerca completava l'esplorazione senza emettere tuple (ad esempio per conflitti di `redundancyGroup`), veniva attivata la nuova diagnosi `requestInfeasible: true` / `infeasibleReason: 'no_compatible_combination'`, alterando il contratto diagnostico legacy precedente.
2. **Blocco della diagnosi di infattibilità quando `targetCardioCount === 0` e `hasCrPoolCap === true` (Correzione B):**  
   Quando `targetCardioCount === 0`, il pool cardio non partecipa alla composizione della tupla (`emitTuplesAtLeaf` emette esclusivamente `[...functionals], []`). Tuttavia `hasCrPoolCap` risultava `true` ogniqualvolta `validCardioAll.length > options.maxCardioPoolSize`, impedendo a `!hasCrPoolCap` di dichiarare `'no_compatible_combination'` anche quando la ricerca aveva esplorato integralmente tutte le combinazioni funzionali senza trovare alcuna tupla compatibile.

---

## 2. Soluzione Implementata (`src/utils/metconSpaceGenerator.ts`)

Aggiornata esclusivamente la condizione `isTrueInfeasibleCombination` al termine di `backtrack(0)`:

```ts
  const isTrueInfeasibleCombination =
    targetCardioCount !== undefined &&
    resultTuples.length === 0 &&
    !stoppedEarly &&
    !hasFnPoolCap &&
    !(targetCardioCount > 0 && hasCrPoolCap);
```

### Effetti verificati
- **Correzione A (`targetCardioCount === undefined`):** `isTrueInfeasibleCombination` è sempre `false`. Il percorso legacy mono-cardio conserva integralmente il comportamento diagnostico precedente (`requestInfeasible: false`, `infeasibleReason: null` al termine dell'esplorazione senza risultati), senza alterare generazione tuple, budget o selezione cardio.
- **Correzione B (`targetCardioCount === 0`):** `targetCardioCount > 0` è `false`, quindi `hasCrPoolCap` non blocca la diagnosi `'no_compatible_combination'` quando la ricerca multi-cardio completa l'esplorazione dei movimenti funzionali senza produrre tuple compatibili (`resultTuples.length === 0 && !stoppedEarly && !hasFnPoolCap`). Un eventuale `hasFnPoolCap` continua invece a impedire una falsa diagnosi globale sui funzionali.
- **Caso `targetCardioCount > 0`:** la condizione `!(targetCardioCount > 0 && hasCrPoolCap)` coincide con `!hasCrPoolCap`, lasciando invariata la gestione dei cap quando i movimenti richiesti includono cardio.

---

## 3. Test Aggiunti (`src/tests/metconSpaceGenerator.test.ts`)

Aggiunta la suite `MCP-2-A-R2 — Preserve Legacy Diagnostics & Zero-Cardio Infeasibility Detection` con 2 nuovi test (`A`, `B`), portando il file a `55` test complessivi:

- **`A` (Correzione A — diagnostica legacy mono-cardio):**
  1. Pool funzionale numericamente sufficiente ma con conflitto totale di `redundancyGroup` (`targetCardioCount` omesso) -> `tuples: []`, `requestInfeasible: false`, `infeasibleReason: null`, `explorationBudgetExhausted: false`.
  2. Pool funzionale compatibile + `cardioPolicy: 'required'` con tutti i cardio in conflitto `redundancyGroup` rispetto al funzionale (`targetCardioCount` omesso) -> `tuples: []`, `requestInfeasible: false`, `infeasibleReason: null`, `explorationBudgetExhausted: false`.
  3. Verifica di controllo che la generazione legacy mono-cardio su pool compatibili resti invariata (`9` tuple su `C(3,2) * (2 + 1)`).
- **`B` (Correzione B — richiesta esplicita zero cardio):**
  1. Richiesta con `targetCardioCount: 0`, funzionali numericamente sufficienti (`4`) in conflitto totale `redundancyGroup`, e pool cardio valido (`5`) più ampio di `maxCardioPoolSize: 2` -> `tuples: []`, `boundedCardioPoolCount: 2`, `explorationBudgetExhausted: false`, `stoppedEarly: false`, `requestInfeasible: true`, `infeasibleReason: 'no_compatible_combination'`.
  2. Controlli aggiuntivi: generazione `0C` valida con funzionali compatibili nonostante `maxCardioPoolSize: 2`; `hasFnPoolCap` con `targetCardioCount: 0` non produce falsa infattibilità globale; `targetCardioCount > 0` con `hasCrPoolCap` conserva invariato il comportamento sui cap.

---

## 4. Elenco Esatto File Modificati e Creati

### File modificati
1. `src/utils/metconSpaceGenerator.ts`
2. `src/tests/metconSpaceGenerator.test.ts`

### File creati
3. `docs/audit/MCP-2-A-R2-legacy-diagnostics-and-zero-cardio-report.md`

Nessun altro file è stato modificato, creato o eliminato.

---

## 5. Risultati delle Verifiche

| Controllo | Comando esatto | Esito | Exit Code | Note |
|---|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | Superato | `0` | Zero errori sull'intero codebase |
| ESLint | — | Non eseguito | N/A | `NO_ESLINT_CONFIG` (nessun file di configurazione ESLint presente nel repository) |
| Test mirati | `npx vitest run src/tests/metconSpaceGenerator.test.ts` | Superato (`1/1` file, `55/55` test) | `0` | Durata `1.71s` |
| Suite completa | `npm run test` | Superato (`85/85` file, `1271/1271` test) | `0` | Durata `291.27s` |
| Build produzione + PWA | `npm run build` | Superato | `0` | Vite `v8.3.6` (`1.98s`), PWA `v2.0.0` `generateSW` (`20` precache entries, `dist/sw.js`, `dist/workbox-afac4cd2.js`) |
| Git status / diff | — | Non disponibile | N/A | `NO_GIT` (`.git` assente nell'ambiente) |

---

## 6. Invarianti Preservate e Problemi Residui

- Preservati `METCON_SPACE_MAX_TUPLES = 2400`, budget globale di validazione `64`, `maxExplorationSteps`, distinzione `requestInfeasible` / `explorationBudgetExhausted`, gestione cap per `targetCardioCount > 0`, modello canonico `cardios[]`, proiezione `cardio`, vincoli `variantId` e `redundancyGroup`, determinismo e compatibilità mono-cardio.
- Scorer, selector, `metconGenerator.ts`, `metconValidation.ts`, UI, catalogo, persistenza, Backup V2 e runtime R4 non modificati; `MCP-2-B` non iniziato.
- **Problemi residui:** nessuno noto nel perimetro `MCP-2-A-R2`.

**`MCP-2-A-R2 COMPLETED — READY FOR ARCHITECT REVIEW`**

# Report di Implementazione — Fase MCP-1-R1
## Correzione validazione cardinalità adattiva nei formati legacy

**Repository:** `mrmontymc/diariopalestra`  
**Workspace:** `/app/applet`  
**Fase:** `MCP-1-R1` — Legacy Adaptive Cardinality Validation Fix  
**Modalità:** CONTROLLED IMPLEMENTATION  
**Verdetto:** **MCP-1-R1 COMPLETED**

---

## 1. Difetto iniziale

Durante la revisione indipendente di `MCP-1` è emerso che `normalizeMetconGenerationRequest()` in `src/utils/metconProfiles.ts` accettava richieste come:

```ts
{
  preferredFormat: 'amrap',
  cardioCount: 6,
}
```

(o `cardioCount: 5` con `functionalCount` omesso/adattivo) su formati legacy, `'random'`, `preferredFormat` omesso (`undefined` → `null`) o `preferredFormat: null`.

---

## 2. Causa tecnica

In `src/utils/metconProfiles.ts`:

1. `isIntervalRequest` e la soglia minima `2` per i formati non-`interval` venivano calcolati e applicati soltanto all'interno del ramo `if (req.functionalCount !== undefined)`.
2. Il controllo del tetto combinato (`functionalCount + cardioCount > METCON_MAX_TOTAL_MOVEMENTS`) veniva eseguito soltanto quando **entrambi** i campi erano non-`null`.
3. Di conseguenza, con `functionalCount` adattivo (`undefined` → `null`), non venivano riservati i 2 slot minimi dei movimenti funzionali richiesti per i formati diversi da `'interval'`.

---

## 3. Regola correttiva implementata

In `src/utils/metconProfiles.ts` (`normalizeMetconGenerationRequest()`, linee 652–722):

- Hoisting di `isIntervalRequest = preferredFormat === 'interval'` e `minFunctionalCount = isIntervalRequest ? 0 : 2` sopra la normalizzazione di `functionalCount`.
- Quando `req.functionalCount !== undefined`: preservata la regola esistente (`normalizedCount >= minFunctionalCount`, ossia `0..6` per `'interval'` e `2..6` per tutti gli altri formati).
- Aggiunto ramo `else if` subito dopo il controllo somma esplicita:
  ```ts
  else if (
    !isIntervalRequest &&
    req.functionalCount === undefined &&
    cardioCount !== null &&
    minFunctionalCount + cardioCount > METCON_MAX_TOTAL_MOVEMENTS
  )
  ```
  che emette la diagnostica strutturata esistente `{ code: 'invalid_movement_count', severity: 'error', field: 'cardioCount', ... }` quando `cardioCount` è `5` o `6` con `functionalCount` adattivo e formato non-`'interval'`.

Dettagli comportamentali garantiti:
- **Legacy (`amrap`, `for_time`, `emom`, `rounds_cap`, `tabata`, `free`):** con `functionalCount` adattivo, `cardioCount <= 4` accettato; `cardioCount` `5` o `6` rifiutato. Con `functionalCount` esplicito, `2/4` e `3/3` accettati; `2/5` rifiutato.
- **`preferredFormat: 'random'`, omesso (`undefined` → `null`) o `null`:** `isIntervalRequest` è `false`, quindi `cardioCount` `5` o `6` con `functionalCount` adattivo viene rifiutato (`preferredFormat: null` continua inoltre a emettere `invalid_format`).
- **`preferredFormat: 'interval'`:** `minFunctionalCount = 0`, quindi `cardioCount` `5` o `6` adattivo, `0/6` e `1/5` sono accettati; le combinazioni con somma `> 6` (es. `2/5`) sono rifiutate.
- **Assenza di errori secondari spuri:** se `req.functionalCount` è esplicitamente valorizzato ma invalido (es. `7`), la condizione `req.functionalCount === undefined` evita una diagnostica secondaria spuria su `cardioCount`.
- **`deriveRequestedCardinalityBounds()`:** **non modificato** (resta un helper matematico puro su `{ functionalCount, cardioCount }`, indipendente da `preferredFormat`, senza alcuna incoerenza dimostrata nei test).
- Nessuna modifica a persistenza, `totalMovementCount`, `null` vs `0`, default legacy `2|3`, pool `[9..15]`, durata iniziale `35`, regole D1-A, catalogo, scoring, Pareto, fallback o budget.

---

## 4. File modificati

| File | Tipologia | Motivazione |
|---|---|---|
| `src/utils/metconProfiles.ts` | Modificato | Hoisting di `isIntervalRequest`/`minFunctionalCount` e validazione riserva minima di 2 movimenti funzionali con `functionalCount` adattivo su formati non-`'interval'`. |
| `src/tests/metconProfiles.test.ts` | Modificato | Aggiunta suite `MCP-1-R1 — Validazione cardinalità adattiva nei formati legacy` (4 nuovi test: sezioni A, B, C + caso limite diagnostica secondaria). |
| `docs/audit/MCP-1-R1-legacy-adaptive-cardinality-fix-report.md` | Creato | Report conclusivo MCP-1-R1. |

**Nessun altro file creato, modificato o eliminato.**

---

## 5. Test aggiunti (`src/tests/metconProfiles.test.ts`)

Blocco `describe('MCP-1-R1 — Validazione cardinalità adattiva nei formati legacy')` (4 test, suite totale file: **24 test**):

1. **A. Formati legacy (`amrap`, `for_time`, `emom`, `rounds_cap`, `tabata`, `free`):** verifica `cardioCount: 4` accettato (`functionalCount: null`), `cardioCount: 5` e `6` rifiutati (`invalid_movement_count` su `cardioCount`), `amrap 2/4` e `3/3` accettati, `amrap 2/5` rifiutato.
2. **B. Formati non specificati (omesso, `'random'`, `null`):** verifica omesso con `cardioCount: 4` accettato; omesso, `'random'` e `null` con `cardioCount: 5` e `6` rifiutati (`null` emette sia `invalid_format` sia `invalid_movement_count`).
3. **C. `INTERVAL`:** verifica `cardioCount: 5` e `6` adattivi accettati, `0/6` e `1/5` accettati, `2/5` rifiutato.
4. **Caso limite:** verifica assenza di diagnostica secondaria spuria su `cardioCount` quando `functionalCount` esplicito è invalido (`7`).

Tutti i 20 test preesistenti (inclusa l'intera regressione `MCP-1`: `null` vs `0`, richieste parziali, somma `<= 6`, rifiuto frazionari/negativi/`> 6`) restano verdi senza modifiche.

---

## 6. Risultati delle verifiche

| Controllo | Comando esatto | Exit code | Risultato | Durata | Note / Warning |
|---|---|---|---|---|---|
| Test mirati | `npx vitest run src/tests/metconProfiles.test.ts` | `0` | **1/1 file, 24/24 test superati** | `1.48s` | Nessun errore. |
| TypeScript | `npx tsc --noEmit` | `0` | Nessun errore | ~10s | Nessun output. |
| ESLint | *(non configurato)* | n/a | **`NO_ESLINT_CONFIG`** | n/a | Nessuna config ESLint nel repository; non eseguito né dichiarato superato. |
| Suite completa | `npm run test` (`vitest run`) | `0` | **85/85 file, 1255/1255 test superati** | `292.68s` | +4 test rispetto a MCP-1 (`1251` → `1255`). Parte iniziale dello stdout troncata (`<truncated 39905 bytes>`); riepilogo finale integro. |
| Build di produzione + PWA | `npm run build` (`vite build`) | `0` | `1952 modules transformed`, bundle generato | `2.71s` | PWA v2.0.0 `generateSW`, precache `20 entries (3083.95 KiB)`, generati `dist/sw.js` e `dist/workbox-afac4cd2.js`. Warning non bloccanti: `__dirname` in `vite.config.ts:89:27` e chunk `dist/assets/index-BTgwYO99.js` > 500 kB (`2,584.25 kB`). |
| Git | *(non presente)* | n/a | **`NO_GIT`** | n/a | Directory `.git` assente; diff Git non ispezionabile. |

---

## 7. Conferma perimetro

Confermo che **nessun file fuori perimetro** è stato modificato: non sono stati toccati `metconGenerator.ts`, `metconSpaceGenerator.ts`, `intervalEngine.ts`, composizione tuple, multi-cardio, scoring/Pareto, fallback, durata effettiva di generazione, persistenza Backup V2 o UI. Non è stata avviata `MCP-2`.

---

## 8. Eventuali anomalie residue

- Nessuna anomalia introdotta o aperta da `MCP-1-R1`.
- **Nota concettuale non bloccante:** `deriveRequestedCardinalityBounds()` resta un helper puramente matematico basato sui soli conteggi (`functionalCount`, `cardioCount`) senza parametro `preferredFormat`. Nelle fasi successive (`MCP-2`/`MCP-3`), quando il generatore consumerà la cardinalità adattiva, dovrà continuare a rispettare il minimo di `2` movimenti funzionali nei formati non-`interval` già garantito qui in fase di validazione richiesta.
- Limitazioni ambientali preesistenti: `NO_GIT`, `NO_ESLINT_CONFIG`, nessuna verifica manuale browser/dispositivo.

**Verdetto: `MCP-1-R1 COMPLETED`**

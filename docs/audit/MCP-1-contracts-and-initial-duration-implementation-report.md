# Report di Implementazione — Fase MCP-1
## Cardinality Request Contracts & Initial Duration Policy

**Repository:** `mrmontymc/diariopalestra`  
**Workspace:** `/app/applet`  
**Fase:** `MCP-1`  
**Modalità:** CONTROLLED IMPLEMENTATION — STRICT FILE SCOPE  
**Baseline architetturale:** `MCP-0` (accettata dopo revisione indipendente)  
**Verdetto:** **MCP-1 COMPLETED**

---

## 1. Stato iniziale dei contratti

Prima delle modifiche MCP-1:

- `src/types/metconEngine.ts`:
  - `MetconGenerationRequest` esponeva `functionalCount` con dominio limitato ai soli preset legacy e **non** esponeva `cardioCount`.
  - `NormalizedMetconGenerationRequest` esponeva `functionalCount` senza `cardioCount`.
- `src/utils/metconProfiles.ts`:
  - `normalizeMetconGenerationRequest()` non prevedeva un tetto canonico condiviso `6`, né validazione di `cardioCount`, né controllo della somma `functionalCount + cardioCount <= 6`, né helper puri derivati per i bound adattivi/espliciti.
  - Il vincolo minimo legacy (`>= 2` per formati non-`interval`; `0..` consentito per `interval`) era già verificato dai test esistenti (`src/tests/metconIntervalPipeline.test.ts`).
- `src/utils/metconDurationPolicy.ts`:
  - Esponeva `METCON_DEFAULT_RANDOM_DURATION_POOL_MIN` (`[9, 10, 11, 12, 13, 14, 15]`), `validateRequestedDurationMin()` (solo controllo numero finito `> 0`, nessun clamp globale), `resolveDefaultRandomDurationMin()` e `evaluateProtocolDurationContract()`.
  - Non esponeva alcuna costante o helper puro per la durata massima iniziale di 35 minuti del blocco METCON in assenza di storico affidabile.
- `src/tests/metconProfiles.test.ts`:
  - Conteneva alla riga 273 (precedentemente 270) un fixture negativo con `functionalCount: 4 as never`, incompatibile con l'ampliamento del dominio `0..6`.

---

## 2. File modificati

Modificati esclusivamente i **5 file autorizzati** + il presente report:

| File | Tipologia | Motivazione |
|---|---|---|
| `src/types/metconEngine.ts` | Modificato | Introduzione tipo `MetconMovementCountValue` (`0 \| 1 \| 2 \| 3 \| 4 \| 5 \| 6`), estensione di `functionalCount` e aggiunta di `cardioCount` nei contratti di richiesta e normalizzazione. |
| `src/utils/metconProfiles.ts` | Modificato | Costante `METCON_MAX_TOTAL_MOVEMENTS = 6`, validazione `functionalCount` / `cardioCount` / somma `<= 6`, preservazione minimi per formato, normalizzazione `-0 → +0`, helper puri `deriveRequestedCardinalityBounds()` e `deriveExplicitTotalMovementCount()`. |
| `src/utils/metconDurationPolicy.ts` | Modificato | Aggiunta `METCON_INITIAL_MAX_DURATION_MIN = 35` e helper puro `resolveInitialMaxMetconDurationMin()` senza alterare `validateRequestedDurationMin()` né il pool random `[9..15]`. |
| `src/tests/metconProfiles.test.ts` | Modificato | Aggiornato fixture invalido (`4` → `7`) e aggiunta suite `MCP-1 — Contratti puri di cardinalità (functionalCount + cardioCount <= 6)`. |
| `src/tests/metconDurationPolicy.test.ts` | Modificato | Aggiunta suite `5. MCP-1 — Policy durata iniziale METCON (35 minuti, pura, senza clamp)`. |
| `docs/audit/MCP-1-contracts-and-initial-duration-implementation-report.md` | Creato | Report finale di fase MCP-1. |

**Nessun altro file creato, modificato o eliminato.**

---

## 3. Modifiche ai tipi di richiesta (`src/types/metconEngine.ts`)

1. Nuovo tipo esportato (linee 208):
   ```ts
   export type MetconMovementCountValue = 0 | 1 | 2 | 3 | 4 | 5 | 6;
   ```
   Rappresenta un dominio intero di tetto massimo (`0..6`), non un target, preset o default.

2. `MetconGenerationRequest` (linee 210–229):
   - `readonly functionalCount?: MetconMovementCountValue;`
   - `readonly cardioCount?: MetconMovementCountValue;`

3. `NormalizedMetconGenerationRequest` (linee 231–263):
   - `readonly functionalCount: MetconMovementCountValue | null;` (`null` = non specificato/adattivo, `0` = zero esplicito).
   - `readonly cardioCount: MetconMovementCountValue | null;` (`null` = non specificato/adattivo, `0` = zero esplicito).
   - **Nessuna** proprietà indipendente `totalMovementCount`.
   - **Nessun** oggetto duplicato `requestedCardinality`.

---

## 4. Regole di normalizzazione introdotte (`src/utils/metconProfiles.ts`)

- **Costante canonica (linea 143):** `export const METCON_MAX_TOTAL_MOVEMENTS = 6 as const;`
- **Tipi di supporto esportati (linee 145–154):**
  - `MetconComponentCardinalityBound`: `{ mode: 'explicit' | 'adaptive'; exact: MetconMovementCountValue | null; maxAllowed: MetconMovementCountValue }`
  - `MetconRequestedCardinalityBounds`: `{ functional: MetconComponentCardinalityBound; cardio: MetconComponentCardinalityBound }`
- **Validazione atomica (`isValidMovementCountValue`, linee 156–163):** accetta esclusivamente `typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= METCON_MAX_TOTAL_MOVEMENTS`. Rifiuta negativi, decimali, `> 6`, `NaN`, `±Infinity`, stringhe, `null`, booleani e oggetti.
- **Normalizzazione `functionalCount` (linee 654–681):**
  - `undefined` → `null` (adattivo).
  - `-0` normalizzato esplicitamente a `+0` (`rawCount === 0 ? 0 : rawCount`).
  - Se `preferredFormat === 'interval'`: ammessi interi `0..6`.
  - Altrimenti (formati legacy, `random`, `undefined`): preservato il minimo legacy `>= 2` (ammessi interi `2..6`); `0` e `1` emettono diagnostica `error` con codice `'invalid_movement_count'` su `field: 'functionalCount'`.
- **Normalizzazione `cardioCount` (linee 684–697):**
  - `undefined` → `null` (adattivo, **nessun default implicito `1`**).
  - Ammessi interi `0..6`; `-0` normalizzato a `+0`.
  - Valori non validi emettono diagnostica `error` con codice `'invalid_movement_count'` su `field: 'cardioCount'`.
- **Controllo tetto combinato (linee 700–712):**
  - Quando sia `functionalCount !== null` sia `cardioCount !== null` e `functionalCount + cardioCount > 6`, viene emessa una diagnostica `error` con codice `'invalid_movement_count'` su `field: 'cardioCount'` riportando somma e limite `6`.
- **Output immutabile (linee 844–875):** `cardioCount` incluso nell'oggetto `normalized` sottoposto a `deepFreeze()`, privo di `totalMovementCount`.
- **Helper puri derivati:**
  - `deriveRequestedCardinalityBounds(cardinality)` (linee 170–199): restituisce bound profondamente congelati (`deepFreeze`) con `mode`, `exact` e `maxAllowed` calcolati dinamicamente da `METCON_MAX_TOTAL_MOVEMENTS`.
  - `deriveExplicitTotalMovementCount(cardinality)` (linee 205–212): restituisce `functionalCount + cardioCount` **solo** se entrambi non sono `null`, altrimenti `null` (nessuna coercizione `null → 0`).

---

## 5. Gestione delle richieste parzialmente esplicite

| `functionalCount` | `cardioCount` | Formato | Esito normalizzazione | `functional` bound | `cardio` bound | `deriveExplicitTotalMovementCount` |
|---|---|---|---|---|---|---|
| `undefined` | `undefined` | qualsiasi | `ok: true` (`null`, `null`) | `{ adaptive, null, 6 }` | `{ adaptive, null, 6 }` | `null` |
| `4` | `undefined` | qualsiasi | `ok: true` (`4`, `null`) | `{ explicit, 4, 4 }` | `{ adaptive, null, 2 }` | `null` |
| `undefined` | `2` | qualsiasi | `ok: true` (`null`, `2`) | `{ adaptive, null, 4 }` | `{ explicit, 2, 2 }` | `null` |
| `4` | `2` | qualsiasi | `ok: true` (`4`, `2`) | `{ explicit, 4, 4 }` | `{ explicit, 2, 2 }` | `6` |
| `5` | `2` | qualsiasi | `ok: false` (`invalid_movement_count`, `cardioCount`) | n/a | n/a | n/a |
| `0` | `6` | `'interval'` | `ok: true` (`0`, `6`) | `{ explicit, 0, 0 }` | `{ explicit, 6, 6 }` | `6` |
| `0` | `6` | non-`'interval'` (es. `'amrap'`) | `ok: false` (`invalid_movement_count`, `functionalCount`) | n/a | n/a | n/a |
| `6` | `0` | qualsiasi (legacy / `'interval'` / `'random'`) | `ok: true` (`6`, `0`) | `{ explicit, 6, 6 }` | `{ explicit, 0, 0 }` | `6` |
| `undefined` | `0` | qualsiasi | `ok: true` (`null`, `+0`) | `{ adaptive, null, 6 }` | `{ explicit, 0, 0 }` | `null` |

`undefined` (normalizzato a `null`, adattivo/non specificato) e `0` (esplicito zero, normalizzato `+0` anche da `-0`) restano rigorosamente distinti.

---

## 6. Verifica compatibilità legacy

- `functionalCount` con valori `2, 3, 4, 5, 6` accettato su formati legacy (`amrap`, `for_time`, `emom`, `rounds_cap`, `tabata`, `free`, `random`).
- `functionalCount` `0` e `1` **continuano a essere rifiutati** sui formati legacy/`random` e **continuano a essere accettati** su `preferredFormat: 'interval'` (preservati intatti tutti i test in `src/tests/metconIntervalPipeline.test.ts`).
- `cardioCount` omesso resta `null` (nessun default implicito `1`).
- `METCON_DEFAULT_RANDOM_DURATION_POOL_MIN` invariato: `[9, 10, 11, 12, 13, 14, 15]`.
- `METCON_GENERATOR_RULES_VERSION` invariata: `'2.3.0'`.
- `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS` invariata: `64`.
- Il grep sull'intera cartella `src/` conferma che nessun altro modulo legge o muta `cardioCount` (unica omonimia preesistente: variabile locale interna in `src/utils/metconSpaceGenerator.ts:1092-1102`, non toccata).

---

## 7. Implementazione helper 35 minuti (`src/utils/metconDurationPolicy.ts`)

Aggiunto alle linee 209–224 subito dopo `resolveDefaultRandomDurationMin()`:

```ts
export const METCON_INITIAL_MAX_DURATION_MIN = 35 as const;

export function resolveInitialMaxMetconDurationMin(): number {
  return METCON_INITIAL_MAX_DURATION_MIN;
}
```

Caratteristiche garantite:
- Funzione pura, deterministica, arità `0` (`resolveInitialMaxMetconDurationMin.length === 0`).
- Indipendente da React, DOM, storage, profilo utente, storico e `WorkoutSessionLog.durationSec`.
- Rappresenta esclusivamente il tetto iniziale del blocco METCON (esclusi warm-up e cool-down) in assenza di storico affidabile.
- **Nessun** clamp introdotto in `validateRequestedDurationMin()`: valori `6, 35, 45, 90` restano `{ ok: true, value }`.
- **Nessuna** logica di progressione storica (D3) implementata o anticipata.

---

## 8. Test aggiunti e risultati esatti

### `src/tests/metconProfiles.test.ts` (20 test totali, tutti superati)
- Aggiornato fixture negativo alla riga 273: `functionalCount: 4 as never` → `functionalCount: 7 as never`.
- Aggiunto blocco `describe('MCP-1 — Contratti puri di cardinalità (functionalCount + cardioCount <= 6)')` (5 test):
  1. Limite canonico `METCON_MAX_TOTAL_MOVEMENTS === 6` e assenza di `totalMovementCount`.
  2. Tutte le combinazioni: `undefined/undefined`, `4/undefined`, `undefined/2`, `4/2`, `0/6` (accettato su `interval`, rifiutato su `amrap`), `6/0` (accettato su `amrap`, `for_time`, `emom`, `interval`, `random`), immutabilità dei bound derivati.
  3. Distinzione rigorosa `undefined` (`null`) vs `0` (`Object.is(..., 0)`) e normalizzazione `-0 → +0`.
  4. Rifiuto sistematico di `-1, -3, 0.5, 2.5, 7, 10, NaN, Infinity, -Infinity, '2', null, true, {}` per entrambi i campi e somme `> 6` (`[5,2], [4,3], [3,4], [2,5], [6,1], [1,6], [6,6]`).
  5. Compatibilità legacy (`2..6` validi su `for_time`, `0/1` rifiutati su tutti i formati non-`interval`, `1` accettato su `interval`, nessun default cardio).

### `src/tests/metconDurationPolicy.test.ts` (16 test totali, tutti superati)
- Aggiunto blocco `describe('5. MCP-1 — Policy durata iniziale METCON (35 minuti, pura, senza clamp)')` (2 test):
  1. `METCON_INITIAL_MAX_DURATION_MIN === 35`, `resolveInitialMaxMetconDurationMin() === 35`, determinismo e arità `0`.
  2. Invarianza di `METCON_DEFAULT_RANDOM_DURATION_POOL_MIN` (`[9, 10, 11, 12, 13, 14, 15]`) e di `validateRequestedDurationMin()` su `6, 35, 45, 90`.

---

## 9. Verifiche TypeScript, Vitest e Build

| Controllo | Comando esatto | Exit code | Risultato verificato | Durata | Note / Warning |
|---|---|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | `0` | Nessun errore | ~12s | Nessun output. Nota: `package.json` usa `tsc --noEmit` per lo script `lint`. |
| ESLint | *(non configurato)* | n/a | **`NO_ESLINT_CONFIG`** | n/a | Nessun file `*eslint*` / `.eslintrc*` presente nel repository; ESLint **non** è stato eseguito né dichiarato superato. |
| Git | `ls -la .git` | `0` | **`NO_GIT`** | n/a | Directory `.git` assente; diff Git non ispezionabile. |
| Vitest mirata | `npx vitest run src/tests/metconProfiles.test.ts src/tests/metconDurationPolicy.test.ts src/tests/metconIntervalPipeline.test.ts src/tests/metconConstraintBuilder.test.ts src/tests/metconSpaceGenerator.test.ts` | `0` | **5/5 file, 119/119 test superati** (`metconProfiles`: 20, `metconDurationPolicy`: 16, `metconIntervalPipeline`: 28, `metconConstraintBuilder`: 12, `metconSpaceGenerator`: 43) | `9.66s` | Nessun errore. |
| Vitest completa | `npm run test` (`vitest run`) | `0` | **85/85 file, 1251/1251 test superati** | `284.49s` | Nessun errore wrapper shell. Parte iniziale dello stdout troncata (`<truncated 38174 bytes>`); riepilogo finale Vitest completo e verificato (`Test Files 85 passed (85)`, `Tests 1251 passed (1251)`). |
| Build di produzione + PWA | `npm run build` (`vite build`) | `0` | `1952 modules transformed`, bundle generato | `2.01s` | Warning non bloccanti: `__dirname` in `vite.config.ts:89:27` e chunk `dist/assets/index-DIpH6rrd.js` > 500 kB (`2,583.91 kB`). |
| Generazione PWA | *(inclusa in `npm run build`)* | `0` | `PWA v2.0.0`, `mode: generateSW`, precache `20 entries (3083.62 KiB)`, generati `dist/sw.js` e `dist/workbox-afac4cd2.js` | inclusa | Build/PWA verificata; nessuna verifica manuale browser o installazione su dispositivo eseguita. |

Grep di controllo perimetro:
- `grep -rnIE 'cardioCount|METCON_MAX_TOTAL_MOVEMENTS|METCON_INITIAL_MAX_DURATION_MIN|resolveInitialMaxMetconDurationMin|deriveRequestedCardinalityBounds|deriveExplicitTotalMovementCount' src --exclude-dir=node_modules --exclude-dir=dist` → exit `0`; occorrenze esclusivamente nei 5 file autorizzati (più la variabile locale preesistente `cardioCount` in `src/utils/metconSpaceGenerator.ts:1092-1102`).

---

## 10. Conferma mancata anticipazione fasi fuori scope

Si conferma esplicitamente che **nessuna** delle seguenti attività è stata avviata, implementata o modificata:

- **`MCP-2`** (spazio di ricerca multi-cardio, `metconSpaceGenerator.ts`): non toccata.
- **`MCP-3`** (pipeline generatore / constraint builder / validazione, `metconGenerator.ts`, `metconValidation.ts`): non toccata.
- **`MCP-4`** (scoring e confronto Pareto, `metconCompositionScorer.ts`, `metconCompositionSelector.ts`): non toccata.
- **`MCP-5`** (fallback, persistenza, adapter e consumer UI, `MetconGeneratorModal.tsx`, `metconUiOptions.ts`, `backupService.ts`): non toccata.
- **`MCP-6`** (progressione storica durata D3): non toccata.
- **`MCP-R4C`** (`intervalEngine.ts:374` `estimatedDurationSec`): non toccata.
- **`E1-SF`** (`resolveIntervalMovementForPersistence()` / fallback nominale snapshot): non toccata, resta aperta separatamente.

---

## 11. Problemi residui e decisioni ancora aperte

Nessun difetto aperto introdotto da `MCP-1`. Restano invariate le questioni già documentate in `MCP-0` (fuori perimetro MCP-1):

- Parametri della progressione storica della durata (**D3 / OQ-8**): ancora non approvati e non implementati.
- Finding **`E1-SF`** (fallback nominale snapshot in `metconSemanticSnapshot.ts` / `resolveIntervalMovementForPersistence`): aperto e separato.
- **`OQ-3`** (disallineamento `isPersistableToRoutine` vs `toMetconConfig()` Strict D2): demandato alle fasi successive (`MCP-3`/`MCP-5`).
- **`OQ-7`** (`intervalEngine.ts:374` `estimatedDurationSec`): demandato a `MCP-R4C`.
- **Limitazioni ambientali:** `NO_GIT` (nessuna verifica diff Git), `NO_ESLINT_CONFIG` (nessun lint ESLint), nessuna verifica manuale browser/dispositivo.

---

## 12. Dichiarazione finale di perimetro e verdetto

- **File modificati:** solo `src/types/metconEngine.ts`, `src/utils/metconProfiles.ts`, `src/utils/metconDurationPolicy.ts`, `src/tests/metconProfiles.test.ts`, `src/tests/metconDurationPolicy.test.ts`.
- **File creato:** solo `docs/audit/MCP-1-contracts-and-initial-duration-implementation-report.md`.
- **Nessuna modifica fuori perimetro**, nessuna dipendenza aggiunta, nessuna modifica a `package.json`, configurazioni, persistenza, UI o motore di generazione.

**Verdetto: `MCP-1 COMPLETED`**

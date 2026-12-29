# MCP-3-C — Allineamento del Contratto di Persistenza METCON Report

**Fase:** `M.4.3.4-MCP-3-C`  
**Modalità:** CONTROLLED IMPLEMENTATION — STRICT SCOPE  
**Workspace:** `/app/applet`  
**Data:** 29 dicembre 2026  
**Baseline regole generatore:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (invariata)  
**Budget validazione globale:** `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (invariato)  
**Backup schema:** `BACKUP_SCHEMA_VERSION = 2` (invariato)

**Gate documentale preliminare (verificato):**
- `docs/adr/ADR-M434-MCP-3-temporal-policy-decisions.md` (`D3-4`, `D3-5`)
- `docs/audit/MCP-3-DA-R1-runtime-contract-and-decision-formalization-report.md`
- `docs/audit/MCP-3-A-temporal-policy-implementation-report.md`
- `docs/audit/MCP-3-B-emom-adaptive-diagnostics-report.md`
- `docs/audit/MCP-0-decision-matrix-and-roadmap.md`

---

## 1. Problema iniziale

Esisteva una discrepanza dimostrata tra il flag preventivo `isPersistableToRoutine` calcolato dal generatore `INTERVAL` (`src/utils/metconGenerator.ts`, ex righe `3479–3486`) e la conversione effettiva tramite l'adapter `toMetconConfig()` (`src/utils/metconGenerator.ts:4933–4989`).

In particolare, un risultato `INTERVAL` non deterministico (`durationEvaluability` pari a `'not_evaluable'` o `'partially_evaluable'`, `prescribedDurationSec === null`) dotato di un `timeCapSec` positivo veniva dichiarato `isPersistableToRoutine: true`, salvo poi essere rifiutato con eccezione da `toMetconConfig()` (caso già evidenziato dallo stesso test preesistente `E-T04`).

---

## 2. Contratto effettivo di `toMetconConfig()`

Ricostruito direttamente da `src/utils/metconGenerator.ts:4809–4863` (`prepareIntervalPersistencePayload`) e `4933–4989` (`toMetconConfig`).

Per `type === 'interval'`, `toMetconConfig()` richiede **congiuntamente**:
1. `gen.status === 'complete'`;
2. `gen.intervalSequence` presente;
3. `buildIntervalExecutionPlan(gen.intervalSequence)` valido (`ok === true`);
4. `gen.isPersistableToRoutine === true`;
5. da `plan.durationSummary` (sorgente canonica):
   - `durationEvaluability === 'evaluable'`;
   - `typeof prescribedDurationSec === 'number'`;
   - `Number.isFinite(prescribedDurationSec)`;
   - `prescribedDurationSec > 0`.

Quando tali condizioni sono soddisfatte, l'adapter imposta `durationSec: prescribedDurationSec` e aggiunge `timeCapSec: validTimeCapSec` separatamente soltanto se `resolveValidPositiveTimeCapSec(gen.timeCapSec)` restituisce un valore positivo finito. In caso contrario lancia eccezione anche in presenza di un `timeCapSec > 0` valido (nessuna promozione a `durationSec`, nessuna sentinella `0`).

---

## 3. Contratto precedente di `isPersistableToRoutine`

Prima di `MCP-3-C` (`src/utils/metconGenerator.ts`, ex righe `3468–3486`):
- verificava `composed.durationSummary` anziché il risultato canonico di `buildIntervalExecutionPlan(composed.intervalSequence)`;
- utilizzava la formula `hasDeterministicTotalDuration || (effectiveTimeCapSec !== null && Number.isFinite(effectiveTimeCapSec) && effectiveTimeCapSec > 0)`;
- emetteva come `persistenceBlockReason` il testo generico `Sequenza INTERVAL priva di durata totale deterministica e di timeCapSec esplicito: non convertibile in configurazione persistibile.`.

Nei rami di fallimento (`buildInvalidOptionsResult` / `buildIntervalFailureResult`, riga `457`), `isPersistableToRoutine` era già correttamente `false` con `persistenceBlockReason: params.error`.

---

## 4. Discrepanze individuate

1. **Discrepanza critica (Caso C):** l'`OR` su `effectiveTimeCapSec > 0` dichiarava `isPersistableToRoutine: true` per gli `INTERVAL` non deterministici con `timeCapSec` esplicito, che `toMetconConfig()` rifiuta categoricamente.
2. **Sorgente di valutazione non unificata:** la generazione leggeva `composed.durationSummary` senza passare esplicitamente dal predicato condiviso sul piano canonico `buildIntervalExecutionPlan(composed.intervalSequence)` e senza verificare esplicitamente `typeof prescribedDurationSec === 'number'`.
3. **Diagnostica `persistenceBlockReason`:** non distingueva esplicitamente il Caso C (presenza di `timeCapSec` senza durata prescritta deterministica) dal Caso B (assenza sia di durata deterministica sia di `timeCapSec`).

---

## 5. Modifica realizzata

Intervento minimo e chirurgico in `src/utils/metconGenerator.ts` (zero nuovi tipi pubblici, zero nuovi moduli, nessuna modifica alla permissività di `toMetconConfig()`):

1. Introdotto il type guard privato `hasDeterministicIntervalDuration(summary)`:
   - verifica `summary != null`, `summary.durationEvaluability === 'evaluable'`, `typeof summary.prescribedDurationSec === 'number'`, `Number.isFinite(summary.prescribedDurationSec)` e `summary.prescribedDurationSec > 0`.
2. Introdotto l'helper privato puro `evaluateIntervalRoutinePersistence({ status, intervalSequence, timeCapSec })`:
   - applica tutte e sole le condizioni richieste da `toMetconConfig()` usando come unica fonte canonica `buildIntervalExecutionPlan(intervalSequence).value.durationSummary`;
   - non promuove mai `timeCapSec` a `prescribedDurationSec` e non converte mai `null` in `0`;
   - produce `persistenceBlockReason` esplicito e coerente per ciascun motivo di blocco (stato non `complete`, `intervalSequence` assente, piano non valido, Caso C con `timeCapSec` esplicito, Caso B senza `timeCapSec`).
3. Aggiornato `tryExecuteSingleIntervalPipelineSpec()` per calcolare `isPersistableToRoutine`, `persistenceBlockReason`, `hasDeterministicTotalDuration` ed `effectiveDurationMin` esclusivamente da `evaluateIntervalRoutinePersistence()`.
4. Riutilizzato lo stesso type guard `hasDeterministicIntervalDuration(summary)` dentro `toMetconConfig()`, mantenendo invariati tutti i suoi controlli difensivi e i messaggi di errore.

Non è stato introdotto alcun `isActivatableLive` né modificato `toMetconResultLog()`.

---

## 6. Matrice dei casi A, B e C (`INTERVAL`)

| Caso | `durationEvaluability` | `prescribedDurationSec` | `timeCapSec` | `durationMin` | `isPersistableToRoutine` | `toMetconConfig()` | `toMetconResultLog()` |
|---|---|---|---|---|---|---|---|
| **Caso A (senza cap)** | `'evaluable'` | `> 0` finito | `null` | `prescribed / 60` | **`true`** | OK (`durationSec = prescribed`, `timeCapSec` assente) | OK |
| **Caso A (con cap)** | `'evaluable'` | `> 0` finito | `> 0` finito (`<= 2100`) | `prescribed / 60` | **`true`** | OK (`durationSec = prescribed`, `timeCapSec = cap`, distinti) | OK |
| **Caso B (senza cap)** | `'not_evaluable'` / `'partially_evaluable'` | `null` | `null` | `null` | **`false`** (`persistenceBlockReason` valorizzato) | Rifiuta (eccezione) | OK |
| **Caso C (solo cap)** | `'not_evaluable'` / `'partially_evaluable'` | `null` | `> 0` finito (`<= 2100`) | `null` | **`false`** (`persistenceBlockReason` esplicito su `timeCapSec` e non-determinismo) | Rifiuta (eccezione, anche forzando il flag a `true`) | OK |
| **Stato non `complete` / `intervalSequence` assente o invalida** | — | — | qualsiasi | `null` | **`false`** | Rifiuta (eccezione) | Rifiuta (eccezione) |

---

## 7. Verifiche sui formati legacy

- `AMRAP`, `FOR TIME` ed `EMOM` non sono stati modificati né nel generatore né in `toMetconConfig()`.
- `FOR TIME` conserva la proiezione legacy `durationSec === timeCapSec` (`720s` per `12 min`, verificato nei test).
- Backup V2 (`BACKUP_SCHEMA_VERSION = 2`) e i round-trip di persistenza restano pienamente superati (`src/tests/metconIntervalPersistence.test.ts` 13/13).

---

## 8. Test aggiunti o aggiornati

1. `src/tests/metconIntervalPersistence.test.ts`:
   - **Aggiornato `E-T04` (Caso C):** verifica `isPersistableToRoutine === false`, `persistenceBlockReason` coerente e rifiuto di `toMetconConfig()` sia sull'output originale sia sull'output manomesso `{ ...gen, isPersistableToRoutine: true }`.
   - **Aggiunto test `MCP-3-C`:** verifica l'implicazione `isPersistableToRoutine === true ⇒ toMetconConfig()` valida su Caso A (con e senza cap), Caso B, Caso C, casi `partially_evaluable` (con e senza cap), valori temporali invalidi (`0`, `-10`, `NaN`, `Infinity`), `intervalSequence` mancante/invalida (`rounds: 0`), tampering manuale del flag e compatibilità legacy `amrap`, `for_time`, `emom`.
2. `src/tests/metconIntervalPipeline.test.ts`:
   - **Aggiornato `D-R1-16/17`:** `withCapOnly` verifica ora `isPersistableToRoutine === false` e `persistenceBlockReason` coerente.

---

## 9. Risultati delle verifiche finali

| Comando | Exit code | Esito e dettagli |
|---|---|---|
| `npx tsc --noEmit` | `0` | Nessun errore TypeScript (0 output). |
| `npx vitest run src/tests/metconIntervalPersistence.test.ts src/tests/metconIntervalPipeline.test.ts src/tests/metconIntervalR4.test.tsx src/tests/metconIntervalComposer.test.ts` | `0` | `4 passed (4)` file, `85 passed (85)` test, durata `13.81s` (`Persistence`: `13`, `Pipeline`: `28`, `R4`: `13`, `Composer`: `31`). |
| `npx vitest run` | `0` | `86 passed (86)` file, `1329 passed (1329)` test, durata `299.74s` (output centrale troncato dal buffer terminale; riepilogo finale completo verificato). |
| `npm run build` | `0` | `vite v8.3.6`, `1952` moduli trasformati, build in `2.63s`, `PWA v2.0.0` `generateSW`, `precache 20 entries (3108.72 KiB)`, generati `dist/sw.js` e `dist/workbox-afac4cd2.js`. |

### Warning preesistenti (fuori scope)
1. Vite native config warning su `__dirname` in `vite.config.ts:89:27`.
2. Vite reporter warning: chunk `dist/assets/index-BwG2z2we.js` (`2,609.61 kB`, gzip `632.97 kB`) superiore a `500 kB`.

### Limitazioni ambientali dichiarate
- **`NO_GIT`:** directory `.git` assente in `/app/applet`; nessun `git diff` eseguito né dichiarato.
- **`NO_ESLINT_CONFIG`:** `npm run lint` (`package.json:11`) esegue `"tsc --noEmit"` e **non** un linter ESLint reale.
- Nessuna verifica manuale su browser reale né installazione PWA su dispositivo fisico eseguita in questa fase.

---

## 10. File modificati e file protetti verificati

### File modificati
- `src/utils/metconGenerator.ts`
- `src/tests/metconIntervalPersistence.test.ts`
- `src/tests/metconIntervalPipeline.test.ts`

### Deliverable creato
- `docs/audit/MCP-3-C-persistence-contract-alignment-report.md`

### File protetti verificati come NON modificati
- `src/utils/intervalEngine.ts`
- `src/utils/metconDurationPolicy.ts`
- `src/utils/metconIntervalComposer.ts`
- `src/context/WorkoutContext.tsx` e tutti i componenti UI
- `src/utils/backupService.ts` e `BACKUP_SCHEMA_VERSION = 2`
- `src/data/defaultVariants.ts` e `catalogFingerprint`
- WOD benchmark e predefiniti, Pareto 5D, budget `64`, limite `2400` tuple, `METCON_GENERATOR_RULES_VERSION = '2.3.0'`, diagnostica EMOM `MCP-3-B`, `G-10`, `E1-SF`, `MCP-R4C`.

---

## 11. Limitazioni e questioni residue (non avviate)

- **UI consumer:** come già documentato in `MCP-3-DA-R1`, i componenti UI che invocano `toMetconConfig()` potranno sfruttare il flag ora affidabile `isPersistableToRoutine` in una fase UI successiva (fuori perimetro `MCP-3-C`).
- **`MCP-3-D`:** nota informativa non bloccante per EMOM `all_movements` a 6 movimenti e verifica diagnostica UI (non avviata).
- **`B-1`:** enforcement live di `timeCapSec` su `INTERVAL` (bloccata / fase runtime separata).
- **`isActivatableLive`:** non introdotto (`D3-5`).
- **`E1-SF`, `MCP-R4C`, `G-10`, `MCP-4`:** invariati e differiti.

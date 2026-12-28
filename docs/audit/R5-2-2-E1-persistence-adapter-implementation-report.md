# M.4.3.4-R5.2.2-E1 — INTERVAL Persistence Adapters Implementation Report

**Repository:** `mrmontymc/diariopalestra`  
**Workspace:** `/app/applet`  
**Modalità:** CONTROLLED IMPLEMENTATION — STRICT FILE SCOPE  
**Strategia approvata:** Opzione 1 — Strict D2 + Backup V2 invariato  
**Data:** 2026-12-28

---

## 1. Verdict

**`R5.2.2-E1 — COMPLETED`**

Gli adapter di persistenza `toMetconResultLog()` e `toMetconConfig()` in `src/utils/metconGenerator.ts` sono stati estesi a `AnyGeneratedMetcon`, preservando integralmente il comportamento legacy e applicando in modo rigoroso la Strategia 1 per il formato `interval`. I test mirati (`E-T01`–`E-T14`, incluso round-trip Backup V2 completo), la suite Vitest completa (`85/85` file, `1244/1244` test), `npx tsc --noEmit`, `lint_applet` (`tsc --noEmit`) e la build di produzione (`compile_applet`) risultano verdi.

---

## 2. Perimetro dei file (esattamente 3 file)

| Stato | File | Scopo |
|---|---|---|
| Modificato | `src/utils/metconGenerator.ts` | Import di valore `buildIntervalExecutionPlan`, helper puri per persistenza INTERVAL (`cloneUnknownPreservingShape`, `resolveIntervalMovementForPersistence`, `resolveValidPositiveTimeCapSec`, `prepareIntervalPersistencePayload`), estensione di `toMetconResultLog()` e `toMetconConfig()` a `AnyGeneratedMetcon`. |
| Creato | `src/tests/metconIntervalPersistence.test.ts` | Suite dedicata E1 (`E-T01`–`E-T14`, 12 blocchi `it`) inclusiva di round-trip Backup V2 per oggetti INTERVAL appena convertiti e non avviati. |
| Creato | `docs/audit/R5-2-2-E1-persistence-adapter-implementation-report.md` | Il presente report di verifica e consegna. |

Nessun altro file sorgente, di test, di configurazione, di schema o di UI è stato modificato.

---

## 3. Firme finali degli adapter

File: `src/utils/metconGenerator.ts`

```ts
export function toMetconResultLog(
  gen: AnyGeneratedMetcon,
  variants?: readonly ExerciseVariant[]
): MetconResultLog
```

(`src/utils/metconGenerator.ts:4332-4335`)

```ts
export function toMetconConfig(
  gen: AnyGeneratedMetcon,
  variants?: readonly ExerciseVariant[]
): MetconConfig
```

(`src/utils/metconGenerator.ts:4396-4399`)

Entrambi gli adapter:
- Rifiutano qualsiasi generazione con `gen.status !== 'complete'` lanciando errore esplicito (`Impossibile convertire in <Adapter> un Metcon incompleto (stato: ${gen.status})`).
- Usano `const targetVariants = variants || INITIAL_EXERCISE_VARIANTS;` mantenendo invariato il comportamento opzionale di default.
- Utilizzano il type guard `isIntervalGeneratedMetcon(gen)` per instradare esclusivamente il percorso INTERVAL; il ramo legacy resta invariato.

Helper interni aggiunti in `src/utils/metconGenerator.ts`:
- `cloneUnknownPreservingShape<T>(value: T): T` (righe 4226–4240)
- `resolveIntervalMovementForPersistence(mov, targetVariants)` (righe 4242–4262)
- `resolveValidPositiveTimeCapSec(timeCapSec: number | null): number | undefined` (righe 4264–4270)
- `prepareIntervalPersistencePayload(gen, targetVariants, adapterName)` (righe 4272–4326)

---

## 4. Mapping legacy e INTERVAL

### 4.1 Ramo legacy (`amrap`, `for_time`, `emom`)

Invariato rispetto alla baseline:
- `toMetconResultLog()` (righe 4362–4387): preserva `type`, `movements` (con `m.semanticSnapshot || buildMetconMovementSemanticSnapshot(...)`), `roundsCompleted: 0`, `partialReps: 0`, `elapsedTimeSec: 0`, `sensations: ''`, `instructions`, `timeCapSec`, `targetRounds`, `emomIntervalSec`, `emomMode` condizionale, `generationMetadata` shallow-cloned condizionale. Non produce `intervalSequence`, `intervalState` o `completionRecord`.
- `toMetconConfig()` (righe 4453–4478): preserva `id`, `title`, `type`, `durationSec: gen.timeCapSec`, `targetRounds`, `timeCapSec`, `emomIntervalSec`, `emomMode` condizionale, `movements`, `instructions`, `generationMetadata` condizionale.

### 4.2 Ramo INTERVAL (`isIntervalGeneratedMetcon(gen) === true`)

Pre-validazione comune in `prepareIntervalPersistencePayload()`:
1. Richiede `gen.intervalSequence` presente; altrimenti lancia errore esplicito.
2. Esegue `buildIntervalExecutionPlan(gen.intervalSequence)`; se `!planRes.ok`, lancia errore esplicito con il primo dettaglio (`planRes.errors[0]`).
3. Ordina le stazioni in modo canonico per `a.order - b.order`.
4. Clona profondamente `intervalSequence` e risolve gli snapshot dei movimenti di stazione tramite `resolveIntervalMovementForPersistence()`.
5. Genera `orderedMovements` con **cloni separati** per ciascun movimento (e relativo `semanticSnapshot`), evitando aliasing tra `movements[i]` e `intervalSequence.stations[s].movements[m]`.
6. Normalizza `validTimeCapSec` tramite `resolveValidPositiveTimeCapSec(gen.timeCapSec)` (numero finito `> 0`, altrimenti `undefined`).

Mapping risultante:

| Campo | `toMetconConfig()` (INTERVAL) | `toMetconResultLog()` (INTERVAL) |
|---|---|---|
| `id` | `gen.id` | N/A |
| `title` | `gen.title` | `gen.title` |
| `type` | `'interval'` | `'interval'` |
| `durationSec` | `plan.durationSummary.prescribedDurationSec` (solo finito `> 0` con `durationEvaluability === 'evaluable'`) | N/A (assente su `MetconResultLog`) |
| `timeCapSec` | Presente **solo** se `validTimeCapSec !== undefined` | Presente **solo** se `validTimeCapSec !== undefined` |
| `targetRounds` | `clonedSequence.rounds` | `clonedSequence.rounds` |
| `intervalSequence` | `clonedSequence` (deep clone indipendente) | `clonedSequence` (deep clone indipendente) |
| `movements` | `orderedMovements` (cloni separati) | `orderedMovements` (cloni separati) |
| `instructions` | `gen.instructions` | `gen.instructions` |
| `generationMetadata` | `{ ...gen.generationMetadata }` condizionale | `{ ...gen.generationMetadata }` condizionale |
| `roundsCompleted` / `partialReps` / `elapsedTimeSec` / `sensations` | N/A | `0` / `0` / `0` / `''` |
| `emomIntervalSec` / `emomMode` | **Omessi** (non presenti come chiavi) | **Omessi** (non presenti come chiavi) |
| `intervalState` / `completionRecord` / `activeTimerStartedAt` | N/A | **Omessi** (non creati prematuramente) |

---

## 5. Trattamento esplicito dei Casi A, B e C (Strategia 1)

| Caso | Condizione | `isPersistableToRoutine` (invariato in `generateRandomMetcon`) | `toMetconConfig()` | `toMetconResultLog()` |
|---|---|---|---|---|
| **A (senza time cap)** | `durationEvaluability === 'evaluable'`, `prescribedDurationSec > 0`, `timeCapSec === null` | `true` | **Accetta** — `durationSec = prescribedDurationSec`, `timeCapSec` omesso (`'timeCapSec' in cfg === false`) | **Accetta** — `timeCapSec` omesso, `intervalState`/`completionRecord` assenti |
| **A (con time cap)** | `durationEvaluability === 'evaluable'`, `prescribedDurationSec > 0`, `timeCapSec > 0` | `true` | **Accetta** — `durationSec = prescribedDurationSec`, `timeCapSec = gen.timeCapSec` (es. `150` vs `600`) | **Accetta** — `timeCapSec = gen.timeCapSec`, `intervalState`/`completionRecord` assenti |
| **B** | `durationMin === null`, `timeCapSec === null`, durata non valutabile | `false` | **Rifiuta** con `gen.persistenceBlockReason` | **Accetta** — `timeCapSec` omesso, sequenza valida preservata |
| **C** | `durationMin === null`, `timeCapSec > 0`, `durationEvaluability !== 'evaluable'` | `true` *(discrepanza intenzionale legacy di E0, non modificata in E1)* | **Rifiuta** con errore esplicito che segnala `timeCapSec` esplicito e assenza di durata prescritta deterministica (divieto sentinel `0` e divieto conflazione) | **Accetta** — `timeCapSec = gen.timeCapSec`, sequenza valida preservata, nessuno stato runtime creato |

**Nota sulla discrepanza intenzionale di `isPersistableToRoutine` sul Caso C:**  
In `src/utils/metconGenerator.ts:3043-3050`, `generateRandomMetcon()` continua a calcolare `isPersistableToRoutine = hasDeterministicTotalDuration || (effectiveTimeCapSec > 0)`. Conformemente alla Strategia 1 approvata, questa logica **non** è stata modificata in E1; `toMetconConfig()` applica la doppia guardia (`gen.isPersistableToRoutine === true` **e** `hasDeterministicDuration === true`) per rifiutare il Caso C senza alterare il contratto di generazione esistente.

---

## 6. Separazione `durationSec` / `timeCapSec`

Verifiche implementate e testate:
- Nessun sentinel `durationSec: 0` introdotto in `toMetconConfig()`.
- Nessuna promozione/conflazione `timeCapSec -> durationSec` quando `prescribedDurationSec` non è valutabile (Caso C rifiutato con messaggio dedicato alle righe 4428–4432 di `src/utils/metconGenerator.ts`).
- Nessun uso di `durationMin * 60` come sorgente primaria: la durata proviene esclusivamente da `buildIntervalExecutionPlan(gen.intervalSequence).value.durationSummary.prescribedDurationSec`.
- Nel Caso A con time cap (`E-T03`), 2 round × (30s squat + 45s push up) senza recupero con `timeCapSec: 600` producono `cfg.durationSec === 150` e `cfg.timeCapSec === 600`.
- Nel Caso A senza time cap (`E-T02`), la chiave `timeCapSec` è assente sia in `MetconConfig` sia in `MetconResultLog`.
- Nel Caso C (`E-T04`), `toMetconConfig()` lancia errore corrispondente a `/time cap esplicito.*600s.*durata prescritta deterministica/i`, mentre `toMetconResultLog()` preserva `timeCapSec: 600`.

---

## 7. Verifica Snapshot-First

Comportamento implementato in `resolveIntervalMovementForPersistence()` (`src/utils/metconGenerator.ts:4242-4262`):
- Controllo esplicito `mov.semanticSnapshot !== undefined && mov.semanticSnapshot !== null` (non `||`, così eventuali snapshot S3 malformati ma falsy vengono preservati intatti tramite `cloneUnknownPreservingShape()`).
- **S1-R:** preservato con `formulaVersion: 1` e deep clone indipendente su stazioni e `movements` (`E-T10`).
- **S1-U:** preservato invariato senza tentativi di promozione retroattiva da catalogo (`E-T12`).
- **S3:** preservato invariato con forma originale clonata (es. `{ formulaVersion: 99, corrupted: true }`) senza sovrascrittura e senza condivisione di riferimento (`E-T12`).
- **Snapshot mancante (`undefined`/`null`):** costruito esclusivamente tramite `buildMetconMovementSemanticSnapshot({ variantId, name, variants: targetVariants })` con risoluzione ID-only: ID noto → `S1-R`, ID sconosciuto con nome noto → `S1-U` (`E-T11`).
- Il ramo legacy mantiene la logica `m.semanticSnapshot || buildMetconMovementSemanticSnapshot(...)` senza variazioni.

---

## 8. Test `E-T01`–`E-T14` (`src/tests/metconIntervalPersistence.test.ts`)

12 test `it` nella suite `M.4.3.4-R5.2.2-E1 — INTERVAL Persistence Adapters & Backup V2 Round-Trip` (tutti superati in `273 ms`):

| Test ID | Descrizione | Esito |
|---|---|---|
| `E-T01 & E-T14` | Preserva mapping legacy per `amrap`, `for_time`, `emom` (`durationSec`, `timeCapSec`, `targetRounds`, `emom*`, `generationMetadata`, assenza campi interval) | PASS |
| `E-T02` | Caso A senza time cap: `durationSec` prescritta, `timeCapSec` e `emom*` assenti, stato runtime assente | PASS |
| `E-T03` | Caso A con time cap: `durationSec === 150` e `timeCapSec === 600` distinti su config e log | PASS |
| `E-T04` | Caso C: `toMetconConfig()` rifiuta con errore esplicito su `timeCapSec`/`durationEvaluability`; `toMetconResultLog()` accetta con `timeCapSec: 600` | PASS |
| `E-T05` | Caso B: `toMetconConfig()` rifiuta con `persistenceBlockReason`; `toMetconResultLog()` accetta senza `timeCapSec` | PASS |
| `E-T06` | Generazioni incomplete (`inventory_unspecified`) rifiutate da entrambi gli adapter sia per INTERVAL sia per legacy | PASS |
| `E-T07` | INTERVAL con `intervalSequence` assente o non valida (`rounds: 0`) rifiutato da entrambi gli adapter | PASS |
| `E-T08 & E-T09` | Clonazione profonda e indipendenza mutazionale di `intervalSequence`, stazioni, `movements` e `generationMetadata` | PASS |
| `E-T10` | Snapshot `S1-R` (`formulaVersion: 1`) preservato su `movements` e stazioni in config e log | PASS |
| `E-T11` | Snapshot mancanti costruiti con builder canonico ID-only (`S1-R` per ID noto, `S1-U` per ID sconosciuto anche con nome esistente) | PASS |
| `E-T12` | Snapshot `S1-U` e `S3` esistenti preservati invariati (nessuna promozione né riscrittura, riferimento clonato) | PASS |
| `E-T13` | Round-trip Backup V2 completo di `MetconConfig` e `MetconResultLog` INTERVAL appena convertiti (non avviati) | PASS |

**Correzioni eseguite durante E1 esclusivamente nel file di test `src/tests/metconIntervalPersistence.test.ts`:**
- `defaultFallbacks.prsResetAt`: da `null as string | null` a `null as number | null` (allineamento al tipo `BackupDefaultsFallback.prsResetAt`).
- `intervalOptions.prescriptionUnitMode`: sostituito il literal errato `'timed_preferred'` (8 occorrenze) con il literal valido `'timed_only'` di `MetconIntervalPrescriptionUnitMode` (`src/types/metconEngine.ts:612-615`).

---

## 9. Round-trip Backup V2

Nel test `E-T13` è stata eseguita la pipeline reale `createBackupExport()` → `validateAndParseBackup()` → `executeBackupRestore()` su storage in memoria (`createMemStorage()`):
- `BACKUP_SCHEMA_VERSION === 2` e `exported.backup.schemaVersion === 2`.
- `routines[0].metcon` (`type: 'interval'`, `durationSec`, `timeCapSec: 600`, `intervalSequence`, `generationMetadata`, `movements[0].semanticSnapshot`) preservato integralmente dopo export, parse/validazione e ripristino su `STORAGE_KEYS.ROUTINES`.
- `sessionLogs[0].metconLog` (`type: 'interval'`, `timeCapSec: 600`, `intervalSequence`, `generationMetadata`) preservato integralmente su `STORAGE_KEYS.SESSION_LOGS` con `intervalState === undefined` e `completionRecord === undefined`.
- Nessuna modifica richiesta né apportata a `src/utils/backupService.ts` o allo schema Backup V2.

---

## 10. Quality gate

Ambiente: `NO_GIT` (`ls: cannot access '.git': No such file or directory`), `NO_ESLINT_CONFIG` (`ls: cannot access 'eslint.config.*' / '.eslintrc*'`: assenti; `package.json` definisce `"lint": "tsc --noEmit"`).

| Controllo | Comando / Tool | Exit Code | Risultato |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | `0` | Zero errori (`TSC_EXIT=0`). |
| Lint configurato | `lint_applet` (`$ tsc --noEmit`) | `0` | Superato (`Linting completed successfully`). *Nota: non è presente ESLint.* |
| Test mirati E1/pipeline/R4 | `npx vitest run src/tests/metconIntervalPersistence.test.ts src/tests/metconIntervalPipeline.test.ts src/tests/metconIntervalR4.test.tsx` | `0` | `3 passed (3)` file, `53 passed (53)` test (`12` persistence, `28` pipeline, `13` R4), durata `6.68s`. |
| Suite completa Vitest | `npx vitest run` | `0` *(nota sotto)* | `85 passed (85)` file, `1244 passed (1244)` test, durata `276.82s`. |
| Build di produzione + PWA | `compile_applet` (`vite build`) | `0` | `Build succeeded - the applet is compiled`. Artefatti presenti in `dist/`: `manifest.webmanifest` (`613` B), `sw.js` (`2541` B), `workbox-835c8c05.js` (`21863` B). |

*Nota sul comando shell della suite completa:* l'invocazione era `npx vitest run 2>&1 | tail -n 30; echo "VITEST_FULL_PIPESTATUS=${PIPESTATUS[0]}"`; la shell `/usr/bin/sh` ha restituito `Bad substitution` (exit code `2` della shell sull'espansione bash `PIPESTATUS`), dopo che Vitest aveva concluso e stampato `Test Files 85 passed (85)` e `Tests 1244 passed (1244)` in `276.82s` (incremento atteso di +1 file / +12 test rispetto alla baseline `84/84` / `1232/1232` di `D-R1-R2`).  
*Nota sulla build:* una precedente esecuzione manuale di `npm run build` prima dell'ultima verifica aveva prodotto exit `0` (`vite v8.3.6`, `1952 modules transformed`, `4.29s`, `PWA v2.0.0`, `generateSW`, `precache 20 entries (3082.91 KiB)`); l'esecuzione finale `compile_applet` ha rigenerato `dist/` con le dimensioni aggiornate riportate sopra.

---

## 11. Limitazioni e finding residui

1. **Discrepanza intenzionale `isPersistableToRoutine` vs Caso C:** `src/utils/metconGenerator.ts:3043-3047` continua a impostare `isPersistableToRoutine: true` in presenza di `timeCapSec > 0` anche senza durata totale deterministica, mentre `toMetconConfig()` rifiuta correttamente il Caso C secondo la Strategia 1 approvata.
2. **Finding pre-esistenti fuori perimetro (NON modificati in E1):**
   - `src/context/WorkoutContext.tsx:1908` promuove `mc.durationSec` in `metconLog.timeCapSec` se `mc.timeCapSec` è assente durante l'attivazione di una routine `interval`.
   - `src/context/WorkoutContext.tsx:2228-2231` usa il sentinel `prescribedDurationSec ?? 0` durante `saveActiveSessionAsRoutine`.
   - `src/components/MetconCustomizerModal.tsx:730-733` sovrascrive `timeCapSec` con `prescribedDurationSec` quando `type === 'interval'`, e alla riga `783` assegna `draftLog.intervalState`.
3. **Nessuna verifica manuale su browser/dispositivo fisico:** la verifica si basa su TypeScript, test automatizzati Vitest (incluso jsdom per i test UI esistenti) e build Vite/PWA; l'installazione e il comportamento runtime della PWA su dispositivo reale non sono stati testati manualmente.
4. **Controlli non disponibili nell'ambiente:** Git non è presente (`NO_GIT`, quindi nessun diff Git ispezionato) e ESLint non è configurato (`NO_ESLINT_CONFIG`, `npm run lint` esegue `tsc --noEmit`).

---

## 12. Conferma di non regressione e perimetro inviolato

Si conferma esplicitamente che **non sono stati modificati**:
- UI e modali (`MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx`), incluse guardie UI e call-site UI;
- runtime R4 e engine temporale (`src/utils/intervalEngine.ts`);
- lifecycle di sessione (`src/context/WorkoutContext.tsx`);
- contratti di dominio e snapshot (`src/types/workout.ts`, `src/types/metconDomain.ts`, `src/utils/metconDomainContracts.ts`, `src/utils/metconSemanticSnapshot.ts`, `src/utils/metconValidation.ts`);
- schema e logica di backup/persistenza (`src/utils/backupService.ts`, `BACKUP_SCHEMA_VERSION = 2`, `src/utils/storagePersistence.ts`);
- catalogo e snapshot S1-R (`defaultVariants.ts`), dipendenze o configurazioni.

Nessuna attività di `E2` o `R5.3` è stata avviata.

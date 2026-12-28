# M.4.3.4-R5.2.2-E0 — Persistence Integration Pre-Implementation Audit

- **Progetto:** IronTrack (`mrmontymc/diariopalestra`)
- **Workspace:** `/app/applet`
- **Fase:** `M.4.3.4-R5.2.2-E0` (`STRICT READ-ONLY — ARCHITECTURAL AUDIT AND CONTRACT FORMALIZATION`)
- **Data report:** 2026-12-28
- **Stato Git:** `NO_GIT` (nessuna cartella `.git`; nessun diff Git simulabile o ispezionabile)
- **Stato ESLint:** `NO_ESLINT_CONFIG` (`npm run lint` esegue `tsc --noEmit`, non ESLint)
- **Baseline di riferimento:** `M.4.3.4-R5.2.2-D-R1-R2` formalmente accettata
- **Esito fase:** **`R5.2.2-E0 — COMPLETED`** *(con decisione esplicita richiesta sul mapping del Caso C prima di avviare `R5.2.2-E1`)*

---

## 1. Baseline e ambiente

- **Modalità rispettata:** `STRICT READ-ONLY`. Nessun file applicativo, di test, di configurazione, di schema o UI è stato creato o modificato. È stato creato esclusivamente il presente documento.
- **Verifica TypeScript baseline:** `npx tsc --noEmit` — **exit `0`** (zero errori).
- **ESLint reale:** `NO_ESLINT_CONFIG`.
- **Stato Git:** `NO_GIT`.
- **Test non rieseguiti in questa fase READ-ONLY:** nessuna modifica al codice; l'ultima suite completa dichiarata e verificata al termine di `R5.2.2-D-R1-R2` è `84/84` file, `1232/1232` test (exit `0`).

---

## 2. File analizzati

Tutti i file seguenti sono stati ispezionati direttamente nel repository corrente:

| Area | File ispezionati | Evidenze chiave |
|---|---|---|
| Generatore e contratti | `src/utils/metconGenerator.ts` (righe 160–225, 2960–3095, 4215–4302) | `LegacyGeneratedMetcon`, `IntervalGeneratedMetcon`, `AnyGeneratedMetcon`, `toMetconResultLog()`, `toMetconConfig()` |
| Tipi dominio | `src/types/workout.ts` (righe 325–490), `src/types/metconDomain.ts`, `src/utils/metconDomainContracts.ts` | `MetconMovementItem`, `MetconConfig`, `MetconResultLog`, `validateIntervalSequence()` |
| Runtime e semantica | `src/utils/intervalEngine.ts`, `src/utils/metconTiming.ts` (righe 640–670, 863–1145), `src/utils/metconValidation.ts`, `src/utils/metconSemanticSnapshot.ts` (righe 100–230, 410–454), `src/utils/metconIntervalComposer.ts` (righe 350–405), `src/utils/calorieCalculator.ts` (righe 315–375) | `buildIntervalExecutionPlan()`, `resolveMetconTimeCapSec()`, `buildMetconMovementSemanticSnapshot()`, `classifyMetconMovementSemanticSnapshot()`, `resolveMetconElapsedSec()` |
| Persistenza e backup | `src/utils/backupService.ts` (righe 1–80, 82–83, 258–275, 780–865, 910–1060, 1347–1392, 1710–1789, 2439–2500), `src/utils/storagePersistence.ts` | `BACKUP_SCHEMA_VERSION = 2`, `validateMetconConfig()`, `validateMetconResultLog()`, `validateMetconGenerationMetadata()`, `validateNoIntervalInLegacyV1()` |
| Consumer e lifecycle | `src/components/MetconGeneratorModal.tsx`, `src/components/MetconCustomizerModal.tsx`, `src/components/RoutineEditorModal.tsx`, `src/components/RoutinesView.tsx`, `src/components/MetconSection.tsx`, `src/context/WorkoutContext.tsx` | Guardie `isIntervalGeneratedMetcon`, `startSession`, `startMetconWorkout`, `applyMetconToRoutine`, `saveActiveSessionAsRoutine`, `cloneIntervalSequence` |
| Test esistenti | Ricerca `grep` sull'intera `src/tests/` + lettura diretta di `src/tests/metconIntervalR4.test.tsx` (righe 870–990) | Copertura esistente su `toMetconConfig`, `toMetconResultLog`, Backup V2 `intervalSequence`/`intervalState`/`completionRecord`, migrazione V1→V2 |

---

## 3. Stato effettivo degli adapter

### 3.1 `toMetconResultLog()` (`src/utils/metconGenerator.ts:4226-4262`)
- **Firma attuale:** `(gen: GeneratedMetcon, variants?: readonly ExerciseVariant[]): MetconResultLog` (accetta **solo** `LegacyGeneratedMetcon`, non `AnyGeneratedMetcon`).
- **Comportamento verificato:**
  - Rifiuta solo `gen.status !== 'complete'`.
  - Mappa `gen.allMovements` preservando `m.semanticSnapshot` se già truthy, altrimenti chiama `buildMetconMovementSemanticSnapshot({ variantId: m.variantId, name: m.name, variants: targetVariants })`.
  - Imposta valori iniziali legacy: `roundsCompleted: 0`, `partialReps: 0`, `elapsedTimeSec: 0`, `sensations: ''`.
  - Propaga `instructions`, `timeCapSec: gen.timeCapSec`, `targetRounds`, `emomIntervalSec`, `emomMode` (se definito), `generationMetadata` (copia superficiale se presente).
  - **Non propaga `intervalSequence`**.
  - **Non inizializza `intervalState` né `completionRecord`** (coerente con D6).
- **Incompatibilità con `IntervalGeneratedMetcon`:**
  - `gen.timeCapSec` è `number | null`, mentre `MetconResultLog.timeCapSec` è `number | undefined`.
  - Manca la propagazione profonda e validata di `gen.intervalSequence`.
  - Non controlla `gen.emomMode` / `gen.emomIntervalSec` su `'interval'` (che non devono comparire).

### 3.2 `toMetconConfig()` (`src/utils/metconGenerator.ts:4267-4301`)
- **Firma attuale:** `(gen: GeneratedMetcon, variants?: readonly ExerciseVariant[]): MetconConfig` (accetta **solo** `LegacyGeneratedMetcon`).
- **Comportamento verificato:**
  - Rifiuta solo `gen.status !== 'complete'`. **Non controlla `isPersistableToRoutine` né `persistenceBlockReason`**.
  - Imposta **`durationSec: gen.timeCapSec`** e **`timeCapSec: gen.timeCapSec`** (nei formati legacy `timeCapSec` coincide con la finestra del protocollo).
  - Mappa `gen.allMovements` preservando `m.semanticSnapshot` se presente, altrimenti chiama `buildMetconMovementSemanticSnapshot(...)`.
  - **Non propaga `intervalSequence`**.
- **Incompatibilità con `IntervalGeneratedMetcon`:**
  - `durationSec: gen.timeCapSec` è **errato** per `'interval'`: confonde `timeCapSec` con la durata prescritta (violazione diretta di D2) e può valere `null`.
  - `timeCapSec: gen.timeCapSec` non gestisce `null` → `undefined`.
  - Manca il controllo obbligatorio su `gen.isPersistableToRoutine` e `gen.intervalSequence`.

### 3.3 Call-site di produzione verificati
- `src/components/MetconGeneratorModal.tsx:533` (`toMetconConfig`), `551` e `569` (`toMetconResultLog`).
- `src/components/RoutineEditorModal.tsx:1450` (`toMetconConfig`).
- *(Nessun call-site in `MetconCustomizerModal.tsx`.)*

---

## 4. Analisi temporale `MetconConfig.durationSec` / `timeCapSec`

### 4.1 Significato effettivo e letture/scritture di `MetconConfig.durationSec`
Nel contratto persistito `src/types/workout.ts:362-375`, `durationSec: number` è **obbligatorio e non-nullo**, mentre `timeCapSec?: number` è opzionale.

| Punto nel codice | Uso effettivo di `MetconConfig.durationSec` | Impatto su `type === 'interval'` |
|---|---|---|
| `src/utils/backupService.ts:1354` | `if (!isNonNegativeFinite(value.durationSec))` | Accetta `0` e numeri `> 0`; **rifiuta `null` e `undefined`**. |
| `src/components/RoutinesView.tsx:231` | `Math.round((mc.timeCapSec \|\| mc.durationSec \|\| 600) / 60)'` | Usa `timeCapSec` per primo, poi `durationSec`, poi fallback visuale `600`. |
| `src/components/RoutineEditorModal.tsx:2899,2908,2932,2942` | Letto **solo** per `amrap` e `rounds_cap` | Per `interval` (riga `2977`) usa `routineIntervalPlanState.value.durationSummary.prescribedDurationSec` (non `mc.durationSec`). |
| `src/context/WorkoutContext.tsx:1907-1909` | `mcType === 'interval' ? (mc.timeCapSec \|\| (mc.durationSec > 0 ? mc.durationSec : undefined)) : ...` | Considera `durationSec === 0` come assente. **Finding preesistente D2:** se `mc.timeCapSec` è assente e `mc.durationSec > 0`, promuove la durata prescritta a `metconLog.timeCapSec` durante l'attivazione! |
| `src/context/WorkoutContext.tsx:2228-2231` | `saveActiveSessionAsRoutine`: `intervalPlanRes.value.durationSummary.prescribedDurationSec ?? 0` | **Sentinel `0` già presente** nel codice preesistente per `INTERVAL` con durata non valutabile. |
| `src/tests/metconIntervalR4.test.tsx:891` | Fixture Backup V2 `type: 'interval'` | Usa già `durationSec: 0` per una sequenza mista non valutabile (`Row` 30s + `Pull-up` 10 rip). |

### 4.2 I tre casi di un `IntervalGeneratedMetcon` con `status === 'complete'`

| Caso | `durationMin` / `prescribedDurationSec` | `timeCapSec` | `isPersistableToRoutine` (in `metconGenerator.ts:3040-3044`) | Mapping semantico ideale |
|---|---|---|---|---|
| **Caso A** | Valutabile, `P > 0` (`durationMin = P / 60`) | `null` oppure `T > 0` | `true` | `durationSec = P`, `timeCapSec = T ?? undefined` (totalmente distinti; zero sentinel, zero conflazione) |
| **Caso B** | `null` (parziale / non valutabile) | `null` | `false` | **Rifiuto obbligatorio** in `toMetconConfig()` (D3) |
| **Caso C** | `null` (parziale / non valutabile) | Esplicito `T > 0` | `true` | **Tensione strutturale tra D2 e D4**: senza `0` sentinel e senza promuovere `T` in `durationSec`, l'attuale campo obbligatorio `MetconConfig.durationSec: number` non dispone di uno stato «assente/sconosciuto». |

### 4.3 Strategie possibili per il Caso C

| Strategia | Mapping Caso C | Vantaggi | Svantaggi e rischi di compatibilità | Stato rispetto alle decisioni approvate |
|---|---|---|---|---|
| **Strategia 1 — Strict D2 + Schema invariato (rifiuto Caso C in `toMetconConfig`)** | `toMetconConfig()` accetta **solo il Caso A** (`durationEvaluability === 'evaluable'` e `prescribedDurationSec > 0`) e lancia errore su Caso B e Caso C. | **Zero sentinel `0`**, **zero conflazione `timeCapSec → durationSec`**, **zero modifiche a `MetconConfig` / Backup V2 / consumer**. Massima purezza D2+D4. | Temporanea asimmetria rispetto al flag `isPersistableToRoutine: true` prodotto dal generatore per il Caso C (`metconGenerator.ts:3040-3044`): va esplicitamente chiarita o allineata. | **Compatibile con D2, D4 e D7**; richiede conferma utente sul trattamento di `isPersistableToRoutine` nel Caso C. |
| **Strategia 2 — Ponte transitorio compatibile (`durationSec: 0` solo per Caso C)** | `durationSec: 0`, `timeCapSec: T`. Allineato al pattern già presente in `WorkoutContext.tsx:2228-2231` e `metconIntervalR4.test.tsx:891`. | Zero modifiche a Backup V2 (`isNonNegativeFinite(0) === true`), compatibile con `WorkoutContext.tsx:1908` (`durationSec > 0`) e `RoutinesView.tsx:231` (`timeCapSec \|\| durationSec`). Permette di persistere tutti gli `INTERVAL` con `isPersistableToRoutine === true`. | **Usa `0` come sentinel numerico** per durata prescritta sconosciuta: in tensione con la regola D2 («Non utilizzare `0` come valore sostitutivo di una durata sconosciuta»). | **Richiede eccezione esplicita dell'utente** su D2 (limitata a `MetconConfig.durationSec` per compatibilità Backup V2). |
| **Strategia 3 — Modifica schema (`durationSec?: number` o `number \| null` per `interval`)** | `durationSec: undefined` o `null`, `timeCapSec: T`. | Rappresentazione D2 matematicamente pura mantenendo numericamente `schemaVersion = 2`. | **Modifica breaking al payload Backup V2** per vecchie versioni dell'app che si aspettano `durationSec: number`; richiede interventi su `types/workout.ts`, `backupService.ts`, `RoutinesView.tsx`, `WorkoutContext.tsx`, `RoutineEditorModal.tsx`. | **Fuori perimetro E0/E1** senza autorizzazione esplicita di modifica schema. |

### 4.4 Raccomandazione motivata
- **Raccomandazione per `R5.2.2-E1`:** adottare la **Strategia 1** come default sicuro e conforme alle decisioni D2+D4 senza eccezioni silenziose (nessun sentinel `0`, nessuna conflazione `timeCapSec → durationSec`, nessuna modifica schema Backup V2).
- **Conseguenza trasparente da approvare prima di `E1`:** decidere se (a) mantenere il Caso C rifiutato da `toMetconConfig()` finché non si autorizza una futura evoluzione di schema (**Strategia 1**), oppure (b) autorizzare esplicitamente l'eccezione transitoria **Strategia 2** (`durationSec: 0` documentato come sentinel di sola compatibilità Backup V2, coerente con `WorkoutContext.tsx:2230` e `metconIntervalR4.test.tsx:891`). La **Strategia 3** va scartata per `R5.2.2-E1` perché altera il contratto payload Backup V2.

*(Nota: per **`toMetconResultLog()`** il problema **non esiste**, perché `MetconResultLog` non ha alcun campo `durationSec`! Quindi `toMetconResultLog()` supporta già pulitamente **sia Caso A, sia Caso B, sia Caso C** senza sentinel né conflazioni.)*

---

## 5. Contratto proposto per `toMetconConfig()`

### 5.1 Firma TypeScript type-safe (senza cast insicuri)
```ts
export function toMetconConfig(
  gen: AnyGeneratedMetcon,
  variants?: readonly ExerciseVariant[]
): MetconConfig;
```
*(In alternativa, overload discriminati identici se utili ai test esistenti; poiché il tipo di ritorno è sempre `MetconConfig`, una firma unica su `AnyGeneratedMetcon` è già completamente sound e retrocompatibile con tutti i chiamanti che passano `LegacyGeneratedMetcon` / `GeneratedMetcon`.)*

### 5.2 Comportamento per ramo
1. **Guardia comune:** se `gen.status !== 'complete'`, lanciare `Error` (invariato per legacy ed esteso a `'interval'`).
2. **Ramo `LegacyGeneratedMetcon` (`type !== 'interval'`):** comportamento **100% invariato** (D7).
3. **Ramo `IntervalGeneratedMetcon` (`isIntervalGeneratedMetcon(gen)`):**
   - Rifiutare (`throw new Error(...)`) se:
     - `gen.intervalSequence === undefined` oppure `buildIntervalExecutionPlan(gen.intervalSequence)` fallisce (`!planRes.ok`);
     - `gen.isPersistableToRoutine !== true` (rispettando `gen.persistenceBlockReason` nel messaggio d'errore, D3);
     - *(secondo **Strategia 1**, raccomandata)* `planRes.value.durationSummary.durationEvaluability !== 'evaluable'` oppure `prescribedDurationSec === null || !Number.isFinite(prescribedDurationSec) || prescribedDurationSec <= 0`.
       *(In alternativa, solo se l'utente approva **Strategia 2**: accettare Caso C con `durationSec: 0` quando `gen.timeCapSec !== null && Number.isFinite(gen.timeCapSec) && gen.timeCapSec > 0`.)*
   - Calcolare i campi temporali dal **piano canonico `buildIntervalExecutionPlan(seq)`** (D6), non da `gen.durationMin * 60` (evitando arrotondamenti float):
     - `durationSec`: `planRes.value.durationSummary.prescribedDurationSec` (positivo finito; oppure `0` solo se approvata Strategia 2).
     - `timeCapSec`: `gen.timeCapSec !== null && Number.isFinite(gen.timeCapSec) && gen.timeCapSec > 0 ? gen.timeCapSec : undefined`.
     - `targetRounds`: `clonedSeq.rounds` (esplicito e coerente con la sequenza).
   - **Omettere** `emomIntervalSec` ed `emomMode` (non applicabili a `'interval'`).
   - Clonare profondamente `intervalSequence` (inclusi `stations` e `movements`) e costruire `movements` dall'ordine canonico delle stazioni (`order` crescente) preservando gli snapshot (Sezione 7).
   - Propagare `generationMetadata` come copia superficiale (se presente).
   - Non aggiungere `intervalState` né `completionRecord` (non esistono su `MetconConfig`).

---

## 6. Contratto proposto per `toMetconResultLog()`

### 6.1 Firma TypeScript type-safe
```ts
export function toMetconResultLog(
  gen: AnyGeneratedMetcon,
  variants?: readonly ExerciseVariant[]
): MetconResultLog;
```

### 6.2 Comportamento per ramo
1. **Guardia comune:** se `gen.status !== 'complete'`, lanciare `Error`.
2. **Ramo `LegacyGeneratedMetcon` (`type !== 'interval'`):** comportamento **100% invariato** (D7).
3. **Ramo `IntervalGeneratedMetcon` (`isIntervalGeneratedMetcon(gen)`):**
   - **Non** richiedere `isPersistableToRoutine === true` per la sola conversione a log in-session (un `INTERVAL` completo *prescription-only* o misto è eseguibile tramite `buildIntervalExecutionPlan()` con step `awaiting_prescription`, e `MetconResultLog` non ha `durationSec`).
   - Rifiutare (`throw new Error(...)`) se `gen.intervalSequence === undefined` oppure `buildIntervalExecutionPlan(gen.intervalSequence)` fallisce (`!planRes.ok`).
   - Clonare profondamente `intervalSequence` (`cloneIntervalSequence` puro condiviso o helper locale identico).
   - Costruire `movements` coerenti con `intervalSequence` preservando snapshot secondo la Sezione 7.
   - `timeCapSec`: `gen.timeCapSec !== null && Number.isFinite(gen.timeCapSec) && gen.timeCapSec > 0 ? gen.timeCapSec : undefined` (mai `null`, mai sostituito con `prescribedDurationSec`).
   - `targetRounds`: `clonedSeq.rounds`.
   - **Omettere** `emomIntervalSec` ed `emomMode`.
   - Valori iniziali legacy invariati (richiesti da `backupService.ts:1715-1717,1781`): `roundsCompleted: 0`, `partialReps: 0`, `elapsedTimeSec: 0`, `sensations: ''`.
   - **Omettere rigorosamente `intervalState`**, **`completionRecord`** e **`activeTimerStartedAt`** (D6: saranno creati solo dal lifecycle di esecuzione in `WorkoutContext.tsx`).
   - Propagare `generationMetadata` (se presente) come copia superficiale.

---

## 7. Analisi Snapshot-First

### 7.1 Comportamento reale verificato
- **`buildMetconMovementSemanticSnapshot()` (`src/utils/metconSemanticSnapshot.ts:107-190`):**
  - Se `variantId` è presente, cerca **esclusivamente** per ID (nessun fallback per nome). Se assente → restituisce snapshot `S1-U` (`buildUnresolvedMetconMovementSnapshot`).
  - Se risolve la variante → produce `S1-R` con `formulaVersion: 1` e chiavi ammesse in `ALLOWED_RESOLVED_SNAPSHOT_KEYS` (righe 192–214).
  - Non richiede campi estranei al contratto.
- **`classifyMetconMovementSemanticSnapshot()` (`src/utils/metconSemanticSnapshot.ts:419-453`):**
  - `undefined | null` → `S2` (`legacy_missing`).
  - Valore presente ma non valido → `S3` (`invalid`, non riscritto).
  - Valido con `variantResolved: true` → `S1-R` (`resolved`).
  - Valido con `variantResolved: false` → `S1-U` (`unresolved`).
- **`validateMetconGenerationMetadata()` (`src/utils/backupService.ts:780-806`):**
  - Richiede esattamente `engine === 'irontrack_metcon_generator'`, `rulesVersion` matching regex, `seed` non vuoto, `seedOrigin` valido e `catalogFingerprint` matching regex.
  - Il `generationMetadata` prodotto da `metconGenerator.ts:2960-2966` rispetta già integralmente tale contratto.

### 7.2 Regola di propagazione snapshot nei due adapter
- Su `gen.allMovements` e su ogni `station.movements` dentro `gen.intervalSequence`:
  - **Se `m.semanticSnapshot !== undefined && m.semanticSnapshot !== null`** (qualsiasi stato tra `S1-R`, `S1-U`, `S3`): **preservare invariato** (clonato se oggetto) — **mai** sovrascrivere o promuovere `S1-U`/`S3` a `S1-R`.
  - **Se `m.semanticSnapshot === undefined || m.semanticSnapshot === null`** (`S2` / assente su oggetto appena generato):
    - In `toMetconConfig()` / `toMetconResultLog()`, mantenere l'attuale logica **solo** per generazioni nuove: costruire con `buildMetconMovementSemanticSnapshot({ variantId: m.variantId, name: m.name, variants: targetVariants })` (che produce `S1-R` se l'ID esiste, oppure `S1-U` se mancante/ambiguo — mai `S1-R` inventato).
    - Per evitare disallineamento tra `movements` e `intervalSequence.stations[*].movements` (entrambi validati da `backupService.ts:925,1381,1713`), la clonazione profonda di `intervalSequence` deve preservare gli snapshot già presenti sulle stazioni senza reinterpretarli.
  - **Attenzione su `variants`:** nei call-site UI va sempre passata la lista viva `variants` (come già verificato dai test D1/D2 in `metconGeneratorModal.test.tsx`).

---

## 8. Analisi consumer e lifecycle

### 8.1 Mappatura delle 7 fasi del lifecycle

| Fase lifecycle | Stato attuale verificato | File coinvolti | Intervento consigliato |
|---|---|---|---|
| 1. Generazione | Pronta per `preferredType: 'interval'` (`D-R1-R2`) | `src/utils/metconGenerator.ts` | Nessuna modifica |
| 2. Anteprima risultato | Bloccata da guardia `isIntervalGeneratedMetcon` | `MetconGeneratorModal.tsx:207,312`, `MetconCustomizerModal.tsx:944`, `RoutineEditorModal.tsx:1432` | Rinviare a **`R5.3` / `E2`** (UI) |
| 3. Conversione in routine | `toMetconConfig` solo legacy; guardia blocca `INTERVAL` in UI | `MetconGeneratorModal.tsx:533`, `RoutineEditorModal.tsx:1450`, `WorkoutContext.tsx:2437` | Adapter in **`E1`**; sblocco UI in **`E2`/`R5.3`** |
| 4. Attivazione sessione | `startSession` (`WorkoutContext.tsx:1890-1940`) e `startMetconWorkout` (`1958-2028`) supportano già `type === 'interval'`! | `src/context/WorkoutContext.tsx` | **Finding preesistente:** riga `1908` promuove `mc.durationSec` in `metconLog.timeCapSec` se `mc.timeCapSec` manca (conflazione D2 su attivazione da routine — correggere in `E2`/`R5.3`) |
| 5. Init stato runtime | `WorkoutContext.tsx:1915-1916,1975-1976` e `MetconSection.tsx:111-113` creano `intervalState` da `buildIntervalExecutionPlan()` solo a runtime | `WorkoutContext.tsx`, `MetconSection.tsx` | **Già coerente con D6** |
| 6. Avanzamento stazioni | Gestito da `intervalEngine.ts` + `MetconSection.tsx:191-214,383,424` | `MetconSection.tsx`, `intervalEngine.ts` | **Già operativo (R4)** |
| 7. Completamento e salvataggio | Gestito da `completionRecord` + `WorkoutHistoryView.tsx` + `backupService.ts` | `MetconSection.tsx`, `WorkoutHistoryView.tsx`, `backupService.ts` | **Già operativo (R4)** |

### 8.2 Finding preesistenti rilevati nei consumer (FUORI perimetro `E1`)
1. **`src/components/MetconCustomizerModal.tsx:730-733`:** su `type === 'interval'` sovrascrive `draftLog.timeCapSec` con `intervalPlanRes.value.durationSummary.prescribedDurationSec ?? undefined` (conflazione D2).
2. **`src/components/MetconCustomizerModal.tsx:782-791`:** inizializza `draftLog.intervalState` durante il salvataggio dal customizer.
3. **`src/context/WorkoutContext.tsx:1908`:** quando attiva una routine `INTERVAL` senza `mc.timeCapSec`, imposta `resolvedTimeCapSec = mc.durationSec > 0 ? mc.durationSec : undefined` (promuovendo durata prescritta a time cap).
4. **`src/context/WorkoutContext.tsx:2228-2231`:** `saveActiveSessionAsRoutine` usa `prescribedDurationSec ?? 0` (sentinel preesistente su `MetconConfig.durationSec`).

### 8.3 Separazione raccomandata
**Sì**, è fortemente raccomandato separare:
- **`R5.2.2-E1` (Adapter puri e test Backup V2):** solo `toMetconConfig()`, `toMetconResultLog()`, helper puro di clonazione `intervalSequence` e test unitari/round-trip Backup V2. **Le guardie UI `isIntervalGeneratedMetcon(...)` restano attive.**
- **`R5.2.2-E2` / `R5.3` (Lifecycle UI e rimozione conflazioni D2 in `WorkoutContext`/`MetconCustomizerModal`):** rimozione guardie UI, selettore `INTERVAL` nel generatore, visualizzazione/editing D2 separati (`prescribedDurationSec` vs `timeCapSec`).

---

## 9. Analisi Backup V2

Verifica diretta su `src/utils/backupService.ts`:

| Elemento | Stato verificato | Riferimento |
|---|---|---|
| `BACKUP_SCHEMA_VERSION` | `= 2` (`LEGACY_V1_BACKUP_SCHEMA_VERSION = 1`) | righe 82–83 |
| `VALID_METCON_TYPES` | Include `'interval'` | righe 267–275 |
| `MetconConfig.intervalSequence` | **Obbligatoria** per `type === 'interval'` (validata strict via `validateIntervalSequence` + `validateMetconMovements` + `buildIntervalExecutionPlan`), **vietata** su altri tipi | righe 1366–1380, 910–938 |
| `MetconConfig.durationSec` | Richiede `isNonNegativeFinite(value.durationSec)` (`>= 0`; rifiuta `null`/`undefined`) | riga 1354 |
| `MetconResultLog.intervalSequence` | **Obbligatoria** per `type === 'interval'`, **vietata** su altri tipi | righe 1730–1764 |
| `MetconResultLog.intervalState` | **Opzionale** per `type === 'interval'` (se presente, validata strict contro `intervalPlan`; se `undefined`, **pienamente valido**), **vietata** su altri tipi | righe 1743–1763, 940–1060+ |
| `MetconResultLog.completionRecord` | **Opzionale** (se presente, validata strict + consistenza contro `intervalPlan`) | righe 1765–1777 |
| `generationMetadata` | Validata con `validateMetconGenerationMetadata()` sia su `MetconConfig` che su `MetconResultLog` | righe 780–806, 1384–1390, 1782–1788 |
| Esclusione da Backup V1 | `validateNoIntervalInLegacyV1()` rifiuta `type: 'interval'`, `intervalSequence`, `intervalState` | righe 2439–2477 |
| Compatibilità record legacy | Preservata (`VALID_LEGACY_METCON_TYPES` invariato; migrazione V1→V2 non inventa campi `interval*`) | righe 258–265, 2479–2500 |

**Gap test Backup V2 individuato:**
- `src/tests/metconIntervalR4.test.tsx:871-989` copre già il round-trip Backup V2 di una routine `INTERVAL` e di una sessione **completata** (con `intervalState` e `completionRecord`), e la migrazione V1→V2.
- **Manca ancora** un test di round-trip Backup V2 specifico per gli output freschi di **`toMetconConfig(intervalGen)`** e **`toMetconResultLog(intervalGen)`** (dove `intervalState === undefined` e `completionRecord === undefined`), comprensivo di `generationMetadata` e snapshot `S1-R`/`S1-U`.

---

## 10. Matrice delle modifiche proposte per `R5.2.2-E`

| File | Classificazione | Modifica necessaria | Motivazione | Rischio | Test necessario |
|---|---|---|---|---|---|
| `src/utils/metconGenerator.ts` | **Obbligatoria (`E1`)** | Estendere firma di `toMetconConfig()` e `toMetconResultLog()` a `AnyGeneratedMetcon`, aggiungere clonazione profonda `intervalSequence`, controlli `isPersistableToRoutine`/`planRes.ok`, separazione `durationSec` vs `timeCapSec`, omissione `emom*`/`intervalState`/`completionRecord`, preservazione snapshot senza promozione | Unico punto di conversione adapter | Basso–Medio (legacy protetto da D7) | E-T01..E-T14 |
| `src/tests/metconIntervalPipeline.test.ts` (o nuovo `src/tests/metconIntervalPersistence.test.ts`) | **Obbligatoria (`E1`)** | Aggiungere test completi degli adapter e round-trip Backup V2 per output generati non avviati | Coprire tutti i contratti D1–D7 | Basso | E-T01..E-T14 |
| `src/utils/backupService.ts` | **READ-ONLY** *(salvo scelta Strategia 3)* | Nessuna modifica | Già pienamente compatibile con `intervalSequence`, `intervalState` opzionale, `completionRecord` opzionale, V1 guard e `generationMetadata` | — | Round-trip E-T13 |
| `src/types/workout.ts` | **READ-ONLY** *(salvo scelta Strategia 3)* | Nessuna modifica | `MetconConfig` e `MetconResultLog` già supportano i campi INTERVAL | — | — |
| `src/utils/metconSemanticSnapshot.ts` | **READ-ONLY** | Nessuna modifica | Già conforme a S1-R/S1-U/S2/S3 e `formulaVersion: 1` | — | E-T10..E-T12 |
| `src/utils/intervalEngine.ts` | **READ-ONLY** | Nessuna modifica | Unico motore runtime R4 | — | — |
| `src/utils/storagePersistence.ts` | **READ-ONLY** | Nessuna modifica | Nessun impatto su chiavi storage | — | — |
| `src/components/MetconGeneratorModal.tsx` | **Rinviata (`E2` / `R5.3`)** | Mantenere guardia `isIntervalGeneratedMetcon` in `E1` | Evitare modifiche UI premature | — | — |
| `src/components/MetconCustomizerModal.tsx` | **Rinviata (`E2` / `R5.3`)** | Mantenere guardia; fissare conflazione `timeCapSec` riga 730–733 e `intervalState` riga 783 | Separazione adapter vs lifecycle UI | — | — |
| `src/components/RoutineEditorModal.tsx` | **Rinviata (`E2` / `R5.3`)** | Mantenere guardia `isIntervalGeneratedMetcon` in `E1` | Evitare modifiche UI premature | — | — |
| `src/context/WorkoutContext.tsx` | **Opzionale / Rinviata (`E2` / `R5.3`)** | In `E2`: correggere riga `1908` (non promuovere `durationSec` a `timeCapSec`) e rivedere `2230` se cambia Strategia su `durationSec` | Evitare conflazione D2 in attivazione | Medio | Test integrazione attivazione |
| `docs/audit/R5-2-2-E1-...` | **Obbligatoria (`E1`)** | Report implementazione `E1` | Tracciabilità audit | — | — |

---

## 11. Matrice dei test di accettazione per `R5.2.2-E1`

| ID | Input | Comportamento atteso | Contratto verificato | File di test |
|---|---|---|---|---|
| **E-T01** | `LegacyGeneratedMetcon` (`amrap`, `for_time`, `emom`) completo | `toMetconConfig` e `toMetconResultLog` invariati byte-per-byte | D7 | `metconIntervalPipeline.test.ts` (o `metconIntervalPersistence.test.ts`) |
| **E-T02** | `IntervalGeneratedMetcon` completo con `prescribedDurationSec: 360`, `timeCapSec: null` | `toMetconConfig`: `durationSec === 360`, `timeCapSec === undefined`, `targetRounds === seq.rounds`, no `emom*` | D2, D6 | idem |
| **E-T03** | `IntervalGeneratedMetcon` completo con `prescribedDurationSec: 360`, `timeCapSec: 600` | `toMetconConfig`: `durationSec === 360`, `timeCapSec === 600` (distinti!). `toMetconResultLog`: `timeCapSec === 600` | D2 | idem |
| **E-T04** | `IntervalGeneratedMetcon` completo Caso C (`durationMin: null`, `timeCapSec: 600`, `isPersistableToRoutine: true`) | Secondo decisione utente: **Strategia 1** → `toMetconConfig` lancia errore esplicito; **Strategia 2** → `durationSec: 0`, `timeCapSec: 600`. `toMetconResultLog` riesce in entrambi i casi con `timeCapSec: 600` | D2, D3, D4 | idem |
| **E-T05** | `IntervalGeneratedMetcon` completo Caso B (`durationMin: null`, `timeCapSec: null`, `isPersistableToRoutine: false`) | `toMetconConfig` lancia errore citando `persistenceBlockReason`; `toMetconResultLog` riesce con `timeCapSec: undefined` | D2, D3 | idem |
| **E-T06** | `AnyGeneratedMetcon` (`status !== 'complete'`) legacy e `interval` | Sia `toMetconConfig` sia `toMetconResultLog` lanciano errore | D3 | idem |
| **E-T07** | `IntervalGeneratedMetcon` senza `intervalSequence` o con sequenza invalida | Sia `toMetconConfig` sia `toMetconResultLog` lanciano errore | D6 | idem |
| **E-T08** | `IntervalGeneratedMetcon` valido → `toMetconResultLog` | `intervalSequence` clonata profondamente (mutare sorgente non muta output), `intervalState === undefined`, `completionRecord === undefined`, `activeTimerStartedAt === undefined`, `elapsedTimeSec === 0`, `roundsCompleted === 0`, `partialReps === 0`, `sensations === ''` | D6 | idem |
| **E-T09** | `IntervalGeneratedMetcon` con `generationMetadata` | Propagato identico (copia indipendente) in `MetconConfig` e `MetconResultLog` e accettato da `validateMetconGenerationMetadata` | D4 | idem |
| **E-T10** | Movimenti con snapshot `S1-R` | Preservati intatti (`formulaVersion: 1`, `variantResolved: true`) su `movements` e `intervalSequence.stations[*].movements` | D5 | idem |
| **E-T11** | Movimenti con snapshot assente (`S2`) e `variants` passate | Costruiti via `buildMetconMovementSemanticSnapshot`: `S1-R` se ID esiste, `S1-U` se ID mancante/sconosciuto (nessun fallback per nome) | D5 | idem |
| **E-T12** | Movimenti con snapshot `S1-U` o `S3` già presenti | Preservati invariati; **mai** promossi artificialmente a `S1-R` | D5 | idem |
| **E-T13** | Output freschi `toMetconConfig(intervalGen)` e `toMetconResultLog(intervalGen)` (senza `intervalState` / `completionRecord`) | Round-trip completo `createBackupExport` → `validateAndParseBackup` → `executeBackupRestore` con `BACKUP_SCHEMA_VERSION === 2` superato | D4, D6 | `metconIntervalR4.test.tsx` / `metconIntervalPersistence.test.ts` |
| **E-T14** | Suite regressione completa legacy (`amrap`, `for_time`, `emom`, `rounds_cap`, `tabata`, `free`) | Zero regressioni su `npx tsc --noEmit` e `npx vitest run` | D7 | Intera suite |

---

## 12. Decisioni ancora necessarie prima di `R5.2.2-E1`

Prima di avviare l'implementazione **`R5.2.2-E1`**, l'utente deve approvare esplicitamente **una** decisione sul **Caso C** (`IntervalGeneratedMetcon` con `durationMin === null`, `timeCapSec > 0`, `isPersistableToRoutine === true`):

1. **Opzione 1 (raccomandata — purezza D2+D4):** `toMetconConfig()` accetta in `E1` **solo** `INTERVAL` con `durationEvaluability === 'evaluable'` e `prescribedDurationSec > 0` (rifiutando il Caso C senza sentinel `0` e senza toccare Backup V2); contestualmente confermare se `isPersistableToRoutine` in `metconGenerator.ts` dovrà restare allineato o se l'eventuale apertura del Caso C è rinviata a una futura decisione schema.
2. **Opzione 2 (ponte transitorio Backup V2):** autorizzare esplicitamente `durationSec: 0` come sentinel *solo* per il Caso C in `toMetconConfig()` (allineato al comportamento già esistente in `WorkoutContext.tsx:2228-2231` e `metconIntervalR4.test.tsx:891`), mantenendo `timeCapSec: T` separato e senza toccare Backup V2.
3. **Opzione 3 (modifica schema — fuori scope `E1`):** rendere `MetconConfig.durationSec` opzionale/nullable per `type === 'interval'` (richiede aggiornamento coordinato di `workout.ts`, `backupService.ts` e consumer).

---

## 13. Raccomandazione architetturale conclusiva

- Procedere con **`R5.2.2-E1`** limitato **esclusivamente** agli adapter puri (`toMetconConfig()`, `toMetconResultLog()`) e ai test (incluso round-trip Backup V2 non avviato), lasciando intatte le guardie UI (`isIntervalGeneratedMetcon`), `backupService.ts`, `intervalEngine.ts`, `metconSemanticSnapshot.ts` e i 3 modal.
- Rinviare a **`R5.2.2-E2` / `R5.3`** la rimozione delle guardie UI, l'esperienza utente INTERVAL e la correzione dei finding preesistenti di conflazione D2 in `WorkoutContext.tsx:1908` e `MetconCustomizerModal.tsx:730-733,783`.

---

## 14. Verdict e STOP

**`R5.2.2-E0 — COMPLETED`**

- Tutte le analisi obbligatorie A–F sono state completate con evidenze dirette sul codice reale.
- Il contratto di `durationSec`/`timeCapSec`, gli adapter `toMetconConfig()`/`toMetconResultLog()`, Snapshot-First, Backup V2, i consumer/lifecycle e il perimetro/matrice test per `R5.2.2-E1` sono integralmente formalizzati.
- **STOP obbligatorio:** nessun file applicativo o test è stato modificato; `R5.2.2-E1` e `R5.3` non sono state avviate. In attesa della decisione dell'utente sul **Caso C** (Sezione 12) e dell'autorizzazione esplicita a procedere.

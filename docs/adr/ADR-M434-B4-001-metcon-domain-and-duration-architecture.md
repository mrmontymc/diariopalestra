# ADR-M434-B4-001 — Architettura del dominio METCON, durata contestuale e separazione timer/completamento

- **Identificativo:** `ADR-M434-B4-001`
- **Titolo:** Modello compositivo minimo, identità autonoma di RFT, durata contestuale (`durationEvaluability`), protocollo a intervalli generico e separazione `timerOutcome`/`completionState`
- **Data:** 2026-12-26
- **Stato:** `accepted (architecture)` — **solo contratti R1 introdotti**; non ancora attivato nei flussi runtime
- **Fase corrente:** `M.4.3.4-R1` (Domain model e contratti di validazione isolati)
- **Baseline verificata del motore:**
  - `METCON_GENERATOR_ENGINE_ID = 'irontrack_metcon_generator'` (`src/utils/metconGenerator.ts:96`)
  - `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (`src/utils/metconGenerator.ts:97`, invariata in R1)
  - `BACKUP_SCHEMA_VERSION = 1` (`src/utils/backupService.ts:62`, invariata in R1)
  - `.git` assente nel workspace `/app/applet` (`NO_GIT`)

---

## 1. Contesto

Gli audit `M.4.3.4-B4-A1`, `B4-D1`, `B4-D2` e `B4-D3` hanno confermato quattro limiti strutturali nel modello METCON preesistente:

1. **Union piatta sovraccaricata:** `MetconConfig['type']` e `MetconResultLog['type']` (`src/types/workout.ts:342, 432`) ammettono solo `'amrap' | 'for_time' | 'rounds_cap' | 'emom' | 'tabata' | 'free'`, fondendo identità del protocollo, strategia timer e contratto di persistenza.
2. **Durata globale rigida:** `src/utils/metconGenerator.ts:2242–2255, 2452` impone tuttora un range universale `9–15 min` su tutte le generazioni.
3. **Scadenza timer confusa con completamento:** `src/context/WorkoutContext.tsx:771–796` e `src/utils/calorieCalculator.ts:326–365` promuovono a `executionStatus = 'completed'` la sola scadenza temporale anche senza lavoro verificato o con `for_time` incompleto.
4. **Appiattimento del catalogo WOD:** `NavySealWorkout` (`src/data/navySealWorkouts.ts:15–31`) non dispone di `emomMode`, blocchi, schemi di ripetizioni, recuperi fissi o eventi multi-prova; in particolare `cf_chelsea` risolve oggi runtime `90 intervalli × 60s = 5400s (90 min)` anziché `30 min` (`all_movements`).

---

## 2. Decisioni architetturali approvate

| Codice | Decisione | Sintesi vincolante |
|---|---|---|
| **D1** | Modello compositivo minimo (Opzione B) | Preservare `origin`, riferimento catalogo, metadati descrittivi, note RX/scaled, `blocks[]`, `repScheme`, recuperi, stazioni/sequenze, buy-in/main/cash-out e strutture multi-evento. Esclusi in V1: motori generici di carico progressivo e sistemi generici di penalità annidate. |
| **D2** | Separazione timer/completamento (Opzione A) | Distinguere `timerOutcome` da `completionState` (`completed` \| `partial` \| `unverified`). L'evidenza oggettiva prevale sull'incompletezza nota; la conferma manuale non può mai contraddire un'incompletezza oggettivamente dimostrata. |
| **D3** | Rimozione limite globale `9–15 min` (Opzione A) | Nessun tetto temporale universale. Distinguere `desiredDurationSec`, `prescribedDurationSec`, `estimatedDurationSec`, `timeCapSec`, `actualElapsedSec` e `durationEvaluability`. Restano obbligatori i vincoli temporali intrinseci dei protocolli. |
| **D4** | Protocollo generico a intervalli (Opzione A) | Introdurre un contratto espressivo per stazioni, sequenze, round, ordine, ripetizione sequenze, recuperi tra stazioni/sequenze/round e stazioni temporizzate o a ripetizioni prima di estendere il generatore a `tabata` / `rounds_cap`. |
| **D5** | Correzione `cf_chelsea` (Opzione A) | Interpretare `cf_chelsea` come EMOM `all_movements` (30 minuti) mantenendo fallback legacy esplicito per record persistiti privi di `emomMode`. |
| **D6** | `RFT` autonomo | `rounds_for_time` è un protocollo distinto da `for_time`, anche se entrambi possono condividere la strategia timer ascendente (`stopwatch_up`). |
| **X1** | Tre livelli indipendenti di validazione | `structuralValidity`, `temporalFeasibility`, `durationEvaluability` sono valutati e riportati separatamente. Nessuno scoring compensa violazioni hard. |
| **X2** | Preservazione identità dei protocolli | Identità protocollo, origine, struttura interna, regole temporali, strategia timer ed esito esecuzione restano distinti. |
| **N1** | Terminologia canonica | Unico termine canonico: `durationEvaluability` (`evaluable` \| `partially_evaluable` \| `not_evaluable`). |

---

## 3. Stato reale: implementato vs ancora da implementare

### Implementato in `M.4.3.4-R1` (isolato, non attivo nei flussi runtime)

- `src/types/metconDomain.ts`: tipi e discriminated union puri del modello di dominio (`MetconProtocolKind`, `MetconOriginKind`, `MetconTimerStrategy`, `MetconWorkoutOrigin`, `MetconRepScheme`, `MetconStation`, `MetconIntervalSequenceSpec`, `MetconWorkoutBlock`, `MetconDomainWorkout`, `MetconTimingContract`, `MetconDurationEvaluability`, `MetconDomainValidationReport`, `MetconTimerOutcome`, `MetconCompletionState`, `MetconCompletionEvidenceKind`, `MetconCompletionRecord`, `MetconBlockResult`).
- `src/utils/metconDomainContracts.ts`: helper e validator puri e indipendenti da React, timer e persistenza (`getDefaultTimerStrategyForProtocol`, `validateRepScheme`, `validateIntervalSequence`, `evaluateDurationEvaluability`, `validateTimingContract`, `resolveCompletionOutcome`, `validateDomainWorkoutContracts`, `mapLegacyMetconTypeReadOnly`).
- `src/tests/metconDomainContracts.test.ts`: suite di test unitari sui nuovi contratti.

### Comportamento ancora invariato (NON implementato in R1)

- `src/types/workout.ts` e `src/types/metconEngine.ts`: **non modificati**.
- `src/utils/metconGenerator.ts`: **non modificato** (`RULES_VERSION = '2.3.0'`, vincolo `9–15 min` ancora attivo finché non sarà eseguita **R4**).
- `src/data/crossfitBenchmarkWods.ts` e `src/data/navySealWorkouts.ts`: **non modificati** (`cf_chelsea` ancora privo di `emomMode` fino a **R2**; strutture compositive popolate in **R5**).
- `src/context/WorkoutContext.tsx`, `src/utils/calorieCalculator.ts`, `src/components/MetconSection.tsx`: **non modificati** (separazione operativa timer/completamento pianificata in **R3**).
- `src/components/RoutineEditorModal.tsx`, `src/components/MetconCustomizerModal.tsx`, `src/components/MetconGeneratorModal.tsx`: **non modificati**.
- `src/utils/backupService.ts`, `src/components/WorkoutHistoryView.tsx`, `src/utils/pdfExport.ts`: **non modificati** (pianificati in **R6** e **R7**).
- Principi Snapshot-First `S1-R`, `S1-U`, `S2`, `S3`: preservati integralmente.

---

## 4. Contratto delle sequenze a intervalli (8 casi ADR)

`MetconIntervalSequenceSpec` rappresenta in modo non ambiguo:

1. **Recupero dopo ogni stazione:** `station.restAfterSec > 0` (solo con `restMode === 'after_each_station'` oppure esplicitamente per stazione, senza duplicazione ambigua).
2. **Recupero dopo una sequenza completa:** `restAfterSequenceSec > 0` (con `restMode === 'after_sequence'`).
3. **Recupero dopo ogni round:** `restBetweenRoundsSec > 0` (con `restMode === 'between_rounds'`, `includeFinalRest: false` di default).
4. **Assenza di recupero tra round:** `restMode === 'none'` (nessun recupero residuo positivo ammesso).
5. **Ripetizione di una sequenza:** `repeatMode: 'full_sequence' | 'per_station'` con `rounds >= 1`.
6. **Stazioni basate su durata:** `completionTrigger: 'duration'` con `workSec > 0` obbligatorio.
7. **Stazioni basate su ripetizioni:** `completionTrigger: 'prescription'` senza `workSec` inventato.
8. **Sequenze miste:** `stations[]` contenenti sia `'duration'` sia `'prescription'` (`durationEvaluability` risultante: `'partially_evaluable'`).

*Semantiche differibili (non implementate in V1):* progressioni automatiche di carico per round (`cf_bear_complex`), penalità EMOM annidate (`cf_kalsu`), recuperi adattivi basati su frequenza cardiaca.

---

## 5. Confine tra contratti legacy e nuovi contratti

- I tipi legacy `MetconConfig` / `MetconResultLog` continuano a governare persistenza e runtime finché le fasi successive non verranno autorizzate.
- `mapLegacyMetconTypeReadOnly()` è una utility pura di sola lettura: non riscrive record storici e non deduce mai `'rounds_for_time'` automaticamente da un record legacy `'for_time'` privo di indicazione esplicita di catalogo.
- Nessun nuovo campo persistente è introdotto in R1.

---

## 6. Roadmap R1–R7

- **R1** — Domain model e contratti di validazione *(fase corrente: tipi puri, validator puri, test unitari, questo ADR)*.
- **R2** — `cf_chelsea` (`all_movements`), selettore `emomMode` in `RoutineEditorModal`, preset `tabata_speed`, `variants` live e lifecycle UI del Customizer.
- **R3** — Separazione operativa `timerOutcome`/`completionState`, helper condiviso timer ascendente `for_time`/`rounds_for_time`, blocco conferma manuale contraddittoria.
- **R4** — Protocollo generico `interval` e rimozione del limite globale `9–15 min` nel generatore.
- **R5** — Preservazione strutturale dei benchmark CrossFit e Navy SEAL.
- **R6** — Validazione condivisa nei flussi runtime, backup, persistenza e snapshot.
- **R7** — Storico, PDF, regressioni integrate e audit finale.

---

## 7. Questioni sorgente ancora aperte

1. **`seal_pst` (`src/data/navySealWorkouts.ts:374`):** durata numerica del recupero tra prova 1 (500y nuoto / 1000m vogatore) e prova 2 (push-up) non esplicitata nella sorgente.
2. **`cf_fight_gone_bad` (`src/data/crossfitBenchmarkWods.ts:815`):** confermare `includeFinalRest = false` coerente con `timeCapSec: 1020` (`17 min`).
3. **`seal_adam_brown` (`src/data/navySealWorkouts.ts:203–211`):** secondo blocco di 24 Box Jump presente in `rxNote` ma assente in `movements[]`.
4. **Doppia unità carico uomo/donna (es. `seal_adam_brown`, `cf_fran`):** fuori perimetro V1 (resta in `rxNote`).
5. **Ereditarietà `allowedFormats` in `src/data/defaultVariants.ts`:** 26 occorrenze di `'for_time'` da valutare esplicitamente quando `'rounds_for_time'` e `'interval'` entreranno nei flussi runtime (R4/R5).
6. **Residuo D-4 (`src/utils/backupService.ts:704–710`):** allineamento tra backup e validator per `durationSec` su testo libero non parsabile (R6).

# MCP-0 — Matrice delle Decisioni (`OQ-1`–`OQ-8`) e Roadmap Tecnica Proposta

**Data:** 28 dicembre 2026  
**Workspace:** `/app/applet` (`mrmontymc/diariopalestra`)  
**Stato:** `PROPOSED / FORMALIZED — NO IMPLEMENTATION AUTHORIZED`  
**ADR di riferimento:** `docs/adr/ADR-M434-MCP-0-movement-count-and-duration-policy.md`

> **Legenda stati:** `PROD-APPROVED` (approvato dal prodotto) · `ARCH-FORMALIZED` (contratto definito in MCP-0) · `NOT-IMPLEMENTED` (assente nel codice) · `OPEN-PARAMS` (parametri numerici/algoritmici ancora da approvare) · `SEPARATE-FINDING` (fuori perimetro MCP).

---

## 1. Matrice delle decisioni `OQ-1` – `OQ-8`

| ID | Decisione | Stato | Motivazione | Contratti coinvolti | Implicazioni tecniche | Rischi | Dipendenze | Fase futura candidata |
|---|---|---|---|---|---|---|---|---|
| **OQ-1** | Multi-cardio canonico basato su array: `cardios[]` in `CandidateTuple`, `cardioMovements[]` in `GeneratedMetconBase`; proprietà singolari `cardio` / `cardioMovement` solo come proiezioni read-only quando `length === 1`. | `PROD-APPROVED` · `ARCH-FORMALIZED` · `NOT-IMPLEMENTED` | Eliminare il tetto strutturale `0..1` cardio e impedire doppie fonti di verità. | `CandidateTuple`, `GeneratedMetconBase`, `ScoredCompositionResult`, `buildCanonicalMetconValidationKey`, `validateGeneratedMetcon`, `MetconGeneratorModal` (`51` occorrenze di `cardioMovement` in `src/` non-test). | Aggiornare `getCanonicalMovements`, `getCanonicalTupleKey`, cache key `cr:`, validatore `interval` (`1092`) e legacy (`1218, 1399`), ramo `interval` (`3021-3029`), testi assemblaggio e consumer UI. `cardioMovement` diventa `undefined` quando `length >= 2`. | Regressione sui consumer legacy o promozione silenziosa del primo cardio; crescita spazio combinatorio. | `MCP-1` (contratti) → `MCP-2` (engine) → `MCP-6` (UI). | **`MCP-2`** (engine) + **`MCP-6`** (UI) |
| **OQ-2** | Massimo `6` movimenti distinti complessivi (`functionalCount + cardioCount <= 6`, totale sempre derivato). Ceiling non target, nessuna distribuzione preset, scelta adattiva, esenzione D6 per WOD predefiniti/storici/legacy. | `PROD-APPROVED` · `ARCH-FORMALIZED` · `NOT-IMPLEMENTED` | Rendere coerente D1 tra funzionali e cardio senza campi contraddittori né preset rigidi. | `MetconGenerationRequest`, `NormalizedMetconGenerationRequest`, `GeneratorOptions`, `normalizeMetconGenerationRequest`, diagnostica (`requestedCardinality`, `selectedCardinality`, `actualCardinality`). | Sostituire il vincolo `0..3` / `2..3` con `functionalCount` + `cardioCount` opzionali e predicato puro `distinctCount <= 6`. Nessuna modifica a `NAVY_SEAL_WORKOUTS`, `CROSSFIT_BENCHMARK_WODS`, `ALL_CROSSFIT_WODS`. | Confusione tra cardinalità richiesta / scelta / effettiva; falsi `insufficient_candidates` con `n = 5..6` su pool ristretti (`0` func `secondi` sotto D1-A). | `MCP-0` approvato. | **`MCP-1`** (contratti) + **`MCP-2`** (engine) |
| **OQ-3** | `interval`: durata prescritta deterministica canonica dal runtime R4 se `evaluable`; se non deterministica (`partially_evaluable` / `not_evaluable`), `prescribedDurationSec === null` e vincolo tramite `timeCapSec` esplicito `> 0` (senza sostituire la durata prescritta né usare sentinelle). | `PROD-APPROVED` · `ARCH-FORMALIZED` · `NOT-IMPLEMENTED` | Rispettare D5 e impedire stime inventate per stazioni a sola prescrizione. | `IntervalGeneratedMetcon`, `isPersistableToRoutine` (`3043-3050`), `toMetconConfig()` (`4427-4436`), `toMetconResultLog()` (`4342-4361`), `MetconIntervalOptions`, `metconIntervalComposer.ts`. | Verificare `deterministicKnownDurationSec <= maxDurationSec`; richiedere `timeCapSec > 0` esplicito quando consentito e durata non deterministica; **allineare la discrepanza** tra `isPersistableToRoutine === true` (con solo `timeCapSec`) e `toMetconConfig()` che oggi lancia eccezione (Strict D2 / Backup V2). | Disallineamento UX tra attivazione live e salvataggio in routine; nessun default sentinella. | `OQ-4`, `OQ-7`, contratto Backup V2 invariato. | **`MCP-3`** (policy temporale) + **`MCP-6`** (consumer/persistenza) |
| **OQ-4** | `for_time`: preservare compatibilità legacy (`durationMin` / `MetconConfig.durationSec` = alias storico di `timeCapSec`) senza rompere Backup V2; separare concettualmente nel modello interno `prescribedDurationSec` (assente) e `timeCapSec`. | `PROD-APPROVED` · `ARCH-FORMALIZED` · `NOT-IMPLEMENTED` | Evitare rotture retroattive sui record salvati preservando al contempo D5 nel dominio. | `assembleAndValidateCandidate` (`2435`), `metconValidation.ts` (`1180`), `toMetconConfig` (`4457-4459`), `toMetconResultLog` (`4380`), `metconTiming.ts` (`666-668`), `backupService.ts` (`1357`), `MetconCustomizerModal.tsx`. | Documentare la semantica alias nei contratti; non estendere l'accoppiamento a nuovi formati; eventuale separazione persistente di `for_time` rimandata a fase Backup V2 dedicata. Nota: sentinelle `0` in fallimenti legacy (`501-502, 3820-3821`) da tracciare senza toccare i successi `complete`. | Persistenza dell'ambiguità storica finché Backup V2 resta invariato; `targetRounds` oggi fissi `3/4/5` per intensità indipendentemente da `n` e durata. | Nessuna migrazione Backup V2 autorizzata. | **`MCP-3`** (confini runtime/generatore) + fase futura separata per eventuale Backup V3 |
| **OQ-5** | Pareto 5D invariato (nessuna 6ª dimensione, `totalScore: null`); comparabilità ristretta alla stessa coppia `(functionalCount, cardioCount)`; ordinamento sequenziale stazioni esterno allo scoring. | `PROD-APPROVED` · `ARCH-FORMALIZED` · `NOT-IMPLEMENTED` | Eliminare il bias strutturale `O(n)` vs `O(n²)` tra cardinalità differenti senza alterare le 5 dimensioni approvate. | `metconCompositionSelector.ts` (`SCORE_DIMENSIONS`, `selectScoredComposition`), `metconCompositionScorer.ts` (`scoreMotorPattern`, `scoreMuscleDistribution`, `scoreProfileAffinity`), `metconIntervalComposer.ts` (`stationOrderingApplied`). | Oggi `selectScoredComposition()` riceve un pool unico e **non partiziona** per `(f, c)`. Occorrerà partizionare esplicitamente prima della dominanza Pareto (oppure far passare un solo bucket `(f, c)` dal generatore). `hasCardio` booleano va rivalutato per `>= 2` cardio (senza cambiare numero dimensioni). | Frontiere più piccole se si partiziona su pool scarsi; rischio errore se si mescolano bucket in fallback. | `OQ-1`, `OQ-2`. | **`MCP-2`** (engine / selector) |
| **OQ-6** | Fallback differenziato: richiesta **esplicita** → nessuna riduzione/sostituzione silenziosa (fallimento diagnostico); scelta **adattiva** → riduzione progressiva controllata della cardinalità rispettando stimolo, vincoli hard e budget `64`. | `PROD-APPROVED` · `ARCH-FORMALIZED` · `NOT-IMPLEMENTED` | Rispettare il controllo utente («il motore propone, l'utente decide») senza mascherare richieste infattibili. | `runControlledFallbackForFormat` (`2107-2379`), `runControlledFallbackForInterval` (`3294-3465`), `MetconFallbackDiagnostics`, `metconUiOptions.ts` (`755-761`). | Rimuovere l'hardcoding `initialTargetCount === 3 -> 2` nel percorso adattivo; preservare blocco totale su richieste esplicite; **preservare invariante D1-A** (`d1a_interval_excludes_conditional`) su `interval` L2. | Tentativi extra che consumano budget `64` se la scala di riduzione non è deterministica e limitata. | `OQ-2`, `OQ-5`, budget globale `64`. | **`MCP-2`** (engine fallback) |
| **OQ-7** | Runtime `INTERVAL` R4 resta unica fonte canonica della timeline (`buildIntervalExecutionPlan()`). Discrepanza `intervalEngine.ts:374` (`estimatedDurationSec: prescribedDurationSec`) tracciata ma **non corretta** in MCP-0. | `PROD-APPROVED` · `ARCH-FORMALIZED` · `PENDING DEDICATED PHASE` | Evitare modifiche rischiose al runtime R4 durante una fase documentale; mantenere D5 coerente. | `src/utils/intervalEngine.ts:374`, `src/types/metconDomain.ts:198, 345`, `src/utils/metconDurationPolicy.ts:353, 361, 373, 646`, `src/utils/metconDomainContracts.ts:559-564`, `src/tests/metconIntervalR4.test.tsx:364, 401`. | Sito unico in `src/` che valorizza `estimatedDurationSec` in modo non-null. La correzione verso `null` (o alias deprecato documentato) richiede audit test R4 dedicato. | Rottura di test o consumer futuri che leggessero `durationSummary.estimatedDurationSec` aspettandosi la durata prescritta. | Approvazione esplicita della fase dedicata `MCP-R4C`. | **`MCP-R4C`** (fase isolata runtime R4) |
| **OQ-8** | Limite iniziale `35'` solo blocco METCON in assenza di storico affidabile; progressione futura basata esclusivamente su dati reali registrati e verificati (non `WorkoutSessionLog.durationSec`, non `planned`/`skipped`, non inferenze). | `PROD-APPROVED` (principio) · `OPEN-PARAMS` · `NOT-IMPLEMENTED` | Evitare prescrizioni iniziali eccessive e basare eventuali sblocchi solo su capacità dimostrata. | `metconDurationPolicy.ts`, `metconContextAnalyzer.ts` (`1125-1210`), `MetconResultLog`, `MetconCompletionRecord`, `intervalState.stationResults`, `semanticSnapshot`. | Baseline `35'` applicabile subito in `MCP-3` (policy pura senza algoritmo D3). Tutti i parametri D3 (algoritmo, `K`, finestra `W`, `Δ`, soglie `evidenceKind`, outlier, regressione, gestione legacy/importati) **restano non approvati**. | Falsi sblocchi da record legacy euristici (`finishedBeforeCap \|\| session.completed`) o timer dimenticati aperti. | Approvazione scritta dei parametri D3 prima di `MCP-4`. | **`MCP-3`** (baseline `35'`) + **`MCP-4`** (progressione D3) |

### Tracciamento separato — Finding `E1` (fuori perimetro MCP)

| ID | Descrizione | Stato | Riferimento verificato | Fase candidata |
|---|---|---|---|---|
| **E1-SF** | `resolveIntervalMovementForPersistence()` delega a `buildMetconMovementSemanticSnapshot()`, che esegue fallback per `name` quando `variantId` è assente/vuoto e trova match univoco in catalogo (in contrasto col commento ID-only). | `SEPARATE-FINDING` · `OPEN` · **NON modificato** | `src/utils/metconGenerator.ts:4242-4262`, `src/utils/metconSemanticSnapshot.ts:130-140` | Fase correttiva dedicata E1 (separata da `MCP` e da `R5.3`). |

---

## 2. Roadmap tecnica proposta (prefisso non conflittuale `M.4.3.4-MCP-*`)

> **Verifica anti-conflitto:** le fasi esistenti in `docs/audit/` coprono `R5-1`, `R5-1-1`, `R5-2-D0`, `R5-2-1`, `R5-2-2-A..E1`, `R5-P2`. Il prefisso **`R5.3`** resta riservato. Questa roadmap usa il prefisso autonomo **`MCP`**. **Nessuna fase sotto è autorizzata all'esecuzione da MCP-0.**

### `MCP-0` — Architectural Decision Formalization *(corrente)*
- **Stato:** completata in `STRICT READ-ONLY` (in attesa di revisione).

### `MCP-1` — Contratti puri di cardinalità, multi-cardio e policy durata baseline
- **Obiettivo:** estendere i tipi e la normalizzazione in modo retrocompatibile (`functionalCount`, `cardioCount`, derivazione `total <= 6`, struttura `cardios[]`/`cardioMovements[]` con proiezione singolare derivata, helper puro `resolveInitialMaxMetconDurationMin()` = `35'`), senza modificare ancora logica runtime, scoring, fallback o UI.
- **File autorizzati (previsti):** `src/types/metconEngine.ts`, `src/utils/metconProfiles.ts`, `src/utils/metconDurationPolicy.ts`, test mirati (`metconProfiles.test.ts`, `metconDurationPolicy.test.ts`).
- **Dipendenze:** approvazione `MCP-0`.
- **Invarianti:** nessun breaking change legacy (`2 | 3` e `[9..15]` default intatti), nessun terzo campo `totalMovementCount`, Backup V2 invariato.
- **Criteri di accettazione & test:** normalizzazione `0..6` con somma `<= 6`, rifiuto `> 6` o valori invalidi, derivazione esatta cardinalità, risoluzione baseline `35'` senza sentinelle.
- **Condizioni di STOP:** se emerge necessità di modificare `backupService.ts`, `WorkoutContext.tsx`, `defaultVariants.ts` o `intervalEngine.ts`.

### `MCP-2` — Spazio di ricerca multi-cardio, composer, Pareto per `(f, c)`, validatore `<= 6` e fallback L1 adattivo
- **Obiettivo:** abilitare generazione fino a `6` movimenti distinti con `0..N` cardio (`cardios[]`/`cardioMovements[]`), pruning deterministico per `(f, c)` entro budget `64` / `2400` tuple, partizione Pareto 5D intra-`(f, c)`, validazione `distinctCount <= 6` e fallback L1 differenziato esplicito vs adattivo.
- **File autorizzati (previsti):** `src/utils/metconSpaceGenerator.ts`, `src/utils/metconCompositionScorer.ts`, `src/utils/metconCompositionSelector.ts`, `src/utils/metconValidation.ts`, `src/utils/metconGenerator.ts` (sezioni pipeline/fallback/cache key), test mirati di spazio/scorer/selector/generator/interval/determinismo.
- **Dipendenze:** `MCP-1`.
- **Invarianti:** 5 dimensioni Pareto, `totalScore === null`, budget globale `64`, cache prima del budget, namespace `v1|` / `v2|interval|`, D1-A `interval` (`d1a_interval_excludes_conditional`), `cardioMovement === undefined` quando `length >= 2`, nessuna modifica a `metconHardFilter.ts` / `defaultVariants.ts` / WOD D6.
- **Criteri di accettazione & test:** `6F+0C`, `5F+1C`, `4F+2C`, `3F+3C` (dove catalog-feasible), rifiuto `7`, dedup stazioni ripetute `interval`, zero bias cross-cardinalità, fallback esplicito = errore chiaro, fallback adattivo = riduzione controllata, determinismo invariato.
- **Condizioni di STOP:** se lo spazio combinatorio richiede aumento di budget `64` o `2400` o modifica delle 5 dimensioni Pareto.

### `MCP-3` — Policy temporale `35'` baseline e fattibilità congiunta sui 4 formati
- **Obiettivo:** applicare il tetto iniziale `35'` (`2100s`) a `amrap`, `for_time`, `emom`, `interval`, gestire `interval` non deterministico con `timeCapSec` esplicito senza sentinelle (OQ-3), documentare la compatibilità `for_time` (OQ-4) e verificare congiuntamente `n × durata × formato` (es. divisibilità EMOM `n = 6`).
- **File autorizzati (previsti):** `src/utils/metconDurationPolicy.ts`, `src/utils/metconTiming.ts`, `src/utils/metconIntervalComposer.ts` (solo guardia max durata opzionale), `src/utils/metconGenerator.ts` (pre-check durata + riallineamento `isPersistableToRoutine`), `src/utils/metconValidation.ts`, test temporali dedicati.
- **Dipendenze:** `MCP-1`, `MCP-2`.
- **Invarianti:** nessuna modifica a `intervalEngine.ts` né a Backup V2; nessun clamp silenzioso di durate `> 35'`; distinzione rigida delle 5 durate; nessuna stima inventata per `prescription_only`.
- **Criteri di accettazione & test:** accettazione `<= 35'`, rifiuto esplicito `> 35'` su 4 formati, `interval` `partially_evaluable` con `deterministicKnownDurationSec > 2100s` rifiutato, `interval` non deterministico con `timeCapSec` valido gestito correttamente senza promozione a `durationSec`, EMOM `n = 6` divisibilità.
- **Condizioni di STOP:** se `for_time` o `interval` richiedono modifiche allo schema Backup V2 o a `intervalEngine.ts`.

### `MCP-R4C` — Chiarimento/allineamento isolato runtime R4 (`intervalEngine.ts:374`) *(opzionale, separata)*
- **Obiettivo:** risolvere la discrepanza `estimatedDurationSec: prescribedDurationSec` (`src/utils/intervalEngine.ts:374`) portandolo a contratto D5 pulito (`null` in assenza di modello di stima) o formalizzando ufficialmente la deprecazione, verificando tutti i test/consumer R4.
- **File autorizzati (previsti):** `src/utils/intervalEngine.ts` (solo riga `374` e JSDoc), test R4 coinvolti.
- **Dipendenze:** approvazione esplicita della modifica runtime R4.
- **Invarianti:** nessuna modifica a logica step/timer/rest/completion/reset di R4; nessuna duplicazione di `buildIntervalExecutionPlan()`.
- **Condizioni di STOP:** se emergono consumer di persistenza o UI che dipendono da `estimatedDurationSec` numerico.

### `MCP-4` — Analizzatore affidabilità storica & progressione durata D3 *(bloccata finché parametri D3 non approvati)*
- **Obiettivo:** implementare il modulo puro che legge lo storico METCON verificabile (escludendo `WorkoutSessionLog.durationSec`, `planned`, `skipped`, legacy ambigui e anomali) e calcola il limite durata progressivo secondo i parametri formalmente approvati dall'utente.
- **File autorizzati (previsti):** nuovo helper puro (o estensione read-only `src/utils/metconContextAnalyzer.ts`), integrazione con `metconDurationPolicy.ts`, test casi limite storico.
- **Dipendenze:** `MCP-3` + **approvazione scritta di tutti i parametri D3** (algoritmo, `K`, finestra `W`, `Δ`, soglie `evidenceKind`, outlier, regressione, WOD esterni).
- **Invarianti:** nessuna scrittura nello storico, nessuna inferenza di RPE/fatica, S2/S3 non reinterpretati col catalogo corrente, assenza di dato ≠ `0`.
- **Condizioni di STOP:** mancata approvazione dei parametri numerici/algoritmici D3.

### `MCP-5` — Adeguamento consumer UI, persistenza e messaggi diagnostici
- **Obiettivo:** aggiornare `MetconGeneratorModal.tsx` e `metconUiOptions.ts` per rendere `cardioMovements[]` (0..N), cardinalità opzionale adattiva (mai controlli obbligatori), feedback chiaro su `35'` iniziale / richieste non fattibili / `interval` non persistibile in routine senza durata deterministica (allineamento UX di OQ-3).
- **File autorizzati (previsti):** `src/utils/metconUiOptions.ts`, `src/components/MetconGeneratorModal.tsx`, eventuali consumer `cardioMovement` verificati, test UI/accessibilità.
- **Dipendenze:** `MCP-2`, `MCP-3` (opzionalmente `MCP-4` se si mostra il livello sbloccato).
- **Invarianti:** nessun impatto su WOD Benchmark / Navy SEAL (D6), nessuna esposizione automatica di `interval` finché UX/persistenza non approvate, Backup V2 invariato.
- **Condizioni di STOP:** se l'adeguamento richiede modifiche allo schema dati persistito o risolve collateralmente E1.

### `MCP-6` — Verifiche finali di regressione, round-trip e chiusura
- **Obiettivo:** suite completa Vitest, `npx tsc --noEmit`, `npm run build` (PWA/Workbox), verifica invarianti R5.2.2, round-trip Backup V2, smoke test D6 sui 64 WOD predefiniti e verifica manuale UI.
- **File autorizzati:** soli report/test di regressione se mancanti (zero refactoring codice).
- **Dipendenze:** completamento fasi approvate `MCP-1..5` (e `MCP-R4C` se eseguita).
- **Condizioni di STOP:** qualsiasi regressione P0/P1 su persistenza, Snapshot-First, D1-A, D6 o determinismo.

*(Nota: la correzione del finding **`E1-SF`** in `resolveIntervalMovementForPersistence()` / `metconSemanticSnapshot.ts` procede su un binario **completamente separato** dalla sequenza `MCP-1..6`.)*

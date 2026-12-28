# M.4.3.4-R5.2.2-D — INTERVAL Generator Pipeline Integration Report

- **Progetto:** IronTrack (`mrmontymc/diariopalestra`)
- **Workspace:** `/app/applet`
- **Fase:** `M.4.3.4-R5.2.2-D` (`ACT — CONTROLLED IMPLEMENTATION`)
- **Data report:** 2026-12-28
- **Stato Git:** `NO_GIT` (nessuna cartella `.git`; nessun diff Git simulabile o ispezionabile)
- **Stato ESLint:** `NO_ESLINT_CONFIG` (`npm run lint` esegue `tsc --noEmit`, non ESLint)
- **Esito fase:** **`R5.2.2-D — BLOCKED`**

---

## 1. Sintesi esecutiva

Durante l'ispezione preliminare obbligatoria del repository reale prima di qualsiasi modifica applicativa, sono emersi **3 blocchi architetturali e contrattuali dimostrati** che impediscono di implementare fedelmente il contratto di **`M.4.3.4-R5.2.2-D`** restando nel perimetro autorizzato di soli 3 file (`src/utils/metconGenerator.ts`, `src/tests/metconIntervalPipeline.test.ts`, `docs/audit/R5-2-2-D-interval-pipeline-integration-report.md`).

In applicazione della regola vincolante di **STOP** (nessun ampliamento autonomo del perimetro, nessuna modifica a file READ-ONLY, nessuna duplicazione del composer o della pipeline, nessun workaround di tipo che nasconda o scarti `IntervalGeneratedMetcon`), **nessun file di codice applicativo o di test è stato modificato**.

Il repository rimane nello stato pulito post-`M.4.3.4-R5.2.2-C-R1`.

---

## 2. Perimetro autorizzato vs file modificati

### File autorizzati in fase D
1. `src/utils/metconGenerator.ts` — **NON modificato** (STOP prima dell'implementazione).
2. `src/tests/metconIntervalPipeline.test.ts` — **NON modificato** (STOP prima dell'implementazione).
3. `docs/audit/R5-2-2-D-interval-pipeline-integration-report.md` — **Creato** (questo report).

### File creati / eliminati / modificati
- **Creati:** `docs/audit/R5-2-2-D-interval-pipeline-integration-report.md`
- **Modificati:** nessuno
- **Eliminati:** nessuno

---

## 3. Baseline verificata dei moduli a monte (pronti per fase D)

L'ispezione diretta dei file sorgente conferma che i seguenti componenti approvati nelle fasi precedenti risultano già allineati:

| Modulo | Stato verificato | Riferimenti |
|---|---|---|
| D1-A hard filter | **VERIFICATO — pronto** | `src/utils/metconHardFilter.ts:784, 933-951` (`policy.format === 'interval'` esclude `allowedFormats` legacy e `specific_formats_only` privi di `'interval'`) |
| Adapter candidato INTERVAL | **VERIFICATO — pronto** | `src/utils/metconCandidateAdapter.ts:725-756` (`toIntervalComposerCandidate()`) |
| Compatibilità composer | **VERIFICATO — allineata a D1-A** | `src/utils/metconIntervalComposer.ts:274-308` (`validateCandidateCompatibility()`) |
| Mono-cardio opt-in nel space generator | **VERIFICATO — pronto** | `src/utils/metconSpaceGenerator.ts:38, 892-899` (`allowZeroFunctionals?: boolean`) |
| Mono-cardio opt-in nel selettore Pareto | **VERIFICATO — pronto** | `src/utils/metconCompositionSelector.ts:31, 221-249` (`allowCardioOnly?: boolean`) |
| Validazione ramo `'interval'` | **VERIFICATO — pronto** | `src/utils/metconValidation.ts:1128, 1157` |
| Chiave cache canonica + lookup-before-budget | **VERIFICATO — pronto** | `src/utils/metconGenerator.ts` (`v1\|...` legacy / `v2\|interval\|...`, `lookupCached()` + `storeValidationResult()`, budget globale unico `64`) |
| Coerenza profilo / formato `'interval'` | **VERIFICATO — pronto** | `src/utils/metconTiming.ts:1185, 1190-1206, 1308-1320` (`evaluateProtocolProfileCoherence()` accetta `format: 'interval'`) |
| Risoluzione time cap `'interval'` | **VERIFICATO — pronto** | `src/utils/metconTiming.ts:653-658` (`resolveMetconTimeCapSec()` delega a `buildIntervalExecutionPlan`) |

---

## 4. Blocchi dimostrati che impongono lo STOP

### Blocco 1 (P0 — Hard Contract) — `src/utils/metconIntervalComposer.ts` (READ-ONLY) rifiuta `functionalCandidates: []`

- **File e righe:** `src/utils/metconIntervalComposer.ts:675-682`
- **Codice verificato:**
  ```ts
  if (
    !Array.isArray(input.functionalCandidates) ||
    input.functionalCandidates.length === 0
  ) {
    return fail('station_composition_failed', [
      'functionalCandidates deve contenere almeno un candidato.',
    ]);
  }
  ```
- **Impatto sul contratto di fase D:**
  - `M.4.3.4-R5.2.2-D` richiede di supportare la composizione **mono-cardio** (`functionals: []`, `cardio: <candidato>`, `allowZeroFunctionals: true`, `allowCardioOnly: true`) passando dal composer puro e non tramite una logica parallela.
  - Il composer puro R5.2.1 rifiuta qualsiasi input con `functionalCandidates.length === 0` restituendo `station_composition_failed`, anche quando `cardioCandidates` contiene un candidato cardio valido e compatibile.
  - Nota: la roadmap R5.2.2 (`docs/audit/R5-2-2-integration-preimplementation-analysis.md:529`) aveva assunto che il composer fosse già pronto per mono-cardio; la verifica diretta del codice reale smentisce tale assunzione per questo guard esplicito.
- **Alternative valutate e scartate:**
  1. *Passare il candidato cardio dentro `input.functionalCandidates`:* **scartata** perché viola la semantica del contratto `IntervalComposerInput` (`functionalCandidates` vs `cardioCandidates`) e maschera il ruolo reale della stazione cardio.
  2. *Costruire una `MetconIntervalSequenceSpec` mono-cardio dentro `metconGenerator.ts` senza chiamare `composeIntervalSequence()`:* **scartata** perché duplica la responsabilità del composer e viola il divieto esplicito di creare una seconda pipeline.
  3. *Omettere il supporto mono-cardio:* **scartata** perché viola D3 (`N >= 1` incluso mono-cardio con doppio opt-in) e i criteri di test della fase D.

---

### Blocco 2 (P0 — Public Type Contract) — Ritorno `generateRandomMetcon()` vs 3 consumer UI READ-ONLY

- **File e righe coinvolte:**
  - `src/utils/metconGenerator.ts:221`:
    ```ts
    export interface GeneratedMetcon extends LegacyGeneratedMetcon {}
    ```
  - `src/utils/metconGenerator.ts:2583`:
    ```ts
    export function generateRandomMetcon(options: GeneratorOptions = {}): GeneratedMetcon
    ```
  - **3 file UI esplicitamente READ-ONLY** assumono che `generateRandomMetcon()` restituisca sempre il contratto legacy `GeneratedMetcon` (`type: 'amrap' | 'for_time' | 'emom'`, `durationMin: number`, `timeCapSec: number`):
    1. `src/components/MetconGeneratorModal.tsx:91, 102` — `buildStandaloneGenerationFromSnapshot(): GeneratedMetcon` restituisce direttamente `generateRandomMetcon({ ..., preferredType: snapshot.typeFilter, ... })`.
    2. `src/components/MetconCustomizerModal.tsx:959-965` — passa direttamente `gen.type` a `setType(...)`, `gen.durationMin` (atteso `number`, non `number | null`) a `setTimeCapMin(...)`, e legge `gen.emomIntervalSec` / `gen.emomMode`.
    3. `src/components/RoutineEditorModal.tsx:1423, 1441` — dichiara `gen: ReturnType<typeof generateRandomMetcon>` e lo passa direttamente a `toMetconConfig(gen, variants)` (che accetta solo `GeneratedMetcon`, non `AnyGeneratedMetcon`).
- **Analisi delle alternative in `src/utils/metconGenerator.ts` senza toccare i file UI:**
  1. *Cambiare il ritorno in `AnyGeneratedMetcon`:* rompe immediatamente `tsc --noEmit` nei 3 file UI READ-ONLY sopra elencati.
  2. *Overload con `AnyGeneratedMetcon` come ultima firma:* in TypeScript `ReturnType<typeof generateRandomMetcon>` valuta l'**ultima** firma dell'overload; quindi `RoutineEditorModal.tsx:1423` inferisce `AnyGeneratedMetcon` e rompe `tsc --noEmit` su `toMetconConfig(gen, variants)` a riga `1441`.
  3. *Overload con `GeneratedMetcon` come ultima firma:* una chiamata con una variabile tipizzata `GeneratorOptions` (dove `preferredType?: MetconRuntimeValidationFormat | 'random'`) verrebbe tipizzata in modo **unsound** come `GeneratedMetcon` legacy anche quando a runtime può restituire `IntervalGeneratedMetcon`, mascherando il tipo `'interval'` e violando la regola *«Non introdurre un workaround che nasconda o scarti il risultato INTERVAL»*.
  4. *Esportare un secondo entrypoint pubblico separato (es. `generateIntervalMetcon`):* devia dal contratto di integrazione nella pipeline comune `generateRandomMetcon()` con `preferredType: 'interval'`, e introduce una seconda superficie pubblica non autorizzata (inoltre `docs/audit/R5-2-2-integration-preimplementation-analysis.md:519` aveva esplicitamente previsto la possibilità di aggiornare in modo sincrono i consumer o decidere il cambio firma pubblica).

---

### Blocco 3 (P1 — Request Normalization Contract) — `functionalCount` limitato a `2 | 3` in file READ-ONLY

- **File e righe:**
  - `src/types/metconEngine.ts:211`: `readonly functionalCount?: 2 | 3;`
  - `src/types/metconEngine.ts:236`: `readonly functionalCount: 2 | 3 | null;`
  - `src/utils/metconProfiles.ts:577-589`:
    ```ts
    let functionalCount: 2 | 3 | null = null;
    if (req.functionalCount !== undefined) {
      if (req.functionalCount !== 2 && req.functionalCount !== 3) {
        diagnostics.push({
          code: 'invalid_movement_count',
          severity: 'error',
          field: 'functionalCount',
          message: `Numero movimenti funzionali non valido: atteso 2 o 3, ricevuto "${String(req.functionalCount)}".`,
        });
      } else {
        functionalCount = req.functionalCount;
      }
    }
    ```
  - `src/utils/metconGenerator.ts:2691-2721` delega a `normalizeMetconGenerationRequest({ ..., functionalCount: options.functionalCount, ... })`.
- **Impatto sul contratto di fase D:**
  - Per abilitare `functionalCount: 0` (mono-cardio) e `functionalCount: 1` (mono-funzionale o 1 funzionale + 1 cardio) su `preferredType: 'interval'`, `normalizeMetconGenerationRequest()` e i tipi in `src/types/metconEngine.ts` rifiutano il valore a monte.
  - Rimuovere `functionalCount` dalla chiamata a `normalizeMetconGenerationRequest()` dentro `metconGenerator.ts` aggirerebbe la single source of truth lasciando `normalizedRequest.functionalCount === null` anche quando l'utente ha richiesto esplicitamente `0` o `1`.

---

## 5. Discrepanza nominale registrata (non bloccante)

- Il prompt di fase D fa riferimento al simbolo `composeMetconInterval()`.
- Nel repository reale l'unica funzione esportata dal composer puro (`src/utils/metconIntervalComposer.ts:643`) è:
  ```ts
  export function composeIntervalSequence(
    input: IntervalComposerInput
  ): IntervalComposerResult
  ```
- La verifica `grep -rnIE 'function compose(Interval|Metcon)' src/utils/` conferma l'assenza di qualsiasi `composeMetconInterval`.

---

## 6. Modifiche interne già individuate in `src/utils/metconGenerator.ts` (in attesa di sblocco)

Quando i blocchi sopra saranno autorizzati, le modifiche previste in `src/utils/metconGenerator.ts` sono già circoscritte e chiaramente mappate:
1. Estendere `GeneratorOptions`:
   - `preferredType?: MetconRuntimeValidationFormat | 'random'`
   - `functionalCount?: 0 | 1 | 2 | 3` (solo per `preferredType === 'interval'`; i formati legacy restano vincolati a `2 | 3`)
   - `allowZeroFunctionals?: boolean` (opt-in esplicito)
   - `allowCardioOnly?: boolean` (opt-in esplicito)
2. Mantenere `selectCandidateFormatOrder()` invariata (nessuna auto-selezione di `'interval'` su `'random'` o omesso, decisione D5).
3. Allargare `nominalCount` e `runControlledFallbackForFormat()` per gestire `targetCount` `0..3` esclusivamente nel ramo `format === 'interval'`, preservando L0/L1/L2, budget globale unico `64`, `globalValidationCache` (`v2|interval|...`) e selezione Pareto a 5 dimensioni con `totalScore: null`.
4. Chiamare `toIntervalComposerCandidate()` + `composeIntervalSequence()` nella fase di assembly per `format === 'interval'`, propagando `intervalSequence`, `executionPlan`, `intervalDurationSummary`, `timingContract`, `temporalFeasibility` e `profileCoherence` (già pronta in `evaluateProtocolProfileCoherence()`).
5. Restituire `IntervalGeneratedMetcon` con nullability D2 (`durationMin: number | null`, `timeCapSec: number | null`, zero sentinel `0`) anche sui rami di errore / `inventory_unspecified` / `invalid_options` / `insufficient_candidates` / `missing_cardio` quando `preferredType === 'interval'`.
6. NON modificare `toMetconConfig()` né `toMetconResultLog()` (riservati a `R5.2.2-E`).

---

## 7. Perimetro minimo proposto per sbloccare `M.4.3.4-R5.2.2-D`

Per completare `R5.2.2-D` in modo pulito, type-safe e privo di workaround, si richiede l'autorizzazione esplicita ad aggiungere i seguenti file al perimetro (mantenendo invariati `defaultVariants.ts`, `backupService.ts`, `intervalEngine.ts`, `metconSemanticSnapshot.ts`, `metconCompositionScorer.ts`, `metconValidation.ts`, `metconHardFilter.ts`, `metconSpaceGenerator.ts`, `metconCompositionSelector.ts`):

1. **`src/utils/metconIntervalComposer.ts`** *(fix minimo e mirato)*:
   - Consentire `functionalCandidates: []` esclusivamente quando `cardioCandidates` contiene almeno 1 candidato valido (`totalCandidates >= 1`), preservando il rifiuto di liste entrambe vuote (`station_composition_failed`) e tutte le invarianti DD-R5.2-01..08.
   - *(Opzionale: aggiungere 1 test mirato in `src/tests/metconIntervalComposer.test.ts` per la composizione mono-cardio pura.)*
2. **`src/types/metconEngine.ts`** *(allargamento tipo minimo)*:
   - Estendere `functionalCount` su `MetconGenerationRequest` / `NormalizedMetconGenerationRequest` a `0 | 1 | 2 | 3` (oppure confermare che `0 | 1` resti accettato nella normalizzazione solo con `preferredFormat === 'interval'`, preservando `invalid_movement_count` per i formati legacy).
3. **`src/utils/metconProfiles.ts`** *(validazione coerente per `'interval'`)*:
   - In `normalizeMetconGenerationRequest()`, ammettere `functionalCount` `0 | 1` solo quando `preferredFormat === 'interval'` (mantenendo l'errore `invalid_movement_count` per `amrap` / `for_time` / `emom` / `random` / omesso).
4. **Decisione esplicita sul contratto pubblico di `generateRandomMetcon()`** — due opzioni:
   - **Opzione 4A (raccomandata — coerenza totale D2, nessuna ambiguità di tipo):** cambiare il ritorno di `generateRandomMetcon()` in `AnyGeneratedMetcon` (`LegacyGeneratedMetcon | IntervalGeneratedMetcon`) e applicare **guardie TS minime** (nessuna UX R5.3, nessuna modifica a `toMetconConfig`/`toMetconResultLog`) nei 3 caller UI:
     - `src/components/MetconGeneratorModal.tsx` (guardia `isLegacyGeneratedMetcon`)
     - `src/components/MetconCustomizerModal.tsx` (guardia `isLegacyGeneratedMetcon`)
     - `src/components/RoutineEditorModal.tsx` (guardia `isLegacyGeneratedMetcon`)
   - **Opzione 4B (solo se si vuole rimandare qualsiasi modifica UI a `R5.2.2-E`):** autorizzare un entrypoint puro di transizione o una firma tipizzata esplicita per la fase D, accettando la riconciliazione finale in `R5.2.2-E`. *(Sconsigliata se si desidera un'unica superficie `generateRandomMetcon()` senza duplicazioni.)*

*(Nota: `src/utils/metconGenerator.ts` e `src/tests/metconIntervalPipeline.test.ts` restano già inclusi nel perimetro D.)*

---

## 8. Verifiche eseguite in questa sessione

| Verifica | Comando / Attività | Exit code | Risultato |
|---|---|---|---|
| Ispezione codice sorgente | `view_file` + `grep` su `metconGenerator.ts`, `metconIntervalComposer.ts`, `metconProfiles.ts`, `metconTiming.ts`, `metconSpaceGenerator.ts`, `metconCompositionSelector.ts`, `metconCandidateAdapter.ts`, `metconHardFilter.ts`, `metconValidation.ts`, `types/metconEngine.ts`, `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx`, `docs/audit/R5-2-2-integration-preimplementation-analysis.md` | `0` | Completata; 3 blocchi reali dimostrati con righe esatte |
| TypeScript check baseline | `npx tsc --noEmit` | `0` | Superato senza errori (nessuna modifica codice applicativo effettuata) |
| ESLint reale | — | — | **NON ESEGUITO** (`NO_ESLINT_CONFIG`) |
| Suite Vitest / nuovi test D | — | — | **NON ESEGUITI** (nessuna modifica codice applicativo effettuata; stato precedente post-`C-R1`: `84/84` file, `1213/1213` test **DICHIARATI** dalla fase precedente) |
| Build di produzione / PWA | — | — | **NON ESEGUITA** (nessuna modifica codice applicativo effettuata; stato precedente post-`C-R1`: exit `0` **DICHIARATO** dalla fase precedente) |
| Diff Git | — | — | **NON ESEGUITO** (`NO_GIT`) |

---

## 9. Verdetto e STOP obbligatorio

**`R5.2.2-D — BLOCKED`**

- **Motivazione sintetica:** impossibile soddisfare fedelmente il contratto `R5.2.2-D` (mono-cardio via `composeIntervalSequence()`, `functionalCount: 0..3`, ritorno tipizzato `IntervalGeneratedMetcon` senza workaround unsound) restando nel solo perimetro di 3 file senza violare i file esplicitamente READ-ONLY.
- **Azioni NON effettuate:** nessun file di codice o test modificato, nessun workaround introdotto, `R5.2.2-E` non avviata, nessuna auto-accettazione dichiarata.
- **STOP** in attesa di decisione esplicita e autorizzazione dell'utente sul perimetro minimo sbloccante (Sezione 7).

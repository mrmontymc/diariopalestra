# MCP-2-C0 — Multi-Movement Generator & UI Integration: Implementation Readiness Audit

**Fase:** `M.4.3.4-MCP-2-C0`  
**Modalità:** STRICT READ-ONLY — Architectural Implementation Audit  
**Workspace verificato:** `/app/applet` (`NO_GIT`, `NO_ESLINT_CONFIG`)  
**Baseline verificata:** `MCP-0`, `MCP-1`, `MCP-1-R1`, `MCP-2` Design Gate, `MCP-2-DA-R1` (`docs/adr/ADR-M434-MCP-2-multi-movement-decisions.md`), `MCP-2-A`, `MCP-2-A-R1`, `MCP-2-A-R2`, `MCP-2-B`, `MCP-2-B-R1`.  
**Controllo TypeScript eseguito su codice invariato:** `npx tsc --noEmit` -> **exit `0`** (nessun file sorgente, test, config o catalogo modificato).

---

## 1. Architettura attuale e flusso end-to-end

### 1.1 Stato dei moduli già pronti al multi-movimento (`[VERIFIED]` / `[IMPLEMENTED]`)

Le fasi precedenti hanno portato al supporto multi-cardio e `0..6` i moduli puri a monte e a valle del runtime:

1. **Contratti richiesta (`src/types/metconEngine.ts:208-255`, `src/utils/metconProfiles.ts`):**
   - `MetconMovementCountValue = 0 | 1 | 2 | 3 | 4 | 5 | 6` e `METCON_MAX_TOTAL_MOVEMENTS = 6`.
   - `normalizeMetconGenerationRequest()` normalizza `undefined -> null` (adattivo), distingue `0` esplicito da `null`, applica il vincolo `functionalCount + cardioCount <= 6`, impone minimo 2 funzionali per formati non-`interval` (inclusa validazione combinata `MCP-1-R1` quando `functionalCount` è `null` e `cardioCount > 4`) e ammette `0..6` per `preferredFormat: 'interval'`.
2. **Spazio candidati (`src/utils/metconSpaceGenerator.ts`):**
   - `CandidateTuple` (`lines 24-32, 760-787`) espone `cardios: readonly MetconCandidate[]` come fonte canonica di verità e mantiene un getter read-only `cardio` (`cardios.length === 1 ? cardios[0] : undefined`).
   - `generateCandidateSpaceWithDiagnostics()` supporta `targetCardioCount?: number` (`0..6`), `totalMovements <= 6`, exploration budget finito e `METCON_SPACE_MAX_TUPLES = 2400`, oltre alle diagnostiche `requestInfeasible` / `infeasibleReason` (`MCP-2-A-R1`, `MCP-2-A-R2`).
   - **Nota operativa critica `[VERIFIED]`:** quando `targetCardioCount === undefined` (`src/utils/metconSpaceGenerator.ts:1367-1391`), l’emissione legacy dello space generator genera **al massimo 0 o 1 cardio**, mai `>= 2`. L’esplorazione di tuple multi-cardio richiede quindi che il chiamante passi partizioni `(targetFunctionalCount, targetCardioCount)` esplicite.
3. **Scoring e Selezione (`src/utils/metconCompositionScorer.ts`, `src/utils/metconCompositionSelector.ts`):**
   - `scoreComposition()` e `selectScoredComposition()` operano nativamente su `tuple.cardios[]` e `tuple.functionals[]`, partizionano per `(functionalCount, cardioCount)`, calcolano frontiere Pareto 5D intra-partizione (`DA-1`), confrontano cross-partizione tramite 4 livelli discreti (`fallbackLevel`, `temporalEvaluability`, completezza 5D, presenza cardio binaria `soft_cardio_preference` per `DA-2`, tie-break seedato) e verificano in `MCP-2-B-R1` l’esatta corrispondenza `tuple <-> scored.candidateVariantIds` e `hasCardio`.
4. **Composizione INTERVAL (`src/utils/metconIntervalComposer.ts`):**
   - `IntervalComposerInput.cardioCandidates` (`line 94`) accetta già `readonly IntervalComposerCandidate[]`.
   - `MAX_EXACT_PERMUTATION_STATIONS = 6` (`lines 131, 465`), allineato a `METCON_MAX_TOTAL_MOVEMENTS = 6`.
   - `composeIntervalSequence()` supporta stazioni multiple cardio e funzionali, nonché `functionalCandidates.length === 0` quando `allowCardioOnly === true` e `cardioCandidates.length >= 1` (`lines 700-712`).

### 1.2 Flusso runtime end-to-end attuale e punto di strozzatura (`[VERIFIED]`)

Il flusso operativo di `generateRandomMetcon()` (`src/utils/metconGenerator.ts:3485-4224`) è oggi bloccato su un contratto **pre-multi-movimento**:

```text
UI (MetconGeneratorModal / MetconCustomizerModal / RoutineEditorModal)
  └─▶ generateRandomMetcon(options) [metconGenerator.ts:3485]
        ├─ Validazione opzioni: accetta solo functionalCount ∈ {2,3} (legacy) o {0..3} (interval); IGNORA cardioCount
        ├─ normalizeMetconGenerationRequest(...): chiamato SENZA cardioCount [line 3696]
        ├─ resolveHardFilterInventory(...)
        ├─ Selezione formato: order ∈ ['amrap'|'for_time'|'emom'] o ['interval']
        ├─ Fallback controller:
        │    ├─ runControlledFallbackForFormat() [line 2113]: targetCount 2|3, L1 solo 3->2, L2 condizionali
        │    └─ runControlledFallbackForInterval() [line 2979/3294]: targetCount 0..3, L1 solo 3->2, L2 bloccato (D1-A)
        ├─ Pipeline singola:
        │    ├─ EMOM plans: checked solo su targetCount (senza cardio) e targetCount+1 (1 cardio)
        │    ├─ Space generator: maxCardioPoolSize = 4, targetCardioCount OMESSO
        │    ├─ buildValidationWindow & getCanonicalTupleKey: leggono tuple.cardio (undefined se cardios.length >= 2)
        │    ├─ Assembly (legacy & interval): estrae e assembla un SOLO cardioMovement
        │    ├─ validateGeneratedMetcon() [metconValidation.ts]: valida solo cardioMovement singolo e non cardios[]
        │    └─ selectScoredComposition(): chiamato SENZA requestedFunctionalCount, requestedCardioCount, selectionMetadata
        └─ UI & Persistence Adapters:
             ├─ toMetconConfig() / toMetconResultLog() [lines 4226-4478]: leggono già allMovements[] / intervalSequence
             └─ MetconGeneratorModal.tsx [lines 73-1067]: renderizza cardioMovement (1 card) + functionalMovements[] e mostra chip [2 Ex, 3 Ex, Random]
```

**Conclusione diagnostica di §1:** lo strato di calcolo puro multi-cardio (`metconProfiles`, `metconSpaceGenerator`, `metconCompositionScorer`, `metconCompositionSelector`, `metconIntervalComposer`) è già implementato; l’effettivo blocco è concentrato nel layer di orchestrazione runtime (`metconGenerator.ts`), nella validazione strutturale (`metconValidation.ts`) e nel consumer UI principale (`MetconGeneratorModal.tsx` + `metconUiOptions.ts`).

---

## 2. Mappa esaustiva delle assunzioni mono-cardio

Tutte le occorrenze verificate di assunzioni mono-cardio (`[VERIFIED]`):

| File | Riga/e | Simbolo / Punto | Assunzione mono-cardio attuale | Impatto su multi-cardio (`>= 2` cardio) |
|---|---|---|---|---|
| `src/utils/metconGenerator.ts` | `166` | `GeneratedMetconBase.cardioMovement` | Esiste solo `cardioMovement?: MetconMovementItem`; manca `cardioMovements?: MetconMovementItem[]`. | Impossibile esporre più movimenti cardio in un campo strutturato dedicato. |
| `src/utils/metconGenerator.ts` | `247-274` | `GeneratorOptions` | Espone `functionalCount?: 0 \| 1 \| 2 \| 3` e nessun campo `cardioCount?: MetconMovementCountValue`. | Impossibile richiedere cardinalità cardio `0..6` dall’API pubblica del generatore. |
| `src/utils/metconGenerator.ts` | `296` | `RUNTIME_MAX_CARDIO_POOL_SIZE = 4` | Cap hard-coded a `4` varianti cardio. | Trunca i pool ammissibili (catalogo legacy ha `10` varianti / `9` `redundancyGroup` distinti -> viole `DA-4`). |
| `src/utils/metconGenerator.ts` | `438, 503, 3822, 4126, 4202` | Failure builders (`buildInvalidOptionsResult`, `buildIntervalFailureResult`, inventory block, failure output) | Impostano solo `cardioMovement: undefined`. | Assenza di `cardioMovements: []` nei risultati incompleti/falliti. |
| `src/utils/metconGenerator.ts` | `875-880, 914-916, 973-976` | `buildCanonicalMetconValidationKey()` | Serializza `cr:${cardioKey}` dal solo `candidate.cardioMovement` e raccoglie `refIds` dal solo `candidate.cardioMovement`. | Con `cardioMovements[]` popolato e `cardioMovement: undefined`, collisione/incompletezza chiave cache se `allMovements` non bastasse o se cambiassero campi derivati. |
| `src/utils/metconGenerator.ts` | `1286-1297` | `CandidateAssemblyInput` | `cardioMovement?: MetconMovementItem`; `usedFunctionalCount: 2 \| 3`. | Non accetta `cardioMovements: MetconMovementItem[]` né cardinalità funzionali `2..6`. |
| `src/utils/metconGenerator.ts` | `1435-1442` | `getCanonicalTupleKey(tuple)` | `const crKey = tuple.cardio ? tuple.cardio.variantId : ''`. | **Bug critico:** per `tuple.cardios.length >= 2`, `tuple.cardio` è `undefined`, quindi `crKey === ''`! Causa collisioni in `seenValidatedTupleKeys` (`lines 1950, 3137`) e scarti silenti di tuple valide! |
| `src/utils/metconGenerator.ts` | `1490-1497` | `buildValidationWindow()` | Filtra `t.cardio !== undefined` vs `t.cardio === undefined`. | Classifica le tuple `cardios.length >= 2` come `withoutCardio`! Inoltre non fa round-robin equo tra partizioni `(f, c)`. |
| `src/utils/metconGenerator.ts` | `1628, 1653, 1671, 1721` | `tryExecuteSinglePipelineSpec()` (EMOM) | Calcola i piani solo su `movementsCount: targetCount + 1` e `targetCount`. | Assume che il ramo con cardio abbia sempre esattamente `targetCount + 1` movimenti (1 cardio). |
| `src/utils/metconGenerator.ts` | `1822-1835` | `generateCandidateSpaceWithDiagnostics(...)` in legacy | Non passa `targetCardioCount`; passa `maxCardioPoolSize: RUNTIME_MAX_CARDIO_POOL_SIZE` (`4`). | Non genera mai tuple con `>= 2` cardio (`metconSpaceGenerator.ts:1367`). |
| `src/utils/metconGenerator.ts` | `1840-1850, 1896-1906` | Filtro `buildableTuples` & loop validazione legacy | `const usesCardio = tuple.cardio !== undefined`; `prefilteredCardio.movementById.get(tuple.cardio!.variantId)`. | Scarta tutte le tuple con `cardios.length >= 2` e non risolve array multipli di cardio. |
| `src/utils/metconGenerator.ts` | `2064` | `tryExecuteSinglePipelineSpec()` `reasons` | `if (!winningMetcon.cardioMovement && baseCardioPolicy !== 'prohibited')`. | Con `2+` cardio (`cardioMovement === undefined` per `DA-6`), emetterebbe il messaggio falso *"Nessun esercizio cardio incluso..."*! |
| `src/utils/metconGenerator.ts` | `2425-2427, 2515-2538, 2584` | `assembleAndValidateCandidate()` | `allMovements = cardioMovement ? [cardioMovement, ...functionalMovements] : [...]`; testi AMRAP/EMOM interpolano un solo `cardioMovement.repsOrDist`; `reasons` controlla `!cardioMovement`. | Non assembla `cardioMovements[]`, produce testi sbagliati con `>= 2` cardio ed emette `reasons` errato su `!cardioMovement`. |
| `src/utils/metconGenerator.ts` | `2990-2992, 3021-3029, 3072` | `tryExecuteSingleIntervalPipelineSpec()` | Passa `[toIntervalComposerCandidate(tuple.cardio)]` (`1` solo elemento); estrae `cardioVariantId = tuple.cardio?.variantId` e filtra `allMovements` escludendo un solo ID! | Con `2+` cardio, invia `[]` a `composeIntervalSequence` o classifica i cardio extra dentro `functionalMovements[]` causando fallimento in `validateIntervalGeneratedMetcon`! |
| `src/utils/metconGenerator.ts` | `3581` | `generateRandomMetcon()` errore flag | Messaggio parla di `'I flag opt-in mono-cardio (allowZeroFunctionals / allowCardioOnly)...'`. | Impreciso concettualmente quando `functionalCount = 0` ha `cardioCount >= 2` (`interval` multi-cardio solo-cardio). |
| `src/utils/metconValidation.ts` | `1071-1097` | `validateIntervalGeneratedMetcon()` | Controlla `candidate.cardioMovement` e lo richiede se `resolvedCardioMovements.length === 1`; non valida `candidate.cardioMovements[]` né vieta `cardioMovement` quando `resolvedCardioMovements.length >= 2`. | Non garantisce il contratto `DA-6` (`cardioMovements[]` + `cardioMovement` solo se `length === 1`) né il limite `<= 6`. |
| `src/utils/metconValidation.ts` | `1218-1235, 1397-1404` | `validateGeneratedMetcon()` (legacy) | `expectedAll = candidate.cardioMovement ? [candidate.cardioMovement, ...candidate.functionalMovements] : [...]`; riga `1233` richiede `!candidate.cardioMovement` per `prohibited`/`required`; righe `1399-1404` rifiutano qualunque cardio a `i > 0` o senza `cardioMovement`! | Blocca strutturalmente ogni composizione legacy con `>= 2` movimenti cardio! |
| `src/components/MetconGeneratorModal.tsx` | `654` | Testo chip `Random` | `'1 Cardio + 2/3 Funz.'` (quando `functionalCountFilter === 'random'`). | Dichiarazione falsa rispetto al comportamento adattivo multi-cardio `<= 6`. |
| `src/components/MetconGeneratorModal.tsx` | `980, 986-1036, 1046` | Sequenza esercizi renderizzata | Mostra `{currentMetcon.cardioMovement ? '1 Cardio + ' : ''}`, renderizza un solo blocco `{currentMetcon.cardioMovement && (...)}` numerato `1`, e numera i funzionali `idx + (currentMetcon.cardioMovement ? 2 : 1)`. | Ignora qualsiasi cardio aggiuntivo oltre al primo o nasconde tutti i cardio se `cardioMovement === undefined` (`DA-6` vietato). |

*(Nota verificata su altri moduli: `metconHardFilter.ts`, `metconCandidateAdapter.ts`, `metconConstraintBuilder.ts`, `metconContextBridge.ts`, `metconFeedback.ts`, `MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx`, `MetconGenerationOptionsPanel.tsx`, `backupService.ts` e `intervalEngine.ts` **NON** contengono assunzioni mono-cardio.)*

---

## 3. Mappa delle cardinalità e dei vincoli ancora da aggiornare

Stato verificato dei punti dove i limiti `2 | 3` o `0..3` sopravvivono rispetto al dominio approvato `0..6` (`MCP-1` / `MCP-1-R1` / `ADR-M434-MCP-2`):

1. **`GeneratorOptions` (`src/utils/metconGenerator.ts:250`):**
   - Attuale: `functionalCount?: 0 | 1 | 2 | 3;` — manca `cardioCount?: MetconMovementCountValue`.
   - Da aggiornare a: `functionalCount?: MetconMovementCountValue; cardioCount?: MetconMovementCountValue;`.
2. **Validazione iniziale in `generateRandomMetcon()` (`src/utils/metconGenerator.ts:3587-3620, 3696-3714`):**
   - Attuale: rifiuta `functionalCount` fuori `{2, 3}` (legacy) o `{0..3}` (`interval`) alle righe `3587-3604` prima ancora di chiamare `normalizeMetconGenerationRequest()`; inoltre **non** inoltra `cardioCount: options.cardioCount` a `normalizeMetconGenerationRequest()` (righe `3696-3714`).
   - Da aggiornare: delegare interamente la validazione `0..6` e combinata (`functionalCount + cardioCount <= 6`, minimo `2` funzionali per formati legacy e per richiesta adattiva non-`interval` per `MCP-1-R1`) a `normalizeMetconGenerationRequest({ ..., functionalCount: options.functionalCount, cardioCount: options.cardioCount })`, mantenendo per `preferredType === 'interval'` e `functionalCount === 0` il requisito degli opt-in `allowZeroFunctionals=true` & `allowCardioOnly=true` (e incompatibilità con `cardioPolicy='prohibited'`).
   - **Attenzione su `preferredType: 'random' | undefined` e `cardioCount` > 4 `[VERIFIED]`:** `normalizeMetconGenerationRequest()` in `src/utils/metconProfiles.ts` rifiuta già `cardioCount > 4` quando `preferredFormat !== 'interval'` e `functionalCount` è omesso (in quanto servono `>= 2` funzionali nei formati legacy). In `generateRandomMetcon()`, se `options.cardioPolicy === 'prohibited'` e `options.cardioCount !== undefined && options.cardioCount > 0`, serve un errore esplicito di conflitto opzioni (`invalid_options`), mentre se `options.cardioPolicy === 'required'` e `options.cardioCount === 0`, serve un errore di conflitto esplicito analogo a quello esistente per `functionalCount === 0 && cardioPolicy === 'prohibited'`!
   - **Attenzione su `cardioCount: 0` + `cardioPolicy` (`[PROPOSED]`):** se l’utente specifica `cardioCount: 0` con `cardioPolicy` omesso/`'optional'`/`'prefer_if_available'`, il motore deve trattare `effectiveCardioPolicy = 'prohibited'` (e partizione `c = 0`), senza fallback ad aggiungere cardio! Se specifica `cardioCount >= 1` con `cardioPolicy` omesso/`'optional'`/`'prefer_if_available'`, la cardinalità richiesta diventa obbligatoria (`effectiveCardioPolicy = 'required'` per la partizione richiesta o filtro stretto su `c === requestedCardioCount`), mentre se `cardioPolicy === 'prohibited'` e `cardioCount >= 1`, va restituito `invalid_options`.
3. **`nominalCount` in `generateRandomMetcon()` (`src/utils/metconGenerator.ts:3848-3853, 3921, 3938`):**
   - Attuale: `const nominalCount: 2 | 3 = options.functionalCount === 2 || options.functionalCount === 3 ? options.functionalCount : ...` tronca qualsiasi `functionalCount` in `4..6` se si usasse `nominalCount`, e passa `nominalCount` `2 | 3` a `runControlledFallbackForFormat`.
   - Da aggiornare: `nominalCount` di fallback adattivo (`2 | 3`) va separato dalle cardinalità esplicite `MetconMovementCountValue | null` provenienti da `normalizedRequest.functionalCount` e `normalizedRequest.cardioCount`.
4. **Firme interne di `metconGenerator.ts`:**
   - `CandidateAssemblyInput.usedFunctionalCount` (`line 1293`: `2 | 3` -> `MetconMovementCountValue` o `0..6` con supporto `usedCardioCount`).
   - `tryExecuteSinglePipelineSpec()` (`line 1523`: `targetCount: 2 | 3` -> pianificazione partizioni `(f, c)` con `f in 2..6`, `c in 0..4`, `f + c <= 6`).
   - `runControlledFallbackForInterval()` e `tryExecuteSingleIntervalPipelineSpec()` (`line 3301`: `0 | 1 | 2 | 3` -> `0..6`, rispettando `f + c <= 6` e `f + c >= 1`).
5. **Ceiling runtime `RUNTIME_MAX_CARDIO_POOL_SIZE` (`src/utils/metconGenerator.ts:296`):**
   - Da `4` a `9` (allineato a `DA-4`: 9 `redundancyGroup` distinti su 10 varianti cardio legacy del catalogo corrente; per `INTERVAL` con catalogo corrente ammesse 3 varianti cardio senza superare 9).
6. **Validatore finale `metconValidation.ts`:**
   - Attualmente né `validateIntervalGeneratedMetcon()` né `validateGeneratedMetcon()` verificano `allMovements.length <= 6` / `seenVariantIds.size <= 6` (`distinctCount <= 6` per `ADR-M434-MCP-2` Invariante 1). È necessario aggiungere la verifica `<= 6` sui movimenti generati dell’engine (i 64 WOD predefiniti e lo storico `MetconResultLog` non passano da `validateGeneratedMetcon()`, quindi l’esenzione `D6` è naturalmente preservata).
   - Verificare in `metconValidation.ts` anche eventuali vincoli opzionali passati dal chiamante in `MetconValidationContext` (`expectedFunctionalCount?`, `expectedCardioCount?`) così che la validazione finale certifichi l’aderenza alle cardinalità richieste.
7. **UI `MetconFunctionalCountFilter` e `MetconGeneratorModal.tsx`:**
   - `src/utils/metconUiOptions.ts:51`: `export type MetconFunctionalCountFilter = 2 | 3 | 'random';` e `MetconGeneratorModal.tsx:157, 738-761` limitano i bottoni UI a `2`, `3`, `'random'`.
   - **Nota vincolante `DA-6`:** `ADR-M434-MCP-2 DA-6` stabilisce esplicitamente di *non introdurre redesign grafico, nuove schermate, nuove interazioni, nuovi controlli obbligatori o modifiche estetiche non necessarie* in `MCP-2`. Pertanto in `MCP-2-C` non va introdotto un selettore obbligatorio per `cardioCount` né una griglia complessa di selettori `0..6`: `MetconFunctionalCountFilter` può restare compatibile con `2 | 3 | 'random'` (oppure esteso solo se esplicitamente richiesto come opzione minimale, ma il minimo aderente a `DA-6` è mantenere i controlli esistenti e correggere la label di `'random'` alla riga `654` + renderizzare `0..N` cardio e `0..6` funzionali).

---

## 4. Mappa del percorso `INTERVAL`

### 4.1 Stato reale del catalogo per `INTERVAL` (`[VERIFIED]`)

Verifica diretta su `INITIAL_EXERCISE_VARIANTS` (`101` varianti) con `filterMetconCandidatesWithDiagnostics(..., { inventory: full_gym, format: 'interval', allowConditional: false, userLevel: 'advanced' })`:
- Varianti cardio ammesse su `interval`: esattamente **3** (`air_bike`, `jump_rope_du`, `shuttle_run_metcon`).
- Le altre 7 varianti cardio del catalogo (`air_runner`, `corsa_libera`, `curved_treadmill`, `skierg`, `tapis_roulant`, `tapis_salita_camminata`, `vogatore_metcon`) hanno `allowedFormats: ['amrap', 'for_time', 'rounds_cap', 'emom']` (`format_incompatible` su `'interval'`).
- Varianti funzionali ammesse su `interval` (`full_gym`, `allowConditional: false`, `userLevel: 'advanced'`): **40**.
- **`D1-A` (`allowConditional === false`):** confermato assoluto in `metconGenerator.ts:3108, 3449-3456`. Nessuna variante `conditional` può essere ammessa in `interval`.
- **`DA-3`:** se l’utente richiede esplicitamente su `interval` un `cardioCount >= 4` sul catalogo corrente (o un `cardioCount` maggiore delle varianti cardio ammissibili dall’inventario/filtro), la richiesta **non** deve aggirare `D1-A`, né sbloccare varianti, né ridurre silenziosamente `cardioCount`: `metconSpaceGenerator` emette già diagnostica deterministica `requestInfeasible: true, infeasibleReason: 'insufficient_cardio_candidates'` e `generateRandomMetcon` deve restituire fallimento diagnostico onesto (`status: 'missing_cardio'` o `'insufficient_candidates'` con motivazione chiara).

### 4.2 Punti critici in `tryExecuteSingleIntervalPipelineSpec` e `runControlledFallbackForInterval` (`[VERIFIED]`)

1. **Supporto `0..6` stazioni (`f + c <= 6`, `f + c >= 1`):**
   - `MetconIntervalComposer` (`src/utils/metconIntervalComposer.ts:131, 465`) supporta già fino a `6` stazioni esatte e accetta `cardioCandidates: readonly IntervalComposerCandidate[]`.
   - `tryExecuteSingleIntervalPipelineSpec()` (`metconGenerator.ts:2763-3292`) oggi riceve solo `targetCount: 0 | 1 | 2 | 3` e **non** riceve/pianifica `targetCardioCount`.
2. **Estrazione multi-cardio post-composizione (`lines 2990-2998, 3021-3029`):**
   - Oggi passa `[toIntervalComposerCandidate(tuple.cardio)]` (vuoto se `tuple.cardios.length >= 2`!) e cerca un solo `cardioVariantId = tuple.cardio?.variantId`.
   - Con multi-cardio bisogna:
     - passare `cardioComposerCandidates = tuple.cardios.map(toIntervalComposerCandidate)`;
     - costruire `const cardioIdSet = new Set(tuple.cardios.map(c => c.variantId))`;
     - derivare nell’ordine delle stazioni:
       - `cardioMovements = allMovements.filter(m => m.variantId !== undefined && cardioIdSet.has(m.variantId))`;
       - `functionalMovements = allMovements.filter(m => m.variantId === undefined || !cardioIdSet.has(m.variantId))`;
       - `cardioMovement = cardioMovements.length === 1 ? cardioMovements[0] : undefined`.
3. **Caso `functionalCount = 0` + `cardioCount >= 1` (`allowCardioOnly`):**
   - Oggi `canUseMonoCardio` (`lines 2852-2860`) è calibrato su `targetCount === 0 && allowZeroFunctionals && allowCardioOnly && effectiveSpaceCardioPolicy !== 'prohibited'`.
   - Nel nuovo modello va rinominato concettualmente (`canUseCardioOnly = targetFunctionalCount === 0 && ...`), passando `allowZeroFunctionals: true` allo space generator e `allowCardioOnly: true` sia a `composeIntervalSequence()` sia a `selectScoredComposition()` per ogni partizione `(0, c)` con `1 <= c <= 6` (`3` su catalogo standard, fino a `6` con catalogo esteso).
4. **Titolo e istruzioni `buildIntervalTitleAndInstructions()` (`line 3052`):**
   - Usa già `stationsCount: orderedStations.length` — nessuna assunzione mono-cardio nel testo generato.
5. **Fallback `INTERVAL` (`runControlledFallbackForInterval`, `lines 3294-3470`):**
   - Rimuovere limite `0 | 1 | 2 | 3`; preservare il divieto assoluto `D1-A` (`level_2_conditional_admission` sempre `skipped` con `d1a_interval_excludes_conditional`) e preservare il divieto di scendere a `0` funzionali per fallback quando `functionalCount` era omesso (`D3`).

---

## 5. Mappa del percorso `EMOM`

### 5.1 Verifica di `metconTiming.ts` (`[VERIFIED]`)

`resolveExactEmomPlansForDuration` (`src/utils/metconTiming.ts:218-322`) è già completamente parametrizzata su `movementsCount: number` (qualsiasi intero `>= 1`) senza limiti artificiali a `3` o `4`:
- `alternating_station`: verifica `requestedDurationSec % (movementsCount * intervalSec) === 0` e calcola `targetRounds = requestedDurationSec / (movementsCount * intervalSec)`, con `availableSecPerMovement = intervalSec`.
- `all_movements`: verifica `requestedDurationSec % intervalSec === 0` e calcola `targetRounds = requestedDurationSec / intervalSec`, con `availableSecPerMovement = intervalSec / movementsCount`.

Con `movementsCount = f + c` (`2..6` sui formati legacy):
- Esempio concreto: `EMOM 12'` (`720s`) con `5` o `6` movimenti:
  - `5` movimenti: `alternating_station` con `intervalSec = 60` (`5 * 60 = 300`, `720 % 300 !== 0`), ma `intervalSec = 45` (`5 * 45 = 225`, `720 % 225 !== 0`), `intervalSec = 30` (`150`, no), `intervalSec = 90` (`450`, no), `intervalSec = 120` (`600`, no) -> **`alternating_station` NON ha piani esatti per `12'` con 5 movimenti**, mentre **`all_movements` sì** (`720 % 60 === 0` -> 12 round, `12s/movimento`, quasi certamente poi scartato in `prefilterBuildableCandidates` o `evaluateEmomTemporalFeasibility` se le prescrizioni sforano `12s`!). Con `6` movimenti su `12'`: `alternating_station` con `60s` (`6 * 60 = 360`, `720 % 360 === 0` -> 2 rotazioni!) è esatto.

### 5.2 Refactoring necessario su `EMOM` in `metconGenerator.ts` (`[VERIFIED]`)

Oggi `tryExecuteSinglePipelineSpec()` (`lines 1624-1782`) calcola piani per due sole arità fisse: `targetCount` (`withoutCardioPlans`) e `targetCount + 1` (`withCardioPlans`).
Per supportare partizioni `(f, c)` con `f + c <= 6` e rispettare **`DA-7`** (*riusare `resolveExactEmomPlansForDuration` senza introdurre nuove formule temporali universali*):

1. **Pianificazione per somma movimenti `m = f + c`:**
   - Per ogni partizione ammissibile `(f, c)`, il numero totale di movimenti è `m = f + c`.
   - I piani EMOM esatti dipendono **solo da `m`**, `durationMin`, `options.emomMode`, `options.emomIntervalSec` (cacheabile in una `Map<number, EmomExactPlan[]>` per chiamata!).
   - Se una partizione `(f, c)` con `format === 'emom'` ha `plans(f + c).length === 0`, quella partizione è **temporalmente impossibile esattamente** e va scartata **prima** di chiamare `generateCandidateSpaceWithDiagnostics()`, risparmiando tuple e tentativi di budget!
   - Se **tutte** le partizioni ammissibili di una richiesta `EMOM` esplicita hanno `plans(f + c).length === 0`, restituire `failureKind: 'invalid_options'` con messaggio chiaro su `durationMin` e conteggio movimenti/parametri EMOM (preservando la semantica attuale alle righe `1648-1674`).
2. **Pre-filtering prescrittivo `prefilterBuildableCandidates` per `(m, plan)`:**
   - Con `all_movements`, `scalingContext.movementsCount = f + c` determina direttamente `availableWorkWindowSec = intervalSec / (f + c)` in `scalePrescriptionForDuration()` e `evaluateEmomTemporalFeasibility()`.
   - Quindi ogni partizione `(f, c)` con `format === 'emom'` seleziona il primo piano compatibile `plan ∈ plans(f + c)` per cui `crBuild.buildable.length >= c` e `fnBuild.buildable.length >= f` (evitando l’attuale union cieca a due soli rami `withCardio`/`withoutCardio`!).
3. **Testi EMOM multi-cardio in `assembleAndValidateCandidate()` (`lines 2523-2531`):**
   - `all_movements` con `cardioMovements.length >= 1`: elencare i movimenti cardio (`cardioMovements.map(c => c.repsOrDist).join(', ')`) e i `${functionalMovements.length}` movimenti funzionali senza assumere `1` solo cardio.
   - `alternating_station` con `cardioMovements.length >= 2`: non scrivere `'intervallo 1 cardio (...)'` perché le prime `c` stazioni in `allMovements` sono cardio; usare descrizione coerente (`stazioni cardio iniziale/i` o elenco sintetico delle stazioni cardio + funzionali a rotazione ciclica).
4. **`metconValidation.ts` su EMOM (`lines 1243-1327`):**
   - Già verifica `tryComputeEmomTiming({ movementsCount: allMovements.length, ... })` e `evaluateEmomTemporalFeasibility({ movements: allMovements, ... })` senza assumere mono-cardio; continuerà a funzionare identicamente su `2..6` movimenti.

---

## 6. Mappa delle regole di fallback e `selectionMetadata`

### 6.1 Comportamento attuale e invarianti da preservare (`[VERIFIED]`)

- Legacy (`runControlledFallbackForFormat`, `lines 2113-2378`):
  - **L0:** conteggio nominale/richiesto, `allowConditional` base (`options.allowConditional === true`).
  - **L1 (`level_1_count_reduction`):** riduce da `3 -> 2` **solo** se `options.functionalCount === undefined` e `initialTargetCount === 3`. Non riduce MAI un `functionalCount` esplicito.
  - **L2 (`level_2_conditional_admission`):** ammette varianti `conditional` **solo** se `options.allowConditional === undefined`, provando `[3, 2]` (o `[explicitCount]`). Non aggira mai `allowConditional === false` né gli `eligibilityRestrictions` bloccati (`B1B`/`G-01`).
- Interval (`runControlledFallbackForInterval`, `lines 3294-3470`):
  - **L0:** conteggio nominale/richiesto, `allowConditional: false` (`D1-A`).
  - **L1 (`level_1_count_reduction`):** riduce da `3 -> 2` **solo** se `options.functionalCount === undefined` e `initialTargetCount === 3`; non scende MAI a `0` (`D3`).
  - **L2 (`level_2_conditional_admission`):** **sempre** `skipped` con `d1a_interval_excludes_conditional`.

### 6.2 Come estendere il fallback al multi-movimento senza violare i vincoli (`[PROPOSED]` coerente con `ADR-M434-MCP-2`)

1. **Separazione esplicito vs adattivo su entrambe le dimensioni (`functionalCount`, `cardioCount`):**
   - Se `normalizedRequest.functionalCount !== null` -> **esplicito**: nessuna riduzione L1 può modificare `f` (`level_1_count_reduction` `skipped` con `explicit_functional_count`, a meno di gestione dedicata; in particolare se **entrambi** `functionalCount` e `cardioCount` sono espliciti, nessuna riduzione di cardinalità è consentita!).
   - Se `normalizedRequest.cardioCount !== null` -> **esplicito**: nessuna logica può ridurre o aumentare silenziosamente `c` (`DA-3`). Se non esistono `c` cardio compatibili (`insufficient_cardio_candidates` / `missing_cardio`), fallisce onestamente (eventualmente tentando L2 solo se non è `interval` e `allowConditional === undefined`, anche se le attuali varianti cardio `eligible` non sono `conditional` — potrebbe servire per sbloccare funzionali complementari in una composizione mista!).
   - Se `functionalCount === null` e/o `cardioCount === null` (**richiesta adattiva**):
     - In `L0`, quali partizioni `(f, c)` esplorare?
       - Legacy non-interval con `f = null` e `c = null`: il perimetro adattivo non deve inventare preset fissi (`MCP-0`/`DA-1`), ma può esplorare le partizioni ammissibili `(f, c)` ordinate/budgettizzate o partire dal range naturale (`f ∈ 2..6`, `c ∈ 0..4`, `f + c <= 6` limitate dal pool disponibile e da `cardioPolicy`: se `cardioPolicy === 'prohibited'`, solo `c = 0`; se `required`, `c >= 1`). **Attenzione critica sul budget (`§12`):** generare tutte le `17+` partizioni legacy `(f, c)` in una volta sola frammenterebbe il budget da `64` validazioni in `~3` tentativi per partizione e causerebbe `2400` tuple eccessive!
       - Per evitare regressioni di budget e mantenere L1 significativo quando `functionalCount === undefined`:
         - Quando `functionalCount === null` e `cardioCount === null`, in `L0` il comportamento nominale adattivo può esplorare partizioni candidate fino a esaurimento/soddisfazione (oppure conservare la stratificazione deterministica `f = 3` prima di `L1 -> f = 2` quando il filtro UI/nominale parte da un target adattivo, oppure includere partizioni multi-cardio `[c = 0..maxCardioFeasible]` rispettose di `f + c <= 6`), assicurando che in nessun caso la riduzione L1 scatti se il chiamante aveva passato `functionalCount` esplicito!
         - In alternativa ancora più pulita per `selectScoredComposition()` (`MCP-2-B`): poiché `MCP-2-B` partiziona e confronta tramite **Pareto 5D intra-partizione + tier discreti cross-partizione** proprio per selezionare in modalità adattiva tra più partizioni `(f, c)`, in modalità adattiva (`functionalCount === null` o `cardioCount === null`) il pipeline `L0` deve poter raccogliere e passare a `selectScoredComposition()` candidate tuple validate appartenenti a **più partizioni `(f, c)` ammissibili** (con ripartizione equa della `validationWindow` tra partizioni!). Solo se **nessuna** partizione ammissibile in `L0` produce tuple valide, scattano:
           - **L1** (se pertinente, es. quando la partizione nominale era ristretta o se `L0` adattivo non ha già coperto `f = 2`, mantenendo i record diagnostici `level_1_count_reduction` per backward-compatibility dei test esistenti dove `nominalCount` era `3 -> 2`);
           - **L2** (`level_2_conditional_admission` su legacy quando `allowConditional === undefined`).
     - **Punto di attenzione su `computeParetoFrontier` in `metconCompositionSelector.ts:695` (`[VERIFIED]`):**
       In `metconCompositionSelector.ts:695`, `computeParetoFrontier(validEntries, constraints)` viene chiamato **prima** di `narrowPoolByDiscreteTiers(partitionFrontier, true)`. Di conseguenza, se dentro una **stessa partizione `(f, c)`** si mescolassero nello stesso array `candidates` sia entry `L0` (`fallbackLevel: 'none'`) sia entry `L2` (`fallbackLevel: 'level_2_conditional_admission'`), una entry `L2` potrebbe dominare o restare insieme a una `L0` nel Pareto, oppure essere poi separata solo se entrambe arrivano alla frontiera; ma peggio ancora, una `L2` potrebbe escludere dalla frontiera una `L0` prima del filtro `narrowPoolByDiscreteTiers`!
       **Raccomandazione architetturale obbligatoria:** continuare a eseguire `L0`, `L1`, `L2` **sequenzialmente** (early-return al primo livello che produce un risultato valido), passando a `selectScoredComposition()` candidati omogenei per `fallbackLevel` (tutti dello stesso livello attivo), e valorizzando esplicitamente su ogni `ScoredCandidateEntry`:
       ```ts
       selectionMetadata: {
         fallbackLevel: activeFallbackLevel, // 'none' | 'level_1_count_reduction' | 'level_2_conditional_admission'
         temporalEvaluability: metcon.temporalFeasibility?.status ?? 'not_evaluable' // o evaluable per amrap/emom
       }
       ```
       e passando `requestedFunctionalCount: normalizedRequest.functionalCount` e `requestedCardioCount: normalizedRequest.cardioCount` a `selectScoredComposition()`!
       *Nota verificata su `temporalFeasibility` in `for_time`:* in `evaluateContinuousTemporalFeasibility()`, `for_time` ha `status: 'not_evaluable'` (mentre `amrap` ed `emom` valutabile hanno `status: 'evaluable'`), valore atteso dal selettore `MCP-2-B` (che preferisce `evaluable` > `partially_evaluable` > `not_evaluable` cross-partizione, es. su `EMOM` dove una partizione con piano esatto è `evaluable` e in `INTERVAL` dove tutte le stazioni a tempo rendono `evaluable` rispetto a miste `partially_evaluable`).

### 6.3 Diagnostica testuale fallback (`reasons` & `mapFallbackDiagnosticsToUi`)

- `src/utils/metconGenerator.ts:2071, 2541, 3266` e `src/utils/metconUiOptions.ts:757, 760` hardcodano `'da 3 a 2'`.
- Se `L1` continua a ridurre da un conteggio iniziale `N` a `N - 1` (o specificamente `3 -> 2` su `nominalCount = 3`), la stringa in `metconUiOptions.ts:757-760` e in `metconGenerator.ts` va resa generica (es. `'Ridotto il numero di movimenti per ottenere una proposta valida...'` oppure mantenendo `countReduced` con nota dinamica in `reasons`, aggiornando eventuali test UI che verificavano il testo esatto). Nota: in `metconUiOptions.ts:820`, il filtro deduplica con regex `/^Fallback D-06 Livello 1:/i`, quindi il prefisso `'Fallback D-06 Livello 1:'` in `metconGenerator.ts` **va preservato** per non rompere `extractAdditionalDiagnosticNotes()`!

---

## 7. Mappa dei consumer UI e contratti legacy

Verifica su tutti i consumer UI (`src/components/` e `src/utils/`):

| Consumer / Modulo | Come legge il risultato generato | Stato multi-movimento | Intervento richiesto in `MCP-2-C` |
|---|---|---|---|
| **`src/components/MetconGeneratorModal.tsx`** | Legge `currentMetcon.cardioMovement`, `currentMetcon.functionalMovements`, `currentMetcon.allMovements` (`lines 980-1067`); invia `functionalCount` da `functionalCountFilter` (`2 \| 3 \| 'random'`, `lines 407, 460, 738-761`); etichetta `'1 Cardio + 2/3 Funz.'` (`line 654`); gestisce snapshot stale options (`lines 186, 255, 266`). | **INCOMPLETO / ROTTO per multi-cardio:** renderizza al massimo 1 card cardio (`currentMetcon.cardioMovement`), conta sempre `2/3` nella label chip, non ha fallback normalizzato `cardioMovements ?? (cardioMovement ? [cardioMovement] : [])`. | **OBBLIGATORIO (`DA-6`):** introdurre helper read-only di visualizzazione (es. `resolveDisplayCardioMovements(metcon)`) che usa `cardioMovements` se definito (e fallback `[cardioMovement]` solo se `cardioMovements === undefined`), renderizza `0..N` card cardio numerate `1..N` e `0..M` funzionali numerati `(N+1)..(N+M)`, mostra il conteggio header corretto (es. `${cardios.length} Cardio + ${funcs.length} Funzionali` o solo `${funcs.length} Funzionali` se `0` cardio, oppure gestione `0` funzionali), rimuove la dicitura fuorviante `'1 Cardio + 2/3 Funz.'` sul chip `Random` senza aggiungere nuovi controlli obbligatori. |
| **`src/utils/metconUiOptions.ts`** | Espone `MetconFunctionalCountFilter = 2 \| 3 \| 'random'`, `MetconGenerationOptionsSnapshot`, `mapFallbackDiagnosticsToUi()`, `extractMetconUiDiagnostics()`. | **PARZIALE:** `mapFallbackDiagnosticsToUi` hardcoda `'da 3 a 2'` (`lines 757, 760`). | **NECESSARIO:** aggiornare `mapFallbackDiagnosticsToUi` per non dichiarare falsamente `'da 3 a 2'` su riduzioni diverse, preservando `Fallback D-06 Livello 1:` in `extractAdditionalDiagnosticNotes`. |
| **`src/components/MetconCustomizerModal.tsx`** | `handleGenerateRandom()` (`lines 935-981`) verifica `isIntervalGeneratedMetcon(gen)`, `gen.allMovements.length === 0`, e usa `gen.allMovements.map(...)` + `buildMetconMovementSemanticSnapshot()`. | **GIÀ COMPATIBILE** per multi-cardio su legacy (`amrap`/`for_time`/`emom`): non legge `cardioMovement` né `functionalCount`. | **NESSUNA modifica strutturale richiesta** (solo eventuale verifica test di integrazione con `>= 2` cardio). |
| **`src/components/RoutineEditorModal.tsx`** | `generateRoutineMetcon()` (`lines 1410-1455`) verifica `!isIntervalGeneratedMetcon(gen)` e converte con `toMetconConfig(gen, variants)` (`allMovements[]`). | **GIÀ COMPATIBILE** per multi-cardio su legacy. | **NESSUNA modifica strutturale richiesta** (solo verifica test di integrazione). |
| **`src/components/MetconGenerationOptionsPanel.tsx`** | Espone solo `profileId`, `intensity`, `userLevel`, `MetconGenerationDiagnosticsBanner`. | **GIÀ COMPATIBILE** (non tocca cardinalità o `cardioMovement`). | **NESSUNA modifica richiesta.** |
| **`src/utils/metconFeedback.ts`** | Mappa `status` -> titoli/messaggi generici (`insufficient_candidates`, `missing_cardio`, `invalid_options`, etc.). | **GIÀ COMPATIBILE** (nessuna assunzione `1` cardio o `2/3`). | **NESSUNA modifica richiesta.** |
| **`toMetconResultLog` & `toMetconConfig`** (`src/utils/metconGenerator.ts:4226-4478`) | Convertono `allMovements[]` (legacy) e `intervalSequence` (interval). | **GIÀ COMPATIBILI** con `0..6` movimenti e `0..N` cardio. | **NESSUNA modifica di contratto richiesta** (`E1-SF` invariato). |

### 7.1 Compatibilità con fixture/test legacy (`cardioMovement` senza `cardioMovements[]`) (`[VERIFIED]`)

In `src/tests/metconGeneratorModal.test.tsx:44-73, 574` e `src/tests/metconEngineIntegration.test.ts:1394` e `src/tests/metconGeneratorDeterminism.test.ts:542, 658`, esistono mock e fixture legacy costruiti come:
```ts
{ id, title, type: 'amrap', durationMin: 12, timeCapSec: 720, cardioMovement, functionalMovements, allMovements, instructions, status: 'complete' }
```
senza la proprietà `cardioMovements`.

Regola di normalizzazione read-only obbligatoria nella UI (`DA-6` punto 8):
- Se `Array.isArray(metcon.cardioMovements)`: usare **esclusivamente** `metcon.cardioMovements` (anche se `[]` e anche se `cardioMovement` è presente come campo derivato quando `length === 1` -> **zero duplicazioni**!).
- Altrimenti (record/fixture legacy priva di `cardioMovements`): usare `metcon.cardioMovement ? [metcon.cardioMovement] : []`.
- Non mutare mai l’oggetto in ingresso durante il render.

---

## 8. Proposta contratto dati output multi-movimento

Proposta precisa per `MCP-2-C` (`[PROPOSED]`, allineata al 100% con `ADR-M434-MCP-2` e con `DA-6`):

### 8.1 Output del generatore (`src/utils/metconGenerator.ts`)

```ts
export interface GeneratedMetconBase {
  // ... campi esistenti ...
  /**
   * Elenco canonico dei movimenti cardio generati (0..N).
   * Sempre valorizzato come array dai nuovi output di generateRandomMetcon() (anche [] nei failure).
   * Mantenuto opzionale sul tipo base per retrocompatibilità read-only con fixture/mock legacy
   * che popolano il solo `cardioMovement`.
   */
  cardioMovements?: MetconMovementItem[];
  /**
   * Campo legacy derivato (DA-6): valorizzato ESCLUSIVAMENTE quando `cardioMovements.length === 1`
   * (uguale a `cardioMovements[0]`), rigorosamente `undefined` quando `0` o `>= 2`.
   */
  cardioMovement?: MetconMovementItem;
  functionalMovements: MetconMovementItem[];
  /**
   * Elenco completo ordinato dei movimenti della seduta:
   * - Legacy: `[...cardioMovements, ...functionalMovements]`
   * - INTERVAL: ordine delle stazioni composte in `intervalSequence.stations`
   * In entrambi i casi: `allMovements.length <= 6` e `variantId` distinti.
   */
  allMovements: MetconMovementItem[];
  // ... campi esistenti ...
}
```

**Trade-off verificato su `cardioMovements?: MetconMovementItem[]` vs `cardioMovements: MetconMovementItem[]`:**
- Se `cardioMovements` fosse **obbligatorio** su `GeneratedMetconBase`, decine di mock literal nei test esistenti (`metconGeneratorModal.test.tsx:61`, `metconEngineIntegration.test.ts:1394`, `metconGeneratorDeterminism.test.ts:542, 658`, `metconFormatsAndTiming.test.tsx`, ecc.) andrebbero immediatamente in errore `tsc --noEmit` (obbligando a modificare test non pertinenti per far passare i tipi, oltre a rompere il test della compatibilità legacy senza `cardioMovements`!).
- Dichiarandolo `cardioMovements?: MetconMovementItem[]` su `GeneratedMetconBase`, **garantendo a runtime e in `metconValidation.ts`** che ogni output prodotto da `generateRandomMetcon()` (sia `status: 'complete'` sia failure results) valorizzi sempre `cardioMovements: MetconMovementItem[]` (array esplicito, mai `undefined`), si ottiene **sia** retrocompatibilità TypeScript pulita con le fixture legacy **sia** invariante forte validato sui nuovi output!
- In `metconValidation.ts`:
  - Per i nuovi output (quando `cardioMovements !== undefined` oppure sempre se richiesto dal validator): verificare `Array.isArray(candidate.cardioMovements)` (e in `metconGenerator.ts` garantire sempre `cardioMovements` array);
  - Verificare `cardioMovements` elemento-per-elemento (allineamento con `resolvedCardioMovements`, nessun elemento non-cardio in `cardioMovements`, nessun elemento cardio in `functionalMovements`);
  - Verificare l’invariante **`DA-6`** di derivazione:
    - se `cardioMovements.length === 1`: `candidate.cardioMovement` deve essere presente e uguale a `cardioMovements[0]`;
    - se `cardioMovements.length !== 1` (`0` o `>= 2`): `candidate.cardioMovement === undefined`!
  - Verificare `allMovements.length <= 6` e `distinctCount <= 6`.
  - Per la retrocompatibilità di chiamate dirette a `validateGeneratedMetcon()` su oggetti legacy costruiti nei vecchi test senza `cardioMovements`: derivare in fallback di validazione solo se `candidate.cardioMovements === undefined` (oppure richiedere esplicitamente `cardioMovements` quando `context.requireCanonicalMultiCardio === true`, valutando l’impatto sui test di `metconValidation` in `metconGeneratorM3281.test.ts`!). Questa verifica evita di rompere test unitari legacy di `validateGeneratedMetcon` che passano `{ cardioMovement, functionalMovements, allMovements }` senza `cardioMovements`.

### 8.2 Opzioni in ingresso & contratti interni

- `GeneratorOptions` (`src/utils/metconGenerator.ts:247-274`):
  - `functionalCount?: MetconMovementCountValue;` (`0..6`)
  - `cardioCount?: MetconMovementCountValue;` (`0..6`)
- `CandidateAssemblyInput` (`src/utils/metconGenerator.ts:1286-1297`):
  - sostituire `cardioMovement?: MetconMovementItem` con `cardioMovements: MetconMovementItem[]`;
  - `usedFunctionalCount: MetconMovementCountValue`; `usedCardioCount: MetconMovementCountValue`.
- `MetconValidationContext` (`src/utils/metconValidation.ts`):
  - aggiungere campi opzionali `expectedFunctionalCount?: MetconMovementCountValue; expectedCardioCount?: MetconMovementCountValue; requireCanonicalCardioMovements?: boolean;`.
  - aggiornare `buildCanonicalMetconValidationKey()` (`metconGenerator.ts:852-977`) per includere:
    - `cardioMovements` serializzato (`crs:${cardiosKey}` oltre a `cr:${cardioKey}`),
    - `refIds` estratti anche da `candidate.cardioMovements`,
    - `expectedFunctionalCount`, `expectedCardioCount`, `requireCanonicalCardioMovements` in `headerKey`.

---

## 9. Elenco esatto dei file da modificare in `MCP-2-C` (+ test associati)

Set minimo necessario e sufficiente di file applicativi e di test:

### 9.1 File applicativi autorizzati in `MCP-2-C` (`4` file core)

| # | File | Responsabilità | Modifiche necessarie | Dipendenze | Test associati |
|---|---|---|---|---|---|
| 1 | `src/utils/metconValidation.ts` | Validazione strutturale finale `LegacyGeneratedMetcon` e `IntervalGeneratedMetcon`. | - Validare `cardioMovements[]` (parità con `allMovements` e classificazione cardio/funzionale).<br>- Validare derivazione stretta `cardioMovement` (`=== cardioMovements[0]` se `length === 1`, `=== undefined` se `length !== 1`).<br>- Validare `allMovements.length <= 6` e `distinctCount <= 6`.<br>- Supportare `expectedFunctionalCount`, `expectedCardioCount`, `requireCanonicalCardioMovements` opzionali in `MetconValidationContext`, mantenendo compatibilità per fixture legacy senza `cardioMovements`.<br>- Rimuovere il divieto `i > 0` per cardio in legacy (`lines 1397-1404`) validando invece l’esatta partizione `(cardioMovements, functionalMovements)` vs `allMovements`. | Tipi `MetconMovementCountValue` / `AnyGeneratedMetcon`. | `metconGeneratorM3281.test.ts`, `metconIntervalPipeline.test.ts`, nuovi test unitari multi-cardio validation. |
| 2 | `src/utils/metconGenerator.ts` | Orchestrazione `generateRandomMetcon`, pianificazione partizioni `(f, c)`, EMOM, INTERVAL, cache/budget, fallback, integrazione `selectScoredComposition`. | - Estendere `GeneratedMetconBase` (`cardioMovements?: MetconMovementItem[]`) e `GeneratorOptions` (`functionalCount?: MetconMovementCountValue`, `cardioCount?: MetconMovementCountValue`).<br>- Portare `RUNTIME_MAX_CARDIO_POOL_SIZE` da `4` a `9` (`DA-4`).<br>- Inoltrare `cardioCount` e `functionalCount` a `normalizeMetconGenerationRequest()` rimuovendo i blocchi `2\|3` / `0..3` pre-normalizzazione.<br>- Fix `getCanonicalTupleKey()` (usare `tuple.cardios[]`) e `buildCanonicalMetconValidationKey()` (usare `cardioMovements[]` e `expected*`).<br>- Fix `buildValidationWindow()` per supportare `tuple.cardios.length > 0` e interleaving equo tra partizioni `(f, c)` entro budget `64`.<br>- Estendere `tryExecuteSinglePipelineSpec()` + `runControlledFallbackForFormat()` a partizioni `(f, c)` (`f in 2..6, c in 0..4, f+c <= 6`), pianificazione EMOM esatta per `m = f + c`, chiamate esplicite a `generateCandidateSpaceWithDiagnostics(..., targetCardioCount)` e `selectScoredComposition(..., requestedFunctionalCount, requestedCardioCount, selectionMetadata)`.<br>- Estendere `tryExecuteSingleIntervalPipelineSpec()` + `runControlledFallbackForInterval()` a `0..6` stazioni (`f+c in 1..6`), passando tutti i `tuple.cardios` a `composeIntervalSequence()`, estraendo `cardioMovements[]` e `functionalMovements[]` per `Set` di `variantId`, passando `selectionMetadata` e `requested*Count` a `selectScoredComposition()`.<br>- Aggiornare `assembleAndValidateCandidate()` (`allMovements = [...cardioMovements, ...functionalMovements]`, `cardioMovement` derivato solo se `length === 1`, istruzioni AMRAP/EMOM multi-cardio, `reasons` basato su `cardioMovements.length === 0`).<br>- Garantire `cardioMovements: []` su tutti i builder di fallimento. | `metconProfiles.ts`, `metconSpaceGenerator.ts`, `metconCompositionScorer.ts`, `metconCompositionSelector.ts`, `metconIntervalComposer.ts`, `metconTiming.ts`, `metconValidation.ts`. | `metconEngineIntegration.test.ts`, `metconGeneratorDeterminism.test.ts`, `metconGeneratorM3281.test.ts`, `metconIntervalPipeline.test.ts`, `metconTemporalPrescriptionG04.test.ts`, nuovi test dedicati `MCP-2-C`. |
| 3 | `src/utils/metconUiOptions.ts` | Helper opzioni UI, snapshot e mappatura diagnostiche fallback. | - Aggiornare `mapFallbackDiagnosticsToUi()` (`lines 754-764`) per rimuovere la frase hardcodata `'da 3 a 2'` nei testi generici di `countReduced` (o renderla coerente con conteggi multipli), mantenendo invariata l’interfaccia verso `MetconGenerationDiagnosticsBanner`. | `MetconFallbackDiagnostics` in `metconGenerator.ts`. | `metconUiDiagnosticsMapper.test.ts` (verifica snapshot & banner). |
| 4 | `src/components/MetconGeneratorModal.tsx` | UI principale generazione METCON standalone/contestuale. | - Introdurre helper puro/locale di risoluzione `cardioMovements` read-only (`cardioMovements ?? (cardioMovement ? [cardioMovement] : [])`, zero duplicazioni).<br>- Renderizzare `0..N` card cardio numerate `1..N` e `0..M` funzionali numerati `(N+1)..(N+M)`, con conteggio header coerente (`${cardioList.length} Cardio + ${funcList.length} Funzionali`, o solo la componente presente).<br>- Rimuovere/aggiornare la dicitura imprecisa `'1 Cardio + 2/3 Funz.'` sul chip `Random` (`line 654`) senza introdurre redesign o nuovi controlli obbligatori (`DA-6`). | `metconGenerator.ts`, `metconUiOptions.ts`. | `metconGeneratorModal.test.tsx`. |

*(Verifica perché un numero minore di file NON è sufficiente:
- Escludere `metconValidation.ts` renderebbe **impossibile** validare qualunque output legacy `>= 2` cardio (righe `1218-1235` e `1397-1404` rigetterebbero ogni composizione con 2 cardio!).
- Escludere `metconGenerator.ts` lascerebbe tutto il runtime bloccato a 1 cardio e `0..3` / `2..3`.
- Escludere `MetconGeneratorModal.tsx` violerebbe frontalmente `ADR-M434-MCP-2 DA-6` ("Non deve esistere alcuna versione operativa dell’app in cui il motore genera più movimenti cardio ma la UI ne mostra soltanto uno").
- Escludere `metconUiOptions.ts` lascerebbe diagnostica UI falsa `'da 3 a 2'` in `mapFallbackDiagnosticsToUi()` nei casi in cui il motore riduce da cardinalità superiori.)*

### 9.2 Eventuale file di supporto tipi (`[VERIFY AT IMPLEMENTATION]`)
- `src/types/metconEngine.ts`: da verificare in fase esecutiva; allo stato attuale `MetconMovementCountValue` (`0..6`), `MetconGenerationRequest` (`functionalCount`, `cardioCount`) e `NormalizedMetconGenerationRequest` sono **già completi** (`lines 208-255`), salvo eventuale necessità di esportare un helper type minore. **Non** toccare `src/types/metconEngine.ts` se non strettamente indispensabile.

### 9.3 File di test da aggiornare / aggiungere
- Aggiornare solo se necessario dove asseriscono comportamenti pre-`MCP-2-C` esplicitamente superati (es. `metconGeneratorModal.test.tsx` label `'1 Cardio + 2/3 Funz.'`, `metconUiDiagnosticsMapper.test.ts` se controlla stringa `'da 3 a 2'`, test che asseriscono `generateRandomMetcon({ functionalCount: 4 })` -> `invalid_options` ora divenuto valido);
- Aggiungere una suite dedicata (es. `src/tests/metconGeneratorMultiMovement.test.ts` o estensioni mirate in `metconGeneratorModal.test.tsx`, `metconEngineIntegration.test.ts`, `metconIntervalPipeline.test.ts`) coprendo tutti i casi in §11.

---

## 10. Dipendenze e ordine delle modifiche

Ordine obbligato di implementazione all’interno di `MCP-2-C` (o mediante cutover coordinata nello stesso ciclo prima dell’accettazione):

1. **Step 1 — Contratti e Validazione (`src/utils/metconValidation.ts` + tipi base in `src/utils/metconGenerator.ts`):**
   - Aggiungere `cardioMovements?: MetconMovementItem[]` su `GeneratedMetconBase` e `cardioCount?: MetconMovementCountValue` + `functionalCount?: MetconMovementCountValue` su `GeneratorOptions`.
   - Aggiornare `validateGeneratedMetcon()` (legacy + interval) su `cardioMovements[]`, derivazione `cardioMovement`, limite `<= 6`, rimozione blocco cardio `i > 0`, validazione `expectedFunctionalCount`/`expectedCardioCount`.
2. **Step 2 — Cache, chiavi canoniche e pooling (`src/utils/metconGenerator.ts`):**
   - Aggiornare `RUNTIME_MAX_CARDIO_POOL_SIZE = 9`.
   - Aggiornare `getCanonicalTupleKey(tuple)` (`tuple.cardios[]`).
   - Aggiornare `buildCanonicalMetconValidationKey()` (`cardioMovements[]`, `expected*`).
   - Aggiornare `buildValidationWindow()` con riconoscimento `tuple.cardios.length > 0` e interleaving equo tra partizioni `(f, c)`.
3. **Step 3 — Pipeline Legacy + EMOM + Fallback (`src/utils/metconGenerator.ts`):**
   - Delegare validazione input `functionalCount` + `cardioCount` (`0..6`) a `normalizeMetconGenerationRequest()` + coerenza con `cardioPolicy` (`required`/`prohibited`).
   - Introdurre risoluzione/esecuzione multi-partizione `(f, c)` rispettosa di `EMOM` (`resolveExactEmomPlansForDuration` su `f + c`), `L0/L1/L2` sequenziale (senza ridurre mai conteggi espliciti), e `selectScoredComposition()` con `requestedFunctionalCount`, `requestedCardioCount`, `selectionMetadata`.
   - Aggiornare `assembleAndValidateCandidate()` (`cardioMovements`, `cardioMovement` derivato, testi AMRAP/EMOM, `reasons`).
4. **Step 4 — Pipeline INTERVAL (`src/utils/metconGenerator.ts`):**
   - Estendere `nominalCount` e `targetCount` `0..6` (con `f + c >= 1` e `f + c <= 6`).
   - Passare `tuple.cardios[]` a `composeIntervalSequence()`, estrarre `cardioMovements[]` / `functionalMovements[]` via `Set`, passare `selectionMetadata` e `requested*` a `selectScoredComposition()`, preservare `D1-A` e diagnostica onesta `DA-3` per `cardioCount >= 4`.
5. **Step 5 — UI & Diagnostica (`src/utils/metconUiOptions.ts`, `src/components/MetconGeneratorModal.tsx`):**
   - Aggiornare `mapFallbackDiagnosticsToUi()`.
   - Aggiornare `MetconGeneratorModal.tsx` (rendering `0..N` cardio + `0..M` funzionali, normalizzazione legacy read-only senza duplicazioni, rimozione label `'1 Cardio + 2/3 Funz.'`).
6. **Step 6 — Suite di test e quality gate (`npx tsc --noEmit`, `vitest`, `npm run build`).**

**Nota strategica su atomicità vs suddivisione (`DA-6`):** è tecnicamente possibile strutturare il lavoro in commit/sub-step interni (`C1`: engine + validation; `C2`: UI + diagnostics), **ma** il rilascio/accettazione deve avvenire **solo al completamento coordinato di entrambi** (`DA-6`: nessuna versione operativa dell’app in cui il motore produce `>= 2` cardio e la UI ne mostra `1` solo). Con soli 4 file sorgente coinvolti, una singola fase esecutiva `MCP-2-C` ben delimitata è pulita e minimizza stati intermedi inconsistenti.

---

## 11. Test necessari (inclusi test di regressione)

### 11.1 Test esistenti impattati da verificare/aggiornare con attenzione (`[VERIFIED]`)

Dall’ispezione di `src/tests/` risultano in particolare da verificare:
- `src/tests/metconGeneratorModal.test.tsx` (`lines 44-73, 574` — fixture legacy con solo `cardioMovement`; eventuali asserzioni su `'1 Cardio + 2/3 Funz.'` o fallback `'da 3 a 2'`).
- `src/tests/metconUiDiagnosticsMapper.test.ts` (verificare se controlla la stringa esatta `'da 3 a 2'` in `mapFallbackDiagnosticsToUi`).
- `src/tests/metconEngineIntegration.test.ts` (`lines 194, 212, 733-807, 1130, 1242, 1394` — verifica L1/L2, `cardioMovement`, e che `functionalCount: 4..6` non sia più rifiutato).
- `src/tests/metconGeneratorDeterminism.test.ts` (`lines 51-59, 271, 477, 496, 511, 542, 658` — determinismo, hash/cache e `cardioMovement`).
- `src/tests/metconGeneratorM3281.test.ts` (`lines 35-48, 285-287, 421-447, 591, 610-691` — `cardioMovement`, `validateGeneratedMetcon`, `L1` `3 -> 2` e `cardioPolicy`).
- `src/tests/metconIntervalPipeline.test.ts` (`lines 1763-2206` — `cardioMovement`, `functionalCount`, `D1-A`, `L1`).
- `src/tests/metconTemporalPrescriptionG04.test.ts` (`lines 205-263` — `durationSec` su `cardioMovement`).

### 11.2 Nuovi test obbligatori per `MCP-2-C`

1. **Multi-cardio Legacy (`amrap`, `for_time`, `emom`):**
   - Richiesta esplicita `(functionalCount: 2, cardioCount: 2)`, `(functionalCount: 2, cardioCount: 3)`, `(functionalCount: 2, cardioCount: 4)` (pool cardio fino a `9` > vecchio limite `4`!), `(functionalCount: 4, cardioCount: 2)` (`totale = 6`), `(functionalCount: 6, cardioCount: 0)`.
   - Verifica `gen.cardioMovements.length === requestedCardioCount`, `gen.functionalMovements.length === requestedFunctionalCount`, `gen.allMovements.length <= 6`, nessun `variantId` duplicato e nessun `redundancyGroup` collidente.
   - Verifica regola derivata `DA-6`: `cardioMovement === cardioMovements[0]` quando `cardioMovements.length === 1`; `cardioMovement === undefined` quando `cardioMovements.length === 0` o `>= 2`.
2. **Pool cardio > 4 (`DA-4`):**
   - Test con catalogo/inventario `full_gym` che dimostra la presenza di `> 4` (fino a `9` non-ridondanti) candidati cardio nel pool di generazione e che `cardioCount: 4` o selezione seedata può raggiungere varianti oltre il vecchio slice `4`.
3. **Adattivo (`functionalCount` e/o `cardioCount` omessi):**
   - Richiesta adattiva con `cardioPolicy: 'optional'` / `'prefer_if_available'` e con `cardioPolicy: 'required'`: verifica esplorazione partizioni valide, `total <= 6`, nessuna riduzione silenziosa quando un conteggio è esplicito.
   - Verifica `MCP-1-R1`: `{ preferredType: 'amrap', cardioCount: 5 }` e `{ preferredType: 'random', cardioCount: 5 }` con `functionalCount` omesso rifiutati con `invalid_options`; `{ preferredType: 'interval', cardioCount: 5 }` con `functionalCount` omesso o `<= 1` accettato se pool sufficiente o altrimenti diagnostico su pool cardio.
4. **Percorso `INTERVAL` multi-movimento (`0..6` stazioni):**
   - `(functionalCount: 2, cardioCount: 2)` e `(functionalCount: 1, cardioCount: 3)` e `(functionalCount: 0, cardioCount: 2 | 3, allowZeroFunctionals: true, allowCardioOnly: true)`: verifica `intervalSequence.stations`, `cardioMovements[]`, `functionalMovements[]`, `cardioMovement === undefined` se `>= 2`, nessuna confusione di stazioni cardio in `functionalMovements[]`.
   - Verifica `DA-3`: `(preferredType: 'interval', cardioCount: 4)` sul catalogo reale (solo 3 cardio D1-A) -> rifiuto diagnostico deterministico (`missing_cardio` / `insufficient_candidates`) senza bypass `D1-A` e senza ammissione `conditional`.
   - Verifica `D1-A`: anche con `allowConditional: true` e multi-cardio, `conditional` restano escluse.
5. **Percorso `EMOM` multi-cardio (`DA-7`):**
   - `EMOM 12'` con `(f: 3, c: 3)` (`m = 6`, `alternating_station 60s x 2 rotazioni` esatto -> `evaluable`) e `EMOM 12'` con `(f: 2, c: 3)` (`m = 5`, nessuna `alternating_station` esatta -> verifica `all_movements` o `invalid_options` esatto senza arrotondamenti silenziosi).
6. **Cache, Determinismo, Budget & Validator:**
   - Identico `seed` + opzioni -> output identico bit-a-bit anche in multi-cardio su partizioni multiple.
   - `buildCanonicalMetconValidationKey()` produce chiavi distinte se cambia `cardioMovements[]` o `expectedCardioCount` / `expectedFunctionalCount`, ed evita collisioni su `getCanonicalTupleKey()` quando `tuple.cardios.length >= 2`.
   - `validationBudget` globale rispettato (`<= 64` anche con partizioni multiple); `maxTuples <= 2400`.
   - `validateGeneratedMetcon()` rifiuta `allMovements.length > 6`, `cardioMovement !== undefined` quando `cardioMovements.length >= 2`, `cardioMovements` incoerente con `allMovements`, e cardio extra messi in `functionalMovements`.
7. **UI `MetconGeneratorModal.tsx` (`DA-6`):**
   - Rendering con `cardioMovements` di lunghezza `0`, `1`, `2`, `3` e `functionalMovements` di lunghezza `0`, `2`, `4`, `6`: nessuna perdita, nessuna duplicazione quando entrambi `cardioMovements: [x]` e `cardioMovement: x` sono presenti, numerazione sequenziale `1..(N+M)`.
   - Rendering retrocompatibile con fixture legacy avente **solo** `cardioMovement` e `cardioMovements === undefined`.
   - Assenza della label fuorviante `'1 Cardio + 2/3 Funz.'`.
8. **Non regressione e moduli protetti:**
   - `toMetconConfig()` e `toMetconResultLog()` su output multi-cardio -> preservano `allMovements[]`, `semanticSnapshot`, `generationMetadata` e persistono/caricano correttamente.
   - Invarianza `D6` (`64` preset WOD), `intervalEngine.ts` (R4), `backupService.ts` (V2), `defaultVariants.ts`.

---

## 12. Rischi architetturali e mitigazioni

| # | Rischio | Severità | Mitigazione vincolante |
|---|---|---|---|
| R1 | **Frammentazione/esaurimento del budget di validazione (`64`) e del limite tuple (`2400`) in modalità adattiva multi-partizione.** Se il runtime generasse tutte le `~18` partizioni legacy `(f, c)` con `f + c <= 6` in un solo giro, i primi candidati o le prime partizioni brucerebbero i `64` tentativi prima di esplorare partizioni alternative o cardio/non-cardio. | **P1** | - Pre-potare **a monte** tutte le partizioni incompatibili con `poolSizes` (`f > buildableFunctionals.length` o `c > buildableCardios.length`), con `cardioPolicy` (`prohibited` -> `c=0`; `required` -> `c>=1`) e con `EMOM` esatto (`resolveExactEmomPlansForDuration(f + c).length === 0`).<br>- Ripartire equamente il budget `2400` tuple tra le partizioni ammissibili.<br>- Eseguire in `buildValidationWindow()` un **round-robin deterministico seedato tra partizioni `(f, c)`** (interleaving equo di `cardio=0` e `cardio>=1`) prima di validare, invece di concatenare per partizione. |
| R2 | **Collisioni di deduplicazione/cache su `tuple.cardios.length >= 2`.** Se restasse anche un solo punto che legge `tuple.cardio` o `candidate.cardioMovement`, le tuple multi-cardio si sovrascriverebbero o falserebbero i cache hit. | **P0** | Aggiornare insieme `getCanonicalTupleKey()`, `buildCanonicalMetconValidationKey()`, `buildValidationWindow()`, il filtro `buildableTuples`, e aggiungere un test dedicato che verifica 2 tuple aventi stessi `functionals` ma diverse coppie `cardios` (`[c1, c2]` vs `[c3, c4]`) con `cardioMovement: undefined`. |
| R3 | **Mescolamento di `fallbackLevel` (`L0` / `L1` / `L2`) dentro `computeParetoFrontier` (`metconCompositionSelector.ts:695`).** Come verificato in §6.2, se entry `L0` e `L2` fossero passate nella stessa chiamata a `selectScoredComposition()`, la frontiera Pareto calcolata prima del filtro `narrowPoolByDiscreteTiers` potrebbe causare interazioni spurie. | **P1** | Mantenere l’esecuzione **sequenziale a livelli (`L0` -> `L1` -> `L2`)** con early return al primo livello valido e passare sempre `selectionMetadata: { fallbackLevel, temporalEvaluability }` coerente per ogni candidato. |
| R4 | **Rottura silenziosa di fixture/test legacy o record parziali senza `cardioMovements`.** | **P1** | - `cardioMovements?: MetconMovementItem[]` opzionale sul tipo `GeneratedMetconBase`, ma **sempre valorizzato** dagli output runtime di `generateRandomMetcon()`.<br>- UI (`MetconGeneratorModal.tsx`) con normalizzazione read-only (`cardioMovements ?? (cardioMovement ? [cardioMovement] : [])`).<br>- `validateGeneratedMetcon()` compatibile con chiamate dirette legacy prive di `cardioMovements` salvo flag esplicito `requireCanonicalCardioMovements`. |
| R5 | **Violazione accidentale di `DA-3` / `D1-A` in `INTERVAL` quando `cardioCount >= 4`.** Tentazione di sbloccare varianti cardio fuori formato o `conditional` per soddisfare richieste `>= 4`. | **P1** | Mantenere `allowConditional: false` (`D1-A`) e hard filter invariati; quando `admittedCardioCount < requestedCardioCount`, terminare subito con `missing_cardio` / `insufficient_cardio_candidates` diagnostico. |
| R6 | **Sforamento scope (`MCP-3`, `MCP-R4C`, `MCP-4`, `E1-SF`) o introduzione di preset obbligatori.** | **P1** | Applicare rigorosamente i divieti di perimetro di §14: durata > `35'`, log/timer multi-cardio in `WorkoutSession`, `E1-SF`, `defaultVariants.ts` e `64` WOD restano intoccabili. |

---

## 13. Criteri di accettazione verificabili per `MCP-2-C`

`MCP-2-C` potrà essere dichiarata completa e pronta per revisione solo se **tutti** i seguenti criteri risultano dimostrati:

1. `generateRandomMetcon()` accetta `functionalCount` e `cardioCount` in `0..6` secondo il contratto `MCP-1` / `MCP-1-R1` (`functionalCount + cardioCount <= 6`, minimo `2` funzionali per formati legacy e per richieste adattive non-`interval`).
2. Le richieste `legacy` (`amrap`, `for_time`, `emom`) generano composizioni valide fino a `6` movimenti totali e fino a `4` cardio (`2 + 4 = 6`), pescando dal pool cardio fino a `9` candidati non ridondanti (`RUNTIME_MAX_CARDIO_POOL_SIZE = 9`, `DA-4`).
3. Le richieste `interval` generano composizioni valide `1..6` stazioni con `0..6` funzionali (rispettando opt-in `allowZeroFunctionals` + `allowCardioOnly` per `f = 0`) e `0..3` cardio sul catalogo corrente (`DA-3`), fallendo diagnosticamente per `cardioCount >= 4` senza aggirare `D1-A`.
4. `EMOM` risolve i piani esatti unicamente tramite `resolveExactEmomPlansForDuration` su `movementsCount = f + c`, senza nuove formule temporali e senza arrotondamenti silenziosi (`DA-7`).
5. Ogni output di `generateRandomMetcon()` popola `cardioMovements: MetconMovementItem[]` (anche `[]` nei failure) e deriva `cardioMovement = cardioMovements.length === 1 ? cardioMovements[0] : undefined` (`DA-6`).
6. `validateGeneratedMetcon()` certifica `allMovements.length <= 6`, `distinctCount <= 6`, coerenza `cardioMovements[]` / `functionalMovements[]` / `allMovements[]`, derivazione `cardioMovement` (`DA-6`) e assenza di collisioni `variantId` / `redundancyGroup`.
7. `selectScoredComposition()` riceve `requestedFunctionalCount`, `requestedCardioCount` e `selectionMetadata` valorizzati dal runtime sia sul ramo legacy sia sul ramo `interval`.
8. Nessun conteggio esplicito (`functionalCount` o `cardioCount`) viene mai ridotto silenziosamente dal fallback L1/L2 (`DA-3`).
9. `MetconGeneratorModal.tsx` visualizza correttamente `0..N` movimenti cardio e `0..M` movimenti funzionali senza perdere o duplicare voci, preserva retrocompatibilità read-only con fixture legacy prive di `cardioMovements`, e non espone testi falsi `'1 Cardio + 2/3 Funz.'`, senza redesign o nuovi controlli obbligatori (`DA-6`).
10. Tutti i quality gate verificabili (`npx tsc --noEmit`, suite Vitest completa + nuovi test `MCP-2-C`, `npm run build` con verifica assenza errori PWA) risultano superati e documentati.

---

## 14. Verifica esplicita di protezione / non interferenza

Controllo diretto sullo stato attuale del repository (`[VERIFIED]`):

| Area protetta | Stato verificato oggi | Garanzia per `MCP-2-C` |
|---|---|---|
| **Backup V2 (`src/utils/backupService.ts`)** | Schema `BACKUP_SCHEMA_VERSION = 2`. Zero riferimenti a `cardioMovement`, `cardioMovements`, `functionalCount`, `cardioCount`. | **INVIOLATO:** nessun nuovo campo persistente in `MetconConfig` / `MetconResultLog` / Backup (`toMetconConfig` e `toMetconResultLog` usano già `movements` / `allMovements[]` / `intervalSequence`). |
| **Runtime R4 (`src/utils/intervalEngine.ts`)** | `buildIntervalExecutionPlan()` (`lines 115-387`) supporta qualsiasi numero di stazioni `>= 1` senza limiti `< 6` e senza assunzioni su `cardioMovement`. | **INVIOLATO:** nessuna modifica a `intervalEngine.ts` (`MCP-R4C` escluso). |
| **Catalogo (`src/data/defaultVariants.ts`) e blocco `G-01`** | `101` varianti totali (`10` cardio / `9` `redundancyGroup` distinti in legacy; `3` cardio `interval`; `16` varianti con `eligibility: 'conditional'` raw nel catalogo con relativi `eligibilityRestrictions`). | **INVIOLATO:** nessuna modifica al catalogo, nessuna nuova variante, nessuno sblocco `conditional` (`G-01` e `B1B` preservati). |
| **Esenzione `D6` (`64` preset WOD)** | `ALL_CROSSFIT_WODS` = `64` (`46` `CROSSFIT_BENCHMARK_WODS` + `18` `NAVY_SEAL_WORKOUTS`, con WOD da `7–10` movimenti e `> 35'`). | **INVIOLATO:** nessun WOD predefinito o storico attraversa il limite `<= 6` del generatore o viene alterato. |
| **Finding `E1-SF`** | `resolveIntervalMovementForPersistence()` (`metconGenerator.ts:4242-4262`) / `buildMetconMovementSemanticSnapshot()` (`metconSemanticSnapshot.ts:130-140`) con stato `OPEN / SEPARATE`. | **INVIOLATO:** lasciato aperto e separato; non toccato in `MCP-2-C`. |
| **Fasi future (`MCP-3`, `MCP-R4C`, `MCP-4`)** | Durata massima `> 35'` (`OQ-3` / `OQ-4`), tracking per-stazione multi-cardio in `WorkoutSession` / `MetconTimer`, load prescription (`G-02`). | **ESCLUSE:** non assorbite in `MCP-2-C`. |

# IRONTRACK METCON — Report di Implementazione `MCP-2-C`

**Fase:** `M.4.3.4-MCP-2-C` — *Multi-Movement Generator, Validation & UI Integration*  
**Modalità:** Implementazione controllata — perimetro rigoroso  
**Workspace:** `/app/applet`  
**Riferimenti vincolanti:**
- `docs/adr/ADR-M434-MCP-2-multi-movement-decisions.md` (`DA-1`..`DA-7`)
- `docs/audit/MCP-2-C0-generator-ui-integration-readiness-report.md`

**Ambiente rilevato:**
- Node.js: `v22.24.0`
- npm: `10.9.9`
- Vite: `8.3.6` (da output build; `^8.3.0` in `package.json`)
- Vitest: `5.1.2`
- TypeScript: `^7.0.2` (`package.json`)
- Git: **NON PRESENTE** (`NO_GIT` — `ls: cannot access '.git': No such file or directory`)
- ESLint: **NON CONFIGURATO** (`NO_ESLINT_CONFIG` — script `"lint": "tsc --noEmit"` in `package.json`)

---

## 1. Sintesi Esecutiva

**Stato:** `IMPLEMENTATO` e `VERIFICATO` nei limiti dichiarati alla Sezione 11.

La fase `MCP-2-C` abilita in modo atomico e deterministico la generazione, validazione e visualizzazione multi-movimento e multi-cardio nel generatore METCON, rispettando:
- limite massimo di **6 movimenti distinti complessivi** (`functional + cardio <= 6`);
- supporto alle partizioni esplicite e adattive sui formati legacy (`amrap`, `for_time`, `emom`) e su `interval`;
- separazione netta tra modello canonico runtime (`cardioMovements[]`), proiezione legacy (`cardioMovement`, `DA-6`) e schemi persistenti (`MetconConfig` e `MetconResultLog` invariati);
- vincoli hard e budget globali invariati (`<= 2400` tuple emesse/budget, `<= 64` tentativi di validazione);
- piena retrocompatibilità UI verso record legacy con `cardioMovements` assente e rispetto del campo canonico vuoto `cardioMovements: []`.

Nessun file protetto è stato modificato. Non sono stati avviati `MCP-3`, `MCP-R4C` o `MCP-4`.

---

## 2. Elenco File Creati, Modificati ed Eliminati

### 2.1 File creati
| File | Motivo |
|---|---|
| `src/tests/metconGeneratorMultiMovement.test.ts` | Nuova suite dedicata (`24` test) per partizioni esplicite legacy `(2,2)`, `(2,3)`, `(2,4)`, `(4,2)`, `(6,0)`, pool cardio `<= 9`, rifiuti di cardinalità e conflitti `cardioPolicy`, EMOM multi-cardio esatto e incompatibile, `INTERVAL` `(2,2)`, `(1,3)`, `(0,2)`, `(0,3)` e rifiuto `(0,4)` `D1-A`, determinismo, invarianza all'ordine catalogo, budget `64`/`2400`, rendering modale `0/1/2/3`/legacy/empty-canonical, assenza chiavi in persistenza e integrità dei `64` WOD preset. |
| `docs/audit/MCP-2-C-implementation-report.md` | Presente deliverable di chiusura della fase `MCP-2-C`. |

### 2.2 File applicativi modificati (4/4 file autorizzati)
| File | Stato | Sintesi tecnica delle modifiche |
|---|---|---|
| `src/utils/metconValidation.ts` | `IMPLEMENTATO` / `VERIFICATO` | Esteso `MetconValidationContext` con `expectedFunctionalCount?`, `expectedCardioCount?`, `requireCanonicalCardioMovements?`. Enforcement di `METCON_MAX_TOTAL_MOVEMENTS` (`6`) su `allMovements.length` e varianti uniche in `validateIntervalGeneratedMetcon` e `validateGeneratedMetcon`. Applicati `DA-6` (coerenza `cardioMovement` vs `cardioMovements[]`), `DA-5` (prefisso cardio contiguo per formati legacy), ordine stazione per `INTERVAL`, `cardioPolicy` e conteggi attesi. Aggiunta guardia difensiva `allMovements.every(m => Boolean(m && typeof m === 'object'))` in `evaluateEmomTemporalFeasibility` contro elementi sparsi/`undefined`. |
| `src/utils/metconGenerator.ts` | `IMPLEMENTATO` / `VERIFICATO` | Aggiunti `cardioMovements?: MetconMovementItem[]` su `GeneratedMetconBase` e `functionalCount?`/`cardioCount?: MetconMovementCountValue` su `GeneratorOptions`. Portato `RUNTIME_MAX_CARDIO_POOL_SIZE` a `9` (`DA-4`). Introdotto `deriveLegacySingleCardio()`. Aggiornate chiavi cache canoniche (`crs:` + ref + conteggi attesi + `requireCanonicalCardioMovements`), tuple key (ordinamento `functionals` e `cardios`), interleaving round-robin per partizioni `(f, c)`, `mergeSpaceDiagnostics()` (con clamp `Math.min(RUNTIME_MAX_TUPLES, maxTuplesBudgetSum)`), clamp `perPartMaxTuples` a `remainingTupleBudget`, pipeline legacy (`amrap`, `for_time`, `emom`), pipeline `INTERVAL` (ordine stazioni `D4`, `D1-A`, `DA-3`), istruzioni dinamiche `0 / 1 / >= 2` cardio, diagnostiche fallback compatibili, validazioni di conflitto in `generateRandomMetcon` e `cardioMovements: []` su tutti i failure builder. `METCON_GENERATOR_RULES_VERSION` invariato a `'2.3.0'`. |
| `src/utils/metconUiOptions.ts` | `IMPLEMENTATO` / `VERIFICATO` | Aggiornato `mapFallbackDiagnosticsToUi()` con formulazione agnostica alla cardinalità (`'riduzione controllata dei movimenti'`). |
| `src/components/MetconGeneratorModal.tsx` | `IMPLEMENTATO` / `VERIFICATO` | Introdotto `resolveDisplayCardioMovements(metcon)` (usa `cardioMovements` se `Array.isArray`, altrimenti fallback legacy `[cardioMovement]` o `[]`; nessun fallback se `cardioMovements` è `[]`). Impostato `cardioMovements: []` nello stato iniziale non configurato. Aggiornate etichette filtri (`'Max 6 movimenti'`, `'🎲 Auto'`), riepilogo conteggio (`X Cardio + Y Funzionali` / `X Cardio` / `Y Funzionali`) e rendering sequenziale di `0..N` cardio seguiti da `M` funzionali. |

### 2.3 File di test esistenti aggiornati
| File | Motivo dell'aggiornamento |
|---|---|
| `src/tests/metconUiDiagnosticsMapper.test.ts` | Allineata la stringa attesa di diagnostica fallback a `'riduzione controllata dei movimenti'`. |
| `src/tests/metconEngineIntegration.test.ts` | Test #2: verifica `low_impact_aerobic` su partizione dedicata `(2, 1)` (vedi Sezione 7) e `cardioMovements.length >= 1` per `aerobic_endurance`. Test #10: aggiornato upper bound pool cardio a `<= 9` (`DA-4`). Test #17, #19, #22, #23: aggiornati conteggi attesi di validazioni uniche (`7 -> 8`, `10 -> 11`, `rejectedByValidationCount: 10 -> 11`, `remainingValidationAttempts: 54 -> 53`, `validationAttemptsByFormat: { amrap: 11 }`, `seq1` length `7 -> 8`) perché il fallback adattivo `L2` esplora ora anche la partizione condizionale valida da 4 movimenti `(4, 0)`. |
| `src/tests/metconGeneratorM3281.test.ts` | T1: aggiornate asserzioni cardinalità su `allMovements` adattivi (`<= 6`, somma `functional + cardio`) e fissato `cardioCount: 1` sul caso esplicito 4 stazioni `alternating_station` (a 12 min anche 6 stazioni `3+3` dividono esattamente 12'). T2: fissato `cardioCount: 1` sul controllo rotazione 4 stazioni `12/4 = 3`. T4: costruito fixture `bwForbidden.allMovements` da `cardioMovements` anziché `cardioMovement!`. |
| `src/tests/m2MetconContextAnalyzer.test.ts` | Test H (regressione M.1/M.2): fissato `cardioCount: 1` per preservare il contratto esplicito `1 cardio + 2 funzionali = 3 movimenti` con il nuovo default adattivo `MCP-2-C`. |
| `src/tests/metconHardFilter.test.ts` | Test `'full_gym genera 1 cardio + 2/3 funzionali su tutti i formati supportati'`: fissato `cardioCount: 1` e aggiunta asserzione `expect(gen.cardioMovements).toHaveLength(1)` per verificare esplicitamente la proiezione `DA-6` 1-cardio. |

### 2.4 File eliminati
Nessuno (`0` file eliminati).

---

## 3. File Protetti e Fuori Perimetro

I seguenti moduli sono rimasti **fuori dal perimetro di modifica** (timestamp e file verificati sul filesystem; nessuna modifica effettuata durante questa fase):
- `src/types/metconEngine.ts` (`Dec 28 10:52`, invariato in `MCP-2-C`)
- `src/utils/intervalEngine.ts` (`Dec 28 08:48`, `R4`)
- `src/utils/backupService.ts` (`Dec 28 08:48`)
- `src/data/defaultVariants.ts` (`Dec 28 08:48`, `101` varianti, blocchi conditional `G-01`)
- `src/data/navySealWorkouts.ts` (`Dec 28 08:48`, `64` WOD preset verificati da test)
- `src/utils/metconSemanticSnapshot.ts` (`Dec 28 08:48`, `E1-SF` rimane aperto)
- Schemi persistenti `MetconConfig` / `MetconResultLog` (`toMetconConfig` e `toMetconResultLog` verificati privi di chiavi `cardioMovements`, `functionalCount`, `cardioCount`).

---

## 4. Verifica delle Decisioni Architetturali e delle Invarianti

| Riferimento | Contratto / Invariante | Stato | Evidenza |
|---|---|---|---|
| `DA-1` | Selezione Pareto intra-partizione `(f, c)` senza confronti numerici impropri tra partizioni | `IMPLEMENTATO` / `VERIFICATO` | `metconGenerator.ts` delega a `selectScoredComposition` con `selectionMetadata` e cardinalità richieste; test `metconEngineIntegration.test.ts` e `metconGeneratorMultiMovement.test.ts`. |
| `DA-2` | Affinità cardio binaria presenza/assenza (nessun premio automatico a più cardio) | `IMPLEMENTATO` | Nessuna logica aggiuntiva nel generatore che premi `cardioCount > 1`. |
| `DA-3` | `INTERVAL` con cardio esplicito non disponibile fallisce con `missing_cardio` senza rilassare o ammettere conditional | `IMPLEMENTATO` / `VERIFICATO` | Test `INTERVAL (0, 4)` in `metconGeneratorMultiMovement.test.ts` restituisce `status: 'missing_cardio'`, `cardioMovements: []`, `cardioMovement: undefined` anche con `allowConditional: true`. |
| `DA-4` | `RUNTIME_MAX_CARDIO_POOL_SIZE = 9` | `IMPLEMENTATO` / `VERIFICATO` | Definito in `src/utils/metconGenerator.ts:300`. Verificato `boundedCardioPoolCount > 4 && <= 9` in `metconGeneratorMultiMovement.test.ts` e `<= 9` in `metconEngineIntegration.test.ts`. |
| `DA-5` | Nei formati legacy, i cardio occupano un prefisso contiguo in `allMovements` | `IMPLEMENTATO` / `VERIFICATO` | Enforced in `metconValidation.ts` e verificato per `(2,2)`, `(2,3)`, `(2,4)`, `(4,2)`, `(6,0)`. |
| `DA-6` | `cardioMovement === cardioMovements[0]` se `length === 1`, `undefined` se `0` o `>= 2`; fallback UI a `[cardioMovement]` solo se `cardioMovements === undefined` | `IMPLEMENTATO` / `VERIFICATO` | `deriveLegacySingleCardio()` in `metconGenerator.ts:303`, validatore `metconValidation.ts`, `resolveDisplayCardioMovements()` in `MetconGeneratorModal.tsx:117` e 6 casi UI in `metconGeneratorMultiMovement.test.ts`. |
| `DA-7` | Piani EMOM esatti risolti per ogni combinazione `f + c` | `IMPLEMENTATO` / `VERIFICATO` | EMOM `5` stazioni (`15'`) e `6` stazioni (`18'`) generati completi; EMOM `13'` con `5` stazioni, `60s` e `alternating_station` rifiutato come `invalid_options`. |
| `D1-A` | `INTERVAL` esclude incondizionatamente le varianti conditional | `IMPLEMENTATO` / `VERIFICATO` | `allowConditional = false` in `metconGenerator.ts:3023`; verificato dal caso `INTERVAL (0, 4)` con `allowConditional: true`. |
| `D2` | `INTERVAL` non inventa durate per movimenti non temporali | `VERIFICATO` | Osservato direttamente durante la verifica: `desiredDurationSec (720s)` rifiutato con `invalid_options` su sequenza `partially_evaluable`. |
| `D3` | Nessun fallback silenzioso a `0` funzionali | `IMPLEMENTATO` / `VERIFICATO` | Mono-cardio `INTERVAL` richiede doppio opt-in `allowZeroFunctionals` + `allowCardioOnly`; legacy rifiuta `functionalCount` `0` o `1`. |
| `D4` | `INTERVAL` preserva ordine reale delle stazioni | `IMPLEMENTATO` / `VERIFICATO` | Test `INTERVAL (2,2)`, `(1,3)`, `(0,2)`, `(0,3)` verificano corrispondenza d'ordine filtrata tra `cardioMovements` e `allMovements`. |
| Budget | `allMovements.length <= 6`, `validationAttempts <= 64`, `tuplesEmitted <= 2400`, `maxTuplesBudget <= 2400` | `IMPLEMENTATO` / `VERIFICATO` | Clamp aggiunto in `mergeSpaceDiagnostics()` e `perPartMaxTuples`; verificato nei test di budget e determinismo. |
| Persistenza | Nessuna chiave `cardioMovements`, `functionalCount`, `cardioCount` emessa in `MetconConfig` / `MetconResultLog` | `VERIFICATO` | Test dedicato in `metconGeneratorMultiMovement.test.ts` su output `toMetconConfig` e `toMetconResultLog`. |
| Preset WOD | `64` WOD CrossFit/Military invariati | `VERIFICATO` | `expect(ALL_CROSSFIT_WODS).toHaveLength(64)`. |
| `METCON_GENERATOR_RULES_VERSION` | Invariata a `'2.3.0'` | `VERIFICATO` | `src/utils/metconGenerator.ts:122`. |

---

## 5. Verifica delle Condizioni di Errore e Conflitto

Comportamenti verificati nella suite `metconGeneratorMultiMovement.test.ts`:
- Legacy con `cardioCount: 5` o `6` e `functionalCount` omesso → rifiuto pulito con `cardioMovements: []`, `cardioMovement: undefined`.
- Legacy con `functionalCount: 4, cardioCount: 3` (`> 6`) → rifiuto pulito con `cardioMovements: []`.
- Legacy con `functionalCount: 0` o `1` → rifiuto pulito con `cardioMovements: []`.
- Conflitto `cardioCount: 2` + `cardioPolicy: 'prohibited'` → rifiuto pulito.
- Conflitto `cardioCount: 0` + `cardioPolicy: 'required'` → rifiuto pulito.
- Richiesta vuota `functionalCount: 0, cardioCount: 0` → rifiuto pulito.
- EMOM `13 min`, `3+2 = 5` stazioni, `emomIntervalSec: 60`, `emomMode: 'alternating_station'` → `invalid_options`, `cardioMovements: []`.
- `INTERVAL (0, 4)` con `allowZeroFunctionals: true, allowCardioOnly: true, allowConditional: true` → `missing_cardio`, `cardioMovements: []`, `cardioMovement: undefined`.

---

## 6. Note sui Test `INTERVAL` e `EMOM` Durante la Verifica

1. **`INTERVAL` con `durationMin: 12` vs `intervalOptions: { rounds: 3 }`:**
   - Una chiamata iniziale nel nuovo test con `durationMin: 12` restituiva `invalid_options` coerente con `D2` (`desiredDurationSec (720s) non risolvibile su sequenza con durationEvaluability="partially_evaluable"` per `(2,2)`/`(1,3)`, e cicli work/rest non divisori esatti di `720s` per `(0,2)`/`(0,3)`).
   - Aggiornando il test al contratto idiomatico `intervalOptions: { rounds: 3 }` (senza `durationMin` imposto), tutte e 4 le configurazioni `(2,2)`, `(1,3)`, `(0,2)`, `(0,3)` risultano `complete` e rispettano `D4`/`DA-6`.
2. **`EMOM` incompatibile (`13'`, `5` stazioni, `60s`):**
   - Senza specificare `emomMode`, il motore seleziona legittimamente `combo_every_interval` (`13` intervalli × `60s` = `13'`). Specificando `emomMode: 'alternating_station'` viene verificata correttamente l'indivisibilità (`13 % 5 !== 0`) con esito `invalid_options`.
3. **`MetconGeneratorModal` drawer filtri:**
   - Il pannello filtri è chiuso di default (`showFilters = false`); il test apre il pulsante `Filtri & Opzioni di generazione` prima di verificare `'Max 6 movimenti'` e `'🎲 Auto'`.

---

## 7. Osservazione Architetturale Aperta (`G-10` — Budget di Esplorazione)

- `low_impact_aerobic.stressPreferences.preferredMaxJointImpact: 'low'` è una **preferenza soft** (non un vincolo hard).
- Prima di `MCP-2-C`, un EMOM adattivo a singolo cardio esplorava solo 2 partizioni (`(2,0)` / `(2,1)`), dedicando ~32 validazioni a `(2,1)` su `64`.
- Con `MCP-2-C`, la modalità adattiva esplora fino a **15 partizioni** `(f, c)` (`f >= 2, c >= 0, f + c <= 6`) condividendo il budget globale invariato di **64** validazioni (~4 tuple per partizione).
- Su seed adattivi arbitrari, il campione ridotto per singola partizione può far emergere un movimento cardio `high` impact anche per `low_impact_aerobic`. Su partizione dedicata `(2, 1)` (`functionalCount: 2, cardioCount: 1`), Pareto seleziona correttamente soli movimenti `low` impact.
- **Decisione adottata:** nessun vincolo hard occulto e nessun peso artificiale è stato introdotto; il comportamento viene tracciato come trade-off di `G-10` da valutare in una fase futura dedicata ai budget di ricerca.

---

## 8. Difetti Riscontrati e Risolti Durante la Fase

| ID | Problema | Causa | Correzione |
|---|---|---|---|
| `FIX-1` | `maxTuplesBudget` aggregato poteva superare `2400` (`2407`) | Ridistribuzione quota residua tra partizioni sommata senza clamp finale | `mergeSpaceDiagnostics()` applica `Math.min(RUNTIME_MAX_TUPLES, maxTuplesBudgetSum)` e `perPartMaxTuples` è clampato a `remainingTupleBudget`. |
| `FIX-2` | `TypeError` in `evaluateEmomTemporalFeasibility` su array con elementi `undefined` | Fixture test costruito con `bwForbidden.cardioMovement!` (`undefined` in multi-cardio) + assenza guardia difensiva | Corretto il fixture in `metconGeneratorM3281.test.ts` e aggiunta guardia difensiva `allMovements.every(m => Boolean(m && typeof m === 'object'))` in `metconValidation.ts`. |
| `FIX-3` | Conteggi residui in `metconEngineIntegration.test.ts` #19 | Righe `1269–1272` ancora a `10`/`54` dopo l'aggiornamento di `callsA` a `11` | Aggiornate a `11`, `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS - 11`, `{ amrap: 11 }`. |
| `FIX-4` | Errori di tipo/JSX in `metconGeneratorMultiMovement.test.ts` | Uso JSX in file `.ts`, `v.metconMetadata?.isCardio` inesistente e `number` al posto di `MetconMovementCountValue` | Sostituito JSX con `React.createElement`, usato predicato canonico `v.category === 'cardio' || v.primaryPattern === 'cyclic_cardio'`, tipizzato con `MetconMovementCountValue`. |
| `FIX-5` | 2 regressioni su test legacy (`m2MetconContextAnalyzer.test.ts:623`, `metconHardFilter.test.ts:884`) | Chiamate senza `cardioCount` che assumevano il vecchio default fisso `cardioCount = 1` | Aggiunto esplicitamente `cardioCount: 1` (e asserzione `cardioMovements` length `1` in `metconHardFilter.test.ts`) per preservare l'intento originario dei due test. |

---

## 9. Comandi Eseguiti e Risultati Effettivi (Quality Gate)

| # | Comando / Tool | Exit Code | Esito e dettagli reali |
|---|---|---|---|
| 1 | `npx tsc --noEmit` | `0` | Superato senza errori né warning. |
| 2 | `npx vitest run src/tests/metconGeneratorM3281.test.ts src/tests/metconGeneratorMultiMovement.test.ts` | `0` | `2/2` file, `37/37` test superati (`9.31s`): `metconGeneratorM3281.test.ts` (`13` test, `4369ms`), `metconGeneratorMultiMovement.test.ts` (`24` test, `1763ms`). |
| 3 | `npx vitest run` (suite completa **prima** della correzione `FIX-5`) | `1` | `84 passed \| 2 failed (86)` file, `1313 passed \| 2 failed (1315)` test, durata `306.00s`. Unici 2 fallimenti: `m2MetconContextAnalyzer.test.ts:623` e `metconHardFilter.test.ts:884` (`FIX-5`). |
| 4 | `npx tsc --noEmit && npx vitest run src/tests/m2MetconContextAnalyzer.test.ts src/tests/metconHardFilter.test.ts` (dopo `FIX-5`) | `0` | `2/2` file, `69/69` test superati (`8.36s`): `metconHardFilter.test.ts` (`47` test, `4971ms`), `m2MetconContextAnalyzer.test.ts` (`22` test, `194ms`). |
| 5 | `npm run build` | `0` | `vite build` completato in `4.22s` (`1952` moduli trasformati). PWA v2.0.0 `generateSW`, precache `20` entry (`3102.51 KiB`), generati `dist/sw.js` e `dist/workbox-afac4cd2.js`. Warning preesistenti: uso `__dirname` in `vite.config.ts:89:27` e chunk `index-*.js` `> 500 kB` (`2,603.26 kB`, gzip `631.65 kB`). |
| 6 | `compile_applet` | `ok` | `Build succeeded - the applet is compiled`. |
| 7 | `lint_applet` | `ok` | `Linting completed successfully` — esegue `$ tsc --noEmit` (**non è ESLint**). |

---

## 10. Regressioni Note

Nessuna regressione applicativa riscontrata dopo `FIX-1`..`FIX-5`.  
Le uniche modifiche a test preesistenti riguardano assunzioni esplicitamente superate da `MCP-2-C` (default adattivo multi-cardio, `DA-4` pool cardio `<= 9`, `DA-6` proiezione `cardioMovement`, esplorazione `L2` di `(4, 0)`).

---

## 11. Limitazioni della Verifica

1. **`NO_GIT`:** repository `.git` assente nell'ambiente; nessun `git diff` o `git status` è stato verificabile.
2. **`NO_ESLINT_CONFIG`:** nessuna configurazione ESLint presente; lo script `npm run lint` (e quindi `lint_applet`) esegue soltanto `tsc --noEmit`.
3. **Suite completa dopo `FIX-5`:** dopo l'aggiornamento dei soli 2 file di test `m2MetconContextAnalyzer.test.ts` e `metconHardFilter.test.ts` (nessun file applicativo modificato), non è stata rieseguita l'intera suite da 86 file (`306s`); sono stati rieseguiti `npx tsc --noEmit` e i 2 file modificati (`69/69` passati).
4. **Verifica manuale browser/PWA:** nessuna verifica interattiva manuale su browser reale o dispositivo mobile; `npm run build` certifica la generazione degli artefatti `dist/sw.js` e `dist/workbox-afac4cd2.js`, non l'installazione su dispositivo.

---

## 12. Conclusione e Prossimo Passo

`MCP-2-C` è completata entro il perimetro autorizzato e pronta per la revisione indipendente e l'aggiornamento manuale GitHub da parte dell'utente.  
In conformità alle istruzioni permanenti di IronTrack, **il lavoro si ferma qui**: non sono avviate fasi successive (`MCP-3`, `MCP-R4C`, `MCP-4`).

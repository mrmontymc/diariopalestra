# Report Implementazione — `M.4.3.4-R5.1`
## Modular Duration Policy & Removal of Global 9–15 Min Hardcap

- **Fase:** `M.4.3.4-R5.1`
- **Data:** 27 dicembre 2026
- **Workspace:** `/app/applet`
- **Modalità:** `CONTROLLED IMPLEMENTATION — STRICT SCOPE`
- **Stato Git:** `.git` assente (`NO_GIT`); nessuna operazione Git di scrittura eseguita.
- **Verdetto:** **`R5.1 COMPLETED — ACCEPTED`**

---

## A. Baseline e Decisioni Approvate

### Versioni invariate
- `METCON_GENERATOR_RULES_VERSION`: `'2.3.0'` (invariato)
- `BACKUP_SCHEMA_VERSION`: `2` (invariato)
- `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS`: `64` (invariato)
- Contratti R4 (`src/types/metconDomain.ts`, `src/utils/intervalEngine.ts`, `src/utils/metconDomainContracts.ts`): **non modificati**

### Decisioni aperte registrate come `[APPROVED]`
| ID | Decisione | Fase applicativa |
|---|---|---|
| **OD-R5-01** | **C** — chip dinamici contestuali + input personalizzato | **Implementata in R5.1** (`MetconGeneratorModal.tsx`) |
| **OD-R5-02** | **B** — selezione formato guidata da profilo, compatibilità e stimolo | R5.3 (non ancora implementata) |
| **OD-R5-03** | **C** — composizione progressiva/adattiva senza preset obbligatori o rapporti fissi | R5.2 (non ancora implementata) |
| **OD-R5-04** | **B** — nessuna nuova dimensione Pareto; ordinamento deterministico separato | R5.3 (non ancora implementata) |
| **OD-R5-05** | **B** — riutilizzo di `MetconGenerationMetadata` esistente | R5.2 (non ancora implementata) |
| **OD-R5-06** | **B** — budget globale invariato a `64` | Mantenuto a `64` |

---

## B. File Creati e Modificati

### File creati
1. `src/utils/metconDurationPolicy.ts` — modulo puro e deterministico (zero dipendenze da React, DOM, storage, backup o `metconGenerator.ts`).
2. `src/tests/metconDurationPolicy.test.ts` — 14 test unitari e di integrazione per la policy temporale, i contratti R4 riutilizzati e la generazione fuori `9–15` minuti.
3. `docs/audit/R5-1-duration-policy-implementation-report.md` — questo report.

### File applicativi modificati
1. `src/utils/metconGenerator.ts` — rimosso il controllo hard `9–15` minuti e il pool inline `availableDurations`; delegato a `validateRequestedDurationMin` e `resolveDefaultRandomDurationMin`.
2. `src/utils/metconValidation.ts` — scoping del controllo di parità `durationMin`/`timeCapSec` tramite `requiresDurationEqualsTimeCap` per `amrap`/`emom`, distinguendo esplicitamente il comportamento legacy `GeneratedMetcon` per `for_time`.
3. `src/utils/metconTiming.ts` — rimossi i riferimenti testuali `"9–15 minuti"` / `"9–15'"` dalla diagnostica di incompatibilità `power_sprint` per formati continui.
4. `src/utils/metconCandidateAdapter.ts` — aggiornato il commento JSDoc di `computeEffectiveEmomMovementWindowSec` (`across 9-15 minutes` → `across the full workout duration`); lasciata intatta la logica interna `durationMin < 3`.
5. `src/components/MetconGeneratorModal.tsx` — implementata `OD-R5-01`: rimosso badge `9-15 MIN` (`DURATA LIBERA`), etichette contestuali per protocollo (`AMRAP`, `For Time`, `EMOM`, `random`), chip rapidi di selezione, input numerico personalizzato con gestione virgola decimale ed errori espliciti senza coercizione silenziosa, preservazione del valore valido al cambio formato, badge card chiarito (`finestra` per AMRAP, `cap` per For Time, secondi totali per EMOM).

### Test modificati
1. `src/tests/metconGeneratorDeterminism.test.ts` — sezione 9.6 aggiornata (`8` e `16` ora validi; `0`, `-5`, `NaN`, `Infinity`, `-Infinity` restano rifiutati).
2. `src/tests/metconUiDiagnosticsMapper.test.ts` — fixture testuali allineate al nuovo messaggio `power_sprint` privo di `"9–15"`.
3. `src/tests/metconGeneratorModal.test.tsx` — aggiunti 3 test UI per `OD-R5-01`.
4. `src/tests/metconHardFilter.test.ts` — aggiornata fixture `invalid_options` da `durationMin: 5` (ora valida) a `durationMin: -5`.
5. `src/tests/metconMetadataPropagation.test.tsx` — aggiornate fixture `invalid_options` da `durationMin: 5` e `40` (ora valide) a `0` e `-5`.

### Documenti aggiornati
1. `docs/adr/ADR-M434-R5-P2-metcon-interval-technical-specification.md` — `OD-R5-01..06` aggiornate a `[APPROVED]` con fase applicativa.
2. `docs/audit/R5-P2-metcon-acceptance-matrix.md` — annotati gli scenari coperti in R5.1 (`TC-DUR-02`, `TC-DUR-03`, quota policy di `TC-DUR-05`, `TC-DUR-07`, `TC-DUR-08`) preservando invariato il totale di **66 scenari**.
3. `docs/adr/ADR-M434-R5-P1-metcon-interval-generator-architecture.md` — aggiunta nota di stato sulle decisioni approvate.

### File eliminati
Nessuno.

---

## C. Architettura della Duration Policy (`metconDurationPolicy.ts`)

- **Nessun vincolo globale arbitrario:** `validateRequestedDurationMin` accetta qualsiasi numero finito `> 0` senza tetti universali (`9–15`, `6–25`, `180s`, `85%`, `10–180s`).
- **Pool random separato:** `METCON_DEFAULT_RANDOM_DURATION_POOL_MIN` (`[9..15]`) viene usato **esclusivamente** quando `options.durationMin === undefined` (`resolveDefaultRandomDurationMin`).
- **Contratti R4 esatti:** `evaluateProtocolDurationContract` / `buildProtocolTimingContract` restituiscono `MetconTimingContract` con esattamente i 6 campi canonici (`desiredDurationSec?`, `prescribedDurationSec?`, `estimatedDurationSec`, `timeCapSec?`, `actualElapsedSec?`, `durationEvaluability`), mantenendo `temporalFeasibility` separata nel risultato.
- **Mapping `interval` read-only:** utilizza esclusivamente `buildIntervalExecutionPlan` (nessun composer `interval` introdotto), convertendo `durationSummary.prescribedDurationSec === null` in campo omesso (`undefined`) su `MetconTimingContract`.
- **Protocolli supportati in policy:** `amrap`, `emom`, `for_time`, `rounds_for_time`, `rounds_cap`, `tabata`, `interval`, `free` (rifiuta `timeCapSec`), `navy_seal`, `multi_event`.

---

## D. Residui Testuali Legacy Fuori Perimetro

Ricerca `grep` su `src/` (esclusi test) dopo l'implementazione: **nessun hardcap funzionale `9–15` residuo**.
Restano intenzionalmente invariate 3 etichette cosmetiche legacy esterne a `MetconGeneratorModal.tsx` (nessun blocco funzionale):
- `src/components/MetconCustomizerModal.tsx:1049` (`🎲 Genera Casuale (9-15')`)
- `src/components/RoutineEditorModal.tsx:2431` (`Genera Metcon (9-15')` — referenziato da test esistenti in 9 file)
- `src/App.tsx:695` (`genera circuiti guidati 9-15'`)
- Falso positivo non correlato: `src/data/defaultVariants.ts:1822` (`9-15 kg`).

---

## E. Quality Gates e Verifiche Eseguite

| Comando / Tool | Exit / Esito | Dettagli |
|---|---|---|
| `npx tsc --noEmit` | Exit `0` — PASS | Nessun errore TypeScript |
| `lint_applet` | PASS | `$ tsc --noEmit` (nessun linter ESLint separato configurato) |
| `compile_applet` | PASS | Build applet riuscita |
| `npx vitest run` (suite completa) | Exit `1` — 80/82 file passati (1.159/1.162 test) | Unici 3 fallimenti: fixture legacy che usavano `durationMin: 5` (`metconHardFilter.test.ts:1315`, `metconMetadataPropagation.test.tsx:165`) e `durationMin: 40` (`metconMetadataPropagation.test.tsx:263`) come valori "invalidi". Durata: `269.42s`. |
| `npx vitest run src/tests/metconHardFilter.test.ts src/tests/metconMetadataPropagation.test.tsx src/tests/metconDurationPolicy.test.ts` (dopo fix fixture) | Exit `0` — **3/3 file, 72/72 test passati** | Tutti e 3 i file verificati verdi (`45 + 13 + 14`). Durata: `18.06s`. |
| `npx vitest run src/tests/metconDurationPolicy.test.ts src/tests/metconGeneratorDeterminism.test.ts src/tests/metconUiDiagnosticsMapper.test.ts src/tests/metconGeneratorModal.test.tsx src/tests/metconGeneratorLifecycleB2.test.tsx src/tests/metconProtocolTimingP0.test.ts` | Exit `0` — **6/6 file, 100/100 test passati** | Eseguito prima dell'aggiunta di `24'` a `TC-DUR-03` (poi ri-verificato nei 72/72 sopra). Durata: `18.49s`. |
| `npm run build` | Exit `0` — PASS | Vite v8.3.6 (`5.31s`), PWA v2.0.0 (`dist/sw.js`, `dist/workbox-afac4cd2.js`, 20 precache entries, `3016.41 KiB`). Warning preesistenti noti: `__dirname` in `vite.config.ts:89:27` e chunk > 500 kB. |

---

## F. Limitazioni e Non Eseguito

- Dopo l'aggiornamento delle 3 fixture nei 2 file di test (`metconHardFilter.test.ts`, `metconMetadataPropagation.test.tsx`) è stata rieseguita solo la verifica mirata su quei file + `metconDurationPolicy.test.ts` (non una seconda esecuzione integrale da ~270s); gli altri 79 file avevano già superato l'esecuzione completa precedente.
- Nessun test manuale interattivo in browser reale o verifica installazione PWA su dispositivo fisico.
- `.git` assente: nessun diff Git ispezionabile.
- Nessun ESLint dedicato oltre a `tsc --noEmit` eseguito da `lint_applet`.

---

## G. Perimetro Non Anticipato (R5.2 / R5.3)

Non sono stati implementati in R5.1:
- `src/utils/metconIntervalComposer.ts` né generazione automatica del protocollo `interval` (R5.2);
- modifiche a `selectCandidateFormatOrder` o aggiunta di `'interval'` in `MetconGeneratorModal.tsx` (R5.2/R5.3);
- modifiche ai profili di condizionamento, allo scorer Pareto (`totalScore: null`), a `toMetconConfig()` / `toMetconResultLog()`, allo schema Backup V2 o alle dipendenze.

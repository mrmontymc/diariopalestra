# MCP-3-D — Verifica diagnostica UI, warning EMOM e regressione finale

**Fase:** `M.4.3.4-MCP-3-D`  
**Modalità:** CONTROLLED IMPLEMENTATION — STRICT SCOPE  
**Workspace:** `/app/applet`  
**Esito / Verdict:** **`MCP-3-D COMPLETED WITH LIMITATIONS`**

---

## 1. Obiettivi e perimetro

Obiettivi autorizzati della fase `MCP-3-D`:

- **D-1:** Verificare/implementare la nota informativa non bloccante D3-3 per piani EMOM con `emomMode === 'all_movements'` e `6` movimenti, usando esclusivamente `availableWorkWindowSecPerMovement` (senza soglie arbitrarie, claim di pericolo, stime di velocità per movimenti non in secondi o impatto su scoring/Pareto/hard filter/validità).
- **D-2:** Verificare la visibilità end-to-end nel percorso UI reale (`generateRandomMetcon → GeneratedMetcon.reasons → extractMetconUiDiagnostics / extractAdditionalDiagnosticNotes → MetconDiagnosticsDetailsPanel / Note aggiuntive`), senza duplicazioni e senza bloccare l'esito.
- **D-3:** Verificare che la UI non dichiari false garanzie di arresto automatico live per `timeCapSec` di `INTERVAL` (`B-1` resta **BLOCKED**), non confonda `timeCapSec` con `prescribedDurationSec`, rispetti `isPersistableToRoutine` e non introduca `isActivatableLive`.
- **D-4:** Verificare l'assenza di regressioni architetturali rispetto a `MCP-3-A`, `MCP-3-B`, `MCP-3-C` e agli invarianti esistenti.

Perimetro **rigorosamente escluso** (non avviato): `B-1`, `MCP-4`, `MCP-R4C`, `E1-SF`, `G-10`, modifiche a `intervalEngine.ts`, `WorkoutContext.tsx`, `MetconSection.tsx`, `metconDurationPolicy.ts`, `metconIntervalComposer.ts`, `metconTiming.ts`, `backupService.ts`, Backup V2 (`BACKUP_SCHEMA_VERSION = 2`), `defaultVariants.ts`, `catalogFingerprint`, WOD benchmark/predefiniti, `METCON_GENERATOR_RULES_VERSION = '2.3.0'`.

---

## 2. Documentazione esaminata

Documenti obbligatori di riferimento letti nella sessione di audit preliminare:

1. `docs/adr/ADR-M434-MCP-3-temporal-policy-decisions.md`
2. `docs/audit/MCP-3-DA-R1-runtime-contract-and-decision-formalization-report.md`
3. `docs/audit/MCP-3-A-temporal-policy-implementation-report.md`
4. `docs/audit/MCP-3-B-emom-adaptive-diagnostics-report.md`
5. `docs/audit/MCP-3-C-persistence-contract-alignment-report.md`
6. `docs/audit/MCP-0-decision-matrix-and-roadmap.md`

---

## 3. Audit del percorso diagnostico

Catena verificata direttamente sul codice sorgente:

1. **Engine / finalizzazione vincitore:** `src/utils/metconGenerator.ts` (linee `2282–2325`) costruisce `finalizedMetcon.reasons` a partire da `selection.diagnostics.selectionReasons` e vi aggiunge eventuali note cardio/fallback e, ora, la nota D3-3 EMOM.
2. **Trasparenza finale del generatore:** `src/utils/metconGenerator.ts` (linee `4516–4561`) propaga `transparencyReasons = [...(validatedMetcon.reasons ?? [])]` aggiungendo eventuali note di profilo/coerenza sul `GeneratedMetcon` restituito.
3. **Mapper UI:** `src/utils/metconUiOptions.ts` (`extractAdditionalDiagnosticNotes`, linee `777–832`; `extractMetconUiDiagnostics`, linee `891–930`) estrae `gen.reasons`, deduplica tramite `Set`, esclude solo i prefissi già rappresentati in sezioni dedicate (`Profilo applicato di default...`, `Coerenza formati profilo...`, `Fallback D-06 Livello 1/2:`) e lascia passare intatta la nota D3-3 in `additionalNotes`.
4. **Rendering pannello dettagli:** `src/components/MetconDiagnosticsDetailsPanel.tsx` (`getDisplayableAdditionalNotes`, riga `472`) deduplica e visualizza `additionalNotes` nella sezione `Note aggiuntive`, mentre il blocco `Valutazione temporale` (linee `380–435`) mostra le metriche numeriche (`Finestra per movimento` per EMOM, `Durata finestra` / `Time cap massimo` / `Giri target` per formati non-EMOM).

**Osservazione verificata:** `assembleAndValidateCandidate` (linee `2790–2878`) costruiva un array `reasons` locale che viene poi **integralmente sovrascritto** da `finalizedMetcon` alla riga `2308` (`const reasons: string[] = [...selection.diagnostics.selectionReasons]`). Durante l'esecuzione dei test mirati è stato rilevato proprio questo comportamento: la nota inserita inizialmente in `assembleAndValidateCandidate` andava persa prima del ritorno. Lo spostamento nel builder di `finalizedMetcon` (dopo la selezione del vincitore) ha risolto il problema senza modificare scoring, Pareto, hard filter o validazione.

---

## 4. Stato iniziale del warning EMOM (D3-3)

- **Prima di `MCP-3-D`:** la nota informativa non bloccante D3-3 per EMOM `all_movements` con `6` movimenti era **assente** da `src/utils/metconGenerator.ts`.
- **Dopo `MCP-3-D`:** la nota viene emessa esattamente una volta in `finalizedMetcon.reasons` esclusivamente quando:
  - `winningMetcon.type === 'emom'`
  - `winningMetcon.emomMode === 'all_movements'`
  - `winningMetcon.allMovements.length === 6`
  - `winningMetcon.temporalFeasibility?.protocolType === 'emom'`
- **Testo emesso:**  
  `Nota informativa EMOM (all_movements con 6 movimenti): finestra temporale disponibile per movimento pari a ${formattedWindow} s (dato aritmetico dell'intervallo; nessuna soglia di sicurezza né stima dei tempi di esecuzione per movimenti non in secondi).`
- **Fonte dati:** esclusivamente `winningMetcon.temporalFeasibility.availableWorkWindowSecPerMovement`, arrotondato a `1` decimale con virgola decimale italiana coerente con `formatSeconds` in `MetconDiagnosticsDetailsPanel.tsx`.
- **Invarianti rispettate:** nessuna soglia arbitraria di sicurezza, nessuna etichetta di pericolo, nessuna stima di velocità per movimenti non in secondi, nessun impatto su scoring/Pareto/hard filter/validità/conversione routine/log, nessuna introduzione di nuovi tipi o codici diagnostici pubblici.

---

## 5. Modifiche realizzate e motivazioni

| File modificato | Intervento | Motivazione |
|---|---|---|
| `src/utils/metconGenerator.ts` | Aggiunto blocco D3-3 in `finalizedMetcon.reasons` (linee `2303–2317`) e rimosso il blocco inefficace precedentemente inserito in `assembleAndValidateCandidate` (dove `reasons` veniva sovrascritto). | Garantire emissione effettiva, singola, deterministica e post-selezione della nota informativa D3-3 senza toccare pipeline di validazione o scoring. |
| `src/tests/metconGeneratorM3281.test.ts` | Aggiunti import (`toMetconConfig`, `toMetconResultLog`, `extractMetconUiDiagnostics`) e suite `T11` (2 test) su emissione/assenza della nota D3-3, valore `availableWorkWindowSecPerMovement`, `not_evaluable`/`null` per movimenti non in secondi, conversioni non bloccanti ed estrazione singola dal mapper UI. | Verificare a livello engine e mapper il rispetto rigoroso di D3-3 e l'assenza di falsi positivi su `alternating_station` (6 mov) e `all_movements` (<6 mov). |
| `src/tests/metconDiagnosticsBanner.test.tsx` | Aggiunti import (`generateRandomMetcon`, `INITIAL_EXERCISE_VARIANTS`, `createMetconInventoryFromPreset`) e 2 test UI su `<MetconGenerationDiagnosticsBanner />`: (1) resa singola in `Dettagli analisi` → `Note aggiuntive` con `10 s` e `Finestra per movimento` e `isComplete === true`; (2) resa di `Time cap massimo: 720 s` senza claim di arresto automatico live. | Coprire l'integrazione end-to-end fino al DOM del banner diagnostico e verificare l'assenza di claim ingannevoli su `timeCapSec`. |

Nessun file applicativo di UI (`MetconGeneratorModal.tsx`, `MetconDiagnosticsDetailsPanel.tsx`, `metconUiOptions.ts`) è stato modificato: il flusso esistente propagava e deduplicava già correttamente la nota.

---

## 6. Verifica della visibilità UI (D-2)

- **Test automatico end-to-end DOM (eseguito):** `src/tests/metconDiagnosticsBanner.test.tsx` conferma che per un EMOM `all_movements` con `6` movimenti e `emomIntervalSec: 60`:
  - `diag?.generationOutcome.isComplete === true`;
  - aprendo `Dettagli analisi`, la sezione `mcp3d-details-notes` contiene esattamente **1** `listitem` con il prefisso `Nota informativa EMOM (all_movements con 6 movimenti)` e il valore `10 s`;
  - il testo non contiene claim di pericolo o di arresto automatico;
  - `mcp3d-diagnostics-details` mostra `Finestra per movimento` e `10 s`.
- **Verifica statica:** `extractAdditionalDiagnosticNotes` (`metconUiOptions.ts:777–832`) e `getDisplayableAdditionalNotes` (`MetconDiagnosticsDetailsPanel.tsx:472`) deduplicano tramite `Set`, impedendo duplicazioni. `MetconDiagnosticsDetailsPanel.tsx` non espone direttamente `temporalFeasibility.rationale`.
- **Limite:** non è stata eseguita una verifica visiva/interattiva manuale in un browser reale o su dispositivo mobile.

---

## 7. Verifica delle comunicazioni relative a `timeCapSec` (D-3)

Esito verifiche statiche (`grep` su `src/` e ispezione diretta dei file) e automatiche:

- **`isActivatableLive`:** assente in tutta `src/` (confermato via `grep`).
- **`arresto automatico` / `interrompe automaticamente` / `auto-stop`:** nessuna occorrenza nei sorgenti applicativi di produzione (`src/components/` e `src/utils/`); unica occorrenza di `auto-stop` è un commento in un test preesistente per Tabata (`src/tests/c11LifecycleAndIsolation.test.tsx:246`), oltre alle asserzioni negative nei test `MCP-3-D` e `metconDurationPolicy.test.ts`.
- **`MetconDiagnosticsDetailsPanel.tsx:419–423`:** etichetta `timeCapSec` esclusivamente come `Time cap massimo` (es. `720 s`), senza claim di arresto automatico live. Verificato anche da test automatico in `metconDiagnosticsBanner.test.tsx:771–798` (usando `for_time`, che condivide lo stesso ramo `else` di `temporal.protocolType === 'emom'`).
- **`MetconGeneratorModal.tsx:548`:** chiama direttamente `toMetconConfig(currentMetcon, variants)` (che applica il contratto canonico `MCP-3-C`, richiedendo `isPersistableToRoutine === true` per `interval`). Attualmente il modal non espone il formato `interval` all'utente e non pre-controlla `isPersistableToRoutine` in UI: **da collegare esplicitamente** quando `interval` sarà esposto nel generatore UI.
- **Osservazione fuori perimetro (non modificata):** `src/components/MetconCustomizerModal.tsx:730–733` valorizza `draftLog.timeCapSec` per `type === 'interval'` a partire da `intervalPlanRes.value.durationSummary.prescribedDurationSec ?? undefined`, sovrapponendo semanticamente `prescribedDurationSec` e `timeCapSec` nel percorso del customizer manuale. Si segnala per eventuale fase dedicata (`B-1` / cleanup customizer).
- **`B-1` (enforcement live di `timeCapSec` per `INTERVAL`):** confermato **BLOCKED** e non avviato.

---

## 8. Matrice dei test

| Area | Tipo verifica | Dettaglio | Esito |
|---|---|---|---|
| `MCP-3-D` D3-3 EMOM `all_movements` 6 mov (`60s` → `10 s`, caso decimale `45s` → `7,5 s` se generabile, `not_evaluable`/`null` non in secondi, non bloccante, estrazione singola) | Test automatico (`metconGeneratorM3281.test.ts`) | Suite `T11` | **SUPERATO** |
| Assenza nota D3-3 su `alternating_station` (6 mov) e `all_movements` (<6 mov) | Test automatico (`metconGeneratorM3281.test.ts`) | Suite `T11` | **SUPERATO** |
| Resa singola nota D3-3 nel banner DOM (`Dettagli analisi` → `Note aggiuntive`) + `Finestra per movimento` | Test automatico (`metconDiagnosticsBanner.test.tsx`) | Render React + `@testing-library/react` | **SUPERATO** |
| Assenza claim di arresto automatico live per `Time cap massimo` nel banner DOM | Test automatico (`metconDiagnosticsBanner.test.tsx`) | Ramo condiviso non-EMOM (`for_time`, `timeCapSec: 720`) | **SUPERATO** |
| Assenza `isActivatableLive`, `arresto automatico`, `interrompe automaticamente` in produzione | Verifica statica (`grep` + ispezione file) | `src/` | **VERIFICATO** |
| `isPersistableToRoutine` allineato a `toMetconConfig()` (`MCP-3-C`) | Verifica statica + suite completa (`metconIntervalPersistence.test.ts`, `metconIntervalPipeline.test.ts`) | Nessuna modifica a `MCP-3-C` | **SUPERATO** |
| Regressione `MCP-3-A` / `MCP-3-B` / EMOM (`alternating_station` 3 & 6 mov, Chelsea, `all_movements`) | Test automatico (suite mirata + suite completa) | `metconEmomModes.test.tsx`, `metconEmomChelseaR2.test.tsx`, `metconGeneratorM3281.test.ts`, `metconDurationPolicy.test.ts` | **SUPERATO** |
| Verifica visiva/interattiva in browser reale e test installazione PWA su dispositivo | Verifica manuale UI / device | Non eseguita in questo ambiente | **NON ESEGUITA** |
| Verifica UI specifica con `preferredType: 'interval'` nel `MetconGeneratorModal` | Verifica UI / test | Non applicabile oggi: il modal non espone `interval` | **N/A (fuori UI corrente)** |

---

## 9. Risultati TypeScript, suite mirata, suite completa e build

| Controllo | Comando esatto | Exit code | Risultato | Durata / Note |
|---|---|---:|---|---|
| TypeScript (`tsc`) | `npx tsc --noEmit` | `0` | Nessun errore | 1° run + 2° run post-fix entrambi exit `0` |
| Lint reale (ESLint) | *(non configurato)* | N/A | Non disponibile | `package.json:11` definisce `"lint": "tsc --noEmit"`, non ESLint (`NO_ESLINT_CONFIG`) |
| Suite mirata (1° run pre-fix) | `npx vitest run src/tests/metconGeneratorM3281.test.ts src/tests/metconUiDiagnosticsMapper.test.ts src/tests/metconDiagnosticsBanner.test.tsx src/tests/metconEmomModes.test.tsx src/tests/metconEmomChelseaR2.test.tsx` | `1` | `3 passed / 2 failed` (`94/96`) | Ha intercettato il bug reale di sovrascrittura `reasons` in `finalizedMetcon` (`metconGenerator.ts:2308`) |
| Suite mirata (2° run post-fix) | Stesso comando | `0` | `5/5` file, `96/96` test superati | `22.73s` (`metconGeneratorM3281`: 21, `metconUiDiagnosticsMapper`: 25, `metconDiagnosticsBanner`: 19, `metconEmomModes`: 21, `metconEmomChelseaR2`: 10) |
| Suite completa | `npx vitest run` | `0` | `86/86` file, `1333/1333` test superati | `297.84s` (`1329` baseline `MCP-3-C` + `4` nuovi test `MCP-3-D`) |
| Build di produzione + PWA | `npm run build` | `0` | `vite v8.3.6`, `1952 modules transformed`, built in `2.53s` | `PWA v2.0.0`, `mode generateSW`, `precache 20 entries (3109.23 KiB)`, generati `dist/sw.js` e `dist/workbox-afac4cd2.js` |

**Warning preesistenti in build (non introdotti da `MCP-3-D`):**
1. Vite native config loader warning su `__dirname` in `vite.config.ts:89:27`.
2. Chunk size warning (`dist/assets/index-CDq6ezPJ.js` > `500 kB`, `2,610.14 kB │ gzip: 633.19 kB`).

---

## 10. File modificati e creati

- **Modificati:**
  - `src/utils/metconGenerator.ts`
  - `src/tests/metconGeneratorM3281.test.ts`
  - `src/tests/metconDiagnosticsBanner.test.tsx`
- **Creati:**
  - `docs/audit/MCP-3-D-diagnostic-ui-and-regression-report.md`
- **Eliminati:** nessuno.

---

## 11. File protetti verificati come non modificati

Non sono stati modificati in `MCP-3-D`:

- `src/utils/intervalEngine.ts`
- `src/context/WorkoutContext.tsx`
- `src/components/MetconSection.tsx`
- `src/utils/metconDurationPolicy.ts`
- `src/utils/metconIntervalComposer.ts`
- `src/utils/metconTiming.ts`
- `src/utils/backupService.ts`
- `src/data/defaultVariants.ts`
- `src/utils/metconUiOptions.ts`
- `src/components/MetconGeneratorModal.tsx`
- `src/components/MetconDiagnosticsDetailsPanel.tsx`
- `src/components/MetconCustomizerModal.tsx`
- Backup V2 (`BACKUP_SCHEMA_VERSION = 2`), `catalogFingerprint`, WOD benchmark/predefiniti, `METCON_GENERATOR_RULES_VERSION = '2.3.0'`, Pareto 5D, budget `64`, cap `2400` tuple.

*(Nota: la verifica di non modifica si basa sulle operazioni effettuate nella sessione; `.git` non è presente nell'ambiente, quindi nessun `git diff` è stato ispezionato.)*

---

## 12. Limitazioni ambientali

- **`NO_GIT`:** directory `.git` assente (presente solo `.gitignore`); impossibile certificare `git status` / `git diff`.
- **`NO_ESLINT_CONFIG`:** `package.json` esegue `tsc --noEmit` nello script `lint`; nessun lint ESLint reale è configurato.
- **Nessuna verifica manuale browser / device:** la resa UI è stata verificata tramite test automatici `jsdom` + `@testing-library/react`, non su browser reale né con installazione PWA su dispositivo.
- **Verifica `timeCapSec` in `MetconDiagnosticsDetailsPanel`:** testata automaticamente sul ramo non-EMOM condiviso con `for_time`, poiché `MetconGeneratorModal` non espone ancora il formato `interval`.

---

## 13. Problemi residui, raccomandazioni e stop

1. **`B-1` (enforcement live `timeCapSec` per `INTERVAL`):** resta **BLOCKED**; non implementato in `MCP-3-D`.
2. **`MetconCustomizerModal.tsx:730–733` (osservazione fuori perimetro):** nel percorso `type === 'interval'`, `draftLog.timeCapSec` eredita `prescribedDurationSec ?? undefined`. Da valutare in una futura fase dedicata per mantenere distinta la semantica tra durata prescritta e time cap.
3. **Esposizione futura di `interval` in `MetconGeneratorModal.tsx`:** quando il generatore UI esporrà `preferredType: 'interval'`, aggiungere un pre-controllo esplicito su `isPersistableToRoutine` in UI prima di abilitare `handleApplyToRoutine` (in aggiunta alla guardia già garantita da `toMetconConfig()`).
4. **Workstream successivi non avviati:** `B-1`, `MCP-4`, `MCP-R4C`, `E1-SF`, `G-10`.

---

## Verdict finale

**`MCP-3-D COMPLETED WITH LIMITATIONS`**

Tutti gli obiettivi implementativi e di regressione automatica di `MCP-3-D` risultano completati con exit `0` (`tsc --noEmit`, `5/5` file / `96/96` test mirati, `86/86` file / `1333/1333` test completi, `npm run build` + PWA). Il verdict riporta `WITH LIMITATIONS` per trasparenza sulle limitazioni ambientali (`NO_GIT`, `NO_ESLINT_CONFIG`, assenza di verifica manuale su browser/dispositivo reale) e sulle due osservazioni fuori perimetro documentate (`MetconCustomizerModal.tsx:730–733`, futuro binding UI `isPersistableToRoutine` quando `interval` sarà esposto).

**STOP obbligatorio:** nessuna fase successiva (`B-1`, `MCP-4`, `MCP-R4C`, `E1-SF`) è stata avviata. Si attende revisione e autorizzazione esplicita dell'utente.

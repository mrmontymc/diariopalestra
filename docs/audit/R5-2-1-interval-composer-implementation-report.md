# Report di Implementazione — M.4.3.4-R5.2.1
## Contracts & Pure INTERVAL Composer

- **Fase:** `M.4.3.4-R5.2.1`
- **Workspace:** `/app/applet` (`diariopalestra` / IronTrack)
- **Modalità:** `CONTROLLED IMPLEMENTATION — STRICT SCOPE (R5.2.1 ONLY)`
- **Stato Git:** `NO_GIT` (directory `.git` assente; nessun diff Git ispezionato né operazioni di scrittura eseguite)
- **Stato ESLint:** `NO_ESLINT_CONFIG` (TypeScript verificato separatamente con `npx tsc --noEmit`)
- **Data:** 27 dicembre 2026
- **Verdetto:** **`R5.2.1 COMPLETED — ACCEPTED`**

---

## 1. Obiettivo e Perimetro Autorizzato

Implementazione rigorosamente isolata della sola fase **R5.2.1**:
1. Formalizzazione delle otto decisioni approvate **`DD-R5.2-01` .. `DD-R5.2-08`** (`[APPROVED]`) nell'ADR principale.
2. Definizione dei contratti TypeScript per il composer INTERVAL (`MetconIntervalOptions`, `IntervalTemporalFeasibilityReport`, `MetconIntervalPrescriptionUnitMode`, `IntervalProfileCoherenceDiagnostic`).
3. Creazione del modulo puro e deterministico **`src/utils/metconIntervalComposer.ts`**.
4. Creazione della suite unitaria dedicata **`src/tests/metconIntervalComposer.test.ts`** (categorie A–H).
5. Riconciliazione della matrice di accettazione **`docs/audit/R5-P2-metcon-acceptance-matrix.md`** mantenendo invariati gli ID e il totale di **66 scenari**.
6. Verifica di compatibilità con il runtime **R4** (`buildIntervalExecutionPlan`) e con la policy temporale **R5.1** (`evaluateProtocolDurationContract`).

Nessuna integrazione nella pipeline (`metconGenerator.ts`), nessun sblocco/modifica di catalogo, nessuna modifica UI, nessuna modifica ai profili/Pareto e nessuna modifica a Backup V2.

---

## 2. File Creati

| File | Motivazione |
|---|---|
| `src/utils/metconIntervalComposer.ts` | Modulo puro e deterministico per comporre sequenze `MetconIntervalSequenceSpec` valide e compatibili con `buildIntervalExecutionPlan()` (R4) ed `evaluateProtocolDurationContract()` (R5.1). |
| `src/tests/metconIntervalComposer.test.ts` | Suite unitaria dedicata (26 test) a copertura delle categorie obbligatorie A–H e delle decisioni `DD-R5.2-01..08`. |
| `docs/audit/R5-2-1-interval-composer-implementation-report.md` | Il presente report finale di fase. |

---

## 3. File Modificati

| File | Motivazione |
|---|---|
| `docs/adr/ADR-M434-R5-P2-metcon-interval-technical-specification.md` | Aggiunta Sezione 13.1 con formalizzazione `[APPROVED]` di `DD-R5.2-01` .. `DD-R5.2-08` e riallineamento fasi (`R5.2.1` / `R5.2.2` / `R5.3` / `R5.4`) nella sintesi di Sezione 14. |
| `src/types/metconEngine.ts` | Aggiunti `IntervalTemporalFeasibilityReport` (incluso nella union `MetconTemporalFeasibilityReport`), `MetconIntervalPrescriptionUnitMode`, `MetconIntervalOptions`, `IntervalProfileCoherenceDiagnostic`. Import di soli tipi da `./metconDomain` (zero dipendenze circolari). |
| `src/utils/metconGenerator.ts` | Aggiunto esclusivamente il campo opzionale `intervalOptions?: MetconIntervalOptions;` su `GeneratorOptions` (NON consumato in alcun ramo della pipeline). |
| `src/utils/metconUiOptions.ts` | Aggiunta guardia esaustiva minima di 3 righe in `mapTemporalFeasibilityToUi()` (`if (report.protocolType === 'interval') { return null; }`) per garantire soundness TypeScript sulla union discriminata senza modificare alcun comportamento UI. |
| `docs/audit/R5-P2-metcon-acceptance-matrix.md` | Riconciliate etichette di fase (`R5.2.1` / `R5.2.2` / `R5.3` / `R5.4`) preservando tutti i **66 scenari** esistenti e marcando `[VERIFIED R5.2.1]` solo gli scenari effettivamente coperti da composer/contratti puri. |

---

## 4. File Eliminati

Nessuno.

---

## 5. Formalizzazione Decisioni `DD-R5.2-01` .. `DD-R5.2-08`

Tutte le otto decisioni sono state registrate come **`[APPROVED]`** in `docs/adr/ADR-M434-R5-P2-metcon-interval-technical-specification.md` (Sezione 13.1) e implementate/rispettate fedelmente in `metconIntervalComposer.ts`:

- **DD-R5.2-01 (Recuperi solo espliciti):** default `restMode: 'none'`; nessuna invenzione di recuperi; rifiuto rigoroso di recuperi `> 0` in contrasto con `restMode`, `includeFinalRest: true` su `none`/`between_rounds` e `per_station + between_rounds`.
- **DD-R5.2-02 (`allowedFormats` esplicito):** rifiuto `not_eligible`; `specific_formats_only` richiede `'interval'` esplicitamente in `allowedFormats`; array `allowedFormats` presenti (incluso `[]`) devono contenere `'interval'`; nessuna conversione silenziosa di formati legacy; preservati snapshot `S1-R` / `formulaVersion: 1`.
- **DD-R5.2-03 (`intervalOptions`):** contratto isolato presente su `GeneratorOptions`, non consumato in pipeline in R5.2.1.
- **DD-R5.2-04 (Modalità unità):** `timed_if_available` (default), `prescription_only`, `timed_only`; nessuna conversione arbitraria di ripetizioni/metri/calorie in secondi.
- **DD-R5.2-05 (`desiredDurationSec` canonico):** rifiuto alias `targetDurationSec`; nessun `Math.round()` forzato né pool casuali; corrispondenza esatta (`<= 1e-6`) solo su sequenze `evaluable`; rifiuto esplicito se mista/non valutabile, irraggiungibile o se mancano sia `desiredDurationSec` sia round deterministici; `timeCapSec` mantenuto distinto da `desiredDurationSec`.
- **DD-R5.2-06 (Nullabilità / no sentinel `0`):** `null` in `durationSummary` e `IntervalTemporalFeasibilityReport.prescribedDurationSec`, omesso/`undefined` in `MetconTimingContract.prescribedDurationSec` tramite `evaluateProtocolDurationContract()`. `MetconConfig.durationSec` invariato per compatibilità Backup V2 (`backupService.ts:1354, 1659`).
- **DD-R5.2-07 (`power_sprint` diagnostica minima):** `satisfiesWorkRestCharacter: false` e `compatibility: 'partial_approximation'` quando `profile.id === 'power_sprint'` / `workRestCharacter === 'short_burst_high_rest'`, senza inventare recuperi né imporre rapporti W:R numerici.
- **DD-R5.2-08 (`IntervalTemporalFeasibilityReport`):** union discriminata con `protocolType: 'interval'`, senza duplicare i 6 campi di `MetconTimingContract`; `isCertifiedFeasible` è `true` solo quando `status === 'evaluable'` e assenza totale di violazioni hard.

---

## 6. Architettura del Modulo Puro `src/utils/metconIntervalComposer.ts`

- **Dipendenze:** esclusivamente tipi (`../types/metconDomain`, `../types/metconEngine`, `../types/workout`) e helper puri (`./intervalEngine`, `./metconDomainContracts`, `./metconDurationPolicy`, `./metconCandidateAdapter`, `./metconSeed`, `./metconSemanticSnapshot`).
- **Isolamento verificato:** zero import di React, UI, DOM, timer, storage, backup, rete, `metconGenerator.ts`, `generateAutoSeed()` o `Math.random()`.
- **Ordinamento stazioni:** nessun criterio generale cardio-first. Con `preserveInputOrder: true` mantiene l'ordine ricevuto (`'explicit_order'`); altrimenti massimizza l'alternanza di `primaryPattern` adiacenti (ricerca esatta fino a 6 stazioni, greedy deterministico oltre 6, con wrap-around solo per `full_sequence` e `rounds !== 1`), con tie-break rigorosamente lessicografico ASCII su `variantId`. ID deterministici `station_${order}_${variantId}`.
- **Determinismo e immutabilità:** i candidati sono ordinati canonicamente per `variantId` ASCII prima di qualsiasi estrazione `createMulberry32Prng(hashSeedToUint32(seed))`; l'output finale è congelato con `freezeDeep`.

---

## 7. Compatibilità Contratti & Backup V2 (`DD-R5.2-06`)

- `MetconConfig.durationSec` è rimasto `number` non-opzionale per preservare la validazione Backup V2 (`src/utils/backupService.ts:1354, 1659`: `isNonNegativeFinite`).
- `GeneratedMetcon.durationMin` e `timeCapSec` restano invariati in R5.2.1 (rinviati a R5.2.2 insieme ai consumatori UI/pipeline).
- `BACKUP_SCHEMA_VERSION` invariato (`2`).
- `MetconGenerationMetadata` validato esattamente sui 5 campi canonici (`engine`, `rulesVersion`, `seed`, `seedOrigin`, `catalogFingerprint`); campi extra come `engineId` vengono rifiutati.

---

## 8. Copertura Test (`src/tests/metconIntervalComposer.test.ts`)

26 test unitari distribuiti nelle 8 categorie obbligatorie:
- **A. Contratti R4 e DD-R5.2-01/02** (7 test): `full_sequence`, `per_station` con `station.rounds`, rifiuto `per_station + between_rounds`, `after_sequence`, `between_rounds`, regole canoniche `includeFinalRest`, rifiuti recuperi contraddittori e compatibilità `allowedFormats` / `specific_formats_only` / `not_eligible`.
- **B. Prescrizioni DD-R5.2-04** (2 test): `timed_if_available`, `prescription_only`, `timed_only` (ok/fail), assenza conversioni arbitrarie metri/calorie → secondi.
- **C. Durata canonica DD-R5.2-05/06** (5 test): risoluzione esatta `desiredDurationSec` senza `Math.round`, `timeCapSec` distinto, rifiuto irraggiungibile, rifiuto misto/non valutabile, rifiuto assenza sia rounds sia durata, rifiuto alias `targetDurationSec`.
- **D. Composizione e ordinamento** (4 test): `N=1,2,3,4`, alternanza `primaryPattern`, fallback canonico, verifica assenza bias cardio-first (tie-break ASCII `variantId`), `preserveInputOrder`.
- **E. Fattibilità temporale DD-R5.2-08** (2 test): `evaluable` / `partially_evaluable` / `not_evaluable`, `isCertifiedFeasible` rigorosamente `false` se non `evaluable`, assenza duplicazione campi `MetconTimingContract`, verifica violazione hard `durationSec > workSec`.
- **F. Profili DD-R5.2-07** (2 test): `power_sprint` senza recuperi espliciti (`satisfiesWorkRestCharacter: false`, `partial_approximation`, nessun rapporto W:R), assenza diagnostica forzata su `aerobic_endurance`.
- **G. Determinismo, seed e metadati** (3 test): `deepEqual` a parità di input/seed, indipendenza dall'ordine di input, seed diversi/invalidi, rifiuto `engineId` in `MetconGenerationMetadata`.
- **H. Compatibilità R4, UI guard e snapshot S1-R** (1 test): validazione strict `validateIntervalSequence`, `buildIntervalExecutionPlan`, preservazione snapshot `S1-R` / `formulaVersion: 1`, `mapTemporalFeasibilityToUi` ritorna `null` per `'interval'`.

---

## 9. Comandi Eseguiti e Risultati Esatti

| Comando | Exit Code | Risultato / Dettagli | Durata |
|---|---|---|---|
| `npx vitest run src/tests/metconIntervalComposer.test.ts` *(prima fix TS)* | `0` | 1 test file passed, **26/26 tests passed** | `839ms` (tests `36ms`) |
| `npx vitest run` *(suite completa, prima fix literal TS)* | `0` | **83/83 test files passed, 1.188/1.188 tests passed** (+26 rispetto a baseline 82 / 1.162) | `263.52s` |
| `npx tsc --noEmit` *(primo tentativo)* | `1` | Rilevati errori di narrowing TypeScript (`isPlainObject`, `UNIT_PRIORITY_BY_MODE`) e 3 literal nei test (`core_anti_extension`, `full_body_locomotion`, `quadricipiti`) — corretti puntualmente. | — |
| `npx tsc --noEmit` *(dopo fix)* | **`0`** | Zero errori TypeScript (nessun output). | — |
| `npx vitest run src/tests/metconIntervalComposer.test.ts` *(dopo fix)* | **`0`** | 1 test file passed, **26/26 tests passed** | `1.45s` (tests `79ms`) |
| `npm run build` | **`0`** | `vite v8.3.6`, 1951 modules transformed, `dist/index.html` + bundle generati; **PWA v2.0.0** `generateSW`, precache **20 entries (3017.01 KiB)**, `dist/sw.js` e `dist/workbox-afac4cd2.js`. | `2.20s` |

### Warning osservati (preesistenti, non introdotti in R5.2.1)
- Vite: utilizzo di `__dirname` in `vite.config.ts:89:27` (`configLoader: 'native'` warning futuro).
- Vite reporter: chunk `dist/assets/index-*.js` superiore a `500 kB` dopo minificazione (preesistente).

---

## 10. Matrice di Accettazione R5-P2 (66 scenari)

`docs/audit/R5-P2-metcon-acceptance-matrix.md` è stata riconciliata mantenendo invariati tutti gli ID e il totale (**7 + 9 + 6 + 6 + 5 + 5 + 4 + 10 + 14 = 66 scenari**):
- **R5.2.1 (`[VERIFIED R5.2.1]`):** `TC-CON-01..07`, `TC-DUR-06`, `TC-DUR-09`, `TC-CMP-01..03`, `TC-CMP-06`, `TC-DET-03`.
- **R5.2.1 verifica parziale lato composer / contratto (pipeline rinviata a R5.2.2):** `TC-DUR-01`, `TC-DUR-04`, `TC-DUR-05`, `TC-DUR-07`, `TC-DUR-08`, `TC-DET-01`, `TC-DET-02`, `TC-DET-04`, `TC-DET-05`.
- **R5.1 (`[VERIFIED R5.1]` preservati):** `TC-DUR-02`, `TC-DUR-03`.
- **R5.2.2 (non eseguiti / non dichiarati superati):** `TC-CMP-04..05`, `TC-FLB-01..05`, `TC-PST-01..05`.
- **R5.3 (non eseguiti):** `TC-PRF-01..06`, `TC-SCR-01..04`.
- **R5.4 / Audit finale (non eseguiti):** `TC-PST-06..10` e verifiche end-to-end/browser/PDF di `TC-REG-12..14`.

---

## 11. Invarianti Preservate

- `METCON_GENERATOR_RULES_VERSION` invariato (`2.3.0`).
- `BACKUP_SCHEMA_VERSION` invariato (`2`).
- Nessun sblocco delle 11 varianti `conditional` protette (`heavy_barbell_cycling`, `low_fatigue_context`).
- Nessuna modifica al runtime R4 (`intervalEngine.ts`), timer, sessione attiva, `RoutineEditor`, `MetconCustomizer`, `WorkoutHistoryView`, `pdfExport.ts`.
- Nessuna modifica ai profili (`metconProfiles.ts`), scorer/selettore Pareto (`totalScore: null`), `metconHardFilter.ts` o catalogo.
- Nessuna modifica alla pipeline di generazione `metconGenerator.ts` (solo campo opzionale `intervalOptions` su `GeneratorOptions`, mai letto).
- Nessuna nuova dipendenza installata.

---

## 12. Regressioni

Zero regressioni rilevate sull'intera suite Vitest (**83/83 file, 1.188/1.188 test superati** prima del fix di soli literal di tipo TypeScript, e **26/26** test mirati + `tsc` exit `0` + `npm run build` exit `0` dopo il fix).

---

## 13. Problemi Residui e Dipendenze per R5.2.2

- Il catalogo attuale non dichiara ancora `'interval'` in `allowedFormats`: l'integrazione del filtro e l'eventuale estensione controllata del catalogo spettano a **R5.2.2**.
- `GeneratedMetcon`, `toMetconConfig()`, `toMetconResultLog()`, `validationCache` e il ramo di assemblaggio nella pipeline `metconGenerator.ts` non gestiscono ancora `'interval'` (rinviati a **R5.2.2**).
- `GeneratedMetcon.durationMin` e `timeCapSec` restano `number` finché tutti i consumatori UI/pipeline non saranno adeguati in **R5.2.2**.
- La validazione avanzata della coerenza profilo/INTERVAL e la selezione automatica del formato spettano a **R5.3**.

---

## 14. Limitazioni della Verifica

- `.git` assente (`NO_GIT`): impossibile verificare `git diff` / `git status`.
- `NO_ESLINT_CONFIG`: nessun lint ESLint eseguito; non confondere `npx tsc --noEmit` con ESLint.
- La suite completa `npx vitest run` (83/83, 1.188/1.188) è stata eseguita immediatamente prima del fix esclusivamente di tipo/literal (`UNIT_PRIORITY_BY_MODE`, `rawOptions` narrowing, 3 literal nei test di `metconIntervalComposer.test.ts`); dopo il fix sono stati rieseguiti `npx tsc --noEmit` (`0`), `metconIntervalComposer.test.ts` (`26/26`, `0`) e `npm run build` (`0`).
- Nessuna verifica manuale in browser né verifica di installazione PWA su dispositivo fisico (non applicabile a un modulo puro non ancora cablato in UI/pipeline).

---

## 15. Verifica Fuori Perimetro (Elenco Esplicito)

Modifiche eseguite fuori dal perimetro autorizzato **R5.2.1**:
- **Nessuna (`[]`).**
  - Nessuna integrazione in `metconGenerator.ts` pipeline.
  - Nessuna modifica a `intervalEngine.ts`, `metconProfiles.ts`, `metconHardFilter.ts`, `backupService.ts`, `metconCatalog.ts` o componenti UI.
  - Nessuna modifica a dipendenze, `package.json`, versioni schema o configurazioni.
  - Nessuna attività anticipata di `R5.2.2` o `R5.3`.

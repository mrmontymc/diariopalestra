# UX-2D — METCON Workspace: Integrazione della modalità Crea / Modifica

**Data:** 2026-12-30  
**Workspace:** `/app/applet`  
**Fase:** `UX-2D` (`CONTROLLED IMPLEMENTATION — SCOPE STRICT`)  
**Prerequisito:** `UX-2C` ACCEPTED

---

## 1. Riepilogo esecutivo

La modalità **`Crea / Modifica`** è stata integrata in `MetconWorkspaceModal` sostituendo il placeholder introdotto in UX-2B/UX-2C con un editor manuale modulare, accessibile e mobile-first che utilizza **esclusivamente lo stato condiviso UX-2A** (`metconWorkspaceState.ts`) e **gli adapter esistenti** (`metconWorkspaceAdapter.ts`).

Non sono stati modificati: motore METCON, policy temporali, persistenza/Backup V2, `localStorage`, cataloghi, `WorkoutContext`, `MetconSection`, né le modali o i punti di ingresso legacy (`UX-2E` resta fuori scope).

---

## 2. File creati e modificati

### File creati
1. `src/components/metconWorkspace/metconEditorUtils.ts` — Helper puri (privi di React/DOM/storage) per:
   - opzioni protocollo editabili (`amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `free`, con `interval` escluso dalla creazione manuale);
   - creazione bozza realmente vuota (`buildEmptyProtocolDraft`, `movements: []`, zero movimenti predefiniti);
   - transizioni tra protocolli (`computeDraftForProtocolChange`) senza clamp a 35 min e senza limite a 6 movimenti;
   - creazione movimento da variante attiva (`createMovementFromVariant`) con `variantId` e `semanticSnapshot` risolto;
   - riconciliazione per cambio unità esplicito (`reconcileMovementForUnitChange`) senza conversioni implicite tra unità;
   - aggiornamento movimenti (`computeUpdatedMovement`) con integrità B3 di `durationSec`, sincronizzazione `weightKg` (`syncMovementWeightInRepsText`), preservazione/invalidazione snapshot su rinomina;
   - validazione temporale (`validateEditorDraftTiming`) e avvisi di coerenza (`getMovementCoherenceWarning`).
2. `src/components/metconWorkspace/MetconEditorMovementRow.tsx` — Riga/card movimento accessibile (`min-h-[44px]`, `tabular-nums`, palette dark IronTrack) con:
   - nome modificabile, badge **`Archiviato`** / **`Fuori catalogo`**;
   - controlli espliciti di riordino (`Sposta su` / `Sposta giù`) e rimozione (`Rimuovi`);
   - selettore unità esplicito (`Ripetizioni`, `Metri (m)`, `Calorie (kcal)`, `Secondi (s)`);
   - input numerici separati via `EditableNumberInput` + `METRIC_LIMITS`;
   - campo `Carico (kg)`, `Testo target` e `Nota tecnica opzionale`;
   - banner di avviso inline in caso di incoerenza `durationSec`.
3. `src/components/metconWorkspace/MetconEditorPanel.tsx` — Pannello editor principale:
   - stato iniziale **`new_empty`** (`draftMetcon === null`) realmente vuoto con scelta esplicita del formato prima di creare la struttura;
   - stato **`existing`** con `movements: []` preservato letteralmente;
   - separazione rigorosa tra modifiche metadata (`onUpdateMetadata` -> `UPDATE_DRAFT_METADATA`, **non** invalida D1) e modifiche strutturali (`onUpdateStructure` -> `UPDATE_DRAFT_STRUCTURE`, invalida D1 e attiva `hasStructuralManualEdits`);
   - visualizzazione del `MetconGenerationDiagnosticsBanner` quando presente (`testIdPrefix="workspace-editor"`), così la preservazione su metadata e la rimozione su modifica strutturale sono esplicitamente verificabili;
   - parametri specifici per `amrap`, `for_time` (toggle opzionale limite di tempo + giri target), `rounds_cap` (finestra + giri riferimento opzionali), `emom` (frazione 30/45/60/90/120 s, modalità `A rotazione` / `Tutti i movimenti`, riepilogo/errore via `tryComputeEmomTiming`), `tabata` (round + ciclo fisso `20 s / 10 s`, riepilogo/errore via `resolveTabataTimingForRuntime`), `free`;
   - protezione **sola lettura** per `interval` (metadata editabili, stazioni e sequenza bloccate, nessuna promozione `prescribedDurationSec -> timeCapSec`);
   - integrazione con **`ExercisePickerModal`** (`mode="pick"`, `showQuickPicks={false}`, esclude archiviate) e **`ExerciseFormModal`** (`mode="create"`, crea variante custom via `addVariant` passando `[...variants, created]` allo snapshot) in stack modale LIFO (`ModalShell`).
4. `src/tests/metconWorkspaceEditor.test.tsx` — 17 blocchi test che coprono tutti i 28 casi richiesti da UX-2D §15.
5. `docs/audit/UX-2D-metcon-editor-integration-report.md` — Questo report.

### File modificati
1. `src/components/MetconWorkspaceModal.tsx`:
   - sostituito il placeholder `workspace-edit-placeholder` con `<MetconEditorPanel />`;
   - letti `variantWeights`, `userProfile`, `prsResetAt` e `addVariant` da `useWorkout()`;
   - integrato `validateEditorDraftTiming(state.draftMetcon)` per disabilitare in modo controllato i pulsanti di applicazione/salvataggio in presenza di timing non valido (es. EMOM con 0 movimenti o Tabata invalido);
   - rimossi import/helper resi inutilizzati (`PenLine`, `returnToGenerate`).
2. `src/tests/metconWorkspaceModal.test.tsx` — Aggiornato il test 9 per verificare il pannello reale `workspace-editor-panel` e il ritorno via tab `Genera` al posto del vecchio placeholder.
3. `src/tests/metconCatalogIntegration.test.tsx` — Aggiornati i test 9 e 12 per verificare `workspace-editor-panel` e il titolo caricato al posto del vecchio placeholder.

### File eliminati
Nessuno.

---

## 3. Contratti e invarianti preservati

- **Stato unico UX-2A:** nessun duplicato locale del `draftMetcon` dentro `MetconEditorPanel`; tutti i cambi tab tra `Genera`, `Catalogo WOD` e `Crea / Modifica` operano sullo stesso draft.
- **Nessun default hardcoded:** `DEFAULT_CUSTOMIZER_MOVEMENTS` non è stato reintrodotto.
- **Preservazione `new_empty` / `existing`:** `new_empty` parte con `draftMetcon: null`; `existing` con `movements: []` resta vuoto verbatim.
- **Nessun cap del generatore nell'editor manuale:** verificato con `Daniel` (7 movimenti) e `Murph` (45 min / 2700 s).
- **Integrità unità & B3 `durationSec`:** campi `repsNum`, `distanceMeters`, `caloriesKcal`, `durationSec` rigorosamente separati, nessuna conversione implicita, nessun `durationSec` per distanze o calorie, riconciliazione/rimozione coerente su edit di `repsOrDist`.
- **D1 Lifecycle:** modifiche a `title`/`instructions` invocano `UPDATE_DRAFT_METADATA` preservando diagnostica e snapshot; modifiche a formato/parametri/movimenti invocano `UPDATE_DRAFT_STRUCTURE` invalidando diagnostica/snapshot/metadata e marcando `hasStructuralManualEdits: true`.
- **MCP-3-F `INTERVAL`:** sequenza e stazioni in sola lettura, nessun controllo add/edit/reorder/remove, nessuna promozione `prescribedDurationSec -> timeCapSec`, `INTERVAL` non determinabile non persistibile in `planned`.
- **Protezione sovrascrittura:** bozza con `hasStructuralManualEdits === true` e sessione `executed` con evidenze di esecuzione richiedono conferma esplicita prima di rigenerazione o sostituzione dal catalogo.
- **Modal stack LIFO:** verificato 3 livelli (`MetconWorkspaceModal -> ExercisePickerModal -> ExerciseFormModal`), `Escape` chiude solo la modale superiore.
- **Snapshot immediato su custom variant:** `createMovementFromVariant(created, [...variants, created])` garantisce snapshot risolto anche nello stesso tick di `addVariant`.

---

## 4. Verifica di non modifica dei file protetti

Nessuna modifica è stata apportata a:
- `src/utils/metconGenerator.ts`, `metconDurationPolicy.ts`, `metconContextAnalyzer.ts`, `metconConstraintBuilder.ts`, `metconHardFilter.ts`, `metconCandidateAdapter.ts`, `metconSemanticSnapshot.ts`, `metconTiming.ts`, `intervalEngine.ts`, `metconWorkspaceState.ts`, `metconWorkspaceAdapter.ts`, `metconContextLifecycle.ts`
- `src/components/MetconSection.tsx`, `src/context/WorkoutContext.tsx`, `src/utils/backupService.ts`
- `src/types/*`, `src/data/defaultVariants.ts`, `src/data/navySealWorkouts.ts`, `src/data/crossfitBenchmarkWods.ts`
- `App.tsx`, `RoutineEditorModal.tsx`, `ActiveWorkoutView.tsx`, `MetconHubModal.tsx`, `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `NavySealWodsModal.tsx`
- Nessuna nuova dipendenza npm, nessuna nuova chiave `localStorage`, nessuna modifica a Backup V2.

---

## 5. Quality gates eseguiti

| Controllo | Comando / Tool | Exit code | Esito |
|---|---|---|---|
| TypeScript | `lint_applet` (`tsc --noEmit`) | `0` | Superato (0 errori) |
| ESLint reale | — | N/D | **`NO_ESLINT_CONFIG`** (`npm run lint` esegue `tsc --noEmit`) |
| Suite completa Vitest | `npx vitest run` | `0` | **91/91 file, 1403/1403 test superati** (334,63 s; +1 file / +17 test rispetto a UX-2C) |
| Build di produzione | `compile_applet` (Vite build) | `0` | `Build succeeded - the applet is compiled` |

### Errori incontrati e risolti durante la verifica
1. Percorsi relativi errati in `metconEditorUtils.ts` (`../intervalEngine` → `../../utils/intervalEngine`, ecc.) — corretti immediatamente.
2. Narrowing TypeScript su `station.restAfterSec` opzionale in `MetconEditorPanel.tsx` — aggiunto `typeof station.restAfterSec === 'number' && station.restAfterSec > 0`.
3. Fixture/selettori in `metconWorkspaceEditor.test.tsx`:
   - `archiveVariant` rifiuta le varianti built-in per contratto (`isBuiltInVariantId`) → i test 6 e 7 creano ora una variante custom e poi la archiviano;
   - allineati `testId` di diagnostica (`workspace-editor-generation-diagnostics`), etichette reali (`Rigenera proposta`, `Applica alla sessione`), nome case-insensitive (`Air squat (a corpo libero)`), disambiguazione doppio pulsante `Crea nuovo esercizio` in `ExercisePickerModal` e controllo assenza variante archiviata distinta dal CTA di creazione.

---

## 6. Mappatura dei 28 casi di test (`src/tests/metconWorkspaceEditor.test.tsx`)

| Casi | Descrizione sintetica | Esito |
|---|---|---|
| 1 | `new_empty` realmente vuoto (`draftMetcon: null`, zero default) | PASS |
| 2 | `existing` con `movements: []` preservato verbatim | PASS |
| 3 | Scelta esplicita del protocollo prima della struttura (`interval` escluso) | PASS |
| 4 & 5 | Apertura `ExercisePickerModal`, ricerca e aggiunta esercizio attivo | PASS |
| 6 | Esclusione varianti archiviate dalle nuove selezioni | PASS |
| 7 | Movimento già presente archiviato successivamente leggibile con badge `Archiviato` | PASS |
| 8 & 28 | Creazione esercizio custom via `ExerciseFormModal` e stack LIFO (`Escape` chiude solo top) | PASS |
| 9 | Preservazione `variantId`/`semanticSnapshot` e transizione `unresolved` su rinomina | PASS |
| 10–14 | Unità separate (`ripetizioni`, `metri`, `calorie`, `secondi`), validazione e riconciliazione B3 | PASS |
| 15 | Riordino esplicito (`Sposta su`) e rimozione movimenti | PASS |
| 16 | Parametri specifici `amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `free` | PASS |
| 17 & 18 | Preservazione WOD > 6 movimenti (`Daniel`, 7) e time cap > 35 min (`Murph`, 2700 s) | PASS |
| 19 & 20 | D1: edit metadata preserva diagnostica; edit strutturale la invalida | PASS |
| 21 & 22 | `INTERVAL` sola lettura, nessuna promozione `prescribedDurationSec -> timeCapSec`, blocco `planned` non determinabile | PASS |
| 23 & 24 | Protezione bozza modificata prima di rigenerazione e selezione catalogo | PASS |
| 25 | Round-trip completo tra `Genera`, `Catalogo WOD` e `Crea / Modifica` | PASS |
| 26 & 27 | Applicazione nei 3 contesti (`standalone`, `planned`, `executed`, mai `Avvia sessione` in `executed`) e protezione evidenze | PASS |

---

## 7. Nota sui contratti esistenti e differenze verificate

- **Discrepanza `instructions` in `toNavySealMetconResultLog` (`src/data/navySealWorkouts.ts:449`):** la conversione da catalogo WOD valorizza `instructions: '${wod.honoree} — ${wod.rxNote}'`, mentre il pannello `MetconCatalogPanel` visualizza separatamente `wod.rxNote`, `wod.scaledNote` e `wod.instructions`. Come da perimetro UX-2D, `navySealWorkouts.ts` **non** è stato modificato; l'incongruenza resta documentata per eventuale valutazione dedicata in una fase successiva.
- **Comportamento `MetconEditorPanel` con `key`:** la lista movimenti usa `key={${mov.variantId ?? 'custom'}-${idx}}` poiché `MetconMovementItem` non ha un ID persistente univoco. `EditableNumberInput` risincronizza il valore esterno quando non è a fuoco.

---

## 8. Limitazioni ambientali

- **`NO_GIT`:** directory `.git` non presente in `/app/applet`; nessun `git diff` ispezionato né operazioni Git eseguite.
- **`NO_ESLINT_CONFIG`:** nessuna configurazione ESLint presente; `npm run lint` esegue soltanto `tsc --noEmit`.
- **Nessuna verifica browser interattiva:** ambiente container privo di browser headless per smoke test visuale/touch manuale su dispositivo reale.

---

## 9. Arresto e passo successivo

Implementazione e verifiche **UX-2D** concluse. Nessun file di `UX-2E` o `UX-2F` è stato toccato.  
**STOP obbligatorio** in attesa della revisione e approvazione dell'utente prima di avviare `UX-2E`.

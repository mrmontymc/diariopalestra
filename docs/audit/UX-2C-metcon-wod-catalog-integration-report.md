# UX-2C — METCON Workspace: Integrazione del Catalogo WOD

**Data:** 30 dicembre 2026  
**Fase:** `UX-2C`  
**Modalità:** `CONTROLLED IMPLEMENTATION — SCOPE STRICT`  
**Workspace:** `/app/applet`  
**Stato Git:** `NO_GIT` (directory `.git` assente nel container; diff Git non ispezionabile)

---

## 1. Analisi preliminare

Prima delle modifiche sono stati ispezionati:
- `src/data/navySealWorkouts.ts` (`NAVY_SEAL_WORKOUTS`: 18 WOD, `ALL_CROSSFIT_WODS`: 64 WOD, `isBodyweightWod`, `toNavySealMetconResultLog`, `toNavySealMetconConfig`);
- `src/data/crossfitBenchmarkWods.ts` (`CROSSFIT_BENCHMARK_WODS`: 46 WOD);
- `src/components/NavySealWodsModal.tsx` e `src/components/MetconHubModal.tsx`;
- `src/components/MetconWorkspaceModal.tsx` e `src/components/metconWorkspace/*`;
- `src/utils/metconWorkspaceState.ts` e `src/utils/metconWorkspaceAdapter.ts`;
- `src/utils/metconCandidateAdapter.ts` (`computeMetconReferenceCatalogFingerprint`);
- `src/utils/metconGenerator.ts` (`preferredType === 'random'` e gestione `'interval'`).

Confermato che non esistono differenze semantiche bloccanti né modifiche necessarie ai contratti di dominio o ai dati predefiniti: `toNavySealMetconResultLog` produce un `MetconResultLog` compatibile con `SELECT_WOD_CATALOG_METCON` e con gli adapter `UX-2A`, preservando `semanticSnapshot` (Snapshot-First), struttura originale, `timeCapSec`, `targetRounds`, `emomIntervalSec` ed `emomMode`.

---

## 2. Verifica delle riserve UX-2B (§3.1, §3.2, §3.3)

### 2.1 Ciclo di vita dello stato (`MetconWorkspaceModal`)
- **Difetto confermato:** in UX-2B, `useReducer` inizializzava lo stato solo al mount. Se `MetconWorkspaceModal` restava montato cambiando `contextMode`, `routine`, `session`, `existingMetcon`, `initialTab` o chiudendo e riaprendo il modale con nuovi dati, lo stato precedente poteva persistere.
- **Correzione applicata:** introdotto wrapper esterno `MetconWorkspaceModal` con chiave `key={`${openCycleRef.current}::${workspaceScopeKey}`}` calcolata esclusivamente da ciclo di apertura (`false -> true`) e identità del contesto esterno (`contextMode`, `routine.id`, `session.id`, `existingMetconId`, `buildExistingMetconIdentityKey(existingMetcon)`, `initialTab`). La normale navigazione tra tab, le modifiche ai filtri/opzioni, il salvataggio inventario e il cambio della Regola Pallavolo **non** provocano reset.

### 2.2 Rilevamento del contesto (`buildDeterministicContextKey`)
- **Difetto confermato:** in UX-2B la firma delle varianti usava solo `variants.length` e il conteggio di elementi non archiviati, non rilevando modifiche sostanziali ai metadati di una variante a parità di conteggi.
- **Correzione applicata:** riusato il fingerprint canonico già esistente `computeMetconReferenceCatalogFingerprint(variants)` (`src/utils/metconCandidateAdapter.ts:491`, FNV-1a 32-bit sui metadati semantici rilevanti, indipendente da campi descrittivi/UI). Nessuna modifica al motore né al contratto di `catalogFingerprint`.

### 2.3 Formato `INTERVAL` casuale (`preferredType: 'random'`)
- **Comportamento verificato su disco (`src/utils/metconGenerator.ts:4400-4412`):** per ADR/D5, `selectCandidateFormatOrder` non seleziona **mai** `'interval'` automaticamente quando `preferredType === 'random'`. `'interval'` viene tentato solo se richiesto esplicitamente.
- **Protezione difensiva UI:** la modalità `Genera` continua a esporre solo `['random', 'amrap', 'for_time', 'emom']`. Se il motore dovesse comunque restituire `isIntervalGeneratedMetcon(generated)`, la UI non mostra più `'invalid_options'` (`"Parametri non validi"`), bensì un avviso esplicito e non ingannevole (`generationErrorMessage`).

---

## 3. Fonti dati utilizzate

Unica fonte reale, senza duplicazioni né nuovi cataloghi:
- `ALL_CROSSFIT_WODS` (`src/data/navySealWorkouts.ts`), composto da:
  - `NAVY_SEAL_WORKOUTS` (**18 WOD**);
  - `CROSSFIT_BENCHMARK_WODS` (**46 WOD**).
- Totale: **64 WOD** invariati.
- Helper riusati direttamente: `isBodyweightWod`, `toNavySealMetconResultLog`.

---

## 4. Componenti creati e modificati

### Creati
- `src/components/metconWorkspace/MetconCatalogPanel.tsx`
- `src/tests/metconCatalogIntegration.test.tsx`
- `docs/audit/UX-2C-metcon-wod-catalog-integration-report.md`

### Modificati
- `src/components/MetconWorkspaceModal.tsx` (integrazione `MetconCatalogPanel`, wrapper lifecycle §3.1, fingerprint canonico §3.2, guardia difensiva `INTERVAL` §3.3, conferma esplicita sovrascrittura su evidenze di esecuzione e bozze modificate)
- `src/components/metconWorkspace/MetconGeneratePanel.tsx` (prop opzionali `generationErrorMessage` e `draftOrigin` per etichetta `"Dal catalogo WOD"`)
- `src/tests/metconWorkspaceModal.test.tsx` (aggiornato solo il test #9 perché `Catalogo WOD` ora espone `workspace-catalog-list` anziché il placeholder UX-2B; `Crea / Modifica` resta placeholder)

### Eliminati
- Nessuno.

---

## 5. Architettura del catalogo

`MetconCatalogPanel` è isolato da shell, pannello `Genera`, footer, adapter e fonti dati. Mantiene esclusivamente stato UI locale:
- `collectionFilter` (`'all' | 'navy_seal' | 'the_girls' | 'cf_hero' | 'benchmark_chipper' | 'buds_test' | 'corpo_libero'`);
- `formatFilter` (`'all' | 'for_time' | 'amrap' | 'rounds_cap' | 'emom'`);
- `searchQuery`;
- `selectedWodId`.

La bozza condivisa risiede unicamente nel reducer `UX-2A` gestito da `MetconWorkspaceModal`.

---

## 6. Ricerca e filtri

- **Raccolte reali** derivate da `ALL_CROSSFIT_WODS`, escludendo automaticamente eventuali voci con conteggio `0`: `Tutti (64)`, `Navy SEAL (18)`, `The Girls`, `Hero CrossFit`, `Benchmark & Chipper`, `Test BUD/S`, `Corpo libero`.
- **Filtro formato** derivato solo dai formati effettivamente presenti: `Tutti`, `For Time`, `AMRAP`, `Rounds Cap`, `EMOM`.
- **Ricerca testuale** su `name`, `honoree`, `summary` e `movements[].name`.
- **Stato vuoto** chiaro con pulsante `Azzera filtri` e pulsante rapido `Azzera` quando almeno un filtro è attivo.
- Nessuna duplicazione e nessun filtro privo di risultati reali.

---

## 7. Dettaglio WOD

La selezione di una card apre il dettaglio in sola lettura **senza caricare automaticamente** il WOD nella bozza condivisa. Mostra esclusivamente dati reali:
- nome originale, provenienza (`Navy SEAL` / `CrossFit`), categoria, `honoree`, formato e difficoltà (`RX` / `Elite` / `Intermedio`);
- distinzione semantica temporale: `Time cap` per `for_time`, `Durata totale` per `emom`, `Finestra` per `amrap`/`rounds_cap`; quando `durationMin` differisce da `timeCapSec / 60` (es. `Fran`: cap 10 min vs riferimento 8 min; `Barbara`: cap 40 min vs riferimento 35 min), il valore `durationMin` viene indicato esplicitamente come **`Riferimento`**;
- `targetRounds`, `emomIntervalSec`, `emomMode` (tradotto in `Tutti i movimenti` / `A rotazione`);
- struttura originale completa (nessun limite di 6 movimenti, nessun limite di 35 minuti);
- note `RX originale`, `Versione scalata` e `Istruzioni`.

Pulsante `Torna al catalogo` per tornare alla lista preservando ricerca e filtri.

---

## 8. Selezione e caricamento

Al click esplicito su **`Usa questo WOD`**:
1. conversione tramite `toNavySealMetconResultLog(wod, variants)` (con `semanticSnapshot` Snapshot-First);
2. verifica protezioni: conferma inline (`workspace-overwrite-confirm`) se `contextMode === 'executed' && state.initialHadExecutionEvidence` oppure se `state.hasStructuralManualEdits === true`;
3. dispatch di `SELECT_WOD_CATALOG_METCON` (`draftOrigin: 'wod_catalog'`, diagnostica/snapshot di generazione azzerati secondo UX-2A, nessuna invocazione del generatore).

---

## 9. Gestione della bozza

- Nel catalogo appare il banner di conferma in sola lettura (`workspace-catalog-loaded-banner`) e l’indicatore `Caricato` nel dettaglio.
- Nella tab `Genera` il riepilogo della bozza mostra l’etichetta `Dal catalogo WOD`.
- Nessun controllo di modifica parziale o finto editor; la tab **`Crea / Modifica`** mantiene il placeholder onesto previsto fino a UX-2D.

---

## 10. Azioni contestuali

Il footer UX-2B resta invariato e usa esclusivamente gli adapter UX-2A:
- `standalone`: `Avvia sessione` (`applyStandaloneMetcon`) + selettore scheda e `Salva in scheda` (`applyPlannedMetconToRoutine`);
- `planned`: `Applica alla scheda` (`applyPlannedMetconToRoutine`, con blocco salvataggio `INTERVAL` non determinabile);
- `executed`: `Applica alla sessione` (`applyExecutedSessionMetcon`, mai `Avvia sessione`, con `sourceAction: 'replace'` anche per `draftOrigin === 'wod_catalog'` così da proteggere sempre le evidenze di esecuzione).

---

## 11. Protezioni architetturali

Confermato **nessun intervento** su:
- `src/utils/metconGenerator.ts`, `src/utils/metconDurationPolicy.ts`, `src/utils/intervalEngine.ts`;
- `src/components/MetconSection.tsx`, `src/context/WorkoutContext.tsx`, `src/utils/backupService.ts`;
- `src/types/*`, `src/data/defaultVariants.ts`, `src/data/navySealWorkouts.ts`, `src/data/crossfitBenchmarkWods.ts`;
- entry point legacy (`App.tsx`, `RoutineEditorModal.tsx`, `ActiveWorkoutView.tsx`, `MetconHubModal.tsx`, `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `NavySealWodsModal.tsx`);
- Backup V2, Snapshot-First, D1, D3, MCP-3, MCP-3-F, limiti del generatore (6 movimenti / 35 min);
- nessuna nuova dipendenza npm e nessuna preferenza in `localStorage`.

---

## 12. Test eseguiti

### Nuova suite `src/tests/metconCatalogIntegration.test.tsx` (18 casi)
1. Visualizzazione raccolte reali senza duplicazioni — **PASS**
2. Ricerca testuale per nome e movimento — **PASS**
3. Filtri combinati raccolta + formato — **PASS**
4. Stato vuoto e `Azzera filtri` — **PASS**
5. Dettaglio WOD completo con distinzione `Time cap` vs `Riferimento` — **PASS**
6. Assenza caricamento automatico (apertura catalogo e apertura dettaglio) — **PASS**
7. Selezione esplicita `Usa questo WOD` — **PASS**
8. Conversione via `toNavySealMetconResultLog` con `semanticSnapshot` — **PASS**
9. Provenienza `wod_catalog` in sola lettura e placeholder `Crea / Modifica` — **PASS**
10. Preservazione struttura originale (`Daniel` 7 movimenti, `Murph` 45 min / 2700s) — **PASS**
11. Navigazione `catalogo -> dettaglio -> catalogo` con conservazione ricerca — **PASS**
12. Conservazione bozza durante cambio tab (`Catalogo -> Genera -> Crea / Modifica -> Catalogo`) — **PASS**
13. Protezione bozza con evidenze / flag `hasStructuralManualEdits` nel reducer UX-2A — **PASS**
14. Conferma esplicita in `executed` su `Usa questo WOD` e `Applica alla sessione` — **PASS**
15. Azioni footer contestuali nei tre contesti — **PASS**
16. Protezione `INTERVAL` in `planned` e sblocco salvataggio con WOD catalogo — **PASS**
17. Regressione ciclo di vita al cambio `routine` (§3.1) — **PASS**
18. Invalidazione D3 su modifica sostanziale metadati variante con stesso conteggio (§3.2) — **PASS**

### Comandi eseguiti
- `npx vitest run src/tests/metconCatalogIntegration.test.tsx src/tests/metconWorkspaceModal.test.tsx src/tests/metconWorkspaceFoundations.test.ts` (finale): exit 0 — **3/3 file, 42/42 test passati** (durata 21,70s).
- `npx vitest run` (suite completa finale): exit 0 — **90/90 file, 1.386/1.386 test passati** (durata 313,77s).

---

## 13. Risultati TypeScript e build

- `lint_applet` (`tsc --noEmit`): **exit 0 — Linting completed successfully** (nota: `NO_ESLINT_CONFIG`, nessun ESLint configurato nel repository).
- `compile_applet` (Vite build di produzione): **Build succeeded - the applet is compiled**.

Correzioni minori emerse al primo giro di verifica:
- `MetconCatalogPanel.tsx`: tipizzazione esplicita `CollectionFilterItem` prima di `.filter`.
- `metconCatalogIntegration.test.tsx`: allineamento `updateVariant(variant)` con `EquipmentType` (`'bilanciere'` -> `'manubri'`) e verifica `workspace-catalog-loaded-banner` dopo il rientro dalla tab `Genera`.

---

## 14. Verifica manuale

- **Browser reale non disponibile nel toolset:** tutte le verifiche UI di UX-2C sono state eseguite esclusivamente in ambiente **jsdom** tramite Vitest + React Testing Library. Nessuna ispezione visiva reale su browser o dispositivo mobile è stata eseguita.

---

## 15. Limitazioni

- `NO_GIT`: diff Git non verificabile dal container.
- `NO_ESLINT_CONFIG`: `npm run lint` esegue soltanto `tsc --noEmit`.
- Nel tab `Catalogo WOD`, uscendo e rientrando dal tab dopo aver aperto il dettaglio di un WOD, la vista torna alla lista mantenendo intatta la bozza caricata e mostrando il banner di stato (poiché `selectedWodId` è stato locale di `MetconCatalogPanel`).
- Il testo `instructions` generato dal motore `metconGenerator.ts` (non modificabile in UX-2C) può ancora contenere `"Alternating Station"`.

---

## 16. Attività rinviate a UX-2D / UX-2E / UX-2F

- **`UX-2D`**: integrazione creazione/modifica manuale nel tab `Crea / Modifica` con protezione D1 e `INTERVAL`.
- **`UX-2E`**: collegamento del nuovo `MetconWorkspaceModal` negli entry point reali (`App.tsx`, `RoutineEditorModal.tsx`, `ActiveWorkoutView.tsx`) e aggiornamento coordinato dei test consolidati.
- **`UX-2F`**: consolidamento nomenclatura finale e preferenze persistenti in `localStorage`.

**STOP obbligatorio:** la fase `UX-2C` è conclusa. In attesa di revisione e approvazione esplicita dell’utente prima di iniziare `UX-2D`.

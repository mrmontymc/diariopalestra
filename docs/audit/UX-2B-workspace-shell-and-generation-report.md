# UX-2B — METCON Workspace: Shell UI & Integrazione della Modalità Genera

**Data:** 30 dicembre 2026  
**Fase:** `UX-2B`  
**Modalità:** `CONTROLLED IMPLEMENTATION — SCOPE STRICT`  
**Workspace:** `/app/applet`  
**Stato Git:** `NO_GIT` (directory `.git` assente nel container; diff Git non ispezionabile)

---

## 1. Riepilogo esecutivo

È stata realizzata la prima shell UI modulare del nuovo **METCON Workspace** (`MetconWorkspaceModal` + 4 componenti di supporto in `src/components/metconWorkspace/`), integrando esclusivamente la modalità **`Genera`** sopra le fondazioni pure `UX-2A` (`metconWorkspaceState.ts`, `metconWorkspaceAdapter.ts`, `metconContextLifecycle.ts`).

Tutti gli entry point legacy (`App.tsx`, `RoutineEditorModal.tsx`, `ActiveWorkoutView.tsx`, `MetconHubModal.tsx`, `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `NavySealWodsModal.tsx`) e tutti i moduli di dominio/motore/persistenza (`metconGenerator.ts`, `metconDurationPolicy.ts`, `intervalEngine.ts`, `MetconSection.tsx`, `WorkoutContext.tsx`, `backupService.ts`, cataloghi e `src/types/*`) sono rimasti **invariati**.

Esito verifiche:
- TypeScript (`tsc --noEmit` via `lint_applet`): **EXIT 0**
- Test mirati UX-2B (`src/tests/metconWorkspaceModal.test.tsx`): **14/14 superati**
- Test fondazioni UX-2A (`src/tests/metconWorkspaceFoundations.test.ts`): **10/10 superati**
- Suite completa Vitest (`npx vitest run`): **89/89 file, 1.368/1.368 test superati** (eseguita prima del solo fix tipografico di `repeatMode`/`restMode` nella fixture di test; file modificato poi rieseguito 14/14 verde)
- Build di produzione (`compile_applet`): **Build succeeded - the applet is compiled**

---

## 2. Controllo preliminare UX-2A e discrepanze verificate su disco

1. **Confronto tra report UX-2A allegato e copia GitHub:** sul disco è presente un solo file (`docs/audit/UX-2A-foundations-implementation-report.md`, 15.753 byte). Poiché `.git` non è disponibile (`NO_GIT`), non è stato possibile eseguire un diff diretto rispetto a una copia esterna su GitHub.
2. **Conteggio test fondazioni UX-2A:** `src/tests/metconWorkspaceFoundations.test.ts` contiene **10 test** (tutti superati); la suite completa alla chiusura di UX-2A era `88/88` file / `1.354/1.354` test.
3. **Utilizzo effettivo di `resolveIntervalTimeCapSecForEdit`:**
   - definito ed esportato in `src/utils/metconContextLifecycle.ts:803`;
   - importato e riesportato in `src/components/MetconCustomizerModal.tsx:125,131`;
   - invocato a runtime in `src/components/MetconCustomizerModal.tsx:684` (`handleApply` per `type === 'interval'`);
   - coperto da test in `src/tests/metconWorkspaceFoundations.test.ts:730,745-747`.
4. **Comportamento di `buildGeneratedDraftId()` senza `fallbackId`:** in `src/utils/metconWorkspaceAdapter.ts:119-128`, in assenza di `fallbackId` genera `metcon-${draft.type}-${seed}` o `metcon-${draft.type}-${Date.now()}`. La convenzione esistente del repository per `MetconConfig.id` è ``metcon_${uid}`` (`RoutineEditorModal.tsx:327`, `WorkoutContext.tsx:1194,2271`). In `MetconWorkspaceModal` viene passato `fallbackId` coerente: `existingMetconId` (se presente), altrimenti ``metcon_${lastGeneratedResult.id}``, altrimenti ``metcon_${Date.now()}_${randomSuffix}``.

---

## 3. Architettura e componenti creati

Separazione modulare sotto `src/components/metconWorkspace/` + orchestratore `src/components/MetconWorkspaceModal.tsx`:

- **`src/components/metconWorkspace/MetconWorkspaceHeader.tsx`**: titolo contestuale (`Metcon & WOD`, `Metcon della Scheda`, `Metcon della Sessione`), sottotitolo esplicativo non incapsulato e `ModalCloseButton` (`min-h-[44px] min-w-[44px]`).
- **`src/components/metconWorkspace/MetconWorkspaceNavigation.tsx`**: barra paritaria a 3 tab (`Genera`, `Catalogo WOD`, `Crea / Modifica`) con `role="tablist"`, `role="tab"`, `aria-selected`, supporto tastiera frecce sinistra/destra, altezza touch `>= 44px` e `whitespace-nowrap shrink-0`.
- **`src/components/metconWorkspace/MetconWorkspaceFooter.tsx`**: footer sticky contestuale:
  - `standalone`: selettore scheda + `Salva in scheda` (secondario) + `Avvia sessione` (primario);
  - `planned`: `Applica alla scheda` (primario);
  - `executed`: `Applica alla sessione` (primario) — **mai** `Avvia sessione`.
- **`src/components/metconWorkspace/MetconGeneratePanel.tsx`**: pannello modalità `Genera` con riepilogo attrezzatura (`formatMetconInventorySummary`), avviso informativo Regola Pallavolo (nessun toggle), pannello di blocco inventario (senza fallback silenziosi a preset), parametri essenziali (Formato, Durata contestuale via `getContextualDurationQuickOptions` + `parseCustomDurationMinutesInput`, Movimenti funzionali, switch Solo corpo libero con nota semantica), sezione collassabile `Opzioni avanzate` che riusa `MetconGenerationOptionsPanel`, CTA esplicita `Genera proposta` / `Rigenera proposta`, banner di proposta obsoleta D3 con `Rigenera ora`, card proposta leggibile con separazione semantica durata vs time cap, e riuso di `MetconGenerationDiagnosticsBanner`.
- **`src/components/MetconWorkspaceModal.tsx`**: shell su `ModalShell` collegata a `createInitialMetconWorkspaceState`, `metconWorkspaceReducer`, `applyStandaloneMetcon`, `applyPlannedMetconToRoutine`, `applyExecutedSessionMetcon`, `analyzeMetconContext`, `generateRandomMetcon`, `extractMetconUiDiagnostics`, `toMetconResultLog`, e `MetconInventoryModal` in stack LIFO.

---

## 4. Elenco file creati / modificati / eliminati

### Creati
- `src/components/metconWorkspace/MetconWorkspaceHeader.tsx`
- `src/components/metconWorkspace/MetconWorkspaceNavigation.tsx`
- `src/components/metconWorkspace/MetconWorkspaceFooter.tsx`
- `src/components/metconWorkspace/MetconGeneratePanel.tsx`
- `src/components/MetconWorkspaceModal.tsx`
- `src/tests/metconWorkspaceModal.test.tsx`
- `docs/audit/UX-2B-workspace-shell-and-generation-report.md`

### Modificati
- Nessun file preesistente modificato.

### Eliminati
- Nessuno.

---

## 5. Rispetto del perimetro e file vietati

Confermato **nessun intervento** su:
- `src/utils/metconGenerator.ts`, `src/utils/metconDurationPolicy.ts`, `src/utils/intervalEngine.ts`
- `src/components/MetconSection.tsx`, `src/context/WorkoutContext.tsx`, `src/utils/backupService.ts`
- Cataloghi esercizi/WOD, `src/types/*`
- Entry point legacy (`src/App.tsx`, `src/components/RoutineEditorModal.tsx`, `src/components/ActiveWorkoutView.tsx`, `src/components/MetconHubModal.tsx`, `src/components/MetconGeneratorModal.tsx`, `src/components/MetconCustomizerModal.tsx`, `src/components/NavySealWodsModal.tsx`)
- Preferenze `localStorage` (nessuna introdotta) e nuove dipendenze npm (nessuna aggiunta).

---

## 6. Gestione dei 3 contesti (`standalone`, `planned`, `executed`)

- **`standalone`**: titolo `Metcon & WOD`, `analyzeMetconContext({ mode: 'standalone', ... })`, footer con selettore scheda + `Salva in scheda` + `Avvia sessione`. Staleness tracciata tramite chiave deterministica `contextKey` (`inventory`, `playedVolleyballFriday`, `variants`).
- **`planned`**: titolo `Metcon della Scheda` con nome scheda (`routine.title`), snapshot contestuale tramite `createRoutineMetconContextSnapshot`, footer `Applica alla scheda`, `fallbackId` allineato a `metcon_${uid}`.
- **`executed`**: titolo `Metcon della Sessione` con titolo seduta (`session.routineTitle`), footer `Applica alla sessione` (mai `Avvia sessione`), e protezione esplicita contro la sovrascrittura di dati di esecuzione esistenti (`initialHadExecutionEvidence` / `hasMetconExecutionEvidence`).

---

## 7. Comportamento inventario e assenza di auto-generazione

- **Zero generazione automatica**: non avviene all’apertura, al cambio tab, al cambio filtri/opzioni, al salvataggio inventario o al cambio della Regola Pallavolo.
- Quando l’inventario è `unspecified` o `invalid`:
  - la generazione è bloccata (pulsante disabilitato + pannello esplicativo);
  - non viene applicato alcun preset implicito silenzioso;
  - `Configura` / `Configura inventario` apre `MetconInventoryModal` in stack LIFO;
  - filtri e opzioni restano preservati al ritorno.

---

## 8. Semantica temporale, diagnostica e protezione `INTERVAL`

- **Distinzione esplicita durata vs time cap**:
  - `amrap`: `Finestra X min`;
  - `for_time`: `Time cap X min` (mai presentata come durata prescritta);
  - `emom`: `Durata totale X min` + modalità in italiano (`Tutti i movimenti` / `A rotazione`) + rotazioni e intervalli;
  - `interval`: usa `buildIntervalExecutionPlan`; mostra `Durata prescritta ...` solo se `durationEvaluability === 'evaluable'` e finita `> 0`, altrimenti `Durata non determinabile`. `timeCapSec` viene mostrato separatamente solo se valido e positivo (`sanitizeExplicitPositiveTimeCapSec`).
- **Diagnostica**: riusa `MetconGenerationDiagnosticsBanner` (dettagli di terzo livello chiusi di default).
- **Nota onesta su copy legacy del motore**: `MetconGeneratePanel` mostra etichette italiane pulite nella riga metadata (`workspace-proposal-meta`). Nel testo `draftMetcon.instructions` generato dal motore invariato `metconGenerator.ts` può comparire ancora la dicitura `"Alternating Station"` (fuori scope in UX-2B perché `metconGenerator.ts` non è modificabile).
- **Protezione `INTERVAL`**: vista in sola lettura; salvataggio verso scheda disabilitato con motivazione esplicita quando la durata prescritta non è determinabile.
- **Limite 35 min**: nessun clamp silenzioso; valori superiori a `resolveInitialMaxMetconDurationMin()` producono errore esplicito di validazione.

---

## 9. Tab `Catalogo WOD` e `Crea / Modifica`

I tab sono navigabili via `SWITCH_TAB` e preservano integralmente proposta, filtri, opzioni e diagnostica. In UX-2B mostrano stati informativi onesti in italiano (*"Catalogo WOD non ancora integrato in questa vista"* / *"Creazione e modifica manuale non ancora integrate in questa vista"*) senza azioni finte, senza riferimenti a codici fase interni e senza modali legacy annidati, con pulsante funzionante **`Torna a Genera`**.

---

## 10. Protezione sovrascrittura evidenze di esecuzione

Nel contesto `executed`, se il blocco corrente contiene dati di esecuzione (`elapsedTimeSec`, `roundsCompleted`, ecc.), sia il tentativo di sostituire la proposta tramite rigenerazione sia il click su `Applica alla sessione` per una proposta generata richiedono una **conferma inline esplicita** (`role="alertdialog"`, `data-testid="workspace-overwrite-confirm"` con `Annulla` / `Conferma sostituzione`). L’annullamento lascia intatti dati e filtri.

---

## 11. Test aggiunti e risultati eseguiti

### Suite `src/tests/metconWorkspaceModal.test.tsx` (14 casi)
1. Apertura/chiusura via `Chiudi Metcon` e ripristino scroll lock — **PASS**
2. Inizializzazione corretta in `standalone`, `planned`, `executed` — **PASS**
3. Zero generazione automatica all’apertura; generazione solo su click esplicito — **PASS**
4. Blocco generazione con inventario non configurato/invalido + apertura `MetconInventoryModal` — **PASS**
5. Preservazione filtri/opzioni post-salvataggio inventario senza auto-generazione — **PASS**
6. Cambio filtri/opzioni non rigenera automaticamente — **PASS**
7. Banner D3 proposta obsoleta al cambio parametri o contesto (Regola Pallavolo) — **PASS**
8. Rigenerazione esplicita aggiorna la proposta e rimuove il banner D3 — **PASS**
9. Preservazione proposta/filtri/diagnostica navigando `Genera -> Catalogo WOD -> Crea / Modifica -> Genera` — **PASS**
10. Diagnostica e metadata leggibili in italiano (`workspace-proposal-meta` privo di `all_movements`, `Alternating Station`, `All Movements`; assenza `UX-2C`) — **PASS**
11. Azioni footer contestuali (`standalone`, `planned`, `executed`, mai `Avvia sessione` in `executed`) — **PASS**
12. Protezione `INTERVAL` (sola lettura, durata non determinabile separata da time cap, blocco salvataggio scheda) — **PASS**
13. Conferma esplicita prima di sovrascrivere evidenze di esecuzione in `executed` — **PASS**
14. Compatibilità `ModalShell` LIFO ed Escape che chiude solo il modale superiore — **PASS**

### Comandi eseguiti e risultati
- `npx tsc --noEmit` (primo giro): exit 1 — ha rilevato 2 mismatch di tipi su `MetconStation` (`completionTrigger` / `restAfterSec`) + switch esaustivo su `MetconProtocolType` + campi fixture di test (`id`, `version`, `repeatMode`, `restMode`). Tutti corretti.
- `npx vitest run src/tests/metconWorkspaceModal.test.tsx src/tests/metconWorkspaceFoundations.test.ts`: exit 0 — **2/2 file, 24/24 test passati**.
- `npx vitest run`: exit 0 — **89/89 file, 1.368/1.368 test passati**, durata 311,14s.
- `compile_applet` (build finale post-fix fixture): **Build succeeded - the applet is compiled**.
- `lint_applet` (`tsc --noEmit` finale post-fix fixture): **Linting completed successfully (exit 0)**.
- `npx vitest run src/tests/metconWorkspaceModal.test.tsx` (riesecuzione post-fix fixture): exit 0 — **1/1 file, 14/14 test passati**.

Nota lint: il repository non dispone di configurazione ESLint (`NO_ESLINT_CONFIG`); `npm run lint` esegue `tsc --noEmit`.

---

## 12. Limitazioni di verifica runtime / browser

- **Nessun browser headless disponibile nel toolset:** le verifiche UI di UX-2B sono state eseguite esclusivamente in ambiente **jsdom** tramite Vitest + React Testing Library. Non è stata eseguita alcuna ispezione visiva su browser reale o smartphone fisico (viewport 360px/390px, safe-area, scroll reale, tastiera software).
- **Nessuna verifica diff Git:** `.git` assente (`NO_GIT`).

---

## 13. Correzioni minori applicate durante il quality gate

1. `MetconGeneratePanel.tsx`: sostituito `item.loadNote` con `item.note` (campo reale di `MetconMovementItem`).
2. `MetconGeneratePanel.tsx`: reso esaustivo `getProtocolLabelIt` includendo `'rounds_cap'` e `'tabata'`.
3. `MetconGeneratePanel.tsx`: ristretta l’unione discriminata `MetconStation` (`completionTrigger === 'duration'`, `restAfterSec`).
4. `MetconWorkspaceFooter.tsx` e `MetconWorkspaceModal.tsx`: allineati i riferimenti ai campi reali `WorkoutRoutine.title` e `WorkoutSessionLog.routineTitle` / `exerciseLogs` / `cardioLog`.
5. `metconWorkspaceModal.test.tsx`: rimossi `id` e `version` non previsti dalle fixture e aggiunti `repeatMode` / `restMode` / `completionTrigger: 'prescription'` / `restAfterSec`.

---

## 14. Invarianti preservate e regressioni note

- Zero regressioni sui test esistenti (`89/89` file verdi, incluso `u4cMetconConsolidation.test.tsx`).
- Nessuna modifica a motori, regole temporali, limite 35 minuti, massimo 6 movimenti, semantica S1/S2/S3, Backup V2 o flussi di persistenza.
- Problema preesistente fuori scope segnalato: la stringa `instructions` generata da `metconGenerator.ts` contiene ancora il termine inglese `"Alternating Station"`.

---

## 15. Attività differite alle fasi successive

- **`UX-2C`**: integrazione del Catalogo WOD dentro `MetconWorkspaceModal`.
- **`UX-2D`**: integrazione della creazione e modifica manuale (con validazioni e protezione D1 / `INTERVAL`).
- **`UX-2E`**: cablaggio del nuovo `MetconWorkspaceModal` negli entry point reali (`App.tsx`, `RoutineEditorModal.tsx`, `ActiveWorkoutView.tsx`) e aggiornamento coordinato dei test consolidati (`u4cMetconConsolidation.test.tsx`).
- **`UX-2F`**: consolidamento nomenclatura finale (inclusa eventuale localizzazione di `instructions` se autorizzata) e preferenze persistenti in `localStorage`.

**STOP obbligatorio:** la fase `UX-2B` è conclusa. In attesa di revisione e approvazione esplicita prima di avviare `UX-2C`.

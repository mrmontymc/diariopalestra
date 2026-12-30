# UX-2E — METCON Workspace: Integrazione nei flussi applicativi reali

**Data:** 2026-12-30  
**Workspace:** `/app/applet`  
**Fase:** `UX-2E` (`CONTROLLED IMPLEMENTATION — SCOPE STRICT`)  
**Prerequisito:** `UX-2D` e `UX-2D-R1` completate  
**Esito:** **UX-2E COMPLETED WITH LIMITATIONS — READY FOR USER REVIEW BEFORE UX-2F**

---

## 1. Riepilogo esecutivo

Tutti i punti di ingresso attivi rivolti all'utente nell'area METCON (`Allenati`, `Schede` — creazione da zero `metcon_only` e modifica tramite `RoutineEditorModal` — e `ActiveWorkoutView` durante l'allenamento attivo) sono stati instradati su **`MetconWorkspaceModal`**.

Le modali legacy (`MetconHubModal.tsx`, `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `NavySealWodsModal.tsx`) **non sono state eliminate** in questa fase e restano sul disco fino a **`UX-2F`**, ma nessun flusso attivo dell'applicazione le apre o le importa più (a parte `MetconHubModal` che importa internamente le tre modali legacy sorelle).

Durante l'integrazione e la migrazione delle suite esistenti sono stati inoltre risolti due difetti mirati emersi sul campo:
1. **`MetconWorkspaceModal.tsx` (contesto `planned`):** stripping esplicito di `metcon: undefined` dalla scheda passata ad `analyzeMetconContext`, evitando che l'analisi del lavoro pianificato venga contaminata dal METCON preesistente in sostituzione.
2. **`MetconEditorPanel.tsx` (`For Time` `targetRounds`):** configurazione di `EditableNumberInput` con `min={0}`, `allowEmptyZero={true}`, `placeholder="Nessuno"` e `value={draftMetcon.targetRounds ?? 0}`, evitando che il semplice focus/blur su un For Time privo di `targetRounds` muti silenziosamente il valore in `3` invalidando la diagnostica D1.

---

## 2. Mappatura punti di ingresso (Prima / Dopo UX-2E)

| Flusso / Schermata | Prima (`UX-2D-R1`) | Dopo (`UX-2E`) | `contextMode` & `initialTab` | Stato |
|---|---|---|---|---|
| **Allenati (`App.tsx`)** — pulsante Conditioning / METCON | Apriva `MetconHubModal` (3 entry point separati) | Apre direttamente `MetconWorkspaceModal` (`existingMetcon={null}`) | `standalone`, `initialTab="generate"` | Verificato |
| **Schede — Crea Nuova Scheda (`RoutineCreatorModal.tsx` + `RoutinesView.tsx`)** — opzione *Solo Conditioning / Metcon* | Creava `metcon` pre-popolato di default | Crea `metcon: undefined` vuoto, apre `RoutineEditorModal` su tab `metcon` e auto-apre `MetconWorkspaceModal` | `planned`, `initialTab="edit"` | Verificato |
| **Schede — Editor Scheda (`RoutineEditorModal.tsx`)** — tab `Metcon / SEAL` | Form inline legacy (`DEFAULT_CUSTOMIZER_MOVEMENTS`, `NavySealWodsModal`, `MetconCustomizerModal`) | Riepilogo sola lettura (`routine-metcon-empty` / `routine-metcon-summary` / `emom-routine-summary` / `routine-interval-summary`) + launcher (`routine-open-metcon-workspace`, `routine-create-manual-metcon`, `routine-edit-metcon-workspace`) su `<MetconWorkspaceModal />` transazionale | `planned`, `initialTab="generate"` o `"edit"` | Verificato |
| **Allenamento attivo (`ActiveWorkoutView.tsx`)** — bottone `Metcon / WOD`, tab Metcon vuoto (`Crea o Configura Metcon`) e `MetconSection` (`Personalizza o crea metcon al momento`) | Apriva `MetconCustomizerModal` | Tutti e tre i trigger aprono `MetconWorkspaceModal` con `session={activeSession}`, `existingMetcon={activeSession.metconLog ?? null}` | `executed`, `initialTab="edit"` se `metconLog` presente altrimenti `"generate"` | Verificato |

---

## 3. Inventario dei file modificati e creati

### Codice di produzione (`src/`)
1. `src/App.tsx`:
   - Sostituito `MetconHubModal` con `MetconWorkspaceModal` (`contextMode="standalone"`, `initialTab="generate"`, `existingMetcon={null}`).
   - `onApplied` effettua lo switch al tab allenamento attivo esclusivamente quando `action === 'start_standalone'` (il salvataggio in scheda lascia il workspace gestito senza avviare una sessione).
2. `src/components/ActiveWorkoutView.tsx`:
   - Sostituito `MetconCustomizerModal` con `MetconWorkspaceModal` (`contextMode="executed"`, `session={activeSession}`, `existingMetcon={activeSession.metconLog ?? null}`, `existingMetconId={activeSession.id}`, `initialTab={activeSession.metconLog ? 'edit' : 'generate'}`, `onUpdateActiveSessionMetcon={handleApplyCustomMetcon}`).
3. `src/components/RoutineCreatorModal.tsx`:
   - Avvolto in `ModalShell` + `ModalCloseButton`; `onCreated` trasmette `{ blankMode }` e in modalità `metcon_only` crea una scheda con `metcon: undefined` autenticamente vuota.
4. `src/components/RoutinesView.tsx`:
   - Alla creazione di una scheda `metcon_only`, apre `RoutineEditorModal` con `initialTab="metcon"` e `autoOpenMetconWorkspaceTab="edit"`.
5. `src/components/RoutineEditorModal.tsx`:
   - Preservati tutti gli helper esportati di contesto/diff e `isRoutineIntervalInvalid`.
   - Sostituito il form inline METCON legacy con riepilogo in sola lettura (`routine-metcon-empty`, `routine-metcon-summary`, `emom-routine-summary`, `routine-interval-summary`, `routine-interval-invalid-alert`, `routine-interval-locked-notice`, `routine-remove-metcon`) e pulsanti di apertura workspace (`routine-open-metcon-workspace`, `routine-create-manual-metcon`, `routine-edit-metcon-workspace`).
   - Integrato `<MetconWorkspaceModal contextMode="planned" ... />` su bozza transazionale locale: `Applica` aggiorna la sola bozza dell'editor scheda, `Salva` persiste nella lista schede, `Annulla` scarta rimozioni e modifiche non salvate.
6. `src/components/MetconWorkspaceModal.tsx` (riga 462):
   - In `contextMode === 'planned'`, passa `routine: { ...routine, metcon: undefined }` ad `analyzeMetconContext`, isolando l'analisi del contesto dal METCON già presente nella scheda.
7. `src/components/metconWorkspace/MetconEditorPanel.tsx` (righe 550–564):
   - Input `Giri target For Time` aggiornato a `min={0}`, `allowEmptyZero={true}`, `placeholder="Nessuno"`, `value={draftMetcon.targetRounds ?? 0}` con mapping `val > 0 ? Math.round(val) : undefined`, eliminando la mutazione involontaria su focus/blur da `undefined` a `3` e preservando la diagnostica D1.

### Nuovi test creati (`src/tests/`)
- `src/tests/metconWorkspaceIntegration.test.tsx` (**9 test**, 9/9 superati):
  - **1. Allenati (standalone):** apertura su tab `Genera` senza auto-generazione; salvataggio in scheda senza chiudere né avviare sessione e avvio su `Avvia sessione`.
  - **2. Schede (planned) — `RoutineEditorModal`:** creazione manuale, applicazione transazionale nella bozza, annullo e rimozione senza salvataggio prematuro; blocco persistenza `INTERVAL` invalido, nessuna copia `durationSec -> timeCapSec`, preservazione lock stazioni; rollback su `Annulla` dopo rimozione/modifica EMOM e isolamento al cambio scheda.
  - **3. Allenamento attivo (executed) — `ActiveWorkoutView`:** nessun `metconLog` fantasma e nessuna seconda sessione avviata; protezione delle evidenze di esecuzione esistenti con conferma esplicita `workspace-overwrite-confirm`; reset dello stato su riaperture ripetute e cambio sessione attiva (`sess_ux2e_a` -> `sess_ux2e_b`).
  - **4. `RoutineCreatorModal` (`metcon_only`) e stack LIFO:** creazione scheda vuota, apertura automatica di `RoutineEditorModal` su tab Metcon + `MetconWorkspaceModal` su `Crea / Modifica` (stack depth 2, chiusura LIFO su `Escape`).

### Suite di test preesistenti aggiornate ai nuovi punti di ingresso (`16` file)
1. `src/tests/routineEditorMetconContextLifecycleB4.test.tsx` (26/26 superati — query `{ hidden: true }` su `RoutineEditorModal` sottostante mentre `MetconWorkspaceModal` è in cima allo stack LIFO `ModalShell`, conferma `workspace-overwrite-confirm` su rigenerazione post-edit strutturale, e allineamento Sezione F.4 a `UX-2D-R1` `'30 sec' -> 'max hold'` senza fabbricazione di `durationSec`).
2. `src/tests/metconIntervalIntegrationR42.test.tsx` (allineamento F-02 a `makeTimedOnlySequence` per compatibilità con il riepilogo `INTERVAL` in `RoutineEditorModal` + flusso `MetconWorkspaceModal`).
3. `src/tests/metconWorkspaceModal.test.tsx` (14/14).
4. `src/tests/metconFeedbackUi.test.tsx`
5. `src/tests/metconHardFilter.test.ts`
6. `src/tests/metconHubCustomizerLifecycleB3.test.tsx`
7. `src/tests/metconExecutedContextUi.test.tsx`
8. `src/tests/metconUiIntegrationM42.test.tsx`
9. `src/tests/metconGeneratorM3291.test.ts`
10. `src/tests/metconFormatsAndTiming.test.tsx`
11. `src/tests/metconEmomChelseaR2.test.tsx`
12. `src/tests/metconInventoryModal.test.tsx`
13. `src/tests/u4cMetconConsolidation.test.tsx` (13/13).
14. `src/tests/metconGeneratorModal.test.tsx`
15. `src/tests/metconGeneratorDeterminism.test.ts`
16. *(Nota aggiuntiva)* `src/tests/u4bModalsBiometricsAndConfirmations.test.tsx` (aggiornata per il flusso `RoutineEditorModal` / conferme).

---

## 4. Garanzie architetturali verificate

- **Separazione dei contesti:** `standalone`, `planned`, `executed` e `metcon_only` instradano correttamente `contextMode`, `initialTab` e CTA di uscita (`Avvia sessione` in `standalone`, applicazione transazionale in `planned`, `Applica alla sessione` in `executed` senza avvio di una seconda sessione).
- **MCP-3-F `INTERVAL`:** in `RoutineEditorModal` e `MetconWorkspaceModal` le stazioni `INTERVAL` restano protette in sola lettura, `durationSec` non viene mai promosso a `timeCapSec`, e i protocolli `INTERVAL` non determinabili bloccano il salvataggio in `planned`.
- **Protezione evidenze di esecuzione (`executed`):** sia il caricamento nella bozza da catalogo/generazione sia `Applica alla sessione` attivano `workspace-overwrite-confirm` preservando `elapsedTimeSec`, `roundsCompleted` e `partialReps` se l'utente chiude senza confermare.
- **Integrità transazionale & isolamento `RoutineEditorModal`:** rimozioni o modifiche applicate al workspace vivono nella bozza dell'editor scheda finché l'utente non preme `Salva`; `Annulla` ripristina lo stato precedente e il cambio scheda/sessione non trasporta bozze residue.
- **Stack `ModalShell` LIFO:** `ModalShell` gestisce correttamente la profondità multi-livello (`RoutineEditorModal` + `MetconWorkspaceModal` + modali figlie come `ExercisePickerModal` / `MetconInventoryModal`) con `aria-hidden="true"` sul livello sottostante e chiusura selettiva del solo top layer su `Escape`.

---

## 5. File protetti e conservazione legacy

- **File protetti non modificati:** `src/utils/metconGenerator.ts`, `src/utils/metconDurationPolicy.ts`, `src/utils/intervalEngine.ts`, `src/utils/metconWorkspaceAdapter.ts`, `src/components/MetconSection.tsx`, `src/context/WorkoutContext.tsx`, `src/services/backupService.ts`, `src/types/*`, `src/data/defaultVariants.ts`, `src/data/navySealWorkouts.ts`, `src/data/programTemplates.ts`, contratti Backup V2.
- **Modali legacy conservate fino a `UX-2F`:** `src/components/MetconHubModal.tsx`, `src/components/MetconGeneratorModal.tsx`, `src/components/MetconCustomizerModal.tsx`, `src/components/NavySealWodsModal.tsx` restano presenti nel repository senza eliminazioni premature.

---

## 6. Quality gate eseguiti dopo l'ultima modifica

| Controllo | Comando / Tool | Exit code | Risultato osservato |
|---|---|---|---|
| TypeScript | `lint_applet` (`$ tsc --noEmit`) | `0` | **Linting completed successfully** (0 errori) |
| Suite completa Vitest | `npx vitest run` (senza filtri) | `0` | **92/92 file di test, 1417/1417 test superati** (durata: `327.14s`) |
| Build di produzione & PWA | `compile_applet` (Vite build) + ispezione `/dist` | `0` | **Build succeeded - the applet is compiled** (`dist/manifest.webmanifest`, `dist/sw.js`, `dist/workbox-835c8c05.js`, `dist/assets/`, icone PWA generate) |
| ESLint reale | — | N/D | **`NO_ESLINT_CONFIG`** (`npm run lint` esegue `tsc --noEmit`) |

---

## 7. Limitazioni esplicite di ambiente e perimetro

1. **Nessun browser headless disponibile nel container:** non è stato possibile eseguire smoke test visuali interattivi o verifica touch/layout su viewport mobile reale (i flussi sono stati verificati integralmente tramite React Testing Library in Vitest).
2. **Nessuna configurazione ESLint:** `npm run lint` esegue esclusivamente `tsc --noEmit`.
3. **Modali legacy ancora presenti:** come previsto dal perimetro `UX-2E`, `MetconHubModal`, `MetconGeneratorModal`, `MetconCustomizerModal` e `NavySealWodsModal` e i relativi test diretti verranno valutati e consolidati solo in **`UX-2F`**.
4. **Nessuna operazione Git di scrittura:** nessuna modifica a commit/branch/remote eseguita.

---

## 8. Verdetto e passo successivo

**UX-2E COMPLETED WITH LIMITATIONS — READY FOR USER REVIEW BEFORE UX-2F.**

**STOP obbligatorio:** attendere la revisione e l'approvazione dell'utente prima di avviare `UX-2F`.

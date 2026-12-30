# UX-2D-R1 — Correzione validità bozza e coerenza prescrizioni (Report)

**Fase:** `UX-2D-R1`  
**Modalità:** `CONTROLLED IMPLEMENTATION — TARGETED REMEDIATION`  
**Data:** `2026-12-30`  
**Workspace:** `/app/applet`  
**Prerequisito:** Revisione indipendente `UX-2D`  
**Stato finale:** COMPLETATO (in attesa di revisione utente prima di `UX-2E`)

---

## 1. Obiettivo e perimetro

Remediation mirata sui due difetti funzionali emersi dalla revisione indipendente di `UX-2D`:

- **P0 — Validità bozza vuota:** impedire l'applicazione o l'avvio di qualsiasi METCON senza movimenti (`movements.length === 0`, o privo di movimenti sia top-level sia nelle stazioni per `INTERVAL`) in tutti i contesti (`standalone`, `planned`, `executed`), sia a livello visivo sia dentro gli handler.
- **P1 — Coerenza bidirezionale prescrizioni:** eliminare il parsing permissivo (`parseLeadingPositiveInteger`) e i default inventati (`10`/`200`/`15`/`30`), garantendo coerenza rigorosa tra `repsOrDist` e i campi numerici strutturati (`repsNum`, `distanceMeters`, `caloriesKcal`, `durationSec`) nel rispetto del contratto B3.

Nessuna modifica a: tipi di dominio (`src/types/*`), stato/adapter UX-2A (`metconWorkspaceState.ts`, `metconWorkspaceAdapter.ts`), motore METCON, persistenza / Backup V2, `localStorage`, `MetconWorkspaceFooter.tsx`, `WorkoutContext.tsx`, cataloghi (`navySealWorkouts.ts`), modali legacy o avvio di `UX-2E`.

---

## 2. Cause radice e soluzioni implementate

### P0 — Bozza manuale senza movimenti applicabile

- **Causa radice:** `MetconWorkspaceModal` valutava solo `validateEditorDraftTiming(draft)` e non bloccava l'assenza strutturale di movimenti per protocolli il cui timing è valido anche a vuoto (`amrap`, `for_time`, `rounds_cap`, `tabata`, `free`). Inoltre gli handler di applicazione (`handleStartStandaloneSession`, `handleSaveToSelectedRoutine`, `handleApplyPlanned`, `handleApplyExecuted`, `executeApplyToSession`) non rieseguivano un controllo strutturale autonomo.
- **Soluzione:**
  - Introdotti in `src/components/metconWorkspace/metconEditorUtils.ts`:
    - `EMPTY_METCON_MOVEMENTS_MESSAGE = 'Aggiungi almeno un esercizio per continuare'`;
    - `validateEditorDraftApplicability(draft)` (funzione pura separata da `validateEditorDraftTiming`).
  - Per `draft.type === 'interval'`, la bozza è considerata dotata di movimenti se `draft.movements.length > 0` **oppure** se almeno una stazione in `draft.intervalSequence.stations` contiene movimenti; gli intervalli realmente vuoti restano bloccati.
  - `MetconEditorPanel.tsx`: mostra il messaggio esatto `EMPTY_METCON_MOVEMENTS_MESSAGE` nel blocco `workspace-editor-no-movements`.
  - `MetconWorkspaceModal.tsx`:
    - `canSaveToRoutine` e `canApplyPrimary` richiedono `draftApplicability.ok` mantenendo invariato `intervalPersistenceBlockedReason`;
    - `footerDraftDisabledReason` espone `EMPTY_METCON_MOVEMENTS_MESSAGE` su `applyDisabledReason` e `saveToRoutineDisabledReason` per `empty_movements`, `invalid_timing` e `no_draft` (quando la tab attiva è `edit`);
    - aggiunto `ensureDraftApplicable()` chiamato in testa a **tutti** gli handler (`handleStartStandaloneSession`, `handleSaveToSelectedRoutine`, `handleApplyPlanned`, `executeApplyToSession`, `handleApplyExecuted`): in caso di fallimento imposta `adapterError` e ritorna immediatamente senza invocare callback né chiudere la modale.

### P1 — Disallineamento tra testo target, campi numerici e default inventati

- **Causa radice:**
  1. `parseLeadingPositiveInteger` trasformava stringhe personalizzate/range (`"10-12 rip"`, `"21-15-9"`) nel primo numero intero (`10`, `21`).
  2. `createMovementFromVariant` e `reconcileMovementForUnitChange` iniettavano default arbitrari (`10`, `200`, `15`, `30`).
  3. La modifica di `repsOrDist` non sincronizzava né ripuliva `repsNum`, `distanceMeters` o `caloriesKcal` per l'unità attiva.
  4. `getMovementCoherenceWarning` controllava solo `durationSec`.
- **Soluzione (politica definitiva testo vs campo numerico):**
  - Sostituito `parseLeadingPositiveInteger` con parser rigorosi per unità in `metconEditorUtils.ts`:
    - `parsePrescribedReps`, `parsePrescribedDistanceMeters`, `parsePrescribedCalories`, e `parsePrescribedValueForUnit` (che riusa letteralmente `parsePrescribedSecondsValue` per `'secondi'`).
    - Il suffisso peso opzionale `(N kg)` è accettato per `ripetizioni`, `metri` e `calorie`, ma **escluso** da `'secondi'` per preservare il contratto B3.
  - **Testo → Numero:** un testo riconoscibile per l'unità attiva aggiorna il campo numerico corrispondente (es. `'400 m'` → `distanceMeters: 400`, `'20 cal'` → `caloriesKcal: 20`, `'15 rip'` → `repsNum: 15`, `'45 s'` → `durationSec: 45`). Un testo libero o range (`'max ripetizioni'`, `'10-12 rip'`, `'21-15-9'`, `'max cal'`) rimuove il precedente campo numerico strutturato così da non lasciare valori contraddittori.
  - **Numero → Testo:** inserire un numero positivo aggiorna `repsOrDist` coerentemente con l'unità attiva (mantenendo il suffisso peso solo per unità non-`secondi`). Azzerare/svuotare il numero rimuove `repsOrDist` **soltanto** se il testo precedente era parsificabile per l'unità corrente, evitando di cancellare testi personalizzati.
  - **Stato iniziale onesto e cambio unità:** `createMovementFromVariant` restituisce `repsOrDist: ''` senza campi numerici; `reconcileMovementForUnitChange` azzera i campi di altre unità, non esegue conversioni cross-unit e non inventa default (mantiene un valore solo se il testo esistente è già valido per la nuova unità).
  - **Protezione blur vuoto e hint UI (`MetconEditorMovementRow.tsx`):**
    - `primaryNumericValue` utilizza `parsePrescribedValueForUnit` simmetricamente per tutte e 4 le unità;
    - introdotta guardia no-op in `handlePrimaryNumberChange` (`if (normalized === current) return;`) affinché focus/blur su un campo numerico vuoto (con testo personalizzato) non emetta patch spurie né invalidi D1;
    - aggiunto hint non bloccante `Da definire: inserisci un valore numerico o un testo target.` (`data-testid="workspace-editor-mov-{i}-empty-hint"`) quando sia `repsOrDist` sia il campo numerico sono vuoti.
  - **Avvisi di coerenza:** `getMovementCoherenceWarning` esteso a tutte e 4 le unità (`secondi`, `metri`, `calorie`, `ripetizioni`) preservando integralmente i vincoli B3 su `durationSec`.

---

## 3. File modificati e creati

### File modificati
1. `src/components/metconWorkspace/metconEditorUtils.ts` — parser rigorosi per unità, rimozione default inventati, sync bidirezionale, warning su 4 unità, `EMPTY_METCON_MOVEMENTS_MESSAGE` e `validateEditorDraftApplicability`.
2. `src/components/metconWorkspace/MetconEditorMovementRow.tsx` — uso di `parsePrescribedValueForUnit`, guardia no-op su blur vuoto, hint non bloccante `"Da definire"`.
3. `src/components/metconWorkspace/MetconEditorPanel.tsx` — visualizzazione di `EMPTY_METCON_MOVEMENTS_MESSAGE` nel blocco `workspace-editor-no-movements`.
4. `src/components/MetconWorkspaceModal.tsx` — integrazione `validateEditorDraftApplicability`, propagazione motivo disabilitazione al footer, guardia `ensureDraftApplicable()` su tutti gli handler di avvio/salvataggio/applicazione.
5. `src/tests/metconWorkspaceEditor.test.tsx` — aggiornamento asserzioni su default vuoti e applicazione standalone/planned; aggiunta suite `UX-2D-R1` (test P0.1–P0.7 e P1.10–P1.19, incluso bypass diretto `onClick` per verificare gli handler sotto React 19 e verifica spy `onUpdate` su blur vuoto).

### File creati
1. `docs/audit/UX-2D-R1-editor-validation-and-prescription-consistency-report.md` (questo report).

---

## 4. Quality Gates e risultati realmente eseguiti

| Controllo | Comando / Tool | Exit / Stato | Esito |
|---|---|---|---|
| TypeScript (`tsc --noEmit`) | `lint_applet` (`npm run lint`) | exit 0 | Superato (0 errori) |
| Test mirati (6 file) | `npx vitest run src/tests/metconWorkspaceEditor.test.tsx src/tests/metconWorkspaceFoundations.test.ts src/tests/metconWorkspaceModal.test.tsx src/tests/metconCatalogIntegration.test.tsx src/tests/mcp3fIntervalTemporalCleanup.test.tsx src/tests/metconTemporalPrescriptionG04.test.ts` | exit 0 | `6/6` file, `90/90` test superati (`23.87s`) |
| Suite completa Vitest | `npx vitest run` | exit 0 | `91/91` file, `1408/1408` test superati (`321.17s`) |
| Build di produzione | `compile_applet` | exit 0 | `Build succeeded - the applet is compiled` |

Nota verifica handler P0: in React 19, `removeAttribute('disabled')` sul nodo DOM seguito da `fireEvent.click` viene comunque filtrato dal fiber `props.disabled`. I test P0.3–P0.7 invocano direttamente il prop React `onClick` (`__reactProps$`) per verificare realmente l'esecuzione delle guardie interne `ensureDraftApplicable()` e la comparsa di `workspace-adapter-error`.

---

## 5. Protezioni preservate

- **B3 `durationSec`:** invariato (`> 0`, finito, unità `'secondi'`, rifiuto suffisso `(kg)` in `parsePrescribedSecondsValue`).
- **MCP-3-F `INTERVAL`:** sola lettura in editor, nessuna promozione di `prescribedDurationSec` in `timeCapSec`, salvataggio bloccato in `planned` per intervalli non determinabili, applicabilità preservata per intervalli validi basati su stazioni.
- **D1 / D3:** modifica metadati preserva la diagnostica; modifica strutturale la invalida; blur su input numerico vuoto non emette patch `onUpdate`.
- **Evidenze di esecuzione (`executed`) e bozze modificate:** conferme esplicite di sovrascrittura preservate.
- **Cataloghi WOD predefiniti e storico:** nessuna mutazione.
- **Nessun vincolo artificiale in editor:** preservati WOD con `> 6` movimenti (Daniel) e `timeCapSec > 35 min` (Murph).

---

## 6. Limitazioni ambientali e questioni residue

- `NO_GIT`: directory `.git` non presente nell'ambiente; impossibile verificare `git diff` localmente.
- `NO_ESLINT_CONFIG`: `npm run lint` esegue `tsc --noEmit`; ESLint non risulta configurato nel progetto.
- Nessuna verifica manuale su browser reale/dispositivo mobile in questo ambiente.
- Discrepanza preesistente fuori scope: eventuale gestione del campo `instructions` in `navySealWorkouts.ts` non è stata modificata.

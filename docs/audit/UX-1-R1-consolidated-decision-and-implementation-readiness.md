# UX-1-R1 — METCON Workspace: Validazione Indipendente, Consolidamento Decisionale e Piano UX-2

**Progetto:** IronTrack  
**Fase:** `UX-1-R1 — Validazione indipendente, consolidamento decisionale e readiness UX-2`  
**Modalità:** `STRICT READ-ONLY — NO IMPLEMENTATION`  
**Data:** 29 dicembre 2026  
**Workspace verificato:** `/app/applet`

---

## Classificazione delle posizioni

In tutto il documento ogni decisione e affermazione è classificata esplicitamente secondo la scala richiesta:

- **CONFERMATA:** sostenuta direttamente dal codice ispezionato e convergente tra le fonti disponibili.
- **RACCOMANDATA:** proposta UX o architetturale validata sul codice, sottoposta all'approvazione finale dell'utente.
- **DA VERIFICARE:** aspetto non dimostrabile staticamente (es. comportamento runtime su device fisico o dettaglio di un documento esterno non presente su disco).
- **DA APPROVARE:** scelta aperta che richiede esplicita decisione dell'utente prima di avviare `UX-2`.

---

## 1. Executive Summary

La presente revisione indipendente confronta le posizioni di progettazione `UX-1`, le verifica direttamente sul codice, sui test e sui contratti dell'area METCON presenti in `/app/applet`, e consolida l'architettura target e il piano incrementale **`UX-2A`–`UX-2F`**.

### Esiti principali della validazione

1. **Workspace unificato a 3 modalità paritarie (`Genera` | `Catalogo WOD` | `Crea / Modifica`) — `CONFERMATA` / `RACCOMANDATA`:**  
   La verifica diretta di `MetconHubModal`, `MetconGeneratorModal`, `MetconCustomizerModal`, `NavySealWodsModal`, `RoutineEditorModal` e `ActiveWorkoutView` conferma che la divisione in 3 modalità paritarie sullo stesso livello è tecnicamente e ergonomicamente superiore a una gerarchia a 2 aree (*Costruisci [Genera/Manuale]* + *Catalogo separato*). Riduce i passaggi su smartphone a 1 livello di tab, preserva lo spazio verticale su display da ~360px, elimina il nesting fino a 4 modali e permette continuità di stato tra tutte e tre le modalità.
2. **Correzione di due criticità emerse nel confronto tra le due UX-1:**
   - **`RoutineEditorModal` (§4.3):** incorporare l'intero workspace 3-tab dentro la tab METCON di `RoutineEditorModal.tsx` (già di 3.386 righe) produrrebbe **tab annidate** (`Struttura | Metcon | Cardio` -> `Genera | Catalogo WOD | Crea / Modifica`) e complicherebbe il monolite. È **RACCOMANDATA** invece una **vista sintetica della routine** nella tab METCON di `RoutineEditorModal` con accesso esplicito in 1 tap al `METCON WORKSPACE` (`ModalShell` con `contextMode="planned"`).
   - **Auto-generazione e preferenze persistenti (D3–D4):** sul codice attuale `MetconGeneratorModal.tsx` esegue generazione automatica sia al mount (righe 207–260) sia ad ogni cambio di `metconInventory` o `playedVolleyballFriday` (righe 404–446). La direzione consolidata impone **nessuna generazione automatica** né all'apertura né sui cambi contesto/filtri; per D4 è **RACCOMANDATA** la persistenza UI-only delle sole tre preferenze stabili (`obiettivo di condizionamento`, `livello di sforzo`, `esperienza`), lasciando `durata`, `formato`, `numero di movimenti` e `solo corpo libero` come parametri temporanei di sessione.
3. **Readiness complessiva per `UX-2`:**  
   L'architettura target è **tecnicamente coerente e pronta per l'implementazione controllata** secondo la sequenza a 6 sotto-fasi `UX-2A`–`UX-2F`, subordinata alle sole approvazioni esplicite dell'utente sui punti `D1`–`D7` e sulle scelte aperte raccolte in Sezione 14.

---

## 2. Fonti effettivamente consultate e limiti documentali

### 2.1 Fonti esaminate integralmente su disco (`/app/applet`)

| Fonte | Stato | Evidenza verificata |
|---|---|---|
| `docs/audit/UX-1-unified-metcon-workspace-specification.md` | **Disponibile e letta integralmente (690 righe)** | Specifica UX-1 #1 (architettura `METCON WORKSPACE`, wireframe, copy IT, mappa test, piano `UX-2A`–`UX-2E`). |
| `docs/audit/UX-0-metcon-current-state-audit.md` | **Disponibile e letta integralmente (475 righe)** | Audit UX-0 principale del codice attuale, criticità P0/P1/P2 e mappa navigazione. |
| Codice applicativo UI e Context | **Verificato direttamente** | `src/App.tsx`, `src/context/WorkoutContext.tsx`, `src/components/MetconHubModal.tsx`, `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `NavySealWodsModal.tsx`, `MetconInventoryModal.tsx`, `MetconGenerationOptionsPanel.tsx`, `MetconSection.tsx`, `RoutineEditorModal.tsx`, `RoutineCreatorModal.tsx`, `RoutinesView.tsx`, `ActiveWorkoutView.tsx`, `ExercisePickerModal.tsx`, `src/components/ui/BottomSheet.tsx`. |
| Utility, inventario, contesto e persistenza | **Verificato direttamente** | `src/utils/metconContextAnalyzer.ts`, `metconConstraintBuilder.ts`, `metconHardFilter.ts`, `metconInventory.ts`, `metconProfiles.ts`, `metconUiOptions.ts`, `storagePersistence.ts`, `backupService.ts`. |
| Test automatizzati METCON/UI | **Verificato direttamente** | `metconGeneratorModal.test.tsx`, `metconGeneratorLifecycleB2.test.tsx`, `metconHubCustomizerLifecycleB3.test.tsx`, `routineEditorMetconContextLifecycleB4.test.tsx`, `metconInventoryModal.test.tsx`, `metconDiagnosticsBanner.test.tsx`, `metconUiIntegrationM42.test.tsx`, `metconExecutedContextUi.test.tsx`, `mcp3fIntervalTemporalCleanup.test.tsx`, `u4cMetconConsolidation.test.tsx`, `u1b1AccessibilityAndModalLifecycle.test.tsx`, `u2bExerciseManagementAndArchiving.test.tsx`, `c81cNumericLimitsAndInputs.test.tsx`. |

### 2.2 Limiti documentali espliciti

1. **Secondo documento UX-1 ("allegato dall'utente") — `NON PRESENTE SU DISCO`:**  
   Scansione completa di `/app/applet` (`list_dir /`, `list_dir /docs`, `list_dir /docs/audit`, `find . -maxdepth 4 -iname '*UX-*'`) conferma che sul workspace esiste un solo file UX-1 (`docs/audit/UX-1-unified-metcon-workspace-specification.md`). Le posizioni attribuibili alla seconda specifica UX-1 sono quindi valutate **esclusivamente** per i punti espressamente riportati nel mandato `UX-1-R1` (§§3–5), senza ricostruire o supporre contenuti non leggibili.
2. **Audit UX-0 indipendente — `NON PRESENTE SU DISCO`:**  
   Confermata l'assenza del file `UX-0-metcon-current-state-audit.md` alla root del workspace; nessun contenuto non presente viene ricostruito per ipotesi.
3. **Verifiche statiche (perimetro `STRICT READ-ONLY`):**  
   Non sono stati eseguiti `vitest`, `tsc`, `eslint`, build o test su browser/dispositivo fisico reale; tutte le affermazioni sui comportamenti di codice e test derivano dall'ispezione diretta dei file sorgente.

---

## 3. Confronto tra le due specifiche UX-1

| Area di confronto | Specifica UX-1 #1 (`docs/audit/UX-1-unified-metcon-workspace-specification.md`) | Seconda Specifica UX-1 *(posizioni esplicitate in `UX-1-R1` §§3–5)* | Evidenza sul codice attuale (`/app/applet`) |
|---|---|---|---|
| **Top-level UX** | Workspace unico a 3 modalità paritarie: `Genera \| Catalogo WOD \| Crea / Modifica`. | Conferma le 3 modalità paritarie (`Genera \| Catalogo WOD \| Crea / Modifica`) nei 3 contesti `standalone`, `planned`, `executed`. *(Dettagli grafici completi: `DA VERIFICARE — testo non presente`)* | Corrisponde ai 3 reali intenti utente oggi separati in `MetconHubModal`. |
| **Inventario attrezzatura** | Non bloccante per `Catalogo WOD` e `Crea / Modifica`; stato inline in `Genera` quando `unspecified` senza fallback silenziosi. | Conferma non-bloccabilità fuori da `Genera` + stato vuoto inline in `Genera` che offre esplicitamente i **3 preset esistenti** e la configurazione personalizzata. | `METCON_INVENTORY_PRESETS` (`src/utils/metconInventory.ts:24-46`) espone già esattamente 3 preset (`bodyweight_only`, `home_gym_essential`, `full_gym`). |
| **Generazione esplicita vs auto-roll** | Non affronta in modo vincolante la rimozione dell'auto-generazione al mount e al cambio `unspecified -> specified`. | Richiede esplicitamente **nessuna generazione automatica alla prima apertura**, pulsanti espliciti `Genera proposta` / `Rigenera proposta`, nessuna sostituzione automatica sui filtri, valutazione separata di `unspecified -> specified`. | `MetconGeneratorModal.tsx:207-260` oggi auto-genera all'apertura se `specified`; righe `404-446` auto-generano su qualsiasi cambio `metconInventory` o `playedVolleyballFriday`. |
| **Preferenze persistenti (D4)** | Propone `irontrack_metcon_ui_prefs_v1` salvando anche filtri di formato, durata, numero movimenti e solo corpo libero (oltre a intensità e livello). | Limita le preferenze persistenti a **3 sole dimensioni di profilo/stile** (`obiettivo di condizionamento`, `livello di sforzo`, `esperienza`) e mantiene `durata`, `formato`, `numero movimenti`, `solo corpo libero` come parametri temporanei. | Oggi nessuna preferenza generatore persiste (`MetconGeneratorModal.tsx:169-177`). `profileId` ha comportamento context-dependent in `planned`/`executed` (`unspecified` vs `standalone_default`). |
| **Ruolo di `RoutineEditorModal`** | Proponeva di incorporare direttamente `MetconWorkspaceContent` (tutte e 3 le tab) dentro la tab Metcon di `RoutineEditorModal`. | Mantiene una **vista sintetica nella tab METCON di `RoutineEditorModal`** con accesso chiaro al `METCON WORKSPACE` canonico, evitando due editor completi e tab annidate. | `RoutineEditorModal.tsx` conta 3.386 righe e ha già 3 tab top-level (`Struttura`, `Metcon / SEAL`, `Cardio & Info`). |
| **Nuovo METCON vuoto** | Menziona "da zero" e modelli rapidi senza esplicitare lo stato iniziale di `DEFAULT_CUSTOMIZER_MOVEMENTS` per circuiti esistenti a 0 movimenti. | Richiede **0 movimenti** su nuovo METCON, template facoltativi, eliminazione totale dei 4 movimenti fittizi iniettati e salvaguardia di un METCON esistente con 0 movimenti. | `MetconCustomizerModal.tsx:231-265, 311-316` inietta i 4 `DEFAULT_CUSTOMIZER_MOVEMENTS` sia per `undefined` sia quando `currentMetcon.movements` è `[]`! |
| **Piano UX-2** | 5 sotto-fasi (`UX-2A`..`UX-2E`): crea insieme tutte e 3 le mode view in `UX-2B`. | 6 sotto-fasi più granulari (`UX-2A`..`UX-2F`): separa `Genera` (`2B`), `Catalogo WOD` (`2C`), `Crea / Modifica` (`2D`), `Contesti` (`2E`), `Consolidamento` (`2F`). | La separazione a 6 fasi riduce il rischio di regressioni sui 36 file di test METCON/UI. |

---

## 4. Decisioni condivise

Entrambe le impostazioni `UX-1`, l'audit `UX-0` e l'analisi del codice convergono in modo solido sui seguenti punti (`CONFERMATA`):

1. **Eliminazione dell'hub intermedio e del nesting fino a 4 modali:** `MetconHubModal` e la cascata `Hub -> Generator -> Customizer -> NavySeal/Inventory` vanno sostituiti da un unico `METCON WORKSPACE` aperto tramite `ModalShell`.
2. **Tre modalità paritarie (`Genera` | `Catalogo WOD` | `Crea / Modifica`) senza gerarchia secondaria:** nessuna sotto-navigazione nascosta dentro "Costruisci".
3. **Separazione dell'inventario dal resto dell'area METCON:** `Catalogo WOD` e `Crea / Modifica` non richiedono inventario; nessun fallback silenzioso quando `availabilityState === 'unspecified'`.
4. **Unico Destination Adapter per le azioni finali:** recupero immediato di **`Salva in scheda`** anche dopo il passaggio `Genera -> Crea / Modifica` (oggi perso in `MetconHubModal.tsx:246-249`) e distinzione netta tra `Avvia subito`, `Salva in scheda`, `Applica alla scheda` e `Applica alla sessione`.
5. **Riutilizzo di `ExercisePickerModal` in `Crea / Modifica`:** rimozione delle `<select>` piatte e del placeholder `"Nuovo esercizio circuito"` in `RoutineEditorModal.tsx:1642`.
6. **Pulizia copy italiana atleta:** eliminazione dei riferimenti obsoleti `9-15'`, `1 Cardio (Cal) + 2/3 Funz.` e delle etichette miste EN/IT, lasciando invariati tutti i valori tipizzati interni e gli enum.
7. **Invarianza totale di Engine, Runtime e Persistenza V2:** nessuna modifica a generatore deterministico, `metconDurationPolicy`, `metconContextAnalyzer`, `metconConstraintBuilder`, `metconHardFilter`, `intervalEngine`, `MetconSection`, `Backup V2` (`BACKUP_SCHEMA_VERSION = 2`), catalogo varianti/WOD e snapshot semantici S1/S2/S3.

---

## 5. Divergenze e loro risoluzione motivata

### 5.1 Workspace unico a 3 modalità paritarie vs 2 aree (`Costruisci [Genera/Manuale]` + `Catalogo WOD`) — `CONFERMATA` / `RACCOMANDATA`

- **Analisi mobile & cognitiva:**
  - *Passaggi su smartphone:* con 3 modalità paritarie ogni intento (`Genera`, `Catalogo WOD`, `Crea / Modifica`) dista **1 tap** dall'apertura del workspace; la divisione in 2 aree aggiunge un selettore secondario dentro `Costruisci` (2 tap + doppio controllo visivo in testata su ~360px).
  - *Spazio verticale:* uno switcher segmentato a 3 voci consuma ~44–48px una sola volta; un doppio livello (Area + Sotto-modalità) sottrae ~90–100px su smartphone sopra lo scroll del contenuto.
  - *Continuità del lavoro:* il passaggio `Genera -> Crea / Modifica` e `Catalogo WOD -> Crea / Modifica` opera sullo stesso stato bozza e sulla stessa barra di destinazione senza cambi di macro-area asimmetrici.
  - *Autonomia del Catalogo WOD:* i 64 WOD (`src/data/navySealWorkouts.ts`, con RX/Scaled, categorie e filtro corpo libero) sono un'intenzione primaria autonoma dell'atleta e non una sub-feature dell'editor manuale.
- **Esito:** nessun motivo tecnico giustifica la divisione in 2 aree. Si conferma il workspace a **3 modalità paritarie**.

### 5.2 Tab METCON di `RoutineEditorModal`: workspace incorporato vs vista sintetica + apertura workspace — `RACCOMANDATA`

- **Perché non incorporare l'intero workspace 3-tab dentro `RoutineEditorModal`:**
  1. `RoutineEditorModal.tsx` ha già 3 tab (`Struttura`, `Metcon / WOD`, `Cardio & Info`): inserirvi un secondo switcher a 3 tab crea **tab annidate**, violando la semplicità richiesta in D1.
  2. `RoutineEditorModal.tsx` è già un file da 3.386 righe; incorporare tutte le viste e i filtri del generatore/catalogo ne aumenterebbe il peso e accoppierebbe la UI della scheda al ciclo di vita del generatore.
- **Soluzione consolidata:** la tab `Metcon / WOD` di `RoutineEditorModal` diventa una **vista sintetica e chiara della routine** (stato presenza Metcon, riepilogo formato/tempi/movimenti, diagnostica/obsolescenza `D3`, eventuali protezioni `INTERVAL`) con accesso diretto al `METCON WORKSPACE` (`contextMode="planned"`), eliminando il vecchio editor parallelo duplicato (bottone `Genera Metcon (9-15')`, `<select>` WOD grezza, input testuale `"Nuovo esercizio circuito"`).

### 5.3 Generazione automatica su passaggio `unspecified -> specified` (D3) — `RACCOMANDATA` / `DA APPROVARE`

- **Comportamento verificato sul codice attuale (`MetconGeneratorModal.tsx:404-446`):**  
  Un `useEffect` osserva `[metconInventory, playedVolleyballFriday]`. Ad **ogni** mutazione di `metconInventory` (incluso da `unspecified` a `specified`) o di `playedVolleyballFriday`, se `availabilityState === 'specified'`, chiama **immediatamente e silenziosamente** `buildStandaloneGenerationFromSnapshot` e committa una nuova proposta.
- **Analisi di coerenza rispetto alla prevedibilità richiesta da D3:**
  - Conservare una generazione automatica su cambio `playedVolleyballFriday` o cambio `specified -> specified` viola direttamente D3 (*"nessuna proposta valida deve essere sostituita senza un'azione esplicita"* e *"modifiche al contesto devono rendere visibile l'obsolescenza"*). Va quindi **rimossa**.
  - Per la sola transizione **`unspecified -> specified`**:
    - **Alternativa 1 (Coerenza rigorosa — `RACCOMANDATA`):** *nessuna* auto-generazione nemmeno quando l'inventario passa da `unspecified` a `specified`. Quando l'utente salva un preset o configura l'inventario dallo stato vuoto inline in `Genera`, lo stato vuoto sparisce, compare la pillola attrezzatura configurata (es. *Palestra completa*) e il pulsante primario **`Genera proposta`** diventa attivo e pronto al tocco. La verifica su `metconInventoryModal.test.tsx:546-565` conferma che il contratto fondamentale di sblocco verifica la **rimozione** del blocco `"Inventario non configurato"` e della CTA `"Configura inventario"` (senza imporre che compaia subito una proposta automatica, sebbene nei test di `MetconGeneratorModal` il mount iniziale oggi generi automaticamente). *Nota:* offrire eventualmente sui 3 preset inline in `Genera` l'azione diretta `Salva attrezzatura` (ed esplicito bottone `Genera proposta` subito sotto) elimina ogni effetto sorpresa, soprattutto se l'utente apre `MetconInventoryModal` solo per impostare gli attrezzi prima di regolare durata o formato!
    - **Alternativa 2 (Eccezione stretta — solo se preferita dall'utente):** auto-generare *esclusivamente* se `draftMetcon === null` (nessuna proposta esistente), `previousInventory.availabilityState === 'unspecified'`, `nextInventory.availabilityState === 'specified'` e l'utente si trova nella tab `Genera`. In tutti gli altri casi (`draftMetcon !== null`, `specified -> specified`, cambio `playedVolleyballFriday`), nessuna rigenerazione automatica ma solo aggiornamento stato / notice `D3`.
  - **Posizione UX-1-R1:** si **raccomanda Alternativa 1** per massima prevedibilità ("il motore propone **quando** l'atleta chiede `Genera proposta`"), lasciando **Alternativa 2** come opzione esplicita in Sezione 14 (`DA APPROVARE`).

### 5.4 Perimetro delle preferenze persistenti (D4) — `RACCOMANDATA` / `DA APPROVARE`

- La Specifica #1 proponeva di salvare in `localStorage` tutti i filtri UI (`formato`, `durata`, `numero esercizi`, `solo corpo libero`, `intensità`, `livello`).
- L'analisi indipendente `UX-1-R1` (§3 D4) propone correttamente di separare:
  - **Preferenze di profilo dell'atleta (persistenti UI-only):** `obiettivo di condizionamento` (`profileId`), `livello di sforzo` (`intensity`), `esperienza` (`userLevel`);
  - **Parametri della seduta corrente (temporanei in memoria workspace):** `durata`, `formato`, `numero di movimenti`, `solo corpo libero`.
- **Motivazione tecnica e di prodotto:** in palestra, durata e formato cambiano ogni giorno in base al tempo rimasto dopo i pesi o alla voglia del momento (ricordare `Solo corpo libero = true` o `EMOM 20'` dal giorno prima causerebbe proposte inattese se l'utente oggi è in palestra completa). Al contrario, *Esperienza*, *Livello di sforzo* e *Obiettivo di condizionamento* rappresentano preferenze stabili dell'atleta.
- **Precisazione tecnica indispensabile su `obiettivo di condizionamento` (`profileId`):** nei contesti `planned` ed `executed`, il valore `undefined` (*"Automatico — guidato dal contesto"*) permette al motore di adattarsi alla seduta corrente (`metconUiOptions.ts:105`). Pertanto nello schema persistente `profileId` deve poter valere `'auto'` (mappato a `undefined` in request) oppure uno dei 5 ID espliciti validati su `CONDITIONING_PROFILE_IDS`, con fallback sicuro a `'auto'` se il valore salvato è assente o invalido.

### 5.5 Granularità piano `UX-2` — `RACCOMANDATA`

- Si adotta la sequenza a **6 sotto-fasi `UX-2A`..`UX-2F`** (§11), preferibile alle 5 sotto-fasi della Specifica #1 perché isola una modalità alla volta (`Genera` -> `Catalogo WOD` -> `Crea / Modifica`) e posticipa l'aggancio ai 3 contesti (`UX-2E`) e la rimozione dei file legacy (`UX-2F`).

---

## 6. Matrice decisionale D1–D7 con raccomandazioni

| ID | Tema | Decisione / Direzione valutata | Classificazione | Evidenze e condizioni tecniche verificate |
|---|---|---|---|---|
| **D1** | **Struttura del workspace** | Unico `METCON WORKSPACE` a **3 modalità paritarie** (`Genera` \| `Catalogo WOD` \| `Crea / Modifica`) nei contesti `standalone`, `planned`, `executed`, senza tab annidate. | **CONFERMATA** (direzione) / **DA APPROVARE** (chiusura finale) | Elimina `MetconHubModal` e lo stack 3–4 modali; tab annidate evitate mantenendo vista sintetica in `RoutineEditorModal`. |
| **D2** | **Inventario attrezzatura** | Richiesto solo per `Genera`; `Catalogo WOD` e `Crea / Modifica` sempre accessibili; nessun fallback silenzioso; stato vuoto inline in `Genera` con i **3 preset esistenti** (`Solo corpo libero`, `Home gym essenziale`, `Palestra completa`) + `Configura inventario`. | **CONFERMATA** / **RACCOMANDATA** | Riusa al 100% `METCON_INVENTORY_PRESETS` e `createMetconInventoryFromPreset` (`src/utils/metconInventory.ts:24-46, 146-163`) + `MetconInventoryModal` senza creare regole nuove. |
| **D3** | **Generazione esplicita e proposta** | Nessuna generazione automatica all'apertura; CTA espliciti `Genera proposta` / `Rigenera proposta`; i filtri marcano obsolescenza (`D3` `role="note"`) e **non** rigenerano mai una proposta valida. Transizione `unspecified -> specified`: raccomandato sblocco senza auto-generazione. | **RACCOMANDATA** / **DA APPROVARE** (scelta finale su `unspecified -> specified`) | Richiede modifica controllata di `MetconGeneratorModal` (righe `207-260, 404-446, 815-833` che oggi auto-generano su mount, `bodyweightOnly`, `metconInventory` e `playedVolleyballFriday`); seed e semantica di `generateRandomMetcon` restano intatti. |
| **D4** | **Preferenze persistenti** | Persistenti (UI-only): `obiettivo di condizionamento`, `livello di sforzo`, `esperienza`. Temporanei: `durata`, `formato`, `n° movimenti`, `solo corpo libero`. Chiave canonica unica `STORAGE_KEYS.METCON_GENERATOR_PREFS = 'irontrack_metcon_generator_prefs_v1'`, esclusa da `Backup V2`, storico e determinismo; lettura difensiva che **non sovrascrive dati corrotti**. | **RACCOMANDATA** / **DA APPROVARE** | `STORAGE_KEYS` attuale (`storagePersistence.ts:1-13`) non contiene la chiave; `BACKUP_SCHEMA_VERSION = 2` (`backupService.ts`) resta intatto; scrittura esclusivamente su azione esplicita dell'utente o commit della preferenza, mai durante `read`. |
| **D5** | **Regola Pallavolo** | Solo indicatore informativo contestuale in `Genera` quando `playedVolleyballFriday === true`, senza secondo toggle; fonte di verità resta `WorkoutContext` / `Schede` (`RoutinesView.tsx:86-105`, `SettingsModal.tsx:244-270`). | **RACCOMANDATA** / **DA APPROVARE** | Verificato in `metconConstraintBuilder.ts:193-202` e `metconHardFilter.ts:544-565`: l'effetto reale nel motore METCON è **l'esclusione dei movimenti ad alto impatto post-affaticamento** (`played_volleyball_friday` -> `excludeHighImpactPostFatigue = true`). Il testo informativo deve riportare esattamente questo effetto senza alterare `metconContextAnalyzer`, `metconConstraintBuilder` o `metconHardFilter`. |
| **D6** | **Selezione esercizi** | Riuso di `ExercisePickerModal` in `Crea / Modifica` (`mode="pick"`) al posto delle vecchie `<select>` e del testo fittizio. | **CONFERMATA** / **RACCOMANDATA** | Verificati tutti i 7 requisiti in `ExercisePickerModal.tsx` e `BottomSheet.tsx`: ricerca live, `FilterChipsBar`, `QuickPicks` (disattivabili o configurabili), esclusione `!isVariantArchived`, banner variante archiviata, `onRequestCreateCustom`, `ModalShell` LIFO + `inert` + `Escape` + focus trap. |
| **D7** | **Nomenclatura UI italiana** | Adozione esatta delle etichette IT raccomandate (§3 D7 della richiesta), mantenendo immutati tutti i valori interni, enum, chiavi e contratti tipizzati; aggiornamento controllato dei test dipendenti dalle stringhe. | **RACCOMANDATA** / **DA APPROVARE** | Mappate tutte le dipendenze test su `9-15'`, `Alternating Station`, `All Movements`, `Controlled/Challenging/Peak`, `Beginner/Intermediate/Advanced`, `Metcon / SEAL` (vedi §12). |

---

## 7. Architettura UX consolidata

### 7.1 Struttura visiva unica del `METCON WORKSPACE`

Il workspace è reso dentro un unico contenitore `ModalShell` (`MetconWorkspaceModal`, `size="lg"`) nei tre contesti (`standalone`, `planned`, `executed`):

```text
+-------------------------------------------------------------------+
| HEADER CONTESTUALE                                                |
|  Titolo contesto (es. "Metcon & WOD" / "Metcon della Scheda") [X] |
|  Sottotitolo sintetico contesto (es. "Allenamento libero")        |
+-------------------------------------------------------------------+
| SWITCHER 3 MODALITA PARITARIE (1 solo livello di navigazione)     |
|  [ Genera ]        [ Catalogo WOD ]        [ Crea / Modifica ]    |
+-------------------------------------------------------------------+
| BODY SCROLLABILE DELLA MODALITA ATTIVA                            |
|  - Barra stato contesto/attrezzatura (in Genera)                  |
|  - Banner protettivi (Execution evidence / INTERVAL / D1 / D3)    |
|  - Contenuto specifico della modalità selezionata                 |
+-------------------------------------------------------------------+
| FOOTER STICKY CONTESTUALE (Destination Adapter)                   |
|  - Stato sintetico bozza corrente (se pronta)                     |
|  - Azioni reali del contesto (vedi Sezione 9)                     |
+-------------------------------------------------------------------+
```

### 7.2 Responsabilità puntuali delle tre modalità

1. **`Genera`:**
   - **Barra stato contesto (compatta):** pill attrezzatura (`Attrezzatura: ...` -> apre `MetconInventoryModal` al Livello +1 su `ModalShell` LIFO); se `playedVolleyballFriday === true`, badge informativo: *"Regola Pallavolo attiva (Venerdì): movimenti ad alto impatto esclusi per affaticamento"*; in `planned`/`executed`, sintesi in 1 riga del lavoro di contesto.
   - **Stato vuoto inventario (`availabilityState === 'unspecified'` e `!bodyweightOnly`):** pannello inline non bloccante che offre direttamente i **3 preset ufficiali** da `METCON_INVENTORY_PRESETS` (`Solo corpo libero`, `Home gym essenziale`, `Palestra completa`) tramite `createMetconInventoryFromPreset` + pulsante `Personalizza attrezzatura` (che apre `MetconInventoryModal`). **Zero regole inventario inventate**.
   - **Parametri essenziali (temporanei):** *Formato* (`Automatico`, `AMRAP`, `For Time`, `EMOM`), *Durata* (chip contestuali da `getContextualDurationQuickOptions` + input libero validato su policy `MCP-3` fino a 35 min), *Numero di movimenti* (`Automatico`, `2`, `3`), *Solo corpo libero* (`bodyweightOnly`).
   - **Sezione collassabile `Opzioni avanzate`:** `MetconGenerationOptionsPanel` con etichette italiane D7 (`Obiettivo di condizionamento`, `Livello di sforzo`, `Esperienza`).
   - **Azione esplicita:** `Genera proposta` (quando nessuna proposta è presente) oppure `Rigenera proposta` (quando esiste già una proposta). I cambi a parametri, inventario o `playedVolleyballFriday` **non rigenerano mai** automaticamente ma attivano lo stato di obsolescenza (`D3`).
   - **Card proposta:** mostra protocollo, durata target / time cap chiaramente qualificata (mai come durata misurata), movimenti con badge unità (`data-prescription-unit`), `MetconGenerationDiagnosticsBanner` (Livello 1 `role="alert"`, Livello 2 `role="note"`, Livello 3 collassato `Dettagli tecnici`) e pulsante ponte **`Modifica questa proposta`** (trasferisce alla tab `Crea / Modifica`).
2. **`Catalogo WOD`:**
   - Nessun requisito inventario.
   - Ricerca testuale, filtro `Solo corpo libero`, tab categoria reali di `navySealWorkouts.ts` (64 WOD), toggle **`RX` / `Scaled`** per card, anteprima movimenti/attrezzatura e due azioni:
     - `Seleziona WOD` -> carica il WOD nella bozza attiva del workspace rendendo subito disponibili le azioni del footer (`Avvia subito`, `Salva in scheda`, `Applica alla scheda`, `Applica alla sessione`);
     - `Modifica questa proposta` / `Carica e modifica` -> carica il WOD nella bozza attiva e apre `Crea / Modifica`.
3. **`Crea / Modifica`:**
   - Nessun mini-generatore duplicato e nessuna `<select>` WOD duplicata.
   - **Nuovo METCON vuoto (`4.4`):** se aperto su nuovo circuito (`draftOrigin === 'new_empty'`), parte con **0 movimenti** e template rapidi facoltativi (*AMRAP 8'*, *EMOM 10'*, ecc.) attivabili solo su clic esplicito; **rimozione completa di `DEFAULT_CUSTOMIZER_MOVEMENTS`**. Se aperto su un METCON esistente con 0 movimenti (`draftOrigin === 'existing'`), preserva `movements: []` senza iniettare nulla.
   - **Movimenti:** pulsante `Aggiungi esercizio` e azione `Sostituisci` aprono `ExercisePickerModal` (`mode="pick"`) collegato a `ExerciseFormModal` via `onRequestCreateCustom`; editing inline di quantità/unità (`Ripetizioni`, `Calorie`, `Metri`, `Secondi` con riconciliazione `durationSec` B3), carico `kg` (`METRIC_LIMITS`), badge non bloccante `Archiviato` se la voce storica lo è.
   - **Protocolli completi:** `AMRAP`, `For Time`, `Giri a tempo` (`rounds_cap`), `EMOM` (intervallo `30–120s`, giri, `A stazioni alternate` / `Tutti i movimenti insieme`), `Tabata` (`20s/10s`, round), `Libero`, e `Intervalli` (`interval` in sola lettura protetta con sanificazione `MCP-3-F`).

### 7.3 Specifiche di dettaglio su D4 (chiave canonica, schema e validazione)

**Chiave canonica proposta (`src/utils/storagePersistence.ts`):**
```ts
METCON_GENERATOR_PREFS: 'irontrack_metcon_generator_prefs_v1'
```

**Schema canonico proposto (`MetconGeneratorUiPreferencesV1`):**
```ts
export type PersistedConditioningProfilePreference =
  | 'auto'
  | ConditioningProfileId;

export interface MetconGeneratorUiPreferencesV1 {
  readonly schemaVersion: 1;
  readonly conditioningGoal: PersistedConditioningProfilePreference;
  readonly effortLevel?: MetconIntensityLevel; // undefined = 'Non specificata'
  readonly experienceLevel: TechnicalComplexityLevel;
}
```

**Contratti difensivi obbligatori (`DA VERIFICARE` in test unitari dedicati in `UX-2F`):**
1. **Lettura non distruttiva:** `loadMetconGeneratorUiPreferences()` legge con `safeGetStorageItem`; se JSON malformato, `schemaVersion !== 1`, tipi invalidi o enum non appartenenti a `CONDITIONING_PROFILE_IDS` / `METCON_INTENSITY_LEVELS` / `TECHNICAL_COMPLEXITY_LEVELS`, **restituisce i default sicuri in memoria e NON chiama `setItem` né `removeItem`** (non sovrascrive né distrugge dati corrotti durante la lettura).
2. **Scrittura esplicita e isolata:** usa `safeSetJson` senza toccare `STORAGE_KEYS.METCON_INVENTORY`, `ROUTINES`, `SESSION_LOGS`, `ACTIVE_SESSION` o `BACKUP_SCHEMA_VERSION = 2`.
3. **Zero ingresso in `Backup V2`, storico o seed:** nessuna modifica a `IronTrackBackupPreferences` (`backupService.ts`), `WorkoutSessionLog`, `MetconResultLog`, `MetconConfig`, `MetconGenerationMetadata` o `metconSeed.ts`.

---

## 8. Modello di stato condiviso e trasferimenti

Lo stato condiviso vive **localmente nella shell `MetconWorkspaceModal`** (nessun nuovo React Context globale necessario).

### 8.1 Struttura stato workspace (`MetconWorkspaceState`) — `RACCOMANDATA`

```ts
export type MetconWorkspaceTab = 'generate' | 'catalog' | 'edit';
export type MetconWorkspaceContextMode = 'standalone' | 'planned' | 'executed';
export type MetconDraftOrigin =
  | 'new_empty'
  | 'existing'
  | 'generated'
  | 'wod_catalog'
  | 'template';

export interface MetconGeneratorFilterDraft {
  readonly durationFilter: MetconDurationFilter;           // 'random' | number
  readonly customDurationInput: string;
  readonly functionalCountFilter: MetconFunctionalCountFilter; // 'random' | 2 | 3
  readonly typeFilter: MetconTypeFilter;                   // 'random' | 'amrap' | 'for_time' | 'emom'
  readonly bodyweightOnlyFilter: boolean;
}

export interface MetconWorkspaceState {
  // Navigazione
  readonly activeTab: MetconWorkspaceTab;
  // Bozza corrente pronta per Anteprima / Modifica / Footer
  readonly draftMetcon: MetconResultLog | null;
  readonly draftOrigin: MetconDraftOrigin;
  // Parametri Genera (temporanei + opzioni avanzate) preservati al cambio tab
  readonly generatorFilters: MetconGeneratorFilterDraft;
  readonly generatorOptions: MetconGenerationUiOptions;
  readonly lastGeneratedResult: GeneratedMetcon | null;
  // Snapshot, diagnostica, invalidazione D1 / obsolescenza D3
  readonly diagnostics: MetconUiDiagnosticsState | null;
  readonly proposalOptionsSnapshot: MetconGenerationOptionsSnapshot | null;
  readonly generationContextSnapshot: MetconWorkspaceContextSnapshot | null; // include inventory, volleyball, lavoro scheda/seduta
  readonly proposalRevision: number;
  readonly generationMetadata: MetconGenerationMetadata | null;
  readonly hasStructuralManualEdits: boolean; // D1 applicato
  // Contesto & protezioni
  readonly initialHadExecutionEvidence: boolean;
}
```

### 8.2 Regole di trasferimento tra modalità

| Da -> A | Regole esatte sullo stato |
|---|---|
| **Apertura Workspace** | Se esiste già un Metcon configurato (`planned` o `executed`) -> `activeTab = 'edit'`, `draftOrigin = 'existing'`, `draftMetcon = clone(existing)`, `lastGeneratedResult = null`. <br>Se non esiste alcun Metcon (`standalone` o nuova scheda/seduta) -> `activeTab = 'generate'`, `draftOrigin = 'new_empty'`, `draftMetcon = null`, **nessuna generazione automatica**. |
| **Cambio tab libero (`Genera` <-> `Catalogo WOD` <-> `Crea / Modifica`)** | Non azzera mai `generatorFilters`, `generatorOptions`, `lastGeneratedResult` né `draftMetcon`. Se l'utente entra in `Crea / Modifica` con `draftMetcon === null` (`new_empty`), l'editor mostra titolo vuoto/opzionale, formato predefinito modificabile e **0 movimenti**. |
| **`Genera` (`Genera proposta` / `Rigenera proposta`)** | In `executed`, se `hasMetconExecutionEvidence(draftMetcon)` è vero richiede prima conferma esplicita (oppure blocca fino a conferma di sostituzione senza perdere l'evidenza per errore). Al successo imposta `draftMetcon = toMetconResultLog(...)`, `draftOrigin = 'generated'`, salva `diagnostics`, `proposalOptionsSnapshot`, `generationContextSnapshot`, `generationMetadata` e incrementa `proposalRevision`. |
| **`Genera` -> `Modifica questa proposta` (tab `Crea / Modifica`)** | Sposta `activeTab = 'edit'` preservando integralmente `draftMetcon`, `diagnostics`, `proposalOptionsSnapshot`, `generationMetadata` e `generatorFilters`. |
| **`Catalogo WOD` (`Seleziona WOD` o `Carica e modifica`)** | Imposta `draftMetcon` (RX o Scaled), `draftOrigin = 'wod_catalog'`, azzera `diagnostics = null`, `proposalOptionsSnapshot = null`, `generationMetadata = null` (non è una proposta generata). Se in `executed` con `hasMetconExecutionEvidence`, chiede conferma prima di sovrascrivere. `Carica e modifica` sposta anche `activeTab = 'edit'`. |
| **Modifica in `Crea / Modifica`** | Applica `hasStructuralMetconMovementChange` / `hasStructuralMetconConfigChange`:<br>• Edit non strutturali (es. titolo, istruzioni/note) **non** invalidano `diagnostics` né `generationMetadata`.<br>• Edit strutturali (movimenti, formato, tempi/giri) attivano **invalidazione D1**: `diagnostics = null`, `proposalOptionsSnapshot = null`, `generationMetadata = null`, `hasStructuralManualEdits = true`, `draftOrigin` resta coerente senza etichettare il risultato manuale come proposta invariata del generatore.<br>• Se `type === 'interval'`: campi strutturali in sola lettura; sanificazione `MCP-3-F` (`prescribedDurationSec` mai copiato in `timeCapSec`, cap non validi -> `undefined`). |
| **Variazione parametri/contesto dopo generazione** | Confronta `proposalOptionsSnapshot` + `generationContextSnapshot` con stato corrente: ogni divergenza attiva `hasStaleGenerationOptions` (`role="note"`, testo `METCON_STALE_OPTIONS_MESSAGE`) **senza mai rigenerare automaticamente**. |

---

## 9. Azioni finali e adapter

Un unico modulo applicativo (`metconWorkspaceAdapter.ts`, puro/applicativo separato dai componenti di presentazione) traduce `MetconWorkspaceState` nell'effetto reale richiesto dal contesto. I componenti UI invocano esclusivamente le callback dell'adapter e non contengono mai logica di creazione sessione o manipolazione routine.

| Contesto | Azioni nel Footer | Condizione di abilitazione | Effetto applicativo reale | Risoluzione criticità attuale |
|---|---|---|---|---|
| **`standalone`** (*Allenati*) | Primario: **`Avvia subito`**<br>Secondario: **`Salva in scheda`** (con scelta scheda esistente) | `draftMetcon !== null` e validazione superata (e per `draftOrigin === 'generated'`, `isPersistableToRoutine` rispettato per `Salva in scheda` — nessuna conversione con fallback silenziosi!) | **`Avvia subito`:** invoca `startMetconWorkout(finalMetcon)` -> crea nuova `WorkoutSessionLog` attiva e naviga ad `Allenati` (`MetconSection`).<br>**`Salva in scheda`:** converte con `toMetconConfig` / builder validato e invoca `applyMetconToRoutine(routineId, config)`. | Risolve definitivamente la perdita P0 di `Salva in scheda` dopo `Genera -> Personalizza` e l'impossibilità di salvare un WOD del Catalogo in una scheda. |
| **`planned`** (*Schede / RoutineEditor*) | Primario: **`Applica alla scheda`**<br>Secondario: **`Annulla`** (più eventuale `Rimuovi` in vista sintetica della scheda) | `draftMetcon !== null` e valido per `MetconConfig` (incluso blocco su `INTERVAL` invalido come in `RoutineEditorModal`) | Converte `draftMetcon` nel `MetconConfig` + metadati `D1/D3` della bozza `editedRoutine` dentro `RoutineEditorModal` (il salvataggio definitivo su storage resta governato da `Salva Modifiche` di `RoutineEditorModal`). | Mantiene intatto il comportamento di annullamento/salvataggio transazionale di `RoutineEditorModal`. |
| **`executed`** (*Allenamento attivo*) | Primario: **`Applica alla sessione`**<br>Secondario: **`Annulla`** | `draftMetcon !== null` e valido (`INTERVAL` valido se `interval`) | Invoca `handleApplyCustomMetcon(finalMetcon)` su `ActiveWorkoutView`: aggiorna `activeSession.metconLog` preservando `elapsedTimeSec`, `roundsCompleted`, `partialReps`, `sensations`, `completionRecord`, `intervalState` (quando applicabile) e `resolveMetconExecutionStatus`. | Evita che una modifica alla sessione attiva avvii una seconda sessione separata o azzeri i progressi già registrati. |

---

## 10. Ruolo di `RoutineEditorModal` e `RoutineCreatorModal`

### 10.1 `RoutineEditorModal` (Tab `Metcon / WOD`) — `RACCOMANDATA`

- **Ruolo target:** la tab `Metcon / WOD` di `RoutineEditorModal` **non** ospita un editor completo duplicato né il 3-tab annidato del workspace. Diventa una **vista sintetica + lanciatore canonico** verso `MetconWorkspaceModal` (`contextMode="planned"`).
- **Cosa resta nella tab `Metcon / WOD` di `RoutineEditorModal`:**
  1. **Stato sintetico corrente:** se `editedRoutine.metcon` è assente, empty state pulito con CTA primaria **`Apri Workspace Metcon / WOD`**; se presente, card riassuntiva con titolo, badge formato (`AMRAP`, `For Time`, `EMOM`, `Tabata`, `Giri a tempo`, `Libero`, `Intervalli`), durata/giri, lista compatta dei movimenti (sola lettura sintetica), stato `INTERVAL` se applicabile, `MetconGenerationDiagnosticsBanner` (`testIdPrefix="routine-metcon"` + notice `D3` `hasStaleGenerationOptions` se cambiano gli esercizi della scheda o `playedVolleyballFriday`!).
  2. **Azioni sulla card sintetica:** **`Modifica nel Workspace Metcon`** (apre `MetconWorkspaceModal` su `Crea / Modifica` con il Metcon corrente precaricato e il contesto `planned` della scheda) e **`Rimuovi Metcon dalla scheda`** (pulisce `editedRoutine.metcon`, diagnostica e snapshot senza auto-generare nulla).
- **Controlli rapidi esistenti valutati (da rimuovere in `UX-2E`/`UX-2F` dopo migrazione test):**
  - `handleToggleMetcon(true)` con auto-generazione silenziosa (`RoutineEditorModal.tsx:1457-1460`) -> **da rimuovere** (sostituito dall'apertura esplicita del workspace o rimozione).
  - Bottone `Genera Metcon (9-15')` (`2440`) e mini-pannello generazione senza filtri durata/tipo -> **duplicati, da rimuovere** una volta integrato il workspace.
  - `<select>` WOD grezza `Seleziona WOD CrossFit o Navy SEAL` (`2529-2563`) -> **copia impoverita, da rimuovere** dopo `UX-2C`/`UX-2E`.
  - Bottone `Aggiungi` che inserisce `"Nuovo esercizio circuito"` + editor righe inline senza campo `Distanza (m)` (`1630-1654, 3063-3109`) -> **da rimuovere** in favore di `Crea / Modifica` + `ExercisePickerModal`.
- **Verifica di copertura test prima della rimozione:** i file `routineEditorMetconContextLifecycleB4.test.tsx`, `metconUiIntegrationM42.test.tsx` e `metconInventoryModal.test.tsx` interagiscono con questi controlli oggi: vanno prima aggiornati su `UX-2E`/`UX-2F` mantenendo gli invarianti `D1`, `D3` e `routine-metcon-*` sul `RoutineEditorModal` + `MetconWorkspaceModal`.

### 10.2 `RoutineCreatorModal` e `RoutinesView` — `CONFERMATA` / `RACCOMANDATA`

- Verificato in `RoutinesView.tsx:290-308` e `RoutineCreatorModal.tsx:167-170, 333`:
  1. Quando si crea una scheda con `blankMode === 'metcon_only'`, `RoutineEditorModal` deve ricevere **`initialTab="metcon"`** (oggi apre sempre su `'structure'`).
  2. `RoutineCreatorModal.tsx` usa ancora `<div className="fixed inset-0 z-50">` manuale anziché `ModalShell`: va migrato a `ModalShell` per uniformità di focus trap, `inert` e stack `Escape` LIFO.

---

## 11. Piano di migrazione `UX-2A`–`UX-2F`

Ogni sotto-fase è **autonoma, verificabile e reversibile**. Nessuna sotto-fase modifica il motore METCON, il catalogo varianti/WOD, `intervalEngine.ts`, `MetconSection.tsx` (runtime esecuzione), `Backup V2` o i tipi/schemi di dominio.

### `UX-2A` — Fondazioni pure, tipi UI, stato e adapter (senza modifiche visive né al motore)

- **Obiettivo:** costruire lo scheletro puro e tipizzato del workspace e mettere al sicuro gli helper esportati dai componenti legacy.
- **File candidati:**
  - `CREARE` `src/utils/metconContextLifecycle.ts` (estrazione funzioni pure `createRoutineMetconContextSnapshot`, `areRoutineMetconContextSnapshotsEqual`, `hasStructuralMetconMovementChange`, `hasStructuralMetconConfigChange`, `computeNextRoutineMetconForTypeChange`, `hasStructuralMovementChange`, `hasMetconExecutionEvidence`, sanificazione `INTERVAL` `MCP-3-F`);
  - `CREARE` `src/utils/metconWorkspaceState.ts` (stato `MetconWorkspaceState`, reducer/transizioni pure D1/D3 e `new_empty` vs `existing`);
  - `CREARE` `src/utils/metconWorkspaceAdapter.ts` (interfacce/funzioni applicative per `standalone`, `planned`, `executed`, recupero `Salva in scheda`);
  - `MODIFICARE` `src/components/RoutineEditorModal.tsx` e `src/components/MetconCustomizerModal.tsx` **solo** per re-esportare gli helper estratti in modo trasparente (`compat re-exports`).
- **File esclusi:** tutto il motore (`metconGenerator.ts`, `metconProfiles.ts`, `metconDurationPolicy.ts`, `metconContextAnalyzer.ts`, `metconConstraintBuilder.ts`, `metconHardFilter.ts`, `intervalEngine.ts`), `MetconSection.tsx`, `backupService.ts`, `storagePersistence.ts`, `src/types/*`.
- **Dipendenze:** nessuna modifica comportamentale visibile; approvazione piano `UX-2`.
- **Test da eseguire:** nuova suite unitaria pura su `metconWorkspaceState` + `metconContextLifecycle` + `npx tsc --noEmit` + suite esistenti `routineEditorMetconContextLifecycleB4`, `metconHubCustomizerLifecycleB3`, `mcp3fIntervalTemporalCleanup`.
- **Criteri di accettazione:** zero import React nei nuovi moduli puri; tutti i test esistenti invariati e verdi.
- **Condizione di STOP:** se emergono discrepanze nei tipi persistenti (`MetconConfig`, `MetconResultLog`) fermarsi prima di alterare `src/types/workout.ts`.
- **Rollback:** rimozione dei 3 nuovi file `src/utils/metcon*.ts` e ripristino definizioni inline dai re-export.

### `UX-2B` — Modalità `Genera` (nuova UI controllata dentro la nuova shell)

- **Obiettivo:** implementare `MetconWorkspaceModal` / `MetconWorkspaceContent` con la prima tab `Genera` completa e conforme a D2, D3, D5, D7.
- **File candidati:**
  - `CREARE` `src/components/MetconWorkspaceModal.tsx` (wrapper `ModalShell` + header + switcher 3 tab + footer adapter);
  - `CREARE` `src/components/MetconWorkspaceContent.tsx`;
  - `CREARE` `src/components/MetconGenerateModeView.tsx` (parametri essenziali temporanei, `Opzioni avanzate` con `MetconGenerationOptionsPanel`, stato inline inventario `unspecified` con i 3 preset da `METCON_INVENTORY_PRESETS`, indicatore informativo Regola Pallavolo D5, card proposta + `Genera proposta` / `Rigenera proposta` espliciti, nessuna auto-generazione, `MetconGenerationDiagnosticsBanner`).
- **File esclusi:** `App.tsx`, `RoutineEditorModal.tsx`, `ActiveWorkoutView.tsx`, `MetconHubModal.tsx`, `MetconGeneratorModal.tsx`, motore METCON.
- **Dipendenze:** `UX-2A` completata; approvazione D2, D3, D5.
- **Test da eseguire:** nuova suite `metconWorkspaceGenerate.test.tsx` (mount senza auto-generazione, `unspecified` inline 3 preset, D3 `role="note"` su cambio parametri/contesto senza rigenerazione automatica, Pallavolo informativa D5, `data-prescription-unit`, `ModalShell` LIFO con `MetconInventoryModal`, `min-h-[44px]`).
- **Criteri di accettazione:** 100% pass su nuova suite + zero regressioni sui test esistenti.
- **Condizione di STOP:** `Genera` non deve essere ancora collegato ai vecchi punti di ingresso né montato dentro vecchie modali.
- **Rollback:** rimozione dei 3 file `MetconWorkspace*.tsx`.

### `UX-2C` — Modalità `Catalogo WOD`

- **Obiettivo:** implementare `MetconWodCatalogModeView` nella seconda tab del workspace riutilizzando i 64 WOD di `navySealWorkouts.ts` con ricerca, filtri, `RX / Scaled` e trasferimento verso bozza / `Crea / Modifica`.
- **File candidati:**
  - `CREARE` `src/components/MetconWodCatalogModeView.tsx` (logica di ricerca/filtri/RX-Scaled derivata da `NavySealWodsModal`, senza blocco inventario e senza `ModalShell` propria);
  - `MODIFICARE` `src/components/MetconWorkspaceContent.tsx` (abilita tab `Catalogo WOD` e handoff verso `Crea / Modifica`).
- **File esclusi:** `src/data/navySealWorkouts.ts`, `NavySealWodsModal.tsx` (eliminazione rinviata a `UX-2F`), `RoutineEditorModal.tsx`, `MetconCustomizerModal.tsx`.
- **Dipendenze:** `UX-2B` completata.
- **Test da eseguire:** nuova suite `metconWorkspaceCatalog.test.tsx` (64 WOD senza inventario, ricerca/filtri/RX-Scaled, `Seleziona WOD`, `Modifica questa proposta` verso tab 3, protezione `executed` se `hasMetconExecutionEvidence`).
- **Criteri di accettazione:** nessuna copia impoverita; catalogo accessibile anche con inventario `unspecified`.
- **Condizione di STOP:** non rimuovere `NavySealWodsModal.tsx` finché i vecchi caller non siano migrati in `UX-2E`.
- **Rollback:** rimozione `MetconWodCatalogModeView.tsx` e ripristino placeholder tab 2.

### `UX-2D` — Modalità `Crea / Modifica`

- **Obiettivo:** implementare `MetconEditorModeView` nella terza tab con creazione realmente vuota (`4.4`), template facoltativi, `ExercisePickerModal` (`D6`), protocolli completi, protezioni `INTERVAL` (`MCP-3-F`) ed evidenze esecuzione.
- **File candidati:**
  - `CREARE` `src/components/MetconEditorModeView.tsx`;
  - `MODIFICARE` `src/components/MetconWorkspaceContent.tsx` (integrazione completa tab `Crea / Modifica` + trasferimenti D1 da `Genera` e `Catalogo WOD` + apertura `ExercisePickerModal` -> `ExerciseFormModal` su stack `ModalShell` LIFO).
- **File esclusi:** `MetconCustomizerModal.tsx` (rimosso in `UX-2F`), `MetconSection.tsx` (runtime timer), motore METCON.
- **Dipendenze:** `UX-2C` completata; approvazione D6 (`ExercisePickerModal`) e regola `4.4` (0 movimenti su nuovo METCON).
- **Test da eseguire:** nuova suite `metconWorkspaceEditor.test.tsx` che verifica: nuovo vuoto a 0 movimenti, esistente con 0 movimenti preservato vuoto, `ExercisePickerModal` (ricerca, archiviati esclusi, archiviati esistenti leggibili con badge `Archiviato`, `ExerciseFormModal` stack LIFO), `distanceMeters` vs `caloriesKcal` vs `durationSec` (`B3` & `c81c`), `INTERVAL` readonly e sanificazione `MCP-3-F` (`prescribedDurationSec` mai in `timeCapSec`), D1 invalidazione diagnostica su cambio strutturale.
- **Criteri di accettazione:** parità funzionale totale (e superiore per `ExercisePickerModal` + 0 movimenti default) rispetto a `MetconCustomizerModal`, senza duplicazioni generatore/WOD.
- **Condizione di STOP:** se l'integrazione `ExercisePickerModal` evidenzia un conflitto di focus trap o `inert` con `ModalShell`, risolvere prima di passare a `UX-2E`.
- **Rollback:** rimozione `MetconEditorModeView.tsx`.

### `UX-2E` — Integrazione dei tre contesti (`Allenati`, `Schede`, `Allenamento attivo`)

- **Obiettivo:** collegare `MetconWorkspaceModal` come percorso canonico da tutti i contesti reali, preservando al 100% i flussi di salvataggio, sessione attiva e vista sintetica di `RoutineEditorModal`.
- **File candidati:**
  - `MODIFICARE` `src/App.tsx` (card *Allenati* apre direttamente `MetconWorkspaceModal` `standalone` invece di `MetconHubModal`);
  - `MODIFICARE` `src/components/ActiveWorkoutView.tsx` (usa `MetconWorkspaceModal` `executed` invece di `MetconCustomizerModal`, mantenendo `handleApplyCustomMetcon` e protezioni live);
  - `MODIFICARE` `src/components/RoutineEditorModal.tsx` (tab `Metcon / WOD`: vista sintetica + apertura `MetconWorkspaceModal` `planned`, aggiunta prop `initialTab`, mantenimento diagnostica `routine-metcon` e notice `D3`);
  - `MODIFICARE` `src/components/RoutineCreatorModal.tsx` & `src/components/RoutinesView.tsx` (`RoutineCreatorModal` su `ModalShell`; `metcon_only` passa `initialTab="metcon"`).
- **File esclusi:** motore METCON, `MetconSection.tsx` (logica timer/completamento), `WorkoutContext.tsx` (contratti `startMetconWorkout` / `applyMetconToRoutine`), `backupService.ts`.
- **Dipendenze:** `UX-2B`, `UX-2C`, `UX-2D` completate e verificate.
- **Test da eseguire:** aggiornamento controllato e verde 100% di `metconGeneratorModal.test.tsx`, `metconGeneratorLifecycleB2.test.tsx`, `metconHubCustomizerLifecycleB3.test.tsx`, `routineEditorMetconContextLifecycleB4.test.tsx`, `metconInventoryModal.test.tsx`, `metconExecutedContextUi.test.tsx`, `mcp3fIntervalTemporalCleanup.test.tsx`, `u4cMetconConsolidation.test.tsx`, `u1b1AccessibilityAndModalLifecycle.test.tsx`.
- **Criteri di accettazione:** zero nesting multi-modale METCON in tutta l'app; `Salva in scheda` attivo dopo `Genera -> Modifica` e dopo `Catalogo WOD`; nessuna regressione su esecuzione attiva e routine salvate.
- **Condizione di STOP:** se anche un solo test di `mcp3fIntervalTemporalCleanup`, `metconExecutedContextUi` o `u1b1AccessibilityAndModalLifecycle` fallisce o perde invarianti, fermarsi e correggere prima di `UX-2F`.
- **Rollback:** ripristino dei 4 punti di chiamata sui componenti legacy ancora presenti su disco fino a `UX-2F`.

### `UX-2F` — Consolidamento (nomenclatura D7, preferenze D4, rimozione modali vecchie, QA finale)

- **Obiettivo:** completare l'allineamento lessicale definitivo D7, introdurre la persistenza UI-only delle preferenze D4 (se approvata), rimuovere le 4 modali obsolete e i re-export temporanei solo dopo aver verificato l'assenza di qualsiasi importatore residuo.
- **File candidati:**
  - `MODIFICARE` `src/utils/metconUiOptions.ts` (etichette D7: `Obiettivo di condizionamento`, `Livello di sforzo`, `Esperienza`, italiano completo su opzioni);
  - `MODIFICARE` `src/App.tsx`, `src/components/MetconSection.tsx` (solo testo riga `1464`: `'A stazioni alternate'` / `'Tutti i movimenti insieme'`);
  - *(solo se D4 approvata)* `MODIFICARE` `src/utils/storagePersistence.ts` (aggiunta `STORAGE_KEYS.METCON_GENERATOR_PREFS`) e `CREARE` `src/utils/metconUiPreferences.ts` + test unitari su lettura difensiva/corruzione;
  - `ELIMINARE` `MetconHubModal.tsx`, `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `NavySealWodsModal.tsx` (previo `grep` su `src/` che dimostri zero importatori) e pulizia re-export legacy verso `metconContextLifecycle.ts`;
  - `MODIFICARE` eventuali test residui su stringhe D7 (`metconUiIntegrationM42.test.tsx`, `metconGeneratorDeterminism.test.ts`, ecc.).
- **File esclusi:** motore METCON, `backupService.ts`, tipi di dominio, `intervalEngine.ts`, catalogo WOD/varianti, log storici.
- **Dipendenze:** `UX-2E` accettata e stabile; approvazione definitiva D4 e D7.
- **Test da eseguire:** `npx tsc --noEmit`, lint reale (`npm run lint`), **intera suite Vitest**, `npm run build` + verifica PWA, e checklist manuale su browser/smartphone reale (360px).
- **Criteri di accettazione:** zero riferimenti a `9-15'`, zero stringhe miste EN/IT nei controlli target, zero file morti o import rotti, build e suite completa verdi.
- **Condizione di STOP:** se `grep` trova importatori di test o moduli verso una delle vecchie modali o un export legacy, aggiornare prima gli importatori; non eliminare mai un modulo ancora importato.
- **Rollback:** ripristino dai file rimossi / re-export git.

---

## 12. Matrice di protezione dei contratti esistenti

| Contratto / Invariante non negoziabile | Stato attuale verificato | File/Moduli intoccabili | Garanzia nel piano consolidato (`UX-2A`–`UX-2F`) |
|---|---|---|---|
| **Limite MCP-3 (35 min / 2100s)** sul solo blocco METCON | `metconDurationPolicy.ts:216`, `metconGenerator.ts` | `metconDurationPolicy.ts`, `metconGenerator.ts` | Nessuna modifica al motore né alle soglie di policy temporale; input libero in `Genera` validato con gli stessi helper esistenti. |
| **Semantica `durationSec` (`M.4.3.4-B3`)** | Riconciliazione su cambio `repsOrDist`, validazione finita/positiva | Motore + `metconTiming.ts`, persistenza B3 | `MetconEditorModeView` riusa esattamente gli helper di riconciliazione e validazione già consolidati in B3 (non si riapre B3). |
| **Blocco `G-01` (11 varianti conditional)** e policy `B1B`/`B1C` | `metconHardFilter.ts`, `metconConstraintBuilder.ts` | `metconHardFilter.ts`, `metconConstraintBuilder.ts`, `metconSpaceGenerator.ts` | Il workspace invoca esclusivamente `generateRandomMetcon` senza mai bypassare gli hard constraint. |
| **Snapshot-First (`S1-R`, `S1-U`, `S2`, `S3`)** | `metconSemanticSnapshot.ts`, `metconContextAnalyzer.ts` | `metconSemanticSnapshot.ts`, `metconContextAnalyzer.ts` | Invariato l'aggiornamento snapshot sugli edit movimento e vietata ogni reinterpretazione retroattiva dei record storici. |
| **Protezioni `INTERVAL` (`MCP-3-F` F-01/F-02/F-03)** | `mcp3fIntervalTemporalCleanup.test.tsx` (750 righe) | `intervalEngine.ts`, tipi `MetconIntervalSequenceSpec` | Movimenti/stazioni `interval` restano in sola lettura in `Crea / Modifica`; `prescribedDurationSec` non viene MAI copiato in `timeCapSec`; cap invalidi sanificati a `undefined`. |
| **Runtime `MetconSection` + `intervalState` + `completionRecord`** | `MetconSection.tsx` (2.169 righe) | Tutto il runtime di `MetconSection.tsx` (salvo 1 stringa `Alternating Station`/`All Movements` a riga 1464 in `UX-2F`) | Nessuna alterazione a timer, `elapsed`, `rounds`, `sensations`, `completionRecord`, `intervalState`, `resolveMetconExecutionStatus`. |
| **`hasMetconExecutionEvidence`** | `MetconCustomizerModal.tsx:143-180` | Estratto intatto in `metconContextLifecycle.ts` | In `executed`, impedisce sostituzioni silenziose da `Genera` o `Catalogo WOD` senza esplicita azione/reset dell'atleta. |
| **Invalidazione diagnostica `D1` & obsolescenza `D3`** | `MetconGenerationDiagnosticsBanner` (`testIdPrefix`), `role="note"` | `MetconGenerationOptionsPanel.tsx`, `MetconDiagnosticsDetailsPanel.tsx` | Banner e `data-testid` diagnostici (`*-generation-diagnostics`, `*-stale-options-notice`, `data-profile-source`, `data-prescription-unit`) preservati integralmente. |
| **`Backup V2` & compatibilità legacy** | `BACKUP_SCHEMA_VERSION = 2` (`backupService.ts`), `STORAGE_KEYS` | `backupService.ts`, schemi `WorkoutRoutine` / `WorkoutSessionLog` | Preferenze UI `D4` salvate in chiave separata ed escluse da `Backup V2`; record legacy senza `durationSec` preservati. |
| **Accessibilità `ModalShell`, LIFO, `Escape`, focus trap, scroll lock** | `ModalShell.tsx`, `BottomSheet.tsx` | `ModalShell.tsx`, `modalStack.ts`, `BottomSheet.tsx` | `MetconWorkspaceModal` e `RoutineCreatorModal` usano `ModalShell`; `ExercisePickerModal` (`BottomSheet`) e `MetconInventoryModal` (`BottomSheet`) si impilano correttamente in LIFO. |

---

## 13. Rischi tecnici e condizioni di STOP

Copertura dei **10 rischi tecnici specifici** identificati in §7 del mandato:

| # | Rischio tecnico | Analisi & Mitigazione nel piano | Condizione di STOP |
|---|---|---|---|
| **1** | **Compatibilità tra vecchie modali e nuova shell durante la migrazione** | In `UX-2B`–`UX-2D` la nuova shell viene costruita e testata isolatamente senza scollegare le vecchie modali; il cutover avviene contesto per contesto in `UX-2E`. | Se emerge accoppiamento nascosto tra provider/stato che richiede di alterare tipi condivisi in `src/types/*`, fermarsi e rivedere l'adapter. |
| **2** | **Rischio di mantenere temporaneamente una gerarchia di modali che si intende eliminare** | **Vietato** aprire `MetconWorkspaceModal` dall'interno di `MetconHubModal` o `MetconCustomizerModal`. La nuova shell sostituisce direttamente il punto di ingresso (`App`, `ActiveWorkoutView`, `RoutineEditorModal`). | Fermarsi se un flusso temporaneo porta `getActiveModalStack().length > 3` (oltre Workspace + Picker + Form custom). |
| **3** | **Duplicazione dello stato tra shell e vecchi componenti** | Nessun vecchio componente viene montato dentro il nuovo workspace: `MetconGenerateModeView`, `MetconWodCatalogModeView` e `MetconEditorModeView` leggono un solo `MetconWorkspaceState` controllato. | Fermarsi se uno stato locale di sotto-vista duplica o diverge da `draftMetcon` / `proposalOptionsSnapshot`. |
| **4** | **Preservazione degli export puri attualmente importati dai test** | `UX-2A` estrae le 7 funzioni/tipi puri (`RoutineEditorModal`, `MetconCustomizerModal`, `MetconGeneratorModal`) in `metconContextLifecycle.ts` lasciando re-export nei vecchi file fino al completamento di `UX-2F`. | Vietato rimuovere re-export o vecchie modali in `UX-2F` finché `grep` mostra importatori attivi nei sorgenti o nei test. |
| **5** | **Trasferimento completo dei dati tra modalità** | `MetconWorkspaceState` mantiene unitariamente `draftMetcon`, `diagnostics`, `proposalOptionsSnapshot`, `generationMetadata`, `generatorFilters`, `draftOrigin` e `durationSec`/`intervalSequence`. | Fermarsi se la transizione `Genera -> Modifica` o `Catalogo -> Modifica` perde `variantId`, `semanticSnapshot`, `durationSec` o `intervalSequence`. |
| **6** | **Gestione delle proposte obsolete senza rigenerazioni inattese** | Rimozione degli `useEffect` di auto-reroll presenti in `MetconGeneratorModal.tsx:404-446` e `815-833`; sola marcatura `D3` (`role="note"`). | Fermarsi se qualsiasi modifica di filtro o contesto innesca `generateRandomMetcon` senza click esplicito su `Genera`/`Rigenera`. |
| **7** | **Compatibilità di `ExercisePickerModal` con lo stack delle modali** | Verificato che `ExercisePickerModal` usa `BottomSheet` -> `ModalShell` (`inert` + `Escape` LIFO + focus trap). Resta aperto il flusso verso `ExerciseFormModal` (`onRequestCreateCustom`). | Verificare esplicitamente in `UX-2D` un test di stack LIFO `MetconWorkspaceModal -> ExercisePickerModal -> ExerciseFormModal` (`stack = 3`, `Escape` in ordine inverso, focus ripristinato). |
| **8** | **Differenza tra contesto pianificato ed eseguito** | Adapter separati costruiscono i due payload per `analyzeMetconContext` (`mode: 'planned'` su `WorkoutRoutine`, `mode: 'executed'` su `WorkoutSessionLog`), distinguendo set completati da pianificati. | Fermarsi se in `executed` un set non completato viene passato come completato o viceversa. |
| **9** | **Gestione delle sessioni già avviate (`executed`)** | `hasMetconExecutionEvidence` protegge timer, round, ripetizioni parziali, `elapsed`, `sensations`, `completionRecord` e `intervalState` da sovrascritture silenziose su cambio tab o click su `Genera`/`Catalogo`. | Fermarsi se l'applicazione o la sostituzione di un WOD in seduta avviata azzera `elapsedTimeSec`, `roundsCompleted` o `intervalState` senza conferma. |
| **10** | **Rischio di introdurre un componente monolitico ("nuovo God Modal")** | Decomposizione netta in: `MetconWorkspaceModal` (cornice + adapter footer), `MetconWorkspaceContent` (switcher/tab orchestration), 3 mode view dedicate (`Generate`, `WodCatalog`, `Editor`) + logica pura fuori da React in `metconWorkspaceState.ts` e `metconContextLifecycle.ts`. | Fermarsi se un singolo componente UI supera soglie di leggibilità/responsabilità mescolando logica di dominio o gestione di più modalità insieme. |

---

## 14. Decisioni che richiedono ancora l'approvazione dell'utente

Prima di autorizzare **`UX-2A`**, si sottopongono all'approvazione esplicita dell'utente i seguenti **8 punti decisionali**:

| ID | Decisione da approvare (`DA APPROVARE`) | Opzione Raccomandata | Alternative |
|---|---|---|---|
| **A1 (D1)** | Confermare la struttura a **3 modalità paritarie** (`Genera` \| `Catalogo WOD` \| `Crea / Modifica`) nei 3 contesti (`standalone`, `planned`, `executed`). | **3 modalità paritarie** (con vista sintetica + apertura workspace in `RoutineEditorModal`). | 2 macro-aree (*Costruisci [Genera/Manuale]* + *Catalogo*) o workspace inline dentro `RoutineEditorModal`. |
| **A2 (D2)** | Confermare che l'inventario serve solo a `Genera`, con stato vuoto inline in `Genera` che espone i **3 preset ufficiali** + `Configura inventario` (nessun fallback silenzioso). | **Confermata così com'è**. | — |
| **A3 (D3)** | Confermare **nessuna generazione automatica** all'apertura e comportamento per il **solo passaggio `unspecified -> specified`**: | **Opzione A (Raccomandata):** nessuna auto-generazione nemmeno su `unspecified -> specified`; sblocca lo stato inline e mostra `Genera proposta` pronto al clic. | **Opzione B:** auto-generare una sola volta esclusivamente quando `draftMetcon === null` e l'inventario passa da `unspecified` a `specified` dentro `Genera`. |
| **A4 (D4)** | Confermare la persistenza UI-only su **`irontrack_metcon_generator_prefs_v1`** per le **sole 3 preferenze stabili** (`obiettivo di condizionamento`, `livello di sforzo`, `esperienza`), escludendo `Backup V2` e storico, e mantenendo temporanei `durata`, `formato`, `n° movimenti`, `solo corpo libero`. | **Opzione A (Raccomandata):** introdurre chiave UI-only in `UX-2F` con lettura difensiva non distruttiva. | **Opzione B:** non introdurre alcuna persistenza per i parametri del generatore in questa fase UX-2. |
| **A5 (D5)** | Confermare la Regola Pallavolo in `Genera` come **solo indicatore informativo contestuale** (*"movimenti ad alto impatto esclusi per affaticamento"* quando attiva, senza secondo toggle). | **Solo indicatore informativo** (toggle resta in `Schede`). | Aggiungere un secondo toggle sincronizzato con `WorkoutContext` dentro `Genera`. |
| **A6 (D6)** | Confermare il riuso di **`ExercisePickerModal`** in `Crea / Modifica` (con supporto creazione custom `ExerciseFormModal`). | **Riusare `ExercisePickerModal`**. | Mantenere selettore inline semplificato. |
| **A7 (D7)** | Confermare le etichette italiane D7 (`Genera`, `Catalogo WOD`, `Crea / Modifica`, `Metcon / WOD`, `Genera proposta`, `Rigenera proposta`, `Modifica questa proposta`, `Obiettivo di condizionamento`, `Livello di sforzo`, `Esperienza`, `A stazioni alternate`, `Tutti i movimenti insieme`) e l'aggiornamento dei test dipendenti dalle vecchie stringhe. | **Confermare traduzione UI completa + aggiornamento test** (valori interni e tipi invariati). | — |
| **A8 (§4.4 & §5)** | Confermare: (1) nuovo METCON realmente vuoto (**0 movimenti** + rimozione `DEFAULT_CUSTOMIZER_MOVEMENTS`); (2) avvio della sequenza **`UX-2A` -> `UX-2F`** autorizzando *solo* `UX-2A` al prossimo turno dopo approvazione. | **Confermare 0 movimenti + sequenza `UX-2A`–`UX-2F`**. | — |

---

## 15. Raccomandazione finale sull'ordine di esecuzione e verdetto di readiness

### 15.1 Ordine di esecuzione raccomandato

Procedere rigorosamente in **6 sotto-fasi sequenziali**, con **punto di revisione e approvazione utente tra una sotto-fase e la successiva**:

1. **`UX-2A` (Fondazioni pure):** estrazione helper puri + stato/adapter senza cambiare UI né rompere test.
2. **`UX-2B` (Genera):** costruzione shell workspace + prima tab `Genera` con inventario inline, D3 esplicito, Pallavolo informativa.
3. **`UX-2C` (Catalogo WOD):** costruzione tab `Catalogo WOD` con ricerca, filtri e `RX / Scaled`.
4. **`UX-2D` (Crea / Modifica):** costruzione tab `Crea / Modifica` da vuoto (0 movimenti), `ExercisePickerModal`, protezioni `INTERVAL` ed esecuzione.
5. **`UX-2E` (Integrazione contesti):** collegamento controllato da `Allenati`, `Schede` (`RoutineEditorModal` vista sintetica + `RoutineCreatorModal` `metcon_only` / `ModalShell`) e `Allenamento attivo`, con migrazione dei test di integrazione.
6. **`UX-2F` (Consolidamento):** nomenclatura finale D7, eventuale persistenza D4 se approvata, rimozione delle 4 modali obsolete e dei re-export legacy, QA completo (`tsc`, `lint`, intera suite Vitest, build PWA e verifica manuale mobile).

### 15.2 Verdetto di readiness

**VERDETTO: `READY FOR USER APPROVAL -> UX-2A`**

L'architettura consolidata, i contratti da proteggere, la mappa dei test impattati e il piano `UX-2A`–`UX-2F` sono completamente definiti e verificati sul codice reale di `/app/applet`.  
**Nessuna modifica è stata eseguita e nessuna sotto-fase di `UX-2` è avviata.** Si attende la decisione esplicita dell'utente sui punti `A1`–`A8` (Sezione 14) prima di autorizzare `UX-2A`.

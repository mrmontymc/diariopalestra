# UX-0 — METCON UX/UI Current-State Audit

**Progetto:** IronTrack  
**Fase:** `UX-0 — METCON UX/UI Current-State Audit`  
**Modalità:** `STRICT READ-ONLY — NO IMPLEMENTATION`  
**Data:** 29 dicembre 2026  
**Workspace verificato:** `/app/applet`  
**Stato:** Documento di audit e architettura UX (nessuna modifica a codice, test, tipi, configurazioni o persistenza).

---

## 1. Executive summary

L'area METCON di IronTrack dispone di un motore di programmazione deterministico avanzato (`metconGenerator.ts`, `metconDurationPolicy.ts`, `metconContextAnalyzer.ts`, `intervalEngine.ts`) e di un buon esecutore live in allenamento (`MetconSection.tsx`), ma **l'esperienza utente di accesso, scelta, configurazione e modifica risulta frammentata, ridondante e cognitivamente pesante per chi si allena in palestra da smartphone**.

Dall'analisi completa del codice reale emergono cinque problemi strutturali principali:

1. **Tre implementazioni divergenti dello stesso dominio di creazione METCON:** l'utente può generare o modificare un METCON da `MetconGeneratorModal`, da `MetconCustomizerModal` e da `RoutineEditorModal` (tab Metcon), ma **ciascuna schermata espone filtri, formati, etichette e azioni di salvataggio differenti**.
2. **`MetconCustomizerModal` è un "God Modal" da 1.929 righe che mescola quattro flussi incompatibili:** un mini-generatore privo di filtri essenziali (durata, tipologia, numero esercizi, corpo libero), 4 preset hardcoded, un selettore `<select>` degradato del catalogo WOD (senza ricerca né RX/Scaled) e un editor manuale che si apre pre-compilato con 4 esercizi fittizi anziché vuoto o guidato.
3. **Asimmetria critica nei percorsi di uscita e perdita della possibilità di salvare in scheda:** se l'utente genera una proposta in `MetconGeneratorModal` e preme `Personalizza`, si apre in overlay `MetconCustomizerModal` (annidamento fino a 3–4 modali sovrapposti), ma da lì il pulsante `Applica alla Seduta` avvia immediatamente una sessione live (`startMetconWorkout`) e **fa scomparire la possibilità di salvare in una scheda**, che invece esisteva nella modale precedente.
4. **Copie contraddittorie e gergo ingegneristico esposto all'atleta:** quattro punti dell'app dichiarano ancora il vecchio limite `"9-15'"` (`App.tsx`, `MetconHubModal`, `MetconCustomizerModal`, `RoutineEditorModal`), mentre l'intestazione del generatore recita `"DURATA LIBERA"` e il dominio applica il ceiling `MCP-3` di 35 minuti. Pannelli ed etichette mescolano inglese e italiano (`Controlled / Challenging / Peak`, `Beginner / Intermediate / Advanced`, `Alternating Station / All Movements`) e mostrano disclaimer tecnico-legali del modello invece di indicazioni pratiche da palestra.
5. **Impostazioni di contesto e preferenze disallineate:** `playedVolleyballFriday` modifica silenziosamente l'analisi di contesto del generatore METCON ma è visibile solo in `Schede` (e in sola lettura in `Impostazioni`), mai nell'area METCON; i parametri del generatore (`profileId`, `intensity`, `userLevel`, durata, tipologia) non persistono su `localStorage` tra le sessioni; l'inventario METCON è invece ben strutturato e persistito, ma esposto senza chiarire che è necessario solo per il generatore automatico e non per il Catalogo WOD o la creazione manuale.

La raccomandazione architetturale è **non fare un redesign estetico cosmetico** e **non introdurre un wizard rigido multi-step che rallenti l'uso in palestra**, bensì **consolidare i punti di accesso attorno a un unico flusso METCON unificato a 3 modalità chiare** (*Genera*, *Catalogo WOD*, *Crea / Modifica*), mantenendo intatti motore, contratti temporali, persistenza V2, inventario e catalogo.

---

## 2. Perimetro e metodo dell'analisi

L'audit è stato condotto in modalità **STRICT READ-ONLY** ispezionando direttamente i file sorgente di UI, stato applicativo e contratti di opzione/feedback:

- **Shell e navigazione principale:** `src/App.tsx`, `src/components/RoutinesView.tsx`, `src/components/SettingsModal.tsx`, `src/components/ui/ModalShell.tsx`
- **Hub e flussi METCON standalone:** `src/components/MetconHubModal.tsx`, `src/components/MetconGeneratorModal.tsx`, `src/components/MetconCustomizerModal.tsx`, `src/components/NavySealWodsModal.tsx`, `src/components/MetconInventoryModal.tsx`
- **Pannelli diagnostici e opzioni condivise:** `src/components/MetconGenerationOptionsPanel.tsx`, `src/components/MetconDiagnosticsDetailsPanel.tsx`, `src/utils/metconUiOptions.ts`, `src/utils/metconFeedback.ts`, `src/utils/metconInventory.ts`, `src/utils/metconInventoryLabels.ts`, `src/utils/metconInventoryStorage.ts`, `src/utils/metconDurationPolicy.ts`
- **Flussi Schede e Allenamento live:** `src/components/RoutineCreatorModal.tsx`, `src/components/RoutineEditorModal.tsx`, `src/components/ActiveWorkoutView.tsx`, `src/components/MetconSection.tsx`, `src/context/WorkoutContext.tsx`

Ogni affermazione contrassegnata come **VERIFICATO** corrisponde a codice ispezionato direttamente su disco; eventuali aspetti non testabili staticamente (rendering su device reali, ergonomia fisica a una mano) sono esplicitati nella Sezione 14.

---

## 3. Mappa reale della navigazione

L'utente può raggiungere funzionalità METCON attraverso **quattro macro-ingressi diversi**, con sovrapposizioni e comportamenti non uniformi:

```text
[Tab ALLENATI] (App.tsx)
 ├── (Nessuna seduta attiva)
 │    ├── Card "Metcon & WOD Conditioning" (App.tsx:676-706)
 │    │    └── [MetconHubModal] (Livello 1)
 │    │         ├── Configura Inventario ──> [MetconInventoryModal] (Livello 2)
 │    │         ├── Catalogo WOD ──────────> [NavySealWodsModal] (Livello 2)
 │    │         │                             ├── Avvia subito ──> ActiveWorkoutView (Tab Metcon)
 │    │         │                             └── Modifica ──────> [MetconCustomizerModal] (Livello 3)
 │    │         │                                                  ├── Genera errore inv. ──> [MetconInventoryModal] (Livello 4!)
 │    │         │                                                  └── Applica alla Seduta ─> startMetconWorkout() -> ActiveWorkoutView
 │    │         ├── Generatore Metcon ─────> [MetconGeneratorModal] (Livello 2)
 │    │         │                             ├── Errore inv. ────> [MetconInventoryModal] (Livello 3)
 │    │         │                             ├── Salva in scheda ─> applyMetconToRoutine() (resta aperto con banner)
 │    │         │                             ├── Avvia Metcon ───> startMetconWorkout() -> ActiveWorkoutView
 │    │         │                             └── Personalizza ───> [MetconCustomizerModal] (Livello 3)
 │    │         │                                                  └── Applica alla Seduta ─> startMetconWorkout() (PERDE "Salva in scheda")
 │    │         └── Editor personalizzato ─> [MetconCustomizerModal] (Livello 2, pre-compilato con 4 movimenti default!)
 │    │                                       └── Applica alla Seduta ─> startMetconWorkout() -> ActiveWorkoutView
 │    └── "Nuova Scheda Vuota" (App.tsx:608-635) ──> [ActiveWorkoutView] (Empty Builder)
 │         └── Pulsante "Metcon / WOD" (ActiveWorkoutView.tsx:1683-1693)
 │              └── [MetconCustomizerModal] -> Applica -> ActiveWorkoutView Tab Metcon
 └── (Seduta attiva in corso -> ActiveWorkoutView)
      ├── Tab "Metcon" (se presente o selezionato) -> [MetconSection]
      │    └── Pulsante "Modifica" (MetconSection.tsx:758-766) -> [MetconCustomizerModal]
      └── Empty state Tab "Metcon" -> "Crea o Configura Metcon" -> [MetconCustomizerModal]

[Tab SCHEDE] (RoutinesView.tsx)
 ├── Toggle "Regola Pallavolo (Ven/Sab)" (RoutinesView.tsx:86-105) -> impatta segretamente contextAnalyzer METCON!
 ├── Pulsante "Nuova" -> [RoutineCreatorModal]
 │    ├── Tab Format Standard -> include schede con METCON preconfigurato
 │    └── Tab Crea da Zero -> opzione "Solo Conditioning / Metcon / Navy SEAL" (blankMode='metcon_only') -> apre RoutineEditorModal
 └── Icona Modifica su scheda -> [RoutineEditorModal]
      └── Tab "Metcon / Conditioning" (RoutineEditorModal.tsx:2401-3134)
           ├── Checkbox attiva/disattiva (auto-genera all'attivazione!)
           ├── MetconGenerationOptionsPanel (compact) + "Genera Metcon (9-15')"
           ├── Errore inventario -> [MetconInventoryModal] (Livello 2)
           ├── Select "WOD CrossFit / SEAL" + "Carica"
           └── Editor manuale inline (solo testo libero per aggiunta movimenti, nessun picker catalogo!)

[Header ⚙️ IMPOSTAZIONI] (SettingsModal.tsx)
 ├── "Regola Pallavolo (Ven/Sab)" (sola lettura + bottone "Schede", SettingsModal.tsx:244-270)
 └── "Attrezzatura & Ambiente METCON" -> "Configura inventario" -> [MetconInventoryModal]
```

**Nota tecnica sullo stacking delle modali (`ModalShell.tsx:271-283`):**  
`ModalShell` renderizza ogni modale via `createPortal` su `document.body` calcolando `zIndex = 50 + stackIndex * 10`. Quando l'utente parte da `MetconHubModal` -> `MetconGeneratorModal` -> `MetconCustomizerModal` -> `MetconInventoryModal`, vengono montati fino a **4 backdrop sovrapposti con `backdrop-blur-md`**, 3 header/footer modali in memoria e doppi livelli di chiusura (`Annulla`/`X`).

---

## 4. Descrizione delle schermate

| Schermata / Componente | File & Righe | Scopo attuale reale | Note UX osservate |
|---|---|---|---|
| **Card ingresso in Allenati** | `src/App.tsx:676-706` | Unico punto d'ingresso standalone per METCON quando non c'è seduta attiva (`Apri Metcon & WOD`). | Mostra copy obsoleta: *"genera circuiti guidati 9-15'"* (`App.tsx:695`). |
| **MetconHubModal** | `src/components/MetconHubModal.tsx:1-260` | Hub intermedio con stato Inventario + 3 card: *Catalogo WOD*, *Generatore Metcon*, *Editor personalizzato*. | Aggiunge un tap intermedio obbligato. La descrizione del generatore (`161`) dice ancora *"da 9 a 15 min"*. Non spiega che l'Inventario serve solo al generatore automatico. |
| **MetconInventoryModal** | `src/components/MetconInventoryModal.tsx:1-624` | Configurazione persistente dell'attrezzatura (3 preset rapidi, 15 attrezzi in 3 gruppi, 4 requisiti ambientali, reset). | Schermata chiara, touch-friendly (`min-h-[44px]`), con bozza corrente visibile e conferme sicure. Unica pecca: raggiungibile da 5 posti diversi ma senza spiegare l'impatto pratico su WOD vs Generatore. |
| **NavySealWodsModal** | `src/components/NavySealWodsModal.tsx:1-388` | Sfoglia 64 WOD codificati (46 CrossFit + 18 Navy SEAL) con ricerca testo, filtri categoria, filtro *Solo Corpo Libero*, toggle `RX / Scaled`, `Modifica` e `Avvia Subito`. | È la schermata meglio focalizzata per il catalogo, ma **duplicata in forma impoverita** dentro `MetconCustomizerModal` e `RoutineEditorModal`. Non permette di salvare direttamente un WOD in una scheda (solo `Avvia` o `Modifica` che poi avvia!). |
| **MetconGeneratorModal** | `src/components/MetconGeneratorModal.tsx:1-1200` | Generatore automatico deterministico per `AMRAP`, `For Time`, `EMOM`. Filtri collassabili, card proposta, diagnostica collassabile, assegnazione a scheda (`Salva`) e avvio immediato (`Avvia Metcon`). | Header dice `DURATA LIBERA` (`616`), filtri nascosti di default (`showFilters=false`, `178`), selezione attrezzatura rolla subito mentre gli altri filtri no (`815-833`), nessuna persistenza dei filtri tra aperture dell'app. |
| **MetconGenerationOptionsPanel** | `src/components/MetconGenerationOptionsPanel.tsx:1-468` | Pannello riusato in 3 modali per `Profilo di condizionamento`, `Intensità`, `Livello utente` e banner diagnostico. | Contiene 5 profili in inglese+italiano, valori `Controlled/Challenging/Peak` e `Beginner/Intermediate/Advanced`, disclaimer lunghi (`70-96`), messaggi automatici di fallback molto verbosi per l'uso in palestra. |
| **MetconDiagnosticsDetailsPanel** | `src/components/MetconDiagnosticsDetailsPanel.tsx:1-619` | Pannello espandibile *"Dettagli tecnici della generazione"*. | Espone score di aderenza, analisi contesto (`Valutabili / Non valutabili`), dettagli regole, esclusioni e fallback in linguaggio da audit/debug. |
| **MetconCustomizerModal** | `src/components/MetconCustomizerModal.tsx:1-1929` | Editor completo manuale **+** mini-generatore **+** 4 preset hardcoded **+** dropdown 64 WOD **+** aggiunta movimenti dal catalogo. | Sovraccarico cognitivo massimo: scorre moltissimo su mobile, usa `<select>` nativi per 64 WOD e ~100+ varianti senza ricerca, testo `Genera Casuale (9-15')` (`1063`) e `1 Cardio (Cal) + 2/3 Funz.` (`1054`) obsoleti. |
| **RoutineEditorModal (Tab Metcon)** | `src/components/RoutineEditorModal.tsx:2401-3134` | Configurazione METCON dentro una scheda settimanale: checkbox toggle, generatore senza filtri durata/tipo, dropdown 64 WOD, editor parametri per tutti i protocolli e lista movimenti. | All'attivazione checkbox auto-genera senza far scegliere parametri (`1457-1460`); bottone dice ancora `Genera Metcon (9-15')` (`2440`); pulsante `+ Aggiungi` movimento crea solo testo libero `"Nuovo esercizio circuito"` senza accesso al catalogo (`1630-1654`). |
| **RoutineCreatorModal** | `src/components/RoutineCreatorModal.tsx:1-403` | Creazione nuova scheda da format standard o da zero (inclusa modalità `Solo Conditioning / Metcon / Navy SEAL`). | Se si sceglie `Solo Conditioning` (`333`), crea una scheda vuota e apre `RoutineEditorModal` sulla tab `structure` (non sulla tab `metcon` — ver. `RoutineEditorModal.tsx:843` che forza sempre `setEditorTab('structure')`!). |
| **ActiveWorkoutView (Tab Metcon)** | `src/components/ActiveWorkoutView.tsx:1683-1693, 3290-3335` | Ospita `MetconSection` durante la seduta live oppure empty state *"Nessun Metcon configurato"*. | Sull'empty state e sul bottone builder (`1691`) descrive solo `AMRAP o EMOM` / `AMRAP, For Time o EMOM` omettendo Tabata, Rounds Cap, Free e Interval. |
| **MetconSection** | `src/components/MetconSection.tsx:1-2169` | Esecutore live durante la seduta: timer dedicati per `amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `interval`, `free`, contagiri, skip, conferma manuale, note/sensazioni. | Esperienza d'esecuzione solida e ben differenziata per protocollo. Presenta però controlli di modifica rapida in-session (`5', 8', 10', 12', 15', 20'`, frazioni EMOM, giri target) separati da quelli usati in fase di generazione. |
| **SettingsModal & RoutinesView** | `SettingsModal.tsx:244-317`, `RoutinesView.tsx:86-105` | Gestione `playedVolleyballFriday` e link a `MetconInventoryModal`. | Separazione innaturale: la regola Pallavolo si modifica solo in `Schede`, si legge soltanto in `Impostazioni`, ma influenza segretamente il generatore METCON ovunque. |

---

## 5. Confronto Generatore METCON / Editor personalizzato

La confusione principale segnalata dall'utente nasce dal fatto che **Generatore METCON** ed **Editor personalizzato** non sono due strumenti ortogonali: **l'Editor personalizzato contiene al suo interno un secondo Generatore (incompleto), un secondo Catalogo WOD (incompleto) e una serie di preset**, pur mancando dei filtri reali del Generatore e della possibilità di salvare in una scheda.

| Funzionalità | Generatore METCON | Editor personalizzato | Sovrapposizione |
|---|---|---|---|
| **Scopo dichiarato nel Hub** | Generazione guidata (`AMRAP, For Time ed EMOM guidati da 9 a 15 min`, copy obsoleta) | Creazione/configurazione manuale da zero (`AMRAP, For Time, EMOM o Tabata`) | Alta: entrambi permettono sia di generare che di avviare un circuito nuovo |
| **Generazione automatica engine (`generateRandomMetcon`)** | Sì, automatica all'apertura e manuale via `Genera Nuovo Metcon` / icona reroll | Sì, manuale via bottone `🎲 Genera Casuale (9-15')` (`MetconCustomizerModal.tsx:1058-1064`) | **Duplicata ma asimmetrica** (l'Editor ha meno controlli ma chiama lo stesso motore!) |
| **Filtro Durata (chip + input minuti / Qualsiasi)** | Sì (`random`, chip contestuali es. `9', 10', 12', 14', 15'`, input fino a 35' policy) | **No** (solo scelta automatica `9-15'` lato engine se non impostata) | Nessuna — funzionalità mancante nell'Editor nonostante generi anch'esso |
| **Filtro Tipologia in generazione (`AMRAP / For Time / EMOM / Tutti`)** | Sì (`typeFilter`) | **No** (generazione sempre casuale su AMRAP/For Time/EMOM) | Nessuna — l'utente non capisce perché il bottone genera di Customizer ignori la tipologia selezionata sotto |
| **Filtro Numero esercizi funzionali (`Auto / 2 Ex / 3 Ex`)** | Sì (`functionalCountFilter`) | **No** | Nessuna |
| **Filtro `Solo Corpo libero` in generazione** | Sì (innesca subito `handleRollNew`) | **No** (disponibile solo per il dropdown WOD e aggiunta movimenti, non per `Genera Casuale`) | Parziale/confusa: nell'Editor ci sono altri bottoni "Corpo libero" che *non* filtrano la generazione |
| **Opzioni condizionamento (`Profilo`, `Intensità`, `Livello utente`)** | Sì (`MetconGenerationOptionsPanel` completo, nascosto dentro `Filtri`) | Sì (`MetconGenerationOptionsPanel` in modalità `compact`, sempre visibile) | **Totale (100% duplicata)**, con visibilità opposta (nascosta nel Generatore, visibile nell'Editor) |
| **Diagnostica generazione e stato opzioni stale** | Sì (`MetconGenerationDiagnosticsBanner` + `MetconDiagnosticsDetailsPanel`) | Sì (identico banner + pannello dettagli, mostrati dopo aver premuto `Genera Casuale` o arrivando da `Personalizza`) | **Totale (100% duplicata)** |
| **Gestione inventario mancante / non valido** | Sì (CTA `Configura inventario` apre `MetconInventoryModal`) | Sì (CTA `Configura inventario` appare solo *dopo* aver cliccato `Genera Casuale` con inventario mancante) | **Duplicata** |
| **Accesso al Catalogo WOD (64 WOD CrossFit/SEAL)** | No (fuori dal generatore) | Sì, via box `"Carica WOD Storico"` con filtro `Tutti/Corpo libero` + `<select>` (`1186-1253`) | **Sovrapposizione con `NavySealWodsModal`** (versione degradata senza ricerca né RX/Scaled) |
| **Template rapidi predefiniti (4 preset fissi)** | No | Sì (4 chip orizzontali: *PDF AMRAP 8'*, *Thruster+AirBike*, *Core&Cardio*, *EMOM 10'*) | Esclusiva dell'Editor |
| **Modifica manuale protocollo (`Tabata`, `Rounds Cap`, `Libero`, `Interval`)** | No (genera solo `AMRAP`, `For Time`, `EMOM`) | Sì (`amrap`, `rounds_cap`, `for_time`, `emom`, `tabata`, `free`, più `interval` read-only se già presente) | Esclusiva dell'Editor (e di `RoutineEditorModal`) |
| **Configurazione dettagliata EMOM (`Alternating Station` / `All Movements`, frazione 30–120s, rotazioni)** | Solo visualizzazione del risultato generato | Sì, modifica completa con validazione real-time (`tryComputeEmomTiming`) | Complementare, ma separata su due modali |
| **Modifica movimenti esistenti (nome, target, kg, kcal, metri) e aggiunta dal database** | No (sola lettura; richiede click su `Personalizza`) | Sì (inline edit, rimozione, aggiunta da catalogo filtrato `Tutti/Corpo libero/Funzionali/Cardio`) | Esclusiva dell'Editor |
| **Protezione lavoro già eseguito** | Non applicabile (lavora su proposta nuova) | Sì (`hasMetconExecutionEvidence` blocca `Genera Casuale` in sessione live avviata) | Esclusiva dell'Editor |
| **Salva / Assegna a una Scheda settimanale** | **Sì** (dropdown schede + bottone `Salva` -> `applyMetconToRoutine`) | **No** (quando aperto da Hub esegue sempre `startMetconWorkout`; da ActiveWorkout aggiorna solo la sessione corrente) | **Buco critico di flusso:** passando da Generatore a Personalizza si perde il salvataggio in scheda |
| **Avvio immediato in allenamento (`Allenati`)** | Sì (`Avvia Metcon (X')`) | Sì (`Applica alla Seduta` dal Hub avvia `startMetconWorkout`; da sessione attiva applica al tab `Metcon`) | **Totale** |

> **Nota di completezza:** esiste inoltre una **terza superficie ibrida** in `RoutineEditorModal.tsx:2401-3134` (Tab `Metcon / Conditioning` dentro la modifica di una scheda), che incorpora: `MetconGenerationOptionsPanel (compact)` + `Genera Metcon (9-15')` (senza filtri durata/tipo/conteggio/corpo libero) + dropdown WOD CrossFit/SEAL + editor completo di tutti i tipi di protocollo + editor movimenti (ma **senza** selettore dal catalogo esercizi, aggiungendo solo testo libero).

---

## 6. Inventario completo di filtri e impostazioni

Tutti i parametri, filtri e impostazioni legati al dominio METCON presenti nell'app sono classificati di seguito nelle 6 categorie richieste.

### 6.1 Preferenze globali

| Impostazione / Stato | Chiave / Origine | Dove si modifica | Dove viene letto / usato | Persistenza | Problemi UX |
|---|---|---|---|---|---|
| **`metconInventory`** | `WorkoutContext` (`STORAGE_KEYS.METCON_INVENTORY`) | `MetconInventoryModal` (da `Hub`, `Settings`, `Generator`, `Customizer`, `RoutineEditor`) | `metconGenerator`, `metconContextAnalyzer`, `MetconHubModal`, `SettingsModal` | `localStorage` + Backup V2 | 5 punti d'ingresso diversi; nessuna spiegazione che i WOD del Catalogo e la creazione manuale non lo usano. |
| **`playedVolleyballFriday`** | `WorkoutContext` (`STORAGE_KEYS.VOLLEYBALL_FRIDAY`) | **Solo** in `RoutinesView.tsx:86-105` (toggle *"Regola Pallavolo (Ven/Sab)"*) | `SettingsModal.tsx:244-270` (sola lettura!), `MetconGeneratorModal.tsx:94,164`, `MetconCustomizerModal.tsx:192`, `RoutineEditorModal.tsx:805` via `analyzeMetconContext` | `localStorage` + Backup V2 | Invisibile dentro l'area METCON; descrizione utente parla solo di *"Squat e Hip Thrust al sabato (-25%)"*, nascondendo l'effetto sul generatore METCON. |

### 6.2 Inventario

Gestito interamente in `MetconInventoryModal.tsx` (`src/utils/metconInventory.ts`, `src/utils/metconInventoryLabels.ts`):

1. **Stato globale inventario (`availabilityState`):** `'unspecified'` (default iniziale finché l'utente non sceglie e salva) vs `'specified'`.
2. **3 Preset rapidi (`METCON_INVENTORY_PRESETS`):**
   - `bodyweight_only` (*Solo corpo libero*: 0 attrezzi, 0 ambienti)
   - `home_gym_essential` (*Home gym essenziale*: `manubri`, `kettlebell`)
   - `full_gym` (*Palestra completa*: tutti i 15 attrezzi e 4 ambienti)
3. **15 Token Attrezzatura (`METCON_EQUIPMENT_TOKENS`) in 3 gruppi:**
   - *Pesi liberi:* `bilanciere`, `manubri`, `kettlebell`, `med_ball`, `sandbag_o_dball`
   - *Corpo libero e strutture:* `sbarra`, `corda`, `parallele`, `anelli`, `box_plyo`
   - *Cardio ed ergometri:* `vogatore`, `air_bike`, `skierg`, `tapis_roulant`, `curved_treadmill`
4. **4 Requisiti Ambientali (`METCON_ENVIRONMENT_REQUIREMENTS`):**
   - `wall_support` (*Parete di supporto*)
   - `wall_target` (*Bersaglio a parete*)
   - `elevated_surface` (*Superficie rialzata*)
   - `linear_space` (*Spazio lineare*)
5. **Azione di reset esplicito:** *"Ripristina inventario non configurato"* con `ConfirmDialog` (`MetconInventoryModal.tsx:605-617`).

### 6.3 Parametri di generazione

| Parametro | Valori disponibili in UI | Dove è presente | Effetto al cambio | Persistenza | Note UX |
|---|---|---|---|---|---|
| **Durata (`durationFilter` + `customDurationInput`)** | `🎲 Qualsiasi`, chip contestuali da `getContextualDurationQuickOptions` (es. `9', 10', 12', 14', 15'`), input libero decimale validato contro ceiling 35 min (`MCP-3`) | **Solo** `MetconGeneratorModal.tsx:672-748` | Marca opzioni come stale (`METCON_STALE_OPTIONS_MESSAGE`); richiede click manuale su `Genera Nuovo Metcon` | Solo stato React in memoria finché `MetconHubModal` è aperto; perso alla chiusura dell'app | Manca totalmente in `MetconCustomizerModal` e `RoutineEditorModal`. |
| **Numero esercizi funzionali (`functionalCountFilter`)** | `🎲 Auto`, `2 Ex`, `3 Ex` | **Solo** `MetconGeneratorModal.tsx:753-776` | Marca opzioni come stale (nessun re-roll automatico) | Nessuna (stato locale modale) | Header sezione dice `Max 6 movimenti` (`669`), ma i bottoni offrono solo `2 Ex` o `3 Ex` oltre a `Auto`. |
| **Tipologia (`typeFilter`)** | `🎲 Tutti`, `AMRAP`, `For Time`, `EMOM` | **Solo** `MetconGeneratorModal.tsx:779-803` | Marca opzioni come stale (nessun re-roll automatico) | Nessuna (stato locale modale) | Esclude `Tabata`, `Rounds Cap`, `Interval` (l'ultimo bloccato esplicitamente a `MetconGeneratorModal.tsx:222-236`). |
| **Solo Corpo libero (`bodyweightOnlyFilter`)** | `Qualsiasi (Pesi + Ergometri)` / `Solo Corpo libero` | **Solo** `MetconGeneratorModal.tsx:807-843` | **Innesca immediatamente `handleRollNew()`** (`817, 832`) | Nessuna (stato locale modale) | Comportamento incoerente con tutti gli altri filtri nello stesso pannello! |
| **Profilo di condizionamento (`profileId`)** | `Automatico` (stand-alone -> `Aerobic Endurance`), `Aerobic Endurance`, `Metabolic Threshold`, `Strength Endurance`, `Power / Sprint`, `Low-Impact Aerobic` | `MetconGeneratorModal`, `MetconCustomizerModal`, `RoutineEditorModal` | Marca opzioni come stale; mostra box informativo sul profilo | Nessuna (in `Customizer` si resetta ad ogni chiusura; in `RoutineEditor` si resetta ad ogni apertura scheda) | Etichette miste EN+IT; messaggi molto tecnici in `MetconGenerationOptionsPanel.tsx:167-332`. |
| **Intensità (`intensity`)** | `Non specificata`, `Controlled`, `Challenging`, `Peak` | `MetconGeneratorModal`, `MetconCustomizerModal`, `RoutineEditorModal` | Marca opzioni come stale | Nessuna | Solo etichette inglesi (`Controlled`, `Challenging`, `Peak`) senza descrizione operativa di ritmo/RPE. |
| **Livello utente (`userLevel`)** | `Non specificato`, `Beginner`, `Intermediate`, `Advanced` | `MetconGeneratorModal`, `MetconCustomizerModal`, `RoutineEditorModal` | Marca opzioni come stale | Nessuna | Solo etichette inglesi; il livello dovrebbe essere un profilo utente semi-persistente, non da re-inserire ogni volta. |

### 6.4 Personalizzazione dell'allenamento

Presente in `MetconCustomizerModal.tsx` e nella tab Metcon di `RoutineEditorModal.tsx`:

- **Titolo circuito:** input testo libero (in `Customizer` pre-inizializzato a `"AMRAP 10' Funzionale"` se aperto da zero).
- **Tipo di circuito / Protocollo:**
  - Modificabili manualmente: `AMRAP` (`amrap`), `Giri Cap` (`rounds_cap`), `For Time` (`for_time`), `EMOM` (`emom`), `Tabata` (`tabata`), `Libero` (`free`).
  - Solo lettura se già presente: `Interval (Sequenza strutturata)` (`interval`) — movimenti e stazioni sono bloccati in sola lettura sia in `Customizer` (`1639-1647`) sia in `RoutineEditor` (`3029-3036`), modificabili solo titolo/note o convertendo ad altro formato (perdendo la sequenza).
- **Parametri temporali e di volume per protocollo:**
  - `amrap`: durata in minuti (`timeCapMin` / `durationSec`).
  - `rounds_cap`: finestra temporale in minuti + giri di riferimento opzionali (`targetRounds` `>= 0`).
  - `for_time`: toggle `Cap opzionale` (`hasForTimeCap`) + minuti Time Cap se attivo + `Numero di Giri Target`.
  - `emom`: frazione intervallo (`30s`, `45s`, `60s` predefinito, `90s`, `120s`), modalità EMOM (`Alternating Station` vs `All Movements`), numero di rotazioni / intervalli.
  - `tabata`: numero round (ciclo fisso `20s lavoro / 10s recupero`, default 8 round = 4 min).
  - `free`: nessun parametro temporale.
- **Template rapidi (solo `MetconCustomizerModal.tsx:1066-1093`):** `PDF Originale AMRAP 8'`, `Thruster + Air Bike`, `Pallof + Plank + SkiErg`, `EMOM 10 Min`.
- **Lista movimenti e aggiunta movimenti:**
  - Inline edit su ogni movimento: `Nome`, `Rip. / Target` (testo libero), `Carico (kg)`, `Calorie (kcal)` o `Metri (m)` (in `RoutineEditorModal` i campi inline sono `Target`, `Kg`, `Cal`, senza campo dedicato per `Distanza (m)`! Verificato in `RoutineEditorModal.tsx:3063-3109`).
  - Aggiunta nuovo movimento:
    - In `MetconCustomizerModal.tsx:1772-1895`: filtro catalogo (`Tutti`, `Corpo libero`, `Funzionali`, `Cardio`) + `<select>` varianti + 4 input (`Ripetizioni`, `Carico kg`, `Calorie`, `Distanza m`).
    - In `RoutineEditorModal.tsx:1630-1654, 3018-3026`: bottone `Aggiungi` aggiunge direttamente un placeholder libero `"Nuovo esercizio circuito"` senza aprire alcun picker catalogo.
- **Istruzioni & Note circuito:** `<textarea>` / input testuale.

### 6.5 Filtri catalogo

1. **Catalogo WOD dedicato (`NavySealWodsModal.tsx:86-226`):**
   - **Ricerca testuale live:** filtra su `name`, `subtitle`, `description`, `movements`, `tags` (`86-97`).
   - **Filtro Corpo Libero:** chip `"Solo Corpo Libero"` (con conteggio dinamico).
   - **Filtro Categoria (5 tab):** `Tutti (64)`, `The Girls`, `Navy SEAL`, `Hero WOD`, `Chipper & Bench`.
   - **Modalità esecuzione WOD:** toggle per scheda `RX` / `Scaled` (`rxMovements` vs `scaledMovements`, linee `105, 294-312`).
2. **Selettori WOD duplicati (`MetconCustomizerModal.tsx:1186-1253` & `RoutineEditorModal.tsx:2497-2564`):**
   - **Solo 2 chip:** `Tutti` / `Corpo libero`.
   - **Solo 1 `<select>` nativo raggruppato in `<optgroup>`:** **nessuna ricerca testo**, **nessuna anteprima movimenti**, **nessun toggle RX/Scaled** (carica sempre la versione standard `toNavySealMetconResultLog` / `toNavySealMetconConfig`).
3. **Filtro aggiunta esercizi in `MetconCustomizerModal.tsx:1778-1798`:**
   - 4 chip: `Tutti`, `Corpo libero`, `Funzionali`, `Cardio` (esclude automaticamente le varianti archiviate `isVariantArchived`).

### 6.6 Impostazioni di esecuzione

Presenti durante l'allenamento attivo in `MetconSection.tsx`:

- **Controlli timer globali (`186-453, 758-857`):** `Avvia / Pausa`, `Interrompi` (quando in pausa con lavoro svolto), `Conferma completamento` (verifica manuale a fine timer/interruzione), `Azzera timer` (con banner di conferma inline se c'è progresso), `Modifica` (apre `MetconCustomizerModal`).
- **Quick-set live durante la seduta (non presenti nel generatore/editor allo stesso modo):**
  - `amrap` (`933-1031`): chip rapidi durata `[5', 8', 10', 12', 15', 20']`, `+1 Giro Completo`, `Correggi Giro (-1)`, `Ripetizioni parziali (- / +)`.
  - `for_time` (`1081-1161`): `Target giri (- / +)`, pillole visive stato giri `G1..Gn`, bottone `Completa Giro X di Y`.
  - `rounds_cap` (`1256-1340`): `+1 Giro Completo`, `Correggi Giro (-1)`, `Ripetizioni parziali (- / +)`.
  - `emom` (`1389-1600`): chip rapidi frazione `[30s, 45s, 1 Min (60s), 90s, 2 Min]`, `Rotazioni / Intervalli (- / +)`, `Prossimo` (`FastForward` per saltare subito all'intervallo successivo).
  - `interval` (`1904-1953`): `Avvia / Pausa / Riprendi`, `Conferma stazione` (per stazioni a prescrizione), `Salta stazione / Salta pausa`.
- **Feedback post/intra-workout (`2152-2165`):** campo testo `Sensazioni & Note Metcon (carichi usati, RPE, ritmo, transizioni)`.

---

## 7. Ricostruzione dei flussi utente

### Flusso 1 — Generazione METCON (da Allenati e da Schede)

1. **Percorso A (Standalone rapido da Allenati):**
   - Utente in tab `Allenati` -> tocca `Apri Metcon & WOD` (`App.tsx:700`) -> si apre `MetconHubModal` (Modale 1).
   - Tocca `Generatore Metcon` (`MetconHubModal.tsx:151`) -> si apre `MetconGeneratorModal` (Modale 2), che esegue subito una prima generazione automatica se l'inventario è configurato (`MetconGeneratorModal.tsx:207-253`).
   - Se vuole scegliere durata, tipologia o profilo, deve accorgersi del bottone collassato `Filtri` (`643`) ed espanderlo; se cambia durata/tipologia/profilo appare il banner di avviso giallo *"opzioni modificate"* e deve poi premere `Genera Nuovo Metcon`. Se invece tocca `Solo Corpo libero`, il circuito viene rigenerato subito senza cliccare `Genera`.
   - Da qui ha **due uscite coerenti**: `Salva` nella scheda selezionata (`1127-1153`) oppure `Avvia Metcon` (`1176-1190`).
   - **Punto di rottura del flusso:** se tocca `Personalizza` (`1160-1174`) per cambiare un solo movimento o il carico, si apre `MetconCustomizerModal` sopra il Hub e il Generatore (Modale 3); dentro il Customizer il bottone `Salva in scheda` **sparisce** e l'unico tasto di conferma `Applica alla Seduta` (`MetconHubModal.tsx:246-249`) chiude tutto e avvia immediatamente una sessione live!

2. **Percorso B (Dentro una Scheda in `Schede`):**
   - Utente in `Schede` -> tocca icona matita su una scheda -> `RoutineEditorModal` -> tab `Metcon`.
   - Se attiva lo switch `Circuito Metcon / Conditioning`, viene generato subito un WOD casuale senza aver prima mostrato alcun filtro di durata o formato (`RoutineEditorModal.tsx:1457-1460`).
   - Può cambiare solo `Profilo`, `Intensità`, `Livello` e cliccare `Genera Metcon (9-15')`, ma **non può scegliere durata, tipologia né filtro corpo libero** prima della generazione (a differenza di `MetconGeneratorModal`).

### Flusso 2 — Personalizzazione manuale

1. **Da Hub (`Allenati` -> `Metcon & WOD` -> `Editor personalizzato`):**
   - L'utente che vuole costruire *"da zero"* trova la modale già riempita con `AMRAP 10' Funzionale` e 4 esercizi (`Thruster`, `Air bike`, `Pallof press`, `Burpees over the bar`, `MetconCustomizerModal.tsx:231-279`). Per partire davvero da zero deve eliminare manualmente i 4 blocchi uno ad uno.
   - Scorrendo incontra prima `Template & Generatore`, `Genera Casuale (9-15')`, `Opzioni di condizionamento` (`MetconGenerationOptionsPanel`), poi `Carica WOD Storico`, poi finalmente `Nome`, `Tipo di Circuito`, parametri temporali, lista movimenti (4 campi ciascuno) e box `Aggiungi Esercizio dal Database` in fondo (`1771-1895`).
   - Per aggiungere un esercizio deve scorrere un `<select>` nativo con tutte le varianti filtrate solo per macro-categoria, senza ricerca per nome.
2. **Da Allenamento attivo (`ActiveWorkoutView`):**
   - Se la seduta ha già un METCON: `Tab Metcon` -> `Modifica` -> `MetconCustomizerModal` (`onApply` aggiorna la sessione corrente). Se il timer/round sono già partiti, cliccare `Genera Casuale` mostra un alert di blocco chiedendo di azzerare il WOD prima nella schermata sottostante (`MetconCustomizerModal.tsx:911-920`).
   - Se la seduta è vuota: `Empty Builder` -> `Metcon / WOD` -> stesso `MetconCustomizerModal`.
3. **Da `RoutineEditorModal` (Tab Metcon):**
   - Modifica titolo/tipo/timing/note/movimenti della scheda, ma il bottone `Aggiungi` inserisce un movimento fittizio `"Nuovo esercizio circuito"` senza poter pescare dal catalogo esercizi.

### Flusso 3 — Catalogo WOD

1. **Percorso completo (`Allenati` -> `Metcon & WOD` -> `Catalogo WOD`):**
   - Apre `NavySealWodsModal`: barra ricerca, filtro `Solo Corpo Libero`, 5 tab categorie, card leggibili con badge categoria/livello, toggle `RX` / `Scaled`, bottoni `Modifica` (passa a `MetconCustomizerModal` -> poi avvia subito sessione) e `Avvia Subito` (`startMetconWorkout`).
   - **Limite del flusso:** un utente che sfoglia `NavySealWodsModal` non può salvare *Murph*, *Cindy* o un *Navy SEAL WOD* direttamente in una scheda settimanale (può solo avviarlo al volo).
2. **Percorso ridotto (`Customizer` o `RoutineEditor`):**
   - Per assegnare un WOD storico a una scheda, l'utente deve andare in `Schede` -> `Modifica scheda` -> `Metcon` -> cercare il nome dentro una `<select>` di 64 voci senza ricerca testuale e senza scelta `RX / Scaled` (`RoutineEditorModal.tsx:2528-2563`).

### Flusso 4 — Configurazione inventario

1. L'utente può aprire `MetconInventoryModal` da 5 ingressi:
   - `MetconHubModal` (card superiore `Configura`)
   - `SettingsModal` (`Attrezzatura & Ambiente METCON` -> `Configura inventario`)
   - `MetconGeneratorModal` (solo quando compare l'errore/warning `inventory_unspecified`/`inventory_invalid`)
   - `MetconCustomizerModal` (solo dopo aver cliccato `Genera Casuale` con inventario mancante)
   - `RoutineEditorModal` (solo dopo aver tentato generazione con inventario mancante)
2. Se l'utente apre `MetconGeneratorModal` per la prima volta (inventario `unspecified`), l'auto-generazione al mount fallisce e mostra la card arancione *"Inventario non configurato"* con CTA `Configura inventario` (`MetconGeneratorModal.tsx:921-958`), che apre `MetconInventoryModal` al 3° livello di nesting.
3. Scegliendo un preset (`Solo corpo libero`, `Home gym essenziale`, `Palestra completa`) o selezionando manualmente i toggle e premendo `Salva inventario`, il dato si salva in `localStorage` (`STORAGE_KEYS.METCON_INVENTORY`) e `MetconGeneratorModal` rigenera automaticamente al cambio stato (`404-446`).

---

## 8. Criticità UX/UI con evidenze e riferimenti al codice

1. **Perdita dell'azione "Salva in scheda" passando da Generatore a Personalizza + nesting fino a 4 modali:**  
   In `MetconGeneratorModal.tsx:1122-1154` l'utente può salvare in una scheda; ma se preme `Personalizza` (`1160`), `MetconHubModal.tsx:234-251` apre `MetconCustomizerModal` il cui `onApply` esegue invariabilmente `startMetconWorkout(finalMetcon); closeAllAndStartSession();`. Se poi nel Customizer manca l'inventario, si apre `MetconInventoryModal` al 4° livello di stack (`MetconHubModal` -> `MetconGeneratorModal` -> `MetconCustomizerModal` -> `MetconInventoryModal`, `MetconCustomizerModal.tsx:1922`).

2. **Copy contraddittoria in 4 punti dell'interfaccia sul limite di durata e sulla struttura:**  
   - `src/App.tsx:695`: `"genera circuiti guidati 9-15'"`
   - `src/components/MetconHubModal.tsx:161`: `"AMRAP, For Time ed EMOM guidati da 9 a 15 min"`
   - `src/components/MetconCustomizerModal.tsx:1054 & 1063`: `"1 Cardio (Cal) + 2/3 Funz."` e `"🎲 Genera Casuale (9-15')"`
   - `src/components/RoutineEditorModal.tsx:2440`: `"Genera Metcon (9-15')"`
   - `src/components/MetconGeneratorModal.tsx:616`: badge `"DURATA LIBERA"`, mentre `src/utils/metconDurationPolicy.ts:216` impone il ceiling iniziale di `35 minuti`. L'atleta riceve informazioni mutuamente incompatibili nella stessa sessione d'uso.

3. **Sovraccarico di `MetconCustomizerModal` (4 strumenti in 1) e falsa partenza "da zero":**  
   Nel Hub l'etichetta promette `"Crea o configura ... da zero"` (`MetconHubModal.tsx:188`), ma `MetconCustomizerModal.tsx:231-279` popola 4 movimenti predefiniti (`DEFAULT_CUSTOMIZER_MOVEMENTS`) e titolo `"AMRAP 10' Funzionale"`, obbligando l'utente a 4 tocchi di cancellazione o alla sovrascrittura tramite preset/WOD/generatore. Inoltre i 4 blocchi (Generatore, Preset, WOD Storici, Editor Manuale, Aggiunta da DB) sono impilati verticalmente in un unico scroll lungo senza navigazione interna.

4. **Asimmetria tra le tre interfacce di generazione (`Generator`, `Customizer`, `RoutineEditor`):**  
   - `MetconGeneratorModal` ha Durata, Tipologia, Funzionali (`2 Ex / 3 Ex`), Solo Corpo Libero + `MetconGenerationOptionsPanel`.  
   - `MetconCustomizerModal` e `RoutineEditorModal` hanno **solo** `MetconGenerationOptionsPanel` e un bottone "Genera" cieco rispetto a durata, tipologia e corpo libero.  
   - Inoltre, in `MetconGeneratorModal.tsx:669 vs 757-761`, l'etichetta indica `"Max 6 movimenti"`, ma i filtri manuali offrono solo `Auto / 2 Ex / 3 Ex`.

5. **Comportamento incoerente dei filtri e assenza di persistenza delle preferenze:**  
   In `MetconGeneratorModal.tsx:815-833`, cliccare `Solo Corpo libero` o `Qualsiasi` chiama immediatamente `handleRollNew()`, mentre cambiare durata, tipologia, numero funzionali, profilo, intensità o livello non rigenera ma mostra il banner di proposta obsoleta (`METCON_STALE_OPTIONS_MESSAGE`). Nessuno di questi parametri di generazione viene salvato su `localStorage`, costringendo chi usa sempre livello `Intermediate` o durata `20'` a riaprire `Filtri` e reimpostarli ogni giorno.

6. **Gergo ingegneristico e bilinguismo non adatto all'uso in palestra:**  
   - In `MetconGenerationOptionsPanel.tsx:45-96, 178-332`: opzioni in inglese (`Controlled`, `Challenging`, `Peak`, `Beginner`, `Intermediate`, `Advanced`), diciture tecniche come *"Non certifica da solo la piena aderenza dello stimolo né l'adeguatezza fisiologica"* o *"Applicato automaticamente Aerobic Endurance (Resistenza aerobica) in modalità standalone"*.
   - In `MetconDiagnosticsDetailsPanel.tsx:167-576`: metriche interne (`Valutabili: X · Non valutabili: Y`, `Violazione dei vincoli temporali del modello...`, fallback e regole) presentate nella stessa vista operativa dell'atleta.
   - In `MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx`, `MetconSection.tsx` e `MetconGeneratorModal.tsx`: etichette `Alternating Station` e `All Movements` in inglese invece di termini immediati in italiano (es. *A stazioni alternate* / *Tutti insieme*).

7. **Dipendenza nascosta da `playedVolleyballFriday`:**  
   Il flag globale `playedVolleyballFriday` è modificabile solo nel banner in cima a `RoutinesView.tsx:86-105` (con descrizione riferita solo a Squat/Hip Thrust), è in sola lettura in `SettingsModal.tsx:244-270`, ed è completamente assente dall'area METCON nonostante venga passato ad `analyzeMetconContext` in `MetconGeneratorModal.tsx:94,164`, `MetconCustomizerModal.tsx:192,929,936` e `RoutineEditorModal.tsx:1406`.

8. **Attrito mobile nei selettori `<select>` e disparità tra editor di seduta e editor di scheda:**  
   - `MetconCustomizerModal.tsx:1218-1244` e `1804-1818` usano `<select>` nativi lunghi per 64 WOD e tutte le varianti di catalogo senza ricerca né raggruppamento chiaro.
   - `RoutineEditorModal.tsx:1630-1654` non consente nemmeno di scegliere un esercizio dal catalogo dentro la scheda (aggiunge un testo generico `"Nuovo esercizio circuito"`), e manca dell'input dedicato `Distanza (m)` presente invece nel Customizer (`RoutineEditorModal.tsx:3063-3109` vs `MetconCustomizerModal.tsx:1724-1763`).
   - Quando da `RoutineCreatorModal.tsx:333` si crea una scheda `Solo Conditioning / Metcon / Navy SEAL`, `RoutineEditorModal.tsx:843` apre comunque sempre il tab `structure` invece del tab `metcon`.

9. **Disallineamento dei preset di durata tra Generatore ed Esecutore live:**  
   `MetconGeneratorModal` propone i chip `[9, 10, 12, 14, 15]` (da `METCON_QUICK_DURATION_CHIPS_MIN`), mentre durante l'allenamento `MetconSection.tsx:936` propone `[5, 8, 10, 12, 15, 20]` e `RoutineEditorModal` espone i filtri/input in formattazione ancora diversa.

10. **Messaggi di contesto incompleti nell'app (`ActiveWorkoutView`):**  
    In `ActiveWorkoutView.tsx:1691` (`"AMRAP o EMOM"`) e `3323` (`"AMRAP, For Time o EMOM"`), la UI ignora gli altri protocolli effettivamente supportati (`Tabata`, `Rounds Cap`, `Libero`, `Interval`), creando incertezza su cosa si possa realmente configurare.

---

## 9. Classificazione P0/P1/P2

| Severità | Codice / Problema | Evidenza principale | Impatto sull'utente in palestra |
|---|---|---|---|
| **P0** | **Perdita di "Salva in scheda" nel flusso `Generatore -> Personalizza` e annidamento fino a 4 modali** | `MetconHubModal.tsx:212-256`, `MetconGeneratorModal.tsx:1160-1174` | Dopo aver personalizzato un WOD generato non è più possibile salvarlo in scheda; l'utente è costretto ad avviare una sessione o rifare tutto in `Schede`. |
| **P0** | **"God Modal" `MetconCustomizerModal` con 4 flussi sovrapposti + seconda generazione inconsistente + falsi esercizi iniziali da zero** | `MetconCustomizerModal.tsx:231-279, 1047-1255, 1771-1895` | L'utente non capisce la differenza tra Generatore ed Editor, trova due pannelli generazione diversi e per partire da zero deve cancellare 4 esercizi finti. |
| **P0** | **Tre interfacce di creazione METCON divergenti (`Generator`, `Customizer`, `RoutineEditor`)** | `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx:2401-3134` | Funzionalità disponibili in un punto spariscono nell'altro (es. filtri durata/tipo solo nel Generatore; salvataggio in scheda assente nel Catalogo/Customizer; nessun picker esercizi in `RoutineEditor`). |
| **P1** | **Copy contraddittoria in 4 punti (`9-15'` vs `DURATA LIBERA` vs `35'`) e `1 Cardio + 2/3 Funz.` obsoleto** | `App.tsx:695`, `MetconHubModal.tsx:161`, `MetconCustomizerModal.tsx:1054,1063`, `RoutineEditorModal.tsx:2440`, `MetconGeneratorModal.tsx:616` | Disorienta l'atleta sulle reali capacità dell'app e sminuisce la fiducia nelle proposte. |
| **P1** | **Trigger asimmetrici nei filtri (Corpo libero rigenera subito, gli altri no) + nessuna persistenza preferenze generatore** | `MetconGeneratorModal.tsx:167-184, 815-833` | L'utente deve reimpostare livello/durata/profilo ad ogni sessione e subisce rigenerazioni inattese solo su un bottone. |
| **P1** | **Gergo tecnico-diagnostico e inglese misto all'italiano esposto nei flussi operativi** | `MetconGenerationOptionsPanel.tsx`, `MetconDiagnosticsDetailsPanel.tsx`, `MetconSection.tsx:1464` | Rallenta la lettura tra una serie e l'altra; termini come `Controlled/Challenging/Peak` o disclaimer matematici non aiutano a scegliere il WOD. |
| **P1** | **Catalogo WOD duplicato in `<select>` degradato (senza ricerca né RX/Scaled) e impossibile salvare un WOD in scheda dal Catalogo** | `NavySealWodsModal.tsx` vs `MetconCustomizerModal.tsx:1186-1253` e `RoutineEditorModal.tsx:2497-2564` | Costringe a cercare manualmente tra 64 WOD in una tendina di sistema su smartphone; impedisce di programmare un Hero WOD in scheda senza passaggi macchinosi. |
| **P1** | **`RoutineCreatorModal` con `metcon_only` apre tab `structure` invece di `metcon` + assenza picker esercizi e metri in `RoutineEditorModal`** | `RoutineCreatorModal.tsx:333`, `RoutineEditorModal.tsx:843, 1630-1654, 3063-3109` | Chi crea una scheda "Solo Metcon" atterra su una schermata vuota di pesi; in scheda non può cercare esercizi dal DB né impostare i metri. |
| **P2** | **Regola Pallavolo (`playedVolleyballFriday`) nascosta all'area METCON ma attiva sul contesto** | `RoutinesView.tsx:86-105`, `SettingsModal.tsx:244-270`, `MetconGeneratorModal.tsx:94` | L'atleta non sa che un toggle nelle Schede sta condizionando le proposte METCON. |
| **P2** | **Inventario presentato senza contesto d'uso + `App`/`ActiveWorkoutView` descrivono solo parte dei protocolli** | `MetconHubModal.tsx:97-128`, `ActiveWorkoutView.tsx:1691, 3323` | Chi vuole solo fare *Murph* o un Tabata manuale crede di dover prima configurare l'inventario o pensa che Tabata/Rounds Cap non esistano. |
| **P2** | **Incoerenza chip durata rapidi tra Generatore (`9,10,12,14,15`) ed Esecutore (`5,8,10,12,15,20`)** | `metconDurationPolicy.ts:46-48`, `MetconSection.tsx:936` | Piccola frizione nel confronto tra quanto pianificabile e quanto modificabile al volo. |

---

## 10. Architettura UX proposta

### STATO ATTUALE vs PROPOSTA

- **STATO ATTUALE:**  
  `Allenati` -> `MetconHubModal` -> biforcazione in 3 modali separate (`NavySealWodsModal`, `MetconGeneratorModal`, `MetconCustomizerModal`) + 1 editor separato in `Schede` (`RoutineEditorModal`), con nesting fino a 4 modali sovrapposte, due pannelli di generazione asimmetrici, due cataloghi WOD asimmetrici, 5 accessi all'inventario e azioni di salvataggio/avvio dipendenti dal percorso seguito.

- **PROPOSTA:**  
  Un **Unico Workspace METCON (`MetconWorkspaceModal` o vista integrata a tab top-level)** raggiungibile da un solo ingresso chiaro in `Allenati` (e richiamabile da `Schede` / `ActiveWorkoutView` passando semplicemente il contesto *target*: `"standalone" | "routine" | "active_session"`), organizzato in **3 modalità paritarie** invece di modali impilate:
  1. **Genera** (programmazione guidata deterministica con filtri puliti e persistenti);
  2. **Catalogo WOD** (tutti i 64 WOD con ricerca, filtri e scelta `RX / Scaled`);
  3. **Crea / Modifica** (builder manuale pulito da modello vuoto, da template o sul circuito appena generato/scelto).

  Con un **unico footer di destinazione contestuale** sempre disponibile:
  - Se aperto da `Allenati`: **`Avvia subito`** oppure **`Salva in scheda`** (anche *dopo* aver personalizzato un WOD generato o scelto dal catalogo!).
  - Se aperto da `Schede`: **`Applica alla scheda`**.
  - Se aperto durante una seduta live: **`Applica alla seduta`**.

### Confronto architetturale: Flusso guidato (Wizard) vs Schermata unica strutturata

| Criterio (uso reale in palestra su smartphone) | Opzione A — Flusso guidato a step (Wizard lineare) | Opzione B — Schermata unica strutturata a 3 Tab + Azioni Contestuali *(Raccomandata)* |
|---|---|---|
| **Velocità per "Genera e parti" tra una serie e l'altra** | Più lenta: obbliga a premere *Avanti* su 3–4 schermate anche per un circuito rapido da 12'. | **Immediata (2–3 tocchi):** apre su *Genera*, propone o applica gli ultimi filtri usati, `Avvia subito`. |
| **Flessibilità nel passare tra Catalogo, Generatore e Modifica** | Rigida: tornare indietro per cambiare idea o modificare un movimento spezza gli step. | **Fluida senza modali impilate:** premere `Personalizza` su un WOD generato o del Catalogo **sposta semplicemente sul tab `Crea / Modifica`** mantenendo lo stato e il footer `Salva in scheda` / `Avvia`. |
| **Gestione dell'Inventario mancante** | Un passo obbligatorio nel wizard rallenterebbe chi apre il Catalogo WOD o un Tabata manuale. | **Banner contestuale non bloccante:** mostrato solo nel tab `Genera` (quando `unspecified`), lasciando `Catalogo WOD` e `Crea / Modifica` subito usabili; barra compatta in header per aprire l'inventario in 1 tocco quando serve. |
| **Complessità mobile / scrolling** | Bassa per singolo step, ma alta per numero di transizioni. | Contenuta se i filtri avanzati (`Profilo / Intensità / Livello`) restano in un cassetto compatto opzionale e i dettagli matematici di debug restano collassati sotto *"Dettagli tecnici"*. |
| **Compatibilità con `Schede` e `ActiveWorkoutView`** | Difficile incastrare un wizard dentro l'editor di scheda. | **Massima:** lo stesso componente configuratore lavora per `standalone`, `routine` e `active_session`, eliminando le 3 divergenze di oggi. |

**Scelta proposta:** **Opzione B (Schermata unica strutturata a 3 Tab con stato condiviso e zero nesting modale)**, arricchita da un **mini-flusso guidato di primo avvio solo dentro il tab `Genera`** se l'inventario è `unspecified` (mostrando i 3 preset inventario direttamente inline o in sheet dedicata prima della prima generazione).

### Regole chiave della proposta UX

1. **Separazione netta tra Scelta Rapida e Modifica Avanzata:**
   - **Tab `Genera`:** mostra subito: (a) barra compatta parametri essenziali (*Durata*, *Formato*, *Solo Corpo Libero*, *N° movimenti* — tutti salvati come preferenza locale in `localStorage` solo lato UI, senza toccare i dati storici); (b) cassetto compatto *Opzioni avanzate* con etichette in italiano chiaro (*Obiettivo seduta*, *Sforzo*, *Esperienza* al posto di `Controlled/Challenging/Peak` e `Beginner/Intermediate/Advanced`); (c) azione unica esplicita **`Genera proposta`** (nessun re-roll a sorpresa su un solo bottone); (d) card risultato leggibile + pulsante `Personalizza` che trasferisce la proposta nel tab `Crea / Modifica`.
   - **Tab `Catalogo WOD`:** riutilizza l'attuale UX di `NavySealWodsModal` (ricerca, categorie, Corpo Libero, `RX/Scaled`), eliminando i vecchi `<select>` da 64 voci in `Customizer` e `RoutineEditor`. Consente `Avvia`, `Salva in scheda` e `Personalizza` (che apre i movimenti nel tab `Crea / Modifica`).
   - **Tab `Crea / Modifica`:** rimuove il generatore duplicato e il dropdown WOD duplicato! Resta focalizzato esclusivamente su: scelta rapida *Parti da zero / Usa template*, *Titolo*, *Protocollo* (`AMRAP`, `For Time`, `Giri Cap`, `EMOM`, `Tabata`, `Libero`, o `Interval` se già presente), *Parametri del protocollo* (in italiano chiaro: *A stazioni alternate* / *Tutti i movimenti insieme*), *Lista movimenti modificabile* e *Picker esercizi con ricerca* (riutilizzando/adattando il pattern di `ExercisePickerModal` invece della `<select>` grezza).
2. **Scomparsa del nesting multi-modale:** un solo sheet/modale principale aperto sopra la vista sottostante; solo `MetconInventoryModal` o il picker esercizio si aprono al massimo al livello 2, mai a livello 3–4.
3. **Pulizia del linguaggio per l'atleta:** spostare i dettagli del modello (`Valutabili / Non valutabili`, caveat algoritmici) dentro un toggle secondario chiaramente etichettato *"Info algoritmo"*, lasciando in primo piano solo il perché pratico della proposta (es. *"Adatto dopo lavori di forza su gambe — focus parte alta/condizionamento"*).
4. **Coerenza `Schede` & `RoutineCreatorModal`:** quando si crea una scheda `Solo Conditioning / Metcon / Navy SEAL` (`blankMode === 'metcon_only'`), `RoutineEditorModal` si apre direttamente sulla tab `Metcon`; dentro `RoutineEditorModal`, la modifica/creazione METCON usa gli stessi controlli unificati (picker esercizi dal catalogo, campo metri, WOD ricercabili, filtri completi di generazione).

---

## 11. Descrizione testuale dei principali percorsi futuri

### Percorso 1 — Generazione rapida in palestra (Standalone)
1. In **Allenati**, l'utente tocca **Metcon & WOD** e atterra sul tab **Genera** (senza passare prima da un hub intermedio).
2. Trova già pre-impostati i suoi ultimi filtri preferiti (es. `15'`, `Tutti i formati`, `Livello Intermedio`). Se vuole allenarsi senza attrezzi oggi, attiva `Solo corpo libero` e tocca **Genera proposta**.
3. Legge immediatamente formato, durata, lista esercizi con carichi/ripetizioni e un breve riepilogo comprensibile.
4. Tocca **Avvia subito** per entrare direttamente in `ActiveWorkoutView` sul tab `Metcon` con `MetconSection` pronta al via; oppure tocca **Salva in scheda** per assegnare il circuito a un giorno della settimana.

### Percorso 2 — Generazione + rifinitura di un esercizio + salvataggio in scheda
1. Dal tab **Genera**, dopo aver generato una proposta, l'utente vuole sostituire un movimento (es. cambiare *Wall ball* con *Kettlebell swing*) e poi salvarla nella scheda di giovedì.
2. Tocca **Personalizza**: non si apre nessuna nuova modale sovrapposta; la vista passa sul tab **Crea / Modifica** mantenendo i dati generati e la memoria delle opzioni di generazione (con segnalazione chiara se la modifica manuale supera i parametri della proposta originale).
3. Tocca il movimento da sostituire o ne aggiunge uno cercandolo per nome nel picker esercizi.
4. In fondo trova ancora entrambe le azioni: **Salva in scheda** (che prima era sparita) e **Avvia subito**.

### Percorso 3 — Scelta di un WOD storico (es. Murph o Navy SEAL)
1. Tocca il tab **Catalogo WOD**, scrive `"Murph"` o filtra per `Navy SEAL` / `Corpo libero`, sceglie tra **RX** e **Scaled**.
2. Con un tocco può scegliere **Avvia subito**, **Salva in scheda**, oppure **Personalizza** (per scalare manualmente distanza o ripetizioni nel tab **Crea / Modifica** prima di avviare o salvare).

### Percorso 4 — Creazione manuale davvero "da zero"
1. Tocca il tab **Crea / Modifica**: se non c'è nessun circuito caricato, sceglie **Nuovo circuito vuoto** (oppure uno dei 4 preset rapidi opzionali in un selettore dedicato, senza dover cancellare 4 esercizi finti).
2. Sceglie il protocollo (`AMRAP`, `For Time`, `Giri Cap`, `EMOM`, `Tabata`, `Libero`), imposta il tempo o i giri, aggiunge gli esercizi tramite picker con ricerca e tocca **Avvia subito** o **Salva in scheda**.

### Percorso 5 — Configurazione attrezzatura e contesto
1. In alto nella vista METCON è visibile una pillola di stato compatta (es. `Attrezzatura: Palestra completa` o `Da configurare`). Toccarla apre `MetconInventoryModal`.
2. Nel tab **Genera**, se l'inventario è `Non configurato`, compare un invito chiaro e diretto a scegliere uno dei 3 preset (*Solo corpo libero*, *Home gym*, *Palestra completa*) o personalizzare, mentre **Catalogo WOD** e **Crea / Modifica** restano immediatamente accessibili senza blocchi.
3. Nelle opzioni avanzate di generazione, lo stato dell'eventuale regola settimanale attiva (`playedVolleyballFriday`) viene mostrato come indicatore esplicito leggibile (con link rapido o toggle coerente), eliminando sorprese silenziose.

---

## 12. Dipendenze e rischi architetturali

Qualsiasi intervento UI futuro (fasi `UX-1+`) dovrà tenere conto di queste dipendenze verificate nel codice:

1. **Logiche di dominio incorporate nei componenti UI (`RoutineEditorModal.tsx` e `MetconCustomizerModal.tsx`):**
   - Funzioni esportate e probabilmente coperte da test unitari/integrazione risiedono nei file dei componenti UI: es. `createRoutineMetconContextSnapshot`, `areRoutineMetconContextSnapshotsEqual`, `hasStructuralMetconConfigChange`, `computeNextRoutineMetconForTypeChange` in `RoutineEditorModal.tsx:170-770`, e `hasStructuralMovementChange` in `MetconCustomizerModal.tsx:126`. Prima di unificare o dividere modali, queste funzioni pure vanno preservate o estratte con re-export compatibili.
2. **Stato "stale" e tracking diagnostico (`proposalOptionsSnapshot`, `invalidateMetconDiagnostics`):**
   - `MetconGeneratorModal`, `MetconCustomizerModal` e `RoutineEditorModal` implementano tre versioni leggermente diverse di snapshot confronto opzioni (`MetconGenerationOptionsSnapshot` vs `RoutineMetconContextSnapshot`). Consolidare i flussi richiede di rispettare rigorosamente le regole di invalidazione D1 su `durationSec` e diagnostica quando l'utente modifica manualmente movimenti o durata.
3. **Protezione contro la modifica di METCON già eseguiti (`hasMetconExecutionEvidence`):**
   - In `MetconCustomizerModal.tsx:143-180, 911-920`, durante una seduta live con timer/round già registrati, la rigenerazione automatica viene bloccata. Questo comportamento di sicurezza dei dati deve restare invariato nella UI unificata.
4. **Protezione dei record `INTERVAL` (`type === 'interval'`):**
   - Sia in `MetconCustomizerModal.tsx:1639-1647` sia in `RoutineEditorModal.tsx:2977-3036`, le sequenze `interval` sono bloccate in sola lettura sui movimenti/stazioni e bloccate al salvataggio se invalide (`isRoutineIntervalInvalid`). La nuova UI non deve permettere di corrompere `intervalSequence` o generare `interval` non supportati dal contratto UI.
5. **Stack e accessibilità modale (`ModalShell.tsx` + `modalStack.ts`):**
   - `ModalShell` gestisce focus trap, `Escape`, scroll lock e `zIndex` dinamico. Ridurre lo stack da 3–4 modali a massimo 1–2 modali migliora anche stabilità di focus trap e scroll su mobile iOS/Android.
6. **Persistenza di nuove preferenze UI (filtri generatore):**
   - Se si deciderà di ricordare gli ultimi filtri del generatore in `localStorage` (es. durata preferita, livello utente), occorrerà farlo con chiave UI dedicata read-safe e **senza** alterare lo schema `Backup V2` o le garanzie di determinismo della generazione (`seed` / `catalogFingerprint`), salvo esplicita decisione approvata.

---

## 13. Elementi che devono rimanere invariati

Nel rispetto dei vincoli architetturali di IronTrack, **non devono essere modificati** da nessun intervento UX/UI:

1. **Motore di generazione METCON e regole deterministiche:** `metconGenerator.ts`, `metconSpaceGenerator.ts`, `metconHardFilter.ts`, `metconConstraintBuilder.ts`, `metconCompositionSelector.ts`, `metconCompositionScorer.ts`, `metconContextAnalyzer.ts`, `metconProfiles.ts`, `metconSeed.ts`, `METCON_GENERATOR_RULES_VERSION`, blocco deliberato delle 11 varianti conditional (`G-01`).
2. **Contratti temporali e policy `MCP-3`:** `metconDurationPolicy.ts` (ceiling iniziale 35 min / 2100s, semantica distinta di `durationMin`, `durationSec`, `timeCapSec`, `prescribedDurationSec`), `metconTiming.ts`, gestione EMOM `alternating_station` / `all_movements` e Tabata `20s/10s`.
3. **Motore di esecuzione live `INTERVAL` e calcolo completamento:** `intervalEngine.ts`, `MetconSection.tsx` (stati `completionRecord`, `timerOutcome`, `completionState`, `evidenceKind`, conferma manuale, skip stazioni) e gestione background timer in `WorkoutContext.tsx`.
4. **Modello dati, snapshot semantici e persistenza V2:** tipi in `src/types/workout.ts` e `src/types/metconDomain.ts`, `metconSemanticSnapshot.ts` (invarianti S1/S2/S3), `backupService.ts`, `storagePersistence.ts`, compatibilità record legacy senza `durationSec`.
5. **Catalogo esercizi, catalogo WOD e modello Inventario:** catalogo varianti e fingerprint, `src/data/navySealWorkouts.ts` (64 WOD con versioni RX/Scaled), `metconInventory.ts`, `metconInventoryStorage.ts` (`STORAGE_KEYS.METCON_INVENTORY`).

---

## 14. Limiti dell'audit e aspetti non verificabili

In conformità al perimetro `STRICT READ-ONLY` di questa fase:

1. **Nessuna esecuzione su browser o dispositivo fisico reale:** ergonomia touch a una mano, tastiera virtuale iOS/Android sugli input numerici, tempi di scroll reali, contrasto su display reale e comportamento degli `<select>` nativi su Safari/Chrome mobile sono valutati tramite ispezione statica del JSX/CSS e non misurati in runtime.
2. **Nessuna esecuzione di suite test, TypeScript o build:** in questa fase di audit documentale non sono stati eseguiti comandi di test (`vitest`), `tsc` o build, e nessun file applicativo è stato modificato.
3. **Assenza di `.git` nel workspace:** come rilevato già negli audit precedenti, non è presente storico Git locale per confrontare diff rispetto a commit passati.
4. **Copertura test dei componenti UI:** non sono stati ispezionati i file di test UI (`src/tests/*`) per verificare quali `data-testid` o `aria-label` siano vincolati da test esistenti; tale mappatura andrà eseguita puntualmente prima di refactoring sui componenti in fase `UX-1`.

---

## 15. Raccomandazione conclusiva

L'esperienza caotica riscontrata in palestra non dipende dalla complessità del motore METCON, che dietro le quinte è già coerente e ben strutturato, ma dal fatto che **l'utente attraversa tre facciate diverse e sovrapposte (`Hub -> Generatore -> Personalizza` più `Schede -> Editor`) con regole, filtri, nomenclature e bottoni di salvataggio discordanti**.

Si raccomanda di procedere in **due piccoli step controllati**, previa approvazione dell'utente:

1. **Fase `UX-1` (Progettazione dettagliata & Allineamento copy/flussi a basso rischio):**
   - Decidere e approvare la struttura unificata a 3 tab (*Genera* | *Catalogo WOD* | *Crea / Modifica*) con footer contestuale unico (`Avvia subito` / `Salva in scheda`).
   - Allineare subito tutte le stringhe obsolete (`9-15'`, `1 Cardio + 2/3 Funz.`, descrizioni parziali dei protocolli), semplificare le etichette italiano/inglese per l'atleta e mappare i `data-testid`/`aria-label` protetti dai test esistenti.
2. **Fase `UX-2` (Consolidamento UI & Rimozione duplicazioni):**
   - Sostituire la tripla catena modale `MetconHubModal -> MetconGeneratorModal -> MetconCustomizerModal` con il workspace unificato privo di nesting, rimuovendo il mini-generatore e il dropdown WOD duplicati dentro il Customizer.
   - Allineare `RoutineEditorModal` (tab Metcon) e `RoutineCreatorModal` (`metcon_only` -> apertura diretta su tab `metcon`, picker esercizi con ricerca invece del placeholder testuale).

**Checkpoint obbligatorio:** questo audit si ferma qui. Nessuna modifica al codice sarà avviata prima della revisione e dell'autorizzazione esplicita dell'utente.

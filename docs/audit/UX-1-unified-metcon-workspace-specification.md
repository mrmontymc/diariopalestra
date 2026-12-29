# UX-1 — METCON Unified Workspace: Specifica UX Integrata, Architettura e Piano di Implementazione

**Progetto:** IronTrack  
**Fase:** `UX-1 — METCON Unified Workspace`  
**Modalità:** `STRICT READ-ONLY — NO IMPLEMENTATION`  
**Data:** 29 dicembre 2026  
**Workspace analizzato:** `/app/applet`

---

## Legenda di classificazione (disciplina epistemica)

In tutto il documento si distinguono esplicitamente i seguenti livelli:

- **CONSOLIDATO (APPROVATO / IMPLEMENTATO / VERIFICATO):** decisione già approvata dall'utente e/o comportamento verificato direttamente su codice e test presenti in `/app/applet`.
- **DIREZIONE APPROVATA:** orientamento UX/prodotto emerso dagli audit `UX-0` e dalle istruzioni di progetto come direzione da perseguire, non ancora trasformato in codice.
- **PROPOSTO:** soluzione UX o architetturale definita in questa specifica `UX-1`, soggetta a validazione dell'utente prima di avviare `UX-2`.
- **DECISIONE APERTA:** punto che richiede conferma esplicita dell'utente prima di eseguire modifiche.
- **ANOMALIA / NON DETERMINATO:** informazione non verificabile direttamente su disco.

---

## 1. Executive Summary

L'area METCON di IronTrack dispone oggi di un motore deterministico avanzato (`metconGenerator.ts`, `metconProfiles.ts`, `metconDurationPolicy.ts`, `metconContextAnalyzer.ts`, `intervalEngine.ts`, `metconCatalog.ts`) e di un ampio catalogo WOD (`src/data/navySealWods.ts`, 64 WOD CrossFit, benchmark e Navy SEAL), ma espone all'utente un'esperienza frammentata su **quattro modali distinte e parzialmente annidate** (`MetconHubModal`, `MetconGeneratorModal`, `MetconCustomizerModal`, `NavySealWodsModal`), più un **quinto flusso autonomo** dentro `RoutineEditorModal` (tab `Metcon / SEAL`) e un punto di partenza incompleto in `RoutineCreatorModal` (`metcon_only`).

**[ANOMALIA DOCUMENTALE RILEVATA]:** Al momento della redazione di questa specifica, il file `docs/audit/UX-0-metcon-current-state-audit.md` è presente e verificato integralmente, mentre il file indicato come allegato esterno `UX-0-metcon-current-state-audit.md` alla root del repository non esiste su disco in `/app/applet`. Pertanto le posizioni dell'audit indipendente sono confrontate limitatamente ai punti esplicitati nei requisiti `UX-1` (§4 e §10 della richiesta), senza ricostruire o supporre contenuti non presenti.

**[PROPOSTO]:** La presente specifica progetta **`METCON WORKSPACE`**, un workspace unificato a **3 modalità paritarie** (`Genera` | `Catalogo WOD` | `Crea / Modifica`) montato dentro un contenitore unico adattabile per contesto (`standalone` da *Allenati*, `planned` da *Schede / RoutineEditorModal*, `executed` da *Allenamento attivo / MetconSection*). Il workspace:

1. Elimina la doppia gerarchia Hub -> Modale -> Sottomodale e il doppio flusso WOD (modale dedicata vs `<select>` grezza in `RoutineEditorModal`).
2. Rende l'inventario attrezzatura **non bloccante** per `Catalogo WOD` e `Crea / Modifica`, mantenendolo requisito guidato dentro `Genera`.
3. Rimpiazza tutta la terminologia tecnica/obsoleta/mista EN-IT (`9-15'`, `1 Cardio (Cal) + 2/3 Funz.`, `Controlled/Challenging/Peak`, `Beginner/Intermediate/Advanced`, `Alternating Station / All Movements`) con copy italiana chiara per l'atleta, preservando al 100% i contratti semantici e la separazione engine/applicativo/UI.
4. Estrae e riutilizza i componenti condivisi esistenti (`ModalShell`, `ExercisePickerModal`, `MetconGenerationOptionsPanel`, `MetconGenerationDiagnosticsBanner`) e definisce un piano `UX-2` suddiviso in 5 sotto-fasi incrementali (`UX-2A`..`UX-2E`) e reversibili.

---

## 2. Confronto tra i due audit

### 2.1 Fonti disponibili su disco

| Fonte | Stato su disco | Copertura |
|---|---|---|
| `docs/audit/UX-0-metcon-current-state-audit.md` | **VERIFICATO** (475 righe lette integralmente) | Audit UX/UI completo su `App.tsx`, `MetconHubModal`, `MetconGeneratorModal`, `MetconCustomizerModal`, `NavySealWodsModal`, `RoutineEditorModal`, `RoutineCreatorModal`, `MetconSection`, `MetconInventoryModal`, `MetconGenerationOptionsPanel`, `metconUiOptions.ts`, `SettingsModal`. |
| `UX-0-metcon-current-state-audit.md` (root allegata) | **NON DETERMINATO / ASSENTE SU DISCO** | Verificata l'assenza tramite scansione di `/app/applet` (`find . -maxdepth 4 -iname '*UX-0*'`). Le relative posizioni note derivano esclusivamente dal testo del mandato `UX-1` (§4 e §10): proposta strutturale a 2 macro-aree (`Costruisci (Genera / Manuale)` + `Catalogo WOD` separato) e regola che l'inventario non è prerequisito generale dell'area METCON ma solo del generatore automatico. |

### 2.2 Matrice di confronto strutturale

| Dimensione | Audit GitHub (`docs/audit/UX-0-metcon-current-state-audit.md`) | Audit indipendente (posizioni note dal mandato UX-1) | Evidenza sul codice reale (`/app/applet`) |
|---|---|---|---|
| **Diagnosi frammentazione** | 4 modali sovrapposte (`Hub` -> `Generator` -> `Customizer`, `Hub` -> `NavySeal`, più `Generator` -> `Inventory`, `Customizer` -> `NavySeal`) + 5° flusso parallelo in `RoutineEditorModal`. | Area METCON percepita caotica, impostazioni sparse, percorso inutilmente lungo per arrivare al lavoro desiderato. | **VERIFICATO:** `MetconHubModal` (3 card) -> `MetconGeneratorModal` -> `onCustomize` -> `MetconCustomizerModal` -> `onOpenNavySealWods` -> `NavySealWodsModal`; `RoutineEditorModal` replica inline builder + `<select>` WOD + trigger `MetconGeneratorModal`. |
| **Organizzazione top-level** | Unico workspace unificato a **3 tab/modalità**: `Genera` \| `Catalogo WOD` \| `Crea / Modifica`. | **2 aree distinte**: `Costruisci` (con sotto-modalità `Genera` / `Manuale`) + `Catalogo WOD` separato. | **VERIFICATO:** I tre ingressi attuali in `MetconHubModal` (`Catalogo WOD`, `Generatore Metcon`, `Editor personalizzato`) corrispondono direttamente a 3 intenti distinti dell'atleta. |
| **Ruolo inventario attrezzatura** | Evidenzia il paradosso: `MetconHubModal` mostra CTA `Configura` prima ancora che l'utente scelga cosa fare (`Catalogo` o `Manuale` non usano l'inventario), mentre nel `Generator` blocca o limita con `unspecified`. | L'inventario **non è prerequisito generale dell'area METCON**, ma **solo del generatore automatico**. | **VERIFICATO:** `analyzeMetconContext` usa `inventory` solo in generazione (`MetconGeneratorModal`, trigger in `RoutineEditorModal`, diagnostica contestuale). `NavySealWodsModal` e editing manuale non richiedono inventario. |
| **Copy, lingua e bug testuali** | Elenchi precisi di bug su disco: `9-15'` obsoleto dopo `R5.1`, `1 Cardio (Cal) + 2/3 Funz.`, EN/IT misto (`Controlled/Challenging/Peak`, `Beginner/Intermediate/Advanced`, `Alternating Station / All Movements`). | Segnala gergo poco chiaro e disallineamento mentale utente in palestra. | **VERIFICATO:** `App.tsx:695`, `MetconHubModal.tsx:161`, `MetconCustomizerModal.tsx:1054,1063`, `RoutineEditorModal.tsx:2440` contengono stringhe `9-15'` o `1 Cardio (Cal) + 2/3 Funz.`; `metconUiOptions.ts:212-223` contiene EN puro; `MetconGeneratorModal/Customizer/RoutineEditor` espongono `Alternating Station / All Movements`. |
| **Selezione movimenti e WOD in Schede** | `RoutineEditorModal` usa ancora `<select>` inline per movimenti e WOD invece di `ExercisePickerModal` e catalogo ricercabile; `RoutineCreatorModal` (`metcon_only`) apre tab `Struttura` anziché `Metcon`. | Implicito: allineare creazione manuale ed esperienza coerente tra Allenati e Schede. | **VERIFICATO:** `ExercisePickerModal.tsx` implementa già `BottomSheet` + `FilterChipsBar` + `QuickPicks` + esclusione archiviati, ma non è usato in `MetconCustomizerModal` né in `RoutineEditorModal` Metcon. `RoutinesView.tsx:290-308` apre `RoutineEditorModal` senza prop `initialTab`. |

---

## 3. Conclusioni condivise

Indipendentemente dalla differenza di raggruppamento top-level, entrambi gli audit e l'analisi diretta del codice convergono su **otto punti fondamentali**:

1. **L'Hub intermedio a 3 card (`MetconHubModal`) è ridondante [DIREZIONE APPROVATA]:** obbliga a un clic preparatorio senza produrre lavoro utile e nasconde le azioni effettive dentro modali secondarie.
2. **La catenazione multi-modale disorienta l'atleta [CONSOLIDATO/VERIFICATO]:** aprire `Hub -> Generatore -> Personalizza -> Catalogo WOD` (fino a 3–4 dialog impilati) rompe il modello mentale e appesantisce la navigazione su mobile.
3. **Tre intenti utente reali guidano ogni ingresso [CONSOLIDATO]:**
   - *Voglio una proposta automatica adattata al mio contesto* (`Genera`);
   - *Voglio scegliere un WOD noto CrossFit / Benchmark / Navy SEAL* (`Catalogo WOD`);
   - *Voglio scrivere o rifinire manualmente un circuito* (`Crea / Modifica`).
4. **L'inventario attrezzatura appartiene al Generatore, non all'intera area METCON [DIREZIONE APPROVATA]:** aprire *Catalogo WOD* o *Crea / Modifica* non deve mai essere bloccato o intimidito dalla mancata configurazione dell'inventario.
5. **Esiste un disallineamento tra *Allenati* / *ActiveWorkout* e *Schede* [VERIFICATO]:** `RoutineEditorModal` mantiene un `<select>` movimenti limitato, una `<select>` WOD grezza (con etichetta fuorviante e senza RX/Scaled né ricerca) e copia testuale diversa da `MetconCustomizerModal`.
6. **Copy obsoleta ed eterogenea riduce la comprensibilità [VERIFICATO]:** riferimenti ancora vivi a `9-15'` (nonostante `R5.1` e `MCP-3` consentano fino a 35 min), sigle inglesi non tradotte e gergo tecnico-ingegneristico nei controlli ordinari.
7. **La separazione Engine / Application / UI e i vincoli di integrità dei dati sono non negoziabili [CONSOLIDATO]:** la semplificazione UI non deve intaccare il determinismo del generatore, `durationSec`, la validazione temporale `MCP-3`, gli snapshot `S1-R`/`S1-U`/`S2`/`S3`, la protezione `INTERVAL` né i dati eseguiti in corso.
8. **Il flusso di esecuzione live (`MetconSection`) funziona già bene come player isolato [VERIFICATO]:** il problema primario è nella fase di **scoperta, generazione, scelta WOD e modifica**, non nel timer esecutivo di `MetconSection` (salvo il riallineamento della copy `Alternating Station / All Movements` in `MetconSection.tsx:1464` e del pulsante modifica che apre il nuovo workspace).

---

## 4. Differenze e risoluzione delle divergenze

### 4.1 Divergenza 1 — Top-level a 3 tab (`Genera | Catalogo WOD | Crea / Modifica`) vs 2 macro-aree (`Costruisci (Genera / Manuale)` + `Catalogo WOD`)

| Criterio di valutazione | Opzione A: 3 tab paritarie (`Genera \| Catalogo WOD \| Crea / Modifica`) | Opzione B: 2 aree (`Costruisci [Genera/Manuale]` + `Catalogo WOD` separato) |
|---|---|---|
| **Numero di tap per raggiungere ciascun intento** | **1 tap diretto** per tutte e 3 le modalità (visibili immediatamente nello switcher principale). | 1 tap per `Costruisci` / `Catalogo`, **+1 tap di sotto-switcher** per passare da `Genera` a `Manuale` (e viceversa). |
| **Profondità gerarchica su smartphone (~360px)** | **1 solo livello di tab** in testa al workspace. | **2 livelli di navigazione** (Area top + sub-tab `Genera/Manuale`), con rischio di doppio header e meno spazio verticale utile su 360px. |
| **Continuità stato `Genera -> Modifica` e `Catalogo -> Modifica`** | Passaggio immediato tra le 3 tab con **stato bozza condiviso** e banner/azione esplicita *"Personalizza questa proposta"* che sposta alla tab `Crea / Modifica`. | `Catalogo WOD -> Modifica` richiede comunque cambio d'area cross-container verso `Costruisci > Manuale`, rendendo il confine tra le 2 aree asimmetrico. |
| **Coerenza con il contesto *Schede* e *Allenamento attivo*** | Lo stesso componente a 3 tab copre tutti e 3 i contesti (`standalone`, `planned`, `executed`) senza cambiare alberatura. | In *Schede* / *Allenamento attivo* un sotto-tab dentro `Costruisci` risulta più verboso per editare rapidamente un Metcon già esistente. |

**Risoluzione adottata [PROPOSTO — da confermare in §19 D1]:**  
Si sceglie **Opzione A — Workspace unico a 3 modalità paritarie (`Genera` | `Catalogo WOD` | `Crea / Modifica`)**, perché:
1. Riduce di 1 livello la navigazione su mobile evitando tab dentro tab.
2. Tratta *Generazione guidata*, *Scelta WOD da catalogo* e *Composizione manuale* come tre percorsi alla pari sullo stesso **draft METCON condiviso**.
3. Permette all'utente di passare in 1 solo tap da una proposta generata o da un WOD del catalogo alla rifinitura manuale in `Crea / Modifica`, mantenendo lo stato e senza aprire seconde o terze modali sovrapposte.

### 4.2 Divergenza 2 — Ruolo e visibilità dell'inventario attrezzatura

- **Posizione da evitare:** bloccare l'ingresso all'area METCON con un prerequisito globale di inventario o enfatizzare l'inventario nell'header principale come passo obbligatorio per usare WOD o editor manuale.
- **Posizione adottata [DIREZIONE APPROVATA + PROPOSTO]:**
  1. L'inventario **non blocca mai** né `Catalogo WOD` né `Crea / Modifica`.
  2. Dentro `Genera`, lo stato dell'attrezzatura è mostrato con una strip compatta e leggibile (es. `Attrezzatura: Palestra completa` / `Solo corpo libero` / `Attrezzatura non configurata`) con azione diretta `Configura` che apre `MetconInventoryModal` (sopra il workspace via `ModalShell` LIFO).
  3. Se in `Genera` l'inventario risulta `unspecified` o vuoto/invalido (`inventory_unspecified_requires_explicit_user_action`), `Genera` **non applica fallback silenziosi** (regola di integrità dati §5/§9): mostra invece una card inline azionabile dentro la tab `Genera` con due scelte esplicite: `Configura attrezzatura` oppure `Usa solo corpo libero`, consentendo la generazione immediata al clic senza uscire dal flusso.

### 4.3 Divergenza 3 — Scelta del tab iniziale all'apertura

- Da *Allenati* (`standalone`, nessun Metcon precedente): apre su **`Genera`** (tab 1) con preview o generazione rapida pronta.
- Da *Schede* (`RoutineCreatorModal` `metcon_only`) / *RoutineEditorModal* senza Metcon: apre su **`Genera`** (con accesso 1-tap a `Catalogo WOD` o `Crea / Modifica`).
- Da *RoutineEditorModal* o *Allenamento attivo* (`MetconSection`) quando esiste **già un Metcon configurato**: apre su **`Crea / Modifica`** (così l'atleta modifica subito i movimenti/parametri o vede la protezione esecuzione, pur avendo `Genera` e `Catalogo WOD` a 1 tap di distanza).

---

## 5. Architettura UX scelta e motivazioni

### 5.1 Concetto: `METCON WORKSPACE`

Un'unica superficie chiamata **`METCON WORKSPACE`** (titolo utente: **`Metcon & WOD`** o **`Circuito Metcon`** in base al contesto, senza perdere chiarezza) strutturata in **4 bande verticali fisse/prevedibili**:

```
┌─────────────────────────────────────────────────────────────┐
│ 1. HEADER CONTESTUALE                                       │
│    Titolo + sottotitolo contesto + [✕ Chiudi]               │
├─────────────────────────────────────────────────────────────┤
│ 2. SWITCHER A 3 MODALITÀ PARITARIE                          │
│    [ Genera ]  |  [ Catalogo WOD ]  |  [ Crea / Modifica ]  │
├─────────────────────────────────────────────────────────────┤
│ 3. BODY SCROLLABILE DELLA MODALITÀ ATTIVA                   │
│    - Badge stato bozza corrente (se presente / modificata)  │
│    - Contenuto specifico della modalità selezionata         │
│    - Diagnostica contestuale (Banner D1/D3 quando rilevante)│
├─────────────────────────────────────────────────────────────┤
│ 4. FOOTER AZIONI CONTESTUALI (sticky)                       │
│    Azioni primarie/secondarie fornite dal Context Adapter   │
└─────────────────────────────────────────────────────────────┘
```

### 5.2 Motivazioni progettuali

1. **Zero nesting tra modalità METCON:** passare da generazione a catalogo a personalizzazione è uno **switch di vista sullo stesso layer**, non uno stack di 3 dialog uno sull'altro. Le uniche sotto-modali ammesse sopra il workspace restano `MetconInventoryModal`, `ExercisePickerModal` (con eventuale `ExerciseFormModal` per creare una variante custom) e il picker/dialog di destinazione scheda, tutte gestite tramite `ModalShell` LIFO.
2. **Separazione tra *scegli/genera* e *applica/avvia*:** il body produce o modifica la configurazione (`draftMetcon`), mentre il footer esegue l'azione di destinazione appropriata al contesto (`Avvia subito`, `Salva in scheda`, `Applica alla scheda`, `Applica alla seduta`).
3. **Coerenza cross-contesto:** ciò che l'utente impara in *Allenati* è identico al 100% a ciò che trova dentro *Schede* e durante *Allenamento attivo*.
4. **Progressive disclosure rigorosa:** i controlli base (formato, durata, solo corpo libero, numero esercizi) sono in primo piano; i parametri avanzati (profilo di condizionamento, intensità, livello tecnico) stanno in un pannello espandibile `Opzioni avanzate` (chiuso di default ma accessibile con 1 tap); i dettagli tecnici algoritmici (`Dettagli tecnici`) restano chiusi di default dentro `MetconGenerationDiagnosticsBanner`.

---

## 6. Descrizione delle tre modalità

### 6.1 Modalità 1 — `Genera` (Programmazione guidata)

**Obiettivo atleta:** ottenere rapidamente una proposta METCON coerente con tempo disponibile, attrezzatura, eventuale affaticamento di seduta/scheda e regola pallavolo, con piena trasparenza e controllo.

**Elementi chiave:**
1. **Barra stato contesto & attrezzatura (compatta):**
   - Pill attrezzatura attiva (es. `Attrezzatura: Palestra` / `Solo corpo libero` / `Da configurare`) con link `Modifica inventario` (apre `MetconInventoryModal`).
   - Pill regola Pallavolo **solo se attiva (`playedVolleyballFriday === true`)** o nota compatta di contesto (vedi §12).
   - Se in contesto `planned` o `executed`, riassunto compatto in 1 riga del lavoro di riferimento (es. `Contesto seduta: Squat + Panca completati` oppure `Lavoro pianificato: 4 esercizi`), senza mascherare le differenze tra lavoro completato e pianificato.
2. **Controlli essenziali (sempre visibili, touch target `>= 44px`):**
   - **Formato:** `Automatico` | `AMRAP` | `For Time` | `EMOM` (solo i formati effettivamente supportati dal generatore deterministico).
   - **Durata / Time cap:** `Automatica (es. 10-20 min)` oppure preset rapidi + selettore numerico libero coerente con la policy `MCP-3` (fino a 35 minuti / 2100s per il blocco METCON generato; nessun testo `9-15'`).
   - **Numero esercizi:** `Automatico` | `2` | `3`.
   - **Toggle rapido:** `Solo corpo libero` (corrisponde a `loadMode === 'none'`) vs `Pesi e macchine disponibili`.
   - **Sezione collassabile `Opzioni avanzate (Profilo, Intensità, Livello)`:** riutilizza `MetconGenerationOptionsPanel` con etichette italiane chiare (vedi §13).
3. **Azione di generazione:**
   - CTA chiara: `Genera proposta` / `Rigenera` (mantiene il determinismo tramite seed e `catalogFingerprint`).
   - Se `inventory` è `unspecified` e l'utente non ha attivato `Solo corpo libero`, banner inline azionabile: *“Per generare con pesi e attrezzi seleziona cosa hai a disposizione, oppure genera a corpo libero.”* con due bottoni diretti (`Configura attrezzatura`, `Genera solo corpo libero`).
4. **Card Proposta Generata + Azioni sulla proposta:**
   - Titolo, badge formato (`AMRAP`, `For Time`, `EMOM` con `A stazioni alternate` / `Tutti i movimenti insieme`), durata prescritta / time cap chiaramente etichettata (mai presentata come durata misurata), istruzioni sintetiche.
   - Lista movimenti con badge unità prescrittive (`Calorie`, `Metri`, `Secondi`, `Ripetizioni` — preservando `data-prescription-unit` e `durationSec` senza mai inventare valori mancanti).
   - `MetconGenerationDiagnosticsBanner` (con `hasStaleGenerationOptions` D3 e livello 1/2/3 invariati semanticamente).
   - Azione ponte esplicita sulla proposta: **`Modifica movimenti e parametri →`** che trasferisce la proposta in `Crea / Modifica` (tab 3) mantenendo `proposalOptionsSnapshot`, `generationMetadata` e stato bozza.

### 6.2 Modalità 2 — `Catalogo WOD` (Libreria CrossFit & Navy SEAL)

**Obiettivo atleta:** cercare, filtrare, confrontare RX vs Scaled e caricare uno dei 64 WOD storici (CrossFit Girls, Hero, Navy SEAL, ecc.) senza dover configurare inventari o passare per finestre secondarie.

**Elementi chiave:**
1. **Ricerca e filtri rapidi (senza prerequisito inventario):**
   - Campo di ricerca testuale (nome, movimento, categoria, attrezzatura).
   - Chip orizzontali scorrevoli di categoria (`Tutti`, `CrossFit`, `Hero`, `Navy SEAL`, `Corpo libero`, `Con bilanciere`, ecc. allineati ai dati reali di `src/data/navySealWods.ts`).
2. **Lista / Card WOD pulite su mobile:**
   - Nome WOD, badge formato reale (`AMRAP`, `For Time`, `EMOM`, `Giri a tempo`, `Tabata`, ecc.), time cap o durata prevista quando definita.
   - Selettore compatto **`RX`** / **`Scaled`** quando disponibile sul WOD, con preview immediata dei movimenti risultanti e dell'attrezzatura richiesta (solo informativa, mai bloccante).
   - **Due azioni per card selezionata (o pannello dettaglio inline):**
     - **Azione primaria di selezione:** `Seleziona WOD` -> carica il WOD come bozza attiva del workspace (mostrando subito la barra bozza / abilitando il footer contestuale `Avvia subito` / `Applica alla scheda` / `Applica alla seduta`).
     - **Azione di rifinitura:** `Carica e modifica` -> carica il WOD nella bozza attiva e apre direttamente `Crea / Modifica` (tab 3) per scalare un peso o sostituire un movimento.

### 6.3 Modalità 3 — `Crea / Modifica` (Composizione e rifinitura manuale)

**Obiettivo atleta:** costruire da zero un Metcon personalizzato oppure modificare nei dettagli una proposta generata / un WOD scelto dal catalogo / il Metcon già salvato nella scheda o nella seduta attiva.

**Elementi chiave:**
1. **Banner contestuali di protezione dati (quando applicabili):**
   - **Protezione esecuzione live (`hasMetconExecutionEvidence`):** in contesto `executed`, se il WOD ha già timer avviato o round/ripetizioni registrati, mostra banner di avviso esplicito e protegge i progressi registrati secondo le invarianti esistenti (`MetconCustomizerModal`).
   - **Protezione `INTERVAL` strutturato (`type === 'interval'`):** se il circuito usa `intervalSequence` strutturato, mantiene protetti gli attributi strutturali non editabili inline in sicurezza (es. `Tipo`, `intervalSequence`, `intervalState`) mostrando avviso chiaro in sola lettura e **preservando sempre la semantica temporale MCP-3-F** (nessuna copia di `prescribedDurationSec` dentro `timeCapSec`).
   - **Banner diagnostico ereditato (`MetconGenerationDiagnosticsBanner`):** visibile se la bozza deriva da `Genera`, con rilevamento D1 (invalidazione diagnostica/metadata su modifica strutturale dei movimenti o del formato) e D3 (`hasStaleGenerationOptions`, `role="note"`).
2. **Intestazione circuito & preset opzionali non invasivi:**
   - Campo `Nome circuito` (placeholder chiaro es. `Es. Circuito conditioning parte finale`).
   - Barra **`Modelli rapidi`** discreta e opzionale (es. `AMRAP 12'`, `EMOM 10'`, `For Time 3 giri`, `Tabata 4'`) utile quando si parte da zero; non sostituisce il tab `Genera`.
3. **Configurazione formato (semantica fedele a §8.3 Istruzioni Permanenti):**
   - Selettore formato con nomenclatura chiara e parametri specifici per ogni protocollo:
     - `AMRAP`: `Durata lavoro (min)` (`timeCapSec` == finestra AMRAP).
     - `For Time`: `Giri previsti` + toggle opzionale `Limite di tempo (Time Cap)` con minuti dedicati.
     - `EMOM`: `Durata singolo intervallo` (`30s` / `45s` / `60s` / `90s` / `120s`), `Numero giri`, e scelta esplicita **`A stazioni alternate`** (`alternating_station`, 1 esercizio a giro) vs **`Tutti i movimenti insieme`** (`all_movements`, con nota informativa chiara quando i movimenti sono 6 come da `MCP-3-D`).
     - `Giri a tempo` (`rounds_cap`): `Finestra di lavoro (min)` + `Giri di riferimento` (distinti da `For Time`).
     - `Tabata` (`tabata`): `Numero round` (default 8) con lavoro/recupero strutturati (mai ridotto a circuito generico).
     - `Libero` (`free`): durata/note libere.
     - `Intervalli` (`interval`): visualizzazione strutturata in sola lettura per circuiti `intervalSequence` esistenti (con `timeCapSec` opzionale e mai derivato da `prescribedDurationSec`).
4. **Lista movimenti con aggiunta/sostituzione tramite `ExercisePickerModal` [PROPOSTO]:**
   - Rimozione delle vecchie `<select>` piatte in `MetconCustomizerModal` e `RoutineEditorModal`: i pulsanti `Aggiungi movimento` e `Sostituisci` aprono il componente già esistente `ExercisePickerModal` (con ricerca, filtri per categoria/attrezzo, `QuickPicks`, esclusione automatica delle varianti archiviate `isArchived`, e collegamento diretto a `ExerciseFormModal` per creare esercizi personalizzati).
   - Le varianti archiviate già presenti in un Metcon salvato o storico restano **leggibili con badge non bloccante `Archiviato`** (invariante `u2bExerciseManagementAndArchiving.test.tsx`).
   - Per ciascun movimento in lista:
     - Tipo prescrizione chiaro (`Ripetizioni`, `Calorie`, `Metri`, `Secondi`) con riconciliazione/pulizia di `durationSec` quando cambia `repsOrDist` (invariante `M.4.3.4-B3`, nessuna riapertura di B3!).
     - Carico (`kg`, opzionale) coerente con i limiti `METRIC_LIMITS` (`c81cNumericLimitsAndInputs.test.tsx`).
     - Riordino / sostituzione / eliminazione con target touch `>= 44px`.

---

## 7. Wireframe testuali (Mobile ~360px e Desktop >= 768px)

### 7.1 Layout cornice Workspace (Mobile ~360px)

```text
+------------------------------------------+
| Metcon & WOD                         [X] |
| Allenamento libero  [o Scheda: Push]     |
+------------------------------------------+
| [  Genera  ] [Catalogo WOD] [Crea/Mod.]  |
+------------------------------------------+
|  ... BODY SCROLLABILE DELLA MODALITÀ ... |
|                                          |
+------------------------------------------+
| [ A seconda del contesto: Footer CTA ]   |
+------------------------------------------+
```

Su Desktop (`>= 768px`, dentro `ModalShell` `max-w-3xl` o pannello `RoutineEditorModal`):
- Header e switcher a 3 segmenti restano orizzontali su una singola riga.
- In `Genera`, controlli (sinistra) e anteprima proposta + diagnostica (destra) possono disporsi in 2 colonne (`grid-cols-1 md:grid-cols-12`) quando lo spazio supera `768px`, mantenendo 1 colonna verticale su smartphone.

### 7.2 Vista Mobile Modalità `Genera`

```text
+------------------------------------------+
| Attrezzatura: Palestra completa  [Cambia]|
| [!] Regola Pallavolo attiva (Venerdi)    |
+------------------------------------------+
| FORMATO                                  |
| (Auto) [AMRAP] [For Time] [EMOM]         |
|                                          |
| DURATA                                   |
| (Auto) [10'] [15'] [20'] [Altro: __ min] |
|                                          |
| ESERCIZI          ATTREZZI               |
| (Auto) [2] [3]    [Solo corpo libero]    |
|                                          |
| v Opzioni avanzate (Profilo, Intensita)  |
|------------------------------------------|
| [         Genera proposta         ]      |
+------------------------------------------+
| PROPOSTA GENERATA                        |
| Circuito Metabolico 15' - AMRAP          |
| Durata target: 15 min                    |
|  1. Air Bike          15 kcal   [Calorie]|
|  2. Kettlebell Swing  15 rip   [Ripetiz.]|
|  3. Burpees           10 rip   [Ripetiz.]|
|                                          |
| [i] Banner diagnostico (se presente)     |
| > Dettagli tecnici (chiuso)              |
|                                          |
| [ Modifica movimenti e parametri -> ]    |
+------------------------------------------+
| FOOTER CONTESTUALE (es. Standalone):     |
| [ Salva in scheda ]   [ Avvia subito > ] |
+------------------------------------------+
```

### 7.3 Vista Mobile Modalità `Catalogo WOD`

```text
+------------------------------------------+
| [ Q Cerca WOD o movimento...           ] |
| (Tutti) [CrossFit] [Hero] [Navy SEAL]    |
+------------------------------------------+
| +--------------------------------------+ |
| | MURPH                        [For T.]| |
| | Cap 60 min · Corpo libero / Gilet    | |
| | [ RX ] (Scaled)                      | |
| | 1600m Corsa · 100 Pull-up · 200 Push | |
| | 300 Squat · 1600m Corsa              | |
| | [Carica e modifica]  [Seleziona WOD] | |
| +--------------------------------------+ |
| +--------------------------------------+ |
| | CINDY                        [AMRAP] | |
| | 20 min · Corpo libero                | |
| | ...                                  | |
+------------------------------------------+
| WOD selezionato: Murph (RX)              |
| [ Salva in scheda ]   [ Avvia subito > ] |
+------------------------------------------+
```

### 7.4 Vista Mobile Modalità `Crea / Modifica`

```text
+------------------------------------------+
| [i] Bozza da: Proposta generata (o WOD)  |  <- + avvisi execution/INTERVAL/D1/D3
+------------------------------------------+
| NOME CIRCUITO                            |
| [ AMRAP 15' - Condizionamento          ] |
|                                          |
| MODELLI RAPIDI: [AMRAP 12'] [EMOM 10']   |
|                                          |
| FORMATO & TEMPI                          |
| [AMRAP v]   Durata lavoro: [ 15 ] min    |
| (o per EMOM: Intervallo [60s] · Giri [5] |
|  Modalita: (A stazioni alt.) [Tutti ins.])|
|------------------------------------------|
| MOVIMENTI (3)       [+ Aggiungi esercizio]|
| +--------------------------------------+ |
| | 1. Air Bike                          | |
| | [Calorie v] [ 15 ]  Carico: [--] kg  | |
| | [Sostituisci]            [Rimuovi]   | |
| +--------------------------------------+ |
| | 2. Kettlebell Swing                  | |
| | [Ripetiz.v] [ 15 ]  Carico: [16] kg  | |
| | [Sostituisci]            [Rimuovi]   | |
| +--------------------------------------+ |
|------------------------------------------|
| FOOTER CONTESTUALE (es. Executed):       |
| [ Annulla ]      [ Applica alla seduta ] |
+------------------------------------------+
```

---

## 8. Flussi completi per i tre contesti

### 8.1 Contesto 1 — *Allenati* (`standalone`)

- **Ingresso:** dalla scheda `Allenati` in `App.tsx`, clic su `Apri Metcon & WOD` (una sola card chiara senza testo `9-15'`).
- **Apertura:** apre direttamente `MetconWorkspaceModal` (che sostituisce `MetconHubModal` + catena `MetconGeneratorModal` -> `MetconCustomizerModal` -> `NavySealWodsModal`) sulla tab `Genera`.
- **Percorsi possibili senza mai aprire seconde modali METCON:**
  1. *Generazione diretta:* l'utente regola eventuali filtri -> `Genera proposta` -> clicca `Avvia subito` (crea sessione attiva METCON e porta in cima al tab `Allenati`) oppure `Salva in scheda` (apre selettore scheda/nuova scheda).
  2. *Generazione + ritocco:* `Genera proposta` -> `Modifica movimenti e parametri ->` (passa a tab `Crea / Modifica` con bozza precompilata) -> modifica carico/ripetizioni/esercizio -> `Avvia subito` o `Salva in scheda`.
  3. *Catalogo WOD:* clic tab `Catalogo WOD` -> cerca/sceglie WOD RX o Scaled -> `Seleziona WOD` -> `Avvia subito` o `Salva in scheda`, oppure `Carica e modifica` -> tab `Crea / Modifica` -> `Avvia subito`.
  4. *Manuale puro:* clic tab `Crea / Modifica` -> sceglie modello rapido o compila da zero -> `Aggiungi esercizio` (usa `ExercisePickerModal`) -> `Avvia subito` o `Salva in scheda`.

### 8.2 Contesto 2 — *Schede* (`planned`)

- **Ingresso A (`RoutineCreatorModal` -> `Solo Metcon / WOD`):**
  - Attualmente in `RoutinesView.tsx:290-308` crea la routine vuota e apre `RoutineEditorModal` sul tab `Struttura`.
  - **Con UX-2:** `RoutineEditorModal` accetta `initialTab?: 'structure' | 'metcon' | 'cardio'`. Quando `blankMode === 'metcon_only'`, apre direttamente il tab `Metcon / WOD` (`initialTab="metcon"`).
  - Inoltre `RoutineCreatorModal` va migrato a `ModalShell` (oggi usa `<div className="fixed inset-0 z-50">` grezzo, come rilevato dall'analisi su `RoutineCreatorModal.tsx:167-170`).
- **Ingresso B (`RoutineEditorModal` -> tab `Metcon / WOD`):**
  - Elimina il vecchio editor parallelo inline (bottone `Genera Metcon (9-15')`, `<select>` WOD grezza con solo parte delle opzioni e senza RX/Scaled, `<select>` manuale piatto).
  - Incorpora `MetconWorkspaceContent` (modalità embedded senza seconda `ModalShell`, dentro il pannello della tab `Metcon / WOD`):
    - Se la scheda ha già un Metcon salvato -> parte su `Crea / Modifica`.
    - Se la scheda non ha Metcon -> parte su `Genera` (con `Catalogo WOD` e `Crea / Modifica` a 1 tap).
  - Passa `contextMode="planned"` costruito dagli esercizi pianificati nella scheda + `playedVolleyballFriday` + `inventory`, applicando gli avvisi D1/D3 al salvataggio/cambio contesto della scheda.
  - Il salvataggio definitivo sulla scheda resta controllato dai bottoni del tab (`Applica alla scheda` / `Rimuovi Metcon` sulla bozza -> `Salva Modifiche` di `RoutineEditorModal`, oppure aggiornamento diretto dello stato bozza `metconConfig` della routine esattamente come oggi così da mantenere intatto il flusso di `Salva Modifiche` e `Annulla` di `RoutineEditorModal`).

### 8.3 Contesto 3 — *Allenamento attivo* (`executed`)

- **Ingresso A (nessun Metcon nella seduta attiva):** nella tab Metcon di `ActiveWorkoutView.tsx:3317-3328`, il pulsante apre `MetconWorkspaceModal` con `contextMode="executed"` sulla tab `Genera`.
- **Ingresso B (Metcon già presente in `ActiveWorkoutView` / `MetconSection`):** `MetconSection` resta il **player operativo** (timer, round, intervalli, skip, completamento). Il pulsante `Personalizza` / `Modifica` (`onOpenCustomizer` in `ActiveWorkoutView.tsx:3314`) apre `MetconWorkspaceModal` con `contextMode="executed"` sulla tab `Crea / Modifica`.
- **Invarianti critiche in `executed`:**
  - `analyzeMetconContext` riceve la `WorkoutSessionLog` corrente distinguendo rigorosamente **lavoro già completato (`sets.some(s => s.completed)`)** da **lavoro ancora pianificato/non eseguito**.
  - Se `hasMetconExecutionEvidence(currentMetcon)` è vero, la sostituzione completa da `Genera` o `Catalogo WOD` richiede conferma esplicita (o protegge i progressi già registrati), impedendo sovrascritture accidentali dei dati completati (regola §5.8 Istruzioni Permanenti).
  - Chiusura / applicazione in `ActiveWorkoutView` aggiorna `activeSession.metconLog` preservando `resolveMetconExecutionStatus` (`ActiveWorkoutView.tsx:3304`).

---

## 9. Stato condiviso e trasferimento tra modalità

### 9.1 Modello unico dello stato bozza (`MetconWorkspaceDraftState`)

**[PROPOSTO]:** Tutta la sessione aperta dentro `METCON WORKSPACE` condivide un unico stato tipizzato controllato:

```ts
export type MetconWorkspaceTab = 'generate' | 'catalog' | 'edit';

export interface MetconWorkspaceDraftState {
  activeTab: MetconWorkspaceTab;
  // Configurazione in bozza pronta per essere avviata/applicata
  draftMetcon: MetconResultLog | null;
  draftOrigin: 'none' | 'generated' | 'wod_catalog' | 'manual' | 'existing';
  // Stato del pannello Genera (preservato quando si cambia tab e si torna indietro!)
  generatorFilters: MetconGeneratorFilterState;
  generatorOptions: MetconGenerationUiOptions;
  lastGeneratedResult: GeneratedMetcon | null;
  // Tracciamento D1 / D3 / Riproducibilita
  diagnostics: MetconUiDiagnosticsState | null;
  proposalOptionsSnapshot: MetconGenerationOptionsSnapshot | null;
  proposalRevision: number;
  generationMetadata: MetconGenerationMetadata | null; // seed, catalogFingerprint, rulesVersion, timestamp
  isGenerationInvalidated: boolean; // D1: modificato manualmente in Crea/Modifica o context mismatch
  hasContextChangedSinceProposal: boolean; // D3: context/volleyball/inventory cambiati in Schede o Genera
}
```

### 9.2 Regole di trasferimento tra le 3 modalità

| Transizione | Comportamento su stato e invarianti |
|---|---|
| **`Genera` -> `Crea / Modifica`** (via click `Modifica movimenti e parametri` o cambio tab quando esiste `lastGeneratedResult` e `draftOrigin === 'none' \| 'generated'`) | Trasferisce `draftMetcon`, `diagnostics`, `proposalOptionsSnapshot`, `currentGenerationOptions`, `generationMetadata`. **Non resetta `generatorFilters`** così tornando su `Genera` l'utente ritrova i propri filtri. |
| **Modifiche dentro `Crea / Modifica`** | Applica la logica strutturale pura `hasStructuralMetconMovementChange` / `hasStructuralMetconConfigChange` (estratta da `RoutineEditorModal.tsx` e `MetconCustomizerModal.tsx`): <br>• Edit non strutturali (es. titolo, note) preservano `diagnostics` e `generationMetadata`. <br>• Modifiche strutturali (aggiunta/rimozione/cambio movimento, cambio `type`, cambio `repsOrDist` con riconciliazione `durationSec`, cambio timing chiave) attivano **invalidazione D1**: rimuovono i vecchi metadata di proposta generata (`diagnostics = null`, `proposalOptionsSnapshot = null`, `generationMetadata = undefined` sulla bozza applicata) in modo da non attribuire diagnostiche del generatore a un circuito modificato a mano. |
| **`Catalogo WOD` -> `Crea / Modifica` / `Genera`** | `Seleziona WOD` o `Carica e modifica` popola `draftMetcon` con `draftOrigin = 'wod_catalog'`, imposta `diagnostics = null` e `generationMetadata = undefined` (non è una proposta del generatore). |
| **Cambio contesto (Schede / Allenamento / Regola Pallavolo / Inventario)** | Quando una bozza ha `proposalOptionsSnapshot` o snapshot di contesto associato (`RoutineMetconContextSnapshot`), la variazione dei filtri `Genera`, del `playedVolleyballFriday` o degli esercizi di contesto attiva `hasStaleGenerationOptions` (avviso **D3** con **`role="note"`** — MAI `role="status"` — testo `METCON_STALE_OPTIONS_MESSAGE`). |
| **`INTERVAL` strutturato (`type === 'interval'`)** | `intervalSequence` e `intervalState` vengono preservati intatti nel passaggio tra tab e in applicazione finale. In conformità a **MCP-3-F (F-01/F-02/F-03)**, `prescribedDurationSec` non viene MAI copiato in `timeCapSec`; valori invalidi di `timeCapSec` (`<= 0`, `NaN`, `Infinity`) vengono sanificati a `undefined`. |
| **Snapshot semantici (`S1-R`, `S1-U`, `S2`, `S3`)** | Il workspace non riscrive né reinterpreta snapshot storici; eventuali contesti storici letti dal motore rispettano rigorosamente i contratti `S1-R`/`S1-U`/`S2`/`S3` già esistenti in `metconContextAnalyzer.ts`. |

---

## 10. Azioni finali contestuali (Destination Adapter)

Per mantenere il motore e la UI del workspace completamente agnostici rispetto alla destinazione finale, il footer riceve un **Context Destination Adapter**:

| Contesto | Stato bozza richiesto | Azione Primaria | Azione Secondaria | Azione Extra / Note |
|---|---|---|---|---|
| **`standalone`** (*Allenati*) | `draftMetcon !== null` e valido (e persistibile se da `Genera`) | **`Avvia subito`** (`onStartSession`: crea sessione live in `WorkoutContext` con `startMetconSession` / equivalente e porta al top tab `Allenati`) | **`Salva in scheda`** (apre picker scheda esistente o creazione nuova scheda con questo Metcon, come oggi in `MetconGeneratorModal` / `NavySealWodsModal`) | Se nessuna bozza selezionata ancora in `Catalogo WOD` o `Genera` senza proposta: footer disabilitato con indicazione chiara (*"Genera una proposta o scegli un WOD"*). |
| **`planned`** (*Schede / `RoutineEditorModal`*) | `draftMetcon !== null` e valido (o rimozione) | **`Applica alla scheda`** (aggiorna lo stato `metconConfig` + `metconGenerationMetadata` nella routine in editing usando `toMetconConfig` o equivalente validato) | **`Rimuovi Metcon`** (solo se la scheda ha già un Metcon salvato, con conferma se necessario) | Nessuna duplicazione di "Salva scheda" dentro la tab: l'utente salva l'intera scheda dal footer di `RoutineEditorModal` (`Salva Modifiche`). |
| **`executed`** (*Allenamento attivo*) | `draftMetcon !== null` e valido | **`Applica alla seduta`** (invoca `onApply` su `ActiveWorkoutView`, preservando `executionStatus` tramite `resolveMetconExecutionStatus`) | **`Annulla`** (chiude senza modificare `activeSession.metconLog`) | Se `hasMetconExecutionEvidence` è vero e l'utente sostituisce interamente il WOD (da `Genera` o `Catalogo WOD`), richiede conferma esplicita `ConfirmDialog` prima di sovrascrivere. |

---

## 11. Inventario e preferenze

### 11.1 Policy Inventario (`MetconInventoryModal` e stato `unspecified`)

1. **Separazione dall'area generale [DIREZIONE APPROVATA]:** né `Catalogo WOD` né `Crea / Modifica` richiedono o mostrano blocchi sull'inventario.
2. **Dentro `Genera` [PROPOSTO]:**
   - Un'intestazione compatta mostra lo stato reale dell'inventario letto da `WorkoutContext` (`STORAGE_KEYS.METCON_INVENTORY`, incluso in `Backup V2` `IronTrackBackupPreferences.metconInventory`).
   - Se `inventory.status === 'unspecified'` (utente nuovo o mai configurato) e `bodyweightOnly === false`:
     - Mostrare banner guidato non aggressivo all'interno di `Genera` con due CTA immediate: `Configura attrezzatura` (apre `MetconInventoryModal`) e `Usa solo corpo libero` (imposta il toggle su `true` e sblocca subito la generazione).
   - **Divieto assoluto di fallback silenziosi [CONSOLIDATO]:** se l'utente non sceglie né attrezzatura né solo corpo libero, non si assumono attrezzi impliciti.

### 11.2 Preferenze UI del Generatore in `localStorage` (proposta separata da Backup e Storico)

**Domanda UX-1:** salvare in `localStorage` le ultime preferenze UI del generatore?

**[PROPOSTO — richiede conferma in §19 D3]:**

- **Chiave dedicata UI-only:** aggiungere a `STORAGE_KEYS` in `src/utils/storagePersistence.ts` una chiave dedicata, es. `METCON_UI_PREFS: 'irontrack_metcon_ui_prefs_v1'`.
- **Campi ammessi (solo preferenze di filtro UI):**
  ```ts
  export interface MetconGeneratorUiPreferencesV1 {
    schemaVersion: 1;
    defaultFormatFilter: MetconTypeFilter;           // 'random' | 'amrap' | 'for_time' | 'emom'
    defaultDurationFilter: MetconDurationFilter;     // 'random' | number (min)
    defaultMovementCountFilter: MetconFunctionalCountFilter; // 'random' | 2 | 3
    defaultBodyweightOnly: boolean;
    defaultIntensity?: MetconIntensityLevel;
    defaultUserLevel: TechnicalComplexityLevel;
    advancedPanelExpanded?: boolean;
  }
  ```
- **Regole di separazione e sicurezza obbligatorie [CONSOLIDATO]:**
  1. **Escluso da `Backup V2` (`backupService.ts`):** `IronTrackBackupPreferences` resta invariato (`uiTheme`, `playedVolleyballFriday`, `prsResetAt`, `metconInventory`) così da non alterare `BACKUP_SCHEMA_VERSION = 2` né i test di round-trip backup senza fase autorizzata.
  2. **Escluso da `WorkoutSessionLog`, `MetconResultLog`, `MetconConfig`, `WorkoutRoutine`:** il salvataggio delle preferenze UI non modifica mai record storici, schede o risultati.
  3. **Escluso da `seed` e `catalogFingerprint`:** il determinismo del generatore continua a dipendere esclusivamente da `MetconGenerationRequest` + `catalogFingerprint` + `METCON_GENERATOR_RULES_VERSION`.
  4. **Validazione difensiva in lettura:** lettura/scrittura tramite `safeGetStorageItem` / `safeSetJson`; payload corrotti o durate fuori range vengono scartati silenziosamente ai soli default UI senza lanciare eccezioni.
  5. **Profilo di condizionamento (`profileId`):** **non persisterlo come default globale fisso** tra contesti diversi, perché il default intelligente dipende dal contesto (`standalone` -> `aerobic_endurance`, `planned`/`executed` -> profilo derivato dal contesto della seduta/scheda).

---

## 12. Regola Pallavolo (`playedVolleyballFriday`)

### 12.1 Stato verificato sul codice attuale

- **Fonte di verità:** `WorkoutContext` (`STORAGE_KEYS.VOLLEYBALL_FRIDAY`, boolean, default `false`, incluso in `Backup V2`).
- **Controlli utente già esistenti e protetti da test:**
  - `RoutinesView.tsx:85-105`: toggle con testo `'Regola Pallavolo (Venerdi)'` / `'Alleggerisce Squat e Hip Thrust al sabato (-25%)'` (verificato da `u1b1AccessibilityAndModalLifecycle.test.tsx:620-622`).
  - `SettingsModal.tsx:251-252`: voce informativa/stato `'Attiva (-25% Squat/Hip Thrust sabato)'` (verificata da `u1b1AccessibilityAndModalLifecycle.test.tsx:623-625`).
- **Uso effettivo in METCON:**
  - `analyzeMetconContext` accetta `playedVolleyballFriday` in tutti e 3 i contesti (`standalone`, `planned`, `executed`).
  - `MetconGeneratorModal` rigenera la proposta quando cambia `playedVolleyballFriday`; `RoutineEditorModal` attiva l'avviso di opzioni obsolete (`D3`) se cambia `playedVolleyballFriday` dopo una generazione.
  - **Problema attuale:** l'utente in `Genera` non vede in modo immediato se la Regola Pallavolo è attiva o sta influenzando il contesto prima di aprire i `Dettagli tecnici`.

### 12.2 Comportamento nel `METCON WORKSPACE` [PROPOSTO]

1. **Nessuna duplicazione di persistenza:** `playedVolleyballFriday` resta unicamente in `WorkoutContext`.
2. **Nessuna modifica ai testi protetti in `RoutinesView` e `SettingsModal`** (preservato il `-25%` testato in `u1b1`).
3. **Indicatore visivo contestuale dentro `Genera`:**
   - Quando `playedVolleyballFriday === true`, mostrare una pill informativa compatta nella barra contesto di `Genera`:  
     `Regola Pallavolo attiva (Venerdì)` (con tooltip/sottotitolo breve: *"Considerata nell'analisi del contesto di generazione"*).
   - Quando `playedVolleyballFriday === false`, non appesantire l'interfaccia (opzionale menzione discreta dentro `Opzioni avanzate` o in `Dettagli tecnici`).
4. **Decisione aperta (§19 D4):** confermare se nell'area `Genera` l'indicatore debba essere **solo informativo/link alle Impostazioni Schede** (raccomandato per semplicità) oppure includere anche uno switch rapido sincronizzato con `WorkoutContext`.

---

## 13. Nomenclatura e copy (Tabella di allineamento italiano per l'atleta)

Ogni voce nella tabella seguente è stata verificata direttamente nei sorgenti di `/app/applet`:

| Stato attuale (verificato nel codice) | Posizione / File | Nuova copy atleta (IT chiara) | Note / Impatto test |
|---|---|---|---|
| `Sfoglia WOD CrossFit e Navy SEAL, genera circuiti guidati 9-15' o crea un Metcon personalizzato.` | `src/App.tsx:695` | `Scegli un WOD CrossFit o Navy SEAL, genera un circuito su misura o creane uno manuale.` | Rimuove il riferimento obsoleto `9-15'` (superato da `R5.1` e `MCP-3`). |
| `AMRAP, For Time ed EMOM guidati da 9 a 15 min` | `src/components/MetconHubModal.tsx:161` | *(Componente rimosso/deprecato in favore di `MetconWorkspaceModal`)* | Sostituito dall'accesso diretto al workspace. |
| `1 Cardio (Cal) + 2/3 Funz.` | `src/components/MetconCustomizerModal.tsx:1054` | `Componi il tuo circuito` (sottotitolo: `Scegli formato, durata ed esercizi`) | Elimina dicitura falsa (`0..3` cardio e `secondi`/`metri`/`calorie`/`rip` già supportati). |
| `🎲 Genera Casuale (9-15')` | `src/components/MetconCustomizerModal.tsx:1063` | Sostituito dalla tab **`Genera`** + opzione modello rapido in `Crea / Modifica` | Rimuove emoji/testo `9-15'`. |
| `Genera Metcon (9-15')` | `src/components/RoutineEditorModal.tsx:2440` | Sostituito dalla tab **`Genera`** nel workspace Metcon integrato | **IMPATTO TEST ALTO:** ~18 test in `routineEditorMetconContextLifecycleB4`, `metconUiIntegrationM42`, `metconInventoryModal`, `metconGeneratorDeterminism` cliccano `/Genera Metcon \(9-15'\)/i`. Vedi §14 e §17 (`UX-2A`). |
| `Controlled` / `Challenging` / `Peak` / `Non specificata` | `src/utils/metconUiOptions.ts:211-214` | `Non specificata` / `Moderata (controllata)` / `Impegnativa` / `Massima (picco)` | I valori interni `'controlled' | 'challenging' | 'peak'` **non cambiano**; cambiano solo le `label`. |
| `Beginner` / `Intermediate` / `Advanced` | `src/utils/metconUiOptions.ts:221-223` | `Principiante` / `Intermedio` / `Avanzato` | I valori interni `'beginner' | 'intermediate' | 'advanced'` **non cambiano**. |
| `Alternating Station` | `MetconGeneratorModal.tsx:898`, `MetconCustomizerModal.tsx:1544`, `RoutineEditorModal.tsx:2709`, `MetconSection.tsx:1464` | `A stazioni alternate` (sottotitolo: `1 esercizio per minuto`) | **IMPATTO TEST MEDIO:** `metconHubCustomizerLifecycleB3.test.tsx:704` clicca `/Alternating Station/i`. |
| `All Movements` | `MetconGeneratorModal.tsx:897`, `MetconCustomizerModal.tsx:1563`, `RoutineEditorModal.tsx:2739`, `MetconSection.tsx:1464` | `Tutti i movimenti insieme` (sottotitolo: `Ogni round in ogni intervallo`) | **IMPATTO TEST MEDIO:** `metconHubCustomizerLifecycleB3.test.tsx:710` clicca `/All Movements/i`. |
| `Qualsiasi (Pesi + Ergometri)` / `Solo Corpo libero` | `MetconGeneratorModal.tsx` | `Con pesi e attrezzi` / `Solo corpo libero` | Da coordinare con aggiornamento selettori in `metconGeneratorModal.test.tsx` e `metconGeneratorLifecycleB2.test.tsx`. |
| `rounds_cap` / `Giri di riferimento Rounds Cap` / `Finestra Rounds Cap minuti scheda` | `MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx`, `metconUiOptions.ts:230` | `Giri a tempo` (`aria-label` chiarito: `Durata totale giri a tempo` / `Giri di riferimento`) | Mantiene distinta la semantica da `For Time` (§8.3). |
| `Metcon / SEAL` (tab in `RoutineEditorModal`) | `RoutineEditorModal.tsx` | `Metcon / WOD` | Copre CrossFit, Navy SEAL, generati e manuali. |
| `Seleziona WOD CrossFit o Navy SEAL` (`<select>` grezza in Schede) | `RoutineEditorModal.tsx` | Sostituito dalla tab **`Catalogo WOD`** ricercabile con RX/Scaled | Rimuove doppia implementazione. |
| Etichette engine/interne (`Regola di generazione`, `Fallback applicato`, `snapshot`, `time cap` senza contesto) | `MetconGenerationOptionsPanel.tsx`, `metconUiOptions.ts` | Nei banner principali: lingua naturale atleta (*"Durata target: 15 min"*, *"Proposta adattata con..."*). Nei `Dettagli tecnici` (collassati): precisione diagnostica completa. | Mantiene intatti tutti i `data-testid`, `data-profile-source`, `data-temporal-semantic-state`. |

---

## 14. Matrice test e dipendenze

### 14.1 Helper puri esportati da moduli UI (Dipendenza critica!)

Diversi test importano direttamente funzioni pure oggi ospitate dentro file React `.tsx`. In `UX-2A` vanno estratti in un modulo puro dedicato (`src/utils/metconContextLifecycle.ts`) lasciando **re-export compatibili** finché i test non siano aggiornati:

| Simbolo esportato | File sorgente attuale | Test che lo importano / verificano |
|---|---|---|
| `RoutineMetconContextSnapshot`, `createRoutineMetconContextSnapshot`, `areRoutineMetconContextSnapshotsEqual`, `hasStructuralMetconMovementChange`, `hasStructuralMetconConfigChange`, `computeNextRoutineMetconForTypeChange` | `src/components/RoutineEditorModal.tsx` | `src/tests/routineEditorMetconContextLifecycleB4.test.tsx` (diretto su snapshot, D1, D3, invalidazione su cambio tipo) |
| `hasStructuralMovementChange` | `src/components/MetconCustomizerModal.tsx` | `src/tests/metconHubCustomizerLifecycleB3.test.tsx` |
| `MetconGeneratorCustomizePayload` (tipo) | `src/components/MetconGeneratorModal.tsx` | Consumer `MetconHubModal` / futuri adapter `UX-2` |

### 14.2 File di test UI impattati e contratti protetti

Sono stati censiti 36 file di test nell'area METCON/UI; i principali file con dipendenze dirette dai componenti oggetto di unificazione sono:

| File di test | Contratti / selettori / invarianti verificati (evidenze dirette) | Rischio in UX-2 | Strategia di gestione in UX-2 |
|---|---|---|---|
| `src/tests/metconGeneratorModal.test.tsx` (928 righe) | Dialog `/Cardio & Funzionale/i`, close `/Chiudi finestra/i`, bottoni `'Rigenera Metcon'`, `/Genera Nuovo Metcon/i`, `/Solo Corpo libero/i`, `/Qualsiasi \(Pesi \+ Ergometri\)/i`, `/Filtri/i`, `/Personalizza/i`, `/Avvia Metcon/i`, `/^Salva$/i`, `'Configura inventario'`, label durata AMRAP/For Time/EMOM, badge `data-prescription-unit="calorie\|metri\|secondi\|ripetizioni\|legacy"` + icone lucide (`lucide-flame`, `lucide-activity`, `lucide-clock`, `lucide-repeat`). | **Alto** (cambia struttura modale e alcune label). | **Preservare** al 100% `data-prescription-unit` e contratti diagnostici; migrare i selettori testuali quando si attiva il nuovo workspace in `UX-2C`. |
| `src/tests/metconGeneratorLifecycleB2.test.tsx` (1188 righe) | D1 invalidazione `generationMetadata`, D3 `proposalOptionsSnapshot` + cambio opzioni, `playedVolleyballFriday` auto-rigenerazione, payload `onCustomize`, `toMetconConfig` gating `isPersistableToRoutine`. | **Alto** | Coprire gli stessi identici scenari su `MetconWorkspaceModal` + adapter `standalone`. |
| `src/tests/metconHubCustomizerLifecycleB3.test.tsx` (997 righe) | Dialog `'Metcon & WOD'`, `'Crea o Modifica Metcon'`, `'WOD CrossFit & Navy SEAL'`; D1 customizer su `hasStructuralMovementChange`; `'Alternating Station'` / `'All Movements'`; `hasMetconExecutionEvidence` in `ActiveWorkoutView`; handoff `Customizer -> NavySeal`. | **Alto** (elimina 4 modali in favore del workspace). | Trasformare gli scenari da test di passaggi multi-modali a test di passaggio **tra le 3 tab dello stesso workspace** preservando D1, evidence guard, `INTERVAL` e persistenza. |
| `src/tests/routineEditorMetconContextLifecycleB4.test.tsx` (1753 righe) | Tab `/Struttura/i`, `/Metcon \/ SEAL/i`, `/Cardio & Info/i`, `/Salva Modifiche/i`; `/Genera Metcon \(9-15'\)/i` (~15 occorrenze); context snapshot equality; D1/D3 nella routine; `data-testid="routine-metcon-*"`. | **Alto** | Estrarre gli helper puri in `UX-2A`; mantenere `data-testid="routine-metcon-*"`; aggiornare i click sui controlli nella sotto-fase `UX-2D`. |
| `src/tests/metconDiagnosticsBanner.test.tsx` (801 righe) | Tutti i `testIdPrefix` (`generator`, `customizer-metcon`, `routine-metcon`), `role="note"` su `*-stale-options-notice` (MAI `role="status"`), `role="alert"` su livello 1 (`*-generation-incomplete`, `*-protocol-incompatibility`, `*-temporal-violation`), `data-profile-source`, `aria-expanded` su `*-diagnostics-details-toggle`. | **Medio** | **Zero rotture richieste sui contratti del banner:** riutilizzare `MetconGenerationDiagnosticsBanner` invariato. |
| `src/tests/metconUiIntegrationM42.test.tsx` (510 righe) | Selettori `MetconGenerationOptionsPanel` (`'Profilo di condizionamento'`, `'Intensità generatore'`, `'Livello utente generatore'`), `min-h-[44px]`/`min-w-[44px]` touch target invariant, `/Genera Metcon \(9-15'\)/i`. | **Medio** | Mantenere `aria-label` stabili sui 3 `<select>` in `MetconGenerationOptionsPanel` anche se le `<option>` cambiano testo in italiano; aggiornare trigger in `RoutineEditorModal`. |
| `src/tests/metconInventoryModal.test.tsx` (795 righe) | Apertura `MetconInventoryModal` da `Genera` e `RoutineEditor`, `inventory-draft-status`, `ModalShell` stack LIFO, `playedVolleyballFriday` context interaction. | **Medio** | Aggiornare solo l'eventuale trigger bottone; mantenere `MetconInventoryModal` e suoi testid invariati. |
| `src/tests/u4cMetconConsolidation.test.tsx` (894 righe) | Consolidamento `ModalShell`, `Escape` LIFO, `inert`, scroll lock `getBodyScrollLockCount()`, stack `MetconHub -> Generator -> Customizer -> NavySeal`. | **Alto** | In `UX-2C`, sostituire il test della vecchia catena 4-modali con il test del nuovo workspace + stack LIFO con `MetconInventoryModal` / `ExercisePickerModal`. |
| `src/tests/u1b1AccessibilityAndModalLifecycle.test.tsx` (647 righe) | `ModalShell` `getActiveModalStack()`, focus trap `Tab`/`Shift+Tab`, `RoutinesView`/`SettingsModal` `-25%` Pallavolo. | **Basso** | **Invariato:** verificare che `MetconWorkspaceModal` e `RoutineCreatorModal` usino `ModalShell`. |
| `src/tests/metconExecutedContextUi.test.tsx` (528 righe) | Contesto `executed` in `ActiveWorkoutView`, differenza tra completato e pianificato, `hasMetconExecutionEvidence`. | **Medio** | Mantenere identica semantica applicativa; adattare eventuale apertura tab iniziale in `Crea / Modifica`. |
| `src/tests/mcp3fIntervalTemporalCleanup.test.tsx` (750 righe) | **F-01/F-02/F-03:** `MetconCustomizerModal` non copia `prescribedDurationSec` in `timeCapSec`; sanifica cap invalidi; editing titolo su `INTERVAL` con `'Applica alla Seduta'`. | **Medio** | **Invariante bloccante MCP-3-F:** migrare la stessa garanzia dentro `Crea / Modifica` prima di deprecare `MetconCustomizerModal`. |
| `src/tests/u2bExerciseManagementAndArchiving.test.tsx` (linee 803–914) | Varianti archiviate escluse dalle nuove selezioni ma leggibili con badge `'Archiviato'` nelle voci già presenti. | **Medio** | Garantito automaticamente usando `ExercisePickerModal` per nuove aggiunte/sostituzioni + badge `'Archiviato'` nella riga movimento esistente. |
| `src/tests/c81cNumericLimitsAndInputs.test.tsx` (linee 757–807) | Preservazione `distanceMeters` azzerato e ridigitato (non convertito in `caloriesKcal`), limiti numerici 3000 kcal / 50000 m, label `'Calorie o metri movimento 1'`. | **Medio** | Preservare i limiti `METRIC_LIMITS` e distinguere nettamente l'unità selezionata (`distanceMeters` vs `caloriesKcal` vs `durationSec` vs `repsNum`). |

---

## 15. Architettura software candidata

### 15.1 Principio di separazione dei layer

```
+-------------------------------------------------------------------+
| 1. PRESENTATION LAYER (React UI pura, zero logica dominio/scoring)|
|   - MetconWorkspaceModal (ModalShell + Header + Switcher + Footer)|
|   - MetconWorkspaceContent (orchestratore UI controllato 3 tab)   |
|   - MetconGenerateModeView                                        |
|   - MetconWodCatalogModeView (evoluzione di NavySealWodsModal)    |
|   - MetconEditorModeView (builder + modelli rapidi + row editor)  |
|   - Riuso: MetconGenerationOptionsPanel, DiagnosticsBanner,       |
|     ExercisePickerModal, MetconInventoryModal                     |
+---------------------------------+---------------------------------+
                                  | props / callbacks tipizzate
                                  v
+-------------------------------------------------------------------+
| 2. APPLICATION LAYER & CONTEXT ADAPTERS                           |
|   - metconWorkspaceAdapters.ts:                                   |
|     * buildStandaloneWorkspaceInput() / applyStandaloneAction()   |
|     * buildPlannedRoutineWorkspaceInput() / applyPlannedAction()  |
|     * buildExecutedSessionWorkspaceInput() / applyExecutedAction()|
|   - Gestione preferenze UI (metconUiPreferences.ts -> localStorage) |
|   - Conferme distruttive (ConfirmDialog su execution evidence)    |
+---------------------------------+---------------------------------+
                                  | funzioni pure
                                  v
+-------------------------------------------------------------------+
| 3. PURE DOMAIN / LIFECYCLE / ENGINE (zero import React)           |
|   - metconContextLifecycle.ts (estratti da RoutineEditor/Customizer|
|     snapshot contesto, D1 structural checks, type-change cleanup, |
|     INTERVAL timeCapSec sanitization MCP-3-F, movement patchers)  |
|   - metconUiOptions.ts (mapping diagnostiche, copy IT opzioni)    |
|   - Engine invariato: metconGenerator, metconProfiles,            |
|     metconContextAnalyzer, metconDurationPolicy, intervalEngine   |
+-------------------------------------------------------------------+
```

### 15.2 Perché questa architettura rispetta le regole di progetto

- **Nessuna logica di dominio nei componenti React:** il rilevamento D1 (`hasStructuralMetconMovementChange`, `hasStructuralMetconConfigChange`), la sanificazione `INTERVAL` e le trasformazioni su cambio protocollo vivono in moduli TypeScript puri testabili con Vitest senza DOM.
- **Zero tocco al motore deterministico:** `metconGenerator.ts`, `metconDurationPolicy.ts`, `metconProfiles.ts`, `metconContextAnalyzer.ts`, `intervalEngine.ts` non cambiano comportamento, non rilassano `G-01` (11 varianti conditional restano bloccate) né il limite `MCP-3` di 35 minuti / `durationSec`.
- **Nessuna nuova dipendenza esterna:** solo React 19, TypeScript, Tailwind CSS e `lucide-react` già presenti nel repository.

---

## 16. Mappa dei file candidati (per la futura fase UX-2)

| File | Azione in UX-2 | Ruolo target | Fase |
|---|---|---|---|
| `src/utils/metconContextLifecycle.ts` | **CREARE** | Helper puri estratti (D1, snapshot contesto schede, type change, sanitizzazione `INTERVAL`, riconciliazione `durationSec`). | `UX-2A` |
| `src/utils/metconUiOptions.ts` | **MODIFICARE** | Copy atleta italiana su opzioni intensità/livello e helper label puliti (mantenendo invariati `value` e `testId`). | `UX-2A` |
| `src/utils/storagePersistence.ts` | **MODIFICARE** *(se approvato §19 D3)* | Aggiunta costante `STORAGE_KEYS.METCON_UI_PREFS`. | `UX-2E` |
| `src/utils/metconUiPreferences.ts` | **CREARE** *(se approvato §19 D3)* | Lettura/scrittura difensiva preferenze UI-only generatore, esclusa da Backup V2/storico. | `UX-2E` |
| `src/components/MetconWorkspaceContent.tsx` | **CREARE** | Corpo unificato a 3 modalità (`Genera` \| `Catalogo WOD` \| `Crea / Modifica`) + gestione draft condiviso. | `UX-2B` |
| `src/components/MetconGenerateModeView.tsx` | **CREARE** | UI modalità `Genera` (controlli essenziali, opzioni avanzate, banner inventario inline, pill Pallavolo, card proposta). | `UX-2B` |
| `src/components/MetconWodCatalogModeView.tsx` | **CREARE** | Lista/ricerca/filtri 64 WOD + RX/Scaled riutilizzabile inline senza modale autonoma. | `UX-2B` |
| `src/components/MetconEditorModeView.tsx` | **CREARE** | Editor manuale + modelli rapidi + lista movimenti integrata con `ExercisePickerModal` + protezioni `INTERVAL`/evidence. | `UX-2B` |
| `src/components/MetconWorkspaceModal.tsx` | **CREARE** | Wrapper `ModalShell` + footer contestuale per `standalone` ed `executed`. | `UX-2B/2C` |
| `src/App.tsx` | **MODIFICARE** | Aggiorna copy card *Allenati* (`9-15'` -> copy nuova) e monta `MetconWorkspaceModal` invece di `MetconHubModal`. | `UX-2C` |
| `src/components/ActiveWorkoutView.tsx` | **MODIFICARE** | Sostituisce `<MetconCustomizerModal>` con `<MetconWorkspaceModal contextMode="executed">`. | `UX-2D` |
| `src/components/MetconSection.tsx` | **MODIFICARE** | Aggiorna copy `'Alternating Station' / 'All Movements'` -> `'A stazioni alternate' / 'Tutti i movimenti insieme'` (riga 1464). | `UX-2A/2D` |
| `src/components/RoutineCreatorModal.tsx` & `src/components/RoutinesView.tsx` | **MODIFICARE** | `RoutineCreatorModal` su `ModalShell`; passaggio `initialTab="metcon"` quando `blankMode === 'metcon_only'`. | `UX-2D` |
| `src/components/RoutineEditorModal.tsx` | **MODIFICARE** | Sostituisce la vecchia UI Metcon inline (`<select>` WOD e `Genera Metcon (9-15')`) con `MetconWorkspaceContent` (`planned`) + `initialTab`. | `UX-2D` |
| `src/components/MetconHubModal.tsx`, `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `NavySealWodsModal.tsx` | **DEPRECARE / RIMUOVERE** | Rimossi solo dopo che tutti i consumer e i relativi test sono migrati e verdi (ultima sotto-fase `UX-2E`). | `UX-2E` |

---

## 17. Piano UX-2 (Sotto-fasi controllate e reversibili)

### `UX-2A` — Fondazioni pure, nomenclatura italiana e compatibilità test
- **Perimetro:** estrazione helper puri da `RoutineEditorModal`/`MetconCustomizerModal` in `src/utils/metconContextLifecycle.ts` (con re-export temporanei dai file originali per zero rotture immediate); allineamento label italiane in `metconUiOptions.ts`, `App.tsx`, `MetconSection.tsx`.
- **File candidati:** `src/utils/metconContextLifecycle.ts` (nuovo), `src/utils/metconUiOptions.ts`, `src/App.tsx` (solo testo card), `src/components/MetconSection.tsx` (riga 1464), re-export su `RoutineEditorModal.tsx` / `MetconCustomizerModal.tsx`, unit test puri su `metconContextLifecycle`.
- **Dipendenze:** approvazione nomenclature §19 D2.
- **Rischi:** test esistenti che cercano stringhe EN/obsolete (`Alternating Station`, `Controlled`, ecc.).
- **Criteri di accettazione & STOP:** `npx tsc --noEmit`, lint e test unitari/UI interessati verdi; fermarsi prima di creare nuovi componenti UI.

### `UX-2B` — Costruzione componenti `METCON WORKSPACE` (senza dismettere ancora le modali vecchie)
- **Perimetro:** implementazione isolata di `MetconWorkspaceContent`, `MetconGenerateModeView`, `MetconWodCatalogModeView`, `MetconEditorModeView` e `MetconWorkspaceModal` usando `ModalShell`, `MetconGenerationOptionsPanel`, `MetconGenerationDiagnosticsBanner`, `ExercisePickerModal` e `MetconInventoryModal`.
- **Dipendenze:** `UX-2A` accettata; approvazione struttura 3 tab (§19 D1) e riutilizzo `ExercisePickerModal` (§19 D5).
- **Rischi:** regressione su `INTERVAL` MCP-3-F, `durationSec` B3, `distanceMeters` vs `caloriesKcal`, varianti archiviate, touch target `< 44px`.
- **Test richiesti:** nuova suite dedicata `metconWorkspace.test.tsx` che verifica tutte le 3 tab, trasferimento stato bozza, invalidazione D1, notice D3 (`role="note"`), `INTERVAL` readonly/sanitizzazione, varianti archiviate e `ModalShell` LIFO.
- **Condizione di STOP:** nessun vecchio ingresso in `App.tsx`, `ActiveWorkoutView` o `RoutineEditorModal` viene ancora scollegato in questa sotto-fase; consegna con suite test nuova e preesistente 100% verde.

### `UX-2C` — Switch contesto `standalone` (*Allenati*)
- **Perimetro:** sostituzione di `MetconHubModal` (e catena `Generator` -> `Customizer` -> `NavySeal`) in `App.tsx` con `MetconWorkspaceModal` (`contextMode="standalone"`); aggiornamento controllato dei test standalone (`metconGeneratorModal`, `metconGeneratorLifecycleB2`, `u4cMetconConsolidation`).
- **Dipendenze:** `UX-2B` accettata.
- **Criteri di accettazione:** 1 clic da *Allenati* apre il workspace; generazione, selezione WOD e creazione manuale portano a `Avvia subito` o `Salva in scheda` con persistenza identica a prima; `ModalShell` LIFO, `Escape` e `inert` verificati.

### `UX-2D` — Unificazione contesti `executed` (*Allenamento attivo*) e `planned` (*Schede*)
- **Perimetro:**
  1. `ActiveWorkoutView.tsx` passa da `MetconCustomizerModal` a `MetconWorkspaceModal` (`contextMode="executed"`, apertura su `Crea / Modifica` se `metconLog` presente, altrimenti `Genera`), mantenendo intatta la protezione `hasMetconExecutionEvidence` e `resolveMetconExecutionStatus`.
  2. `RoutineEditorModal.tsx` sostituisce la vecchia UI Metcon inline con `MetconWorkspaceContent` (`planned`) e aggiunge `initialTab`.
  3. `RoutineCreatorModal.tsx` migra a `ModalShell` e `RoutinesView.tsx` apre `initialTab="metcon"` per `metcon_only`.
- **Dipendenze:** `UX-2C` accettata.
- **Test richiesti:** migrazione e passaggio completo di `routineEditorMetconContextLifecycleB4`, `metconHubCustomizerLifecycleB3`, `metconExecutedContextUi`, `mcp3fIntervalTemporalCleanup`, `metconInventoryModal`, `metconUiIntegrationM42`.
- **Condizione di STOP:** zero modifiche a `Backup V2` o al formato persistito `WorkoutRoutine` / `WorkoutSessionLog`.

### `UX-2E` — Preferenze locali UI, indicatore Pallavolo e pulizia legacy
- **Perimetro:** introduzione `metconUiPreferences.ts` (`localStorage` UI-only se approvata §19 D3), rifinitura indicatore Regola Pallavolo in `Genera` (§19 D4), rimozione dei componenti legacy non più referenziati (`MetconHubModal`, `MetconGeneratorModal`, `MetconCustomizerModal`, `NavySealWodsModal`) e pulizia re-export temporanei.
- **Criteri di accettazione:** `npx tsc --noEmit`, lint, intera suite Vitest, `npm run build` / verifica PWA verdi; nessun file morto o duplicazione di modali METCON residua.

---

## 18. Rischi e invarianti

| Invariante / Rischio | Regola di protezione |
|---|---|
| **Integrità snapshot semantici (`S1-R`/`S1-U`/`S2`/`S3`)** | Nessuna reinterpretazione automatica di record storici senza snapshot valido; nessun cambio di schema sui log storici. |
| **Policy temporale `MCP-3` & `durationSec` (`M.4.3.4-B3`)** | Il generatore conserva il ceiling iniziale di 35 min (2100s) sul solo blocco METCON e mantiene intatta la riconciliazione `durationSec` su modifica `repsOrDist`. `B3` resta chiusa. |
| **Varianti conditional (`G-01`)** | Le 11 varianti conditional e `heavy_barbell_cycling` / `low_fatigue_context` restano bloccate: il workspace non bypassa in alcun modo `metconHardFilter`. |
| **Semantica `INTERVAL` (`MCP-3-F`)** | `prescribedDurationSec` non deve mai essere copiato in `timeCapSec`; `timeCapSec` invalido viene normalizzato a `undefined`; `intervalSequence`/`intervalState` restano intatti su modifiche non strutturali. |
| **Evidenze di esecuzione live (`hasMetconExecutionEvidence`)** | In `executed`, nessuna azione su `Genera` o `Catalogo WOD` può sovrascrivere silenziosamente round, tempi o stati già completati dall'atleta. |
| **Compatibilità `Backup V2` & legacy** | Le preferenze UI opzionali del generatore non alterano `BACKUP_SCHEMA_VERSION = 2` né i record `MetconConfig` / `MetconResultLog` esistenti. |
| **Accessibilità `ModalShell` & touch mobile** | Tutti i dialog usano `ModalShell` (stack LIFO, `inert`, `Escape`, focus trap); tutti i controlli interattivi rispettano `min-h-[44px]`. |
| **Rischio churn dei test UI (36 file)** | Mitigato esplicitamente dividendo `UX-2` in sotto-fasi `UX-2A`..`UX-2E` con re-export temporanei e preservazione di tutti i `data-testid` diagnostici (`*-generation-diagnostics`, `role="note"` su `stale-options-notice`, `data-prescription-unit`). |

---

## 19. Decisioni ancora necessarie all'utente

Prima di autorizzare `UX-2A`, si richiedono decisioni esplicite sui **6 punti** seguenti:

| ID | Tema | Opzioni | Raccomandazione proposta |
|---|---|---|---|
| **D1** | **Struttura top-level del Workspace** | **A)** 3 tab paritarie (`Genera` \| `Catalogo WOD` \| `Crea / Modifica`) in un unico workspace<br>**B)** 2 aree (`Costruisci [Genera/Manuale]` + `Catalogo WOD` separato) | **Opzione A** (meno tap su mobile, 1 solo livello di navigazione, trasferimento bozza immediato). |
| **D2** | **Allineamento copy italiana e aggiornamento selettori test** | **A)** Sostituire ovunque `9-15'`, `Controlled/Challenging/Peak`, `Beginner/Intermediate/Advanced`, `Alternating Station/All Movements` con italiano atleta (§13) aggiornando i test UI impattati<br>**B)** Mantenere temporaneamente alcune vecchie stringhe | **Opzione A** (elimina bug copy evidenti fin da `UX-2A`; i valori interni tipizzati restano invariati). |
| **D3** | **Persistenza `localStorage` preferenze UI generatore (`irontrack_metcon_ui_prefs_v1`)** | **A)** Salvare localmente le preferenze UI del generatore (formato/durata/n° esercizi/corpo libero/intensità/livello) separate da `Backup V2` e storico<br>**B)** Nessuna persistenza tra aperture<br>**C)** Includere anche `userLevel` in `Backup V2` in fase futura dedicata | **Opzione A** ora (`UX-2E`), lasciando `Backup V2` invariato. |
| **D4** | **Interattività Regola Pallavolo nel Workspace** | **A)** Solo indicatore informativo contestuale in `Genera` quando attiva (il toggle resta in *Schede* e riepilogo in *Impostazioni*)<br>**B)** Indicatore + toggle rapido sincronizzato con `WorkoutContext` direttamente dentro `Genera` | **Opzione A** (evita sovraccarico di controlli in palestra mantenendo la trasparenza). |
| **D5** | **Selezione esercizi in `Crea / Modifica`** | **A)** Sostituire le vecchie `<select>` con `ExercisePickerModal` esistente (ricerca, filtri, `QuickPicks`, creazione custom, esclusione archiviati)<br>**B)** Mantenere `<select>` inline | **Opzione A** (riuso di un componente già maturo e accessibile in app). |
| **D6** | **Nomenclatura ingresso in *Allenati* e tab in *Schede*** | Confermare nomi brevi utente:<br>• Switcher: `Genera` \| `Catalogo WOD` \| `Crea / Modifica`<br>• Tab in `RoutineEditorModal`: `Metcon / WOD` (al posto di `Metcon / SEAL`) | Conferma delle etichette proposte. |

---

## 20. Criteri di accettazione complessivi

La progettazione `UX-1` e la futura implementazione `UX-2` si considerano pienamente soddisfatte quando:

1. Da **Allenati**, **Schede** (inclusa creazione `Solo Metcon`) e **Allenamento attivo** l'atleta accede alla **medesima esperienza METCON unificata**, con al massimo 1 apertura modale principale (più eventuali picker atomici `ExercisePickerModal` / `MetconInventoryModal` su `ModalShell` LIFO).
2. Le tre modalità (`Genera`, `Catalogo WOD`, `Crea / Modifica`) condividono la bozza senza perdere filtri né corrompere `diagnostics`, `generationMetadata` (D1/D3) o `intervalSequence` (`MCP-3-F`).
3. `Catalogo WOD` e `Crea / Modifica` funzionano **senza richiedere né bloccare sull'inventario attrezzatura**; in `Genera`, lo stato `unspecified` offre azione guidata senza fallback silenziosi.
4. Zero occorrenze residue di `9-15'`, `1 Cardio (Cal) + 2/3 Funz.` o stringhe miste EN/IT nei controlli primari.
5. Nessuna regressione su motore deterministico, `G-01` (varianti conditional), `MCP-3` (limite 35 min e `durationSec`), snapshot semantici `S1-R`/`S1-U`/`S2`/`S3`, `Backup V2` e protezioni `hasMetconExecutionEvidence`.
6. Tutti i quality gate (`npx tsc --noEmit`, lint, intera suite Vitest, build e verifica PWA) risultano superati al completamento dell'ultima sotto-fase autorizzata di `UX-2`.

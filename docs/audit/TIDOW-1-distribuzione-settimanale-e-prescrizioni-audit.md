# TIDOW-1 — Audit architetturale della distribuzione settimanale e correzione prescrizioni settimane 6–10

**Modalità:** STRICT READ-ONLY — ANALISI E PROGETTAZIONE  
**Programma oggetto:** `tidow_distribuito` (Metodo Distribuito · 12 settimane)  
**Verdetto:** **READY FOR IMPLEMENTATION** *(subordinato all'approvazione delle decisioni di prodotto aperte elencate in §10)*

> **Dichiarazione di conformità read-only:** In questa fase non è stato modificato alcun file applicativo, test, tipo, configurazione, persistenza, backup o documento preesistente. Nessuna funzionalità descritta di seguito è stata ancora implementata.

---

## 1. Stato architetturale attuale

### 1.1 Moduli coinvolti e responsabilità reali

| File | Ruolo effettivo nel codice attuale | Rilievi principali |
|---|---|---|
| `src/data/progressionPrograms.ts` | Unica fonte di verità dei programmi guidati (`TIDOW_DISTRIBUITO_PROGRAM`, `DUP_ONDULATA_PROGRAM`, `LINEARE_FORZA_PROGRAM`), dei calcoli `% 1RM` (`computeWorkingReferenceMax`, `getEffectiveRoundingStep`, `roundToGymIncrement`, `calculatePrescribedWeight`), dei lookup (`getWeekPrescription`, `getDayPrescription`), dell'espansione in serie (`expandDayPrescriptionToSets`) e dei formattatori (`formatBlocksCompact`, `formatBlocksWithKg`). | Non esiste alcun concetto di distribuzione settimanale configurabile. Ogni settimana di `tidow_distribuito` definisce staticamente 3 giorni eterogenei: `dayNumber: 1` (*Seduta Principale*), `dayNumber: 2` (*Richiamo Tecnico*), `dayNumber: 3` (*Richiamo Dinamico*). |
| `src/utils/progression.ts` | Motore reattivo per la progressione *esterna* di fine seduta (`evaluateProgression`: 4×5 fondamentali, 4×8 trazioni, 4×12 metabolici, 3× braccia) e un `estimate1RM` separato (step `0.1 kg`, senza cap a 15 rep). | **Non partecipa** ai piani percentuali guidati (`tidow_distribuito`, `dup_ondulata`, `lineare_forza`), né all'espansione dei blocchi o al calcolo carichi da `% 1RM`. |
| `src/types/workout.ts` (righe 599–703) | Definisce `ProgressionApproachId`, `ProgressionSetPrescription`, `ProgressionDayPrescription`, `ProgressionWeekPrescription`, `ProgressionProgramDefinition`, `ProgressionLiftGoal`, `ProgressionLiftSessionSummary`, `ProgressionCompletedEntry`, `ActiveProgressionPlan`, `ActiveSessionProgressionMeta`. | Nessun campo esprime la distribuzione settimanale del piano o della sessione avviata. |
| `src/context/WorkoutContext.tsx` | Stato `activeProgression` persistito su `STORAGE_KEYS.ACTIVE_PROGRESSION` (`irontrack_active_progression_v1`), azioni `startProgressionPlan` (r. 2309), `updateProgressionPlan` (r. 2366), `stopProgressionPlan` (r. 2372), `startProgressionSession` (r. 2376) e avanzamento cursore in `finishWorkout` (r. 2680–2855). | `startProgressionSession` risolve sempre la prescrizione con `getDayPrescription(week, dayInWeek)` senza parametri di distribuzione. L'avanzamento cursore usa solo `weekNumber`, `dayInWeek`, `daysPerWeek` e `totalWeeks`. |
| `src/components/ProgressionModal.tsx` | UI unificata per `setup`, `overview` (tab `obiettivi` e `calendario`) e `restart`. | Configura `approachId`, `durationWeeks`, `daysPerWeek` (`1`, `2`, `3`) e `lifts`. Mostra l'anteprima **solo di `days[0]`** in `setup`/`restart` (r. 1154, 1574, 1589, 1604) e `week.days.slice(0, activeProgression.daysPerWeek)` in `overview` tab calendario (r. 891). |
| `src/App.tsx` (r. 291–445) | Card home *Progressione Guidata* che mostra la prossima seduta e il pulsante `Avvia Seduta`. | Chiama direttamente `getDayPrescription(curWeek, activeProgression.currentDayInWeek)` (r. 309) e `formatBlocksCompact` / `formatBlocksWithKg` (r. 351, 372). |
| `src/components/ActiveWorkoutView.tsx` (r. 410–411, 700, 1365–1391, 2576–2596, 2835) | Visualizza `progressionMeta` (`weekNumber`, `totalWeeks`, `dayInWeek`, `methodTag`, `phase`, `coachingNote`, `restSec`) e calcola lo `stepOverride` di incremento tramite `computeWorkingReferenceMax` + `getEffectiveRoundingStep`. | Non ricalcola percentuali né carichi: consuma i `SetEntry[]` già espansi da `startProgressionSession` e usa `progressionMeta` come snapshot descrittivo della seduta. |
| `src/utils/weightStats.ts` (r. 1286–1435) | `reconcileActiveProgressionAfterSessionDelete` riconcilia `completedSessions`, `latestEstimated1RM`, cursore, `status` e `lastFeedback` alla cancellazione di una seduta. | Preserva tutte le altre proprietà del piano tramite spread (`...plan` / `...restPlan`), quindi un nuovo campo su `ActiveProgressionPlan` verrebbe conservato automaticamente. |
| `src/utils/backupService.ts` | Schema `BACKUP_SCHEMA_VERSION = 2` (con import legacy V1 e non versionato). `validateActiveProgression` (r. 1901–1945) e `validateSetEntry` (r. 381–404). | `validateActiveProgression` non rifiuta campi extra opzionali su `ActiveProgressionPlan`, ma oggi non valida un campo `weeklyDistribution`. **`validateSetEntry` (r. 402) rifiuta esplicitamente `targetPercent < 0` o non finito**. `validateSessionLog` (r. 1646) non valida `progressionMeta`. |

### 1.2 Stato attuale delle prescrizioni `tidow_distribuito` settimane 6–10 (`src/data/progressionPrograms.ts`)

Attualmente le settimane 6–10 hanno tutte 3 giorni differenti (`dayNumber: 1, 2, 3`):

| Settimana | `methodTag` attuale | `days[0]` attuale (Principale) | `days[1]` attuale (Richiamo Tecnico) | `days[2]` attuale (Richiamo Dinamico) |
|---|---|---|---|---|
| **6** (r. 202–231) | `Carico Fisso` | `72% 6×5` (`restSec: 135`) | `68% 6×4` (`restSec: 120`) | `72% 4×4` (`restSec: 105`) |
| **7** (r. 233–262) | `Carico Fisso` | `78% 5×5` (`restSec: 150`) | `73% 4×5` (`restSec: 120`) | `76% 3×5` (`restSec: 120`) |
| **8** (r. 264–299) | `Piramidale Pesante` | `82% ×4 · 85% ×3 · 90% 2×3 · 85% ×3 · 82% ×3` (`restSec: 180`) | `78% 3×4` (`restSec: 135`) | `80% 2×4` (`restSec: 120`) |
| **9** (r. 301–334) | `Falso Piramidale Avanzato` | `85% 3×3 · 90% 2×3 · 82% 3×2` (`restSec: 180`) | `80% 3×4` (`restSec: 150`) | `82% 2×4` (`restSec: 135`) |
| **10** (r. 336–370) | `Singole & Doppie Pesanti` | `85% 2×2 · 90% 2×2 · 93% 1×3 · 85% 2×2` (`restSec: 210`) | `80% 2×4` (`restSec: 150`) | `75% 2×4` (`restSec: 120`) |

---

## 2. Flusso completo dalla configurazione all'avvio della seduta

1. **Apertura modale (`ProgressionModal`):**
   - `setup`: inizializza lo stato React locale con `approachId = 'tidow_distribuito'`, `daysPerWeek = defaultProg.defaultDaysPerWeek` (`2`), `durationWeeks = 12`, alzate predefinite (`back_squat`, `panca_piana`).
   - `restart`: `initRestartFromActivePlan()` (r. 145–186) legge `activeProgression` nello stato React locale (senza mutare `activeProgression`).
   - `overview`: legge `activeProgression` e mostra due tab (`obiettivi`, `calendario`).
2. **Anteprima in configurazione (`setup` / `restart`):**
   - Lo Step 1 espande le settimane `1..effectiveDurationWeeks` mostrando `formatBlocksCompact(w.days[0].blocks)` (r. 1154).
   - Lo Step 3 permette `1`, `2`, `3` sedute settimanali (`daysPerWeek`), ma le etichette oggi sono cablate su `Principale` / `+ Tecnico` / `+ Dinamico` (r. 1254–1280).
   - Lo Step 5 calcola le anteprime in kg per Sett. 1, metà ciclo e fine ciclo usando sempre `days[0].blocks` (r. 1574, 1589, 1604).
3. **Creazione piano (`handleCreatePlan` → `startProgressionPlan`):**
   - `WorkoutContext.startProgressionPlan` (r. 2309–2364) normalizza `daysPerWeek` in `[1, 3]`, `durationWeeks` in `[2, program.totalWeeks]` e i carichi delle alzate, poi crea `ActiveProgressionPlan` con `currentWeek: 1`, `currentDayInWeek: 1`, `status: 'active'`, `completedSessions: []` e lo salva in stato (`setActiveProgression`).
4. **Visualizzazione in Home e Overview Calendario:**
   - `src/App.tsx:307–309`: risolve `curWeek` e `curDay` tramite `getDayPrescription(curWeek, activeProgression.currentDayInWeek)` e mostra label, percentuali e kg.
   - `src/components/ProgressionModal.tsx:891–987`: cicla `week.days.slice(0, activeProgression.daysPerWeek)` e mostra label, percentuali e kg per ogni giorno.
5. **Avvio seduta (`startProgressionSession` in `WorkoutContext.tsx:2376–2465`):**
   - Applica clamp a `weekNumber ∈ [1, plan.totalWeeks]` e `dayInWeek ∈ [1, plan.daysPerWeek]`.
   - Chiama `getWeekPrescription(program, weekNumber)` e `getDayPrescription(week, dayInWeek)`.
   - Per ogni alzata idonea a `% 1RM`, chiama `expandDayPrescriptionToSets(day, lift, week.weekNumber, plan.totalWeeks)` (r. 2422), che per ciascun blocco calcola `calculatePrescribedWeight(lift, block.percent, weekNumber, totalWeeks)` e genera `block.sets` oggetti `SetEntry` con `targetPercent: block.percent`, `targetWeight`, `actualWeight`, `targetReps`, `actualReps`, `setLabel`.
   - Costruisce `WorkoutSessionLog` con snapshot `progressionMeta` (`planId`, `approachId`, `programName`, `weekNumber`, `totalWeeks`, `dayInWeek`, `daysPerWeek`, `weekTitle`, `phase`, `methodTag`, `dayLabel`, `coachingNote`, `restSec`).
6. **Esecuzione e chiusura (`ActiveWorkoutView` → `finishWorkout`):**
   - `ActiveWorkoutView` usa i `SetEntry[]` già espansi e `progressionMeta` per header/guida/recupero (`restSec`).
   - `finishWorkout` (r. 2681–2855) calcola aderenza/volume sui `SetEntry` effettivi, aggiorna `latestEstimated1RM`, appende la voce in `completedSessions` e fa avanzare `(currentWeek, currentDayInWeek)` entro `1..daysPerWeek` e `1..totalWeeks`.
   - La cancellazione successiva di una seduta in storico passa da `reconcileActiveProgressionAfterSessionDelete` (`src/utils/weightStats.ts:1286`).

**Osservazione critica:** Oggi `App.tsx`, `ProgressionModal.tsx` e `WorkoutContext.tsx` risolvono il giorno in modo leggermente sparso (due chiamano `getDayPrescription`, uno fa `.days.slice(0, daysPerWeek)`, setup usa direttamente `.days[0]`). Un unico helper resolver elimina alla radice qualsiasi divergenza tra anteprima, home, calendario e seduta avviata.

---

## 3. Flusso di persistenza e backup

- **Chiave `localStorage`:** `STORAGE_KEYS.ACTIVE_PROGRESSION = 'irontrack_active_progression_v1'` (`src/utils/storagePersistence.ts:9`).
- **Caricamento all'avvio (`WorkoutContext.tsx:509–517`):** `JSON.parse` diretto senza schema stripping; eventuali campi opzionali nuovi sono letti tali e quali e i campi assenti restano `undefined`.
- **Sincronizzazione (`WorkoutContext.tsx:555–564`):** serializza l'intero oggetto `activeProgression` con `safeSetJson` (o rimuove la chiave se `null`), con guardia `skipSyncKeysRef` durante restore da backup.
- **Backup V2 (`BACKUP_SCHEMA_VERSION = 2`):**
  - Export (`createBackupExport`, `src/utils/backupService.ts:2245–2273`): clona `state.progressions` integralmente in `data.progressions.activeProgression`.
  - Validazione (`validateActiveProgression`, `src/utils/backupService.ts:1901–1945`): verifica `id`, `approachId` in `VALID_APPROACH_IDS`, `approachName`, `startedAt`, `totalWeeks >= 1`, `daysPerWeek >= 1`, coerenza `currentWeek` e `currentDayInWeek`, `status`, array `lifts` (valori non negativi finiti) e `completedSessions`. Non rifiuta campi opzionali aggiuntivi.
  - Import V1 / legacy non versionato (`src/utils/backupService.ts:2647–2677`, `2860–2933`): se `activeProgression` è presente viene clonato e validato con `validateActiveProgression`; se assente viene preservato dallo stato locale (`legacyPreservedFields`).
  - **Comportamento con nuovo campo opzionale assente:** nei backup V1/V2 storici e nei piani già attivi in `localStorage`, l'assenza del nuovo campo equivale a `undefined` (comportamento legacy preservato senza migrazione distruttiva né bump di `BACKUP_SCHEMA_VERSION`). Se il campo è presente, dovrà essere validato esplicitamente contro l'insieme dei valori ammessi (e rifiutato se sconosciuto o non stringa).
  - **Validazione `SetEntry.targetPercent`:** `validateSetEntry` (`src/utils/backupService.ts:402`) rifiuta `targetPercent < 0`, `NaN` o `Infinity`. Qualsiasi riduzione percentuale che producesse `< 0` renderebbe invalido sia lo storico sia il successivo export/import Backup V2.

---

## 4. Tabella comparativa delle due modalità proposte (`tidow_distribuito`)

> Prescrizione di riferimento settimanale: `W_base = week.days[0]` (con le nuove prescrizioni per le settimane 6–10 e invariata per 1–5 e 11–12).

| Modalità | 1 seduta/sett. (`daysPerWeek = 1`) | 2 sedute/sett. (`daysPerWeek = 2`) | 3 sedute/sett. (`daysPerWeek = 3`) | Volume (`sets` / `reps`) | Carichi (`percent`) |
|---|---|---|---|---|---|
| **`uniform`** *(Sedute identiche)* | G1 = `W_base` | G1 = `W_base`<br>G2 = `W_base` | G1 = `W_base`<br>G2 = `W_base`<br>G3 = `W_base` | Identico su tutte le sedute | Identici su tutte le sedute |
| **`two_same_third_light`** *(Due sedute uguali + terza alleggerita)* | G1 = `W_base` *(nessuna G2/G3)* | G1 = `W_base`<br>G2 = `W_base` *(nessuna G3)* | G1 = `W_base`<br>G2 = `W_base`<br>G3 = `W_base` con `percent - 5` punti percentuali per ogni blocco | Identico su tutte le sedute (serie e ripetizioni invariate anche su G3) | G1 e G2 identiche; G3 ridotta di **5 punti percentuali assoluti** (`p → p - 5`, **non** `p * 0.95`) prima del calcolo in kg e arrotondamento |
| *Legacy (`undefined` — solo piani già esistenti privi del campo)* | G1 = `week.days[0]` | G1 = `week.days[0]`<br>G2 = `week.days[1]` | G1 = `week.days[0]`<br>G2 = `week.days[1]`<br>G3 = `week.days[2]` | Invariato rispetto allo storico | Invariato rispetto allo storico |

---

## 5. Rappresentazione esatta delle nuove prescrizioni delle settimane 6–10

Tutti i blocchi senza numero di serie esplicito nella specifica sono normalizzati a `sets: 1`.

### Settimana 6 *(8 serie totali, 19 ripetizioni totali)*
```ts
blocks: [
  { percent: 83, reps: 3, sets: 3, label: 'Blocco 83%' },
  { percent: 87, reps: 2, sets: 5, label: 'Blocco 87%' }
]
```
- `formatBlocksCompact`: `83% 3×3 · 87% 2×5`
- G3 alleggerita (`-5` pp): `78% 3×3 · 82% 2×5` (8 serie, 19 ripetizioni)

### Settimana 7 *(5 serie totali, 21 ripetizioni totali)*
```ts
blocks: [
  { percent: 75, reps: 5, sets: 1, label: 'Salita 75%' },
  { percent: 80, reps: 4, sets: 1, label: 'Salita 80%' },
  { percent: 83, reps: 3, sets: 1, label: 'Apice 83%' },
  { percent: 80, reps: 4, sets: 1, label: 'Discesa 80%' },
  { percent: 75, reps: 5, sets: 1, label: 'Chiusura 75%' }
]
```
- `formatBlocksCompact`: `75% ×5 · 80% ×4 · 83% ×3 · 80% ×4 · 75% ×5`
- G3 alleggerita (`-5` pp): `70% ×5 · 75% ×4 · 78% ×3 · 75% ×4 · 70% ×5` (5 serie, 21 ripetizioni)

### Settimana 8 *(7 serie totali, 21 ripetizioni totali)*
```ts
blocks: [
  { percent: 80, reps: 3, sets: 1, label: 'Avvicinamento 80%' },
  { percent: 87, reps: 3, sets: 5, label: 'Blocco 87%' },
  { percent: 83, reps: 3, sets: 1, label: 'Back-off 83%' }
]
```
- `formatBlocksCompact`: `80% ×3 · 87% 3×5 · 83% ×3`
- G3 alleggerita (`-5` pp): `75% ×3 · 82% 3×5 · 78% ×3` (7 serie, 21 ripetizioni)

### Settimana 9 *(7 serie totali, 9 ripetizioni totali)*
```ts
blocks: [
  { percent: 87, reps: 2, sets: 1, label: 'Avvicinamento 87%' },
  { percent: 90, reps: 1, sets: 2, label: 'Singole 90%' },
  { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
  { percent: 90, reps: 1, sets: 1, label: 'Singola 90%' },
  { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
  { percent: 87, reps: 2, sets: 1, label: 'Chiusura 87%' }
]
```
- `formatBlocksCompact`: `87% ×2 · 90% 1×2 · 92% ×1 · 90% ×1 · 92% ×1 · 87% ×2`
- G3 alleggerita (`-5` pp): `82% ×2 · 85% 1×2 · 87% ×1 · 85% ×1 · 87% ×1 · 82% ×2` (7 serie, 9 ripetizioni)

### Settimana 10 *(7 serie totali, 9 ripetizioni totali — identica alla Settimana 9)*
```ts
blocks: [
  { percent: 87, reps: 2, sets: 1, label: 'Avvicinamento 87%' },
  { percent: 90, reps: 1, sets: 2, label: 'Singole 90%' },
  { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
  { percent: 90, reps: 1, sets: 1, label: 'Singola 90%' },
  { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
  { percent: 87, reps: 2, sets: 1, label: 'Chiusura 87%' }
]
```
- Identica sequenza prescrittiva alla Settimana 9 (con `weekNumber: 10`, `title: 'Decima settimana'`, e metadati descrittivi riallineati in fase di implementazione per evitare riferimenti obsoleti al vecchio 93% o ai vecchi metodi).
- Nota sui metadati descrittivi (`phase`, `methodTag`, `coachingNote`, `day.focus`): attualmente Weeks 6–10 riportano descrizioni incoerenti rispetto ai nuovi blocchi (es. `"Carico Fisso"` su W6/W7, `"90%"` su W8, `"85-90%"` su W9, `"Picco submassimale 93%"` su W10). Dovranno essere aggiornati contestualmente ai blocchi.
- Le settimane 1–5 e 11–12 di `tidow_distribuito`, nonché `dup_ondulata` e `lineare_forza`, restano integralmente invariate.

> **Nota sui `block.label`:** Le etichette `label` sopra sono proposte coerenti con la convenzione già in uso nelle settimane 4–5 (`'Blocco 83%'`, `'Blocco 87%'`, `'Back-off ...'`, `'Singole ...'`). Possono essere confermate o semplificate prima dell'implementazione.

---

## 6. Soluzione architetturale raccomandata

### 6.1 Risposte alle questioni architetturali chiave

1. **Proprietà del piano attivo vs derivazione:** Deve essere **memorizzata esplicitamente sul piano attivo** (`ActiveProgressionPlan.weeklyDistribution?: TidowWeeklyDistribution`), perché rappresenta una scelta esplicita dell'utente che non è derivabile da `daysPerWeek`, `approachId`, `completedSessions` o altri campi esistenti.
   ```ts
   export type TidowWeeklyDistribution = 'uniform' | 'two_same_third_light';
   ```
   È opzionale (`?`) affinché i piani creati prima di questa funzionalità restino validi con `undefined` (nessuna riscrittura retroattiva). È consigliato aggiungerla anche come campo opzionale su `ActiveSessionProgressionMeta` (`weeklyDistribution?: TidowWeeklyDistribution`) per preservare la tracciabilità storica della modalità effettiva con cui è stata generata una singola seduta.

2. **Compatibilità dei piani esistenti senza alterazioni:** Se `plan.approachId !== 'tidow_distribuito'` oppure `plan.weeklyDistribution === undefined`, il resolver applica **esattamente** il comportamento attuale (`getDayPrescription(week, dayInWeek)`). Non si introduce alcuna migrazione silenziosa né alcun valore predefinito implicito sui piani già persistiti.

3. **Rappresentazione della terza seduta alleggerita senza duplicazioni:** Nessuna duplicazione delle 12 settimane Tidow. `week.days[0]` resta l'unica sorgente canonica per le due nuove modalità. Un unico helper puro e deterministico (`resolveEffectiveDayPrescription`) deriva al volo il `ProgressionDayPrescription` effettivo:
   - Se `approachId !== 'tidow_distribuito'` o `!weeklyDistribution`: restituisce `getDayPrescription(week, dayInWeek)`.
   - Se `weeklyDistribution === 'uniform'`: clona `week.days[0]` con `dayNumber = dayInWeek`, `blocks` identici (clonati superficialmente per immutabilità), `label`/`focus` coerenti.
   - Se `weeklyDistribution === 'two_same_third_light'`:
     - se `daysPerWeek === 3 && dayInWeek === 3`: clona `week.days[0]` con `dayNumber = 3` e trasforma ogni blocco tramite `b.percent - 5` (validato esplicitamente; vedi punto 6), mantenendo `reps`, `sets`, `label`, `restSec` identici;
     - altrimenti (`daysPerWeek < 3` o `dayInWeek < 3`): restituisce la copia identica di `week.days[0]` con `dayNumber = dayInWeek`.

4. **Isolamento tra configurazione e piano attivo:** In `ProgressionModal`, la scelta della modalità vive esclusivamente nello stato React locale (`useState<TidowWeeklyDistribution | null>` o valore esplicito per `setup`/`restart`). Cambiare la selezione nel form **non invoca** `updateProgressionPlan`. La modalità viene scritta su `ActiveProgressionPlan` **solo** alla conferma (`Salva Piano` / `Inizia & Avvia` / `Salva Nuovo Ciclo` / `Ricomincia & Avvia S1`). In `overview` su piano già attivo, la modalità va visualizzata in sola lettura (con eventuale modifica solo tramite `restart` o azione esplicita confermata; vedi §10).

5. **Coerenza tra anteprima, home, calendario, seduta avviata e cursore:**
   - Centralizzare la risoluzione in `resolveEffectiveDayPrescription(program, week, dayInWeek, daysPerWeek, weeklyDistribution)` in `src/data/progressionPrograms.ts`.
   - Tutti i 4 punti consumer (`App.tsx`, `ProgressionModal` preview `setup`/`restart`, `ProgressionModal` tab `calendario`, `WorkoutContext.startProgressionSession`) devono leggere esclusivamente il risultato di questo helper.
   - Il cursore `(currentWeek, currentDayInWeek)` continua a scorrere `1..daysPerWeek` e `1..totalWeeks` senza alcuna modifica a `finishWorkout` né a `reconcileActiveProgressionAfterSessionDelete`.

6. **Validazione esplicita delle percentuali (zero correzioni silenziose):**
   - Definire un helper puro `validatePrescriptionPercent(percent: number)` / `shiftPrescriptionPercent(basePercent: number, deltaPercentagePoints: number)` che verifica:
     - `typeof basePercent === 'number' && Number.isFinite(basePercent) && basePercent > 0`
     - `typeof deltaPercentagePoints === 'number' && Number.isFinite(deltaPercentagePoints)`
     - `const next = basePercent + deltaPercentagePoints;`
     - `Number.isFinite(next) && next >= 0` (con decisione in §10 se rifiutare anche `next === 0` o ammettere `0%` esplicito).
   - **Nessun clamp silenzioso** (niente `Math.max(0, percent - 5)`): un valore invalido/negativo deve sollevare un `RangeError` esplicito (o fallire la validazione con errore tracciabile in test e boundary applicativi), impedendo la generazione di carichi fuorvianti e proteggendo `validateSetEntry` in `backupService.ts:402`.
   - Anche in `calculatePrescribedWeight`, validare `percent` (non negativo e finito) senza arrotondare silenziosamente negativi a `0` (attualmente `roundToGymIncrement` fa `Math.max(0, ...)` alla riga 712, che maschererebbe un `percent < 0` trasformandolo silenziosamente in `0 kg`).

7. **Unico percorso di calcolo del carico (`-5` pp prima di kg e arrotondamento):**
   - L'helper `resolveEffectiveDayPrescription` applica la riduzione di `5` punti percentuali a `block.percent` (es. `87 → 82`).
   - Sia `expandDayPrescriptionToSets` (`src/data/progressionPrograms.ts:819`) sia `formatBlocksWithKg` (`src/data/progressionPrograms.ts:862`) passano già `block.percent` a `calculatePrescribedWeight(lift, block.percent, weekNumber, totalWeeks)`.
   - Di conseguenza: `effectivePercent = basePercent - 5` → `rawKg = (refMax * effectivePercent) / 100` → `roundToGymIncrement(rawKg, effectiveStep)`.
   - Un singolo percorso di calcolo, nessuna logica duplicata.
   - Nota: in settimana 12 (`weekNumber === totalWeeks`), la regola `if (weekNumber === totalWeeks && percent === 100 && lift.target1RM > 0)` in `calculatePrescribedWeight:777` **non** si attiva per G3 se `percent` scende a `95`, quindi anche in tal caso il calcolo passa coerentemente dal percorso percentuale standard.

---

## 7. File da modificare nella futura implementazione

| File | Modifica prevista | Motivazione |
|---|---|---|
| `src/types/workout.ts` | Aggiungere `TidowWeeklyDistribution = 'uniform' \| 'two_same_third_light'`, il campo opzionale `weeklyDistribution?: TidowWeeklyDistribution` su `ActiveProgressionPlan` e (opzionale) su `ActiveSessionProgressionMeta`. | Contratto tipizzato per piano attivo e tracciabilità di sessione, 100% backward-compatible. |
| `src/data/progressionPrograms.ts` | 1) Aggiornare `days[0].blocks` e metadati descrittivi delle settimane 6–10 di `TIDOW_DISTRIBUITO_PROGRAM` (§5; decisione su `days[1]`/`days[2]` in §10).<br>2) Aggiungere `TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS = 5`, validazione esplicita percentuali e `resolveEffectiveDayPrescription(...)`.<br>3) Guardare `calculatePrescribedWeight` da percentuali non valide (`NaN`, `Infinity`, `< 0`) senza mascheramenti silenziosi. | Unica fonte di verità per prescrizioni, distribuzione, validazione e calcolo carichi. |
| `src/context/WorkoutContext.tsx` | 1) Estendere la firma di `startProgressionPlan` con `weeklyDistribution?: TidowWeeklyDistribution` (memorizzata **solo** per `approachId === 'tidow_distribuito'`).<br>2) In `startProgressionSession`, sostituire `getDayPrescription(week, dayInWeek)` con `resolveEffectiveDayPrescription(program, week, dayInWeek, plan.daysPerWeek, plan.weeklyDistribution)` e popolare `progressionMeta.weeklyDistribution` se presente. | Persiste la scelta sul piano e garantisce che la seduta avviata rispecchi esattamente la distribuzione. |
| `src/components/ProgressionModal.tsx` | 1) In `setup` e `restart`, mostrare il selettore esplicito delle due modalità solo quando `selectedApproachId === 'tidow_distribuito'` (stato locale isolato).<br>2) Aggiornare l'anteprima settimane e l'anteprima kg per mostrare tutte le sedute effettive (o almeno evidenziare G3 `-5%` quando `daysPerWeek === 3` e modalità `two_same_third_light`).<br>3) Aggiornare le etichette dello Step 3 (`Sedute a settimana`) per riflettere la modalità selezionata anziché hardcodare `+ Tecnico` / `+ Dinamico`.<br>4) In `overview`, mostrare la modalità del piano attivo (sola lettura; eventuale cambio solo via `restart`) e usare `resolveEffectiveDayPrescription` nel tab `calendario`. | UX coerente con il comportamento reale, zero mutazioni accidentali sul piano attivo. |
| `src/App.tsx` | Nella card *Progressione Guidata* (r. 307–309), sostituire `getDayPrescription` con `resolveEffectiveDayPrescription(prog, curWeek, activeProgression.currentDayInWeek, activeProgression.daysPerWeek, activeProgression.weeklyDistribution)`. | Mantiene identiche la card home e la seduta effettivamente avviata. |
| `src/utils/backupService.ts` | In `validateActiveProgression` (r. 1901–1945): se `value.weeklyDistribution !== undefined`, verificare che sia `'uniform'` o `'two_same_third_light'` (senza toccare `BACKUP_SCHEMA_VERSION = 2` né rifiutare i backup che non possiedono il campo). Se presente su un `approachId !== 'tidow_distribuito'`, valutare rifiuto esplicito di validazione. | Garantisce integrità Backup V2 per i nuovi piani senza rompere alcun backup storico V1/V2. |
| Test (`src/tests/progressionPrograms.test.ts`, nuovo file mirato o estensione `backupService.test.ts` e test UI/context) | Coprire tutti i casi di §8. | Verifica comportamentale e anti-regressione. |

**File da NON modificare:** `src/utils/progression.ts`, `src/utils/weightStats.ts` (già preserva campi via spread), `DUP_ONDULATA_PROGRAM`, `LINEARE_FORZA_PROGRAM`, settimane Tidow 1–5 e 11–12, versione Backup V2 (`BACKUP_SCHEMA_VERSION`).

---

## 8. Test necessari e criteri di accettazione

### Unit test (`progressionPrograms`)
1. Prescrizioni esatte `tidow_distribuito` Sett. 6–10: blocchi, ordine, `percent`, `reps`, `sets` (con blocchi impliciti espansi a `1`), totale serie/ripetizioni (W6: 8/19, W7: 5/21, W8: 7/21, W9: 7/9, W10: 7/9) e uguaglianza sequenziale tra W9 e W10.
2. Invarianza di `tidow_distribuito` Sett. 1–5 e 11–12, `dup_ondulata` e `lineare_forza`.
3. `resolveEffectiveDayPrescription` con `weeklyDistribution = 'uniform'` per `daysPerWeek = 1, 2, 3`: G1, G2 e G3 identiche in blocchi, volume, `percent` e `restSec`.
4. `resolveEffectiveDayPrescription` con `weeklyDistribution = 'two_same_third_light'`:
   - `daysPerWeek = 1`: sola G1 identica a `W_base` (nessuna G3 generata).
   - `daysPerWeek = 2`: G1 e G2 identiche a `W_base` (nessuna G3 generata).
   - `daysPerWeek = 3`: G1 e G2 identiche a `W_base`; G3 mantiene esattamente stesse serie e ripetizioni con `percent = basePercent - 5` punti percentuali (es. `87 → 82`, non `round(87 * 0.95) = 82.65`).
5. Calcolo carico su G3 alleggerita vs riduzione relativa: verifica su un massimale di test (es. `refMax = 100`, `stepKg = 1`, `percent = 80`) che G3 usi `75%` → `75 kg` (e non `76 kg` di `80 * 0.95`), e che la riduzione avvenga **prima** dell'arrotondamento (es. `refMax = 110`, `stepKg = 2.5`, `manual`).
6. Legacy fallback: `weeklyDistribution = undefined` restituisce `week.days[dayInWeek - 1]` esattamente come prima.
7. Validazione percentuali: `percent < 0`, `percent = 3` con delta `-5` (risultato `-2`), `NaN`, `Infinity`, `-Infinity` generano errore esplicito e non vengono mai clampati silenziosamente a `0`.

### Integration / Context / UI test
8. `startProgressionPlan` memorizza `weeklyDistribution` per `tidow_distribuito` e non la imposta per `dup_ondulata`/`lineare_forza`.
9. `startProgressionSession` genera `SetEntry[]` coerenti con `App.tsx` e `ProgressionModal` calendario su tutti i giorni `1..daysPerWeek` in entrambe le modalità; verifica che `targetPercent` nei `SetEntry` di G3 rifletta `basePercent - 5`.
10. Avanzamento `currentDayInWeek` e `currentWeek` su 1, 2 e 3 sedute, fino a completamento ciclo (`status: 'completed'`) e riconciliazione dopo eliminazione di una seduta (`reconcileActiveProgressionAfterSessionDelete` conserva `weeklyDistribution`).
11. Isolamento configurazione: aprire `ProgressionModal` (`setup` o `restart`), cambiare modalità e chiudere senza salvare **non** altera il piano attivo; riavviare in `restart` precompila correttamente la modalità del piano precedente.
12. `Backup V2`: round-trip export/import conserva `weeklyDistribution`; backup V2/V1 storici privi del campo restano validi (`undefined`); backup con `weeklyDistribution` invalido o incongruo viene rifiutato con `VALIDATION_ERROR`.

### Criteri di accettazione
- Zero modifiche a `BACKUP_SCHEMA_VERSION`, `DUP`, `Lineare`, settimane Tidow 1–5 e 11–12.
- Piani legacy esistenti (`weeklyDistribution === undefined`) invariati dopo aggiornamento.
- Nessun clamp silenzioso di percentuali negative o invalide.
- Unico percorso di calcolo dei carichi (`calculatePrescribedWeight`).
- Suite completa Vitest, `tsc --noEmit` e build di produzione/PWA verdi.

---

## 9. Rischi, compatibilità e casi limite

| Caso / Rischio | Impatto | Mitigazione |
|---|---|---|
| **Piani Tidow già attivi senza `weeklyDistribution`** | Se si introducesse un default implicito `'uniform'` o `'two_same_third_light'`, il piano cambierebbe retroattivamente a metà ciclo. | Mantenere `undefined` = comportamento storico (`week.days[dayInWeek - 1]`). |
| **Piani Tidow legacy arrivati alle settimane 6–10** | Se si sostituiscono `days[0]` (ed eventualmente `days[1]`/`days[2]`), un piano legacy già in corso vedrà le nuove prescrizioni corrette (poiché i programmi sono letti dinamicamente, non snapshottati sul piano). | Documentato come effetto atteso della correzione delle prescrizioni 6–10; chiarire in §10 se `days[1]`/`days[2]` vanno aggiornati o lasciati come oggi. |
| **Settimana 12 (Test 1RM) con `two_same_third_light` e 3 sedute** | La regola letterale `-5` pp trasforma il test finale G3 da `100%` a `95%`. Il bypass di `calculatePrescribedWeight` alla riga 777 (`percent === 100`) non si attiva correttamente, ma è una scelta metodologica da confermare esplicitamente. | Riportato in §10 come decisione esplicita prima dell'implementazione. |
| **`targetPercent` negativo in `SetEntry`** | Corromperebbe sia il calcolo carichi sia `validateSetEntry` in `backupService.ts:402` (rifiuto backup). | Validazione esplicita senza clamp silenzioso prima di espandere `SetEntry[]`. |
| **Cambio `daysPerWeek` da `3` a `2` in `overview`** | Il cursore viene già ridotto con `Math.min(prev.currentDayInWeek, d)` (`ProgressionModal.tsx:817`). Con `two_same_third_light` e `daysPerWeek = 2`, il resolver smette automaticamente di applicare `-5` pp senza mutare `weeklyDistribution`; tornando a `3`, G3 ridiventa `-5` pp. | Comportamento coerente, coperto da test di transizione `3 → 2 → 3`. |
| **Disallineamento `block.percent` vs `restSec` su G3** | Con la riduzione di carico, mantenere `restSec` uguale a `W_base` garantisce fedeltà al requisito (nessun parametro extra alterato implicitamente). | Confermato in §10 se necessario diversificare. |
| **Arrotondamento su `refMax` bassi o step manuali grandi** | Con step manuale `2.5 kg` su massimali bassi (es. 40 kg), una differenza di 5 pp = `2 kg` potrebbe arrotondarsi allo stesso carico tra G1/G2 e G3. | È il comportamento intrinseco dell'arrotondamento scelto dall'utente (`roundingMode: 'manual'`); in modalità `'auto'` (`getEffectiveRoundingStep`), lo step è ≤ `0.5 kg` sotto i 50 kg e ≤ `1 kg` sotto i 125 kg, quindi `-5` pp rimane sempre visibile. |
| **Copertura etichette test esistenti** | `src/tests/progressionPrograms.test.ts` testa `days[0]` solo su Settimana 4 e chiama `calculatePrescribedWeight` direttamente su Settimana 6: nessun test esistente dovrebbe rompersi per le nuove prescrizioni 6–10. | Verificato via grep su tutto `src/tests/`. |

---

## 10. Decisioni che richiedono approvazione prima dell'implementazione

1. **Valore selezionato inizialmente nella UI `setup` (solo per nuovi piani Tidow):** proporre una delle due modalità pre-selezionata (es. `Sedute identiche`) oppure nessuna pre-selezione finché l'utente non sceglie esplicitamente prima di abilitare `Salva Piano` / `Inizia & Avvia`?
2. **Modifica della distribuzione su piano già attivo (`overview`):** confermare se nella schermata `overview` la modalità deve essere **sola lettura** (cambiabile solo tramite `Ricomincia ciclo da capo`) oppure editabile in corso d'opera (rischio: coerenza storica tra sedute già eseguite e future)?
3. **Destinazione di `week.days[1]` e `week.days[2]` nelle settimane 6–10 per piani legacy (`weeklyDistribution === undefined`):** sostituire **solo `days[0]`** lasciando i vecchi `days[1]`/`days[2]` per non alterare i richiami legacy, oppure aggiornare/allineare anche quelli?
4. **Settimana 12 (Test 1RM) in modalità `two_same_third_light` con 3 sedute:** applicare rigidamente `-5` pp anche al test (`100% → 95%`) su G3, oppure prevedere una regola dedicata? *(Raccomandazione: applicare la regola uniforme `-5` pp salvo esplicita richiesta di eccezione metodologica).*
5. **Etichette utente per le sedute in `uniform` e `two_same_third_light`:** confermare naming in Home, Calendario e `ActiveWorkoutView` (es. `Seduta 1` / `Seduta 2` / `Seduta 3 (Alleggerita -5%)` vs `Seduta Principale` / `Copia` / `Alleggerita`).
6. **Soglia inferiore di validazione percentuale dopo `-5` pp:** ammettere esplicitamente `0%` (compatibile con `isNonNegativeFinite` in `backupService.ts`) rifiutando solo `< 0` e non finiti, oppure richiedere strettamente `> 0%`?
7. **Nomi dei `block.label` e testi (`methodTag`, `phase`, `coachingNote`) delle settimane 6–10:** approvare il riallineamento dei testi descrittivi alle nuove prescrizioni (rimuovendo i riferimenti obsoleti a `78% 5×5`, `90%`, `93%`, ecc.) e lo stile dei `label` proposti in §5.

---

## Verifiche finali e verdetto

- **Integrità read-only:** nessun file applicativo, test, configurazione, persistenza, backup o documento preesistente è stato modificato. È stato creato unicamente `docs/audit/TIDOW-1-distribuzione-settimanale-e-prescrizioni-audit.md`.
- **Coerenza con il codice:** tutti i riferimenti di file, simboli, comportamenti e numeri di riga sono stati verificati direttamente sul codice sorgente (`src/data/progressionPrograms.ts`, `src/types/workout.ts`, `src/components/ProgressionModal.tsx`, `src/context/WorkoutContext.tsx`, `src/utils/progression.ts`, `src/utils/weightStats.ts`, `src/utils/backupService.ts`, `src/utils/storagePersistence.ts`, `src/App.tsx`, `src/components/ActiveWorkoutView.tsx`, `src/tests/progressionPrograms.test.ts`, `src/tests/backupService.test.ts`).
- **Verdetto:** **READY FOR IMPLEMENTATION** — architettura chiara, nessun blocco tecnico e piena retrocompatibilità con Backup V2 e piani legacy; in attesa dell'approvazione delle decisioni di prodotto elencate in §10 prima di avviare l'implementazione.

# METCON-CATALOG-1A-R1 — Report di chiusura gap di verifica (INTERVAL Coverage & `sandbag_clean` Check)

**Modalità:** CONTROLLED IMPLEMENTATION — STRICT SCOPE  
**Riferimenti:**  
- `docs/audit/METCON-CATALOG-1A-laterality-and-rep-parity-implementation-report.md` *(non modificato)*  
- `src/tests/metconLateralityParity.test.ts`  
- `src/utils/metconCandidateAdapter.ts`  
**Verdetto finale:** **METCON-CATALOG-1A-R1 COMPLETED**

---

## 1. Riepilogo perimetro e file modificati

Nessun file di codice applicativo, catalogo, Snapshot S1-R, Backup V2 o UI è stato modificato.

| File | Tipo | Motivazione |
|---|---|---|
| `src/tests/metconLateralityParity.test.ts` | Modificato | Esteso il test `composeIntervalSequence` da 60 a **240 seed deterministici distinti** (più 60 seed aggiuntivi per il bordo inferiore `[1, 7]`), includendo esplicitamente movimenti `unilateral`, `alternating` e `bilateral`, verifica di riproducibilità sullo stesso seed, controllo dominio/bounds e casi negativi `[5, 5]` su entrambi `alternating` e `unilateral`. Nessun `Math.random()`. |
| `docs/audit/METCON-CATALOG-1A-R1-verification-gap-closure-report.md` | Creato | Questo report finale di chiusura gap di verifica. |

---

## 2. Copertura INTERVAL verificata (`composeIntervalSequence`)

### 2.1 Numero effettivo di seed INTERVAL verificati
- **240 seed deterministici distinti** (`interval_parity_r1_0` .. `interval_parity_r1_239`, con verifica esplicita `usedSeeds.size === 240`) sul caso principale multi-movimento `[5, 15]` / `[5, 9]`.
- **60 seed deterministici aggiuntivi** (`interval_lower_edge_0` .. `interval_lower_edge_59`) sul bordo inferiore `[1, 7]` per `unilateral`.
- **2 seed deterministici dedicati** ai casi negativi `[5, 5]` (`alternating` e `unilateral`).
- **Totale seed INTERVAL verificati nel test:** **302 esecuzioni primarie** (più **240 riesecuzioni di verifica deterministica** sullo stesso seed).

### 2.2 Movimenti e lateralità verificati
- `alternating`: `affondi_odd_bounds_test` (derivato da `affondi_corpo_libero`, range `[5, 15]`).
- `unilateral`: `kb_snatch_odd_bounds_test` (derivato da `kb_snatch`, `laterality: 'unilateral'`, range `[5, 15]`).
- `bilateral`: `air_squat_odd_bounds_test` (derivato da `air_squat`, `laterality: 'bilateral'`, range `[5, 9]`).

### 2.3 Copertura dei valori pari e rispetto dei bounds
- Su tutti i **240 seed**:
  - sia `alternating` sia `unilateral` hanno prodotto esclusivamente interi pari `>= 2` entro `[5, 15]`, senza mai emettere valori dispari, decimali o fuori bounds;
  - tutti e 5 i valori pari disponibili in `[5, 15]` sono stati raggiunti da entrambe le lateralità: `[6, 8, 10, 12, 14]` (`seenAltReps` e `seenUniReps`);
  - nessun seed distinto ha introdotto valori fuori dal dominio consentito;
  - il movimento `bilateral` (`[5, 9]`) ha estratto regolarmente valori interi nei propri bounds includendo valori dispari (`some(r => r % 2 === 1) === true`).
- Sul bordo inferiore `[1, 7]` per `unilateral` (60 seed): estratti esclusivamente i valori pari `>= 2` nei bounds `[2, 4, 6]` (mai `0` e mai `>= 8`), con copertura completa di tutti e 3 i valori.

### 2.4 Risultati di determinismo (riproducibilità)
- Per tutti i **240 seed**, la riesecuzione immediata di `composeIntervalSequence(input)` con lo stesso seed ha prodotto risultato identico bit-a-bit su `intervalSequence.stations` (movimenti, unità, `repsNum`, `repsOrDist`) e su `stationOrderingApplied`.

### 2.5 Risultati dei casi negativi
- Range `[5, 5]` (zero interi pari nel dominio) verificato sia per `alternating` (`impossible_alt_5_5`) sia per `unilateral` (`impossible_uni_5_5`): entrambi falliscono esplicitamente con `ok: false` e `code: 'prescription_unit_unavailable'`.

---

## 3. Verifica READ-ONLY della descrizione `sandbag_clean` e delle altre varianti ambigue

### 3.1 Stato di `'Sollevamento da terra a spalla alternata'` (`src/utils/metconCandidateAdapter.ts:105`)

1. **Collocazione esatta:** `DEFAULT_METCON_NOTES.sandbag_clean = 'Sollevamento da terra a spalla alternata'` in `src/utils/metconCandidateAdapter.ts:105` (mappa `DEFAULT_METCON_NOTES`, righe 74–116).
2. **Utilizzo effettivo nell'interfaccia o nella generazione:**
   - L'unico consumatore di `DEFAULT_METCON_NOTES` in tutto `src/` è `adaptMetconCandidatePools` (`src/utils/metconCandidateAdapter.ts:630-633`):
     ```ts
     const note =
       variant.notes ||
       DEFAULT_METCON_NOTES[variant.id] ||
       normalized.metadata.eligibilityNotes;
     ```
   - Per la variante di catalogo `sandbag_clean` (`src/data/defaultVariants.ts:1803-1827`), il campo `variant.notes` è **già valorizzato** (`'Schiena neutra, abbraccia il carico e usa l\'estensione violenta delle anche.'`, riga 1813): l'operatore `||` cortocircuita **sempre** su `variant.notes`, rendendo `DEFAULT_METCON_NOTES['sandbag_clean']` un fallback oscurato/inattivo per la variante predefinita.
   - Inoltre, poiché `sandbag_clean` ha unità `ripetizioni` ed è priva di `laterality`, `adaptMetconCandidatePools` (righe 591–594) la scarta a monte per `incomplete_metadata`: non viene quindi generata né mostrata nelle card generate (`MetconGeneratePanel.tsx:221-224`) o nell'editor precompilato da generatore (`MetconEditorMovementRow.tsx:319`).
   - L'unico caso limite in cui tale stringa potrebbe emergere è una variante custom/modificata con `id === 'sandbag_clean'`, `laterality` aggiunta manualmente e `notes` vuoto/assente.
3. **Cue tecnico vs definizione vincolante:**
   - È un **cue tecnico / nota esecutiva di fallback** (`Standard execution and coaching cues for canonical METCON movements`), privo di effetti vincolanti su filtri, parità o validazione; se confluisse in `movement.note`, verrebbe però mostrato all'utente nell'UI come nota operativa del movimento.
4. **Contraddizione con la mancata classificazione:**
   - **Sì a livello semantico/testuale (latente), neutralizzata operativamente nello stato attuale:** la frase `'a spalla alternata'` presuppone una lateralità `alternating` non ancora approvata. Oggi non raggiunge la generazione/UI standard per i due motivi sopra verificati, ma resta un'incoerenza testuale nel sorgente.

### 3.2 Controllo delle altre descrizioni/note sulle 3 varianti ambigue

Ispezione completa in `src/data/defaultVariants.ts`, `src/utils/metconCandidateAdapter.ts` e cataloghi WOD:

| Variante | Campo verificato | Testo attuale | Esito analisi lateralità implicita |
|---|---|---|---|
| `sandbag_clean` (`defaultVariants.ts:1803-1827`) | `notes` (riga 1813) | `'Schiena neutra, abbraccia il carico e usa l\'estensione violenta delle anche.'` | **Neutra** (non specifica lato singolo né alternanza). |
| `sandbag_clean` | `progressionRule` (riga 1810) | `'Solleva carichi instabili da terra alla spalla (20-40 kg).'` | **Parzialmente ambigua:** cita *"alla spalla"* al singolare (richiama lo shoulder clean ma non precisa se alternato tra ripetizioni o unilaterale, e non coincide con `'a spalla alternata'` in `DEFAULT_METCON_NOTES`). |
| `sandbag_clean` | `DEFAULT_METCON_NOTES` (`metconCandidateAdapter.ts:105`) | `'Sollevamento da terra a spalla alternata'` | **Esplicitamente alternata** (in conflitto semantico con lo stato non classificato; oggi non raggiunge runtime standard). |
| `kettlebell_clean_jerk` (`defaultVariants.ts:1467-1491`) | `notes` (riga 1477) | `'Girata dal basso in rack position seguita da push jerk con sblocco rapido di ginocchia.'` | **Neutra** (rack position vale per 1 o 2 KB). |
| `kettlebell_clean_jerk` | `DEFAULT_METCON_NOTES` (`metconCandidateAdapter.ts:91`) | `'Girata al petto e spinta ad incastro'` | **Neutra**. |
| `kettlebell_clean_jerk` | `progressionRule` (riga 1474) | `'Aumenta kettlebell quando il punch-through in girata è pulito senza battere sull\'avambraccio.'` | **Singolare implicito lieve** (*"Aumenta kettlebell"*, *"sull'avambraccio"*): suggerisce singolo KB ma non chiarisce `unilateral` vs `alternating`. |
| `thruster_kettlebell` (`defaultVariants.ts:1299-1323`) | `notes` (riga 1309) | `'KB in posizione di front rack, cassa toracica espansa, squat e lock-out overhead.'` | **Neutra** (*front rack* è compatibile con 1 o 2 KB). |
| `thruster_kettlebell` | `progressionRule` (riga 1306) | `'Avanza alla misura di kettlebell successiva se completate le ripetizioni unbroken.'` | **Neutra / singolare generico** (*"misura di kettlebell successiva"*), nessuna lateralità esplicita. Non presente in `DEFAULT_METCON_NOTES`. |

### 3.3 Proposta motivata (per decisione utente, nessuna modifica eseguita ora)
- **Opzione consigliata prima della prossima fase catalogo (`CATALOG-1B` / bonifica ambigue):**
  1. Quando sarà approvata la tecnica canonica di `sandbag_clean`:
     - se `alternating`: mantenere o allineare `variant.notes` e `progressionRule` a *"alternando le spalle"* e rimuovere la voce ridondante da `DEFAULT_METCON_NOTES` (oppure mantenerla coerente);
     - se `bilateral` (es. D-Ball clean al petto) o `unilateral`: sostituire/rimuovere `'Sollevamento da terra a spalla alternata'` in `DEFAULT_METCON_NOTES` per evitare qualsiasi nota contraddittoria in caso di override senza `variant.notes`.
  2. Se si desidera eliminare subito l'incoerenza latente prima ancora della scelta definitiva della tecnica, sostituire in una micro-fase autorizzata `DEFAULT_METCON_NOTES['sandbag_clean']` con un cue neutro (es. `'Sollevamento esplosivo da terra al petto o alla spalla mantenendo la schiena neutra'`) e mantenere `sandbag_clean` non classificata finché non ne viene approvata la tecnica canonica.

---

## 4. Risultati dei Quality Gate (eseguiti dopo l'ultima modifica)

| Quality Gate | Comando / Strumento | Exit code | Risultato | Durata |
|---|---|---|---|---|
| Test mirato `metconLateralityParity` | `npx vitest run --reporter=dot src/tests/metconLateralityParity.test.ts` | `0` | **1/1 file, 17/17 test superati** | `23.28s` |
| Suite completa Vitest | `npx vitest run --reporter=dot` | `0` | **96/96 file, 1455/1455 test superati** | `348.58s` |
| TypeScript (`tsc --noEmit`) | `lint_applet` (`$ tsc --noEmit`) | `0` | **0 errori TypeScript** (`package.json` `"lint": "tsc --noEmit"`; ESLint non configurato) | ~`16s` |
| Build di verifica | `compile_applet` | `0` | **Build succeeded - the applet is compiled** | ~`16s` |
| Build produzione + PWA | `npx vite build` | `0` | `✓ built in 4.79s`, `1961 modules transformed`; `PWA v2.0.0`, `mode generateSW`, `precache 20 entries (3119.73 KiB)`, generati `dist/manifest.webmanifest`, `dist/index.html`, `dist/sw.js`, `dist/workbox-afac4cd2.js` | `4.79s` |

---

## 5. Problemi residui e stato di arresto

1. **Incongruenza testuale latente su `DEFAULT_METCON_NOTES['sandbag_clean']` (`'Sollevamento da terra a spalla alternata'`):** documentata in §3, lasciata intatta come richiesto, in attesa di decisione utente.
2. **ESLint non configurato:** `npm run lint` esegue solo `tsc --noEmit`.
3. **Verifica browser reale / `.git`:** non applicabili o non disponibili nell'ambiente corrente (`.git` assente, nessun browser headless).
4. **Prossime fasi bloccate in attesa di autorizzazione:** `CATALOG-1B` e ogni intervento su `allowedFormats`, catalogo o descrizioni non sono stati avviati.

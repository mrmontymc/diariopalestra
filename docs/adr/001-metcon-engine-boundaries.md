# ADR 001 — Confini architetturali del motore METCON, analisi di contesto e snapshot semantici

- **Stato:** Accettata (fase M.3.1 completa, incluso Intervento M.3.1-C sul Gate calorico in `calorieCalculator.ts`; chiarimenti concettuali aggiunti il 2026-12-22 in `M.4.3.2` e `M.4.3.3.2`)
- **Data:** 2026-12-17 (amendment concettuali: 2026-12-22)
- **Ambito:** `src/utils/metconContextAnalyzer.ts`, `src/types/metconContext.ts`, `src/utils/metconSemanticSnapshot.ts`, `src/utils/metconGenerator.ts`, `src/utils/calorieCalculator.ts`, modali UI METCON (`MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx`)

---

## 1. Contesto

IronTrack evolve il generatore METCON in modo incrementale e verificabile:

1. **C.8.2-D.3 / D.3.2** ha introdotto e consolidato gli snapshot semantici dei movimenti METCON (`MetconMovementSemanticSnapshot`) e la classificazione rigorosa a quattro esiti (`S1-R`, `S1-U`, `S2`, `S3`) in `src/utils/metconSemanticSnapshot.ts`.
2. **M.2 / M.2.1** ha introdotto l'analizzatore deterministico di contesto (`src/utils/metconContextAnalyzer.ts` + `src/types/metconContext.ts`), lasciando temporaneamente la semantica dei movimenti METCON in stato segnaposto `unclassified_pending_snapshot`.
3. **M.3.1** collega l'analizzatore M.2 agli snapshot C.8.2-D.3, corregge la propagazione delle varianti vive e l'invalidazione degli snapshot nei flussi di modifica UI, e prepara il terreno per M.3.2 senza anticipare scoring o regole di selezione.

---

## 2. Decisione architetturale

### 2.1 Separazione netta tra i moduli di dominio

1. **Analizzatore di contesto (`metconContextAnalyzer.ts`, `src/types/metconContext.ts`):**
   - Funzione pura, deterministica, priva di accesso a `localStorage` o stato globale e senza mutazione degli input.
   - Supporta tre contesti espliciti e non intercambiabili: `standalone`, `executed` (`WorkoutSessionLog`), `planned` (`WorkoutRoutine`).
   - Classifica i movimenti METCON esclusivamente tramite `classifyMetconMovementSemanticSnapshot()` senza mai inferire pattern o gruppi muscolari dal catalogo vivo (`variants`) o dal nome testuale.
   - In modalità `executed`, `plannedMovements` rimane `[]` perché `WorkoutSessionLog` non conserva uno snapshot separato del METCON pianificato originario nella scheda.

2. **Classificatore degli snapshot (`metconSemanticSnapshot.ts`):**
   - Unica fonte autorevole per validazione e classificazione:
     - **S1-R (`resolved`):** snapshot valido con `variantResolved: true`; la semantica storica letta dall'analizzatore proviene esclusivamente dallo snapshot congelato, anche se il catalogo corrente è cambiato.
     - **S1-U (`unresolved`):** snapshot valido con `variantResolved: false` (es. movimento custom/manuale, variante rimossa o movimento rinominato manualmente); segnala incertezza storica reale, `semantics: null`.
     - **S2 (`legacy_missing`):** `semanticSnapshot` assente (`undefined`/`null`); record precedente all'introduzione degli snapshot, preservato senza iniezione sintetica di snapshot e senza promozione impropria a `S3`.
     - **S3 (`invalid`):** snapshot presente ma malformato o con versione/campi non validi; rigettato senza fallback opportunistico al catalogo vivo; espone `snapshotError` senza interrompere l'analisi degli altri domini (forza e cardio).

3. **Integrità nei flussi di modifica e conversione (`MetconCustomizerModal.tsx`, `RoutineEditorModal.tsx`, `MetconGeneratorModal.tsx`):**
   - **Rinomina manuale del movimento:** se il movimento era `S1-R` e il nome viene modificato rispetto alla variante collegata, `variantId` viene azzerato e lo snapshot passa a `S1-U` (`buildUnresolvedMetconMovementSnapshot`) conservando `originalVariantId` e registrando il nuovo `originalName`.
   - **Divieto di auto-risoluzione per nome:** una rinomina su `S1-R` o `S1-U` non esegue mai lookup per nome sul catalogo per riattaccare `S1-R`.
   - **Preservazione `S2`:** i movimenti legacy privi di snapshot restano `S2` (`semanticSnapshot: undefined`) anche in modifica e salvataggio.
   - **Modifiche non semantiche:** modifiche a ripetizioni/target, carico (`weightKg`), calorie, metri o note non invalidano `variantId` né lo snapshot `S1-R`.
   - **Propagazione `variants`:** `toMetconConfig(gen, variants)` e `toMetconResultLog(gen, variants)` ricevono il catalogo live `variants` dai componenti UI così da risolvere varianti custom create dall'utente.

4. **Gate sul calcolo calorico (`calorieCalculator.ts` — M.3.1-C):**
   - `calculateSessionCalories()` utilizza `isMetconMovementBodyweight()` (basata esclusivamente su `classifyMetconMovementSemanticSnapshot()`) secondo la matrice approvata:
     - **S1-R (`resolved`):** `semanticSnapshot.isBodyweight === true` -> `true`; `false` o `undefined` -> `false` (nessuna inferenza da `equipment` o `name`).
     - **S1-U (`unresolved`):** sempre `false` (nessun fallback su `isBodyweightExerciseName(mv.name)` né lookup su `originalVariantId`).
     - **S2 (`legacy_missing`):** preserva il comportamento legacy `isBodyweightExerciseName(mv.name)` senza promuovere il movimento a `S1-R`.
     - **S3 (`invalid`) / esito inatteso:** `false` conservativo (nessuna lettura di campi corrotti e nessun fallback sul nome).

### 2.2 Separazione concettuale dei concetti di programmazione (Chiarimento M.4.3.2 — solo documentazione)

Per evitare sovrapposizioni nella tassonomia evolutiva (cfr. `ADR 002` D-05 amendment M.4.3.2 e `ADR 003`), il motore distingue cinque concetti non intercambiabili:

1. **Profilo di condizionamento (`ConditioningProfileId`):** esprime l'orientamento di stimolo desiderato e preferenze *soft* (mai esclusioni hard autonome e mai override di scelte esplicite dell'utente). *Stato: implementato per i 5 ID canonici.*
2. **Modificatore trasversale:** opzione ortogonale combinabile con più profili principali (es. direzione futura `low_impact`). *Stato: direzione futura approvata, non ancora implementata.* Non va confuso con un profilo di stimolo energetico.
3. **Vincolo hard:** regola inderogabile valutata prima dello scoring e non compensabile da alcun punteggio (limitazioni esplicitamente dichiarate, attrezzatura obbligatoria/inventario, `bodyweightOnly`, cap tecnico utente, `allowedFormats`, validità prescrizioni e regole temporali). *Stato: implementato.*
4. **Contesto di esecuzione:** fotografia deterministica e immutabile della seduta/scheda (`standalone`, `executed`, `planned`) prodotta da `metconContextAnalyzer.ts` tramite `classifyMetconMovementSemanticSnapshot()` (`S1-R`/`S1-U`/`S2`/`S3`). Stati come la fatica post-attività (es. `excludeHighImpactPostFatigue`) appartengono al contesto/vincoli e non sono profili. *Stato: implementato.*
5. **Formato / protocollo:** struttura esecutiva e temporale della seduta (`amrap`, `for_time`, `emom` oggi generabili; `rounds_cap` e `tabata` ammessi nei contratti dichiarativi/timer ma non generabili da `metconGenerator.ts`). Un protocollo come "EMOM tecnico" è una combinazione di formato, complessità/livello e intensità, non un profilo separato.

Questo chiarimento **non** modifica i contratti tecnici né le responsabilità dei moduli esistenti.

### 2.3 Separazione a quattro livelli: Stimolo, Profilo, Protocollo, Prescrizione (M.4.3.3.2 — solo documentazione)

Come base vincolante per i contratti temporali futuri (`ADR 003` §7), l'architettura separa quattro livelli non sovrapponibili:

1. **Stimolo:** obiettivo generale del condizionamento (es. resistenza aerobica, soglia metabolica, resistenza locale, potenza e sprint). È un concetto di programmazione, non un formato esecutivo.
2. **Profilo (`ConditioningProfileId`):** configurazione dichiarativa che orienta selezione e composizione tramite preferenze *soft* (`aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, più `low_impact_aerobic` mantenuto transitoriamente; cfr. `ADR 002` D-05 amendment `M.4.3.2`). *Il profilo non è un protocollo e non incorpora automaticamente una struttura temporale fissa.*
3. **Protocollo:** struttura temporale e organizzativa della seduta (es. lavoro continuo, AMRAP, For Time, EMOM, lavoro intervallato, Tabata). Determina come si alternano lavoro, recupero, round/intervalli e limiti temporali. *Non va confuso con lo stimolo o il profilo.*
4. **Prescrizione:** compito concreto assegnato all'utente (ripetizioni, calorie, metri, secondi, carico eventuale, numero di round o blocchi lavoro/recupero). Deve essere coerente con il protocollo scelto senza assumere stime temporali non supportate.

*Stato: confine architetturale formalizzato a livello documentale; nessun nuovo tipo TypeScript introdotto in `M.4.3.3.2`.*

---

## 3. Confini di fase: cosa è fuori perimetro M.3.1 (rinviato a M.3.2+)

- Introduzione di `ContextBridge`, punteggi di bilanciamento pattern/muscoli, filtri avanzati o nuove regole di generazione nel motore METCON.
- Funzionalità UI di lock/swap movimenti o spiegazione della proposta generata.
- Modifica di `WorkoutContext.tsx`, `ActiveWorkoutView.tsx`, `storagePersistence.ts`, `backupService.ts`, `metconTiming.ts`, `metconCandidateAdapter.ts`.
- Gestione ciclo di vita varianti orfane, reset PR selettivo (`C.8.2-D`) e biometria storica (`C.8.2-E`).

---

## 4. Conseguenze

- **Positive:** eliminazione del segnaposto `unclassified_pending_snapshot`; separazione certificata tra dati storici certificati (`S1-R`), incerti (`S1-U`), legacy (`S2`) e corrotti (`S3`); nessuna perdita silenziosa di identità o falsificazione storica nei modali di modifica.
- **Vincoli:** qualsiasi futuro consumatore di movimenti METCON (inclusi motore M.3.2 e calcolo calorico post-gate) deve rispettare il contratto di `classifyMetconMovementSemanticSnapshot()` senza fallback opportunistici sul catalogo.

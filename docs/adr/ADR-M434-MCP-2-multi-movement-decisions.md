# ADR-M434-MCP-2 — Decisioni Architetturali Approvate per il Motore Multi-Movimento & Multi-Cardio e Integrazione UI Minima (`MCP-2`)

- **Identificativo:** `ADR-M434-MCP-2`
- **Fase di formalizzazione:** `MCP-2-DA-R1` (*Formalizzazione decisioni architetturali e aggiornamento perimetro UI*)
- **Data:** 28 dicembre 2026
- **Stato:** `approved / formalized (pending implementation authorization)`
- **Modalità della fase:** `STRICT READ-ONLY` rispetto al codice applicativo, tipi, test, configurazioni, catalogo, persistenza e componenti UI.
- **ADR e documenti di riferimento:**
  - `docs/adr/ADR-M434-MCP-0-movement-count-and-duration-policy.md` (baseline `MCP-0`, non modificato)
  - `docs/audit/MCP-2-multi-movement-engine-design-report.md` (design gate `MCP-2`, non modificato)
  - `docs/audit/MCP-0-decision-matrix-and-roadmap.md` (roadmap tecnica aggiornata per perimetro `MCP-2` / `MCP-5`)
  - `docs/audit/MCP-2-DA-R1-decision-formalization-report.md` (report conclusivo di formalizzazione)

---

## 1. Contesto

La revisione indipendente del design gate `docs/audit/MCP-2-multi-movement-engine-design-report.md` ha consolidato le sette decisioni architetturali necessarie prima di avviare l'implementazione della fase **`MCP-2`**:

- `DA-1` (Pareto 5D intra-partizione e selezione cross-partizione discreta);
- `DA-2` (affinità cardio binaria presenza/assenza);
- `DA-3` (gestione `interval` con richiesta cardio non disponibile sotto `D1-A`);
- `DA-4` (dimensione massima pool cardio legacy vs `interval`);
- `DA-5` (posizionamento cardio legacy);
- `DA-6` (**nuova formulazione obbligatoria**: inclusione in `MCP-2` dell'integrazione funzionale minima UI);
- `DA-7` (riuso di `resolveExactEmomPlansForDuration()` per la fattibilità EMOM).

Questo ADR costituisce il contratto vincolante per tutte le sottofasi implementative di `MCP-2` e chiarisce il raffinamento di perimetro rispetto alla roadmap iniziale `MCP-0`.

---

## 2. Decisioni Architetturali Formalizzate (`DA-1` – `DA-7`)

### `DA-1` — Pareto 5D intra-partizione `(functionalCount, cardioCount)` e selezione cross-partizione discreta
- **Decisione:**
  1. Le 5 dimensioni Pareto di `SCORE_DIMENSIONS` (`src/utils/metconCompositionSelector.ts:65-71`) restano invariate; `totalScore === null` è invariante end-to-end.
  2. I confronti di dominanza Pareto avvengono **esclusivamente** all'interno della medesima partizione `(functionalCount, cardioCount)`, eliminando ogni confronto numerico improprio tra cardinalità differenti (`O(n)` vs `O(n²)`).
  3. Quando in modalità adattiva più partizioni `(f, c)` producono almeno una composizione valida, la selezione cross-partizione avviene **senza pesi compositi né sesta dimensione**, mediante livelli discreti basati su completezza valutativa (es. esiti non-fallback vs fallback, completezza valutabilità delle 5 dimensioni / temporale) e **tie-break deterministico seedato** sulle partizioni sopravvissute.

### `DA-2` — Affinità cardio binaria presenza/assenza nello scoring di profilo
- **Decisione:** `scoreProfileAffinity()` (`src/utils/metconCompositionScorer.ts:839-870`) mantiene la semantica **binaria** di presenza/assenza di cardio (`hasCardio = tuple.cardios.length > 0`).
- **Vincolo:** il motore **non** deve premiare automaticamente un numero maggiore di movimenti cardio (`c >= 2` non riceve alcun bonus rispetto a `c === 1`). La distribuzione resta guidata da vincoli di richiesta, formato, pool, diversità di pattern/gruppi muscolari e Pareto 5D intra-partizione.

### `DA-3` — `INTERVAL` con richiesta esplicita cardio non disponibile sotto `D1-A`
- **Decisione:** sul catalogo attuale esistono esclusivamente **3** varianti cardio ammissibili sotto `D1-A` per `interval` (`air_bike`, `shuttle_run_metcon`, `jump_rope_du`, tutte con `allowedFormats: null`).
- **Comportamento obbligatorio:** una richiesta `interval` con `cardioCount` esplicito superiore alla disponibilità reale dei candidati ammessi dai filtri hard (`>= 4` sul catalogo corrente) **deve produrre un errore diagnostico chiaro**.
- **Divieto assoluto:** nessun bypass dei filtri hard, nessuna violazione di `allowedFormats` e nessuna attivazione di `allowConditional: true` su `interval` (`D1-A` invariante).

### `DA-4` — Dimensione pool cardio legacy (`<= 9` non ridondanti) e `INTERVAL` filtrato
- **Decisione:**
  1. Per i formati legacy (`amrap`, `for_time`, `emom`), il limite del pool cardio runtime passa da `4` a **massimo 9 candidati non ridondanti** (coerente con i 9 gruppi cardio distinti oggi `eligible` nel catalogo legacy), fermi restando il limite di **6 movimenti distinti** nell'output, il tetto **`RUNTIME_MAX_TUPLES = 2400`** e il **budget globale di validazione `64`**.
  2. Per `interval`, il motore utilizza **esclusivamente** i candidati effettivamente ammessi dai propri filtri hard (`D1-A` e `allowedFormats` inclusi).
- **Implicazione algoritmica verificata:** con `F = 18` e `C = 9`, lo spazio teorico di partizioni come `(4, 2)` (`110.160`), `(5, 1)` (`77.112`), `(3, 3)` (`68.544`) e `(2, 4)` (`19.278`) supera ampiamente `2.400`; resta quindi vincolante la **strategia di ricerca ibrida (D)**: pruning anticipato per `redundancyGroup` e unicità `variantId`, allocazione per partizione entro `2.400` tuple e campionamento deterministico seedato, senza aumentare né `2.400` né `64`.

### `DA-5` — Posizionamento cardio nei formati legacy
- **Decisione:** nei formati legacy (`amrap`, `for_time`, `emom`), i movimenti cardio in `allMovements` sono collocati come **prefisso contiguo**:
  `[...cardioMovements, ...functionalMovements]`
- **Implicazione sui validatori e generatori:** `metconValidation.ts` (linee `1218-1225, 1399-1404`) deve validare l'intero prefisso contiguo `0 .. cardioMovements.length - 1` come movimenti cardio e l'intero suffisso successivo come funzionali (vietando duplicati `variantId` e imponendo `distinctCount <= 6`), senza più assumere `cardioMovements.length <= 1` né cardio al solo indice `0`. Le istruzioni testuali `amrap`/`emom` devono riflettere dinamicamente `0`, `1` o `N` stazioni cardio.

### `DA-6` — Integrazione funzionale minima della UI inclusa in `MCP-2` *(NUOVA FORMULAZIONE OBBLIGATORIA)*
- **Decisione che supera la precedente ipotesi di rinvio a `MCP-5`:**
  **`MCP-2` deve comprendere anche l'integrazione funzionale minima della UI necessaria a mostrare immediatamente tutti i movimenti selezionati dal generatore.**
- **Requisiti vincolanti (9/9):**
  1. La UI (`src/components/MetconGeneratorModal.tsx`) deve mostrare **tutti** i movimenti funzionali (`functionalMovements[]`).
  2. La UI deve mostrare **tutti** i movimenti cardio presenti in `cardioMovements[]`.
  3. La UI **non deve dipendere** dal campo singolare `cardioMovement` per rappresentare la composizione completa.
  4. Le proiezioni singolari (`cardio`, `cardioMovement`) restano **esclusivamente** compatibilità di dominio (`length === 1`, altrimenti `undefined`) e non diventano fonti alternative di verità.
  5. Le composizioni senza cardio (`0`), con un cardio (`1`) o con più cardio (`>= 2`) devono essere rappresentate correttamente (conteggio header, lista schede cardio, numerazione sequenziale degli esercizi funzionali successivi).
  6. Nessun movimento selezionato può essere omesso dalla visualizzazione.
  7. **Divieto di scope creep grafico:** non introdurre redesign grafico, nuove schermate, nuove interazioni, nuovi controlli obbligatori o modifiche estetiche non necessarie.
  8. **Compatibilità legacy:** conservare integralmente il comportamento e la rappresentazione dei risultati legacy (inclusi eventuali fixture/record con sola proprietà singolare `cardioMovement` priva di `cardioMovements[]`, normalizzando in sola lettura a livello UI/adapter senza alterare la fonte canonica dei nuovi output).
  9. **Coordinamento obbligatorio:** l'aggiornamento UI deve essere coordinato con l'integrazione del generatore — non deve esistere una versione operativa che genera più cardio ma ne mostra soltanto uno.
- **Ruolo residuo di `MCP-5`:** eventuali miglioramenti grafici e UX (es. controlli opzionali di personalizzazione avanzata e messaggi diagnostici estesi) restano a `MCP-5`, **non** il supporto funzionale iniziale alle composizioni multi-cardio.

### `DA-7` — Fattibilità temporale EMOM mediante riuso di `resolveExactEmomPlansForDuration()`
- **Decisione:** riutilizzare direttamente `resolveExactEmomPlansForDuration()` (`src/utils/metconTiming.ts:218-290`) per calcolare la fattibilità temporale EMOM di ciascuna partizione `(f, c)`. **Vietato duplicare questa logica** in `metconGenerator.ts` o altrove.
- **Comportamento verificato e vincolante (`movementsCount = f + c`):**
  - Per **`alternating_station`**: rispettare la divisibilità esatta `requestedDurationSec % (movementsCount * intervalSec) === 0`.
  - Per **`all_movements`**: rispettare `requestedDurationSec % intervalSec === 0` e **non introdurre** divisibilità per `movementsCount`.
- **Aggiornamento richiesto in `metconGenerator.ts`:** rimuovere tutte le assunzioni `targetCount + 1` (linee `1628, 1653, 1671, 1721`) passando l'esatta somma `f + c` della partizione valutata.

---

## 3. Riferimenti a Conflitti e Superamenti rispetto a Documenti Precedenti

1. **Superamento parziale `MCP-0` / `ADR-M434-MCP-0` per `DA-6`:**
   - `ADR-M434-MCP-0` (riga `70`, documento storico non modificato) e la roadmap `docs/audit/MCP-0-decision-matrix-and-roadmap.md` ipotizzavano di differire a `MCP-5` l'adeguamento di `MetconGeneratorModal.tsx`.
   - Con `MCP-2-DA-R1`, tale rinvio è **formalmente respinto**: il supporto funzionale minimo UI (`cardioMovements[]` 0..N) entra nel perimetro obbligatorio di `MCP-2`; `MCP-5` conserva soli miglioramenti UX/estetici.
   - `docs/audit/MCP-0-decision-matrix-and-roadmap.md` è stato aggiornato nella sezione roadmap (§2, voci `MCP-2` e `MCP-5`, con nota di superamento su `OQ-1`), lasciando inalterati i report storici (`MCP-0-formalization-report.md`, `MCP-2-multi-movement-engine-design-report.md`) e gli ADR precedenti.
2. **Aggiornamento baseline pool cardio legacy (`DA-4`):**
   - `RUNTIME_MAX_CARDIO_POOL_SIZE` passa da `4` (baseline precedente in `src/utils/metconGenerator.ts:296`) a un massimo di **`9` candidati non ridondanti** sui formati legacy, senza alterare `RUNTIME_MAX_TUPLES = 2400` né `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64`.
3. **Nessun conflitto con gli invarianti fondamentali:**
   - `E1-SF` rimane tracciato separatamente (`OPEN`).
   - `MCP-3` (durata `35'` su tutti i formati, `OQ-3`, `OQ-4`), `MCP-R4C` (`intervalEngine.ts:374`) e `MCP-4` (progressione storica D3) restano fuori dal perimetro `MCP-2`.

---

## 4. Invarianti Non Negoziabili da Preservare in `MCP-2`

1. Massimo **6 movimenti distinti** complessivi (`functionalCount + cardioCount <= 6`, unicità per `variantId`).
2. `6` è un **limite massimo**, non un obiettivo.
3. **Nessuna distribuzione predefinita** o obbligatoria dei movimenti (nessun preset `4+2` / `3+3`).
4. `cardios[]` (`CandidateTuple`) e `cardioMovements[]` (`GeneratedMetconBase`) uniche fonti canoniche.
5. `cardio` e `cardioMovement` solo proiezioni read-only di compatibilità: valorizzate **esclusivamente** quando la cardinalità cardio è `1`, `undefined` per `0` o `>= 2`.
6. Budget globale di validazione massimo **`64`**, condiviso su tutta la generazione (nessun budget separato per partizione; cache lookup **prima** dell'addebito budget).
7. Limite esplorazione combinatoria **`2.400` tuple** rispettato secondo la strategia ibrida approvata (pruning + ripartizione/campionamento seedato per partizione).
8. Pareto esattamente a **5 dimensioni**; `totalScore === null`.
9. **Nessuna modifica** al catalogo (`defaultVariants.ts`).
10. **Nessuna modifica** allo schema `Backup V2` (`backupService.ts`).
11. **Nessuna modifica** al runtime `R4` (`intervalEngine.ts`).
12. Finding **`E1-SF`** lasciato aperto e separato.
13. **WOD predefiniti e benchmark (`64` in `ALL_CROSSFIT_WODS`, esenzione `D6`)** e record storici/legacy mantengono integralmente la loro struttura originale.
14. Nessun vincolo temporale universale né rapporto lavoro/recupero arbitrario imposto.
15. Invariante `D1-A` su `interval` (`allowConditional === false` assoluto, nessun fallback L2 conditional).
16. Invariante `MCP-1-R1`: richieste adattive non-`interval` impongono `minFunctionalCount = 2`; richieste esplicite non vengono mai ridotte silenziosamente in L1.

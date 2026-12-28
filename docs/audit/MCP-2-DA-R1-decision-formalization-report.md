# MCP-2-DA-R1 — Report di Formalizzazione Decisioni Architetturali e Aggiornamento Perimetro UI

**Data:** 28 dicembre 2026  
**Workspace:** `/app/applet` (`diariopalestra`)  
**Fase:** `MCP-2-DA-R1`  
**Modalità:** `STRICT READ-ONLY` rispetto al codice applicativo; aggiornamento documentale autorizzato  
**ADR creato:** `docs/adr/ADR-M434-MCP-2-multi-movement-decisions.md`  
**Design gate di riferimento:** `docs/audit/MCP-2-multi-movement-engine-design-report.md`  
**Verdetto:** `MCP-2-DA-R1 COMPLETED — READY FOR IMPLEMENTATION REVIEW`

---

## 1. Sintesi Esecutiva

Questa fase ha formalizzato le sette decisioni architetturali approvate dall'utente (`DA-1`–`DA-7`) a valle della revisione indipendente di `docs/audit/MCP-2-multi-movement-engine-design-report.md`, recependo la **nuova formulazione obbligatoria di `DA-6`** che include l'integrazione funzionale minima della UI direttamente nel perimetro di **`MCP-2`**.

Non è stata apportata **alcuna modifica** al codice applicativo, ai tipi, ai test, alle configurazioni, al catalogo, alla persistenza, ai componenti UI o ai report delle fasi precedenti.

---

## 2. Decisioni Architetturali Formalizzate (`DA-1` – `DA-7`)

| ID | Decisione formalizzata | Impatto contrattuale per `MCP-2` | Stato |
|---|---|---|---|
| **DA-1** | Pareto 5D intra-partizione `(functionalCount, cardioCount)`, senza confronti numerici impropri tra partizioni; selezione cross-partizione tramite livelli discreti, completezza valutativa e tie-break deterministico seedato. | `metconCompositionSelector.ts`: raggruppamento obbligatorio per `(f, c)` prima di `computeParetoFrontier()`, nessuna 6ª dimensione, `totalScore === null`, meta-selezione discreta tra partizioni valide. | Formalizzata in `ADR-M434-MCP-2` |
| **DA-2** | Affinità cardio **binaria presenza/assenza** (`hasCardio`); non premiare automaticamente un numero maggiore di movimenti cardio. | `metconCompositionScorer.ts` (`scoreProfileAffinity()`, `839-870`): derivare `hasCardio = tuple.cardios.length > 0` senza introdurre bonus per `c >= 2` rispetto a `c === 1`. | Formalizzata in `ADR-M434-MCP-2` |
| **DA-3** | `INTERVAL` con richiesta esplicita cardio non disponibile deve produrre un errore diagnostico chiaro; nessun bypass dei filtri hard. Sul catalogo attuale sono presenti **3** cardio compatibili `D1-A` (`air_bike`, `shuttle_run_metcon`, `jump_rope_du`). | `metconGenerator.ts`: nessun sblocco di `conditional` (`allowConditional === false` assoluto) né aggiramento di `allowedFormats`; fallimento diagnostico chiaro per richieste esplicite `>= 4` sul catalogo corrente. | Formalizzata in `ADR-M434-MCP-2` |
| **DA-4** | Pool cardio legacy massimo **9 candidati non ridondanti**, fermi restando il limite complessivo di **6 movimenti distinti** e il budget di ricerca (`2400` tuple, `64` validazioni). `INTERVAL` utilizza esclusivamente i candidati effettivamente ammessi dai propri filtri. | `metconGenerator.ts`: aggiornamento di `RUNTIME_MAX_CARDIO_POOL_SIZE` (da `4` a `9` non ridondanti sui formati legacy); confermata strategia di ricerca ibrida D per gestire picchi teorici `F=18, C=9` (es. `(4,2)=110.160`, `(5,1)=77.112`, `(3,3)=68.544`, verificati via `npx tsx`) entro `2.400` tuple e `64` tentativi. | Formalizzata in `ADR-M434-MCP-2` |
| **DA-5** | Posizionamento cardio legacy come **prefisso contiguo**: `[...cardioMovements, ...functionalMovements]`. | `metconGenerator.ts` + `metconValidation.ts`: rimozione del limite `i === 0` (`1399-1404`) a favore della validazione del prefisso contiguo cardio + suffisso funzionali, senza duplicati `variantId` e con `distinctCount <= 6`. | Formalizzata in `ADR-M434-MCP-2` |
| **DA-6** | **Nuova formulazione obbligatoria:** `MCP-2` comprende anche l'integrazione funzionale minima della UI (`MetconGeneratorModal.tsx`) necessaria a mostrare immediatamente tutti i movimenti selezionati dal generatore. | Vedi §3 dedicata sotto. | Formalizzata in `ADR-M434-MCP-2` + roadmap aggiornata |
| **DA-7** | Riutilizzare `resolveExactEmomPlansForDuration()` (`src/utils/metconTiming.ts:218-290`) per la fattibilità temporale EMOM, senza duplicarne la logica. Per `alternating_station` rispettare divisibilità per `movementsCount × intervalSec`; per `all_movements` non introdurre divisibilità per `movementsCount`. | `metconGenerator.ts` (`1624-1723`): sostituire l'hardcoding `targetCount + 1` con la cardinalità `f + c` della partizione valutata e delegare integralmente a `resolveExactEmomPlansForDuration()`. | Formalizzata in `ADR-M434-MCP-2` |

---

## 3. Nuova Formulazione Obbligatoria di `DA-6`

La precedente ipotesi di rinviare l'adeguamento UI a `MCP-5` è **respinta**. `MCP-2` include obbligatoriamente l'integrazione funzionale minima della UI coordinata con l'estensione del generatore.

### Requisiti vincolanti verificati su `src/components/MetconGeneratorModal.tsx` (`976-1067`)

1. Mostrare **tutti** i movimenti funzionali (`functionalMovements[]`).
2. Mostrare **tutti** i movimenti cardio presenti in `cardioMovements[]`.
3. Non dipendere dal campo singolare `cardioMovement` per rappresentare la composizione completa.
4. Mantenere le proiezioni singolari (`cardio`, `cardioMovement`) esclusivamente come compatibilità di dominio (`undefined` quando `length === 0` oppure `>= 2`), mai come fonti alternative di verità.
5. Rappresentare correttamente composizioni con `0`, `1` o `>= 2` cardio (conteggio header, schede cardio e numerazione progressiva degli esercizi funzionali successivi).
6. Garantire che nessun movimento selezionato venga omesso dalla visualizzazione.
7. Non introdurre redesign grafico, nuove schermate, nuove interazioni o modifiche estetiche non necessarie.
8. Conservare integralmente il comportamento e la rappresentazione dei risultati legacy (inclusi test/fixture esistenti come `src/tests/metconGeneratorModal.test.tsx:44-70` che costruiscono mock legacy con solo `cardioMovement`, mediante sola normalizzazione di lettura in compatibilità senza alterare il contratto canonico dei nuovi output).
9. L'aggiornamento UI deve avvenire **coordinatamente** con l'integrazione del generatore: nessuna versione operativa potrà generare più cardio mostrandone soltanto uno.

**Ruolo residuo di `MCP-5`:** limitato a eventuali miglioramenti grafici, UX ed estensione diagnostica, **non** al supporto funzionale iniziale delle composizioni multi-cardio.

---

## 4. Documenti Creati e Aggiornati

| File | Azione | Scopo e conformità |
|---|---|---|
| `docs/adr/ADR-M434-MCP-2-multi-movement-decisions.md` | **Creato** | ADR dedicato che formalizza `DA-1`–`DA-7`, i 9 requisiti `DA-6`, i riferimenti di superamento e i 16 invarianti non negoziabili di `MCP-2`. |
| `docs/audit/MCP-2-DA-R1-decision-formalization-report.md` | **Creato** | Questo report di formalizzazione `MCP-2-DA-R1`. |
| `docs/audit/MCP-0-decision-matrix-and-roadmap.md` | **Aggiornato (sola roadmap)** | Aggiornati esclusivamente il riferimento `OQ-1` e la Sezione 2 (`MCP-2` e `MCP-5`) per allineare il perimetro a `DA-6` (`MetconGeneratorModal.tsx` in `MCP-2`, soli miglioramenti UX/grafici in `MCP-5`) e `DA-4` (`<= 9` cardio non ridondanti legacy). |

### Conferma di assenza modifiche al codice e ai documenti storici

- **Zero modifiche** a: codice applicativo (`src/`), test (`src/tests/`), tipi (`src/types/`), configurazioni (`package.json`, `tsconfig.json`, `vite.config.ts`), catalogo (`src/data/`), persistenza (`src/utils/backupService.ts`), componenti UI (`src/components/`), runtime R4 (`src/utils/intervalEngine.ts`).
- **Zero modifiche** agli ADR precedenti (`docs/adr/001-*`, `002-*`, `003-*`, `ADR-M434-B4-001*`, `ADR-M434-MCP-0*`, `ADR-M434-R5-*`).
- **Zero riscritture retroattive** dei report delle fasi precedenti (`MCP-0-formalization-report.md`, `MCP-1*`, `MCP-1-R1*`, `MCP-2-multi-movement-engine-design-report.md`).
- **Nessuna fase implementativa avviata** (`MCP-2-A`, `MCP-2-B`, `MCP-2-C` non iniziate).

---

## 5. Analisi Conflitti con ADR e Roadmap Esistenti

| Documento verificato | Evidenza rilevata | Stato conflitto e risoluzione applicata |
|---|---|---|
| `docs/audit/MCP-0-decision-matrix-and-roadmap.md` (`16, 48-55, 78-83`) | Assegnava l'adeguamento di `MetconGeneratorModal.tsx` a `MCP-5` anziché a `MCP-2` e non rifletteva il limite legacy `<= 9` di `DA-4`. | **Risolto:** roadmap aggiornata in Sezione 2 (`MCP-2` include UI minima; `MCP-5` solo miglioramenti UX/grafici) con nota di raccordo su `OQ-1`. |
| `docs/adr/ADR-M434-MCP-0-movement-count-and-duration-policy.md` (`70, 237`) | Riga `70` prevedeva di tenere bloccati i `>= 2` cardio fino all'adeguamento modale in fase separata; riga `237` citava la baseline allora vigente `RUNTIME_MAX_CARDIO_POOL_SIZE = 4`. | **Tracciato senza alterare l'ADR precedente:** `ADR-M434-MCP-2` (§3) documenta formalmente il superamento controllato per `DA-6` (integrazione coordinata in `MCP-2`) e `DA-4` (`<= 9` cardio non ridondanti legacy). |
| `docs/audit/MCP-2-multi-movement-engine-design-report.md` | Report storico di design gate che elencava `DA-1`–`DA-7` come decisioni ancora da confermare (incl. precedente proposta di differire UI a `MCP-5`). | **Non modificato** (divieto di alterazione retroattiva dei report precedenti); superato formalmente dal presente `MCP-2-DA-R1` e da `ADR-M434-MCP-2`. |
| `docs/adr/ADR-M434-R5-P1*`, `P2*`, `B4-001*`, `001`–`003` | Invarianti Pareto 5D (`totalScore === null`), determinismo PRNG, separazione R4, `cardioCandidates[]` in `metconIntervalComposer.ts`, `resolveExactEmomPlansForDuration()` in `metconTiming.ts`. | **Nessun conflitto:** tutte le decisioni `DA-1`–`DA-7` sono pienamente coerenti con i contratti R4, R5 e B4 esistenti. |

---

## 6. Elenco dei Vincoli per le Implementazioni Successive (`MCP-2` e seguenti)

Le sottofasi esecutive di `MCP-2` dovranno rispettare rigorosamente ogni vincolo sottostante:

1. **Cardinalità:** massimo **6 movimenti distinti** (`variantId` univoci, `functionalCount + cardioCount <= 6`); `6` è un tetto massimo e non un obiettivo; nessuna distribuzione predefinita obbligatoria; in modalità adattiva non-`interval` vale `minFunctionalCount = 2` (`MCP-1-R1`).
2. **Modello canonico:** `cardios[]` e `cardioMovements[]` uniche fonti di verità; `cardio` e `cardioMovement` solo proiezioni read-only valorizzate esclusivamente per `length === 1` (`undefined` per `0` e `>= 2`).
3. **Ricerca e budget:** pool cardio legacy massimo `9` candidati non ridondanti; `interval` limitato ai soli candidati ammessi dai filtri hard (`D1-A`, oggi `3`); tetto esplorazione **`2.400` tuple** con strategia ibrida (pruning anticipato + allocazione per partizione + sampling seedato); **budget globale `64`** condiviso tra partizioni, con cache lookup **prima** dell'addebito budget e finestra *round-robin* deterministica.
4. **Pareto e scoring:** esattamente **5 dimensioni** in `SCORE_DIMENSIONS`; `totalScore === null`; confronti Pareto solo intra-`(f, c)`; selezione cross-partizione discreta per livelli/completezza e tie-break da seed (`DA-1`); affinità cardio binaria presenza/assenza (`DA-2`).
5. **Formati e validazione:** prefisso contiguo `[...cardioMovements, ...functionalMovements]` nei formati legacy (`DA-5`); EMOM tramite riuso esclusivo di `resolveExactEmomPlansForDuration()` con `movementsCount = f + c` (`DA-7`); su `interval` invio di tutti i `cardios[]` a `composeIntervalSequence()` e blocco assoluto L2 `conditional` (`D1-A`, `DA-3`); nessuna riduzione silenziosa in fallback L1 per conteggi espliciti.
6. **UI `MetconGeneratorModal.tsx` coordinata in `MCP-2` (`DA-6`):** visualizzare tutti i `functionalMovements[]` e tutti i `cardioMovements[]` (0, 1 o N) senza dipendere da `cardioMovement`, mantenendo compatibilità con risultati legacy e **senza redesign, nuove schermate o nuove interazioni non necessarie**.
7. **Confini inviolabili:** nessuna modifica a `defaultVariants.ts`, `backupService.ts` (`BACKUP_SCHEMA_VERSION = 2`), `intervalEngine.ts` (runtime R4), `metconHardFilter.ts`, né ai `64` WOD predefiniti/benchmark (`D6`); `E1-SF` lasciato aperto e separato; `MCP-3`, `MCP-R4C` e `MCP-4` non anticipati; nessun vincolo temporale universale né rapporto lavoro/recupero arbitrario.

---

## 7. Verifiche Eseguite in Questa Fase

- Ispezione read-only degli ADR esistenti (`docs/adr/`), della roadmap (`docs/audit/MCP-0-decision-matrix-and-roadmap.md`), di `src/utils/metconTiming.ts:210-290` (`resolveExactEmomPlansForDuration`), `src/utils/metconGenerator.ts:1600-1740`, `src/components/MetconGeneratorModal.tsx:100-160, 960-1080` e `src/tests/metconGeneratorModal.test.tsx`.
- Calcolo combinatorio read-only per `F=18, C=9` tramite `npx tsx -e` (exit `0`).
- Ambiente confermato: `NO_GIT` (`.git` assente), `NO_ESLINT_CONFIG` (`package.json` usa `tsc --noEmit`). Nessun test runner modificato né build eseguita in modalità read-only.

---

## Verdetto Finale

**`MCP-2-DA-R1 COMPLETED — READY FOR IMPLEMENTATION REVIEW`**

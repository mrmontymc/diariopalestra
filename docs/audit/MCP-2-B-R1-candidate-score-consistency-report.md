# MCP-2-B-R1 — Candidate Tuple / Scored Result Consistency Validation Report

**Data:** 2026-12-28  
**Fase:** `MCP-2-B-R1` (Candidate Tuple / Scored Result Consistency Validation)  
**Modalità:** Implementazione controllata a perimetro rigoroso  
**Verdetto:** **MCP-2-B-R1 COMPLETED — READY FOR ARCHITECT REVIEW**

---

## 1. File modificati e creati

### File applicativo modificato
1. `src/utils/metconCompositionSelector.ts`

### File di test modificato
2. `src/tests/metconCompositionSelector.test.ts`

### Report creato
3. `docs/audit/MCP-2-B-R1-candidate-score-consistency-report.md`

Nessun altro file è stato toccato (`metconCompositionScorer.ts`, `metconSpaceGenerator.ts`, `metconGenerator.ts`, `metconValidation.ts`, `metconIntervalComposer.ts`, `intervalEngine.ts`, UI, catalogo, tipi, persistenza e Backup V2 sono rimasti invariati). `MCP-2-C` non è stata avviata.

---

## 2. Causa dell'incoerenza

In `selectScoredComposition()` (`src/utils/metconCompositionSelector.ts`), la fase di validazione strutturale verificava correttamente la validità della tupla (`totalScore === null`, `functionals` non vuoto salvo `allowCardioOnly`, validità `isCardio`, unicità dei `variantId` in `tuple`, limite `<= 6`), ma non controllava che i campi riassuntivi in `entry.scored` (`scored.candidateVariantIds` e `scored.hasCardio`) rappresentassero esattamente gli stessi movimenti della tupla (`tuple.functionals` + `tuple.cardios` oppure `tuple.cardio` legacy).

Di conseguenza, una `ScoredCandidateEntry` costruita con `scored` disallineato (es. `hasCardio` incoerente con `cardios.length > 0`, ID mancanti, ID extra o duplicati in `scored.candidateVariantIds`) poteva superare il filtro strutturale ed entrare nei bucket di selezione, alterando `validCount`, frontiera Pareto, tie-break o la diagnostica `selectedHasCardio`.

Inoltre, `getCanonicalScoredCandidateKey()` e `computeParetoFrontier()` concatenavano `entry.scored.candidateVariantIds.join('|')` assumendo un array già ordinato, esponendo un potenziale dipendenza dall'ordine qualora un chiamante fornisse gli stessi ID in ordine non canonico.

---

## 3. Modifiche effettuate (`src/utils/metconCompositionSelector.ts`)

1. **Validazione strutturale estesa in `selectScoredComposition()`:**
   - Verifica che `typeof entry.scored.hasCardio === 'boolean'` e `Array.isArray(entry.scored.candidateVariantIds)`.
   - Verifica **coerenza cardio** dopo la risoluzione di `cardios` (incluso supporto legacy `tuple.cardio` come array di un elemento tramite `resolveTupleCardios()`):
     `entry.scored.hasCardio === (cardios.length > 0)`.
   - Verifica **coerenza degli ID** indipendente dall'ordine tra l'insieme `seenIds` (tutti i `variantId` distinti di `tuple.functionals` e `cardios`) e `entry.scored.candidateVariantIds`:
     - `scoredIds.length === seenIds.size`;
     - ogni elemento in `scoredIds` è una stringa non vuota, non duplicata in `scoredIdSet` e presente in `seenIds`;
     - `scoredIdSet.size === seenIds.size`.
2. **Chiave canonica e frontiera Pareto strettamente indipendenti dall'ordine senza mutare `scored`:**
   - `getCanonicalScoredCandidateKey()` e `computeParetoFrontier()` ordinano una copia difensiva `[...entry.scored.candidateVariantIds].sort(compareAsciiStrings).join('|')`.
   - `entry.scored.candidateVariantIds` ed `entry.scored.hasCardio` non vengono mai modificati o ricostruiti silenziosamente.

---

## 4. Comportamento delle entry incoerenti

- Qualsiasi `ScoredCandidateEntry` che violi la coerenza tra `tuple` e `scored` (ID funzionale o cardio mancante, ID extra, ID duplicato, `hasCardio` discordante) viene scartata durante la validazione strutturale prima del raggruppamento per partizione `(f, c)`.
- Non viene applicata alcuna correzione automatica, ricostruzione silenziosa o fallback sui dati dello scoring.
- Le entry incoerenti non contribuiscono a `validCount`, non entrano in nessuna partizione, non partecipano alla frontiera Pareto né al tie-break deterministico; se nessuna entry coerente rimane disponibile, viene mantenuta la diagnostica esistente (`selected: null`, `validCount: 0`, `selectedHasCardio: false`).
- Per ogni composizione selezionata, `diagnostics.selectedHasCardio` riflette sempre sia `selected.scored.hasCardio` sia la reale presenza di movimenti cardio nella tupla selezionata.

---

## 5. Test aggiunti (`src/tests/metconCompositionSelector.test.ts`)

Aggiunto il blocco `describe('MCP-2-B-R1 — Candidate Tuple / Scored Result Consistency Validation', ...)` con 10 test dedicati:

1. Tupla con due cardio e `scored.hasCardio: false`: entry esclusa (`validCount: 0`, `selected: null`).
2. Tupla senza cardio e `scored.hasCardio: true`: entry esclusa (`validCount: 0`, `selected: null`).
3. ID di un movimento funzionale mancante da `candidateVariantIds`: entry esclusa.
4. ID di un cardio mancante da `candidateVariantIds`: entry esclusa.
5. ID aggiuntivo in `candidateVariantIds`: entry esclusa.
6. ID duplicato in `candidateVariantIds` (sia con lunghezza maggiorata sia con lunghezza uguale tramite sostituzione): entry esclusa.
7. Stessi ID in ordine differente: entry accettata senza mutazione/riscrittura silenziosa di `scored.candidateVariantIds`.
8. Tupla legacy con `cardio` singolare e scoring coerente: entry valida; varianti legacy incoerenti (flag `hasCardio: false` o ID cardio mancante) escluse.
9. Pool misto con entry incoerenti a punteggio più alto ed entry coerenti: selezione esclusivamente tra quelle coerenti e allineamento costante di `diagnostics.selectedHasCardio` (`true` o `false`).
10. Determinismo completo con ordini di input differenti (sia ordine dell'array `candidates` sia ordine degli elementi in `functionals` e `candidateVariantIds`).

---

## 6. Verifiche eseguite e limitazioni ambientali

| Controllo | Comando | Exit Code | Esito osservato |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | `0` | Nessun errore |
| Test mirati Selector | `npx vitest run src/tests/metconCompositionSelector.test.ts` | `0` | `1/1` file, `25/25` test superati (`818ms`) |
| Suite completa | `npm run test` | `0` | `85/85` file, `1291/1291` test superati (`283.64s`) |
| Build di produzione + PWA | `npm run build` | `0` | `vite v8.3.6`, `1952` moduli trasformati, `2.12s`; `PWA v2.0.0` (`generateSW`, `precache 20 entries`, `3092.11 KiB`, `dist/sw.js`) |
| ESLint | — | N/A | **NO_ESLINT_CONFIG**: nessuna configurazione ESLint presente nel repository (`npm run lint` esegue `tsc --noEmit`; TypeScript non viene riportato come ESLint) |
| Diff Git | — | N/A | **NO_GIT**: directory `.git` assente nel workspace `/app/applet` |

---

**VERDETTO FINALE:** `MCP-2-B-R1 COMPLETED — READY FOR ARCHITECT REVIEW`

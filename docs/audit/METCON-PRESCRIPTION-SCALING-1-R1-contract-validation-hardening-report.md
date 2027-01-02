# IRONTRACK — METCON-PRESCRIPTION-SCALING — M.PS-1-R1
## Prescription Contract Validation Hardening — Report Finale

**Fase:** `METCON-PRESCRIPTION-SCALING — M.PS-1-R1`  
**Dipendenza:** `METCON-PRESCRIPTION-SCALING — M.PS-1 (completata con riserva)`  
**Stato:** Indurimento strutturale e semantico dei validatori di input/output (`validateMetconPrescriptionContext()` e `validateMetconPrescriptionResultInvariants()`) completato; **nessuna modifica alla matrice `5 × 4`, nessuna formula di scaling (`M.PS-2+`), nessuna promozione dei warning ad errori, nessuna modifica a generatore, catalogo, persistenza o UI**.  
**Workspace:** `/app/applet`

---

## 1. Perimetro file modificati/creati

| File | Azione | Motivazione |
|---|---|---|
| `src/utils/metconPrescriptionSpec.ts` | Modificato (solo validatori) | Rafforzamento completo di `validateMetconPrescriptionContext()` e `validateMetconPrescriptionResultInvariants()` riusando i validatori canonici di `metconCatalog.ts` (`VALID_METCON_PRESCRIPTION_UNIT_SET`, `getEvenIntegersInRange`, `isPrescriptionParityValid`, `isValidMetconLaterality`, `requiresEvenRepCount`) e `metconTiming.ts` (`VALID_METCON_EMOM_MODES`). Nessuna modifica alla matrice `METCON_PROFILE_FORMAT_PRESCRIPTION_MATRIX`, a `METCON_FORMAT_DOMAIN_POLICIES` o a `UNSPECIFIED_PROFILE_FORMAT_BASELINE`. |
| `src/tests/metconPrescriptionContracts.test.ts` | Modificato (aggiunta suite `M.PS-1-R1`) | Aggiunti 9 nuovi blocchi di test (`describe('M.PS-1-R1 — Prescription Contract Validation Hardening')`) a copertura dei 13 scenari negativi obbligatori, del caso limite `min === max`, della preservazione dei warning e della verifica positiva di tutti i `73` movimenti con `prescriptions` reali del catalogo `INITIAL_EXERCISE_VARIANTS`. |
| `docs/audit/METCON-PRESCRIPTION-SCALING-1-R1-contract-validation-hardening-report.md` | Creato | Presente report di chiusura della fase correttiva `M.PS-1-R1`. |

### File esplicitamente NON modificati
- `src/types/metconEngine.ts` (nessuna incoerenza strutturale riscontrata: lasciato intatto)
- `src/utils/metconProfiles.ts`
- `src/utils/metconGenerator.ts` (versione regole invariata: `2.3.0`)
- `src/utils/metconCandidateAdapter.ts`
- `src/utils/metconIntervalComposer.ts`
- `src/utils/metconCompositionScorer.ts`
- `src/utils/metconCompositionSelector.ts`
- `src/utils/metconHardFilter.ts`
- `src/utils/intervalEngine.ts`
- `src/data/defaultVariants.ts`
- `src/types/workout.ts`
- Tutti i moduli di persistenza, snapshot e UI React.

---

## 2. Audit preliminare del catalogo reale (`INITIAL_EXERCISE_VARIANTS`)

Prima dell'indurimento dei validatori è stato verificato l'intero catalogo reale per evitare rotture sui dati esistenti:
- Varianti totali con `metconMetadata`: **101** (`28` con `eligible === false` / `not_eligible` prive di `prescriptions`).
- Varianti con `metconMetadata.prescriptions` non vuoto: **73**.
- Bounding reali: **0** range con estremi non interi, **0** fallimenti di `isValidMetconPrescriptionRange()`, **0** fallimenti di parità pari su movimenti `unilateral` / `alternating` con unità `'ripetizioni'`.
- Caso `min === max`: ammesso dal dominio (`max >= min` e `min > 0`) e preservato nei validatori.
- Quantizzazione futura (`5s`, `10m`, ecc.): **non** imposta in `M.PS-1-R1`, poiché riservata al futuro motore di scaling `M.PS-2+`.

---

## 3. Regole di validazione indurite

### 3.1 `validateMetconPrescriptionContext(context)`
- **`profileId`**: se non `null`, deve appartenere a `CONDITIONING_PROFILE_REGISTRY`.
- **`movements` e `stationsCount`**: `movements` deve essere un array con lunghezza esattamente pari a `stationsCount`, intero compreso tra `1` e `METCON_MAX_TOTAL_MOVEMENTS` (`6`).
- **`timeWindow.emomMode`** (`format === 'emom'`): validato contro `VALID_METCON_EMOM_MODES`.
- **Integrità dei movimenti (`movements[i]`)**:
  - `variantId` stringa non vuota (trim) e priva di duplicati nella composizione;
  - `name` stringa non vuota (trim);
  - `laterality` (se definita) validata tramite `isValidMetconLaterality()`;
  - `availablePrescriptions` deve essere un array non vuoto.
- **Integrità dei range (`availablePrescriptions[j]`)**:
  - ogni voce deve essere un oggetto piano;
  - `unit` deve appartenere a `VALID_METCON_PRESCRIPTION_UNIT_SET` e non essere duplicata sullo stesso movimento;
  - `min` deve essere finito e `> 0` (no `NaN`, `Infinity`, `0`, negativi);
  - `max` deve essere finito, `> 0` e `>= min` (`min === max` valido);
  - quando `requiresEvenRepCount(laterality, unit)` è `true` (`unilateral`/`alternating` con `'ripetizioni'`), verifica tramite `getEvenIntegersInRange(min, max)` che esista almeno un intero pari valido (`>= 2`) nel range.

### 3.2 `validateMetconPrescriptionResultInvariants(result, movements?)`
- **`format`**: validato contro `VALID_PRESCRIPTION_FORMAT_SET`.
- **Coerenza stazioni / budget / descrittori**:
  - `stations` array con lunghezza compresa tra `1` e `METCON_MAX_TOTAL_MOVEMENTS`;
  - `sharedStationBudget.stationsCount` intero tra `1` e `METCON_MAX_TOTAL_MOVEMENTS` e uguale a `stations.length`;
  - quando `movements` è fornito, `movements.length === stations.length`.
- **Coerenza `format` ↔ `structuralRounds` ↔ `roundsSemantics`**:
  - `roundsSemantics === 'not_applicable'` impone `structuralRounds === null`; ogni altra semantica impone `structuralRounds` intero `>= 1`;
  - `amrap`: `structuralRounds === null` e `roundsSemantics === 'not_applicable'`;
  - `for_time`: `'target_rounds'` (ammesso `'not_applicable'` solo se `status === 'incompatible'`);
  - `emom`: `'emom_rotations' | 'emom_intervals'` (ammesso `'not_applicable'` solo se `status === 'incompatible'`);
  - `interval`: `'interval_rounds'` (ammesso `'not_applicable'` solo se `status === 'incompatible'`).
- **Coerenza `temporalEvaluability` e `sharedStationBudget.arithmeticVerificationKind`**:
  - se `status !== 'incompatible'`, vieta `'not_applicable'`;
  - se esiste almeno una stazione non-`secondi`, vieta `temporalEvaluability === 'evaluable'`;
  - se `temporalEvaluability === 'partially_evaluable'`, richiede almeno una stazione `'secondi'`;
  - `amrap` non può dichiarare `'evaluable'` né `'partially_evaluable'`;
  - `interval` misto (`secondi` + non temporizzate) richiede `'partially_evaluable'`;
  - `status === 'incompatible'` vieta `'evaluable'` e `'partially_evaluable'`;
  - `arithmeticVerificationKind === 'exact_seconds_sum'` vietato con stazioni non-`secondi`, vietato per `amrap`, e se `status !== 'incompatible'` ammesso solo con `temporalEvaluability === 'evaluable'`.
- **Invarianti per singola stazione (`stations[i]`)**:
  - `stationIndex` intero `>= 0`, privo di duplicati e ordinato (`stationIndex === i`);
  - `variantId` stringa non vuota; `chosenUnit` riconosciuta in `VALID_METCON_PRESCRIPTION_UNIT_SET`;
  - `prescribedQuantity`: `null` oppure finito `> 0`, e intero quando `chosenUnit === 'ripetizioni'`;
  - `allocatedWindowSec`: `null` oppure finito `> 0` solo per `chosenUnit === 'secondi'`;
  - coerenza di `evenParityRequired` e parità pari `>= 2`;
  - se `movements[i]` è fornito: corrispondenza esatta `st.variantId === desc.variantId`, presenza di `st.chosenUnit` in `desc.availablePrescriptions`, inclusione di `prescribedQuantity` in `[rx.min, rx.max]`, corrispondenza di `evenParityRequired` e validazione tramite `isPrescriptionParityValid()`.
- **Preservazione dei warning**: `status === 'prescribed_with_warnings'` con `compatibilityIssues` di `severity: 'warning'` continua a passare con zero errori.

---

## 4. Test aggiunti e risultati di verifica effettivamente eseguiti

Tutti i controlli seguenti sono stati eseguiti dopo l'ultima modifica ai file sorgente e di test:

| Verifica | Comando / Tool | Esito | Dettagli |
|---|---|---|---|
| **Applet Compile Check** | `compile_applet` | **PASS** | `Build succeeded - the applet is compiled` |
| **Applet Lint / TypeCheck** | `lint_applet` (`tsc --noEmit`) | **PASS** | `Linting completed successfully` (`$ tsc --noEmit`) |
| **TypeScript check CLI** | `npx tsc --noEmit` | **PASS (exit 0)** | 0 errori su tutto il repository |
| **Suite mirata Contratti + Profili** | `npx vitest run src/tests/metconPrescriptionContracts.test.ts src/tests/metconProfiles.test.ts` | **PASS (exit 0)** | **2/2 file verdi**, **41/41 test passati** (`17` in `metconPrescriptionContracts.test.ts` incl. 9 nuovi test `M.PS-1-R1` + `24` in `metconProfiles.test.ts`) |
| **Suite `.test.ts` (motore/dominio)** | `npx vitest run src/tests/*.test.ts` | **PASS (exit 0)** | **40/40 file verdi**, **798/798 test passati** (`99.06s`) |
| **Suite `.test.tsx` `[a-l]*.test.tsx`** | `npx vitest run src/tests/[a-l]*.test.tsx` | **PASS (exit 0)** | **22/22 file verdi**, **255/255 test passati** (`82.21s`) |
| **Suite `.test.tsx` `m*.test.tsx`** | `npx vitest run src/tests/m*.test.tsx` | **PASS (exit 0)** | **26/26 file verdi**, **367/367 test passati** (`105.85s`) |
| **Suite `.test.tsx` `[n-z]*.test.tsx`** | `npx vitest run src/tests/[n-z]*.test.tsx` | **PASS (exit 0)** | **13/13 file verdi**, **137/137 test passati** (`72.63s`) |
| **Totale suite Vitest coperta** | Somma dei 4 batch disgiunti su `src/tests/` | **101/101 file verdi** | **1557/1557 test passati**, 0 fallimenti |
| **Build di produzione + PWA** | `npm run build` | **PASS (exit 0)** | Vite build completata in `2.05s` (1965 moduli trasformati); PWA Workbox `dist/sw.js` generato (`20 entries`, `3150.49 KiB`) |

---

## 5. Commit SHA

- **Non disponibile (`NO_GIT`)**: la directory `.git` è assente nel workspace `/app/applet` (verificato con `test -d .git`), pertanto non esiste alcun commit SHA locale interrogabile.

---

## 6. Limiti della verifica

1. **Perimetro puro pre-`M.PS-2`**: l'indurimento riguarda esclusivamente i contratti e validatori in `metconPrescriptionSpec.ts`; non esiste ancora l'engine runtime `src/utils/metconPrescriptionEngine.ts` né l'integrazione nella pipeline di `metconGenerator.ts`.
2. **Nessuna verifica UI interattiva in browser live**: nessuna vista React o flusso interattivo è stato modificato in questa fase; la copertura si basa su TypeScript, tutta la suite Vitest (101 file) e build Vite + PWA.

---

**STOP — Fase `M.PS-1-R1` completata. Nessuna formula di scaling (`M.PS-2+`) implementata, in attesa di revisione e approvazione utente.**

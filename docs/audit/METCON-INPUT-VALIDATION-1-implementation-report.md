# IRONTRACK / METCON — FASE 3
## Validazione numerica e integrità dei campi — Report di audit e implementazione controllata

**Identificativo fase:** `METCON-INPUT-VALIDATION-1`  
**Stato:** COMPLETATA E VERIFICATA (in attesa di revisione utente)  
**Perimetro:** Editor e validazione di configurazione nel Workspace Metcon unificato (`MetconWorkspaceModal`, `MetconEditorPanel`, `MetconEditorMovementRow`, `metconEditorUtils`).  
**Fuori perimetro (non modificato):** `EditableNumberInput.tsx` (usato da 10+ viste non-Metcon), motore di generazione Metcon, policy durata generatore (`35 min`), catalogo esercizi, `backupService.ts` / Backup V2, storico sedute, controlli rapidi +/- in `MetconSection.tsx`, `RoutineEditorModal.tsx`.

---

## 1. Sintesi delle cause radice verificate

| # | Problema segnalato nel retest | Esito verifica nel codice | Causa radice esatta |
|---|---|---|---|
| 1 | Rotazioni EMOM `"2.5"` trasformate in `"25"` | **Confermato** | `EditableNumberInput.tsx:86` scartava silenziosamente il separatore decimale (`(!allowDecimal && /^\d*$/.test(raw))`), lasciando `"2"` e trasformando il successivo `"5"` in `"25"`. |
| 2 | Valore `"0"` accettato ma riepilogo incoerente | **Confermato** | `MetconEditorPanel.tsx` ignorava `val <= 0` / `val < 1` in `onChange`, mentre `EditableNumberInput` mostrava `"0"` prima del ripristino al `fallbackValue` su blur, lasciando invariato il riepilogo (EMOM/Tabata). |
| 3 | Durata AMRAP `"9999"` limitata silenziosamente a `120` | **Confermato** | `EditableNumberInput.tsx:100` e `clampValue` su blur applicavano un clamp silenzioso a `METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX` (`120`). |
| 4 | Riepilogo EMOM `"9999"` limitato silenziosamente a `50` | **Confermato** | Lo stesso clamp silenzioso in `EditableNumberInput.tsx:100` riduceva `targetRounds` a `METRIC_LIMITS.METCON_ROUNDS_MAX` (`50`), propagando `50` al riepilogo EMOM. |
| 5 | Movimento senza nome accettato | **Confermato** | `validateEditorDraftApplicability` controllava solo `movements.length > 0`, senza verificare `mov.name.trim().length > 0`. |
| 6 | Titolo di ~200 caratteri troncato intorno a 100 | **Non riprodotto nel codice (lacuna documentata)** | Nessun `maxLength`, `.slice(0, 100)` o `.substring(0, 100)` trovato per `MetconResultLog.title` o `MetconConfig.title` nell'intera cartella `src/`. L'unico troncamento visivo CSS è `<span className="truncate">` in `RoutinesView.tsx:232` (sola visualizzazione). L'unico limite testuale esistente nel dominio riguarda il nome degli **esercizi personalizzati** (`maxLength={80}` in `ExerciseFormModal.tsx:458` e `.slice(0, 80)` in `WorkoutContext.tsx:1284,1447`). |
| — | Caso `"-1"` (controllo preventivo, non verificato nel retest) | **Gestito e testato** | Rifiutato esplicitamente da `parseStrictIntegerInput` / `parseStrictDecimalInput` quando `min >= 0`, mantenendo `"-1"` visibile e bloccando l'applicazione. |

---

## 2. Campi analizzati e limiti esistenti riutilizzati

Nessun limite numerico arbitrario è stato inventato. Sono stati riutilizzati esclusivamente i limiti già documentati in `src/utils/numericInputRules.ts` (`METRIC_LIMITS`) e `src/utils/metconTiming.ts`.

| Campo editor | Tipo / parsing | Min | Max esistente | Vuoto / `0` consentito? | Fonte limite |
|---|---|---|---|---|---|
| AMRAP `Durata (min)` | Intero stretto | `1` | `120` | No (`0` e vuoto rifiutati) | `METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX` |
| Rounds Cap `Finestra massima (min)` | Intero stretto | `1` | `120` | No (`0` e vuoto rifiutati) | `METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX` |
| Rounds Cap `Giri di riferimento (opz.)` | Intero stretto | `0` | `50` | Sì (`0`/vuoto → `undefined`) | `METRIC_LIMITS.METCON_ROUNDS_MAX` |
| For Time `Giri target` | Intero stretto | `0` | `50` | Sì (`0`/vuoto → `undefined`) | `METRIC_LIMITS.METCON_ROUNDS_MAX` |
| For Time `Limite di tempo (min)` (se attivo) | Intero stretto | `1` | `120` | No (`0` e vuoto rifiutati) | `METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX` |
| EMOM `Frazione intervallo` | Select predefinita | — | `[30, 45, 60, 90, 120]` s | — | `EMOM_SUPPORTED_INTERVALS_SEC` |
| EMOM `Rotazioni complete` / `Numero di intervalli` | Intero stretto | `1` | `50` | No (`0` e vuoto rifiutati) | `METRIC_LIMITS.METCON_ROUNDS_MAX` |
| Tabata `Round Tabata` | Intero stretto | `1` | `50` | No (`0` e vuoto rifiutati) | `METRIC_LIMITS.METCON_ROUNDS_MAX` |
| Movimento `Nome esercizio` | Stringa `.trim()` | ≥ 1 char | Nessun limite documentato | No (`""` e solo spazi rifiutati) | Invariante integrità |
| Movimento `Ripetizioni` | Intero stretto | `1` | `200` (input editor)* | Vuoto → `undefined`; `0` esplicito rifiutato | `METRIC_LIMITS.REPS_OR_INTERVALS_MAX` |
| Movimento `Distanza (m)` | Intero stretto | `1` | `50000` | Vuoto → `undefined`; `0` esplicito rifiutato | `METRIC_LIMITS.DISTANCE_METERS_MAX` |
| Movimento `Calorie (kcal)` | Intero stretto | `1` | `3000` | Vuoto → `undefined`; `0` esplicito rifiutato | `METRIC_LIMITS.CALORIES_MAX` |
| Movimento `Durata (s)` (B3 preservato) | Intero stretto | `1` | `3600` | Vuoto → `undefined`; `0` esplicito rifiutato | `METRIC_LIMITS.ISOMETRIC_SECONDS_MAX` |
| Movimento `Carico (kg)` | Decimale stretto (`.` o `,`) | `0` | `400` | Sì (`0`/vuoto → `undefined`) | `METRIC_LIMITS.METCON_WEIGHT_KG_MAX` |
| `Titolo Metcon` | Stringa | Nessun vincolo bloccante | **Nessun limite documentato** | Non troncato | Lacuna segnalata (vedi §3) |

**Distinzione esplicita tra editor e generatore:** la policy del generatore guidato in `src/utils/metconDurationPolicy.ts` mantiene `METCON_INITIAL_MAX_DURATION_MIN = 35` minuti ed è rimasta invariata.

**\*Scoperta su WOD benchmark di catalogo:** in `src/data/crossfitBenchmarkWods.ts` (`Chad`: `repsNum: 1000`, `Walking Lunge`: `repsNum: 300`) e `src/data/navySealWorkouts.ts` (`Air Squat`: `repsNum: 300`) esistono prescrizioni ufficiali > `200`. Per evitare di bloccare l'avvio di questi WOD dal catalogo o da bozze esistenti non modificate, `validateMetconDraftFields` supporta l'opzione `allowCatalogRepCounts` (attiva solo per `draftOrigin === 'wod_catalog' | 'existing'`). Qualsiasi modifica numerica manuale nell'editor resta comunque validata rispetto a `1–200`.

---

## 3. Lacune documentali lasciate intenzionalmente invariate

1. **Lunghezza massima titolo Metcon (`METCON_TITLE_MAX_LENGTH = null`):** non esiste alcun limite di prodotto documentato nel codice per `MetconResultLog.title` / `MetconConfig.title`. Non è stato inventato un limite arbitrario da 100 caratteri: i titoli lunghi (inclusi quelli da 200+ caratteri) vengono preservati integralmente senza troncamento silenzioso. Se si desidera introdurre un tetto massimo (es. 100 o 120 caratteri), va prima confermato come decisione di prodotto.
2. **Pulsanti rapidi runtime in `MetconSection.tsx`** (`setAmrapCapMinutes`, `adjustEmomRounds`, `adjustForTimeRounds`): non modificati in questa fase perché usano solo `Math.max(1, base + delta)` senza input testuale libero.
3. **Soglia massima ripetizioni per WOD benchmark vs editor (`200` vs `300/1000`):** preservata la compatibilità catalogo; eventuale allineamento della costante `METRIC_LIMITS.REPS_OR_INTERVALS_MAX` richiede decisione di prodotto.

---

## 4. Comportamento prima vs dopo

| Caso | Prima | Dopo |
|---|---|---|
| Digita `"2.5"` in Rotazioni EMOM | Il punto veniva scartato → campo diventava `"25"` | Campo mostra `"2.5"`, `aria-invalid="true"`, errore inline `"senza decimali"`, riepilogo EMOM nascosto, `Applica` disabilitato |
| Digita `"2,5"` in campo intero | Virgola convertita/scartata | Campo mostra `"2,5"`, errore inline esplicito, `Applica` disabilitato |
| Digita `"0"` in AMRAP / EMOM / Tabata / For Time cap | Campo mostrava `"0"` poi tornava al fallback su blur, riepilogo incoerente | Campo mostra `"0"`, errore `"deve essere almeno 1"`, ultimo valore valido preservato in bozza, riepilogo nascosto se invalido, `Applica` disabilitato |
| Digita `"0"` in Giri target For Time / Rounds Cap / Carico kg | Consentito (opzionale) | Consentito esplicitamente (`0` / vuoto → `undefined`) |
| Digita `"9999"` in Durata AMRAP | Clamp silenzioso a `120` | Campo mostra `"9999"`, errore `"massimo consentito è 120 min"`, `Applica` disabilitato |
| Digita `"9999"` in Rotazioni EMOM | Clamp silenzioso a `50`, riepilogo aggiornato a `50` | Campo mostra `"9999"`, errore `"massimo consentito è 50"`, riepilogo sostituito da avviso, `Applica` disabilitato |
| Digita `"-1"` in campi con `min >= 0` | Scartato o ignorato silenziosamente | Campo mostra `"-1"`, errore esplicito con valore minimo, `Applica` disabilitato |
| Nome movimento vuoto o soli spazi | Accettato senza errore | Bordo rosso, `aria-invalid="true"`, messaggio `"il nome dell'esercizio è obbligatorio"`, `Applica` disabilitato |
| Titolo 200 caratteri | Nessun troncamento nel codice sorgente | Verificato da test: 200 caratteri preservati integralmente in editor e nel salvataggio |
| Correzione da valore invalido a valido | Dipendeva da blur/fallback | Errore rimosso immediatamente, valore valido propagato, riepilogo aggiornato, `Applica` riabilitato |

---

## 5. File creati e modificati

### File creati
- `src/utils/metconInputValidation.ts`: parser puri e validatori di campo condivisi (`parseStrictIntegerInput`, `parseStrictDecimalInput`, `validateMetconMovementName`, `validateMetconTitle`, `validateMetconDraftFields`, `METCON_TITLE_MAX_LENGTH = null`).
- `src/components/metconWorkspace/StrictNumericInput.tsx`: input testuale stretto per il solo editor Metcon che conserva il testo grezzo digitato, non scarta separatori decimali, non esegue clamp silenziosi, espone `role="alert"` e `aria-invalid`, e pulisce l'errore in unmount tramite ref.
- `src/tests/metconInputValidation.test.tsx`: suite di 14 test (8 unitari + 6 di integrazione in `MetconWorkspaceModal`) che coprono i 20 casi limite richiesti.
- `docs/audit/METCON-INPUT-VALIDATION-1-implementation-report.md`: questo report.

### File modificati
- `src/components/metconWorkspace/metconEditorUtils.ts`: estesa `validateEditorDraftApplicability` per verificare nomi movimento obbligatori, bounds numerici tramite `validateMetconDraftFields` ed errori grezzi UI (`externalFieldErrors`), con supporto opzionale `allowCatalogRepCounts`.
- `src/components/metconWorkspace/MetconEditorMovementRow.tsx`: sostituiti i due `EditableNumberInput` con `StrictNumericInput`, aggiunta validazione inline per nome movimento obbligatorio (`data-testid="workspace-editor-mov-${index}-name-error"`), segnalazione errori al parent e suggerimenti sui limiti.
- `src/components/metconWorkspace/MetconEditorPanel.tsx`: sostituiti i 6 `EditableNumberInput` di protocollo con `StrictNumericInput`, gestione `fieldErrors` con pulizia su rimozione/riordino movimenti (`movementListVersion`), protezione dei riepiloghi EMOM e Tabata quando i relativi campi sono invalidi, propagazione errori via `onFieldErrorsChange`.
- `src/components/MetconWorkspaceModal.tsx`: tracciamento `editorFieldErrors` (azzerato su sostituzione proposta/catalogo), inoltro a `validateEditorDraftApplicability` sia per disabilitazione footer sia per `ensureDraftApplicable`, supporto `allowCatalogRepCounts` per `wod_catalog`/`existing`.

### File eliminati
- Nessuno.

---

## 6. Verifiche e Quality Gates eseguiti

| Comando / controllo | Exit code | Risultato | Note |
|---|---|---|---|
| `npx vitest run src/tests/metconInputValidation.test.tsx src/tests/metconWorkspaceEditor.test.tsx src/tests/metconWorkspaceModal.test.tsx src/tests/metconWorkspaceIntegration.test.tsx src/tests/metconEmomModes.test.tsx src/tests/metconFormatsAndTiming.test.tsx src/tests/metconHubCustomizerLifecycleB3.test.tsx src/tests/metconAtomicReset.test.ts src/tests/metconStateGuards.test.tsx --reporter=dot` | `0` | **9/9 file, 142/142 test superati** (44.17s) | Include test Fase 1, Fase 2, B3 e nuova Fase 3. |
| `npx vitest run --reporter=dot` (corsa unica non shardata) | timeout stream HTTP | Interrotto dal timeout di 6 min dello streaming remoto dopo stampa di centinaia di punti verdi | Rieseguita in due shard completi. |
| `npx vitest run --shard=1/2 --reporter=default` | `0` | **50/50 file, 667/667 test superati** (206.46s) | Nessun fallimento. |
| `npx vitest run --shard=2/2 --reporter=default` | `0` | **49/49 file, 842/842 test superati** (157.74s) | Totale combinato: **99/99 file, 1.509/1.509 test superati**. |
| `lint_applet` (`tsc --noEmit`) — primo controllo | `1` | 1 errore solo nel nuovo test: `DEFAULT_VARIANTS` non esportato da `defaultVariants.ts` | Zero errori nei file di produzione. Corretto in `INITIAL_EXERCISE_VARIANTS`. |
| `npx vitest run src/tests/metconInputValidation.test.tsx --reporter=default` (post-fix import test) | `0` | **1/1 file, 14/14 test superati** (9.81s) | Verifica post-correzione export. |
| `lint_applet` (`tsc --noEmit`) — controllo finale | `0` | **Superato (0 errori)** | TypeScript pulito; ESLint non è configurato nello script `lint`. |
| `compile_applet` (build produzione) — controllo finale | `0` | **Build succeeded** | Compilazione completata senza errori. |

### Limitazioni della verifica
- Nessuna verifica manuale su browser reale/dispositivo mobile eseguita in questa sessione.
- L'intera suite non è stata rieseguita dopo la sola rinomina dell'import `DEFAULT_VARIANTS` → `INITIAL_EXERCISE_VARIANTS` in `src/tests/metconInputValidation.test.tsx`; tale file è stato rieseguito singolarmente (14/14 superati) unitamente a `tsc --noEmit` e `compile_applet`.
- Non è configurato ESLint nello script `lint` (il controllo `lint_applet` esegue `tsc --noEmit`).
- Nessuna operazione Git di scrittura eseguita e nessun diff Git ispezionato (gestione manuale utente).

---

## 7. Invarianti preservate e stato di arresto

- Nessuna modifica a Backup V2, storico sedute, generatore Metcon, policy `35 min`, catalogo varianti o controlli di esecuzione Fase 1 / Fase 2.
- Contratto B3 (`durationSec`) preservato integralmente.
- Nessun nuovo pacchetto npm introdotto.
- **Stop richiesto:** Fase 3 completata e documentata. In attesa di revisione utente prima di procedere con eventuali fasi successive (es. decisione eventuale limite titolo Metcon o nuove fasi di storico/RPE/split).

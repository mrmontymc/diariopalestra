# MCP-3-A — Initial Temporal Policy Implementation Report (35-Minute Baseline)

**Fase:** `M.4.3.4-MCP-3-A`  
**Modalità:** CONTROLLED IMPLEMENTATION — STRICT SCOPE  
**Workspace:** `/app/applet`  
**Data:** 29 dicembre 2026  
**Baseline regole generatore:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` (invariata)  
**Budget validazione globale:** `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` (invariato)  
**Backup schema:** `BACKUP_SCHEMA_VERSION = 2` (invariato)

**Documenti di riferimento (gate preliminare superato):**
- `docs/adr/ADR-M434-MCP-3-temporal-policy-decisions.md`
- `docs/audit/MCP-3-DA-R1-runtime-contract-and-decision-formalization-report.md`
- `docs/audit/MCP-0-decision-matrix-and-roadmap.md`

---

## 1. Riepilogo esecutivo

La policy temporale iniziale del blocco METCON (**ceiling di 35 minuti / 2100 secondi**) è ora effettivamente applicata nella pipeline di generazione attraverso un'unica fonte di verità pura (`resolveInitialMaxMetconDurationMin()` / `resolveInitialMaxMetconDurationSec()`), preservando la semantica temporale dei quattro formati (`amrap`, `for_time`, `emom`, `interval`), **senza clamp silenzioso**, **senza promuovere `timeCapSec` a durata prescritta** e **senza dichiarare un enforcement live di `timeCapSec` (`B-1`)**.

Tutti i quality gate eseguibili nell'ambiente sono stati superati:
- `npx tsc --noEmit`: exit `0`
- `npx vitest run src/tests/metconDurationPolicy.test.ts`: exit `0` (`23/23` test superati)
- `npx vitest run`: exit `0` (`86/86` file di test, `1322/1322` test superati)
- `npm run build`: exit `0` (Vite v8.3.6 + PWA v2.0.0 `generateSW`)

---

## 2. Perimetro dei file

### 2.1 File modificati (tutti nel perimetro autorizzato)

| File | Tipo modifica | Motivazione |
|---|---|---|
| `src/utils/metconDurationPolicy.ts` | Estensione pura | Aggiunta di `resolveInitialMaxMetconDurationSec()`, tipi (`MetconDurationCeilingField`, `MetconDurationCeilingRejectionCode`, `MetconDurationPolicyEvaluation`, `MetconIntervalDurationPolicyResult`) e validatori puri (`validateDurationMinutesAgainstPolicy`, `validateDurationSecondsAgainstPolicy`, `evaluateIntervalDurationAgainstPolicy`) derivati dalla singola fonte di verità `METCON_INITIAL_MAX_DURATION_MIN = 35`. `validateRequestedDurationMin` e `parseCustomDurationMinutesInput` preservati invariati per non rompere i contratti unitari R5.1/MCP-1 già verificati. |
| `src/utils/metconGenerator.ts` | Integrazione pipeline | Applicazione del ceiling 35 min / 2100s in `generateRandomMetcon()` (riga `3980`), in `buildEffectiveIntervalOptions()` (righe `2926–2956`) per `desiredDurationSec`, `timeCapSec` opzionale e `durationMin * 60`, e in `tryExecuteSingleIntervalPipelineSpec()` (righe `3393–3411`, `3580–3600`) tramite `evaluateIntervalDurationAgainstPolicy()`, classificando il rifiuto di policy come `failureKind: 'invalid_options'` senza confonderlo con `insufficient_candidates` o `budgetHit`. |
| `src/tests/metconDurationPolicy.test.ts` | Copertura test | Aggiunta della suite `6. MCP-3-A — Policy temporale iniziale 35 minuti (2100s) applicata ai 4 formati` (7 blocchi test, righe `445–767`). |

### 2.2 Deliverable documentale creato

- `docs/audit/MCP-3-A-temporal-policy-implementation-report.md` (questo file).

### 2.3 File intenzionalmente NON modificati

- **Autorizzati solo se necessari, lasciati invariati:**
  - `src/utils/metconTiming.ts`: valutatore matematico/fattibilità puro; i WOD storici/D6 oltre 35' devono continuare a essere valutabili senza limitazioni artificiali.
  - `src/utils/metconIntervalComposer.ts`: `metconGenerator.ts` respinge già a monte `desiredDurationSec > 2100` e `timeCapSec > 2100`, mentre gli output del composer (`prescribedDurationSec`, `deterministicKnownDurationSec`) sono validati immediatamente dopo `composeIntervalSequence()`.
- **Vietati e non toccati:**
  - `src/utils/intervalEngine.ts`
  - `src/utils/backupService.ts` e schema Backup V2 (`BACKUP_SCHEMA_VERSION = 2`)
  - `src/utils/metconProfiles.ts`
  - `src/utils/metconValidation.ts`
  - `src/data/defaultVariants.ts` e `catalogFingerprint`
  - WOD benchmark / predefiniti
  - `src/context/WorkoutContext.tsx` e tutti i file UI (es. `MetconGeneratorModal.tsx`, `MetconSection.tsx`)
  - Pareto 5D, budget globale `64`, limite `2400` tuple, `G-10`, `E1-SF`, `MCP-R4C`

---

## 3. Dettaglio delle modifiche e razionale

### 3.1 `src/utils/metconDurationPolicy.ts`
1. `resolveInitialMaxMetconDurationSec()` (riga `231`): restituisce `resolveInitialMaxMetconDurationMin() * 60` (`2100`), mantenendo `METCON_INITIAL_MAX_DURATION_MIN = 35` come unica fonte di verità.
2. `MetconDurationCeilingField` / `MetconDurationCeilingRejectionCode` (righe `235–247`): codici di rifiuto distinti per campo semantico:
   - `durationMin` / `desiredDurationSec` → `'duration_exceeds_policy_max'`
   - `timeCapSec` → `'time_cap_exceeds_policy_max'`
   - `prescribedDurationSec` → `'prescribed_duration_exceeds_policy_max'`
   - `deterministicKnownDurationSec` → `'known_duration_exceeds_policy_max'`
   - valori non finiti / `<= 0` → `'invalid_duration_value'`
3. `validateDurationMinutesAgainstPolicy()` (riga `324`) e `validateDurationSecondsAgainstPolicy()` (riga `370`): controlli puri senza clamp silenzioso, con messaggi espliciti che chiariscono il perimetro (solo blocco METCON, esclusi warm-up, cool-down e accessori).
4. `evaluateIntervalDurationAgainstPolicy()` (riga `418`):
   - controlla `desiredDurationSec` (se presente) e `timeCapSec` (se presente e non `null`) contro `maxDurationSec`;
   - restituisce sempre `runtimeTimeCapEnforced: false` (`B-1`);
   - per `durationEvaluability === 'evaluable'`, richiede `prescribedDurationSec` finito, `> 0` e `<= maxDurationSec`;
   - per `durationEvaluability !== 'evaluable'` (`'partially_evaluable'` | `'not_evaluable'`), **rifiuta** qualsiasi `prescribedDurationSec !== null` (`code: 'invalid_duration_value'`) impedendo la promozione impropria da `timeCapSec` o da `0`, e rifiuta `deterministicKnownDurationSec > maxDurationSec` (`code: 'known_duration_exceeds_policy_max'`).
5. `validateRequestedDurationMin()` e `parseCustomDurationMinutesInput()` sono rimasti intenzionalmente invariati perché i test unitari preesistenti R5.1 e MCP-1 (`src/tests/metconDurationPolicy.test.ts:435–442`) verificano esplicitamente che `validateRequestedDurationMin` accetti `45` e `90` senza introdurre nuovi massimi.

### 3.2 `src/utils/metconGenerator.ts`
1. **Ingresso generale (`generateRandomMetcon`, righe `3979–3989`):** sostituito `validateRequestedDurationMin(options.durationMin)` con `validateDurationMinutesAgainstPolicy(options.durationMin)`. Qualsiasi richiesta `> 35 min` o non valida restituisce `status: 'invalid_options'` prima della costruzione del pool/spazio, senza clamp.
2. **Opzioni `INTERVAL` (`buildEffectiveIntervalOptions`, righe `2926–2956`):**
   - `base.desiredDurationSec` validato con `validateDurationSecondsAgainstPolicy(..., 'desiredDurationSec')`;
   - `base.timeCapSec` (opzionale per `B-1`) validato se presente con `validateDurationSecondsAgainstPolicy(..., 'timeCapSec')`;
   - `options.durationMin * 60` validato con `validateDurationSecondsAgainstPolicy(..., 'desiredDurationSec')`, preservando il controllo di conflitto esplicito con `base.desiredDurationSec`.
3. **Post-composizione `INTERVAL` (`tryExecuteSingleIntervalPipelineSpec`, righe `3355–3411`, `3580–3600`):**
   - subito dopo `composeIntervalSequence()` positivo, invoca `evaluateIntervalDurationAgainstPolicy(...)`;
   - in caso di esito negativo incrementa `durationPolicyFailureCount` e conserva `lastDurationPolicyFailure`;
   - in aggregazione fallimenti, se `!budgetHit && durationPolicyFailureCount > 0 && composerFailureCount + durationPolicyFailureCount === validationWindow.length`, restituisce `failureKind: 'invalid_options'` con l'errore esplicito della policy (evitando la classificazione errata come `insufficient_candidates` o `budgetHit`; `runControlledFallbackForInterval` non attiva riduzione di cardinalità L1 su `'invalid_options'`).
4. **Invarianti non toccate:** `isPersistableToRoutine` (rimandato a `MCP-3-C`), `buildIntervalTitleAndInstructions` (descrive solo `time cap esplicito: Xs`, nessuna falsa garanzia di arresto automatico live), `buildInvalidOptionsResult` e sentinella legacy di errore.

---

## 4. Comportamento prima / dopo

| Scenario | Prima di MCP-3-A | Dopo MCP-3-A |
|---|---|---|
| `durationMin > 35` su `amrap` / `for_time` / `emom` / `random` | Accettato da `validateRequestedDurationMin` (nessun ceiling attivo) | Rifiutato esplicitamente con `status: 'invalid_options'`, messaggio su limite `35 minuti (2100s)`, nessun clamp |
| `durationMin = 35` / `< 35` | Accettato | Accettato senza imporre 35 come obiettivo (pool random baseline `[9..15]` invariato) |
| `intervalOptions.desiredDurationSec > 2100` | Nessun rifiuto uniforme a monte nella policy centrale | Rifiutato a monte con `invalid_options`, `durationMin: null`, `timeCapSec: null`, errore su `2100s` |
| `intervalOptions.timeCapSec > 2100` | Nessun ceiling 2100s centralizzato | Rifiutato a monte con codice `time_cap_exceeds_policy_max` e `invalid_options`; se omesso resta opzionale (`B-1`) |
| `INTERVAL` deterministico con `prescribedDurationSec > 2100` | Non respinto dalla policy temporale centrale | Respinto post-composizione con `prescribed_duration_exceeds_policy_max` e `failureKind: 'invalid_options'` |
| `INTERVAL` non deterministico con `deterministicKnownDurationSec > 2100` | Non respinto dalla policy temporale centrale | Respinto post-composizione con `known_duration_exceeds_policy_max` e `failureKind: 'invalid_options'` |
| `INTERVAL` non deterministico con `prescribedDurationSec !== null` | Nessuna guardia centralizzata dedicata | Respinto da `evaluateIntervalDurationAgainstPolicy` (`invalid_duration_value`) |
| `INTERVAL` non deterministico con/senza `timeCapSec <= 2100` | Accettato | Accettato con `durationMin: null`, `prescribedDurationSec: null`, `runtimeTimeCapEnforced: false`, nessuna falsa promessa live |

---

## 5. Matrice dei quattro formati

| Formato | Campo ingresso verificato | Comportamento `<= 35' (2100s)` | Comportamento `> 35' (2100s)` | Nota semantica |
|---|---|---|---|---|
| `amrap` | `durationMin` | `complete`, `durationMin` esatto, `timeCapSec = durationMin * 60` | `invalid_options`, nessun clamp | Durata prescritta = cap del blocco |
| `for_time` | `durationMin` | `complete`, `durationMin` esatto, `timeCapSec = durationMin * 60`, compatibilità `toMetconConfig` preservata (`durationSec = timeCapSec`) | `invalid_options`, nessun clamp | Cap del blocco; durata effettiva resta misurata separatamente in esecuzione |
| `emom` | `durationMin` | `complete` se fattibile con `emomMode`/`emomIntervalSec` (verificato `35 min`, `5` funzionali, `alternating_station`, `60s`) | `invalid_options`, nessun clamp | Ceiling 35'; nessun warning EMOM 6 movimenti aggiunto (differito a `MCP-3-D`) |
| `interval` | `durationMin`, `intervalOptions.desiredDurationSec`, `intervalOptions.timeCapSec` (opz.), `prescribedDurationSec`, `deterministicKnownDurationSec` | Deterministico: `durationMin = prescribedDurationSec / 60`; non deterministico: `durationMin: null`, `prescribedDurationSec: null`, `timeCapSec` opzionale `<= 2100s` | `invalid_options` con codice distinto per campo violato; `durationMin: null`, `timeCapSec: null` | `runtimeTimeCapEnforced: false` sempre esplicito (`B-1`) |

---

## 6. Distinzione rigorosa delle grandezze temporali

La policy e i contratti mantengono rigorosamente separati:
- **Durata richiesta:** `options.durationMin` / `intervalOptions.desiredDurationSec` (input utente/chiamante, mai promossa a durata effettiva).
- **Durata prescritta:** `intervalDurationSummary.prescribedDurationSec` (presente solo quando `durationEvaluability === 'evaluable'`; rigorosamente `null` negli `INTERVAL` non deterministici).
- **Quota deterministica nota:** `intervalDurationSummary.deterministicKnownDurationSec` (parte temporizzata nota di un `INTERVAL` parzialmente valutabile; mai promossa a durata totale).
- **Durata stimata:** non promossa a durata prescritta o effettiva.
- **Time cap:** `timeCapSec` (opzionale su `INTERVAL` per `B-1`; mai promosso a `prescribedDurationSec`).
- **Durata effettiva:** rilevata solo a runtime a fine esecuzione (`elapsedTimeSec` / session log); non influenzata da questa policy e mai applicata retroattivamente allo storico.

---

## 7. Gestione di `B-1` (enforcement live `timeCapSec`)

Come verificato in `MCP-3-DA-R1`:
- L'esecuzione live degli `INTERVAL` non applica automaticamente `timeCapSec` (`WorkoutContext`, `intervalEngine`, `MetconSection`, `calorieCalculator`).
- In `MCP-3-A`:
  - `timeCapSec` resta **strettamente opzionale** su `INTERVAL`.
  - Se fornito esplicitamente, `timeCapSec` deve soddisfare `0 < timeCapSec <= 2100`.
  - `evaluateIntervalDurationAgainstPolicy()` espone esplicitamente `runtimeTimeCapEnforced: false` in tutti i rami di ritorno.
  - Le istruzioni generate da `buildIntervalTitleAndInstructions()` riportano esclusivamente `time cap esplicito: Xs`, senza espressioni che garantiscano interruzione automatica live (verificato da test).

---

## 8. Verifiche eseguite e risultati

| Comando | Exit code | Esito e dettagli |
|---|---|---|
| `npx tsc --noEmit` | `0` | Nessun errore TypeScript (0 output). |
| `npx vitest run src/tests/metconDurationPolicy.test.ts` | `0` | `1 passed (1)` file, `23 passed (23)` test, durata `4.19s`. |
| `npx vitest run` | `0` | `86 passed (86)` file, `1322 passed (1322)` test, durata `302.97s` (output parzialmente troncato nella parte centrale dal buffer terminale; riepilogo finale completo verificato). |
| `npm run build` | `0` | `vite v8.3.6`, `1952` moduli trasformati, build in `2.12s`, `PWA v2.0.0` `generateSW`, `precache 20 entries (3106.61 KiB)`, generati `dist/sw.js` e `dist/workbox-afac4cd2.js`. |

### Warning osservati (preesistenti, fuori scope `MCP-3-A`)
1. Vite native config warning su `__dirname` in `vite.config.ts:89:27` (suggerisce `import.meta.dirname`).
2. Vite reporter warning: chunk `dist/assets/index-DMQTusEC.js` (`2,607.45 kB`, gzip `632.48 kB`) superiore a `500 kB`.

### Limitazioni esplicite dell'ambiente
- **`NO_GIT`:** directory `.git` non presente in `/app/applet` (verificato con `ls -la .`: presente solo `.gitignore`). Impossibile eseguire o dichiarare `git diff`.
- **`NO_ESLINT_CONFIG`:** nessun file di configurazione ESLint nel repository; lo script `npm run lint` in `package.json:11` esegue `"tsc --noEmit"` e **non** un linter ESLint reale.
- Nessuna verifica manuale su browser reale o installazione PWA su dispositivo fisico eseguita in questa fase.

### Errori incontrati e risolti durante lo sviluppo (solo nel nuovo test)
- In `src/tests/metconDurationPolicy.test.ts` (nuova suite `6.`), una prima stesura usava un campo inesistente `stationMode` (corretto in `prescriptionUnitMode`) e un literal errato `restMode: 'after_full_sequence'` (corretto in `restMode: 'after_sequence'`). Nessun errore di compilazione o runtime si è verificato in `src/utils/metconDurationPolicy.ts` o `src/utils/metconGenerator.ts`.

---

## 9. Regressioni verificate e invarianti preservate

- Suite completa di **86 file / 1322 test** superata al 100%, incluse:
  - compatibilità `validateRequestedDurationMin` e pool random `[9..15]` (R5.1 e MCP-1);
  - generazione multi-movimento (`src/tests/metconGeneratorMultiMovement.test.ts`, 24 test);
  - persistenza e round-trip Backup V2 (`src/tests/metconIntervalPersistence.test.ts`, 12 test);
  - integrazione UI (`metconUiIntegrationM42`, `metconFeedbackUi`, `metconExecutedContextUi`, `metconEmomChelseaR2`, `metconCompletionR31`);
  - compatibilità legacy `for_time` verso `MetconConfig` (`toMetconConfig`), determinismo su stesso seed (accettazione e rifiuto) e `maxValidationAttempts === 64`.
- Nessuna modifica a `METCON_GENERATOR_RULES_VERSION` (`2.3.0`), `catalogFingerprint`, `BACKUP_SCHEMA_VERSION` (`2`), `Pareto 5D`, budget `64` o limite `2400` tuple.

---

## 10. Questioni aperte e fasi successive (non avviate)

Rimangono apertamente differite fuori dal perimetro `MCP-3-A`:
- **`B-1`:** enforcement live di `timeCapSec` su `INTERVAL` (`intervalEngine`, `WorkoutContext`, `MetconSection`, `calorieCalculator`).
- **`MCP-3-B`:** da autorizzare esplicitamente dopo revisione indipendente di `MCP-3-A` (non avviata).
- **`MCP-3-C`:** allineamento `isPersistableToRoutine` vs `toMetconConfig()` e contratti di persistenza (`isActivatableLive` / `D3-5`).
- **`MCP-3-D`:** eventuale warning UX su EMOM a 6 movimenti / affinamento UI.
- **`MCP-4`:** regole di progressione storica `D3`.
- **Altre questioni note:** `E1-SF`, `MCP-R4C / OQ-7`, `G-10`, `WorkoutContext.tsx:1908,2229–2231`, eventuale evoluzione Backup V3 per `for_time`.

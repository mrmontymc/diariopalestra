# M.4.3.4-R5.2.2-A — Format Contracts & Profile Coherence (Implementation Report)

**Fase:** `M.4.3.4-R5.2.2-A`  
**Modalità:** `ACT — CONTROLLED IMPLEMENTATION`  
**Workspace:** `/app/applet`  
**Progetto:** IronTrack / `diariopalestra`  
**Documento di riferimento:** `docs/audit/R5-2-2-integration-preimplementation-analysis.md`  
**Verdetto finale:** **`R5.2.2-A COMPLETED — ACCEPTED`**

---

## 1. Baseline e stato Git

| Voce | Valore verificato |
|---|---|
| Repository Git | **`NO_GIT`** (`.git` assente nel workspace; nessun diff Git ispezionabile e nessuna operazione Git di scrittura eseguita) |
| Configurazione ESLint | **`NO_ESLINT_CONFIG`** (verifica statica ESLint non disponibile in questo workspace; non dichiarata superata) |
| Baseline precedente | `R5.2.1` (`1188/1188` test superati secondo i report precedenti di sessione) |
| Suite test post `R5.2.2-A` | **`83/83` file, `1190/1190` test superati** (`+2` nuovi test mirati) |
| Decisioni vincolanti preservate | **D1-A**, **D2** (rinviata a C/E), **D3** (rinviata a B/C/D), **D4** (rinviata a C), **D5**, **D6** |
| Sottofasi successive | `R5.2.2-B..F` e `R5.3` **non iniziate** |

---

## 2. File modificati

### 2.1 File di produzione modificati (4 file)

1. `src/types/metconEngine.ts`
2. `src/utils/metconProfiles.ts`
3. `src/utils/metconTiming.ts`
4. `src/utils/metconUiOptions.ts` *(dipendenza TypeScript strettamente indispensabile — vedi nota esplicita Sezione 12)*

### 2.2 File di test modificati (2 file)

1. `src/tests/metconProfiles.test.ts`
2. `src/tests/metconDomainContracts.test.ts`

### 2.3 File creati (1 file di report)

1. `docs/audit/R5-2-2-A-format-contracts-implementation-report.md`

### 2.4 File eliminati

Nessuno.

---

## 3. Motivazione architetturale di ogni modifica

| File | Motivazione |
|---|---|
| `src/types/metconEngine.ts` | Consentire la rappresentazione tipizzata di `'interval'` come formato **richiesto esplicitamente** (`preferredFormat`) e come formato **selezionato** nel report di coerenza profilo (`selectedFormat`), mantenendo intatti `LegacyMetconProtocolType`, `MetconEngineFormat` e `MetconEngineSupportedProfileFormat`. |
| `src/utils/metconProfiles.ts` | Aggiornare `normalizeMetconGenerationRequest()` affinché accetti `'interval'` esplicito tramite un set dedicato `VALID_REQUEST_FORMAT_SET`, lasciando `VALID_FORMAT_SET` e tutti i `preferredFormats` dei 5 profili di condizionamento strettamente legacy (nessuna auto-selezione). |
| `src/utils/metconTiming.ts` | Classificare `'interval'` nella famiglia `'structured_interval'`, fornire una valutazione neutra e non speculativa in `evaluateWorkRestCharacterFormatCoherence()` (allineata a `DD-R5.2-07`, senza inventare rapporti W:R o recuperi) e aggiornare in modo type-safe `evaluateProtocolProfileCoherence()` senza cast né `any`. |
| `src/utils/metconUiOptions.ts` | Adeguamento contrattuale minimo richiesto dal compilatore TypeScript dopo l'allargamento di `MetconProtocolProfileCoherenceReport.selectedFormat` a `MetconProtocolType`. Nessun componente React modificato, nessuna variazione UI/UX e nessuna modifica al comportamento runtime dei formati legacy. |
| `src/tests/metconProfiles.test.ts` | Verificare in modo diretto che `'interval'` esplicito sia accettato senza `invalid_format`, che i 6 formati legacy, `undefined -> null` e `'random'` siano invariati, e che nessuno dei 5 profili includa `'interval'` in `preferredFormats`. |
| `src/tests/metconDomainContracts.test.ts` | Verificare la separazione tra `METCON_FORMAT_TYPES` (legacy) e `'interval'`, la classificazione in `getMetconProtocolFamily`, la valutazione neutra di `evaluateProtocolProfileCoherence` per `'interval'` su `'aerobic_endurance'` e `'power_sprint'`, il mapping in `mapProtocolCoherenceToUi` e l'invarianza dei risultati legacy (`amrap`, `for_time`). |

---

## 4. Contratti prima / dopo

| Contratto / Simbolo | File:riga | Prima | Dopo |
|---|---|---|---|
| `MetconEngineFormat` | `src/types/metconEngine.ts:52` | `LegacyMetconProtocolType` | **Invariato** (`LegacyMetconProtocolType`) |
| `MetconEngineSupportedProfileFormat` | `src/types/metconEngine.ts:54–59` | `'amrap' \| 'for_time' \| 'emom' \| 'rounds_cap' \| 'tabata'` | **Invariato** |
| `MetconGenerationRequest.preferredFormat` | `src/types/metconEngine.ts:209` | `MetconEngineFormat \| 'random'` (legacy) | `MetconProtocolType \| 'random'` |
| `NormalizedMetconGenerationRequest.preferredFormat` | `src/types/metconEngine.ts:234` | `MetconEngineFormat \| 'random' \| null` (legacy) | `MetconProtocolType \| 'random' \| null` |
| `MetconProtocolProfileCoherenceReport.selectedFormat` | `src/types/metconEngine.ts:662` | `MetconEngineFormat` (legacy) | `MetconProtocolType` |
| `VALID_FORMAT_SET` | `src/utils/metconProfiles.ts:142` | `new Set<string>(METCON_FORMAT_TYPES)` | **Invariato** |
| `VALID_REQUEST_FORMAT_SET` | `src/utils/metconProfiles.ts:143–146` | Non presente | `new Set<string>([...METCON_FORMAT_TYPES, 'interval'])` |
| `normalizeMetconGenerationRequest()` | `src/utils/metconProfiles.ts:538–555` | Accettava `'random'` e `VALID_FORMAT_SET` | Accetta `'random'`, `VALID_FORMAT_SET` e `VALID_REQUEST_FORMAT_SET` (incluso `'interval'`) con tipo `MetconProtocolType \| 'random' \| null` |
| `getMetconProtocolFamily(format)` | `src/utils/metconTiming.ts:1182–1188` | Parametro legacy | Parametro `MetconProtocolType`; ritorna `'structured_interval'` per `'emom' \| 'tabata' \| 'interval'`, altrimenti `'continuous'` |
| `evaluateWorkRestCharacterFormatCoherence()` | `src/utils/metconTiming.ts:1190–1306` | `format: 'amrap' \| 'for_time' \| 'emom'` | `format: 'amrap' \| 'for_time' \| 'emom' \| 'interval'`; per `'interval'` ritorna `{ compatibility: 'partial_approximation', satisfiesWorkRestCharacter: false, engineCapabilityLimit: null, explanation: ... }` |
| `evaluateProtocolProfileCoherence()` | `src/utils/metconTiming.ts:1308–1369` | `format: 'amrap' \| 'for_time' \| 'emom'` | `format: 'amrap' \| 'for_time' \| 'emom' \| 'interval'`; `isPreferredSupportedFormat = format !== 'interval' && profile.preferredFormats.includes(format)` |
| `MetconUiProtocolCoherence.selectedFormat` | `src/utils/metconUiOptions.ts:90` | Tipo legacy | `MetconProtocolType` |
| `METCON_FORMAT_HUMAN_LABELS` | `src/utils/metconUiOptions.ts:226–234` | 6 chiavi legacy | `Record<MetconProtocolType, string>` con aggiunta `interval: 'Intervalli'` |
| `formatMetconFormatLabel(format)` | `src/utils/metconUiOptions.ts:316–318` | Parametro legacy | `format: MetconProtocolType` |
| `mapEngineCapabilityLimit(..., selectedFormat)` | `src/utils/metconUiOptions.ts:404–408` | Parametro legacy | `selectedFormat: MetconProtocolType` |

---

## 5. Verifica di `LegacyMetconProtocolType` e `MetconProtocolType`

- `src/types/workout.ts` **non è stato modificato**.
- `LegacyMetconProtocolType` resta invariato e distinto da `MetconProtocolType`.
- `MetconEngineFormat` (`src/types/metconEngine.ts:52`) rimane alias di `LegacyMetconProtocolType`.
- `MetconEngineSupportedProfileFormat` (`src/types/metconEngine.ts:54–59`) rimane ristretto ai 5 formati legacy supportati dai profili.
- `METCON_FORMAT_TYPES` (verificato dal test in `src/tests/metconDomainContracts.test.ts:1002`) **non contiene `'interval'`**.
- `VALID_FORMAT_SET` (`src/utils/metconProfiles.ts:142`) resta derivato esclusivamente da `METCON_FORMAT_TYPES`.

---

## 6. Verifica di `preferredFormat: 'interval'`

- La richiesta esplicita `{ mode: 'standalone', profileId: 'aerobic_endurance', preferredFormat: 'interval' }` viene normalizzata con `ok: true`, `preferredFormat: 'interval'`, `profileId: 'aerobic_endurance'` e senza diagnostica `invalid_format`.
- Tutti i 6 formati legacy (`'amrap'`, `'for_time'`, `'emom'`, `'rounds_cap'`, `'tabata'`, `'free'`) restano accettati senza modifiche semantiche.
- `preferredFormat: undefined` continua a normalizzarsi a `null`.
- `preferredFormat: 'random'` continua a normalizzarsi a `'random'`.
- `R5.2.2-A` non abilita la generazione end-to-end di `'interval'` nella pipeline (rinviata a `R5.2.2-B..E`).

---

## 7. Verifica dell'assenza di auto-selezione INTERVAL

Controllo verificato sui 5 profili in `CONDITIONING_PROFILE_REGISTRY` (`src/utils/metconProfiles.ts:148–283`) e confermato dal test automatico (`src/tests/metconProfiles.test.ts:383–387`):

| Profilo | `preferredFormats` | Contiene `'interval'`? |
|---|---|---|
| `aerobic_endurance` | `['amrap', 'emom', 'rounds_cap']` | No |
| `metabolic_threshold` | `['for_time', 'amrap', 'rounds_cap', 'emom']` | No |
| `strength_endurance` | `['emom', 'rounds_cap', 'for_time', 'amrap']` | No |
| `power_sprint` | `['tabata', 'emom', 'for_time']` | No |
| `low_impact_aerobic` | `['emom', 'amrap', 'rounds_cap']` | No |

Inoltre:
- `metconGenerator.ts` non è stato modificato: l'auto-selezione del formato (`'random'` / omesso / ordine candidati) resta invariata.
- `isPreferredSupportedFormat` restituisce `false` per `'interval'` in modo esplicito e type-safe (`src/utils/metconTiming.ts:1319–1320`).

---

## 8. Verifica di coerenza profilo

Per `format === 'interval'`:
- `selectedFormat`: `'interval'`.
- `protocolFamily`: `'structured_interval'` (`getMetconProtocolFamily('interval')`).
- `compatibility`: `'partial_approximation'`.
- `satisfiesWorkRestCharacter`: `false`.
- `isPreferredSupportedFormat`: `false`.
- `engineCapabilityLimit`: `null`.
- `rationale`: include la spiegazione neutra secondo cui il solo tipo `'interval'` senza sequenza concreta e regole W:R approvate non certifica la coerenza rispetto al `workRestCharacter`, più la riga `Formato selezionato (interval) fuori dai formati preferiti del profilo "<profileId>".`.
- Nessun rapporto lavoro/recupero, soglia o durata fisiologica è stato inventato (allineamento con `DD-R5.2-07`).
- Mapping UI tramite `mapProtocolCoherenceToUi()` verificato con `selectedFormat: 'interval'`, `selectedFormatLabel: 'Intervalli'` e `protocolFamily: 'structured_interval'`.
- Comportamento legacy verificato invariato:
  - `aerobic_endurance` + `amrap` → `aligned`, `satisfiesWorkRestCharacter: true`, `isPreferredSupportedFormat: true`;
  - `power_sprint` + `for_time` → `incompatible`, `satisfiesWorkRestCharacter: false`.

---

## 9. Test aggiunti o aggiornati

1. **`src/tests/metconProfiles.test.ts`** (`:335–388`)  
   `R5.2.2-A: accetta preferredFormat="interval" esplicito senza alterare formati legacy, undefined, random o auto-selezione profili`
   - Verifica normalizzazione di `'interval'` esplicito senza `invalid_format`.
   - Verifica i 6 formati legacy (`amrap`, `for_time`, `emom`, `rounds_cap`, `tabata`, `free`).
   - Verifica `undefined -> null` e `'random' -> 'random'`.
   - Verifica che nessuno dei profili restituiti da `listConditioningProfiles()` contenga `'interval'` in `preferredFormats`.

2. **`src/tests/metconDomainContracts.test.ts`** (`:1001–1057`)  
   `R5.2.2-A: mantiene separati i formati legacy da INTERVAL e supporta la coerenza profilo esplicita per interval`
   - Verifica che `METCON_FORMAT_TYPES` escluda `'interval'`.
   - Verifica `getMetconProtocolFamily` per `'interval'`, `'emom'`, `'tabata'`, `'amrap'`, `'for_time'`.
   - Verifica `evaluateProtocolProfileCoherence` con `'interval'` su `'aerobic_endurance'` e `'power_sprint'`.
   - Verifica `mapProtocolCoherenceToUi` sul report `'interval'`.
   - Verifica non-regressione su `'aerobic_endurance' + 'amrap'` e `'power_sprint' + 'for_time'`.

Nessun test esistente è stato modificato o indebolito per mascherare regressioni.

---

## 10. Risultati dei quality gate

Tutti i comandi di verifica sotto riportati sono stati eseguiti dopo le modifiche finali di `R5.2.2-A`.

| Controllo | Comando | Exit code | Risultato |
|---|---|---|---|
| TypeScript | `npx tsc --noEmit` | **`0`** | Nessun errore di tipo (`TSC_EXIT=0`) |
| ESLint | — | N/D | **`NO_ESLINT_CONFIG`** (non eseguito, non dichiarato superato) |
| Test mirati | `npx vitest run src/tests/metconProfiles.test.ts src/tests/metconDomainContracts.test.ts src/tests/metconProtocolTimingP0.test.ts src/tests/metconUiDiagnosticsMapper.test.ts src/tests/metconConstraintBuilder.test.ts` | **`0`** | **`5 passed (5)` file, `83 passed (83)` test**, durata **`8.78s`** (`metconUiDiagnosticsMapper`: 25, `metconProtocolTimingP0`: 15, `metconDomainContracts`: 17, `metconConstraintBuilder`: 11, `metconProfiles`: 15) |
| Suite completa | `npx vitest run` | **`0`** | **`83 passed (83)` file, `1190 passed (1190)` test**, durata **`277.67s`** (`+2` rispetto alla baseline `R5.2.1` di `1188`) |
| Build di produzione + PWA | `npm run build` (`vite build`) | **`0`** | `vite v8.3.6`, **`1951 modules transformed`**, durata **`2.68s`**, **`PWA v2.0.0`**, `mode: generateSW`, **`precache 20 entries (3017.44 KiB)`**, generati `dist/sw.js` e `dist/workbox-afac4cd2.js` |

**Warning non bloccanti rilevati in build:**
- Warning Vite su `__dirname` (`vite.config.ts:89:27`) legato al deprecamento del loader nativo.
- Warning bundle size > 500 kB (`dist/assets/index-DakBL-hc.js`: 2,516.15 kB | gzip: 611.52 kB).

**Verifiche non eseguite / limitazioni:**
- Nessuna verifica manuale su browser né verifica di installazione PWA su dispositivo.
- Nessun controllo `git diff` / `git status` per assenza di `.git` (`NO_GIT`).
- Nessun lint ESLint per assenza di configurazione (`NO_ESLINT_CONFIG`).

---

## 11. Verifica esplicita delle invarianti

| Area | Invariante | Stato |
|---|---|---|
| Retrocompatibilità | `LegacyMetconProtocolType`, `MetconEngineFormat`, `MetconEngineSupportedProfileFormat`, `METCON_FORMAT_TYPES` e `VALID_FORMAT_SET` invariati | **PRESERVATA** |
| Catalogo e snapshot | `defaultVariants.ts`, `metconSemanticSnapshot.ts`, `VALID_ALLOWED_FORMATS`, snapshot S1-R, `formulaVersion: 1`, `catalogFingerprint` non modificati | **PRESERVATA** |
| Auto-selezione | Nessun profilo include `'interval'`; nessun percorso automatico seleziona `'interval'` | **PRESERVATA** |
| Runtime e generatore | `metconGenerator.ts`, `metconSpaceGenerator.ts`, `metconCompositionSelector.ts`, `metconValidation.ts`, `intervalEngine.ts` non modificati | **PRESERVATA** |
| Composer e scoring | `metconIntervalComposer.ts` e `metconCompositionScorer.ts` non modificati; zero rapporti W:R o coefficienti fisiologici inventati | **PRESERVATA** |
| Persistenza e backup | `backupService.ts`, `BACKUP_SCHEMA_VERSION = 2` e `src/types/workout.ts` non modificati | **PRESERVATA** |
| UI / React | Nessun componente in `src/components/*` modificato | **PRESERVATA** |
| `durationSec` (B3) | Nessuna modifica ai contratti o alla logica di `durationSec` | **PRESERVATA** |

---

## 12. Deviazioni e limitazioni

1. **Dipendenza TypeScript aggiuntiva — `src/utils/metconUiOptions.ts`:** non inclusa nell'elenco iniziale dei 3 file di produzione, ma resa strettamente indispensabile dall'allargamento di `MetconProtocolProfileCoherenceReport.selectedFormat` a `MetconProtocolType` (in quanto consumatore tipizzato diretto). Sono stati effettuati esclusivamente aggiornamenti di firma/etichetta contrattuale (`MetconUiProtocolCoherence.selectedFormat`, `METCON_FORMAT_HUMAN_LABELS` con `interval: 'Intervalli'`, `formatMetconFormatLabel`, `mapEngineCapabilityLimit`), senza toccare componenti React né modificare il comportamento runtime legacy. Per questo motivo la modifica rientra nel perimetro contrattuale minimo indispensabile e non pregiudica l'accettazione della sottofase.
2. **Condizione lieve e innocua in `src/utils/metconProfiles.ts:543–544`:** il controllo `!VALID_FORMAT_SET.has(req.preferredFormat) && !VALID_REQUEST_FORMAT_SET.has(req.preferredFormat)` è ridondante perché `VALID_REQUEST_FORMAT_SET` è un sovrainsieme di `VALID_FORMAT_SET`. Non introduce alcun difetto funzionale né regressione; lasciata invariata per non riaprire inutilmente il diff verificato.
3. **Ambiente:** `NO_GIT` e `NO_ESLINT_CONFIG`; warning build non bloccanti su `__dirname` e chunk size.
4. **Verifica runtime/UI:** non eseguita manualmente su browser in questa fase puramente contrattuale.

---

## 13. Attività rinviate alle sottofasi successive

Conformemente alla roadmap approvata (**D6 — una sola sottofase per prompt ACT**), restano espressamente escluse da `R5.2.2-A`:

- **`R5.2.2-B`:** aggiornamenti hard filter, adapter e supporto controllato mono-cardio (**D3**) per `'interval'`.
- **`R5.2.2-C`:** validazione strutturale/temporale, cache key, budget di ricerca `64`, cardio a qualsiasi indice (**D4**) e definizione unione discriminata **D2** (`LegacyGeneratedMetcon | IntervalGeneratedMetcon`).
- **`R5.2.2-D`:** integrazione effettiva della pipeline di generazione per richieste `'interval'` esplicite.
- **`R5.2.2-E`:** adapter di output e guardie runtime dell'unione discriminata **D2**.
- **`R5.2.2-F`:** audit finale integrato di `R5.2.2`.
- **`R5.3`:** eventuale auto-selezione di `'interval'` e integrazione completa UI/UX.

---

## Verdetto finale

**`R5.2.2-A COMPLETED — ACCEPTED`**

- Tutti i contratti di formato e di coerenza profilo richiesti per `R5.2.2-A` sono stati implementati e verificati.
- `npx tsc --noEmit` → exit `0`; test mirati → `5/5` file, `83/83` test (`8.78s`); suite completa → `83/83` file, `1190/1190` test (`277.67s`); `npm run build` → exit `0` con generazione PWA.
- Nessuna invariante di dominio, catalogo, snapshot, persistenza o UI è stata violata.
- L'unica estensione strettamente contrattuale rispetto alla lista iniziale riguarda `src/utils/metconUiOptions.ts`, resa necessaria dalla tipizzazione TypeScript del report di coerenza profilo.

---

**STOP FINALE** — Fase `M.4.3.4-R5.2.2-A` conclusa. In attesa della revisione e approvazione esplicita dell'utente prima di avviare `R5.2.2-B`.

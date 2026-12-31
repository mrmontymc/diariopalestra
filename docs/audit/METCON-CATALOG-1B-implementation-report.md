# METCON-CATALOG-1B — Controlled Implementation Report
## INTERVAL Eligibility & Snapshot Compatibility

**Data:** 31 dicembre 2026  
**Fase:** `METCON-CATALOG-1B`  
**Modalità:** CONTROLLED IMPLEMENTATION — STRICT SCOPE  
**Esito:** ACCEPTED — TUTTI I QUALITY GATE SUPERATI  
**Stato baseline:**
- `METCON_GENERATOR_RULES_VERSION = '2.3.0'`
- Snapshot S1-R: `formulaVersion = 1`
- Backup schema: `BACKUP_SCHEMA_VERSION = 2`
- Catalogo totale: 101 varianti
- Varianti ammesse a INTERVAL (`full_gym`, advanced): 46 (39 funzionali + 7 cardio)

---

## 1. Obiettivo ed esito complessivo

L'obiettivo della fase `METCON-CATALOG-1B` era implementare le decisioni architetturali approvate in seguito all'audit `METCON-CATALOG-1B`, sbloccando l'ammissibilità al protocollo `interval` esclusivamente per le 6 varianti analizzate e approvate (Gruppo A), mantenendo rigorosamente escluse le 8 varianti non approvate (Gruppo B), preservando il fail-closed assoluto sulle 16 varianti conditional e sulle 3 varianti con lateralità ambigua, implementando la Strategia S-A per la compatibilità retroattiva degli snapshot semantici S1-R, allineando il Context Bridge ed estendendo i quality gate senza alcun bump non necessario dello schema di backup.

Tutti gli obiettivi sono stati conseguiti con successo, con zero regressioni, tipizzazione TypeScript superata e suite di test completa al 100% di successo (1.465 test superati su 1.465).

---

## 2. File modificati con motivazione analitica

### File di produzione (8 file)

1. `src/types/workout.ts`
   - **Modifica:** introdotto il tipo `export type MetconCatalogAllowedFormat = MetconProtocolType;` che include `'interval'` nel dominio dei formati ammessi dal catalogo; aggiornato `MetconExerciseMetadata.allowedFormats?: MetconCatalogAllowedFormat[];`.
   - **Motivazione:** separare esplicitamente il dominio dei formati del catalogo (`allowedFormats?: MetconCatalogAllowedFormat[]`) dal dominio dei formati registrati negli snapshot semantici S1-R (`ResolvedMetconMovementSemanticSnapshot.allowedFormats?: LegacyMetconProtocolType[]`), preservando `formulaVersion: 1` senza rompere la validazione retrocompatibile.

2. `src/utils/metconCatalog.ts`
   - **Modifica:** introdotto `METCON_CATALOG_FORMAT_TYPES` e il set `VALID_METCON_CATALOG_FORMAT_SET`, mantenendo invariati `METCON_FORMAT_TYPES` e `VALID_METCON_FORMAT_SET` (strettamente 6 formati legacy: `amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `free`). Aggiornato `validateMetconExerciseMetadata` per validare `allowedFormats` contro `VALID_METCON_CATALOG_FORMAT_SET`. Aggiornato `isVariantMetconAutoEligible` rimuovendo il divieto hardcoded `options.format !== 'interval'` e delegando a `allowedFormats.includes(options.format)`.
   - **Motivazione:** consentire al catalogo di riconoscere e validare `'interval'` tra i formati espliciti senza alterare i tipi legacy del motore.

3. `src/utils/metconHardFilter.ts`
   - **Modifica:** importato `MetconCatalogAllowedFormat` e `VALID_METCON_CATALOG_FORMAT_SET`; aggiornati i tipi in `MetconHardPolicyCandidateInput` e `evaluateMetadataAgainstHardPolicy` (`overrideAllowedFormats`); aggiornato il parsing dei vincoli `kind === 'allowed_format'` in `resolveHardFilterPolicyFromConstraints` contro `VALID_METCON_CATALOG_FORMAT_SET`; rimosso in `evaluateMetadataAgainstHardPolicy` il blocco aprioristico `policy.format === 'interval' ||`, mantenendo il controllo `!effectiveAllowedFormats!.includes(policy.format)` e la policy `specific_formats_only`.
   - **Motivazione:** centralizzare il filtraggio hard policy, permettendo l'ammissione a INTERVAL delle varianti che contengono esplicitamente `'interval'` in `allowedFormats`, preservando l'esclusione di tutte le altre.

4. `src/utils/metconCandidateAdapter.ts`
   - **Modifica:** aggiornato `MetconCandidate.allowedFormats` e `CanonicalCatalogFingerprintEntry.af` a `MetconCatalogAllowedFormat[]`.
   - **Motivazione:** propagare il tipo allineato lungo l'adattatore e includere `'interval'` nel fingerprint canonico deterministico senza mutare il catalogo.

5. `src/utils/metconSemanticSnapshot.ts`
   - **Modifica:** implementata la Strategia S-A all'interno di `buildMetconMovementSemanticSnapshot`: proiettare `allowedFormats` filtrando solo i valori appartenenti a `VALID_ALLOWED_FORMATS` (`VALID_METCON_FORMAT_SET`); se l'array risultante è vuoto (es. variante con solo `['interval']`), assegnare `undefined`.
   - **Motivazione:** garantire che ogni snapshot S1-R emesso contenga unicamente formati legacy validi, mantenendo valida la regola formale S1-R e prevenendo incompatibilità semantiche o corruzioni `S3`.

6. `src/utils/metconContextLifecycle.ts`
   - **Modifica:** allineato `RoutineMetconMetadataSnapshot.allowedFormats` a `readonly MetconCatalogAllowedFormat[] | undefined`.
   - **Motivazione:** coerenza di tipizzazione durante l'ispezione dei metadati della scheda.

7. `src/utils/metconContextBridge.ts`
   - **Modifica:** aggiornato il predicato `isValidMetconSection` affinché accetti `value.type === 'interval'` oltre ai 6 formati legacy presenti in `VALID_METCON_FORMAT_SET`.
   - **Motivazione:** evitare che sedute o schede con `type: 'interval'` vengano contrassegnate erroneamente come `invalid_analysis`.

8. `src/data/defaultVariants.ts`
   - **Modifica:** aggiunto `'interval'` in `allowedFormats` esclusivamente per le 6 varianti del Gruppo A:
     - `vogatore_metcon` (linea 1005)
     - `skierg` (linea 1065)
     - `curved_treadmill` (linea 1131)
     - `dball_carry` (linea 1848)
     - `farmer_walk` (linea 2162)
     - `tapis_salita_camminata` (linea 2434)
   - **Motivazione:** attuazione rigorosa della decisione di prodotto approvata, lasciando invariati tutti gli altri campi e metadati.

### File di test aggiornati (6 file)

1. `src/tests/metconHardFilter.test.ts`
   - Aggiornato conteggio candidati ammessi da 40 (37+3) a 46 (39+7), escluse 8 eligible, 16 conditional, 31 incomplete/other.
   - Aggiunta suite completa `METCON-CATALOG-1B — Ammissibilità INTERVAL (Gruppo A vs Gruppo B, invarianti e preset inventario)` (§5.1 e §5.2).

2. `src/tests/metconCandidateAdapter.test.ts`
   - Aggiornati conteggi pool INTERVAL da 40 (37+3) a 46 (39+7).
   - Testata immutabilità di `toIntervalComposerCandidate` sia su variante con `interval` (`vogatore_metcon`) sia su variante legacy-only (`tapis_roulant`).

3. `src/tests/m1MetconCatalogEnrichment.test.ts`
   - Partizionati i test Tabata-excluded: verificate le 6 varianti Gruppo A con `['amrap', 'for_time', 'rounds_cap', 'emom', 'interval']` e le 8 varianti Gruppo B con `['amrap', 'for_time', 'rounds_cap', 'emom']`.

4. `src/tests/metconSemanticSnapshot.test.tsx`
   - Aggiunta suite di test dedicata `METCON-CATALOG-1B — Snapshot S1-R Strategy S-A (proiezione allowedFormats legacy)` (§5.3):
     - Caso 1: allowedFormats solo legacy -> snapshot identico;
     - Caso 2: allowedFormats legacy + interval -> proiezione solo legacy nello snapshot S1-R;
     - Caso 3: allowedFormats interval-only -> allowedFormats undefined nello snapshot S1-R;
     - Caso 4: S1-U, S2 e snapshot storici invariati, zero mutazioni del catalogo.

5. `src/tests/metconContextBridge.test.ts`
   - Aggiunta suite `METCON-CATALOG-1B — Context Bridge metcon.type === "interval" e compatibilità formati` (§5.5) a verifica di tutti i formati ammessi e rifiuto tipi ignoti / campi corrotti.

6. `src/tests/metconIntervalPersistence.test.ts`
   - Aggiunta suite `METCON-CATALOG-1B — §5.4 Backup V2 roundtrip con varianti INTERVAL e snapshot S1-R Strategy S-A`: roundtrip con `BACKUP_SCHEMA_VERSION = 2`, routine/sessione INTERVAL, snapshot S1-R proiettati, record legacy S2 preservati.

7. `src/tests/metconIntervalPipeline.test.ts`
   - Aggiornato fixture test D1-A da `vogatore_metcon` a `tapis_roulant` (Gruppo B).
   - Aggiunta suite `METCON-CATALOG-1B — §5.6 Generatore e Composer INTERVAL con le 6 nuove varianti Gruppo A`: determinismo, vincoli di sicurezza, D2 persistibilità, zero kg prescritti, nessun impatto su benchmark WODs.

8. `src/tests/metconSpaceGenerator.test.ts`
   - Aggiornato test `R5.2.2-B: allowZeroFunctionals` per verificare la presenza delle 7 varianti cardio ammesse ad INTERVAL (da 3 a 7).

9. `src/tests/metconGeneratorMultiMovement.test.ts`
   - Aggiornato test di frontiera (0, 4) cardio per riflettere le 7 varianti cardio ora disponibili in full gym, e verificato il failure `missing_cardio` con DA-3 su inventario controllato a 3 cardio.

---

## 3. Varianti abilitate a INTERVAL (Gruppo A) — Evidenza per ciascuna

Tutte e 6 le varianti del Gruppo A presentano `'interval'` in `allowedFormats`, laterality definita e sono ammesse da `filterMetconCandidatesWithDiagnostics` con inventario completo e livello advanced:

1. `vogatore_metcon` (`Vogatore Concept2 (RowErg)`)
   - `allowedFormats`: `['amrap', 'for_time', 'rounds_cap', 'emom', 'interval']`
   - `category`: `cardio`, `primaryPattern`: `cyclic_cardio`, `laterality`: `bilateral`, `loadMode`: `none`
   - Esito: ammessa nel pool cardio INTERVAL.

2. `skierg` (`SkiErg Concept2`)
   - `allowedFormats`: `['amrap', 'for_time', 'rounds_cap', 'emom', 'interval']`
   - `category`: `cardio`, `primaryPattern`: `cyclic_cardio`, `laterality`: `bilateral`, `loadMode`: `none`
   - Esito: ammessa nel pool cardio INTERVAL.

3. `curved_treadmill` (`Tapis roulant curvo / Skillmill`)
   - `allowedFormats`: `['amrap', 'for_time', 'rounds_cap', 'emom', 'interval']`
   - `category`: `cardio`, `primaryPattern`: `cyclic_cardio`, `laterality`: `bilateral`, `loadMode`: `none`
   - Esito: ammessa nel pool cardio INTERVAL.

4. `tapis_salita_camminata` (`Tapis in salita a camminata (low impact)`)
   - `allowedFormats`: `['amrap', 'for_time', 'rounds_cap', 'emom', 'interval']`
   - `category`: `cardio`, `primaryPattern`: `cyclic_cardio`, `laterality`: `bilateral`, `loadMode`: `none`
   - Esito: ammessa nel pool cardio INTERVAL.

5. `dball_carry` (`D-Ball / Sandbag carry al petto (Bear hug carry)`)
   - `allowedFormats`: `['amrap', 'for_time', 'rounds_cap', 'emom', 'interval']`
   - `category`: `funzionale`, `primaryPattern`: `carry`, `laterality`: `bilateral`, `loadMode`: `required`
   - Esito: ammessa nel pool funzionale INTERVAL.

6. `farmer_walk` (`Farmer walk (manubri o kettlebell)`)
   - `allowedFormats`: `['amrap', 'for_time', 'rounds_cap', 'emom', 'interval']`
   - `category`: `metabolico`, `primaryPattern`: `carry`, `laterality`: `bilateral`, `loadMode`: `required`
   - Esito: ammessa nel pool funzionale INTERVAL (richiede `linear_space`).

---

## 4. Varianti mantenute escluse da INTERVAL (Gruppo B) — Evidenza per ciascuna

Tutte e 8 le varianti del Gruppo B mantengono rigorosamente i 4 formati legacy in `allowedFormats: ['amrap', 'for_time', 'rounds_cap', 'emom']` e vengono escluse dall'hard filter per INTERVAL con motivo `format_incompatible`:

1. `air_runner`: `allowedFormats` privo di `interval` -> esito: `format_incompatible`
2. `tapis_roulant`: `allowedFormats` privo di `interval` -> esito: `format_incompatible`
3. `corsa_libera`: `allowedFormats` privo di `interval` -> esito: `format_incompatible`
4. `farmer_walk_suitcase`: `allowedFormats` privo di `interval` -> esito: `format_incompatible`
5. `farmer_walk_rack`: `allowedFormats` privo di `interval` -> esito: `format_incompatible`
6. `thruster_bilanciere`: `allowedFormats` privo di `interval` -> esito: `format_incompatible`
7. `devil_press`: `allowedFormats` privo di `interval` -> esito: `format_incompatible`
8. `man_makers_db`: `allowedFormats` privo di `interval` -> esito: `format_incompatible`

---

## 5. Preservazione delle invarianti di sicurezza

- **16 varianti `conditional`:**
  - Nessuna variante conditional ha ricevuto `allowedFormats: ['interval']`.
  - Con `allowConditional: true` e livello advanced, tutte e 16 le varianti conditional restano categoricamente escluse da INTERVAL con motivo `format_incompatible` (nessun bypass D1-A).
- **3 varianti con lateralità ambigua:**
  - `thruster_kettlebell`, `kettlebell_clean_jerk`, `sandbag_clean`.
  - Non hanno ricevuto modifiche a metadati o formati e restano categoricamente escluse con motivo `incomplete_metadata`.
- **Note fallback:**
  - Nessuna nota fallback (inclusa `DEFAULT_METCON_NOTES.sandbag_clean`) è stata modificata o toccata.

---

## 6. Strategia Snapshot S1-R (Strategy S-A) — Implementazione e verifiche

In `src/utils/metconSemanticSnapshot.ts`:
```ts
allowedFormats: (() => {
  const legacyFormats = normalized.metadata?.allowedFormats?.filter(
    (fmt): fmt is LegacyMetconProtocolType =>
      VALID_ALLOWED_FORMATS.has(fmt as LegacyMetconProtocolType)
  );
  return legacyFormats && legacyFormats.length > 0
    ? [...legacyFormats]
    : undefined;
})()
```

### Verifiche eseguite:
1. Snapshot generati dalle 6 varianti Gruppo A contengono esclusivamente i 4 formati legacy `['amrap', 'for_time', 'rounds_cap', 'emom']`.
2. Snapshot generati da varianti puramente interval-only emettono `allowedFormats: undefined`.
3. Tutti gli snapshot generati superano `validateMetconMovementSemanticSnapshot` e vengono classificati come `S1-R`.
4. `formulaVersion` resta rigidamente pari a `1`.
5. Gli snapshot `S1-U` e `S2` restano inalterati; gli snapshot storici non subiscono reinterpretazione retroattiva.

---

## 7. Compatibilità Backup V2

### Distinzione chiara di compatibilità:
1. **Export/Import round-trip sulla stessa versione (o versioni aggiornate):**
   - **Pienamente supportato e verificato.**
   - Un backup esportato contenente le varianti aggiornate (con `'interval'` in `allowedFormats`) e routine/sessioni INTERVAL con snapshot S1-R proiettati viene validato e re-importato con successo al 100%.
   - Tutti i campi e metadati di `ExerciseVariant` e delle sedute/routine rimangono integri.
2. **Cross-version import su versioni pre-1B (limitazione intrinseca documentata):**
   - Una versione precedente dell'applicazione che non riconosce `'interval'` in `VALID_METCON_FORMAT_SET` rifiuterebbe l'importazione di una variante esportata contenente `'interval'` in `metconMetadata.allowedFormats` durante la validazione di catalogo.
   - Poiché le varianti built-in non necessitano normalmente di essere esportate come varianti personalizzate a meno che l'utente non le esporti esplicitamente, i record di sessione e routine (che contengono snapshot S1-R Strategy S-A con soli formati legacy) restano invece retrocompatibili.
3. **Nessun bump di versione schema:**
   - `BACKUP_SCHEMA_VERSION = 2` è rimasto invariato, senza bump prematuri o non approvati.

---

## 8. Correzione Context Bridge e compatibilità type: 'interval'

In `src/utils/metconContextBridge.ts`:
- `isValidMetconSection` verifica `VALID_METCON_FORMAT_SET.has(value.type as LegacyMetconProtocolType) || value.type === 'interval'`.
- Sedute completate o schede con `metcon.type === 'interval'` producono `status === 'ready'`.
- Tipi ignoti (es. `'tabata_custom'`) continuano a produrre `invalid_analysis`.
- Campi malformati o mancanti in sezioni con `type === 'interval'` continuano a provocare `invalid_analysis` in modalità fail-closed.

---

## 9. Suite test mirati e test suite completa

### Test mirati (10 file su 10)
Comando:
`npx vitest run src/tests/metconHardFilter.test.ts src/tests/metconCandidateAdapter.test.ts src/tests/metconIntervalPipeline.test.ts src/tests/m1MetconCatalogEnrichment.test.ts src/tests/metconSemanticSnapshot.test.tsx src/tests/metconIntervalPersistence.test.ts src/tests/metconContextBridge.test.ts src/tests/metconDomainContracts.test.ts src/tests/metconEquipmentModel.test.ts src/tests/metconLateralityParity.test.ts`
- **File:** 10/10 passed (100%)
- **Test:** 247/247 passed (100%)
- **Durata:** 42.07s
- **Errori / Warning:** 0

### Suite completa repository (96 file di test)
Comandi eseguiti:
1. `npx vitest run src/tests/[a-l]*.test.*`: 27 file, 326 test superati (0 falliti, durata 88.05s)
2. `npx vitest run src/tests/m*.test.*`: 52 file, 968 test superati (0 falliti, durata 189.05s)
3. `npx vitest run src/tests/[n-z]*.test.*`: 17 file, 171 test superati (0 falliti, durata 75.57s)
- **Totale test eseguiti:** 1.465 test
- **Totale test superati:** 1.465 test (100%)
- **Totale test falliti:** 0

---

## 10. Verifiche TypeScript e compilazione/build PWA

1. **TypeScript:**
   - Comando: `npx tsc --noEmit`
   - Exit code: 0
   - Output: pulito, zero errori.
2. **Linting AI Studio:**
   - Tool: `lint_applet`
   - Exit code: 0
   - Output: linting completato con successo.
3. **Compilazione Applet:**
   - Tool: `compile_applet`
   - Esito: Build succeeded.
4. **Vite Production Build & PWA:**
   - Comando: `npm run build`
   - Exit code: 0
   - Moduli trasformati: 1.961
   - Artefatti generati:
     - `dist/index.html` (2.02 kB)
     - `dist/manifest.webmanifest` (0.61 kB)
     - `dist/sw.js` + `dist/workbox-afac4cd2.js` (Workbox PWA generateSW precache 20 entries)
     - Bundle JS/CSS minificato e pronto.

---

## 11. Riconciliazione gap METCON residui

| ID | Area | Stato post-1B |
|---|---|---|
| G-01 | Varianti conditional | Blocco deliberato preservato (16 varianti) |
| G-02 | Load prescription e scaling | Aperto |
| G-03 | Protocolli e semantica dei formati | Parzialmente avanzato: INTERVAL sbloccato su 6 varianti Group A |
| G-04 | Prescrizione temporale | Chiuso con B3 |
| G-05 | Contesto quantitativo | Aperto |
| G-06 | Explainability e breakdown scoring | Aperto |
| G-07 | Classificazione catalogo e ridondanza | Avanzato con CATALOG-1A e CATALOG-1B |
| G-08 | Mapping semantico librerie WOD | Aperto |
| G-09 | Persistenza metadati di riproducibilità | Aperto |
| G-10 | Budget di ricerca e validazione | Aperto |
| G-11 | API di personalizzazione | Aperto |
| G-12 | Manutenibilità e accoppiamento | Migliorato: tipi catalog format isolati da S1-R |
| G-13 | Completezza profili | Aperto |

---

## 12. Raccomandazioni per la fase successiva (METCON-CATALOG-1C)

1. Valutare attentamente prima di procedere a `METCON-CATALOG-1C` se sia necessario uno studio specifico su ciascuna variante del Gruppo B prima di qualsiasi abilitazione a INTERVAL.
2. Mantenere bloccate le 16 varianti conditional e le 3 varianti con lateralità ambigua finché non verranno specificate le logiche di prescrizione del carico (G-02) e il disambiguamento semantico delle note.
3. Non effettuare modifiche opportunistiche al catalogo né aggiungere varianti non deliberate.

---

## 13. Stop condition compliance

La fase `METCON-CATALOG-1B` è conclusa e completata. Nessuna attività successiva (`METCON-CATALOG-1C` o modifiche note) è stata avviata. L'agente si arresta in conformità alle istruzioni permanenti di progetto.

# METCON-CATALOG-0 — Audit catalogo esercizi, copertura dei pattern e correttezza delle prescrizioni

**Data:** 2026-12-31  
**Modalità:** STRICT READ-ONLY (nessun file di codice, test, tipo, configurazione o documentazione preesistente modificato)  
**Baseline verificata:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` · `METCON_MAX_TOTAL_MOVEMENTS = 6` · `METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS = 64` · `RUNTIME_MAX_TUPLES = 2400` · `101` varianti in `INITIAL_EXERCISE_VARIANTS` (`src/data/defaultVariants.ts`) · `49` file di test METCON/MCP in `src/tests/`

**Percorso end-to-end verificato:**  
`ExerciseVariant` (`src/data/defaultVariants.ts`) → `metconMetadata` (`src/utils/metconCatalog.ts`) → hard filter (`src/utils/metconHardFilter.ts`) → candidate pool / scaling (`src/utils/metconCandidateAdapter.ts`) → generazione / composizione intervalli (`src/utils/metconGenerator.ts`, `src/utils/metconIntervalComposer.ts`) → validazione (`src/utils/metconValidation.ts`, `src/utils/metconDomainContracts.ts`) → editor manuale (`src/components/metconWorkspace/metconEditorUtils.ts`, `MetconEditorPanel.tsx`) → snapshot semantico / persistenza (`src/utils/metconSemanticSnapshot.ts`, `src/utils/backupService.ts`).

---

## 1. Executive Summary

Il catalogo built-in contiene **101 varianti** tutte conformi allo schema `validateMetconExerciseMetadata` (`0` errori di schema). Tuttavia, l'audit ha evidenziato **5 lacune strutturali prioritarie** da risolvere prima di ampliare il catalogo:

1. **Assenza totale di un modello di lateralità e produzione sistematica di ripetizioni dispari su esercizi unilaterali/alternati.** Nessuna struttura dati (`ExerciseVariant`, `MetconExerciseMetadata`, `MetconMovementItem`, `ResolvedMetconMovementSemanticSnapshot`) dichiara se un movimento è bilaterale, monolaterale o alternato. Inoltre:
   - `scalePrescriptionForDuration()` (`src/utils/metconCandidateAdapter.ts:199-308`) arrotonda con `Math.round(raw)` senza alcun vincolo di parità: **60 su 60** prescrizioni in `ripetizioni` (inclusi tutti i **35** range con estremi entrambi pari!) producono almeno un valore dispari raggiungibile tra `amrap`, `for_time`, `emom` (`alternating_station` e `all_movements`).
   - `selectDeterministicPrescriptionValue()` (`src/utils/metconIntervalComposer.ts:325-347`) campiona uniformemente qualsiasi intero in `[ceil(min), floor(max)]`.
   - `validateMovementItem()` (`src/utils/metconValidation.ts:131-142`), `metconDomainContracts.ts:280-283`, `isValidMetconPrescriptionRange()` (`src/utils/metconCatalog.ts:203-228`), l'editor manuale (`metconEditorUtils.ts:745-783`) e `validateMetconMovements()` (`backupService.ts:733-784`) controllano solo finitezza e positività (`> 0`), mai interezza né parità.
   - Esempio critico: `affondi_indietro_manubri [10–20]`, `db_snatch_alt [10–24]`, `walking_lunges_db [10–24]`, `renegade_row_db [8–18]`, `box_step_up [10–24]`, `affondi_corpo_libero [12–30]` producono valori **dispari persino al punto medio di `for_time`** (`15`, `17`, `17`, `13`, `17`, `21`). `sandbag_clean [5–15]` dichiara addirittura estremi entrambi dispari.
2. **Blocco strutturale del protocollo `interval` per 14 varianti `eligible` (di cui 7 su 10 cardio).** `LegacyMetconProtocolType` non include `'interval'`, e `metconHardFilter.ts:936` e `:946` escludono incondizionatamente `policy.format === 'interval'` per qualsiasi variante con `allowedFormats` non vuoto. Risultato in `full_gym`: **14 varianti** bloccate in `interval` (`vogatore_metcon`, `skierg`, `tapis_roulant`, `tapis_salita_camminata`, `curved_treadmill`, `air_runner`, `corsa_libera`, `farmer_walk`, `farmer_walk_rack`, `farmer_walk_suitcase`, `dball_carry`, `devil_press`, `man_makers_db`, `thruster_bilanciere`), lasciando solo **3** varianti cardio in `interval` (`air_bike`, `shuttle_run_metcon`, `jump_rope_du`; solo **2** per `beginner`).
3. **11 su 16 varianti `conditional` sono irraggiungibili dal generatore anche con `allowConditional: true`.** In `metconHardFilter.ts:988-1002`, le restrizioni `low_fatigue_context`, `heavy_barbell_cycling`, `machine_or_rack_setup` e `isolation_non_metcon` escludono sempre il candidato, rendendo di fatto attive solo **5** varianti `conditional` (`goblet_squat_pausa`, `plank_isometrico`, `kb_snatch`, `floor_press_manubri`, `air_squat_fermo`).
4. **Grave povertà dei preset `bodyweight_only` e `home_gym_essential` (zero cardio in entrambi).** In `bodyweight_only` sono ammesse solo **6** varianti per `beginner` e **7** per `intermediate`/`advanced` (`0` cardio, perché `corsa_libera` e `shuttle_run_metcon` richiedono `linear_space`, assente nel preset). In `home_gym_essential` sono ammesse **13** (`beg`) / **26** (`int`/`adv`) varianti con `0` cardio. Inoltre, il flag `bodyweightOnly: true` (`metconHardFilter.ts:963`) esclude le 5 varianti con `loadMode: 'optional'` (`trazioni_sbarra`, `trazioni_chinup`, `dip_parallele`, `plank_isometrico`, `muscle_up`).
5. **Vuoti netti di copertura per pattern chiave.** Zero varianti `eligible` per `core_stability`, `olympic_lift`, `gymnastics` e `mobility`; solo **2** `eligible` per `hinge`, `pull_vertical` e `push_vertical`; solo **3** per `pull_horizontal`.

---

## 2. Stato quantitativo del catalogo

Dati estratti programmaticamente da `src/data/defaultVariants.ts` (`101` varianti totali, `0` errori `validateMetconExerciseMetadata`, `0` varianti `not_eligible` con `prescriptions` non vuote):

| Dimensione | Distribuzione |
|---|---|
| **Totale varianti** | `101` |
| **Eleggibilità (`eligibility`)** | `eligible: 57` · `conditional: 16` (solo `5` raggiungibili con `allowConditional: true`) · `not_eligible: 28` |
| **Categoria (`category`)** | `funzionale: 33` · `metabolico: 28` · `fondamentale: 19` · `cardio: 10` · `braccia: 5` · `core: 4` · `accessorio: 2` |
| **Modalità carico (`loadMode`)** | `required: 40` · `none: 28` · `optional: 5` · `UNSET: 28` (tutte le `28` `not_eligible`) |
| **Prescrizioni `ripetizioni` (eligible/conditional)** | `60` totali · `25` con almeno un estremo (`min` o `max`) dispari · `35` con estremi entrambi pari · `60/60` raggiungono valori dispari nello scaling |
| **Varianti multi-unità (non `not_eligible`)** | `16` varianti (tutte le `9` `cyclic_cardio`, `shuttle_run_metcon`, `jump_rope_du`, `camminata_affondi`, `walking_lunges_db`, `dball_carry`, `farmer_walk`, `farmer_walk_suitcase`, `farmer_walk_rack`) |
| **Restrizioni (`eligibilityRestrictions`)** | `machine_or_rack_setup: 22` · `heavy_barbell_cycling: 14` · `isolation_non_metcon: 9` · `high_impact_excluded_post_fatigue: 9` · `technical_skill_required: 8` · `low_fatigue_context: 6` · `specific_formats_only: 4` |
| **Gruppi di ridondanza (`redundancyGroup`)** | `6` gruppi definiti (`12` varianti totali coinvolte) |
| **Test METCON/MCP in `src/tests/`** | `49` file di test (nessuno verifica vincoli di parità/lateralità sulle prescrizioni `ripetizioni`) |

---

## 3. Copertura dei pattern

Conteggio esatto per `primaryPattern` (e occorrenze come `secondaryPatterns`) sulle `101` varianti:

| Pattern (`primaryPattern`) | Totale | `eligible` | `conditional` | `not_eligible` | `secondary` | Stato / Varianti principali |
|---|---:|---:|---:|---:|---:|---|
| `squat` | 15 | 8 | 4 | 3 | 5 | Coperto (`air_squat`, `goblet_squat_*`, `thruster_*`, `wall_ball`, `front_squat_kb`); `4` cond (`2` bloccate: `front_squat`, `overhead_squat`; `2` ammesse: `goblet_squat_pausa`, `air_squat_fermo`) |
| `ballistic_power` | 10 | 9 | 1 | 0 | 13 | Coperto (`db_snatch_alt`, `hang_power_clean_db`, `kettlebell_clean_jerk`, `devil_press`, `kb_snatch(c)`, `box_jump`, `sandbag_clean`, `slam_ball`, `man_makers_db`, `dumbbell_squat_clean`) |
| `cyclic_cardio` | 9 | 9 | 0 | 0 | 1 | **Coperto solo con attrezzatura/ambiente** (`0` in `bodyweight_only` e `home_gym_essential`); `7/9` bloccati in `interval` |
| `push_horizontal` | 9 | 4 | 1 | 4 | 6 | Discreto (`push_up`, `push_up_piedi_rialzati`, `hand_release_pushup`, `dip_parallele`, `floor_press_manubri(c)`) |
| `hinge` | 8 | 2 | 3 | 3 | 11 | **Debole**: solo `kb_swing` e `kb_swing_usa` sono `eligible`; tutte e 3 le varianti `conditional` (`stacco_manubri`, `stacco_rumeno_manubri`, `stacco_terra_bilanciere`) sono bloccate da `low_fatigue_context` |
| `pull_horizontal` | 8 | 3 | 0 | 5 | 2 | **Debole**: solo `renegade_row`, `renegade_row_db` (ridondanti tra loro!) e `australian_row` → **2 movimenti distinti reali** |
| `isolation` | 8 | 0 | 0 | 8 | 0 | Coerentemente escluso (`not_eligible`) |
| `lunge` | 6 | 5 | 0 | 1 | 0 | Coperto ma quasi interamente unilaterale/alternato (`affondi_indietro_manubri`, `camminata_affondi`, `walking_lunges_db`, `box_step_up`, `affondi_corpo_libero`); `camminata_affondi`/`walking_lunges_db` ridondanti |
| `push_vertical` | 6 | 2 | 2 | 2 | 10 | **Debole**: solo `push_press_manubri` e `push_press_db` (ridondanti tra loro!) → **1 movimento distinto reale `eligible`**; `push_press_bilanciere` e `handstand_pushup` bloccati |
| `core_dynamic` | 5 | 5 | 0 | 0 | 3 | Coperto (`knee_raise_sbarra`, `sit_up`, `toes_to_bar`, `knee_to_elbows`, `v_up`) ma 3/5 richiedono `sbarra` |
| `carry` | 4 | 4 | 0 | 0 | 0 | Coperto (`dball_carry`, `farmer_walk`, `farmer_walk_suitcase`, `farmer_walk_rack`), ma **tutti e 4 bloccati in `interval`** |
| `locomotion` | 4 | 4 | 0 | 0 | 12 | Coperto (`shuttle_run_metcon`, `burpees_over_bar`, `burpee_box_jump`, `burpees_classici`); manca locomozione quadrupedica/low-impact |
| `olympic_lift` | 3 | 0 | 3 | 0 | 0 | **0 raggiungibili**: `power_clean_bilanciere`, `clean_and_jerk_bilanciere`, `snatch_bilanciere` tutti bloccati da `heavy_barbell_cycling` |
| `pull_vertical` | 3 | 2 | 0 | 1 | 2 | **Debole**: solo `trazioni_sbarra` e `trazioni_chinup` (entrambe richiedono `sbarra` e hanno `loadMode: 'optional'`) |
| `core_stability` | 2 | 0 | 1 | 1 | 22 | **0 `eligible`**: solo `plank_isometrico(c)` (ammesso solo in `emom`/`tabata`, escluso da `bodyweightOnly: true` per `loadMode: 'optional'`); `pallof_press` `not_eligible` |
| `gymnastics` | 1 | 0 | 1 | 0 | 8 | **0 raggiungibili**: `muscle_up(c)` bloccato da `low_fatigue_context` |
| `mobility` | 0 | 0 | 0 | 0 | 2 | **Assente** come pattern primario (previsto dallo schema ma vuoto) |

---

## 4. Esercizi ridondanti

### 4.1 Gruppi di ridondanza già dichiarati (`6` gruppi, `12` varianti)

| `redundancyGroup` | Varianti incluse | Osservazione |
|---|---|---|
| `renegade_row` | `renegade_row`, `renegade_row_db` | Duplicato quasi identico (`[8–20]` vs `[8–18]`); lascia solo `australian_row` come altro `pull_horizontal` |
| `kettlebell_swing` | `kb_swing`, `kb_swing_usa` | Unici 2 `hinge` `eligible` del catalogo |
| `goblet_squat` | `goblet_squat_pesante`, `goblet_squat_metcon` | Correttamente raggruppati (`goblet_squat_pausa` non è incluso — da valutare) |
| `db_walking_lunges` | `camminata_affondi`, `walking_lunges_db` | Quasi identici (`[12–24]` vs `[10–24]`, entrambi `metri:[15–30]`) |
| `db_push_press` | `push_press_manubri`, `push_press_db` | Unici 2 `push_vertical` `eligible` del catalogo |
| `curved_treadmill` | `curved_treadmill`, `air_runner` | Sinonimi commerciali dello stesso attrezzo |

### 4.2 Candidati a ridondanza non raggruppati (da valutare in M.1/catalog cleanup)

- `burpees_classici` vs `burpees_over_bar` vs `burpee_box_jump` (stesso ceppo burpee, stimoli simili in tuple brevi)
- `push_up` vs `hand_release_pushup` vs `push_up_piedi_rialzati` (stessa matrice push orizzontale bodyweight; nel preset `bodyweight_only` due dei sette ammessi sono `push_up` e `hand_release_pushup`)
- `trazioni_sbarra` vs `trazioni_chinup` (unici `pull_vertical` `eligible`, non marcati nello stesso `redundancyGroup`)
- `knee_raise_sbarra` vs `knee_to_elbows` vs `toes_to_bar` (progressioni della stessa famiglia hanging core)
- `sit_up` vs `v_up` (core dinamico a terra)
- `goblet_squat_pausa` rispetto a `goblet_squat`

---

## 5. Matrice di compatibilità dei protocolli

### 5.1 Dichiarazione `allowedFormats` sulle 73 varianti non-`not_eligible`

| Formato | Esplicitamente elencato in `allowedFormats` | Senza `allowedFormats` (implicito = tutti i formati) | Totale dichiarati compatibili |
|---|---:|---:|---:|
| `amrap` | 26 | 43 | 69 |
| `for_time` | 26 | 43 | 69 |
| `rounds_cap` | 29 | 43 | 72 |
| `emom` | 30 | 43 | 73 |
| `tabata` | 2 (`plank_isometrico`, `air_squat_fermo`) | 43 | 45 |
| `free` | 0 | 43 | 43 |
| `interval` | **0** (assente da `LegacyMetconProtocolType`!) | 43 | **43** (e `metconHardFilter.ts:936` blocca sempre `interval` se `allowedFormats` è non vuoto) |

### 5.2 Raggiungibilità reale attraverso `filterMetconCandidatesWithDiagnostics` (`allowConditional = false / cond = true`)

Conteggio formato: `tot(c<cardio>/f<functional>)|cond=<tot con allowConditional=true>`

#### Preset `bodyweight_only` (`equipment: []`, `environment: []`)
| Protocollo | `beginner` | `intermediate` | `advanced` |
|---|---|---|---|
| `amrap` | `6(c0/f6)\|cond=6` | `7(c0/f7)\|cond=7` | `7(c0/f7)\|cond=7` |
| `for_time` | `6(c0/f6)\|cond=6` | `7(c0/f7)\|cond=7` | `7(c0/f7)\|cond=7` |
| `emom` | `6(c0/f6)\|cond=8` | `7(c0/f7)\|cond=9` | `7(c0/f7)\|cond=9` |
| `tabata` | `6(c0/f6)\|cond=8` | `7(c0/f7)\|cond=9` | `7(c0/f7)\|cond=9` |
| `rounds_cap` | `6(c0/f6)\|cond=7` | `7(c0/f7)\|cond=8` | `7(c0/f7)\|cond=8` |
| `free` | `6(c0/f6)\|cond=6` | `7(c0/f7)\|cond=7` | `7(c0/f7)\|cond=7` |
| `interval` | `6(c0/f6)\|cond=6` | `7(c0/f7)\|cond=7` | `7(c0/f7)\|cond=7` |

Varianti ammesse in `bodyweight_only` (`adv`, `amrap`, `noCond`): `affondi_corpo_libero`, `air_squat`, `burpees_classici`, `hand_release_pushup`, `push_up`, `sit_up`, `v_up` (`v_up` esclusa per `beginner`). Con `emom` + `allowConditional: true` si aggiungono `air_squat_fermo` e `plank_isometrico`. **Zero cardio.**

#### Preset `home_gym_essential` (`equipment: ['manubri', 'kettlebell']`, `environment: []`)
| Protocollo | `beginner` | `intermediate` | `advanced` |
|---|---|---|---|
| `amrap` | `13(c0/f13)\|cond=14` | `26(c0/f26)\|cond=27` | `26(c0/f26)\|cond=28` |
| `for_time` | `13(c0/f13)\|cond=13` | `26(c0/f26)\|cond=26` | `26(c0/f26)\|cond=27` |
| `emom` | `13(c0/f13)\|cond=17` | `26(c0/f26)\|cond=30` | `26(c0/f26)\|cond=31` |
| `tabata` | `13(c0/f13)\|cond=15` | `24(c0/f24)\|cond=26` | `24(c0/f24)\|cond=26` |
| `rounds_cap` | `13(c0/f13)\|cond=16` | `26(c0/f26)\|cond=29` | `26(c0/f26)\|cond=30` |
| `free` | `13(c0/f13)\|cond=13` | `24(c0/f24)\|cond=24` | `24(c0/f24)\|cond=24` |
| `interval` | `13(c0/f13)\|cond=13` | `24(c0/f24)\|cond=24` | `24(c0/f24)\|cond=24` |

#### Preset `full_gym` (`15` equipment token, `4` environment token)
| Protocollo | `beginner` | `intermediate` | `advanced` |
|---|---|---|---|
| `amrap` | `35(c9/f26)\|cond=36` | `57(c10/f47)\|cond=58` | `57(c10/f47)\|cond=59` |
| `for_time` | `35(c9/f26)\|cond=35` | `57(c10/f47)\|cond=57` | `57(c10/f47)\|cond=58` |
| `emom` | `35(c9/f26)\|cond=39` | `57(c10/f47)\|cond=61` | `57(c10/f47)\|cond=62` |
| `tabata` | `24(c2/f22)\|cond=26` | `43(c3/f40)\|cond=45` | `43(c3/f40)\|cond=45` |
| `rounds_cap` | `35(c9/f26)\|cond=38` | `57(c10/f47)\|cond=60` | `57(c10/f47)\|cond=61` |
| `free` | `24(c2/f22)\|cond=24` | `43(c3/f40)\|cond=43` | `43(c3/f40)\|cond=43` |
| `interval` | `24(c2/f22)\|cond=24` | `43(c3/f40)\|cond=43` | `43(c3/f40)\|cond=43` |

### 5.3 Dettaglio delle 14 varianti bloccate in `interval` (`full_gym`, `advanced`, `allowConditional: false`)

Bloccate esclusivamente perché dichiarano `allowedFormats: ['amrap', 'for_time', 'rounds_cap', 'emom']` e `metconHardFilter.ts:936` rifiuta `interval` quando `allowedFormats` è non vuoto:
- **Cardio (`7`):** `air_runner`, `corsa_libera`, `curved_treadmill`, `skierg`, `tapis_roulant`, `tapis_salita_camminata`, `vogatore_metcon`
- **Carry (`4`):** `dball_carry`, `farmer_walk`, `farmer_walk_rack`, `farmer_walk_suitcase`
- **Funzionali (`3`):** `devil_press`, `man_makers_db`, `thruster_bilanciere`

Cardio effettivamente ammessi in `interval` (`full_gym`):
- `air_bike` (`cyclic_cardio`, `beginner`+)
- `shuttle_run_metcon` (`locomotion`, `beginner`+)
- `jump_rope_du` (`cyclic_cardio`, `intermediate`+ — escluso per `beginner`)

### 5.4 Varianti `conditional` bloccate anche con `allowConditional: true` (`11/16`)

Verificato con `full_gym`, `advanced`, `emom`:
- **Ammesse (`5`):** `goblet_squat_pausa`, `plank_isometrico`, `kb_snatch`, `floor_press_manubri`, `air_squat_fermo`.
- **Bloccate (`11`):** `front_squat` (`heavy_barbell_cycling`, `machine_or_rack_setup`), `stacco_manubri` (`low_fatigue_context`), `stacco_rumeno_manubri` (`low_fatigue_context`), `power_clean_bilanciere` (`heavy_barbell_cycling`), `stacco_terra_bilanciere` (`low_fatigue_context`, `heavy_barbell_cycling`), `push_press_bilanciere` (`heavy_barbell_cycling`), `handstand_pushup` (`low_fatigue_context`), `clean_and_jerk_bilanciere` (`heavy_barbell_cycling`), `overhead_squat` (`heavy_barbell_cycling`), `snatch_bilanciere` (`heavy_barbell_cycling`), `muscle_up` (`low_fatigue_context`).

---

## 6. Analisi attrezzatura e ambiente

### 6.1 Copertura token attrezzatura e ambiente (`73` varianti non-`not_eligible`)

- **Attrezzatura (`equipmentRequirements`):** `manubri: 23`, `kettlebell: 12`, `bilanciere: 9`, `sbarra: 7`, `box_plyo: 3`, `tapis_roulant: 2`, `curved_treadmill: 2`, `med_ball: 2`, `sandbag_o_dball: 2`, `anelli: 2`, `vogatore: 1`, `air_bike: 1`, `skierg: 1`, `corda: 1`, `parallele: 1`.
- **Ambiente (`environmentRequirements`):** `linear_space: 8`, `elevated_surface: 1`, `wall_target: 1`, `wall_support: 1`.

### 6.2 Anomalie e disallineamenti rilevati

1. **Legacy `EquipmentType` vs token METCON:** `sandbag_clean` e `dball_carry` usano `equipment: 'med_ball'` pur richiedendo `equipmentRequirements: [['sandbag_o_dball']]`; `leg_extension` e `leg_curl` usano `equipment: 'cavi'` per assenza di un token macchina. `metconHardFilter` legge correttamente solo `metconMetadata.equipmentRequirements`.
2. **Corpo libero con attrezzatura non di carico:** `burpees_over_bar` (`equipment: 'corpo libero'`, `loadMode: 'none'`, `eqR: [['bilanciere'], ['manubri']]`), `jump_rope_du` (`eq: 'corpo libero'`, `eqR: [['corda']]`), `dip_parallele` (`eq: 'corpo libero'`, `eqR: [['parallele'], ['anelli']]`). Semanticamente coerenti per l'hard filter, ma possono confondere eventuali UI/report che leggano `variant.equipment`.
3. **Effetto restrittivo di `bodyweightOnly: true` su `loadMode: 'optional'`:** `metconHardFilter.ts:963` controlla rigidamente `metadata.loadMode !== 'none'`. Attivando `bodyweightOnly: true` (anche in `full_gym`), vengono esclusi `dip_parallele`, `muscle_up`, `plank_isometrico`, `trazioni_chinup` e `trazioni_sbarra` (rimangono `26` ammesse in `full_gym`, `emom`, `adv`, di cui `10` cardio).
4. **Cardio bodyweight mancante senza `linear_space`:** `corsa_libera` e `shuttle_run_metcon` richiedono `linear_space`; non esistono esercizi cardio/condizionamento ciclico a corpo libero utilizzabili in spazio ridotto (es. mountain climber, jumping jack, high knees, skater hops, sprawl).
5. **Vincolo `equipment` per `trazioni_*`:** `trazioni_sbarra` e `trazioni_chinup` hanno `defaultUnit: 'kg'`, `loadMode: 'optional'`, `eqR: [['sbarra']]`. Non sono utilizzabili in `home_gym_essential` né in `bodyweight_only`.

---

## 7. Audit completo della lateralità e delle prescrizioni dispari

### 7.1 Stato strutturale della lateralità nel codice

- **Nessun campo di lateralità esiste** in `ExerciseVariant`, `MetconExerciseMetadata`, `MetconMovementItem`, `ResolvedMetconMovementSemanticSnapshot` o `CanonicalCatalogFingerprintEntry` (`metconCandidateAdapter.ts:339-361`).
- **Tassonomia necessaria per valutare correttamente la regola di parità:**
  - **Bilaterale:** entrambi gli arti lavorano insieme o su un unico carico simmetrico (`push_up`, `air_squat`, `thruster_bilanciere`, `kb_swing`). Ripetizioni dispari ammesse.
  - **Composto simmetrico per rep:** ogni singola ripetizione completa include già dx + sx (`man_makers_db`: *"push-up + rematore destro + rematore sinistro + squat clean thruster"*). Ripetizioni dispari ammesse.
  - **Monolaterale / alternato a prescrizione totale (`ripetizioni`):** il numero prescritto è il totale dx + sx. **DEVE essere sempre pari** per dividere simmetricamente il lavoro (es. `10` = `5/lato` valido; `9` o `11` invalido).
  - **Prescrizione per lato:** esplicita solo nelle note testuali di `progressionRule` di alcune schede forza (`"4×12 per lato"`, `"12 passi per gamba"`), **mai** codificata in `MetconMovementItem` / `MetconPrescriptionRange`. Quando il motore METCON genera `"15 rip"` da `[10–20]`, non indica `"per lato"` né garantisce parità!
  - **Unità non-`ripetizioni` (`metri`, `calorie`, `secondi`):** la regola di parità sulle ripetizioni **NON** si applica (`farmer_walk_suitcase` è asimmetrico/unilaterale, ma prescritto in `metri`/`secondi`).

### 7.2 Raggiungibilità di valori dispari nel motore attuale

Su tutte le **60** prescrizioni `ripetizioni` (`eligible` + `conditional`):
- **`60 / 60`** raggiungono almeno un valore dispari tramite `scalePrescriptionForDuration()` (`src/utils/metconCandidateAdapter.ts:199-308`).
- **`35 / 35`** prescrizioni che hanno sia `min` sia `max` **pari** producono comunque valori dispari durante lo scaling (es. `effectiveRatio = 0.5 ± 0.20` in `amrap`, `0.5` in `for_time`, interpolazione continua `15s..120s` in `emom`).
- **`selectDeterministicPrescriptionValue()`** (`src/utils/metconIntervalComposer.ts:325-347`) estrae qualsiasi intero in `[ceil(min), floor(max)]`, quindi in `interval` ogni intero dispari compreso nell'intervallo è raggiungibile.
- **Validatori (`metconValidation.ts`, `metconDomainContracts.ts`, `metconCatalog.ts`, `metconEditorUtils.ts`, `backupService.ts`):** zero controlli di parità e zero controlli di interezza per `repsNum`.

### 7.3 Tabella completa dei casi unilaterali / alternati / ambigui nel catalogo

| Esercizio | ID variante | Lateralità (da nome/note/`progressionRule`) | Prescrizione attuale | Valori dispari possibili | Problema |
|---|---|---|---|---|---|
| Renegade row con manubri | `renegade_row` | **Alternato (totale ambiguo)** — *prog: "4×12 per lato"*, `unit: kg_lato`, `eligible` | `ripetizioni: 8–20` | Scaling: `9, 11, 13, 17, 19` (`amrap`: `12,14,16`; `ft`: `14`; `emomAlt`: `9,11,13,17,19`; `emomAll`: `9,11,13`); `interval`: `9..19` | Anche con estremi pari (`8–20`), EMOM e `interval` emettono dispari. In più `progressionRule` dice `"per lato"` senza metadato strutturato. |
| Renegade row con 2 manubri | `renegade_row_db` | **Alternato (totale ambiguo)** — *note: "alternando le braccia"*, `unit: kg_lato`, `eligible` | `ripetizioni: 8–18` | Scaling: `9, 11, 13, 15, 17` (`amrap`: `11,13,15`; **`ft`: `13`**; `emomAlt`: `9,11,13,15,17`; `emomAll`: `9,11,13`); `interval`: `9..17` | Punto medio di `[8–18]` è **`13` (dispari)**! Quasi tutti gli output reali (`amrap`, `for_time`, `emom`) risultano asimmetrici. |
| Affondi indietro con manubri | `affondi_indietro_manubri` | **Alternato/unilaterale** — *prog: "4×8-10 per lato"*, `unit: kg_lato`, `eligible` | `ripetizioni: 10–20` | Scaling: `11, 13, 15, 17, 19` (`amrap`: `13,15,17`; **`ft`: `15`**; `emomAlt`: `11,13,15,17,19`; `emomAll`: `11,13,15`); `interval`: `11..19` | Punto medio `15` dispari. **Ogni** proposta `amrap` (`13,15,17`) e `for_time` (`15`) è dispari! Ambiguità totale vs per lato. |
| Affondi in camminata con manubri | `camminata_affondi` | **Alternato** — *prog: "12 passi per gamba"*, `unit: kg_lato`, `eligible` | `ripetizioni: 12–24`, `metri: 15–30` | Scaling `rip`: `13, 15, 17, 21, 23` (`amrap`: `16,18,20`; `ft`: `18`; `emomAlt`: `13,15,17,21,23`; `emomAll`: `13,15,17`); `interval`: `13..23` | `emom` e `interval` producono `ripetizioni` dispari. (`metri` escluso dalla regola parità.) |
| Affondi camminati con manubri (Walking lunges) | `walking_lunges_db` | **Alternato** — *prog: "16 passi"*, `unit: kg_lato`, `eligible` | `ripetizioni: 10–24`, `metri: 15–30` | Scaling `rip`: `11, 13, 15, 17, 19, 21, 23` (`amrap`: `14,17,20`; **`ft`: `17`**; `emomAlt`: `11..23`; `emomAll`: `11..19`); `interval`: `11..23` | Punto medio `17` dispari: `for_time` e `amrap` default escono dispari. (`metri` escluso dalla regola.) |
| Affondi a corpo libero | `affondi_corpo_libero` | **Alternato** — *prog: "alternando le gambe"*, `eligible` | `ripetizioni: 12–30` | Scaling: `13, 15, 17, 21, 23, 25` (**`amrap`: `17,21,25`**; **`ft`: `21`**; `emomAlt`: `13..25`; `emomAll`: `13..23`); `interval`: `13..29` | **Tutti e tre** gli output `amrap` (`17,21,25`) e il `for_time` (`21`) sono dispari! |
| Box step-up (salita su box) | `box_step_up` | **Alternato/unilaterale** — salita gamba singola, `eligible` (note non esplicitano alternanza) | `ripetizioni: 10–24` | Scaling: `11, 13, 15, 17, 19, 21, 23` (`amrap`: `14,17,20`; **`ft`: `17`**; `emomAlt`: `11..23`; `emomAll`: `11..19`); `interval`: `11..23` | Punto medio `17` dispari; nessuna indicazione se il conteggio è totale o per gamba. |
| Dumbbell snatch alternato a terra | `db_snatch_alt` | **Alternato** — nome esplicito `"alternato"`, *prog: "cambio mano fluido"*, `eligible` | `ripetizioni: 10–24` | Scaling: `11, 13, 15, 17, 19, 21, 23` (`amrap`: `14,17,20`; **`ft`: `17`**; `emomAlt`: `11..23`; `emomAll`: `11..19`); `interval`: `11..23` | Punto medio `17` dispari su movimento tipicamente alternato dx/sx (es. `16` o `18` richiesti). |
| Kettlebell snatch ad un braccio | `kb_snatch` | **Monolaterale** — nome esplicito `"ad un braccio"`, `conditional` (**raggiungibile!**) | `ripetizioni: 8–20` | Scaling: `9, 11, 13, 17, 19` (`amrap`: `12,14,16`; `ft`: `14`; `emomAlt`: `9,11,13,17,19`; `emomAll`: `9,11,13`); `interval`: `9..19` | Unico `conditional` monolaterale raggiungibile; `emom` e `interval` producono dispari senza indicare split dx/sx. |
| Clean con sacca zavorrata / D-Ball | `sandbag_clean` | **Ambiguo / potenzialmente alternato** — *prog: "da terra alla spalla"*, `eligible` | `ripetizioni: 5–15` (**estremi dispari!**) | Scaling: `5, 7, 9, 11, 13, 15` (`amrap`: `8,10,12`; `ft`: `10`; `emomAlt`: `5..15`; `emomAll`: `5..11`); `interval`: `5..15` | Se eseguito a spalla alternata (standard strongman/METCON), **entrambi gli estremi (`5`, `15`) violano la parità**. Da chiarire esplicitamente in M.1 (spalla alternata vs al petto/simmetrico). |
| Clean & jerk con kettlebell | `kettlebell_clean_jerk` | **Ambiguo** — `eq: kettlebell`, `unit: kg` (non `kg_lato`), nome non specifica `1 KB` o `2 KB`, `eligible` | `ripetizioni: 6–16` | Scaling: `7, 9, 11, 13, 15` (**`amrap`: `9,11,13`**; **`ft`: `11`**; `emomAlt`: `7..15`; `emomAll`: `7..11`); `interval`: `7..15` | Se inteso con singola KB (come suggerisce `unit: kg`), produce **100% dispari** in `amrap` e `for_time`. Da disambiguare in `single_kb` vs `double_kb`. |
| Thruster con kettlebell | `thruster_kettlebell` | **Ambiguo** — `eq: kettlebell`, `unit: kg`, *note: "KB in posizione di front rack"* (singolo braccio o doppio/goblet?), `eligible` | `ripetizioni: 8–16` | Scaling: `9, 11, 13, 15` (`amrap`: `10,12,14`; `ft`: `12`; `emomAlt`: `9..15`; `emomAll`: `9..13`); `interval`: `9..15` | Se eseguito in single-arm front rack, `emom` e `interval` producono dispari. Da disambiguare (goblet bilaterale vs single-arm vs double-KB). |
| Man makers completi con 2 manubri | `man_makers_db` | **Composto simmetrico per rep** — *prog: "push-up + rematore dx + rematore sx + squat clean thruster"*, `eligible` | `ripetizioni: 4–10` | Scaling: `5, 7, 9` (`ft`: `7`) | **Non violazione**: ogni rep contiene già dx + sx, quindi valori dispari (`5`, `7`, `9`) sono simmetrici. **Documentato per evitare falsi positivi.** |
| Suitcase carry (Farmer walk a 1 braccio) | `farmer_walk_suitcase` | **Monolaterale/asimmetrico** — *note: "carico asimmetrico"*, *prog: "4×40m alternando le braccia"*, `eligible` | `metri: 20–60`, `secondi: 20–60` | Non applicabile (`metri`/`secondi`, no `ripetizioni`) | **Non violazione numerica**: nessuna prescrizione in `ripetizioni`. Manca però metadato di lateralità per suggerire lo split sx/dx nella UI/note. |
| Rematore singolo con manubrio su panca | `rematore_manubrio_1b` | **Monolaterale** — *prog: "4×12 per lato"*, `not_eligible` | `[]` | Nessuno (`not_eligible`) | Attualmente fuori dal motore METCON; se mai reso eleggibile dovrà essere marcato `unilateral_total` o `per_side` con parità obbligatoria. |
| Affondi bulgari con manubri | `affondi_bulgari` | **Monolaterale** — *prog: "4×10 per lato"*, `not_eligible` | `[]` | Nessuno (`not_eligible`) | Attualmente fuori dal motore METCON; richiederà metadato di lateralità se promosso. |
| Pallof press ai cavi / elastico | `pallof_press` | **Anti-rotazione asimmetrico** — *note: "trazione laterale"*, `not_eligible` | `[]` | Nessuno (`not_eligible`) | Attualmente fuori dal motore METCON; richiederà classificazione `unilateral_total` / `per_side` se promosso. |
| Calf raise con manubri | `calf_raise_manubri` | **Opzionalmente monolaterale** — *note: "In piedi, a una gamba"*, `not_eligible` | `[]` | Nessuno (`not_eligible`) | Fuori dal motore METCON; nota mista bilaterale/unilaterale. |

---

## 8. Problemi di scaling e validazione

1. **Assenza di snap/vincolo di parità nello scaling (`metconCandidateAdapter.ts:275-301`):** solo `metri` con `max - min >= 100` applica arrotondamento a multipli di `25`. Tutte le `ripetizioni` usano `Math.round(raw)` generico.
2. **Rounding/clamping di estremi decimali o dispari:** se un range futuro avesse estremi non pari o non interi per un esercizio unilaterale, `if (availableSec <= EMOM_SCALING_MIN_WINDOW_SEC || ratio === 0) return range.min;` (`metconCandidateAdapter.ts:270-272`) e il fallback di `selectDeterministicPrescriptionValue()` (`metconIntervalComposer.ts:346`) restituiscono direttamente `range.min` senza validazione di parità.
3. **Decoupling di `for_time` da durata e intensità (`metconCandidateAdapter.ts:291-295`):** `for_time` usa sempre `baseRatio = 0.5` fisso (l'intensità modula solo `targetRounds`), fissando in modo rigido alcuni esercizi alternati esattamente sul punto medio dispari (`13`, `15`, `17`, `21`).
4. **Campionamento uniforme non vincolato in `interval` (`metconIntervalComposer.ts:338-344`):** `intMin + Math.floor(rng() * span)` può scegliere qualsiasi intero dispari; non filtra i candidati pari.
5. **Validazioni senza controllo di interezza né parità:**
   - `validateMovementItem()` (`src/utils/metconValidation.ts:131-142`): accetta `repsNum = 15` e persino `10.5`!
   - `metconDomainContracts.ts:280-283`: stesso controllo `isPositiveFinite(mov.repsNum)`.
   - `isValidMetconPrescriptionRange()` (`src/utils/metconCatalog.ts:203-228`): accetta `min = 5`, `max = 15` e anche `min = 5.5` per `ripetizioni`.
   - `getMovementCoherenceWarning()` (`src/components/metconWorkspace/metconEditorUtils.ts:745-783`): segnala solo mismatch tra `repsOrDist` e `repsNum`, mai un valore dispari su variante unilaterale/alternata.
   - `validateMetconMovements()` (`src/utils/backupService.ts:733-784`): non valida `repsNum` né parità (corretto mantenere permissivo sui backup legacy, evitando di invalidare lo storico esistente!).
6. **Blocco `allowedFormats` su `interval` (`metconHardFilter.ts:936, 946` e `metconCatalog.ts:115-122`):** impedisce strutturalmente a qualsiasi variante con restrizioni di formato di abilitare `interval`.

---

## 9. Proposta prioritaria di ampliamento catalogo (`P0` / `P1` / `P2`)

> **Nota di perimetro:** nessun esercizio è stato aggiunto in questa fase. La tabella è una proposta ordinata per colmare le lacune emerse in §§3, 5 e 6, mantenendo piena compatibilità con token attrezzatura/ambiente e formati esistenti.

### Priorità `P0` — Copertura minima critica (`bodyweight_only`, `core_stability`, `cardio` senza attrezzi, `pull_horizontal`/`push_vertical`)

| Nome italiano | Nome inglese | Pattern prim. / sec. | Attrezzatura / Ambiente | Lateralità | Unità e range proposto | Protocolli | Profili | Restrizioni | `redundancyGroup` | Razionale |
|---|---|---|---|---|---|---|---|---|---|---|
| Scalatori veloci (Mountain climber) | Mountain climber | `locomotion` / `core_stability`, `core_dynamic` | `[]` / `[]` (`loadMode: 'none'`) | `alternating_total` | `ripetizioni: 16–40` (solo pari), `secondi: 20–60` | `amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `interval` | `aerobic_endurance`, `glycolytic`, `work_capacity`, `general` | Nessuna | `mountain_climber` | Colma l'assenza di cardio/locomozione ciclica in `bodyweight_only` e `home_gym_essential` senza richiedere `linear_space`. |
| Jumping jack | Jumping jack | `cyclic_cardio` / `locomotion` | `[]` / `[]` (`loadMode: 'none'`) | `bilateral` | `ripetizioni: 20–60`, `secondi: 20–90` | Tutti (incluso `interval`) | `aerobic_endurance`, `general`, `work_capacity` | `high_impact_excluded_post_fatigue` | `jumping_jack` | Primo vero `cyclic_cardio` bodyweight accessibile a `beginner` senza attrezzatura né spazio lineare. |
| Hollow body hold | Hollow hold | `core_stability` / — | `[]` / `[]` (`loadMode: 'none'`) | `bilateral` | `secondi: 20–60` | `emom`, `tabata`, `rounds_cap`, `interval` | `muscular_endurance`, `general`, `work_capacity` | `specific_formats_only` | `hollow_core` | Colma il vuoto di `core_stability` (`0` `eligible` oggi) ed è compatibile con `bodyweightOnly: true`. |
| Plank laterale alternato / Side plank | Side plank hold | `core_stability` / — | `[]` / `[]` (`loadMode: 'none'`) | `unilateral_total` (o `per_side` in `secondi` espliciti) | `secondi: 20–60` | `emom`, `tabata`, `interval` | `muscular_endurance`, `general` | `specific_formats_only` | `side_plank` | Rafforza stabilità laterale in `core_stability`; non soggetto a regola parità `ripetizioni` perché prescritto in `secondi`. |
| Pike push-up | Pike push-up | `push_vertical` / `push_horizontal`, `core_stability` | `[]` / `[]` (`loadMode: 'none'`) | `bilateral` | `ripetizioni: 6–16` | `amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `interval` | `muscular_endurance`, `work_capacity`, `general` | `technical_skill_required` (`intermediate`+) | `pike_pushup` | Unica spinta verticale `eligible` a corpo libero; sblocca `push_vertical` in `bodyweight_only`. |
| Sprawl (Burpee senza piegamento) | Sprawl / No-pushup burpee | `locomotion` / `hinge`, `core_stability` | `[]` / `[]` (`loadMode: 'none'`) | `bilateral` | `ripetizioni: 8–20` | Tutti (incluso `interval`) | `aerobic_power`, `glycolytic`, `work_capacity`, `general` | `high_impact_excluded_post_fatigue` | `sprawl` | Opzione cardio/metabolica ad alta cadenza a corpo libero con minore fatica di spinta rispetto ai burpees classici. |

### Priorità `P1` — Riequilibrio `home_gym_essential` e `full_gym` (`hinge`, `pull_horizontal`, `push_vertical`, `cardio` low-impact)

| Nome italiano | Nome inglese | Pattern prim. / sec. | Attrezzatura / Ambiente | Lateralità | Unità e range proposto | Protocolli | Profili | Restrizioni | `redundancyGroup` | Razionale |
|---|---|---|---|---|---|---|---|---|---|---|
| High knees (Corsa sul posto) | High knees | `cyclic_cardio` / `locomotion` | `[]` / `[]` (`loadMode: 'none'`) | `alternating_total` | `ripetizioni: 20–50` (solo pari), `secondi: 20–60` | Tutti (incluso `interval`) | `aerobic_power`, `glycolytic`, `alactic_power`, `general` | `high_impact_excluded_post_fatigue` | `high_knees` | Aumenta scelta cardio in `bodyweight_only` e `interval` per tutti i livelli. |
| Bear crawl | Bear crawl | `locomotion` / `core_stability`, `push_horizontal` | `[]` / `['linear_space']` (`loadMode: 'none'`) | `bilateral` | `metri: 10–30`, `secondi: 20–45` | `amrap`, `for_time`, `rounds_cap`, `emom`, `interval` | `work_capacity`, `muscular_endurance`, `general` | Nessuna | `bear_crawl` | Locomozione quadrupedica a basso impatto articolare per contesto post-fatica. |
| Rematore singolo alternato con manubrio in piedi | Bent-over DB row (alternating) | `pull_horizontal` / `hinge`, `core_stability` | `['manubri']` / `[]` (`loadMode: 'required'`) | `alternating_total` | `ripetizioni: 10–20` (solo pari) | `amrap`, `for_time`, `rounds_cap`, `emom`, `interval` | `muscular_endurance`, `mixed_modal`, `general` | Nessuna | `db_bent_over_row` | Raddoppia la varietà reale di `pull_horizontal` in `home_gym_essential` senza duplicare `renegade_row`. |
| Gorilla row con 2 kettlebell | KB Gorilla row | `pull_horizontal` / `hinge`, `core_stability` | `['kettlebell']` / `[]` (`loadMode: 'required'`) | `alternating_total` | `ripetizioni: 10–20` (solo pari) | `amrap`, `for_time`, `rounds_cap`, `emom`, `interval` | `muscular_endurance`, `mixed_modal`, `work_capacity` | Nessuna | `gorilla_row` | Alternativa `pull_horizontal` specifica KB (oggi mancano tirate KB). |
| Clean & Press alternato con manubrio | Single-DB alternating clean & press | `ballistic_power` / `push_vertical`, `hinge` | `['manubri']` / `[]` (`loadMode: 'required'`) | `alternating_total` | `ripetizioni: 8–18` (solo pari) | `amrap`, `for_time`, `rounds_cap`, `emom`, `interval` | `mixed_modal`, `glycolytic`, `work_capacity` | Nessuna | `db_clean_press` | Aggiunge opzione `ballistic_power`/`push_vertical` accessibile in `home_gym_essential`. |
| Kettlebell deadlift (Doppio o singolo pesante) | KB sumodeadlift / KB deadlift | `hinge` / `core_stability`, `squat` | `['kettlebell']` / `[]` (`loadMode: 'required'`) | `bilateral` | `ripetizioni: 8–18` | `amrap`, `for_time`, `rounds_cap`, `emom`, `interval` | `muscular_endurance`, `mixed_modal`, `general` | Nessuna | `kb_deadlift` | Unico `hinge` non balistico `eligible` (oggi solo `kb_swing`/`kb_swing_usa` sono `eligible`). |
| Russian twist (con/senza palla) | Russian twist | `core_dynamic` / `core_stability` | `[]` / `[]` (`loadMode: 'optional'`) | `alternating_total` | `ripetizioni: 16–36` (solo pari) | `amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `interval` | `muscular_endurance`, `general` | Nessuna | `russian_twist` | Aggiunge rotazione del core dinamico a terra (`0` varianti rotazionali `eligible`). |
| Jump squat | Air jump squat | `squat` / `ballistic_power` | `[]` / `[]` (`loadMode: 'none'`) | `bilateral` | `ripetizioni: 8–18` | `amrap`, `for_time`, `rounds_cap`, `emom`, `tabata`, `interval` | `alactic_power`, `glycolytic`, `work_capacity` | `high_impact_excluded_post_fatigue` | `jump_squat` | Espressione pliometrica a corpo libero utile per profili `alactic_power` e `interval`. |

### Priorità `P2` — Varietà avanzata e low-impact specialistica

| Nome italiano | Nome inglese | Pattern prim. / sec. | Attrezzatura / Ambiente | Lateralità | Unità e range proposto | Protocolli | Profili | Restrizioni | `redundancyGroup` | Razionale |
|---|---|---|---|---|---|---|---|---|---|---|
| Skater jump (Salti laterali) | Lateral skater hops | `locomotion` / `lunge`, `core_stability` | `[]` / `[]` (`loadMode: 'none'`) | `alternating_total` | `ripetizioni: 12–24` (solo pari), `secondi: 20–45` | `emom`, `tabata`, `interval`, `amrap` | `aerobic_power`, `alactic_power`, `general` | `high_impact_excluded_post_fatigue` | `skater_hop` | Introduce lavoro sul piano frontale in corpo libero. |
| Overhead carry (Camminata braccia alte) | Double/Single overhead carry | `carry` / `core_stability`, `push_vertical` | `['kettlebell']` o `['manubri']` / `['linear_space']` (`loadMode: 'required'`) | `bilateral` (o `unilateral_total` se 1 mano) | `metri: 20–50`, `secondi: 20–45` | `amrap`, `for_time`, `rounds_cap`, `emom`, `interval` | `work_capacity`, `muscular_endurance`, `mixed_modal` | `technical_skill_required` | `overhead_carry` | Completa la triade dei carry (`farmer`, `rack`, `overhead`). |
| Ring row | Ring row | `pull_horizontal` / `core_stability` | `['anelli']` / `[]` (`loadMode: 'none'`) | `bilateral` | `ripetizioni: 8–20` | `amrap`, `for_time`, `rounds_cap`, `emom`, `interval` | `muscular_endurance`, `general`, `work_capacity` | Nessuna | `inverted_row` | Oggi `anelli` compare solo in `dip_parallele` e `muscle_up` (bloccato); utile anche per scaling trazioni. |
| Broad jump (Salto in lungo da fermo) | Standing broad jump | `ballistic_power` / `locomotion`, `hinge` | `[]` / `['linear_space']` (`loadMode: 'none'`) | `bilateral` | `ripetizioni: 6–14` | `emom`, `interval`, `for_time`, `rounds_cap` | `alactic_power`, `work_capacity` | `high_impact_excluded_post_fatigue` | `broad_jump` | Potenza orizzontale bodyweight senza attrezzatura. |
| Sled push (se token aggiunto) | Sled push | `locomotion` / `squat`, `core_stability` | Nuovo token `sled` / `['linear_space']` | `bilateral` | `metri: 15–50`, `secondi: 20–60` | Tutti | `alactic_power`, `glycolytic`, `work_capacity` | Richiede estensione token attrezzatura | `sled_push` | Da valutare solo in fase successiva insieme a eventuale estensione `MetconEquipmentToken`. |

---

## 10. Architettura consigliata per la regola centralizzata di lateralità

### 10.1 Modello dati minimo e retrocompatibile (`src/types/workout.ts` + `src/utils/metconCatalog.ts`)

Introdurre un campo opzionale esplicito in `MetconExerciseMetadata`:

```ts
export type MetconMovementLaterality =
  | 'bilateral'
  | 'unilateral_total'
  | 'alternating_total'
  | 'per_side';
```

- `'bilateral'` (default implicito se assente **solo per retrocompatibilità legacy**, oppure esplicito su tutte le `73` varianti built-in): nessuna restrizione di parità.
- `'unilateral_total'` e `'alternating_total'`: la prescrizione numerica in `ripetizioni` è il **totale dx + sx** → **obbligatoriamente intero pari `>= 2`**.
- `'per_side'`: riserva esplicita futura se si vorrà prescrivere `"per lato"` (fuori scope di questa fase; **non** applicare forzature finché il contratto UI/execution non distingue `repsPerSide` da `repsNum` totale).
- Unità escluse sempre: `metri`, `calorie`, `secondi` **non** vengono mai toccate dalla regola di parità.

### 10.2 Unico punto di verità puro (`src/utils/metconCatalog.ts`)

Definire 3 helper puri senza side-effect:

1. `requiresEvenRepCount(laterality?: MetconMovementLaterality, unit?: MetconPrescriptionUnit): boolean`
   - Ritorna `true` **solo** se `unit === 'ripetizioni'` AND `(laterality === 'unilateral_total' || laterality === 'alternating_total')`.
2. `snapToNearestEvenInBounds(value: number, min: number, max: number): number | null`
   - Cerca gli interi pari compresi in `[Math.ceil(min), Math.floor(max)]`.
   - Se l'intervallo non contiene alcun intero pari (es. `[5, 5]`), ritorna `null` (**fail-closed**, mai inventare un valore fuori range).
   - Se `value` è già pari e dentro i bounds, lo mantiene invariato; altrimenti sceglie l'intero pari più vicino dentro i bounds (tie-break deterministico: verso il basso oppure verso l'alto, documentato e testato).
3. `isPrescriptionParityValid(unit, value, laterality): boolean`
   - Ritorna `true` se non richiede parità, oppure se `Number.isInteger(value) && value >= 2 && value % 2 === 0`.

### 10.3 Punti di applicazione coerenti nell'intera pipeline

| Livello | File | Comportamento richiesto |
|---|---|---|
| **Catalogo & validazione metadati** | `src/utils/metconCatalog.ts` | Estendere `validateMetconExerciseMetadata`: se `requiresEvenRepCount(...)`, verificare che il range `ripetizioni` contenga almeno un intero pari (idealmente entrambi gli estremi pari e interi). |
| **Scaling (AMRAP / For Time / EMOM)** | `src/utils/metconCandidateAdapter.ts` (`scalePrescriptionForDuration`) | Aggiungere parametro opzionale `{ laterality }` (retrocompatibile). Se `requiresEvenRepCount`, passare **sempre** il risultato (compreso il caso `range.min === range.max` e `availableSec <= 15s`) attraverso `snapToNearestEvenInBounds(...)`; ritornare `null` se impossibile. |
| **Interval Composer** | `src/utils/metconIntervalComposer.ts` (`selectDeterministicPrescriptionValue`) | Se `requiresEvenRepCount`, costruire il dominio discreto dei soli **interi pari** in `[ceil(min), floor(max)]` e campionare con `rng()` solo su quel dominio; ritornare `null` se vuoto. |
| **Validazione generatore** | `src/utils/metconValidation.ts` (`validateMovementItem`) | Ricevendo la mappa varianti/snapshot, controllare `Number.isInteger(mov.repsNum)` e `isPrescriptionParityValid(...)`. In caso di errore, scartare la proposta con diagnostica esplicita. |
| **Editor manuale** | `src/components/metconWorkspace/metconEditorUtils.ts` (`getMovementCoherenceWarning` / validazione) | Segnalare warning esplicito (o vincolo confermabile) se l'utente inserisce un numero dispari su una variante `unilateral_total` / `alternating_total` in `ripetizioni`, senza bloccare né alterare movimenti custom o legacy senza metadati. |
| **Snapshot semantico & fingerprint** | `src/utils/metconSemanticSnapshot.ts`, `src/utils/metconCandidateAdapter.ts` | Includere opzionalmente `laterality` nel fingerprint catalogo (per invalidare la cache quando cambia) e decidere se aggiungerlo allo snapshot opzionale in `formulaVersion: 1` (campo opzionale retrocompatibile) oppure `formulaVersion: 2`. |
| **Persistenza / backup** | `src/utils/backupService.ts` | **NON** rigettare backup storici con `repsNum` dispari (retrocompatibilità obbligatoria). Al massimo warning non bloccante se in futuro esplicitamente richiesto. |

---

## 11. Rischi e dipendenze

1. **Disambiguazione prodotto necessaria prima di M.1 (`sandbag_clean`, `kettlebell_clean_jerk`, `thruster_kettlebell`):** senza conferma sulla tecnica canonica (spalla alternata vs simmetrico; 1 KB vs 2 KB), il rischio è classificare male la lateralità e produrre falsi positivi/negativi.
2. **Retrocompatibilità `catalogFingerprint` e snapshot storici:** aggiungere `laterality` a `CanonicalCatalogFingerprintEntry` (`metconCandidateAdapter.ts:339-361`) cambia l'hash di catalogo; va verificato l'impatto sui test deterministici/snapshot (`metconGeneratorDeterminism.test.ts`, `metconSemanticSnapshot.test.tsx`).
3. **Impatto su `interval` (`metconHardFilter.ts:936, 946` e `LegacyMetconProtocolType`):** estendere `allowedFormats` per supportare `'interval'` tocca il contratto serializzato di `MetconExerciseMetadata` e i validator in `metconCatalog.ts`, `metconSemanticSnapshot.ts` e `backupService.ts`. Da gestire come sottofase isolata con test dedicati.
4. **Rischio di ridurre i pool ammissibili se si restringono i range senza `snapToNearestEvenInBounds`:** un eventuale filtro rigido sui range senza snapping porterebbe a `null` su `emom`/`interval` per varianti con estremi dispari come `sandbag_clean [5–15]` (una volta fissato a `[6–14]` o `[6–16]`).
5. **Bilanciamento test esistenti (`49` file):** `metconCandidateAdapter.test.ts:149-161` e `metconProtocolTimingP0.test.ts` testano `scalePrescriptionForDuration` con `10–20` aspettandosi `13`, `15`, `17` **senza** passare `laterality`. Mantenere il parametro `laterality` opzionale (default `bilateral`) preserva al 100% i test esistenti non unilaterali, mentre vanno aggiunti test dedicati per il caso unilaterale.
6. **Non alterare benchmark/WOD predefiniti e limiti approvati:** nessuna modifica ai 64 WOD predefiniti, né ai tetti approvati (`max 6 movimenti`, `35 min senza storico`, `Pareto 5D`, `64` tentativi di validazione, `2400` tuple, nessuna prescrizione diretta in `kg`).

---

## 12. Roadmap di implementazione suddivisa in sottofasi

| Sottofase | Obiettivo | Perimetro | Criterio di uscita |
|---|---|---|---|
| **METCON-CATALOG-1A** | **Regola centralizzata di lateralità e parità** | Tipi `MetconMovementLaterality`, helper puri in `metconCatalog.ts`, classificazione `laterality` sulle varianti built-in esistenti (previa conferma sui 3 casi ambigui), correzione `sandbag_clean` (`[5–15]` → range pari se confermato alternato), snapping in `scalePrescriptionForDuration` e `intervalComposer`, validazione in `metconValidation.ts` e warning in `metconEditorUtils.ts`. | 0 valori dispari raggiungibili su tutte le varianti unilaterali/alternati in `amrap`/`for_time`/`emom`/`interval`; bilaterali e `metri`/`calorie`/`secondi` invariati; backup legacy invariato; test unitari e property-based verdi. |
| **METCON-CATALOG-1B** | **Sblocco `interval` e revisione `allowedFormats` / `bodyweightOnly`** | Allineamento supporto `'interval'` in `allowedFormats` (con retrocompatibilità schema/snapshot) e revisione delle 14 varianti `eligible` bloccate in `interval`. Valutazione puntuale di `loadMode: 'optional'` con `bodyweightOnly` (solo se confermato dal committente). | Pool `full_gym` in `interval` include correttamente vogatore, skierg, tapis, air runner, corsa, carry e funzionali compatibili. |
| **METCON-CATALOG-1C** | **Ampliamento catalogo `P0` e `P1` (+ pulizia ridondanze)** | Aggiunta dei `6` esercizi `P0` e degli `8` esercizi `P1` (con `laterality` nativa e range pari dove richiesto); revisione `redundancyGroup` mancanti (es. `burpees`, `push_up`, `trazioni`, `hanging core`). | `bodyweight_only` >= `12` varianti con almeno `2` cardio senza `linear_space`, `core_stability >= 2`, `push_vertical >= 1` bodyweight. |
| **METCON-CATALOG-1D** | **Revisione restrizioni `conditional` (opzionale)** | Valutazione se introdurre segnali di contesto o separare `low_fatigue_context` / `heavy_barbell_cycling` in modo controllato per rendere raggiungibili parte delle 11 varianti bloccate (es. `stacco_manubri`, `push_press_bilanciere`). | Decisione esplicita documentata + test di non-regressione su sicurezza e contesto. |
| **METCON-CATALOG-2** | **Ampliamento catalogo `P2` e verifica end-to-end** | Eventuali varianti `P2` (inclusa decisione su eventuale nuovo token `sled`), verifica regressione completa, UX workspace, persistenza PWA e build finale. | Suite completa verde, 0 errori TS/lint, invarianti rispettati. |

---

## 13. Elenco dei file che dovrebbero essere modificati nelle successive fasi

*(Nessuno di questi file è stato modificato in `METCON-CATALOG-0`.)*

- **Tipi e contratti:**
  - `src/types/workout.ts` (`MetconMovementLaterality`, `MetconExerciseMetadata.laterality`, eventuale estensione `allowedFormats` per `interval`)
  - `src/utils/metconDomainContracts.ts` (validazione opzionale interezza/parità)
- **Catalogo e tassonomia:**
  - `src/data/defaultVariants.ts` (metadati `laterality`, correzione range dispari unilaterali, revisione `redundancyGroup`, nuovi esercizi `P0`/`P1`/`P2`)
  - `src/utils/metconCatalog.ts` (`requiresEvenRepCount`, `snapToNearestEvenInBounds`, `isPrescriptionParityValid`, validazione `metconMetadata`)
- **Motore, filtri e composizione:**
  - `src/utils/metconHardFilter.ts` (sblocco `allowedFormats` per `interval`; eventuale gestione `loadMode: 'optional'` in `bodyweightOnly` previa decisione)
  - `src/utils/metconCandidateAdapter.ts` (`scalePrescriptionForDuration` con `laterality`, `CanonicalCatalogFingerprintEntry`)
  - `src/utils/metconIntervalComposer.ts` (`selectDeterministicPrescriptionValue` con filtro soli interi pari)
  - `src/utils/metconGenerator.ts` (passaggio `laterality` a scaling e validazione)
  - `src/utils/metconValidation.ts` (`validateMovementItem` con controllo interezza e parità)
- **UI editor e snapshot:**
  - `src/components/metconWorkspace/metconEditorUtils.ts` (`getMovementCoherenceWarning` per parità unilaterale)
  - `src/components/metconWorkspace/MetconEditorPanel.tsx` (eventuale visualizzazione warning)
  - `src/utils/metconSemanticSnapshot.ts` (solo se deciso di includere `laterality` nello snapshot / supportare `'interval'` in `VALID_ALLOWED_FORMATS`)
  - `src/utils/backupService.ts` (solo per accettare `'interval'` in `allowedFormats` snapshot se esteso; mantenere piena retrocompatibilità sui backup con `repsNum` dispari)
- **Test:**
  - Nuovi test dedicati `src/tests/metconLateralityParity.test.ts` (verifica esaustiva di tutte le varianti × tutti i formati/intensità/finestre EMOM/`interval`)
  - Eventuali aggiornamenti mirati a `src/tests/metconHardFilter.test.ts`, `src/tests/metconCatalogIntegration.test.tsx`, `src/tests/metconIntervalComposer.test.ts`, `src/tests/metconWorkspaceEditor.test.tsx`, `src/tests/metconSemanticSnapshot.test.tsx`.

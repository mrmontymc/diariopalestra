# METCON-CATALOG-0-R1 — Catalog Decisions Validation & Implementation Blueprint

**Data:** 2026-12-31  
**Workspace:** `/app/applet` (`diariopalestra`)  
**Modalità:** STRICT READ-ONLY — ARCHITECTURAL REVIEW  
**Documento di riferimento revisionato:** `docs/audit/METCON-CATALOG-0-exercise-catalog-and-prescription-audit.md` (non modificato)  
**Baseline verificata:** `METCON_GENERATOR_RULES_VERSION = '2.3.0'` · `BACKUP_SCHEMA_VERSION = 2` · `formulaVersion = 1` (Snapshot S1-R) · `101` varianti in `INITIAL_EXERCISE_VARIANTS` · `5` profili `ConditioningProfileId`

Legenda di tracciabilità usata in tutto il documento:
- **[EV]** *Evidenza verificata* direttamente nel codice corrente del repository.
- **[RT]** *Raccomandazione tecnica* proposta in questa revisione.
- **[DA]** *Decisione già approvata* dai vincoli D1–D5 e dagli invarianti esistenti.
- **[OA]** *Decisione ancora aperta* che richiede approvazione esplicita del committente prima di `CATALOG-1A` / `1B` / `1C`.

---

## 1. Executive Summary

La revisione critica di `METCON-CATALOG-0` conferma la gravità dei due problemi strutturali principali (assenza di lateralità / produzione di ripetizioni dispari su movimenti unilaterali/alternati e blocco strutturale di `interval`), ma **individua 6 correzioni architetturali e fattuali sostanziali** rispetto al report originale:

1. **Profili inesistenti nella proposta P0/P1/P2 [EV].** Il report originale cita 7 etichette non presenti nel codice (`glycolytic`, `work_capacity`, `general`, `muscular_endurance`, `mixed_modal`, `aerobic_power`, `alactic_power`). Il motore definisce esattamente **5 profili** (`ConditioningProfileId`, `src/types/metconEngine.ts:39-44`): `aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, `low_impact_aerobic`.
2. **Mappa incompleta del blocco `INTERVAL` e rischio di corruzione di Snapshot S1-R `formulaVersion: 1` [EV].** Oltre a `metconHardFilter.ts:936,946`, anche `metconCatalog.ts:753` (`isVariantMetconAutoEligible`) blocca `interval`. Soprattutto, `metconIntervalComposer.ts:275-309` (`DD-R5.2-02`) si aspetta **già** `'interval'` dentro `candidate.allowedFormats`, mentre `src/types/workout.ts:346-360` (D6) vincola `MetconExerciseMetadata.allowedFormats` e `ResolvedMetconMovementSemanticSnapshot.allowedFormats` (`metconSemanticSnapshot.ts:76,176-179,368`) alla union legacy a 6 valori (`LegacyMetconProtocolType`). Inserire `'interval'` direttamente in `metadata.allowedFormats` **senza separare la proiezione S1-R `formulaVersion: 1`** romperebbe la validazione degli snapshot!
3. **Citazione inesatta per `sandbag_clean` [EV].** Nel report originale era stata attribuita la parola *"alternata"*. Nel codice (`src/data/defaultVariants.ts:1759+`), `notes` recita *"Schiena neutra, abbraccia il carico e usa l'estensione violenta delle anche."* e `progressionRule` *"Solleva carichi instabili da terra alla spalla (20-40 kg)."* — la parola *"alternata"* **non compare**.
4. **Il modello di lateralità a 4 valori proposto è insufficiente e rischioso [RT].** `per_side` non può essere introdotto senza ridefinire `MetconMovementItem.repsNum` in UI, execution, log e backup. Mancano invece gli stati espliciti per **movimenti composti simmetrici per ripetizione** (`man_makers_db`) e per **varianti ambigue / non ancora classificate** (necessarie per rispettare **D2** senza default silenzioso a `bilateral`).
5. **Dipendenze omesse dal report originale [EV].** Vanno aggiornati in `CATALOG-1A` anche `src/utils/metconSpaceGenerator.ts:306-320,347-391` (`KNOWN_METADATA_KEYS`, `areMetadataEquivalent`), `src/components/metconWorkspace/MetconEditorMovementRow.tsx:53` (chiamante reale di `getMovementCoherenceWarning`), e l'ordine di costruzione di `variantById` nel ramo legacy di `src/utils/metconValidation.ts` (riga `1518` sta *dopo* riga `1398`). In `CATALOG-1B` vanno aggiornati anche `metconHardFilter.test.ts:1628-1634`, `metconCandidateAdapter.test.ts:907-921` e `metconIntervalPipeline.test.ts:577`.
6. **Correzione di classificazione su P0/P1/P2 [RT].** Vanno riviste/respinte le etichette improprie (`jumping_jack` e `high_knees` non sono cardio ergometrico low-impact; `russian_twist` con `loadMode: 'optional'` verrebbe bloccato da `bodyweightOnly: true`; `hollow_body_hold` e `side_plank_hold` con `specific_formats_only` devono esplicitare compatibilità `interval`; `bear_crawl` richiede `linear_space`, assente in `bodyweight_only` e `home_gym_essential`; `sled_push` richiede un nuovo token attrezzatura fuori scope).

---

## 2. Verifica delle evidenze originali

| Affermazione in `METCON-CATALOG-0` | Stato verifica su codice | Dettaglio / Correzione |
|---|---|---|
| `101` varianti, `0` errori `validateMetconExerciseMetadata` | **[EV] Confermata** | Verificato via `INITIAL_EXERCISE_VARIANTS` (`57` eligible, `16` conditional, `28` not_eligible). |
| `60/60` prescrizioni `ripetizioni` raggiungono dispari con scaling (`35/35` con estremi pari) | **[EV] Confermata** | Verificato su `scalePrescriptionForDuration()` (`metconCandidateAdapter.ts:199-308`). |
| `interval` usa campionamento uniforme intero in `[ceil(min), floor(max)]` | **[EV] Confermata** | `selectDeterministicPrescriptionValue()` (`metconIntervalComposer.ts:325-347`, invocata a riga `1031`). |
| `validateMovementItem` e `metconDomainContracts` controllano solo `> 0` finito | **[EV] Confermata** | `metconValidation.ts:131-142` e `metconDomainContracts.ts:279-284`. |
| `14` varianti `eligible` bloccate in `interval` per `allowedFormats` | **[EV] Confermata, causa incompleta** | Oltre a `metconHardFilter.ts:936,946`, blocca anche `metconCatalog.ts:753`; `metconIntervalComposer.ts:275-309` invece richiede già `'interval'` esplicito in `allowedFormats` (`DD-R5.2-02`). |
| `11/16` varianti `conditional` irraggiungibili anche con `allowConditional: true` | **[EV] Confermata** | `metconHardFilter.ts:988-1002` + `metconConstraintBuilder.ts:435-455` (`low_fatigue_context`, `heavy_barbell_cycling`, `machine_or_rack_setup`, `isolation_non_metcon`). |
| `bodyweightOnly: true` esclude `loadMode: 'optional'` (`trazioni_*`, `dip_parallele`, `plank_isometrico`, `muscle_up`) | **[EV] Confermata** | Scelta esplicita **Decision 3.3** in `metconHardFilter.ts:962-965` e `800-808`. Non va modificata di nascosto in `CATALOG-1B`. |
| `sandbag_clean` descritto come *"da terra a spalla alternata"* | **[EV] Inesatta — corretta** | Il codice non contiene *"alternata"*: `notes` = *"abbraccia il carico..."*, `progressionRule` = *"Solleva carichi instabili da terra alla spalla (20-40 kg)."* (`defaultVariants.ts:1759+`). |
| Profili P0/P1/P2 (`glycolytic`, `work_capacity`, `general`, ecc.) | **[EV] Inesatta — corretta** | I soli 5 profili reali sono `aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, `low_impact_aerobic` (`src/types/metconEngine.ts:39-44`, `src/utils/metconProfiles.ts:225-359`). |
| `getMovementCoherenceWarning` usato in `MetconEditorPanel.tsx` | **[EV] Imprecisa — corretta** | Chiamato in `src/components/metconWorkspace/MetconEditorMovementRow.tsx:53` (definito in `metconEditorUtils.ts:745`). |
| Elenco file impattati da `laterality` completo | **[EV] Incompleta — corretta** | Omessi `src/utils/metconSpaceGenerator.ts` (`KNOWN_METADATA_KEYS`, `areMetadataEquivalent`), `src/utils/metconValidation.ts:1518` (ordine `variantById` nel ramo legacy) e `src/components/metconWorkspace/MetconEditorMovementRow.tsx`. |
| `CATALOG-1B` può includere revisione `loadMode: 'optional'` in `bodyweightOnly` | **[RT] Incoerente con isolamento** | `Decision 3.3` è una decisione di prodotto distinta dal blocco `allowedFormats` di `INTERVAL`: va separata. |

---

## 3. Valutazione del modello di lateralità

### 3.1 Critica alla proposta originale (`bilateral | unilateral_total | alternating_total | per_side`)

| Aspetto | Esito verifica | Motivazione |
|---|---|---|
| Copertura di esercizi bilaterali | Parziale | Non distingue `bilateral` simultaneo (`air_squat`) da **composto simmetrico per rep** (`man_makers_db`, dove 1 rep = push-up + row dx + row sx + thruster). Un revisore futuro rischierebbe di riclassificare `man_makers_db` come alternato. |
| Copertura di `unilateral_total` vs `alternating_total` | **[RT] Valida** | Biomeccanicamente utili: entrambi impongono parità se prescritti in `ripetizioni` come totale dx+sx, ma restano distinguibili per future note esecutive (es. `kb_snatch` monolaterale a blocchi vs `db_snatch_alt` alternato rep-by-rep). |
| Introduzione di `per_side` oggi | **[RT] Da respingere in `CATALOG-1A`** | `MetconMovementItem.repsNum` (`src/types/workout.ts:333`) e la label `formatPrescriptionLabel()` (`${value} rip`, `metconCandidateAdapter.ts:321`) rappresentano **sempre** il totale numerico privo di suffisso `"per lato"`. Aggiungere `per_side` senza un campo dedicato (`repsCountScope`) introdurrebbe ambiguità grave tra `10` = `10 totali (5/lato)` e `10` = `10 per lato (20 totali)`. |
| Gestione di varianti ambigue o non ancora classificate | **[EV] Mancante** | Contravviene a **D2** (*nessun default silenzioso a `bilateral` per esercizi nuovi/non classificati*). |
| Retrocompatibilità con varianti custom / legacy | **[RT] Da gestire esplicitamente** | Non forzare un default implicito `'bilateral'` nella logica di validazione del catalogo per esercizi nuovi/non classificati; per i **record storici** già persistiti, la regola resta non retroattiva (**D3**). |

### 3.2 Modello minimo, esplicito e non ambiguo consigliato **[RT / OA]**

Separare **lateralità biomeccanica** e **semantica del conteggio**, mantenendo entrambi i campi opzionali sullo schema (`MetconExerciseMetadata`) per non rompere record legacy o varianti custom in lettura, ma **obbligatori per la generazione automatica** sulle varianti prescritte in `ripetizioni`:

```ts
/**
 * Lateralità biomeccanica del movimento (ortogonale all'unità di prescrizione).
 */
export type MetconMovementLaterality =
  | 'bilateral'           // Entrambi gli arti in modo simmetrico o carico centrale (es. air_squat, thruster_bilanciere)
  | 'composite_symmetric' // Ogni singola rep completa include già dx + sx (es. man_makers_db)
  | 'unilateral'          // Un lato per volta (es. kb_snatch, farmer_walk_suitcase, rematore_manubrio_1b)
  | 'alternating';        // Alternanza esplicita dx/sx tra azioni/ripetizioni (es. db_snatch_alt, affondi_corpo_libero)

/**
 * Semantica del valore numerico prescritto in `ripetizioni` (non applicabile a metri/calorie/secondi).
 * `CATALOG-1A` ammette per la generazione automatica solo `'total'` (mai `'per_side'`).
 */
export type MetconRepCountMode = 'total';
```

Note architetturali:
- **Unità non-`ripetizioni` (`metri`, `calorie`, `secondi`):** la lateralità può comunque essere valorizzata (es. `farmer_walk_suitcase`: `laterality: 'unilateral'`), ma la regola di parità **non si attiva** (**D1**).
- **Esercizi non classificati (`laterality === undefined`) e prescrizione in `ripetizioni`:**
  - **Per i record storici / backup / lettura UI:** tollerato (**D3**), mai interpretato come `'bilateral'`.
  - **Per la generazione automatica (`CATALOG-1A`):**
    - **[RT] Raccomandazione:** `metconHardFilter` / validazione catalogo tratta la mancanza di `laterality` (quando la variante ha almeno una prescrizione `ripetizioni`) come `incomplete_metadata` / errore di classificazione **fail-closed** (**D2**), così nessuna nuova variante può entrare nel generatore senza classificazione esplicita. Tutte le varianti built-in esistenti classificate in `CATALOG-1A` avranno `laterality` valorizzata esplicitamente (zero default impliciti!).
- **`'per_side'` riservato per il futuro:** non introdotto nello union finché non esisterà un contratto end-to-end esplicito (`repsPerSide` / label `"... per lato"` / timer / log / backup).

---

## 4. Analisi dei tre esercizi ambigui

Tutte le evidenze seguenti sono estratte letteralmente da `src/data/defaultVariants.ts`.

### A. `sandbag_clean` (`src/data/defaultVariants.ts:1759+`)

- **Evidenze verificate [EV]:**
  - `name`: `"Clean con sacca zavorrata / D-Ball"`
  - `equipment`: `'med_ball'` (legacy) · `equipmentRequirements`: `[['sandbag_o_dball']]` · `defaultUnit`: `'kg'`
  - `notes`: `"Schiena neutra, abbraccia il carico e usa l'estensione violenta delle anche."`
  - `progressionRule`: `"Solleva carichi instabili da terra alla spalla (20-40 kg)."`
  - `prescriptions`: `[{ unit: 'ripetizioni', min: 5, max: 15 }]` (estremi **entrambi dispari**!)
  - `primaryPattern`: `'ballistic_power'` · `secondaryPatterns`: `['hinge', 'squat']` · `eligibility`: `'eligible'`
  - **Correzione rispetto a `METCON-CATALOG-0`:** la parola `"alternata"` **non** compare in nessun campo della variante.
- **Ambiguità residue [EV]:** `progressionRule` dice *"alla spalla"* (al singolare: asimmetrico per singola rep, tipicamente alternando spalla dx/sx in serie), mentre `notes` descrive l'abbraccio del carico compatibile anche con clean al petto/front rack bilaterale. Inoltre il range `[5–15]` ha entrambi gli estremi dispari.
- **Classificazione consigliata [RT]:** **separare oppure chiarire esplicitamente la variante attuale** come:
  - *Opzione 1 (preferita se confermato standard "to shoulder"):* marcare `sandbag_clean` come `laterality: 'alternating'` (clean da terra a spalla alternata), aggiornare la nota per esplicitare `"spalla alternata dx/sx"` e correggere il range in **`[6–14]`** o **`[6–16]`**.
  - *Opzione 2 (se si vuole anche la D-Ball al petto):* mantenere `sandbag_clean` come `bilateral` (`"al petto / bear-hug front rack"`, range `[5–15]` invariato) e opzionalmente creare in `CATALOG-1C` `sandbag_clean_to_shoulder` (`laterality: 'alternating'`, `[6–14]`).
- **Conseguenze sulla prescrizione:** con Opzione 1 la parità diventa obbligatoria e `[5–15]` non ha estremi pari (con snapping resterebbero solo `6, 8, 10, 12, 14`, **mai `5` o `15`**); con Opzione 2 restano validi i dispari su `sandbag_clean`.
- **Decisione richiesta al committente [OA-1]:** Confermare se il `sandbag_clean` canonico di IronTrack è **alternato alla spalla** (Opzione 1) o **simmetrico al petto** (Opzione 2, eventuale split in due varianti).

### B. `kettlebell_clean_jerk` (`src/data/defaultVariants.ts:1434+`)

- **Evidenze verificate [EV]:**
  - `name`: `"Clean & jerk con kettlebell"`
  - `equipment`: `'kettlebell'` · `equipmentRequirements`: `[['kettlebell']]` · `defaultUnit`: `'kg'` (a differenza delle varianti esplicitamente doppie, es. `front_squat_kb`, `thruster_manubri`, `push_press_db`, `hang_power_clean_db`, che usano `kg_lato` e `"2 KB"` / `"2 manubri"`!)
  - `notes`: `"Girata dal basso in rack position seguita da push jerk con sblocco rapido di ginocchia."`
  - `progressionRule`: `"Aumenta kettlebell quando il punch-through in girata è pulito senza battere sull'avambraccio."`
  - `prescriptions`: `[{ unit: 'ripetizioni', min: 6, max: 16 }]`
  - `primaryPattern`: `'ballistic_power'` · `secondaryPatterns`: `['hinge', 'push_vertical']` · `eligibility`: `'eligible'`
- **Ambiguità residue [EV]:** non specifica `"a un braccio"`, `"alternato"` né `"con 2 KB"`. L'indizio `defaultUnit: 'kg'` + `"kettlebell"` / `"sull'avambraccio"` al singolare suggerisce una singola KB, ma **non è una prova sufficiente** per classificare automaticamente senza conferma (**D1/D2**).
- **Alternativa consigliata [RT]:**
  - *Opzione 1 (raccomandata per chiarezza e minima espansione):* definire l'attuale `kettlebell_clean_jerk` come **singola kettlebell alternata/a cambio mano** (`laterality: 'alternating'`, `rep` pari obbligatorie dentro `[6–16]`) aggiornando nome/nota (`"con 1 KB"`), e valutare solo in `CATALOG-1C` eventuale `kettlebell_clean_jerk_double` (`kg_lato`, `bilateral`).
  - *Opzione 2:* definire l'attuale variante come **double-KB** (`bilateral`, `defaultUnit: 'kg_lato'`).
  - *Opzione 3 (prudenziale):* mantenere `eligibility: 'conditional'` o escludere finché non chiarita.
- **Conseguenze sulla prescrizione:** `[6–16]` oggi ha punto medio `11` dispari e produce `9, 11, 13` in `amrap`, `11` in `for_time`, `7..15` dispari in `emom`/`interval`. Con Opzione 1 (unilaterale/alternato) diventano ammessi **solo** `6, 8, 10, 12, 14, 16`.
- **Decisione richiesta al committente [OA-2]:** Confermare se `kettlebell_clean_jerk` è **single-KB alternato** (Opzione 1), **double-KB bilaterale** (Opzione 2), oppure se separare subito in due varianti (o sospenderla).

### C. `thruster_kettlebell` (`src/data/defaultVariants.ts:1271+`)

- **Evidenze verificate [EV]:**
  - `name`: `"Thruster con kettlebell"`
  - `equipment`: `'kettlebell'` · `equipmentRequirements`: `[['kettlebell']]` · `defaultUnit`: `'kg'` (non `kg_lato`)
  - `notes`: `"KB in posizione di front rack, cassa toracica espansa, squat e lock-out overhead."`
  - `progressionRule`: `"Avanza alla misura di kettlebell successiva se completate le ripetizioni unbroken."`
  - `prescriptions`: `[{ unit: 'ripetizioni', min: 8, max: 16 }]`
  - `primaryPattern`: `'squat'` · `secondaryPatterns`: `['push_vertical', 'ballistic_power']` · `eligibility`: `'eligible'`
- **Ambiguità residue [EV]:** `"KB in posizione di front rack"` può significare **single-arm front rack** (1 KB, unilaterale/alternato — richiede parità!), **goblet** (1 KB tenuta a due mani, bilaterale), oppure **double-KB front rack** (2 KB, bilaterale — ma in quel caso `defaultUnit` dovrebbe essere `kg_lato`, come `front_squat_kb`). Come richiesto, **non** viene assegnato `bilateral` sulla base del solo `unit: 'kg'`.
- **Alternativa consigliata [RT]:**
  - *Opzione 1:* esplicitare `thruster_kettlebell` come **single-arm alternato** (`laterality: 'alternating'`, parità obbligatoria in `[8–16]`) — coerenza con `defaultUnit: 'kg'` e differenziazione reale da `thruster_manubri` (`2 manubri`, `bilateral`).
  - *Opzione 2:* esplicitare `thruster_kettlebell` come **goblet (1 KB a due mani)** (`laterality: 'bilateral'`, zero vincolo parità).
  - *Opzione 3:* esplicitare **double-KB front rack** (`laterality: 'bilateral'`, allineando `defaultUnit: 'kg_lato'`).
  - *Nota ridondanza:* se si sceglie Opzione 2 o 3, valutare se raggruppare con `thruster_manubri` (ma `thruster_bilanciere` ha già profilo attrezzatura distinto).
- **Conseguenze sulla prescrizione:** con Opzione 1 (single-arm) il range `[8–16]` produce solo `8, 10, 12, 14, 16` (oggi `emom`/`interval` producono `9, 11, 13, 15`); con Opzione 2 o 3 i dispari restano ammessi.
- **Decisione richiesta al committente [OA-3]:** Confermare se `thruster_kettlebell` è **single-arm alternato**, **goblet a 2 mani**, oppure **double-KB front rack**.

---

## 5. Specifica della regola di parità

### 5.1 Collocazione verificata rispetto al grafo delle dipendenze **[EV / RT]**

Il grafo import reale verificato su `src/utils/`:
- `metconCatalog.ts` importa **solo** `../types/workout` e `../data/defaultVariants` (nodo foglia puro rispetto al motore!).
- Importano **già** da `metconCatalog.ts`: `metconCandidateAdapter.ts`, `metconHardFilter.ts`, `metconValidation.ts`, `metconSemanticSnapshot.ts`, `metconSpaceGenerator.ts`, `metconProfiles.ts`, `metconGenerator.ts`.
- Non importano ancora `metconCatalog.ts` ma possono farlo con **zero cicli**: `metconIntervalComposer.ts` e `metconEditorUtils.ts`.

**Conclusione [RT]:** `src/utils/metconCatalog.ts` **è la collocazione architetturalmente corretta** per gli helper puri centralizzati.

### 5.2 Contratti degli helper puri

```ts
export function requiresEvenRepCount(
  laterality: MetconMovementLaterality | undefined,
  unit: MetconPrescriptionUnit | undefined
): boolean {
  if (unit !== 'ripetizioni') return false;
  return laterality === 'unilateral' || laterality === 'alternating';
}

export function isPrescriptionParityValid(
  unit: MetconPrescriptionUnit | undefined,
  value: number,
  laterality: MetconMovementLaterality | undefined
): boolean {
  if (unit !== 'ripetizioni') return true;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
  if (!Number.isInteger(value)) return false;
  if (!requiresEvenRepCount(laterality, unit)) return true;
  return value >= 2 && value % 2 === 0;
}

/**
 * Restituisce gli interi pari contenuti in [ceil(min), floor(max)].
 * Non altera mai il range originale.
 */
export function getEvenIntegersInRange(min: number, max: number): number[] { ... }

/**
 * Tie-break deterministico per equidistanti: sceglie l'intero pari INFERIORE
 * (conservativo verso la sostenibilità del volume e la sicurezza tecnica).
 * Ritorna `null` se l'intervallo non contiene alcun intero pari valido (>= 2).
 */
export function snapToNearestEvenInBounds(
  value: number,
  min: number,
  max: number
): number | null { ... }
```

### 5.3 Comportamento specificato su tutti i 10 casi limite **[RT / DA]**

| # | Caso | Comportamento obbligatorio |
|---|---|---|
| 1 | **Estremi pari** (es. `[10, 20]`) | Dominio pari: `{10,12,14,16,18,20}`. Ogni output scaler/composer deve appartenere al dominio. |
| 2 | **Estremi dispari** (es. `[5, 15]`) | Dominio pari: `{6,8,10,12,14}`. Nessuna modifica automatica al range originale; lo scaler/composer restituisce solo valori in `{6..14}`. La validazione catalogo emette **warning o errore** se `min`/`max` sono dispari (da decidere in `OA-4`: consigliato **errore** per nuove varianti / built-in `CATALOG-1A`). |
| 3 | **Estremi decimali** (es. `[9.5, 13.2]`) | `intMin = Math.ceil(9.5 - EPS) = 10`, `intMax = Math.floor(13.2 + EPS) = 13`. Dominio pari: `{10, 12}`. Mai uscire dal range reale `[9.5, 13.2]`. |
| 4 | **Un solo valore valido** (es. `[9, 11]` o `[10, 10]`) | Dominio pari: `{10}`. Unico valore producibile: `10`. |
| 5 | **Nessun intero pari valido** (es. `[5, 5]`, `[1, 1]`, `[3, 3.5]`) | Dominio pari vuoto → **`null`** (fail-closed, **D2**). Mai spostare fuori range (es. mai trasformare `[5, 5]` in `4` o `6`). |
| 6 | **Valore già pari dentro i bounds** (es. `12` in `[10, 20]`) | Mantenuto identico (`12`). |
| 7 | **Valore dispari equidistante da due pari** (es. `15` in `[10, 20]`, distante `1` sia da `14` sia da `16`) | **Tie-break deterministico verso il basso (`floor` al pari più vicino → `14`)** — conservativo per fatica/volume. Se `lower` è fuori bounds (es. `value = 11` in `[10.5, 12]`), sceglie `upper` (`12`). Documentato e coperto da test unitari dedicati. |
| 8 | **`min === max`** | Se pari intero `>= 2` → restituisce `min`. Se dispari o non intero → **`null`** (fail-closed). |
| 9 | **EMOM con finestra breve (`availableSec <= 15s`)** | Oggi `metconCandidateAdapter.ts:270-272` fa `return range.min;`. Con parità richiesta deve fare `return snapToNearestEvenInBounds(range.min, range.min, range.max)` (es. per `[5, 15]` restituisce `6`, **non `5`**; per `[5, 5]` restituisce `null`). |
| 10 | **Fallback `interval` composer** | Oggi `metconIntervalComposer.ts:346` fa `return range.min;`. Con parità richiesta deve costruire `evenValues = getEvenIntegersInRange(range.min, range.max)`; se vuoto restituisce **`null`** e il composer fallisce con errore esplicito (`prescription_unit_unavailable`, rigenerando/scartando la tupla nel generatore). Mai fallback silenzioso a `range.min`. |

### 5.4 Snapping nello scaling vs rifiuto e rigenerazione **[RT]**

- **Per `amrap` / `for_time` / `emom` (scaling continuo interpolato):** lo **snapping deterministico dentro i bounds** (`snapToNearestEvenInBounds`) è la scelta **corretta e non silenziosa**: il range `[10, 20]` *è* continuo dal punto di vista del rapporto `effectiveRatio`, e arrotondare al pari più vicino dentro `[10, 20]` ha esattamente la stessa natura di `Math.round(raw)` (o del passo `25m` già presente per `metri >= 100m`!). Se invece il range **non** contiene alcun intero pari valido, lo scaler ritorna `null` e la tupla viene scartata.
- **Per `interval` (campionamento discreto con seed):** **nessuno snapping dopo il sorteggio** (altrimenti i valori pari adiacenti al tie-break avrebbero probabilità doppia = bias statistico!). Si campiona **direttamente** dal sottoinsieme `evenValues = getEvenIntegersInRange(range.min, range.max)`.
- **Per la validazione finale (`validateGeneratedMetcon`) e l'editor manuale:** **nessuno snapping correttivo** — errore esplicito (validatore scarta la proposta) / warning o blocco esplicito (editor manuale). Il valore originale non viene mai alterato alle spalle dell'utente (**D2**).

---

## 6. Mappa dei punti di applicazione

| # | Livello | Funzione / Punto esistente | Modifica necessaria in `CATALOG-1A` | Comportamento in errore / Fail-closed | Test di accettazione |
|---|---|---|---|---|---|
| 1 | **Metadati catalogo** | `src/types/workout.ts:178-192` (`MetconExerciseMetadata`), `src/data/defaultVariants.ts` | Aggiungere campi opzionali `laterality?: MetconMovementLaterality` e `repCountMode?: MetconRepCountMode`. Valorizzare esplicitamente tutte le varianti `eligible`/`conditional` built-in (dopo OA-1/2/3). | Se una variante `ripetizioni` auto-eleggibile non dichiara `laterality`, considerata incompleta per il generatore (**D2**). | Tutte le 73 varianti non-`not_eligible` hanno `laterality` esplicita; 0 errori schema. |
| 2 | **Validazione range** | `src/utils/metconCatalog.ts:236-358` (`validateMetconExerciseMetadata`) *(non `isValidMetconPrescriptionRange`, che non riceve `laterality`)* | Aggiungere validazione `laterality` + coerenza con `prescriptions`: se `requiresEvenRepCount(laterality, p.unit)`, verificare che `getEvenIntegersInRange(p.min, p.max).length > 0` (e per `CATALOG-1A` valutare `OA-4`: estremi pari obbligatori o solo almeno un pari). | Ritorna errore esplicito in `string[]` (mai mutazione del range). | Range `[5, 5]` su `unilateral` fallisce validazione; `[5, 15]` segnala warning/errore secondo `OA-4`; `metri`/`calorie`/`secondi` sempre accettati. |
| 3 | **Candidate adapter & scaling** | `src/utils/metconCandidateAdapter.ts:199-308` (`scalePrescriptionForDuration`) e `src/utils/metconGenerator.ts:371-405` (`buildMovementFromCandidate`) | Estendere `PrescriptionScalingContext` con `laterality?: MetconMovementLaterality` (opzionale → zero rotture dei test esistenti senza `laterality`!). Applicare `snapToNearestEvenInBounds` su tutti i return `ripetizioni` (incluse `min === max` e `availableSec <= 15s`). In `buildMovementFromCandidate`, passare `candidate.metadata.laterality`. | Se non esiste un intero pari nei bounds → ritorna `null` → movimento scartato (`buildMovementFromCandidate` ritorna `null`). | Sweep esaustivo su 100% varianti unilaterali/alternati × `amrap`/`for_time`/`emom` × intensità × finestre `15..120s` × `movementsCount 2..6`: 0 dispari. |
| 4 | **INTERVAL composer** | `src/utils/metconIntervalComposer.ts:78-90` (`IntervalComposerCandidate`), `:325-347` (`selectDeterministicPrescriptionValue`), `:1031` | Aggiungere `laterality?: MetconMovementLaterality` su `IntervalComposerCandidate` e propagarlo in `toIntervalComposerCandidate()` (`metconCandidateAdapter.ts:725-756`). Campionare `rng()` solo su `getEvenIntegersInRange(min, max)` quando `requiresEvenRepCount`. | Se insieme vuoto → `null` → `fail('prescription_unit_unavailable', ...)`. Nessun fallback a `range.min`. | Sweep seed `0..200` su tutte le varianti unilaterali/alternati compatibili: 0 dispari, distribuzione uniforme sui soli pari. |
| 5 | **Validazione generatore** | `src/utils/metconValidation.ts:106-210` (`validateMovementItem`), `:1015`, `:1398`, `:1518` | Costruire `variantById` **prima** del loop `validateMovementItem` anche nel ramo legacy (oggi è a riga `1518`, dopo riga `1398`!). Passare `variant?.metconMetadata?.laterality` a `validateMovementItem`. Controllare `Number.isInteger(mov.repsNum)` e `isPrescriptionParityValid(...)`. | Aggiunge errore esplicito in `errors[]`, impedendo lo stato `'complete'`. | Proposta sintetica con `repsNum = 15` su `affondi_corpo_libero` o `10.5` su qualsiasi `ripetizioni` → `ok: false`. |
| 6 | **Equivalenza candidati** | `src/utils/metconSpaceGenerator.ts:306-320` (`KNOWN_METADATA_KEYS`) e `:347-391` (`areMetadataEquivalent`) | Aggiungere `'laterality'` (e `'repCountMode'` se introdotto) a `KNOWN_METADATA_KEYS` e confrontarli in `areMetadataEquivalent`. | Distingue correttamente `undefined` vs valore esplicito. | Due candidati identici ma con `laterality` diversa risultano non equivalenti. |
| 7 | **Editor manuale** | `src/components/metconWorkspace/metconEditorUtils.ts:745-783` (`getMovementCoherenceWarning`), `src/components/metconWorkspace/MetconEditorMovementRow.tsx:53` | Aggiungere parametro opzionale `variants` (o `laterality`) a `getMovementCoherenceWarning`. Se `requiresEvenRepCount` e `repsNum` è dispari o non intero → restituisce warning chiaro in italiano (es. *"Inserisci un numero pari di ripetizioni totali per dividere il lavoro simmetricamente tra destra e sinistra."*). | **Warning non distruttivo** (non modifica il valore digitato; non si applica a movimenti custom non classificati né a record storici). Decisione UI (warning vs blocco salvataggio) demandata a `OA-5`. | `affondi_corpo_libero` con `15 rip` genera warning; `16 rip` e `air_squat` con `15 rip` → `null`. |
| 8 | **Snapshot semantico** | `src/utils/metconSemanticSnapshot.ts:192-214,260-267` | **NON modificare `formulaVersion: 1`!** `ALLOWED_RESOLVED_SNAPSHOT_KEYS` è una allowlist chiusa: aggiungere chiavi romperebbe i lettori esistenti S1-R e violerebbe **D3**. `laterality` resta nel catalogo e nel fingerprint finché non emergerà un caso d'uso storico che giustifichi formalmente `formulaVersion: 2`. | Snapshot esistenti `S1-R` / `S1-U` / `S2` / `S3` invariati al 100%. | `metconSemanticSnapshot.test.tsx` verde invariato. |
| 9 | **Fingerprint catalogo** | `src/utils/metconCandidateAdapter.ts:339-361,417-439` (`CanonicalCatalogFingerprintEntry`) | Aggiungere `lat: MetconMovementLaterality | null` (e `rcm` se presente) alla voce canonica del fingerprint, così ogni cambio di lateralità invalida la cache deterministica del generatore. | Cambia l'hash `catalogFingerprint` quando varia `laterality` (comportamento desiderato!). | Test determinismo + test cambio hash su variazione `laterality`. |
| 10 | **Persistenza / backup** | `src/utils/backupService.ts:733-784` (`validateMetconMovements`) | **Nessuna modifica.** `BACKUP_SCHEMA_VERSION = 2` invariato; i record storici con `repsNum` dispari devono restare 100% leggibili e re-importabili (**D3**). | Nessun rifiuto retroattivo. | Backup V2 con `affondi_corpo_libero: 15 rip` passa la validazione. |

### 6.1 Perché `laterality` NON deve entrare nello Snapshot S1-R `formulaVersion: 1` **[RT]**

1. **Immutabilità contrattuale:** `ALLOWED_RESOLVED_SNAPSHOT_KEYS` (`metconSemanticSnapshot.ts:192-214`) è una allowlist rigorosa e `formulaVersion === 1` è controllata a riga `230` (e in `backupService.ts:422`).
2. **Nessun consumo storico attuale:** il `ContextAnalyzer` non richiede la lateralità per calcolare l'esposizione storica per pattern/muscolo. La lateralità governa la **generazione e la validazione di nuove proposte**, non l'interpretazione retroattiva dello storico.
3. **Costo di `formulaVersion: 2` non giustificato:** introdurre una v2 oggi richiederebbe migrazione/doppia validazione in `metconSemanticSnapshot.ts`, `backupService.ts`, `metconContextAnalyzer.ts` e test senza benefici dimostrati.
4. **Copertura deterministica garantita:** inserirla in `catalogFingerprint` (`metconCandidateAdapter.ts:339-361`) basta per la riproducibilità e la cache del generatore.

---

## 7. Revisione individuale delle proposte `P0` / `P1` / `P2`

Tutti i profili sotto sono **esclusivamente** i 5 `ConditioningProfileId` reali del motore (`src/types/metconEngine.ts:39-44`):  
`aerobic_endurance` · `metabolic_threshold` · `strength_endurance` · `power_sprint` · `low_impact_aerobic`.

*(Confermato via `grep` in `src/data/defaultVariants.ts`: nessuna delle varianti sottostanti esiste già nel catalogo.)*

### 7.1 Ex `P0`

| Proposta originale | Esito R1 | Correzione / Motivazione tecnica |
|---|---|---|
| **Mountain climber** | **CONFERMATA (P0, corretta)** | Pattern: `locomotion` / `core_stability`, `core_dynamic`. `loadMode: 'none'`, `eqR: []`, `envR: []`. Lateralità: `alternating` (`ripetizioni: 16–40` pari, `secondi: 20–60`). Impatto basso/moderato controllato (nessun salto pliometrico verticale). Profili reali: `aerobic_endurance`, `metabolic_threshold`, `low_impact_aerobic`. Utile in `bodyweight_only`, `home_gym_essential`, `interval`. **Attenzione:** NON è `cyclic_cardio` ergometrico; resta `locomotion`. |
| **Jumping jack** | **MODIFICATA (declassata a P1, riclassificata)** | **Errore originale:** era marcato `cyclic_cardio` + `high_impact_excluded_post_fatigue` — NON è un sostituto cardio low-impact né un ergometro ciclico! Corretto: `locomotion` (o solo `cyclic_cardio` se approvato criterio non-ergometrico — vedi `OA-7`), `jointImpact: 'moderate'/'high'`, `high_impact_excluded_post_fatigue`, `loadMode: 'none'`, `bilateral`, `ripetizioni: 20–60`, `secondi: 20–90`. Profili reali: `aerobic_endurance`, `metabolic_threshold`. |
| **Hollow body hold** | **CONFERMATA (P0, corretta)** | Pattern: `core_stability`. `loadMode: 'none'`, `eqR: []`, `envR: []`, `bilateral`, `secondi: 20–60`. Colma il vuoto `0` `eligible` di `core_stability`. Profili reali: `strength_endurance`, `low_impact_aerobic`, `aerobic_endurance`. **Correzione `specific_formats_only`:** deve essere compatibile con `interval` solo dopo `CATALOG-1B` (altrimenti `metconIntervalComposer.ts:291` lo blocca!). |
| **Side plank hold** | **CONFERMATA (P0, corretta)** | Pattern: `core_stability`. `loadMode: 'none'`, `eqR: []`, `envR: []`, `unilateral` (in `secondi: 20–60`, regola parità non applicabile). Profili reali: `low_impact_aerobic`, `strength_endurance`. Nota esplicita di eseguire metà tempo per lato se non separato. Anche qui attenzione a `specific_formats_only` + `interval`. |
| **Pike push-up** | **CONFERMATA (P0, corretta)** | Unica spinta verticale `eligible` in `bodyweight_only`! Pattern: `push_vertical` / `push_horizontal`, `core_stability`. `loadMode: 'none'`, `eqR: []`, `envR: []`, `bilateral`, `ripetizioni: 6–16`, `technicalComplexity: 'intermediate'` (rimuovere `technical_skill_required` se si vuole accessibile a `intermediate` — `metconConstraintBuilder.ts:420` richiede `advanced` per `technical_skill_required`!). Profili reali: `strength_endurance`, `metabolic_threshold`. |
| **Sprawl** | **CONFERMATA con riserva (P1 o P0)** | Non ridondante del tutto se distinto dai `burpees_classici` per assenza del push-up (`push_horizontal` ridotto), ma dovrebbe condividere famiglia o differenziare esplicitamente `secondaryPatterns` (`hinge`, `core_stability`). `loadMode: 'none'`, `bilateral`, `ripetizioni: 8–20`, `high_impact_excluded_post_fatigue`. Profili reali: `metabolic_threshold`, `power_sprint`, `aerobic_endurance`. |

### 7.2 Ex `P1`

| Proposta originale | Esito R1 | Correzione / Motivazione tecnica |
|---|---|---|
| **High knees (Corsa sul posto)** | **MODIFICATA (P1, riclassificata)** | Stesso problema di `jumping_jack`: **alto impatto**, NON ergometro. Riclassificare come `locomotion` (salvo `OA-7`), `alternating`, `ripetizioni: 20–50` pari, `secondi: 20–60`, `high_impact_excluded_post_fatigue`. Profili reali: `power_sprint`, `metabolic_threshold`. |
| **Bear crawl** | **CONFERMATA (P1, con vincolo ambiente esplicitato)** | Molto valido come locomozione quadrupedica **low-impact**. **Correzione rispetto al report originale:** richiede `environmentRequirements: ['linear_space']`, quindi **non** aiuta `bodyweight_only` né `home_gym_essential` (che hanno `environment: []`), ma solo `full_gym` o profili custom con `linear_space`. `loadMode: 'none'`, `bilateral`, `metri: 10–30`, `secondi: 20–45`. Profili reali: `low_impact_aerobic`, `aerobic_endurance`, `strength_endurance`. |
| **Bent-over DB row (alternating)** | **CONFERMATA (P0 promossa!)** | Promossa a **P0** per colmare il vuoto reale di `pull_horizontal` in `home_gym_essential` (oggi solo `renegade_row*`!). `eqR: [['manubri']]`, `loadMode: 'required'`, `alternating`, `ripetizioni: 10–20` pari. `lumbarLoad: 'moderate'` (non low!). Profili reali: `strength_endurance`, `metabolic_threshold`. |
| **KB Gorilla row** | **CONFERMATA (P1)** | Ottima tirata orizzontale KB (`eqR: [['kettlebell']]`, `loadMode: 'required'`, `alternating`, `ripetizioni: 10–20` pari). Profili reali: `strength_endurance`, `metabolic_threshold`. Richiede 2 KB nella nota tecnica. |
| **Single-DB alternating clean & press** | **CONFERMATA (P1)** | Valida in `home_gym_essential`, `ballistic_power` / `push_vertical`, `hinge`. `eqR: [['manubri']]`, `loadMode: 'required'`, `alternating`, `ripetizioni: 8–18` pari. Profili reali: `metabolic_threshold`, `power_sprint`. Nota: verificare non si sovrapponga troppo a `kettlebell_clean_jerk` se `OA-2` sceglie single-KB. |
| **KB Deadlift** | **CONFERMATA (P0 promossa!)** | Promossa a **P0**: oggi `hinge` ha solo `kb_swing`/`kb_swing_usa` `eligible` (tutte e 3 le altre varianti sono `conditional` bloccate!). `bilateral`, `eqR: [['kettlebell']]`, `loadMode: 'required'`, `ripetizioni: 8–18`. Profili reali: `strength_endurance`, `low_impact_aerobic`, `aerobic_endurance`. |
| **Russian twist** | **MODIFICATA (P1, correzione `loadMode`)** | **Errore originale:** proposto con `loadMode: 'optional'`, che `bodyweightOnly: true` (`Decision 3.3`, `metconHardFilter.ts:963`) **esclude sempre**! Va definito con `loadMode: 'none'` (a corpo libero puro) oppure raddoppiato in due varianti distinte se si vuole versione zavorrata. `core_dynamic`, `alternating`, `ripetizioni: 16–36` pari. Profili reali: `strength_endurance`, `aerobic_endurance`. |
| **Air jump squat** | **CONFERMATA (P2 declassata)** | Utile per `power_sprint` (`alactic`), ma **alto impatto** (`high_impact_excluded_post_fatigue`) e sovrapposto a `box_jump` in `full_gym` — non prioritario rispetto ai vuoti `pull_horizontal`, `hinge`, `core_stability`. `bilateral`, `loadMode: 'none'`, `ripetizioni: 8–18`. |

### 7.3 Ex `P2`

| Proposta originale | Esito R1 | Correzione / Motivazione tecnica |
|---|---|---|
| **Skater hops** | **CONFERMATA (P2)** | Piano frontale utile, ma **alto impatto** (`high_impact_excluded_post_fatigue`). `locomotion` / `lunge`, `alternating`, `ripetizioni: 12–24` pari, `secondi: 20–45`. Profili reali: `power_sprint`, `metabolic_threshold`. |
| **Overhead carry** | **CONFERMATA (P2)** | Completa i carry (`farmer`, `rack`, `overhead`), richiede `linear_space`. `carry` / `core_stability`, `push_vertical`. `bilateral` se 2 KB/DB, oppure `unilateral` se 1 KB/DB (specificare esplicitamente). `metri: 20–50`, `secondi: 20–45`. Profili reali: `strength_endurance`, `aerobic_endurance`. |
| **Ring row** | **CONFERMATA (P1 promossa!)** | Promossa a **P1**: `anelli` è un token esistente oggi sottoutilizzato, `loadMode: 'none'`, low-impact `pull_horizontal` ideale per scaling trazioni e `low_impact_aerobic`. `bilateral`, `ripetizioni: 8–20`. Raggruppabile in `redundancyGroup: 'inverted_row'` con `australian_row`. |
| **Standing broad jump** | **CONFERMATA (P2)** | Alto impatto (`high_impact_excluded_post_fatigue`), richiede `linear_space`, potenza orizzontale bodyweight per `power_sprint`. `bilateral`, `ripetizioni: 6–14`. |
| **Sled push** | **RESPINTA (fuori scope catalogo attuale)** | Richiede introduzione di un nuovo token `MetconEquipmentToken` (`'sled'`), modifica di `metconCatalog.ts`, inventario UI, preset e validazione backup — non è un'aggiunta catalogo. Rinviare a eventuale fase dedicata. |

---

## 8. Revisione `INTERVAL` e `allowedFormats`

### 8.1 Diagnosi completa verificata **[EV]**

La catena reale di `allowedFormats` è attualmente spezzata in due metà incoerenti:
- **Metà pronta per `'interval'`:**
  - `src/types/workout.ts:360`: `MetconProtocolType = LegacyMetconProtocolType | 'interval'` (**D5**).
  - `src/utils/metconHardFilter.ts:783-784`: accetta già `'interval'` come `policy.format`.
  - `src/utils/metconIntervalComposer.ts:84, 291-306` (**`DD-R5.2-02`**): richiede **esplicitamente** `'interval'` dentro `candidate.allowedFormats` quando `allowedFormats` è presente.
- **Metà che blocca `'interval'`:**
  - `src/types/workout.ts:185`: `MetconExerciseMetadata.allowedFormats?: LegacyMetconProtocolType[]` (esclude `'interval'`).
  - `src/utils/metconCatalog.ts:115-122, 151`: `METCON_FORMAT_TYPES` / `VALID_METCON_FORMAT_SET` (solo 6 formati legacy).
  - `src/utils/metconCatalog.ts:753`: `options.format !== 'interval' && allowedFormats.includes(options.format)` (esclusione hard!).
  - `src/utils/metconHardFilter.ts:936, 946`: `policy.format === 'interval' || !effectiveAllowedFormats!.includes(policy.format)` (esclusione hard!).
  - `src/utils/metconCandidateAdapter.ts:46, 359`: `MetconCandidate.allowedFormats` e `CanonicalCatalogFingerprintEntry.af` tipizzati `LegacyMetconProtocolType[]`.
  - `src/utils/metconSemanticSnapshot.ts:76, 176-179, 368`: **`VALID_ALLOWED_FORMATS` accetta solo i 6 formati legacy** e `buildMetconMovementSemanticSnapshot` copia `metadata.allowedFormats` dentro **Snapshot S1-R `formulaVersion: 1`**.

### 8.2 Soluzione minima architetturalmente pulita (zero rottura di `formulaVersion: 1` / D6) **[RT / OA-6]**

**Opzione raccomandata (A — minima e retrocompatibile al 100%):**
1. Mantenere `LegacyMetconProtocolType` invariata a 6 valori per `formulaVersion: 1` (**D6**).
2. Estendere `MetconExerciseMetadata.allowedFormats` (e `MetconCandidate.allowedFormats`, `MetconHardPolicyCandidateInput.allowedFormats`, `VALID_METCON_CATALOG_FORMAT_SET` in `metconCatalog.ts`) a `MetconProtocolType[]` (6 legacy + `'interval'`).
3. **Preservare Snapshot S1-R `formulaVersion: 1` invariato:** in `src/utils/metconSemanticSnapshot.ts:176-179`, **filtrare** `allowedFormats` sul set legacy a 6 valori prima di scrivere lo snapshot `formulaVersion: 1` (omettendo la chiave se l'array filtrato diventa vuoto). Così:
   - Nessuna modifica a `ALLOWED_RESOLVED_SNAPSHOT_KEYS` né a `formulaVersion: 1` né a `backupService.ts` (**D3**).
   - `metconIntervalComposer.ts` (`DD-R5.2-02`) riceve `'interval'` in `candidate.allowedFormats` **senza modificare una sola riga di `metconIntervalComposer.ts` o `intervalEngine.ts`!** (**D5**).
4. In `metconCatalog.ts:753` e `metconHardFilter.ts:936,946`, rimuovere la negazione hard `format !== 'interval'` e controllare semplicemente `effectiveAllowedFormats.includes(policy.format)` (mantenendo fail-closed se `'interval'` **non** è presente!).
5. Aggiungere esplicitamente `'interval'` ad `allowedFormats` sulle 14 varianti `eligible` verificate (`air_runner`, `corsa_libera`, `curved_treadmill`, `skierg`, `tapis_roulant`, `tapis_salita_camminata`, `vogatore_metcon`, `dball_carry`, `farmer_walk`, `farmer_walk_rack`, `farmer_walk_suitcase`, `devil_press`, `man_makers_db`, `thruster_bilanciere`) **solo** dove biomeccanicamente sensato (es. confermare in `OA-6` se `man_makers_db`, `devil_press` e `thruster_bilanciere` sono voluti in `interval`).
6. Aggiornare i 3 test che verificano il vecchio blocco legacy (`metconHardFilter.test.ts:1628-1634`, `metconCandidateAdapter.test.ts:907-921`, `metconIntervalPipeline.test.ts:577`).

*(Nota: alternativa B = introdurre un campo separato `intervalCompatible?: boolean` sarebbe più verbosa e duplicherebbe il contratto `DD-R5.2-02` di `metconIntervalComposer.ts`; scartata perché viola **D5**.)*

**Isolamento:** `CATALOG-1B` deve restare **completamente disaccoppiata** da `CATALOG-1A` (lateralità/parità) e da eventuali modifiche a `bodyweightOnly` / `loadMode: 'optional'` (`Decision 3.3`).

---

## 9. Rischi e dipendenze

| Rischio | Impatto | Mitigazione |
|---|---|---|
| **Rottura di Snapshot S1-R `formulaVersion: 1` durante `CATALOG-1B`** | Alto (corruzione backup/validazione) | Filtrare `allowedFormats` sul set legacy a 6 valori in `metconSemanticSnapshot.ts:176-179` prima di scrivere S1-R; test esplicito snapshot su `vogatore_metcon` dopo l'aggiunta di `'interval'`. |
| **Cambio `catalogFingerprint` durante `CATALOG-1A`** | Medio (invalidazione cache deterministica) | Atteso e desiderato: aggiornare snapshot/fixture solo se pinnano l'hash esatto. Verificare `metconGeneratorDeterminism.test.ts`. |
| **Errata classificazione dei 3 esercizi ambigui (`sandbag_clean`, `kettlebell_clean_jerk`, `thruster_kettlebell`)** | Medio (falsi positivi/negativi parità) | Bloccare la classificazione finale fino alle decisioni `OA-1`, `OA-2`, `OA-3`. |
| **Bias di probabilità in `interval` con snapping post-estrazione** | Basso/Medio | Campionare direttamente da `getEvenIntegersInRange(min, max)` senza snapping post-sorteggio. |
| **Ordine `variantById` in `metconValidation.ts` (ramo legacy)** | Medio (bug silente se dimenticato) | Costruire `variantById` **prima** di riga `1398` (oggi è a riga `1518`). |
| **Regressi sui test di `scalePrescriptionForDuration` senza `laterality`** | Basso | Tenere `laterality` opzionale su `PrescriptionScalingContext`; i test esistenti non unilaterali (`13, 15, 17`) restano verdi, mentre nuovi test verificano tutti gli unilaterali/alternati. |
| **Alterazione involontaria di `Decision 3.3` (`bodyweightOnly`)** | Medio | Non modificare `loadMode === 'none'` in `CATALOG-1A`/`1B`; trattare come decisione di prodotto separata (`OA-8`). |

---

## 10. Roadmap corretta e dipendenze

La sequenza `1A → 1B → 1C → 1D → 2` è **architetturalmente corretta**, con due rifiniture rispetto al report originale: (1) separare nettamente `bodyweightOnly` da `CATALOG-1B`; (2) spostare `bent_over_db_row_alt` e `kb_deadlift` in `P0` e `ring_row` in `P1` dentro `CATALOG-1C`.

| Fase | Obiettivo | File coinvolti | File protetti | Dipendenze | Criteri di uscita / Fuori scope |
|---|---|---|---|---|---|
| **`CATALOG-1A`** | Contratto `laterality` (+ `repCountMode`), helper puri in `metconCatalog.ts`, parità in scaling/composer/validation/editor, `catalogFingerprint`, `metconSpaceGenerator`, classificazione delle 73 varianti built-in e test. | `src/types/workout.ts`, `src/utils/metconCatalog.ts`, `src/data/defaultVariants.ts` (solo metadati/range `sandbag_clean`), `src/utils/metconCandidateAdapter.ts`, `src/utils/metconIntervalComposer.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconValidation.ts`, `src/utils/metconSpaceGenerator.ts`, `src/components/metconWorkspace/metconEditorUtils.ts`, `src/components/metconWorkspace/MetconEditorMovementRow.tsx`, `src/tests/metconLateralityParity.test.ts`. | `src/utils/backupService.ts`, `src/utils/metconSemanticSnapshot.ts`, `src/utils/intervalEngine.ts`, benchmark WOD, `allowedFormats`. | Approvazione `OA-1..OA-5`. | 0 dispari su tutte le varianti unilaterali/alternati in tutti i formati; 0 modifiche a `formulaVersion: 1` e Backup V2. *Fuori scope:* `interval`, nuovi esercizi, `bodyweightOnly`. |
| **`CATALOG-1B`** | Sblocco strutturale `INTERVAL` tramite `MetconProtocolType` su `allowedFormats` catalogo (con proiezione legacy su Snapshot S1-R `formulaVersion: 1`). | `src/types/workout.ts` (riga `185`), `src/utils/metconCatalog.ts` (`115-151,318,753`), `src/utils/metconHardFilter.ts` (`614,892,936,946`), `src/utils/metconCandidateAdapter.ts` (`46,359`), `src/utils/metconSemanticSnapshot.ts` (filtro legacy in riga `176-179`), `src/data/defaultVariants.ts` (solo le 14 varianti), 3 test legacy (`metconHardFilter.test.ts`, `metconCandidateAdapter.test.ts`, `metconIntervalPipeline.test.ts`). | `src/utils/intervalEngine.ts`, `src/utils/metconIntervalComposer.ts`, `src/utils/backupService.ts`, `formulaVersion: 1`, `Decision 3.3` (`bodyweightOnly`). | Approvazione `OA-6` (dopo `1A` consigliato, ma logicamente indipendente). | Le varianti approvate passano `interval`; snapshot S1-R su `vogatore_metcon` resta valido `formulaVersion: 1`. *Fuori scope:* `bodyweightOnly`, nuovi esercizi. |
| **`CATALOG-1C`** | Ampliamento selettivo `P0` + `P1` rivisto (con `laterality` nativa e soli 5 profili reali) + pulizia `redundancyGroup` mancanti. | `src/data/defaultVariants.ts`, test catalogo/copertura. | Motore, validator, snapshot, backup, `intervalEngine.ts`. | `CATALOG-1A` e `CATALOG-1B`, approvazione `OA-7`. | `bodyweight_only` e `home_gym_essential` coprono `core_stability`, `push_vertical`, `pull_horizontal`, `hinge` e locomozione metabolica senza `linear_space`. *Fuori scope:* `sled`, `P2`, revisione `conditional`. |
| **`CATALOG-1D`** | Audit dedicato e revisione opzionale delle 11 varianti `conditional` bloccate (`low_fatigue_context`, `heavy_barbell_cycling`). | Da definire dopo audit specifico. | Tutte le invarianti di sicurezza e contesto. | `CATALOG-1A..1C` chiuse + decisione esplicita su criteri di fatica/carico. | Nessun sblocco implicito senza criteri verificabili. |
| **`CATALOG-2`** | Eventuali aggiunte `P2` (`skater_hop`, `overhead_carry`, `broad_jump`, `air_jump_squat`) + audit end-to-end. | `src/data/defaultVariants.ts`, test regressione completa. | `BACKUP_SCHEMA_VERSION = 2`, `intervalEngine.ts`, 64 WOD benchmark. | `CATALOG-1C` chiusa. | Suite completa verde, 0 errori TS/lint, build PWA ok. |

---

## 11. Matrice di accettazione

| ID | Verifica | Fase | Criterio di PASS |
|---|---|---|---|
| **AC-1** | Parità totale unilaterali/alternati | `1A` | Sweep su `amrap`, `for_time`, `emom` (`15..120s`, `2..6` movimenti), `interval` (200 seed): **0** valori dispari o non interi. |
| **AC-2** | Preservazione bilaterali e composti | `1A` | `air_squat`, `push_up`, `man_makers_db`, ecc. continuano ad accettare valori dispari. |
| **AC-3** | Preservazione unità non-`ripetizioni` | `1A` | `metri`, `calorie`, `secondi` invariati al 100% (incluso `farmer_walk_suitcase`). |
| **AC-4** | Fail-closed D2 su range impossibile | `1A` | Range `[5, 5]` o `[1, 1]` su `unilateral` produce `null` / errore, mai `4` o `6`. |
| **AC-5** | Tie-break deterministico | `1A` | `snapToNearestEvenInBounds(15, 10, 20) === 14`; `snapToNearestEvenInBounds(11, 10.5, 12) === 12`. |
| **AC-6** | Compatibilità storica e Backup V2 | `1A`, `1B` | Backup V2 con `repsNum = 15` su `affondi_corpo_libero` si importa senza errori; `BACKUP_SCHEMA_VERSION === 2`. |
| **AC-7** | Invarianza Snapshot S1-R `formulaVersion: 1` | `1A`, `1B` | Snapshot creato per `vogatore_metcon` dopo aggiunta `'interval'` contiene solo formati legacy a 6 valori e passa `validateMetconMovementSemanticSnapshot`. |
| **AC-8** | Sblocco `INTERVAL` | `1B` | In `full_gym`, `interval` ammette tutte le varianti approvate in `OA-6` senza toccare `intervalEngine.ts`. |
| **AC-9** | Copertura `CATALOG-1C` | `1C` | Tutti gli esercizi aggiunti superano `validateMetconExerciseMetadata`, hanno `laterality` esplicita e usano solo i 5 `ConditioningProfileId` reali. |
| **AC-10** | Invarianti globali | Tutte | `<= 6` movimenti, `<= 35 min` senza storico, `<= 64` validazioni, `<= 2400` tuple, Pareto 5D, `totalScore: null`, hard filter prima dello scoring, determinismo seed-based, 0 prescrizioni in kg. |

---

## 12. Decisioni ancora richieste al committente

| ID | Domanda | Opzioni principali | Raccomandazione tecnica |
|---|---|---|---|
| **OA-1** | Come classificare `sandbag_clean` (`[5–15]`)? | (a) Alternato alla spalla (`alternating`, range `[6–14]`/`[6–16]`); (b) Simmetrico al petto (`bilateral`, `[5–15]`) + eventuale variante dedicata `"to shoulder"`. | **(a)** o **(b)** secondo tecnica canonica desiderata; aggiornare esplicitamente `notes`/`progressionRule`. |
| **OA-2** | Come classificare `kettlebell_clean_jerk` (`[6–16]`, `kg`)? | (a) Single-KB alternato (`alternating`, pari); (b) Double-KB (`bilateral`, `kg_lato`); (c) Sospendere fino a chiarimento. | **(a)** coerente con `defaultUnit: 'kg'`. |
| **OA-3** | Come classificare `thruster_kettlebell` (`[8–16]`, `kg`)? | (a) Single-arm alternato (`alternating`, pari); (b) Goblet 2 mani (`bilateral`); (c) Double-KB (`bilateral`, `kg_lato`). | **(a)** o **(b)** (con (a) si differenzia da `thruster_manubri`). |
| **OA-4** | In `validateMetconExerciseMetadata`, per `unilateral`/`alternating` in `ripetizioni`: bastano *almeno un intero pari nel range* oppure richiedere *entrambi gli estremi interi pari*? | (a) Estremi pari obbligatori per varianti built-in/nuove (più pulito); (b) Almeno un intero pari valido nel range (più flessibile). | **(a)** per le varianti built-in e nuove. |
| **OA-5** | Nell'editor manuale, inserire un numero dispari su una variante unilaterale/alternata deve essere un **warning non bloccante** o un **blocco al salvataggio/avvio**? | (a) Warning visibile non bloccante (massimo controllo utente); (b) Blocco esplicito finché non corretto. | **(a)** per coerenza con il principio "il generatore propone; l'utente decide" (e zero attrito su WOD custom/storici). |
| **OA-6** | In `CATALOG-1B`, tutte le 14 varianti `eligible` bloccate (`7` cardio, `4` carry, `3` funzionali: `devil_press`, `man_makers_db`, `thruster_bilanciere`) devono includere `'interval'`? | (a) Tutte e 14; (b) Solo cardio + carry (`11`); (c) Selezione puntuale. | **(a)** o **(b)** (confermare in particolare `man_makers_db` e `thruster_bilanciere` in `interval`). |
| **OA-7** | `jumping_jack` e `high_knees` devono essere classificati `locomotion` (consigliato) oppure si vuole ammettere esercizi calistenici/pliometrici dentro `cyclic_cardio`? | (a) `locomotion` (tiene `cyclic_cardio` puro per ergometri/corsa/corda); (b) `cyclic_cardio`. | **(a)** per chiarezza semantica del motore. |
| **OA-8** | Confermare che `Decision 3.3` (`bodyweightOnly: true` esige `loadMode === 'none'`, escludendo `trazioni_*`, `dip_parallele`, `plank_isometrico`) resta invariata? | (a) Confermare invariata (consigliato); (b) Valutare in fase separata un filtro dedicato "solo senza zavorra". | **(a)** in questa roadmap. |

---

## 13. Elenco esatto dei file che saranno coinvolti nelle successive fasi

*(Nessuno dei seguenti file è stato modificato in `METCON-CATALOG-0-R1`.)*

- **`CATALOG-1A` (Lateralità e parità):**
  - `src/types/workout.ts`
  - `src/utils/metconCatalog.ts`
  - `src/data/defaultVariants.ts` *(solo `laterality` / `repCountMode` e range ambigui approvati)*
  - `src/utils/metconCandidateAdapter.ts` *(scaling + `toIntervalComposerCandidate` + `CanonicalCatalogFingerprintEntry`)*
  - `src/utils/metconIntervalComposer.ts` *(campionamento pari + `IntervalComposerCandidate.laterality`)*
  - `src/utils/metconGenerator.ts` *(propagazione `laterality` in `buildMovementFromCandidate`)*
  - `src/utils/metconValidation.ts` *(spostamento `variantById` nel ramo legacy + controllo interezza/parità)*
  - `src/utils/metconSpaceGenerator.ts` *(`KNOWN_METADATA_KEYS` + `areMetadataEquivalent`)*
  - `src/components/metconWorkspace/metconEditorUtils.ts` *(`getMovementCoherenceWarning`)*
  - `src/components/metconWorkspace/MetconEditorMovementRow.tsx` *(passaggio `variants` / `laterality`)*
  - `src/tests/metconLateralityParity.test.ts` *(nuovo)*
- **`CATALOG-1B` (`INTERVAL` e `allowedFormats`):**
  - `src/types/workout.ts` *(solo `MetconExerciseMetadata.allowedFormats`)*
  - `src/utils/metconCatalog.ts` *(set formati catalogo + riga `753`)*
  - `src/utils/metconHardFilter.ts` *(righe `614, 892, 936, 946`)*
  - `src/utils/metconCandidateAdapter.ts` *(righe `46, 359`)*
  - `src/utils/metconSemanticSnapshot.ts` *(filtro proiezione legacy a 6 valori in riga `176-179`)*
  - `src/data/defaultVariants.ts` *(aggiunta `'interval'` alle sole varianti approvate in `OA-6`)*
  - `src/tests/metconHardFilter.test.ts`, `src/tests/metconCandidateAdapter.test.ts`, `src/tests/metconIntervalPipeline.test.ts`
- **`CATALOG-1C` e `CATALOG-2` (Ampliamento catalogo):**
  - `src/data/defaultVariants.ts`
  - Test di copertura e regressione in `src/tests/`
- **File espressamente protetti (nessuna modifica autorizzata):**
  - `src/utils/backupService.ts` (`BACKUP_SCHEMA_VERSION = 2`)
  - `src/utils/intervalEngine.ts`
  - `src/utils/metconCompositionScorer.ts` (Pareto 5D, `totalScore: null`)
  - Benchmark/WOD predefiniti
  - `docs/audit/METCON-CATALOG-0-exercise-catalog-and-prescription-audit.md`

# ADR 002 — Decisioni di prodotto e architetturali del motore METCON (M.3.2)

- **Identificativo:** ADR 002
- **Titolo:** Decisioni di prodotto e architetturali del motore METCON (M.3.2)
- **Data:** 2026-12-17 (aggiornamenti: `M.3.2.9.3.7` il 2026-12-21; `M.4.3.2` e `M.4.3.3.2` il 2026-12-22)
- **Stato:** `accepted` (la nuova sezione `§6` `M.4.3.3.2` contiene proposte progettuali e decisioni sospese in attesa di approvazione esplicita)
- **Fase di adozione:** `M.3.2.1-D` (emendamenti: `D-06` in `M.3.2.9.3.7`; `D-05` in `M.4.3.2`; specifica contratti: `M.4.3.3.2`)
- **Stato implementativo:** Gran parte dell'architettura `D-01` .. `D-06` e `DA-01` .. `DA-05` risulta integrata nel codice (`M.3.2.x` – `M.4.2`; cfr. `ADR 003` e `docs/README.md`). **Le revisioni `M.4.3.2` e `M.4.3.3.2` sono esclusivamente documentali e non autorizzano né introducono modifiche al codice.**
- **Ambito di riferimento (lettura/evoluzione futura):** `src/types/metconEngine.ts`, `src/types/metconContext.ts`, `src/types/workout.ts`, `src/data/defaultVariants.ts`, `src/utils/metconProfiles.ts`, `src/utils/metconCatalog.ts`, `src/utils/metconCandidateAdapter.ts`, `src/utils/metconContextAnalyzer.ts`, `src/utils/metconContextBridge.ts`, `src/utils/metconConstraintBuilder.ts`, `src/utils/metconCompositionScorer.ts`, `src/utils/metconCompositionSelector.ts`, `src/utils/metconGenerator.ts`, `src/utils/metconSeed.ts`, `src/utils/metconTiming.ts`, `src/utils/metconValidation.ts`, `src/utils/metconSemanticSnapshot.ts`, modali UI METCON.

---

## 1. Contesto generale e legame con ADR 001

`ADR 001` ha consolidato i confini tra analisi del contesto (`metconContextAnalyzer.ts`), classificazione degli snapshot (`S1-R`, `S1-U`, `S2`, `S3` in `metconSemanticSnapshot.ts`), integrità dei flussi di modifica e gate calorico (`M.3.1-C`).

L'audit architetturale `M.3.2.0` sul codice attuale ha evidenziato che:
- `analyzeMetconContext()` è già puro e deterministico ma non ha ancora chiamanti in produzione;
- `MetconGeneratorModal.tsx`, `MetconCustomizerModal.tsx` e `RoutineEditorModal.tsx` invocano `generateRandomMetcon()` esclusivamente in modalità `standalone`;
- l'attuale `generateRandomMetcon()` + `adaptMetconCandidates()` supporta solo `amrap`, `for_time`, `emom` con struttura rigida (`1 cardio + 2/3 funzionali`), ignora `options.intensity`, scala le prescrizioni ignorando il formato (e usando la durata pre-aggiustamento per EMOM), non usa `jointImpact`, `lumbarLoad`, `axialLoad`, `technicalComplexity`, `eligibilityRestrictions`, `secondaryPatterns` né inventario attrezzatura, e può accoppiare varianti funzionalmente quasi duplicate tramite controllo sul solo `variantId`.

Il presente documento formalizza in un unico ADR le **sei decisioni di prodotto approvate** (`D-01` .. `D-06`), le **decisioni architetturali derivate** (`DA-01` .. `DA-05`), le **invarianti semantiche** e il **rapporto con la roadmap M.3.2**. Nessuna delle scelte descritte autorizza modifiche al codice in questa fase.

---

## 2. Decisioni di prodotto approvate

### D-01 — Gerarchia delle priorità: separazione tra Hard Constraints e Soft Preferences (Opzione B)

- **Identificativo:** D-01 (Rif. M.3.2.0 punto 7.1)
- **Titolo:** Gerarchia a due livelli con esclusione hard pre-scoring e preferenze soft negoziabili
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** Con vincoli combinati (contesto pesante, attrezzatura limitata, limitazioni fisiche, formato richiesto), trattare ogni regola come blocco assoluto produce frequenti fallimenti di generazione, mentre trattare tutto come punteggio rischia di generare WOD pericolosi, impossibili per attrezzatura o fuori formato.
- **Decisione:** Il motore separa rigorosamente due livelli non mescolabili:
  1. **Hard constraints (invalicabili; mai compensabili da uno score elevato):**
     - limitazioni esplicitamente dichiarate dall'utente;
     - attrezzatura obbligatoria dichiarata come disponibile;
     - compatibilità con il formato richiesto (`allowedFormats` e regole del formato);
     - validità dei metadati e idoneità del movimento;
     - requisiti tecnici inderogabili (tetto di complessità tecnica);
     - divieti espliciti relativi a impatto articolare (`jointImpact`), carico lombare (`lumbarLoad`) o carico assiale (`axialLoad`);
     - validità delle prescrizioni (`metconMetadata.prescriptions`);
     - fattibilità temporale e strutturale del formato (incluse regole timing/EMOM in `metconTiming.ts`).
     Un candidato che viola anche un solo hard constraint **deve essere escluso prima dello scoring**.
     **Precisazione:** un valore elevato di `jointImpact`, `lumbarLoad` o `axialLoad` non costituisce automaticamente una controindicazione medica; diventa un'esclusione hard solo quando una limitazione dichiarata o una regola esplicita del contesto/profilo lo rende incompatibile.
  2. **Soft preferences (negoziabili tramite scoring e degradazione controllata):**
     - complementarietà rispetto al lavoro svolto o pianificato;
     - bilanciamento dei pattern motori;
     - distribuzione muscolare;
     - varietà dei movimenti;
     - aderenza al `ConditioningProfile`;
     - riduzione delle ridondanze non critiche;
     - preferenze sulla densità e sulla composizione.
     Una soft preference **non** deve mai essere trasformata silenziosamente in un vincolo assoluto.
- **Alternative considerate:**
  - *Opzione A (tutto rigido a cascata):* esclude immediatamente qualsiasi sovrapposizione anche leggera; aumenta eccessivamente i fallimenti `insufficient_candidates`.
  - *Scoring unico senza gate hard:* espone al rischio che un candidato con alto punteggio violi attrezzatura o limitazioni.
- **Conseguenze positive:** Sicurezza, coerenza di attrezzatura e validità strutturale restano garantite; la programmazione contestuale rimane flessibile e spiegabile.
- **Compromessi e rischi:** Richiede che la frontiera tra regola hard e preferenza soft sia esplicita e testata, e che le eventuali attenuazioni soft siano riportate nella spiegazione.
- **Invarianti:** Nessun punteggio individuale o di composizione può riabilitare un candidato o una composizione che viola un hard constraint.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.3`, `M.3.2.4`, `M.3.2.5`.

---

### D-02 — Modello dell'attrezzatura: preset rapidi espandibili e semantica reale dei requisiti (Opzione B)

- **Identificativo:** D-02 (Rif. M.3.2.0 punto 7.2)
- **Titolo:** Preset rapidi espandibili in checklist con override manuale e distinzione attrezzatura vs assenza carico esterno
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** Nel catalogo attuale `metconCandidateAdapter.ts` usa solo `bodyweightOnly` (`variant.equipment === 'corpo libero'`), ignorando il resto dell'inventario (`EquipmentType`). Inoltre `corpo libero` raggruppa varianti prive di carico esterno ma che richiedono attrezzi/strutture (es. `jump_rope_du`, `dip_parallele`, `handstand_pushup`, `burpees_over_bar`), mentre `sbarra` e `box_plyo` sono esclusi da `bodyweightOnly`.
- **Decisione:**
  1. Adottare **tre preset rapidi espandibili in checklist** con possibilità di override manuale:
     - **Solo corpo libero:** nessuna attrezzatura richiesta;
     - **Home gym essenziale:** combinazione domestica selezionabile, con preset iniziale orientato a manubri e kettlebell;
     - **Palestra completa:** disponibilità dell'attrezzatura supportata dal catalogo, modificabile dall'utente.
  2. Applicare le **distinzioni semantiche obbligatorie** tra:
     - *esercizio senza carico esterno* (es. lavoro calistenico o a corpo libero);
     - *esercizio senza attrezzatura* (eseguibile ovunque senza attrezzi né strutture);
     - *attrezzatura effettivamente disponibile* per l'utente.
     In particolare:
     - una trazione alla sbarra richiede una sbarra;
     - un dip richiede parallele o attrezzatura equivalente;
     - un salto con la corda richiede una corda;
     - un handstand push-up richiede una superficie/parete idonea;
     - un burpee over bar richiede un bilanciere o un ostacolo equivalente.
  3. **Non alterare retroattivamente il significato storico di `ExerciseVariant.equipment`.** La semantica dei requisiti effettivi di attrezzatura per il generatore dovrà essere definita separatamente e integrata in `INITIAL_EXERCISE_VARIANTS`, senza creare un catalogo parallelo.
  4. **Disponibilità non dichiarata != disponibilità illimitata:** il contratto (in continuità con `equipment.availabilityState: 'specified' | 'unspecified'` di `metconContext.ts`) deve distinguere almeno:
     - attrezzatura dichiarata disponibile;
     - attrezzatura dichiarata non disponibile;
     - attrezzatura non specificata.
     Il motore non deve inventare l'inventario dell'utente.
- **Alternative considerate:**
  - *Lista piatta multi-selezione senza preset:* attrito eccessivo nei flussi rapidi su smartphone.
  - *Riscrittura del campo `ExerciseVariant.equipment` storico:* rischierebbe effetti collaterali su statistiche bodyweight, filtri e snapshot storici.
- **Conseguenze positive:** UX mobile rapida (1 tocco sui preset + raffinamento granulare); fine dei falsi positivi in modalità "Solo corpo libero" (es. corda o parallele proposte senza attrezzi).
- **Compromessi e rischi:** Richiede un lavoro mirato sul catalogo nella fase `M.3.2.1-C` per separare la classificazione storica `equipment` dai requisiti effettivi di attrezzatura/ambiente del generatore.
- **Invarianti:** `INITIAL_EXERCISE_VARIANTS` resta l'unica fonte primaria del catalogo; gli snapshot storici `S1-R`/`S2` non vengono reinterpretati.
- **Fasi future interessate:** `M.3.2.1-C`, `M.3.2.2`, `M.3.2.3`, `M.3.2.6`.

---

### D-03 — Anti-ridondanza graduale e separazione `standalone` / `executed` / `planned` (Opzione B)

- **Identificativo:** D-03 (Rif. M.3.2.0 punto 7.3)
- **Titolo:** Soglie graduali differenziate tra contesto eseguito, pianificato e standalone
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** Escludere in blocco qualsiasi pattern toccato nella seduta rende rigido il generatore dopo un semplice riscaldamento o in schede full-body; al contrario, ignorare il lavoro svolto/previsto o trattare allo stesso modo pianificato ed eseguito viola il principio di integrità di IronTrack.
- **Decisione:** Adottare soglie graduali distinguendo rigorosamente i tre contesti:
  1. **Contesto `executed`:** rappresenta solo lavoro realmente completato e registrato. Il motore considera esposizione effettiva disponibile (volume, serie, pattern, gruppi muscolari quando determinabili), applica penalizzazione progressiva alla ridondanza, non tratta un singolo set leggero come esposizione consistente e non inventa carichi, RPE o fatica fisiologica.
  2. **Contesto `planned`:** rappresenta lavoro programmato nella scheda, non ancora eseguito. Il motore considera pattern e gruppi muscolari già allocati per ridurre sovrapposizioni non desiderate, non deduce fatica accumulata e non usa tonnellaggio o carichi numerici non disponibili (`maxLoad: null`, `tonnage: null` in `metconContextAnalyzer.ts`).
  3. **Dati storici incompleti (`S1-R`, `S1-U`, `S2`, `S3`):** preservare integralmente il contratto di `metconSemanticSnapshot.ts`:
     - `S1-R`: usa esclusivamente i dati semantici dello snapshot;
     - `S1-U`: non ricostruisce la semantica del movimento;
     - `S2`: non reinterpreta il movimento legacy tramite il catalogo corrente;
     - `S3`: tratta la classificazione come non affidabile e non inventa dati.
     L'assenza di dati non diventa mai `0`; non si assegnano bonus di recupero né penalità basate su dati non determinabili.
  4. **Soglie numeriche:** nessuna soglia definitiva (serie, tonnellaggio, carico, esposizione) viene fissata in questa fase; le soglie verranno calibrate nella fase di scoring tramite scenari di test e verifiche di sensibilità.
  5. **Intenzionalità di profilo:** un `ConditioningProfile` orientato a uno stimolo/distretto specifico può legittimamente privilegiarlo senza essere trattato come ridondanza accidentale.
- **Alternative considerate:**
  - *Esclusione booleana immediata di ogni pattern presente:* blocca eccessivamente le opzioni nelle schede miste.
  - *Uniformazione di `planned` ed `executed`:* confonderebbe intenzioni di scheda con lavoro svolto.
- **Conseguenze positive:** Risposte proporzionate all'effettivo carico di lavoro noto; piena coerenza con `MetconContextAnalysis`.
- **Compromessi e rischi:** La calibrazione delle soglie graduali e della gestione parziale (`S1-U`/`S3`) richiederà una suite dedicata di scenari di test in `M.3.2.2` e `M.3.2.3`.
- **Invarianti:** `executed` != `planned` != `standalone`; dati mancanti/non determinabili mai convertiti in `0`.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.3`, `M.3.2.5`, `M.3.2.6`.

---

### D-04 — Separazione tra Intensità/Densità target e Livello tecnico (Opzione B)

- **Identificativo:** D-04 (Rif. M.3.2.0 punto 7.4)
- **Titolo:** Disaccoppiamento tra impegno/densità (`controlled | challenging | peak`) e complessità tecnica (`beginner | intermediate | advanced`)
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** Nel codice attuale `GeneratorOptions.intensity` (`moderate | high | beast`) è inutilizzato e non esiste alcun controllo sul livello tecnico (`technicalComplexity` in M.1). Legare intensità metabolica e complessità tecnica su un unico selettore impedirebbe a un principiante di fare un WOD intenso ma semplice, o a un avanzato di fare lavoro tecnico a densità controllata.
- **Decisione:**
  1. **Intensità/densità target:** valori approvati `controlled | challenging | peak`. Descrivono impegno e densità desiderati (non una valutazione fisiologica misurata).
  2. **Livello tecnico:** valori approvati `beginner | intermediate | advanced`. Limita l'accesso a movimenti e varianti incompatibili (via `metconMetadata.technicalComplexity`), indipendentemente dall'intensità richiesta (es. `beginner` + `challenging` esclude `snatch_bilanciere`, `muscle_up`, `power_clean_bilanciere`). Il livello tecnico non può essere dedotto automaticamente dall'intensità.
  3. **Retrocompatibilità input legacy:** i valori esistenti di `GeneratorOptions.intensity` devono restare mappabili tramite adapter compatibile secondo questa tabella iniziale:
     | Valore legacy | Nuovo valore target |
     |---|---|
     | `moderate` | `controlled` |
     | `high` | `challenging` |
     | `beast` | `peak` |
     Il mapping serve esclusivamente per la retrocompatibilità degli input/test esistenti e **non** autorizza a mantenere `beast` come nuova opzione UI.
- **Alternative considerate:**
  - *Singola scala combinata intensità + difficoltà tecnica:* accoppia in modo errato capacità tecnica e densità metabolica.
- **Conseguenze positive:** Sicurezza tecnica indipendente dallo stimolo metabolico; nomenclatura coerente con il tono serio di IronTrack.
- **Compromessi e rischi:** Richiede la definizione chiara dei default quando un chiamante legacy passa solo `intensity` senza livello tecnico (da gestire nel contratto di `GenerationRequest` in `M.3.2.2`).
- **Invarianti:** Un'intensità elevata non abilita mai movimenti oltre il livello tecnico consentito.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.3`, `M.3.2.4`, `M.3.2.5`, `M.3.2.6`.

---

### D-05 — Tassonomia iniziale di cinque Conditioning Profiles (aggiornata con Amendment M.4.3.2)

- **Identificativo:** D-05 (Rif. M.3.2.0 punto 7.5)
- **Titolo:** Cinque profili iniziali di condizionamento basati su regole esplicite
- **Data:** 2026-12-17 (amendment tassonomico: 2026-12-22 in `M.4.3.2`)
- **Stato:** `accepted` (testo originario `M.3.2.1-D` preservato integralmente; precisazione vincolante sotto in **Amendment M.4.3.2**)
- **Fase di adozione:** `M.3.2.1-D` (amendment: `M.4.3.2`)
- **Contesto e problema:** Senza un profilo di condizionamento, `generateRandomMetcon` estrae movimenti senza sapere se l'utente cerca resistenza aerobica, lavoro lattacido, densità di forza, potenza esplosiva o scarico a basso impatto.
- **Decisione (originaria `M.3.2.1-D`):** È approvata una tassonomia iniziale chiusa di **cinque profili** (nessun profilo aggiuntivo in questa fase):
  1. **`aerobic_endurance`**: capacità aerobica, lavoro ciclico sostenibile, gestione del ritmo, continuità dello sforzo.
  2. **`metabolic_threshold`**: lavoro metabolico impegnativo, densità elevata, transizioni contenute, gestione di uno sforzo sostenuto e intenso.
  3. **`strength_endurance`**: resistenza muscolare, mantenimento della qualità esecutiva sotto volume, combinazione di pattern di forza e condizionamento.
  4. **`power_sprint`**: potenza, esplosività, intervalli brevi, recuperi coerenti con l'alta intensità, attenzione alla complessità tecnica.
  5. **`low_impact_aerobic`**: lavoro aerobico controllato, contenimento dell'impatto articolare, attenzione al carico lombare e assiale, preferenza per modalità cicliche e movimenti a impatto contenuto.
  - **Regole comuni:** i profili sono configurazioni di regole esplicite e testabili (stimolo target, formati preferiti, caratteristiche lavoro/recupero, preferenze di pattern, preferenze su complessità tecnica, carico/impatto, presenza o meno di movimenti ciclici), **non** semplici etichette descrittive.
  - Le preferenze del profilo **non** diventano automaticamente hard constraints.
  - Il profilo è sempre modificabile dall'utente; un eventuale profilo suggerito dal contesto deve essere dichiarato esplicitamente come suggerimento e mai presentato come scelta utente.
  - Nessun peso numerico di scoring né parametro fisiologico viene fissato in questo ADR.
- **Alternative considerate (`M.3.2.1-D`):**
  - *4 profili senza `low_impact_aerobic`:* coprirebbe meno efficacemente i contesti ad alta fatica/impatto pregresso (es. `playedVolleyballFriday` o limitazioni articolari).
  - *Tassonomia estesa (>6 profili):* frammenterebbe eccessivamente UX e test su un catalogo di ~72 movimenti auto-eleggibili/condizionali.
- **Conseguenze positive:** Copertura chiara degli stimoli principali mantenendo semplicità decisionale su mobile.
- **Compromessi e rischi:** La calibrazione delle preferenze per ciascun profilo richiederà scenari di validazione dedicati rispetto ai formati supportati (`amrap`, `for_time`, `emom`, `rounds_cap`, `tabata`).
- **Invarianti:** Esattamente 5 profili in M.3.2; preferenze di profilo separabili dai vincoli hard salvo regole esplicite di sicurezza.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.3`, `M.3.2.4`, `M.3.2.5`, `M.3.2.6`, `M.4.3.2`, `M.4.3.3`.

#### Amendment M.4.3.2 (2026-12-22) — Decision Gate tassonomico (approvato, non implementato)

A seguito dell'audit read-only `M.4.3.1` e della decisione esplicita dell'utente, `D-05` viene formalmente precisata come segue **senza cancellare la decisione originaria né modificare il codice applicativo**:

1. **Conservazione dei cinque ID canonici:** restano invariati e non rinominati tutti gli attuali ID (`aerobic_endurance`, `metabolic_threshold`, `strength_endurance`, `power_sprint`, `low_impact_aerobic`).
2. **Quattro profili principali di stimolo:**
   - `aerobic_endurance` — Resistenza aerobica (lavoro continuo e sostenibile).
   - `metabolic_threshold` — Soglia metabolica / condizionamento glicolitico.
   - `strength_endurance` — Resistenza alla forza / muscolare locale.
   - `power_sprint` — Potenza / sprint, con futura differenziazione operativa rispetto ai protocolli ad ampio recupero.
3. **Quinto ID mantenuto per compatibilità transitoria:** `low_impact_aerobic` **non** viene rimosso né deprecato in runtime in questa fase. La **direzione futura approvata** (non ancora implementata) è separare il basso impatto come **modificatore trasversale** (`low_impact`) combinabile con i profili principali.
4. **Divieto di nuovi profili in questa fase:** non introdurre `general_conditioning`, `aerobic_power`, `alactic_power`, `mixed_modal` o `work_capacity` come nuovi ID nel registry.
5. **Default standalone confermato:** `aerobic_endurance` rimane `DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID` quando l'utente non seleziona esplicitamente un profilo in modalità `standalone`. Nessun profilo neutro alternativo viene introdotto.
6. **`power_sprint` e Tabata (direzione futura / questione aperta):**
   - `power_sprint` rimane l'ID canonico; la sua **futura** semantica dovrà rappresentare sforzi esplosivi brevi con recuperi adeguati, non semplicemente un WOD continuo ad alta intensità. *Oggi il motore non garantisce ancora recuperi alattacidi adeguati.*
   - **Tabata 20"/10" non deve essere considerato un protocollo alattacido.** La corretta collocazione di `tabata` (inclusa la sua presenza attuale in `power_sprint.preferredFormats`) è demandata alla futura specifica dei protocolli e dei contratti temporali (`M.4.3.3`).
7. **Direzione futura per `low_impact`:** dovrà distinguere esplicitamente tra:
   - *preferenza soft* per movimenti a basso impatto;
   - *limitazione esplicitamente dichiarata dall'utente*, che può richiedere un vincolo hard.
   Non vengono fissate soglie fisiologiche né criteri clinici arbitrari.

---

### D-06 — Degradazione controllata a due livelli con selezione Pareto pura (Opzione B — aggiornata in M.3.2.9.3.7)

- **Identificativo:** D-06 (Rif. M.3.2.0 punto 7.6)
- **Titolo:** Rilassamento controllato e tracciato a 2 livelli (L1, L2 oltre al tentativo nominale L0) con selezione Pareto pura e fallimento esplicito garantito
- **Data:** 2026-12-17 (aggiornata il 2026-12-21 in `M.3.2.9.3.7`)
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D` (revisione definitiva: `M.3.2.9.3.7`)
- **Contesto e problema:** Quando attrezzatura, limitazioni e contesto restringono il pool candidati (in particolare in modalità `Solo corpo libero` dove oggi esistono solo 3 varianti cardio), il generatore deve evitare sia fallimenti evitabili sia aggiramenti opachi dei vincoli. L'audit `M.3.2.9.3.6` ha inoltre chiarito che un ipotetico terzo livello di attenuazione delle penalizzazioni soft risulterebbe incoerente con una selezione Pareto pura priva di soglie minime di qualità o pesi compositi: le preferenze soft sono già negoziate direttamente sulla frontiera Pareto, e il rilassamento delle sole preferenze soft non può generare composizioni hard-valide assenti.
- **Decisione:** Approvata una strategia sequenziale di degradazione controllata composta esclusivamente da **due livelli di fallback oltre al tentativo nominale L0**, senza **mai** violare alcun hard constraint e senza **mai** aggirare le opzioni esplicite dell'utente:
  - **L0 — Generazione nominale:** applica le opzioni e le preferenze ordinarie, rispetta tutti i vincoli hard e seleziona tramite frontiera Pareto multidimensionale tra le composizioni validate.
  - **Livello 1 (L1) — Riduzione della composizione:** passare da 3 a 2 movimenti funzionali **solo** se il formato e la richiesta lo consentono (`functionalCount` non esplicitato dall'utente), rispettando tutte le altre opzioni e i vincoli hard e registrando l'adattamento nella spiegazione.
  - **Livello 2 (L2) — Ammissione di varianti `conditional`:** consentire varianti marcate `conditional` **solo** quando `allowConditional` non è esplicitato come `false` e tutte le condizioni specifiche di eleggibilità (`eligibilityRestrictions`, `allowedFormats`, livello tecnico, attrezzatura, assenza di limitazioni incompatibili) sono soddisfatte; mai utilizzare `allowConditional` come sblocco indiscriminato.
  - **Gestione delle preferenze soft (nessun Livello 3):** non esiste un terzo livello di rilassamento delle penalizzazioni soft. I compromessi sulle preferenze soft vengono negoziati direttamente dalla selezione Pareto multidimensionale, mantenendo attive tutte le dimensioni previste dal contratto in ogni livello di fallback (`L0`, `L1`, `L2`) senza rimuoverle o disattivarle e senza introdurre soglie di accettabilità o punteggi compositi ponderati.
  - **Dati non valutabili e assenza di fallback artificiali:** l'assenza di dati valutabili (`not_evaluable` / `not_applicable` / `null`) non equivale mai a punteggio `0` e non determina automaticamente il fallimento della generazione se esistono composizioni hard-valide.
  - **Condizioni di fallimento:** se nessuna composizione valida rimane disponibile dopo L0 e i livelli ammessi (L1, L2), restituire uno stato incompleto esplicito indicando i vincoli che hanno esaurito il pool e i livelli di degradazione tentati; **non** inventare movimenti o prescrizioni, **non** sostituire automaticamente il formato richiesto, **non** rimuovere uno slot cardio obbligatorio e **non** presentare una composizione non validata come WOD completo.
- **Alternative considerate:**
  - *Fallimento immediato senza alcun adattamento:* aumenta i vicoli ciechi anche quando un WOD valido a 2 movimenti o con una variante `conditional` idonea è disponibile.
  - *Fallback silenzioso su movimenti estranei o cambio formato automatico:* viola trasparenza e controllo utente.
  - *Terzo livello di riduzione delle penalizzazioni soft (scartato in `M.3.2.9.3.7`):* richiederebbe soglie minime, priorità o coefficienti di attenuazione arbitrari incompatibili con la selezione Pareto pura (`totalScore === null`), oppure si ridurrebbe alla rimozione impropria di dimensioni dalla frontiera Pareto.
- **Conseguenze positive:** Alta affidabilità operativa in contesti vincolati, piena coerenza con la selezione Pareto multidimensionale pura, assenza di rivalidazioni ridondanti e tracciabilità esplicita.
- **Compromessi e rischi:** La qualità relativa tra composizioni hard-valide resta affidata interamente alle dimensioni Pareto esistenti e al tie-break deterministico seedato, senza filtri di soglia minima sulle dimensioni soft.
- **Invarianti:** Ogni degradazione applicata (L1, L2) è visibile e tracciabile; gli hard constraints e le opzioni esplicite utente restano invalicabili in ogni livello; tutte le dimensioni Pareto restano sempre attive.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.4`, `M.3.2.5`, `M.3.2.6`, `M.3.2.9.3.7`.

---

## 3. Decisioni architetturali derivate

### DA-01 — Separazione tra `CandidateEvaluation` e `CompositionEvaluation`

- **Identificativo:** DA-01 (Rif. prompt M.3.2.1-D §4.1)
- **Titolo:** Distinzione obbligatoria tra valutazione del singolo candidato e valutazione della composizione
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** Nel codice attuale il punteggio/selezione avviene per singolo slot pescando da 3 bucket senza valutare le interazioni tra i movimenti scelti (es. `thruster_bilanciere` + `push_press_db` che saturano entrambi spinta verticale e spalle).
- **Decisione:**
  - **`CandidateEvaluation`** valuta il singolo movimento rispetto a profilo, contesto, compatibilità tecnica, pattern, carico/impatto, prescrizioni compatibili e preferenze utente; distingue esplicitamente candidato ammesso vs escluso, motivazioni di esclusione e componenti dello score (presenti **solo** se ammesso).
  - **`CompositionEvaluation`** valuta la combinazione nel suo insieme rispetto a duplicati e gruppi di equivalenza, sovrapposizione di pattern, complementarietà, ridondanza intra-WOD, distribuzione muscolare, stress biomeccanico aggregato, attrezzatura e transizioni, coerenza del formato, densità/prescrizioni, durata e fattibilità temporale.
  - Un buon punteggio individuale non garantisce l'inserimento nel WOD; la qualità della composizione non è la somma aritmetica degli score individuali.
- **Alternative considerate:** *Greedy per singolo slot:* semplice ma incapace di prevenire ridondanze incrociate e colli di bottiglia intra-WOD.
- **Conseguenze positive:** Consente di valutare coppie/triplette bilanciate ed evitare sovraccarichi locali emergenti.
- **Compromessi e rischi:** Richiede un passo combinatorio/costruttivo ordinato e deterministico.
- **Invarianti:** `scoreBreakdown` individuale esiste solo per candidati ammessi dal filtraggio hard.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.3`, `M.3.2.4`.

---

### DA-02 — Prevenzione del Double Counting su tre dimensioni ortogonali

- **Identificativo:** DA-02 (Rif. prompt M.3.2.1-D §4.2)
- **Titolo:** Separazione dello scoring in Pattern motorio, Stress biomeccanico sistemico e Distribuzione muscolare residua
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** `muscleGroups.ts` deriva muscoli fortemente correlati ai pattern motori. Penalizzare simultaneamente per pattern, gruppo muscolare primario e una generica penalità di distretto distorce il ranking.
- **Decisione:** Formalizzare tre dimensioni distinte e non sovrapposte:
  1. **Pattern motorio:** valuta copertura e ridondanza dei pattern (`MovementPattern`, primari e secondari).
  2. **Stress biomeccanico sistemico:** valuta separatamente `lumbarLoad`, `axialLoad` e `jointImpact`.
  3. **Distribuzione muscolare residua:** interviene sui sovraccarichi locali secondari non rappresentati adeguatamente dal solo pattern motorio (es. presa/avambracci o deltoidi attraverso movimenti diversi).
- **Esempio concreto (catalogo IronTrack):**
  - *Scenario di contesto:* l'utente ha appena eseguito 4 serie pesanti di `back_squat` (pattern `squat`, muscoli `gambe` + `glutei`, `lumbarLoad: 'high'`, `axialLoad: 'high'`).
  - *Comportamento errato (double counting):* penalizzare `air_squat` (che ha `lumbarLoad: 'none'`, `axialLoad: 'none'`, `jointImpact: 'low'`) tre volte — per pattern `squat`, per muscolo `gambe` e per una penalità generica "arti inferiori" — rendendo quasi indistinguibile la penalità tra `air_squat` e uno stacco/squat caricato assialmente, o schiacciando ingiustificatamente anche movimenti a basso stress sistemico.
  - *Comportamento atteso:* la dimensione **Pattern** registra l'esposizione già presente su `squat` (in misura graduata), la dimensione **Stress biomeccanico sistemico** penalizza fortemente nuovi stimoli ad alto `lumbarLoad`/`axialLoad` (es. `kb_swing` pesante o `stacco_manubri`) lasciando invece integro il margine di stress sistemico su `air_squat` / `box_step_up` a carico nullo, e la dimensione **Distribuzione muscolare residua** verifica eventuali sovraccarichi locali secondari non catturati dal pattern (es. sovraccarico simultaneo su presa/avambracci o spalle tra più stazioni).
- **Alternative considerate:** *Somma piatta di penalità su pattern + muscoli primari + categorie:* produce amplificazioni non lineari difficili da tarare.
- **Conseguenze positive:** Ranking interpretabile e sensibilità ai pesi controllabile in sede di test.
- **Compromessi e rischi:** Richiede documentazione chiara dei confini tra dimensione pattern e muscolare residua nella fase di scoring.
- **Invarianti:** Uno stesso fenomeno di carico primario non viene contato come tre penalità indipendenti.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.3`, `M.3.2.4`.

---

### DA-03 — Pipeline architetturale a 11 stadi con validazione post-ottimizzazione

- **Identificativo:** DA-03 (Rif. prompt M.3.2.1-D §4.3)
- **Titolo:** Sequenza canonica di esecuzione del motore METCON
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** Nel generatore attuale, la scalatura delle prescrizioni avviene *prima* del calcolo della durata effettiva EMOM e senza verificare coerenza finale di timing, densità o duplicati semantici.
- **Decisione:** Il futuro motore deve eseguire questa sequenza canonica:
  1. Normalizzazione della `GenerationRequest`.
  2. Risoluzione del `ConditioningProfile`.
  3. Preparazione del `GenerationContext`.
  4. Costruzione delle `GenerationConstraints`.
  5. Hard filtering dei candidati.
  6. Valutazione individuale dei candidati (`CandidateEvaluation`).
  7. Costruzione delle `CompositionProposal`.
  8. Ottimizzazione e prescrizione formato-consapevole (allineata a durata effettiva e formato reale).
  9. **Hard validation finale della composizione** (dopo l'ottimizzazione delle prescrizioni).
  10. Ranking deterministico delle composizioni valide.
  11. Explainability strutturata.
  È ammessa una validazione strutturale preliminare in Fase 7 per evitare combinazioni palesemente invalide, ma **non sostituisce** la validazione finale della Fase 9 sul WOD realmente restituito.
- **Alternative considerate:** *Validare solo prima dello scaling prescrizioni:* non intercetterebbe durate EMOM incompatibili o volumi irrealistici per il formato.
- **Conseguenze positive:** Ogni WOD restituito come completo è certificato su struttura, timing e prescrizioni effettive.
- **Compromessi e rischi:** Richiede interfacce pulite tra Fase 7, 8 e 9 per supportare anche i livelli di degradazione controllata.
- **Invarianti:** La validazione finale precede sempre il ranking e la consegna all'utente.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.3`, `M.3.2.4`, `M.3.2.5`.

---

### DA-04 — Determinismo e riuso di `metconSeed.ts`

- **Identificativo:** DA-04 (Rif. prompt M.3.2.1-D §4.4)
- **Titolo:** Riproducibilità stretta e riuso esclusivo del PRNG esistente
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** L'introduzione di scoring, ranking multiplo e degradazione non deve introdurre non-determinismo o dipendenze dall'ordine di inserimento nel catalogo.
- **Decisione:** A parità di richiesta, contesto, catalogo, profilo, versione delle regole e `seed`, il risultato deve essere identico e riproducibile. Lo scoring e la composizione non devono usare `Date.now()`, `Math.random()` o dipendere dall'ordine accidentale degli array (ordinamento canonico obbligatorio). Tutte le scelte casuali controllate e il tie-breaking riproducibile devono riutilizzare il PRNG deterministico già presente in `src/utils/metconSeed.ts` (`createMulberry32Prng` + `hashSeedToUint32` + `normalizeGeneratorSeed`). Non va introdotto un nuovo sistema PRNG.
- **Alternative considerate:** *Introdurre un nuovo PRNG o tie-breaking casuale non seedato:* romperebbe i contratti di determinismo e i test M.1.1b.1 / M.3.1.
- **Conseguenze positive:** Piena continuità con `MetconGenerationMetadata` (`seed`, `seedOrigin`, `catalogFingerprint`, `rulesVersion`).
- **Compromessi e rischi:** La versione delle regole (`rulesVersion`) dovrà evolvere in modo controllato quando cambia la logica del generatore.
- **Invarianti:** Zero `Math.random()` e zero dipendenza temporale nella logica di selezione/scoring.
- **Fasi future interessate:** `M.3.2.2` .. `M.3.2.5`.

---

### DA-05 — Explainability tracciabile dai soli eventi della pipeline

- **Identificativo:** DA-05 (Rif. prompt M.3.2.1-D §4.5)
- **Titolo:** Spiegazione strutturata derivata esclusivamente da decisioni registrate
- **Data:** 2026-12-17
- **Stato:** `accepted`
- **Fase di adozione:** `M.3.2.1-D`
- **Contesto e problema:** Una spiegazione scollegata dai calcoli reali o ricca di affermazioni fisiologiche non misurate ingannerebbe l'utente e violerebbe il principio di verità di IronTrack.
- **Decisione:** `GenerationExplanation` deve derivare esclusivamente da eventi, vincoli e decisioni effettivamente registrati nella pipeline, comunicando: perché un movimento è stato scelto, quale stimolo persegue il WOD, quali ridondanze sono state evitate, quali vincoli e compromessi hanno influenzato la composizione, se è intervenuta una degradazione controllata e quali informazioni contestuali erano incomplete (`S1-U`/`S2`/`S3` o campi mancanti). È vietato produrre affermazioni fisiologiche non supportate o dichiarare "recuperato" un distretto quando i dati non lo consentono.
- **Alternative considerate:** *Testi statici per formato:* non spiegano né l'adattamento al contesto né eventuali degradazioni.
- **Conseguenze positive:** Coerenza totale tra ciò che il motore fa e ciò che mostra all'utente.
- **Compromessi e rischi:** Richiede la raccolta di trace strutturati lungo le fasi 4–10 della pipeline.
- **Invarianti:** Nessuna affermazione fisiologica non dimostrata nei dati osservabili.
- **Fasi future interessate:** `M.3.2.2`, `M.3.2.5`, `M.3.2.6`.

---

## 4. Invarianti semantiche e confini di persistenza da preservare

Tutte le fasi M.3.2 restano vincolate alle seguenti invarianti già consolidate nel repository:

1. **Distinzione dei contesti:** `standalone` (nessun lavoro precedente attribuito alla seduta), `executed` (solo lavoro effettivamente completato e registrato) e `planned` (lavoro programmato, non ancora eseguito) non devono mai essere confusi.
2. **Distinzione dei dati mancanti:** `0` esplicito, `null`, `undefined`/assenza legacy, dato `unavailable` (non determinabile) e dato non valido devono restare distinti senza conversioni automatiche verso `0`.
3. **Preservazione snapshot METCON (`S1-R`, `S1-U`, `S2`, `S3`):** invariati rispetto a `ADR 001` e `metconSemanticSnapshot.ts`; nessuna ricostruzione retroattiva della semantica storica tramite il catalogo corrente.
4. **Ruolo esclusivamente propositivo del motore e controllo utente:** il motore propone, non applica automaticamente. Non deve modificare lavoro già completato, avviare o fermare autonomamente una seduta, scrivere direttamente nello storico, modificare backup o introdurre campi persistenti senza fase dedicata. Le future azioni UI di blocco (`lock`), sostituzione (`swap`) o rigenerazione parziale dovranno mantenere separata l'identità temporanea UI dai dati persistiti.

---

## 5. Rapporto con la roadmap M.3.2 – M.4.3

| Fase | Obiettivo | Stato |
|---|---|---|
| **M.3.2.1-D** | Formalizzazione originaria delle decisioni `D-01` .. `D-06` e `DA-01` .. `DA-05` | Completata (storia documentale preservata) |
| **M.3.2.1-C – M.3.2.9.2** | Catalogo, hard filter restriction-aware, contratti `metconEngine`, profili, `ContextBridge`, `ConstraintBuilder` (cfr. `ADR 003`) | Implementata e verificata |
| **M.3.2.9.3.1 – M.3.2.9.3.8** | Scoring multidimensionale, selezione Pareto pura, rimozione D-06 Livello 3 (`M.3.2.9.3.7`), budget globale e deduplicazione validazioni (`M.3.2.9.3.8`) | Implementata e verificata |
| **M.4.0** | Audit tecnico-funzionale read-only del motore | Completata (solo analisi) |
| **M.4.1** | Coerenza semantica, sinergia contesto e coerenza scoring | Implementata e verificata |
| **M.4.2** | Integrazione UI delle opzioni core (`profileId`, `intensity`, `userLevel`), trasparenza `profileSource` e diagnostica formati non supportati | Implementata e verificata |
| **M.4.3.1** | Audit del registry profili e analisi tassonomica read-only | Completata (solo analisi) |
| **M.4.3.2** | Decision Gate: amendment `D-05`, separazione profili/modificatori e riallineamento ADR 001–003 e `docs/README.md` | Completata (solo documentazione) |
| **M.4.3.3.1** | Protocol Semantics Audit read-only (temporizzazione, protocolli, `workRestCharacter`, prescrizione e fattibilità temporale) | Completata (solo analisi) |
| **M.4.3.3.2** | Specifica architetturale *Protocol & Timing Contracts* (cfr. `§6` e `ADR 003` `§7`) | Completata (solo documentazione) |
| **M.4.3.3.3** | Implementazione P0 dei contratti Protocol & Timing (`temporalFeasibility`, `protocolCoherence`, `workRestCharacter`, validazione temporale EMOM, disaccoppiamento AMRAP/For Time da `durationMin`, bump a `'2.1.0'`) | Implementata e verificata (auditata con riserve in `M.4.3.3.3-R1`) |
| **M.4.3.3.3-R2** | Correzioni mirate post-audit: singola leva `intensity` su round `for_time` (3/4/5), diagnostica violazioni hard EMOM in `evaluateProtocolProfileCoherence()`, completamento test EMOM/Power Sprint, riallineamento ADR/`README` (`METCON_GENERATOR_RULES_VERSION = '2.2.0'`) | **Corrente — implementata** |
| **Fase successiva — Duration Engine** | Motore deterministico di fattibilità temporale (durata reale vs nominale) | Direzione futura — **non implementata** |
| **Fase successiva — Low Impact Modifier** | Contratto trasversale `low_impact`, compatibilità coi 5 ID esistenti, distinzione preferenza soft vs limitazione dichiarata | Direzione futura — **non implementata** |
| **Fase successiva — Generation Metadata** | Valutazione persistenza opzionale retrocompatibile di `profileId`, `profileSource`, `intensity` (storico, backup, PDF) | Questione aperta — **non implementata** |

> **Nota storica:** i riferimenti alle vecchie sotto-fasi `M.3.2.2` – `M.3.2.6` nei singoli campi delle decisioni originarie del 2026-12-17 sono conservati per tracciabilità storica; la corrispondenza reale nello sviluppo è riflessa nella tabella sopra. `INITIAL_EXERCISE_VARIANTS` resta l'unica fonte primaria del catalogo.

---

## 6. Specifica architetturale M.4.3.3.2 — Protocol & Timing Contracts (solo documentazione)

I dettagli tecnici completi (incluse tabelle operative, verifica `timeCapSec`/`durationSec`, architettura a quattro responsabilità e compatibilità legacy) sono formalizzati in `docs/adr/003-metcon-engine-context-and-profile-contracts.md` **`§7`**. Questa sezione registra lo **stato decisionale** delle scelte collegate, senza sovrascrivere decisioni già approvate:

| Tema | Stato in `M.4.3.3.2` | Sintesi |
|---|---|---|
| Tassonomia 5 ID (4 principali + `low_impact_aerobic` transitorio) e default `aerobic_endurance` | **Approvata in precedenza (`M.4.3.2`)** | Nessuna aggiunta, rimozione o rinomina. |
| Tabata 20"/10" non considerato alattacido | **Approvata in precedenza (`M.4.3.2`)** | Non può essere usato come sinonimo di lavoro alattacido per `power_sprint`. |
| Separazione Stimolo / Profilo / Protocollo / Prescrizione | **Approvata a livello concettuale (`ADR 001` §2.3)** | Nessun nuovo tipo introdotto. |
| Tabata mantenuto solo nei flussi manuali/editor | **Proposta progettuale (da approvare)** | Nessuna generazione automatica; nessuna associazione automatica a `metabolic_threshold` o `power_sprint` (solo 2 varianti opt-in in catalogo, nessuna regola multi-esercizio o pausa inter-blocco). |
| Rounds Cap nella generazione automatica | **Decisione sospesa** | Non dichiarato equivalente a `for_time`; non assume recuperi obbligatori; integrazione sospesa finché non emerge una semantica chiaramente distinta da `for_time`. |
| Contratti distinti AMRAP vs For Time + requisiti nota di pacing | **Proposta progettuale (da approvare)** | Evitare la stessa scalatura lineare per entrambi i formati e le stime aritmetiche per-giro non qualificate. |
| Recupero residuo EMOM come concetto esplicito | **Proposta progettuale (da approvare)** | Separare durata intervallo, finestra lavoro, tempo prescritto e recupero residuo (senza soglie/percentuali arbitrarie). |
| Stati conservativi `Temporal Feasibility` (`evaluable` / `partially_evaluable` / `not_evaluable`) | **Proposta progettuale (da approvare)** | Assenza di dati = non valutabile (mai positiva, mai `null → 0`). |
| Modello di intervalli `workSec`/`restSec` autonomo per METCON | **Proposta progettuale (da approvare)** | Separato da `CardioIntervalConfig`; nessuna durata/rapporto arbitrario introdotto ora. |
| Risoluzione semantica `durationSec` / `timeCapSec` / `targetRounds` | **Questione aperta / compatibilità preservata** | Nessuna modifica retroattiva ai campi persistiti o ai preset `defaultProgram.ts` (`540` vs `600`). |

### Aggiornamento implementativo `M.4.3.3.3` / `M.4.3.3.3-R2` (`rulesVersion = '2.2.0'`)

- **Semantica `for_time` approvata (`R2`):** `intensity` modula esclusivamente il numero di round (`controlled -> 3`, `challenging -> 4`, `peak -> 5`), mentre la prescrizione quantitativa per movimento è indipendente sia da `intensity` sia da `durationMin`; `timeCapSec` conserva il ruolo esclusivo di limite temporale massimo.
- **`workRestCharacter` operativo (diagnostica e priorità formato):** valutato a runtime da `evaluateWorkRestCharacterFormatCoherence()` e `evaluateProtocolProfileCoherence()` in `metconTiming.ts` e usato per ordinare i formati in `selectCandidateFormatOrder()` (`metconGenerator.ts`).
- **`power_sprint` e EMOM:** per `short_burst_high_rest`, EMOM costituisce soltanto un'approssimazione strutturata (`partial_approximation`, `satisfiesWorkRestCharacter: false`); in assenza di un protocollo dedicato `workSec/restSec`, eventuali fallback continui (`for_time`/`amrap`) restano `incompatible`.
- **`isCertifiedFeasible` vs stimolo fisiologico:** `isCertifiedFeasible` attesta esclusivamente la compatibilità temporale esplicita della griglia EMOM quando tutti i movimenti sono prescritti in `secondi` e senza violazioni hard; **non** certifica l'adeguatezza fisiologica dello stimolo.
- **Esposizione UI ancora futura:** i metadati diagnostici (`reasons`, `temporalFeasibility`, `protocolCoherence`, `engineCapabilityLimit`) sono prodotti su `GeneratedMetcon` in memoria ma non ancora renderizzati dai componenti UI.

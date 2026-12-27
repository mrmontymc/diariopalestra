# Matrice di Accettazione Tecnica METCON R5

- **Documento:** `R5-P2-metcon-acceptance-matrix`
- **Fase:** `M.4.3.4-R5-P2`
- **Specifica di Riferimento:** `docs/adr/ADR-M434-R5-P2-metcon-interval-technical-specification.md`
- **ADR Concettuale:** `docs/adr/ADR-M434-R5-P1-metcon-interval-generator-architecture.md`
- **Data:** 27 dicembre 2026
- **Stato:** `formalized (acceptance matrix)`

---

## 1. Guida all'Utilizzo e Livelli di Severità

La presente matrice definisce i criteri di collaudo e accettazione per le fasi esecutive R5.1, R5.2, R5.3 e per l'audit finale indipendente R5.4.  
Tutti i test devono essere implementati come test automatici in TypeScript / Vitest.

### Livelli di Priorità
- **P0 (Bloccante):** Violazione di integrità dei dati, contratti di dominio non rispettati, mancato determinismo, fallimento build o compilazione TypeScript.
- **P1 (Grave):** Incoerenza fisiologica o temporale, superamento non controllato del budget di validazione, regressione su formati esistenti.
- **P2 (Medio/Minore):** Imprecisione nei messaggi diagnostici, warning non gestiti, difetti visivi secondari nei controlli.

---

## 2. Area A: Contratti di Dominio INTERVAL R4

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-CON-01** | `repeatMode: 'full_sequence'` valido | Dominio R4 attivo | `MetconIntervalSequenceSpec` con `repeatMode: 'full_sequence'`, `rounds: 3`, 3 stazioni con `order: 0, 1, 2` senza `station.rounds`. | `validateIntervalSequence` restituisce 0 errori; `buildIntervalExecutionPlan` espande 9 step di lavoro ordinati per round (1-1, 1-2, 1-3, 2-1...). | Non espandere tutti i round o alterare l'ordine delle stazioni. | Unit / **P0** | R5.2 |
| **TC-CON-02** | `station.rounds` vietato in `full_sequence` | Dominio R4 attivo | Spec con `repeatMode: 'full_sequence'` e una stazione con `rounds: 2`. | `validateIntervalSequence` fallisce con errore contenente `"rounds è consentito solo con repeatMode=\"per_station\""`. | Accettare silenziosamente o ignorare il campo `station.rounds`. | Unit / **P0** | R5.2 |
| **TC-CON-03** | `repeatMode: 'per_station'` con override round | Dominio R4 attivo | Spec con `repeatMode: 'per_station'`, `sequence.rounds: 3`, stazione 0 con `rounds: 4`, stazione 1 senza rounds. | Stazione 0 esegue 4 ripetizioni consecutive; Stazione 1 esegue 3 ripetizioni consecutive. Nessun riposo implicito tra le ripetizioni della stessa stazione. | Inserire riposi non richiesti tra le ripetizioni consecutive della stessa stazione. | Unit / **P0** | R5.2 |
| **TC-CON-04** | Rifiuto combinazione ambigua `per_station` + `between_rounds` | Dominio R4 attivo | Spec con `repeatMode: 'per_station'` e `restMode: 'between_rounds'`. | `validateIntervalSequence` fallisce con errore `"Combinazione non ammessa: repeatMode=\"per_station\" con restMode=\"between_rounds\" è semanticamente ambigua."`. | Eseguire o fallback silenzioso su altro restMode. | Unit / **P0** | R5.2 |
| **TC-CON-05** | Regole `includeFinalRest` per restMode | Dominio R4 attivo | Test con `none`, `after_each_station`, `after_sequence`, `between_rounds`. | - `none`: `includeFinalRest=true` rifiutato.<br>- `between_rounds`: `includeFinalRest=true` rifiutato.<br>- `after_each_station`: default false.<br>- `after_sequence`: default true. | Includere riposo finale dopo l'ultimo round con `between_rounds`. | Unit / **P0** | R5.2 |
| **TC-CON-06** | Stazione a prescrizione senza `workSec` | Dominio R4 attivo | Stazione con `completionTrigger: 'prescription'` e `repsNum: 15`. | `validateIntervalSequence` accetta la stazione. Se viene aggiunto `workSec: 30`, il validatore fallisce con `"a prescrizione non deve dichiarare workSec implicito"`. | Inventare una durata temporale per una stazione a ripetizioni. | Unit / **P0** | R5.2 |

---

## 3. Area B: Policy Temporale & Rimozione Vincolo 9–15 Minuti

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-DUR-01** | Accettazione durata breve INTERVAL ($< 9\text{ min}$) | Modulo `metconDurationPolicy` attivo | Richiesta INTERVAL con `durationMin: 6`, 3 stazioni (20" work / 40" rest = 60" per round), 6 round. | Workout generato con successo: `durationMin = 6`, `timeCapSec = 360`, `durationEvaluability = 'evaluable'`. | Rifiutare la richiesta con errore "compreso tra 9 e 15 minuti". | Integration / **P0** | R5.1 |
| **TC-DUR-02** | Accettazione durata estesa AMRAP ($> 15\text{ min}$) | Modulo `metconDurationPolicy` attivo | Richiesta AMRAP con `durationMin: 20` su profilo `aerobic_endurance`. | Workout generato con successo: `durationMin = 20`, `timeCapSec = 1200`, `prescribedDurationSec = 1200`. | Bloccare la generazione o troncare forzatamente a 15 minuti. | Integration / **P0** | R5.1 |
| **TC-DUR-03** | Accettazione durata estesa EMOM | Modulo `metconDurationPolicy` attivo | Richiesta EMOM con `durationMin: 24`, 4 movimenti, 6 round. | Workout generato con successo: `durationMin = 24`, `timeCapSec = 1440`, `emomTotalIntervals = 24`. | Fallire la validazione a causa del vecchio limite 15 minuti. | Integration / **P0** | R5.1 |
| **TC-DUR-04** | Rifiuto target temporale non fattibile INTERVAL | Modulo `metconDurationPolicy` attivo | Richiesta INTERVAL con `durationMin: 5` su un set di stazioni con durata round minima di 120s (impossibile chiudere round interi). | Risposta con `success: false`, `temporalFeasibility = 'not_feasible'`, diagnostica chiara sul mancato raggiungimento discreto del target. | Alterare le durate delle stazioni con numeri frazionari arbitrari per forzare i 5 minuti. | Integration / **P1** | R5.1 |
| **TC-DUR-05** | Distinzione concetti temporali in `timingContract` | Motore generatore | Generazione di INTERVAL 100% timed. | `timingContract` popola: `desiredDurationSec: 600`, `prescribedDurationSec: 600`, `estimatedDurationSec: null`, `timeCapSec: 600`, `actualElapsedSec: undefined`. | Confondere `prescribedDurationSec` con `estimatedDurationSec`. | Unit / **P1** | R5.1 |
| **TC-DUR-06** | Valutabilità parziale su stazioni miste | Motore generatore | Stazione 1 a tempo (30s), Stazione 2 a prescrizione (15 pull-ups). | `durationEvaluability = 'partially_evaluable'`, `prescribedDurationSec = null`. | Dichiarare `evaluable` quando una stazione ha durata libera non misurabile. | Unit / **P1** | R5.1 |
| **TC-DUR-07** | Rifiuto durata AMRAP $< 3\text{ min}$ | Modulo `metconDurationPolicy` attivo | Richiesta AMRAP con `durationMin: 2`. | Rifiuto esplicito: durata inferiore alla soglia minima per lo stimolo di accumulo continuo. | Generare un AMRAP da 2 minuti. | Unit / **P1** | R5.1 |
| **TC-DUR-08** | Incoerenza matematica timeCapSec / durationMin | Validatore finale | Workout manipolato con `durationMin: 10` e `timeCapSec: 650`. | `validateGeneratedMetcon` rigetta il workout con errore di incoerenza matematica tra minuti e secondi. | Tollerare discrepanze temporali matematiche. | Unit / **P0** | R5.1 |

---

## 4. Area C: Profili di Condizionamento & Risoluzione Power Sprint

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-PRF-01** | Risoluzione blocco `power_sprint` con INTERVAL | Profilo `power_sprint` attivo | Generazione con `profileId: 'power_sprint'`, formato `'interval'`. | Generazione valida: rapporto $W:R \le 1:3$ (es. 15s sprint / 45s riposo o 20s/40s), stazioni balistiche/cardio, nessuna diagnostica di incompatibilità strutturale. | Riportare l'errore storico di `metconTiming.ts:1287` ("continuous format violates alactic requirements"). | Integration / **P0** | R5.3 |
| **TC-PRF-02** | Rifiuto AMRAP continuo su `power_sprint` | Profilo `power_sprint` attivo | Generazione con `profileId: 'power_sprint'`, formato esplicito `'amrap'`. | Segnalazione diagnostica di incompatibilità strutturale: AMRAP continuo non soddisfa il carattere `short_burst_high_rest`. | Far passare un AMRAP continuo come allenamento di potenza/sprint alattacido. | Integration / **P1** | R5.3 |
| **TC-PRF-03** | Compatibilità condizionata `aerobic_endurance` su INTERVAL | Profilo `aerobic_endurance` attivo | Generazione con `profileId: 'aerobic_endurance'`, formato `'interval'`. | Generazione valida: rapporto lavoro/riposo $W:R \ge 2:1$ (es. 40s lavoro / 20s riposo), movimenti a basso impatto o cardio ciclico. | Assegnare intervalli con recuperi lunghi (1:3) incompatibili con la resistenza aerobica continua. | Integration / **P1** | R5.3 |
| **TC-PRF-04** | Vincolo basso impatto su `low_impact_aerobic` | Profilo `low_impact_aerobic` attivo | Generazione INTERVAL su `low_impact_aerobic`. | Tutte le stazioni contengono esclusivamente movimenti con `jointImpact = 'low'` e carichi lombari minimi. | Inserire box jump, corsa ad alto impatto o stacchi pesanti. | Integration / **P0** | R5.3 |
| **TC-PRF-05** | Profilo non specificato in modalità standalone | Modalità `standalone` | Richiesta senza `profileId`. | Assegnazione automatica del profilo predefinito `aerobic_endurance` con diagnostica informativa `standalone_default_profile_applied`. | Fallire o inventare parametri non tracciati. | Unit / **P1** | R5.3 |

---

## 5. Area D: Composizione Stazioni & Regole di Dominio

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-CMP-01** | Composizione standard a 3 stazioni | Inventario completo | Tupla con 3 movimenti (es. vogatore, push-up, goblet squat). | Creazione di 3 stazioni con `order: 0, 1, 2`. Ciascuna stazione contiene esattamente il proprio movimento e ha un `id` univoco non vuoto. | Generare stazioni con id duplicati o vuoti. | Unit / **P0** | R5.2 |
| **TC-CMP-02** | Composizione standard a 4 stazioni | Inventario completo | Tupla con 4 movimenti. | Creazione di 4 stazioni ordinate. Tempi di lavoro e riposo assegnati in modo coerente. | Omettere una stazione della tupla selezionata. | Unit / **P0** | R5.2 |
| **TC-CMP-03** | Alternanza pattern motori tra stazioni consecutive | Inventario completo | Tupla con push, pull, squat e cardio. | Le stazioni ordinate non presentano due pattern dello stesso distretto consecutivi (es. push non seguito da push). | Collocare due movimenti push consecutivi quando sono disponibili pattern alternati. | Unit / **P1** | R5.2 |
| **TC-CMP-04** | Rispetto rigoroso inventario utente | Inventario: solo bilanciere (mancano manubri e kettlebell) | Richiesta INTERVAL. | Nessuna stazione contiene manubri o kettlebell; solo movimenti ammessi dall'inventario o a corpo libero. | Ignorare l'inventario per completare le stazioni. | Integration / **P0** | R5.2 |
| **TC-CMP-05** | Rispetto vincolo `bodyweightOnly` | Opzione `bodyweightOnly = true` | Richiesta INTERVAL. | Tutte le stazioni contengono solo movimenti con `loadMode === 'none'`. | Inserire movimenti con bilanciere o sovraccarico. | Integration / **P0** | R5.2 |
| **TC-CMP-06** | Calcolo deterministico dei round | Input temporale target | Target 12 min (720s), 3 stazioni (20" work / 20" rest = 120s per sequenza). | `rounds = 6` esatti ($6 \times 120\text{ s} = 720\text{ s}$). Durata prescritta = 720s esatti. | Arrotondare a numeri di round che producono discrepanze superiori alla tolleranza. | Unit / **P0** | R5.2 |

---

## 6. Area E: Determinismo & Riproducibilità Seed-Based

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-DET-01** | Riproducibilità identica a parità di seed | Stesso codice motore | Due invocazioni con medesime opzioni e medesimo seed (`seed: 'test_seed_alpha'`). | I due workout generati sono identici al carattere in: movimenti, stazioni, workSec, restAfterSec, rounds, timeCapSec. | Ottenere variazioni causali nell'ordine o nei tempi tra le due esecuzioni. | Integration / **P0** | R5.2 |
| **TC-DET-02** | Indipendenza dall'ordine delle varianti nel catalogo | Stesso seed | Invocazione con catalogo in ordine normale e con catalogo permutato casualmente. | Il workout generato è rigorosamente identico grazie all'ordinamento canonico preliminare su fingerprint. | Produrre workout diversi se il catalogo cambia ordinamento fisico dei file. | Integration / **P0** | R5.2 |
| **TC-DET-03** | Differenziazione corretta con seed differenti | Medesime opzioni | Invocazione con `seed: 'seed_A'` e con `seed: 'seed_B'`. | Workout validi ma con selezione di movimenti o configurazione di stazioni differente. | Restituire sempre la stessa composizione ignorando il seed. | Unit / **P1** | R5.2 |
| **TC-DET-04** | Normalizzazione seed alfanumerico | Invocazione generatore | Seed con spazi, caratteri speciali o stringa vuota. | `normalizeGeneratorSeed` produce un hash uint32 valido e deterministico; nessun crash a runtime. | Andare in eccezione o usare `Math.random()` non seed-based. | Unit / **P0** | R5.2 |
| **TC-DET-05** | Preservazione dei metadati di generazione | Generazione completata | Invocazione generatore con opzioni complete. | `generationMetadata` contiene: `engineId`, `rulesVersion: '2.3.0'`, `seed`, `catalogFingerprint`. | Omettere o azzerare i metadati di determinismo nel risultato. | Unit / **P1** | R5.2 |

---

## 7. Area F: Gestione dei Fallback Controllati

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-FLB-01** | Attivazione Fallback L1 (Riduzione stazioni) | Inventario ristretto (solo 2 movimenti funzionali disponibili) | Richiesta INTERVAL standard (che preferirebbe 3 stazioni). | Applicazione Fallback L1: generazione valida a 2 stazioni; tracciamento in `diagnostics.fallback.appliedLevel = 'level_1_count_reduction'`. | Fallire la generazione quando è possibile comporre un circuito a 2 stazioni valido. | Integration / **P1** | R5.2 |
| **TC-FLB-02** | Attivazione Fallback L2 (Conditional ammesse) | Inventario richiede variante conditional (es. `air_squat_fermo`) | Fallback L1 insufficiente, `allowConditional = true`. | Applicazione Fallback L2: ammissione della variante conditional non bloccata; tracciamento in `fallback.conditionalAdmittedByFallback = true`. | Sbloccare varianti conditional vietate (es. barbell cycling pesante). | Integration / **P1** | R5.2 |
| **TC-FLB-03** | Divieto assoluto ammissione varianti `not_eligible` | Inventario con soli esercizi di forza massimale (es. panca piana massimale) | Richiesta INTERVAL. | Nessuna variante `not_eligible` viene ammessa; la generazione fallisce con errore diagnostico di inventario insufficiente. | Ammettere esercizi pericolosi o non idonei al condizionamento metabolico. | Integration / **P0** | R5.2 |
| **TC-FLB-04** | Errore diagnostico esplicito su esaurimento livelli | Inventario vuoto o nullo | Richiesta INTERVAL. | Risposta con `success: false`, `exhaustedAllPermittedLevels = true`, messaggio chiaro all'utente sull'impossibilità di comporre il workout. | Crash, blocco del thread o loop infinito. | Integration / **P0** | R5.2 |

---

## 8. Area G: Scoring Multi-Obiettivo & Frontiera di Pareto

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-SCR-01** | Garanzia `totalScore === null` | Scorer multi-obiettivo | Valutazione di qualsiasi composizione candidata tramite `scoreComposition`. | `scored.totalScore === null`. Le 5 dimensioni (`motorPattern`, `muscleDistribution`, `jointSpinalStress`, `profileAffinity`, `contextSynergy`) contengono i propri punteggi individuali. | Calcolare o esporre un punteggio composito aggregato sommato o ponderato. | Unit / **P0** | R5.3 |
| **TC-SCR-02** | Selezione candidati non dominati sulla Frontiera di Pareto | Selezione composizioni | Pool di tuple con punteggi eterogenei sulle 5 dimensioni. | `selectBestComposition` identifica la frontiera di Pareto (`frontier.length >= 1`) e seleziona il candidato tramite seed tra i non dominati. | Selezionare un candidato dominato in tutte le dimensioni rispetto a un altro. | Unit / **P1** | R5.3 |
| **TC-SCR-03** | Divieto di bypass vincoli hard tramite scoring elevato | Selezione candidati | Tupla con punteggio `profileAffinity` perfetto (1.0) ma violazione di inventario o di pattern ridondante. | La tupla viene eliminata a monte nello Stadio 2 dai filtri hard e non accede alla valutazione di scoring. | Ammettere la tupla sulla base del punteggio elevato. | Integration / **P0** | R5.3 |
| **TC-SCR-04** | Gestione dimensioni non valutabili (`partially_evaluable`) | Contesto sessione parziale | Valutazione con dati di fatica o carico non disponibili. | La dimensione interessata riporta `evaluability = 'partially_evaluable'` o `'not_evaluable'`, senza alterare con zeri fittizi il confronto Pareto. | Trasformare dati mancanti o null in valori zero. | Unit / **P1** | R5.3 |

---

## 9. Area H: Persistenza, Snapshot-First & Backup Schema V2

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-PST-01** | Presenza Snapshot S1-R su tutti i movimenti generati | Generazione INTERVAL completata | Output generatore. | Ogni movimento in ogni stazione possiede `semanticSnapshot` con `category: 'S1'`, `status: 'reliable'`, `formulaVersion: 1`, e metadati biomeccanici completi. | Emettere movimenti privi di snapshot o con category 'S2'/'S3'. | Unit / **P0** | R5.2 |
| **TC-PST-02** | Serializzazione `intervalSequence` in `MetconConfig` | Storage locale | Salvataggio di una routine con WOD a intervalli generato. | `WorkoutRoutine.metcon.intervalSequence` viene salvato e riletto da localStorage senza alterazione di stazioni, round o tempi. | Perdere la struttura a intervalli trasformandola in una lista piatta senza round. | Integration / **P0** | R5.2 |
| **TC-PST-03** | Serializzazione in `MetconResultLog` a fine sessione | Sessione attiva completata | Conclusione di un INTERVAL WOD in ActiveWorkoutView. | `session.metconResult` preserva `intervalSequence`, `intervalState`, `completionRecord` e `roundsCompleted`. | Sovrascrivere i record eseguiti con la sola configurazione iniziale pianificata. | Integration / **P0** | R5.2 |
| **TC-PST-04** | Round-trip Backup V2 con INTERVAL | `backupService.ts` V2 | Creazione backup JSON contenente routine con INTERVAL WOD; successivo ripristino su storage pulito. | Il ripristino convalida con successo lo Schema V2; la routine ripristinata è identica all'originale e valida per il timer. | Fallire la validazione dello schema di backup o richiedere migrazione a V3. | Integration / **P0** | R5.4 |
| **TC-PST-05** | Retrocompatibilità record storici legacy senza `intervalSequence` | Backup V1 legacy | Ripristino di un backup V1 contenente solo AMRAP ed EMOM preesistenti. | Migrazione V1 $\rightarrow$ V2 eseguita correttamente; i record legacy mantengono `intervalSequence: undefined` e continuano a funzionare. | Iniettare campi fittizi o invalidare i record legacy. | Integration / **P0** | R5.4 |

---

## 10. Area I: Non-Regressione dei Moduli Esistenti

| ID Test | Scenario | Precondizioni | Input di Test | Risultato Atteso | Comportamento Vietato | Livello / Priorità | Fase |
|---|---|---|---|---|---|---|---|
| **TC-REG-01** | Non-regressione AMRAP continuo esistente | Repository R5 | Generazione AMRAP con opzioni standard (es. 12 min). | Output identico al comportamento preesistente: lista lineare movimenti, prescrizioni scalate per intensità, countdown esatto. | Alterare la struttura di prescrizione o la logica di calcolo dei round per AMRAP. | Regression / **P0** | R5.1 |
| **TC-REG-02** | Non-regressione For Time a tempo continuo | Repository R5 | Generazione For Time standard. | Output coerente: movimenti con target round espliciti, time cap impostato a salvaguardia, cronometro ascendente. | Forzare durate prescritte fisse su For Time. | Regression / **P0** | R5.1 |
| **TC-REG-03** | Non-regressione EMOM Alternating Station | Repository R5 | Generazione EMOM modalità `alternating_station`. | Calcolo intervalli esatto tramite `tryComputeEmomTiming`; validazione fattibilità temporale intatta. | Regressioni sul calcolo del tempo totale o della cadenza per minuto. | Regression / **P0** | R5.1 |
| **TC-REG-04** | Non-regressione EMOM All Movements (Chelsea) | Repository R5 | Caricamento e validazione di CF Chelsea (30 min, all movements). | Risoluzione corretta a 30 intervalli $\times$ 60s = 1800s, conformemente a quanto stabilito in R2. | Tornare all'errore legacy di 90 intervalli (5400s). | Regression / **P0** | R5.1 |
| **TC-REG-05** | Non-regressione protocollo autonomo Tabata | Repository R5 | Visualizzazione o esecuzione di un Tabata preesistente nel catalogo. | Timer rispetta i 20" work / 10" rest per 8 intervalli; strategia timer `tabata_20_10` intatta. | Convertire forzatamente Tabata in INTERVAL generico. | Regression / **P0** | R5.2 |
| **TC-REG-06** | Non-regressione WOD militari e Navy SEAL | Repository R5 | Caricamento ed esecuzione di PST / Navy SEAL WODs. | Mantenimento della struttura a blocchi multi-stage e prove multiple senza appiattimento su stazioni generiche. | Appiattire i blocchi SEAL su sequenze lineari. | Regression / **P0** | R5.2 |
| **TC-REG-07** | Non-regressione calcolo calorie cardio/metcon | Modulo `calorieCalculator.ts` | Esecuzione METCON completata o parziale. | Calcolo dispendio energetico basato esclusivamente sul tempo effettivamente trascorso al cronometro (`elapsedTimeSec`). | Calcolare calorie sulla base della durata pianificata se il workout è stato interrotto. | Regression / **P0** | R5.1 |
| **TC-REG-08** | Non-regressione timer di recupero (Rest Timer) | Modulo `restTimerEngine.ts` | Recupero tra serie negli esercizi di forza. | Funzionamento del timer recupero completamente isolato e indipendente dal generatore METCON. | Impatti collaterali sul timer ordinario di recupero tra le serie. | Regression / **P0** | R5.1 |
| **TC-REG-09** | Non-regressione esportazione PDF e storico | Modulo `pdfExport.ts` | Esportazione scheda contenente WOD a intervalli e WOD continui. | Layout PDF pulito; visualizzazione corretta della tabella stazioni/round o dei movimenti continui. | Crash dell'esportazione PDF in presenza di `intervalSequence`. | Regression / **P1** | R5.4 |
| **TC-REG-10** | Integrità compilazione e test complessivi | Baseline repository | Esecuzione completa `npx tsc --noEmit` e `npx vitest run`. | Codice uscita 0 per TypeScript; 100% dei test superati (almeno 1.145 test preesistenti + nuovi test R5). | Introdurre errori TypeScript o regressioni nei test esistenti. | Regression / **P0** | R5.1 .. R5.4 |

---

*Matrice di collaudo formalizzata in conformità con i vincoli STRICT READ-ONLY. Tutti i test sono pronti per essere implementati nelle rispettive fasi esecutive.*

# PROMPT 01 — IRONTRACK | AUDIT TECNICO COMPLETO E PIANO ESECUTIVO
**Modalità: sola analisi. Nessuna modifica al codice.**

Agisci come Software Architect senior e Tech Lead con esperienza in React 19, TypeScript, Vite, PWA, IndexedDB, PostgreSQL/Supabase, sincronizzazione offline-first e applicazioni di tracking sportivo.

## 0. Documento di riferimento
Usa `IRONTRACK — MASTER DEVELOPMENT BLUEPRINT 1.0` allegato al progetto come specifica di prodotto e vincolo di evoluzione. Il repository presente nel workspace è la fonte di verità sullo stato effettivamente implementato.

Se non puoi leggere il Blueprint o alcuni file del repository, dichiaralo subito. Non inventare contenuti mancanti.

## 1. Obiettivo di questo prompt
Eseguire un audit tecnico approfondito dell'intero repository IronTrack e produrre un piano esecutivo verificabile per le fasi successive.

**In questo prompt NON devi modificare, creare, eliminare o rinominare alcun file.**
Non installare dipendenze, non eseguire migrazioni e non applicare refactor. Puoi eseguire comandi di sola lettura e, se già disponibili, build/typecheck/test non modificanti. Se un comando genera file, segnalarlo e non eseguirlo senza autorizzazione.

## 2. Contesto di prodotto
IronTrack è una PWA mobile-first per:
- programmazione di schede e routine;
- esercizi singoli e superserie;
- progressioni guidate;
- METCON/WOD e cataloghi CrossFit/Navy SEAL;
- cardio continuo/intervallato;
- connessione Bluetooth BLE e modalità simulata;
- storico, PR, tracking pesi;
- profilo biometrico e stime caloriche;
- backup JSON, PDF e installazione PWA.

Direzione futura:
- utilizzo personale con possibilità di condivisione;
- prodotto completo per programmazione, tracking, analisi e monitoraggio;
- persistenza locale + cloud;
- funzionamento offline;
- possibile condivisione programmi e, in seguito, ruoli coach/atleta.

## 3. Regole inderogabili
1. Non riscrivere l'applicazione.
2. Non assumere che le osservazioni nel Blueprint siano corrette: verificarle sul codice corrente.
3. Distinguere sempre: fatto verificato, ipotesi, rischio, raccomandazione.
4. Per ogni rilievo indicare file e simbolo/funzione; aggiungere righe o riferimenti precisi quando possibile.
5. Non dichiarare bug runtime se hai svolto soltanto un'ispezione statica.
6. Non rimuovere dipendenze solo perché sembrano inutilizzate: verificare import dinamici, configurazioni, script e uso nel progetto.
7. Non introdurre adesso Supabase, Dexie, nuove librerie o nuove schermate.
8. Non modificare UI, CSS, tipi, storage o logica.
9. Preservare tutte le funzionalità esistenti come vincolo per i prompt successivi.
10. Se il repository differisce dal Blueprint, creare una sezione esplicita “Discrepanze Blueprint/repository”.

## 4. Analisi richiesta

### A. Inventario completo
- Elenca struttura cartelle e file applicativi.
- Identifica entry point, routing/tab, componenti, context, hook, types, data e utils.
- Ricostruisci il flusso di avvio, stato globale e principali interazioni.
- Elenca tutte le funzionalità realmente implementate e dove risiedono.
- Segnala codice demo, seed data, default e dati utente.

### B. Architettura e dipendenze
- Ricostruisci le dipendenze tra App, componenti, context, types, utils e data.
- Identifica componenti troppo responsabili, cicli o accoppiamenti.
- Identifica duplicazioni di logica e accessi diretti allo storage.
- Valuta confini UI/dominio/persistenza.
- Proponi una suddivisione incrementale con rischio minimo, senza riscrittura totale.

### C. Qualità tecnica
- Analizza TypeScript e tsconfig.
- Analizza package.json, script e dipendenze effettivamente utilizzate.
- Analizza gestione errori, stati loading, cleanup degli effect, timer, eventi BLE e memory leak potenziali.
- Verifica accessibilità e responsive solo a livello di codice; non dichiarare test visuali non eseguiti.
- Analizza PWA, manifest, service worker, cache, aggiornamenti e comportamento offline.
- Identifica test esistenti e lacune.

### D. Audit dati e persistenza
- Elenca ogni chiave localStorage/sessionStorage e il relativo schema.
- Mappa inizializzazione, aggiornamento, cancellazione, import/export.
- Identifica dati non inclusi nel backup.
- Verifica validazione e compatibilità delle versioni.
- Analizza rischio quota, corruzione, scritture concorrenti e perdita dati.
- Identifica come migrare verso IndexedDB senza perdere dati e con rollback.
- Non proporre ancora modifiche operative.

### E. Audit allenamento
Verifica in dettaglio:
- avvio, pausa, ripresa, conclusione e annullamento delle sessioni;
- serie target vs serie effettive;
- superserie e round;
- timer recupero e misurazione effettiva;
- ripristino sessione dopo refresh;
- RPE/RIR;
- storico e PR;
- progressioni;
- METCON;
- cardio continuo/intervallato;
- BLE, simulazione e campioni;
- zone cardiache e calcolo calorie.

Per ogni problema: scenario, comportamento atteso, comportamento dedotto dal codice, file/funzione, impatto e test necessario.

### F. Preparazione multiutente e cloud
Valuta, senza implementare:
- idempotenza e identificatori delle entità;
- separazione proprietario/dati;
- entità candidate per PostgreSQL;
- repository pattern;
- IndexedDB/Dexie;
- Supabase Auth e RLS;
- sincronizzazione offline-first;
- coda operazioni, retry e conflitti;
- cancellazione, export e privacy.
Indica quali decisioni non possono essere prese senza requisiti ulteriori.

### G. Sicurezza e privacy
- Cerca segreti, chiavi, token e dati sensibili hardcoded.
- Verifica che non vi siano segreti privilegiati destinati al client.
- Analizza rischi XSS, input non validati, import file e link condivisibili.
- Valuta protezione dei dati biometrici e personali.
- Elenca i requisiti da sottoporre a verifica GDPR prima di aprire l'app ad altri utenti.
- Non formulare conclusioni legali definitive.

## 5. Output obbligatorio

Produci un report strutturato con queste sezioni:

1. **Executive summary**: stato, punti forti, rischi principali.
2. **Mappa del repository**: struttura e responsabilità.
3. **Inventario funzionale**: funzionalità, file e stato (presente/parziale/assente/non verificato).
4. **Mappa architetturale**: flussi e dipendenze.
5. **Registro criticità**: ID, severità P0/P1/P2, evidenza, file/funzione, impatto, verifica.
6. **Audit dei dati**: storage, chiavi, schemi, backup e migrazioni.
7. **Audit allenamento e cardio**: flussi e casi limite.
8. **Architettura obiettivo**: proposta motivata e alternative, distinguendo decisioni confermate e da decidere.
9. **Piano di migrazione**: fasi, prerequisiti, rollback e rischi.
10. **Matrice dipendenze**: quali interventi devono precederne altri.
11. **Piano dei prompt**: conferma o revisione dei 21 prompt del Blueprint; per ciascuno obiettivo, file probabili, prerequisiti e criteri di accettazione.
12. **Test plan**: test unitari, integrazione, end-to-end, migrazione, offline e sicurezza.
13. **Discrepanze Blueprint/repository**.
14. **Decisioni richieste al proprietario**: solo quelle realmente bloccanti.

## 6. Formato dei rilievi
Usa una tabella con colonne:
- ID
- Severità
- Tipo (bug certo dal codice / rischio / miglioramento / domanda)
- Evidenza (file e funzione)
- Impatto utente
- Come verificarlo
- Dipendenze
- Raccomandazione

Non assegnare una severità critica senza motivarla.

## 7. Criteri di completamento
Il lavoro è completo soltanto se:
- tutte le cartelle sorgente sono state considerate;
- ogni area funzionale del Blueprint è stata confrontata con il repository;
- i rilievi preliminari sono stati confermati, corretti o respinti con motivazione;
- sono esplicitate le parti non verificabili;
- il piano successivo è incrementale e preserva i dati;
- nessun file del progetto è stato modificato.

## 8. Chiusura
Termina con:
- elenco dei 5 rischi più importanti;
- elenco dei prerequisiti per il Prompt 02;
- raccomandazione se procedere, fermarsi o richiedere decisioni;
- dichiarazione esplicita: “Nessun file del repository è stato modificato”.

Non iniziare il Prompt 02. Attendi approvazione.

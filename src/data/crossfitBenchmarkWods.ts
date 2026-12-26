import type { NavySealWorkout } from './navySealWorkouts';

export const CROSSFIT_BENCHMARK_WODS: NavySealWorkout[] = [
  // ============================================================================
  // THE GIRLS — BENCHMARK STORICI CROSSFIT
  // ============================================================================
  {
    id: 'cf_fran',
    name: 'Fran',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 8,
    timeCapSec: 600,
    targetRounds: 3,
    difficulty: 'RX',
    summary: 'Il WOD più iconico del CrossFit: sprint anaerobico 21-15-9 di Thruster e Pull-up.',
    rxNote: '21-15-9 For Time: Thruster 43 kg (30 kg donna) + Pull-up alla sbarra.',
    scaledNote: 'Thruster 30 kg o manubri da 12-14 kg; Banded/Jumping Pull-up o Ring Row.',
    movements: [
      { name: 'Thruster bilanciere (21 / 15 / 9)', repsOrDist: '21-15-9 (43 kg)', repsNum: 21, weightKg: 43 },
      { name: 'Pull-up alla sbarra (21 / 15 / 9)', repsOrDist: '21-15-9 rip', repsNum: 21 }
    ],
    instructions: 'Sprint totale: prova a chiudere i 21 in massimo 2 micro-serie (11+10) e spingi forte su 15 e 9.'
  },
  {
    id: 'cf_cindy',
    name: 'Cindy',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'amrap',
    durationMin: 20,
    timeCapSec: 1200,
    difficulty: 'Intermedio',
    summary: 'AMRAP 20 minuti a corpo libero puro: ritmo costante tra tirata, spinta e gambe.',
    rxNote: 'AMRAP 20\': 5 Pull-up, 10 Push-up, 15 Air Squat.',
    scaledNote: 'Ring Row al posto dei Pull-up; Push-up su rialzo o ginocchia per mantenere la continuità.',
    movements: [
      { name: 'Pull-up alla sbarra', repsOrDist: '5 ripetizioni', repsNum: 5 },
      { name: 'Push-up', repsOrDist: '10 ripetizioni', repsNum: 10 },
      { name: 'Air Squat', repsOrDist: '15 ripetizioni', repsNum: 15 }
    ],
    instructions: 'Punta a giri regolari da 45-60 secondi senza mai arrivare al cedimento nei push-up.'
  },
  {
    id: 'cf_helen',
    name: 'Helen',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 12,
    timeCapSec: 900,
    targetRounds: 3,
    difficulty: 'RX',
    summary: '3 giri esplosivi che combinano corsa, Kettlebell Swing americani e trazioni.',
    rxNote: '3 Giri For Time: 400m Corsa, 21 Kettlebell Swing (24 kg / 16 kg), 12 Pull-up.',
    scaledNote: 'KB Swing 16 kg (Russian all\'altezza spalle), 500m Vogatore per i 400m di corsa.',
    movements: [
      { name: 'Corsa 400m (o 500m Vogatore)', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Kettlebell Swing', repsOrDist: '21 rip (24 kg)', repsNum: 21, weightKg: 24 },
      { name: 'Pull-up alla sbarra', repsOrDist: '12 ripetizioni', repsNum: 12 }
    ],
    instructions: 'Obiettivo ideale: Kettlebell Swing unbroken in tutti e 3 i giri e transizione immediata alla sbarra.'
  },
  {
    id: 'cf_grace',
    name: 'Grace',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 5,
    timeCapSec: 480,
    targetRounds: 1,
    difficulty: 'RX',
    summary: '30 Clean & Jerk contro il tempo: pura potenza, tecnica sotto fatica e sprint.',
    rxNote: 'For Time: 30 Clean & Jerk 61 kg (43 kg donna).',
    scaledNote: '40-50 kg con Power Clean + Push Press, oppure 2 manubri da 16-20 kg.',
    movements: [
      { name: 'Clean & Jerk bilanciere', repsOrDist: '30 rip (61 kg)', repsNum: 30, weightKg: 61 }
    ],
    instructions: 'Singole velocissime "drop-and-go" ogni 3-5 secondi se non riesci a fare serie touch-and-go.'
  },
  {
    id: 'cf_isabel',
    name: 'Isabel',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 5,
    timeCapSec: 480,
    targetRounds: 1,
    difficulty: 'RX',
    summary: '30 Snatch For Time: sorella gemella di Grace dedicata allo strappo.',
    rxNote: 'For Time: 30 Snatch 61 kg (43 kg donna). Power o Squat Snatch consentiti.',
    scaledNote: '35-45 kg Power Snatch, oppure Dumbbell Snatch alternati (22,5/15 kg).',
    movements: [
      { name: 'Power / Squat Snatch bilanciere', repsOrDist: '30 rip (61 kg)', repsNum: 30, weightKg: 61 }
    ],
    instructions: 'Mantieni i fianchi bassi in partenza anche sotto fatica: ritmo costante 5-6 rip al minuto.'
  },
  {
    id: 'cf_diane',
    name: 'Diane',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 10,
    timeCapSec: 720,
    targetRounds: 3,
    difficulty: 'RX',
    summary: 'Coppia classica 21-15-9 di Stacco da terra pesante e Handstand Push-up.',
    rxNote: '21-15-9 For Time: Deadlift 102 kg (70 kg donna) + Handstand Push-up.',
    scaledNote: 'Deadlift 70-80 kg; Pike Push-up o Push Press pesante al posto degli HSPU.',
    movements: [
      { name: 'Deadlift (Stacco da terra)', repsOrDist: '21-15-9 (102 kg)', repsNum: 21, weightKg: 102 },
      { name: 'Handstand Push-up (o Pike Push-up)', repsOrDist: '21-15-9 rip', repsNum: 21 }
    ],
    instructions: 'Non arrivare a cedimento agli HSPU nel giro da 21: ferma sempre 1-2 ripetizioni prima del muro.'
  },
  {
    id: 'cf_elizabeth',
    name: 'Elizabeth',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 12,
    timeCapSec: 900,
    targetRounds: 3,
    difficulty: 'RX',
    summary: '21-15-9 esplosivo di Clean con bilanciere e Dip agli anelli.',
    rxNote: '21-15-9 For Time: Squat/Power Clean 61 kg (43 kg donna) + Ring Dip.',
    scaledNote: 'Clean 40-45 kg + Dip alle parallele o tra panche.',
    movements: [
      { name: 'Clean bilanciere', repsOrDist: '21-15-9 (61 kg)', repsNum: 21, weightKg: 61 },
      { name: 'Ring Dip (o Dip parallele)', repsOrDist: '21-15-9 rip', repsNum: 21 }
    ],
    instructions: 'Gestisci la spinta agli anelli con piccole serie ordinate (7-7-7 poi 5-5-5).'
  },
  {
    id: 'cf_jackie',
    name: 'Jackie',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 12,
    timeCapSec: 900,
    targetRounds: 1,
    difficulty: 'RX',
    summary: 'Chipper veloce su 3 movimenti: 1000m Vogatore, 50 Thruster leggeri e 30 Pull-up.',
    rxNote: 'For Time: 1000m Row, 50 Thruster (20 kg bilanciere vuoto / 15 kg), 30 Pull-up.',
    scaledNote: 'Thruster 15 kg (o manubri leggeri) e 25-30 Ring Row o Banded Pull-up.',
    movements: [
      { name: 'Vogatore Concept2', repsOrDist: '1000 m', distanceMeters: 1000 },
      { name: 'Thruster bilanciere leggero', repsOrDist: '50 rip (20 kg)', repsNum: 50, weightKg: 20 },
      { name: 'Pull-up alla sbarra', repsOrDist: '30 ripetizioni', repsNum: 30 }
    ],
    instructions: 'Non esagerare sul vogatore (passo 5-10" più lento del massimale) per poter fare subito 20-30 Thruster di fila.'
  },
  {
    id: 'cf_karen',
    name: 'Karen',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 10,
    timeCapSec: 720,
    targetRounds: 1,
    difficulty: 'RX',
    summary: '150 Wall Ball Shot nel minor tempo possibile: sfida pura di testa e quadricipiti.',
    rxNote: 'For Time: 150 Wall Ball Shot (9 kg a 3m / 6 kg a 2,75m).',
    scaledNote: 'Palla da 6 kg (o 100 reps) oppure Thruster molto leggeri con manubri.',
    movements: [
      { name: 'Wall Ball Shot', repsOrDist: '150 rip (9 kg)', repsNum: 150, weightKg: 9 }
    ],
    instructions: 'Scegli una divisione sostenibile dall\'inizio (es. 10×15 o 25-20-20-15-15... con 5-8 secondi di pausa).'
  },
  {
    id: 'cf_annie',
    name: 'Annie',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 10,
    timeCapSec: 720,
    targetRounds: 5,
    difficulty: 'Intermedio',
    summary: '50-40-30-20-10 veloce di Double-Under con la corda e Sit-up.',
    rxNote: '50-40-30-20-10 For Time: Double-Under + Sit-up (a farfalla / AbMat).',
    scaledNote: 'Se non hai i Double-Under, raddoppia con Single-Under (100-80-60-40-20) o Mountain Climber.',
    movements: [
      { name: 'Double-Under corda (50-40-30-20-10)', repsOrDist: '50-40-30-20-10', repsNum: 50 },
      { name: 'Sit-up a terra (50-40-30-20-10)', repsOrDist: '50-40-30-20-10', repsNum: 50 }
    ],
    instructions: 'Sprint puro da 6-8 minuti: tieni il core compatto sui sit-up per non bruciare i flessori prima di saltare.'
  },
  {
    id: 'cf_nancy',
    name: 'Nancy',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 18,
    timeCapSec: 1200,
    targetRounds: 5,
    difficulty: 'RX',
    summary: '5 giri di corsa e Overhead Squat: test di mobilità, spalle e stabilità sotto fiatone.',
    rxNote: '5 Giri For Time: 400m Corsa + 15 Overhead Squat (43 kg / 30 kg).',
    scaledNote: 'Front Squat o Goblet Squat se manca mobilità overhead; 500m Vogatore per corsa.',
    movements: [
      { name: 'Corsa 400m (o 500m Vogatore)', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Overhead Squat bilanciere', repsOrDist: '15 rip (43 kg)', repsNum: 15, weightKg: 43 }
    ],
    instructions: 'Controlla il respiro negli ultimi 50m di corsa prima di portare il bilanciere sopra la testa.'
  },
  {
    id: 'cf_angie',
    name: 'Angie',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 25,
    timeCapSec: 1800,
    targetRounds: 1,
    difficulty: 'RX',
    summary: 'Chipper calistenico da 400 ripetizioni totali in ordine sequenziale obbligatorio.',
    rxNote: 'For Time: 100 Pull-up, poi 100 Push-up, poi 100 Sit-up, poi 100 Air Squat.',
    scaledNote: 'Half Angie (50 per esercizio) oppure 100 Ring Row + 100 Push-up rialzati.',
    movements: [
      { name: 'Pull-up alla sbarra', repsOrDist: '100 ripetizioni', repsNum: 100 },
      { name: 'Push-up a terra', repsOrDist: '100 ripetizioni', repsNum: 100 },
      { name: 'Sit-up a terra', repsOrDist: '100 ripetizioni', repsNum: 100 },
      { name: 'Air Squat', repsOrDist: '100 ripetizioni', repsNum: 100 }
    ],
    instructions: 'Completa tutte le 100 ripetizioni di un blocco prima di passare al successivo. Gestisci Push-up a serie da 5-8!'
  },
  {
    id: 'cf_barbara',
    name: 'Barbara',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'rounds_cap',
    durationMin: 35,
    timeCapSec: 2400,
    targetRounds: 5,
    difficulty: 'RX',
    summary: '5 giri di calistenia ad alto volume con 3 minuti di recupero esatto tra un giro e l\'altro.',
    rxNote: '5 Giri con 3\' riposo tra i giri: 20 Pull-up, 30 Push-up, 40 Sit-up, 50 Air Squat.',
    scaledNote: '3-4 giri oppure metà ripetizioni mantenendo i 3 minuti di recupero fisso.',
    movements: [
      { name: 'Pull-up alla sbarra', repsOrDist: '20 ripetizioni', repsNum: 20 },
      { name: 'Push-up', repsOrDist: '30 ripetizioni', repsNum: 30 },
      { name: 'Sit-up', repsOrDist: '40 ripetizioni', repsNum: 40 },
      { name: 'Air Squat', repsOrDist: '50 ripetizioni', repsNum: 50 }
    ],
    instructions: 'Il tempo di recupero di 3 minuti serve per spingere ad alta intensità in ciascuno dei 5 round.'
  },
  {
    id: 'cf_chelsea',
    name: 'Chelsea',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'emom',
    durationMin: 30,
    timeCapSec: 1800,
    targetRounds: 30,
    emomIntervalSec: 60,
    emomMode: 'all_movements',
    difficulty: 'Elite',
    summary: 'La sorella EMOM di Cindy: 5 Pull-up, 10 Push-up, 15 Air Squat ogni minuto per 30 minuti.',
    rxNote: 'EMOM 30\': entro ogni minuto completa 5 Pull-up, 10 Push-up, 15 Air Squat.',
    scaledNote: 'Scala a 4-8-12 o 3-6-9 ripetizioni per riuscire a completare ogni giro in ~40 secondi.',
    movements: [
      { name: 'Pull-up alla sbarra', repsOrDist: '5 rip / min', repsNum: 5 },
      { name: 'Push-up', repsOrDist: '10 rip / min', repsNum: 10 },
      { name: 'Air Squat', repsOrDist: '15 rip / min', repsNum: 15 }
    ],
    instructions: 'Chiudi il giro entro 40-45" per avere almeno 15" di respiro prima del minuto successivo.'
  },
  {
    id: 'cf_mary',
    name: 'Mary',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'amrap',
    durationMin: 20,
    timeCapSec: 1200,
    difficulty: 'Elite',
    summary: 'Versione avanzata di Cindy: 5 HSPU, 10 Pistol Squat e 15 Pull-up in AMRAP 20\'.',
    rxNote: 'AMRAP 20\': 5 Handstand Push-up, 10 Pistol Squat alternati, 15 Pull-up.',
    scaledNote: 'Pike Push-up, Affondi / Box Pistol assistiti, 10-12 Banded Pull-up.',
    movements: [
      { name: 'Handstand Push-up', repsOrDist: '5 ripetizioni', repsNum: 5 },
      { name: 'Pistol Squat alternati', repsOrDist: '10 (5 per gamba)', repsNum: 10 },
      { name: 'Pull-up alla sbarra', repsOrDist: '15 ripetizioni', repsNum: 15 }
    ],
    instructions: 'Tieni ritmo regolare su HSPU (unbroken finché possibile) e alterna pulito sui pistol.'
  },
  {
    id: 'cf_amanda',
    name: 'Amanda',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 12,
    timeCapSec: 900,
    targetRounds: 3,
    difficulty: 'Elite',
    summary: 'Schema 9-7-5 ad altissima abilità tecnica: Ring Muscle-up e Squat Snatch.',
    rxNote: '9-7-5 For Time: Ring Muscle-up + Squat Snatch 61 kg (43 kg donna).',
    scaledNote: 'Chest-to-Bar Pull-up + Ring Dip al posto di MU; Squat Snatch a 40 kg.',
    movements: [
      { name: 'Ring Muscle-up (9 / 7 / 5)', repsOrDist: '9-7-5 rip', repsNum: 9 },
      { name: 'Squat Snatch bilanciere (9 / 7 / 5)', repsOrDist: '9-7-5 (61 kg)', repsNum: 9, weightKg: 61 }
    ],
    instructions: 'Concentrati su singole veloci nello Snatch senza fallire nessuna alzata.'
  },
  {
    id: 'cf_eva',
    name: 'Eva',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 40,
    timeCapSec: 2700,
    targetRounds: 5,
    difficulty: 'Elite',
    summary: 'Versione lunga e pesante di Helen: 5 giri con 800m corsa, KB 32kg e 30 Pull-up.',
    rxNote: '5 Giri For Time: 800m Corsa, 30 Kettlebell Swing (32/24 kg), 30 Pull-up.',
    scaledNote: '20 KB Swing 24 kg + 20 Pull-up per giro, 400-600m corsa o Vogatore.',
    movements: [
      { name: 'Corsa 800m (o 1000m Vogatore)', repsOrDist: '800 m', distanceMeters: 800 },
      { name: 'Kettlebell Swing pesante', repsOrDist: '30 rip (32 kg)', repsNum: 30, weightKg: 32 },
      { name: 'Pull-up alla sbarra', repsOrDist: '30 ripetizioni', repsNum: 30 }
    ],
    instructions: '4 km di corsa, 150 swing pesanti, 150 trazioni: spezza le trazioni in 10-10-10 fin dal giro 1.'
  },
  {
    id: 'cf_kelly',
    name: 'Kelly',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 30,
    timeCapSec: 2100,
    targetRounds: 5,
    difficulty: 'RX',
    summary: '5 giri ad alto impatto su gambe e resistenza aerobica: corsa, Box Jump e Wall Ball.',
    rxNote: '5 Giri For Time: 400m Corsa, 30 Box Jump (60/50 cm), 30 Wall Ball (9/6 kg).',
    scaledNote: '3-4 giri oppure 20 Box Jump + 20 Wall Ball (6 kg) per round.',
    movements: [
      { name: 'Corsa 400m (o 500m Vogatore)', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Box Jump (60 cm)', repsOrDist: '30 salti', repsNum: 30 },
      { name: 'Wall Ball Shot', repsOrDist: '30 rip (9 kg)', repsNum: 30, weightKg: 9 }
    ],
    instructions: 'Scendi dal box in step-down per risparmiare tendini d\'Achille e polpacci nei 150 salti totali.'
  },
  {
    id: 'cf_linda',
    name: 'Linda ("3 Bars of Death")',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 28,
    timeCapSec: 2100,
    targetRounds: 10,
    difficulty: 'Elite',
    summary: 'Scala decrescente 10-9-8-7-6-5-4-3-2-1 su Deadlift, Panca Piana e Clean.',
    rxNote: '10→1 For Time: Deadlift 1.5× BW, Bench Press 1× BW, Clean 0.75× BW.',
    scaledNote: 'Adatta i carichi all\'~80% del 5RM (es. 100 / 70 / 50 kg) in sicurezza tecnica.',
    movements: [
      { name: 'Deadlift (10→1 rip, ~1.5× Peso Corp.)', repsOrDist: '55 rip totali', repsNum: 10, weightKg: 110 },
      { name: 'Panca Piana (10→1 rip, ~1× Peso Corp.)', repsOrDist: '55 rip totali', repsNum: 10, weightKg: 75 },
      { name: 'Clean bilanciere (10→1 rip, ~0.75× Peso Corp.)', repsOrDist: '55 rip totali', repsNum: 10, weightKg: 55 }
    ],
    instructions: 'I primi 3 round (10-9-8) valgono quasi metà del lavoro totale: parti controllato e accelera dal 6 in giù.'
  },
  {
    id: 'cf_lynne',
    name: 'Lynne',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'rounds_cap',
    durationMin: 25,
    timeCapSec: 1800,
    targetRounds: 5,
    difficulty: 'RX',
    summary: '5 serie massimali (max reps unbroken) di Panca Piana al peso corporeo e Pull-up.',
    rxNote: '5 Giri Max Reps (nessun limite di recupero): Bench Press (BW) + Pull-up.',
    scaledNote: 'Panca Piana al 75% del peso corporeo + Pull-up o Lat Machine pesante.',
    movements: [
      { name: 'Panca Piana bilanciere (Peso Corporeo)', repsOrDist: 'Max reps × 5', repsNum: 12, weightKg: 75 },
      { name: 'Pull-up alla sbarra', repsOrDist: 'Max reps × 5', repsNum: 15 }
    ],
    instructions: 'Punteggio = somma totale di tutte le ripetizioni nei 5 giri. Riposa 2-3 minuti tra le serie per massimizzare il numero.'
  },
  {
    id: 'cf_nicole',
    name: 'Nicole',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'amrap',
    durationMin: 20,
    timeCapSec: 1200,
    difficulty: 'RX',
    summary: 'AMRAP 20\': corri 400m ed esegui più Pull-up consecutivi possibili finché resti appeso.',
    rxNote: 'AMRAP 20\': 400m Corsa + Max Unbroken Pull-up (quando scendi dalla sbarra riparti a correre).',
    scaledNote: '500m Vogatore + max Ring Row o Pull-up con elastico.',
    movements: [
      { name: 'Corsa 400m (o 500m Vogatore)', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Pull-up Max Unbroken (senza staccarti)', repsOrDist: 'Max unbroken', repsNum: 15 }
    ],
    instructions: 'Appena molli la sbarra devi ripartire subito sui 400m: il punteggio finale è la somma dei Pull-up totali.'
  },
  {
    id: 'cf_gwen',
    name: 'Gwen',
    honoree: 'CrossFit Benchmark • "The Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 15,
    timeCapSec: 1200,
    targetRounds: 3,
    difficulty: 'RX',
    summary: 'Test di forza-resistenza tecnica con bilanciere: 15-12-9 Clean & Jerk touch-and-go.',
    rxNote: '15-12-9 Unbroken: Clean & Jerk (il bilanciere non può posarsi a terra durante la serie).',
    scaledNote: 'Usa un carico gestibile per tutte e 15 le prime ripetizioni senza mollare il bilanciere (es. 40-50 kg).',
    movements: [
      { name: 'Clean & Jerk Touch-and-Go Unbroken', repsOrDist: '15 - 12 - 9 rip', repsNum: 15, weightKg: 45 }
    ],
    instructions: 'Pausa libera tra il blocco da 15, da 12 e da 9. Il carico ideale è il più alto che puoi reggere senza posare.'
  },
  {
    id: 'cf_nasty_girls',
    name: 'Nasty Girls',
    honoree: 'CrossFit Benchmark • "The New Girls"',
    category: 'the_girls',
    type: 'for_time',
    durationMin: 16,
    timeCapSec: 1200,
    targetRounds: 3,
    difficulty: 'Elite',
    summary: '3 round iconici tra squat veloci, Muscle-up e Hang Power Clean pesanti.',
    rxNote: '3 Giri For Time: 50 Air Squat, 7 Muscle-up, 10 Hang Power Clean (61 / 43 kg).',
    scaledNote: '35 Air Squat, 10 Pull-up + 10 Dip, 10 Hang Power Clean 45 kg.',
    movements: [
      { name: 'Air Squat veloci', repsOrDist: '50 ripetizioni', repsNum: 50 },
      { name: 'Muscle-up (o 10 Pull-up + Dip)', repsOrDist: '7 ripetizioni', repsNum: 7 },
      { name: 'Hang Power Clean bilanciere', repsOrDist: '10 rip (61 kg)', repsNum: 10, weightKg: 61 }
    ],
    instructions: 'Gli Hang Power Clean dopo 50 squat bruciano presa e femorali: spingi bene coi fianchi!'
  },

  // ============================================================================
  // CROSSFIT HERO WODS CLASSICI MANCANTI
  // ============================================================================
  {
    id: 'cf_dt',
    name: 'DT',
    honoree: 'SSgt Timothy P. Davis • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 12,
    timeCapSec: 900,
    targetRounds: 5,
    difficulty: 'RX',
    summary: 'Il Hero WOD con bilanciere più celebre: 5 round di barbell cycling puro su presa e spalle.',
    rxNote: '5 Giri For Time (70 / 47 kg): 12 Deadlift, 9 Hang Power Clean, 6 Push Jerk.',
    scaledNote: 'Bilanciere a 45-55 kg o due manubri da 16-20 kg per mantenere alta la velocità.',
    movements: [
      { name: 'Deadlift bilanciere', repsOrDist: '12 rip (70 kg)', repsNum: 12, weightKg: 70 },
      { name: 'Hang Power Clean bilanciere', repsOrDist: '9 rip (70 kg)', repsNum: 9, weightKg: 70 },
      { name: 'Push Jerk bilanciere', repsOrDist: '6 rip (70 kg)', repsNum: 6, weightKg: 70 }
    ],
    instructions: 'Strategia classica pro: 11 Deadlift → pausa 5s → 12° Deadlift + 8 Hang Clean → pausa → 9° Hang Clean + 6 Push Jerk!'
  },
  {
    id: 'cf_randy',
    name: 'Randy',
    honoree: 'Officer Randy Simmons • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 6,
    timeCapSec: 480,
    targetRounds: 1,
    difficulty: 'RX',
    summary: '75 Power Snatch leggeri a tutta velocità: intensità cardiovascolare e precisione tecnica.',
    rxNote: 'For Time: 75 Power Snatch (34 / 25 kg).',
    scaledNote: '25-30 kg con bilanciere oppure 75 Dumbbell Snatch alternati (15 kg).',
    movements: [
      { name: 'Power Snatch bilanciere leggero', repsOrDist: '75 rip (34 kg)', repsNum: 75, weightKg: 34 }
    ],
    instructions: 'Lavora in blocchi rapidi (25+15+15+10+10 o 5×15) con recupero di 3-5 respiri tra i set.'
  },
  {
    id: 'cf_kalsu',
    name: 'Kalsu',
    honoree: '1st Lt. Bob Kalsu • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 25,
    timeCapSec: 1800,
    targetRounds: 1,
    difficulty: 'Elite',
    summary: 'Considerato uno dei WOD più duri al mondo: 100 Thruster con 5 Burpees ogni singolo minuto.',
    rxNote: 'For Time: 100 Thruster (61 / 43 kg). Inizia con 5 Burpees e ripeti 5 Burpees allo scadere di OGNI minuto.',
    scaledNote: 'Thruster a 40 kg (o 2 manubri da 14-16 kg) e 3-4 Burpees EMOM.',
    movements: [
      { name: 'Thruster bilanciere (totale 100)', repsOrDist: '100 rip (61 kg)', repsNum: 100, weightKg: 61 },
      { name: 'Penalità ogni minuto: Burpees', repsOrDist: '5 rip / min EMOM', repsNum: 5 }
    ],
    instructions: 'Chiudi i 5 Burpees in <15" per avere 45" utili sul bilanciere ed accumulare almeno 5-7 Thruster al minuto.'
  },
  {
    id: 'cf_manion',
    name: 'Manion',
    honoree: '1st Lt. Travis Manion • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 30,
    timeCapSec: 2100,
    targetRounds: 7,
    difficulty: 'Elite',
    summary: '7 giri brutali per le gambe: 2,8 km di corsa + 203 Back Squat.',
    rxNote: '7 Giri For Time: 400m Corsa + 29 Back Squat (61 / 43 kg).',
    scaledNote: '5 giri o Back Squat a 40-45 kg (o Goblet Squat 20 kg); 500m Vogatore per corsa.',
    movements: [
      { name: 'Corsa 400m (o 500m Vogatore)', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Back Squat bilanciere', repsOrDist: '29 rip (61 kg)', repsNum: 29, weightKg: 61 }
    ],
    instructions: '203 Back Squat totali: dividi i 29 in 15+14 o 10+10+9 se le gambe iniziano a bloccarsi.'
  },
  {
    id: 'cf_the_seven',
    name: 'The Seven',
    honoree: '7 CIA Officers (Khost) • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 35,
    timeCapSec: 2400,
    targetRounds: 7,
    difficulty: 'Elite',
    summary: '7 giri da 7 ripetizioni su 7 movimenti completi pesanti.',
    rxNote: '7 Giri For Time: 7 HSPU, 7 Thruster (61kg), 7 K2E, 7 Deadlift (111kg), 7 Burpees, 7 KB Swing (32kg), 7 Pull-up.',
    scaledNote: 'Thruster 40kg, Deadlift 80kg, KB Swing 24kg, Pike Push-up.',
    movements: [
      { name: 'Handstand Push-up', repsOrDist: '7 ripetizioni', repsNum: 7 },
      { name: 'Thruster bilanciere', repsOrDist: '7 rip (61 kg)', repsNum: 7, weightKg: 61 },
      { name: 'Knees-to-Elbows (o Toes-to-Bar)', repsOrDist: '7 ripetizioni', repsNum: 7 },
      { name: 'Deadlift bilanciere', repsOrDist: '7 rip (111 kg)', repsNum: 7, weightKg: 111 },
      { name: 'Burpees', repsOrDist: '7 ripetizioni', repsNum: 7 },
      { name: 'Kettlebell Swing', repsOrDist: '7 rip (32 kg)', repsNum: 7, weightKg: 32 },
      { name: 'Pull-up alla sbarra', repsOrDist: '7 ripetizioni', repsNum: 7 }
    ],
    instructions: 'Le serie da 7 passano rapide, la difficoltà è tenere minime le transizioni tra le 7 stazioni.'
  },
  {
    id: 'cf_holleyman',
    name: 'Holleyman',
    honoree: 'SSgt Aaron N. Holleyman • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 35,
    timeCapSec: 2400,
    targetRounds: 30,
    difficulty: 'Elite',
    summary: '30 micro-giri rapidissimi: 5 Wall Ball, 3 HSPU, 1 Power Clean pesante.',
    rxNote: '30 Giri For Time: 5 Wall Ball (9kg), 3 Handstand Push-up, 1 Power Clean (102/70kg).',
    scaledNote: '20 giri oppure Power Clean a 65-75 kg + Pike Push-up.',
    movements: [
      { name: 'Wall Ball Shot', repsOrDist: '5 rip (9 kg)', repsNum: 5, weightKg: 9 },
      { name: 'Handstand Push-up', repsOrDist: '3 ripetizioni', repsNum: 3 },
      { name: 'Power Clean pesante', repsOrDist: '1 rip (102 kg)', repsNum: 1, weightKg: 102 }
    ],
    instructions: 'Imposta il passo come un orologio: circa 55-65 secondi a giro senza mai fermarti.'
  },
  {
    id: 'cf_chad',
    name: 'Chad (1000x)',
    honoree: 'Navy / Special Ops Hero WOD (Chad Wilkinson)',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 50,
    timeCapSec: 3600,
    targetRounds: 1,
    difficulty: 'Elite',
    summary: 'Sfida di resistenza mentale e gambe pura: 1000 Box Step-Up con zaino o giubbotto.',
    rxNote: 'For Time: 1000 Box Step-Up (box 50 cm) con giubbotto/zaino zavorrato 20 kg (14 kg donna).',
    scaledNote: 'Senza zavorra o con 10 kg; riduci a 500 step-up o usa box da 40 cm.',
    movements: [
      { name: 'Box Step-Up zavorrati (50 cm)', repsOrDist: '1000 salite (20 kg)', repsNum: 1000, weightKg: 20 }
    ],
    instructions: 'Alterna sempre le gambe e tieni un ritmo costante (es. 25 salite al minuto = 40 minuti esatti).'
  },
  {
    id: 'cf_clovis',
    name: 'Clovis',
    honoree: '2nd Lt. Clovis T. Ray • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 60,
    timeCapSec: 5400,
    targetRounds: 1,
    difficulty: 'Elite',
    summary: 'Ultra-resistenza eroica: 16 km (10 miglia) di corsa e 150 Burpee Pull-up.',
    rxNote: 'For Time: 16 km Corsa + 150 Burpee Pull-up (divisibili a piacere come preferisci).',
    scaledNote: 'Half Clovis: 8 km Corsa (o 10km Vogatore/SkiErg) + 75 Burpee Pull-up.',
    movements: [
      { name: 'Corsa lunga (o Vogatore / SkiErg)', repsOrDist: '16.000 m', distanceMeters: 16000 },
      { name: 'Burpee Pull-up', repsOrDist: '150 ripetizioni', repsNum: 150 }
    ],
    instructions: 'Puoi fare tutta la corsa prima o spezzare es. 10 giri di 1,6 km + 15 Burpee Pull-up.'
  },
  {
    id: 'cf_bert',
    name: 'Bert',
    honoree: 'Cpl. Albert Gettings • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 45,
    timeCapSec: 3600,
    targetRounds: 1,
    difficulty: 'Elite',
    summary: 'Piramidone endurance a corpo libero con 2,4 km di corsa intervallati.',
    rxNote: 'For Time: 50 Burpees, 400m Run, 100 Push-up, 400m Run, 150 Lunge, 400m Run, 200 Air Squat, 400m Run, 150 Lunge, 400m Run, 100 Push-up, 400m Run, 50 Burpees.',
    scaledNote: 'Dimezza le ripetizioni (25/50/75/100...) mantenendo i 400m di corsa.',
    movements: [
      { name: 'Burpees (50 apertura + 50 chiusura)', repsOrDist: '100 totali', repsNum: 100 },
      { name: 'Push-up (100 + 100)', repsOrDist: '200 totali', repsNum: 200 },
      { name: 'Walking Lunge (150 + 150)', repsOrDist: '300 totali', repsNum: 300 },
      { name: 'Air Squat (al centro)', repsOrDist: '200 ripetizioni', repsNum: 200 },
      { name: 'Corsa 400m × 6 tratti', repsOrDist: '2400 m totali', distanceMeters: 2400 }
    ],
    instructions: 'Dosati fin dall\'inizio sui primi 100 Push-up per non bruciarti prima della discesa della piramide.'
  },
  {
    id: 'cf_bull',
    name: 'Bull',
    honoree: 'Capt. Brandon "Bull" Cyr • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 40,
    timeCapSec: 2700,
    targetRounds: 2,
    difficulty: 'Elite',
    summary: '2 giri mastodontici: corda, Overhead Squat pesante, trazioni e 1,6 km di corsa.',
    rxNote: '2 Giri For Time: 200 Double-Under, 50 Overhead Squat (61kg), 50 Pull-up, 1,6 km Corsa.',
    scaledNote: '200 Single-Under, 35 OHS (40kg) o Front Squat, 35 Pull-up, 1km Corsa/Row.',
    movements: [
      { name: 'Double-Under corda', repsOrDist: '200 salti', repsNum: 200 },
      { name: 'Overhead Squat bilanciere', repsOrDist: '50 rip (61 kg)', repsNum: 50, weightKg: 61 },
      { name: 'Pull-up alla sbarra', repsOrDist: '50 ripetizioni', repsNum: 50 },
      { name: 'Corsa 1,6 km (o 2000m Vogatore)', repsOrDist: '1600 m', distanceMeters: 1600 }
    ],
    instructions: 'Spezza i 50 Overhead Squat in 10-10-10-10-10 per salvare la stabilità delle spalle.'
  },
  {
    id: 'cf_luce',
    name: 'Luce',
    honoree: 'Capt. Ronald G. Luce • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 40,
    timeCapSec: 2700,
    targetRounds: 3,
    difficulty: 'Elite',
    summary: '3 giri endurance con giubbotto zavorrato: 1 km corsa, Muscle-up e 100 Air Squat.',
    rxNote: '3 Giri For Time (con giubbotto 9 kg): 1 km Corsa, 10 Muscle-up, 100 Air Squat.',
    scaledNote: 'Senza giubbotto; 15 Pull-up + 15 Dip al posto dei 10 Muscle-up; 60-70 Air Squat.',
    movements: [
      { name: 'Corsa 1 km (o 1250m Vogatore)', repsOrDist: '1000 m', distanceMeters: 1000 },
      { name: 'Muscle-up (o 15 Pull-up + 15 Dip)', repsOrDist: '10 ripetizioni', repsNum: 10 },
      { name: 'Air Squat', repsOrDist: '100 ripetizioni', repsNum: 100 }
    ],
    instructions: '300 squat e 3 km totali: tieni costante la falcata nella corsa finale.'
  },
  {
    id: 'cf_josh',
    name: 'Josh',
    honoree: 'SSgt Joshua Hager • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 16,
    timeCapSec: 1200,
    targetRounds: 3,
    difficulty: 'RX',
    summary: 'Fran inversa con Overhead Squat e Pull-up raddoppiati: 21/42 - 15/30 - 9/18.',
    rxNote: 'For Time: 21 OHS (43kg) + 42 Pull-up | 15 OHS + 30 Pull-up | 9 OHS + 18 Pull-up.',
    scaledNote: 'Overhead Squat 30 kg (o Front Squat) + 21/15/9 Pull-up.',
    movements: [
      { name: 'Overhead Squat (21 / 15 / 9)', repsOrDist: '21-15-9 (43 kg)', repsNum: 21, weightKg: 43 },
      { name: 'Pull-up alla sbarra (42 / 30 / 18)', repsOrDist: '42-30-18 rip', repsNum: 42 }
    ],
    instructions: '90 Pull-up totali con spalle già stanche dall\'Overhead Squat: gestisci bene la presa.'
  },
  {
    id: 'cf_mcghee',
    name: 'McGhee',
    honoree: 'Cpl. Ryan McGhee • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'amrap',
    durationMin: 30,
    timeCapSec: 1800,
    difficulty: 'RX',
    summary: 'AMRAP 30\' su catena posteriore pesante, piegamenti e salti esplosivi.',
    rxNote: 'AMRAP 30\': 5 Deadlift (125 / 84 kg), 13 Push-up, 9 Box Jump (60 / 50 cm).',
    scaledNote: 'Deadlift a 85-95 kg per garantire tecnica perfetta per 30 minuti.',
    movements: [
      { name: 'Deadlift pesante', repsOrDist: '5 rip (125 kg)', repsNum: 5, weightKg: 125 },
      { name: 'Push-up', repsOrDist: '13 ripetizioni', repsNum: 13 },
      { name: 'Box Jump (60 cm)', repsOrDist: '9 salti', repsNum: 9 }
    ],
    instructions: 'Non correre nei primi 10 minuti: tieni giri da 90 secondi costanti per tutta la mezz\'ora.'
  },
  {
    id: 'cf_griff',
    name: 'Griff',
    honoree: 'SSgt Travis L. Griffin • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 16,
    timeCapSec: 1200,
    targetRounds: 1,
    difficulty: 'Intermedio',
    summary: 'WOD di pura corsa atletica alternata avanti e all\'indietro.',
    rxNote: 'For Time: 800m Corsa, 400m Corsa all\'indietro, 800m Corsa, 400m Corsa all\'indietro.',
    scaledNote: 'Riduci a 400m / 200m oppure 1000m Vogatore + 400m camminata retroversa in sicurezza.',
    movements: [
      { name: 'Corsa avanti', repsOrDist: '800 m', distanceMeters: 800 },
      { name: 'Corsa all\'indietro', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Corsa avanti', repsOrDist: '800 m', distanceMeters: 800 },
      { name: 'Corsa all\'indietro', repsOrDist: '400 m', distanceMeters: 400 }
    ],
    instructions: 'Ottimo per attivazione polpacci e vasto mediale: passa sui 400m indietro a passo sicuro.'
  },
  {
    id: 'cf_bradley',
    name: 'Bradley',
    honoree: 'USAF SrA Bradley R. Smith • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'rounds_cap',
    durationMin: 25,
    timeCapSec: 1800,
    targetRounds: 10,
    difficulty: 'RX',
    summary: '10 round intervallati ad alta intensità: sprint 100m, trazioni, burpees e 30" recupero.',
    rxNote: '10 Giri: Sprint 100m, 10 Pull-up, Sprint 100m, 10 Burpees, poi 30" riposo esatto.',
    scaledNote: 'In palestra: 150m Vogatore/Ski sprint al posto dei 100m corsa; 6-8 giri.',
    movements: [
      { name: 'Sprint 100m (o 150m Row/Ski)', repsOrDist: '100 m', distanceMeters: 100 },
      { name: 'Pull-up alla sbarra', repsOrDist: '10 ripetizioni', repsNum: 10 },
      { name: 'Sprint 100m (o 150m Row/Ski)', repsOrDist: '100 m', distanceMeters: 100 },
      { name: 'Burpees (poi 30" pausa)', repsOrDist: '10 rip + 30" rest', repsNum: 10 }
    ],
    instructions: 'I 30 secondi di recupero fissi a fine round ti permettono di sprintare davvero ad ogni giro!'
  },
  {
    id: 'cf_whitten',
    name: 'Whitten',
    honoree: 'Capt. Dan Whitten • CrossFit Hero WOD',
    category: 'cf_hero',
    type: 'for_time',
    durationMin: 35,
    timeCapSec: 2700,
    targetRounds: 5,
    difficulty: 'Elite',
    summary: '5 round molto completi: KB Swing pesanti, Box Jump, corsa, Burpees e Wall Ball.',
    rxNote: '5 Giri For Time: 22 KB Swing (32kg), 22 Box Jump (60cm), 400m Corsa, 22 Burpees, 22 Wall Ball (9kg).',
    scaledNote: 'KB 24kg, 15 reps per esercizio, Wall Ball 6kg.',
    movements: [
      { name: 'Kettlebell Swing', repsOrDist: '22 rip (32 kg)', repsNum: 22, weightKg: 32 },
      { name: 'Box Jump (60 cm)', repsOrDist: '22 salti', repsNum: 22 },
      { name: 'Corsa 400m (o 500m Vogatore)', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Burpees', repsOrDist: '22 ripetizioni', repsNum: 22 },
      { name: 'Wall Ball Shot', repsOrDist: '22 rip (9 kg)', repsNum: 22, weightKg: 9 }
    ],
    instructions: 'Usa i 400m di corsa come recupero attivo controllato per riuscire ad attaccare subito i 22 burpees.'
  },

  // ============================================================================
  // BENCHMARK & CHIPPER STORICI CROSSFIT
  // ============================================================================
  {
    id: 'cf_filthy_fifty',
    name: 'Filthy Fifty',
    honoree: 'CrossFit Classic Chipper Benchmark',
    category: 'benchmark_chipper',
    type: 'for_time',
    durationMin: 30,
    timeCapSec: 2100,
    targetRounds: 1,
    difficulty: 'RX',
    summary: 'Il chipper leggendario da 500 ripetizioni totali: 50 reps per 10 esercizi in sequenza.',
    rxNote: 'For Time (50 reps ciascuno): Box Jump, Jumping Pull-up, KB Swing 16kg, Walking Lunge, K2E, Push Press 20kg, Back Ext, Wall Ball 9kg, Burpees, Double-Under.',
    scaledNote: 'Dirty Thirty (30 reps per stazione) se vuoi chiuderlo entro 15-18 minuti.',
    movements: [
      { name: 'Box Jump (60 cm)', repsOrDist: '50 salti', repsNum: 50 },
      { name: 'Jumping Pull-up', repsOrDist: '50 ripetizioni', repsNum: 50 },
      { name: 'Kettlebell Swing', repsOrDist: '50 rip (16 kg)', repsNum: 50, weightKg: 16 },
      { name: 'Walking Lunge (Affondi camminati)', repsOrDist: '50 passi', repsNum: 50 },
      { name: 'Knees-to-Elbows (o V-up)', repsOrDist: '50 ripetizioni', repsNum: 50 },
      { name: 'Push Press (bilanciere vuoto)', repsOrDist: '50 rip (20 kg)', repsNum: 50, weightKg: 20 },
      { name: 'Back Extension (o Superman)', repsOrDist: '50 ripetizioni', repsNum: 50 },
      { name: 'Wall Ball Shot', repsOrDist: '50 rip (9 kg)', repsNum: 50, weightKg: 9 },
      { name: 'Burpees', repsOrDist: '50 ripetizioni', repsNum: 50 },
      { name: 'Double-Under corda', repsOrDist: '50 salti', repsNum: 50 }
    ],
    instructions: 'Regola d\'oro: non spezzare nulla oltre 15-20 reps, transizioni istantanee e accelera sugli ultimi 50 salti!'
  },
  {
    id: 'cf_fight_gone_bad',
    name: 'Fight Gone Bad (FGB)',
    honoree: 'CrossFit Classic Benchmark (Greg Glassman / BJ Penn)',
    category: 'benchmark_chipper',
    type: 'rounds_cap',
    durationMin: 17,
    timeCapSec: 1020,
    targetRounds: 3,
    difficulty: 'RX',
    summary: '3 riprese da 5 minuti (1 min per stazione, 1 min pausa) ispirate a un match MMA.',
    rxNote: '3 Giri: 1\' Wall Ball (9kg), 1\' Sumo Deadlift High Pull (34kg), 1\' Box Jump (50cm), 1\' Push Press (34kg), 1\' Row (Calorie), 1\' Riposo.',
    scaledNote: 'Usa 20-25 kg per SDHP e Push Press; somma tutte le ripetizioni + calorie dei 3 round.',
    movements: [
      { name: 'Stazione 1 (1 min): Wall Ball Shot', repsOrDist: 'Max rip (9 kg)', weightKg: 9 },
      { name: 'Stazione 2 (1 min): Sumo Deadlift High Pull', repsOrDist: 'Max rip (34 kg)', weightKg: 34 },
      { name: 'Stazione 3 (1 min): Box Jump (50 cm)', repsOrDist: 'Max salti' },
      { name: 'Stazione 4 (1 min): Push Press bilanciere', repsOrDist: 'Max rip (34 kg)', weightKg: 34 },
      { name: 'Stazione 5 (1 min): Vogatore (Calorie)', repsOrDist: 'Max calorie' }
    ],
    instructions: '5 minuti di lavoro continuo (cambi stazione allo scoccare del minuto senza pausa), poi 1 minuto di recupero totale.'
  },
  {
    id: 'cf_king_kong',
    name: 'King Kong',
    honoree: 'CrossFit Classic Elite Benchmark',
    category: 'benchmark_chipper',
    type: 'for_time',
    durationMin: 8,
    timeCapSec: 600,
    targetRounds: 3,
    difficulty: 'Elite',
    summary: 'Test leggendario di forza massimale + ginnastica avanzata in soli 3 micro-round.',
    rxNote: '3 Giri For Time: 1 Deadlift (206 / 147 kg), 2 Muscle-up, 3 Squat Clean (113 / 79 kg), 4 Handstand Push-up.',
    scaledNote: 'Adatta i carichi all\'~85% 1RM (es. Stacco 140kg, Clean 75kg) e usa Strict Pull-up + Dip.',
    movements: [
      { name: 'Deadlift massimale', repsOrDist: '1 rip (206 kg)', repsNum: 1, weightKg: 206 },
      { name: 'Muscle-up (anelli o sbarra)', repsOrDist: '2 ripetizioni', repsNum: 2 },
      { name: 'Squat Clean pesante', repsOrDist: '3 rip (113 kg)', repsNum: 3, weightKg: 113 },
      { name: 'Handstand Push-up', repsOrDist: '4 ripetizioni', repsNum: 4 }
    ],
    instructions: '30 ripetizioni totali ma con carichi altissimi: prepara i due bilancieri prima di partire.'
  },
  {
    id: 'cf_the_chief',
    name: 'The Chief',
    honoree: 'CrossFit Interval Benchmark',
    category: 'benchmark_chipper',
    type: 'rounds_cap',
    durationMin: 19,
    timeCapSec: 1140,
    targetRounds: 5,
    difficulty: 'RX',
    summary: '5 blocchi AMRAP da 3 minuti intervallati da 1 minuto di recupero completo.',
    rxNote: '5 × (AMRAP 3 minuti + 1 minuto riposo): 3 Power Clean (61/43kg), 6 Push-up, 9 Air Squat.',
    scaledNote: 'Power Clean 40-45 kg per fare tutti i giri in modo fluido e continuo.',
    movements: [
      { name: 'Power Clean bilanciere', repsOrDist: '3 rip (61 kg)', repsNum: 3, weightKg: 61 },
      { name: 'Push-up', repsOrDist: '6 ripetizioni', repsNum: 6 },
      { name: 'Air Squat', repsOrDist: '9 ripetizioni', repsNum: 9 }
    ],
    instructions: 'Ogni 3 minuti riparti dal movimento dove ti eri fermato (o riparti da zero annotando i giri totali).'
  },
  {
    id: 'cf_bear_complex',
    name: 'Bear Complex',
    honoree: 'CrossFit Barbell Strength Benchmark',
    category: 'benchmark_chipper',
    type: 'rounds_cap',
    durationMin: 25,
    timeCapSec: 1500,
    targetRounds: 5,
    difficulty: 'RX',
    summary: '5 round × 7 complessi unbroken da 5 esercizi ciascuno aumentando il carico ad ogni round.',
    rxNote: '5 Round da 7 complessi unbroken (senza posare il bilanciere): Power Clean → Front Squat → Push Press → Back Squat → Push Press.',
    scaledNote: 'Parti da un carico leggero (40kg) e sali progressivamente di +5kg per round finché la tecnica è pulita.',
    movements: [
      { name: 'Power Clean → Front Squat → Push Press → Back Squat → Push Press', repsOrDist: '7 complessi × 5 round', repsNum: 7, weightKg: 50 }
    ],
    instructions: 'Non puoi appoggiare il bilanciere a terra finché non hai chiuso tutti i 7 complessi del round. Riposo libero tra i round.'
  },
  {
    id: 'cf_baseline',
    name: 'CrossFit Baseline',
    honoree: 'CrossFit Introductory Benchmark',
    category: 'benchmark_chipper',
    type: 'for_time',
    durationMin: 7,
    timeCapSec: 600,
    targetRounds: 1,
    difficulty: 'Intermedio',
    summary: 'Il test d\'ingresso universale per misurare la forma atletica generale su 5 stazioni.',
    rxNote: 'For Time: 500m Vogatore, 40 Air Squat, 30 Sit-up, 20 Push-up, 10 Pull-up.',
    scaledNote: 'Ring Row al posto dei Pull-up; ottimo da ripetere ogni 8 settimane per misurare i progressi.',
    movements: [
      { name: 'Vogatore Concept2', repsOrDist: '500 m', distanceMeters: 500 },
      { name: 'Air Squat', repsOrDist: '40 ripetizioni', repsNum: 40 },
      { name: 'Sit-up', repsOrDist: '30 ripetizioni', repsNum: 30 },
      { name: 'Push-up', repsOrDist: '20 ripetizioni', repsNum: 20 },
      { name: 'Pull-up alla sbarra', repsOrDist: '10 ripetizioni', repsNum: 10 }
    ],
    instructions: 'Sprint controllato sotto i 5-6 minuti: rema attorno all\'85-90% per non arrivare cotto su squat e push-up.'
  },
  {
    id: 'cf_heavy_grace',
    name: 'Heavy Grace / Isabel Heavy',
    honoree: 'CrossFit Strength-Conditioning Benchmark',
    category: 'benchmark_chipper',
    type: 'for_time',
    durationMin: 10,
    timeCapSec: 720,
    targetRounds: 1,
    difficulty: 'Elite',
    summary: '30 Clean & Jerk ad altissimo carico (102 kg uomo / 70 kg donna).',
    rxNote: 'For Time: 30 Clean & Jerk 102 kg (70 kg donna).',
    scaledNote: 'Carico ~75-80% del tuo 1RM Clean & Jerk (es. 70-80 kg).',
    movements: [
      { name: 'Clean & Jerk pesante bilanciere', repsOrDist: '30 rip (102/70 kg)', repsNum: 30, weightKg: 80 }
    ],
    instructions: 'Singole regolari ogni 12-15 secondi con respirazione profonda prima di staccare.'
  }
];

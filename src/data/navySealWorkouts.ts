import {
  ExerciseVariant,
  MetconConfig,
  MetconEmomMode,
  MetconMovementItem,
  MetconResultLog
} from '../types/workout';
import { CROSSFIT_BENCHMARK_WODS } from './crossfitBenchmarkWods';
import { INITIAL_EXERCISE_VARIANTS } from './defaultVariants';
import { buildMetconMovementSemanticSnapshot } from '../utils/metconSemanticSnapshot';

export type NavySealCategory =
  | 'hero_wod'
  | 'bodyweight'
  | 'barbell_kb'
  | 'buds_test'
  | 'the_girls'
  | 'cf_hero'
  | 'benchmark_chipper';

export interface NavySealWorkout {
  id: string;
  name: string;
  honoree: string;
  category: NavySealCategory;
  type: 'amrap' | 'for_time' | 'rounds_cap' | 'emom';
  durationMin: number;
  timeCapSec: number;
  targetRounds?: number;
  emomIntervalSec?: number;
  emomMode?: MetconEmomMode;
  difficulty: 'RX' | 'Elite' | 'Intermedio';
  summary: string;
  rxNote: string;
  scaledNote: string;
  movements: MetconMovementItem[];
  instructions: string;
}

export const NAVY_SEAL_WORKOUTS: NavySealWorkout[] = [
  {
    id: 'seal_murph',
    name: 'Murph',
    honoree: 'Lt. Michael P. Murphy • Navy SEAL',
    category: 'hero_wod',
    type: 'for_time',
    durationMin: 45,
    timeCapSec: 2700,
    targetRounds: 1,
    difficulty: 'Elite',
    summary: 'Il WOD Navy SEAL più famoso al mondo: 3,2 km di corsa e 600 ripetizioni calisteniche.',
    rxNote: 'Giubbotto zavorrato 9 kg (6 kg donna). Puoi suddividere trazioni/piegamenti/squat (es. 20 giri Cindy 5-10-15).',
    scaledNote: 'Senza giubbotto, oppure Half Murph (800m + 50/100/150 + 800m). In palestra: 2000m Vogatore al posto di 1,6km.',
    movements: [
      { name: 'Corsa 1,6 km (o 2000m Vogatore)', repsOrDist: '1600 m', distanceMeters: 1600 },
      { name: 'Pull-up (Trazioni alla sbarra)', repsOrDist: '100 ripetizioni', repsNum: 100 },
      { name: 'Push-up (Piegamenti a terra)', repsOrDist: '200 ripetizioni', repsNum: 200 },
      { name: 'Air Squat (Squat a corpo libero)', repsOrDist: '300 ripetizioni', repsNum: 300 },
      { name: 'Corsa finale 1,6 km (o 2000m Vogatore)', repsOrDist: '1600 m', distanceMeters: 1600 }
    ],
    instructions: 'Partition consigliato: dopo il primo 1,6 km fai 20 giri di 5 Pull-up + 10 Push-up + 15 Air Squat, poi chiudi con 1,6 km di corsa.'
  },
  {
    id: 'seal_jt',
    name: 'JT',
    honoree: 'PO1 Jeff Taylor • Navy SEAL',
    category: 'hero_wod',
    type: 'for_time',
    durationMin: 20,
    timeCapSec: 1200,
    targetRounds: 3,
    difficulty: 'RX',
    summary: 'Schema 21-15-9 ad alta congestione di spinta upper body.',
    rxNote: '21-15-9 ripetizioni di Handstand Push-up, Ring Dip e Push-up nel minor tempo possibile.',
    scaledNote: 'Pike Push-up o Push Press manubri al posto di HSPU; Dip alle panche/parallele al posto degli anelli.',
    movements: [
      { name: 'Handstand Push-up (o Military/Pike Push-up)', repsOrDist: '21 - 15 - 9 rip', repsNum: 21 },
      { name: 'Ring Dip (o Dip alle parallele)', repsOrDist: '21 - 15 - 9 rip', repsNum: 21 },
      { name: 'Push-up a terra', repsOrDist: '21 - 15 - 9 rip', repsNum: 21 }
    ],
    instructions: '3 giri decrescenti (21, poi 15, poi 9 reps). Gestisci il cedimento dei tricipiti con micro-serie fin dal giro da 21.'
  },
  {
    id: 'seal_michael',
    name: 'Michael',
    honoree: 'Lt. Michael McGreevy • Navy SEAL',
    category: 'hero_wod',
    type: 'for_time',
    durationMin: 25,
    timeCapSec: 1500,
    targetRounds: 3,
    difficulty: 'RX',
    summary: '3 giri resistenti tra corsa, catena posteriore e core puro.',
    rxNote: '3 giri For Time: 800m Corsa, 50 Back Extension, 50 Sit-up.',
    scaledNote: 'In palestra: 1000m Vogatore o 25 cal Air Bike al posto della corsa; Superman / Good Morning leggero al posto di Back Ext.',
    movements: [
      { name: 'Corsa 800m (o 1000m Vogatore)', repsOrDist: '800 m', distanceMeters: 800 },
      { name: 'Back Extension (o Superman / RDL leggero)', repsOrDist: '50 ripetizioni', repsNum: 50 },
      { name: 'Sit-up a terra', repsOrDist: '50 ripetizioni', repsNum: 50 }
    ],
    instructions: 'Mantieni un passo aerobico costante sugli 800m e spezza i 50 sit-up in 25+25 senza perdere transizione.'
  },
  {
    id: 'seal_danny',
    name: 'Danny',
    honoree: 'GM2 Danny Dietz • Navy SEAL (Op. Red Wings)',
    category: 'barbell_kb',
    type: 'amrap',
    durationMin: 20,
    timeCapSec: 1200,
    difficulty: 'RX',
    summary: 'AMRAP 20 minuti di potenza gambe, spinta con bilanciere e tirata.',
    rxNote: 'AMRAP 20\': 30 Box Jump (60cm), 20 Push Press (52 kg), 30 Pull-up.',
    scaledNote: 'Push Press a 35-40 kg (o 2 manubri 16kg), Box Step-up o Box 50cm, Jumping/Band Pull-up.',
    movements: [
      { name: 'Box Jump (60 / 50 cm)', repsOrDist: '30 salti', repsNum: 30 },
      { name: 'Push Press bilanciere', repsOrDist: '20 rip (52 kg)', repsNum: 20, weightKg: 52 },
      { name: 'Pull-up alla sbarra', repsOrDist: '30 ripetizioni', repsNum: 30 }
    ],
    instructions: 'Spezza fin dall\'inizio Push Press (10+10 o 12+8) e Pull-up (10-10-10) per tenere il ritmo costante tutti i 20 minuti.'
  },
  {
    id: 'seal_badger',
    name: 'Badger',
    honoree: 'CPO Mark Carter • Navy SEAL',
    category: 'barbell_kb',
    type: 'for_time',
    durationMin: 35,
    timeCapSec: 2100,
    targetRounds: 3,
    difficulty: 'Elite',
    summary: '3 round durissimi ad alto volume di Squat Clean, trazioni e corsa.',
    rxNote: '3 giri For Time: 30 Squat Clean (43 kg), 30 Pull-up, 800m Corsa.',
    scaledNote: 'Squat Clean a 30 kg o con 2 Manubri (14-16kg); 20 Pull-up per giro; 1000m Vogatore al posto della corsa.',
    movements: [
      { name: 'Squat Clean bilanciere', repsOrDist: '30 rip (43 kg)', repsNum: 30, weightKg: 43 },
      { name: 'Pull-up alla sbarra', repsOrDist: '30 ripetizioni', repsNum: 30 },
      { name: 'Corsa 800m (o 1000m Vogatore)', repsOrDist: '800 m', distanceMeters: 800 }
    ],
    instructions: 'Lavora gli Squat Clean in rapide serie da 5-6 ripetizioni con pause brevi (5-10s), poi recupera attivamente nei primi 200m di corsa.'
  },
  {
    id: 'seal_nate',
    name: 'Nate',
    honoree: 'CPO Nate Hardy • Navy SEAL',
    category: 'barbell_kb',
    type: 'amrap',
    durationMin: 20,
    timeCapSec: 1200,
    difficulty: 'RX',
    summary: 'AMRAP 20 minuti esplosivo: forza ginnastica + Kettlebell Swing pesante.',
    rxNote: 'AMRAP 20\': 2 Muscle-up, 4 Handstand Push-up, 8 Kettlebell Swing (32 kg).',
    scaledNote: 'Sostituisci 2 Muscle-up con 4 Pull-up + 4 Dip; HSPU con Pike Push-up o Push Press; KB Swing a 20-24 kg.',
    movements: [
      { name: 'Muscle-up (o 4 Pull-up + 4 Dip)', repsOrDist: '2 rip (o 4+4)', repsNum: 2 },
      { name: 'Handstand Push-up (o Push Press)', repsOrDist: '4 ripetizioni', repsNum: 4 },
      { name: 'Kettlebell Swing pesante', repsOrDist: '8 rip (32 kg)', repsNum: 8, weightKg: 32 }
    ],
    instructions: 'Ogni giro è brevissimo (~40-60s). Punta alla regolarità tipo EMOM per accumulare 15-20+ giri.'
  },
  {
    id: 'seal_jason',
    name: 'Jason',
    honoree: 'SO1 Jason Dale Lewis • Navy SEAL',
    category: 'bodyweight',
    type: 'for_time',
    durationMin: 25,
    timeCapSec: 1500,
    targetRounds: 4,
    difficulty: 'Elite',
    summary: '250 Air Squat combinati con Muscle-up a scalare (5-10-15-20).',
    rxNote: 'For Time: 100 Air Squat + 5 MU | 75 Squat + 10 MU | 50 Squat + 15 MU | 25 Squat + 20 MU.',
    scaledNote: 'Se non hai i Muscle-up: esegui Chest-to-Bar Pull-up + Dip (es. 10+10 al posto di 5 MU) oppure trazioni strette + push-up.',
    movements: [
      { name: 'Air Squat (100 / 75 / 50 / 25)', repsOrDist: '100-75-50-25 rip', repsNum: 100 },
      { name: 'Muscle-up (5 / 10 / 15 / 20) o Trazioni+Dip', repsOrDist: '5-10-15-20 rip', repsNum: 5 }
    ],
    instructions: '4 blocchi progressivi: scendono gli Air Squat (100→75→50→25), raddoppia l\'impegno sulla parte alta (5→10→15→20).'
  },
  {
    id: 'seal_tommy_v',
    name: 'Tommy V',
    honoree: 'SCPO Thomas Valentine • Navy SEAL',
    category: 'barbell_kb',
    type: 'for_time',
    durationMin: 20,
    timeCapSec: 1200,
    targetRounds: 3,
    difficulty: 'Elite',
    summary: 'Thruster pesanti accoppiati a salite alla fune in schema 21-15-9 / 12-9-6.',
    rxNote: '21 Thruster (52kg) + 12 Rope Climb | 15 Thruster + 9 Rope Climb | 9 Thruster + 6 Rope Climb.',
    scaledNote: 'Thruster a 35-40 kg; se non hai la fune usa 3 Trazioni strette o 2 Towel Pull-up per ogni Rope Climb.',
    movements: [
      { name: 'Thruster bilanciere (21 / 15 / 9)', repsOrDist: '21-15-9 (52 kg)', repsNum: 21, weightKg: 52 },
      { name: 'Rope Climb 4,5m (12 / 9 / 6) o Trazioni Strict', repsOrDist: '12-9-6 salite', repsNum: 12 }
    ],
    instructions: 'Gestisci la presa sugli avambracci: usa bene il gancio con i piedi sulla fune e spezza i 21 Thruster in 11+10.'
  },
  {
    id: 'seal_adam_brown',
    name: 'Adam Brown',
    honoree: 'CPO Adam Brown • SEAL Team Six (DEVGRU)',
    category: 'barbell_kb',
    type: 'for_time',
    durationMin: 30,
    timeCapSec: 1800,
    targetRounds: 2,
    difficulty: 'Elite',
    summary: '2 round leggendari con Stacco pesante, Box Jump, Wall Ball, Clean e Trazioni.',
    rxNote: '2 Giri For Time: 24 Deadlift (134kg), 24 Box Jump, 24 Wall Ball, 24 Bench (88kg), 24 Box Jump, 24 Clean (66kg).',
    scaledNote: 'Versione Palestra: Deadlift 90kg, Panca/Push-up 60kg, Clean 45kg, Wall Ball 9kg, Box Jump 60cm.',
    movements: [
      { name: 'Stacco da terra (Deadlift)', repsOrDist: '24 rip (134/90 kg)', repsNum: 24, weightKg: 90 },
      { name: 'Box Jump (60 cm)', repsOrDist: '24 salti', repsNum: 24 },
      { name: 'Wall Ball Shot (9 kg)', repsOrDist: '24 ripetizioni', repsNum: 24, weightKg: 9 },
      { name: 'Panca Piana Bilanciere', repsOrDist: '24 rip (88/60 kg)', repsNum: 24, weightKg: 60 },
      { name: 'Power Clean bilanciere', repsOrDist: '24 rip (66/45 kg)', repsNum: 24, weightKg: 45 }
    ],
    instructions: '2 giri monumentali. Proteggi la schiena con serie pulite da 6-8 reps sullo stacco e respira in cima ad ogni Wall Ball.'
  },
  {
    id: 'seal_axelson',
    name: 'Axelson (Axe)',
    honoree: 'SO2 Matthew Axelson • Navy SEAL (Op. Red Wings)',
    category: 'barbell_kb',
    type: 'for_time',
    durationMin: 25,
    timeCapSec: 1500,
    targetRounds: 3,
    difficulty: 'RX',
    summary: 'WOD tributo a Matthew Axelson: spinte overhead, trazioni, thruster e sprint.',
    rxNote: '3 Giri For Time: 400m Corsa, 20 Push Press (43kg), 20 Pull-up, 20 Air Squat.',
    scaledNote: 'Push Press con 30 kg o 2 Manubri 14 kg; 500m Vogatore al posto dei 400m di corsa.',
    movements: [
      { name: 'Corsa 400m (o 500m Vogatore)', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Push Press bilanciere', repsOrDist: '20 rip (43 kg)', repsNum: 20, weightKg: 43 },
      { name: 'Pull-up alla sbarra', repsOrDist: '20 ripetizioni', repsNum: 20 },
      { name: 'Air Squat veloci', repsOrDist: '20 ripetizioni', repsNum: 20 }
    ],
    instructions: '3 giri ad alta intensità metabolica: spingi negli ultimi 200m di corsa e mantieni gli squat unbroken.'
  },
  {
    id: 'seal_glen',
    name: 'Glen',
    honoree: 'SO1 Glen Doherty • Ex-Navy SEAL',
    category: 'barbell_kb',
    type: 'for_time',
    durationMin: 45,
    timeCapSec: 2700,
    targetRounds: 1,
    difficulty: 'Elite',
    summary: 'Chipper epico di resistenza militare: bilanciere, 3,2 km corsa, fune e 100 burpees.',
    rxNote: 'For Time: 30 Clean & Jerk (61kg), 1.6km Corsa, 10 Rope Climb, 1.6km Corsa, 100 Burpees.',
    scaledNote: 'Clean & Jerk 40-45kg; 25 Pull-up strict al posto dei 10 Rope Climb; 60 Burpees finali.',
    movements: [
      { name: 'Clean & Jerk bilanciere', repsOrDist: '30 rip (61 kg)', repsNum: 30, weightKg: 61 },
      { name: 'Corsa 1,6 km (o 2000m Vogatore)', repsOrDist: '1600 m', distanceMeters: 1600 },
      { name: 'Rope Climb 4,5m (o 25 Pull-up Strict)', repsOrDist: '10 salite', repsNum: 10 },
      { name: 'Corsa 1,6 km (o 2000m Vogatore)', repsOrDist: '1600 m', distanceMeters: 1600 },
      { name: 'Burpees classici', repsOrDist: '100 ripetizioni', repsNum: 100 }
    ],
    instructions: 'Un vero test mentale. Esegui i Clean & Jerk in singole veloci (1 rep ogni 4s) per non arrivare imballato alla prima corsa.'
  },
  {
    id: 'seal_blake',
    name: 'Blake',
    honoree: 'HMC Blake H. Stephens • Navy Corpsman / SEAL Support',
    category: 'barbell_kb',
    type: 'for_time',
    durationMin: 25,
    timeCapSec: 1500,
    targetRounds: 4,
    difficulty: 'RX',
    summary: '4 giri completi: affondi con piastra, box jump, wall ball e piegamenti in verticale.',
    rxNote: '4 Giri For Time: 30m Overhead Lunge (20kg piastra), 30 Box Jump, 20 Wall Ball, 10 HSPU.',
    scaledNote: 'Affondi con piastra al petto (10-15kg) o manubri; 20 Box Jump; Pike Push-up al posto di HSPU.',
    movements: [
      { name: 'Affondi camminati Overhead Plate', repsOrDist: '30 metri (20 kg)', distanceMeters: 30, weightKg: 20 },
      { name: 'Box Jump (60 cm)', repsOrDist: '30 salti', repsNum: 30 },
      { name: 'Wall Ball Shot (9 kg)', repsOrDist: '20 ripetizioni', repsNum: 20, weightKg: 9 },
      { name: 'Handstand Push-up (o Pike Push-up)', repsOrDist: '10 ripetizioni', repsNum: 10 }
    ],
    instructions: '4 giri regolari. Le spalle lavorano in ogni stazione (affondi OH, lancio wall ball, HSPU): gestisci il lattato fin dal 2° giro.'
  },
  {
    id: 'seal_loredo',
    name: 'Loredo',
    honoree: 'Special Warfare Conditioning Benchmark',
    category: 'bodyweight',
    type: 'for_time',
    durationMin: 25,
    timeCapSec: 1500,
    targetRounds: 6,
    difficulty: 'RX',
    summary: '6 giri pura resistenza gambe & push-up senza alcun attrezzo.',
    rxNote: '6 Giri For Time: 24 Air Squat, 24 Push-up, 24 Affondi camminati, 400m Corsa.',
    scaledNote: 'Ottimo anche a casa o all\'aperto. In palestra: 500m Vogatore o 25 cal Air Bike al posto dei 400m.',
    movements: [
      { name: 'Air Squat', repsOrDist: '24 ripetizioni', repsNum: 24 },
      { name: 'Push-up', repsOrDist: '24 ripetizioni', repsNum: 24 },
      { name: 'Affondi camminati a corpo libero', repsOrDist: '24 passi', repsNum: 24 },
      { name: 'Corsa 400m (o 500m Vogatore)', repsOrDist: '400 m', distanceMeters: 400 }
    ],
    instructions: '6 giri veloci: target ~3-4 minuti a giro. Tieni i Push-up in 12+12 o 8-8-8 prima che ceda il tricipite.'
  },
  {
    id: 'seal_daniel',
    name: 'Daniel',
    honoree: 'Navy / Tactical Hero WOD',
    category: 'barbell_kb',
    type: 'for_time',
    durationMin: 22,
    timeCapSec: 1320,
    targetRounds: 1,
    difficulty: 'RX',
    summary: 'Piramide simmetrica di Pull-up, Corsa e Thruster per mettere alla prova il motore aerobico.',
    rxNote: 'For Time: 50 Pull-up, 400m Run, 21 Thruster (43kg), 800m Run, 21 Thruster (43kg), 400m Run, 50 Pull-up.',
    scaledNote: '35 Pull-up, Thruster 30 kg, oppure Vogatore 500m/1000m/500m al posto della corsa.',
    movements: [
      { name: 'Pull-up alla sbarra', repsOrDist: '50 ripetizioni', repsNum: 50 },
      { name: 'Corsa 400m', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Thruster bilanciere', repsOrDist: '21 rip (43 kg)', repsNum: 21, weightKg: 43 },
      { name: 'Corsa 800m', repsOrDist: '800 m', distanceMeters: 800 },
      { name: 'Thruster bilanciere', repsOrDist: '21 rip (43 kg)', repsNum: 21, weightKg: 43 },
      { name: 'Corsa 400m', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Pull-up alla sbarra', repsOrDist: '50 ripetizioni', repsNum: 50 }
    ],
    instructions: 'Non esaurire i dorsali nei primi 50 Pull-up; conserva presa ed energia per gli ultimi 50 dopo il secondo blocco di Thruster.'
  },
  {
    id: 'seal_ryan',
    name: 'Ryan',
    honoree: 'Naval Special Warfare Tribute WOD',
    category: 'bodyweight',
    type: 'for_time',
    durationMin: 20,
    timeCapSec: 1200,
    targetRounds: 5,
    difficulty: 'RX',
    summary: '5 giri ad alta frequenza cardiaca: tirata esplosiva + burpees.',
    rxNote: '5 Giri For Time: 7 Muscle-up (o 14 Chest-to-Bar), 21 Burpees.',
    scaledNote: 'Versione accessibile: 10 Pull-up + 10 Push-up + 15 Burpees per 5 giri.',
    movements: [
      { name: 'Muscle-up (o 14 Pull-up + Dip)', repsOrDist: '7 ripetizioni', repsNum: 7 },
      { name: 'Burpees petto a terra', repsOrDist: '21 ripetizioni', repsNum: 21 }
    ],
    instructions: '105 Burpees totali. Mantieni i Burpees con cadenza ritmica costante senza pause lunghe a terra.'
  },
  {
    id: 'seal_helton',
    name: 'Helton',
    honoree: 'Tactical / Special Ops WOD',
    category: 'barbell_kb',
    type: 'for_time',
    durationMin: 30,
    timeCapSec: 1800,
    targetRounds: 3,
    difficulty: 'Elite',
    summary: '3 giri devastanti per gambe e presa: corsa, squat clean con manubri e burpees.',
    rxNote: '3 Giri For Time: 800m Corsa, 30 Dumbbell Squat Clean (22.5 kg x2), 30 Burpees.',
    scaledNote: 'Manubri da 12-16 kg; 20 Dumbbell Squat Clean + 20 Burpees; 1000m Vogatore per corsa.',
    movements: [
      { name: 'Corsa 800m (o 1000m Vogatore)', repsOrDist: '800 m', distanceMeters: 800 },
      { name: 'Squat Clean con 2 Manubri', repsOrDist: '30 rip (22kg × 2)', repsNum: 30, weightKg: 22 },
      { name: 'Burpees classici', repsOrDist: '30 ripetizioni', repsNum: 30 }
    ],
    instructions: 'Tre giri veri di pura tenuta mentale. Spezza i manubri in serie da 10 con recupero breve e respira nei burpees.'
  },
  {
    id: 'seal_pst',
    name: 'Navy SEAL PST (Test Ufficiale)',
    honoree: 'US Navy SEAL Physical Screening Test',
    category: 'buds_test',
    type: 'for_time',
    durationMin: 30,
    timeCapSec: 1800,
    targetRounds: 1,
    difficulty: 'Intermedio',
    summary: 'Il test fisico ufficiale di selezione per accedere al corso BUD/S dei Navy SEAL.',
    rxNote: '1) 500y Nuoto/Vogatore (<9\'30") • 2) Push-up 2\' (min 50, target 90+) • 3) Sit-up 2\' (min 50, target 90+) • 4) Pull-up Max (min 10, target 20+) • 5) 2,4km Corsa (<10\'30").',
    scaledNote: 'In palestra sostituisci i 500y Nuoto con 1000m Vogatore o SkiErg. Recupero fisso tra le prove: 2 min tra forza e 10 min prima della corsa.',
    movements: [
      { name: '500y Nuoto (o 1000m Vogatore massimo passo)', repsOrDist: '1000 m Row / 500y', distanceMeters: 1000 },
      { name: 'Push-up (Massimo in 2 minuti)', repsOrDist: 'Max reps (2 min)', repsNum: 60 },
      { name: 'Curl-up / Sit-up (Massimo in 2 minuti)', repsOrDist: 'Max reps (2 min)', repsNum: 60 },
      { name: 'Pull-up Strict Dead Hang (Senza tempo)', repsOrDist: 'Max reps (15+)', repsNum: 15 },
      { name: 'Corsa 2,4 km (1.5 Miglia)', repsOrDist: '2400 m', distanceMeters: 2400 }
    ],
    instructions: 'Esegui le 5 stazioni in sequenza annotando il tuo punteggio totale e il tempo di corsa finale nel diario sensazioni.'
  },
  {
    id: 'seal_buds_grinder',
    name: 'BUD/S The Grinder',
    honoree: 'Coronado Naval Amphibious Base Conditioning',
    category: 'buds_test',
    type: 'for_time',
    durationMin: 24,
    timeCapSec: 1440,
    targetRounds: 4,
    difficulty: 'RX',
    summary: 'Circuito stile "Hell Week": alta tolleranza all\'acido lattico, core anfibio e trazioni.',
    rxNote: '4 Giri For Time: 400m Corsa, 20 Burpees, 30 Flutter Kicks (per lato), 20 Push-up, 15 Pull-up, 30 Air Squat.',
    scaledNote: 'Riduci a 3 giri oppure scala Push-up/Pull-up a 12/10 ripetizioni.',
    movements: [
      { name: 'Corsa 400m (o 30 cal Air Bike)', repsOrDist: '400 m', distanceMeters: 400 },
      { name: 'Burpees Militari', repsOrDist: '20 ripetizioni', repsNum: 20 },
      { name: 'Flutter Kicks (Gambe tese core)', repsOrDist: '30 per gamba', repsNum: 30 },
      { name: 'Push-up', repsOrDist: '20 ripetizioni', repsNum: 20 },
      { name: 'Pull-up alla sbarra', repsOrDist: '15 ripetizioni', repsNum: 15 },
      { name: 'Air Squat', repsOrDist: '30 ripetizioni', repsNum: 30 }
    ],
    instructions: '4 giri senza tregua come al Grinder di Coronado. Mantieni le transizioni sotto i 10 secondi.'
  }
];

export const ALL_CROSSFIT_WODS: NavySealWorkout[] = [
  ...NAVY_SEAL_WORKOUTS,
  ...CROSSFIT_BENCHMARK_WODS
];

const EXTERNAL_WOD_GEAR_REGEX =
  /(bilanciere|manubr|kettlebell|\bkb\b|wall ball|thruster|clean|snatch|deadlift|stacco|swing|push press|push jerk|panca piana|piastra|sandbag|box step-up zavorrati|overhead squat|^vogatore|stazione \d.*vogatore|air bike|assault|skierg)/i;

export function isBodyweightWod(wod: NavySealWorkout): boolean {
  if (wod.category === 'bodyweight') return true;
  return !wod.movements.some(
    m => (m.weightKg && m.weightKg > 0) || EXTERNAL_WOD_GEAR_REGEX.test(m.name)
  );
}

export function toNavySealMetconResultLog(wod: NavySealWorkout, variants?: readonly ExerciseVariant[]): MetconResultLog {
  const prefix = wod.id.startsWith('seal_') ? 'Navy SEAL' : 'CrossFit';
  const targetVariants = variants || INITIAL_EXERCISE_VARIANTS;
  return {
    title: `${prefix}: ${wod.name}`,
    type: wod.type,
    movements: wod.movements.map(m => ({
      ...m,
      semanticSnapshot: m.semanticSnapshot || buildMetconMovementSemanticSnapshot({
        variantId: m.variantId,
        name: m.name,
        variants: targetVariants
      })
    })),
    roundsCompleted: 0,
    partialReps: 0,
    elapsedTimeSec: 0,
    sensations: '',
    instructions: `${wod.honoree} — ${wod.rxNote}`,
    timeCapSec: wod.timeCapSec,
    targetRounds: wod.targetRounds,
    emomIntervalSec: wod.emomIntervalSec,
    ...(wod.type === 'emom' && wod.emomMode !== undefined
      ? { emomMode: wod.emomMode }
      : {})
  };
}

export function toNavySealMetconConfig(wod: NavySealWorkout, variants?: readonly ExerciseVariant[]): MetconConfig {
  const prefix = wod.id.startsWith('seal_') ? 'Navy SEAL' : 'CrossFit';
  const targetVariants = variants || INITIAL_EXERCISE_VARIANTS;
  return {
    id: `${wod.id}_${Date.now()}`,
    title: `${prefix}: ${wod.name}`,
    type: wod.type,
    durationSec: wod.timeCapSec,
    targetRounds: wod.targetRounds,
    timeCapSec: wod.timeCapSec,
    emomIntervalSec: wod.emomIntervalSec,
    ...(wod.type === 'emom' && wod.emomMode !== undefined
      ? { emomMode: wod.emomMode }
      : {}),
    movements: wod.movements.map(m => ({
      ...m,
      semanticSnapshot: m.semanticSnapshot || buildMetconMovementSemanticSnapshot({
        variantId: m.variantId,
        name: m.name,
        variants: targetVariants
      })
    })),
    instructions: `${wod.instructions} (${wod.rxNote})`
  };
}

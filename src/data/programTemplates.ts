import { WorkoutRoutine, RoutineStandaloneBlock, SuperSetPair, MetconConfig, CardioConfig } from '../types/workout';
import { NAVY_SEAL_WORKOUTS, toNavySealMetconConfig } from './navySealWorkouts';

export type ProgramFormatCategory = 'forza' | 'ipertrofia' | 'conditioning' | 'corpo_libero';

export interface ProgramFormatTemplate {
  id: string;
  name: string;
  authorOrOrigin: string;
  category: ProgramFormatCategory;
  badge: string;
  level: string;
  summary: string;
  highlights: string[];
  orderCode: string;
  subtitle: string;
  description: string;
  superSets: SuperSetPair[];
  standaloneExercises: RoutineStandaloneBlock[];
  metcon?: MetconConfig;
  cardio?: CardioConfig;
  rulesNotes: string[];
}

export const STANDARD_PROGRAM_TEMPLATES: ProgramFormatTemplate[] = [
  // =========================================================================
  // 1. FORZA (STRENGTH)
  // =========================================================================
  {
    id: 'starting_strength_3x5',
    name: 'Starting Strength (3×5 Lineare)',
    authorOrOrigin: 'Mark Rippetoe',
    category: 'forza',
    badge: '3×5 Forza Pura',
    level: 'Principiante / Intermedio',
    summary: 'Il format più famoso al mondo per costruire forza di base con progressione lineare su 3 alzate.',
    highlights: ['Squat 3×5 pesante', 'Panca o Military 3×5', 'Stacco 1-3×5', 'Recuperi completi 180s'],
    orderCode: '3×5 + RDL',
    subtitle: 'Progressione Lineare Fondamentale',
    description: 'Programma classico Mark Rippetoe: 3 serie da 5 ripetizioni sui multiarticolari principali con incremento costante ad ogni seduta chiusa.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'ss_squat',
        variantId: 'back_squat',
        label: 'Back squat',
        targetSets: 3,
        targetReps: '5',
        targetRepsNum: 5,
        restBetweenSetsSec: 180,
        category: 'fondamentale',
        notes: 'Aumenta +2,5 kg ogni volta che chiudi 3×5 puliti.'
      },
      {
        id: 'ss_bench',
        variantId: 'panca_piana',
        label: 'Panca piana bilanciere',
        targetSets: 3,
        targetReps: '5',
        targetRepsNum: 5,
        restBetweenSetsSec: 180,
        category: 'fondamentale',
        notes: 'Alterna con Military Press nelle sedute successive.'
      },
      {
        id: 'ss_deadlift',
        variantId: 'stacco_rumeno_bilanciere',
        label: 'Stacco da terra rumeno (RDL bilanciere)',
        targetSets: 3,
        targetReps: '5',
        targetRepsNum: 5,
        restBetweenSetsSec: 180,
        category: 'fondamentale',
        notes: 'Massima tensione su catena posteriore e presa.'
      }
    ],
    rulesNotes: [
      'Recupera 3 minuti completi tra le serie pesanti.',
      'Aggiungi 2,5 kg nella seduta successiva al completamento di tutte le serie.'
    ]
  },
  {
    id: 'stronglifts_5x5',
    name: 'StrongLifts 5×5',
    authorOrOrigin: 'Reg Park / Mehdi',
    category: 'forza',
    badge: '5×5 Classico',
    level: 'Tutti i livelli',
    summary: '5 serie da 5 ripetizioni su 3 grandi movimenti multiarticolari per forza e massa densa.',
    highlights: ['5×5 Back Squat', '5×5 Panca Piana', '5×5 Rematore Bilanciere/T-bar'],
    orderCode: '5×5 Forza',
    subtitle: 'Forza e Volume Multiarticolare',
    description: 'Format storico 5×5 su spinta, gambe e tirata orizzontale con progressione progressiva di carico.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'sl_squat',
        variantId: 'back_squat',
        label: 'Back squat',
        targetSets: 5,
        targetReps: '5',
        targetRepsNum: 5,
        restBetweenSetsSec: 180,
        category: 'fondamentale'
      },
      {
        id: 'sl_bench',
        variantId: 'panca_piana',
        label: 'Panca piana bilanciere',
        targetSets: 5,
        targetReps: '5',
        targetRepsNum: 5,
        restBetweenSetsSec: 150,
        category: 'fondamentale'
      },
      {
        id: 'sl_row',
        variantId: 'rematore_panca_tbar',
        label: 'Rematore (petto poggiato o T-bar)',
        targetSets: 5,
        targetReps: '5',
        targetRepsNum: 5,
        restBetweenSetsSec: 120,
        category: 'fondamentale'
      }
    ],
    rulesNotes: [
      'Esegui tutte e 5 le serie con lo stesso carico allenante.',
      'Se chiudi 5×5 completo, aumenta di +2,5 kg al prossimo allenamento.'
    ]
  },
  {
    id: 'wendler_531_bbb',
    name: 'Wendler 5/3/1 + Boring But Big',
    authorOrOrigin: 'Jim Wendler',
    category: 'forza',
    badge: '5/3/1 + 5×10',
    level: 'Intermedio / Avanzato',
    summary: 'Alzata principale pesante a bassa ripetizione + blocco ipertrofia 5×10 + trazioni e core.',
    highlights: ['Alzata principale 3×5/3/1', 'Supplemental Volume 5×10', 'Assistenza dorso e core'],
    orderCode: '5/3/1 + BBB',
    subtitle: 'Forza Massimale & Ipertrofia Strutturale',
    description: 'Metodo Jim Wendler: focus sul record sull\'ultima serie pesante, seguito da alto volume controllato e trazioni.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'w_main',
        variantId: 'military_press',
        label: 'Military press',
        targetSets: 3,
        targetReps: '5 / 3 / 1+',
        targetRepsNum: 5,
        restBetweenSetsSec: 180,
        category: 'fondamentale',
        notes: 'Ultima serie AMRAP tecnico (lascia 1 rep di margine).'
      },
      {
        id: 'w_bbb',
        variantId: 'panca_manubri',
        label: 'Panca piana con manubri',
        targetSets: 5,
        targetReps: '10',
        targetRepsNum: 10,
        restBetweenSetsSec: 90,
        category: 'metabolico',
        notes: 'Carico moderato (~50-60% 1RM), esecuzione esplosiva.'
      },
      {
        id: 'w_pull',
        variantId: 'trazioni_sbarra',
        label: 'Trazioni alla sbarra',
        targetSets: 4,
        targetReps: '8-10',
        targetRepsNum: 8,
        restBetweenSetsSec: 90,
        category: 'fondamentale'
      },
      {
        id: 'w_core',
        variantId: 'knee_raise_sbarra',
        label: 'Knee raise alla sbarra',
        targetSets: 4,
        targetReps: '12-15',
        targetRepsNum: 12,
        restBetweenSetsSec: 60,
        category: 'core'
      }
    ],
    rulesNotes: [
      'Progressione ciclica lenta ma costante sui carichi base.',
      'Mantieni le serie 5×10 con tecnica impeccabile e pause di 60-90s.'
    ]
  },
  {
    id: 'powerbuilding_heavy',
    name: 'Powerbuilding Forza & Massa',
    authorOrOrigin: 'Forza + Accessori Ipertrofia',
    category: 'forza',
    badge: '4×4 + Super Serie',
    level: 'Intermedio',
    summary: 'Combina fondamentali pesanti da 4 ripetizioni con super serie di ipertrofia per massima densità.',
    highlights: ['Fondamentali 4×4 pesanti', 'Super Serie Spinta/Tirata', 'Ottimo transfert estetico'],
    orderCode: 'Heavy + SS',
    subtitle: 'Forza Neurale + Tensione Meccanica',
    description: 'Apertura con stacco e panca pesanti, seguita da una super serie densa di schiena e braccia.',
    superSets: [
      {
        id: 'pb_ss1',
        code: 'A',
        title: 'Rematore + Dip alle Panche',
        targetRounds: 4,
        restBetweenRoundsSec: 90,
        primary: {
          variantId: 'rematore_panca_tbar',
          label: 'Rematore (petto poggiato o T-bar)',
          targetSets: 4,
          targetReps: '8',
          targetRepsNum: 8,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'dip_panche',
          label: 'Dip tra panche (o push-up stretti)',
          targetSets: 4,
          targetReps: '12',
          targetRepsNum: 12,
          type: 'braccia'
        }
      }
    ],
    standaloneExercises: [
      {
        id: 'pb_squat',
        variantId: 'back_squat',
        label: 'Back squat',
        targetSets: 4,
        targetReps: '4',
        targetRepsNum: 4,
        restBetweenSetsSec: 180,
        category: 'fondamentale'
      },
      {
        id: 'pb_bench',
        variantId: 'panca_piana',
        label: 'Panca piana bilanciere',
        targetSets: 4,
        targetReps: '4',
        targetRepsNum: 4,
        restBetweenSetsSec: 150,
        category: 'fondamentale'
      }
    ],
    rulesNotes: ['Chiudi prima le alzate pesanti da 4 rip, poi macina volume nella super serie.']
  },

  // =========================================================================
  // 2. IPERTROFIA (HYPERTROPHY)
  // =========================================================================
  {
    id: 'ppl_push',
    name: 'Push / Pull / Legs — Giorno PUSH',
    authorOrOrigin: 'PPL Standard Ipertrofia',
    category: 'ipertrofia',
    badge: 'PPL Spinta',
    level: 'Intermedio',
    summary: 'Seduta classica dedicata a Petto, Spalle e Tricipiti in range ipertrofico 6-15 ripetizioni.',
    highlights: ['Panca bilanciere + Manubri inclinata', 'Spalle anteriori e laterali', 'Pump tricipiti'],
    orderCode: 'PUSH (Petto/Spalle/Tric)',
    subtitle: 'Ipertrofia Spinta Completa',
    description: 'Split Push/Pull/Legs giorno Spinta: lavoro meccanico pesante seguito da isolamento ad alto volume.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'push_1',
        variantId: 'panca_piana',
        label: 'Panca piana bilanciere',
        targetSets: 4,
        targetReps: '6-8',
        targetRepsNum: 8,
        restBetweenSetsSec: 120,
        category: 'fondamentale'
      },
      {
        id: 'push_2',
        variantId: 'shoulder_press_manubri',
        label: 'Shoulder press seduto con manubri',
        targetSets: 3,
        targetReps: '8-10',
        targetRepsNum: 10,
        restBetweenSetsSec: 90,
        category: 'metabolico'
      },
      {
        id: 'push_3',
        variantId: 'panca_manubri',
        label: 'Panca piana con manubri',
        targetSets: 3,
        targetReps: '10-12',
        targetRepsNum: 10,
        restBetweenSetsSec: 90,
        category: 'metabolico'
      },
      {
        id: 'push_4',
        variantId: 'alzate_laterali',
        label: 'Alzate laterali con manubri',
        targetSets: 4,
        targetReps: '12-15',
        targetRepsNum: 12,
        restBetweenSetsSec: 60,
        category: 'braccia'
      },
      {
        id: 'push_5',
        variantId: 'french_press_manubrio',
        label: 'French press con manubrio',
        targetSets: 3,
        targetReps: '10-12',
        targetRepsNum: 12,
        restBetweenSetsSec: 60,
        category: 'braccia'
      }
    ],
    rulesNotes: ['Eccentrica controllata (2-3s) su tutte le alzate di ipertrofia.']
  },
  {
    id: 'ppl_pull',
    name: 'Push / Pull / Legs — Giorno PULL',
    authorOrOrigin: 'PPL Standard Ipertrofia',
    category: 'ipertrofia',
    badge: 'PPL Tirata',
    level: 'Intermedio',
    summary: 'Dorso in ampiezza e spessore, catena posteriore e bicipiti con doppio stimolo.',
    highlights: ['Trazioni + Rematore', 'Pulley seduto & Seal Row', 'Curl bilanciere & Martello'],
    orderCode: 'PULL (Dorso/Bicipiti)',
    subtitle: 'Ipertrofia Tirata & Schiena a V',
    description: 'Split Push/Pull/Legs giorno Tirata: stimolo verticale e orizzontale completo più lavoro brachiale.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'pull_1',
        variantId: 'trazioni_sbarra',
        label: 'Trazioni alla sbarra',
        targetSets: 4,
        targetReps: '6-10',
        targetRepsNum: 8,
        restBetweenSetsSec: 120,
        category: 'fondamentale'
      },
      {
        id: 'pull_2',
        variantId: 'rematore_panca_tbar',
        label: 'Rematore (petto poggiato o T-bar)',
        targetSets: 4,
        targetReps: '8-10',
        targetRepsNum: 8,
        restBetweenSetsSec: 90,
        category: 'fondamentale'
      },
      {
        id: 'pull_3',
        variantId: 'pulley_seduto',
        label: 'Pulley seduto al cavo',
        targetSets: 3,
        targetReps: '10-12',
        targetRepsNum: 12,
        restBetweenSetsSec: 75,
        category: 'metabolico'
      },
      {
        id: 'pull_4',
        variantId: 'curl_bilanciere',
        label: 'Curl bilanciere',
        targetSets: 3,
        targetReps: '8-10',
        targetRepsNum: 10,
        restBetweenSetsSec: 60,
        category: 'braccia'
      },
      {
        id: 'pull_5',
        variantId: 'curl_martello',
        label: 'Curl a martello con manubri',
        targetSets: 3,
        targetReps: '12',
        targetRepsNum: 12,
        restBetweenSetsSec: 60,
        category: 'braccia'
      }
    ],
    rulesNotes: ['Tira sempre adducendo prima le scapole e abbassando le spalle.']
  },
  {
    id: 'ppl_legs',
    name: 'Push / Pull / Legs — Giorno LEGS',
    authorOrOrigin: 'PPL Standard Ipertrofia',
    category: 'ipertrofia',
    badge: 'PPL Gambe',
    level: 'Intermedio',
    summary: 'Sviluppo equilibrato di quadricipiti, femorali, glutei e polpacci senza sovraccarico lombare.',
    highlights: ['Back Squat + RDL manubri', 'Leg Extension + Leg Curl', 'Affondi + Polpacci'],
    orderCode: 'LEGS (Quad/Fem/Glutei)',
    subtitle: 'Ipertrofia Completa Arti Inferiori',
    description: 'Split Push/Pull/Legs giorno Gambe: fondamentale + catena posteriore + isolamento quadricipiti/femorali.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'legs_1',
        variantId: 'back_squat',
        label: 'Back squat',
        targetSets: 4,
        targetReps: '6-8',
        targetRepsNum: 8,
        restBetweenSetsSec: 150,
        category: 'fondamentale'
      },
      {
        id: 'legs_2',
        variantId: 'stacco_rumeno_manubri',
        label: 'Stacco rumeno con 2 manubri',
        targetSets: 3,
        targetReps: '10-12',
        targetRepsNum: 10,
        restBetweenSetsSec: 90,
        category: 'metabolico'
      },
      {
        id: 'legs_3',
        variantId: 'leg_extension',
        label: 'Leg extension (macchina)',
        targetSets: 3,
        targetReps: '12-15',
        targetRepsNum: 12,
        restBetweenSetsSec: 60,
        category: 'accessorio'
      },
      {
        id: 'legs_4',
        variantId: 'leg_curl',
        label: 'Leg curl seduto o sdraiato',
        targetSets: 3,
        targetReps: '12-15',
        targetRepsNum: 12,
        restBetweenSetsSec: 60,
        category: 'accessorio'
      },
      {
        id: 'legs_5',
        variantId: 'calf_raise_manubri',
        label: 'Calf raise con manubri',
        targetSets: 4,
        targetReps: '15',
        targetRepsNum: 15,
        restBetweenSetsSec: 45,
        category: 'accessorio'
      }
    ],
    rulesNotes: ['Mantieni 1-2s di picco contrazione su Leg Extension e Leg Curl.']
  },
  {
    id: 'upper_lower_phul',
    name: 'Upper Body Split (PHUL)',
    authorOrOrigin: 'Brandon Campbell PHUL',
    category: 'ipertrofia',
    badge: 'Upper / Lower',
    level: 'Intermedio',
    summary: 'Split classico a 4 giorni Upper/Lower con equilibrio perfetto tra spinta e tirata agonista/antagonista.',
    highlights: ['Panca + Rematore', 'Inclinata + Lat Machine', 'Spalle + Braccia'],
    orderCode: 'Upper PHUL',
    subtitle: 'Power Hypertrophy Upper Lower',
    description: 'Format PHUL parte superiore: inizia con carichi allenanti da 5-8 reps poi passa a volume ipertrofico 10-12.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'phul_1',
        variantId: 'panca_piana',
        label: 'Panca piana bilanciere',
        targetSets: 4,
        targetReps: '5-6',
        targetRepsNum: 6,
        restBetweenSetsSec: 150,
        category: 'fondamentale'
      },
      {
        id: 'phul_2',
        variantId: 'rematore_panca_tbar',
        label: 'Rematore (petto poggiato o T-bar)',
        targetSets: 4,
        targetReps: '6-8',
        targetRepsNum: 8,
        restBetweenSetsSec: 120,
        category: 'fondamentale'
      },
      {
        id: 'phul_3',
        variantId: 'panca_inclinata',
        label: 'Panca inclinata 30° con bilanciere',
        targetSets: 3,
        targetReps: '8-10',
        targetRepsNum: 10,
        restBetweenSetsSec: 90,
        category: 'metabolico'
      },
      {
        id: 'phul_4',
        variantId: 'lat_machine',
        label: 'Lat machine avanti',
        targetSets: 3,
        targetReps: '10-12',
        targetRepsNum: 10,
        restBetweenSetsSec: 90,
        category: 'metabolico'
      },
      {
        id: 'phul_5',
        variantId: 'alzate_laterali',
        label: 'Alzate laterali con manubri',
        targetSets: 3,
        targetReps: '12-15',
        targetRepsNum: 12,
        restBetweenSetsSec: 60,
        category: 'braccia'
      }
    ],
    rulesNotes: ['Alterna un giorno Upper Forza con un giorno Upper Ipertrofia.']
  },
  {
    id: 'gvt_10x10',
    name: 'German Volume Training (GVT 10×10)',
    authorOrOrigin: 'Charles Poliquin / Rolf Feser',
    category: 'ipertrofia',
    badge: '10×10 Shock',
    level: 'Avanzato',
    summary: 'Il leggendario protocollo tedesco da 10 serie da 10 ripetizioni in super serie antagoniste.',
    highlights: ['10×10 Super Serie Antagonista', '60% 1RM • Tempo 4-0-2-0', 'Recuperi fissi 90s'],
    orderCode: 'GVT 10×10',
    subtitle: 'Alto Volume Metabolico Estremo',
    description: '10 giri di Squat/Femorali oppure Petto/Dorso al ~60% del massimale con recuperi rigorosi di 90 secondi.',
    superSets: [
      {
        id: 'gvt_ss1',
        code: 'A',
        title: 'Panca Manubri + Rematore Seal (10×10)',
        targetRounds: 10,
        restBetweenRoundsSec: 90,
        primary: {
          variantId: 'panca_manubri',
          label: 'Panca piana con manubri',
          targetSets: 10,
          targetReps: '10',
          targetRepsNum: 10,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'seal_row_manubri',
          label: 'Seal row con manubri su panca',
          targetSets: 10,
          targetReps: '10',
          targetRepsNum: 10,
          type: 'metabolico'
        }
      },
      {
        id: 'gvt_ss2',
        code: 'B',
        title: 'Alzate Laterali + Curl Martello (3×12)',
        targetRounds: 3,
        restBetweenRoundsSec: 60,
        primary: {
          variantId: 'alzate_laterali',
          label: 'Alzate laterali con manubri',
          targetSets: 3,
          targetReps: '12',
          targetRepsNum: 12,
          type: 'braccia'
        },
        secondary: {
          variantId: 'curl_martello',
          label: 'Curl a martello con manubri',
          targetSets: 3,
          targetReps: '12',
          targetRepsNum: 12,
          type: 'braccia'
        }
      }
    ],
    standaloneExercises: [],
    rulesNotes: [
      'Usa circa il 60% del tuo 1RM nella coppia A (10×10): i primi 4 giri sembrano facili, dal 6° in poi esplode il pump.',
      'Quando chiudi tutte e 10 le serie da 10 rip aumenta il carico del 4-5%.'
    ]
  },
  {
    id: 'superset_hybrid_4x5',
    name: 'Super Serie 4×5 + Metabolico',
    authorOrOrigin: 'Format Ibrido Full Body',
    category: 'ipertrofia',
    badge: '4×5 + 10-12',
    level: 'Tutti i livelli',
    summary: 'Accoppia 1° esercizio fondamentale pesante (4×5) subito seguito da 2° esercizio metabolico (10-12).',
    highlights: ['3 Coppie Full Body', 'Fondamentali forza + Metabolici', 'Alta densità in 50\''],
    orderCode: 'A - B - C SS',
    subtitle: 'Forza + Ipertrofia ad Alta Densità',
    description: 'Schema Full Body basato su 3 Super Serie complementari più finisher metabolico opzionale.',
    superSets: [
      {
        id: 'hyb_a',
        code: 'A',
        title: 'Squat + Push Press',
        targetRounds: 4,
        restBetweenRoundsSec: 105,
        primary: {
          variantId: 'back_squat',
          label: 'Back squat',
          targetSets: 4,
          targetReps: '5',
          targetRepsNum: 5,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'push_press_manubri',
          label: 'Push press con manubri',
          targetSets: 4,
          targetReps: '10',
          targetRepsNum: 10,
          type: 'metabolico'
        }
      },
      {
        id: 'hyb_b',
        code: 'B',
        title: 'Panca Piana + Stacco Manubri',
        targetRounds: 4,
        restBetweenRoundsSec: 105,
        primary: {
          variantId: 'panca_piana',
          label: 'Panca piana bilanciere',
          targetSets: 4,
          targetReps: '5',
          targetRepsNum: 5,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'stacco_manubri',
          label: 'Stacco con manubri',
          targetSets: 4,
          targetReps: '10',
          targetRepsNum: 10,
          type: 'metabolico'
        }
      },
      {
        id: 'hyb_c',
        code: 'C',
        title: 'Trazioni + Goblet Squat',
        targetRounds: 4,
        restBetweenRoundsSec: 90,
        primary: {
          variantId: 'trazioni_sbarra',
          label: 'Trazioni alla sbarra',
          targetSets: 4,
          targetReps: '5',
          targetRepsNum: 5,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'goblet_squat_pausa',
          label: 'Goblet squat con pausa',
          targetSets: 4,
          targetReps: '10',
          targetRepsNum: 10,
          type: 'metabolico'
        }
      }
    ],
    standaloneExercises: [],
    rulesNotes: ['Passa subito dal 1° al 2° esercizio, poi recupera 90-105 secondi prima del giro seguente.']
  },

  // =========================================================================
  // 3. CONDITIONING / CROSSFIT / NAVY SEAL
  // =========================================================================
  {
    id: 'cf_strength_metcon',
    name: 'CrossFit: Forza + Metcon WOD',
    authorOrOrigin: 'CrossFit GPP Standard',
    category: 'conditioning',
    badge: 'WOD Classico',
    level: 'Intermedio',
    summary: 'Struttura classica CrossFit: 1 blocco forza olimpica/base + Metcon ad alta intensità da 12 minuti.',
    highlights: ['Front Squat 5×3', 'Power Clean 4×5', 'AMRAP 12\' Funzionale'],
    orderCode: 'Forza + AMRAP 12\'',
    subtitle: 'Forza Esplosiva & Motore Metabolico',
    description: 'Prima costruisci forza e tecnica sul bilanciere a riposo completo, poi chiudi con un AMRAP 12 minuti.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'cf_squat',
        variantId: 'front_squat',
        label: 'Front squat',
        targetSets: 5,
        targetReps: '3',
        targetRepsNum: 3,
        restBetweenSetsSec: 120,
        category: 'fondamentale'
      },
      {
        id: 'cf_clean',
        variantId: 'power_clean_bilanciere',
        label: 'Power clean con bilanciere',
        targetSets: 4,
        targetReps: '5',
        targetRepsNum: 5,
        restBetweenSetsSec: 90,
        category: 'funzionale'
      }
    ],
    metcon: {
      id: 'metcon_cf_std',
      title: "AMRAP 12' Conditioning",
      type: 'amrap',
      durationSec: 720,
      timeCapSec: 720,
      movements: [
        { name: 'Vogatore Concept2 (RowErg)', repsOrDist: '15 calorie', caloriesKcal: 15 },
        { name: 'Thruster con 2 manubri', repsOrDist: '12 rip (16 kg)', repsNum: 12, weightKg: 16 },
        { name: 'Box jump (Salto su box 60/50cm)', repsOrDist: '12 salti', repsNum: 12 },
        { name: 'Burpees over the bar / manubrio', repsOrDist: '10 ripetizioni', repsNum: 10 }
      ],
      instructions: 'Esegui il massimo numero di giri in 12 minuti con ritmo costante e transizioni rapide.'
    },
    rulesNotes: ['Completa Front Squat e Power Clean con tecnica pulita prima di avviare il timer del WOD.']
  },
  {
    id: 'navy_seal_tactical',
    name: 'Navy SEAL Tactical & Conditioning',
    authorOrOrigin: 'Naval Special Warfare Prep',
    category: 'conditioning',
    badge: 'Navy SEAL Format',
    level: 'Avanzato / Tattico',
    summary: 'Preparazione stile BUD/S: forza relativa (trazioni zavorrate + piegamenti + farmer carry) + WOD Navy SEAL.',
    highlights: ['Trazioni & Push-up', 'Farmer Walk pesante', 'Hero WOD Michael / Grinder incluso'],
    orderCode: 'SEAL Forza + WOD',
    subtitle: 'Resistenza Militare, Presa e Calisthenics',
    description: 'Scheda ispirata alla preparazione fisica Navy SEAL: calisthenics zavorrato, carry tattico e circuito eroico finale.',
    superSets: [
      {
        id: 'seal_ss1',
        code: 'A',
        title: 'Trazioni Zavorrate + Push-up Rialzati',
        targetRounds: 4,
        restBetweenRoundsSec: 90,
        primary: {
          variantId: 'trazioni_sbarra',
          label: 'Trazioni alla sbarra',
          targetSets: 4,
          targetReps: '6-8',
          targetRepsNum: 6,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'push_up_piedi_rialzati',
          label: 'Push-up con piedi rialzati',
          targetSets: 4,
          targetReps: '15-20',
          targetRepsNum: 15,
          type: 'metabolico'
        }
      },
      {
        id: 'seal_ss2',
        code: 'B',
        title: 'Goblet Squat + Farmer Walk',
        targetRounds: 3,
        restBetweenRoundsSec: 90,
        primary: {
          variantId: 'goblet_squat_pausa',
          label: 'Goblet squat con pausa',
          targetSets: 3,
          targetReps: '12',
          targetRepsNum: 12,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'farmer_walk',
          label: 'Farmer walk (manubri o kettlebell)',
          targetSets: 3,
          targetReps: '40 metri',
          targetRepsNum: 40,
          type: 'metabolico'
        }
      }
    ],
    standaloneExercises: [],
    metcon: toNavySealMetconConfig(NAVY_SEAL_WORKOUTS.find(w => w.id === 'seal_buds_grinder') || NAVY_SEAL_WORKOUTS[NAVY_SEAL_WORKOUTS.length - 1]), // BUD/S The Grinder
    cardio: {
      title: 'Defaticamento Vogatore Z2',
      equipment: 'vogatore',
      durationMin: 10,
      caloriesKcal: 110,
      description: '10 minuti a passo facile Z1-Z2 per smaltire lattato e normalizzare la FC.'
    },
    rulesNotes: ['Puoi sostituire il circuito finale con Murph, JT, Danny o qualsiasi WOD Navy SEAL dal menu Metcon.']
  },
  {
    id: 'engine_builder_emom',
    name: 'Engine Builder EMOM & Core',
    authorOrOrigin: 'Aerobic Power Conditioning',
    category: 'conditioning',
    badge: 'EMOM + Core',
    level: 'Tutti i livelli',
    summary: 'Costruisci capacità aerobica e resistenza al lattato con EMOM 16\' multi-stazione e core.',
    highlights: ['EMOM 16\' (4 Stazioni)', 'Air Bike + KB + Wall Ball', 'Core Anti-Rotazione'],
    orderCode: 'EMOM 16\' + Cardio',
    subtitle: 'Motore Aerobico & Soglia Anaerobica',
    description: 'Sessione conditioning ad alto rendimento: lavoro su tutte le 5 zone cardiache + rifinitura cardio.',
    superSets: [
      {
        id: 'eng_core',
        code: 'A',
        title: 'Pallof Press + Plank Isometrico',
        targetRounds: 3,
        restBetweenRoundsSec: 60,
        primary: {
          variantId: 'pallof_press',
          label: 'Pallof press ai cavi / elastico',
          targetSets: 3,
          targetReps: '12 per lato',
          targetRepsNum: 12,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'plank_isometrico',
          label: 'Plank (a terra o zavorrato)',
          targetSets: 3,
          targetReps: '45 secondi',
          targetRepsNum: 45,
          type: 'metabolico'
        }
      }
    ],
    standaloneExercises: [],
    metcon: {
      id: 'metcon_eng_emom',
      title: "EMOM 16' (4 Stazioni)",
      type: 'emom',
      durationSec: 960,
      targetRounds: 4,
      timeCapSec: 960,
      movements: [
        { name: 'Air bike (Echo / Assault Bike)', repsOrDist: '14 calorie', caloriesKcal: 14 },
        { name: 'Kettlebell swing (Russian / American)', repsOrDist: '18 rip (20 kg)', repsNum: 18, weightKg: 20 },
        { name: 'Wall ball shot (Palla medica 9/6kg)', repsOrDist: '15 ripetizioni', repsNum: 15, weightKg: 9 },
        { name: 'Burpees over the bar / manubrio', repsOrDist: '10 ripetizioni', repsNum: 10 }
      ],
      instructions: 'Minuto 1 Air Bike, Minuto 2 KB Swing, Minuto 3 Wall Ball, Minuto 4 Burpees. Ripeti per 4 giri (16 minuti).'
    },
    cardio: {
      title: 'Vogatore Fondo Z2',
      equipment: 'vogatore',
      durationMin: 15,
      distanceMeters: 3000,
      description: '15 minuti continui a FC controllata (Zona 2).'
    },
    rulesNotes: ['Completa il lavoro di ogni stazione entro 40 secondi per tenerti 20s di transizione.']
  },

  // =========================================================================
  // 4. CORPO LIBERO / CALISTHENICS
  // =========================================================================
  {
    id: 'calisthenics_forza_base',
    name: 'Calisthenics Forza & Volume',
    authorOrOrigin: 'Street Workout & Calisthenics',
    category: 'corpo_libero',
    badge: 'Corpo libero',
    level: 'Tutti i livelli',
    summary: 'Progressione pura su trazioni, piegamenti, dip e addome alla sbarra con possibilità di zavorra.',
    highlights: ['Trazioni alla sbarra 4×6-8', 'Dip & Push-up rialzati', 'Core alla sbarra & Plank'],
    orderCode: 'Calisthenics A',
    subtitle: 'Forza Relativa Upper & Core',
    description: 'Scheda completa a corpo libero centrata sui movimenti fondamentali di tirata, spinta e core. Supporta serie libere o zavorrate.',
    superSets: [],
    standaloneExercises: [
      {
        id: 'cal_pull',
        variantId: 'trazioni_sbarra',
        label: 'Trazioni alla sbarra',
        targetSets: 4,
        targetReps: '6-8',
        targetRepsNum: 8,
        restBetweenSetsSec: 120,
        category: 'fondamentale'
      },
      {
        id: 'cal_push',
        variantId: 'push_up_piedi_rialzati',
        label: 'Push-up con piedi rialzati',
        targetSets: 4,
        targetReps: '12-15',
        targetRepsNum: 12,
        restBetweenSetsSec: 90,
        category: 'metabolico'
      },
      {
        id: 'cal_row',
        variantId: 'australian_row',
        label: 'Australian row alla sbarra bassa',
        targetSets: 3,
        targetReps: '10-12',
        targetRepsNum: 12,
        restBetweenSetsSec: 75,
        category: 'metabolico'
      },
      {
        id: 'cal_dip',
        variantId: 'dip_panche',
        label: 'Dip tra panche (o parallele)',
        targetSets: 3,
        targetReps: '12-15',
        targetRepsNum: 12,
        restBetweenSetsSec: 75,
        category: 'braccia'
      },
      {
        id: 'cal_core',
        variantId: 'knee_raise_sbarra',
        label: 'Knee raise alla sbarra',
        targetSets: 3,
        targetReps: '12-15',
        targetRepsNum: 15,
        restBetweenSetsSec: 60,
        category: 'core'
      }
    ],
    rulesNotes: [
      'Controlla sempre la discesa (2-3s) prima di aggiungere eventuale zavorra.',
      'I carichi stimati considerano automaticamente peso corporeo e statura.'
    ]
  },
  {
    id: 'corpo_libero_zero_attrezzi',
    name: 'Corpo Libero Total Body (Zero Pesi)',
    authorOrOrigin: 'Workout Ovunque · Parco / Casa',
    category: 'corpo_libero',
    badge: 'Zero Attrezzi',
    level: 'Tutti i livelli',
    summary: 'Allenamento completo gambe, spinta e core eseguibile ovunque con WOD calistenico finale.',
    highlights: ['Air Squat fermo + Push-up', 'Plank + V-up core', 'Circuito AMRAP Corpo Libero'],
    orderCode: 'Total BW + WOD',
    subtitle: 'Resistenza Muscolare & Motore Metabolico',
    description: 'Programma full-body a corpo libero puro senza pesi esterni, abbinato a un circuito finale ad alta densità.',
    superSets: [
      {
        id: 'bw_ss1',
        code: 'A',
        title: 'Air Squat con fermo + Push-up rialzati',
        targetRounds: 4,
        restBetweenRoundsSec: 75,
        primary: {
          variantId: 'air_squat_fermo',
          label: 'Air squat con fermo in buca di 3-5"',
          targetSets: 4,
          targetReps: '15',
          targetRepsNum: 15,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'push_up_piedi_rialzati',
          label: 'Push-up con piedi rialzati',
          targetSets: 4,
          targetReps: '12-15',
          targetRepsNum: 12,
          type: 'metabolico'
        }
      },
      {
        id: 'bw_ss2',
        code: 'B',
        title: 'V-up + Plank Isometrico',
        targetRounds: 3,
        restBetweenRoundsSec: 60,
        primary: {
          variantId: 'v_up',
          label: 'V-up a terra',
          targetSets: 3,
          targetReps: '12',
          targetRepsNum: 12,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'plank_isometrico',
          label: 'Plank (a terra o zavorrato)',
          targetSets: 3,
          targetReps: '45 secondi',
          targetRepsNum: 45,
          type: 'metabolico'
        }
      }
    ],
    standaloneExercises: [],
    metcon: {
      id: 'metcon_bw_total',
      title: "AMRAP 10' Corpo Libero",
      type: 'amrap',
      durationSec: 600,
      timeCapSec: 600,
      movements: [
        { name: 'Hand release push-up', repsOrDist: '10 ripetizioni', repsNum: 10 },
        { name: 'Air Squat veloci', repsOrDist: '15 ripetizioni', repsNum: 15 },
        { name: 'Burpees a terra', repsOrDist: '8 ripetizioni', repsNum: 8 }
      ],
      instructions: 'Mantieni ritmo fluido e continuo per 10 minuti senza pause lunghe.'
    },
    rulesNotes: ['Eseguibile al 100% senza macchinari né manubri: ideale in viaggio o all\'aperto.']
  }
];

export const DAY_OPTIONS: { key: WorkoutRoutine['dayKey']; label: string }[] = [
  { key: 'lun', label: 'Lunedì' },
  { key: 'mar', label: 'Martedì' },
  { key: 'mer', label: 'Mercoledì' },
  { key: 'gio', label: 'Giovedì' },
  { key: 'ven', label: 'Venerdì' },
  { key: 'sab', label: 'Sabato' },
  { key: 'dom', label: 'Domenica' }
];

export function instantiateProgramTemplate(
  template: ProgramFormatTemplate,
  dayKey: WorkoutRoutine['dayKey'] = 'lun',
  customTitle?: string
): WorkoutRoutine {
  const dayObj = DAY_OPTIONS.find(d => d.key === dayKey) || DAY_OPTIONS[0];
  const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  return {
    id: `routine_custom_${uid}`,
    title: customTitle?.trim() || template.name,
    dayLabel: dayObj.label,
    dayKey: dayObj.key,
    orderCode: template.orderCode,
    subtitle: template.subtitle,
    description: template.description,
    isRestDay: false,
    superSets: template.superSets.map((p, idx) => ({
      ...p,
      id: `pair_${uid}_${idx}`,
      primary: { ...p.primary },
      secondary: { ...p.secondary }
    })),
    standaloneExercises: template.standaloneExercises.map((ex, idx) => ({
      ...ex,
      id: `standalone_${uid}_${idx}`
    })),
    metcon: template.metcon
      ? {
          ...template.metcon,
          id: `metcon_${uid}`,
          movements: template.metcon.movements.map(m => ({ ...m }))
        }
      : undefined,
    cardio: template.cardio ? { ...template.cardio } : undefined,
    rulesNotes: [...template.rulesNotes]
  };
}

export function createBlankRoutine(
  title: string,
  dayKey: WorkoutRoutine['dayKey'] = 'lun',
  mode: 'standalone' | 'superset' | 'metcon_only' = 'standalone'
): WorkoutRoutine {
  const dayObj = DAY_OPTIONS.find(d => d.key === dayKey) || DAY_OPTIONS[0];
  const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  return {
    id: `routine_blank_${uid}`,
    title: title.trim() || 'Nuova Scheda Personalizzata',
    dayLabel: dayObj.label,
    dayKey: dayObj.key,
    orderCode:
      mode === 'superset'
        ? 'Super Serie'
        : mode === 'metcon_only'
        ? 'Metcon / Conditioning'
        : 'Serie Classiche',
    subtitle: 'Struttura creata su misura',
    description: 'Scheda personalizzata: modifica esercizi, serie, ripetizioni, recuperi, circuito Metcon e cardio.',
    isRestDay: false,
    superSets:
      mode === 'superset'
        ? [
            {
              id: `pair_${uid}_0`,
              code: 'A',
              title: 'Back squat + Push press con manubri',
              targetRounds: 4,
              restBetweenRoundsSec: 90,
              primary: {
                variantId: 'back_squat',
                label: 'Back squat',
                targetSets: 4,
                targetReps: '5',
                targetRepsNum: 5,
                type: 'fondamentale'
              },
              secondary: {
                variantId: 'push_press_manubri',
                label: 'Push press con manubri',
                targetSets: 4,
                targetReps: '10',
                targetRepsNum: 10,
                type: 'metabolico'
              }
            }
          ]
        : [],
    standaloneExercises:
      mode === 'standalone'
        ? [
            {
              id: `standalone_${uid}_0`,
              variantId: 'back_squat',
              label: 'Back squat',
              targetSets: 4,
              targetReps: '6-8',
              targetRepsNum: 8,
              restBetweenSetsSec: 120,
              category: 'fondamentale'
            }
          ]
        : [],
    metcon:
      mode === 'metcon_only'
        ? {
            id: `metcon_${uid}`,
            title: "AMRAP 12' Personalizzato",
            type: 'amrap',
            durationSec: 720,
            timeCapSec: 720,
            movements: [
              { name: 'Vogatore Concept2 (RowErg)', repsOrDist: '15 calorie', caloriesKcal: 15 },
              { name: 'Kettlebell swing (Russian / American)', repsOrDist: '15 rip', repsNum: 15, weightKg: 20 },
              { name: 'Push-up (piegamenti a terra)', repsOrDist: '12 rip', repsNum: 12 }
            ],
            instructions: 'Circuiti ad alta intensità personalizzabile.'
          }
        : undefined,
    rulesNotes: ['Personalizza ogni blocco, serie e recupero secondo il tuo obiettivo.']
  };
}

import {
  ProgressionApproachId,
  ProgressionDayPrescription,
  ProgressionLiftGoal,
  ProgressionProgramDefinition,
  ProgressionSetPrescription,
  ProgressionWeekPrescription,
  SetEntry,
  TidowWeeklyDistribution
} from '../types/workout';

// ============================================================================
// 1. METODO DISTRIBUITO (TIDOW — 12 SETTIMANE)
// Primo approccio proposto: Weeks 1-5 fedeli al testo "Il Metodo Distribuito"
// (Carico Fisso + Piramidale + Falso Piramidale a Carico Ottimale) +
// Weeks 6-12 di seconda onda, intensificazione e test obiettivo finale.
// ============================================================================
const TIDOW_DISTRIBUITO_PROGRAM: ProgressionProgramDefinition = {
  id: 'tidow_distribuito',
  name: 'Metodo Distribuito (Tidow)',
  shortName: 'Metodo Distribuito',
  authorTag: 'Idee di Tidow · 12 Settimane',
  recommended: true,
  totalWeeks: 12,
  defaultDaysPerWeek: 2,
  summary:
    'Combina carico fisso, piramidale controllato e falso piramidale a carico ottimale. Costruisce capacità di lavoro e tecnica nelle prime 3 settimane, poi risveglia il SNC verso il nuovo massimale.',
  methodologyNote:
    'Settimane 1–3: carico fisso ad alte ripetizioni per capacità di lavoro e sintesi proteica. Settimana 4: piramidale neurale con scarico lattacido. Settimana 5: falso piramidale a carico ottimale. Settimane 6–12: seconda onda di intensificazione, scarico neurale e test obiettivo.',
  weeks: [
    {
      weekNumber: 1,
      title: 'Prima settimana',
      phase: 'Capacità di lavoro',
      methodTag: 'Carico Fisso',
      coachingNote:
        'Carico fisso ad alte ripetizioni per adattare muscoli e articolazioni al gesto. Mantieni tecnica pulita su ogni ripetizione: qui il SNC si setta su un gesto motorio coerente.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Volume base · Carico fisso',
          restSec: 120,
          blocks: [{ percent: 63, reps: 10, sets: 5, label: 'Carico fisso' }]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Consolidamento gesto motorio',
          restSec: 90,
          blocks: [{ percent: 60, reps: 8, sets: 4, label: 'Tecnica pulita' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Velocità esecutiva',
          restSec: 90,
          blocks: [{ percent: 65, reps: 6, sets: 4, label: 'Accelerazione' }]
        }
      ]
    },
    {
      weekNumber: 2,
      title: 'Seconda settimana',
      phase: 'Capacità di lavoro',
      methodTag: 'Carico Fisso + Salita',
      coachingNote:
        'Quattro serie controllate al 65% seguite da una serie conclusiva al 70% × 6 per iniziare a percepire carichi più consistenti mantenendo alta la qualità tecnica.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Volume + salita finale',
          restSec: 120,
          blocks: [
            { percent: 65, reps: 8, sets: 4, label: 'Carico fisso' },
            { percent: 70, reps: 6, sets: 1, label: 'Salita controllata' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Precisione traiettoria',
          restSec: 90,
          blocks: [
            { percent: 63, reps: 6, sets: 4, label: 'Tecnica' },
            { percent: 68, reps: 5, sets: 1, label: 'Richiamo' }
          ]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Reattività submassimale',
          restSec: 90,
          blocks: [{ percent: 68, reps: 5, sets: 4, label: 'Dinamico' }]
        }
      ]
    },
    {
      weekNumber: 3,
      title: 'Terza settimana',
      phase: 'Consolidamento volume',
      methodTag: 'Carico Fisso',
      coachingNote:
        'Picco della fase a volume con 6 serie da 5 al 75%. Prepara tessuti e SNC ai carichi più pesanti delle settimane successive senza arrivare al cedimento.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Consolidamento 75%',
          restSec: 150,
          blocks: [{ percent: 75, reps: 5, sets: 6, label: 'Carico fisso' }]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Assetto sotto carico medio',
          restSec: 120,
          blocks: [{ percent: 70, reps: 5, sets: 5, label: 'Tecnica' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Fluidità e compattezza',
          restSec: 105,
          blocks: [{ percent: 72, reps: 4, sets: 5, label: 'Controllo' }]
        }
      ]
    },
    {
      weekNumber: 4,
      title: 'Quarta settimana',
      phase: 'Risveglio neurale',
      methodTag: 'Piramidale Controllato',
      coachingNote:
        'Si alza il numero delle serie abbassando le ripetizioni e lo stress lattacido. Carichi più alti ma "fattibili" per svegliare il sistema nervoso e fissare le percezioni del carico.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Piramidale neurale',
          restSec: 180,
          blocks: [
            { percent: 80, reps: 4, sets: 1, label: 'Avvicinamento' },
            { percent: 83, reps: 3, sets: 1, label: 'Salita' },
            { percent: 87, reps: 2, sets: 3, label: 'Apice neurale' },
            { percent: 85, reps: 3, sets: 1, label: 'Discesa' },
            { percent: 80, reps: 4, sets: 1, label: 'Chiusura tecnica' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Scarico attivo a carico fisso',
          restSec: 120,
          blocks: [{ percent: 75, reps: 4, sets: 4, label: 'Carico fisso' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Velocità a medio-alto carico',
          restSec: 120,
          blocks: [{ percent: 78, reps: 3, sets: 4, label: 'Esplosivo' }]
        }
      ]
    },
    {
      weekNumber: 5,
      title: 'Quinta settimana',
      phase: 'Carico ottimale',
      methodTag: 'Falso Piramidale',
      coachingNote:
        'Falso piramidale a carico ottimale: ripetendo lo stesso carico su più serie prima di cambiare, il SNC apprende come nel Carico Fisso. Sensazione rigenerante nonostante i carichi elevati.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Falso piramidale · Carico ottimale',
          restSec: 180,
          blocks: [
            { percent: 83, reps: 3, sets: 3, label: 'Blocco 83%' },
            { percent: 87, reps: 2, sets: 3, label: 'Blocco 87%' },
            { percent: 80, reps: 4, sets: 2, label: 'Back-off 80%' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Efficienza neuro-muscolare',
          restSec: 120,
          blocks: [{ percent: 77, reps: 3, sets: 5, label: 'Carico fisso' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Doppie veloci',
          restSec: 120,
          blocks: [{ percent: 80, reps: 2, sets: 5, label: 'Velocità' }]
        }
      ]
    },
    {
      weekNumber: 6,
      title: 'Sesta settimana',
      phase: 'Onda 2 · Intensificazione',
      methodTag: 'Falso Piramidale',
      coachingNote:
        'Seconda onda di intensificazione: 3 triple all\'83% seguite da 5 doppie all\'87%. Mantieni qualità tecnica e recuperi completi.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: '83% 3×3 · 87% 2×5',
          restSec: 135,
          blocks: [
            { percent: 83, reps: 3, sets: 3, label: 'Blocco 83%' },
            { percent: 87, reps: 2, sets: 5, label: 'Blocco 87%' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Qualità e tenuta postura',
          restSec: 120,
          blocks: [{ percent: 68, reps: 6, sets: 4, label: 'Tecnica' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Spinta esplosiva',
          restSec: 105,
          blocks: [{ percent: 72, reps: 4, sets: 4, label: 'Dinamico' }]
        }
      ]
    },
    {
      weekNumber: 7,
      title: 'Settima settimana',
      phase: 'Onda 2 · Volume e Controllo',
      methodTag: 'Piramidale Controllato',
      coachingNote:
        'Piramidale simmetrico dal 75% all\'83% e ritorno al 75%. Cura traiettoria, compattezza e ritmo su ogni serie.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Piramidale 75–83–75%',
          restSec: 150,
          blocks: [
            { percent: 75, reps: 5, sets: 1, label: 'Salita 75%' },
            { percent: 80, reps: 4, sets: 1, label: 'Salita 80%' },
            { percent: 83, reps: 3, sets: 1, label: 'Apice 83%' },
            { percent: 80, reps: 4, sets: 1, label: 'Discesa 80%' },
            { percent: 75, reps: 5, sets: 1, label: 'Chiusura 75%' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Ripetizioni pulite',
          restSec: 120,
          blocks: [{ percent: 73, reps: 4, sets: 5, label: 'Tecnica' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Precisione e velocità',
          restSec: 120,
          blocks: [{ percent: 76, reps: 3, sets: 5, label: 'Esplosivo' }]
        }
      ]
    },
    {
      weekNumber: 8,
      title: 'Ottava settimana',
      phase: 'Intensificazione',
      methodTag: 'Blocco Pesante 87%',
      coachingNote:
        'Avvicinamento all\'80%, nucleo centrale di 5 triple all\'87% e back-off controllato all\'83%. Recuperi pieni (3 minuti) per preservare la brillantezza neurale.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: '80% ×3 · 87% 3×5 · 83% ×3',
          restSec: 180,
          blocks: [
            { percent: 80, reps: 3, sets: 1, label: 'Avvicinamento 80%' },
            { percent: 87, reps: 3, sets: 5, label: 'Blocco 87%' },
            { percent: 83, reps: 3, sets: 1, label: 'Back-off 83%' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Carico fisso rigenerante',
          restSec: 135,
          blocks: [{ percent: 78, reps: 3, sets: 4, label: 'Carico fisso' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Reattività neurale',
          restSec: 120,
          blocks: [{ percent: 80, reps: 2, sets: 4, label: 'Velocità' }]
        }
      ]
    },
    {
      weekNumber: 9,
      title: 'Nona settimana',
      phase: 'Intensificazione Neurale',
      methodTag: 'Singole & Doppie 87–92%',
      coachingNote:
        'Lavoro submassimale controllato tra 87% e 92% con singole nitide e doppie pulite. Cerca massima velocità di uscita e precisione tecnica.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Sequenza 87–90–92%',
          restSec: 180,
          blocks: [
            { percent: 87, reps: 2, sets: 1, label: 'Avvicinamento 87%' },
            { percent: 90, reps: 1, sets: 2, label: 'Singole 90%' },
            { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
            { percent: 90, reps: 1, sets: 1, label: 'Singola 90%' },
            { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
            { percent: 87, reps: 2, sets: 1, label: 'Chiusura 87%' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Mantenimento tecnico',
          restSec: 150,
          blocks: [{ percent: 80, reps: 3, sets: 4, label: 'Carico fisso' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Singole e doppie pulite',
          restSec: 135,
          blocks: [{ percent: 82, reps: 2, sets: 4, label: 'Esplosivo' }]
        }
      ]
    },
    {
      weekNumber: 10,
      title: 'Decima settimana',
      phase: 'Consolidamento Neurale',
      methodTag: 'Singole & Doppie 87–92%',
      coachingNote:
        'Replica della sequenza 87–92% della nona settimana per consolidare precisione, velocità e confidenza sotto carichi submassimali prima dello scarico.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Sequenza 87–90–92%',
          restSec: 210,
          blocks: [
            { percent: 87, reps: 2, sets: 1, label: 'Avvicinamento 87%' },
            { percent: 90, reps: 1, sets: 2, label: 'Singole 90%' },
            { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
            { percent: 90, reps: 1, sets: 1, label: 'Singola 90%' },
            { percent: 92, reps: 1, sets: 1, label: 'Singola 92%' },
            { percent: 87, reps: 2, sets: 1, label: 'Chiusura 87%' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Scarico controllato',
          restSec: 150,
          blocks: [{ percent: 80, reps: 2, sets: 4, label: 'Tecnica' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Attivazione leggera',
          restSec: 120,
          blocks: [{ percent: 75, reps: 2, sets: 4, label: 'Attivazione' }]
        }
      ]
    },
    {
      weekNumber: 11,
      title: 'Undicesima settimana',
      phase: 'Scarico Pre-Picco (Tapering)',
      methodTag: 'Scarico SNC',
      coachingNote:
        'Volume ridotto mantenendo alta la percezione del carico fino al 90%. Serve a dissipare la fatica accumulata per arrivare al top al test finale.',
      days: [
        {
          dayNumber: 1,
          label: 'Seduta Principale',
          focus: 'Tapering neurale',
          restSec: 180,
          blocks: [
            { percent: 80, reps: 3, sets: 2, label: 'Attivazione' },
            { percent: 85, reps: 2, sets: 2, label: 'Richiamo' },
            { percent: 90, reps: 1, sets: 2, label: 'Singole brillanti' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Richiamo Tecnico',
          focus: 'Scarico leggero',
          restSec: 120,
          blocks: [{ percent: 72, reps: 2, sets: 3, label: 'Leggero' }]
        },
        {
          dayNumber: 3,
          label: 'Richiamo Dinamico',
          focus: 'Mobilità e velocità',
          restSec: 90,
          blocks: [{ percent: 65, reps: 3, sets: 3, label: 'Brillantezza' }]
        }
      ]
    },
    {
      weekNumber: 12,
      title: 'Dodicesima settimana',
      phase: 'Test Obiettivo',
      methodTag: 'Peaking 100%',
      coachingNote:
        'Settimana del test finale sul tuo obiettivo prefissato. Esegui la rampa di avvicinamento con recuperi pieni (3–5 min prima del 100%) e registra il risultato reale.',
      days: [
        {
          dayNumber: 1,
          label: 'Test Obiettivo 1RM',
          focus: 'Rampa guidata verso il 100%',
          restSec: 240,
          blocks: [
            { percent: 70, reps: 3, sets: 1, label: 'Riscaldamento' },
            { percent: 80, reps: 2, sets: 1, label: 'Attivazione' },
            { percent: 88, reps: 1, sets: 1, label: 'Opener' },
            { percent: 94, reps: 1, sets: 1, label: 'Pre-Test' },
            { percent: 100, reps: 1, sets: 1, label: 'Test Obiettivo' }
          ]
        },
        {
          dayNumber: 2,
          label: 'Defaticamento',
          focus: 'Scarico post-test',
          restSec: 120,
          blocks: [{ percent: 65, reps: 4, sets: 3, label: 'Scarico' }]
        },
        {
          dayNumber: 3,
          label: 'Ripresa Leggera',
          focus: 'Tecnica fluida',
          restSec: 90,
          blocks: [{ percent: 60, reps: 5, sets: 3, label: 'Recupero' }]
        }
      ]
    }
  ]
};

// ============================================================================
// 2. ONDULATA GIORNALIERA (DUP — 6 SETTIMANE)
// ============================================================================
const DUP_ONDULATA_PROGRAM: ProgressionProgramDefinition = {
  id: 'dup_ondulata',
  name: 'Ondulata Giornaliera (DUP)',
  shortName: 'Ondulata DUP',
  authorTag: 'Volume / Potenza / Forza · 6 Settimane',
  totalWeeks: 6,
  defaultDaysPerWeek: 3,
  summary:
    'Varia volume e intensità a ogni singola seduta della settimana alternando Ipertrofia, Potenza controllata e Forza pesante fino al test finale.',
  methodologyNote:
    'Ogni settimana alterna uno stimolo metabolico/volume (G1), uno stimolo di controllo e velocità (G2) e un picco di forza (G3), salendo progressivamente fino alla settimana 6.',
  weeks: [
    {
      weekNumber: 1,
      title: 'Settimana 1',
      phase: 'Base Ondulata',
      methodTag: 'DUP Base',
      coachingNote: 'Imposta ritmi regolari: G1 volume controllato, G2 tecnica esplosiva, G3 forza pulita.',
      days: [
        { dayNumber: 1, label: 'Giorno Volume', focus: 'Ipertrofia 70%', restSec: 120, blocks: [{ percent: 70, reps: 8, sets: 4, label: 'Volume' }] },
        { dayNumber: 2, label: 'Giorno Potenza', focus: 'Velocità 75%', restSec: 120, blocks: [{ percent: 75, reps: 4, sets: 5, label: 'Potenza' }] },
        { dayNumber: 3, label: 'Giorno Forza', focus: 'Forza 82%', restSec: 180, blocks: [{ percent: 82, reps: 4, sets: 4, label: 'Forza' }] }
      ]
    },
    {
      weekNumber: 2,
      title: 'Settimana 2',
      phase: 'Progressione Ondulata',
      methodTag: 'DUP +2.5%',
      coachingNote: 'Leggero incremento di intensità su tutte e tre le giornate mantenendo tecnica costante.',
      days: [
        { dayNumber: 1, label: 'Giorno Volume', focus: 'Ipertrofia 72%', restSec: 120, blocks: [{ percent: 72, reps: 8, sets: 4, label: 'Volume' }] },
        { dayNumber: 2, label: 'Giorno Potenza', focus: 'Velocità 78%', restSec: 120, blocks: [{ percent: 78, reps: 4, sets: 5, label: 'Potenza' }] },
        { dayNumber: 3, label: 'Giorno Forza', focus: 'Forza 85%', restSec: 180, blocks: [{ percent: 85, reps: 3, sets: 5, label: 'Forza' }] }
      ]
    },
    {
      weekNumber: 3,
      title: 'Settimana 3',
      phase: 'Accumulo Pesante',
      methodTag: 'DUP Intensità',
      coachingNote: 'Giornate più dense: rispetta i recuperi sul Giorno Forza per chiudere tutte le serie.',
      days: [
        { dayNumber: 1, label: 'Giorno Volume', focus: 'Volume 75%', restSec: 135, blocks: [{ percent: 75, reps: 6, sets: 5, label: 'Volume' }] },
        { dayNumber: 2, label: 'Giorno Potenza', focus: 'Velocità 80%', restSec: 120, blocks: [{ percent: 80, reps: 3, sets: 5, label: 'Potenza' }] },
        { dayNumber: 3, label: 'Giorno Forza', focus: 'Forza 88%', restSec: 180, blocks: [{ percent: 88, reps: 2, sets: 5, label: 'Forza' }] }
      ]
    },
    {
      weekNumber: 4,
      title: 'Settimana 4',
      phase: 'Picco Intensità',
      methodTag: 'DUP Pesante',
      coachingNote: 'Massimo stimolo di forza del ciclo prima dello scarico della settimana 5.',
      days: [
        { dayNumber: 1, label: 'Giorno Volume', focus: 'Volume 78%', restSec: 150, blocks: [{ percent: 78, reps: 5, sets: 4, label: 'Volume' }] },
        { dayNumber: 2, label: 'Giorno Potenza', focus: 'Velocità 82%', restSec: 135, blocks: [{ percent: 82, reps: 3, sets: 4, label: 'Potenza' }] },
        {
          dayNumber: 3,
          label: 'Giorno Forza',
          focus: 'Picco 92%',
          restSec: 210,
          blocks: [
            { percent: 86, reps: 2, sets: 2, label: 'Salita' },
            { percent: 92, reps: 1, sets: 3, label: 'Singole 92%' }
          ]
        }
      ]
    },
    {
      weekNumber: 5,
      title: 'Settimana 5',
      phase: 'Scarico & Brillantezza',
      methodTag: 'Tapering',
      coachingNote: 'Dimezza la fatica mantenendo i carichi brillanti e veloci.',
      days: [
        { dayNumber: 1, label: 'Richiamo Volume', focus: 'Leggero 70%', restSec: 120, blocks: [{ percent: 70, reps: 5, sets: 3, label: 'Scarico' }] },
        { dayNumber: 2, label: 'Richiamo Potenza', focus: 'Velocità 78%', restSec: 120, blocks: [{ percent: 78, reps: 2, sets: 4, label: 'Velocità' }] },
        { dayNumber: 3, label: 'Opener Pre-Test', focus: 'Singole 88%', restSec: 180, blocks: [{ percent: 88, reps: 1, sets: 2, label: 'Opener' }] }
      ]
    },
    {
      weekNumber: 6,
      title: 'Settimana 6',
      phase: 'Test Obiettivo',
      methodTag: 'Peaking 100%',
      coachingNote: 'Rampa progressiva verso il tuo nuovo obiettivo 1RM.',
      days: [
        {
          dayNumber: 1,
          label: 'Test Obiettivo 1RM',
          focus: 'Picco finale 100%',
          restSec: 240,
          blocks: [
            { percent: 70, reps: 3, sets: 1, label: 'Riscaldamento' },
            { percent: 82, reps: 2, sets: 1, label: 'Attivazione' },
            { percent: 90, reps: 1, sets: 1, label: 'Opener' },
            { percent: 95, reps: 1, sets: 1, label: 'Pre-Test' },
            { percent: 100, reps: 1, sets: 1, label: 'Test Obiettivo' }
          ]
        },
        { dayNumber: 2, label: 'Defaticamento', focus: 'Recupero attivo', restSec: 120, blocks: [{ percent: 65, reps: 5, sets: 3, label: 'Scarico' }] },
        { dayNumber: 3, label: 'Ripresa', focus: 'Tecnica fluida', restSec: 120, blocks: [{ percent: 70, reps: 4, sets: 3, label: 'Tecnica' }] }
      ]
    }
  ]
};

// ============================================================================
// 3. PROGRESSIONE LINEARE FORZA (8 SETTIMANE)
// ============================================================================
const LINEARE_FORZA_PROGRAM: ProgressionProgramDefinition = {
  id: 'lineare_forza',
  name: 'Progressione Lineare Forza',
  shortName: 'Lineare Forza',
  authorTag: 'Classica · 8 Settimane',
  totalWeeks: 8,
  defaultDaysPerWeek: 2,
  summary:
    'Incremento lineare e prevedibile dell\'intensità di settimana in settimana, passando da serie da 8 fino alle singole di picco con scarico intermedio.',
  methodologyNote:
    'Ideale per chi preferisce uno schema diretto: le ripetizioni scendono gradualmente mentre il carico sale, con scarico alla settimana 5 e test finale alla settimana 8.',
  weeks: [
    {
      weekNumber: 1,
      title: 'Settimana 1',
      phase: 'Adattamento',
      methodTag: '4×8',
      coachingNote: 'Costruisci solidità di base con 4 serie da 8 pulite al 68%.',
      days: [
        { dayNumber: 1, label: 'Seduta Principale', focus: 'Volume 68%', restSec: 120, blocks: [{ percent: 68, reps: 8, sets: 4, label: 'Base' }] },
        { dayNumber: 2, label: 'Richiamo Tecnico', focus: 'Tecnica 64%', restSec: 105, blocks: [{ percent: 64, reps: 6, sets: 4, label: 'Tecnica' }] },
        { dayNumber: 3, label: 'Richiamo Leggero', focus: 'Velocità 65%', restSec: 90, blocks: [{ percent: 65, reps: 5, sets: 4, label: 'Velocità' }] }
      ]
    },
    {
      weekNumber: 2,
      title: 'Settimana 2',
      phase: 'Accumulo',
      methodTag: '4×6',
      coachingNote: 'Scendono le ripetizioni, sale l\'intensità al 74%.',
      days: [
        { dayNumber: 1, label: 'Seduta Principale', focus: 'Volume 74%', restSec: 135, blocks: [{ percent: 74, reps: 6, sets: 4, label: 'Accumulo' }] },
        { dayNumber: 2, label: 'Richiamo Tecnico', focus: 'Tecnica 68%', restSec: 120, blocks: [{ percent: 68, reps: 6, sets: 4, label: 'Tecnica' }] },
        { dayNumber: 3, label: 'Richiamo Leggero', focus: 'Velocità 70%', restSec: 105, blocks: [{ percent: 70, reps: 4, sets: 4, label: 'Velocità' }] }
      ]
    },
    {
      weekNumber: 3,
      title: 'Settimana 3',
      phase: 'Forza Base',
      methodTag: '5×5',
      coachingNote: 'Classico 5×5 al 79%: mantieni velocità costante fino alla quinta serie.',
      days: [
        { dayNumber: 1, label: 'Seduta Principale', focus: 'Forza 79%', restSec: 150, blocks: [{ percent: 79, reps: 5, sets: 5, label: '5×5' }] },
        { dayNumber: 2, label: 'Richiamo Tecnico', focus: 'Tecnica 73%', restSec: 120, blocks: [{ percent: 73, reps: 5, sets: 4, label: 'Tecnica' }] },
        { dayNumber: 3, label: 'Richiamo Leggero', focus: 'Velocità 75%', restSec: 120, blocks: [{ percent: 75, reps: 3, sets: 4, label: 'Velocità' }] }
      ]
    },
    {
      weekNumber: 4,
      title: 'Settimana 4',
      phase: 'Forza Media',
      methodTag: '5×4',
      coachingNote: 'Si superano gli 80%: grande attenzione al bracing e al recupero di 3 minuti.',
      days: [
        { dayNumber: 1, label: 'Seduta Principale', focus: 'Forza 83%', restSec: 180, blocks: [{ percent: 83, reps: 4, sets: 5, label: '5×4' }] },
        { dayNumber: 2, label: 'Richiamo Tecnico', focus: 'Tecnica 76%', restSec: 135, blocks: [{ percent: 76, reps: 4, sets: 4, label: 'Tecnica' }] },
        { dayNumber: 3, label: 'Richiamo Leggero', focus: 'Velocità 78%', restSec: 120, blocks: [{ percent: 78, reps: 3, sets: 4, label: 'Velocità' }] }
      ]
    },
    {
      weekNumber: 5,
      title: 'Settimana 5',
      phase: 'Scarico Programmato',
      methodTag: 'Deload',
      coachingNote: 'Scarico attivo: recupera energie articolari e nervose prima delle ultime 3 settimane pesanti.',
      days: [
        { dayNumber: 1, label: 'Scarico Controllato', focus: 'Deload 70%', restSec: 120, blocks: [{ percent: 70, reps: 4, sets: 3, label: 'Scarico' }] },
        { dayNumber: 2, label: 'Richiamo Leggero', focus: 'Mobilità 65%', restSec: 90, blocks: [{ percent: 65, reps: 4, sets: 3, label: 'Leggero' }] },
        { dayNumber: 3, label: 'Attivazione', focus: 'Velocità 70%', restSec: 90, blocks: [{ percent: 70, reps: 3, sets: 3, label: 'Velocità' }] }
      ]
    },
    {
      weekNumber: 6,
      title: 'Settimana 6',
      phase: 'Intensificazione',
      methodTag: '5×3',
      coachingNote: 'Triple pesanti all\'87%: la tecnica deve rimanere identica alle serie di riscaldamento.',
      days: [
        { dayNumber: 1, label: 'Seduta Principale', focus: 'Forza 87%', restSec: 180, blocks: [{ percent: 87, reps: 3, sets: 5, label: '5×3' }] },
        { dayNumber: 2, label: 'Richiamo Tecnico', focus: 'Tecnica 80%', restSec: 150, blocks: [{ percent: 80, reps: 3, sets: 4, label: 'Tecnica' }] },
        { dayNumber: 3, label: 'Richiamo Leggero', focus: 'Velocità 80%', restSec: 120, blocks: [{ percent: 80, reps: 2, sets: 4, label: 'Velocità' }] }
      ]
    },
    {
      weekNumber: 7,
      title: 'Settimana 7',
      phase: 'Pre-Picco',
      methodTag: '4×2',
      coachingNote: 'Doppie pesanti al 92%: prepara il sistema nervoso al test massimale della prossima settimana.',
      days: [
        { dayNumber: 1, label: 'Seduta Principale', focus: 'Doppie 92%', restSec: 210, blocks: [{ percent: 92, reps: 2, sets: 4, label: '4×2' }] },
        { dayNumber: 2, label: 'Richiamo Leggero', focus: 'Scarico 75%', restSec: 120, blocks: [{ percent: 75, reps: 2, sets: 3, label: 'Scarico' }] },
        { dayNumber: 3, label: 'Attivazione', focus: 'Brillantezza 75%', restSec: 120, blocks: [{ percent: 75, reps: 2, sets: 3, label: 'Brillantezza' }] }
      ]
    },
    {
      weekNumber: 8,
      title: 'Settimana 8',
      phase: 'Test Obiettivo',
      methodTag: 'Peaking 100%',
      coachingNote: 'Test finale sul carico obiettivo: segui la rampa con calma e recuperi pieni.',
      days: [
        {
          dayNumber: 1,
          label: 'Test Obiettivo 1RM',
          focus: 'Rampa fino al 100%',
          restSec: 240,
          blocks: [
            { percent: 70, reps: 3, sets: 1, label: 'Riscaldamento' },
            { percent: 82, reps: 2, sets: 1, label: 'Attivazione' },
            { percent: 90, reps: 1, sets: 1, label: 'Opener' },
            { percent: 95, reps: 1, sets: 1, label: 'Pre-Test' },
            { percent: 100, reps: 1, sets: 1, label: 'Test Obiettivo' }
          ]
        },
        { dayNumber: 2, label: 'Defaticamento', focus: 'Scarico post-test', restSec: 120, blocks: [{ percent: 65, reps: 5, sets: 3, label: 'Scarico' }] },
        { dayNumber: 3, label: 'Ripresa', focus: 'Leggero', restSec: 90, blocks: [{ percent: 60, reps: 5, sets: 3, label: 'Recupero' }] }
      ]
    }
  ]
};

export const PROGRESSION_PROGRAMS: ProgressionProgramDefinition[] = [
  TIDOW_DISTRIBUITO_PROGRAM,
  DUP_ONDULATA_PROGRAM,
  LINEARE_FORZA_PROGRAM
];

export function getProgressionProgramById(id: ProgressionApproachId): ProgressionProgramDefinition {
  return PROGRESSION_PROGRAMS.find(p => p.id === id) || TIDOW_DISTRIBUITO_PROGRAM;
}

/**
 * Epley 1RM estimation rounded to nearest 0.5 kg
 */
export function estimate1RM(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps) || weightKg <= 0 || reps <= 0) {
    return 0;
  }
  if (reps === 1) return Math.round(weightKg * 2) / 2;
  const raw = weightKg * (1 + Math.min(reps, 15) / 30);
  return Math.round(raw * 2) / 2;
}

/**
 * Rounds a computed weight to the nearest practical gym increment (e.g. 0.5, 1, 2.5 kg)
 * while eliminating floating-point noise.
 */
export function roundToGymIncrement(weightKg: number, stepKg = 2.5): number {
  const cleanStep = stepKg > 0 ? stepKg : 2.5;
  const rounded = Math.round(weightKg / cleanStep) * cleanStep;
  return Math.max(0, Math.round(rounded * 100) / 100);
}

/**
 * Determines the effective rounding step (kg) for percentage-based prescriptions.
 * In 'auto' mode (default), caps oversized increments so tight 2-3% intensity steps
 * (e.g. 63% vs 65%, 80% vs 83% vs 85% vs 87%) always translate into visibly distinct target loads
 * even on lighter lifts or lifts with 4-5 kg linear progression steps.
 */
export function getEffectiveRoundingStep(
  refMax: number,
  preferredStepKg = 2.5,
  roundingMode: 'auto' | 'manual' = 'auto'
): number {
  const cleanPreferred = preferredStepKg > 0 ? preferredStepKg : 2.5;
  if (roundingMode === 'manual') {
    return cleanPreferred;
  }
  if (refMax <= 0) return 0.5;
  if (refMax < 20) return Math.min(cleanPreferred, 0.25);
  if (refMax < 50) return Math.min(cleanPreferred, 0.5);
  if (refMax < 125) return Math.min(cleanPreferred, 1);
  return Math.min(cleanPreferred, 2.5);
}

/**
 * Computes the working reference 1RM for a given week.
 * - Week 1 anchors to the athlete's real current1RM (or 90% of target1RM if current1RM was left at 0).
 * - Smoothly progresses week-by-week toward target1RM across the cycle so Week N's 100%
 *   lands precisely on the quantitative target goal and every week reflects real progression.
 */
export function computeWorkingReferenceMax(
  lift: ProgressionLiftGoal,
  weekNumber: number,
  totalWeeks: number
): number {
  const rawBase = Number.isFinite(lift.current1RM) ? Math.max(0, lift.current1RM) : 0;
  const rawTarget = Number.isFinite(lift.target1RM) ? Math.max(0, lift.target1RM) : 0;

  // Safeguard: if current1RM is 0 but a target1RM is configured, derive a 90% base
  // instead of producing 0 kg across the cycle.
  const base = rawBase > 0 ? rawBase : rawTarget > 0 ? Math.round(rawTarget * 0.9 * 2) / 2 : 0;
  const target = rawTarget >= base ? rawTarget : base;

  if (base <= 0) return 0;
  if (totalWeeks <= 1 || target <= base) return base;

  const clampedWeek = Math.min(totalWeeks, Math.max(1, weekNumber));
  const progress = (clampedWeek - 1) / (totalWeeks - 1);
  return Math.round((base + (target - base) * progress) * 100) / 100;
}

export const TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS = 5;

export function assertValidPrescriptionPercent(percent: number, context = 'percent'): number {
  if (typeof percent !== 'number' || !Number.isFinite(percent) || percent <= 0) {
    throw new RangeError(
      `Percentuale di prescrizione non valida (${context}): atteso numero finito > 0, ricevuto ${String(percent)}`
    );
  }
  return percent;
}

export function shiftPrescriptionPercent(
  basePercent: number,
  deltaPercentagePoints: number,
  context = 'percent'
): number {
  const validBase = assertValidPrescriptionPercent(basePercent, context);
  if (typeof deltaPercentagePoints !== 'number' || !Number.isFinite(deltaPercentagePoints)) {
    throw new RangeError(
      `Variazione percentuale non valida (${context}): atteso numero finito, ricevuto ${String(deltaPercentagePoints)}`
    );
  }
  const nextPercent = Math.round((validBase + deltaPercentagePoints) * 1000) / 1000;
  if (!Number.isFinite(nextPercent) || nextPercent <= 0) {
    throw new RangeError(
      `Percentuale risultante non valida (${context}): ${validBase} + (${deltaPercentagePoints}) = ${String(nextPercent)} (deve essere > 0)`
    );
  }
  return nextPercent;
}

/**
 * Single source of truth for computing the prescribed target load (kg) for a lift,
 * intensity percentage, and week number.
 */
export function calculatePrescribedWeight(
  lift: ProgressionLiftGoal,
  percent: number,
  weekNumber: number,
  totalWeeks: number
): number {
  const validPercent = assertValidPrescriptionPercent(percent, 'calculatePrescribedWeight');
  const refMax = computeWorkingReferenceMax(lift, weekNumber, totalWeeks);
  if (refMax <= 0) return 0;

  if (weekNumber === totalWeeks && validPercent === 100 && lift.target1RM > 0) {
    return Math.round(lift.target1RM * 100) / 100;
  }

  const effectiveStep = getEffectiveRoundingStep(
    refMax,
    lift.stepKg,
    lift.roundingMode || 'auto'
  );
  return roundToGymIncrement((refMax * validPercent) / 100, effectiveStep);
}

export function getWeekPrescription(
  program: ProgressionProgramDefinition,
  weekNumber: number
): ProgressionWeekPrescription {
  const idx = Math.min(Math.max(0, weekNumber - 1), program.weeks.length - 1);
  return program.weeks[idx];
}

export function getDayPrescription(
  week: ProgressionWeekPrescription,
  dayInWeek: number
): ProgressionDayPrescription {
  const idx = Math.min(Math.max(0, dayInWeek - 1), week.days.length - 1);
  return week.days[idx];
}

/**
 * Pure, deterministic, immutable resolver for the effective prescription of a given session slot.
 * - For non-Tidow programs or legacy plans without `weeklyDistribution`, delegates directly to
 *   `getDayPrescription(week, dayInWeek)` preserving historical behavior untouched.
 * - For `tidow_distribuito` with `uniform` or `two_same_third_light`, always derives sessions
 *   from `week.days[0]` without mutating source definitions.
 */
export function resolveEffectiveDayPrescription(
  program: ProgressionProgramDefinition,
  week: ProgressionWeekPrescription,
  dayInWeek: number,
  daysPerWeek: number,
  weeklyDistribution?: TidowWeeklyDistribution
): ProgressionDayPrescription {
  if (!program || !week || !Array.isArray(week.days) || week.days.length === 0) {
    throw new RangeError('Prescrizione settimanale non valida o priva di giornate.');
  }

  if (program.id !== 'tidow_distribuito' || weeklyDistribution === undefined) {
    return getDayPrescription(week, dayInWeek);
  }

  if (typeof dayInWeek !== 'number' || !Number.isInteger(dayInWeek) || dayInWeek < 1) {
    throw new RangeError(`Giorno settimanale non valido: ricevuto ${String(dayInWeek)}`);
  }
  if (
    typeof daysPerWeek !== 'number' ||
    !Number.isInteger(daysPerWeek) ||
    daysPerWeek < 1 ||
    daysPerWeek > 3
  ) {
    throw new RangeError(`Numero sedute settimanali non valido: ricevuto ${String(daysPerWeek)}`);
  }

  if (weeklyDistribution !== 'uniform' && weeklyDistribution !== 'two_same_third_light') {
    throw new RangeError(
      `Modalità di distribuzione settimanale Tidow non valida: ${String(weeklyDistribution)}`
    );
  }

  if (dayInWeek > daysPerWeek) {
    throw new RangeError(
      `Giorno ${dayInWeek} fuori intervallo rispetto a ${daysPerWeek} sedute settimanali.`
    );
  }

  const baseDay = week.days[0];
  if (!baseDay || !Array.isArray(baseDay.blocks) || baseDay.blocks.length === 0) {
    throw new RangeError(
      `Prescrizione di riferimento (days[0]) mancante o vuota per settimana ${week.weekNumber}.`
    );
  }

  const isLightenedThirdDay =
    weeklyDistribution === 'two_same_third_light' &&
    daysPerWeek === 3 &&
    dayInWeek === 3;

  const blocks: ProgressionSetPrescription[] = baseDay.blocks.map((block, index) => {
    const context = `W${week.weekNumber}.G${dayInWeek}.block[${index}]`;
    const nextPercent = isLightenedThirdDay
      ? shiftPrescriptionPercent(
          block.percent,
          -TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS,
          context
        )
      : assertValidPrescriptionPercent(block.percent, context);

    return {
      ...block,
      percent: nextPercent
    };
  });

  const label = isLightenedThirdDay ? 'Seduta 3 — Alleggerita' : `Seduta ${dayInWeek}`;
  const focus = isLightenedThirdDay
    ? `${baseDay.focus} · -${TIDOW_THIRD_DAY_LIGHTEN_PERCENT_POINTS} punti %`
    : baseDay.focus;

  return {
    dayNumber: dayInWeek,
    label,
    focus,
    restSec: baseDay.restSec,
    blocks
  };
}

export function formatTidowWeeklyDistributionLabel(
  weeklyDistribution: TidowWeeklyDistribution
): string {
  return weeklyDistribution === 'two_same_third_light'
    ? '2 uguali + 3ª alleggerita (-5 pp)'
    : 'Sedute identiche';
}

/**
 * Expands a day's block prescription into concrete SetEntry[] items with prescribed targetWeight,
 * targetReps, targetPercent, and pre-filled actual values ready for interactive gym tracking.
 */
export function expandDayPrescriptionToSets(
  day: ProgressionDayPrescription,
  lift: ProgressionLiftGoal,
  weekNumber: number,
  totalWeeks: number
): SetEntry[] {
  const sets: SetEntry[] = [];
  let setNumber = 1;

  day.blocks.forEach(block => {
    const exactWeight = calculatePrescribedWeight(lift, block.percent, weekNumber, totalWeeks);

    for (let i = 0; i < block.sets; i++) {
      sets.push({
        setNumber,
        targetWeight: exactWeight,
        actualWeight: exactWeight,
        targetReps: block.reps,
        actualReps: block.reps,
        completed: false,
        targetPercent: block.percent,
        setLabel: block.label
      });
      setNumber++;
    }
  });

  return sets;
}

/**
 * Compact readable summary of a day's blocks, e.g.:
 * "80%×4 · 83%×3 · 87%×2×3 · 85%×3 · 80%×4"
 */
export function formatBlocksCompact(blocks: ProgressionSetPrescription[]): string {
  return blocks
    .map(b => (b.sets > 1 ? `${b.percent}% ${b.reps}×${b.sets}` : `${b.percent}% ×${b.reps}`))
    .join(' · ');
}

/**
 * Compact readable summary with concrete kg for a specific lift
 */
export function formatBlocksWithKg(
  blocks: ProgressionSetPrescription[],
  lift: ProgressionLiftGoal,
  weekNumber: number,
  totalWeeks: number,
  unitLabel = 'kg'
): string {
  const unitSuffix = unitLabel === 'kg' ? 'kg' : ` ${unitLabel}`;
  return blocks
    .map(b => {
      const kg = calculatePrescribedWeight(lift, b.percent, weekNumber, totalWeeks);
      return b.sets > 1
        ? `${kg}${unitSuffix} (${b.reps}×${b.sets})`
        : `${kg}${unitSuffix} ×${b.reps}`;
    })
    .join(' · ');
}

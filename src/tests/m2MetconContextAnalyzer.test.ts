import { describe, expect, it } from 'vitest';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import {
  METCON_ENVIRONMENT_REQUIREMENTS,
  METCON_EQUIPMENT_TOKENS,
  isVariantMetconAutoEligible,
  isVariantMetconClassified,
  normalizeVariantMetconMetadata,
} from '../utils/metconCatalog';
import {
  createMetconInventoryFromPreset,
  createUnspecifiedMetconInventory,
  customizeMetconInventory,
} from '../utils/metconInventory';
import { generateRandomMetcon } from '../utils/metconGenerator';
import type {
  ExerciseVariant,
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconMovementItem,
  ResolvedMetconMovementSemanticSnapshot,
  WorkoutRoutine,
  WorkoutSessionLog,
} from '../types/workout';

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_m2_1',
    routineId: 'routine_lun_seduta_a',
    routineTitle: 'Lunedì - Seduta A',
    dayKey: 'lun',
    date: '2026-12-14T18:00:00.000Z',
    startTime: 1_797_271_200_000,
    durationSec: 2400,
    completed: false,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides,
  };
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return obj;
}

describe('FASE M.2 — Analizzatore deterministico di contesto METCON', () => {
  it('A — Standalone: analisi senza contesto precedente, attrezzatura assente vs vuota, preferenze e determinismo', () => {
    const unspecified = analyzeMetconContext({ mode: 'standalone' }, INITIAL_EXERCISE_VARIANTS);
    expect(unspecified.identity.mode).toBe('standalone');
    expect(unspecified.identity.sourceKind).toBe('none');
    expect(unspecified.identity.sourceId).toBeNull();
    expect(unspecified.identity.completeness).toBe('empty');
    expect(unspecified.exercises).toEqual([]);
    expect(unspecified.movementPatterns.items).toEqual([]);
    expect(unspecified.muscleGroups.items).toEqual([]);
    expect(unspecified.observableVolume.setsCompleted).toBeNull();
    expect(unspecified.observableVolume.setsPlanned).toBeNull();
    expect(unspecified.observableVolume.loadByUnit.kgTonnage).toBeNull();
    expect(unspecified.equipment.availabilityState).toBe('unspecified');
    expect(unspecified.equipment.declaredAvailable).toBeNull();
    expect(unspecified.equipment.environmentAvailable).toBeNull();
    expect(unspecified.equipment.presetId).toBeNull();
    expect(unspecified.equipment.isCustomized).toBe(false);
    expect(unspecified.contextualConditions.playedVolleyballFriday).toBeNull();
    expect(unspecified.dataQuality.isSourceComplete).toBe(true);
    expect(unspecified.explanation).toBe(
      'Contesto standalone: nessuna seduta o scheda precedente fornita.'
    );

    const emptyEquipment = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          playedVolleyballFriday: true,
          availableEquipment: [],
          availableEnvironment: [],
          declaredLimitations: ['evitare salti'],
          notes: ['seduta breve'],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(emptyEquipment.equipment.availabilityState).toBe('specified');
    expect(emptyEquipment.equipment.declaredAvailable).toEqual([]);
    expect(emptyEquipment.equipment.environmentAvailable).toEqual([]);
    expect(emptyEquipment.equipment.presetId).toBeNull();
    expect(emptyEquipment.equipment.isCustomized).toBe(false);
    expect(emptyEquipment.contextualConditions.playedVolleyballFriday).toBe(true);
    expect(emptyEquipment.contextualConditions.declaredLimitations).toEqual(['evitare salti']);
    expect(emptyEquipment.contextualConditions.notes).toEqual(['seduta breve']);
    expect(emptyEquipment.explanation).not.toMatch(/fatica|danno|infortunio|consiglio/i);

    const repeated = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          playedVolleyballFriday: true,
          availableEquipment: [],
          availableEnvironment: [],
          declaredLimitations: ['evitare salti'],
          notes: ['seduta breve'],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(emptyEquipment).toEqual(repeated);
  });

  it('B — Executed esercizi: filtra rigorosamente completed===true, separa unità, non deduce custom legacy o mancanti e non duplica pattern/muscoli', () => {
    const legacyCustomNoM1: ExerciseVariant = {
      id: 'custom_squat_like_name',
      name: 'Back squat custom senza metadati',
      parentPattern: 'squat',
      category: 'fondamentale',
      muscleGroup: 'gambe',
      equipment: 'bilanciere',
      defaultUnit: 'kg',
      progressionRule: 'Libera',
      isDefaultInPdf: false,
    };

    const session = makeSession({
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 100, actualWeight: 105, targetReps: 5, actualReps: 5, completed: true },
            // Set non completato -> escluso
            { setNumber: 3, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: false },
            // Set privo di completed=true -> escluso
            { setNumber: 4, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5 } as never,
          ],
        },
        {
          variantId: 'panca_manubri',
          variantName: 'Panca manubri',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 24, actualWeight: 24, targetReps: 8, actualReps: 8, completed: true },
          ],
        },
        {
          variantId: 'plank_isometrico',
          variantName: 'Plank',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 45, actualReps: 45, completed: true },
          ],
        },
        {
          // Esercizio pianificato con soli set completed:false -> completamente escluso
          variantId: 'military_press',
          variantName: 'Military press',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 50, actualWeight: 50, targetReps: 5, actualReps: 5, completed: false },
          ],
        },
        {
          // Custom legacy senza metadati M.1 -> NON classificata dal nome/parentPattern
          variantId: legacyCustomNoM1.id,
          variantName: legacyCustomNoM1.name,
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 60, actualWeight: 60, targetReps: 6, actualReps: 6, completed: true },
          ],
        },
        {
          // Variante assente dal catalogo -> resta sconosciuta
          variantId: 'variante_rimossa_999',
          variantName: 'Stacco misterioso',
          isFondamentale: false,
          sets: [
            { setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 8, actualReps: 8, completed: true },
          ],
        },
      ],
    });

    const result = analyzeMetconContext(
      { mode: 'executed', session },
      [...INITIAL_EXERCISE_VARIANTS, legacyCustomNoM1]
    );

    // Military press escluso (0 set completati)
    expect(result.exercises.map(e => e.variantId)).toEqual([
      'back_squat',
      'panca_manubri',
      'plank_isometrico',
      'custom_squat_like_name',
      'variante_rimossa_999',
    ]);
    expect(result.exercises.some(e => e.variantId === 'military_press')).toBe(false);

    // Volume separato per unità omogenea: back_squat (100*5 + 105*5 = 1025) + legacyCustom (60*6 = 360) = 1385 kg
    expect(result.observableVolume.setsCompleted).toBe(6);
    expect(result.observableVolume.setsPlanned).toBeNull();
    expect(result.observableVolume.repsByUnit.kg).toBe(16); // 5+5 + 6
    expect(result.observableVolume.repsByUnit.kg_lato).toBe(8);
    expect(result.observableVolume.loadByUnit.kgTonnage).toBe(1385);
    expect(result.observableVolume.loadByUnit.kgMax).toBe(105);
    expect(result.observableVolume.loadByUnit.kgPerSideTonnage).toBe(192); // 24*8
    expect(result.observableVolume.loadByUnit.kgPerSideMax).toBe(24);
    expect(result.observableVolume.secondsExecuted).toBe(45);

    // Pattern: squat (back_squat, 2 set), push_horizontal (panca_manubri, 1 set), core_stability (secondario su back_squat + primario su plank = 2 esercizi!)
    const squatPattern = result.movementPatterns.items.find(p => p.pattern === 'squat');
    expect(squatPattern?.primaryExerciseCount).toBe(1); // legacy custom NON classificato come squat!
    expect(squatPattern?.completedSets).toBe(2);

    const coreStab = result.movementPatterns.items.find(p => p.pattern === 'core_stability');
    expect(coreStab?.exerciseCount).toBe(2);
    expect(coreStab?.primaryExerciseCount).toBe(1);
    expect(coreStab?.secondaryExerciseCount).toBe(1);

    // Unclassified / missing
    expect(result.dataQuality.unclassifiedVariantCount).toBe(1);
    expect(result.dataQuality.missingVariantCount).toBe(1);
    expect(result.movementPatterns.unclassifiedExerciseCount).toBe(2);
    expect(result.muscleGroups.unknownMuscleExerciseCount).toBe(1); // solo variante_rimossa_999

    // Distinzione muscoli primari vs secondari
    const gambe = result.muscleGroups.items.find(m => m.muscleGroup === 'gambe')!;
    expect(gambe.primaryExerciseCount).toBe(2); // back_squat + legacyCustom
    expect(gambe.secondaryExerciseCount).toBe(0);
    const glutei = result.muscleGroups.items.find(m => m.muscleGroup === 'glutei')!;
    expect(glutei.primaryExerciseCount).toBe(0);
    expect(glutei.secondaryExerciseCount).toBe(2); // secondario di back_squat e plank_isometrico
    expect(glutei.primaryVolume.loadKgTonnage).toBeNull();
    expect(glutei.secondaryVolume.loadKgTonnage).toBe(1025);
    expect(glutei.secondaryVolume.secondsExecuted).toBe(45);

    // Attrezzatura usata NON popola declaredAvailable
    expect(result.equipment.availabilityState).toBe('unspecified');
    expect(result.equipment.declaredAvailable).toBeNull();
    expect(result.equipment.usedInContext).toEqual(
      expect.arrayContaining(['bilanciere', 'manubri', 'corpo libero'])
    );
  });

  it('C — Executed cardio: include started/completed/liveState, esclude planned/skipped e preserva target vs effettivi', () => {
    // 1. Cardio esclusivamente planned escluso anche con durationMin target valorizzato
    const plannedOnly = makeSession({
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 30,
        caloriesKcal: 250,
        sensations: '',
        executionStatus: 'planned',
      },
    });
    const resPlanned = analyzeMetconContext({ mode: 'executed', session: plannedOnly }, INITIAL_EXERCISE_VARIANTS);
    expect(resPlanned.cardio.activities).toEqual([]);
    expect(resPlanned.cardio.excludedPlannedOrSkippedCount).toBe(1);

    // 2. Cardio liveState attivo prevale sui target pianificati
    const liveSession = makeSession({
      cardioSessionConfig: {
        activity: 'air_bike',
        activityLabel: 'Air Bike',
        mode: 'intervals',
        targetDurationMin: 20,
        targetCalories: 200,
        intervals: { rounds: 8, workSec: 20, restSec: 10 },
      },
      cardioLog: {
        equipment: 'air_bike',
        durationMin: 20,
        caloriesKcal: 200,
        sensations: '',
        executionStatus: 'planned',
      },
      cardioLiveState: {
        status: 'running',
        equipment: 'air_bike',
        mode: 'intervals',
        targetDurationSec: 1200,
        elapsedSec: 180,
        currentRound: 3,
        intervals: { rounds: 8, workSec: 20, restSec: 10 },
        caloriesKcal: 42,
      },
    });
    const resLive = analyzeMetconContext({ mode: 'executed', session: liveSession }, INITIAL_EXERCISE_VARIANTS);
    expect(resLive.cardio.activities).toHaveLength(1);
    expect(resLive.cardio.activities[0]).toMatchObject({
      status: 'started',
      sourceKind: 'session_live_state',
      equipment: 'air_bike',
      actualDurationMin: 3,
      actualDurationSec: 180,
      targetDurationMin: 20,
      actualCaloriesKcal: 42,
      targetCaloriesKcal: 200,
      actualDistanceMeters: null,
      intervalsCompleted: 3,
      totalIntervals: 8,
    });

    // 3. Cardio started con metriche mancanti -> null (non 0) + incomplete flag
    const incompleteStarted = makeSession({
      cardioLog: {
        equipment: 'skierg',
        durationMin: 0,
        sensations: '',
        executionStatus: 'started',
      },
    });
    const resIncomplete = analyzeMetconContext(
      { mode: 'executed', session: incompleteStarted },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resIncomplete.cardio.activities).toHaveLength(1);
    expect(resIncomplete.cardio.activities[0].actualDurationMin).toBeNull();
    expect(resIncomplete.cardio.activities[0].actualCaloriesKcal).toBeNull();
    expect(resIncomplete.cardio.activities[0].hasIncompleteMetrics).toBe(true);
    expect(resIncomplete.dataQuality.isSourceComplete).toBe(false);

    // 4. Legacy cardio senza executionStatus: incluso SOLO se session.completed === true e metriche positive
    const legacyCompleted = makeSession({
      completed: true,
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 20,
        distanceMeters: 4200,
        caloriesKcal: 190,
        sensations: '',
      },
    });
    const resLegacyCompleted = analyzeMetconContext(
      { mode: 'executed', session: legacyCompleted },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resLegacyCompleted.cardio.activities).toHaveLength(1);
    expect(resLegacyCompleted.cardio.activities[0]).toMatchObject({
      status: 'completed',
      statusSource: 'legacy_fallback',
      actualDurationMin: 20,
      actualDistanceMeters: 4200,
      actualCaloriesKcal: 190,
    });
    expect(resLegacyCompleted.dataQuality.legacyCardioWithoutStatus).toBe(true);

    const legacyIncompleteSession = makeSession({
      completed: false,
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 20,
        sensations: '',
      },
    });
    const resLegacyIncomplete = analyzeMetconContext(
      { mode: 'executed', session: legacyIncompleteSession },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resLegacyIncomplete.cardio.activities).toEqual([]);
    expect(resLegacyIncomplete.cardio.excludedPlannedOrSkippedCount).toBe(1);
  });

  it('D — Executed METCON (dipendenza C.8.2-D): nessuna ricostruzione semantica da catalogo o nome', () => {
    const metconMovements = [
      { variantId: 'back_squat', name: 'Back squat', repsOrDist: '10', weightKg: 60 },
      { variantId: 'trazioni_sbarra', name: 'Trazioni alla sbarra', repsOrDist: '10' },
    ];
    const snapshotBefore = JSON.stringify(metconMovements);

    const sessionWithMetcon = makeSession({
      completed: true,
      metconLog: {
        title: 'Couplet Test',
        type: 'amrap',
        movements: metconMovements,
        roundsCompleted: 5,
        partialReps: 4,
        elapsedTimeSec: 480,
        sensations: 'Intenso',
        executionStatus: 'completed',
      },
    });

    const res = analyzeMetconContext(
      { mode: 'executed', session: sessionWithMetcon },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.metcon.present).toBe(true);
    expect(res.metcon.executionState).toBe('executed');
    expect(res.metcon.executionStatus).toBe('completed');
    expect(res.metcon.semanticClassificationStatus).toBe('legacy_missing');
    expect(res.metcon.classificationSummary).toEqual({
      total: 2,
      resolvedCount: 0,
      unresolvedCount: 0,
      legacyMissingCount: 2,
      invalidCount: 0,
    });
    expect(res.metcon.movements.map(m => m.snapshotCategory)).toEqual(['S2', 'S2']);
    expect(res.metcon.movements.every(m => m.semantics === null)).toBe(true);
    expect(res.metcon.movementsCount).toBe(2);
    expect(res.dataQuality.unclassifiedMetconPresent).toBe(true);
    expect(
      res.dataQuality.warnings.some(w => w.code === 'metcon_legacy_missing_snapshot')
    ).toBe(true);

    // Nessun pattern/muscolo ricostruito dai movimenti METCON
    expect(res.movementPatterns.items).toEqual([]);
    expect(res.muscleGroups.items).toEqual([]);
    expect(JSON.stringify(metconMovements)).toBe(snapshotBefore);

    // METCON esclusivamente planned escluso in executed
    const plannedMetconSession = makeSession({
      metconLog: {
        title: 'Metcon Saltato',
        type: 'amrap',
        movements: metconMovements,
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned',
      },
    });
    const resPlannedExcluded = analyzeMetconContext(
      { mode: 'executed', session: plannedMetconSession },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resPlannedExcluded.metcon.present).toBe(false);
    expect(resPlannedExcluded.metcon.executionState).toBe('none');

    // METCON avviato in corso (started + activeTimerStartedAt) incluso senza classificare movimenti
    const startedMetconSession = makeSession({
      completed: false,
      metconLog: {
        title: 'Emom In Corso',
        type: 'emom',
        movements: metconMovements,
        roundsCompleted: 2,
        partialReps: 0,
        elapsedTimeSec: 120,
        sensations: '',
        executionStatus: 'started',
        activeTimerStartedAt: 1_797_271_300_000,
      },
    });
    const resStarted = analyzeMetconContext(
      { mode: 'executed', session: startedMetconSession },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resStarted.metcon.present).toBe(true);
    expect(resStarted.metcon.executionState).toBe('executed');
    expect(resStarted.metcon.executionStatus).toBe('started');
    expect(resStarted.metcon.semanticClassificationStatus).toBe('legacy_missing');
  });

  it('E — Planned: analizza WorkoutRoutine senza trasformare i target in lavoro eseguito', () => {
    const mondayRoutine = DEFAULT_WEEKLY_ROUTINES.find(r => r.dayKey === 'lun')!;
    const fridayRoutine = DEFAULT_WEEKLY_ROUTINES.find(r => r.dayKey === 'ven')!;

    const mondayAnalysis = analyzeMetconContext(
      { mode: 'planned', routine: mondayRoutine, context: { playedVolleyballFriday: false } },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(mondayAnalysis.identity.mode).toBe('planned');
    expect(mondayAnalysis.identity.sourceKind).toBe('workout_routine');
    expect(mondayAnalysis.exercises).toHaveLength(6); // 3 superserie * 2
    expect(mondayAnalysis.observableVolume.setsPlanned).toBe(24);
    expect(mondayAnalysis.observableVolume.setsCompleted).toBeNull();
    expect(mondayAnalysis.observableVolume.loadByUnit.kgTonnage).toBeNull();
    expect(mondayAnalysis.metcon.present).toBe(true);
    expect(mondayAnalysis.metcon.executionState).toBe('planned');
    expect(mondayAnalysis.metcon.plannedMovements).toHaveLength(3);
    expect(mondayAnalysis.explanation).toContain('Contesto pianificato');
    expect(mondayAnalysis.explanation).not.toContain('Contesto eseguito');

    const fridayAnalysis = analyzeMetconContext(
      { mode: 'planned', routine: fridayRoutine },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(fridayAnalysis.cardio.activities).toHaveLength(1);
    expect(fridayAnalysis.cardio.activities[0]).toMatchObject({
      status: 'planned',
      sourceKind: 'routine_cardio',
      equipment: 'vogatore',
      targetDurationMin: 30,
      actualDurationMin: null,
      actualCaloriesKcal: null,
    });
  });

  it('F — Provenienza, isolamento runtime, nessuna mutazione dell’input e indipendenza da stato globale', () => {
    const mondayRoutine = deepFreeze(
      JSON.parse(JSON.stringify(DEFAULT_WEEKLY_ROUTINES[0])) as WorkoutRoutine
    );
    const frozenSession = deepFreeze(
      makeSession({
        exerciseLogs: [
          {
            variantId: 'back_squat',
            variantName: 'Back squat',
            isFondamentale: true,
            sets: [
              { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            ],
          },
        ],
      })
    );
    const frozenVariants = deepFreeze(
      JSON.parse(JSON.stringify(INITIAL_EXERCISE_VARIANTS)) as ExerciseVariant[]
    );
    const frozenContext = deepFreeze({
      playedVolleyballFriday: true,
      availableEquipment: ['kettlebell', 'sbarra'] as MetconEquipmentToken[],
      availableEnvironment: [] as MetconEnvironmentRequirement[],
    });

    // Chiamate con oggetti completamente congelati -> nessuna mutazione possibile
    const execOk = analyzeMetconContext(
      { mode: 'executed', session: frozenSession, context: frozenContext },
      frozenVariants
    );
    const planOk = analyzeMetconContext(
      { mode: 'planned', routine: mondayRoutine, context: frozenContext },
      frozenVariants
    );
    expect(execOk.identity.mode).toBe('executed');
    expect(planOk.identity.mode).toBe('planned');

    // Guardie runtime contro scambio accidentale tra routine e session log
    const wrongExecuted = analyzeMetconContext(
      { mode: 'executed', session: mondayRoutine as unknown as WorkoutSessionLog },
      frozenVariants
    );
    expect(wrongExecuted.identity.sourceKind).toBe('invalid_source');
    expect(wrongExecuted.identity.completeness).toBe('incomplete');
    expect(wrongExecuted.exercises).toEqual([]);
    expect(wrongExecuted.dataQuality.warnings[0].code).toBe('invalid_or_missing_executed_source');

    const wrongPlanned = analyzeMetconContext(
      { mode: 'planned', routine: frozenSession as unknown as WorkoutRoutine },
      frozenVariants
    );
    expect(wrongPlanned.identity.sourceKind).toBe('invalid_source');
    expect(wrongPlanned.identity.completeness).toBe('incomplete');
    expect(wrongPlanned.exercises).toEqual([]);
    expect(wrongPlanned.dataQuality.warnings[0].code).toBe('invalid_or_missing_planned_source');
  });

  it('G — Qualità dei dati: zero esplicito distinto da null/mancante e spiegazione fedele', () => {
    const sessionZeroVsMissing = makeSession({
      exerciseLogs: [
        {
          variantId: 'trazioni_sbarra',
          variantName: 'Trazioni alla sbarra',
          isFondamentale: true,
          sets: [
            // 0 kg esplicito (corpo libero) con 6 ripetizioni
            { setNumber: 1, targetWeight: 0, actualWeight: 0, targetReps: 6, actualReps: 6, completed: true },
          ],
        },
        {
          variantId: 'panca_piana',
          variantName: 'Panca piana bilanciere',
          isFondamentale: true,
          sets: [
            // Dati effettivi null -> NON devono diventare 0
            { setNumber: 1, targetWeight: 80, actualWeight: null, targetReps: 5, actualReps: null, completed: true },
          ],
        },
      ],
    });

    const res = analyzeMetconContext(
      { mode: 'executed', session: sessionZeroVsMissing },
      INITIAL_EXERCISE_VARIANTS
    );

    const pullups = res.exercises.find(e => e.variantId === 'trazioni_sbarra')!;
    expect(pullups.maxLoad).toBe(0);
    expect(pullups.tonnage).toBe(0);
    expect(pullups.totalReps).toBe(6);
    expect(pullups.hasMissingQuantitativeData).toBe(false);

    const bench = res.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(bench.maxLoad).toBeNull();
    expect(bench.tonnage).toBeNull();
    expect(bench.totalReps).toBeNull();
    expect(bench.hasMissingQuantitativeData).toBe(true);

    expect(res.dataQuality.missingQuantitativeDataCount).toBe(1);
    expect(res.dataQuality.isSourceComplete).toBe(false);
    expect(res.identity.completeness).toBe('partial');
    expect(res.explanation).toContain('dati quantitativi incompleti');
  });

  it('H — Regressione: catalogo M.1, helper M.1 e generatore attuale restano intatti', () => {
    expect(INITIAL_EXERCISE_VARIANTS).toHaveLength(101);
    const squat = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'back_squat')!;
    expect(isVariantMetconClassified(squat)).toBe(true);
    expect(isVariantMetconAutoEligible(squat)).toBe(false);
    expect(normalizeVariantMetconMetadata(squat).primaryPattern).toBe('squat');

    const generated = generateRandomMetcon({
      durationMin: 10,
      preferredType: 'amrap',
      functionalCount: 2,
      cardioCount: 1,
      inventory: createMetconInventoryFromPreset('full_gym')
    });
    expect(generated.type).toBe('amrap');
    expect(generated.allMovements).toHaveLength(3);
  });

  it('I — M.2.1 Test 1: Priorità pair.targetRounds su primary/secondary.targetSets con fallback robusto', () => {
    const routineWithRoundsMismatch: WorkoutRoutine = {
      id: 'routine_test_rounds_priority',
      title: 'Routine Test Rounds Priority',
      dayLabel: 'Lunedì',
      dayKey: 'lun',
      orderCode: 'A1',
      subtitle: '',
      description: '',
      superSets: [
        {
          id: 'pair_1',
          code: 'A1',
          title: 'Pair A1',
          targetRounds: 3,
          restBetweenRoundsSec: 90,
          primary: {
            variantId: 'back_squat',
            label: 'Back squat',
            targetSets: 4, // Valore stantio/disallineato
            targetReps: '5',
            targetRepsNum: 5,
            type: 'fondamentale',
          },
          secondary: {
            variantId: 'push_press_manubri',
            label: 'Push press manubri',
            targetSets: 4, // Valore stantio/disallineato
            targetReps: '15',
            targetRepsNum: 15,
            type: 'metabolico',
          },
        },
      ],
    };

    const res = analyzeMetconContext(
      { mode: 'planned', routine: routineWithRoundsMismatch },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.exercises).toHaveLength(2);
    expect(res.exercises[0].setsPlanned).toBe(3);
    expect(res.exercises[1].setsPlanned).toBe(3);
    expect(res.observableVolume.setsPlanned).toBe(6);

    // Caso di fallback: targetRounds assente o non valido (0, NaN, negativo)
    const routineFallback: WorkoutRoutine = {
      ...routineWithRoundsMismatch,
      id: 'routine_test_fallback',
      superSets: [
        {
          ...routineWithRoundsMismatch.superSets[0],
          targetRounds: 0, // Non valido -> fallback a primary.targetSets e secondary.targetSets
          primary: {
            ...routineWithRoundsMismatch.superSets[0].primary,
            targetSets: 4,
          },
          secondary: {
            ...routineWithRoundsMismatch.superSets[0].secondary,
            targetSets: 5,
          },
        },
      ],
    };

    const resFallback = analyzeMetconContext(
      { mode: 'planned', routine: routineFallback },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(resFallback.exercises[0].setsPlanned).toBe(4);
    expect(resFallback.exercises[1].setsPlanned).toBe(5);
    expect(resFallback.observableVolume.setsPlanned).toBe(9);
  });

  it('J — M.2.1 Test 2: Planned metri e calorie non generano hasMissingQuantitativeData per limite strutturale del modello', () => {
    // dball_carry (metri), tapis_salita_camminata (calorie), plank_isometrico (secondi), panca_piana (kg)
    const routineMetrics: WorkoutRoutine = {
      id: 'routine_test_metrics',
      title: 'Routine Test Metri Calorie',
      dayLabel: 'Martedì',
      dayKey: 'mar',
      orderCode: 'A1 - A2',
      subtitle: '',
      description: '',
      superSets: [
        {
          id: 'pair_metri_cal',
          code: 'A1',
          title: 'Metri e Calorie',
          targetRounds: 3,
          restBetweenRoundsSec: 90,
          primary: {
            variantId: 'dball_carry',
            label: 'D-Ball Carry',
            targetSets: 3,
            targetReps: '40 m',
            targetRepsNum: 1,
            type: 'fondamentale',
          },
          secondary: {
            variantId: 'tapis_salita_camminata',
            label: 'Tapis Salita Camminata',
            targetSets: 3,
            targetReps: '10 cal',
            targetRepsNum: 1,
            type: 'metabolico',
          },
        },
        {
          id: 'pair_sec_kg',
          code: 'A2',
          title: 'Secondi e Kg',
          targetRounds: 3,
          restBetweenRoundsSec: 90,
          primary: {
            variantId: 'panca_piana',
            label: 'Panca piana',
            targetSets: 3,
            targetReps: '5',
            targetRepsNum: 5,
            type: 'fondamentale',
          },
          secondary: {
            variantId: 'plank_isometrico',
            label: 'Plank',
            targetSets: 3,
            targetReps: '60',
            targetRepsNum: 60,
            type: 'metabolico',
          },
        },
      ],
    };

    const res = analyzeMetconContext(
      { mode: 'planned', routine: routineMetrics },
      INITIAL_EXERCISE_VARIANTS
    );

    const dball = res.exercises.find(e => e.variantId === 'dball_carry')!;
    expect(dball.unit).toBe('metri');
    expect(dball.hasMissingQuantitativeData).toBe(false);
    expect(dball.totalMeters).toBeNull();
    expect(dball.totalReps).toBeNull();

    const tapis = res.exercises.find(e => e.variantId === 'tapis_salita_camminata')!;
    expect(tapis.unit).toBe('calorie');
    expect(tapis.hasMissingQuantitativeData).toBe(false);
    expect(tapis.totalCalories).toBeNull();
    expect(tapis.totalReps).toBeNull();

    const plank = res.exercises.find(e => e.variantId === 'plank_isometrico')!;
    expect(plank.unit).toBe('secondi');
    expect(plank.hasMissingQuantitativeData).toBe(false);
    expect(plank.totalSeconds).toBe(180); // 3 * 60

    const panca = res.exercises.find(e => e.variantId === 'panca_piana')!;
    expect(panca.unit).toBe('kg');
    expect(panca.hasMissingQuantitativeData).toBe(false);
    expect(panca.totalReps).toBe(15); // 3 * 5

    expect(res.observableVolume.secondsPlanned).toBe(180);
    expect(res.observableVolume.plannedRepsByUnit.kg).toBe(15);
    expect(res.dataQuality.missingQuantitativeDataCount).toBe(0);
    expect(res.dataQuality.isSourceComplete).toBe(true);
    expect(res.identity.completeness).toBe('complete');
  });

  it('K — M.2.1 Test 3: Cardio skipped esclude sempre anche in presenza di cardioLiveState con metriche residue', () => {
    const sessionSkippedWithLive = makeSession({
      cardioLog: {
        equipment: 'air_bike',
        durationMin: 15,
        caloriesKcal: 150,
        sensations: '',
        executionStatus: 'skipped',
      },
      cardioLiveState: {
        status: 'running',
        equipment: 'air_bike',
        mode: 'steady',
        targetDurationSec: 900,
        elapsedSec: 320,
        caloriesKcal: 55,
      },
    });

    const res = analyzeMetconContext(
      { mode: 'executed', session: sessionSkippedWithLive },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.cardio.activities).toEqual([]);
    expect(res.cardio.excludedPlannedOrSkippedCount).toBe(1);
  });

  it('L — M.2.1 Test 4: Cardio completed finalizzato prevale su cardioLiveState residuo running/paused', () => {
    const sessionCompletedWithLiveResidual = makeSession({
      completed: true,
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 25,
        distanceMeters: 5500,
        caloriesKcal: 260,
        sensations: 'Ottimo passo',
        executionStatus: 'completed',
      },
      cardioLiveState: {
        status: 'running', // Stato residuo non finalizzato
        equipment: 'air_bike',
        mode: 'steady',
        targetDurationSec: 1500,
        elapsedSec: 600,
        caloriesKcal: 90,
      },
    });

    const res = analyzeMetconContext(
      { mode: 'executed', session: sessionCompletedWithLiveResidual },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.cardio.activities).toHaveLength(1);
    expect(res.cardio.activities[0]).toMatchObject({
      status: 'completed',
      statusSource: 'explicit',
      sourceKind: 'session_cardio_log',
      equipment: 'vogatore',
      actualDurationMin: 25,
      actualDurationSec: 1500,
      actualDistanceMeters: 5500,
      actualCaloriesKcal: 260,
    });
  });

  it('M — M.2.1 Test 5: Cardio legacy privo di durata genera hasIncompleteMetrics e warning incomplete_cardio_metrics', () => {
    const sessionLegacyIncomplete = makeSession({
      completed: true,
      cardioLog: {
        equipment: 'vogatore',
        caloriesKcal: 180, // Metrica positiva presente
        durationMin: 0, // Nessuna durata valida
        sensations: '',
      },
    });

    const res = analyzeMetconContext(
      { mode: 'executed', session: sessionLegacyIncomplete },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.cardio.activities).toHaveLength(1);
    const act = res.cardio.activities[0];
    expect(act.status).toBe('completed');
    expect(act.statusSource).toBe('legacy_fallback');
    expect(act.actualDurationMin).toBeNull();
    expect(act.actualDurationSec).toBeNull();
    expect(act.actualCaloriesKcal).toBe(180);
    expect(act.hasIncompleteMetrics).toBe(true);

    expect(res.dataQuality.legacyCardioWithoutStatus).toBe(true);
    expect(res.dataQuality.isSourceComplete).toBe(false);
    expect(
      res.dataQuality.warnings.some(w => w.code === 'incomplete_cardio_metrics')
    ).toBe(true);
    expect(
      res.dataQuality.warnings.some(w => w.code === 'legacy_cardio_without_execution_status')
    ).toBe(true);
  });

  it('N — M.2.1 Test 6: Validazione timestamp METCON (0, negativo, NaN vs positivo) ed esclusione assoluta di skipped', () => {
    // 1. activeTimerStartedAt = 0 con planned -> escluso
    const metconZero = makeSession({
      metconLog: {
        title: 'Timer Zero',
        type: 'amrap',
        movements: [],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned',
        activeTimerStartedAt: 0,
      },
    });
    const resZero = analyzeMetconContext(
      { mode: 'executed', session: metconZero },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resZero.metcon.present).toBe(false);

    // 2. activeTimerStartedAt negativo con planned -> escluso
    const metconNeg = makeSession({
      metconLog: {
        title: 'Timer Negativo',
        type: 'amrap',
        movements: [],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned',
        activeTimerStartedAt: -500,
      },
    });
    const resNeg = analyzeMetconContext(
      { mode: 'executed', session: metconNeg },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resNeg.metcon.present).toBe(false);

    // 3. activeTimerStartedAt = NaN con planned -> escluso
    const metconNaN = makeSession({
      metconLog: {
        title: 'Timer NaN',
        type: 'amrap',
        movements: [],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned',
        activeTimerStartedAt: NaN,
      },
    });
    const resNaN = analyzeMetconContext(
      { mode: 'executed', session: metconNaN },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resNaN.metcon.present).toBe(false);

    // 4. activeTimerStartedAt positivo finito con planned -> incluso come started
    const metconValid = makeSession({
      metconLog: {
        title: 'Timer Valido',
        type: 'amrap',
        movements: [],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        executionStatus: 'planned',
        activeTimerStartedAt: 1_797_271_300_000,
      },
    });
    const resValid = analyzeMetconContext(
      { mode: 'executed', session: metconValid },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resValid.metcon.present).toBe(true);
    expect(resValid.metcon.executionStatus).toBe('started');

    // 5. executionStatus = 'skipped' con timestamp valido, rounds completati e tempo trascorso -> rigorosamente escluso
    const metconSkippedResidual = makeSession({
      metconLog: {
        title: 'Metcon Skipped con Residui',
        type: 'amrap',
        movements: [{ variantId: 'back_squat', name: 'Back squat', repsOrDist: '10' }],
        roundsCompleted: 5,
        partialReps: 3,
        elapsedTimeSec: 420,
        finishedBeforeCap: true,
        sensations: '',
        executionStatus: 'skipped',
        activeTimerStartedAt: 1_797_271_300_000,
      },
    });
    const resSkippedResidual = analyzeMetconContext(
      { mode: 'executed', session: metconSkippedResidual },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resSkippedResidual.metcon.present).toBe(false);
    expect(resSkippedResidual.metcon.executionState).toBe('none');
  });

  it('O — M.3.1: Classificazione S1-R in executed e planned usa solo lo snapshot storico senza fallback su catalogo', () => {
    const historicalSnapshot: ResolvedMetconMovementSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      originalName: 'Back squat (storico)',
      category: 'fondamentale',
      equipment: 'bilanciere',
      primaryMuscleGroup: 'gambe',
      primaryPattern: 'squat',
      secondaryPatterns: ['core_stability'],
      secondaryMuscles: ['glutei', 'core'],
      jointImpact: 'high',
      lumbarLoad: 'high',
      axialLoad: 'high',
      technicalComplexity: 'intermediate',
      eligibility: 'conditional',
      isBodyweight: false,
      isCardio: false,
    };

    const mutatedCatalog: ExerciseVariant[] = [
      {
        id: 'back_squat',
        name: 'Back squat cambiato nel catalogo',
        parentPattern: 'push',
        category: 'cardio',
        muscleGroup: 'braccia',
        equipment: 'vogatore',
        defaultUnit: 'calorie',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
        primaryPattern: 'cyclic_cardio',
      },
    ];

    const executedSession = makeSession({
      completed: true,
      metconLog: {
        title: 'AMRAP S1-R',
        type: 'amrap',
        movements: [
          {
            variantId: 'back_squat',
            name: 'Back squat (storico)',
            repsOrDist: '10 rip',
            semanticSnapshot: historicalSnapshot,
          },
        ],
        roundsCompleted: 4,
        partialReps: 0,
        elapsedTimeSec: 480,
        sensations: '',
        executionStatus: 'completed',
      },
    });

    const resExecuted = analyzeMetconContext(
      { mode: 'executed', session: executedSession },
      mutatedCatalog
    );

    expect(resExecuted.metcon.present).toBe(true);
    expect(resExecuted.metcon.semanticClassificationStatus).toBe('classified');
    expect(resExecuted.metcon.classificationSummary).toEqual({
      total: 1,
      resolvedCount: 1,
      unresolvedCount: 0,
      legacyMissingCount: 0,
      invalidCount: 0,
    });
    expect(resExecuted.metcon.plannedMovements).toEqual([]);
    expect(resExecuted.metcon.movements).toHaveLength(1);
    expect(resExecuted.metcon.movements[0]).toMatchObject({
      name: 'Back squat (storico)',
      variantId: 'back_squat',
      snapshotStatus: 'resolved',
      snapshotCategory: 'S1-R',
      semantics: historicalSnapshot,
    });
    expect(resExecuted.metcon.movements[0].semantics?.equipment).toBe('bilanciere');
    expect(resExecuted.metcon.movements[0].semantics?.primaryPattern).toBe('squat');
    expect(resExecuted.dataQuality.unclassifiedMetconPresent).toBe(false);
    expect(resExecuted.dataQuality.isSourceComplete).toBe(true);
    expect(resExecuted.explanation).toContain('movimenti classificati S1-R');

    const plannedRoutine: WorkoutRoutine = {
      id: 'routine_s1r',
      title: 'Scheda S1-R',
      dayLabel: 'Giovedì',
      dayKey: 'gio',
      orderCode: 'A1',
      subtitle: '',
      description: '',
      superSets: [],
      metcon: {
        id: 'mc_s1r',
        title: 'AMRAP Pianificato S1-R',
        type: 'amrap',
        durationSec: 600,
        instructions: 'Ritmo costante',
        movements: [
          {
            variantId: 'back_squat',
            name: 'Back squat (storico)',
            repsOrDist: '10 rip',
            semanticSnapshot: historicalSnapshot,
          },
        ],
      },
    };

    const resPlanned = analyzeMetconContext(
      { mode: 'planned', routine: plannedRoutine },
      []
    );
    expect(resPlanned.metcon.semanticClassificationStatus).toBe('classified');
    expect(resPlanned.metcon.plannedMovements).toHaveLength(1);
    expect(resPlanned.metcon.movements[0].snapshotCategory).toBe('S1-R');
    expect(resPlanned.metcon.movements[0].semantics).toEqual(historicalSnapshot);
    expect(resPlanned.dataQuality.unclassifiedMetconPresent).toBe(false);
    expect(resPlanned.dataQuality.isSourceComplete).toBe(true);
  });

  it('P — M.3.1: Classificazione S1-U e S2 senza alcuna inferenza sul catalogo', () => {
    const sessionS1U = makeSession({
      completed: true,
      metconLog: {
        title: 'AMRAP S1-U',
        type: 'amrap',
        movements: [
          {
            variantId: 'push_up',
            name: 'Push-up a terra',
            repsOrDist: '12 rip',
            semanticSnapshot: {
              formulaVersion: 1,
              variantResolved: false,
              originalVariantId: 'push_up',
              originalName: 'Push-up rinominato',
            },
          },
        ],
        roundsCompleted: 5,
        partialReps: 0,
        elapsedTimeSec: 600,
        sensations: '',
        executionStatus: 'completed',
      },
    });

    const resU = analyzeMetconContext(
      { mode: 'executed', session: sessionS1U },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resU.metcon.semanticClassificationStatus).toBe('unresolved');
    expect(resU.metcon.classificationSummary).toEqual({
      total: 1,
      resolvedCount: 0,
      unresolvedCount: 1,
      legacyMissingCount: 0,
      invalidCount: 0,
    });
    expect(resU.metcon.movements[0]).toMatchObject({
      snapshotStatus: 'unresolved',
      snapshotCategory: 'S1-U',
      semantics: null,
    });
    expect(resU.dataQuality.unclassifiedMetconPresent).toBe(true);
    expect(resU.dataQuality.isSourceComplete).toBe(false);
    expect(resU.dataQuality.warnings.some(w => w.code === 'metcon_unresolved_snapshot')).toBe(true);

    const legacyItem: MetconMovementItem = {
      variantId: 'air_squat',
      name: 'Air squat',
      repsOrDist: '15 rip',
    };
    const sessionS2 = makeSession({
      completed: true,
      metconLog: {
        title: 'AMRAP S2 Legacy',
        type: 'amrap',
        movements: [legacyItem],
        roundsCompleted: 4,
        partialReps: 0,
        elapsedTimeSec: 480,
        sensations: '',
        executionStatus: 'completed',
      },
    });

    const resS2 = analyzeMetconContext(
      { mode: 'executed', session: sessionS2 },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(resS2.metcon.semanticClassificationStatus).toBe('legacy_missing');
    expect(resS2.metcon.movements[0].snapshotCategory).toBe('S2');
    expect(resS2.metcon.movements[0].semantics).toBeNull();
    expect(legacyItem.semanticSnapshot).toBeUndefined();
    expect(resS2.dataQuality.warnings.some(w => w.code === 'metcon_invalid_snapshot')).toBe(false);
    expect(resS2.dataQuality.warnings.some(w => w.code === 'metcon_legacy_missing_snapshot')).toBe(true);
  });

  it('Q — M.3.1: Snapshot S3 malformato non interrompe analisi di esercizi e cardio e segnala errore', () => {
    const corruptedMovement = {
      variantId: 'back_squat',
      name: 'Movimento Corrotto',
      repsOrDist: '10 rip',
      semanticSnapshot: {
        formulaVersion: 99,
        variantResolved: true,
        category: 'categoria_inventata',
      },
    } as unknown as MetconMovementItem;

    const sessionWithS3 = makeSession({
      completed: true,
      exerciseLogs: [
        {
          variantId: 'panca_piana',
          variantName: 'Panca piana bilanciere',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 80, actualWeight: 80, targetReps: 5, actualReps: 5, completed: true },
          ],
        },
      ],
      cardioLog: {
        equipment: 'vogatore',
        durationMin: 15,
        sensations: '',
        executionStatus: 'completed',
      },
      metconLog: {
        title: 'Metcon S3',
        type: 'amrap',
        movements: [corruptedMovement],
        roundsCompleted: 3,
        partialReps: 0,
        elapsedTimeSec: 360,
        sensations: '',
        executionStatus: 'completed',
      },
    });

    const res = analyzeMetconContext(
      { mode: 'executed', session: sessionWithS3 },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.exercises).toHaveLength(1);
    expect(res.observableVolume.loadByUnit.kgTonnage).toBe(400);
    expect(res.cardio.activities).toHaveLength(1);
    expect(res.metcon.semanticClassificationStatus).toBe('invalid');
    expect(res.metcon.classificationSummary).toEqual({
      total: 1,
      resolvedCount: 0,
      unresolvedCount: 0,
      legacyMissingCount: 0,
      invalidCount: 1,
    });
    expect(res.metcon.movements[0].snapshotStatus).toBe('invalid');
    expect(res.metcon.movements[0].snapshotCategory).toBe('S3');
    expect(res.metcon.movements[0].semantics).toBeNull();
    expect(res.metcon.movements[0].snapshotError).toBeTruthy();
    expect(res.dataQuality.unclassifiedMetconPresent).toBe(true);
    expect(res.dataQuality.isSourceComplete).toBe(false);
    expect(res.dataQuality.warnings.some(w => w.code === 'metcon_invalid_snapshot')).toBe(true);
  });

  it('R — M.3.1: Classificazione mista (S1-R + S1-U + S2 + S3) produce stato partial e tutti i warning coerenti', () => {
    const resolvedSnap: ResolvedMetconMovementSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'air_bike',
      originalName: 'Air bike',
      category: 'cardio',
      equipment: 'air_bike',
      primaryMuscleGroup: 'full',
      primaryPattern: 'cyclic_cardio',
      isBodyweight: false,
      isCardio: true,
    };

    const mixedMovements = [
      {
        variantId: 'air_bike',
        name: 'Air bike',
        repsOrDist: '12 cal',
        semanticSnapshot: resolvedSnap,
      },
      {
        name: 'Custom rinominato',
        repsOrDist: '10 rip',
        semanticSnapshot: {
          formulaVersion: 1,
          variantResolved: false,
          originalVariantId: 'push_up',
          originalName: 'Custom rinominato',
        },
      },
      {
        name: 'Legacy senza snapshot',
        repsOrDist: '15 rip',
      },
      {
        name: 'Corrotto S3',
        repsOrDist: '8 rip',
        semanticSnapshot: {
          formulaVersion: 1,
          variantResolved: false,
          category: 'fondamentale',
        },
      },
    ] as unknown as MetconMovementItem[];

    const mixedSession = makeSession({
      completed: true,
      metconLog: {
        title: 'Metcon Misto',
        type: 'amrap',
        movements: mixedMovements,
        roundsCompleted: 4,
        partialReps: 0,
        elapsedTimeSec: 480,
        sensations: '',
        executionStatus: 'completed',
      },
    });

    const res = analyzeMetconContext(
      { mode: 'executed', session: mixedSession },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.metcon.semanticClassificationStatus).toBe('partial');
    expect(res.metcon.classificationSummary).toEqual({
      total: 4,
      resolvedCount: 1,
      unresolvedCount: 1,
      legacyMissingCount: 1,
      invalidCount: 1,
    });
    expect(res.metcon.movements.map(m => m.snapshotCategory)).toEqual([
      'S1-R',
      'S1-U',
      'S2',
      'S3',
    ]);
    expect(res.dataQuality.unclassifiedMetconPresent).toBe(true);
    expect(res.dataQuality.isSourceComplete).toBe(false);
    expect(res.dataQuality.warnings.map(w => w.code)).toEqual(
      expect.arrayContaining([
        'metcon_unresolved_snapshot',
        'metcon_legacy_missing_snapshot',
        'metcon_invalid_snapshot',
      ])
    );
  });

  it('S — M.3.2.4: Conserva tutti i 15 token attrezzatura C.2 e i 4 token ambientali', () => {
    const res = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          availableEquipment: [...METCON_EQUIPMENT_TOKENS],
          availableEnvironment: [...METCON_ENVIRONMENT_REQUIREMENTS],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.equipment.availabilityState).toBe('specified');
    expect(res.equipment.declaredAvailable).toEqual([...METCON_EQUIPMENT_TOKENS]);
    expect(res.equipment.environmentAvailable).toEqual([...METCON_ENVIRONMENT_REQUIREMENTS]);
    expect(res.dataQuality.warnings).toEqual([]);
    expect(res.dataQuality.isSourceComplete).toBe(true);
    expect(res.explanation).toContain('Attrezzatura dichiarata disponibile:');
    expect(res.explanation).toContain('curved_treadmill');
    expect(res.explanation).toContain('Requisiti ambientali dichiarati disponibili:');
    expect(res.explanation).toContain('linear_space');
  });

  it('T — M.3.2.4: Esclude e segnala valori legacy non METCON e token sconosciuti senza rendere incompleta l’analisi', () => {
    const session = makeSession({
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back squat',
          isFondamentale: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
          ],
        },
      ],
      cardioLog: {
        equipment: 'corda',
        durationMin: 10,
        sensations: '',
        executionStatus: 'completed',
      },
    });

    const res = analyzeMetconContext(
      {
        mode: 'executed',
        session,
        context: {
          availableEquipment: [
            'corda',
            'corpo libero',
            'cavi',
            'panca',
            'attrezzo_fantasma',
          ] as unknown as MetconEquipmentToken[],
          availableEnvironment: [
            'wall_support',
            'soffitto_basso',
          ] as unknown as MetconEnvironmentRequirement[],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(res.equipment.availabilityState).toBe('specified');
    expect(res.equipment.declaredAvailable).toEqual(['corda']);
    expect(res.equipment.environmentAvailable).toEqual(['wall_support']);
    // usedInContext resta EquipmentType[] (cardio 'corda' escluso in quanto non presente in EquipmentType)
    expect(res.equipment.usedInContext).toEqual(['bilanciere']);
    expect(res.dataQuality.isSourceComplete).toBe(true);
    expect(res.identity.completeness).toBe('complete');
    expect(res.dataQuality.warnings.map(w => w.code)).toEqual(
      expect.arrayContaining([
        'invalid_inventory_equipment_token',
        'invalid_inventory_environment_token',
      ])
    );
  });

  it('U — M.3.2.4: Input diretto incompleto resta unspecified senza convertire il campo omesso in []', () => {
    const onlyEquipment = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          availableEquipment: ['manubri'],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(onlyEquipment.equipment.availabilityState).toBe('unspecified');
    expect(onlyEquipment.equipment.declaredAvailable).toBeNull();
    expect(onlyEquipment.equipment.environmentAvailable).toBeNull();
    expect(onlyEquipment.equipment.presetId).toBeNull();
    expect(onlyEquipment.equipment.isCustomized).toBe(false);
    expect(onlyEquipment.dataQuality.isSourceComplete).toBe(true);
    expect(
      onlyEquipment.dataQuality.warnings.some(
        w => w.code === 'incomplete_direct_inventory_declaration'
      )
    ).toBe(true);

    const onlyEnvironment = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          availableEnvironment: [],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(onlyEnvironment.equipment.availabilityState).toBe('unspecified');
    expect(onlyEnvironment.equipment.declaredAvailable).toBeNull();
    expect(onlyEnvironment.equipment.environmentAvailable).toBeNull();
    expect(
      onlyEnvironment.dataQuality.warnings.some(
        w => w.code === 'incomplete_direct_inventory_declaration'
      )
    ).toBe(true);
  });

  it('V — M.3.2.4: Precedenza di inventory strutturato, propagazione preset/isCustomized, conflitto e determinismo spiegazione', () => {
    // 1. Preset personalizzato con campi diretti discordanti -> prevale inventory + warning conflitto
    const baseHome = createMetconInventoryFromPreset('home_gym_essential', 1000);
    const customizedHome = customizeMetconInventory(
      baseHome,
      { availableEquipment: ['manubri', 'kettlebell', 'anelli'] },
      2000
    );

    const conflictRes = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          inventory: customizedHome,
          availableEquipment: ['bilanciere'],
          availableEnvironment: ['linear_space'],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );

    expect(conflictRes.equipment.availabilityState).toBe('specified');
    expect(conflictRes.equipment.declaredAvailable).toEqual([
      'manubri',
      'kettlebell',
      'anelli',
    ]);
    expect(conflictRes.equipment.environmentAvailable).toEqual([]);
    expect(conflictRes.equipment.presetId).toBe('home_gym_essential');
    expect(conflictRes.equipment.isCustomized).toBe(true);
    expect(conflictRes.dataQuality.isSourceComplete).toBe(true);
    expect(
      conflictRes.dataQuality.warnings.some(
        w => w.code === 'inventory_direct_input_conflict'
      )
    ).toBe(true);
    expect(conflictRes.explanation).toContain(
      'Requisiti ambientali dichiarati: nessun requisito speciale dichiarato.'
    );
    expect(conflictRes.explanation).toContain(
      'Profilo inventario: preset home_gym_essential personalizzato.'
    );

    // 2. Inventory unspecified + campi diretti discordanti -> resta unspecified + warning conflitto
    const unspecifiedConflict = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          inventory: createUnspecifiedMetconInventory(),
          availableEquipment: [],
          availableEnvironment: [],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(unspecifiedConflict.equipment.availabilityState).toBe('unspecified');
    expect(unspecifiedConflict.equipment.declaredAvailable).toBeNull();
    expect(unspecifiedConflict.equipment.environmentAvailable).toBeNull();
    expect(unspecifiedConflict.equipment.presetId).toBeNull();
    expect(unspecifiedConflict.equipment.isCustomized).toBe(false);
    expect(
      unspecifiedConflict.dataQuality.warnings.some(
        w => w.code === 'inventory_direct_input_conflict'
      )
    ).toBe(true);
    expect(unspecifiedConflict.explanation).toBe(
      'Contesto standalone: nessuna seduta o scheda precedente fornita.'
    );

    // 3. Preset ufficiale non personalizzato -> spiegazione deterministica coerente e ripetibile
    const presetRes1 = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          inventory: createMetconInventoryFromPreset('bodyweight_only', 3000),
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const presetRes2 = analyzeMetconContext(
      {
        mode: 'standalone',
        context: {
          inventory: createMetconInventoryFromPreset('bodyweight_only', 3000),
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(presetRes1).toEqual(presetRes2);
    expect(presetRes1.equipment.presetId).toBe('bodyweight_only');
    expect(presetRes1.equipment.isCustomized).toBe(false);
    expect(presetRes1.explanation).toContain(
      'Attrezzatura dichiarata disponibile: nessun attrezzo selezionato.'
    );
    expect(presetRes1.explanation).toContain(
      'Requisiti ambientali dichiarati: nessun requisito speciale dichiarato.'
    );
    expect(presetRes1.explanation).toContain('Profilo inventario: preset bodyweight_only.');
  });
});



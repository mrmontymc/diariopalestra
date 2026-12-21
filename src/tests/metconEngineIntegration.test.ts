import { afterEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import type {
  ConditioningProfileId,
  MetconIntensityLevel,
} from '../types/metconEngine';
import type {
  ExerciseVariant,
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog,
} from '../types/workout';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import {
  generateRandomMetcon,
  METCON_GENERATOR_RULES_VERSION,
  METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS,
  toMetconConfig,
  toMetconResultLog,
  validateGeneratedMetcon,
} from '../utils/metconGenerator';
import * as metconScorer from '../utils/metconCompositionScorer';
import * as metconValidation from '../utils/metconValidation';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { buildMetconMovementSemanticSnapshot } from '../utils/metconSemanticSnapshot';

function makeExecutedSession(overrides?: Partial<WorkoutSessionLog>): WorkoutSessionLog {
  return {
    id: 'sess_int_1',
    routineId: 'routine_custom',
    routineTitle: 'Seduta Forza Lower + Squat',
    date: '2026-12-20',
    startTime: Date.now() - 1800_000,
    durationSec: 1800,
    completed: false,
    totalActualRestSec: 120,
    averageRestSec: 120,
    restPeriods: [],
    exerciseLogs: [
      {
        variantId: 'back_squat',
        variantName: 'Back Squat Bilanciere',
        isFondamentale: true,
        isStandalone: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 110,
            actualWeight: 110,
            targetReps: 5,
            actualReps: 5,
            completed: true,
          },
          {
            setNumber: 2,
            targetWeight: 110,
            actualWeight: 110,
            targetReps: 5,
            actualReps: 5,
            completed: true,
          },
          {
            setNumber: 3,
            targetWeight: 110,
            actualWeight: 110,
            targetReps: 5,
            actualReps: 5,
            completed: true,
          },
        ],
      },
      {
        variantId: 'bulgarian_split_squat',
        variantName: 'Bulgarian Split Squat',
        isFondamentale: false,
        isStandalone: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 20,
            actualWeight: 20,
            targetReps: 10,
            actualReps: 10,
            completed: true,
          },
        ],
      },
    ],
    ...overrides,
  };
}

function makePlannedRoutine(): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine_int_1',
    title: 'Scheda Test Integrazione',
    superSets: base.superSets.map(s => ({
      ...s,
      primary: { ...s.primary },
      secondary: { ...s.secondary },
    })),
    standaloneExercises: base.standaloneExercises ? [...base.standaloneExercises] : [],
  };
}

describe('M.3.2.9.3.3 — End-to-End METCON Engine Integration Tests', () => {
  const fullGym = createMetconInventoryFromPreset('full_gym');
  const homeGym = createMetconInventoryFromPreset('home_gym_essential');
  const bodyweightOnly = createMetconInventoryFromPreset('bodyweight_only');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. standalone mode across all 3 inventory presets produces complete, rule-version 2.0.0 validated METCONs', () => {
    for (const [label, inventory] of [
      ['full_gym', fullGym],
      ['home_gym_essential', homeGym],
      ['bodyweight_only', bodyweightOnly],
    ] as const) {
      const ctx = analyzeMetconContext(
        { mode: 'standalone', context: { inventory } },
        INITIAL_EXERCISE_VARIANTS
      );
      const gen = generateRandomMetcon({
        mode: 'standalone',
        contextAnalysis: ctx,
        inventory,
        durationMin: 12,
        seed: `preset_${label}_v2`,
      });

      expect(gen.status).toBe('complete');
      expect(gen.generationMetadata?.rulesVersion).toBe(METCON_GENERATOR_RULES_VERSION);
      expect(METCON_GENERATOR_RULES_VERSION).toBe('2.0.0');
      expect(['amrap', 'for_time', 'emom']).toContain(gen.type);
      expect(gen.selectionDiagnostics?.paretoFrontierCount).toBeGreaterThanOrEqual(1);
      expect(
        validateGeneratedMetcon(gen, {
          sourceVariants: INITIAL_EXERCISE_VARIANTS,
          hardFilterContext: { inventory, contextAnalysis: ctx, format: gen.type },
        }).ok
      ).toBe(true);
      expect(() => toMetconConfig(gen)).not.toThrow();
      expect(() => toMetconResultLog(gen)).not.toThrow();
    }
  });

  it('2. conditioning profiles shape output accurately without ever emitting tabata or rounds_cap', () => {
    const profiles: readonly ConditioningProfileId[] = [
      'aerobic_endurance',
      'metabolic_threshold',
      'strength_endurance',
      'power_sprint',
      'low_impact_aerobic',
    ];
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    for (const profileId of profiles) {
      const gen = generateRandomMetcon({
        mode: 'standalone',
        profileId,
        contextAnalysis: ctx,
        inventory: fullGym,
        preferredType: 'random',
        durationMin: 12,
        seed: `profile_check_${profileId}`,
      });

      expect(gen.status).toBe('complete');
      expect(gen.profileId).toBe(profileId);
      expect(['amrap', 'for_time', 'emom']).toContain(gen.type);

      if (profileId === 'low_impact_aerobic') {
        // Low impact profile guarantees no high-impact movements when alternatives exist
        for (const m of gen.allMovements) {
          const v = INITIAL_EXERCISE_VARIANTS.find(x => x.id === m.variantId);
          expect(v?.metconMetadata?.jointImpact).not.toBe('high');
        }
      }
      if (profileId === 'aerobic_endurance') {
        expect(gen.selectionDiagnostics?.effectiveCardioPolicy).toBe('prefer_if_available');
        expect(gen.cardioMovement).toBeDefined();
      }
      if (profileId === 'strength_endurance') {
        expect(gen.selectionDiagnostics?.effectiveCardioPolicy).toBe('optional');
      }
    }

    // Explicit cardioPolicy override supersedes profile default
    const forcedNoCardio = generateRandomMetcon({
      mode: 'standalone',
      profileId: 'aerobic_endurance',
      cardioPolicy: 'prohibited',
      contextAnalysis: ctx,
      inventory: fullGym,
      durationMin: 12,
      seed: 'override_cardio_off',
    });
    expect(forcedNoCardio.status).toBe('complete');
    expect(forcedNoCardio.cardioMovement).toBeUndefined();
    expect(forcedNoCardio.selectionDiagnostics?.effectiveCardioPolicy).toBe('prohibited');
  });

  it('3. executed mode avoids repeating prior S1-R METCON movements and accounts for prior executed cardio', () => {
    const priorMetcon: MetconResultLog = {
      title: 'Prior WOD',
      type: 'amrap',
      roundsCompleted: 4,
      partialReps: 5,
      elapsedTimeSec: 600,
      sensations: '',
      movements: [
        {
          variantId: 'vogatore_metcon',
          name: 'Vogatore (Row)',
          repsOrDist: '250m',
          semanticSnapshot: buildMetconMovementSemanticSnapshot({
            variantId: 'vogatore_metcon',
            name: 'Vogatore (Row)',
            variants: INITIAL_EXERCISE_VARIANTS,
          }),
        },
        {
          variantId: 'kb_swing',
          name: 'Kettlebell Swing',
          repsOrDist: '15 rip',
          semanticSnapshot: buildMetconMovementSemanticSnapshot({
            variantId: 'kb_swing',
            name: 'Kettlebell Swing',
            variants: INITIAL_EXERCISE_VARIANTS,
          }),
        },
      ],
    };

    expect(priorMetcon.movements[0].semanticSnapshot?.variantResolved).toBe(true);
    expect(priorMetcon.movements[1].semanticSnapshot?.variantResolved).toBe(true);

    const session = makeExecutedSession({
      cardioLog: {
        equipment: 'vogatore',
        mode: 'steady',
        executionStatus: 'completed',
        durationMin: 10,
        distanceMeters: 2100,
        caloriesKcal: 120,
        sensations: 'Buon ritmo',
      },
      metconLog: priorMetcon,
    });

    const ctx = analyzeMetconContext(
      { mode: 'executed', session, context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );
    const gen = generateRandomMetcon({
      mode: 'executed',
      profileId: 'aerobic_endurance',
      contextAnalysis: ctx,
      inventory: fullGym,
      durationMin: 10,
      seed: 'exec_synergy_seed',
    });

    expect(gen.status).toBe('complete');
    expect(gen.selectionDiagnostics?.hadPriorContextCardio).toBe(true);
    // Repeated S1-R movements from priorMetcon are penalized/avoided when rich fullGym pool is available
    const generatedIds = new Set(gen.allMovements.map(m => m.variantId));
    expect(generatedIds.has('kb_swing')).toBe(false);
  });

  it('4. planned mode uses planned context safely, while mode_mismatch degrades gracefully without leakage', () => {
    const routine = makePlannedRoutine();
    const plannedCtx = analyzeMetconContext(
      { mode: 'planned', routine, context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    const plannedGen = generateRandomMetcon({
      mode: 'planned',
      contextAnalysis: plannedCtx,
      inventory: fullGym,
      durationMin: 12,
      seed: 'planned_seed',
    });
    expect(plannedGen.status).toBe('complete');

    // Pass planned contextAnalysis under executed mode -> mode_mismatch must not crash or leak context
    const mismatchGen = generateRandomMetcon({
      mode: 'executed',
      contextAnalysis: plannedCtx,
      inventory: fullGym,
      durationMin: 12,
      seed: 'mismatch_seed',
    });
    expect(mismatchGen.status).toBe('complete');
  });

  it('5. legacy S2/S3 snapshots and missing quantitative metrics degrade cleanly without throwing or null->0 coercion', () => {
    const incompleteSession = makeExecutedSession({
      exerciseLogs: [
        {
          variantId: 'missing_custom_xyz',
          variantName: 'Custom Sconosciuto',
          isFondamentale: false,
          isStandalone: true,
          sets: [],
        },
      ],
      metconLog: {
        title: 'Legacy WOD',
        type: 'for_time',
        roundsCompleted: 3,
        partialReps: 0,
        elapsedTimeSec: 500,
        sensations: '',
        movements: [
          {
            variantId: undefined,
            name: 'Burpees Legacy',
            repsOrDist: '15 rip',
          },
        ],
      },
    });

    const ctx = analyzeMetconContext(
      { mode: 'executed', session: incompleteSession, context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    const gen = generateRandomMetcon({
      mode: 'executed',
      contextAnalysis: ctx,
      inventory: fullGym,
      durationMin: 12,
      seed: 'legacy_incomplete_seed',
    });
    expect(gen.status).toBe('complete');
  });

  it('6. intensity levels modulate volume/reps and for_time rounds within valid catalog prescription bounds', () => {
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    const intensities: readonly MetconIntensityLevel[] = ['controlled', 'challenging', 'peak'];
    const outputs = intensities.map(intensity =>
      generateRandomMetcon({
        mode: 'standalone',
        intensity,
        contextAnalysis: ctx,
        inventory: fullGym,
        preferredType: 'for_time',
        durationMin: 12,
        seed: 'intensity_fixed_seed',
      })
    );

    for (let i = 0; i < outputs.length; i++) {
      const gen = outputs[i];
      expect(gen.status).toBe('complete');
      expect(gen.intensity).toBe(intensities[i]);
      expect(
        validateGeneratedMetcon(gen, {
          sourceVariants: INITIAL_EXERCISE_VARIANTS,
          hardFilterContext: { inventory: fullGym, contextAnalysis: ctx, format: gen.type },
        }).ok
      ).toBe(true);
    }

    // for_time rounds at duration 12 (base=4): controlled=3, challenging=4, peak=5
    expect(outputs[0].targetRounds).toBe(3);
    expect(outputs[1].targetRounds).toBe(4);
    expect(outputs[2].targetRounds).toBe(5);

    // Legacy aliases map cleanly
    const legacyBeast = generateRandomMetcon({
      mode: 'standalone',
      intensity: 'beast',
      contextAnalysis: ctx,
      inventory: fullGym,
      preferredType: 'for_time',
      durationMin: 12,
      seed: 'intensity_fixed_seed',
    });
    expect(legacyBeast.intensity).toBe('peak');
    expect(legacyBeast.targetRounds).toBe(5);
  });

  it('7. hard constraints: declaredLimitations (no_high_impact vs non-impact), userLevel cap, and excludedRedundancyGroups', () => {
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    const noImpactGen = generateRandomMetcon({
      mode: 'standalone',
      contextAnalysis: ctx,
      inventory: fullGym,
      declaredLimitations: ['no_high_impact'],
      durationMin: 12,
      seed: 'lim_no_high_impact',
    });
    expect(noImpactGen.status).toBe('complete');
    for (const m of noImpactGen.allMovements) {
      const v = INITIAL_EXERCISE_VARIANTS.find(x => x.id === m.variantId);
      expect(v?.metconMetadata?.jointImpact).not.toBe('high');
    }

    // Non-high-impact limitation does not falsely trip high-impact validator check
    const wristLimGen = generateRandomMetcon({
      mode: 'standalone',
      contextAnalysis: ctx,
      inventory: fullGym,
      declaredLimitations: ['wrist_discomfort'],
      durationMin: 12,
      seed: 'lim_wrist_only',
    });
    expect(wristLimGen.status).toBe('complete');

    // Non-advanced user excludes technical_skill_required / advanced variants
    const beginnerGen = generateRandomMetcon({
      mode: 'standalone',
      contextAnalysis: ctx,
      inventory: fullGym,
      userLevel: 'beginner',
      durationMin: 12,
      seed: 'beginner_cap',
    });
    expect(beginnerGen.status).toBe('complete');
    for (const m of beginnerGen.allMovements) {
      const v = INITIAL_EXERCISE_VARIANTS.find(x => x.id === m.variantId);
      expect(v?.metconMetadata?.technicalComplexity).toBe('beginner');
    }

    // Excluded redundancy groups normalized case-insensitively
    const exclGroupGen = generateRandomMetcon({
      mode: 'standalone',
      contextAnalysis: ctx,
      inventory: fullGym,
      excludedRedundancyGroups: ['  ERG_ROW  '],
      durationMin: 12,
      seed: 'excl_rg_case',
    });
    expect(exclGroupGen.status).toBe('complete');
    for (const m of exclGroupGen.allMovements) {
      const v = INITIAL_EXERCISE_VARIANTS.find(x => x.id === m.variantId);
      expect((v?.metconMetadata?.redundancyGroup ?? '').toLowerCase()).not.toBe('erg_row');
    }
  });

  it('8. EMOM exact timing & invalid_options rejection (including tabata/rounds_cap & impossible EMOM params)', () => {
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    // Unsupported formats explicitly rejected as invalid_options
    for (const badFormat of ['tabata', 'rounds_cap'] as const) {
      const rejected = generateRandomMetcon({
        mode: 'standalone',
        preferredType: badFormat as unknown as 'amrap',
        contextAnalysis: ctx,
        inventory: fullGym,
        seed: `bad_fmt_${badFormat}`,
      });
      expect(rejected.status).toBe('invalid_options');
    }

    // Valid exact EMOM alternating_station
    const emomAlt = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'emom',
      emomMode: 'alternating_station',
      emomIntervalSec: 60,
      functionalCount: 3,
      cardioPolicy: 'prohibited',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'emom_alt_ok',
    });
    expect(emomAlt.status).toBe('complete');
    expect(emomAlt.emomMode).toBe('alternating_station');
    expect(emomAlt.emomIntervalSec).toBe(60);
    expect(emomAlt.emomTotalIntervals).toBe(12);
    expect(emomAlt.targetRounds).toBe(4);

    // Impossible EMOM duration/interval combination (e.g., 10 min with 90s interval = 600/90 non-integer)
    const impossibleEmom = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'emom',
      emomMode: 'alternating_station',
      emomIntervalSec: 90,
      functionalCount: 3,
      cardioPolicy: 'prohibited',
      durationMin: 10,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'emom_impossible',
    });
    expect(impossibleEmom.status).toBe('invalid_options');
  });

  it('9. blocked inventory states fail closed before selection', () => {
    const unspecified = generateRandomMetcon({
      mode: 'standalone',
      seed: 'inv_unspec',
    });
    expect(unspecified.status).toBe('inventory_unspecified');

    const invalidInv = generateRandomMetcon({
      mode: 'standalone',
      inventory: {
        availabilityState: 'specified',
        presetId: 'custom',
        isCustomized: true,
        updatedAt: Date.now(),
        availableEquipment: ['not_a_token' as unknown as 'manubri'],
        availableEnvironment: ['linear_space'],
      },
      seed: 'inv_invalid',
    });
    expect(invalidInv.status).toBe('inventory_invalid');
  });

  it('10. strict input-variant-order invariance and seed reproducibility on real catalog', () => {
    const reversedCatalog: ExerciseVariant[] = [...INITIAL_EXERCISE_VARIANTS].reverse();
    const ctxForward = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );
    const ctxReversed = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      reversedCatalog
    );

    const g1 = generateRandomMetcon({
      mode: 'standalone',
      profileId: 'metabolic_threshold',
      contextAnalysis: ctxForward,
      inventory: fullGym,
      variants: INITIAL_EXERCISE_VARIANTS,
      preferredType: 'amrap',
      durationMin: 12,
      seed: 'invariance_seed_99',
    });
    const g2 = generateRandomMetcon({
      mode: 'standalone',
      profileId: 'metabolic_threshold',
      contextAnalysis: ctxReversed,
      inventory: fullGym,
      variants: reversedCatalog,
      preferredType: 'amrap',
      durationMin: 12,
      seed: 'invariance_seed_99',
    });

    expect(g1.status).toBe('complete');
    expect(g2.status).toBe('complete');
    expect(g1.allMovements.map(m => m.variantId)).toEqual(
      g2.allMovements.map(m => m.variantId)
    );
    expect(g1.allMovements.map(m => m.repsOrDist)).toEqual(
      g2.allMovements.map(m => m.repsOrDist)
    );
    expect(g1.spaceDiagnostics).toBeDefined();
    expect(g1.spaceDiagnostics?.maxTuplesBudget).toBe(2400);
    expect(g1.spaceDiagnostics?.boundedFunctionalPoolCount).toBeLessThanOrEqual(18);
    expect(g1.spaceDiagnostics?.boundedCardioPoolCount).toBeLessThanOrEqual(4);
  });

  it('11. M.3.2.9.3.4: tries subsequent ordered candidate in same format when first candidate fails validateGeneratedMetcon', () => {
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    const baseline = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'validation_fallback_same_fmt',
    });
    expect(baseline.status).toBe('complete');
    const firstWinnerKey = baseline.allMovements.map(m => m.variantId).sort().join('|');

    const realValidate = metconValidation.validateGeneratedMetcon;
    const validateSpy = vi
      .spyOn(metconValidation, 'validateGeneratedMetcon')
      .mockImplementation((candidate, valCtx) => {
        const key = candidate.allMovements.map(m => m.variantId).sort().join('|');
        if (key === firstWinnerKey) {
          return { ok: false, errors: ['Scarto controllato della prima composizione nel test.'] };
        }
        return realValidate(candidate, valCtx);
      });

    const fallbackWin = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'validation_fallback_same_fmt',
    });
    const fallbackWinRepeat = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'validation_fallback_same_fmt',
    });

    expect(validateSpy).toHaveBeenCalled();
    expect(fallbackWin.status).toBe('complete');
    expect(fallbackWin.type).toBe('amrap');
    expect(fallbackWin.selectionDiagnostics?.rejectedByValidationCount).toBe(1);
    expect(fallbackWin.selectionDiagnostics?.validationAttempts).toBeLessThanOrEqual(
      METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
    );
    expect(fallbackWin.selectionDiagnostics?.validationAttempts).toBeGreaterThanOrEqual(2);
    expect(fallbackWin.selectionDiagnostics?.validationBudgetExhausted).toBe(false);
    expect(fallbackWin.fallbackDiagnostics?.appliedLevel).toBe('none');
    expect(fallbackWin.allMovements.map(m => m.variantId).sort().join('|')).not.toBe(
      firstWinnerKey
    );
    expect(fallbackWinRepeat.allMovements.map(m => m.variantId)).toEqual(
      fallbackWin.allMovements.map(m => m.variantId)
    );
  });

  it('12. M.3.2.9.3.4: stops coherently at bounded validation budget when all candidates fail validation', () => {
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    vi.spyOn(metconValidation, 'validateGeneratedMetcon').mockReturnValue({
      ok: false,
      errors: ['Errore strutturale simulato su tutte le composizioni.'],
    });

    const failed = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'all_validation_fail_budget',
    });

    expect(failed.status).toBe('insufficient_candidates');
    expect(failed.allMovements).toEqual([]);
    expect(failed.selectionDiagnostics?.validationAttempts).toBe(
      METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
    );
    expect(failed.selectionDiagnostics?.rejectedByValidationCount).toBe(
      METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
    );
    expect(failed.selectionDiagnostics?.validationBudgetExhausted).toBe(true);
    expect(failed.fallbackDiagnostics?.attemptedLevels).toEqual([]);
    expect(failed.fallbackDiagnostics?.exhaustedAllPermittedLevels).toBe(false);
    expect(failed.error).toContain(String(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS));
  });

  it('13. M.3.2.9.3.5: enforces D-06 2-level sequential fallback and auditable fallbackDiagnostics', () => {
    const twoOnlyCatalog = INITIAL_EXERCISE_VARIANTS.filter(
      v =>
        v.id === 'air_squat' ||
        v.id === 'sit_up' ||
        v.id === 'floor_press_manubri' // conditional ('specific_formats_only', allowedFormats includes 'amrap')
    ).map(v => ({
      ...v,
      metconMetadata: {
        ...v.metconMetadata!,
        redundancyGroup: undefined,
      },
    }));

    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      twoOnlyCatalog
    );

    // 1. Nominal success -> appliedLevel === 'none'
    const nominal = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_nominal_full',
    });
    expect(nominal.status).toBe('complete');
    expect(nominal.fallbackDiagnostics?.appliedLevel).toBe('none');
    expect(nominal.fallbackDiagnostics?.attemptedLevels).toEqual([]);
    expect(nominal.fallbackDiagnostics?.countReduced).toBe(false);
    expect(nominal.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);
    expect(nominal.fallbackDiagnostics?.hardConstraintsPreserved).toBe(true);

    // 2. Explicit functionalCount: 3 with allowConditional: false -> L1 & L2 skipped -> insufficient_candidates
    const strictThree = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      functionalCount: 3,
      allowConditional: false,
      durationMin: 12,
      variants: twoOnlyCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_strict_three_no_cond',
    });
    expect(strictThree.status).toBe('insufficient_candidates');
    expect(strictThree.fallbackDiagnostics?.appliedLevel).toBe('none');
    expect(strictThree.fallbackDiagnostics?.skippedLevels).toContain('level_1_count_reduction');
    expect(strictThree.fallbackDiagnostics?.skippedLevels).toContain(
      'level_2_conditional_admission'
    );
    expect(strictThree.fallbackDiagnostics?.exhaustedAllPermittedLevels).toBe(true);
    expect(strictThree.fallbackDiagnostics?.hardConstraintsPreserved).toBe(true);

    // 3. Explicit allowConditional: false with functionalCount undefined -> L1 applies (3 -> 2), L2 never bypassed
    const reducedToTwoNoCond = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      allowConditional: false,
      durationMin: 12,
      variants: twoOnlyCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_reduce_two_no_cond',
    });
    expect(reducedToTwoNoCond.status).toBe('complete');
    expect(reducedToTwoNoCond.functionalMovements).toHaveLength(2);
    expect(
      reducedToTwoNoCond.allMovements.some(m => m.variantId === 'floor_press_manubri')
    ).toBe(false);
    expect(reducedToTwoNoCond.fallbackDiagnostics?.appliedLevel).toBe(
      'level_1_count_reduction'
    );
    expect(reducedToTwoNoCond.fallbackDiagnostics?.countReduced).toBe(true);
    expect(reducedToTwoNoCond.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(false);
    expect(reducedToTwoNoCond.fallbackDiagnostics?.hardConstraintsPreserved).toBe(true);

    // 4. Explicit functionalCount: 3 with allowConditional: undefined -> L1 skipped, L2 admits conditional
    const escalateCondCount3 = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      functionalCount: 3,
      durationMin: 12,
      variants: twoOnlyCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_escalate_cond_count3',
    });
    expect(escalateCondCount3.status).toBe('complete');
    expect(escalateCondCount3.functionalMovements).toHaveLength(3);
    expect(
      escalateCondCount3.allMovements.some(m => m.variantId === 'floor_press_manubri')
    ).toBe(true);
    expect(escalateCondCount3.fallbackDiagnostics?.appliedLevel).toBe(
      'level_2_conditional_admission'
    );
    expect(escalateCondCount3.fallbackDiagnostics?.skippedLevels).toContain(
      'level_1_count_reduction'
    );
    expect(escalateCondCount3.fallbackDiagnostics?.conditionalAdmittedByFallback).toBe(true);
    expect(escalateCondCount3.fallbackDiagnostics?.countReduced).toBe(false);
    expect(escalateCondCount3.fallbackDiagnostics?.hardConstraintsPreserved).toBe(true);

    // 5. Determinism of fallbackDiagnostics
    const escalateRepeat = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      functionalCount: 3,
      durationMin: 12,
      variants: twoOnlyCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_escalate_cond_count3',
    });
    expect(escalateRepeat.fallbackDiagnostics).toEqual(
      escalateCondCount3.fallbackDiagnostics
    );
  });

  it('14. M.3.2.9.3.5: DA-03 validates compositions BEFORE ranking and excludes invalid tuples from Pareto selection', () => {
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );
    const smallCatalog = INITIAL_EXERCISE_VARIANTS.filter(v =>
      ['air_squat', 'sit_up', 'burpee_standard', 'push_up'].includes(v.id)
    ).map(v => ({
      ...v,
      metconMetadata: {
        ...v.metconMetadata!,
        redundancyGroup: undefined,
      },
    }));

    const callOrder: string[] = [];
    const realValidate = metconValidation.validateGeneratedMetcon;
    const realScore = metconScorer.scoreComposition;
    const validateSpy = vi
      .spyOn(metconValidation, 'validateGeneratedMetcon')
      .mockImplementation((cand, vCtx) => {
        callOrder.push('validate');
        return realValidate(cand, vCtx);
      });
    const scoreSpy = vi
      .spyOn(metconScorer, 'scoreComposition')
      .mockImplementation(params => {
        callOrder.push('score');
        return realScore(params);
      });

    const resA = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      functionalCount: 2,
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'da03_order_check_seed',
    });
    const callOrderA = [...callOrder];
    callOrder.length = 0;

    const resB = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      functionalCount: 2,
      durationMin: 12,
      variants: [...smallCatalog].reverse(),
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'da03_order_check_seed',
    });
    const callOrderB = [...callOrder];

    expect(resA.status).toBe('complete');
    expect(validateSpy).toHaveBeenCalled();
    expect(scoreSpy).toHaveBeenCalled();

    // ALL validate calls must precede ALL score calls within each run (strict DA-03 ordering!)
    expect(callOrderA.lastIndexOf('validate')).toBeGreaterThanOrEqual(0);
    expect(callOrderA.indexOf('score')).toBeGreaterThan(callOrderA.lastIndexOf('validate'));
    expect(callOrderB.lastIndexOf('validate')).toBeGreaterThanOrEqual(0);
    expect(callOrderB.indexOf('score')).toBeGreaterThan(callOrderB.lastIndexOf('validate'));

    // Every scored tuple was validated; selector evaluated only validated entries
    expect(resA.selectionDiagnostics?.evaluatedCount).toBe(
      (resA.selectionDiagnostics?.validationAttempts ?? 0) -
        (resA.selectionDiagnostics?.rejectedByValidationCount ?? 0)
    );
    // Input-permutation invariance
    expect(resA.allMovements.map(m => m.variantId)).toEqual(
      resB.allMovements.map(m => m.variantId)
    );

    // When only 1 tuple is invalidated out of the validated window, scoreComposition is NEVER called on it
    const invalidKey = resA.allMovements.map(m => m.variantId).sort().join('|');
    scoreSpy.mockClear();
    const scoredKeys: string[] = [];
    scoreSpy.mockImplementation(params => {
      const k = [
        ...params.tuple.functionals.map(f => f.variantId),
        ...(params.tuple.cardio ? [params.tuple.cardio.variantId] : []),
      ]
        .sort()
        .join('|');
      scoredKeys.push(k);
      return realScore(params);
    });
    validateSpy.mockImplementation((cand, vCtx) => {
      const k = cand.allMovements.map(m => m.variantId).sort().join('|');
      if (k === invalidKey) {
        return { ok: false, errors: ['Scarto DA-03 controllato.'] };
      }
      return realValidate(cand, vCtx);
    });

    const afterInvalid = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      functionalCount: 2,
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'da03_order_check_seed',
    });

    expect(afterInvalid.status).toBe('complete');
    expect(afterInvalid.allMovements.map(m => m.variantId).sort().join('|')).not.toBe(
      invalidKey
    );
    expect(scoredKeys).not.toContain(invalidKey);
    expect(afterInvalid.selectionDiagnostics?.rejectedByValidationCount).toBe(1);
    expect(afterInvalid.selectionDiagnostics?.evaluatedCount).toBe(scoredKeys.length);
  });

  it('15. M.3.2.9.3.6: enforces global 64-attempt validation budget across random multi-format generation and skips remaining formats on exhaustion', () => {
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );

    const validateSpy = vi
      .spyOn(metconValidation, 'validateGeneratedMetcon')
      .mockReturnValue({
        ok: false,
        errors: ['Fallimento globale controllato su tutti i formati.'],
      });

    // preferredType: 'random' produces 3 candidate formats; global budget MUST still cap at 64 total calls!
    const resA = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'random',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'global_budget_random_all_fail',
    });
    const callsA = validateSpy.mock.calls.length;

    validateSpy.mockClear();
    const resB = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'random',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'global_budget_random_all_fail',
    });
    const callsB = validateSpy.mock.calls.length;

    expect(callsA).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(callsB).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(resA.status).toBe('insufficient_candidates');
    expect(resA.allMovements).toEqual([]);
    expect(resA.error).toContain(String(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS));

    const diagA = resA.selectionDiagnostics!;
    expect(diagA.validationAttempts).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(diagA.maxValidationAttempts).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(diagA.remainingValidationAttempts).toBe(0);
    expect(diagA.rejectedByValidationCount).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(diagA.validationBudgetExhausted).toBe(true);
    expect(diagA.attemptedFormats).toHaveLength(1);
    expect(diagA.skippedFormatsDueToBudget).toHaveLength(2);
    expect(diagA.validationAttemptsByFormat?.[diagA.attemptedFormats![0]]).toBe(
      METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
    );

    // Determinism across repeated runs with identical seed
    expect(resB.selectionDiagnostics?.validationAttempts).toBe(diagA.validationAttempts);
    expect(resB.selectionDiagnostics?.attemptedFormats).toEqual(diagA.attemptedFormats);
    expect(resB.selectionDiagnostics?.skippedFormatsDueToBudget).toEqual(
      diagA.skippedFormatsDueToBudget
    );
    expect(resB.selectionDiagnostics?.validationAttemptsByFormat).toEqual(
      diagA.validationAttemptsByFormat
    );
  });

  it('16. M.3.2.9.3.6: shares budget across format transitions without resetting counter and counts each validation exactly once', () => {
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );
    // Probe format order deterministically for this seed when first format fails all validations
    const realValidate = metconValidation.validateGeneratedMetcon;
    const calledFormats: string[] = [];

    const firstProbeSpy = vi
      .spyOn(metconValidation, 'validateGeneratedMetcon')
      .mockImplementation((cand, vCtx) => {
        if (calledFormats.length === 0) {
          calledFormats.push(cand.type);
        }
        return { ok: false, errors: ['Scarto'] };
      });
    generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'random',
      durationMin: 12,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'global_budget_partial_cross_format',
    });
    const firstFmt = calledFormats[0];
    expect(firstFmt).toBeDefined();
    firstProbeSpy.mockReset();

    // Now use a small catalog where firstFmt fails ONLY N < 64 times across all its attempts,
    // forcing transition to the second format with remaining budget = 64 - N.
    const smallCatalog = INITIAL_EXERCISE_VARIANTS.filter(v =>
      ['air_squat', 'sit_up', 'box_step_up', 'push_up', 'rowing_machine'].includes(v.id)
    ).map(v => ({
      ...v,
      metconMetadata: {
        ...v.metconMetadata!,
        redundancyGroup: undefined,
      },
    }));

    const callsByFormat: Record<string, number> = {};
    let totalCalls = 0;
    const spy = vi
      .spyOn(metconValidation, 'validateGeneratedMetcon')
      .mockImplementation((cand, vCtx) => {
        totalCalls++;
        callsByFormat[cand.type] = (callsByFormat[cand.type] ?? 0) + 1;
        if (cand.type === firstFmt) {
          return { ok: false, errors: [`Scarto controllato per formato ${firstFmt}.`] };
        }
        return realValidate(cand, vCtx);
      });

    const result = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'random',
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'global_budget_partial_cross_format',
    });

    const diag = result.selectionDiagnostics!;
    expect(result.status).toBe('complete');
    expect(result.type).not.toBe(firstFmt);
    expect(totalCalls).toBeLessThanOrEqual(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(spy).toHaveBeenCalledTimes(totalCalls);
    // Exact 1:1 accounting: NO double counting and NO counter reset across formats
    expect(diag.validationAttempts).toBe(totalCalls);
    expect(diag.maxValidationAttempts).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(diag.remainingValidationAttempts).toBe(
      METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS - totalCalls
    );
    expect(diag.validationBudgetExhausted).toBe(false);
    expect(diag.attemptedFormats?.length).toBeGreaterThanOrEqual(2);
    expect(diag.attemptedFormats?.[0]).toBe(firstFmt);
    expect(diag.validationAttemptsByFormat).toEqual(callsByFormat);
    const sumByFormat = Object.values(diag.validationAttemptsByFormat ?? {}).reduce<number>(
      (acc, n) => acc + (n ?? 0),
      0
    );
    expect(sumByFormat).toBe(totalCalls);
    expect(diag.skippedFormatsDueToBudget).toEqual([]);
  });

  it('17. M.3.2.9.3.6: shares single budget across D-06 fallback levels (L0 -> L1 -> L2) without resetting counter', () => {
    const smallCatalog = INITIAL_EXERCISE_VARIANTS.filter(v =>
      ['air_squat', 'sit_up', 'push_up', 'floor_press_manubri'].includes(v.id)
    ).map(v => ({
      ...v,
      metconMetadata: {
        ...v.metconMetadata!,
        redundancyGroup: undefined,
      },
    }));

    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      smallCatalog
    );

    // Seed 'd06_l0l1l2_2' with explicit durationMin=12 selects nominalCount=3.
    // Reject every eligible-only tuple (both 3-move L0 and 2-move L1) so fallback escalates into L2 (with conditional).
    // Counter must accumulate cleanly across L0 (1 call) + L1 (3 calls) + L2 (4 calls incl. conditional) = 8 calls.
    const realValidate = metconValidation.validateGeneratedMetcon;
    const validateSpy = vi
      .spyOn(metconValidation, 'validateGeneratedMetcon')
      .mockImplementation((cand, vCtx) => {
        if (!cand.allMovements.some(m => m.variantId === 'floor_press_manubri')) {
          return { ok: false, errors: ['Scarto controllato L0/L1 per verificare condivisione budget.'] };
        }
        return realValidate(cand, vCtx);
      });

    const res = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_l0l1l2_2',
    });

    const diag = res.selectionDiagnostics!;
    expect(res.status).toBe('complete');
    expect(res.fallbackDiagnostics?.appliedLevel).toBe('level_2_conditional_admission');
    expect(res.fallbackDiagnostics?.attemptedLevels).toContain('level_1_count_reduction');
    expect(res.fallbackDiagnostics?.attemptedLevels).toContain('level_2_conditional_admission');
    // L0 (1 eligible 3-tuple rejected) + L1 (3 eligible 2-tuples rejected) + L2 (1 eligible rejected + 3 conditional valid) = 8
    expect(validateSpy.mock.calls.length).toBe(8);
    expect(diag.validationAttempts).toBe(8);
    expect(diag.rejectedByValidationCount).toBe(5);
    expect(diag.remainingValidationAttempts).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS - 8);
    expect(diag.validationBudgetExhausted).toBe(false);
    expect(diag.validationAttemptsByFormat?.amrap).toBe(8);
  });

  it('18. M.3.2.9.3.6: explicit format never exceeds 64 global validation attempts and reports remaining budget when finishing early', () => {
    const smallCatalog = INITIAL_EXERCISE_VARIANTS.filter(v =>
      ['air_squat', 'sit_up', 'push_up'].includes(v.id)
    ).map(v => ({
      ...v,
      metconMetadata: {
        ...v.metconMetadata!,
        redundancyGroup: undefined,
      },
    }));
    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      smallCatalog
    );
    const validateSpy = vi.spyOn(metconValidation, 'validateGeneratedMetcon');

    const res = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      functionalCount: 2,
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'global_budget_early_finish',
    });

    const diag = res.selectionDiagnostics!;
    expect(res.status).toBe('complete');
    expect(validateSpy.mock.calls.length).toBe(3); // C(3,2) = 3 tuples
    expect(diag.validationAttempts).toBe(3);
    expect(diag.maxValidationAttempts).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(diag.remainingValidationAttempts).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS - 3);
    expect(diag.validationBudgetExhausted).toBe(false);
    expect(diag.attemptedFormats).toEqual(['amrap']);
    expect(diag.skippedFormatsDueToBudget).toEqual([]);
    expect(diag.validationAttemptsByFormat).toEqual({ amrap: 3 });
  });

  it('19. M.3.2.9.3.7: stops immediately after L0, L1, L2 fail with zero Level 3 execution, zero redundant re-validation, and clean diagnostics', () => {
    const smallCatalog = INITIAL_EXERCISE_VARIANTS.filter(v =>
      ['air_squat', 'sit_up', 'push_up', 'floor_press_manubri'].includes(v.id)
    ).map(v => ({
      ...v,
      metconMetadata: {
        ...v.metconMetadata!,
        redundancyGroup: undefined,
      },
    }));

    const ctx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      smallCatalog
    );

    const validateSpy = vi
      .spyOn(metconValidation, 'validateGeneratedMetcon')
      .mockImplementation(() => ({
        ok: false,
        errors: ['Scarto controllato per verificare assenza di riesecuzione L3.'],
      }));

    // L0 (allowConditional=false, cnt=3): C(3,3)=1
    // L1 (allowConditional=false, cnt=2): C(3,2)=3
    // L2 (allowConditional=true, cnt=3 & cnt=2): C(4,3)=4 + C(4,2)=6 = 10
    // Total across all permitted levels with ZERO Level 3 re-validation: 1 + 3 + 10 = 14.
    const resA = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_l0l1l2_2',
    });
    const callsA = validateSpy.mock.calls.length;

    validateSpy.mockClear();
    const resB = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_l0l1l2_2',
    });
    const callsB = validateSpy.mock.calls.length;

    expect(resA.status).toBe('insufficient_candidates');
    expect(callsA).toBe(14);
    expect(callsB).toBe(14);

    const fbA = resA.fallbackDiagnostics!;
    expect(fbA.appliedLevel).toBe('none');
    expect(fbA.attemptedLevels).toEqual([
      'level_1_count_reduction',
      'level_2_conditional_admission',
    ]);
    expect(fbA.exhaustedAllPermittedLevels).toBe(true);
    expect(fbA.hardConstraintsPreserved).toBe(true);
    expect('softPreferencesRelaxed' in fbA).toBe(false);
    expect('relaxedSoftDimensions' in fbA).toBe(false);

    const selA = resA.selectionDiagnostics!;
    expect(selA.validationAttempts).toBe(14);
    expect(selA.rejectedByValidationCount).toBe(14);
    expect(selA.remainingValidationAttempts).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS - 14);
    expect(selA.validationBudgetExhausted).toBe(false);
    expect(selA.validationAttemptsByFormat).toEqual({ amrap: 14 });
    expect('softRelaxationMode' in selA).toBe(false);
    expect('relaxedSoftDimensions' in selA).toBe(false);

    // Determinism across repeated runs
    expect(resB.fallbackDiagnostics).toEqual(fbA);
    expect(resB.selectionDiagnostics).toEqual(selA);
  });
});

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
  buildCanonicalMetconValidationKey,
  createMetconValidationCache,
  generateRandomMetcon,
  METCON_GENERATOR_RULES_VERSION,
  METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS,
  toMetconConfig,
  toMetconResultLog,
  validateGeneratedMetcon,
  type GeneratedMetcon,
} from '../utils/metconGenerator';
import * as metconScorer from '../utils/metconCompositionScorer';
import * as metconValidation from '../utils/metconValidation';
import { adaptMetconCandidates } from '../utils/metconCandidateAdapter';
import { bridgeMetconContextAnalysis } from '../utils/metconContextBridge';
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

  it('1. standalone mode across all 3 inventory presets produces complete, rule-version 2.3.0 validated METCONs', () => {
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
      expect(METCON_GENERATOR_RULES_VERSION).toBe('2.3.0');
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
        // Low impact is a soft preference (not hard exclusion). Under adaptive 15-partition sampling within
        // the global 64-attempt budget, verify the dedicated (2, 1) partition where Pareto sees a full sample.
        const focusedLowImpact = generateRandomMetcon({
          mode: 'standalone',
          profileId,
          contextAnalysis: ctx,
          inventory: fullGym,
          preferredType: 'emom',
          functionalCount: 2,
          cardioCount: 1,
          durationMin: 12,
          seed: `profile_check_${profileId}`,
        });
        expect(focusedLowImpact.status).toBe('complete');
        for (const m of focusedLowImpact.allMovements) {
          const v = INITIAL_EXERCISE_VARIANTS.find(x => x.id === m.variantId);
          expect(v?.metconMetadata?.jointImpact).not.toBe('high');
        }
      }
      if (profileId === 'aerobic_endurance') {
        expect(gen.selectionDiagnostics?.effectiveCardioPolicy).toBe('prefer_if_available');
        expect(gen.cardioMovements?.length ?? 0).toBeGreaterThanOrEqual(1);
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
      seed: 'exec_synergy_seed_2',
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

  it('6. intensity levels modulate for_time rounds (3/4/5) while keeping per-movement prescriptions invariant within catalog bounds', () => {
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

    // Per-movement prescriptions stay identical across controlled/challenging/peak in for_time
    expect(outputs[0].allMovements.map(m => m.variantId)).toEqual(
      outputs[1].allMovements.map(m => m.variantId)
    );
    expect(outputs[1].allMovements.map(m => m.variantId)).toEqual(
      outputs[2].allMovements.map(m => m.variantId)
    );
    expect(outputs[0].allMovements.map(m => m.repsOrDist)).toEqual(
      outputs[1].allMovements.map(m => m.repsOrDist)
    );
    expect(outputs[1].allMovements.map(m => m.repsOrDist)).toEqual(
      outputs[2].allMovements.map(m => m.repsOrDist)
    );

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
    expect(g1.spaceDiagnostics?.boundedCardioPoolCount).toBeLessThanOrEqual(9);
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
    // L0 (1 eligible 3-tuple rejected) + L1 (3 eligible 2-tuples rejected) + L2 (3 conditional 3-tuples + 1 conditional 4-tuple valid; 1 eligible 3-tuple from L0 is a CACHE HIT) = 8 unique calls + 1 hit.
    expect(validateSpy.mock.calls.length).toBe(8);
    expect(diag.validationAttempts).toBe(8);
    expect(diag.validationUniqueInputs).toBe(8);
    expect(diag.validationCacheMisses).toBe(8);
    expect(diag.validationCacheHits).toBe(1);
    expect(diag.validationDuplicateInputsSkipped).toBe(1);
    expect(diag.rejectedByValidationCount).toBe(4);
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

    // L0 (allowConditional=false, cnt=3..6): C(3,3)=1 miss
    // L1 (allowConditional=false, cnt=2): C(3,2)=3 misses
    // L2 (allowConditional=true, cnt=3..6): 3 conditional 3-tuples + 1 conditional 4-tuple misses + 1 cache HIT (from L0)
    // L2 (allowConditional=true, cnt=2): 3 conditional misses + 3 cache HITS (from L1)
    // Total: 11 unique actual validations + 4 cache hits (zero Level 3 re-validation, zero redundant re-validation).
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
    expect(callsA).toBe(11);
    expect(callsB).toBe(11);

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
    expect(selA.validationAttempts).toBe(11);
    expect(selA.validationUniqueInputs).toBe(11);
    expect(selA.validationCacheMisses).toBe(11);
    expect(selA.validationCacheHits).toBe(4);
    expect(selA.validationDuplicateInputsSkipped).toBe(4);
    expect(selA.rejectedByValidationCount).toBe(11);
    expect(selA.remainingValidationAttempts).toBe(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS - 11);
    expect(selA.validationBudgetExhausted).toBe(false);
    expect(selA.validationAttemptsByFormat).toEqual({ amrap: 11 });
    expect('softRelaxationMode' in selA).toBe(false);
    expect('relaxedSoftDimensions' in selA).toBe(false);

    // Determinism across repeated runs
    expect(resB.fallbackDiagnostics).toEqual(fbA);
    expect(resB.selectionDiagnostics).toEqual(selA);
  });

  it('20. M.3.2.9.3.8 (Tests C/D/E/F/K): canonical validation key separates every semantically relevant difference and ignores purely descriptive fields', () => {
    const baseVariants = INITIAL_EXERCISE_VARIANTS.filter(v =>
      ['air_squat', 'push_up', 'rowing_machine', 'floor_press_manubri'].includes(v.id)
    );
    const makeMove = (
      variantId: string,
      name: string,
      overrides: Partial<GeneratedMetcon['allMovements'][number]> = {}
    ): GeneratedMetcon['allMovements'][number] => ({
      variantId,
      name,
      repsOrDist: '12 reps',
      prescriptionUnit: 'ripetizioni',
      repsNum: 12,
      weightKg: undefined,
      note: 'nota base',
      ...overrides,
    });
    const mA = makeMove('air_squat', 'Air Squat');
    const mB = makeMove('push_up', 'Push-Up');
    const mCardio = makeMove('rowing_machine', 'Remo', {
      repsOrDist: '15 cal',
      prescriptionUnit: 'calorie',
      repsNum: undefined,
      caloriesKcal: 15,
    });
    const mCond = makeMove('floor_press_manubri', 'Floor Press Manubri');

    const baseCandidate: GeneratedMetcon = {
      id: 'cand_1',
      title: 'AMRAP 12',
      type: 'amrap',
      durationMin: 12,
      timeCapSec: 720,
      functionalMovements: [mA, mB],
      allMovements: [mA, mB],
      instructions: 'Istruzioni A',
      status: 'complete',
      seed: 'seed_a',
      isSeedAutoGenerated: false,
      reasons: ['reason_a'],
    };

    const baseContext: metconValidation.MetconValidationContext = {
      requestedDurationMin: 12,
      expectedFormat: 'amrap',
      cardioPolicy: 'optional',
      hardFilterContext: {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: false,
        bodyweightOnly: false,
        userLevel: 'intermediate',
        excludeHighImpactPostFatigue: false,
        excludedRedundancyGroups: ['group_b', 'group_a'],
      },
      sourceVariants: baseVariants,
    };

    const keyBase = buildCanonicalMetconValidationKey(baseCandidate, baseContext);
    expect(keyBase).toBeTruthy();

    // Purely descriptive/diagnostic fields do NOT change canonical key
    const keyDescriptiveDiff = buildCanonicalMetconValidationKey(
      {
        ...baseCandidate,
        id: 'cand_999',
        title: 'TITOLO DIVERSO',
        instructions: 'Istruzioni completamente diverse',
        seed: 'seed_z',
        isSeedAutoGenerated: true,
        reasons: ['other_reason'],
        functionalMovements: [
          { ...mA, note: 'nota diversa', weightKg: 10 },
          { ...mB, note: undefined },
        ],
        allMovements: [
          { ...mA, note: 'nota diversa', weightKg: 10 },
          { ...mB, note: undefined },
        ],
      },
      {
        ...baseContext,
        hardFilterContext: {
          ...baseContext.hardFilterContext,
          // Equivalent set/order of excludedRedundancyGroups
          excludedRedundancyGroups: ['group_a', 'group_b', 'group_a'],
        },
      }
    );
    expect(keyDescriptiveDiff).toBe(keyBase);

    // Sound allowConditional invariance for eligible-only tuples
    const keyEligAllowTrue = buildCanonicalMetconValidationKey(baseCandidate, {
      ...baseContext,
      hardFilterContext: { ...baseContext.hardFilterContext, allowConditional: true },
    });
    expect(keyEligAllowTrue).toBe(keyBase);

    // Test C: different prescriptions / units / numeric fields -> distinct keys
    const mAReps15 = makeMove('air_squat', 'Air Squat', { repsOrDist: '15 reps', repsNum: 15 });
    expect(
      buildCanonicalMetconValidationKey(
        { ...baseCandidate, functionalMovements: [mAReps15, mB], allMovements: [mAReps15, mB] },
        baseContext
      )
    ).not.toBe(keyBase);

    const mAMeters = makeMove('air_squat', 'Air Squat', {
      repsOrDist: '12 m',
      prescriptionUnit: 'metri',
      repsNum: undefined,
      distanceMeters: 12,
    });
    expect(
      buildCanonicalMetconValidationKey(
        { ...baseCandidate, functionalMovements: [mAMeters, mB], allMovements: [mAMeters, mB] },
        baseContext
      )
    ).not.toBe(keyBase);

    // Test D: cardio vs no cardio -> distinct keys
    expect(
      buildCanonicalMetconValidationKey(
        {
          ...baseCandidate,
          cardioMovement: mCardio,
          allMovements: [mCardio, mA, mB],
        },
        baseContext
      )
    ).not.toBe(keyBase);

    // Test E: format differences (amrap vs for_time vs emom) -> distinct keys
    const keyForTime = buildCanonicalMetconValidationKey(
      { ...baseCandidate, type: 'for_time', targetRounds: 4 },
      { ...baseContext, expectedFormat: 'for_time', hardFilterContext: { ...baseContext.hardFilterContext, format: 'for_time' } }
    );
    const keyEmom60Alt = buildCanonicalMetconValidationKey(
      {
        ...baseCandidate,
        type: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 60,
        targetRounds: 6,
        emomTotalIntervals: 12,
      },
      {
        ...baseContext,
        expectedFormat: 'emom',
        expectedEmomMode: 'alternating_station',
        expectedEmomIntervalSec: 60,
        hardFilterContext: { ...baseContext.hardFilterContext, format: 'emom' },
      }
    );
    expect(keyForTime).not.toBe(keyBase);
    expect(keyEmom60Alt).not.toBe(keyBase);
    expect(keyEmom60Alt).not.toBe(keyForTime);

    // Test F: different EMOM parameters -> distinct keys
    const keyEmom90Alt = buildCanonicalMetconValidationKey(
      {
        ...baseCandidate,
        type: 'emom',
        emomMode: 'alternating_station',
        emomIntervalSec: 90,
        targetRounds: 4,
        emomTotalIntervals: 8,
      },
      {
        ...baseContext,
        expectedFormat: 'emom',
        expectedEmomMode: 'alternating_station',
        expectedEmomIntervalSec: 90,
        hardFilterContext: { ...baseContext.hardFilterContext, format: 'emom' },
      }
    );
    const keyEmom60All = buildCanonicalMetconValidationKey(
      {
        ...baseCandidate,
        type: 'emom',
        emomMode: 'all_movements',
        emomIntervalSec: 60,
        targetRounds: 12,
        emomTotalIntervals: 12,
      },
      {
        ...baseContext,
        expectedFormat: 'emom',
        expectedEmomMode: 'all_movements',
        expectedEmomIntervalSec: 60,
        hardFilterContext: { ...baseContext.hardFilterContext, format: 'emom' },
      }
    );
    expect(keyEmom90Alt).not.toBe(keyEmom60Alt);
    expect(keyEmom60All).not.toBe(keyEmom60Alt);

    // Test K: no improper deduplication
    // - Movement order matters
    expect(
      buildCanonicalMetconValidationKey(
        { ...baseCandidate, functionalMovements: [mB, mA], allMovements: [mB, mA] },
        baseContext
      )
    ).not.toBe(keyBase);

    // - Conditional variant with allowConditional false vs true MUST differ
    const condCandidate: GeneratedMetcon = {
      ...baseCandidate,
      functionalMovements: [mA, mCond],
      allMovements: [mA, mCond],
    };
    const keyCondFalse = buildCanonicalMetconValidationKey(condCandidate, {
      ...baseContext,
      hardFilterContext: { ...baseContext.hardFilterContext, allowConditional: false },
    });
    const keyCondTrue = buildCanonicalMetconValidationKey(condCandidate, {
      ...baseContext,
      hardFilterContext: { ...baseContext.hardFilterContext, allowConditional: true },
    });
    expect(keyCondFalse).not.toBe(keyCondTrue);

    // - undefined vs null vs 0 vs -0 in prescription fields
    const keyUndef = buildCanonicalMetconValidationKey(
      {
        ...baseCandidate,
        functionalMovements: [{ ...mA, caloriesKcal: undefined }, mB],
        allMovements: [{ ...mA, caloriesKcal: undefined }, mB],
      },
      baseContext
    );
    const keyNull = buildCanonicalMetconValidationKey(
      {
        ...baseCandidate,
        functionalMovements: [{ ...mA, caloriesKcal: null as unknown as number }, mB],
        allMovements: [{ ...mA, caloriesKcal: null as unknown as number }, mB],
      },
      baseContext
    );
    const keyZero = buildCanonicalMetconValidationKey(
      {
        ...baseCandidate,
        functionalMovements: [{ ...mA, caloriesKcal: 0 }, mB],
        allMovements: [{ ...mA, caloriesKcal: 0 }, mB],
      },
      baseContext
    );
    const keyNegZero = buildCanonicalMetconValidationKey(
      {
        ...baseCandidate,
        functionalMovements: [{ ...mA, caloriesKcal: -0 }, mB],
        allMovements: [{ ...mA, caloriesKcal: -0 }, mB],
      },
      baseContext
    );
    expect(keyUndef).not.toBe(keyNull);
    expect(keyNull).not.toBe(keyZero);
    expect(keyZero).not.toBe(keyNegZero);

    // - Different cardioPolicy / duration / excludedRedundancyGroups / sourceVariants archived flag
    expect(
      buildCanonicalMetconValidationKey(baseCandidate, { ...baseContext, cardioPolicy: 'required' })
    ).not.toBe(keyBase);
    expect(
      buildCanonicalMetconValidationKey(baseCandidate, { ...baseContext, requestedDurationMin: 10 })
    ).not.toBe(keyBase);
    expect(
      buildCanonicalMetconValidationKey(baseCandidate, {
        ...baseContext,
        hardFilterContext: { ...baseContext.hardFilterContext, excludedRedundancyGroups: [] },
      })
    ).not.toBe(keyBase);
    const archivedVariants = baseVariants.map(v =>
      v.id === 'air_squat' ? { ...v, isArchived: true } : v
    );
    expect(
      buildCanonicalMetconValidationKey(baseCandidate, {
        ...baseContext,
        sourceVariants: archivedVariants,
      })
    ).not.toBe(keyBase);
  });

  it('21. M.3.2.9.3.8 (Test H): caches positive validation outcomes without re-calling validateGeneratedMetcon or leaking mutable errors arrays', () => {
    const baseVariants = INITIAL_EXERCISE_VARIANTS.filter(v =>
      ['air_squat', 'push_up'].includes(v.id)
    );
    const mA: GeneratedMetcon['allMovements'][number] = {
      variantId: 'air_squat',
      name: 'Air Squat',
      repsOrDist: '12 reps',
      prescriptionUnit: 'ripetizioni',
      repsNum: 12,
    };
    const mB: GeneratedMetcon['allMovements'][number] = {
      variantId: 'push_up',
      name: 'Push-Up',
      repsOrDist: '10 reps',
      prescriptionUnit: 'ripetizioni',
      repsNum: 10,
    };
    const cand1: GeneratedMetcon = {
      id: 'pos_1',
      title: 'AMRAP 12',
      type: 'amrap',
      durationMin: 12,
      timeCapSec: 720,
      functionalMovements: [mA, mB],
      allMovements: [mA, mB],
      instructions: 'Istruzioni 1',
      status: 'complete',
    };
    const cand2: GeneratedMetcon = {
      ...cand1,
      id: 'pos_2',
      title: 'AMRAP 12 Copy',
      instructions: 'Istruzioni 2',
      reasons: ['diverso'],
    };
    const ctx: metconValidation.MetconValidationContext = {
      requestedDurationMin: 12,
      expectedFormat: 'amrap',
      cardioPolicy: 'optional',
      hardFilterContext: {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: false,
        userLevel: 'intermediate',
      },
      sourceVariants: baseVariants,
    };

    const realValidate = metconValidation.validateGeneratedMetcon;
    const spy = vi.spyOn(metconValidation, 'validateGeneratedMetcon').mockImplementation(realValidate);
    const cache = createMetconValidationCache({
      sourceVariants: baseVariants,
      inventory: fullGym,
      userLevel: 'intermediate',
    });

    const first = cache.validate(cand1, ctx);
    expect(first.cacheHit).toBe(false);
    expect(first.result.ok).toBe(true);
    // Mutating returned errors array must not corrupt cache
    first.result.errors.push('mutated');

    const second = cache.validate(cand2, ctx);
    expect(second.cacheHit).toBe(true);
    expect(second.result).toEqual({ ok: true, errors: [] });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(cache.getStats()).toEqual({
      hits: 1,
      misses: 1,
      uniqueInputs: 1,
      duplicateInputsSkipped: 1,
    });
  });

  it('22. M.3.2.9.3.8 (Test I): cache hits never consume global 64-attempt budget and each generation starts with a fresh isolated cache', () => {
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

    const spy = vi
      .spyOn(metconValidation, 'validateGeneratedMetcon')
      .mockImplementation(() => ({
        ok: false,
        errors: ['Rifiuto controllato per test isolamento cache tra generazioni.'],
      }));

    // Run 1: 11 unique calls (includes adaptive 4-move conditional partition in L2) + 4 cache hits
    const run1 = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_l0l1l2_2',
    });
    expect(spy).toHaveBeenCalledTimes(11);
    expect(run1.selectionDiagnostics?.validationAttempts).toBe(11);
    expect(run1.selectionDiagnostics?.validationUniqueInputs).toBe(11);
    expect(run1.selectionDiagnostics?.validationCacheHits).toBe(4);
    expect(run1.selectionDiagnostics?.remainingValidationAttempts).toBe(53);

    // Run 2: completely fresh cache and budget (must re-validate all 11 unique inputs)
    spy.mockClear();
    const run2 = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_l0l1l2_2',
    });
    expect(spy).toHaveBeenCalledTimes(11);
    expect(run2.selectionDiagnostics?.validationAttempts).toBe(11);
    expect(run2.selectionDiagnostics?.validationCacheHits).toBe(4);
    expect(run2.selectionDiagnostics?.remainingValidationAttempts).toBe(53);

    // Full-gym exhaustion test: cache hits never let actual validations exceed 64
    spy.mockClear();
    const fullCtx = analyzeMetconContext(
      { mode: 'standalone', context: { inventory: fullGym } },
      INITIAL_EXERCISE_VARIANTS
    );
    const exhausted = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'random',
      durationMin: 12,
      contextAnalysis: fullCtx,
      inventory: fullGym,
      seed: 'cache_budget_cap_64',
    });
    expect(spy).toHaveBeenCalledTimes(METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS);
    expect(exhausted.selectionDiagnostics?.validationAttempts).toBe(
      METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
    );
    expect(exhausted.selectionDiagnostics?.validationUniqueInputs).toBe(
      METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
    );
    expect(exhausted.selectionDiagnostics?.remainingValidationAttempts).toBe(0);
    expect(exhausted.selectionDiagnostics?.validationBudgetExhausted).toBe(true);
  });

  it('23. M.3.2.9.3.8 (Test J): guarantees identical result, cache hit/miss counts, and validation call sequence for identical seed/context/catalog', () => {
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
    const realValidate = metconValidation.validateGeneratedMetcon;
    const seq1: string[] = [];
    const seq2: string[] = [];
    let activeSeq = seq1;

    vi.spyOn(metconValidation, 'validateGeneratedMetcon').mockImplementation((cand, vCtx) => {
      activeSeq.push(`${cand.type}:${cand.allMovements.map(m => m.variantId).join(',')}`);
      if (!cand.allMovements.some(m => m.variantId === 'floor_press_manubri')) {
        return { ok: false, errors: ['Scarto deterministico eligible-only.'] };
      }
      return realValidate(cand, vCtx);
    });

    const gen1 = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_l0l1l2_2',
    });
    activeSeq = seq2;
    const gen2 = generateRandomMetcon({
      mode: 'standalone',
      preferredType: 'amrap',
      durationMin: 12,
      variants: smallCatalog,
      contextAnalysis: ctx,
      inventory: fullGym,
      seed: 'd06_l0l1l2_2',
    });

    expect(gen1.status).toBe('complete');
    expect(gen2.status).toBe('complete');
    expect(gen1.allMovements.map(m => m.variantId)).toEqual(
      gen2.allMovements.map(m => m.variantId)
    );
    expect(gen1.selectionDiagnostics).toEqual(gen2.selectionDiagnostics);
    expect(gen1.selectionDiagnostics?.validationAttempts).toBe(
      gen1.selectionDiagnostics?.validationUniqueInputs
    );
    expect(seq1).toEqual(seq2);
    expect(seq1).toHaveLength(8);
  });
});

describe('M.4.1 — End-to-End Semantic Coherence, Instructions & Transparency Tests', () => {
  const fullGym = createMetconInventoryFromPreset('full_gym');

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('G4. generates intensity-coherent instructions without hardcoded "RPE 8" across AMRAP, For Time, and both EMOM modes', () => {
    const intensities: Array<MetconIntensityLevel | null> = [
      'controlled',
      'challenging',
      'peak',
      null,
    ];
    const formatCases: Array<{
      preferredType: 'amrap' | 'for_time' | 'emom';
      emomMode?: 'all_movements' | 'alternating_station';
      durationMin: number;
    }> = [
      { preferredType: 'amrap', durationMin: 12 },
      { preferredType: 'for_time', durationMin: 12 },
      { preferredType: 'emom', emomMode: 'all_movements', durationMin: 12 },
      { preferredType: 'emom', emomMode: 'alternating_station', durationMin: 12 },
    ];

    for (const fc of formatCases) {
      const collectedInstructions = new Set<string>();
      for (const intensity of intensities) {
        const gen = generateRandomMetcon({
          mode: 'standalone',
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          preferredType: fc.preferredType,
          emomMode: fc.emomMode,
          durationMin: fc.durationMin,
          intensity,
          seed: `m41-inst-${fc.preferredType}-${fc.emomMode ?? 'std'}`,
        });

        expect(gen.status).toBe('complete');
        expect(gen.instructions).not.toMatch(/\bRPE\b/i);
        expect(gen.instructions).not.toContain('RPE 8');
        if (fc.preferredType === 'emom') {
          expect(gen.instructions).toContain(`${gen.durationMin}' effettivi`);
          expect(gen.instructions).toContain(`${gen.emomTotalIntervals} intervalli`);
        }
        collectedInstructions.add(gen.instructions);
      }
      // Every intensity value (and null) produces distinct qualitative pacing instructions
      expect(collectedInstructions.size).toBe(intensities.length);
    }
  });

  it('G5. surfaces transparent diagnostics for filtered unsupported profile formats and standalone default profile resolution', () => {
    // 1. Standalone without profileId -> applies aerobic_endurance default and surfaces profileSource + reasons
    const standaloneDefault = generateRandomMetcon({
      mode: 'standalone',
      variants: INITIAL_EXERCISE_VARIANTS,
      inventory: fullGym,
      preferredType: 'random',
      durationMin: 12,
      seed: 'm41-default-profile-seed',
    });

    expect(standaloneDefault.status).toBe('complete');
    expect(standaloneDefault.profileId).toBe('aerobic_endurance');
    expect(standaloneDefault.profileSource).toBe('standalone_default');
    expect(
      standaloneDefault.reasons?.some(r =>
        r.includes('Profilo applicato di default in modalità standalone')
      )
    ).toBe(true);
    expect(standaloneDefault.selectionDiagnostics?.filteredUnsupportedProfileFormats).toEqual([
      'rounds_cap',
    ]);
    expect(
      standaloneDefault.reasons?.some(r => r.includes('rounds_cap'))
    ).toBe(true);

    // 2. Explicit power_sprint -> filters unsupported 'tabata' transparently without emitting tabata
    const explicitPowerSprint = generateRandomMetcon({
      mode: 'standalone',
      profileId: 'power_sprint',
      preferredType: 'random',
      variants: INITIAL_EXERCISE_VARIANTS,
      inventory: fullGym,
      durationMin: 10,
      seed: 'm41-power-sprint-seed',
    });

    expect(explicitPowerSprint.status).toBe('complete');
    expect(explicitPowerSprint.profileId).toBe('power_sprint');
    expect(explicitPowerSprint.profileSource).toBe('explicit_user');
    expect(['amrap', 'for_time', 'emom']).toContain(explicitPowerSprint.type);
    expect(explicitPowerSprint.selectionDiagnostics?.filteredUnsupportedProfileFormats).toEqual([
      'tabata',
    ]);
    expect(
      explicitPowerSprint.reasons?.some(r => r.includes('tabata'))
    ).toBe(true);
    expect(
      explicitPowerSprint.reasons?.some(r => r.includes('standalone_default') || r.includes('applicato di default'))
    ).toBe(false);

    // 3. Executed without profileId -> profileId: null, profileSource: 'unspecified'
    const execCtx = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession(),
        context: {
          inventory: fullGym,
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const execUnspecified = generateRandomMetcon({
      mode: 'executed',
      contextAnalysis: execCtx,
      inventory: fullGym,
      variants: INITIAL_EXERCISE_VARIANTS,
      durationMin: 11,
      seed: 'm41-exec-unspecified',
    });
    expect(execUnspecified.status).toBe('complete');
    expect(execUnspecified.profileId).toBeNull();
    expect(execUnspecified.profileSource).toBe('unspecified');
  });

  it('G6. preserves strict determinism and input variant-order invariance across all M.4.1 changes', () => {
    const execCtx = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession(),
        context: {
          inventory: fullGym,
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const reversedVariants = [...INITIAL_EXERCISE_VARIANTS].reverse();

    const genA = generateRandomMetcon({
      mode: 'executed',
      profileId: 'metabolic_threshold',
      intensity: 'peak',
      preferredType: 'random',
      durationMin: 12,
      contextAnalysis: execCtx,
      inventory: fullGym,
      variants: INITIAL_EXERCISE_VARIANTS,
      seed: 'm41-order-invariance',
    });
    const genB = generateRandomMetcon({
      mode: 'executed',
      profileId: 'metabolic_threshold',
      intensity: 'peak',
      preferredType: 'random',
      durationMin: 12,
      contextAnalysis: execCtx,
      inventory: fullGym,
      variants: reversedVariants,
      seed: 'm41-order-invariance',
    });

    expect(genA.status).toBe('complete');
    expect(genB.status).toBe('complete');
    expect(genA.type).toBe(genB.type);
    expect(genA.instructions).toBe(genB.instructions);
    expect(genA.profileSource).toBe(genB.profileSource);
    expect(genA.reasons).toEqual(genB.reasons);
    expect(genA.allMovements.map(m => m.variantId)).toEqual(
      genB.allMovements.map(m => m.variantId)
    );
    expect(genA.selectionDiagnostics).toEqual(genB.selectionDiagnostics);
  });

  it('G7a. Scenario 4 regression: executed Back Squat 3x5 + Military Press 3x8 penalizes thruster (primary squat + secondary push_vertical) vs clean complement without inventing "full" muscles', () => {
    const sessionS4 = makeExecutedSession({
      exerciseLogs: [
        {
          variantId: 'back_squat',
          variantName: 'Back Squat Bilanciere',
          isFondamentale: true,
          isStandalone: true,
          sets: [
            { setNumber: 1, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 2, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
            { setNumber: 3, targetWeight: 100, actualWeight: 100, targetReps: 5, actualReps: 5, completed: true },
          ],
        },
        {
          variantId: 'military_press',
          variantName: 'Military Press (Shoulder Press)',
          isFondamentale: false,
          isStandalone: true,
          sets: [
            { setNumber: 1, targetWeight: 50, actualWeight: 50, targetReps: 8, actualReps: 8, completed: true },
            { setNumber: 2, targetWeight: 50, actualWeight: 50, targetReps: 8, actualReps: 8, completed: true },
            { setNumber: 3, targetWeight: 50, actualWeight: 50, targetReps: 8, actualReps: 8, completed: true },
          ],
        },
      ],
    });

    const ctxAnalysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: sessionS4,
        context: { inventory: fullGym },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: ctxAnalysis,
    });
    const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
    const findCand = (id: string) =>
      pools.functionalCandidates.find(c => c.variantId === id)!;

    const thrusterCand = findCand('thruster_bilanciere');
    const pullupCand = findCand('trazioni_sbarra');
    const swingCand = findCand('kb_swing');
    const vUpCand = findCand('v_up');
    expect(thrusterCand).toBeDefined();
    expect(thrusterCand.primaryMuscleGroup).toBe('full');
    expect(thrusterCand.secondaryPatterns).toContain('push_vertical');

    const resClean = metconScorer.scoreComposition({
      tuple: { functionals: [pullupCand, vUpCand] },
      context: bridged,
    });
    const resThruster = metconScorer.scoreComposition({
      tuple: { functionals: [thrusterCand, pullupCand] },
      context: bridged,
    });

    expect(resThruster.breakdown.contextSynergy.score!).toBeLessThan(
      resClean.breakdown.contextSynergy.score!
    );
    expect(resThruster.breakdown.contextSynergy.score!).toBeLessThan(1.0);
    expect(
      resThruster.breakdown.contextSynergy.rationale.some(r =>
        r.includes('senza espansione muscolare sintetica')
      )
    ).toBe(true);
    expect(
      resThruster.breakdown.contextSynergy.rationale.some(
        r => r.includes('primario') && r.includes('secondario')
      )
    ).toBe(true);

    const endToEnd = generateRandomMetcon({
      mode: 'executed',
      contextAnalysis: ctxAnalysis,
      inventory: fullGym,
      profileId: 'metabolic_threshold',
      durationMin: 12,
      seed: 'm41-scenario4-e2e',
    });
    expect(endToEnd.status).toBe('complete');
    expect(endToEnd.profileSource).toBe('explicit_user');
    void swingCand;
  });

  it('G7b. Scenario 5 regression: mixed S1-R/S1-U/S2/S3 prior metcon and incomplete quantitative data stay transparent and safe end-to-end', () => {
    const s1rSnap = buildMetconMovementSemanticSnapshot({
      variantId: 'kb_swing',
      name: 'Kettlebell Swing',
      variants: INITIAL_EXERCISE_VARIANTS,
    });

    const sessionS5 = makeExecutedSession({
      exerciseLogs: [
        {
          variantId: 'unclassified_custom_id',
          variantName: 'Custom Unclassified Movement',
          isFondamentale: false,
          isStandalone: true,
          sets: [
            { setNumber: 1, targetWeight: 0, actualWeight: null as unknown as number, targetReps: 10, actualReps: null as unknown as number, completed: false },
          ],
        },
      ],
      metconLog: {
        title: 'Mixed Snapshot WOD',
        type: 'amrap',
        roundsCompleted: 3,
        partialReps: 4,
        elapsedTimeSec: 600,
        sensations: '',
        movements: [
          {
            variantId: 'kb_swing',
            name: 'Kettlebell Swing',
            repsOrDist: '15 ripetizioni',
            repsNum: 15,
            semanticSnapshot: s1rSnap,
          },
          {
            variantId: 'unknown_unresolved_id',
            name: 'Custom Bar Dip',
            repsOrDist: '10 ripetizioni',
            repsNum: 10,
          },
          {
            name: 'Legacy Air Squat Without Snapshot',
            repsOrDist: '20 ripetizioni',
            repsNum: 20,
          },
        ],
      },
    });

    const ctxAnalysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: sessionS5,
        context: { inventory: fullGym },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: ctxAnalysis,
    });
    const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
    const kbSwing = pools.functionalCandidates.find(c => c.variantId === 'kb_swing')!;
    const kbSwingUsa = pools.functionalCandidates.find(c => c.variantId === 'kb_swing_usa')!;
    const pushUp = pools.functionalCandidates.find(c => c.variantId === 'push_up')!;
    const sitUp = pools.functionalCandidates.find(c => c.variantId === 'sit_up')!;

    const resUnrelated = metconScorer.scoreComposition({
      tuple: { functionals: [pushUp, sitUp] },
      context: bridged,
    });
    const resSemanticHinge = metconScorer.scoreComposition({
      tuple: { functionals: [kbSwingUsa, pushUp] },
      context: bridged,
    });
    const resExactRepeat = metconScorer.scoreComposition({
      tuple: { functionals: [kbSwing, pushUp] },
      context: bridged,
    });

    expect(resUnrelated.breakdown.contextSynergy.evaluability).toBe('partially_evaluable');
    expect(resSemanticHinge.breakdown.contextSynergy.score!).toBeLessThan(
      resUnrelated.breakdown.contextSynergy.score!
    );
    expect(resExactRepeat.breakdown.contextSynergy.score!).toBeLessThan(
      resSemanticHinge.breakdown.contextSynergy.score!
    );

    const endToEnd = generateRandomMetcon({
      mode: 'executed',
      contextAnalysis: ctxAnalysis,
      inventory: fullGym,
      durationMin: 12,
      seed: 'm41-scenario5-e2e',
    });
    expect(endToEnd.status).toBe('complete');
    expect(endToEnd.profileSource).toBe('unspecified');
    expect(endToEnd.instructions).not.toMatch(/\bRPE\b/i);
  });
});


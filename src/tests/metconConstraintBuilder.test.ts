import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import { bridgeMetconContextAnalysis } from '../utils/metconContextBridge';
import { buildMetconConstraints } from '../utils/metconConstraintBuilder';
import {
  getConditioningProfile,
  normalizeMetconGenerationRequest,
} from '../utils/metconProfiles';
import { shouldExcludeHighImpactPostFatigue } from '../utils/metconHardFilter';
import type { MetconUserInventory, WorkoutRoutine, WorkoutSessionLog } from '../types/workout';
import type { MetconContextAnalysis } from '../types/metconContext';

const FULL_INVENTORY: MetconUserInventory = {
  availabilityState: 'specified',
  availableEquipment: ['kettlebell', 'vogatore'],
  availableEnvironment: [],
  presetId: 'custom',
  isCustomized: true,
  updatedAt: 1000,
};

function makeExecutedSession(
  overrides?: Partial<WorkoutSessionLog>
): WorkoutSessionLog {
  return {
    id: 'sess_cb_1',
    routineId: 'rout_cb_1',
    routineTitle: 'Full Body',
    date: '2026-12-20',
    startTime: 1700000000000,
    durationSec: 2400,
    completed: false,
    exerciseLogs: [
      {
        variantId: 'back_squat',
        variantName: 'Back Squat',
        isFondamentale: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 100,
            actualWeight: 100,
            targetReps: 5,
            actualReps: 5,
            completed: true,
          },
        ],
      },
    ],
    totalActualRestSec: 90,
    averageRestSec: 90,
    restPeriods: [],
    ...overrides,
  };
}

function makePlannedRoutine(): WorkoutRoutine {
  return {
    id: 'rout_plan_cb',
    title: 'Routine Plan',
    dayLabel: 'Martedì',
    dayKey: 'mar',
    orderCode: 'A',
    subtitle: 'Squat',
    description: 'Pianificata',
    superSets: [
      {
        id: 'ss_plan',
        code: 'A',
        title: 'A',
        targetRounds: 3,
        restBetweenRoundsSec: 90,
        primary: {
          variantId: 'back_squat',
          label: 'Back Squat',
          targetSets: 3,
          targetReps: '5',
          targetRepsNum: 5,
          type: 'fondamentale',
        },
        secondary: {
          variantId: 'push_up',
          label: 'Push-up',
          targetSets: 3,
          targetReps: '10',
          targetRepsNum: 10,
          type: 'metabolico',
        },
      },
    ],
  };
}

describe('M.3.2.9.2 — ConstraintBuilder', () => {
  it('separa hardConstraints, softPreferences e unresolvedConstraints senza fatigueScore né pesi', () => {
    const reqRes = normalizeMetconGenerationRequest({
      mode: 'standalone',
      profileId: 'aerobic_endurance',
      intensity: 'controlled',
      userLevel: 'intermediate',
      inventory: FULL_INVENTORY,
    });
    expect(reqRes.ok).toBe(true);
    if (!reqRes.ok) return;

    const context = bridgeMetconContextAnalysis({
      requestedMode: 'standalone',
      contextAnalysis: null,
    });
    const constraints = buildMetconConstraints({
      request: reqRes.value,
      context,
      profile: getConditioningProfile(reqRes.value.profileId),
    });

    expect('fatigueScore' in constraints).toBe(false);
    expect('scoringWeights' in constraints).toBe(false);
    expect('readiness' in constraints).toBe(false);
    expect(Object.isFrozen(constraints)).toBe(true);
    expect(Object.isFrozen(constraints.hardConstraints)).toBe(true);
    expect(Object.isFrozen(constraints.softPreferences)).toBe(true);
    expect(Object.isFrozen(constraints.unresolvedConstraints)).toBe(true);

    expect(
      constraints.hardConstraints.some(c => c.kind === 'inventory_required')
    ).toBe(true);
    expect(
      constraints.hardConstraints.some(c => c.kind === 'user_technical_level_cap')
    ).toBe(true);
    expect(
      constraints.softPreferences.some(p => p.kind === 'profile_preferred_patterns')
    ).toBe(true);
    expect(
      constraints.softPreferences.some(p => p.kind === 'target_intensity')
    ).toBe(true);
  });

  it('mantiene le preferenze del profilo tra le softPreferences e preserva il formato esplicito hard', () => {
    const reqRes = normalizeMetconGenerationRequest({
      mode: 'standalone',
      profileId: 'power_sprint',
      preferredFormat: 'rounds_cap',
      userLevel: 'beginner',
      intensity: 'peak',
      inventory: FULL_INVENTORY,
    });
    expect(reqRes.ok).toBe(true);
    if (!reqRes.ok) return;

    const context = bridgeMetconContextAnalysis({
      requestedMode: 'standalone',
    });
    const constraints = buildMetconConstraints({
      request: reqRes.value,
      context,
      profile: getConditioningProfile(reqRes.value.profileId),
    });

    const formatHard = constraints.hardConstraints.find(
      c => c.kind === 'allowed_format'
    );
    expect(formatHard?.value).toBe('rounds_cap');
    expect(
      constraints.hardConstraints.some(c => c.origin === 'profile')
    ).toBe(false);
    expect(
      constraints.diagnostics.some(d => d.code === 'profile_format_mismatch_soft')
    ).toBe(true);
    expect(constraints.userLevel).toBe('beginner');
  });

  it('low_impact_aerobic non attiva da solo la esclusione hard post-fatica', () => {
    const reqRes = normalizeMetconGenerationRequest({
      mode: 'standalone',
      profileId: 'low_impact_aerobic',
      inventory: FULL_INVENTORY,
    });
    expect(reqRes.ok).toBe(true);
    if (!reqRes.ok) return;

    const context = bridgeMetconContextAnalysis({ requestedMode: 'standalone' });
    const constraints = buildMetconConstraints({
      request: reqRes.value,
      context,
      profile: getConditioningProfile(reqRes.value.profileId),
    });

    expect(constraints.excludeHighImpactPostFatigue).toBe(false);
    expect(constraints.highImpactExclusionSources).toEqual([]);
    expect(
      constraints.softPreferences.some(p => p.kind === 'profile_stress_preferences')
    ).toBe(true);
  });

  it('allinea excludeHighImpactPostFatigue a shouldExcludeHighImpactPostFatigue() su ogni sorgente esplicita', () => {
    const reqFlagRes = normalizeMetconGenerationRequest({
      mode: 'standalone',
      excludeHighImpactPostFatigue: true,
      inventory: FULL_INVENTORY,
    });
    expect(reqFlagRes.ok).toBe(true);
    if (!reqFlagRes.ok) return;
    const cFlag = buildMetconConstraints({
      request: reqFlagRes.value,
      context: bridgeMetconContextAnalysis({ requestedMode: 'standalone' }),
      profile: getConditioningProfile(reqFlagRes.value.profileId),
    });
    expect(cFlag.excludeHighImpactPostFatigue).toBe(true);
    expect(cFlag.highImpactExclusionSources).toContain('request_flag');

    const volleyAnalysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession(),
        context: { playedVolleyballFriday: true },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const reqCtxRes = normalizeMetconGenerationRequest({
      mode: 'executed',
      inventory: FULL_INVENTORY,
    });
    expect(reqCtxRes.ok).toBe(true);
    if (!reqCtxRes.ok) return;
    const cVolley = buildMetconConstraints({
      request: reqCtxRes.value,
      context: bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: volleyAnalysis,
      }),
    });
    expect(cVolley.excludeHighImpactPostFatigue).toBe(
      shouldExcludeHighImpactPostFatigue({ contextAnalysis: volleyAnalysis })
    );
    expect(cVolley.excludeHighImpactPostFatigue).toBe(true);
    expect(cVolley.highImpactExclusionSources).toContain('played_volleyball_friday');

    const limAnalysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession(),
        context: { declaredLimitations: ['No_High_Impact'] },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const cLim = buildMetconConstraints({
      request: reqCtxRes.value,
      context: bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: limAnalysis,
      }),
    });
    expect(cLim.excludeHighImpactPostFatigue).toBe(
      shouldExcludeHighImpactPostFatigue({ contextAnalysis: limAnalysis })
    );
    expect(cLim.highImpactExclusionSources).toContain('declared_limitation_context');
  });

  it('ignora token di limitazione inseriti solo nelle note libere', () => {
    const notesOnlyAnalysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession(),
        context: { notes: ['no_high_impact low_impact_only playedVolleyballFriday'] },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const reqRes = normalizeMetconGenerationRequest({
      mode: 'executed',
      inventory: FULL_INVENTORY,
    });
    expect(reqRes.ok).toBe(true);
    if (!reqRes.ok) return;

    const constraints = buildMetconConstraints({
      request: reqRes.value,
      context: bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: notesOnlyAnalysis,
      }),
    });
    expect(constraints.excludeHighImpactPostFatigue).toBe(false);
    expect(constraints.declaredLimitations).toEqual([]);
  });

  it('mantiene low_fatigue_context unverifiable e heavy_barbell_cycling requires_composition_evaluation', () => {
    const execAnalysis = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession({
          exerciseLogs: [],
          fatigueAdjustmentsApplied: false,
        }),
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const reqRes = normalizeMetconGenerationRequest({
      mode: 'executed',
      inventory: FULL_INVENTORY,
    });
    expect(reqRes.ok).toBe(true);
    if (!reqRes.ok) return;

    const constraints = buildMetconConstraints({
      request: reqRes.value,
      context: bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: execAnalysis,
      }),
    });
    expect(constraints.restrictionPolicies.low_fatigue_context).toBe('unverifiable');
    expect(constraints.restrictionPolicies.heavy_barbell_cycling).toBe(
      'requires_composition_evaluation'
    );
    expect(
      constraints.unresolvedConstraints.find(u => u.key === 'low_fatigue_context')
        ?.status
    ).toBe('unverifiable');
    expect(
      constraints.unresolvedConstraints.find(u => u.key === 'heavy_barbell_cycling')
        ?.status
    ).toBe('requires_composition_evaluation');
  });

  it('non inferisce mai l’inventario dal contesto e rileva conflitti e invalidità', () => {
    const ctxWithEq = analyzeMetconContext(
      {
        mode: 'executed',
        session: makeExecutedSession(),
        context: {
          availableEquipment: ['vogatore', 'kettlebell'],
          availableEnvironment: [],
        },
      },
      INITIAL_EXERCISE_VARIANTS
    );
    const bridged = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: ctxWithEq,
    });

    // Omitted inventory in request -> unresolved unspecified_input (no fallback from context)
    const missingInvReq = normalizeMetconGenerationRequest({ mode: 'executed' });
    expect(missingInvReq.ok).toBe(true);
    if (missingInvReq.ok) {
      const c = buildMetconConstraints({ request: missingInvReq.value, context: bridged });
      expect(
        c.hardConstraints.some(h => h.kind === 'inventory_required')
      ).toBe(false);
      expect(
        c.unresolvedConstraints.find(u => u.key === 'inventory')?.status
      ).toBe('unspecified_input');
    }

    // Conflicting inventory -> error diagnostic + unresolved
    const conflictReq = normalizeMetconGenerationRequest({
      mode: 'executed',
      inventory: {
        availabilityState: 'specified',
        availableEquipment: ['manubri'],
        availableEnvironment: [],
        presetId: 'custom',
        isCustomized: true,
        updatedAt: 1000,
      },
    });
    expect(conflictReq.ok).toBe(true);
    if (conflictReq.ok) {
      const c = buildMetconConstraints({ request: conflictReq.value, context: bridged });
      expect(
        c.diagnostics.some(d => d.code === 'inventory_conflicting_with_context')
      ).toBe(true);
      expect(
        c.unresolvedConstraints.find(u => u.key === 'inventory')?.status
      ).toBe('invalid_context');
    }

    // Invalid inventory token -> error diagnostic + unresolved
    const invalidReq = normalizeMetconGenerationRequest({
      mode: 'standalone',
      inventory: {
        availabilityState: 'specified',
        availableEquipment: ['tapis_magico' as never],
        availableEnvironment: [],
        presetId: 'custom',
        isCustomized: true,
        updatedAt: 1000,
      },
    });
    expect(invalidReq.ok).toBe(true);
    if (invalidReq.ok) {
      const c = buildMetconConstraints({
        request: invalidReq.value,
        context: bridgeMetconContextAnalysis({ requestedMode: 'standalone' }),
      });
      expect(
        c.diagnostics.some(d => d.code === 'inventory_invalid_in_request')
      ).toBe(true);
    }
  });

  it('distingue esposizioni contestuali executed vs planned e non le emette su mode_mismatch', () => {
    const execAnalysis = analyzeMetconContext(
      { mode: 'executed', session: makeExecutedSession() },
      INITIAL_EXERCISE_VARIANTS
    );
    const planAnalysis = analyzeMetconContext(
      { mode: 'planned', routine: makePlannedRoutine() },
      INITIAL_EXERCISE_VARIANTS
    );

    const execReq = normalizeMetconGenerationRequest({
      mode: 'executed',
      inventory: FULL_INVENTORY,
    });
    const planReq = normalizeMetconGenerationRequest({
      mode: 'planned',
      inventory: FULL_INVENTORY,
    });
    expect(execReq.ok && planReq.ok).toBe(true);
    if (!execReq.ok || !planReq.ok) return;

    const cExec = buildMetconConstraints({
      request: execReq.value,
      context: bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: execAnalysis,
      }),
    });
    const cPlan = buildMetconConstraints({
      request: planReq.value,
      context: bridgeMetconContextAnalysis({
        requestedMode: 'planned',
        contextAnalysis: planAnalysis,
      }),
    });
    expect(
      cExec.softPreferences.find(p => p.kind === 'context_pattern_exposure_to_consider')
        ?.description
    ).toContain('eseguito');
    expect(
      cPlan.softPreferences.find(p => p.kind === 'context_pattern_exposure_to_consider')
        ?.description
    ).toContain('pianificato');

    const cMismatch = buildMetconConstraints({
      request: execReq.value,
      context: bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: planAnalysis as MetconContextAnalysis,
      }),
    });
    expect(
      cMismatch.softPreferences.some(
        p => p.kind === 'context_pattern_exposure_to_consider'
      )
    ).toBe(false);
    expect(
      cMismatch.unresolvedConstraints.some(u => u.status === 'mode_mismatch')
    ).toBe(true);
  });

  it('traccia bodyweightOnly, allowConditional, excludedRedundancyGroups e snapshot incompleti', () => {
    const legacySession = makeExecutedSession({
      metconLog: {
        title: 'Legacy WOD',
        type: 'amrap',
        roundsCompleted: 2,
        partialReps: 0,
        elapsedTimeSec: 300,
        sensations: '',
        executionStatus: 'completed',
        movements: [
          {
            variantId: 'air_squat',
            name: 'Air Squat',
            repsOrDist: '15 rip',
          },
        ],
      },
    });
    const analysis = analyzeMetconContext(
      { mode: 'executed', session: legacySession },
      INITIAL_EXERCISE_VARIANTS
    );
    const reqRes = normalizeMetconGenerationRequest({
      mode: 'executed',
      bodyweightOnly: true,
      allowConditional: true,
      excludedRedundancyGroups: ['overhead_push'],
      inventory: FULL_INVENTORY,
    });
    expect(reqRes.ok).toBe(true);
    if (!reqRes.ok) return;

    const c = buildMetconConstraints({
      request: reqRes.value,
      context: bridgeMetconContextAnalysis({
        requestedMode: 'executed',
        contextAnalysis: analysis,
      }),
    });
    expect(c.hardConstraints.some(h => h.kind === 'bodyweight_only')).toBe(true);
    expect(
      c.hardConstraints.find(h => h.kind === 'conditional_admission_gate')?.value
    ).toBe(true);
    expect(c.excludedRedundancyGroups).toEqual(['overhead_push']);
    expect(
      c.unresolvedConstraints.some(u => u.key === 'metcon_snapshots')
    ).toBe(true);
    expect(
      c.unresolvedConstraints.some(u => u.key === 'intensity')
    ).toBe(true);
    expect(
      c.unresolvedConstraints.some(u => u.key === 'profileId')
    ).toBe(true);
  });

  it('M.3.2.9.2.1 — blocca incoerenza request.mode vs context.requestedMode (executed↔planned) senza trasferire dati del contesto', () => {
    const plannedCtx = bridgeMetconContextAnalysis({
      requestedMode: 'planned',
      contextAnalysis: analyzeMetconContext(
        {
          mode: 'planned',
          routine: makePlannedRoutine(),
          context: {
            playedVolleyballFriday: true,
            declaredLimitations: ['no_high_impact'],
          },
        },
        INITIAL_EXERCISE_VARIANTS
      ),
    });
    const execReq = normalizeMetconGenerationRequest({
      mode: 'executed',
      profileId: 'aerobic_endurance',
      userLevel: 'beginner',
      preferredFormat: 'emom',
      inventory: FULL_INVENTORY,
    });
    expect(execReq.ok).toBe(true);
    if (!execReq.ok) return;

    const cExecWithPlanned = buildMetconConstraints({
      request: execReq.value,
      context: plannedCtx,
      profile: getConditioningProfile('aerobic_endurance'),
    });
    expect(cExecWithPlanned.contextStatus).toBe('mode_mismatch');
    expect(cExecWithPlanned.excludeHighImpactPostFatigue).toBe(false);
    expect(cExecWithPlanned.declaredLimitations).toEqual([]);
    expect(
      cExecWithPlanned.softPreferences.some(p => p.origin === 'context')
    ).toBe(false);
    expect(
      cExecWithPlanned.diagnostics.some(d => d.code === 'context_mode_mismatch')
    ).toBe(true);
    expect(
      cExecWithPlanned.unresolvedConstraints.some(
        u => u.id === 'unresolved_context_mode_mismatch' && u.status === 'mode_mismatch'
      )
    ).toBe(true);
    // Dati della richiesta indipendenti dal contesto restano preservati
    expect(cExecWithPlanned.userLevel).toBe('beginner');
    expect(
      cExecWithPlanned.hardConstraints.find(h => h.kind === 'allowed_format')?.value
    ).toBe('emom');
    expect(
      cExecWithPlanned.hardConstraints.some(h => h.kind === 'inventory_required')
    ).toBe(true);
    expect(
      cExecWithPlanned.softPreferences.some(p => p.origin === 'profile')
    ).toBe(true);

    const execCtx = bridgeMetconContextAnalysis({
      requestedMode: 'executed',
      contextAnalysis: analyzeMetconContext(
        {
          mode: 'executed',
          session: makeExecutedSession({
            cardioLog: {
              equipment: 'vogatore',
              durationMin: 10,
              sensations: '',
              executionStatus: 'completed',
            },
            metconLog: {
              title: 'Prior WOD',
              type: 'amrap',
              movements: [],
              roundsCompleted: 2,
              partialReps: 0,
              elapsedTimeSec: 480,
              sensations: '',
              executionStatus: 'completed',
            },
          }),
          context: {
            playedVolleyballFriday: true,
            declaredLimitations: ['low_impact_only'],
          },
        },
        INITIAL_EXERCISE_VARIANTS
      ),
    });
    const planReq = normalizeMetconGenerationRequest({
      mode: 'planned',
      inventory: FULL_INVENTORY,
    });
    expect(planReq.ok).toBe(true);
    if (!planReq.ok) return;

    const cPlanWithExec = buildMetconConstraints({
      request: planReq.value,
      context: execCtx,
    });
    expect(cPlanWithExec.contextStatus).toBe('mode_mismatch');
    expect(cPlanWithExec.excludeHighImpactPostFatigue).toBe(false);
    expect(cPlanWithExec.declaredLimitations).toEqual([]);
    expect(
      cPlanWithExec.softPreferences.some(p => p.origin === 'context')
    ).toBe(false);
    expect(
      cPlanWithExec.diagnostics.some(d => d.code === 'context_mode_mismatch')
    ).toBe(true);
    expect(
      cPlanWithExec.unresolvedConstraints.some(u => u.status === 'mode_mismatch')
    ).toBe(true);
  });

  it('M.3.2.9.2.1 — verifica la coerenza tra request.profileId e params.profile (A vs B, assente, inatteso, coerente)', () => {
    const standaloneCtx = bridgeMetconContextAnalysis({
      requestedMode: 'standalone',
    });
    const reqA = normalizeMetconGenerationRequest({
      mode: 'standalone',
      profileId: 'aerobic_endurance',
      inventory: FULL_INVENTORY,
    });
    expect(reqA.ok).toBe(true);
    if (!reqA.ok) return;

    // 1. Richiesta profilo A con parametro profilo B
    const mismatchAB = buildMetconConstraints({
      request: reqA.value,
      context: standaloneCtx,
      profile: getConditioningProfile('power_sprint'),
    });
    expect(mismatchAB.profileId).toBe('aerobic_endurance');
    expect(
      mismatchAB.softPreferences.some(p => p.origin === 'profile')
    ).toBe(false);
    expect(
      mismatchAB.diagnostics.some(d => d.code === 'invalid_profile_id' && d.severity === 'error')
    ).toBe(true);
    expect(
      mismatchAB.unresolvedConstraints.some(
        u => u.id === 'unresolved_profile_mismatch' && u.status === 'invalid_context'
      )
    ).toBe(true);

    // 2. Richiesta con profilo valorizzato e parametro profilo assente
    const missingProfile = buildMetconConstraints({
      request: reqA.value,
      context: standaloneCtx,
      profile: null,
    });
    expect(missingProfile.profileId).toBe('aerobic_endurance');
    expect(
      missingProfile.softPreferences.some(p => p.origin === 'profile')
    ).toBe(false);
    expect(
      missingProfile.diagnostics.some(d => d.code === 'invalid_profile_id' && d.severity === 'error')
    ).toBe(true);
    expect(
      missingProfile.unresolvedConstraints.some(
        u => u.id === 'unresolved_profile_missing' && u.status === 'invalid_context'
      )
    ).toBe(true);

    // 3. Richiesta senza profilo (null) e parametro profilo valorizzato
    const reqNoProfile = normalizeMetconGenerationRequest({
      mode: 'executed',
      inventory: FULL_INVENTORY,
    });
    expect(reqNoProfile.ok).toBe(true);
    if (!reqNoProfile.ok) return;
    expect(reqNoProfile.value.profileId).toBeNull();

    const unexpectedProfile = buildMetconConstraints({
      request: reqNoProfile.value,
      context: bridgeMetconContextAnalysis({ requestedMode: 'executed' }),
      profile: getConditioningProfile('strength_endurance'),
    });
    expect(unexpectedProfile.profileId).toBeNull();
    expect(
      unexpectedProfile.softPreferences.some(p => p.origin === 'profile')
    ).toBe(false);
    expect(
      unexpectedProfile.diagnostics.some(
        d => d.code === 'invalid_profile_id' && d.severity === 'error'
      )
    ).toBe(true);
    expect(
      unexpectedProfile.unresolvedConstraints.some(
        u => u.id === 'unresolved_unexpected_profile' && u.status === 'invalid_context'
      )
    ).toBe(true);

    // 4. Regressione caso coerente: profilo A richiesto e fornito
    const coherent = buildMetconConstraints({
      request: reqA.value,
      context: standaloneCtx,
      profile: getConditioningProfile('aerobic_endurance'),
    });
    expect(coherent.profileId).toBe('aerobic_endurance');
    expect(
      coherent.softPreferences.some(p => p.origin === 'profile')
    ).toBe(true);
    expect(
      coherent.diagnostics.some(d => d.code === 'invalid_profile_id')
    ).toBe(false);
    expect(
      coherent.unresolvedConstraints.some(u => u.key === 'profile')
    ).toBe(false);
  });

  it('R5.2.2-B: preserva preferredFormat="interval" come hard_allowed_format senza fallback, senza auto-selezione e mantenendo specific_formats_only', () => {
    const reqInterval = normalizeMetconGenerationRequest({
      mode: 'standalone',
      profileId: 'aerobic_endurance',
      preferredFormat: 'interval',
      inventory: FULL_INVENTORY,
    });
    expect(reqInterval.ok).toBe(true);
    if (!reqInterval.ok) return;

    const constraints = buildMetconConstraints({
      request: reqInterval.value,
      context: bridgeMetconContextAnalysis({ requestedMode: 'standalone' }),
      profile: getConditioningProfile('aerobic_endurance'),
    });

    const allowedFormatHc = constraints.hardConstraints.find(
      h => h.kind === 'allowed_format'
    );
    expect(allowedFormatHc?.value).toBe('interval');
    expect(constraints.restrictionPolicies.specific_formats_only).toBe(
      'requires_explicit_allowed_formats'
    );
    expect(
      constraints.hardConstraints.some(
        h => h.id === 'hard_policy_specific_formats_only'
      )
    ).toBe(true);

    const profilePrefFormats = constraints.softPreferences.find(
      p => p.kind === 'profile_preferred_formats'
    );
    expect(profilePrefFormats?.target).not.toContain('interval');
    expect(
      constraints.diagnostics.some(d => d.code === 'profile_format_mismatch_soft')
    ).toBe(true);

    // Richiesta legacy senza preferredFormat non introduce mai interval
    const reqLegacy = normalizeMetconGenerationRequest({
      mode: 'standalone',
      profileId: 'aerobic_endurance',
      inventory: FULL_INVENTORY,
    });
    expect(reqLegacy.ok).toBe(true);
    if (!reqLegacy.ok) return;
    const legacyConstraints = buildMetconConstraints({
      request: reqLegacy.value,
      context: bridgeMetconContextAnalysis({ requestedMode: 'standalone' }),
      profile: getConditioningProfile('aerobic_endurance'),
    });
    expect(
      legacyConstraints.hardConstraints.some(h => h.kind === 'allowed_format')
    ).toBe(false);
    const legacyPrefFormats = legacyConstraints.softPreferences.find(
      p => p.kind === 'profile_preferred_formats'
    );
    expect(legacyPrefFormats?.target).not.toContain('interval');
  });
});


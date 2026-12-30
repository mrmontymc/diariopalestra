// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconCustomizerModal } from '../components/MetconCustomizerModal';
import { MetconGeneratorModal } from '../components/MetconGeneratorModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import type { MetconContextAnalysis } from '../types/metconContext';
import type {
  ExerciseVariant,
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';
import * as metconContextAnalyzerModule from '../utils/metconContextAnalyzer';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import * as metconGeneratorModule from '../utils/metconGenerator';
import {
  generateRandomMetcon,
  METCON_GENERATOR_RULES_VERSION
} from '../utils/metconGenerator';
import {
  DEFAULT_METCON_USER_LEVEL,
  evaluateCandidateHardConstraints,
  filterMetconCandidatesWithDiagnostics,
  shouldExcludeHighImpactPostFatigue
} from '../utils/metconHardFilter';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { STORAGE_KEYS } from '../utils/storagePersistence';

function getVariant(id: string): ExerciseVariant {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) {
    throw new Error(`Variante mancante nel catalogo: ${id}`);
  }
  return found;
}

const el = React.createElement;

function renderWithProviders(ui: React.ReactElement) {
  return render(
    el(
      ThemeProvider,
      null,
      el(
        ToastProvider,
        null,
        el(
          TabUiStateProvider,
          null,
          el(WorkoutProvider, null, el(HeartRateProvider, null, ui))
        )
      )
    )
  );
}

function makeBaseContextAnalysis(
  overrides?: Partial<MetconContextAnalysis> & {
    contextualConditions?: Partial<MetconContextAnalysis['contextualConditions']>;
  }
): MetconContextAnalysis {
  const fullGym = createMetconInventoryFromPreset('full_gym');
  const base = analyzeMetconContext(
    {
      mode: 'standalone',
      context: { inventory: fullGym, playedVolleyballFriday: false }
    },
    INITIAL_EXERCISE_VARIANTS
  );
  return {
    ...base,
    ...overrides,
    contextualConditions: {
      ...base.contextualConditions,
      ...overrides?.contextualConditions
    }
  };
}

function makeRoutineFixture(overrides?: Partial<WorkoutRoutine>): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine_m3291_test',
    title: 'Scheda Test M.3.2.9.1',
    superSets: base.superSets.map(s => ({
      ...s,
      primary: { ...s.primary },
      secondary: { ...s.secondary }
    })),
    standaloneExercises: base.standaloneExercises ? [...base.standaloneExercises] : [],
    ...overrides
  };
}

function makeSessionFixture(overrides?: Partial<WorkoutSessionLog>): WorkoutSessionLog {
  return {
    id: 'session_m3291_test',
    routineId: 'custom_free',
    routineTitle: 'Seduta Attiva M.3.2.9.1',
    date: '2026-12-20',
    startTime: Date.now() - 600_000,
    durationSec: 600,
    completed: false,
    totalActualRestSec: 60,
    averageRestSec: 60,
    restPeriods: [],
    exerciseLogs: [
      {
        variantId: 'panca_piana',
        variantName: 'Panca Piana',
        isFondamentale: true,
        isStandalone: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 80,
            actualWeight: 80,
            targetReps: 5,
            actualReps: 5,
            completed: true
          }
        ]
      }
    ],
    ...overrides
  };
}

describe('M.3.2.9.1 — Restriction-aware Hard Filter, contesto UI e protezione esecuzione METCON', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
    document.body.style.overflow = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  describe('A. Hard Filter — Valutazione esplicita delle 7 eligibilityRestrictions', () => {
    const fullGym = createMetconInventoryFromPreset('full_gym');

    it('A1. technical_skill_required esclude con userLevel omesso/beginner/intermediate e ammette solo userLevel=advanced', () => {
      const kbSnatch = getVariant('kb_snatch');

      const evalOmitted = evaluateCandidateHardConstraints(kbSnatch, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true
      });
      expect(evalOmitted.admitted).toBe(false);
      expect(evalOmitted.reasons).toContain('technical_level_excluded');

      const evalBeginner = evaluateCandidateHardConstraints(kbSnatch, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'beginner'
      });
      expect(evalBeginner.admitted).toBe(false);
      expect(evalBeginner.reasons).toContain('technical_level_excluded');

      const evalIntermediate = evaluateCandidateHardConstraints(kbSnatch, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'intermediate'
      });
      expect(evalIntermediate.admitted).toBe(false);
      expect(evalIntermediate.reasons).toContain('technical_level_excluded');

      const evalAdvanced = evaluateCandidateHardConstraints(kbSnatch, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'advanced'
      });
      expect(evalAdvanced.admitted).toBe(true);
    });

    it('A2. low_fatigue_context resta non sbloccabile (L2, assenza dati, fatigueAdjustmentsApplied=false/true) senza penalizzare varianti non ristrette', () => {
      const emptyContext = makeBaseContextAnalysis({
        contextualConditions: {
          playedVolleyballFriday: false,
          fatigueAdjustmentsApplied: false,
          declaredLimitations: [],
          notes: []
        },
        exercises: []
      });
      const fatiguedContext = makeBaseContextAnalysis({
        contextualConditions: {
          playedVolleyballFriday: false,
          fatigueAdjustmentsApplied: true,
          declaredLimitations: [],
          notes: []
        }
      });

      const restrictedIds = [
        'stacco_manubri',
        'stacco_rumeno_manubri',
        'stacco_terra_bilanciere',
        'handstand_pushup',
        'muscle_up'
      ];

      for (const id of restrictedIds) {
        const variant = getVariant(id);
        const evalEmpty = evaluateCandidateHardConstraints(variant, {
          inventory: fullGym,
          contextAnalysis: emptyContext,
          format: 'for_time',
          allowConditional: true,
          userLevel: 'advanced'
        });
        expect(evalEmpty.admitted).toBe(false);
        expect(evalEmpty.reasons).toContain('low_fatigue_context_unverifiable');

        const evalFatigued = evaluateCandidateHardConstraints(variant, {
          inventory: fullGym,
          contextAnalysis: fatiguedContext,
          format: 'for_time',
          allowConditional: true,
          userLevel: 'advanced'
        });
        expect(evalFatigued.admitted).toBe(false);
        expect(evalFatigued.reasons).toContain('low_fatigue_context_unverifiable');
      }

      // fatigueAdjustmentsApplied=true non deve causare un ban generalizzato su esercizi privi di restrizione
      const airSquatWithFatigue = evaluateCandidateHardConstraints(getVariant('air_squat'), {
        inventory: fullGym,
        contextAnalysis: fatiguedContext,
        format: 'amrap'
      });
      expect(airSquatWithFatigue.admitted).toBe(true);

      // Neppure il fallback Livello 2 può sbloccare low_fatigue_context
      const l2Gen = generateRandomMetcon({
        variants: [
          getVariant('air_bike'),
          getVariant('air_squat'),
          getVariant('stacco_manubri')
        ],
        inventory: fullGym,
        contextAnalysis: emptyContext,
        preferredType: 'amrap',
        functionalCount: 2,
        seed: 'no-low-fatigue-unlock'
      });
      expect(l2Gen.status).toBe('insufficient_candidates');
      expect(
        l2Gen.hardFilterReport?.excludedVariants.some(
          e =>
            e.variantId === 'stacco_manubri' &&
            e.reasons.includes('low_fatigue_context_unverifiable')
        )
      ).toBe(true);
    });

    it('A3. heavy_barbell_cycling richiede almeno intermediate ed è escluso in automatico con diagnosi dedicata anche per advanced e allowConditional=true', () => {
      const pushPress = getVariant('push_press_bilanciere'); // intermediate + ['heavy_barbell_cycling', 'technical_skill_required']
      const powerClean = getVariant('power_clean_bilanciere'); // advanced + ['technical_skill_required', 'heavy_barbell_cycling']
      const pureHeavyBarbell: ExerciseVariant = {
        ...getVariant('thruster_bilanciere'),
        id: 'synthetic_heavy_barbell',
        metconMetadata: {
          ...getVariant('thruster_bilanciere').metconMetadata!,
          eligibility: 'conditional',
          technicalComplexity: 'intermediate',
          eligibilityRestrictions: ['heavy_barbell_cycling']
        }
      };

      const evalBeginner = evaluateCandidateHardConstraints(pureHeavyBarbell, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'beginner'
      });
      expect(evalBeginner.admitted).toBe(false);
      expect(evalBeginner.reasons).toContain('technical_level_excluded');
      expect(evalBeginner.reasons).toContain('heavy_barbell_cycling_unverifiable');

      const evalAdvanced = evaluateCandidateHardConstraints(pureHeavyBarbell, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'advanced'
      });
      expect(evalAdvanced.admitted).toBe(false);
      expect(evalAdvanced.reasons).toContain('heavy_barbell_cycling_unverifiable');

      expect(
        evaluateCandidateHardConstraints(pushPress, {
          inventory: fullGym,
          format: 'for_time',
          allowConditional: true,
          userLevel: 'advanced'
        }).reasons
      ).toContain('heavy_barbell_cycling_unverifiable');

      expect(
        evaluateCandidateHardConstraints(powerClean, {
          inventory: fullGym,
          format: 'for_time',
          allowConditional: true,
          userLevel: 'advanced'
        }).reasons
      ).toContain('heavy_barbell_cycling_unverifiable');
    });

    it('A4. machine_or_rack_setup è escluso con bilanciere presente perché l inventario non ha token rack/macchina autonomo', () => {
      const frontSquat = getVariant('front_squat'); // ['heavy_barbell_cycling', 'machine_or_rack_setup']
      const syntheticRackOnly: ExerciseVariant = {
        ...getVariant('thruster_bilanciere'),
        id: 'synthetic_rack_only',
        metconMetadata: {
          ...getVariant('thruster_bilanciere').metconMetadata!,
          eligibility: 'conditional',
          technicalComplexity: 'beginner',
          equipmentRequirements: [['bilanciere']],
          eligibilityRestrictions: ['machine_or_rack_setup']
        }
      };

      const evalFrontSquat = evaluateCandidateHardConstraints(frontSquat, {
        inventory: fullGym,
        format: 'emom',
        allowConditional: true,
        userLevel: 'advanced'
      });
      expect(evalFrontSquat.admitted).toBe(false);
      expect(evalFrontSquat.reasons).toContain('machine_or_rack_setup_unsupported');

      const evalRack = evaluateCandidateHardConstraints(syntheticRackOnly, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'advanced'
      });
      expect(evalRack.admitted).toBe(false);
      expect(evalRack.reasons).toContain('machine_or_rack_setup_unsupported');
    });

    it('A5. specific_formats_only richiede allowedFormats non vuoto e format esplicito compatibile', () => {
      const floorPress = getVariant('floor_press_manubri'); // allowedFormats: ['emom', 'amrap', 'rounds_cap']
      const omittedFormatsVariant: ExerciseVariant = {
        ...floorPress,
        id: 'synthetic_omitted_allowed_formats',
        metconMetadata: {
          ...floorPress.metconMetadata!,
          allowedFormats: undefined,
          eligibilityRestrictions: ['specific_formats_only']
        }
      };
      const emptyFormatsVariant: ExerciseVariant = {
        ...floorPress,
        id: 'synthetic_empty_allowed_formats',
        metconMetadata: {
          ...floorPress.metconMetadata!,
          allowedFormats: [],
          eligibilityRestrictions: ['specific_formats_only']
        }
      };

      const evalOmitted = evaluateCandidateHardConstraints(omittedFormatsVariant, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true
      });
      expect(evalOmitted.admitted).toBe(false);
      expect(evalOmitted.reasons).toContain('specific_formats_missing_allowed_formats');

      const evalEmpty = evaluateCandidateHardConstraints(emptyFormatsVariant, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true
      });
      expect(evalEmpty.admitted).toBe(false);
      expect(evalEmpty.reasons).toContain('invalid_metadata');

      const evalNoFormat = evaluateCandidateHardConstraints(floorPress, {
        inventory: fullGym,
        allowConditional: true
      });
      expect(evalNoFormat.admitted).toBe(false);
      expect(evalNoFormat.reasons).toContain('format_incompatible');

      const evalWrongFormat = evaluateCandidateHardConstraints(floorPress, {
        inventory: fullGym,
        format: 'for_time',
        allowConditional: true
      });
      expect(evalWrongFormat.admitted).toBe(false);
      expect(evalWrongFormat.reasons).toContain('format_incompatible');

      const evalAllowedFormat = evaluateCandidateHardConstraints(floorPress, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true
      });
      expect(evalAllowedFormat.admitted).toBe(true);
    });

    it('A6. isolation_non_metcon viene escluso dalla selezione automatica senza toccare il catalogo manuale', () => {
      const syntheticIsolation: ExerciseVariant = {
        ...getVariant('air_squat'),
        id: 'synthetic_isolation_variant',
        metconMetadata: {
          ...getVariant('air_squat').metconMetadata!,
          eligibility: 'eligible',
          eligibilityRestrictions: ['isolation_non_metcon']
        }
      };

      const evalIso = evaluateCandidateHardConstraints(syntheticIsolation, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true,
        userLevel: 'advanced'
      });
      expect(evalIso.admitted).toBe(false);
      expect(evalIso.reasons).toContain('isolation_non_metcon_excluded');
      expect(INITIAL_EXERCISE_VARIANTS.some(v => v.id === 'leg_extension')).toBe(true);
    });

    it('A7. high_impact_excluded_post_fatigue si attiva solo con contesto esplicito e mai da solo jointImpact, fatigueAdjustmentsApplied o notes libere', () => {
      const boxJump = getVariant('box_jump'); // eligibility: 'eligible', jointImpact: 'high', eligibilityRestrictions: ['high_impact_excluded_post_fatigue']

      // jointImpact=high + fatigueAdjustmentsApplied=true senza trigger esplicito -> ammesso
      const fatigueWithoutTrigger = makeBaseContextAnalysis({
        contextualConditions: {
          playedVolleyballFriday: false,
          fatigueAdjustmentsApplied: true,
          declaredLimitations: [],
          notes: []
        }
      });
      expect(
        shouldExcludeHighImpactPostFatigue({ contextAnalysis: fatigueWithoutTrigger })
      ).toBe(false);
      expect(
        evaluateCandidateHardConstraints(boxJump, {
          inventory: fullGym,
          contextAnalysis: fatigueWithoutTrigger,
          format: 'amrap'
        }).admitted
      ).toBe(true);

      // Routine/sessione/contesto con note testuali libere ("pallavolo", "ginocchio") ma senza flag esplicito -> NON attiva restrizione
      const noteOnlySession = makeSessionFixture({
        generalNotes: 'Ieri pallavolo intensa e fastidio al ginocchio'
      });
      const noteContext = analyzeMetconContext(
        {
          mode: 'executed',
          session: noteOnlySession,
          context: {
            inventory: fullGym,
            playedVolleyballFriday: false,
            notes: ['Fastidio al ginocchio dopo pallavolo']
          }
        },
        INITIAL_EXERCISE_VARIANTS
      );
      expect(shouldExcludeHighImpactPostFatigue({ contextAnalysis: noteContext })).toBe(false);
      expect(
        evaluateCandidateHardConstraints(boxJump, {
          inventory: fullGym,
          contextAnalysis: noteContext,
          format: 'amrap'
        }).admitted
      ).toBe(true);

      // Trigger esplicito via playedVolleyballFriday: true
      const fridayContext = analyzeMetconContext(
        {
          mode: 'standalone',
          context: { inventory: fullGym, playedVolleyballFriday: true }
        },
        INITIAL_EXERCISE_VARIANTS
      );
      expect(shouldExcludeHighImpactPostFatigue({ contextAnalysis: fridayContext })).toBe(true);
      const evalFriday = evaluateCandidateHardConstraints(boxJump, {
        inventory: fullGym,
        contextAnalysis: fridayContext,
        format: 'amrap'
      });
      expect(evalFriday.admitted).toBe(false);
      expect(evalFriday.reasons).toContain('explicit_context_restriction');

      // Trigger esplicito via excludeHighImpactPostFatigue: true
      const evalExplicitFlag = evaluateCandidateHardConstraints(boxJump, {
        inventory: fullGym,
        excludeHighImpactPostFatigue: true,
        format: 'amrap'
      });
      expect(evalExplicitFlag.admitted).toBe(false);
      expect(evalExplicitFlag.reasons).toContain('explicit_context_restriction');

      // Trigger esplicito via declaredLimitations token
      const evalLimitation = evaluateCandidateHardConstraints(boxJump, {
        inventory: fullGym,
        contextAnalysis: makeBaseContextAnalysis({
          contextualConditions: {
            playedVolleyballFriday: false,
            fatigueAdjustmentsApplied: false,
            declaredLimitations: ['no_high_impact'],
            notes: []
          }
        }),
        format: 'amrap'
      });
      expect(evalLimitation.admitted).toBe(false);
      expect(evalLimitation.reasons).toContain('explicit_context_restriction');
    });
  });

  describe('B. Default userLevel, disaccoppiamento da intensity, versione regole e invarianze di generazione', () => {
    it('B1. DEFAULT_METCON_USER_LEVEL è intermediate e generator aggiorna rulesVersion a 2.3.0', () => {
      expect(DEFAULT_METCON_USER_LEVEL).toBe('intermediate');
      expect(METCON_GENERATOR_RULES_VERSION).toBe('2.3.0');

      const fullGym = createMetconInventoryFromPreset('full_gym');
      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        seed: 'm3291-version-check'
      });
      expect(gen.status).toBe('complete');
      expect(gen.generationMetadata?.rulesVersion).toBe('2.3.0');
    });

    it('B2. userLevel omesso con intensity=beast o peak resta intermediate e non sblocca varianti advanced o ristrette', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');
      const gen = generateRandomMetcon({
        variants: [
          getVariant('air_bike'),
          getVariant('air_squat'),
          getVariant('kb_snatch')
        ],
        inventory: fullGym,
        preferredType: 'amrap',
        intensity: 'beast',
        functionalCount: 2,
        seed: 'beast-not-advanced'
      });
      expect(gen.status).toBe('insufficient_candidates');
      expect(
        gen.hardFilterReport?.excludedVariants.some(
          e => e.variantId === 'kb_snatch' && e.reasons.includes('technical_level_excluded')
        )
      ).toBe(true);

      const genPeakAdv = generateRandomMetcon({
        variants: [
          getVariant('air_bike'),
          getVariant('air_squat'),
          getVariant('kb_snatch')
        ],
        inventory: fullGym,
        preferredType: 'amrap',
        intensity: 'beast',
        userLevel: 'advanced',
        functionalCount: 2,
        seed: 'beast-with-explicit-advanced'
      });
      expect(genPeakAdv.status).toBe('complete');
      expect(genPeakAdv.allMovements.map(m => m.variantId)).toContain('kb_snatch');
    });

    it('B3. I 3 preset (full_gym, home_gym_essential, bodyweight_only) generano WOD completi senza mai ammettere candidati con restrizioni non soddisfatte', () => {
      const forbiddenDefaultIds = new Set([
        'power_clean_bilanciere',
        'push_press_bilanciere',
        'kb_snatch',
        'front_squat',
        'stacco_manubri',
        'stacco_rumeno_manubri',
        'stacco_terra_bilanciere',
        'handstand_pushup',
        'muscle_up',
        'clean_and_jerk_bilanciere',
        'overhead_squat',
        'snatch_bilanciere'
      ]);

      const presets = ['full_gym', 'home_gym_essential', 'bodyweight_only'] as const;
      const formats = ['amrap', 'for_time', 'emom'] as const;

      for (const preset of presets) {
        const inventory = createMetconInventoryFromPreset(preset);
        for (const format of formats) {
          for (let i = 0; i < 4; i++) {
            const gen = generateRandomMetcon({
              variants: INITIAL_EXERCISE_VARIANTS,
              inventory,
              preferredType: format,
              seed: `m3291-${preset}-${format}-${i}`
            });
            expect(gen.status).toBe('complete');
            expect(gen.generationMetadata?.rulesVersion).toBe('2.3.0');
            for (const mov of gen.allMovements) {
              expect(forbiddenDefaultIds.has(mov.variantId || '')).toBe(false);
            }
          }
        }
      }

      // Verifica diagnostica distinta (non mascherata come insufficient_candidates generico)
      const diag = filterMetconCandidatesWithDiagnostics(
        [getVariant('front_squat'), getVariant('stacco_manubri'), getVariant('kb_snatch')],
        {
          inventory: createMetconInventoryFromPreset('full_gym'),
          format: 'for_time',
          allowConditional: true
        }
      );
      expect(diag.admittedVariants).toHaveLength(0);
      expect(
        diag.report.excludedVariants.find(e => e.variantId === 'front_squat')?.reasons
      ).toEqual(
        expect.arrayContaining([
          'heavy_barbell_cycling_unverifiable',
          'machine_or_rack_setup_unsupported'
        ])
      );
      expect(
        diag.report.excludedVariants.find(e => e.variantId === 'stacco_manubri')?.reasons
      ).toContain('low_fatigue_context_unverifiable');
      expect(
        diag.report.excludedVariants.find(e => e.variantId === 'kb_snatch')?.reasons
      ).toContain('technical_level_excluded');
    });
  });

  describe('C. Propagazione di playedVolleyballFriday e modalità esplicite nei caller UI', () => {
    it('C1. MetconGeneratorModal propaga mode="standalone" e playedVolleyballFriday=true/false', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');
      const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

      localStorage.setItem(STORAGE_KEYS.VOLLEYBALL_FRIDAY, 'true');
      vi.useFakeTimers();
      renderWithProviders(el(MetconGeneratorModal, { isOpen: true, onClose: vi.fn() }));

      expect(analyzeSpy).toHaveBeenCalledTimes(1);
      expect(analyzeSpy.mock.calls[0]?.[0]?.mode).toBe('standalone');
      expect(analyzeSpy.mock.calls[0]?.[0]?.context?.playedVolleyballFriday).toBe(true);
      expect(
        genSpy.mock.calls[0]?.[0]?.contextAnalysis?.contextualConditions.playedVolleyballFriday
      ).toBe(true);
      expect(
        shouldExcludeHighImpactPostFatigue({
          contextAnalysis: genSpy.mock.calls[0]?.[0]?.contextAnalysis
        })
      ).toBe(true);

      fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo/i }));
      act(() => {
        vi.advanceTimersByTime(150);
      });

      expect(analyzeSpy).toHaveBeenCalledTimes(2);
      expect(analyzeSpy.mock.calls[1]?.[0]?.context?.playedVolleyballFriday).toBe(true);
      expect(
        genSpy.mock.calls[1]?.[0]?.contextAnalysis?.contextualConditions.playedVolleyballFriday
      ).toBe(true);

      cleanup();
      analyzeSpy.mockClear();
      genSpy.mockClear();

      localStorage.setItem(STORAGE_KEYS.VOLLEYBALL_FRIDAY, 'false');
      renderWithProviders(el(MetconGeneratorModal, { isOpen: true, onClose: vi.fn() }));
      expect(analyzeSpy).toHaveBeenCalledTimes(1);
      expect(analyzeSpy.mock.calls[0]?.[0]?.mode).toBe('standalone');
      expect(analyzeSpy.mock.calls[0]?.[0]?.context?.playedVolleyballFriday).toBe(false);
      expect(
        genSpy.mock.calls[0]?.[0]?.contextAnalysis?.contextualConditions.playedVolleyballFriday
      ).toBe(false);
      expect(
        shouldExcludeHighImpactPostFatigue({
          contextAnalysis: genSpy.mock.calls[0]?.[0]?.contextAnalysis
        })
      ).toBe(false);
    });

    it('C2. MetconCustomizerModal propaga playedVolleyballFriday sia in standalone (senza session) che in executed (con session)', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      localStorage.setItem(STORAGE_KEYS.VOLLEYBALL_FRIDAY, 'true');
      const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');
      const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

      // Standalone (no session)
      renderWithProviders(
        el(MetconCustomizerModal, { isOpen: true, onClose: vi.fn(), onApply: vi.fn() })
      );
      fireEvent.click(screen.getByRole('button', { name: /Genera Casuale/i }));
      expect(analyzeSpy).toHaveBeenCalledTimes(1);
      expect(analyzeSpy.mock.calls[0]?.[0]?.mode).toBe('standalone');
      expect(analyzeSpy.mock.calls[0]?.[0]?.context?.playedVolleyballFriday).toBe(true);
      expect(
        genSpy.mock.calls[0]?.[0]?.contextAnalysis?.contextualConditions.playedVolleyballFriday
      ).toBe(true);

      cleanup();
      analyzeSpy.mockClear();
      genSpy.mockClear();

      // Executed (with session)
      const session = makeSessionFixture();
      renderWithProviders(
        el(MetconCustomizerModal, {
          isOpen: true,
          session,
          onClose: vi.fn(),
          onApply: vi.fn()
        })
      );
      fireEvent.click(screen.getByRole('button', { name: /Genera Casuale/i }));
      expect(analyzeSpy).toHaveBeenCalledTimes(1);
      expect(analyzeSpy.mock.calls[0]?.[0]?.mode).toBe('executed');
      expect(analyzeSpy.mock.calls[0]?.[0]?.context?.playedVolleyballFriday).toBe(true);
      expect(
        genSpy.mock.calls[0]?.[0]?.contextAnalysis?.contextualConditions.playedVolleyballFriday
      ).toBe(true);
    });

    it('C3. RoutineEditorModal usa mode="planned" con playedVolleyballFriday ed esclude il metcon sostituito preservando superSets/standaloneExercises/cardio', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      localStorage.setItem(STORAGE_KEYS.VOLLEYBALL_FRIDAY, 'true');
      const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');

      const routineWithMetcon = makeRoutineFixture({
        cardio: {
          title: 'Cardio Zona 2',
          durationMin: 15,
          equipment: 'vogatore',
          description: 'Lavoro aerobico continuo'
        },
        metcon: {
          id: 'old_metcon_to_replace',
          title: 'Vecchio Metcon Da Sostituire',
          type: 'amrap',
          durationSec: 600,
          timeCapSec: 600,
          instructions: 'Istruzioni da sostituire',
          movements: [
            {
              variantId: 'back_squat',
              name: 'Back Squat',
              repsOrDist: '10 reps'
            }
          ]
        }
      });

      renderWithProviders(
        el(RoutineEditorModal, {
          routine: routineWithMetcon,
          isOpen: true,
          onClose: vi.fn()
        })
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test M\.3\.2\.9\.1/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByTestId('routine-edit-metcon-workspace'));

      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Genera/i }));
      fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));

      expect(analyzeSpy).toHaveBeenCalledTimes(1);
      const passedInput = analyzeSpy.mock.calls[0]?.[0];
      expect(passedInput?.mode).toBe('planned');
      if (passedInput?.mode === 'planned') {
        expect(passedInput.routine.metcon).toBeUndefined();
        expect(passedInput.routine.superSets.length).toBe(routineWithMetcon.superSets.length);
        expect(passedInput.routine.standaloneExercises?.length ?? 0).toBe(
          routineWithMetcon.standaloneExercises?.length ?? 0
        );
        expect(passedInput.routine.cardio?.title).toBe('Cardio Zona 2');
        expect(passedInput.context?.playedVolleyballFriday).toBe(true);
      }

      // Also verify generation on a routine without metcon uses the exact same planned context
      cleanup();
      analyzeSpy.mockClear();
      const routineWithoutMetcon = makeRoutineFixture({ metcon: undefined });
      renderWithProviders(
        el(RoutineEditorModal, {
          routine: routineWithoutMetcon,
          isOpen: true,
          onClose: vi.fn()
        })
      );
      const dialog2 = screen.getByRole('dialog', { name: /Scheda Test M\.3\.2\.9\.1/i });
      fireEvent.click(within(dialog2).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog2).getByTestId('routine-open-metcon-workspace'));
      const workspace2 = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace2).getByRole('button', { name: /Genera proposta/i }));
      expect(analyzeSpy).toHaveBeenCalledTimes(1);
      expect(analyzeSpy.mock.calls[0]?.[0]?.mode).toBe('planned');
      expect(analyzeSpy.mock.calls[0]?.[0]?.context?.playedVolleyballFriday).toBe(true);
    });
  });

  describe('D. Protezione dei risultati METCON già registrati in MetconCustomizerModal', () => {
    const baseMovements = [
      {
        variantId: 'air_squat',
        name: 'Air squat',
        repsOrDist: '15 ripetizioni',
        repsNum: 15
      }
    ];

    const blockedCases: Array<{ label: string; metcon: MetconResultLog; useSessionLog?: boolean }> = [
      {
        label: 'executionStatus=started',
        metcon: {
          title: 'WOD Started',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 0,
          sensations: '',
          instructions: 'Original instructions',
          movements: baseMovements,
          executionStatus: 'started'
        }
      },
      {
        label: 'executionStatus=completed',
        metcon: {
          title: 'WOD Completed',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 4,
          partialReps: 3,
          elapsedTimeSec: 600,
          sensations: 'Intenso',
          instructions: 'Original instructions',
          movements: baseMovements,
          executionStatus: 'completed'
        }
      },
      {
        label: 'roundsCompleted > 0 senza executionStatus',
        metcon: {
          title: 'WOD Legacy Rounds',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 2,
          partialReps: 0,
          elapsedTimeSec: 0,
          sensations: '',
          instructions: 'Original instructions',
          movements: baseMovements
        }
      },
      {
        label: 'partialReps > 0 senza executionStatus',
        metcon: {
          title: 'WOD Legacy Partial',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 0,
          partialReps: 5,
          elapsedTimeSec: 0,
          sensations: '',
          instructions: 'Original instructions',
          movements: baseMovements
        }
      },
      {
        label: 'elapsedTimeSec > 0 senza executionStatus',
        metcon: {
          title: 'WOD Legacy Elapsed',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 45,
          sensations: '',
          instructions: 'Original instructions',
          movements: baseMovements
        }
      },
      {
        label: 'finishedBeforeCap === true',
        metcon: {
          title: 'WOD Finished Before Cap',
          type: 'for_time',
          targetRounds: 3,
          timeCapSec: 600,
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 0,
          finishedBeforeCap: true,
          sensations: '',
          instructions: 'Original instructions',
          movements: baseMovements
        }
      },
      {
        label: 'activeTimerStartedAt positivo',
        metcon: {
          title: 'WOD Active Timer',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 0,
          partialReps: 0,
          elapsedTimeSec: 0,
          activeTimerStartedAt: 1700000000000,
          sensations: '',
          instructions: 'Original instructions',
          movements: baseMovements
        }
      },
      {
        label: 'evidenza su session.metconLog anche se currentMetcon è undefined',
        useSessionLog: true,
        metcon: {
          title: 'WOD In Session MetconLog',
          type: 'amrap',
          timeCapSec: 600,
          roundsCompleted: 1,
          partialReps: 0,
          elapsedTimeSec: 90,
          sensations: '',
          instructions: 'Original instructions',
          movements: baseMovements,
          executionStatus: 'started'
        }
      }
    ];

    it.each(blockedCases)(
      'D1. Blocca Genera Casuale su $label preservando tutti i campi e non invocando generatore né onApply',
      ({ metcon, useSessionLog }) => {
        writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
        const analyzeSpy = vi.spyOn(metconContextAnalyzerModule, 'analyzeMetconContext');
        const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');
        const onApply = vi.fn();

        const session = makeSessionFixture({
          metconLog: metcon
        });

        renderWithProviders(
          el(MetconCustomizerModal, {
            isOpen: true,
            currentMetcon: useSessionLog ? undefined : metcon,
            session,
            onClose: vi.fn(),
            onApply
          })
        );

        const dialog = screen.getByRole('dialog', { name: /Crea o Modifica Metcon/i });
        fireEvent.click(within(dialog).getByRole('button', { name: /Genera Casuale/i }));

        expect(analyzeSpy).not.toHaveBeenCalled();
        expect(genSpy).not.toHaveBeenCalled();
        expect(onApply).not.toHaveBeenCalled();

        const alertEl = within(dialog).getByRole('alert');
        expect(alertEl).toBeInTheDocument();
        expect(
          within(dialog).queryByRole('button', { name: 'Configura inventario' })
        ).not.toBeInTheDocument();

        if (!useSessionLog) {
          expect(within(dialog).getByDisplayValue(metcon.title)).toBeInTheDocument();
          expect(within(dialog).getByDisplayValue('Air squat')).toBeInTheDocument();
          fireEvent.click(within(dialog).getByRole('button', { name: /Applica alla Seduta/i }));
          expect(onApply).toHaveBeenCalledTimes(1);
          const applied = onApply.mock.calls[0]?.[0] as MetconResultLog;
          expect(applied.title).toBe(metcon.title);
          expect(applied.type).toBe(metcon.type);
          expect(applied.instructions).toBe('Original instructions');
          expect(applied.movements.map(m => m.name)).toEqual(['Air squat']);
          expect(applied.timeCapSec).toBe(metcon.timeCapSec);
          expect(applied.roundsCompleted).toBe(metcon.roundsCompleted);
        }
      }
    );

    it('D2. Consente comunque modifica manuale e Applica alla Seduta su METCON avviato senza alterare la protezione', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const onApply = vi.fn();
      const startedMetcon: MetconResultLog = {
        title: 'WOD Started Manual Edit',
        type: 'amrap',
        timeCapSec: 600,
        roundsCompleted: 2,
        partialReps: 1,
        elapsedTimeSec: 180,
        sensations: '',
        instructions: 'Note iniziali',
        movements: baseMovements,
        executionStatus: 'started',
        generationMetadata: {
          engine: 'irontrack_metcon_generator',
          rulesVersion: '1.0.2',
          seed: 'manual-keep',
          seedOrigin: 'explicit',
          catalogFingerprint: 'fnv1a_12345678'
        }
      };

      renderWithProviders(
        el(MetconCustomizerModal, {
          isOpen: true,
          currentMetcon: startedMetcon,
          session: makeSessionFixture({ metconLog: startedMetcon }),
          onClose: vi.fn(),
          onApply
        })
      );

      const dialog = screen.getByRole('dialog', { name: /Crea o Modifica Metcon/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Casuale/i }));
      expect(within(dialog).getByRole('alert')).toBeInTheDocument();

      // Modifica manuale resta disponibile
      const titleInput = within(dialog).getByDisplayValue('WOD Started Manual Edit');
      fireEvent.change(titleInput, { target: { value: 'WOD Modificato Manualmente' } });
      fireEvent.click(within(dialog).getByRole('button', { name: /Applica alla Seduta/i }));

      expect(onApply).toHaveBeenCalledTimes(1);
      expect(onApply.mock.calls[0]?.[0]?.title).toBe('WOD Modificato Manualmente');
      expect(onApply.mock.calls[0]?.[0]?.roundsCompleted).toBe(2);
      expect(onApply.mock.calls[0]?.[0]?.generationMetadata?.seed).toBe('manual-keep');
    });

    it('D3. Consente sostituzione via Genera Casuale quando il METCON è planned o legacy con contatori a zero', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon');

      const plannedMetcon: MetconResultLog = {
        title: 'Planned Non Avviato',
        type: 'amrap',
        timeCapSec: 600,
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        movements: baseMovements,
        executionStatus: 'planned'
      };

      renderWithProviders(
        el(MetconCustomizerModal, {
          isOpen: true,
          currentMetcon: plannedMetcon,
          session: makeSessionFixture({ metconLog: plannedMetcon }),
          onClose: vi.fn(),
          onApply: vi.fn()
        })
      );

      const dialog = screen.getByRole('dialog', { name: /Crea o Modifica Metcon/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Casuale/i }));
      expect(genSpy).toHaveBeenCalledTimes(1);
      expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

      cleanup();
      genSpy.mockClear();

      const legacyUnstartedMetcon: MetconResultLog = {
        title: 'Legacy Senza Execution',
        type: 'amrap',
        timeCapSec: 600,
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        finishedBeforeCap: false,
        sensations: '',
        movements: baseMovements
      };

      renderWithProviders(
        el(MetconCustomizerModal, {
          isOpen: true,
          currentMetcon: legacyUnstartedMetcon,
          session: makeSessionFixture({ metconLog: legacyUnstartedMetcon }),
          onClose: vi.fn(),
          onApply: vi.fn()
        })
      );

      const dialog2 = screen.getByRole('dialog', { name: /Crea o Modifica Metcon/i });
      fireEvent.click(within(dialog2).getByRole('button', { name: /Genera Casuale/i }));
      expect(genSpy).toHaveBeenCalledTimes(1);
      expect(within(dialog2).queryByRole('alert')).not.toBeInTheDocument();
    });
  });
});

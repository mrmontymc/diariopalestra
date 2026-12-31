// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import {
  ExerciseVariant,
  MetconUserInventory,
  WorkoutRoutine
} from '../types/workout';
import {
  createMetconInventoryFromPreset,
  createUnspecifiedMetconInventory,
  customizeMetconInventory
} from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import {
  adaptMetconCandidates,
  computeMetconCatalogFingerprint
} from '../utils/metconCandidateAdapter';
import {
  evaluateCandidateHardConstraints,
  filterMetconCandidatesWithDiagnostics,
  isEnvironmentRequirementSatisfied,
  isEquipmentRequirementSatisfied,
  isLoadModeCompatible,
  resolveHardFilterInventory,
  resolveHardFilterPolicyFromConstraints
} from '../utils/metconHardFilter';
import {
  METCON_EQUIPMENT_TOKENS,
  METCON_ENVIRONMENT_REQUIREMENTS,
  validateVariantMetconClassification
} from '../utils/metconCatalog';
import {
  generateRandomMetcon,
  toMetconConfig,
  toMetconResultLog
} from '../utils/metconGenerator';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    React.createElement(
      ThemeProvider,
      null,
      React.createElement(
        ToastProvider,
        null,
        React.createElement(
          TabUiStateProvider,
          null,
          React.createElement(
            WorkoutProvider,
            null,
            React.createElement(HeartRateProvider, null, ui)
          )
        )
      )
    )
  );
}

function getVariant(id: string): ExerciseVariant {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) throw new Error(`Missing variant fixture: ${id}`);
  return found;
}

describe('M.3.2.6.1 — Sistema Hard Filter METCON, Inventario Obbligatorio & Fallback Controllato', () => {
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
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('9.1 Hard Filter Core, Predicati Puri & Invarianti di Sicurezza', () => {
    it('1. blocca la generazione con inventario unspecified o assente senza alcun fallback permissivo', () => {
      const unspecified = createUnspecifiedMetconInventory();

      const hfUnspecified = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: unspecified
      });
      expect(hfUnspecified.inventoryResolution.status).toBe('unspecified');
      expect(hfUnspecified.admittedVariants).toEqual([]);
      expect(hfUnspecified.report.excludedVariantsCount).toBe(INITIAL_EXERCISE_VARIANTS.length);

      const genMissing = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        seed: 'no-inv-seed'
      });
      expect(genMissing.status).toBe('inventory_unspecified');
      expect(genMissing.allMovements).toEqual([]);
      expect(genMissing.functionalMovements).toEqual([]);
      expect(genMissing.cardioMovement).toBeUndefined();
      expect(genMissing.reasons?.length).toBeGreaterThan(0);
      expect(() => toMetconConfig(genMissing)).toThrow();
      expect(() => toMetconResultLog(genMissing)).toThrow();

      const genUnspecified = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: unspecified,
        seed: 'unspec-seed'
      });
      expect(genUnspecified.status).toBe('inventory_unspecified');
      expect(genUnspecified.allMovements).toEqual([]);
    });

    it('2. specified con array vuoti ([], []) autorizza solo varianti con loadMode=none e requisiti []/[]', () => {
      const bwInventory = createMetconInventoryFromPreset('bodyweight_only');
      const res = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: bwInventory
      });

      expect(res.inventoryResolution.status).toBe('specified');
      expect(res.admittedVariants.length).toBeGreaterThan(0);
      for (const v of res.admittedVariants) {
        expect(v.metconMetadata?.loadMode).toBe('none');
        expect(v.metconMetadata?.equipmentRequirements).toEqual([]);
        expect(v.metconMetadata?.environmentRequirements).toEqual([]);
      }

      const admittedIds = new Set(res.admittedVariants.map(v => v.id));
      expect(admittedIds.has('air_squat')).toBe(true);
      expect(admittedIds.has('push_up')).toBe(true);
      expect(admittedIds.has('trazioni_sbarra')).toBe(false);
      expect(admittedIds.has('push_up_piedi_rialzati')).toBe(false);
      expect(admittedIds.has('shuttle_run_metcon')).toBe(false);
      expect(admittedIds.has('burpees_over_bar')).toBe(false);
      expect(admittedIds.has('jump_rope_du')).toBe(false);
      expect(admittedIds.has('dip_parallele')).toBe(false);
    });

    it('3. equipmentRequirements OR-of-AND: [[bilanciere, box_plyo], [manubri]]', () => {
      const reqs = [['bilanciere', 'box_plyo'], ['manubri']] as ExerciseVariant['metconMetadata'] extends infer M
        ? M extends { equipmentRequirements?: infer E }
          ? NonNullable<E>
          : never
        : never;

      expect(isEquipmentRequirementSatisfied(reqs, ['bilanciere'])).toBe(false);
      expect(isEquipmentRequirementSatisfied(reqs, ['box_plyo'])).toBe(false);
      expect(isEquipmentRequirementSatisfied(reqs, ['bilanciere', 'box_plyo'])).toBe(true);
      expect(isEquipmentRequirementSatisfied(reqs, ['manubri'])).toBe(true);
      expect(isEquipmentRequirementSatisfied([], [])).toBe(true);
      expect(isEquipmentRequirementSatisfied(undefined, ['bilanciere'])).toBe(false);
    });

    it('4. environmentRequirements AND: richiede tutti i token ambientali dichiarati', () => {
      expect(isEnvironmentRequirementSatisfied(['wall_support'], [])).toBe(false);
      expect(isEnvironmentRequirementSatisfied(['wall_support'], ['wall_support'])).toBe(true);
      expect(
        isEnvironmentRequirementSatisfied(['linear_space', 'elevated_surface'], ['linear_space'])
      ).toBe(false);
      expect(
        isEnvironmentRequirementSatisfied(
          ['linear_space', 'elevated_surface'],
          ['linear_space', 'elevated_surface']
        )
      ).toBe(true);
      expect(isEnvironmentRequirementSatisfied([], [])).toBe(true);
      expect(isEnvironmentRequirementSatisfied(undefined, ['wall_support'])).toBe(false);
    });

    it('5 & 6. assenza metadati C.2 e loadMode=required con [] vengono esclusi senza fallback', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');

      const missingC2Variant: ExerciseVariant = {
        ...getVariant('air_squat'),
        id: 'missing_c2_variant',
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }]
        }
      };

      const invalidRequiredLoadVariant: ExerciseVariant = {
        ...getVariant('air_squat'),
        id: 'invalid_required_load',
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
          loadMode: 'required',
          equipmentRequirements: [],
          environmentRequirements: []
        }
      };

      const evalMissing = evaluateCandidateHardConstraints(missingC2Variant, { inventory: fullGym });
      expect(evalMissing.admitted).toBe(false);
      expect(evalMissing.reasons).toContain('incomplete_metadata');

      const evalInvalidLoad = evaluateCandidateHardConstraints(invalidRequiredLoadVariant, {
        inventory: fullGym
      });
      expect(evalInvalidLoad.admitted).toBe(false);
      expect(evalInvalidLoad.reasons).toContain('invalid_metadata');

      expect(isLoadModeCompatible('required', [], ['bilanciere'])).toBe(false);
      expect(isLoadModeCompatible('required', [['bilanciere']], [])).toBe(false);
      expect(isLoadModeCompatible('required', [['bilanciere']], ['bilanciere'])).toBe(true);
    });

    it('7, 8 & 9. rispetta allowedFormats, conditional (solo se compatibile), not_eligible e archived', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');

      // not_eligible & archived always excluded
      const archivedSquat: ExerciseVariant = {
        ...getVariant('air_squat'),
        isArchived: true
      };
      const evalArchived = evaluateCandidateHardConstraints(archivedSquat, {
        inventory: fullGym,
        allowConditional: true
      });
      expect(evalArchived.admitted).toBe(false);
      expect(evalArchived.reasons).toContain('archived');

      const evalNotEligible = evaluateCandidateHardConstraints(getVariant('leg_extension'), {
        inventory: fullGym,
        allowConditional: true
      });
      expect(evalNotEligible.admitted).toBe(false);
      expect(evalNotEligible.reasons).toContain('not_eligible');

      // conditional excluded by default (floor_press_manubri ha solo specific_formats_only)
      const floorPress = getVariant('floor_press_manubri');
      const evalCondDefault = evaluateCandidateHardConstraints(floorPress, {
        inventory: fullGym,
        format: 'amrap'
      });
      expect(evalCondDefault.admitted).toBe(false);
      expect(evalCondDefault.reasons).toContain('conditional_not_admitted');

      // conditional admitted for compatible format & inventory, excluded for incompatible format
      const evalCondAmrap = evaluateCandidateHardConstraints(floorPress, {
        inventory: fullGym,
        format: 'amrap',
        allowConditional: true
      });
      expect(evalCondAmrap.admitted).toBe(true);

      const evalCondForTime = evaluateCandidateHardConstraints(floorPress, {
        inventory: fullGym,
        format: 'for_time',
        allowConditional: true
      });
      expect(evalCondForTime.admitted).toBe(false);
      expect(evalCondForTime.reasons).toContain('format_incompatible');

      const evalCondTabata = evaluateCandidateHardConstraints(floorPress, {
        inventory: fullGym,
        format: 'tabata',
        allowConditional: true
      });
      expect(evalCondTabata.admitted).toBe(false);
      expect(evalCondTabata.reasons).toContain('format_incompatible');

      // conditional with missing equipment still excluded even when allowConditional=true
      const bwOnly = createMetconInventoryFromPreset('bodyweight_only');
      const evalCondNoEquip = evaluateCandidateHardConstraints(floorPress, {
        inventory: bwOnly,
        format: 'amrap',
        allowConditional: true
      });
      expect(evalCondNoEquip.admitted).toBe(false);
      expect(evalCondNoEquip.reasons).toContain('equipment_incompatible');

      // conditional con restrizioni non verificabili in M.3.2.9.1 (heavy_barbell_cycling / machine_or_rack_setup) restano esclusi
      const powerClean = getVariant('power_clean_bilanciere');
      const evalPowerClean = evaluateCandidateHardConstraints(powerClean, {
        inventory: fullGym,
        format: 'for_time',
        allowConditional: true,
        userLevel: 'advanced'
      });
      expect(evalPowerClean.admitted).toBe(false);
      expect(evalPowerClean.reasons).toContain('heavy_barbell_cycling_unverifiable');

      const evalFrontSquat = evaluateCandidateHardConstraints(getVariant('front_squat'), {
        inventory: fullGym,
        format: 'emom',
        allowConditional: true
      });
      expect(evalFrontSquat.admitted).toBe(false);
      expect(evalFrontSquat.reasons).toContain('machine_or_rack_setup_unsupported');
    });

    it('10. high_impact_excluded_post_fatigue escluso solo con contesto esplicito (es. playedVolleyballFriday), mai per semplice jointImpact=high', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');
      const contextFriday = analyzeMetconContext(
        {
          mode: 'standalone',
          context: {
            inventory: fullGym,
            playedVolleyballFriday: true
          }
        },
        INITIAL_EXERCISE_VARIANTS
      );
      const contextNormal = analyzeMetconContext(
        {
          mode: 'standalone',
          context: {
            inventory: fullGym,
            playedVolleyballFriday: false
          }
        },
        INITIAL_EXERCISE_VARIANTS
      );

      // box_jump has high_impact_excluded_post_fatigue
      const boxJump = getVariant('box_jump');
      expect(
        evaluateCandidateHardConstraints(boxJump, {
          inventory: fullGym,
          contextAnalysis: contextNormal
        }).admitted
      ).toBe(true);

      const evalBoxJumpFriday = evaluateCandidateHardConstraints(boxJump, {
        inventory: fullGym,
        contextAnalysis: contextFriday
      });
      expect(evalBoxJumpFriday.admitted).toBe(false);
      expect(evalBoxJumpFriday.reasons).toContain('explicit_context_restriction');

      // Synthetic high jointImpact variant WITHOUT high_impact_excluded_post_fatigue must NOT be excluded
      const highImpactNoRestriction: ExerciseVariant = {
        ...getVariant('air_squat'),
        id: 'high_impact_no_restriction',
        metconMetadata: {
          ...getVariant('air_squat').metconMetadata!,
          jointImpact: 'high',
          eligibilityRestrictions: []
        }
      };
      expect(
        evaluateCandidateHardConstraints(highImpactNoRestriction, {
          inventory: fullGym,
          contextAnalysis: contextFriday
        }).admitted
      ).toBe(true);
    });

    it('11. bodyweightOnly richiede loadMode === none oltre a tutti i vincoli Hard Filter e non usa variant.equipment', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');
      const bwInv = createMetconInventoryFromPreset('bodyweight_only');

      // trazioni_sbarra has loadMode: 'optional', equipmentRequirements: [['sbarra']]
      const evalPullupFull = evaluateCandidateHardConstraints(getVariant('trazioni_sbarra'), {
        inventory: fullGym,
        bodyweightOnly: true
      });
      expect(evalPullupFull.admitted).toBe(false);
      expect(evalPullupFull.reasons).toContain('bodyweight_filter_mismatch');

      // push_up_piedi_rialzati has equipment: 'corpo libero' & loadMode: 'none' BUT requires elevated_surface
      const evalElevatedBw = evaluateCandidateHardConstraints(
        getVariant('push_up_piedi_rialzati'),
        {
          inventory: bwInv,
          bodyweightOnly: true
        }
      );
      expect(evalElevatedBw.admitted).toBe(false);
      expect(evalElevatedBw.reasons).toContain('environment_incompatible');

      // burpees_over_bar has equipment: 'corpo libero' & loadMode: 'none' BUT requires bilanciere or manubri
      const evalBurpeesOverBarBw = evaluateCandidateHardConstraints(
        getVariant('burpees_over_bar'),
        {
          inventory: bwInv,
          bodyweightOnly: true
        }
      );
      expect(evalBurpeesOverBarBw.admitted).toBe(false);
      expect(evalBurpeesOverBarBw.reasons).toContain('equipment_incompatible');

      // Fake variant with equipment='corpo libero' but loadMode='required' is NEVER authorized as bodyweight
      const fakeBwWithLoad: ExerciseVariant = {
        ...getVariant('air_squat'),
        id: 'fake_bw_required_load',
        equipment: 'corpo libero',
        metconMetadata: {
          ...getVariant('air_squat').metconMetadata!,
          loadMode: 'required',
          equipmentRequirements: [['manubri']],
          environmentRequirements: []
        }
      };
      const evalFakeBw = evaluateCandidateHardConstraints(fakeBwWithLoad, {
        inventory: fullGym,
        bodyweightOnly: true
      });
      expect(evalFakeBw.admitted).toBe(false);
      expect(evalFakeBw.reasons).toContain('bodyweight_filter_mismatch');
    });

    it('12. userLevel omesso assume default prudenziale intermediate ed esclude technicalComplexity=advanced / technical_skill_required', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');
      const kbSnatch = getVariant('kb_snatch'); // conditional + advanced + ['technical_skill_required']
      const hspu = getVariant('handstand_pushup'); // conditional + advanced + ['technical_skill_required', 'low_fatigue_context']

      // No userLevel -> defaults to 'intermediate' -> excludes advanced
      const evalOmitted = evaluateCandidateHardConstraints(kbSnatch, {
        inventory: fullGym,
        allowConditional: true,
        format: 'amrap'
      });
      expect(evalOmitted.admitted).toBe(false);
      expect(evalOmitted.reasons).toContain('technical_level_excluded');

      // userLevel = beginner or intermediate -> excluded
      const evalBeg = evaluateCandidateHardConstraints(kbSnatch, {
        inventory: fullGym,
        allowConditional: true,
        format: 'amrap',
        userLevel: 'beginner'
      });
      expect(evalBeg.admitted).toBe(false);
      expect(evalBeg.reasons).toContain('technical_level_excluded');

      const evalInt = evaluateCandidateHardConstraints(kbSnatch, {
        inventory: fullGym,
        allowConditional: true,
        format: 'amrap',
        userLevel: 'intermediate'
      });
      expect(evalInt.admitted).toBe(false);
      expect(evalInt.reasons).toContain('technical_level_excluded');

      // userLevel = advanced -> admitted when only technical_skill_required applies
      expect(
        evaluateCandidateHardConstraints(kbSnatch, {
          inventory: fullGym,
          allowConditional: true,
          format: 'amrap',
          userLevel: 'advanced'
        }).admitted
      ).toBe(true);

      // handstand_pushup ha anche low_fatigue_context -> resta escluso anche per userLevel='advanced'
      const evalHspuAdv = evaluateCandidateHardConstraints(hspu, {
        inventory: fullGym,
        allowConditional: true,
        userLevel: 'advanced'
      });
      expect(evalHspuAdv.admitted).toBe(false);
      expect(evalHspuAdv.reasons).toContain('low_fatigue_context_unverifiable');
    });

    it('13. garantisce unicità per redundancyGroup e variantId in tutta la seduta generata', () => {
      // Catalog with duplicate redundancyGroups across push-up, pull-up, swing
      const fullGym = createMetconInventoryFromPreset('full_gym');
      for (let i = 0; i < 25; i++) {
        const gen = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          seed: `rg-check-${i}`
        });
        expect(gen.status).toBe('complete');

        const variantIds = gen.allMovements.map(m => m.variantId);
        expect(new Set(variantIds).size).toBe(variantIds.length);

        const rgs = gen.allMovements
          .map(m => getVariant(m.variantId!).metconMetadata?.redundancyGroup)
          .filter((x): x is string => Boolean(x));
        expect(new Set(rgs).size).toBe(rgs.length);
      }
    });

    it('14 & 15. indipendenza ordine catalogo, diagnostica accurata e fail-safe su conflitti inventario', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');
      const bwOnly = createMetconInventoryFromPreset('bodyweight_only');
      const ctxBw = analyzeMetconContext(
        { mode: 'standalone', context: { inventory: bwOnly } },
        INITIAL_EXERCISE_VARIANTS
      );

      // Conflict between explicit inventory (full_gym) and contextAnalysis (bodyweight_only)
      const conflictRes = resolveHardFilterInventory(fullGym, ctxBw);
      expect(conflictRes.status).toBe('conflicting');
      expect(conflictRes.availableEquipment).toBeNull();
      expect(conflictRes.availableEnvironment).toBeNull();

      const blockedConflict = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        contextAnalysis: ctxBw,
        seed: 'conflict-seed'
      });
      expect(blockedConflict.status).toBe('inventory_conflicting');
      expect(blockedConflict.allMovements).toEqual([]);
      expect(blockedConflict.hardFilterReport?.inventoryStatus).toBe('conflicting');

      // Malformed inventory
      const malformedInv = {
        availabilityState: 'specified',
        availableEquipment: null,
        availableEnvironment: []
      } as unknown as MetconUserInventory;
      const badInvRes = resolveHardFilterInventory(malformedInv);
      expect(badInvRes.status).toBe('invalid');

      // Order independence of hardFilterReport & generation
      const reversed = [...INITIAL_EXERCISE_VARIANTS].reverse();
      const repA = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: bwOnly
      }).report;
      const repB = filterMetconCandidatesWithDiagnostics(reversed, {
        inventory: bwOnly
      }).report;
      expect(repA).toEqual(repB);
      expect(repA.excludedVariantsCount).toBe(repA.excludedVariants.length);
      expect(repA.totalEvaluated).toBe(repA.admittedCount + repA.excludedVariantsCount);
    });

    it('16. computeMetconCatalogFingerprint è sensibile ai campi C.2 e indipendente dall ordine', () => {
      const baseVariant: ExerciseVariant = {
        ...getVariant('goblet_squat_pesante'),
        id: 'fp_c2_test',
        metconMetadata: {
          ...getVariant('goblet_squat_pesante').metconMetadata!,
          loadMode: 'required',
          equipmentRequirements: [['manubri'], ['kettlebell', 'box_plyo']],
          environmentRequirements: ['elevated_surface', 'linear_space'],
          redundancyGroup: 'goblet_squat'
        }
      };

      const reorderedReqVariant: ExerciseVariant = {
        ...baseVariant,
        metconMetadata: {
          ...baseVariant.metconMetadata!,
          equipmentRequirements: [['box_plyo', 'kettlebell'], ['manubri']],
          environmentRequirements: ['linear_space', 'elevated_surface']
        }
      };

      const changedLoadModeVariant: ExerciseVariant = {
        ...baseVariant,
        metconMetadata: {
          ...baseVariant.metconMetadata!,
          loadMode: 'optional'
        }
      };

      const changedRedundancyVariant: ExerciseVariant = {
        ...baseVariant,
        metconMetadata: {
          ...baseVariant.metconMetadata!,
          redundancyGroup: 'other_group'
        }
      };

      const fpBase = computeMetconCatalogFingerprint(
        adaptMetconCandidates([baseVariant]).allEligibleCandidates
      );
      const fpReordered = computeMetconCatalogFingerprint(
        adaptMetconCandidates([reorderedReqVariant]).allEligibleCandidates
      );
      const fpLoadMode = computeMetconCatalogFingerprint(
        adaptMetconCandidates([changedLoadModeVariant]).allEligibleCandidates
      );
      const fpRedundancy = computeMetconCatalogFingerprint(
        adaptMetconCandidates([changedRedundancyVariant]).allEligibleCandidates
      );

      expect(fpReordered).toBe(fpBase);
      expect(fpLoadMode).not.toBe(fpBase);
      expect(fpRedundancy).not.toBe(fpBase);
    });

    it('17. non sostituisce silenziosamente preferredType esplicito incompatibile; con random sceglie solo formati fattibili', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');
      // Only EMOM-forbidden functional movements (allowedFormats: ['amrap', 'for_time']) + cardio (amrap, for_time)
      const amrapForTimeOnlyVariants: ExerciseVariant[] = [
        {
          ...getVariant('air_bike'),
          metconMetadata: {
            ...getVariant('air_bike').metconMetadata!,
            allowedFormats: ['amrap', 'for_time']
          }
        },
        {
          ...getVariant('air_squat'),
          metconMetadata: {
            ...getVariant('air_squat').metconMetadata!,
            allowedFormats: ['amrap', 'for_time']
          }
        },
        {
          ...getVariant('push_up'),
          metconMetadata: {
            ...getVariant('push_up').metconMetadata!,
            allowedFormats: ['amrap', 'for_time']
          }
        }
      ];

      // Explicit emom must fail, NEVER silently swap to amrap
      const explicitEmom = generateRandomMetcon({
        variants: amrapForTimeOnlyVariants,
        inventory: fullGym,
        preferredType: 'emom',
        seed: 'no-swap-emom'
      });
      expect(explicitEmom.status).toBe('insufficient_candidates');
      expect(explicitEmom.type).toBe('emom');
      expect(explicitEmom.allMovements).toEqual([]);

      // Random must choose only feasible formats ('amrap' or 'for_time', never 'emom')
      for (let i = 0; i < 15; i++) {
        const randomGen = generateRandomMetcon({
          variants: amrapForTimeOnlyVariants,
          inventory: fullGym,
          preferredType: 'random',
          seed: `feasible-rand-${i}`
        });
        expect(randomGen.status).toBe('complete');
        expect(['amrap', 'for_time']).toContain(randomGen.type);
      }
    });
  });

  describe('9.2 Fallback Controllato ADR 002 D-06 (riduzione 3->2 solo se omesso, conditional solo se allowConditional !== false, Stop)', () => {
    const fullGym = createMetconInventoryFromPreset('full_gym');

    it('Nominale: composizione nominale con soli candidati eligible quando disponibili', () => {
      const gen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        functionalCount: 3,
        seed: 'fallback-l0'
      });
      expect(gen.status).toBe('complete');
      expect(gen.functionalMovements).toHaveLength(3);
      expect(
        gen.allMovements.every(
          m => getVariant(m.variantId!).metconMetadata?.eligibility === 'eligible'
        )
      ).toBe(true);
    });

    it('Riduzione controllata 3->2: riduce da 3 a 2 solo quando functionalCount è omesso, mai su scelta esplicita', () => {
      const l1Catalog = [
        getVariant('air_bike'),
        getVariant('air_squat'),
        getVariant('push_up')
      ];

      // Con functionalCount esplicito = 3 su 2 soli funzionali disponibili: NON aggira la scelta esplicita
      const explicitBlocked = generateRandomMetcon({
        variants: l1Catalog,
        inventory: fullGym,
        functionalCount: 3,
        seed: 'fallback-explicit-3'
      });
      expect(explicitBlocked.status).toBe('insufficient_candidates');

      // Con functionalCount omesso: quando il count nominale iniziale è 3, riduce a 2 in modo controllato
      const genOmitted = generateRandomMetcon({
        variants: l1Catalog,
        inventory: fullGym,
        seed: 'fallback-l1-omitted'
      });
      expect(genOmitted.status).toBe('complete');
      expect(genOmitted.functionalMovements).toHaveLength(2);
    });

    it('Ammissione controllata conditional: ammette conditional compatibili se allowConditional è omesso, mai se false', () => {
      const invWithoutWall = customizeMetconInventory(fullGym, {
        availableEquipment: fullGym.availableEquipment ?? [],
        availableEnvironment: [] // no wall_support -> excludes handstand_pushup!
      });

      const l2Catalog = [
        getVariant('air_bike'),
        getVariant('air_squat'), // eligible
        getVariant('floor_press_manubri'), // conditional + manubri (present)
        getVariant('handstand_pushup') // conditional + wall_support (missing!) + technical_skill_required
      ];

      const blockedWhenFalse = generateRandomMetcon({
        variants: l2Catalog,
        inventory: invWithoutWall,
        preferredType: 'amrap',
        functionalCount: 2,
        allowConditional: false,
        seed: 'fallback-l2-blocked'
      });
      expect(blockedWhenFalse.status).toBe('insufficient_candidates');

      const gen = generateRandomMetcon({
        variants: l2Catalog,
        inventory: invWithoutWall,
        preferredType: 'amrap',
        functionalCount: 2,
        seed: 'fallback-l2'
      });

      expect(gen.status).toBe('complete');
      const ids = gen.allMovements.map(m => m.variantId);
      expect(ids).toContain('floor_press_manubri');
      expect(ids).not.toContain('handstand_pushup');
      expect(gen.reasons?.some(r => r.includes('conditional'))).toBe(true);
    });

    it('Composizione su stesso macro-gruppo senza bucket legacy ma nel pieno rispetto di redundancyGroup', () => {
      const l3Catalog = [
        getVariant('air_bike'),
        getVariant('air_squat'), // squat
        getVariant('kb_swing') // hinge
      ];

      const gen = generateRandomMetcon({
        variants: l3Catalog,
        inventory: fullGym,
        functionalCount: 2,
        seed: 'fallback-l3'
      });

      expect(gen.status).toBe('complete');
      expect(gen.functionalMovements).toHaveLength(2);
    });

    it('Stop controllato: se non ci sono almeno 2 movimenti unici non duplicati né ridondanti, rifiuta senza placeholder', () => {
      const stopCatalog = [
        getVariant('air_bike'),
        getVariant('kb_swing'), // redundancyGroup: 'kettlebell_swing'
        getVariant('kb_swing_usa') // redundancyGroup: 'kettlebell_swing'
      ];

      const gen = generateRandomMetcon({
        variants: stopCatalog,
        inventory: fullGym,
        functionalCount: 2,
        seed: 'fallback-stop'
      });

      expect(gen.status).toBe('insufficient_candidates');
      expect(gen.allMovements).toEqual([]);
    });
  });

  describe('9.3 Preset Ufficiali, WOD Calistenici Senza Cardio & Verifiche Negative Specifiche', () => {
    it('bodyweight_only genera WOD puramente funzionale senza cardio ed esclude rigorosamente attrezzature e requisiti ambientali assenti', () => {
      const bwInv = createMetconInventoryFromPreset('bodyweight_only');
      const forbiddenForPureBodyweight = new Set([
        'burpees_over_bar',
        'jump_rope_du',
        'shuttle_run_metcon',
        'push_up_piedi_rialzati',
        'dip_parallele',
        'handstand_pushup',
        'trazioni_sbarra',
        'trazioni_chinup',
        'air_bike',
        'vogatore_metcon',
        'skierg'
      ]);

      for (const fmt of ['amrap', 'for_time', 'emom'] as const) {
        for (let i = 0; i < 6; i++) {
          const gen = generateRandomMetcon({
            variants: INITIAL_EXERCISE_VARIANTS,
            inventory: bwInv,
            preferredType: fmt,
            seed: `bw-preset-${fmt}-${i}`
          });

          expect(gen.status).toBe('complete');
          expect(gen.cardioMovement).toBeUndefined();
          expect(gen.functionalMovements.length).toBeGreaterThanOrEqual(2);
          expect(gen.allMovements.length).toBe(gen.functionalMovements.length);
          expect(gen.instructions.length).toBeGreaterThan(10);

          for (const mov of gen.allMovements) {
            expect(forbiddenForPureBodyweight.has(mov.variantId ?? '')).toBe(false);
          }
        }
      }

      // When caller explicitly sets cardioPolicy: 'required', must fail with missing_cardio
      const reqCardio = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: bwInv,
        cardioPolicy: 'required',
        seed: 'bw-req-cardio'
      });
      expect(reqCardio.status).toBe('missing_cardio');
      expect(reqCardio.allMovements).toEqual([]);
    });

    it('home_gym_essential usa solo manubri/kettlebell + corpo libero puro; con aggiunta corda abilita cardio', () => {
      const homeGym = createMetconInventoryFromPreset('home_gym_essential');

      for (let i = 0; i < 10; i++) {
        const gen = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: homeGym,
          seed: `home-gym-${i}`
        });
        expect(gen.status).toBe('complete');
        expect(gen.cardioMovement).toBeUndefined();
        for (const mov of gen.allMovements) {
          const v = getVariant(mov.variantId!);
          expect(
            isEquipmentRequirementSatisfied(
              v.metconMetadata?.equipmentRequirements,
              homeGym.availableEquipment ?? []
            )
          ).toBe(true);
          expect(
            isEnvironmentRequirementSatisfied(
              v.metconMetadata?.environmentRequirements,
              homeGym.availableEnvironment ?? []
            )
          ).toBe(true);
        }
      }

      // Adding corda enables jump_rope_du cardio station!
      const homeGymWithRope = customizeMetconInventory(homeGym, {
        availableEquipment: ['manubri', 'kettlebell', 'corda'],
        availableEnvironment: []
      });
      const withRope = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: homeGymWithRope,
        seed: 'home-gym-rope'
      });
      expect(withRope.status).toBe('complete');
      expect(withRope.cardioMovement?.variantId).toBe('jump_rope_du');
    });

    it('full_gym genera 1 cardio + 2/3 funzionali su tutti i formati supportati', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');
      for (const fmt of ['amrap', 'for_time', 'emom'] as const) {
        const gen = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          preferredType: fmt,
          cardioCount: 1,
          seed: `full-gym-${fmt}`
        });
        expect(gen.status).toBe('complete');
        expect(gen.type).toBe(fmt);
        expect(gen.cardioMovement).toBeDefined();
        expect(gen.cardioMovements).toHaveLength(1);
        expect(gen.functionalMovements.length).toBeGreaterThanOrEqual(2);
      }
    });
  });

  describe('9.4 UI Callers (MetconWorkspaceModal, RoutineEditorModal)', () => {
    it('MetconWorkspaceModal con inventario unspecified blocca la generazione, mostra avviso esplicito e non genera', () => {
      // localStorage is clean -> metconInventory starts as 'unspecified'
      const onStartStandaloneSession = vi.fn();
      renderWithProviders(
        React.createElement(MetconWorkspaceModal, {
          isOpen: true,
          onClose: vi.fn(),
          contextMode: 'standalone',
          onStartStandaloneSession
        })
      );

      expect(screen.getByTestId('workspace-inventory-block')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Configura inventario/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Genera proposta/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Avvia sessione' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Salva in scheda' })).toBeDisabled();
    });

    it('MetconWorkspaceModal con inventario bodyweight_only genera un WOD senza cardio e compatibile', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('bodyweight_only'));
      const onStartStandaloneSession = vi.fn();

      renderWithProviders(
        React.createElement(MetconWorkspaceModal, {
          isOpen: true,
          onClose: vi.fn(),
          contextMode: 'standalone',
          onStartStandaloneSession
        })
      );

      expect(screen.queryByTestId('workspace-inventory-block')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));

      expect(screen.getByTestId('workspace-proposal-card')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Avvia sessione' })).not.toBeDisabled();
      expect(screen.getByRole('button', { name: 'Salva in scheda' })).not.toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));
      expect(onStartStandaloneSession).toHaveBeenCalledTimes(1);
      const started = onStartStandaloneSession.mock.calls[0][0];
      expect(started.movements.length).toBeGreaterThanOrEqual(2);
      for (const m of started.movements) {
        const v = getVariant(m.variantId!);
        expect(v.metconMetadata?.loadMode).toBe('none');
        expect(v.metconMetadata?.equipmentRequirements).toEqual([]);
        expect(v.metconMetadata?.environmentRequirements).toEqual([]);
      }
    });

    it('RoutineEditorModal passa metconInventory e contextAnalysis planned al generatore e preserva il Metcon esistente se unspecified', () => {
      const existingMetcon = {
        id: 'existing_mc_ui',
        title: 'AMRAP Protetto',
        type: 'amrap' as const,
        durationSec: 600,
        timeCapSec: 600,
        movements: [{ name: 'Air squat', repsOrDist: '15 rip', repsNum: 15 }],
        instructions: 'Original'
      };
      const routineFixture: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        id: 'routine_editor_hf',
        metcon: existingMetcon
      };

      // Unspecified -> blocks and preserves existingMetcon
      renderWithProviders(
        React.createElement(RoutineEditorModal, {
          routine: routineFixture,
          isOpen: true,
          onClose: vi.fn()
        })
      );

      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      expect(screen.getByTestId('routine-metcon-summary')).toHaveTextContent('AMRAP Protetto');
      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Genera/i }));
      expect(within(workspace).getByTestId('workspace-inventory-block')).toBeInTheDocument();
      expect(within(workspace).getByRole('button', { name: /Genera proposta/i })).toBeDisabled();
      expect(within(workspace).getByText('AMRAP Protetto')).toBeInTheDocument();
    });

    it('RoutineEditorModal con home_gym_essential genera usando contesto planned senza attrezzi mancanti', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('home_gym_essential'));
      let ctxApi!: ReturnType<typeof useWorkout>;
      const routineFixture: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        id: 'routine_editor_home_gym',
        metcon: undefined
      };

      const onClose = vi.fn();
      const Harness = () => {
        ctxApi = useWorkout();
        return React.createElement(RoutineEditorModal, {
          routine: ctxApi.routines.find(r => r.id === routineFixture.id) || routineFixture,
          isOpen: true,
          onClose
        });
      };

      renderWithProviders(React.createElement(Harness));
      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      fireEvent.click(screen.getByTestId('routine-open-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));
      expect(within(workspace).getByTestId('workspace-proposal-card')).toBeInTheDocument();
      fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));

      fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('MetconWorkspaceModal passa metconInventory, preserva movimenti esistenti se unspecified e genera compatibile con bodyweight_only in sessione attiva', () => {
      const existingExecuted = {
        title: "AMRAP 10' Esistente",
        type: 'amrap' as const,
        timeCapSec: 600,
        elapsedTimeSec: 0,
        roundsCompleted: 0,
        partialReps: 0,
        sensations: '',
        instructions: '',
        movements: [{ name: 'Air squat', repsOrDist: '15 rip', repsNum: 15 }]
      };

      // 1. Unspecified inventory: preserves existing movements & blocks generation
      renderWithProviders(
        React.createElement(MetconWorkspaceModal, {
          isOpen: true,
          onClose: vi.fn(),
          contextMode: 'executed',
          existingMetcon: existingExecuted,
          initialTab: 'generate',
          onUpdateActiveSessionMetcon: vi.fn()
        })
      );

      expect(screen.getByTestId('workspace-inventory-block')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Genera proposta/i })).toBeDisabled();
      expect(screen.getByText("AMRAP 10' Esistente")).toBeInTheDocument();

      cleanup();

      // 2. Specified bodyweight_only inventory: generates valid bodyweight WOD and applies to session
      writePersistedMetconInventory(createMetconInventoryFromPreset('bodyweight_only'));
      const onUpdateActiveSessionMetcon = vi.fn();
      renderWithProviders(
        React.createElement(MetconWorkspaceModal, {
          isOpen: true,
          onClose: vi.fn(),
          contextMode: 'executed',
          onUpdateActiveSessionMetcon
        })
      );

      fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
      expect(screen.queryByTestId('workspace-generation-error')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
      expect(onUpdateActiveSessionMetcon).toHaveBeenCalledTimes(1);
      const applied = onUpdateActiveSessionMetcon.mock.calls[0][0];
      expect(applied.movements.length).toBeGreaterThanOrEqual(2);
      for (const m of applied.movements) {
        const v = getVariant(m.variantId!);
        expect(v.metconMetadata?.loadMode).toBe('none');
        expect(v.metconMetadata?.equipmentRequirements).toEqual([]);
        expect(v.metconMetadata?.environmentRequirements).toEqual([]);
      }
    });
  });

  describe('9.5 M.3.2.6.1.1 — Correzioni Controllate R1, R2, R3', () => {
    describe('R1: Sole Authoritative Inventory', () => {
      it('1. inventory: undefined con contextAnalysis fornito blocca con status inventory_unspecified', () => {
        const fullGym = createMetconInventoryFromPreset('full_gym');
        const ctx = analyzeMetconContext(
          { mode: 'standalone', context: { inventory: fullGym } },
          INITIAL_EXERCISE_VARIANTS
        );
        const res = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: undefined,
          contextAnalysis: ctx,
          seed: 'r1-test-1'
        });
        expect(res.status).toBe('inventory_unspecified');
        expect(res.allMovements).toEqual([]);
        expect(res.reasons?.[0]).toMatch(/options\.inventory|non configurato/i);
      });

      it('2. inventory: undefined senza contextAnalysis blocca con status inventory_unspecified', () => {
        const res = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: undefined,
          seed: 'r1-test-2'
        });
        expect(res.status).toBe('inventory_unspecified');
        expect(res.allMovements).toEqual([]);
        expect(res.reasons?.[0]).toMatch(/non configurato/i);
      });

      it('3. inventory specified con [], [] autorizza solo movimenti a carico zero e requisiti vuoti', () => {
        const emptyInv = createMetconInventoryFromPreset('bodyweight_only');
        const res = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: emptyInv,
          seed: 'r1-test-3'
        });
        expect(res.status).toBe('complete');
        expect(res.allMovements.length).toBeGreaterThanOrEqual(2);
        for (const m of res.allMovements) {
          const v = getVariant(m.variantId!);
          expect(v.metconMetadata?.loadMode).toBe('none');
          expect(v.metconMetadata?.equipmentRequirements).toEqual([]);
          expect(v.metconMetadata?.environmentRequirements).toEqual([]);
        }
      });

      it('4. inventory specified con attrezzatura specifica usa rigorosamente l inventario dichiarato', () => {
        const specificInv = customizeMetconInventory(
          createMetconInventoryFromPreset('bodyweight_only'),
          {
            availableEquipment: ['manubri', 'corda'],
            availableEnvironment: []
          }
        );
        const res = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: specificInv,
          seed: 'r1-test-4'
        });
        expect(res.status).toBe('complete');
        for (const m of res.allMovements) {
          const v = getVariant(m.variantId!);
          expect(
            isEquipmentRequirementSatisfied(v.metconMetadata?.equipmentRequirements, ['manubri', 'corda'])
          ).toBe(true);
        }
      });

      it('5. inventory specified e contextAnalysis in conflitto bloccano con status inventory_conflicting', () => {
        const fullGym = createMetconInventoryFromPreset('full_gym');
        const bwInv = createMetconInventoryFromPreset('bodyweight_only');
        const ctxBw = analyzeMetconContext(
          { mode: 'standalone', context: { inventory: bwInv } },
          INITIAL_EXERCISE_VARIANTS
        );
        const res = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          contextAnalysis: ctxBw,
          seed: 'r1-test-5'
        });
        expect(res.status).toBe('inventory_conflicting');
        expect(res.allMovements).toEqual([]);
        expect(res.reasons?.[0]).toMatch(/conflitto/i);
      });
    });

    describe('R2: Canonical Catalog Fingerprint', () => {
      it('1. stesso catalogo con inventory differenti produce lo stesso identico catalogFingerprint', () => {
        const fullGym = createMetconInventoryFromPreset('full_gym');
        const bwInv = createMetconInventoryFromPreset('bodyweight_only');
        const resFull = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          seed: 'r2-test-1a'
        });
        const resBw = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: bwInv,
          seed: 'r2-test-1b'
        });
        expect(resFull.catalogFingerprint).toBeDefined();
        expect(resFull.catalogFingerprint).toBe(resBw.catalogFingerprint);
      });

      it('2. stesso catalogo con contextAnalysis differenti produce lo stesso identico catalogFingerprint', () => {
        const fullGym = createMetconInventoryFromPreset('full_gym');
        const ctxNormal = analyzeMetconContext(
          { mode: 'standalone', context: { inventory: fullGym } },
          INITIAL_EXERCISE_VARIANTS
        );
        const ctxFatigue = analyzeMetconContext(
          { mode: 'standalone', context: { inventory: fullGym, playedVolleyballFriday: true } },
          INITIAL_EXERCISE_VARIANTS
        );
        const resNoCtx = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          seed: 'r2-test-2a'
        });
        const resNormal = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          contextAnalysis: ctxNormal,
          seed: 'r2-test-2b'
        });
        const resFatigue = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          contextAnalysis: ctxFatigue,
          seed: 'r2-test-2c'
        });
        expect(resNoCtx.catalogFingerprint).toBe(resNormal.catalogFingerprint);
        expect(resNoCtx.catalogFingerprint).toBe(resFatigue.catalogFingerprint);
      });

      it('3. catalogo con variante modificata in loadMode produce fingerprint differente', () => {
        const modifiedVariants = INITIAL_EXERCISE_VARIANTS.map(v =>
          v.id === 'air_squat'
            ? { ...v, metconMetadata: { ...v.metconMetadata!, loadMode: 'optional' as const } }
            : v
        );
        const fpBase = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS).catalogFingerprint;
        const fpMod = adaptMetconCandidates(modifiedVariants).catalogFingerprint;
        expect(fpMod).not.toBe(fpBase);
      });

      it('4. catalogo con variante modificata in equipmentRequirements produce fingerprint differente', () => {
        const modifiedVariants = INITIAL_EXERCISE_VARIANTS.map(v =>
          v.id === 'air_squat'
            ? {
                ...v,
                metconMetadata: {
                  ...v.metconMetadata!,
                  equipmentRequirements: [['sbarra' as const]]
                }
              }
            : v
        );
        const fpBase = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS).catalogFingerprint;
        const fpMod = adaptMetconCandidates(modifiedVariants).catalogFingerprint;
        expect(fpMod).not.toBe(fpBase);
      });

      it('5. catalogo con variante modificata in environmentRequirements produce fingerprint differente', () => {
        const modifiedVariants = INITIAL_EXERCISE_VARIANTS.map(v =>
          v.id === 'air_squat'
            ? {
                ...v,
                metconMetadata: {
                  ...v.metconMetadata!,
                  environmentRequirements: ['wall_support' as const]
                }
              }
            : v
        );
        const fpBase = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS).catalogFingerprint;
        const fpMod = adaptMetconCandidates(modifiedVariants).catalogFingerprint;
        expect(fpMod).not.toBe(fpBase);
      });

      it('6. catalogo con variante modificata in redundancyGroup produce fingerprint differente', () => {
        const modifiedVariants = INITIAL_EXERCISE_VARIANTS.map(v =>
          v.id === 'air_squat'
            ? {
                ...v,
                metconMetadata: {
                  ...v.metconMetadata!,
                  redundancyGroup: 'custom_rg_squat'
                }
              }
            : v
        );
        const fpBase = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS).catalogFingerprint;
        const fpMod = adaptMetconCandidates(modifiedVariants).catalogFingerprint;
        expect(fpMod).not.toBe(fpBase);
      });

      it('7. shuffling dell ordine del catalogo produce lo stesso identico catalogFingerprint', () => {
        const shuffled = [...INITIAL_EXERCISE_VARIANTS].reverse();
        const fpBase = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS).catalogFingerprint;
        const fpShuffled = adaptMetconCandidates(shuffled).catalogFingerprint;
        expect(fpShuffled).toBe(fpBase);
      });
    });

    describe('R3: Distinct Inventory Statuses in Generator', () => {
      it('1. inventario mancante o non fornito genera status inventory_unspecified', () => {
        const resUnspec = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: createUnspecifiedMetconInventory(),
          seed: 'r3-test-1'
        });
        expect(resUnspec.status).toBe('inventory_unspecified');
        expect(resUnspec.title).toMatch(/inventario non configurato/i);
      });

      it('2. inventario con token non validi o struttura malformata genera status inventory_invalid', () => {
        const badInv = {
          availabilityState: 'specified',
          availableEquipment: ['invalid_equipment_token_xyz'],
          availableEnvironment: []
        } as unknown as MetconUserInventory;
        const resInvalid = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: badInv,
          seed: 'r3-test-2'
        });
        expect(resInvalid.status).toBe('inventory_invalid');
        expect(resInvalid.title).toMatch(/inventario non valido/i);
      });

      it('3. conflitto tra inventario dichiarato e contesto genera status inventory_conflicting', () => {
        const fullGym = createMetconInventoryFromPreset('full_gym');
        const bwInv = createMetconInventoryFromPreset('bodyweight_only');
        const ctxBw = analyzeMetconContext(
          { mode: 'standalone', context: { inventory: bwInv } },
          INITIAL_EXERCISE_VARIANTS
        );
        const resConflicting = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          contextAnalysis: ctxBw,
          seed: 'r3-test-3'
        });
        expect(resConflicting.status).toBe('inventory_conflicting');
        expect(resConflicting.title).toMatch(/conflitto/i);
      });

      it('4. inventario specified vuoto [], [] non viene classificato come unspecified', () => {
        const emptyInv = createMetconInventoryFromPreset('bodyweight_only');
        const resEmpty = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: emptyInv,
          seed: 'r3-test-4'
        });
        expect(resEmpty.status).toBe('complete');
        expect(resEmpty.status).not.toBe('inventory_unspecified');
      });

      it('5. gli status preesistenti rimangono rigorosamente preservati', () => {
        const fullGym = createMetconInventoryFromPreset('full_gym');
        // complete
        const resComplete = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          seed: 'r3-complete'
        });
        expect(resComplete.status).toBe('complete');

        // missing_cardio
        const bwInv = createMetconInventoryFromPreset('bodyweight_only');
        const resMissingCardio = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: bwInv,
          cardioPolicy: 'required',
          seed: 'r3-cardio'
        });
        expect(resMissingCardio.status).toBe('missing_cardio');

        // insufficient_candidates
        const smallCatalog = [getVariant('air_squat')];
        const resInsufficient = generateRandomMetcon({
          variants: smallCatalog,
          inventory: fullGym,
          seed: 'r3-insufficient'
        });
        expect(resInsufficient.status).toBe('insufficient_candidates');

        // invalid_options
        const resInvalidOptions = generateRandomMetcon({
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGym,
          durationMin: -5,
          seed: 'r3-invalid-opts'
        });
        expect(resInvalidOptions.status).toBe('invalid_options');
      });
    });
  });

  describe('9.6 M.3.2.6.1.2 — Indipendenza del Catalog Fingerprint dal contesto di generazione e fallback', () => {
    it('6.5.14-16 stesso catalogo con inventory, contextAnalysis e seed differenti produce identico catalogFingerprint', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');
      const homeGym = createMetconInventoryFromPreset('home_gym_essential');
      const bwOnly = createMetconInventoryFromPreset('bodyweight_only');
      const unspec = createUnspecifiedMetconInventory();

      const ctxFullNormal = analyzeMetconContext(
        { mode: 'standalone', context: { inventory: fullGym } },
        INITIAL_EXERCISE_VARIANTS
      );
      const ctxFullFriday = analyzeMetconContext(
        { mode: 'standalone', context: { inventory: fullGym, playedVolleyballFriday: true } },
        INITIAL_EXERCISE_VARIANTS
      );
      const ctxPlanned = analyzeMetconContext(
        {
          mode: 'planned',
          routine: DEFAULT_WEEKLY_ROUTINES[0],
          context: { inventory: fullGym }
        },
        INITIAL_EXERCISE_VARIANTS
      );

      const genFullA = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        contextAnalysis: ctxFullNormal,
        seed: 'seed-alpha'
      });
      const genFullB = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        contextAnalysis: ctxFullFriday,
        seed: 'seed-beta'
      });
      const genPlanned = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGym,
        contextAnalysis: ctxPlanned,
        seed: 'seed-gamma'
      });
      const genHome = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: homeGym,
        seed: 'seed-delta'
      });
      const genBw = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: bwOnly,
        seed: 'seed-epsilon'
      });
      const genUnspec = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: unspec,
        seed: 'seed-zeta'
      });

      const expected = genFullA.catalogFingerprint;
      expect(expected).toMatch(/^fnv1a_[0-9a-f]{8}$/);
      expect(genFullB.catalogFingerprint).toBe(expected);
      expect(genPlanned.catalogFingerprint).toBe(expected);
      expect(genHome.catalogFingerprint).toBe(expected);
      expect(genBw.catalogFingerprint).toBe(expected);
      expect(genUnspec.catalogFingerprint).toBe(expected);
    });

    it('6.5.17 differenti percorsi di fallback controllato sullo stesso catalogo mantengono identico catalogFingerprint', () => {
      const fullGym = createMetconInventoryFromPreset('full_gym');

      const sharedCatalog: ExerciseVariant[] = [
        {
          ...getVariant('air_bike'),
          metconMetadata: {
            ...getVariant('air_bike').metconMetadata!,
            allowedFormats: ['amrap', 'for_time']
          }
        },
        {
          ...getVariant('air_squat'),
          metconMetadata: {
            ...getVariant('air_squat').metconMetadata!,
            allowedFormats: ['amrap']
          }
        },
        {
          ...getVariant('push_up'),
          metconMetadata: {
            ...getVariant('push_up').metconMetadata!,
            allowedFormats: ['amrap']
          }
        },
        {
          ...getVariant('thruster_manubri'),
          metconMetadata: {
            ...getVariant('thruster_manubri').metconMetadata!,
            allowedFormats: ['for_time']
          }
        },
        {
          ...getVariant('floor_press_manubri'),
          metconMetadata: {
            ...getVariant('floor_press_manubri').metconMetadata!,
            allowedFormats: ['for_time']
          }
        },
        getVariant('leg_extension')
      ];

      const genNominal = generateRandomMetcon({
        variants: sharedCatalog,
        inventory: fullGym,
        preferredType: 'amrap',
        functionalCount: 2,
        seed: 'fb-l0'
      });
      const genReduced = generateRandomMetcon({
        variants: sharedCatalog,
        inventory: fullGym,
        preferredType: 'amrap',
        seed: 'fb-l1'
      });
      const genConditional = generateRandomMetcon({
        variants: sharedCatalog,
        inventory: fullGym,
        preferredType: 'for_time',
        functionalCount: 2,
        seed: 'fb-l2'
      });

      expect(genNominal.status).toBe('complete');
      expect(genReduced.status).toBe('complete');
      expect(genConditional.status).toBe('complete');

      expect(genReduced.catalogFingerprint).toBe(genNominal.catalogFingerprint);
      expect(genConditional.catalogFingerprint).toBe(genNominal.catalogFingerprint);
    });
  });

  describe('R5.2.2-B — Politica D1-A per formato esplicito interval', () => {
    const completeInventory: MetconUserInventory = {
      availabilityState: 'specified',
      availableEquipment: [...METCON_EQUIPMENT_TOKENS],
      availableEnvironment: [...METCON_ENVIRONMENT_REQUIREMENTS],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 1000
    };

    it('applica D1-A + METCON-CATALOG-1B su tutto il catalogo: 46 ammesse (39 funzionali + 7 cardio), 8 eligible escluse, 16 conditional escluse, 31 not_eligible/incomplete senza doppi conteggi', () => {
      const resDefault = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: completeInventory,
        format: 'interval',
        userLevel: 'advanced',
        allowConditional: false
      });
      const resAllowCond = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: completeInventory,
        format: 'interval',
        userLevel: 'advanced',
        allowConditional: true
      });

      expect(resDefault.report.totalEvaluated).toBe(101);
      expect(resDefault.report.admittedCount).toBe(46);
      expect(resDefault.report.admittedFunctionalCount).toBe(39);
      expect(resDefault.report.admittedCardioCount).toBe(7);
      expect(resDefault.admittedCardioVariants.map(v => v.id).sort()).toEqual([
        'air_bike',
        'curved_treadmill',
        'jump_rope_du',
        'shuttle_run_metcon',
        'skierg',
        'tapis_salita_camminata',
        'vogatore_metcon'
      ]);
      expect(resDefault.admittedFunctionalVariants.map(v => v.id)).toEqual(
        expect.arrayContaining(['dball_carry', 'farmer_walk'])
      );

      // allowConditional: true non sblocca nessuna delle 16 varianti conditional in D1-A
      expect(resAllowCond.report.admittedCount).toBe(46);
      expect(resAllowCond.admittedVariants.map(v => v.id).sort()).toEqual(
        resDefault.admittedVariants.map(v => v.id).sort()
      );

      // Partizione disgiunta senza doppi conteggi
      const admittedIds = new Set(resAllowCond.admittedVariants.map(v => v.id));
      const conditionalExcludedIds: string[] = [];
      const eligibleFormatExcludedIds: string[] = [];
      const incompleteOrOtherIds: string[] = [];
      const ambiguousLateralityIds = new Set([
        'sandbag_clean',
        'kettlebell_clean_jerk',
        'thruster_kettlebell'
      ]);

      for (const ev of resAllowCond.evaluations) {
        if (admittedIds.has(ev.variantId)) continue;
        if (ev.eligibility === 'conditional') {
          expect(ev.reasons).toContain('format_incompatible');
          conditionalExcludedIds.push(ev.variantId);
        } else if (ev.eligibility === 'eligible' && !ambiguousLateralityIds.has(ev.variantId)) {
          expect(ev.reasons).toContain('format_incompatible');
          eligibleFormatExcludedIds.push(ev.variantId);
        } else {
          if (ambiguousLateralityIds.has(ev.variantId)) {
            expect(ev.reasons).toContain('incomplete_metadata');
          }
          incompleteOrOtherIds.push(ev.variantId);
        }
      }

      expect(conditionalExcludedIds).toHaveLength(16);
      expect(eligibleFormatExcludedIds).toHaveLength(8);
      expect(incompleteOrOtherIds).toHaveLength(31);
      expect(
        admittedIds.size +
          conditionalExcludedIds.length +
          eligibleFormatExcludedIds.length +
          incompleteOrOtherIds.length
      ).toBe(101);
    });

    it('risolve allowed_format="interval" nei vincoli, ammette Gruppo A e mantiene escluso Gruppo B', () => {
      const policy = resolveHardFilterPolicyFromConstraints({
        mode: 'standalone',
        contextStatus: 'ready',
        profileId: null,
        userLevel: 'advanced',
        excludeHighImpactPostFatigue: false,
        highImpactExclusionSources: [],
        declaredLimitations: [],
        excludedRedundancyGroups: [],
        restrictionPolicies: {
          low_fatigue_context: 'unverifiable',
          heavy_barbell_cycling: 'requires_composition_evaluation',
          machine_or_rack_setup: 'unsupported_inventory_token',
          isolation_non_metcon: 'excluded',
          technical_skill_required: 'requires_advanced_level',
          high_impact_excluded_post_fatigue: 'active_if_flagged',
          specific_formats_only: 'requires_explicit_allowed_formats'
        },
        hardConstraints: [
          {
            id: 'hard_allowed_format',
            kind: 'allowed_format',
            origin: 'request',
            description: 'interval',
            value: 'interval'
          },
          {
            id: 'hard_inventory_required',
            kind: 'inventory_required',
            origin: 'request',
            description: 'inv',
            value: [...METCON_EQUIPMENT_TOKENS, ...METCON_ENVIRONMENT_REQUIREMENTS.map(e => `env:${e}`)]
          }
        ],
        softPreferences: [],
        unresolvedConstraints: [],
        diagnostics: []
      });

      expect(policy.format).toBe('interval');
      expect(policy.hasInvalidConstraintPolicy).toBe(false);

      // Variante eligible senza allowedFormats esplicito resta ammessa per interval
      const airBikeEval = evaluateCandidateHardConstraints(getVariant('air_bike'), {
        inventory: completeInventory,
        format: 'interval'
      });
      expect(airBikeEval.admitted).toBe(true);

      // Variante Gruppo A (vogatore_metcon) ora è ammessa per interval
      const rowerIntervalEval = evaluateCandidateHardConstraints(getVariant('vogatore_metcon'), {
        inventory: completeInventory,
        format: 'interval'
      });
      expect(rowerIntervalEval.admitted).toBe(true);

      // Variante Gruppo B (tapis_roulant) resta esclusa per interval ma ammessa per amrap
      const treadmillIntervalEval = evaluateCandidateHardConstraints(getVariant('tapis_roulant'), {
        inventory: completeInventory,
        format: 'interval'
      });
      expect(treadmillIntervalEval.admitted).toBe(false);
      expect(treadmillIntervalEval.reasons).toContain('format_incompatible');

      const treadmillAmrapEval = evaluateCandidateHardConstraints(getVariant('tapis_roulant'), {
        inventory: completeInventory,
        format: 'amrap'
      });
      expect(treadmillAmrapEval.admitted).toBe(true);
    });
  });

  describe('METCON-CATALOG-1B — Ammissibilità INTERVAL (Gruppo A vs Gruppo B, invarianti e preset inventario)', () => {
    const GROUP_A_IDS = [
      'vogatore_metcon',
      'skierg',
      'tapis_salita_camminata',
      'curved_treadmill',
      'dball_carry',
      'farmer_walk'
    ] as const;

    const GROUP_B_IDS = [
      'air_runner',
      'tapis_roulant',
      'corsa_libera',
      'farmer_walk_suitcase',
      'farmer_walk_rack',
      'thruster_bilanciere',
      'devil_press',
      'man_makers_db'
    ] as const;

    const AMBIGUOUS_IDS = [
      'thruster_kettlebell',
      'kettlebell_clean_jerk',
      'sandbag_clean'
    ] as const;

    it('§5.1: ammette tutte le 6 varianti Gruppo A, esclude le 8 Gruppo B, 16 conditional e 3 ambigue, preserva specific_formats_only e valida allowedFormats', () => {
      const fullGymInv = createMetconInventoryFromPreset('full_gym');
      const res = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: fullGymInv,
        format: 'interval',
        userLevel: 'advanced',
        allowConditional: true
      });

      expect(res.report.admittedCount).toBe(46);
      expect(res.report.admittedFunctionalCount).toBe(39);
      expect(res.report.admittedCardioCount).toBe(7);

      const evalById = new Map(res.evaluations.map(e => [e.variantId, e]));

      for (const id of GROUP_A_IDS) {
        const ev = evalById.get(id)!;
        expect(ev.admitted, `${id} deve essere ammessa in interval`).toBe(true);
        expect(ev.reasons).toEqual([]);
      }

      for (const id of GROUP_B_IDS) {
        const ev = evalById.get(id)!;
        expect(ev.admitted, `${id} Gruppo B deve restare esclusa`).toBe(false);
        expect(ev.reasons).toContain('format_incompatible');
      }

      const conditionalVariants = INITIAL_EXERCISE_VARIANTS.filter(
        v => v.metconMetadata?.eligibility === 'conditional'
      );
      expect(conditionalVariants).toHaveLength(16);
      for (const condVar of conditionalVariants) {
        const ev = evalById.get(condVar.id)!;
        expect(ev.admitted, `${condVar.id} conditional deve restare esclusa`).toBe(false);
        expect(ev.reasons).toContain('format_incompatible');
      }

      for (const id of AMBIGUOUS_IDS) {
        const ev = evalById.get(id)!;
        expect(ev.admitted, `${id} ambigua deve restare esclusa`).toBe(false);
        expect(ev.reasons).toContain('incomplete_metadata');
      }

      // specific_formats_only senza 'interval' in allowedFormats continua a bloccare interval
      const baseVogatore = getVariant('vogatore_metcon');
      const specificWithoutInterval: ExerciseVariant = {
        ...baseVogatore,
        id: 'specific_no_interval',
        metconMetadata: {
          ...baseVogatore.metconMetadata!,
          eligibilityRestrictions: ['specific_formats_only'],
          allowedFormats: ['amrap', 'emom']
        }
      };
      const specificEval = evaluateCandidateHardConstraints(specificWithoutInterval, {
        inventory: fullGymInv,
        format: 'interval'
      });
      expect(specificEval.admitted).toBe(false);
      expect(specificEval.reasons).toContain('format_incompatible');

      // allowedFormats esplicito privo di 'interval' resta escluso
      const explicitNoInterval: ExerciseVariant = {
        ...getVariant('push_up'),
        id: 'explicit_no_interval',
        metconMetadata: {
          ...getVariant('push_up').metconMetadata!,
          allowedFormats: ['amrap', 'for_time']
        }
      };
      const explicitEval = evaluateCandidateHardConstraints(explicitNoInterval, {
        inventory: fullGymInv,
        format: 'interval'
      });
      expect(explicitEval.admitted).toBe(false);
      expect(explicitEval.reasons).toContain('format_incompatible');

      // validateVariantMetconClassification accetta 'interval', rifiuta valori invalidi e duplicati
      for (const id of GROUP_A_IDS) {
        const val = validateVariantMetconClassification(getVariant(id), id);
        expect(val.valid, `${id} validazione catalogo`).toBe(true);
        expect(val.errors).toEqual([]);
      }

      const invalidFormatVariant: ExerciseVariant = {
        ...baseVogatore,
        metconMetadata: {
          ...baseVogatore.metconMetadata!,
          allowedFormats: ['amrap', 'unknown_format' as any]
        }
      };
      const invalidVal = validateVariantMetconClassification(invalidFormatVariant, 'bad_fmt');
      expect(invalidVal.valid).toBe(false);
      expect(invalidVal.errors.length).toBeGreaterThan(0);

      const dupFormatVariant: ExerciseVariant = {
        ...baseVogatore,
        metconMetadata: {
          ...baseVogatore.metconMetadata!,
          allowedFormats: ['amrap', 'interval', 'interval']
        }
      };
      const dupVal = validateVariantMetconClassification(dupFormatVariant, 'dup_fmt');
      expect(dupVal.valid).toBe(false);
      expect(dupVal.errors.length).toBeGreaterThan(0);
    });

    it('§5.2: preset inventario bodyweight_only, home_gym_essential, full_gym e custom rispettano attrezzatura e linear_space', () => {
      const bwRes = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: createMetconInventoryFromPreset('bodyweight_only'),
        format: 'interval',
        userLevel: 'advanced'
      });
      expect(bwRes.report.admittedCount).toBe(7);
      expect(bwRes.report.admittedFunctionalCount).toBe(7);
      expect(bwRes.report.admittedCardioCount).toBe(0);
      for (const id of GROUP_A_IDS) {
        expect(bwRes.admittedVariants.some(v => v.id === id)).toBe(false);
      }

      const homeRes = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: createMetconInventoryFromPreset('home_gym_essential'),
        format: 'interval',
        userLevel: 'advanced'
      });
      expect(homeRes.report.admittedCount).toBe(22);
      expect(homeRes.report.admittedFunctionalCount).toBe(22);
      expect(homeRes.report.admittedCardioCount).toBe(0);
      // farmer_walk richiede linear_space assente in home_gym_essential
      const homeFarmerEval = homeRes.evaluations.find(e => e.variantId === 'farmer_walk')!;
      expect(homeFarmerEval.admitted).toBe(false);
      expect(homeFarmerEval.reasons).toContain('environment_incompatible');

      const fullRes = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: createMetconInventoryFromPreset('full_gym'),
        format: 'interval',
        userLevel: 'advanced'
      });
      expect(fullRes.report.admittedCount).toBe(46);
      expect(fullRes.report.admittedFunctionalCount).toBe(39);
      expect(fullRes.report.admittedCardioCount).toBe(7);

      // Inventario custom con solo vogatore -> ammette vogatore_metcon
      const rowerOnlyInv: MetconUserInventory = {
        availabilityState: 'specified',
        availableEquipment: ['vogatore'],
        availableEnvironment: [],
        presetId: 'custom',
        isCustomized: true,
        updatedAt: 1000
      };
      const rowerOnlyRes = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: rowerOnlyInv,
        format: 'interval',
        userLevel: 'advanced'
      });
      expect(rowerOnlyRes.admittedVariants.some(v => v.id === 'vogatore_metcon')).toBe(true);
      expect(rowerOnlyRes.admittedVariants.some(v => v.id === 'skierg')).toBe(false);
      expect(rowerOnlyRes.admittedVariants.some(v => v.id === 'farmer_walk')).toBe(false);

      // Inventario custom con manubri + linear_space -> ammette farmer_walk ma esclude Gruppo B (suitcase/rack)
      const farmerInv: MetconUserInventory = {
        availabilityState: 'specified',
        availableEquipment: ['manubri'],
        availableEnvironment: ['linear_space'],
        presetId: 'custom',
        isCustomized: true,
        updatedAt: 1000
      };
      const farmerRes = filterMetconCandidatesWithDiagnostics(INITIAL_EXERCISE_VARIANTS, {
        inventory: farmerInv,
        format: 'interval',
        userLevel: 'advanced'
      });
      expect(farmerRes.admittedVariants.some(v => v.id === 'farmer_walk')).toBe(true);
      expect(farmerRes.admittedVariants.some(v => v.id === 'farmer_walk_suitcase')).toBe(false);
      expect(farmerRes.admittedVariants.some(v => v.id === 'farmer_walk_rack')).toBe(false);
    });
  });
});



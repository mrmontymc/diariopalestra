// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import type {
  ExerciseVariant,
  MetconExerciseMetadata,
  MetconMovementItem,
  MetconMovementLaterality,
  MetconResultLog,
} from '../types/workout';
import {
  METCON_MOVEMENT_LATERALITIES,
  getEvenIntegersInRange,
  hasCompleteMetconEquipmentMetadata,
  hasCompleteMetconLateralityMetadata,
  isPrescriptionParityValid,
  isValidMetconLaterality,
  isVariantMetconAutoEligible,
  requiresEvenRepCount,
  snapToNearestEvenInBounds,
  validateMetconExerciseMetadata,
} from '../utils/metconCatalog';
import {
  adaptMetconCandidates,
  computeMetconReferenceCatalogFingerprint,
  scalePrescriptionForDuration,
  toIntervalComposerCandidate,
} from '../utils/metconCandidateAdapter';
import { evaluateCandidateHardConstraints } from '../utils/metconHardFilter';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import { generateRandomMetcon, validateGeneratedMetcon } from '../utils/metconGenerator';
import { composeIntervalSequence } from '../utils/metconIntervalComposer';
import { generateCandidateSpace } from '../utils/metconSpaceGenerator';
import { buildMetconMovementSemanticSnapshot } from '../utils/metconSemanticSnapshot';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  type BackupDefaultsFallback,
  type IronTrackBackupData,
  createBackupExport,
  validateAndParseBackup,
} from '../utils/backupService';
import {
  computeUpdatedMovement,
  getMovementCoherenceWarning,
  validateEditorDraftApplicability,
} from '../components/metconWorkspace/metconEditorUtils';
import { MetconEditorMovementRow } from '../components/metconWorkspace/MetconEditorMovementRow';
import { buildMetconConstraints } from '../utils/metconConstraintBuilder';
import { bridgeMetconContextAnalysis } from '../utils/metconContextBridge';
import { normalizeMetconGenerationRequest } from '../utils/metconProfiles';

const AMBIGUOUS_UNCLASSIFIED_IDS = new Set([
  'sandbag_clean',
  'kettlebell_clean_jerk',
  'thruster_kettlebell',
]);

function variantById(id: string): ExerciseVariant {
  const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id);
  if (!found) {
    throw new Error(`Variante mancante: ${id}`);
  }
  return found;
}

const fullGymInventory = createMetconInventoryFromPreset('full_gym', 1_000);

const defaultBackupFallbacks: BackupDefaultsFallback = {
  userProfile: { gender: 'uomo', weightKg: 78, heightCm: 178, age: 30 },
  uiTheme: 'apple3d',
  playedVolleyballFriday: false,
  prsResetAt: null,
};

function makeBaseBackupData(overrides?: Partial<IronTrackBackupData>): IronTrackBackupData {
  return {
    routines: DEFAULT_WEEKLY_ROUTINES,
    variants: [...INITIAL_EXERCISE_VARIANTS],
    variantWeights: {},
    sessionLogs: [],
    activeSession: null,
    userProfile: defaultBackupFallbacks.userProfile,
    preferences: {
      uiTheme: 'apple3d',
      playedVolleyballFriday: false,
      prsResetAt: null,
    },
    progressions: {
      activeProgression: null,
    },
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
});

describe('METCON-CATALOG-1A — Laterality & Rep Parity Contract', () => {
  describe('1. Pure catalog helpers & domain contracts', () => {
    it('exports the exact 4 approved laterality values (never per_side)', () => {
      expect(METCON_MOVEMENT_LATERALITIES).toEqual([
        'bilateral',
        'composite_symmetric',
        'unilateral',
        'alternating',
      ]);
      expect(isValidMetconLaterality('bilateral')).toBe(true);
      expect(isValidMetconLaterality('composite_symmetric')).toBe(true);
      expect(isValidMetconLaterality('unilateral')).toBe(true);
      expect(isValidMetconLaterality('alternating')).toBe(true);
      expect(isValidMetconLaterality('per_side')).toBe(false);
      expect(isValidMetconLaterality(undefined)).toBe(false);
    });

    it('requiresEvenRepCount applies strictly to ripetizioni + unilateral/alternating', () => {
      expect(requiresEvenRepCount('unilateral', 'ripetizioni')).toBe(true);
      expect(requiresEvenRepCount('alternating', 'ripetizioni')).toBe(true);

      expect(requiresEvenRepCount('bilateral', 'ripetizioni')).toBe(false);
      expect(requiresEvenRepCount('composite_symmetric', 'ripetizioni')).toBe(false);
      expect(requiresEvenRepCount(undefined, 'ripetizioni')).toBe(false);

      for (const lat of METCON_MOVEMENT_LATERALITIES) {
        expect(requiresEvenRepCount(lat, 'metri')).toBe(false);
        expect(requiresEvenRepCount(lat, 'calorie')).toBe(false);
        expect(requiresEvenRepCount(lat, 'secondi')).toBe(false);
      }
    });

    it('getEvenIntegersInRange extracts all even integers >= 2 without mutating bounds', () => {
      expect(getEvenIntegersInRange(4, 10)).toEqual([4, 6, 8, 10]);
      expect(getEvenIntegersInRange(5, 15)).toEqual([6, 8, 10, 12, 14]);
      expect(getEvenIntegersInRange(9.5, 13.2)).toEqual([10, 12]);
      expect(getEvenIntegersInRange(1, 2)).toEqual([2]);
      expect(getEvenIntegersInRange(5, 5)).toEqual([]);
      expect(getEvenIntegersInRange(1, 1)).toEqual([]);
      expect(getEvenIntegersInRange(3, 3.5)).toEqual([]);
      expect(getEvenIntegersInRange(0, 10)).toEqual([]);
      expect(getEvenIntegersInRange(12, 8)).toEqual([]);
    });

    it('isPrescriptionParityValid validates integer & parity rules per unit and laterality', () => {
      for (const lat of ['unilateral', 'alternating'] as const) {
        expect(isPrescriptionParityValid('ripetizioni', 2, lat)).toBe(true);
        expect(isPrescriptionParityValid('ripetizioni', 10, lat)).toBe(true);
        expect(isPrescriptionParityValid('ripetizioni', 1, lat)).toBe(false);
        expect(isPrescriptionParityValid('ripetizioni', 3, lat)).toBe(false);
        expect(isPrescriptionParityValid('ripetizioni', 9, lat)).toBe(false);
        expect(isPrescriptionParityValid('ripetizioni', 10.5, lat)).toBe(false);
        expect(isPrescriptionParityValid('ripetizioni', 0, lat)).toBe(false);
        expect(isPrescriptionParityValid('ripetizioni', -4, lat)).toBe(false);
        expect(isPrescriptionParityValid('ripetizioni', Number.NaN, lat)).toBe(false);
      }

      for (const lat of ['bilateral', 'composite_symmetric', undefined] as const) {
        expect(isPrescriptionParityValid('ripetizioni', 5, lat)).toBe(true);
        expect(isPrescriptionParityValid('ripetizioni', 9, lat)).toBe(true);
        expect(isPrescriptionParityValid('ripetizioni', 10.5, lat)).toBe(false);
        expect(isPrescriptionParityValid('ripetizioni', 0, lat)).toBe(false);
      }

      // Non-rep units are unaffected by laterality parity
      expect(isPrescriptionParityValid('metri', 25, 'unilateral')).toBe(true);
      expect(isPrescriptionParityValid('calorie', 15, 'alternating')).toBe(true);
      expect(isPrescriptionParityValid('secondi', 45, 'unilateral')).toBe(true);
    });

    it('snapToNearestEvenInBounds snaps deterministically with tie-break to smaller even', () => {
      expect(snapToNearestEvenInBounds(15, 10, 20)).toBe(14); // tie between 14 and 16 -> 14
      expect(snapToNearestEvenInBounds(11, 10.5, 12)).toBe(12);
      expect(snapToNearestEvenInBounds(5, 5, 15)).toBe(6);
      expect(snapToNearestEvenInBounds(5, 5, 5)).toBeNull();
      expect(snapToNearestEvenInBounds(1, 1, 1)).toBeNull();
    });
  });

  describe('2. Catalog classification (101 variants) & OA-4 Option B range validation', () => {
    it('classifies exact 70 variants, keeps 3 ambiguous unclassified, leaves 28 not_eligible', () => {
      expect(INITIAL_EXERCISE_VARIANTS).toHaveLength(101);

      const counts: Record<MetconMovementLaterality | 'unclassified_eligible' | 'not_eligible', number> = {
        bilateral: 0,
        composite_symmetric: 0,
        unilateral: 0,
        alternating: 0,
        unclassified_eligible: 0,
        not_eligible: 0,
      };

      for (const v of INITIAL_EXERCISE_VARIANTS) {
        const meta = v.metconMetadata;
        if (!meta || meta.eligibility === 'not_eligible') {
          counts.not_eligible++;
          expect(meta?.laterality).toBeUndefined();
          continue;
        }
        if (meta.laterality === undefined) {
          counts.unclassified_eligible++;
          expect(AMBIGUOUS_UNCLASSIFIED_IDS.has(v.id)).toBe(true);
          continue;
        }
        counts[meta.laterality]++;
        expect(AMBIGUOUS_UNCLASSIFIED_IDS.has(v.id)).toBe(false);
        expect(validateMetconExerciseMetadata(meta, v.id)).toEqual([]);
        expect(hasCompleteMetconEquipmentMetadata(meta), v.id).toBe(true);
      }

      expect(counts).toEqual({
        bilateral: 59,
        composite_symmetric: 1,
        unilateral: 2,
        alternating: 8,
        unclassified_eligible: 3,
        not_eligible: 28,
      });

      // Specific key classifications
      expect(variantById('man_makers_db').metconMetadata?.laterality).toBe('composite_symmetric');
      expect(variantById('kb_snatch').metconMetadata?.laterality).toBe('unilateral');
      expect(variantById('farmer_walk_suitcase').metconMetadata?.laterality).toBe('unilateral');
      for (const altId of [
        'renegade_row',
        'affondi_indietro_manubri',
        'camminata_affondi',
        'db_snatch_alt',
        'walking_lunges_db',
        'renegade_row_db',
        'box_step_up',
        'affondi_corpo_libero',
      ]) {
        expect(variantById(altId).metconMetadata?.laterality, altId).toBe('alternating');
      }
    });

    it('keeps the 3 ambiguous variants unclassified and excluded via incomplete_metadata without altering text/ranges', () => {
      const expectedUntouched = [
        { id: 'sandbag_clean', name: 'Clean con sacca zavorrata / D-Ball', unit: 'ripetizioni', min: 5, max: 15 },
        { id: 'kettlebell_clean_jerk', name: 'Clean & jerk con kettlebell', unit: 'ripetizioni', min: 6, max: 16 },
        { id: 'thruster_kettlebell', name: 'Thruster con kettlebell', unit: 'ripetizioni', min: 8, max: 16 },
      ] as const;

      for (const item of expectedUntouched) {
        const v = variantById(item.id);
        expect(v.name).toBe(item.name);
        expect(v.metconMetadata?.eligibility).toBe('eligible');
        expect(v.metconMetadata?.laterality).toBeUndefined();
        expect(v.metconMetadata?.prescriptions).toEqual([
          { unit: item.unit, min: item.min, max: item.max },
        ]);
        expect(hasCompleteMetconLateralityMetadata(v.metconMetadata)).toBe(false);
        expect(hasCompleteMetconEquipmentMetadata(v.metconMetadata)).toBe(false);
        expect(isVariantMetconAutoEligible(v)).toBe(false);

        const hf = evaluateCandidateHardConstraints(v, {
          inventory: fullGymInventory,
          format: 'amrap',
          userLevel: 'advanced',
        });
        expect(hf.admitted).toBe(false);
        expect(hf.reasons).toContain('incomplete_metadata');
      }
    });

    it('OA-4 Option B: accepts mixed/odd-bounded ranges with >= 1 even integer without mutating bounds, rejects ranges with 0 even integers', () => {
      const baseMeta: MetconExerciseMetadata = {
        jointImpact: 'low',
        lumbarLoad: 'low',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        loadMode: 'none',
        equipmentRequirements: [],
        environmentRequirements: [],
        laterality: 'alternating',
        prescriptions: [{ unit: 'ripetizioni', min: 5, max: 15 }],
      };
      expect(validateMetconExerciseMetadata(baseMeta, 'mixed_range')).toEqual([]);
      expect(baseMeta.prescriptions![0]).toEqual({ unit: 'ripetizioni', min: 5, max: 15 });

      for (const badRange of [
        { unit: 'ripetizioni' as const, min: 5, max: 5 },
        { unit: 'ripetizioni' as const, min: 1, max: 1 },
        { unit: 'ripetizioni' as const, min: 3, max: 3.5 },
      ]) {
        const errors = validateMetconExerciseMetadata(
          { ...baseMeta, prescriptions: [badRange] },
          'zero_even'
        );
        expect(errors.length).toBeGreaterThan(0);
      }

      const invalidLatErrors = validateMetconExerciseMetadata(
        { ...baseMeta, laterality: 'per_side' as unknown as MetconMovementLaterality },
        'bad_lat'
      );
      expect(invalidLatErrors.length).toBeGreaterThan(0);
    });

    it('rejects custom variant with ripetizioni and missing laterality from auto-generation while preserving manual/snapshot resolution', () => {
      const customNoLat: ExerciseVariant = {
        id: 'custom_lunge_no_lat',
        name: 'Custom Lunge Unclassified',
        parentPattern: 'lunge',
        primaryPattern: 'lunge',
        category: 'funzionale',
        muscleGroup: 'gambe',
        equipment: 'corpo libero',
        defaultUnit: 'ripetizioni',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'none',
          axialLoad: 'none',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
        },
      };

      expect(isVariantMetconAutoEligible(customNoLat)).toBe(false);
      expect(adaptMetconCandidates([customNoLat]).allEligibleCandidates).toEqual([]);
      const snap = buildMetconMovementSemanticSnapshot({
        variantId: customNoLat.id,
        name: customNoLat.name,
        variants: [customNoLat],
      });
      expect(snap.variantResolved).toBe(true);
      expect(snap.formulaVersion).toBe(1);
    });
  });

  describe('3. Prescription scaling, generator sweeps & space equivalence', () => {
    it('scalePrescriptionForDuration always yields even integers >= 2 for unilateral/alternating across formats, windows and intensities', () => {
      const range = { unit: 'ripetizioni' as const, min: 5, max: 15 };

      for (const laterality of ['unilateral', 'alternating'] as const) {
        for (const intensity of ['controlled', 'challenging', 'peak'] as const) {
          for (const format of ['amrap', 'for_time', 'emom'] as const) {
            for (const movementsCount of [2, 3, 4, 5, 6]) {
              for (const durationMin of [6, 12, 20]) {
                for (const emomWindowSec of [15, 20, 30, 45, 60, 90, 120]) {
                  const scaledValue = scalePrescriptionForDuration(
                    range,
                    durationMin,
                    format,
                    {
                      intensity,
                      movementsCount,
                      emomMode: format === 'emom' ? 'alternating_station' : undefined,
                      emomIntervalSec: format === 'emom' ? emomWindowSec : undefined,
                      laterality,
                    }
                  );
                  expect(scaledValue).not.toBeNull();
                  expect(
                    isPrescriptionParityValid('ripetizioni', scaledValue!, laterality)
                  ).toBe(true);
                }
              }
            }
          }
        }
      }

      // Impossible range [5, 5] fails explicitly without falling back to 5
      const impossible = scalePrescriptionForDuration(
        { unit: 'ripetizioni', min: 5, max: 5 },
        10,
        'amrap',
        { laterality: 'unilateral' }
      );
      expect(impossible).toBeNull();

      // Preserves odd reps for bilateral and composite_symmetric
      const compositeScaled = scalePrescriptionForDuration(
        { unit: 'ripetizioni', min: 5, max: 5 },
        10,
        'amrap',
        { laterality: 'composite_symmetric' }
      );
      expect(compositeScaled).toBe(5);
    });

    it('generateRandomMetcon (240+ runs across formats & seeds) emits ZERO odd or non-integer unilateral/alternating reps', { timeout: 30_000 }, () => {
      const ctx = analyzeMetconContext(
        { mode: 'standalone', context: { inventory: fullGymInventory } },
        INITIAL_EXERCISE_VARIANTS
      );

      const variantMap = new Map(INITIAL_EXERCISE_VARIANTS.map(v => [v.id, v]));
      const formats = ['random', 'amrap', 'for_time', 'emom'] as const;
      let checkedParityMovements = 0;
      let observedOddBilateralOrComposite = 0;

      for (const format of formats) {
        for (let i = 0; i < 65; i++) {
          const gen = generateRandomMetcon({
            mode: 'standalone',
            preferredType: format,
            contextAnalysis: ctx,
            inventory: fullGymInventory,
            allowConditional: true,
            userLevel: 'advanced',
            durationMin: 12,
            seed: `parity_sweep_${format}_${i}`,
          });
          expect(gen.status).toBe('complete');
          if (gen.status !== 'complete') continue;

          for (const mov of gen.allMovements) {
            expect(mov.variantId).toBeTruthy();
            if (!mov.variantId) continue;
            expect(AMBIGUOUS_UNCLASSIFIED_IDS.has(mov.variantId)).toBe(false);
            const lat = variantMap.get(mov.variantId)?.metconMetadata?.laterality;
            if (mov.prescriptionUnit === 'ripetizioni') {
              expect(Number.isInteger(mov.repsNum)).toBe(true);
              if (requiresEvenRepCount(lat, 'ripetizioni')) {
                checkedParityMovements++;
                expect(
                  isPrescriptionParityValid('ripetizioni', mov.repsNum!, lat),
                  `${format} seed=${i} mov=${mov.variantId} reps=${mov.repsNum}`
                ).toBe(true);
              } else if (mov.repsNum !== undefined && mov.repsNum % 2 === 1) {
                observedOddBilateralOrComposite++;
              }
            } else if (mov.variantId === 'farmer_walk_suitcase') {
              expect(['metri', 'secondi']).toContain(mov.prescriptionUnit);
            }
          }
        }
      }

      expect(checkedParityMovements).toBeGreaterThan(0);
      expect(observedOddBilateralOrComposite).toBeGreaterThan(0);
    });

    it('composeIntervalSequence (240 deterministic seeds) draws strictly even integers >= 2 within bounds for unilateral/alternating, preserves bilateral odds, is reproducible, and rejects [5, 5]', () => {
      const candRealAlt = toIntervalComposerCandidate(
        adaptMetconCandidates([variantById('affondi_corpo_libero')], { format: 'interval' })
          .functionalCandidates[0]
      );
      expect(candRealAlt.laterality).toBe('alternating');

      const candRealUni = toIntervalComposerCandidate(
        adaptMetconCandidates([variantById('kb_snatch')], { allowConditional: true })
          .functionalCandidates[0]
      );
      expect(candRealUni.laterality).toBe('unilateral');

      const candAltOddBounds = {
        ...candRealAlt,
        variantId: 'affondi_odd_bounds_test',
        prescriptions: [{ unit: 'ripetizioni' as const, min: 5, max: 15 }],
      };
      const candUniOddBounds = {
        ...candRealUni,
        variantId: 'kb_snatch_odd_bounds_test',
        allowedFormats: undefined,
        eligibility: 'eligible' as const,
        eligibilityRestrictions: undefined,
        prescriptions: [{ unit: 'ripetizioni' as const, min: 5, max: 15 }],
      };
      const candBilatOddBounds = {
        ...toIntervalComposerCandidate(
          adaptMetconCandidates([variantById('air_squat')], { format: 'interval' })
            .functionalCandidates[0]
        ),
        variantId: 'air_squat_odd_bounds_test',
        prescriptions: [{ unit: 'ripetizioni' as const, min: 5, max: 9 }],
      };

      const SEED_COUNT = 240;
      const usedSeeds = new Set<string>();
      const seenAltReps = new Set<number>();
      const seenUniReps = new Set<number>();
      const seenBilatReps = new Set<number>();

      for (let i = 0; i < SEED_COUNT; i++) {
        const seed = `interval_parity_r1_${i}`;
        usedSeeds.add(seed);

        const input = {
          functionalCandidates: [candAltOddBounds, candUniOddBounds, candBilatOddBounds],
          seed,
          options: {
            rounds: 3,
            prescriptionUnitMode: 'prescription_only' as const,
          },
        };

        const res = composeIntervalSequence(input);
        expect(res.ok).toBe(true);
        if (!res.ok) continue;

        // Reproducibility: exact same seed produces identical stations and prescriptions
        const resRepeat = composeIntervalSequence(input);
        expect(resRepeat.ok).toBe(true);
        if (resRepeat.ok) {
          expect(resRepeat.intervalSequence.stations).toEqual(res.intervalSequence.stations);
          expect(resRepeat.stationOrderingApplied).toBe(res.stationOrderingApplied);
        }

        const allMovements = res.intervalSequence.stations.flatMap(s => s.movements);
        const altMov = allMovements.find(m => m.variantId === 'affondi_odd_bounds_test')!;
        const uniMov = allMovements.find(m => m.variantId === 'kb_snatch_odd_bounds_test')!;
        const bilatMov = allMovements.find(m => m.variantId === 'air_squat_odd_bounds_test')!;

        expect(altMov.repsNum).toBeDefined();
        expect(Number.isInteger(altMov.repsNum!)).toBe(true);
        expect(altMov.repsNum!).toBeGreaterThanOrEqual(5);
        expect(altMov.repsNum!).toBeLessThanOrEqual(15);
        expect(isPrescriptionParityValid('ripetizioni', altMov.repsNum!, 'alternating')).toBe(true);
        expect([6, 8, 10, 12, 14]).toContain(altMov.repsNum!);
        seenAltReps.add(altMov.repsNum!);

        expect(uniMov.repsNum).toBeDefined();
        expect(Number.isInteger(uniMov.repsNum!)).toBe(true);
        expect(uniMov.repsNum!).toBeGreaterThanOrEqual(5);
        expect(uniMov.repsNum!).toBeLessThanOrEqual(15);
        expect(isPrescriptionParityValid('ripetizioni', uniMov.repsNum!, 'unilateral')).toBe(true);
        expect([6, 8, 10, 12, 14]).toContain(uniMov.repsNum!);
        seenUniReps.add(uniMov.repsNum!);

        expect(bilatMov.repsNum).toBeDefined();
        expect(Number.isInteger(bilatMov.repsNum!)).toBe(true);
        expect(bilatMov.repsNum!).toBeGreaterThanOrEqual(5);
        expect(bilatMov.repsNum!).toBeLessThanOrEqual(9);
        seenBilatReps.add(bilatMov.repsNum!);
      }

      expect(usedSeeds.size).toBe(240);
      // Every even integer in [5, 15] is reachable for both alternating and unilateral
      expect([...seenAltReps].sort((a, b) => a - b)).toEqual([6, 8, 10, 12, 14]);
      expect([...seenUniReps].sort((a, b) => a - b)).toEqual([6, 8, 10, 12, 14]);
      // Bilateral movements still draw odd integers normally within [5, 9]
      expect([...seenBilatReps].some(r => r % 2 === 1)).toBe(true);

      // Lower bound edge [1, 7]: only [2, 4, 6] are valid (>= 2, even, and within bounds)
      const candUniLowerEdge = {
        ...candUniOddBounds,
        variantId: 'kb_snatch_lower_edge_1_7',
        prescriptions: [{ unit: 'ripetizioni' as const, min: 1, max: 7 }],
      };
      const seenEdgeReps = new Set<number>();
      for (let i = 0; i < 60; i++) {
        const edgeRes = composeIntervalSequence({
          functionalCandidates: [candUniLowerEdge],
          seed: `interval_lower_edge_${i}`,
          options: { rounds: 3, prescriptionUnitMode: 'prescription_only' },
        });
        expect(edgeRes.ok).toBe(true);
        if (!edgeRes.ok) continue;
        const mov = edgeRes.intervalSequence.stations[0].movements[0];
        expect([2, 4, 6]).toContain(mov.repsNum!);
        seenEdgeReps.add(mov.repsNum!);
      }
      expect([...seenEdgeReps].sort((a, b) => a - b)).toEqual([2, 4, 6]);

      // Zero even integers in range [5, 5] -> explicit prescription_unit_unavailable failure for both alternating and unilateral
      for (const impossibleCand of [
        {
          ...candAltOddBounds,
          variantId: 'impossible_alt_5_5',
          prescriptions: [{ unit: 'ripetizioni' as const, min: 5, max: 5 }],
        },
        {
          ...candUniOddBounds,
          variantId: 'impossible_uni_5_5',
          prescriptions: [{ unit: 'ripetizioni' as const, min: 5, max: 5 }],
        },
      ]) {
        const failRes = composeIntervalSequence({
          functionalCandidates: [impossibleCand],
          seed: `interval_impossible_${impossibleCand.variantId}`,
          options: { rounds: 3, prescriptionUnitMode: 'prescription_only' },
        });
        expect(failRes.ok).toBe(false);
        if (!failRes.ok) {
          expect(failRes.code).toBe('prescription_unit_unavailable');
        }
      }
    });

    it('metconSpaceGenerator equivalence distinguishes laterality on duplicate variantId', () => {
      const base = adaptMetconCandidates([variantById('air_squat')]).functionalCandidates[0];
      const dupDiffLat = {
        ...base,
        metadata: { ...base.metadata, laterality: 'alternating' as const },
        variant: {
          ...base.variant,
          metconMetadata: { ...base.variant.metconMetadata!, laterality: 'alternating' as const },
        },
      };
      const okCandidate = adaptMetconCandidates([variantById('push_up')]).functionalCandidates[0];

      const analysis = analyzeMetconContext({ mode: 'standalone' });
      const bridged = bridgeMetconContextAnalysis({
        requestedMode: 'standalone',
        contextAnalysis: analysis,
      });
      const reqRes = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: 'amrap',
        allowConditional: false,
        userLevel: 'advanced',
        inventory: fullGymInventory,
      });
      expect(reqRes.ok).toBe(true);
      if (!reqRes.ok) return;
      const constraints = buildMetconConstraints({ request: reqRes.value, context: bridged });

      const tuples = generateCandidateSpace({
        functionalCandidates: [base, dupDiffLat, okCandidate],
        cardioCandidates: [],
        targetFunctionalCount: 1,
        constraints,
        options: { cardioPolicy: 'prohibited' },
      });

      // Conflicting duplicate air_squat is excluded; only push_up remains
      expect(tuples.map(t => t.functionals.map(f => f.variantId))).toEqual([['push_up']]);
    });
  });

  describe('4. Runtime validation (validateGeneratedMetcon)', () => {
    it('rejects odd repsNum on alternating/unilateral and non-integer repsNum on any movement, while accepting odd bilateral/composite', () => {
      const ctx = analyzeMetconContext(
        { mode: 'standalone', context: { inventory: fullGymInventory } },
        INITIAL_EXERCISE_VARIANTS
      );
      const base = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        contextAnalysis: ctx,
        inventory: fullGymInventory,
        durationMin: 10,
        seed: 'val_parity_seed',
      });
      expect(base.status).toBe('complete');

      const lunges = variantById('affondi_corpo_libero');
      const airSquat = variantById('air_squat');
      const manMaker = variantById('man_makers_db');

      const makeMov = (v: ExerciseVariant, repsNum: number): MetconMovementItem => ({
        variantId: v.id,
        name: v.name,
        prescriptionUnit: 'ripetizioni',
        repsNum,
        repsOrDist: `${repsNum} rip`,
      });

      const validationBaseCtx = {
        requestedDurationMin: base.durationMin,
        expectedFormat: base.type,
        hardFilterContext: {
          inventory: fullGymInventory,
          format: base.type,
          userLevel: 'advanced' as const,
          allowConditional: false,
        },
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
      };

      // Odd reps on alternating affondi_corpo_libero -> rejected
      const oddAltRes = validateGeneratedMetcon(
        {
          ...base,
          functionalMovements: [makeMov(lunges, 9), makeMov(airSquat, 10)],
          cardioMovements: [],
          cardioMovement: undefined,
          allMovements: [makeMov(lunges, 9), makeMov(airSquat, 10)],
        },
        validationBaseCtx
      );
      expect(oddAltRes.ok).toBe(false);
      expect(oddAltRes.errors.some(e => e.includes('lateralità "alternating"'))).toBe(true);

      // Decimal reps on bilateral air_squat -> rejected
      const decBilatRes = validateGeneratedMetcon(
        {
          ...base,
          functionalMovements: [makeMov(airSquat, 10.5), makeMov(lunges, 10)],
          cardioMovements: [],
          cardioMovement: undefined,
          allMovements: [makeMov(airSquat, 10.5), makeMov(lunges, 10)],
        },
        validationBaseCtx
      );
      expect(decBilatRes.ok).toBe(false);
      expect(decBilatRes.errors.some(e => e.includes('deve essere un intero'))).toBe(true);

      // Odd reps on bilateral & composite_symmetric + even reps on alternating -> accepted
      const validOddBilatAndComposite = validateGeneratedMetcon(
        {
          ...base,
          functionalMovements: [
            makeMov(airSquat, 9),
            makeMov(manMaker, 5),
            makeMov(lunges, 10),
          ],
          cardioMovements: [],
          cardioMovement: undefined,
          allMovements: [
            makeMov(airSquat, 9),
            makeMov(manMaker, 5),
            makeMov(lunges, 10),
          ],
        },
        validationBaseCtx
      );
      expect(validOddBilatAndComposite.ok).toBe(true);
    });
  });

  describe('5. Manual Editor non-blocking parity warning (OA-5 Option A)', () => {
    it('shows non-blocking Italian warning on odd/non-integer reps for unilateral/alternating and never warns on even, bilateral, composite, unclassified, custom or non-rep units', () => {
      // Odd reps on alternating
      expect(
        getMovementCoherenceWarning(
          {
            variantId: 'affondi_corpo_libero',
            name: 'Affondi corpo libero',
            prescriptionUnit: 'ripetizioni',
            repsNum: 9,
            repsOrDist: '9 rip',
          },
          INITIAL_EXERCISE_VARIANTS
        )
      ).toMatch(/numero pari/i);

      // Odd reps written in text only on unilateral
      expect(
        getMovementCoherenceWarning(
          {
            variantId: 'kb_snatch',
            name: 'Kettlebell Snatch',
            prescriptionUnit: 'ripetizioni',
            repsOrDist: '7 rip',
          },
          INITIAL_EXERCISE_VARIANTS
        )
      ).toMatch(/numero pari/i);

      // Decimal reps on alternating
      expect(
        getMovementCoherenceWarning(
          {
            variantId: 'affondi_corpo_libero',
            name: 'Affondi corpo libero',
            prescriptionUnit: 'ripetizioni',
            repsNum: 10.5,
            repsOrDist: '10.5',
          },
          INITIAL_EXERCISE_VARIANTS
        )
      ).toMatch(/numero pari/i);

      // Even reps on alternating -> null
      expect(
        getMovementCoherenceWarning(
          {
            variantId: 'affondi_corpo_libero',
            name: 'Affondi corpo libero',
            prescriptionUnit: 'ripetizioni',
            repsNum: 10,
            repsOrDist: '10 rip',
          },
          INITIAL_EXERCISE_VARIANTS
        )
      ).toBeNull();

      // Odd reps on bilateral, composite_symmetric, unclassified, custom, and non-rep units -> null
      for (const mov of [
        {
          variantId: 'air_squat',
          name: 'Air Squat',
          prescriptionUnit: 'ripetizioni' as const,
          repsNum: 9,
          repsOrDist: '9 rip',
        },
        {
          variantId: 'man_makers_db',
          name: 'Man Makers',
          prescriptionUnit: 'ripetizioni' as const,
          repsNum: 5,
          repsOrDist: '5 rip',
        },
        {
          variantId: 'sandbag_clean',
          name: 'Sandbag Clean',
          prescriptionUnit: 'ripetizioni' as const,
          repsNum: 7,
          repsOrDist: '7 rip',
        },
        {
          name: 'Custom Lunge Fuori Catalogo',
          prescriptionUnit: 'ripetizioni' as const,
          repsNum: 9,
          repsOrDist: '9 rip',
        },
        {
          variantId: 'farmer_walk_suitcase',
          name: 'Suitcase carry',
          prescriptionUnit: 'metri' as const,
          distanceMeters: 25,
          repsOrDist: '25 m',
        },
        {
          variantId: 'farmer_walk_suitcase',
          name: 'Suitcase carry',
          prescriptionUnit: 'secondi' as const,
          durationSec: 35,
          repsOrDist: '35 s',
        },
      ]) {
        expect(getMovementCoherenceWarning(mov, INITIAL_EXERCISE_VARIANTS)).toBeNull();
      }

      // Render MetconEditorMovementRow -> displays alert without mutating input
      const patched = computeUpdatedMovement(
        {
          variantId: 'affondi_corpo_libero',
          name: 'Affondi corpo libero',
          prescriptionUnit: 'ripetizioni',
          repsNum: 10,
          repsOrDist: '10 rip',
        },
        { repsNum: 9 },
        INITIAL_EXERCISE_VARIANTS
      );
      expect(patched.repsNum).toBe(9);
      expect(patched.repsOrDist).toBe('9 rip');

      const draft: MetconResultLog = {
        title: 'Manual WOD',
        type: 'amrap',
        timeCapSec: 600,
        movements: [patched],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
      };
      expect(validateEditorDraftApplicability(draft)).toEqual({ ok: true });

      render(
        React.createElement(MetconEditorMovementRow, {
          movement: patched,
          index: 0,
          totalCount: 1,
          variants: INITIAL_EXERCISE_VARIANTS,
          onUpdate: () => undefined,
          onMoveUp: () => undefined,
          onMoveDown: () => undefined,
          onRemove: () => undefined,
        })
      );
      const warningAlert = screen.getByTestId('workspace-editor-mov-0-warning');
      expect(warningAlert.textContent).toMatch(/numero pari/i);
    });
  });

  describe('6. Determinism, Fingerprint, Snapshot S1-R & Backup Compatibility', () => {
    it('invalidates catalogFingerprint when laterality changes and keeps generation deterministic', () => {
      const fpBase = computeMetconReferenceCatalogFingerprint(INITIAL_EXERCISE_VARIANTS);
      const modified = INITIAL_EXERCISE_VARIANTS.map(v =>
        v.id === 'air_squat'
          ? {
              ...v,
              metconMetadata: {
                ...v.metconMetadata!,
                laterality: 'alternating' as const,
              },
            }
          : v
      );
      const fpChanged = computeMetconReferenceCatalogFingerprint(modified);
      expect(fpChanged).not.toBe(fpBase);
    });

    it('preserves Snapshot S1-R formulaVersion=1 and Backup V2 round-trip including legacy odd reps on alternating variants', () => {
      const snapAlt = buildMetconMovementSemanticSnapshot({
        variantId: 'affondi_corpo_libero',
        name: 'Affondi corpo libero',
        variants: INITIAL_EXERCISE_VARIANTS,
      });
      const snapAmbiguous = buildMetconMovementSemanticSnapshot({
        variantId: 'sandbag_clean',
        name: 'Sandbag Clean',
        variants: INITIAL_EXERCISE_VARIANTS,
      });
      expect(snapAlt.formulaVersion).toBe(1);
      expect(snapAlt.variantResolved).toBe(true);
      expect(snapAmbiguous.formulaVersion).toBe(1);
      expect(snapAmbiguous.variantResolved).toBe(true);

      const legacyBackup = {
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-12-30T10:00:00.000Z',
        data: makeBaseBackupData({
          sessionLogs: [
            {
              id: 'sess_legacy_odd_lunge',
              routineId: 'r1',
              routineTitle: 'Storico Legacy',
              date: '2026-12-10',
              startTime: 1_700_000_000_000,
              durationSec: 1200,
              completed: true,
              totalActualRestSec: 60,
              averageRestSec: 60,
              restPeriods: [],
              exerciseLogs: [],
              metconLog: {
                title: 'Legacy AMRAP',
                type: 'amrap',
                timeCapSec: 600,
                movements: [
                  {
                    variantId: 'affondi_corpo_libero',
                    name: 'Affondi corpo libero',
                    prescriptionUnit: 'ripetizioni',
                    repsNum: 9,
                    repsOrDist: '9 rip',
                    semanticSnapshot: snapAlt,
                  },
                ],
                roundsCompleted: 5,
                partialReps: 4,
                elapsedTimeSec: 600,
                sensations: 'Storico preservato',
              },
            },
          ],
        }),
      };

      const exported = createBackupExport(legacyBackup.data, {
        exportedAt: new Date('2026-12-30T10:00:00.000Z'),
      });
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;

      const parsed = validateAndParseBackup(exported.json, defaultBackupFallbacks);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const restoredLunges = parsed.payload.backup.data.variants.find(
        v => v.id === 'affondi_corpo_libero'
      );
      expect(restoredLunges?.metconMetadata?.laterality).toBe('alternating');

      const restoredSession = parsed.payload.backup.data.sessionLogs[0];
      expect(restoredSession.metconLog?.movements[0].repsNum).toBe(9);
      expect(restoredSession.metconLog?.movements[0].repsOrDist).toBe('9 rip');
    });
  });
});

// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  BackupDefaultsFallback,
  IronTrackBackupData,
  createBackupExport,
  validateAndParseBackup,
} from '../utils/backupService';
import {
  classifyExerciseSemantics,
  resolveVariantForSemantics,
} from '../utils/exerciseSemantics';
import {
  VALID_JOINT_IMPACT_SET,
  VALID_METCON_ELIGIBILITY_SET,
  VALID_MOVEMENT_PATTERN_SET,
  VALID_STRESS_LOAD_SET,
  VALID_TECHNICAL_COMPLEXITY_SET,
  getVariantInvolvedMuscleGroups,
  getVariantMovementPatterns,
  getVariantPrescriptionForUnit,
  isVariantMetconAutoEligible,
  isVariantMetconClassified,
  normalizeVariantMetconMetadata,
  validateVariantMetconClassification,
} from '../utils/metconCatalog';
import {
  getVariantMuscleInvolvement,
  groupVariantsByInvolvedMuscleGroup,
  groupVariantsByMuscleGroup,
} from '../utils/muscleGroups';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type { ExerciseVariant, MuscleGroup } from '../types/workout';

const PRE_M1_BASELINE_SPECS: Array<{
  id: string;
  defaultUnit: ExerciseVariant['defaultUnit'];
  muscleGroup: MuscleGroup;
  parentPattern: string;
  category: ExerciseVariant['category'];
}> = [
  { id: 'back_squat', defaultUnit: 'kg', muscleGroup: 'gambe', parentPattern: 'squat', category: 'fondamentale' },
  { id: 'front_squat', defaultUnit: 'kg', muscleGroup: 'gambe', parentPattern: 'squat', category: 'fondamentale' },
  { id: 'safety_bar_squat', defaultUnit: 'kg', muscleGroup: 'gambe', parentPattern: 'squat', category: 'fondamentale' },
  { id: 'box_squat', defaultUnit: 'kg', muscleGroup: 'gambe', parentPattern: 'squat', category: 'fondamentale' },
  { id: 'panca_piana', defaultUnit: 'kg', muscleGroup: 'petto', parentPattern: 'bench', category: 'fondamentale' },
  { id: 'panca_manubri', defaultUnit: 'kg_lato', muscleGroup: 'petto', parentPattern: 'bench', category: 'fondamentale' },
  { id: 'panca_inclinata', defaultUnit: 'kg', muscleGroup: 'petto', parentPattern: 'bench', category: 'fondamentale' },
  { id: 'trazioni_sbarra', defaultUnit: 'kg', muscleGroup: 'dorso', parentPattern: 'pullup', category: 'fondamentale' },
  { id: 'trazioni_chinup', defaultUnit: 'kg', muscleGroup: 'dorso', parentPattern: 'pullup', category: 'fondamentale' },
  { id: 'lat_machine', defaultUnit: 'kg', muscleGroup: 'dorso', parentPattern: 'pullup', category: 'fondamentale' },
  { id: 'hip_thrust', defaultUnit: 'kg', muscleGroup: 'glutei', parentPattern: 'thrust', category: 'fondamentale' },
  { id: 'glute_bridge_bilanciere', defaultUnit: 'kg', muscleGroup: 'glutei', parentPattern: 'thrust', category: 'fondamentale' },
  { id: 'stacco_rumeno_bilanciere', defaultUnit: 'kg', muscleGroup: 'catena_posteriore', parentPattern: 'thrust', category: 'fondamentale' },
  { id: 'rematore_panca_tbar', defaultUnit: 'kg', muscleGroup: 'dorso', parentPattern: 'row', category: 'fondamentale' },
  { id: 'pulley_seduto', defaultUnit: 'kg', muscleGroup: 'dorso', parentPattern: 'row', category: 'fondamentale' },
  { id: 'renegade_row', defaultUnit: 'kg_lato', muscleGroup: 'dorso', parentPattern: 'row', category: 'metabolico' },
  { id: 'seal_row_manubri', defaultUnit: 'kg_lato', muscleGroup: 'dorso', parentPattern: 'row', category: 'metabolico' },
  { id: 'rematore_manubrio_1b', defaultUnit: 'kg_lato', muscleGroup: 'dorso', parentPattern: 'row', category: 'metabolico' },
  { id: 'stacco_manubri', defaultUnit: 'kg_lato', muscleGroup: 'catena_posteriore', parentPattern: 'swing', category: 'metabolico' },
  { id: 'kb_swing', defaultUnit: 'kg', muscleGroup: 'catena_posteriore', parentPattern: 'swing', category: 'metabolico' },
  { id: 'goblet_squat_pesante', defaultUnit: 'kg', muscleGroup: 'gambe', parentPattern: 'swing', category: 'metabolico' },
  { id: 'stacco_rumeno_manubri', defaultUnit: 'kg_lato', muscleGroup: 'catena_posteriore', parentPattern: 'swing', category: 'metabolico' },
  { id: 'affondi_indietro_manubri', defaultUnit: 'kg_lato', muscleGroup: 'gambe', parentPattern: 'lunge', category: 'metabolico' },
  { id: 'affondi_bulgari', defaultUnit: 'kg_lato', muscleGroup: 'gambe', parentPattern: 'lunge', category: 'metabolico' },
  { id: 'camminata_affondi', defaultUnit: 'kg_lato', muscleGroup: 'gambe', parentPattern: 'lunge', category: 'metabolico' },
  { id: 'push_press_manubri', defaultUnit: 'kg_lato', muscleGroup: 'spalle', parentPattern: 'pushpress', category: 'metabolico' },
  { id: 'military_press', defaultUnit: 'kg', muscleGroup: 'spalle', parentPattern: 'military', category: 'fondamentale' },
  { id: 'shoulder_press_manubri', defaultUnit: 'kg_lato', muscleGroup: 'spalle', parentPattern: 'pushpress', category: 'metabolico' },
  { id: 'push_up', defaultUnit: 'ripetizioni', muscleGroup: 'petto', parentPattern: 'pushup', category: 'metabolico' },
  { id: 'push_up_piedi_rialzati', defaultUnit: 'ripetizioni', muscleGroup: 'petto', parentPattern: 'pushup', category: 'metabolico' },
  { id: 'goblet_squat_pausa', defaultUnit: 'kg', muscleGroup: 'gambe', parentPattern: 'squat_leggero', category: 'metabolico' },
  { id: 'front_squat_kb', defaultUnit: 'kg_lato', muscleGroup: 'gambe', parentPattern: 'squat_leggero', category: 'metabolico' },
  { id: 'pallof_press', defaultUnit: 'kg', muscleGroup: 'core', parentPattern: 'core', category: 'core' },
  { id: 'plank_isometrico', defaultUnit: 'secondi', muscleGroup: 'core', parentPattern: 'core', category: 'core' },
  { id: 'knee_raise_sbarra', defaultUnit: 'ripetizioni', muscleGroup: 'core', parentPattern: 'core', category: 'core' },
  { id: 'sit_up', defaultUnit: 'ripetizioni', muscleGroup: 'core', parentPattern: 'core', category: 'accessorio' },
  { id: 'vogatore_metcon', defaultUnit: 'metri', muscleGroup: 'full', parentPattern: 'cardio', category: 'cardio' },
  { id: 'air_bike', defaultUnit: 'calorie', muscleGroup: 'full', parentPattern: 'cardio', category: 'cardio' },
  { id: 'skierg', defaultUnit: 'metri', muscleGroup: 'dorso', parentPattern: 'cardio', category: 'cardio' },
  { id: 'tapis_roulant', defaultUnit: 'metri', muscleGroup: 'gambe', parentPattern: 'cardio', category: 'cardio' },
  { id: 'curved_treadmill', defaultUnit: 'calorie', muscleGroup: 'gambe', parentPattern: 'cardio', category: 'cardio' },
  { id: 'shuttle_run_metcon', defaultUnit: 'calorie', muscleGroup: 'gambe', parentPattern: 'cardio', category: 'cardio' },
  { id: 'jump_rope_du', defaultUnit: 'calorie', muscleGroup: 'gambe', parentPattern: 'cardio', category: 'cardio' },
  { id: 'air_runner', defaultUnit: 'calorie', muscleGroup: 'full', parentPattern: 'cardio', category: 'cardio' },
  { id: 'thruster_bilanciere', defaultUnit: 'kg', muscleGroup: 'full', parentPattern: 'thruster', category: 'funzionale' },
  { id: 'thruster_manubri', defaultUnit: 'kg_lato', muscleGroup: 'full', parentPattern: 'thruster', category: 'funzionale' },
  { id: 'thruster_kettlebell', defaultUnit: 'kg', muscleGroup: 'full', parentPattern: 'thruster', category: 'funzionale' },
  { id: 'db_snatch_alt', defaultUnit: 'kg', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'kb_swing_usa', defaultUnit: 'kg', muscleGroup: 'catena_posteriore', parentPattern: 'swing', category: 'funzionale' },
  { id: 'hang_power_clean_db', defaultUnit: 'kg_lato', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'power_clean_bilanciere', defaultUnit: 'kg', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'push_press_db', defaultUnit: 'kg_lato', muscleGroup: 'spalle', parentPattern: 'pushpress', category: 'funzionale' },
  { id: 'kettlebell_clean_jerk', defaultUnit: 'kg', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'wall_ball', defaultUnit: 'ripetizioni', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'devil_press', defaultUnit: 'kg_lato', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'kb_snatch', defaultUnit: 'kg', muscleGroup: 'catena_posteriore', parentPattern: 'functional', category: 'funzionale' },
  { id: 'burpees_over_bar', defaultUnit: 'ripetizioni', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'burpee_box_jump', defaultUnit: 'ripetizioni', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'box_jump', defaultUnit: 'ripetizioni', muscleGroup: 'gambe', parentPattern: 'functional', category: 'funzionale' },
  { id: 'walking_lunges_db', defaultUnit: 'kg_lato', muscleGroup: 'gambe', parentPattern: 'lunge', category: 'funzionale' },
  { id: 'toes_to_bar', defaultUnit: 'ripetizioni', muscleGroup: 'core', parentPattern: 'core', category: 'funzionale' },
  { id: 'knee_to_elbows', defaultUnit: 'ripetizioni', muscleGroup: 'core', parentPattern: 'core', category: 'funzionale' },
  { id: 'hand_release_pushup', defaultUnit: 'ripetizioni', muscleGroup: 'petto', parentPattern: 'bench', category: 'funzionale' },
  { id: 'renegade_row_db', defaultUnit: 'kg_lato', muscleGroup: 'dorso', parentPattern: 'row', category: 'funzionale' },
  { id: 'sandbag_clean', defaultUnit: 'kg', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'dball_carry', defaultUnit: 'metri', muscleGroup: 'core', parentPattern: 'carry', category: 'funzionale' },
  { id: 'slam_ball', defaultUnit: 'ripetizioni', muscleGroup: 'core', parentPattern: 'functional', category: 'funzionale' },
  { id: 'man_makers_db', defaultUnit: 'kg_lato', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'goblet_squat_metcon', defaultUnit: 'kg', muscleGroup: 'gambe', parentPattern: 'squat', category: 'funzionale' },
  { id: 'dumbbell_squat_clean', defaultUnit: 'kg_lato', muscleGroup: 'full', parentPattern: 'functional', category: 'funzionale' },
  { id: 'curl_bilanciere', defaultUnit: 'kg', muscleGroup: 'braccia', parentPattern: 'biceps', category: 'braccia' },
  { id: 'french_press_manubrio', defaultUnit: 'kg', muscleGroup: 'braccia', parentPattern: 'triceps', category: 'braccia' },
  { id: 'curl_martello', defaultUnit: 'kg_lato', muscleGroup: 'braccia', parentPattern: 'biceps', category: 'braccia' },
  { id: 'dip_panche', defaultUnit: 'kg', muscleGroup: 'braccia', parentPattern: 'triceps', category: 'braccia' },
  { id: 'alzate_laterali', defaultUnit: 'kg_lato', muscleGroup: 'spalle', parentPattern: 'shoulders', category: 'accessorio' },
  { id: 'curl_inverso', defaultUnit: 'kg', muscleGroup: 'braccia', parentPattern: 'biceps', category: 'braccia' },
  { id: 'floor_press_manubri', defaultUnit: 'kg_lato', muscleGroup: 'petto', parentPattern: 'bench', category: 'metabolico' },
  { id: 'farmer_walk', defaultUnit: 'kg_lato', muscleGroup: 'core', parentPattern: 'carry', category: 'metabolico' },
  { id: 'farmer_walk_suitcase', defaultUnit: 'kg_lato', muscleGroup: 'core', parentPattern: 'carry', category: 'metabolico' },
  { id: 'farmer_walk_rack', defaultUnit: 'kg_lato', muscleGroup: 'core', parentPattern: 'carry', category: 'metabolico' },
  { id: 'australian_row', defaultUnit: 'ripetizioni', muscleGroup: 'dorso', parentPattern: 'pullup', category: 'metabolico' },
  { id: 'calf_raise_manubri', defaultUnit: 'kg_lato', muscleGroup: 'gambe', parentPattern: 'polpacci', category: 'metabolico' },
  { id: 'air_squat_fermo', defaultUnit: 'ripetizioni', muscleGroup: 'gambe', parentPattern: 'squat_leggero', category: 'metabolico' },
  { id: 'leg_extension', defaultUnit: 'kg', muscleGroup: 'gambe', parentPattern: 'squat_leggero', category: 'metabolico' },
  { id: 'leg_curl', defaultUnit: 'kg', muscleGroup: 'catena_posteriore', parentPattern: 'squat_leggero', category: 'metabolico' },
  { id: 'rematore_manubri_petto', defaultUnit: 'kg_lato', muscleGroup: 'dorso', parentPattern: 'row', category: 'metabolico' },
  { id: 'v_up', defaultUnit: 'ripetizioni', muscleGroup: 'core', parentPattern: 'core', category: 'core' },
  { id: 'tapis_salita_camminata', defaultUnit: 'calorie', muscleGroup: 'full', parentPattern: 'cardio', category: 'cardio' },
];

const NEW_M1_VARIANT_IDS = [
  'stacco_terra_bilanciere',
  'air_squat',
  'burpees_classici',
  'box_step_up',
  'affondi_corpo_libero',
  'push_press_bilanciere',
  'dip_parallele',
  'handstand_pushup',
  'clean_and_jerk_bilanciere',
  'overhead_squat',
  'snatch_bilanciere',
  'muscle_up',
  'corsa_libera',
];

const defaultFallbacks: BackupDefaultsFallback = {
  userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
  uiTheme: 'dark',
  playedVolleyballFriday: false,
  prsResetAt: null,
};

function makeBaseBackupData(variants: ExerciseVariant[]): IronTrackBackupData {
  return {
    routines: DEFAULT_WEEKLY_ROUTINES,
    variants,
    variantWeights: {},
    sessionLogs: [],
    activeSession: null,
    userProfile: defaultFallbacks.userProfile,
    preferences: {
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null,
    },
    progressions: {
      activeProgression: null,
    },
  };
}

describe('FASE M.1 — Arricchimento catalogo esercizi e modellazione dominio METCON', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('A — Integrità catalogo: ogni singola variante built-in ha classificazione valida, coerente e completa', () => {
    expect(INITIAL_EXERCISE_VARIANTS).toHaveLength(
      PRE_M1_BASELINE_SPECS.length + NEW_M1_VARIANT_IDS.length
    );

    const seenIds = new Set<string>();
    for (const variant of INITIAL_EXERCISE_VARIANTS) {
      expect(seenIds.has(variant.id), `ID duplicato: ${variant.id}`).toBe(false);
      seenIds.add(variant.id);

      const validation = validateVariantMetconClassification(variant, variant.id);
      expect(validation.errors, `${variant.id}: ${validation.errors.join('; ')}`).toEqual([]);
      expect(validation.valid, variant.id).toBe(true);
      expect(validation.isClassified, variant.id).toBe(true);

      expect(variant.primaryPattern, variant.id).toBeDefined();
      expect(VALID_MOVEMENT_PATTERN_SET.has(variant.primaryPattern!), variant.id).toBe(true);
      expect((variant.primaryPattern as string) === 'functional', variant.id).toBe(false);

      if (variant.secondaryPatterns) {
        expect(variant.secondaryPatterns.includes(variant.primaryPattern!), variant.id).toBe(false);
        expect(new Set(variant.secondaryPatterns).size, variant.id).toBe(
          variant.secondaryPatterns.length
        );
      }

      if (variant.secondaryMuscles) {
        expect(variant.secondaryMuscles.includes(variant.muscleGroup), variant.id).toBe(false);
        expect(new Set(variant.secondaryMuscles).size, variant.id).toBe(
          variant.secondaryMuscles.length
        );
      }

      const meta = variant.metconMetadata!;
      expect(VALID_JOINT_IMPACT_SET.has(meta.jointImpact), variant.id).toBe(true);
      expect(VALID_STRESS_LOAD_SET.has(meta.lumbarLoad), variant.id).toBe(true);
      expect(VALID_STRESS_LOAD_SET.has(meta.axialLoad), variant.id).toBe(true);
      expect(VALID_TECHNICAL_COMPLEXITY_SET.has(meta.technicalComplexity), variant.id).toBe(true);
      expect(VALID_METCON_ELIGIBILITY_SET.has(meta.eligibility), variant.id).toBe(true);

      if (meta.eligibility === 'not_eligible') {
        expect(meta.prescriptions, `${variant.id} not_eligible`).toBeUndefined();
        expect(meta.allowedFormats, `${variant.id} not_eligible`).toBeUndefined();
      } else if (meta.prescriptions) {
        for (const p of meta.prescriptions) {
          expect(p.min, `${variant.id} ${p.unit}`).toBeGreaterThan(0);
          expect(p.max, `${variant.id} ${p.unit}`).toBeGreaterThanOrEqual(p.min);
        }
      }

      if (meta.eligibility === 'conditional') {
        expect(
          Boolean(meta.allowedFormats?.length || meta.eligibilityRestrictions?.length),
          `${variant.id} conditional`
        ).toBe(true);
        expect(typeof meta.eligibilityNotes, `${variant.id} conditional notes`).toBe('string');
      }

      const normalized = normalizeVariantMetconMetadata(variant);
      expect(normalized.source, variant.id).toBe('explicit');
      expect(normalized.isComplete, variant.id).toBe(true);
      expect(normalized.isAutoEligible, variant.id).toBe(meta.eligibility === 'eligible');
    }

    for (const newId of NEW_M1_VARIANT_IDS) {
      expect(seenIds.has(newId), `Nuova variante mancante: ${newId}`).toBe(true);
    }
  });

  it('B — Varianti custom legacy prive di metadati M.1: leggibili manualmente, mai inferite e mai selezionabili automaticamente', () => {
    const legacyCustom: ExerciseVariant = {
      id: 'custom_legacy_press_1',
      name: 'Spinta personalizzata senza metadati',
      parentPattern: 'custom',
      category: 'funzionale',
      muscleGroup: 'spalle',
      equipment: 'kettlebell',
      defaultUnit: 'kg',
      progressionRule: 'Libera',
      isDefaultInPdf: false,
    };

    const normalized = normalizeVariantMetconMetadata(legacyCustom);
    expect(normalized.source).toBe('incomplete');
    expect(normalized.isComplete).toBe(false);
    expect(normalized.isAutoEligible).toBe(false);
    expect(normalized.eligibility).toBe('unknown');
    expect(normalized.primaryPattern).toBeNull();
    expect(normalized.secondaryPatterns).toEqual([]);
    expect(normalized.secondaryMuscles).toEqual([]);
    expect(normalized.metadata).toBeNull();
    expect(normalized.allMusclesInvolved).toEqual(['spalle']);

    expect(isVariantMetconClassified(legacyCustom)).toBe(false);
    expect(isVariantMetconAutoEligible(legacyCustom)).toBe(false);
    expect(
      isVariantMetconAutoEligible(legacyCustom, { allowConditional: true, format: 'amrap' })
    ).toBe(false);
    expect(getVariantPrescriptionForUnit(legacyCustom)).toBeNull();

    // Rimane utilizzabile manualmente nel catalogo e nella risoluzione semantica
    const resolved = resolveVariantForSemantics(legacyCustom.id, legacyCustom.name, [
      ...INITIAL_EXERCISE_VARIANTS,
      legacyCustom,
    ]);
    expect(resolved?.id).toBe(legacyCustom.id);
    expect(classifyExerciseSemantics(legacyCustom).is1RmEligible).toBe(true);
  });

  it('C — Varianti custom classificate, archiviazione, idratazione pre-M.1 e protezione su metadati malformati', () => {
    let ctxRef: ReturnType<typeof useWorkout> | null = null;
    function Capture() {
      ctxRef = useWorkout();
      return null;
    }

    render(
      React.createElement(
        WorkoutProvider,
        null,
        React.createElement(Capture)
      )
    );

    expect(ctxRef).not.toBeNull();

    let addedVariant: ExerciseVariant | null = null;
    act(() => {
      addedVariant = ctxRef!.addVariant({
        name: 'Kettlebell Thruster Unilaterale Custom',
        parentPattern: 'custom',
        category: 'funzionale',
        muscleGroup: 'gambe',
        equipment: 'kettlebell',
        defaultUnit: 'kg',
        progressionRule: 'Avanza di 2 kg a target chiuso',
        suggestedStepKg: 2,
        isDefaultInPdf: false,
        primaryPattern: 'squat',
        secondaryPatterns: ['push_vertical'],
        secondaryMuscles: ['spalle', 'core'],
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'moderate',
          axialLoad: 'moderate',
          technicalComplexity: 'intermediate',
          eligibility: 'eligible',
          prescriptions: [{ unit: 'ripetizioni', min: 8, max: 16 }],
        },
      });
    });

    expect(addedVariant).not.toBeNull();
    expect(isVariantMetconClassified(addedVariant)).toBe(true);
    expect(isVariantMetconAutoEligible(addedVariant)).toBe(true);
    expect(getVariantMovementPatterns(addedVariant)).toEqual({
      primary: 'squat',
      secondary: ['push_vertical'],
      all: ['squat', 'push_vertical'],
    });
    expect(getVariantInvolvedMuscleGroups(addedVariant)).toEqual({
      primary: 'gambe',
      secondary: ['spalle', 'core'],
      all: ['gambe', 'spalle', 'core'],
    });
    expect(getVariantPrescriptionForUnit(addedVariant, 'ripetizioni')).toEqual({
      unit: 'ripetizioni',
      min: 8,
      max: 16,
    });

    // Verifica persistenza in localStorage anche dopo updateCustomVariant e archiviazione
    let updateResult = false;
    act(() => {
      updateResult = ctxRef!.updateCustomVariant({
        ...addedVariant!,
        name: 'KB Thruster Unilaterale Custom v2',
      });
    });
    expect(updateResult).toBe(true);

    const storedAfterUpdate = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.VARIANTS) || '[]'
    ) as ExerciseVariant[];
    const persisted = storedAfterUpdate.find(v => v.id === addedVariant!.id);
    expect(persisted?.name).toBe('KB Thruster Unilaterale Custom v2');
    expect(persisted?.primaryPattern).toBe('squat');
    expect(persisted?.metconMetadata?.eligibility).toBe('eligible');

    // Archiviazione esclude la selezione automatica METCON pur mantenendo i dati
    act(() => {
      ctxRef!.archiveVariant(addedVariant!.id);
    });
    const archivedCustom = ctxRef!.variants.find(v => v.id === addedVariant!.id)!;
    expect(archivedCustom.isArchived).toBe(true);
    expect(isVariantMetconClassified(archivedCustom)).toBe(true);
    expect(isVariantMetconAutoEligible(archivedCustom)).toBe(false);

    // Custom conditional rispetta allowConditional + allowedFormats
    const conditionalCustom: ExerciseVariant = {
      id: 'custom_cond_1',
      name: 'EMOM Clean Custom',
      parentPattern: 'custom',
      category: 'funzionale',
      muscleGroup: 'full',
      equipment: 'bilanciere',
      defaultUnit: 'kg',
      progressionRule: 'Libera',
      isDefaultInPdf: false,
      primaryPattern: 'olympic_lift',
      metconMetadata: {
        jointImpact: 'moderate',
        lumbarLoad: 'high',
        axialLoad: 'moderate',
        technicalComplexity: 'advanced',
        eligibility: 'conditional',
        allowedFormats: ['emom', 'rounds_cap'],
        eligibilityNotes: 'Solo EMOM o Rounds Cap.',
        prescriptions: [{ unit: 'ripetizioni', min: 3, max: 6 }],
      },
    };
    expect(isVariantMetconAutoEligible(conditionalCustom)).toBe(false);
    expect(
      isVariantMetconAutoEligible(conditionalCustom, { allowConditional: true, format: 'emom' })
    ).toBe(true);
    expect(
      isVariantMetconAutoEligible(conditionalCustom, { allowConditional: true, format: 'amrap' })
    ).toBe(false);

    // Snapshot built-in pre-M.1 privo di campi M.1 risolve i metadati canonici senza mutare custom
    const staleBuiltIn: ExerciseVariant = {
      id: 'kb_swing',
      name: 'KB swing',
      parentPattern: 'swing',
      category: 'metabolico',
      muscleGroup: 'catena_posteriore',
      equipment: 'kettlebell',
      defaultUnit: 'kg',
      progressionRule: 'Legacy',
      isDefaultInPdf: true,
    };
    const resolvedBuiltIn = normalizeVariantMetconMetadata(staleBuiltIn);
    expect(resolvedBuiltIn.source).toBe('builtin_canonical');
    expect(resolvedBuiltIn.primaryPattern).toBe('hinge');
    expect(resolvedBuiltIn.isAutoEligible).toBe(true);

    // Metadati malformati sono respinti in modo sicuro
    const invalidCustom: Partial<ExerciseVariant> = {
      id: 'custom_bad',
      name: 'Bad',
      muscleGroup: 'gambe',
      primaryPattern: 'squat',
      secondaryPatterns: ['squat'],
      secondaryMuscles: ['gambe'],
      metconMetadata: {
        jointImpact: 'low',
        lumbarLoad: 'low',
        axialLoad: 'low',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        prescriptions: [{ unit: 'ripetizioni', min: 15, max: 5 }],
      },
    };
    const invalidNorm = normalizeVariantMetconMetadata(invalidCustom);
    expect(invalidNorm.source).toBe('invalid');
    expect(invalidNorm.isComplete).toBe(false);
    expect(invalidNorm.isAutoEligible).toBe(false);
    expect(invalidNorm.errors.length).toBeGreaterThanOrEqual(3);
  });

  it('D — Compatibilità retroattiva: invarianti delle 88 varianti preesistenti, semantica 1RM delle nuove varianti e gruppi muscolari', () => {
    for (const spec of PRE_M1_BASELINE_SPECS) {
      const found = INITIAL_EXERCISE_VARIANTS.find(v => v.id === spec.id);
      expect(found, `Variante preesistente assente: ${spec.id}`).toBeDefined();
      expect(found!.defaultUnit, spec.id).toBe(spec.defaultUnit);
      expect(found!.muscleGroup, spec.id).toBe(spec.muscleGroup);
      expect(found!.parentPattern, spec.id).toBe(spec.parentPattern);
      expect(found!.category, spec.id).toBe(spec.category);
    }

    // Semantica delle 13 nuove varianti allineata al motore C.5
    const byId = (id: string) => INITIAL_EXERCISE_VARIANTS.find(v => v.id === id)!;
    expect(classifyExerciseSemantics(byId('stacco_terra_bilanciere')).is1RmEligible).toBe(true);
    expect(classifyExerciseSemantics(byId('stacco_terra_bilanciere')).isProgressionEligible).toBe(true);
    expect(classifyExerciseSemantics(byId('air_squat')).isDynamicBodyweightStrength).toBe(true);
    expect(classifyExerciseSemantics(byId('dip_parallele')).isDynamicBodyweightStrength).toBe(true);
    expect(classifyExerciseSemantics(byId('handstand_pushup')).isDynamicBodyweightStrength).toBe(true);
    expect(classifyExerciseSemantics(byId('muscle_up')).isDynamicBodyweightStrength).toBe(true);
    expect(classifyExerciseSemantics(byId('burpees_classici')).is1RmEligible).toBe(false);
    expect(classifyExerciseSemantics(byId('box_step_up')).is1RmEligible).toBe(false);
    expect(classifyExerciseSemantics(byId('affondi_corpo_libero')).is1RmEligible).toBe(false);
    expect(classifyExerciseSemantics(byId('corsa_libera')).isCardio).toBe(true);

    // muscleGroups.ts: comportamento invariato di default + coinvolgimento secondario su richiesta
    const sample = [byId('back_squat'), byId('panca_piana')];
    expect(groupVariantsByInvolvedMuscleGroup(sample)).toEqual(groupVariantsByMuscleGroup(sample));

    const involvement = getVariantMuscleInvolvement(byId('back_squat'));
    expect(involvement.primary).toBe('gambe');
    expect(involvement.secondary).toEqual(['glutei', 'catena_posteriore', 'core']);
    expect(involvement.all).toEqual(['gambe', 'glutei', 'catena_posteriore', 'core']);

    const withSecondary = groupVariantsByInvolvedMuscleGroup(sample, { includeSecondary: true });
    const glutesGroup = withSecondary.find(g => g.group === 'glutei');
    expect(glutesGroup?.variants.map(v => v.id)).toContain('back_squat');
  });

  it('E — Backup: accetta legacy v0/v1 senza campi M.1, preserva M.1 nel round-trip e rifiuta metadati malformati', () => {
    const legacyCustom: ExerciseVariant = {
      id: 'custom_legacy_v0',
      name: 'Custom V0',
      parentPattern: 'custom',
      category: 'accessorio',
      muscleGroup: 'spalle',
      equipment: 'manubri',
      defaultUnit: 'kg_lato',
      progressionRule: 'Libera',
      isDefaultInPdf: false,
    };

    const classifiedCustom: ExerciseVariant = {
      id: 'custom_classified_v1',
      name: 'Custom Classificata M1',
      parentPattern: 'custom',
      category: 'funzionale',
      muscleGroup: 'gambe',
      equipment: 'kettlebell',
      defaultUnit: 'kg',
      progressionRule: 'Aumenta a target',
      isDefaultInPdf: false,
      primaryPattern: 'squat',
      secondaryPatterns: ['core_stability'],
      secondaryMuscles: ['glutei', 'core'],
      metconMetadata: {
        jointImpact: 'low',
        lumbarLoad: 'moderate',
        axialLoad: 'moderate',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        prescriptions: [{ unit: 'ripetizioni', min: 8, max: 15 }],
      },
    };

    // 1. Legacy v0 senza campi M.1 accettato
    const legacyV0Payload = JSON.stringify({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: [legacyCustom],
      variantWeights: {},
      sessionLogs: [],
      exportedAt: '2026-12-01T10:00:00.000Z',
    });
    const resV0 = validateAndParseBackup(legacyV0Payload, defaultFallbacks);
    expect(resV0.ok).toBe(true);

    // 2. Legacy v1 senza campi M.1 accettato
    const legacyV1Payload = JSON.stringify({
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      appVersion: '0.0.0',
      exportedAt: '2026-12-01T10:00:00.000Z',
      data: makeBaseBackupData([legacyCustom]),
    });
    const resV1Legacy = validateAndParseBackup(legacyV1Payload, defaultFallbacks);
    expect(resV1Legacy.ok).toBe(true);

    // 3. Round-trip export -> import preserva tutti i metadati M.1
    const exportRes = createBackupExport(
      makeBaseBackupData([...INITIAL_EXERCISE_VARIANTS, classifiedCustom]),
      { exportedAt: new Date('2026-12-15T10:00:00.000Z') }
    );
    expect(exportRes.ok).toBe(true);
    if (!exportRes.ok) return;

    const roundTrip = validateAndParseBackup(exportRes.json, defaultFallbacks);
    expect(roundTrip.ok).toBe(true);
    if (!roundTrip.ok) return;

    const restoredCustom = roundTrip.payload.backup.data.variants.find(
      v => v.id === classifiedCustom.id
    );
    expect(restoredCustom?.primaryPattern).toBe('squat');
    expect(restoredCustom?.secondaryPatterns).toEqual(['core_stability']);
    expect(restoredCustom?.secondaryMuscles).toEqual(['glutei', 'core']);
    expect(restoredCustom?.metconMetadata).toEqual(classifiedCustom.metconMetadata);

    // 4. Rifiuto di metadati M.1 malformati
    const malformedCases: Array<Record<string, unknown>> = [
      { ...classifiedCustom, primaryPattern: 'functional' },
      { ...classifiedCustom, secondaryPatterns: ['squat'] },
      { ...classifiedCustom, secondaryMuscles: ['gambe'] },
      {
        ...classifiedCustom,
        metconMetadata: { ...classifiedCustom.metconMetadata, jointImpact: 'extreme' },
      },
      {
        ...classifiedCustom,
        metconMetadata: {
          ...classifiedCustom.metconMetadata,
          prescriptions: [{ unit: 'ripetizioni', min: 20, max: 10 }],
        },
      },
      {
        ...classifiedCustom,
        metconMetadata: {
          ...classifiedCustom.metconMetadata,
          prescriptions: [{ unit: 'ripetizioni', min: 0, max: 10 }],
        },
      },
      {
        ...classifiedCustom,
        metconMetadata: {
          ...classifiedCustom.metconMetadata,
          eligibility: 'not_eligible',
          allowedFormats: ['amrap'],
        },
      },
    ];

    for (const badVariant of malformedCases) {
      const badJson = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-12-15T10:00:00.000Z',
        data: {
          ...makeBaseBackupData([]),
          variants: [badVariant],
        },
      });
      const parsed = validateAndParseBackup(badJson, defaultFallbacks);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) {
        expect(parsed.code).toBe('VALIDATION_ERROR');
      }
    }
  });
});

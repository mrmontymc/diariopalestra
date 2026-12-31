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
  VALID_ENVIRONMENT_REQUIREMENT_SET,
  VALID_JOINT_IMPACT_SET,
  VALID_LOAD_MODE_SET,
  VALID_METCON_ELIGIBILITY_SET,
  VALID_METCON_EQUIPMENT_TOKEN_SET,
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
  { id: 'shuttle_run_metcon', defaultUnit: 'metri', muscleGroup: 'gambe', parentPattern: 'cardio', category: 'cardio' },
  { id: 'jump_rope_du', defaultUnit: 'ripetizioni', muscleGroup: 'gambe', parentPattern: 'cardio', category: 'cardio' },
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
      const isAmbiguousUnclassified =
        variant.id === 'sandbag_clean' ||
        variant.id === 'kettlebell_clean_jerk' ||
        variant.id === 'thruster_kettlebell';
      expect(normalized.isAutoEligible, variant.id).toBe(
        !isAmbiguousUnclassified && meta.eligibility === 'eligible'
      );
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
          loadMode: 'required',
          equipmentRequirements: [['kettlebell']],
          environmentRequirements: [],
          laterality: 'unilateral',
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
        loadMode: 'required',
        equipmentRequirements: [['bilanciere']],
        environmentRequirements: [],
        laterality: 'bilateral',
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

  it('F — M.3.2.1-C.1: correzioni catalogo CAT-003, CAT-005, CAT-007, CAT-010, CAT-011, CAT-012 e regressione complessiva', () => {
    const byId = (id: string) => INITIAL_EXERCISE_VARIANTS.find(v => v.id === id)!;

    // Integrità catalogo complessiva: esattamente 101 varianti, nessun ID perso o aggiunto
    const expectedAllIds = new Set([
      ...PRE_M1_BASELINE_SPECS.map(s => s.id),
      ...NEW_M1_VARIANT_IDS,
    ]);
    expect(INITIAL_EXERCISE_VARIANTS).toHaveLength(101);
    expect(expectedAllIds.size).toBe(101);
    expect(new Set(INITIAL_EXERCISE_VARIANTS.map(v => v.id))).toEqual(expectedAllIds);

    // CAT-003: unità predefinite coerenti con le prescrizioni METCON disponibili
    const shuttle = byId('shuttle_run_metcon');
    const jumpRope = byId('jump_rope_du');
    expect(shuttle.defaultUnit).toBe('metri');
    expect(getVariantPrescriptionForUnit(shuttle)?.unit).toBe('metri');
    expect(jumpRope.defaultUnit).toBe('ripetizioni');
    expect(getVariantPrescriptionForUnit(jumpRope)?.unit).toBe('ripetizioni');
    // Nessuna prescrizione fittizia in calorie introdotta
    expect(shuttle.metconMetadata?.prescriptions?.some(p => p.unit === 'calorie')).toBe(false);
    expect(jumpRope.metconMetadata?.prescriptions?.some(p => p.unit === 'calorie')).toBe(false);

    // CAT-007: stacco_rumeno_manubri -> conditional coerente con stacco_manubri; front_squat chiarito
    const rdlDb = byId('stacco_rumeno_manubri');
    const deadliftDb = byId('stacco_manubri');
    const frontSquat = byId('front_squat');

    expect(deadliftDb.metconMetadata?.eligibility).toBe('conditional');
    expect(rdlDb.metconMetadata?.eligibility).toBe('conditional');
    expect(rdlDb.metconMetadata?.eligibilityRestrictions).toEqual(['low_fatigue_context']);
    expect(rdlDb.metconMetadata?.allowedFormats).toEqual(deadliftDb.metconMetadata?.allowedFormats);
    expect(rdlDb.metconMetadata?.prescriptions?.length).toBeGreaterThan(0);
    expect(isVariantMetconAutoEligible(rdlDb)).toBe(false);
    expect(isVariantMetconAutoEligible(rdlDb, { allowConditional: true, format: 'amrap' })).toBe(true);
    expect(isVariantMetconAutoEligible(rdlDb, { allowConditional: true, format: 'tabata' })).toBe(false);

    expect(frontSquat.metconMetadata?.eligibility).toBe('conditional');
    expect(frontSquat.metconMetadata?.eligibilityRestrictions).toEqual([
      'heavy_barbell_cycling',
      'machine_or_rack_setup',
    ]);
    expect(frontSquat.metconMetadata?.allowedFormats).toEqual(['emom', 'for_time', 'rounds_cap']);
    expect(frontSquat.metconMetadata?.technicalComplexity).toBe('intermediate');
    const frontSquatText = `${frontSquat.notes || ''} ${frontSquat.metconMetadata?.eligibilityNotes || ''}`.toLowerCase();
    expect(frontSquatText).toContain('rack');
    expect(frontSquatText).toContain('clean');
    expect(frontSquatText).toContain('oppure');

    // CAT-011: identità RX preservando ID storici
    const hspu = byId('handstand_pushup');
    expect(hspu.id).toBe('handstand_pushup');
    expect(hspu.metconMetadata?.technicalComplexity).toBe('advanced');
    expect(`${hspu.name} ${hspu.notes || ''} ${hspu.metconMetadata?.eligibilityNotes || ''}`).not.toMatch(/pike/i);
    expect(`${hspu.name} ${hspu.notes || ''} ${hspu.metconMetadata?.eligibilityNotes || ''}`).toMatch(/parete/i);

    expect(jumpRope.id).toBe('jump_rope_du');
    expect(jumpRope.metconMetadata?.technicalComplexity).toBe('intermediate');
    expect(`${jumpRope.name} ${jumpRope.notes || ''} ${jumpRope.metconMetadata?.eligibilityNotes || ''}`).toMatch(/double under/i);
    expect(`${jumpRope.name} ${jumpRope.notes || ''} ${jumpRope.metconMetadata?.eligibilityNotes || ''}`).toMatch(/corda/i);
    expect(`${jumpRope.name} ${jumpRope.notes || ''} ${jumpRope.metconMetadata?.eligibilityNotes || ''}`).not.toMatch(/single under|singol/i);

    // CAT-005 + METCON-CATALOG-1B: compatibilità esplicita con Tabata sulle sole varianti eligible incompatibili
    const expectedIntervalAdmittedTabataExcludedIds = [
      // Carries ammessi a INTERVAL (METCON-CATALOG-1B Gruppo A)
      'farmer_walk',
      'dball_carry',
      // Ciclici ammessi a INTERVAL (METCON-CATALOG-1B Gruppo A)
      'vogatore_metcon',
      'skierg',
      'tapis_salita_camminata',
      'curved_treadmill',
    ];

    const expectedIntervalAndTabataExcludedIds = [
      // Carries esclusi da INTERVAL (Gruppo B)
      'farmer_walk_suitcase',
      'farmer_walk_rack',
      // Ciclici esclusi da INTERVAL (Gruppo B)
      'tapis_roulant',
      'air_runner',
      'corsa_libera',
      // Movimenti composti lenti / bilanciere pesante in ciclaggio (Gruppo B)
      'man_makers_db',
      'devil_press',
      'thruster_bilanciere',
    ];

    for (const id of expectedIntervalAdmittedTabataExcludedIds) {
      const v = byId(id);
      expect(v.metconMetadata?.eligibility, `${id} resta eligible`).toBe('eligible');
      expect(v.metconMetadata?.allowedFormats, `${id} allowedFormats`).toEqual([
        'amrap',
        'for_time',
        'rounds_cap',
        'emom',
        'interval',
      ]);
      expect(isVariantMetconAutoEligible(v, { format: 'tabata' }), `${id} escluso da tabata`).toBe(false);
      for (const fmt of ['amrap', 'for_time', 'rounds_cap', 'emom', 'interval'] as const) {
        expect(isVariantMetconAutoEligible(v, { format: fmt }), `${id} ammesso in ${fmt}`).toBe(true);
      }
    }

    for (const id of expectedIntervalAndTabataExcludedIds) {
      const v = byId(id);
      expect(v.metconMetadata?.eligibility, `${id} resta eligible`).toBe('eligible');
      expect(v.metconMetadata?.allowedFormats, `${id} allowedFormats`).toEqual([
        'amrap',
        'for_time',
        'rounds_cap',
        'emom',
      ]);
      expect(isVariantMetconAutoEligible(v, { format: 'tabata' }), `${id} escluso da tabata`).toBe(false);
      expect(isVariantMetconAutoEligible(v, { format: 'interval' }), `${id} escluso da interval`).toBe(false);
      for (const fmt of ['amrap', 'for_time', 'rounds_cap', 'emom'] as const) {
        expect(isVariantMetconAutoEligible(v, { format: fmt }), `${id} ammesso in ${fmt}`).toBe(true);
      }
    }

    const expectedTabataCompatibleIds = [
      'air_bike',
      'shuttle_run_metcon',
      'jump_rope_du',
      'air_squat',
      'push_up',
      'kb_swing',
      'trazioni_sbarra',
      'burpees_classici',
      'wall_ball',
      'sit_up',
      'v_up',
    ];

    for (const id of expectedTabataCompatibleIds) {
      const v = byId(id);
      expect(v.metconMetadata?.eligibility, `${id} resta eligible`).toBe('eligible');
      expect(v.metconMetadata?.allowedFormats, `${id} senza restrizioni artificiali`).toBeUndefined();
      expect(isVariantMetconAutoEligible(v, { format: 'tabata' }), `${id} compatibile con tabata`).toBe(true);
    }

    // Regressione complessiva su tutte le varianti eligible: 54 classificate ammesse, 3 ambigue senza laterality escluse
    const ambiguousUnclassifiedIds = new Set([
      'sandbag_clean',
      'kettlebell_clean_jerk',
      'thruster_kettlebell',
    ]);
    const allEligible = INITIAL_EXERCISE_VARIANTS.filter(
      v => v.metconMetadata?.eligibility === 'eligible'
    );
    expect(allEligible.length).toBe(57);
    for (const v of allEligible) {
      const expectedAuto = !ambiguousUnclassifiedIds.has(v.id);
      expect(isVariantMetconAutoEligible(v, { format: 'amrap' }), `${v.id} amrap`).toBe(expectedAuto);
      expect(isVariantMetconAutoEligible(v, { format: 'for_time' }), `${v.id} for_time`).toBe(expectedAuto);
      expect(isVariantMetconAutoEligible(v, { format: 'emom' }), `${v.id} emom`).toBe(expectedAuto);
    }

    // CAT-010: secondaryPatterns di stacco_manubri
    expect(deadliftDb.primaryPattern).toBe('hinge');
    expect(deadliftDb.secondaryPatterns).toEqual(['core_stability']);
    expect(deadliftDb.secondaryMuscles).toEqual(['glutei', 'dorso', 'core']);

    // CAT-012: distinzione tapis_roulant (corsa) vs tapis_salita_camminata (camminata in salita low-impact)
    const treadmillRun = byId('tapis_roulant');
    const treadmillWalk = byId('tapis_salita_camminata');
    expect(treadmillRun.id).toBe('tapis_roulant');
    expect(treadmillRun.equipment).toBe('tapis_roulant');
    expect(treadmillRun.metconMetadata?.jointImpact).toBe('high');
    expect(treadmillRun.name).toMatch(/Corsa/i);
    expect(treadmillRun.name).not.toMatch(/Incline Walk/i);
    expect(treadmillRun.notes || '').not.toMatch(/camminata/i);

    expect(treadmillWalk.id).toBe('tapis_salita_camminata');
    expect(treadmillWalk.equipment).toBe('tapis_roulant');
    expect(treadmillWalk.metconMetadata?.jointImpact).toBe('low');
    expect(treadmillWalk.name).toMatch(/camminata/i);
    expect(treadmillWalk.name).toMatch(/salita/i);
  });

  it('G — M.3.2.1-C.2: presenza, validità e coerenza dei metadati di carico, attrezzatura, ambiente e ridondanza nel catalogo arricchito', () => {
    const activeVariants = INITIAL_EXERCISE_VARIANTS.filter(
      v => v.metconMetadata?.eligibility !== 'not_eligible'
    );
    const notEligibleVariants = INITIAL_EXERCISE_VARIANTS.filter(
      v => v.metconMetadata?.eligibility === 'not_eligible'
    );

    expect(activeVariants).toHaveLength(73);
    expect(notEligibleVariants).toHaveLength(28);
    expect(INITIAL_EXERCISE_VARIANTS).toHaveLength(101);

    // Tutte le 73 attive hanno loadMode, equipmentRequirements ed environmentRequirements validi
    for (const v of activeVariants) {
      const meta = v.metconMetadata!;
      expect(meta.loadMode, `${v.id} loadMode`).toBeDefined();
      expect(VALID_LOAD_MODE_SET.has(meta.loadMode!), `${v.id} loadMode valido`).toBe(true);

      expect(Array.isArray(meta.equipmentRequirements), `${v.id} equipmentRequirements array`).toBe(true);
      for (const group of meta.equipmentRequirements!) {
        expect(Array.isArray(group), `${v.id} gruppo array`).toBe(true);
        expect(group.length, `${v.id} gruppo non vuoto`).toBeGreaterThan(0);
        for (const token of group) {
          expect(VALID_METCON_EQUIPMENT_TOKEN_SET.has(token), `${v.id} token valido`).toBe(true);
        }
      }

      expect(Array.isArray(meta.environmentRequirements), `${v.id} environmentRequirements array`).toBe(true);
      for (const env of meta.environmentRequirements!) {
        expect(VALID_ENVIRONMENT_REQUIREMENT_SET.has(env), `${v.id} env valido`).toBe(true);
      }
    }

    // Le 28 not_eligible non hanno campi C.2
    for (const v of notEligibleVariants) {
      expect(v.metconMetadata?.loadMode, `${v.id} not_eligible loadMode`).toBeUndefined();
      expect(v.metconMetadata?.equipmentRequirements, `${v.id} not_eligible equipmentRequirements`).toBeUndefined();
      expect(v.metconMetadata?.environmentRequirements, `${v.id} not_eligible environmentRequirements`).toBeUndefined();
      expect(v.metconMetadata?.redundancyGroup, `${v.id} not_eligible redundancyGroup`).toBeUndefined();
    }

    // Esattamente 6 gruppi di ridondanza, con esattamente 2 varianti ciascuno
    const redundancyMap = new Map<string, string[]>();
    for (const v of INITIAL_EXERCISE_VARIANTS) {
      const g = v.metconMetadata?.redundancyGroup;
      if (g) {
        const list = redundancyMap.get(g) || [];
        list.push(v.id);
        redundancyMap.set(g, list);
      }
    }
    expect(redundancyMap.size).toBe(6);
    for (const [groupName, members] of redundancyMap.entries()) {
      expect(members.length, `Gruppo ${groupName} deve avere 2 membri`).toBe(2);
      for (const id of members) {
        const v = INITIAL_EXERCISE_VARIANTS.find(x => x.id === id)!;
        expect(v.metconMetadata?.eligibility, `${id} in gruppo ${groupName} deve essere eligible`).toBe('eligible');
      }
    }
  });
});


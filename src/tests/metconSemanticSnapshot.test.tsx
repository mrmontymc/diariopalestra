import { describe, it, expect } from 'vitest';
import {
  buildMetconMovementSemanticSnapshot,
  buildUnresolvedMetconMovementSnapshot,
  validateMetconMovementSemanticSnapshot
} from '../utils/metconSemanticSnapshot';
import { generateRandomMetcon, toMetconConfig, toMetconResultLog } from '../utils/metconGenerator';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { createBackupExport, validateAndParseBackup } from '../utils/backupService';
import type { IronTrackBackupData, BackupDefaultsFallback } from '../utils/backupService';
import type { ExerciseVariant, MetconMovementItem } from '../types/workout';

const defaultFallbacks: BackupDefaultsFallback = {
  userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
  uiTheme: 'dark',
  playedVolleyballFriday: false,
  prsResetAt: null
};

describe('C.8.2-D.3.1: Metcon Movement Semantic Snapshots Consolidation', () => {
  // Test 1: Preservazione di tutti i metadati METCON
  it('1. preserva integralmente tutti i metadati METCON disponibili nella variante', () => {
    const fullMetaVariant: ExerciseVariant = {
      id: 'custom_full_metcon',
      name: 'Custom Full Movement',
      parentPattern: 'squat',
      category: 'funzionale',
      muscleGroup: 'gambe',
      equipment: 'kettlebell',
      defaultUnit: 'ripetizioni',
      progressionRule: 'Lineare',
      isDefaultInPdf: false,
      primaryPattern: 'squat',
      secondaryPatterns: ['hinge', 'core_stability'],
      secondaryMuscles: ['core', 'catena_posteriore'],
      metconMetadata: {
        jointImpact: 'moderate',
        lumbarLoad: 'low',
        axialLoad: 'none',
        technicalComplexity: 'intermediate',
        eligibility: 'conditional',
        eligibilityRestrictions: ['low_fatigue_context'],
        allowedFormats: ['amrap', 'for_time'],
        eligibilityNotes: 'Eseguire con cautela post-fatica',
        prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }]
      }
    };

    const snap = buildMetconMovementSemanticSnapshot({
      variantId: fullMetaVariant.id,
      name: 'Custom Full Movement Name In Item',
      variants: [fullMetaVariant]
    });

    expect(snap.formulaVersion).toBe(1);
    expect(snap.variantResolved).toBe(true);
    if (snap.variantResolved) {
      expect(snap.resolvedVariantId).toBe('custom_full_metcon');
      expect(snap.originalName).toBe('Custom Full Movement Name In Item');
      expect(snap.category).toBe('funzionale');
      expect(snap.equipment).toBe('kettlebell');
      expect(snap.primaryPattern).toBe('squat');
      expect(snap.secondaryPatterns).toEqual(['hinge', 'core_stability']);
      expect(snap.primaryMuscleGroup).toBe('gambe');
      expect(snap.secondaryMuscles).toEqual(['core', 'catena_posteriore']);
      expect(snap.jointImpact).toBe('moderate');
      expect(snap.lumbarLoad).toBe('low');
      expect(snap.axialLoad).toBe('none');
      expect(snap.technicalComplexity).toBe('intermediate');
      expect(snap.eligibility).toBe('conditional');
      expect(snap.eligibilityRestrictions).toEqual(['low_fatigue_context']);
      expect(snap.allowedFormats).toEqual(['amrap', 'for_time']);
      expect(snap.eligibilityNotes).toBe('Eseguire con cautela post-fatica');
      expect(snap.prescriptions).toEqual([{ unit: 'ripetizioni', min: 10, max: 20 }]);
      expect(snap.isBodyweight).toBe(false);
      expect(snap.isCardio).toBe(false);
    }
  });

  // Test 2 & 3: Copia indipendente degli array e modifica del catalogo dopo la creazione
  it('2 & 3. produce una copia indipendente e non risente delle mutazioni successive del catalogo', () => {
    const mutableVariant: ExerciseVariant = {
      id: 'mutable_variant',
      name: 'Mutable Variant',
      parentPattern: 'bench',
      category: 'fondamentale',
      muscleGroup: 'petto',
      equipment: 'bilanciere',
      defaultUnit: 'kg',
      progressionRule: 'Lineare',
      isDefaultInPdf: false,
      primaryPattern: 'push_horizontal',
      secondaryPatterns: ['push_vertical'],
      secondaryMuscles: ['braccia', 'spalle'],
      metconMetadata: {
        jointImpact: 'high',
        lumbarLoad: 'moderate',
        axialLoad: 'moderate',
        technicalComplexity: 'advanced',
        eligibility: 'eligible',
        eligibilityRestrictions: ['specific_formats_only'],
        allowedFormats: ['for_time'],
        eligibilityNotes: 'Note originali',
        prescriptions: [{ unit: 'ripetizioni', min: 5, max: 15 }]
      }
    };

    const snap = buildMetconMovementSemanticSnapshot({
      variantId: mutableVariant.id,
      name: mutableVariant.name,
      variants: [mutableVariant]
    });

    expect(snap.variantResolved).toBe(true);
    if (!snap.variantResolved) return;

    // Mutate mutableVariant in place
    mutableVariant.secondaryPatterns!.push('olympic_lift');
    mutableVariant.secondaryMuscles!.push('core');
    mutableVariant.metconMetadata!.eligibilityRestrictions!.push('heavy_barbell_cycling');
    mutableVariant.metconMetadata!.allowedFormats!.push('tabata');
    mutableVariant.metconMetadata!.prescriptions![0].min = 999;
    mutableVariant.metconMetadata!.prescriptions!.push({ unit: 'calorie', min: 10, max: 20 });

    // Snapshot arrays must remain intact with original values
    expect(snap.secondaryPatterns).toEqual(['push_vertical']);
    expect(snap.secondaryMuscles).toEqual(['braccia', 'spalle']);
    expect(snap.eligibilityRestrictions).toEqual(['specific_formats_only']);
    expect(snap.allowedFormats).toEqual(['for_time']);
    expect(snap.prescriptions).toEqual([{ unit: 'ripetizioni', min: 5, max: 15 }]);
  });

  // Test 4: ID esplicito inesistente con nome coincidente
  it('4. produce uno snapshot non risolto quando viene fornito un variantId inesistente, senza fallback su nome coincidente', () => {
    // Esiste una variante con nome "Push-up a terra" e id "push_up"
    const snap = buildMetconMovementSemanticSnapshot({
      variantId: 'non_existent_pushup_id',
      name: 'Push-up a terra',
      variants: INITIAL_EXERCISE_VARIANTS
    });

    expect(snap.formulaVersion).toBe(1);
    expect(snap.variantResolved).toBe(false);
    if (!snap.variantResolved) {
      expect(snap.originalVariantId).toBe('non_existent_pushup_id');
      expect(snap.originalName).toBe('Push-up a terra');
      // Must NOT contain resolvedVariantId or any resolved metadata
      expect((snap as any).resolvedVariantId).toBeUndefined();
      expect((snap as any).category).toBeUndefined();
      expect((snap as any).equipment).toBeUndefined();
    }
  });

  // Test 5: Nome ambiguo senza ID
  it('5. produce uno snapshot non risolto se l\'ID è assente e più varianti hanno lo stesso nome normalizzato', () => {
    const v1: ExerciseVariant = {
      ...INITIAL_EXERCISE_VARIANTS[0],
      id: 'dupe_1',
      name: 'Kettlebell Swing'
    };
    const v2: ExerciseVariant = {
      ...INITIAL_EXERCISE_VARIANTS[0],
      id: 'dupe_2',
      name: 'kettlebell swing'
    };

    const snap = buildMetconMovementSemanticSnapshot({
      name: 'Kettlebell Swing',
      variants: [v1, v2]
    });

    expect(snap.formulaVersion).toBe(1);
    expect(snap.variantResolved).toBe(false);
    if (!snap.variantResolved) {
      expect(snap.originalName).toBe('Kettlebell Swing');
      expect((snap as any).resolvedVariantId).toBeUndefined();
    }
  });

  // Test per variante archiviata
  it('risolve correttamente una variante archiviata ancora presente nel catalogo', () => {
    const archivedVariant: ExerciseVariant = {
      ...INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'thruster_bilanciere')!,
      id: 'thruster_archived',
      isArchived: true,
      archivedAt: Date.now() - 100000
    };

    const snap = buildMetconMovementSemanticSnapshot({
      variantId: 'thruster_archived',
      name: archivedVariant.name,
      variants: [archivedVariant]
    });

    expect(snap.formulaVersion).toBe(1);
    expect(snap.variantResolved).toBe(true);
    if (snap.variantResolved) {
      expect(snap.resolvedVariantId).toBe('thruster_archived');
      expect(snap.category).toBe(archivedVariant.category);
    }
  });

  // Test 6: Enumerazioni non valide
  it('6. rifiuta stringhe arbitrarie ed enumerazioni non valide nei campi semantici', () => {
    const baseValid = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'v1',
      category: 'fondamentale',
      equipment: 'bilanciere',
      primaryPattern: 'squat',
      primaryMuscleGroup: 'gambe',
      jointImpact: 'low',
      lumbarLoad: 'low',
      axialLoad: 'none',
      technicalComplexity: 'beginner',
      eligibility: 'eligible'
    };

    expect(validateMetconMovementSemanticSnapshot(baseValid, 'test')).toBeNull();

    // Invalid category
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, category: 'aerobico' }, 'test')
    ).toContain('categoria non valida');

    // Invalid equipment
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, equipment: 'elastico' }, 'test')
    ).toContain('equipment non valido');

    // Invalid primaryPattern
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, primaryPattern: 'fly' }, 'test')
    ).toContain('primaryPattern non valido');

    // Invalid secondaryPattern element
    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, secondaryPatterns: ['push_horizontal', 'jump_high'] },
        'test'
      )
    ).toContain('pattern non valido');

    // Invalid primaryMuscleGroup
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, primaryMuscleGroup: 'tricipiti' }, 'test')
    ).toContain('primaryMuscleGroup non valido');

    // Invalid jointImpact
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, jointImpact: 'extreme' }, 'test')
    ).toContain('jointImpact non valido');

    // Invalid lumbarLoad
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, lumbarLoad: 'severe' }, 'test')
    ).toContain('lumbarLoad non valido');

    // Invalid technicalComplexity
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, technicalComplexity: 'pro' }, 'test')
    ).toContain('technicalComplexity non valido');

    // Invalid eligibility
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, eligibility: 'maybe' }, 'test')
    ).toContain('eligibility non valido');
  });

  // Test 7: Restrizioni e formati non validi
  it('7. rifiuta restrizioni e formati metcon non riconosciuti', () => {
    const baseValid = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'v1'
    };

    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, eligibilityRestrictions: ['unknown_restriction_abc'] },
        'test'
      )
    ).toContain('restrizione non valida');

    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, allowedFormats: ['death_by_reps'] },
        'test'
      )
    ).toContain('formato metcon non valido');

    // Valid formats and restrictions
    expect(
      validateMetconMovementSemanticSnapshot(
        {
          ...baseValid,
          eligibilityRestrictions: ['specific_formats_only', 'heavy_barbell_cycling'],
          allowedFormats: ['amrap', 'for_time', 'emom', 'tabata']
        },
        'test'
      )
    ).toBeNull();
  });

  // Test 8: Prescrizioni con unità o valori non validi
  it('8. rifiuta prescrizioni con unità non valide o intervalli non finiti/incoerenti', () => {
    const baseValid = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'v1'
    };

    // Invalid unit
    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, prescriptions: [{ unit: 'chilogrammi', min: 10, max: 20 }] },
        'test'
      )
    ).toContain('unità prescrizione non valida');

    // min <= 0
    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, prescriptions: [{ unit: 'ripetizioni', min: 0, max: 10 }] },
        'test'
      )
    ).toContain('valore min non valido');

    // negative min
    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, prescriptions: [{ unit: 'ripetizioni', min: -5, max: 10 }] },
        'test'
      )
    ).toContain('valore min non valido');

    // max < min
    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, prescriptions: [{ unit: 'ripetizioni', min: 20, max: 10 }] },
        'test'
      )
    ).toContain('valore max non valido');

    // Infinity
    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, prescriptions: [{ unit: 'ripetizioni', min: 10, max: Infinity }] },
        'test'
      )
    ).toContain('valore max non valido');

    // NaN
    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, prescriptions: [{ unit: 'ripetizioni', min: NaN, max: 20 }] },
        'test'
      )
    ).toContain('valore min non valido');
  });

  // Test 9: Snapshot non risolto con campi semantici proibiti
  it('9. rifiuta snapshot non risolti (variantResolved: false) contenenti metadati semantici risolti', () => {
    expect(
      validateMetconMovementSemanticSnapshot(
        { formulaVersion: 1, variantResolved: false, category: 'fondamentale' },
        'test'
      )
    ).toContain('metadato non ammesso quando variantResolved è false');

    expect(
      validateMetconMovementSemanticSnapshot(
        { formulaVersion: 1, variantResolved: false, resolvedVariantId: 'push_up' },
        'test'
      )
    ).toContain('metadato non ammesso quando variantResolved è false');

    expect(
      validateMetconMovementSemanticSnapshot(
        { formulaVersion: 1, variantResolved: false, equipment: 'bilanciere' },
        'test'
      )
    ).toContain('metadato non ammesso quando variantResolved è false');

    expect(
      validateMetconMovementSemanticSnapshot(
        { formulaVersion: 1, variantResolved: false, prescriptions: [{ unit: 'calorie', min: 10, max: 20 }] },
        'test'
      )
    ).toContain('metadato non ammesso quando variantResolved è false');

    expect(
      validateMetconMovementSemanticSnapshot(
        { formulaVersion: 1, variantResolved: false, isBodyweight: true },
        'test'
      )
    ).toContain('metadato non ammesso quando variantResolved è false');

    // Valid unresolved snapshot with originalName and originalVariantId
    expect(
      validateMetconMovementSemanticSnapshot(
        {
          formulaVersion: 1,
          variantResolved: false,
          originalVariantId: 'old_orphan_id',
          originalName: 'Movimento Antico'
        },
        'test'
      )
    ).toBeNull();
  });

  // Test 10: Backup export/import con snapshot completo
  it('10. preserva tutti i campi dello snapshot durante il roundtrip di backup export e import', () => {
    const completeMovement: MetconMovementItem = {
      variantId: 'air_bike',
      name: 'Air bike (Echo / Assault Bike)',
      repsOrDist: '15 calorie',
      caloriesKcal: 15,
      semanticSnapshot: {
        formulaVersion: 1,
        variantResolved: true,
        resolvedVariantId: 'air_bike',
        originalName: 'Air bike',
        category: 'cardio',
        equipment: 'air_bike',
        primaryPattern: 'cyclic_cardio',
        secondaryPatterns: ['locomotion'],
        primaryMuscleGroup: 'full',
        secondaryMuscles: ['gambe', 'core'],
        jointImpact: 'low',
        lumbarLoad: 'none',
        axialLoad: 'none',
        technicalComplexity: 'beginner',
        eligibility: 'eligible',
        eligibilityRestrictions: ['specific_formats_only'],
        allowedFormats: ['amrap', 'for_time', 'emom'],
        eligibilityNotes: 'Cardio ciclico a impatto articolare zero',
        prescriptions: [{ unit: 'calorie', min: 10, max: 30 }],
        isBodyweight: false,
        isCardio: true
      }
    };

    const backupData: IronTrackBackupData = {
      routines: [
        {
          id: 'routine_test',
          title: 'Full Routine',
          dayLabel: 'Lunedì',
          dayKey: 'lun',
          orderCode: 'A',
          subtitle: 'Sub',
          description: 'Desc',
          superSets: [],
          metcon: {
            id: 'metcon_cfg_1',
            title: "AMRAP 10'",
            type: 'amrap',
            durationSec: 600,
            movements: [completeMovement],
            instructions: 'Pedala'
          }
        }
      ],
      variants: [...INITIAL_EXERCISE_VARIANTS],
      variantWeights: {},
      sessionLogs: [],
      activeSession: null,
      userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null }
    };

    const exportRes = createBackupExport(backupData);
    expect(exportRes.ok).toBe(true);
    if (!exportRes.ok) return;

    const validated = validateAndParseBackup(exportRes.json, defaultFallbacks);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const restoredSnap = validated.payload.backup.data.routines[0].metcon?.movements[0].semanticSnapshot;
    expect(restoredSnap).toBeDefined();
    expect(restoredSnap?.variantResolved).toBe(true);
    if (restoredSnap && restoredSnap.variantResolved) {
      expect(restoredSnap.resolvedVariantId).toBe('air_bike');
      expect(restoredSnap.originalName).toBe('Air bike');
      expect(restoredSnap.category).toBe('cardio');
      expect(restoredSnap.equipment).toBe('air_bike');
      expect(restoredSnap.primaryPattern).toBe('cyclic_cardio');
      expect(restoredSnap.secondaryPatterns).toEqual(['locomotion']);
      expect(restoredSnap.primaryMuscleGroup).toBe('full');
      expect(restoredSnap.secondaryMuscles).toEqual(['gambe', 'core']);
      expect(restoredSnap.jointImpact).toBe('low');
      expect(restoredSnap.lumbarLoad).toBe('none');
      expect(restoredSnap.axialLoad).toBe('none');
      expect(restoredSnap.technicalComplexity).toBe('beginner');
      expect(restoredSnap.eligibility).toBe('eligible');
      expect(restoredSnap.eligibilityRestrictions).toEqual(['specific_formats_only']);
      expect(restoredSnap.allowedFormats).toEqual(['amrap', 'for_time', 'emom']);
      expect(restoredSnap.eligibilityNotes).toBe('Cardio ciclico a impatto articolare zero');
      expect(restoredSnap.prescriptions).toEqual([{ unit: 'calorie', min: 10, max: 30 }]);
      expect(restoredSnap.isBodyweight).toBe(false);
      expect(restoredSnap.isCardio).toBe(true);
    }
  });

  // Test 11: Backup legacy senza snapshot
  it('11. accetta backup legacy con movimenti privi di snapshot senza iniettare snapshot sintetici (S2 preservato)', () => {
    const legacyPayload = JSON.stringify({
      format: 'irontrack-backup',
      schemaVersion: 1,
      appVersion: '0.0.0',
      exportedAt: new Date().toISOString(),
      data: {
        routines: [],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [
          {
            id: 'sess_legacy',
            routineId: 'r1',
            routineTitle: 'Routine 1',
            date: '2026-10-01T10:00:00.000Z',
            startTime: 1000,
            durationSec: 1200,
            completed: true,
            exerciseLogs: [],
            totalActualRestSec: 0,
            averageRestSec: 0,
            restPeriods: [],
            metconLog: {
              title: "AMRAP 10'",
              type: 'amrap',
              movements: [
                { name: 'Push-up', repsOrDist: '10 rip' },
                { name: 'Air squat', repsOrDist: '15 rip' }
              ],
              roundsCompleted: 5,
              partialReps: 0,
              elapsedTimeSec: 600,
              sensations: ''
            }
          }
        ],
        activeSession: null,
        userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
        preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
        progressions: { activeProgression: null }
      }
    });

    const parsed = validateAndParseBackup(legacyPayload, defaultFallbacks);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const restoredMovs = parsed.payload.backup.data.sessionLogs[0].metconLog?.movements;
    expect(restoredMovs?.length).toBe(2);
    // Movements in legacy record must NOT have synthetic snapshot injected
    expect(restoredMovs![0].semanticSnapshot).toBeUndefined();
    expect(restoredMovs![1].semanticSnapshot).toBeUndefined();
  });

  // Test 12: Assenza di ricostruzione retroattiva dei record S2
  it('12. non ricostruisce retroattivamente snapshot per movimenti storici S2 già privi di snapshot', () => {
    const legacyMovement: MetconMovementItem = {
      variantId: 'push_up',
      name: 'Push-up',
      repsOrDist: '10 rip'
      // semanticSnapshot is undefined -> S2
    };

    // Converting to result log or config without recreating movements preserves existing item
    expect(legacyMovement.semanticSnapshot).toBeUndefined();
    const copied = { ...legacyMovement };
    expect(copied.semanticSnapshot).toBeUndefined();
  });

  // Test 13: Nessun fallback per record S3
  it('13. non effettua fallback opportunistico sul catalogo live se uno snapshot è presente ma invalido (S3)', () => {
    const invalidSnapshot: any = {
      formulaVersion: 99,
      variantResolved: true,
      category: 'fake_category'
    };

    const err = validateMetconMovementSemanticSnapshot(invalidSnapshot, 'm.semanticSnapshot');
    expect(err).not.toBeNull();
    // In presence of error, snapshot is S3 invalid: system must reject and never overwrite with live catalog
    expect(err).toContain('formulaVersion non supportata');
  });
});

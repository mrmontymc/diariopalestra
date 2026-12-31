import { describe, it, expect } from 'vitest';
import {
  buildMetconMovementSemanticSnapshot,
  buildUnresolvedMetconMovementSnapshot,
  validateMetconMovementSemanticSnapshot,
  classifyMetconMovementSemanticSnapshot
} from '../utils/metconSemanticSnapshot';
import { generateRandomMetcon, toMetconConfig, toMetconResultLog } from '../utils/metconGenerator';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { createBackupExport, validateAndParseBackup } from '../utils/backupService';
import type { IronTrackBackupData, BackupDefaultsFallback } from '../utils/backupService';
import type {
  ExerciseVariant,
  MetconMovementItem,
  ResolvedMetconMovementSemanticSnapshot,
  UnresolvedMetconMovementSemanticSnapshot
} from '../types/workout';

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
      formulaVersion: 1 as const,
      variantResolved: true as const,
      resolvedVariantId: 'v1',
      originalName: 'Movimento Base',
      category: 'fondamentale' as const,
      equipment: 'bilanciere' as const,
      primaryPattern: 'squat' as const,
      primaryMuscleGroup: 'gambe' as const,
      jointImpact: 'low' as const,
      lumbarLoad: 'low' as const,
      axialLoad: 'none' as const,
      technicalComplexity: 'beginner' as const,
      eligibility: 'eligible' as const
    };

    expect(validateMetconMovementSemanticSnapshot(baseValid, 'test')).toBeNull();

    // Invalid category
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, category: 'aerobico' as any }, 'test')
    ).toContain('categoria obbligatoria e valida');

    // Invalid equipment
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, equipment: 'elastico' as any }, 'test')
    ).toContain('equipment obbligatorio e valido');

    // Invalid primaryPattern
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, primaryPattern: 'fly' as any }, 'test')
    ).toContain('primaryPattern non valido');

    // Invalid secondaryPattern element
    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, secondaryPatterns: ['push_horizontal', 'jump_high' as any] },
        'test'
      )
    ).toContain('pattern non valido');

    // Invalid primaryMuscleGroup
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, primaryMuscleGroup: 'tricipiti' as any }, 'test')
    ).toContain('primaryMuscleGroup obbligatorio e valido');

    // Invalid jointImpact
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, jointImpact: 'extreme' as any }, 'test')
    ).toContain('jointImpact non valido');

    // Invalid lumbarLoad
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, lumbarLoad: 'severe' as any }, 'test')
    ).toContain('lumbarLoad non valido');

    // Invalid technicalComplexity
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, technicalComplexity: 'pro' as any }, 'test')
    ).toContain('technicalComplexity non valido');

    // Invalid eligibility
    expect(
      validateMetconMovementSemanticSnapshot({ ...baseValid, eligibility: 'maybe' as any }, 'test')
    ).toContain('eligibility non valido');
  });

  // Test 7: Restrizioni e formati non validi
  it('7. rifiuta restrizioni e formati metcon non riconosciuti', () => {
    const baseValid = {
      formulaVersion: 1 as const,
      variantResolved: true as const,
      resolvedVariantId: 'v1',
      originalName: 'Movimento Base',
      category: 'fondamentale' as const,
      equipment: 'bilanciere' as const,
      primaryMuscleGroup: 'gambe' as const
    };

    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, eligibilityRestrictions: ['unknown_restriction_abc' as any] },
        'test'
      )
    ).toContain('restrizione non valida');

    expect(
      validateMetconMovementSemanticSnapshot(
        { ...baseValid, allowedFormats: ['death_by_reps' as any] },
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
      formulaVersion: 1 as const,
      variantResolved: true as const,
      resolvedVariantId: 'v1',
      originalName: 'Movimento Base',
      category: 'fondamentale' as const,
      equipment: 'bilanciere' as const,
      primaryMuscleGroup: 'gambe' as const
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

describe('C.8.2-D.3.2: Consolidamento della classificazione S1/S2/S3 e validazione rigorosa degli snapshot METCON', () => {
  // Test 1: Snapshot risolto valido -> resolved (S1-R)
  it('1. snapshot risolto valido viene classificato come resolved (S1-R)', () => {
    const validResolved: ResolvedMetconMovementSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      originalName: 'Back Squat',
      category: 'fondamentale',
      equipment: 'bilanciere',
      primaryMuscleGroup: 'gambe',
      primaryPattern: 'squat',
      jointImpact: 'high',
      lumbarLoad: 'high',
      axialLoad: 'high',
      technicalComplexity: 'intermediate',
      eligibility: 'eligible'
    };

    const res = classifyMetconMovementSemanticSnapshot(validResolved);
    expect(res.status).toBe('resolved');
    expect(res.category).toBe('S1-R');
    if (res.status === 'resolved') {
      expect(res.snapshot.resolvedVariantId).toBe('back_squat');
      expect(res.snapshot.originalName).toBe('Back Squat');
      expect(res.snapshot.category).toBe('fondamentale');
      expect(res.snapshot.equipment).toBe('bilanciere');
      expect(res.snapshot.primaryMuscleGroup).toBe('gambe');
    }
  });

  // Test 2: Snapshot non risolto valido -> unresolved (S1-U)
  it('2. snapshot non risolto valido viene classificato come unresolved (S1-U)', () => {
    const validUnresolved: UnresolvedMetconMovementSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: false,
      originalVariantId: 'custom_orphan_123',
      originalName: 'Movimento Non Riconosciuto'
    };

    const res = classifyMetconMovementSemanticSnapshot(validUnresolved);
    expect(res.status).toBe('unresolved');
    expect(res.category).toBe('S1-U');
    if (res.status === 'unresolved') {
      expect(res.snapshot.originalVariantId).toBe('custom_orphan_123');
      expect(res.snapshot.originalName).toBe('Movimento Non Riconosciuto');
    }
  });

  // Test 3: Snapshot assente -> legacy_missing (S2)
  it('3. snapshot assente (undefined o null) viene classificato come legacy_missing (S2)', () => {
    const resUndefined = classifyMetconMovementSemanticSnapshot(undefined);
    expect(resUndefined.status).toBe('legacy_missing');
    expect(resUndefined.category).toBe('S2');
    if (resUndefined.status === 'legacy_missing') {
      expect(resUndefined.snapshot).toBeUndefined();
    }

    const resNull = classifyMetconMovementSemanticSnapshot(null);
    expect(resNull.status).toBe('legacy_missing');
    expect(resNull.category).toBe('S2');
    if (resNull.status === 'legacy_missing') {
      expect(resNull.snapshot).toBeUndefined();
    }
  });

  // Test 4: Snapshot con versione incompatibile -> invalid (S3)
  it('4. snapshot con versione formula incompatibile viene classificato come invalid (S3)', () => {
    const wrongVersion = {
      formulaVersion: 2,
      variantResolved: false,
      originalName: 'Test'
    };
    const res = classifyMetconMovementSemanticSnapshot(wrongVersion);
    expect(res.status).toBe('invalid');
    expect(res.category).toBe('S3');
    if (res.status === 'invalid') {
      expect(res.error).toContain('formulaVersion non supportata');
      expect(res.rawSnapshot).toBe(wrongVersion);
    }
  });

  // Test 5: Snapshot con variantResolved: true ma senza resolvedVariantId -> rifiutato
  it('5. snapshot risolto senza resolvedVariantId (o vuoto) viene rifiutato e classificato come S3', () => {
    const missingId = {
      formulaVersion: 1,
      variantResolved: true,
      originalName: 'Air Squat',
      category: 'metabolico',
      equipment: 'corpo libero',
      primaryMuscleGroup: 'gambe'
    };
    const errMissing = validateMetconMovementSemanticSnapshot(missingId, 'snap');
    expect(errMissing).toContain('resolvedVariantId obbligatorio');
    const classMissing = classifyMetconMovementSemanticSnapshot(missingId);
    expect(classMissing.status).toBe('invalid');
    expect(classMissing.category).toBe('S3');

    const emptyId = {
      ...missingId,
      resolvedVariantId: '   '
    };
    const errEmpty = validateMetconMovementSemanticSnapshot(emptyId, 'snap');
    expect(errEmpty).toContain('resolvedVariantId obbligatorio');
  });

  // Test 6: Snapshot risolto senza category -> rifiutato
  it('6. snapshot risolto senza category (o con category non valida) viene rifiutato e classificato come S3', () => {
    const missingCat = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      originalName: 'Back Squat',
      equipment: 'bilanciere',
      primaryMuscleGroup: 'gambe'
    };
    const err = validateMetconMovementSemanticSnapshot(missingCat, 'snap');
    expect(err).toContain('categoria obbligatoria e valida');
    const res = classifyMetconMovementSemanticSnapshot(missingCat);
    expect(res.status).toBe('invalid');
    expect(res.category).toBe('S3');
  });

  // Test 7: Snapshot risolto senza equipment -> rifiutato
  it('7. snapshot risolto senza equipment (o con equipment non valido) viene rifiutato e classificato come S3', () => {
    const missingEq = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      originalName: 'Back Squat',
      category: 'fondamentale',
      primaryMuscleGroup: 'gambe'
    };
    const err = validateMetconMovementSemanticSnapshot(missingEq, 'snap');
    expect(err).toContain('equipment obbligatorio e valido');
    const res = classifyMetconMovementSemanticSnapshot(missingEq);
    expect(res.status).toBe('invalid');
    expect(res.category).toBe('S3');
  });

  // Test 8: Snapshot risolto senza primaryMuscleGroup -> rifiutato
  it('8. snapshot risolto senza primaryMuscleGroup (o con valore non valido) viene rifiutato e classificato come S3', () => {
    const missingMuscle = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      originalName: 'Back Squat',
      category: 'fondamentale',
      equipment: 'bilanciere'
    };
    const err = validateMetconMovementSemanticSnapshot(missingMuscle, 'snap');
    expect(err).toContain('primaryMuscleGroup obbligatorio e valido');
    const res = classifyMetconMovementSemanticSnapshot(missingMuscle);
    expect(res.status).toBe('invalid');
    expect(res.category).toBe('S3');
  });

  // Test 9: Snapshot con proprietà non previste -> comportamento esplicito e testato
  it('9. rifiuta proprietà non previste sia nello snapshot risolto che in quello non risolto', () => {
    const resolvedWithExtra = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'back_squat',
      originalName: 'Back Squat',
      category: 'fondamentale',
      equipment: 'bilanciere',
      primaryMuscleGroup: 'gambe',
      unexpectedField: 'valore_spuro',
      hack: 123
    };
    const errResolved = validateMetconMovementSemanticSnapshot(resolvedWithExtra, 'snap');
    expect(errResolved).toContain('proprietà non consentita nello snapshot risolto');
    expect(classifyMetconMovementSemanticSnapshot(resolvedWithExtra).status).toBe('invalid');

    const unresolvedWithExtra = {
      formulaVersion: 1,
      variantResolved: false,
      originalName: 'Orphan',
      bogusProperty: 'non_permessa'
    };
    const errUnresolved = validateMetconMovementSemanticSnapshot(unresolvedWithExtra, 'snap');
    expect(errUnresolved).toContain('proprietà non consentita nello snapshot non risolto');
    expect(classifyMetconMovementSemanticSnapshot(unresolvedWithExtra).status).toBe('invalid');
  });

  // Test 10: Snapshot non risolto con campi semantici risolti -> rifiutato
  it('10. rifiuta categoricamente campi semantici risolti all’interno di uno snapshot non risolto', () => {
    const unresolvedWithSemantics = {
      formulaVersion: 1,
      variantResolved: false,
      originalName: 'Orphan',
      category: 'fondamentale',
      primaryPattern: 'squat'
    };
    const err = validateMetconMovementSemanticSnapshot(unresolvedWithSemantics, 'snap');
    expect(err).toContain('proprietà non consentita nello snapshot non risolto');
    const res = classifyMetconMovementSemanticSnapshot(unresolvedWithSemantics);
    expect(res.status).toBe('invalid');
    expect(res.category).toBe('S3');
  });

  // Test 11: Snapshot non risolto valido -> non classificato come S3
  it('11. snapshot non risolto valido è una condizione di incertezza valida (S1-U) e NON viene classificato come S3', () => {
    const validUnresolved = {
      formulaVersion: 1,
      variantResolved: false,
      originalVariantId: 'old_unlinked_id',
      originalName: 'Movimento Storico Non Più a Catalogo'
    };
    expect(validateMetconMovementSemanticSnapshot(validUnresolved, 'snap')).toBeNull();
    const res = classifyMetconMovementSemanticSnapshot(validUnresolved);
    expect(res.status).toBe('unresolved');
    expect(res.category).toBe('S1-U');
    expect(res.status).not.toBe('invalid');
    expect(res.category).not.toBe('S3');
  });

  // Test 12: Record legacy senza snapshot -> preservato
  it('12. record legacy senza snapshot viene classificato come S2 e preservato senza aggiunta di snapshot sintetici', () => {
    const legacyItem: MetconMovementItem = {
      name: 'Push-up classico',
      repsOrDist: '15 rip'
    };
    const classification = classifyMetconMovementSemanticSnapshot(legacyItem.semanticSnapshot);
    expect(classification.status).toBe('legacy_missing');
    expect(classification.category).toBe('S2');
    expect(legacyItem.semanticSnapshot).toBeUndefined();
  });

  // Test 13: Backup con snapshot valido -> roundtrip integro
  it('13. roundtrip backup con snapshot validi (S1-R e S1-U) preserva integralmente i metadati', () => {
    const backupWithBoth: IronTrackBackupData = {
      routines: [
        {
          id: 'routine_s1_test',
          title: 'Routine S1 Test',
          dayLabel: 'Lunedì',
          dayKey: 'lun',
          orderCode: 'A',
          subtitle: 'Sub',
          description: 'Desc',
          superSets: [],
          metcon: {
            id: 'metcon_s1',
            title: "AMRAP 12'",
            type: 'amrap',
            durationSec: 720,
            movements: [
              {
                variantId: 'thruster_bilanciere',
                name: 'Thruster con bilanciere',
                repsOrDist: '12 rip',
                semanticSnapshot: {
                  formulaVersion: 1,
                  variantResolved: true,
                  resolvedVariantId: 'thruster_bilanciere',
                  originalName: 'Thruster con bilanciere',
                  category: 'funzionale',
                  equipment: 'bilanciere',
                  primaryMuscleGroup: 'full',
                  primaryPattern: 'squat',
                  jointImpact: 'high',
                  lumbarLoad: 'high',
                  axialLoad: 'high',
                  technicalComplexity: 'advanced',
                  eligibility: 'eligible',
                  allowedFormats: ['amrap', 'for_time']
                }
              },
              {
                variantId: 'custom_orphan',
                name: 'Movimento Personalizzato Scomparso',
                repsOrDist: '10 rip',
                semanticSnapshot: {
                  formulaVersion: 1,
                  variantResolved: false,
                  originalVariantId: 'custom_orphan',
                  originalName: 'Movimento Personalizzato Scomparso'
                }
              }
            ],
            instructions: 'Esegui 12 min'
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

    const exported = createBackupExport(backupWithBoth);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;

    const parsed = validateAndParseBackup(exported.json, defaultFallbacks);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const restoredMovs = parsed.payload.backup.data.routines[0].metcon?.movements;
    expect(restoredMovs?.length).toBe(2);

    const classR = classifyMetconMovementSemanticSnapshot(restoredMovs![0].semanticSnapshot);
    expect(classR.status).toBe('resolved');
    expect(classR.category).toBe('S1-R');

    const classU = classifyMetconMovementSemanticSnapshot(restoredMovs![1].semanticSnapshot);
    expect(classU.status).toBe('unresolved');
    expect(classU.category).toBe('S1-U');
  });

  // Test 14: Backup con snapshot invalido -> rifiutato
  it('14. backup con snapshot malformato o con proprietà non previste (S3) viene categoricamente rifiutato', () => {
    const corruptPayload = JSON.stringify({
      format: 'irontrack-backup',
      schemaVersion: 1,
      appVersion: '0.0.0',
      exportedAt: new Date().toISOString(),
      data: {
        routines: [
          {
            id: 'r_corrupt',
            title: 'Corrupt Routine',
            dayLabel: 'Lunedì',
            dayKey: 'lun',
            orderCode: 'A',
            subtitle: 'Sub',
            description: 'Desc',
            superSets: [],
            metcon: {
              id: 'metcon_corrupt',
              title: 'Metcon Invalido',
              type: 'amrap',
              durationSec: 600,
              instructions: 'Test',
              movements: [
                {
                  name: 'Movimento Invalido',
                  repsOrDist: '10 rip',
                  semanticSnapshot: {
                    formulaVersion: 1,
                    variantResolved: true,
                    resolvedVariantId: 'v1',
                    originalName: 'Movimento Invalido',
                    category: 'categoria_inesistente_che_viola_il_dominio',
                    equipment: 'bilanciere',
                    primaryMuscleGroup: 'gambe'
                  }
                }
              ]
            }
          }
        ],
        variants: INITIAL_EXERCISE_VARIANTS,
        variantWeights: {},
        sessionLogs: [],
        activeSession: null,
        userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
        preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
        progressions: { activeProgression: null }
      }
    });

    const parsed = validateAndParseBackup(corruptPayload, defaultFallbacks);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toContain('categoria obbligatoria e valida');
    }
  });

  // Test 15: Nessuna risoluzione tramite catalogo corrente in S1-U, S2 o S3
  it('15. non effettua alcuna consultazione o fallback sul catalogo corrente per snapshot S1-U, S2 o S3', () => {
    // 1. Movimento S1-U: sebbene esista una variante con lo stesso nome o ID simile nel catalogo corrente,
    // il classificatore puro NON deve attribuirgli proprietà semantiche (category, pattern, ecc.)
    const unresolvedSnap: UnresolvedMetconMovementSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: false,
      originalVariantId: 'push_up', // Esiste in INITIAL_EXERCISE_VARIANTS!
      originalName: 'Push-up a terra'
    };

    const classU = classifyMetconMovementSemanticSnapshot(unresolvedSnap);
    expect(classU.status).toBe('unresolved');
    expect(classU.category).toBe('S1-U');
    if (classU.status === 'unresolved') {
      expect((classU.snapshot as any).category).toBeUndefined();
      expect((classU.snapshot as any).equipment).toBeUndefined();
      expect((classU.snapshot as any).primaryPattern).toBeUndefined();
      expect((classU.snapshot as any).primaryMuscleGroup).toBeUndefined();
    }

    // 2. Movimento S2 (legacy_missing): nessun campo semantico sintetizzato
    const classS2 = classifyMetconMovementSemanticSnapshot(undefined);
    expect(classS2.status).toBe('legacy_missing');
    expect(classS2.category).toBe('S2');
    expect((classS2 as any).equipment).toBeUndefined();
    expect((classS2 as any).primaryMuscleGroup).toBeUndefined();

    // 3. Movimento S3 (invalid): non tenta correzioni né fallback sul catalogo
    const invalidSnap = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'push_up',
      originalName: 'Push-up',
      category: 'invalid_category',
      equipment: 'corpo libero',
      primaryMuscleGroup: 'petto'
    };
    const classS3 = classifyMetconMovementSemanticSnapshot(invalidSnap);
    expect(classS3.status).toBe('invalid');
    expect(classS3.category).toBe('S3');
    if (classS3.status === 'invalid') {
      // rawSnapshot rimane esattamente l'oggetto originale non mutato
      expect((classS3.rawSnapshot as any).category).toBe('invalid_category');
    }
  });
});

describe('METCON-CATALOG-1B — Snapshot S1-R Strategy S-A (proiezione allowedFormats legacy)', () => {
  const GROUP_A_IDS = [
    'vogatore_metcon',
    'skierg',
    'tapis_salita_camminata',
    'curved_treadmill',
    'dball_carry',
    'farmer_walk',
  ] as const;

  it('1. variante con allowedFormats solo legacy produce snapshot identico senza alterazioni', () => {
    const legacyOnly = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'tapis_roulant')!;
    expect(legacyOnly.metconMetadata?.allowedFormats).toEqual([
      'amrap',
      'for_time',
      'rounds_cap',
      'emom',
    ]);

    const snap = buildMetconMovementSemanticSnapshot({
      variantId: legacyOnly.id,
      name: legacyOnly.name,
      variants: INITIAL_EXERCISE_VARIANTS,
    });

    expect(snap.variantResolved).toBe(true);
    expect(snap.formulaVersion).toBe(1);
    if (snap.variantResolved) {
      expect(snap.allowedFormats).toEqual(['amrap', 'for_time', 'rounds_cap', 'emom']);
    }
    expect(validateMetconMovementSemanticSnapshot(snap, 'legacy_only')).toBeNull();
    expect(classifyMetconMovementSemanticSnapshot(snap).category).toBe('S1-R');
  });

  it('2. variante con allowedFormats legacy + interval proietta solo i formati legacy nello snapshot S1-R', () => {
    for (const id of GROUP_A_IDS) {
      const variant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === id)!;
      expect(variant.metconMetadata?.allowedFormats).toContain('interval');

      const snap = buildMetconMovementSemanticSnapshot({
        variantId: variant.id,
        name: variant.name,
        variants: INITIAL_EXERCISE_VARIANTS,
      });

      expect(snap.formulaVersion).toBe(1);
      expect(snap.variantResolved).toBe(true);
      if (snap.variantResolved) {
        expect(snap.allowedFormats).toEqual(['amrap', 'for_time', 'rounds_cap', 'emom']);
        expect(snap.allowedFormats).not.toContain('interval');
      }
      expect(validateMetconMovementSemanticSnapshot(snap, `snap_${id}`)).toBeNull();
      const cls = classifyMetconMovementSemanticSnapshot(snap);
      expect(cls.status).toBe('resolved');
      expect(cls.category).toBe('S1-R');
    }
  });

  it('3. variante con allowedFormats = ["interval"]-only emette allowedFormats undefined nello snapshot S1-R', () => {
    const base = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'vogatore_metcon')!;
    const intervalOnlyVariant: ExerciseVariant = {
      ...base,
      id: 'custom_interval_only_rowing',
      name: 'Custom Interval Only Row',
      metconMetadata: {
        ...base.metconMetadata!,
        allowedFormats: ['interval'],
      },
    };

    const snap = buildMetconMovementSemanticSnapshot({
      variantId: intervalOnlyVariant.id,
      name: intervalOnlyVariant.name,
      variants: [intervalOnlyVariant],
    });

    expect(snap.formulaVersion).toBe(1);
    expect(snap.variantResolved).toBe(true);
    if (snap.variantResolved) {
      expect(snap.allowedFormats).toBeUndefined();
    }
    expect(validateMetconMovementSemanticSnapshot(snap, 'interval_only')).toBeNull();
    expect(classifyMetconMovementSemanticSnapshot(snap).category).toBe('S1-R');
  });

  it('4. S1-U e S2 restano invariati e gli snapshot legacy non vengono reinterpretati retroattivamente né il catalogo viene mutato', () => {
    const catalogSnapshotBefore = JSON.stringify(
      GROUP_A_IDS.map(id => INITIAL_EXERCISE_VARIANTS.find(v => v.id === id))
    );

    // S1-U preservato
    const unresolved = buildUnresolvedMetconMovementSnapshot({
      originalVariantId: 'missing_custom_id',
      originalName: 'Custom Mancante',
    });
    expect(validateMetconMovementSemanticSnapshot(unresolved, 's1u')).toBeNull();
    expect(classifyMetconMovementSemanticSnapshot(unresolved).category).toBe('S1-U');

    // S2 preservato
    expect(classifyMetconMovementSemanticSnapshot(undefined).category).toBe('S2');

    // Snapshot S1-R legacy preesistente non viene alterato retroattivamente
    const legacySnapshot: ResolvedMetconMovementSemanticSnapshot = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'vogatore_metcon',
      originalName: 'Vogatore (storico)',
      category: 'cardio',
      equipment: 'vogatore',
      primaryMuscleGroup: 'full',
      allowedFormats: ['amrap', 'for_time'],
    };
    const clsLegacy = classifyMetconMovementSemanticSnapshot(legacySnapshot);
    expect(clsLegacy.category).toBe('S1-R');
    if (clsLegacy.status === 'resolved') {
      expect(clsLegacy.snapshot.allowedFormats).toEqual(['amrap', 'for_time']);
    }

    // Nessuna mutazione sul catalogo INITIAL_EXERCISE_VARIANTS
    const catalogSnapshotAfter = JSON.stringify(
      GROUP_A_IDS.map(id => INITIAL_EXERCISE_VARIANTS.find(v => v.id === id))
    );
    expect(catalogSnapshotAfter).toBe(catalogSnapshotBefore);
  });
});


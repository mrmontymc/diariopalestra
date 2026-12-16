import { describe, it, expect } from 'vitest';
import {
  buildMetconMovementSemanticSnapshot,
  buildUnresolvedMetconMovementSnapshot,
  validateMetconMovementSemanticSnapshot
} from '../utils/metconSemanticSnapshot';
import { generateRandomMetcon, toMetconConfig } from '../utils/metconGenerator';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { createBackupExport, validateAndParseBackup, executeBackupRestore } from '../utils/backupService';
import type { IronTrackBackupData, BackupDefaultsFallback } from '../utils/backupService';

const defaultFallbacks: BackupDefaultsFallback = {
  userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
  uiTheme: 'dark',
  playedVolleyballFriday: false,
  prsResetAt: null
};

describe('C.8.2-D.3: Metcon Movement Semantic Snapshots', () => {
  it('builds a valid resolved semantic snapshot (S1) for known variants', () => {
    const snap = buildMetconMovementSemanticSnapshot({
      variantId: 'thruster_bilanciere',
      name: 'Thruster con bilanciere',
      variants: INITIAL_EXERCISE_VARIANTS
    });

    expect(snap.formulaVersion).toBe(1);
    expect(snap.variantResolved).toBe(true);
    if (snap.variantResolved) {
      expect(snap.resolvedVariantId).toBe('thruster_bilanciere');
      expect(snap.category).toBe('funzionale');
      expect(snap.equipment).toBe('bilanciere');
      expect(snap.primaryPattern).toBe('squat');
      expect(snap.isBodyweight).toBe(false);
      expect(snap.isCardio).toBe(false);
      expect(snap.jointImpact).toBeDefined();
    }
  });

  it('builds an unresolved semantic snapshot (S2) for unknown variants without fallback', () => {
    const snap = buildMetconMovementSemanticSnapshot({
      variantId: 'unknown_variant_999',
      name: 'Esercizio Inesistente',
      variants: INITIAL_EXERCISE_VARIANTS
    });

    expect(snap.formulaVersion).toBe(1);
    expect(snap.variantResolved).toBe(false);
  });

  it('validates correct snapshots and rejects malformed ones (S3 validation)', () => {
    const validResolved = {
      formulaVersion: 1,
      variantResolved: true,
      resolvedVariantId: 'push_up',
      category: 'fondamentale',
      equipment: 'corpo libero',
      primaryPattern: 'push_horizontal',
      isBodyweight: true
    };
    expect(validateMetconMovementSemanticSnapshot(validResolved, 'test.snap')).toBeNull();

    const validUnresolved = {
      formulaVersion: 1,
      variantResolved: false
    };
    expect(validateMetconMovementSemanticSnapshot(validUnresolved, 'test.snap')).toBeNull();

    const invalidVersion = {
      formulaVersion: 2,
      variantResolved: true
    };
    expect(validateMetconMovementSemanticSnapshot(invalidVersion, 'test.snap')).not.toBeNull();

    const invalidVariantResolvedType = {
      formulaVersion: 1,
      variantResolved: 'yes'
    };
    expect(validateMetconMovementSemanticSnapshot(invalidVariantResolvedType, 'test.snap')).not.toBeNull();
  });

  it('attaches semantic snapshots to generated metcon movements and configs', () => {
    const gen = generateRandomMetcon({
      seed: 'test_seed_123',
      variants: INITIAL_EXERCISE_VARIANTS
    });
    expect(gen.status).toBe('complete');
    for (const mov of gen.allMovements) {
      expect(mov.semanticSnapshot).toBeDefined();
      expect(mov.semanticSnapshot?.formulaVersion).toBe(1);
      expect(mov.semanticSnapshot?.variantResolved).toBe(true);
    }

    const config = toMetconConfig(gen, INITIAL_EXERCISE_VARIANTS);
    for (const mov of config.movements) {
      expect(mov.semanticSnapshot).toBeDefined();
      expect(mov.semanticSnapshot?.variantResolved).toBe(true);
    }
  });

  it('preserves metcon movement snapshots across backup export and import', () => {
    const gen = generateRandomMetcon({
      seed: 'backup_seed_456',
      variants: INITIAL_EXERCISE_VARIANTS
    });
    const config = toMetconConfig(gen, INITIAL_EXERCISE_VARIANTS);

    const backupData: IronTrackBackupData = {
      routines: [
        {
          id: 'routine_1',
          title: 'Test Routine',
          dayLabel: 'Lunedì',
          dayKey: 'lun',
          orderCode: 'A',
          subtitle: 'Sub',
          description: 'Desc',
          superSets: [],
          metcon: config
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

    const restoredMetcon = validated.payload.backup.data.routines[0].metcon;
    expect(restoredMetcon?.movements.length).toBeGreaterThan(0);
    for (const mov of restoredMetcon!.movements) {
      expect(mov.semanticSnapshot).toBeDefined();
      expect(mov.semanticSnapshot?.variantResolved).toBe(true);
    }
  });
});

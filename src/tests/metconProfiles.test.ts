import { describe, expect, it } from 'vitest';
import {
  CONDITIONING_PROFILE_IDS,
  CONDITIONING_PROFILE_REGISTRY,
  DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID,
  LEGACY_METCON_INTENSITY_MAP,
  METCON_INTENSITY_LEVELS,
  getConditioningProfile,
  listConditioningProfiles,
  normalizeMetconGenerationRequest,
  normalizeMetconIntensity,
  resolveConditioningProfileSelection,
} from '../utils/metconProfiles';
import type { ConditioningProfileId } from '../types/metconEngine';
import type { MetconUserInventory } from '../types/workout';

describe('M.3.2.9.2 — Conditioning Profiles & Request Normalization', () => {
  it('espone esattamente i 5 Conditioning Profiles approvati senza pesi numerici o soglie fisiologiche', () => {
    const expectedIds: ConditioningProfileId[] = [
      'aerobic_endurance',
      'metabolic_threshold',
      'strength_endurance',
      'power_sprint',
      'low_impact_aerobic',
    ];

    expect(CONDITIONING_PROFILE_IDS).toEqual(expectedIds);
    expect(Object.keys(CONDITIONING_PROFILE_REGISTRY)).toEqual(expectedIds);
    const listed = listConditioningProfiles();
    expect(listed).toHaveLength(5);
    expect(listed.map(p => p.id)).toEqual(expectedIds);

    for (const profile of listed) {
      const keys = Object.keys(profile);
      expect(keys).not.toContain('weights');
      expect(keys).not.toContain('scoringWeights');
      expect(keys).not.toContain('fatigueThreshold');
      expect(keys).not.toContain('hrZone');
      expect(profile.preferredFormats.length).toBeGreaterThan(0);
    }
  });

  it('rende profondamente immutabili registry, profili, stressPreferences e array interni', () => {
    expect(Object.isFrozen(CONDITIONING_PROFILE_IDS)).toBe(true);
    expect(Object.isFrozen(CONDITIONING_PROFILE_REGISTRY)).toBe(true);
    expect(Object.isFrozen(METCON_INTENSITY_LEVELS)).toBe(true);
    expect(Object.isFrozen(LEGACY_METCON_INTENSITY_MAP)).toBe(true);
    expect(Object.isFrozen(listConditioningProfiles())).toBe(true);

    for (const profile of listConditioningProfiles()) {
      expect(Object.isFrozen(profile)).toBe(true);
      expect(Object.isFrozen(profile.preferredFormats)).toBe(true);
      expect(Object.isFrozen(profile.preferredPatterns)).toBe(true);
      expect(Object.isFrozen(profile.secondaryPatterns)).toBe(true);
      expect(Object.isFrozen(profile.stressPreferences)).toBe(true);
      expect(Object.isFrozen(profile.notes)).toBe(true);

      expect(() => {
        (profile.preferredFormats as string[]).push('free');
      }).toThrow();
    }
  });

  it('supporta rounds_cap e tabata nelle preferenze di formato dei profili', () => {
    expect(getConditioningProfile('aerobic_endurance')?.preferredFormats).toContain(
      'rounds_cap'
    );
    expect(getConditioningProfile('power_sprint')?.preferredFormats).toContain(
      'tabata'
    );
  });

  it('getConditioningProfile restituisce il profilo per ID validi e null per valori invalidi', () => {
    expect(getConditioningProfile('low_impact_aerobic')?.id).toBe('low_impact_aerobic');
    expect(getConditioningProfile('unknown_profile')).toBeNull();
    expect(getConditioningProfile('')).toBeNull();
    expect(getConditioningProfile(null)).toBeNull();
    expect(getConditioningProfile(123)).toBeNull();
  });

  it('normalizza intensità canonica, mappa i valori legacy e rifiuta valori espliciti non validi', () => {
    for (const canonical of ['controlled', 'challenging', 'peak'] as const) {
      const res = normalizeMetconIntensity(canonical);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.intensity).toBe(canonical);
        expect(res.value.source).toBe('explicit_canonical');
        expect(res.value.legacyInput).toBeNull();
      }
    }

    const mapping = [
      ['moderate', 'controlled'],
      ['high', 'challenging'],
      ['beast', 'peak'],
    ] as const;
    for (const [legacy, expected] of mapping) {
      const res = normalizeMetconIntensity(legacy);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value.intensity).toBe(expected);
        expect(res.value.source).toBe('legacy_mapped');
        expect(res.value.legacyInput).toBe(legacy);
        expect(res.diagnostics.some(d => d.code === 'legacy_intensity_mapped')).toBe(
          true
        );
      }
    }

    const invalid = normalizeMetconIntensity('extreme');
    expect(invalid.ok).toBe(false);
    expect(invalid.diagnostics[0].code).toBe('invalid_intensity');

    const nonString = normalizeMetconIntensity(99);
    expect(nonString.ok).toBe(false);
    expect(nonString.diagnostics[0].code).toBe('invalid_intensity');
  });

  it('mantiene intensity === null quando omessa senza inventare alcun valore implicito', () => {
    const omitted = normalizeMetconIntensity(undefined);
    expect(omitted.ok).toBe(true);
    if (omitted.ok) {
      expect(omitted.value.intensity).toBeNull();
      expect(omitted.value.source).toBe('unspecified');
      expect(omitted.diagnostics.some(d => d.code === 'intensity_unspecified')).toBe(
        true
      );
    }

    const nullVal = normalizeMetconIntensity(null);
    expect(nullVal.ok).toBe(true);
    if (nullVal.ok) {
      expect(nullVal.value.intensity).toBeNull();
      expect(nullVal.value.source).toBe('unspecified');
    }
  });

  it('risolve il profilo in modo distinto tra standalone, executed e planned senza inferenze automatiche', () => {
    const standaloneDefault = resolveConditioningProfileSelection({
      mode: 'standalone',
    });
    expect(standaloneDefault.ok).toBe(true);
    if (standaloneDefault.ok) {
      expect(standaloneDefault.value.selectedProfileId).toBe(
        DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID
      );
      expect(standaloneDefault.value.source).toBe('standalone_default');
      expect(standaloneDefault.value.suggestedProfileId).toBeNull();
    }

    for (const mode of ['executed', 'planned'] as const) {
      const contextual = resolveConditioningProfileSelection({ mode });
      expect(contextual.ok).toBe(true);
      if (contextual.ok) {
        expect(contextual.value.selectedProfileId).toBeNull();
        expect(contextual.value.profile).toBeNull();
        expect(contextual.value.source).toBe('unspecified');
        expect(contextual.value.suggestedProfileId).toBeNull();
        expect(
          contextual.diagnostics.some(d => d.code === 'profile_unspecified_contextual')
        ).toBe(true);
      }
    }

    const explicit = resolveConditioningProfileSelection({
      mode: 'executed',
      profileId: 'strength_endurance',
    });
    expect(explicit.ok).toBe(true);
    if (explicit.ok) {
      expect(explicit.value.selectedProfileId).toBe('strength_endurance');
      expect(explicit.value.source).toBe('explicit_user');
      expect(explicit.value.suggestedProfileId).toBeNull();
    }

    const invalid = resolveConditioningProfileSelection({
      mode: 'standalone',
      profileId: 'crossfit_pro',
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.diagnostics[0].code).toBe('invalid_profile_id');
  });

  it('applica userLevel default intermediate ma rifiuta un userLevel esplicito non valido', () => {
    const defaulted = normalizeMetconGenerationRequest({ mode: 'standalone' });
    expect(defaulted.ok).toBe(true);
    if (defaulted.ok) {
      expect(defaulted.value.userLevel).toBe('intermediate');
      expect(defaulted.value.userLevelSource).toBe('default_intermediate');
      expect(defaulted.diagnostics.some(d => d.code === 'default_user_level_applied')).toBe(
        true
      );
    }

    const invalid = normalizeMetconGenerationRequest({
      mode: 'standalone',
      userLevel: 'elite' as never,
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.diagnostics.some(d => d.code === 'invalid_user_level')).toBe(true);
  });

  it('mantiene intensità e livello tecnico disaccoppiati e non sovrascrive il formato esplicito', () => {
    const res = normalizeMetconGenerationRequest({
      mode: 'standalone',
      profileId: 'power_sprint',
      intensity: 'peak',
      userLevel: 'beginner',
      preferredFormat: 'rounds_cap',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.intensity).toBe('peak');
      expect(res.value.userLevel).toBe('beginner');
      expect(res.value.userLevelSource).toBe('explicit');
      expect(res.value.profileId).toBe('power_sprint');
      expect(res.value.preferredFormat).toBe('rounds_cap');
      expect(res.value.suggestedProfileId).toBeNull();
    }
  });

  it('normalizza e valida formati inclusi rounds_cap e tabata, seed, limitazioni e gruppi di ridondanza', () => {
    const res = normalizeMetconGenerationRequest({
      mode: 'planned',
      preferredFormat: 'tabata',
      durationMin: 12,
      functionalCount: 3,
      emomMode: 'alternating_station',
      emomIntervalSec: 60,
      seed: -0,
      declaredLimitations: ['  No_High_Impact ', 'no_high_impact', 'Spalla_Sensibile'],
      excludedRedundancyGroups: [' hinge_heavy ', 'core_flexion', 'hinge_heavy'],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.preferredFormat).toBe('tabata');
      expect(res.value.seed).toBe('0');
      expect(res.value.seedOrigin).toBe('explicit');
      expect(res.value.declaredLimitations).toEqual([
        'no_high_impact',
        'spalla_sensibile',
      ]);
      expect(res.value.excludedRedundancyGroups).toEqual([
        'core_flexion',
        'hinge_heavy',
      ]);
      expect(res.value.profileId).toBeNull();
      expect(res.value.intensity).toBeNull();
    }
  });

  it('mantiene seed === null quando omesso (normalizzazione pura e deterministica)', () => {
    const a = normalizeMetconGenerationRequest({ mode: 'standalone' });
    const b = normalizeMetconGenerationRequest({ mode: 'standalone' });
    expect(a).toEqual(b);
    expect(a.ok && a.value.seed).toBeNull();
    expect(a.ok && a.value.seedOrigin).toBe('unspecified');
  });

  it('restituisce diagnostiche strutturate per input malformati senza eccezioni non gestite', () => {
    expect(normalizeMetconGenerationRequest(null).ok).toBe(false);
    expect(normalizeMetconGenerationRequest([]).ok).toBe(false);

    const bad = normalizeMetconGenerationRequest({
      mode: 'hybrid' as never,
      intensity: 'ultra' as never,
      userLevel: 'pro' as never,
      preferredFormat: 'chipper' as never,
      durationMin: 0,
      functionalCount: 4 as never,
      emomMode: 'invalid' as never,
      emomIntervalSec: -10,
      seed: '   ',
      allowConditional: 'yes' as never,
      bodyweightOnly: 1 as never,
      excludeHighImpactPostFatigue: 'true' as never,
      declaredLimitations: ['ok', '   '],
      excludedRedundancyGroups: 'group' as never,
    });

    expect(bad.ok).toBe(false);
    const codes = new Set(bad.diagnostics.map(d => d.code));
    expect(codes.has('invalid_mode')).toBe(true);
    expect(codes.has('invalid_intensity')).toBe(true);
    expect(codes.has('invalid_user_level')).toBe(true);
    expect(codes.has('invalid_format')).toBe(true);
    expect(codes.has('invalid_duration_min')).toBe(true);
    expect(codes.has('invalid_movement_count')).toBe(true);
    expect(codes.has('invalid_emom_mode')).toBe(true);
    expect(codes.has('invalid_emom_interval_sec')).toBe(true);
    expect(codes.has('invalid_seed')).toBe(true);
    expect(codes.has('invalid_allow_conditional')).toBe(true);
    expect(codes.has('invalid_bodyweight_only')).toBe(true);
    expect(codes.has('invalid_exclude_high_impact')).toBe(true);
    expect(codes.has('invalid_declared_limitations')).toBe(true);
    expect(codes.has('invalid_excluded_redundancy_groups')).toBe(true);
  });

  it('non muta né congela inventory di proprietà del chiamante', () => {
    const callerInventory: MetconUserInventory = {
      availabilityState: 'specified',
      availableEquipment: ['kettlebell'],
      availableEnvironment: [],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 1000,
    };

    const res = normalizeMetconGenerationRequest({
      mode: 'standalone',
      inventory: callerInventory,
    });
    expect(res.ok).toBe(true);
    expect(Object.isFrozen(callerInventory)).toBe(false);
    expect(Object.isFrozen(callerInventory.availableEquipment)).toBe(false);
    callerInventory.availableEquipment!.push('manubri');
    expect(res.ok && res.value.inventory?.availableEquipment).toEqual(['kettlebell']);
  });

  it('congela profondamente la richiesta normalizzata in uscita', () => {
    const res = normalizeMetconGenerationRequest({
      mode: 'standalone',
      declaredLimitations: ['low_impact_only'],
      excludedRedundancyGroups: ['squat_barbell'],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(Object.isFrozen(res.value)).toBe(true);
      expect(Object.isFrozen(res.value.declaredLimitations)).toBe(true);
      expect(Object.isFrozen(res.value.excludedRedundancyGroups)).toBe(true);
      expect(Object.isFrozen(res.diagnostics)).toBe(true);
    }
  });

  it('R5.2.2-A: accetta preferredFormat="interval" esplicito senza alterare formati legacy, undefined, random o auto-selezione profili', () => {
    const explicitInterval = normalizeMetconGenerationRequest({
      mode: 'standalone',
      profileId: 'aerobic_endurance',
      preferredFormat: 'interval',
    });
    expect(explicitInterval.ok).toBe(true);
    if (explicitInterval.ok) {
      expect(explicitInterval.value.preferredFormat).toBe('interval');
      expect(explicitInterval.value.profileId).toBe('aerobic_endurance');
      expect(
        explicitInterval.diagnostics.some(d => d.code === 'invalid_format')
      ).toBe(false);
    }

    for (const legacyFormat of [
      'amrap',
      'for_time',
      'emom',
      'rounds_cap',
      'tabata',
      'free',
    ] as const) {
      const legacyRes = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: legacyFormat,
      });
      expect(legacyRes.ok).toBe(true);
      if (legacyRes.ok) {
        expect(legacyRes.value.preferredFormat).toBe(legacyFormat);
      }
    }

    const omitted = normalizeMetconGenerationRequest({ mode: 'standalone' });
    expect(omitted.ok).toBe(true);
    if (omitted.ok) {
      expect(omitted.value.preferredFormat).toBeNull();
    }

    const random = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'random',
    });
    expect(random.ok).toBe(true);
    if (random.ok) {
      expect(random.value.preferredFormat).toBe('random');
    }

    for (const profile of listConditioningProfiles()) {
      expect(profile.preferredFormats as readonly string[]).not.toContain(
        'interval'
      );
    }
  });
});


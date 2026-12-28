import { describe, expect, it } from 'vitest';
import {
  CONDITIONING_PROFILE_IDS,
  CONDITIONING_PROFILE_REGISTRY,
  DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID,
  LEGACY_METCON_INTENSITY_MAP,
  METCON_INTENSITY_LEVELS,
  METCON_MAX_TOTAL_MOVEMENTS,
  deriveExplicitTotalMovementCount,
  deriveRequestedCardinalityBounds,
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
      functionalCount: 7 as never,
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

describe('MCP-1 — Contratti puri di cardinalità (functionalCount + cardioCount <= 6)', () => {
  it('espone il limite massimo canonico 6 senza proprietà totalMovementCount indipendente', () => {
    expect(METCON_MAX_TOTAL_MOVEMENTS).toBe(6);

    const res = normalizeMetconGenerationRequest({ mode: 'standalone' });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.functionalCount).toBeNull();
      expect(res.value.cardioCount).toBeNull();
      expect('totalMovementCount' in res.value).toBe(false);
    }
  });

  it('gestisce richieste assenti, parzialmente esplicite, completamente esplicite e combinazioni limite', () => {
    // undefined / undefined -> entrambe adattive (0..6)
    const bothAdaptive = normalizeMetconGenerationRequest({ mode: 'standalone' });
    expect(bothAdaptive.ok).toBe(true);
    if (bothAdaptive.ok) {
      expect(bothAdaptive.value.functionalCount).toBeNull();
      expect(bothAdaptive.value.cardioCount).toBeNull();
      expect(deriveExplicitTotalMovementCount(bothAdaptive.value)).toBeNull();
      expect(deriveRequestedCardinalityBounds(bothAdaptive.value)).toEqual({
        functional: { mode: 'adaptive', exact: null, maxAllowed: 6 },
        cardio: { mode: 'adaptive', exact: null, maxAllowed: 6 },
      });
    }

    // 4 / undefined -> 4 funzionali vincolanti, cardio adattivo fino a 2
    const onlyFunc = normalizeMetconGenerationRequest({
      mode: 'standalone',
      functionalCount: 4,
    });
    expect(onlyFunc.ok).toBe(true);
    if (onlyFunc.ok) {
      expect(onlyFunc.value.functionalCount).toBe(4);
      expect(onlyFunc.value.cardioCount).toBeNull();
      expect(deriveExplicitTotalMovementCount(onlyFunc.value)).toBeNull();
      const bounds = deriveRequestedCardinalityBounds(onlyFunc.value);
      expect(bounds).toEqual({
        functional: { mode: 'explicit', exact: 4, maxAllowed: 4 },
        cardio: { mode: 'adaptive', exact: null, maxAllowed: 2 },
      });
      expect(Object.isFrozen(bounds)).toBe(true);
      expect(Object.isFrozen(bounds.cardio)).toBe(true);
    }

    // undefined / 2 -> 2 cardio vincolanti, funzionali adattivi fino a 4
    const onlyCardio = normalizeMetconGenerationRequest({
      mode: 'standalone',
      cardioCount: 2,
    });
    expect(onlyCardio.ok).toBe(true);
    if (onlyCardio.ok) {
      expect(onlyCardio.value.functionalCount).toBeNull();
      expect(onlyCardio.value.cardioCount).toBe(2);
      expect(deriveExplicitTotalMovementCount(onlyCardio.value)).toBeNull();
      expect(deriveRequestedCardinalityBounds(onlyCardio.value)).toEqual({
        functional: { mode: 'adaptive', exact: null, maxAllowed: 4 },
        cardio: { mode: 'explicit', exact: 2, maxAllowed: 2 },
      });
    }

    // 4 / 2 -> entrambi vincolanti, somma esatta 6
    const bothExplicit = normalizeMetconGenerationRequest({
      mode: 'standalone',
      functionalCount: 4,
      cardioCount: 2,
    });
    expect(bothExplicit.ok).toBe(true);
    if (bothExplicit.ok) {
      expect(bothExplicit.value.functionalCount).toBe(4);
      expect(bothExplicit.value.cardioCount).toBe(2);
      expect(deriveExplicitTotalMovementCount(bothExplicit.value)).toBe(6);
      expect(deriveRequestedCardinalityBounds(bothExplicit.value)).toEqual({
        functional: { mode: 'explicit', exact: 4, maxAllowed: 4 },
        cardio: { mode: 'explicit', exact: 2, maxAllowed: 2 },
      });
    }

    // 0 / 6 -> contratto numerico valido su INTERVAL, rifiutato sui formati legacy
    const zeroSixInterval = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'interval',
      functionalCount: 0,
      cardioCount: 6,
    });
    expect(zeroSixInterval.ok).toBe(true);
    if (zeroSixInterval.ok) {
      expect(zeroSixInterval.value.functionalCount).toBe(0);
      expect(zeroSixInterval.value.cardioCount).toBe(6);
      expect(deriveExplicitTotalMovementCount(zeroSixInterval.value)).toBe(6);
    }

    const zeroSixLegacy = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'amrap',
      functionalCount: 0,
      cardioCount: 6,
    });
    expect(zeroSixLegacy.ok).toBe(false);
    expect(
      zeroSixLegacy.diagnostics.some(
        d => d.code === 'invalid_movement_count' && d.field === 'functionalCount'
      )
    ).toBe(true);

    // 6 / 0 -> contratto numerico valido sia su legacy sia su INTERVAL
    for (const fmt of ['amrap', 'for_time', 'emom', 'interval', 'random'] as const) {
      const sixZero = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: fmt,
        functionalCount: 6,
        cardioCount: 0,
      });
      expect(sixZero.ok).toBe(true);
      if (sixZero.ok) {
        expect(sixZero.value.functionalCount).toBe(6);
        expect(sixZero.value.cardioCount).toBe(0);
        expect(deriveExplicitTotalMovementCount(sixZero.value)).toBe(6);
      }
    }
  });

  it('distingue rigorosamente undefined (adattivo) da 0 (esplicito) e normalizza -0 a +0', () => {
    const cardioZero = normalizeMetconGenerationRequest({
      mode: 'standalone',
      cardioCount: 0,
    });
    expect(cardioZero.ok).toBe(true);
    if (cardioZero.ok) {
      expect(cardioZero.value.functionalCount).toBeNull();
      expect(Object.is(cardioZero.value.cardioCount, 0)).toBe(true);
      expect(deriveRequestedCardinalityBounds(cardioZero.value)).toEqual({
        functional: { mode: 'adaptive', exact: null, maxAllowed: 6 },
        cardio: { mode: 'explicit', exact: 0, maxAllowed: 0 },
      });
    }

    const negZero = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'interval',
      functionalCount: -0 as never,
      cardioCount: -0 as never,
    });
    expect(negZero.ok).toBe(true);
    if (negZero.ok) {
      expect(Object.is(negZero.value.functionalCount, 0)).toBe(true);
      expect(Object.is(negZero.value.cardioCount, 0)).toBe(true);
    }
  });

  it('rifiuta valori frazionari, negativi, non numerici, > 6 e somme > 6', () => {
    const invalidValues: unknown[] = [
      -1,
      -3,
      0.5,
      2.5,
      7,
      10,
      NaN,
      Infinity,
      -Infinity,
      '2',
      null,
      true,
      {},
    ];

    for (const bad of invalidValues) {
      const badFunc = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: 'interval',
        functionalCount: bad as never,
      });
      expect(badFunc.ok).toBe(false);
      expect(
        badFunc.diagnostics.some(
          d => d.code === 'invalid_movement_count' && d.field === 'functionalCount'
        )
      ).toBe(true);

      const badCardio = normalizeMetconGenerationRequest({
        mode: 'standalone',
        cardioCount: bad as never,
      });
      expect(badCardio.ok).toBe(false);
      expect(
        badCardio.diagnostics.some(
          d => d.code === 'invalid_movement_count' && d.field === 'cardioCount'
        )
      ).toBe(true);
    }

    const overSums: Array<[number, number]> = [
      [5, 2],
      [4, 3],
      [3, 4],
      [2, 5],
      [6, 1],
      [1, 6],
      [6, 6],
    ];
    for (const [f, c] of overSums) {
      const res = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: 'interval',
        functionalCount: f as never,
        cardioCount: c as never,
      });
      expect(res.ok).toBe(false);
      expect(res.diagnostics.some(d => d.code === 'invalid_movement_count')).toBe(true);
    }
  });

  it('preserva compatibilità legacy (2/3, nessun default cardio, vincoli minimi per formato)', () => {
    for (const count of [2, 3, 4, 5, 6] as const) {
      const legacy = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: 'for_time',
        functionalCount: count,
      });
      expect(legacy.ok).toBe(true);
      if (legacy.ok) {
        expect(legacy.value.functionalCount).toBe(count);
        expect(legacy.value.cardioCount).toBeNull();
      }
    }

    for (const fmt of ['amrap', 'for_time', 'emom', 'rounds_cap', 'tabata', 'free', 'random'] as const) {
      for (const badMin of [0, 1] as const) {
        const res = normalizeMetconGenerationRequest({
          mode: 'standalone',
          preferredFormat: fmt,
          functionalCount: badMin,
        });
        expect(res.ok).toBe(false);
        expect(
          res.diagnostics.some(
            d => d.code === 'invalid_movement_count' && d.field === 'functionalCount'
          )
        ).toBe(true);
      }
    }

    const intervalOne = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'interval',
      functionalCount: 1,
    });
    expect(intervalOne.ok).toBe(true);
    if (intervalOne.ok) {
      expect(intervalOne.value.functionalCount).toBe(1);
      expect(intervalOne.value.cardioCount).toBeNull();
    }
  });
});

describe('MCP-1-R1 — Validazione cardinalità adattiva nei formati legacy', () => {
  it('A. formati legacy: accetta cardioCount <= 4 con functionalCount adattivo e rifiuta 5 o 6', () => {
    for (const fmt of ['amrap', 'for_time', 'emom', 'rounds_cap', 'tabata', 'free'] as const) {
      const okFour = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: fmt,
        cardioCount: 4,
      });
      expect(okFour.ok).toBe(true);
      if (okFour.ok) {
        expect(okFour.value.functionalCount).toBeNull();
        expect(okFour.value.cardioCount).toBe(4);
      }

      for (const badCardio of [5, 6] as const) {
        const rejected = normalizeMetconGenerationRequest({
          mode: 'standalone',
          preferredFormat: fmt,
          cardioCount: badCardio,
        });
        expect(rejected.ok).toBe(false);
        expect(
          rejected.diagnostics.some(
            d => d.code === 'invalid_movement_count' && d.field === 'cardioCount'
          )
        ).toBe(true);
      }
    }

    const amrapTwoFour = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'amrap',
      functionalCount: 2,
      cardioCount: 4,
    });
    expect(amrapTwoFour.ok).toBe(true);
    if (amrapTwoFour.ok) {
      expect(amrapTwoFour.value.functionalCount).toBe(2);
      expect(amrapTwoFour.value.cardioCount).toBe(4);
      expect(deriveExplicitTotalMovementCount(amrapTwoFour.value)).toBe(6);
    }

    const amrapThreeThree = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'amrap',
      functionalCount: 3,
      cardioCount: 3,
    });
    expect(amrapThreeThree.ok).toBe(true);
    if (amrapThreeThree.ok) {
      expect(amrapThreeThree.value.functionalCount).toBe(3);
      expect(amrapThreeThree.value.cardioCount).toBe(3);
      expect(deriveExplicitTotalMovementCount(amrapThreeThree.value)).toBe(6);
    }

    const amrapTwoFive = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'amrap',
      functionalCount: 2,
      cardioCount: 5,
    });
    expect(amrapTwoFive.ok).toBe(false);
    expect(
      amrapTwoFive.diagnostics.some(
        d => d.code === 'invalid_movement_count' && d.field === 'cardioCount'
      )
    ).toBe(true);
  });

  it('B. formati non specificati (omesso, random, null): rifiuta cardioCount 5 o 6 con functionalCount adattivo', () => {
    const omittedFour = normalizeMetconGenerationRequest({
      mode: 'standalone',
      cardioCount: 4,
    });
    expect(omittedFour.ok).toBe(true);
    if (omittedFour.ok) {
      expect(omittedFour.value.preferredFormat).toBeNull();
      expect(omittedFour.value.functionalCount).toBeNull();
      expect(omittedFour.value.cardioCount).toBe(4);
    }

    for (const badCardio of [5, 6] as const) {
      const omitted = normalizeMetconGenerationRequest({
        mode: 'standalone',
        cardioCount: badCardio,
      });
      expect(omitted.ok).toBe(false);
      expect(
        omitted.diagnostics.some(
          d => d.code === 'invalid_movement_count' && d.field === 'cardioCount'
        )
      ).toBe(true);

      const random = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: 'random',
        cardioCount: badCardio,
      });
      expect(random.ok).toBe(false);
      expect(
        random.diagnostics.some(
          d => d.code === 'invalid_movement_count' && d.field === 'cardioCount'
        )
      ).toBe(true);

      const explicitNull = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: null as never,
        cardioCount: badCardio,
      });
      expect(explicitNull.ok).toBe(false);
      expect(
        explicitNull.diagnostics.some(
          d => d.code === 'invalid_format' && d.field === 'preferredFormat'
        )
      ).toBe(true);
      expect(
        explicitNull.diagnostics.some(
          d => d.code === 'invalid_movement_count' && d.field === 'cardioCount'
        )
      ).toBe(true);
    }
  });

  it('C. INTERVAL: consente cardioCount 5 o 6 con functionalCount adattivo, 0/6 e 1/5, ma rifiuta somma > 6', () => {
    for (const cardio of [5, 6] as const) {
      const adaptiveInterval = normalizeMetconGenerationRequest({
        mode: 'standalone',
        preferredFormat: 'interval',
        cardioCount: cardio,
      });
      expect(adaptiveInterval.ok).toBe(true);
      if (adaptiveInterval.ok) {
        expect(adaptiveInterval.value.functionalCount).toBeNull();
        expect(adaptiveInterval.value.cardioCount).toBe(cardio);
      }
    }

    const zeroSix = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'interval',
      functionalCount: 0,
      cardioCount: 6,
    });
    expect(zeroSix.ok).toBe(true);
    if (zeroSix.ok) {
      expect(zeroSix.value.functionalCount).toBe(0);
      expect(zeroSix.value.cardioCount).toBe(6);
      expect(deriveExplicitTotalMovementCount(zeroSix.value)).toBe(6);
    }

    const oneFive = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'interval',
      functionalCount: 1,
      cardioCount: 5,
    });
    expect(oneFive.ok).toBe(true);
    if (oneFive.ok) {
      expect(oneFive.value.functionalCount).toBe(1);
      expect(oneFive.value.cardioCount).toBe(5);
      expect(deriveExplicitTotalMovementCount(oneFive.value)).toBe(6);
    }

    const twoFive = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'interval',
      functionalCount: 2,
      cardioCount: 5,
    });
    expect(twoFive.ok).toBe(false);
    expect(
      twoFive.diagnostics.some(
        d => d.code === 'invalid_movement_count' && d.field === 'cardioCount'
      )
    ).toBe(true);
  });

  it('non emette diagnostica secondaria spuria su cardioCount se functionalCount esplicito è invalido', () => {
    const res = normalizeMetconGenerationRequest({
      mode: 'standalone',
      preferredFormat: 'amrap',
      functionalCount: 7 as never,
      cardioCount: 5,
    });
    expect(res.ok).toBe(false);
    expect(
      res.diagnostics.some(
        d => d.code === 'invalid_movement_count' && d.field === 'functionalCount'
      )
    ).toBe(true);
    expect(
      res.diagnostics.some(
        d => d.code === 'invalid_movement_count' && d.field === 'cardioCount'
      )
    ).toBe(false);
  });
});



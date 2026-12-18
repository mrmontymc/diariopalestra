import { describe, expect, it } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import type {
  ExerciseVariant,
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconUserInventory,
} from '../types/workout';
import {
  METCON_ENVIRONMENT_REQUIREMENTS,
  METCON_EQUIPMENT_TOKENS,
  isVariantMetconAutoEligible,
  normalizeVariantMetconMetadata,
} from '../utils/metconCatalog';
import {
  METCON_INVENTORY_PRESETS,
  createMetconInventoryFromPreset,
  createUnspecifiedMetconInventory,
  customizeMetconInventory,
  normalizeMetconUserInventory,
} from '../utils/metconInventory';

function isVariantCompatibleWithInventory(
  variant: ExerciseVariant,
  inventory: MetconUserInventory
): boolean {
  if (inventory.availabilityState !== 'specified') return false;
  const availableEq = new Set(inventory.availableEquipment ?? []);
  const availableEnv = new Set(inventory.availableEnvironment ?? []);

  const norm = normalizeVariantMetconMetadata(variant);
  if (!norm.isComplete || !norm.metadata) return false;

  const eqGroups = norm.metadata.equipmentRequirements ?? [];
  const equipmentOk =
    eqGroups.length === 0 ||
    eqGroups.some(group => group.every(token => availableEq.has(token)));

  const envReqs = norm.metadata.environmentRequirements ?? [];
  const environmentOk = envReqs.every(req => availableEnv.has(req));

  return equipmentOk && environmentOk;
}

describe('FASE M.3.2.4 — Modello inventario METCON e preset', () => {
  it('Stato iniziale unspecified: campi coerenti, null mai convertito in [] e oggetti indipendenti', () => {
    const a = createUnspecifiedMetconInventory();
    const b = createUnspecifiedMetconInventory();

    expect(a).toEqual({
      availabilityState: 'unspecified',
      availableEquipment: null,
      availableEnvironment: null,
      presetId: null,
      isCustomized: false,
      updatedAt: null,
    });
    expect(a.availableEquipment).toBeNull();
    expect(a.availableEnvironment).toBeNull();
    expect(a).not.toBe(b);
  });

  it('Preset ufficiali: definizione esatta, stato specified, isCustomized=false, timestamp deterministico e copie indipendenti', () => {
    expect(METCON_INVENTORY_PRESETS.map(p => p.id)).toEqual([
      'bodyweight_only',
      'home_gym_essential',
      'full_gym',
    ]);

    const bw = createMetconInventoryFromPreset('bodyweight_only', 1_700_000_000_000);
    expect(bw).toEqual({
      availabilityState: 'specified',
      availableEquipment: [],
      availableEnvironment: [],
      presetId: 'bodyweight_only',
      isCustomized: false,
      updatedAt: 1_700_000_000_000,
    });

    const home = createMetconInventoryFromPreset('home_gym_essential', 1_700_000_001_000);
    expect(home).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['manubri', 'kettlebell'],
      availableEnvironment: [],
      presetId: 'home_gym_essential',
      isCustomized: false,
      updatedAt: 1_700_000_001_000,
    });

    const full = createMetconInventoryFromPreset('full_gym');
    expect(full).toEqual({
      availabilityState: 'specified',
      availableEquipment: [...METCON_EQUIPMENT_TOKENS],
      availableEnvironment: [...METCON_ENVIRONMENT_REQUIREMENTS],
      presetId: 'full_gym',
      isCustomized: false,
      updatedAt: null,
    });

    // Mutazione delle copie restituite non deve alterare il catalogo canonico
    home.availableEquipment!.push('bilanciere');
    home.availableEnvironment!.push('linear_space');
    const homeFresh = createMetconInventoryFromPreset('home_gym_essential');
    expect(homeFresh.availableEquipment).toEqual(['manubri', 'kettlebell']);
    expect(homeFresh.availableEnvironment).toEqual([]);

    // Timestamp non valido -> null (nessun uso di Date.now())
    const invalidTs = createMetconInventoryFromPreset('bodyweight_only', -10);
    expect(invalidTs.updatedAt).toBeNull();
  });

  it('Cross-check catalogo C.2 reale: conteggi attesi di compatibilità per i 3 preset ufficiali', () => {
    const bw = createMetconInventoryFromPreset('bodyweight_only');
    const home = createMetconInventoryFromPreset('home_gym_essential');
    const full = createMetconInventoryFromPreset('full_gym');

    const countFor = (inventory: MetconUserInventory) => {
      const compatible = INITIAL_EXERCISE_VARIANTS.filter(
        v =>
          isVariantMetconAutoEligible(v, { allowConditional: true }) &&
          isVariantCompatibleWithInventory(v, inventory)
      );
      const eligible = compatible.filter(v =>
        isVariantMetconAutoEligible(v, { allowConditional: false })
      );
      const conditional = compatible.filter(
        v => !isVariantMetconAutoEligible(v, { allowConditional: false })
      );
      return {
        total: compatible.length,
        eligible: eligible.length,
        conditional: conditional.length,
      };
    };

    expect(countFor(bw)).toEqual({ total: 9, eligible: 7, conditional: 2 });
    expect(countFor(home)).toEqual({ total: 33, eligible: 26, conditional: 7 });
    expect(countFor(full)).toEqual({ total: 73, eligible: 57, conditional: 16 });
  });

  it('Personalizzazione e confronto indipendente dall’ordine', () => {
    const home = createMetconInventoryFromPreset('home_gym_essential', 1_000);

    // Aggiunta di un token -> isCustomized: true, preserva presetId
    const added = customizeMetconInventory(
      home,
      { availableEquipment: ['manubri', 'kettlebell', 'corda'] },
      2_000
    );
    expect(added).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['manubri', 'kettlebell', 'corda'],
      availableEnvironment: [],
      presetId: 'home_gym_essential',
      isCustomized: true,
      updatedAt: 2_000,
    });

    // Rimozione di un token -> isCustomized: true
    const removed = customizeMetconInventory(
      home,
      { availableEquipment: ['kettlebell'] },
      2_500
    );
    expect(removed.isCustomized).toBe(true);
    expect(removed.presetId).toBe('home_gym_essential');

    // Svuotamento completo di un preset -> preserva presetId originale e imposta isCustomized: true
    const emptied = customizeMetconInventory(
      home,
      { availableEquipment: [], availableEnvironment: [] },
      3_000
    );
    expect(emptied).toEqual({
      availabilityState: 'specified',
      availableEquipment: [],
      availableEnvironment: [],
      presetId: 'home_gym_essential',
      isCustomized: true,
      updatedAt: 3_000,
    });

    // Ripristino esatto del preset in ordine invertito -> isCustomized torna false
    const restoredInvertedOrder = customizeMetconInventory(
      emptied,
      { availableEquipment: ['kettlebell', 'manubri', 'kettlebell'], availableEnvironment: [] },
      4_000
    );
    expect(restoredInvertedOrder).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['kettlebell', 'manubri'],
      availableEnvironment: [],
      presetId: 'home_gym_essential',
      isCustomized: false,
      updatedAt: 4_000,
    });

    // Aggiunta di requisito ambientale -> isCustomized: true
    const envModified = customizeMetconInventory(
      restoredInvertedOrder,
      { availableEnvironment: ['linear_space'] },
      5_000
    );
    expect(envModified.isCustomized).toBe(true);
    expect(envModified.presetId).toBe('home_gym_essential');

    // Inventario custom -> presetId: 'custom' e isCustomized: true
    const customFromUnspecified = customizeMetconInventory(
      createUnspecifiedMetconInventory(),
      { availableEquipment: ['bilanciere'], availableEnvironment: ['wall_support'] },
      6_000
    );
    expect(customFromUnspecified).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['bilanciere'],
      availableEnvironment: ['wall_support'],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 6_000,
    });
  });

  it('M.3.2.4.1 — customizeMetconInventory: preserva unspecified con dichiarazioni parziali o vuote e aggiorna parzialmente solo inventari specified', () => {
    const unspecified = createUnspecifiedMetconInventory();

    // 1. next vuoto su unspecified -> rimane unspecified (anche con nowMs valido)
    expect(customizeMetconInventory(unspecified, {}, 1_000)).toEqual(
      createUnspecifiedMetconInventory()
    );

    // 2. Solo availableEquipment (pieno o []) su unspecified -> rimane unspecified
    expect(
      customizeMetconInventory(unspecified, { availableEquipment: ['manubri'] }, 1_000)
    ).toEqual(createUnspecifiedMetconInventory());
    expect(
      customizeMetconInventory(unspecified, { availableEquipment: [] }, 1_000)
    ).toEqual(createUnspecifiedMetconInventory());

    // 3. Solo availableEnvironment (pieno o []) su unspecified -> rimane unspecified
    expect(
      customizeMetconInventory(unspecified, { availableEnvironment: ['wall_support'] }, 1_000)
    ).toEqual(createUnspecifiedMetconInventory());
    expect(
      customizeMetconInventory(unspecified, { availableEnvironment: [] }, 1_000)
    ).toEqual(createUnspecifiedMetconInventory());

    // 4. Entrambi i campi esplicitamente presenti come [] su unspecified -> diventa specified
    const explicitEmpty = customizeMetconInventory(
      unspecified,
      { availableEquipment: [], availableEnvironment: [] },
      2_000
    );
    expect(explicitEmpty).toEqual({
      availabilityState: 'specified',
      availableEquipment: [],
      availableEnvironment: [],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 2_000,
    });

    // Timestamp non valido nella transizione unspecified -> specified produce updatedAt: null
    const invalidTsFromUnspecified = customizeMetconInventory(
      unspecified,
      { availableEquipment: ['corda'], availableEnvironment: ['linear_space'] },
      Number.NaN
    );
    expect(invalidTsFromUnspecified).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['corda'],
      availableEnvironment: ['linear_space'],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: null,
    });

    // 5. Partendo da specified: modifica solo availableEquipment preserva availableEnvironment
    const customSpecified = customizeMetconInventory(
      unspecified,
      {
        availableEquipment: ['manubri', 'kettlebell'],
        availableEnvironment: ['wall_support', 'elevated_surface'],
      },
      3_000
    );
    const onlyEqChanged = customizeMetconInventory(
      customSpecified,
      { availableEquipment: ['bilanciere'] },
      4_000
    );
    expect(onlyEqChanged).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['bilanciere'],
      availableEnvironment: ['wall_support', 'elevated_surface'],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 4_000,
    });

    // 6. Partendo da specified: modifica solo availableEnvironment preserva availableEquipment
    const onlyEnvChanged = customizeMetconInventory(
      onlyEqChanged,
      { availableEnvironment: [] },
      5_000
    );
    expect(onlyEnvChanged).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['bilanciere'],
      availableEnvironment: [],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 5_000,
    });

    // 7. Partendo da specified: modifica vuota preserva entrambi i campi (e timestamp precedente se nowMs omesso o invalido)
    const noopSpecified = customizeMetconInventory(onlyEnvChanged, {});
    expect(noopSpecified).toEqual(onlyEnvChanged);
    expect(noopSpecified.availableEquipment).not.toBe(onlyEnvChanged.availableEquipment);
    expect(noopSpecified.availableEnvironment).not.toBe(onlyEnvChanged.availableEnvironment);

    const noopInvalidTs = customizeMetconInventory(onlyEnvChanged, {}, -50);
    expect(noopInvalidTs).toEqual(onlyEnvChanged);
  });

  it('Normalizzazione difensiva: null, undefined, primitive, oggetti incompleti, duplicati, legacy e corrotti', () => {
    // null / undefined
    expect(normalizeMetconUserInventory(null)).toEqual({
      inventory: createUnspecifiedMetconInventory(),
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
      hadInvalidFields: false,
    });
    expect(normalizeMetconUserInventory(undefined)).toEqual({
      inventory: createUnspecifiedMetconInventory(),
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
      hadInvalidFields: false,
    });

    // Primitive e array
    for (const primitive of [42, 'full_gym', true, []]) {
      const res = normalizeMetconUserInventory(primitive);
      expect(res.inventory.availabilityState).toBe('unspecified');
      expect(res.hadInvalidFields).toBe(true);
    }

    // Oggetto vuoto / availabilityState sconosciuto
    expect(normalizeMetconUserInventory({})).toMatchObject({
      inventory: createUnspecifiedMetconInventory(),
      hadInvalidFields: true,
    });
    expect(normalizeMetconUserInventory({ availabilityState: 'legacy' })).toMatchObject({
      inventory: createUnspecifiedMetconInventory(),
      hadInvalidFields: true,
    });

    // Unspecified valido resta unspecified (mai convertito in [])
    expect(
      normalizeMetconUserInventory(createUnspecifiedMetconInventory())
    ).toEqual({
      inventory: createUnspecifiedMetconInventory(),
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
      hadInvalidFields: false,
    });

    // Unspecified con campi incoerenti resta unspecified ma segnala hadInvalidFields
    const inconsistentUnspecified = normalizeMetconUserInventory({
      availabilityState: 'unspecified',
      availableEquipment: ['manubri', 'cavi'],
      availableEnvironment: null,
      presetId: 'home_gym_essential',
      isCustomized: true,
      updatedAt: 1000,
    });
    expect(inconsistentUnspecified.inventory).toEqual(createUnspecifiedMetconInventory());
    expect(inconsistentUnspecified.hadInvalidFields).toBe(true);
    expect(inconsistentUnspecified.invalidEquipmentTokens).toEqual(['cavi']);

    // Specified incompleto (manca availableEnvironment array) -> unspecified con diagnostica
    const incompleteSpecified = normalizeMetconUserInventory({
      availabilityState: 'specified',
      availableEquipment: ['bilanciere', 'panca'],
      availableEnvironment: null,
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 1000,
    });
    expect(incompleteSpecified.inventory).toEqual(createUnspecifiedMetconInventory());
    expect(incompleteSpecified.hadInvalidFields).toBe(true);
    expect(incompleteSpecified.invalidEquipmentTokens).toEqual(['panca']);

    // Specified valido con array vuoti espliciti
    const validEmptySpecified = normalizeMetconUserInventory({
      availabilityState: 'specified',
      availableEquipment: [],
      availableEnvironment: [],
      presetId: 'bodyweight_only',
      isCustomized: false,
      updatedAt: null,
    });
    expect(validEmptySpecified).toEqual({
      inventory: {
        availabilityState: 'specified',
        availableEquipment: [],
        availableEnvironment: [],
        presetId: 'bodyweight_only',
        isCustomized: false,
        updatedAt: null,
      },
      invalidEquipmentTokens: [],
      invalidEnvironmentTokens: [],
      hadInvalidFields: false,
    });

    // Deduplica, esclusione valori legacy/sconosciuti, preset invalido e timestamp malformato
    const messySpecified = normalizeMetconUserInventory({
      availabilityState: 'specified',
      availableEquipment: [
        'bilanciere',
        'bilanciere',
        'corda',
        'corpo libero',
        'cavi',
        'panca',
        'attrezzo_inventato',
        123,
      ],
      availableEnvironment: [
        'wall_support',
        'wall_support',
        'outdoor_roof',
        null,
      ],
      presetId: 'preset_inesistente',
      isCustomized: 'si',
      updatedAt: '1700000000000', // stringa -> NO coercizione implicita
    });
    expect(messySpecified.inventory).toEqual({
      availabilityState: 'specified',
      availableEquipment: ['bilanciere', 'corda'] as MetconEquipmentToken[],
      availableEnvironment: ['wall_support'] as MetconEnvironmentRequirement[],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: null,
    });
    expect(messySpecified.invalidEquipmentTokens).toEqual([
      'corpo libero',
      'cavi',
      'panca',
      'attrezzo_inventato',
      '123',
    ]);
    expect(messySpecified.invalidEnvironmentTokens).toEqual(['outdoor_roof', 'null']);
    expect(messySpecified.hadInvalidFields).toBe(true);

    // Timestamp negativo / NaN / Infinity
    for (const badTs of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const res = normalizeMetconUserInventory({
        availabilityState: 'specified',
        availableEquipment: [],
        availableEnvironment: [],
        presetId: 'bodyweight_only',
        isCustomized: false,
        updatedAt: badTs,
      });
      expect(res.inventory.updatedAt).toBeNull();
      expect(res.hadInvalidFields).toBe(true);
    }
  });
});

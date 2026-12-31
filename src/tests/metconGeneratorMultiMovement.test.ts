// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { ALL_CROSSFIT_WODS } from '../data/navySealWorkouts';
import type { ExerciseVariant, MetconMovementItem } from '../types/workout';
import type { MetconMovementCountValue } from '../types/metconEngine';
import * as metconGenerator from '../utils/metconGenerator';
import {
  generateRandomMetcon,
  isIntervalGeneratedMetcon,
  isLegacyGeneratedMetcon,
  METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS,
  toMetconConfig,
  toMetconResultLog,
  type GeneratedMetcon,
  type LegacyGeneratedMetcon,
} from '../utils/metconGenerator';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';

const FULL_GYM = createMetconInventoryFromPreset('full_gym');

function makeContext(variants: readonly ExerciseVariant[] = INITIAL_EXERCISE_VARIANTS) {
  return analyzeMetconContext(
    { mode: 'standalone', context: { inventory: FULL_GYM } },
    variants
  );
}

function makeCardioItem(id: string, name: string, cal: number): MetconMovementItem {
  return {
    variantId: id,
    name,
    repsOrDist: `${cal} calorie`,
    prescriptionUnit: 'calorie',
    caloriesKcal: cal,
  };
}

function makeFunctionalItem(id: string, name: string, reps: number): MetconMovementItem {
  return {
    variantId: id,
    name,
    repsOrDist: `${reps} rip`,
    prescriptionUnit: 'ripetizioni',
    repsNum: reps,
  };
}

function makeModalMetcon(overrides: {
  cardioMovements?: MetconMovementItem[];
  cardioMovement?: MetconMovementItem;
  functionalMovements?: MetconMovementItem[];
}): LegacyGeneratedMetcon {
  const functionalMovements = overrides.functionalMovements ?? [
    makeFunctionalItem('air_squat', 'Air squat', 15),
    makeFunctionalItem('push_up', 'Push-up a terra', 10),
  ];
  const cardiosForAll = Array.isArray(overrides.cardioMovements)
    ? overrides.cardioMovements
    : overrides.cardioMovement
    ? [overrides.cardioMovement]
    : [];
  return {
    id: 'mcp2c_modal_test',
    title: "AMRAP 12'",
    type: 'amrap',
    durationMin: 12,
    timeCapSec: 720,
    ...(overrides.cardioMovement !== undefined ? { cardioMovement: overrides.cardioMovement } : {}),
    ...(overrides.cardioMovements !== undefined
      ? { cardioMovements: overrides.cardioMovements }
      : {}),
    functionalMovements,
    allMovements: [...cardiosForAll, ...functionalMovements],
    instructions: 'Test sequenza multi-cardio',
    status: 'complete',
  };
}

function renderModal() {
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
            React.createElement(
              HeartRateProvider,
              null,
              React.createElement(MetconWorkspaceModal, {
                isOpen: true,
                onClose: vi.fn(),
                contextMode: 'standalone'
              })
            )
          )
        )
      )
    )
  );
}

function getCardioIdsFromCatalog(variants: readonly ExerciseVariant[]): Set<string> {
  return new Set(
    variants
      .filter(v => v.category === 'cardio' || v.primaryPattern === 'cyclic_cardio')
      .map(v => v.id)
  );
}

function isContiguousCardioPrefix(
  allMovements: readonly MetconMovementItem[],
  cardioIds: ReadonlySet<string>,
  expectedCardioCount: number
): boolean {
  for (let i = 0; i < allMovements.length; i++) {
    const isCardio = cardioIds.has(allMovements[i].variantId ?? '');
    if (i < expectedCardioCount && !isCardio) return false;
    if (i >= expectedCardioCount && isCardio) return false;
  }
  return true;
}

describe('MCP-2-C — Multi-Movement Generator, Validation & UI Integration', () => {
  const cardioIds = getCardioIdsFromCatalog(INITIAL_EXERCISE_VARIANTS);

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
        dispatchEvent: vi.fn(),
      })),
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
    writePersistedMetconInventory(FULL_GYM);
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('Legacy formats (AMRAP / FOR TIME / EMOM) multi-cardio partitions', () => {
    const explicitPartitions: ReadonlyArray<{
      f: MetconMovementCountValue;
      c: MetconMovementCountValue;
      preferredType: 'amrap' | 'for_time' | 'emom';
      durationMin: number;
    }> = [
      { f: 2, c: 2, preferredType: 'amrap', durationMin: 12 },
      { f: 2, c: 3, preferredType: 'for_time', durationMin: 15 },
      { f: 2, c: 4, preferredType: 'amrap', durationMin: 18 },
      { f: 4, c: 2, preferredType: 'for_time', durationMin: 18 },
      { f: 6, c: 0, preferredType: 'amrap', durationMin: 15 },
    ];

    it.each(explicitPartitions)(
      'generates valid explicit partition ($f functional, $c cardio) for $preferredType with DA-5/DA-6 invariants',
      ({ f, c, preferredType, durationMin }) => {
        const res = generateRandomMetcon({
          mode: 'standalone',
          preferredType,
          durationMin,
          functionalCount: f,
          cardioCount: c,
          inventory: FULL_GYM,
          contextAnalysis: makeContext(),
          seed: `mcp2c_leg_${preferredType}_${f}_${c}`,
        });

        expect(res.status).toBe('complete');
        expect(isLegacyGeneratedMetcon(res)).toBe(true);
        const leg = res as LegacyGeneratedMetcon;
        expect(leg.functionalMovements).toHaveLength(f);
        expect(leg.cardioMovements).toHaveLength(c);
        expect(leg.allMovements).toHaveLength(f + c);
        expect(leg.allMovements.length).toBeLessThanOrEqual(6);

        // Unique variant IDs
        const uniqueIds = new Set(leg.allMovements.map(m => m.variantId));
        expect(uniqueIds.size).toBe(f + c);

        // DA-5: contiguous cardio prefix
        expect(isContiguousCardioPrefix(leg.allMovements, cardioIds, c)).toBe(true);
        expect(leg.allMovements.slice(0, c).map(m => m.variantId)).toEqual(
          leg.cardioMovements!.map(m => m.variantId)
        );

        // DA-6: legacy single-cardio projection
        if (c === 1) {
          expect(leg.cardioMovement).toEqual(leg.cardioMovements![0]);
        } else {
          expect(leg.cardioMovement).toBeUndefined();
        }
      }
    );

    it('uses RUNTIME_MAX_CARDIO_POOL_SIZE = 9 (boundedCardioPoolCount > 4 && <= 9)', () => {
      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        durationMin: 16,
        functionalCount: 2,
        cardioCount: 4,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(),
        seed: 'mcp2c_pool_9',
      });

      expect(res.status).toBe('complete');
      const boundedCardio = res.spaceDiagnostics?.boundedCardioPoolCount ?? 0;
      expect(boundedCardio).toBeGreaterThan(4);
      expect(boundedCardio).toBeLessThanOrEqual(9);
    });

    it('enforces single-cardio DA-6 projection when cardioCount === 1', () => {
      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        durationMin: 12,
        functionalCount: 2,
        cardioCount: 1,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(),
        seed: 'mcp2c_single_cardio_da6',
      });

      expect(res.status).toBe('complete');
      expect(res.cardioMovements).toHaveLength(1);
      expect(res.cardioMovement).toEqual(res.cardioMovements![0]);
    });

    it('rejects invalid legacy cardinalities cleanly with cardioMovements: []', () => {
      const invalidCases: Array<{
        label: string;
        functionalCount?: MetconMovementCountValue;
        cardioCount?: MetconMovementCountValue;
      }> = [
        { label: 'cardioCount=5 with omitted functionalCount', cardioCount: 5 },
        { label: 'cardioCount=6 with omitted functionalCount', cardioCount: 6 },
        { label: 'functionalCount=4 + cardioCount=3 (> 6)', functionalCount: 4, cardioCount: 3 },
        { label: 'functionalCount=0 on legacy', functionalCount: 0, cardioCount: 2 },
        { label: 'functionalCount=1 on legacy', functionalCount: 1, cardioCount: 2 },
      ];

      for (const tc of invalidCases) {
        const res = generateRandomMetcon({
          mode: 'standalone',
          preferredType: 'amrap',
          durationMin: 12,
          functionalCount: tc.functionalCount,
          cardioCount: tc.cardioCount,
          inventory: FULL_GYM,
          contextAnalysis: makeContext(),
          seed: `mcp2c_rej_${tc.label}`,
        });
        expect(res.status, tc.label).not.toBe('complete');
        expect(res.cardioMovements, tc.label).toEqual([]);
        expect(res.cardioMovement, tc.label).toBeUndefined();
      }
    });

    it('rejects conflicting cardioPolicy options and 0+0 requests', () => {
      const conflicts: Array<{
        functionalCount: MetconMovementCountValue;
        cardioCount: MetconMovementCountValue;
        cardioPolicy: 'prohibited' | 'required' | 'optional';
      }> = [
        { functionalCount: 2, cardioCount: 2, cardioPolicy: 'prohibited' },
        { functionalCount: 2, cardioCount: 0, cardioPolicy: 'required' },
        { functionalCount: 0, cardioCount: 0, cardioPolicy: 'optional' },
      ];

      for (const c of conflicts) {
        const res = generateRandomMetcon({
          mode: 'standalone',
          preferredType: 'amrap',
          durationMin: 12,
          functionalCount: c.functionalCount,
          cardioCount: c.cardioCount,
          cardioPolicy: c.cardioPolicy,
          inventory: FULL_GYM,
          contextAnalysis: makeContext(),
          seed: 'mcp2c_policy_conflict',
        });
        expect(res.status).not.toBe('complete');
        expect(res.cardioMovements).toEqual([]);
      }
    });

    it('supports exact EMOM multi-cardio (5 and 6 stations) and rejects incompatible EMOM timing', () => {
      const emom5 = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'emom',
        durationMin: 15,
        functionalCount: 3,
        cardioCount: 2,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(),
        seed: 'mcp2c_emom_5',
      });
      expect(emom5.status).toBe('complete');
      expect(emom5.allMovements).toHaveLength(5);
      expect(emom5.cardioMovements).toHaveLength(2);
      expect(emom5.cardioMovement).toBeUndefined();

      const emom6 = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'emom',
        durationMin: 18,
        functionalCount: 4,
        cardioCount: 2,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(),
        seed: 'mcp2c_emom_6',
      });
      expect(emom6.status).toBe('complete');
      expect(emom6.allMovements).toHaveLength(6);
      expect(emom6.cardioMovements).toHaveLength(2);
      expect(emom6.cardioMovement).toBeUndefined();

      // 13 min cannot divide cleanly across 5 EMOM stations at 60s in alternating_station
      const emomBad = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'emom',
        emomMode: 'alternating_station',
        durationMin: 13,
        functionalCount: 3,
        cardioCount: 2,
        emomIntervalSec: 60,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(),
        seed: 'mcp2c_emom_bad',
      });
      expect(emomBad.status).toBe('invalid_options');
      expect(emomBad.cardioMovements).toEqual([]);
    });
  });

  describe('INTERVAL multi-movement & D1-A / DA-3 / D4 invariants', () => {
    it.each<
      { f: MetconMovementCountValue; c: MetconMovementCountValue; allowZero: boolean }
    >([
      { f: 2, c: 2, allowZero: false },
      { f: 1, c: 3, allowZero: false },
      { f: 0, c: 2, allowZero: true },
      { f: 0, c: 3, allowZero: true },
    ])(
      'generates INTERVAL ($f functional, $c cardio) honoring D4 station ordering and DA-6',
      ({ f, c, allowZero }) => {
        const res = generateRandomMetcon({
          mode: 'standalone',
          preferredType: 'interval',
          functionalCount: f,
          cardioCount: c,
          intervalOptions: { rounds: 3 },
          ...(allowZero ? { allowZeroFunctionals: true, allowCardioOnly: true } : {}),
          inventory: FULL_GYM,
          contextAnalysis: makeContext(),
          seed: `mcp2c_int_${f}_${c}`,
        });

        expect(res.status).toBe('complete');
        expect(isIntervalGeneratedMetcon(res)).toBe(true);
        expect(res.functionalMovements).toHaveLength(f);
        expect(res.cardioMovements).toHaveLength(c);
        expect(res.allMovements).toHaveLength(f + c);
        expect(res.allMovements.length).toBeLessThanOrEqual(6);

        // DA-6: cardioMovement undefined when c !== 1
        expect(res.cardioMovement).toBeUndefined();

        // D4: cardioMovements reflects station order inside allMovements (filtered by cardio set)
        const cardioInAllOrder = res.allMovements
          .filter(m => cardioIds.has(m.variantId ?? ''))
          .map(m => m.variantId);
        expect(res.cardioMovements!.map(m => m.variantId)).toEqual(cardioInAllOrder);
      }
    );

    it('completes INTERVAL (0, 4) under D1-A + METCON-CATALOG-1B (7 cardio) and fails with missing_cardio when inventory restricts interval cardio to 3 without admitting conditional cardio (DA-3)', () => {
      const fullRes = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 0,
        cardioCount: 4,
        intervalOptions: { rounds: 3 },
        allowZeroFunctionals: true,
        allowCardioOnly: true,
        allowConditional: true,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(),
        seed: 'mcp2c_int_0_4_d1a_full',
      });

      expect(fullRes.status).toBe('complete');
      if (fullRes.status === 'complete' && isIntervalGeneratedMetcon(fullRes)) {
        expect(fullRes.cardioMovements).toHaveLength(4);
        const condOrGroupB = new Set([
          'air_runner',
          'tapis_roulant',
          'corsa_libera',
          ...INITIAL_EXERCISE_VARIANTS.filter(v => v.metconMetadata?.eligibility === 'conditional').map(v => v.id),
        ]);
        for (const m of fullRes.cardioMovements ?? []) {
          expect(condOrGroupB.has(m.variantId ?? '')).toBe(false);
        }
      }

      const restrictedInventory = {
        ...FULL_GYM,
        presetId: 'custom' as const,
        isCustomized: true,
        availableEquipment: (FULL_GYM.availableEquipment ?? []).filter(
          e => !['vogatore', 'skierg', 'tapis_roulant', 'curved_treadmill'].includes(e)
        ),
      };
      const res = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'interval',
        functionalCount: 0,
        cardioCount: 4,
        intervalOptions: { rounds: 3 },
        allowZeroFunctionals: true,
        allowCardioOnly: true,
        allowConditional: true,
        inventory: restrictedInventory,
        contextAnalysis: analyzeMetconContext(
          { mode: 'standalone', context: { inventory: restrictedInventory } },
          INITIAL_EXERCISE_VARIANTS
        ),
        seed: 'mcp2c_int_0_4_d1a',
      });

      expect(res.status).toBe('missing_cardio');
      expect(res.cardioMovements).toEqual([]);
      expect(res.cardioMovement).toBeUndefined();
    });
  });

  describe('Determinism, order invariance, global budgets & cache isolation', () => {
    it('is deterministic, invariant to input variant order, and respects 64 validation / 2400 tuple budgets', () => {
      const reversedCatalog = [...INITIAL_EXERCISE_VARIANTS].reverse();
      const runA = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        durationMin: 14,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(INITIAL_EXERCISE_VARIANTS),
        variants: INITIAL_EXERCISE_VARIANTS,
        seed: 'mcp2c_det_inv',
      });
      const runB = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        durationMin: 14,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(reversedCatalog),
        variants: reversedCatalog,
        seed: 'mcp2c_det_inv',
      });

      expect(runA.status).toBe('complete');
      expect(runB.status).toBe('complete');
      expect(runA.allMovements.map(m => m.variantId)).toEqual(
        runB.allMovements.map(m => m.variantId)
      );
      expect(runA.cardioMovements?.map(m => m.variantId)).toEqual(
        runB.cardioMovements?.map(m => m.variantId)
      );

      // Budget invariants
      expect(runA.selectionDiagnostics?.validationAttempts ?? 0).toBeLessThanOrEqual(
        METCON_RUNTIME_MAX_VALIDATION_ATTEMPTS
      );
      expect(runA.spaceDiagnostics?.tuplesEmitted ?? 0).toBeLessThanOrEqual(2400);
      if (runA.spaceDiagnostics?.maxTuplesBudget != null) {
        expect(runA.spaceDiagnostics.maxTuplesBudget).toBeLessThanOrEqual(2400);
      }

      // Fresh cache per call (diagnostics stay identical)
      expect(runA.selectionDiagnostics).toEqual(runB.selectionDiagnostics);
    });
  });

  describe('MetconWorkspaceModal rendering of 0 / 1 / 2 / 3 cardio & legacy/canonical edge cases', () => {
    it.each([
      {
        label: '0 cardio canonical',
        metcon: makeModalMetcon({ cardioMovements: [] }),
        expectedCount: 2,
        expectedCardios: [],
        absentCardios: ['Air bike'],
      },
      {
        label: '1 cardio canonical',
        metcon: makeModalMetcon({
          cardioMovements: [makeCardioItem('air_bike', 'Air bike', 12)],
          cardioMovement: makeCardioItem('air_bike', 'Air bike', 12),
        }),
        expectedCount: 3,
        expectedCardios: ['Air bike'],
        absentCardios: [],
      },
      {
        label: '2 cardio canonical',
        metcon: makeModalMetcon({
          cardioMovements: [
            makeCardioItem('air_bike', 'Air bike', 12),
            makeCardioItem('skierg', 'SkiErg', 10),
          ],
        }),
        expectedCount: 4,
        expectedCardios: ['Air bike', 'SkiErg'],
        absentCardios: [],
      },
      {
        label: '3 cardio canonical',
        metcon: makeModalMetcon({
          cardioMovements: [
            makeCardioItem('air_bike', 'Air bike', 12),
            makeCardioItem('skierg', 'SkiErg', 10),
            makeCardioItem('vogatore_metcon', 'Vogatore (Row)', 14),
          ],
        }),
        expectedCount: 5,
        expectedCardios: ['Air bike', 'SkiErg', 'Vogatore (Row)'],
        absentCardios: [],
      },
      {
        label: 'legacy cardioMovement with undefined cardioMovements',
        metcon: makeModalMetcon({
          cardioMovement: makeCardioItem('air_bike', 'Air bike', 12),
        }),
        expectedCount: 3,
        expectedCardios: ['Air bike'],
        absentCardios: [],
      },
      {
        label: 'canonical empty cardioMovements ignores stray cardioMovement',
        metcon: makeModalMetcon({
          cardioMovements: [],
          cardioMovement: makeCardioItem('air_bike', 'Air bike', 12),
        }),
        expectedCount: 2,
        expectedCardios: [],
        absentCardios: ['Air bike'],
      },
    ])('$label', ({ metcon, expectedCount, expectedCardios, absentCardios }) => {
      vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
        metcon as GeneratedMetcon
      );

      renderModal();
      fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));

      const card = screen.getByTestId('workspace-proposal-card');
      expect(within(card).getAllByRole('listitem')).toHaveLength(expectedCount);
      for (const name of expectedCardios) {
        expect(within(card).getByText(name)).toBeInTheDocument();
      }
      for (const name of absentCardios) {
        expect(within(card).queryByText(name)).toBeNull();
      }

      expect(screen.getByText('Movimenti funzionali')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Auto' })).toBeInTheDocument();
    });
  });

  describe('Non-regression: persistence schemas & preset WODs untouched', () => {
    it('toMetconConfig and toMetconResultLog omit cardioMovements, functionalCount, cardioCount keys', () => {
      const gen = generateRandomMetcon({
        mode: 'standalone',
        preferredType: 'amrap',
        durationMin: 14,
        functionalCount: 2,
        cardioCount: 2,
        inventory: FULL_GYM,
        contextAnalysis: makeContext(),
        seed: 'mcp2c_persist_clean',
      });
      expect(gen.status).toBe('complete');

      const config = toMetconConfig(gen, INITIAL_EXERCISE_VARIANTS);
      const resultLog = toMetconResultLog(gen, INITIAL_EXERCISE_VARIANTS);

      for (const forbiddenKey of ['cardioMovements', 'functionalCount', 'cardioCount']) {
        expect(forbiddenKey in config).toBe(false);
        expect(forbiddenKey in resultLog).toBe(false);
      }
      expect(config.movements).toHaveLength(4);
      expect(resultLog.movements).toHaveLength(4);
    });

    it('keeps all 64 CrossFit/Military preset WODs intact', () => {
      expect(ALL_CROSSFIT_WODS).toHaveLength(64);
    });
  });
});

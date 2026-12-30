// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMulberry32Prng,
  hashSeedToUint32,
  normalizeGeneratorSeed
} from '../utils/metconSeed';
import {
  adaptMetconCandidates,
  computeMetconCatalogFingerprint,
  computeMetconReferenceCatalogFingerprint
} from '../utils/metconCandidateAdapter';
import * as metconGenerator from '../utils/metconGenerator';
import {
  GeneratedMetcon,
  IntervalGeneratedMetcon,
  buildCanonicalMetconValidationKey,
  createMetconValidationCache,
  generateRandomMetcon,
  toMetconConfig
} from '../utils/metconGenerator';
import { composeIntervalSequence } from '../utils/metconIntervalComposer';
import { toIntervalComposerCandidate } from '../utils/metconCandidateAdapter';
import type { MetconIntervalOptions } from '../types/metconEngine';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { ExerciseVariant, WorkoutRoutine } from '../types/workout';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';

const fullGymInventory = createMetconInventoryFromPreset('full_gym');

function semanticProjection(gen: GeneratedMetcon) {
  return {
    title: gen.title,
    type: gen.type,
    durationMin: gen.durationMin,
    timeCapSec: gen.timeCapSec,
    targetRounds: gen.targetRounds,
    emomIntervalSec: gen.emomIntervalSec,
    instructions: gen.instructions,
    status: gen.status,
    catalogFingerprint: gen.catalogFingerprint,
    cardioMovement: gen.cardioMovement
      ? {
          variantId: gen.cardioMovement.variantId,
          name: gen.cardioMovement.name,
          repsOrDist: gen.cardioMovement.repsOrDist,
          prescriptionUnit: gen.cardioMovement.prescriptionUnit,
          repsNum: gen.cardioMovement.repsNum,
          caloriesKcal: gen.cardioMovement.caloriesKcal,
          distanceMeters: gen.cardioMovement.distanceMeters
        }
      : undefined,
    functionalMovements: gen.functionalMovements.map(m => ({
      variantId: m.variantId,
      name: m.name,
      repsOrDist: m.repsOrDist,
      prescriptionUnit: m.prescriptionUnit,
      repsNum: m.repsNum,
      caloriesKcal: m.caloriesKcal,
      distanceMeters: m.distanceMeters
    })),
    allMovements: gen.allMovements.map(m => ({
      variantId: m.variantId,
      name: m.name,
      repsOrDist: m.repsOrDist,
      prescriptionUnit: m.prescriptionUnit,
      repsNum: m.repsNum,
      caloriesKcal: m.caloriesKcal,
      distanceMeters: m.distanceMeters
    }))
  };
}

function deterministicShuffle<T>(items: readonly T[], seed: string): T[] {
  const copy = [...items];
  const prng = createMulberry32Prng(hashSeedToUint32(seed));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(prng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function renderWithProviders(ui: React.ReactElement) {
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
            React.createElement(HeartRateProvider, null, ui)
          )
        )
      )
    )
  );
}

describe('FASE M.1.1b.1 — Determinismo Generatore METCON, Seed, Fingerprint e Guardia UI', () => {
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
        dispatchEvent: vi.fn()
      }))
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('9.1 PRNG Mulberry32 & hashSeedToUint32', () => {
    it('produce la stessa sequenza per lo stesso seed e tutti i valori sono finiti in [0, 1)', () => {
      const s1 = hashSeedToUint32('irontrack-seed-alpha');
      const s2 = hashSeedToUint32('irontrack-seed-alpha');
      expect(s1).toBe(s2);
      expect(Number.isInteger(s1)).toBe(true);
      expect(s1).toBeGreaterThanOrEqual(0);
      expect(s1).toBeLessThanOrEqual(0xffffffff);

      const prngA = createMulberry32Prng(s1);
      const prngB = createMulberry32Prng(s2);

      const seqA = Array.from({ length: 100 }, () => prngA());
      const seqB = Array.from({ length: 100 }, () => prngB());

      expect(seqA).toEqual(seqB);
      for (const val of seqA) {
        expect(Number.isFinite(val)).toBe(true);
        expect(val).toBeGreaterThanOrEqual(0);
        expect(val).toBeLessThan(1);
      }
    });

    it('produce sequenze differenti per seed diversi e gestisce seed 0 senza stato degenerato', () => {
      const prngZero = createMulberry32Prng(0);
      const prngOne = createMulberry32Prng(1);
      const prngAlpha = createMulberry32Prng(hashSeedToUint32('seed-1'));
      const prngBeta = createMulberry32Prng(hashSeedToUint32('seed-2'));

      const seqZero = Array.from({ length: 30 }, () => prngZero());
      const seqOne = Array.from({ length: 30 }, () => prngOne());
      const seqAlpha = Array.from({ length: 30 }, () => prngAlpha());
      const seqBeta = Array.from({ length: 30 }, () => prngBeta());

      expect(seqZero).not.toEqual(seqOne);
      expect(seqAlpha).not.toEqual(seqBeta);
      expect(new Set(seqZero).size).toBeGreaterThan(25);
    });

    it('mantiene istanze completamente indipendenti senza stato condiviso', () => {
      const seed = hashSeedToUint32('isolated-instance-test');
      const refPrng = createMulberry32Prng(seed);
      const expected = [refPrng(), refPrng(), refPrng(), refPrng()];

      const p1 = createMulberry32Prng(seed);
      const p2 = createMulberry32Prng(seed);
      const other = createMulberry32Prng(hashSeedToUint32('noise-seed'));

      expect(p1()).toBe(expected[0]);
      other();
      other();
      expect(p2()).toBe(expected[0]);
      expect(p1()).toBe(expected[1]);
      expect(p2()).toBe(expected[1]);
      expect(p1()).toBe(expected[2]);
      expect(p1()).toBe(expected[3]);
    });
  });

  describe('9.2 Normalizzazione e validazione del seed', () => {
    it('accetta seed stringa e numerici validi senza alterarne il significato', () => {
      expect(normalizeGeneratorSeed('wod-day-1')).toEqual({
        ok: true,
        seed: 'wod-day-1',
        isAutoGenerated: false
      });
      expect(normalizeGeneratorSeed('  wod-trimmed  ')).toEqual({
        ok: true,
        seed: 'wod-trimmed',
        isAutoGenerated: false
      });
      expect(normalizeGeneratorSeed(42)).toEqual({
        ok: true,
        seed: '42',
        isAutoGenerated: false
      });
      expect(normalizeGeneratorSeed(0)).toEqual({
        ok: true,
        seed: '0',
        isAutoGenerated: false
      });
      expect(normalizeGeneratorSeed(-0)).toEqual({
        ok: true,
        seed: '0',
        isAutoGenerated: false
      });
    });

    it('genera un seed automatico valido e riutilizzabile quando omesso', () => {
      const r1 = normalizeGeneratorSeed(undefined);
      const r2 = normalizeGeneratorSeed(undefined);

      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      if (r1.ok && r2.ok) {
        expect(r1.isAutoGenerated).toBe(true);
        expect(r2.isAutoGenerated).toBe(true);
        expect(r1.seed.trim().length).toBeGreaterThan(0);
        expect(r1.seed).not.toBe(r2.seed);

        const replayed = normalizeGeneratorSeed(r1.seed);
        expect(replayed).toEqual({
          ok: true,
          seed: r1.seed,
          isAutoGenerated: false
        });
      }
    });

    it('rifiuta seed esplicitamente invalidi senza fallback silenziosi', () => {
      const invalidSeeds: Array<string | number> = [
        '',
        '   ',
        '\t\n ',
        NaN,
        Infinity,
        -Infinity
      ];

      for (const badSeed of invalidSeeds) {
        const norm = normalizeGeneratorSeed(badSeed);
        expect(norm.ok).toBe(false);

        const gen = generateRandomMetcon({
          seed: badSeed,
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory
        });
        expect(gen.status).toBe('invalid_options');
        expect(gen.allMovements).toEqual([]);
        expect(gen.functionalMovements).toEqual([]);
        expect(gen.cardioMovement).toBeUndefined();
        expect(gen.seed).toBeUndefined();
        expect(gen.error).toBeTruthy();
        expect(() => toMetconConfig(gen)).toThrowError(/incompleto/);
      }
    });
  });

  describe('9.3 Riproducibilità e separazione seed / ID', () => {
    it('stesso seed + stessi input + stesso catalogo = stesso risultato semantico ma ID distinti', () => {
      const gen1 = generateRandomMetcon({
        seed: 'repro-seed-2026',
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory
      });
      const gen2 = generateRandomMetcon({
        seed: 'repro-seed-2026',
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory
      });

      expect(gen1.status).toBe('complete');
      expect(gen2.status).toBe('complete');
      expect(gen1.seed).toBe('repro-seed-2026');
      expect(gen1.isSeedAutoGenerated).toBe(false);
      expect(gen1.id).not.toBe(gen1.seed);
      expect(gen1.id).not.toBe(gen2.id);

      expect(semanticProjection(gen1)).toEqual(semanticProjection(gen2));
    });

    it('ripassare il seed restituito da una generazione automatica riproduce esattamente la proposta', () => {
      const autoGen = generateRandomMetcon({
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory
      });

      expect(autoGen.status).toBe('complete');
      expect(autoGen.seed).toBeTruthy();
      expect(autoGen.isSeedAutoGenerated).toBe(true);

      const replayed = generateRandomMetcon({
        seed: autoGen.seed,
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory
      });

      expect(replayed.status).toBe('complete');
      expect(replayed.seed).toBe(autoGen.seed);
      expect(replayed.isSeedAutoGenerated).toBe(false);
      expect(replayed.id).not.toBe(autoGen.id);
      expect(semanticProjection(replayed)).toEqual(semanticProjection(autoGen));
    });

    it('non dipende da Math.random globale durante la generazione con seed esplicito', () => {
      const mathRandomSpy = vi.spyOn(Math, 'random').mockImplementation(() => {
        throw new Error('Math.random non deve essere chiamato dal core deterministico');
      });

      const gen = generateRandomMetcon({
        seed: 'no-math-random',
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory
      });

      expect(gen.status).toBe('complete');
      expect(mathRandomSpy).not.toHaveBeenCalled();
    });
  });

  describe('9.4 Indipendenza dall ordine delle varianti', () => {
    it('produce pool e risultati semantici identici su varianti originali, inverse e permutate', () => {
      const reversedVariants = [...INITIAL_EXERCISE_VARIANTS].reverse();
      const shuffledA = deterministicShuffle(INITIAL_EXERCISE_VARIANTS, 'perm-a');
      const shuffledB = deterministicShuffle(INITIAL_EXERCISE_VARIANTS, 'perm-b');

      const poolsOrig = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
      const poolsRev = adaptMetconCandidates(reversedVariants);
      const poolsShuf = adaptMetconCandidates(shuffledA);

      expect(poolsRev.allEligibleCandidates.map(c => c.variantId)).toEqual(
        poolsOrig.allEligibleCandidates.map(c => c.variantId)
      );
      expect(poolsShuf.cardioCandidates.map(c => c.variantId)).toEqual(
        poolsOrig.cardioCandidates.map(c => c.variantId)
      );
      expect(poolsShuf.functionalCandidates.map(c => c.variantId)).toEqual(
        poolsOrig.functionalCandidates.map(c => c.variantId)
      );

      for (const seed of ['order-test-1', 'order-test-2', 98765]) {
        const gOrig = generateRandomMetcon({
          seed,
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory
        });
        const gRev = generateRandomMetcon({
          seed,
          variants: reversedVariants,
          inventory: fullGymInventory
        });
        const gShufA = generateRandomMetcon({
          seed,
          variants: shuffledA,
          inventory: fullGymInventory
        });
        const gShufB = generateRandomMetcon({
          seed,
          variants: shuffledB,
          inventory: fullGymInventory
        });

        expect(semanticProjection(gRev)).toEqual(semanticProjection(gOrig));
        expect(semanticProjection(gShufA)).toEqual(semanticProjection(gOrig));
        expect(semanticProjection(gShufB)).toEqual(semanticProjection(gOrig));
      }
    });
  });

  describe('9.5 Catalog fingerprint canonico', () => {
    it('è stabile, indipendente dall ordine e sensibile solo alle proprietà semantiche del catalogo di riferimento', () => {
      const basePools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
      const fpBase = computeMetconReferenceCatalogFingerprint(INITIAL_EXERCISE_VARIANTS);
      expect(fpBase).toMatch(/^fnv1a_[0-9a-f]{8}$/);
      expect(basePools.catalogFingerprint).toBe(fpBase);
      // M.3.2.6.1.2: il fingerprint del catalogo di riferimento non coincide con il sottoinsieme dei soli eligible
      expect(basePools.catalogFingerprint).not.toBe(
        computeMetconCatalogFingerprint(basePools.allEligibleCandidates)
      );

      // Permutazione -> stesso fingerprint
      const shuffled = deterministicShuffle(INITIAL_EXERCISE_VARIANTS, 'fp-shuffle');
      const shuffledPools = adaptMetconCandidates(shuffled);
      expect(shuffledPools.catalogFingerprint).toBe(fpBase);

      // Modifica proprietà irrilevante (name, notes, eligibilityNotes, progressionRule, isDefaultInPdf)
      // su varianti eligible, conditional e not_eligible -> invariato
      const cosmeticallyEdited: ExerciseVariant[] = INITIAL_EXERCISE_VARIANTS.map(v =>
        v.id === 'air_squat' || v.id === 'power_clean_bilanciere' || v.id === 'leg_extension'
          ? {
              ...v,
              name: `${v.name} (Alias UI)`,
              notes: 'Nota descrittiva aggiornata per il test',
              progressionRule: 'custom-note-only',
              isDefaultInPdf: !v.isDefaultInPdf,
              metconMetadata: v.metconMetadata
                ? {
                    ...v.metconMetadata,
                    eligibilityNotes: 'Nota testuale di eleggibilità'
                  }
                : undefined
            }
          : v
      );
      expect(adaptMetconCandidates(cosmeticallyEdited).catalogFingerprint).toBe(fpBase);

      // Rimozione variante eleggibile -> fingerprint differente
      const withoutAirSquat = INITIAL_EXERCISE_VARIANTS.filter(v => v.id !== 'air_squat');
      expect(adaptMetconCandidates(withoutAirSquat).catalogFingerprint).not.toBe(fpBase);

      // Modifica prescrizione rilevante -> fingerprint differente
      const modifiedPrescription: ExerciseVariant[] = INITIAL_EXERCISE_VARIANTS.map(v =>
        v.id === 'air_squat' && v.metconMetadata?.prescriptions
          ? {
              ...v,
              metconMetadata: {
                ...v.metconMetadata,
                prescriptions: v.metconMetadata.prescriptions.map((p, idx) =>
                  idx === 0 ? { ...p, max: p.max + 5 } : p
                )
              }
            }
          : v
      );
      expect(adaptMetconCandidates(modifiedPrescription).catalogFingerprint).not.toBe(fpBase);
    });
  });

  describe('9.6 Validazione esplicita di durationMin', () => {
    it('rispetta valori validi inclusi quelli precedentemente fuori range (8, 9, 12, 15, 16)', () => {
      for (const durationMin of [8, 9, 12, 15, 16]) {
        const gen = generateRandomMetcon({
          seed: `dur-${durationMin}`,
          durationMin,
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory
        });
        expect(gen.status).toBe('complete');
        expect(gen.durationMin).toBe(durationMin);
        expect(gen.timeCapSec).toBe(durationMin * 60);
      }
    });

    it('rifiuta valori non positivi o non finiti senza sostituzioni casuali silenziose', () => {
      const invalidDurations = [0, -5, NaN, Infinity, -Infinity];

      for (const badDuration of invalidDurations) {
        const gen = generateRandomMetcon({
          seed: 'duration-invalid-seed',
          durationMin: badDuration,
          variants: INITIAL_EXERCISE_VARIANTS,
          inventory: fullGymInventory
        });
        expect(gen.status).toBe('invalid_options');
        expect(gen.allMovements).toEqual([]);
        expect(gen.functionalMovements).toEqual([]);
        expect(gen.cardioMovement).toBeUndefined();
        expect(gen.error).toBeTruthy();
        expect(() => toMetconConfig(gen)).toThrowError(/incompleto/);
      }
    });
  });

  describe('9.7 Generazioni incomplete e guardia RoutineEditorModal', () => {
    it('preserva status missing_cardio e insufficient_candidates senza inventare movimenti o prescrizioni', () => {
      const noCardioCatalog = INITIAL_EXERCISE_VARIANTS.filter(
        v => v.category !== 'cardio' && v.primaryPattern !== 'cyclic_cardio'
      );
      const missingCardio = generateRandomMetcon({
        seed: 'incomplete-cardio',
        variants: noCardioCatalog,
        inventory: fullGymInventory,
        cardioPolicy: 'required'
      });
      expect(missingCardio.status).toBe('missing_cardio');
      expect(missingCardio.cardioMovement).toBeUndefined();
      expect(missingCardio.functionalMovements).toEqual([]);
      expect(missingCardio.allMovements).toEqual([]);
      expect(missingCardio.seed).toBe('incomplete-cardio');
      expect(missingCardio.catalogFingerprint).toMatch(/^fnv1a_[0-9a-f]{8}$/);

      const oneCardioOneFunctional = INITIAL_EXERCISE_VARIANTS.filter(
        v => v.id === 'air_bike' || v.id === 'air_squat'
      );
      const insufficient = generateRandomMetcon({
        seed: 'incomplete-func',
        variants: oneCardioOneFunctional,
        inventory: fullGymInventory
      });
      expect(insufficient.status).toBe('insufficient_candidates');
      expect(insufficient.cardioMovement).toBeUndefined();
      expect(insufficient.functionalMovements).toEqual([]);
      expect(insufficient.allMovements).toEqual([]);
      expect(insufficient.seed).toBe('incomplete-func');
      expect(insufficient.catalogFingerprint).toMatch(/^fnv1a_[0-9a-f]{8}$/);
    });

    it('in RoutineEditorModal non chiama toMetconConfig su generazione incompleta, mostra feedback e preserva il Metcon esistente', () => {
      const existingMetcon = {
        id: 'existing_mc_1',
        title: 'AMRAP Esistente Intatto',
        type: 'amrap' as const,
        durationSec: 600,
        timeCapSec: 600,
        movements: [{ name: 'Air squat', repsOrDist: '15 rip', repsNum: 15 }],
        instructions: 'Mantieni ritmo'
      };
      const baseRoutine: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        id: 'routine_guard_test',
        title: 'Routine Guardia Metcon',
        metcon: existingMetcon
      };

      const toConfigSpy = vi.spyOn(metconGenerator, 'toMetconConfig');
      const genSpy = vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue({
        id: 'incomplete_gen_1',
        title: 'Metcon incompleto (cardio assente)',
        type: 'amrap',
        durationMin: 12,
        timeCapSec: 720,
        cardioMovement: undefined,
        functionalMovements: [],
        allMovements: [],
        instructions: 'Nessun esercizio cardio compatibile nel catalogo per i filtri selezionati.',
        status: 'missing_cardio',
        seed: 'guard-test-seed',
        isSeedAutoGenerated: false,
        catalogFingerprint: 'fnv1a_00000000'
      });

      writePersistedMetconInventory(fullGymInventory);
      renderWithProviders(
        React.createElement(RoutineEditorModal, {
          routine: baseRoutine,
          isOpen: true,
          onClose: vi.fn()
        })
      );

      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ SEAL/i }));
      expect(screen.getByTestId('routine-metcon-summary')).toHaveTextContent('AMRAP Esistente Intatto');

      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Genera/i }));
      fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));

      expect(genSpy).toHaveBeenCalledTimes(1);
      expect(toConfigSpy).not.toHaveBeenCalled();
      expect(within(workspace).getByText('AMRAP Esistente Intatto')).toBeInTheDocument();
      expect(
        within(workspace).getAllByText(
          'Non è stato trovato un movimento cardio compatibile con i requisiti della generazione.'
        ).length
      ).toBeGreaterThanOrEqual(1);
    });
  });

  describe('9.8 Chiave canonica di validazione INTERVAL v2 vs invariante legacy v1 (R5.2.2-C)', () => {
    it('mantiene v1| invariato sui formati legacy ed emette chiavi v2|interval| prive di collisioni su tutte le dimensioni INTERVAL', () => {
      const legacy = generateRandomMetcon({
        seed: 'legacy-key-v1',
        variants: INITIAL_EXERCISE_VARIANTS,
        inventory: fullGymInventory,
        preferredType: 'amrap',
        durationMin: 12
      });
      const legacyKey = buildCanonicalMetconValidationKey(legacy, {
        requestedDurationMin: 12,
        expectedFormat: 'amrap',
        sourceVariants: INITIAL_EXERCISE_VARIANTS,
        hardFilterContext: { inventory: fullGymInventory, format: 'amrap' }
      });
      expect(legacyKey).not.toBeNull();
      expect(legacyKey!.startsWith('v1|')).toBe(true);

      const pools = adaptMetconCandidates(INITIAL_EXERCISE_VARIANTS);
      const getComposerCandidate = (id: string) => {
        const found = pools.allEligibleCandidates.find(c => c.variantId === id);
        if (!found) throw new Error(`Missing candidate ${id}`);
        return toIntervalComposerCandidate(found);
      };

      const bike = getComposerCandidate('air_bike');
      const squat = getComposerCandidate('air_squat');
      const pushUp = getComposerCandidate('push_up');
      const timedHoldVariant: ExerciseVariant = {
        ...INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat')!,
        id: 'timed_hold_interval_test',
        name: 'Timed Hold Interval Fixture',
        defaultUnit: 'secondi',
        primaryPattern: 'core_stability',
        metconMetadata: {
          ...INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat')!.metconMetadata!,
          allowedFormats: undefined,
          prescriptions: [{ unit: 'secondi', min: 30, max: 30 }]
        }
      };
      const variantsSubset = [
        ...INITIAL_EXERCISE_VARIANTS.filter(v =>
          ['air_bike', 'air_squat', 'push_up'].includes(v.id)
        ),
        timedHoldVariant
      ];
      const timedHoldPool = adaptMetconCandidates([timedHoldVariant]).allEligibleCandidates[0];
      const timedHold = toIntervalComposerCandidate(timedHoldPool);

      const buildIntervalSample = (
        options: MetconIntervalOptions,
        preserveInputOrder = false
      ) => {
        const usePrescriptionOnly = options.prescriptionUnitMode === 'prescription_only';
        const composed = composeIntervalSequence({
          functionalCandidates: usePrescriptionOnly ? [squat, pushUp] : [timedHold],
          cardioCandidates: usePrescriptionOnly ? undefined : [bike],
          seed: 'iv-key-sample',
          options,
          sourceVariants: variantsSubset,
          preserveInputOrder
        });
        if (!composed.ok) {
          throw new Error(`Compose error: ${composed.code} ${composed.error}`);
        }
        const stations = [...composed.intervalSequence.stations].sort(
          (a, b) => a.order - b.order
        );
        const allMovements = stations.flatMap(s => [...s.movements]);
        const cardioMov = allMovements.find(m => m.variantId === 'air_bike');
        const fnMovs = allMovements.filter(m => m.variantId !== 'air_bike');
        const candidate: IntervalGeneratedMetcon = {
          id: 'iv_key_test',
          title: 'Interval Key Test',
          type: 'interval',
          durationMin:
            composed.durationSummary.durationEvaluability === 'evaluable' &&
            composed.durationSummary.prescribedDurationSec !== null
              ? composed.durationSummary.prescribedDurationSec / 60
              : null,
          timeCapSec: options.timeCapSec ?? null,
          targetRounds: composed.intervalSequence.rounds,
          cardioMovement: cardioMov,
          functionalMovements: fnMovs,
          allMovements,
          instructions: 'Interval instructions',
          status: 'complete',
          intervalSequence: composed.intervalSequence,
          timingContract: composed.timingContract,
          intervalDurationSummary: composed.durationSummary,
          temporalFeasibility: composed.temporalFeasibility
        };
        const ctx = {
          expectedFormat: 'interval' as const,
          sourceVariants: variantsSubset,
          hardFilterContext: { inventory: fullGymInventory, format: 'interval' as const },
          intervalOptions: options,
          precomputedIntervalPlan: composed.executionPlan
        };
        return { composed, candidate, ctx };
      };

      const optA: MetconIntervalOptions = {
        repeatMode: 'per_station',
        restMode: 'after_each_station',
        restAfterByVariantId: { air_bike: 15, timed_hold_interval_test: 20 },
        stationRoundsByVariantId: { air_bike: 2, timed_hold_interval_test: 3 },
        includeFinalRest: false,
        prescriptionUnitMode: 'timed_only'
      };
      const optAReorderedMaps: MetconIntervalOptions = {
        repeatMode: 'per_station',
        restMode: 'after_each_station',
        restAfterByVariantId: { timed_hold_interval_test: 20, air_bike: 15 },
        stationRoundsByVariantId: { timed_hold_interval_test: 3, air_bike: 2 },
        includeFinalRest: false,
        prescriptionUnitMode: 'timed_only'
      };

      const baseSample = buildIntervalSample(optA);
      const reorderedMapSample = buildIntervalSample(optAReorderedMaps);

      const keyBase = buildCanonicalMetconValidationKey(baseSample.candidate, baseSample.ctx);
      const keyReordered = buildCanonicalMetconValidationKey(
        reorderedMapSample.candidate,
        reorderedMapSample.ctx
      );
      expect(keyBase).not.toBeNull();
      expect(keyBase!.startsWith('v2|interval|')).toBe(true);
      expect(keyBase).toBe(keyReordered);

      // Zero false hits across distinct configurations
      const cache = createMetconValidationCache({
        sourceVariants: variantsSubset,
        inventory: fullGymInventory
      });
      const firstCacheRes = cache.validate(baseSample.candidate, baseSample.ctx);
      expect(firstCacheRes.cacheHit).toBe(false);
      expect(firstCacheRes.result.ok).toBe(true);

      const reorderedCacheRes = cache.validate(reorderedMapSample.candidate, reorderedMapSample.ctx);
      expect(reorderedCacheRes.cacheHit).toBe(true);
      expect(reorderedCacheRes.result.ok).toBe(true);

      // Distinct configurations must produce distinct keys and cacheHit: false
      const distinctSamples = [
        buildIntervalSample({
          repeatMode: 'per_station',
          restMode: 'after_each_station',
          restAfterSec: 15,
          rounds: 2,
          includeFinalRest: false,
          prescriptionUnitMode: 'timed_only'
        }),
        buildIntervalSample({
          repeatMode: 'per_station',
          restMode: 'after_each_station',
          restAfterSec: 15,
          rounds: 2,
          includeFinalRest: true,
          prescriptionUnitMode: 'timed_only'
        }),
        buildIntervalSample({
          repeatMode: 'full_sequence',
          restMode: 'after_sequence',
          restAfterSequenceSec: 30,
          rounds: 2,
          prescriptionUnitMode: 'timed_only'
        }),
        buildIntervalSample({
          repeatMode: 'full_sequence',
          restMode: 'between_rounds',
          restBetweenRoundsSec: 45,
          rounds: 2,
          prescriptionUnitMode: 'timed_only'
        }),
        buildIntervalSample({
          repeatMode: 'full_sequence',
          restMode: 'none',
          rounds: 3,
          prescriptionUnitMode: 'timed_only',
          timeCapSec: 420
        }),
        buildIntervalSample({
          repeatMode: 'full_sequence',
          restMode: 'none',
          rounds: 3,
          prescriptionUnitMode: 'prescription_only'
        })
      ];

      const seenKeys = new Set<string>([keyBase!]);
      for (const sample of distinctSamples) {
        const k = buildCanonicalMetconValidationKey(sample.candidate, sample.ctx);
        expect(k).not.toBeNull();
        expect(k!.startsWith('v2|interval|')).toBe(true);
        expect(seenKeys.has(k!)).toBe(false);
        seenKeys.add(k!);

        const res = cache.validate(sample.candidate, sample.ctx);
        expect(res.cacheHit).toBe(false);
      }

      // Tampering precomputedIntervalPlan without changing sequence changes the cache key and fails validation
      const tamperedPlan = {
        ...baseSample.composed.executionPlan,
        steps: baseSample.composed.executionPlan.steps.map((s, idx) =>
          idx === 0 && s.kind === 'work' ? { ...s, durationSec: s.durationSec + 5 } : s
        )
      };
      const keyTampered = buildCanonicalMetconValidationKey(baseSample.candidate, {
        ...baseSample.ctx,
        precomputedIntervalPlan: tamperedPlan
      });
      expect(keyTampered).not.toBe(keyBase);
      const tamperedCacheRes = cache.validate(baseSample.candidate, {
        ...baseSample.ctx,
        precomputedIntervalPlan: tamperedPlan
      });
      expect(tamperedCacheRes.cacheHit).toBe(false);
      expect(tamperedCacheRes.result.ok).toBe(false);
    });
  });
});

// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconGeneratorModal } from '../components/MetconGeneratorModal';
import { MetconCustomizerModal } from '../components/MetconCustomizerModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import * as metconGenerator from '../utils/metconGenerator';
import type { GeneratedMetcon } from '../utils/metconGenerator';
import type { MetconMovementItem, MetconResultLog } from '../types/workout';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <TabUiStateProvider>
          <WorkoutProvider>
            <HeartRateProvider>{ui}</HeartRateProvider>
          </WorkoutProvider>
        </TabUiStateProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

function makeGeneratedMetcon(cardioMovement: MetconMovementItem): GeneratedMetcon {
  const functionalMovements: MetconMovementItem[] = [
    {
      variantId: 'air_squat',
      name: 'Air squat',
      repsOrDist: '15 rip',
      prescriptionUnit: 'ripetizioni',
      repsNum: 15
    },
    {
      variantId: 'push_up',
      name: 'Push-up a terra',
      repsOrDist: '10 rip',
      prescriptionUnit: 'ripetizioni',
      repsNum: 10
    }
  ];
  return {
    id: 'test_metcon_ui',
    title: "AMRAP 12'",
    type: 'amrap',
    durationMin: 12,
    timeCapSec: 720,
    cardioMovement,
    functionalMovements,
    allMovements: [cardioMovement, ...functionalMovements],
    instructions: 'Test strategia',
    status: 'complete'
  };
}

describe('FASE M.1.1a.3 — UI MetconGeneratorModal & Customizer prescriptionUnit', () => {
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

  it('renders calorie badge with Flame icon strictly when prescriptionUnit === "calorie"', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'air_bike',
        name: 'Air bike',
        repsOrDist: '14 calorie',
        prescriptionUnit: 'calorie',
        caloriesKcal: 14
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('14 calorie').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'calorie');
    expect(badge!.className).toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).not.toBeNull();
  });

  it('renders metri badge with Activity icon and NO Flame even if text mentions calorie', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'skierg',
        name: 'SkiErg Concept2',
        // Deliberately misleading string to verify zero string-matching heuristics
        repsOrDist: '250 calorie-equivalent',
        prescriptionUnit: 'metri',
        distanceMeters: 250
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('250 calorie-equivalent').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'metri');
    expect(badge!.className).not.toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).toBeNull();
    expect(badge!.querySelector('svg.lucide-activity')).not.toBeNull();
  });

  it('renders secondi badge with Clock icon and NO Flame', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'jump_rope_du',
        name: 'Corda / Double Under',
        repsOrDist: '45 sec',
        prescriptionUnit: 'secondi'
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('45 sec').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'secondi');
    expect(badge!.className).not.toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).toBeNull();
    expect(badge!.querySelector('svg.lucide-clock')).not.toBeNull();
  });

  it('renders ripetizioni badge with Repeat icon and NO Flame', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'jump_rope_du',
        name: 'Double Under',
        repsOrDist: '40 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 40
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('40 rip').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'ripetizioni');
    expect(badge!.className).not.toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).toBeNull();
    expect(badge!.querySelector('svg.lucide-repeat')).not.toBeNull();
  });

  it('renders legacy cardio movement without prescriptionUnit neutrally (NO Flame/calorie assumption)', () => {
    vi.spyOn(metconGenerator, 'generateRandomMetcon').mockReturnValue(
      makeGeneratedMetcon({
        variantId: 'air_bike',
        name: 'Air bike Legacy',
        repsOrDist: '15 calorie',
        caloriesKcal: 15
      })
    );

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const badge = screen.getByText('15 calorie').closest('span');
    expect(badge).not.toBeNull();
    expect(badge).toHaveAttribute('data-prescription-unit', 'legacy');
    expect(badge!.className).toContain('text-zinc-300');
    expect(badge!.className).not.toContain('from-orange-500');
    expect(badge!.querySelector('svg.lucide-flame')).toBeNull();
    expect(badge!.querySelector('svg.lucide-activity')).not.toBeNull();
  });

  it('preserves prescriptionUnit through MetconCustomizerModal edits and apply', () => {
    const onApply = vi.fn<(metcon: MetconResultLog) => void>();
    const initialMetcon: MetconResultLog = {
      title: "AMRAP 12'",
      type: 'amrap',
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      timeCapSec: 720,
      movements: [
        {
          variantId: 'skierg',
          name: 'SkiErg Concept2',
          repsOrDist: '250 metri',
          prescriptionUnit: 'metri',
          distanceMeters: 250
        },
        {
          name: 'Legacy Movement',
          repsOrDist: '12 calorie',
          caloriesKcal: 12
        }
      ]
    };

    renderWithProviders(
      <MetconCustomizerModal
        isOpen={true}
        onClose={vi.fn()}
        currentMetcon={initialMetcon}
        onApply={onApply}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Applica alla Seduta' }));

    expect(onApply).toHaveBeenCalledTimes(1);
    const applied = onApply.mock.calls[0][0];
    expect(applied.movements[0].prescriptionUnit).toBe('metri');
    expect(applied.movements[1].prescriptionUnit).toBeUndefined();
    expect('prescriptionUnit' in applied.movements[1]).toBe(false);
  });
});

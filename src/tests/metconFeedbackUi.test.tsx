// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconCustomizerModal } from '../components/MetconCustomizerModal';
import { MetconGeneratorModal } from '../components/MetconGeneratorModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import type { WorkoutRoutine } from '../types/workout';
import * as metconGeneratorModule from '../utils/metconGenerator';
import {
  formatMetconGenerationFeedback,
  type MetconGeneratorStatus
} from '../utils/metconFeedback';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';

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

function makeTestRoutine(overrides?: Partial<WorkoutRoutine>): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine_m3272_test',
    title: 'Scheda Test M.3.2.7.2',
    superSets: base.superSets.map(s => ({
      ...s,
      primary: { ...s.primary },
      secondary: { ...s.secondary }
    })),
    standaloneExercises: base.standaloneExercises ? [...base.standaloneExercises] : [],
    ...overrides
  };
}

function makeFailedGeneration(status: Exclude<MetconGeneratorStatus, 'complete'>): metconGeneratorModule.GeneratedMetcon {
  return {
    id: `failed_${status}`,
    title: 'INTERNAL_RAW_TITLE',
    type: 'amrap',
    durationMin: 10,
    timeCapSec: 600,
    functionalMovements: [],
    allMovements: [],
    instructions: 'INTERNAL_RAW_INSTRUCTIONS_DO_NOT_SHOW',
    status,
    error: 'INTERNAL_RAW_ERROR_DO_NOT_SHOW',
    reasons: ['INTERNAL_RAW_REASON_options.inventory_availableEquipment']
  };
}

const ERROR_STATUSES: Array<Exclude<MetconGeneratorStatus, 'complete'>> = [
  'inventory_unspecified',
  'inventory_invalid',
  'inventory_conflicting',
  'insufficient_candidates',
  'missing_cardio',
  'invalid_options'
];

describe('M.3.2.7.2 — Integrazione feedback centralizzato nei 3 caller UI (T3, T4, T5)', () => {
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
    document.body.style.overflow = '';
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('T3: MetconGeneratorModal rende feedback centralizzati per tutti gli stati di errore senza esporre error/reasons/instructions e con CTA solo su inventario', () => {
    for (const status of ERROR_STATUSES) {
      cleanup();
      localStorage.clear();
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(makeFailedGeneration(status));

      renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);
      const dialog = screen.getByRole('dialog', { name: /Cardio & Funzionale/i });
      const expected = formatMetconGenerationFeedback(status);

      expect(within(dialog).getByText(expected.title)).toBeInTheDocument();
      expect(within(dialog).getByText(expected.message)).toBeInTheDocument();
      expect(
        within(dialog).getByRole(expected.tone === 'error' ? 'alert' : 'status')
      ).toHaveTextContent(expected.message);

      // Nessuna esposizione di diagnostica interna
      expect(within(dialog).queryByText(/INTERNAL_RAW_ERROR/)).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/INTERNAL_RAW_REASON/)).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/INTERNAL_RAW_INSTRUCTIONS/)).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/options\.inventory/i)).not.toBeInTheDocument();

      if (expected.requiresInventoryConfiguration) {
        const cta = within(dialog).getByRole('button', { name: 'Configura inventario' });
        expect(cta.className).toContain('min-h-[44px]');
      } else {
        expect(
          within(dialog).queryByRole('button', { name: 'Configura inventario' })
        ).not.toBeInTheDocument();
      }

      genSpy.mockRestore();
    }
  });

  it('T4: RoutineEditorModal non duplica messaggi di errore Metcon in banner o toast, preserva banner verdi di successo e conserva il Metcon esistente', () => {
    const existingMetcon = {
      id: 'existing_mc_t4',
      title: 'AMRAP Protetto T4',
      type: 'amrap' as const,
      durationSec: 600,
      timeCapSec: 600,
      movements: [{ name: 'Air squat', repsOrDist: '15 ripetizioni', repsNum: 15 }],
      instructions: 'Original instructions'
    };

    for (const status of ERROR_STATUSES) {
      cleanup();
      localStorage.clear();
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(makeFailedGeneration(status));

      renderWithProviders(
        <RoutineEditorModal
          routine={makeTestRoutine({ metcon: existingMetcon })}
          isOpen={true}
          onClose={vi.fn()}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Scheda Test M\.3\.2\.7\.2/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));

      const expected = formatMetconGenerationFeedback(status);

      // Nessuna duplicazione nel banner globale né nel viewport toast
      expect(within(dialog).queryByTestId('routine-editor-banner')).not.toBeInTheDocument();
      expect(screen.getAllByText(expected.message)).toHaveLength(1);

      const inlineBlock = within(dialog).getByTestId('routine-metcon-feedback');
      expect(inlineBlock).toHaveAttribute('data-feedback-tone', expected.tone);
      expect(within(inlineBlock).getByText(expected.title)).toBeInTheDocument();
      expect(within(inlineBlock).getByText(expected.message)).toBeInTheDocument();
      expect(
        within(inlineBlock).getByRole(expected.tone === 'error' ? 'alert' : 'status')
      ).toHaveTextContent(expected.message);

      if (expected.requiresInventoryConfiguration) {
        const cta = within(inlineBlock).getByRole('button', { name: 'Configura inventario' });
        expect(cta.className).toContain('min-h-[44px]');
      } else {
        expect(
          within(inlineBlock).queryByRole('button', { name: 'Configura inventario' })
        ).not.toBeInTheDocument();
      }

      // Stato sottostante preservato e nessuna diagnostica grezza
      expect(within(dialog).getByDisplayValue('AMRAP Protetto T4')).toBeInTheDocument();
      expect(within(dialog).queryByText(/INTERNAL_RAW_/)).not.toBeInTheDocument();

      genSpy.mockRestore();
    }

    // Verifica preservazione dei banner di successo esistenti e pulizia dello stale banner su successivo fallimento
    cleanup();
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
    renderWithProviders(
      <RoutineEditorModal
        routine={makeTestRoutine({ metcon: undefined })}
        isOpen={true}
        onClose={vi.fn()}
      />
    );
    const dialog = screen.getByRole('dialog', { name: /Scheda Test M\.3\.2\.7\.2/i });

    // 1. Aggiungi Coppia Super Serie -> banner verde success
    fireEvent.click(within(dialog).getByRole('button', { name: /Aggiungi Coppia Super Serie/i }));
    const pairSuccessBanner = within(dialog).getByTestId('routine-editor-banner');
    expect(pairSuccessBanner).toHaveAttribute('data-banner-tone', 'success');
    expect(pairSuccessBanner.className).toContain('emerald');
    expect(pairSuccessBanner).toHaveTextContent(/Nuova Super Serie/i);

    // 2. Carica WOD CrossFit/SEAL -> banner verde success
    fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ SEAL/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Carica' }));
    const wodSuccessBanner = within(dialog).getByTestId('routine-editor-banner');
    expect(wodSuccessBanner).toHaveAttribute('data-banner-tone', 'success');
    expect(wodSuccessBanner.className).toContain('emerald');
    expect(wodSuccessBanner).toHaveTextContent(/Caricato WOD/i);

    // 3. Genera Metcon (9-15') valido -> banner verde success
    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
    const genSuccessBanner = within(dialog).getByTestId('routine-editor-banner');
    expect(genSuccessBanner).toHaveAttribute('data-banner-tone', 'success');
    expect(genSuccessBanner.className).toContain('emerald');
    expect(genSuccessBanner).toHaveTextContent(/Nuovo Metcon casuale:/i);

    // 4. Successivo errore Metcon -> rimuove lo stale success banner e mostra solo routine-metcon-feedback
    const failSpy = vi
      .spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValue(makeFailedGeneration('missing_cardio'));
    fireEvent.click(within(dialog).getByRole('button', { name: /Genera Metcon \(9-15'\)/i }));
    expect(within(dialog).queryByTestId('routine-editor-banner')).not.toBeInTheDocument();
    expect(within(dialog).getByTestId('routine-metcon-feedback')).toBeInTheDocument();
    failSpy.mockRestore();
  });

  it('T5: MetconCustomizerModal usa messaggi distinti per stato, CTA solo su inventario, nessuna diagnostica interna e preserva WOD/modifiche su errore', () => {
    for (const status of ERROR_STATUSES) {
      cleanup();
      localStorage.clear();
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(makeFailedGeneration(status));

      renderWithProviders(
        <MetconCustomizerModal isOpen={true} onClose={vi.fn()} onApply={vi.fn()} />
      );

      const dialog = screen.getByRole('dialog', { name: /Crea o Modifica Metcon/i });
      const titleInput = within(dialog).getByDisplayValue("AMRAP 10' Funzionale");
      fireEvent.change(titleInput, { target: { value: 'WOD Manuale Preservato' } });

      fireEvent.click(within(dialog).getByRole('button', { name: /Genera Casuale/i }));

      const expected = formatMetconGenerationFeedback(status);
      const feedbackBox = within(dialog).getByTestId('customizer-metcon-feedback');
      expect(feedbackBox).toHaveAttribute('data-feedback-tone', expected.tone);
      expect(within(feedbackBox).getByText(expected.title)).toBeInTheDocument();
      expect(
        within(dialog).getByRole(expected.tone === 'error' ? 'alert' : 'status')
      ).toHaveTextContent(expected.message);

      if (expected.requiresInventoryConfiguration) {
        const cta = within(feedbackBox).getByRole('button', { name: 'Configura inventario' });
        expect(cta.className).toContain('min-h-[44px]');
      } else {
        expect(
          within(feedbackBox).queryByRole('button', { name: 'Configura inventario' })
        ).not.toBeInTheDocument();
      }

      // WOD modificato manualmente preservato e nessuna diagnostica esposta
      expect(within(dialog).getByDisplayValue('WOD Manuale Preservato')).toBeInTheDocument();
      expect(within(dialog).queryByText(/INTERNAL_RAW_/)).not.toBeInTheDocument();

      genSpy.mockRestore();
    }
  });
});

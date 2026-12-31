// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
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

function makeFailedGeneration(
  status: Exclude<MetconGeneratorStatus, 'complete'>
): metconGeneratorModule.GeneratedMetcon {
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

describe('M.3.2.7.2 — Integrazione feedback centralizzato nel METCON Workspace e RoutineEditorModal (T3, T4, T5)', () => {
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

  it('T3: MetconWorkspaceModal (Genera) rende feedback centralizzati per tutti gli stati di errore senza esporre error/reasons/instructions e con CTA solo su inventario', () => {
    for (const status of ERROR_STATUSES) {
      cleanup();
      localStorage.clear();
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(makeFailedGeneration(status));

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          onClose={vi.fn()}
          contextMode="standalone"
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Metcon & WOD/i });
      fireEvent.click(within(dialog).getByRole('button', { name: /^Genera proposta$/i }));

      const expected = formatMetconGenerationFeedback(status);
      const feedbackBox = within(dialog).getByTestId('workspace-generation-error');
      expect(feedbackBox).toHaveAttribute('data-feedback-tone', expected.tone);
      expect(feedbackBox).toHaveAttribute(
        'role',
        expected.tone === 'error' ? 'alert' : 'status'
      );
      expect(within(feedbackBox).getByText(expected.title)).toBeInTheDocument();
      expect(within(feedbackBox).getByText(expected.message)).toBeInTheDocument();

      // Nessuna esposizione di diagnostica interna
      expect(within(dialog).queryByText(/INTERNAL_RAW_ERROR/)).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/INTERNAL_RAW_REASON/)).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/INTERNAL_RAW_INSTRUCTIONS/)).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/options\.inventory/i)).not.toBeInTheDocument();

      if (expected.requiresInventoryConfiguration) {
        const cta = within(feedbackBox).getByRole('button', { name: 'Configura inventario' });
        expect(cta.className).toContain('min-h-[44px]');
      } else {
        expect(
          within(feedbackBox).queryByRole('button', { name: 'Configura inventario' })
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
      fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ WOD/i }));
      fireEvent.click(within(dialog).getByTestId('routine-edit-metcon-workspace'));

      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Genera/i }));
      fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));

      const expected = formatMetconGenerationFeedback(status);

      // Nessuna duplicazione nel banner globale né nel viewport toast
      expect(within(dialog).queryByTestId('routine-editor-banner')).not.toBeInTheDocument();
      expect(screen.getAllByText(expected.message)).toHaveLength(1);

      const inlineBlock = within(workspace).getByTestId('workspace-generation-error');
      expect(inlineBlock).toHaveAttribute('data-feedback-tone', expected.tone);
      expect(inlineBlock).toHaveAttribute(
        'role',
        expected.tone === 'error' ? 'alert' : 'status'
      );
      expect(within(inlineBlock).getByText(expected.title)).toBeInTheDocument();
      expect(within(inlineBlock).getByText(expected.message)).toBeInTheDocument();

      if (expected.requiresInventoryConfiguration) {
        const cta = within(inlineBlock).getByRole('button', { name: 'Configura inventario' });
        expect(cta.className).toContain('min-h-[44px]');
      } else {
        expect(
          within(inlineBlock).queryByRole('button', { name: 'Configura inventario' })
        ).not.toBeInTheDocument();
      }

      // Stato sottostante preservato e nessuna diagnostica grezza
      expect(within(workspace).getByText('AMRAP Protetto T4')).toBeInTheDocument();
      expect(within(workspace).queryByText(/INTERNAL_RAW_/)).not.toBeInTheDocument();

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

    // 2. Carica WOD dal Catalogo WOD nel Workspace -> applica e verifica summary in RoutineEditorModal
    fireEvent.click(within(dialog).getByRole('button', { name: /Metcon \/ WOD/i }));
    fireEvent.click(within(dialog).getByTestId('routine-open-metcon-workspace'));
    let workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
    fireEvent.click(within(workspace).getByRole('tab', { name: /Catalogo WOD/i }));
    fireEvent.click(within(workspace).getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(within(workspace).getByRole('button', { name: /Usa questo WOD/i }));
    fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));
    expect(within(dialog).getByTestId('routine-metcon-summary')).toHaveTextContent(/Fran/i);

    // 3. Genera Metcon valido nel Workspace -> applica alla scheda
    fireEvent.click(within(dialog).getByTestId('routine-edit-metcon-workspace'));
    workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
    fireEvent.click(within(workspace).getByRole('tab', { name: /Genera/i }));
    fireEvent.click(within(workspace).getByRole('button', { name: /Genera proposta/i }));
    expect(within(workspace).getByTestId('workspace-proposal-card')).toBeInTheDocument();

    // 4. Successivo errore Metcon -> mostrato solo in workspace-generation-error senza duplicazione nel banner di RoutineEditorModal
    const failSpy = vi
      .spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValue(makeFailedGeneration('missing_cardio'));
    fireEvent.click(within(workspace).getByRole('button', { name: /Rigenera proposta/i }));
    const missingCardioMsg = formatMetconGenerationFeedback('missing_cardio').message;
    expect(screen.getAllByText(missingCardioMsg)).toHaveLength(1);
    expect(within(dialog).queryByText(missingCardioMsg)).not.toBeInTheDocument();
    expect(within(workspace).getByTestId('workspace-generation-error')).toBeInTheDocument();
    failSpy.mockRestore();
  });

  it('T5: MetconWorkspaceModal preserva la bozza manuale di Crea / Modifica su errore in Genera e non espone diagnostica interna', () => {
    for (const status of ERROR_STATUSES) {
      cleanup();
      localStorage.clear();
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      const genSpy = vi
        .spyOn(metconGeneratorModule, 'generateRandomMetcon')
        .mockReturnValue(makeFailedGeneration(status));

      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          onClose={vi.fn()}
          contextMode="standalone"
          initialTab="edit"
          existingMetcon={{
            title: 'AMRAP Iniziale',
            type: 'amrap',
            timeCapSec: 600,
            elapsedTimeSec: 0,
            roundsCompleted: 0,
            partialReps: 0,
            sensations: '',
            instructions: '',
            movements: [{ name: 'Air squat', repsOrDist: '15 rip', repsNum: 15 }]
          }}
        />
      );

      const dialog = screen.getByRole('dialog', { name: /Metcon & WOD/i });
      const titleInput = within(dialog).getByLabelText('Titolo Metcon');
      fireEvent.change(titleInput, { target: { value: 'WOD Manuale Preservato' } });

      fireEvent.click(within(dialog).getByRole('tab', { name: /Genera/i }));
      fireEvent.click(within(dialog).getByRole('button', { name: /Genera proposta/i }));

      const expected = formatMetconGenerationFeedback(status);
      const feedbackBox = within(dialog).getByTestId('workspace-generation-error');
      expect(feedbackBox).toHaveAttribute('data-feedback-tone', expected.tone);
      expect(within(feedbackBox).getByText(expected.title)).toBeInTheDocument();
      expect(within(feedbackBox).getByText(expected.message)).toBeInTheDocument();

      if (expected.requiresInventoryConfiguration) {
        const cta = within(feedbackBox).getByRole('button', { name: 'Configura inventario' });
        expect(cta.className).toContain('min-h-[44px]');
      } else {
        expect(
          within(feedbackBox).queryByRole('button', { name: 'Configura inventario' })
        ).not.toBeInTheDocument();
      }

      // La bozza modificata manualmente resta intatta in Crea / Modifica senza diagnostica esposta
      expect(within(dialog).queryByText(/INTERNAL_RAW_/)).not.toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(within(dialog).getByDisplayValue('WOD Manuale Preservato')).toBeInTheDocument();

      genSpy.mockRestore();
    }
  });
});

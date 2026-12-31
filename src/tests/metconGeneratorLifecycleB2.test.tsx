// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import type { MetconResultLog } from '../types/workout';
import type { GeneratedMetcon } from '../utils/metconGenerator';
import * as metconGeneratorModule from '../utils/metconGenerator';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { METCON_STALE_OPTIONS_MESSAGE } from '../utils/metconUiOptions';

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

function makeCompleteProposal(overrides?: Partial<GeneratedMetcon>): GeneratedMetcon {
  return {
    id: 'b2_prop_1',
    title: 'Proposta B2 Uno',
    type: 'amrap',
    durationMin: 12,
    timeCapSec: 720,
    functionalMovements: [
      {
        name: 'Push-up a terra',
        repsOrDist: '10 ripetizioni',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10
      }
    ],
    allMovements: [
      {
        name: 'Push-up a terra',
        repsOrDist: '10 ripetizioni',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10
      }
    ],
    instructions: 'Mantieni ritmo costante.',
    status: 'complete',
    ...overrides
  };
}

function makeFailedProposal(
  status: GeneratedMetcon['status'] = 'insufficient_candidates'
): GeneratedMetcon {
  return {
    id: `b2_fail_${status}`,
    title: 'Fallito',
    type: 'amrap',
    durationMin: 0,
    timeCapSec: 0,
    functionalMovements: [],
    allMovements: [],
    instructions: '',
    status,
    error: 'Errore di generazione simulato.'
  };
}

const ContextMutator: React.FC<{
  onReady: (api: {
    setPlayedVolleyballFriday: (v: boolean) => void;
    resetMetconInventory: () => void;
  }) => void;
}> = ({ onReady }) => {
  const { setPlayedVolleyballFriday, resetMetconInventory } = useWorkout();
  React.useEffect(() => {
    onReady({ setPlayedVolleyballFriday, resetMetconInventory });
  }, [onReady, setPlayedVolleyballFriday, resetMetconInventory]);
  return null;
};

describe('FASE M.4.3.3.7-B2 (migrated UX-2F) — MetconWorkspaceModal Proposal Lifecycle', () => {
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

  it('1-5. snapshot e D3: mount non auto-genera, generazione esplicita, cambio singola/multipla opzione mostra D3 role="note", rigenerazione nasconde D3', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const spy = vi
      .spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockImplementationOnce(() =>
        makeCompleteProposal({
          id: 'p1',
          title: 'Proposta Mount B2',
          profileId: 'aerobic_endurance',
          profileSource: 'standalone_default'
        })
      )
      .mockImplementationOnce(() =>
        makeCompleteProposal({
          id: 'p2',
          title: 'Proposta Reroll B2',
          durationMin: 12,
          timeCapSec: 720,
          type: 'emom',
          profileId: 'power_sprint',
          profileSource: 'explicit_user'
        })
      );

    renderWithProviders(<MetconWorkspaceModal isOpen={true} onClose={vi.fn()} />);

    // Mount: nessuna auto-generazione, nessun D3
    expect(spy).not.toHaveBeenCalled();
    expect(screen.getByTestId('workspace-empty-proposal')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-stale-options-notice')).not.toBeInTheDocument();

    // Generazione esplicita
    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Proposta Mount B2')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-stale-options-notice')).not.toBeInTheDocument();
    expect(spy.mock.calls[0][0]).toMatchObject({
      mode: 'standalone',
      durationMin: undefined,
      functionalCount: undefined,
      preferredType: 'random',
      bodyweightOnly: false
    });

    // Modifica di una singola opzione -> D3 compare con role="note"
    fireEvent.click(screen.getByRole('button', { name: '12 min' }));
    const notice = screen.getByTestId('workspace-stale-options-notice');
    expect(notice).toHaveAttribute('role', 'note');
    expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);

    // Ripristina filtro -> D3 scompare
    fireEvent.click(screen.getByRole('button', { name: 'Qualsiasi' }));
    expect(screen.queryByTestId('workspace-stale-options-notice')).not.toBeInTheDocument();

    // Modifica di più opzioni (durata, formato, opzioni avanzate) -> D3 compare
    fireEvent.click(screen.getByRole('button', { name: '12 min' }));
    fireEvent.click(screen.getByRole('button', { name: 'EMOM' }));
    fireEvent.click(screen.getByRole('button', { name: /Opzioni avanzate/i }));
    fireEvent.change(screen.getByLabelText('Obiettivo di condizionamento'), {
      target: { value: 'power_sprint' }
    });
    expect(screen.getByTestId('workspace-stale-options-notice')).toBeInTheDocument();

    // Nuova generazione riuscita -> aggiorna proposta + snapshot e nasconde D3
    fireEvent.click(screen.getByRole('button', { name: /Rigenera proposta/i }));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][0]).toMatchObject({
      durationMin: 12,
      preferredType: 'emom',
      profileId: 'power_sprint'
    });
    expect(screen.getByText('Proposta Reroll B2')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-stale-options-notice')).not.toBeInTheDocument();
  });

  it('6. mostra D3 anche quando extractMetconUiDiagnostics restituisce null (diagnostiche assenti)', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValue(
      makeCompleteProposal({
        id: 'p_no_diag',
        title: 'Proposta Senza Diagnostiche',
        profileId: undefined,
        profileSource: undefined,
        protocolCoherence: undefined,
        temporalFeasibility: undefined,
        fallbackDiagnostics: undefined,
        selectionDiagnostics: undefined,
        reasons: undefined
      })
    );

    renderWithProviders(<MetconWorkspaceModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));

    expect(screen.getByText('Proposta Senza Diagnostiche')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-generation-diagnostics')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '10 min' }));

    const notice = screen.getByTestId('workspace-stale-options-notice');
    expect(notice).toHaveAttribute('role', 'note');
    expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
  });

  it('7. generazione fallita con proposta precedente: conserva proposta, snapshot, diagnostiche e mantiene D3 se i filtri divergono', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'p_ok',
          title: 'Proposta Valida Protetta',
          profileId: 'aerobic_endurance',
          profileSource: 'standalone_default'
        })
      )
      .mockReturnValueOnce(makeFailedProposal('insufficient_candidates'));

    renderWithProviders(<MetconWorkspaceModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));

    expect(screen.getByText('Proposta Valida Protetta')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-profile-source')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '15 min' }));
    expect(screen.getByTestId('workspace-stale-options-notice')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Rigenera proposta/i }));

    // Proposta precedente, diagnostiche e D3 restano intatti + avviso errore non distruttivo
    expect(screen.getByText('Proposta Valida Protetta')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-profile-source')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-stale-options-notice')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-generation-error')).toBeInTheDocument();

    // Passando a Crea / Modifica la proposta conservata e D3 restano intatti
    fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));
    expect(screen.getByTestId('workspace-editor-title')).toHaveValue('Proposta Valida Protetta');
    expect(screen.getByTestId('workspace-editor-stale-options-notice')).toBeInTheDocument();
  });

  it('8. inventario non configurato: nessun snapshot fittizio, nessun D3 e azioni footer disabilitate', () => {
    const onStartStandaloneSession = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={vi.fn()}
        contextMode="standalone"
        onStartStandaloneSession={onStartStandaloneSession}
      />
    );

    expect(screen.getByTestId('workspace-inventory-block')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-stale-options-notice')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '12 min' }));

    expect(screen.queryByTestId('workspace-stale-options-notice')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Genera proposta/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Avvia sessione/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Salva in scheda/i })).toBeDisabled();
    expect(onStartStandaloneSession).not.toHaveBeenCalled();
  });

  it('9-13. cambio contesto pallavolo marca D3 senza auto-rigenerare e supporto cleanup pulito', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    let ctxApi: {
      setPlayedVolleyballFriday: (v: boolean) => void;
    } | null = null;

    const spy = vi
      .spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockImplementation(opts =>
        makeCompleteProposal({
          id: `gen_${opts?.durationMin ?? 'rnd'}`,
          title: `Dur:${opts?.durationMin ?? 'rnd'} Tipo:${opts?.preferredType ?? 'rnd'}`
        })
      );

    const { unmount } = renderWithProviders(
      <>
        <ContextMutator
          onReady={api => {
            ctxApi = api;
          }}
        />
        <MetconWorkspaceModal isOpen={true} onClose={vi.fn()} />
      </>
    );

    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('workspace-stale-options-notice')).not.toBeInTheDocument();

    // Cambio playedVolleyballFriday -> mostra notice pallavolo e D3 senza auto-rigenerare
    act(() => {
      ctxApi!.setPlayedVolleyballFriday(true);
    });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('workspace-volleyball-notice')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-stale-options-notice')).toBeInTheDocument();

    // Rigenerazione esplicita aggiorna proposta e riallinea D3
    fireEvent.click(screen.getByRole('button', { name: '10 min' }));
    fireEvent.click(screen.getByRole('button', { name: /Rigenera proposta/i }));
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][0]).toMatchObject({ durationMin: 10 });
    expect(screen.getByText('Dur:10 Tipo:random')).toBeInTheDocument();
    expect(screen.queryByTestId('workspace-stale-options-notice')).not.toBeInTheDocument();

    unmount();
  });

  it('14-16. trasferimento bozza a Crea/Modifica conserva diagnostiche e D3; output sessione privo di proprietà transitorie', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const onStartStandalone = vi.fn<(metcon: MetconResultLog, title?: string) => void>();

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValueOnce(
      makeCompleteProposal({
        id: 'p_payload',
        title: 'Proposta Payload B2',
        profileId: 'aerobic_endurance',
        profileSource: 'explicit_user'
      })
    );

    const { unmount } = renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={vi.fn()}
        contextMode="standalone"
        onStartStandaloneSession={onStartStandalone}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));

    // Modifica filtri senza rigenerare per divergere snapshot vs opzioni correnti
    fireEvent.click(screen.getByRole('button', { name: '12 min' }));
    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    fireEvent.click(screen.getByRole('button', { name: /Opzioni avanzate/i }));
    fireEvent.change(screen.getByLabelText('Obiettivo di condizionamento'), {
      target: { value: 'power_sprint' }
    });

    // Passa a Crea / Modifica: diagnostiche + D3 conservati sulla bozza
    fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));
    expect(screen.getByTestId('workspace-editor-profile-source')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-editor-stale-options-notice')).toBeInTheDocument();

    // Avvio sessione produce MetconResultLog pulito senza campi transitori UI
    fireEvent.click(screen.getByRole('button', { name: /Avvia sessione/i }));
    expect(onStartStandalone).toHaveBeenCalledTimes(1);
    const metconLog = onStartStandalone.mock.calls[0][0];
    expect(metconLog.title).toBe('Proposta Payload B2');
    expect('diagnostics' in (metconLog as unknown as Record<string, unknown>)).toBe(false);
    expect(
      'generationOptionsSnapshot' in (metconLog as unknown as Record<string, unknown>)
    ).toBe(false);

    // Caso 16: diagnostics null gestito correttamente anche nell editor
    unmount();
    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValueOnce(
      makeCompleteProposal({
        id: 'p_payload_null',
        title: 'Proposta Payload Senza Diag',
        profileId: undefined,
        profileSource: undefined,
        protocolCoherence: undefined,
        temporalFeasibility: undefined,
        fallbackDiagnostics: undefined,
        selectionDiagnostics: undefined,
        reasons: undefined
      })
    );

    renderWithProviders(<MetconWorkspaceModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
    fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));
    expect(
      screen.queryByTestId('workspace-editor-generation-diagnostics')
    ).not.toBeInTheDocument();
  });

  it('resetta il pannello dettagli del banner quando una nuova generazione sostituisce la proposta (proposalRevision)', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'rev_1',
          title: 'Proposta Rev 1',
          profileId: 'aerobic_endurance',
          profileSource: 'explicit_user',
          reasons: ['Nota rev 1.']
        })
      )
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'rev_2',
          title: 'Proposta Rev 2',
          profileId: 'aerobic_endurance',
          profileSource: 'explicit_user',
          reasons: ['Nota rev 2.']
        })
      );

    renderWithProviders(<MetconWorkspaceModal isOpen={true} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));

    const toggle1 = screen.getByTestId('workspace-diagnostics-details-toggle');
    fireEvent.click(toggle1);
    expect(toggle1).toHaveAttribute('aria-expanded', 'true');

    // Cambio filtro (non cambia proposalRevision): pannello resta aperto
    fireEvent.click(screen.getByRole('button', { name: '12 min' }));
    expect(
      screen.getByTestId('workspace-diagnostics-details-toggle')
    ).toHaveAttribute('aria-expanded', 'true');

    // Nuova generazione riuscita (incrementa proposalRevision): pannello si richiude
    fireEvent.click(screen.getByRole('button', { name: /Rigenera proposta/i }));
    expect(screen.getByText('Proposta Rev 2')).toBeInTheDocument();
    expect(
      screen.getByTestId('workspace-diagnostics-details-toggle')
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it('B2-R2: reset inventario blocca generazione e marca proposta stale senza inventare fallback', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    let ctxApi: {
      setPlayedVolleyballFriday: (v: boolean) => void;
      resetMetconInventory: () => void;
    } | null = null;

    const spy = vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValueOnce(
      makeCompleteProposal({
        id: 'p_inv_init',
        title: 'Proposta Prima di Reset Inventario',
        profileId: 'aerobic_endurance',
        profileSource: 'standalone_default'
      })
    );

    renderWithProviders(
      <>
        <ContextMutator
          onReady={api => {
            ctxApi = api;
          }}
        />
        <MetconWorkspaceModal isOpen={true} onClose={vi.fn()} />
      </>
    );

    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Proposta Prima di Reset Inventario')).toBeInTheDocument();

    act(() => {
      ctxApi!.resetMetconInventory();
    });

    expect(screen.getByTestId('workspace-inventory-block')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Configura inventario/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Rigenera proposta/i })).toBeDisabled();
    expect(screen.getByTestId('workspace-stale-options-notice')).toBeInTheDocument();
  });

  it('B2-R2: chiusura (isOpen=false) e riapertura (isOpen=true) resetta pulitamente il ciclo del workspace', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'p_open_init',
          title: 'Proposta Ciclo 1',
          profileId: 'aerobic_endurance',
          profileSource: 'standalone_default'
        })
      )
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'p_open_2',
          title: 'Proposta Ciclo 2',
          profileId: 'power_sprint',
          profileSource: 'explicit_user'
        })
      );

    const buildTree = (isOpen: boolean) => (
      <ThemeProvider>
        <ToastProvider>
          <TabUiStateProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <MetconWorkspaceModal isOpen={isOpen} onClose={vi.fn()} />
              </HeartRateProvider>
            </WorkoutProvider>
          </TabUiStateProvider>
        </ToastProvider>
      </ThemeProvider>
    );

    const { rerender } = render(buildTree(true));
    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
    expect(screen.getByText('Proposta Ciclo 1')).toBeInTheDocument();

    rerender(buildTree(false));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(buildTree(true));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-empty-proposal')).toBeInTheDocument();
    expect(screen.queryByText('Proposta Ciclo 1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Genera proposta/i }));
    expect(screen.getByText('Proposta Ciclo 2')).toBeInTheDocument();
  });
});

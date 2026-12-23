// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MetconGeneratorModal,
  type MetconGeneratorCustomizePayload
} from '../components/MetconGeneratorModal';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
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
        prescriptionUnit: 'ripetizioni'
      }
    ],
    allMovements: [
      {
        name: 'Push-up a terra',
        repsOrDist: '10 ripetizioni',
        prescriptionUnit: 'ripetizioni'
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

describe('FASE M.4.3.3.7-B2 — MetconGeneratorModal Proposal Lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1-5. snapshot e D3: mount coerente, cambio singola/multipla opzione mostra D3 role="note" (mai role="status"), nuova generazione riuscita nasconde D3', () => {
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

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    // 1. Mount: proposta e snapshot iniziali coerenti, nessun D3
    expect(screen.getByText('Proposta Mount B2')).toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({
      mode: 'standalone',
      durationMin: undefined,
      functionalCount: undefined,
      preferredType: 'random',
      bodyweightOnly: false
    });

    // Apri filtri
    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));

    // 2. Modifica di una singola opzione -> D3 compare
    fireEvent.click(screen.getByRole('button', { name: "12'" }));
    const notice = screen.getByTestId('generator-stale-options-notice');
    expect(notice).toHaveAttribute('role', 'note');
    expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    // Ripristina filtro -> D3 scompare
    fireEvent.click(screen.getByRole('button', { name: /Qualsiasi$/i }));
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();

    // 3. Modifica di più opzioni -> D3 compare
    fireEvent.click(screen.getByRole('button', { name: "12'" }));
    fireEvent.click(screen.getByRole('button', { name: 'EMOM' }));
    fireEvent.change(screen.getByLabelText('Profilo di condizionamento'), {
      target: { value: 'power_sprint' }
    });
    expect(screen.getByTestId('generator-stale-options-notice')).toBeInTheDocument();

    // 5. Nuova generazione riuscita -> aggiorna proposta + snapshot e nasconde D3
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(120);
    });

    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][0]).toMatchObject({
      durationMin: 12,
      preferredType: 'emom',
      profileId: 'power_sprint'
    });
    expect(screen.getByText('Proposta Reroll B2')).toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();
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

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    expect(screen.getByText('Proposta Senza Diagnostiche')).toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-generation-diagnostics')
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: "10'" }));

    const notice = screen.getByTestId('generator-stale-options-notice');
    expect(notice).toHaveAttribute('role', 'note');
    expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('7. generazione fallita con proposta precedente: conserva proposta, snapshot, diagnostiche e mantiene D3 se i filtri divergono', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const onCustomize = vi.fn<
      (metcon: unknown, payload?: MetconGeneratorCustomizePayload) => void
    >();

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

    renderWithProviders(
      <MetconGeneratorModal
        isOpen={true}
        onClose={vi.fn()}
        onCustomize={onCustomize}
      />
    );

    expect(screen.getByText('Proposta Valida Protetta')).toBeInTheDocument();
    expect(screen.getByTestId('generator-profile-source')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: "15'" }));
    expect(screen.getByTestId('generator-stale-options-notice')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(120);
    });

    // Proposta precedente, diagnostiche e D3 restano intatti + avviso errore non distruttivo
    expect(screen.getByText('Proposta Valida Protetta')).toBeInTheDocument();
    expect(screen.getByTestId('generator-profile-source')).toBeInTheDocument();
    expect(screen.getByTestId('generator-stale-options-notice')).toBeInTheDocument();
    expect(screen.getByTestId('generator-generation-error')).toBeInTheDocument();

    // Verifica che il payload onCustomize conservi ancora lo snapshot originario ('random') e non '15'
    fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
    expect(onCustomize).toHaveBeenCalledTimes(1);
    const payload = onCustomize.mock.calls[0][1]!;
    expect(payload.generationOptionsSnapshot.durationFilter).toBe('random');
    expect(payload.currentGenerationOptions.durationFilter).toBe(15);
  });

  it('8. inventario non configurato: nessun snapshot fittizio, nessun D3 e onCustomize non attivo', () => {
    const onCustomize = vi.fn();
    renderWithProviders(
      <MetconGeneratorModal
        isOpen={true}
        onClose={vi.fn()}
        onCustomize={onCustomize}
      />
    );

    expect(screen.getByText('Circuito non generabile')).toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: "12'" }));

    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeDisabled();
    expect(onCustomize).not.toHaveBeenCalled();
  });

  it('9-13. race condition: cambio filtri durante i 120ms usa ultimi input, auto-regen cancella timer pendente e non viene sovrascritta, cleanup cancella timer', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    let ctxApi: {
      setPlayedVolleyballFriday: (v: boolean) => void;
    } | null = null;

    let callCounter = 0;
    const spy = vi
      .spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockImplementation(opts => {
        callCounter += 1;
        return makeCompleteProposal({
          id: `gen_${opts?.durationMin ?? 'rnd'}_${opts?.preferredType ?? 'rnd'}_${callCounter}`,
          title: `Dur:${opts?.durationMin ?? 'rnd'} Tipo:${opts?.preferredType ?? 'rnd'}`
        });
      });

    const { unmount } = renderWithProviders(
      <>
        <ContextMutator
          onReady={api => {
            ctxApi = api;
          }}
        />
        <MetconGeneratorModal isOpen={true} onClose={vi.fn()} />
      </>
    );

    expect(spy).toHaveBeenCalledTimes(1);

    // 12. Modifiche rapide dei filtri durante il timer da 120ms: deve usare l'ultimo stato valido
    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));

    // I pulsanti bodyweight sono disabilitati durante isRolling
    expect(
      screen.getByRole('button', { name: /Solo Corpo libero/i })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /Qualsiasi \(Pesi \+ Ergometri\)/i })
    ).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: "14'" }));
    fireEvent.click(screen.getByRole('button', { name: 'For Time' }));

    act(() => {
      vi.advanceTimersByTime(120);
    });

    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][0]).toMatchObject({
      durationMin: 14,
      preferredType: 'for_time'
    });
    expect(screen.getByText('Dur:14 Tipo:for_time')).toBeInTheDocument();

    // 9-10-13. Nuovo reroll pendente + auto-regen concurrente (playedVolleyballFriday):
    // il vecchio timer viene cancellato e non può sovrascrivere la proposta auto-rigenerata
    spy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(spy).toHaveBeenCalledTimes(0);

    // Cambio durata prima dell'auto-regen e cambio playedVolleyballFriday
    fireEvent.click(screen.getByRole('button', { name: "10'" }));
    act(() => {
      ctxApi!.setPlayedVolleyballFriday(true);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({
      durationMin: 10,
      preferredType: 'for_time'
    });
    expect(screen.getByText('Dur:10 Tipo:for_time')).toBeInTheDocument();

    // Avanzando oltre i 120ms il vecchio timer NON deve scattare né sovrascrivere
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Dur:10 Tipo:for_time')).toBeInTheDocument();

    // 11. Cleanup del componente: timer pendente cancellato senza errori né chiamate tardive
    spy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    unmount();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('14-16. onCustomize prepara payload tipizzato in memoria con diagnostics, generationOptionsSnapshot e currentGenerationOptions distinti (incluso caso diagnostics null)', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const onCustomize = vi.fn<
      (metcon: unknown, payload?: MetconGeneratorCustomizePayload) => void
    >();

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValueOnce(
      makeCompleteProposal({
        id: 'p_payload',
        title: 'Proposta Payload B2',
        profileId: 'aerobic_endurance',
        profileSource: 'explicit_user'
      })
    );

    const { unmount } = renderWithProviders(
      <MetconGeneratorModal
        isOpen={true}
        onClose={vi.fn()}
        onCustomize={onCustomize}
      />
    );

    // Modifica filtri senza rigenerare per divergere snapshot generazione vs opzioni correnti
    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: "12'" }));
    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    fireEvent.change(screen.getByLabelText('Profilo di condizionamento'), {
      target: { value: 'power_sprint' }
    });

    fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
    expect(onCustomize).toHaveBeenCalledTimes(1);

    const [metconLog, payload] = onCustomize.mock.calls[0];
    expect(metconLog).toBeDefined();
    expect('diagnostics' in (metconLog as Record<string, unknown>)).toBe(false);
    expect('generationOptionsSnapshot' in (metconLog as Record<string, unknown>)).toBe(
      false
    );

    expect(payload).toBeDefined();
    expect(payload!.metconLog).toBe(metconLog);
    expect(payload!.diagnostics).not.toBeNull();
    expect(payload!.diagnostics?.profileId).toBe('aerobic_endurance');
    expect(payload!.generationOptionsSnapshot).toEqual({
      profileId: undefined,
      intensity: undefined,
      userLevel: 'intermediate',
      durationFilter: 'random',
      functionalCountFilter: 'random',
      typeFilter: 'random',
      bodyweightOnlyFilter: false
    });
    expect(payload!.currentGenerationOptions).toEqual({
      profileId: 'power_sprint',
      intensity: undefined,
      userLevel: 'intermediate',
      durationFilter: 12,
      functionalCountFilter: 'random',
      typeFilter: 'amrap',
      bodyweightOnlyFilter: false
    });

    // Caso 16: diagnostics null gestito correttamente
    unmount();
    onCustomize.mockClear();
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

    renderWithProviders(
      <MetconGeneratorModal
        isOpen={true}
        onClose={vi.fn()}
        onCustomize={onCustomize}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
    expect(onCustomize).toHaveBeenCalledTimes(1);
    expect(onCustomize.mock.calls[0][1]?.diagnostics).toBeNull();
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

    renderWithProviders(<MetconGeneratorModal isOpen={true} onClose={vi.fn()} />);

    const toggle1 = screen.getByTestId('generator-diagnostics-details-toggle');
    fireEvent.click(toggle1);
    expect(toggle1).toHaveAttribute('aria-expanded', 'true');

    // Cambio filtro (non cambia proposalRevision): pannello resta aperto
    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: "12'" }));
    expect(
      screen.getByTestId('generator-diagnostics-details-toggle')
    ).toHaveAttribute('aria-expanded', 'true');

    // Nuova generazione riuscita (incrementa proposalRevision): pannello si richiude
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(120);
    });

    expect(screen.getByText('Proposta Rev 2')).toBeInTheDocument();
    expect(
      screen.getByTestId('generator-diagnostics-details-toggle')
    ).toHaveAttribute('aria-expanded', 'false');
  });

  it('B2-R2: invalidazione inventario durante timer pendente da 120ms cancella il reroll, resetta proposta/diagnostiche/snapshot/D3 e sblocca isRolling', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    let ctxApi: {
      setPlayedVolleyballFriday: (v: boolean) => void;
      resetMetconInventory: () => void;
    } | null = null;
    const onCustomize = vi.fn();

    const spy = vi
      .spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'p_inv_init',
          title: 'Proposta Prima di Reset Inventario',
          profileId: 'aerobic_endurance',
          profileSource: 'standalone_default'
        })
      )
      .mockImplementation(() =>
        makeCompleteProposal({
          id: 'p_inv_stale',
          title: 'Proposta Obsoleta Post Reset'
        })
      );

    renderWithProviders(
      <>
        <ContextMutator
          onReady={api => {
            ctxApi = api;
          }}
        />
        <MetconGeneratorModal
          isOpen={true}
          onClose={vi.fn()}
          onCustomize={onCustomize}
        />
      </>
    );

    // 1. Proposta iniziale valida con diagnostiche presenti
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Proposta Prima di Reset Inventario')).toBeInTheDocument();
    expect(screen.getByTestId('generator-profile-source')).toBeInTheDocument();

    // Divergenza opzione -> D3 attivo prima del reroll
    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: "12'" }));
    expect(screen.getByTestId('generator-stale-options-notice')).toBeInTheDocument();

    // 2. Avvia reroll con timer pendente da 120ms
    spy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    expect(screen.getByRole('button', { name: /Genera Nuovo Metcon/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Rigenera Metcon/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Solo Corpo libero/i })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /Qualsiasi \(Pesi \+ Ergometri\)/i })
    ).toBeDisabled();

    // Avanzamento parziale: il timer non è ancora scaduto
    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(spy).not.toHaveBeenCalled();

    // 3. Invalidazione inventario -> unspecified prima dei 120ms
    act(() => {
      ctxApi!.resetMetconInventory();
    });

    // 4 & 7-10. Stato unconfigured immediato, diagnostiche/D3/snapshot assenti, isRolling sbloccato
    expect(screen.getByText('Circuito non generabile')).toBeInTheDocument();
    expect(screen.getByText('Inventario non configurato')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Configura inventario/i })
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Proposta Prima di Reset Inventario')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-generation-diagnostics')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-profile-source')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-generation-error')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Genera Nuovo Metcon/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Rigenera Metcon/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Solo Corpo libero/i })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: /Qualsiasi \(Pesi \+ Ergometri\)/i })
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeDisabled();

    // 5-6. Avanzando oltre i 120ms la generazione obsoleta NON viene eseguita né sovrascrive il reset
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(spy).not.toHaveBeenCalled();
    expect(screen.getByText('Circuito non generabile')).toBeInTheDocument();
    expect(
      screen.queryByText('Proposta Obsoleta Post Reset')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Proposta Prima di Reset Inventario')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-generation-diagnostics')
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Genera Nuovo Metcon/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Rigenera Metcon/i })).toBeEnabled();

    // Nessuno snapshot residuo: variare ancora un filtro non fa ricomparire D3
    fireEvent.click(screen.getByRole('button', { name: "15'" }));
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeDisabled();
    expect(onCustomize).not.toHaveBeenCalled();
  });

  it('B2-R2: chiusura (isOpen=false) e riapertura (isOpen=true) senza unmount annullano il reroll pendente, sbloccano isRolling e preservano proposta/snapshot coerenti', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const onClose = vi.fn();
    const onCustomize = vi.fn<
      (metcon: unknown, payload?: MetconGeneratorCustomizePayload) => void
    >();

    const spy = vi
      .spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'p_open_init',
          title: 'Proposta Iniziale Chiusura',
          durationMin: 12,
          timeCapSec: 720,
          profileId: 'aerobic_endurance',
          profileSource: 'standalone_default',
          reasons: ['Nota proposta iniziale.']
        })
      )
      .mockImplementationOnce(() =>
        makeCompleteProposal({
          id: 'p_reopen_fresh',
          title: 'Proposta Nuova Post Riapertura',
          durationMin: 12,
          timeCapSec: 720,
          profileId: 'aerobic_endurance',
          profileSource: 'explicit_user'
        })
      );

    const buildTree = (isOpen: boolean) => (
      <ThemeProvider>
        <ToastProvider>
          <TabUiStateProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <MetconGeneratorModal
                  isOpen={isOpen}
                  onClose={onClose}
                  onCustomize={onCustomize}
                />
              </HeartRateProvider>
            </WorkoutProvider>
          </TabUiStateProvider>
        </ToastProvider>
      </ThemeProvider>
    );

    // 1. Apertura iniziale
    const { rerender } = render(buildTree(true));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Proposta Iniziale Chiusura')).toBeInTheDocument();
    expect(screen.getByTestId('generator-profile-source')).toBeInTheDocument();

    // Cambio filtro per verificare la coerenza dello snapshot preservato alla riapertura
    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: "12'" }));
    const d3BeforeClose = screen.getByTestId('generator-stale-options-notice');
    expect(d3BeforeClose).toHaveAttribute('role', 'note');

    // 2. Avvia reroll con timer pendente da 120ms
    spy.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    expect(screen.getByRole('button', { name: /Genera Nuovo Metcon/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Rigenera Metcon/i })).toBeDisabled();
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(spy).not.toHaveBeenCalled();

    // 3. Chiusura senza smontare il componente (come fa MetconHubModal)
    rerender(buildTree(false));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // 4-5. Avanzamento oltre i 120ms a modal chiuso: la richiesta precedente non deve scattare
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(spy).not.toHaveBeenCalled();

    // 6-9. Riapertura con isOpen=true: nessuna contaminazione, isRolling=false, proposta/diagnostiche/snapshot coerenti
    rerender(buildTree(true));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Genera Nuovo Metcon/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Rigenera Metcon/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Solo Corpo libero/i })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: /Qualsiasi \(Pesi \+ Ergometri\)/i })
    ).toBeEnabled();
    expect(screen.getByText('Proposta Iniziale Chiusura')).toBeInTheDocument();
    expect(
      screen.queryByText('Proposta Nuova Post Riapertura')
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('generator-profile-source')).toBeInTheDocument();
    const d3AfterReopen = screen.getByTestId('generator-stale-options-notice');
    expect(d3AfterReopen).toHaveAttribute('role', 'note');
    expect(d3AfterReopen).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);

    // Verifica payload onCustomize coerente: snapshot originario 'random', opzione corrente 12
    fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
    expect(onCustomize).toHaveBeenCalledTimes(1);
    const payload = onCustomize.mock.calls[0][1]!;
    expect(payload.generationOptionsSnapshot.durationFilter).toBe('random');
    expect(payload.currentGenerationOptions.durationFilter).toBe(12);
    expect(payload.diagnostics?.profileId).toBe('aerobic_endurance');

    // Ulteriore avanzamento timer dopo la riapertura: nessuna callback tardiva
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(spy).not.toHaveBeenCalled();

    // Un nuovo reroll avviato dopo la riapertura funziona normalmente e riallinea lo snapshot
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    act(() => {
      vi.advanceTimersByTime(120);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({ durationMin: 12 });
    expect(screen.getByText('Proposta Nuova Post Riapertura')).toBeInTheDocument();
    expect(
      screen.queryByTestId('generator-stale-options-notice')
    ).not.toBeInTheDocument();
  });
});

describe('FASE M.4.3.3.7-B7 — Generator Pending-Roll Interaction Guard', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  interface WorkoutStateSnapshot {
    activeSessionTitle: string | null;
    activeMetconTitle: string | null;
    savedRoutineMetconTitles: Record<string, string | undefined>;
  }

  const WorkoutStateReader: React.FC<{
    onUpdate: (snapshot: WorkoutStateSnapshot) => void;
  }> = ({ onUpdate }) => {
    const { routines, activeSession } = useWorkout();
    const savedRoutineMetconTitles: Record<string, string | undefined> = {};
    for (const r of routines) {
      savedRoutineMetconTitles[r.id] = r.metcon?.title;
    }
    onUpdate({
      activeSessionTitle: activeSession?.routineTitle ?? null,
      activeMetconTitle: activeSession?.metconLog?.title ?? null,
      savedRoutineMetconTitles
    });
    return null;
  };

  function getReactOnClickHandler(element: HTMLElement): (() => void) | undefined {
    const entry = Object.entries(element).find(([key]) =>
      key.startsWith('__reactProps$')
    );
    if (!entry) return undefined;
    const propsValue: unknown = entry[1];
    if (typeof propsValue !== 'object' || propsValue === null) return undefined;
    const onClickCandidate = Reflect.get(propsValue, 'onClick');
    if (typeof onClickCandidate !== 'function') return undefined;
    return () => {
      Reflect.apply(onClickCandidate, undefined, []);
    };
  }

  it('C1-C2. durante isRolling === true disabilita Personalizza, Avvia Metcon e Salva e blocca invocazioni dirette o tramite closure obsoleta degli handler', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const onClose = vi.fn();
    const onStartSession = vi.fn();
    const onCustomize = vi.fn<
      (metcon: unknown, payload?: MetconGeneratorCustomizePayload) => void
    >();
    let latestState: WorkoutStateSnapshot = {
      activeSessionTitle: null,
      activeMetconTitle: null,
      savedRoutineMetconTitles: {}
    };

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'b7_init',
          title: 'Proposta Vecchia B7',
          durationMin: 11,
          timeCapSec: 660,
          profileId: 'aerobic_endurance',
          profileSource: 'explicit_user'
        })
      )
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'b7_new',
          title: 'Proposta Nuova B7',
          durationMin: 14,
          timeCapSec: 840,
          profileId: 'power_sprint',
          profileSource: 'explicit_user'
        })
      );

    renderWithProviders(
      <>
        <WorkoutStateReader
          onUpdate={snap => {
            latestState = snap;
          }}
        />
        <MetconGeneratorModal
          isOpen={true}
          onClose={onClose}
          onStartSession={onStartSession}
          onCustomize={onCustomize}
        />
      </>
    );

    const customizeBtn = screen.getByRole('button', { name: /Personalizza/i });
    const startBtn = screen.getByRole('button', { name: /Avvia Metcon/i });
    const saveBtn = screen.getByRole('button', { name: /^Salva$/i });

    expect(customizeBtn).toBeEnabled();
    expect(startBtn).toBeEnabled();
    expect(saveBtn).toBeEnabled();

    // Cattura riferimenti agli handler prima dell'avvio del reroll (closure obsoleta)
    const staleCustomizeHandler = getReactOnClickHandler(customizeBtn);
    const staleStartHandler = getReactOnClickHandler(startBtn);
    const staleSaveHandler = getReactOnClickHandler(saveBtn);
    expect(staleCustomizeHandler).toBeDefined();
    expect(staleStartHandler).toBeDefined();
    expect(staleSaveHandler).toBeDefined();

    // Avvia reroll: entra nello stato isRolling === true (finestra 120ms)
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));

    // C1: controlli effettivamente disabilitati, chiusura ancora disponibile
    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Avvia Metcon/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Salva$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Chiudi finestra/i })).toBeEnabled();

    // C2: tentativi sia tramite DOM click sia tramite invocazione diretta (stale + correnti) degli handler
    fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
    fireEvent.click(screen.getByRole('button', { name: /Avvia Metcon/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Salva$/i }));

    const currentCustomizeHandler = getReactOnClickHandler(
      screen.getByRole('button', { name: /Personalizza/i })
    );
    const currentStartHandler = getReactOnClickHandler(
      screen.getByRole('button', { name: /Avvia Metcon/i })
    );
    const currentSaveHandler = getReactOnClickHandler(
      screen.getByRole('button', { name: /^Salva$/i })
    );

    act(() => {
      staleCustomizeHandler?.();
      staleStartHandler?.();
      staleSaveHandler?.();
      currentCustomizeHandler?.();
      currentStartHandler?.();
      currentSaveHandler?.();
    });

    expect(onCustomize).not.toHaveBeenCalled();
    expect(onStartSession).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(latestState.activeSessionTitle).toBeNull();
    expect(latestState.activeMetconTitle).toBeNull();
    expect(Object.values(latestState.savedRoutineMetconTitles)).not.toContain('Proposta Vecchia B7');
  });

  it('C3. al termine del reroll riuscito le azioni tornano abilitate e operano esclusivamente sulla nuova proposta', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const onClose = vi.fn();
    const onStartSession = vi.fn();
    const onCustomize = vi.fn<
      (metcon: unknown, payload?: MetconGeneratorCustomizePayload) => void
    >();
    let latestState: WorkoutStateSnapshot = {
      activeSessionTitle: null,
      activeMetconTitle: null,
      savedRoutineMetconTitles: {}
    };

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'b7_old',
          title: 'Proposta Precedente B7',
          durationMin: 10,
          timeCapSec: 600,
          profileId: 'aerobic_endurance',
          profileSource: 'explicit_user'
        })
      )
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'b7_fresh',
          title: 'Proposta Aggiornata B7',
          durationMin: 15,
          timeCapSec: 900,
          profileId: 'power_sprint',
          profileSource: 'explicit_user'
        })
      );

    renderWithProviders(
      <>
        <WorkoutStateReader
          onUpdate={snap => {
            latestState = snap;
          }}
        />
        <MetconGeneratorModal
          isOpen={true}
          onClose={onClose}
          onStartSession={onStartSession}
          onCustomize={onCustomize}
        />
      </>
    );

    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Avvia Metcon/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Salva$/i })).toBeDisabled();

    act(() => {
      vi.advanceTimersByTime(120);
    });

    expect(screen.getByText('Proposta Aggiornata B7')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Avvia Metcon \(15'\)/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Salva$/i })).toBeEnabled();

    // Personalizza trasferisce la nuova proposta
    fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
    expect(onCustomize).toHaveBeenCalledTimes(1);
    const payload = onCustomize.mock.calls[0][1]!;
    expect(payload.metconLog.title).toBe('Proposta Aggiornata B7');
    expect(payload.diagnostics?.profileId).toBe('power_sprint');

    // Salva applica la nuova proposta alla routine selezionata
    fireEvent.click(screen.getByRole('button', { name: /^Salva$/i }));
    expect(Object.values(latestState.savedRoutineMetconTitles)).toContain('Proposta Aggiornata B7');
    expect(Object.values(latestState.savedRoutineMetconTitles)).not.toContain(
      'Proposta Precedente B7'
    );

    // Avvia Metcon avvia la sessione con la nuova proposta
    fireEvent.click(screen.getByRole('button', { name: /Avvia Metcon \(15'\)/i }));
    expect(latestState.activeMetconTitle).toBe('Proposta Aggiornata B7');
    expect(latestState.activeSessionTitle).toContain('Proposta Aggiornata B7');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onStartSession).toHaveBeenCalledTimes(1);
  });

  it('C4. dopo reroll fallito con proposta precedente conservata, i tre pulsanti tornano abilitati sulla proposta conservata e ne preservano diagnostiche/snapshot/D3', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const onClose = vi.fn();
    const onStartSession = vi.fn();
    const onCustomize = vi.fn<
      (metcon: unknown, payload?: MetconGeneratorCustomizePayload) => void
    >();
    let latestState: WorkoutStateSnapshot = {
      activeSessionTitle: null,
      activeMetconTitle: null,
      savedRoutineMetconTitles: {}
    };

    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon')
      .mockReturnValueOnce(
        makeCompleteProposal({
          id: 'b7_kept',
          title: 'Proposta Conservata B7',
          durationMin: 12,
          timeCapSec: 720,
          profileId: 'strength_endurance',
          profileSource: 'explicit_user'
        })
      )
      .mockReturnValueOnce(makeFailedProposal('insufficient_candidates'));

    renderWithProviders(
      <>
        <WorkoutStateReader
          onUpdate={snap => {
            latestState = snap;
          }}
        />
        <MetconGeneratorModal
          isOpen={true}
          onClose={onClose}
          onStartSession={onStartSession}
          onCustomize={onCustomize}
        />
      </>
    );

    // Divergenza opzione -> D3
    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: "14'" }));
    expect(screen.getByTestId('generator-stale-options-notice')).toBeInTheDocument();

    // Reroll pendente -> disabilitato durante attesa
    fireEvent.click(screen.getByRole('button', { name: /Genera Nuovo Metcon/i }));
    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Avvia Metcon/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Salva$/i })).toBeDisabled();

    act(() => {
      vi.advanceTimersByTime(120);
    });

    // Fallimento non distruttivo: proposta conservata, D3/diagnostiche intatti, pulsanti di nuovo abilitati
    expect(screen.getByText('Proposta Conservata B7')).toBeInTheDocument();
    expect(screen.getByTestId('generator-generation-error')).toBeInTheDocument();
    expect(screen.getByTestId('generator-stale-options-notice')).toBeInTheDocument();
    expect(screen.getByTestId('generator-profile-source')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Avvia Metcon \(12'\)/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Salva$/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
    expect(onCustomize).toHaveBeenCalledTimes(1);
    const payload = onCustomize.mock.calls[0][1]!;
    expect(payload.metconLog.title).toBe('Proposta Conservata B7');
    expect(payload.diagnostics?.profileId).toBe('strength_endurance');
    expect(payload.generationOptionsSnapshot.durationFilter).toBe('random');
    expect(payload.currentGenerationOptions.durationFilter).toBe(14);

    fireEvent.click(screen.getByRole('button', { name: /^Salva$/i }));
    expect(Object.values(latestState.savedRoutineMetconTitles)).toContain('Proposta Conservata B7');

    fireEvent.click(screen.getByRole('button', { name: /Avvia Metcon \(12'\)/i }));
    expect(latestState.activeMetconTitle).toBe('Proposta Conservata B7');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onStartSession).toHaveBeenCalledTimes(1);
  });

  it('C5. regressione lifecycle: chiusura/riapertura durante reroll pendente sblocca i 3 pulsanti sulla proposta preservata e mantiene bloccati gli handler durante la finestra pendente', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    const onCustomize = vi.fn();
    vi.spyOn(metconGeneratorModule, 'generateRandomMetcon').mockReturnValueOnce(
      makeCompleteProposal({
        id: 'b7_reopen',
        title: 'Proposta Riapertura B7',
        durationMin: 13,
        timeCapSec: 780
      })
    );

    const buildTree = (isOpen: boolean) => (
      <ThemeProvider>
        <ToastProvider>
          <TabUiStateProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <MetconGeneratorModal
                  isOpen={isOpen}
                  onClose={vi.fn()}
                  onCustomize={onCustomize}
                />
              </HeartRateProvider>
            </WorkoutProvider>
          </TabUiStateProvider>
        </ToastProvider>
      </ThemeProvider>
    );

    const { rerender } = render(buildTree(true));

    // Reroll tramite bottone bodyweight "Solo Corpo libero" -> anch'esso imposta isRolling e protegge i 3 pulsanti
    fireEvent.click(screen.getByRole('button', { name: /Filtri/i }));
    fireEvent.click(screen.getByRole('button', { name: /Solo Corpo libero/i }));

    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Avvia Metcon/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Salva$/i })).toBeDisabled();

    // Chiusura prima della scadenza del timer da 120ms
    rerender(buildTree(false));
    act(() => {
      vi.advanceTimersByTime(300);
    });

    // Riapertura: timer annullato, isRolling sbloccato, tutte le azioni tornano disponibili sulla proposta preservata
    rerender(buildTree(true));
    expect(screen.getByText('Proposta Riapertura B7')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Personalizza/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Avvia Metcon \(13'\)/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Salva$/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: /Personalizza/i }));
    expect(onCustomize).toHaveBeenCalledTimes(1);
  });
});


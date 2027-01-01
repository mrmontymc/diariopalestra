// @vitest-environment jsdom
import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import {
  ALL_CROSSFIT_WODS,
  NAVY_SEAL_WORKOUTS,
  toNavySealMetconResultLog
} from '../data/navySealWorkouts';
import type {
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import {
  createInitialMetconWorkspaceState,
  metconWorkspaceReducer
} from '../utils/metconWorkspaceState';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ToastProvider>
      <WorkoutProvider>{ui}</WorkoutProvider>
    </ToastProvider>
  );
}

function seedSpecifiedInventory() {
  writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
}

function makeSampleRoutine(id = 'routine-ux2c-1', title = 'Full Body A'): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES.find(r => !r.isRestDay) ?? DEFAULT_WEEKLY_ROUTINES[0];
  return { ...base, id, title };
}

function makeSampleSession(
  metconLog?: MetconResultLog,
  id = 'session-ux2c-1',
  routineTitle = 'Seduta Attiva'
): WorkoutSessionLog {
  return {
    id,
    routineId: 'routine-ux2c-1',
    routineTitle,
    date: '2026-12-30',
    startTime: 1_730_300_000_000,
    durationSec: 1200,
    completed: false,
    exerciseLogs: [],
    metconLog,
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: []
  };
}

function makeExecutedMetconWithEvidence(): MetconResultLog {
  return {
    title: 'AMRAP Eseguito',
    type: 'amrap',
    timeCapSec: 600,
    elapsedTimeSec: 280,
    roundsCompleted: 2,
    partialReps: 7,
    movements: [
      {
        name: 'Push-up',
        repsOrDist: '10 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10
      }
    ],
    sensations: 'Buon ritmo',
    instructions: '10 Push-up'
  };
}

function makeNonEvaluatedIntervalMetcon(): MetconResultLog {
  return {
    title: 'Intervalli Non Determinabili',
    type: 'interval',
    timeCapSec: 900,
    elapsedTimeSec: 0,
    roundsCompleted: 0,
    partialReps: 0,
    sensations: '',
    instructions: 'Completa ogni stazione',
    movements: [
      {
        name: 'Air Squat',
        repsOrDist: '15 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 15
      }
    ],
    intervalSequence: {
      repeatMode: 'full_sequence',
      restMode: 'after_each_station',
      rounds: 3,
      stations: [
        {
          id: 'st-1',
          order: 0,
          completionTrigger: 'prescription',
          restAfterSec: 30,
          movements: [
            {
              name: 'Air Squat',
              repsOrDist: '15 rip',
              prescriptionUnit: 'ripetizioni',
              repsNum: 15
            }
          ]
        }
      ]
    }
  };
}

const VariantMetadataMutator: React.FC<{ onMutated: () => void }> = ({ onMutated }) => {
  const { variants, updateVariant } = useWorkout();
  return (
    <button
      type="button"
      data-testid="mutate-variant-metadata"
      onClick={() => {
        const candidate = variants.find(v => !v.isArchived && v.equipment === 'bilanciere');
        if (!candidate) return;
        // Mutate semantic metadata (equipment) keeping total & active counts identical
        updateVariant({
          ...candidate,
          equipment: 'manubri'
        });
        onMutated();
      }}
    >
      Mutate Variant
    </button>
  );
};

describe('UX-2C — MetconWorkspaceModal: Integrazione Catalogo WOD e verifiche UX-2B', () => {
  beforeEach(() => {
    localStorage.clear();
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
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('1. visualizza tutte le raccolte reali del catalogo senza duplicazioni', () => {
    seedSpecifiedInventory();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    const collections = screen.getByRole('group', { name: 'Raccolte WOD' });
    expect(within(collections).getByRole('button', { name: new RegExp(`Tutti \\(${ALL_CROSSFIT_WODS.length}\\)`) })).toBeTruthy();
    expect(within(collections).getByRole('button', { name: new RegExp(`Navy SEAL \\(${NAVY_SEAL_WORKOUTS.length}\\)`) })).toBeTruthy();
    expect(within(collections).getByRole('button', { name: /The Girls/ })).toBeTruthy();
    expect(within(collections).getByRole('button', { name: /Hero CrossFit/ })).toBeTruthy();
    expect(within(collections).getByRole('button', { name: /Benchmark & Chipper/ })).toBeTruthy();
    expect(within(collections).getByRole('button', { name: /Test BUD\/S/ })).toBeTruthy();
    expect(within(collections).getByRole('button', { name: /Corpo libero/ })).toBeTruthy();
  });

  it('2. filtra i WOD tramite ricerca testuale per nome e movimento', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    const search = screen.getByRole('searchbox', { name: 'Cerca nel catalogo WOD' });
    fireEvent.change(search, { target: { value: 'Murph' } });
    expect(screen.getByTestId('catalog-wod-card-seal_murph')).toBeTruthy();
    expect(screen.queryByTestId('catalog-wod-card-cf_fran')).toBeNull();

    fireEvent.change(search, { target: { value: 'Thruster' } });
    expect(screen.getByTestId('catalog-wod-card-cf_fran')).toBeTruthy();
  });

  it('3. combina filtri per raccolta e formato', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    const collections = screen.getByRole('group', { name: 'Raccolte WOD' });
    fireEvent.click(within(collections).getByRole('button', { name: /The Girls/ }));

    const formats = screen.getByRole('group', { name: 'Filtro formato WOD' });
    fireEvent.click(within(formats).getByRole('button', { name: 'EMOM' }));

    expect(screen.getByTestId('catalog-wod-card-cf_chelsea')).toBeTruthy();
    expect(screen.queryByTestId('catalog-wod-card-cf_fran')).toBeNull();
  });

  it('4. mostra stato vuoto e consente di azzerare rapidamente i filtri', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    const search = screen.getByRole('searchbox', { name: 'Cerca nel catalogo WOD' });
    fireEvent.change(search, { target: { value: 'zzz_inesistente_xyz' } });

    const empty = screen.getByTestId('workspace-catalog-empty');
    expect(empty).toBeTruthy();

    fireEvent.click(within(empty).getByRole('button', { name: 'Azzera filtri' }));
    expect(screen.getByTestId('workspace-catalog-list')).toBeTruthy();
    expect(screen.getByTestId('catalog-wod-card-seal_murph')).toBeTruthy();
  });

  it('5. mostra il dettaglio completo distinguendo Time cap da durata di riferimento', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    const detail = screen.getByTestId('workspace-catalog-detail');
    expect(detail.textContent).toContain('Fran');
    expect(detail.textContent).toContain('Time cap 10 min');
    expect(detail.textContent).toContain('Riferimento 8 min');
    expect(detail.textContent).toContain('RX originale');
    expect(detail.textContent).toContain('Versione scalata');
    expect(detail.textContent).toContain('Istruzioni');
  });

  it('6. non carica automaticamente alcun WOD all’apertura né entrando nel dettaglio', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    expect(screen.queryByTestId('workspace-catalog-loaded-banner')).toBeNull();
    expect((screen.getByRole('button', { name: 'Avvia sessione' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    expect(screen.queryByTestId('workspace-catalog-loaded-indicator')).toBeNull();
    expect((screen.getByRole('button', { name: 'Avvia sessione' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('7. seleziona esplicitamente un WOD tramite "Usa questo WOD"', () => {
    const onStartStandaloneSession = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
        onStartStandaloneSession={onStartStandaloneSession}
      />
    );

    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_cindy'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    expect(screen.getByTestId('workspace-catalog-loaded-indicator')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Avvia sessione' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('8. converte il WOD selezionato tramite toNavySealMetconResultLog con snapshot semantico', () => {
    const onStartStandaloneSession = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
        onStartStandaloneSession={onStartStandaloneSession}
      />
    );

    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));

    expect(onStartStandaloneSession).toHaveBeenCalledTimes(1);
    const payload: MetconResultLog = onStartStandaloneSession.mock.calls[0][0];
    expect(payload.title).toBe('CrossFit: Fran');
    expect(payload.type).toBe('for_time');
    expect(payload.timeCapSec).toBe(600);
    expect(payload.movements.every(m => Boolean(m.semanticSnapshot))).toBe(true);
  });

  it('9. segnala la provenienza wod_catalog in sola lettura e mantiene Crea / Modifica placeholder', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    fireEvent.click(screen.getByRole('button', { name: 'Torna al catalogo' }));
    expect(screen.getByTestId('workspace-catalog-loaded-banner').textContent).toContain('CrossFit: Fran');

    fireEvent.click(screen.getByRole('tab', { name: 'Genera' }));
    expect(screen.getByTestId('workspace-proposal-meta').textContent).toContain('Dal catalogo WOD');

    fireEvent.click(screen.getByRole('tab', { name: 'Crea / Modifica' }));
    expect(screen.getByTestId('workspace-editor-panel')).toBeTruthy();
    expect((screen.getByTestId('workspace-editor-title') as HTMLInputElement).value).toBe('CrossFit: Fran');
  });

  it('10. preserva la struttura originale senza limiti generatore (> 6 movimenti e > 35 min)', () => {
    const onStartStandaloneSession = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
        onStartStandaloneSession={onStartStandaloneSession}
      />
    );

    // Daniel has 7 movements
    fireEvent.click(screen.getByTestId('catalog-wod-card-seal_daniel'));
    expect(screen.getByTestId('workspace-catalog-detail').textContent).toContain('7 movimenti');
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));

    const danielLog: MetconResultLog = onStartStandaloneSession.mock.calls[0][0];
    expect(danielLog.movements.length).toBe(7);

    cleanup();

    // Murph has 45 min (2700s time cap)
    const onStartMurph = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
        onStartStandaloneSession={onStartMurph}
      />
    );
    fireEvent.click(screen.getByTestId('catalog-wod-card-seal_murph'));
    expect(screen.getByTestId('workspace-catalog-detail').textContent).toContain('Time cap 45 min');
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));

    const murphLog: MetconResultLog = onStartMurph.mock.calls[0][0];
    expect(murphLog.timeCapSec).toBe(2700);
  });

  it('11. conserva ricerca e filtri navigando catalogo -> dettaglio -> catalogo', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    const search = screen.getByRole('searchbox', { name: 'Cerca nel catalogo WOD' });
    fireEvent.change(search, { target: { value: 'Fran' } });
    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(screen.getByRole('button', { name: 'Torna al catalogo' }));

    expect((screen.getByRole('searchbox', { name: 'Cerca nel catalogo WOD' }) as HTMLInputElement).value).toBe('Fran');
    expect(screen.getByTestId('catalog-wod-card-cf_fran')).toBeTruthy();
  });

  it('12. conserva il WOD selezionato cambiando tab tra Catalogo, Genera e Crea / Modifica', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="catalog"
      />
    );

    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_chelsea'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Genera' }));
    expect(within(screen.getByTestId('workspace-proposal-card')).getByRole('heading').textContent).toBe('CrossFit: Chelsea');

    fireEvent.click(screen.getByRole('tab', { name: 'Crea / Modifica' }));
    expect(screen.getByTestId('workspace-editor-panel')).toBeTruthy();
    expect((screen.getByTestId('workspace-editor-title') as HTMLInputElement).value).toBe('CrossFit: Chelsea');

    fireEvent.click(screen.getByRole('tab', { name: 'Catalogo WOD' }));
    expect(screen.getByTestId('workspace-catalog-loaded-banner').textContent).toContain('CrossFit: Chelsea');
  });

  it('13. protegge una bozza modificata strutturalmente nel contratto reducer UX-2A', () => {
    const fran = ALL_CROSSFIT_WODS.find(w => w.id === 'cf_fran')!;
    const baseState = createInitialMetconWorkspaceState({ contextMode: 'executed', existingMetcon: makeExecutedMetconWithEvidence() });
    const blocked = metconWorkspaceReducer(baseState, {
      type: 'SELECT_WOD_CATALOG_METCON',
      metcon: toNavySealMetconResultLog(fran)
    });
    expect(blocked.lastBlockedReason).toBe('execution_evidence_protected');
    expect(blocked.draftMetcon?.title).toBe('AMRAP Eseguito');

    // Structural manual edits flag preserved when editing legacy draft
    const editableBase = createInitialMetconWorkspaceState({
      contextMode: 'planned',
      existingMetcon: {
        title: 'Bozza manuale',
        type: 'amrap',
        timeCapSec: 600,
        elapsedTimeSec: 0,
        roundsCompleted: 0,
        partialReps: 0,
        sensations: '',
        movements: [{ name: 'Push-up', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni', repsNum: 10 }]
      }
    });
    const edited = metconWorkspaceReducer(editableBase, {
      type: 'UPDATE_DRAFT_STRUCTURE',
      nextDraft: {
        ...editableBase.draftMetcon!,
        movements: [
          { name: 'Push-up', repsOrDist: '20 rip', prescriptionUnit: 'ripetizioni', repsNum: 20 }
        ]
      }
    });
    expect(edited.hasStructuralManualEdits).toBe(true);
  });

  it('14. richiede conferma esplicita in executed prima di sovrascrivere evidenze tramite Catalogo WOD', () => {
    const executedMetcon = makeExecutedMetconWithEvidence();
    const session = makeSampleSession(executedMetcon);
    const onUpdateActiveSessionMetcon = vi.fn();

    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="executed"
        session={session}
        existingMetcon={executedMetcon}
        initialTab="catalog"
        onUpdateActiveSessionMetcon={onUpdateActiveSessionMetcon}
      />
    );

    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    expect(screen.getByTestId('workspace-overwrite-confirm')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));
    expect(screen.queryByTestId('workspace-catalog-loaded-indicator')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    fireEvent.click(screen.getByRole('button', { name: 'Conferma sostituzione' }));
    expect(screen.getByTestId('workspace-catalog-loaded-indicator')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
    expect(screen.getByTestId('workspace-overwrite-confirm')).toBeTruthy();
    expect(onUpdateActiveSessionMetcon).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: /Scarta e applica|Conferma sostituzione/i })
    );
    expect(onUpdateActiveSessionMetcon).toHaveBeenCalledTimes(1);
    expect(onUpdateActiveSessionMetcon.mock.calls[0][0].title).toBe('CrossFit: Fran');
  });

  it('15. rispetta le azioni contestuali del footer nei tre contesti con un WOD dal catalogo', () => {
    const routine = makeSampleRoutine();
    const session = makeSampleSession();
    const onApplyToRoutine = vi.fn();
    const onUpdateActiveSessionMetcon = vi.fn();

    const { rerender } = renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="planned"
        routine={routine}
        initialTab="catalog"
        onApplyToRoutine={onApplyToRoutine}
      />
    );
    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    expect(screen.queryByRole('button', { name: 'Avvia sessione' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Applica alla scheda' }));
    expect(onApplyToRoutine).toHaveBeenCalledTimes(1);
    expect(onApplyToRoutine.mock.calls[0][1].title).toBe('CrossFit: Fran');

    rerender(
      <ToastProvider>
        <WorkoutProvider>
          <MetconWorkspaceModal
            isOpen={true}
            onClose={() => undefined}
            contextMode="executed"
            session={session}
            initialTab="catalog"
            onUpdateActiveSessionMetcon={onUpdateActiveSessionMetcon}
          />
        </WorkoutProvider>
      </ToastProvider>
    );
    expect(screen.queryByRole('button', { name: 'Avvia sessione' })).toBeNull();
    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_cindy'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
    expect(onUpdateActiveSessionMetcon).toHaveBeenCalledTimes(1);
    expect(onUpdateActiveSessionMetcon.mock.calls[0][0].title).toBe('CrossFit: Cindy');
  });

  it('16. mantiene protezione INTERVAL in planned e abilita salvataggio sostituendo con un WOD catalogo', () => {
    const routine = makeSampleRoutine();
    const onApplyToRoutine = vi.fn();

    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="planned"
        routine={routine}
        existingMetcon={makeNonEvaluatedIntervalMetcon()}
        initialTab="generate"
        onApplyToRoutine={onApplyToRoutine}
      />
    );

    expect((screen.getByRole('button', { name: 'Applica alla scheda' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('tab', { name: 'Catalogo WOD' }));
    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));

    const applyBtn = screen.getByRole('button', { name: 'Applica alla scheda' }) as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(false);
    fireEvent.click(applyBtn);
    expect(onApplyToRoutine).toHaveBeenCalledTimes(1);
    expect(onApplyToRoutine.mock.calls[0][1].type).toBe('for_time');
  });

  it('17. resetta pulitamente lo stato al cambio contesto o chiusura/riapertura (§3.1)', () => {
    seedSpecifiedInventory();
    const routineA = makeSampleRoutine('routine-a', 'Scheda A');
    const routineB = makeSampleRoutine('routine-b', 'Scheda B');

    const { rerender } = renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="planned"
        routine={routineA}
        initialTab="catalog"
      />
    );

    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    expect(screen.getByTestId('workspace-catalog-loaded-indicator')).toBeTruthy();

    // Switch routine -> state resets cleanly without leaking previous draft
    rerender(
      <ToastProvider>
        <WorkoutProvider>
          <MetconWorkspaceModal
            isOpen={true}
            onClose={() => undefined}
            contextMode="planned"
            routine={routineB}
            initialTab="catalog"
          />
        </WorkoutProvider>
      </ToastProvider>
    );
    expect(screen.queryByTestId('workspace-catalog-loaded-banner')).toBeNull();
    expect(screen.getByText(/Scheda B/)).toBeTruthy();
  });

  it('18. invalida la proposta (D3) su modifiche sostanziali ai metadati di una variante (§3.2)', () => {
    seedSpecifiedInventory();
    const onMutated = vi.fn();

    renderWithProviders(
      <>
        <VariantMetadataMutator onMutated={onMutated} />
        <MetconWorkspaceModal
          isOpen={true}
          onClose={() => undefined}
          contextMode="standalone"
        />
      </>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));
    expect(screen.queryByTestId('workspace-stale-banner')).toBeNull();

    // Same total count & active count, but canonical catalog fingerprint changes
    fireEvent.click(screen.getByTestId('mutate-variant-metadata'));
    expect(onMutated).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('workspace-stale-banner')).toBeTruthy();
  });
});

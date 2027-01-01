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
import {
  getActiveModalStack,
  getBodyScrollLockCount
} from '../components/ui/modalStack';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import type {
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import { STORAGE_KEYS } from '../utils/storagePersistence';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ToastProvider>
      <WorkoutProvider>{ui}</WorkoutProvider>
    </ToastProvider>
  );
}

function getAllBackdrops(): HTMLElement[] {
  return Array.from(
    document.body.querySelectorAll<HTMLElement>('[data-modal-shell-backdrop="true"]')
  );
}

function makeSampleRoutine(): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES.find(r => !r.isRestDay) ?? DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine-test-1',
    title: 'Forza A Test'
  };
}

function makeSampleSession(metconLog?: MetconResultLog): WorkoutSessionLog {
  return {
    id: 'session-test-1',
    routineId: 'routine-test-1',
    routineTitle: 'Seduta Attiva Test',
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
    elapsedTimeSec: 320,
    roundsCompleted: 3,
    partialReps: 5,
    movements: [
      {
        name: 'Push-up',
        repsOrDist: '10 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10
      }
    ],
    sensations: 'Intenso',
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

function seedSpecifiedInventory(presetId: 'full_gym' | 'bodyweight_only' = 'full_gym') {
  const inventory = createMetconInventoryFromPreset(presetId);
  writePersistedMetconInventory(inventory);
}

const ContextMutator: React.FC<{ onMutateVolleyball: () => void }> = ({
  onMutateVolleyball
}) => {
  const { setPlayedVolleyballFriday, playedVolleyballFriday } = useWorkout();
  return (
    <button
      type="button"
      data-testid="test-toggle-volleyball"
      onClick={() => {
        setPlayedVolleyballFriday(!playedVolleyballFriday);
        onMutateVolleyball();
      }}
    >
      Toggle VB
    </button>
  );
};

describe('UX-2B — MetconWorkspaceModal (Shell UI & modalità Genera)', () => {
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

  it('1. apre e chiude il workspace correttamente via pulsante Chiudi e ripristina lo scroll lock', () => {
    const onClose = vi.fn();
    seedSpecifiedInventory();

    const { rerender } = renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={onClose} contextMode="standalone" />
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(getBodyScrollLockCount()).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'Chiudi Metcon' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <ToastProvider>
        <WorkoutProvider>
          <MetconWorkspaceModal isOpen={false} onClose={onClose} contextMode="standalone" />
        </WorkoutProvider>
      </ToastProvider>
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(getActiveModalStack().length).toBe(0);
    expect(getBodyScrollLockCount()).toBe(0);
  });

  it('2. inizializza titolo e sottotitolo corretti in standalone, planned ed executed', () => {
    seedSpecifiedInventory();
    const routine = makeSampleRoutine();
    const session = makeSampleSession();

    const { rerender } = renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );
    expect(screen.getByRole('heading', { name: 'Metcon & WOD' })).toBeTruthy();

    rerender(
      <ToastProvider>
        <WorkoutProvider>
          <MetconWorkspaceModal
            isOpen={true}
            onClose={() => undefined}
            contextMode="planned"
            routine={routine}
          />
        </WorkoutProvider>
      </ToastProvider>
    );
    expect(screen.getByRole('heading', { name: 'Metcon della Scheda' })).toBeTruthy();
    expect(screen.getByText(/Forza A Test/)).toBeTruthy();

    rerender(
      <ToastProvider>
        <WorkoutProvider>
          <MetconWorkspaceModal
            isOpen={true}
            onClose={() => undefined}
            contextMode="executed"
            session={session}
          />
        </WorkoutProvider>
      </ToastProvider>
    );
    expect(screen.getByRole('heading', { name: 'Metcon della Sessione' })).toBeTruthy();
    expect(screen.getByText(/Seduta Attiva Test/)).toBeTruthy();
  });

  it('3. non genera automaticamente all’apertura e genera solo su click esplicito', () => {
    seedSpecifiedInventory();
    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    expect(screen.getByTestId('workspace-empty-proposal')).toBeTruthy();
    expect(screen.queryByTestId('workspace-proposal-card')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));
    expect(screen.getByTestId('workspace-proposal-card')).toBeTruthy();
    expect(screen.queryByTestId('workspace-empty-proposal')).toBeNull();
  });

  it('4. blocca la generazione se l’inventario è non configurato o invalido e apre MetconInventoryModal', () => {
    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    expect(screen.getByTestId('workspace-inventory-block')).toBeTruthy();
    const generateBtn = screen.getByRole('button', { name: 'Genera proposta' });
    expect((generateBtn as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId('workspace-proposal-card')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Configura inventario' }));
    expect(screen.getByText(/Configura/i, { selector: 'h2, h3' })).toBeTruthy();
    expect(getAllBackdrops().length).toBe(2);
  });

  it('5. preserva filtri/opzioni dopo il salvataggio dell’inventario e non auto-genera al ritorno', () => {
    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    fireEvent.click(screen.getByRole('button', { name: '12 min' }));
    fireEvent.click(screen.getByRole('switch', { name: /Solo corpo libero/i }));

    // Open inventory modal and select a preset
    fireEvent.click(screen.getByRole('button', { name: 'Configura inventario' }));
    const presetButtons = document.body.querySelectorAll('button');
    const gymBtn = Array.from(presetButtons).find(b =>
      /Palestra completa/i.test(b.textContent ?? '')
    );
    expect(gymBtn).toBeTruthy();
    fireEvent.click(gymBtn!);

    const saveBtn = Array.from(document.body.querySelectorAll('button')).find(b =>
      /Salva inventario/i.test(b.textContent ?? '')
    );
    expect(saveBtn).toBeTruthy();
    fireEvent.click(saveBtn!);

    // Filters preserved and NO auto-generation
    expect(screen.queryByTestId('workspace-proposal-card')).toBeNull();
    expect(screen.getByRole('button', { name: 'AMRAP' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '12 min' }).getAttribute('aria-pressed')).toBe('true');
    expect(
      screen.getByRole('switch', { name: /Solo corpo libero/i }).getAttribute('aria-checked')
    ).toBe('true');
  });

  it('6. cambiare filtri o opzioni non rigenera la proposta automaticamente', () => {
    seedSpecifiedInventory();
    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));
    const cardBefore = screen.getByTestId('workspace-proposal-card');
    const titleBefore = within(cardBefore).getByRole('heading').textContent;

    fireEvent.click(screen.getByRole('button', { name: 'For Time' }));
    fireEvent.click(screen.getByRole('button', { name: '15 min' }));

    const cardAfter = screen.getByTestId('workspace-proposal-card');
    expect(within(cardAfter).getByRole('heading').textContent).toBe(titleBefore);
  });

  it('7. mostra il banner di proposta obsoleta (D3) quando cambiano parametri o contesto', () => {
    seedSpecifiedInventory();
    const onMutateVolleyball = vi.fn();

    renderWithProviders(
      <>
        <ContextMutator onMutateVolleyball={onMutateVolleyball} />
        <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
      </>
    );

    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));
    expect(screen.queryByTestId('workspace-stale-banner')).toBeNull();

    // Change filter -> D3 stale banner appears
    fireEvent.click(screen.getByRole('button', { name: 'EMOM' }));
    expect(screen.getByTestId('workspace-stale-banner')).toBeTruthy();

    // Restore filter -> clears stale banner
    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    expect(screen.queryByTestId('workspace-stale-banner')).toBeNull();

    // Mutate volleyball context while open -> D3 stale banner appears without auto-regen
    fireEvent.click(screen.getByTestId('test-toggle-volleyball'));
    expect(onMutateVolleyball).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('workspace-stale-banner')).toBeTruthy();
  });

  it('8. rigenerare esplicitamente aggiorna la proposta e rimuove il banner D3', () => {
    seedSpecifiedInventory();
    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));
    fireEvent.click(screen.getByRole('button', { name: 'For Time' }));
    expect(screen.getByTestId('workspace-stale-banner')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Rigenera ora' }));
    expect(screen.queryByTestId('workspace-stale-banner')).toBeNull();
    const card = screen.getByTestId('workspace-proposal-card');
    expect(card.textContent).toContain('For Time');
    expect(card.textContent).toContain('Time cap');
  });

  it('9. conserva proposta, filtri e diagnostica cambiando tab tra Genera, Catalogo WOD e Crea / Modifica', () => {
    seedSpecifiedInventory();
    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    fireEvent.click(screen.getByRole('button', { name: 'AMRAP' }));
    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));
    const initialTitle = within(screen.getByTestId('workspace-proposal-card')).getByRole('heading')
      .textContent;

    fireEvent.click(screen.getByRole('tab', { name: 'Catalogo WOD' }));
    expect(screen.getByTestId('workspace-catalog-list')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Crea / Modifica' }));
    expect(screen.getByTestId('workspace-editor-panel')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Genera' }));
    expect(screen.getByRole('button', { name: 'AMRAP' }).getAttribute('aria-pressed')).toBe('true');
    expect(
      within(screen.getByTestId('workspace-proposal-card')).getByRole('heading').textContent
    ).toBe(initialTitle);
  });

  it('10. renderizza la diagnostica con etichette leggibili senza token interni grezzi', () => {
    seedSpecifiedInventory();
    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={() => undefined} contextMode="standalone" />
    );

    // Select EMOM to guarantee diagnostics & Italian EMOM mode labels
    fireEvent.click(screen.getByRole('button', { name: 'EMOM' }));
    fireEvent.click(screen.getByRole('button', { name: '12 min' }));
    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));

    const meta = screen.getByTestId('workspace-proposal-meta');
    expect(meta.textContent).not.toContain('all_movements');
    expect(meta.textContent).not.toContain('Alternating Station');
    expect(meta.textContent).not.toContain('All Movements');
    expect(meta.textContent).toContain('Durata totale 12 min');
    expect(meta.textContent).toMatch(/A rotazione|Tutti i movimenti/);

    const card = screen.getByTestId('workspace-proposal-card');
    expect(card.textContent).not.toContain('UX-2C');
    expect(screen.getByTestId('workspace-generation-diagnostics')).toBeTruthy();
  });

  it('11. adatta correttamente le azioni del footer per standalone, planned ed executed', () => {
    seedSpecifiedInventory();
    const onStartStandaloneSession = vi.fn();
    const onApplyToRoutine = vi.fn();
    const onUpdateActiveSessionMetcon = vi.fn();
    const routine = makeSampleRoutine();
    const session = makeSampleSession();

    const { rerender } = renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        onStartStandaloneSession={onStartStandaloneSession}
        onApplyToRoutine={onApplyToRoutine}
      />
    );
    expect(screen.getByRole('button', { name: 'Avvia sessione' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Salva in scheda' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salva in scheda' }));
    expect(onApplyToRoutine).toHaveBeenCalledTimes(1);
    const savedConfig = onApplyToRoutine.mock.calls[0][1];
    expect(typeof savedConfig.id).toBe('string');
    expect(savedConfig.id.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));
    expect(onStartStandaloneSession).toHaveBeenCalledTimes(1);

    rerender(
      <ToastProvider>
        <WorkoutProvider>
          <MetconWorkspaceModal
            isOpen={true}
            onClose={() => undefined}
            contextMode="planned"
            routine={routine}
            onApplyToRoutine={onApplyToRoutine}
          />
        </WorkoutProvider>
      </ToastProvider>
    );
    expect(screen.getByRole('button', { name: 'Applica alla scheda' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Avvia sessione' })).toBeNull();

    rerender(
      <ToastProvider>
        <WorkoutProvider>
          <MetconWorkspaceModal
            isOpen={true}
            onClose={() => undefined}
            contextMode="executed"
            session={session}
            onUpdateActiveSessionMetcon={onUpdateActiveSessionMetcon}
          />
        </WorkoutProvider>
      </ToastProvider>
    );
    expect(screen.getByRole('button', { name: 'Applica alla sessione' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Avvia sessione' })).toBeNull();
  });

  it('12. protegge i blocchi INTERVAL: sola lettura, separazione durata vs time cap e blocco salvataggio se non determinabile', () => {
    seedSpecifiedInventory();
    const intervalMetcon = makeNonEvaluatedIntervalMetcon();
    const routine = makeSampleRoutine();

    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="planned"
        routine={routine}
        existingMetcon={intervalMetcon}
        initialTab="generate"
      />
    );

    const card = screen.getByTestId('workspace-proposal-card');
    expect(card.textContent).toContain('Durata non determinabile');
    expect(card.textContent).toContain('Time cap 15 min');
    expect(screen.getByTestId('workspace-interval-notice')).toBeTruthy();

    const applyBtn = screen.getByRole('button', { name: 'Applica alla scheda' });
    expect((applyBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it('13. in modalità executed richiede conferma esplicita prima di sovrascrivere dati di esecuzione', () => {
    seedSpecifiedInventory();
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
        initialTab="generate"
        onUpdateActiveSessionMetcon={onUpdateActiveSessionMetcon}
      />
    );

    const beforeTitle = within(screen.getByTestId('workspace-proposal-card')).getByRole('heading')
      .textContent;
    expect(beforeTitle).toBe('AMRAP Eseguito');

    // Attempt to generate replacement -> blocked pending confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Rigenera proposta' }));
    expect(screen.getByTestId('workspace-overwrite-confirm')).toBeTruthy();
    expect(
      within(screen.getByTestId('workspace-proposal-card')).getByRole('heading').textContent
    ).toBe('AMRAP Eseguito');

    // Cancel preserves executed metcon
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));
    expect(screen.queryByTestId('workspace-overwrite-confirm')).toBeNull();
    expect(
      within(screen.getByTestId('workspace-proposal-card')).getByRole('heading').textContent
    ).toBe('AMRAP Eseguito');

    // Confirm replaces draft proposal
    fireEvent.click(screen.getByRole('button', { name: 'Rigenera proposta' }));
    fireEvent.click(screen.getByRole('button', { name: 'Conferma sostituzione' }));
    expect(screen.queryByTestId('workspace-overwrite-confirm')).toBeNull();

    // Applying replacement to active session ALSO requires explicit confirmation
    fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
    expect(screen.getByTestId('workspace-overwrite-confirm')).toBeTruthy();
    expect(onUpdateActiveSessionMetcon).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: /Scarta e applica|Conferma sostituzione/i })
    );
    expect(onUpdateActiveSessionMetcon).toHaveBeenCalledTimes(1);
  });

  it('14. rispetta ModalShell LIFO e chiusura Escape solo del modale superiore', () => {
    seedSpecifiedInventory();
    const onClose = vi.fn();

    renderWithProviders(
      <MetconWorkspaceModal isOpen={true} onClose={onClose} contextMode="standalone" />
    );

    expect(getAllBackdrops().length).toBe(1);

    // Open inventory modal on top
    fireEvent.click(screen.getByRole('button', { name: 'Modifica' }));
    const backdrops = getAllBackdrops();
    expect(backdrops.length).toBe(2);
    expect(backdrops[0].getAttribute('aria-hidden')).toBe('true');

    // Escape closes ONLY MetconInventoryModal, NOT MetconWorkspaceModal
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(getAllBackdrops().length).toBe(1);

    // Second Escape closes MetconWorkspaceModal
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// Sanity guard: ensure STORAGE_KEYS imported stays valid if referenced in debugging
void STORAGE_KEYS;

// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../App';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { ToastProvider } from '../context/ToastContext';
import { ThemeProvider } from '../context/ThemeContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { RoutinesView } from '../components/RoutinesView';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';
import type { WorkoutRoutine, WorkoutSessionLog } from '../types/workout';
import {
  getActiveModalStack,
  getBodyScrollLockCount
} from '../components/ui/modalStack';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <WorkoutProvider>
          <HeartRateProvider>
            <TabUiStateProvider>{ui}</TabUiStateProvider>
          </HeartRateProvider>
        </WorkoutProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

function makeIntervalRoutine(id = 'rt_interval_ux2e'): WorkoutRoutine {
  return {
    id,
    orderCode: 'G1',
    dayKey: 'mer',
    dayLabel: 'Mercoledì',
    title: 'Conditioning Interval',
    subtitle: 'Stazioni alternate',
    description: 'Scheda di test INTERVAL',
    isRestDay: false,
    superSets: [],
    standaloneExercises: [],
    rulesNotes: [],
    metcon: {
      id: 'mc_interval_ux2e',
      title: 'Interval 2x2',
      type: 'interval',
      durationSec: 240,
      targetRounds: 2,
      intervalSequence: {
        rounds: 2,
        repeatMode: 'full_sequence',
        restMode: 'after_each_station',
        stations: [
          {
            id: 'st_1',
            order: 0,
            label: 'Stazione A',
            completionTrigger: 'duration',
            workSec: 40,
            restAfterSec: 20,
            movements: [{ name: 'Air Squat', repsOrDist: '15 rip' }]
          },
          {
            id: 'st_2',
            order: 1,
            label: 'Stazione B',
            completionTrigger: 'duration',
            workSec: 40,
            restAfterSec: 20,
            movements: [{ name: 'Push-up', repsOrDist: '10 rip' }]
          }
        ]
      },
      movements: [
        { name: 'Air Squat', repsOrDist: '15 rip' },
        { name: 'Push-up', repsOrDist: '10 rip' }
      ],
      instructions: 'Mantieni ritmo costante'
    }
  };
}

function makePlainRoutine(id = 'rt_plain_ux2e'): WorkoutRoutine {
  return {
    id,
    orderCode: 'G2',
    dayKey: 'lun',
    dayLabel: 'Lunedì',
    title: 'Forza Base UX2E',
    subtitle: 'Upper',
    description: 'Scheda senza metcon',
    isRestDay: false,
    superSets: [],
    standaloneExercises: [],
    rulesNotes: []
  };
}

function makeExecutedSession(overrides?: Partial<WorkoutSessionLog>): WorkoutSessionLog {
  return {
    id: 'sess_ux2e_1',
    routineId: 'rt_plain_ux2e',
    routineTitle: 'Seduta Attiva UX2E',
    dayKey: 'lun',
    date: '2026-12-30T10:00:00.000Z',
    startTime: Date.now() - 120_000,
    durationSec: 120,
    completed: false,
    exerciseLogs: [],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides
  };
}

describe('UX-2E — Integrazione MetconWorkspaceModal nei flussi reali', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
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

  describe('1. Allenati (standalone)', () => {
    it('apre direttamente MetconWorkspaceModal in modalità standalone su Genera senza auto-generazione', () => {
      renderWithProviders(<App />);

      fireEvent.click(screen.getByRole('button', { name: 'Apri Metcon & WOD' }));
      const dialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });
      expect(dialog).toBeInTheDocument();

      // Nessuna auto-generazione all'apertura
      expect(within(dialog).getByTestId('workspace-empty-proposal')).toBeInTheDocument();

      // Catalogo WOD e Crea / Modifica sono accessibili anche senza inventario configurato
      fireEvent.click(within(dialog).getByRole('tab', { name: /Catalogo WOD/i }));
      expect(within(dialog).getByTestId('workspace-catalog-list')).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(within(dialog).getByTestId('workspace-editor-empty')).toBeInTheDocument();
    });

    it('salva un WOD in una scheda senza chiudere il workspace né avviare una sessione, e avvia su Avvia sessione', () => {
      writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));
      renderWithProviders(<App />);

      fireEvent.click(screen.getByRole('button', { name: 'Apri Metcon & WOD' }));
      const dialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });

      fireEvent.click(within(dialog).getByRole('tab', { name: /Catalogo WOD/i }));
      const catalogCards = within(dialog)
        .getByTestId('workspace-catalog-list')
        .querySelectorAll('[data-testid^="catalog-wod-card-"]');
      expect(catalogCards.length).toBeGreaterThan(0);
      fireEvent.click(catalogCards[0]);
      fireEvent.click(within(dialog).getByRole('button', { name: /Usa questo WOD/i }));

      // Salva in scheda mantiene aperto il workspace e NON avvia una sessione
      fireEvent.click(within(dialog).getByRole('button', { name: 'Salva in scheda' }));
      expect(screen.getByRole('dialog', { name: 'Metcon & WOD' })).toBeInTheDocument();
      expect(within(dialog).getByRole('status')).toBeInTheDocument();
      expect(localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION)).toBeNull();

      // Avvia sessione chiude lo stack e porta alla vista Allenamento attivo
      fireEvent.click(within(dialog).getByRole('button', { name: 'Avvia sessione' }));
      expect(getActiveModalStack()).toHaveLength(0);
      expect(getBodyScrollLockCount()).toBe(0);
      expect(screen.getByText('Termina')).toBeInTheDocument();
    });
  });

  describe('2. Schede (planned) — RoutineEditorModal', () => {
    it('gestisce creazione manuale, applicazione transazionale nella bozza, annullo e rimozione senza salvare prematuramente', () => {
      const plainRoutine = makePlainRoutine();
      localStorage.setItem(STORAGE_KEYS.ROUTINES, JSON.stringify([plainRoutine]));

      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const Harness: React.FC = () => {
        const w = useWorkout();
        workoutRef = w;
        const [open, setOpen] = React.useState(true);
        return (
          <RoutineEditorModal
            routine={w.routines.find(r => r.id === plainRoutine.id) ?? plainRoutine}
            isOpen={open}
            initialTab="metcon"
            onClose={() => setOpen(false)}
          />
        );
      };

      renderWithProviders(<Harness />);
      expect(screen.getByTestId('routine-metcon-empty')).toBeInTheDocument();

      // Apre workspace direttamente in Crea / Modifica vuoto
      fireEvent.click(screen.getByTestId('routine-create-manual-metcon'));
      const ws = screen.getByRole('dialog', { name: 'Metcon della Scheda' });
      expect(getActiveModalStack()).toHaveLength(2);
      expect(within(ws).getByTestId('workspace-editor-empty')).toBeInTheDocument();

      fireEvent.click(within(ws).getByTestId('workspace-editor-create-draft'));
      fireEvent.change(within(ws).getByTestId('workspace-editor-title'), {
        target: { value: 'Bozza AMRAP Test' }
      });
      fireEvent.click(within(ws).getByTestId('workspace-editor-add-movement'));
      const pickerDialog = screen.getByRole('dialog', { name: /Aggiungi Esercizio|Seleziona Esercizio|Catalogo Esercizi/i });
      const firstExerciseBtn = within(pickerDialog).getAllByRole('button').find(b =>
        /Squat|Push|Burpee|Panca|Trazioni|Rematore/i.test(b.textContent || '')
      );
      expect(firstExerciseBtn).toBeDefined();
      fireEvent.click(firstExerciseBtn!);
      expect(within(ws).getByTestId('workspace-editor-movement-0')).toBeInTheDocument();
      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla scheda' }));

      // Workspace chiuso, riepilogo aggiornato nella bozza locale, MA non ancora salvato in WorkoutContext
      expect(getActiveModalStack()).toHaveLength(1);
      expect(screen.getByTestId('routine-metcon-summary')).toHaveTextContent('Bozza AMRAP Test');
      expect(workoutRef!.routines.find(r => r.id === plainRoutine.id)?.metcon).toBeUndefined();

      // Salva Modifiche persiste effettivamente
      fireEvent.click(screen.getByRole('button', { name: 'Salva Modifiche' }));
      expect(workoutRef!.routines.find(r => r.id === plainRoutine.id)?.metcon?.title).toBe(
        'Bozza AMRAP Test'
      );
    });

    it('non copia durationSec in timeCapSec per INTERVAL, preserva lock stazioni e blocca salvataggio se INTERVAL invalido', () => {
      const intervalRoutine = makeIntervalRoutine();
      localStorage.setItem(STORAGE_KEYS.ROUTINES, JSON.stringify([intervalRoutine]));

      renderWithProviders(
        <RoutineEditorModal
          routine={intervalRoutine}
          isOpen={true}
          initialTab="metcon"
          onClose={vi.fn()}
        />
      );

      expect(screen.getByTestId('routine-interval-summary')).toBeInTheDocument();
      expect(screen.getByTestId('routine-interval-locked-notice')).toBeInTheDocument();

      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const ws = screen.getByRole('dialog', { name: 'Metcon della Scheda' });
      expect(within(ws).getByTestId('workspace-editor-interval-readonly-notice')).toBeInTheDocument();

      // Nessun campo timeCapSec copiato da durationSec (240s)
      const capInput = within(ws).queryByLabelText(/Durata o Time Cap in minuti/i) as HTMLInputElement | null;
      expect(capInput).toBeNull();

      // Chiude solo il workspace (LIFO) lasciando aperto RoutineEditorModal
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(getActiveModalStack()).toHaveLength(1);
      expect(screen.getByTestId('routine-interval-summary')).toBeInTheDocument();

      // Verifica blocco salvataggio su INTERVAL invalido
      const brokenRoutine: WorkoutRoutine = {
        ...intervalRoutine,
        id: 'rt_broken_interval',
        metcon: { ...intervalRoutine.metcon!, intervalSequence: undefined }
      };
      renderWithProviders(
        <RoutineEditorModal
          routine={brokenRoutine}
          isOpen={true}
          initialTab="metcon"
          onClose={vi.fn()}
        />
      );
      expect(screen.getByTestId('routine-interval-invalid-alert')).toBeInTheDocument();
      const saveButtons = screen.getAllByRole('button', { name: 'Salva Modifiche' });
      expect(saveButtons[saveButtons.length - 1]).toBeDisabled();
    });

    it('annullando dopo rimozione o modifica EMOM scarta le modifiche e il cambio scheda isola il workspace', () => {
      const emomRoutine: WorkoutRoutine = {
        ...makePlainRoutine('rt_emom_cancel'),
        title: 'EMOM Rollback Test',
        metcon: {
          id: 'mc_emom_cancel',
          title: 'EMOM Persistito',
          type: 'emom',
          durationSec: 360,
          timeCapSec: 360,
          targetRounds: 3,
          emomIntervalSec: 60,
          emomMode: 'alternating_station',
          instructions: 'Alternato',
          movements: [
            { name: 'Air Squat', repsOrDist: '15 rip', prescriptionUnit: 'ripetizioni', repsNum: 15 },
            { name: 'Push-up', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni', repsNum: 10 }
          ]
        }
      };
      const otherRoutine: WorkoutRoutine = {
        ...makePlainRoutine('rt_other_switch'),
        title: 'Altra Scheda Vuota',
        metcon: undefined
      };
      localStorage.setItem(STORAGE_KEYS.ROUTINES, JSON.stringify([emomRoutine, otherRoutine]));

      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const Harness: React.FC = () => {
        const w = useWorkout();
        workoutRef = w;
        const [activeId, setActiveId] = React.useState<string | null>(emomRoutine.id);
        const currentRoutine = w.routines.find(r => r.id === activeId) ?? null;
        return (
          <div>
            <button type="button" onClick={() => setActiveId(emomRoutine.id)}>
              Apri Emom
            </button>
            <button type="button" onClick={() => setActiveId(otherRoutine.id)}>
              Apri Altra
            </button>
            {currentRoutine && (
              <RoutineEditorModal
                routine={currentRoutine}
                isOpen={true}
                initialTab="metcon"
                onClose={() => setActiveId(null)}
              />
            )}
          </div>
        );
      };

      renderWithProviders(<Harness />);
      expect(screen.getByTestId('emom-routine-summary')).toBeInTheDocument();

      // Modifica titolo dentro al workspace e applica nella bozza locale, poi rimuovi e Annulla
      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const ws1 = screen.getByRole('dialog', { name: 'Metcon della Scheda' });
      fireEvent.change(within(ws1).getByTestId('workspace-editor-title'), {
        target: { value: 'EMOM Non Salvato' }
      });
      fireEvent.click(within(ws1).getByRole('button', { name: 'Applica alla scheda' }));
      expect(screen.getByTestId('routine-metcon-summary')).toHaveTextContent('EMOM Non Salvato');

      fireEvent.click(screen.getByTestId('routine-remove-metcon'));
      expect(screen.getByTestId('routine-metcon-empty')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));
      expect(workoutRef!.routines.find(r => r.id === emomRoutine.id)?.metcon?.title).toBe(
        'EMOM Persistito'
      );

      // Riapre l'altra scheda: nessuna contaminazione dalla precedente
      fireEvent.click(screen.getByRole('button', { name: 'Apri Altra' }));
      expect(screen.getByTestId('routine-metcon-empty')).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('routine-open-metcon-workspace'));
      const ws2 = screen.getByRole('dialog', { name: 'Metcon della Scheda' });
      expect(within(ws2).getByTestId('workspace-empty-proposal')).toBeInTheDocument();
    });
  });

  describe('3. Allenamento attivo (executed) — ActiveWorkoutView', () => {
    it('apre MetconWorkspaceModal in modalità executed, non crea metconLog fantasma e non avvia una seconda sessione', () => {
      const session = makeExecutedSession();
      localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(session));

      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const Harness: React.FC = () => {
        const w = useWorkout();
        workoutRef = w;
        return <ActiveWorkoutView />;
      };

      renderWithProviders(<Harness />);

      // Trigger 1: empty builder "Metcon / WOD"
      fireEvent.click(screen.getByRole('button', { name: /^Metcon \/ WOD/i }));
      const ws = screen.getByRole('dialog', { name: 'Metcon della Sessione' });
      expect(ws).toBeInTheDocument();
      expect(workoutRef!.activeSession?.metconLog).toBeUndefined();

      // Chiudi senza applicare -> nessun metconLog fantasma
      fireEvent.click(within(ws).getByRole('button', { name: 'Chiudi Metcon' }));
      expect(workoutRef!.activeSession?.metconLog).toBeUndefined();

      // Trigger 2: tab Metcon vuoto -> "Crea o Configura Metcon"
      fireEvent.click(screen.getByRole('button', { name: /^Metcon$/i }));
      fireEvent.click(screen.getByRole('button', { name: 'Crea o Configura Metcon' }));
      const ws2 = screen.getByRole('dialog', { name: 'Metcon della Sessione' });
      fireEvent.click(within(ws2).getByRole('tab', { name: /Catalogo WOD/i }));
      const firstCard = within(ws2)
        .getByTestId('workspace-catalog-list')
        .querySelector('[data-testid^="catalog-wod-card-"]')!;
      fireEvent.click(firstCard);
      fireEvent.click(within(ws2).getByRole('button', { name: /Usa questo WOD/i }));
      fireEvent.click(within(ws2).getByRole('button', { name: 'Applica alla sessione' }));

      expect(workoutRef!.activeSession?.id).toBe(session.id);
      expect(workoutRef!.activeSession?.metconLog).toBeDefined();
    });

    it('protegge le evidenze di esecuzione esistenti richiedendo conferma sulla sostituzione', () => {
      const session = makeExecutedSession({
        metconLog: {
          title: 'AMRAP Eseguito',
          type: 'amrap',
          timeCapSec: 600,
          movements: [{ name: 'Air Squat', repsOrDist: '15 rip' }],
          roundsCompleted: 3,
          partialReps: 7,
          elapsedTimeSec: 215,
          sensations: 'Ottimo ritmo',
          instructions: 'Test'
        }
      });
      localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(session));

      let workoutRef: ReturnType<typeof useWorkout> | null = null;
      const Harness: React.FC = () => {
        const w = useWorkout();
        workoutRef = w;
        return <ActiveWorkoutView />;
      };

      renderWithProviders(<Harness />);
      fireEvent.click(screen.getByRole('button', { name: /^Metcon$/i }));

      // Trigger 3: bottone personalizzazione in MetconSection
      fireEvent.click(screen.getByTitle('Personalizza o crea metcon al momento'));
      const ws = screen.getByRole('dialog', { name: 'Metcon della Sessione' });

      // Tenta sostituzione da Catalogo WOD -> mostra subito workspace-overwrite-confirm per evidenze di esecuzione
      fireEvent.click(within(ws).getByRole('tab', { name: /Catalogo WOD/i }));
      const firstCard = within(ws)
        .getByTestId('workspace-catalog-list')
        .querySelector('[data-testid^="catalog-wod-card-"]')!;
      fireEvent.click(firstCard);
      fireEvent.click(within(ws).getByRole('button', { name: /Usa questo WOD/i }));

      // Deve apparire conferma overwrite e preservare i dati finché non confermato
      expect(within(ws).getByTestId('workspace-overwrite-confirm')).toBeInTheDocument();
      expect(workoutRef!.activeSession?.metconLog?.elapsedTimeSec).toBe(215);
      expect(workoutRef!.activeSession?.metconLog?.roundsCompleted).toBe(3);

      // Anche confermando il caricamento nella bozza, Applica alla sessione protegge nuovamente le evidenze
      fireEvent.click(within(ws).getByRole('button', { name: 'Conferma sostituzione' }));
      fireEvent.click(within(ws).getByRole('button', { name: 'Applica alla sessione' }));
      expect(within(ws).getByTestId('workspace-overwrite-confirm')).toBeInTheDocument();
      expect(workoutRef!.activeSession?.metconLog?.title).toBe('AMRAP Eseguito');

      // Chiudendo senza confermare nulla viene sovrascritto
      fireEvent.click(within(ws).getByRole('button', { name: 'Chiudi Metcon' }));
      expect(workoutRef!.activeSession?.metconLog?.title).toBe('AMRAP Eseguito');
      expect(workoutRef!.activeSession?.metconLog?.elapsedTimeSec).toBe(215);
    });

    it('resetta lo stato su riaperture ripetute e cambio sessione attiva senza perdita di isolamento', () => {
      const firstSession = makeExecutedSession({ id: 'sess_ux2e_a', routineTitle: 'Sessione A' });
      const secondSession = makeExecutedSession({ id: 'sess_ux2e_b', routineTitle: 'Sessione B' });
      localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, JSON.stringify(firstSession));

      const Harness: React.FC = () => {
        const w = useWorkout();
        return (
          <div>
            <button
              type="button"
              onClick={() => w.updateActiveSession(() => secondSession)}
            >
              Passa a Sessione B
            </button>
            <ActiveWorkoutView />
          </div>
        );
      };

      renderWithProviders(<Harness />);

      // Apertura 1 -> crea bozza non applicata e chiudi
      fireEvent.click(screen.getByRole('button', { name: /^Metcon \/ WOD/i }));
      const wsA1 = screen.getByRole('dialog', { name: 'Metcon della Sessione' });
      fireEvent.click(within(wsA1).getByRole('tab', { name: /Crea \/ Modifica/i }));
      fireEvent.click(within(wsA1).getByTestId('workspace-editor-create-draft'));
      fireEvent.change(within(wsA1).getByTestId('workspace-editor-title'), {
        target: { value: 'Bozza Scartata A' }
      });
      fireEvent.click(within(wsA1).getByRole('button', { name: 'Chiudi Metcon' }));

      // Apertura 2 sulla stessa sessione -> deve ripartire pulita (nessuna bozza fantasma)
      fireEvent.click(screen.getByRole('button', { name: /^Metcon \/ WOD/i }));
      const wsA2 = screen.getByRole('dialog', { name: 'Metcon della Sessione' });
      expect(within(wsA2).getByTestId('workspace-empty-proposal')).toBeInTheDocument();

      // Cambio sessione mentre ActiveWorkoutView è montato
      fireEvent.click(within(wsA2).getByRole('button', { name: 'Chiudi Metcon' }));
      fireEvent.click(screen.getByRole('button', { name: 'Passa a Sessione B' }));
      fireEvent.click(screen.getByRole('button', { name: /^Metcon \/ WOD/i }));
      const wsB = screen.getByRole('dialog', { name: 'Metcon della Sessione' });
      expect(within(wsB).getByText(/Sessione B/i)).toBeInTheDocument();
      expect(within(wsB).getByTestId('workspace-empty-proposal')).toBeInTheDocument();
    });
  });

  describe('4. Routine Creator (metcon_only) e stack LIFO', () => {
    it('crea una scheda solo METCON vuota, apre RoutineEditorModal su tab Metcon e auto-apre il Workspace in Crea / Modifica', () => {
      renderWithProviders(<RoutinesView onStartSession={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: 'Nuova' }));
      const creator = screen.getByRole('dialog', { name: 'Crea Nuova Scheda' });
      expect(creator).toHaveAttribute('aria-modal', 'true');

      fireEvent.click(within(creator).getByRole('button', { name: /Crea da Zero/i }));
      fireEvent.click(
        within(creator).getByRole('button', { name: /Solo Conditioning \/ Metcon/i })
      );
      fireEvent.click(
        within(creator).getByRole('button', { name: /Crea Scheda & Apri Editor Struttura/i })
      );

      // RoutineEditorModal è sotto, MetconWorkspaceModal è sopra (stack depth 2)
      expect(getActiveModalStack()).toHaveLength(2);
      const ws = screen.getByRole('dialog', { name: 'Metcon della Scheda' });
      // Bozza veramente vuota (nessun AMRAP 12' pre-iniettato)
      expect(within(ws).getByTestId('workspace-editor-empty')).toBeInTheDocument();

      // Escape chiude solo MetconWorkspaceModal (LIFO), lasciando RoutineEditorModal su Metcon vuoto
      act(() => {
        fireEvent.keyDown(document, { key: 'Escape' });
      });
      expect(getActiveModalStack()).toHaveLength(1);
      expect(screen.getByTestId('routine-metcon-empty')).toBeInTheDocument();
    });
  });
});

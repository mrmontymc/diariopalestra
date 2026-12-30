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
  buildEmptyProtocolDraft,
  computeDraftForProtocolChange,
  computeUpdatedMovement,
  createMovementFromVariant,
  getMovementCoherenceWarning,
  inferMovementPrescriptionUnit,
  reconcileMovementForUnitChange,
  validateEditorDraftTiming
} from '../components/metconWorkspace/metconEditorUtils';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { ALL_CROSSFIT_WODS, toNavySealMetconResultLog } from '../data/navySealWorkouts';
import type {
  ExerciseVariant,
  MetconConfig,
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
import { getModalStackSnapshot } from '../components/ui/modalStack';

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

function makeSampleRoutine(id = 'routine-ux2d-1', title = 'Full Body A'): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES.find(r => !r.isRestDay) ?? DEFAULT_WEEKLY_ROUTINES[0];
  return { ...base, id, title };
}

function makeSampleSession(
  metconLog?: MetconResultLog,
  id = 'session-ux2d-1',
  routineTitle = 'Seduta Attiva'
): WorkoutSessionLog {
  return {
    id,
    routineId: 'routine-ux2d-1',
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
    executionStatus: 'started',
    movements: [
      {
        variantId: 'push_up',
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

function makeEvaluatedIntervalMetcon(): MetconResultLog {
  return {
    title: 'Intervalli Determinabili',
    type: 'interval',
    elapsedTimeSec: 0,
    roundsCompleted: 0,
    partialReps: 0,
    sensations: '',
    instructions: 'Ritmo costante',
    movements: [
      {
        name: 'Plank',
        repsOrDist: '30 s',
        prescriptionUnit: 'secondi',
        durationSec: 30
      }
    ],
    intervalSequence: {
      repeatMode: 'full_sequence',
      restMode: 'after_each_station',
      rounds: 2,
      stations: [
        {
          id: 'st-dur-1',
          order: 0,
          label: 'Stazione Plank',
          completionTrigger: 'duration',
          workSec: 30,
          restAfterSec: 15,
          movements: [
            {
              name: 'Plank',
              repsOrDist: '30 s',
              prescriptionUnit: 'secondi',
              durationSec: 30
            }
          ]
        }
      ]
    }
  };
}

function makeNonEvaluatedIntervalMetcon(): MetconResultLog {
  return {
    title: 'Intervalli Non Determinabili',
    type: 'interval',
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
          id: 'st-presc-1',
          order: 0,
          label: 'Stazione Squat',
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

const VariantArchiverHarness: React.FC<{
  variantId?: string;
  onReadyCustomId?: (id: string) => void;
}> = ({ variantId, onReadyCustomId }) => {
  const { variants, addVariant, archiveVariant } = useWorkout();
  return (
    <div className="hidden">
      <button
        type="button"
        data-testid="create-and-archive-custom"
        onClick={() => {
          const created = addVariant({
            name: 'Burpee Custom Archivio',
            parentPattern: 'custom',
            category: 'funzionale',
            muscleGroup: 'full',
            equipment: 'corpo libero',
            defaultUnit: 'ripetizioni',
            progressionRule: 'Standard',
            suggestedStepKg: 1,
            isDefaultInPdf: false,
            notes: ''
          });
          onReadyCustomId?.(created.id);
          archiveVariant(created.id);
        }}
      >
        Create and Archive
      </button>
      <button
        type="button"
        data-testid="archive-test-variant"
        onClick={() => {
          const target = variantId ? variants.find(v => v.id === variantId) : undefined;
          if (target && !target.isArchived) {
            archiveVariant(target.id);
          }
        }}
      >
        Archive Variant
      </button>
    </div>
  );
};

const VariantProviderInspector: React.FC<{
  onSnapshot: (variants: ExerciseVariant[]) => void;
}> = ({ onSnapshot }) => {
  const { variants } = useWorkout();
  React.useEffect(() => {
    onSnapshot(variants);
  }, [variants, onSnapshot]);
  return null;
};

describe('UX-2D — MetconWorkspaceModal: Editor manuale Crea / Modifica', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false
      }))
    });
  });

  afterEach(() => {
    cleanup();
    document.body.style.overflow = '';
  });

  it('1. new_empty è realmente vuoto (draftMetcon null, zero movimenti predefiniti)', () => {
    const initial = createInitialMetconWorkspaceState({
      contextMode: 'standalone',
      initialTab: 'edit'
    });
    expect(initial.draftMetcon).toBeNull();
    expect(initial.draftOrigin).toBe('new_empty');

    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="edit"
      />
    );

    expect(screen.getByTestId('workspace-editor-empty')).toBeTruthy();
    expect(screen.queryByTestId('workspace-editor-movement-0')).toBeNull();
  });

  it('2. existing con movements: [] resta vuoto e conserva la provenienza existing', () => {
    const emptyExisting: MetconResultLog = {
      title: 'Bozza Esistente Vuota',
      type: 'for_time',
      movements: [],
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: ''
    };
    const initial = createInitialMetconWorkspaceState({
      contextMode: 'planned',
      existingMetcon: emptyExisting
    });
    expect(initial.draftOrigin).toBe('existing');
    expect(initial.draftMetcon?.movements).toEqual([]);

    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={emptyExisting}
      />
    );

    expect(screen.getByTestId('workspace-editor-panel')).toBeTruthy();
    expect(screen.getByTestId('workspace-editor-no-movements')).toBeTruthy();
    expect((screen.getByTestId('workspace-editor-title') as HTMLInputElement).value).toBe(
      'Bozza Esistente Vuota'
    );
  });

  it('3. richiede la scelta esplicita del protocollo prima di creare la struttura vuota', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="edit"
      />
    );

    // INTERVAL is intentionally not offered for manual creation
    expect(screen.queryByTestId('workspace-editor-protocol-option-interval')).toBeNull();

    fireEvent.click(screen.getByTestId('workspace-editor-protocol-option-emom'));
    fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));

    expect(screen.getByTestId('workspace-editor-panel')).toBeTruthy();
    expect(screen.getByTestId('workspace-editor-no-movements')).toBeTruthy();
    expect(
      (screen.getByTestId('workspace-editor-protocol-select') as HTMLSelectElement).value
    ).toBe('emom');
    // EMOM with 0 movements displays timing alert instead of inventing defaults
    expect(screen.getByTestId('workspace-editor-emom-error')).toBeTruthy();
  });

  it('4 & 5. apre ExercisePickerModal, cerca e aggiunge un esercizio attivo', () => {
    const onStartStandaloneSession = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="edit"
        onStartStandaloneSession={onStartStandaloneSession}
      />
    );

    fireEvent.click(screen.getByTestId('workspace-editor-protocol-option-amrap'));
    fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));
    fireEvent.click(screen.getByTestId('workspace-editor-add-movement'));

    const picker = screen.getByRole('dialog', { name: /Aggiungi esercizio al Metcon/i });
    const search = within(picker).getByPlaceholderText(/Cerca/i);
    fireEvent.change(search, { target: { value: 'Air Squat' } });
    const airSquatMatches = within(picker).getAllByRole('button', { name: /Air Squat/i });
    fireEvent.click(airSquatMatches[0]);

    expect(screen.getByTestId('workspace-editor-movement-0')).toBeTruthy();
    expect(
      (screen.getByTestId('workspace-editor-mov-0-name') as HTMLInputElement).value
    ).toMatch(/air squat/i);
  });

  it('6. esclude le varianti archiviate dalle nuove selezioni in ExercisePickerModal', () => {
    renderWithProviders(
      <>
        <VariantArchiverHarness />
        <MetconWorkspaceModal
          isOpen={true}
          onClose={() => undefined}
          contextMode="standalone"
          initialTab="edit"
        />
      </>
    );

    fireEvent.click(screen.getByTestId('create-and-archive-custom'));
    fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));
    fireEvent.click(screen.getByTestId('workspace-editor-add-movement'));

    const picker = screen.getByRole('dialog', { name: /Aggiungi esercizio al Metcon/i });
    const search = within(picker).getByPlaceholderText(/Cerca/i);
    fireEvent.change(search, { target: { value: 'Burpee Custom Archivio' } });

    expect(within(picker).queryByRole('button', { name: /^Burpee Custom Archivio/i })).toBeNull();
    expect(within(picker).getByText(/Crea "Burpee Custom Archivio"/i)).toBeTruthy();
  });

  it('7. mantiene leggibile un movimento già presente anche se successivamente archiviato con badge Archiviato', () => {
    const CustomArchivedSetup: React.FC = () => {
      const { addVariant, archiveVariant } = useWorkout();
      const [createdId, setCreatedId] = React.useState<string | null>(null);

      React.useEffect(() => {
        const created = addVariant({
          name: 'Movimento Storico Archiviato',
          parentPattern: 'custom',
          category: 'funzionale',
          muscleGroup: 'full',
          equipment: 'corpo libero',
          defaultUnit: 'ripetizioni',
          progressionRule: 'Standard',
          suggestedStepKg: 1,
          isDefaultInPdf: false,
          notes: ''
        });
        setCreatedId(created.id);
        archiveVariant(created.id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);

      if (!createdId) return null;
      const existing: MetconResultLog = {
        title: 'Metcon con Archiviato',
        type: 'amrap',
        timeCapSec: 480,
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        movements: [
          {
            variantId: createdId,
            name: 'Movimento Storico Archiviato',
            repsOrDist: '15 rip',
            prescriptionUnit: 'ripetizioni',
            repsNum: 15
          }
        ]
      };

      return (
        <MetconWorkspaceModal
          isOpen={true}
          onClose={() => undefined}
          contextMode="standalone"
          existingMetcon={existing}
        />
      );
    };

    renderWithProviders(<CustomArchivedSetup />);

    expect(screen.getByTestId('workspace-editor-mov-0-archived-badge').textContent).toBe(
      'Archiviato'
    );
    expect(
      (screen.getByTestId('workspace-editor-mov-0-name') as HTMLInputElement).value
    ).toBe('Movimento Storico Archiviato');
  });

  it('8 & 28. crea un esercizio personalizzato via ExerciseFormModal e rispetta lo stack modale LIFO', () => {
    let latestVariants: ExerciseVariant[] = [];
    const onStartStandaloneSession = vi.fn();

    renderWithProviders(
      <>
        <VariantProviderInspector onSnapshot={v => (latestVariants = v)} />
        <MetconWorkspaceModal
          isOpen={true}
          onClose={() => undefined}
          contextMode="standalone"
          initialTab="edit"
          onStartStandaloneSession={onStartStandaloneSession}
        />
      </>
    );

    fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));
    fireEvent.click(screen.getByTestId('workspace-editor-add-movement'));

    const picker = screen.getByRole('dialog', { name: /Aggiungi esercizio al Metcon/i });
    const search = within(picker).getByPlaceholderText(/Cerca/i);
    fireEvent.change(search, { target: { value: 'Devil Press UX2D' } });
    fireEvent.click(within(picker).getAllByRole('button', { name: /Crea nuovo esercizio/i })[0]);

    // 3 modals stacked LIFO: Workspace -> Picker -> ExerciseFormModal
    expect(getModalStackSnapshot().length).toBe(3);

    // Pressing Escape closes ONLY the top ExerciseFormModal, leaving Picker + Workspace open
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(getModalStackSnapshot().length).toBe(2);

    // Reopen and actually create the custom exercise
    fireEvent.click(within(picker).getAllByRole('button', { name: /Crea nuovo esercizio/i })[0]);
    const formDialog = screen.getByRole('dialog', { name: /Nuovo Esercizio Personalizzato/i });
    fireEvent.click(within(formDialog).getByRole('button', { name: /Crea e aggiungi/i }));

    // Created variant exists in catalog and is appended to draft with resolved snapshot
    const created = latestVariants.find(v => v.name === 'Devil Press UX2D');
    expect(created).toBeTruthy();
    expect(screen.getByTestId('workspace-editor-movement-0')).toBeTruthy();
    expect(
      (screen.getByTestId('workspace-editor-mov-0-name') as HTMLInputElement).value
    ).toBe('Devil Press UX2D');

    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));
    const payload: MetconResultLog = onStartStandaloneSession.mock.calls[0][0];
    expect(payload.movements[0].variantId).toBe(created?.id);
    expect(payload.movements[0].semanticSnapshot?.variantResolved).toBe(true);
  });

  it('9. preserva variantId e semanticSnapshot e invalida solo se il nome viene alterato', () => {
    const airSquat = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat')!;
    const created = createMovementFromVariant(airSquat, INITIAL_EXERCISE_VARIANTS);
    expect(created.variantId).toBe('air_squat');
    expect(created.semanticSnapshot?.variantResolved).toBe(true);

    const updatedReps = computeUpdatedMovement(
      created,
      { repsNum: 20 },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(updatedReps.variantId).toBe('air_squat');
    expect(updatedReps.semanticSnapshot?.variantResolved).toBe(true);

    const renamed = computeUpdatedMovement(
      created,
      { name: 'Movimento Libero Sconosciuto' },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(renamed.variantId).toBeUndefined();
    expect(renamed.semanticSnapshot?.variantResolved).toBe(false);
  });

  it('10, 11, 12, 13 & 14. gestisce unità separate (ripetizioni, metri, calorie, secondi) e riconcilia campi senza conversioni implicite', () => {
    const airSquat = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat')!;
    const base = createMovementFromVariant(airSquat, INITIAL_EXERCISE_VARIANTS);

    // Reps
    const repsMov = computeUpdatedMovement(base, { repsNum: 15 }, INITIAL_EXERCISE_VARIANTS);
    expect(repsMov.prescriptionUnit).toBe('ripetizioni');
    expect(repsMov.repsNum).toBe(15);
    expect(repsMov.durationSec).toBeUndefined();
    expect(repsMov.distanceMeters).toBeUndefined();
    expect(repsMov.caloriesKcal).toBeUndefined();

    // Distance (meters) — never sets durationSec
    const distMov = reconcileMovementForUnitChange(repsMov, 'metri');
    expect(distMov.prescriptionUnit).toBe('metri');
    expect(distMov.distanceMeters).toBe(200);
    expect(distMov.repsNum).toBeUndefined();
    expect(distMov.durationSec).toBeUndefined();
    expect(distMov.caloriesKcal).toBeUndefined();

    const distUpdated = computeUpdatedMovement(
      distMov,
      { distanceMeters: 400 },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(distUpdated.distanceMeters).toBe(400);
    expect(distUpdated.repsOrDist).toBe('400 m');

    // Calories — never sets durationSec
    const calMov = reconcileMovementForUnitChange(distUpdated, 'calorie');
    expect(calMov.prescriptionUnit).toBe('calorie');
    expect(calMov.caloriesKcal).toBe(15);
    expect(calMov.distanceMeters).toBeUndefined();
    expect(calMov.durationSec).toBeUndefined();

    const calUpdated = computeUpdatedMovement(
      calMov,
      { caloriesKcal: 25 },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(calUpdated.caloriesKcal).toBe(25);
    expect(calUpdated.repsOrDist).toBe('25 cal');

    // Seconds — coherent durationSec
    const secMov = reconcileMovementForUnitChange(calUpdated, 'secondi');
    expect(secMov.prescriptionUnit).toBe('secondi');
    expect(secMov.durationSec).toBe(30);
    expect(secMov.caloriesKcal).toBeUndefined();
    expect(secMov.repsOrDist).toBe('30 s');

    const secUpdated = computeUpdatedMovement(
      secMov,
      { durationSec: 45 },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(secUpdated.durationSec).toBe(45);
    expect(secUpdated.repsOrDist).toBe('45 s');
    expect(getMovementCoherenceWarning(secUpdated)).toBeNull();

    // Rejects durationSec update on non-secondi unit
    const invalidDurPatch = computeUpdatedMovement(
      distUpdated,
      { durationSec: 45 },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(invalidDurPatch).toBe(distUpdated);

    // Rejects non-positive durationSec
    const zeroDurPatch = computeUpdatedMovement(
      secUpdated,
      { durationSec: 0 },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(zeroDurPatch).toBe(secUpdated);

    // Reconciles durationSec when repsOrDist changes to non-duration text
    const clearedDur = computeUpdatedMovement(
      secUpdated,
      { repsOrDist: '12 rip' },
      INITIAL_EXERCISE_VARIANTS
    );
    expect(clearedDur.durationSec).toBeUndefined();

    // Infers legacy units safely without mutating
    expect(inferMovementPrescriptionUnit({ repsOrDist: '500 m', distanceMeters: 500 })).toBe('metri');
    expect(inferMovementPrescriptionUnit({ repsOrDist: '20 cal', caloriesKcal: 20 })).toBe('calorie');
    expect(inferMovementPrescriptionUnit({ repsOrDist: '40 sec' })).toBe('secondi');
    expect(inferMovementPrescriptionUnit({ repsOrDist: '10 rip' })).toBe('ripetizioni');
  });

  it('15. consente riordino esplicito e rimozione dei movimenti', () => {
    const existing: MetconResultLog = {
      title: 'Ordine Test',
      type: 'for_time',
      targetRounds: 3,
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      movements: [
        { name: 'Primo', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni', repsNum: 10 },
        { name: 'Secondo', repsOrDist: '20 rip', prescriptionUnit: 'ripetizioni', repsNum: 20 },
        { name: 'Terzo', repsOrDist: '30 rip', prescriptionUnit: 'ripetizioni', repsNum: 30 }
      ]
    };

    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        existingMetcon={existing}
      />
    );

    // Move "Secondo" up -> becomes index 0
    fireEvent.click(screen.getByRole('button', { name: 'Sposta su movimento 2' }));
    expect(
      (screen.getByTestId('workspace-editor-mov-0-name') as HTMLInputElement).value
    ).toBe('Secondo');
    expect(
      (screen.getByTestId('workspace-editor-mov-1-name') as HTMLInputElement).value
    ).toBe('Primo');

    // Remove "Terzo" (index 2)
    fireEvent.click(screen.getByRole('button', { name: 'Rimuovi movimento 3' }));
    expect(screen.queryByTestId('workspace-editor-movement-2')).toBeNull();
  });

  it('16. gestisce parametri specifici di amrap, for_time, rounds_cap, emom, tabata e free', () => {
    const amrap = buildEmptyProtocolDraft('amrap', 'A');
    expect(amrap.timeCapSec).toBe(480);

    const forTime = buildEmptyProtocolDraft('for_time', 'FT');
    expect(forTime.timeCapSec).toBeUndefined();
    expect(forTime.targetRounds).toBe(3);

    const roundsCap = computeDraftForProtocolChange(forTime, 'rounds_cap');
    expect(roundsCap.type).toBe('rounds_cap');
    expect(roundsCap.timeCapSec).toBe(600);

    const emom = computeDraftForProtocolChange(
      {
        ...roundsCap,
        movements: [
          { name: 'Burpee', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni', repsNum: 10 },
          { name: 'Squat', repsOrDist: '15 rip', prescriptionUnit: 'ripetizioni', repsNum: 15 }
        ]
      },
      'emom'
    );
    expect(emom.type).toBe('emom');
    expect(emom.emomIntervalSec).toBe(60);
    expect(emom.emomMode).toBe('alternating_station');
    expect(emom.timeCapSec).toBe(2 * 3 * 60);

    const tabata = computeDraftForProtocolChange(emom, 'tabata');
    expect(tabata.type).toBe('tabata');
    expect(tabata.targetRounds).toBe(8);
    expect(tabata.timeCapSec).toBe(240);
    expect(tabata.emomIntervalSec).toBeUndefined();
    expect(tabata.emomMode).toBeUndefined();

    const free = computeDraftForProtocolChange(tabata, 'free');
    expect(free.type).toBe('free');
    expect(free.timeCapSec).toBeUndefined();
    expect(free.targetRounds).toBeUndefined();

    expect(validateEditorDraftTiming(buildEmptyProtocolDraft('emom')).ok).toBe(false);
    expect(validateEditorDraftTiming(tabata).ok).toBe(true);
    expect(validateEditorDraftTiming(free).ok).toBe(true);
  });

  it('17 & 18. preserva WOD con > 6 movimenti (Daniel) e time cap > 35 min (Murph)', () => {
    const daniel = ALL_CROSSFIT_WODS.find(w => w.id === 'seal_daniel')!;
    const murph = ALL_CROSSFIT_WODS.find(w => w.id === 'seal_murph')!;

    const onStartDaniel = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        existingMetcon={toNavySealMetconResultLog(daniel)}
        onStartStandaloneSession={onStartDaniel}
      />
    );
    expect(screen.getByTestId('workspace-editor-movement-6')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));
    expect((onStartDaniel.mock.calls[0][0] as MetconResultLog).movements.length).toBe(7);

    cleanup();

    const onStartMurph = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        existingMetcon={toNavySealMetconResultLog(murph)}
        onStartStandaloneSession={onStartMurph}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));
    expect((onStartMurph.mock.calls[0][0] as MetconResultLog).timeCapSec).toBe(2700);
  });

  it('19 & 20. D1: modifica metadata preserva diagnostica; modifica strutturale la invalida', () => {
    seedSpecifiedInventory();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'EMOM' }));
    fireEvent.click(screen.getByRole('button', { name: '12 min' }));
    fireEvent.click(screen.getByRole('button', { name: 'Genera proposta' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Crea / Modifica' }));
    expect(screen.getByTestId('workspace-editor-generation-diagnostics')).toBeTruthy();

    // Metadata-only edit preserves diagnostics and does NOT show manual structural badge
    fireEvent.change(screen.getByTestId('workspace-editor-title'), {
      target: { value: 'Titolo solo metadata' }
    });
    expect(screen.getByTestId('workspace-editor-generation-diagnostics')).toBeTruthy();
    expect(screen.queryByTestId('workspace-editor-manual-badge')).toBeNull();

    // Structural edit (remove movement or change protocol) invalidates D1 diagnostics
    fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
      target: { value: 'for_time' }
    });
    expect(screen.queryByTestId('workspace-editor-generation-diagnostics')).toBeNull();
    expect(screen.getByTestId('workspace-editor-manual-badge')).toBeTruthy();
  });

  it('21 & 22. INTERVAL resta in sola lettura senza promuovere prescribedDurationSec in timeCapSec e blocca salvataggio non determinabile', () => {
    const evalInterval = makeEvaluatedIntervalMetcon();
    const onStartEval = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        existingMetcon={evalInterval}
        onStartStandaloneSession={onStartEval}
      />
    );

    expect(screen.getByTestId('workspace-editor-readonly-badge')).toBeTruthy();
    expect(screen.getByTestId('workspace-editor-interval-readonly-notice')).toBeTruthy();
    expect(screen.queryByTestId('workspace-editor-add-movement')).toBeNull();
    expect(screen.queryByTestId('workspace-editor-protocol-select')).toBeNull();

    // Metadata-only edit is still permitted on INTERVAL
    fireEvent.change(screen.getByTestId('workspace-editor-title'), {
      target: { value: 'Intervalli Rinominati' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));
    const started: MetconResultLog = onStartEval.mock.calls[0][0];
    expect(started.title).toBe('Intervalli Rinominati');
    expect(started.timeCapSec).toBeUndefined();

    cleanup();

    // Non-determinable INTERVAL cannot be saved in planned mode
    const onApplyPlanned = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={makeNonEvaluatedIntervalMetcon()}
        onApplyToRoutine={onApplyPlanned}
      />
    );

    const applyBtn = screen.getByRole('button', { name: 'Applica alla scheda' }) as HTMLButtonElement;
    expect(applyBtn.disabled).toBe(true);
    expect(onApplyPlanned).not.toHaveBeenCalled();
  });

  it('23 & 24. protegge la bozza modificata prima della rigenerazione o selezione dal catalogo', () => {
    seedSpecifiedInventory();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="edit"
      />
    );

    fireEvent.click(screen.getByTestId('workspace-editor-protocol-option-amrap'));
    fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));
    fireEvent.change(screen.getByTestId('workspace-editor-title'), {
      target: { value: 'Mia Bozza Manuale' }
    });

    // Attempt regeneration from Genera tab
    fireEvent.click(screen.getByRole('tab', { name: 'Genera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rigenera proposta' }));
    expect(screen.getByTestId('workspace-overwrite-confirm')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));

    // Attempt selecting a WOD from Catalog tab
    fireEvent.click(screen.getByRole('tab', { name: 'Catalogo WOD' }));
    fireEvent.click(screen.getByTestId('catalog-wod-card-cf_fran'));
    fireEvent.click(screen.getByRole('button', { name: 'Usa questo WOD' }));
    expect(screen.getByTestId('workspace-overwrite-confirm')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));

    // Manual draft remains untouched
    fireEvent.click(screen.getByRole('tab', { name: 'Crea / Modifica' }));
    expect((screen.getByTestId('workspace-editor-title') as HTMLInputElement).value).toBe(
      'Mia Bozza Manuale'
    );
  });

  it('25. conserva la bozza manuale navigando tra tutte e tre le tab', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="edit"
      />
    );

    fireEvent.click(screen.getByTestId('workspace-editor-protocol-option-for_time'));
    fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));
    fireEvent.change(screen.getByTestId('workspace-editor-title'), {
      target: { value: 'Round Trip WOD' }
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Catalogo WOD' }));
    expect(screen.getByTestId('workspace-catalog-list')).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Genera' }));
    expect(within(screen.getByTestId('workspace-proposal-card')).getByRole('heading').textContent).toBe(
      'Round Trip WOD'
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Crea / Modifica' }));
    expect((screen.getByTestId('workspace-editor-title') as HTMLInputElement).value).toBe(
      'Round Trip WOD'
    );
  });

  it('26 & 27. applica la bozza in standalone, planned ed executed proteggendo le evidenze di esecuzione', () => {
    // 1. Standalone
    const onStartStandalone = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="standalone"
        initialTab="edit"
        onStartStandaloneSession={onStartStandalone}
      />
    );
    fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));
    fireEvent.change(screen.getByTestId('workspace-editor-title'), {
      target: { value: 'Standalone Manuale' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Avvia sessione' }));
    expect(onStartStandalone).toHaveBeenCalledTimes(1);
    expect((onStartStandalone.mock.calls[0][0] as MetconResultLog).title).toBe('Standalone Manuale');

    cleanup();

    // 2. Planned
    const onApplyPlanned = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="planned"
        routine={makeSampleRoutine('r-plan-1')}
        initialTab="edit"
        onApplyToRoutine={onApplyPlanned}
      />
    );
    fireEvent.click(screen.getByTestId('workspace-editor-create-draft'));
    fireEvent.change(screen.getByTestId('workspace-editor-title'), {
      target: { value: 'Planned Manuale' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Applica alla scheda' }));
    expect(onApplyPlanned).toHaveBeenCalledTimes(1);
    expect(onApplyPlanned.mock.calls[0][0]).toBe('r-plan-1');
    expect((onApplyPlanned.mock.calls[0][1] as MetconConfig).title).toBe('Planned Manuale');

    cleanup();

    // 3. Executed (never shows "Avvia sessione", preserves execution evidence on in-place edit)
    const onUpdateExecuted = vi.fn();
    const executed = makeExecutedMetconWithEvidence();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => undefined}
        contextMode="executed"
        session={makeSampleSession(executed)}
        existingMetcon={executed}
        onUpdateActiveSessionMetcon={onUpdateExecuted}
      />
    );

    expect(screen.queryByRole('button', { name: 'Avvia sessione' })).toBeNull();
    fireEvent.change(screen.getByTestId('workspace-editor-title'), {
      target: { value: 'AMRAP Aggiornato' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Applica alla sessione' }));
    expect(onUpdateExecuted).toHaveBeenCalledTimes(1);
    const updated: MetconResultLog = onUpdateExecuted.mock.calls[0][0];
    expect(updated.title).toBe('AMRAP Aggiornato');
    expect(updated.elapsedTimeSec).toBe(280);
    expect(updated.roundsCompleted).toBe(2);
    expect(updated.partialReps).toBe(7);

    cleanup();

    // 4. Reducer confirms execution evidence protection on replace
    const state = createInitialMetconWorkspaceState({
      contextMode: 'executed',
      existingMetcon: executed
    });
    const blocked = metconWorkspaceReducer(state, {
      type: 'CLEAR_DRAFT_TO_EMPTY'
    });
    expect(blocked.lastBlockedReason).toBe('execution_evidence_protected');
    expect(blocked.draftMetcon?.title).toBe('AMRAP Eseguito');
  });
});

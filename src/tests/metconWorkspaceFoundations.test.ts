// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type {
  MetconConfig,
  MetconMovementItem,
  MetconResultLog,
  WorkoutRoutine
} from '../types/workout';
import type {
  MetconCompletionRecord,
  MetconIntervalExecutionState,
  MetconIntervalSequenceSpec
} from '../types/metconDomain';
import type {
  GeneratedMetcon,
  IntervalGeneratedMetcon
} from '../utils/metconGenerator';
import {
  createMetconGenerationOptionsSnapshot,
  type MetconUiDiagnosticsState
} from '../utils/metconUiOptions';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  areIntervalSequencesEqual,
  areRoutineMetconContextSnapshotsEqual,
  computeNextRoutineMetconForTypeChange,
  createRoutineMetconContextSnapshot,
  hasMetconExecutionEvidence,
  hasStructuralMetconConfigChange,
  hasStructuralMetconMovementChange,
  hasStructuralMovementChange,
  resolveIntervalTimeCapSecForEdit,
  sanitizeExplicitPositiveTimeCapSec
} from '../utils/metconContextLifecycle';
import {
  areIntervalSequencesEqual as routineReExportAreIntervalSequencesEqual,
  areRoutineMetconContextSnapshotsEqual as routineReExportAreSnapshotsEqual,
  computeNextRoutineMetconForTypeChange as routineReExportComputeTypeChange,
  createRoutineMetconContextSnapshot as routineReExportCreateSnapshot,
  hasStructuralMetconConfigChange as routineReExportHasConfigChange,
  hasStructuralMetconMovementChange as routineReExportHasMetconMovChange
} from '../components/RoutineEditorModal';
import {
  hasMetconExecutionEvidence as customizerReExportHasEvidence,
  hasStructuralMovementChange as customizerReExportHasMovChange,
  resolveIntervalTimeCapSecForEdit as customizerReExportResolveIntervalCap
} from '../components/MetconCustomizerModal';
import {
  canCustomizeWorkspaceProposal,
  createInitialMetconWorkspaceState,
  isWorkspaceProposalStale,
  metconWorkspaceReducer
} from '../utils/metconWorkspaceState';
import {
  applyExecutedSessionMetcon,
  applyPlannedMetconToRoutine,
  applyStandaloneMetcon,
  cloneMetconResultLogPreservingEmpty,
  convertWorkspaceDraftToMetconConfig
} from '../utils/metconWorkspaceAdapter';

function makeMovement(overrides: Partial<MetconMovementItem> = {}): MetconMovementItem {
  return {
    variantId: 'push-up',
    name: 'Push-up',
    repsOrDist: '10 reps',
    prescriptionUnit: 'ripetizioni',
    repsNum: 10,
    ...overrides
  };
}

function makeAmrapLog(overrides: Partial<MetconResultLog> = {}): MetconResultLog {
  return {
    title: 'AMRAP 10',
    type: 'amrap',
    movements: [makeMovement()],
    roundsCompleted: 0,
    partialReps: 0,
    elapsedTimeSec: 0,
    sensations: '',
    instructions: 'Ritmo costante',
    timeCapSec: 600,
    ...overrides
  };
}

function makeRoutine(overrides: Partial<WorkoutRoutine> = {}): WorkoutRoutine {
  return {
    id: 'routine-1',
    title: 'Giorno A',
    dayLabel: 'Lunedì',
    dayKey: 'lun',
    orderCode: 'A - B',
    subtitle: 'Test',
    description: 'Routine di test',
    superSets: [],
    standaloneExercises: [],
    ...overrides
  };
}

function makeMockDiagnostics(): MetconUiDiagnosticsState {
  return {
    profileId: 'metabolic_threshold',
    profileSource: 'explicit_user',
    filteredUnsupportedProfileFormats: [],
    generationOutcome: {
      status: 'complete',
      isComplete: true,
      label: 'Completa'
    },
    protocolCoherence: null,
    temporalFeasibility: null,
    engineCapabilityLimit: null,
    fallbackInfo: null,
    additionalNotes: []
  };
}

function makeMockGeneratedAmrap(overrides: Partial<GeneratedMetcon> = {}): GeneratedMetcon {
  const mov = makeMovement();
  return {
    id: 'gen-amrap-1',
    status: 'complete',
    title: 'AMRAP Generato 10',
    type: 'amrap',
    timeCapSec: 600,
    functionalCount: 1,
    cardioMovement: mov,
    functionalMovements: [],
    allMovements: [mov],
    instructions: 'Spinta controllata',
    generationMetadata: {
      seed: 'seed-abc',
      rulesVersion: '2.3.0',
      generatedAt: 1700000000000,
      catalogFingerprint: 'fp-test'
    },
    ...overrides
  } as GeneratedMetcon;
}

function makeTimedIntervalSequence(): MetconIntervalSequenceSpec {
  return {
    repeatMode: 'full_sequence',
    rounds: 2,
    restMode: 'after_each_station',
    includeFinalRest: false,
    stations: [
      {
        id: 'st-1',
        order: 0,
        label: 'Lavoro 1',
        completionTrigger: 'duration',
        workSec: 40,
        restAfterSec: 20,
        movements: [makeMovement({ name: 'Air Squat', variantId: 'air-squat' })]
      },
      {
        id: 'st-2',
        order: 1,
        label: 'Lavoro 2',
        completionTrigger: 'duration',
        workSec: 40,
        restAfterSec: 20,
        movements: [makeMovement({ name: 'Push-up', variantId: 'push-up' })]
      }
    ]
  };
}

function makeNonDeterministicIntervalSequence(): MetconIntervalSequenceSpec {
  return {
    repeatMode: 'full_sequence',
    rounds: 2,
    restMode: 'after_each_station',
    includeFinalRest: false,
    stations: [
      {
        id: 'st-rx-1',
        order: 0,
        label: 'Stazione a reps',
        completionTrigger: 'prescription',
        restAfterSec: 20,
        movements: [makeMovement({ name: 'Burpee', variantId: 'burpee', repsOrDist: '12 reps' })]
      }
    ]
  };
}

function makeIntervalStateFixture(): MetconIntervalExecutionState {
  return {
    currentRound: 1,
    currentStationId: 'st-1',
    currentStationOrder: 0,
    currentStationRepetition: 1,
    cursorIndex: 0,
    phase: 'work',
    phaseRemainingSec: 25,
    phaseDurationSec: 40,
    stationResults: [
      {
        stepIndex: 0,
        stationId: 'st-1',
        stationOrder: 0,
        roundNumber: 1,
        stationRepetition: 1,
        totalStationRepetitions: 1,
        completionTrigger: 'duration',
        status: 'confirmed_manual',
        actualWorkSec: 40,
        completedAtMs: 1700000040000
      }
    ]
  };
}

function makeCompletionRecordFixture(): MetconCompletionRecord {
  return {
    timerOutcome: 'protocol_finished',
    completionState: 'completed',
    evidenceKind: 'objective_complete',
    manualConfirmationApplied: false,
    roundsCompleted: 4,
    partialReps: 7,
    finishedBeforeCap: false
  };
}

describe('UX-2A — metconWorkspaceFoundations', () => {
  it('1. transizioni tra generate, catalog ed edit senza effetti collaterali', () => {
    let state = createInitialMetconWorkspaceState({ contextMode: 'standalone' });
    expect(state.activeTab).toBe('generate');
    expect(state.draftOrigin).toBe('new_empty');
    expect(state.draftMetcon).toBeNull();
    expect(canCustomizeWorkspaceProposal(state)).toBe(false);

    state = metconWorkspaceReducer(state, { type: 'SWITCH_TAB', tab: 'catalog' });
    expect(state.activeTab).toBe('catalog');
    expect(state.draftOrigin).toBe('new_empty');

    state = metconWorkspaceReducer(state, { type: 'SWITCH_TAB', tab: 'edit' });
    expect(state.activeTab).toBe('edit');
    expect(state.draftMetcon).toBeNull();

    state = metconWorkspaceReducer(state, { type: 'SWITCH_TAB', tab: 'generate' });
    expect(state.activeTab).toBe('generate');
  });

  it('2. apertura new_empty (0 movimenti, nessuna iniezione di default) vs existing', () => {
    const emptyState = createInitialMetconWorkspaceState({ contextMode: 'planned' });
    expect(emptyState.draftOrigin).toBe('new_empty');
    expect(emptyState.draftMetcon).toBeNull();
    expect(emptyState.activeTab).toBe('generate');
    expect(emptyState.initialHadExecutionEvidence).toBe(false);

    const existing = makeAmrapLog({ title: 'Esistente', movements: [makeMovement()] });
    const existingState = createInitialMetconWorkspaceState({
      contextMode: 'executed',
      existingMetcon: existing
    });
    expect(existingState.draftOrigin).toBe('existing');
    expect(existingState.activeTab).toBe('edit');
    expect(existingState.draftMetcon?.title).toBe('Esistente');
    expect(existingState.draftMetcon?.movements).toHaveLength(1);
    // Cloned, not shared reference
    expect(existingState.draftMetcon).not.toBe(existing);
    expect(existingState.draftMetcon?.movements).not.toBe(existing.movements);
  });

  it('3. preserva array movements vuoto su METCON esistente senza iniettare esercizi', () => {
    const existingEmptyMovements = makeAmrapLog({ title: 'Vuoto', movements: [] });
    const state = createInitialMetconWorkspaceState({
      contextMode: 'planned',
      existingMetcon: existingEmptyMovements
    });

    expect(state.draftOrigin).toBe('existing');
    expect(state.draftMetcon?.movements).toEqual([]);
    expect(state.draftMetcon?.movements).toHaveLength(0);

    const cloned = cloneMetconResultLogPreservingEmpty(existingEmptyMovements);
    expect(cloned.movements).toEqual([]);
    expect(cloned.movements).not.toBe(existingEmptyMovements.movements);

    const fromCatalog = metconWorkspaceReducer(state, {
      type: 'SELECT_WOD_CATALOG_METCON',
      metcon: makeAmrapLog({ title: 'Catalogo Vuoto', movements: [] }),
      switchToEdit: true
    });
    expect(fromCatalog.draftOrigin).toBe('wod_catalog');
    expect(fromCatalog.draftMetcon?.movements).toEqual([]);
  });

  it('4. preserva proposta, filtri, opzioni e diagnostica cambiando tab', () => {
    const gen = makeMockGeneratedAmrap();
    const diag = makeMockDiagnostics();
    let state = createInitialMetconWorkspaceState({
      contextMode: 'standalone',
      initialFilters: { durationFilter: 10, typeFilter: 'amrap' },
      initialOptions: {
        profileId: 'metabolic_threshold',
        intensity: 'challenging',
        userLevel: 'intermediate'
      }
    });

    state = metconWorkspaceReducer(state, {
      type: 'COMMIT_GENERATED_PROPOSAL',
      generated: gen,
      draftMetcon: makeAmrapLog({
        title: gen.title,
        generationMetadata: gen.generationMetadata
      }),
      diagnostics: diag
    });

    expect(state.proposalRevision).toBe(1);
    expect(state.diagnostics).toBe(diag);
    expect(state.lastGeneratedResult).toBe(gen);

    state = metconWorkspaceReducer(state, { type: 'SWITCH_TAB', tab: 'catalog' });
    state = metconWorkspaceReducer(state, { type: 'SWITCH_TAB', tab: 'edit' });
    state = metconWorkspaceReducer(state, { type: 'SWITCH_TAB', tab: 'generate' });

    expect(state.generatorFilters.durationFilter).toBe(10);
    expect(state.generatorFilters.typeFilter).toBe('amrap');
    expect(state.generatorOptions.profileId).toBe('metabolic_threshold');
    expect(state.lastGeneratedResult).toBe(gen);
    expect(state.diagnostics).toBe(diag);
    expect(state.generationMetadata).toEqual(gen.generationMetadata);
    expect(state.proposalRevision).toBe(1);
  });

  it('5. invalidazione D1 su modifica strutturale e protezione read-only per INTERVAL', () => {
    const gen = makeMockGeneratedAmrap();
    const diag = makeMockDiagnostics();
    let state = createInitialMetconWorkspaceState({ contextMode: 'planned' });
    state = metconWorkspaceReducer(state, {
      type: 'COMMIT_GENERATED_PROPOSAL',
      generated: gen,
      draftMetcon: makeAmrapLog({
        title: gen.title,
        generationMetadata: gen.generationMetadata
      }),
      diagnostics: diag,
      switchToEdit: true
    });

    const edited = makeAmrapLog({
      title: gen.title,
      timeCapSec: 720,
      movements: [makeMovement({ repsOrDist: '15 reps', repsNum: 15 })]
    });
    state = metconWorkspaceReducer(state, {
      type: 'UPDATE_DRAFT_STRUCTURE',
      nextDraft: edited
    });

    expect(state.hasStructuralManualEdits).toBe(true);
    expect(state.diagnostics).toBeNull();
    expect(state.proposalOptionsSnapshot).toBeNull();
    expect(state.proposalContextSnapshot).toBeNull();
    expect(state.generationMetadata).toBeNull();
    expect(state.lastGeneratedResult).toBeNull();
    expect(state.isProposalStale).toBe(false);

    // INTERVAL read-only protection + timeCapSec sanitization
    const intervalSeq = makeTimedIntervalSequence();
    const intervalLog: MetconResultLog = {
      title: 'Intervalli',
      type: 'interval',
      movements: intervalSeq.stations.flatMap(st => st.movements),
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      timeCapSec: Number.NaN, // invalid -> sanitized away
      intervalSequence: intervalSeq
    };
    let intervalState = createInitialMetconWorkspaceState({
      contextMode: 'planned',
      existingMetcon: intervalLog
    });
    expect(intervalState.draftMetcon?.timeCapSec).toBeUndefined();

    const attemptedMutation: MetconResultLog = {
      ...intervalLog,
      type: 'amrap',
      timeCapSec: 600
    };
    intervalState = metconWorkspaceReducer(intervalState, {
      type: 'UPDATE_DRAFT_STRUCTURE',
      nextDraft: attemptedMutation
    });
    expect(intervalState.lastBlockedReason).toBe('interval_read_only');
    expect(intervalState.draftMetcon?.type).toBe('interval');
    expect(intervalState.draftMetcon?.intervalSequence).toEqual(intervalSeq);
  });

  it('6. preserva diagnostica e metadata su modifiche non strutturali (title, instructions, sensations)', () => {
    const gen = makeMockGeneratedAmrap();
    const diag = makeMockDiagnostics();
    let state = createInitialMetconWorkspaceState({ contextMode: 'planned' });
    state = metconWorkspaceReducer(state, {
      type: 'COMMIT_GENERATED_PROPOSAL',
      generated: gen,
      draftMetcon: makeAmrapLog({
        title: gen.title,
        instructions: gen.instructions,
        generationMetadata: gen.generationMetadata
      }),
      diagnostics: diag
    });

    state = metconWorkspaceReducer(state, {
      type: 'UPDATE_DRAFT_METADATA',
      patch: {
        title: 'Titolo Rinominato',
        instructions: 'Note personali',
        sensations: 'Ottime'
      }
    });

    expect(state.draftMetcon?.title).toBe('Titolo Rinominato');
    expect(state.draftMetcon?.instructions).toBe('Note personali');
    expect(state.draftMetcon?.sensations).toBe('Ottime');
    expect(state.diagnostics).toBe(diag);
    expect(state.generationMetadata).toEqual(gen.generationMetadata);
    expect(state.hasStructuralManualEdits).toBe(false);
    expect(state.proposalOptionsSnapshot).not.toBeNull();
  });

  it('7. staleness D3 su cambio filtri/opzioni/contesto senza rigenerazione automatica', () => {
    const baseInventory = createMetconInventoryFromPreset('bodyweight_only');
    const otherInventory = createMetconInventoryFromPreset('full_gym');
    const routine = makeRoutine();
    const baseOptions = {
      profileId: 'metabolic_threshold' as const,
      intensity: 'challenging' as const,
      userLevel: 'intermediate' as const
    };
    const baseContext = createRoutineMetconContextSnapshot({
      routine,
      genOptions: baseOptions,
      inventory: baseInventory,
      playedVolleyballFriday: false,
      variants: INITIAL_EXERCISE_VARIANTS.slice(0, 5)
    });
    const changedContext = createRoutineMetconContextSnapshot({
      routine,
      genOptions: baseOptions,
      inventory: otherInventory,
      playedVolleyballFriday: true,
      variants: INITIAL_EXERCISE_VARIANTS.slice(0, 5)
    });

    const gen = makeMockGeneratedAmrap();
    let state = createInitialMetconWorkspaceState({
      contextMode: 'planned',
      initialOptions: baseOptions,
      initialFilters: { durationFilter: 10 },
      currentContextSnapshot: baseContext
    });

    state = metconWorkspaceReducer(state, {
      type: 'COMMIT_GENERATED_PROPOSAL',
      generated: gen,
      draftMetcon: makeAmrapLog({ title: gen.title }),
      diagnostics: makeMockDiagnostics(),
      optionsSnapshot: createMetconGenerationOptionsSnapshot({
        ...baseOptions,
        durationFilter: 10,
        functionalCountFilter: 'random',
        typeFilter: 'random',
        bodyweightOnlyFilter: false
      }),
      contextSnapshot: baseContext
    });

    expect(isWorkspaceProposalStale(state)).toBe(false);

    // Filter change -> stale, proposal preserved
    state = metconWorkspaceReducer(state, {
      type: 'UPDATE_GENERATOR_FILTERS',
      patch: { durationFilter: 15 }
    });
    expect(isWorkspaceProposalStale(state)).toBe(true);
    expect(state.lastGeneratedResult).toBe(gen);
    expect(state.proposalRevision).toBe(1);

    // Revert filter -> fresh again
    state = metconWorkspaceReducer(state, {
      type: 'UPDATE_GENERATOR_FILTERS',
      patch: { durationFilter: 10 }
    });
    expect(isWorkspaceProposalStale(state)).toBe(false);

    // Context change -> stale, no auto-regeneration
    state = metconWorkspaceReducer(state, {
      type: 'MARK_CONTEXT_CHANGED',
      contextSnapshot: changedContext
    });
    expect(isWorkspaceProposalStale(state)).toBe(true);
    expect(state.proposalRevision).toBe(1);
    expect(state.lastGeneratedResult).toBe(gen);
  });

  it('8. separazione adapter standalone / planned / executed + Salva in scheda post-edit + gate INTERVAL', () => {
    const startMetconWorkout = vi.fn();
    const applyMetconToRoutine = vi.fn();
    const updateActiveSessionMetcon = vi.fn();

    // Standalone
    const gen = makeMockGeneratedAmrap();
    const standaloneRes = applyStandaloneMetcon({
      draft: makeAmrapLog({ title: 'Titolo Custom' }),
      draftOrigin: 'generated',
      hasStructuralManualEdits: false,
      lastGeneratedResult: gen,
      variants: INITIAL_EXERCISE_VARIANTS,
      sessionTitle: 'Sessione Extra',
      callbacks: { startMetconWorkout }
    });
    expect(standaloneRes.ok).toBe(true);
    expect(startMetconWorkout).toHaveBeenCalledTimes(1);
    expect(startMetconWorkout.mock.calls[0][0].title).toBe('Titolo Custom');
    expect(startMetconWorkout.mock.calls[0][1]).toBe('Sessione Extra');
    expect(applyMetconToRoutine).not.toHaveBeenCalled();

    // Planned after Genera -> Modifica (uses edited draft, NOT stale lastGeneratedResult)
    const editedDraft = makeAmrapLog({
      title: 'AMRAP Modificato',
      timeCapSec: 720,
      movements: [makeMovement({ name: 'Pull-up', repsOrDist: '8 reps', repsNum: 8 })]
    });
    const plannedEditedRes = applyPlannedMetconToRoutine({
      routineId: 'routine-1',
      draft: editedDraft,
      draftOrigin: 'generated',
      hasStructuralManualEdits: true,
      lastGeneratedResult: gen,
      variants: INITIAL_EXERCISE_VARIANTS,
      callbacks: { applyMetconToRoutine }
    });
    expect(plannedEditedRes.ok).toBe(true);
    expect(applyMetconToRoutine).toHaveBeenCalledTimes(1);
    const savedConfig = applyMetconToRoutine.mock.calls[0][1] as MetconConfig;
    expect(savedConfig.title).toBe('AMRAP Modificato');
    expect(savedConfig.timeCapSec).toBe(720);
    expect(savedConfig.durationSec).toBe(720);
    expect(savedConfig.movements[0].name).toBe('Pull-up');

    // Planned INTERVAL deterministic -> persists exact prescribedDurationSec without copying to timeCapSec
    const timedSeq = makeTimedIntervalSequence(); // 2 rounds * (40+20+40+20) - final 20 = 220s
    const timedIntervalDraft: MetconResultLog = {
      title: 'EMOM/Interval Test',
      type: 'interval',
      movements: timedSeq.stations.flatMap(st => st.movements),
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      intervalSequence: timedSeq
    };
    const intervalOk = convertWorkspaceDraftToMetconConfig({
      draft: timedIntervalDraft,
      draftOrigin: 'existing',
      hasStructuralManualEdits: false,
      fallbackId: 'int-ok-1'
    });
    expect(intervalOk.ok).toBe(true);
    if (intervalOk.ok) {
      expect(intervalOk.value.durationSec).toBe(220);
      expect(intervalOk.value.timeCapSec).toBeUndefined();
    }

    // Planned INTERVAL non-deterministic with explicit timeCapSec -> rejected without sentinel 0
    const nonDetSeq = makeNonDeterministicIntervalSequence();
    const nonDetDraft: MetconResultLog = {
      title: 'Interval Non Deterministico',
      type: 'interval',
      movements: nonDetSeq.stations.flatMap(st => st.movements),
      roundsCompleted: 0,
      partialReps: 0,
      elapsedTimeSec: 0,
      sensations: '',
      timeCapSec: 600,
      intervalSequence: nonDetSeq
    };
    const intervalRejected = convertWorkspaceDraftToMetconConfig({
      draft: nonDetDraft,
      draftOrigin: 'existing',
      hasStructuralManualEdits: false
    });
    expect(intervalRejected.ok).toBe(false);
    if (!intervalRejected.ok) {
      expect(intervalRejected.code).toBe('interval_not_persistable');
    }

    // Generated INTERVAL flagged isPersistableToRoutine: false -> rejected by toMetconConfig gate
    const unpersistableGen = {
      id: 'gen-int-nonpersist',
      status: 'complete',
      title: 'Interval Non Persistibile',
      type: 'interval',
      intervalSequence: nonDetSeq,
      allMovements: nonDetSeq.stations.flatMap(st => st.movements),
      instructions: '',
      isPersistableToRoutine: false,
      persistenceBlockReason: 'Durata non deterministica',
      timeCapSec: 600
    } as unknown as IntervalGeneratedMetcon;
    const genIntervalRejected = convertWorkspaceDraftToMetconConfig({
      draft: nonDetDraft,
      draftOrigin: 'generated',
      hasStructuralManualEdits: false,
      lastGeneratedResult: unpersistableGen,
      variants: INITIAL_EXERCISE_VARIANTS
    });
    expect(genIntervalRejected.ok).toBe(false);
    if (!genIntervalRejected.ok) {
      expect(genIntervalRejected.code).toBe('interval_not_persistable');
    }

    // Executed adapter never calls startMetconWorkout
    const executedRes = applyExecutedSessionMetcon({
      draft: makeAmrapLog({ title: 'Nuovo' }),
      sourceAction: 'replace',
      draftOrigin: 'wod_catalog',
      callbacks: { updateActiveSessionMetcon }
    });
    expect(executedRes.ok).toBe(true);
    expect(updateActiveSessionMetcon).toHaveBeenCalledTimes(1);
    expect(startMetconWorkout).toHaveBeenCalledTimes(1); // unchanged!
  });

  it('9. protezione evidenze di esecuzione e preservazione runtime in modalità executed', () => {
    const updateActiveSessionMetcon = vi.fn();
    const intervalSeq = makeTimedIntervalSequence();
    const intervalState = makeIntervalStateFixture();
    const completionRecord = makeCompletionRecordFixture();

    const executedMetcon: MetconResultLog = {
      title: 'Interval Attivo',
      type: 'interval',
      movements: intervalSeq.stations.flatMap(st => st.movements),
      roundsCompleted: 4,
      partialReps: 7,
      elapsedTimeSec: 185,
      sensations: 'Intenso ma controllato',
      executionStatus: 'started',
      finishedBeforeCap: false,
      intervalSequence: intervalSeq,
      intervalState,
      completionRecord
    };

    expect(hasMetconExecutionEvidence(executedMetcon)).toBe(true);

    // Reducer guard blocks unconfirmed replacement
    let wsState = createInitialMetconWorkspaceState({
      contextMode: 'executed',
      existingMetcon: executedMetcon
    });
    expect(wsState.initialHadExecutionEvidence).toBe(true);
    wsState = metconWorkspaceReducer(wsState, {
      type: 'SELECT_WOD_CATALOG_METCON',
      metcon: makeAmrapLog({ title: 'Sostituto' })
    });
    expect(wsState.lastBlockedReason).toBe('execution_evidence_protected');
    expect(wsState.draftMetcon?.title).toBe('Interval Attivo');

    // Adapter guard blocks unconfirmed replacement
    const blockedReplace = applyExecutedSessionMetcon({
      currentSessionMetcon: executedMetcon,
      draft: makeAmrapLog({ title: 'Sostituto' }),
      sourceAction: 'replace',
      draftOrigin: 'wod_catalog',
      callbacks: { updateActiveSessionMetcon }
    });
    expect(blockedReplace.ok).toBe(false);
    if (!blockedReplace.ok) {
      expect(blockedReplace.code).toBe('execution_evidence_protected');
    }
    expect(updateActiveSessionMetcon).not.toHaveBeenCalled();

    // In-place edit preserves elapsedTimeSec, roundsCompleted, partialReps, sensations, completionRecord, intervalState
    const editRes = applyExecutedSessionMetcon({
      currentSessionMetcon: executedMetcon,
      draft: {
        ...executedMetcon,
        title: 'Interval Rinominato',
        elapsedTimeSec: 0,
        roundsCompleted: 0,
        partialReps: 0,
        sensations: '',
        intervalState: undefined,
        completionRecord: undefined
      },
      sourceAction: 'edit',
      draftOrigin: 'existing',
      callbacks: { updateActiveSessionMetcon }
    });
    expect(editRes.ok).toBe(true);
    expect(updateActiveSessionMetcon).toHaveBeenCalledTimes(1);
    const updated = updateActiveSessionMetcon.mock.calls[0][0] as MetconResultLog;
    expect(updated.title).toBe('Interval Rinominato');
    expect(updated.elapsedTimeSec).toBe(185);
    expect(updated.roundsCompleted).toBe(4);
    expect(updated.partialReps).toBe(7);
    expect(updated.sensations).toBe('Intenso ma controllato');
    expect(updated.completionRecord).toEqual(completionRecord);
    expect(updated.intervalState).toEqual(intervalState);
  });

  it('10. compatibilità re-export da RoutineEditorModal e MetconCustomizerModal e semantica distinta', () => {
    // Referential identity of re-exports
    expect(routineReExportCreateSnapshot).toBe(createRoutineMetconContextSnapshot);
    expect(routineReExportAreSnapshotsEqual).toBe(areRoutineMetconContextSnapshotsEqual);
    expect(routineReExportHasMetconMovChange).toBe(hasStructuralMetconMovementChange);
    expect(routineReExportAreIntervalSequencesEqual).toBe(areIntervalSequencesEqual);
    expect(routineReExportHasConfigChange).toBe(hasStructuralMetconConfigChange);
    expect(routineReExportComputeTypeChange).toBe(computeNextRoutineMetconForTypeChange);

    expect(customizerReExportHasMovChange).toBe(hasStructuralMovementChange);
    expect(customizerReExportHasEvidence).toBe(hasMetconExecutionEvidence);
    expect(customizerReExportResolveIntervalCap).toBe(resolveIntervalTimeCapSecForEdit);

    // Deliberately distinct semantics between Routine and Customizer movement comparators
    const movA = makeMovement({ variantId: 'push-up', repsNum: 10 });
    const movB = makeMovement({ variantId: 'other-push-up', repsNum: 10 });
    expect(hasStructuralMetconMovementChange(movA, movB)).toBe(true);
    expect(hasStructuralMovementChange(movA, movB)).toBe(false);

    // MCP-3-F timeCapSec sanitization
    expect(sanitizeExplicitPositiveTimeCapSec(600)).toBe(600);
    expect(sanitizeExplicitPositiveTimeCapSec(0)).toBeUndefined();
    expect(sanitizeExplicitPositiveTimeCapSec(-10)).toBeUndefined();
    expect(sanitizeExplicitPositiveTimeCapSec(Number.NaN)).toBeUndefined();
    expect(sanitizeExplicitPositiveTimeCapSec(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(sanitizeExplicitPositiveTimeCapSec(null)).toBeUndefined();
    expect(resolveIntervalTimeCapSecForEdit({ type: 'amrap', timeCapSec: 600 })).toBeUndefined();
    expect(resolveIntervalTimeCapSecForEdit({ type: 'interval', timeCapSec: 600 })).toBe(600);
    expect(resolveIntervalTimeCapSecForEdit({ type: 'interval', timeCapSec: 0 })).toBeUndefined();
  });
});

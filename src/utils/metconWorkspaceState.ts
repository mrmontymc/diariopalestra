/**
 * Pure state model and deterministic reducer for the unified METCON Workspace (UX-2A).
 *
 * Strictly free of React, DOM, Context, localStorage, and generator calls.
 * Preserves UX-1-R1 binding decisions:
 * - Three equal tabs: `'generate' | 'catalog' | 'edit'`.
 * - Three contexts: `'standalone' | 'planned' | 'executed'`.
 * - Zero auto-generation on open, tab switch, filter change, option change, or context change.
 * - New METCON is truly empty (`new_empty`: `draftMetcon: null`, zero default movements).
 * - Existing METCON with `movements: []` preserves the empty array verbatim.
 * - Non-structural edits (`title`, `instructions`, `sensations`, `rpe`) preserve diagnostics,
 *   proposal snapshots, and generation metadata.
 * - Structural edits invalidate D1 diagnostics/snapshots/metadata for legacy protocols and
 *   refuse mutation on `interval` drafts (read-only contract).
 * - Filter/option/context changes mark an active proposal as stale (D3) without regenerating.
 * - No `localStorage` persistence or `'auto'` profile conversion in UX-2A (deferred to UX-2F).
 */

import type {
  MetconGenerationMetadata,
  MetconMovementItem,
  MetconResultLog
} from '../types/workout';
import type { AnyGeneratedMetcon } from './metconGenerator';
import {
  areMetconGenerationOptionsSnapshotsEqual,
  createDefaultMetconUiOptions,
  createMetconGenerationOptionsSnapshot,
  type MetconDurationFilter,
  type MetconFunctionalCountFilter,
  type MetconGenerationOptionsSnapshot,
  type MetconGenerationUiOptions,
  type MetconTypeFilter,
  type MetconUiDiagnosticsState,
  type MetconUiModeContext
} from './metconUiOptions';
import {
  areIntervalSequencesEqual,
  areRoutineMetconContextSnapshotsEqual,
  hasMetconExecutionEvidence,
  hasStructuralMetconMovementChange,
  normalizeOptionalPositiveMetric,
  sanitizeExplicitPositiveTimeCapSec,
  type RoutineMetconContextSnapshot
} from './metconContextLifecycle';

export type MetconWorkspaceTab = 'generate' | 'catalog' | 'edit';

export type MetconWorkspaceContextMode = MetconUiModeContext;

export type MetconDraftOrigin =
  | 'new_empty'
  | 'existing'
  | 'generated'
  | 'wod_catalog'
  | 'template';

export type MetconWorkspaceBlockedReason =
  | 'execution_evidence_protected'
  | 'interval_read_only'
  | 'incomplete_proposal';

export interface MetconGeneratorFilterDraft {
  readonly durationFilter: MetconDurationFilter;
  readonly customDurationInput: string;
  readonly functionalCountFilter: MetconFunctionalCountFilter;
  readonly typeFilter: MetconTypeFilter;
  readonly bodyweightOnlyFilter: boolean;
}

export interface MetconWorkspaceState {
  readonly activeTab: MetconWorkspaceTab;
  readonly contextMode: MetconWorkspaceContextMode;
  readonly draftMetcon: MetconResultLog | null;
  readonly draftOrigin: MetconDraftOrigin;
  readonly generatorFilters: MetconGeneratorFilterDraft;
  readonly generatorOptions: MetconGenerationUiOptions;
  readonly lastGeneratedResult: AnyGeneratedMetcon | null;
  readonly diagnostics: MetconUiDiagnosticsState | null;
  readonly proposalOptionsSnapshot: MetconGenerationOptionsSnapshot | null;
  readonly proposalContextSnapshot: RoutineMetconContextSnapshot | null;
  readonly currentContextSnapshot: RoutineMetconContextSnapshot | null;
  readonly proposalRevision: number;
  readonly generationMetadata: MetconGenerationMetadata | null;
  readonly hasStructuralManualEdits: boolean;
  readonly isProposalStale: boolean;
  readonly initialHadExecutionEvidence: boolean;
  readonly lastBlockedReason: MetconWorkspaceBlockedReason | null;
}

export interface CreateInitialMetconWorkspaceStateParams {
  readonly contextMode: MetconWorkspaceContextMode;
  readonly existingMetcon?: MetconResultLog | null;
  readonly initialTab?: MetconWorkspaceTab;
  readonly initialFilters?: Partial<MetconGeneratorFilterDraft>;
  readonly initialOptions?: MetconGenerationUiOptions;
  readonly currentContextSnapshot?: RoutineMetconContextSnapshot | null;
}

export interface MetconDraftMetadataPatch {
  readonly title?: string;
  readonly instructions?: string | undefined;
  readonly sensations?: string;
  readonly rpe?: number | undefined;
}

export type MetconWorkspaceAction =
  | { readonly type: 'SWITCH_TAB'; readonly tab: MetconWorkspaceTab }
  | {
      readonly type: 'UPDATE_GENERATOR_FILTERS';
      readonly patch: Partial<MetconGeneratorFilterDraft>;
    }
  | {
      readonly type: 'UPDATE_GENERATOR_OPTIONS';
      readonly options: MetconGenerationUiOptions;
    }
  | {
      readonly type: 'MARK_CONTEXT_CHANGED';
      readonly contextSnapshot: RoutineMetconContextSnapshot | null;
      readonly hasContextChanged?: boolean;
    }
  | {
      readonly type: 'COMMIT_GENERATED_PROPOSAL';
      readonly generated: AnyGeneratedMetcon;
      readonly draftMetcon: MetconResultLog;
      readonly diagnostics: MetconUiDiagnosticsState | null;
      readonly optionsSnapshot?: MetconGenerationOptionsSnapshot | null;
      readonly contextSnapshot?: RoutineMetconContextSnapshot | null;
      readonly switchToEdit?: boolean;
      readonly confirmOverwriteExecutionEvidence?: boolean;
    }
  | {
      readonly type: 'SELECT_WOD_CATALOG_METCON';
      readonly metcon: MetconResultLog;
      readonly switchToEdit?: boolean;
      readonly confirmOverwriteExecutionEvidence?: boolean;
    }
  | {
      readonly type: 'APPLY_TEMPLATE_METCON';
      readonly metcon: MetconResultLog;
      readonly switchToEdit?: boolean;
      readonly confirmOverwriteExecutionEvidence?: boolean;
    }
  | {
      readonly type: 'UPDATE_DRAFT_METADATA';
      readonly patch: MetconDraftMetadataPatch;
    }
  | {
      readonly type: 'UPDATE_DRAFT_STRUCTURE';
      readonly nextDraft: MetconResultLog;
    }
  | {
      readonly type: 'CLEAR_DRAFT_TO_EMPTY';
      readonly confirmOverwriteExecutionEvidence?: boolean;
    }
  | { readonly type: 'CLEAR_BLOCKED_REASON' };

export function createDefaultMetconGeneratorFilterDraft(): MetconGeneratorFilterDraft {
  return {
    durationFilter: 'random',
    customDurationInput: '',
    functionalCountFilter: 'random',
    typeFilter: 'random',
    bodyweightOnlyFilter: false
  };
}

function cloneMovementItem(item: MetconMovementItem): MetconMovementItem {
  return {
    ...item,
    ...(item.semanticSnapshot !== undefined && item.semanticSnapshot !== null
      ? { semanticSnapshot: { ...item.semanticSnapshot } }
      : {})
  };
}

function cloneDraftMetcon(log: MetconResultLog): MetconResultLog {
  const cloned: MetconResultLog = {
    ...log,
    movements: Array.isArray(log.movements) ? log.movements.map(cloneMovementItem) : [],
    ...(log.intervalSequence
      ? {
          intervalSequence: {
            ...log.intervalSequence,
            stations: log.intervalSequence.stations.map(st => ({
              ...st,
              movements: st.movements.map(cloneMovementItem)
            }))
          }
        }
      : {}),
    ...(log.intervalState
      ? {
          intervalState: {
            ...log.intervalState,
            stationResults: log.intervalState.stationResults.map(sr => ({ ...sr }))
          }
        }
      : {}),
    ...(log.completionRecord ? { completionRecord: { ...log.completionRecord } } : {}),
    ...(log.generationMetadata ? { generationMetadata: { ...log.generationMetadata } } : {})
  };

  if (cloned.type === 'interval') {
    const validCap = sanitizeExplicitPositiveTimeCapSec(cloned.timeCapSec);
    if (validCap !== undefined) {
      cloned.timeCapSec = validCap;
    } else {
      delete cloned.timeCapSec;
    }
  }

  return cloned;
}

function buildComparableSnapshot(
  options: MetconGenerationUiOptions,
  filters: MetconGeneratorFilterDraft
): MetconGenerationOptionsSnapshot {
  return createMetconGenerationOptionsSnapshot({
    profileId: options.profileId,
    intensity: options.intensity,
    userLevel: options.userLevel,
    durationFilter: filters.durationFilter,
    functionalCountFilter: filters.functionalCountFilter,
    typeFilter: filters.typeFilter,
    bodyweightOnlyFilter: filters.bodyweightOnlyFilter
  });
}

function computeProposalStaleness(params: {
  proposalOptionsSnapshot: MetconGenerationOptionsSnapshot | null;
  proposalContextSnapshot: RoutineMetconContextSnapshot | null;
  currentOptions: MetconGenerationUiOptions;
  currentFilters: MetconGeneratorFilterDraft;
  currentContextSnapshot: RoutineMetconContextSnapshot | null;
  explicitContextChanged?: boolean;
}): boolean {
  const {
    proposalOptionsSnapshot,
    proposalContextSnapshot,
    currentOptions,
    currentFilters,
    currentContextSnapshot,
    explicitContextChanged
  } = params;

  const hasActiveProposal =
    proposalOptionsSnapshot !== null || proposalContextSnapshot !== null;
  if (!hasActiveProposal) {
    return false;
  }

  if (proposalOptionsSnapshot !== null) {
    const currentComparable = buildComparableSnapshot(currentOptions, currentFilters);
    const snapshotToCompare =
      proposalOptionsSnapshot.durationFilter === undefined &&
      proposalOptionsSnapshot.functionalCountFilter === undefined &&
      proposalOptionsSnapshot.typeFilter === undefined &&
      proposalOptionsSnapshot.bodyweightOnlyFilter === undefined
        ? createMetconGenerationOptionsSnapshot({
            profileId: currentOptions.profileId,
            intensity: currentOptions.intensity,
            userLevel: currentOptions.userLevel
          })
        : currentComparable;

    if (!areMetconGenerationOptionsSnapshotsEqual(proposalOptionsSnapshot, snapshotToCompare)) {
      return true;
    }
  }

  if (explicitContextChanged === true) {
    return true;
  }

  if (proposalContextSnapshot !== null && currentContextSnapshot !== null) {
    if (!areRoutineMetconContextSnapshotsEqual(proposalContextSnapshot, currentContextSnapshot)) {
      return true;
    }
  }

  return false;
}

export function hasStructuralDraftChange(
  prev: MetconResultLog,
  next: MetconResultLog
): boolean {
  if (
    !Object.is(prev.type, next.type) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prev.timeCapSec),
      normalizeOptionalPositiveMetric(next.timeCapSec)
    ) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prev.targetRounds),
      normalizeOptionalPositiveMetric(next.targetRounds)
    ) ||
    !Object.is(
      normalizeOptionalPositiveMetric(prev.emomIntervalSec),
      normalizeOptionalPositiveMetric(next.emomIntervalSec)
    ) ||
    !Object.is(prev.emomMode, next.emomMode) ||
    !areIntervalSequencesEqual(prev.intervalSequence, next.intervalSequence)
  ) {
    return true;
  }

  const prevMovs = Array.isArray(prev.movements) ? prev.movements : [];
  const nextMovs = Array.isArray(next.movements) ? next.movements : [];

  if (prevMovs.length !== nextMovs.length) {
    return true;
  }

  for (let i = 0; i < prevMovs.length; i += 1) {
    if (hasStructuralMetconMovementChange(prevMovs[i], nextMovs[i])) {
      return true;
    }
  }

  return false;
}

function isProtectedExecutedOverwrite(
  state: MetconWorkspaceState,
  confirmOverwriteExecutionEvidence?: boolean
): boolean {
  return (
    state.contextMode === 'executed' &&
    state.initialHadExecutionEvidence &&
    confirmOverwriteExecutionEvidence !== true
  );
}

/**
 * Creates the initial workspace state without running the generator or injecting
 * default movements.
 */
export function createInitialMetconWorkspaceState(
  params: CreateInitialMetconWorkspaceStateParams
): MetconWorkspaceState {
  const filters: MetconGeneratorFilterDraft = {
    ...createDefaultMetconGeneratorFilterDraft(),
    ...params.initialFilters
  };
  const options: MetconGenerationUiOptions = params.initialOptions
    ? {
        profileId: params.initialOptions.profileId,
        intensity: params.initialOptions.intensity,
        userLevel: params.initialOptions.userLevel
      }
    : createDefaultMetconUiOptions();

  const existing = params.existingMetcon ?? null;
  if (existing !== null) {
    const clonedExisting = cloneDraftMetcon(existing);
    return {
      activeTab: params.initialTab ?? 'edit',
      contextMode: params.contextMode,
      draftMetcon: clonedExisting,
      draftOrigin: 'existing',
      generatorFilters: filters,
      generatorOptions: options,
      lastGeneratedResult: null,
      diagnostics: null,
      proposalOptionsSnapshot: null,
      proposalContextSnapshot: null,
      currentContextSnapshot: params.currentContextSnapshot ?? null,
      proposalRevision: 0,
      generationMetadata: clonedExisting.generationMetadata
        ? { ...clonedExisting.generationMetadata }
        : null,
      hasStructuralManualEdits: false,
      isProposalStale: false,
      initialHadExecutionEvidence: hasMetconExecutionEvidence(clonedExisting),
      lastBlockedReason: null
    };
  }

  return {
    activeTab: params.initialTab ?? 'generate',
    contextMode: params.contextMode,
    draftMetcon: null,
    draftOrigin: 'new_empty',
    generatorFilters: filters,
    generatorOptions: options,
    lastGeneratedResult: null,
    diagnostics: null,
    proposalOptionsSnapshot: null,
    proposalContextSnapshot: null,
    currentContextSnapshot: params.currentContextSnapshot ?? null,
    proposalRevision: 0,
    generationMetadata: null,
    hasStructuralManualEdits: false,
    isProposalStale: false,
    initialHadExecutionEvidence: false,
    lastBlockedReason: null
  };
}

/**
 * Pure deterministic reducer governing workspace tab switches, filter/option edits,
 * context staleness tracking (D3), structural invalidation (D1), INTERVAL read-only
 * protection, and executed-session overwrite guards.
 */
export function metconWorkspaceReducer(
  state: MetconWorkspaceState,
  action: MetconWorkspaceAction
): MetconWorkspaceState {
  switch (action.type) {
    case 'SWITCH_TAB': {
      if (state.activeTab === action.tab && state.lastBlockedReason === null) {
        return state;
      }
      return {
        ...state,
        activeTab: action.tab,
        lastBlockedReason: null
      };
    }

    case 'UPDATE_GENERATOR_FILTERS': {
      const nextFilters: MetconGeneratorFilterDraft = {
        ...state.generatorFilters,
        ...action.patch
      };
      const isProposalStale = computeProposalStaleness({
        proposalOptionsSnapshot: state.proposalOptionsSnapshot,
        proposalContextSnapshot: state.proposalContextSnapshot,
        currentOptions: state.generatorOptions,
        currentFilters: nextFilters,
        currentContextSnapshot: state.currentContextSnapshot
      });
      return {
        ...state,
        generatorFilters: nextFilters,
        isProposalStale,
        lastBlockedReason: null
      };
    }

    case 'UPDATE_GENERATOR_OPTIONS': {
      const nextOptions: MetconGenerationUiOptions = {
        profileId: action.options.profileId,
        intensity: action.options.intensity,
        userLevel: action.options.userLevel
      };
      const isProposalStale = computeProposalStaleness({
        proposalOptionsSnapshot: state.proposalOptionsSnapshot,
        proposalContextSnapshot: state.proposalContextSnapshot,
        currentOptions: nextOptions,
        currentFilters: state.generatorFilters,
        currentContextSnapshot: state.currentContextSnapshot
      });
      return {
        ...state,
        generatorOptions: nextOptions,
        isProposalStale,
        lastBlockedReason: null
      };
    }

    case 'MARK_CONTEXT_CHANGED': {
      const isProposalStale = computeProposalStaleness({
        proposalOptionsSnapshot: state.proposalOptionsSnapshot,
        proposalContextSnapshot: state.proposalContextSnapshot,
        currentOptions: state.generatorOptions,
        currentFilters: state.generatorFilters,
        currentContextSnapshot: action.contextSnapshot,
        explicitContextChanged: action.hasContextChanged
      });
      return {
        ...state,
        currentContextSnapshot: action.contextSnapshot,
        isProposalStale,
        lastBlockedReason: null
      };
    }

    case 'COMMIT_GENERATED_PROPOSAL': {
      if (action.generated.status !== 'complete') {
        return {
          ...state,
          lastBlockedReason: 'incomplete_proposal'
        };
      }
      if (
        isProtectedExecutedOverwrite(state, action.confirmOverwriteExecutionEvidence)
      ) {
        return {
          ...state,
          lastBlockedReason: 'execution_evidence_protected'
        };
      }
      const clonedDraft = cloneDraftMetcon(action.draftMetcon);
      const nextOptionsSnapshot =
        action.optionsSnapshot !== undefined
          ? action.optionsSnapshot
          : buildComparableSnapshot(state.generatorOptions, state.generatorFilters);
      const nextContextSnapshot =
        action.contextSnapshot !== undefined
          ? action.contextSnapshot
          : state.currentContextSnapshot;
      return {
        ...state,
        activeTab: action.switchToEdit ? 'edit' : state.activeTab,
        draftMetcon: clonedDraft,
        draftOrigin: 'generated',
        lastGeneratedResult: action.generated,
        diagnostics: action.diagnostics,
        proposalOptionsSnapshot: nextOptionsSnapshot,
        proposalContextSnapshot: nextContextSnapshot,
        proposalRevision: state.proposalRevision + 1,
        generationMetadata: action.generated.generationMetadata
          ? { ...action.generated.generationMetadata }
          : clonedDraft.generationMetadata
            ? { ...clonedDraft.generationMetadata }
            : null,
        hasStructuralManualEdits: false,
        isProposalStale: false,
        lastBlockedReason: null
      };
    }

    case 'SELECT_WOD_CATALOG_METCON': {
      if (
        isProtectedExecutedOverwrite(state, action.confirmOverwriteExecutionEvidence)
      ) {
        return {
          ...state,
          lastBlockedReason: 'execution_evidence_protected'
        };
      }
      const clonedDraft = cloneDraftMetcon(action.metcon);
      return {
        ...state,
        activeTab: action.switchToEdit ? 'edit' : state.activeTab,
        draftMetcon: clonedDraft,
        draftOrigin: 'wod_catalog',
        lastGeneratedResult: null,
        diagnostics: null,
        proposalOptionsSnapshot: null,
        proposalContextSnapshot: null,
        generationMetadata: null,
        hasStructuralManualEdits: false,
        isProposalStale: false,
        lastBlockedReason: null
      };
    }

    case 'APPLY_TEMPLATE_METCON': {
      if (
        isProtectedExecutedOverwrite(state, action.confirmOverwriteExecutionEvidence)
      ) {
        return {
          ...state,
          lastBlockedReason: 'execution_evidence_protected'
        };
      }
      const clonedDraft = cloneDraftMetcon(action.metcon);
      return {
        ...state,
        activeTab: action.switchToEdit ? 'edit' : state.activeTab,
        draftMetcon: clonedDraft,
        draftOrigin: 'template',
        lastGeneratedResult: null,
        diagnostics: null,
        proposalOptionsSnapshot: null,
        proposalContextSnapshot: null,
        generationMetadata: null,
        hasStructuralManualEdits: false,
        isProposalStale: false,
        lastBlockedReason: null
      };
    }

    case 'UPDATE_DRAFT_METADATA': {
      if (state.draftMetcon === null) {
        return state;
      }
      const nextDraft: MetconResultLog = {
        ...state.draftMetcon,
        ...(action.patch.title !== undefined ? { title: action.patch.title } : {}),
        ...(action.patch.instructions !== undefined
          ? { instructions: action.patch.instructions }
          : {}),
        ...(action.patch.sensations !== undefined
          ? { sensations: action.patch.sensations }
          : {}),
        ...(action.patch.rpe !== undefined ? { rpe: action.patch.rpe } : {})
      };
      return {
        ...state,
        draftMetcon: nextDraft,
        lastBlockedReason: null
      };
    }

    case 'UPDATE_DRAFT_STRUCTURE': {
      if (state.draftMetcon?.type === 'interval') {
        const sanitizedIncoming = cloneDraftMetcon(action.nextDraft);
        if (hasStructuralDraftChange(state.draftMetcon, sanitizedIncoming)) {
          return {
            ...state,
            lastBlockedReason: 'interval_read_only'
          };
        }
        return {
          ...state,
          draftMetcon: {
            ...state.draftMetcon,
            title: sanitizedIncoming.title,
            instructions: sanitizedIncoming.instructions,
            sensations: sanitizedIncoming.sensations,
            rpe: sanitizedIncoming.rpe
          },
          lastBlockedReason: null
        };
      }

      const clonedNext = cloneDraftMetcon(action.nextDraft);
      if (state.draftMetcon === null) {
        return {
          ...state,
          draftMetcon: clonedNext,
          hasStructuralManualEdits: true,
          lastGeneratedResult: null,
          diagnostics: null,
          proposalOptionsSnapshot: null,
          proposalContextSnapshot: null,
          generationMetadata: null,
          isProposalStale: false,
          lastBlockedReason: null
        };
      }

      if (!hasStructuralDraftChange(state.draftMetcon, clonedNext)) {
        return {
          ...state,
          draftMetcon: clonedNext,
          lastBlockedReason: null
        };
      }

      return {
        ...state,
        draftMetcon: clonedNext,
        lastGeneratedResult: null,
        diagnostics: null,
        proposalOptionsSnapshot: null,
        proposalContextSnapshot: null,
        generationMetadata: null,
        hasStructuralManualEdits: true,
        isProposalStale: false,
        lastBlockedReason: null
      };
    }

    case 'CLEAR_DRAFT_TO_EMPTY': {
      if (
        isProtectedExecutedOverwrite(state, action.confirmOverwriteExecutionEvidence)
      ) {
        return {
          ...state,
          lastBlockedReason: 'execution_evidence_protected'
        };
      }
      return {
        ...state,
        draftMetcon: null,
        draftOrigin: 'new_empty',
        lastGeneratedResult: null,
        diagnostics: null,
        proposalOptionsSnapshot: null,
        proposalContextSnapshot: null,
        generationMetadata: null,
        hasStructuralManualEdits: false,
        isProposalStale: false,
        lastBlockedReason: null
      };
    }

    case 'CLEAR_BLOCKED_REASON': {
      if (state.lastBlockedReason === null) {
        return state;
      }
      return {
        ...state,
        lastBlockedReason: null
      };
    }
  }
}

export function canCustomizeWorkspaceProposal(state: MetconWorkspaceState): boolean {
  return state.draftMetcon !== null;
}

export function isWorkspaceProposalStale(state: MetconWorkspaceState): boolean {
  return state.isProposalStale;
}

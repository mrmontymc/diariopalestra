/**
 * METCON V1 Domain Model Contracts (M.4.3.4-R1).
 *
 * Pure, isolated domain types introduced without altering existing runtime flows,
 * persistence schemas, or legacy unions (`MetconConfig['type']` / `MetconResultLog['type']`).
 *
 * Architectural boundary:
 * - Legacy persisted/runtime records remain governed by `src/types/workout.ts`.
 * - These contracts define the target separation between origin, protocol identity,
 *   compositional structure, timing/evaluability, timer outcome, and completion state.
 */

import type {
  LegacyMetconProtocolType as WorkoutLegacyMetconProtocolType,
  MetconEmomMode,
  MetconGenerationMetadata,
  MetconMovementItem,
} from './workout';

/**
 * Legacy 6-value union retained unchanged in `src/types/workout.ts`.
 * Exposed read-only here solely to document the compatibility boundary.
 */
export type LegacyMetconProtocolType = WorkoutLegacyMetconProtocolType;

/**
 * Autonomous protocol identities (D6 / X2).
 * `rounds_for_time` is strictly distinct from `for_time` even though both
 * can share the `stopwatch_up` timer strategy.
 */
export type MetconProtocolKind =
  | 'amrap'
  | 'for_time'
  | 'rounds_for_time'
  | 'rounds_cap'
  | 'emom'
  | 'tabata'
  | 'interval'
  | 'free'
  | 'navy_seal'
  | 'multi_event';

/**
 * Provenance / source of a WOD, kept distinct from `MetconProtocolKind`.
 */
export type MetconOriginKind =
  | 'generated'
  | 'catalog'
  | 'custom'
  | 'crossfit_benchmark'
  | 'navy_seal';

/**
 * Execution timer strategy, kept distinct from protocol identity and display label.
 * Both `for_time` and `rounds_for_time` share `stopwatch_up` without merging semantics.
 */
export type MetconTimerStrategy =
  | 'none'
  | 'stopwatch_up'
  | 'countdown_window'
  | 'emom_intervals'
  | 'tabata_20_10'
  | 'structured_intervals'
  | 'multi_stage';

/**
 * Snapshot-safe origin metadata for a workout definition.
 */
export interface MetconWorkoutOrigin {
  readonly originKind: MetconOriginKind;
  readonly catalogRefId?: string;
  readonly displayName?: string;
  readonly category?: string;
  readonly honoree?: string;
  readonly difficulty?: string;
  readonly rxNote?: string;
  readonly scaledNote?: string;
}

/**
 * Explicit repetition schemes (D1) preventing flattening of descending, ascending,
 * pyramid, or ladder benchmarks into the first round's rep count.
 */
export type MetconRepScheme =
  | {
      readonly kind: 'constant';
      readonly rounds: number;
      readonly repsPerRound?: number;
    }
  | {
      readonly kind: 'sequence';
      readonly values: readonly number[];
    }
  | {
      readonly kind: 'per_movement';
      readonly rounds: number;
      readonly byMovementIndex: Readonly<Record<number, readonly number[]>>;
    };

/**
 * Compositional role of a block inside a workout (D1).
 */
export type MetconBlockRole =
  | 'buy_in'
  | 'main'
  | 'cash_out'
  | 'interval_block'
  | 'event';

/**
 * How an interval sequence repeats its ordered stations (D4).
 */
export type MetconIntervalRepeatMode = 'full_sequence' | 'per_station';

/**
 * Non-contradictory rest placement selector for interval sequences (D4).
 */
export type MetconIntervalRestMode =
  | 'none'
  | 'after_each_station'
  | 'after_sequence'
  | 'between_rounds';

/**
 * Single station inside an interval sequence.
 * Discriminated union prevents inventing `workSec` for prescription-based stations
 * and prevents omitting `workSec` on duration-based stations.
 */
export type MetconStation =
  | {
      readonly id?: string;
      readonly order: number;
      readonly label?: string;
      readonly rounds?: number;
      readonly completionTrigger: 'duration';
      readonly workSec: number;
      readonly restAfterSec?: number;
      readonly movements: readonly MetconMovementItem[];
    }
  | {
      readonly id?: string;
      readonly order: number;
      readonly label?: string;
      readonly rounds?: number;
      readonly completionTrigger: 'prescription';
      readonly restAfterSec?: number;
      readonly movements: readonly MetconMovementItem[];
    };

/**
 * Unambiguous interval sequence specification covering all 8 ADR cases (D4).
 */
export interface MetconIntervalSequenceSpec {
  readonly repeatMode: MetconIntervalRepeatMode;
  readonly rounds: number;
  readonly stations: readonly MetconStation[];
  readonly restMode: MetconIntervalRestMode;
  readonly restAfterSequenceSec?: number;
  readonly restBetweenRoundsSec?: number;
  readonly includeFinalRest?: boolean;
}

/**
 * Minimal compositional workout block (no arbitrary recursive nesting in V1).
 */
export interface MetconWorkoutBlock {
  readonly order: number;
  readonly role: MetconBlockRole;
  readonly label?: string;
  readonly protocolKind: MetconProtocolKind;
  readonly rounds?: number;
  readonly repScheme?: MetconRepScheme;
  readonly intervalSequence?: MetconIntervalSequenceSpec;
  readonly restAfterBlockSec?: number;
  readonly emomMode?: MetconEmomMode;
  readonly emomIntervalSec?: number;
  readonly prescribedDurationSec?: number;
  readonly timeCapSec?: number;
  readonly movements: readonly MetconMovementItem[];
}

/**
 * Canonical evaluability state for duration estimation (D3 / N1).
 * Independent from structural validity and temporal feasibility.
 */
export type MetconDurationEvaluability =
  | 'evaluable'
  | 'partially_evaluable'
  | 'not_evaluable';

/**
 * Explicit separation of the 6 temporal concepts (D3).
 * Prevents conflating desired, prescribed, estimated, cap, and measured durations.
 */
export interface MetconTimingContract {
  readonly desiredDurationSec?: number;
  readonly prescribedDurationSec?: number;
  readonly estimatedDurationSec: number | null;
  readonly timeCapSec?: number;
  readonly actualElapsedSec?: number;
  readonly durationEvaluability: MetconDurationEvaluability;
}

/**
 * Level 1 validation contract: formal structural completeness & consistency (X1).
 */
export interface MetconStructuralValidationResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
}

/**
 * Level 2 validation contract: compliance with intrinsic protocol timing rules (X1).
 */
export type MetconTemporalFeasibilityStatus =
  | 'feasible'
  | 'not_feasible'
  | 'not_applicable';

export interface MetconTemporalFeasibilityResult {
  readonly status: MetconTemporalFeasibilityStatus;
  readonly violations: readonly string[];
}

/**
 * Combined 3-level domain validation report (X1).
 * Each axis stays strictly independent; no scoring can override failures.
 */
export interface MetconDomainValidationReport {
  readonly structuralValidity: MetconStructuralValidationResult;
  readonly temporalFeasibility: MetconTemporalFeasibilityResult;
  readonly durationEvaluability: MetconDurationEvaluability;
  readonly canAccept: boolean;
}

/**
 * Mechanical clock outcome, decoupled from whether the work was completed (D2).
 */
export type MetconTimerOutcome =
  | 'not_started'
  | 'running'
  | 'protocol_finished'
  | 'time_cap_reached'
  | 'interrupted';

/**
 * Verifiable work completion outcome (D2).
 */
export type MetconCompletionState = 'completed' | 'partial' | 'unverified';

/**
 * Provenance of the completion assessment (D2 / N2).
 * Explicitly distinguishes objective evidence from manual user confirmation.
 */
export type MetconCompletionEvidenceKind =
  | 'objective_complete'
  | 'objective_incomplete'
  | 'insufficient_evidence'
  | 'user_confirmed';

/**
 * Result snapshot for an individual block or multi-event test stage (e.g. PST).
 */
export interface MetconBlockResult {
  readonly blockOrder: number;
  readonly label?: string;
  readonly completionState: MetconCompletionState;
  readonly elapsedTimeSec?: number;
  readonly roundsCompleted?: number;
  readonly partialReps?: number;
  readonly totalReps?: number;
  readonly distanceMeters?: number;
  readonly caloriesKcal?: number;
}

/**
 * Active phase of a structured interval execution cursor (D4).
 * `'completed'` represents reaching the end of the expanded timeline without
 * advancing the cursor beyond the final step.
 */
export type MetconIntervalPhase =
  | 'work'
  | 'rest'
  | 'awaiting_prescription'
  | 'completed';

/**
 * Explicit execution result for each scheduled station slot (D4).
 * Cursor position alone NEVER counts as proof of completion.
 */
export type MetconIntervalStationStatus =
  | 'pending'
  | 'completed_by_timer'
  | 'confirmed_manual'
  | 'skipped';

/**
 * Objective per-station result persisted separately from `roundsCompleted` (D4).
 */
export interface MetconIntervalStationResult {
  readonly stepIndex: number;
  readonly stationId: string;
  readonly stationOrder: number;
  readonly roundNumber: number;
  readonly stationRepetition: number;
  readonly totalStationRepetitions: number;
  readonly completionTrigger: 'duration' | 'prescription';
  readonly status: MetconIntervalStationStatus;
  readonly actualWorkSec?: number;
  readonly completedAtMs?: number;
}

/**
 * Persistent runtime execution state for the generic INTERVAL protocol (D4).
 */
export interface MetconIntervalExecutionState {
  readonly currentRound: number;
  readonly currentStationId: string;
  readonly currentStationOrder: number;
  readonly currentStationRepetition: number;
  readonly cursorIndex: number;
  readonly phase: MetconIntervalPhase;
  readonly phaseRemainingSec: number | null;
  readonly phaseDurationSec: number | null;
  readonly phaseStartedAtMs?: number;
  readonly stationResults: readonly MetconIntervalStationResult[];
  readonly totalRestSecExecuted?: number;
}

/**
 * Deterministic duration summary for an interval sequence.
 * Never invents rep-speed estimates for prescription-based stations.
 */
export interface MetconIntervalDurationSummary {
  readonly totalRounds: number;
  readonly totalWorkStations: number;
  readonly timedStationsCount: number;
  readonly prescriptionStationsCount: number;
  readonly totalTimedWorkSec: number;
  readonly totalPrescribedRestSec: number;
  readonly includesFinalRest: boolean;
  readonly finalRestSec: number;
  readonly prescribedDurationSec: number | null;
  readonly deterministicKnownDurationSec: number;
  readonly estimatedDurationSec: number | null;
  readonly durationEvaluability: MetconDurationEvaluability;
}

/**
 * Decoupled timer outcome + completion record (D2).
 */
export interface MetconCompletionRecord {
  readonly timerOutcome: MetconTimerOutcome;
  readonly completionState: MetconCompletionState;
  readonly evidenceKind: MetconCompletionEvidenceKind;
  readonly manualConfirmationApplied: boolean;
  readonly confirmationRejectedReason?: string;
  readonly roundsCompleted?: number;
  readonly targetRounds?: number;
  readonly partialReps?: number;
  readonly finishedBeforeCap?: boolean;
  readonly blockResults?: readonly MetconBlockResult[];
  readonly stationResults?: readonly MetconIntervalStationResult[];
}

/**
 * Complete V1 domain workout contract (conceptual boundary — not yet wired into runtime).
 */
export interface MetconDomainWorkout {
  readonly id?: string;
  readonly title: string;
  readonly protocolKind: MetconProtocolKind;
  readonly origin: MetconWorkoutOrigin;
  readonly timerStrategy: MetconTimerStrategy;
  readonly blocks: readonly MetconWorkoutBlock[];
  readonly timing: MetconTimingContract;
  readonly instructions?: string;
  readonly generationMetadata?: MetconGenerationMetadata;
  readonly legacySourceType?: LegacyMetconProtocolType;
}

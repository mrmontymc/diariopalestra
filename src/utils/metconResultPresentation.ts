/**
 * Pure presentation helpers for METCON execution results across pre-save summaries
 * and workout history views.
 *
 * Strictly free of React, DOM, storage, and mutation. Never invents scores, statuses,
 * or default time caps on legacy records, and never conflates `session.durationSec`
 * with `metconLog.elapsedTimeSec`.
 */

import type { MetconProtocolType, MetconResultLog } from '../types/workout';
import {
  hasMetconExecutionProgress,
  resolveMetconElapsedSec
} from './calorieCalculator';
import { resolveMetconTimeCapSec } from './metconTiming';

export type MetconPresentationContext = 'pre_save' | 'history';

export type MetconDisplayStatusKind =
  | 'completed'
  | 'manual_confirmed'
  | 'time_cap'
  | 'interrupted'
  | 'partial'
  | 'awaiting_verification'
  | 'not_started'
  | 'skipped'
  | 'undetermined';

export type MetconDisplayStatusTone = 'success' | 'info' | 'warning' | 'neutral';

export interface MetconIntervalStationSummary {
  readonly completed: number;
  readonly skipped: number;
  readonly pending: number;
  readonly total: number;
}

export interface MetconResultPresentation {
  readonly protocolLabel: string;
  readonly statusKind: MetconDisplayStatusKind;
  /** Human-readable label, or `null` when status is `'undetermined'` (omit badge). */
  readonly statusLabel: string | null;
  readonly statusTone: MetconDisplayStatusTone;
  /** Actual Metcon clock elapsed time in seconds (finite >= 0), or `null` when unavailable. */
  readonly elapsedSec: number | null;
  readonly formattedElapsed: string | null;
  /** Valid For Time completion score in seconds, or `null` when not a valid completion score. */
  readonly forTimeScoreSec: number | null;
  readonly formattedForTimeScore: string | null;
  /** Explicit persisted time cap (finite > 0) for capped formats; `null` for `free` or missing. */
  readonly explicitTimeCapSec: number | null;
  readonly formattedTimeCap: string | null;
  /** Prescribed total duration for fixed-duration protocols (`emom`, `tabata`, deterministic `interval`). */
  readonly prescribedDurationSec: number | null;
  readonly formattedPrescribedDuration: string | null;
  readonly roundsText: string | null;
  readonly roundsLabel: 'Giri' | 'Giri chiusi' | 'Stazioni';
  readonly stationSummary: MetconIntervalStationSummary | null;
  readonly willBeArchived: boolean;
  readonly instructionsText: string | null;
  readonly sensationsText: string | null;
}

const PROTOCOL_LABELS: Record<MetconProtocolType, string> = {
  for_time: 'For Time',
  amrap: 'AMRAP',
  rounds_cap: 'Rounds Cap',
  emom: 'EMOM',
  tabata: 'Tabata',
  free: 'Libero',
  interval: 'Interval'
};

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function isFinitePositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function normalizeNonEmptyText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Formats a duration in seconds as `M:SS` (e.g. `3` -> `'0:03'`, `65` -> `'1:05'`).
 * Returns `null` for missing, negative, or non-finite values.
 */
export function formatMetconClock(seconds: number | null | undefined): string | null {
  if (!isFiniteNonNegative(seconds)) return null;
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export function getMetconProtocolDisplayLabel(type: MetconProtocolType): string {
  return PROTOCOL_LABELS[type] ?? String(type).replace('_', ' ');
}

function getIntervalStationSummary(
  metcon: MetconResultLog
): MetconIntervalStationSummary | null {
  if (metcon.type !== 'interval') return null;
  const results =
    metcon.intervalState?.stationResults ?? metcon.completionRecord?.stationResults;
  if (!Array.isArray(results) || results.length === 0) return null;

  let completed = 0;
  let skipped = 0;
  let pending = 0;
  for (const slot of results) {
    if (slot.status === 'completed_by_timer' || slot.status === 'confirmed_manual') {
      completed++;
    } else if (slot.status === 'skipped') {
      skipped++;
    } else {
      pending++;
    }
  }
  return {
    completed,
    skipped,
    pending,
    total: results.length
  };
}

function buildStatusMeta(
  kind: MetconDisplayStatusKind
): { label: string | null; tone: MetconDisplayStatusTone } {
  switch (kind) {
    case 'completed':
      return { label: 'Completato', tone: 'success' };
    case 'manual_confirmed':
      return { label: 'Confermato manualmente', tone: 'info' };
    case 'time_cap':
      return { label: 'Time Cap', tone: 'warning' };
    case 'interrupted':
      return { label: 'Interrotto', tone: 'warning' };
    case 'partial':
      return { label: 'Parziale', tone: 'warning' };
    case 'awaiting_verification':
      return { label: 'Timer terminato · da verificare', tone: 'warning' };
    case 'not_started':
      return { label: 'Non avviato', tone: 'neutral' };
    case 'skipped':
      return { label: 'Saltato', tone: 'neutral' };
    case 'undetermined':
    default:
      return { label: null, tone: 'neutral' };
  }
}

export function buildMetconResultPresentation(
  metcon: MetconResultLog,
  options: {
    readonly context: MetconPresentationContext;
    readonly nowMs?: number;
  }
): MetconResultPresentation {
  const { context, nowMs = Date.now() } = options;
  const protocolLabel = getMetconProtocolDisplayLabel(metcon.type);

  // Use live elapsed resolution strictly in pre-save context; archived history reads persisted value only.
  const elapsedSecRaw =
    context === 'pre_save'
      ? resolveMetconElapsedSec(metcon, nowMs)
      : metcon.elapsedTimeSec;
  const elapsedSec = isFiniteNonNegative(elapsedSecRaw) ? Math.floor(elapsedSecRaw) : null;
  const formattedElapsed = formatMetconClock(elapsedSec);

  const roundsCompleted = isFiniteNonNegative(metcon.roundsCompleted)
    ? Math.floor(metcon.roundsCompleted)
    : null;
  const partialReps = isFiniteNonNegative(metcon.partialReps)
    ? Math.floor(metcon.partialReps)
    : 0;
  const targetRounds = isPositiveInteger(metcon.targetRounds) ? metcon.targetRounds : null;

  // Explicit persisted time cap (never fabricates legacy 480s/600s defaults on history records).
  const explicitTimeCapSec =
    metcon.type === 'for_time' || metcon.type === 'amrap' || metcon.type === 'rounds_cap'
      ? isFinitePositive(metcon.timeCapSec)
        ? Math.floor(metcon.timeCapSec)
        : null
      : null;
  const formattedTimeCap = formatMetconClock(explicitTimeCapSec);

  // Prescribed total duration for fixed-duration protocols only.
  const prescribedRaw =
    metcon.type === 'emom' || metcon.type === 'tabata' || metcon.type === 'interval'
      ? resolveMetconTimeCapSec(metcon)
      : undefined;
  const prescribedDurationSec = isFinitePositive(prescribedRaw)
    ? Math.floor(prescribedRaw)
    : null;
  const formattedPrescribedDuration = formatMetconClock(prescribedDurationSec);

  const stationSummary = getIntervalStationSummary(metcon);

  const hasProgress =
    context === 'pre_save'
      ? hasMetconExecutionProgress(metcon, nowMs)
      : Boolean(
          (elapsedSec !== null && elapsedSec > 0) ||
            (roundsCompleted !== null && roundsCompleted > 0) ||
            partialReps > 0 ||
            metcon.finishedBeforeCap === true ||
            (stationSummary !== null &&
              (stationSummary.completed > 0 || stationSummary.skipped > 0))
        );

  const willBeArchived =
    metcon.executionStatus === 'skipped'
      ? false
      : context === 'pre_save'
      ? hasProgress || metcon.executionStatus === 'started' || metcon.executionStatus === 'completed'
      : true;

  const cr = metcon.completionRecord;
  const isInterrupted =
    cr?.timerOutcome === 'interrupted' && !metcon.activeTimerStartedAt;
  const isCapHitByOutcome = cr?.timerOutcome === 'time_cap_reached';
  const isCapHitByClock =
    explicitTimeCapSec !== null &&
    elapsedSec !== null &&
    elapsedSec >= explicitTimeCapSec;
  const isForTimeCapReached =
    metcon.type === 'for_time' &&
    (isCapHitByOutcome || (isCapHitByClock && metcon.finishedBeforeCap !== true));

  const isTargetRoundsReached =
    targetRounds !== null && roundsCompleted !== null && roundsCompleted >= targetRounds;

  const hasPositiveForTimeProof =
    metcon.type === 'for_time' &&
    !isInterrupted &&
    !isForTimeCapReached &&
    cr?.timerOutcome !== 'not_started' &&
    cr?.completionState !== 'partial' &&
    cr?.completionState !== 'unverified' &&
    metcon.executionStatus !== 'planned' &&
    metcon.executionStatus !== 'skipped' &&
    (metcon.finishedBeforeCap === true || isTargetRoundsReached);

  // Only expose a For Time score when completion is proven and elapsed time is strictly positive.
  const forTimeScoreSec =
    hasPositiveForTimeProof && elapsedSec !== null && elapsedSec > 0 ? elapsedSec : null;
  const formattedForTimeScore = formatMetconClock(forTimeScoreSec);

  let statusKind: MetconDisplayStatusKind = 'undetermined';

  if (metcon.executionStatus === 'skipped') {
    statusKind = 'skipped';
  } else if (isInterrupted) {
    statusKind = 'interrupted';
  } else if (
    context === 'pre_save' &&
    !hasProgress &&
    metcon.executionStatus !== 'started' &&
    metcon.executionStatus !== 'completed'
  ) {
    statusKind = 'not_started';
  } else if (metcon.type === 'for_time') {
    if (isForTimeCapReached) {
      statusKind = 'time_cap';
    } else if (hasPositiveForTimeProof) {
      statusKind =
        cr?.evidenceKind === 'user_confirmed' || cr?.manualConfirmationApplied === true
          ? 'manual_confirmed'
          : 'completed';
    } else if (hasProgress) {
      statusKind = 'partial';
    } else {
      statusKind = 'undetermined';
    }
  } else if (cr) {
    if (cr.timerOutcome === 'time_cap_reached') {
      statusKind = 'time_cap';
    } else if (cr.evidenceKind === 'user_confirmed' || cr.manualConfirmationApplied === true) {
      statusKind = 'manual_confirmed';
    } else if (cr.timerOutcome === 'protocol_finished') {
      if (metcon.type === 'emom' || metcon.type === 'tabata') {
        statusKind =
          cr.completionState === 'partial' ||
          cr.evidenceKind === 'objective_incomplete'
            ? 'partial'
            : 'awaiting_verification';
      } else if (metcon.type === 'interval') {
        if (
          cr.completionState === 'partial' ||
          cr.evidenceKind === 'objective_incomplete'
        ) {
          statusKind = 'partial';
        } else if (
          cr.completionState === 'completed' &&
          cr.evidenceKind === 'objective_complete' &&
          stationSummary !== null &&
          stationSummary.total > 0 &&
          stationSummary.completed === stationSummary.total
        ) {
          statusKind = 'completed';
        } else if (
          cr.completionState === 'unverified' ||
          cr.evidenceKind === 'insufficient_evidence'
        ) {
          statusKind = 'awaiting_verification';
        } else if (
          stationSummary !== null &&
          stationSummary.total > 0 &&
          (stationSummary.completed > 0 || stationSummary.skipped > 0)
        ) {
          statusKind = 'partial';
        } else {
          statusKind = 'awaiting_verification';
        }
      } else if (metcon.type === 'free') {
        statusKind =
          cr.completionState === 'unverified' ||
          cr.evidenceKind === 'insufficient_evidence'
            ? 'awaiting_verification'
            : 'partial';
      } else if (
        cr.completionState === 'partial' ||
        cr.evidenceKind === 'objective_incomplete'
      ) {
        statusKind = 'partial';
      } else if (
        cr.completionState === 'completed' &&
        cr.evidenceKind === 'objective_complete'
      ) {
        statusKind = 'completed';
      } else {
        // Timer completion with `unverified` / `insufficient_evidence` never proves completion.
        statusKind = 'awaiting_verification';
      }
    } else if (hasProgress) {
      statusKind = 'partial';
    } else {
      statusKind = context === 'pre_save' ? 'not_started' : 'undetermined';
    }
  } else if (metcon.type === 'interval' && stationSummary !== null) {
    if (stationSummary.total > 0 && stationSummary.completed === stationSummary.total) {
      statusKind = 'completed';
    } else if (stationSummary.completed > 0 || stationSummary.skipped > 0 || hasProgress) {
      statusKind = 'partial';
    } else {
      statusKind = 'undetermined';
    }
  } else if (metcon.type === 'emom' || metcon.type === 'tabata' || metcon.type === 'free') {
    // Legacy records without completionRecord: never fabricate automatic completion.
    statusKind = hasProgress ? 'partial' : 'undetermined';
  } else if (isCapHitByClock) {
    statusKind =
      metcon.type === 'rounds_cap' && !isTargetRoundsReached ? 'time_cap' : 'completed';
  } else if (hasProgress) {
    statusKind = 'partial';
  } else {
    statusKind = 'undetermined';
  }

  const { label: statusLabel, tone: statusTone } = buildStatusMeta(statusKind);

  let roundsText: string | null = null;
  let roundsLabel: 'Giri' | 'Giri chiusi' | 'Stazioni' = 'Giri chiusi';

  if (metcon.type === 'interval') {
    roundsLabel = 'Stazioni';
    if (stationSummary !== null) {
      roundsText = `${stationSummary.completed}/${stationSummary.total}${
        stationSummary.skipped > 0 ? ` (${stationSummary.skipped} salt.)` : ''
      }`;
    }
  } else if (metcon.type === 'for_time' || metcon.type === 'rounds_cap') {
    roundsLabel = 'Giri';
    if (roundsCompleted !== null) {
      const targetPart = targetRounds !== null ? `/${targetRounds}` : '';
      const partialPart = partialReps > 0 ? ` +${partialReps}` : '';
      roundsText = `${roundsCompleted}${targetPart}${partialPart}`;
    }
  } else {
    roundsLabel = 'Giri chiusi';
    if (roundsCompleted !== null) {
      roundsText = `${roundsCompleted}${partialReps > 0 ? ` +${partialReps}` : ''}`;
    }
  }

  return {
    protocolLabel,
    statusKind,
    statusLabel,
    statusTone,
    elapsedSec,
    formattedElapsed,
    forTimeScoreSec,
    formattedForTimeScore,
    explicitTimeCapSec,
    formattedTimeCap,
    prescribedDurationSec,
    formattedPrescribedDuration,
    roundsText,
    roundsLabel,
    stationSummary,
    willBeArchived,
    instructionsText: normalizeNonEmptyText(metcon.instructions),
    sensationsText: normalizeNonEmptyText(metcon.sensations)
  };
}

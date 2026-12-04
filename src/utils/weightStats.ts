import {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseVariant,
  ExerciseVariantStats,
  SetEntry,
  VariantWeightHistoryEntry,
  WorkoutSessionLog
} from '../types/workout';
import {
  getEffectiveSetVolumeKg
} from './bodyweight';
import {
  classifyExerciseSemantics,
  estimateSemanticHistorical1RM,
  resolveVariantForSemantics
} from './exerciseSemantics';

/**
 * Returns the canonical timestamp in ms for a session log:
 * 1. endTime (finite > 0)
 * 2. startTime (finite > 0)
 * 3. Date.parse(date) (finite > 0)
 * 4. null when no reliable timestamp is available (never falls back to Date.now()).
 */
export function getSessionTimestampMs(
  session: Pick<WorkoutSessionLog, 'endTime' | 'startTime' | 'date'>
): number | null {
  if (typeof session.endTime === 'number' && Number.isFinite(session.endTime) && session.endTime > 0) {
    return session.endTime;
  }
  if (typeof session.startTime === 'number' && Number.isFinite(session.startTime) && session.startTime > 0) {
    return session.startTime;
  }
  if (typeof session.date === 'string' && session.date.trim().length > 0) {
    const parsed = Date.parse(session.date);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

/**
 * Returns a reliable timestamp in ms for a variant history entry, if available.
 * Never fabricates a timestamp for untimed legacy entries.
 */
export function getHistoryEntryTimestampMs(
  entry: Pick<VariantWeightHistoryEntry, 'timestampMs' | 'date'>
): number | null {
  if (typeof entry.timestampMs === 'number' && Number.isFinite(entry.timestampMs) && entry.timestampMs > 0) {
    return entry.timestampMs;
  }
  if (typeof entry.date === 'string' && entry.date.trim().length > 0) {
    const parsed = Date.parse(entry.date);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

/**
 * Historical Epley 1RM estimate rounded to 0.1 kg, with no arbitrary rep cap.
 * Distinct from progressionPrograms.ts percent-table calculation (0.5 kg, 15-rep cap).
 */
export function calculateHistoricalEpley1RM(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps) || weightKg <= 0 || reps <= 0) {
    return 0;
  }
  if (reps === 1) {
    return Math.round(weightKg * 10) / 10;
  }
  return Math.round(weightKg * (1 + reps / 30) * 10) / 10;
}

/**
 * Evaluates whether a single prescribed set hit its target under rule D1 / H3.
 * Note: targetWeight === 0 allows actualWeight >= 0 (valid for bodyweight without ballast).
 */
export function isSetTargetHit(
  set: Pick<SetEntry, 'completed' | 'actualReps' | 'targetReps' | 'actualWeight' | 'targetWeight'>
): boolean {
  if (!set.completed) return false;
  const actualReps = Number.isFinite(set.actualReps) ? set.actualReps : 0;
  const targetReps = Number.isFinite(set.targetReps) ? set.targetReps : 0;
  if (actualReps < targetReps) return false;

  const actualWeight = Number.isFinite(set.actualWeight) ? set.actualWeight : 0;
  const targetWeight = Number.isFinite(set.targetWeight) ? set.targetWeight : 0;
  if (targetWeight > 0) {
    return actualWeight >= targetWeight;
  }
  return actualWeight >= 0;
}

export interface VariantSessionEvaluation {
  executed: boolean;
  variantName: string;
  targetHit: boolean;
  completedHistorySets: { weight: number; reps: number; completed: boolean }[];
  maxWeight: number;
  volumeKg: number;
}

/**
 * Aggregates all exercise blocks for a given variantId within a single session.
 * - Dynamically added sets (`isExtra: true`) do not mask missed prescribed sets.
 * - Repeated exercises or supersets in the same session produce one combined evaluation (+1 max).
 */
export function evaluateVariantInSession(
  session: WorkoutSessionLog,
  variantId: string,
  variants: ExerciseVariant[],
  userProfile: CardioUserProfile
): VariantSessionEvaluation {
  const matchingBlocks = (session.exerciseLogs || []).filter(log => log.variantId === variantId);
  const matchedVariant =
    variants.find(v => v.id === variantId) ||
    (matchingBlocks[0]
      ? variants.find(v => v.name.toLowerCase() === matchingBlocks[0].variantName.toLowerCase())
      : undefined);

  const variantName = matchingBlocks[0]?.variantName || matchedVariant?.name || variantId;
  if (matchingBlocks.length === 0) {
    return {
      executed: false,
      variantName,
      targetHit: false,
      completedHistorySets: [],
      maxWeight: 0,
      volumeKg: 0
    };
  }

  const allSets = matchingBlocks.flatMap(block => block.sets || []);
  const completedSets = allSets.filter(s => s.completed === true);

  if (completedSets.length === 0) {
    return {
      executed: false,
      variantName,
      targetHit: false,
      completedHistorySets: [],
      maxWeight: 0,
      volumeKg: 0
    };
  }

  const nonExtraSets = allSets.filter(s => s.isExtra !== true);
  const prescribedSets = nonExtraSets.length > 0 ? nonExtraSets : allSets;
  const targetHit = prescribedSets.length > 0 && prescribedSets.every(isSetTargetHit);

  const completedHistorySets = completedSets.map(s => ({
    weight: Math.max(0, Number.isFinite(s.actualWeight) ? s.actualWeight : 0),
    reps: Math.max(0, Number.isFinite(s.actualReps) ? s.actualReps : 0),
    completed: true
  }));

  const maxWeight = Math.max(...completedHistorySets.map(s => s.weight));
  const volumeKg = matchingBlocks.reduce((blockSum, block) => {
    const blockCompleted = (block.sets || []).filter(s => s.completed === true);
    return (
      blockSum +
      blockCompleted.reduce((setSum, s) => {
        const w = Math.max(0, Number.isFinite(s.actualWeight) ? s.actualWeight : 0);
        const r = Math.max(0, Number.isFinite(s.actualReps) ? s.actualReps : 0);
        return setSum + getEffectiveSetVolumeKg(block, w, r, userProfile, matchedVariant);
      }, 0)
    );
  }, 0);

  return {
    executed: true,
    variantName,
    targetHit,
    completedHistorySets,
    maxWeight,
    volumeKg
  };
}

/**
 * Computes the best historical Estimated 1RM across all eligible completed sets in stats.history.
 * Never combines maxWeightKg from one session with lastUsedReps from another.
 * Respects prsResetAt by excluding pre-reset and undated legacy entries when a reset is active.
 */
export function getBestEstimated1RMFromStats(
  stats: ExerciseVariantStats | undefined,
  variant: Partial<ExerciseVariant> | null | undefined,
  userProfile: CardioUserProfile,
  prsResetAt: number | null = null
): number {
  if (!stats) return 0;

  const semantics = classifyExerciseSemantics(variant);
  if (!semantics.is1RmEligible) {
    return 0;
  }

  let best = 0;
  const history = stats.history || [];

  for (const entry of history) {
    if (prsResetAt !== null) {
      const entryTs = getHistoryEntryTimestampMs(entry);
      if (entryTs === null || entryTs < prsResetAt) {
        continue;
      }
    }

    for (const s of entry.sets || []) {
      if (s.completed !== true) continue;
      if (!Number.isFinite(s.reps) || s.reps <= 0) continue;
      if (!Number.isFinite(s.weight) || s.weight < 0) continue;

      const est = estimateSemanticHistorical1RM(variant, s.weight, s.reps, userProfile);
      if (est > best) {
        best = est;
      }
    }
  }

  // Fallback for pre-C.2.2 legacy aggregated records without history when no reset is active:
  // use strictly (lastUsedWeightKg, lastUsedReps) from the same performance, never maxWeightKg * lastUsedReps.
  if (best === 0 && history.length === 0 && prsResetAt === null) {
    const reps = Number.isFinite(stats.lastUsedReps) ? stats.lastUsedReps : 0;
    const weight = Number.isFinite(stats.lastUsedWeightKg) ? stats.lastUsedWeightKg : 0;
    if (reps > 0 && weight >= 0) {
      best = estimateSemanticHistorical1RM(variant, weight, reps, userProfile);
    }
  }

  return best;
}

interface TimedRebuildEvent {
  kind: 'session' | 'manual' | 'legacy';
  originalSource?: 'session' | 'manual' | 'legacy';
  timestampMs: number;
  date: string;
  sets: { weight: number; reps: number; completed: boolean }[];
  maxWeight: number;
  volumeKg: number;
  sessionId?: string;
  targetHit?: boolean;
  variantName?: string;
  tieKey: string;
}

function getSourceOrderRank(kind: TimedRebuildEvent['kind']): number {
  if (kind === 'legacy') return 0;
  if (kind === 'session') return 1;
  return 2; // 'manual'
}

function compareTimedEventsAsc(a: TimedRebuildEvent, b: TimedRebuildEvent): number {
  if (a.timestampMs !== b.timestampMs) {
    return a.timestampMs - b.timestampMs;
  }
  const rankDiff = getSourceOrderRank(a.kind) - getSourceOrderRank(b.kind);
  if (rankDiff !== 0) {
    return rankDiff;
  }
  if (a.tieKey !== b.tieKey) {
    return a.tieKey < b.tieKey ? -1 : 1;
  }
  if (a.maxWeight !== b.maxWeight) {
    return a.maxWeight - b.maxWeight;
  }
  return a.volumeKg - b.volumeKg;
}

function getValidCompletedSets(
  sets: { weight: number; reps: number; completed: boolean }[] | undefined
): { weight: number; reps: number; completed: boolean }[] {
  return (sets || []).filter(
    s =>
      s.completed === true &&
      typeof s.weight === 'number' &&
      Number.isFinite(s.weight) &&
      s.weight >= 0 &&
      typeof s.reps === 'number' &&
      Number.isFinite(s.reps) &&
      s.reps >= 0
  );
}

export interface RebuildVariantWeightsInput {
  sessionLogs: WorkoutSessionLog[];
  existingVariantWeights: Record<string, ExerciseVariantStats>;
  variants: ExerciseVariant[];
  userProfile: CardioUserProfile;
  prsResetAt: number | null;
  deletedSessionIds?: Set<string>;
}

/**
 * Pure deterministic reconstruction of variantWeights from sessionLogs + preserved manual/legacy records.
 * - Independent of array ordering.
 * - Respects prsResetAt (never resurrects pre-reset sessions or untimed legacy data as post-reset).
 * - Preserves full untruncated history for deterministic calculation.
 */
export function rebuildVariantWeightsFromHistory(
  input: RebuildVariantWeightsInput
): Record<string, ExerciseVariantStats> {
  const {
    sessionLogs,
    existingVariantWeights,
    variants,
    userProfile,
    prsResetAt,
    deletedSessionIds
  } = input;

  // 1. Collect all eligible sessions indexed by sessionId -> variantId evaluations
  const eligibleSessions: Array<{ session: WorkoutSessionLog; timestampMs: number }> = [];
  for (const session of sessionLogs || []) {
    if (deletedSessionIds?.has(session.id)) continue;
    const ts = getSessionTimestampMs(session);
    if (ts === null) continue;
    if (prsResetAt !== null && ts < prsResetAt) continue;
    eligibleSessions.push({ session, timestampMs: ts });
  }

  // Gather all candidate variantIds
  const candidateVariantIds = new Set<string>(Object.keys(existingVariantWeights || {}));
  for (const { session } of eligibleSessions) {
    for (const ex of session.exerciseLogs || []) {
      if (ex.variantId) {
        candidateVariantIds.add(ex.variantId);
      }
    }
  }

  const rebuilt: Record<string, ExerciseVariantStats> = {};

  for (const variantId of candidateVariantIds) {
    const existing = existingVariantWeights?.[variantId];
    const matchedVar = variants.find(v => v.id === variantId);

    const timedEvents: TimedRebuildEvent[] = [];
    const untimedLegacyEntries: VariantWeightHistoryEntry[] = [];
    const preResetPreservedEntries: VariantWeightHistoryEntry[] = [];

    // 2. Build session-derived events deterministically from eligibleSessions
    let latestSessionVariantName: string | undefined;
    for (const { session, timestampMs } of eligibleSessions) {
      const evaluation = evaluateVariantInSession(session, variantId, variants, userProfile);
      if (!evaluation.executed) continue;
      latestSessionVariantName = evaluation.variantName;
      timedEvents.push({
        kind: 'session',
        originalSource: 'session',
        timestampMs,
        date: session.date,
        sets: evaluation.completedHistorySets,
        maxWeight: evaluation.maxWeight,
        volumeKg: evaluation.volumeKg,
        sessionId: session.id,
        targetHit: evaluation.targetHit,
        variantName: evaluation.variantName,
        tieKey: session.id
      });
    }

    // 3. Preserve non-session entries (manual + legacy) without inventing metadata or timestamps
    for (const entry of existing?.history || []) {
      if (entry.source === 'session') {
        // Session entries are authoritatively derived from sessionLogs; orphaned ones are dropped.
        continue;
      }

      const ts = getHistoryEntryTimestampMs(entry);
      if (entry.source === 'manual') {
        if (ts === null) {
          // Malformed manual entry without timestamp cannot be treated as reliable post-reset data.
          if (prsResetAt !== null) {
            preResetPreservedEntries.push(entry);
          } else {
            untimedLegacyEntries.push(entry);
          }
          continue;
        }
        if (prsResetAt !== null && ts < prsResetAt) {
          preResetPreservedEntries.push(entry);
          continue;
        }
        const validSets = getValidCompletedSets(entry.sets);
        const computedMax =
          validSets.length > 0 ? Math.max(...validSets.map(s => s.weight)) : entry.maxWeight;
        timedEvents.push({
          kind: 'manual',
          originalSource: 'manual',
          timestampMs: ts,
          date: entry.date,
          sets: entry.sets,
          maxWeight: computedMax,
          volumeKg: entry.volumeKg,
          tieKey: `manual|${entry.date}|${computedMax}|${entry.volumeKg}`
        });
      } else {
        // Legacy entry ('legacy' or undefined source): preserve as-is without mutating fields.
        if (ts === null) {
          untimedLegacyEntries.push(entry);
        } else if (prsResetAt !== null && ts < prsResetAt) {
          preResetPreservedEntries.push(entry);
        } else {
          const validSets = getValidCompletedSets(entry.sets);
          const computedMax =
            validSets.length > 0 ? Math.max(...validSets.map(s => s.weight)) : entry.maxWeight;
          timedEvents.push({
            kind: 'legacy',
            originalSource: entry.source,
            timestampMs: ts,
            date: entry.date,
            sets: entry.sets,
            maxWeight: computedMax,
            volumeKg: entry.volumeKg,
            targetHit: entry.targetHit,
            tieKey: `legacy|${entry.date}|${computedMax}|${entry.volumeKg}`
          });
        }
      }
    }

    // 4. Sort timed events deterministically oldest -> newest
    const sortedTimed = [...timedEvents].sort(compareTimedEventsAsc);

    // 5. Compute progressionStreak (D1)
    let progressionStreak = 0;
    for (const ev of sortedTimed) {
      if (ev.kind === 'manual') {
        // Manual entries never increment or reset progressionStreak.
        continue;
      }
      if (ev.kind === 'session') {
        progressionStreak = ev.targetHit ? progressionStreak + 1 : 0;
      } else if (ev.targetHit !== undefined) {
        progressionStreak = ev.targetHit ? progressionStreak + 1 : 0;
      }
    }

    // 6. Compute maxWeightKg, lastUsedWeightKg, lastUsedReps, lastTrainedDate (D2)
    let maxWeightKg = 0;
    let hasComputedMax = false;
    let lastUsedWeightKg = 0;
    let lastUsedReps = 0;
    let lastTrainedDate = '';
    let hasTimedLast = false;

    for (const ev of sortedTimed) {
      const validSets = getValidCompletedSets(ev.sets);
      if (validSets.length === 0) continue;

      for (const s of validSets) {
        if (!hasComputedMax || s.weight > maxWeightKg) {
          maxWeightKg = s.weight;
          hasComputedMax = true;
        }
      }

      const lastSet = validSets[validSets.length - 1];
      lastUsedWeightKg = lastSet.weight;
      lastUsedReps = lastSet.reps;
      lastTrainedDate = ev.date;
      hasTimedLast = true;
    }

    // Cautious legacy handling ONLY when no reset invalidates historical reliability
    let usedLegacyAggregateFallback = false;
    if (prsResetAt === null) {
      for (const leg of untimedLegacyEntries) {
        const validSets = getValidCompletedSets(leg.sets);
        for (const s of validSets) {
          if (!hasComputedMax || s.weight > maxWeightKg) {
            maxWeightKg = s.weight;
            hasComputedMax = true;
          }
        }
        if (!hasTimedLast && validSets.length > 0 && !lastTrainedDate && lastUsedReps === 0) {
          const lastSet = validSets[validSets.length - 1];
          lastUsedWeightKg = lastSet.weight;
          lastUsedReps = lastSet.reps;
          lastTrainedDate = leg.date;
        }
      }

      const hadLegacyAggregateWithoutHistory =
        Boolean(existing) &&
        (existing?.history?.length ?? 0) === 0 &&
        Boolean(existing?.lastTrainedDate?.trim()) &&
        ((existing?.maxWeightKg ?? 0) > 0 ||
          (existing?.lastUsedWeightKg ?? 0) > 0 ||
          (existing?.lastUsedReps ?? 0) > 0);

      if (hadLegacyAggregateWithoutHistory && existing) {
        usedLegacyAggregateFallback = true;
        if (!hasComputedMax || existing.maxWeightKg > maxWeightKg) {
          maxWeightKg = existing.maxWeightKg;
          hasComputedMax = true;
        }
        if (!hasTimedLast) {
          lastUsedWeightKg = existing.lastUsedWeightKg;
          lastUsedReps = existing.lastUsedReps;
          lastTrainedDate = existing.lastTrainedDate;
          progressionStreak = existing.progressionStreak || 0;
        }
      }
    }

    // 7. Build full untruncated history (newest timed events first, then preserved untimed/pre-reset entries)
    const timedHistoryEntries: VariantWeightHistoryEntry[] = [...sortedTimed]
      .reverse()
      .map(ev => {
        if (ev.kind === 'session') {
          return {
            date: ev.date,
            sets: ev.sets,
            maxWeight: ev.maxWeight,
            volumeKg: ev.volumeKg,
            source: 'session',
            sessionId: ev.sessionId,
            timestampMs: ev.timestampMs,
            targetHit: ev.targetHit
          };
        }
        if (ev.kind === 'manual') {
          return {
            date: ev.date,
            sets: ev.sets,
            maxWeight: ev.maxWeight,
            volumeKg: ev.volumeKg,
            source: 'manual',
            timestampMs: ev.timestampMs
          };
        }
        // Timed legacy: preserve optionality of source/timestampMs/targetHit without inventing metadata
        const legacyOut: VariantWeightHistoryEntry = {
          date: ev.date,
          sets: ev.sets,
          maxWeight: ev.maxWeight,
          volumeKg: ev.volumeKg
        };
        if (ev.originalSource !== undefined) legacyOut.source = ev.originalSource;
        if (ev.timestampMs > 0 && existing?.history?.some(h => h.timestampMs === ev.timestampMs)) {
          legacyOut.timestampMs = ev.timestampMs;
        }
        if (ev.targetHit !== undefined) legacyOut.targetHit = ev.targetHit;
        return legacyOut;
      });

    const outputHistory: VariantWeightHistoryEntry[] = [
      ...timedHistoryEntries,
      ...preResetPreservedEntries,
      ...untimedLegacyEntries
    ];

    if (outputHistory.length === 0 && !usedLegacyAggregateFallback) {
      // Remove empty/phantom keys cleanly so deleted sessions do not leave synthetic zero records.
      continue;
    }

    rebuilt[variantId] = {
      variantId,
      variantName: matchedVar?.name || latestSessionVariantName || existing?.variantName || variantId,
      maxWeightKg: hasComputedMax ? maxWeightKg : 0,
      lastUsedWeightKg,
      lastUsedReps,
      lastTrainedDate,
      progressionStreak,
      history: outputHistory
    };
  }

  return rebuilt;
}

/**
 * Finds the most recent completed set weight from sessionLogs ordered canonically (newest first).
 * Respects prsResetAt and treats 0 kg as a valid recorded weight.
 */
export function getLatestCompletedWeightFromSessions(
  sessionLogs: WorkoutSessionLog[],
  variantId: string,
  variantName: string | undefined,
  prsResetAt: number | null,
  variants: ExerciseVariant[] = []
): { found: boolean; weight: number } {
  const normName = variantName ? variantName.toLowerCase().trim() : '';
  const targetVar = variants.length > 0 ? variants.find(v => v.id === variantId) : undefined;
  const targetSem = targetVar ? classifyExerciseSemantics(targetVar) : null;

  const eligible = (sessionLogs || [])
    .map(session => ({
      session,
      ts: getSessionTimestampMs(session)
    }))
    .filter(
      (item): item is { session: WorkoutSessionLog; ts: number } =>
        item.ts !== null && (prsResetAt === null || item.ts >= prsResetAt)
    )
    .sort((a, b) => {
      if (b.ts !== a.ts) return b.ts - a.ts;
      return b.session.id.localeCompare(a.session.id);
    });

  for (const { session } of eligible) {
    const matchingBlocks = (session.exerciseLogs || []).filter(ex => {
      if (ex.variantId === variantId) return true;
      if (!normName || ex.variantName.toLowerCase().trim() !== normName) return false;
      if (variants.length > 0) {
        if (!targetVar || !targetSem) return false;
        const exVar = variants.find(v => v.id === ex.variantId);
        if (!exVar) return false;
        const exSem = classifyExerciseSemantics(exVar);
        if (
          exSem.defaultUnit !== targetSem.defaultUnit ||
          exSem.metricKind !== targetSem.metricKind
        ) {
          return false;
        }
      }
      return true;
    });
    if (matchingBlocks.length === 0) continue;

    const completedSets = matchingBlocks
      .flatMap(b => b.sets || [])
      .filter(
        s =>
          s.completed === true &&
          typeof s.actualWeight === 'number' &&
          Number.isFinite(s.actualWeight) &&
          s.actualWeight >= 0
      );

    if (completedSets.length > 0) {
      return {
        found: true,
        weight: completedSets[completedSets.length - 1].actualWeight
      };
    }
  }

  return { found: false, weight: 0 };
}

/**
 * Reconciles activeProgression after a session is deleted from sessionLogs.
 * Removes the matching completedSessions entry, recomputes latestEstimated1RM without
 * monotonic stale maxes, and resets cursor/status/lastFeedback to match surviving sessions.
 */
export function reconcileActiveProgressionAfterSessionDelete(
  plan: ActiveProgressionPlan | null,
  deletedSessionId: string,
  variants?: ExerciseVariant[]
): ActiveProgressionPlan | null {
  if (!plan) return null;
  const hadSession = (plan.completedSessions || []).some(cs => cs.sessionId === deletedSessionId);
  if (!hadSession) {
    return plan;
  }

  const remaining = (plan.completedSessions || []).filter(cs => cs.sessionId !== deletedSessionId);

  const updatedLifts = plan.lifts.map(lift => {
    if (variants !== undefined) {
      const resolvedVar = resolveVariantForSemantics(lift.variantId, lift.variantName, variants);
      if (!resolvedVar) {
        // Variante non risolta: conserva eventuale latestEstimated1RM legacy senza promuoverlo,
        // modificarlo o crearlo se assente.
        return lift;
      }
      const isEligibleFor1RM = classifyExerciseSemantics(resolvedVar).is1RmEligible;
      if (!isEligibleFor1RM) {
        // Variante risolta e non idonea: rimuove eventuali residui obsoleti di latestEstimated1RM.
        if (lift.latestEstimated1RM !== undefined) {
          const { latestEstimated1RM: _removed, ...rest } = lift;
          return rest;
        }
        return lift;
      }
    }

    let bestEst = 0;
    for (const cs of remaining) {
      for (const summary of cs.liftsSummary || []) {
        if (summary.variantId === lift.variantId && summary.bestEstimated1RM > bestEst) {
          bestEst = summary.bestEstimated1RM;
        }
      }
    }
    if (bestEst > 0) {
      return { ...lift, latestEstimated1RM: bestEst };
    }
    const { latestEstimated1RM: _removed, ...rest } = lift;
    return rest;
  });

  if (remaining.length === 0) {
    const { lastFeedback: _removedFeedback, ...restPlan } = plan;
    return {
      ...restPlan,
      lifts: updatedLifts,
      currentWeek: 1,
      currentDayInWeek: 1,
      status: 'active',
      completedSessions: []
    };
  }

  // Determine the highest completed slot remaining (matching finishWorkout's slot cursor rules)
  const sortedBySlotDesc = [...remaining].sort((a, b) => {
    if (b.weekNumber !== a.weekNumber) return b.weekNumber - a.weekNumber;
    if (b.dayInWeek !== a.dayInWeek) return b.dayInWeek - a.dayInWeek;
    const bTs = Date.parse(b.date) || 0;
    const aTs = Date.parse(a.date) || 0;
    if (bTs !== aTs) return bTs - aTs;
    return b.sessionId.localeCompare(a.sessionId);
  });

  const highestSlot = sortedBySlotDesc[0];
  let nextWeek = 1;
  let nextDay = 1;
  let nextStatus: 'active' | 'completed' = 'active';

  if (highestSlot.dayInWeek < plan.daysPerWeek) {
    nextWeek = highestSlot.weekNumber;
    nextDay = highestSlot.dayInWeek + 1;
  } else if (highestSlot.weekNumber < plan.totalWeeks) {
    nextWeek = highestSlot.weekNumber + 1;
    nextDay = 1;
  } else {
    nextWeek = plan.totalWeeks;
    nextDay = plan.daysPerWeek;
    nextStatus = 'completed';
  }

  nextWeek = Math.min(plan.totalWeeks, Math.max(1, nextWeek));
  nextDay = Math.min(plan.daysPerWeek, Math.max(1, nextDay));

  // Derive lastFeedback from the chronologically latest surviving progression session
  const sortedChronoDesc = [...remaining].sort((a, b) => {
    const bTs = Date.parse(b.date) || 0;
    const aTs = Date.parse(a.date) || 0;
    if (bTs !== aTs) return bTs - aTs;
    if (b.weekNumber !== a.weekNumber) return b.weekNumber - a.weekNumber;
    if (b.dayInWeek !== a.dayInWeek) return b.dayInWeek - a.dayInWeek;
    return b.sessionId.localeCompare(a.sessionId);
  });

  const latestFeedbackSession = sortedChronoDesc[0];
  const adh = latestFeedbackSession.adherencePct;
  const lastFeedback: NonNullable<ActiveProgressionPlan['lastFeedback']> =
    nextStatus === 'completed'
      ? {
          date: latestFeedbackSession.date,
          adherencePct: adh,
          tone: adh >= 90 ? 'positive' : 'caution',
          message: `Ciclo di ${plan.totalWeeks} settimane completato (${adh}% nell'ultima seduta).`,
          suggestion:
            'La progressione ha raggiunto la settimana finale impostata: aggiorna i carichi e ricomincia un nuovo ciclo.'
        }
      : adh >= 103
        ? {
            date: latestFeedbackSession.date,
            adherencePct: adh,
            tone: 'positive',
            message: `Ottima risposta: hai chiuso al ${adh}% del volume previsto.`,
            suggestion: 'Puoi proseguire regolarmente o alzare il riferimento di +2,5 kg.'
          }
        : adh >= 90
          ? {
              date: latestFeedbackSession.date,
              adherencePct: adh,
              tone: 'on_track',
              message: `Seduta centrata in pieno target (${adh}% del previsto).`,
              suggestion: 'Adattamento coerente: passa alla prossima seduta del ciclo.'
            }
          : {
              date: latestFeedbackSession.date,
              adherencePct: adh,
              tone: 'caution',
              message: `Volume eseguito al ${adh}% del previsto.`,
              suggestion:
                'Possibile fatica accumulata: valuta di ripetere la seduta o ridurre il riferimento di -2,5 kg.'
            };

  return {
    ...plan,
    lifts: updatedLifts,
    currentWeek: nextWeek,
    currentDayInWeek: nextDay,
    status: nextStatus,
    lastFeedback,
    completedSessions: remaining
  };
}

import { MetconMovementItem, MetconResultLog } from '../types/workout';

export const TABATA_WORK_SEC = 20;
export const TABATA_REST_SEC = 10;
export const TABATA_CYCLE_SEC = TABATA_WORK_SEC + TABATA_REST_SEC; // 30s
export const TABATA_DEFAULT_ROUNDS = 8; // 240s (4 min)

export type TabataPhase = 'work' | 'rest';

export interface TabataSnapshot {
  phase: TabataPhase;
  phaseRemainingSec: number;
  phaseDurationSec: number;
  phaseProgressPct: number;
  currentRound: number;
  totalRounds: number;
  totalDurationSec: number;
  elapsedSec: number;
  isCompleted: boolean;
}

export function getTabataTotalDurationSec(
  metcon: Pick<MetconResultLog, 'timeCapSec' | 'targetRounds'>
): number {
  if (metcon.timeCapSec && metcon.timeCapSec > 0) {
    return metcon.timeCapSec;
  }
  if (metcon.targetRounds && metcon.targetRounds > 0) {
    return metcon.targetRounds * TABATA_CYCLE_SEC;
  }
  return TABATA_DEFAULT_ROUNDS * TABATA_CYCLE_SEC;
}

export function computeTabataSnapshot(
  metcon: Pick<MetconResultLog, 'timeCapSec' | 'targetRounds'>,
  rawElapsedSec: number
): TabataSnapshot {
  const totalDurationSec = Math.max(1, getTabataTotalDurationSec(metcon));
  const totalRounds = Math.max(1, Math.ceil(totalDurationSec / TABATA_CYCLE_SEC));
  const elapsedSec = Math.max(0, Math.min(Math.floor(rawElapsedSec), totalDurationSec));
  const isCompleted = elapsedSec >= totalDurationSec;

  if (isCompleted) {
    return {
      phase: 'rest',
      phaseRemainingSec: 0,
      phaseDurationSec: TABATA_REST_SEC,
      phaseProgressPct: 100,
      currentRound: totalRounds,
      totalRounds,
      totalDurationSec,
      elapsedSec,
      isCompleted: true
    };
  }

  const cycleIndex = Math.floor(elapsedSec / TABATA_CYCLE_SEC);
  const currentRound = Math.min(totalRounds, cycleIndex + 1);
  const secInCycle = elapsedSec % TABATA_CYCLE_SEC;
  const cycleStartSec = cycleIndex * TABATA_CYCLE_SEC;
  const workEndSec = Math.min(totalDurationSec, cycleStartSec + TABATA_WORK_SEC);
  const restStartSec = cycleStartSec + TABATA_WORK_SEC;
  const restEndSec = Math.min(totalDurationSec, cycleStartSec + TABATA_CYCLE_SEC);

  if (secInCycle < TABATA_WORK_SEC) {
    const phaseDurationSec = Math.max(1, workEndSec - cycleStartSec);
    const phaseRemainingSec = Math.max(1, workEndSec - elapsedSec);
    const phaseElapsedSec = elapsedSec - cycleStartSec;
    return {
      phase: 'work',
      phaseRemainingSec,
      phaseDurationSec,
      phaseProgressPct: Math.min(100, Math.round((phaseElapsedSec / phaseDurationSec) * 100)),
      currentRound,
      totalRounds,
      totalDurationSec,
      elapsedSec,
      isCompleted: false
    };
  }

  const phaseDurationSec = Math.max(1, restEndSec - restStartSec);
  const phaseRemainingSec = Math.max(1, restEndSec - elapsedSec);
  const phaseElapsedSec = elapsedSec - restStartSec;

  return {
    phase: 'rest',
    phaseRemainingSec,
    phaseDurationSec,
    phaseProgressPct: Math.min(100, Math.round((phaseElapsedSec / phaseDurationSec) * 100)),
    currentRound,
    totalRounds,
    totalDurationSec,
    elapsedSec,
    isCompleted: false
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function formatNumberCompact(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n).replace(/\.0+$/, '');
}

/**
 * Formats movement prescription without duplicating weight, calories, or distance
 * when already encoded inside `repsOrDist` (e.g. "12 rip (35 kg)", "15 calorie", "1600 m").
 */
export function formatMetconMovementMeta(
  mov: Pick<MetconMovementItem, 'repsOrDist' | 'weightKg' | 'caloriesKcal' | 'distanceMeters'>,
  options?: { separator?: string; calorieUnit?: 'cal' | 'kcal' }
): string {
  const sep = options?.separator ?? ' · ';
  const calorieUnit = options?.calorieUnit ?? 'cal';
  const base = (mov.repsOrDist || '').trim();
  const extras: string[] = [];

  if (mov.weightKg && mov.weightKg > 0) {
    const weightStr = formatNumberCompact(mov.weightKg);
    const hasWeightInBase =
      new RegExp(`\\b${escapeRegExp(weightStr)}(?:\\s*/\\s*\\d+(?:[.,]\\d+)?)?\\s*kg\\b`, 'i').test(base) ||
      (/\bkg\b/i.test(base) && base.includes(weightStr));
    if (!hasWeightInBase) {
      extras.push(`${weightStr} kg`);
    }
  }

  if (mov.caloriesKcal && mov.caloriesKcal > 0) {
    const calStr = formatNumberCompact(mov.caloriesKcal);
    const hasCalInBase =
      new RegExp(`\\b${escapeRegExp(calStr)}\\s*(?:k?cal|calorie)\\b`, 'i').test(base) ||
      (/\b(?:k?cal|calorie)\b/i.test(base) && base.includes(calStr));
    if (!hasCalInBase) {
      extras.push(`${calStr} ${calorieUnit}`);
    }
  }

  if (mov.distanceMeters && mov.distanceMeters > 0) {
    const distStr = formatNumberCompact(mov.distanceMeters);
    const kmStr = formatNumberCompact(Number((mov.distanceMeters / 1000).toFixed(2)));
    const hasDistInBase =
      new RegExp(`\\b${escapeRegExp(distStr)}\\s*(?:m|mt|metr[io]?)\\b`, 'i').test(base) ||
      (mov.distanceMeters >= 1000 &&
        new RegExp(`\\b${escapeRegExp(kmStr).replace('.', '[.,]')}\\s*km\\b`, 'i').test(base)) ||
      (/\b(?:m|mt|metr[io]?|km)\b/i.test(base) && base.includes(distStr));
    if (!hasDistInBase) {
      extras.push(`${distStr} m`);
    }
  }

  if (!base) return extras.join(sep);
  if (extras.length === 0) return base;
  return `${base}${sep}${extras.join(sep)}`;
}

/**
 * Keeps parenthesized single-weight notation in `repsOrDist` (e.g. "12 rip (35 kg)")
 * synchronized when `weightKg` is edited explicitly, without altering complex strings.
 */
export function syncMovementWeightInRepsText(
  movement: MetconMovementItem,
  nextWeightKg: number | undefined
): string {
  const currentText = movement.repsOrDist || '';
  const prevWeight = movement.weightKg;
  if (!prevWeight || prevWeight <= 0) return currentText;

  const prevWeightStr = escapeRegExp(formatNumberCompact(prevWeight));
  const singleWeightParenRegex = new RegExp(`\\s*\\(${prevWeightStr}\\s*kg\\)`, 'i');
  if (!singleWeightParenRegex.test(currentText)) return currentText;

  if (nextWeightKg && nextWeightKg > 0) {
    return currentText.replace(
      singleWeightParenRegex,
      ` (${formatNumberCompact(nextWeightKg)} kg)`
    );
  }
  return currentText.replace(singleWeightParenRegex, '').trim();
}

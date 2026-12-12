import type { VariantWeightHistoryEntry, WorkoutSessionLog } from '../types/workout';

export type TimeFilterOption = 'all' | '7d' | '30d' | '90d' | 'year';

export type TemporalPrecision = 'instant' | 'date-only' | 'untimed';

export type TemporalTimestampSource =
  | 'endTime'
  | 'startTime'
  | 'timestampMs'
  | 'date'
  | 'none';

export type TemporalRecencyStatus =
  | 'verified'
  | 'tie_broken'
  | 'shared_value'
  | 'ambiguous'
  | 'untimed'
  | 'empty';

export interface ResolvedTemporalPoint {
  timestampMs: number | null;
  precision: TemporalPrecision;
  localDayOrdinal: number | null;
  source: TemporalTimestampSource;
}

export const TIME_FILTER_WINDOW_MS: Record<Exclude<TimeFilterOption, 'all'>, number> = {
  '7d': 7 * 24 * 3600 * 1000,
  '30d': 30 * 24 * 3600 * 1000,
  '90d': 90 * 24 * 3600 * 1000,
  year: 365 * 24 * 3600 * 1000
};

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Computes a local calendar day ordinal (YYYYMMDD) for an epoch timestamp in ms, or null.
 */
export function getLocalDayOrdinal(timestampMs: number | null): number | null {
  if (timestampMs === null || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return null;
  }
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return null;
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

/**
 * Parses a calendar-only YYYY-MM-DD string as local calendar midnight without UTC shifting.
 * Rejects invalid calendar dates (e.g. 2026-02-30) and epoch 1970-01-01 / pre-1970 dates consistently across timezones.
 */
function parseCalendarDateOnly(trimmed: string): {
  timestampMs: number;
  localDayOrdinal: number;
} | null {
  const match = DATE_ONLY_REGEX.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  // Reject epoch 1970-01-01 and pre-1970 consistently regardless of local UTC offset.
  if (year < 1970 || (year === 1970 && month === 1 && day === 1)) {
    return null;
  }

  const localMidnight = new Date(year, month - 1, day, 0, 0, 0, 0);
  if (
    Number.isNaN(localMidnight.getTime()) ||
    localMidnight.getFullYear() !== year ||
    localMidnight.getMonth() !== month - 1 ||
    localMidnight.getDate() !== day
  ) {
    return null;
  }

  const ts = localMidnight.getTime();
  if (!Number.isFinite(ts) || ts <= 0) {
    return null;
  }

  return {
    timestampMs: ts,
    localDayOrdinal: year * 10000 + month * 100 + day
  };
}

const ISO_OR_SLASH_PREFIX_REGEX = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/;
const RFC_OR_JS_DATE_REGEX =
  /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)(?:day|esday|nesday|rsday|rday)?[,\s]+)?(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*[\s,]+\d{1,2}|^\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\s+\d{4}/i;

/**
 * Parses an ISO / date string preserving temporal precision:
 * - 'date-only' for YYYY-MM-DD (interpreted in local calendar without UTC shift)
 * - 'instant' for strings carrying explicit time/offset (or recognizable RFC/ISO date strings)
 * - 'untimed' for missing/invalid/NaN/Infinity/<= 0/epoch-1970/corrupt inputs
 */
export function parseTemporalString(rawDate: unknown): {
  timestampMs: number | null;
  precision: TemporalPrecision;
  localDayOrdinal: number | null;
} {
  if (typeof rawDate !== 'string') {
    return { timestampMs: null, precision: 'untimed', localDayOrdinal: null };
  }
  const trimmed = rawDate.trim();
  if (trimmed.length === 0) {
    return { timestampMs: null, precision: 'untimed', localDayOrdinal: null };
  }

  if (DATE_ONLY_REGEX.test(trimmed)) {
    const cal = parseCalendarDateOnly(trimmed);
    if (!cal) {
      return { timestampMs: null, precision: 'untimed', localDayOrdinal: null };
    }
    return {
      timestampMs: cal.timestampMs,
      precision: 'date-only',
      localDayOrdinal: cal.localDayOrdinal
    };
  }

  const isoMatch = ISO_OR_SLASH_PREFIX_REGEX.exec(trimmed);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const checkCal = new Date(y, m - 1, d, 0, 0, 0, 0);
    if (
      m < 1 ||
      m > 12 ||
      d < 1 ||
      d > 31 ||
      checkCal.getFullYear() !== y ||
      checkCal.getMonth() !== m - 1 ||
      checkCal.getDate() !== d
    ) {
      return { timestampMs: null, precision: 'untimed', localDayOrdinal: null };
    }
  } else if (!RFC_OR_JS_DATE_REGEX.test(trimmed)) {
    return { timestampMs: null, precision: 'untimed', localDayOrdinal: null };
  }

  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { timestampMs: null, precision: 'untimed', localDayOrdinal: null };
  }

  return {
    timestampMs: parsed,
    precision: 'instant',
    localDayOrdinal: getLocalDayOrdinal(parsed)
  };
}

/**
 * Parses an ISO / date string into a strictly positive finite epoch timestamp in ms, or null.
 * Calendar-only YYYY-MM-DD strings are interpreted as local calendar midnight (no UTC -1 day shift).
 * Never coerces invalid dates, NaN, Infinity, <= 0, epoch 1970, or empty strings to 0 or Date.now().
 */
export function parseValidTimestampMs(rawDate: unknown): number | null {
  return parseTemporalString(rawDate).timestampMs;
}

/**
 * Validates a numeric epoch timestamp in ms (finite and strictly > 0).
 */
export function toValidEpochMs(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

/**
 * Canonical temporal descriptor resolver for a WorkoutSessionLog (D1 + R-B2-03).
 */
export function resolveSessionTemporalPoint(
  session: Pick<WorkoutSessionLog, 'endTime' | 'startTime' | 'date'>
): ResolvedTemporalPoint {
  const endMs = toValidEpochMs(session.endTime);
  if (endMs !== null) {
    return {
      timestampMs: endMs,
      precision: 'instant',
      localDayOrdinal: getLocalDayOrdinal(endMs),
      source: 'endTime'
    };
  }

  const startMs = toValidEpochMs(session.startTime);
  if (startMs !== null) {
    return {
      timestampMs: startMs,
      precision: 'instant',
      localDayOrdinal: getLocalDayOrdinal(startMs),
      source: 'startTime'
    };
  }

  const parsed = parseTemporalString(session.date);
  return {
    timestampMs: parsed.timestampMs,
    precision: parsed.precision,
    localDayOrdinal: parsed.localDayOrdinal,
    source: parsed.timestampMs !== null ? 'date' : 'none'
  };
}

/**
 * Canonical temporal descriptor resolver for a VariantWeightHistoryEntry (B2-01 + R-B2-03).
 */
export function resolveHistoryEntryTemporalPoint(
  entry: Pick<VariantWeightHistoryEntry, 'timestampMs' | 'date'>
): ResolvedTemporalPoint {
  const tsMs = toValidEpochMs(entry.timestampMs);
  if (tsMs !== null) {
    return {
      timestampMs: tsMs,
      precision: 'instant',
      localDayOrdinal: getLocalDayOrdinal(tsMs),
      source: 'timestampMs'
    };
  }

  const parsed = parseTemporalString(entry.date);
  return {
    timestampMs: parsed.timestampMs,
    precision: parsed.precision,
    localDayOrdinal: parsed.localDayOrdinal,
    source: parsed.timestampMs !== null ? 'date' : 'none'
  };
}

/**
 * Canonical timestamp resolver for a WorkoutSessionLog (D1):
 * 1. endTime (finite > 0)
 * 2. startTime (finite > 0)
 * 3. parsed date (instant or local calendar YYYY-MM-DD, finite > 0)
 * 4. null when no reliable timestamp is available (never falls back to 0 or Date.now()).
 */
export function getSessionTimestampMs(
  session: Pick<WorkoutSessionLog, 'endTime' | 'startTime' | 'date'>
): number | null {
  return resolveSessionTemporalPoint(session).timestampMs;
}

/**
 * Canonical timestamp resolver for a VariantWeightHistoryEntry (B2-01):
 * 1. timestampMs (finite > 0)
 * 2. parsed date (instant or local calendar YYYY-MM-DD, finite > 0)
 * 3. null when no reliable timestamp is available (never fabricates a timestamp).
 */
export function getHistoryEntryTimestampMs(
  entry: Pick<VariantWeightHistoryEntry, 'timestampMs' | 'date'>
): number | null {
  return resolveHistoryEntryTemporalPoint(entry).timestampMs;
}

/**
 * Resolves the inclusive lower-bound cutoff in epoch ms for a TimeFilterOption.
 * Returns null for 'all'.
 */
export function resolveTimeWindowStartMs(
  timeFilter: TimeFilterOption,
  referenceNowMs: number = Date.now()
): number | null {
  if (timeFilter === 'all') return null;
  const safeNow =
    typeof referenceNowMs === 'number' && Number.isFinite(referenceNowMs) && referenceNowMs > 0
      ? referenceNowMs
      : Date.now();
  const windowMs = TIME_FILTER_WINDOW_MS[timeFilter];
  return Math.max(1, safeNow - windowMs);
}

/**
 * Checks whether a canonical timestamp satisfies the active temporal window (D2 / F1).
 * - If windowStartMs === null ('all'): includes both timed and untimed (null) entries.
 * - If windowStartMs !== null (finite window): includes ONLY timed entries with timestampMs >= windowStartMs.
 */
export function isTimestampInTimeWindow(
  timestampMs: number | null,
  windowStartMs: number | null
): boolean {
  if (windowStartMs === null) return true;
  if (timestampMs === null || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return false;
  }
  return timestampMs >= windowStartMs;
}

/**
 * Checks whether a ResolvedTemporalPoint satisfies the active temporal window (D2 / F1 + R-B2-03).
 * For 'date-only' records, timestampMs is local calendar midnight (00:00:00.000):
 * - Days strictly after the cutoff day satisfy >= windowStartMs and are included.
 * - Days strictly before the cutoff day fail >= windowStartMs and are excluded.
 * - If the cutoff falls inside the calendar day (strictly after local midnight), daily precision is insufficient
 *   to prove recency past the cutoff, so the record is prudently excluded (while exact midnight cutoff includes it).
 */
export function isTemporalPointInTimeWindow(
  point: Pick<ResolvedTemporalPoint, 'timestampMs' | 'precision' | 'localDayOrdinal'>,
  windowStartMs: number | null
): boolean {
  if (windowStartMs === null) return true;
  if (
    point.timestampMs === null ||
    point.precision === 'untimed' ||
    !Number.isFinite(point.timestampMs) ||
    point.timestampMs <= 0
  ) {
    return false;
  }
  if (point.precision === 'date-only') {
    const cutoffDay = getLocalDayOrdinal(windowStartMs);
    const pointDay = point.localDayOrdinal ?? getLocalDayOrdinal(point.timestampMs);
    if (cutoffDay !== null && pointDay !== null) {
      if (pointDay > cutoffDay) return true;
      if (pointDay < cutoffDay) return false;
      // Same calendar day: included only if cutoff is exact local midnight (<= point.timestampMs)
      return point.timestampMs >= windowStartMs;
    }
  }
  return point.timestampMs >= windowStartMs;
}

/**
 * Locale-independent code-unit string comparator for deterministic tie-breaking.
 */
export function compareAscii(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Non-mutating canonical descending sort for WorkoutSessionLog[] (newest first).
 * - Timed sessions always precede untimed (null) sessions.
 * - Equal or untimed sessions are ordered deterministically by existing metadata (id, routineId, routineTitle, date).
 */
export function sortSessionsChronoDesc(sessions: readonly WorkoutSessionLog[]): WorkoutSessionLog[] {
  return (sessions || [])
    .map(session => {
      const tp = resolveSessionTemporalPoint(session);
      return {
        session,
        ts: tp.timestampMs,
        precision: tp.precision,
        localDayOrdinal: tp.localDayOrdinal
      };
    })
    .sort((a, b) => {
      if (a.ts !== null && b.ts === null) return -1;
      if (a.ts === null && b.ts !== null) return 1;
      if (a.ts !== null && b.ts !== null) {
        if (a.localDayOrdinal !== null && b.localDayOrdinal !== null && a.localDayOrdinal !== b.localDayOrdinal) {
          return b.localDayOrdinal - a.localDayOrdinal;
        }
        const aPrecRank = a.precision === 'instant' ? 1 : 0;
        const bPrecRank = b.precision === 'instant' ? 1 : 0;
        if (bPrecRank !== aPrecRank) {
          return bPrecRank - aPrecRank;
        }
        if (b.ts !== a.ts) {
          return b.ts - a.ts;
        }
      }
      const idDiff = compareAscii(b.session.id || '', a.session.id || '');
      if (idDiff !== 0) return idDiff;
      const routineIdDiff = compareAscii(b.session.routineId || '', a.session.routineId || '');
      if (routineIdDiff !== 0) return routineIdDiff;
      const titleDiff = compareAscii(b.session.routineTitle || '', a.session.routineTitle || '');
      if (titleDiff !== 0) return titleDiff;
      return compareAscii(b.session.date || '', a.session.date || '');
    })
    .map(item => item.session);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Formats a canonical timestamp in LOCAL time as GG/MM (used in PDF history cards & charts).
 * Never uses UTC slicing and returns 'N/D' when timestamp is null/invalid.
 */
export function formatLocalDateShort(timestampMs: number | null): string {
  if (timestampMs === null || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'N/D';
  }
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return 'N/D';
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
}

/**
 * Formats a canonical timestamp in LOCAL time as GG/MM/AAAA (it-IT).
 * Returns 'Data non disponibile' when timestamp is null/invalid.
 */
export function formatLocalDateNumeric(timestampMs: number | null): string {
  if (timestampMs === null || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'Data non disponibile';
  }
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return 'Data non disponibile';
  return d.toLocaleDateString('it-IT');
}

/**
 * Formats a canonical session timestamp in LOCAL time for Diario cards.
 */
export function formatLocalSessionCardDate(timestampMs: number | null): string {
  if (timestampMs === null || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'Data non disponibile';
  }
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return 'Data non disponibile';
  return d.toLocaleDateString('it-IT', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  });
}

/**
 * Formats a canonical session timestamp in LOCAL time in long Italian form (delete modal, etc.).
 */
export function formatLocalSessionLongDate(timestampMs: number | null): string {
  if (timestampMs === null || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return 'Data non disponibile';
  }
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return 'Data non disponibile';
  return d.toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
}

/**
 * Formats a canonical timestamp into its LOCAL month-year group key and label for Diario grouping.
 */
export function formatLocalMonthYearGroup(timestampMs: number | null): {
  key: string;
  label: string;
} {
  if (timestampMs === null || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return { key: 'altre', label: 'Altre sedute' };
  }
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) {
    return { key: 'altre', label: 'Altre sedute' };
  }
  return {
    key: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`,
    label: d.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
  };
}

/**
 * Formats a Date in LOCAL calendar time as YYYY-MM-DD (for filenames, etc.).
 */
export function formatLocalIsoDateStamp(date: Date = new Date()): string {
  if (Number.isNaN(date.getTime())) {
    const fallback = new Date();
    return `${fallback.getFullYear()}-${pad2(fallback.getMonth() + 1)}-${pad2(fallback.getDate())}`;
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export type TemporalSourceKind = 'legacy' | 'session' | 'manual';

export interface TemporalSortableDescriptor {
  timestampMs: number | null;
  precision?: TemporalPrecision;
  localDayOrdinal?: number | null;
  sourceKind: TemporalSourceKind;
  sessionId?: string;
  blockIndex?: number;
  rawDate?: string;
  secondaryIdentityKey?: string;
  contentTieKey?: string;
}

function getTemporalSourceRank(kind: TemporalSourceKind): number {
  if (kind === 'legacy') return 0;
  if (kind === 'session') return 1;
  return 2; // 'manual'
}

function resolveDescriptorPrecision(d: TemporalSortableDescriptor): TemporalPrecision {
  if (d.timestampMs === null || !Number.isFinite(d.timestampMs) || d.timestampMs <= 0) {
    return 'untimed';
  }
  if (d.precision === 'date-only' || d.precision === 'instant') {
    return d.precision;
  }
  return 'instant';
}

function resolveDescriptorDayOrdinal(d: TemporalSortableDescriptor): number | null {
  if (d.timestampMs === null || !Number.isFinite(d.timestampMs) || d.timestampMs <= 0) {
    return null;
  }
  if (typeof d.localDayOrdinal === 'number' && Number.isFinite(d.localDayOrdinal)) {
    return d.localDayOrdinal;
  }
  return getLocalDayOrdinal(d.timestampMs);
}

function isSameSessionBlockOrderable(
  a: TemporalSortableDescriptor,
  b: TemporalSortableDescriptor
): boolean {
  return Boolean(
    a.sourceKind === 'session' &&
      b.sourceKind === 'session' &&
      a.sessionId &&
      b.sessionId &&
      a.sessionId === b.sessionId &&
      typeof a.blockIndex === 'number' &&
      typeof b.blockIndex === 'number' &&
      a.blockIndex !== b.blockIndex
  );
}

/**
 * Compares two records strictly by demonstrable temporal & structural recency:
 * 1. Timed records strictly precede untimed records.
 * 2. Different local calendar days are ordered by calendar day (regardless of instant vs date-only).
 * 3. On the same calendar day:
 *    - Two 'instant' records with different timestampMs are ordered by timestampMs.
 *    - Blocks within the SAME sessionId at equal timestampMs are ordered by blockIndex.
 *    - Any date-only vs date-only or date-only vs instant on the same day has NO provable intra-day order (returns 0).
 * 4. Technical fields (sourceKind, different sessionId, secondaryIdentityKey, rawDate, contentTieKey)
 *    NEVER establish recency and therefore return 0 here.
 */
export function compareTemporalIdentityDesc(
  a: TemporalSortableDescriptor,
  b: TemporalSortableDescriptor
): number {
  const aPrec = resolveDescriptorPrecision(a);
  const bPrec = resolveDescriptorPrecision(b);

  if (aPrec !== 'untimed' && bPrec === 'untimed') return -1;
  if (aPrec === 'untimed' && bPrec !== 'untimed') return 1;
  if (aPrec === 'untimed' && bPrec === 'untimed') return 0;

  const aDay = resolveDescriptorDayOrdinal(a);
  const bDay = resolveDescriptorDayOrdinal(b);
  if (aDay !== null && bDay !== null && aDay !== bDay) {
    return bDay - aDay;
  }

  // Same calendar day: if both are exact instants with different timestamps, timestamp wins.
  if (
    aPrec === 'instant' &&
    bPrec === 'instant' &&
    a.timestampMs !== null &&
    b.timestampMs !== null &&
    a.timestampMs !== b.timestampMs
  ) {
    return b.timestampMs - a.timestampMs;
  }

  // Same session, equal timestamp (or both sharing the same session date): blockIndex is true execution order.
  if (
    a.timestampMs === b.timestampMs &&
    isSameSessionBlockOrderable(a, b)
  ) {
    return (b.blockIndex as number) - (a.blockIndex as number);
  }

  return 0;
}

/**
 * Total, strictly transitive, permutation-invariant descending comparator for UI/PDF list ordering.
 * Uses pure scalar lexicographic keys so Array.prototype.sort never exhibits order-dependent cycles.
 * Note: sourceKind, sessionId, secondaryIdentityKey, rawDate, and contentTieKey are strictly
 * technical ordering stabilizers and NEVER imply recency.
 */
export function compareTemporalRecordsDesc(
  a: TemporalSortableDescriptor,
  b: TemporalSortableDescriptor
): number {
  const aPrec = resolveDescriptorPrecision(a);
  const bPrec = resolveDescriptorPrecision(b);

  if (aPrec !== 'untimed' && bPrec === 'untimed') return -1;
  if (aPrec === 'untimed' && bPrec !== 'untimed') return 1;

  if (aPrec !== 'untimed' && bPrec !== 'untimed') {
    const aDay = resolveDescriptorDayOrdinal(a);
    const bDay = resolveDescriptorDayOrdinal(b);
    if (aDay !== null && bDay !== null && aDay !== bDay) {
      return bDay - aDay;
    }

    const aPrecRank = aPrec === 'instant' ? 1 : 0;
    const bPrecRank = bPrec === 'instant' ? 1 : 0;
    if (bPrecRank !== aPrecRank) {
      return bPrecRank - aPrecRank;
    }

    if (a.timestampMs !== null && b.timestampMs !== null && a.timestampMs !== b.timestampMs) {
      return b.timestampMs - a.timestampMs;
    }
  }

  // Technical deterministic stabilizers (ordered so blockIndex only breaks same-session ties, preserving transitivity)
  const rankDiff = getTemporalSourceRank(b.sourceKind) - getTemporalSourceRank(a.sourceKind);
  if (rankDiff !== 0) return rankDiff;

  const sessionDiff = compareAscii(b.sessionId || '', a.sessionId || '');
  if (sessionDiff !== 0) return sessionDiff;

  if (isSameSessionBlockOrderable(a, b)) {
    return (b.blockIndex as number) - (a.blockIndex as number);
  }

  const secondaryDiff = compareAscii(
    b.secondaryIdentityKey || '',
    a.secondaryIdentityKey || ''
  );
  if (secondaryDiff !== 0) return secondaryDiff;

  const rawDateDiff = compareAscii(b.rawDate || '', a.rawDate || '');
  if (rawDateDiff !== 0) return rawDateDiff;

  return compareAscii(b.contentTieKey || '', a.contentTieKey || '');
}

/**
 * Total deterministic ascending comparator (oldest -> newest, untimed placed before timed).
 */
export function compareTemporalRecordsAsc(
  a: TemporalSortableDescriptor,
  b: TemporalSortableDescriptor
): number {
  const desc = compareTemporalRecordsDesc(a, b);
  return desc === 0 ? 0 : -desc;
}

export interface LatestTemporalResolution<T> {
  status: TemporalRecencyStatus;
  winner: T | null;
  maximalCandidates: T[];
  isUntimed: boolean;
}

/**
 * Canonical recency resolver shared by PDF and non-PDF consumers (R-B2-01 / R-B2-02 / Section 5.3).
 * - Independent of input array permutation.
 * - Never promotes technical tie-breakers (sourceKind, sessionId, rawDate, ASCII keys) as recency proof.
 * - Distinguishes same-session blockIndex tie-breaking ('tie_broken') from concordant non-orderable ties ('shared_value')
 *   and discordant non-orderable ties ('ambiguous').
 */
export function resolveLatestTemporalCandidate<T>(
  items: readonly T[],
  options: {
    getDescriptor: (item: T) => TemporalSortableDescriptor;
    areValuesConcordant: (a: T, b: T) => boolean;
  }
): LatestTemporalResolution<T> {
  if (!items || items.length === 0) {
    return {
      status: 'empty',
      winner: null,
      maximalCandidates: [],
      isUntimed: false
    };
  }

  const wrapped = items.map(item => ({
    item,
    descriptor: options.getDescriptor(item),
    precision: resolveDescriptorPrecision(options.getDescriptor(item))
  }));

  const sorted = [...wrapped].sort((a, b) =>
    compareTemporalRecordsDesc(a.descriptor, b.descriptor)
  );

  const timed = sorted.filter(w => w.precision !== 'untimed');
  if (timed.length === 0) {
    const first = sorted[0];
    const allConcordant = sorted.every(w =>
      options.areValuesConcordant(w.item, first.item)
    );
    if (!allConcordant) {
      return {
        status: 'ambiguous',
        winner: null,
        maximalCandidates: sorted.map(w => w.item),
        isUntimed: true
      };
    }
    return {
      status: 'untimed',
      winner: first.item,
      maximalCandidates: sorted.map(w => w.item),
      isUntimed: true
    };
  }

  // Maximal (undominated) elements under the strict partial order compareTemporalIdentityDesc
  const maximal = timed.filter(
    candidate =>
      !timed.some(
        other =>
          other !== candidate &&
          compareTemporalIdentityDesc(other.descriptor, candidate.descriptor) < 0
      )
  );

  if (maximal.length === 1) {
    const winnerWrap = maximal[0];
    const resolvedViaSameSessionBlockOrder = timed.some(
      other =>
        other !== winnerWrap &&
        other.descriptor.timestampMs === winnerWrap.descriptor.timestampMs &&
        resolveDescriptorDayOrdinal(other.descriptor) ===
          resolveDescriptorDayOrdinal(winnerWrap.descriptor) &&
        isSameSessionBlockOrderable(winnerWrap.descriptor, other.descriptor)
    );

    return {
      status: resolvedViaSameSessionBlockOrder ? 'tie_broken' : 'verified',
      winner: winnerWrap.item,
      maximalCandidates: [winnerWrap.item],
      isUntimed: false
    };
  }

  const firstMax = maximal[0];
  const allConcordant = maximal.every(w =>
    options.areValuesConcordant(w.item, firstMax.item)
  );

  if (!allConcordant) {
    return {
      status: 'ambiguous',
      winner: null,
      maximalCandidates: maximal.map(w => w.item),
      isUntimed: false
    };
  }

  return {
    status: 'shared_value',
    winner: firstMax.item,
    maximalCandidates: maximal.map(w => w.item),
    isUntimed: false
  };
}

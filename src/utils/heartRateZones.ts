import {
  HeartRateSample,
  HeartRateSessionData,
  HeartRateZoneBreakdown,
} from '../types/workout';

export type HeartRateZoneId = 'Z1' | 'Z2' | 'Z3' | 'Z4' | 'Z5';
export type HeartRateZoneKey = 'z1' | 'z2' | 'z3' | 'z4' | 'z5';
export type HeartRateZoneBreakdownKey = keyof HeartRateZoneBreakdown;

export interface HeartRateZoneDefinition {
  zone: HeartRateZoneId;
  key: HeartRateZoneKey;
  breakdownKey: HeartRateZoneBreakdownKey;
  minBpm: number;
  maxBpmExclusive: number | null;
  shortTitle: string;
  short: string;
  label: string;
  modalLabel: string;
  range: string;
  shortRange: string;
  color: string;
  text: string;
  bg: string;
  badge: string;
  border: string;
  bgGlow: string;
  barActiveClass: string;
  barInactiveClass: string;
  chipActiveClass: string;
  dotClass: string;
  previewStripClass: string;
  previewSubtitleClass: string;
}

export interface HeartRateZoneInfo {
  zone: 'Z0' | HeartRateZoneId;
  key: 'z0' | HeartRateZoneKey;
  breakdownKey: HeartRateZoneBreakdownKey | null;
  shortTitle: string;
  short: string;
  label: string;
  modalLabel: string;
  range: string;
  shortRange: string;
  color: string;
  text: string;
  bg: string;
  badge: string;
  border: string;
  bgGlow: string;
  percentMax: number;
}

export const HEART_RATE_BPM_MIN_EXCLUSIVE = 30;
export const HEART_RATE_BPM_MAX_EXCLUSIVE = 240;
export const HEART_RATE_REFERENCE_MAX_BPM = 190;
export const MAX_VALID_SAMPLE_GAP_MS = 10_000;

export const HEART_RATE_ZONES: readonly HeartRateZoneDefinition[] = [
  {
    zone: 'Z1',
    key: 'z1',
    breakdownKey: 'zone1RecoverySec',
    minBpm: 0,
    maxBpmExclusive: 115,
    shortTitle: 'Recupero',
    short: 'Z1 • Recupero',
    label: 'Zona 1 • Recupero / Warm-up',
    modalLabel: 'Zona 1 • Recupero / Warm-up',
    range: '< 115 BPM',
    shortRange: '< 115',
    color: 'text-blue-400',
    text: 'text-blue-400',
    bg: 'bg-blue-500/10 border-blue-500/30',
    badge: 'bg-blue-500/20 text-blue-400 border-blue-500/40',
    border: 'border-blue-500/40',
    bgGlow: 'from-blue-950/40 to-zinc-950',
    barActiveClass: 'bg-blue-500 ring-2 ring-blue-400 animate-pulse',
    barInactiveClass: 'bg-blue-500/25',
    chipActiveClass: 'border-blue-500/60 bg-blue-500/10',
    dotClass: 'bg-blue-500',
    previewStripClass: 'bg-blue-500/15 border-blue-500/40 text-blue-400',
    previewSubtitleClass: 'text-blue-300/80',
  },
  {
    zone: 'Z2',
    key: 'z2',
    breakdownKey: 'zone2AerobicSec',
    minBpm: 115,
    maxBpmExclusive: 135,
    shortTitle: 'Fondo',
    short: 'Z2 • Fondo Aerobico',
    label: 'Zona 2 • Fondo Aerobico (Fat Burn)',
    modalLabel: 'Zona 2 • Fondo Aerobico',
    range: '115 - 134 BPM',
    shortRange: '115-134',
    color: 'text-cyan-400',
    text: 'text-cyan-400',
    bg: 'bg-cyan-500/10 border-cyan-500/30',
    badge: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40',
    border: 'border-cyan-500/40',
    bgGlow: 'from-cyan-950/40 to-zinc-950',
    barActiveClass: 'bg-cyan-500 ring-2 ring-cyan-400 animate-pulse',
    barInactiveClass: 'bg-cyan-500/25',
    chipActiveClass: 'border-cyan-500/60 bg-cyan-500/10',
    dotClass: 'bg-cyan-500',
    previewStripClass: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-400',
    previewSubtitleClass: 'text-cyan-300/80',
  },
  {
    zone: 'Z3',
    key: 'z3',
    breakdownKey: 'zone3TempoSec',
    minBpm: 135,
    maxBpmExclusive: 155,
    shortTitle: 'Aerobico',
    short: 'Z3 • Tempo / Aerobico',
    label: 'Zona 3 • Aerobico Moderato / Tempo',
    modalLabel: 'Zona 3 • Aerobico / Tempo',
    range: '135 - 154 BPM',
    shortRange: '135-154',
    color: 'text-emerald-400',
    text: 'text-emerald-400',
    bg: 'bg-emerald-500/10 border-emerald-500/30',
    badge: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40',
    border: 'border-emerald-500/40',
    bgGlow: 'from-emerald-950/40 to-zinc-950',
    barActiveClass: 'bg-emerald-500 ring-2 ring-emerald-400 animate-pulse',
    barInactiveClass: 'bg-emerald-500/25',
    chipActiveClass: 'border-emerald-500/60 bg-emerald-500/10',
    dotClass: 'bg-emerald-500',
    previewStripClass: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400',
    previewSubtitleClass: 'text-emerald-300/80',
  },
  {
    zone: 'Z4',
    key: 'z4',
    breakdownKey: 'zone4ThresholdSec',
    minBpm: 155,
    maxBpmExclusive: 175,
    shortTitle: 'Soglia',
    short: 'Z4 • Soglia',
    label: 'Zona 4 • Soglia Anaerobica',
    modalLabel: 'Zona 4 • Soglia Anaerobica',
    range: '155 - 174 BPM',
    shortRange: '155-174',
    color: 'text-amber-400',
    text: 'text-amber-400',
    bg: 'bg-amber-500/10 border-amber-500/30',
    badge: 'bg-amber-500/20 text-amber-400 border-amber-500/40',
    border: 'border-amber-500/40',
    bgGlow: 'from-amber-950/40 to-zinc-950',
    barActiveClass: 'bg-amber-500 ring-2 ring-amber-400 animate-pulse',
    barInactiveClass: 'bg-amber-500/25',
    chipActiveClass: 'border-amber-500/60 bg-amber-500/10',
    dotClass: 'bg-amber-500',
    previewStripClass: 'bg-amber-500/15 border-amber-500/40 text-amber-400',
    previewSubtitleClass: 'text-amber-300/80',
  },
  {
    zone: 'Z5',
    key: 'z5',
    breakdownKey: 'zone5AnaerobicSec',
    minBpm: 175,
    maxBpmExclusive: null,
    shortTitle: 'Massimale',
    short: 'Z5 • Massimale',
    label: 'Zona 5 • Massimale / VO2 Max',
    modalLabel: 'Zona 5 • Massimale / VO2 Max',
    range: '≥ 175 BPM',
    shortRange: '≥ 175',
    color: 'text-red-400',
    text: 'text-red-400',
    bg: 'bg-red-500/10 border-red-500/30',
    badge: 'bg-red-500/20 text-red-400 border-red-500/40',
    border: 'border-red-500/40',
    bgGlow: 'from-red-950/40 to-zinc-950',
    barActiveClass: 'bg-red-500 ring-2 ring-red-400 animate-pulse',
    barInactiveClass: 'bg-red-500/25',
    chipActiveClass: 'border-red-500/60 bg-red-500/10',
    dotClass: 'bg-red-500',
    previewStripClass: 'bg-red-500/15 border-red-500/40 text-red-400',
    previewSubtitleClass: 'text-red-300/80',
  },
] as const;

const IDLE_ZONE_INFO: HeartRateZoneInfo = {
  zone: 'Z0',
  key: 'z0',
  breakdownKey: null,
  shortTitle: 'FC Assente',
  short: 'FC Assente',
  label: 'In attesa segnale',
  modalLabel: 'In attesa segnale',
  range: '--',
  shortRange: '--',
  color: 'text-zinc-500',
  text: 'text-zinc-400',
  bg: 'bg-zinc-800 border-zinc-700',
  badge: 'bg-zinc-800 text-zinc-400 border-zinc-700',
  border: 'border-zinc-800',
  bgGlow: 'from-zinc-900 to-zinc-950',
  percentMax: 0,
};

export function isValidHeartRateBpm(bpm: number | null | undefined): bpm is number {
  return (
    typeof bpm === 'number' &&
    Number.isFinite(bpm) &&
    bpm > HEART_RATE_BPM_MIN_EXCLUSIVE &&
    bpm < HEART_RATE_BPM_MAX_EXCLUSIVE
  );
}

export function emptyHeartRateZoneBreakdown(): HeartRateZoneBreakdown {
  return {
    zone1RecoverySec: 0,
    zone2AerobicSec: 0,
    zone3TempoSec: 0,
    zone4ThresholdSec: 0,
    zone5AnaerobicSec: 0,
  };
}

export function getHeartRateZoneDefinition(bpm: number): HeartRateZoneDefinition {
  for (const z of HEART_RATE_ZONES) {
    if (z.maxBpmExclusive === null || bpm < z.maxBpmExclusive) {
      return z;
    }
  }
  return HEART_RATE_ZONES[HEART_RATE_ZONES.length - 1];
}

export function getHeartRateZoneInfo(bpm: number | null | undefined): HeartRateZoneInfo {
  if (!isValidHeartRateBpm(bpm)) {
    return IDLE_ZONE_INFO;
  }

  const def = getHeartRateZoneDefinition(bpm);
  return {
    zone: def.zone,
    key: def.key,
    breakdownKey: def.breakdownKey,
    shortTitle: def.shortTitle,
    short: def.short,
    label: def.label,
    modalLabel: def.modalLabel,
    range: def.range,
    shortRange: def.shortRange,
    color: def.color,
    text: def.text,
    bg: def.bg,
    badge: def.badge,
    border: def.border,
    bgGlow: def.bgGlow,
    percentMax: Math.min(100, Math.round((bpm / HEART_RATE_REFERENCE_MAX_BPM) * 100)),
  };
}

export interface ComputeHeartRateZonesOptions {
  maxValidGapMs?: number;
  includeSimulated?: boolean;
}

export function computeHeartRateZonesFromSamples(
  samples: HeartRateSample[],
  options: ComputeHeartRateZonesOptions = {}
): HeartRateZoneBreakdown {
  const {
    maxValidGapMs = MAX_VALID_SAMPLE_GAP_MS,
    includeSimulated = false,
  } = options;

  const breakdown = emptyHeartRateZoneBreakdown();
  if (!Array.isArray(samples) || samples.length < 2) {
    return breakdown;
  }

  const validSamples = samples
    .filter(
      (s): s is HeartRateSample =>
        Boolean(s) &&
        Number.isFinite(s.timestamp) &&
        isValidHeartRateBpm(s.bpm) &&
        (includeSimulated || s.isSimulated !== true)
    )
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp);

  if (validSamples.length < 2) {
    return breakdown;
  }

  const accumulatedMs: Record<HeartRateZoneBreakdownKey, number> = {
    zone1RecoverySec: 0,
    zone2AerobicSec: 0,
    zone3TempoSec: 0,
    zone4ThresholdSec: 0,
    zone5AnaerobicSec: 0,
  };

  for (let i = 1; i < validSamples.length; i++) {
    const prev = validSamples[i - 1];
    const curr = validSamples[i];
    const deltaMs = curr.timestamp - prev.timestamp;

    if (deltaMs <= 0) {
      continue;
    }

    if (deltaMs > maxValidGapMs) {
      continue;
    }

    const zoneDef = getHeartRateZoneDefinition(prev.bpm);
    accumulatedMs[zoneDef.breakdownKey] += deltaMs;
  }

  return {
    zone1RecoverySec: Math.round(accumulatedMs.zone1RecoverySec / 1000),
    zone2AerobicSec: Math.round(accumulatedMs.zone2AerobicSec / 1000),
    zone3TempoSec: Math.round(accumulatedMs.zone3TempoSec / 1000),
    zone4ThresholdSec: Math.round(accumulatedMs.zone4ThresholdSec / 1000),
    zone5AnaerobicSec: Math.round(accumulatedMs.zone5AnaerobicSec / 1000),
  };
}

export function extractRealHeartRateSamples(
  hrData: HeartRateSessionData | undefined
): HeartRateSample[] {
  if (!hrData || hrData.isSimulated === true || !Array.isArray(hrData.samples)) {
    return [];
  }
  return hrData.samples.filter(
    s => Boolean(s) && s.isSimulated !== true && isValidHeartRateBpm(s.bpm)
  );
}

export interface RealHeartRateSessionMetrics {
  avgBpm: number;
  maxBpm: number;
  minBpm: number;
  samples: HeartRateSample[];
  zones: HeartRateZoneBreakdown;
  sampleCount: number;
  metricsSource: 'samples' | 'legacy_summary';
  hasSufficientSamplesForZones: boolean;
}

/**
 * Estrae le metriche fisiologiche reali da un record HeartRateSessionData salvato.
 * - Restituisce null se la sessione è esclusivamente simulata (`isSimulated: true`)
 *   o se contiene campioni ma nessuno reale valido.
 * - Con >= 2 campioni reali validi, ricalcola SEMPRE avg/min/max e zone dai campioni reali
 *   ignorando eventuali aggregati salvati incoerenti o stantii.
 * - Con 0 o 1 campione reale (< 2 campioni temporali validi), non inventa copertura
 *   temporale delle zone e distingue il fallback su riepilogo legacy compatibile.
 */
export function getRealHeartRateSessionMetrics(
  hrData: HeartRateSessionData | undefined
): RealHeartRateSessionMetrics | null {
  if (!hrData || hrData.isSimulated === true) {
    return null;
  }

  const rawSamples = Array.isArray(hrData.samples) ? hrData.samples : [];
  if (rawSamples.length === 0) {
    if (!isValidHeartRateBpm(hrData.avgBpm)) {
      return null;
    }
    const avgBpm = hrData.avgBpm;
    const maxBpm =
      isValidHeartRateBpm(hrData.maxBpm) && hrData.maxBpm >= avgBpm ? hrData.maxBpm : avgBpm;
    const minBpm =
      isValidHeartRateBpm(hrData.minBpm) && hrData.minBpm <= avgBpm ? hrData.minBpm : avgBpm;
    return {
      avgBpm,
      maxBpm,
      minBpm,
      samples: [],
      zones: hrData.zones || emptyHeartRateZoneBreakdown(),
      sampleCount: 0,
      metricsSource: 'legacy_summary',
      hasSufficientSamplesForZones: false,
    };
  }

  const realSamples = extractRealHeartRateSamples(hrData);
  if (realSamples.length === 0) {
    return null;
  }

  if (realSamples.length >= 2) {
    const avgBpm = Math.round(
      realSamples.reduce((sum, s) => sum + s.bpm, 0) / realSamples.length
    );
    const maxBpm = Math.max(...realSamples.map(s => s.bpm));
    const minBpm = Math.min(...realSamples.map(s => s.bpm));
    const zones = computeHeartRateZonesFromSamples(realSamples);
    const hasSufficientSamplesForZones =
      realSamples.filter(s => Number.isFinite(s.timestamp)).length >= 2;

    return {
      avgBpm,
      maxBpm,
      minBpm,
      samples: realSamples,
      zones,
      sampleCount: realSamples.length,
      metricsSource: 'samples',
      hasSufficientSamplesForZones,
    };
  }

  // Caso con esattamente 1 campione reale: mai inventare zone temporali.
  const sampleBpm = realSamples[0].bpm;
  const hasMixedOrInvalid = realSamples.length !== rawSamples.length;
  const savedAvgValid = isValidHeartRateBpm(hrData.avgBpm);
  const resolvedMin = isValidHeartRateBpm(hrData.minBpm) ? hrData.minBpm : sampleBpm;
  const resolvedMax = isValidHeartRateBpm(hrData.maxBpm) ? hrData.maxBpm : sampleBpm;
  const summaryConsistentWithSingleSample =
    !hasMixedOrInvalid &&
    savedAvgValid &&
    resolvedMin <= hrData.avgBpm &&
    hrData.avgBpm <= resolvedMax &&
    resolvedMin <= sampleBpm &&
    sampleBpm <= resolvedMax;

  if (summaryConsistentWithSingleSample) {
    return {
      avgBpm: hrData.avgBpm,
      maxBpm: resolvedMax,
      minBpm: resolvedMin,
      samples: realSamples,
      zones: emptyHeartRateZoneBreakdown(),
      sampleCount: 1,
      metricsSource: 'legacy_summary',
      hasSufficientSamplesForZones: false,
    };
  }

  return {
    avgBpm: sampleBpm,
    maxBpm: sampleBpm,
    minBpm: sampleBpm,
    samples: realSamples,
    zones: emptyHeartRateZoneBreakdown(),
    sampleCount: 1,
    metricsSource: 'samples',
    hasSufficientSamplesForZones: false,
  };
}

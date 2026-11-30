import { describe, expect, it } from 'vitest';
import {
  HEART_RATE_ZONES,
  MAX_VALID_SAMPLE_GAP_MS,
  computeHeartRateZonesFromSamples,
  emptyHeartRateZoneBreakdown,
  getHeartRateZoneInfo,
  getRealHeartRateSessionMetrics,
  isValidHeartRateBpm,
} from '../utils/heartRateZones';
import type { HeartRateSample, HeartRateSessionData } from '../types/workout';

const sample = (offsetMs: number, bpm: number, extra: Partial<HeartRateSample> = {}): HeartRateSample => ({
  timestamp: 1_700_000_000_000 + offsetMs,
  workoutSecond: Math.floor(offsetMs / 1000),
  bpm,
  ...extra,
});

describe('heartRateZones — validazione BPM e classificazione soglie', () => {
  it('esporta le 5 soglie autorevoli e MAX_VALID_SAMPLE_GAP_MS = 10_000', () => {
    expect(MAX_VALID_SAMPLE_GAP_MS).toBe(10_000);
    expect(HEART_RATE_ZONES.map(z => z.zone)).toEqual(['Z1', 'Z2', 'Z3', 'Z4', 'Z5']);
  });

  it('valida i BPM con predicato unico bpm > 30 && bpm < 240', () => {
    expect(isValidHeartRateBpm(30)).toBe(false);
    expect(isValidHeartRateBpm(31)).toBe(true);
    expect(isValidHeartRateBpm(239)).toBe(true);
    expect(isValidHeartRateBpm(240)).toBe(false);
    expect(isValidHeartRateBpm(0)).toBe(false);
    expect(isValidHeartRateBpm(-10)).toBe(false);
    expect(isValidHeartRateBpm(NaN)).toBe(false);
    expect(isValidHeartRateBpm(Infinity)).toBe(false);
    expect(isValidHeartRateBpm(null)).toBe(false);
    expect(isValidHeartRateBpm(undefined)).toBe(false);
  });

  it('classifica correttamente tutte le soglie inclusi i valori di confine', () => {
    expect(getHeartRateZoneInfo(null).zone).toBe('Z0');
    expect(getHeartRateZoneInfo(30).zone).toBe('Z0');
    expect(getHeartRateZoneInfo(240).zone).toBe('Z0');

    expect(getHeartRateZoneInfo(31).zone).toBe('Z1');
    expect(getHeartRateZoneInfo(114).zone).toBe('Z1');

    expect(getHeartRateZoneInfo(115).zone).toBe('Z2');
    expect(getHeartRateZoneInfo(134).zone).toBe('Z2');

    expect(getHeartRateZoneInfo(135).zone).toBe('Z3');
    expect(getHeartRateZoneInfo(154).zone).toBe('Z3');

    expect(getHeartRateZoneInfo(155).zone).toBe('Z4');
    expect(getHeartRateZoneInfo(174).zone).toBe('Z4');

    expect(getHeartRateZoneInfo(175).zone).toBe('Z5');
    expect(getHeartRateZoneInfo(239).zone).toBe('Z5');
  });
});

describe('heartRateZones — computeHeartRateZonesFromSamples (delta temporali reali)', () => {
  it('restituisce tutte le zone a zero con zero o un solo campione valido (nessun secondo fittizio)', () => {
    expect(computeHeartRateZonesFromSamples([])).toEqual(emptyHeartRateZoneBreakdown());
    expect(computeHeartRateZonesFromSamples([sample(0, 140)])).toEqual(emptyHeartRateZoneBreakdown());
    expect(
      computeHeartRateZonesFromSamples([sample(0, 30), sample(1000, 140), sample(2000, 240)])
    ).toEqual(emptyHeartRateZoneBreakdown());
  });

  it('accumula intervalli sub-secondo in millisecondi arrotondando solo alla fine', () => {
    const samples: HeartRateSample[] = [
      sample(0, 120),    // Z2
      sample(400, 120),  // +400ms Z2
      sample(1000, 120), // +600ms Z2 (tot 1000ms = 1s)
      sample(1400, 145), // +400ms Z2 (tot 1400ms -> 1s), cambia in Z3
      sample(2000, 145), // +600ms Z3
      sample(2900, 145), // +900ms Z3 (tot 1500ms -> 2s)
    ];

    const breakdown = computeHeartRateZonesFromSamples(samples);
    expect(breakdown).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 1,
      zone3TempoSec: 2,
      zone4ThresholdSec: 0,
      zone5AnaerobicSec: 0,
    });
  });

  it('gestisce delta temporali irregolari attribuendo intervallo al campione precedente', () => {
    const samples: HeartRateSample[] = [
      sample(0, 105),     // Z1 -> 1250ms
      sample(1250, 125),  // Z2 -> 2300ms
      sample(3550, 145),  // Z3 -> 900ms
      sample(4450, 165),  // Z4 -> 1750ms
      sample(6200, 182),  // Z5 -> 2000ms
      sample(8200, 110),
    ];

    const breakdown = computeHeartRateZonesFromSamples(samples);
    expect(breakdown).toEqual({
      zone1RecoverySec: 1,
      zone2AerobicSec: 2,
      zone3TempoSec: 1,
      zone4ThresholdSec: 2,
      zone5AnaerobicSec: 2,
    });
  });

  it('assegna delta zero ai timestamp duplicati', () => {
    const samples: HeartRateSample[] = [
      sample(0, 120),
      sample(0, 160), // duplicato -> delta 0
      sample(0, 180), // duplicato -> delta 0
      sample(2000, 180), // 2s attribuiti al precedente (180 -> Z5)
    ];

    const breakdown = computeHeartRateZonesFromSamples(samples);
    expect(breakdown).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 0,
      zone3TempoSec: 0,
      zone4ThresholdSec: 0,
      zone5AnaerobicSec: 2,
    });
  });

  it('ordina i timestamp non monotoni senza mutare array originale', () => {
    const unsorted: HeartRateSample[] = [
      sample(3000, 160), // Z4
      sample(0, 120),    // Z2 -> 1000ms
      sample(1000, 140), // Z3 -> 2000ms
      sample(5000, 160), // +2000ms per Z4
    ];
    const originalSnapshot = unsorted.map(s => s.timestamp);

    const breakdown = computeHeartRateZonesFromSamples(unsorted);
    expect(unsorted.map(s => s.timestamp)).toEqual(originalSnapshot);
    expect(breakdown).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 1,
      zone3TempoSec: 2,
      zone4ThresholdSec: 2,
      zone5AnaerobicSec: 0,
    });
  });

  it('include esattamente 10.000 ms, esclude gap > 10.000 ms e riparte dal nuovo campione', () => {
    const samples: HeartRateSample[] = [
      sample(0, 120),      // Z2
      sample(10_000, 140), // delta = 10_000ms -> incluso in Z2 (10s)
      sample(20_001, 160), // delta = 10_001ms -> ESCLUSO! Nuovo riferimento a 20_001ms (bpm 160, Z4)
      sample(23_001, 160), // delta = 3_000ms -> Z4 (3s)
    ];

    const breakdown = computeHeartRateZonesFromSamples(samples);
    expect(breakdown).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 10,
      zone3TempoSec: 0,
      zone4ThresholdSec: 3,
      zone5AnaerobicSec: 0,
    });
  });

  it('gestisce disconnessione e ripresa BLE escludendo il buco ma mantenendo entrambi i segmenti', () => {
    const samples: HeartRateSample[] = [
      sample(0, 142),       // Z3
      sample(1000, 144),    // +1s Z3
      sample(2000, 145),    // +1s Z3
      // Disconnessione BLE di 45 secondi
      sample(47_000, 162),  // gap 45s escluso; ripresa in Z4
      sample(48_000, 164),  // +1s Z4
      sample(49_000, 166),  // +1s Z4
    ];

    const breakdown = computeHeartRateZonesFromSamples(samples);
    expect(breakdown).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 0,
      zone3TempoSec: 2,
      zone4ThresholdSec: 2,
      zone5AnaerobicSec: 0,
    });
  });

  it('esclude i campioni simulati (isSimulated: true) dal calcolo reale di default', () => {
    const mixed: HeartRateSample[] = [
      sample(0, 180, { isSimulated: true }),
      sample(1000, 180, { isSimulated: true }),
      sample(2000, 180, { isSimulated: true }),
      sample(3000, 120, { isSimulated: false }),
      sample(5000, 125, { isSimulated: false }),
    ];

    expect(computeHeartRateZonesFromSamples(mixed)).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 2,
      zone3TempoSec: 0,
      zone4ThresholdSec: 0,
      zone5AnaerobicSec: 0,
    });
  });
});

describe('heartRateZones — getRealHeartRateSessionMetrics (Demo vs Reale vs Mista)', () => {
  it('esclude le sessioni esclusivamente simulate (isSimulated: true)', () => {
    const demoData: HeartRateSessionData = {
      avgBpm: 150,
      maxBpm: 165,
      minBpm: 130,
      samples: [sample(0, 145, { isSimulated: true }), sample(2000, 155, { isSimulated: true })],
      isSimulated: true,
    };
    expect(getRealHeartRateSessionMetrics(demoData)).toBeNull();
  });

  it('estrae esclusivamente i campioni reali nelle sessioni miste', () => {
    const mixedData: HeartRateSessionData = {
      avgBpm: 150,
      maxBpm: 185,
      minBpm: 120,
      isSimulated: false,
      samples: [
        sample(0, 185, { isSimulated: true }),
        sample(1000, 185, { isSimulated: true }),
        sample(2000, 120, { isSimulated: false }),
        sample(5000, 126, { isSimulated: false }),
      ],
    };

    const metrics = getRealHeartRateSessionMetrics(mixedData);
    expect(metrics).not.toBeNull();
    expect(metrics?.sampleCount).toBe(2);
    expect(metrics?.metricsSource).toBe('samples');
    expect(metrics?.hasSufficientSamplesForZones).toBe(true);
    expect(metrics?.avgBpm).toBe(123);
    expect(metrics?.minBpm).toBe(120);
    expect(metrics?.maxBpm).toBe(126);
    expect(metrics?.zones).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 3,
      zone3TempoSec: 0,
      zone4ThresholdSec: 0,
      zone5AnaerobicSec: 0,
    });
  });

  it('ricalcola sempre avg/min/max/zone dai campioni reali (>=2) ignorando aggregati salvati incoerenti o stantii', () => {
    const staleAggregatesData: HeartRateSessionData = {
      avgBpm: 175,
      maxBpm: 192,
      minBpm: 158,
      isSimulated: false,
      zones: {
        zone1RecoverySec: 0,
        zone2AerobicSec: 0,
        zone3TempoSec: 0,
        zone4ThresholdSec: 600,
        zone5AnaerobicSec: 300,
      },
      samples: [
        sample(0, 120, { isSimulated: false }),
        sample(5000, 130, { isSimulated: false }),
      ],
    };

    const metrics = getRealHeartRateSessionMetrics(staleAggregatesData);
    expect(metrics).not.toBeNull();
    expect(metrics?.metricsSource).toBe('samples');
    expect(metrics?.hasSufficientSamplesForZones).toBe(true);
    expect(metrics?.avgBpm).toBe(125);
    expect(metrics?.minBpm).toBe(120);
    expect(metrics?.maxBpm).toBe(130);
    expect(metrics?.zones).toEqual({
      zone1RecoverySec: 0,
      zone2AerobicSec: 5,
      zone3TempoSec: 0,
      zone4ThresholdSec: 0,
      zone5AnaerobicSec: 0,
    });
  });

  it('non inventa copertura temporale delle zone con 1 solo campione e rifiuta riepiloghi incoerenti', () => {
    const contradictorySingle: HeartRateSessionData = {
      avgBpm: 178,
      maxBpm: 185,
      minBpm: 165,
      isSimulated: false,
      zones: {
        zone1RecoverySec: 0,
        zone2AerobicSec: 0,
        zone3TempoSec: 0,
        zone4ThresholdSec: 300,
        zone5AnaerobicSec: 0,
      },
      samples: [sample(0, 128, { isSimulated: false })],
    };

    const rejected = getRealHeartRateSessionMetrics(contradictorySingle);
    expect(rejected).not.toBeNull();
    expect(rejected?.metricsSource).toBe('samples');
    expect(rejected?.hasSufficientSamplesForZones).toBe(false);
    expect(rejected?.avgBpm).toBe(128);
    expect(rejected?.minBpm).toBe(128);
    expect(rejected?.maxBpm).toBe(128);
    expect(rejected?.zones).toEqual(emptyHeartRateZoneBreakdown());

    const consistentLegacySingle: HeartRateSessionData = {
      avgBpm: 130,
      maxBpm: 145,
      minBpm: 112,
      isSimulated: false,
      zones: {
        zone1RecoverySec: 0,
        zone2AerobicSec: 120,
        zone3TempoSec: 0,
        zone4ThresholdSec: 0,
        zone5AnaerobicSec: 0,
      },
      samples: [sample(0, 130, { isSimulated: false })],
    };

    const legacySingle = getRealHeartRateSessionMetrics(consistentLegacySingle);
    expect(legacySingle).not.toBeNull();
    expect(legacySingle?.metricsSource).toBe('legacy_summary');
    expect(legacySingle?.hasSufficientSamplesForZones).toBe(false);
    expect(legacySingle?.avgBpm).toBe(130);
    expect(legacySingle?.maxBpm).toBe(145);
    expect(legacySingle?.minBpm).toBe(112);
    expect(legacySingle?.zones).toEqual(emptyHeartRateZoneBreakdown());
  });

  it('distingue i record legacy privi di campioni con metricsSource = legacy_summary', () => {
    const legacyNoSamples: HeartRateSessionData = {
      avgBpm: 142,
      maxBpm: 160,
      minBpm: 118,
      samples: [],
      isSimulated: false,
    };

    const metrics = getRealHeartRateSessionMetrics(legacyNoSamples);
    expect(metrics).not.toBeNull();
    expect(metrics?.metricsSource).toBe('legacy_summary');
    expect(metrics?.hasSufficientSamplesForZones).toBe(false);
    expect(metrics?.sampleCount).toBe(0);
    expect(metrics?.avgBpm).toBe(142);
    expect(metrics?.zones).toEqual(emptyHeartRateZoneBreakdown());
  });
});

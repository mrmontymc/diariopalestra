import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REST_IDLE_SECONDS,
  INTERRUPTED_REST_MIN_RECORD_SEC,
  adjustRestTimerState,
  applyRestOutcomeToSession,
  buildClosureOutcomeForTimer,
  computeElapsedRestSeconds,
  createRestTimerState,
  deriveRestTimerSnapshot,
  finalizeSessionRestForArchive,
  pauseRestTimerState,
  reconcileRestTimerState,
  reconcileSessionRestOnHydration,
  resumeRestTimerState,
  sanitizePersistedRestTimer,
} from '../utils/restTimerEngine';
import { WorkoutSessionLog } from '../types/workout';
import { createBackupExport, validateAndParseBackup } from '../utils/backupService';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';

function makeSession(overrides: Partial<WorkoutSessionLog> = {}): WorkoutSessionLog {
  return {
    id: 'sess_test_1',
    routineId: 'routine_1',
    routineTitle: 'Allenamento Test',
    dayKey: 'lun',
    date: '2026-11-28T10:00:00.000Z',
    startTime: 1_795_860_000_000,
    durationSec: 0,
    completed: false,
    exerciseLogs: [
      {
        variantId: 'back_squat',
        variantName: 'Back squat',
        isFondamentale: true,
        sets: [
          {
            setNumber: 1,
            targetWeight: 80,
            actualWeight: 80,
            targetReps: 5,
            actualReps: 5,
            completed: true,
          },
          {
            setNumber: 2,
            targetWeight: 80,
            actualWeight: 80,
            targetReps: 5,
            actualReps: 5,
            completed: false,
          },
        ],
      },
    ],
    totalActualRestSec: 0,
    averageRestSec: 0,
    restPeriods: [],
    ...overrides,
  };
}

describe('restTimerEngine — dominio temporale puro', () => {
  it('avvia un recupero con timestamp assoluti, ID univoco e residuo iniziale esatto', () => {
    const start = 1_795_860_000_000;
    const t1 = createRestTimerState({
      durationSeconds: 90,
      label: 'Recupero Squat',
      nextUp: 'Serie 2',
      now: start,
    });
    const t2 = createRestTimerState({
      durationSeconds: 90,
      label: 'Recupero Squat',
      now: start,
    });

    expect(t1.id).toBeTruthy();
    expect(t2.id).toBeTruthy();
    expect(t1.id).not.toBe(t2.id);
    expect(t1.status).toBe('running');
    expect(t1.startedAt).toBe(start);
    expect(t1.endsAt).toBe(start + 90_000);
    expect(t1.targetDurationSeconds).toBe(90);
    expect(t1.pausedAt).toBeNull();
    expect(t1.pausedRemainingMs).toBeNull();
    expect(t1.totalPausedMs).toBe(0);

    const snap = deriveRestTimerSnapshot(t1, start);
    expect(snap.secondsRemaining).toBe(90);
    expect(snap.elapsedSeconds).toBe(0);
    expect(snap.isRunning).toBe(true);
    expect(snap.isPaused).toBe(false);
  });

  it('deriva tempo residuo ed effettivo da timestamp con Math.floor (zero secondi parziali)', () => {
    const start = 1_795_860_000_000;
    const timer = createRestTimerState({ durationSeconds: 90, label: 'Recupero', now: start });

    // A 9.999ms trascorsi, il 10° secondo NON è ancora interamente trascorso
    const at9999 = start + 9_999;
    expect(computeElapsedRestSeconds(timer, at9999, 'live')).toBe(9);
    const snap9999 = deriveRestTimerSnapshot(timer, at9999);
    expect(snap9999.elapsedSeconds).toBe(9);
    expect(snap9999.secondsRemaining).toBe(81); // ceil(80001 / 1000)

    // A 10.000ms esatti
    const at10000 = start + 10_000;
    expect(computeElapsedRestSeconds(timer, at10000, 'live')).toBe(10);
    expect(deriveRestTimerSnapshot(timer, at10000).secondsRemaining).toBe(80);
  });

  it('gestisce scadenza esatta e throttling estremo senza drift e senza contare tempo oltre endsAt', () => {
    const start = 1_795_860_000_000;
    const timer = createRestTimerState({ durationSeconds: 90, label: 'Recupero', now: start });

    // Salto temporale di 47 secondi per throttling UI
    const afterThrottle = start + 47_350;
    const snapMid = deriveRestTimerSnapshot(timer, afterThrottle);
    expect(snapMid.secondsRemaining).toBe(43);
    expect(snapMid.elapsedSeconds).toBe(47);

    // Scadenza rilevata 25 secondi dopo endsAt: la chiusura rispetta endsAt esatto
    const lateWakeup = start + 115_000;
    const rec = reconcileRestTimerState(timer, lateWakeup);
    expect(rec.kind).toBe('completed');
    if (rec.kind === 'completed') {
      expect(rec.outcome.timestamp).toBe(timer.endsAt);
      expect(rec.outcome.durationSec).toBe(90);
      expect(rec.outcome.targetSec).toBe(90);
      expect(rec.outcome.restId).toBe(timer.id);
    }
  });

  it('gestisce pausa e ripresa escludendo integralmente gli intervalli di pausa', () => {
    const start = 1_795_860_000_000;
    const timer = createRestTimerState({ durationSeconds: 90, label: 'Recupero', now: start });

    // Pausa dopo 12.600ms (12 secondi interi riposati)
    const pauseAt = start + 12_600;
    const pauseRes = pauseRestTimerState(timer, pauseAt);
    expect(pauseRes.kind).toBe('updated');
    if (pauseRes.kind !== 'updated') return;

    const pausedTimer = pauseRes.timer;
    expect(pausedTimer.status).toBe('paused');
    expect(pausedTimer.pausedAt).toBe(pauseAt);
    expect(pausedTimer.pausedRemainingMs).toBe(77_400);

    // Passano 5 minuti in pausa: residuo ed elapsed restano congelati
    const duringPause = pauseAt + 300_000;
    const pausedSnap = deriveRestTimerSnapshot(pausedTimer, duringPause);
    expect(pausedSnap.isRunning).toBe(false);
    expect(pausedSnap.isPaused).toBe(true);
    expect(pausedSnap.secondsRemaining).toBe(78);
    expect(pausedSnap.elapsedSeconds).toBe(12);

    // Ripresa dopo 300s di pausa
    const resumed = resumeRestTimerState(pausedTimer, duringPause)!;
    expect(resumed.status).toBe('running');
    expect(resumed.pausedAt).toBeNull();
    expect(resumed.pausedRemainingMs).toBeNull();
    expect(resumed.totalPausedMs).toBe(300_000);
    expect(resumed.endsAt).toBe(duringPause + 77_400);

    // Alla scadenza finale: wall-clock = 390s, pausa = 300s, recupero effettivo = 90s esatti
    const finalRec = reconcileRestTimerState(resumed, resumed.endsAt + 2_000);
    expect(finalRec.kind).toBe('completed');
    if (finalRec.kind === 'completed') {
      expect(finalRec.outcome.durationSec).toBe(90);
      expect(finalRec.outcome.targetSec).toBe(90);
    }
  });

  it('gestisce +15s e -15s in esecuzione senza alterare retroattivamente il tempo già riposato', () => {
    const start = 1_795_860_000_000;
    const timer = createRestTimerState({ durationSeconds: 90, label: 'Recupero', now: start });

    // Dopo 10.4s aggiunge +15s
    const tAdd = start + 10_400;
    const added = adjustRestTimerState(timer, 15, tAdd);
    expect(added.kind).toBe('updated');
    if (added.kind !== 'updated') return;

    expect(added.timer.targetDurationSeconds).toBe(105);
    expect(added.timer.endsAt).toBe(start + 105_000);
    expect(computeElapsedRestSeconds(added.timer, tAdd, 'live')).toBe(10);

    // Subito dopo toglie -15s: il tempo riposato rimane 10s, non sale né scende
    const sub = adjustRestTimerState(added.timer, -15, tAdd);
    expect(sub.kind).toBe('updated');
    if (sub.kind !== 'updated') return;
    expect(sub.timer.targetDurationSeconds).toBe(90);
    expect(sub.timer.endsAt).toBe(start + 90_000);
    expect(computeElapsedRestSeconds(sub.timer, tAdd, 'live')).toBe(10);
  });

  it('gestisce -15s che determina una scadenza immediata mantenendo distinta durata programmata ed effettiva', () => {
    const start = 1_795_860_000_000;
    const timer = createRestTimerState({ durationSeconds: 90, label: 'Recupero', now: start });

    // A 80.5s trascorsi (restano 9.5s), -15s porta il timer a scadenza immediata
    const clickAt = start + 80_500;
    const res = adjustRestTimerState(timer, -15, clickAt);
    expect(res.kind).toBe('completed');
    if (res.kind === 'completed') {
      expect(res.outcome.timestamp).toBe(clickAt);
      expect(res.outcome.targetSec).toBe(75); // durata programmata aggiornata
      expect(res.outcome.durationSec).toBe(80); // tempo effettivamente riposato fino a clickAt (Math.floor)
    }
  });

  it('gestisce +15s e -15s durante una pausa senza riattivare il timer e gestendo scadenza da pausa', () => {
    const start = 1_795_860_000_000;
    const timer = createRestTimerState({ durationSeconds: 30, label: 'Recupero', now: start });

    // Pausa dopo 12.2s (restano 17.8s)
    const pauseAt = start + 12_200;
    const pRes = pauseRestTimerState(timer, pauseAt);
    expect(pRes.kind).toBe('updated');
    if (pRes.kind !== 'updated') return;

    const afterWait = pauseAt + 20_000;
    // +15s in pausa -> resta paused, target 45s, residuo 32.8s, elapsed ancora 12s
    const plusInPause = adjustRestTimerState(pRes.timer, 15, afterWait);
    expect(plusInPause.kind).toBe('updated');
    if (plusInPause.kind !== 'updated') return;
    expect(plusInPause.timer.status).toBe('paused');
    expect(plusInPause.timer.pausedAt).toBe(pauseAt);
    expect(plusInPause.timer.targetDurationSeconds).toBe(45);
    expect(plusInPause.timer.pausedRemainingMs).toBe(32_800);
    expect(computeElapsedRestSeconds(plusInPause.timer, afterWait, 'live')).toBe(12);

    // -15s in pausa -> torna a 30s target, 17.8s residui, sempre paused
    const minusInPause = adjustRestTimerState(plusInPause.timer, -15, afterWait);
    expect(minusInPause.kind).toBe('updated');
    if (minusInPause.kind !== 'updated') return;
    expect(minusInPause.timer.status).toBe('paused');
    expect(minusInPause.timer.pausedRemainingMs).toBe(17_800);

    // -20s che azzera il residuo in pausa -> completa usando pausedAt (12s riposati, pausa esclusa)
    const finishFromPause = adjustRestTimerState(minusInPause.timer, -20, afterWait);
    expect(finishFromPause.kind).toBe('completed');
    if (finishFromPause.kind === 'completed') {
      expect(finishFromPause.outcome.durationSec).toBe(12);
      expect(finishFromPause.outcome.targetSec).toBe(10);
    }
  });

  it('sanitizza ed elimina dati persistiti corrotti o incompleti senza crash', () => {
    expect(sanitizePersistedRestTimer(null)).toBeNull();
    expect(sanitizePersistedRestTimer('corrupted')).toBeNull();
    expect(sanitizePersistedRestTimer({ status: 'running' })).toBeNull();
    expect(
      sanitizePersistedRestTimer({
        id: 'rest_1',
        status: 'paused',
        startedAt: 1000,
        targetDurationSeconds: 90,
        endsAt: 91000,
        pausedAt: null, // invalido per paused
        pausedRemainingMs: 5000,
        totalPausedMs: 0,
        label: 'Test',
      })
    ).toBeNull();
    expect(
      sanitizePersistedRestTimer({
        id: 'rest_1',
        status: 'running',
        startedAt: -10,
        targetDurationSeconds: 90,
        endsAt: 91000,
        pausedAt: null,
        pausedRemainingMs: null,
        totalPausedMs: 0,
        label: 'Test',
      })
    ).toBeNull();

    const sessionWithCorruptTimer = makeSession({
      activeRestTimer: { broken: true } as unknown as WorkoutSessionLog['activeRestTimer'],
    });
    const res = reconcileSessionRestOnHydration(sessionWithCorruptTimer, 1_795_860_050_000);
    expect(res.didChange).toBe(true);
    expect(res.session?.activeRestTimer).toBeNull();
    expect(res.session?.exerciseLogs).toHaveLength(1);
  });

  it('garantisce idempotenza su ripristino ripetuto dello stesso timer scaduto', () => {
    const start = 1_795_860_000_000;
    const timer = createRestTimerState({ durationSeconds: 60, label: 'Recupero', now: start });
    const session = makeSession({ activeRestTimer: timer });

    const reopenTime = start + 120_000;
    const first = reconcileSessionRestOnHydration(session, reopenTime);
    expect(first.didChange).toBe(true);
    expect(first.session?.activeRestTimer).toBeNull();
    expect(first.session?.restPeriods).toHaveLength(1);
    expect(first.session?.totalActualRestSec).toBe(60);

    // Simula doppio ripristino con stesso oggetto timer residuo accanto a restPeriods già popolato
    const duplicatedPayload = {
      ...first.session!,
      activeRestTimer: timer,
    };
    const second = reconcileSessionRestOnHydration(duplicatedPayload, reopenTime + 5_000);
    expect(second.session?.activeRestTimer).toBeNull();
    expect(second.session?.restPeriods).toHaveLength(1);
    expect(second.session?.totalActualRestSec).toBe(60);
    expect(second.session?.averageRestSec).toBe(60);
  });

  it('finalizza correttamente recupero attivo o in pausa prima dell’archiviazione seduta', () => {
    const start = 1_795_860_000_000;
    const activeTimer = createRestTimerState({ durationSeconds: 90, label: 'Recupero A', now: start });
    const sessionActive = makeSession({ activeRestTimer: activeTimer });

    const archivedFromActive = finalizeSessionRestForArchive(sessionActive, start + 25_900);
    expect('activeRestTimer' in archivedFromActive).toBe(false);
    expect(archivedFromActive.restPeriods).toHaveLength(1);
    expect(archivedFromActive.restPeriods[0].durationSec).toBe(25);
    expect(archivedFromActive.totalActualRestSec).toBe(25);
    expect(archivedFromActive.averageRestSec).toBe(25);

    // Caso con timer in pausa: chiusura esclude il tempo di pausa
    const paused = pauseRestTimerState(activeTimer, start + 18_400);
    expect(paused.kind).toBe('updated');
    if (paused.kind !== 'updated') return;
    const sessionPaused = makeSession({ activeRestTimer: paused.timer });
    const archivedFromPaused = finalizeSessionRestForArchive(sessionPaused, start + 200_000);
    expect('activeRestTimer' in archivedFromPaused).toBe(false);
    expect(archivedFromPaused.restPeriods).toHaveLength(1);
    expect(archivedFromPaused.restPeriods[0].durationSec).toBe(18);
    expect(archivedFromPaused.totalActualRestSec).toBe(18);
  });

  it('rispetta la soglia di interruzione e mantiene compatibilità con backup v0/v1 e sessioni pre-Prompt 04', () => {
    const start = 1_795_860_000_000;
    const timer = createRestTimerState({ durationSeconds: 90, label: 'Recupero', now: start });

    // Interruzione rapida (<= 3s) non sporca restPeriods
    const quickCancel = buildClosureOutcomeForTimer(timer, start + 3_000, INTERRUPTED_REST_MIN_RECORD_SEC);
    const sQuick = applyRestOutcomeToSession(makeSession({ activeRestTimer: timer }), quickCancel, null);
    expect(sQuick.restPeriods).toHaveLength(0);
    expect(sQuick.totalActualRestSec).toBe(0);

    // Sessione pre-Prompt 04 priva di activeRestTimer e restId
    const prePrompt04Session = makeSession({
      completed: true,
      durationSec: 1800,
      restPeriods: [
        { timestamp: start, targetSec: 90, durationSec: 90, label: 'Recupero Storico' },
      ],
      totalActualRestSec: 90,
      averageRestSec: 90,
    });
    const activeWithTimer = makeSession({
      activeRestTimer: createRestTimerState({ durationSeconds: 90, label: 'Recupero Live', now: start }),
    });

    const exportRes = createBackupExport({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      sessionLogs: [prePrompt04Session],
      activeSession: activeWithTimer,
      userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 30 },
      preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
      progressions: { activeProgression: null },
    });
    expect(exportRes.ok).toBe(true);
    if (!exportRes.ok) return;

    const validatedV1 = validateAndParseBackup(exportRes.json, {
      userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 30 },
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null,
      activeSession: null,
      activeProgression: null,
    });
    expect(validatedV1.ok).toBe(true);

    // Backup legacy v0 senza activeRestTimer e senza restId
    const legacyV0Json = JSON.stringify({
      routines: DEFAULT_WEEKLY_ROUTINES,
      variants: INITIAL_EXERCISE_VARIANTS,
      variantWeights: {},
      sessionLogs: [prePrompt04Session],
      exportedAt: '2026-11-20T12:00:00.000Z',
    });
    const validatedV0 = validateAndParseBackup(legacyV0Json, {
      userProfile: { gender: 'uomo', weightKg: 75, heightCm: 178, age: 30 },
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null,
      activeSession: null,
      activeProgression: null,
    });
    expect(validatedV0.ok).toBe(true);

    // Default snapshot idle coerente
    expect(deriveRestTimerSnapshot(null, start).totalSeconds).toBe(DEFAULT_REST_IDLE_SECONDS);
  });
});

// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { WorkoutHistoryView } from '../components/WorkoutHistoryView';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { analyzeMetconContext } from '../utils/metconContextAnalyzer';

const ContextProbe: React.FC = () => {
  const workout = useWorkout();
  const theme = useTheme();
  const [lastResult, setLastResult] = React.useState<string>('idle');

  return (
    <div>
      <span data-testid="routines-count">{workout.routines.length}</span>
      <span data-testid="sessions-count">{workout.sessionLogs.length}</span>
      <span data-testid="weight-kg">{workout.userProfile.weightKg}</span>
      <span data-testid="ui-theme">{theme.uiTheme}</span>
      <span data-testid="volleyball">{String(workout.playedVolleyballFriday)}</span>
      <span data-testid="metcon-inv-state">{workout.metconInventory.availabilityState}</span>
      <span data-testid="metcon-inv-preset">{String(workout.metconInventory.presetId)}</span>
      <span data-testid="metcon-inv-eq">
        {workout.metconInventory.availableEquipment === null
          ? 'null'
          : JSON.stringify(workout.metconInventory.availableEquipment)}
      </span>
      <span data-testid="active-session-title">{workout.activeSession?.routineTitle || 'none'}</span>
      <span data-testid="storage-warning">{workout.storageWarning || 'none'}</span>
      <span data-testid="last-result">{lastResult}</span>

      <button
        type="button"
        onClick={() => {
          workout.updateUserProfile({ weightKg: 82 });
          workout.setPlayedVolleyballFriday(true);
          workout.setMetconInventoryPreset('home_gym_essential', 1_700_000_000_000);
          theme.setUiTheme('apple3d');
          workout.startEmptyWorkout('Seduta Live');
        }}
      >
        Mutate State
      </button>

      <button
        type="button"
        onClick={() => {
          workout.setMetconInventoryPreset('full_gym', 1_700_000_111_000);
        }}
      >
        Set Full Gym
      </button>

      <button
        type="button"
        onClick={() => {
          workout.resetMetconInventory();
        }}
      >
        Reset Metcon Inv
      </button>

      <button
        type="button"
        onClick={() => {
          const exported = workout.createBackupExport();
          if (exported.ok) {
            window.localStorage.setItem('__captured_export__', exported.json);
            setLastResult('exported');
          }
        }}
      >
        Capture Export
      </button>

      <button
        type="button"
        onClick={() => {
          const raw = window.localStorage.getItem('__captured_export__') || '';
          const prep = workout.prepareBackupImport(raw);
          if (!prep.ok) {
            setLastResult(`invalid:${prep.code}`);
            return;
          }
          const res = workout.commitBackupImport(prep.payload);
          setLastResult(res.ok ? 'imported' : `failed:${res.rolledBack}`);
        }}
      >
        Commit Captured
      </button>

      <button
        type="button"
        onClick={() => {
          const ok = workout.importUserData('{not-valid');
          setLastResult(ok ? 'bad-ok' : 'rejected');
        }}
      >
        Import Invalid
      </button>
    </div>
  );
};

describe('Integrazione Backup/Import con WorkoutContext, ThemeContext e WorkoutHistoryView', () => {
  it('sincronizza gli state React (profilo, preferenze, tema, storico) al ripristino senza refresh e blocca import invalidi', () => {
    render(
      <ThemeProvider>
        <WorkoutProvider>
          <ContextProbe />
        </WorkoutProvider>
      </ThemeProvider>
    );

    expect(screen.getByTestId('weight-kg')).toHaveTextContent('75');
    expect(screen.getByTestId('ui-theme')).toHaveTextContent('apple3d');
    expect(screen.getByTestId('volleyball')).toHaveTextContent('false');

    // Modifica stato, esporta, poi resetta lo stato e verifica che l'import ripristini tutto
    fireEvent.click(screen.getByText('Mutate State'));
    expect(screen.getByTestId('weight-kg')).toHaveTextContent('82');
    expect(screen.getByTestId('ui-theme')).toHaveTextContent('apple3d');
    expect(screen.getByTestId('volleyball')).toHaveTextContent('true');

    fireEvent.click(screen.getByText('Capture Export'));
    expect(screen.getByTestId('last-result')).toHaveTextContent('exported');

    // Modifica il backup salvato aggiungendo una sessione reale e peso diverso
    const captured = JSON.parse(window.localStorage.getItem('__captured_export__')!);
    captured.data.userProfile.weightKg = 91;
    captured.data.preferences.uiTheme = 'dark';
    captured.data.preferences.playedVolleyballFriday = false;
    captured.data.sessionLogs = [
      {
        id: 'restored_sess_1',
        routineId: 'r1',
        routineTitle: 'Seduta Ripristinata',
        date: '2026-11-26T15:00:00.000Z',
        startTime: 1_795_700_000_000,
        durationSec: 2400,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
      },
    ];
    window.localStorage.setItem('__captured_export__', JSON.stringify(captured));

    // Un import non valido non altera nulla
    fireEvent.click(screen.getByText('Import Invalid'));
    expect(screen.getByTestId('last-result')).toHaveTextContent('rejected');
    expect(screen.getByTestId('weight-kg')).toHaveTextContent('82');
    expect(screen.getByTestId('ui-theme')).toHaveTextContent('apple3d');

    // Un import valido aggiorna tutti gli state React mantenendo il tema unico Apple 3D a runtime
    fireEvent.click(screen.getByText('Commit Captured'));
    expect(screen.getByTestId('last-result')).toHaveTextContent('imported');
    expect(screen.getByTestId('weight-kg')).toHaveTextContent('91');
    expect(screen.getByTestId('ui-theme')).toHaveTextContent('apple3d');
    expect(screen.getByTestId('volleyball')).toHaveTextContent('false');
    expect(screen.getByTestId('sessions-count')).toHaveTextContent('1');
    expect(document.documentElement.dataset.uiTheme).toBe('apple3d');
  });

  it('mantiene intatti stato React e localStorage ed espone storageWarning in caso di QuotaExceededError durante import', () => {
    render(
      <ThemeProvider>
        <WorkoutProvider>
          <ContextProbe />
        </WorkoutProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByText('Capture Export'));
    const captured = JSON.parse(window.localStorage.getItem('__captured_export__')!);
    captured.data.userProfile.weightKg = 99;
    window.localStorage.setItem('__captured_export__', JSON.stringify(captured));

    const originalSetItem = Storage.prototype.setItem;
    let shouldFailForwardWrite = true;
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === STORAGE_KEYS.SESSION_LOGS && shouldFailForwardWrite) {
        shouldFailForwardWrite = false;
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      return originalSetItem.call(this, key, value);
    });

    try {
      fireEvent.click(screen.getByText('Commit Captured'));
      expect(setSpy).toHaveBeenCalled();
      expect(screen.getByTestId('last-result')).toHaveTextContent('failed:true');
      // Stato React e localStorage NON aggiornati al peso 99 perché la transazione è fallita con rollback
      expect(screen.getByTestId('weight-kg')).toHaveTextContent('75');
      expect(window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS)).toBe('[]');
      expect(screen.getByTestId('storage-warning')).not.toHaveTextContent('none');
    } finally {
      setSpy.mockRestore();
    }
  });

  it('richiede verifica preliminare e conferma esplicita nella modale Backup di WorkoutHistoryView', () => {
    render(
      <ThemeProvider>
        <WorkoutProvider>
          <WorkoutHistoryView />
          <ContextProbe />
        </WorkoutProvider>
      </ThemeProvider>
    );

    // Cattura un backup valido e poi aggiungi una seduta al JSON catturato
    fireEvent.click(screen.getByText('Capture Export'));
    const captured = JSON.parse(window.localStorage.getItem('__captured_export__')!);
    captured.data.sessionLogs = [
      {
        id: 'ui_sess_1',
        routineId: 'r1',
        routineTitle: 'Test UI Confirm',
        date: '2026-11-26T12:00:00.000Z',
        startTime: 1_795_694_400_000,
        durationSec: 1200,
        completed: true,
        exerciseLogs: [],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: [],
      },
    ];

    // Apri modale Backup
    fireEvent.click(screen.getByTitle('Backup e ripristino dati'));

    const textarea = screen.getByPlaceholderText(/Seleziona un file \.json/i);
    // Test input invalido -> mostra errore
    fireEvent.change(textarea, { target: { value: '{"format":"wrong"}' } });
    fireEvent.click(screen.getByText('Verifica backup prima del ripristino'));
    expect(screen.getByRole('alert')).toHaveTextContent(/non riconosciuto/i);
    expect(screen.getByTestId('sessions-count')).toHaveTextContent('0');

    // Test input valido -> mostra riepilogo e chiede conferma SENZA avere ancora sovrascritto
    fireEvent.change(textarea, { target: { value: JSON.stringify(captured) } });
    fireEvent.click(screen.getByText('Verifica backup prima del ripristino'));
    expect(screen.getByText(/Backup verificato \(v2\)/i)).toBeInTheDocument();
    expect(screen.getByTestId('sessions-count')).toHaveTextContent('0');

    // Conferma esplicita -> ora ripristina davvero
    fireEvent.click(screen.getByText('Sostituisci dati'));
    expect(screen.getByTestId('sessions-count')).toHaveTextContent('1');
  });

  it('preserva activeSession, userProfile e preferences in React e localStorage quando si importa un backup legacy v0', () => {
    window.localStorage.setItem(STORAGE_KEYS.PRS_RESET_AT, '1795000000000');

    render(
      <ThemeProvider>
        <WorkoutProvider>
          <ContextProbe />
        </WorkoutProvider>
      </ThemeProvider>
    );

    // Imposta dati personali e sessione attiva
    fireEvent.click(screen.getByText('Mutate State'));
    expect(screen.getByTestId('weight-kg')).toHaveTextContent('82');
    expect(screen.getByTestId('ui-theme')).toHaveTextContent('apple3d');
    expect(screen.getByTestId('volleyball')).toHaveTextContent('true');
    expect(screen.getByTestId('active-session-title')).toHaveTextContent('Seduta Live');

    // Cattura i dati v1 per costruire un payload legacy v0 autentico (senza userProfile, activeSession, preferences)
    fireEvent.click(screen.getByText('Capture Export'));
    const v1 = JSON.parse(window.localStorage.getItem('__captured_export__')!);

    const legacyBackup = {
      routines: v1.data.routines,
      variants: v1.data.variants,
      variantWeights: v1.data.variantWeights,
      sessionLogs: [
        {
          id: 'legacy_sess_1',
          routineId: 'r1',
          routineTitle: 'Seduta Legacy Importata',
          date: '2026-11-24T18:00:00.000Z',
          startTime: 1_795_543_200_000,
          durationSec: 1800,
          completed: true,
          exerciseLogs: [],
          totalActualRestSec: 0,
          averageRestSec: 0,
          restPeriods: [],
        },
      ],
      activeProgression: null,
      exportedAt: '2026-11-25T10:00:00.000Z',
    };
    window.localStorage.setItem('__captured_export__', JSON.stringify(legacyBackup));

    fireEvent.click(screen.getByText('Commit Captured'));
    expect(screen.getByTestId('last-result')).toHaveTextContent('imported');

    // Lo storico del backup legacy viene importato...
    expect(screen.getByTestId('sessions-count')).toHaveTextContent('1');

    // ...mentre i dati assenti nel formato legacy restano preservati in React e in localStorage
    expect(screen.getByTestId('weight-kg')).toHaveTextContent('82');
    expect(screen.getByTestId('ui-theme')).toHaveTextContent('apple3d');
    expect(screen.getByTestId('volleyball')).toHaveTextContent('true');
    expect(screen.getByTestId('active-session-title')).toHaveTextContent('Seduta Live');
    expect(document.documentElement.dataset.uiTheme).toBe('apple3d');

    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.USER_BIOMETRICS)!).weightKg).toBe(82);
    expect(window.localStorage.getItem(STORAGE_KEYS.UI_THEME)).toBe('apple3d');
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.VOLLEYBALL_FRIDAY)!)).toBe(true);
    expect(window.localStorage.getItem(STORAGE_KEYS.PRS_RESET_AT)).toBe('1795000000000');
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION)!).routineTitle).toBe(
      'Seduta Live'
    );
  });

  it('importa MetconConfig/MetconResultLog validi e rifiuta instructions o emomIntervalSec malformati senza corrompere stato né storage', () => {
    render(
      <ThemeProvider>
        <WorkoutProvider>
          <ContextProbe />
        </WorkoutProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByText('Mutate State'));
    fireEvent.click(screen.getByText('Capture Export'));
    const baseExport = JSON.parse(window.localStorage.getItem('__captured_export__')!);

    const buildPayload = (metconOverrides: Record<string, unknown>, metconLogOverrides: Record<string, unknown>) => {
      const cloned = structuredClone(baseExport);
      cloned.data.routines[0] = {
        ...cloned.data.routines[0],
        metcon: {
          id: 'mc_ctx_1',
          title: 'EMOM Integrato',
          type: 'emom',
          durationSec: 480,
          targetRounds: 4,
          movements: [{ name: 'Kettlebell Swing', repsOrDist: '12 reps', weightKg: 20 }],
          instructions: 'Istruzione scheda',
          ...metconOverrides,
        },
      };
      cloned.data.sessionLogs = [
        {
          id: 'ctx_metcon_sess_1',
          routineId: cloned.data.routines[0].id,
          routineTitle: 'EMOM Integrato',
          date: '2026-11-26T15:00:00.000Z',
          startTime: 1_795_700_000_000,
          durationSec: 480,
          completed: true,
          exerciseLogs: [],
          totalActualRestSec: 0,
          averageRestSec: 0,
          restPeriods: [],
          metconLog: {
            title: 'EMOM Integrato',
            type: 'emom',
            movements: [{ name: 'Kettlebell Swing', repsOrDist: '12 reps', weightKg: 20 }],
            roundsCompleted: 4,
            partialReps: 0,
            elapsedTimeSec: 480,
            sensations: 'Ottima tenuta',
            ...metconLogOverrides,
          },
        },
      ];
      return cloned;
    };

    // Caso 1: valori malformati (emomIntervalSec: 0 oppure instructions non stringa) -> rifiutati, stato locale intatto
    for (const badCase of [
      buildPayload({ emomIntervalSec: 0 }, {}),
      buildPayload({}, { emomIntervalSec: -45 }),
      buildPayload({}, { instructions: 999 }),
      buildPayload({}, { instructions: null }),
    ]) {
      window.localStorage.setItem('__captured_export__', JSON.stringify(badCase));
      fireEvent.click(screen.getByText('Commit Captured'));
      expect(screen.getByTestId('last-result')).toHaveTextContent('invalid:VALIDATION_ERROR');
      expect(screen.getByTestId('sessions-count')).toHaveTextContent('0');
      expect(screen.getByTestId('weight-kg')).toHaveTextContent('82');
      expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS) || '[]')).toHaveLength(0);
    }

    // Caso 2: valori validi (emomIntervalSec positivo e instructions stringa) -> importati fedelmente
    const validPayload = buildPayload(
      { emomIntervalSec: 45 },
      { emomIntervalSec: 45, instructions: 'Mantieni ritmo costante' }
    );
    window.localStorage.setItem('__captured_export__', JSON.stringify(validPayload));
    fireEvent.click(screen.getByText('Commit Captured'));
    expect(screen.getByTestId('last-result')).toHaveTextContent('imported');
    expect(screen.getByTestId('sessions-count')).toHaveTextContent('1');

    const storedRoutines = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.ROUTINES)!);
    const storedSessions = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.SESSION_LOGS)!);
    expect(storedRoutines[0].metcon.emomIntervalSec).toBe(45);
    expect(storedSessions[0].metconLog.emomIntervalSec).toBe(45);
    expect(storedSessions[0].metconLog.instructions).toBe('Mantieni ritmo costante');
  });

  it('sincronizza metconInventory su export/import/rollback, preserva su v1 precedente e alimenta analyzeMetconContext senza doppia fonte di verità', () => {
    const ContextWithAnalyzerProbe: React.FC = () => {
      const workout = useWorkout();
      const analysis = analyzeMetconContext(
        {
          mode: 'standalone',
          context: {
            inventory: workout.metconInventory,
            playedVolleyballFriday: workout.playedVolleyballFriday,
          },
        },
        workout.variants
      );
      return (
        <div>
          <ContextProbe />
          <span data-testid="analyzer-availability">{analysis.equipment.availabilityState}</span>
          <span data-testid="analyzer-eq">
            {analysis.equipment.declaredAvailable === null
              ? 'null'
              : JSON.stringify(analysis.equipment.declaredAvailable)}
          </span>
        </div>
      );
    };

    render(
      <ThemeProvider>
        <WorkoutProvider>
          <ContextWithAnalyzerProbe />
        </WorkoutProvider>
      </ThemeProvider>
    );

    // 1. Stato iniziale unspecified si riflette direttamente in analyzeMetconContext
    expect(screen.getByTestId('metcon-inv-state')).toHaveTextContent(/^unspecified$/);
    expect(screen.getByTestId('analyzer-availability')).toHaveTextContent(/^unspecified$/);
    expect(screen.getByTestId('analyzer-eq')).toHaveTextContent(/^null$/);

    // 2. Configurazione locale -> esportazione -> reset -> import ripristina inventario e analyzer
    fireEvent.click(screen.getByText('Mutate State'));
    expect(screen.getByTestId('metcon-inv-preset')).toHaveTextContent('home_gym_essential');
    expect(screen.getByTestId('analyzer-availability')).toHaveTextContent(/^specified$/);
    expect(screen.getByTestId('analyzer-eq')).toHaveTextContent('["manubri","kettlebell"]');

    fireEvent.click(screen.getByText('Capture Export'));
    const exportedHomeGym = window.localStorage.getItem('__captured_export__')!;

    fireEvent.click(screen.getByText('Reset Metcon Inv'));
    expect(screen.getByTestId('metcon-inv-state')).toHaveTextContent(/^unspecified$/);
    expect(screen.getByTestId('analyzer-availability')).toHaveTextContent(/^unspecified$/);
    expect(window.localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)).toBeNull();

    window.localStorage.setItem('__captured_export__', exportedHomeGym);
    fireEvent.click(screen.getByText('Commit Captured'));
    expect(screen.getByTestId('last-result')).toHaveTextContent('imported');
    expect(screen.getByTestId('metcon-inv-preset')).toHaveTextContent('home_gym_essential');
    expect(screen.getByTestId('analyzer-eq')).toHaveTextContent('["manubri","kettlebell"]');

    // 3. Import di un backup v1 pre-M.3.2.5 (senza metconInventory) preserva quello locale
    const preM325 = JSON.parse(exportedHomeGym);
    delete preM325.data.preferences.metconInventory;
    preM325.data.userProfile.weightKg = 88;
    window.localStorage.setItem('__captured_export__', JSON.stringify(preM325));
    fireEvent.click(screen.getByText('Commit Captured'));
    expect(screen.getByTestId('last-result')).toHaveTextContent('imported');
    expect(screen.getByTestId('weight-kg')).toHaveTextContent('88');
    expect(screen.getByTestId('metcon-inv-preset')).toHaveTextContent('home_gym_essential');

    // 4. Import con metconInventory invalido viene rifiutato senza alterare stato né storage
    const badInvPayload = JSON.parse(exportedHomeGym);
    badInvPayload.data.preferences.metconInventory = {
      availabilityState: 'specified',
      availableEquipment: ['token_sconosciuto'],
      availableEnvironment: [],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: null,
    };
    window.localStorage.setItem('__captured_export__', JSON.stringify(badInvPayload));
    fireEvent.click(screen.getByText('Commit Captured'));
    expect(screen.getByTestId('last-result')).toHaveTextContent('invalid:VALIDATION_ERROR');
    expect(screen.getByTestId('metcon-inv-preset')).toHaveTextContent('home_gym_essential');

    // 5. Rollback atomico su errore durante scrittura di METCON_INVENTORY mantiene il valore precedente in React e storage
    const fullGymPayload = JSON.parse(exportedHomeGym);
    fullGymPayload.data.preferences.metconInventory = {
      availabilityState: 'specified',
      availableEquipment: ['bilanciere'],
      availableEnvironment: [],
      presetId: 'custom',
      isCustomized: true,
      updatedAt: 1_700_000_222_000,
    };
    window.localStorage.setItem('__captured_export__', JSON.stringify(fullGymPayload));

    const originalSetItem = Storage.prototype.setItem;
    let failedInvOnce = false;
    const setSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key: string,
      value: string
    ) {
      if (key === STORAGE_KEYS.METCON_INVENTORY && !failedInvOnce) {
        failedInvOnce = true;
        const err = new Error('Quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      return originalSetItem.call(this, key, value);
    });

    try {
      fireEvent.click(screen.getByText('Commit Captured'));
      expect(screen.getByTestId('last-result')).toHaveTextContent('failed:true');
      expect(screen.getByTestId('metcon-inv-preset')).toHaveTextContent('home_gym_essential');
      expect(
        JSON.parse(window.localStorage.getItem(STORAGE_KEYS.METCON_INVENTORY)!).presetId
      ).toBe('home_gym_essential');
      expect(screen.getByTestId('storage-warning')).not.toHaveTextContent('none');
    } finally {
      setSpy.mockRestore();
    }
  });
});



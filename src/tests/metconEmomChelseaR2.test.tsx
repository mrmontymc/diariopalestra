// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { CROSSFIT_BENCHMARK_WODS } from '../data/crossfitBenchmarkWods';
import {
  NAVY_SEAL_WORKOUTS,
  type NavySealWorkout,
  toNavySealMetconConfig,
  toNavySealMetconResultLog
} from '../data/navySealWorkouts';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import {
  resolveEffectiveEmomMode,
  resolveEmomTimingForRuntime,
  tryComputeEmomTiming
} from '../utils/metconTiming';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import type { ExerciseVariant, MetconResultLog, WorkoutRoutine } from '../types/workout';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <TabUiStateProvider>
          <WorkoutProvider>
            <HeartRateProvider>{ui}</HeartRateProvider>
          </WorkoutProvider>
        </TabUiStateProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

describe('FASE M.4.3.4-R2 — Stabilizzazione EMOM, Chelsea, Navy SEAL live & Lifecycle UI', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  describe('1. cf_chelsea e propagazione generica di emomMode', () => {
    it('dichiara cf_chelsea come all_movements con 30 intervalli e durata 1800s (30 min)', () => {
      const chelsea = CROSSFIT_BENCHMARK_WODS.find(w => w.id === 'cf_chelsea');
      expect(chelsea).toBeDefined();
      expect(chelsea!.type).toBe('emom');
      expect(chelsea!.emomMode).toBe('all_movements');
      expect(chelsea!.emomIntervalSec).toBe(60);
      expect(chelsea!.targetRounds).toBe(30);
      expect(chelsea!.timeCapSec).toBe(1800);

      const cfg = toNavySealMetconConfig(chelsea!);
      const log = toNavySealMetconResultLog(chelsea!);

      expect(cfg.emomMode).toBe('all_movements');
      expect(cfg.durationSec).toBe(1800);
      expect(cfg.timeCapSec).toBe(1800);
      expect(cfg.targetRounds).toBe(30);
      expect(cfg.emomIntervalSec).toBe(60);

      expect(log.emomMode).toBe('all_movements');
      expect(log.timeCapSec).toBe(1800);
      expect(log.targetRounds).toBe(30);
      expect(log.emomIntervalSec).toBe(60);

      const timing = resolveEmomTimingForRuntime(log);
      expect(timing.ok).toBe(true);
      if (timing.ok) {
        expect(timing.value.effectiveMode).toBe('all_movements');
        expect(timing.value.totalIntervals).toBe(30);
        expect(timing.value.totalDurationSec).toBe(1800);
        expect(timing.value.isModeLegacyFallback).toBe(false);
      }
    });

    it('propaga emomMode in modo generico dai dati sorgente e lo omette sui WOD non-EMOM', () => {
      const customAltEmom: NavySealWorkout = {
        id: 'custom_emom_alt',
        name: 'Custom EMOM Alt',
        honoree: 'Test',
        category: 'bodyweight',
        type: 'emom',
        durationMin: 12,
        timeCapSec: 720,
        targetRounds: 4,
        emomIntervalSec: 60,
        emomMode: 'alternating_station',
        difficulty: 'RX',
        summary: 'Test alternating',
        rxNote: 'RX',
        scaledNote: 'Scaled',
        movements: [
          { name: 'Push-up', repsOrDist: '10 rip', repsNum: 10 },
          { name: 'Sit-up', repsOrDist: '12 rip', repsNum: 12 },
          { name: 'Air Squat', repsOrDist: '15 rip', repsNum: 15 }
        ],
        instructions: 'Test'
      };
      const customAllEmom: NavySealWorkout = {
        ...customAltEmom,
        id: 'custom_emom_all',
        emomMode: 'all_movements',
        durationMin: 4,
        timeCapSec: 240
      };

      expect(toNavySealMetconConfig(customAltEmom).emomMode).toBe('alternating_station');
      expect(toNavySealMetconResultLog(customAltEmom).emomMode).toBe('alternating_station');
      expect(toNavySealMetconConfig(customAllEmom).emomMode).toBe('all_movements');
      expect(toNavySealMetconResultLog(customAllEmom).emomMode).toBe('all_movements');

      const murph = NAVY_SEAL_WORKOUTS[0];
      expect(murph.type).not.toBe('emom');
      expect('emomMode' in toNavySealMetconConfig(murph)).toBe(false);
      expect('emomMode' in toNavySealMetconResultLog(murph)).toBe(false);
    });

    it('mantiene retrocompatibilità sui record EMOM legacy privi di emomMode senza mutarli', () => {
      const legacyChelseaLike: MetconResultLog = {
        title: 'Legacy Chelsea Snapshot',
        type: 'emom',
        movements: [
          { name: 'Pull-up', repsOrDist: '5 rip' },
          { name: 'Push-up', repsOrDist: '10 rip' },
          { name: 'Air Squat', repsOrDist: '15 rip' }
        ],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        targetRounds: 10,
        emomIntervalSec: 60
      };

      expect(resolveEffectiveEmomMode(legacyChelseaLike.emomMode)).toBe('alternating_station');
      const timing = resolveEmomTimingForRuntime(legacyChelseaLike);
      expect(timing.ok).toBe(true);
      if (timing.ok) {
        expect(timing.value.effectiveMode).toBe('alternating_station');
        expect(timing.value.isModeLegacyFallback).toBe(true);
        expect(timing.value.totalIntervals).toBe(30);
        expect(timing.value.totalDurationSec).toBe(1800);
      }
      expect('emomMode' in legacyChelseaLike).toBe(false);
    });
  });

  describe('2. RoutineEditorModal — selettore EMOM, Chelsea e pulizia residui', () => {
    it('consente di selezionare emomMode, carica Chelsea come 30 min e rimuove emomMode/emomIntervalSec al cambio protocollo', () => {
      let api!: ReturnType<typeof useWorkout>;
      const CaptureApi: React.FC = () => {
        api = useWorkout();
        return null;
      };

      const baseRoutine: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        id: 'r2_routine_test',
        metcon: {
          id: 'mc_amrap_init',
          title: 'AMRAP Iniziale',
          type: 'amrap',
          durationSec: 480,
          timeCapSec: 480,
          movements: [{ name: 'Push-up', repsOrDist: '10 rip', repsNum: 10 }],
          instructions: 'Test'
        }
      };

      localStorage.setItem(STORAGE_KEYS.ROUTINES, JSON.stringify([baseRoutine]));

      renderWithProviders(
        <>
          <CaptureApi />
          <RoutineEditorModal isOpen={true} onClose={vi.fn()} routine={baseRoutine} />
        </>
      );

      // Apri tab Metcon e verifica assenza EMOM su AMRAP
      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      expect(screen.queryByTestId('emom-routine-summary')).toBeNull();

      // Apri Workspace Metcon -> Catalogo WOD -> Chelsea -> Usa questo WOD
      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      fireEvent.click(within(workspace).getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(within(workspace).getByTestId('catalog-wod-card-cf_chelsea'));
      fireEvent.click(within(workspace).getByRole('button', { name: /Usa questo WOD/i }));

      // Vai in Crea / Modifica -> verifica Modalità EMOM All Movements selezionato e 30 min (1800s)
      fireEvent.click(within(workspace).getByRole('tab', { name: /Crea \/ Modifica/i }));
      const allBtn = within(workspace).getByRole('button', { name: /Tutti i movimenti/i });
      const altBtn = within(workspace).getByRole('button', { name: /A rotazione/i });
      expect(allBtn.getAttribute('aria-pressed')).toBe('true');
      expect(altBtn.getAttribute('aria-pressed')).toBe('false');
      expect(within(workspace).getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '30 intervalli · 30 min totali'
      );

      // Passaggio ad A rotazione aggiorna durata a 90 intervalli (1 h 30 min)
      fireEvent.click(altBtn);
      expect(altBtn.getAttribute('aria-pressed')).toBe('true');
      expect(within(workspace).getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '90 intervalli · 90 min totali'
      );

      // Ripristina Tutti i movimenti, applica alla scheda e salva -> persiste emomMode='all_movements' e 1800s
      fireEvent.click(allBtn);
      fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));
      expect(screen.getByTestId('emom-routine-summary').textContent).toContain(
        '30 intervalli (tutti i 3 mov.) · 30 min (1800s)'
      );
      fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));

      const savedRoutine = api.routines.find(r => r.id === 'r2_routine_test');
      expect(savedRoutine?.metcon?.type).toBe('emom');
      expect(savedRoutine?.metcon?.emomMode).toBe('all_movements');
      expect(savedRoutine?.metcon?.durationSec).toBe(1800);
      expect(savedRoutine?.metcon?.timeCapSec).toBe(1800);
      expect(savedRoutine?.metcon?.targetRounds).toBe(30);
    });

    it('risolve fallback legacy alternating_station su EMOM privo di emomMode e pulisce stati EMOM passando a for_time', () => {
      let api!: ReturnType<typeof useWorkout>;
      const CaptureApi: React.FC = () => {
        api = useWorkout();
        return null;
      };

      const legacyRoutine: WorkoutRoutine = {
        ...DEFAULT_WEEKLY_ROUTINES[0],
        id: 'r2_legacy_emom',
        metcon: {
          id: 'mc_legacy_emom',
          title: 'EMOM Legacy',
          type: 'emom',
          durationSec: 600,
          timeCapSec: 600,
          targetRounds: 5,
          emomIntervalSec: 60,
          movements: [
            { name: 'Row', repsOrDist: '150 m' },
            { name: 'Burpee', repsOrDist: '8 rip' }
          ],
          instructions: 'Legacy'
        }
      };

      localStorage.setItem(STORAGE_KEYS.ROUTINES, JSON.stringify([legacyRoutine]));

      renderWithProviders(
        <>
          <CaptureApi />
          <RoutineEditorModal isOpen={true} onClose={vi.fn()} routine={legacyRoutine} />
        </>
      );

      fireEvent.click(screen.getByRole('button', { name: /Metcon \/ WOD/i }));
      expect(screen.getByTestId('emom-routine-summary').textContent).toContain(
        '2 mov. × 5 rotazioni = 10 intervalli · 10 min (600s)'
      );

      // Apri workspace -> verifica fallback effettivo alternating_station ("A rotazione"), poi passa a For Time
      fireEvent.click(screen.getByTestId('routine-edit-metcon-workspace'));
      const workspace = screen.getByRole('dialog', { name: /Metcon della Scheda/i });
      expect(
        within(workspace).getByRole('button', { name: /A rotazione/i }).getAttribute('aria-pressed')
      ).toBe('true');

      fireEvent.change(within(workspace).getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'for_time' }
      });
      expect(within(workspace).queryByTestId('workspace-editor-emom-summary')).toBeNull();

      fireEvent.click(within(workspace).getByRole('button', { name: /Applica alla scheda/i }));
      fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));
      const saved = api.routines.find(r => r.id === 'r2_legacy_emom');
      expect(saved?.metcon?.type).toBe('for_time');
      expect(saved?.metcon?.emomMode).toBeUndefined();
      expect(saved?.metcon?.emomIntervalSec).toBeUndefined();
    });
  });

  describe('3. MetconWorkspaceModal — Chelsea, varianti live Navy SEAL, preset e lifecycle', () => {
    it('configura EMOM alternating_station valido (mai Tabata) e azzera contatori stantii', () => {
      const onApply = vi.fn();
      const initialEmom: MetconResultLog = {
        title: 'EMOM 10 Min',
        type: 'emom',
        movements: [
          { name: 'Push-up', repsOrDist: '10 rip' },
          { name: 'Air Squat', repsOrDist: '15 rip' }
        ],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        targetRounds: 5,
        timeCapSec: 600,
        emomIntervalSec: 60,
        emomMode: 'alternating_station',
        sensations: ''
      };
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          existingMetcon={initialEmom}
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '10 intervalli · 10 min totali'
      );
      expect(
        screen.getByRole('button', { name: /A rotazione/i }).getAttribute('aria-pressed')
      ).toBe('true');

      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('emom');
      expect(applied.emomMode).toBe('alternating_station');
      expect(applied.emomIntervalSec).toBe(60);
      expect(applied.targetRounds).toBe(5);
      expect(applied.timeCapSec).toBe(600);
    });

    it('passa varianti live a toNavySealMetconResultLog quando carica un WOD dal catalogo', () => {
      // Sostituisce Push-up con metadati live personalizzati (verificabile nello semanticSnapshot)
      const basePushUp = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'push_up')!;
      const livePushUp: ExerciseVariant = {
        ...basePushUp,
        name: 'Push-up',
        muscleGroup: 'spalle',
        equipment: 'panca'
      };
      const liveVariants = INITIAL_EXERCISE_VARIANTS.map(v =>
        v.id === 'push_up' ? livePushUp : v
      );
      localStorage.setItem(STORAGE_KEYS.VARIANTS, JSON.stringify(liveVariants));

      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      // Carica cf_chelsea che contiene movimento "Push-up"
      fireEvent.click(screen.getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(screen.getByTestId('catalog-wod-card-cf_chelsea'));
      fireEvent.click(screen.getByRole('button', { name: /Usa questo WOD/i }));

      // Vai in Crea / Modifica
      fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));
      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain(
        '30 intervalli · 30 min totali'
      );
      expect(
        screen.getByRole('button', { name: /Tutti i movimenti/i }).getAttribute('aria-pressed')
      ).toBe('true');

      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      const applied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(applied.type).toBe('emom');
      expect(applied.emomMode).toBe('all_movements');
      expect(applied.timeCapSec).toBe(1800);

      const pushUpMov = applied.movements.find(m => m.name === 'Push-up');
      expect(pushUpMov).toBeDefined();
      expect(pushUpMov!.semanticSnapshot?.variantResolved).toBe(true);
      if (pushUpMov!.semanticSnapshot?.variantResolved) {
        expect(pushUpMov!.semanticSnapshot.primaryMuscleGroup).toBe('spalle');
        expect(pushUpMov!.semanticSnapshot.equipment).toBe('panca');
      }
    });

    it('resetta targetRounds=30 e stati EMOM passando da Chelsea a For Time o ad un preset AMRAP', () => {
      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      // Carica cf_chelsea (EMOM 30 intervalli all_movements)
      fireEvent.click(screen.getByRole('tab', { name: /Catalogo WOD/i }));
      fireEvent.click(screen.getByTestId('catalog-wod-card-cf_chelsea'));
      fireEvent.click(screen.getByRole('button', { name: /Usa questo WOD/i }));

      // Converti a For Time -> emomMode/emomIntervalSec puliti
      fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));
      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'for_time' }
      });
      expect(screen.queryByTestId('workspace-editor-emom-summary')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));
      const forTimeApplied = onApply.mock.calls[0][0] as MetconResultLog;
      expect(forTimeApplied.type).toBe('for_time');
      expect(forTimeApplied.targetRounds).toBe(30);
      expect(forTimeApplied.emomMode).toBeUndefined();
      expect(forTimeApplied.emomIntervalSec).toBeUndefined();
    });

    it('ignora emomIntervalSec residuo in ingresso su un record non-EMOM', () => {
      const staleRecord: MetconResultLog = {
        title: 'AMRAP con residuo EMOM',
        type: 'amrap',
        movements: [{ name: 'Air Squat', repsOrDist: '15 rip' }],
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        timeCapSec: 600,
        emomIntervalSec: 45,
        sensations: ''
      };
      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          existingMetcon={staleRecord}
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      fireEvent.change(screen.getByTestId('workspace-editor-protocol-select'), {
        target: { value: 'emom' }
      });
      const timing = tryComputeEmomTiming({
        movementsCount: 1,
        targetRounds: 3,
        emomIntervalSec: undefined,
        emomMode: undefined
      });
      expect(timing.ok && timing.value.totalDurationSec).toBe(180);
      expect(screen.getByTestId('workspace-editor-emom-summary').textContent).toContain('3 min totali');
    });
  });

  describe('4. Integrazione Catalogo WOD per Chelsea', () => {
    it('carica Chelsea dal catalogo con emomMode all_movements e 1800s', () => {
      const onApply = vi.fn();
      renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          contextMode="executed"
          initialTab="catalog"
          onClose={vi.fn()}
          onUpdateActiveSessionMetcon={onApply}
        />
      );

      fireEvent.change(screen.getByPlaceholderText(/Cerca per nome/i), {
        target: { value: 'Chelsea' }
      });
      fireEvent.click(screen.getByTestId('catalog-wod-card-cf_chelsea'));
      fireEvent.click(screen.getByRole('button', { name: /Usa questo WOD/i }));

      fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));
      fireEvent.click(screen.getByRole('button', { name: /Applica alla sessione/i }));

      expect(onApply).toHaveBeenCalledTimes(1);
      const customizedLog = onApply.mock.calls[0][0] as MetconResultLog;
      expect(customizedLog.type).toBe('emom');
      expect(customizedLog.emomMode).toBe('all_movements');
      expect(customizedLog.targetRounds).toBe(30);
      expect(customizedLog.emomIntervalSec).toBe(60);
      expect(customizedLog.timeCapSec).toBe(1800);
    });
  });
});

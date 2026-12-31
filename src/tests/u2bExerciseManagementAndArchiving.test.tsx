// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider, useWorkout } from '../context/WorkoutContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { ExerciseFormModal } from '../components/ExerciseFormModal';
import { ExercisePickerModal } from '../components/ExercisePickerModal';
import { RoutineEditorModal } from '../components/RoutineEditorModal';
import { ActiveWorkoutView } from '../components/ActiveWorkoutView';
import { WeightTrackingView } from '../components/WeightTrackingView';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { ProgressionModal } from '../components/ProgressionModal';
import { getActiveModalStack, getBodyScrollLockCount } from '../components/ui/modalStack';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import {
  isBuiltInVariantId,
  isCustomVariant,
  isVariantArchived
} from '../utils/exerciseSemantics';
import {
  BACKUP_SCHEMA_VERSION,
  createBackupExport,
  executeBackupRestore,
  validateAndParseBackup
} from '../utils/backupService';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { DEFAULT_USER_PROFILE } from '../utils/calorieCalculator';
import { buildManualSemanticSnapshot } from '../utils/semanticSnapshot';
import type {
  ActiveProgressionPlan,
  CardioUserProfile,
  ExerciseVariant,
  ExerciseVariantStats,
  MetconResultLog,
  WorkoutRoutine,
  WorkoutSessionLog
} from '../types/workout';

const DEFAULT_PROFILE: CardioUserProfile = {
  ...DEFAULT_USER_PROFILE,
  gender: 'uomo',
  weightKg: 75,
  heightCm: 175,
  age: 30
};

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <WorkoutProvider>
          <HeartRateProvider>{ui}</HeartRateProvider>
        </WorkoutProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

function makeCustomVariant(overrides: Partial<ExerciseVariant> = {}): ExerciseVariant {
  return {
    id: 'custom_test_press',
    name: 'Press Custom Test',
    parentPattern: 'push',
    category: 'accessorio',
    muscleGroup: 'petto',
    equipment: 'manubri',
    defaultUnit: 'kg_lato',
    suggestedStepKg: 2,
    isDefaultInPdf: false,
    progressionRule: '+2 kg/lato quando completi il target',
    notes: 'Controllo in eccentrica',
    ...overrides
  };
}

function makeStats(
  variant: ExerciseVariant,
  weightKg: number,
  reps: number,
  dateIso = '2026-12-01T10:00:00.000Z'
): ExerciseVariantStats {
  const ts = Date.parse(dateIso);
  const snap = buildManualSemanticSnapshot({
    variantId: variant.id,
    variantName: variant.name,
    resolvedVariant: variant,
    weightKg,
    reps,
    userProfile: DEFAULT_PROFILE
  });
  return {
    variantId: variant.id,
    variantName: variant.name,
    maxWeightKg: weightKg,
    lastUsedWeightKg: weightKg,
    lastUsedReps: reps,
    lastTrainedDate: dateIso,
    progressionStreak: 0,
    history: [
      {
        date: dateIso,
        timestampMs: ts,
        source: 'manual',
        manualSnapshot: snap,
        sets: [{ weight: weightKg, reps, completed: true }],
        maxWeight: weightKg,
        volumeKg: snap.recordedVolumeKg
      }
    ]
  };
}

function makeRoutineWithVariant(variant: ExerciseVariant): WorkoutRoutine {
  return {
    id: 'routine_u2b_test',
    title: 'Scheda U2B',
    dayLabel: 'Lunedì',
    dayKey: 'lun',
    orderCode: 'A - B',
    subtitle: 'Petto e Spinte',
    description: 'Scheda test U2B',
    superSets: [
      {
        id: 'pair_u2b_1',
        code: 'A',
        title: 'Blocco Principale',
        targetRounds: 3,
        restBetweenRoundsSec: 90,
        primary: {
          variantId: variant.id,
          label: variant.name,
          targetSets: 3,
          targetReps: '8',
          targetRepsNum: 8,
          type: 'fondamentale'
        },
        secondary: {
          variantId: 'panca_piana',
          label: 'Panca piana',
          targetSets: 3,
          targetReps: '10',
          targetRepsNum: 10,
          type: 'metabolico'
        }
      }
    ],
    standaloneExercises: [
      {
        id: 'sb_u2b_1',
        variantId: variant.id,
        label: variant.name,
        targetSets: 3,
        targetReps: '10',
        targetRepsNum: 10,
        restBetweenSetsSec: 60,
        category: variant.category
      }
    ]
  };
}

describe('U.2-B — ExercisePickerModal, ExerciseFormModal e archiviazione varianti personalizzate', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
    document.body.style.overflow = '';
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
    document.body.style.overflow = '';
  });

  describe('11.1 — Origine varianti e CRUD contesto', () => {
    it('identifica correttamente built-in vs custom (incluse legacy custom senza prefisso custom_) e protegge le built-in', () => {
      const legacyCustom = makeCustomVariant({
        id: 'my_legacy_squat_variation',
        name: 'Squat Box Catene Legacy',
        parentPattern: 'squat'
      });

      expect(isBuiltInVariantId('back_squat')).toBe(true);
      expect(isCustomVariant({ id: 'back_squat' })).toBe(false);
      expect(isBuiltInVariantId('custom_123')).toBe(false);
      expect(isCustomVariant({ id: 'custom_123' })).toBe(true);
      expect(isBuiltInVariantId(legacyCustom.id)).toBe(false);
      expect(isCustomVariant(legacyCustom)).toBe(true);

      localStorage.setItem(
        STORAGE_KEYS.VARIANTS,
        JSON.stringify([...INITIAL_EXERCISE_VARIANTS, legacyCustom])
      );

      let ctxRef!: ReturnType<typeof useWorkout>;
      const Harness: React.FC = () => {
        ctxRef = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      // Built-in protection on archive/restore/updateCustomVariant
      expect(ctxRef.archiveVariant('back_squat')).toBe(false);
      expect(ctxRef.restoreVariant('back_squat')).toBe(false);
      const backSquat = ctxRef.getVariantById('back_squat')!;
      expect(
        ctxRef.updateCustomVariant({
          ...backSquat,
          name: 'Hack BuiltIn'
        })
      ).toBe(false);
      expect(ctxRef.getVariantById('back_squat')?.name).toBe(backSquat.name);
      expect(isVariantArchived(ctxRef.getVariantById('back_squat'))).toBe(false);

      // Unique IDs even when called in same millisecond with identical names
      let addedA!: ExerciseVariant;
      let addedB!: ExerciseVariant;
      act(() => {
        addedA = ctxRef.addVariant({
          name: 'Squat Speciale',
          parentPattern: 'squat',
          category: 'fondamentale',
          muscleGroup: 'gambe',
          equipment: 'bilanciere',
          defaultUnit: 'kg',
          suggestedStepKg: 2.5,
          isDefaultInPdf: false,
          progressionRule: '+2.5 kg'
        });
        addedB = ctxRef.addVariant({
          name: 'Squat Speciale',
          parentPattern: 'squat',
          category: 'fondamentale',
          muscleGroup: 'gambe',
          equipment: 'bilanciere',
          defaultUnit: 'kg',
          suggestedStepKg: 2.5,
          isDefaultInPdf: false,
          progressionRule: '+2.5 kg'
        });
      });
      expect(addedA.id).toBeTruthy();
      expect(addedB.id).toBeTruthy();
      expect(addedA.id).not.toBe(addedB.id);

      // Archive / Restore idempotency + non-existent ID + resolution still intact while archived
      expect(ctxRef.archiveVariant('non_existent_id')).toBe(false);
      expect(ctxRef.restoreVariant('non_existent_id')).toBe(false);

      let archivedOk = false;
      act(() => {
        archivedOk = ctxRef.archiveVariant(legacyCustom.id);
      });
      expect(archivedOk).toBe(true);
      const archived = ctxRef.getVariantById(legacyCustom.id);
      expect(archived?.isArchived).toBe(true);
      expect(typeof archived?.archivedAt).toBe('number');
      expect(ctxRef.getVariantsForPattern('squat').some(v => v.id === legacyCustom.id)).toBe(true);

      // Idempotent re-archive
      let reArchiveOk = false;
      act(() => {
        reArchiveOk = ctxRef.archiveVariant(legacyCustom.id);
      });
      expect(reArchiveOk).toBe(true);

      // Restore & idempotent re-restore
      let restoreOk = false;
      act(() => {
        restoreOk = ctxRef.restoreVariant(legacyCustom.id);
      });
      expect(restoreOk).toBe(true);
      const restored = ctxRef.getVariantById(legacyCustom.id);
      expect(restored?.isArchived).toBeUndefined();
      expect(restored?.archivedAt).toBeUndefined();

      let reRestoreOk = false;
      act(() => {
        reRestoreOk = ctxRef.restoreVariant(legacyCustom.id);
      });
      expect(reRestoreOk).toBe(true);
    });
  });

  describe('11.2 — Backup v1 compatibilità, validazione e sanitizzazione built-in', () => {
    it('importa v1 legacy senza metadata archivio, preserva round-trip archiviati + PR/log, rifiuta invalidi e ripulisce built-in manomessi', () => {
      const customArchived = makeCustomVariant({
        id: 'custom_archived_row',
        name: 'Rematore Sigillo Custom',
        isArchived: true,
        archivedAt: 1765000000000
      });
      const stats = makeStats(customArchived, 28, 10);
      const sessionLog: WorkoutSessionLog = {
        id: 'sess_backup_1',
        routineId: 'r_1',
        routineTitle: 'Seduta Custom',
        dayKey: 'lun',
        date: '2026-12-01T10:00:00.000Z',
        startTime: Date.parse('2026-12-01T10:00:00.000Z'),
        endTime: Date.parse('2026-12-01T10:45:00.000Z'),
        durationSec: 2700,
        completed: true,
        exerciseLogs: [
          {
            variantId: customArchived.id,
            variantName: customArchived.name,
            isFondamentale: false,
            sets: [{ setNumber: 1, targetWeight: 28, actualWeight: 28, targetReps: 10, actualReps: 10, completed: true }]
          }
        ],
        totalActualRestSec: 0,
        averageRestSec: 0,
        restPeriods: []
      };

      const defaults = {
        userProfile: DEFAULT_PROFILE,
        uiTheme: 'dark' as const,
        playedVolleyballFriday: false,
        prsResetAt: null
      };

      // 1. Export & import round-trip preserving isArchived & archivedAt and PRs
      const exported = createBackupExport({
        routines: [makeRoutineWithVariant(customArchived)],
        variants: [...INITIAL_EXERCISE_VARIANTS, customArchived],
        variantWeights: { [customArchived.id]: stats },
        sessionLogs: [sessionLog],
        activeSession: null,
        userProfile: DEFAULT_PROFILE,
        preferences: { uiTheme: 'dark', playedVolleyballFriday: false, prsResetAt: null },
        progressions: { activeProgression: null }
      });
      expect(exported.ok).toBe(true);
      if (!exported.ok) return;
      expect(exported.backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);

      const parsedRoundTrip = validateAndParseBackup(exported.json, defaults);
      expect(parsedRoundTrip.ok).toBe(true);
      if (!parsedRoundTrip.ok) return;
      const restoredCustom = parsedRoundTrip.payload.backup.data.variants.find(
        v => v.id === customArchived.id
      );
      expect(restoredCustom?.isArchived).toBe(true);
      expect(restoredCustom?.archivedAt).toBe(1765000000000);

      const restoreRes = executeBackupRestore(parsedRoundTrip.payload, window.localStorage);
      expect(restoreRes.ok).toBe(true);
      if (!restoreRes.ok) return;
      expect(restoreRes.restoredData.variantWeights[customArchived.id]?.maxWeightKg).toBe(28);
      expect(restoreRes.restoredData.sessionLogs).toHaveLength(1);

      // 2. Legacy v1 backup without isArchived / archivedAt fields imports cleanly
      const parsedObj = JSON.parse(exported.json);
      const customWithoutArchive = { ...customArchived };
      delete customWithoutArchive.isArchived;
      delete customWithoutArchive.archivedAt;
      parsedObj.data.variants = [...INITIAL_EXERCISE_VARIANTS, customWithoutArchive];
      const legacyV1Validation = validateAndParseBackup(JSON.stringify(parsedObj), defaults);
      expect(legacyV1Validation.ok).toBe(true);

      // 3. Invalid archivedAt / isArchived rejected
      const badIsArchived = JSON.parse(exported.json);
      badIsArchived.data.variants[badIsArchived.data.variants.length - 1].isArchived = 'yes';
      expect(validateAndParseBackup(JSON.stringify(badIsArchived), defaults).ok).toBe(false);

      const badArchivedAt = JSON.parse(exported.json);
      badArchivedAt.data.variants[badArchivedAt.data.variants.length - 1].archivedAt = -5;
      expect(validateAndParseBackup(JSON.stringify(badArchivedAt), defaults).ok).toBe(false);

      // 4. Tampered backup marking built-in as archived gets sanitized with warning
      const tampered = JSON.parse(exported.json);
      tampered.data.variants[0] = {
        ...tampered.data.variants[0],
        isArchived: true,
        archivedAt: 1765000000000
      };
      const sanitizedRes = validateAndParseBackup(JSON.stringify(tampered), defaults);
      expect(sanitizedRes.ok).toBe(true);
      if (!sanitizedRes.ok) return;
      const sanitizedBuiltIn = sanitizedRes.payload.backup.data.variants.find(
        v => v.id === tampered.data.variants[0].id
      );
      expect(sanitizedBuiltIn?.isArchived).toBeUndefined();
      expect(sanitizedBuiltIn?.archivedAt).toBeUndefined();
      expect(sanitizedRes.payload.warnings.some(w => /predefinite di sistema/i.test(w))).toBe(true);
    });
  });

  describe('11.3 — ExerciseFormModal: validazione, reset, lock storico e assenza initialWeightKg', () => {
    it('supporta prefill, reset deterministico, preset densità con step > 0 e blocca campi semantici quando hasRecordedHistory !== false', () => {
      const onSubmit = vi.fn();
      const onClose = vi.fn();

      const { rerender } = render(
        <ExerciseFormModal
          isOpen={true}
          mode="create"
          prefillName="  Curl Zottman  "
          onClose={onClose}
          onSubmit={onSubmit}
        />
      );

      // Zero initialWeightKg inputs anywhere
      expect(screen.queryByLabelText(/carico iniziale|peso iniziale/i)).not.toBeInTheDocument();

      const nameInput = screen.getByLabelText(/Nome esercizio/i) as HTMLInputElement;
      expect(nameInput.value).toBe('Curl Zottman');

      // User edits with surrounding spaces -> trimmed on submit + densita preset keeps suggestedStepKg > 0
      fireEvent.change(nameInput, { target: { value: '  Curl Zottman Trim  ' } });
      fireEvent.click(screen.getByRole('button', { name: /Densità/i }));
      fireEvent.click(screen.getByRole('button', { name: /Salva/i }));
      expect(onSubmit).toHaveBeenCalledTimes(1);
      const firstPayload = onSubmit.mock.calls[0][0];
      expect(firstPayload.name).toBe('Curl Zottman Trim');
      expect(firstPayload.suggestedStepKg).toBeGreaterThan(0);

      // Empty / whitespace name blocked
      onSubmit.mockClear();
      fireEvent.change(nameInput, { target: { value: '   ' } });
      fireEvent.click(screen.getByRole('button', { name: /Salva/i }));
      expect(onSubmit).not.toHaveBeenCalled();

      // Close & reopen resets stale state deterministically
      rerender(
        <ExerciseFormModal
          isOpen={false}
          mode="create"
          prefillName=""
          onClose={onClose}
          onSubmit={onSubmit}
        />
      );
      rerender(
        <ExerciseFormModal
          isOpen={true}
          mode="create"
          prefillName="Nuovo Pulley"
          onClose={onClose}
          onSubmit={onSubmit}
        />
      );
      expect((screen.getByLabelText(/Nome esercizio/i) as HTMLInputElement).value).toBe('Nuovo Pulley');

      // Edit mode with hasRecordedHistory={true} AND undefined -> locks semantic fields, allows notes/rule/step
      const editableCustom = makeCustomVariant();
      for (const lockFlag of [true, undefined] as const) {
        rerender(
          <ExerciseFormModal
            isOpen={true}
            mode="edit"
            initialVariant={editableCustom}
            hasRecordedHistory={lockFlag}
            onClose={onClose}
            onSubmit={onSubmit}
          />
        );
        expect(screen.getByLabelText(/Nome esercizio/i)).toBeDisabled();
        expect(screen.getByLabelText(/Gruppo Muscolare/i)).toBeDisabled();
        expect(screen.getByLabelText(/Attrezzatura/i)).toBeDisabled();
        expect(screen.getByLabelText(/Categoria/i)).toBeDisabled();
        expect(screen.getByLabelText(/Unità di misura/i)).toBeDisabled();
        expect(screen.getByLabelText(/Step incremento/i)).not.toBeDisabled();
        expect(screen.getByLabelText(/Note di esecuzione/i)).not.toBeDisabled();
      }

      // Edit mode with hasRecordedHistory={false} unlocks all semantic fields
      rerender(
        <ExerciseFormModal
          isOpen={true}
          mode="edit"
          initialVariant={editableCustom}
          hasRecordedHistory={false}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      );
      expect(screen.getByLabelText(/Nome esercizio/i)).not.toBeDisabled();
      expect(screen.getByLabelText(/Gruppo Muscolare/i)).not.toBeDisabled();
      expect(screen.getByLabelText(/Attrezzatura/i)).not.toBeDisabled();
      expect(screen.getByLabelText(/Categoria/i)).not.toBeDisabled();
      expect(screen.getByLabelText(/Unità di misura/i)).not.toBeDisabled();
    });

    it('creazione tramite addVariant non scrive record sintetici in variantWeights', () => {
      let ctxRef!: ReturnType<typeof useWorkout>;
      const Harness: React.FC = () => {
        ctxRef = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      let created!: ExerciseVariant;
      act(() => {
        created = ctxRef.addVariant({
          name: 'Alzate Frontali Cavo',
          parentPattern: 'spalle',
          category: 'accessorio',
          muscleGroup: 'spalle',
          equipment: 'cavi',
          defaultUnit: 'kg',
          suggestedStepKg: 1.25,
          isDefaultInPdf: false,
          progressionRule: '+1.25 kg'
        });
      });
      expect(ctxRef.variantWeights[created.id]).toBeUndefined();
    });
  });

  describe('11.4 — ExercisePickerModal: esclusioni archivio, CTA ricerca vuota, Quick Picks e ambiguità B2.1.1', () => {
    it('esclude varianti archiviate dai conteggi/lista/Quick Picks, preserva ambiguità B2.1.1 e mostra banner per currentVariantId archiviata', () => {
      const archivedCustom = makeCustomVariant({
        id: 'custom_archived_chest',
        name: 'Croci Cavi Archiviate',
        muscleGroup: 'petto',
        isArchived: true,
        archivedAt: Date.parse('2026-12-01T10:00:00.000Z')
      });
      const ambiguousBuiltIn = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'panca_piana')!;
      // Two untimed entries on same day -> temporal ambiguity (C.8.2-B2.1.1)
      const ambiguousStats: ExerciseVariantStats = {
        variantId: ambiguousBuiltIn.id,
        variantName: ambiguousBuiltIn.name,
        maxWeightKg: 90,
        lastUsedWeightKg: 90,
        lastUsedReps: 5,
        lastTrainedDate: '2026-12-02',
        progressionStreak: 0,
        history: [
          {
            date: '2026-12-02',
            source: 'manual',
            sets: [{ weight: 80, reps: 5, completed: true }],
            maxWeight: 80,
            volumeKg: 400
          },
          {
            date: '2026-12-02',
            source: 'manual',
            sets: [{ weight: 90, reps: 5, completed: true }],
            maxWeight: 90,
            volumeKg: 450
          }
        ]
      };

      const onSelect = vi.fn();
      const onRequestCreateCustom = vi.fn();
      const allVariants = [...INITIAL_EXERCISE_VARIANTS, archivedCustom];
      const expectedChestCount = allVariants.filter(
        v => !isVariantArchived(v) && v.muscleGroup === 'petto'
      ).length;

      render(
        <ExercisePickerModal
          isOpen={true}
          mode="swap"
          variants={allVariants}
          variantWeights={{
            [ambiguousBuiltIn.id]: ambiguousStats,
            [archivedCustom.id]: makeStats(archivedCustom, 20, 12)
          }}
          userProfile={DEFAULT_PROFILE}
          prsResetAt={null}
          currentVariantId={archivedCustom.id}
          onClose={vi.fn()}
          onSelect={onSelect}
          onRequestCreateCustom={onRequestCreateCustom}
        />
      );

      // Archived current variant banner is non-selectable and clearly labelled
      const archivedBanner = screen.getByText(/Attuale · Archiviata/i).closest('[aria-disabled="true"]');
      expect(archivedBanner).toBeTruthy();

      // Archived custom variant NOT present in selectable list buttons or Quick Picks
      expect(
        screen.queryByRole('button', { name: new RegExp(archivedCustom.name, 'i') })
      ).not.toBeInTheDocument();

      // Muscle filter chip counts exclude archived variants
      expect(
        screen.getByRole('button', { name: new RegExp(`Petto \\(${expectedChestCount}\\)`) })
      ).toBeInTheDocument();

      // Quick Picks preserves C.8.2-B2.1.1 ambiguity status ("Pari data" / "Non determinabile", NOT "90 kg")
      const pancaQuickPick = screen
        .getAllByRole('button')
        .find(btn => btn.textContent?.includes(ambiguousBuiltIn.name) && btn.textContent?.includes('Pari data'));
      expect(pancaQuickPick).toBeTruthy();
      expect(pancaQuickPick!.textContent).not.toContain('90 kg');

      // applyToMaster toggle propagation on swap
      const masterCheckbox = screen.getByRole('checkbox');
      fireEvent.click(masterCheckbox); // uncheck (defaults to true)
      fireEvent.click(pancaQuickPick!);
      expect(onSelect).toHaveBeenCalledWith(
        ambiguousBuiltIn.id,
        expect.objectContaining({ applyToMaster: false })
      );

      // Empty search triggers CTA with trimmed query
      const searchInput = screen.getByPlaceholderText(/Cerca nome, muscolo/i);
      fireEvent.change(searchInput, { target: { value: '  Press Unico Inesistente  ' } });
      const createCta = screen.getByRole('button', {
        name: /Crea "Press Unico Inesistente" come esercizio personalizzato/i
      });
      fireEvent.click(createCta);
      expect(onRequestCreateCustom).toHaveBeenCalledWith('Press Unico Inesistente');
    });
  });

  describe('11.5 — RoutineEditorModal e ActiveWorkoutView integrazione', () => {
    it('permette crea/pick in RoutineEditorModal, conserva custom in catalogo anche se annullato, segnala slot archiviati e filtra ActiveWorkoutView', () => {
      const archivedSlotVar = makeCustomVariant({
        id: 'custom_archived_slot',
        name: 'Spinte Archive Slot',
        isArchived: true,
        archivedAt: Date.parse('2026-12-01T10:00:00.000Z')
      });
      const routineWithArchived = makeRoutineWithVariant(archivedSlotVar);

      localStorage.setItem(
        STORAGE_KEYS.VARIANTS,
        JSON.stringify([...INITIAL_EXERCISE_VARIANTS, archivedSlotVar])
      );
      localStorage.setItem(STORAGE_KEYS.ROUTINES, JSON.stringify([routineWithArchived]));

      let ctxRef!: ReturnType<typeof useWorkout>;
      const RoutineTestHarness: React.FC = () => {
        ctxRef = useWorkout();
        const [editorOpen, setEditorOpen] = useState(true);
        const [showWorkout, setShowWorkout] = useState(false);

        return (
          <div>
            <button type="button" onClick={() => setEditorOpen(true)}>
              Riapri Editor
            </button>
            <button
              type="button"
              onClick={() => {
                ctxRef.startWorkout(routineWithArchived.id);
                setShowWorkout(true);
              }}
            >
              Avvia Allenamento Con Archiviato
            </button>
            <RoutineEditorModal
              isOpen={editorOpen}
              routine={ctxRef.routines.find(r => r.id === routineWithArchived.id)!}
              onClose={() => setEditorOpen(false)}
            />
            {showWorkout && <ActiveWorkoutView />}
          </div>
        );
      };

      renderWithProviders(<RoutineTestHarness />);

      // RoutineEditorModal shows "Archiviato" + "Sostituisci" / "Ripristina" on archived slot
      expect(screen.getAllByText('Archiviato').length).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByRole('button', { name: /Sostituisci/i }).length
      ).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByRole('button', { name: 'Ripristina' }).length).toBeGreaterThanOrEqual(1);

      // Create a custom variant inside RoutineEditorModal via standalone picker -> form, then CANCEL editor
      fireEvent.click(screen.getByRole('button', { name: /Scegli Esercizio/i }));
      fireEvent.click(screen.getByRole('button', { name: /^Nuovo$/i }));
      fireEvent.change(screen.getByLabelText(/Nome esercizio/i), {
        target: { value: 'Curl Persistente Anche Se Annullo' }
      });
      fireEvent.click(screen.getByRole('button', { name: /Crea e Inserisci/i }));

      // Cancel RoutineEditorModal without saving routine changes
      fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));
      expect(
        ctxRef.variants.some(v => v.name === 'Curl Persistente Anche Se Annullo')
      ).toBe(true);

      // Start ActiveWorkoutView with the routine containing the archived variant
      fireEvent.click(screen.getByRole('button', { name: 'Avvia Allenamento Con Archiviato' }));
      expect(screen.getAllByText('Spinte Archive Slot').length).toBeGreaterThanOrEqual(1);

      // Opening Add Standalone picker inside ActiveWorkoutView excludes archived variant
      fireEvent.click(screen.getByRole('button', { name: /Aggiungi Esercizio Singolo/i }));
      const activePickerDialog = screen.getByRole('dialog');
      expect(
        within(activePickerDialog).queryByRole('button', { name: /Spinte Archive Slot/i })
      ).not.toBeInTheDocument();
    });
  });

  describe('11.6 — WeightTrackingView hub gestione custom e protezione built-in', () => {
    it('nasconde archiviati dalla griglia attiva, gestisce Archiviati (N), Modifica esercizio, Archivia/Ripristina e protegge le built-in', () => {
      const customWithHistory = makeCustomVariant({
        id: 'custom_with_hist',
        name: 'Panca Stretta Custom',
        muscleGroup: 'petto'
      });
      const customNoHistory = makeCustomVariant({
        id: 'custom_no_hist',
        name: 'Alzate Custom Zero Storico',
        muscleGroup: 'spalle',
        equipment: 'manubri'
      });

      localStorage.setItem(
        STORAGE_KEYS.VARIANTS,
        JSON.stringify([...INITIAL_EXERCISE_VARIANTS, customWithHistory, customNoHistory])
      );
      localStorage.setItem(
        STORAGE_KEYS.VARIANT_WEIGHTS,
        JSON.stringify({
          [customWithHistory.id]: makeStats(customWithHistory, 32, 8)
        })
      );

      renderWithProviders(<WeightTrackingView />);

      // Built-in card must NOT expose custom badge or custom management actions
      const builtInCard = screen.getByRole('article', { name: 'Back squat' });
      expect(within(builtInCard).queryByText('Personalizzato')).not.toBeInTheDocument();
      expect(
        within(builtInCard).queryByRole('button', { name: 'Modifica esercizio' })
      ).not.toBeInTheDocument();
      expect(within(builtInCard).queryByRole('button', { name: 'Archivia' })).not.toBeInTheDocument();

      // Custom card with history locks semantic fields when opening "Modifica esercizio"
      const histCard = screen.getByRole('article', { name: customWithHistory.name });
      expect(within(histCard).getByText('Personalizzato')).toBeInTheDocument();
      fireEvent.click(within(histCard).getByRole('button', { name: 'Modifica esercizio' }));
      expect(screen.getByLabelText(/Nome esercizio/i)).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));

      // Custom card with ZERO history unlocks semantic fields
      const noHistCard = screen.getByRole('article', { name: customNoHistory.name });
      fireEvent.click(within(noHistCard).getByRole('button', { name: 'Modifica esercizio' }));
      expect(screen.getByLabelText(/Nome esercizio/i)).not.toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Annulla' }));

      // Archive customWithHistory via ConfirmDialog -> disappears from active grid, moves to Archiviati (1)
      fireEvent.click(within(histCard).getByRole('button', { name: 'Archivia' }));
      const confirmDialog = screen.getByRole('alertdialog');
      fireEvent.click(within(confirmDialog).getByRole('button', { name: 'Archivia' }));

      expect(screen.getByText('Esercizio archiviato')).toBeInTheDocument();
      expect(
        screen.queryByRole('article', { name: customWithHistory.name })
      ).not.toBeInTheDocument();

      // Expand Archiviati (1) and inspect historical PR & Ripristina
      const archivedToggle = screen.getByRole('button', { name: /Archiviati \(1\)/i });
      expect(archivedToggle).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(archivedToggle);
      expect(archivedToggle).toHaveAttribute('aria-expanded', 'true');

      const archivedCard = screen.getByRole('article', {
        name: `${customWithHistory.name} (Archiviato)`
      });
      expect(within(archivedCard).getAllByText(/32/).length).toBeGreaterThanOrEqual(1);

      fireEvent.click(within(archivedCard).getByRole('button', { name: 'Ripristina' }));
      expect(
        screen.getByText('Esercizio ripristinato tra quelli disponibili')
      ).toBeInTheDocument();
      expect(screen.getByRole('article', { name: customWithHistory.name })).toBeInTheDocument();

      // Create brand new custom exercise via "Nuovo esercizio" (no initialWeightKg)
      fireEvent.click(screen.getByRole('button', { name: /Nuovo esercizio/i }));
      expect(screen.queryByLabelText(/carico iniziale|peso iniziale/i)).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/Nome esercizio/i), {
        target: { value: 'Rematore Pendlay Custom' }
      });
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Salva|Crea Esercizio/i }));
      expect(screen.getByText('Esercizio personalizzato salvato')).toBeInTheDocument();
      expect(screen.getByRole('article', { name: 'Rematore Pendlay Custom' })).toBeInTheDocument();
    });
  });

  describe('11.7 — MetconCustomizerModal e ProgressionModal esclusioni archivio', () => {
    it('esclude varianti archiviate da nuove selezioni in MetconCustomizerModal e ProgressionModal mantenendo leggibili quelle esistenti', () => {
      const archivedEligible = makeCustomVariant({
        id: 'custom_archived_front_squat',
        name: 'Front Squat Catene Archiviato',
        parentPattern: 'squat',
        category: 'fondamentale',
        muscleGroup: 'gambe',
        equipment: 'bilanciere',
        defaultUnit: 'kg',
        suggestedStepKg: 2.5,
        isArchived: true,
        archivedAt: Date.parse('2026-12-01T10:00:00.000Z')
      });

      const activePlanWithArchived: ActiveProgressionPlan = {
        id: 'prog_u2b',
        approachId: 'lineare_forza',
        approachName: 'Lineare Forza',
        startedAt: '2026-12-01T10:00:00.000Z',
        totalWeeks: 6,
        daysPerWeek: 2,
        currentWeek: 1,
        currentDayInWeek: 1,
        status: 'active',
        completedSessions: [],
        lifts: [
          {
            variantId: archivedEligible.id,
            variantName: archivedEligible.name,
            current1RM: 100,
            target1RM: 110,
            stepKg: 2.5
          }
        ]
      };

      localStorage.setItem(
        STORAGE_KEYS.VARIANTS,
        JSON.stringify([...INITIAL_EXERCISE_VARIANTS, archivedEligible])
      );
      localStorage.setItem(
        STORAGE_KEYS.ACTIVE_PROGRESSION,
        JSON.stringify(activePlanWithArchived)
      );

      const currentMetcon: MetconResultLog = {
        title: 'Metcon Salvato',
        type: 'amrap',
        roundsCompleted: 0,
        partialReps: 0,
        elapsedTimeSec: 0,
        sensations: '',
        movements: [
          {
            variantId: archivedEligible.id,
            name: archivedEligible.name,
            repsOrDist: '10 reps'
          }
        ]
      };

      const { unmount } = renderWithProviders(
        <MetconWorkspaceModal
          isOpen={true}
          onClose={vi.fn()}
          contextMode="standalone"
          existingMetcon={currentMetcon}
        />
      );
      fireEvent.click(screen.getByRole('tab', { name: /Crea \/ Modifica/i }));

      // Existing movement shows readable input + non-blocking "Archiviato" badge
      expect(screen.getByDisplayValue(archivedEligible.name)).toBeInTheDocument();
      expect(screen.getByText('Archiviato')).toBeInTheDocument();

      // Add-movement <select> must NOT list archived variant across tabs
      const selects = screen.getAllByRole('combobox');
      const variantSelect = selects.find(el =>
        Array.from(el.querySelectorAll('option')).some(o => o.textContent?.includes('Bilanciere') || o.textContent?.includes('Manubri'))
      ) || selects[selects.length - 1];
      expect(
        Array.from(variantSelect.querySelectorAll('option')).some(o =>
          o.textContent?.includes(archivedEligible.name)
        )
      ).toBe(false);

      unmount();

      // ProgressionModal: overview still resolves archived lift; setup catalog excludes archived lift
      const { rerender } = renderWithProviders(
        <ProgressionModal isOpen={true} mode="overview" onClose={vi.fn()} />
      );
      expect(screen.getByText(archivedEligible.name)).toBeInTheDocument();
      expect(screen.getByText('Archiviato')).toBeInTheDocument();

      rerender(
        <ThemeProvider>
          <ToastProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <ProgressionModal isOpen={true} mode="setup" onClose={vi.fn()} />
              </HeartRateProvider>
            </WorkoutProvider>
          </ToastProvider>
        </ThemeProvider>
      );
      fireEvent.click(screen.getByRole('button', { name: /Altro esercizio/i }));
      const progSearch = screen.getByPlaceholderText(/Cerca esercizio con carico esterno/i);
      fireEvent.change(progSearch, { target: { value: 'Front Squat Catene' } });
      expect(screen.queryByRole('button', { name: new RegExp(archivedEligible.name, 'i') })).not.toBeInTheDocument();
    });
  });

  describe('11.8 — Accessibilità, ModalShell su RoutineEditorModal e Stack LIFO', () => {
    it('RoutineEditorModal usa ModalShell e ExercisePickerModal -> ExerciseFormModal gestiscono inert, Escape LIFO e ripristino focus', () => {
      const StackHarness: React.FC = () => {
        const [pickerOpen, setPickerOpen] = useState(false);
        const [formOpen, setFormOpen] = useState(false);
        const [editorOpen, setEditorOpen] = useState(false);
        const routine = makeRoutineWithVariant(INITIAL_EXERCISE_VARIANTS[0]);

        return (
          <div>
            <button type="button" onClick={() => setPickerOpen(true)}>
              Apri Picker
            </button>
            <button type="button" onClick={() => setEditorOpen(true)}>
              Apri Editor
            </button>

            <RoutineEditorModal
              isOpen={editorOpen}
              routine={routine}
              onClose={() => setEditorOpen(false)}
            />

            <ExercisePickerModal
              isOpen={pickerOpen}
              mode="pick"
              variants={INITIAL_EXERCISE_VARIANTS}
              variantWeights={{}}
              onClose={() => setPickerOpen(false)}
              onSelect={vi.fn()}
              onRequestCreateCustom={() => setFormOpen(true)}
            />

            <ExerciseFormModal
              isOpen={formOpen}
              mode="create"
              onClose={() => setFormOpen(false)}
              onSubmit={() => setFormOpen(false)}
            />
          </div>
        );
      };

      const { container } = renderWithProviders(<StackHarness />);

      // Verify RoutineEditorModal renders inside ModalShell with proper dialog semantics
      fireEvent.click(screen.getByRole('button', { name: 'Apri Editor' }));
      const editorDialog = screen.getByRole('dialog');
      expect(editorDialog).toHaveAttribute('aria-modal', 'true');
      expect(editorDialog.closest('[data-modal-shell-backdrop="true"]')).toBeTruthy();
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

      // Open ExercisePickerModal -> focus opener tracked, then stack ExerciseFormModal on top
      const openPickerBtn = screen.getByRole('button', { name: 'Apri Picker' });
      openPickerBtn.focus();
      fireEvent.click(openPickerBtn);
      expect(getActiveModalStack()).toHaveLength(1);
      expect(container).toHaveAttribute('inert');

      const pickerDialog = screen.getByRole('dialog');
      fireEvent.click(within(pickerDialog).getByRole('button', { name: /^Nuovo$/i }));
      expect(getActiveModalStack()).toHaveLength(2);
      expect(getBodyScrollLockCount()).toBe(2);

      // Underlying picker backdrop is inert & aria-hidden while top form dialog is visible
      const backdrops = Array.from(
        document.body.querySelectorAll<HTMLElement>('[data-modal-shell-backdrop="true"]')
      );
      expect(backdrops).toHaveLength(2);
      expect(backdrops[0]).toHaveAttribute('inert');
      expect(backdrops[0]).toHaveAttribute('aria-hidden', 'true');
      expect(backdrops[1]).not.toHaveAttribute('inert');
      expect(screen.getAllByRole('dialog')).toHaveLength(1);

      // First Escape closes ONLY top ExerciseFormModal
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(getActiveModalStack()).toHaveLength(1);
      expect(backdrops[0]).not.toHaveAttribute('inert');
      expect(screen.getByRole('dialog')).toBeInTheDocument();

      // Second Escape closes ExercisePickerModal and restores focus & inert
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(getActiveModalStack()).toHaveLength(0);
      expect(getBodyScrollLockCount()).toBe(0);
      expect(container).not.toHaveAttribute('inert');
      expect(document.activeElement).toBe(openPickerBtn);
    });
  });

  describe('11.9 — U.2-B.1 Correzioni post-audit (U2B-AUD-01, U2B-AUD-02, U2B-AUD-03)', () => {
    it('U2B-AUD-01: aggiorna equipment, muscleGroup, defaultUnit, step e rule al cambio categoria rispettando override manuali in creazione e modifica', () => {
      const onSubmit = vi.fn();
      const { rerender } = render(
        <ExerciseFormModal
          isOpen={true}
          mode="create"
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />
      );

      const nameInput = screen.getByLabelText(/Nome Esercizio/i) as HTMLInputElement;
      const muscleSelect = screen.getByLabelText(/Gruppo Muscolare/i) as HTMLSelectElement;
      const equipSelect = screen.getByLabelText(/Attrezzatura/i) as HTMLSelectElement;
      const catSelect = screen.getByLabelText(/Categoria/i) as HTMLSelectElement;
      const unitSelect = screen.getByLabelText(/Unità di misura/i) as HTMLSelectElement;
      const ruleInput = screen.getByLabelText(/Regola di progressione/i) as HTMLTextAreaElement;

      // Default iniziale: fondamentale -> bilanciere, gambe, kg
      expect(catSelect.value).toBe('fondamentale');
      expect(equipSelect.value).toBe('bilanciere');
      expect(muscleSelect.value).toBe('gambe');
      expect(unitSelect.value).toBe('kg');

      // Cambio categoria ripetuto senza override manuali
      fireEvent.change(catSelect, { target: { value: 'accessorio' } });
      expect(equipSelect.value).toBe('manubri');
      expect(muscleSelect.value).toBe('petto');
      expect(unitSelect.value).toBe('kg_lato');
      expect(ruleInput.value).toContain('kg/lato');

      fireEvent.change(catSelect, { target: { value: 'braccia' } });
      expect(equipSelect.value).toBe('manubri');
      expect(muscleSelect.value).toBe('braccia');
      expect(unitSelect.value).toBe('kg_lato');

      fireEvent.change(catSelect, { target: { value: 'core' } });
      expect(equipSelect.value).toBe('corpo libero');
      expect(muscleSelect.value).toBe('core');
      expect(unitSelect.value).toBe('ripetizioni');

      fireEvent.change(catSelect, { target: { value: 'cardio' } });
      expect(equipSelect.value).toBe('vogatore');
      expect(muscleSelect.value).toBe('full');
      expect(unitSelect.value).toBe('metri');

      fireEvent.change(catSelect, { target: { value: 'fondamentale' } });
      expect(equipSelect.value).toBe('bilanciere');
      expect(muscleSelect.value).toBe('gambe');
      expect(unitSelect.value).toBe('kg');

      // Override manuali: muscleGroup + equipment + unit + rule non vengono sovrascritti
      fireEvent.change(muscleSelect, { target: { value: 'dorso' } });
      fireEvent.change(equipSelect, { target: { value: 'cavi' } });
      fireEvent.change(unitSelect, { target: { value: 'ripetizioni' } });
      fireEvent.change(ruleInput, { target: { value: 'Regola manuale custom' } });
      fireEvent.change(catSelect, { target: { value: 'braccia' } });

      expect(muscleSelect.value).toBe('dorso');
      expect(equipSelect.value).toBe('cavi');
      expect(unitSelect.value).toBe('ripetizioni');
      expect(ruleInput.value).toBe('Regola manuale custom');

      fireEvent.change(nameInput, { target: { value: 'Pulley Braccia Custom' } });
      fireEvent.click(screen.getByRole('button', { name: /Salva esercizio/i }));
      expect(onSubmit).toHaveBeenLastCalledWith(
        expect.objectContaining({
          name: 'Pulley Braccia Custom',
          category: 'braccia',
          muscleGroup: 'dorso',
          equipment: 'cavi',
          defaultUnit: 'ripetizioni',
          progressionRule: 'Regola manuale custom'
        })
      );

      // Modalità edit senza storico con valori derivati da categoria: cambio categoria aggiorna i default
      const defaultDerivedVariant = makeCustomVariant({
        id: 'custom_edit_defaults',
        name: 'Squat Custom Default',
        category: 'fondamentale',
        equipment: 'bilanciere',
        muscleGroup: 'gambe',
        defaultUnit: 'kg',
        progressionRule: ''
      });
      rerender(
        <ExerciseFormModal
          isOpen={true}
          mode="edit"
          initialVariant={defaultDerivedVariant}
          hasRecordedHistory={false}
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />
      );
      fireEvent.change(screen.getByLabelText(/Categoria/i), { target: { value: 'braccia' } });
      expect((screen.getByLabelText(/Attrezzatura/i) as HTMLSelectElement).value).toBe('manubri');
      expect((screen.getByLabelText(/Gruppo Muscolare/i) as HTMLSelectElement).value).toBe('braccia');
      expect((screen.getByLabelText(/Unità di misura/i) as HTMLSelectElement).value).toBe('kg_lato');

      // Modalità edit senza storico con scelte esplicite non di default: cambio categoria preserva le scelte esplicite
      const explicitChoiceVariant = makeCustomVariant({
        id: 'custom_edit_explicit',
        name: 'Lat Pulldown Esplicito',
        category: 'accessorio',
        equipment: 'cavi',
        muscleGroup: 'dorso',
        defaultUnit: 'kg',
        progressionRule: 'Mantieni controllo scapolare'
      });
      rerender(
        <ExerciseFormModal
          isOpen={true}
          mode="edit"
          initialVariant={explicitChoiceVariant}
          hasRecordedHistory={false}
          onClose={vi.fn()}
          onSubmit={onSubmit}
        />
      );
      fireEvent.change(screen.getByLabelText(/Categoria/i), { target: { value: 'braccia' } });
      expect((screen.getByLabelText(/Attrezzatura/i) as HTMLSelectElement).value).toBe('cavi');
      expect((screen.getByLabelText(/Gruppo Muscolare/i) as HTMLSelectElement).value).toBe('dorso');
      expect((screen.getByLabelText(/Unità di misura/i) as HTMLSelectElement).value).toBe('kg');
      expect((screen.getByLabelText(/Regola di progressione/i) as HTMLTextAreaElement).value).toBe(
        'Mantieni controllo scapolare'
      );
    });

    it('U2B-AUD-02: RoutineEditorModal rispetta il preset "1 Serie (Live)" (targetSets = 1) e tutti i preset espliciti senza conversioni implicite', () => {
      const routineBase: WorkoutRoutine = {
        id: 'routine_u2b1_sets',
        title: 'Scheda Preset Test',
        dayLabel: 'Martedì',
        dayKey: 'mar',
        orderCode: 'A',
        subtitle: 'Test Preset',
        description: 'Verifica preset serie standalone',
        superSets: [],
        standaloneExercises: []
      };
      localStorage.setItem(STORAGE_KEYS.ROUTINES, JSON.stringify([routineBase]));

      let ctxRef!: ReturnType<typeof useWorkout>;
      const RoutinePresetHarness: React.FC = () => {
        ctxRef = useWorkout();
        return (
          <RoutineEditorModal
            isOpen={true}
            routine={ctxRef.routines.find(r => r.id === routineBase.id)!}
            onClose={vi.fn()}
          />
        );
      };

      renderWithProviders(<RoutinePresetHarness />);

      const pickStandaloneWithPreset = (presetLabel: string | null, query: string, optionRegex: RegExp) => {
        fireEvent.click(screen.getByRole('button', { name: /Scegli Esercizio/i }));
        const pickerDialog = screen.getByRole('dialog');
        if (presetLabel) {
          fireEvent.click(within(pickerDialog).getByRole('button', { name: presetLabel }));
        }
        fireEvent.change(within(pickerDialog).getByPlaceholderText(/Cerca nome, muscolo/i), {
          target: { value: query }
        });
        const matches = within(pickerDialog).getAllByRole('button', { name: optionRegex });
        fireEvent.click(matches[matches.length - 1]);
      };

      // 1. Default preset "1 Serie (Live)" -> deve restare targetSets = 1 (NON 4!)
      pickStandaloneWithPreset(null, 'Plank (a terra', /Plank \(a terra/i);
      // 2. Esplicito "3 × 10" -> 3 serie, 10 rip
      pickStandaloneWithPreset('3 × 10', 'Curl bilanciere', /Curl bilanciere/i);
      // 3. Esplicito "4 × 10" -> 4 serie, 10 rip
      pickStandaloneWithPreset('4 × 10', 'Alzate laterali', /Alzate laterali/i);
      // 4. Esplicito "5 × 5" -> 5 serie, 5 rip
      pickStandaloneWithPreset('5 × 5', 'Back squat', /Back squat/i);

      // Salva scheda e verifica persistenza nel contesto + avvio allenamento
      fireEvent.click(screen.getByRole('button', { name: /Salva Modifiche/i }));

      const savedRoutine = ctxRef.routines.find(r => r.id === routineBase.id)!;
      expect(savedRoutine.standaloneExercises).toHaveLength(4);
      expect(savedRoutine.standaloneExercises![0]).toMatchObject({
        variantId: 'plank_isometrico',
        targetSets: 1,
        targetReps: '45',
        targetRepsNum: 45
      });
      expect(savedRoutine.standaloneExercises![1]).toMatchObject({
        variantId: 'curl_bilanciere',
        targetSets: 3,
        targetReps: '10',
        targetRepsNum: 10
      });
      expect(savedRoutine.standaloneExercises![2]).toMatchObject({
        variantId: 'alzate_laterali',
        targetSets: 4,
        targetReps: '10',
        targetRepsNum: 10
      });
      expect(savedRoutine.standaloneExercises![3]).toMatchObject({
        variantId: 'back_squat',
        targetSets: 5,
        targetReps: '5',
        targetRepsNum: 5
      });

      act(() => {
        ctxRef.startWorkout(routineBase.id);
      });
      expect(ctxRef.activeSession?.exerciseLogs[0].sets).toHaveLength(1);
    });

    it('U2B-AUD-03: WorkoutContext blocca la modifica di defaultUnit in presenza di storico (variantWeights, sessionLogs o activeSession) lasciando consentiti gli aggiornamenti non semantici e zero storico', () => {
      let ctxRef!: ReturnType<typeof useWorkout>;
      const Harness: React.FC = () => {
        ctxRef = useWorkout();
        return null;
      };
      renderWithProviders(<Harness />);

      // 1. Variante custom SENZA storico: cambio defaultUnit consentito
      let noHistoryVar!: ExerciseVariant;
      act(() => {
        noHistoryVar = ctxRef.addVariant({
          name: 'Rematore Senza Storico',
          parentPattern: 'row',
          category: 'accessorio',
          muscleGroup: 'dorso',
          equipment: 'manubri',
          defaultUnit: 'kg_lato',
          suggestedStepKg: 2,
          isDefaultInPdf: false,
          progressionRule: '+2 kg/lato'
        });
      });

      let noHistoryRes = false;
      act(() => {
        noHistoryRes = ctxRef.updateCustomVariant({
          ...noHistoryVar,
          defaultUnit: 'kg',
          notes: 'Aggiornata prima dello storico'
        });
      });
      expect(noHistoryRes).toBe(true);
      expect(ctxRef.getVariantById(noHistoryVar.id)?.defaultUnit).toBe('kg');
      expect(ctxRef.getVariantById(noHistoryVar.id)?.notes).toBe('Aggiornata prima dello storico');

      // 2. Variante custom CON storico in variantWeights: cambio defaultUnit rifiutato
      let withHistoryVar!: ExerciseVariant;
      act(() => {
        withHistoryVar = ctxRef.addVariant({
          name: 'Spinte Manubri Con Storico',
          parentPattern: 'push',
          category: 'accessorio',
          muscleGroup: 'petto',
          equipment: 'manubri',
          defaultUnit: 'kg_lato',
          suggestedStepKg: 2,
          isDefaultInPdf: false,
          progressionRule: '+2 kg/lato'
        });
      });
      act(() => {
        ctxRef.recordExerciseSetWeight(withHistoryVar.id, 24, 10, '2026-12-05T10:00:00.000Z');
      });

      const snapshotBefore = ctxRef.variantWeights[withHistoryVar.id]?.history[0]?.manualSnapshot;
      let rejectedUnitRes = true;
      act(() => {
        rejectedUnitRes = ctxRef.updateCustomVariant({
          ...ctxRef.getVariantById(withHistoryVar.id)!,
          defaultUnit: 'kg'
        });
      });
      expect(rejectedUnitRes).toBe(false);
      expect(ctxRef.getVariantById(withHistoryVar.id)?.defaultUnit).toBe('kg_lato');
      expect(ctxRef.variantWeights[withHistoryVar.id]?.history[0]?.manualSnapshot).toEqual(
        snapshotBefore
      );

      // Chiamata diretta a updateVariant con cambio unità su variante con storico: ugualmente rifiutata
      let rejectedDirectUpdateVariant = true;
      act(() => {
        rejectedDirectUpdateVariant = ctxRef.updateVariant({
          ...ctxRef.getVariantById(withHistoryVar.id)!,
          defaultUnit: 'metri'
        });
      });
      expect(rejectedDirectUpdateVariant).toBe(false);
      expect(ctxRef.getVariantById(withHistoryVar.id)?.defaultUnit).toBe('kg_lato');

      // 3. Aggiornamento consentito (nome, note, step, rule) senza cambio defaultUnit riesce
      let allowedEditRes = false;
      act(() => {
        allowedEditRes = ctxRef.updateCustomVariant({
          ...ctxRef.getVariantById(withHistoryVar.id)!,
          name: 'Spinte Manubri Rinominate',
          notes: 'Fermo al petto 1s',
          suggestedStepKg: 2.5,
          progressionRule: 'Nuova regola progressione'
        });
      });
      expect(allowedEditRes).toBe(true);
      expect(ctxRef.getVariantById(withHistoryVar.id)).toMatchObject({
        name: 'Spinte Manubri Rinominate',
        defaultUnit: 'kg_lato',
        notes: 'Fermo al petto 1s',
        suggestedStepKg: 2.5,
        progressionRule: 'Nuova regola progressione'
      });
      expect(ctxRef.variantWeights[withHistoryVar.id]?.history[0]?.manualSnapshot).toEqual(
        snapshotBefore
      );

      // Archiviazione e ripristino restano funzionanti anche con storico
      act(() => {
        expect(ctxRef.archiveVariant(withHistoryVar.id)).toBe(true);
        expect(ctxRef.restoreVariant(withHistoryVar.id)).toBe(true);
      });

      // 4. Variante con storico solo in sessionLogs (dopo resetAllPRs): cambio defaultUnit ancora rifiutato
      let sessionOnlyVar!: ExerciseVariant;
      act(() => {
        sessionOnlyVar = ctxRef.addVariant({
          name: 'Curl Storico Seduta',
          parentPattern: 'arms',
          category: 'braccia',
          muscleGroup: 'braccia',
          equipment: 'bilanciere',
          defaultUnit: 'kg',
          suggestedStepKg: 2.5,
          isDefaultInPdf: false,
          progressionRule: '+2.5 kg'
        });
      });
      act(() => {
        ctxRef.startEmptyWorkout('Seduta Guard');
      });
      act(() => {
        ctxRef.updateActiveSession(prev => ({
          ...prev,
          exerciseLogs: [
            {
              variantId: sessionOnlyVar.id,
              variantName: sessionOnlyVar.name,
              isFondamentale: false,
              sets: [
                { setNumber: 1, targetWeight: 30, actualWeight: 30, targetReps: 10, actualReps: 10, completed: true }
              ]
            }
          ]
        }));
      });
      // Anche durante sessione attiva non può cambiare defaultUnit
      act(() => {
        expect(
          ctxRef.updateCustomVariant({
            ...ctxRef.getVariantById(sessionOnlyVar.id)!,
            defaultUnit: 'ripetizioni'
          })
        ).toBe(false);
      });
      act(() => {
        ctxRef.finishWorkout();
      });
      act(() => {
        ctxRef.resetAllPRs();
      });
      expect(ctxRef.variantWeights[sessionOnlyVar.id]).toBeUndefined();
      expect(ctxRef.sessionLogs.length).toBeGreaterThanOrEqual(1);

      let blockedAfterPrReset = true;
      act(() => {
        blockedAfterPrReset = ctxRef.updateCustomVariant({
          ...ctxRef.getVariantById(sessionOnlyVar.id)!,
          defaultUnit: 'metri'
        });
      });
      expect(blockedAfterPrReset).toBe(false);
      expect(ctxRef.getVariantById(sessionOnlyVar.id)?.defaultUnit).toBe('kg');
    });
  });
});

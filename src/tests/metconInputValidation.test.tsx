// @vitest-environment jsdom
import React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { validateEditorDraftApplicability } from '../components/metconWorkspace/metconEditorUtils';
import { ToastProvider } from '../context/ToastContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import { NAVY_SEAL_WORKOUTS, toNavySealMetconResultLog } from '../data/navySealWorkouts';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import type {
  MetconConfig,
  MetconResultLog,
  WorkoutRoutine
} from '../types/workout';
import {
  METCON_TITLE_MAX_LENGTH,
  parseStrictDecimalInput,
  parseStrictIntegerInput,
  validateMetconDraftFields,
  validateMetconMovementName,
  validateMetconTitle
} from '../utils/metconInputValidation';
import { METRIC_LIMITS } from '../utils/numericInputRules';
import { applyPlannedMetconToRoutine } from '../utils/metconWorkspaceAdapter';

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ToastProvider>
      <WorkoutProvider>{ui}</WorkoutProvider>
    </ToastProvider>
  );
}

function makeSampleRoutine(): WorkoutRoutine {
  const base = DEFAULT_WEEKLY_ROUTINES.find(r => !r.isRestDay) ?? DEFAULT_WEEKLY_ROUTINES[0];
  return {
    ...base,
    id: 'routine-validation-1',
    title: 'Scheda Validazione'
  };
}

function makeBaseAmrap(overrides: Partial<MetconResultLog> = {}): MetconResultLog {
  return {
    title: 'AMRAP Validazione',
    type: 'amrap',
    timeCapSec: 12 * 60,
    elapsedTimeSec: 0,
    roundsCompleted: 0,
    partialReps: 0,
    sensations: '',
    executionStatus: 'planned',
    movements: [
      {
        name: 'Push-up',
        repsOrDist: '10 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10
      }
    ],
    ...overrides
  };
}

function makeBaseEmom(overrides: Partial<MetconResultLog> = {}): MetconResultLog {
  return {
    title: 'EMOM Validazione',
    type: 'emom',
    emomIntervalSec: 60,
    emomMode: 'alternating_station',
    targetRounds: 4,
    timeCapSec: 4 * 2 * 60,
    elapsedTimeSec: 0,
    roundsCompleted: 0,
    partialReps: 0,
    sensations: '',
    executionStatus: 'planned',
    movements: [
      {
        name: 'Air Squat',
        repsOrDist: '15 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 15
      },
      {
        name: 'Push-up',
        repsOrDist: '10 rip',
        prescriptionUnit: 'ripetizioni',
        repsNum: 10
      }
    ],
    ...overrides
  };
}

describe('METCON-INPUT-VALIDATION-1 — Unit parsing & field validation', () => {
  it('1-2. rejects decimal dot and comma in integer fields without stripping separator', () => {
    const resDot = parseStrictIntegerInput('2.5', {
      min: 1,
      max: METRIC_LIMITS.METCON_ROUNDS_MAX,
      fieldLabel: 'Rotazioni complete'
    });
    expect(resDot.ok).toBe(false);
    if (!resDot.ok) {
      expect(resDot.raw).toBe('2.5');
      expect(resDot.error).toMatch(/senza decimali/i);
    }

    const resComma = parseStrictIntegerInput('2,5', {
      min: 1,
      max: METRIC_LIMITS.METCON_ROUNDS_MAX,
      fieldLabel: 'Rotazioni complete'
    });
    expect(resComma.ok).toBe(false);
    if (!resComma.ok) {
      expect(resComma.raw).toBe('2,5');
      expect(resComma.error).toMatch(/senza decimali/i);
    }

    const resTrailingDot = parseStrictIntegerInput('2.', {
      min: 1,
      max: 50,
      fieldLabel: 'Rotazioni complete'
    });
    expect(resTrailingDot.ok).toBe(false);
  });

  it('3-4. distinguishes 0 where min > 0 (rejected) vs where min === 0 (allowed)', () => {
    const rejected = parseStrictIntegerInput('0', {
      min: 1,
      max: METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX,
      fieldLabel: 'Durata',
      unitLabel: 'min'
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.error).toMatch(/almeno 1 min/i);
    }

    const allowedInt = parseStrictIntegerInput('0', {
      min: 0,
      max: METRIC_LIMITS.METCON_ROUNDS_MAX,
      allowEmpty: true,
      fieldLabel: 'Giri target'
    });
    expect(allowedInt).toEqual({ ok: true, value: 0 });

    const allowedDec = parseStrictDecimalInput('0', {
      min: 0,
      max: METRIC_LIMITS.METCON_WEIGHT_KG_MAX,
      allowEmpty: true,
      fieldLabel: 'Carico',
      unitLabel: 'kg'
    });
    expect(allowedDec).toEqual({ ok: true, value: 0 });
  });

  it('5. rejects negative "-1" explicitly for integer and decimal fields', () => {
    const intNeg = parseStrictIntegerInput('-1', {
      min: 0,
      max: 50,
      fieldLabel: 'Giri target'
    });
    expect(intNeg.ok).toBe(false);
    if (!intNeg.ok) {
      expect(intNeg.error).toMatch(/-1/);
      expect(intNeg.error).toMatch(/Minimo consentito: 0/i);
    }

    const decNeg = parseStrictDecimalInput('-1', {
      min: 0,
      max: 400,
      fieldLabel: 'Carico',
      unitLabel: 'kg'
    });
    expect(decNeg.ok).toBe(false);
    if (!decNeg.ok) {
      expect(decNeg.error).toMatch(/-1/);
    }
  });

  it('6-8. distinguishes empty, whitespace-only, and non-numeric strings', () => {
    const reqEmpty = parseStrictIntegerInput('', { min: 1, max: 50, allowEmpty: false, fieldLabel: 'Rotazioni' });
    expect(reqEmpty.ok).toBe(false);

    const reqWs = parseStrictIntegerInput('   ', { min: 1, max: 50, allowEmpty: false, fieldLabel: 'Rotazioni' });
    expect(reqWs.ok).toBe(false);

    const optEmpty = parseStrictIntegerInput('', { min: 0, max: 50, allowEmpty: true, fieldLabel: 'Giri target' });
    expect(optEmpty).toEqual({ ok: true, value: undefined });

    const optWs = parseStrictIntegerInput('   ', { min: 0, max: 50, allowEmpty: true, fieldLabel: 'Giri target' });
    expect(optWs).toEqual({ ok: true, value: undefined });

    for (const bad of ['abc', '1e2', '3 rip', '2 5', '+-3']) {
      const res = parseStrictIntegerInput(bad, { min: 1, max: 120, fieldLabel: 'Durata' });
      expect(res.ok).toBe(false);
    }

    const decValidComma = parseStrictDecimalInput('22,5', {
      min: 0,
      max: METRIC_LIMITS.METCON_WEIGHT_KG_MAX,
      allowEmpty: true,
      fieldLabel: 'Carico',
      unitLabel: 'kg'
    });
    expect(decValidComma).toEqual({ ok: true, value: 22.5 });
    expect(parseStrictDecimalInput('12.', { min: 0, max: 400, fieldLabel: 'Carico' }).ok).toBe(false);
    expect(parseStrictDecimalInput('abc', { min: 0, max: 400, fieldLabel: 'Carico' }).ok).toBe(false);
  });

  it('9-12. accepts max valid values and rejects max + 1 and 9999 without clamping', () => {
    expect(parseStrictIntegerInput('120', { min: 1, max: 120, fieldLabel: 'Durata', unitLabel: 'min' })).toEqual({ ok: true, value: 120 });
    expect(parseStrictIntegerInput('121', { min: 1, max: 120, fieldLabel: 'Durata', unitLabel: 'min' }).ok).toBe(false);
    expect(parseStrictIntegerInput('9999', { min: 1, max: 120, fieldLabel: 'Durata', unitLabel: 'min' }).ok).toBe(false);

    expect(parseStrictIntegerInput('50', { min: 1, max: 50, fieldLabel: 'Rotazioni complete' })).toEqual({ ok: true, value: 50 });
    expect(parseStrictIntegerInput('51', { min: 1, max: 50, fieldLabel: 'Rotazioni complete' }).ok).toBe(false);
    expect(parseStrictIntegerInput('9999', { min: 1, max: 50, fieldLabel: 'Rotazioni complete' }).ok).toBe(false);

    expect(parseStrictIntegerInput('200', { min: 1, max: 200, fieldLabel: 'Ripetizioni' })).toEqual({ ok: true, value: 200 });
    expect(parseStrictIntegerInput('201', { min: 1, max: 200, fieldLabel: 'Ripetizioni' }).ok).toBe(false);

    expect(parseStrictDecimalInput('400', { min: 0, max: 400, fieldLabel: 'Carico', unitLabel: 'kg' })).toEqual({ ok: true, value: 400 });
    expect(parseStrictDecimalInput('400.5', { min: 0, max: 400, fieldLabel: 'Carico', unitLabel: 'kg' }).ok).toBe(false);
  });

  it('15-16. rejects empty and whitespace-only movement names', () => {
    expect(validateMetconMovementName('', 0)).toMatch(/obbligatorio/i);
    expect(validateMetconMovementName('   ', 1)).toMatch(/Movimento 2/i);
    expect(validateMetconMovementName('Burpees', 0)).toBeNull();

    const draftEmptyName = makeBaseAmrap({
      movements: [{ name: '   ', repsOrDist: '10 rip', prescriptionUnit: 'ripetizioni', repsNum: 10 }]
    });
    const app = validateEditorDraftApplicability(draftEmptyName);
    expect(app.ok).toBe(false);
    if (!app.ok) {
      expect(app.code).toBe('invalid_movement_name');
    }
  });

  it('17-18. preserves full titles (100 and 200 chars) without arbitrary undocumented truncation', () => {
    expect(METCON_TITLE_MAX_LENGTH).toBeNull();
    const title100 = 'A'.repeat(100);
    const title200 = 'B'.repeat(200);
    expect(validateMetconTitle(title100)).toEqual({ ok: true, value: title100 });
    expect(validateMetconTitle(title200)).toEqual({ ok: true, value: title200 });
  });

  it('20. allows official catalog/benchmark WODs with reps > 200 when unmodified, while still enforcing bounds on manual drafts', () => {
    const murphLike = makeBaseAmrap({
      type: 'for_time',
      timeCapSec: undefined,
      targetRounds: 1,
      movements: [{ name: 'Air Squat', repsOrDist: '300 rip', prescriptionUnit: 'ripetizioni', repsNum: 300 }]
    });

    const manualRes = validateMetconDraftFields(murphLike);
    expect(manualRes.ok).toBe(false);
    expect(manualRes.errors['mov:0:primary']).toMatch(/200/);

    const catalogRes = validateMetconDraftFields(murphLike, undefined, { allowCatalogRepCounts: true });
    expect(catalogRes.ok).toBe(true);

    // Real Navy SEAL workout in repo with 300 Air Squats stays valid under catalog option
    const workoutWith300 = NAVY_SEAL_WORKOUTS.find(w =>
      w.movements.some(m => (m.repsNum ?? 0) > 200)
    );
    if (workoutWith300) {
      const converted = toNavySealMetconResultLog(workoutWith300, INITIAL_EXERCISE_VARIANTS);
      const check = validateEditorDraftApplicability(converted, undefined, {
        allowCatalogRepCounts: true
      });
      expect(check.ok).toBe(true);
    }
  });
});

describe('METCON-INPUT-VALIDATION-1 — MetconWorkspaceModal editor integration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('keeps "2.5" verbatim in EMOM rotations (never "25"), blocks apply, hides stale summary, and recovers when fixed', () => {
    const onApplyToRoutine = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => {}}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={makeBaseEmom({ targetRounds: 4 })}
        initialTab="edit"
        onApplyToRoutine={onApplyToRoutine}
      />
    );

    const roundsInput = screen.getByTestId('workspace-editor-emom-rounds') as HTMLInputElement;
    const applyBtn = screen.getByRole('button', { name: /Applica alla scheda/i });
    expect(applyBtn).toBeEnabled();
    expect(screen.getByTestId('workspace-editor-emom-summary')).toHaveTextContent('8 intervalli');

    // Retest bug #1: typing "2.5" must NEVER become "25"
    fireEvent.change(roundsInput, { target: { value: '2.5' } });
    fireEvent.blur(roundsInput);
    expect(roundsInput.value).toBe('2.5');
    expect(roundsInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByTestId('workspace-editor-emom-rounds-error')).toHaveTextContent(/senza decimali/i);
    expect(screen.queryByTestId('workspace-editor-emom-summary')).toBeNull();
    expect(screen.getByTestId('workspace-editor-emom-error')).toBeTruthy();
    expect(applyBtn).toBeDisabled();

    // Comma decimal also rejected verbatim
    fireEvent.change(roundsInput, { target: { value: '2,5' } });
    expect(roundsInput.value).toBe('2,5');
    expect(applyBtn).toBeDisabled();

    // Fix back to valid value -> summary updates and apply re-enables
    fireEvent.change(roundsInput, { target: { value: '5' } });
    expect(roundsInput.value).toBe('5');
    expect(roundsInput.getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryByTestId('workspace-editor-emom-rounds-error')).toBeNull();
    expect(screen.getByTestId('workspace-editor-emom-summary')).toHaveTextContent('10 intervalli');
    expect(applyBtn).toBeEnabled();

    fireEvent.click(applyBtn);
    expect(onApplyToRoutine).toHaveBeenCalledTimes(1);
    expect(onApplyToRoutine.mock.calls[0][1].targetRounds).toBe(5);
  });

  it('rejects "9999" in AMRAP duration without clamping to 120, and rejects "0" and "-1"', () => {
    const onApplyToRoutine = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => {}}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={makeBaseAmrap({ timeCapSec: 12 * 60 })}
        initialTab="edit"
        onApplyToRoutine={onApplyToRoutine}
      />
    );

    const durInput = screen.getByTestId('workspace-editor-duration-min') as HTMLInputElement;
    const applyBtn = screen.getByRole('button', { name: /Applica alla scheda/i });

    // Retest bug #3: "9999" must NOT clamp to 120
    fireEvent.change(durInput, { target: { value: '9999' } });
    fireEvent.blur(durInput);
    expect(durInput.value).toBe('9999');
    expect(durInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByTestId('workspace-editor-duration-error')).toHaveTextContent(/120/);
    expect(applyBtn).toBeDisabled();

    // Retest bug #2: "0" rejected explicitly
    fireEvent.change(durInput, { target: { value: '0' } });
    fireEvent.blur(durInput);
    expect(durInput.value).toBe('0');
    expect(screen.getByTestId('workspace-editor-duration-error')).toHaveTextContent(/almeno 1 min/i);
    expect(applyBtn).toBeDisabled();

    // Controlled test case "-1"
    fireEvent.change(durInput, { target: { value: '-1' } });
    expect(durInput.value).toBe('-1');
    expect(screen.getByTestId('workspace-editor-duration-error')).toHaveTextContent(/-1/);
    expect(applyBtn).toBeDisabled();

    // Max valid value 120 accepted
    fireEvent.change(durInput, { target: { value: '120' } });
    expect(screen.queryByTestId('workspace-editor-duration-error')).toBeNull();
    expect(applyBtn).toBeEnabled();

    // 121 rejected
    fireEvent.change(durInput, { target: { value: '121' } });
    expect(durInput.value).toBe('121');
    expect(applyBtn).toBeDisabled();

    // Restore valid 15 min and apply
    fireEvent.change(durInput, { target: { value: '15' } });
    expect(applyBtn).toBeEnabled();
    fireEvent.click(applyBtn);
    expect(onApplyToRoutine).toHaveBeenCalledTimes(1);
    expect(onApplyToRoutine.mock.calls[0][1].timeCapSec).toBe(15 * 60);
  });

  it('rejects "9999" and "0" in EMOM rotations without clamping summary to 50', () => {
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => {}}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={makeBaseEmom({ targetRounds: 3 })}
        initialTab="edit"
      />
    );

    const roundsInput = screen.getByTestId('workspace-editor-emom-rounds') as HTMLInputElement;
    const applyBtn = screen.getByRole('button', { name: /Applica alla scheda/i });

    // Retest bug #4: EMOM "9999" must NOT clamp to 50 in summary
    fireEvent.change(roundsInput, { target: { value: '9999' } });
    expect(roundsInput.value).toBe('9999');
    expect(screen.getByTestId('workspace-editor-emom-rounds-error')).toHaveTextContent(/50/);
    expect(screen.queryByTestId('workspace-editor-emom-summary')).toBeNull();
    expect(applyBtn).toBeDisabled();

    // "0" rejected with no stale summary showing
    fireEvent.change(roundsInput, { target: { value: '0' } });
    expect(roundsInput.value).toBe('0');
    expect(screen.getByTestId('workspace-editor-emom-rounds-error')).toHaveTextContent(/almeno 1/i);
    expect(screen.queryByTestId('workspace-editor-emom-summary')).toBeNull();
    expect(applyBtn).toBeDisabled();
  });

  it('allows "0" for optional For Time targetRounds and movement weightKg, rejects invalid movement numeric values', () => {
    const onApplyToRoutine = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => {}}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={makeBaseAmrap({
          type: 'for_time',
          timeCapSec: 900,
          targetRounds: 3,
          movements: [
            { name: 'Thruster', repsOrDist: '12 rip', prescriptionUnit: 'ripetizioni', repsNum: 12, weightKg: 40 }
          ]
        })}
        initialTab="edit"
        onApplyToRoutine={onApplyToRoutine}
      />
    );

    const targetRoundsInput = screen.getByTestId('workspace-editor-fortime-rounds') as HTMLInputElement;
    const applyBtn = screen.getByRole('button', { name: /Applica alla scheda/i });

    fireEvent.change(targetRoundsInput, { target: { value: '0' } });
    expect(targetRoundsInput.getAttribute('aria-invalid')).toBe('false');
    expect(applyBtn).toBeEnabled();

    const repsWrapper = screen.getByTestId('workspace-editor-mov-0-reps');
    const repsInput = within(repsWrapper).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(repsInput, { target: { value: '201' } });
    expect(repsInput.value).toBe('201');
    expect(screen.getByTestId('workspace-editor-mov-0-primary-error')).toHaveTextContent(/200/);
    expect(applyBtn).toBeDisabled();

    // Correct reps back to 10
    fireEvent.change(repsInput, { target: { value: '10' } });
    expect(screen.queryByTestId('workspace-editor-mov-0-primary-error')).toBeNull();
    expect(applyBtn).toBeEnabled();

    // Weight 0 allowed (maps to undefined)
    const weightInput = screen.getByLabelText('Carico movimento 1') as HTMLInputElement;
    fireEvent.change(weightInput, { target: { value: '0' } });
    expect(weightInput.getAttribute('aria-invalid')).toBe('false');
    expect(applyBtn).toBeEnabled();

    fireEvent.click(applyBtn);
    expect(onApplyToRoutine).toHaveBeenCalledTimes(1);
    const saved = onApplyToRoutine.mock.calls[0][1] as MetconConfig;
    expect(saved.targetRounds).toBeUndefined();
    expect(saved.movements[0].repsNum).toBe(10);
    expect(saved.movements[0].weightKg).toBeUndefined();
  });

  it('blocks apply on empty or whitespace-only movement name and preserves 200-char title verbatim', () => {
    const onApplyToRoutine = vi.fn();
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => {}}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={makeBaseAmrap()}
        initialTab="edit"
        onApplyToRoutine={onApplyToRoutine}
      />
    );

    const titleInput = screen.getByTestId('workspace-editor-title') as HTMLInputElement;
    const movNameInput = screen.getByTestId('workspace-editor-mov-0-name') as HTMLInputElement;
    const applyBtn = screen.getByRole('button', { name: /Applica alla scheda/i });

    // Retest bug #6: 200-char title MUST NOT be truncated silently
    const longTitle = 'M'.repeat(200);
    fireEvent.change(titleInput, { target: { value: longTitle } });
    expect(titleInput.value.length).toBe(200);
    expect(titleInput.value).toBe(longTitle);

    // Retest bug #5: empty and whitespace-only movement names block apply
    fireEvent.change(movNameInput, { target: { value: '' } });
    expect(movNameInput.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByTestId('workspace-editor-mov-0-name-error')).toBeTruthy();
    expect(applyBtn).toBeDisabled();

    fireEvent.change(movNameInput, { target: { value: '   ' } });
    expect(screen.getByTestId('workspace-editor-mov-0-name-error')).toBeTruthy();
    expect(applyBtn).toBeDisabled();

    // Fix movement name -> apply succeeds with full 200-char title preserved
    fireEvent.change(movNameInput, { target: { value: 'Burpees' } });
    expect(screen.queryByTestId('workspace-editor-mov-0-name-error')).toBeNull();
    expect(applyBtn).toBeEnabled();

    fireEvent.click(applyBtn);
    expect(onApplyToRoutine).toHaveBeenCalledTimes(1);
    expect(onApplyToRoutine.mock.calls[0][1].title).toBe(longTitle);
    expect(onApplyToRoutine.mock.calls[0][1].title.length).toBe(200);
  });

  it('reloads saved valid config cleanly and preserves legacy AMRAP without explicit timeCapSec', () => {
    let savedConfig: MetconConfig | undefined;
    const adapterRes = applyPlannedMetconToRoutine({
      routineId: 'routine-validation-1',
      draft: makeBaseAmrap({ title: 'Config Salvata Valida', timeCapSec: 18 * 60 }),
      draftOrigin: 'existing',
      hasStructuralManualEdits: true,
      callbacks: {
        applyMetconToRoutine: (_id, cfg) => {
          savedConfig = cfg;
        }
      }
    });
    expect(adapterRes.ok).toBe(true);
    expect(savedConfig?.timeCapSec).toBe(18 * 60);

    // Reload into workspace modal
    const reloadedLog: MetconResultLog = {
      title: savedConfig!.title,
      type: savedConfig!.type,
      timeCapSec: savedConfig!.timeCapSec,
      elapsedTimeSec: 0,
      roundsCompleted: 0,
      partialReps: 0,
      sensations: '',
      executionStatus: 'planned',
      movements: savedConfig!.movements
    };

    const { unmount } = renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => {}}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={reloadedLog}
        initialTab="edit"
      />
    );
    expect((screen.getByTestId('workspace-editor-duration-min') as HTMLInputElement).value).toBe('18');
    expect((screen.getByTestId('workspace-editor-title') as HTMLInputElement).value).toBe('Config Salvata Valida');
    unmount();

    // Legacy AMRAP without timeCapSec remains readable & valid
    const legacyAmrap: MetconResultLog = {
      title: 'Legacy AMRAP',
      type: 'amrap',
      elapsedTimeSec: 0,
      roundsCompleted: 0,
      partialReps: 0,
      sensations: '',
      movements: [{ name: 'Air Squat', repsOrDist: '15 rip' }]
    };
    renderWithProviders(
      <MetconWorkspaceModal
        isOpen={true}
        onClose={() => {}}
        contextMode="planned"
        routine={makeSampleRoutine()}
        existingMetcon={legacyAmrap}
        initialTab="edit"
      />
    );
    expect((screen.getByTestId('workspace-editor-title') as HTMLInputElement).value).toBe('Legacy AMRAP');
    expect(screen.getByRole('button', { name: /Applica alla scheda/i })).toBeEnabled();
  });
});

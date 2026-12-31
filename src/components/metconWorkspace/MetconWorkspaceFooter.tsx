import React, { useId } from 'react';
import { BookmarkPlus, Check, Play } from 'lucide-react';
import type { WorkoutRoutine } from '../../types/workout';
import type { MetconWorkspaceContextMode } from '../../utils/metconWorkspaceState';

export interface MetconWorkspaceFooterProps {
  contextMode: MetconWorkspaceContextMode;
  routines?: readonly WorkoutRoutine[];
  selectedRoutineId?: string;
  onChangeSelectedRoutineId?: (routineId: string) => void;
  canApply: boolean;
  canSaveToRoutine?: boolean;
  applyDisabledReason?: string | null;
  saveToRoutineDisabledReason?: string | null;
  appliedFeedback?: string | null;
  onStartStandaloneSession?: () => void;
  onSaveToSelectedRoutine?: () => void;
  onApplyPlanned?: () => void;
  onApplyExecuted?: () => void;
}

export const MetconWorkspaceFooter: React.FC<MetconWorkspaceFooterProps> = ({
  contextMode,
  routines = [],
  selectedRoutineId = '',
  onChangeSelectedRoutineId,
  canApply,
  canSaveToRoutine = canApply,
  applyDisabledReason = null,
  saveToRoutineDisabledReason = null,
  appliedFeedback = null,
  onStartStandaloneSession,
  onSaveToSelectedRoutine,
  onApplyPlanned,
  onApplyExecuted
}) => {
  const routineSelectId = useId();
  const activeRoutines = routines.filter(r => !r.isRestDay);
  const selectableRoutines = activeRoutines.length > 0 ? activeRoutines : routines;

  return (
    <footer className="shrink-0 border-t border-zinc-800/80 px-4 py-3 pb-safe space-y-2.5 bg-white/80 backdrop-blur-md">
      {appliedFeedback && (
        <div
          role="status"
          className="flex items-center gap-2 text-xs font-medium text-emerald-400"
        >
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{appliedFeedback}</span>
        </div>
      )}

      {contextMode === 'standalone' && (
        <div className="space-y-2">
          {selectableRoutines.length > 0 && onChangeSelectedRoutineId && (
            <div className="flex items-center gap-2">
              <label
                htmlFor={routineSelectId}
                className="sr-only"
              >
                Scheda di destinazione
              </label>
              <select
                id={routineSelectId}
                aria-label="Scheda di destinazione"
                value={selectedRoutineId}
                onChange={e => onChangeSelectedRoutineId(e.target.value)}
                className="flex-1 min-w-0 min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-3 text-xs text-white focus:outline-none focus:border-orange-500"
              >
                {selectableRoutines.map(routine => (
                  <option key={routine.id} value={routine.id}>
                    {routine.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!canSaveToRoutine || !selectedRoutineId}
                title={saveToRoutineDisabledReason ?? undefined}
                onClick={onSaveToSelectedRoutine}
                className="min-h-[44px] px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-45 disabled:pointer-events-none transition-colors"
              >
                <BookmarkPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Salva in scheda</span>
              </button>
            </div>
          )}

          {saveToRoutineDisabledReason && selectableRoutines.length > 0 && (
            <p className="text-[11px] text-amber-300 leading-snug">
              {saveToRoutineDisabledReason}
            </p>
          )}

          <button
            type="button"
            disabled={!canApply}
            title={applyDisabledReason ?? undefined}
            onClick={onStartStandaloneSession}
            className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 active:scale-[0.99] text-zinc-950 text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none transition-all"
          >
            <Play className="w-4 h-4 shrink-0 fill-current" aria-hidden="true" />
            <span>Avvia sessione</span>
          </button>
        </div>
      )}

      {contextMode === 'planned' && (
        <div className="space-y-1.5">
          {applyDisabledReason && (
            <p className="text-[11px] text-amber-300 leading-snug">
              {applyDisabledReason}
            </p>
          )}
          <button
            type="button"
            disabled={!canApply}
            onClick={onApplyPlanned}
            className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 active:scale-[0.99] text-zinc-950 text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none transition-all"
          >
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Applica alla scheda</span>
          </button>
        </div>
      )}

      {contextMode === 'executed' && (
        <div className="space-y-1.5">
          {applyDisabledReason && (
            <p className="text-[11px] text-amber-300 leading-snug">
              {applyDisabledReason}
            </p>
          )}
          <button
            type="button"
            disabled={!canApply}
            onClick={onApplyExecuted}
            className="w-full min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 active:scale-[0.99] text-zinc-950 text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none transition-all"
          >
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Applica alla sessione</span>
          </button>
        </div>
      )}
    </footer>
  );
};

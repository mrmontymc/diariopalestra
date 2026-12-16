import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ALL_CROSSFIT_WODS,
  NAVY_SEAL_WORKOUTS,
  NavySealWorkout,
  isBodyweightWod,
  toNavySealMetconConfig,
  toNavySealMetconResultLog
} from '../data/navySealWorkouts';
import { MetconResultLog } from '../types/workout';
import { useWorkout } from '../context/WorkoutContext';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import {
  X,
  Search,
  Shield,
  Flame,
  Clock,
  Play,
  SlidersHorizontal,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Award
} from 'lucide-react';

interface NavySealWodsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartSession?: () => void;
  onCustomize?: (metcon: MetconResultLog) => void;
}

type WodFilterTab =
  | 'all'
  | 'corpo_libero'
  | 'the_girls'
  | 'navy_seal'
  | 'cf_hero'
  | 'benchmark_chipper'
  | 'buds_test';

const BODYWEIGHT_WOD_COUNT = ALL_CROSSFIT_WODS.filter(isBodyweightWod).length;

const CATEGORY_TABS: { id: WodFilterTab; label: string }[] = [
  { id: 'all', label: `Tutti (${ALL_CROSSFIT_WODS.length})` },
  { id: 'corpo_libero', label: `Corpo libero (${BODYWEIGHT_WOD_COUNT})` },
  { id: 'the_girls', label: 'The Girls' },
  { id: 'navy_seal', label: `Navy SEAL (${NAVY_SEAL_WORKOUTS.length})` },
  { id: 'cf_hero', label: 'Hero CrossFit' },
  { id: 'benchmark_chipper', label: 'Benchmark & Chipper' },
  { id: 'buds_test', label: 'Test BUD/S' }
];

export const NavySealWodsModal: React.FC<NavySealWodsModalProps> = ({
  isOpen,
  onClose,
  onStartSession,
  onCustomize
}) => {
  const { routines, variants, applyMetconToRoutine, startMetconWorkout } = useWorkout();
  const titleId = useId();

  const [category, setCategory] = useState<WodFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedNotesId, setExpandedNotesId] = useState<string | null>(null);
  const [selectedRoutineId, setSelectedRoutineId] = useState<string>(
    () => routines.find(r => !r.isRestDay)?.id || routines[0]?.id || ''
  );
  const [assignedSuccess, setAssignedSuccess] = useState<string | null>(null);
  const assignTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearAssignTimer = () => {
    if (assignTimerRef.current) {
      clearTimeout(assignTimerRef.current);
      assignTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearAssignTimer();
      setAssignedSuccess(null);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      clearAssignTimer();
    };
  }, []);

  const effectiveSelectedRoutineId = routines.some(r => r.id === selectedRoutineId)
    ? selectedRoutineId
    : routines.find(r => !r.isRestDay)?.id || routines[0]?.id || '';

  const filteredWorkouts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return ALL_CROSSFIT_WODS.filter(wod => {
      if (category === 'corpo_libero' && !isBodyweightWod(wod)) return false;
      if (category === 'navy_seal' && !wod.id.startsWith('seal_')) return false;
      if (
        category !== 'all' &&
        category !== 'corpo_libero' &&
        category !== 'navy_seal' &&
        wod.category !== category
      ) {
        return false;
      }
      if (!q) return true;
      const inTitle = wod.name.toLowerCase().includes(q) || wod.honoree.toLowerCase().includes(q);
      const inSummary = wod.summary.toLowerCase().includes(q);
      const inMoves = wod.movements.some(m => m.name.toLowerCase().includes(q));
      return inTitle || inSummary || inMoves;
    });
  }, [category, searchQuery]);

  const handleStartWod = (wod: NavySealWorkout) => {
    const log = toNavySealMetconResultLog(wod, variants);
    const prefix = wod.id.startsWith('seal_') ? 'Navy SEAL' : 'CrossFit';
    startMetconWorkout(log, `${prefix} • ${wod.name}`);
    onClose();
    if (onStartSession) onStartSession();
  };

  const handleCustomizeWod = (wod: NavySealWorkout) => {
    if (!onCustomize) return;
    const log = toNavySealMetconResultLog(wod, variants);
    onCustomize(log);
  };

  const handleAssignToRoutine = (wod: NavySealWorkout) => {
    if (!effectiveSelectedRoutineId) return;
    const targetRoutine = routines.find(r => r.id === effectiveSelectedRoutineId);
    if (!targetRoutine) return;

    applyMetconToRoutine(effectiveSelectedRoutineId, toNavySealMetconConfig(wod, variants));
    clearAssignTimer();
    setAssignedSuccess(`"${wod.name}" salvato in ${targetRoutine.dayLabel} (${targetRoutine.title})`);
    assignTimerRef.current = setTimeout(() => {
      assignTimerRef.current = null;
      setAssignedSuccess(null);
    }, 3500);
  };

  const formatWodTypeLabel = (t: NavySealWorkout['type']) => {
    if (t === 'amrap') return 'AMRAP';
    if (t === 'emom') return 'EMOM';
    if (t === 'rounds_cap') return 'Giri Cap';
    return 'For Time';
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      role="dialog"
      ariaLabelledBy={titleId}
      size="lg"
      placement="bottom-sm-center"
      panelClassName="bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden sheet-panel-enter"
    >
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0"
        />

        {/* Header */}
        <div className="p-4 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/40 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                CrossFit Benchmark & Navy SEAL · {ALL_CROSSFIT_WODS.length} WOD
              </div>
              <h2 id={titleId} className="text-base font-bold text-white truncate">
                Catalogo Completo WOD CrossFit
              </h2>
            </div>
          </div>

          <ModalCloseButton onClick={onClose} ariaLabel="Chiudi" />
        </div>

        {/* Filter Bar + Assign Target Routine */}
        <div className="p-3 bg-zinc-900/70 border-b border-zinc-800/80 space-y-2.5 shrink-0">
          {/* Search Bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cerca Fran, Cindy, Murph, DT, Grace, Thruster..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onFocus={e => e.currentTarget.select()}
              className="w-full bg-zinc-950 border border-zinc-700/80 rounded-xl pl-9 pr-8 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-amber-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Category Tabs (wrapped cleanly so nothing hides off-screen) */}
          <div className="flex flex-wrap gap-1.5">
            {CATEGORY_TABS.map(tab => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                  category === tab.id
                    ? 'bg-amber-500 text-zinc-950 border-amber-400 shadow-sm'
                    : 'bg-zinc-800 text-zinc-300 border-zinc-700/70 hover:bg-zinc-750'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Assign Routine Target Picker */}
          {routines.length > 0 && (
            <div className="flex items-center gap-2 bg-zinc-950/80 p-2 rounded-xl border border-zinc-800">
              <Calendar className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span className="text-[10px] font-bold text-zinc-400 shrink-0">Salva in:</span>
              <select
                value={effectiveSelectedRoutineId}
                onChange={e => setSelectedRoutineId(e.target.value)}
                className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700/80 rounded-lg px-2 py-1 text-[11px] text-white truncate"
              >
                {routines.map(r => (
                  <option key={r.id} value={r.id}>
                    {r.dayLabel} • {r.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          {assignedSuccess && (
            <div className="p-2 bg-emerald-500/15 border border-emerald-500/40 rounded-xl flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <Check className="w-4 h-4 text-emerald-400 stroke-[3] shrink-0" />
              <span className="truncate">{assignedSuccess}</span>
            </div>
          )}
        </div>

        {/* Scrollable WOD List */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
          {filteredWorkouts.length === 0 ? (
            <div className="text-center py-10 text-xs text-zinc-500">
              Nessun WOD trovato con questi filtri.
            </div>
          ) : (
            filteredWorkouts.map(wod => {
              const isExpanded = expandedNotesId === wod.id;
              return (
                <div
                  key={wod.id}
                  className="bg-zinc-900 border border-zinc-800 hover:border-amber-500/40 rounded-2xl p-3.5 space-y-2.5 shadow-lg transition-all"
                >
                  {/* WOD Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-amber-400/95 mb-0.5 flex items-center gap-1.5 flex-wrap">
                        <span className="font-black uppercase tracking-wider">{formatWodTypeLabel(wod.type)}</span>
                        <span className="text-zinc-600">·</span>
                        <span className="inline-flex items-center gap-1 font-mono text-zinc-300">
                          <Clock className="w-3 h-3 text-amber-400" />
                          {wod.durationMin}'{wod.targetRounds && wod.targetRounds > 1 ? ` · ${wod.targetRounds} Giri` : ''}
                        </span>
                        <span className="text-zinc-600">·</span>
                        <span
                          className={`font-bold ${
                            wod.difficulty === 'Elite'
                              ? 'text-rose-400'
                              : wod.difficulty === 'RX'
                              ? 'text-orange-400'
                              : 'text-emerald-400'
                          }`}
                        >
                          {wod.difficulty}
                        </span>
                      </div>

                      <h3 className="text-base font-black text-white flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-amber-400 shrink-0" />
                        <span className="truncate">{wod.name}</span>
                      </h3>
                      <p className="text-[11px] font-medium text-zinc-400">
                        {wod.honoree}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-zinc-300 leading-snug">
                    {wod.summary}
                  </p>

                  {/* Movements */}
                  <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-2.5 space-y-1">
                    {wod.movements.map((mov, mIdx) => (
                      <div key={mIdx} className="flex items-center justify-between text-xs py-0.5 border-b border-zinc-800/60 last:border-b-0">
                        <span className="text-zinc-200 font-medium truncate pr-2">
                          {mIdx + 1}. {mov.name}
                        </span>
                        <span className="font-mono font-bold text-amber-400 text-[11px] shrink-0">
                          {mov.repsOrDist}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* RX & Scaled Toggle */}
                  <button
                    type="button"
                    onClick={() => setExpandedNotesId(isExpanded ? null : wod.id)}
                    className="w-full py-1 px-2 rounded-lg bg-zinc-950/60 hover:bg-zinc-800 text-[11px] font-semibold text-zinc-400 flex items-center justify-between transition-colors"
                  >
                    <span>Note RX, Versione Scaled & Strategia</span>
                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>

                  {isExpanded && (
                    <div className="p-2.5 bg-zinc-950/90 border border-zinc-800 rounded-xl space-y-1.5 text-[11px] text-zinc-300">
                      <div>
                        <strong className="text-amber-400">RX Originale:</strong> {wod.rxNote}
                      </div>
                      <div>
                        <strong className="text-emerald-400">Scaled / Palestra:</strong> {wod.scaledNote}
                      </div>
                      <div>
                        <strong className="text-cyan-400">Strategia:</strong> {wod.instructions}
                      </div>
                    </div>
                  )}

                  {/* Actions Row */}
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => handleStartWod(wod)}
                      className="flex-1 min-h-[44px] py-2 px-3 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-zinc-950 font-black text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-md shadow-amber-500/20 active:scale-98 transition-all"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Avvia WOD</span>
                    </button>

                    {onCustomize && (
                      <button
                        type="button"
                        onClick={() => handleCustomizeWod(wod)}
                        className="min-h-[44px] py-2 px-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors"
                        title="Personalizza movimenti o carichi"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-orange-400" />
                        <span>Modifica</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleAssignToRoutine(wod)}
                      className="min-h-[44px] py-2 px-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 rounded-xl text-xs font-bold flex items-center gap-1 transition-colors"
                      title="Assegna alla scheda selezionata"
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>In Scheda</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
    </ModalShell>
  );
};

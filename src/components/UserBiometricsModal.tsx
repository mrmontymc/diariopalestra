import React from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useHeartRate } from '../context/HeartRateContext';
import { WorkoutCalorieEstimate, calculateBmrPerMin } from '../utils/calorieCalculator';
import { EditableNumberInput } from './EditableNumberInput';
import { X, Flame, Heart, User, Activity, Dumbbell, Bluetooth } from 'lucide-react';

interface UserBiometricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  calorieEstimate?: WorkoutCalorieEstimate;
  onOpenHeartRateModal?: () => void;
}

export const UserBiometricsModal: React.FC<UserBiometricsModalProps> = ({
  isOpen,
  onClose,
  calorieEstimate,
  onOpenHeartRateModal
}) => {
  const { userProfile, updateUserProfile } = useWorkout();
  const { isConnected: isHrConnected, deviceName, currentBpm, avgBpm } = useHeartRate();

  if (!isOpen) return null;

  const dailyBmrKcal = Math.round(calculateBmrPerMin(userProfile) * 1440);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Drag Handle on Mobile */}
        <div className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0" />

        {/* Header */}
        <div className="px-5 pt-3.5 pb-3 border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              {calorieEstimate ? <Flame className="w-4 h-4 fill-current" /> : <User className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">
                {calorieEstimate ? 'Stima Consumo Calorico' : 'Profilo Atleta & Kcal'}
              </h2>
              <p className="text-[11px] text-zinc-400 truncate">
                {calorieEstimate
                  ? 'Calibrata su profilo, corpo libero, esercizi e fascia FC'
                  : 'Parametri usati per calorie e carichi a corpo libero'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white flex items-center justify-center shrink-0 transition-colors"
            aria-label="Chiudi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Active Workout Calorie Breakdown (when open inside a session) */}
          {calorieEstimate && (
            <div className="space-y-3">
              <div className="bg-zinc-950/75 border border-zinc-800/90 rounded-2xl p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="text-xs text-zinc-400">Consumo stimato seduta</div>
                    <div className="text-3xl font-bold font-mono tabular-nums text-amber-400 mt-0.5">
                      ~{calorieEstimate.totalKcal} <span className="text-sm font-semibold text-zinc-400">kcal</span>
                    </div>
                  </div>
                  <div className="text-right text-[11px] text-zinc-400 leading-tight">
                    <div className="font-semibold text-zinc-200">
                      {calorieEstimate.source === 'heart_rate'
                        ? 'Fascia Cardio FC'
                        : calorieEstimate.source === 'hybrid'
                        ? 'Fascia FC + Esercizi'
                        : 'Esercizi & Profilo'}
                    </div>
                    {calorieEstimate.avgBpmUsed ? (
                      <div className="font-mono text-rose-400 tabular-nums mt-0.5">
                        Ø {calorieEstimate.avgBpmUsed} BPM
                      </div>
                    ) : (
                      <div className="text-zinc-500 mt-0.5">MET · BMR</div>
                    )}
                  </div>
                </div>

                {/* Clean hairline breakdown */}
                <div className="pt-2.5 border-t border-zinc-800/80 divide-y divide-zinc-800/60 text-xs">
                  <div className="py-1.5 flex items-center justify-between gap-2">
                    <span className="text-zinc-400 flex items-center gap-1.5">
                      <Dumbbell className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Pesi & Esercizi ({calorieEstimate.completedSetsCount} serie)</span>
                    </span>
                    <span className="font-mono font-semibold text-zinc-100 tabular-nums">
                      {calorieEstimate.strengthKcal} kcal
                    </span>
                  </div>

                  {calorieEstimate.metconKcal > 0 && (
                    <div className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-zinc-400 flex items-center gap-1.5">
                        <Flame className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                        <span>Metcon / WOD</span>
                      </span>
                      <span className="font-mono font-semibold text-zinc-100 tabular-nums">
                        {calorieEstimate.metconKcal} kcal
                      </span>
                    </div>
                  )}

                  {calorieEstimate.cardioKcal > 0 && (
                    <div className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-zinc-400 flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span>Cardio</span>
                      </span>
                      <span className="font-mono font-semibold text-zinc-100 tabular-nums">
                        {calorieEstimate.cardioKcal} kcal
                      </span>
                    </div>
                  )}

                  {calorieEstimate.hrMonitoredSec > 0 && (
                    <div className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-rose-300 flex items-center gap-1.5">
                        <Heart className="w-3.5 h-3.5 text-rose-400 fill-current shrink-0" />
                        <span>
                          Rilevazione FC ({Math.max(1, Math.round(calorieEstimate.hrMonitoredSec / 60))} min)
                        </span>
                      </span>
                      <span className="font-mono font-semibold text-rose-300 tabular-nums">
                        {calorieEstimate.hrMeasuredKcal} kcal
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Optional Heart Rate Strap Status */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-zinc-950/60 border border-zinc-800/80">
                <div className="flex items-center gap-2 min-w-0">
                  <Bluetooth className={`w-4 h-4 shrink-0 ${isHrConnected ? 'text-rose-400' : 'text-zinc-500'}`} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-200 truncate">
                      {isHrConnected ? deviceName || 'Fascia Cardio BLE' : 'Fascia Cardio non collegata'}
                    </div>
                    <div className="text-[11px] text-zinc-500 truncate tabular-nums">
                      {isHrConnected
                        ? `Live ${currentBpm ?? '--'} BPM · Media ${avgBpm || '--'} BPM`
                        : 'Collegala per calcolo fisiologico Keytel in tempo reale'}
                    </div>
                  </div>
                </div>
                {onOpenHeartRateModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenHeartRateModal();
                    }}
                    className="h-9 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-rose-300 border border-zinc-700/80 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {isHrConnected ? 'Gestisci' : 'Connetti'}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* User Biometric Profile Form */}
          <div className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold text-zinc-300">
                Dati dell'utente
              </span>
              <span className="text-[11px] text-zinc-500 tabular-nums">
                BMR ~{dailyBmrKcal} kcal/die
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {/* Biological Sex */}
              <div className="col-span-2">
                <label className="block text-[11px] font-medium text-zinc-400 mb-1.5">
                  Sesso
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-zinc-950/80 p-1 rounded-xl border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => updateUserProfile({ gender: 'uomo' })}
                    className={`h-9 rounded-lg text-xs font-semibold transition-all ${
                      userProfile.gender === 'uomo'
                        ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Uomo
                  </button>
                  <button
                    type="button"
                    onClick={() => updateUserProfile({ gender: 'donna' })}
                    className={`h-9 rounded-lg text-xs font-semibold transition-all ${
                      userProfile.gender === 'donna'
                        ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Donna
                  </button>
                </div>
              </div>

              {/* Weight */}
              <div>
                <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Peso corporeo (kg)
                </label>
                <EditableNumberInput
                  min={35}
                  max={220}
                  allowDecimal={true}
                  fallbackValue={75}
                  value={userProfile.weightKg}
                  onChange={val => updateUserProfile({ weightKg: val })}
                  ariaLabel="Peso corporeo in kg"
                  className="w-full h-10 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 text-sm font-mono font-bold text-white text-center focus:outline-none"
                />
              </div>

              {/* Height */}
              <div>
                <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Altezza (cm)
                </label>
                <EditableNumberInput
                  min={120}
                  max={230}
                  fallbackValue={175}
                  value={userProfile.heightCm}
                  onChange={val => updateUserProfile({ heightCm: val })}
                  ariaLabel="Altezza in cm"
                  className="w-full h-10 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 text-sm font-mono font-bold text-white text-center focus:outline-none"
                />
              </div>

              {/* Age */}
              <div className="col-span-2">
                <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Età (anni)
                </label>
                <EditableNumberInput
                  min={14}
                  max={99}
                  fallbackValue={30}
                  value={userProfile.age}
                  onChange={val => updateUserProfile({ age: val })}
                  ariaLabel="Età in anni"
                  className="w-full h-10 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 text-sm font-mono font-bold text-white text-center focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-800/80 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider transition-all"
          >
            Salva e Chiudi
          </button>
        </div>
      </div>
    </div>
  );
};

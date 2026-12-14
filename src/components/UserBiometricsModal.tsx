import React, { useEffect, useId, useRef, useState } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useHeartRate } from '../context/HeartRateContext';
import { CardioUserProfile } from '../types/workout';
import { WorkoutCalorieEstimate, calculateBmrPerMin } from '../utils/calorieCalculator';
import { clampNumericValue } from '../utils/numericInputRules';
import { EditableNumberInput } from './EditableNumberInput';
import { BottomSheet } from './ui/BottomSheet';
import { Flame, Heart, User, Activity, Dumbbell, Bluetooth } from 'lucide-react';

interface UserBiometricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  calorieEstimate?: WorkoutCalorieEstimate;
  onOpenHeartRateModal?: () => void;
}

const BIOMETRIC_RULES = {
  weightKg: { min: 35, max: 220, allowDecimal: true, fallback: 75 },
  heightCm: { min: 120, max: 230, allowDecimal: false, fallback: 175 },
  age: { min: 14, max: 99, allowDecimal: false, fallback: 30 }
} as const;

function normalizeBiometricValue(
  value: number,
  rule: { min: number; max: number; allowDecimal: boolean; fallback: number }
): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return rule.fallback;
  }
  return clampNumericValue(value, rule);
}

export const UserBiometricsModal: React.FC<UserBiometricsModalProps> = ({
  isOpen,
  onClose,
  calorieEstimate,
  onOpenHeartRateModal
}) => {
  const { userProfile, updateUserProfile } = useWorkout();
  const { isConnected: isHrConnected, deviceName, currentBpm, avgBpm } = useHeartRate();
  const fieldIdPrefix = useId();

  const [draftProfile, setDraftProfile] = useState<CardioUserProfile>(() => ({ ...userProfile }));
  const draftProfileRef = useRef<CardioUserProfile>({ ...userProfile });
  const [draftSessionKey, setDraftSessionKey] = useState(0);
  const wasOpenRef = useRef(isOpen);

  const updateDraft = (patch: Partial<CardioUserProfile>) => {
    const next = { ...draftProfileRef.current, ...patch };
    draftProfileRef.current = next;
    setDraftProfile(next);
  };

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      const fresh = { ...userProfile };
      draftProfileRef.current = fresh;
      setDraftProfile(fresh);
      setDraftSessionKey(prev => prev + 1);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, userProfile]);

  const handleCancel = () => {
    onClose();
  };

  const handleSave = () => {
    const latest = draftProfileRef.current;
    const validatedProfile: CardioUserProfile = {
      gender: latest.gender === 'donna' ? 'donna' : 'uomo',
      weightKg: normalizeBiometricValue(latest.weightKg, BIOMETRIC_RULES.weightKg),
      heightCm: normalizeBiometricValue(latest.heightCm, BIOMETRIC_RULES.heightCm),
      age: normalizeBiometricValue(latest.age, BIOMETRIC_RULES.age)
    };
    updateUserProfile(validatedProfile);
    onClose();
  };

  const dailyBmrKcal = Math.round(calculateBmrPerMin(draftProfile) * 1440);

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={handleCancel}
      size="md"
      title={calorieEstimate ? 'Stima Consumo Calorico' : 'Profilo Atleta & Kcal'}
      subtitle={
        calorieEstimate
          ? 'Calibrata su profilo, corpo libero, esercizi e fascia FC'
          : 'Parametri usati per calorie e carichi a corpo libero'
      }
      icon={
        <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
          {calorieEstimate ? <Flame className="w-4 h-4 fill-current" /> : <User className="w-4 h-4" />}
        </div>
      }
      footer={
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleCancel}
            className="min-h-[44px] h-11 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold text-xs transition-colors"
          >
            Annulla
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="min-h-[44px] h-11 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider transition-all"
          >
            Salva
          </button>
        </div>
      }
    >
      <div className="space-y-5">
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
                      handleCancel();
                      onOpenHeartRateModal();
                    }}
                    className="min-h-[44px] h-11 px-3.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-rose-300 border border-zinc-700/80 whitespace-nowrap shrink-0 transition-colors"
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
                <span
                  id={`${fieldIdPrefix}-gender-label`}
                  className="block text-[11px] font-medium text-zinc-400 mb-1.5"
                >
                  Sesso
                </span>
                <div
                  role="group"
                  aria-labelledby={`${fieldIdPrefix}-gender-label`}
                  className="grid grid-cols-2 gap-1.5 bg-zinc-950/80 p-1 rounded-xl border border-zinc-800"
                >
                  <button
                    type="button"
                    aria-pressed={draftProfile.gender === 'uomo'}
                    onClick={() => updateDraft({ gender: 'uomo' })}
                    className={`min-h-[44px] h-11 rounded-lg text-xs font-semibold transition-all ${
                      draftProfile.gender === 'uomo'
                        ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Uomo
                  </button>
                  <button
                    type="button"
                    aria-pressed={draftProfile.gender === 'donna'}
                    onClick={() => updateDraft({ gender: 'donna' })}
                    className={`min-h-[44px] h-11 rounded-lg text-xs font-semibold transition-all ${
                      draftProfile.gender === 'donna'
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
                <span className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Peso corporeo (kg)
                </span>
                <EditableNumberInput
                  key={`weight-${draftSessionKey}`}
                  min={BIOMETRIC_RULES.weightKg.min}
                  max={BIOMETRIC_RULES.weightKg.max}
                  allowDecimal={BIOMETRIC_RULES.weightKg.allowDecimal}
                  fallbackValue={BIOMETRIC_RULES.weightKg.fallback}
                  value={draftProfile.weightKg}
                  onChange={val => updateDraft({ weightKg: val })}
                  ariaLabel="Peso corporeo in kg"
                  className="w-full min-h-[44px] h-11 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 text-sm font-mono font-bold text-white text-center focus:outline-none"
                />
              </div>

              {/* Height */}
              <div>
                <span className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Altezza (cm)
                </span>
                <EditableNumberInput
                  key={`height-${draftSessionKey}`}
                  min={BIOMETRIC_RULES.heightCm.min}
                  max={BIOMETRIC_RULES.heightCm.max}
                  allowDecimal={BIOMETRIC_RULES.heightCm.allowDecimal}
                  fallbackValue={BIOMETRIC_RULES.heightCm.fallback}
                  value={draftProfile.heightCm}
                  onChange={val => updateDraft({ heightCm: val })}
                  ariaLabel="Altezza in cm"
                  className="w-full min-h-[44px] h-11 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 text-sm font-mono font-bold text-white text-center focus:outline-none"
                />
              </div>

              {/* Age */}
              <div className="col-span-2">
                <span className="block text-[11px] font-medium text-zinc-400 mb-1">
                  Età (anni)
                </span>
                <EditableNumberInput
                  key={`age-${draftSessionKey}`}
                  min={BIOMETRIC_RULES.age.min}
                  max={BIOMETRIC_RULES.age.max}
                  allowDecimal={BIOMETRIC_RULES.age.allowDecimal}
                  fallbackValue={BIOMETRIC_RULES.age.fallback}
                  value={draftProfile.age}
                  onChange={val => updateDraft({ age: val })}
                  ariaLabel="Età in anni"
                  className="w-full min-h-[44px] h-11 bg-zinc-950 border border-zinc-800 focus:border-emerald-500 rounded-xl px-3 text-sm font-mono font-bold text-white text-center focus:outline-none"
                />
              </div>
            </div>
          </div>
      </div>
    </BottomSheet>
  );
};

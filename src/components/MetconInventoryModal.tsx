import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Compass,
  PackageCheck,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useWorkout } from '../context/WorkoutContext';
import { useToast } from '../context/ToastContext';
import type {
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconUserInventory,
} from '../types/workout';
import {
  METCON_INVENTORY_PRESETS,
  normalizeMetconUserInventory,
  type OfficialMetconInventoryPresetId,
} from '../utils/metconInventory';
import {
  METCON_ENVIRONMENT_LABELS,
  METCON_ENVIRONMENT_SECTION_LABEL_IT,
  METCON_EQUIPMENT_GROUPS,
  METCON_EQUIPMENT_LABELS,
} from '../utils/metconInventoryLabels';
import { BottomSheet } from './ui/BottomSheet';
import { ConfirmDialog } from './ui/ConfirmDialog';

export interface MetconInventoryModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface InventoryDraftState {
  selectedPresetId: OfficialMetconInventoryPresetId | null;
  equipment: MetconEquipmentToken[];
  environment: MetconEnvironmentRequirement[];
  isCustomized: boolean;
  hasEdited: boolean;
}

function setsHaveSameElements<T>(a: readonly T[], b: readonly T[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== setB.size) return false;
  for (const item of setA) {
    if (!setB.has(item)) return false;
  }
  return true;
}

function matchesPreset(
  presetId: OfficialMetconInventoryPresetId,
  equipment: readonly MetconEquipmentToken[],
  environment: readonly MetconEnvironmentRequirement[]
): boolean {
  const preset = METCON_INVENTORY_PRESETS.find(p => p.id === presetId);
  if (!preset) return false;
  return (
    setsHaveSameElements(preset.equipment, equipment) &&
    setsHaveSameElements(preset.environment, environment)
  );
}

function hasStructuralAnomaly(inventory: MetconUserInventory | undefined | null): boolean {
  if (
    !inventory ||
    (inventory.availabilityState !== 'unspecified' &&
      inventory.availabilityState !== 'specified')
  ) {
    return true;
  }
  const normalized = normalizeMetconUserInventory(inventory);
  return (
    normalized.hadInvalidFields ||
    normalized.invalidEquipmentTokens.length > 0 ||
    normalized.invalidEnvironmentTokens.length > 0
  );
}

function createInitialDraft(inventory: MetconUserInventory | undefined | null): InventoryDraftState {
  if (
    !inventory ||
    (inventory.availabilityState !== 'unspecified' &&
      inventory.availabilityState !== 'specified')
  ) {
    return {
      selectedPresetId: null,
      equipment: [],
      environment: [],
      isCustomized: true,
      hasEdited: false,
    };
  }

  const normalized = normalizeMetconUserInventory(inventory);
  const resolved = normalized.inventory;

  if (resolved.availabilityState === 'unspecified') {
    return {
      selectedPresetId: null,
      equipment: [],
      environment: [],
      isCustomized: false,
      hasEdited: false,
    };
  }

  const officialPresetId =
    resolved.presetId && resolved.presetId !== 'custom' ? resolved.presetId : null;

  return {
    selectedPresetId: officialPresetId,
    equipment: [...(resolved.availableEquipment ?? [])],
    environment: [...(resolved.availableEnvironment ?? [])],
    isCustomized: resolved.isCustomized || officialPresetId === null,
    hasEdited: false,
  };
}

export const MetconInventoryModal: React.FC<MetconInventoryModalProps> = ({
  isOpen,
  onClose,
}) => {
  const {
    metconInventory,
    setMetconInventoryPreset,
    updateMetconInventoryCustomization,
    resetMetconInventory,
  } = useWorkout();
  const { showToast } = useToast();

  const headingPrefix = useId();
  const wasOpenRef = useRef(false);

  const [draft, setDraft] = useState<InventoryDraftState>(() =>
    createInitialDraft(metconInventory)
  );
  const [persistenceError, setPersistenceError] = useState<string | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const contextHasAnomaly = useMemo(
    () => hasStructuralAnomaly(metconInventory),
    [metconInventory]
  );

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setDraft(createInitialDraft(metconInventory));
      setPersistenceError(null);
      setShowResetConfirm(false);
    }
    if (!isOpen && wasOpenRef.current) {
      setShowResetConfirm(false);
      setPersistenceError(null);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, metconInventory]);

  const handleSelectPreset = (presetId: OfficialMetconInventoryPresetId) => {
    const preset = METCON_INVENTORY_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    setPersistenceError(null);
    setDraft({
      selectedPresetId: preset.id,
      equipment: [...preset.equipment],
      environment: [...preset.environment],
      isCustomized: false,
      hasEdited: true,
    });
  };

  const handleToggleEquipment = (token: MetconEquipmentToken) => {
    setPersistenceError(null);
    setDraft(prev => {
      const exists = prev.equipment.includes(token);
      const nextEquipment = exists
        ? prev.equipment.filter(item => item !== token)
        : [...prev.equipment, token];
      const matchesSelected =
        prev.selectedPresetId !== null &&
        matchesPreset(prev.selectedPresetId, nextEquipment, prev.environment);
      return {
        ...prev,
        equipment: nextEquipment,
        isCustomized: prev.selectedPresetId === null ? true : !matchesSelected,
        hasEdited: true,
      };
    });
  };

  const handleToggleEnvironment = (token: MetconEnvironmentRequirement) => {
    setPersistenceError(null);
    setDraft(prev => {
      const exists = prev.environment.includes(token);
      const nextEnvironment = exists
        ? prev.environment.filter(item => item !== token)
        : [...prev.environment, token];
      const matchesSelected =
        prev.selectedPresetId !== null &&
        matchesPreset(prev.selectedPresetId, prev.equipment, nextEnvironment);
      return {
        ...prev,
        environment: nextEnvironment,
        isCustomized: prev.selectedPresetId === null ? true : !matchesSelected,
        hasEdited: true,
      };
    });
  };

  const handleCancel = () => {
    setShowResetConfirm(false);
    setPersistenceError(null);
    onClose();
  };

  const handleSave = () => {
    setPersistenceError(null);

    if (!draft.isCustomized && draft.selectedPresetId !== null) {
      const res = setMetconInventoryPreset(draft.selectedPresetId);
      if (!res.ok) {
        setPersistenceError(res.error.message);
        return;
      }
      const preset = METCON_INVENTORY_PRESETS.find(p => p.id === draft.selectedPresetId);
      showToast({
        tone: 'success',
        title: 'Inventario METCON aggiornato',
        message: preset ? `Profilo attivo: ${preset.labelIt}.` : 'Inventario salvato.',
      });
      onClose();
      return;
    }

    const baseNorm = normalizeMetconUserInventory(metconInventory).inventory;
    const isBaseSpecified =
      !contextHasAnomaly && baseNorm.availabilityState === 'specified';

    let res;
    if (!isBaseSpecified) {
      res = updateMetconInventoryCustomization({
        availableEquipment: [...draft.equipment],
        availableEnvironment: [...draft.environment],
      });
    } else {
      const eqChanged = !setsHaveSameElements(
        baseNorm.availableEquipment ?? [],
        draft.equipment
      );
      const envChanged = !setsHaveSameElements(
        baseNorm.availableEnvironment ?? [],
        draft.environment
      );
      const patch: {
        availableEquipment?: MetconEquipmentToken[];
        availableEnvironment?: MetconEnvironmentRequirement[];
      } = {};
      if (eqChanged) {
        patch.availableEquipment = [...draft.equipment];
      }
      if (envChanged) {
        patch.availableEnvironment = [...draft.environment];
      }
      if (!eqChanged && !envChanged) {
        patch.availableEquipment = [...draft.equipment];
        patch.availableEnvironment = [...draft.environment];
      }
      res = updateMetconInventoryCustomization(patch);
    }

    if (!res.ok) {
      setPersistenceError(res.error.message);
      return;
    }

    showToast({
      tone: 'success',
      title: 'Inventario METCON aggiornato',
      message: 'Disponibilità attrezzatura e ambiente salvata.',
    });
    onClose();
  };

  const handleConfirmReset = () => {
    setPersistenceError(null);
    const res = resetMetconInventory();
    setShowResetConfirm(false);

    if (!res.ok) {
      setPersistenceError(res.error.message);
      return;
    }

    showToast({
      tone: 'info',
      title: 'Inventario ripristinato',
      message: 'L’inventario METCON è tornato allo stato non configurato.',
    });
    onClose();
  };

  const activePresetMeta =
    !draft.isCustomized && draft.selectedPresetId
      ? METCON_INVENTORY_PRESETS.find(p => p.id === draft.selectedPresetId) ?? null
      : null;

  const isDraftUnspecifiedUnedited =
    !contextHasAnomaly &&
    metconInventory?.availabilityState === 'unspecified' &&
    !draft.hasEdited &&
    !draft.isCustomized &&
    draft.selectedPresetId === null;

  const draftStatusLabel = isDraftUnspecifiedUnedited
    ? 'Non configurato (bozza vuota)'
    : activePresetMeta
    ? activePresetMeta.labelIt
    : 'Personalizzato';

  const canReset =
    contextHasAnomaly || metconInventory?.availabilityState === 'specified';

  return (
    <>
      <ConfirmDialog
        isOpen={isOpen && showResetConfirm}
        variant="warning"
        title="Ripristinare inventario non configurato?"
        description="L’inventario tornerà nello stato iniziale non configurato e il generatore automatico richiederà una nuova configurazione. Storico, schede e record personali non verranno modificati."
        confirmLabel="Ripristina"
        cancelLabel="Annulla"
        onCancel={() => setShowResetConfirm(false)}
        onConfirm={handleConfirmReset}
      />

      <BottomSheet
        isOpen={isOpen}
        onClose={handleCancel}
        size="lg"
        title="Inventario METCON"
        subtitle="Dichiara attrezzatura e ambiente disponibili per i circuiti"
        icon={
          <div className="w-9 h-9 rounded-xl bg-orange-500/15 text-orange-400 flex items-center justify-center">
            <SlidersHorizontal className="w-4 h-4" />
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
              className="min-h-[44px] h-11 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider transition-colors"
            >
              Salva inventario
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Context anomaly warning (without silent coercion) */}
          {contextHasAnomaly && (
            <div
              role="alert"
              className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-2.5 text-xs text-amber-200"
            >
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-amber-300">
                  Dati inventario non validi o incompleti
                </div>
                <p className="text-[11px] leading-relaxed text-amber-100/90">
                  La configurazione attuale presenta anomalie. Seleziona un preset o imposta manualmente le opzioni e premi Salva inventario, oppure ripristina lo stato non configurato.
                </p>
              </div>
            </div>
          )}

          {/* Persistence failure alert */}
          {persistenceError && (
            <div
              role="alert"
              className="p-3 rounded-2xl bg-red-500/15 border border-red-500/40 flex items-start gap-2.5 text-xs text-red-200"
            >
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold text-red-300">Salvataggio non riuscito</div>
                <p className="text-[11px] leading-relaxed">{persistenceError}</p>
              </div>
            </div>
          )}

          {/* Current Draft Summary */}
          <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-zinc-900 border border-zinc-800 text-orange-400 flex items-center justify-center shrink-0">
                <PackageCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Bozza corrente
                </div>
                <div
                  data-testid="inventory-draft-status"
                  className="text-xs font-bold text-white truncate"
                >
                  {draftStatusLabel}
                </div>
              </div>
            </div>
            <div className="text-right shrink-0 tabular-nums">
              <div className="text-[11px] font-semibold text-zinc-300">
                {draft.equipment.length}/{METCON_EQUIPMENT_LABELS.length} attrezzi
              </div>
              <div className="text-[10px] text-zinc-500">
                {draft.environment.length}/{METCON_ENVIRONMENT_LABELS.length} ambienti
              </div>
            </div>
          </div>

          {/* Presets */}
          <section aria-labelledby={`${headingPrefix}-presets`} className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3
                id={`${headingPrefix}-presets`}
                className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-orange-400" />
                <span>Preset rapidi</span>
              </h3>
              {draft.isCustomized && (
                <span className="px-2 py-0.5 rounded-md bg-orange-500/15 border border-orange-500/35 text-[10px] font-bold text-orange-300">
                  Personalizzato
                </span>
              )}
            </div>

            <div
              role="group"
              aria-labelledby={`${headingPrefix}-presets`}
              className="space-y-2"
            >
              {METCON_INVENTORY_PRESETS.map(preset => {
                const isActive =
                  !draft.isCustomized && draft.selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => handleSelectPreset(preset.id)}
                    className={`w-full min-h-[44px] p-3 rounded-2xl border text-left transition-all flex items-start justify-between gap-3 ${
                      isActive
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                        : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">
                        {preset.labelIt}
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                        {preset.descriptionIt}
                      </p>
                    </div>
                    {isActive && (
                      <span
                        aria-hidden="true"
                        className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0 mt-0.5"
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Equipment Checklist */}
          <section aria-labelledby={`${headingPrefix}-equipment`} className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h3
                id={`${headingPrefix}-equipment`}
                className="text-xs font-semibold uppercase tracking-wider text-zinc-400"
              >
                Attrezzatura disponibile
              </h3>
              <span className="text-[11px] text-zinc-500 tabular-nums">
                {draft.equipment.length} selezionati
              </span>
            </div>

            <div className="space-y-3.5">
              {METCON_EQUIPMENT_GROUPS.map(group => (
                <div key={group.id} className="space-y-2">
                  <div className="text-[11px] font-bold text-zinc-300">
                    {group.labelIt}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map(item => {
                      const isChecked = draft.equipment.includes(item.token);
                      return (
                        <button
                          key={item.token}
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          onClick={() => handleToggleEquipment(item.token)}
                          className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${
                            isChecked
                              ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                              : 'bg-zinc-950/75 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                          }`}
                        >
                          <span className="text-xs font-semibold leading-tight break-words min-w-0">
                            {item.labelIt}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                              isChecked
                                ? 'bg-emerald-500 border-emerald-400 text-zinc-950'
                                : 'bg-zinc-900 border-zinc-700 text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Environment Requirements Checklist */}
          <section aria-labelledby={`${headingPrefix}-environment`} className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-2">
              <h3
                id={`${headingPrefix}-environment`}
                className="text-xs font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5"
              >
                <Compass className="w-3.5 h-3.5 text-cyan-400" />
                <span>{METCON_ENVIRONMENT_SECTION_LABEL_IT}</span>
              </h3>
              <span className="text-[11px] text-zinc-500 tabular-nums">
                {draft.environment.length} selezionati
              </span>
            </div>

            <div className="space-y-2">
              {METCON_ENVIRONMENT_LABELS.map(item => {
                const isChecked = draft.environment.includes(item.token);
                return (
                  <button
                    key={item.token}
                    type="button"
                    role="checkbox"
                    aria-checked={isChecked}
                    onClick={() => handleToggleEnvironment(item.token)}
                    className={`w-full min-h-[44px] p-3 rounded-2xl border text-left transition-all flex items-start justify-between gap-3 ${
                      isChecked
                        ? 'bg-cyan-500/15 border-cyan-500/50 text-white'
                        : 'bg-zinc-950/75 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">
                        {item.labelIt}
                      </div>
                      <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                        {item.descriptionIt}
                      </p>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                        isChecked
                          ? 'bg-cyan-400 border-cyan-300 text-zinc-950'
                          : 'bg-zinc-900 border-zinc-700 text-transparent'
                      }`}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Explicit Reset Action */}
          <div className="pt-2 border-t border-zinc-800/80">
            <button
              type="button"
              disabled={!canReset}
              onClick={() => setShowResetConfirm(true)}
              className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                canReset
                  ? 'bg-zinc-950 hover:bg-red-500/10 border-zinc-800 hover:border-red-500/40 text-zinc-300 hover:text-red-300'
                  : 'bg-zinc-950/40 border-zinc-800/60 text-zinc-600 cursor-not-allowed'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Ripristina inventario non configurato</span>
            </button>
          </div>
        </div>
      </BottomSheet>
    </>
  );
};

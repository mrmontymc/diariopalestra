import React, { useEffect, useId, useState } from 'react';
import { Flame, Shield, Dices, SlidersHorizontal, ChevronRight, PackageCheck } from 'lucide-react';
import { ALL_CROSSFIT_WODS, NAVY_SEAL_WORKOUTS } from '../data/navySealWorkouts';
import { MetconResultLog } from '../types/workout';
import { useWorkout } from '../context/WorkoutContext';
import { formatMetconInventorySummary } from '../utils/metconInventoryLabels';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import { NavySealWodsModal } from './NavySealWodsModal';
import {
  MetconGeneratorModal,
  type MetconGeneratorCustomizePayload
} from './MetconGeneratorModal';
import { MetconCustomizerModal } from './MetconCustomizerModal';
import { MetconInventoryModal } from './MetconInventoryModal';
import type {
  MetconGenerationOptionsSnapshot,
  MetconUiDiagnosticsState
} from '../utils/metconUiOptions';

interface MetconHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartSession: () => void;
}

export const MetconHubModal: React.FC<MetconHubModalProps> = ({
  isOpen,
  onClose,
  onStartSession
}) => {
  const { startMetconWorkout, metconInventory } = useWorkout();
  const titleId = useId();
  const inventorySummary = formatMetconInventorySummary(metconInventory);

  const [activeTool, setActiveTool] = useState<'catalog' | 'generator' | null>(null);
  const [showInventoryModal, setShowInventoryModal] = useState(false);
  const [customizerState, setCustomizerState] = useState<{
    isOpen: boolean;
    initialMetcon?: MetconResultLog;
    initialDiagnostics?: MetconUiDiagnosticsState | null;
    initialGenerationOptionsSnapshot?: MetconGenerationOptionsSnapshot | null;
    initialCurrentGenerationOptions?: MetconGenerationOptionsSnapshot | null;
  }>({ isOpen: false });

  useEffect(() => {
    if (!isOpen) {
      setActiveTool(null);
      setShowInventoryModal(false);
      setCustomizerState({ isOpen: false });
    }
  }, [isOpen]);

  const closeAllAndStartSession = () => {
    setCustomizerState({ isOpen: false });
    setActiveTool(null);
    onClose();
    onStartSession();
  };

  return (
    <>
      <ModalShell
        isOpen={isOpen}
        onClose={onClose}
        role="dialog"
        ariaLabelledBy={titleId}
        size="md"
        placement="bottom-sm-center"
        panelClassName="bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-h-[90dvh] flex flex-col shadow-2xl overflow-hidden sheet-panel-enter"
      >
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 bg-zinc-700 rounded-full mx-auto mt-2.5 shrink-0"
        />

        {/* Header */}
        <div className="p-4 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Flame className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <span className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                Conditioning & Hero WOD
              </span>
              <h2 id={titleId} className="text-base font-bold text-white truncate">
                Metcon & WOD
              </h2>
            </div>
          </div>

          <ModalCloseButton onClick={onClose} ariaLabel="Chiudi Metcon & WOD" />
        </div>

        {/* Inventory Status Summary & 3 Distinct Tools */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          <div className="p-3 rounded-2xl bg-zinc-900/90 border border-zinc-800 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  inventorySummary.stateKind === 'unspecified' ||
                  inventorySummary.stateKind === 'invalid'
                    ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                    : 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                }`}
              >
                <PackageCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                  Inventario METCON
                </div>
                <div className="text-xs font-bold text-white truncate">
                  {inventorySummary.badgeLabel}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {inventorySummary.detailLabel}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowInventoryModal(true)}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-orange-300 shrink-0 transition-colors"
            >
              Configura
            </button>
          </div>

          <button
            type="button"
            onClick={() => setActiveTool('catalog')}
            className="w-full min-h-[44px] p-3.5 rounded-2xl bg-zinc-900 hover:bg-zinc-800/90 border border-amber-500/35 text-left flex items-center justify-between gap-3 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center justify-center shrink-0">
                <Shield className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white">Catalogo WOD</div>
                <p className="text-xs text-zinc-400 truncate mt-0.5">
                  {ALL_CROSSFIT_WODS.length} CrossFit & {NAVY_SEAL_WORKOUTS.length} Navy SEAL · RX & Scaled
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTool('generator')}
            className="w-full min-h-[44px] p-3.5 rounded-2xl bg-zinc-900 hover:bg-zinc-800/90 border border-orange-500/35 text-left flex items-center justify-between gap-3 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-orange-500/20 text-orange-400 border border-orange-500/30 flex items-center justify-center shrink-0">
                <Dices className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white">Generatore Metcon</div>
                <p className="text-xs text-zinc-400 truncate mt-0.5">
                  AMRAP, For Time ed EMOM guidati da 9 a 15 min
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() =>
              setCustomizerState({
                isOpen: true,
                initialMetcon: undefined,
                initialDiagnostics: null,
                initialGenerationOptionsSnapshot: null,
                initialCurrentGenerationOptions: null
              })
            }
            className="w-full min-h-[44px] p-3.5 rounded-2xl bg-zinc-900 hover:bg-zinc-800/90 border border-emerald-500/35 text-left flex items-center justify-between gap-3 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white">Editor personalizzato</div>
                <p className="text-xs text-zinc-400 truncate mt-0.5">
                  Crea o configura AMRAP, For Time, EMOM o Tabata da zero
                </p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0" />
          </button>
        </div>
      </ModalShell>

      <NavySealWodsModal
        isOpen={isOpen && activeTool === 'catalog'}
        onClose={() => setActiveTool(null)}
        onStartSession={closeAllAndStartSession}
        onCustomize={metconLog =>
          setCustomizerState({
            isOpen: true,
            initialMetcon: metconLog,
            initialDiagnostics: null,
            initialGenerationOptionsSnapshot: null,
            initialCurrentGenerationOptions: null
          })
        }
      />

      <MetconGeneratorModal
        isOpen={isOpen && activeTool === 'generator'}
        onClose={() => setActiveTool(null)}
        onStartSession={closeAllAndStartSession}
        onCustomize={(
          metconLog: MetconResultLog,
          payload?: MetconGeneratorCustomizePayload
        ) =>
          setCustomizerState({
            isOpen: true,
            initialMetcon: payload?.metconLog ?? metconLog,
            initialDiagnostics: payload ? payload.diagnostics : null,
            initialGenerationOptionsSnapshot: payload
              ? payload.generationOptionsSnapshot
              : null,
            initialCurrentGenerationOptions: payload
              ? payload.currentGenerationOptions
              : null
          })
        }
      />

      {isOpen && customizerState.isOpen && (
        <MetconCustomizerModal
          isOpen={true}
          currentMetcon={customizerState.initialMetcon}
          initialDiagnostics={customizerState.initialDiagnostics ?? null}
          initialGenerationOptionsSnapshot={
            customizerState.initialGenerationOptionsSnapshot ?? null
          }
          initialCurrentGenerationOptions={
            customizerState.initialCurrentGenerationOptions ?? null
          }
          onClose={() => setCustomizerState({ isOpen: false })}
          onApply={finalMetcon => {
            startMetconWorkout(finalMetcon);
            closeAllAndStartSession();
          }}
        />
      )}

      <MetconInventoryModal
        isOpen={isOpen && showInventoryModal}
        onClose={() => setShowInventoryModal(false)}
      />
    </>
  );
};

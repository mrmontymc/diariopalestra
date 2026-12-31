import React, { useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Info,
  Lock,
  Package,
  RefreshCw,
  SlidersHorizontal,
  Sparkles
} from 'lucide-react';
import type {
  MetconMovementItem,
  MetconResultLog,
  MetconUserInventory
} from '../../types/workout';
import { buildIntervalExecutionPlan } from '../../utils/intervalEngine';
import {
  getContextualDurationQuickOptions,
  parseCustomDurationMinutesInput,
  resolveInitialMaxMetconDurationMin
} from '../../utils/metconDurationPolicy';
import { formatMetconGenerationFeedback } from '../../utils/metconFeedback';
import type { AnyGeneratedMetcon, MetconSupportedGeneratorFormat } from '../../utils/metconGenerator';
import { formatMetconInventorySummary } from '../../utils/metconInventoryLabels';
import { sanitizeExplicitPositiveTimeCapSec } from '../../utils/metconContextLifecycle';
import {
  hasCustomMetconUiOptions,
  type MetconFunctionalCountFilter,
  type MetconGenerationUiOptions,
  type MetconTypeFilter,
  type MetconUiDiagnosticsState,
  type MetconUiModeContext
} from '../../utils/metconUiOptions';
import type { MetconGeneratorFilterDraft } from '../../utils/metconWorkspaceState';
import {
  MetconGenerationDiagnosticsBanner,
  MetconGenerationOptionsPanel
} from '../MetconGenerationOptionsPanel';

export interface MetconGeneratePanelProps {
  contextMode: MetconUiModeContext;
  inventory: MetconUserInventory | undefined;
  playedVolleyballFriday: boolean;
  filters: MetconGeneratorFilterDraft;
  options: MetconGenerationUiOptions;
  customDurationError: string | null;
  draftMetcon: MetconResultLog | null;
  lastGeneratedResult: AnyGeneratedMetcon | null;
  diagnostics: MetconUiDiagnosticsState | null;
  proposalRevision: number;
  isProposalStale: boolean;
  generationErrorStatus: string | null;
  generationErrorMessage?: string | null;
  draftOrigin?: string;
  isInventoryBlocked: boolean;
  isGenerating: boolean;
  onOpenInventory: () => void;
  onChangeFilters: (patch: Partial<MetconGeneratorFilterDraft>) => void;
  onChangeCustomDuration: (raw: string) => void;
  onSelectQuickDuration: (value: number | 'random') => void;
  onChangeOptions: (next: MetconGenerationUiOptions) => void;
  onGenerate: () => void;
}

const FORMAT_OPTIONS: readonly {
  readonly id: MetconTypeFilter;
  readonly label: string;
}[] = [
  { id: 'random', label: 'Casuale' },
  { id: 'amrap', label: 'AMRAP' },
  { id: 'for_time', label: 'For Time' },
  { id: 'emom', label: 'EMOM' }
];

const FUNCTIONAL_COUNT_OPTIONS: readonly {
  readonly id: MetconFunctionalCountFilter;
  readonly label: string;
}[] = [
  { id: 'random', label: 'Auto' },
  { id: 2, label: '2' },
  { id: 3, label: '3' }
];

function formatDurationSecondsIt(totalSec: number): string {
  const safe = Math.max(0, Math.round(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} s`;
  if (secs === 0) return `${mins} min`;
  return `${mins} min ${secs} s`;
}

function getProtocolLabelIt(type: MetconResultLog['type']): string {
  switch (type) {
    case 'amrap':
      return 'AMRAP';
    case 'for_time':
      return 'For Time';
    case 'rounds_cap':
      return 'Rounds Cap';
    case 'emom':
      return 'EMOM';
    case 'tabata':
      return 'Tabata';
    case 'interval':
      return 'Intervalli';
    case 'free':
      return 'Libero';
  }
}

function getEmomModeLabelIt(mode: MetconResultLog['emomMode']): string {
  return mode === 'all_movements' ? 'Tutti i movimenti' : 'A rotazione';
}

function buildProposalMetaParts(draft: MetconResultLog): {
  readonly metaParts: string[];
  readonly intervalNotice: string | null;
} {
  const parts: string[] = [getProtocolLabelIt(draft.type)];

  if (draft.type === 'interval') {
    const planRes = draft.intervalSequence
      ? buildIntervalExecutionPlan(draft.intervalSequence)
      : null;
    if (
      planRes?.ok &&
      planRes.value.durationSummary.durationEvaluability === 'evaluable' &&
      typeof planRes.value.durationSummary.prescribedDurationSec === 'number' &&
      Number.isFinite(planRes.value.durationSummary.prescribedDurationSec) &&
      planRes.value.durationSummary.prescribedDurationSec > 0
    ) {
      parts.push(
        `Durata prescritta ${formatDurationSecondsIt(
          planRes.value.durationSummary.prescribedDurationSec
        )}`
      );
    } else {
      parts.push('Durata non determinabile');
    }

    const explicitCap = sanitizeExplicitPositiveTimeCapSec(draft.timeCapSec);
    if (explicitCap !== undefined) {
      parts.push(`Time cap ${formatDurationSecondsIt(explicitCap)}`);
    }

    if (draft.intervalSequence) {
      const rounds = draft.intervalSequence.rounds;
      parts.push(`${rounds} ${rounds === 1 ? 'round' : 'round'}`);
    }

    const isPersistable =
      planRes?.ok &&
      planRes.value.durationSummary.durationEvaluability === 'evaluable' &&
      typeof planRes.value.durationSummary.prescribedDurationSec === 'number' &&
      Number.isFinite(planRes.value.durationSummary.prescribedDurationSec) &&
      planRes.value.durationSummary.prescribedDurationSec > 0;

    return {
      metaParts: parts,
      intervalNotice: isPersistable
        ? 'Blocco a intervalli in sola lettura in questa vista.'
        : 'Blocco a intervalli in sola lettura: durata prescritta non determinabile, quindi non salvabile in scheda.'
    };
  }

  const validCapSec = sanitizeExplicitPositiveTimeCapSec(draft.timeCapSec);
  const durationMin = validCapSec !== undefined ? Math.round((validCapSec / 60) * 10) / 10 : null;

  if (draft.type === 'amrap' && durationMin !== null) {
    parts.push(`Finestra ${durationMin} min`);
  } else if (draft.type === 'for_time' && durationMin !== null) {
    parts.push(`Time cap ${durationMin} min`);
  } else if (draft.type === 'emom' && durationMin !== null) {
    parts.push(`Durata totale ${durationMin} min`);
  }

  if (draft.type === 'emom') {
    parts.push(getEmomModeLabelIt(draft.emomMode));
    if (typeof draft.targetRounds === 'number' && draft.targetRounds > 0) {
      const isAllMovements = draft.emomMode === 'all_movements';
      const totalIntervals = isAllMovements
        ? draft.targetRounds
        : draft.targetRounds * draft.movements.length;
      if (isAllMovements) {
        parts.push(`${totalIntervals} intervalli`);
      } else {
        parts.push(
          `${draft.targetRounds} ${draft.targetRounds === 1 ? 'rotazione' : 'rotazioni'}`
        );
        parts.push(`${totalIntervals} intervalli`);
      }
    }
  } else if (typeof draft.targetRounds === 'number' && draft.targetRounds > 0) {
    parts.push(`${draft.targetRounds} ${draft.targetRounds === 1 ? 'giro' : 'giri'}`);
  }

  return { metaParts: parts, intervalNotice: null };
}

function renderMovementRow(item: MetconMovementItem, index: number): React.ReactNode {
  const isTimedSeconds =
    item.prescriptionUnit === 'secondi' &&
    typeof item.durationSec === 'number' &&
    Number.isFinite(item.durationSec) &&
    item.durationSec > 0;
  const prescriptionLabel =
    item.repsOrDist?.trim() ||
    (isTimedSeconds ? `${item.durationSec}s` : '');

  return (
    <li
      key={`${item.variantId || item.name}-${index}`}
      data-prescription-unit={item.prescriptionUnit ?? undefined}
      className="flex items-baseline justify-between gap-3 py-2.5 border-b border-zinc-800/80 last:border-b-0"
    >
      <div className="min-w-0">
        <span className="text-sm font-medium text-white leading-snug">{item.name}</span>
        {item.note && (
          <span className="block text-xs text-zinc-400 leading-snug mt-0.5">
            {item.note}
          </span>
        )}
      </div>
      {prescriptionLabel && (
        <span className="text-sm font-semibold text-orange-400 tabular-nums whitespace-nowrap shrink-0">
          {prescriptionLabel}
        </span>
      )}
    </li>
  );
}

export const MetconGeneratePanel: React.FC<MetconGeneratePanelProps> = ({
  contextMode,
  inventory,
  playedVolleyballFriday,
  filters,
  options,
  customDurationError,
  draftMetcon,
  lastGeneratedResult,
  diagnostics,
  proposalRevision,
  isProposalStale,
  generationErrorStatus,
  generationErrorMessage = null,
  draftOrigin,
  isInventoryBlocked,
  isGenerating,
  onOpenInventory,
  onChangeFilters,
  onChangeCustomDuration,
  onSelectQuickDuration,
  onChangeOptions,
  onGenerate
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const customDurationId = useId();
  const customDurationFeedbackId = useId();
  const advancedPanelId = useId();

  const inventorySummary = useMemo(
    () => formatMetconInventorySummary(inventory),
    [inventory]
  );

  const durationUiOptions = useMemo(
    () =>
      getContextualDurationQuickOptions(
        filters.typeFilter as MetconSupportedGeneratorFormat | 'random'
      ),
    [filters.typeFilter]
  );

  const maxDurationMin = resolveInitialMaxMetconDurationMin();
  const errorFeedback = generationErrorMessage
    ? {
        status: 'invalid_options' as const,
        isError: true,
        title: 'Formato non gestito in questa vista',
        message: generationErrorMessage,
        tone: 'warning' as const,
        requiresInventoryConfiguration: false
      }
    : generationErrorStatus
      ? formatMetconGenerationFeedback(generationErrorStatus)
      : null;

  const hasCompleteProposal =
    draftMetcon !== null &&
    (lastGeneratedResult === null || lastGeneratedResult.status === 'complete');
  const hasAdvancedActive = hasCustomMetconUiOptions(options);

  const proposalMeta = useMemo(
    () => (draftMetcon ? buildProposalMetaParts(draftMetcon) : null),
    [draftMetcon]
  );

  const isGenerateDisabled =
    isGenerating || isInventoryBlocked || customDurationError !== null;

  const effectiveDurationError = useMemo(() => {
    if (customDurationError) return customDurationError;
    const parsed = parseCustomDurationMinutesInput(filters.customDurationInput);
    if (!parsed.ok) return parsed.error;
    if (typeof parsed.value === 'number' && parsed.value > maxDurationMin) {
      return `La durata massima iniziale per il blocco Metcon è ${maxDurationMin} min.`;
    }
    return null;
  }, [customDurationError, filters.customDurationInput, maxDurationMin]);

  return (
    <div className="space-y-4">
      {/* Compact equipment summary row */}
      <section
        aria-label="Attrezzatura disponibile"
        className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-2xl bg-zinc-900 border border-zinc-800"
      >
        <div className="flex items-start gap-2.5 min-w-0">
          <Package
            className={`w-4 h-4 mt-0.5 shrink-0 ${
              isInventoryBlocked ? 'text-amber-400' : 'text-zinc-400'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {inventorySummary.badgeLabel}
            </div>
            <p className="text-[11px] text-zinc-400 leading-snug">
              {inventorySummary.detailLabel}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenInventory}
          className="min-h-[44px] px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
        >
          {isInventoryBlocked ? 'Configura' : 'Modifica'}
        </button>
      </section>

      {/* Regola Pallavolo: info-only notice (no toggle) */}
      {playedVolleyballFriday && (
        <div
          role="note"
          data-testid="workspace-volleyball-notice"
          className="flex items-start gap-2 px-3 py-2 rounded-xl bg-zinc-900/70 border border-zinc-800 text-xs text-zinc-300 leading-snug"
        >
          <Info className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Regola pallavolo attiva: la generazione evita sovraccarichi incompatibili con la partita del venerdì.
          </span>
        </div>
      )}

      {/* Inventory block panel when unspecified or invalid */}
      {isInventoryBlocked && (
        <section
          role="status"
          data-testid="workspace-inventory-block"
          className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1 min-w-0">
              <h3 className="text-sm font-semibold text-amber-200 leading-snug">
                {inventorySummary.stateKind === 'invalid'
                  ? 'Attrezzatura non valida'
                  : 'Configura prima la tua attrezzatura'}
              </h3>
              <p className="text-xs text-zinc-200 leading-relaxed">
                Per generare una proposta servono attrezzatura e ambiente dichiarati. I tuoi filtri e le opzioni resteranno salvati in questa vista.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenInventory}
            className="w-full min-h-[44px] px-4 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Package className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Configura inventario</span>
          </button>
        </section>
      )}

      {/* Essential parameters */}
      <section aria-label="Parametri essenziali" className="space-y-3.5">
        {/* Format */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-zinc-300">Formato</span>
          <div className="grid grid-cols-4 gap-1.5">
            {FORMAT_OPTIONS.map(opt => {
              const isSelected = filters.typeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onChangeFilters({ typeFilter: opt.id })}
                  className={`min-h-[44px] px-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'bg-orange-500/20 text-orange-300 border-orange-500/60'
                      : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Duration */}
        <div className="space-y-1.5">
          <label
            htmlFor={customDurationId}
            className="block text-xs font-semibold text-zinc-300"
          >
            {durationUiOptions.label.replace(/:$/, '')}
          </label>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-none">
            {durationUiOptions.allowRandom && (
              <button
                type="button"
                aria-pressed={
                  filters.durationFilter === 'random' && effectiveDurationError === null
                }
                onClick={() => onSelectQuickDuration('random')}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                  filters.durationFilter === 'random' && effectiveDurationError === null
                    ? 'bg-orange-500 text-zinc-950 border-orange-400'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                }`}
              >
                Qualsiasi
              </button>
            )}
            {durationUiOptions.quickValuesMin.map(mins => {
              const isSelected =
                filters.durationFilter === mins && effectiveDurationError === null;
              return (
                <button
                  key={mins}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectQuickDuration(mins)}
                  className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold tabular-nums border whitespace-nowrap shrink-0 transition-colors ${
                    isSelected
                      ? 'bg-orange-500 text-zinc-950 border-orange-400'
                      : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                  }`}
                >
                  {mins} min
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2">
            <input
              id={customDurationId}
              type="text"
              inputMode="decimal"
              value={filters.customDurationInput}
              onChange={e => onChangeCustomDuration(e.target.value)}
              placeholder={durationUiOptions.customPlaceholder}
              aria-invalid={effectiveDurationError !== null}
              aria-describedby={customDurationFeedbackId}
              className={`w-full min-h-[44px] px-3 rounded-xl bg-zinc-950 border text-sm tabular-nums text-white placeholder:text-zinc-500 focus:outline-none transition-colors ${
                effectiveDurationError
                  ? 'border-red-500/80 focus:border-red-400'
                  : 'border-zinc-700/80 focus:border-orange-500'
              }`}
            />
            <span className="text-xs font-semibold text-zinc-400 shrink-0">min</span>
          </div>
          {effectiveDurationError ? (
            <p
              id={customDurationFeedbackId}
              role="alert"
              className="text-xs text-red-400 leading-snug"
            >
              {effectiveDurationError}
            </p>
          ) : (
            <p
              id={customDurationFeedbackId}
              className="text-[11px] text-zinc-400 leading-snug"
            >
              {durationUiOptions.helperText} Limite iniziale blocco Metcon: {maxDurationMin} min.
            </p>
          )}
        </div>

        {/* Functional count & Bodyweight only */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-zinc-300">
              Movimenti funzionali
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {FUNCTIONAL_COUNT_OPTIONS.map(opt => {
                const isSelected = filters.functionalCountFilter === opt.id;
                return (
                  <button
                    key={String(opt.id)}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onChangeFilters({ functionalCountFilter: opt.id })}
                    className={`min-h-[44px] px-2 rounded-xl text-xs font-semibold border whitespace-nowrap transition-colors ${
                      isSelected
                        ? 'bg-orange-500/20 text-orange-300 border-orange-500/60'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-zinc-300">Carico esterno</span>
            <button
              type="button"
              role="switch"
              aria-checked={filters.bodyweightOnlyFilter}
              onClick={() =>
                onChangeFilters({ bodyweightOnlyFilter: !filters.bodyweightOnlyFilter })
              }
              className={`w-full min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                filters.bodyweightOnlyFilter
                  ? 'bg-orange-500/15 text-orange-200 border-orange-500/50'
                  : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700'
              }`}
            >
              <span>Solo corpo libero</span>
              <span className="text-[11px] font-bold tabular-nums">
                {filters.bodyweightOnlyFilter ? 'Attivo' : 'No'}
              </span>
            </button>
          </div>
        </div>
        {filters.bodyweightOnlyFilter && (
          <p className="text-[11px] text-zinc-400 leading-snug -mt-1.5">
            Esclude carichi esterni. Movimenti a corpo libero possono comunque richiedere attrezzatura disponibile (es. sbarra o vogatore).
          </p>
        )}

        {/* Collapsible advanced options */}
        <div className="rounded-2xl bg-zinc-900 border border-zinc-800 overflow-hidden">
          <button
            type="button"
            aria-expanded={showAdvanced}
            aria-controls={advancedPanelId}
            onClick={() => setShowAdvanced(prev => !prev)}
            className="w-full min-h-[44px] px-3 flex items-center justify-between gap-2 text-xs font-semibold text-zinc-200 hover:text-white transition-colors"
          >
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-orange-400 shrink-0" aria-hidden="true" />
              <span>Opzioni avanzate</span>
              {hasAdvancedActive && (
                <span className="w-1.5 h-1.5 rounded-full bg-orange-400 shrink-0" aria-hidden="true" />
              )}
            </span>
            {showAdvanced ? (
              <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
            )}
          </button>
          {showAdvanced && (
            <div id={advancedPanelId} className="px-3 pb-3 pt-1 border-t border-zinc-800">
              <MetconGenerationOptionsPanel
                value={options}
                onChange={onChangeOptions}
                modeContext={contextMode}
              />
            </div>
          )}
        </div>

        {/* Explicit generate action */}
        <button
          type="button"
          disabled={isGenerateDisabled}
          onClick={onGenerate}
          className="w-full min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 active:scale-[0.99] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-[0_2px_0_#0f172a,0_8px_18px_-6px_rgba(15,23,42,0.32),inset_0_1px_0_rgba(255,255,255,0.18)] disabled:opacity-45 disabled:pointer-events-none transition-all apple3d-keep-white"
        >
          {hasCompleteProposal ? (
            <RefreshCw
              className={`w-4 h-4 shrink-0 ${isGenerating ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          ) : (
            <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{hasCompleteProposal ? 'Rigenera proposta' : 'Genera proposta'}</span>
        </button>
      </section>

      {/* Non-destructive generation error */}
      {errorFeedback && errorFeedback.isError && (
        <div
          role={errorFeedback.tone === 'error' ? 'alert' : 'status'}
          data-testid="workspace-generation-error"
          data-feedback-tone={errorFeedback.tone}
          className={`p-3 rounded-xl border text-xs space-y-2 ${
            errorFeedback.tone === 'error'
              ? 'bg-red-500/10 border-red-500/35 text-red-200'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-semibold">{errorFeedback.title}</div>
              <p className="leading-snug">{errorFeedback.message}</p>
            </div>
          </div>
          {errorFeedback.requiresInventoryConfiguration && (
            <button
              type="button"
              onClick={onOpenInventory}
              className="min-h-[44px] px-3 rounded-xl bg-orange-500 hover:bg-orange-400 text-zinc-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>Configura inventario</span>
            </button>
          )}
        </div>
      )}

      {/* Stale proposal banner (D3) */}
      {isProposalStale && hasCompleteProposal && (
        <div
          role="status"
          data-testid="workspace-stale-banner"
          className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs text-amber-200 leading-snug">
              I parametri o il contesto sono cambiati. La proposta visibile non è stata aggiornata automaticamente.
            </p>
          </div>
          <button
            type="button"
            disabled={isGenerateDisabled}
            onClick={onGenerate}
            className="min-h-[44px] px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-45 disabled:pointer-events-none transition-colors"
          >
            Rigenera ora
          </button>
        </div>
      )}

      {/* Proposal card or empty state */}
      {draftMetcon && proposalMeta ? (
        <section
          aria-label="Proposta Metcon"
          data-testid="workspace-proposal-card"
          className="p-4 rounded-2xl bg-zinc-900 border border-zinc-800 space-y-3"
        >
          <div className="space-y-1">
            <div
              data-testid="workspace-proposal-meta"
              className="text-xs font-medium text-zinc-400 tabular-nums"
            >
              {[
                ...(draftOrigin === 'wod_catalog' ? ['Dal catalogo WOD'] : []),
                ...proposalMeta.metaParts
              ].join(' · ')}
            </div>
            <h3 className="text-base font-bold text-white leading-snug">
              {draftMetcon.title}
            </h3>
          </div>

          {proposalMeta.intervalNotice && (
            <div
              role="note"
              data-testid="workspace-interval-notice"
              className="flex items-start gap-2 px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-xs text-zinc-300 leading-snug"
            >
              <Lock className="w-4 h-4 text-orange-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{proposalMeta.intervalNotice}</span>
            </div>
          )}

          {draftMetcon.type === 'interval' && draftMetcon.intervalSequence ? (
            <div className="space-y-2.5">
              {draftMetcon.intervalSequence.stations.map((station, idx) => (
                <div
                  key={station.id ?? idx}
                  className="pt-2.5 border-t border-zinc-800 first:pt-0 first:border-t-0"
                >
                  <div className="flex items-baseline justify-between gap-2 text-xs text-zinc-400 mb-1">
                    <span className="font-semibold text-zinc-200">
                      {station.label?.trim() || `Stazione ${idx + 1}`}
                    </span>
                    <span className="tabular-nums">
                      {station.completionTrigger === 'duration' &&
                      typeof station.workSec === 'number' &&
                      station.workSec > 0
                        ? `Lavoro ${station.workSec} s`
                        : 'A completamento'}
                      {typeof station.restAfterSec === 'number' && station.restAfterSec > 0
                        ? ` · Recupero ${station.restAfterSec} s`
                        : ''}
                    </span>
                  </div>
                  <ul>
                    {station.movements.map((mov, mIdx) => renderMovementRow(mov, mIdx))}
                  </ul>
                </div>
              ))}
            </div>
          ) : draftMetcon.movements.length > 0 ? (
            <ul>
              {draftMetcon.movements.map((mov, idx) => renderMovementRow(mov, idx))}
            </ul>
          ) : (
            <p className="text-xs text-zinc-400 leading-snug">
              Nessun movimento presente nella proposta.
            </p>
          )}

          {draftMetcon.instructions && draftMetcon.instructions.trim().length > 0 && (
            <p className="text-xs text-zinc-400 leading-relaxed pt-2 border-t border-zinc-800">
              {draftMetcon.instructions}
            </p>
          )}

          <MetconGenerationDiagnosticsBanner
            diagnostics={diagnostics}
            hasStaleGenerationOptions={isProposalStale}
            proposalRevision={proposalRevision}
            testIdPrefix="workspace"
          />
        </section>
      ) : (
        <section
          aria-label="Stato proposta"
          data-testid="workspace-empty-proposal"
          className="py-8 px-4 rounded-2xl border border-dashed border-zinc-800 text-center space-y-1.5"
        >
          <p className="text-sm font-semibold text-zinc-200">
            Nessuna proposta generata
          </p>
          <p className="text-xs text-zinc-400 leading-relaxed max-w-xs mx-auto">
            {isInventoryBlocked
              ? 'Configura l’attrezzatura qui sopra e poi premi «Genera proposta».'
              : 'Imposta i parametri desiderati e premi «Genera proposta» quando vuoi.'}
          </p>
        </section>
      )}
    </div>
  );
};

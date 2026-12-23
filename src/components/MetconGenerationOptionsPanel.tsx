import React, { useId, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Clock,
  Info,
  Sliders
} from 'lucide-react';
import type { ConditioningProfileId, MetconIntensityLevel } from '../types/metconEngine';
import type { TechnicalComplexityLevel } from '../types/workout';
import {
  CONDITIONING_PROFILE_REGISTRY,
  listConditioningProfiles
} from '../utils/metconProfiles';
import {
  formatProfileSourcePresentation,
  formatUnsupportedProfileFormatsMessage,
  getModeAutomaticProfileHint,
  METCON_INTENSITY_OPTIONS,
  METCON_STALE_OPTIONS_MESSAGE,
  METCON_USER_LEVEL_OPTIONS,
  type MetconGenerationUiOptions,
  type MetconUiDiagnosticsState,
  type MetconUiModeContext
} from '../utils/metconUiOptions';
import {
  hasRenderableDiagnosticDetails,
  MetconDiagnosticsDetailsPanel
} from './MetconDiagnosticsDetailsPanel';

interface MetconGenerationOptionsPanelProps {
  value: MetconGenerationUiOptions;
  onChange: (next: MetconGenerationUiOptions) => void;
  modeContext: MetconUiModeContext;
  disabled?: boolean;
  compact?: boolean;
}

export const MetconGenerationOptionsPanel: React.FC<MetconGenerationOptionsPanelProps> = ({
  value,
  onChange,
  modeContext,
  disabled = false,
  compact = false
}) => {
  const profileSelectId = useId();
  const intensitySelectId = useId();
  const userLevelSelectId = useId();

  const profiles = listConditioningProfiles();
  const selectedProfile = value.profileId
    ? CONDITIONING_PROFILE_REGISTRY[value.profileId]
    : undefined;

  return (
    <div
      data-testid="metcon-generation-options-panel"
      className={
        compact
          ? 'bg-zinc-900/75 border border-zinc-800 rounded-xl p-2.5 space-y-2'
          : 'space-y-2.5'
      }
    >
      {compact && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-300 flex items-center gap-1.5">
            <Sliders className="w-3.5 h-3.5 text-orange-400 shrink-0" />
            <span>Opzioni Generazione</span>
          </span>
        </div>
      )}

      <div>
        <label
          htmlFor={profileSelectId}
          className="block text-[10px] text-zinc-400 font-semibold mb-1"
        >
          Profilo di condizionamento
        </label>
        <select
          id={profileSelectId}
          aria-label="Profilo di condizionamento"
          disabled={disabled}
          value={value.profileId ?? ''}
          onChange={e =>
            onChange({
              ...value,
              profileId: e.target.value
                ? (e.target.value as ConditioningProfileId)
                : undefined
            })
          }
          className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-orange-500 disabled:opacity-50"
        >
          <option value="">Automatico</option>
          {profiles.map(profile => (
            <option key={profile.id} value={profile.id}>
              {profile.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[10px] text-zinc-400 leading-snug">
          {selectedProfile
            ? selectedProfile.targetStimulus
            : getModeAutomaticProfileHint(modeContext)}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label
            htmlFor={intensitySelectId}
            className="block text-[10px] text-zinc-400 font-semibold mb-1"
          >
            Intensità
          </label>
          <select
            id={intensitySelectId}
            aria-label="Intensità generatore"
            disabled={disabled}
            value={value.intensity ?? ''}
            onChange={e =>
              onChange({
                ...value,
                intensity: e.target.value
                  ? (e.target.value as MetconIntensityLevel)
                  : undefined
              })
            }
            className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-orange-500 disabled:opacity-50"
          >
            {METCON_INTENSITY_OPTIONS.map(opt => (
              <option key={opt.value || 'unspecified'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor={userLevelSelectId}
            className="block text-[10px] text-zinc-400 font-semibold mb-1"
          >
            Livello utente
          </label>
          <select
            id={userLevelSelectId}
            aria-label="Livello utente generatore"
            disabled={disabled}
            value={value.userLevel}
            onChange={e =>
              onChange({
                ...value,
                userLevel: e.target.value as TechnicalComplexityLevel
              })
            }
            className="w-full min-h-[44px] bg-zinc-950 border border-zinc-700/80 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none focus:border-orange-500 disabled:opacity-50"
          >
            {METCON_USER_LEVEL_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
};

interface MetconGenerationDiagnosticsBannerProps {
  diagnostics: MetconUiDiagnosticsState | null;
  testIdPrefix?: string;
  hasStaleGenerationOptions?: boolean;
  proposalRevision?: string | number | null;
}

export const MetconGenerationDiagnosticsBanner: React.FC<
  MetconGenerationDiagnosticsBannerProps
> = ({
  diagnostics,
  testIdPrefix = 'metcon',
  hasStaleGenerationOptions = false,
  proposalRevision
}) => {
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [trackedRevision, setTrackedRevision] = useState<
    string | number | null | undefined
  >(proposalRevision);
  const detailsTriggerId = useId();
  const detailsPanelId = useId();

  if (!Object.is(trackedRevision, proposalRevision)) {
    setTrackedRevision(proposalRevision);
    setIsDetailsOpen(false);
  }

  const showStaleOptionsNotice = Boolean(hasStaleGenerationOptions);

  if (!diagnostics && !showStaleOptionsNotice) return null;

  const profilePresentation = diagnostics
    ? formatProfileSourcePresentation(diagnostics)
    : null;
  const unsupportedFormatsMessage = diagnostics
    ? formatUnsupportedProfileFormatsMessage(
        diagnostics.filteredUnsupportedProfileFormats
      )
    : null;

  const showIncompleteOutcome = diagnostics
    ? !diagnostics.generationOutcome.isComplete
    : false;
  const primaryIncompatibility =
    diagnostics?.protocolCoherence?.displayTier === 'primary'
      ? diagnostics.protocolCoherence
      : null;
  const primaryTemporalViolation =
    diagnostics?.temporalFeasibility?.displayTier === 'primary'
      ? diagnostics.temporalFeasibility
      : null;

  const secondaryCoherenceWarning =
    diagnostics?.protocolCoherence?.displayTier === 'secondary'
      ? diagnostics.protocolCoherence
      : null;
  const engineLimit = diagnostics?.engineCapabilityLimit ?? null;
  const secondaryTemporalNotice =
    diagnostics?.temporalFeasibility?.displayTier === 'secondary'
      ? diagnostics.temporalFeasibility
      : null;
  const fallbackNotice =
    diagnostics?.fallbackInfo?.hasFallbackApplied &&
    diagnostics.fallbackInfo.summary
      ? diagnostics.fallbackInfo.summary
      : null;

  const hasPrimary = Boolean(
    showIncompleteOutcome || primaryIncompatibility || primaryTemporalViolation
  );
  const hasSecondary = Boolean(
    secondaryCoherenceWarning ||
      engineLimit ||
      secondaryTemporalNotice ||
      profilePresentation ||
      unsupportedFormatsMessage ||
      fallbackNotice
  );
  const hasDetails = diagnostics
    ? hasRenderableDiagnosticDetails(diagnostics)
    : false;

  if (!showStaleOptionsNotice && !hasPrimary && !hasSecondary && !hasDetails) {
    return null;
  }

  return (
    <div
      data-testid={`${testIdPrefix}-generation-diagnostics`}
      className="space-y-1.5"
    >
      {showStaleOptionsNotice && (
        <div
          role="note"
          data-testid={`${testIdPrefix}-stale-options-notice`}
          className="px-2.5 py-2 rounded-xl border bg-amber-500/10 border-amber-500/30 text-amber-100 text-[11px] flex items-start gap-2"
        >
          <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          <p className="leading-snug">{METCON_STALE_OPTIONS_MESSAGE}</p>
        </div>
      )}

      {/* Livello 1 — Primario: richiede attenzione immediata */}
      {hasPrimary && (
        <div
          data-testid={`${testIdPrefix}-diagnostics-primary`}
          className="space-y-1.5"
        >
          {showIncompleteOutcome && diagnostics && (
            <div
              role="alert"
              data-testid={`${testIdPrefix}-generation-incomplete`}
              className="px-2.5 py-2 rounded-xl border bg-red-500/10 border-red-500/35 text-red-100 text-[11px] flex items-start gap-2"
            >
              <AlertOctagon className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-red-200">
                  Generazione non completata
                </span>
                <p className="leading-snug">{diagnostics.generationOutcome.label}</p>
              </div>
            </div>
          )}

          {primaryIncompatibility && (
            <div
              role="alert"
              data-testid={`${testIdPrefix}-protocol-incompatibility`}
              data-compatibility={primaryIncompatibility.compatibility}
              className="px-2.5 py-2 rounded-xl border bg-red-500/10 border-red-500/35 text-red-100 text-[11px] flex items-start gap-2"
            >
              <AlertOctagon className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-red-200">
                  {primaryIncompatibility.badgeLabel}
                </span>
                <p className="leading-snug">{primaryIncompatibility.summary}</p>
                {diagnostics?.generationOutcome.isComplete && (
                  <p className="text-[10px] text-red-200/90 leading-snug">
                    La proposta è stata generata, ma il formato non realizza lo stimolo richiesto.
                  </p>
                )}
              </div>
            </div>
          )}

          {primaryTemporalViolation && (
            <div
              role="alert"
              data-testid={`${testIdPrefix}-temporal-violation`}
              data-temporal-status={primaryTemporalViolation.status}
              data-temporal-semantic-state={primaryTemporalViolation.semanticState}
              className="px-2.5 py-2 rounded-xl border bg-red-500/10 border-red-500/35 text-red-100 text-[11px] flex items-start gap-2"
            >
              <AlertOctagon className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-1">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-red-200">
                  {primaryTemporalViolation.badgeLabel}
                </span>
                <p className="leading-snug">{primaryTemporalViolation.summary}</p>
                <p className="text-[10px] text-red-200/90 leading-snug">
                  Violazione dei vincoli temporali del modello (non costituisce una valutazione fisiologica).
                </p>
                {primaryTemporalViolation.temporalViolations.length > 0 && (
                  <ul className="list-disc pl-4 space-y-0.5 text-[10px] text-red-100/95">
                    {primaryTemporalViolation.temporalViolations.map((item, idx) => (
                      <li key={idx} className="leading-snug">
                        {item}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Livello 2 — Secondario: avvertenze e limitazioni non bloccanti */}
      {hasSecondary && (
        <div
          data-testid={`${testIdPrefix}-diagnostics-secondary`}
          className="space-y-1.5"
        >
          {secondaryCoherenceWarning && (
            <div
              role="note"
              data-testid={`${testIdPrefix}-protocol-coherence-warning`}
              data-compatibility={secondaryCoherenceWarning.compatibility}
              className="px-2.5 py-2 rounded-xl border bg-amber-500/10 border-amber-500/30 text-amber-100 text-[11px] flex items-start gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-200">
                  {secondaryCoherenceWarning.badgeLabel}
                </span>
                <p className="leading-snug">{secondaryCoherenceWarning.summary}</p>
              </div>
            </div>
          )}

          {engineLimit && (
            <div
              role="note"
              data-testid={`${testIdPrefix}-engine-capability-limit`}
              className="px-2.5 py-2 rounded-xl border bg-zinc-900/90 border-amber-500/25 text-zinc-200 text-[11px] flex items-start gap-2"
            >
              <Sliders className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                  {engineLimit.title}
                </span>
                <p className="leading-snug">{engineLimit.message}</p>
              </div>
            </div>
          )}

          {secondaryTemporalNotice && (
            <div
              role="note"
              data-testid={`${testIdPrefix}-temporal-secondary`}
              data-temporal-status={secondaryTemporalNotice.status}
              data-temporal-semantic-state={secondaryTemporalNotice.semanticState}
              className="px-2.5 py-2 rounded-xl border bg-zinc-900/90 border-zinc-700/80 text-zinc-200 text-[11px] flex items-start gap-2"
            >
              <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0 mt-0.5" />
              <div className="min-w-0 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                  {secondaryTemporalNotice.badgeLabel}
                </span>
                <p className="leading-snug">{secondaryTemporalNotice.summary}</p>
              </div>
            </div>
          )}

          {profilePresentation && diagnostics && (
            <div
              data-testid={`${testIdPrefix}-profile-source`}
              data-profile-source={diagnostics.profileSource}
              className={`px-2.5 py-2 rounded-xl border text-[11px] flex items-start gap-2 ${
                profilePresentation.tone === 'explicit'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  : profilePresentation.tone === 'default'
                  ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                  : 'bg-zinc-900/90 border-zinc-700/80 text-zinc-300'
              }`}
            >
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-85" />
              <div className="min-w-0 space-y-0.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider opacity-90">
                  {profilePresentation.badgeLabel}
                </span>
                <p className="leading-snug">{profilePresentation.message}</p>
              </div>
            </div>
          )}

          {unsupportedFormatsMessage && (
            <div
              role="note"
              data-testid={`${testIdPrefix}-unsupported-formats-notice`}
              className="px-2.5 py-2 rounded-xl border bg-amber-500/10 border-amber-500/30 text-amber-200 text-[11px] flex items-start gap-2"
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-snug">{unsupportedFormatsMessage}</p>
            </div>
          )}

          {fallbackNotice && (
            <div
              role="note"
              data-testid={`${testIdPrefix}-fallback-notice`}
              className="px-2.5 py-2 rounded-xl border bg-sky-500/10 border-sky-500/30 text-sky-100 text-[11px] flex items-start gap-2"
            >
              <Info className="w-3.5 h-3.5 text-sky-300 shrink-0 mt-0.5" />
              <p className="leading-snug">{fallbackNotice}</p>
            </div>
          )}
        </div>
      )}

      {/* Livello 3 — Dettagli espandibili (inizialmente chiusi) */}
      {hasDetails && diagnostics && (
        <MetconDiagnosticsDetailsPanel
          diagnostics={diagnostics}
          testIdPrefix={testIdPrefix}
          isOpen={isDetailsOpen}
          onToggle={() => setIsDetailsOpen(prev => !prev)}
          triggerId={detailsTriggerId}
          panelId={detailsPanelId}
          hasUnsupportedFormatsNotice={Boolean(unsupportedFormatsMessage)}
        />
      )}
    </div>
  );
};

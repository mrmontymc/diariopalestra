import React from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Info
} from 'lucide-react';
import type {
  MetconEmomMode,
  MetconPrescriptionUnit
} from '../types/workout';
import type {
  MetconUiDiagnosticsState,
  MetconUiEmomTemporalFeasibility,
  MetconUiTemporalFeasibility
} from '../utils/metconUiOptions';

const EMOM_MODE_LABELS: Readonly<Record<MetconEmomMode, string>> = {
  alternating_station: 'Stazioni alternate (un movimento per intervallo)',
  all_movements: 'Tutti i movimenti in ogni intervallo'
};

const PRESCRIPTION_UNIT_LABELS: Readonly<Record<MetconPrescriptionUnit, string>> = {
  ripetizioni: 'ripetizioni',
  calorie: 'calorie',
  metri: 'metri',
  secondi: 'secondi'
};

function formatSeconds(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const formatted = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(1).replace('.', ',');
  return `${formatted} s`;
}

function formatProtocolRationaleForUser(
  entry: string,
  hasUnsupportedFormatsNotice: boolean,
  hasPrimaryTemporalViolation: boolean
): string | null {
  const trimmed = entry.trim();
  if (!trimmed) return null;

  // Già espresso nell'avviso sui formati preferiti esclusi
  if (
    hasUnsupportedFormatsNotice &&
    /^Formati preferiti dal profilo non generabili dal motore corrente:/i.test(trimmed)
  ) {
    return null;
  }

  // Già espresso nell'avviso primario sulle violazioni EMOM
  if (
    hasPrimaryTemporalViolation &&
    /^Violazioni temporali EMOM hard rilevate/i.test(trimmed)
  ) {
    return null;
  }

  // Già espresso dalla riga strutturata "Preferenza formato"
  if (/^Formato selezionato \([^)]+\) fuori dai formati preferiti/i.test(trimmed)) {
    return null;
  }

  // Rimuove eventuali identificatori interni tecnici nei messaggi EMOM
  if (/^Fattibilità temporale EMOM "[^"]+":\s*/i.test(trimmed)) {
    return 'Il recupero residuo effettivo non è noto per tutti i movimenti dell’EMOM.';
  }

  if (/^Formati preferiti dal profilo non generabili dal motore corrente:/i.test(trimmed)) {
    return trimmed
      .replace(/\brounds_cap\b/g, 'Giri a tempo')
      .replace(/\btabata\b/g, 'Tabata')
      .replace(/\bamrap\b/g, 'AMRAP')
      .replace(/\bfor_time\b/g, 'For Time')
      .replace(/\bemom\b/g, 'EMOM');
  }

  return trimmed;
}

function formatAdditionalNoteForUser(note: string): string | null {
  const trimmed = note.trim();
  if (!trimmed) return null;

  // Nasconde stringhe puramente interne dell'algoritmo di selezione
  if (
    /^Frontiera Pareto multidimensionale:/i.test(trimmed) ||
    /^Tie-break deterministico da seed/i.test(trimmed)
  ) {
    return null;
  }

  if (/^Preferenza cardio soft\b/i.test(trimmed)) {
    return 'Privilegiate composizioni con una stazione cardio in base alle preferenze del profilo.';
  }

  return trimmed;
}

export function getDisplayableAdditionalNotes(
  notes: readonly string[]
): readonly string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const note of notes) {
    const formatted = formatAdditionalNoteForUser(note);
    if (!formatted || seen.has(formatted)) continue;
    seen.add(formatted);
    result.push(formatted);
  }
  return result;
}

export function hasRenderableDiagnosticDetails(
  diagnostics: MetconUiDiagnosticsState
): boolean {
  if (diagnostics.protocolCoherence !== null) return true;
  if (diagnostics.temporalFeasibility !== null) return true;
  if (getDisplayableAdditionalNotes(diagnostics.additionalNotes).length > 0) {
    return true;
  }
  return false;
}

function getDetailHintLabel(
  diagnostics: MetconUiDiagnosticsState
): { text: string; toneClass: string } | null {
  const tf = diagnostics.temporalFeasibility;
  if (tf?.semanticState === 'certified_window') {
    return {
      text: 'Finestra verificata',
      toneClass: 'text-emerald-300'
    };
  }
  if (
    tf &&
    tf.displayTier === 'detail' &&
    tf.semanticState === 'not_evaluated'
  ) {
    return {
      text: 'Tempi non valutati',
      toneClass: 'text-zinc-400'
    };
  }
  if (diagnostics.protocolCoherence?.displayTier === 'detail') {
    return {
      text: 'Coerente',
      toneClass: 'text-emerald-300'
    };
  }
  return null;
}

const MetricRow: React.FC<{
  label: string;
  value: string;
  testId?: string;
}> = ({ label, value, testId }) => (
  <div
    data-testid={testId}
    className="flex items-baseline justify-between gap-2 text-[11px] py-0.5"
  >
    <dt className="text-zinc-400">{label}</dt>
    <dd className="text-zinc-100 font-medium text-right tabular-nums">{value}</dd>
  </div>
);

const EmomTemporalDetails: React.FC<{
  temporal: MetconUiEmomTemporalFeasibility;
  testIdPrefix: string;
}> = ({ temporal, testIdPrefix }) => {
  const hasGridMetrics =
    temporal.emomMode !== null ||
    temporal.intervalSec !== null ||
    temporal.availableWorkWindowSecPerMovement !== null ||
    temporal.totalDurationSec !== null ||
    temporal.totalIntervals !== null ||
    temporal.targetRounds !== null;

  const hasIntervalSummary =
    temporal.knownOccupiedWorkSecSum !== null ||
    temporal.intervalOccupiedWorkSec !== null ||
    temporal.intervalResidualRestSec !== null;

  const hasMovements = temporal.movements.length > 0;

  return (
    <div className="space-y-2">
      {hasGridMetrics && (
        <dl className="divide-y divide-zinc-800/80">
          {temporal.emomMode !== null && (
            <MetricRow
              label="Modalità"
              value={EMOM_MODE_LABELS[temporal.emomMode] ?? temporal.emomMode}
            />
          )}
          {temporal.intervalSec !== null && (
            <MetricRow
              label="Intervallo"
              value={formatSeconds(temporal.intervalSec)}
            />
          )}
          {temporal.availableWorkWindowSecPerMovement !== null && (
            <MetricRow
              label="Finestra per movimento"
              value={formatSeconds(temporal.availableWorkWindowSecPerMovement)}
            />
          )}
          {temporal.totalIntervals !== null && (
            <MetricRow
              label="Intervalli totali"
              value={String(temporal.totalIntervals)}
            />
          )}
          {temporal.totalDurationSec !== null && (
            <MetricRow
              label="Durata totale"
              value={formatSeconds(temporal.totalDurationSec)}
            />
          )}
          {temporal.targetRounds !== null && (
            <MetricRow
              label="Giri / rotazioni"
              value={String(temporal.targetRounds)}
            />
          )}
        </dl>
      )}

      {hasIntervalSummary && (
        <div
          data-testid={`${testIdPrefix}-emom-interval-summary`}
          className="rounded-lg bg-zinc-950/70 border border-zinc-800 px-2.5 py-2 space-y-0.5"
        >
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
            Dati cumulativi intervallo
          </p>
          <dl className="divide-y divide-zinc-800/70">
            {temporal.knownOccupiedWorkSecSum !== null && (
              <MetricRow
                label="Lavoro noto (somma)"
                value={formatSeconds(temporal.knownOccupiedWorkSecSum)}
                testId={`${testIdPrefix}-emom-known-work-sum`}
              />
            )}
            {temporal.intervalOccupiedWorkSec !== null && (
              <MetricRow
                label="Tempo occupato"
                value={formatSeconds(temporal.intervalOccupiedWorkSec)}
                testId={`${testIdPrefix}-emom-interval-occupied`}
              />
            )}
            {temporal.intervalResidualRestSec !== null && (
              <MetricRow
                label="Recupero residuo"
                value={formatSeconds(temporal.intervalResidualRestSec)}
                testId={`${testIdPrefix}-emom-interval-rest`}
              />
            )}
          </dl>
        </div>
      )}

      {hasMovements && (
        <div
          data-testid={`${testIdPrefix}-emom-movements-timing`}
          className="space-y-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-zinc-400">
            <span className="font-bold uppercase tracking-wider">
              Tempi per movimento
            </span>
            <span className="tabular-nums">
              Valutabili: {temporal.evaluableMovementsCount} · Non valutabili:{' '}
              {temporal.notEvaluableMovementsCount}
            </span>
          </div>

          <ul className="space-y-1.5">
            {temporal.movements.map(mov => {
              const unitLabel =
                mov.prescriptionUnit !== null
                  ? PRESCRIPTION_UNIT_LABELS[mov.prescriptionUnit] ?? mov.prescriptionUnit
                  : null;
              const statusBadge =
                mov.evaluability === 'not_evaluable'
                  ? {
                      text: 'Non valutabile',
                      cls: 'bg-zinc-800 text-zinc-300 border-zinc-700'
                    }
                  : mov.isWithinWindow === false
                  ? {
                      text: 'Oltre finestra',
                      cls: 'bg-red-500/15 text-red-200 border-red-500/35'
                    }
                  : {
                      text: 'Entro finestra',
                      cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35'
                    };

              return (
                <li
                  key={`${mov.variantId}-${mov.index}`}
                  data-testid={`${testIdPrefix}-emom-movement-${mov.index}`}
                  className="rounded-lg bg-zinc-950/70 border border-zinc-800 px-2.5 py-2 space-y-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-zinc-100 leading-tight truncate">
                        {mov.name}
                      </p>
                      {unitLabel && (
                        <p className="text-[10px] text-zinc-400">
                          Unità: {unitLabel}
                        </p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${statusBadge.cls}`}
                    >
                      {statusBadge.text}
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[10px] pt-0.5">
                    <div className="flex items-baseline justify-between gap-1">
                      <dt className="text-zinc-400">Finestra</dt>
                      <dd className="text-zinc-200 tabular-nums">
                        {formatSeconds(mov.availableWorkWindowSec)}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                      <dt className="text-zinc-400">Lavoro</dt>
                      <dd className="text-zinc-200 tabular-nums">
                        {mov.occupiedWorkSec !== null
                          ? formatSeconds(mov.occupiedWorkSec)
                          : 'Non valutabile'}
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-1">
                      <dt className="text-zinc-400">Recupero</dt>
                      <dd className="text-zinc-200 tabular-nums">
                        {mov.residualRestSec !== null
                          ? formatSeconds(mov.residualRestSec)
                          : 'Non valutabile'}
                      </dd>
                    </div>
                    {mov.exceededBySec !== null && mov.exceededBySec > 0 && (
                      <div className="flex items-baseline justify-between gap-1">
                        <dt className="text-red-300">Eccedenza</dt>
                        <dd className="text-red-200 font-semibold tabular-nums">
                          +{formatSeconds(mov.exceededBySec)}
                        </dd>
                      </div>
                    )}
                  </dl>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
};

const TemporalDetailsSection: React.FC<{
  temporal: MetconUiTemporalFeasibility;
  testIdPrefix: string;
}> = ({ temporal, testIdPrefix }) => {
  const showOwnSummary = temporal.displayTier === 'detail';
  const isCertified = temporal.semanticState === 'certified_window';

  return (
    <section
      data-testid={`${testIdPrefix}-details-temporal`}
      className="space-y-1.5"
    >
      <div className="flex items-center gap-1.5">
        {isCertified ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        ) : (
          <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        )}
        <h4 className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
          Valutazione temporale
        </h4>
      </div>

      {showOwnSummary && (
        <div
          data-testid={`${testIdPrefix}-temporal-detail-status`}
          data-temporal-status={temporal.status}
          data-temporal-semantic-state={temporal.semanticState}
          className={`rounded-lg border px-2.5 py-2 text-[11px] space-y-0.5 ${
            isCertified
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-100'
              : 'bg-zinc-950/70 border-zinc-800 text-zinc-300'
          }`}
        >
          <p className="font-semibold">{temporal.badgeLabel}</p>
          <p className="leading-snug opacity-90">{temporal.summary}</p>
        </div>
      )}

      {temporal.protocolType === 'emom' ? (
        <EmomTemporalDetails temporal={temporal} testIdPrefix={testIdPrefix} />
      ) : (
        <dl className="divide-y divide-zinc-800/80">
          {temporal.durationMin !== null && (
            <MetricRow
              label="Durata finestra"
              value={`${temporal.durationMin} min`}
            />
          )}
          {temporal.timeCapSec !== null && (
            <MetricRow
              label="Time cap massimo"
              value={formatSeconds(temporal.timeCapSec)}
            />
          )}
          {temporal.targetRounds !== null && (
            <MetricRow
              label="Giri target"
              value={String(temporal.targetRounds)}
            />
          )}
        </dl>
      )}
    </section>
  );
};

interface MetconDiagnosticsDetailsPanelProps {
  diagnostics: MetconUiDiagnosticsState;
  testIdPrefix: string;
  isOpen: boolean;
  onToggle: () => void;
  triggerId: string;
  panelId: string;
  hasUnsupportedFormatsNotice: boolean;
}

export const MetconDiagnosticsDetailsPanel: React.FC<
  MetconDiagnosticsDetailsPanelProps
> = ({
  diagnostics,
  testIdPrefix,
  isOpen,
  onToggle,
  triggerId,
  panelId,
  hasUnsupportedFormatsNotice
}) => {
  const coherence = diagnostics.protocolCoherence;
  const temporal = diagnostics.temporalFeasibility;
  const hasPrimaryTemporalViolation = temporal?.displayTier === 'primary';
  const filteredRationale = coherence
    ? coherence.rationale
        .map(entry =>
          formatProtocolRationaleForUser(
            entry,
            hasUnsupportedFormatsNotice,
            Boolean(hasPrimaryTemporalViolation)
          )
        )
        .filter((entry): entry is string => entry !== null)
    : [];
  const displayNotes = getDisplayableAdditionalNotes(diagnostics.additionalNotes);
  const hint = getDetailHintLabel(diagnostics);

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 overflow-hidden">
      <button
        id={triggerId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        data-testid={`${testIdPrefix}-diagnostics-details-toggle`}
        onClick={onToggle}
        className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left text-[11px] font-semibold text-zinc-200 hover:bg-zinc-800/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/80 focus-visible:ring-inset"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <Info className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span className="truncate">Dettagli analisi</span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {!isOpen && hint && (
            <span className={`text-[10px] font-medium ${hint.toneClass}`}>
              {hint.text}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-zinc-400 transition-transform duration-150 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      {isOpen && (
        <div
          id={panelId}
          role="region"
          aria-labelledby={triggerId}
          data-testid={`${testIdPrefix}-diagnostics-details`}
          className="px-3 pb-3 pt-2 border-t border-zinc-800/80 space-y-3"
        >
          {/* Esito generazione sintetico */}
          <section className="space-y-0.5">
            <h4 className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
              Esito generazione
            </h4>
            <p className="text-[11px] text-zinc-200 font-medium">
              {diagnostics.generationOutcome.label}
            </p>
            {diagnostics.generationOutcome.isComplete && (
              <p className="text-[10px] text-zinc-400 leading-snug">
                Indica che la proposta è stata generata; non certifica da solo la
                piena aderenza dello stimolo né l’adeguatezza fisiologica.
              </p>
            )}
          </section>

          {/* Coerenza profilo */}
          {coherence && (
            <section
              data-testid={`${testIdPrefix}-details-coherence`}
              className="space-y-1.5"
            >
              <div className="flex items-center gap-1.5">
                {coherence.compatibility === 'aligned' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <Info className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                )}
                <h4 className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                  Coerenza del profilo
                </h4>
              </div>

              {coherence.displayTier === 'detail' && (
                <div
                  data-testid={`${testIdPrefix}-protocol-coherence-aligned`}
                  data-compatibility={coherence.compatibility}
                  className="rounded-lg border bg-emerald-500/10 border-emerald-500/25 text-emerald-100 px-2.5 py-2 text-[11px] space-y-0.5"
                >
                  <p className="font-semibold">{coherence.badgeLabel}</p>
                  <p className="leading-snug opacity-90">{coherence.summary}</p>
                </div>
              )}

              <dl className="divide-y divide-zinc-800/80">
                <MetricRow label="Profilo" value={coherence.profileLabel} />
                <MetricRow
                  label="Formato"
                  value={`${coherence.selectedFormatLabel} (${coherence.protocolFamilyLabel})`}
                />
                <MetricRow
                  label="Carattere lavoro/recupero"
                  value={coherence.workRestCharacterLabel}
                />
                <MetricRow
                  label="Preferenza formato"
                  value={
                    coherence.isPreferredSupportedFormat
                      ? 'Tra i preferiti del profilo'
                      : 'Fuori dai preferiti del profilo'
                  }
                />
              </dl>

              {filteredRationale.length > 0 && (
                <ul className="space-y-1 pt-0.5 text-[11px] text-zinc-300 list-disc pl-4">
                  {filteredRationale.map((item, idx) => (
                    <li key={idx} className="leading-snug">
                      {item}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Fattibilità temporale */}
          {temporal && (
            <TemporalDetailsSection
              temporal={temporal}
              testIdPrefix={testIdPrefix}
            />
          )}

          {/* Note aggiuntive */}
          {displayNotes.length > 0 && (
            <section
              data-testid={`${testIdPrefix}-details-notes`}
              className="space-y-1"
            >
              <h4 className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                Note aggiuntive
              </h4>
              <ul className="space-y-1 text-[11px] text-zinc-300 list-disc pl-4">
                {displayNotes.map((note, idx) => (
                  <li key={idx} className="leading-snug">
                    {note}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
};

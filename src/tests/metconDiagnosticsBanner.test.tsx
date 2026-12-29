// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  ContinuousTemporalFeasibilityReport,
  EmomTemporalFeasibilityReport,
  MetconProtocolProfileCoherenceReport
} from '../types/metconEngine';
import { MetconGenerationDiagnosticsBanner } from '../components/MetconGenerationOptionsPanel';
import {
  generateRandomMetcon,
  type GeneratedMetcon
} from '../utils/metconGenerator';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import {
  extractMetconUiDiagnostics,
  METCON_STALE_OPTIONS_MESSAGE,
  type MetconUiDiagnosticsState
} from '../utils/metconUiOptions';

function makeBaseGeneratedMetcon(overrides?: Partial<GeneratedMetcon>): GeneratedMetcon {
  return {
    id: 'metcon_banner_test',
    title: 'Banner Test METCON',
    type: 'amrap',
    durationMin: 12,
    timeCapSec: 720,
    functionalMovements: [],
    allMovements: [],
    instructions: 'Esegui il lavoro indicato.',
    status: 'complete',
    ...overrides
  };
}

function makeCoherence(
  overrides?: Partial<MetconProtocolProfileCoherenceReport>
): MetconProtocolProfileCoherenceReport {
  return {
    profileId: 'aerobic_endurance',
    workRestCharacter: 'continuous_sustainable',
    selectedFormat: 'amrap',
    protocolFamily: 'continuous',
    compatibility: 'aligned',
    satisfiesWorkRestCharacter: true,
    isPreferredSupportedFormat: true,
    excludedUnsupportedPreferredFormats: [],
    engineCapabilityLimit: null,
    summary:
      'AMRAP supporta lavoro continuo e pacing sostenibile (continuous_sustainable).',
    rationale: [
      'AMRAP supporta lavoro continuo e pacing sostenibile (continuous_sustainable).'
    ],
    ...overrides
  };
}

function makeEmomTemporal(
  overrides?: Partial<EmomTemporalFeasibilityReport>
): EmomTemporalFeasibilityReport {
  return {
    protocolType: 'emom',
    status: 'evaluable',
    emomMode: 'all_movements',
    isModeLegacyFallback: false,
    intervalSec: 60,
    movementsCount: 2,
    targetRounds: 4,
    totalIntervals: 4,
    totalDurationSec: 240,
    availableWorkWindowSecPerMovement: 30,
    intervalAvailableWorkWindowSec: 60,
    intervalOccupiedWorkSec: 45,
    intervalResidualRestSec: 15,
    knownOccupiedWorkSecSum: 45,
    movements: [
      {
        index: 0,
        variantId: 'plank',
        name: 'Plank',
        prescriptionUnit: 'secondi',
        intervalSec: 60,
        availableWorkWindowSec: 30,
        occupiedWorkSec: 30,
        residualRestSec: 0,
        isWithinWindow: true,
        exceededBySec: 0,
        evaluability: 'evaluable',
        note: 'Limite esatto della finestra.'
      },
      {
        index: 1,
        variantId: 'hollow_hold',
        name: 'Hollow Hold',
        prescriptionUnit: 'secondi',
        intervalSec: 60,
        availableWorkWindowSec: 30,
        occupiedWorkSec: 15,
        residualRestSec: 15,
        isWithinWindow: true,
        exceededBySec: null,
        evaluability: 'evaluable',
        note: 'Entro la finestra.'
      }
    ],
    verifiedMovements: ['Plank', 'Hollow Hold'],
    missingTimeMovements: [],
    temporalViolations: [],
    missingData: [],
    hasHardViolations: false,
    isCertifiedFeasible: true,
    rationale: [],
    ...overrides
  };
}

function makeContinuousTemporal(
  overrides?: Partial<ContinuousTemporalFeasibilityReport>
): ContinuousTemporalFeasibilityReport {
  return {
    protocolType: 'amrap',
    status: 'not_evaluable',
    durationMin: 12,
    timeCapSec: 720,
    temporalViolations: [],
    missingData: [],
    hasHardViolations: false,
    isCertifiedFeasible: false,
    rationale: [],
    ...overrides
  };
}

afterEach(() => {
  cleanup();
});

describe('FASE M.4.3.3.6 — MetconGenerationDiagnosticsBanner (3 livelli)', () => {
  it('1. generazione completata senza diagnostiche significative non renderizza alcun contenitore', () => {
    const { container: nullContainer } = render(
      <MetconGenerationDiagnosticsBanner diagnostics={null} />
    );
    expect(nullContainer.firstChild).toBeNull();

    const emptyCompleteState: MetconUiDiagnosticsState = {
      profileId: null,
      profileSource: undefined,
      filteredUnsupportedProfileFormats: [],
      generationOutcome: {
        status: 'complete',
        isComplete: true,
        label: 'Proposta generata'
      },
      protocolCoherence: null,
      temporalFeasibility: null,
      engineCapabilityLimit: null,
      fallbackInfo: null,
      additionalNotes: []
    };

    const { container: emptyContainer } = render(
      <MetconGenerationDiagnosticsBanner diagnostics={emptyCompleteState} />
    );
    expect(emptyContainer.firstChild).toBeNull();
  });

  it('mostra avviso primario role="alert" quando la generazione non è completata', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({ status: 'insufficient_candidates' })
    );
    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    const primary = screen.getByTestId('test-diagnostics-primary');
    const alert = within(primary).getByTestId('test-generation-incomplete');
    expect(alert).toHaveAttribute('role', 'alert');
    expect(alert).toHaveTextContent(/Generazione non completata/i);
    expect(alert).toHaveTextContent(/Candidati insufficienti/i);
  });

  it('2. protocollo aligned non compare come avviso primario o secondario ma nei dettagli espandibili', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        profileId: 'aerobic_endurance',
        profileSource: 'explicit_user',
        protocolCoherence: makeCoherence({ compatibility: 'aligned' })
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    expect(screen.queryByTestId('test-diagnostics-primary')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('test-protocol-coherence-warning')
    ).not.toBeInTheDocument();

    const toggle = screen.getByTestId('test-diagnostics-details-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent(/Coerente/i);

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    const alignedCard = screen.getByTestId('test-protocol-coherence-aligned');
    expect(alignedCard).toHaveAttribute('data-compatibility', 'aligned');
    expect(alignedCard).toHaveTextContent(/Coerente con il profilo/i);
  });

  it('3. protocollo soft_mismatch è avvertenza secondaria e non incompatibilità primaria', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'for_time',
        profileId: 'aerobic_endurance',
        profileSource: 'explicit_user',
        protocolCoherence: makeCoherence({
          selectedFormat: 'for_time',
          compatibility: 'soft_mismatch',
          satisfiesWorkRestCharacter: false,
          isPreferredSupportedFormat: false
        })
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    expect(screen.queryByTestId('test-diagnostics-primary')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('test-protocol-incompatibility')
    ).not.toBeInTheDocument();

    const warning = screen.getByTestId('test-protocol-coherence-warning');
    expect(warning).toHaveAttribute('role', 'note');
    expect(warning).toHaveAttribute('data-compatibility', 'soft_mismatch');
    expect(warning).toHaveTextContent(/Coerenza parziale/i);
  });

  it('4 & 11. protocollo partial_approximation (power_sprint EMOM) mostra avvertenza secondaria e limitazione engine senza token grezzi', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'emom',
        profileId: 'power_sprint',
        profileSource: 'explicit_user',
        protocolCoherence: makeCoherence({
          profileId: 'power_sprint',
          workRestCharacter: 'short_burst_high_rest',
          selectedFormat: 'emom',
          protocolFamily: 'structured_interval',
          compatibility: 'partial_approximation',
          satisfiesWorkRestCharacter: false,
          engineCapabilityLimit:
            'Il motore corrente non implementa ancora un protocollo intervallato dedicato workSec/restSec ad ampio recupero (né Tabata 20"/10" è alattacido).'
        }),
        temporalFeasibility: makeEmomTemporal()
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    expect(screen.queryByTestId('test-diagnostics-primary')).not.toBeInTheDocument();
    const warning = screen.getByTestId('test-protocol-coherence-warning');
    expect(warning).toHaveAttribute('data-compatibility', 'partial_approximation');
    expect(warning).toHaveTextContent(/Approssimazione del profilo/i);
    expect(warning).toHaveTextContent(/non garantisce recuperi ampi/i);

    const limitCard = screen.getByTestId('test-engine-capability-limit');
    expect(limitCard).toHaveAttribute('role', 'note');
    expect(limitCard).toHaveTextContent(/Limite del generatore/i);
    expect(limitCard.textContent).not.toMatch(
      /workSec|restSec|short_burst_high_rest|alattacido|power_sprint/i
    );
  });

  it('5. protocollo incompatible mostra avviso primario role="alert" distinguendo generazione completata da compatibilità', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'for_time',
        status: 'complete',
        profileId: 'power_sprint',
        profileSource: 'explicit_user',
        protocolCoherence: makeCoherence({
          profileId: 'power_sprint',
          workRestCharacter: 'short_burst_high_rest',
          selectedFormat: 'for_time',
          protocolFamily: 'continuous',
          compatibility: 'incompatible',
          satisfiesWorkRestCharacter: false,
          engineCapabilityLimit:
            'Il motore corrente non dispone di un protocollo intervallato workSec/restSec.'
        })
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    const primary = screen.getByTestId('test-diagnostics-primary');
    const incompat = within(primary).getByTestId('test-protocol-incompatibility');
    expect(incompat).toHaveAttribute('role', 'alert');
    expect(incompat).toHaveAttribute('data-compatibility', 'incompatible');
    expect(incompat).toHaveTextContent(/Formato incompatibile con lo stimolo/i);
    expect(incompat).toHaveTextContent(/La proposta è stata generata, ma il formato non realizza lo stimolo richiesto/i);
    expect(incompat.textContent).not.toMatch(/short_burst_high_rest|power_sprint/);
  });

  it('6. fattibilità temporale certificata (EMOM evaluable) compare nei dettagli senza claim fisiologici', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'emom',
        temporalFeasibility: makeEmomTemporal()
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    expect(screen.queryByTestId('test-diagnostics-primary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('test-temporal-secondary')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('test-diagnostics-details-toggle'));
    const statusCard = screen.getByTestId('test-temporal-detail-status');
    expect(statusCard).toHaveAttribute('data-temporal-status', 'evaluable');
    expect(statusCard).toHaveAttribute(
      'data-temporal-semantic-state',
      'certified_window'
    );
    expect(statusCard).toHaveTextContent(/Finestra temporale verificata/i);
    expect(statusCard).toHaveTextContent(/Non certifica l’adeguatezza fisiologica/i);
  });

  it('7 & 14. fattibilità temporale parziale mostra livello secondario neutro e distingue 0 s da dato assente (null)', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'emom',
        temporalFeasibility: makeEmomTemporal({
          status: 'partially_evaluable',
          intervalOccupiedWorkSec: null,
          intervalResidualRestSec: null,
          knownOccupiedWorkSecSum: 30,
          isCertifiedFeasible: false,
          movements: [
            {
              index: 0,
              variantId: 'plank',
              name: 'Plank',
              prescriptionUnit: 'secondi',
              intervalSec: 60,
              availableWorkWindowSec: 30,
              occupiedWorkSec: 30,
              residualRestSec: 0,
              isWithinWindow: true,
              exceededBySec: 0,
              evaluability: 'evaluable',
              note: 'Limite esatto.'
            },
            {
              index: 1,
              variantId: 'air_squat',
              name: 'Air Squat',
              prescriptionUnit: 'ripetizioni',
              intervalSec: 60,
              availableWorkWindowSec: 30,
              occupiedWorkSec: null,
              residualRestSec: null,
              isWithinWindow: null,
              exceededBySec: null,
              evaluability: 'not_evaluable',
              note: 'Non valutabile.'
            }
          ],
          verifiedMovements: ['Plank'],
          missingTimeMovements: ['Air Squat']
        })
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    expect(screen.queryByTestId('test-diagnostics-primary')).not.toBeInTheDocument();
    const secondary = screen.getByTestId('test-temporal-secondary');
    expect(secondary).toHaveAttribute('role', 'note');
    expect(secondary).toHaveAttribute('data-temporal-status', 'partially_evaluable');
    expect(secondary).toHaveTextContent(/Valutazione temporale parziale/i);

    fireEvent.click(screen.getByTestId('test-diagnostics-details-toggle'));

    // Dati cumulativi: solo somma nota presente; occupato/residuo assenti non diventano 0 s
    expect(screen.getByTestId('test-emom-known-work-sum')).toHaveTextContent('30 s');
    expect(screen.queryByTestId('test-emom-interval-occupied')).not.toBeInTheDocument();
    expect(screen.queryByTestId('test-emom-interval-rest')).not.toBeInTheDocument();

    // Movimento 0: recupero residuo esplicito 0 s preservato
    const mov0 = screen.getByTestId('test-emom-movement-0');
    expect(mov0).toHaveTextContent('Entro finestra');
    expect(mov0).toHaveTextContent('30 s');
    expect(mov0).toHaveTextContent('0 s');

    // Movimento 1: null mostrato come "Non valutabile", mai 0 s
    const mov1 = screen.getByTestId('test-emom-movement-1');
    expect(mov1).toHaveTextContent('Non valutabile');
    expect(mov1.textContent).not.toMatch(/Lavoro\s*0 s|Recupero\s*0 s/i);
  });

  it('8. fattibilità not_evaluable per AMRAP compare solo nei dettagli espandibili e non è un errore', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'amrap',
        temporalFeasibility: makeContinuousTemporal({ protocolType: 'amrap' })
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    expect(screen.queryByTestId('test-diagnostics-primary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('test-diagnostics-secondary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('test-diagnostics-details')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('test-diagnostics-details-toggle'));
    const statusCard = screen.getByTestId('test-temporal-detail-status');
    expect(statusCard).toHaveAttribute('data-temporal-status', 'not_evaluable');
    expect(statusCard).toHaveTextContent(/Tempi per movimento non valutati/i);
    expect(statusCard).toHaveTextContent(/AMRAP/i);
    expect(statusCard.textContent).not.toMatch(/errore|violazione|incompatibil/i);
  });

  it('9. fattibilità not_evaluable per For Time compare solo nei dettagli e mostra i giri target', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'for_time',
        targetRounds: 5,
        temporalFeasibility: makeContinuousTemporal({
          protocolType: 'for_time',
          targetRounds: 5
        })
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    expect(screen.queryByTestId('test-diagnostics-primary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('test-diagnostics-secondary')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('test-diagnostics-details-toggle'));
    const temporalDetails = screen.getByTestId('test-details-temporal');
    expect(temporalDetails).toHaveTextContent(/Tempi per movimento non valutati/i);
    expect(temporalDetails).toHaveTextContent(/For Time/i);
    expect(temporalDetails).toHaveTextContent('5');
  });

  it('10. violazioni temporali EMOM compaiono come avviso primario role="alert" con lista delle violazioni', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'emom',
        temporalFeasibility: makeEmomTemporal({
          intervalOccupiedWorkSec: null,
          intervalResidualRestSec: null,
          knownOccupiedWorkSecSum: 64,
          hasHardViolations: true,
          isCertifiedFeasible: false,
          temporalViolations: [
            'Plank: 32s > 30s.',
            'Hollow Hold: 32s > 30s.'
          ]
        })
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    const violation = screen.getByTestId('test-temporal-violation');
    expect(violation).toHaveAttribute('role', 'alert');
    expect(violation).toHaveTextContent(/Violazione finestra EMOM/i);
    expect(violation).toHaveTextContent(/non costituisce una valutazione fisiologica/i);
    expect(violation).toHaveTextContent('Plank: 32s > 30s.');
    expect(violation).toHaveTextContent('Hollow Hold: 32s > 30s.');
  });

  it('12 & 13. sezione espandibile inizialmente chiusa, accessibile e operabile da tastiera', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'emom',
        temporalFeasibility: makeEmomTemporal()
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    const toggle = screen.getByTestId('test-diagnostics-details-toggle');
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle).toHaveAttribute('type', 'button');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const controlsId = toggle.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();

    // Focus + Enter/Space (native button click triggered by keyboard activation)
    toggle.focus();
    expect(document.activeElement).toBe(toggle);
    fireEvent.keyDown(toggle, { key: 'Enter' });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const region = screen.getByRole('region');
    expect(region).toHaveAttribute('id', controlsId);
    expect(region).toHaveAttribute('aria-labelledby', toggle.getAttribute('id'));

    fireEvent.keyDown(toggle, { key: ' ' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('15. nessuna duplicazione tra avvisi primari/secondari, limitazioni engine e dettagli; filtra note interne Pareto', () => {
    const coherenceSummary =
      'Incompatibilità strutturale: il profilo power_sprint richiede sforzi brevi.';
    const rawLimit =
      'Il motore corrente non dispone di un protocollo intervallato workSec/restSec.';
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'for_time',
        profileId: 'power_sprint',
        profileSource: 'explicit_user',
        selectionDiagnostics: {
          filteredUnsupportedProfileFormats: ['tabata']
        } as unknown as GeneratedMetcon['selectionDiagnostics'],
        protocolCoherence: makeCoherence({
          profileId: 'power_sprint',
          workRestCharacter: 'short_burst_high_rest',
          selectedFormat: 'for_time',
          protocolFamily: 'continuous',
          compatibility: 'incompatible',
          satisfiesWorkRestCharacter: false,
          isPreferredSupportedFormat: false,
          excludedUnsupportedPreferredFormats: ['tabata'],
          summary: coherenceSummary,
          engineCapabilityLimit: rawLimit,
          rationale: [
            coherenceSummary,
            'Formati preferiti dal profilo non generabili dal motore corrente: tabata.',
            'Formato selezionato (for_time) fuori dai formati preferiti del profilo "power_sprint".'
          ]
        }),
        reasons: [
          coherenceSummary,
          rawLimit,
          'Frontiera Pareto multidimensionale: 3 composizioni non dominate su 10 valutabili.',
          'Tie-break deterministico da seed su 2 composizioni Pareto non dominate.',
          'Nessun esercizio cardio incluso nella composizione selezionata: generato METCON puramente funzionale.'
        ]
      })
    );

    const { container } = render(
      <MetconGenerationDiagnosticsBanner diagnostics={diag} testIdPrefix="test" />
    );

    fireEvent.click(screen.getByTestId('test-diagnostics-details-toggle'));

    // Il limite engine appare una sola volta (nel livello secondario)
    const limitMatches = screen.getAllByText(
      /non dispone ancora di un protocollo dedicato a sforzi brevi/i
    );
    expect(limitMatches).toHaveLength(1);

    // Il riepilogo di incompatibilità appare una sola volta (nel livello primario)
    const incompatMatches = screen.getAllByText(/Incompatibilità strutturale:/i);
    expect(incompatMatches).toHaveLength(1);

    // Note interne dell'algoritmo non esposte; nota utente legittima mantenuta
    expect(container.textContent).not.toMatch(
      /Frontiera Pareto|Tie-break deterministico|workSec|short_burst_high_rest/i
    );
    expect(screen.getByTestId('test-details-notes')).toHaveTextContent(
      /Nessun esercizio cardio incluso/i
    );
  });
});

describe('FASE M.4.3.3.7-B1 — D3 notice e reset dettagli per revisione proposta', () => {
  it('mostra il messaggio D3 con role="note" e senza role="status" anche quando diagnostics è null', () => {
    render(
      <MetconGenerationDiagnosticsBanner
        diagnostics={null}
        hasStaleGenerationOptions={true}
        testIdPrefix="d3-only"
      />
    );

    const notice = screen.getByTestId('d3-only-stale-options-notice');
    expect(notice).toHaveAttribute('role', 'note');
    expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByTestId('d3-only-diagnostics-primary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('d3-only-diagnostics-secondary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('d3-only-diagnostics-details-toggle')).not.toBeInTheDocument();
  });

  it('non mostra il messaggio D3 quando hasStaleGenerationOptions è false o omesso', () => {
    const { container } = render(
      <MetconGenerationDiagnosticsBanner
        diagnostics={null}
        hasStaleGenerationOptions={false}
        testIdPrefix="d3-off"
      />
    );
    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId('d3-off-stale-options-notice')).not.toBeInTheDocument();
  });

  it('resetta isDetailsOpen solo quando cambia proposalRevision (incluso ciclo A -> B -> A)', () => {
    const buildDiag = (note: string) =>
      extractMetconUiDiagnostics(
        makeBaseGeneratedMetcon({
          profileId: 'aerobic_endurance',
          profileSource: 'explicit_user',
          protocolCoherence: makeCoherence({ compatibility: 'aligned' }),
          reasons: [note]
        })
      );

    const { rerender } = render(
      <MetconGenerationDiagnosticsBanner
        diagnostics={buildDiag('Nota iniziale.')}
        proposalRevision="prop-1"
        testIdPrefix="rev"
      />
    );

    const toggle = screen.getByTestId('rev-diagnostics-details-toggle');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // Nuovo oggetto diagnostics con stessa proposalRevision e nota aggiornata: resta aperto
    rerender(
      <MetconGenerationDiagnosticsBanner
        diagnostics={buildDiag('Nota aggiornata senza cambio proposta.')}
        proposalRevision="prop-1"
        testIdPrefix="rev"
      />
    );
    expect(screen.getByTestId('rev-diagnostics-details-toggle')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByTestId('rev-details-notes')).toHaveTextContent(
      /Nota aggiornata senza cambio proposta/i
    );

    // Cambio proposalRevision: chiude automaticamente il pannello dettagli
    rerender(
      <MetconGenerationDiagnosticsBanner
        diagnostics={buildDiag('Nuova proposta 2.')}
        proposalRevision="prop-2"
        testIdPrefix="rev"
      />
    );
    expect(screen.getByTestId('rev-diagnostics-details-toggle')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByRole('region')).not.toBeInTheDocument();

    // Ritorno alla revisione prop-1 senza riaprire: resta chiuso (nessuno stato stale A -> B -> A)
    rerender(
      <MetconGenerationDiagnosticsBanner
        diagnostics={buildDiag('Nota iniziale.')}
        proposalRevision="prop-1"
        testIdPrefix="rev"
      />
    );
    expect(screen.getByTestId('rev-diagnostics-details-toggle')).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });

  it('mostra D3 insieme a diagnostiche attive senza duplicare avvisi né usare role="status"', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        profileId: 'aerobic_endurance',
        profileSource: 'explicit_user',
        protocolCoherence: makeCoherence({ compatibility: 'aligned' })
      })
    );

    render(
      <MetconGenerationDiagnosticsBanner
        diagnostics={diag}
        hasStaleGenerationOptions={true}
        proposalRevision={1}
        testIdPrefix="combo"
      />
    );

    const notice = screen.getByTestId('combo-stale-options-notice');
    expect(notice).toHaveAttribute('role', 'note');
    expect(notice).toHaveTextContent(METCON_STALE_OPTIONS_MESSAGE);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByTestId('combo-profile-source')).toBeInTheDocument();
    expect(screen.getByTestId('combo-diagnostics-details-toggle')).toBeInTheDocument();
  });

  it('MCP-3-D: visualizza esattamente una volta la nota informativa EMOM all_movements 6 movimenti in Dettagli analisi senza bloccare l esito', () => {
    const fullGym = createMetconInventoryFromPreset('full_gym');
    const gen = generateRandomMetcon({
      variants: INITIAL_EXERCISE_VARIANTS,
      inventory: fullGym,
      preferredType: 'emom',
      emomMode: 'all_movements',
      emomIntervalSec: 60,
      functionalCount: 6,
      cardioPolicy: 'prohibited',
      durationMin: 12,
      seed: 'mcp3d-ui-banner-all6'
    });
    expect(gen.status).toBe('complete');

    const diag = extractMetconUiDiagnostics(gen);
    expect(diag).not.toBeNull();
    expect(diag?.generationOutcome.isComplete).toBe(true);

    render(
      <MetconGenerationDiagnosticsBanner
        diagnostics={diag}
        proposalRevision="mcp3d-all6"
        testIdPrefix="mcp3d"
      />
    );

    const toggle = screen.getByTestId('mcp3d-diagnostics-details-toggle');
    fireEvent.click(toggle);

    const notesSection = screen.getByTestId('mcp3d-details-notes');
    const matchingItems = within(notesSection)
      .getAllByRole('listitem')
      .filter(el =>
        el.textContent?.includes('Nota informativa EMOM (all_movements con 6 movimenti)')
      );
    expect(matchingItems).toHaveLength(1);
    expect(matchingItems[0]).toHaveTextContent('10 s');
    expect(matchingItems[0].textContent).not.toMatch(/pericolos|non sicur|arresto automatico/i);

    const detailsRegion = screen.getByTestId('mcp3d-diagnostics-details');
    expect(detailsRegion).toHaveTextContent('Finestra per movimento');
    expect(detailsRegion).toHaveTextContent('10 s');
  });

  it('MCP-3-D: il pannello temporale con timeCapSec non dichiara arresto automatico live', () => {
    const diag = extractMetconUiDiagnostics(
      makeBaseGeneratedMetcon({
        type: 'for_time',
        durationMin: 12,
        timeCapSec: 720,
        temporalFeasibility: makeContinuousTemporal({
          protocolType: 'for_time',
          durationMin: 12,
          timeCapSec: 720
        })
      })
    );
    expect(diag).not.toBeNull();

    render(
      <MetconGenerationDiagnosticsBanner
        diagnostics={diag}
        proposalRevision="mcp3d-cap"
        testIdPrefix="cap"
      />
    );
    fireEvent.click(screen.getByTestId('cap-diagnostics-details-toggle'));
    const temporalSection = screen.getByTestId('cap-details-temporal');
    expect(temporalSection).toHaveTextContent('Time cap massimo');
    expect(temporalSection).toHaveTextContent('720 s');
    expect(temporalSection.textContent).not.toMatch(/arresto automatico|interromp/i);
  });
});


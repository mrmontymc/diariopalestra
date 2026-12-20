import { describe, expect, it } from 'vitest';
import {
  formatMetconGenerationFeedback,
  type MetconGeneratorStatus
} from '../utils/metconFeedback';
import { getMetconInventoryBlockMessage } from '../utils/metconInventoryLabels';

const ALL_STATUSES: MetconGeneratorStatus[] = [
  'complete',
  'inventory_unspecified',
  'inventory_invalid',
  'inventory_conflicting',
  'insufficient_candidates',
  'missing_cardio',
  'invalid_options'
];

const FORBIDDEN_DIAGNOSTIC_SUBSTRINGS = [
  'unspecified',
  'inventory_unspecified',
  'inventory_invalid',
  'inventory_conflicting',
  'insufficient_candidates',
  'missing_cardio',
  'invalid_options',
  'options.inventory',
  'availableEquipment',
  'availableEnvironment',
  'reasons'
];

describe('M.3.2.7.2 — T1 & T2: Formatter centralizzato feedback METCON', () => {
  it('T1: mappa in modo deterministico e puro tutti gli stati di generazione METCON', () => {
    const complete = formatMetconGenerationFeedback('complete');
    expect(complete).toEqual({
      status: 'complete',
      isError: false,
      title: 'Nessun feedback di errore',
      message: '',
      tone: 'none',
      requiresInventoryConfiguration: false
    });

    const unspecified = formatMetconGenerationFeedback('inventory_unspecified');
    expect(unspecified).toEqual({
      status: 'inventory_unspecified',
      isError: true,
      title: 'Inventario non configurato',
      message: getMetconInventoryBlockMessage('inventory_unspecified'),
      tone: 'warning',
      requiresInventoryConfiguration: true
    });

    const invalid = formatMetconGenerationFeedback('inventory_invalid');
    expect(invalid).toEqual({
      status: 'inventory_invalid',
      isError: true,
      title: 'Inventario non valido',
      message: getMetconInventoryBlockMessage('inventory_invalid'),
      tone: 'error',
      requiresInventoryConfiguration: true
    });

    const conflicting = formatMetconGenerationFeedback('inventory_conflicting');
    expect(conflicting).toEqual({
      status: 'inventory_conflicting',
      isError: true,
      title: 'Disponibilità in conflitto',
      message: getMetconInventoryBlockMessage('inventory_conflicting'),
      tone: 'error',
      requiresInventoryConfiguration: true
    });

    const insufficient = formatMetconGenerationFeedback('insufficient_candidates');
    expect(insufficient).toEqual({
      status: 'insufficient_candidates',
      isError: true,
      title: 'Esercizi insufficienti',
      message:
        'Il catalogo non contiene abbastanza movimenti compatibili con i criteri selezionati.',
      tone: 'error',
      requiresInventoryConfiguration: false
    });

    const missingCardio = formatMetconGenerationFeedback('missing_cardio');
    expect(missingCardio).toEqual({
      status: 'missing_cardio',
      isError: true,
      title: 'Cardio non disponibile',
      message:
        'Non è stato trovato un movimento cardio compatibile con i requisiti della generazione.',
      tone: 'error',
      requiresInventoryConfiguration: false
    });

    const invalidOpts = formatMetconGenerationFeedback('invalid_options');
    expect(invalidOpts).toEqual({
      status: 'invalid_options',
      isError: true,
      title: 'Parametri non validi',
      message: 'Le opzioni selezionate non consentono una generazione valida.',
      tone: 'error',
      requiresInventoryConfiguration: false
    });

    // Purità e assenza di side effect su chiamate ripetute
    for (const status of ALL_STATUSES) {
      expect(formatMetconGenerationFeedback(status)).toEqual(
        formatMetconGenerationFeedback(status)
      );
      expect(Object.isFrozen(formatMetconGenerationFeedback(status))).toBe(true);
    }

    // Fallback difensivo su stato sconosciuto senza esporre lo stato grezzo
    const unknown = formatMetconGenerationFeedback('internal_raw_error_token');
    expect(unknown.isError).toBe(true);
    expect(unknown.tone).toBe('error');
    expect(unknown.requiresInventoryConfiguration).toBe(false);
    expect(unknown.title).not.toContain('internal_raw_error_token');
    expect(unknown.message).not.toContain('internal_raw_error_token');
  });

  it('T2: non espone mai token diagnostici interni in title o message', () => {
    for (const status of ALL_STATUSES) {
      const fb = formatMetconGenerationFeedback(status);
      const combined = `${fb.title} ${fb.message}`;
      for (const forbidden of FORBIDDEN_DIAGNOSTIC_SUBSTRINGS) {
        expect(combined.toLowerCase()).not.toContain(forbidden.toLowerCase());
      }
      if (fb.isError) {
        expect(fb.title.trim().length).toBeGreaterThan(0);
        expect(fb.message.trim().length).toBeGreaterThan(0);
      }
    }
  });
});

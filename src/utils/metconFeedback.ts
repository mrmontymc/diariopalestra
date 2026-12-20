import type { GeneratedMetcon } from './metconGenerator';
import { getMetconInventoryBlockMessage } from './metconInventoryLabels';

export type MetconGeneratorStatus = GeneratedMetcon['status'];
export type MetconFeedbackTone = 'none' | 'warning' | 'error';

export interface MetconGenerationFeedback {
  readonly status: MetconGeneratorStatus;
  readonly isError: boolean;
  readonly title: string;
  readonly message: string;
  readonly tone: MetconFeedbackTone;
  readonly requiresInventoryConfiguration: boolean;
}

const FEEDBACK_BY_STATUS: Readonly<Record<MetconGeneratorStatus, MetconGenerationFeedback>> =
  Object.freeze({
    complete: Object.freeze({
      status: 'complete',
      isError: false,
      title: 'Nessun feedback di errore',
      message: '',
      tone: 'none',
      requiresInventoryConfiguration: false,
    }),
    inventory_unspecified: Object.freeze({
      status: 'inventory_unspecified',
      isError: true,
      title: 'Inventario non configurato',
      message: getMetconInventoryBlockMessage('inventory_unspecified'),
      tone: 'warning',
      requiresInventoryConfiguration: true,
    }),
    inventory_invalid: Object.freeze({
      status: 'inventory_invalid',
      isError: true,
      title: 'Inventario non valido',
      message: getMetconInventoryBlockMessage('inventory_invalid'),
      tone: 'error',
      requiresInventoryConfiguration: true,
    }),
    inventory_conflicting: Object.freeze({
      status: 'inventory_conflicting',
      isError: true,
      title: 'Disponibilità in conflitto',
      message: getMetconInventoryBlockMessage('inventory_conflicting'),
      tone: 'error',
      requiresInventoryConfiguration: true,
    }),
    insufficient_candidates: Object.freeze({
      status: 'insufficient_candidates',
      isError: true,
      title: 'Esercizi insufficienti',
      message:
        'Il catalogo non contiene abbastanza movimenti compatibili con i criteri selezionati.',
      tone: 'error',
      requiresInventoryConfiguration: false,
    }),
    missing_cardio: Object.freeze({
      status: 'missing_cardio',
      isError: true,
      title: 'Cardio non disponibile',
      message:
        'Non è stato trovato un movimento cardio compatibile con i requisiti della generazione.',
      tone: 'error',
      requiresInventoryConfiguration: false,
    }),
    invalid_options: Object.freeze({
      status: 'invalid_options',
      isError: true,
      title: 'Parametri non validi',
      message: 'Le opzioni selezionate non consentono una generazione valida.',
      tone: 'error',
      requiresInventoryConfiguration: false,
    }),
  });

const UNKNOWN_STATUS_FALLBACK: MetconGenerationFeedback = Object.freeze({
  status: 'insufficient_candidates',
  isError: true,
  title: 'Generazione non riuscita',
  message: 'Impossibile generare un circuito compatibile con i criteri correnti.',
  tone: 'error',
  requiresInventoryConfiguration: false,
});

function isKnownMetconGeneratorStatus(
  status: string | undefined
): status is MetconGeneratorStatus {
  return (
    typeof status === 'string' &&
    Object.prototype.hasOwnProperty.call(FEEDBACK_BY_STATUS, status)
  );
}

/**
 * Pure, deterministic formatter translating METCON generator statuses
 * into user-facing Italian feedback without exposing internal diagnostic strings.
 */
export function formatMetconGenerationFeedback(
  status: MetconGeneratorStatus | string | undefined
): MetconGenerationFeedback {
  if (isKnownMetconGeneratorStatus(status)) {
    return FEEDBACK_BY_STATUS[status];
  }
  return UNKNOWN_STATUS_FALLBACK;
}

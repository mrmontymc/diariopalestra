import type {
  MetconEnvironmentRequirement,
  MetconEquipmentToken,
  MetconUserInventory,
} from '../types/workout';
import {
  METCON_ENVIRONMENT_REQUIREMENTS,
  METCON_EQUIPMENT_TOKENS,
} from './metconCatalog';
import {
  METCON_INVENTORY_PRESETS,
  normalizeMetconUserInventory,
  type OfficialMetconInventoryPresetId,
} from './metconInventory';

export type MetconInventoryEquipmentGroupId =
  | 'free_weights'
  | 'bodyweight_structures'
  | 'cardio_ergs';

export interface MetconInventoryEquipmentGroupMeta {
  readonly id: MetconInventoryEquipmentGroupId;
  readonly labelIt: string;
}

export interface MetconEquipmentLabelItem {
  readonly token: MetconEquipmentToken;
  readonly labelIt: string;
  readonly group: MetconInventoryEquipmentGroupId;
}

export interface MetconEnvironmentLabelItem {
  readonly token: MetconEnvironmentRequirement;
  readonly labelIt: string;
  readonly descriptionIt: string;
}

export interface MetconEquipmentLabelGroup {
  readonly id: MetconInventoryEquipmentGroupId;
  readonly labelIt: string;
  readonly items: readonly MetconEquipmentLabelItem[];
}

export const METCON_EQUIPMENT_GROUP_ORDER: readonly MetconInventoryEquipmentGroupMeta[] =
  Object.freeze([
    Object.freeze({ id: 'free_weights', labelIt: 'Pesi liberi' }),
    Object.freeze({ id: 'bodyweight_structures', labelIt: 'Corpo libero e strutture' }),
    Object.freeze({ id: 'cardio_ergs', labelIt: 'Cardio ed ergometri' }),
  ]);

export const METCON_ENVIRONMENT_SECTION_LABEL_IT = 'Spazio e supporti ambientali';

const EQUIPMENT_META_BY_TOKEN: Record<
  MetconEquipmentToken,
  { readonly labelIt: string; readonly group: MetconInventoryEquipmentGroupId }
> = {
  bilanciere: { labelIt: 'Bilanciere', group: 'free_weights' },
  manubri: { labelIt: 'Manubri', group: 'free_weights' },
  kettlebell: { labelIt: 'Kettlebell', group: 'free_weights' },
  med_ball: { labelIt: 'Palla medica', group: 'free_weights' },
  sandbag_o_dball: { labelIt: 'Sandbag o D-Ball', group: 'free_weights' },
  sbarra: { labelIt: 'Sbarra per trazioni', group: 'bodyweight_structures' },
  corda: { labelIt: 'Corda per saltare', group: 'bodyweight_structures' },
  parallele: { labelIt: 'Parallele', group: 'bodyweight_structures' },
  anelli: { labelIt: 'Anelli ginnici', group: 'bodyweight_structures' },
  box_plyo: { labelIt: 'Box pliometrico', group: 'bodyweight_structures' },
  vogatore: { labelIt: 'Vogatore', group: 'cardio_ergs' },
  air_bike: { labelIt: 'Air Bike', group: 'cardio_ergs' },
  skierg: { labelIt: 'SkiErg', group: 'cardio_ergs' },
  tapis_roulant: { labelIt: 'Tapis roulant', group: 'cardio_ergs' },
  curved_treadmill: { labelIt: 'Tapis roulant curvo', group: 'cardio_ergs' },
};

const ENVIRONMENT_META_BY_TOKEN: Record<
  MetconEnvironmentRequirement,
  { readonly labelIt: string; readonly descriptionIt: string }
> = {
  wall_support: {
    labelIt: 'Parete di supporto',
    descriptionIt: 'Necessaria per movimenti in appoggio al muro come HSPU e Wall Walk.',
  },
  wall_target: {
    labelIt: 'Bersaglio a parete',
    descriptionIt: 'Utile per lanci come i Wall Ball a quota fissa.',
  },
  elevated_surface: {
    labelIt: 'Superficie rialzata',
    descriptionIt: 'Necessaria per esercizi su rialzo, step-up o appoggi sopraelevati.',
  },
  linear_space: {
    labelIt: 'Spazio lineare',
    descriptionIt: 'Utile per corsa, shuttle run, affondi camminati e trasporti.',
  },
};

export const METCON_EQUIPMENT_LABELS: readonly MetconEquipmentLabelItem[] = Object.freeze(
  METCON_EQUIPMENT_TOKENS.map(token =>
    Object.freeze({
      token,
      labelIt: EQUIPMENT_META_BY_TOKEN[token].labelIt,
      group: EQUIPMENT_META_BY_TOKEN[token].group,
    })
  )
);

export const METCON_EQUIPMENT_GROUPS: readonly MetconEquipmentLabelGroup[] = Object.freeze(
  METCON_EQUIPMENT_GROUP_ORDER.map(groupMeta =>
    Object.freeze({
      id: groupMeta.id,
      labelIt: groupMeta.labelIt,
      items: Object.freeze(
        METCON_EQUIPMENT_LABELS.filter(item => item.group === groupMeta.id)
      ),
    })
  )
);

export const METCON_ENVIRONMENT_LABELS: readonly MetconEnvironmentLabelItem[] = Object.freeze(
  METCON_ENVIRONMENT_REQUIREMENTS.map(token =>
    Object.freeze({
      token,
      labelIt: ENVIRONMENT_META_BY_TOKEN[token].labelIt,
      descriptionIt: ENVIRONMENT_META_BY_TOKEN[token].descriptionIt,
    })
  )
);

export function getMetconEquipmentLabel(token: MetconEquipmentToken): string {
  return EQUIPMENT_META_BY_TOKEN[token].labelIt;
}

export function getMetconEnvironmentLabel(token: MetconEnvironmentRequirement): string {
  return ENVIRONMENT_META_BY_TOKEN[token].labelIt;
}

export interface MetconInventorySummaryInfo {
  readonly stateKind: 'unspecified' | 'preset' | 'custom' | 'invalid';
  readonly badgeLabel: string;
  readonly detailLabel: string;
  readonly equipmentCount: number;
  readonly environmentCount: number;
  readonly presetId: OfficialMetconInventoryPresetId | 'custom' | null;
}

function formatCountLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function formatMetconInventorySummary(
  inventory: MetconUserInventory | undefined | null
): MetconInventorySummaryInfo {
  if (
    !inventory ||
    (inventory.availabilityState !== 'unspecified' &&
      inventory.availabilityState !== 'specified')
  ) {
    return {
      stateKind: 'invalid',
      badgeLabel: 'Non valido',
      detailLabel: 'Configurazione inventario non valida: seleziona un preset o personalizza e salva.',
      equipmentCount: 0,
      environmentCount: 0,
      presetId: null,
    };
  }

  const normalized = normalizeMetconUserInventory(inventory);
  if (
    normalized.hadInvalidFields ||
    normalized.invalidEquipmentTokens.length > 0 ||
    normalized.invalidEnvironmentTokens.length > 0
  ) {
    return {
      stateKind: 'invalid',
      badgeLabel: 'Non valido',
      detailLabel: 'Configurazione inventario incompleta o incoerente: verifica e salva.',
      equipmentCount: normalized.inventory.availableEquipment?.length ?? 0,
      environmentCount: normalized.inventory.availableEnvironment?.length ?? 0,
      presetId: normalized.inventory.presetId,
    };
  }

  const resolved = normalized.inventory;
  if (resolved.availabilityState === 'unspecified') {
    return {
      stateKind: 'unspecified',
      badgeLabel: 'Non configurato',
      detailLabel: 'Attrezzatura e ambiente non ancora dichiarati.',
      equipmentCount: 0,
      environmentCount: 0,
      presetId: null,
    };
  }

  const eqCount = resolved.availableEquipment?.length ?? 0;
  const envCount = resolved.availableEnvironment?.length ?? 0;

  if (!resolved.isCustomized && resolved.presetId && resolved.presetId !== 'custom') {
    const preset = METCON_INVENTORY_PRESETS.find(p => p.id === resolved.presetId);
    if (preset) {
      return {
        stateKind: 'preset',
        badgeLabel: preset.labelIt,
        detailLabel: preset.descriptionIt,
        equipmentCount: eqCount,
        environmentCount: envCount,
        presetId: preset.id,
      };
    }
  }

  return {
    stateKind: 'custom',
    badgeLabel: 'Personalizzato',
    detailLabel: `${formatCountLabel(eqCount, 'attrezzo', 'attrezzi')} · ${formatCountLabel(
      envCount,
      'requisito ambientale',
      'requisiti ambientali'
    )}`,
    equipmentCount: eqCount,
    environmentCount: envCount,
    presetId: 'custom',
  };
}

export type MetconInventoryBlockStatus =
  | 'inventory_unspecified'
  | 'inventory_invalid'
  | 'inventory_conflicting';

export function isMetconInventoryBlockStatus(
  status: string | undefined
): status is MetconInventoryBlockStatus {
  return (
    status === 'inventory_unspecified' ||
    status === 'inventory_invalid' ||
    status === 'inventory_conflicting'
  );
}

export function getMetconInventoryBlockMessage(status: MetconInventoryBlockStatus): string {
  if (status === 'inventory_invalid') {
    return 'Inventario METCON non valido o incompleto: configura e salva attrezzatura e ambiente per generare un WOD.';
  }
  if (status === 'inventory_conflicting') {
    return 'Inventario METCON in conflitto con i dati della seduta: verifica o aggiorna la configurazione dell’inventario.';
  }
  return 'Inventario attrezzatura e ambiente non configurato: scegli un preset o personalizza ciò che hai a disposizione.';
}

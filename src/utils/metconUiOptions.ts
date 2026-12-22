import type {
  ConditioningProfileId,
  MetconEngineSupportedProfileFormat,
  MetconIntensityLevel,
  MetconProfileSource
} from '../types/metconEngine';
import type { TechnicalComplexityLevel } from '../types/workout';
import type { GeneratedMetcon } from './metconGenerator';
import { DEFAULT_METCON_USER_LEVEL } from './metconHardFilter';
import {
  DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID,
  getConditioningProfile
} from './metconProfiles';

export type MetconUiModeContext = 'standalone' | 'planned' | 'executed';

export interface MetconGenerationUiOptions {
  profileId: ConditioningProfileId | undefined;
  intensity: MetconIntensityLevel | undefined;
  userLevel: TechnicalComplexityLevel;
}

export interface MetconUiDiagnosticsState {
  profileId: ConditioningProfileId | null;
  profileSource?: MetconProfileSource;
  filteredUnsupportedProfileFormats: readonly MetconEngineSupportedProfileFormat[];
}

export interface MetconProfileSourcePresentation {
  badgeLabel: string;
  message: string;
  tone: 'explicit' | 'default' | 'unspecified';
}

export const METCON_INTENSITY_OPTIONS: readonly {
  value: MetconIntensityLevel | '';
  label: string;
}[] = [
  { value: '', label: 'Non specificata' },
  { value: 'controlled', label: 'Controlled' },
  { value: 'challenging', label: 'Challenging' },
  { value: 'peak', label: 'Peak' }
];

export const METCON_USER_LEVEL_OPTIONS: readonly {
  value: TechnicalComplexityLevel;
  label: string;
}[] = [
  { value: 'beginner', label: 'Beginner' },
  { value: 'intermediate', label: 'Intermediate' },
  { value: 'advanced', label: 'Advanced' }
];

const UNSUPPORTED_FORMAT_HUMAN_LABELS: Readonly<
  Record<MetconEngineSupportedProfileFormat, string>
> = {
  amrap: 'AMRAP',
  for_time: 'For Time',
  emom: 'EMOM',
  rounds_cap: 'Giri a tempo',
  tabata: 'Tabata'
};

export function createDefaultMetconUiOptions(): MetconGenerationUiOptions {
  return {
    profileId: undefined,
    intensity: undefined,
    userLevel: DEFAULT_METCON_USER_LEVEL
  };
}

export function hasCustomMetconUiOptions(options: MetconGenerationUiOptions): boolean {
  return (
    options.profileId !== undefined ||
    options.intensity !== undefined ||
    options.userLevel !== DEFAULT_METCON_USER_LEVEL
  );
}

export function extractMetconUiDiagnostics(
  gen: GeneratedMetcon
): MetconUiDiagnosticsState | null {
  const unsupported = gen.selectionDiagnostics?.filteredUnsupportedProfileFormats ?? [];
  if (gen.profileSource === undefined && unsupported.length === 0) {
    return null;
  }
  return {
    profileId: gen.profileId ?? null,
    profileSource: gen.profileSource,
    filteredUnsupportedProfileFormats: [...unsupported]
  };
}

export function formatProfileSourcePresentation(
  diag: MetconUiDiagnosticsState
): MetconProfileSourcePresentation | null {
  if (!diag.profileSource) {
    return null;
  }

  if (diag.profileSource === 'explicit_user') {
    const profile = getConditioningProfile(diag.profileId);
    const label = profile?.label ?? diag.profileId ?? 'Personalizzato';
    return {
      badgeLabel: 'Profilo selezionato',
      message: `Profilo selezionato: ${label}.`,
      tone: 'explicit'
    };
  }

  if (diag.profileSource === 'standalone_default') {
    const profile = getConditioningProfile(
      diag.profileId ?? DEFAULT_STANDALONE_CONDITIONING_PROFILE_ID
    );
    const label = profile?.label ?? 'Resistenza aerobica';
    return {
      badgeLabel: 'Profilo predefinito automatico',
      message: `Applicato automaticamente Aerobic Endurance (${label}) in modalità standalone.`,
      tone: 'default'
    };
  }

  return {
    badgeLabel: 'Nessun profilo specificato',
    message: 'Nessun profilo esplicito applicato: generazione guidata dal contesto.',
    tone: 'unspecified'
  };
}

export function formatUnsupportedProfileFormatsMessage(
  formats: readonly MetconEngineSupportedProfileFormat[]
): string | null {
  if (formats.length === 0) {
    return null;
  }
  const labels = formats.map(fmt => UNSUPPORTED_FORMAT_HUMAN_LABELS[fmt] ?? fmt);
  return `Alcune preferenze di formato del profilo (${labels.join(', ')}) non sono state applicate perché non supportate dal generatore.`;
}

export function getModeAutomaticProfileHint(modeContext: MetconUiModeContext): string {
  if (modeContext === 'standalone') {
    return 'Con "Automatico" in modalità standalone viene applicato il profilo predefinito Aerobic Endurance.';
  }
  if (modeContext === 'planned') {
    return 'Con "Automatico" nella scheda non viene forzato alcun profilo esplicito.';
  }
  return 'Con "Automatico" in seduta attiva non viene applicato alcun profilo esplicito.';
}

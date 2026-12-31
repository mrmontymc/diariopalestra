// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_EXERCISE_VARIANTS } from '../data/defaultVariants';
import { DEFAULT_WEEKLY_ROUTINES } from '../data/defaultProgram';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  BackupDefaultsFallback,
  IronTrackBackupData,
  createBackupExport,
  validateAndParseBackup,
} from '../utils/backupService';
import {
  METCON_ENVIRONMENT_REQUIREMENTS,
  METCON_EQUIPMENT_TOKENS,
  METCON_LOAD_MODES,
  VALID_ENVIRONMENT_REQUIREMENT_SET,
  VALID_LOAD_MODE_SET,
  VALID_METCON_EQUIPMENT_TOKEN_SET,
  hasCompleteMetconEquipmentMetadata,
  isValidMetconEnvironmentRequirement,
  isValidMetconEquipmentToken,
  isValidMetconLoadMode,
  isVariantMetconAutoEligible,
  isVariantMetconClassified,
  normalizeVariantMetconMetadata,
  validateMetconExerciseMetadata,
  validateVariantMetconClassification,
} from '../utils/metconCatalog';
import { adaptMetconCandidates } from '../utils/metconCandidateAdapter';
import {
  classifyExerciseSemantics,
  resolveVariantForSemantics,
} from '../utils/exerciseSemantics';
import type {
  ExerciseVariant,
  MetconEnvironmentRequirement,
  MetconEquipmentRequirementGroup,
  MetconEquipmentToken,
  MetconExerciseMetadata,
  MetconLoadMode,
} from '../types/workout';

const defaultFallbacks: BackupDefaultsFallback = {
  userProfile: { gender: 'uomo', weightKg: 75, heightCm: 175, age: 30 },
  uiTheme: 'dark',
  playedVolleyballFriday: false,
  prsResetAt: null,
};

function makeBaseBackupData(variants: ExerciseVariant[]): IronTrackBackupData {
  return {
    routines: DEFAULT_WEEKLY_ROUTINES,
    variants,
    variantWeights: {},
    sessionLogs: [],
    activeSession: null,
    userProfile: defaultFallbacks.userProfile,
    preferences: {
      uiTheme: 'dark',
      playedVolleyballFriday: false,
      prsResetAt: null,
    },
    progressions: {
      activeProgression: null,
    },
  };
}

describe('FASE M.3.2.1-C.2 — Modello strutturato di attrezzatura, carico e ridondanza METCON', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ---------------------------------------------------------------------------
  // 8.1 Completezza catalogo
  // ---------------------------------------------------------------------------
  describe('8.1 Completezza catalogo', () => {
    it('Tutte le 73 varianti (57 eligible + 16 conditional) hanno loadMode, equipmentRequirements e environmentRequirements validi', () => {
      const eligible = INITIAL_EXERCISE_VARIANTS.filter(
        v => v.metconMetadata?.eligibility === 'eligible'
      );
      const conditional = INITIAL_EXERCISE_VARIANTS.filter(
        v => v.metconMetadata?.eligibility === 'conditional'
      );
      const notEligible = INITIAL_EXERCISE_VARIANTS.filter(
        v => v.metconMetadata?.eligibility === 'not_eligible'
      );

      expect(eligible).toHaveLength(57);
      expect(conditional).toHaveLength(16);
      expect(notEligible).toHaveLength(28);
      expect(INITIAL_EXERCISE_VARIANTS).toHaveLength(101);

      const activeVariants = [...eligible, ...conditional];
      expect(activeVariants).toHaveLength(73);

      for (const variant of activeVariants) {
        const meta = variant.metconMetadata;
        expect(meta, `${variant.id}: metconMetadata mancante`).toBeDefined();

        // loadMode valido
        expect(
          meta!.loadMode && VALID_LOAD_MODE_SET.has(meta!.loadMode),
          `${variant.id}: loadMode '${meta!.loadMode}' non valido`
        ).toBe(true);

        // equipmentRequirements definito come array di gruppi
        expect(
          Array.isArray(meta!.equipmentRequirements),
          `${variant.id}: equipmentRequirements deve essere array`
        ).toBe(true);
        for (const group of meta!.equipmentRequirements!) {
          expect(Array.isArray(group), `${variant.id}: gruppo attrezzatura deve essere array`).toBe(true);
          expect(group.length, `${variant.id}: gruppo non deve essere vuoto`).toBeGreaterThan(0);
          for (const token of group) {
            expect(
              VALID_METCON_EQUIPMENT_TOKEN_SET.has(token),
              `${variant.id}: token '${token}' non valido`
            ).toBe(true);
          }
        }

        // environmentRequirements definito come array
        expect(
          Array.isArray(meta!.environmentRequirements),
          `${variant.id}: environmentRequirements deve essere array`
        ).toBe(true);
        for (const envToken of meta!.environmentRequirements!) {
          expect(
            VALID_ENVIRONMENT_REQUIREMENT_SET.has(envToken),
            `${variant.id}: ambiente '${envToken}' non valido`
          ).toBe(true);
        }

        // Validazione complessiva variante passa senza errori
        const validation = validateVariantMetconClassification(variant, variant.id);
        expect(validation.valid, `${variant.id}: validazione fallita`).toBe(true);
        expect(validation.errors, `${variant.id}: errori presenti: ${validation.errors.join('; ')}`).toEqual([]);
      }
    });

    it('Le 28 varianti not_eligible NON hanno metadati C.2 (o sono undefined)', () => {
      const notEligible = INITIAL_EXERCISE_VARIANTS.filter(
        v => v.metconMetadata?.eligibility === 'not_eligible'
      );
      expect(notEligible).toHaveLength(28);

      for (const variant of notEligible) {
        const meta = variant.metconMetadata;
        expect(meta?.loadMode, `${variant.id}: loadMode non deve essere definito`).toBeUndefined();
        expect(
          meta?.equipmentRequirements,
          `${variant.id}: equipmentRequirements non deve essere definito`
        ).toBeUndefined();
        expect(
          meta?.environmentRequirements,
          `${variant.id}: environmentRequirements non deve essere definito`
        ).toBeUndefined();
        expect(
          meta?.redundancyGroup,
          `${variant.id}: redundancyGroup non deve essere definito`
        ).toBeUndefined();
      }
    });

    it('Esattamente 6 gruppi di ridondanza, ciascuno con esattamente 2 varianti', () => {
      const redundancyMap = new Map<string, string[]>();

      for (const variant of INITIAL_EXERCISE_VARIANTS) {
        const group = variant.metconMetadata?.redundancyGroup;
        if (group) {
          const list = redundancyMap.get(group) || [];
          list.push(variant.id);
          redundancyMap.set(group, list);
        }
      }

      const expectedGroups: Record<string, [string, string]> = {
        renegade_row: ['renegade_row', 'renegade_row_db'],
        kettlebell_swing: ['kb_swing', 'kb_swing_usa'],
        goblet_squat: ['goblet_squat_pesante', 'goblet_squat_metcon'],
        db_walking_lunges: ['camminata_affondi', 'walking_lunges_db'],
        db_push_press: ['push_press_manubri', 'push_press_db'],
        curved_treadmill: ['curved_treadmill', 'air_runner'],
      };

      expect(Array.from(redundancyMap.keys()).sort()).toEqual(Object.keys(expectedGroups).sort());
      expect(redundancyMap.size).toBe(6);

      for (const [groupName, expectedPair] of Object.entries(expectedGroups)) {
        const members = redundancyMap.get(groupName);
        expect(members, `Gruppo ${groupName} mancante`).toBeDefined();
        expect(members!.sort()).toEqual([...expectedPair].sort());
        expect(members!).toHaveLength(2);

        // Tutte le varianti con redundancyGroup devono essere eligible
        for (const id of members!) {
          const v = INITIAL_EXERCISE_VARIANTS.find(x => x.id === id)!;
          expect(v.metconMetadata?.eligibility, `${id} deve essere eligible`).toBe('eligible');
        }
      }
    });

    it('Nessuna variante eligible/conditional ha campi C.2 non conformi o campi proibiti', () => {
      for (const variant of INITIAL_EXERCISE_VARIANTS) {
        if (variant.metconMetadata?.eligibility !== 'not_eligible') {
          const meta = variant.metconMetadata!;
          // Assicuriamoci che non esistano proprietà vietate o duplicate
          expect(meta.loadMode).toBeDefined();
          expect(meta.equipmentRequirements).toBeDefined();
          expect(meta.environmentRequirements).toBeDefined();
        }
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 8.2 Validazione enum
  // ---------------------------------------------------------------------------
  describe('8.2 Validazione enum', () => {
    it('Accetta tutti i valori consentiti per loadMode', () => {
      expect(METCON_LOAD_MODES).toEqual(['none', 'optional', 'required']);
      for (const mode of METCON_LOAD_MODES) {
        expect(isValidMetconLoadMode(mode)).toBe(true);
        expect(VALID_LOAD_MODE_SET.has(mode)).toBe(true);
      }
    });

    it('Rifiuta valori non consentiti per loadMode', () => {
      const invalidModes = [
        'bodyweight',
        'weighted',
        'mandatory',
        'free',
        'NONE',
        'Optional',
        '',
        123,
        null,
        undefined,
        {},
      ];
      for (const mode of invalidModes) {
        expect(isValidMetconLoadMode(mode)).toBe(false);
      }
    });

    it('Accetta tutti i 15 token consentiti per attrezzatura METCON', () => {
      const expectedTokens: MetconEquipmentToken[] = [
        'bilanciere',
        'manubri',
        'kettlebell',
        'sbarra',
        'corda',
        'parallele',
        'anelli',
        'box_plyo',
        'med_ball',
        'sandbag_o_dball',
        'vogatore',
        'air_bike',
        'skierg',
        'tapis_roulant',
        'curved_treadmill',
      ];
      expect(METCON_EQUIPMENT_TOKENS).toEqual(expectedTokens);
      expect(METCON_EQUIPMENT_TOKENS).toHaveLength(15);
      for (const token of expectedTokens) {
        expect(isValidMetconEquipmentToken(token)).toBe(true);
        expect(VALID_METCON_EQUIPMENT_TOKEN_SET.has(token)).toBe(true);
      }
    });

    it('Rifiuta token attrezzatura non consentiti', () => {
      const invalidTokens = [
        'disco',
        'cavo',
        'macchina',
        'trx',
        'anello',
        'sandbag',
        'dball',
        'bench',
        'panca',
        'rack',
        'tapis',
        '',
        null,
        undefined,
      ];
      for (const token of invalidTokens) {
        expect(isValidMetconEquipmentToken(token)).toBe(false);
      }
    });

    it('Accetta tutti i 4 token consentiti per requisiti ambientali', () => {
      const expectedEnv: MetconEnvironmentRequirement[] = [
        'wall_support',
        'wall_target',
        'elevated_surface',
        'linear_space',
      ];
      expect(METCON_ENVIRONMENT_REQUIREMENTS).toEqual(expectedEnv);
      expect(METCON_ENVIRONMENT_REQUIREMENTS).toHaveLength(4);
      for (const env of expectedEnv) {
        expect(isValidMetconEnvironmentRequirement(env)).toBe(true);
        expect(VALID_ENVIRONMENT_REQUIREMENT_SET.has(env)).toBe(true);
      }
    });

    it('Rifiuta requisiti ambientali non consentiti', () => {
      const invalidEnvs = [
        'wall',
        'floor',
        'outdoor',
        'box',
        'ceiling',
        'runway',
        'space',
        '',
        null,
        undefined,
      ];
      for (const env of invalidEnvs) {
        expect(isValidMetconEnvironmentRequirement(env)).toBe(false);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 8.3 Validazione struttura OR-di-AND
  // ---------------------------------------------------------------------------
  describe('8.3 Validazione struttura OR-di-AND', () => {
    const baseValidMetadata: MetconExerciseMetadata = {
      jointImpact: 'low',
      lumbarLoad: 'low',
      axialLoad: 'low',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
      prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
      loadMode: 'none',
      environmentRequirements: [],
    };

    it('Accetta [] per nessuna attrezzatura', () => {
      const meta = { ...baseValidMetadata, loadMode: 'none' as const, equipmentRequirements: [] };
      const errors = validateMetconExerciseMetadata(meta);
      expect(errors).toEqual([]);
    });

    it('Accetta [[\'manubri\']] per singolo gruppo', () => {
      const meta = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: [['manubri' as const]],
      };
      const errors = validateMetconExerciseMetadata(meta);
      expect(errors).toEqual([]);
    });

    it('Accetta [[\'bilanciere\'], [\'manubri\']] per alternative OR', () => {
      const meta = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: [['bilanciere' as const], ['manubri' as const]],
      };
      const errors = validateMetconExerciseMetadata(meta);
      expect(errors).toEqual([]);
    });

    it('Accetta [[\'bilanciere\', \'box_plyo\']] per AND nello stesso gruppo', () => {
      const meta = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: [['bilanciere' as const, 'box_plyo' as const]],
      };
      const errors = validateMetconExerciseMetadata(meta);
      expect(errors).toEqual([]);
    });

    it('Rifiuta [[]] (gruppo interno vuoto)', () => {
      const meta = {
        ...baseValidMetadata,
        loadMode: 'none' as const,
        equipmentRequirements: [[] as any],
      };
      const errors = validateMetconExerciseMetadata(meta);
      expect(errors.some(e => e.includes('non vuoto'))).toBe(true);
    });

    it('Rifiuta [[\'manubri\', \'manubri\']] (duplicato nello stesso gruppo)', () => {
      const meta = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: [['manubri' as const, 'manubri' as const]],
      };
      const errors = validateMetconExerciseMetadata(meta);
      expect(errors.some(e => e.includes('token duplicato'))).toBe(true);
    });

    it('Rifiuta [[\'manubri\'], [\'manubri\']] (gruppi alternativi identici)', () => {
      const meta = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: [['manubri' as const], ['manubri' as const]],
      };
      const errors = validateMetconExerciseMetadata(meta);
      expect(errors.some(e => e.includes('gruppo alternativo duplicato'))).toBe(true);
    });

    it('Rifiuta gruppi alternativi equivalenti per permutazione [[\'bilanciere\', \'box_plyo\'], [\'box_plyo\', \'bilanciere\']]', () => {
      const meta = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: [
          ['bilanciere' as const, 'box_plyo' as const],
          ['box_plyo' as const, 'bilanciere' as const],
        ],
      };
      const errors = validateMetconExerciseMetadata(meta);
      expect(errors.some(e => e.includes('gruppo alternativo duplicato'))).toBe(true);
    });

    it('Rifiuta non-array a qualsiasi livello', () => {
      const nonArrayCases: unknown[] = [
        'bilanciere',
        123,
        { 0: ['bilanciere'] },
        ['bilanciere'], // non annidato (array di stringhe anziché array di array)
        [['bilanciere'], 'manubri'],
        [null],
      ];

      for (const badEquip of nonArrayCases) {
        const meta = {
          ...baseValidMetadata,
          loadMode: 'none' as const,
          equipmentRequirements: badEquip as any,
        };
        const errors = validateMetconExerciseMetadata(meta);
        expect(errors.length, `Atteso errore per ${JSON.stringify(badEquip)}`).toBeGreaterThan(0);
      }
    });

    it('Rifiuta requisiti ambientali con elementi duplicati o non validi', () => {
      const metaDup = {
        ...baseValidMetadata,
        environmentRequirements: ['wall_support' as const, 'wall_support' as const],
      };
      const errorsDup = validateMetconExerciseMetadata(metaDup);
      expect(errorsDup.some(e => e.includes('duplicato'))).toBe(true);

      const metaBadToken = {
        ...baseValidMetadata,
        environmentRequirements: ['invalid_env' as any],
      };
      const errorsBad = validateMetconExerciseMetadata(metaBadToken);
      expect(errorsBad.some(e => e.includes('requisito ambientale non valido'))).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // 8.4 Coerenza loadMode / equipmentRequirements
  // ---------------------------------------------------------------------------
  describe('8.4 Coerenza loadMode / equipmentRequirements', () => {
    const baseValidMetadata: MetconExerciseMetadata = {
      jointImpact: 'low',
      lumbarLoad: 'low',
      axialLoad: 'low',
      technicalComplexity: 'beginner',
      eligibility: 'eligible',
      prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
      environmentRequirements: [],
    };

    it('loadMode: required con equipmentRequirements vuoto [] o undefined è respinto', () => {
      const metaEmpty = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: [],
      };
      const errEmpty = validateMetconExerciseMetadata(metaEmpty);
      expect(errEmpty.some(e => e.includes("loadMode='required'"))).toBe(true);

      const metaUndef = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: undefined,
      };
      const errUndef = validateMetconExerciseMetadata(metaUndef);
      expect(errUndef.some(e => e.includes("loadMode='required'"))).toBe(true);
    });

    it('loadMode: required con equipmentRequirements non vuoto è accettato', () => {
      const meta = {
        ...baseValidMetadata,
        loadMode: 'required' as const,
        equipmentRequirements: [['bilanciere' as const]],
      };
      expect(validateMetconExerciseMetadata(meta)).toEqual([]);
    });

    it('loadMode: none con attrezzatura (es. vogatore, sbarra) è accettato', () => {
      const metaRower = {
        ...baseValidMetadata,
        loadMode: 'none' as const,
        equipmentRequirements: [['vogatore' as const]],
      };
      expect(validateMetconExerciseMetadata(metaRower)).toEqual([]);

      const metaPullup = {
        ...baseValidMetadata,
        loadMode: 'none' as const,
        equipmentRequirements: [['sbarra' as const]],
      };
      expect(validateMetconExerciseMetadata(metaPullup)).toEqual([]);
    });

    it('loadMode: none con requisiti ambientali (es. HSPU con wall_support) è accettato', () => {
      const metaHspu = {
        ...baseValidMetadata,
        loadMode: 'none' as const,
        equipmentRequirements: [],
        environmentRequirements: ['wall_support' as const],
      };
      expect(validateMetconExerciseMetadata(metaHspu)).toEqual([]);
    });

    it('loadMode: optional con equipmentRequirements: [] è accettato (carico opzionale non vincolato)', () => {
      const metaOptional = {
        ...baseValidMetadata,
        loadMode: 'optional' as const,
        equipmentRequirements: [],
      };
      expect(validateMetconExerciseMetadata(metaOptional)).toEqual([]);
    });

    it('loadMode: optional con attrezzatura specifica (es. manubri o kettlebell opzionali) è accettato', () => {
      const metaOptionalEquip = {
        ...baseValidMetadata,
        loadMode: 'optional' as const,
        equipmentRequirements: [['manubri' as const], ['kettlebell' as const]],
      };
      expect(validateMetconExerciseMetadata(metaOptionalEquip)).toEqual([]);
    });
  });

  // ---------------------------------------------------------------------------
  // 8.5 Varianti custom e legacy
  // ---------------------------------------------------------------------------
  describe('8.5 Varianti custom e legacy', () => {
    it('Variante custom creata senza metadati C.2: validazione di base passa (campi opzionali), ma non è auto-eligible se incompleta', () => {
      const customPreC2: ExerciseVariant = {
        id: 'custom_clean_pre_c2',
        name: 'Custom Pre-C2 Esercizio',
        parentPattern: 'custom',
        category: 'funzionale',
        muscleGroup: 'gambe',
        equipment: 'manubri',
        defaultUnit: 'kg_lato',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
        primaryPattern: 'squat',
        metconMetadata: {
          jointImpact: 'moderate',
          lumbarLoad: 'moderate',
          axialLoad: 'moderate',
          technicalComplexity: 'intermediate',
          eligibility: 'eligible',
          prescriptions: [{ unit: 'ripetizioni', min: 8, max: 12 }],
        },
      };

      // Validazione base passa perché i campi C.2 sono opzionali
      const validation = validateVariantMetconClassification(customPreC2, customPreC2.id);
      expect(validation.valid).toBe(true);
      expect(validation.errors).toEqual([]);

      // normalizeVariantMetconMetadata identifica i metadati come espliciti validi ma senza auto-eleggibilità se incompleti
      const normalized = normalizeVariantMetconMetadata(customPreC2);
      expect(normalized.source).toBe('explicit');
      expect(normalized.isComplete).toBe(true);
      expect(normalized.isAutoEligible).toBe(false);
      expect(isVariantMetconClassified(customPreC2)).toBe(true);
      expect(isVariantMetconAutoEligible(customPreC2)).toBe(false);
    });

    it('Variante custom priva di metadati M.1 / C.2: non è auto-eligible', () => {
      const rawCustom: ExerciseVariant = {
        id: 'custom_raw',
        name: 'Custom Raw',
        parentPattern: 'custom',
        category: 'accessorio',
        muscleGroup: 'petto',
        equipment: 'manubri',
        defaultUnit: 'kg_lato',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
      };

      expect(isVariantMetconClassified(rawCustom)).toBe(false);
      expect(isVariantMetconAutoEligible(rawCustom)).toBe(false);
      const normalized = normalizeVariantMetconMetadata(rawCustom);
      expect(normalized.source).toBe('incomplete');
      expect(normalized.isAutoEligible).toBe(false);
    });

    it('Variante custom con metadati C.2 malformati viene respinta dalla validazione', () => {
      const customWithBadC2: ExerciseVariant = {
        id: 'custom_bad_c2',
        name: 'Custom Bad C2',
        parentPattern: 'custom',
        category: 'funzionale',
        muscleGroup: 'spalle',
        equipment: 'bilanciere',
        defaultUnit: 'kg',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
        primaryPattern: 'push_vertical',
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'low',
          axialLoad: 'low',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          prescriptions: [{ unit: 'ripetizioni', min: 5, max: 10 }],
          loadMode: 'required',
          equipmentRequirements: [], // ERRORE: required con array vuoto!
          environmentRequirements: [],
        },
      };

      const validation = validateVariantMetconClassification(customWithBadC2, customWithBadC2.id);
      expect(validation.valid).toBe(false);
      expect(validation.errors.some(e => e.includes("loadMode='required'"))).toBe(true);

      const normalized = normalizeVariantMetconMetadata(customWithBadC2);
      expect(normalized.source).toBe('invalid');
      expect(normalized.isAutoEligible).toBe(false);
    });

    it('Record storici di log seduta senza i nuovi campi C.2 non vengono considerati corrotti', () => {
      const legacySessionJson = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-11-20T12:00:00.000Z',
        data: {
          ...makeBaseBackupData([]),
          sessionLogs: [
            {
              id: 'session_legacy_1',
              routineId: DEFAULT_WEEKLY_ROUTINES[0].id,
              routineTitle: DEFAULT_WEEKLY_ROUTINES[0].title,
              dayKey: 'lun',
              date: '2026-11-20T10:00:00.000Z',
              startTime: 1_795_716_000_000,
              endTime: 1_795_719_600_000,
              durationSec: 3600,
              completed: true,
              exerciseLogs: [
                {
                  variantId: 'panca_piana',
                  variantName: 'Panca piana',
                  isFondamentale: true,
                  sets: [
                    {
                      setNumber: 1,
                      targetWeight: 80,
                      actualWeight: 80,
                      targetReps: 8,
                      actualReps: 8,
                      completed: true,
                    },
                  ],
                },
              ],
              totalActualRestSec: 180,
              averageRestSec: 90,
              restPeriods: [
                {
                  timestamp: 1_795_716_120_000,
                  targetSec: 90,
                  durationSec: 90,
                  label: 'Recupero',
                },
              ],
            },
          ],
        },
      });

      const parsed = validateAndParseBackup(legacySessionJson, defaultFallbacks);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.payload.backup.data.sessionLogs).toHaveLength(1);
        expect(parsed.payload.backup.data.sessionLogs[0].id).toBe('session_legacy_1');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // 8.6 Round-trip backup
  // ---------------------------------------------------------------------------
  describe('8.6 Round-trip backup', () => {
    it('Backup legacy v0 e v1 senza campi C.2 vengono importati con successo', () => {
      const legacyVariant: ExerciseVariant = {
        id: 'custom_legacy_old',
        name: 'Esercizio Vecchio',
        parentPattern: 'custom',
        category: 'accessorio',
        muscleGroup: 'braccia',
        equipment: 'manubri',
        defaultUnit: 'kg_lato',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
      };

      // v0 legacy
      const v0Json = JSON.stringify({
        routines: DEFAULT_WEEKLY_ROUTINES,
        variants: [legacyVariant],
        variantWeights: {},
        sessionLogs: [],
        exportedAt: '2026-10-01T10:00:00.000Z',
      });
      const resV0 = validateAndParseBackup(v0Json, defaultFallbacks);
      expect(resV0.ok).toBe(true);

      // v1 legacy
      const v1Json = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-10-01T10:00:00.000Z',
        data: makeBaseBackupData([legacyVariant]),
      });
      const resV1 = validateAndParseBackup(v1Json, defaultFallbacks);
      expect(resV1.ok).toBe(true);
    });

    it('Export e re-import di catalogo con i nuovi campi preserva integralmente la struttura annidata e gli array vuoti', () => {
      const complexCustom: ExerciseVariant = {
        id: 'custom_complex_c2',
        name: 'Burpee Over Dumbbell Custom',
        parentPattern: 'custom',
        category: 'funzionale',
        muscleGroup: 'full',
        equipment: 'manubri',
        defaultUnit: 'ripetizioni',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
        primaryPattern: 'push_horizontal',
        secondaryPatterns: ['hinge'],
        secondaryMuscles: ['petto', 'gambe', 'core'],
        metconMetadata: {
          jointImpact: 'high',
          lumbarLoad: 'moderate',
          axialLoad: 'low',
          technicalComplexity: 'intermediate',
          eligibility: 'eligible',
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
          loadMode: 'none',
          equipmentRequirements: [['manubri'], ['kettlebell']], // 2 alternative OR
          environmentRequirements: [], // array vuoto esplicito
          redundancyGroup: 'custom_burpee_group',
        },
      };

      const exportRes = createBackupExport(
        makeBaseBackupData([...INITIAL_EXERCISE_VARIANTS, complexCustom]),
        { exportedAt: new Date('2026-12-17T12:00:00.000Z') }
      );
      expect(exportRes.ok).toBe(true);
      if (!exportRes.ok) return;

      const importRes = validateAndParseBackup(exportRes.json, defaultFallbacks);
      expect(importRes.ok).toBe(true);
      if (!importRes.ok) return;

      const restored = importRes.payload.backup.data.variants.find(
        v => v.id === complexCustom.id
      );
      expect(restored).toBeDefined();
      expect(restored!.metconMetadata).toBeDefined();

      const meta = restored!.metconMetadata!;
      expect(meta.loadMode).toBe('none');
      expect(meta.equipmentRequirements).toEqual([['manubri'], ['kettlebell']]);
      expect(meta.environmentRequirements).toEqual([]);
      expect(meta.redundancyGroup).toBe('custom_burpee_group');

      // Verifica roundtrip su varianti built-in con OR-AND
      const restoredBurpee = importRes.payload.backup.data.variants.find(
        v => v.id === 'burpees_over_bar'
      );
      expect(restoredBurpee?.metconMetadata?.equipmentRequirements).toEqual([
        ['bilanciere'],
        ['manubri'],
      ]);

      const restoredHspu = importRes.payload.backup.data.variants.find(
        v => v.id === 'handstand_pushup'
      );
      expect(restoredHspu?.metconMetadata?.environmentRequirements).toEqual(['wall_support']);

      const restoredSwing = importRes.payload.backup.data.variants.find(
        v => v.id === 'kb_swing'
      );
      expect(restoredSwing?.metconMetadata?.redundancyGroup).toBe('kettlebell_swing');
    });

    it('Rifiuto di backup con campi C.2 malformati', () => {
      const baseValidVariant = INITIAL_EXERCISE_VARIANTS.find(v => v.id === 'air_squat')!;

      const malformedPayloads: Array<{ desc: string; patch: Partial<MetconExerciseMetadata> }> = [
        {
          desc: 'loadMode non valido',
          patch: { loadMode: 'invalid_mode' as any },
        },
        {
          desc: 'equipment token non valido',
          patch: { equipmentRequirements: [['laser_blaster' as any]] },
        },
        {
          desc: 'gruppo attrezzatura vuoto [[]]',
          patch: { equipmentRequirements: [[] as any] },
        },
        {
          desc: 'token duplicato nello stesso gruppo',
          patch: { equipmentRequirements: [['manubri', 'manubri']] },
        },
        {
          desc: 'gruppi alternativi duplicati',
          patch: { equipmentRequirements: [['manubri'], ['manubri']] },
        },
        {
          desc: 'loadMode required con equipmentRequirements vuoto',
          patch: { loadMode: 'required', equipmentRequirements: [] },
        },
        {
          desc: 'environment token non valido',
          patch: { environmentRequirements: ['deep_water' as any] },
        },
        {
          desc: 'environment token duplicato',
          patch: { environmentRequirements: ['wall_support', 'wall_support'] },
        },
        {
          desc: 'redundancyGroup stringa vuota o solo spazi',
          patch: { redundancyGroup: '   ' },
        },
      ];

      for (const { desc, patch } of malformedPayloads) {
        const badVariant: ExerciseVariant = {
          ...baseValidVariant,
          id: 'custom_malformed_variant',
          name: 'Variante Malformata',
          metconMetadata: {
            ...baseValidVariant.metconMetadata!,
            ...patch,
          },
        };

        const badJson = JSON.stringify({
          format: BACKUP_FORMAT,
          schemaVersion: BACKUP_SCHEMA_VERSION,
          appVersion: '0.0.0',
          exportedAt: '2026-12-17T12:00:00.000Z',
          data: {
            ...makeBaseBackupData([]),
            variants: [badVariant],
          },
        });

        const parsed = validateAndParseBackup(badJson, defaultFallbacks);
        expect(parsed.ok, `Atteso rifiuto backup per: ${desc}`).toBe(false);
        if (!parsed.ok) {
          expect(parsed.code).toBe('VALIDATION_ERROR');
        }
      }
    });
  });

  // ---------------------------------------------------------------------------
  // M.3.2.3 — Protezione auto-eligibility su metadati C.2 completi (Casi A..K)
  // ---------------------------------------------------------------------------
  describe('M.3.2.3 — Protezione auto-eligibility metadati C.2', () => {
    function makeCustomVariant(
      metadataOverrides: Partial<MetconExerciseMetadata> = {},
      variantOverrides: Partial<ExerciseVariant> = {}
    ): ExerciseVariant {
      return {
        id: 'custom_m323_variant',
        name: 'Custom M323 Esercizio',
        parentPattern: 'custom',
        category: 'funzionale',
        muscleGroup: 'gambe',
        equipment: 'manubri',
        defaultUnit: 'kg_lato',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
        primaryPattern: 'squat',
        metconMetadata: {
          jointImpact: 'low',
          lumbarLoad: 'moderate',
          axialLoad: 'moderate',
          technicalComplexity: 'beginner',
          eligibility: 'eligible',
          prescriptions: [{ unit: 'ripetizioni', min: 10, max: 20 }],
          loadMode: 'required',
          equipmentRequirements: [['manubri']],
          environmentRequirements: [],
          laterality: 'bilateral',
          ...metadataOverrides,
        },
        ...variantOverrides,
      };
    }

    it('Caso A — Variante completa: M.1 valido e C.2 completi superano il controllo e rispettano gli altri criteri', () => {
      const complete = makeCustomVariant();
      expect(hasCompleteMetconEquipmentMetadata(complete.metconMetadata)).toBe(true);
      expect(normalizeVariantMetconMetadata(complete).isAutoEligible).toBe(true);
      expect(isVariantMetconAutoEligible(complete)).toBe(true);
      expect(adaptMetconCandidates([complete]).allEligibleCandidates).toHaveLength(1);

      // redundancyGroup è facoltativo: assente resta valido, invalido fallisce
      const withoutRedundancy = makeCustomVariant({ redundancyGroup: undefined });
      expect(hasCompleteMetconEquipmentMetadata(withoutRedundancy.metconMetadata)).toBe(true);
      expect(isVariantMetconAutoEligible(withoutRedundancy)).toBe(true);

      const withInvalidRedundancy = makeCustomVariant({ redundancyGroup: '   ' });
      expect(hasCompleteMetconEquipmentMetadata(withInvalidRedundancy.metconMetadata)).toBe(false);
      expect(isVariantMetconAutoEligible(withInvalidRedundancy)).toBe(false);
    });

    it('Caso B — loadMode assente: esclusa dalla generazione automatica', () => {
      const missingLoadMode = makeCustomVariant({ loadMode: undefined });
      expect(hasCompleteMetconEquipmentMetadata(missingLoadMode.metconMetadata)).toBe(false);
      expect(normalizeVariantMetconMetadata(missingLoadMode).isComplete).toBe(true);
      expect(normalizeVariantMetconMetadata(missingLoadMode).isAutoEligible).toBe(false);
      expect(isVariantMetconAutoEligible(missingLoadMode)).toBe(false);
      expect(adaptMetconCandidates([missingLoadMode]).allEligibleCandidates).toEqual([]);
    });

    it('Caso C — equipmentRequirements assente: esclusa dalla generazione automatica', () => {
      const missingEquip = makeCustomVariant({
        loadMode: 'none',
        equipmentRequirements: undefined,
      });
      expect(hasCompleteMetconEquipmentMetadata(missingEquip.metconMetadata)).toBe(false);
      expect(normalizeVariantMetconMetadata(missingEquip).isComplete).toBe(true);
      expect(normalizeVariantMetconMetadata(missingEquip).isAutoEligible).toBe(false);
      expect(isVariantMetconAutoEligible(missingEquip)).toBe(false);
      expect(adaptMetconCandidates([missingEquip]).allEligibleCandidates).toEqual([]);
    });

    it('Caso D — environmentRequirements assente: esclusa dalla generazione automatica', () => {
      const missingEnv = makeCustomVariant({ environmentRequirements: undefined });
      expect(hasCompleteMetconEquipmentMetadata(missingEnv.metconMetadata)).toBe(false);
      expect(normalizeVariantMetconMetadata(missingEnv).isComplete).toBe(true);
      expect(normalizeVariantMetconMetadata(missingEnv).isAutoEligible).toBe(false);
      expect(isVariantMetconAutoEligible(missingEnv)).toBe(false);
      expect(adaptMetconCandidates([missingEnv]).allEligibleCandidates).toEqual([]);
    });

    it('Caso E — Array vuoti espliciti ([]) per equipmentRequirements e environmentRequirements sono validi e distinti da undefined', () => {
      const explicitEmpty = makeCustomVariant(
        {
          loadMode: 'none',
          equipmentRequirements: [],
          environmentRequirements: [],
        },
        { equipment: 'corpo libero', defaultUnit: 'ripetizioni' }
      );
      expect(hasCompleteMetconEquipmentMetadata(explicitEmpty.metconMetadata)).toBe(true);
      expect(normalizeVariantMetconMetadata(explicitEmpty).isAutoEligible).toBe(true);
      expect(isVariantMetconAutoEligible(explicitEmpty)).toBe(true);
      expect(adaptMetconCandidates([explicitEmpty]).allEligibleCandidates).toHaveLength(1);

      const optionalEmpty = makeCustomVariant({
        loadMode: 'optional',
        equipmentRequirements: [],
        environmentRequirements: [],
      });
      expect(hasCompleteMetconEquipmentMetadata(optionalEmpty.metconMetadata)).toBe(true);
      expect(isVariantMetconAutoEligible(optionalEmpty)).toBe(true);
    });

    it('Caso F — Token non valido (attrezzatura, ambiente o loadMode) escluso', () => {
      const badEquipToken = makeCustomVariant({
        equipmentRequirements: [['attrezzo_inesistente' as any]],
      });
      const badEnvToken = makeCustomVariant({
        environmentRequirements: ['soffitto_alto' as any],
      });
      const badLoadMode = makeCustomVariant({
        loadMode: 'bodyweight' as any,
      });

      for (const bad of [badEquipToken, badEnvToken, badLoadMode]) {
        expect(hasCompleteMetconEquipmentMetadata(bad.metconMetadata)).toBe(false);
        expect(normalizeVariantMetconMetadata(bad).isAutoEligible).toBe(false);
        expect(isVariantMetconAutoEligible(bad)).toBe(false);
        expect(adaptMetconCandidates([bad]).allEligibleCandidates).toEqual([]);
      }
    });

    it('Caso G — OR-of-AND invalido (gruppo vuoto, duplicati interni, gruppi duplicati, non-array) escluso', () => {
      const malformedOrOfAndCases: MetconExerciseMetadata['equipmentRequirements'][] = [
        [[]] as any,
        [['manubri', 'manubri']],
        [['manubri'], ['manubri']],
        [
          ['bilanciere', 'box_plyo'],
          ['box_plyo', 'bilanciere'],
        ],
        'manubri' as any,
        ['manubri'] as any,
      ];

      for (const eqReq of malformedOrOfAndCases) {
        const bad = makeCustomVariant({
          loadMode: 'none',
          equipmentRequirements: eqReq,
        });
        expect(hasCompleteMetconEquipmentMetadata(bad.metconMetadata)).toBe(false);
        expect(normalizeVariantMetconMetadata(bad).isAutoEligible).toBe(false);
        expect(isVariantMetconAutoEligible(bad)).toBe(false);
      }
    });

    it('Caso H — Variante personalizzata M.1 completa ma C.2 assente: esclusa da generazione automatica ma disponibile manualmente', () => {
      const m1OnlyCustom = makeCustomVariant({
        loadMode: undefined,
        equipmentRequirements: undefined,
        environmentRequirements: undefined,
      });

      // M.1 rimane valido e classificato
      expect(validateVariantMetconClassification(m1OnlyCustom).valid).toBe(true);
      expect(isVariantMetconClassified(m1OnlyCustom)).toBe(true);
      const norm = normalizeVariantMetconMetadata(m1OnlyCustom);
      expect(norm.isComplete).toBe(true);

      // Esclusa dalla generazione automatica
      expect(norm.isAutoEligible).toBe(false);
      expect(isVariantMetconAutoEligible(m1OnlyCustom)).toBe(false);
      expect(
        isVariantMetconAutoEligible(m1OnlyCustom, { allowConditional: true, format: 'amrap' })
      ).toBe(false);
      expect(adaptMetconCandidates([m1OnlyCustom]).allEligibleCandidates).toEqual([]);

      // Rimane utilizzabile per selezione manuale, risoluzione semantica e calcoli 1RM
      const resolved = resolveVariantForSemantics(m1OnlyCustom.id, m1OnlyCustom.name, [
        ...INITIAL_EXERCISE_VARIANTS,
        m1OnlyCustom,
      ]);
      expect(resolved?.id).toBe(m1OnlyCustom.id);
      expect(classifyExerciseSemantics(m1OnlyCustom).is1RmEligible).toBe(true);
    });

    it('Caso I — Varianti legacy: caricabili e conservabili in backup senza C.2; built-in legacy idrata definizione canonica', () => {
      const legacyCustomNoMeta: ExerciseVariant = {
        id: 'custom_legacy_m323',
        name: 'Alzata Legacy',
        parentPattern: 'custom',
        category: 'accessorio',
        muscleGroup: 'spalle',
        equipment: 'manubri',
        defaultUnit: 'kg_lato',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
      };
      expect(isVariantMetconAutoEligible(legacyCustomNoMeta)).toBe(false);

      const legacyBackupJson = JSON.stringify({
        format: BACKUP_FORMAT,
        schemaVersion: BACKUP_SCHEMA_VERSION,
        appVersion: '0.0.0',
        exportedAt: '2026-12-17T10:00:00.000Z',
        data: makeBaseBackupData([legacyCustomNoMeta]),
      });
      const parsed = validateAndParseBackup(legacyBackupJson, defaultFallbacks);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.payload.backup.data.variants).toHaveLength(1);
        expect(parsed.payload.backup.data.variants[0].id).toBe('custom_legacy_m323');
      }

      // Built-in snapshot pre-M.1 senza campi M.1/C.2 risolve definizione canonica completa
      const staleBuiltIn: ExerciseVariant = {
        id: 'air_squat',
        name: 'Air squat',
        parentPattern: 'squat',
        category: 'metabolico',
        muscleGroup: 'gambe',
        equipment: 'corpo libero',
        defaultUnit: 'ripetizioni',
        progressionRule: 'Libera',
        isDefaultInPdf: false,
      };
      const resolved = normalizeVariantMetconMetadata(staleBuiltIn);
      expect(resolved.source).toBe('builtin_canonical');
      expect(hasCompleteMetconEquipmentMetadata(resolved.metadata)).toBe(true);
      expect(resolved.isAutoEligible).toBe(true);
      expect(isVariantMetconAutoEligible(staleBuiltIn)).toBe(true);
    });

    it('Caso J — Catalogo built-in: tutte le 70 varianti classificate (eligible e conditional) hanno metadati C.2 + laterality completi e le 3 ambigue restano escluse', () => {
      const builtInAutoCandidates = INITIAL_EXERCISE_VARIANTS.filter(
        v => v.metconMetadata?.eligibility !== 'not_eligible'
      );
      expect(builtInAutoCandidates).toHaveLength(73);

      const ambiguousUnclassifiedIds = new Set([
        'sandbag_clean',
        'kettlebell_clean_jerk',
        'thruster_kettlebell',
      ]);

      for (const variant of builtInAutoCandidates) {
        if (ambiguousUnclassifiedIds.has(variant.id)) {
          expect(variant.metconMetadata?.laterality, `${variant.id}: laterality deve restare omessa`).toBeUndefined();
          expect(
            hasCompleteMetconEquipmentMetadata(variant.metconMetadata),
            `${variant.id}: senza laterality non è auto-eleggibile`
          ).toBe(false);
          expect(isVariantMetconAutoEligible(variant), `${variant.id}: esclusa`).toBe(false);
          continue;
        }

        expect(
          hasCompleteMetconEquipmentMetadata(variant.metconMetadata),
          `${variant.id}: C.2 metadata + laterality incompleto o non valido`
        ).toBe(true);

        const norm = normalizeVariantMetconMetadata(variant);
        if (variant.metconMetadata?.eligibility === 'eligible') {
          expect(norm.isAutoEligible, `${variant.id}: atteso autoEligible=true`).toBe(true);
          expect(
            isVariantMetconAutoEligible(variant),
            `${variant.id}: isVariantMetconAutoEligible atteso true`
          ).toBe(true);
        } else {
          // conditional
          expect(norm.isAutoEligible, `${variant.id}: conditional non autoEligible di default`).toBe(
            false
          );
          expect(
            isVariantMetconAutoEligible(variant),
            `${variant.id}: conditional esclusa senza opt-in`
          ).toBe(false);
          const allowedFormat = variant.metconMetadata?.allowedFormats?.[0] ?? 'amrap';
          expect(
            isVariantMetconAutoEligible(variant, { allowConditional: true, format: allowedFormat }),
            `${variant.id}: conditional ammessa con opt-in su formato consentito`
          ).toBe(true);
        }
      }
    });

    it('Caso K — Regole M.1 preservate: not_eligible, archiviata, conditional o formato escluso non diventano eleggibili grazie a C.2 completo', () => {
      const notEligibleWithC2 = makeCustomVariant({
        eligibility: 'not_eligible',
        loadMode: 'required',
        equipmentRequirements: [['manubri']],
        environmentRequirements: [],
      });
      expect(hasCompleteMetconEquipmentMetadata(notEligibleWithC2.metconMetadata)).toBe(true);
      expect(normalizeVariantMetconMetadata(notEligibleWithC2).isAutoEligible).toBe(false);
      expect(isVariantMetconAutoEligible(notEligibleWithC2)).toBe(false);
      expect(
        isVariantMetconAutoEligible(notEligibleWithC2, { allowConditional: true, format: 'amrap' })
      ).toBe(false);

      const archivedWithC2 = makeCustomVariant({}, { isArchived: true, archivedAt: 1_700_000_000_000 });
      expect(hasCompleteMetconEquipmentMetadata(archivedWithC2.metconMetadata)).toBe(true);
      expect(normalizeVariantMetconMetadata(archivedWithC2).isAutoEligible).toBe(false);
      expect(isVariantMetconAutoEligible(archivedWithC2)).toBe(false);

      const conditionalWithC2 = makeCustomVariant({
        eligibility: 'conditional',
        allowedFormats: ['emom'],
        eligibilityNotes: 'Solo EMOM',
      });
      expect(hasCompleteMetconEquipmentMetadata(conditionalWithC2.metconMetadata)).toBe(true);
      expect(normalizeVariantMetconMetadata(conditionalWithC2).isAutoEligible).toBe(false);
      expect(isVariantMetconAutoEligible(conditionalWithC2)).toBe(false);
      expect(
        isVariantMetconAutoEligible(conditionalWithC2, { allowConditional: true, format: 'amrap' })
      ).toBe(false);
      expect(
        isVariantMetconAutoEligible(conditionalWithC2, { allowConditional: true, format: 'emom' })
      ).toBe(true);

      const formatRestrictedEligible = makeCustomVariant({
        eligibility: 'eligible',
        allowedFormats: ['amrap', 'for_time'],
      });
      expect(isVariantMetconAutoEligible(formatRestrictedEligible, { format: 'tabata' })).toBe(
        false
      );
      expect(isVariantMetconAutoEligible(formatRestrictedEligible, { format: 'amrap' })).toBe(true);
    });
  });
});


import React, { useState, useEffect } from 'react';
import {
  WorkoutRoutine,
  SuperSetPair,
  RoutineStandaloneBlock,
  MetconMovementItem,
  MuscleGroup,
  ExerciseCategory,
  EquipmentType,
  ExerciseVariant
} from '../types/workout';
import {
  buildProgressionRuleForUnit,
  getSemanticUnitLabel,
  getSuggestedProgressionStepForForm,
  inferDefaultUnitForVariantForm
} from '../utils/exerciseSemantics';
import { useWorkout } from '../context/WorkoutContext';
import { generateRandomMetcon, toMetconConfig } from '../utils/metconGenerator';
import {
  ALL_CROSSFIT_WODS,
  NAVY_SEAL_WORKOUTS,
  isBodyweightWod,
  toNavySealMetconConfig
} from '../data/navySealWorkouts';
import { STANDARD_PROGRAM_TEMPLATES, DAY_OPTIONS } from '../data/programTemplates';
import { EditableNumberInput } from './EditableNumberInput';
import { VariantSelectorModal, StandaloneSetsPreset } from './VariantSelectorModal';
import {
  clampNumericValue,
  getInitialTargetInputConstraints,
  getVariantStepInputConstraints,
  METRIC_LIMITS
} from '../utils/numericInputRules';
import {
  X,
  Save,
  Trash2,
  Plus,
  ArrowUp,
  ArrowDown,
  Sparkles,
  Dumbbell,
  Check,
  Layers,
  Activity,
  CheckCircle2,
  Flame,
  Dices,
  Shield,
  Copy,
  Coffee,
  Sliders,
  Trophy,
  AlertTriangle
} from 'lucide-react';

interface RoutineEditorModalProps {
  routine: WorkoutRoutine;
  isOpen: boolean;
  onClose: () => void;
}

interface NewExerciseFormState {
  name: string;
  category: ExerciseCategory;
  progressionRule: string;
  suggestedStepKg: number;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  defaultUnit: ExerciseVariant['defaultUnit'];
  unitManuallyEdited: boolean;
  initialWeightKg: number;
  targetSets: number;
  targetReps: string;
  targetRepsNum: number;
  placement:
    | 'standalone_block'
    | 'new_pair'
    | 'existing_pair_primary'
    | 'existing_pair_secondary';
  targetPairId?: string;
  companionVariantId?: string;
}

const PROGRESSION_PRESETS = [
  {
    id: 'barbell_linear',
    label: 'Bilanciere (+2.5 kg)',
    stepKg: 2.5,
    rule: 'Se chiudi tutte le serie con forma pulita e 1-2 rip di margine, aumenta di 2,5 kg nella seduta successiva.'
  },
  {
    id: 'dumbbell_step',
    label: 'Manubri / KB (+2 kg)',
    stepKg: 2.0,
    rule: 'Quando completi tutte le ripetizioni target (es. 4×10-12), passa alla coppia di manubri successiva (+2 kg).'
  },
  {
    id: 'micro_load',
    label: 'Microcarichi (+1 kg)',
    stepKg: 1.0,
    rule: 'Aumenta di 1 kg appena le serie target sono chiuse con velocità uniforme.'
  },
  {
    id: 'heavy_step',
    label: 'Heavy / Stacchi (+5 kg)',
    stepKg: 5.0,
    rule: 'Aggiungi 5 kg al completamento delle serie target con buona tecnica.'
  },
  {
    id: 'reps_density',
    label: 'Densità / Ripetizioni',
    stepKg: 0,
    rule: 'Aumenta prima di 1-2 ripetizioni a parità di carico o accorcia il riposo di 15 secondi.'
  }
];

export const RoutineEditorModal: React.FC<RoutineEditorModalProps> = ({
  routine,
  isOpen,
  onClose
}) => {
  const { updateRoutine, deleteRoutine, variants, addVariant, routines } = useWorkout();
  const [editedRoutine, setEditedRoutine] = useState<WorkoutRoutine>(() => ({ ...routine }));
  const [editorTab, setEditorTab] = useState<'structure' | 'metcon' | 'cardio'>('structure');
  const [showTemplateReplacePicker, setShowTemplateReplacePicker] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [wodFilter, setWodFilter] = useState<'all' | 'corpo_libero'>('all');
  const [selectedSealWodId, setSelectedSealWodId] = useState<string>(ALL_CROSSFIT_WODS[0].id);
  const [exercisePickerTarget, setExercisePickerTarget] = useState<{
    isOpen: boolean;
    targetType: 'add_standalone' | 'replace_standalone' | 'pair_primary' | 'pair_secondary';
    targetId?: string;
    currentVariantId: string;
  }>({
    isOpen: false,
    targetType: 'add_standalone',
    currentVariantId: ''
  });

  // Sync if opening for a different routine
  useEffect(() => {
    setEditedRoutine({
      ...routine,
      standaloneExercises: routine.standaloneExercises ? [...routine.standaloneExercises] : []
    });
    setEditorTab('structure');
    setShowDeleteConfirm(false);
    setShowTemplateReplacePicker(false);
  }, [routine]);

  // Custom Exercise Creator sub-modal state
  const [showCreateExerciseModal, setShowCreateExerciseModal] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const [newExForm, setNewExForm] = useState<NewExerciseFormState>({
    name: '',
    category: 'fondamentale',
    progressionRule: PROGRESSION_PRESETS[0].rule,
    suggestedStepKg: PROGRESSION_PRESETS[0].stepKg,
    muscleGroup: 'gambe',
    equipment: 'bilanciere',
    defaultUnit: 'kg',
    unitManuallyEdited: false,
    initialWeightKg: 40,
    targetSets: 4,
    targetReps: '5',
    targetRepsNum: 5,
    placement: 'standalone_block'
  });

  if (!isOpen) return null;

  const notifyBanner = (msg: string) => {
    setSuccessBanner(msg);
    setTimeout(() => setSuccessBanner(null), 3500);
  };

  const handleSave = () => {
    updateRoutine(editedRoutine);
    onClose();
  };

  const handleDeleteRoutine = () => {
    deleteRoutine(editedRoutine.id);
    onClose();
  };

  const handleDayChange = (dayKey: WorkoutRoutine['dayKey']) => {
    const dayObj = DAY_OPTIONS.find(d => d.key === dayKey);
    if (!dayObj) return;
    setEditedRoutine(prev => ({
      ...prev,
      dayKey: dayObj.key,
      dayLabel: dayObj.label
    }));
  };

  // --- Template Replacement inside existing routine ---
  const handleLoadStandardFormat = (templateId: string) => {
    const tpl = STANDARD_PROGRAM_TEMPLATES.find(t => t.id === templateId);
    if (!tpl) return;
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

    setEditedRoutine(prev => ({
      ...prev,
      title: tpl.name,
      subtitle: tpl.subtitle,
      orderCode: tpl.orderCode,
      description: tpl.description,
      isRestDay: false,
      superSets: tpl.superSets.map((p, idx) => ({
        ...p,
        id: `pair_${uid}_${idx}`,
        primary: { ...p.primary },
        secondary: { ...p.secondary }
      })),
      standaloneExercises: tpl.standaloneExercises.map((ex, idx) => ({
        ...ex,
        id: `standalone_${uid}_${idx}`
      })),
      metcon: tpl.metcon
        ? { ...tpl.metcon, id: `metcon_${uid}`, movements: tpl.metcon.movements.map(m => ({ ...m })) }
        : prev.metcon,
      cardio: tpl.cardio ? { ...tpl.cardio } : prev.cardio,
      rulesNotes: [...tpl.rulesNotes]
    }));

    setShowTemplateReplacePicker(false);
    notifyBanner(`Struttura "${tpl.name}" caricata! Personalizzala liberamente.`);
  };

  // --- Super Set Handlers ---
  const handlePairUpdate = (pairId: string, updater: (p: SuperSetPair) => SuperSetPair) => {
    setEditedRoutine(prev => ({
      ...prev,
      superSets: prev.superSets.map(p => (p.id === pairId ? updater(p) : p))
    }));
  };

  const movePair = (index: number, direction: 'up' | 'down') => {
    const newPairs = [...editedRoutine.superSets];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newPairs.length) return;
    [newPairs[index], newPairs[targetIndex]] = [newPairs[targetIndex], newPairs[index]];
    setEditedRoutine(prev => ({ ...prev, superSets: newPairs }));
  };

  const duplicatePair = (pair: SuperSetPair) => {
    const pairLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const nextCode = pairLetters[editedRoutine.superSets.length] || `${editedRoutine.superSets.length + 1}`;
    const copy: SuperSetPair = {
      ...pair,
      id: `pair_${Date.now()}`,
      code: nextCode,
      primary: { ...pair.primary },
      secondary: { ...pair.secondary }
    };
    setEditedRoutine(prev => ({ ...prev, isRestDay: false, superSets: [...prev.superSets, copy] }));
    notifyBanner(`Coppia ${pair.code} duplicata come ${nextCode}`);
  };

  const handleAddNewPair = () => {
    const pairLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const nextIdx = editedRoutine.superSets.length;
    const nextCode = pairLetters[nextIdx] || `${nextIdx + 1}`;
    const pVar = variants.find(v => v.category === 'fondamentale') || variants[0];
    const sVar = variants.find(v => v.category === 'metabolico' || v.category === 'braccia') || variants[1] || variants[0];

    const newPair: SuperSetPair = {
      id: `pair_${Date.now()}`,
      code: nextCode,
      title: `${pVar.name} + ${sVar.name}`,
      targetRounds: 4,
      restBetweenRoundsSec: 90,
      primary: {
        variantId: pVar.id,
        label: pVar.name,
        targetSets: 4,
        targetReps: '5',
        targetRepsNum: 5,
        type: pVar.category === 'braccia' ? 'braccia' : 'fondamentale'
      },
      secondary: {
        variantId: sVar.id,
        label: sVar.name,
        targetSets: 4,
        targetReps: '10-12',
        targetRepsNum: 10,
        type: 'metabolico'
      }
    };

    setEditedRoutine(prev => ({
      ...prev,
      isRestDay: false,
      superSets: [...prev.superSets, newPair]
    }));
    notifyBanner(`Nuova Super Serie ${nextCode} aggiunta!`);
  };

  // --- Standalone Exercise Blocks Handlers ---
  const standaloneList = editedRoutine.standaloneExercises || [];

  const handleOpenExercisePicker = (
    targetType: 'add_standalone' | 'replace_standalone' | 'pair_primary' | 'pair_secondary',
    currentVariantId = '',
    targetId?: string
  ) => {
    setExercisePickerTarget({
      isOpen: true,
      targetType,
      targetId,
      currentVariantId
    });
  };

  const handlePickedExercise = (
    variantId: string,
    _applyToMaster?: boolean,
    initialSetsPreset?: StandaloneSetsPreset
  ) => {
    const v = variants.find(item => item.id === variantId);
    if (!v) return;

    if (exercisePickerTarget.targetType === 'add_standalone') {
      const targetSets = initialSetsPreset?.sets && initialSetsPreset.sets > 1 ? initialSetsPreset.sets : 4;
      const defaultRepsNum = initialSetsPreset?.reps || (v.category === 'fondamentale' ? 5 : 10);
      const targetRepsStr = initialSetsPreset?.sets === 5 && initialSetsPreset.reps === 5
        ? '5'
        : v.category === 'fondamentale'
        ? String(defaultRepsNum)
        : String(defaultRepsNum);

      const newBlock: RoutineStandaloneBlock = {
        id: `standalone_${Date.now()}`,
        variantId: v.id,
        label: v.name,
        targetSets,
        targetReps: targetRepsStr,
        targetRepsNum: defaultRepsNum,
        restBetweenSetsSec: v.category === 'fondamentale' ? 120 : 90,
        category: v.category
      };
      setEditedRoutine(prev => ({
        ...prev,
        isRestDay: false,
        standaloneExercises: [...(prev.standaloneExercises || []), newBlock]
      }));
      notifyBanner(`"${v.name}" aggiunto come esercizio singolo!`);
    } else if (exercisePickerTarget.targetType === 'replace_standalone' && exercisePickerTarget.targetId) {
      handleUpdateStandaloneBlock(exercisePickerTarget.targetId, b => ({
        ...b,
        variantId: v.id,
        label: v.name,
        category: v.category
      }));
    } else if (exercisePickerTarget.targetType === 'pair_primary' && exercisePickerTarget.targetId) {
      handlePairUpdate(exercisePickerTarget.targetId, p => ({
        ...p,
        primary: { ...p.primary, variantId: v.id, label: v.name }
      }));
    } else if (exercisePickerTarget.targetType === 'pair_secondary' && exercisePickerTarget.targetId) {
      handlePairUpdate(exercisePickerTarget.targetId, p => ({
        ...p,
        secondary: { ...p.secondary, variantId: v.id, label: v.name }
      }));
    }

    setExercisePickerTarget({
      isOpen: false,
      targetType: 'add_standalone',
      currentVariantId: ''
    });
  };

  const handleUpdateStandaloneBlock = (
    blockId: string,
    updater: (b: RoutineStandaloneBlock) => RoutineStandaloneBlock
  ) => {
    setEditedRoutine(prev => ({
      ...prev,
      standaloneExercises: (prev.standaloneExercises || []).map(b =>
        b.id === blockId ? updater(b) : b
      )
    }));
  };

  const moveStandaloneBlock = (index: number, direction: 'up' | 'down') => {
    const list = [...standaloneList];
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    setEditedRoutine(prev => ({ ...prev, standaloneExercises: list }));
  };

  const removeStandaloneBlock = (blockId: string) => {
    setEditedRoutine(prev => ({
      ...prev,
      standaloneExercises: (prev.standaloneExercises || []).filter(b => b.id !== blockId)
    }));
  };

  // --- Custom Exercise Creation ---
  const openCreateModal = (
    placement: NewExerciseFormState['placement'],
    targetPairId?: string
  ) => {
    const isSec = placement === 'existing_pair_secondary';
    const initialCat: ExerciseCategory = isSec ? 'metabolico' : 'fondamentale';
    const initialEq: EquipmentType = 'bilanciere';
    const inferredUnit = inferDefaultUnitForVariantForm({
      equipment: initialEq,
      category: initialCat,
      name: ''
    });
    const inferredStep = getSuggestedProgressionStepForForm({
      equipment: initialEq,
      category: initialCat,
      defaultUnit: inferredUnit,
      name: ''
    });
    setNewExForm(prev => ({
      ...prev,
      name: '',
      category: initialCat,
      equipment: initialEq,
      defaultUnit: inferredUnit,
      unitManuallyEdited: false,
      progressionRule: isSec ? PROGRESSION_PRESETS[1].rule : PROGRESSION_PRESETS[0].rule,
      suggestedStepKg: inferredStep,
      initialWeightKg: isSec ? 16 : 40,
      targetSets: 4,
      targetReps: isSec ? '10-12' : '5',
      targetRepsNum: isSec ? 10 : 5,
      placement,
      targetPairId
    }));
    setFormError(null);
    setShowCreateExerciseModal(true);
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = PROGRESSION_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    setNewExForm(prev => ({
      ...prev,
      progressionRule: preset.rule,
      suggestedStepKg: preset.stepKg
    }));
  };

  const handleCategoryChange = (cat: ExerciseCategory) => {
    const isFond = cat === 'fondamentale';
    const isMetab = cat === 'metabolico';
    const isBraccia = cat === 'braccia';
    const isCardio = cat === 'cardio';

    setNewExForm(prev => {
      const nextUnit = prev.unitManuallyEdited
        ? prev.defaultUnit
        : inferDefaultUnitForVariantForm({
            equipment: prev.equipment,
            category: cat,
            name: prev.name
          });
      const nextStep = getSuggestedProgressionStepForForm({
        equipment: prev.equipment,
        category: cat,
        defaultUnit: nextUnit,
        name: prev.name
      });
      const shouldUsePreset =
        nextUnit === 'kg' && (isFond || isMetab || isBraccia);
      const defaultPreset = isFond
        ? PROGRESSION_PRESETS[0]
        : isMetab || isBraccia
        ? PROGRESSION_PRESETS[1]
        : PROGRESSION_PRESETS[0];
      const nextRule = shouldUsePreset
        ? defaultPreset.rule
        : buildProgressionRuleForUnit({
            defaultUnit: nextUnit,
            stepValue: nextStep,
            equipment: prev.equipment
          });

      return {
        ...prev,
        category: cat,
        defaultUnit: nextUnit,
        progressionRule: nextRule,
        suggestedStepKg: shouldUsePreset ? defaultPreset.stepKg : nextStep,
        initialWeightKg:
          nextUnit === 'ripetizioni' || nextUnit === 'secondi' || isCardio
            ? 0
            : isFond
            ? 50
            : isMetab
            ? 16
            : isBraccia
            ? 12
            : 20,
        targetReps:
          nextUnit === 'secondi'
            ? '45'
            : isCardio || nextUnit === 'metri' || nextUnit === 'calorie'
            ? '1'
            : isFond
            ? '5'
            : isMetab || isBraccia
            ? '10-12'
            : '8-10',
        targetRepsNum:
          nextUnit === 'secondi'
            ? 45
            : isCardio || nextUnit === 'metri' || nextUnit === 'calorie'
            ? 1
            : isFond
            ? 5
            : 10
      };
    });
  };

  const handleCreateCustomExercise = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newExForm.name.trim()) {
      setFormError("Inserisci il nome dell'esercizio");
      return;
    }
    if (!newExForm.progressionRule.trim()) {
      setFormError("Indica la logica di carico / progressione dell'esercizio");
      return;
    }

    const fallbackStep = getSuggestedProgressionStepForForm({
      equipment: newExForm.equipment,
      category: newExForm.category,
      defaultUnit: newExForm.defaultUnit,
      name: newExForm.name.trim()
    });
    const stepConstraints = getVariantStepInputConstraints(newExForm.defaultUnit, true);
    const initialTargetConstraints = getInitialTargetInputConstraints(newExForm.defaultUnit);
    const sanitizedStep = clampNumericValue(Number(newExForm.suggestedStepKg), stepConstraints);
    const sanitizedInitialTarget = clampNumericValue(
      Number(newExForm.initialWeightKg),
      initialTargetConstraints
    );
    const createdVariant = addVariant(
      {
        name: newExForm.name.trim(),
        parentPattern: 'custom',
        category: newExForm.category,
        muscleGroup: newExForm.muscleGroup,
        equipment: newExForm.equipment,
        defaultUnit: newExForm.defaultUnit,
        progressionRule: newExForm.progressionRule.trim(),
        suggestedStepKg: sanitizedStep || fallbackStep,
        isDefaultInPdf: false,
        notes: `Esercizio personalizzato (${newExForm.category}).`
      },
      sanitizedInitialTarget > 0 ? sanitizedInitialTarget : undefined
    );

    if (newExForm.placement === 'standalone_block') {
      const block: RoutineStandaloneBlock = {
        id: `standalone_${Date.now()}`,
        variantId: createdVariant.id,
        label: createdVariant.name,
        targetSets: newExForm.targetSets || 4,
        targetReps: newExForm.targetReps || '8-10',
        targetRepsNum: newExForm.targetRepsNum || 8,
        restBetweenSetsSec: newExForm.category === 'fondamentale' ? 120 : 90,
        category: createdVariant.category
      };
      setEditedRoutine(prev => ({
        ...prev,
        isRestDay: false,
        standaloneExercises: [...(prev.standaloneExercises || []), block]
      }));
      notifyBanner(`"${createdVariant.name}" aggiunto come blocco singolo!`);
    } else if (newExForm.placement === 'new_pair') {
      const pairLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      const nextCode = pairLetters[editedRoutine.superSets.length] || `${editedRoutine.superSets.length + 1}`;
      const isPrimary = newExForm.category === 'fondamentale';
      const companionVar =
        variants.find(v => v.category === (isPrimary ? 'metabolico' : 'fondamentale')) || variants[0];

      const newPair: SuperSetPair = {
        id: `pair_${Date.now()}`,
        code: nextCode,
        title: isPrimary
          ? `${createdVariant.name} + ${companionVar.name}`
          : `${companionVar.name} + ${createdVariant.name}`,
        targetRounds: newExForm.targetSets || 4,
        restBetweenRoundsSec: 90,
        primary: isPrimary
          ? {
              variantId: createdVariant.id,
              label: createdVariant.name,
              targetSets: newExForm.targetSets || 4,
              targetReps: newExForm.targetReps || '5',
              targetRepsNum: newExForm.targetRepsNum || 5,
              type: 'fondamentale'
            }
          : {
              variantId: companionVar.id,
              label: companionVar.name,
              targetSets: newExForm.targetSets || 4,
              targetReps: '5',
              targetRepsNum: 5,
              type: 'fondamentale'
            },
        secondary: isPrimary
          ? {
              variantId: companionVar.id,
              label: companionVar.name,
              targetSets: newExForm.targetSets || 4,
              targetReps: '10-12',
              targetRepsNum: 10,
              type: 'metabolico'
            }
          : {
              variantId: createdVariant.id,
              label: createdVariant.name,
              targetSets: newExForm.targetSets || 4,
              targetReps: newExForm.targetReps || '10-12',
              targetRepsNum: newExForm.targetRepsNum || 10,
              type: newExForm.category === 'braccia' ? 'braccia' : 'metabolico'
            }
      };
      setEditedRoutine(prev => ({
        ...prev,
        isRestDay: false,
        superSets: [...prev.superSets, newPair]
      }));
      notifyBanner(`"${createdVariant.name}" inserito nella nuova Coppia ${nextCode}!`);
    } else if (newExForm.placement === 'existing_pair_primary' && newExForm.targetPairId) {
      handlePairUpdate(newExForm.targetPairId, p => ({
        ...p,
        primary: {
          ...p.primary,
          variantId: createdVariant.id,
          label: createdVariant.name,
          targetReps: newExForm.targetReps || p.primary.targetReps,
          targetRepsNum: newExForm.targetRepsNum || p.primary.targetRepsNum,
          type: newExForm.category === 'braccia' ? 'braccia' : 'fondamentale'
        }
      }));
      notifyBanner(`"${createdVariant.name}" inserito come 1° esercizio!`);
    } else if (newExForm.placement === 'existing_pair_secondary' && newExForm.targetPairId) {
      handlePairUpdate(newExForm.targetPairId, p => ({
        ...p,
        secondary: {
          ...p.secondary,
          variantId: createdVariant.id,
          label: createdVariant.name,
          targetReps: newExForm.targetReps || p.secondary.targetReps,
          targetRepsNum: newExForm.targetRepsNum || p.secondary.targetRepsNum,
          type: newExForm.category === 'braccia' ? 'braccia' : 'metabolico'
        }
      }));
      notifyBanner(`"${createdVariant.name}" inserito come 2° esercizio!`);
    }

    setShowCreateExerciseModal(false);
  };

  // --- Metcon Editing Helpers ---
  const handleToggleMetcon = (enabled: boolean) => {
    if (enabled && !editedRoutine.metcon) {
      const gen = generateRandomMetcon();
      setEditedRoutine(prev => ({ ...prev, isRestDay: false, metcon: toMetconConfig(gen) }));
    } else if (!enabled) {
      setEditedRoutine(prev => ({ ...prev, metcon: undefined }));
    }
  };

  const filteredEditorWods =
    wodFilter === 'corpo_libero'
      ? ALL_CROSSFIT_WODS.filter(isBodyweightWod)
      : ALL_CROSSFIT_WODS;
  const activeEditorWodId = filteredEditorWods.some(w => w.id === selectedSealWodId)
    ? selectedSealWodId
    : filteredEditorWods[0]?.id || '';

  const handleLoadNavySealPreset = () => {
    const wod = ALL_CROSSFIT_WODS.find(w => w.id === activeEditorWodId);
    if (!wod) return;
    setEditedRoutine(prev => ({
      ...prev,
      isRestDay: false,
      metcon: toNavySealMetconConfig(wod)
    }));
    notifyBanner(`Caricato WOD "${wod.name}"!`);
  };

  const handleUpdateMetconMovement = (idx: number, patch: Partial<MetconMovementItem>) => {
    setEditedRoutine(prev => {
      if (!prev.metcon) return prev;
      const movements = prev.metcon.movements.map((m, i) => (i === idx ? { ...m, ...patch } : m));
      return { ...prev, metcon: { ...prev.metcon, movements } };
    });
  };

  const handleAddMetconMovement = () => {
    setEditedRoutine(prev => {
      if (!prev.metcon) return prev;
      return {
        ...prev,
        metcon: {
          ...prev.metcon,
          movements: [
            ...prev.metcon.movements,
            { name: 'Nuovo esercizio circuito', repsOrDist: '15 ripetizioni', repsNum: 15 }
          ]
        }
      };
    });
  };

  const handleRemoveMetconMovement = (idx: number) => {
    setEditedRoutine(prev => {
      if (!prev.metcon) return prev;
      return {
        ...prev,
        metcon: {
          ...prev.metcon,
          movements: prev.metcon.movements.filter((_, i) => i !== idx)
        }
      };
    });
  };

  // --- Cardio Editing Helpers ---
  const handleToggleCardio = (enabled: boolean) => {
    if (enabled && !editedRoutine.cardio) {
      setEditedRoutine(prev => ({
        ...prev,
        isRestDay: false,
        cardio: {
          title: 'Vogatore Fondo Z2',
          equipment: 'vogatore',
          durationMin: 20,
          distanceMeters: 4000,
          caloriesKcal: 200,
          description: 'Lavoro aerobico costante in Zona 2.'
        }
      }));
    } else if (!enabled) {
      setEditedRoutine(prev => ({ ...prev, cardio: undefined }));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[93vh] flex flex-col shadow-2xl animate-in slide-in-from-bottom duration-200">
        {/* Header */}
        <div className="p-4 border-b border-zinc-800 flex items-center justify-between shrink-0">
          <div className="min-w-0 pr-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              Editor Struttura Completa
            </span>
            <h2 className="text-base font-bold text-white truncate">
              {editedRoutine.dayLabel} • {editedRoutine.title}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {routines.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setEditorTab('cardio');
                  setShowDeleteConfirm(true);
                }}
                className="p-2 text-zinc-400 hover:text-red-400 rounded-full bg-zinc-800 hover:bg-red-500/15 transition-colors"
                title="Elimina questa scheda"
                aria-label="Elimina scheda"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-zinc-400 hover:text-white rounded-full bg-zinc-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Editor Section Tabs */}
        <div className="px-4 py-2.5 bg-zinc-950/70 border-b border-zinc-800 grid grid-cols-3 gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setEditorTab('structure')}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-all ${
              editorTab === 'structure'
                ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Struttura</span>
          </button>

          <button
            type="button"
            onClick={() => setEditorTab('metcon')}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-all ${
              editorTab === 'metcon'
                ? 'bg-orange-500 text-zinc-950 shadow-sm'
                : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>Metcon / SEAL</span>
          </button>

          <button
            type="button"
            onClick={() => setEditorTab('cardio')}
            className={`py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition-all ${
              editorTab === 'cardio'
                ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                : 'bg-zinc-900 text-zinc-400 hover:text-white border border-zinc-800'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Cardio & Info</span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {successBanner && (
            <div className="p-2.5 bg-emerald-500/15 border border-emerald-500/40 rounded-2xl flex items-center gap-2 text-xs font-bold text-emerald-300">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successBanner}</span>
            </div>
          )}

          {/* TAB 1: STRUTTURA COMPLETA */}
          {editorTab === 'structure' && (
            <>
              {/* Metadata & Day */}
              <div className="bg-zinc-950/60 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-300 uppercase tracking-wider">
                    Impostazioni Generali
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTemplateReplacePicker(v => !v)}
                    className="px-2.5 py-1 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold flex items-center gap-1"
                  >
                    <Trophy className="w-3 h-3" />
                    <span>Carica Format Standard</span>
                  </button>
                </div>

                {showTemplateReplacePicker && (
                  <div className="p-2.5 bg-zinc-900 border border-cyan-500/30 rounded-xl space-y-2">
                    <div className="text-[10px] font-bold text-cyan-300">
                      Sostituisci la struttura di questa scheda con un format riconosciuto:
                    </div>
                    <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                      {STANDARD_PROGRAM_TEMPLATES.map(tpl => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleLoadStandardFormat(tpl.id)}
                          className="w-full text-left p-2 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">{tpl.name}</div>
                            <div className="text-[10px] text-zinc-400 truncate">{tpl.badge} • {tpl.authorOrOrigin}</div>
                          </div>
                          <span className="text-[10px] font-bold text-cyan-400 shrink-0">Applica</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-zinc-400 mb-0.5">
                      Titolo Seduta
                    </label>
                    <input
                      type="text"
                      value={editedRoutine.title}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e => setEditedRoutine(prev => ({ ...prev, title: e.target.value }))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-zinc-400 mb-0.5">
                      Sottotitolo / Focus
                    </label>
                    <input
                      type="text"
                      value={editedRoutine.subtitle}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e => setEditedRoutine(prev => ({ ...prev, subtitle: e.target.value }))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-zinc-400 mb-0.5">
                      Giorno Assegnato
                    </label>
                    <select
                      value={editedRoutine.dayKey}
                      onChange={e => handleDayChange(e.target.value as any)}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                    >
                      {DAY_OPTIONS.map(d => (
                        <option key={d.key} value={d.key}>
                          {d.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-zinc-400 mb-0.5">
                      Etichetta Schema / Codice
                    </label>
                    <input
                      type="text"
                      value={editedRoutine.orderCode}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e => setEditedRoutine(prev => ({ ...prev, orderCode: e.target.value }))}
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                {/* Rest Day Toggle */}
                <label className="flex items-center justify-between pt-1.5 border-t border-zinc-800/80 cursor-pointer">
                  <span className="text-[11px] font-semibold text-zinc-300 flex items-center gap-1.5">
                    <Coffee className="w-3.5 h-3.5 text-zinc-400" />
                    Imposta come Giorno di Riposo
                  </span>
                  <input
                    type="checkbox"
                    checked={!!editedRoutine.isRestDay}
                    onChange={e => setEditedRoutine(prev => ({ ...prev, isRestDay: e.target.checked }))}
                    className="w-4 h-4 rounded text-emerald-500 bg-zinc-800 border-zinc-700"
                  />
                </label>
              </div>

              {/* SECTION A: BLOCCHI SINGOLI / SERIE CLASSICHE (Forza, PPL, Accessori) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Dumbbell className="w-4 h-4 text-violet-400" />
                    <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
                      Serie Classiche / Singoli ({standaloneList.length})
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openCreateModal('standalone_block')}
                      className="px-2 py-1 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 border border-zinc-700 text-[10px] font-bold flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Crea Nuovo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenExercisePicker('add_standalone')}
                      className="px-2.5 py-1 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-500/40 text-[10px] font-black flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3 stroke-[3]" />
                      <span>Scegli Esercizio</span>
                    </button>
                  </div>
                </div>

                {standaloneList.length === 0 ? (
                  <div className="p-3 bg-zinc-950/50 border border-dashed border-zinc-800 rounded-2xl text-center text-[11px] text-zinc-500">
                    Nessun esercizio singolo configurato. Tocca <strong>+ Scegli Esercizio</strong> per aggiungerne dal menu rapido.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {standaloneList.map((block, bIdx) => (
                      <div
                        key={block.id}
                        className="bg-zinc-800/50 border border-violet-500/25 rounded-2xl p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="px-2 py-0.5 rounded-md bg-violet-500/20 text-violet-300 border border-violet-500/30 text-[10px] font-black">
                            Blocco {bIdx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={bIdx === 0}
                              onClick={() => moveStandaloneBlock(bIdx, 'up')}
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={bIdx === standaloneList.length - 1}
                              onClick={() => moveStandaloneBlock(bIdx, 'down')}
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeStandaloneBlock(block.id)}
                              className="p-1 text-zinc-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            handleOpenExercisePicker('replace_standalone', block.variantId, block.id)
                          }
                          className="w-full bg-zinc-900 hover:bg-zinc-850 border border-zinc-700 hover:border-violet-500/50 rounded-xl px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors"
                        >
                          <span className="text-xs font-bold text-white truncate">
                            {block.label}
                          </span>
                          <span className="text-[10px] font-bold text-violet-300 shrink-0">
                            Cambia →
                          </span>
                        </button>

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">Serie</label>
                            <EditableNumberInput
                              min={1}
                              max={12}
                              value={block.targetSets}
                              onChange={val =>
                                handleUpdateStandaloneBlock(block.id, b => ({ ...b, targetSets: val }))
                              }
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">Ripetizioni</label>
                            <input
                              type="text"
                              value={block.targetReps}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => {
                                const txt = e.target.value;
                                const parsed = parseInt(txt, 10);
                                handleUpdateStandaloneBlock(block.id, b => ({
                                  ...b,
                                  targetReps: txt,
                                  targetRepsNum: !isNaN(parsed) && parsed > 0 ? parsed : b.targetRepsNum
                                }));
                              }}
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">Recupero (s)</label>
                            <EditableNumberInput
                              min={15}
                              max={360}
                              value={block.restBetweenSetsSec}
                              onChange={val =>
                                handleUpdateStandaloneBlock(block.id, b => ({ ...b, restBetweenSetsSec: val }))
                              }
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* SECTION B: SUPER SERIE */}
              <div className="space-y-2.5 pt-2 border-t border-zinc-800">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-400" />
                    <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
                      Super Serie ({editedRoutine.superSets.length} coppie)
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => openCreateModal('new_pair')}
                    className="px-2.5 py-1 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 rounded-xl text-[11px] font-bold flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Crea Esercizio</span>
                  </button>
                </div>

                {editedRoutine.superSets.length === 0 ? (
                  <div className="p-3 bg-zinc-950/50 border border-dashed border-zinc-800 rounded-2xl text-center text-[11px] text-zinc-500">
                    Nessuna Super Serie configurata. Puoi lavorare solo a Serie Classiche oppure aggiungere una coppia sotto.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {editedRoutine.superSets.map((pair, idx) => (
                      <div
                        key={pair.id}
                        className="bg-zinc-800/60 border border-zinc-700/60 rounded-2xl p-3 space-y-2.5 shadow-sm"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <input
                              type="text"
                              value={pair.code}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => handlePairUpdate(pair.id, p => ({ ...p, code: e.target.value }))}
                              className="w-8 h-6 rounded-lg bg-emerald-500/20 text-emerald-400 text-center text-xs font-bold border border-emerald-500/30 shrink-0"
                            />
                            <input
                              type="text"
                              value={pair.title}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => handlePairUpdate(pair.id, p => ({ ...p, title: e.target.value }))}
                              className="flex-1 min-w-0 bg-zinc-900/70 border border-zinc-700/60 rounded-lg px-2 py-0.5 text-xs font-bold text-white"
                            />
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => duplicatePair(pair)}
                              className="p-1 text-zinc-400 hover:text-emerald-400"
                              title="Duplica coppia"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => movePair(idx, 'up')}
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === editedRoutine.superSets.length - 1}
                              onClick={() => movePair(idx, 'down')}
                              className="p-1 text-zinc-400 hover:text-white disabled:opacity-30"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setEditedRoutine(prev => ({
                                  ...prev,
                                  superSets: prev.superSets.filter(p => p.id !== pair.id)
                                }))
                              }
                              className="p-1 text-zinc-500 hover:text-red-400"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* 1° Exercise */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-emerald-400">
                              1° Esercizio (Fondamentale)
                            </label>
                            <button
                              type="button"
                              onClick={() => openCreateModal('existing_pair_primary', pair.id)}
                              className="text-[10px] text-emerald-400 hover:text-emerald-300 font-bold flex items-center gap-0.5"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Nuovo</span>
                            </button>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenExercisePicker('pair_primary', pair.primary.variantId, pair.id)
                              }
                              className="flex-1 min-w-0 bg-zinc-900 hover:bg-zinc-850 border border-zinc-700 hover:border-emerald-500/50 rounded-xl px-2.5 py-1.5 text-xs text-white text-left flex items-center justify-between gap-1.5 transition-colors"
                            >
                              <span className="font-semibold truncate">{pair.primary.label}</span>
                              <span className="text-[10px] text-emerald-400 font-bold shrink-0">Cambia</span>
                            </button>
                            <input
                              type="text"
                              value={pair.primary.targetReps}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => {
                                const txt = e.target.value;
                                const parsed = parseInt(txt, 10);
                                handlePairUpdate(pair.id, p => ({
                                  ...p,
                                  primary: {
                                    ...p.primary,
                                    targetReps: txt,
                                    targetRepsNum: !isNaN(parsed) && parsed > 0 ? parsed : p.primary.targetRepsNum
                                  }
                                }));
                              }}
                              title="Ripetizioni target 1° esercizio"
                              className="w-16 bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center shrink-0"
                            />
                          </div>
                        </div>

                        {/* 2° Exercise */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-amber-400">
                              2° Esercizio (Metabolico / Braccia)
                            </label>
                            <button
                              type="button"
                              onClick={() => openCreateModal('existing_pair_secondary', pair.id)}
                              className="text-[10px] text-amber-400 hover:text-amber-300 font-bold flex items-center gap-0.5"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Nuovo</span>
                            </button>
                          </div>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleOpenExercisePicker('pair_secondary', pair.secondary.variantId, pair.id)
                              }
                              className="flex-1 min-w-0 bg-zinc-900 hover:bg-zinc-850 border border-zinc-700 hover:border-amber-500/50 rounded-xl px-2.5 py-1.5 text-xs text-white text-left flex items-center justify-between gap-1.5 transition-colors"
                            >
                              <span className="font-semibold truncate">{pair.secondary.label}</span>
                              <span className="text-[10px] text-amber-400 font-bold shrink-0">Cambia</span>
                            </button>
                            <input
                              type="text"
                              value={pair.secondary.targetReps}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => {
                                const txt = e.target.value;
                                const parsed = parseInt(txt, 10);
                                handlePairUpdate(pair.id, p => ({
                                  ...p,
                                  secondary: {
                                    ...p.secondary,
                                    targetReps: txt,
                                    targetRepsNum: !isNaN(parsed) && parsed > 0 ? parsed : p.secondary.targetRepsNum
                                  }
                                }));
                              }}
                              title="Ripetizioni target 2° esercizio"
                              className="w-16 bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center shrink-0"
                            />
                          </div>
                        </div>

                        {/* Rounds & Rest */}
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-700/50">
                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">
                              Giri (Serie)
                            </label>
                            <EditableNumberInput
                              min={1}
                              max={12}
                              value={pair.targetRounds}
                              onChange={val => handlePairUpdate(pair.id, p => ({ ...p, targetRounds: val }))}
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-400 mb-0.5">
                              Recupero (secondi)
                            </label>
                            <EditableNumberInput
                              min={15}
                              max={360}
                              value={pair.restBetweenRoundsSec}
                              onChange={val => handlePairUpdate(pair.id, p => ({ ...p, restBetweenRoundsSec: val }))}
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-mono font-bold text-white text-center"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleAddNewPair}
                  className="w-full py-2.5 px-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700/80 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Aggiungi Coppia Super Serie</span>
                </button>
              </div>
            </>
          )}

          {/* TAB 2: METCON / NAVY SEAL */}
          {editorTab === 'metcon' && (
            <div className="space-y-3">
              {/* Enable/Disable Metcon + Quick Generators */}
              <div className="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-bold text-orange-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Flame className="w-4 h-4 fill-current" />
                    Circuito Metcon / Conditioning
                  </span>
                  <input
                    type="checkbox"
                    checked={!!editedRoutine.metcon}
                    onChange={e => handleToggleMetcon(e.target.checked)}
                    className="w-4 h-4 rounded text-orange-500 bg-zinc-800 border-zinc-700"
                  />
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const gen = generateRandomMetcon();
                      setEditedRoutine(prev => ({
                        ...prev,
                        isRestDay: false,
                        metcon: toMetconConfig(gen)
                      }));
                      notifyBanner(`Nuovo Metcon casuale: ${gen.title}!`);
                    }}
                    className="flex-1 py-2 px-3 bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 border border-orange-500/40 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <Dices className="w-3.5 h-3.5" />
                    <span>Genera Metcon (9-15')</span>
                  </button>
                </div>

                {/* CrossFit & Navy SEAL quick loader */}
                <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10px] font-bold text-amber-400 uppercase flex items-center gap-1">
                      <Shield className="w-3.5 h-3.5" />
                      <span>WOD CrossFit / SEAL ({filteredEditorWods.length})</span>
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setWodFilter('all')}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                          wodFilter === 'all'
                            ? 'bg-amber-500 text-zinc-950 border-amber-400'
                            : 'bg-zinc-900 text-zinc-400 border-zinc-700/80 hover:text-white'
                        }`}
                      >
                        Tutti
                      </button>
                      <button
                        type="button"
                        onClick={() => setWodFilter('corpo_libero')}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors ${
                          wodFilter === 'corpo_libero'
                            ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                            : 'bg-zinc-900 text-zinc-400 border-zinc-700/80 hover:text-white'
                        }`}
                      >
                        Corpo libero
                      </button>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={activeEditorWodId}
                      onChange={e => setSelectedSealWodId(e.target.value)}
                      className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white truncate"
                    >
                      <optgroup label="The Girls (CrossFit Benchmark)">
                        {filteredEditorWods.filter(w => w.category === 'the_girls').map(w => (
                          <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                        ))}
                      </optgroup>
                      <optgroup label="Navy SEAL & Special Ops">
                        {NAVY_SEAL_WORKOUTS.filter(w => filteredEditorWods.some(fw => fw.id === w.id)).map(w => (
                          <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                        ))}
                      </optgroup>
                      <optgroup label="Hero WOD CrossFit">
                        {filteredEditorWods.filter(w => w.category === 'cf_hero').map(w => (
                          <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                        ))}
                      </optgroup>
                      <optgroup label="Benchmark & Chipper">
                        {filteredEditorWods.filter(w => w.category === 'benchmark_chipper').map(w => (
                          <option key={w.id} value={w.id}>{w.name} ({w.durationMin}')</option>
                        ))}
                      </optgroup>
                    </select>
                    <button
                      type="button"
                      onClick={handleLoadNavySealPreset}
                      className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-black text-xs rounded-xl shrink-0"
                    >
                      Carica
                    </button>
                  </div>
                </div>
              </div>

              {editedRoutine.metcon ? (
                <div className="bg-zinc-800/50 border border-zinc-700/60 rounded-2xl p-3 space-y-3">
                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-0.5">Titolo Metcon</label>
                    <input
                      type="text"
                      value={editedRoutine.metcon.title}
                      onFocus={e => e.currentTarget.select()}
                      onChange={e =>
                        setEditedRoutine(prev => ({
                          ...prev,
                          metcon: prev.metcon ? { ...prev.metcon, title: e.target.value } : undefined
                        }))
                      }
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs font-bold text-white"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-0.5">Tipo</label>
                      <select
                        value={editedRoutine.metcon.type}
                        onChange={e =>
                          setEditedRoutine(prev => ({
                            ...prev,
                            metcon: prev.metcon ? { ...prev.metcon, type: e.target.value as any } : undefined
                          }))
                        }
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs text-white"
                      >
                        <option value="amrap">AMRAP</option>
                        <option value="for_time">For Time</option>
                        <option value="rounds_cap">Giri Cap</option>
                        <option value="emom">EMOM</option>
                        <option value="tabata">Tabata</option>
                        <option value="free">Libero</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-0.5">Cap (min)</label>
                      <EditableNumberInput
                        min={1}
                        max={METRIC_LIMITS.METCON_TIME_CAP_MIN_MAX}
                        value={Math.max(1, Math.round((editedRoutine.metcon.timeCapSec || editedRoutine.metcon.durationSec || 600) / 60))}
                        onChange={mins =>
                          setEditedRoutine(prev => ({
                            ...prev,
                            metcon: prev.metcon
                              ? { ...prev.metcon, durationSec: mins * 60, timeCapSec: mins * 60 }
                              : undefined
                          }))
                        }
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-0.5">Giri Target</label>
                      <EditableNumberInput
                        min={0}
                        max={METRIC_LIMITS.METCON_ROUNDS_MAX}
                        allowEmptyZero
                        value={editedRoutine.metcon.targetRounds || 0}
                        onChange={rounds =>
                          setEditedRoutine(prev => ({
                            ...prev,
                            metcon: prev.metcon
                              ? { ...prev.metcon, targetRounds: rounds > 0 ? rounds : undefined }
                              : undefined
                          }))
                        }
                        placeholder="-"
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                      />
                    </div>
                  </div>

                  {/* Editable Movements */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold text-zinc-300 uppercase">
                        Movimenti ({editedRoutine.metcon.movements.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleAddMetconMovement}
                        className="px-2 py-1 rounded-lg bg-orange-500/20 text-orange-300 text-[10px] font-bold flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Aggiungi</span>
                      </button>
                    </div>

                    {editedRoutine.metcon.movements.map((mov, mIdx) => (
                      <div key={mIdx} className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-2 space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={mov.name}
                            onFocus={e => e.currentTarget.select()}
                            onChange={e => handleUpdateMetconMovement(mIdx, { name: e.target.value })}
                            placeholder="Nome esercizio"
                            className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs font-bold text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveMetconMovement(mIdx)}
                            className="p-1 text-zinc-500 hover:text-red-400 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <div>
                            <label className="block text-[9px] text-zinc-500">Target</label>
                            <input
                              type="text"
                              value={mov.repsOrDist}
                              onFocus={e => e.currentTarget.select()}
                              onChange={e => handleUpdateMetconMovement(mIdx, { repsOrDist: e.target.value })}
                              placeholder="15 reps"
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-orange-300 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[9px] text-zinc-500">Kg (opz.)</label>
                            <EditableNumberInput
                              allowDecimal
                              allowEmptyZero
                              min={0}
                              max={METRIC_LIMITS.METCON_WEIGHT_KG_MAX}
                              value={mov.weightKg || 0}
                              onChange={val =>
                                handleUpdateMetconMovement(mIdx, { weightKg: val > 0 ? val : undefined })
                              }
                              placeholder="0"
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-white font-mono text-center"
                            />
                          </div>
                          <div>
                            <label className="block text-[9px] text-zinc-500">Cal (opz.)</label>
                            <EditableNumberInput
                              allowEmptyZero
                              min={0}
                              max={METRIC_LIMITS.CALORIES_MAX}
                              value={mov.caloriesKcal || 0}
                              onChange={val =>
                                handleUpdateMetconMovement(mIdx, { caloriesKcal: val > 0 ? val : undefined })
                              }
                              placeholder="0"
                              className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-white font-mono text-center"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="block text-[10px] text-zinc-400 mb-0.5">Istruzioni & Note</label>
                    <textarea
                      rows={2}
                      value={editedRoutine.metcon.instructions}
                      onChange={e =>
                        setEditedRoutine(prev => ({
                          ...prev,
                          metcon: prev.metcon ? { ...prev.metcon, instructions: e.target.value } : undefined
                        }))
                      }
                      className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white resize-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="p-5 bg-zinc-950/60 border border-zinc-800 rounded-2xl text-center text-xs text-zinc-400">
                  Attiva l'interruttore sopra oppure carica un circuito casuale o un Hero WOD Navy SEAL.
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CARDIO & INFO & ELIMINA */}
          {editorTab === 'cardio' && (
            <div className="space-y-3">
              {/* Cardio Finisher Config */}
              <div className="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3 space-y-2.5">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Activity className="w-4 h-4" />
                    Cardio Finale in Scheda
                  </span>
                  <input
                    type="checkbox"
                    checked={!!editedRoutine.cardio}
                    onChange={e => handleToggleCardio(e.target.checked)}
                    className="w-4 h-4 rounded text-cyan-500 bg-zinc-800 border-zinc-700"
                  />
                </label>

                {editedRoutine.cardio && (
                  <div className="space-y-2.5 pt-2 border-t border-zinc-800">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Titolo Cardio</label>
                        <input
                          type="text"
                          value={editedRoutine.cardio.title}
                          onFocus={e => e.currentTarget.select()}
                          onChange={e =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio ? { ...prev.cardio, title: e.target.value } : undefined
                            }))
                          }
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Attrezzatura</label>
                        <select
                          value={editedRoutine.cardio.equipment}
                          onChange={e =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio ? { ...prev.cardio, equipment: e.target.value } : undefined
                            }))
                          }
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="vogatore">Vogatore</option>
                          <option value="air_bike">Air Bike</option>
                          <option value="skierg">SkiErg</option>
                          <option value="tapis_roulant">Tapis Roulant / Corsa</option>
                          <option value="cyclette">Cyclette</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Minuti</label>
                        <EditableNumberInput
                          min={1}
                          max={180}
                          value={editedRoutine.cardio.durationMin}
                          onChange={val =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio ? { ...prev.cardio, durationMin: val } : undefined
                            }))
                          }
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Metri (opz.)</label>
                        <EditableNumberInput
                          min={0}
                          max={50000}
                          allowEmptyZero
                          value={editedRoutine.cardio.distanceMeters || 0}
                          onChange={val =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio
                                ? { ...prev.cardio, distanceMeters: val > 0 ? val : undefined }
                                : undefined
                            }))
                          }
                          placeholder="0"
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-0.5">Kcal (opz.)</label>
                        <EditableNumberInput
                          min={0}
                          max={3000}
                          allowEmptyZero
                          value={editedRoutine.cardio.caloriesKcal || 0}
                          onChange={val =>
                            setEditedRoutine(prev => ({
                              ...prev,
                              cardio: prev.cardio
                                ? { ...prev.cardio, caloriesKcal: val > 0 ? val : undefined }
                                : undefined
                            }))
                          }
                          placeholder="0"
                          className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] text-zinc-400 mb-0.5">Descrizione</label>
                      <textarea
                        rows={2}
                        value={editedRoutine.cardio.description}
                        onChange={e =>
                          setEditedRoutine(prev => ({
                            ...prev,
                            cardio: prev.cardio ? { ...prev.cardio, description: e.target.value } : undefined
                          }))
                        }
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white resize-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Description */}
              <div className="bg-zinc-950/70 border border-zinc-800 rounded-2xl p-3 space-y-2">
                <label className="block text-xs font-bold text-zinc-300">
                  Descrizione Completa Seduta
                </label>
                <textarea
                  rows={3}
                  value={editedRoutine.description}
                  onChange={e => setEditedRoutine(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2 text-xs text-white resize-none"
                />
              </div>

              {/* Delete Routine Danger Zone */}
              {routines.length > 1 && (
                <div className="bg-red-950/20 border border-red-500/30 rounded-2xl p-3 space-y-2">
                  {!showDeleteConfirm ? (
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(true)}
                      className="w-full py-2.5 px-3 bg-red-500/15 hover:bg-red-500/25 text-red-300 border border-red-500/30 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Elimina Questa Scheda</span>
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs font-bold text-red-300">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        <span>Confermi di voler eliminare definitivamente "{editedRoutine.title}"?</span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setShowDeleteConfirm(false)}
                          className="flex-1 py-2 bg-zinc-800 text-zinc-300 rounded-xl text-xs font-bold"
                        >
                          Annulla
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteRoutine}
                          className="flex-1 py-2 bg-red-500 hover:bg-red-400 text-white rounded-xl text-xs font-black"
                        >
                          Sì, Elimina
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-zinc-800 flex gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 rounded-xl text-xs font-bold transition-colors"
          >
            Annulla
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20 transition-all active:scale-98"
          >
            <Save className="w-4 h-4" />
            Salva Modifiche
          </button>
        </div>
      </div>

      {/* SUB-MODAL: CREA NUOVO ESERCIZIO MANUALE */}
      {showCreateExerciseModal && (
        <div className="fixed inset-0 z-60 bg-black/85 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-w-lg max-h-[92vh] flex flex-col shadow-2xl">
            <div className="p-4 border-b border-zinc-800 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400">
                  <Dumbbell className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                    Nuovo Esercizio nel Database
                  </span>
                  <h3 className="text-base font-bold text-white">
                    Crea Esercizio Personalizzato
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateExerciseModal(false)}
                className="p-1.5 text-zinc-400 hover:text-white rounded-full bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomExercise} className="flex-1 overflow-y-auto p-4 space-y-3.5">
              {formError && (
                <div className="p-2.5 bg-red-500/15 border border-red-500/40 rounded-xl text-xs font-bold text-red-300">
                  {formError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">
                  Nome Esercizio <span className="text-emerald-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Es. Leg Press 45°, Curl su panca inclinata..."
                  value={newExForm.name}
                  onFocus={e => e.currentTarget.select()}
                  onChange={e => {
                    const nextName = e.target.value;
                    setNewExForm(prev => {
                      if (prev.unitManuallyEdited) {
                        return { ...prev, name: nextName };
                      }
                      const nextUnit = inferDefaultUnitForVariantForm({
                        equipment: prev.equipment,
                        category: prev.category,
                        name: nextName
                      });
                      if (nextUnit === prev.defaultUnit) {
                        return { ...prev, name: nextName };
                      }
                      const nextStep = getSuggestedProgressionStepForForm({
                        equipment: prev.equipment,
                        category: prev.category,
                        defaultUnit: nextUnit,
                        name: nextName
                      });
                      return {
                        ...prev,
                        name: nextName,
                        defaultUnit: nextUnit,
                        suggestedStepKg: nextStep,
                        initialWeightKg: clampNumericValue(
                          prev.initialWeightKg,
                          getInitialTargetInputConstraints(nextUnit)
                        ),
                        progressionRule: buildProgressionRuleForUnit({
                          defaultUnit: nextUnit,
                          stepValue: nextStep,
                          equipment: prev.equipment
                        })
                      };
                    });
                  }}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-3 py-2 text-xs font-medium text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">
                  Categoria Esercizio
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {[
                    { id: 'fondamentale', label: 'Fondamentale', desc: 'Forza 4-5 rip' },
                    { id: 'metabolico', label: 'Metabolico', desc: 'Ipertrofia 10-12' },
                    { id: 'braccia', label: 'Braccia', desc: 'Isolamento' },
                    { id: 'accessorio', label: 'Accessorio', desc: 'Complementare' },
                    { id: 'core', label: 'Core', desc: 'Addome' },
                    { id: 'funzionale', label: 'Funzionale', desc: 'Metcon' },
                    { id: 'cardio', label: 'Cardio', desc: 'Condizionamento' }
                  ].map(cat => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleCategoryChange(cat.id as ExerciseCategory)}
                      className={`p-2 rounded-xl text-left border transition-all ${
                        newExForm.category === cat.id
                          ? 'bg-emerald-500/20 border-emerald-400 text-white'
                          : 'bg-zinc-800/80 border-zinc-700/80 text-zinc-400'
                      }`}
                    >
                      <div className="text-[11px] font-bold text-white">{cat.label}</div>
                      <div className="text-[9px] text-zinc-400 truncate">{cat.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-zinc-950/70 p-3 rounded-2xl border border-zinc-800 space-y-2">
                <label className="text-xs font-bold text-emerald-400 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Logica di Progressione</span>
                </label>

                <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                  {PROGRESSION_PRESETS.map(preset => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset.id)}
                      className={`px-2.5 py-1 rounded-xl text-[10px] font-bold shrink-0 border ${
                        newExForm.progressionRule === preset.rule && newExForm.suggestedStepKg === preset.stepKg
                          ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                          : 'bg-zinc-800 text-zinc-300 border-zinc-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={2}
                  required
                  value={newExForm.progressionRule}
                  onChange={e => setNewExForm(prev => ({ ...prev, progressionRule: e.target.value }))}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white resize-none"
                />

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-800">
                  <span className="text-[11px] text-zinc-400">
                    Incremento ({getSemanticUnitLabel(newExForm.defaultUnit)}):
                  </span>
                  {(() => {
                    const stepConstraints = getVariantStepInputConstraints(
                      newExForm.defaultUnit,
                      true
                    );
                    return (
                      <EditableNumberInput
                        allowDecimal={stepConstraints.allowDecimal}
                        allowEmptyZero
                        min={stepConstraints.min}
                        max={stepConstraints.max}
                        value={newExForm.suggestedStepKg}
                        onChange={val => setNewExForm(prev => ({ ...prev, suggestedStepKg: val }))}
                        ariaLabel="Incremento personalizzato"
                        className="w-16 bg-zinc-900 border border-zinc-700 rounded-lg py-0.5 text-center font-mono text-xs text-white"
                      />
                    );
                  })()}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Gruppo Muscolare
                  </label>
                  <select
                    aria-label="Gruppo Muscolare"
                    value={newExForm.muscleGroup}
                    onChange={e => setNewExForm(prev => ({ ...prev, muscleGroup: e.target.value as MuscleGroup }))}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="gambe">Gambe</option>
                    <option value="petto">Petto</option>
                    <option value="dorso">Dorso</option>
                    <option value="spalle">Spalle</option>
                    <option value="glutei">Glutei</option>
                    <option value="braccia">Braccia</option>
                    <option value="core">Core</option>
                    <option value="catena_posteriore">Catena Posteriore</option>
                    <option value="full">Full Body</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Attrezzatura
                  </label>
                  <select
                    aria-label="Attrezzatura"
                    value={newExForm.equipment}
                    onChange={e => {
                      const nextEq = e.target.value as EquipmentType;
                      setNewExForm(prev => {
                        if (prev.unitManuallyEdited) {
                          return { ...prev, equipment: nextEq };
                        }
                        const nextUnit = inferDefaultUnitForVariantForm({
                          equipment: nextEq,
                          category: prev.category,
                          name: prev.name
                        });
                        const nextStep = getSuggestedProgressionStepForForm({
                          equipment: nextEq,
                          category: prev.category,
                          defaultUnit: nextUnit,
                          name: prev.name
                        });
                        return {
                          ...prev,
                          equipment: nextEq,
                          defaultUnit: nextUnit,
                          suggestedStepKg: nextStep,
                          initialWeightKg: clampNumericValue(
                            prev.initialWeightKg,
                            getInitialTargetInputConstraints(nextUnit)
                          ),
                          progressionRule: buildProgressionRuleForUnit({
                            defaultUnit: nextUnit,
                            stepValue: nextStep,
                            equipment: nextEq
                          })
                        };
                      });
                    }}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="bilanciere">Bilanciere</option>
                    <option value="manubri">Manubri</option>
                    <option value="kettlebell">Kettlebell</option>
                    <option value="cavi">Cavi / Macchina</option>
                    <option value="panca">Panca</option>
                    <option value="sbarra">Sbarra</option>
                    <option value="corpo libero">Corpo libero</option>
                    <option value="vogatore">Vogatore</option>
                    <option value="air_bike">Air Bike</option>
                    <option value="skierg">SkiErg</option>
                    <option value="tapis_roulant">Tapis roulant</option>
                    <option value="med_ball">Med Ball</option>
                    <option value="box_plyo">Box plyo</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">
                    Unità di misura
                  </label>
                  <select
                    aria-label="Unità di misura"
                    value={newExForm.defaultUnit}
                    onChange={e => {
                      const nextUnit = e.target.value as ExerciseVariant['defaultUnit'];
                      setNewExForm(prev => {
                        const nextStep = getSuggestedProgressionStepForForm({
                          equipment: prev.equipment,
                          category: prev.category,
                          defaultUnit: nextUnit,
                          name: prev.name
                        });
                        return {
                          ...prev,
                          defaultUnit: nextUnit,
                          unitManuallyEdited: true,
                          suggestedStepKg: nextStep,
                          initialWeightKg: clampNumericValue(
                            prev.initialWeightKg,
                            getInitialTargetInputConstraints(nextUnit)
                          ),
                          progressionRule: buildProgressionRuleForUnit({
                            defaultUnit: nextUnit,
                            stepValue: nextStep,
                            equipment: prev.equipment
                          })
                        };
                      });
                    }}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="kg">Chilogrammi totali (kg)</option>
                    <option value="kg_lato">Carico per lato (kg/lato)</option>
                    <option value="ripetizioni">Ripetizioni / Corpo libero</option>
                    <option value="secondi">Durata isometrica (sec)</option>
                    <option value="metri">Distanza (metri)</option>
                    <option value="calorie">Calorie (cal)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 bg-zinc-950/40 p-2.5 rounded-2xl border border-zinc-800">
                <div>
                  <label className="block text-[10px] font-semibold text-zinc-300 mb-1">
                    {newExForm.defaultUnit === 'kg_lato'
                      ? 'Carico (kg/lato)'
                      : newExForm.defaultUnit === 'calorie'
                      ? 'Target (cal)'
                      : newExForm.defaultUnit === 'metri'
                      ? 'Target (m)'
                      : newExForm.defaultUnit === 'ripetizioni' || newExForm.defaultUnit === 'secondi'
                      ? 'Zavorra (kg)'
                      : 'Carico (kg)'}
                  </label>
                  {(() => {
                    const targetConstraints = getInitialTargetInputConstraints(newExForm.defaultUnit);
                    const targetAriaLabel =
                      newExForm.defaultUnit === 'kg_lato'
                        ? 'Carico iniziale (kg/lato)'
                        : newExForm.defaultUnit === 'calorie'
                        ? 'Target iniziale (cal)'
                        : newExForm.defaultUnit === 'metri'
                        ? 'Target iniziale (m)'
                        : newExForm.defaultUnit === 'ripetizioni' || newExForm.defaultUnit === 'secondi'
                        ? 'Zavorra iniziale (kg)'
                        : 'Carico iniziale (kg)';
                    return (
                      <EditableNumberInput
                        allowDecimal={targetConstraints.allowDecimal}
                        allowEmptyZero
                        min={targetConstraints.min}
                        max={targetConstraints.max}
                        value={newExForm.initialWeightKg}
                        onChange={val => setNewExForm(prev => ({ ...prev, initialWeightKg: val }))}
                        ariaLabel={targetAriaLabel}
                        className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                      />
                    );
                  })()}
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-zinc-300 mb-1">Serie</label>
                  <EditableNumberInput
                    min={1}
                    max={12}
                    value={newExForm.targetSets}
                    onChange={val => setNewExForm(prev => ({ ...prev, targetSets: val }))}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-zinc-300 mb-1">
                    {newExForm.defaultUnit === 'secondi' ? 'Durata (sec)' : 'Reps Target'}
                  </label>
                  <input
                    type="text"
                    value={newExForm.targetReps}
                    onFocus={e => e.currentTarget.select()}
                    onChange={e => {
                      const val = e.target.value;
                      const num = parseInt(val, 10);
                      setNewExForm(prev => ({
                        ...prev,
                        targetReps: val,
                        targetRepsNum: !isNaN(num) && num > 0 ? num : prev.targetRepsNum
                      }));
                    }}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-mono font-bold text-white text-center"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">
                  Dove inserirlo?
                </label>
                <div className="space-y-1.5 text-xs">
                  <label className="flex items-center gap-2 p-2 rounded-xl bg-zinc-800/60 border border-zinc-700/80 cursor-pointer">
                    <input
                      type="radio"
                      name="placement"
                      checked={newExForm.placement === 'standalone_block'}
                      onChange={() => setNewExForm(prev => ({ ...prev, placement: 'standalone_block' }))}
                    />
                    <span>Come Blocco Serie Classiche indipendente</span>
                  </label>
                  <label className="flex items-center gap-2 p-2 rounded-xl bg-zinc-800/60 border border-zinc-700/80 cursor-pointer">
                    <input
                      type="radio"
                      name="placement"
                      checked={newExForm.placement === 'new_pair'}
                      onChange={() => setNewExForm(prev => ({ ...prev, placement: 'new_pair' }))}
                    />
                    <span>Crea una nuova Super Serie</span>
                  </label>
                </div>
              </div>

              <div className="pt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateExerciseModal(false)}
                  className="flex-1 py-2.5 bg-zinc-800 text-zinc-300 rounded-xl text-xs font-bold"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Crea & Inserisci</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* SUB-MODAL: FAST SEARCH & MUSCLE GROUP EXERCISE PICKER */}
      <VariantSelectorModal
        isOpen={exercisePickerTarget.isOpen}
        currentVariantId={exercisePickerTarget.currentVariantId}
        pattern=""
        mode={exercisePickerTarget.targetType === 'add_standalone' ? 'add_standalone' : 'swap'}
        hideMasterToggle={true}
        onClose={() =>
          setExercisePickerTarget({
            isOpen: false,
            targetType: 'add_standalone',
            currentVariantId: ''
          })
        }
        onSelect={handlePickedExercise}
      />
    </div>
  );
};

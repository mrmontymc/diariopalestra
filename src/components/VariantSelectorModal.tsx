import React, { useState } from 'react';
import { useWorkout } from '../context/WorkoutContext';
import { useToast } from '../context/ToastContext';
import { ExercisePickerModal, StandaloneSetsPreset } from './ExercisePickerModal';
import { ExerciseFormModal, ExerciseFormPayload } from './ExerciseFormModal';

export type { StandaloneSetsPreset };

interface VariantSelectorModalProps {
  currentVariantId: string;
  pattern: string;
  isOpen: boolean;
  mode?: 'swap' | 'add_standalone';
  hideMasterToggle?: boolean;
  customSubtitle?: string;
  customTitle?: string;
  onClose: () => void;
  onSelect: (
    newVariantId: string,
    applyToMaster?: boolean,
    initialSetsPreset?: StandaloneSetsPreset
  ) => void;
}

export const VariantSelectorModal: React.FC<VariantSelectorModalProps> = ({
  currentVariantId,
  pattern,
  isOpen,
  mode = 'swap',
  hideMasterToggle = false,
  customSubtitle,
  customTitle,
  onClose,
  onSelect
}) => {
  const { variants, variantWeights, addVariant, userProfile, prsResetAt } = useWorkout();
  const { showToast } = useToast();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [prefillName, setPrefillName] = useState('');

  const handleCloseAll = () => {
    setShowCreateForm(false);
    setPrefillName('');
    onClose();
  };

  const handleCreateCustom = (payload: ExerciseFormPayload) => {
    const created = addVariant(payload);
    showToast({ tone: 'success', message: 'Esercizio personalizzato salvato' });
    setShowCreateForm(false);
    setPrefillName('');
    onSelect(created.id, mode === 'swap' ? true : false, undefined);
  };

  return (
    <>
      <ExercisePickerModal
        isOpen={isOpen}
        onClose={handleCloseAll}
        mode={mode}
        variants={variants}
        variantWeights={variantWeights}
        userProfile={userProfile}
        prsResetAt={prsResetAt}
        currentVariantId={currentVariantId}
        pattern={pattern}
        title={customTitle}
        subtitle={customSubtitle}
        showMasterToggle={!hideMasterToggle}
        createButtonLabel="Nuovo"
        onRequestCreateCustom={query => {
          setPrefillName(query);
          setShowCreateForm(true);
        }}
        onSelect={(variantId, options) => {
          onSelect(variantId, options?.applyToMaster, options?.initialSetsPreset);
        }}
      />

      <ExerciseFormModal
        isOpen={isOpen && showCreateForm}
        mode="create"
        prefillName={prefillName}
        defaultPattern={pattern || 'custom'}
        existingNames={variants.map(v => v.name)}
        submitLabel={mode === 'add_standalone' ? 'Crea e Aggiungi' : 'Salva e Applica'}
        onClose={() => setShowCreateForm(false)}
        onSubmit={handleCreateCustom}
      />
    </>
  );
};

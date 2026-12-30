import React, { useState, useMemo, useId } from 'react';
import {
  STANDARD_PROGRAM_TEMPLATES,
  ProgramFormatCategory,
  ProgramFormatTemplate,
  DAY_OPTIONS,
  instantiateProgramTemplate,
  createBlankRoutine
} from '../data/programTemplates';
import { WorkoutRoutine } from '../types/workout';
import { useWorkout } from '../context/WorkoutContext';
import { ModalCloseButton, ModalShell } from './ui/ModalShell';
import {
  Plus,
  Layers,
  Dumbbell,
  Flame,
  Shield,
  Trophy,
  Sparkles,
  Check,
  Edit3,
  ChevronRight
} from 'lucide-react';

interface RoutineCreatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (
    routine: WorkoutRoutine,
    openEditor: boolean,
    options?: { blankMode?: 'standalone' | 'superset' | 'metcon_only' }
  ) => void;
}

export const RoutineCreatorModal: React.FC<RoutineCreatorModalProps> = ({
  isOpen,
  onClose,
  onCreated
}) => {
  const titleId = useId();
  const { addRoutine } = useWorkout();

  const [creationTab, setCreationTab] = useState<'templates' | 'blank'>('templates');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProgramFormatCategory>('all');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(STANDARD_PROGRAM_TEMPLATES[0].id);

  const [selectedDayKey, setSelectedDayKey] = useState<WorkoutRoutine['dayKey']>('lun');
  const [customTitle, setCustomTitle] = useState('');

  // Blank creation state
  const [blankTitle, setBlankTitle] = useState('Nuova Scheda Personalizzata');
  const [blankSubtitle, setBlankSubtitle] = useState('Forza, Ipertrofia o Conditioning');
  const [blankMode, setBlankMode] = useState<'standalone' | 'superset' | 'metcon_only'>('standalone');

  const filteredTemplates = useMemo(() => {
    if (categoryFilter === 'all') return STANDARD_PROGRAM_TEMPLATES;
    return STANDARD_PROGRAM_TEMPLATES.filter(t => t.category === categoryFilter);
  }, [categoryFilter]);

  const selectedTemplate: ProgramFormatTemplate = useMemo(() => {
    return (
      filteredTemplates.find(t => t.id === selectedTemplateId) ||
      filteredTemplates[0] ||
      STANDARD_PROGRAM_TEMPLATES[0]
    );
  }, [filteredTemplates, selectedTemplateId]);

  if (!isOpen) return null;

  const handleCreateFromTemplate = (openEditor: boolean) => {
    const newRoutine = instantiateProgramTemplate(
      selectedTemplate,
      selectedDayKey,
      customTitle.trim() || undefined
    );
    addRoutine(newRoutine);
    onCreated(newRoutine, openEditor);
  };

  const handleCreateBlank = (openEditor: boolean) => {
    const newRoutine = createBlankRoutine(blankTitle, selectedDayKey, blankMode);
    newRoutine.subtitle = blankSubtitle.trim() || newRoutine.subtitle;
    if (blankMode === 'metcon_only') {
      // UX-2E: start genuinely empty so the user composes/generates inside MetconWorkspaceModal
      newRoutine.metcon = undefined;
    }
    addRoutine(newRoutine);
    onCreated(newRoutine, openEditor, { blankMode });
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabelledBy={titleId}
      size="lg"
      placement="bottom-sm-center"
      panelClassName="bg-zinc-950 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
    >
        {/* Header */}
        <div className="p-4 border-b border-zinc-800 bg-zinc-900/95 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                Costruttore Scheda Completo
              </span>
              <h2 id={titleId} className="text-base font-bold text-white">
                Crea Nuova Scheda
              </h2>
            </div>
          </div>

          <ModalCloseButton onClick={onClose} />
        </div>

        {/* Creation Mode Switcher */}
        <div className="p-3 bg-zinc-900/70 border-b border-zinc-800 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 bg-zinc-950 p-1 rounded-2xl border border-zinc-800">
            <button
              type="button"
              onClick={() => setCreationTab('templates')}
              className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                creationTab === 'templates'
                  ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              <span>Format Standard ({STANDARD_PROGRAM_TEMPLATES.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setCreationTab('blank')}
              className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                creationTab === 'blank'
                  ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Crea da Zero</span>
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-4">
          {/* Common Day Picker */}
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3 space-y-2">
            <label className="block text-[11px] font-bold text-zinc-300 uppercase tracking-wider">
              Giorno Assegnato
            </label>
            <div className="grid grid-cols-7 gap-1">
              {DAY_OPTIONS.map(d => (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setSelectedDayKey(d.key)}
                  className={`py-1.5 rounded-xl text-[11px] font-bold border uppercase transition-all ${
                    selectedDayKey === d.key
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-400 shadow-sm'
                      : 'bg-zinc-950 text-zinc-400 border-zinc-800 hover:text-white'
                  }`}
                >
                  {d.key}
                </button>
              ))}
            </div>
          </div>

          {creationTab === 'templates' ? (
            <>
              {/* Category Filter */}
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'all', label: 'Tutti i Format' },
                  { id: 'forza', label: '🏋️ Forza' },
                  { id: 'ipertrofia', label: '💪 Ipertrofia' },
                  { id: 'corpo_libero', label: '🤸 Corpo libero' },
                  { id: 'conditioning', label: '🔥 Conditioning / SEAL' }
                ].map(cat => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryFilter(cat.id as any)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 border transition-all ${
                      categoryFilter === cat.id
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                        : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Template Selector Cards */}
              <div className="space-y-2">
                {filteredTemplates.map(tpl => {
                  const isSelected = tpl.id === selectedTemplate.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setSelectedTemplateId(tpl.id)}
                      className={`w-full text-left p-3 rounded-2xl border transition-all ${
                        isSelected
                          ? 'bg-emerald-500/10 border-emerald-500 ring-1 ring-emerald-500/40'
                          : 'bg-zinc-900/80 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap mb-1">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                                tpl.category === 'forza'
                                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                                  : tpl.category === 'ipertrofia'
                                  ? 'bg-violet-500/20 text-violet-300 border border-violet-500/30'
                                  : tpl.category === 'corpo_libero'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                              }`}
                            >
                              {tpl.badge}
                            </span>
                            <span className="text-[10px] text-zinc-400 font-semibold">
                              {tpl.authorOrOrigin}
                            </span>
                          </div>

                          <h3 className="text-sm font-bold text-white">
                            {tpl.name}
                          </h3>
                          <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                            {tpl.summary}
                          </p>
                        </div>

                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                            isSelected
                              ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                              : 'bg-zinc-800 text-zinc-500 border-zinc-700'
                          }`}
                        >
                          {isSelected ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </div>
                      </div>

                      {isSelected && (
                        <div className="mt-2.5 pt-2 border-t border-zinc-800/80 space-y-1.5">
                          <div className="flex flex-wrap gap-1">
                            {tpl.highlights.map((h, i) => (
                              <span
                                key={i}
                                className="px-2 py-0.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[10px] text-zinc-300 font-medium"
                              >
                                • {h}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Optional Custom Name Override */}
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Nome Personalizzato Scheda (opzionale)
                </label>
                <input
                  type="text"
                  placeholder={selectedTemplate.name}
                  value={customTitle}
                  onChange={e => setCustomTitle(e.target.value)}
                  onFocus={e => e.currentTarget.select()}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </>
          ) : (
            /* TAB 2: CREATE FROM SCRATCH */
            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1">
                  Nome della Scheda
                </label>
                <input
                  type="text"
                  value={blankTitle}
                  onChange={e => setBlankTitle(e.target.value)}
                  onFocus={e => e.currentTarget.select()}
                  placeholder="Es. Forza Lunedì, Upper Ipertrofia, Tactical..."
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2.5 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  Sottotitolo / Focus
                </label>
                <input
                  type="text"
                  value={blankSubtitle}
                  onChange={e => setBlankSubtitle(e.target.value)}
                  onFocus={e => e.currentTarget.select()}
                  placeholder="Es. Focus gambe + metcon finale"
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-200 mb-1.5">
                  Struttura Iniziale di Partenza
                </label>
                <div className="space-y-2">
                  {[
                    {
                      id: 'standalone',
                      title: 'Esercizi a Serie Classiche',
                      desc: 'Blocchi singoli indipendenti con serie, ripetizioni e recuperi liberi',
                      icon: Dumbbell
                    },
                    {
                      id: 'superset',
                      title: 'Super Serie (Coppie A / B / C)',
                      desc: 'Coppie 1° Fondamentale + 2° Metabolico a giri alternati',
                      icon: Layers
                    },
                    {
                      id: 'metcon_only',
                      title: 'Solo Conditioning / Metcon / Navy SEAL',
                      desc: 'Parti subito con un circuito AMRAP, For Time, EMOM o Hero WOD',
                      icon: Flame
                    }
                  ].map(opt => {
                    const Icon = opt.icon;
                    const active = blankMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setBlankMode(opt.id as any)}
                        className={`w-full p-3 rounded-2xl border text-left flex items-center gap-3 transition-all ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-500 text-white'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${active ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-800 text-zinc-400'}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white">{opt.title}</div>
                          <div className="text-[11px] text-zinc-400 leading-snug">{opt.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 sm:p-4 border-t border-zinc-800 bg-zinc-900/95 flex gap-2 shrink-0">
          {creationTab === 'templates' ? (
            <>
              <button
                type="button"
                onClick={() => handleCreateFromTemplate(false)}
                className="py-3 px-3.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-xl text-xs font-bold transition-colors shrink-0"
              >
                Aggiungi Subito
              </button>
              <button
                type="button"
                onClick={() => handleCreateFromTemplate(true)}
                className="flex-1 py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20 active:scale-98 transition-all"
              >
                <Edit3 className="w-4 h-4" />
                <span>Crea e Personalizza</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleCreateBlank(true)}
              className="w-full py-3 px-4 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20 active:scale-98 transition-all"
            >
              <Shield className="w-4 h-4" />
              <span>Crea Scheda & Apri Editor Struttura</span>
            </button>
          )}
        </div>
    </ModalShell>
  );
};

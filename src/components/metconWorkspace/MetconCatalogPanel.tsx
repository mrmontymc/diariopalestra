import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  RotateCcw,
  Search,
  X
} from 'lucide-react';
import {
  ALL_CROSSFIT_WODS,
  NAVY_SEAL_WORKOUTS,
  isBodyweightWod,
  type NavySealCategory,
  type NavySealWorkout
} from '../../data/navySealWorkouts';
import type { MetconResultLog } from '../../types/workout';

export interface MetconCatalogPanelProps {
  draftMetcon: MetconResultLog | null;
  draftOrigin: string;
  onUseWod: (wod: NavySealWorkout) => void;
}

type CatalogCollectionFilter =
  | 'all'
  | 'navy_seal'
  | 'the_girls'
  | 'cf_hero'
  | 'benchmark_chipper'
  | 'buds_test'
  | 'corpo_libero';

type CatalogFormatFilter = 'all' | NavySealWorkout['type'];

const BODYWEIGHT_WOD_COUNT = ALL_CROSSFIT_WODS.filter(isBodyweightWod).length;

interface CollectionFilterItem {
  readonly id: CatalogCollectionFilter;
  readonly label: string;
  readonly count: number;
}

const RAW_COLLECTION_FILTERS: readonly CollectionFilterItem[] = [
  { id: 'all', label: 'Tutti', count: ALL_CROSSFIT_WODS.length },
  { id: 'navy_seal', label: 'Navy SEAL', count: NAVY_SEAL_WORKOUTS.length },
  {
    id: 'the_girls',
    label: 'The Girls',
    count: ALL_CROSSFIT_WODS.filter(w => w.category === 'the_girls').length
  },
  {
    id: 'cf_hero',
    label: 'Hero CrossFit',
    count: ALL_CROSSFIT_WODS.filter(w => w.category === 'cf_hero').length
  },
  {
    id: 'benchmark_chipper',
    label: 'Benchmark & Chipper',
    count: ALL_CROSSFIT_WODS.filter(w => w.category === 'benchmark_chipper').length
  },
  {
    id: 'buds_test',
    label: 'Test BUD/S',
    count: ALL_CROSSFIT_WODS.filter(w => w.category === 'buds_test').length
  },
  { id: 'corpo_libero', label: 'Corpo libero', count: BODYWEIGHT_WOD_COUNT }
];

const COLLECTION_FILTERS: readonly CollectionFilterItem[] =
  RAW_COLLECTION_FILTERS.filter(item => item.count > 0);

const FORMAT_FILTERS: readonly {
  readonly id: CatalogFormatFilter;
  readonly label: string;
}[] = [
  { id: 'all', label: 'Tutti' },
  ...(
    [
      { id: 'for_time', label: 'For Time' },
      { id: 'amrap', label: 'AMRAP' },
      { id: 'rounds_cap', label: 'Rounds Cap' },
      { id: 'emom', label: 'EMOM' }
    ] as const
  ).filter(f => ALL_CROSSFIT_WODS.some(w => w.type === f.id))
];

const CATEGORY_LABEL_IT: Record<NavySealCategory, string> = {
  hero_wod: 'Hero WOD',
  bodyweight: 'Corpo libero',
  barbell_kb: 'Bilanciere & KB',
  buds_test: 'Test BUD/S',
  the_girls: 'The Girls',
  cf_hero: 'Hero CrossFit',
  benchmark_chipper: 'Benchmark & Chipper'
};

function getWodFormatLabel(type: NavySealWorkout['type']): string {
  switch (type) {
    case 'amrap':
      return 'AMRAP';
    case 'for_time':
      return 'For Time';
    case 'rounds_cap':
      return 'Rounds Cap';
    case 'emom':
      return 'EMOM';
  }
}

function getWodSourceLabel(wod: NavySealWorkout): string {
  return wod.id.startsWith('seal_') ? 'Navy SEAL' : 'CrossFit';
}

function formatSecondsCompactIt(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  if (mins === 0) return `${rem} s`;
  if (rem === 0) return `${mins} min`;
  return `${mins} min ${rem} s`;
}

function buildWodTemporalLabel(wod: NavySealWorkout): string {
  if (wod.timeCapSec > 0) {
    const capText = formatSecondsCompactIt(wod.timeCapSec);
    if (wod.type === 'for_time') return `Time cap ${capText}`;
    if (wod.type === 'emom') return `Durata totale ${capText}`;
    return `Finestra ${capText}`;
  }
  return `Riferimento ${wod.durationMin} min`;
}

function getExpectedDraftTitle(wod: NavySealWorkout): string {
  const prefix = wod.id.startsWith('seal_') ? 'Navy SEAL' : 'CrossFit';
  return `${prefix}: ${wod.name}`;
}

export const MetconCatalogPanel: React.FC<MetconCatalogPanelProps> = ({
  draftMetcon,
  draftOrigin,
  onUseWod
}) => {
  const [collectionFilter, setCollectionFilter] =
    useState<CatalogCollectionFilter>('all');
  const [formatFilter, setFormatFilter] = useState<CatalogFormatFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedWodId, setSelectedWodId] = useState<string | null>(null);

  const selectedWod = useMemo(
    () =>
      selectedWodId
        ? ALL_CROSSFIT_WODS.find(w => w.id === selectedWodId) ?? null
        : null,
    [selectedWodId]
  );

  const hasActiveFilters =
    collectionFilter !== 'all' ||
    formatFilter !== 'all' ||
    searchQuery.trim().length > 0;

  const filteredWods = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return ALL_CROSSFIT_WODS.filter(wod => {
      if (collectionFilter === 'corpo_libero' && !isBodyweightWod(wod)) {
        return false;
      }
      if (collectionFilter === 'navy_seal' && !wod.id.startsWith('seal_')) {
        return false;
      }
      if (
        collectionFilter !== 'all' &&
        collectionFilter !== 'corpo_libero' &&
        collectionFilter !== 'navy_seal' &&
        wod.category !== collectionFilter
      ) {
        return false;
      }
      if (formatFilter !== 'all' && wod.type !== formatFilter) {
        return false;
      }
      if (!q) return true;
      return (
        wod.name.toLowerCase().includes(q) ||
        wod.honoree.toLowerCase().includes(q) ||
        wod.summary.toLowerCase().includes(q) ||
        wod.movements.some(m => m.name.toLowerCase().includes(q))
      );
    });
  }, [collectionFilter, formatFilter, searchQuery]);

  const resetFilters = () => {
    setCollectionFilter('all');
    setFormatFilter('all');
    setSearchQuery('');
  };

  const isCatalogDraftLoaded =
    draftOrigin === 'wod_catalog' && draftMetcon !== null;

  // Detail view (read-only preview — does NOT load into workspace until explicit click)
  if (selectedWod) {
    const isCurrentlyLoaded =
      isCatalogDraftLoaded && draftMetcon.title === getExpectedDraftTitle(selectedWod);
    const hasSeparateRefDuration =
      selectedWod.timeCapSec > 0 &&
      Math.round(selectedWod.timeCapSec / 60) !== selectedWod.durationMin;

    return (
      <section
        aria-label={`Dettaglio WOD ${selectedWod.name}`}
        data-testid="workspace-catalog-detail"
        className="space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedWodId(null)}
            className="min-h-[44px] px-3 -ml-1 rounded-xl text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-900 inline-flex items-center gap-1.5 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Torna al catalogo</span>
          </button>

          {isCurrentlyLoaded && (
            <span
              data-testid="workspace-catalog-loaded-indicator"
              className="text-xs font-semibold text-emerald-400 inline-flex items-center gap-1"
            >
              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Caricato</span>
            </span>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-zinc-900 border border-zinc-800 space-y-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-zinc-400 tabular-nums">
              {[
                getWodSourceLabel(selectedWod),
                CATEGORY_LABEL_IT[selectedWod.category],
                getWodFormatLabel(selectedWod.type),
                selectedWod.difficulty
              ].join(' · ')}
            </div>
            <h3 className="text-lg font-bold text-white leading-tight">
              {selectedWod.name}
            </h3>
            <p className="text-xs text-zinc-400 leading-snug">
              {selectedWod.honoree}
            </p>
          </div>

          <div className="text-xs text-zinc-200 tabular-nums py-2.5 border-y border-zinc-800 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-orange-400">
              {buildWodTemporalLabel(selectedWod)}
            </span>
            {hasSeparateRefDuration && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="text-zinc-300">
                  Riferimento {selectedWod.durationMin} min
                </span>
              </>
            )}
            {typeof selectedWod.targetRounds === 'number' &&
              selectedWod.targetRounds > 0 && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-300">
                    {selectedWod.targetRounds}{' '}
                    {selectedWod.targetRounds === 1 ? 'giro' : 'giri'}
                  </span>
                </>
              )}
            {selectedWod.type === 'emom' &&
              typeof selectedWod.emomIntervalSec === 'number' &&
              selectedWod.emomIntervalSec > 0 && (
                <>
                  <span className="text-zinc-600">·</span>
                  <span className="text-zinc-300">
                    Intervallo {selectedWod.emomIntervalSec} s
                  </span>
                </>
              )}
            {selectedWod.type === 'emom' && selectedWod.emomMode && (
              <>
                <span className="text-zinc-600">·</span>
                <span className="text-zinc-300">
                  {selectedWod.emomMode === 'all_movements'
                    ? 'Tutti i movimenti'
                    : 'A rotazione'}
                </span>
              </>
            )}
            <span className="text-zinc-600">·</span>
            <span className="text-zinc-300">
              {selectedWod.movements.length}{' '}
              {selectedWod.movements.length === 1 ? 'movimento' : 'movimenti'}
            </span>
          </div>

          <p className="text-sm text-zinc-200 leading-relaxed">
            {selectedWod.summary}
          </p>

          <div className="space-y-1">
            <h4 className="text-xs font-semibold text-zinc-400">
              Struttura originale
            </h4>
            <ul>
              {selectedWod.movements.map((mov, idx) => (
                <li
                  key={`${selectedWod.id}-mov-${idx}`}
                  className="flex items-baseline justify-between gap-3 py-2.5 border-b border-zinc-800/80 last:border-b-0"
                >
                  <span className="text-sm font-medium text-white leading-snug">
                    {idx + 1}. {mov.name}
                  </span>
                  <span className="text-sm font-semibold text-orange-400 tabular-nums whitespace-nowrap shrink-0">
                    {mov.repsOrDist}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-zinc-800 text-xs text-zinc-300 leading-relaxed">
            <div>
              <span className="font-semibold text-white">RX originale: </span>
              {selectedWod.rxNote}
            </div>
            <div>
              <span className="font-semibold text-white">Versione scalata: </span>
              {selectedWod.scaledNote}
            </div>
            <div>
              <span className="font-semibold text-white">Istruzioni: </span>
              {selectedWod.instructions}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onUseWod(selectedWod)}
            className="w-full min-h-[44px] px-4 rounded-xl bg-orange-500 hover:bg-orange-400 active:scale-[0.99] text-zinc-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{isCurrentlyLoaded ? 'Ricarica questo WOD' : 'Usa questo WOD'}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {/* Loaded catalog draft banner (read-only) */}
      {isCatalogDraftLoaded && draftMetcon && (
        <div
          role="status"
          data-testid="workspace-catalog-loaded-banner"
          className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/35 flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2 min-w-0">
            <Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-semibold text-emerald-300 truncate">
                WOD caricato: {draftMetcon.title}
              </div>
              <p className="text-[11px] text-zinc-300 leading-snug">
                Dal catalogo WOD · {draftMetcon.movements.length}{' '}
                {draftMetcon.movements.length === 1 ? 'movimento' : 'movimenti'} · sola lettura
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="Cerca nel catalogo WOD"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Cerca per nome, raccolta o movimento..."
          className="w-full min-h-[44px] bg-zinc-900 border border-zinc-800 rounded-xl pl-9 pr-10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-orange-500"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Cancella ricerca"
            onClick={() => setSearchQuery('')}
            className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center text-zinc-400 hover:text-white rounded-lg"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Collection tabs */}
      <div className="space-y-2">
        <div
          role="group"
          aria-label="Raccolte WOD"
          className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-none"
        >
          {COLLECTION_FILTERS.map(col => {
            const isSelected = collectionFilter === col.id;
            return (
              <button
                key={col.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setCollectionFilter(col.id)}
                className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 tabular-nums transition-colors ${
                  isSelected
                    ? 'bg-orange-500 text-zinc-950 border-orange-400'
                    : 'bg-zinc-900 text-zinc-300 border-zinc-800 hover:border-zinc-700 hover:text-white'
                }`}
              >
                {col.label} ({col.count})
              </button>
            );
          })}
        </div>

        {/* Format filter + clear */}
        <div className="flex items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Filtro formato WOD"
            className="flex gap-1.5 overflow-x-auto pb-0.5 scrollbar-none min-w-0"
          >
            {FORMAT_FILTERS.map(fmt => {
              const isSelected = formatFilter === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setFormatFilter(fmt.id)}
                  className={`min-h-[44px] px-2.5 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
                    isSelected
                      ? 'bg-orange-500/20 text-orange-300 border-orange-500/60'
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-white'
                  }`}
                >
                  {fmt.label}
                </button>
              );
            })}
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="min-h-[44px] px-2.5 rounded-xl text-xs font-semibold text-zinc-400 hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Azzera</span>
            </button>
          )}
        </div>
      </div>

      {/* Results count */}
      <div className="text-xs text-zinc-400 tabular-nums">
        {filteredWods.length}{' '}
        {filteredWods.length === 1 ? 'WOD trovato' : 'WOD trovati'}
      </div>

      {/* WOD list or empty state */}
      {filteredWods.length === 0 ? (
        <section
          aria-label="Nessun risultato"
          data-testid="workspace-catalog-empty"
          className="py-10 px-4 rounded-2xl border border-dashed border-zinc-800 text-center space-y-3"
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-zinc-200">
              Nessun WOD corrisponde ai filtri
            </p>
            <p className="text-xs text-zinc-400">
              Prova a cambiare parola chiave, raccolta o formato.
            </p>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="min-h-[44px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 text-xs font-semibold transition-colors"
          >
            Azzera filtri
          </button>
        </section>
      ) : (
        <ul
          aria-label="Elenco WOD"
          data-testid="workspace-catalog-list"
          className="space-y-2"
        >
          {filteredWods.map(wod => {
            const isLoaded =
              isCatalogDraftLoaded && draftMetcon.title === getExpectedDraftTitle(wod);
            const metaLine = [
              getWodSourceLabel(wod),
              getWodFormatLabel(wod.type),
              buildWodTemporalLabel(wod),
              `${wod.movements.length} ${wod.movements.length === 1 ? 'mov.' : 'mov.'}`,
              wod.difficulty
            ].join(' · ');

            return (
              <li key={wod.id}>
                <button
                  type="button"
                  data-testid={`catalog-wod-card-${wod.id}`}
                  onClick={() => setSelectedWodId(wod.id)}
                  className={`w-full min-h-[44px] p-3.5 rounded-2xl bg-zinc-900 border text-left flex items-center justify-between gap-3 transition-colors ${
                    isLoaded
                      ? 'border-emerald-500/50 hover:border-emerald-400/70'
                      : 'border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-[11px] font-medium text-zinc-400 tabular-nums truncate">
                      {metaLine}
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-bold text-white truncate">
                        {wod.name}
                      </span>
                      {isLoaded && (
                        <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
                          Selezionato
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">
                      {CATEGORY_LABEL_IT[wod.category]} · {wod.honoree}
                    </div>
                  </div>
                  <ChevronRight
                    className="w-4 h-4 text-zinc-500 shrink-0"
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

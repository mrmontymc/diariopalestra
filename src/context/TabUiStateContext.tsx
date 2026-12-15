import React, { createContext, useCallback, useContext, useState } from 'react';
import type { ExerciseTypeFilterOption } from '../utils/pdfExport';
import type { TimeFilterOption } from '../utils/temporal';

export interface PesiTabUiState {
  selectedMuscle: string;
  searchQuery: string;
  expandedVariantId: string | null;
  showArchivedSection: boolean;
  onlyWithRecords: boolean;
}

export interface StoricoTabUiState {
  activeSubTab: 'sedute' | 'statistiche';
  timeFilter: TimeFilterOption;
  exerciseTypeFilter: ExerciseTypeFilterOption;
  showFiltersPanel: boolean;
  showAllRanked: boolean;
  expandedLogId: string | null;
}

export interface GuidaTabUiState {
  activeTab: 'regole' | 'progressione' | 'coppie';
}

export interface TabUiStateMap {
  pesi: PesiTabUiState;
  storico: StoricoTabUiState;
  guida: GuidaTabUiState;
}

const DEFAULT_TAB_UI_STATE: TabUiStateMap = {
  pesi: {
    selectedMuscle: 'all',
    searchQuery: '',
    expandedVariantId: null,
    showArchivedSection: false,
    onlyWithRecords: false
  },
  storico: {
    activeSubTab: 'sedute',
    timeFilter: 'all',
    exerciseTypeFilter: 'all',
    showFiltersPanel: false,
    showAllRanked: false,
    expandedLogId: null
  },
  guida: {
    activeTab: 'regole'
  }
};

type TabUiStateUpdater<K extends keyof TabUiStateMap> =
  | Partial<TabUiStateMap[K]>
  | ((prev: TabUiStateMap[K]) => Partial<TabUiStateMap[K]>);

interface TabUiStateContextValue {
  state: TabUiStateMap;
  updateTabState: <K extends keyof TabUiStateMap>(tab: K, updater: TabUiStateUpdater<K>) => void;
}

const TabUiStateContext = createContext<TabUiStateContextValue | null>(null);

export const TabUiStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<TabUiStateMap>(() => ({
    pesi: { ...DEFAULT_TAB_UI_STATE.pesi },
    storico: { ...DEFAULT_TAB_UI_STATE.storico },
    guida: { ...DEFAULT_TAB_UI_STATE.guida }
  }));

  const updateTabState = useCallback(
    <K extends keyof TabUiStateMap>(tab: K, updater: TabUiStateUpdater<K>) => {
      setState(prev => {
        const currentSlice = {
          ...DEFAULT_TAB_UI_STATE[tab],
          ...prev[tab]
        };
        const partial = typeof updater === 'function' ? updater(currentSlice) : updater;
        return {
          ...prev,
          [tab]: { ...currentSlice, ...partial }
        };
      });
    },
    []
  );

  return (
    <TabUiStateContext.Provider value={{ state, updateTabState }}>
      {children}
    </TabUiStateContext.Provider>
  );
};

export function useTabSectionState<K extends keyof TabUiStateMap>(
  tab: K
): [TabUiStateMap[K], (updater: TabUiStateUpdater<K>) => void] {
  const ctx = useContext(TabUiStateContext);
  const [localState, setLocalState] = useState<TabUiStateMap[K]>(() => ({
    ...DEFAULT_TAB_UI_STATE[tab]
  }));

  const setLocalSlice = useCallback((updater: TabUiStateUpdater<K>) => {
    setLocalState(prev => {
      const base = { ...DEFAULT_TAB_UI_STATE[tab], ...prev };
      const partial = typeof updater === 'function' ? updater(base) : updater;
      return { ...base, ...partial };
    });
  }, [tab]);

  const setContextSlice = useCallback(
    (updater: TabUiStateUpdater<K>) => {
      ctx?.updateTabState(tab, updater);
    },
    [ctx, tab]
  );

  if (ctx) {
    return [{ ...DEFAULT_TAB_UI_STATE[tab], ...ctx.state[tab] }, setContextSlice];
  }
  return [localState, setLocalSlice];
}

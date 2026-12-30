import React from 'react';
import { BookOpen, PenLine, Sparkles } from 'lucide-react';
import type { MetconWorkspaceTab } from '../../utils/metconWorkspaceState';

export interface MetconWorkspaceNavigationProps {
  activeTab: MetconWorkspaceTab;
  onSelectTab: (tab: MetconWorkspaceTab) => void;
  idPrefix: string;
}

const WORKSPACE_TABS: readonly {
  readonly id: MetconWorkspaceTab;
  readonly label: string;
  readonly Icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'generate', label: 'Genera', Icon: Sparkles },
  { id: 'catalog', label: 'Catalogo WOD', Icon: BookOpen },
  { id: 'edit', label: 'Crea / Modifica', Icon: PenLine }
];

export const MetconWorkspaceNavigation: React.FC<MetconWorkspaceNavigationProps> = ({
  activeTab,
  onSelectTab,
  idPrefix
}) => {
  return (
    <nav
      aria-label="Modalità Metcon"
      className="shrink-0 bg-zinc-900 border-b border-zinc-800 px-2"
    >
      <div
        role="tablist"
        aria-label="Sezioni del workspace Metcon"
        className="grid grid-cols-3 gap-1"
      >
        {WORKSPACE_TABS.map(({ id, label, Icon }) => {
          const isSelected = activeTab === id;
          return (
            <button
              key={id}
              id={`${idPrefix}-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${idPrefix}-panel-${id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelectTab(id)}
              onKeyDown={e => {
                const currentIdx = WORKSPACE_TABS.findIndex(t => t.id === id);
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  const next = WORKSPACE_TABS[(currentIdx + 1) % WORKSPACE_TABS.length];
                  onSelectTab(next.id);
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const prev =
                    WORKSPACE_TABS[
                      (currentIdx - 1 + WORKSPACE_TABS.length) % WORKSPACE_TABS.length
                    ];
                  onSelectTab(prev.id);
                }
              }}
              className={`min-h-[44px] px-2 flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 ${
                isSelected
                  ? 'border-orange-500 text-orange-400'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};

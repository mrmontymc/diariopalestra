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
      className="shrink-0 px-4 py-2.5 border-b border-zinc-800/80"
    >
      <div
        role="tablist"
        aria-label="Sezioni del workspace Metcon"
        className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-zinc-900 border border-zinc-800"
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
              className={`min-h-[44px] px-2 rounded-xl flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 ${
                isSelected
                  ? 'bg-white text-orange-400 shadow-[0_3px_10px_-3px_rgba(15,23,42,0.14),0_1px_0_rgba(148,163,184,0.28),inset_0_1px_0_#ffffff] ring-1 ring-black/[0.05]'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/55'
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

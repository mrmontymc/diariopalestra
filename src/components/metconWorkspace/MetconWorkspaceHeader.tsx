import React from 'react';
import { Flame } from 'lucide-react';
import type { MetconWorkspaceContextMode } from '../../utils/metconWorkspaceState';
import { ModalCloseButton } from '../ui/ModalShell';

export interface MetconWorkspaceHeaderProps {
  titleId: string;
  contextMode: MetconWorkspaceContextMode;
  routineName?: string;
  sessionTitle?: string;
  onClose: () => void;
}

const CONTEXT_TITLE: Record<MetconWorkspaceContextMode, string> = {
  standalone: 'Metcon & WOD',
  planned: 'Metcon della Scheda',
  executed: 'Metcon della Sessione'
};

function getContextSubtitle(
  contextMode: MetconWorkspaceContextMode,
  routineName?: string,
  sessionTitle?: string
): string {
  if (contextMode === 'planned') {
    const trimmed = routineName?.trim();
    return trimmed
      ? `Configura il blocco per la scheda «${trimmed}».`
      : 'Configura il blocco da applicare alla scheda.';
  }
  if (contextMode === 'executed') {
    const trimmed = sessionTitle?.trim();
    return trimmed
      ? `Modifica il blocco della seduta attiva «${trimmed}».`
      : 'Modifica il blocco della seduta attiva senza avviare una nuova sessione.';
  }
  return 'Genera una proposta su misura oppure preparala per una scheda o una seduta libera.';
}

export const MetconWorkspaceHeader: React.FC<MetconWorkspaceHeaderProps> = ({
  titleId,
  contextMode,
  routineName,
  sessionTitle,
  onClose
}) => {
  const subtitle = getContextSubtitle(contextMode, routineName, sessionTitle);

  return (
    <header className="shrink-0 flex items-center justify-between gap-3 px-4 pt-3.5 pb-3 border-b border-zinc-800/80">
      <div className="flex items-center gap-2.5 min-w-0">
        <div
          aria-hidden="true"
          className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0"
        >
          <Flame className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <h2
            id={titleId}
            className="text-base sm:text-lg font-bold tracking-tight text-white leading-tight truncate"
          >
            {CONTEXT_TITLE[contextMode]}
          </h2>
          <p className="text-[11px] text-zinc-400 leading-snug line-clamp-2">{subtitle}</p>
        </div>
      </div>
      <ModalCloseButton
        onClick={onClose}
        ariaLabel="Chiudi Metcon"
      />
    </header>
  );
};

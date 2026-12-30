import React from 'react';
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
    <header className="shrink-0 flex items-start justify-between gap-3 px-4 pt-4 pb-3 border-b border-zinc-800 bg-zinc-900">
      <div className="min-w-0 space-y-0.5">
        <h2
          id={titleId}
          className="text-lg font-bold tracking-tight text-white leading-tight truncate"
        >
          {CONTEXT_TITLE[contextMode]}
        </h2>
        <p className="text-xs text-zinc-400 leading-snug">{subtitle}</p>
      </div>
      <ModalCloseButton
        onClick={onClose}
        ariaLabel="Chiudi Metcon"
        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 shrink-0 transition-colors"
      />
    </header>
  );
};

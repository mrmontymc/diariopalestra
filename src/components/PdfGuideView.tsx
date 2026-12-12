import React from 'react';
import {
  ExternalLink,
  AlertTriangle,
  Clock,
  Sparkles,
  ShieldCheck
} from 'lucide-react';
import { GENERAL_GUIDELINES } from '../data/defaultProgram';
import { useTabSectionState } from '../context/TabUiStateContext';

export const PdfGuideView: React.FC = () => {
  const [tabUiState, setTabUiState] = useTabSectionState('guida');
  const activeTab = tabUiState.activeTab;
  const setActiveTab = (next: 'regole' | 'progressione' | 'coppie') =>
    setTabUiState({ activeTab: next });

  return (
    <div className="space-y-4 pb-28 pt-4 px-4 max-w-lg mx-auto">
      {/* Unboxed Editorial Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            Guida
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5 truncate">
            Principi, progressioni e struttura delle sedute A/B
          </p>
        </div>

        <a
          href="/assets/aistudio/scheda_allenamento_settimanale_c3a69b27.pdf"
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] h-11 px-3.5 bg-zinc-900 hover:bg-zinc-800 text-emerald-400 rounded-xl text-xs font-medium flex items-center gap-1.5 border border-zinc-800 shrink-0 transition-colors"
          title="Apri PDF originale"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>PDF</span>
        </a>
      </div>

      {/* Clean 3-Segment Control */}
      <div className="grid grid-cols-3 bg-zinc-900 p-1 rounded-xl border border-zinc-800">
        {[
          { id: 'regole' as const, label: 'Principi' },
          { id: 'progressione' as const, label: 'Progressioni' },
          { id: 'coppie' as const, label: 'Sedute A/B' }
        ].map(tab => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[44px] py-2 text-xs font-semibold rounded-lg transition-colors ${
              activeTab === tab.id
                ? 'bg-emerald-500 text-zinc-950'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab: Principi */}
      {activeTab === 'regole' && (
        <div className="space-y-3">
          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
              <Clock className="w-4 h-4" />
              <span>Come si esegue la scheda</span>
            </div>
            <ul className="divide-y divide-zinc-800/70 text-xs text-zinc-300">
              <li className="py-2 first:pt-0 leading-relaxed">
                <strong className="text-white">1° Fondamentale + 2° Metabolico:</strong> margine di 1-2 ripetizioni sul fondamentale, RPE 7-8 sul metabolico.
              </li>
              <li className="py-2 leading-relaxed">
                <strong className="text-white">Riposo 60-90":</strong> 90" dopo squat, panca, military e hip thrust; 60-75" dopo rematore e trazioni.
              </li>
              <li className="py-2 leading-relaxed">
                <strong className="text-white">Metcon finale:</strong> 3 giri a tempo (cap 9-10'), cardio a calorie + 2-3 funzionali, RPE 7-8. Se serve tempo, riduci a 2 giri.
              </li>
              <li className="py-2 last:pb-0 leading-relaxed">
                <strong className="text-white">Volume settimanale:</strong> spinta 32 serie, trazione 24 (rapporto 4:3). Durata stimata ~60' a seduta.
              </li>
            </ul>
          </div>

          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
              <ShieldCheck className="w-4 h-4" />
              <span>Linee guida ufficiali</span>
            </div>

            <div className="divide-y divide-zinc-800/70">
              {GENERAL_GUIDELINES.rulesOfThumb.map((r, i) => (
                <div key={i} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="text-xs font-semibold text-white mb-0.5">
                    {r.title}
                  </div>
                  <div className="text-xs text-zinc-400 leading-relaxed">
                    {r.content}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Progressioni */}
      {activeTab === 'progressione' && (
        <div className="space-y-3">
          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
              <Sparkles className="w-4 h-4" />
              <span>Regole di progressione</span>
            </div>

            <div className="divide-y divide-zinc-800/70">
              {GENERAL_GUIDELINES.progressionRules.map((p, idx) => (
                <div key={idx} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="text-xs font-semibold text-white mb-0.5">
                    {p.group}
                  </div>
                  <div className="text-xs text-zinc-400 leading-relaxed">
                    {p.rule}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
              <AlertTriangle className="w-4 h-4" />
              <span>Gestione fatica & scarico</span>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Se un fondamentale cala di 2 ripetizioni per due sedute consecutive, riduci il volume del 30% per una settimana.
            </p>
            <p className="text-xs text-zinc-400 leading-relaxed">
              <strong className="text-zinc-200">Rematore del martedì:</strong> carico moderato (il giorno dopo il rematore pesante del lunedì). <strong className="text-zinc-200">Push press:</strong> leggero e tecnico.
            </p>
          </div>
        </div>
      )}

      {/* Tab: Sedute A/B */}
      {activeTab === 'coppie' && (
        <div className="space-y-3">
          {/* Seduta A */}
          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-3">
            <div className="flex items-baseline justify-between border-b border-zinc-800/80 pb-2">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-bold text-emerald-400">Seduta A</span>
                <span className="text-sm font-semibold text-white">Lunedì & Giovedì</span>
              </div>
              <span className="text-[11px] text-zinc-500">3 super serie</span>
            </div>

            <div className="divide-y divide-zinc-800/70 text-xs">
              <div className="py-2 first:pt-0">
                <div className="text-[11px] font-medium text-emerald-400">A1 · Gambe & Spalle (90")</div>
                <div className="text-zinc-200 mt-0.5">Back squat 4×5 + Push press manubri 4×15</div>
              </div>
              <div className="py-2">
                <div className="text-[11px] font-medium text-emerald-400">A2 · Petto & Polpacci (90")</div>
                <div className="text-zinc-200 mt-0.5">Panca piana 4×5 + Calf raise manubri 4×15</div>
              </div>
              <div className="py-2 last:pb-0">
                <div className="text-[11px] font-medium text-emerald-400">A3 · Dorso & Unilaterali (60-75")</div>
                <div className="text-zinc-200 mt-0.5">Rematore petto poggiato 4×8 + Affondi indietro 4×10/lato</div>
              </div>
            </div>

            <div className="pt-2.5 border-t border-zinc-800/80 text-[11px] text-zinc-400 space-y-1 leading-relaxed">
              <div><strong className="text-zinc-200">Ordine:</strong> Lunedì A1-A2-A3 · Giovedì A3-A1-A2.</div>
              <div><strong className="text-zinc-200">Metcon Lun:</strong> 12 cal air bike, 15 KB swing, 10 V-up (3 giri).</div>
              <div><strong className="text-zinc-200">Metcon Gio:</strong> 10 cal ski erg, 10 stacco manubri, 40 m farmer walk.</div>
            </div>
          </div>

          {/* Seduta B */}
          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-3">
            <div className="flex items-baseline justify-between border-b border-zinc-800/80 pb-2">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-bold text-sky-400">Seduta B</span>
                <span className="text-sm font-semibold text-white">Martedì & Sabato</span>
              </div>
              <span className="text-[11px] text-zinc-500">3 super serie</span>
            </div>

            <div className="divide-y divide-zinc-800/70 text-xs">
              <div className="py-2 first:pt-0">
                <div className="text-[11px] font-medium text-sky-400">B1 · Spalle & Gambe (90")</div>
                <div className="text-zinc-200 mt-0.5">Military press 4×5 + Air squat fermo 3-5" 4×15</div>
              </div>
              <div className="py-2">
                <div className="text-[11px] font-medium text-sky-400">B2 · Trazioni & Petto (60-75")</div>
                <div className="text-zinc-200 mt-0.5">Trazioni alla sbarra 4×5 + Push-up 4×15</div>
              </div>
              <div className="py-2 last:pb-0">
                <div className="text-[11px] font-medium text-sky-400">B3 · Glutei & Dorso (90")</div>
                <div className="text-zinc-200 mt-0.5">Hip thrust 4×6-8 + Rematore manubri 4×15 (RPE 7)</div>
              </div>
            </div>

            <div className="pt-2.5 border-t border-zinc-800/80 text-[11px] text-zinc-400 space-y-1 leading-relaxed">
              <div><strong className="text-zinc-200">Ordine:</strong> Martedì B1-B2-B3 · Sabato B2-B1-B3.</div>
              <div><strong className="text-zinc-200">Metcon Mar:</strong> 12-15 cal rower, 40 m farmer walk, 10 sit-up.</div>
              <div><strong className="text-zinc-200">Metcon Sab:</strong> 10 cal tapis in salita/air bike, 40 m farmer walk, 10 knee raise.</div>
            </div>
          </div>

          {/* Venerdì */}
          <div className="bg-zinc-900 border border-zinc-800/90 rounded-2xl p-4 space-y-1.5">
            <div className="flex items-baseline gap-2">
              <span className="text-xs font-bold text-amber-400">Venerdì</span>
              <span className="text-sm font-semibold text-white">Pallavolo / Braccia + Cardio</span>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Braccia + cardio solo se non c'è pallavolo. Super serie antagoniste senza cedimento (Curl / French press · Martello / Dip · Alzate laterali / Curl inverso) + 25-35' di vogatore facile.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

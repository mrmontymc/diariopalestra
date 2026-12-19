import React from 'react';
import {
  Check,
  Database,
  Download,
  Info,
  Layers,
  Moon,
  PackageCheck,
  Settings,
  Smartphone,
  Sparkles,
  User
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useWorkout } from '../context/WorkoutContext';
import { useToast } from '../context/ToastContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { calculateBmrPerMin } from '../utils/calorieCalculator';
import { IRONTRACK_APP_VERSION } from '../utils/backupService';
import { formatMetconInventorySummary } from '../utils/metconInventoryLabels';
import { MetconInventoryModal } from './MetconInventoryModal';
import { BottomSheet } from './ui/BottomSheet';

export interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenBiometrics: () => void;
  onNavigateToHistory?: () => void;
  onNavigateToRoutines?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onOpenBiometrics,
  onNavigateToHistory,
  onNavigateToRoutines
}) => {
  const { uiTheme, setUiTheme } = useTheme();
  const { userProfile, playedVolleyballFriday, metconInventory } = useWorkout();
  const { showToast } = useToast();
  const { isInstalled, isIOS, hasDeferredPrompt, install } = usePWAInstall();
  const [showInventoryModal, setShowInventoryModal] = React.useState(false);

  React.useEffect(() => {
    if (!isOpen) {
      setShowInventoryModal(false);
    }
  }, [isOpen]);

  const dailyBmrKcal = Math.round(calculateBmrPerMin(userProfile) * 1440);
  const inventorySummary = formatMetconInventorySummary(metconInventory);

  const handleSelectTheme = (nextTheme: 'dark' | 'apple3d') => {
    if (uiTheme === nextTheme) return;
    setUiTheme(nextTheme);
    showToast({
      tone: 'info',
      title: 'Tema aggiornato',
      message:
        nextTheme === 'apple3d'
          ? 'Tema Apple 3D attivato.'
          : 'Tema Scuro essenziale attivato.',
      durationMs: 2600
    });
  };

  const handleTriggerPwaInstall = async () => {
    const outcome = await install();
    if (outcome === 'accepted') {
      showToast({
        tone: 'success',
        title: 'PWA Installata',
        message: 'IronTrack è stato aggiunto al dispositivo.'
      });
    } else if (outcome === 'manual_guide') {
      showToast({
        tone: 'info',
        title: 'Installazione browser',
        message: isIOS
          ? 'Su Safari iOS usa Condividi → Aggiungi alla schermata Home.'
          : 'Dal menu del browser seleziona "Installa applicazione" o usa il pulsante Installa.'
      });
    }
  };

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Impostazioni"
      subtitle="Aspetto grafico, profilo atleta e stato app"
      size="md"
      icon={
        <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
          <Settings className="w-4 h-4" />
        </div>
      }
      footer={
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] h-11 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs uppercase tracking-wider transition-colors"
        >
          Chiudi
        </button>
      }
    >
      <div className="space-y-5">
        {/* Section 1: Theme */}
        <section aria-labelledby="settings-theme-heading" className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3
              id="settings-theme-heading"
              className="text-xs font-semibold uppercase tracking-wider text-zinc-400"
            >
              Tema grafico
            </h3>
            <span className="text-[11px] text-zinc-500">
              {uiTheme === 'apple3d' ? 'Apple 3D' : 'Scuro'}
            </span>
          </div>

          <div
            role="group"
            aria-label="Selezione tema grafico"
            className="grid grid-cols-2 gap-2.5"
          >
            <button
              type="button"
              aria-pressed={uiTheme === 'dark'}
              onClick={() => handleSelectTheme('dark')}
              className={`min-h-[56px] p-3 rounded-2xl border text-left transition-all flex items-start justify-between gap-2 ${
                uiTheme === 'dark'
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                  : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-zinc-800 text-zinc-200 flex items-center justify-center shrink-0">
                  <Moon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">Scuro</div>
                  <div className="text-[11px] text-zinc-400 leading-tight mt-0.5">
                    OLED essenziale
                  </div>
                </div>
              </div>
              {uiTheme === 'dark' && (
                <span
                  aria-hidden="true"
                  className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0"
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
            </button>

            <button
              type="button"
              aria-pressed={uiTheme === 'apple3d'}
              onClick={() => handleSelectTheme('apple3d')}
              className={`min-h-[56px] p-3 rounded-2xl border text-left transition-all flex items-start justify-between gap-2 ${
                uiTheme === 'apple3d'
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-white'
                  : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-zinc-800 text-emerald-400 flex items-center justify-center shrink-0">
                  <Layers className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">Apple 3D</div>
                  <div className="text-[11px] text-zinc-400 leading-tight mt-0.5">
                    Ceramica chiara
                  </div>
                </div>
              </div>
              {uiTheme === 'apple3d' && (
                <span
                  aria-hidden="true"
                  className="w-5 h-5 rounded-full bg-emerald-500 text-zinc-950 flex items-center justify-center shrink-0"
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </span>
              )}
            </button>
          </div>
        </section>

        {/* Section 2: Athlete Biometrics Summary */}
        <section aria-labelledby="settings-profile-heading" className="space-y-2.5">
          <h3
            id="settings-profile-heading"
            className="text-xs font-semibold uppercase tracking-wider text-zinc-400"
          >
            Profilo atleta & Kcal
          </h3>

          <div className="bg-zinc-950/75 border border-zinc-800/90 rounded-2xl p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate tabular-nums">
                    {userProfile.gender === 'donna' ? 'Donna' : 'Uomo'} · {userProfile.weightKg} kg ·{' '}
                    {userProfile.heightCm} cm · {userProfile.age} anni
                  </div>
                  <div className="text-[11px] text-zinc-400 tabular-nums mt-0.5">
                    Metabolismo basale stimato: ~{dailyBmrKcal} kcal/die
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenBiometrics}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-emerald-400 text-xs font-semibold flex items-center justify-center gap-2 border border-zinc-700/70 transition-colors"
            >
              <span>Modifica dati biometrici</span>
            </button>
          </div>
        </section>

        {/* Section 3: Existing Program Preference (Read-only link to Schede) */}
        <section aria-labelledby="settings-program-heading" className="space-y-2.5">
          <h3
            id="settings-program-heading"
            className="text-xs font-semibold uppercase tracking-wider text-zinc-400"
          >
            Preferenze programma
          </h3>

          <div className="bg-zinc-950/75 border border-zinc-800/90 rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white">
                  Regola Pallavolo (Ven/Sab)
                </div>
                <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                  Stato attuale:{' '}
                  <strong className={playedVolleyballFriday ? 'text-amber-400' : 'text-zinc-300'}>
                    {playedVolleyballFriday ? 'Attiva (-25% Squat/Hip Thrust sabato)' : 'Disattiva'}
                  </strong>
                  . Puoi attivarla o disattivarla in Schede.
                </p>
              </div>
            </div>
            {onNavigateToRoutines && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateToRoutines();
                }}
                className="min-h-[44px] px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold shrink-0 transition-colors"
              >
                Schede
              </button>
            )}
          </div>
        </section>

        {/* Section 3b: METCON Equipment & Environment Inventory */}
        <section aria-labelledby="settings-metcon-inventory-heading" className="space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <h3
              id="settings-metcon-inventory-heading"
              className="text-xs font-semibold uppercase tracking-wider text-zinc-400"
            >
              Attrezzatura & Ambiente METCON
            </h3>
            <span className="text-[11px] font-medium text-zinc-400">
              {inventorySummary.badgeLabel}
            </span>
          </div>

          <div className="bg-zinc-950/75 border border-zinc-800/90 rounded-2xl p-3.5 space-y-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  inventorySummary.stateKind === 'unspecified' ||
                  inventorySummary.stateKind === 'invalid'
                    ? 'bg-amber-500/15 text-amber-400'
                    : 'bg-orange-500/15 text-orange-400'
                }`}
              >
                <PackageCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white">
                  {inventorySummary.badgeLabel}
                </div>
                <p className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                  {inventorySummary.detailLabel}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowInventoryModal(true)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-orange-300 text-xs font-semibold flex items-center justify-center gap-2 border border-zinc-700/70 transition-colors"
            >
              <span>Configura inventario</span>
            </button>
          </div>
        </section>

        {/* Section 4: App Status, Data & Backup Pointer */}
        <section aria-labelledby="settings-app-heading" className="space-y-2.5">
          <h3
            id="settings-app-heading"
            className="text-xs font-semibold uppercase tracking-wider text-zinc-400"
          >
            App & Dati locali
          </h3>

          <div className="bg-zinc-950/75 border border-zinc-800/90 rounded-2xl divide-y divide-zinc-800/70">
            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Smartphone className="w-4 h-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">Stato PWA</div>
                  <div className="text-[11px] text-zinc-400">
                    {isInstalled ? 'Installata (modalità app)' : 'In esecuzione nel browser'} · v
                    {IRONTRACK_APP_VERSION}
                  </div>
                </div>
              </div>
              {!isInstalled && hasDeferredPrompt && (
                <button
                  type="button"
                  onClick={() => void handleTriggerPwaInstall()}
                  className="min-h-[44px] px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-400 text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Installa</span>
                </button>
              )}
            </div>

            <div className="p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <Database className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white">Backup JSON & Reset PR</div>
                  <div className="text-[11px] text-zinc-400 leading-snug mt-0.5">
                    Esporta o ripristina il backup completo e gestisci i record nella sezione Storico.
                  </div>
                </div>
              </div>
              {onNavigateToHistory && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToHistory();
                  }}
                  className="min-h-[44px] px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-semibold shrink-0 transition-colors"
                >
                  Storico
                </button>
              )}
            </div>

            <div className="p-3.5 flex items-start gap-2.5 text-[11px] text-zinc-500">
              <Info className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
              <span>
                I tuoi dati restano salvati in locale sul dispositivo. Ulteriori preferenze di configurazione saranno raccolte in questa schermata.
              </span>
            </div>
          </div>
        </section>
      </div>

      <MetconInventoryModal
        isOpen={isOpen && showInventoryModal}
        onClose={() => setShowInventoryModal(false)}
      />
    </BottomSheet>
  );
};

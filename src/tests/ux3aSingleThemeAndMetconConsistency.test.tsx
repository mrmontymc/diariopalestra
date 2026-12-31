// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { WorkoutProvider } from '../context/WorkoutContext';
import { ToastProvider } from '../context/ToastContext';
import { HeartRateProvider } from '../context/HeartRateContext';
import { TabUiStateProvider } from '../context/TabUiStateContext';
import { MetconWorkspaceModal } from '../components/MetconWorkspaceModal';
import { SettingsModal } from '../components/SettingsModal';
import { STORAGE_KEYS } from '../utils/storagePersistence';
import { createMetconInventoryFromPreset } from '../utils/metconInventory';
import { writePersistedMetconInventory } from '../utils/metconInventoryStorage';

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const ThemeProbe: React.FC = () => {
  const ctx = useTheme();
  return (
    <div>
      <span data-testid="probe-theme">{ctx.uiTheme}</span>
      <span data-testid="probe-is-apple3d">{String(ctx.isApple3D)}</span>
      <span data-testid="probe-has-toggle">{String('toggleUiTheme' in ctx)}</span>
      <button type="button" onClick={() => ctx.setUiTheme('dark')}>
        Force Dark
      </button>
    </div>
  );
};

describe('UX-3A — Tema unico Apple 3D, rimozione tema scuro e coerenza visiva METCON', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('prefers-color-scheme: dark'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear();
    document.head.innerHTML =
      '<meta name="theme-color" content="#000000" />' +
      '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />';
    delete document.documentElement.dataset.uiTheme;
    delete document.body.dataset.uiTheme;
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('applica sempre Apple 3D su html, body e meta PWA ignorando prefers-color-scheme: dark e legacy localStorage "dark"', () => {
    localStorage.setItem(STORAGE_KEYS.UI_THEME, 'dark');
    localStorage.setItem(
      STORAGE_KEYS.USER_BIOMETRICS,
      JSON.stringify({ gender: 'donna', weightKg: 60, heightCm: 168, age: 29 })
    );

    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>
    );

    expect(screen.getByTestId('probe-theme')).toHaveTextContent('apple3d');
    expect(screen.getByTestId('probe-is-apple3d')).toHaveTextContent('true');
    expect(screen.getByTestId('probe-has-toggle')).toHaveTextContent('false');
    expect(document.documentElement.dataset.uiTheme).toBe('apple3d');
    expect(document.body.dataset.uiTheme).toBe('apple3d');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe(
      '#edf1f7'
    );
    expect(
      document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.getAttribute('content')
    ).toBe('default');
    expect(localStorage.getItem(STORAGE_KEYS.UI_THEME)).toBe('apple3d');

    // Il chiamante legacy setUiTheme('dark') non cambia mai il tema a runtime
    fireEvent.click(screen.getByRole('button', { name: 'Force Dark' }));
    expect(screen.getByTestId('probe-theme')).toHaveTextContent('apple3d');
    expect(document.documentElement.dataset.uiTheme).toBe('apple3d');

    // Nessun dato utente alterato
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.USER_BIOMETRICS) || '{}')).toEqual({
      gender: 'donna',
      weightKg: 60,
      heightCm: 168,
      age: 29
    });
  });

  it('non va in crash se localStorage non è disponibile e mantiene Apple 3D attivo', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      const err = new Error('Storage denied');
      err.name = 'SecurityError';
      throw err;
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      const err = new Error('Storage denied');
      err.name = 'SecurityError';
      throw err;
    });

    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>
    );

    expect(screen.getByTestId('probe-theme')).toHaveTextContent('apple3d');
    expect(document.documentElement.dataset.uiTheme).toBe('apple3d');
    expect(document.body.dataset.uiTheme).toBe('apple3d');
  });

  it('rimuove completamente il selettore tema da SettingsModal e i pulsanti di cambio tema dalle viste attive', () => {
    render(
      <ThemeProvider>
        <ToastProvider>
          <TabUiStateProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <SettingsModal
                  isOpen={true}
                  onClose={vi.fn()}
                  onOpenBiometrics={vi.fn()}
                />
              </HeartRateProvider>
            </WorkoutProvider>
          </TabUiStateProvider>
        </ToastProvider>
      </ThemeProvider>
    );

    const dialog = screen.getByRole('dialog', { name: 'Impostazioni' });
    expect(within(dialog).queryByText(/Tema grafico/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/OLED essenziale/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Scuro/i })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /Apple 3D/i })).not.toBeInTheDocument();
    expect(within(dialog).getByText(/Profilo atleta & Kcal/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/Attrezzatura & Ambiente METCON/i)).toBeInTheDocument();

    cleanup();
    render(<App />);
    expect(
      screen.queryByRole('button', { name: /Passa a tema Scuro|Passa a grafica Apple 3D/i })
    ).not.toBeInTheDocument();
  });

  it('allinea index.html, manifest.webmanifest e vite.config.ts al tema chiaro Apple 3D', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('<html lang="it" data-ui-theme="apple3d">');
    expect(html).toContain('<body class="select-none" data-ui-theme="apple3d">');
    expect(html).toContain('<meta name="theme-color" content="#edf1f7" />');
    expect(html).toContain('<meta name="apple-mobile-web-app-status-bar-style" content="default" />');
    expect(html).not.toContain("localStorage.getItem('irontrack_ui_theme_v1')");

    const manifest = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'public/manifest.webmanifest'), 'utf8')
    );
    expect(manifest.theme_color).toBe('#edf1f7');
    expect(manifest.background_color).toBe('#e7ecf4');

    const viteConfig = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteConfig).toContain("theme_color: '#edf1f7'");
    expect(viteConfig).toContain("background_color: '#e7ecf4'");
  });

  it('garantisce mappatura completa delle tonalità chiare usate in METCON e contrasto WCAG AA sui CTA', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('@custom-variant apple3d');
    expect(css).toContain('--canvas-bg: #e7ecf4;');
    expect(css).toContain('--canvas-ink: #1d1d1f;');
    expect(css).not.toContain('--canvas-bg: #09090b;');
    expect(css).not.toContain('background: #09090b;');

    for (const token of [
      '.text-amber-100',
      '.text-orange-100',
      '.text-red-100',
      '.text-emerald-100',
      '.text-cyan-100',
      '.text-sky-100',
      '.bg-cyan-950\\/35',
      '.bg-sky-500\\/10',
      'button.bg-orange-500'
    ]) {
      expect(css, `Regola mancante in src/index.css: ${token}`).toContain(token);
    }

    // Verifica contrasto CTA amber/orange (#1c1917 su gradiente #fbbf24 -> #f59e0b -> #d97706)
    for (const stop of ['#fbbf24', '#f59e0b', '#d97706']) {
      expect(contrastRatio('#1c1917', stop)).toBeGreaterThanOrEqual(4.5);
    }
    // Verifica contrasto bottone Genera proposta (#ffffff su #0f172a / #1e293b)
    expect(contrastRatio('#ffffff', '#0f172a')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#ffffff', '#1e293b')).toBeGreaterThanOrEqual(4.5);
  });

  it('rende MetconWorkspaceModal con shell porcelain BottomSheet-consistent, tab segmentati e gerarchia bottoni chiara', () => {
    writePersistedMetconInventory(createMetconInventoryFromPreset('full_gym'));

    render(
      <ThemeProvider>
        <ToastProvider>
          <TabUiStateProvider>
            <WorkoutProvider>
              <HeartRateProvider>
                <MetconWorkspaceModal
                  isOpen={true}
                  onClose={vi.fn()}
                  contextMode="standalone"
                  initialTab="generate"
                />
              </HeartRateProvider>
            </WorkoutProvider>
          </TabUiStateProvider>
        </ToastProvider>
      </ThemeProvider>
    );

    const dialog = screen.getByRole('dialog', { name: 'Metcon & WOD' });
    expect(dialog.className).toContain('bg-zinc-900');
    expect(dialog.className).toContain('rounded-t-3xl');
    expect(dialog.className).toContain('sm:rounded-3xl');
    expect(dialog.className).not.toContain('bg-zinc-950');

    const tablist = within(dialog).getByRole('tablist', { name: 'Sezioni del workspace Metcon' });
    expect(tablist.className).toContain('p-1');
    expect(tablist.className).toContain('rounded-2xl');

    const generateBtn = within(dialog).getByRole('button', { name: 'Genera proposta' });
    expect(generateBtn.className).toContain('bg-slate-900');
    expect(generateBtn.className).toContain('apple3d-keep-white');

    const footerCta = within(dialog).getByRole('button', { name: 'Avvia sessione' });
    expect(footerCta.className).toContain('from-amber-500');
    expect(footerCta.className).toContain('to-orange-500');
  });
});

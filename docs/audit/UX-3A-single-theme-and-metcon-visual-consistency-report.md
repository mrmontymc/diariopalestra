# UX-3A — IronTrack: tema grafico unico, rimozione tema scuro e uniformità visiva METCON

**Modalità:** CONTROLLED IMPLEMENTATION — SCOPE STRICT  
**Fase precedente:** UX-2F COMPLETED  
**Stato finale / Verdetto:** **UX-3A COMPLETED WITH LIMITATIONS**

> **Nota sul verdetto:** Tutti i gate automatizzati di tipo, build, PWA, regressione unit/integration (94/94 file, 1425/1425 test) e controlli statici sono verdi. Il verdetto è **COMPLETED WITH LIMITATIONS** esclusivamente perché in questo ambiente non sono disponibili Playwright, Puppeteer o Chromium headless per eseguire una verifica visiva reale su browser tramite screenshot e ispezione pixel/responsive. I test jsdom non sostituiscono la verifica visiva reale.

---

## 1. Obiettivo e perimetro

Consolidare l'esistente tema chiaro **Apple 3D** (`data-ui-theme="apple3d"`) come unica identità visiva di IronTrack, rimuovendo la selezione e la logica runtime del tema scuro e uniformando il `MetconWorkspaceModal` e i relativi sottopannelli al resto dell'applicazione, senza introdurre nuovi temi, nuove dipendenze o modifiche a motore, adapter, persistenza e backup.

---

## 2. File modificati e creati

### Codice applicativo e configurazione
- `src/context/ThemeContext.tsx` — Consolidato su `SINGLE_THEME = 'apple3d'`. Sincronizza `document.documentElement.dataset.uiTheme`, `document.body.dataset.uiTheme`, `meta[name="theme-color"]` (`#edf1f7`) e `meta[name="apple-mobile-web-app-status-bar-style"]` (`default`) prima del primo paint e in `useEffect`. Rimosso `toggleUiTheme`. Mantenuti il tipo `UiTheme` (`'dark' | 'apple3d'`) e `setUiTheme` no-op esclusivamente per compatibilità con i chiamanti protetti `src/utils/backupService.ts` e `src/context/WorkoutContext.tsx`. Normalizza eventuali valori legacy `'dark'` in `localStorage` a `'apple3d'` e gestisce l'indisponibilità di `localStorage` senza crash.
- `src/components/SettingsModal.tsx` — Rimossi `useTheme`, `handleSelectTheme`, import non più usati (`Moon`, `Layers`, `Check`) e l'intera sezione `Tema grafico` (pulsanti Scuro / Apple 3D). Aggiornato il sottotitolo a `"Profilo atleta, attrezzatura e stato app"`.
- `src/components/ActiveCardioWorkoutView.tsx` — Rimossi `useTheme`, `Moon`, `Layers`, `isApple3D`/`toggleUiTheme` e il pulsante di cambio tema nell'header.
- `src/components/ActiveWorkoutView.tsx` — Rimossi `useTheme`, `Moon` (mantenuto `Layers`, ancora utilizzato nel componente), `isApple3D`/`toggleUiTheme` e il pulsante di cambio tema nell'header.
- `index.html` — Impostati staticamente `<html lang="it" data-ui-theme="apple3d">`, `<body class="select-none" data-ui-theme="apple3d">`, `<meta name="theme-color" content="#edf1f7" />`, `<meta name="apple-mobile-web-app-status-bar-style" content="default" />`. Rimosso lo `<script>` inline di switch dark/apple3d.
- `public/manifest.webmanifest` e `vite.config.ts` — Allineati `theme_color` (`#edf1f7`) e `background_color` (`#e7ecf4`) alla palette chiara Apple 3D. Strategia Service Worker / Workbox (`registerType: 'autoUpdate'`) invariata.
- `src/index.css` —
  - Token Apple 3D spostati direttamente in `:root`; rimossi i token scuri (`--canvas-bg: #09090b;`, `--canvas-ink: #f4f4f5;`).
  - Sfondo ceramic gradient su `body` e scrollbar chiare resi permanenti.
  - Mantenuto `@custom-variant apple3d ([data-ui-theme="apple3d"] &);` per la piena compatibilità con le utility `apple3d:*` esistenti.
  - Corrette le mappature di superficie e contrasto che penalizzavano METCON e componenti condivisi:
    - aggiunto `.bg-cyan-950\/35` alle regole tint cyan chiare;
    - aggiunti `.bg-sky-500\/15`, `.bg-sky-500\/20`, `.bg-sky-500\/10` alle regole tint sky chiare;
    - aggiunto styling 3D amber-orange con inchiostro scuro `#1c1917` per `button.bg-orange-500, button.bg-amber-500, a.bg-orange-500` (WCAG AA >= 4.5:1 su `#fbbf24`, `#f59e0b`, `#d97706`);
    - aggiunte le classi semantiche `100`/`200`/`300` mancanti alle regole WCAG AA porcelain ink (`.text-emerald-200`, `.text-emerald-100`, `.text-cyan-100`, `.text-sky-300`, `.text-sky-200`, `.text-sky-100`, `.text-amber-200\/90`, `.text-amber-100`, `.text-amber-100\/90`, `.text-amber-100\/80`, `.text-orange-100`, `.text-rose-200`, `.text-rose-100`, `.text-red-200\/90`, `.text-red-100`, `.text-red-100\/95`, `.text-violet-100`).
- `src/components/MetconWorkspaceModal.tsx` — Passato `ModalShell` da `placement="center"` + `bg-zinc-950 rounded-2xl` (che colpiva erroneamente la regola CSS dei pozzi incassati) a `placement="bottom-sm-center"` + `bg-zinc-900 border-t sm:border border-zinc-800 rounded-t-3xl sm:rounded-3xl w-full max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl sheet-panel-enter` con handle mobile e `overscroll-contain` sul corpo scrollabile, coerente con `BottomSheet` / `ExerciseFormModal` / `SettingsModal`.
- `src/components/metconWorkspace/MetconWorkspaceHeader.tsx` — Aggiunto badge squircle ambra con icona `Flame` coerente con la card Metcon di `App.tsx`, tipografia/spaziatura riallineate e chiusura tramite `ModalCloseButton` raised keycap.
- `src/components/metconWorkspace/MetconWorkspaceNavigation.tsx` — 3 tab inseriti in una track segmentata incassata (`grid grid-cols-3 gap-1 p-1 rounded-2xl bg-zinc-900 border border-zinc-800`) con tab attivo bianco elevato e focus ring `focus-visible:ring-emerald-500`. Ruoli ARIA e navigazione tastiera preservati.
- `src/components/metconWorkspace/MetconWorkspaceFooter.tsx` — Footer frosted (`bg-white/80 backdrop-blur-md border-t border-zinc-800/80 pb-safe`) e CTA primari amber-orange (`bg-gradient-to-r from-amber-500 to-orange-500 text-zinc-950 font-bold`) coerenti con `App.tsx`.
- `src/components/metconWorkspace/MetconGeneratePanel.tsx` — Corretto il pulsante piatto bianco-su-bianco `Genera proposta` / `Rigenera proposta` (`bg-zinc-100 text-zinc-950` -> `bg-slate-900 hover:bg-slate-800 text-white ... apple3d-keep-white`) con contrasto > 16:1. Card principali uniformate a `rounded-2xl`.
- `src/components/metconWorkspace/MetconCatalogPanel.tsx`, `src/components/metconWorkspace/MetconEditorPanel.tsx`, `src/components/metconWorkspace/MetconEditorMovementRow.tsx` — Card principali, empty state e righe movimento uniformati a `rounded-2xl`.

### Test aggiornati e creati
- `src/tests/u1bUiFoundations.test.tsx` — Aggiornato al vincolo di tema unico Apple 3D (verifica `data-ui-theme="apple3d"` su `html`/`body`, normalizzazione legacy `'dark'`, assenza selettore tema in `SettingsModal`, preservazione dati biometrici).
- `src/tests/u1b1AccessibilityAndModalLifecycle.test.tsx` — Aggiornate le asserzioni sui token `:root` (`--canvas-bg: #e7ecf4;`, `--canvas-ink: #1d1d1f;`, assenza di `--canvas-bg: #09090b;`).
- `src/tests/backupContextIntegration.test.tsx` — Allineate le aspettative runtime di tema da `'dark'` a `'apple3d'`, mantenendo invariata la validazione Backup V2.
- `src/tests/ux3aSingleThemeAndMetconConsistency.test.tsx` *(nuovo, 6 test)* — Copre:
  1. applicazione forzata di `apple3d` su `html`, `body`, meta PWA ignorando `prefers-color-scheme: dark` e `localStorage` legacy `'dark'`, no-op `setUiTheme('dark')` e integrità dati biometrici;
  2. resilienza con `localStorage` inaccessibile (`SecurityError`);
  3. assenza di selettori/toggle tema in `SettingsModal` e `App`;
  4. allineamento di `index.html`, `public/manifest.webmanifest` e `vite.config.ts`;
  5. mappatura token chiari METCON in `src/index.css` e contrasto WCAG AA >= 4.5:1 sui CTA;
  6. shell `MetconWorkspaceModal` (`bg-zinc-900`, `rounded-t-3xl`, `sm:rounded-3xl`, assenza di `bg-zinc-950`), track tab segmentata, `Genera proposta` ad alto contrasto e footer CTA amber-orange.

---

## 3. Cause radice della discontinuità visiva METCON risolte

1. `MetconWorkspaceModal` utilizzava `bg-zinc-950 rounded-2xl`, che in `src/index.css` attivava la regola dei pozzi incassati anziché quella degli sheet modali in porcellana elevata. La regola CSS dei pozzi incassati non è stata alterata globalmente perché altri componenti (`MetconSection`, `CardioSetupModal`, `SettingsModal`, `HeartRateModal`, ecc.) la usano legittimamente per contenitori interni.
2. Il pulsante `Genera proposta` in `MetconGeneratePanel` usava `bg-zinc-100 text-zinc-950`, risultando piatto e quasi invisibile su superficie chiara.
3. Alcune tonalità chiare (`text-amber-100`, `text-orange-100`, `text-red-100`, `text-emerald-100`, `text-cyan-100`, `text-sky-100/200/300`) e tint background (`bg-cyan-950/35`, `bg-sky-500/10`) non avevano override espliciti in `src/index.css`, degradando il contrasto in pannelli e banner METCON.
4. I bottoni `button.bg-orange-500` risultavano privi di profondità 3D e contrasto tipografico adeguato.

---

## 4. Risultati delle verifiche effettivamente eseguite

| Controllo | Comando | Esito |
|---|---|---|
| Residui testuali/runtime tema scuro | `grep -rnIE 'toggleUiTheme\|Passa a tema\|Passa a grafica\|OLED essenziale\|Tema grafico\|prefers-color-scheme' src/ index.html vite.config.ts public/manifest.webmanifest --exclude-dir='tests'` | **0 occorrenze** (exit 0) |
| Test mirati UX-3A e fondazioni tema | `npx vitest run --reporter=dot src/tests/ux3aSingleThemeAndMetconConsistency.test.tsx src/tests/u1bUiFoundations.test.tsx src/tests/u1b1AccessibilityAndModalLifecycle.test.tsx src/tests/backupContextIntegration.test.tsx src/tests/u4bModalsBiometricsAndConfirmations.test.tsx src/tests/u4cMetconConsolidation.test.tsx` | Dopo fix import `writePersistedMetconInventory` e narrowing asserzione `#09090b` in `ux3aSingleThemeAndMetconConsistency.test.tsx`: 5/5 esistenti passati (47 test) + 6/6 UX-3A passati (3.28s) |
| Batch UI/METCON | `npx vitest run --reporter=dot` (15 file UI/METCON + `activeCardioWorkout`) | **15/15 file, 193/193 test passati** (83.61s) |
| Suite completa | `npx vitest run --reporter=dot` | **94/94 file, 1425/1425 test passati** (326.76s, exit 0) |
| TypeScript (`lint_applet`) | `tsc --noEmit` | **PASS** (0 errori) |
| Compilazione (`compile_applet`) | Build applet | **PASS** (`Build succeeded - the applet is compiled`) |
| Build di produzione + PWA | `npx vite build` + ispezione `dist/` | **PASS** (`✓ built in 2.60s`, `PWA v2.0.0`, `mode generateSW`, `precache 20 entries (3106.46 KiB)`, generati `dist/sw.js` e `dist/workbox-afac4cd2.js`) |
| Verifica `dist/manifest.webmanifest` | `cat dist/manifest.webmanifest` | `"background_color":"#e7ecf4"`, `"theme_color":"#edf1f7"` |
| Verifica `dist/index.html` | `grep -E 'data-ui-theme\|theme-color\|apple-mobile-web-app-status-bar-style' dist/index.html` | `<html lang="it" data-ui-theme="apple3d">`, `<meta name="theme-color" content="#edf1f7" />`, `<meta name="apple-mobile-web-app-status-bar-style" content="default" />`, `<body class="select-none" data-ui-theme="apple3d">` |

### Correzione eseguita durante la verifica
- Nel nuovo file `src/tests/ux3aSingleThemeAndMetconConsistency.test.tsx` sono stati corretti due dettagli al primo giro: import di `writePersistedMetconInventory` da `../utils/metconInventoryStorage` (anziché `../utils/metconInventory`) e restringimento dell'asserzione CSS da `not.toContain('#09090b;')` a `not.toContain('--canvas-bg: #09090b;')` e `not.toContain('background: #09090b;')`, poiché `src/index.css:803` mantiene intenzionalmente `color: #09090b;` per lo stato hover di testo scuro.

### Warning preesistenti non bloccanti osservati
- `vite.config.ts:89:27`: warning su `__dirname` con `configLoader: 'native'` in versioni future di Vite.
- `npx vite build`: warning chunk > 500 kB per `dist/assets/index-CSSD7DF3.js` (`2,606.91 kB`).
- jsdom durante i test: `Not implemented: Window's scrollTo() method`.

---

## 5. Limitazioni residue e vincoli rispettati

1. **Verifica visiva su browser reale non eseguita:** Playwright, Puppeteer e Chromium headless non sono disponibili in questo ambiente. Rendering effettivo, ombre, sfumature porcelain, safe-area mobile e leggibilità percepita su dispositivo reale devono essere verificati manualmente aprendo l'app in browser.
2. **ESLint non configurato:** Lo script `"lint"` esegue esclusivamente `tsc --noEmit`; non è presente una configurazione ESLint nel repository, quindi non si dichiara alcuna verifica ESLint.
3. **Icone PWA invariate:** `public/icon.svg`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-512x512.png` e `apple-touch-icon.png` non sono state rigenerate o alterate per coerenza tra asset vettoriali e raster entro il perimetro stretto UX-3A.
4. **Compatibilità legacy preservata nei file protetti:** `UiTheme` e `setUiTheme` no-op restano in `src/context/ThemeContext.tsx` per non modificare `src/utils/backupService.ts` e `src/context/WorkoutContext.tsx`. Analogamente, `data-ui-theme="apple3d"` e `@custom-variant apple3d` restano presenti per mantenere invariate le utility `apple3d:*` esistenti senza una riscrittura rischiosa del foglio stile.
5. **Controllo git non eseguibile:** La directory di lavoro non contiene metadata `.git` (`fatal: not a git repository`), quindi l'integrità dei file protetti è stata preservata manualmente per perimetro stretto (nessuna modifica a motore, adapter, `WorkoutContext`, `backupService`, tipi o dataset).

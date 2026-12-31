# TIDOW-2-R1 — Correzione compatibilità legacy del resolver e validazione dei nuovi piani

**Modalità:** IMPLEMENTAZIONE CONTROLLATA  
**Stato finale:** `TIDOW-2-R1 COMPLETED`

---

## 1. Perimetro e file modificati

Modificati esclusivamente i file autorizzati dal perimetro `TIDOW-2-R1` (più il presente report):

1. `src/data/progressionPrograms.ts` — `resolveEffectiveDayPrescription()`
2. `src/utils/backupService.ts` — `validateActiveProgression()`
3. `src/tests/tidowWeeklyDistribution.test.tsx` — estensione test unitari di compatibilità legacy e validazione Backup V2
4. `docs/audit/TIDOW-2-R1-legacy-compatibility-fix-report.md` — presente report

---

## 2. Correzioni applicate

### A. `src/data/progressionPrograms.ts` (`resolveEffectiveDayPrescription`)

- Mantenuta invariata la validazione strutturale iniziale su `program`, `week` e `Array.isArray(week.days) && week.days.length > 0`.
- Spostato il fallback legacy (`if (program.id !== 'tidow_distribuito' || weeklyDistribution === undefined) return getDayPrescription(week, dayInWeek);`) **prima** delle validazioni rigorose su `dayInWeek` e `daysPerWeek`.
- Le validazioni rigorose (`dayInWeek` intero `>= 1` e `<= daysPerWeek`, `daysPerWeek` intero compreso tra `1` e `3`, `weeklyDistribution` valida, presenza di `week.days[0].blocks`) si applicano ora esclusivamente al percorso esplicito di `tidow_distribuito` con `weeklyDistribution` valorizzata.
- Nessuna modifica alle percentuali, alla riduzione di `-5` punti percentuali o alle prescrizioni settimanali.

### B. `src/utils/backupService.ts` (`validateActiveProgression`)

- All'interno del blocco `if (value.weeklyDistribution !== undefined)`, dopo la verifica del valore ammesso (`'uniform' | 'two_same_third_light'`) e di `value.approachId === 'tidow_distribuito'`, aggiunta la validazione esplicita:
  `!Number.isInteger(value.daysPerWeek) || (value.daysPerWeek as number) < 1 || (value.daysPerWeek as number) > 3`
  che restituisce `failValidation(`${path}.daysPerWeek`, 'daysPerWeek deve essere un intero tra 1 e 3 quando weeklyDistribution è specificata')`.
- Quando `value.weeklyDistribution === undefined`, resta invariata la validazione legacy preesistente (`!isFiniteNumber(value.daysPerWeek) || value.daysPerWeek < 1`).
- Nessuna migrazione automatica, nessun valore di default introdotto, `BACKUP_SCHEMA_VERSION` mantenuto a `2`.

### C. `src/tests/tidowWeeklyDistribution.test.tsx`

Aggiunti i casi di verifica richiesti (mantenendo intatti tutti i test esistenti G3, Sett. 12, W6–W10 e Backup V2):

1. Programma DUP con `daysPerWeek: 4`: `resolveEffectiveDayPrescription()` usa il fallback legacy `getDayPrescription()` senza errori.
2. Piano Tidow legacy (`weeklyDistribution: undefined`) con `daysPerWeek: 2.5`: `resolveEffectiveDayPrescription()` usa il fallback legacy `getDayPrescription()` senza errori.
3. Piano Tidow con `weeklyDistribution` esplicita (`'uniform'` e `'two_same_third_light'`) e `daysPerWeek` non valido (`2.5` e `4`): `resolveEffectiveDayPrescription()` lancia `RangeError`.
4. Backup V2 legacy senza `weeklyDistribution` con `daysPerWeek` storici (`4` e `2.5`): accettato senza nuove restrizioni.
5. Backup V2 Tidow con `weeklyDistribution` esplicita (`'uniform'` e `'two_same_third_light'`) e `daysPerWeek` non intero (`2.5`) o `> 3` (`4`): rifiutato con `VALIDATION_ERROR` (testato mutando il payload JSON valido prima di `validateAndParseBackup`, poiché anche `createBackupExport` rifiuta internamente lo stesso piano non valido).
6. Backup V2 Tidow valido con `weeklyDistribution` esplicita (`'uniform'` e `'two_same_third_light'`) e `daysPerWeek` pari a `1`, `2` e `3`: accettato con round-trip fedele.

---

## 3. Risultati delle verifiche

| Verifica | Comando / Strumento | Esito | Dettagli |
|---|---|---|---|
| Type check (`npm run lint`) | `tsc --noEmit` (`lint_applet`) | **PASS** | 0 errori TypeScript |
| Compilazione applet | `compile_applet` | **PASS** | `Build succeeded - the applet is compiled` |
| Test mirati | `npx vitest run --reporter=dot src/tests/tidowWeeklyDistribution.test.tsx src/tests/progressionPrograms.test.ts src/tests/backupService.test.ts src/tests/weightStatsAndDeletion.test.tsx` | **PASS** | `4 passed (4)` file, `58 passed (58)` test (18.73s) |
| Suite completa Vitest | `npx vitest run --reporter=dot` | **PASS** | `95 passed (95)` file, `1438 passed (1438)` test (320.51s) |
| Build produzione + PWA | `npx vite build` | **PASS** | `built in 5.37s`, `PWA v2.0.0`, `generateSW`, 20 entries (`3115.31 KiB`), generati `dist/sw.js` e `dist/workbox-afac4cd2.js` |

### Note e avvisi preesistenti non bloccanti

- `npm run lint` esegue solo `tsc --noEmit`; non è presente configurazione ESLint nel repository.
- Avviso preesistente Vite su `__dirname` in `vite.config.ts:89:27`.
- Avviso preesistente Rollup/Vite sul chunk `dist/assets/index-l48ka4KG.js` > 500 kB (`2,615.49 kB`, gzip `636.91 kB`).
- Nessuna verifica visiva su browser headless eseguita (non disponibile nell'ambiente).

---

## 4. Conferma aree protette non modificate

Nessuna modifica è stata apportata a:

- `src/components/ProgressionModal.tsx`
- `src/context/WorkoutContext.tsx`
- `src/App.tsx`
- `src/utils/progression.ts`
- `src/utils/weightStats.ts`
- `src/utils/storagePersistence.ts`
- Definizioni dei programmi DUP e Lineare
- Prescrizioni approvate di `tidow_distribuito` (W1–W12)
- Motore METCON e relativi componenti
- `BACKUP_SCHEMA_VERSION` (invariato a `2`)
- Dipendenze (`package.json`) e repository Git (nessun comando Git di scrittura)

import { jsPDF } from 'jspdf';
import {
  CardioUserProfile,
  WorkoutSessionLog,
  ExerciseVariant,
  ExerciseVariantStats,
  ExerciseCategory
} from '../types/workout';
import { getSavedUserProfile } from './calorieCalculator';
import { getBodyweightBiomechanics, getEffectiveSetVolumeKg } from './bodyweight';
import {
  classifyExerciseSemantics,
  ExerciseSemanticProfile,
  resolveVariantForSemantics
} from './exerciseSemantics';
import { getRealHeartRateSessionMetrics } from './heartRateZones';

export interface PdfExportOptions {
  sessionLogs: WorkoutSessionLog[];
  variants: ExerciseVariant[];
  variantWeights: Record<string, ExerciseVariantStats>;
  timeFilterLabel: string;
  exerciseTypeFilterLabel: string;
  athleteName?: string;
  userProfile?: CardioUserProfile;
}

export interface ExerciseHistoryPoint {
  date: string;
  dateLabel: string;
  maxWeightKg: number;
  maxExtraWeightKg: number;
  maxDurationOrReps: number;
  volumeKg: number;
  metricAmount: number;
  setsCount: number;
  totalReps: number;
  primaryLabel: string;
  secondaryLabel: string;
}

export interface ExercisePdfData {
  variantId: string;
  variantName: string;
  category: ExerciseCategory;
  variantResolved: boolean;
  semantics: ExerciseSemanticProfile;
  maxWeightKg: number;
  maxExtraWeightKg: number;
  maxDurationOrReps: number;
  lastWeightKg: number;
  lastExtraWeightKg: number;
  lastDurationOrReps: number;
  totalVolumeKg: number;
  totalMetricAmount: number;
  totalSets: number;
  totalReps: number;
  maxValueLabel: string;
  lastValueLabel: string;
  volumeOrMetricLabel: string;
  chartPrimaryAxisLabel: string;
  chartSecondaryAxisLabel: string;
  chartPointUnitSuffix: string;
  history: ExerciseHistoryPoint[];
}

export interface WorkoutPdfReportData {
  totalSessions: number;
  totalDurationSec: number;
  totalActualRestSec: number;
  totalRestPeriods: number;
  avgRestSec: number;
  totalCardioMinutes: number;
  totalCardioCalories: number;
  totalCardioMeters: number;
  totalMetconRounds: number;
  totalMetconSessions: number;
  totalVolumeKg: number;
  totalSetsCompleted: number;
  hrSessionsCount: number;
  avgBpmOverall: number;
  exercises: ExercisePdfData[];
}

function formatDateLabelSafe(rawDate?: string): string {
  if (!rawDate) return 'N/D';
  const parsed = Date.parse(rawDate);
  if (Number.isFinite(parsed) && parsed > 0) {
    const iso = new Date(parsed).toISOString().slice(0, 10);
    const parts = iso.split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  }
  const isoPrefix = rawDate.slice(0, 10);
  const parts = isoPrefix.split('-');
  if (parts.length === 3 && /^\d{4}$/.test(parts[0])) {
    return `${parts[2]}/${parts[1]}`;
  }
  return 'N/D';
}

function formatPrimaryExerciseValue(params: {
  semantics: ExerciseSemanticProfile;
  variantResolved: boolean;
  effectiveLoadKg: number;
  extraOrExternalWeight: number;
  durationOrReps: number;
}): string {
  const {
    semantics,
    variantResolved,
    effectiveLoadKg,
    extraOrExternalWeight,
    durationOrReps
  } = params;

  if (
    semantics.isCardio ||
    semantics.defaultUnit === 'calorie' ||
    semantics.defaultUnit === 'metri'
  ) {
    return `${extraOrExternalWeight} ${semantics.unitLabel}`;
  }
  if (semantics.isIsometric) {
    return extraOrExternalWeight > 0
      ? `+${extraOrExternalWeight} kg · ${durationOrReps} s`
      : `${durationOrReps} s`;
  }
  if (semantics.isCarry) {
    return `${extraOrExternalWeight} ${semantics.unitLabel}`;
  }
  if (semantics.isDynamicBodyweightStrength) {
    return `${effectiveLoadKg} kg${extraOrExternalWeight > 0 ? ` (+${extraOrExternalWeight})` : ''}`;
  }
  if (!variantResolved && !semantics.hasVerifiableMetadata) {
    return extraOrExternalWeight > 0
      ? `${extraOrExternalWeight} · ${durationOrReps} rip`
      : `${durationOrReps} rip`;
  }
  if (semantics.isWeightedVolumeEligible) {
    return `${extraOrExternalWeight} ${semantics.displayExternalUnit}`;
  }
  // Med-ball / conditioning non ponderabile a ripetizioni
  return extraOrExternalWeight > 0
    ? `${extraOrExternalWeight} kg · ${durationOrReps} rip`
    : `${durationOrReps} rip`;
}

function formatVolumeOrMetricSummary(params: {
  semantics: ExerciseSemanticProfile;
  variantResolved: boolean;
  totalVolumeKg: number;
  totalMetricAmount: number;
  totalReps: number;
  totalSets: number;
}): string {
  const {
    semantics,
    variantResolved,
    totalVolumeKg,
    totalMetricAmount,
    totalReps,
    totalSets
  } = params;

  if (semantics.defaultUnit === 'calorie') {
    return `${totalMetricAmount.toLocaleString()} cal`;
  }
  if (semantics.defaultUnit === 'metri') {
    return `${totalMetricAmount.toLocaleString()} m`;
  }
  if (semantics.isIsometric) {
    return `${totalReps.toLocaleString()} s`;
  }
  if (semantics.isCarry) {
    return `${totalSets} serie`;
  }
  if (semantics.isWeightedVolumeEligible && variantResolved) {
    const unit = semantics.displayExternalUnit === 'kg/lato' ? 'kg/lato' : 'kg';
    return `${totalVolumeKg.toLocaleString()} ${unit}`;
  }
  return `${totalReps.toLocaleString()} rip`;
}

function getChartLabelsForSemantics(
  semantics: ExerciseSemanticProfile,
  variantResolved: boolean
): {
  primaryAxisLabel: string;
  secondaryAxisLabel: string;
  pointUnitSuffix: string;
} {
  if (semantics.defaultUnit === 'calorie') {
    return {
      primaryAxisLabel: 'Calorie (cal)',
      secondaryAxisLabel: 'Totale seduta (cal)',
      pointUnitSuffix: 'cal'
    };
  }
  if (semantics.defaultUnit === 'metri') {
    return {
      primaryAxisLabel: 'Distanza (m)',
      secondaryAxisLabel: 'Distanza totale (m)',
      pointUnitSuffix: 'm'
    };
  }
  if (semantics.isIsometric) {
    return {
      primaryAxisLabel: 'Durata Max (s)',
      secondaryAxisLabel: 'Durata Totale (s)',
      pointUnitSuffix: 's'
    };
  }
  if (semantics.isWeightedVolumeEligible && variantResolved) {
    const unit = semantics.displayExternalUnit === 'kg/lato' ? 'kg/lato' : 'kg';
    return {
      primaryAxisLabel: `Carico Massimo (${unit})`,
      secondaryAxisLabel: `Tonnellaggio Volume (${unit})`,
      pointUnitSuffix: unit
    };
  }
  return {
    primaryAxisLabel: 'Ripetizioni Max (rip)',
    secondaryAxisLabel: 'Ripetizioni Totali (rip)',
    pointUnitSuffix: 'rip'
  };
}

/**
 * Pure deterministic report aggregator exported for tests and PDF rendering.
 */
export function buildWorkoutPdfReportData(options: PdfExportOptions): WorkoutPdfReportData {
  const { sessionLogs, variants, variantWeights, userProfile } = options;
  const profile = userProfile || getSavedUserProfile();

  const totalSessions = sessionLogs.length;
  const totalDurationSec = sessionLogs.reduce((acc, s) => acc + (s.durationSec || 0), 0);
  const totalActualRestSec = sessionLogs.reduce((acc, s) => acc + (s.totalActualRestSec || 0), 0);
  const totalRestPeriods = sessionLogs.reduce((acc, s) => acc + (s.restPeriods?.length || 0), 0);
  const avgRestSec = totalRestPeriods > 0 ? Math.round(totalActualRestSec / totalRestPeriods) : 0;

  const totalCardioMinutes = sessionLogs.reduce(
    (acc, s) => acc + (s.cardioLog?.durationMin || 0),
    0
  );
  const totalCardioCalories = sessionLogs.reduce(
    (acc, s) => acc + (s.cardioLog?.caloriesKcal || 0),
    0
  );
  const totalCardioMeters = sessionLogs.reduce(
    (acc, s) => acc + (s.cardioLog?.distanceMeters || 0),
    0
  );
  const totalMetconRounds = sessionLogs.reduce(
    (acc, s) => acc + (s.metconLog?.roundsCompleted || 0),
    0
  );
  const totalMetconSessions = sessionLogs.filter(s => !!s.metconLog).length;

  let totalVolumeKg = 0;
  let totalSetsCompleted = 0;

  const exerciseMap: Record<string, ExercisePdfData> = {};

  sessionLogs.forEach(session => {
    const sDate = session.date.slice(0, 10);
    const dateLabel = formatDateLabelSafe(session.date);

    session.exerciseLogs.forEach(ex => {
      const v = resolveVariantForSemantics(ex.variantId, ex.variantName, variants);
      const variantResolved = Boolean(v);
      const cat: ExerciseCategory =
        v?.category || (ex.isFondamentale ? 'fondamentale' : 'metabolico');
      const semantics = v
        ? classifyExerciseSemantics(v)
        : classifyExerciseSemantics({ id: ex.variantId, name: ex.variantName });

      const completedSets = ex.sets.filter(s => s.completed);
      if (completedSets.length === 0) return;

      const rawMaxWeight = Math.max(...completedSets.map(s => s.actualWeight || 0));
      const maxDurationOrReps = Math.max(...completedSets.map(s => s.actualReps || 0));
      const sessionEffectiveWeight = semantics.isDynamicBodyweightStrength
        ? getBodyweightBiomechanics(v || ex.variantName, rawMaxWeight, profile).effectiveLoadKg
        : rawMaxWeight;

      const sessionVolume =
        semantics.isWeightedVolumeEligible && variantResolved
          ? completedSets.reduce(
              (sum, s) =>
                sum +
                getEffectiveSetVolumeKg(
                  ex,
                  s.actualWeight || 0,
                  s.actualReps || 0,
                  profile,
                  v
                ),
              0
            )
          : 0;

      const sessionMetricAmount =
        semantics.defaultUnit === 'calorie' || semantics.defaultUnit === 'metri'
          ? completedSets.reduce(
              (sum, s) => sum + (s.actualWeight || 0) * Math.max(1, s.actualReps || 1),
              0
            )
          : 0;

      const sessionReps = completedSets.reduce((sum, s) => sum + (s.actualReps || 0), 0);

      totalVolumeKg += sessionVolume;
      totalSetsCompleted += completedSets.length;

      const chartPrimaryValue =
        semantics.isIsometric
          ? maxDurationOrReps
          : semantics.isWeightedVolumeEligible && variantResolved
          ? sessionEffectiveWeight
          : semantics.isCardio ||
            semantics.defaultUnit === 'calorie' ||
            semantics.defaultUnit === 'metri' ||
            semantics.isCarry
          ? rawMaxWeight
          : maxDurationOrReps;

      const chartSecondaryValue =
        semantics.defaultUnit === 'calorie' || semantics.defaultUnit === 'metri'
          ? sessionMetricAmount
          : semantics.isWeightedVolumeEligible && variantResolved
          ? sessionVolume
          : sessionReps;

      if (!exerciseMap[ex.variantName]) {
        const labels = getChartLabelsForSemantics(semantics, variantResolved);
        exerciseMap[ex.variantName] = {
          variantId: ex.variantId,
          variantName: ex.variantName,
          category: cat,
          variantResolved,
          semantics,
          maxWeightKg: 0,
          maxExtraWeightKg: 0,
          maxDurationOrReps: 0,
          lastWeightKg: 0,
          lastExtraWeightKg: 0,
          lastDurationOrReps: 0,
          totalVolumeKg: 0,
          totalMetricAmount: 0,
          totalSets: 0,
          totalReps: 0,
          maxValueLabel: '',
          lastValueLabel: '',
          volumeOrMetricLabel: '',
          chartPrimaryAxisLabel: labels.primaryAxisLabel,
          chartSecondaryAxisLabel: labels.secondaryAxisLabel,
          chartPointUnitSuffix: labels.pointUnitSuffix,
          history: []
        };
      }

      const item = exerciseMap[ex.variantName];
      item.totalVolumeKg += sessionVolume;
      item.totalMetricAmount += sessionMetricAmount;
      item.totalSets += completedSets.length;
      item.totalReps += sessionReps;
      item.maxWeightKg = Math.max(item.maxWeightKg, sessionEffectiveWeight);
      item.maxExtraWeightKg = Math.max(item.maxExtraWeightKg, rawMaxWeight);
      item.maxDurationOrReps = Math.max(item.maxDurationOrReps, maxDurationOrReps);
      item.lastWeightKg = sessionEffectiveWeight;
      item.lastExtraWeightKg = rawMaxWeight;
      item.lastDurationOrReps = maxDurationOrReps;

      const pointPrimaryLabel = formatPrimaryExerciseValue({
        semantics,
        variantResolved,
        effectiveLoadKg: sessionEffectiveWeight,
        extraOrExternalWeight: rawMaxWeight,
        durationOrReps: maxDurationOrReps
      });

      const pointSecondaryLabel = formatVolumeOrMetricSummary({
        semantics,
        variantResolved,
        totalVolumeKg: sessionVolume,
        totalMetricAmount: sessionMetricAmount,
        totalReps: sessionReps,
        totalSets: completedSets.length
      });

      item.history.push({
        date: sDate,
        dateLabel,
        maxWeightKg: chartPrimaryValue,
        maxExtraWeightKg: rawMaxWeight,
        maxDurationOrReps,
        volumeKg: chartSecondaryValue,
        metricAmount: sessionMetricAmount,
        setsCount: completedSets.length,
        totalReps: sessionReps,
        primaryLabel: pointPrimaryLabel,
        secondaryLabel: pointSecondaryLabel
      });
    });
  });

  // Also include variantWeights if some variants have history not currently in sessionLogs
  Object.values(variantWeights).forEach(vw => {
    if (vw.history && vw.history.length > 0 && !exerciseMap[vw.variantName]) {
      const v = resolveVariantForSemantics(vw.variantId, vw.variantName, variants);
      const variantResolved = Boolean(v);
      const cat: ExerciseCategory = v?.category || 'fondamentale';
      const semantics = v
        ? classifyExerciseSemantics(v)
        : classifyExerciseSemantics({ id: vw.variantId, name: vw.variantName });

      const labels = getChartLabelsForSemantics(semantics, variantResolved);

      let sumVol = 0;
      let sumMetric = 0;
      let sumSets = 0;
      let sumReps = 0;
      let maxEff = 0;
      let maxExt = 0;
      let maxDurOrReps = 0;
      let lastEff = 0;
      let lastExt = 0;
      let lastDurOrReps = 0;

      const historyPoints: ExerciseHistoryPoint[] = vw.history.map(h => {
        const sets = (h.sets || []).filter(s => s.completed !== false);
        const rawMaxW =
          sets.length > 0 ? Math.max(...sets.map(s => s.weight || 0)) : h.maxWeight || 0;
        const maxDR = sets.length > 0 ? Math.max(...sets.map(s => s.reps || 0)) : 0;
        const effW = semantics.isDynamicBodyweightStrength
          ? getBodyweightBiomechanics(v || vw.variantName, rawMaxW, profile).effectiveLoadKg
          : rawMaxW;

        const entryVol =
          semantics.isWeightedVolumeEligible && variantResolved
            ? sets.reduce(
                (acc, s) =>
                  acc + getEffectiveSetVolumeKg(v!, s.weight || 0, s.reps || 0, profile, v),
                0
              )
            : 0;
        const entryMetric =
          semantics.defaultUnit === 'calorie' || semantics.defaultUnit === 'metri'
            ? sets.reduce((acc, s) => acc + (s.weight || 0) * Math.max(1, s.reps || 1), 0)
            : 0;
        const entryReps = sets.reduce((acc, s) => acc + (s.reps || 0), 0);

        sumVol += entryVol;
        sumMetric += entryMetric;
        sumSets += sets.length;
        sumReps += entryReps;
        maxEff = Math.max(maxEff, effW);
        maxExt = Math.max(maxExt, rawMaxW);
        maxDurOrReps = Math.max(maxDurOrReps, maxDR);
        lastEff = effW;
        lastExt = rawMaxW;
        lastDurOrReps = maxDR;

        const primaryVal =
          semantics.isIsometric
            ? maxDR
            : semantics.isWeightedVolumeEligible && variantResolved
            ? effW
            : semantics.isCardio ||
              semantics.defaultUnit === 'calorie' ||
              semantics.defaultUnit === 'metri' ||
              semantics.isCarry
            ? rawMaxW
            : maxDR;
        const secondaryVal =
          semantics.defaultUnit === 'calorie' || semantics.defaultUnit === 'metri'
            ? entryMetric
            : semantics.isWeightedVolumeEligible && variantResolved
            ? entryVol
            : entryReps;

        return {
          date: h.date,
          dateLabel: formatDateLabelSafe(h.date),
          maxWeightKg: primaryVal,
          maxExtraWeightKg: rawMaxW,
          maxDurationOrReps: maxDR,
          volumeKg: secondaryVal,
          metricAmount: entryMetric,
          setsCount: sets.length,
          totalReps: entryReps,
          primaryLabel: formatPrimaryExerciseValue({
            semantics,
            variantResolved,
            effectiveLoadKg: effW,
            extraOrExternalWeight: rawMaxW,
            durationOrReps: maxDR
          }),
          secondaryLabel: formatVolumeOrMetricSummary({
            semantics,
            variantResolved,
            totalVolumeKg: entryVol,
            totalMetricAmount: entryMetric,
            totalReps: entryReps,
            totalSets: sets.length
          })
        };
      });

      totalVolumeKg += sumVol;
      totalSetsCompleted += sumSets;

      exerciseMap[vw.variantName] = {
        variantId: vw.variantId,
        variantName: vw.variantName,
        category: cat,
        variantResolved,
        semantics,
        maxWeightKg: maxEff || vw.maxWeightKg,
        maxExtraWeightKg: maxExt,
        maxDurationOrReps: maxDurOrReps,
        lastWeightKg: lastEff || vw.lastUsedWeightKg,
        lastExtraWeightKg: lastExt,
        lastDurationOrReps: lastDurOrReps,
        totalVolumeKg: sumVol,
        totalMetricAmount: sumMetric,
        totalSets: sumSets,
        totalReps: sumReps,
        maxValueLabel: '',
        lastValueLabel: '',
        volumeOrMetricLabel: '',
        chartPrimaryAxisLabel: labels.primaryAxisLabel,
        chartSecondaryAxisLabel: labels.secondaryAxisLabel,
        chartPointUnitSuffix: labels.pointUnitSuffix,
        history: historyPoints
      };
    }
  });

  // Finalize display labels on every exercise entry
  const exercises = Object.values(exerciseMap)
    .map(item => {
      item.maxValueLabel = formatPrimaryExerciseValue({
        semantics: item.semantics,
        variantResolved: item.variantResolved,
        effectiveLoadKg: item.maxWeightKg,
        extraOrExternalWeight: item.maxExtraWeightKg,
        durationOrReps: item.maxDurationOrReps
      });
      item.lastValueLabel = formatPrimaryExerciseValue({
        semantics: item.semantics,
        variantResolved: item.variantResolved,
        effectiveLoadKg: item.lastWeightKg,
        extraOrExternalWeight: item.lastExtraWeightKg,
        durationOrReps: item.lastDurationOrReps
      });
      item.volumeOrMetricLabel = formatVolumeOrMetricSummary({
        semantics: item.semantics,
        variantResolved: item.variantResolved,
        totalVolumeKg: item.totalVolumeKg,
        totalMetricAmount: item.totalMetricAmount,
        totalReps: item.totalReps,
        totalSets: item.totalSets
      });
      return item;
    })
    .sort((a, b) => b.totalVolumeKg - a.totalVolumeKg || b.totalSets - a.totalSets);

  const hrSessions = sessionLogs
    .map(s => getRealHeartRateSessionMetrics(s.heartRateData))
    .filter((m): m is NonNullable<typeof m> => m !== null && m.avgBpm > 0);
  const avgBpmOverall =
    hrSessions.length > 0
      ? Math.round(hrSessions.reduce((sum: number, m) => sum + m.avgBpm, 0) / hrSessions.length)
      : 0;

  return {
    totalSessions,
    totalDurationSec,
    totalActualRestSec,
    totalRestPeriods,
    avgRestSec,
    totalCardioMinutes,
    totalCardioCalories,
    totalCardioMeters,
    totalMetconRounds,
    totalMetconSessions,
    totalVolumeKg,
    totalSetsCompleted,
    hrSessionsCount: hrSessions.length,
    avgBpmOverall,
    exercises
  };
}

/**
 * Draws an evolution chart on an offscreen HTML5 canvas and returns it as a PNG data URL.
 */
function renderEvolutionChartToDataUrl(
  exercise: ExercisePdfData,
  width = 900,
  height = 360
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, width, height);

  const paddingLeft = 70;
  const paddingRight = 80;
  const paddingTop = 50;
  const paddingBottom = 60;
  const chartW = width - paddingLeft - paddingRight;
  const chartH = height - paddingTop - paddingBottom;

  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.roundRect(paddingLeft, paddingTop, chartW, chartH, 12);
  ctx.fill();
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const points = [...exercise.history].sort(
    (a, b) => (Date.parse(a.date) || 0) - (Date.parse(b.date) || 0)
  );

  if (points.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Nessuna cronologia registrata per questo esercizio', width / 2, height / 2);
    return canvas.toDataURL('image/png');
  }

  const unitSuffix = exercise.chartPointUnitSuffix;
  const maxPrimary = Math.max(10, ...points.map(p => p.maxWeightKg));
  const maxSecondary = Math.max(20, ...points.map(p => p.volumeKg));

  const primaryCeil = Math.ceil((maxPrimary * 1.15) / 5) * 5;
  const secondaryCeil = Math.ceil((maxSecondary * 1.15) / 10) * 10;

  const gridLines = 4;
  ctx.textAlign = 'right';
  ctx.font = '11px monospace';
  ctx.lineWidth = 1;

  for (let i = 0; i <= gridLines; i++) {
    const y = paddingTop + (chartH / gridLines) * i;
    ctx.strokeStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(paddingLeft + chartW, y);
    ctx.stroke();

    const pVal = Math.round(primaryCeil * (1 - i / gridLines));
    ctx.fillStyle = '#10b981';
    ctx.fillText(`${pVal} ${unitSuffix}`, paddingLeft - 10, y + 4);

    const sVal = Math.round(secondaryCeil * (1 - i / gridLines));
    ctx.fillStyle = '#f59e0b';
    ctx.textAlign = 'left';
    ctx.fillText(`${sVal.toLocaleString()} ${unitSuffix}`, paddingLeft + chartW + 10, y + 4);
    ctx.textAlign = 'right';
  }

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? paddingLeft + chartW / 2
        : paddingLeft + (chartW / (points.length - 1)) * idx;
    const yPrimary = paddingTop + chartH - (p.maxWeightKg / primaryCeil) * chartH;
    const ySecondary = paddingTop + chartH - (p.volumeKg / secondaryCeil) * chartH;
    return { x, yPrimary, ySecondary, p };
  });

  if (coords.length > 1) {
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    coords.forEach((c, idx) => {
      if (idx === 0) ctx.moveTo(c.x, c.ySecondary);
      else ctx.lineTo(c.x, c.ySecondary);
    });
    ctx.stroke();
    ctx.restore();
  }

  coords.forEach(c => {
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(c.x - 4, c.ySecondary - 4, 8, 8);
    ctx.fillStyle = '#fde68a';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(
      `${c.p.volumeKg} ${unitSuffix}`,
      c.x,
      Math.min(paddingTop + chartH - 8, c.ySecondary + 15)
    );
  });

  if (coords.length > 1) {
    ctx.save();
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    coords.forEach((c, idx) => {
      if (idx === 0) ctx.moveTo(c.x, c.yPrimary);
      else ctx.lineTo(c.x, c.yPrimary);
    });
    ctx.stroke();
    ctx.restore();
  }

  coords.forEach(c => {
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(c.x, c.yPrimary, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#064e3b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#6ee7b7';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${c.p.maxWeightKg} ${unitSuffix}`, c.x, Math.max(paddingTop + 14, c.yPrimary - 10));

    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px monospace';
    ctx.fillText(c.p.dateLabel, c.x, paddingTop + chartH + 20);
  });

  // Legend at top (semantic labels)
  ctx.textAlign = 'left';
  ctx.font = 'bold 12px sans-serif';

  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.arc(paddingLeft + 10, paddingTop - 20, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(exercise.chartPrimaryAxisLabel, paddingLeft + 22, paddingTop - 16);

  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(paddingLeft + 220, paddingTop - 25, 9, 9);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(exercise.chartSecondaryAxisLabel, paddingLeft + 236, paddingTop - 16);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(`${points.length} sedute registrate`, width - paddingRight, paddingTop - 16);

  return canvas.toDataURL('image/png');
}

/**
 * Main export function: creates a styled multi-page PDF with all totals,
 * exercise summary table, and evolution charts for every recorded exercise.
 */
export async function generateWorkoutStatisticsPdf(options: PdfExportOptions): Promise<void> {
  const { timeFilterLabel, exerciseTypeFilterLabel } = options;
  const report = buildWorkoutPdfReportData(options);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  const nowIso = new Date().toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const addFooter = (pageNum: number, totalPagesPlaceholder: string) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `IronTrack Gym Tracker • Generato il ${nowIso} • Pagina ${pageNum} di ${totalPagesPlaceholder}`,
      margin,
      pageHeight - 8
    );
  };

  // ==========================================
  // PAGE 1: HEADER & KEY PERFORMANCE INDICATORS
  // ==========================================
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(margin, margin, contentWidth, 34, 4, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(16, 185, 129);
  doc.text('IRONTRACK', margin + 6, margin + 11);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(255, 255, 255);
  doc.text('• SCHEDA SUPER SERIE & ANALISI STATISTICA', margin + 50, margin + 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(203, 213, 225);
  doc.text(
    'Report dettagliato progressione carichi, volume ponderabile, riposi effettivi, metcon e cardio',
    margin + 6,
    margin + 20
  );

  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Periodo: ${timeFilterLabel}  |  Tipologia: ${exerciseTypeFilterLabel}  |  Data report: ${nowIso}`,
    margin + 6,
    margin + 28
  );

  let curY = margin + 40;
  const cardW = (contentWidth - 8) / 3;
  const cardH = 22;

  const kpis = [
    {
      title: 'VOLUME TOTALE SOLLEVATO',
      val: `${(report.totalVolumeKg / 1000).toFixed(1)} ton`,
      sub: `${report.totalVolumeKg.toLocaleString()} kg totali`,
      color: [16, 185, 129]
    },
    {
      title: 'SEDUTE & FREQUENZA',
      val: `${report.totalSessions} sedute`,
      sub: `${report.totalSetsCompleted} serie completate`,
      color: [255, 255, 255]
    },
    {
      title: 'TEMPO IN PALESTRA',
      val: `${Math.floor(report.totalDurationSec / 3600)}h ${Math.floor(
        (report.totalDurationSec % 3600) / 60
      )}m`,
      sub: `Media: ${
        report.totalSessions > 0
          ? Math.round(report.totalDurationSec / report.totalSessions / 60)
          : 0
      } min/seduta`,
      color: [255, 255, 255]
    },
    {
      title: 'MONITORAGGIO RIPOSO REALE',
      val: `${Math.floor(report.totalActualRestSec / 60)}m ${report.totalActualRestSec % 60}s`,
      sub: `Media pausa: ${report.avgRestSec}s (${report.totalRestPeriods} pause)`,
      color: [16, 185, 129]
    },
    {
      title:
        report.avgBpmOverall > 0
          ? 'CARDIO & FASCIA CARDIACA'
          : 'CARDIO (BIKE, SKI, ROW, TAPIS)',
      val:
        report.avgBpmOverall > 0
          ? `Media ${report.avgBpmOverall} BPM`
          : `${report.totalCardioCalories.toLocaleString()} kcal`,
      sub:
        report.avgBpmOverall > 0
          ? `${report.totalCardioCalories} kcal • ${report.totalCardioMinutes}m • ${report.hrSessionsCount} sedute HR`
          : `${report.totalCardioMinutes} min • ${(report.totalCardioMeters / 1000).toFixed(1)} km`,
      color: report.avgBpmOverall > 0 ? [244, 63, 94] : [6, 182, 212]
    },
    {
      title: 'CIRCUITI METCON (AMRAP/EMOM)',
      val: `${report.totalMetconRounds} round`,
      sub: `${report.totalMetconSessions} circuiti eseguiti`,
      color: [249, 115, 22]
    }
  ];

  kpis.forEach((kpi, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const x = margin + col * (cardW + 4);
    const y = curY + row * (cardH + 3);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, cardH, 3, 3, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.title, x + 3.5, y + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(kpi.color[0], kpi.color[1], kpi.color[2]);
    doc.text(kpi.val, x + 3.5, y + 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.sub, x + 3.5, y + 18.5);
  });

  curY += cardH * 2 + 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('RIEPILOGO ESERCIZI & METRICHE MASSIME REGISTRATE', margin, curY);

  curY += 4;

  doc.setFillColor(30, 41, 59);
  doc.rect(margin, curY, contentWidth, 7, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text('ESERCIZIO', margin + 3, curY + 4.8);
  doc.text('CATEGORIA', margin + 65, curY + 4.8);
  doc.text('PICCO', margin + 95, curY + 4.8);
  doc.text('ULTIMA', margin + 120, curY + 4.8);
  doc.text('SERIE CHIUSE', margin + 145, curY + 4.8);
  doc.text('VOLUME / METRICA', margin + 182, curY + 4.8, { align: 'right' });

  curY += 7;

  report.exercises.slice(0, 14).forEach((ex, idx) => {
    const isEven = idx % 2 === 0;
    doc.setFillColor(isEven ? 255 : 248, isEven ? 255 : 250, isEven ? 255 : 252);
    doc.rect(margin, curY, contentWidth, 6.5, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, curY + 6.5, margin + contentWidth, curY + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    const shortName =
      ex.variantName.length > 32 ? ex.variantName.slice(0, 31) + '…' : ex.variantName;
    doc.text(shortName, margin + 3, curY + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(ex.category.toUpperCase(), margin + 65, curY + 4.5);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(16, 185, 129);
    doc.text(ex.maxValueLabel, margin + 95, curY + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(ex.lastValueLabel, margin + 120, curY + 4.5);

    doc.text(
      `${ex.totalSets} s (${ex.totalReps} ${ex.semantics.isIsometric ? 's' : 'r'})`,
      margin + 145,
      curY + 4.5
    );

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(ex.volumeOrMetricLabel, margin + 182, curY + 4.5, { align: 'right' });

    curY += 6.5;
  });

  addFooter(1, '{total_pages}');

  // ========================================================
  // PAGES 2+: DETTAGLIO ED EVOLUZIONE NEL TEMPO
  // ========================================================
  let pageNumber = 2;
  const exercisesWithHistory = report.exercises.filter(ex => ex.history && ex.history.length > 0);
  const itemsPerPage = 2;

  for (let i = 0; i < exercisesWithHistory.length; i += itemsPerPage) {
    doc.addPage();
    const batch = exercisesWithHistory.slice(i, i + itemsPerPage);
    let pageY = margin;

    doc.setFillColor(15, 23, 42);
    doc.roundedRect(margin, pageY, contentWidth, 12, 3, 3, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text(
      `EVOLUZIONE PRESTAZIONI & VOLUME NEL TEMPO (${i + 1} - ${Math.min(
        i + batch.length,
        exercisesWithHistory.length
      )} di ${exercisesWithHistory.length})`,
      margin + 5,
      pageY + 8
    );
    pageY += 16;

    for (const ex of batch) {
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, pageY, contentWidth, 118, 4, 4, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(ex.variantName, margin + 5, pageY + 8);

      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(`CATEGORIA: ${ex.category.toUpperCase()}`, margin + 5, pageY + 13);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(16, 185, 129);
      doc.text(`MAX: ${ex.maxValueLabel}`, margin + 84, pageY + 9);

      doc.setTextColor(245, 158, 11);
      doc.text(
        `${ex.semantics.isWeightedVolumeEligible && ex.variantResolved ? 'VOLUME' : 'TOTALE'}: ${
          ex.volumeOrMetricLabel
        }`,
        margin + 120,
        pageY + 9
      );

      doc.setTextColor(71, 85, 105);
      doc.text(
        `SERIE: ${ex.totalSets} (${ex.totalReps} ${ex.semantics.isIsometric ? 'sec' : 'reps'})`,
        margin + 158,
        pageY + 9
      );

      const chartDataUrl = renderEvolutionChartToDataUrl(ex, 900, 360);
      if (chartDataUrl) {
        doc.addImage(chartDataUrl, 'PNG', margin + 4, pageY + 16, contentWidth - 8, 70);
      }

      const stripY = pageY + 88;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text('CRONOLOGIA ULTIME SEDUTE:', margin + 5, stripY);

      const recentHistory = [...ex.history].reverse().slice(0, 4);
      const colW = (contentWidth - 10) / 4;

      recentHistory.forEach((h, hIdx) => {
        const hX = margin + 5 + hIdx * colW;
        doc.setFillColor(241, 245, 249);
        doc.roundedRect(hX, stripY + 2, colW - 3, 20, 2, 2, 'F');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(30, 41, 59);
        doc.text(h.dateLabel, hX + 2.5, stripY + 7);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(16, 185, 129);
        doc.text(h.primaryLabel, hX + 2.5, stripY + 13);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(100, 116, 139);
        doc.text(`${h.setsCount}s • ${h.secondaryLabel}`, hX + 2.5, stripY + 18.5);
      });

      pageY += 124;
    }

    addFooter(pageNumber, '{total_pages}');
    pageNumber++;
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  doc.save(`irontrack_report_statistiche_${dateStr}.pdf`);
}

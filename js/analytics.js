import { normalizeTasksList } from './db.js';
import {
  circularTimeStats,
  formatShortDate,
  getMonthRange,
  getWeekRange,
  shiftMonth,
  addDays,
} from './time.js';

function avg(nums) {
  if (!nums || nums.length === 0) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/**
 * Convert bedtime & wake-time circular std dev (minutes) into an intuitive 0-100 regularity score.
 * Formula: avgStd = (bedStd + wakeStd) / 2; 0 min std => 100, 180 min (3h) std => 0.
 */
function calcRegularityScore(bedStd, wakeStd) {
  if (bedStd == null || wakeStd == null) return null;
  const combined = (bedStd + wakeStd) / 2;
  const score = Math.round(Math.max(0, Math.min(100, 100 - (combined / 150) * 100)));
  return score;
}

export function buildBreakdown(items, keyFn, valFn, total) {
  const map = new Map();
  for (const item of items) {
    const k = keyFn(item) || '未分類';
    map.set(k, (map.get(k) || 0) + Number(valFn(item) || 0));
  }
  return [...map.entries()]
    .map(([label, value]) => ({
      label,
      value: Math.round(value * 100) / 100,
      percent: total > 0 ? Math.round((value / total) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.value - a.value);
}

/**
 * Aggregate metrics strictly over `days` (array of YYYY-MM-DD keys).
 * Unlogged days are EXCLUDED from averages so missing logs never pull averages toward 0.
 */
export function computePeriodReport(records, days, meta = {}) {
  const daySet = new Set(days);

  const sleep = records.sleep.filter((r) => daySet.has(r.sleepDate));
  const naps = records.naps.filter((r) => daySet.has(r.date));
  const focus = records.focus.filter((r) => daySet.has(r.date));
  const expenses = records.expenses.filter((r) => daySet.has(r.date));
  const exercises = records.exercises.filter((r) => daySet.has(r.date));
  const energy = records.energy.filter((r) => daySet.has(r.date));
  const tasks = records.tasks.filter((r) => daySet.has(r.date));

  // Main sleep (excludes naps per user requirement)
  const sleepDurations = sleep.map((r) => Number(r.durationMinutes || 0)).filter((v) => v > 0);
  const sleepQualities = sleep.map((r) => r.quality).filter((v) => typeof v === 'number' && v >= 1 && v <= 100);
  const avgSleepMin = avg(sleepDurations);
  const avgSleepQuality = avg(sleepQualities);

  const bedStats = circularTimeStats(sleep.map((r) => r.bedTime));
  const wakeStats = circularTimeStats(sleep.map((r) => r.wakeTime));
  const regularityScore =
    sleep.length >= 2 ? calcRegularityScore(bedStats.stdMin, wakeStats.stdMin) : null;

  // Naps (separate metric)
  const napTotalMin = naps.reduce((a, b) => a + Number(b.durationMinutes || 0), 0);
  const napAvgMin = avg(naps.map((r) => Number(r.durationMinutes || 0)));
  const napDays = new Set(naps.map((r) => r.date)).size;

  // Mental energy (daily average per logged day, then mean across logged days)
  const energyByDay = new Map();
  for (const r of energy) {
    if (typeof r.score !== 'number') continue;
    if (!energyByDay.has(r.date)) energyByDay.set(r.date, []);
    energyByDay.get(r.date).push(r.score);
  }
  const dailyEnergyAvgs = [...energyByDay.entries()].map(([date, list]) => ({
    date,
    avg: avg(list),
  }));
  const avgEnergy = avg(dailyEnergyAvgs.map((d) => d.avg));

  // Research focus
  const focusTotalHours = Math.round(focus.reduce((a, b) => a + Number(b.hours || 0), 0) * 100) / 100;
  const focusByDay = new Map();
  for (const r of focus) {
    focusByDay.set(r.date, (focusByDay.get(r.date) || 0) + Number(r.hours || 0));
  }
  const focusLoggedDays = focusByDay.size;
  const focusAvgOnLoggedDays = focusLoggedDays > 0 ? focusTotalHours / focusLoggedDays : null;
  const focusBreakdown = buildBreakdown(focus, (r) => r.tag, (r) => r.hours, focusTotalHours);

  // Exercise
  const exerciseTotalMin = exercises.reduce((a, b) => a + Number(b.minutes || 0), 0);
  const exerciseDays = new Set(exercises.map((r) => r.date)).size;
  const exerciseBreakdown = buildBreakdown(
    exercises,
    (r) => r.type,
    (r) => r.minutes,
    exerciseTotalMin
  );

  // Expenses (TWD integer)
  const expenseTotal = Math.round(expenses.reduce((a, b) => a + Number(b.amount || 0), 0));
  const expenseByDay = new Map();
  for (const r of expenses) {
    expenseByDay.set(r.date, (expenseByDay.get(r.date) || 0) + Number(r.amount || 0));
  }
  const expenseLoggedDays = expenseByDay.size;
  const expenseAvgOnLoggedDays = expenseLoggedDays > 0 ? Math.round(expenseTotal / expenseLoggedDays) : null;
  const expenseAvgPerDay = days.length > 0 && expenses.length > 0 ? Math.round(expenseTotal / days.length) : null;
  const expenseBreakdown = buildBreakdown(
    expenses,
    (r) => r.category,
    (r) => r.amount,
    expenseTotal
  );

  // Tasks
  let taskTotalFilled = 0;
  let taskTotalDone = 0;
  let taskFullDays = 0;
  for (const row of tasks) {
    const filled = normalizeTasksList(row.items).filter((t) => t.text.trim().length > 0);
    const done = filled.filter((t) => t.done);
    taskTotalFilled += filled.length;
    taskTotalDone += done.length;
    if (filled.length > 0 && done.length === filled.length) taskFullDays += 1;
  }
  const taskRate = taskTotalFilled > 0 ? Math.round((taskTotalDone / taskTotalFilled) * 100) : null;

  // Daily series for charts
  const sleepMap = new Map(sleep.map((r) => [r.sleepDate, r]));
  const exerciseByDay = new Map();
  for (const r of exercises) {
    exerciseByDay.set(r.date, (exerciseByDay.get(r.date) || 0) + Number(r.minutes || 0));
  }
  const napByDay = new Map();
  for (const r of naps) {
    napByDay.set(r.date, (napByDay.get(r.date) || 0) + Number(r.durationMinutes || 0));
  }

  const daily = days.map((date) => {
    const sl = sleepMap.get(date) || null;
    const enList = energyByDay.get(date) || [];
    return {
      date,
      shortLabel: formatShortDate(date),
      sleep: sl,
      sleepHours: sl ? Math.round((sl.durationMinutes / 60) * 100) / 100 : null,
      sleepQuality: sl?.quality ?? null,
      energyAvg: enList.length > 0 ? Math.round(avg(enList)) : null,
      napMinutes: napByDay.get(date) || 0,
      focusHours: Math.round((focusByDay.get(date) || 0) * 100) / 100,
      exerciseMinutes: exerciseByDay.get(date) || 0,
      expenseTotal: Math.round(expenseByDay.get(date) || 0),
    };
  });

  const hasAnyData =
    sleep.length + naps.length + focus.length + expenses.length + exercises.length + energy.length + taskTotalFilled > 0;

  return {
    meta,
    days,
    totalDays: days.length,
    hasAnyData,
    sleep: {
      count: sleep.length,
      avgDurationMin: avgSleepMin != null ? Math.round(avgSleepMin) : null,
      avgQuality: avgSleepQuality != null ? Math.round(avgSleepQuality) : null,
      bedMeanTime: bedStats.meanTime,
      bedStdMin: sleep.length >= 2 ? bedStats.stdMin : null,
      wakeMeanTime: wakeStats.meanTime,
      wakeStdMin: sleep.length >= 2 ? wakeStats.stdMin : null,
      regularityScore,
    },
    naps: {
      count: naps.length,
      days: napDays,
      totalMinutes: Math.round(napTotalMin),
      avgMinutes: napAvgMin != null ? Math.round(napAvgMin) : null,
    },
    energy: {
      loggedDays: dailyEnergyAvgs.length,
      count: energy.length,
      avgScore: avgEnergy != null ? Math.round(avgEnergy) : null,
    },
    focus: {
      count: focus.length,
      loggedDays: focusLoggedDays,
      totalHours: focusTotalHours,
      avgOnLoggedDays: focusAvgOnLoggedDays != null ? Math.round(focusAvgOnLoggedDays * 10) / 10 : null,
      breakdown: focusBreakdown,
    },
    exercise: {
      count: exercises.length,
      days: exerciseDays,
      totalMinutes: Math.round(exerciseTotalMin),
      breakdown: exerciseBreakdown,
    },
    expenses: {
      count: expenses.length,
      loggedDays: expenseLoggedDays,
      total: expenseTotal,
      avgOnLoggedDays: expenseAvgOnLoggedDays,
      avgPerDay: expenseAvgPerDay,
      breakdown: expenseBreakdown,
    },
    tasks: {
      filled: taskTotalFilled,
      done: taskTotalDone,
      fullDays: taskFullDays,
      rate: taskRate,
    },
    daily,
  };
}

export function buildWeeklyReportWithDelta(records, anchorDateKey) {
  const range = getWeekRange(anchorDateKey);
  const prevRange = getWeekRange(addDays(range.start, -1));
  const current = computePeriodReport(records, range.days, {
    mode: 'week',
    start: range.start,
    end: range.end,
    label: `${range.start.replaceAll('-', '/')} – ${formatShortDate(range.end)}`,
  });
  const previous = computePeriodReport(records, prevRange.days, {
    mode: 'week',
    start: prevRange.start,
    end: prevRange.end,
  });
  return { current, previous };
}

export function buildMonthlyReportWithDelta(records, year, month) {
  const range = getMonthRange(year, month);
  const prevYM = shiftMonth(year, month, -1);
  const prevRange = getMonthRange(prevYM.year, prevYM.month);
  const current = computePeriodReport(records, range.days, {
    mode: 'month',
    year,
    month,
    start: range.start,
    end: range.end,
    label: `${year} 年 ${month} 月`,
  });
  const previous = computePeriodReport(records, prevRange.days, {
    mode: 'month',
    year: prevYM.year,
    month: prevYM.month,
    start: prevRange.start,
    end: prevRange.end,
  });
  return { current, previous };
}

import { TIMEZONE, TZ_OFFSET, WEEKDAY_FULL_TW } from './constants.js';

const MS_PER_MIN = 60_000;
const MS_PER_DAY = 86_400_000;
const TPE_OFFSET_MIN = 8 * 60; // Taiwan does not observe DST (+08:00 year-round)

function pad2(n) {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

/**
 * Extract date/time parts strictly in Asia/Taipei (+08:00).
 */
export function getTaipeiParts(input = Date.now()) {
  const d = input instanceof Date ? input : new Date(input);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = {};
  for (const p of formatter.formatToParts(d)) {
    if (p.type !== 'literal') parts[p.type] = p.value;
  }
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    dateKey: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr: `${hour}:${parts.minute}`,
  };
}

export function getTodayKey() {
  return getTaipeiParts().dateKey;
}

export function getNowTimeStr() {
  return getTaipeiParts().timeStr;
}

export function getNowTaipeiISO() {
  const p = getTaipeiParts();
  return `${p.dateKey}T${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}${TZ_OFFSET}`;
}

export function isValidDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTimeStr(str) {
  if (typeof str !== 'string' || !/^\d{2}:\d{2}$/.test(str)) return false;
  const [h, m] = str.split(':').map(Number);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

/**
 * Convert YYYY-MM-DD + HH:mm in Asia/Taipei to UTC epoch milliseconds.
 */
export function taipeiDateTimeToMs(dateKey, timeStr = '00:00') {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm, 0) - TPE_OFFSET_MIN * MS_PER_MIN;
}

/**
 * Build explicit ISO string with +08:00 offset.
 */
export function toTaipeiISO(dateKey, timeStr = '00:00') {
  return `${dateKey}T${timeStr}:00${TZ_OFFSET}`;
}

/**
 * Shift a YYYY-MM-DD date key by N calendar days (timezone-safe UTC calendar math).
 */
export function addDays(dateKey, delta) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/**
 * Difference in calendar days (b - a).
 */
export function diffDays(a, b) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / MS_PER_DAY);
}

/**
 * Day of week: 0 = Sunday, 1 = Monday ... 6 = Saturday.
 */
export function getDayOfWeek(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function getWeekdayLabel(dateKey) {
  return WEEKDAY_FULL_TW[getDayOfWeek(dateKey)];
}

/**
 * Convert HH:mm to minutes since 00:00 (0..1439).
 */
export function timeToMinutes(timeStr) {
  if (!isValidTimeStr(timeStr)) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Convert minutes (any integer, wrapped mod 1440) to HH:mm.
 */
export function minutesToTime(totalMin) {
  const wrapped = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(wrapped / 60))}:${pad2(wrapped % 60)}`;
}

/**
 * Core domain rule confirmed by user:
 * - Main sleep date key = (wakeDate - 1 day) in Asia/Taipei.
 * - Cross-midnight handling: if bedTime >= wakeTime, bedtime was on wakeDate - 1 day;
 *   if bedTime < wakeTime (e.g., 02:30 -> 09:30), bedtime was on wakeDate itself.
 */
export function computeMainSleep(wakeDate, bedTime, wakeTime) {
  if (!isValidDateKey(wakeDate) || !isValidTimeStr(bedTime) || !isValidTimeStr(wakeTime)) {
    return null;
  }
  const bedMin = timeToMinutes(bedTime);
  const wakeMin = timeToMinutes(wakeTime);
  const bedDate = bedMin >= wakeMin ? addDays(wakeDate, -1) : wakeDate;
  const sleepDate = addDays(wakeDate, -1);

  const bedMs = taipeiDateTimeToMs(bedDate, bedTime);
  const wakeMs = taipeiDateTimeToMs(wakeDate, wakeTime);
  const durationMinutes = Math.round((wakeMs - bedMs) / MS_PER_MIN);

  return {
    sleepDate,
    bedDate,
    wakeDate,
    bedTime,
    wakeTime,
    bedAt: toTaipeiISO(bedDate, bedTime),
    wakeAt: toTaipeiISO(wakeDate, wakeTime),
    durationMinutes,
    crossesMidnight: bedDate !== wakeDate,
  };
}

/**
 * Given a target sleepDate (the night the user refers to), its wakeDate is sleepDate + 1.
 */
export function sleepDateToWakeDate(sleepDate) {
  return addDays(sleepDate, 1);
}

/**
 * Compute nap duration supporting cross-midnight edge cases.
 */
export function computeNap(dateKey, startTime, endTime) {
  if (!isValidDateKey(dateKey) || !isValidTimeStr(startTime) || !isValidTimeStr(endTime)) {
    return null;
  }
  const startMin = timeToMinutes(startTime);
  const endMin = timeToMinutes(endTime);
  const endDate = endMin <= startMin ? addDays(dateKey, 1) : dateKey;
  const startMs = taipeiDateTimeToMs(dateKey, startTime);
  const endMs = taipeiDateTimeToMs(endDate, endTime);
  const durationMinutes = Math.round((endMs - startMs) / MS_PER_MIN);

  return {
    date: dateKey,
    startTime,
    endTime,
    startAt: toTaipeiISO(dateKey, startTime),
    endAt: toTaipeiISO(endDate, endTime),
    durationMinutes,
  };
}

/**
 * Subtract N minutes from current Taipei time, returning { dateKey, timeStr }.
 */
export function getRecentTimeRange(durationMinutes = 30) {
  const nowMs = Date.now();
  const end = getTaipeiParts(nowMs);
  const start = getTaipeiParts(nowMs - durationMinutes * MS_PER_MIN);
  return {
    dateKey: start.dateKey,
    startTime: start.timeStr,
    endTime: end.timeStr,
  };
}

/**
 * Format duration minutes nicely in Traditional Chinese.
 */
export function formatDuration(minutes, compact = false) {
  if (minutes == null || Number.isNaN(minutes)) return '—';
  const rounded = Math.round(minutes);
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (compact) {
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  }
  if (h === 0) return `${m} 分`;
  if (m === 0) return `${h} 小時`;
  return `${h} 小時 ${m} 分`;
}

export function formatHours(hours) {
  if (hours == null || Number.isNaN(hours)) return '—';
  const rounded = Math.round(hours * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}` : rounded.toFixed(1);
}

/**
 * Format YYYY-MM-DD as M/D.
 */
export function formatShortDate(dateKey) {
  if (!isValidDateKey(dateKey)) return '';
  const [, m, d] = dateKey.split('-').map(Number);
  return `${m}/${d}`;
}

/**
 * Format YYYY-MM-DD as YYYY/MM/DD (週X).
 */
export function formatFullDate(dateKey) {
  if (!isValidDateKey(dateKey)) return '';
  return `${dateKey.replaceAll('-', '/')}（${getWeekdayLabel(dateKey).replace('週', '')}）`;
}

/**
 * Format relative day label around today.
 */
export function formatDayHeading(dateKey) {
  const today = getTodayKey();
  const delta = diffDays(today, dateKey);
  if (delta === 0) return '今天';
  if (delta === -1) return '昨天';
  if (delta === 1) return '明天';
  return formatShortDate(dateKey);
}

/**
 * Week range starting Monday (Taiwan convention).
 */
export function getWeekRange(anchorDateKey) {
  const dow = getDayOfWeek(anchorDateKey); // 0=Sun..6=Sat
  const offsetFromMon = dow === 0 ? -6 : 1 - dow;
  const start = addDays(anchorDateKey, offsetFromMon);
  const end = addDays(start, 6);
  const days = [];
  for (let i = 0; i < 7; i++) {
    days.push(addDays(start, i));
  }
  return { start, end, days };
}

/**
 * Month range YYYY-MM (1st to last day).
 */
export function getMonthRange(year, month) {
  const start = `${year}-${pad2(month)}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = `${year}-${pad2(month)}-${pad2(lastDay)}`;
  const days = [];
  for (let d = 1; d <= lastDay; d++) {
    days.push(`${year}-${pad2(month)}-${pad2(d)}`);
  }
  return { year, month, start, end, days, lastDay };
}

export function shiftMonth(year, month, delta) {
  const dt = new Date(Date.UTC(year, month - 1 + delta, 1));
  return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1 };
}

/**
 * Circular mean and standard deviation (in minutes) on a 24h clock (mod 1440).
 * Ensures 23:45 and 00:15 are treated as 30 min apart, NOT 23.5 hours apart!
 */
export function circularTimeStats(timeStrings) {
  if (!timeStrings || timeStrings.length === 0) {
    return { count: 0, meanMin: null, meanTime: null, stdMin: null };
  }
  const TWO_PI = Math.PI * 2;
  let sinSum = 0;
  let cosSum = 0;
  const mins = timeStrings.map(timeToMinutes);

  for (const m of mins) {
    const angle = (m / 1440) * TWO_PI;
    sinSum += Math.sin(angle);
    cosSum += Math.cos(angle);
  }
  const sinMean = sinSum / mins.length;
  const cosMean = cosSum / mins.length;
  const R = Math.sqrt(sinMean * sinMean + cosMean * cosMean);

  let meanAngle = Math.atan2(sinMean, cosMean);
  if (meanAngle < 0) meanAngle += TWO_PI;
  const meanMin = (meanAngle / TWO_PI) * 1440;

  if (mins.length < 2) {
    return {
      count: 1,
      meanMin,
      meanTime: minutesToTime(meanMin),
      stdMin: 0,
    };
  }

  // Exact wrapped angular deviations around circular mean (intuitive in minutes)
  let sqSum = 0;
  for (const m of mins) {
    let diff = m - meanMin;
    while (diff > 720) diff -= 1440;
    while (diff < -720) diff += 1440;
    sqSum += diff * diff;
  }
  const stdMin = Math.round(Math.sqrt(sqSum / mins.length));

  // If R is near zero (completely random/opposite times), flag high variance cleanly
  const finalStd = R < 0.05 ? Math.max(stdMin, 360) : stdMin;

  return {
    count: mins.length,
    meanMin,
    meanTime: minutesToTime(meanMin),
    stdMin: finalStd,
  };
}

/**
 * Unwrap bedtime relative to noon (12:00 = 720 -> 12:00..36:00 axis) for sleep range charts.
 * 23:30 => 1410, 01:30 => 1530, 08:30 => 1950 (keeps overnight bars continuous!).
 */
export function timeToSleepAxisMin(timeStr) {
  const m = timeToMinutes(timeStr);
  return m < 12 * 60 ? m + 1440 : m;
}

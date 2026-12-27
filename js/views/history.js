import { WEEKDAY_LABELS_MON } from '../constants.js';
import { normalizeTasksList } from '../db.js';
import { icons } from '../icons.js';
import { openDayDetailSheet } from '../sheets.js';
import {
  formatDuration,
  formatFullDate,
  formatHours,
  getDayOfWeek,
  getMonthRange,
  getTodayKey,
  shiftMonth,
} from '../time.js';
import { esc, fmtCurrency } from '../ui-helpers.js';

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'sleep', label: '睡眠' },
  { id: 'focus', label: '專注' },
  { id: 'expense', label: '記帳' },
  { id: 'nap', label: '午睡' },
  { id: 'exercise', label: '運動' },
];

export function renderHistoryView(root, ctx) {
  const ui = ctx.ui.history;
  const today = getTodayKey();
  const range = getMonthRange(ui.year, ui.month);
  const firstDow = getDayOfWeek(range.start); // 0=Sun..6=Sat
  const leadingBlanks = firstDow === 0 ? 6 : firstDow - 1; // Mon-first

  // Build per-day summary index for fast calendar & list rendering
  const dayData = new Map();
  const ensure = (d) => {
    if (!dayData.has(d)) {
      dayData.set(d, {
        date: d,
        sleep: null,
        naps: [],
        focus: [],
        expenses: [],
        exercises: [],
        energy: [],
        tasksDone: 0,
        tasksFilled: 0,
      });
    }
    return dayData.get(d);
  };

  ctx.records.sleep.forEach((r) => {
    if (r.sleepDate >= range.start && r.sleepDate <= range.end) ensure(r.sleepDate).sleep = r;
  });
  ctx.records.naps.forEach((r) => {
    if (r.date >= range.start && r.date <= range.end) ensure(r.date).naps.push(r);
  });
  ctx.records.focus.forEach((r) => {
    if (r.date >= range.start && r.date <= range.end) ensure(r.date).focus.push(r);
  });
  ctx.records.expenses.forEach((r) => {
    if (r.date >= range.start && r.date <= range.end) ensure(r.date).expenses.push(r);
  });
  ctx.records.exercises.forEach((r) => {
    if (r.date >= range.start && r.date <= range.end) ensure(r.date).exercises.push(r);
  });
  ctx.records.energy.forEach((r) => {
    if (r.date >= range.start && r.date <= range.end) ensure(r.date).energy.push(r);
  });
  ctx.records.tasks.forEach((r) => {
    if (r.date >= range.start && r.date <= range.end) {
      const filled = normalizeTasksList(r.items).filter((t) => t.text.trim());
      if (filled.length > 0) {
        const entry = ensure(r.date);
        entry.tasksFilled = filled.length;
        entry.tasksDone = filled.filter((t) => t.done).length;
      }
    }
  });

  const matchesFilter = (entry) => {
    if (ui.filter === 'all') return true;
    if (ui.filter === 'sleep') return Boolean(entry.sleep);
    if (ui.filter === 'focus') return entry.focus.length > 0;
    if (ui.filter === 'expense') return entry.expenses.length > 0;
    if (ui.filter === 'nap') return entry.naps.length > 0;
    if (ui.filter === 'exercise') return entry.exercises.length > 0;
    return true;
  };

  const listEntries = [...dayData.values()]
    .filter(matchesFilter)
    .sort((a, b) => b.date.localeCompare(a.date));

  const blanksHtml = Array.from({ length: leadingBlanks })
    .map(() => `<div class="cal-cell cal-cell--blank" aria-hidden="true"></div>`)
    .join('');

  const daysHtml = range.days
    .map((d) => {
      const num = Number(d.slice(8));
      const info = dayData.get(d);
      const hasSleep = Boolean(info?.sleep);
      const hasFocus = (info?.focus.length || 0) > 0;
      const hasExp = (info?.expenses.length || 0) > 0;
      const hasOther = (info?.naps.length || 0) > 0 || (info?.exercises.length || 0) > 0 || (info?.energy.length || 0) > 0;

      const dots = [];
      if (hasSleep) dots.push('<span class="cal-dot cal-dot--bright"></span>');
      if (hasFocus) dots.push('<span class="cal-dot"></span>');
      if (hasExp || hasOther) dots.push('<span class="cal-dot"></span>');

      return `
        <button type="button" class="cal-cell tabular ${d === today ? 'is-today' : ''} ${d === ui.selectedDate ? 'is-selected' : ''}" data-cal-day="${d}" aria-label="${formatFullDate(d)}">
          <span>${num}</span>
          <span class="cal-dots">${dots.join('')}</span>
        </button>
      `;
    })
    .join('');

  const summarize = (entry) => {
    const parts = [];
    if (entry.sleep) parts.push(`睡 ${formatDuration(entry.sleep.durationMinutes, true)} (${entry.sleep.quality ?? '—'})`);
    const fh = entry.focus.reduce((a, b) => a + Number(b.hours || 0), 0);
    if (fh > 0) parts.push(`專注 ${formatHours(fh)}h`);
    const exp = entry.expenses.reduce((a, b) => a + Number(b.amount || 0), 0);
    if (exp > 0) parts.push(fmtCurrency(exp));
    const nm = entry.naps.reduce((a, b) => a + Number(b.durationMinutes || 0), 0);
    if (nm > 0) parts.push(`午睡 ${nm}m`);
    const em = entry.exercises.reduce((a, b) => a + Number(b.minutes || 0), 0);
    if (em > 0) parts.push(`運動 ${em}m`);
    if (entry.tasksFilled > 0) parts.push(`任務 ${entry.tasksDone}/${entry.tasksFilled}`);
    return parts.join(' · ') || '點按檢視';
  };

  root.innerHTML = `
    <header class="page-header">
      <div>
        <p class="page-eyebrow">點選日期即可檢視與補記</p>
        <h1 class="page-title">歷史紀錄</h1>
      </div>
      <button type="button" class="header-badge" id="hist-pick-today">回到今天</button>
    </header>

    <div class="period-nav">
      <button type="button" class="icon-btn" id="hist-prev" aria-label="上個月">${icons.chevronLeft()}</button>
      <div class="period-label tabular">${ui.year} 年 ${ui.month} 月</div>
      <button type="button" class="icon-btn" id="hist-next" aria-label="下個月">${icons.chevronRight()}</button>
    </div>

    <section class="card">
      <div class="calendar-weekdays">
        ${WEEKDAY_LABELS_MON.map((w) => `<div class="calendar-weekday">${w}</div>`).join('')}
      </div>
      <div class="calendar-grid">
        ${blanksHtml}
        ${daysHtml}
      </div>
    </section>

    <div class="chip-scroll" role="tablist" aria-label="篩選紀錄類型">
      ${FILTERS.map(
        (f) => `<button type="button" class="chip ${ui.filter === f.id ? 'is-active' : ''}" data-hist-filter="${f.id}">${f.label}</button>`
      ).join('')}
    </div>

    <div class="section-head" style="margin-top:6px">
      <h2 class="section-title">${ui.year} 年 ${ui.month} 月紀錄</h2>
      <span class="section-sub tabular">${listEntries.length} 天</span>
    </div>

    ${
      listEntries.length > 0
        ? `<div class="activity-list">
            ${listEntries
              .map(
                (entry) => `
              <button type="button" class="activity-row" data-open-day="${entry.date}">
                <div style="min-width:0;flex:1">
                  <div class="activity-title tabular">${formatFullDate(entry.date)}</div>
                  <div class="activity-sub tabular">${esc(summarize(entry))}</div>
                </div>
                <span class="card-action-hint">${icons.chevronRight()}</span>
              </button>
            `
              )
              .join('')}
          </div>`
        : `<div class="card empty-state">這個月尚無符合篩選條件的紀錄。<br/>點選上方月曆任一天即可新增或補記。</div>`
    }
  `;

  root.querySelector('#hist-prev').addEventListener('click', () => {
    const p = shiftMonth(ui.year, ui.month, -1);
    ui.year = p.year;
    ui.month = p.month;
    renderHistoryView(root, ctx);
  });

  root.querySelector('#hist-next').addEventListener('click', () => {
    const n = shiftMonth(ui.year, ui.month, 1);
    ui.year = n.year;
    ui.month = n.month;
    renderHistoryView(root, ctx);
  });

  root.querySelector('#hist-pick-today').addEventListener('click', () => {
    const [y, m] = today.split('-').map(Number);
    ui.year = y;
    ui.month = m;
    ui.selectedDate = today;
    renderHistoryView(root, ctx);
    openDayDetailSheet(ctx, today);
  });

  root.querySelectorAll('[data-cal-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.selectedDate = btn.dataset.calDay;
      renderHistoryView(root, ctx);
      openDayDetailSheet(ctx, btn.dataset.calDay);
    });
  });

  root.querySelectorAll('[data-open-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.selectedDate = btn.dataset.openDay;
      openDayDetailSheet(ctx, btn.dataset.openDay);
    });
  });

  root.querySelectorAll('[data-hist-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.filter = btn.dataset.histFilter;
      renderHistoryView(root, ctx);
    });
  });
}

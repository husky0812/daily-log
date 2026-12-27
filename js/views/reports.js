import { buildMonthlyReportWithDelta, buildWeeklyReportWithDelta } from '../analytics.js';
import {
  renderBarChart,
  renderBreakdownList,
  renderScoreTrendChart,
  renderSleepRangeChart,
  wireChartInteractions,
} from '../charts.js';
import { icons } from '../icons.js';
import {
  addDays,
  formatDuration,
  formatHours,
  getTaipeiParts,
  shiftMonth,
} from '../time.js';
import { esc, fmtCurrency } from '../ui-helpers.js';

function formatDelta(cur, prev, unit, { invertGood = false, prefix = '', isCurrency = false } = {}) {
  if (cur == null || prev == null) return '';
  const diff = cur - prev;
  if (Math.abs(diff) < 0.05) return `${prefix}與前期持平`;
  const sign = diff > 0 ? '+' : '−';
  const abs = Math.abs(diff);
  const valStr = isCurrency
    ? `NT$ ${Math.round(abs).toLocaleString('zh-TW')}`
    : `${Number.isInteger(Math.round(abs * 10) / 10) ? Math.round(abs) : abs.toFixed(1)}${unit}`;
  return `${prefix}${sign}${valStr}`;
}

export function renderReportsView(root, ctx) {
  const ui = ctx.ui.reports;
  const { current, previous } =
    ui.mode === 'week'
      ? buildWeeklyReportWithDelta(ctx.records, ui.weekAnchor)
      : buildMonthlyReportWithDelta(ctx.records, ui.year, ui.month);

  const prevLabel = ui.mode === 'week' ? '較上週 ' : '較上月 ';
  const curSleepHr =
    current.sleep.avgDurationMin != null ? current.sleep.avgDurationMin / 60 : null;
  const prevSleepHr =
    previous.sleep.avgDurationMin != null ? previous.sleep.avgDurationMin / 60 : null;

  const regText =
    current.sleep.regularityScore != null
      ? `${current.sleep.regularityScore} 分`
      : '—';
  const regSub =
    current.sleep.count >= 2
      ? `入睡 ±${current.sleep.bedStdMin}分 · 起床 ±${current.sleep.wakeStdMin}分`
      : '需至少 2 晚主睡眠';

  root.innerHTML = `
    <header class="page-header">
      <div>
        <p class="page-eyebrow">趨勢與規律分析</p>
        <h1 class="page-title">報表</h1>
      </div>
      <div class="header-badge">
        <span>忽略未填日</span>
      </div>
    </header>

    <div class="segmented" role="tablist" aria-label="報表週期">
      <button type="button" class="seg-btn ${ui.mode === 'week' ? 'is-active' : ''}" data-rep-mode="week">週報（週一～日）</button>
      <button type="button" class="seg-btn ${ui.mode === 'month' ? 'is-active' : ''}" data-rep-mode="month">月報</button>
    </div>

    <div class="period-nav">
      <button type="button" class="icon-btn" id="rep-prev" aria-label="上一期">${icons.chevronLeft()}</button>
      <div class="period-label tabular">${esc(current.meta.label)}</div>
      <button type="button" class="icon-btn" id="rep-next" aria-label="下一期">${icons.chevronRight()}</button>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">平均主睡眠（不含午睡）</div>
        <div class="kpi-val tabular">${current.sleep.avgDurationMin != null ? formatDuration(current.sleep.avgDurationMin, true) : '—'}</div>
        <div class="kpi-sub tabular">${current.sleep.count > 0 ? `已紀錄 ${current.sleep.count} 晚` : '尚無紀錄'}</div>
        ${curSleepHr != null && prevSleepHr != null ? `<div class="kpi-delta tabular">${formatDelta(curSleepHr, prevSleepHr, 'h', { prefix: prevLabel })}</div>` : ''}
      </div>

      <div class="kpi-card">
        <div class="kpi-label">睡眠作息規律度</div>
        <div class="kpi-val tabular">${regText}</div>
        <div class="kpi-sub tabular">${regSub}</div>
        ${current.sleep.regularityScore != null && previous.sleep.regularityScore != null ? `<div class="kpi-delta tabular">${formatDelta(current.sleep.regularityScore, previous.sleep.regularityScore, ' 分', { prefix: prevLabel })}</div>` : ''}
      </div>

      <div class="kpi-card">
        <div class="kpi-label">睡眠分數 / 精神狀況</div>
        <div class="kpi-val tabular">${current.sleep.avgQuality ?? '—'} <span style="font-size:14px;color:var(--text-muted);font-weight:500">/ ${current.energy.avgScore ?? '—'}</span></div>
        <div class="kpi-sub tabular">睡眠 ${current.sleep.count} 晚 · 精神 ${current.energy.loggedDays} 天</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">研究專注總時數</div>
        <div class="kpi-val tabular">${formatHours(current.focus.totalHours)} hr</div>
        <div class="kpi-sub tabular">${current.focus.avgOnLoggedDays != null ? `有紀錄日平均 ${formatHours(current.focus.avgOnLoggedDays)} hr（${current.focus.loggedDays} 天）` : '尚無紀錄'}</div>
        ${current.focus.totalHours > 0 && previous.focus.totalHours > 0 ? `<div class="kpi-delta tabular">${formatDelta(current.focus.totalHours, previous.focus.totalHours, 'h', { prefix: prevLabel })}</div>` : ''}
      </div>

      <div class="kpi-card">
        <div class="kpi-label">支出總金額</div>
        <div class="kpi-val tabular" style="font-size:19px">${fmtCurrency(current.expenses.total)}</div>
        <div class="kpi-sub tabular">${current.expenses.avgOnLoggedDays != null ? `有消費日均 ${fmtCurrency(current.expenses.avgOnLoggedDays)}` : '尚無紀錄'}</div>
        ${current.expenses.total > 0 && previous.expenses.total > 0 ? `<div class="kpi-delta tabular">${formatDelta(current.expenses.total, previous.expenses.total, '', { prefix: prevLabel, isCurrency: true })}</div>` : ''}
      </div>

      <div class="kpi-card">
        <div class="kpi-label">運動頻率</div>
        <div class="kpi-val tabular">${current.exercise.days} / ${current.totalDays} 天</div>
        <div class="kpi-sub tabular">${current.exercise.count} 次 · 共 ${current.exercise.totalMinutes} 分</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">午睡（獨立統計）</div>
        <div class="kpi-val tabular">${current.naps.count} 次</div>
        <div class="kpi-sub tabular">${current.naps.avgMinutes != null ? `平均 ${current.naps.avgMinutes} 分 · 共 ${current.naps.totalMinutes} 分` : '尚無午睡紀錄'}</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">主要任務完成率</div>
        <div class="kpi-val tabular">${current.tasks.rate != null ? `${current.tasks.rate}%` : '—'}</div>
        <div class="kpi-sub tabular">${current.tasks.filled > 0 ? `${current.tasks.done}/${current.tasks.filled} 項完成` : '尚無填寫任務'}</div>
      </div>
    </div>

    <section class="card">
      <div class="chart-card-head">
        <h2 class="chart-card-title">睡眠區間與規律</h2>
        <span class="chart-card-sub tabular">${current.sleep.bedMeanTime ? `均 ${current.sleep.bedMeanTime} – ${current.sleep.wakeMeanTime}` : ''}</span>
      </div>
      ${renderSleepRangeChart(current.daily)}
    </section>

    <section class="card">
      <div class="chart-card-head">
        <h2 class="chart-card-title">睡眠品質與精神趨勢</h2>
        <span class="chart-card-sub">1–100 分</span>
      </div>
      ${renderScoreTrendChart(current.daily)}
    </section>

    <section class="card">
      <div class="chart-card-head">
        <h2 class="chart-card-title">研究專注趨勢與標籤佔比</h2>
        <span class="chart-card-sub tabular">${formatHours(current.focus.totalHours)} hr</span>
      </div>
      ${renderBarChart(current.daily, {
        key: 'focusHours',
        unitLabel: '小時',
        formatValue: (v) => `${formatHours(v)} 小時`,
        emptyText: '此期間尚無研究專注紀錄',
        accent: '#f5f5f7',
      })}
      ${renderBreakdownList(current.focus.breakdown, 'hours')}
    </section>

    <section class="card">
      <div class="chart-card-head">
        <h2 class="chart-card-title">支出趨勢與分類佔比</h2>
        <span class="chart-card-sub tabular">${fmtCurrency(current.expenses.total)}</span>
      </div>
      ${renderBarChart(current.daily, {
        key: 'expenseTotal',
        unitLabel: 'NT$',
        formatValue: (v) => fmtCurrency(v),
        emptyText: '此期間尚無支出紀錄',
        accent: '#d4d4d8',
      })}
      ${renderBreakdownList(current.expenses.breakdown, 'currency')}
    </section>

    ${
      current.exercise.count > 0
        ? `<section class="card">
            <div class="chart-card-head">
              <h2 class="chart-card-title">運動紀錄分佈</h2>
              <span class="chart-card-sub tabular">${current.exercise.totalMinutes} 分</span>
            </div>
            ${renderBarChart(current.daily, {
              key: 'exerciseMinutes',
              unitLabel: '分鐘',
              formatValue: (v) => `${Math.round(v)} 分鐘`,
              emptyText: '此期間尚無運動紀錄',
              accent: '#a1a1aa',
            })}
            ${renderBreakdownList(current.exercise.breakdown, 'minutes')}
          </section>`
        : ''
    }
  `;

  wireChartInteractions(root);

  root.querySelectorAll('[data-rep-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.mode = btn.dataset.repMode;
      renderReportsView(root, ctx);
    });
  });

  root.querySelector('#rep-prev').addEventListener('click', () => {
    if (ui.mode === 'week') {
      ui.weekAnchor = addDays(ui.weekAnchor, -7);
    } else {
      const prev = shiftMonth(ui.year, ui.month, -1);
      ui.year = prev.year;
      ui.month = prev.month;
    }
    renderReportsView(root, ctx);
  });

  root.querySelector('#rep-next').addEventListener('click', () => {
    if (ui.mode === 'week') {
      ui.weekAnchor = addDays(ui.weekAnchor, 7);
    } else {
      const next = shiftMonth(ui.year, ui.month, 1);
      ui.year = next.year;
      ui.month = next.month;
    }
    renderReportsView(root, ctx);
  });

  // Also ensure initial state has valid Taipei year/month if needed
  if (!ui.year) {
    const p = getTaipeiParts();
    ui.year = p.year;
    ui.month = p.month;
  }
}

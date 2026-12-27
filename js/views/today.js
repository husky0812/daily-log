import { countRecords, normalizeTasksList, putRecord, withAuditFields } from '../db.js';
import { icons } from '../icons.js';
import {
  openEnergySheet,
  openExerciseSheet,
  openExpenseSheet,
  openFocusSheet,
  openNapSheet,
  openSleepSheet,
} from '../sheets.js';
import {
  addDays,
  diffDays,
  formatDuration,
  formatHours,
  formatShortDate,
  getTodayKey,
  getWeekdayLabel,
} from '../time.js';
import { esc, fmtCurrency, haptic, showToast } from '../ui-helpers.js';

function getEarliestRecordDate(records) {
  let earliest = null;
  const check = (d) => {
    if (d && (!earliest || d < earliest)) earliest = d;
  };
  records.sleep.forEach((r) => check(r.sleepDate));
  records.naps.forEach((r) => check(r.date));
  records.focus.forEach((r) => check(r.date));
  records.expenses.forEach((r) => check(r.date));
  records.exercises.forEach((r) => check(r.date));
  records.energy.forEach((r) => check(r.date));
  records.tasks.forEach((r) => check(r.date));
  return earliest;
}

function getBackupNotice(ctx) {
  const days = ctx.settings.backupReminderDays;
  if (!days || days <= 0) return null;
  if (countRecords(ctx.records) === 0) return null;
  const today = getTodayKey();
  if (!ctx.settings.lastBackupAt) {
    const earliest = getEarliestRecordDate(ctx.records);
    if (!earliest) return null;
    const age = diffDays(earliest, today);
    if (age >= days) {
      return `已紀錄 ${age} 天尚未建立 JSON 備份，建議匯出留存到 iCloud Drive。`;
    }
    return null;
  }
  const lastDate = ctx.settings.lastBackupAt.slice(0, 10);
  const gap = diffDays(lastDate, today);
  if (gap >= days) {
    return `距離上次備份已過 ${gap} 天，建議匯出 JSON 留存。`;
  }
  return null;
}

export function renderTodayView(root, ctx) {
  const today = getTodayKey();
  const yesterday = addDays(today, -1);

  // Main sleep logged this morning belongs to yesterday (sleepDate = wakeDate - 1)
  const lastNightSleep = ctx.records.sleep.find((r) => r.sleepDate === yesterday) || null;
  const todayNaps = ctx.records.naps
    .filter((r) => r.date === today)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const todayFocus = ctx.records.focus
    .filter((r) => r.date === today)
    .sort((a, b) => (b.loggedAt || '').localeCompare(a.loggedAt || ''));
  const todayExpenses = ctx.records.expenses
    .filter((r) => r.date === today)
    .sort((a, b) => (b.loggedAt || '').localeCompare(a.loggedAt || ''));
  const todayExercises = ctx.records.exercises
    .filter((r) => r.date === today)
    .sort((a, b) => (b.loggedAt || '').localeCompare(a.loggedAt || ''));
  const todayEnergy = ctx.records.energy
    .filter((r) => r.date === today)
    .sort((a, b) => (b.loggedAt || '').localeCompare(a.loggedAt || ''));
  const taskRow = ctx.records.tasks.find((r) => r.date === today) || null;
  const tasks = normalizeTasksList(taskRow?.items);

  const napTotalMin = todayNaps.reduce((a, b) => a + Number(b.durationMinutes || 0), 0);
  const focusTotalHr = Math.round(todayFocus.reduce((a, b) => a + Number(b.hours || 0), 0) * 100) / 100;
  const expTotal = todayExpenses.reduce((a, b) => a + Number(b.amount || 0), 0);
  const exTotalMin = todayExercises.reduce((a, b) => a + Number(b.minutes || 0), 0);
  const latestEnergy = todayEnergy[0] || null;
  const avgEnergy =
    todayEnergy.length > 0
      ? Math.round(todayEnergy.reduce((a, b) => a + Number(b.score || 0), 0) / todayEnergy.length)
      : null;

  const filledTasks = tasks.filter((t) => t.text.trim());
  const doneTasks = filledTasks.filter((t) => t.done);
  const backupNotice = getBackupNotice(ctx);

  // Activity stream (reverse chronological)
  const stream = [];
  todayFocus.forEach((r) =>
    stream.push({
      sort: r.loggedAt || '00:00',
      icon: icons.focus(),
      title: `研究專注 · ${r.tag}`,
      sub: r.loggedAt || '',
      val: `${formatHours(r.hours)} hr`,
      onClick: () => openFocusSheet(ctx, { existing: r }),
    })
  );
  todayExpenses.forEach((r) =>
    stream.push({
      sort: r.loggedAt || '00:00',
      icon: icons.wallet(),
      title: r.category,
      sub: `支出 · ${r.loggedAt || ''}`,
      val: fmtCurrency(r.amount),
      onClick: () => openExpenseSheet(ctx, { existing: r }),
    })
  );
  todayNaps.forEach((r) =>
    stream.push({
      sort: r.endTime || r.startTime || '00:00',
      icon: icons.nap(),
      title: '午睡',
      sub: `${r.startTime} → ${r.endTime}`,
      val: `${r.durationMinutes} 分`,
      onClick: () => openNapSheet(ctx, { existing: r }),
    })
  );
  todayEnergy.forEach((r) =>
    stream.push({
      sort: r.loggedAt || '00:00',
      icon: icons.bolt(),
      title: '精神狀況',
      sub: r.loggedAt || '',
      val: `${r.score} 分`,
      onClick: () => openEnergySheet(ctx, { existing: r }),
    })
  );
  todayExercises.forEach((r) =>
    stream.push({
      sort: r.loggedAt || '00:00',
      icon: icons.activity(),
      title: `運動 · ${r.type}`,
      sub: r.loggedAt || '',
      val: `${r.minutes} 分`,
      onClick: () => openExerciseSheet(ctx, { existing: r }),
    })
  );
  stream.sort((a, b) => b.sort.localeCompare(a.sort));

  root.innerHTML = `
    <header class="page-header">
      <div>
        <p class="page-eyebrow tabular">${today.replaceAll('-', '/')} · ${getWeekdayLabel(today)}</p>
        <h1 class="page-title">作息日誌</h1>
      </div>
      <div class="header-badge" title="所有資料僅存於手機本機">
        ${icons.shield()}
        <span>本機儲存</span>
      </div>
    </header>

    ${
      backupNotice
        ? `<div class="notice-banner">
            <span>${esc(backupNotice)}</span>
            <button type="button" class="notice-banner-action" id="today-go-backup">去備份</button>
          </div>`
        : ''
    }

    <div class="quick-row" aria-label="快速新增">
      <button type="button" class="quick-pill" data-quick="sleep">${icons.moon()}<span>記睡眠</span></button>
      <button type="button" class="quick-pill" data-quick="focus">${icons.focus()}<span>記專注</span></button>
      <button type="button" class="quick-pill" data-quick="expense">${icons.wallet()}<span>記帳</span></button>
      <button type="button" class="quick-pill" data-quick="nap">${icons.nap()}<span>記午睡</span></button>
    </div>

    <button type="button" class="card card--tap card--sleep-hero" id="card-sleep">
      <div class="card-top">
        <span class="card-label">${icons.moon()}昨夜睡眠（歸屬 ${formatShortDate(yesterday)}）</span>
        <span class="card-action-hint">${lastNightSleep ? '編輯' : '點按記錄'}${icons.chevronRight()}</span>
      </div>
      ${
        lastNightSleep
          ? `<div class="sleep-hero-metrics">
              <div class="card-value-xl tabular">${formatDuration(lastNightSleep.durationMinutes)}</div>
              <div class="sleep-score-pill tabular">${lastNightSleep.quality ?? '—'}<span>/100</span></div>
            </div>
            <div class="sleep-time-strip tabular">
              <span>入睡 ${formatShortDate(lastNightSleep.bedDate)} ${lastNightSleep.bedTime}</span>
              <span>起床 ${formatShortDate(lastNightSleep.wakeDate)} ${lastNightSleep.wakeTime}</span>
            </div>`
          : `<div class="card-value-empty">還沒記錄今天起床的睡眠時間與手環分數</div>`
      }
    </button>

    <div class="card-grid-2">
      <button type="button" class="card card--tap" id="card-focus">
        <div class="card-top">
          <span class="card-label">${icons.focus()}研究專注</span>
          <span class="card-action-hint">+</span>
        </div>
        <div class="card-value-lg tabular">${focusTotalHr > 0 ? `${formatHours(focusTotalHr)} hr` : '0 hr'}</div>
        <div class="card-meta tabular">${todayFocus.length > 0 ? `${todayFocus.length} 段紀錄` : '半小時一格累加'}</div>
      </button>

      <button type="button" class="card card--tap" id="card-expense">
        <div class="card-top">
          <span class="card-label">${icons.wallet()}今日支出</span>
          <span class="card-action-hint">+</span>
        </div>
        <div class="card-value-lg tabular">${fmtCurrency(expTotal)}</div>
        <div class="card-meta tabular">${todayExpenses.length > 0 ? `${todayExpenses.length} 筆支出` : '點按快速記帳'}</div>
      </button>
    </div>

    <div class="card-grid-2">
      <button type="button" class="card card--tap" id="card-energy">
        <div class="card-top">
          <span class="card-label">${icons.bolt()}精神狀況</span>
          <span class="card-action-hint">+</span>
        </div>
        <div class="card-value-lg tabular">${latestEnergy ? `${latestEnergy.score} 分` : '—'}</div>
        <div class="card-meta tabular">${todayEnergy.length > 1 ? `今日平均 ${avgEnergy} 分` : latestEnergy ? `最近 ${latestEnergy.loggedAt}` : '1–100 快速評分'}</div>
      </button>

      <button type="button" class="card card--tap" id="card-nap">
        <div class="card-top">
          <span class="card-label">${icons.nap()}今日午睡</span>
          <span class="card-action-hint">+</span>
        </div>
        <div class="card-value-lg tabular">${napTotalMin > 0 ? `${napTotalMin} 分` : '—'}</div>
        <div class="card-meta tabular">${todayNaps.length > 0 ? `${todayNaps.length} 次（獨立統計）` : '不計入主睡眠'}</div>
      </button>
    </div>

    <section class="card" aria-label="今日三項主要任務">
      <div class="card-top">
        <span class="card-label">${icons.checkSquare()}今日三項主要任務</span>
        <span class="card-action-hint tabular">${filledTasks.length > 0 ? `${doneTasks.length}/${filledTasks.length} 完成` : '0/3'}</span>
      </div>
      <div class="tasks-list">
        ${tasks
          .map(
            (t, idx) => `
          <div class="task-item">
            <button type="button" class="task-check ${t.done ? 'is-done' : ''}" data-task-toggle="${idx}" ${t.text.trim() ? '' : 'disabled'} aria-label="切換任務 ${idx + 1} 完成狀態">
              ${icons.check()}
            </button>
            <input type="text" class="task-input ${t.done ? 'is-done' : ''}" data-task-input="${idx}" value="${esc(t.text)}" placeholder="主要任務 ${idx + 1}" maxlength="80" aria-label="主要任務 ${idx + 1}"/>
          </div>
        `
          )
          .join('')}
      </div>
    </section>

    <button type="button" class="compact-row-card" id="card-exercise">
      <div class="compact-row-left">
        ${icons.activity()}
        <div>
          <div class="compact-row-title">運動</div>
          <div class="compact-row-sub">${todayExercises.length > 0 ? esc(todayExercises.map((e) => `${e.type} ${e.minutes}分`).join(' · ')) : '選填項目，點按記錄類型與分鐘數'}</div>
        </div>
      </div>
      <span class="compact-row-right tabular">${exTotalMin > 0 ? `${exTotalMin} 分` : '+ 新增'}${icons.chevronRight()}</span>
    </button>

    <div class="section-head">
      <h2 class="section-title">今日紀錄明細</h2>
      <span class="section-sub tabular">${stream.length} 筆</span>
    </div>
    ${
      stream.length > 0
        ? `<div class="activity-list">
            ${stream
              .map(
                (item, idx) => `
              <button type="button" class="activity-row" data-stream-idx="${idx}">
                <div class="activity-left">
                  <span class="activity-ico">${item.icon}</span>
                  <div style="min-width:0">
                    <div class="activity-title">${esc(item.title)}</div>
                    ${item.sub ? `<div class="activity-sub tabular">${esc(item.sub)}</div>` : ''}
                  </div>
                </div>
                <span class="activity-val tabular">${esc(item.val)}</span>
              </button>
            `
              )
              .join('')}
          </div>`
        : `<div class="card empty-state">今天還沒有分段紀錄，做完一件事就點上方按鈕記下來。</div>`
    }
  `;

  // Quick action triggers
  root.querySelector('[data-quick="sleep"]')?.addEventListener('click', () => {
    haptic();
    openSleepSheet(ctx, { wakeDate: today, existing: lastNightSleep });
  });
  root.querySelector('[data-quick="focus"]')?.addEventListener('click', () => {
    haptic();
    openFocusSheet(ctx, { date: today });
  });
  root.querySelector('[data-quick="expense"]')?.addEventListener('click', () => {
    haptic();
    openExpenseSheet(ctx, { date: today });
  });
  root.querySelector('[data-quick="nap"]')?.addEventListener('click', () => {
    haptic();
    openNapSheet(ctx, { date: today });
  });

  root.querySelector('#card-sleep')?.addEventListener('click', () =>
    openSleepSheet(ctx, { wakeDate: today, existing: lastNightSleep })
  );
  root.querySelector('#card-focus')?.addEventListener('click', () => openFocusSheet(ctx, { date: today }));
  root.querySelector('#card-expense')?.addEventListener('click', () => openExpenseSheet(ctx, { date: today }));
  root.querySelector('#card-energy')?.addEventListener('click', () => openEnergySheet(ctx, { date: today }));
  root.querySelector('#card-nap')?.addEventListener('click', () => openNapSheet(ctx, { date: today }));
  root.querySelector('#card-exercise')?.addEventListener('click', () => openExerciseSheet(ctx, { date: today }));

  root.querySelector('#today-go-backup')?.addEventListener('click', () => ctx.navigate('settings'));

  // Activity rows
  root.querySelectorAll('[data-stream-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.streamIdx);
      stream[idx]?.onClick?.();
    });
  });

  // Inline tasks persistence
  const persistTasks = async (nextItems, quiet = true) => {
    const rec = withAuditFields({ date: today, items: nextItems }, taskRow);
    await putRecord('tasks', rec);
    // Keep memory state in sync immediately without breaking focus while typing
    const existingIdx = ctx.records.tasks.findIndex((t) => t.date === today);
    if (existingIdx >= 0) ctx.records.tasks[existingIdx] = rec;
    else ctx.records.tasks.push(rec);
    if (!quiet) showToast('已更新任務狀態');
  };

  const taskState = tasks.map((t) => ({ ...t }));
  const inputs = root.querySelectorAll('[data-task-input]');
  const toggles = root.querySelectorAll('[data-task-toggle]');

  const updateTaskCounter = () => {
    const f = taskState.filter((t) => t.text.trim());
    const d = f.filter((t) => t.done);
    const hint = root.querySelector('section[aria-label="今日三項主要任務"] .card-action-hint');
    if (hint) hint.textContent = f.length > 0 ? `${d.length}/${f.length} 完成` : '0/3';
  };

  inputs.forEach((input) => {
    const idx = Number(input.dataset.taskInput);
    input.addEventListener('input', () => {
      taskState[idx].text = input.value;
      const toggle = root.querySelector(`[data-task-toggle="${idx}"]`);
      const hasText = input.value.trim().length > 0;
      if (toggle) toggle.disabled = !hasText;
      if (!hasText && taskState[idx].done) {
        taskState[idx].done = false;
        toggle?.classList.remove('is-done');
        input.classList.remove('is-done');
      }
      updateTaskCounter();
    });
    input.addEventListener('blur', async () => {
      taskState[idx].text = input.value.trim();
      await persistTasks(taskState.map((t) => ({ ...t })));
      updateTaskCounter();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
    });
  });

  toggles.forEach((btn) => {
    const idx = Number(btn.dataset.taskToggle);
    btn.addEventListener('click', async () => {
      const input = root.querySelector(`[data-task-input="${idx}"]`);
      if (!taskState[idx].text.trim()) return;
      taskState[idx].done = !taskState[idx].done;
      btn.classList.toggle('is-done', taskState[idx].done);
      input?.classList.toggle('is-done', taskState[idx].done);
      haptic(10);
      updateTaskCounter();
      await persistTasks(taskState.map((t) => ({ ...t })), true);
    });
  });
}

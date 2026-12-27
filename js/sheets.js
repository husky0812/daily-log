import {
  QUICK_EXERCISE_MINUTES,
  QUICK_FOCUS_HOURS,
  QUICK_SCORE_PRESETS,
} from './constants.js';
import {
  deleteRecord,
  generateId,
  normalizeTasksList,
  putRecord,
  restoreBackupPayload,
  updateLastUsed,
  withAuditFields,
} from './db.js';
import { icons } from './icons.js';
import {
  addDays,
  computeMainSleep,
  computeNap,
  formatDuration,
  formatFullDate,
  formatHours,
  formatShortDate,
  getNowTimeStr,
  getRecentTimeRange,
  getTodayKey,
  isValidDateKey,
  sleepDateToWakeDate,
} from './time.js';
import {
  closeSheet,
  confirmDialog,
  esc,
  fmtCurrency,
  haptic,
  openSheet,
  showToast,
} from './ui-helpers.js';

function clampScore(v, fallback = 80) {
  const n = Math.round(Number(v));
  if (Number.isNaN(n)) return fallback;
  return Math.max(1, Math.min(100, n));
}

function makeChips(options, activeValue, dataAttr, formatter = (v) => String(v)) {
  return options
    .map(
      (opt) =>
        `<button type="button" class="chip ${String(opt) === String(activeValue) ? 'is-active' : ''}" ${dataAttr}="${esc(opt)}">${esc(formatter(opt))}</button>`
    )
    .join('');
}

/**
 * 1. Main Sleep Quick Sheet (Cross-midnight safe; Sleep Date = Wake Date - 1 day)
 */
export function openSleepSheet(ctx, { wakeDate, existing = null, prefill = {} } = {}) {
  const initialWakeDate =
    existing?.wakeDate ||
    wakeDate ||
    getTodayKey();
  const initialBed = prefill.bedTime || existing?.bedTime || ctx.settings.lastUsed.sleepBedTime || '00:30';
  const initialWake = prefill.wakeTime || existing?.wakeTime || ctx.settings.lastUsed.sleepWakeTime || '08:00';
  const initialQuality =
    prefill.quality != null
      ? clampScore(prefill.quality, 80)
      : existing?.quality != null
        ? clampScore(existing.quality, 80)
        : 80;

  let currentWakeDate = initialWakeDate;
  let currentBed = initialBed;
  let currentWake = initialWake;
  let currentQuality = initialQuality;

  openSheet({
    title: existing ? '編輯主睡眠' : '記錄主睡眠',
    subtitle: '跨午夜自動計算｜歸屬日期為起床前一天',
    bodyHtml: `
      <div class="field">
        <label class="field-label" for="sleep-wake-date">起床日期（台灣時區）</label>
        <input id="sleep-wake-date" class="field-input tabular" type="date" value="${esc(currentWakeDate)}"/>
      </div>
      <div class="field-row-2">
        <div>
          <label class="field-label" for="sleep-bed-time">入睡時間</label>
          <input id="sleep-bed-time" class="field-input tabular" type="time" value="${esc(currentBed)}"/>
        </div>
        <div>
          <label class="field-label" for="sleep-wake-time">起床時間</label>
          <input id="sleep-wake-time" class="field-input tabular" type="time" value="${esc(currentWake)}"/>
        </div>
      </div>
      <div class="calc-preview" id="sleep-calc-preview"></div>
      <div class="field">
        <div class="field-label">
          <span>睡眠品質分數（小米手環 1–100）</span>
        </div>
        <div class="score-display-row">
          <div class="score-big tabular" id="sleep-q-display">${currentQuality}<span>分</span></div>
          <input id="sleep-q-num" class="score-num-input tabular" type="number" inputmode="numeric" min="1" max="100" value="${currentQuality}"/>
        </div>
        <input id="sleep-q-slider" class="range-slider" type="range" min="1" max="100" value="${currentQuality}"/>
        <div class="chip-grid" id="sleep-q-presets">${makeChips(QUICK_SCORE_PRESETS, currentQuality, 'data-q-preset')}</div>
      </div>
    `,
    footerHtml: `
      <div class="sheet-actions">
        ${existing ? `<button type="button" class="btn btn--danger" id="sleep-delete-btn" style="flex:0 0 88px">刪除</button>` : ''}
        <button type="button" class="btn btn--primary" id="sleep-save-btn">儲存睡眠紀錄</button>
      </div>
    `,
    onMount: (panel) => {
      const wakeDateEl = panel.querySelector('#sleep-wake-date');
      const bedEl = panel.querySelector('#sleep-bed-time');
      const wakeEl = panel.querySelector('#sleep-wake-time');
      const previewEl = panel.querySelector('#sleep-calc-preview');
      const qDisplay = panel.querySelector('#sleep-q-display');
      const qNum = panel.querySelector('#sleep-q-num');
      const qSlider = panel.querySelector('#sleep-q-slider');
      const saveBtn = panel.querySelector('#sleep-save-btn');

      const updatePreview = () => {
        currentWakeDate = wakeDateEl.value;
        currentBed = bedEl.value;
        currentWake = wakeEl.value;
        const calc = computeMainSleep(currentWakeDate, currentBed, currentWake);
        if (!calc) {
          previewEl.classList.add('is-warn');
          previewEl.innerHTML = '請輸入有效的日期與時間。';
          saveBtn.disabled = true;
          return;
        }
        const warnLong = calc.durationMinutes > 16 * 60;
        const warnShort = calc.durationMinutes < 60;
        previewEl.classList.toggle('is-warn', calc.durationMinutes <= 0);
        saveBtn.disabled = calc.durationMinutes <= 0;
        previewEl.innerHTML = `
          <div>入睡 <strong>${formatShortDate(calc.bedDate)} ${calc.bedTime}</strong> → 起床 <strong>${formatShortDate(calc.wakeDate)} ${calc.wakeTime}</strong></div>
          <div>總長 <strong>${formatDuration(calc.durationMinutes)}</strong> · 歸屬日期 <strong>${formatShortDate(calc.sleepDate)}</strong>${calc.crossesMidnight ? '（跨午夜）' : ''}${warnLong ? ' · 時長偏長請確認' : warnShort ? ' · 時長偏短，若是午睡請改記午睡' : ''}</div>
        `;
      };

      const setQuality = (val) => {
        currentQuality = clampScore(val, currentQuality);
        qDisplay.innerHTML = `${currentQuality}<span>分</span>`;
        qNum.value = String(currentQuality);
        qSlider.value = String(currentQuality);
        panel.querySelectorAll('[data-q-preset]').forEach((btn) => {
          btn.classList.toggle('is-active', Number(btn.dataset.qPreset) === currentQuality);
        });
      };

      wakeDateEl.addEventListener('change', updatePreview);
      bedEl.addEventListener('input', updatePreview);
      wakeEl.addEventListener('input', updatePreview);
      qSlider.addEventListener('input', (e) => setQuality(e.target.value));
      qNum.addEventListener('input', (e) => {
        if (e.target.value !== '') setQuality(e.target.value);
      });
      panel.querySelectorAll('[data-q-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic();
          setQuality(btn.dataset.qPreset);
        });
      });

      updatePreview();

      const delBtn = panel.querySelector('#sleep-delete-btn');
      if (delBtn && existing) {
        delBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: '刪除睡眠紀錄',
            message: `確定刪除 ${formatShortDate(existing.sleepDate)} 的主睡眠紀錄？`,
            confirmLabel: '刪除',
            destructive: true,
          });
          if (!ok) return;
          await deleteRecord('sleep', existing.sleepDate);
          await ctx.refresh();
          showToast('已刪除主睡眠紀錄');
        });
      }

      saveBtn.addEventListener('click', async () => {
        const calc = computeMainSleep(currentWakeDate, currentBed, currentWake);
        if (!calc || calc.durationMinutes <= 0) return;

        // If user edited wakeDate to a different sleepDate key, remove old key cleanly
        if (existing && existing.sleepDate !== calc.sleepDate) {
          await deleteRecord('sleep', existing.sleepDate);
        }

        const record = withAuditFields(
          {
            ...calc,
            quality: currentQuality,
          },
          existing,
          prefill.source || 'manual'
        );
        await putRecord('sleep', record);
        await updateLastUsed({
          sleepBedTime: currentBed,
          sleepWakeTime: currentWake,
        });
        haptic(12);
        closeSheet();
        await ctx.refresh();
        showToast(`已儲存 ${formatShortDate(calc.sleepDate)} 睡眠（${formatDuration(calc.durationMinutes, true)}）`);
      });
    },
  });
}

/**
 * 2. Nap Quick Sheet (Start + End time, separate from main sleep)
 */
export function openNapSheet(ctx, { date, existing = null } = {}) {
  const recent = getRecentTimeRange(30);
  const initialDate = existing?.date || date || recent.dateKey;
  const initialStart = existing?.startTime || recent.startTime;
  const initialEnd = existing?.endTime || recent.endTime;

  openSheet({
    title: existing ? '編輯午睡' : '記錄午睡',
    subtitle: '午睡獨立統計，不計入主睡眠平均',
    bodyHtml: `
      <div class="field">
        <label class="field-label" for="nap-date">日期</label>
        <input id="nap-date" class="field-input tabular" type="date" value="${esc(initialDate)}"/>
      </div>
      <div class="field-row-2">
        <div>
          <label class="field-label" for="nap-start">開始時間</label>
          <input id="nap-start" class="field-input tabular" type="time" value="${esc(initialStart)}"/>
        </div>
        <div>
          <label class="field-label" for="nap-end">結束時間</label>
          <input id="nap-end" class="field-input tabular" type="time" value="${esc(initialEnd)}"/>
        </div>
      </div>
      <div class="calc-preview" id="nap-preview"></div>
      <div class="field">
        <div class="field-label"><span>快速設定結束時間（以開始時間推算）</span></div>
        <div class="chip-grid">
          ${[15, 20, 30, 45, 60, 90]
            .map((m) => `<button type="button" class="chip" data-nap-add="${m}">+${m} 分</button>`)
            .join('')}
        </div>
      </div>
    `,
    footerHtml: `
      <div class="sheet-actions">
        ${existing ? `<button type="button" class="btn btn--danger" id="nap-del-btn" style="flex:0 0 88px">刪除</button>` : ''}
        <button type="button" class="btn btn--primary" id="nap-save-btn">儲存午睡</button>
      </div>
    `,
    onMount: (panel) => {
      const dateEl = panel.querySelector('#nap-date');
      const startEl = panel.querySelector('#nap-start');
      const endEl = panel.querySelector('#nap-end');
      const previewEl = panel.querySelector('#nap-preview');
      const saveBtn = panel.querySelector('#nap-save-btn');

      const update = () => {
        const calc = computeNap(dateEl.value, startEl.value, endEl.value);
        if (!calc || calc.durationMinutes <= 0) {
          previewEl.classList.add('is-warn');
          previewEl.textContent = '請確認開始與結束時間。';
          saveBtn.disabled = true;
          return;
        }
        previewEl.classList.toggle('is-warn', calc.durationMinutes > 240);
        saveBtn.disabled = false;
        previewEl.innerHTML = `午睡時長：<strong>${formatDuration(calc.durationMinutes)}</strong>（${calc.startTime} → ${calc.endTime}）`;
      };

      panel.querySelectorAll('[data-nap-add]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic();
          const mins = Number(btn.dataset.napAdd);
          const [h, m] = startEl.value.split(':').map(Number);
          if (Number.isNaN(h)) return;
          const total = (h * 60 + m + mins) % 1440;
          endEl.value = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
          update();
        });
      });

      dateEl.addEventListener('change', update);
      startEl.addEventListener('input', update);
      endEl.addEventListener('input', update);
      update();

      const delBtn = panel.querySelector('#nap-del-btn');
      if (delBtn && existing) {
        delBtn.addEventListener('click', async () => {
          await deleteRecord('naps', existing.id);
          closeSheet();
          await ctx.refresh();
          showToast('已刪除午睡紀錄');
        });
      }

      saveBtn.addEventListener('click', async () => {
        const calc = computeNap(dateEl.value, startEl.value, endEl.value);
        if (!calc || calc.durationMinutes <= 0) return;
        const record = withAuditFields(
          {
            id: existing?.id || generateId('nap'),
            ...calc,
          },
          existing
        );
        await putRecord('naps', record);
        haptic(12);
        closeSheet();
        await ctx.refresh();
        showToast(`已記錄午睡 ${formatDuration(calc.durationMinutes)}`);
      });
    },
  });
}

/**
 * 3. Research Focus Quick Sheet (0.5h grid + customizable tags)
 */
export function openFocusSheet(ctx, { date, existing = null, prefill = {} } = {}) {
  const tags = ctx.settings.focusTags;
  let currentDate = existing?.date || date || getTodayKey();
  let currentTag =
    prefill.tag && tags.includes(prefill.tag)
      ? prefill.tag
      : existing?.tag || (tags.includes(ctx.settings.lastUsed.focusTag) ? ctx.settings.lastUsed.focusTag : tags[0]);
  let currentHours =
    prefill.hours != null
      ? Math.max(0.5, Math.round(Number(prefill.hours) * 2) / 2)
      : existing?.hours ?? ctx.settings.lastUsed.focusHours ?? 1;

  openSheet({
    title: existing ? '編輯研究專注' : '記錄研究專注',
    subtitle: '以 0.5 小時為單位，完成一段就記一筆',
    bodyHtml: `
      <div class="field">
        <label class="field-label" for="focus-date">日期</label>
        <input id="focus-date" class="field-input tabular" type="date" value="${esc(currentDate)}"/>
      </div>
      <div class="field">
        <div class="field-label"><span>標籤</span></div>
        <div class="chip-grid" id="focus-tags">
          ${makeChips(
            tags.includes(currentTag) ? tags : [currentTag, ...tags],
            currentTag,
            'data-focus-tag'
          )}
        </div>
      </div>
      <div class="field">
        <div class="field-label"><span>專注時數</span></div>
        <div class="stepper">
          <button type="button" class="stepper-btn" id="focus-minus" aria-label="減少 0.5 小時">${icons.minus()}</button>
          <div class="stepper-val tabular" id="focus-val">${formatHours(currentHours)}<span>小時</span></div>
          <button type="button" class="stepper-btn" id="focus-plus" aria-label="增加 0.5 小時">${icons.plus()}</button>
        </div>
        <div class="chip-grid" id="focus-presets">
          ${makeChips(QUICK_FOCUS_HOURS, currentHours, 'data-focus-hr', (v) => `${v}h`)}
        </div>
      </div>
    `,
    footerHtml: `
      <div class="sheet-actions">
        ${existing ? `<button type="button" class="btn btn--danger" id="focus-del-btn" style="flex:0 0 88px">刪除</button>` : ''}
        <button type="button" class="btn btn--primary" id="focus-save-btn">儲存專注紀錄</button>
      </div>
    `,
    onMount: (panel) => {
      const valEl = panel.querySelector('#focus-val');
      const dateEl = panel.querySelector('#focus-date');

      const setHours = (h) => {
        currentHours = Math.max(0.5, Math.min(24, Math.round(Number(h) * 2) / 2));
        valEl.innerHTML = `${formatHours(currentHours)}<span>小時</span>`;
        panel.querySelectorAll('[data-focus-hr]').forEach((btn) => {
          btn.classList.toggle('is-active', Number(btn.dataset.focusHr) === currentHours);
        });
      };

      panel.querySelectorAll('[data-focus-tag]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic();
          currentTag = btn.dataset.focusTag;
          panel.querySelectorAll('[data-focus-tag]').forEach((b) =>
            b.classList.toggle('is-active', b.dataset.focusTag === currentTag)
          );
        });
      });

      panel.querySelector('#focus-minus').addEventListener('click', () => {
        haptic();
        setHours(currentHours - 0.5);
      });
      panel.querySelector('#focus-plus').addEventListener('click', () => {
        haptic();
        setHours(currentHours + 0.5);
      });
      panel.querySelectorAll('[data-focus-hr]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic();
          setHours(btn.dataset.focusHr);
        });
      });

      const delBtn = panel.querySelector('#focus-del-btn');
      if (delBtn && existing) {
        delBtn.addEventListener('click', async () => {
          await deleteRecord('focus', existing.id);
          closeSheet();
          await ctx.refresh();
          showToast('已刪除專注紀錄');
        });
      }

      panel.querySelector('#focus-save-btn').addEventListener('click', async () => {
        if (!isValidDateKey(dateEl.value)) return;
        const record = withAuditFields(
          {
            id: existing?.id || generateId('foc'),
            date: dateEl.value,
            loggedAt: existing?.loggedAt || getNowTimeStr(),
            tag: currentTag,
            hours: currentHours,
          },
          existing,
          prefill.source || 'manual'
        );
        await putRecord('focus', record);
        await updateLastUsed({ focusTag: currentTag, focusHours: currentHours });
        haptic(12);
        closeSheet();
        await ctx.refresh();
        showToast(`已記錄 ${currentTag} ${formatHours(currentHours)} 小時`);
      });
    },
  });
}

/**
 * 4. Expense Quick Sheet (TWD integer, category + amount, custom thumb numeric keypad!)
 */
export function openExpenseSheet(ctx, { date, existing = null, prefill = {} } = {}) {
  const categories = ctx.settings.expenseCategories;
  let currentDate = existing?.date || date || getTodayKey();
  let currentCat =
    prefill.category && categories.includes(prefill.category)
      ? prefill.category
      : existing?.category ||
        (categories.includes(ctx.settings.lastUsed.expenseCategory)
          ? ctx.settings.lastUsed.expenseCategory
          : categories[0]);
  let amountStr =
    prefill.amount != null
      ? String(Math.max(0, Math.round(Number(prefill.amount))))
      : existing?.amount != null
        ? String(existing.amount)
        : '';

  const catList = categories.includes(currentCat) ? categories : [currentCat, ...categories];

  openSheet({
    title: existing ? '編輯支出' : '快速記帳',
    subtitle: '新台幣整數｜點選分類與金額立即儲存',
    tall: true,
    bodyHtml: `
      <div class="amount-display">
        <span class="amount-currency">NT$</span>
        <span class="amount-value tabular" id="exp-amount-display">${amountStr ? Number(amountStr).toLocaleString('zh-TW') : '0'}</span>
      </div>
      <div class="field">
        <div class="chip-grid--3" id="exp-cats">
          ${makeChips(catList, currentCat, 'data-exp-cat')}
        </div>
      </div>
      <div class="keypad-grid" id="exp-keypad" aria-label="金額數字鍵盤">
        ${['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0']
          .map((k) => `<button type="button" class="keypad-key tabular" data-key="${k}">${k}</button>`)
          .join('')}
        <button type="button" class="keypad-key keypad-key--muted" data-key="back" aria-label="倒退">${icons.backspace()}</button>
      </div>
      <div class="field" style="margin-top:12px;margin-bottom:0">
        <label class="field-label" for="exp-date">日期</label>
        <input id="exp-date" class="field-input tabular" type="date" value="${esc(currentDate)}"/>
      </div>
    `,
    footerHtml: `
      <div class="sheet-actions">
        ${existing ? `<button type="button" class="btn btn--danger" id="exp-del-btn" style="flex:0 0 88px">刪除</button>` : ''}
        <button type="button" class="btn btn--primary" id="exp-save-btn">儲存支出</button>
      </div>
    `,
    onMount: (panel) => {
      const displayEl = panel.querySelector('#exp-amount-display');
      const saveBtn = panel.querySelector('#exp-save-btn');
      const dateEl = panel.querySelector('#exp-date');

      const renderAmt = () => {
        const val = amountStr ? Number(amountStr) : 0;
        displayEl.textContent = val.toLocaleString('zh-TW');
        saveBtn.disabled = val <= 0;
      };

      const pushDigit = (key) => {
        if (key === 'back') {
          amountStr = amountStr.slice(0, -1);
        } else if (key === 'clear') {
          amountStr = '';
        } else {
          if (amountStr.length >= 7) return;
          if (amountStr === '' && (key === '0' || key === '00')) return;
          amountStr = (amountStr + key).slice(0, 7);
        }
        renderAmt();
      };

      panel.querySelectorAll('[data-exp-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic();
          currentCat = btn.dataset.expCat;
          panel.querySelectorAll('[data-exp-cat]').forEach((b) =>
            b.classList.toggle('is-active', b.dataset.expCat === currentCat)
          );
        });
      });

      panel.querySelectorAll('[data-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic(6);
          pushDigit(btn.dataset.key);
        });
      });

      // Allow desktop keyboard typing seamlessly
      const onKey = (e) => {
        if (document.activeElement === dateEl) return;
        if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          pushDigit(e.key);
        } else if (e.key === 'Backspace') {
          e.preventDefault();
          pushDigit('back');
        }
      };
      document.addEventListener('keydown', onKey);

      renderAmt();

      const delBtn = panel.querySelector('#exp-del-btn');
      if (delBtn && existing) {
        delBtn.addEventListener('click', async () => {
          await deleteRecord('expenses', existing.id);
          document.removeEventListener('keydown', onKey);
          closeSheet();
          await ctx.refresh();
          showToast('已刪除支出紀錄');
        });
      }

      saveBtn.addEventListener('click', async () => {
        const amount = Math.round(Number(amountStr));
        if (amount <= 0 || !isValidDateKey(dateEl.value)) return;
        const record = withAuditFields(
          {
            id: existing?.id || generateId('exp'),
            date: dateEl.value,
            loggedAt: existing?.loggedAt || getNowTimeStr(),
            category: currentCat,
            amount,
          },
          existing,
          prefill.source || 'manual'
        );
        await putRecord('expenses', record);
        await updateLastUsed({ expenseCategory: currentCat });
        document.removeEventListener('keydown', onKey);
        haptic(12);
        closeSheet();
        await ctx.refresh();
        showToast(`已記帳 ${currentCat} ${fmtCurrency(amount)}`);
      });

      // Cleanup key listener when sheet closes via backdrop/Esc
      const obs = new MutationObserver(() => {
        if (!document.body.contains(panel)) {
          document.removeEventListener('keydown', onKey);
          obs.disconnect();
        }
      });
      obs.observe(document.getElementById('sheet-root'), { childList: true });
    },
  });
}

/**
 * 5. Mental Energy Sheet (1-100, supports multiple check-ins per day)
 */
export function openEnergySheet(ctx, { date, existing = null, prefill = {} } = {}) {
  const initialDate = existing?.date || date || getTodayKey();
  let currentScore =
    prefill.score != null
      ? clampScore(prefill.score, 75)
      : existing?.score != null
        ? clampScore(existing.score, 75)
        : 75;

  openSheet({
    title: existing ? '編輯精神狀況' : '記錄精神狀況',
    subtitle: '1–100 分，可一天多次紀錄（報表自動取當日平均）',
    bodyHtml: `
      <div class="field">
        <label class="field-label" for="en-date">日期</label>
        <input id="en-date" class="field-input tabular" type="date" value="${esc(initialDate)}"/>
      </div>
      <div class="field">
        <div class="field-label"><span>目前精神／專注感</span></div>
        <div class="score-display-row">
          <div class="score-big tabular" id="en-display">${currentScore}<span>分</span></div>
          <input id="en-num" class="score-num-input tabular" type="number" inputmode="numeric" min="1" max="100" value="${currentScore}"/>
        </div>
        <input id="en-slider" class="range-slider" type="range" min="1" max="100" value="${currentScore}"/>
        <div class="chip-grid" id="en-presets">${makeChips(QUICK_SCORE_PRESETS, currentScore, 'data-en-preset')}</div>
      </div>
    `,
    footerHtml: `
      <div class="sheet-actions">
        ${existing ? `<button type="button" class="btn btn--danger" id="en-del-btn" style="flex:0 0 88px">刪除</button>` : ''}
        <button type="button" class="btn btn--primary" id="en-save-btn">儲存精神分數</button>
      </div>
    `,
    onMount: (panel) => {
      const dateEl = panel.querySelector('#en-date');
      const dispEl = panel.querySelector('#en-display');
      const numEl = panel.querySelector('#en-num');
      const sliderEl = panel.querySelector('#en-slider');

      const setScore = (val) => {
        currentScore = clampScore(val, currentScore);
        dispEl.innerHTML = `${currentScore}<span>分</span>`;
        numEl.value = String(currentScore);
        sliderEl.value = String(currentScore);
        panel.querySelectorAll('[data-en-preset]').forEach((b) => {
          b.classList.toggle('is-active', Number(b.dataset.enPreset) === currentScore);
        });
      };

      sliderEl.addEventListener('input', (e) => setScore(e.target.value));
      numEl.addEventListener('input', (e) => {
        if (e.target.value !== '') setScore(e.target.value);
      });
      panel.querySelectorAll('[data-en-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic();
          setScore(btn.dataset.enPreset);
        });
      });

      const delBtn = panel.querySelector('#en-del-btn');
      if (delBtn && existing) {
        delBtn.addEventListener('click', async () => {
          await deleteRecord('energy', existing.id);
          closeSheet();
          await ctx.refresh();
          showToast('已刪除精神紀錄');
        });
      }

      panel.querySelector('#en-save-btn').addEventListener('click', async () => {
        if (!isValidDateKey(dateEl.value)) return;
        const record = withAuditFields(
          {
            id: existing?.id || generateId('eng'),
            date: dateEl.value,
            loggedAt: existing?.loggedAt || getNowTimeStr(),
            score: currentScore,
          },
          existing,
          prefill.source || 'manual'
        );
        await putRecord('energy', record);
        haptic(12);
        closeSheet();
        await ctx.refresh();
        showToast(`已記錄精神狀況 ${currentScore} 分`);
      });
    },
  });
}

/**
 * 6. Exercise Quick Sheet (compact, low-friction)
 */
export function openExerciseSheet(ctx, { date, existing = null } = {}) {
  const types = ctx.settings.exerciseTypes;
  let currentDate = existing?.date || date || getTodayKey();
  let currentType =
    existing?.type ||
    (types.includes(ctx.settings.lastUsed.exerciseType) ? ctx.settings.lastUsed.exerciseType : types[0]);
  let currentMin = existing?.minutes ?? ctx.settings.lastUsed.exerciseMinutes ?? 30;
  const list = types.includes(currentType) ? types : [currentType, ...types];

  openSheet({
    title: existing ? '編輯運動' : '記錄運動',
    subtitle: '選擇類型與分鐘數',
    bodyHtml: `
      <div class="field">
        <label class="field-label" for="ex-date">日期</label>
        <input id="ex-date" class="field-input tabular" type="date" value="${esc(currentDate)}"/>
      </div>
      <div class="field">
        <div class="field-label"><span>運動類型</span></div>
        <div class="chip-grid--3">${makeChips(list, currentType, 'data-ex-type')}</div>
      </div>
      <div class="field">
        <div class="field-label"><span>分鐘數</span></div>
        <div class="stepper">
          <button type="button" class="stepper-btn" id="ex-minus" aria-label="減少 5 分鐘">${icons.minus()}</button>
          <div class="stepper-val tabular" id="ex-val">${currentMin}<span>分</span></div>
          <button type="button" class="stepper-btn" id="ex-plus" aria-label="增加 5 分鐘">${icons.plus()}</button>
        </div>
        <div class="chip-grid">
          ${makeChips(QUICK_EXERCISE_MINUTES, currentMin, 'data-ex-min', (v) => `${v} 分`)}
        </div>
      </div>
    `,
    footerHtml: `
      <div class="sheet-actions">
        ${existing ? `<button type="button" class="btn btn--danger" id="ex-del-btn" style="flex:0 0 88px">刪除</button>` : ''}
        <button type="button" class="btn btn--primary" id="ex-save-btn">儲存運動</button>
      </div>
    `,
    onMount: (panel) => {
      const valEl = panel.querySelector('#ex-val');
      const dateEl = panel.querySelector('#ex-date');

      const setMin = (m) => {
        currentMin = Math.max(5, Math.min(600, Math.round(Number(m))));
        valEl.innerHTML = `${currentMin}<span>分</span>`;
        panel.querySelectorAll('[data-ex-min]').forEach((b) => {
          b.classList.toggle('is-active', Number(b.dataset.exMin) === currentMin);
        });
      };

      panel.querySelectorAll('[data-ex-type]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic();
          currentType = btn.dataset.exType;
          panel.querySelectorAll('[data-ex-type]').forEach((b) =>
            b.classList.toggle('is-active', b.dataset.exType === currentType)
          );
        });
      });

      panel.querySelector('#ex-minus').addEventListener('click', () => {
        haptic();
        setMin(currentMin - 5);
      });
      panel.querySelector('#ex-plus').addEventListener('click', () => {
        haptic();
        setMin(currentMin + 5);
      });
      panel.querySelectorAll('[data-ex-min]').forEach((btn) => {
        btn.addEventListener('click', () => {
          haptic();
          setMin(btn.dataset.exMin);
        });
      });

      const delBtn = panel.querySelector('#ex-del-btn');
      if (delBtn && existing) {
        delBtn.addEventListener('click', async () => {
          await deleteRecord('exercises', existing.id);
          closeSheet();
          await ctx.refresh();
          showToast('已刪除運動紀錄');
        });
      }

      panel.querySelector('#ex-save-btn').addEventListener('click', async () => {
        if (!isValidDateKey(dateEl.value)) return;
        const record = withAuditFields(
          {
            id: existing?.id || generateId('exc'),
            date: dateEl.value,
            loggedAt: existing?.loggedAt || getNowTimeStr(),
            type: currentType,
            minutes: currentMin,
          },
          existing
        );
        await putRecord('exercises', record);
        await updateLastUsed({ exerciseType: currentType, exerciseMinutes: currentMin });
        haptic(12);
        closeSheet();
        await ctx.refresh();
        showToast(`已記錄 ${currentType} ${currentMin} 分鐘`);
      });
    },
  });
}

/**
 * 7. Daily 3 Tasks Sheet (used when editing historical days)
 */
export function openTasksSheet(ctx, dateKey) {
  const existing = ctx.records.tasks.find((t) => t.date === dateKey) || null;
  const items = normalizeTasksList(existing?.items);

  openSheet({
    title: '編輯主要任務',
    subtitle: formatFullDate(dateKey),
    bodyHtml: `
      <div class="tasks-list">
        ${items
          .map(
            (t, idx) => `
          <div class="task-item">
            <button type="button" class="task-check ${t.done ? 'is-done' : ''}" data-slot-check="${idx}" aria-label="標記完成">${icons.check()}</button>
            <input type="text" class="task-input ${t.done ? 'is-done' : ''}" data-slot-text="${idx}" value="${esc(t.text)}" placeholder="任務 ${idx + 1}" maxlength="80"/>
          </div>
        `
          )
          .join('')}
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn--primary btn--full" id="tasks-save-btn">儲存三項任務</button>
    `,
    onMount: (panel) => {
      const state = items.map((t) => ({ ...t }));
      panel.querySelectorAll('[data-slot-check]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.slotCheck);
          const input = panel.querySelector(`[data-slot-text="${idx}"]`);
          if (!input.value.trim()) return;
          state[idx].done = !state[idx].done;
          btn.classList.toggle('is-done', state[idx].done);
          input.classList.toggle('is-done', state[idx].done);
          haptic();
        });
      });

      panel.querySelector('#tasks-save-btn').addEventListener('click', async () => {
        for (let i = 0; i < 3; i++) {
          const val = panel.querySelector(`[data-slot-text="${i}"]`).value.trim();
          state[i].text = val;
          if (!val) state[i].done = false;
        }
        const record = withAuditFields(
          {
            date: dateKey,
            items: state,
          },
          existing
        );
        await putRecord('tasks', record);
        closeSheet();
        await ctx.refresh();
        showToast('已更新當日任務');
      });
    },
  });
}

/**
 * 8. Full Day Detail & Historical Editor Sheet
 */
export function openDayDetailSheet(ctx, dateKey) {
  const sleep = ctx.records.sleep.find((r) => r.sleepDate === dateKey) || null;
  const naps = ctx.records.naps.filter((r) => r.date === dateKey).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const focus = ctx.records.focus.filter((r) => r.date === dateKey).sort((a, b) => (a.loggedAt || '').localeCompare(b.loggedAt || ''));
  const expenses = ctx.records.expenses.filter((r) => r.date === dateKey).sort((a, b) => (a.loggedAt || '').localeCompare(b.loggedAt || ''));
  const exercises = ctx.records.exercises.filter((r) => r.date === dateKey).sort((a, b) => (a.loggedAt || '').localeCompare(b.loggedAt || ''));
  const energy = ctx.records.energy.filter((r) => r.date === dateKey).sort((a, b) => (a.loggedAt || '').localeCompare(b.loggedAt || ''));
  const tasksRow = ctx.records.tasks.find((r) => r.date === dateKey) || null;
  const tasks = normalizeTasksList(tasksRow?.items).filter((t) => t.text.trim());

  const wakeForSleep = sleepDateToWakeDate(dateKey);

  openSheet({
    title: formatFullDate(dateKey),
    subtitle: '點擊任一項目即可編輯或刪除',
    tall: true,
    bodyHtml: `
      <div class="day-detail-section">
        <div class="day-detail-head">
          <span>當晚主睡眠（${formatShortDate(wakeForSleep)} 起床）</span>
          <button type="button" class="mini-add-btn" data-add="sleep">${sleep ? '編輯' : '+ 新增'}</button>
        </div>
        ${
          sleep
            ? `<button type="button" class="activity-row" style="background:var(--surface-2);border-radius:12px;border:1px solid var(--border)" data-edit-sleep>
                <div class="activity-left">
                  <span class="activity-ico">${icons.moon()}</span>
                  <div>
                    <div class="activity-title tabular">${sleep.bedTime} → ${sleep.wakeTime}</div>
                    <div class="activity-sub tabular">品質 ${sleep.quality ?? '—'} 分</div>
                  </div>
                </div>
                <span class="activity-val tabular">${formatDuration(sleep.durationMinutes, true)}</span>
              </button>`
            : `<p class="muted-note">無紀錄</p>`
        }
      </div>

      <div class="day-detail-section">
        <div class="day-detail-head">
          <span>午睡</span>
          <button type="button" class="mini-add-btn" data-add="nap">+ 新增</button>
        </div>
        ${
          naps.length
            ? `<div class="activity-list">${naps
                .map(
                  (r) => `<button type="button" class="activity-row" data-edit-nap="${esc(r.id)}">
                    <div class="activity-left"><span class="activity-ico">${icons.nap()}</span><span class="activity-title tabular">${r.startTime} → ${r.endTime}</span></div>
                    <span class="activity-val tabular">${r.durationMinutes} 分</span>
                  </button>`
                )
                .join('')}</div>`
            : `<p class="muted-note">無紀錄</p>`
        }
      </div>

      <div class="day-detail-section">
        <div class="day-detail-head">
          <span>精神狀況</span>
          <button type="button" class="mini-add-btn" data-add="energy">+ 新增</button>
        </div>
        ${
          energy.length
            ? `<div class="activity-list">${energy
                .map(
                  (r) => `<button type="button" class="activity-row" data-edit-energy="${esc(r.id)}">
                    <div class="activity-left"><span class="activity-ico">${icons.bolt()}</span><span class="activity-title tabular">${esc(r.loggedAt || '')}</span></div>
                    <span class="activity-val tabular">${r.score} 分</span>
                  </button>`
                )
                .join('')}</div>`
            : `<p class="muted-note">無紀錄</p>`
        }
      </div>

      <div class="day-detail-section">
        <div class="day-detail-head">
          <span>研究專注</span>
          <button type="button" class="mini-add-btn" data-add="focus">+ 新增</button>
        </div>
        ${
          focus.length
            ? `<div class="activity-list">${focus
                .map(
                  (r) => `<button type="button" class="activity-row" data-edit-focus="${esc(r.id)}">
                    <div class="activity-left"><span class="activity-ico">${icons.focus()}</span><div><div class="activity-title">${esc(r.tag)}</div><div class="activity-sub tabular">${esc(r.loggedAt || '')}</div></div></div>
                    <span class="activity-val tabular">${formatHours(r.hours)} hr</span>
                  </button>`
                )
                .join('')}</div>`
            : `<p class="muted-note">無紀錄</p>`
        }
      </div>

      <div class="day-detail-section">
        <div class="day-detail-head">
          <span>支出記帳</span>
          <button type="button" class="mini-add-btn" data-add="expense">+ 新增</button>
        </div>
        ${
          expenses.length
            ? `<div class="activity-list">${expenses
                .map(
                  (r) => `<button type="button" class="activity-row" data-edit-expense="${esc(r.id)}">
                    <div class="activity-left"><span class="activity-ico">${icons.wallet()}</span><div><div class="activity-title">${esc(r.category)}</div><div class="activity-sub tabular">${esc(r.loggedAt || '')}</div></div></div>
                    <span class="activity-val tabular">${fmtCurrency(r.amount)}</span>
                  </button>`
                )
                .join('')}</div>`
            : `<p class="muted-note">無紀錄</p>`
        }
      </div>

      <div class="day-detail-section">
        <div class="day-detail-head">
          <span>三項主要任務</span>
          <button type="button" class="mini-add-btn" data-add="tasks">編輯</button>
        </div>
        ${
          tasks.length
            ? `<div class="activity-list">${tasks
                .map(
                  (t) => `<div class="activity-row">
                    <div class="activity-left"><span class="activity-ico">${t.done ? icons.checkSquare() : icons.check()}</span><span class="activity-title ${t.done ? 'muted-note' : ''}" style="${t.done ? 'text-decoration:line-through;color:var(--text-muted)' : ''}">${esc(t.text)}</span></div>
                    <span class="activity-sub">${t.done ? '已完成' : '未完成'}</span>
                  </div>`
                )
                .join('')}</div>`
            : `<p class="muted-note">無紀錄</p>`
        }
      </div>

      <div class="day-detail-section" style="margin-bottom:0">
        <div class="day-detail-head">
          <span>運動</span>
          <button type="button" class="mini-add-btn" data-add="exercise">+ 新增</button>
        </div>
        ${
          exercises.length
            ? `<div class="activity-list">${exercises
                .map(
                  (r) => `<button type="button" class="activity-row" data-edit-exercise="${esc(r.id)}">
                    <div class="activity-left"><span class="activity-ico">${icons.activity()}</span><span class="activity-title">${esc(r.type)}</span></div>
                    <span class="activity-val tabular">${r.minutes} 分</span>
                  </button>`
                )
                .join('')}</div>`
            : `<p class="muted-note">無紀錄</p>`
        }
      </div>
    `,
    onMount: (panel) => {
      panel.querySelector('[data-add="sleep"]')?.addEventListener('click', () =>
        openSleepSheet(ctx, { wakeDate: wakeForSleep, existing: sleep })
      );
      panel.querySelector('[data-edit-sleep]')?.addEventListener('click', () =>
        openSleepSheet(ctx, { wakeDate: wakeForSleep, existing: sleep })
      );
      panel.querySelector('[data-add="nap"]')?.addEventListener('click', () => openNapSheet(ctx, { date: dateKey }));
      panel.querySelector('[data-add="energy"]')?.addEventListener('click', () => openEnergySheet(ctx, { date: dateKey }));
      panel.querySelector('[data-add="focus"]')?.addEventListener('click', () => openFocusSheet(ctx, { date: dateKey }));
      panel.querySelector('[data-add="expense"]')?.addEventListener('click', () => openExpenseSheet(ctx, { date: dateKey }));
      panel.querySelector('[data-add="exercise"]')?.addEventListener('click', () => openExerciseSheet(ctx, { date: dateKey }));
      panel.querySelector('[data-add="tasks"]')?.addEventListener('click', () => openTasksSheet(ctx, dateKey));

      panel.querySelectorAll('[data-edit-nap]').forEach((b) =>
        b.addEventListener('click', () => openNapSheet(ctx, { existing: naps.find((x) => x.id === b.dataset.editNap) }))
      );
      panel.querySelectorAll('[data-edit-energy]').forEach((b) =>
        b.addEventListener('click', () => openEnergySheet(ctx, { existing: energy.find((x) => x.id === b.dataset.editEnergy) }))
      );
      panel.querySelectorAll('[data-edit-focus]').forEach((b) =>
        b.addEventListener('click', () => openFocusSheet(ctx, { existing: focus.find((x) => x.id === b.dataset.editFocus) }))
      );
      panel.querySelectorAll('[data-edit-expense]').forEach((b) =>
        b.addEventListener('click', () => openExpenseSheet(ctx, { existing: expenses.find((x) => x.id === b.dataset.editExpense) }))
      );
      panel.querySelectorAll('[data-edit-exercise]').forEach((b) =>
        b.addEventListener('click', () => openExerciseSheet(ctx, { existing: exercises.find((x) => x.id === b.dataset.editExercise) }))
      );
    },
  });
}

/**
 * 9. JSON Restore Preview Sheet
 */
export function openRestorePreviewSheet(ctx, validated) {
  let mode = 'merge';
  const labels = {
    sleep: '主睡眠',
    naps: '午睡',
    focus: '研究專注',
    expenses: '支出記帳',
    exercises: '運動',
    energy: '精神狀況',
    tasks: '每日任務',
  };

  openSheet({
    title: '確認還原備份',
    subtitle: validated.exportedAt
      ? `備份時間：${validated.exportedAt.replace('T', ' ').slice(0, 16)}`
      : `共 ${validated.total} 筆資料`,
    bodyHtml: `
      <div class="restore-preview-grid">
        ${Object.entries(validated.counts)
          .map(
            ([k, c]) =>
              `<div class="restore-stat"><span>${esc(labels[k] || k)}</span><strong class="tabular">${c} 筆</strong></div>`
          )
          .join('')}
      </div>
      <div class="field">
        <div class="field-label"><span>還原模式</span></div>
        <div class="segmented" id="restore-mode-seg">
          <button type="button" class="seg-btn is-active" data-mode="merge">合併匯入（推薦）</button>
          <button type="button" class="seg-btn" data-mode="overwrite">全部覆蓋</button>
        </div>
        <p class="muted-note" id="restore-mode-desc">保留手機現有紀錄；遇到相同 ID 或日期時，自動採用更新時間較新的版本。</p>
      </div>
    `,
    footerHtml: `
      <div class="sheet-actions">
        <button type="button" class="btn btn--secondary" data-sheet-close="true">取消</button>
        <button type="button" class="btn btn--primary" id="restore-confirm-btn">開始還原</button>
      </div>
    `,
    onMount: (panel) => {
      const descEl = panel.querySelector('#restore-mode-desc');
      const okBtn = panel.querySelector('#restore-confirm-btn');

      panel.querySelectorAll('[data-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          mode = btn.dataset.mode;
          panel.querySelectorAll('[data-mode]').forEach((b) =>
            b.classList.toggle('is-active', b.dataset.mode === mode)
          );
          if (mode === 'merge') {
            descEl.textContent = '保留手機現有紀錄；遇到相同 ID 或日期時，自動採用更新時間較新的版本。';
            okBtn.className = 'btn btn--primary';
            okBtn.textContent = '合併還原';
          } else {
            descEl.textContent = '注意：會先清空目前裝置上所有紀錄，再完整寫入這份備份檔案。';
            okBtn.className = 'btn btn--danger';
            okBtn.textContent = '覆蓋全部資料';
          }
        });
      });

      okBtn.addEventListener('click', async () => {
        okBtn.disabled = true;
        const result = await restoreBackupPayload(validated, mode);
        closeSheet();
        await ctx.refresh();
        showToast(
          mode === 'merge'
            ? `已合併 ${result.imported} 筆（略過較舊 ${result.skipped} 筆）`
            : `已覆蓋還原 ${result.imported} 筆資料`
        );
      });
    },
  });
}

/**
 * 10. Built-in iPhone Installation, Shortcuts Widget & Future Apple Health Guide
 */
export function openGuideSheet() {
  const baseUrl = `${location.origin}${location.pathname}`;
  openSheet({
    title: 'iPhone 使用、捷徑與備份',
    subtitle: '作息日誌本機離線指南',
    tall: true,
    bodyHtml: `
      <div class="guide-step">
        <strong>1. 加入 iPhone 16 Pro 主畫面</strong><br/>
        用 <strong>Safari</strong> 開啟本網址 → 點底部「分享」按鈕 → 往下滑選「<strong>加入主畫面</strong>」→ 點「新增」。建議開啟「以網頁 App 開啟」。加入後會自動全螢幕隱藏網址列，並享有獨立且較穩定的本機資料庫。
      </div>
      <div class="guide-step">
        <strong>2. 桌面一鍵快速填寫（iOS 捷徑小工具）</strong><br/>
        純網頁 PWA 無法直接建立 iOS 原生互動 Widget，但可搭配內建「<strong>捷徑</strong>」App 做到同樣效果：
        <div style="margin-top:6px">
          開啟「捷徑」→ 右上角「＋」→ 加入動作「<strong>打開 URL</strong>」→ 貼上以下任一網址：
        </div>
        <div class="code-box">快速記帳：${esc(baseUrl)}?quick=expense
記錄專注：${esc(baseUrl)}?quick=focus
記錄睡眠：${esc(baseUrl)}?quick=sleep
記錄午睡：${esc(baseUrl)}?quick=nap
精神狀況：${esc(baseUrl)}?quick=energy</div>
        再長按 iPhone 主畫面空白處 → 左上角「編輯」→「加入小工具」→ 選擇「捷徑」，就能把按鈕放到桌面一鍵直達！
      </div>
      <div class="guide-step">
        <strong>3. 未來預留：Apple 健康與小米手環串接</strong><br/>
        第一版所有資料結構均已預留 <code>source</code>（來源：manual / shortcut / health_import）與 <code>externalId</code> 欄位，並支援網址預填參數：
        <div class="code-box">?quick=expense&amp;category=餐飲&amp;amount=120
?quick=sleep&amp;bed=00:30&amp;wake=08:00&amp;quality=84
?quick=focus&amp;tag=讀論文&amp;hours=1.5</div>
        未來若有需要，只要用 iOS 捷徑讀取「Apple 健康」睡眠時間後組出網址開啟，即可 1 鍵確認入庫。
      </div>
      <div class="guide-step" style="margin-bottom:0">
        <strong>4. 資料安全與備份習慣</strong><br/>
        所有紀錄皆儲存於手機本機 IndexedDB，<strong>不會上傳至任何伺服器</strong>。建議每 1～2 週到「設定 → 匯出 JSON 備份」，儲存到 iPhone 的「檔案」→ iCloud Drive（或電腦）留存。換手機或重灌時，只要按「從 JSON 還原」即可無痛接續。
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn--primary btn--full" data-sheet-close="true">知道了</button>`,
  });
}

export function getYesterdayKey() {
  return addDays(getTodayKey(), -1);
}

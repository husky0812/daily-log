import { APP_VERSION, SCHEMA_VERSION, TIMEZONE } from '../constants.js';
import {
  clearAllData,
  countRecords,
  exportBackupPayload,
  generateCsvFiles,
  getStorageInfo,
  loadSnapshot,
  saveSettings,
  validateBackupPayload,
} from '../db.js';
import { icons } from '../icons.js';
import { openGuideSheet, openRestorePreviewSheet } from '../sheets.js';
import { getNowTaipeiISO, getTodayKey } from '../time.js';
import { confirmDialog, downloadTextFile, esc, haptic, showToast } from '../ui-helpers.js';

function renderTagManager(id, title, items, placeholder) {
  return `
    <section class="card">
      <div class="card-top" style="margin-bottom:8px">
        <span class="card-label">${esc(title)}</span>
        <span class="card-action-hint tabular">${items.length} 個</span>
      </div>
      <div class="tag-manage-list" data-tag-list="${id}">
        ${items
          .map(
            (name) => `
          <span class="tag-pill-del">
            <span>${esc(name)}</span>
            <button type="button" data-del-group="${id}" data-del-val="${esc(name)}" aria-label="刪除 ${esc(name)}">${icons.x()}</button>
          </span>
        `
          )
          .join('')}
      </div>
      <div class="inline-add-row">
        <input type="text" class="field-input" data-add-input="${id}" placeholder="${esc(placeholder)}" maxlength="20" style="min-height:42px;font-size:15px"/>
        <button type="button" class="btn btn--secondary btn--sm" data-add-btn="${id}" style="min-height:42px;padding:0 14px">新增</button>
      </div>
    </section>
  `;
}

export async function renderSettingsView(root, ctx) {
  const totalCount = countRecords(ctx.records);
  const storageInfo = await getStorageInfo();
  const usageLabel =
    storageInfo.usageBytes != null
      ? `${(storageInfo.usageBytes / 1024).toFixed(1)} KB`
      : '—';
  const lastBackup = ctx.settings.lastBackupAt
    ? ctx.settings.lastBackupAt.replace('T', ' ').slice(0, 16)
    : '尚未備份';

  root.innerHTML = `
    <header class="page-header">
      <div>
        <p class="page-eyebrow">本機資料 · 隱私不外傳</p>
        <h1 class="page-title">設定</h1>
      </div>
      <div class="header-badge tabular">v${APP_VERSION}</div>
    </header>

    <div class="section-head" style="margin-top:4px">
      <h2 class="section-title">備份與資料匯出</h2>
      <span class="section-sub tabular">共 ${totalCount} 筆</span>
    </div>

    <div class="settings-group">
      <button type="button" class="settings-row settings-row--tap" id="btn-export-json">
        <div class="settings-row-left">
          ${icons.download()}
          <div>
            <div class="settings-row-title">匯出 JSON 完整備份</div>
            <div class="settings-row-sub tabular">上次備份：${esc(lastBackup)}</div>
          </div>
        </div>
        <span class="settings-row-right">${icons.chevronRight()}</span>
      </button>

      <button type="button" class="settings-row settings-row--tap" id="btn-import-json">
        <div class="settings-row-left">
          ${icons.upload()}
          <div>
            <div class="settings-row-title">從 JSON 備份還原</div>
            <div class="settings-row-sub">支援「合併匯入」或「全部覆蓋」</div>
          </div>
        </div>
        <span class="settings-row-right">${icons.chevronRight()}</span>
      </button>

      <div class="settings-row">
        <div class="settings-row-left">
          ${icons.clock()}
          <div>
            <div class="settings-row-title">備份提醒週期</div>
            <div class="settings-row-sub">超過天數時在首頁低調提醒</div>
          </div>
        </div>
        <select id="backup-reminder-select" class="field-input" style="width:auto;min-height:36px;padding:4px 10px;font-size:13.5px" aria-label="備份提醒週期">
          <option value="0" ${ctx.settings.backupReminderDays === 0 ? 'selected' : ''}>關閉</option>
          <option value="7" ${ctx.settings.backupReminderDays === 7 ? 'selected' : ''}>每 7 天</option>
          <option value="14" ${ctx.settings.backupReminderDays === 14 ? 'selected' : ''}>每 14 天</option>
          <option value="30" ${ctx.settings.backupReminderDays === 30 ? 'selected' : ''}>每 30 天</option>
        </select>
      </div>
    </div>

    <input type="file" id="json-file-input" class="file-input-hidden" accept="application/json,.json"/>

    <div class="section-head">
      <h2 class="section-title">匯出 CSV（Excel / Numbers 支援繁體中文）</h2>
    </div>
    <div class="settings-group">
      <button type="button" class="settings-row settings-row--tap" data-csv="dailySummary">
        <div class="settings-row-left">${icons.fileText()}<div><div class="settings-row-title">每日總覽 CSV</div><div class="settings-row-sub">睡眠、午睡、專注、任務與當日支出彙總</div></div></div>
        <span class="settings-row-right">下載</span>
      </button>
      <button type="button" class="settings-row settings-row--tap" data-csv="sleep">
        <div class="settings-row-left">${icons.moon()}<div><div class="settings-row-title">主睡眠明細 CSV</div><div class="settings-row-sub">含跨午夜入睡與起床日期</div></div></div>
        <span class="settings-row-right">下載</span>
      </button>
      <button type="button" class="settings-row settings-row--tap" data-csv="focus">
        <div class="settings-row-left">${icons.focus()}<div><div class="settings-row-title">研究專注明細 CSV</div><div class="settings-row-sub">逐筆標籤與時數</div></div></div>
        <span class="settings-row-right">下載</span>
      </button>
      <button type="button" class="settings-row settings-row--tap" data-csv="expenses">
        <div class="settings-row-left">${icons.wallet()}<div><div class="settings-row-title">支出記帳明細 CSV</div><div class="settings-row-sub">逐筆分類與金額（TWD）</div></div></div>
        <span class="settings-row-right">下載</span>
      </button>
      <button type="button" class="settings-row settings-row--tap" data-csv="naps">
        <div class="settings-row-left">${icons.nap()}<div><div class="settings-row-title">午睡明細 CSV</div><div class="settings-row-sub">開始／結束時間與分鐘</div></div></div>
        <span class="settings-row-right">下載</span>
      </button>
      <button type="button" class="settings-row settings-row--tap" data-csv="exercises">
        <div class="settings-row-left">${icons.activity()}<div><div class="settings-row-title">運動明細 CSV</div><div class="settings-row-sub">類型與分鐘數</div></div></div>
        <span class="settings-row-right">下載</span>
      </button>
    </div>

    <div class="section-head">
      <h2 class="section-title">自訂分類與標籤</h2>
      <span class="section-sub">刪除不會影響歷史紀錄</span>
    </div>

    ${renderTagManager('expenseCategories', '支出分類', ctx.settings.expenseCategories, '新增分類（例如：書本）')}
    ${renderTagManager('focusTags', '研究專注標籤', ctx.settings.focusTags, '新增標籤（例如：文獻回顧）')}
    ${renderTagManager('exerciseTypes', '運動類型', ctx.settings.exerciseTypes, '新增類型（例如：桌球）')}

    <div class="section-head">
      <h2 class="section-title">iPhone 指南與未來串接</h2>
    </div>
    <div class="settings-group">
      <button type="button" class="settings-row settings-row--tap" id="btn-open-guide">
        <div class="settings-row-left">
          ${icons.share()}
          <div>
            <div class="settings-row-title">iPhone 安裝、捷徑小工具與備份教學</div>
            <div class="settings-row-sub">含桌面快速填寫網址與 Apple 健康預留規格</div>
          </div>
        </div>
        <span class="settings-row-right">${icons.chevronRight()}</span>
      </button>

      <div class="settings-row">
        <div class="settings-row-left">
          ${icons.shield()}
          <div>
            <div class="settings-row-title">本機資料庫狀態</div>
            <div class="settings-row-sub tabular">IndexedDB · Schema v${SCHEMA_VERSION} · ${TIMEZONE} · ${usageLabel}</div>
          </div>
        </div>
        <span class="settings-row-right">${storageInfo.persisted ? '已持久' : '標準'}</span>
      </div>
    </div>

    <div class="settings-group" style="margin-top:16px">
      <button type="button" class="settings-row settings-row--tap" id="btn-wipe-all">
        <div class="settings-row-left" style="color:var(--danger)">
          ${icons.trash()}
          <div>
            <div class="settings-row-title" style="color:var(--danger)">清除所有本機資料</div>
            <div class="settings-row-sub">無法復原，操作前請先匯出 JSON 備份</div>
          </div>
        </div>
      </button>
    </div>
  `;

  // JSON Export
  root.querySelector('#btn-export-json').addEventListener('click', async () => {
    const payload = await exportBackupPayload();
    const today = getTodayKey();
    downloadTextFile(
      `daily-log-backup-${today}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
    ctx.settings.lastBackupAt = getNowTaipeiISO();
    await saveSettings(ctx.settings);
    haptic(12);
    showToast('已匯出 JSON 完整備份');
    renderSettingsView(root, ctx);
  });

  // JSON Import
  const fileInput = root.querySelector('#json-file-input');
  root.querySelector('#btn-import-json').addEventListener('click', () => {
    fileInput.value = '';
    fileInput.click();
  });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validated = validateBackupPayload(parsed);
      openRestorePreviewSheet(ctx, validated);
    } catch (err) {
      showToast(err?.message || '無法讀取此 JSON 檔案', 3200);
    }
  });

  // Reminder select
  root.querySelector('#backup-reminder-select').addEventListener('change', async (e) => {
    ctx.settings.backupReminderDays = Number(e.target.value);
    await saveSettings(ctx.settings);
    showToast(ctx.settings.backupReminderDays === 0 ? '已關閉備份提醒' : `已設定每 ${ctx.settings.backupReminderDays} 天提醒備份`);
  });

  // CSV Downloads
  const csvNames = {
    dailySummary: 'daily_summary',
    sleep: 'sleep_records',
    focus: 'focus_sessions',
    expenses: 'expenses',
    naps: 'naps',
    exercises: 'exercises',
  };
  root.querySelectorAll('[data-csv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.csv;
      const snap = await loadSnapshot();
      const csvs = generateCsvFiles(snap);
      const filename = `${csvNames[key]}_${getTodayKey()}.csv`;
      downloadTextFile(filename, csvs[key], 'text/csv;charset=utf-8');
      haptic(8);
      showToast(`已匯出 ${filename}`);
    });
  });

  // Custom tags / categories add & delete
  const saveGroupChange = async () => {
    await saveSettings(ctx.settings);
    renderSettingsView(root, ctx);
  };

  root.querySelectorAll('[data-del-group]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const group = btn.dataset.delGroup;
      const val = btn.dataset.delVal;
      if (ctx.settings[group].length <= 1) {
        showToast('至少需要保留一個項目');
        return;
      }
      ctx.settings[group] = ctx.settings[group].filter((item) => item !== val);
      haptic();
      await saveGroupChange();
    });
  });

  root.querySelectorAll('[data-add-btn]').forEach((btn) => {
    const group = btn.dataset.addBtn;
    const input = root.querySelector(`[data-add-input="${group}"]`);
    const doAdd = async () => {
      const val = input.value.trim();
      if (!val) return;
      if (ctx.settings[group].includes(val)) {
        showToast('此名稱已存在');
        return;
      }
      ctx.settings[group] = [...ctx.settings[group], val];
      haptic(10);
      await saveGroupChange();
      showToast(`已新增「${val}」`);
    };
    btn.addEventListener('click', doAdd);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doAdd();
    });
  });

  root.querySelector('#btn-open-guide').addEventListener('click', () => openGuideSheet());

  // Wipe all data (double confirm safety)
  root.querySelector('#btn-wipe-all').addEventListener('click', async () => {
    const first = await confirmDialog({
      title: '清除所有資料？',
      message: `這將永久刪除本機資料庫中的所有紀錄（共 ${totalCount} 筆）與自訂分類。請確認你已經匯出 JSON 備份。`,
      confirmLabel: '下一步確認',
      destructive: true,
    });
    if (!first) return;
    const second = await confirmDialog({
      title: '最後確認：全部清空',
      message: '刪除後無法復原，是否立即清除？',
      confirmLabel: '永久清除',
      destructive: true,
    });
    if (!second) return;
    await clearAllData();
    await ctx.refresh();
    showToast('已清除所有本機資料');
  });
}

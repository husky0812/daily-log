import { loadSnapshot, requestPersistentStorage } from './db.js';
import { icons } from './icons.js';
import {
  openEnergySheet,
  openExerciseSheet,
  openExpenseSheet,
  openFocusSheet,
  openNapSheet,
  openSleepSheet,
} from './sheets.js';
import { addDays, getTaipeiParts, getTodayKey, isValidTimeStr } from './time.js';
import { showToast } from './ui-helpers.js';
import { renderHistoryView } from './views/history.js';
import { renderReportsView } from './views/reports.js';
import { renderSettingsView } from './views/settings.js';
import { renderTodayView } from './views/today.js';

const TABS = [
  { id: 'today', label: '今日', icon: () => icons.today() },
  { id: 'reports', label: '報表', icon: () => icons.chart() },
  { id: 'history', label: '歷史', icon: () => icons.history() },
  { id: 'settings', label: '設定', icon: () => icons.settings() },
];

const nowParts = getTaipeiParts();

const ctx = {
  settings: null,
  records: null,
  activeTab: 'today',
  ui: {
    reports: {
      mode: 'week',
      weekAnchor: nowParts.dateKey,
      year: nowParts.year,
      month: nowParts.month,
    },
    history: {
      year: nowParts.year,
      month: nowParts.month,
      selectedDate: nowParts.dateKey,
      filter: 'all',
    },
  },
  async refresh() {
    const snap = await loadSnapshot();
    ctx.settings = snap.settings;
    ctx.records = snap.records;
    renderCurrentView();
  },
  navigate(tab) {
    if (!TABS.some((t) => t.id === tab)) return;
    ctx.activeTab = tab;
    renderTabBar();
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: 'instant' });
  },
};

function renderTabBar() {
  const nav = document.getElementById('tab-bar');
  if (!nav) return;
  nav.innerHTML = `
    <div class="tab-bar-inner" role="tablist" aria-label="主導覽">
      ${TABS.map(
        (t) => `
        <button type="button" role="tab" aria-selected="${ctx.activeTab === t.id}" class="tab-btn ${ctx.activeTab === t.id ? 'is-active' : ''}" data-tab="${t.id}">
          ${t.icon()}
          <span>${t.label}</span>
        </button>
      `
      ).join('')}
    </div>
  `;
  nav.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => ctx.navigate(btn.dataset.tab));
  });
}

function renderCurrentView() {
  const main = document.getElementById('view-root');
  if (!main) return;
  if (ctx.activeTab === 'today') {
    renderTodayView(main, ctx);
  } else if (ctx.activeTab === 'reports') {
    renderReportsView(main, ctx);
  } else if (ctx.activeTab === 'history') {
    renderHistoryView(main, ctx);
  } else if (ctx.activeTab === 'settings') {
    renderSettingsView(main, ctx);
  }
}

/**
 * Handle iOS Shortcuts / PWA manifest shortcuts deep links:
 * ?quick=sleep|nap|focus|expense|energy|exercise|task
 * Future-ready prefill parameters:
 * ?quick=expense&category=餐飲&amount=120
 * ?quick=sleep&bed=00:30&wake=08:00&quality=84&source=shortcut
 * ?quick=focus&tag=讀論文&hours=1.5
 * ?quick=energy&score=80
 */
function handleQuickLink() {
  const params = new URLSearchParams(window.location.search);
  const quick = params.get('quick');
  if (!quick) return;

  const today = getTodayKey();
  const yesterday = addDays(today, -1);
  const source = params.get('source') === 'health_import' ? 'health_import' : 'shortcut';

  if (quick === 'sleep') {
    const existing = ctx.records.sleep.find((r) => r.sleepDate === yesterday) || null;
    const prefill = { source };
    if (isValidTimeStr(params.get('bed'))) prefill.bedTime = params.get('bed');
    if (isValidTimeStr(params.get('wake'))) prefill.wakeTime = params.get('wake');
    if (params.get('quality')) prefill.quality = Number(params.get('quality'));
    openSleepSheet(ctx, { wakeDate: today, existing, prefill });
  } else if (quick === 'nap') {
    openNapSheet(ctx, { date: today });
  } else if (quick === 'focus') {
    const prefill = { source };
    if (params.get('tag')) prefill.tag = params.get('tag');
    if (params.get('hours')) prefill.hours = Number(params.get('hours'));
    openFocusSheet(ctx, { date: today, prefill });
  } else if (quick === 'expense') {
    const prefill = { source };
    if (params.get('category')) prefill.category = params.get('category');
    if (params.get('amount')) prefill.amount = Number(params.get('amount'));
    openExpenseSheet(ctx, { date: today, prefill });
  } else if (quick === 'energy') {
    const prefill = { source };
    if (params.get('score')) prefill.score = Number(params.get('score'));
    openEnergySheet(ctx, { date: today, prefill });
  } else if (quick === 'exercise') {
    openExerciseSheet(ctx, { date: today });
  } else if (quick === 'task') {
    setTimeout(() => {
      document.querySelector('[data-task-input="0"]')?.focus();
    }, 100);
  }

  // Strip query string so refreshing won't re-open the same modal
  const cleanUrl = `${window.location.pathname}${window.location.hash}`;
  window.history.replaceState({}, '', cleanUrl);
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
    return;
  }
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            showToast('偵測到新版更新，重新開啟 App 即可套用', 3600);
          }
        });
      });
    } catch {
      // Non-fatal in private browsing or restricted contexts
    }
  });
}

async function boot() {
  const main = document.getElementById('view-root');
  try {
    await requestPersistentStorage();
    const snap = await loadSnapshot();
    ctx.settings = snap.settings;
    ctx.records = snap.records;
    renderTabBar();
    renderCurrentView();
    handleQuickLink();
    registerServiceWorker();
  } catch (err) {
    console.error(err);
    if (main) {
      main.innerHTML = `
        <div class="card empty-state" style="margin-top:40px">
          <p style="color:var(--text);font-weight:600;margin:0 0 8px">無法開啟本機資料庫</p>
          <p class="muted-note">若您使用 Safari 無痕瀏覽模式，請改用一般瀏覽視窗或加入主畫面後開啟。</p>
        </div>
      `;
    }
  }
}

boot();

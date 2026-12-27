import {
  APP_NAME,
  DATA_STORES,
  DB_NAME,
  DB_VERSION,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  STORE_NAMES,
  TIMEZONE,
} from './constants.js';
import { formatDuration, getNowTaipeiISO, isValidDateKey } from './time.js';

let dbInstance = null;

export function generateId(prefix = 'rec') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function withAuditFields(record, existing = null, source = 'manual') {
  const now = getNowTaipeiISO();
  return {
    ...record,
    source: record.source || existing?.source || source,
    externalId: record.externalId ?? existing?.externalId ?? null,
    createdAt: existing?.createdAt || record.createdAt || now,
    updatedAt: now,
  };
}

function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('sleep')) {
        db.createObjectStore('sleep', { keyPath: 'sleepDate' });
      }
      if (!db.objectStoreNames.contains('naps')) {
        const s = db.createObjectStore('naps', { keyPath: 'id' });
        s.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('focus')) {
        const s = db.createObjectStore('focus', { keyPath: 'id' });
        s.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('expenses')) {
        const s = db.createObjectStore('expenses', { keyPath: 'id' });
        s.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('exercises')) {
        const s = db.createObjectStore('exercises', { keyPath: 'id' });
        s.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('energy')) {
        const s = db.createObjectStore('energy', { keyPath: 'id' });
        s.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'date' });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };

    req.onsuccess = () => {
      dbInstance = req.result;
      dbInstance.onversionchange = () => {
        dbInstance.close();
        dbInstance = null;
      };
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error || new Error('無法開啟本機資料庫'));
  });
}

export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      const persisted = await navigator.storage.persisted();
      if (!persisted) {
        return await navigator.storage.persist();
      }
      return true;
    }
  } catch {
    // Silent fallback
  }
  return false;
}

export async function getStorageInfo() {
  try {
    const persisted = (await navigator.storage?.persisted?.()) ?? false;
    const estimate = (await navigator.storage?.estimate?.()) ?? null;
    return {
      persisted,
      usageBytes: estimate?.usage ?? null,
      quotaBytes: estimate?.quota ?? null,
    };
  } catch {
    return { persisted: false, usageBytes: null, quotaBytes: null };
  }
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txComplete(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('交易已取消'));
  });
}

export async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const rows = await reqToPromise(tx.objectStore(storeName).getAll());
  return rows || [];
}

export async function getOne(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return (await reqToPromise(tx.objectStore(storeName).get(key))) ?? null;
}

export async function putRecord(storeName, record) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(record);
  await txComplete(tx);
  return record;
}

export async function deleteRecord(storeName, key) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(key);
  await txComplete(tx);
}

export async function getByDate(storeName, dateKey) {
  if (storeName === 'sleep' || storeName === 'tasks') {
    const row = await getOne(storeName, dateKey);
    return row ? [row] : [];
  }
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  const idx = tx.objectStore(storeName).index('date');
  return (await reqToPromise(idx.getAll(dateKey))) || [];
}

function cloneDefaultSettings() {
  return {
    focusTags: [...DEFAULT_SETTINGS.focusTags],
    expenseCategories: [...DEFAULT_SETTINGS.expenseCategories],
    exerciseTypes: [...DEFAULT_SETTINGS.exerciseTypes],
    backupReminderDays: DEFAULT_SETTINGS.backupReminderDays,
    lastBackupAt: null,
    lastUsed: { ...DEFAULT_SETTINGS.lastUsed },
  };
}

export function mergeSettings(raw) {
  const base = cloneDefaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  return {
    focusTags:
      Array.isArray(raw.focusTags) && raw.focusTags.length > 0
        ? [...new Set(raw.focusTags.map(String).filter((s) => s.trim()))]
        : base.focusTags,
    expenseCategories:
      Array.isArray(raw.expenseCategories) && raw.expenseCategories.length > 0
        ? [...new Set(raw.expenseCategories.map(String).filter((s) => s.trim()))]
        : base.expenseCategories,
    exerciseTypes:
      Array.isArray(raw.exerciseTypes) && raw.exerciseTypes.length > 0
        ? [...new Set(raw.exerciseTypes.map(String).filter((s) => s.trim()))]
        : base.exerciseTypes,
    backupReminderDays:
      typeof raw.backupReminderDays === 'number' && [0, 7, 14, 30].includes(raw.backupReminderDays)
        ? raw.backupReminderDays
        : base.backupReminderDays,
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : null,
    lastUsed: {
      ...base.lastUsed,
      ...(raw.lastUsed && typeof raw.lastUsed === 'object' ? raw.lastUsed : {}),
    },
  };
}

export async function getSettings() {
  const row = await getOne('meta', 'settings');
  return mergeSettings(row?.value);
}

export async function saveSettings(next) {
  const merged = mergeSettings(next);
  await putRecord('meta', { key: 'settings', value: merged, updatedAt: getNowTaipeiISO() });
  return merged;
}

export async function updateLastUsed(patch) {
  const settings = await getSettings();
  settings.lastUsed = { ...settings.lastUsed, ...patch };
  return saveSettings(settings);
}

export async function loadSnapshot() {
  const [sleep, naps, focus, expenses, exercises, energy, tasks, settings] = await Promise.all([
    getAll('sleep'),
    getAll('naps'),
    getAll('focus'),
    getAll('expenses'),
    getAll('exercises'),
    getAll('energy'),
    getAll('tasks'),
    getSettings(),
  ]);
  return {
    settings,
    records: { sleep, naps, focus, expenses, exercises, energy, tasks },
  };
}

/**
 * Normalize daily 3 tasks array to strictly 3 slots.
 */
export function normalizeTasksList(items) {
  const out = [];
  for (let i = 0; i < 3; i++) {
    const raw = Array.isArray(items) ? items[i] : null;
    out.push({
      slot: i + 1,
      text: typeof raw?.text === 'string' ? raw.text : '',
      done: Boolean(raw?.done),
    });
  }
  return out;
}

/**
 * Count total user records across all stores.
 */
export function countRecords(records) {
  if (!records) return 0;
  return DATA_STORES.reduce((sum, s) => sum + (Array.isArray(records[s]) ? records[s].length : 0), 0);
}

/**
 * Build full JSON backup payload.
 */
export async function exportBackupPayload() {
  const snapshot = await loadSnapshot();
  const exportedAt = getNowTaipeiISO();
  return {
    app: APP_NAME,
    schemaVersion: SCHEMA_VERSION,
    timezone: TIMEZONE,
    exportedAt,
    settings: snapshot.settings,
    records: snapshot.records,
  };
}

/**
 * Validate imported JSON backup text safely before modifying DB.
 */
export function validateBackupPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('JSON 結構不正確，請選擇由「作息日誌」匯出的備份檔案。');
  }
  if (!raw.records || typeof raw.records !== 'object') {
    throw new Error('找不到 records 資料欄位，無法還原。');
  }
  if (raw.schemaVersion != null && Number(raw.schemaVersion) > SCHEMA_VERSION) {
    throw new Error(`備份版本 (${raw.schemaVersion}) 較目前 App 版本新，請先更新 App 後再還原。`);
  }

  const normalized = {};
  const counts = {};

  for (const store of DATA_STORES) {
    const arr = raw.records[store];
    if (arr == null) {
      normalized[store] = [];
      counts[store] = 0;
      continue;
    }
    if (!Array.isArray(arr)) {
      throw new Error(`資料表「${store}」格式錯誤（應為陣列）。`);
    }
    const valid = arr.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      if (store === 'sleep') return isValidDateKey(item.sleepDate);
      if (store === 'tasks') return isValidDateKey(item.date);
      return typeof item.id === 'string' && item.id.length > 0 && isValidDateKey(item.date);
    });
    normalized[store] = valid.map((item) =>
      store === 'tasks'
        ? { ...item, items: normalizeTasksList(item.items) }
        : item
    );
    counts[store] = valid.length;
  }

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total === 0 && !raw.settings) {
    throw new Error('這個備份檔案中沒有可還原的資料。');
  }

  return {
    schemaVersion: raw.schemaVersion ?? 1,
    exportedAt: raw.exportedAt ?? null,
    settings: raw.settings ? mergeSettings(raw.settings) : null,
    records: normalized,
    counts,
    total,
  };
}

function getKeyField(storeName) {
  if (storeName === 'sleep') return 'sleepDate';
  if (storeName === 'tasks') return 'date';
  return 'id';
}

/**
 * Restore validated backup into IndexedDB.
 * mode: 'merge' (keeps existing; overwrites same key only if incoming updatedAt >= existing updatedAt)
 *       'overwrite' (clears all stores then writes backup)
 */
export async function restoreBackupPayload(validated, mode = 'merge') {
  const db = await openDB();
  const tx = db.transaction(STORE_NAMES, 'readwrite');

  let imported = 0;
  let skipped = 0;

  if (mode === 'overwrite') {
    for (const store of DATA_STORES) {
      const os = tx.objectStore(store);
      os.clear();
      for (const item of validated.records[store]) {
        os.put(item);
        imported += 1;
      }
    }
    if (validated.settings) {
      tx.objectStore('meta').put({
        key: 'settings',
        value: validated.settings,
        updatedAt: getNowTaipeiISO(),
      });
    }
    await txComplete(tx);
    return { imported, skipped };
  }

  // Merge mode
  for (const store of DATA_STORES) {
    const os = tx.objectStore(store);
    const keyField = getKeyField(store);
    const existingRows = await reqToPromise(os.getAll());
    const map = new Map(existingRows.map((r) => [r[keyField], r]));

    for (const incoming of validated.records[store]) {
      const key = incoming[keyField];
      const existing = map.get(key);
      if (!existing) {
        os.put(incoming);
        imported += 1;
      } else {
        const incTs = incoming.updatedAt || '';
        const extTs = existing.updatedAt || '';
        if (incTs >= extTs) {
          os.put(incoming);
          imported += 1;
        } else {
          skipped += 1;
        }
      }
    }
  }

  if (validated.settings) {
    const metaOs = tx.objectStore('meta');
    const curRow = await reqToPromise(metaOs.get('settings'));
    const cur = mergeSettings(curRow?.value);
    const merged = mergeSettings({
      focusTags: [...cur.focusTags, ...validated.settings.focusTags],
      expenseCategories: [...cur.expenseCategories, ...validated.settings.expenseCategories],
      exerciseTypes: [...cur.exerciseTypes, ...validated.settings.exerciseTypes],
      backupReminderDays: cur.backupReminderDays,
      lastBackupAt: cur.lastBackupAt || validated.settings.lastBackupAt,
      lastUsed: cur.lastUsed,
    });
    metaOs.put({ key: 'settings', value: merged, updatedAt: getNowTaipeiISO() });
  }

  await txComplete(tx);
  return { imported, skipped };
}

export async function clearAllData() {
  const db = await openDB();
  const tx = db.transaction(STORE_NAMES, 'readwrite');
  for (const store of STORE_NAMES) {
    tx.objectStore(store).clear();
  }
  await txComplete(tx);
}

/**
 * RFC 4180 CSV escaping with UTF-8 BOM so Excel/Numbers render Traditional Chinese cleanly.
 */
export function escapeCsvCell(value) {
  if (value == null) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function buildCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * Pure CSV generators for easy unit testing and direct browser downloads.
 */
export function generateCsvFiles(snapshot) {
  const { sleep, naps, focus, expenses, exercises, energy, tasks } = snapshot.records;

  // Collect all dates appearing anywhere
  const dateSet = new Set();
  sleep.forEach((r) => dateSet.add(r.sleepDate));
  naps.forEach((r) => dateSet.add(r.date));
  focus.forEach((r) => dateSet.add(r.date));
  expenses.forEach((r) => dateSet.add(r.date));
  exercises.forEach((r) => dateSet.add(r.date));
  energy.forEach((r) => dateSet.add(r.date));
  tasks.forEach((r) => dateSet.add(r.date));

  const dates = [...dateSet].sort();

  const sleepMap = new Map(sleep.map((r) => [r.sleepDate, r]));
  const taskMap = new Map(tasks.map((r) => [r.date, r]));

  const groupByDate = (arr) => {
    const m = new Map();
    for (const r of arr) {
      if (!m.has(r.date)) m.set(r.date, []);
      m.get(r.date).push(r);
    }
    return m;
  };
  const napMap = groupByDate(naps);
  const focusMap = groupByDate(focus);
  const expMap = groupByDate(expenses);
  const exMap = groupByDate(exercises);
  const enMap = groupByDate(energy);

  const dailySummaryRows = dates.map((d) => {
    const sl = sleepMap.get(d);
    const ns = napMap.get(d) || [];
    const fs = focusMap.get(d) || [];
    const exs = expMap.get(d) || [];
    const eps = exMap.get(d) || [];
    const ens = enMap.get(d) || [];
    const tk = taskMap.get(d);
    const tItems = normalizeTasksList(tk?.items);
    const filledTasks = tItems.filter((t) => t.text.trim().length > 0);
    const doneTasks = filledTasks.filter((t) => t.done);

    const avgEnergy =
      ens.length > 0 ? Math.round(ens.reduce((a, b) => a + Number(b.score || 0), 0) / ens.length) : '';
    const totalNapMin = ns.reduce((a, b) => a + Number(b.durationMinutes || 0), 0);
    const totalFocusHr = fs.reduce((a, b) => a + Number(b.hours || 0), 0);
    const totalExpense = exs.reduce((a, b) => a + Number(b.amount || 0), 0);
    const totalExMin = eps.reduce((a, b) => a + Number(b.minutes || 0), 0);

    return [
      d,
      sl ? sl.bedTime : '',
      sl ? sl.wakeTime : '',
      sl ? sl.durationMinutes : '',
      sl ? (sl.durationMinutes / 60).toFixed(2) : '',
      sl && sl.quality != null ? sl.quality : '',
      ns.length || '',
      totalNapMin || '',
      avgEnergy,
      totalFocusHr || '',
      eps.length || '',
      totalExMin || '',
      totalExpense || '',
      tItems[0].text,
      tItems[0].text.trim() ? (tItems[0].done ? '已完成' : '未完成') : '',
      tItems[1].text,
      tItems[1].text.trim() ? (tItems[1].done ? '已完成' : '未完成') : '',
      tItems[2].text,
      tItems[2].text.trim() ? (tItems[2].done ? '已完成' : '未完成') : '',
      filledTasks.length ? `${doneTasks.length}/${filledTasks.length}` : '',
    ];
  });

  const dailySummary = buildCsv(
    [
      '日期',
      '主睡眠入睡',
      '主睡眠起床(隔日)',
      '主睡眠分鐘',
      '主睡眠小時',
      '睡眠分數',
      '午睡次數',
      '午睡總分鐘',
      '精神分數平均',
      '研究專注小時',
      '運動次數',
      '運動總分鐘',
      '當日支出(TWD)',
      '任務1',
      '任務1狀態',
      '任務2',
      '任務2狀態',
      '任務3',
      '任務3狀態',
      '任務完成率',
    ],
    dailySummaryRows
  );

  const sleepCsv = buildCsv(
    ['歸屬日期', '入睡日期', '入睡時間', '起床日期', '起床時間', '時長分鐘', '時長顯示', '睡眠分數', '來源', '更新時間'],
    [...sleep]
      .sort((a, b) => a.sleepDate.localeCompare(b.sleepDate))
      .map((r) => [
        r.sleepDate,
        r.bedDate || '',
        r.bedTime,
        r.wakeDate || '',
        r.wakeTime,
        r.durationMinutes,
        formatDuration(r.durationMinutes),
        r.quality ?? '',
        r.source || 'manual',
        r.updatedAt || '',
      ])
  );

  const focusCsv = buildCsv(
    ['ID', '日期', '記錄時間', '標籤', '小時', '來源', '更新時間'],
    [...focus]
      .sort((a, b) => `${a.date} ${a.loggedAt || ''}`.localeCompare(`${b.date} ${b.loggedAt || ''}`))
      .map((r) => [r.id, r.date, r.loggedAt || '', r.tag, r.hours, r.source || 'manual', r.updatedAt || ''])
  );

  const expensesCsv = buildCsv(
    ['ID', '日期', '記錄時間', '分類', '金額(TWD)', '來源', '更新時間'],
    [...expenses]
      .sort((a, b) => `${a.date} ${a.loggedAt || ''}`.localeCompare(`${b.date} ${b.loggedAt || ''}`))
      .map((r) => [r.id, r.date, r.loggedAt || '', r.category, r.amount, r.source || 'manual', r.updatedAt || ''])
  );

  const napsCsv = buildCsv(
    ['ID', '日期', '開始時間', '結束時間', '時長分鐘', '來源', '更新時間'],
    [...naps]
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
      .map((r) => [r.id, r.date, r.startTime, r.endTime, r.durationMinutes, r.source || 'manual', r.updatedAt || ''])
  );

  const exercisesCsv = buildCsv(
    ['ID', '日期', '記錄時間', '運動類型', '分鐘數', '來源', '更新時間'],
    [...exercises]
      .sort((a, b) => `${a.date} ${a.loggedAt || ''}`.localeCompare(`${b.date} ${b.loggedAt || ''}`))
      .map((r) => [r.id, r.date, r.loggedAt || '', r.type, r.minutes, r.source || 'manual', r.updatedAt || ''])
  );

  return {
    dailySummary,
    sleep: sleepCsv,
    focus: focusCsv,
    expenses: expensesCsv,
    naps: napsCsv,
    exercises: exercisesCsv,
  };
}

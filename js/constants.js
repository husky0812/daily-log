export const APP_NAME = '作息日誌';
export const APP_VERSION = '1.0.0';
export const SCHEMA_VERSION = 1;
export const TIMEZONE = 'Asia/Taipei';
export const TZ_OFFSET = '+08:00';
export const DB_NAME = 'daily_log_pwa_db';
export const DB_VERSION = 1;

export const DEFAULT_FOCUS_TAGS = [
  '讀論文',
  '實驗／寫程式',
  '寫論文',
  '開會／指導',
  '助教／課堂',
  '其他',
];

export const DEFAULT_EXPENSE_CATEGORIES = [
  '餐飲',
  '飲料／咖啡',
  '交通',
  '生活用品',
  '研究／學習',
  '娛樂',
  '運動',
  '房租／水電',
  '其他',
];

export const DEFAULT_EXERCISE_TYPES = [
  '跑步',
  '重訓',
  '快走／散步',
  '騎車',
  '羽球',
  '籃球',
  '游泳',
  '瑜珈／伸展',
  '其他',
];

export const DEFAULT_SETTINGS = {
  focusTags: [...DEFAULT_FOCUS_TAGS],
  expenseCategories: [...DEFAULT_EXPENSE_CATEGORIES],
  exerciseTypes: [...DEFAULT_EXERCISE_TYPES],
  backupReminderDays: 7, // 0 = disabled, 7, 14, 30
  lastBackupAt: null,
  lastUsed: {
    sleepBedTime: '00:30',
    sleepWakeTime: '08:00',
    focusTag: '讀論文',
    focusHours: 1,
    expenseCategory: '餐飲',
    exerciseType: '快走／散步',
    exerciseMinutes: 30,
  },
};

export const QUICK_FOCUS_HOURS = [0.5, 1, 1.5, 2, 2.5, 3, 4];
export const QUICK_EXERCISE_MINUTES = [15, 30, 45, 60, 90];
export const QUICK_SCORE_PRESETS = [40, 60, 75, 85, 95];

export const STORE_NAMES = [
  'sleep',
  'naps',
  'focus',
  'expenses',
  'exercises',
  'energy',
  'tasks',
  'meta',
];

export const DATA_STORES = [
  'sleep',
  'naps',
  'focus',
  'expenses',
  'exercises',
  'energy',
  'tasks',
];

export const WEEKDAY_LABELS_MON = ['一', '二', '三', '四', '五', '六', '日'];
export const WEEKDAY_FULL_TW = ['週日', '週一', '週二', '週三', '週四', '週五', '週六'];

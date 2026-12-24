import dotenv from 'dotenv';

dotenv.config();

function toBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return ['1', 'true', 'yes', 'sim'].includes(value.trim().toLowerCase());
}

function toNum(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toList(value: string | undefined, fallback: string[]): string[] {
  if (!value || value.trim() === '') return fallback;
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const config = {
  dryRun: toBool(process.env.DRY_RUN, true),
  autoApprove: toBool(process.env.AUTO_APPROVE, true),

  searchKeywords: toList(process.env.SEARCH_KEYWORDS, [
    'fone bluetooth',
    'air fryer',
    'cafeteira eletrica',
    'mouse gamer',
    'smartwatch',
  ]),

  minDiscountPercent: toNum(process.env.MIN_DISCOUNT_PERCENT, 15),
  minPrice: toNum(process.env.MIN_PRICE, 25),
  maxPrice: toNum(process.env.MAX_PRICE, 1500),
  maxItemsPerKeyword: toNum(process.env.MAX_ITEMS_PER_KEYWORD, 10),
  dedupDays: toNum(process.env.DEDUP_DAYS, 7),

  sendWindowStart: toNum(process.env.SEND_WINDOW_START, 8),
  sendWindowEnd: toNum(process.env.SEND_WINDOW_END, 22),
  maxDailyMessages: toNum(process.env.MAX_DAILY_MESSAGES, 15),
  minDelayMinutes: toNum(process.env.MIN_DELAY_MINUTES, 25),
  maxDelayMinutes: toNum(process.env.MAX_DELAY_MINUTES, 55),

  cronSchedule: process.env.CRON_SCHEDULE?.trim() || '*/30 * * * *',

  ml: {
    accessToken: process.env.ML_ACCESS_TOKEN?.trim() || '',
    clientId: process.env.ML_CLIENT_ID?.trim() || '',
    clientSecret: process.env.ML_CLIENT_SECRET?.trim() || '',
    refreshToken: process.env.ML_REFRESH_TOKEN?.trim() || '',
    affiliateTag: process.env.ML_AFFILIATE_TAG?.trim() || '',
  },

  gemini: {
    apiKey: process.env.GEMINI_API_KEY?.trim() || '',
    model: process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash',
  },

  evolution: {
    apiUrl: (process.env.EVOLUTION_API_URL?.trim() || 'http://localhost:8080').replace(/\/+$/, ''),
    apiKey: process.env.EVOLUTION_API_KEY?.trim() || '',
    instanceName: process.env.EVOLUTION_INSTANCE_NAME?.trim() || 'grupo_descontos',
    targetId: process.env.WHATSAPP_TARGET_ID?.trim() || '',
  },

  dbPath: process.env.DB_PATH?.trim() || 'data/ofertas.db',
};

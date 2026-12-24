import { config } from '../config.js';
import { db } from '../db/database.js';
import type { RawProduct } from '../types.js';

interface MLSearchItem {
  id: string;
  title: string;
  price: number;
  original_price?: number | null;
  permalink: string;
  thumbnail?: string;
  condition?: string;
  shipping?: {
    free_shipping?: boolean;
  };
  installments?: {
    quantity?: number;
    amount?: number;
  } | null;
}

interface MLSearchResponse {
  results?: MLSearchItem[];
}

interface MLTokenResponse {
  access_token?: string;
}

function calcDiscount(price: number, originalPrice: number | null): number {
  if (!originalPrice || originalPrice <= price || originalPrice <= 0) return 0;
  return Math.round(((originalPrice - price) / originalPrice) * 1000) / 10;
}

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function buildAffiliateUrl(permalink: string): string {
  const tag = config.ml.affiliateTag;
  if (!tag) return permalink;

  try {
    const url = new URL(permalink);
    if (tag.includes('=')) {
      const [key, val] = tag.split('=');
      if (key && val) url.searchParams.set(key.trim(), val.trim());
    } else {
      url.searchParams.set('matt_tool', tag);
    }
    return url.toString();
  } catch {
    return permalink;
  }
}

export function scoreProduct(product: RawProduct): number {
  let score = 0;
  score += Math.min(product.discountPercent * 2, 60);
  if (product.freeShipping) score += 20;
  if (product.condition === 'new') score += 10;
  if (product.thumbnail) score += 5;
  if (product.price >= 50 && product.price <= 500) score += 5;
  return Math.round(score * 10) / 10;
}

async function getAccessToken(): Promise<string | null> {
  if (config.ml.accessToken) return config.ml.accessToken;

  const { clientId, clientSecret, refreshToken } = config.ml;
  if (!clientId || !clientSecret || !refreshToken) return null;

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  });

  const res = await fetch('https://api.mercadolibre.com/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) {
    console.warn(`[Hunter] Falha ao renovar token OAuth ML (${res.status}).`);
    return null;
  }

  const data = (await res.json()) as MLTokenResponse;
  return data.access_token ?? null;
}

async function searchViaOfficialApi(keyword: string, token: string): Promise<RawProduct[]> {
  const url = new URL('https://api.mercadolibre.com/sites/MLB/search');
  url.searchParams.set('q', keyword);
  url.searchParams.set('limit', String(config.maxItemsPerKeyword));
  url.searchParams.set('sort', 'relevance');

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`ML API ${res.status}: ${text.slice(0, 180)}`);
  }

  const data = (await res.json()) as MLSearchResponse;
  const items = data.results ?? [];

  return items.map((item) => {
    const originalPrice = item.original_price ?? null;
    const discountPercent = calcDiscount(item.price, originalPrice);
    const thumbnail = item.thumbnail ? item.thumbnail.replace('I.jpg', 'O.jpg') : null;
    const installmentsText =
      item.installments?.quantity && item.installments?.amount
        ? `${item.installments.quantity}x de R$ ${formatBRL(item.installments.amount)}`
        : null;

    return {
      externalId: item.id,
      title: item.title,
      price: item.price,
      originalPrice,
      discountPercent,
      permalink: item.permalink,
      thumbnail,
      condition: item.condition ?? 'new',
      freeShipping: Boolean(item.shipping?.free_shipping),
      installmentsText,
      keyword,
      source: 'ml_api',
    };
  });
}

function parseOfertasFromHtml(html: string, keyword: string): RawProduct[] {
  const products: RawProduct[] = [];
  // Extrai blocos JSON embutidos em <script> quando disponíveis na página pública
  const matches = html.matchAll(
    /"id"\s*:\s*"(MLB\d{6,14})"\s*,\s*"title"\s*:\s*"([^"]+)"[\s\S]{0,600}?"price"\s*:\s*(\d+(?:\.\d+)?)/g,
  );

  const seen = new Set<string>();
  for (const match of matches) {
    const externalId = match[1];
    if (seen.has(externalId)) continue;
    seen.add(externalId);

    const title = match[2].replace(/\\u002F/g, '/').replace(/\\"/g, '"');
    const price = Number(match[3]);
    if (!Number.isFinite(price) || price <= 0) continue;

    products.push({
      externalId,
      title,
      price,
      originalPrice: null,
      discountPercent: 0,
      permalink: `https://produto.mercadolivre.com.br/${externalId.replace('MLB', 'MLB-')}`,
      thumbnail: null,
      condition: 'new',
      freeShipping: false,
      installmentsText: null,
      keyword,
      source: 'ml_web',
    });

    if (products.length >= config.maxItemsPerKeyword) break;
  }

  return products;
}

async function searchViaPublicPage(keyword: string): Promise<RawProduct[]> {
  const slug = encodeURIComponent(keyword.trim().replace(/\s+/g, '-'));
  const url = `https://lista.mercadolivre.com.br/${slug}`;

  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept-Language': 'pt-BR,pt;q=0.9',
      Accept: 'text/html,application/xhtml+xml',
    },
  });

  if (!res.ok) {
    throw new Error(`ML Web ${res.status}: página indisponível para coleta automática.`);
  }

  const html = await res.text();
  if (/captcha|account-verification|suspicious/i.test(html) && !html.includes('MLB')) {
    throw new Error('ML Web retornou verificação/anti-bot. Configure ML_ACCESS_TOKEN (OAuth) no .env.');
  }

  return parseOfertasFromHtml(html, keyword);
}

export interface HuntSummary {
  fetched: number;
  accepted: number;
  skippedDuplicate: number;
  skippedFilter: number;
  errors: string[];
}

export async function runHunter(): Promise<HuntSummary> {
  const summary: HuntSummary = {
    fetched: 0,
    accepted: 0,
    skippedDuplicate: 0,
    skippedFilter: 0,
    errors: [],
  };

  const token = await getAccessToken();
  if (!token) {
    console.log(
      '[Hunter] Sem ML_ACCESS_TOKEN configurado — tentando leitura pública de respaldo (para dados completos com desconto e imagem, configure OAuth do Mercado Livre no .env).',
    );
  }

  for (const keyword of config.searchKeywords) {
    let items: RawProduct[] = [];

    try {
      if (token) {
        items = await searchViaOfficialApi(keyword, token);
      } else {
        items = await searchViaPublicPage(keyword);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[Hunter] Erro buscando "${keyword}": ${msg}`);
      summary.errors.push(`${keyword}: ${msg}`);
      continue;
    }

    summary.fetched += items.length;
    console.log(`[Hunter] "${keyword}" -> ${items.length} item(ns) encontrado(s).`);

    for (const item of items) {
      if (db.wasRecentlySeen(item.externalId, config.dedupDays)) {
        summary.skippedDuplicate++;
        continue;
      }

      const inPriceRange = item.price >= config.minPrice && item.price <= config.maxPrice;
      const meetsDiscount =
        item.source === 'ml_web' ? true : item.discountPercent >= config.minDiscountPercent;

      if (!inPriceRange || !meetsDiscount) {
        summary.skippedFilter++;
        continue;
      }

      const score = scoreProduct(item);
      const status = config.autoApprove ? 'approved' : 'pending';
      const affiliateUrl = buildAffiliateUrl(item.permalink);

      db.insertOffer(item, score, status, affiliateUrl);
      summary.accepted++;
    }
  }

  return summary;
}

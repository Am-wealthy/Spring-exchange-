import { PortalNewsArticle, SchoolNewsItem } from '../types';
import { sortGozypolyNews } from './newsSections';

export const PORTAL_NEWS_CACHE_KEY = 'ws_church_portal_news_swr_v2';
export const GOZYPOLY_NEWS_CACHE_KEY = 'gpc_gozypoly_news_swr_v1';
export const NEWS_SWR_TTL_MS = 5 * 60 * 1000;

export interface CachedNewsEnvelope<T> {
  items: T[];
  lastUpdated: string | null;
  cachedAt: number;
}

export function isNewsCacheFresh(cachedAt: number, nowMs = Date.now(), ttlMs = NEWS_SWR_TTL_MS): boolean {
  if (!Number.isFinite(cachedAt) || cachedAt <= 0) return false;
  return nowMs - cachedAt <= ttlMs;
}

export function filterValidPortalNewsCache(raw: unknown): CachedNewsEnvelope<PortalNewsArticle> | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<CachedNewsEnvelope<PortalNewsArticle>>;
  if (!Array.isArray(parsed.items)) return null;

  const validItems = parsed.items.filter(
    (item): item is PortalNewsArticle =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof item.id === 'string' &&
      item.id.length > 0 &&
      typeof item.headline === 'string' &&
      item.headline.trim().length > 0
  );

  return {
    items: validItems.slice(0, 30),
    lastUpdated: typeof parsed.lastUpdated === 'string' ? parsed.lastUpdated : null,
    cachedAt: typeof parsed.cachedAt === 'number' ? parsed.cachedAt : 0,
  };
}

export function filterValidSchoolNewsCache(raw: unknown): CachedNewsEnvelope<SchoolNewsItem> | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as Partial<CachedNewsEnvelope<SchoolNewsItem>>;
  if (!Array.isArray(parsed.items)) return null;

  const validItems = parsed.items.filter(
    (item): item is SchoolNewsItem =>
      Boolean(item) &&
      typeof item === 'object' &&
      ((typeof item.id === 'string' && item.id.length > 0) || typeof item.id === 'number') &&
      typeof item.title === 'string' &&
      item.title.trim().length > 0
  );

  return {
    items: sortGozypolyNews(validItems).slice(0, 30),
    lastUpdated: typeof parsed.lastUpdated === 'string' ? parsed.lastUpdated : null,
    cachedAt: typeof parsed.cachedAt === 'number' ? parsed.cachedAt : 0,
  };
}

export function loadCachedPortalNews(): CachedNewsEnvelope<PortalNewsArticle> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PORTAL_NEWS_CACHE_KEY);
    return raw ? filterValidPortalNewsCache(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveCachedPortalNews(items: readonly PortalNewsArticle[], lastUpdated: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CachedNewsEnvelope<PortalNewsArticle> = {
      items: [...items].slice(0, 30),
      lastUpdated,
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(PORTAL_NEWS_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
}

export function loadCachedSchoolNews(): CachedNewsEnvelope<SchoolNewsItem> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(GOZYPOLY_NEWS_CACHE_KEY);
    return raw ? filterValidSchoolNewsCache(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveCachedSchoolNews(items: readonly SchoolNewsItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CachedNewsEnvelope<SchoolNewsItem> = {
      items: sortGozypolyNews([...items]).slice(0, 30),
      lastUpdated: new Date().toISOString(),
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(GOZYPOLY_NEWS_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota errors
  }
}

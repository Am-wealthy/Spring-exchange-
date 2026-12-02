import { MARKET_LISTINGS_CACHE_KEY } from './marketFeedCache';
import { GOZYPOLY_NEWS_CACHE_KEY, PORTAL_NEWS_CACHE_KEY } from './newsCache';
import { CAMPUS_VIDEOS_CACHE_KEY } from './videoFeedCache';

export const ACCOUNT_DELETE_CONFIRMATION_WORD = 'DELETE';

export function isAccountDeletionConfirmed(input: string): boolean {
  return (input || '').trim().toUpperCase() === ACCOUNT_DELETE_CONFIRMATION_WORD;
}

export function getOfflineFeedCacheKeys(): string[] {
  return [
    MARKET_LISTINGS_CACHE_KEY,
    PORTAL_NEWS_CACHE_KEY,
    GOZYPOLY_NEWS_CACHE_KEY,
    CAMPUS_VIDEOS_CACHE_KEY,
  ];
}

export function clearOfflineFeedCaches(): number {
  if (typeof window === 'undefined') return 0;
  let cleared = 0;
  for (const key of getOfflineFeedCacheKeys()) {
    try {
      if (window.localStorage.getItem(key) !== null) {
        cleared += 1;
      }
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage access errors
    }
  }
  return cleared;
}

import { Listing } from '../types';
import { sortListingsPromotedFirst } from './marketplace';
import { filterByRegisteredCreator, isValidUuid } from './registeredContent';
import {
  PublicProfileRow,
  SupabaseProductRow,
  SupabaseSkillRow,
  mapSupabaseProductToListing,
  mapSupabaseSkillToListing,
} from './supabaseMappers';

export const MARKET_LISTINGS_CACHE_KEY = 'gpc_market_listings_v1';
const MAX_CACHED_LISTINGS = 40;

/**
 * Validates and deduplicates cached market listings so only real,
 * registered-creator UUID-backed listings can ever hydrate from storage.
 */
export function filterValidCachedListings(raw: unknown): Listing[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const valid: Listing[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Listing;
    const uuidCandidate = item.dbUuid || item.id;
    if (!isValidUuid(uuidCandidate)) continue;
    if (!isValidUuid(item.sellerId)) continue;
    if (typeof item.title !== 'string' || item.title.trim().length === 0) continue;
    const numericPrice = Number(item.price);
    if (!Number.isFinite(numericPrice) || numericPrice < 0) continue;
    if (seenIds.has(item.id)) continue;

    seenIds.add(item.id);
    valid.push(item);
    if (valid.length >= MAX_CACHED_LISTINGS) break;
  }

  return sortListingsPromotedFirst(valid);
}

/**
 * Builds deduplicated, promoted-sorted marketplace listings from raw Supabase
 * product + skill rows and registered creator profiles.
 */
export function buildMarketListingsFromRows(params: {
  prodRows: readonly SupabaseProductRow[];
  skillRows: readonly SupabaseSkillRow[];
  profileById: ReadonlyMap<string, PublicProfileRow>;
  promotedTargets?: ReadonlySet<string>;
}): Listing[] {
  const { prodRows, skillRows, profileById, promotedTargets } = params;
  const registeredProds = filterByRegisteredCreator(
    prodRows,
    (p) => p.seller_id,
    profileById
  );
  const registeredSkills = filterByRegisteredCreator(
    skillRows,
    (s) => s.provider_id,
    profileById
  );

  const mappedProducts = registeredProds.map((p) =>
    mapSupabaseProductToListing(
      p,
      profileById.get(p.seller_id),
      Boolean(promotedTargets?.has(p.id))
    )
  );
  const mappedSkills = registeredSkills.map((s) =>
    mapSupabaseSkillToListing(s, profileById.get(s.provider_id))
  );

  const seenIds = new Set<string>();
  const deduped = [...mappedProducts, ...mappedSkills].filter((item) => {
    if (seenIds.has(item.id)) return false;
    seenIds.add(item.id);
    return true;
  });

  return sortListingsPromotedFirst(deduped);
}

/**
 * Applies approved ad promotion targets onto already-rendered listings
 * without waiting on ads before first market paint.
 */
export function applyPromotedTargetsToListings(
  listings: readonly Listing[],
  promotedTargets: ReadonlySet<string>
): Listing[] {
  if (promotedTargets.size === 0) {
    return [...listings];
  }
  const updated = listings.map((item) => {
    const promoted =
      item.isPromoted ||
      promotedTargets.has(item.id) ||
      (item.dbUuid ? promotedTargets.has(item.dbUuid) : false);
    return promoted === Boolean(item.isPromoted) ? item : { ...item, isPromoted: promoted };
  });
  return sortListingsPromotedFirst(updated);
}

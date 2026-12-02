import { PublicProfileRow } from './supabaseMappers';
import { StudentOrder } from '../types';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Collects unique valid creator UUIDs that are not yet present in `profileById`.
 */
export function collectMissingProfileIds(
  creatorIds: Array<string | null | undefined>,
  profileById: ReadonlyMap<string, PublicProfileRow>
): string[] {
  const missing = new Set<string>();
  for (const id of creatorIds) {
    if (isValidUuid(id) && !profileById.has(id)) {
      missing.add(id);
    }
  }
  return Array.from(missing);
}

/**
 * Retains only records authored/posted by a real registered user in `public_profiles`.
 */
export function filterByRegisteredCreator<T>(
  rows: readonly T[],
  getCreatorId: (row: T) => string | null | undefined,
  profileById: ReadonlyMap<string, PublicProfileRow>
): T[] {
  return rows.filter((row) => {
    const creatorId = getCreatorId(row);
    return isValidUuid(creatorId) && profileById.has(creatorId);
  });
}

/**
 * Filters cached/persisted orders to genuine database-backed orders only,
 * ensuring stale demo orders from localStorage are never hydrated.
 */
export function filterRealPersistedOrders(orders: unknown): StudentOrder[] {
  if (!Array.isArray(orders)) return [];
  return orders.filter(
    (order): order is StudentOrder =>
      Boolean(order) &&
      typeof order === 'object' &&
      isValidUuid((order as StudentOrder).dbOrderUuid)
  );
}

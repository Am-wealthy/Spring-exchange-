import { SchoolNewsItem } from '../types';

export type NewsDivision = 'educational' | 'gozypoly';

export interface NewsDivisionMeta {
  id: NewsDivision;
  orderLabel: string;
  label: string;
  description: string;
}

export const DEFAULT_NEWS_DIVISION: NewsDivision = 'gozypoly';

/**
 * Primary order requested by the Wordspring portal specification:
 * First: Wordspring News (Church Admin only)
 * Second: Christian & Church News (curated church-only feed)
 */
export const NEWS_DIVISIONS: readonly NewsDivisionMeta[] = [
  {
    id: 'gozypoly',
    orderLabel: '01',
    label: 'Wordspring News',
    description: 'Official church bulletins published by Wordspring Admin only',
  },
  {
    id: 'educational',
    orderLabel: '02',
    label: 'Christian & Church News',
    description: 'Curated church, ministry, gospel, revival & faith fellowship news',
  },
];

export type GozypolyNewsCategory =
  | 'All'
  | 'Announcement'
  | 'Academics'
  | 'Hostel Notice'
  | 'SUG / Campus Event';

export const GOZYPOLY_NEWS_CATEGORIES: readonly GozypolyNewsCategory[] = [
  'All',
  'Announcement',
  'Academics',
  'Hostel Notice',
  'SUG / Campus Event',
];

export function getNewsCategoryDisplayLabel(category: string): string {
  switch (category) {
    case 'Academics':
      return 'Sermons & Teachings';
    case 'Hostel Notice':
      return 'Cell & Welfare';
    case 'SUG / Campus Event':
      return 'Church Events';
    default:
      return category;
  }
}

export function sortGozypolyNews(items: readonly SchoolNewsItem[]): SchoolNewsItem[] {
  return [...items].sort((a, b) => {
    const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
    if (pinDiff !== 0) return pinDiff;
    const tsA = Date.parse(a.publishedAt);
    const tsB = Date.parse(b.publishedAt);
    const safeA = Number.isFinite(tsA) ? tsA : 0;
    const safeB = Number.isFinite(tsB) ? tsB : 0;
    return safeB - safeA;
  });
}

export function filterGozypolyNewsByCategory(
  items: readonly SchoolNewsItem[],
  category: string
): SchoolNewsItem[] {
  if (!category || category === 'All') {
    return sortGozypolyNews(items);
  }
  const normalizedTarget = category.trim().toLowerCase();
  return sortGozypolyNews(
    items.filter((item) => (item.category || '').trim().toLowerCase() === normalizedTarget)
  );
}

export function getGozypolyCategoryCounts(
  items: readonly SchoolNewsItem[]
): Record<string, number> {
  const counts: Record<string, number> = {
    All: items.length,
    Announcement: 0,
    Academics: 0,
    'Hostel Notice': 0,
    'SUG / Campus Event': 0,
  };

  for (const item of items) {
    const cat = (item.category || '').trim();
    if (!cat) continue;
    counts[cat] = (counts[cat] || 0) + 1;
  }

  return counts;
}

export function mergePaginatedSchoolNews(
  existing: readonly SchoolNewsItem[],
  incoming: readonly SchoolNewsItem[]
): SchoolNewsItem[] {
  const seenIds = new Set<string>();
  const merged: SchoolNewsItem[] = [];

  for (const item of [...existing, ...incoming]) {
    const key = String(item.id);
    if (seenIds.has(key)) continue;
    seenIds.add(key);
    merged.push(item);
  }

  return sortGozypolyNews(merged);
}

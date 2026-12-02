import {
  AvailabilityStatus,
  CampusCategory,
  CampusZone,
  NavigationTab,
} from '../types';
import type { ProfileSubPage } from '../components/ProfileView';
import type { SelectedSellerInfo } from '../components/SellerProfileView';

export interface HistorySnapshot {
  entryId: string;
  activeTab: NavigationTab;
  profileSubPage: ProfileSubPage;
  selectedSeller: SelectedSellerInfo | null;
  selectedCategory: CampusCategory;
  selectedZone: CampusZone;
  selectedAvailability: AvailabilityStatus | 'All';
  searchQuery: string;
  deliveryOnly: boolean;
  topHustlersOnly: boolean;
  selectedListingId: string | null;
  selectedVideoId: string | null;
  openVideoWithComments: boolean;
  isCartDrawerOpen: boolean;
  isNotificationsOpen: boolean;
  isAllFlashDropsOpen: boolean;
  scrollY: number;
  rowScrolls?: Record<string, number>;
}

export function generateHistoryEntryId(now = Date.now(), rand = Math.random()): string {
  return `nav-${now.toString(36)}-${Math.floor(rand * 1e6).toString(36)}`;
}

export function createHistorySnapshot(
  partial: Partial<Omit<HistorySnapshot, 'entryId'>> & { entryId?: string } = {}
): HistorySnapshot {
  return {
    entryId: partial.entryId || generateHistoryEntryId(),
    activeTab: partial.activeTab ?? 'feed',
    profileSubPage: partial.profileSubPage ?? 'listings',
    selectedSeller: partial.selectedSeller ?? null,
    selectedCategory: partial.selectedCategory ?? 'All',
    selectedZone: partial.selectedZone ?? 'All Zones',
    selectedAvailability: partial.selectedAvailability ?? 'All',
    searchQuery: partial.searchQuery ?? '',
    deliveryOnly: partial.deliveryOnly ?? false,
    topHustlersOnly: partial.topHustlersOnly ?? false,
    selectedListingId: partial.selectedListingId ?? null,
    selectedVideoId: partial.selectedVideoId ?? null,
    openVideoWithComments: partial.openVideoWithComments ?? false,
    isCartDrawerOpen: partial.isCartDrawerOpen ?? false,
    isNotificationsOpen: partial.isNotificationsOpen ?? false,
    isAllFlashDropsOpen: partial.isAllFlashDropsOpen ?? false,
    scrollY: Number.isFinite(partial.scrollY) ? Math.max(0, Math.round(partial.scrollY!)) : 0,
    rowScrolls: partial.rowScrolls ? { ...partial.rowScrolls } : undefined,
  };
}

export function isValidHistorySnapshot(value: unknown): value is HistorySnapshot {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<HistorySnapshot>;
  return (
    typeof candidate.entryId === 'string' &&
    candidate.entryId.length > 0 &&
    typeof candidate.activeTab === 'string'
  );
}

export function areSnapshotsSamePlace(a: HistorySnapshot, b: HistorySnapshot): boolean {
  const sameSeller =
    (a.selectedSeller?.name ?? null) === (b.selectedSeller?.name ?? null);
  return (
    a.activeTab === b.activeTab &&
    a.profileSubPage === b.profileSubPage &&
    sameSeller &&
    a.selectedCategory === b.selectedCategory &&
    a.selectedZone === b.selectedZone &&
    a.selectedAvailability === b.selectedAvailability &&
    a.searchQuery === b.searchQuery &&
    a.deliveryOnly === b.deliveryOnly &&
    a.topHustlersOnly === b.topHustlersOnly &&
    a.selectedListingId === b.selectedListingId &&
    a.selectedVideoId === b.selectedVideoId &&
    a.openVideoWithComments === b.openVideoWithComments &&
    a.isCartDrawerOpen === b.isCartDrawerOpen &&
    a.isNotificationsOpen === b.isNotificationsOpen &&
    a.isAllFlashDropsOpen === b.isAllFlashDropsOpen
  );
}

export function clampScrollPosition(scrollY: number, maxScrollY = Number.MAX_SAFE_INTEGER): number {
  if (!Number.isFinite(scrollY) || scrollY <= 0) return 0;
  const safeMax = Number.isFinite(maxScrollY) && maxScrollY >= 0 ? maxScrollY : Number.MAX_SAFE_INTEGER;
  return Math.min(Math.round(scrollY), Math.round(safeMax));
}

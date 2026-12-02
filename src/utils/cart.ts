import { Listing, NavigationTab } from '../types';

export interface CartItem {
  listing: Listing;
  quantity: number;
  addedAt: string;
}

export interface WidgetPosition {
  x: number;
  y: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface WidgetDimensions {
  width: number;
  height: number;
  margin?: number;
  bottomSafe?: number;
  topSafe?: number;
}

export function canAddListingToCart(listing: Pick<Listing, 'listingType'>): boolean {
  return listing.listingType !== 'skill';
}

export function filterCartProductsOnly(items: CartItem[]): CartItem[] {
  return items.filter(
    (item) => item?.listing?.id && item?.quantity > 0 && canAddListingToCart(item.listing)
  );
}

export function addItemToCart(items: CartItem[], listing: Listing, quantity = 1): CartItem[] {
  if (!canAddListingToCart(listing)) {
    return items;
  }
  const qty = Math.max(1, Math.floor(quantity));
  const existingIndex = items.findIndex((item) => item.listing.id === listing.id);
  if (existingIndex >= 0) {
    return items.map((item, idx) =>
      idx === existingIndex ? { ...item, listing, quantity: item.quantity + qty } : item
    );
  }
  return [
    {
      listing,
      quantity: qty,
      addedAt: new Date().toISOString(),
    },
    ...items,
  ];
}

export function updateCartItemQuantity(
  items: CartItem[],
  listingId: string,
  nextQuantity: number
): CartItem[] {
  if (nextQuantity <= 0 || !Number.isFinite(nextQuantity)) {
    return items.filter((item) => item.listing.id !== listingId);
  }
  const normalized = Math.floor(nextQuantity);
  return items.map((item) =>
    item.listing.id === listingId ? { ...item, quantity: normalized } : item
  );
}

export function removeItemFromCart(items: CartItem[], listingId: string): CartItem[] {
  return items.filter((item) => item.listing.id !== listingId);
}

export function getCartTotals(items: CartItem[]): {
  totalItems: number;
  subtotalNaira: number;
  uniqueSellersCount: number;
} {
  let totalItems = 0;
  let subtotalNaira = 0;
  const sellers = new Set<string>();

  for (const item of items) {
    const qty = Math.max(0, Math.floor(item.quantity));
    totalItems += qty;
    subtotalNaira += (Number(item.listing.price) || 0) * qty;
    sellers.add(item.listing.sellerName);
  }

  return {
    totalItems,
    subtotalNaira,
    uniqueSellersCount: sellers.size,
  };
}

export function clampWidgetPosition(
  pos: WidgetPosition,
  viewport: ViewportSize,
  dims: WidgetDimensions
): WidgetPosition {
  const margin = dims.margin ?? 12;
  const topSafe = dims.topSafe ?? 72;
  const bottomSafe = dims.bottomSafe ?? 16;

  const maxX = Math.max(margin, viewport.width - dims.width - margin);
  const maxY = Math.max(topSafe, viewport.height - dims.height - bottomSafe);

  return {
    x: Math.round(Math.min(Math.max(margin, pos.x), maxX)),
    y: Math.round(Math.min(Math.max(topSafe, pos.y), maxY)),
  };
}

export function getDefaultCartPosition(
  viewport: ViewportSize,
  dims: WidgetDimensions
): WidgetPosition {
  const isMobile = viewport.width < 768;
  const x = isMobile ? 14 : 24;
  const bottomOffset = isMobile ? 84 : 28;
  return clampWidgetPosition(
    {
      x,
      y: viewport.height - dims.height - bottomOffset,
    },
    viewport,
    {
      ...dims,
      bottomSafe: isMobile ? 76 : 20,
    }
  );
}

export function isDragGesture(
  start: WidgetPosition,
  end: WidgetPosition,
  thresholdPx = 6
): boolean {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  return Math.hypot(dx, dy) > thresholdPx;
}

export function shouldShowFloatingCart(activeTab: NavigationTab): boolean {
  return activeTab === 'feed' || activeTab === 'seller';
}

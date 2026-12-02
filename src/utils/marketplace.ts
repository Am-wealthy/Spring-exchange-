import {
  Listing,
  ListingType,
  CampusCategory,
  CampusZone,
  AvailabilityStatus,
  StudentLevel,
  StudentOrder,
  OrderStatus,
  PaymentStatus,
} from '../types';

export const WORDSPRING_DEPARTMENTS: readonly string[] = [
  'Welfare & Hospitality',
  'Choir & Worship',
  'Media & Tech',
  'Ushering & Protocol',
  'Youth Fellowship',
  'Teens & Children',
  "Men's Fellowship",
  "Women's Fellowship",
  'Business & Trades',
  'Evangelism & Missions',
];

export function getCategoryDisplayLabel(category: CampusCategory | string): string {
  switch (category) {
    case 'Academic & Tech':
      return 'Books, Media & Tech';
    case 'Fashion & Thrift':
      return 'Apparel & Thrift';
    case 'Errands & Laundry':
      return 'Errands & Home Care';
    default:
      return category;
  }
}

export function getZoneDisplayLabel(zone: CampusZone | string): string {
  switch (zone) {
    case 'All Zones':
      return 'All Locations';
    case 'School Hostel':
      return 'Wordspring Sanctuary';
    case 'Main Gate':
      return 'Church Gate / Courtyard';
    case 'Off-Campus Lodges':
      return 'Home Cells & Environs';
    default:
      return zone;
  }
}

export function getAvailabilityDisplayLabel(status: AvailabilityStatus | string): string {
  switch (status) {
    case 'In Lecture Hall':
      return 'In Service';
    case 'Free Now':
      return 'Free Now';
    default:
      return status;
  }
}

export function getLevelDisplayLabel(level: StudentLevel | string): string {
  switch (level) {
    case 'ND1':
      return 'New Member';
    case 'ND2':
      return 'Adult Church';
    case 'HND1':
      return 'Youth & Young Adults';
    case 'HND2':
      return 'Workforce / Steward';
    default:
      return level;
  }
}

/**
 * Converts Naira amount to integer kobo (Squad lowest currency unit for NGN).
 */
export function nairaToKobo(amountNaira: number): number {
  if (!Number.isFinite(amountNaira) || amountNaira <= 0) {
    return 0;
  }
  return Math.round(amountNaira * 100);
}

/**
 * Converts kobo amount back to Naira.
 */
export function koboToNaira(amountKobo: number): number {
  if (!Number.isFinite(amountKobo) || amountKobo <= 0) {
    return 0;
  }
  return Math.round(amountKobo) / 100;
}

/**
 * Generates an alphanumeric Squad-compatible transaction reference.
 */
export function buildSquadTransactionRef(orderNumber: string, nowMs = Date.now()): string {
  const cleanOrder = (orderNumber || 'GPC')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  const timePart = Math.abs(Math.floor(nowMs)).toString(36).toUpperCase();
  const randPart = Math.floor(100 + Math.random() * 900).toString();
  return `${cleanOrder || 'GPC'}${timePart}${randPart}`;
}

/**
 * Checks whether a Squad transaction_status string indicates confirmed payment success.
 */
export function isSquadPaymentSuccessful(status?: string): boolean {
  if (!status) return false;
  const normalized = status.trim().toLowerCase();
  return normalized === 'success' || normalized === 'successful';
}

/**
 * Maps Squad transaction_status string to app PaymentStatus badge value.
 */
export function mapSquadStatusToPaymentStatus(status?: string): PaymentStatus {
  if (isSquadPaymentSuccessful(status)) {
    return 'Paid via Squad';
  }
  const normalized = (status || '').trim().toLowerCase();
  if (normalized === 'failed' || normalized === 'abandoned' || normalized === 'reversed') {
    return 'Payment Failed';
  }
  return 'Awaiting Squad Payment';
}

/**
 * Formats a number to Nigerian Naira currency format (e.g., ₦1,500)
 */
export function formatNaira(amount: number): string {
  if (isNaN(amount) || amount < 0) return '₦0';
  return '₦' + Math.round(amount).toLocaleString('en-NG');
}

/**
 * Normalizes a Nigerian phone number to international format (e.g. 2348012345678)
 */
export function cleanPhoneNumber(phone: string): string {
  let cleaned = phone.replace(/\D/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '234' + cleaned.substring(1);
  } else if (cleaned.startsWith('234')) {
    // already starts with 234
  } else if (cleaned.length === 10) {
    cleaned = '234' + cleaned;
  }
  return cleaned;
}

/**
 * Calculates integer percentage discount between original price and lower flash drop price
 */
export function calculateDiscountPercent(originalPrice: number, salePrice: number): number {
  if (
    !Number.isFinite(originalPrice) ||
    !Number.isFinite(salePrice) ||
    originalPrice <= 0 ||
    salePrice <= 0 ||
    salePrice >= originalPrice
  ) {
    return 0;
  }
  return Math.round(((originalPrice - salePrice) / originalPrice) * 100);
}

/**
 * Validates that Flash Drop original price is higher than the discounted flash price
 */
export function validateFlashDropPrices(
  originalPrice: number,
  flashPrice: number
): { valid: boolean; message?: string } {
  if (!Number.isFinite(originalPrice) || originalPrice <= 0) {
    return { valid: false, message: 'Enter the normal/original price in ₦.' };
  }
  if (!Number.isFinite(flashPrice) || flashPrice <= 0) {
    return { valid: false, message: 'Enter the lower Flash Drop price in ₦.' };
  }
  if (flashPrice >= originalPrice) {
    return {
      valid: false,
      message: 'Flash Drop price must be lower than the original price so the slashed discount is shown.',
    };
  }
  return { valid: true };
}

/**
 * Validates that a buyer entered a well-explained Wordspring delivery/meetup location
 */
export function validateDetailedLocation(location: string): {
  valid: boolean;
  message?: string;
} {
  const trimmed = location.trim();
  if (trimmed.length < 12) {
    return {
      valid: false,
      message: 'Please explain your delivery/meetup location clearly (street, estate, home cell, or church pickup spot).',
    };
  }
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount < 3) {
    return {
      valid: false,
      message: 'Include at least 3 descriptive words (e.g. "Main Sanctuary Gate beside Welcome Desk").',
    };
  }
  return { valid: true };
}

/**
 * Derives a clean display name from a Gmail address when a user selects their email
 */
export function formatStudentEmailName(email: string): string {
  const local = email.split('@')[0] || 'Member';
  const parts = local
    .replace(/[._-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'Member';
  return parts
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join(' ');
}

/**
 * Generates a pre-filled WhatsApp message link (legacy helper kept for compatibility)
 */
export function generateWhatsAppLink(params: {
  whatsappNumber: string;
  sellerName: string;
  title: string;
  price: number;
  locationDetails?: string;
  listingType?: ListingType;
}): string {
  const phone = cleanPhoneNumber(params.whatsappNumber);
  const formattedPrice = formatNaira(params.price);
  const actionVerb = params.listingType === 'skill' ? 'book this service' : 'order this item';
  const message = `Hello ${params.sellerName}! 👋 I saw "${params.title}" (${formattedPrice}) on Spring Market.\n\nI would like to ${actionVerb} around ${params.locationDetails || 'Wordspring'}. Is it available now?`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

/**
 * Generates a pre-filled WhatsApp link for a Flash Drop
 */
export function generateFlashDropWhatsAppLink(params: {
  whatsappNumber: string;
  sellerName: string;
  title: string;
  price: number;
  location: string;
}): string {
  const phone = cleanPhoneNumber(params.whatsappNumber);
  const formattedPrice = formatNaira(params.price);
  const message = `Hi ${params.sellerName}! 🔥 I saw your Flash Drop "${params.title}" (${formattedPrice}) at ${params.location} on Spring Market. Please hold one for me!`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

/**
 * Generates a pre-filled WhatsApp link to follow up on an active church member order
 */
export function generateOrderWhatsAppFollowupLink(order: StudentOrder, isSellerView = false): string {
  if (isSellerView) {
    const phone = cleanPhoneNumber(order.buyerPhone);
    const noun = order.listingType === 'skill' ? 'booking' : 'order';
    const message = `Hi ${order.buyerName}! 👋 Regarding your Spring Market ${noun} #${order.orderNumber} for "${order.listingTitle}" (${formatNaira(order.price)}).\n\nCurrent status: ${order.status}. Delivery/meetup at ${order.deliveryLocation}.`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  }

  const phone = cleanPhoneNumber(order.sellerPhone);
  const noun = order.listingType === 'skill' ? 'booking' : 'order';
  const message = `Hi ${order.sellerName}! 👋 Following up on my Spring Market ${noun} #${order.orderNumber} for "${order.listingTitle}" (${formatNaira(order.price)}).\n\nCurrent status is: ${order.status}.\nPlease let me know when it's arriving at ${order.deliveryLocation}!`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

/**
 * Returns numeric progress index (1-3) for order tracking bar
 */
export function getOrderStatusStep(status: OrderStatus): number {
  switch (status) {
    case 'Order Placed':
      return 1;
    case 'Confirm and Preparing':
      return 2;
    case 'Delivered':
    case 'Disputed':
    case 'Refunded':
      return 3;
    default:
      return 1;
  }
}

/**
 * Returns the next logical order status for vendor processing
 */
export function getNextOrderStatus(status: OrderStatus): {
  nextStatus: OrderStatus | null;
  actionLabel: string;
  defaultNote: string;
} {
  switch (status) {
    case 'Order Placed':
      return {
        nextStatus: 'Confirm and Preparing',
        actionLabel: 'Confirm',
        defaultNote: 'Order confirmed! Preparing your order now.',
      };
    case 'Confirm and Preparing':
      return {
        nextStatus: 'Delivered',
        actionLabel: 'Delivered',
        defaultNote: 'Order delivered — please confirm receipt to release escrow.',
      };
    case 'Disputed':
      return {
        nextStatus: null,
        actionLabel: 'Dispute Under Church Admin Review',
        defaultNote: 'This transaction is under Church Admin dispute review.',
      };
    case 'Refunded':
      return {
        nextStatus: null,
        actionLabel: 'Refunded',
        defaultNote: 'Order refunded by Church Admin.',
      };
    case 'Delivered':
    default:
      return {
        nextStatus: null,
        actionLabel: 'Delivered',
        defaultNote: 'Delivered! Buyer can confirm receipt or open a dispute.',
      };
  }
}

export const ESCROW_AUTO_RELEASE_HOURS = 24;
export const ESCROW_AUTO_RELEASE_MS = ESCROW_AUTO_RELEASE_HOURS * 60 * 60 * 1000;

export function computeAutoReleaseDeadlineIso(deliveredAtIso: string): string {
  const parsed = Date.parse(deliveredAtIso);
  const baseMs = Number.isFinite(parsed) ? parsed : Date.now();
  return new Date(baseMs + ESCROW_AUTO_RELEASE_MS).toISOString();
}

export function formatCountdownDuration(remainingMs: number): string {
  const safeSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const seconds = safeSeconds % 60;
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

export interface OrderEscrowCountdown {
  isActive: boolean;
  isExpired: boolean;
  remainingMs: number;
  formattedRemaining: string;
  autoReleaseAtIso: string | null;
}

export function getOrderEscrowCountdown(
  order: Pick<StudentOrder, 'status' | 'dbStatus' | 'dispute' | 'deliveredAt' | 'autoReleaseAt' | 'updatedAt'>,
  nowMs: number = Date.now()
): OrderEscrowCountdown {
  if (
    order.status !== 'Delivered' ||
    order.dbStatus === 'completed' ||
    order.dbStatus === 'disputed' ||
    order.dbStatus === 'refunded' ||
    Boolean(order.dispute)
  ) {
    return {
      isActive: false,
      isExpired: false,
      remainingMs: 0,
      formattedRemaining: '00h 00m 00s',
      autoReleaseAtIso: null,
    };
  }

  const resolvedDeadlineIso = order.autoReleaseAt
    ? order.autoReleaseAt
    : order.deliveredAt
    ? computeAutoReleaseDeadlineIso(order.deliveredAt)
    : order.updatedAt
    ? computeAutoReleaseDeadlineIso(order.updatedAt)
    : null;

  if (!resolvedDeadlineIso) {
    return {
      isActive: false,
      isExpired: false,
      remainingMs: 0,
      formattedRemaining: '00h 00m 00s',
      autoReleaseAtIso: null,
    };
  }

  const deadlineMs = Date.parse(resolvedDeadlineIso);
  if (!Number.isFinite(deadlineMs)) {
    return {
      isActive: false,
      isExpired: false,
      remainingMs: 0,
      formattedRemaining: '00h 00m 00s',
      autoReleaseAtIso: null,
    };
  }

  const rawRemaining = deadlineMs - nowMs;
  const remainingMs = Math.max(0, rawRemaining);
  const isExpired = rawRemaining <= 0;

  return {
    isActive: true,
    isExpired,
    remainingMs,
    formattedRemaining: formatCountdownDuration(remainingMs),
    autoReleaseAtIso: new Date(deadlineMs).toISOString(),
  };
}

export function shouldAutoReleaseOrder(
  order: Pick<StudentOrder, 'status' | 'dbStatus' | 'dispute' | 'deliveredAt' | 'autoReleaseAt' | 'updatedAt'>,
  nowMs: number = Date.now()
): boolean {
  const countdown = getOrderEscrowCountdown(order, nowMs);
  return countdown.isActive && countdown.isExpired;
}

/**
 * Dispute and Confirm Delivery buttons are visible to the buyer ONLY when
 * the order status is on 'Delivered' (and not yet completed/escrow-released).
 */
export function canShowBuyerOrderActions(
  order: Pick<StudentOrder, 'status' | 'dbStatus' | 'dispute'>,
  isIncoming: boolean
): boolean {
  if (isIncoming) return false;
  if (order.status !== 'Delivered') return false;
  if (order.dbStatus === 'completed') return false;
  if (order.dispute) return false;
  return true;
}

/**
 * Splits orders into the signed-in/guest student's own purchases, incoming store orders,
 * and computes the active (unfinished) order badge count.
 */
export function getUserOrderBuckets(
  orders: StudentOrder[],
  profile: { id?: string; name?: string; email?: string }
): {
  myPurchases: StudentOrder[];
  incomingStoreOrders: StudentOrder[];
  activeOrdersCount: number;
} {
  const normalizedId = (profile.id || '').trim();
  const normalizedName = (profile.name || '').trim().toLowerCase();
  const normalizedEmail = (profile.email || '').trim().toLowerCase();

  const matchesIdentity = (userId?: string, name?: string, email?: string) => {
    if (normalizedId && userId && userId.trim() === normalizedId) {
      return true;
    }
    const targetName = (name || '').trim().toLowerCase();
    const targetEmail = (email || '').trim().toLowerCase();
    const emailMatch = Boolean(normalizedEmail && targetEmail && targetEmail === normalizedEmail);
    const nameMatch = Boolean(
      normalizedName &&
        normalizedName !== 'guest student' &&
        normalizedName !== 'guest member' &&
        targetName &&
        targetName === normalizedName
    );
    return emailMatch || nameMatch;
  };

  const myPurchases = orders.filter((o) => matchesIdentity(o.buyerId, o.buyerName, o.buyerEmail));
  const incomingStoreOrders = orders.filter((o) =>
    matchesIdentity(o.sellerId, o.sellerName, o.sellerEmail)
  );

  const seenIds = new Set<string>();
  let activeOrdersCount = 0;
  for (const order of [...myPurchases, ...incomingStoreOrders]) {
    if (seenIds.has(order.id)) continue;
    seenIds.add(order.id);
    if (order.dbStatus !== 'completed' && order.status !== 'Refunded') {
      activeOrdersCount++;
    }
  }

  return { myPurchases, incomingStoreOrders, activeOrdersCount };
}

/**
 * Places Supa Admin-promoted ("First-List") products strictly first in marketplace feeds.
 */
export function sortListingsPromotedFirst(listings: Listing[]): Listing[] {
  return [...listings].sort((a, b) => {
    const aPromoted = a.isPromoted ? 1 : 0;
    const bPromoted = b.isPromoted ? 1 : 0;
    if (aPromoted !== bPromoted) {
      return bPromoted - aPromoted;
    }
    const aRank = a.priorityRank ?? 0;
    const bRank = b.priorityRank ?? 0;
    if (aRank !== bRank) {
      return bRank - aRank;
    }
    return 0;
  });
}

/**
 * Pure filter logic for listings search and filter criteria
 */
export function filterListings(
  listings: Listing[],
  filters: {
    category?: CampusCategory;
    zone?: CampusZone;
    availability?: AvailabilityStatus | 'All';
    searchQuery?: string;
    deliveryOnly?: boolean;
    topHustlersOnly?: boolean;
  }
): Listing[] {
  const {
    category = 'All',
    zone = 'All Zones',
    availability = 'All',
    searchQuery = '',
    deliveryOnly = false,
    topHustlersOnly = false,
  } = filters;

  const normalizedQuery = searchQuery.trim().toLowerCase();

  return listings.filter((item) => {
    if (category !== 'All' && item.category !== category) {
      return false;
    }

    if (zone !== 'All Zones' && item.zone !== zone) {
      return false;
    }

    if (availability !== 'All' && item.availability !== availability) {
      return false;
    }

    if (deliveryOnly && !item.deliveryAvailable) {
      return false;
    }

    if (topHustlersOnly && !item.isTopHustler) {
      return false;
    }

    if (normalizedQuery) {
      const matchTitle = item.title.toLowerCase().includes(normalizedQuery);
      const matchSeller = item.sellerName.toLowerCase().includes(normalizedQuery);
      const matchDept = item.department.toLowerCase().includes(normalizedQuery);
      const matchLocation = item.locationDetails.toLowerCase().includes(normalizedQuery);
      const matchCategory = item.category.toLowerCase().includes(normalizedQuery);
      const matchTags = item.tags.some((t) => t.toLowerCase().includes(normalizedQuery));
      const matchDesc = item.description.toLowerCase().includes(normalizedQuery);

      if (
        !matchTitle &&
        !matchSeller &&
        !matchDept &&
        !matchLocation &&
        !matchCategory &&
        !matchTags &&
        !matchDesc
      ) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Smart Spring Market copy expansion helper (used both on server and as reliable fallback)
 */
export function generateCampusBioFallback(
  roughNote: string,
  title?: string,
  category?: string
): string {
  const cleaned = roughNote.trim();

  const categoryHooks: Record<string, string> = {
    'Food & Snacks':
      'Freshly prepared with care and top hygiene for the Wordspring family! Delicious, wholesome, and delivered ready for Sunday fellowship or home cell pickup.',
    'Hair & Beauty':
      'Neat, gentle, and service-ready styling with warm hospitality! Thoughtful consultations and member-friendly rates.',
    'Academic & Tech':
      'Reliable turnaround time for books, media, printing, and tech support! Clean, dependable work served with excellence.',
    'Fashion & Thrift':
      'Handpicked quality apparel and accessories in prime condition! Dress sharp for Sunday worship and special occasions at fair prices.',
    'Errands & Laundry':
      'Dependable, prompt, and trustworthy Wordspring errand & home care runner. Focus on ministry and family while we handle the runs!',
  };

  const hook =
    (category && categoryHooks[category]) ||
    'High quality, member-friendly pricing, and dependable service tailored for the Wordspring church family!';

  return `✨ ${title || 'Spring Market Spotlight'}: ${cleaned ? cleaned : 'Trusted Wordspring member offering verified on Spring Market.'}

🙏 Why Wordspring Members Love This:
• ${hook}
• Direct marketplace ordering with live order tracking & church/home delivery.
• Honest community pricing with zero hidden charges.

📲 Tap "Order Now" or "Book Service" right on Spring Market to reserve yours before stock runs out!`;
}

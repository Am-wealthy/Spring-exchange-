export type OrderLifecycleStatus =
  | 'paid'
  | 'preparing'
  | 'ready_for_pickup'
  | 'shipped'
  | 'delivered_by_vendor'
  | 'completed'
  | 'disputed'
  | 'refunded';

/**
 * Strict input allow-listing to prevent Mass Assignment attacks.
 * Only explicitly enumerated keys are copied from untrusted req.body.
 */
export function pickAllowedFields<T extends Record<string, unknown>>(
  source: unknown,
  allowedKeys: readonly string[]
): Partial<T> {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return {};
  }
  const input = source as Record<string, unknown>;
  const sanitized: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined) {
      sanitized[key] = input[key];
    }
  }
  return sanitized as Partial<T>;
}

/**
 * Detects any client attempt to inject privileged roles during public signup.
 */
export function hasForbiddenRoleElevation(source: unknown): boolean {
  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    return false;
  }
  const obj = source as Record<string, unknown>;
  if (typeof obj.role === 'string') {
    const normalized = obj.role.trim().toLowerCase();
    if (
      normalized === 'admin' ||
      normalized === 'school_admin' ||
      normalized === 'super_admin' ||
      normalized === 'supa_admin'
    ) {
      return true;
    }
  }
  if (
    obj.isAdmin === true ||
    obj.is_admin === true ||
    obj.isSuperAdmin === true ||
    obj.is_super_admin === true
  ) {
    return true;
  }
  return false;
}

/**
 * Strips HTML tags, script payloads, inline event handlers, and control chars
 * to prevent Stored XSS on comments, product descriptions, and news posts.
 */
export function sanitizePlainText(input: unknown, maxLength: number): string {
  if (typeof input !== 'string') {
    return '';
  }
  let cleaned = input
    // Remove <script>...</script> and <style>...</style> blocks completely
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    // Strip all remaining HTML/XML tags
    .replace(/<[^>]*>/g, '')
    // Strip javascript: / vbscript: / data:text/html protocols
    .replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, '')
    // Remove null bytes and non-printable control characters (keep newlines/tabs)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();

  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength).trim();
  }
  return cleaned;
}

export function validateWalletFundAmount(amountNaira: unknown): {
  valid: boolean;
  amountNaira: number;
  amountKobo: number;
  error?: string;
} {
  const num = Number(amountNaira);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return { valid: false, amountNaira: 0, amountKobo: 0, error: 'Amount must be a valid number.' };
  }
  if (num < 100) {
    return {
      valid: false,
      amountNaira: 0,
      amountKobo: 0,
      error: 'Minimum wallet funding amount is ₦100.',
    };
  }
  if (num > 5_000_000) {
    return {
      valid: false,
      amountNaira: 0,
      amountKobo: 0,
      error: 'Maximum single wallet funding transaction is ₦5,000,000.',
    };
  }
  const amountKobo = Math.round(num * 100);
  return { valid: true, amountNaira: num, amountKobo };
}

export interface ValidatedProductInput {
  title: string;
  description: string;
  category: string;
  priceKobo: number;
  stockQuantity: number;
  isFlashDrop: boolean;
  flashPriceKobo: number | null;
  flashStock: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  zone: string;
  locationDetails: string;
  imageUrl: string | null;
}

export function validateProductPayload(raw: unknown): {
  valid: boolean;
  data?: ValidatedProductInput;
  error?: string;
} {
  const allowed = pickAllowedFields<Record<string, unknown>>(raw, [
    'title',
    'description',
    'category',
    'price',
    'original_price',
    'originalPrice',
    'stock_quantity',
    'stockQuantity',
    'is_flash_drop',
    'isFlashDrop',
    'flash_price',
    'flashPrice',
    'flash_stock',
    'flashStock',
    'duration_minutes',
    'durationMinutes',
    'starts_at',
    'startsAt',
    'ends_at',
    'endsAt',
    'zone',
    'location_details',
    'locationDetails',
    'image_url',
    'imageUrl',
  ]);

  const title = sanitizePlainText(allowed.title, 140);
  const description = sanitizePlainText(allowed.description, 1500);
  const category = sanitizePlainText(allowed.category || 'Food & Snacks', 60);
  const zone = sanitizePlainText(allowed.zone || 'School Hostel', 60);
  const locationDetails = sanitizePlainText(
    allowed.location_details ?? allowed.locationDetails ?? 'Wordspring Pickup',
    200
  );

  if (title.length < 3) {
    return { valid: false, error: 'Product title must be at least 3 characters.' };
  }
  if (description.length < 5) {
    return { valid: false, error: 'Product description must be at least 5 characters.' };
  }

  const isFlashDrop = Boolean(allowed.is_flash_drop ?? allowed.isFlashDrop ?? false);
  const priceNaira = Number(allowed.original_price ?? allowed.originalPrice ?? allowed.price);
  if (!Number.isFinite(priceNaira) || priceNaira <= 0) {
    return {
      valid: false,
      error: isFlashDrop
        ? 'original_price must be greater than 0.'
        : 'Product price must be greater than 0.',
    };
  }

  const stockRaw = allowed.stock_quantity ?? allowed.stockQuantity ?? (isFlashDrop ? 10 : undefined);
  const stockQuantity = Number(stockRaw);
  if (!Number.isInteger(stockQuantity) || stockQuantity < 1) {
    return { valid: false, error: 'stock_quantity must be an integer >= 1.' };
  }

  let flashPriceKobo: number | null = null;
  let flashStock: number | null = null;
  let startsAt: Date | null = null;
  let endsAt: Date | null = null;

  if (isFlashDrop) {
    const flashPriceNaira = Number(allowed.flash_price ?? allowed.flashPrice);
    if (!Number.isFinite(flashPriceNaira) || flashPriceNaira <= 0) {
      return { valid: false, error: 'Flash Drop requires flash_price > 0.' };
    } else if (flashPriceNaira >= priceNaira) {
      return {
        valid: false,
        error: 'flash_price must be strictly lower than original_price to prevent fake discounts.',
      };
    }

    const fStockRaw = allowed.flash_stock ?? allowed.flashStock ?? stockQuantity;
    const fStock = Number(fStockRaw);
    if (!Number.isInteger(fStock) || fStock < 1 || fStock > stockQuantity) {
      return {
        valid: false,
        error: 'flash_stock must be an integer >= 1 and <= stock_quantity.',
      };
    }

    const rawDuration = allowed.duration_minutes ?? allowed.durationMinutes;
    if (rawDuration !== undefined && rawDuration !== null && rawDuration !== '') {
      const durationMinutes = Number(rawDuration);
      if (!Number.isInteger(durationMinutes) || durationMinutes < 30 || durationMinutes > 180) {
        return {
          valid: false,
          error: 'duration_minutes must be an integer between 30 and 180 minutes.',
        };
      }
      const now = new Date();
      startsAt = now;
      endsAt = new Date(now.getTime() + durationMinutes * 60_000);
    } else {
      const rawStart = allowed.starts_at ?? allowed.startsAt;
      const rawEnd = allowed.ends_at ?? allowed.endsAt;
      const parsedStart = new Date(String(rawStart || ''));
      const parsedEnd = new Date(String(rawEnd || ''));

      if (Number.isNaN(parsedStart.getTime()) || Number.isNaN(parsedEnd.getTime())) {
        return {
          valid: false,
          error: 'Flash Drop requires duration_minutes (30-180 mins) or valid starts_at and ends_at timestamps.',
        };
      } else if (parsedEnd.getTime() <= parsedStart.getTime()) {
        return { valid: false, error: 'Flash Drop ends_at must be strictly after starts_at.' };
      }

      startsAt = parsedStart;
      endsAt = parsedEnd;
    }

    flashPriceKobo = Math.round(flashPriceNaira * 100);
    flashStock = fStock;
  }

  const rawImage = allowed.image_url ?? allowed.imageUrl;
  let imageUrl: string | null = null;
  if (typeof rawImage === 'string' && rawImage.trim()) {
    const trimmed = rawImage.trim();
    if (!trimmed.startsWith('https://')) {
      return { valid: false, error: 'image_url must use https://' };
    }
    imageUrl = trimmed.slice(0, 500);
  }

  return {
    valid: true,
    data: {
      title,
      description,
      category,
      priceKobo: Math.round(priceNaira * 100),
      stockQuantity,
      isFlashDrop,
      flashPriceKobo,
      flashStock,
      startsAt,
      endsAt,
      zone,
      locationDetails,
      imageUrl,
    },
  };
}

export function validateOrderStatusTransition(params: {
  currentStatus: OrderLifecycleStatus;
  nextStatus: OrderLifecycleStatus;
  isBuyer: boolean;
  isSeller: boolean;
  isAdmin: boolean;
}): { allowed: boolean; error?: string } {
  const { currentStatus, nextStatus, isBuyer, isSeller, isAdmin } = params;

  if (currentStatus === 'completed' || currentStatus === 'refunded') {
    return { allowed: false, error: `Order is already in terminal state: ${currentStatus}.` };
  }

  if (nextStatus === 'preparing' || nextStatus === 'ready_for_pickup' || nextStatus === 'shipped' || nextStatus === 'delivered_by_vendor') {
    if (!isSeller && !isAdmin) {
      return { allowed: false, error: 'Only the seller can update order fulfillment status.' };
    }
    const sellerForward = validateSellerForwardStatusTransition(currentStatus, nextStatus);
    if (!sellerForward.allowed) {
      return { allowed: false, error: sellerForward.error };
    }
    return { allowed: true };
  }

  if (nextStatus === 'completed') {
    if (!isBuyer && !isAdmin) {
      return { allowed: false, error: 'Only the buyer or Church Admin dispute resolution can release escrow.' };
    }
    if (!['paid', 'preparing', 'ready_for_pickup', 'shipped', 'delivered_by_vendor'].includes(currentStatus)) {
      return { allowed: false, error: `Cannot complete order from ${currentStatus}.` };
    }
    return { allowed: true };
  }

  if (nextStatus === 'disputed') {
    if (!isBuyer && !isSeller && !isAdmin) {
      return { allowed: false, error: 'Unauthorized to dispute this order.' };
    }
    return { allowed: true };
  }

  if (nextStatus === 'refunded') {
    if (!isAdmin && !isSeller) {
      return { allowed: false, error: 'Only seller or admin can issue a refund.' };
    }
    return { allowed: true };
  }

  return { allowed: false, error: 'Invalid order state transition.' };
}

/**
 * Strict seller forward-only progression guard for PATCH /api/orders/:id/update-status:
 * paid -> preparing -> shipped / ready_for_pickup -> delivered_by_vendor
 * Never permits seller to jump directly to 'completed'.
 */
export function validateSellerForwardStatusTransition(
  currentStatus: OrderLifecycleStatus,
  nextStatus: string
): { allowed: boolean; status?: OrderLifecycleStatus; error?: string; forbidden?: boolean } {
  const normalizedNext = String(nextStatus || '').trim() as OrderLifecycleStatus;

  if (normalizedNext === 'completed') {
    return {
      allowed: false,
      forbidden: true,
      error: 'Sellers cannot mark an order completed. Only the buyer or Church Admin dispute resolution can release escrow.',
    };
  } else if (
    currentStatus === 'completed' ||
    currentStatus === 'refunded' ||
    currentStatus === 'disputed'
  ) {
    return {
      allowed: false,
      error: `Cannot update order while status is '${currentStatus}'.`,
    };
  } else if (
    normalizedNext !== 'preparing' &&
    normalizedNext !== 'ready_for_pickup' &&
    normalizedNext !== 'shipped' &&
    normalizedNext !== 'delivered_by_vendor'
  ) {
    return {
      allowed: false,
      error: 'Sellers may only advance order status to preparing, ready_for_pickup, shipped, or delivered_by_vendor.',
    };
  }

  const allowedTransitions: Record<string, OrderLifecycleStatus[]> = {
    paid: ['preparing', 'ready_for_pickup', 'shipped'],
    preparing: ['ready_for_pickup', 'shipped'],
    ready_for_pickup: ['shipped', 'delivered_by_vendor'],
    shipped: ['delivered_by_vendor'],
  };

  const validNextSteps = allowedTransitions[currentStatus] || [];
  if (!validNextSteps.includes(normalizedNext)) {
    return {
      allowed: false,
      error: `Invalid forward transition from '${currentStatus}' to '${normalizedNext}'.`,
    };
  }

  return { allowed: true, status: normalizedNext };
}

/**
 * Buyer confirmation guard for PATCH /api/orders/:id/confirm-delivery.
 */
export function validateBuyerDeliveryConfirmation(currentStatus: OrderLifecycleStatus): {
  allowed: boolean;
  error?: string;
} {
  if (currentStatus !== 'delivered_by_vendor' && currentStatus !== 'shipped') {
    return {
      allowed: false,
      error: `Cannot confirm delivery while order status is '${currentStatus}'. Order must be 'delivered_by_vendor' or 'shipped'.`,
    };
  }
  return { allowed: true };
}

export function validateSkillPayload(raw: unknown): {
  valid: boolean;
  data?: {
    title: string;
    description: string;
    category: string;
    pricingType: 'hourly' | 'fixed';
    hourlyRateKobo: number | null;
    fixedPriceKobo: number | null;
    availableSlots: Array<{ day: string; startHour: string; endHour: string }>;
    zone: string;
    locationDetails: string;
  };
  error?: string;
} {
  const allowed = pickAllowedFields<Record<string, unknown>>(raw, [
    'title',
    'description',
    'category',
    'pricing_type',
    'pricingType',
    'hourly_rate',
    'hourlyRate',
    'fixed_price',
    'fixedPrice',
    'available_slots',
    'availableSlots',
    'zone',
    'location_details',
    'locationDetails',
  ]);

  const title = sanitizePlainText(allowed.title, 140);
  const description = sanitizePlainText(allowed.description, 1500);
  const category = sanitizePlainText(allowed.category || 'Hair & Beauty', 60);
  const zone = sanitizePlainText(allowed.zone || 'School Hostel', 60);
  const locationDetails = sanitizePlainText(
    allowed.location_details ?? allowed.locationDetails ?? 'Wordspring Sanctuary',
    200
  );

  if (title.length < 3 || description.length < 5) {
    return { valid: false, error: 'Skill title and description are required.' };
  }

  const pricingTypeRaw = String(allowed.pricing_type ?? allowed.pricingType ?? 'fixed').toLowerCase();
  if (pricingTypeRaw !== 'hourly' && pricingTypeRaw !== 'fixed') {
    return { valid: false, error: 'pricing_type must be hourly or fixed.' };
  }

  let hourlyRateKobo: number | null = null;
  let fixedPriceKobo: number | null = null;

  if (pricingTypeRaw === 'hourly') {
    const rate = Number(allowed.hourly_rate ?? allowed.hourlyRate);
    if (!Number.isFinite(rate) || rate <= 0) {
      return { valid: false, error: 'hourly_rate must be > 0.' };
    }
    hourlyRateKobo = Math.round(rate * 100);
  } else {
    const fixed = Number(allowed.fixed_price ?? allowed.fixedPrice);
    if (!Number.isFinite(fixed) || fixed <= 0) {
      return { valid: false, error: 'fixed_price must be > 0.' };
    }
    fixedPriceKobo = Math.round(fixed * 100);
  }

  const rawSlots = allowed.available_slots ?? allowed.availableSlots;
  const availableSlots: Array<{ day: string; startHour: string; endHour: string }> = Array.isArray(
    rawSlots
  )
    ? rawSlots.slice(0, 14).map((slot: any) => ({
        day: sanitizePlainText(slot?.day || 'Mon', 20),
        startHour: sanitizePlainText(slot?.startHour || '09:00', 10),
        endHour: sanitizePlainText(slot?.endHour || '17:00', 10),
      }))
    : [];

  return {
    valid: true,
    data: {
      title,
      description,
      category,
      pricingType: pricingTypeRaw,
      hourlyRateKobo,
      fixedPriceKobo,
      availableSlots,
      zone,
      locationDetails,
    },
  };
}

export function validateBookingWindow(startRaw: unknown, endRaw: unknown): {
  valid: boolean;
  start?: Date;
  end?: Date;
  hours?: number;
  error?: string;
} {
  const start = new Date(String(startRaw || ''));
  const end = new Date(String(endRaw || ''));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { valid: false, error: 'Valid scheduled_start and scheduled_end timestamps are required.' };
  }
  if (end.getTime() <= start.getTime()) {
    return { valid: false, error: 'scheduled_end must be strictly after scheduled_start.' };
  }
  if (start.getTime() < Date.now() - 60_000) {
    return { valid: false, error: 'Cannot book a skill slot in the past.' };
  }
  const diffHours = Math.ceil((end.getTime() - start.getTime()) / (60 * 60 * 1000));
  if (diffHours < 1 || diffHours > 12) {
    return { valid: false, error: 'Booking duration must be between 1 and 12 hours.' };
  }
  return { valid: true, start, end, hours: diffHours };
}

/**
 * Computes exact integer kobo split: 5% platform commission to Supa Admin, 95% to seller.
 */
export function calculatePlatformFeeSplit(totalAmountKobo: number): {
  platformFeeKobo: number;
  sellerPayoutKobo: number;
} {
  if (!Number.isFinite(totalAmountKobo) || totalAmountKobo <= 0) {
    return { platformFeeKobo: 0, sellerPayoutKobo: 0 };
  }
  const platformFeeKobo = Math.round((totalAmountKobo * 500) / 10_000);
  const sellerPayoutKobo = totalAmountKobo - platformFeeKobo;
  return { platformFeeKobo, sellerPayoutKobo };
}

export type AdPackageType = 'first_list' | 'media_ad' | 'admin_payment';

/**
 * Authoritative backend ad pricing schedule (never trusts client-supplied totals).
 * - first_list: ₦500 per day
 * - media_ad:   ₦1,000 per day
 */
export function calculateAdPriceNaira(adType: AdPackageType, durationDays: number): number {
  const safeDays = Math.max(1, Math.min(30, Math.floor(durationDays)));
  if (adType === 'first_list') {
    return 500 * safeDays;
  } else if (adType === 'media_ad') {
    return 1000 * safeDays;
  }
  return 100;
}

export function isValidMediaUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('https://')) {
    return trimmed.length <= 1000;
  }
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:video/')) {
    return trimmed.length <= 750_000;
  }
  return false;
}

export function validateAdvertisementPayload(raw: unknown): {
  valid: boolean;
  data?: {
    adType: AdPackageType;
    title: string;
    description: string;
    amountNaira: number;
    amountKobo: number;
    durationDays: number;
    targetProductOrLink: string | null;
    productId: number | null;
    mediaUrl: string | null;
    mediaType: 'image' | 'video' | null;
    paymentMethod: 'wallet' | 'squad';
  };
  error?: string;
} {
  const allowed = pickAllowedFields<Record<string, unknown>>(raw, [
    'adType',
    'ad_type',
    'title',
    'description',
    'caption',
    'amount',
    'amountNaira',
    'durationDays',
    'duration_days',
    'targetProductOrLink',
    'target_product_or_link',
    'productId',
    'product_id',
    'mediaUrl',
    'media_url',
    'mediaType',
    'media_type',
    'paymentMethod',
    'payment_method',
  ]);

  const rawType = String(allowed.adType ?? allowed.ad_type ?? '').trim();
  if (rawType !== 'first_list' && rawType !== 'media_ad' && rawType !== 'admin_payment') {
    return { valid: false, error: 'adType must be first_list, media_ad, or admin_payment.' };
  }

  const title = sanitizePlainText(allowed.title, 140);
  const description = sanitizePlainText(allowed.description ?? allowed.caption, 1000);

  if (title.length < 3) {
    return { valid: false, error: 'Title must be at least 3 characters.' };
  }
  if (description.length < 5) {
    return { valid: false, error: 'Please include a short caption or purpose note (min 5 chars).' };
  }

  const rawProductId = allowed.productId ?? allowed.product_id;
  let productId: number | null = null;
  if (rawProductId !== undefined && rawProductId !== null && rawProductId !== '') {
    const parsedPid = Number(rawProductId);
    if (!Number.isInteger(parsedPid) || parsedPid <= 0) {
      return { valid: false, error: 'Invalid productId.' };
    }
    productId = parsedPid;
  }

  const rawDuration = allowed.durationDays ?? allowed.duration_days;
  let durationDays = 1;
  if (rawDuration !== undefined && rawDuration !== null && rawDuration !== '') {
    const parsedDays = Number(rawDuration);
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 30) {
      return { valid: false, error: 'duration_days must be an integer between 1 and 30 days.' };
    }
    durationDays = parsedDays;
  }

  // Strictly calculate ad pricing on the backend for first_list & media_ad (never trust client price)
  let amountNaira: number;
  if (rawType === 'first_list' || rawType === 'media_ad') {
    amountNaira = calculateAdPriceNaira(rawType, durationDays);
  } else {
    amountNaira = Number(allowed.amountNaira ?? allowed.amount);
    if (!Number.isFinite(amountNaira) || amountNaira < 100) {
      return { valid: false, error: 'Direct payment to admin must be at least ₦100.' };
    }
    if (amountNaira > 5_000_000) {
      return { valid: false, error: 'Maximum single payment is ₦5,000,000.' };
    }
  }

  const targetRaw = allowed.targetProductOrLink ?? allowed.target_product_or_link;
  const targetProductOrLink = targetRaw ? sanitizePlainText(targetRaw, 300) || null : null;

  const rawMediaUrl = String(allowed.mediaUrl ?? allowed.media_url ?? '').trim();
  const rawMediaType = String(allowed.mediaType ?? allowed.media_type ?? '').trim().toLowerCase();
  let mediaUrl: string | null = null;
  let mediaType: 'image' | 'video' | null = null;

  if (rawMediaUrl) {
    if (!isValidMediaUrl(rawMediaUrl)) {
      return { valid: false, error: 'Attached media URL must be a valid HTTPS URL or supported upload.' };
    }
    mediaUrl = rawMediaUrl;
    mediaType = rawMediaType === 'video' ? 'video' : 'image';
  }

  if (rawType === 'media_ad' && !mediaUrl) {
    return { valid: false, error: 'Please upload or attach an image or video for your Spring Market Ad.' };
  }

  const rawMethod = String(allowed.paymentMethod ?? allowed.payment_method ?? 'wallet')
    .trim()
    .toLowerCase();
  const paymentMethod = rawMethod === 'squad' ? 'squad' : 'wallet';

  return {
    valid: true,
    data: {
      adType: rawType,
      title,
      description,
      amountNaira,
      amountKobo: Math.round(amountNaira * 100),
      durationDays,
      targetProductOrLink,
      productId,
      mediaUrl,
      mediaType,
      paymentMethod,
    },
  };
}

export function validatePlatformWithdrawal(amountNaira: unknown): {
  valid: boolean;
  amountNaira: number;
  amountKobo: number;
  error?: string;
} {
  const num = Number(amountNaira);
  if (!Number.isFinite(num) || Number.isNaN(num)) {
    return { valid: false, amountNaira: 0, amountKobo: 0, error: 'Withdrawal amount must be a valid number.' };
  }
  if (num < 100) {
    return {
      valid: false,
      amountNaira: 0,
      amountKobo: 0,
      error: 'Minimum platform revenue withdrawal is ₦100.',
    };
  }
  if (num > 50_000_000) {
    return {
      valid: false,
      amountNaira: 0,
      amountKobo: 0,
      error: 'Maximum single withdrawal is ₦50,000,000.',
    };
  }
  return { valid: true, amountNaira: num, amountKobo: Math.round(num * 100) };
}

export function validateDisputePayload(raw: unknown): {
  valid: boolean;
  data?: {
    reason: string;
    description: string;
    evidenceUrls: Array<{ url: string; mediaType: 'image' | 'video'; label?: string }>;
  };
  error?: string;
} {
  const allowed = pickAllowedFields<Record<string, unknown>>(raw, [
    'reason',
    'description',
    'evidenceUrls',
    'evidence_urls',
  ]);

  const reason = sanitizePlainText(allowed.reason, 120);
  const description = sanitizePlainText(allowed.description, 1500);

  if (reason.length < 3) {
    return { valid: false, error: 'Dispute reason must be at least 3 characters.' };
  }
  if (description.length < 10) {
    return { valid: false, error: 'Please explain the dispute in at least 10 characters.' };
  }

  const rawEvidence = allowed.evidenceUrls ?? allowed.evidence_urls;
  const evidenceUrls: Array<{ url: string; mediaType: 'image' | 'video'; label?: string }> = [];

  if (Array.isArray(rawEvidence)) {
    for (const item of rawEvidence.slice(0, 4)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const url = typeof obj.url === 'string' ? obj.url.trim() : '';
      const mediaType = obj.mediaType === 'video' ? 'video' : 'image';
      const label = sanitizePlainText(obj.label, 80) || undefined;
      if (url && isValidMediaUrl(url)) {
        evidenceUrls.push({ url, mediaType, label });
      }
    }
  }

  return {
    valid: true,
    data: {
      reason,
      description,
      evidenceUrls,
    },
  };
}

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ALLOWED_VIDEO_MIME_TYPES = ['video/mp4', 'video/quicktime'] as const;
export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024; // 50MB

export function validateMediaSignUploadPayload(raw: unknown): {
  valid: boolean;
  data?: {
    mimeType: string;
    fileSize: number;
    resourceType: 'image' | 'video';
    purpose: 'product' | 'avatar' | 'video' | 'dispute';
    allowedFormats: string;
    maxFileSizeBytes: number;
  };
  error?: string;
} {
  const allowed = pickAllowedFields<Record<string, unknown>>(raw, [
    'mimeType',
    'mime_type',
    'contentType',
    'fileSize',
    'file_size',
    'purpose',
  ]);

  const rawMime = String(allowed.mimeType ?? allowed.mime_type ?? allowed.contentType ?? '')
    .trim()
    .toLowerCase();
  const rawPurpose = String(allowed.purpose || '').trim().toLowerCase();
  const fileSize = Number(allowed.fileSize ?? allowed.file_size);

  if (!rawMime) {
    return { valid: false, error: 'mimeType is required.' };
  }

  const isImageMime = (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(rawMime);
  const isVideoMime = (ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(rawMime);

  if (!isImageMime && !isVideoMime) {
    return {
      valid: false,
      error: 'Unsupported MIME type. Allowed: image/jpeg, image/png, image/webp, video/mp4, video/quicktime.',
    };
  }

  let purpose: 'product' | 'avatar' | 'video' | 'dispute' = isVideoMime ? 'video' : 'product';
  if (rawPurpose === 'avatar' || rawPurpose === 'product' || rawPurpose === 'video' || rawPurpose === 'dispute') {
    purpose = rawPurpose;
  }

  if ((purpose === 'avatar' || purpose === 'product') && !isImageMime) {
    return {
      valid: false,
      error: `Purpose '${purpose}' only accepts image/jpeg, image/png, or image/webp.`,
    };
  } else if (purpose === 'video' && !isVideoMime) {
    return {
      valid: false,
      error: "Purpose 'video' only accepts video/mp4 or video/quicktime.",
    };
  }

  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    return { valid: false, error: 'fileSize must be a positive integer in bytes.' };
  }

  const maxAllowed = isVideoMime ? MAX_VIDEO_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES;
  if (fileSize > maxAllowed) {
    return {
      valid: false,
      error: isVideoMime
        ? 'Video file exceeds maximum allowed size of 50MB.'
        : 'Image file exceeds maximum allowed size of 5MB.',
    };
  }

  return {
    valid: true,
    data: {
      mimeType: rawMime,
      fileSize: Math.round(fileSize),
      resourceType: isVideoMime ? 'video' : 'image',
      purpose,
      allowedFormats: isVideoMime ? 'mp4,mov' : 'jpg,jpeg,png,webp',
      maxFileSizeBytes: maxAllowed,
    },
  };
}

export function validateCloudinaryAvatarPayload(
  raw: unknown,
  expectedCloudName?: string
): {
  valid: boolean;
  data?: { secureUrl: string; publicId: string | null };
  error?: string;
} {
  const allowed = pickAllowedFields<Record<string, unknown>>(raw, [
    'secure_url',
    'secureUrl',
    'public_id',
    'publicId',
  ]);

  const rawUrl = String(allowed.secure_url ?? allowed.secureUrl ?? '').trim();
  const rawPublicId = String(allowed.public_id ?? allowed.publicId ?? '').trim();

  if (!rawUrl) {
    return { valid: false, error: 'Cloudinary secure_url is required.' };
  } else if (rawUrl.length > 500 || /[<>"'\s]/.test(rawUrl)) {
    return { valid: false, error: 'Invalid characters or length in avatar secure_url.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, error: 'Invalid avatar secure_url format.' };
  }

  const host = parsed.hostname.toLowerCase();
  const isAllowedCloudinaryDomain =
    parsed.protocol === 'https:' &&
    (host === 'res.cloudinary.com' ||
      host === 'cloudinary.com' ||
      rawUrl.startsWith('https://cloudinary.com') ||
      rawUrl.startsWith('https://res.cloudinary.com'));

  if (!isAllowedCloudinaryDomain) {
    return {
      valid: false,
      error: 'Avatar secure_url must belong to verified Cloudinary HTTPS domain.',
    };
  }

  if (expectedCloudName && host === 'res.cloudinary.com') {
    const cleanCloud = expectedCloudName.trim().toLowerCase();
    if (cleanCloud && !parsed.pathname.toLowerCase().startsWith(`/${cleanCloud}/`)) {
      return {
        valid: false,
        error: 'Avatar secure_url does not match this platform Cloudinary cloud domain.',
      };
    }
  }

  let publicId: string | null = null;
  if (rawPublicId) {
    if (!/^[A-Za-z0-9/_-]{3,240}$/.test(rawPublicId)) {
      return { valid: false, error: 'Invalid Cloudinary public_id format.' };
    }
    publicId = rawPublicId;
  } else {
    const uploadMatch = parsed.pathname.match(/\/upload\/(?:v\d+\/)?(.+?)\.[a-z0-9]+$/i);
    if (uploadMatch && uploadMatch[1] && /^[A-Za-z0-9/_-]{3,240}$/.test(uploadMatch[1])) {
      publicId = uploadMatch[1];
    }
  }

  return {
    valid: true,
    data: {
      secureUrl: rawUrl,
      publicId,
    },
  };
}




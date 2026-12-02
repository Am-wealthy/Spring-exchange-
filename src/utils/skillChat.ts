import { Listing } from '../types';

export type SkillOfferStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'cancelled'
  | 'expired';

export interface SkillBookingOffer {
  id: string;
  chatId: string;
  skillId: string;
  buyerId: string;
  providerId: string;
  agreedPrice: number;
  scheduledDate: string;
  description: string;
  status: SkillOfferStatus;
  orderId?: string | null;
  bookingId?: string | null;
  paidAt?: string | null;
  createdAt: string;
}

export interface SkillChatMessage {
  id: string;
  clientMessageId?: string;
  roomId: string;
  listingId: string;
  listingTitle: string;
  senderKey: string;
  senderName: string;
  senderAvatarUrl?: string;
  recipientKey: string;
  recipientName: string;
  messageType?: 'text' | 'offer';
  offerId?: string;
  offer?: SkillBookingOffer;
  text: string;
  createdAt: string;
}

export interface SkillOfferValidationResult {
  valid: boolean;
  agreedPriceNaira: number;
  scheduledIso: string;
  cleanDescription: string;
  errors: {
    agreedPrice?: string;
    scheduledDate?: string;
    description?: string;
  };
}

export interface SkillEscrowSplit {
  totalAmount: number;
  sellerPayout95: number;
  platformFee5: number;
}

export function normalizeParticipantKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9@._:-]+/g, '-');
}

export function resolveListingRecipientKey(
  listing: Pick<Listing, 'sellerId' | 'sellerEmail' | 'sellerName'>
): string {
  if (listing.sellerEmail && listing.sellerEmail.trim()) {
    return normalizeParticipantKey(listing.sellerEmail);
  }
  if (listing.sellerId && listing.sellerId.trim()) {
    return normalizeParticipantKey(listing.sellerId);
  }
  return normalizeParticipantKey(`name:${listing.sellerName}`);
}

export function resolveUserChatKey(user: {
  id?: string;
  email?: string;
  name?: string;
}): string {
  if (user.email && user.email.trim()) {
    return normalizeParticipantKey(user.email);
  }
  if (user.id && user.id.trim()) {
    return normalizeParticipantKey(user.id);
  }
  return normalizeParticipantKey(`name:${user.name || 'member'}`);
}

/**
 * Deterministic room key scoped to a skill listing and the two participants,
 * symmetric regardless of who initiated the chat.
 */
export function buildSkillChatRoomId(
  listingId: string,
  participantA: string,
  participantB: string
): string {
  const cleanListing = listingId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const pair = [
    normalizeParticipantKey(participantA),
    normalizeParticipantKey(participantB),
  ].sort();
  return `skill:${cleanListing}:${pair[0]}::${pair[1]}`;
}

export function sanitizeChatText(raw: string, maxLength = 1000): string {
  const normalized = raw
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (normalized.length <= maxLength) return normalized;
  return normalized.slice(0, maxLength).trim();
}

/**
 * Idempotent message insertion ordered chronologically.
 */
export function appendUniqueChatMessage(
  messages: SkillChatMessage[],
  incoming: SkillChatMessage
): SkillChatMessage[] {
  const exists = messages.some(
    (m) =>
      m.id === incoming.id ||
      (incoming.clientMessageId &&
        m.clientMessageId &&
        m.clientMessageId === incoming.clientMessageId)
  );
  if (exists) {
    return messages;
  }
  return [...messages, incoming].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

/**
 * Validates custom booking offer card inputs before sending to Supabase / API.
 */
export function validateSkillOfferInput(input: {
  agreedPrice: number | string;
  scheduledDate: string;
  description: string;
}): SkillOfferValidationResult {
  const errors: SkillOfferValidationResult['errors'] = {};
  const numericPrice = Number(input.agreedPrice);
  const agreedPriceNaira = Number.isFinite(numericPrice)
    ? Math.round(numericPrice * 100) / 100
    : 0;

  if (!Number.isFinite(numericPrice) || agreedPriceNaira <= 0) {
    errors.agreedPrice = 'Agreed price must be greater than ₦0.';
  }

  const rawDate = (input.scheduledDate || '').trim();
  const parsedDate = rawDate ? new Date(rawDate) : null;
  if (!rawDate || !parsedDate || Number.isNaN(parsedDate.getTime())) {
    errors.scheduledDate = 'Select a valid scheduled date and time.';
  }

  const cleanDescription = sanitizeChatText(input.description || '', 1000);
  if (cleanDescription.length < 3) {
    errors.description = 'Describe the agreed service scope (min 3 characters).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    agreedPriceNaira,
    scheduledIso:
      parsedDate && !Number.isNaN(parsedDate.getTime())
        ? parsedDate.toISOString()
        : '',
    cleanDescription,
    errors,
  };
}

/**
 * Computes exact 95% provider payout and 5% SupaAdmin platform fee escrow split.
 */
export function calculateSkillEscrowSplit(agreedPriceNaira: number): SkillEscrowSplit {
  const safeTotal = Math.max(0, Math.round(Number(agreedPriceNaira || 0) * 100) / 100);
  const platformFee5 = Math.round(safeTotal * 0.05 * 100) / 100;
  const sellerPayout95 = Math.round((safeTotal - platformFee5) * 100) / 100;
  return {
    totalAmount: safeTotal,
    sellerPayout95,
    platformFee5,
  };
}

/**
 * Determines whether the signed-in student owns/provides the given skill listing.
 */
export function isSkillProviderForListing(
  listing: Pick<Listing, 'sellerId' | 'sellerEmail'> | null | undefined,
  user: { id?: string; email?: string; isGoogleSignedIn?: boolean } | null | undefined
): boolean {
  if (!listing || !user || !user.isGoogleSignedIn) return false;
  if (
    user.id &&
    listing.sellerId &&
    user.id.trim().toLowerCase() === listing.sellerId.trim().toLowerCase()
  ) {
    return true;
  }
  if (
    user.email &&
    listing.sellerEmail &&
    user.email.trim().toLowerCase() === listing.sellerEmail.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

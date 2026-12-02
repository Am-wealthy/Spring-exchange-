import { computeAutoReleaseDeadlineIso } from './marketplace';
import { resolveVideoPosterUrl } from './videoMedia';
import {
  AppNotification,
  CampusAd,
  CampusCategory,
  CampusVideo,
  CampusZone,
  DisputeEvidenceItem,
  FlashDrop,
  Listing,
  NotificationKind,
  OrderStatus,
  SchoolNewsItem,
  StudentOrder,
  VideoComment,
} from '../types';

export interface PublicProfileRow {
  id: string;
  full_name: string;
  avatar_url: string | null;
  avatar_public_id?: string | null;
}

export interface SupabaseProductRow {
  id: string;
  seller_id: string;
  title: string;
  description: string;
  category: string;
  listing_type?: 'product' | 'skill';
  price: number | string;
  is_flash_drop: boolean;
  original_price: number | string | null;
  flash_price: number | string | null;
  stock_quantity: number;
  duration_minutes: number | null;
  expires_at: string | null;
  image_url: string | null;
  zone: string;
  is_active: boolean;
  created_at: string;
}

export interface SupabaseSkillRow {
  id: string;
  provider_id: string;
  title: string;
  description: string;
  category: string;
  listing_type?: 'product' | 'skill';
  rate: number | string;
  zone: string;
  is_active: boolean;
  created_at: string;
}

export interface SupabaseOrderRow {
  id: string;
  order_number: string;
  buyer_id: string;
  seller_id: string;
  product_id: string | null;
  skill_id?: string | null;
  offer_id?: string | null;
  listing_type?: 'product' | 'skill' | null;
  quantity: number;
  unit_price: number | string;
  total_amount: number | string;
  platform_fee: number | string;
  seller_payout: number | string;
  delivery_location: string;
  status: string;
  dispute_reason: string | null;
  dispute_evidence_urls: string[] | null;
  vendor_note?: string | null;
  delivered_at?: string | null;
  auto_release_at?: string | null;
  resolved_by: string | null;
  resolution_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupabaseAdRow {
  id: string;
  advertiser_id: string;
  title: string;
  caption: string;
  media_type: 'image' | 'video';
  media_url: string;
  target_link: string;
  duration_days: number;
  amount_paid: number | string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'expired' | 'completed';
  rejection_reason: string | null;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
}

export interface SupabaseVideoRow {
  id: string;
  uploader_id: string;
  title: string;
  caption: string;
  video_url: string;
  thumbnail_url: string | null;
  like_count: number;
  share_count: number;
  created_at: string;
}

export interface SupabaseVideoCommentRow {
  id: string;
  video_id: string;
  user_id: string;
  content: string;
  created_at: string;
}

export interface SupabaseSchoolNewsRow {
  id: string;
  author_id: string;
  headline: string;
  body: string;
  category: string;
  video_url: string | null;
  is_pinned: boolean;
  created_at: string;
  updated_at?: string;
}

export interface SupabaseNotificationRow {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  message: string;
  reference_id: string | null;
  is_read: boolean;
  created_at: string;
}

const VALID_CATEGORIES: ReadonlySet<Exclude<CampusCategory, 'All'>> = new Set([
  'Food & Snacks',
  'Hair & Beauty',
  'Academic & Tech',
  'Fashion & Thrift',
  'Errands & Laundry',
]);

const VALID_ZONES: ReadonlySet<Exclude<CampusZone, 'All Zones'>> = new Set([
  'School Hostel',
  'Main Gate',
  'Off-Campus Lodges',
]);

const DEFAULT_PRODUCT_IMAGE =
  'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=600&auto=format&fit=crop&q=80';
const DEFAULT_SKILL_IMAGE =
  'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=600&auto=format&fit=crop&q=80';

export function normalizeCategory(raw: string | null | undefined): Exclude<CampusCategory, 'All'> {
  if (raw && VALID_CATEGORIES.has(raw as Exclude<CampusCategory, 'All'>)) {
    return raw as Exclude<CampusCategory, 'All'>;
  }
  return 'Food & Snacks';
}

export function normalizeZone(raw: string | null | undefined): Exclude<CampusZone, 'All Zones'> {
  if (raw && VALID_ZONES.has(raw as Exclude<CampusZone, 'All Zones'>)) {
    return raw as Exclude<CampusZone, 'All Zones'>;
  }
  return 'School Hostel';
}

export function isCloudinaryUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && /^https:\/\/(res\.)?cloudinary\.com\//i.test(url.trim());
}

export function computeDailyAdCostNaira(durationDays: number): number {
  const clamped = Math.max(1, Math.min(30, Math.round(Number(durationDays) || 1)));
  return clamped * 1000;
}

export function mapSupabaseOrderStatus(status: string): OrderStatus {
  switch (status) {
    case 'completed':
    case 'shipped':
    case 'delivered_by_vendor':
      return 'Delivered';
    case 'disputed':
      return 'Disputed';
    case 'refunded':
    case 'expired':
      return 'Refunded';
    case 'preparing':
    case 'ready_for_pickup':
      return 'Confirm and Preparing';
    case 'pending_payment':
    case 'paid':
    default:
      return 'Order Placed';
  }
}

export function getNextVendorRpcStatus(
  dbStatus: string | undefined
): { nextDbStatus: 'preparing' | 'shipped' | 'delivered_by_vendor'; label: string } | null {
  switch (dbStatus) {
    case 'paid':
    case 'pending_payment':
      return { nextDbStatus: 'preparing', label: 'Confirm' };
    case 'preparing':
    case 'ready_for_pickup':
    case 'shipped':
      return { nextDbStatus: 'delivered_by_vendor', label: 'Delivered' };
    default:
      return null;
  }
}

export function canBuyerConfirmDelivery(
  dbStatus: string | undefined,
  _listingType: 'product' | 'skill' = 'product'
): boolean {
  return dbStatus === 'shipped' || dbStatus === 'delivered_by_vendor';
}

export function mapSupabaseProductToListing(
  row: SupabaseProductRow,
  seller?: PublicProfileRow,
  isPromoted = false
): Listing {
  const unitPrice =
    row.is_flash_drop && row.flash_price !== null ? Number(row.flash_price) : Number(row.price);
  return {
    id: row.id,
    dbUuid: row.id,
    sellerId: row.seller_id,
    title: row.title,
    listingType: row.listing_type === 'skill' ? 'skill' : 'product',
    category: normalizeCategory(row.category),
    price: Math.round(Number.isFinite(unitPrice) ? unitPrice : 0),
    sellerName: seller?.full_name || 'Verified Wordspring Vendor',
    sellerAvatarUrl: seller?.avatar_url || undefined,
    department: 'Spring Market Store',
    level: 'ND2',
    zone: normalizeZone(row.zone),
    locationDetails: row.zone || 'Wordspring Pickup',
    whatsappNumber: '08000000000',
    availability: row.stock_quantity > 0 ? 'Free Now' : 'In Lecture Hall',
    isTopHustler: isPromoted,
    isPromoted,
    priorityRank: isPromoted ? 100 : 0,
    rating: 4.9,
    reviewCount: 1,
    imageUrl: row.image_url || DEFAULT_PRODUCT_IMAGE,
    description: row.description || '',
    tags: [normalizeCategory(row.category), row.is_flash_drop ? 'Flash Drop' : 'Spring Market'],
    deliveryAvailable: true,
    createdAt: row.created_at,
  };
}

export function mapSupabaseSkillToListing(
  row: SupabaseSkillRow,
  provider?: PublicProfileRow
): Listing {
  return {
    id: row.id,
    dbUuid: row.id,
    sellerId: row.provider_id,
    title: row.title,
    listingType: 'skill',
    category: normalizeCategory(row.category),
    price: Math.round(Number(row.rate) || 0),
    sellerName: provider?.full_name || 'Wordspring Service Pro',
    sellerAvatarUrl: provider?.avatar_url || undefined,
    department: 'Services Hub',
    level: 'HND1',
    zone: normalizeZone(row.zone),
    locationDetails: row.zone || 'Wordspring Sanctuary',
    whatsappNumber: '08000000000',
    availability: 'Free Now',
    isTopHustler: false,
    rating: 4.9,
    reviewCount: 1,
    imageUrl: DEFAULT_SKILL_IMAGE,
    description: row.description || '',
    tags: [normalizeCategory(row.category), 'Bookable Service'],
    deliveryAvailable: true,
    createdAt: row.created_at,
  };
}

export function mapSupabaseFlashDrop(
  row: SupabaseProductRow,
  seller?: PublicProfileRow,
  nowMs = Date.now()
): FlashDrop {
  const expiresMs = row.expires_at ? new Date(row.expires_at).getTime() : nowMs + 30 * 60_000;
  const minutesLeft = Math.max(1, Math.ceil((expiresMs - nowMs) / 60_000));
  const flashPrice = Number(row.flash_price ?? row.price);
  const originalPrice = Number(row.original_price ?? Math.max(flashPrice + 100, flashPrice * 1.25));
  return {
    id: row.id,
    dbUuid: row.id,
    sellerId: row.seller_id,
    title: row.title,
    location: row.zone || 'School Hostel',
    originalPrice: Math.round(originalPrice),
    price: Math.round(flashPrice),
    sellerName: seller?.full_name || 'Wordspring Vendor',
    whatsappNumber: '08000000000',
    minutesLeft,
    tag: 'FLASH DROP',
    imageUrl: row.image_url || DEFAULT_PRODUCT_IMAGE,
    createdAt: row.created_at,
  };
}

export function mapSupabaseVideoToCampusVideo(
  row: SupabaseVideoRow,
  uploader?: PublicProfileRow,
  likedVideoIds: ReadonlySet<string> = new Set(),
  comments: VideoComment[] = []
): CampusVideo {
  return {
    id: row.id,
    dbUuid: row.id,
    uploaderId: row.uploader_id,
    title: row.title,
    studentName: uploader?.full_name || 'Wordspring Creator',
    studentAvatarUrl: uploader?.avatar_url || undefined,
    department: 'Wordspring',
    level: 'ND2',
    activityType: 'Campus Hustle',
    videoUrl: row.video_url,
    thumbnailUrl: resolveVideoPosterUrl(row.video_url, row.thumbnail_url) || '',
    likes: Number(row.like_count || 0),
    shareCount: Number(row.share_count || 0),
    comments,
    caption: row.caption || row.title,
    timestamp: row.created_at ? new Date(row.created_at).toLocaleDateString('en-NG') : 'Today',
    duration: '0:45',
    isLiked: likedVideoIds.has(row.id),
  };
}

export function mapSupabaseCommentRow(
  row: SupabaseVideoCommentRow,
  author?: PublicProfileRow
): VideoComment {
  return {
    id: row.id,
    authorName: author?.full_name || 'Wordspring Member',
    authorDepartment: 'Wordspring',
    authorAvatarUrl: author?.avatar_url || undefined,
    text: row.content,
    timestamp: row.created_at ? new Date(row.created_at).toLocaleDateString('en-NG') : 'Just now',
  };
}

export function detectMediaTypeFromUrl(url: string): 'image' | 'video' {
  return /\.(mp4|mov|webm)(\?|$)/i.test(url) || /\/video\/upload\//i.test(url)
    ? 'video'
    : 'image';
}

export function mapSupabaseOrderToStudentOrder(
  row: SupabaseOrderRow,
  productById: Map<string, SupabaseProductRow>,
  profileById: Map<string, PublicProfileRow>,
  skillById?: Map<string, SupabaseSkillRow>,
  vendorNoteByOrderId?: Map<string, string>
): StudentOrder {
  const product = row.product_id ? productById.get(row.product_id) : undefined;
  const skill = row.skill_id && skillById ? skillById.get(row.skill_id) : undefined;
  const isSkillOrder =
    row.listing_type === 'skill' || (!row.product_id && Boolean(row.skill_id || row.offer_id));
  const buyer = profileById.get(row.buyer_id);
  const seller = profileById.get(row.seller_id);
  const evidenceItems: DisputeEvidenceItem[] = Array.isArray(row.dispute_evidence_urls)
    ? row.dispute_evidence_urls.map((url, idx) => ({
        url,
        mediaType: detectMediaTypeFromUrl(url),
        label: `Evidence ${idx + 1}`,
      }))
    : [];
  const sellerMessage =
    (typeof row.vendor_note === 'string' && row.vendor_note.trim()) ||
    vendorNoteByOrderId?.get(row.id)?.trim() ||
    '';

  return {
    id: row.id,
    dbOrderUuid: row.id,
    dbStatus: row.status,
    buyerId: row.buyer_id,
    sellerId: row.seller_id,
    orderNumber: row.order_number,
    listingId: row.skill_id || row.product_id || row.id,
    listingTitle:
      skill?.title ||
      product?.title ||
      (isSkillOrder ? `Service Booking #${row.order_number}` : `Order #${row.order_number}`),
    listingType: isSkillOrder ? 'skill' : 'product',
    category: normalizeCategory(skill?.category || product?.category),
    price: Number(row.unit_price),
    quantity: row.quantity,
    buyerName: buyer?.full_name || 'Wordspring Member',
    buyerPhone: '08000000000',
    sellerName: seller?.full_name || (isSkillOrder ? 'Wordspring Service Pro' : 'Wordspring Vendor'),
    sellerPhone: '08000000000',
    deliveryLocation: row.delivery_location || 'Wordspring Pickup',
    status: mapSupabaseOrderStatus(row.status),
    statusNote:
      row.status === 'disputed' && row.dispute_reason
        ? `Dispute opened: ${row.dispute_reason}`
        : row.status === 'completed'
        ? `Completed • Escrow released (₦${Number(row.seller_payout).toLocaleString('en-NG')} seller, ₦${Number(row.platform_fee).toLocaleString('en-NG')} platform fee).`
        : sellerMessage
        ? sellerMessage
        : row.status === 'delivered_by_vendor' || row.status === 'shipped'
        ? 'Order delivered by seller — confirm receipt or open a dispute.'
        : row.status === 'preparing' || row.status === 'ready_for_pickup'
        ? 'Seller confirmed your order and is preparing it.'
        : isSkillOrder && row.status === 'paid'
        ? 'Booking Offer paid into Spring Market Escrow — awaiting seller confirmation.'
        : 'Order placed — awaiting seller confirmation.',
    paymentStatus: 'Paid via Squad',
    dispute: row.dispute_reason
      ? {
          id: row.id,
          reason: row.dispute_reason,
          description: row.dispute_reason,
          evidenceUrls: evidenceItems,
          status:
            row.status === 'refunded'
              ? 'resolved_refund'
              : row.status === 'completed'
              ? 'resolved_seller'
              : 'open',
          resolutionNote: row.resolution_note,
          createdAt: row.updated_at,
        }
      : null,
    deliveredAt:
      row.delivered_at ||
      (row.status === 'delivered_by_vendor' || row.status === 'shipped'
        ? row.updated_at
        : undefined),
    autoReleaseAt:
      row.auto_release_at ||
      (row.status === 'delivered_by_vendor' || row.status === 'shipped'
        ? computeAutoReleaseDeadlineIso(row.delivered_at || row.updated_at)
        : undefined),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    imageUrl: product?.image_url || (isSkillOrder ? DEFAULT_SKILL_IMAGE : DEFAULT_PRODUCT_IMAGE),
  };
}

export function mapSupabaseAdToCampusAd(
  row: SupabaseAdRow,
  profileById?: Map<string, PublicProfileRow>
): CampusAd {
  const advertiser = profileById?.get(row.advertiser_id);
  return {
    id: row.id,
    advertiserName: advertiser?.full_name || 'Wordspring Member',
    adType: 'media_ad',
    title: row.title,
    description: row.caption,
    mediaUrl: row.media_url,
    mediaType: row.media_type,
    amountNaira: Number(row.amount_paid),
    durationDays: row.duration_days,
    targetProductOrLink: row.target_link || null,
    rejectionReason: row.rejection_reason,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    createdAt: row.created_at,
  };
}

export function mapSupabaseSchoolNews(
  row: SupabaseSchoolNewsRow,
  profileById?: Map<string, PublicProfileRow>
): SchoolNewsItem {
  const author = profileById?.get(row.author_id);
  return {
    id: row.id,
    title: row.headline,
    body: row.body,
    category: row.category,
    mediaUrl: row.video_url,
    mediaType: row.video_url ? 'video' : null,
    isPinned: row.is_pinned,
    publishedAt: row.created_at,
    authorName: author?.full_name || 'Wordspring Church Admin',
  };
}

export function mapSupabaseNotification(row: SupabaseNotificationRow): AppNotification {
  const validKinds: ReadonlySet<NotificationKind> = new Set([
    'order',
    'flash_drop',
    'registration',
    'video',
    'listing',
    'news',
    'dispute',
    'ad',
    'commission',
    'wallet',
    'skill_booking',
    'comment',
  ]);
  const kind: NotificationKind = validKinds.has(row.kind as NotificationKind)
    ? (row.kind as NotificationKind)
    : 'order';

  return {
    id: row.id,
    title: row.title,
    message: row.message,
    timestamp: new Date(row.created_at).toLocaleString('en-NG'),
    read: row.is_read,
    kind,
  };
}

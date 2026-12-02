export type CampusCategory =
  | 'All'
  | 'Food & Snacks'
  | 'Hair & Beauty'
  | 'Academic & Tech'
  | 'Fashion & Thrift'
  | 'Errands & Laundry';

export type CampusZone =
  | 'All Zones'
  | 'School Hostel'
  | 'Main Gate'
  | 'Off-Campus Lodges';

export type AvailabilityStatus = 'Free Now' | 'In Lecture Hall';

export type ListingType = 'product' | 'skill';

export type StudentGender = 'Male' | 'Female';

export type StudentLevel = 'ND1' | 'ND2' | 'HND1' | 'HND2';

export type NavigationTab = 'feed' | 'videos' | 'orders' | 'news' | 'profile' | 'seller';

export type OrderStatus =
  | 'Order Placed'
  | 'Confirm and Preparing'
  | 'Delivered'
  | 'Disputed'
  | 'Refunded';

export type PaymentStatus =
  | 'Paid via Squad'
  | 'Awaiting Squad Payment'
  | 'Payment Failed';

export interface DisputeEvidenceItem {
  url: string;
  mediaType: 'image' | 'video';
  label?: string;
}

export interface OrderDispute {
  id: number | string;
  reason: string;
  description: string;
  evidenceUrls: DisputeEvidenceItem[];
  status: 'open' | 'resolved_seller' | 'resolved_refund';
  resolutionNote?: string | null;
  createdAt: string;
}

export interface FlashDrop {
  id: string;
  dbUuid?: string;
  sellerId?: string;
  sellerAvatarUrl?: string;
  title: string;
  location: string;
  originalPrice: number; // Higher normal/previous price shown slashed
  price: number; // Lower flash sale price
  sellerName: string;
  sellerEmail?: string;
  whatsappNumber: string;
  minutesLeft: number;
  tag: string;
  imageUrl: string;
  createdAt: string;
}

export interface Listing {
  id: string;
  dbProductId?: number;
  dbUuid?: string;
  sellerId?: string;
  title: string;
  listingType: ListingType;
  category: Exclude<CampusCategory, 'All'>;
  price: number;
  sellerName: string;
  sellerEmail?: string;
  sellerAvatarUrl?: string;
  department: string;
  level: string; // e.g., ND1, ND2, HND1, HND2
  zone: Exclude<CampusZone, 'All Zones'>;
  locationDetails: string; // e.g., "Block B Room 14", "Peace Lodge Perm Site"
  whatsappNumber: string; // e.g., "08123456789"
  availability: AvailabilityStatus;
  isTopHustler: boolean;
  isPromoted?: boolean;
  priorityRank?: number;
  rating: number; // e.g., 4.9
  reviewCount: number;
  imageUrl: string;
  description: string;
  tags: string[];
  deliveryAvailable: boolean;
  createdAt: string;
}

export interface VideoComment {
  id: string;
  userId?: string;
  authorName: string;
  authorDepartment: string;
  authorAvatarUrl?: string;
  text: string;
  timestamp: string;
}

export interface CampusVideo {
  id: string;
  dbUuid?: string;
  uploaderId?: string;
  title: string;
  studentName: string;
  studentAvatarUrl?: string;
  department: string;
  level: string;
  activityType: 'Class Lecture' | 'Lab / Practical' | 'Hostel Life' | 'Campus Hustle' | 'Matric / Event' | 'School Notice';
  videoUrl: string;
  thumbnailUrl: string;
  likes: number;
  shareCount?: number;
  comments: VideoComment[];
  caption: string;
  timestamp: string;
  duration: string;
  isLiked?: boolean;
  isSchoolOfficial?: boolean;
}

export interface StudentOrder {
  id: string;
  dbOrderId?: number;
  dbOrderUuid?: string;
  dbStatus?: string;
  buyerId?: string;
  sellerId?: string;
  orderNumber: string;
  listingId: string;
  listingTitle: string;
  listingType: ListingType;
  category: Exclude<CampusCategory, 'All'>;
  price: number;
  quantity: number;
  buyerName: string;
  buyerEmail?: string;
  buyerDepartment?: string;
  buyerGender?: StudentGender;
  buyerRegistrationNumber?: string;
  buyerPhone: string;
  sellerName: string;
  sellerEmail?: string;
  sellerPhone: string;
  deliveryLocation: string;
  orderNote?: string;
  status: OrderStatus;
  statusNote: string;
  paymentStatus?: PaymentStatus;
  paymentReference?: string;
  checkoutUrl?: string;
  dispute?: OrderDispute | null;
  deliveredAt?: string;
  autoReleaseAt?: string;
  createdAt: string;
  updatedAt: string;
  imageUrl: string;
}

export interface SchoolNewsItem {
  id: number | string;
  title: string;
  body: string;
  category: string;
  mediaUrl?: string | null;
  mediaType?: 'image' | 'video' | null;
  isPinned: boolean;
  publishedAt: string;
  authorName?: string;
}

export type StudentNewsTab =
  | 'For You'
  | 'Church News'
  | 'Conferences & Revival'
  | 'Missions & Grants'
  | 'Sermons & Faith';

export interface PortalNewsArticle {
  id: string;
  url: string;
  imageUrl: string | null;
  sourceName: string;
  publishedAt: string;
  provider: 'newsdata' | 'gnews' | 'worldnews' | 'rss';
  analyzedBy: 'gemini' | 'editor-rules';
  relevant: true;
  tab: StudentNewsTab;
  card_style: 'banner' | 'compact';
  badge: 'BREAKING' | 'APPLY NOW' | 'OUTREACH' | 'CHURCH' | 'UPDATE';
  headline: string;
  summary: string;
  action_text: 'Apply Now' | 'Read Full News';
  read_time: string;
  originalTitle?: string;
}

export interface CampusAd {
  id: number | string;
  advertiserId?: number;
  advertiserName: string;
  advertiserDepartment?: string;
  productId?: number | null;
  adType: 'first_list' | 'media_ad' | 'admin_payment';
  title: string;
  description: string;
  mediaUrl?: string | null;
  mediaType?: 'image' | 'video' | null;
  amountNaira: number;
  durationDays?: number;
  targetProductOrLink?: string | null;
  rejectionReason?: string | null;
  status: 'pending_approval' | 'approved' | 'rejected' | 'expired' | 'completed' | 'pending' | 'active';
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt: string;
}

export interface StudentProfile {
  id?: string;
  role?: 'student' | 'school_admin' | 'super_admin';
  walletBalance?: number;
  isBanned?: boolean;
  name: string;
  email: string;
  gender: StudentGender;
  department: string;
  level: StudentLevel;
  matricNumber: string;
  hostelZone: string;
  roomNumber: string;
  phone: string;
  availability: AvailabilityStatus;
  avatarUrl: string;
  hasCustomAvatar?: boolean;
  isGoogleSignedIn?: boolean;
  registrationCompleted?: boolean;
}

export type NotificationKind =
  | 'order'
  | 'flash_drop'
  | 'registration'
  | 'video'
  | 'listing'
  | 'news'
  | 'dispute'
  | 'ad'
  | 'commission'
  | 'wallet'
  | 'skill_booking'
  | 'comment';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  kind: NotificationKind;
}

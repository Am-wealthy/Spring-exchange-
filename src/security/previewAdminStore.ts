import crypto from 'crypto';
import {
  AppUserRole,
  getSchoolAdminEmail,
  getSchoolAdminPassword,
  getSuperAdminEmail,
  getSuperAdminPassword,
  resolveRoleForVerifiedEmail,
  verifySchoolAdminCredentials,
  verifySuperAdminCredentials,
} from './adminPolicy.ts';
import { koboToNaira } from '../utils/marketplace.js';

import { verifyPassword } from './crypto.ts';

export interface PreviewAdminUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: AppUserRole;
  gender: string | null;
  department: string | null;
  level: string | null;
  registrationNumber: string | null;
  avatarUrl: string | null;
  avatarPublicId?: string | null;
  isActive: boolean;
  password?: string;
  passwordHash?: string;
  createdAt: string;
}

export interface PreviewSchoolNews {
  id: number;
  authorId: number;
  authorName: string;
  title: string;
  body: string;
  category: string;
  mediaUrl: string | null;
  mediaType: 'image' | 'video' | null;
  isPinned: boolean;
  publishedAt: string;
  updatedAt: string;
}

export interface PreviewSchoolVideo {
  id: number;
  uploaderId: number;
  title: string;
  caption: string;
  activityType: string;
  department: string | null;
  cloudinaryPublicId: string;
  secureUrl: string;
  thumbnailUrl: string | null;
  likesCount: number;
  shareCount: number;
  isSchoolOfficial: boolean;
  createdAt: string;
}

export interface PreviewRevenueLedgerEntry {
  id: number;
  sourceType: 'order_commission' | 'skill_commission' | 'advertisement' | 'admin_payment' | 'owner_withdrawal';
  amountKobo: number;
  reference: string;
  payerUserId: number | null;
  payerName: string;
  payerEmail: string;
  description: string;
  createdAt: string;
}

export const revokedPreviewTokenJtis = new Set<string>();

const previewNewsStore: PreviewSchoolNews[] = [];
const previewVideoStore: PreviewSchoolVideo[] = [];
const previewUsersStore: PreviewAdminUser[] = [
  {
    id: -100,
    uid: 'supa_admin_default',
    email: getSuperAdminEmail(),
    fullName: 'Spring Market Admin',
    role: 'super_admin',
    gender: null,
    department: 'Platform Administration',
    level: null,
    registrationNumber: null,
    avatarUrl: null,
    isActive: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: -101,
    uid: 'school_admin_default',
    email: getSchoolAdminEmail(),
    fullName: 'Wordspring Church Admin',
    role: 'school_admin',
    gender: null,
    department: 'Wordspring Church Office & Member Care',
    level: null,
    registrationNumber: null,
    avatarUrl: null,
    isActive: true,
    createdAt: new Date().toISOString(),
  },
];

const previewRevenueWalletState = {
  balanceKobo: 0,
  totalCommissionsKobo: 0,
  totalAdRevenueKobo: 0,
  totalRefundedKobo: 0,
  totalWithdrawnKobo: 0,
  currency: 'NGN',
  updatedAt: new Date().toISOString(),
};
const previewRevenueLedger: PreviewRevenueLedgerEntry[] = [];

let previewEntitySeq = 1;
let previewUserSeq = 1;

function sanitizePreviewUser(
  user: PreviewAdminUser
): Omit<PreviewAdminUser, 'password' | 'passwordHash'> {
  const { password: _pw, passwordHash: _ph, ...safe } = user;
  return safe;
}

export function getPreviewSchoolAdminUser() {
  const existing = previewUsersStore.find((u) => u.id === -101) || previewUsersStore[1];
  return sanitizePreviewUser(existing);
}

export function getPreviewSuperAdminUser() {
  const existing = previewUsersStore.find((u) => u.id === -100) || previewUsersStore[0];
  return sanitizePreviewUser(existing);
}

export function getPreviewAdminUserById(id: number) {
  const found = previewUsersStore.find((u) => u.id === id);
  return found ? sanitizePreviewUser(found) : null;
}

export function isPreviewSuperAdminClaimed(): boolean {
  if (getSuperAdminPassword()) return true;
  const supa = previewUsersStore.find((u) => u.id === -100 || u.email === getSuperAdminEmail());
  return Boolean(supa?.passwordHash);
}

export function registerPreviewMember(params: {
  email: string;
  passwordHash: string;
  fullName: string;
  department?: string | null;
  level?: string | null;
  registrationNumber?: string | null;
}) {
  const normalized = params.email.trim().toLowerCase();
  if (!normalized || !params.passwordHash) {
    return { error: 'Email and password are required.', status: 400 as const };
  }

  if (normalized === getSchoolAdminEmail()) {
    return {
      error: 'Forbidden: reserved Church Admin email cannot be registered publicly.',
      status: 403 as const,
    };
  }

  if (normalized === getSuperAdminEmail()) {
    const supa = previewUsersStore.find((u) => u.id === -100 || u.email === normalized);
    if (!supa || getSuperAdminPassword() || supa.passwordHash) {
      return {
        error: 'Forbidden: reserved Market Admin email cannot be registered publicly.',
        status: 403 as const,
      };
    }
    // One-time atomic preview claim before SUPER_ADMIN_PASSWORD is configured; locks immediately
    supa.passwordHash = params.passwordHash;
    if (params.fullName.trim()) {
      supa.fullName = params.fullName.trim();
    }
    if (params.department) {
      supa.department = params.department;
    }
    if (params.level) {
      supa.level = params.level;
    }
    if (params.registrationNumber) {
      supa.registrationNumber = params.registrationNumber;
    }
    return {
      created: true as const,
      claimedPreviewAdmin: true as const,
      user: sanitizePreviewUser(supa),
    };
  }

  const existing = previewUsersStore.find((u) => u.email === normalized);
  if (existing) {
    return {
      error: 'An account with this email already exists.',
      status: 409 as const,
    };
  }

  const created: PreviewAdminUser = {
    id: previewUserSeq++,
    uid: `stu_${crypto.randomUUID()}`,
    email: normalized,
    fullName: params.fullName.trim(),
    role: 'student',
    gender: null,
    department: params.department || null,
    level: params.level || null,
    registrationNumber: params.registrationNumber || null,
    avatarUrl: null,
    isActive: true,
    passwordHash: params.passwordHash,
    createdAt: new Date().toISOString(),
  };
  previewUsersStore.push(created);
  return {
    created: true as const,
    claimedPreviewAdmin: false as const,
    user: sanitizePreviewUser(created),
  };
}

export function verifyPreviewPasswordLogin(email: string, password: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) return null;

  if (verifySuperAdminCredentials(normalized, password)) {
    return getPreviewSuperAdminUser();
  }
  if (verifySchoolAdminCredentials(normalized, password)) {
    const defaultSchoolAdmin = previewUsersStore.find((u) => u.id === -101);
    if (!defaultSchoolAdmin || !defaultSchoolAdmin.isActive || defaultSchoolAdmin.role !== 'school_admin') {
      return null;
    }
    return sanitizePreviewUser(defaultSchoolAdmin);
  }

  const matched = previewUsersStore.find((u) => u.email === normalized);
  if (!matched || !matched.isActive || !matched.password) return null;

  const bufA = Buffer.from(password, 'utf8');
  const bufB = Buffer.from(matched.password, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }
  return sanitizePreviewUser(matched);
}

export async function verifyPreviewPasswordLoginAsync(email: string, password: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized || !password) return null;

  // Configured env secrets always override any fallback claim hash
  if (verifySuperAdminCredentials(normalized, password)) {
    return getPreviewSuperAdminUser();
  }
  if (verifySchoolAdminCredentials(normalized, password)) {
    const defaultSchoolAdmin = previewUsersStore.find((u) => u.id === -101);
    if (!defaultSchoolAdmin || !defaultSchoolAdmin.isActive || defaultSchoolAdmin.role !== 'school_admin') {
      return null;
    }
    return sanitizePreviewUser(defaultSchoolAdmin);
  }

  if (normalized === getSuperAdminEmail() && getSuperAdminPassword()) {
    return null;
  }

  const matched = previewUsersStore.find((u) => u.email === normalized);
  if (!matched || !matched.isActive) return null;

  if (matched.passwordHash) {
    const valid = await verifyPassword(password, matched.passwordHash);
    return valid ? sanitizePreviewUser(matched) : null;
  }

  return verifyPreviewPasswordLogin(normalized, password);
}

export function upsertPreviewGoogleUser(params: {
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
}) {
  const normalized = params.email.trim().toLowerCase();
  const existing = previewUsersStore.find((u) => u.email === normalized);
  if (existing) {
    existing.role = resolveRoleForVerifiedEmail(normalized, existing.role);
    existing.avatarUrl = params.avatarUrl || existing.avatarUrl;
    return sanitizePreviewUser(existing);
  }

  const created: PreviewAdminUser = {
    id: previewUserSeq++,
    uid: params.uid,
    email: normalized,
    fullName: params.fullName,
    role: resolveRoleForVerifiedEmail(normalized),
    gender: null,
    department: null,
    level: null,
    registrationNumber: null,
    avatarUrl: params.avatarUrl,
    isActive: true,
    createdAt: new Date().toISOString(),
  };
  previewUsersStore.push(created);
  return sanitizePreviewUser(created);
}

export function assignPreviewSchoolAdmin(params: {
  email: string;
  fullName: string;
  password: string;
}) {
  const normalized = params.email.trim().toLowerCase();
  const existing = previewUsersStore.find((u) => u.email === normalized);
  if (existing) {
    existing.role = 'school_admin';
    existing.fullName = params.fullName || existing.fullName;
    if (params.password.length >= 6) {
      existing.password = params.password;
    }
    existing.isActive = true;
    return { created: false as const, user: sanitizePreviewUser(existing) };
  }

  if (params.password.length < 6) {
    return {
      error: 'A password of at least 6 characters is required when creating a new Church Admin.',
    };
  }

  const user: PreviewAdminUser = {
    id: previewUserSeq++,
    uid: `schadm_${crypto.randomUUID()}`,
    email: normalized,
    fullName: params.fullName || 'Church Administrator',
    role: 'school_admin',
    gender: null,
    department: 'Wordspring Church Administration',
    level: null,
    registrationNumber: null,
    avatarUrl: null,
    isActive: true,
    password: params.password,
    createdAt: new Date().toISOString(),
  };
  previewUsersStore.push(user);
  return { created: true as const, user: sanitizePreviewUser(user) };
}

export function revokePreviewSchoolAdmin(targetId: number) {
  const target = previewUsersStore.find((u) => u.id === targetId);
  if (!target) return { error: 'User not found.', status: 404 as const };
  if (target.email === getSuperAdminEmail() || target.role === 'super_admin') {
    return { error: 'Cannot revoke Market Admin.', status: 403 as const };
  }
  target.role = 'student';
  if (target.email === getSchoolAdminEmail()) {
    const configured = getSchoolAdminPassword();
    if (configured) {
      target.password = configured;
    } else {
      delete target.password;
    }
  }
  return { user: sanitizePreviewUser(target) };
}

export function togglePreviewUserStatus(targetId: number, isActive: boolean) {
  const target = previewUsersStore.find((u) => u.id === targetId);
  if (!target) return { error: 'User not found.', status: 404 as const };
  if (target.email === getSuperAdminEmail() || target.role === 'super_admin') {
    return { error: 'Cannot suspend Market Admin.', status: 403 as const };
  }
  target.isActive = isActive;
  return { user: sanitizePreviewUser(target) };
}

export function getPreviewSuperAdminOverview() {
  const safeUsers = previewUsersStore.map(sanitizePreviewUser);
  const schoolAdminsCount = safeUsers.filter(
    (u) => u.role === 'school_admin' || u.role === 'admin'
  ).length;

  return {
    success: true,
    metrics: {
      usersCount: safeUsers.length,
      schoolAdminsCount,
      ordersCount: 0,
      bookingsCount: 0,
      activeAdsCount: 0,
      pendingAdsCount: 0,
      supaWalletBalanceNaira: koboToNaira(previewRevenueWalletState.balanceKobo),
      revenueWalletBalanceNaira: koboToNaira(previewRevenueWalletState.balanceKobo),
      totalRefundedNaira: koboToNaira(previewRevenueWalletState.totalRefundedKobo),
      totalWithdrawnNaira: koboToNaira(previewRevenueWalletState.totalWithdrawnKobo),
      commissionRevenueNaira: koboToNaira(previewRevenueWalletState.totalCommissionsKobo),
      adRevenueNaira: koboToNaira(previewRevenueWalletState.totalAdRevenueKobo),
      totalPlatformRevenueNaira: koboToNaira(
        previewRevenueWalletState.totalCommissionsKobo + previewRevenueWalletState.totalAdRevenueKobo
      ),
      totalCampusWalletPoolNaira: 0,
      totalEscrowNaira: 0,
    },
    revenueWallet: {
      balanceNaira: koboToNaira(previewRevenueWalletState.balanceKobo),
      totalCommissionsNaira: koboToNaira(previewRevenueWalletState.totalCommissionsKobo),
      totalAdRevenueNaira: koboToNaira(previewRevenueWalletState.totalAdRevenueKobo),
      totalRefundedNaira: koboToNaira(previewRevenueWalletState.totalRefundedKobo),
      totalWithdrawnNaira: koboToNaira(previewRevenueWalletState.totalWithdrawnKobo),
      currency: previewRevenueWalletState.currency,
      updatedAt: previewRevenueWalletState.updatedAt,
    },
    revenueLedger: previewRevenueLedger.map((r) => ({
      ...r,
      amountNaira: koboToNaira(r.amountKobo),
    })),
    advertisements: [],
    users: safeUsers,
  };
}

export function getPreviewRevenueWalletData() {
  const supa = getPreviewSuperAdminUser();
  return {
    success: true,
    revenueWallet: {
      ownerId: supa.id,
      ownerEmail: supa.email,
      balanceNaira: koboToNaira(previewRevenueWalletState.balanceKobo),
      totalCommissionsNaira: koboToNaira(previewRevenueWalletState.totalCommissionsKobo),
      totalAdRevenueNaira: koboToNaira(previewRevenueWalletState.totalAdRevenueKobo),
      totalRefundedNaira: koboToNaira(previewRevenueWalletState.totalRefundedKobo),
      totalWithdrawnNaira: koboToNaira(previewRevenueWalletState.totalWithdrawnKobo),
      currency: previewRevenueWalletState.currency,
    },
    ledger: previewRevenueLedger.map((r) => ({
      ...r,
      amountNaira: koboToNaira(r.amountKobo),
    })),
  };
}

export function withdrawFromPreviewRevenueWallet(
  amountKobo: number,
  amountNaira: number,
  note: string,
  withdrawnBy: string
) {
  if (previewRevenueWalletState.balanceKobo < amountKobo) {
    return {
      error: `Insufficient platform revenue balance (available: ₦${koboToNaira(previewRevenueWalletState.balanceKobo).toLocaleString('en-NG')}).`,
      status: 400 as const,
    };
  }
  const supa = getPreviewSuperAdminUser();
  const reference = `WDR-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  previewRevenueWalletState.balanceKobo -= amountKobo;
  previewRevenueWalletState.totalWithdrawnKobo += amountKobo;
  previewRevenueWalletState.updatedAt = new Date().toISOString();

  previewRevenueLedger.unshift({
    id: previewEntitySeq++,
    sourceType: 'owner_withdrawal',
    amountKobo,
    reference,
    payerUserId: supa.id,
    payerName: supa.fullName,
    payerEmail: withdrawnBy,
    description: `Owner withdrawal (${note})`,
    createdAt: new Date().toISOString(),
  });

  return {
    reference,
    withdrawnNaira: amountNaira,
    newBalanceNaira: koboToNaira(previewRevenueWalletState.balanceKobo),
    totalWithdrawnNaira: koboToNaira(previewRevenueWalletState.totalWithdrawnKobo),
  };
}

export function listPreviewNews(): PreviewSchoolNews[] {
  return [...previewNewsStore].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
  });
}

export function createPreviewNews(input: {
  authorId: number;
  authorName: string;
  title: string;
  body: string;
  category: string;
  mediaUrl: string | null;
  mediaType: 'image' | 'video' | null;
  isPinned: boolean;
}): PreviewSchoolNews {
  const now = new Date().toISOString();
  const post: PreviewSchoolNews = {
    id: previewEntitySeq++,
    authorId: input.authorId,
    authorName: input.authorName || 'Church Admin',
    title: input.title,
    body: input.body,
    category: input.category,
    mediaUrl: input.mediaUrl,
    mediaType: input.mediaType,
    isPinned: input.isPinned,
    publishedAt: now,
    updatedAt: now,
  };
  previewNewsStore.unshift(post);
  return post;
}

export function updatePreviewNews(
  id: number,
  patch: Partial<Pick<PreviewSchoolNews, 'title' | 'body' | 'category' | 'mediaUrl' | 'mediaType' | 'isPinned'>>
): PreviewSchoolNews | null {
  const target = previewNewsStore.find((n) => n.id === id);
  if (!target) return null;
  if (patch.title !== undefined) target.title = patch.title;
  if (patch.body !== undefined) target.body = patch.body;
  if (patch.category !== undefined) target.category = patch.category;
  if (patch.mediaUrl !== undefined) target.mediaUrl = patch.mediaUrl;
  if (patch.mediaType !== undefined) target.mediaType = patch.mediaType;
  if (patch.isPinned !== undefined) target.isPinned = patch.isPinned;
  target.updatedAt = new Date().toISOString();
  return target;
}

export function deletePreviewNews(id: number): boolean {
  const idx = previewNewsStore.findIndex((n) => n.id === id);
  if (idx === -1) return false;
  previewNewsStore.splice(idx, 1);
  return true;
}

export function listPreviewVideos(): PreviewSchoolVideo[] {
  return [...previewVideoStore].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function createPreviewVideo(input: {
  uploaderId: number;
  title: string;
  caption: string;
  activityType: string;
  department: string | null;
  cloudinaryPublicId: string;
  secureUrl: string;
  thumbnailUrl: string | null;
  isSchoolOfficial: boolean;
}): PreviewSchoolVideo {
  const video: PreviewSchoolVideo = {
    id: previewEntitySeq++,
    uploaderId: input.uploaderId,
    title: input.title,
    caption: input.caption,
    activityType: input.activityType,
    department: input.department,
    cloudinaryPublicId: input.cloudinaryPublicId,
    secureUrl: input.secureUrl,
    thumbnailUrl: input.thumbnailUrl,
    likesCount: 0,
    shareCount: 0,
    isSchoolOfficial: input.isSchoolOfficial,
    createdAt: new Date().toISOString(),
  };
  previewVideoStore.unshift(video);
  return video;
}

export function deletePreviewVideo(id: number): boolean {
  const idx = previewVideoStore.findIndex((v) => v.id === id);
  if (idx === -1) return false;
  previewVideoStore.splice(idx, 1);
  return true;
}

export function incrementPreviewVideoShare(id: number): { id: number; shareCount: number } | null {
  const video = previewVideoStore.find((v) => v.id === id);
  if (!video) return null;
  video.shareCount += 1;
  return { id: video.id, shareCount: video.shareCount };
}

export function updatePreviewUserAvatar(
  userId: number,
  avatarUrl: string,
  avatarPublicId: string | null
): { user: Omit<PreviewAdminUser, 'password' | 'passwordHash'>; previousAvatarPublicId: string | null } | null {
  const target = previewUsersStore.find((u) => u.id === userId);
  if (!target) return null;
  const previousAvatarPublicId = target.avatarPublicId ?? null;
  target.avatarUrl = avatarUrl;
  target.avatarPublicId = avatarPublicId;
  return {
    user: sanitizePreviewUser(target),
    previousAvatarPublicId,
  };
}

export interface PreviewProduct {
  id: number;
  sellerId: number;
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
  isPromoted: boolean;
  priorityRank: number;
  zone: string;
  locationDetails: string;
  imageUrl: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PreviewOrderDispute {
  id: number;
  orderId: number;
  buyerId: number;
  sellerId: number;
  reason: string;
  description: string;
  evidenceUrls: Array<{ url: string; mediaType: 'image' | 'video'; label?: string }>;
  status: 'open' | 'resolved_seller' | 'resolved_refund';
  resolvedById: number | null;
  resolutionNote: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface PreviewOrder {
  id: number;
  orderNumber: string;
  buyerId: number;
  sellerId: number;
  productId: number;
  quantity: number;
  unitPriceKobo: number;
  totalAmountKobo: number;
  platformFeeKobo: number;
  sellerPayoutKobo: number;
  isFlashDropOrder: boolean;
  deliveryLocation: string;
  orderNote: string | null;
  status:
    | 'paid'
    | 'preparing'
    | 'ready_for_pickup'
    | 'shipped'
    | 'delivered_by_vendor'
    | 'completed'
    | 'disputed'
    | 'refunded';
  escrowReleased: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const previewProductsStore: PreviewProduct[] = [];
const previewOrdersStore: PreviewOrder[] = [];
const previewDisputesStore: PreviewOrderDispute[] = [];
const previewWalletsStore = new Map<number, { balanceKobo: number; escrowBalanceKobo: number }>();

export function getOrCreatePreviewWallet(userId: number) {
  let wallet = previewWalletsStore.get(userId);
  if (!wallet) {
    wallet = { balanceKobo: 0, escrowBalanceKobo: 0 };
    previewWalletsStore.set(userId, wallet);
  }
  return wallet;
}

export function listPreviewProducts(): PreviewProduct[] {
  return previewProductsStore.filter((p) => p.isActive);
}

export function createPreviewProduct(input: Omit<PreviewProduct, 'id' | 'isPromoted' | 'priorityRank' | 'isActive' | 'createdAt' | 'updatedAt'>): PreviewProduct {
  const now = new Date();
  const created: PreviewProduct = {
    ...input,
    id: previewEntitySeq++,
    isPromoted: false,
    priorityRank: 0,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  previewProductsStore.unshift(created);
  return created;
}

export function listPreviewOrdersForBuyer(buyerId: number) {
  return previewOrdersStore
    .filter((o) => o.buyerId === buyerId)
    .map((o) => {
      const prod = previewProductsStore.find((p) => p.id === o.productId);
      const disp = previewDisputesStore.find((d) => d.orderId === o.id) || null;
      return {
        ...o,
        totalAmountNaira: koboToNaira(o.totalAmountKobo),
        unitPriceNaira: koboToNaira(o.unitPriceKobo),
        productTitle: prod?.title || `Product #${o.productId}`,
        productImageUrl: prod?.imageUrl || null,
        dispute: disp,
      };
    });
}

export function listPreviewOrdersForSeller(sellerId: number) {
  return previewOrdersStore
    .filter((o) => o.sellerId === sellerId)
    .map((o) => {
      const prod = previewProductsStore.find((p) => p.id === o.productId);
      const disp = previewDisputesStore.find((d) => d.orderId === o.id) || null;
      return {
        ...o,
        totalAmountNaira: koboToNaira(o.totalAmountKobo),
        unitPriceNaira: koboToNaira(o.unitPriceKobo),
        productTitle: prod?.title || `Product #${o.productId}`,
        productImageUrl: prod?.imageUrl || null,
        dispute: disp,
      };
    });
}

export function listPreviewDisputes() {
  return previewDisputesStore.map((d) => ({ ...d }));
}

export function getPreviewOrderById(orderId: number) {
  return previewOrdersStore.find((o) => o.id === orderId) || null;
}

export function addPreviewOrder(order: Omit<PreviewOrder, 'id' | 'createdAt' | 'updatedAt'>): PreviewOrder {
  const now = new Date();
  const created: PreviewOrder = {
    ...order,
    id: previewEntitySeq++,
    createdAt: now,
    updatedAt: now,
  };
  previewOrdersStore.unshift(created);
  return created;
}

export function createPreviewDispute(input: Omit<PreviewOrderDispute, 'id' | 'createdAt' | 'resolvedAt'>): PreviewOrderDispute {
  const created: PreviewOrderDispute = {
    ...input,
    id: previewEntitySeq++,
    createdAt: new Date(),
    resolvedAt: null,
  };
  previewDisputesStore.unshift(created);
  return created;
}

export function getPreviewDisputeByOrderId(orderId: number): PreviewOrderDispute | null {
  return previewDisputesStore.find((d) => d.orderId === orderId) || null;
}

export function creditPreviewPlatformCommission(amountKobo: number, payerUserId: number, orderNumber: string, orderId: number) {
  if (amountKobo <= 0) return;
  previewRevenueWalletState.balanceKobo += amountKobo;
  previewRevenueWalletState.totalCommissionsKobo += amountKobo;
  previewRevenueWalletState.updatedAt = new Date().toISOString();
  const payer = previewUsersStore.find((u) => u.id === payerUserId);
  previewRevenueLedger.unshift({
    id: previewEntitySeq++,
    sourceType: 'order_commission',
    amountKobo,
    reference: `COM-${orderNumber}`,
    payerUserId,
    payerName: payer?.fullName || 'Wordspring Member',
    payerEmail: payer?.email || '',
    description: `5% platform commission on Order #${orderNumber} (#${orderId})`,
    createdAt: new Date().toISOString(),
  });
}


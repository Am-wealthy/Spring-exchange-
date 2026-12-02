import { Router } from 'express';
import {
  getCurrentUser,
  getOptionalSession,
  loginWithGoogle,
  loginWithPassword,
  logoutSession,
  refreshSession,
  registerStudent,
  superAdminLogin,
  updateProfileAvatar,
} from '../controllers/authController.ts';
import {
  assignSchoolAdmin,
  getAdminOverview,
  getPlatformRevenueWallet,
  getSchoolAdminOverview,
  getSuperAdminOverview,
  resolveAdminOrder,
  reviewAdvertisement,
  revokeSchoolAdmin,
  toggleUserStatus,
  updateAdStatus,
  withdrawPlatformRevenueWallet,
} from '../controllers/adminController.ts';
import {
  createStudentAdvertisement,
  getMediaUploadSignature,
  listActiveAds,
  listMyAds,
  signMediaUpload,
} from '../controllers/adsController.ts';
import {
  getMyWallet,
  handleSquadWebhook,
  initiateWalletFunding,
} from '../controllers/walletController.ts';
import {
  checkoutCampusSatchel,
  confirmOrderDelivery,
  createProduct,
  listMyBuyingOrders,
  listMyOrders,
  listMySellingOrders,
  listProducts,
  placeProductOrder,
  submitOrderDispute,
  updateOrderLifecycle,
  updateSellerOrderStatus,
} from '../controllers/marketplaceController.ts';
import {
  bookSkill,
  completeSkillBooking,
  createSkill,
  listSkills,
} from '../controllers/skillsController.ts';
import {
  addVideoComment,
  createSchoolNews,
  createVideoMetadata,
  deleteSchoolNews,
  deleteVideo,
  getCloudinaryUploadSignature,
  getStudentNewsPortal,
  listMyNotifications,
  listSchoolNews,
  listVideos,
  markNotificationRead,
  shareVideo,
  toggleVideoLike,
  updateSchoolNews,
} from '../controllers/videoNewsController.ts';
import {
  allowListBody,
  apiRateLimiter,
  authRateLimiter,
  blockAdminSignupInjection,
  commentRateLimiter,
  enforceNoGuestMutations,
  requireAuth,
  requireSchoolAdmin,
  requireSuperAdmin,
  shareRateLimiter,
} from '../middleware/security.ts';

export const apiRouter = Router();

apiRouter.use(apiRateLimiter);
apiRouter.use(enforceNoGuestMutations);

// SECTION 1: Authentication, Google OAuth2 & Roles
apiRouter.post(
  '/auth/register',
  authRateLimiter,
  blockAdminSignupInjection,
  allowListBody(['email', 'password', 'fullName', 'name', 'department', 'level', 'registrationNumber']),
  registerStudent
);
apiRouter.post(
  '/auth/login',
  authRateLimiter,
  allowListBody(['email', 'password']),
  loginWithPassword
);
apiRouter.post(
  '/auth/super-login',
  authRateLimiter,
  allowListBody(['email', 'password']),
  superAdminLogin
);
apiRouter.post(
  '/auth/google',
  authRateLimiter,
  blockAdminSignupInjection,
  allowListBody(['idToken']),
  loginWithGoogle
);
apiRouter.post('/auth/refresh', authRateLimiter, allowListBody(['refreshToken']), refreshSession);
apiRouter.post('/auth/logout', requireAuth, allowListBody(['refreshToken']), logoutSession);
apiRouter.get('/auth/me', requireAuth, getCurrentUser);
apiRouter.get('/auth/session', getOptionalSession);
apiRouter.patch(
  '/users/profile/avatar',
  requireAuth,
  allowListBody(['secure_url', 'secureUrl', 'public_id', 'publicId']),
  updateProfileAvatar
);

// SECTION 2: Internal Wallet & Squad GTCO Webhook
apiRouter.get('/wallet', requireAuth, getMyWallet);
apiRouter.post('/wallet/fund', requireAuth, allowListBody(['amount']), initiateWalletFunding);
apiRouter.post('/webhooks/squad', handleSquadWebhook);

// SECTION 3: Products, Flash Drops, Split Orders, Satchel Checkout & Buyer/Seller Disputes
apiRouter.get('/products', listProducts);
apiRouter.post(
  '/products',
  requireAuth,
  allowListBody([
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
  ]),
  createProduct
);
apiRouter.get('/orders', requireAuth, listMyOrders);
apiRouter.get('/orders/buying', requireAuth, listMyBuyingOrders);
apiRouter.get('/orders/selling', requireAuth, listMySellingOrders);
apiRouter.post(
  '/orders/checkout',
  requireAuth,
  allowListBody([
    'items',
    'deliveryLocation',
    'delivery_location',
    'orderNote',
    'order_note',
    'productId',
    'product_id',
    'quantity',
    'isFlashDrop',
    'is_flash_drop',
  ]),
  checkoutCampusSatchel
);
apiRouter.post(
  '/orders',
  requireAuth,
  allowListBody([
    'productId',
    'product_id',
    'quantity',
    'deliveryLocation',
    'delivery_location',
    'orderNote',
    'order_note',
    'isFlashDrop',
    'is_flash_drop',
    'idempotencyKey',
    'idempotency_key',
  ]),
  placeProductOrder
);
apiRouter.patch('/orders/:id/confirm-delivery', requireAuth, confirmOrderDelivery);
apiRouter.patch(
  '/orders/:id/update-status',
  requireAuth,
  allowListBody(['status']),
  updateSellerOrderStatus
);
apiRouter.patch(
  '/orders/:id/status',
  requireAuth,
  allowListBody(['status']),
  updateOrderLifecycle
);
apiRouter.post(
  '/orders/:id/dispute',
  requireAuth,
  allowListBody(['reason', 'description', 'evidenceUrls', 'evidence_urls']),
  submitOrderDispute
);

// SECTION 4: Student Skills & Service Booking
apiRouter.get('/skills', listSkills);
apiRouter.post(
  '/skills',
  requireAuth,
  allowListBody([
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
  ]),
  createSkill
);
apiRouter.post(
  '/skills/:id/book',
  requireAuth,
  allowListBody([
    'scheduledStart',
    'scheduled_start',
    'scheduledEnd',
    'scheduled_end',
    'meetupLocation',
    'meetup_location',
    'notes',
  ]),
  bookSkill
);
apiRouter.post('/skill-bookings/:id/complete', requireAuth, completeSkillBooking);

// SECTION 5: Cloudinary Media/Videos, Social Engagement, School News & Notifications
apiRouter.post(
  '/media/sign-upload',
  requireAuth,
  allowListBody(['mimeType', 'mime_type', 'contentType', 'fileSize', 'file_size', 'purpose']),
  signMediaUpload
);
apiRouter.get('/media/upload-signature', requireAuth, getMediaUploadSignature);
apiRouter.get('/videos/upload-signature', requireAuth, getCloudinaryUploadSignature);
apiRouter.get('/videos', listVideos);
apiRouter.post(
  '/videos',
  requireAuth,
  allowListBody([
    'title',
    'caption',
    'activityType',
    'department',
    'public_id',
    'publicId',
    'secure_url',
    'secureUrl',
    'thumbnailUrl',
    'isSchoolOfficial',
  ]),
  createVideoMetadata
);
apiRouter.delete('/videos/:id', requireAuth, deleteVideo);
apiRouter.post('/videos/:id/like', requireAuth, toggleVideoLike);
apiRouter.post('/videos/:id/share', requireAuth, shareRateLimiter, shareVideo);
apiRouter.post(
  '/videos/:id/comments',
  requireAuth,
  commentRateLimiter,
  allowListBody(['body', 'text']),
  addVideoComment
);

apiRouter.get('/news', listSchoolNews);
apiRouter.get('/news/portal', getStudentNewsPortal);
apiRouter.post(
  '/news',
  requireAuth,
  requireSchoolAdmin,
  allowListBody(['title', 'headline', 'body', 'body_text', 'category', 'isPinned', 'mediaUrl', 'mediaType', 'video_url']),
  createSchoolNews
);
apiRouter.patch(
  '/news/:id',
  requireAuth,
  requireSchoolAdmin,
  allowListBody(['title', 'headline', 'body', 'body_text', 'category', 'isPinned', 'mediaUrl', 'mediaType', 'video_url']),
  updateSchoolNews
);
apiRouter.put(
  '/news/:id',
  requireAuth,
  requireSchoolAdmin,
  allowListBody(['title', 'headline', 'body', 'body_text', 'category', 'isPinned', 'mediaUrl', 'mediaType', 'video_url']),
  updateSchoolNews
);
apiRouter.delete('/news/:id', requireAuth, requireSchoolAdmin, deleteSchoolNews);

apiRouter.get('/notifications', requireAuth, listMyNotifications);
apiRouter.patch('/notifications/:id/read', requireAuth, markNotificationRead);

// SECTION 6: Student Advertisements & Payments to Supa Admin
apiRouter.get('/ads', listActiveAds);
apiRouter.get('/ads/mine', requireAuth, listMyAds);
apiRouter.post(
  '/ads',
  requireAuth,
  allowListBody([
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
  ]),
  createStudentAdvertisement
);

// SCHOOL ADMIN PORTAL (/school-admin) — Guarded by requireSchoolAdmin
apiRouter.get('/school-admin/overview', requireAuth, requireSchoolAdmin, getSchoolAdminOverview);
apiRouter.patch(
  '/school-admin/orders/:id/resolve',
  requireAuth,
  requireSchoolAdmin,
  allowListBody(['resolution', 'action', 'resolutionNote']),
  resolveAdminOrder
);

// Compatibility alias for /api/admin/* guarded by requireSchoolAdmin
apiRouter.get('/admin/overview', requireAuth, requireSchoolAdmin, getAdminOverview);
apiRouter.patch(
  '/admin/orders/:id/resolve',
  requireAuth,
  requireSchoolAdmin,
  allowListBody(['resolution', 'action', 'resolutionNote']),
  resolveAdminOrder
);
apiRouter.patch(
  '/admin/users/:id/status',
  requireAuth,
  requireSuperAdmin,
  allowListBody(['isActive']),
  toggleUserStatus
);

// SUPA ADMIN PORTAL (/bobo) — Strictly boboike600@gmail.com via requireSuperAdmin
apiRouter.get('/super-admin/overview', requireAuth, requireSuperAdmin, getSuperAdminOverview);
apiRouter.get('/super-admin/revenue-wallet', requireAuth, requireSuperAdmin, getPlatformRevenueWallet);
apiRouter.post(
  '/super-admin/revenue-wallet/withdraw',
  requireAuth,
  requireSuperAdmin,
  allowListBody(['amount', 'note']),
  withdrawPlatformRevenueWallet
);
apiRouter.post(
  '/super-admin/school-admins',
  requireAuth,
  requireSuperAdmin,
  allowListBody(['email', 'fullName', 'password']),
  assignSchoolAdmin
);
apiRouter.patch(
  '/super-admin/school-admins/:id/revoke',
  requireAuth,
  requireSuperAdmin,
  revokeSchoolAdmin
);
apiRouter.patch(
  '/super-admin/ads/:id/status',
  requireAuth,
  requireSuperAdmin,
  allowListBody(['status', 'rejectionReason', 'reason']),
  updateAdStatus
);
apiRouter.post(
  '/super-admin/ads/:id/review',
  requireAuth,
  requireSuperAdmin,
  allowListBody(['status', 'rejectionReason', 'reason']),
  reviewAdvertisement
);
apiRouter.patch(
  '/super-admin/users/:id/status',
  requireAuth,
  requireSuperAdmin,
  allowListBody(['isActive']),
  toggleUserStatus
);

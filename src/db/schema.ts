import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Enums
export const userRoleEnum = pgEnum('user_role', [
  'student',
  'admin',
  'school_admin',
  'super_admin',
]);

export const walletTxTypeEnum = pgEnum('wallet_tx_type', [
  'credit',
  'debit',
  'escrow_hold',
  'escrow_release',
  'refund',
]);

export const walletTxStatusEnum = pgEnum('wallet_tx_status', [
  'pending',
  'success',
  'failed',
]);

export const orderStatusEnum = pgEnum('order_status', [
  'paid',
  'preparing',
  'ready_for_pickup',
  'shipped',
  'delivered_by_vendor',
  'completed',
  'disputed',
  'refunded',
]);

export const skillPricingTypeEnum = pgEnum('skill_pricing_type', [
  'hourly',
  'fixed',
]);

export const skillBookingStatusEnum = pgEnum('skill_booking_status', [
  'confirmed',
  'completed',
  'cancelled',
  'disputed',
]);

export const notificationKindEnum = pgEnum('notification_kind', [
  'order',
  'booking',
  'comment',
  'news',
  'wallet',
  'dispute',
  'ad',
  'commission',
]);

export const adTypeEnum = pgEnum('ad_type', [
  'first_list',
  'media_ad',
  'admin_payment',
]);

export const adStatusEnum = pgEnum('ad_status', [
  'pending_approval',
  'approved',
  'rejected',
  'expired',
  'pending',
  'active',
]);

export const disputeStatusEnum = pgEnum('dispute_status', [
  'open',
  'resolved_seller',
  'resolved_refund',
]);

export const revenueSourceEnum = pgEnum('revenue_source', [
  'order_commission',
  'skill_commission',
  'advertisement',
  'admin_payment',
  'ad_refund',
  'owner_withdrawal',
]);

// 1. Users
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  fullName: text('full_name').notNull(),
  role: userRoleEnum('role').notNull().default('student'),
  gender: text('gender'),
  department: text('department'),
  level: text('level'),
  registrationNumber: text('registration_number'),
  hostelZone: text('hostel_zone'),
  roomNumber: text('room_number'),
  phone: text('phone'),
  avatarUrl: text('avatar_url'),
  avatarPublicId: text('avatar_public_id'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 1b. Refresh Tokens & JWT Blacklist
export const refreshTokens = pgTable('refresh_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tokenBlacklist = pgTable('token_blacklist', {
  id: serial('id').primaryKey(),
  jti: text('jti').notNull().unique(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }).notNull().defaultNow(),
});

// 2. Wallets (stored in Kobo: 1 NGN = 100 Kobo to avoid floating-point precision loss)
export const wallets = pgTable('wallets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'cascade' }),
  balanceKobo: bigint('balance_kobo', { mode: 'number' }).notNull().default(0),
  escrowBalanceKobo: bigint('escrow_balance_kobo', { mode: 'number' }).notNull().default(0),
  currency: text('currency').notNull().default('NGN'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 3. Immutable Wallet Transactions Ledger
export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: serial('id').primaryKey(),
    walletId: integer('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'restrict' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    type: walletTxTypeEnum('type').notNull(),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    reference: text('reference').notNull().unique(),
    status: walletTxStatusEnum('status').notNull().default('pending'),
    provider: text('provider').notNull().default('internal'),
    description: text('description').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('wallet_tx_user_idx').on(table.userId),
    index('wallet_tx_ref_idx').on(table.reference),
  ]
);

// 4. Products & Flash Drops
export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    sellerId: integer('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    priceKobo: bigint('price_kobo', { mode: 'number' }).notNull(),
    stockQuantity: integer('stock_quantity').notNull(),
    isFlashDrop: boolean('is_flash_drop').notNull().default(false),
    flashPriceKobo: bigint('flash_price_kobo', { mode: 'number' }),
    flashStock: integer('flash_stock'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    isPromoted: boolean('is_promoted').notNull().default(false),
    promotedUntil: timestamp('promoted_until', { withTimezone: true }),
    priorityRank: integer('priority_rank').notNull().default(0),
    zone: text('zone').notNull().default('School Hostel'),
    locationDetails: text('location_details').notNull(),
    imageUrl: text('image_url'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('products_seller_idx').on(table.sellerId)]
);

// 5. Orders (Escrow-backed)
export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    orderNumber: text('order_number').notNull().unique(),
    buyerId: integer('buyer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sellerId: integer('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    quantity: integer('quantity').notNull(),
    unitPriceKobo: bigint('unit_price_kobo', { mode: 'number' }).notNull(),
    totalAmountKobo: bigint('total_amount_kobo', { mode: 'number' }).notNull(),
    platformFeeKobo: bigint('platform_fee_kobo', { mode: 'number' }).notNull().default(0),
    sellerPayoutKobo: bigint('seller_payout_kobo', { mode: 'number' }).notNull(),
    isFlashDropOrder: boolean('is_flash_drop_order').notNull().default(false),
    deliveryLocation: text('delivery_location').notNull(),
    orderNote: text('order_note'),
    status: orderStatusEnum('status').notNull().default('paid'),
    escrowReleased: boolean('escrow_released').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('orders_buyer_idx').on(table.buyerId),
    index('orders_seller_idx').on(table.sellerId),
    index('orders_product_idx').on(table.productId),
  ]
);

// 5b. Order Disputes (Buyer-filed disputes with Image / Video evidence, resolved by School Admin)
export const orderDisputes = pgTable(
  'order_disputes',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .unique()
      .references(() => orders.id, { onDelete: 'cascade' }),
    buyerId: integer('buyer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    sellerId: integer('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    reason: text('reason').notNull(),
    description: text('description').notNull(),
    evidenceUrls: jsonb('evidence_urls')
      .$type<Array<{ url: string; mediaType: 'image' | 'video'; label?: string }>>()
      .notNull()
      .default([]),
    status: disputeStatusEnum('status').notNull().default('open'),
    resolvedById: integer('resolved_by_id').references(() => users.id, { onDelete: 'set null' }),
    resolutionNote: text('resolution_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => [
    index('order_disputes_status_idx').on(table.status),
    index('order_disputes_buyer_idx').on(table.buyerId),
  ]
);

// 6. Skills & Skill Bookings
export const skills = pgTable(
  'skills',
  {
    id: serial('id').primaryKey(),
    providerId: integer('provider_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull(),
    pricingType: skillPricingTypeEnum('pricing_type').notNull().default('fixed'),
    hourlyRateKobo: bigint('hourly_rate_kobo', { mode: 'number' }),
    fixedPriceKobo: bigint('fixed_price_kobo', { mode: 'number' }),
    availableSlots: jsonb('available_slots')
      .$type<Array<{ day: string; startHour: string; endHour: string }>>()
      .notNull()
      .default([]),
    zone: text('zone').notNull().default('School Hostel'),
    locationDetails: text('location_details').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('skills_provider_idx').on(table.providerId)]
);

export const skillBookings = pgTable(
  'skill_bookings',
  {
    id: serial('id').primaryKey(),
    bookingNumber: text('booking_number').notNull().unique(),
    skillId: integer('skill_id')
      .notNull()
      .references(() => skills.id, { onDelete: 'restrict' }),
    clientId: integer('client_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    providerId: integer('provider_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    scheduledStart: timestamp('scheduled_start', { withTimezone: true }).notNull(),
    scheduledEnd: timestamp('scheduled_end', { withTimezone: true }).notNull(),
    hours: integer('hours').notNull().default(1),
    totalFeeKobo: bigint('total_fee_kobo', { mode: 'number' }).notNull(),
    platformFeeKobo: bigint('platform_fee_kobo', { mode: 'number' }).notNull().default(0),
    providerPayoutKobo: bigint('provider_payout_kobo', { mode: 'number' }).notNull(),
    meetupLocation: text('meetup_location').notNull(),
    notes: text('notes'),
    status: skillBookingStatusEnum('status').notNull().default('confirmed'),
    escrowReleased: boolean('escrow_released').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('skill_bookings_provider_slot_idx').on(
      table.providerId,
      table.scheduledStart,
      table.scheduledEnd
    ),
    index('skill_bookings_client_idx').on(table.clientId),
  ]
);

// 7. Cloudinary Social & School Videos, Likes & Comments
export const videos = pgTable(
  'videos',
  {
    id: serial('id').primaryKey(),
    uploaderId: integer('uploader_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    caption: text('caption').notNull(),
    activityType: text('activity_type').notNull(),
    department: text('department'),
    cloudinaryPublicId: text('cloudinary_public_id').notNull().unique(),
    secureUrl: text('secure_url').notNull(),
    thumbnailUrl: text('thumbnail_url'),
    durationSeconds: integer('duration_seconds'),
    isSchoolOfficial: boolean('is_school_official').notNull().default(false),
    likesCount: integer('likes_count').notNull().default(0),
    shareCount: integer('share_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('videos_uploader_idx').on(table.uploaderId)]
);

export const videoLikes = pgTable(
  'video_likes',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: integer('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('video_likes_user_video_unique').on(table.userId, table.videoId),
  ]
);

export const comments = pgTable(
  'comments',
  {
    id: serial('id').primaryKey(),
    videoId: integer('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('comments_video_idx').on(table.videoId)]
);

// 8. School News (School Admin managed)
export const schoolNews = pgTable('school_news', {
  id: serial('id').primaryKey(),
  authorId: integer('author_id')
    .notNull()
    .references(() => users.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  body: text('body').notNull(),
  category: text('category').notNull().default('Announcement'),
  mediaUrl: text('media_url'),
  mediaType: text('media_type'),
  isPinned: boolean('is_pinned').notNull().default(false),
  publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 9. Student Advertisements & Payments to Supa Admin
export const advertisements = pgTable(
  'advertisements',
  {
    id: serial('id').primaryKey(),
    advertiserId: integer('advertiser_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: integer('product_id').references(() => products.id, { onDelete: 'set null' }),
    adType: adTypeEnum('ad_type').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    mediaUrl: text('media_url'),
    mediaType: text('media_type'),
    targetProductOrLink: text('target_product_or_link'),
    durationDays: integer('duration_days').notNull().default(7),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    paymentMethod: text('payment_method').notNull().default('wallet'),
    paymentReference: text('payment_reference').notNull().unique(),
    status: adStatusEnum('status').notNull().default('pending_approval'),
    rejectionReason: text('rejection_reason'),
    reviewedById: integer('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ads_advertiser_idx').on(table.advertiserId),
    index('ads_status_idx').on(table.status),
  ]
);

// 10. Dedicated Super Admin Platform Revenue Wallet (5% Commissions + 100% Ad Fees)
export const platformRevenueWallet = pgTable('platform_revenue_wallet', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: 'restrict' }),
  balanceKobo: bigint('balance_kobo', { mode: 'number' }).notNull().default(0),
  totalCommissionsKobo: bigint('total_commissions_kobo', { mode: 'number' }).notNull().default(0),
  totalAdRevenueKobo: bigint('total_ad_revenue_kobo', { mode: 'number' }).notNull().default(0),
  totalRefundedKobo: bigint('total_refunded_kobo', { mode: 'number' }).notNull().default(0),
  totalWithdrawnKobo: bigint('total_withdrawn_kobo', { mode: 'number' }).notNull().default(0),
  currency: text('currency').notNull().default('NGN'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// 11. Supa Admin Platform Revenue Ledger (5% Sales Commission + Student Ads / Payments / Refunds / Withdrawals)
export const platformRevenue = pgTable(
  'platform_revenue',
  {
    id: serial('id').primaryKey(),
    sourceType: revenueSourceEnum('source_type').notNull(),
    amountKobo: bigint('amount_kobo', { mode: 'number' }).notNull(),
    reference: text('reference').notNull().unique(),
    payerUserId: integer('payer_user_id').references(() => users.id, { onDelete: 'set null' }),
    recipientAdminId: integer('recipient_admin_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    description: text('description').notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('platform_rev_source_idx').on(table.sourceType)]
);

// 11. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: notificationKindEnum('kind').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    referenceId: text('reference_id'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('notifications_user_idx').on(table.userId)]
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  wallet: one(wallets, { fields: [users.id], references: [wallets.userId] }),
  products: many(products),
  skills: many(skills),
  videos: many(videos),
  advertisements: many(advertisements),
  notifications: many(notifications),
}));

export const walletsRelations = relations(wallets, ({ one, many }) => ({
  user: one(users, { fields: [wallets.userId], references: [users.id] }),
  transactions: many(walletTransactions),
}));

export const walletTransactionsRelations = relations(walletTransactions, ({ one }) => ({
  wallet: one(wallets, { fields: [walletTransactions.walletId], references: [wallets.id] }),
  user: one(users, { fields: [walletTransactions.userId], references: [users.id] }),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  seller: one(users, { fields: [products.sellerId], references: [users.id] }),
  orders: many(orders),
}));

export const ordersRelations = relations(orders, ({ one }) => ({
  buyer: one(users, { fields: [orders.buyerId], references: [users.id] }),
  seller: one(users, { fields: [orders.sellerId], references: [users.id] }),
  product: one(products, { fields: [orders.productId], references: [products.id] }),
  dispute: one(orderDisputes, { fields: [orders.id], references: [orderDisputes.orderId] }),
}));

export const orderDisputesRelations = relations(orderDisputes, ({ one }) => ({
  order: one(orders, { fields: [orderDisputes.orderId], references: [orders.id] }),
  buyer: one(users, { fields: [orderDisputes.buyerId], references: [users.id] }),
  seller: one(users, { fields: [orderDisputes.sellerId], references: [users.id] }),
  resolvedBy: one(users, { fields: [orderDisputes.resolvedById], references: [users.id] }),
}));

export const skillsRelations = relations(skills, ({ one, many }) => ({
  provider: one(users, { fields: [skills.providerId], references: [users.id] }),
  bookings: many(skillBookings),
}));

export const skillBookingsRelations = relations(skillBookings, ({ one }) => ({
  skill: one(skills, { fields: [skillBookings.skillId], references: [skills.id] }),
  client: one(users, { fields: [skillBookings.clientId], references: [users.id] }),
  provider: one(users, { fields: [skillBookings.providerId], references: [users.id] }),
}));

export const videosRelations = relations(videos, ({ one, many }) => ({
  uploader: one(users, { fields: [videos.uploaderId], references: [users.id] }),
  likes: many(videoLikes),
  comments: many(comments),
}));

export const commentsRelations = relations(comments, ({ one }) => ({
  video: one(videos, { fields: [comments.videoId], references: [videos.id] }),
  author: one(users, { fields: [comments.userId], references: [users.id] }),
}));

export const advertisementsRelations = relations(advertisements, ({ one }) => ({
  advertiser: one(users, { fields: [advertisements.advertiserId], references: [users.id] }),
  product: one(products, { fields: [advertisements.productId], references: [products.id] }),
}));

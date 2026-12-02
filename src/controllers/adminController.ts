import crypto from 'crypto';
import { Response } from 'express';
import { desc, eq, inArray, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import {
  advertisements,
  notifications,
  orderDisputes,
  orders,
  platformRevenue,
  platformRevenueWallet,
  products,
  schoolNews,
  skillBookings,
  users,
  videos,
  walletTransactions,
  wallets,
} from '../db/schema.ts';
import { AuthRequest } from '../middleware/security.ts';
import { getSuperAdminEmail, isSuperAdminRole } from '../security/adminPolicy.ts';
import { hashPassword } from '../security/crypto.ts';
import { ensureSuperAdminAccount } from '../security/superAdminBootstrap.ts';
import {
  assignPreviewSchoolAdmin,
  creditPreviewPlatformCommission,
  getOrCreatePreviewWallet,
  getPreviewDisputeByOrderId,
  getPreviewOrderById,
  getPreviewRevenueWalletData,
  getPreviewSchoolAdminUser,
  getPreviewSuperAdminOverview,
  listPreviewDisputes,
  listPreviewNews,
  listPreviewVideos,
  revokePreviewSchoolAdmin,
  togglePreviewUserStatus,
  withdrawFromPreviewRevenueWallet,
} from '../security/previewAdminStore.ts';
import {
  calculatePlatformFeeSplit,
  sanitizePlainText,
  validatePlatformWithdrawal,
} from '../security/validation.ts';
import { koboToNaira } from '../utils/marketplace.js';

/**
 * GET /api/super-admin/overview
 * Strictly accessible ONLY by Supa Admin (boboike600@gmail.com) at /bobo.
 */
export async function getSuperAdminOverview(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser || !isSuperAdminRole(req.authUser.role, req.authUser.email)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Market Admin (boboike600@gmail.com) can access platform revenue.',
      });
    }

    if (!isDatabaseConfigured) {
      return res.json(getPreviewSuperAdminOverview());
    }

    const supaAccount = await ensureSuperAdminAccount();

    const [
      [userStats],
      [walletStats],
      [orderStats],
      [bookingStats],
      [commissionStats],
      [adRevenueStats],
      [approvedAdsStats],
      [pendingAdsStats],
      [supaWallet],
      [revWallet],
      recentRevenue,
      recentAds,
      recentUsers,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db
        .select({
          totalBalanceKobo: sql<number>`coalesce(sum(${wallets.balanceKobo}), 0)::bigint`,
          totalEscrowKobo: sql<number>`coalesce(sum(${wallets.escrowBalanceKobo}), 0)::bigint`,
        })
        .from(wallets),
      db.select({ count: sql<number>`count(*)::int` }).from(orders),
      db.select({ count: sql<number>`count(*)::int` }).from(skillBookings),
      db
        .select({
          totalKobo: sql<number>`coalesce(sum(${platformRevenue.amountKobo}), 0)::bigint`,
        })
        .from(platformRevenue)
        .where(inArray(platformRevenue.sourceType, ['order_commission', 'skill_commission'])),
      db
        .select({
          totalKobo: sql<number>`coalesce(sum(${platformRevenue.amountKobo}), 0)::bigint`,
        })
        .from(platformRevenue)
        .where(inArray(platformRevenue.sourceType, ['advertisement', 'admin_payment'])),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(advertisements)
        .where(inArray(advertisements.status, ['approved', 'active'])),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(advertisements)
        .where(eq(advertisements.status, 'pending_approval')),
      db.select().from(wallets).where(eq(wallets.userId, supaAccount.user.id)).limit(1),
      db
        .select()
        .from(platformRevenueWallet)
        .where(eq(platformRevenueWallet.ownerId, supaAccount.user.id))
        .limit(1),
      db.select().from(platformRevenue).orderBy(desc(platformRevenue.createdAt)).limit(50),
      db.select().from(advertisements).orderBy(desc(advertisements.createdAt)).limit(50),
      db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          department: users.department,
          level: users.level,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt))
        .limit(100),
    ]);

    const userMap = new Map(recentUsers.map((u) => [u.id, u]));
    const commissionKobo = Number(commissionStats?.totalKobo || 0);
    const adRevenueKobo = Number(adRevenueStats?.totalKobo || 0);

    return res.json({
      success: true,
      metrics: {
        usersCount: userStats?.count || 0,
        schoolAdminsCount: recentUsers.filter((u) => u.role === 'school_admin' || u.role === 'admin').length,
        ordersCount: orderStats?.count || 0,
        bookingsCount: bookingStats?.count || 0,
        activeAdsCount: approvedAdsStats?.count || 0,
        pendingAdsCount: pendingAdsStats?.count || 0,
        supaWalletBalanceNaira: koboToNaira(revWallet?.balanceKobo ?? supaWallet?.balanceKobo ?? 0),
        revenueWalletBalanceNaira: koboToNaira(revWallet?.balanceKobo || 0),
        totalRefundedNaira: koboToNaira(revWallet?.totalRefundedKobo || 0),
        totalWithdrawnNaira: koboToNaira(revWallet?.totalWithdrawnKobo || 0),
        commissionRevenueNaira: koboToNaira(commissionKobo),
        adRevenueNaira: koboToNaira(adRevenueKobo),
        totalPlatformRevenueNaira: koboToNaira(commissionKobo + adRevenueKobo),
        totalCampusWalletPoolNaira: koboToNaira(Number(walletStats?.totalBalanceKobo || 0)),
        totalEscrowNaira: koboToNaira(Number(walletStats?.totalEscrowKobo || 0)),
      },
      revenueWallet: revWallet
        ? {
            balanceNaira: koboToNaira(revWallet.balanceKobo),
            totalCommissionsNaira: koboToNaira(revWallet.totalCommissionsKobo),
            totalAdRevenueNaira: koboToNaira(revWallet.totalAdRevenueKobo),
            totalRefundedNaira: koboToNaira(revWallet.totalRefundedKobo),
            totalWithdrawnNaira: koboToNaira(revWallet.totalWithdrawnKobo),
            currency: revWallet.currency,
            updatedAt: revWallet.updatedAt,
          }
        : null,
      revenueLedger: recentRevenue.map((r) => ({
        ...r,
        amountNaira: koboToNaira(r.amountKobo),
        payerName: r.payerUserId ? userMap.get(r.payerUserId)?.fullName || 'Wordspring Member' : 'Platform',
        payerEmail: r.payerUserId ? userMap.get(r.payerUserId)?.email || '' : '',
      })),
      advertisements: recentAds.map((a) => ({
        ...a,
        amountNaira: koboToNaira(a.amountKobo),
        advertiserName: userMap.get(a.advertiserId)?.fullName || 'Wordspring Member',
        advertiserEmail: userMap.get(a.advertiserId)?.email || '',
      })),
      users: recentUsers,
    });
  } catch (err) {
    console.error('Super Admin overview error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load Market Admin overview.' });
  }
}

/**
 * GET /api/super-admin/revenue-wallet
 * Strictly Super Admin only — returns platform_revenue_wallet balances & recent entries.
 */
export async function getPlatformRevenueWallet(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser || !isSuperAdminRole(req.authUser.role, req.authUser.email)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Market Admin may view platform_revenue_wallet.',
      });
    }

    if (!isDatabaseConfigured) {
      return res.json(getPreviewRevenueWalletData());
    }

    const supaAccount = await ensureSuperAdminAccount();
    const [revWallet] = await db
      .select()
      .from(platformRevenueWallet)
      .where(eq(platformRevenueWallet.ownerId, supaAccount.user.id))
      .limit(1);

    const ledger = await db
      .select()
      .from(platformRevenue)
      .orderBy(desc(platformRevenue.createdAt))
      .limit(40);

    return res.json({
      success: true,
      revenueWallet: {
        ownerId: supaAccount.user.id,
        ownerEmail: supaAccount.user.email,
        balanceNaira: koboToNaira(revWallet?.balanceKobo || 0),
        totalCommissionsNaira: koboToNaira(revWallet?.totalCommissionsKobo || 0),
        totalAdRevenueNaira: koboToNaira(revWallet?.totalAdRevenueKobo || 0),
        totalRefundedNaira: koboToNaira(revWallet?.totalRefundedKobo || 0),
        totalWithdrawnNaira: koboToNaira(revWallet?.totalWithdrawnKobo || 0),
        currency: revWallet?.currency || 'NGN',
      },
      ledger: ledger.map((r) => ({ ...r, amountNaira: koboToNaira(r.amountKobo) })),
    });
  } catch (err) {
    console.error('Get platform_revenue_wallet error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load platform revenue wallet.' });
  }
}

/**
 * POST /api/super-admin/revenue-wallet/withdraw
 * Strictly Super Admin only — withdraws settled commissions & ad revenue from platform_revenue_wallet.
 */
export async function withdrawPlatformRevenueWallet(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser || !isSuperAdminRole(req.authUser.role, req.authUser.email)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Market Admin may withdraw platform revenue.',
      });
    }

    const validation = validatePlatformWithdrawal(req.body?.amount);
    if (!validation.valid) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const note = sanitizePlainText(req.body?.note || 'Market Admin Owner Payout', 200);
    if (!isDatabaseConfigured) {
      const outcome = withdrawFromPreviewRevenueWallet(
        validation.amountKobo,
        validation.amountNaira,
        note,
        req.authUser.email
      );
      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ success: false, error: outcome.error });
      }
      return res.json({ success: true, ...outcome });
    }

    const supaAccount = await ensureSuperAdminAccount();
    const reference = `WDR-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const outcome = await db.transaction(async (tx) => {
      const [revWallet] = await tx
        .select()
        .from(platformRevenueWallet)
        .where(eq(platformRevenueWallet.ownerId, supaAccount.user.id))
        .for('update')
        .limit(1);

      const [supaWallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, supaAccount.user.id))
        .for('update')
        .limit(1);

      if (!revWallet || !supaWallet) {
        return { error: 'Platform revenue wallet unavailable.', status: 500 as const };
      }

      if (revWallet.balanceKobo < validation.amountKobo) {
        return {
          error: `Insufficient platform revenue balance (available: ₦${koboToNaira(revWallet.balanceKobo).toLocaleString('en-NG')}).`,
          status: 400 as const,
        };
      }

      const nextRevBalance = revWallet.balanceKobo - validation.amountKobo;
      const [updatedRev] = await tx
        .update(platformRevenueWallet)
        .set({
          balanceKobo: nextRevBalance,
          totalWithdrawnKobo: revWallet.totalWithdrawnKobo + validation.amountKobo,
          updatedAt: new Date(),
        })
        .where(eq(platformRevenueWallet.id, revWallet.id))
        .returning();

      await tx
        .update(wallets)
        .set({
          balanceKobo: Math.max(0, supaWallet.balanceKobo - validation.amountKobo),
          updatedAt: new Date(),
        })
        .where(eq(wallets.id, supaWallet.id));

      await tx.insert(walletTransactions).values({
        walletId: supaWallet.id,
        userId: supaAccount.user.id,
        type: 'debit',
        amountKobo: validation.amountKobo,
        reference,
        status: 'success',
        provider: 'internal',
        description: `Platform revenue withdrawal: ${note}`,
        metadata: { withdrawnBy: req.authUser!.email },
      });

      await tx.insert(platformRevenue).values({
        sourceType: 'owner_withdrawal',
        amountKobo: validation.amountKobo,
        reference,
        payerUserId: supaAccount.user.id,
        recipientAdminId: supaAccount.user.id,
        description: `Owner withdrawal (${note})`,
        metadata: { withdrawnBy: req.authUser!.email },
      });

      return {
        reference,
        withdrawnNaira: validation.amountNaira,
        newBalanceNaira: koboToNaira(updatedRev.balanceKobo),
        totalWithdrawnNaira: koboToNaira(updatedRev.totalWithdrawnKobo),
      };
    });

    if ('error' in outcome) {
      return res.status(outcome.status!).json({ success: false, error: outcome.error });
    }

    return res.json({ success: true, ...outcome });
  } catch (err) {
    console.error('Platform revenue withdrawal error:', err);
    return res.status(500).json({ success: false, error: 'Failed to withdraw platform revenue.' });
  }
}

/**
 * POST /api/super-admin/school-admins
 * Allows Supa Admin (/bobo) to create or promote a School Admin account.
 */
export async function assignSchoolAdmin(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser || !isSuperAdminRole(req.authUser.role, req.authUser.email)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Market Admin can create or assign Church Admin accounts.',
      });
    }

    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const fullName = sanitizePlainText(req.body?.fullName || 'Church Administrator', 100);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: 'A valid Church Admin email is required.' });
    }
    if (email === getSuperAdminEmail()) {
      return res.status(400).json({
        success: false,
        error: 'Cannot reassign the primary Market Admin account.',
      });
    }

    if (!isDatabaseConfigured) {
      const outcome = assignPreviewSchoolAdmin({ email, fullName, password });
      if ('error' in outcome) {
        return res.status(400).json({ success: false, error: outcome.error });
      }
      return res.status(outcome.created ? 201 : 200).json({
        success: true,
        schoolAdmin: outcome.user,
      });
    }

    const [existing] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (existing) {
      const nextPasswordHash =
        password.length >= 6 ? await hashPassword(password) : existing.passwordHash;
      const [updated] = await db
        .update(users)
        .set({
          role: 'school_admin',
          fullName: fullName || existing.fullName,
          passwordHash: nextPasswordHash,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          isActive: users.isActive,
        });

      return res.json({ success: true, schoolAdmin: updated });
    }

    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        error: 'A password of at least 6 characters is required when creating a new Church Admin.',
      });
    }

    const passwordHash = await hashPassword(password);
    const uid = `schadm_${crypto.randomUUID()}`;

    const created = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          uid,
          email,
          passwordHash,
          fullName,
          role: 'school_admin',
          department: 'Wordspring Church Administration',
          isActive: true,
        })
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          isActive: users.isActive,
        });

      await tx.insert(wallets).values({
        userId: user.id,
        balanceKobo: 0,
        escrowBalanceKobo: 0,
      });

      return user;
    });

    return res.status(201).json({ success: true, schoolAdmin: created });
  } catch (err) {
    console.error('Assign School Admin error:', err);
    return res.status(500).json({ success: false, error: 'Failed to assign Church Admin.' });
  }
}

/**
 * PATCH /api/super-admin/school-admins/:id/revoke
 * Demotes a School Admin back to regular student role.
 */
export async function revokeSchoolAdmin(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser || !isSuperAdminRole(req.authUser.role, req.authUser.email)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Market Admin can revoke Church Admin accounts.',
      });
    }

    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || (isDatabaseConfigured ? targetId <= 0 : targetId === 0)) {
      return res.status(400).json({ success: false, error: 'Invalid user ID.' });
    }

    if (!isDatabaseConfigured) {
      const outcome = revokePreviewSchoolAdmin(targetId);
      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ success: false, error: outcome.error });
      }
      return res.json({ success: true, user: outcome.user });
    }

    const [target] = await db.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (!target) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    if (target.email.toLowerCase() === getSuperAdminEmail() || target.role === 'super_admin') {
      return res.status(403).json({ success: false, error: 'Cannot revoke Market Admin.' });
    }

    const [updated] = await db
      .update(users)
      .set({ role: 'student', updatedAt: new Date() })
      .where(eq(users.id, targetId))
      .returning({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
      });

    return res.json({ success: true, user: updated });
  } catch (err) {
    console.error('Revoke School Admin error:', err);
    return res.status(500).json({ success: false, error: 'Failed to revoke Church Admin.' });
  }
}

/**
 * PATCH /api/super-admin/ads/:id/status  AND  POST /api/super-admin/ads/:id/review
 * Strictly Super Admin only:
 *  - 'approved': Sets startsAt = NOW(), endsAt = NOW() + duration_days, promotes linked product if first_list, notifies student.
 *  - 'rejected': Refunds 100% of ad fee from platform_revenue_wallet + Supa Admin wallet back to student wallet, records rejectionReason, prevents double-refund.
 *  - 'expired':  Marks ad expired and unpins promoted product.
 */
export async function updateAdStatus(req: AuthRequest, res: Response) {
  try {
    // Explicit RBAC guard
    if (!req.authUser || !isSuperAdminRole(req.authUser.role, req.authUser.email)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Market Admin can approve or reject advertisements.',
      });
    }

    const adId = Number(req.params.id);
    const rawStatus = String(req.body?.status || '').trim().toLowerCase();
    const nextStatus = rawStatus === 'active' ? 'approved' : rawStatus;
    const rejectionReason = sanitizePlainText(
      req.body?.rejectionReason ?? req.body?.reason ?? 'Did not meet Spring Market advertisement guidelines.',
      300
    );

    if (!Number.isInteger(adId) || adId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid advertisement ID.' });
    }
    if (nextStatus !== 'approved' && nextStatus !== 'rejected' && nextStatus !== 'expired') {
      return res.status(400).json({
        success: false,
        error: 'Status must be approved, rejected, or expired.',
      });
    }

    if (!isDatabaseConfigured) {
      return res.status(404).json({
        success: false,
        error: 'Advertisement not found in preview mode (PostgreSQL database not connected).',
      });
    }

    const supaAccount = nextStatus === 'rejected' ? await ensureSuperAdminAccount() : null;

    const outcome = await db.transaction(async (tx) => {
      const [existingAd] = await tx
        .select()
        .from(advertisements)
        .where(eq(advertisements.id, adId))
        .for('update')
        .limit(1);

      if (!existingAd) {
        return { error: 'Advertisement not found.', status: 404 as const };
      }

      // Guard against double-refunds or resurrecting a rejected/refunded ad
      if (existingAd.status === 'rejected') {
        return {
          error: 'Advertisement was already rejected and refunded to the member wallet.',
          status: 400 as const,
        };
      }

      const now = new Date();
      let refunded = false;

      if (nextStatus === 'approved') {
        const durationDays = Math.max(1, existingAd.durationDays || 7);
        const endsAt = new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);

        const [saved] = await tx
          .update(advertisements)
          .set({
            status: 'approved',
            startsAt: now,
            endsAt,
            rejectionReason: null,
            reviewedById: req.authUser!.id,
            reviewedAt: now,
            updatedAt: now,
          })
          .where(eq(advertisements.id, existingAd.id))
          .returning();

        if (existingAd.productId) {
          await tx
            .update(products)
            .set({
              isPromoted: true,
              promotedUntil: endsAt,
              priorityRank: 100,
              updatedAt: now,
            })
            .where(eq(products.id, existingAd.productId));
        }

        await tx.insert(notifications).values({
          userId: existingAd.advertiserId,
          kind: 'ad',
          title: 'Spring Market Ad Approved & Live!',
          message: `Market Admin approved "${existingAd.title}". It is now active for ${durationDays} day(s).`,
          referenceId: existingAd.paymentReference,
        });

        return { ad: saved, refunded };
      } else if (nextStatus === 'rejected') {
        // Atomic 100% refund from platform_revenue_wallet & Supa Admin wallet back to student wallet
        const [studentWallet] = await tx
          .select()
          .from(wallets)
          .where(eq(wallets.userId, existingAd.advertiserId))
          .for('update')
          .limit(1);

        if (!studentWallet) {
          return { error: 'Advertiser wallet not found for refund.', status: 500 as const };
        }

        if (supaAccount && existingAd.amountKobo > 0) {
          const [supaWallet] = await tx
            .select()
            .from(wallets)
            .where(eq(wallets.userId, supaAccount.user.id))
            .for('update')
            .limit(1);

          const [revWallet] = await tx
            .select()
            .from(platformRevenueWallet)
            .where(eq(platformRevenueWallet.ownerId, supaAccount.user.id))
            .for('update')
            .limit(1);

          if (revWallet) {
            await tx
              .update(platformRevenueWallet)
              .set({
                balanceKobo: Math.max(0, revWallet.balanceKobo - existingAd.amountKobo),
                totalRefundedKobo: revWallet.totalRefundedKobo + existingAd.amountKobo,
                updatedAt: now,
              })
              .where(eq(platformRevenueWallet.id, revWallet.id));
          }

          if (supaWallet) {
            await tx
              .update(wallets)
              .set({
                balanceKobo: Math.max(0, supaWallet.balanceKobo - existingAd.amountKobo),
                updatedAt: now,
              })
              .where(eq(wallets.id, supaWallet.id));

            await tx
              .insert(walletTransactions)
              .values({
                walletId: supaWallet.id,
                userId: supaAccount.user.id,
                type: 'debit',
                amountKobo: existingAd.amountKobo,
                reference: `RFD-AD-ADM-${existingAd.paymentReference}`,
                status: 'success',
                provider: 'internal',
                description: `100% ad rejection refund for "${existingAd.title}"`,
                metadata: { advertisementId: existingAd.id, rejectionReason },
              })
              .onConflictDoNothing({ target: walletTransactions.reference });
          }

          await tx
            .insert(platformRevenue)
            .values({
              sourceType: 'ad_refund',
              amountKobo: existingAd.amountKobo,
              reference: `RFD-AD-${existingAd.paymentReference}`,
              payerUserId: existingAd.advertiserId,
              recipientAdminId: supaAccount.user.id,
              description: `Ad rejected & refunded 100%: "${existingAd.title}" (${rejectionReason})`,
              metadata: { advertisementId: existingAd.id, rejectionReason },
            })
            .onConflictDoNothing({ target: platformRevenue.reference });
        }

        await tx
          .update(wallets)
          .set({
            balanceKobo: studentWallet.balanceKobo + existingAd.amountKobo,
            updatedAt: now,
          })
          .where(eq(wallets.id, studentWallet.id));

        await tx
          .insert(walletTransactions)
          .values({
            walletId: studentWallet.id,
            userId: existingAd.advertiserId,
            type: 'refund',
            amountKobo: existingAd.amountKobo,
            reference: `RFD-AD-STU-${existingAd.paymentReference}`,
            status: 'success',
            provider: 'internal',
            description: `100% refund for rejected ad "${existingAd.title}": ${rejectionReason}`,
            metadata: { advertisementId: existingAd.id, rejectionReason },
          })
          .onConflictDoNothing({ target: walletTransactions.reference });

        if (existingAd.productId) {
          await tx
            .update(products)
            .set({ isPromoted: false, priorityRank: 0, updatedAt: now })
            .where(eq(products.id, existingAd.productId));
        }

        const [saved] = await tx
          .update(advertisements)
          .set({
            status: 'rejected',
            rejectionReason,
            reviewedById: req.authUser!.id,
            reviewedAt: now,
            updatedAt: now,
          })
          .where(eq(advertisements.id, existingAd.id))
          .returning();

        await tx.insert(notifications).values({
          userId: existingAd.advertiserId,
          kind: 'ad',
          title: 'Spring Market Ad Rejected — 100% Refunded',
          message: `Your ad "${existingAd.title}" was rejected (${rejectionReason}). ₦${koboToNaira(existingAd.amountKobo).toLocaleString('en-NG')} has been refunded to your Spring Wallet.`,
          referenceId: existingAd.paymentReference,
        });

        refunded = true;
        return { ad: saved, refunded };
      } else {
        // Expire ad
        const [saved] = await tx
          .update(advertisements)
          .set({
            status: 'expired',
            reviewedById: req.authUser!.id,
            reviewedAt: now,
            updatedAt: now,
          })
          .where(eq(advertisements.id, existingAd.id))
          .returning();

        if (existingAd.productId) {
          await tx
            .update(products)
            .set({ isPromoted: false, priorityRank: 0, updatedAt: now })
            .where(eq(products.id, existingAd.productId));
        }

        return { ad: saved, refunded };
      }
    });

    if ('error' in outcome) {
      return res.status(outcome.status!).json({ success: false, error: outcome.error });
    }

    return res.json({
      success: true,
      refunded: outcome.refunded,
      advertisement: {
        ...outcome.ad,
        amountNaira: koboToNaira(outcome.ad.amountKobo),
      },
    });
  } catch (err) {
    console.error('Update ad status error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update ad status.' });
  }
}

export const reviewAdvertisement = updateAdStatus;

/**
 * GET /api/school-admin/overview (also aliases /api/admin/overview)
 * Accessible by School Admin (/school-admin) & Supa Admin.
 * Focuses on School News, Official School Videos, and Buyer Transaction Disputes.
 * Explicitly restricted from accessing platform_revenue_wallet or financial totals.
 */
export async function getSchoolAdminOverview(_req: AuthRequest, res: Response) {
  if (!isDatabaseConfigured) {
    const news = listPreviewNews();
    const vids = listPreviewVideos();
    const schoolAdmin = getPreviewSchoolAdminUser();
    const disputes = listPreviewDisputes();
    const openDisputesCount = disputes.filter((d) => d.status === 'open').length;
    return res.json({
      success: true,
      metrics: {
        usersCount: 1,
        openDisputesCount,
        ordersCount: disputes.length,
        videosCount: vids.length,
        newsCount: news.length,
      },
      orders: [],
      disputes,
      videos: vids,
      news,
      users: [
        {
          id: schoolAdmin.id,
          email: schoolAdmin.email,
          fullName: schoolAdmin.fullName,
          role: schoolAdmin.role,
          department: schoolAdmin.department,
          level: schoolAdmin.level,
          isActive: schoolAdmin.isActive,
          createdAt: new Date().toISOString(),
        },
      ],
    });
  }
  try {
    const [
      [userStats],
      [openDisputeStats],
      [orderStats],
      [videoStats],
      [newsStats],
      recentOrders,
      disputeRows,
      recentVideos,
      newsList,
      recentUsers,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(orderDisputes)
        .where(eq(orderDisputes.status, 'open')),
      db.select({ count: sql<number>`count(*)::int` }).from(orders),
      db.select({ count: sql<number>`count(*)::int` }).from(videos),
      db.select({ count: sql<number>`count(*)::int` }).from(schoolNews),
      db.select().from(orders).orderBy(desc(orders.createdAt)).limit(50),
      db.select().from(orderDisputes).orderBy(desc(orderDisputes.createdAt)).limit(50),
      db.select().from(videos).orderBy(desc(videos.createdAt)).limit(40),
      db
        .select()
        .from(schoolNews)
        .orderBy(desc(schoolNews.isPinned), desc(schoolNews.publishedAt))
        .limit(40),
      db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          department: users.department,
          level: users.level,
          isActive: users.isActive,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(desc(users.createdAt))
        .limit(60),
    ]);

    const userMap = new Map(recentUsers.map((u) => [u.id, u]));
    const disputeByOrderId = new Map(disputeRows.map((d) => [d.orderId, d]));

    const productIds = Array.from(new Set(recentOrders.map((o) => o.productId)));
    const productRows =
      productIds.length > 0
        ? await db
            .select({ id: products.id, title: products.title })
            .from(products)
            .where(inArray(products.id, productIds))
        : [];
    const productMap = new Map(productRows.map((p) => [p.id, p.title]));

    return res.json({
      success: true,
      metrics: {
        usersCount: userStats?.count || 0,
        openDisputesCount: openDisputeStats?.count || 0,
        ordersCount: orderStats?.count || 0,
        videosCount: videoStats?.count || 0,
        newsCount: newsStats?.count || 0,
      },
      orders: recentOrders.map((o) => ({
        ...o,
        totalAmountNaira: koboToNaira(o.totalAmountKobo),
        productTitle: productMap.get(o.productId) || `Product #${o.productId}`,
        buyerName: userMap.get(o.buyerId)?.fullName || `Member #${o.buyerId}`,
        buyerEmail: userMap.get(o.buyerId)?.email || '',
        sellerName: userMap.get(o.sellerId)?.fullName || `Vendor #${o.sellerId}`,
        sellerEmail: userMap.get(o.sellerId)?.email || '',
        dispute: disputeByOrderId.get(o.id) || null,
      })),
      disputes: disputeRows.map((d) => ({
        ...d,
        buyerName: userMap.get(d.buyerId)?.fullName || `Member #${d.buyerId}`,
        buyerEmail: userMap.get(d.buyerId)?.email || '',
        sellerName: userMap.get(d.sellerId)?.fullName || `Vendor #${d.sellerId}`,
        sellerEmail: userMap.get(d.sellerId)?.email || '',
      })),
      videos: recentVideos,
      news: newsList,
      users: recentUsers,
    });
  } catch (err) {
    console.error('School Admin overview error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load Church Admin dashboard.' });
  }
}

export const getAdminOverview = getSchoolAdminOverview;

/**
 * PATCH /api/school-admin/orders/:id/resolve (and /api/admin/orders/:id/resolve)
 * Resolves a disputed or escrowed order ('completed' -> 95% seller + 5% Supa Admin, or 'refunded' -> 100% buyer).
 */
export async function resolveAdminOrder(req: AuthRequest, res: Response) {
  try {
    const orderId = Number(req.params.id);
    const rawResolution = String(req.body?.resolution || req.body?.action || '')
      .trim()
      .toLowerCase();
    const resolution: 'completed' | 'refunded' | '' =
      rawResolution === 'release_to_seller' || rawResolution === 'completed'
        ? 'completed'
        : rawResolution === 'refund_buyer' || rawResolution === 'refunded'
          ? 'refunded'
          : '';
    const resolutionNote = sanitizePlainText(req.body?.resolutionNote || '', 500) || null;

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid order ID.' });
    }
    if (resolution !== 'completed' && resolution !== 'refunded') {
      return res.status(400).json({
        success: false,
        error: 'Resolution must be release_to_seller (completed) or refund_buyer (refunded).',
      });
    }

    if (!isDatabaseConfigured) {
      const order = getPreviewOrderById(orderId);
      if (!order) {
        return res.status(404).json({ success: false, error: 'Order not found.' });
      }
      if (order.status === 'completed' || order.status === 'refunded' || order.escrowReleased) {
        return res.status(400).json({
          success: false,
          error: `Order already settled (${order.status}).`,
        });
      }

      const buyerWallet = getOrCreatePreviewWallet(order.buyerId);
      const sellerWallet = getOrCreatePreviewWallet(order.sellerId);

      if (resolution === 'completed') {
        const feeSplit = calculatePlatformFeeSplit(order.totalAmountKobo);
        const commissionKobo = order.platformFeeKobo > 0 ? order.platformFeeKobo : feeSplit.platformFeeKobo;
        const payoutKobo =
          order.sellerPayoutKobo > 0 && order.platformFeeKobo > 0
            ? order.sellerPayoutKobo
            : order.totalAmountKobo - commissionKobo;
        buyerWallet.escrowBalanceKobo = Math.max(0, buyerWallet.escrowBalanceKobo - order.totalAmountKobo);
        sellerWallet.balanceKobo += payoutKobo;
        creditPreviewPlatformCommission(commissionKobo, order.buyerId, order.orderNumber, order.id);
      } else {
        buyerWallet.balanceKobo += order.totalAmountKobo;
        buyerWallet.escrowBalanceKobo = Math.max(0, buyerWallet.escrowBalanceKobo - order.totalAmountKobo);
      }

      const dispute = getPreviewDisputeByOrderId(order.id);
      if (dispute) {
        dispute.status = resolution === 'completed' ? 'resolved_seller' : 'resolved_refund';
        dispute.resolvedById = req.authUser!.id;
        dispute.resolutionNote =
          resolutionNote ||
          (resolution === 'completed'
            ? 'Dispute resolved in favor of seller; escrow released.'
            : 'Dispute resolved in favor of buyer; full refund issued.');
        dispute.resolvedAt = new Date();
      }

      order.status = resolution;
      order.escrowReleased = true;
      order.updatedAt = new Date();
      return res.json({ success: true, order, dispute });
    }

    const supaAccount = resolution === 'completed' ? await ensureSuperAdminAccount() : null;

    const updated = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);

      if (!order) {
        return { error: 'Order not found.', status: 404 as const };
      }
      if (order.status === 'completed' || order.status === 'refunded' || order.escrowReleased) {
        return { error: `Order already settled (${order.status}).`, status: 400 as const };
      }

      const [buyerWallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, order.buyerId))
        .for('update')
        .limit(1);
      const [sellerWallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, order.sellerId))
        .for('update')
        .limit(1);

      if (!buyerWallet || !sellerWallet) {
        return { error: 'Wallets unavailable for settlement.', status: 500 as const };
      }

      if (resolution === 'completed') {
        const feeSplit = calculatePlatformFeeSplit(order.totalAmountKobo);
        const commissionKobo = order.platformFeeKobo > 0 ? order.platformFeeKobo : feeSplit.platformFeeKobo;
        const payoutKobo =
          order.sellerPayoutKobo > 0 && order.platformFeeKobo > 0
            ? order.sellerPayoutKobo
            : order.totalAmountKobo - commissionKobo;

        await tx
          .update(wallets)
          .set({
            escrowBalanceKobo: Math.max(0, buyerWallet.escrowBalanceKobo - order.totalAmountKobo),
            updatedAt: new Date(),
          })
          .where(eq(wallets.id, buyerWallet.id));

        await tx
          .update(wallets)
          .set({
            balanceKobo: sellerWallet.balanceKobo + payoutKobo,
            updatedAt: new Date(),
          })
          .where(eq(wallets.id, sellerWallet.id));

        await tx.insert(walletTransactions).values({
          walletId: sellerWallet.id,
          userId: order.sellerId,
          type: 'escrow_release',
          amountKobo: payoutKobo,
          reference: `ADM-REL-${order.orderNumber}`,
          status: 'success',
          provider: 'internal',
          description: `Church Admin dispute release (95%) for Order #${order.orderNumber}`,
          metadata: { resolvedByAdmin: req.authUser!.id, platformFeeKobo: commissionKobo },
        });

        // Automated 5% Super Admin Commission Split: credit 5% to Supa Admin wallet & platform_revenue_wallet
        if (supaAccount && commissionKobo > 0) {
          const [supaWallet] = await tx
            .select()
            .from(wallets)
            .where(eq(wallets.userId, supaAccount.user.id))
            .for('update')
            .limit(1);

          const [revWallet] = await tx
            .select()
            .from(platformRevenueWallet)
            .where(eq(platformRevenueWallet.ownerId, supaAccount.user.id))
            .for('update')
            .limit(1);

          if (supaWallet) {
            await tx
              .update(wallets)
              .set({
                balanceKobo: supaWallet.balanceKobo + commissionKobo,
                updatedAt: new Date(),
              })
              .where(eq(wallets.id, supaWallet.id));

            if (revWallet) {
              await tx
                .update(platformRevenueWallet)
                .set({
                  balanceKobo: revWallet.balanceKobo + commissionKobo,
                  totalCommissionsKobo: revWallet.totalCommissionsKobo + commissionKobo,
                  updatedAt: new Date(),
                })
                .where(eq(platformRevenueWallet.id, revWallet.id));
            }

            const commRef = `COM-ADM-${order.orderNumber}`;
            await tx
              .insert(walletTransactions)
              .values({
                walletId: supaWallet.id,
                userId: supaAccount.user.id,
                type: 'credit',
                amountKobo: commissionKobo,
                reference: commRef,
                status: 'success',
                provider: 'internal',
                description: `5% commission from resolved Order #${order.orderNumber}`,
                metadata: { orderId: order.id, resolvedByAdmin: req.authUser!.id },
              })
              .onConflictDoNothing({ target: walletTransactions.reference });

            await tx
              .insert(platformRevenue)
              .values({
                sourceType: 'order_commission',
                amountKobo: commissionKobo,
                reference: commRef,
                payerUserId: order.buyerId,
                recipientAdminId: supaAccount.user.id,
                description: `5% commission on resolved Order #${order.orderNumber}`,
                metadata: { orderId: order.id, totalAmountKobo: order.totalAmountKobo },
              })
              .onConflictDoNothing({ target: platformRevenue.reference });
          }
        }
      } else {
        await tx
          .update(wallets)
          .set({
            balanceKobo: buyerWallet.balanceKobo + order.totalAmountKobo,
            escrowBalanceKobo: Math.max(0, buyerWallet.escrowBalanceKobo - order.totalAmountKobo),
            updatedAt: new Date(),
          })
          .where(eq(wallets.id, buyerWallet.id));

        await tx
          .update(products)
          .set({
            stockQuantity: sql`${products.stockQuantity} + ${order.quantity}`,
            updatedAt: new Date(),
          })
          .where(eq(products.id, order.productId));

        await tx.insert(walletTransactions).values({
          walletId: buyerWallet.id,
          userId: order.buyerId,
          type: 'refund',
          amountKobo: order.totalAmountKobo,
          reference: `ADM-RFD-${order.orderNumber}`,
          status: 'success',
          provider: 'internal',
          description: `Church Admin dispute refund for Order #${order.orderNumber}`,
          metadata: { resolvedByAdmin: req.authUser!.id },
        });
      }

      await tx
        .update(orderDisputes)
        .set({
          status: resolution === 'completed' ? 'resolved_seller' : 'resolved_refund',
          resolvedById: req.authUser!.id,
          resolutionNote:
            resolutionNote ||
            (resolution === 'completed'
              ? 'Dispute resolved in favor of seller; escrow released.'
              : 'Dispute resolved in favor of buyer; full refund issued.'),
          resolvedAt: new Date(),
        })
        .where(eq(orderDisputes.orderId, order.id));

      await tx.insert(notifications).values([
        {
          userId: order.sellerId,
          kind: 'dispute',
          title: `Dispute Settled (#${order.orderNumber})`,
          message:
            resolution === 'completed'
              ? `Church Admin released ₦${koboToNaira(order.sellerPayoutKobo).toLocaleString('en-NG')} to your wallet.`
              : `Church Admin refunded Order #${order.orderNumber} to the buyer.`,
          referenceId: order.orderNumber,
        },
        {
          userId: order.buyerId,
          kind: 'dispute',
          title: `Dispute Settled (#${order.orderNumber})`,
          message:
            resolution === 'completed'
              ? `Church Admin marked Order #${order.orderNumber} completed and released funds to the seller.`
              : `Church Admin refunded ₦${koboToNaira(order.totalAmountKobo).toLocaleString('en-NG')} to your wallet.`,
          referenceId: order.orderNumber,
        },
      ]);

      const [saved] = await tx
        .update(orders)
        .set({ status: resolution, escrowReleased: true, updatedAt: new Date() })
        .where(eq(orders.id, order.id))
        .returning();

      return { order: saved };
    });

    if ('error' in updated) {
      return res.status(updated.status!).json({ success: false, error: updated.error });
    }

    return res.json({ success: true, order: updated.order });
  } catch (err) {
    console.error('Admin resolve order error:', err);
    return res.status(500).json({ success: false, error: 'Failed to resolve order.' });
  }
}

/**
 * PATCH /api/super-admin/users/:id/status (and /api/admin/users/:id/status)
 */
export async function toggleUserStatus(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser || !isSuperAdminRole(req.authUser.role, req.authUser.email)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Market Admin may suspend or activate accounts.',
      });
    }

    const targetUserId = Number(req.params.id);
    const isActive = Boolean(req.body?.isActive);

    if (!Number.isInteger(targetUserId) || (isDatabaseConfigured ? targetUserId <= 0 : targetUserId === 0)) {
      return res.status(400).json({ success: false, error: 'Invalid user ID.' });
    }
    if (targetUserId === req.authUser!.id) {
      return res.status(400).json({ success: false, error: 'Cannot suspend your own admin account.' });
    }

    if (!isDatabaseConfigured) {
      const outcome = togglePreviewUserStatus(targetUserId, isActive);
      if ('error' in outcome) {
        return res.status(outcome.status ?? 400).json({ success: false, error: outcome.error });
      }
      return res.json({ success: true, user: outcome.user });
    }

    const [target] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
    if (!target) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    if (target.role === 'super_admin' || target.email.toLowerCase() === getSuperAdminEmail()) {
      return res.status(403).json({ success: false, error: 'Cannot suspend Market Admin.' });
    }

    const [updated] = await db
      .update(users)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(users.id, targetUserId))
      .returning({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
        isActive: users.isActive,
      });

    return res.json({ success: true, user: updated });
  } catch (err) {
    console.error('Admin toggle user status error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update user status.' });
  }
}

import crypto from 'crypto';
import { Response } from 'express';
import { and, desc, eq, gt, lt } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import {
  notifications,
  platformRevenue,
  platformRevenueWallet,
  skillBookings,
  skills,
  walletTransactions,
  wallets,
} from '../db/schema.ts';
import { AuthRequest } from '../middleware/security.ts';
import { isSchoolAdminRole } from '../security/adminPolicy.ts';
import { ensureSuperAdminAccount } from '../security/superAdminBootstrap.ts';
import {
  calculatePlatformFeeSplit,
  sanitizePlainText,
  validateBookingWindow,
  validateSkillPayload,
} from '../security/validation.ts';
import { koboToNaira } from '../utils/marketplace.js';

class BookingHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * GET /api/skills
 */
export async function listSkills(_req: AuthRequest, res: Response) {
  if (!isDatabaseConfigured) {
    return res.json({ success: true, skills: [] });
  }
  try {
    const items = await db
      .select()
      .from(skills)
      .where(eq(skills.isActive, true))
      .orderBy(desc(skills.createdAt))
      .limit(100);

    return res.json({
      success: true,
      skills: items.map((s) => ({
        ...s,
        hourlyRateNaira: s.hourlyRateKobo ? koboToNaira(s.hourlyRateKobo) : null,
        fixedPriceNaira: s.fixedPriceKobo ? koboToNaira(s.fixedPriceKobo) : null,
      })),
    });
  } catch (err) {
    console.error('List skills error:', err);
    return res.status(500).json({ success: false, error: 'Failed to fetch skills.' });
  }
}

/**
 * POST /api/skills
 */
export async function createSkill(req: AuthRequest, res: Response) {
  try {
    const providerId = req.authUser!.id;
    const validation = validateSkillPayload(req.body);

    if (!validation.valid || !validation.data) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const d = validation.data;
    const [created] = await db
      .insert(skills)
      .values({
        providerId,
        title: d.title,
        description: d.description,
        category: d.category,
        pricingType: d.pricingType,
        hourlyRateKobo: d.hourlyRateKobo,
        fixedPriceKobo: d.fixedPriceKobo,
        availableSlots: d.availableSlots,
        zone: d.zone,
        locationDetails: d.locationDetails,
      })
      .returning();

    return res.status(201).json({ success: true, skill: created });
  } catch (err) {
    console.error('Create skill error:', err);
    return res.status(500).json({ success: false, error: 'Failed to list skill.' });
  }
}

/**
 * POST /api/skills/:id/book
 * Books a student skill inside an ACID transaction:
 * 1. Prevents self-booking.
 * 2. Prevents overlapping confirmed bookings for the provider using FOR UPDATE.
 * 3. Deducts fee from client wallet into escrow (FOR UPDATE + balance check).
 */
export async function bookSkill(req: AuthRequest, res: Response) {
  try {
    const clientId = req.authUser!.id;
    const skillId = Number(req.params.id);
    const meetupLocation = sanitizePlainText(
      req.body?.meetupLocation ?? req.body?.meetup_location,
      300
    );
    const notes = sanitizePlainText(req.body?.notes, 400) || null;

    if (!Number.isInteger(skillId) || skillId <= 0) {
      return res.status(400).json({ success: false, error: 'Valid skill ID is required.' });
    } else if (meetupLocation.length < 4) {
      return res.status(400).json({ success: false, error: 'Meetup location is required.' });
    }

    const windowCheck = validateBookingWindow(
      req.body?.scheduledStart ?? req.body?.scheduled_start,
      req.body?.scheduledEnd ?? req.body?.scheduled_end
    );
    if (!windowCheck.valid || !windowCheck.start || !windowCheck.end || !windowCheck.hours) {
      return res.status(400).json({ success: false, error: windowCheck.error });
    }

    const booking = await db.transaction(async (tx) => {
      const [skill] = await tx
        .select()
        .from(skills)
        .where(eq(skills.id, skillId))
        .limit(1);

      if (!skill || !skill.isActive) {
        throw new BookingHttpError(404, 'Skill listing not found.');
      }

      if (skill.providerId === clientId) {
        throw new BookingHttpError(400, 'You cannot book your own skill.');
      }

      // Lock overlapping confirmed bookings to prevent double-booking race conditions
      const overlapping = await tx
        .select({ id: skillBookings.id })
        .from(skillBookings)
        .where(
          and(
            eq(skillBookings.providerId, skill.providerId),
            eq(skillBookings.status, 'confirmed'),
            lt(skillBookings.scheduledStart, windowCheck.end!),
            gt(skillBookings.scheduledEnd, windowCheck.start!)
          )
        )
        .for('update');

      if (overlapping.length > 0) {
        throw new BookingHttpError(
          409,
          'Provider already has a confirmed booking overlapping this time slot.'
        );
      }

      // Compute fee strictly from DB skill pricing
      const totalFeeKobo =
        skill.pricingType === 'hourly'
          ? (skill.hourlyRateKobo || 0) * windowCheck.hours!
          : skill.fixedPriceKobo || 0;

      if (totalFeeKobo <= 0) {
        throw new BookingHttpError(400, 'Skill pricing is not configured.');
      }

      const { platformFeeKobo, sellerPayoutKobo: providerPayoutKobo } =
        calculatePlatformFeeSplit(totalFeeKobo);

      // Lock client wallet FOR UPDATE
      const [clientWallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, clientId))
        .for('update')
        .limit(1);

      if (!clientWallet) {
        throw new BookingHttpError(404, 'Client wallet not found.');
      }

      if (clientWallet.balanceKobo < totalFeeKobo) {
        throw new BookingHttpError(400, 'Insufficient Balance');
      }

      await tx
        .update(wallets)
        .set({
          balanceKobo: clientWallet.balanceKobo - totalFeeKobo,
          escrowBalanceKobo: clientWallet.escrowBalanceKobo + totalFeeKobo,
          updatedAt: new Date(),
        })
        .where(eq(wallets.id, clientWallet.id));

      const bookingNumber = `SKB-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

      await tx.insert(walletTransactions).values({
        walletId: clientWallet.id,
        userId: clientId,
        type: 'escrow_hold',
        amountKobo: totalFeeKobo,
        reference: `ESC-${bookingNumber}`,
        status: 'success',
        provider: 'internal',
        description: `Escrow hold for skill booking: ${skill.title}`,
        metadata: { skillId: skill.id, providerId: skill.providerId },
      });

      const [createdBooking] = await tx
        .insert(skillBookings)
        .values({
          bookingNumber,
          skillId: skill.id,
          clientId,
          providerId: skill.providerId,
          scheduledStart: windowCheck.start!,
          scheduledEnd: windowCheck.end!,
          hours: windowCheck.hours!,
          totalFeeKobo,
          platformFeeKobo,
          providerPayoutKobo,
          meetupLocation,
          notes,
          status: 'confirmed',
          escrowReleased: false,
        })
        .returning();

      await tx.insert(notifications).values({
        userId: skill.providerId,
        kind: 'booking',
        title: 'New Skill Booking Confirmed',
        message: `You were booked for "${skill.title}" (#${bookingNumber}). Fee ₦${koboToNaira(totalFeeKobo).toLocaleString('en-NG')} is held in escrow.`,
        referenceId: bookingNumber,
      });

      return createdBooking;
    });

    return res.status(201).json({ success: true, booking });
  } catch (err) {
    if (err instanceof BookingHttpError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('Book skill error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create booking.' });
  }
}

/**
 * POST /api/skill-bookings/:id/complete
 * Client marks session completed and releases escrowed fee to provider's wallet.
 */
export async function completeSkillBooking(req: AuthRequest, res: Response) {
  try {
    const actor = req.authUser!;
    const bookingId = Number(req.params.id);
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid booking ID.' });
    }

    const supaAccount = await ensureSuperAdminAccount();

    const updated = await db.transaction(async (tx) => {
      const [booking] = await tx
        .select()
        .from(skillBookings)
        .where(eq(skillBookings.id, bookingId))
        .for('update')
        .limit(1);

      if (!booking) {
        throw new BookingHttpError(404, 'Booking not found.');
      }
      if (booking.clientId !== actor.id && !isSchoolAdminRole(actor.role)) {
        throw new BookingHttpError(403, 'Only the client or admin can release booking escrow.');
      }
      if (booking.status !== 'confirmed' || booking.escrowReleased) {
        throw new BookingHttpError(400, 'Booking is not in an active confirmed state.');
      }

      const [clientWallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, booking.clientId))
        .for('update')
        .limit(1);

      const [providerWallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.userId, booking.providerId))
        .for('update')
        .limit(1);

      if (!clientWallet || !providerWallet) {
        throw new BookingHttpError(500, 'Wallets missing for escrow settlement.');
      }

      const feeSplit = calculatePlatformFeeSplit(booking.totalFeeKobo);
      const commissionKobo =
        booking.platformFeeKobo > 0 ? booking.platformFeeKobo : feeSplit.platformFeeKobo;
      const payoutKobo =
        booking.providerPayoutKobo > 0 && booking.platformFeeKobo > 0
          ? booking.providerPayoutKobo
          : booking.totalFeeKobo - commissionKobo;

      await tx
        .update(wallets)
        .set({
          escrowBalanceKobo: Math.max(0, clientWallet.escrowBalanceKobo - booking.totalFeeKobo),
          updatedAt: new Date(),
        })
        .where(eq(wallets.id, clientWallet.id));

      await tx
        .update(wallets)
        .set({
          balanceKobo: providerWallet.balanceKobo + payoutKobo,
          updatedAt: new Date(),
        })
        .where(eq(wallets.id, providerWallet.id));

      await tx.insert(walletTransactions).values({
        walletId: providerWallet.id,
        userId: booking.providerId,
        type: 'escrow_release',
        amountKobo: payoutKobo,
        reference: `REL-${booking.bookingNumber}`,
        status: 'success',
        provider: 'internal',
        description: `Escrow payout (95%) for completed booking #${booking.bookingNumber}`,
        metadata: { bookingId: booking.id, platformFeeKobo: commissionKobo },
      });

      await tx.insert(notifications).values({
        userId: booking.providerId,
        kind: 'wallet',
        title: 'Skill Payout Released',
        message: `₦${koboToNaira(payoutKobo).toLocaleString('en-NG')} from booking #${booking.bookingNumber} has been credited to your wallet (after 5% platform fee).`,
        referenceId: booking.bookingNumber,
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

          const commRef = `COM-SKB-${booking.bookingNumber}`;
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
              description: `5% platform commission from Skill Booking #${booking.bookingNumber}`,
              metadata: { bookingId: booking.id, providerId: booking.providerId },
            })
            .onConflictDoNothing({ target: walletTransactions.reference });

          await tx
            .insert(platformRevenue)
            .values({
              sourceType: 'skill_commission',
              amountKobo: commissionKobo,
              reference: commRef,
              payerUserId: booking.clientId,
              recipientAdminId: supaAccount.user.id,
              description: `5% commission on Skill Booking #${booking.bookingNumber}`,
              metadata: { bookingId: booking.id, totalFeeKobo: booking.totalFeeKobo },
            })
            .onConflictDoNothing({ target: platformRevenue.reference });
        }
      }

      const [saved] = await tx
        .update(skillBookings)
        .set({ status: 'completed', escrowReleased: true, updatedAt: new Date() })
        .where(eq(skillBookings.id, booking.id))
        .returning();

      return saved;
    });

    return res.json({ success: true, booking: updated });
  } catch (err) {
    if (err instanceof BookingHttpError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('Complete booking error:', err);
    return res.status(500).json({ success: false, error: 'Failed to complete booking.' });
  }
}

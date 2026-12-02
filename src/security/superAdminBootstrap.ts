import crypto from 'crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { platformRevenueWallet, users, wallets } from '../db/schema.ts';
import {
  getSchoolAdminEmail,
  getSchoolAdminPassword,
  getSuperAdminEmail,
  getSuperAdminPassword,
} from './adminPolicy.ts';
import { hashPassword } from './crypto.ts';

function resolveSeedPassword(configured: string): string {
  return configured && configured.length >= 4
    ? configured
    : crypto.randomBytes(32).toString('hex');
}

async function ensurePlatformRevenueWallet(ownerId: number) {
  const [existingRevWallet] = await db
    .select()
    .from(platformRevenueWallet)
    .where(eq(platformRevenueWallet.ownerId, ownerId))
    .limit(1);

  if (existingRevWallet) {
    return existingRevWallet;
  }

  const [created] = await db
    .insert(platformRevenueWallet)
    .values({
      ownerId,
      balanceKobo: 0,
      totalCommissionsKobo: 0,
      totalAdRevenueKobo: 0,
      totalRefundedKobo: 0,
      totalWithdrawnKobo: 0,
    })
    .onConflictDoNothing({ target: platformRevenueWallet.ownerId })
    .returning();

  if (created) {
    return created;
  }

  const [fetched] = await db
    .select()
    .from(platformRevenueWallet)
    .where(eq(platformRevenueWallet.ownerId, ownerId))
    .limit(1);
  return fetched;
}

/**
 * Ensures the single Supa Admin account (boboike600@gmail.com), its wallet,
 * and the dedicated platform_revenue_wallet exist in PostgreSQL so 5% sale
 * commissions and student advertisement payments always settle atomically.
 */
export async function ensureSuperAdminAccount() {
  const superEmail = getSuperAdminEmail();
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.email, superEmail))
    .limit(1);

  if (existing) {
    let user = existing;
    if (existing.role !== 'super_admin' || !existing.passwordHash) {
      const passwordHash =
        existing.passwordHash || (await hashPassword(resolveSeedPassword(getSuperAdminPassword())));
      const [updated] = await db
        .update(users)
        .set({
          role: 'super_admin',
          passwordHash,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();
      if (updated) user = updated;
    }

    const [existingWallet] = await db
      .select()
      .from(wallets)
      .where(eq(wallets.userId, user.id))
      .limit(1);

    let wallet = existingWallet;
    if (!wallet) {
      const [createdWallet] = await db
        .insert(wallets)
        .values({ userId: user.id, balanceKobo: 0, escrowBalanceKobo: 0 })
        .onConflictDoNothing({ target: wallets.userId })
        .returning();

      wallet =
        createdWallet ||
        (await db.select().from(wallets).where(eq(wallets.userId, user.id)).limit(1))[0];
    }

    const revenueWallet = await ensurePlatformRevenueWallet(user.id);
    return { user, wallet, revenueWallet };
  }

  const passwordHash = await hashPassword(resolveSeedPassword(getSuperAdminPassword()));
  const uid = `supa_${crypto.randomUUID()}`;

  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(users)
      .values({
        uid,
        email: superEmail,
        passwordHash,
        fullName: 'Spring Market Admin',
        role: 'super_admin',
        isActive: true,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: { role: 'super_admin', passwordHash, isActive: true, updatedAt: new Date() },
      })
      .returning();

    const [existingWallet] = await tx
      .select()
      .from(wallets)
      .where(eq(wallets.userId, inserted.id))
      .limit(1);

    let wallet = existingWallet;
    if (!wallet) {
      const [insertedWallet] = await tx
        .insert(wallets)
        .values({ userId: inserted.id, balanceKobo: 0, escrowBalanceKobo: 0 })
        .onConflictDoNothing({ target: wallets.userId })
        .returning();
      wallet =
        insertedWallet ||
        (await tx.select().from(wallets).where(eq(wallets.userId, inserted.id)).limit(1))[0];
    }

    const [existingRevWallet] = await tx
      .select()
      .from(platformRevenueWallet)
      .where(eq(platformRevenueWallet.ownerId, inserted.id))
      .limit(1);

    let revenueWallet = existingRevWallet;
    if (!revenueWallet) {
      const [insertedRev] = await tx
        .insert(platformRevenueWallet)
        .values({
          ownerId: inserted.id,
          balanceKobo: 0,
          totalCommissionsKobo: 0,
          totalAdRevenueKobo: 0,
          totalRefundedKobo: 0,
          totalWithdrawnKobo: 0,
        })
        .onConflictDoNothing({ target: platformRevenueWallet.ownerId })
        .returning();
      revenueWallet =
        insertedRev ||
        (
          await tx
            .select()
            .from(platformRevenueWallet)
            .where(eq(platformRevenueWallet.ownerId, inserted.id))
            .limit(1)
        )[0];
    }

    return { user: inserted, wallet, revenueWallet };
  });
}

/**
 * Ensures the default School Admin account (admin@gmail.com) exists in PostgreSQL
 * with role 'school_admin' and its configured password hash.
 */
export async function ensureSchoolAdminAccount() {
  const schoolEmail = getSchoolAdminEmail();
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.email, schoolEmail))
    .limit(1);

  if (existing) {
    let user = existing;
    if (existing.role !== 'school_admin' || !existing.passwordHash) {
      const passwordHash =
        existing.passwordHash || (await hashPassword(resolveSeedPassword(getSchoolAdminPassword())));
      const [updated] = await db
        .update(users)
        .set({
          role: 'school_admin',
          passwordHash,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();
      if (updated) user = updated;
    }

    const [existingWallet] = await db
      .select()
      .from(wallets)
      .where(eq(wallets.userId, user.id))
      .limit(1);

    let wallet = existingWallet;
    if (!wallet) {
      const [createdWallet] = await db
        .insert(wallets)
        .values({ userId: user.id, balanceKobo: 0, escrowBalanceKobo: 0 })
        .onConflictDoNothing({ target: wallets.userId })
        .returning();
      wallet =
        createdWallet ||
        (await db.select().from(wallets).where(eq(wallets.userId, user.id)).limit(1))[0];
    }

    return { user, wallet };
  }

  const passwordHash = await hashPassword(resolveSeedPassword(getSchoolAdminPassword()));
  const uid = `school_${crypto.randomUUID()}`;

  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(users)
      .values({
        uid,
        email: schoolEmail,
        passwordHash,
        fullName: 'Wordspring Church Admin',
        role: 'school_admin',
        isActive: true,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: { role: 'school_admin', passwordHash, isActive: true, updatedAt: new Date() },
      })
      .returning();

    const [existingWallet] = await tx
      .select()
      .from(wallets)
      .where(eq(wallets.userId, inserted.id))
      .limit(1);

    let wallet = existingWallet;
    if (!wallet) {
      const [insertedWallet] = await tx
        .insert(wallets)
        .values({ userId: inserted.id, balanceKobo: 0, escrowBalanceKobo: 0 })
        .onConflictDoNothing({ target: wallets.userId })
        .returning();
      wallet =
        insertedWallet ||
        (await tx.select().from(wallets).where(eq(wallets.userId, inserted.id)).limit(1))[0];
    }

    return { user: inserted, wallet };
  });
}

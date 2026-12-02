import { Request, Response } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { notifications, walletTransactions, wallets } from '../db/schema.ts';
import { AuthRequest } from '../middleware/security.ts';
import { verifySquadWebhookSignature } from '../security/crypto.ts';
import { validateWalletFundAmount } from '../security/validation.ts';
import {
  buildSquadTransactionRef,
  isSquadPaymentSuccessful,
  koboToNaira,
} from '../utils/marketplace.js';

/**
 * GET /api/wallet
 * Returns authenticated student's wallet balance and immutable ledger.
 */
export async function getMyWallet(req: AuthRequest, res: Response) {
  try {
    const userId = req.authUser!.id;
    const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1);

    if (!wallet) {
      return res.status(404).json({ success: false, error: 'Wallet not found.' });
    }

    const ledger = await db
      .select()
      .from(walletTransactions)
      .where(eq(walletTransactions.userId, userId))
      .orderBy(desc(walletTransactions.createdAt))
      .limit(50);

    return res.json({
      success: true,
      wallet: {
        id: wallet.id,
        currency: wallet.currency,
        balanceKobo: wallet.balanceKobo,
        balanceNaira: koboToNaira(wallet.balanceKobo),
        escrowBalanceKobo: wallet.escrowBalanceKobo,
        escrowBalanceNaira: koboToNaira(wallet.escrowBalanceKobo),
        updatedAt: wallet.updatedAt,
      },
      transactions: ledger.map((tx) => ({
        ...tx,
        amountNaira: koboToNaira(tx.amountKobo),
      })),
    });
  } catch (err) {
    console.error('Get wallet error:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve wallet.' });
  }
}

/**
 * POST /api/wallet/fund
 * Initializes Squad GTCO checkout for wallet funding.
 * Security: Never credits wallet here; strictly waits for HMAC-verified webhook.
 */
export async function initiateWalletFunding(req: AuthRequest, res: Response) {
  try {
    const user = req.authUser!;
    const validation = validateWalletFundAmount(req.body?.amount);

    // Explicit if-else check: validate amount >= 100 before calling Squad
    if (!validation.valid) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const squadBaseUrl = (process.env.SQUAD_BASE_URL || 'https://api-d.squadco.com').replace(/\/+$/, '');
    const squadSecretKey = process.env.SQUAD_SECRET_KEY;

    if (!squadSecretKey || squadSecretKey === 'MY_SQUAD_SECRET_KEY') {
      return res.status(503).json({
        success: false,
        error: 'Squad payment gateway is not configured on the server.',
      });
    }

    const [wallet] = await db.select().from(wallets).where(eq(wallets.userId, user.id)).limit(1);
    if (!wallet) {
      return res.status(404).json({ success: false, error: 'User wallet not found.' });
    }

    const transactionRef = buildSquadTransactionRef(`WAL${user.id}`);
    const origin =
      process.env.APP_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      `${req.protocol}://${req.get('host')}`;
    const callbackUrl = `${origin.replace(/\/+$/, '')}/?squad_ref=${encodeURIComponent(transactionRef)}`;

    // Record pending funding transaction in immutable ledger BEFORE external redirect
    await db.insert(walletTransactions).values({
      walletId: wallet.id,
      userId: user.id,
      type: 'credit',
      amountKobo: validation.amountKobo,
      reference: transactionRef,
      status: 'pending',
      provider: 'squad',
      description: `Wallet top-up via Squad (₦${validation.amountNaira})`,
      metadata: { email: user.email, initiatedAt: new Date().toISOString() },
    });

    const squadResponse = await fetch(`${squadBaseUrl}/transaction/initiate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${squadSecretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: user.email,
        amount: validation.amountKobo,
        currency: 'NGN',
        initiate_type: 'inline',
        transaction_ref: transactionRef,
        callback_url: callbackUrl,
        payment_channels: ['card', 'bank', 'ussd', 'transfer'],
        customer_name: user.fullName,
        pass_charge: false,
        metadata: {
          purpose: 'wallet_funding',
          userId: user.id,
        },
      }),
    });

    const squadData: any = await squadResponse.json().catch(() => null);
    if (!squadResponse.ok || !squadData?.success || !squadData?.data?.checkout_url) {
      return res.status(502).json({
        success: false,
        error: squadData?.message || 'Unable to initialize Squad payment gateway.',
      });
    }

    return res.json({
      success: true,
      transactionRef: squadData.data.transaction_ref || transactionRef,
      checkoutUrl: squadData.data.checkout_url,
      amountNaira: validation.amountNaira,
      amountKobo: validation.amountKobo,
    });
  } catch (err) {
    console.error('Wallet fund init error:', err);
    return res.status(500).json({ success: false, error: 'Failed to initialize wallet funding.' });
  }
}

/**
 * POST /api/webhooks/squad
 * Authoritative Squad GTCO Webhook listener.
 * Security:
 * 1. Verifies HMAC-SHA512 signature from `x-squad-encrypted-body` header.
 * 2. Locks transaction & wallet rows inside an ACID DB transaction (`FOR UPDATE`).
 * 3. Enforces idempotency (`if (tx.status === 'success')` -> never double-credit).
 */
export async function handleSquadWebhook(req: Request, res: Response) {
  try {
    const squadSecretKey = process.env.SQUAD_SECRET_KEY;
    if (!squadSecretKey || squadSecretKey === 'MY_SQUAD_SECRET_KEY') {
      return res.status(503).json({ received: false, error: 'Gateway not configured.' });
    }

    const signatureHeader = req.header('x-squad-encrypted-body');
    const rawBody = (req as Request & { rawBody?: string }).rawBody;
    const isValidSig = verifySquadWebhookSignature(
      rawBody ?? req.body,
      signatureHeader,
      squadSecretKey
    );

    // Explicit if-else check: reject forged webhook payloads
    if (!isValidSig) {
      return res.status(401).json({ received: false, error: 'Invalid Squad HMAC-SHA512 signature.' });
    }

    const payloadBody = req.body?.Body || req.body?.data || req.body || {};
    const transactionRef = String(
      payloadBody.transaction_ref || payloadBody.merchant_ref || ''
    ).trim();
    const txStatusRaw = String(payloadBody.transaction_status || req.body?.Event || '');
    const gatewayAmountKobo = Number(payloadBody.transaction_amount || payloadBody.amount || 0);

    if (!transactionRef) {
      return res.status(400).json({ received: false, error: 'Missing transaction_ref.' });
    }

    if (!isSquadPaymentSuccessful(txStatusRaw) && req.body?.Event !== 'charge_successful') {
      await db
        .update(walletTransactions)
        .set({ status: 'failed' })
        .where(eq(walletTransactions.reference, transactionRef));
      return res.status(200).json({ received: true, credited: false, status: 'failed' });
    }

    const result = await db.transaction(async (tx) => {
      // Lock transaction row to eliminate race conditions on duplicate webhook retries
      const [ledgerRow] = await tx
        .select()
        .from(walletTransactions)
        .where(eq(walletTransactions.reference, transactionRef))
        .for('update')
        .limit(1);

      if (!ledgerRow) {
        return { found: false as const };
      }

      // Idempotency Check: Never process the same Squad transaction_ref twice
      if (ledgerRow.status === 'success') {
        return { found: true as const, alreadyProcessed: true as const };
      }

      // Verify paid amount matches expected ledger amount (prevents partial payment spoofing)
      if (gatewayAmountKobo > 0 && gatewayAmountKobo < ledgerRow.amountKobo) {
        await tx
          .update(walletTransactions)
          .set({ status: 'failed' })
          .where(eq(walletTransactions.id, ledgerRow.id));
        return { found: true as const, amountMismatch: true as const };
      }

      // Lock user's wallet row and atomically credit balance
      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(eq(wallets.id, ledgerRow.walletId))
        .for('update')
        .limit(1);

      if (!wallet) {
        throw new Error('Wallet missing for transaction');
      }

      const newBalanceKobo = wallet.balanceKobo + ledgerRow.amountKobo;

      await tx
        .update(wallets)
        .set({ balanceKobo: newBalanceKobo, updatedAt: new Date() })
        .where(eq(wallets.id, wallet.id));

      await tx
        .update(walletTransactions)
        .set({
          status: 'success',
          metadata: {
            ...(ledgerRow.metadata || {}),
            verifiedViaWebhookAt: new Date().toISOString(),
            gatewayStatus: txStatusRaw,
          },
        })
        .where(eq(walletTransactions.id, ledgerRow.id));

      await tx.insert(notifications).values({
        userId: ledgerRow.userId,
        kind: 'wallet',
        title: 'Wallet Credited',
        message: `Your wallet was credited with ₦${koboToNaira(ledgerRow.amountKobo).toLocaleString('en-NG')} (Ref: ${transactionRef}).`,
        referenceId: transactionRef,
      });

      return { found: true as const, alreadyProcessed: false as const, newBalanceKobo };
    });

    if (!result.found) {
      return res.status(404).json({ received: false, error: 'Transaction reference not found.' });
    } else if ('amountMismatch' in result && result.amountMismatch) {
      return res.status(400).json({ received: false, error: 'Paid amount is less than expected.' });
    } else if (result.alreadyProcessed) {
      return res.status(200).json({ received: true, idempotent: true, credited: false });
    }

    return res.status(200).json({
      received: true,
      credited: true,
      balanceKobo: result.newBalanceKobo,
    });
  } catch (err) {
    console.error('Squad webhook error:', err);
    return res.status(500).json({ received: false, error: 'Webhook processing failed.' });
  }
}

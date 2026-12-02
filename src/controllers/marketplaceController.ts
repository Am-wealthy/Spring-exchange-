import crypto from 'crypto';
import { Response } from 'express';
import { and, desc, eq, inArray, ne, or, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import {
  notifications,
  orderDisputes,
  orders,
  platformRevenue,
  platformRevenueWallet,
  products,
  users,
  walletTransactions,
  wallets,
} from '../db/schema.ts';
import { AuthRequest } from '../middleware/security.ts';
import { isSchoolAdminRole } from '../security/adminPolicy.ts';
import { ensureSuperAdminAccount } from '../security/superAdminBootstrap.ts';
import {
  addPreviewOrder,
  createPreviewDispute,
  createPreviewProduct,
  creditPreviewPlatformCommission,
  getOrCreatePreviewWallet,
  getPreviewDisputeByOrderId,
  getPreviewOrderById,
  listPreviewOrdersForBuyer,
  listPreviewOrdersForSeller,
  listPreviewProducts,
} from '../security/previewAdminStore.ts';
import {
  calculatePlatformFeeSplit,
  OrderLifecycleStatus,
  sanitizePlainText,
  validateBuyerDeliveryConfirmation,
  validateDisputePayload,
  validateOrderStatusTransition,
  validateProductPayload,
  validateSellerForwardStatusTransition,
} from '../security/validation.ts';
import { koboToNaira } from '../utils/marketplace.js';

class HttpBusinessError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const previewProcessedCheckoutKeys = new Map<string, number>();

/**
 * GET /api/products
 * Lists active campus products & Flash Drops, placing Supa Admin-promoted First-List products first.
 */
export async function listProducts(_req: AuthRequest, res: Response) {
  if (!isDatabaseConfigured) {
    const items = listPreviewProducts();
    return res.json({
      success: true,
      products: items.map((p) => ({
        ...p,
        priceNaira: koboToNaira(p.priceKobo),
        flashPriceNaira: p.flashPriceKobo ? koboToNaira(p.flashPriceKobo) : null,
      })),
    });
  }
  try {
    const nowMs = Date.now();
    const items = await db
      .select()
      .from(products)
      .where(eq(products.isActive, true))
      .orderBy(desc(products.isPromoted), desc(products.priorityRank), desc(products.createdAt))
      .limit(100);

    return res.json({
      success: true,
      products: items.map((p) => {
        const promotionActive =
          Boolean(p.isPromoted) && (!p.promotedUntil || p.promotedUntil.getTime() > nowMs);
        return {
          ...p,
          isPromoted: promotionActive,
          priceNaira: koboToNaira(p.priceKobo),
          flashPriceNaira: p.flashPriceKobo ? koboToNaira(p.flashPriceKobo) : null,
        };
      }),
    });
  } catch (err) {
    console.error('List products error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load products.' });
  }
}

/**
 * POST /api/products
 * Creates a standard product or time-limited Flash Hostel Drop.
 * Enforces original_price > 0, flash_price < original_price, duration_minutes (30-180), and expires_at = NOW() + duration.
 */
export async function createProduct(req: AuthRequest, res: Response) {
  try {
    const sellerId = req.authUser!.id;
    const validation = validateProductPayload(req.body);

    // Explicit if-else check: enforce domain & Flash Hostel Drop constraints
    if (!validation.valid || !validation.data) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    const d = validation.data;
    if (!isDatabaseConfigured) {
      const created = createPreviewProduct({
        sellerId,
        title: d.title,
        description: d.description,
        category: d.category,
        priceKobo: d.priceKobo,
        stockQuantity: d.stockQuantity,
        isFlashDrop: d.isFlashDrop,
        flashPriceKobo: d.flashPriceKobo,
        flashStock: d.flashStock,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        zone: d.zone,
        locationDetails: d.locationDetails,
        imageUrl: d.imageUrl,
      });
      return res.status(201).json({
        success: true,
        product: {
          ...created,
          expires_at: created.endsAt ? created.endsAt.toISOString() : null,
          priceNaira: koboToNaira(created.priceKobo),
          flashPriceNaira: created.flashPriceKobo ? koboToNaira(created.flashPriceKobo) : null,
        },
      });
    }

    const [created] = await db
      .insert(products)
      .values({
        sellerId,
        title: d.title,
        description: d.description,
        category: d.category,
        priceKobo: d.priceKobo,
        stockQuantity: d.stockQuantity,
        isFlashDrop: d.isFlashDrop,
        flashPriceKobo: d.flashPriceKobo,
        flashStock: d.flashStock,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        zone: d.zone,
        locationDetails: d.locationDetails,
        imageUrl: d.imageUrl,
      })
      .returning();

    return res.status(201).json({
      success: true,
      product: {
        ...created,
        expires_at: created.endsAt ? created.endsAt.toISOString() : null,
        priceNaira: koboToNaira(created.priceKobo),
        flashPriceNaira: created.flashPriceKobo ? koboToNaira(created.flashPriceKobo) : null,
      },
    });
  } catch (err) {
    console.error('Create product error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create product.' });
  }
}

async function executeAtomicOrderTransaction(params: {
  buyerId: number;
  productId: number;
  quantity: number;
  deliveryLocation: string;
  orderNote: string | null;
  useFlashDrop: boolean;
  idempotencyKey?: string;
}) {
  const {
    buyerId,
    productId,
    quantity,
    deliveryLocation,
    orderNote,
    useFlashDrop,
    idempotencyKey,
  } = params;

  if (!isDatabaseConfigured) {
    if (idempotencyKey) {
      const cacheKey = `${buyerId}:${idempotencyKey}`;
      const priorOrderId = previewProcessedCheckoutKeys.get(cacheKey);
      if (priorOrderId) {
        const existing = getPreviewOrderById(priorOrderId);
        if (existing) return existing;
      }
    }

    const product = listPreviewProducts().find((p) => p.id === productId);
    if (!product || !product.isActive) {
      throw new HttpBusinessError(404, 'Product not found or unavailable.');
    } else if (product.sellerId === buyerId) {
      throw new HttpBusinessError(400, 'You cannot purchase your own product.');
    }

    const now = new Date();
    let unitPriceKobo = product.priceKobo;
    let isFlashOrder = false;

    if (useFlashDrop || product.isFlashDrop) {
      if (!product.isFlashDrop || !product.startsAt || !product.endsAt || now < product.startsAt || now > product.endsAt) {
        throw new HttpBusinessError(400, 'Flash Drop Not Active');
      } else if (quantity > 1) {
        throw new HttpBusinessError(400, 'Flash Drop limit is max 1 item per member.');
      } else if (!product.flashStock || product.flashStock < quantity) {
        throw new HttpBusinessError(400, 'Flash Drop stock sold out.');
      } else if (!product.flashPriceKobo || product.flashPriceKobo <= 0) {
        throw new HttpBusinessError(400, 'Flash Drop price configuration invalid.');
      }

      const priorFlash = listPreviewOrdersForBuyer(buyerId).find(
        (o) => o.productId === product.id && o.isFlashDropOrder && o.status !== 'refunded'
      );
      if (priorFlash) {
        throw new HttpBusinessError(400, 'Flash Drop purchase limit reached: max 1 item per member.');
      }

      unitPriceKobo = product.flashPriceKobo;
      isFlashOrder = true;
    }

    if (product.stockQuantity < quantity) {
      throw new HttpBusinessError(400, 'Insufficient product stock available.');
    }

    const totalCostKobo = unitPriceKobo * quantity;
    const { platformFeeKobo, sellerPayoutKobo } = calculatePlatformFeeSplit(totalCostKobo);
    const buyerWallet = getOrCreatePreviewWallet(buyerId);
    if (buyerWallet.balanceKobo < totalCostKobo) {
      throw new HttpBusinessError(400, 'Insufficient Balance');
    }

    product.stockQuantity -= quantity;
    if (isFlashOrder && product.flashStock !== null) {
      product.flashStock -= quantity;
    }
    product.updatedAt = now;

    buyerWallet.balanceKobo -= totalCostKobo;
    buyerWallet.escrowBalanceKobo += totalCostKobo;

    const orderNumber = `GPC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const created = addPreviewOrder({
      orderNumber,
      buyerId,
      sellerId: product.sellerId,
      productId: product.id,
      quantity,
      unitPriceKobo,
      totalAmountKobo: totalCostKobo,
      platformFeeKobo,
      sellerPayoutKobo,
      isFlashDropOrder: isFlashOrder,
      deliveryLocation,
      orderNote,
      status: 'paid',
      escrowReleased: false,
    });

    if (idempotencyKey) {
      previewProcessedCheckoutKeys.set(`${buyerId}:${idempotencyKey}`, created.id);
    }
    return created;
  }

  return await db.transaction(async (tx) => {
    // 1. Lock product row FOR UPDATE so concurrent buyers serialize safely
    const [product] = await tx
      .select()
      .from(products)
      .where(eq(products.id, productId))
      .for('update')
      .limit(1);

    if (!product || !product.isActive) {
      throw new HttpBusinessError(404, 'Product not found or unavailable.');
    } else if (product.sellerId === buyerId) {
      throw new HttpBusinessError(400, 'You cannot purchase your own product.');
    }

    // 2. Determine authoritative price & stock mode (never trust client price)
    const now = new Date();
    let unitPriceKobo = product.priceKobo;
    let isFlashOrder = false;

    if (useFlashDrop || product.isFlashDrop) {
      if (product.isFlashDrop) {
        if (!product.startsAt || !product.endsAt || now < product.startsAt || now > product.endsAt) {
          throw new HttpBusinessError(400, 'Flash Drop Not Active');
        }
        if (quantity > 1) {
          throw new HttpBusinessError(400, 'Flash Drop limit is max 1 item per member.');
        }

        const [priorFlashOrder] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(
            and(
              eq(orders.buyerId, buyerId),
              eq(orders.productId, product.id),
              eq(orders.isFlashDropOrder, true),
              ne(orders.status, 'refunded')
            )
          )
          .limit(1);

        if (priorFlashOrder) {
          throw new HttpBusinessError(
            400,
            'Flash Drop purchase limit reached: max 1 item per member.'
          );
        }
        if (!product.flashStock || product.flashStock < quantity) {
          throw new HttpBusinessError(400, 'Flash Drop stock sold out.');
        }
        if (!product.flashPriceKobo || product.flashPriceKobo <= 0) {
          throw new HttpBusinessError(400, 'Flash Drop price configuration invalid.');
        }

        unitPriceKobo = product.flashPriceKobo;
        isFlashOrder = true;
      } else {
        throw new HttpBusinessError(400, 'Flash Drop Not Active');
      }
    }

    if (product.stockQuantity < quantity) {
      throw new HttpBusinessError(400, 'Insufficient product stock available.');
    }

    const totalCostKobo = unitPriceKobo * quantity;
    const { platformFeeKobo, sellerPayoutKobo } = calculatePlatformFeeSplit(totalCostKobo);

    // 3. Lock buyer wallet row FOR UPDATE (`SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE`)
    const [buyerWallet] = await tx
      .select()
      .from(wallets)
      .where(eq(wallets.userId, buyerId))
      .for('update')
      .limit(1);

    if (!buyerWallet) {
      throw new HttpBusinessError(404, 'Buyer wallet not found.');
    }

    // 4. Strict balance check inside transaction
    if (buyerWallet.balanceKobo < totalCostKobo) {
      throw new HttpBusinessError(400, 'Insufficient Balance');
    }

    // 5. Deduct stock atomically
    await tx
      .update(products)
      .set({
        stockQuantity: product.stockQuantity - quantity,
        flashStock:
          isFlashOrder && product.flashStock !== null
            ? product.flashStock - quantity
            : product.flashStock,
        updatedAt: now,
      })
      .where(eq(products.id, product.id));

    // 6. Deduct buyer wallet & move funds into escrow hold
    await tx
      .update(wallets)
      .set({
        balanceKobo: buyerWallet.balanceKobo - totalCostKobo,
        escrowBalanceKobo: buyerWallet.escrowBalanceKobo + totalCostKobo,
        updatedAt: now,
      })
      .where(eq(wallets.id, buyerWallet.id));

    const orderNumber = `GPC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    // 7. Record immutable debit/escrow ledger entry
    await tx.insert(walletTransactions).values({
      walletId: buyerWallet.id,
      userId: buyerId,
      type: 'escrow_hold',
      amountKobo: totalCostKobo,
      reference: `ESC-${orderNumber}`,
      status: 'success',
      provider: 'internal',
      description: `Escrow payment for ${quantity}x ${product.title}`,
      metadata: { productId: product.id, sellerId: product.sellerId, isFlashOrder, idempotencyKey },
    });

    // 8. Create paid order held in escrow
    const [order] = await tx
      .insert(orders)
      .values({
        orderNumber,
        buyerId,
        sellerId: product.sellerId,
        productId: product.id,
        quantity,
        unitPriceKobo,
        totalAmountKobo: totalCostKobo,
        platformFeeKobo,
        sellerPayoutKobo,
        isFlashDropOrder: isFlashOrder,
        deliveryLocation,
        orderNote,
        status: 'paid',
        escrowReleased: false,
      })
      .returning();

    // 9. Notify seller
    await tx.insert(notifications).values({
      userId: product.sellerId,
      kind: 'order',
      title: 'New Spring Market Order Received',
      message: `Order #${orderNumber} for ${quantity}x ${product.title} (₦${koboToNaira(totalCostKobo).toLocaleString('en-NG')}) is paid & held in escrow.`,
      referenceId: orderNumber,
    });

    return order;
  });
}
/**
 * POST /api/orders
 * Places an order using internal wallet balance with ACID transaction & FOR UPDATE row locks.
 */
export async function placeProductOrder(req: AuthRequest, res: Response) {
  try {
    const buyerId = req.authUser!.id;
    const productId = Number(req.body?.productId ?? req.body?.product_id);
    const quantity = Number(req.body?.quantity ?? 1);
    const deliveryLocation = sanitizePlainText(
      req.body?.deliveryLocation ?? req.body?.delivery_location,
      300
    );
    const orderNote = sanitizePlainText(req.body?.orderNote ?? req.body?.order_note, 400) || null;
    const useFlashDrop = Boolean(req.body?.isFlashDrop ?? req.body?.is_flash_drop ?? false);
    const idempotencyKey = sanitizePlainText(req.body?.idempotencyKey ?? req.body?.idempotency_key, 80) || undefined;

    if (!Number.isInteger(productId) || productId <= 0) {
      return res.status(400).json({ success: false, error: 'Valid product_id is required.' });
    } else if (!Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
      return res.status(400).json({ success: false, error: 'Quantity must be between 1 and 50.' });
    } else if (deliveryLocation.length < 5) {
      return res.status(400).json({
        success: false,
        error: 'A detailed delivery/pickup location is required (min 5 chars).',
      });
    }

    const createdOrder = await executeAtomicOrderTransaction({
      buyerId,
      productId,
      quantity,
      deliveryLocation,
      orderNote,
      useFlashDrop,
      idempotencyKey,
    });

    return res.status(201).json({
      success: true,
      order: {
        ...createdOrder,
        totalAmountNaira: koboToNaira(createdOrder.totalAmountKobo),
      },
    });
  } catch (err) {
    if (err instanceof HttpBusinessError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('Place order error:', err);
    return res.status(500).json({ success: false, error: 'Failed to place order.' });
  }
}

/**
 * POST /api/orders/checkout
 * Multi-Vendor Campus Satchel sequential checkout:
 * Processes each vendor item as an independent atomic FOR UPDATE transaction
 * so partial failures never double-charge or leave half-paid orders.
 */
export async function checkoutCampusSatchel(req: AuthRequest, res: Response) {
  try {
    const buyerId = req.authUser!.id;
    const deliveryLocation = sanitizePlainText(
      req.body?.deliveryLocation ?? req.body?.delivery_location,
      300
    );
    const orderNote = sanitizePlainText(req.body?.orderNote ?? req.body?.order_note, 400) || null;
    const rawItems = Array.isArray(req.body?.items)
      ? req.body.items
      : req.body?.productId || req.body?.product_id
        ? [req.body]
        : [];

    if (rawItems.length === 0 || rawItems.length > 20) {
      return res.status(400).json({
        success: false,
        error: 'Spring Basket checkout requires between 1 and 20 item(s).',
      });
    } else if (deliveryLocation.length < 5) {
      return res.status(400).json({
        success: false,
        error: 'A detailed delivery/pickup location is required (min 5 chars).',
      });
    }

    const createdOrders: Array<Record<string, unknown>> = [];
    const failedItems: Array<{ index: number; productId: number; error: string }> = [];

    for (let idx = 0; idx < rawItems.length; idx++) {
      const item = rawItems[idx] as Record<string, unknown>;
      const productId = Number(item?.productId ?? item?.product_id);
      const quantity = Number(item?.quantity ?? 1);
      const useFlashDrop = Boolean(item?.isFlashDrop ?? item?.is_flash_drop ?? false);
      const itemNote = sanitizePlainText(item?.orderNote ?? item?.order_note, 400) || orderNote;
      const itemKey =
        sanitizePlainText(item?.idempotencyKey ?? item?.idempotency_key, 80) || undefined;

      if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity < 1 || quantity > 50) {
        failedItems.push({
          index: idx,
          productId: Number.isFinite(productId) ? productId : 0,
          error: 'Invalid product_id or quantity for checkout item.',
        });
        continue;
      }

      try {
        const order = await executeAtomicOrderTransaction({
          buyerId,
          productId,
          quantity,
          deliveryLocation,
          orderNote: itemNote,
          useFlashDrop,
          idempotencyKey: itemKey,
        });
        createdOrders.push({
          ...order,
          totalAmountNaira: koboToNaira(order.totalAmountKobo),
        });
      } catch (err) {
        failedItems.push({
          index: idx,
          productId,
          error: err instanceof HttpBusinessError ? err.message : 'Checkout step failed.',
        });
      }
    }

    if (createdOrders.length === 0) {
      return res.status(400).json({
        success: false,
        error: failedItems[0]?.error || 'No Spring Basket items could be checked out.',
        orders: [],
        failedItems,
      });
    }

    return res.status(201).json({
      success: true,
      partial: failedItems.length > 0,
      orders: createdOrders,
      failedItems,
    });
  } catch (err) {
    console.error('Campus Satchel checkout error:', err);
    return res.status(500).json({ success: false, error: 'Failed to checkout Spring Basket.' });
  }
}

/**
 * PATCH /api/orders/:id/status
 * Advances order state (`paid` -> `ready_for_pickup` / `shipped` -> `completed` | `disputed` | `refunded`).
 * Releases escrow to seller wallet on `completed`, or returns funds to buyer on `refunded`.
 */
export async function updateOrderLifecycle(req: AuthRequest, res: Response) {
  try {
    const actor = req.authUser!;
    const orderId = Number(req.params.id);
    const nextStatus = String(req.body?.status || '').trim() as OrderLifecycleStatus;

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid order ID.' });
    }

    const supaAccount = nextStatus === 'completed' ? await ensureSuperAdminAccount() : null;

    const updatedOrder = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);

      if (!order) {
        throw new HttpBusinessError(404, 'Order not found.');
      }

      const isBuyer = order.buyerId === actor.id;
      const isSeller = order.sellerId === actor.id;
      const isAdmin = isSchoolAdminRole(actor.role);

      if (!isBuyer && !isSeller && !isAdmin) {
        throw new HttpBusinessError(403, 'Forbidden: You are not a party to this order.');
      }

      const transition = validateOrderStatusTransition({
        currentStatus: order.status,
        nextStatus,
        isBuyer,
        isSeller,
        isAdmin,
      });

      if (!transition.allowed) {
        throw new HttpBusinessError(400, transition.error || 'Invalid order state transition.');
      }

      let escrowReleased = order.escrowReleased;

      // Release escrow to seller (95%) + 5% platform commission to Supa Admin wallet
      if (nextStatus === 'completed' && !order.escrowReleased) {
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
          throw new HttpBusinessError(500, 'Wallet records unavailable for escrow settlement.');
        }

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
          reference: `REL-${order.orderNumber}`,
          status: 'success',
          provider: 'internal',
          description: `Escrow payout (95%) for completed order #${order.orderNumber}`,
          metadata: { orderId: order.id, platformFeeKobo: commissionKobo },
        });

        await tx.insert(notifications).values({
          userId: order.sellerId,
          kind: 'wallet',
          title: 'Escrow Funds Released',
          message: `₦${koboToNaira(payoutKobo).toLocaleString('en-NG')} from Order #${order.orderNumber} has been credited to your wallet (after 5% platform fee).`,
          referenceId: order.orderNumber,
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

            const commRef = `COM-ORD-${order.orderNumber}`;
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
                description: `5% platform commission from Order #${order.orderNumber}`,
                metadata: { orderId: order.id, sellerId: order.sellerId, buyerId: order.buyerId },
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
                description: `5% commission on Order #${order.orderNumber}`,
                metadata: { orderId: order.id, totalAmountKobo: order.totalAmountKobo },
              })
              .onConflictDoNothing({ target: platformRevenue.reference });
          }
        }

        escrowReleased = true;
      } else if (nextStatus === 'refunded' && !order.escrowReleased) {
        // Refund escrowed funds back to buyer and restore stock
        const [buyerWallet] = await tx
          .select()
          .from(wallets)
          .where(eq(wallets.userId, order.buyerId))
          .for('update')
          .limit(1);

        if (!buyerWallet) {
          throw new HttpBusinessError(500, 'Buyer wallet missing for refund.');
        }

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
          reference: `RFD-${order.orderNumber}`,
          status: 'success',
          provider: 'internal',
          description: `Refund for order #${order.orderNumber}`,
          metadata: { orderId: order.id },
        });

        escrowReleased = true;
      }

      const [saved] = await tx
        .update(orders)
        .set({
          status: nextStatus,
          escrowReleased,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, order.id))
        .returning();

      return saved;
    });

    return res.json({ success: true, order: updatedOrder });
  } catch (err) {
    if (err instanceof HttpBusinessError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('Update order status error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update order status.' });
  }
}

/**
 * GET /api/orders
 * Returns the authenticated user's purchases and incoming store orders with any filed disputes.
 */
export async function listMyOrders(req: AuthRequest, res: Response) {
  try {
    const userId = req.authUser!.id;
    if (!isDatabaseConfigured) {
      return res.json({
        success: true,
        purchases: listPreviewOrdersForBuyer(userId),
        incoming: listPreviewOrdersForSeller(userId),
      });
    }

    const rows = await db
      .select()
      .from(orders)
      .where(or(eq(orders.buyerId, userId), eq(orders.sellerId, userId)))
      .orderBy(desc(orders.createdAt))
      .limit(100);

    const enriched = await enrichOrderRows(rows);

    return res.json({
      success: true,
      purchases: enriched.filter((o) => o.buyerId === userId),
      incoming: enriched.filter((o) => o.sellerId === userId),
    });
  } catch (err) {
    console.error('List my orders error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load orders.' });
  }
}

async function enrichOrderRows(rows: Array<typeof orders.$inferSelect>) {
  const orderIds = rows.map((r) => r.id);
  const disputes =
    orderIds.length > 0
      ? await db.select().from(orderDisputes).where(inArray(orderDisputes.orderId, orderIds))
      : [];
  const disputeMap = new Map(disputes.map((d) => [d.orderId, d]));

  const productIds = Array.from(new Set(rows.map((r) => r.productId)));
  const productRows =
    productIds.length > 0
      ? await db
          .select({ id: products.id, title: products.title, imageUrl: products.imageUrl })
          .from(products)
          .where(inArray(products.id, productIds))
      : [];
  const productMap = new Map(productRows.map((p) => [p.id, p]));

  return rows.map((o) => {
    const prod = productMap.get(o.productId);
    return {
      ...o,
      totalAmountNaira: koboToNaira(o.totalAmountKobo),
      unitPriceNaira: koboToNaira(o.unitPriceKobo),
      productTitle: prod?.title || `Product #${o.productId}`,
      productImageUrl: prod?.imageUrl || null,
      dispute: disputeMap.get(o.id) || null,
    };
  });
}

/**
 * GET /api/orders/buying
 * Strictly isolated "My Purchases" endpoint querying WHERE buyer_id = current_user.id from JWT.
 */
export async function listMyBuyingOrders(req: AuthRequest, res: Response) {
  try {
    const currentUserId = req.authUser!.id;
    if (!isDatabaseConfigured) {
      return res.json({
        success: true,
        orders: listPreviewOrdersForBuyer(currentUserId),
      });
    }

    const rows = await db
      .select()
      .from(orders)
      .where(eq(orders.buyerId, currentUserId))
      .orderBy(desc(orders.createdAt))
      .limit(100);

    const enriched = await enrichOrderRows(rows);
    return res.json({ success: true, orders: enriched });
  } catch (err) {
    console.error('List buying orders error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load purchases.' });
  }
}

/**
 * GET /api/orders/selling
 * Strictly isolated "Incoming Vendor Orders" endpoint querying WHERE seller_id = current_user.id from JWT.
 */
export async function listMySellingOrders(req: AuthRequest, res: Response) {
  try {
    const currentUserId = req.authUser!.id;
    if (!isDatabaseConfigured) {
      return res.json({
        success: true,
        orders: listPreviewOrdersForSeller(currentUserId),
      });
    }

    const rows = await db
      .select()
      .from(orders)
      .where(eq(orders.sellerId, currentUserId))
      .orderBy(desc(orders.createdAt))
      .limit(100);

    const enriched = await enrichOrderRows(rows);
    return res.json({ success: true, orders: enriched });
  } catch (err) {
    console.error('List selling orders error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load incoming vendor orders.' });
  }
}

/**
 * PATCH /api/orders/:id/confirm-delivery
 * Buyer-only confirmation releasing escrowed funds (95% seller, 5% Supa Admin /bobo wallet).
 */
export async function confirmOrderDelivery(req: AuthRequest, res: Response) {
  try {
    const currentUserId = req.authUser!.id;
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid order ID.' });
    }

    if (!isDatabaseConfigured) {
      const order = getPreviewOrderById(orderId);
      if (!order) {
        return res.status(404).json({ success: false, error: 'Order not found.' });
      } else if (order.buyerId !== currentUserId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Only the buyer of this order can confirm delivery.',
        });
      }

      const check = validateBuyerDeliveryConfirmation(order.status);
      if (!check.allowed) {
        return res.status(400).json({ success: false, error: check.error });
      }

      if (!order.escrowReleased) {
        const buyerWallet = getOrCreatePreviewWallet(order.buyerId);
        const sellerWallet = getOrCreatePreviewWallet(order.sellerId);
        const feeSplit = calculatePlatformFeeSplit(order.totalAmountKobo);
        const commissionKobo = order.platformFeeKobo > 0 ? order.platformFeeKobo : feeSplit.platformFeeKobo;
        const payoutKobo =
          order.sellerPayoutKobo > 0 && order.platformFeeKobo > 0
            ? order.sellerPayoutKobo
            : order.totalAmountKobo - commissionKobo;

        buyerWallet.escrowBalanceKobo = Math.max(0, buyerWallet.escrowBalanceKobo - order.totalAmountKobo);
        sellerWallet.balanceKobo += payoutKobo;
        creditPreviewPlatformCommission(commissionKobo, order.buyerId, order.orderNumber, order.id);
        order.escrowReleased = true;
      }

      order.status = 'completed';
      order.updatedAt = new Date();
      return res.json({ success: true, order });
    }

    const supaAccount = await ensureSuperAdminAccount();

    const completedOrder = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);

      if (!order) {
        throw new HttpBusinessError(404, 'Order not found.');
      } else if (order.buyerId !== currentUserId) {
        throw new HttpBusinessError(403, 'Forbidden: Only the buyer of this order can confirm delivery.');
      }

      const check = validateBuyerDeliveryConfirmation(order.status);
      if (!check.allowed) {
        throw new HttpBusinessError(400, check.error || 'Order is not ready for delivery confirmation.');
      }

      if (!order.escrowReleased) {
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
          throw new HttpBusinessError(500, 'Wallet records unavailable for escrow settlement.');
        }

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
          reference: `REL-${order.orderNumber}`,
          status: 'success',
          provider: 'internal',
          description: `Escrow payout (95%) for delivered order #${order.orderNumber}`,
          metadata: { orderId: order.id, platformFeeKobo: commissionKobo },
        });

        await tx.insert(notifications).values({
          userId: order.sellerId,
          kind: 'wallet',
          title: 'Escrow Funds Released',
          message: `₦${koboToNaira(payoutKobo).toLocaleString('en-NG')} from Order #${order.orderNumber} has been credited to your wallet (after 5% platform fee).`,
          referenceId: order.orderNumber,
        });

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

            const commRef = `COM-ORD-${order.orderNumber}`;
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
                description: `5% platform commission from Order #${order.orderNumber}`,
                metadata: { orderId: order.id, sellerId: order.sellerId, buyerId: order.buyerId },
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
                description: `5% commission on Order #${order.orderNumber}`,
                metadata: { orderId: order.id, totalAmountKobo: order.totalAmountKobo },
              })
              .onConflictDoNothing({ target: platformRevenue.reference });
          }
        }
      }

      const [saved] = await tx
        .update(orders)
        .set({
          status: 'completed',
          escrowReleased: true,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, order.id))
        .returning();

      return saved;
    });

    return res.json({ success: true, order: completedOrder });
  } catch (err) {
    if (err instanceof HttpBusinessError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('Confirm delivery error:', err);
    return res.status(500).json({ success: false, error: 'Failed to confirm order delivery.' });
  }
}

/**
 * PATCH /api/orders/:id/update-status
 * Seller-only forward fulfillment transitions:
 * paid -> preparing -> shipped / ready_for_pickup -> delivered_by_vendor
 * Strictly rejects any seller attempt to mark an order `completed`.
 */
export async function updateSellerOrderStatus(req: AuthRequest, res: Response) {
  try {
    const currentUserId = req.authUser!.id;
    const orderId = Number(req.params.id);
    const nextStatusRaw = String(req.body?.status || '').trim();

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid order ID.' });
    }

    if (!isDatabaseConfigured) {
      const order = getPreviewOrderById(orderId);
      if (!order) {
        return res.status(404).json({ success: false, error: 'Order not found.' });
      } else if (order.sellerId !== currentUserId) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Only the vendor who owns this listing can update order status.',
        });
      }

      const check = validateSellerForwardStatusTransition(order.status, nextStatusRaw);
      if (!check.allowed || !check.status) {
        return res.status(check.forbidden ? 403 : 400).json({ success: false, error: check.error });
      }

      order.status = check.status;
      order.updatedAt = new Date();
      return res.json({ success: true, order });
    }

    const updatedOrder = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);

      if (!order) {
        throw new HttpBusinessError(404, 'Order not found.');
      } else if (order.sellerId !== currentUserId) {
        throw new HttpBusinessError(
          403,
          'Forbidden: Only the vendor who owns this listing can update order status.'
        );
      }

      const check = validateSellerForwardStatusTransition(order.status, nextStatusRaw);
      if (!check.allowed || !check.status) {
        throw new HttpBusinessError(
          check.forbidden ? 403 : 400,
          check.error || 'Invalid forward order transition.'
        );
      }

      const [saved] = await tx
        .update(orders)
        .set({
          status: check.status,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, order.id))
        .returning();

      await tx.insert(notifications).values({
        userId: order.buyerId,
        kind: 'order',
        title: `Order #${order.orderNumber} Update`,
        message: `Vendor updated order #${order.orderNumber} to "${check.status.replace(/_/g, ' ')}".`,
        referenceId: order.orderNumber,
      });

      return saved;
    });

    return res.json({ success: true, order: updatedOrder });
  } catch (err) {
    if (err instanceof HttpBusinessError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('Update seller order status error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update order status.' });
  }
}

/**
 * POST /api/orders/:id/dispute
 * Allows the buyer OR seller of an active order to flag it as `disputed`,
 * freezing escrow payout and routing it into School Admin Dispute Resolution.
 */
export async function submitOrderDispute(req: AuthRequest, res: Response) {
  try {
    const actor = req.authUser!;
    const orderId = Number(req.params.id);
    if (!Number.isInteger(orderId) || orderId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid order ID.' });
    }

    const validation = validateDisputePayload(req.body);
    if (!validation.valid || !validation.data) {
      return res.status(400).json({ success: false, error: validation.error });
    }

    if (!isDatabaseConfigured) {
      const order = getPreviewOrderById(orderId);
      if (!order) {
        return res.status(404).json({ success: false, error: 'Order not found.' });
      } else if (order.buyerId !== actor.id && order.sellerId !== actor.id) {
        return res.status(403).json({
          success: false,
          error: 'Only the buyer or seller of this order can open a dispute.',
        });
      } else if (order.status === 'refunded' || order.status === 'completed') {
        return res.status(400).json({
          success: false,
          error: `Order is already ${order.status} and cannot be disputed.`,
        });
      } else if (getPreviewDisputeByOrderId(order.id)) {
        return res.status(409).json({
          success: false,
          error: 'A dispute has already been filed for this order.',
        });
      }

      const dispute = createPreviewDispute({
        orderId: order.id,
        buyerId: order.buyerId,
        sellerId: order.sellerId,
        reason: validation.data.reason,
        description: validation.data.description,
        evidenceUrls: validation.data.evidenceUrls,
        status: 'open',
        resolvedById: null,
        resolutionNote: null,
      });
      order.status = 'disputed';
      order.updatedAt = new Date();
      return res.status(201).json({ success: true, dispute, order });
    }

    const outcome = await db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update')
        .limit(1);

      if (!order) {
        throw new HttpBusinessError(404, 'Order not found.');
      } else if (order.buyerId !== actor.id && order.sellerId !== actor.id) {
        throw new HttpBusinessError(403, 'Only the buyer or seller of this order can issue a dispute.');
      } else if (order.status === 'refunded' || order.status === 'completed') {
        throw new HttpBusinessError(400, `Order is already ${order.status} and cannot be disputed.`);
      }

      const [existingDispute] = await tx
        .select()
        .from(orderDisputes)
        .where(eq(orderDisputes.orderId, order.id))
        .limit(1);

      if (existingDispute) {
        throw new HttpBusinessError(409, 'A dispute has already been filed for this order.');
      }

      const [dispute] = await tx
        .insert(orderDisputes)
        .values({
          orderId: order.id,
          buyerId: order.buyerId,
          sellerId: order.sellerId,
          reason: validation.data!.reason,
          description: validation.data!.description,
          evidenceUrls: validation.data!.evidenceUrls,
          status: 'open',
        })
        .returning();

      const [updatedOrder] = await tx
        .update(orders)
        .set({ status: 'disputed', updatedAt: new Date() })
        .where(eq(orders.id, order.id))
        .returning();

      const counterpartyId = actor.id === order.buyerId ? order.sellerId : order.buyerId;
      const partyLabel = actor.id === order.buyerId ? 'Buyer' : 'Seller';

      await tx.insert(notifications).values({
        userId: counterpartyId,
        kind: 'dispute',
        title: `Dispute Opened on Order #${order.orderNumber}`,
        message: `${partyLabel} (${actor.fullName}) opened a dispute: ${validation.data!.reason}. Escrow payout is frozen pending Church Admin review.`,
        referenceId: order.orderNumber,
      });

      const admins = await tx
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.role, ['school_admin', 'admin', 'super_admin']));

      if (admins.length > 0) {
        await tx.insert(notifications).values(
          admins.map((a) => ({
            userId: a.id,
            kind: 'dispute' as const,
            title: `New Transaction Dispute #${order.orderNumber}`,
            message: `${partyLabel} ${actor.fullName} flagged a dispute (${validation.data!.evidenceUrls.length} evidence file(s)): ${validation.data!.reason}`,
            referenceId: order.orderNumber,
          }))
        );
      }

      return { dispute, order: updatedOrder };
    });

    return res.status(201).json({ success: true, ...outcome });
  } catch (err) {
    if (err instanceof HttpBusinessError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    console.error('Submit dispute error:', err);
    return res.status(500).json({ success: false, error: 'Failed to file dispute.' });
  }
}

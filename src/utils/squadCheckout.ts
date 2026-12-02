import { PaymentStatus, StudentOrder } from '../types';

export type CheckoutPaymentMethod = 'squad' | 'wallet';

export function resolvePreferredCheckoutMethod(params: {
  isSupabaseItem: boolean;
  walletBalanceNaira: number;
  totalAmountNaira: number;
  hasSupabaseSession: boolean;
}): CheckoutPaymentMethod {
  const { isSupabaseItem, walletBalanceNaira, totalAmountNaira, hasSupabaseSession } = params;
  if (isSupabaseItem && hasSupabaseSession && walletBalanceNaira >= totalAmountNaira) {
    return 'wallet';
  }
  return 'squad';
}

export function canPayWithCampusWallet(params: {
  isSupabaseItem: boolean;
  walletBalanceNaira: number;
  totalAmountNaira: number;
  hasSupabaseSession: boolean;
}): boolean {
  return (
    params.isSupabaseItem &&
    params.hasSupabaseSession &&
    params.walletBalanceNaira >= params.totalAmountNaira
  );
}

export function applySquadVerificationToOrders(
  orders: StudentOrder[],
  transactionRef: string,
  paymentStatus: PaymentStatus,
  verified: boolean
): { orders: StudentOrder[]; matchedOrder: StudentOrder | null } {
  let matchedOrder: StudentOrder | null = null;
  const cleanRef = transactionRef.trim();

  const updatedOrders = orders.map((order) => {
    if (order.paymentReference !== cleanRef) {
      return order;
    }
    const nextOrder: StudentOrder = {
      ...order,
      paymentStatus,
      statusNote: verified
        ? `Paid & verified via Squad (${cleanRef}). Seller has been notified.`
        : paymentStatus === 'Payment Failed'
        ? `Squad payment failed (${cleanRef}). Please retry payment on Squad.`
        : order.statusNote,
      updatedAt: new Date().toISOString(),
    };
    matchedOrder = nextOrder;
    return nextOrder;
  });

  return { orders: updatedOrders, matchedOrder };
}

import React, { useState, useEffect } from 'react';
import {
  X,
  MapPin,
  ShoppingBag,
  CalendarCheck,
  Flame,
  AlertCircle,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  CheckCircle2,
  Wallet,
  Calendar,
  Clock,
  CreditCard,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { FlashDrop, Listing, PaymentStatus, StudentProfile } from '../types';
import {
  formatNaira,
  calculateDiscountPercent,
  validateDetailedLocation,
  getLevelDisplayLabel,
} from '../utils/marketplace';
import { isUuid, createIdempotencyKey, supabase } from '../lib/supabase';
import {
  CheckoutPaymentMethod,
  canPayWithCampusWallet,
  resolvePreferredCheckoutMethod,
} from '../utils/squadCheckout';
import { OptimizedImage } from './OptimizedImage';

export type CheckoutTarget =
  | { kind: 'listing'; listing: Listing; quantity?: number }
  | { kind: 'flashDrop'; drop: FlashDrop };

export interface EscrowCheckoutConfirmation {
  orderId: string;
  orderNumber: string;
  totalAmountNaira: number;
  deliveryLocation: string;
  isSkill: boolean;
  bookingDate?: string;
  timeSlot?: string;
  paymentMethod: CheckoutPaymentMethod;
  paymentStatus: PaymentStatus;
  checkoutUrl?: string;
  transactionRef?: string;
}

interface OrderCheckoutModalProps {
  target: CheckoutTarget | null;
  profile: StudentProfile;
  onClose: () => void;
  onConfirmOrder: (payload: {
    target: CheckoutTarget;
    quantity: number;
    deliveryLocation: string;
    orderNote: string;
    bookingDate?: string;
    timeSlot?: string;
    idempotencyKey: string;
    paymentMethod: CheckoutPaymentMethod;
  }) => Promise<EscrowCheckoutConfirmation>;
  onVerifySquadPayment?: (transactionRef: string) => Promise<{
    verified: boolean;
    paymentStatus: PaymentStatus;
    transactionStatus: string;
    message?: string;
  }>;
  onOpenOrdersTab: () => void;
  onOpenWallet?: () => void;
}

const SKILL_TIME_SLOTS = [
  '09:00 AM - 11:00 AM',
  '11:00 AM - 01:00 PM',
  '01:00 PM - 03:00 PM',
  '03:00 PM - 05:00 PM',
  '05:00 PM - 07:00 PM',
];

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const OrderCheckoutModal: React.FC<OrderCheckoutModalProps> = ({
  target,
  profile,
  onClose,
  onConfirmOrder,
  onVerifySquadPayment,
  onOpenOrdersTab,
  onOpenWallet,
}) => {
  const [quantity, setQuantity] = useState(1);
  const [deliveryLocation, setDeliveryLocation] = useState('');
  const [orderNote, setOrderNote] = useState('');
  const [bookingDate, setBookingDate] = useState(getTodayIsoDate());
  const [timeSlot, setTimeSlot] = useState(SKILL_TIME_SLOTS[1]);
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMethod>('squad');
  const [hasSupabaseSession, setHasSupabaseSession] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifyingSquad, setIsVerifyingSquad] = useState(false);
  const [confirmation, setConfirmation] = useState<EscrowCheckoutConfirmation | null>(null);
  const idempotencyKeyRef = React.useRef<string>(createIdempotencyKey());

  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) {
          setHasSupabaseSession(Boolean(data.session?.user?.id));
        }
      })
      .catch(() => {
        if (active) setHasSupabaseSession(false);
      });
    return () => {
      active = false;
    };
  }, [target]);

  useEffect(() => {
    if (target) {
      idempotencyKeyRef.current = createIdempotencyKey();
      const nextQty =
        target.kind === 'listing' && target.quantity && target.quantity > 0
          ? target.quantity
          : 1;
      setQuantity(nextQty);
      setDeliveryLocation(
        profile.roomNumber
          ? `${profile.hostelZone}, ${profile.roomNumber}`
          : ''
      );
      setOrderNote('');
      setBookingDate(getTodayIsoDate());
      setTimeSlot(SKILL_TIME_SLOTS[1]);
      setError(null);
      setVerifyNotice(null);
      setConfirmation(null);
      setIsSubmitting(false);
      setIsVerifyingSquad(false);

      const itemId = target.kind === 'flashDrop' ? target.drop.id : target.listing.id;
      const unitPrice = target.kind === 'flashDrop' ? target.drop.price : target.listing.price;
      setPaymentMethod(
        resolvePreferredCheckoutMethod({
          isSupabaseItem: isUuid(itemId),
          walletBalanceNaira: Number(profile.walletBalance ?? 0),
          totalAmountNaira: unitPrice * nextQty,
          hasSupabaseSession,
        })
      );
    }
  }, [target, profile.hostelZone, profile.roomNumber, profile.walletBalance, hasSupabaseSession]);

  if (!target) return null;

  const isFlashDrop = target.kind === 'flashDrop';
  const isSkill = target.kind === 'listing' && target.listing.listingType === 'skill';

  const itemId = isFlashDrop ? target.drop.id : target.listing.id;
  const isSupabaseItem = isUuid(itemId);
  const title = isFlashDrop ? target.drop.title : target.listing.title;
  const imageUrl = isFlashDrop ? target.drop.imageUrl : target.listing.imageUrl;
  const unitPrice = isFlashDrop ? target.drop.price : target.listing.price;
  const originalPrice = isFlashDrop ? target.drop.originalPrice : undefined;
  const sellerName = isFlashDrop ? target.drop.sellerName : target.listing.sellerName;
  const sellerLocation = isFlashDrop ? target.drop.location : target.listing.locationDetails;
  const discount =
    originalPrice && originalPrice > unitPrice
      ? calculateDiscountPercent(originalPrice, unitPrice)
      : 0;

  const effectiveQty = isSkill ? 1 : quantity;
  const totalAmount = unitPrice * effectiveQty;
  const walletBalance = Number(profile.walletBalance ?? 0);
  const walletOptionAvailable = canPayWithCampusWallet({
    isSupabaseItem,
    walletBalanceNaira: walletBalance,
    totalAmountNaira: totalAmount,
    hasSupabaseSession,
  });

  const effectivePaymentMethod: CheckoutPaymentMethod =
    paymentMethod === 'wallet' && walletOptionAvailable ? 'wallet' : 'squad';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const locCheck = validateDetailedLocation(deliveryLocation);
    if (!locCheck.valid) {
      setError(locCheck.message || 'Please explain your location clearly.');
      return;
    }

    if (isSkill) {
      if (!bookingDate || bookingDate < getTodayIsoDate()) {
        setError('Please pick today or a future booking date.');
        return;
      }
      if (!timeSlot.trim()) {
        setError('Please select a time slot for your skill booking.');
        return;
      }
    }

    setError(null);
    setVerifyNotice(null);
    setIsSubmitting(true);
    try {
      await onConfirmOrder({
        target,
        quantity: effectiveQty,
        deliveryLocation: deliveryLocation.trim(),
        orderNote: orderNote.trim(),
        bookingDate: isSkill ? bookingDate : undefined,
        timeSlot: isSkill ? timeSlot.trim() : undefined,
        idempotencyKey: idempotencyKeyRef.current,
        paymentMethod: effectivePaymentMethod,
      });
      onClose();
      onOpenOrdersTab();
    } catch (err: any) {
      setError(
        err?.message || 'Could not initialize Squad payment right now. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerifyPaymentClick = async () => {
    if (!confirmation?.transactionRef || !onVerifySquadPayment) return;
    setIsVerifyingSquad(true);
    setVerifyNotice(null);
    setError(null);
    try {
      const verifyRes = await onVerifySquadPayment(confirmation.transactionRef);
      setConfirmation((prev) =>
        prev
          ? {
              ...prev,
              paymentStatus: verifyRes.paymentStatus,
            }
          : null
      );
      if (verifyRes.verified) {
        setVerifyNotice(
          `Squad verified payment (${confirmation.transactionRef}). Seller has been notified!`
        );
      } else {
        setVerifyNotice(
          verifyRes.message ||
            `Squad transaction status is currently "${verifyRes.transactionStatus}". Complete payment via "Pay Now on Squad" first, then tap Verify again.`
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to verify payment with Squad yet.');
    } finally {
      setIsVerifyingSquad(false);
    }
  };

  const isPaid = confirmation?.paymentStatus === 'Paid via Squad';

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isSkill ? 'Book Service with Squad' : 'Checkout with Squad'}
    >
      <div className="relative bg-white dark:bg-[#0B1340] rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-100 dark:border-[#1E2E7A] max-h-[92vh] flex flex-col">
        {/* Header */}
        <div
          className={`text-white px-5 py-4 flex items-center justify-between flex-shrink-0 border-b-2 ${
            confirmation && isPaid
              ? 'bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-[#4CC417]'
              : isFlashDrop
              ? 'bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-[#4CC417]'
              : 'bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-[#4CC417]'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              {confirmation ? (
                isPaid ? (
                  <CheckCircle2 className="w-5 h-5 text-white" />
                ) : (
                  <CreditCard className="w-5 h-5 text-white" />
                )
              ) : isFlashDrop ? (
                <Flame className="w-5 h-5 text-white fill-white" />
              ) : isSkill ? (
                <CalendarCheck className="w-5 h-5 text-white" />
              ) : (
                <ShoppingBag className="w-5 h-5 text-white" />
              )}
            </div>
            <div>
              <h2 className="font-heading font-extrabold text-base sm:text-lg text-white">
                {confirmation
                  ? isPaid
                    ? isSkill
                      ? 'Service Slot Paid & Confirmed'
                      : 'Payment Verified via Squad'
                    : 'Complete Payment on Squad'
                  : isFlashDrop
                  ? 'Claim Flash Drop via Squad'
                  : isSkill
                  ? 'Book Service Slot via Squad'
                  : 'Checkout via Squad'}
              </h2>
              <p className="text-xs text-white/85">
                {confirmation
                  ? isPaid
                    ? 'Verified with Squad • Order sent to seller'
                    : 'Pay securely on Squad (Card, Bank Transfer or USSD), then verify below'
                  : 'Secured by Squad GTCO Payment Gateway'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/20 text-white transition cursor-pointer"
            aria-label="Close checkout"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {confirmation ? (
          /* Step 2: Squad Checkout Link + Live Verification OR Verified Escrow Confirmation */
          <div className="overflow-y-auto p-5 space-y-4 flex-1">
            <div
              className={`p-4 rounded-2xl border space-y-2.5 ${
                isPaid
                  ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 border-[#B9EAA5] dark:border-[#2A7D0E]/60'
                  : 'bg-[#EEF2FB] dark:bg-[#14205C] border-[#C6D2EC] dark:border-[#24368A]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-extrabold uppercase tracking-wider ${
                    isPaid ? 'text-[#2A7D0E] dark:text-[#6BE33A]' : 'text-[#0B1340] dark:text-[#6BE33A]'
                  }`}
                >
                  #{confirmation.orderNumber}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    isPaid
                      ? 'bg-[#4CC417] text-[#0B1340]'
                      : 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340]'
                  }`}
                >
                  {isPaid ? (
                    <ShieldCheck className="w-3.5 h-3.5" />
                  ) : (
                    <CreditCard className="w-3.5 h-3.5" />
                  )}
                  <span>{confirmation.paymentStatus}</span>
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 truncate">{title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                    Vendor: {sellerName} • {confirmation.isSkill ? '1 Session' : `Qty: ${effectiveQty}`}
                  </p>
                </div>
                <span
                  className={`font-heading font-black text-xl flex-shrink-0 tabular-nums ${
                    isPaid ? 'text-[#2A7D0E] dark:text-[#6BE33A]' : 'text-[#0B1340] dark:text-[#6BE33A]'
                  }`}
                >
                  {formatNaira(confirmation.totalAmountNaira)}
                </span>
              </div>

              {confirmation.transactionRef && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300 break-all">
                  <strong>Squad Ref:</strong> {confirmation.transactionRef}
                </div>
              )}

              {confirmation.isSkill && confirmation.bookingDate && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-200 font-semibold">
                  Scheduled: {confirmation.bookingDate} • {confirmation.timeSlot}
                </div>
              )}

              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300">
                <strong>Delivery / Meetup:</strong> {confirmation.deliveryLocation}
              </div>
            </div>

            {error && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {verifyNotice && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
                  isPaid
                    ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-[#2A7D0E] dark:text-[#6BE33A]'
                    : 'bg-[#EEF2FB] dark:bg-[#14205C] border-[#C6D2EC] dark:border-[#24368A] text-[#0B1340] dark:text-slate-100'
                }`}
              >
                {isPaid ? (
                  <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5 text-[#2A7D0E] dark:text-[#6BE33A]" />
                ) : (
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-[#0B1340] dark:text-[#6BE33A]" />
                )}
                <span>{verifyNotice}</span>
              </div>
            )}

            {!isPaid && confirmation.checkoutUrl && (
              <div className="space-y-2.5">
                <a
                  href={confirmation.checkoutUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full py-3.5 px-5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-sm shadow-md transition flex items-center justify-center gap-2"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>Pay Now on Squad ({formatNaira(confirmation.totalAmountNaira)})</span>
                  <ExternalLink className="w-4 h-4" />
                </a>

                {confirmation.transactionRef && onVerifySquadPayment && (
                  <button
                    type="button"
                    disabled={isVerifyingSquad}
                    onClick={handleVerifyPaymentClick}
                    className="w-full py-3 px-5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#DDE6F7] dark:hover:bg-[#1D2B6F] border border-[#C6D2EC] dark:border-[#24368A] disabled:opacity-60 text-[#0B1340] dark:text-white font-bold text-xs sm:text-sm shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${isVerifyingSquad ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {isVerifyingSquad
                        ? 'Checking Squad Transaction...'
                        : "I've Paid — Verify with Squad"}
                    </span>
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenOrdersTab();
              }}
              className="w-full py-3 px-5 rounded-xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] font-extrabold text-sm shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Track Order in My Orders</span>
            </button>
          </div>
        ) : (
          /* Step 1: Checkout Form with Real Squad Payment Selection */
          <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4 flex-1">
            {/* Item Preview Card */}
            <div className="p-3 rounded-2xl bg-[#EEF2FB]/70 dark:bg-[#080E30] border border-[#C6D2EC] dark:border-[#1E2E7A] flex items-center gap-3">
              <OptimizedImage
                src={imageUrl}
                alt={title}
                cloudinaryWidth={320}
                wrapperClassName="relative w-16 h-16 rounded-xl overflow-hidden flex-shrink-0 border border-slate-200 dark:border-[#24368A] bg-slate-100 dark:bg-[#14205C]"
                className="w-full h-full object-cover"
              />
              <div className="min-w-0 flex-1">
                <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                  {title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  Seller: <strong className="text-slate-800 dark:text-slate-200">{sellerName}</strong> • {sellerLocation}
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <span className="font-heading font-black text-base text-[#0B1340] dark:text-[#6BE33A]">
                    {formatNaira(unitPrice)}
                  </span>
                  {originalPrice && originalPrice > unitPrice && (
                    <>
                      <span className="text-xs text-slate-400 line-through font-semibold">
                        {formatNaira(originalPrice)}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-[#DC2626] dark:text-red-300 text-[10px] font-extrabold">
                        -{discount}%
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Payment Gateway Selection */}
            <div className="space-y-2">
              <span className="block text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                Payment Method
              </span>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('squad')}
                  className={`p-3 rounded-2xl border text-left transition flex items-center justify-between gap-3 cursor-pointer ${
                    effectivePaymentMethod === 'squad'
                      ? 'bg-[#EEF2FB] dark:bg-[#14205C] border-[#0B1340] dark:border-[#4CC417] ring-1 ring-[#0B1340] dark:ring-[#4CC417]'
                      : 'bg-white dark:bg-[#080E30] border-slate-200 dark:border-[#1E2E7A] hover:border-[#0B1340]/40 dark:hover:border-[#4CC417]/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] flex items-center justify-center flex-shrink-0">
                      <CreditCard className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <span className="block text-xs font-extrabold text-slate-900 dark:text-slate-100">
                        Squad Checkout (Card / Transfer / USSD)
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Initiates a live Squad payment session for {formatNaira(totalAmount)}
                      </span>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-[#2A7D0E] dark:text-[#6BE33A] text-[10px] font-bold flex-shrink-0">
                    Active
                  </span>
                </button>

                {isSupabaseItem && (
                  <div
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${
                      effectivePaymentMethod === 'wallet'
                        ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 border-[#4CC417] ring-1 ring-[#4CC417]'
                        : 'bg-[#EEF2FB]/50 dark:bg-[#080E30] border-slate-200 dark:border-[#1E2E7A]'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={!walletOptionAvailable}
                      onClick={() => walletOptionAvailable && setPaymentMethod('wallet')}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <div className="w-9 h-9 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-[#2A7D0E] dark:text-[#6BE33A] flex items-center justify-center flex-shrink-0">
                        <Wallet className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-xs font-extrabold text-slate-900 dark:text-slate-100">
                          Spring Market Wallet Escrow ({formatNaira(walletBalance)})
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {walletOptionAvailable
                            ? 'Pay directly from funded Spring Market Wallet balance'
                            : 'Wallet balance too low — use Squad above or fund wallet'}
                        </span>
                      </div>
                    </button>
                    {onOpenWallet && !walletOptionAvailable && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenWallet();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-[11px] font-extrabold flex-shrink-0 cursor-pointer"
                      >
                        Top Up
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Skill Date & Time Slot OR Product Quantity */}
            {isSkill ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[#EEF2FB]/60 dark:bg-[#080E30] border border-[#C6D2EC] dark:border-[#1E2E7A]">
                <div>
                  <label
                    htmlFor="skill-booking-date"
                    className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1 flex items-center gap-1"
                  >
                    <Calendar className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A]" />
                    <span>Booking Date *</span>
                  </label>
                  <input
                    id="skill-booking-date"
                    type="date"
                    required
                    min={getTodayIsoDate()}
                    value={bookingDate}
                    onChange={(e) => setBookingDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl font-semibold focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="skill-time-slot"
                    className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1 flex items-center gap-1"
                  >
                    <Clock className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A]" />
                    <span>Time Slot *</span>
                  </label>
                  <select
                    id="skill-time-slot"
                    value={timeSlot}
                    onChange={(e) => setTimeSlot(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl font-semibold focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
                  >
                    {SKILL_TIME_SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between p-3 rounded-2xl bg-[#EEF2FB]/60 dark:bg-[#080E30] border border-[#C6D2EC] dark:border-[#1E2E7A]">
                <div>
                  <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">Quantity</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Total Due: <strong className="text-[#0B1340] dark:text-white">{formatNaira(totalAmount)}</strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="w-8 h-8 rounded-lg bg-white dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1D2B6F] cursor-pointer"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-7 text-center font-extrabold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(10, q + 1))}
                    className="w-8 h-8 rounded-lg bg-white dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1D2B6F] cursor-pointer"
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Mandatory Well-Explained Location */}
            <div>
              <label
                htmlFor="checkout-location"
                className="block text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider mb-1 flex items-center gap-1.5"
              >
                <MapPin className="w-3.5 h-3.5 text-[#DC2626]" />
                <span>Well-Explained Delivery / Meetup Location *</span>
              </label>
              <textarea
                id="checkout-location"
                rows={3}
                value={deliveryLocation}
                onChange={(e) => setDeliveryLocation(e.target.value)}
                placeholder="Explain clearly where the seller should meet or deliver to you (e.g., Wordspring Sanctuary Reception Desk or Home Cell Estate Gate)"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Include pickup desk, street/estate, house number, and nearest landmark. Sent directly to{' '}
                <strong>{sellerName}</strong>.
              </p>
            </div>

            {/* Optional Note */}
            <div>
              <label
                htmlFor="checkout-note"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1"
              >
                {isSkill ? 'Service / Session Note (Optional)' : 'Extra Note for Seller (Optional)'}
              </label>
              <input
                id="checkout-note"
                type="text"
                value={orderNote}
                onChange={(e) => setOrderNote(e.target.value)}
                placeholder={
                  isSkill
                    ? 'e.g. Medium knotless braids, meet after Sunday service'
                    : 'e.g. Please pack warmly for after service pickup'
                }
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
              />
            </div>

            {/* Buyer Summary */}
            <div className="p-3 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] text-[11px] text-[#0B1340] dark:text-slate-200 space-y-0.5">
              <div>
                <strong>Ordering as:</strong> {profile.name} ({profile.gender} • {getLevelDisplayLabel(profile.level)}{' '}
                {profile.department})
              </div>
              <div>
                <strong>Member ID:</strong> {profile.matricNumber} • <strong>Email:</strong>{' '}
                {profile.email}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 px-5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>
                    {effectivePaymentMethod === 'wallet'
                      ? 'Locking Funds in Escrow...'
                      : 'Connecting to Squad Gateway...'}
                  </span>
                </>
              ) : (
                <>
                  {effectivePaymentMethod === 'wallet' ? (
                    <ShieldCheck className="w-4 h-4" />
                  ) : (
                    <CreditCard className="w-4 h-4" />
                  )}
                  <span>
                    {effectivePaymentMethod === 'wallet'
                      ? `Pay via Wallet Escrow (${formatNaira(totalAmount)})`
                      : isFlashDrop
                      ? `Claim & Pay via Squad (${formatNaira(totalAmount)})`
                      : isSkill
                      ? `Book & Pay via Squad (${formatNaira(totalAmount)})`
                      : `Proceed to Squad Payment (${formatNaira(totalAmount)})`}
                  </span>
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Package,
  MapPin,
  Phone,
  Truck,
  ArrowRight,
  Store,
  ShoppingBag,
  CheckCircle2,
  User,
  ShieldCheck,
  AlertTriangle,
  Upload,
  X,
  Trash2,
  MessageSquare,
  Send,
  Clock,
} from 'lucide-react';
import { StudentOrder, OrderStatus, DisputeEvidenceItem } from '../types';
import {
  formatNaira,
  getOrderStatusStep,
  getNextOrderStatus,
  canShowBuyerOrderActions,
  getOrderEscrowCountdown,
  shouldAutoReleaseOrder,
} from '../utils/marketplace';
import { getNextVendorRpcStatus } from '../utils/supabaseMappers';
import { uploadCampusMediaFile } from '../utils/mediaUpload';
import { isTrustedMediaHttpsUrl } from '../lib/supabase';
import {
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryVideoUrl,
} from '../utils/cloudinaryMedia';
import { OptimizedImage } from './OptimizedImage';

export interface SubmitDisputePayload {
  orderId: string;
  dbOrderId?: number;
  dbOrderUuid?: string;
  reason: string;
  description: string;
  evidenceUrls: DisputeEvidenceItem[];
}

interface OrdersViewProps {
  myPurchases: StudentOrder[];
  incomingStoreOrders: StudentOrder[];
  onBackToMarket: () => void;
  onUpdateOrderStatus: (orderId: string, newStatus: OrderStatus, note?: string) => Promise<void> | void;
  onConfirmDelivery?: (order: StudentOrder) => Promise<void>;
  onSubmitDispute?: (payload: SubmitDisputePayload) => Promise<void>;
  onAutoReleaseOrder?: (order: StudentOrder) => Promise<void> | void;
  confirmingOrderId?: string | null;
}

const STEPS: OrderStatus[] = [
  'Order Placed',
  'Confirm and Preparing',
  'Delivered',
];

const DISPUTE_REASONS = [
  'Item not delivered / Vendor delayed',
  'Wrong or damaged item delivered',
  'Skill service not rendered as agreed',
  'Vendor unreachable at meetup spot',
];

export const OrdersView: React.FC<OrdersViewProps> = ({
  myPurchases,
  incomingStoreOrders,
  onBackToMarket,
  onUpdateOrderStatus,
  onConfirmDelivery,
  onSubmitDispute,
  onAutoReleaseOrder,
  confirmingOrderId,
}) => {
  const [subTab, setSubTab] = useState<'purchases' | 'incoming'>('purchases');
  const [customNotes, setCustomNotes] = useState<Record<string, string>>({});
  const [processingOrderId, setProcessingOrderId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const autoReleaseTriggeredRef = useRef<Set<string>>(new Set());

  const hasActiveCountdown =
    myPurchases.some((o) => getOrderEscrowCountdown(o, nowMs).isActive) ||
    incomingStoreOrders.some((o) => getOrderEscrowCountdown(o, nowMs).isActive);

  useEffect(() => {
    if (!hasActiveCountdown) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasActiveCountdown]);

  useEffect(() => {
    if (!onAutoReleaseOrder) return;
    const allOrders = [...myPurchases, ...incomingStoreOrders];
    for (const order of allOrders) {
      if (
        shouldAutoReleaseOrder(order, nowMs) &&
        !autoReleaseTriggeredRef.current.has(order.id)
      ) {
        autoReleaseTriggeredRef.current.add(order.id);
        void onAutoReleaseOrder(order);
      }
    }
  }, [myPurchases, incomingStoreOrders, nowMs, onAutoReleaseOrder]);

  // Dispute modal state
  const [disputeTarget, setDisputeTarget] = useState<StudentOrder | null>(null);
  const [disputeReason, setDisputeReason] = useState(DISPUTE_REASONS[0]);
  const [disputeDescription, setDisputeDescription] = useState('');
  const [evidenceItems, setEvidenceItems] = useState<DisputeEvidenceItem[]>([]);
  const [manualEvidenceUrl, setManualEvidenceUrl] = useState('');
  const [manualEvidenceType, setManualEvidenceType] = useState<'image' | 'video'>('image');
  const [isUploadingEvidence, setIsUploadingEvidence] = useState(false);
  const [isSubmittingDispute, setIsSubmittingDispute] = useState(false);
  const [disputeError, setDisputeError] = useState<string | null>(null);
  const evidenceFileRef = useRef<HTMLInputElement>(null);

  const activeList = subTab === 'purchases' ? myPurchases : incomingStoreOrders;
  const pendingIncomingCount = incomingStoreOrders.filter(
    (o) => o.status !== 'Delivered' && o.status !== 'Refunded' && o.dbStatus !== 'completed'
  ).length;

  const openDisputeModal = (order: StudentOrder) => {
    setDisputeTarget(order);
    setDisputeReason(DISPUTE_REASONS[0]);
    setDisputeDescription('');
    setEvidenceItems([]);
    setManualEvidenceUrl('');
    setDisputeError(null);
  };

  const handleEvidenceFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (evidenceItems.length >= 4) {
      setDisputeError('Maximum 4 evidence images or videos allowed per dispute.');
      return;
    }
    setDisputeError(null);
    setIsUploadingEvidence(true);
    try {
      const uploaded = await uploadCampusMediaFile(file, 'dispute');
      setEvidenceItems((prev) => [
        ...prev,
        { url: uploaded.url, mediaType: uploaded.mediaType, label: file.name },
      ]);
    } catch (err: any) {
      setDisputeError(err?.message || 'Could not upload evidence file.');
    } finally {
      setIsUploadingEvidence(false);
      e.target.value = '';
    }
  };

  const handleAddManualEvidence = () => {
    const trimmed = manualEvidenceUrl.trim();
    if (!isTrustedMediaHttpsUrl(trimmed)) {
      setDisputeError(
        'Please upload evidence from your device or paste a verified Cloudinary / Spring Market Storage HTTPS link.'
      );
      return;
    }
    if (evidenceItems.length >= 4) {
      setDisputeError('Maximum 4 evidence files allowed.');
      return;
    }
    setDisputeError(null);
    setEvidenceItems((prev) => [
      ...prev,
      { url: trimmed, mediaType: manualEvidenceType, label: 'Evidence Link' },
    ]);
    setManualEvidenceUrl('');
  };

  const handleConfirmDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeTarget || !onSubmitDispute) return;
    if (disputeDescription.trim().length < 10) {
      setDisputeError('Please explain what happened in at least 10 characters.');
      return;
    }

    setDisputeError(null);
    setIsSubmittingDispute(true);
    try {
      await onSubmitDispute({
        orderId: disputeTarget.id,
        dbOrderId: disputeTarget.dbOrderId,
        dbOrderUuid: disputeTarget.dbOrderUuid,
        reason: disputeReason,
        description: disputeDescription.trim(),
        evidenceUrls: evidenceItems,
      });
      setDisputeTarget(null);
    } catch (err: any) {
      setDisputeError(err?.message || 'Failed to submit dispute.');
    } finally {
      setIsSubmittingDispute(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 w-full flex-1">
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-200 dark:border-[#1E2E7A]">
        <div>
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A] flex items-center justify-center font-bold">
              <Package className="w-5 h-5" />
            </div>
            <h1 className="font-heading font-extrabold text-xl text-[#0B1340] dark:text-slate-100">
              Spring Market Orders &amp; Fulfillment
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Track items you ordered/booked, file disputes with image/video evidence, or fulfill store orders
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToMarket}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] font-bold text-xs shadow-xs transition self-start sm:self-auto cursor-pointer"
        >
          <span>Browse Spring Market</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Two-Part Orders Switcher */}
      <div
        role="tablist"
        aria-label="Order views"
        className="grid grid-cols-2 gap-2 p-1.5 bg-slate-200/70 dark:bg-[#080E30] rounded-2xl mb-5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'purchases'}
          onClick={() => setSubTab('purchases')}
          className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
            subTab === 'purchases'
              ? 'bg-white dark:bg-[#0B1340] text-[#0B1340] dark:text-[#6BE33A] shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <ShoppingBag className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">My Orders ({myPurchases.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'incoming'}
          onClick={() => setSubTab('incoming')}
          className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition cursor-pointer ${
            subTab === 'incoming'
              ? 'bg-white dark:bg-[#0B1340] text-[#2A7D0E] dark:text-[#6BE33A] shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Store className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">Incoming Store Orders ({incomingStoreOrders.length})</span>
          {pendingIncomingCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-[#DC2626] text-white text-[10px] font-extrabold tabular-nums">
              {pendingIncomingCount}
            </span>
          )}
        </button>
      </div>

      {/* Orders List */}
      {activeList.length === 0 ? (
        <div className="p-8 text-center bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs">
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-[#14205C] text-slate-400 flex items-center justify-center mx-auto mb-3">
            <Package className="w-6 h-6" />
          </div>
          <h3 className="font-bold text-[#0B1340] dark:text-slate-100 text-sm mb-1">
            {subTab === 'purchases'
              ? 'No Orders or Bookings Yet'
              : 'No Incoming Member Orders Yet'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            {subTab === 'purchases'
              ? 'When you order food or book a service, track their status right here!'
              : 'When Wordspring members order products or book services you posted, process them here!'}
          </p>
          <button
            type="button"
            onClick={onBackToMarket}
            className="px-4 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold cursor-pointer transition"
          >
            Explore Listings
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {activeList.map((order) => {
            const currentStep = getOrderStatusStep(order.status);
            const isIncoming = subTab === 'incoming';
            const rpcVendorAction = order.dbOrderUuid
              ? getNextVendorRpcStatus(order.dbStatus)
              : null;
            const nextAction = order.dbOrderUuid
              ? {
                  nextStatus: rpcVendorAction
                    ? rpcVendorAction.nextDbStatus === 'preparing'
                      ? ('Confirm and Preparing' as OrderStatus)
                      : ('Delivered' as OrderStatus)
                    : null,
                  actionLabel: rpcVendorAction?.label || '',
                  defaultNote:
                    rpcVendorAction?.nextDbStatus === 'preparing'
                      ? 'Order confirmed! Preparing your order now.'
                      : rpcVendorAction?.nextDbStatus === 'delivered_by_vendor' ||
                        rpcVendorAction?.nextDbStatus === 'shipped'
                      ? 'Order delivered — please confirm receipt to release escrow.'
                      : order.dbStatus === 'completed'
                      ? 'Delivered & confirmed by buyer — 95% payout released to your wallet.'
                      : order.dbStatus === 'delivered_by_vendor' || order.dbStatus === 'shipped'
                      ? 'Processed to Delivered — waiting for buyer to confirm receipt or open a dispute.'
                      : order.dbStatus === 'disputed'
                      ? 'Order is currently under Church Admin dispute review.'
                      : order.dbStatus === 'refunded'
                      ? 'Order was refunded to buyer.'
                      : 'Escrow status updated.',
                }
              : getNextOrderStatus(order.status);
            const isSkill = order.listingType === 'skill';
            const isDisputed = order.status === 'Disputed' || Boolean(order.dispute);
            const isRefunded = order.status === 'Refunded';
            const showBuyerDeliveryActions = canShowBuyerOrderActions(order, isIncoming);
            const canBuyerDispute = showBuyerDeliveryActions;
            const canConfirmEscrow = showBuyerDeliveryActions;
            const escrowCountdown = getOrderEscrowCountdown(order, nowMs);

            return (
              <div
                key={order.id}
                className={`bg-white dark:bg-[#0B1340] rounded-2xl border p-4 sm:p-5 shadow-2xs hover:shadow-sm transition space-y-4 ${
                  isDisputed ? 'border-red-300 dark:border-red-800' : 'border-slate-200 dark:border-[#1E2E7A]'
                }`}
              >
                {/* Order Top Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-[#1E2E7A]">
                  <div className="flex items-center gap-3 min-w-0">
                    <OptimizedImage
                      src={order.imageUrl}
                      alt={order.listingTitle}
                      cloudinaryWidth={200}
                      wrapperClassName="relative w-12 h-12 rounded-xl overflow-hidden bg-slate-100 flex-shrink-0"
                      className="w-full h-full object-cover"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-extrabold text-[#0B1340] dark:text-[#6BE33A]">
                          #{order.orderNumber}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isSkill
                              ? 'bg-[#0B1340] dark:bg-[#14205C] text-white dark:text-[#6BE33A]'
                              : 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-white'
                          }`}
                        >
                          {isSkill ? 'Booked Service' : 'Ordered Goods'}
                        </span>
                        {isDisputed && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-red-50 dark:bg-red-950/60 text-[#DC2626] dark:text-red-300 border border-red-200 dark:border-red-800">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Disputed</span>
                          </span>
                        )}
                        {order.paymentStatus && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                              order.paymentStatus === 'Paid via Squad'
                                ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A] border border-[#B9EAA5] dark:border-[#2A7D0E]/60'
                                : order.paymentStatus === 'Payment Failed'
                                ? 'bg-red-50 dark:bg-red-950/60 text-[#DC2626] dark:text-red-300 border border-red-200 dark:border-red-800'
                                : 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-slate-200 border border-[#C6D2EC] dark:border-[#24368A]'
                            }`}
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>{order.paymentStatus}</span>
                          </span>
                        )}
                      </div>
                      <h3 className="font-bold text-sm text-[#0B1340] dark:text-slate-100 mt-0.5 truncate">
                        {order.listingTitle}
                      </h3>
                      {isIncoming ? (
                        <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 space-y-0.5">
                          <p className="flex items-center gap-1 flex-wrap">
                            <User className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A]" />
                            <span>
                              Ordered by <strong className="text-slate-800 dark:text-slate-100">{order.buyerName}</strong>
                              {order.buyerGender ? ` (${order.buyerGender})` : ''}
                              {order.buyerDepartment ? ` • ${order.buyerDepartment}` : ''}
                            </span>
                          </p>
                          {(order.buyerRegistrationNumber || order.buyerEmail) && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                              {order.buyerRegistrationNumber ? `ID: ${order.buyerRegistrationNumber}` : ''}
                              {order.buyerRegistrationNumber && order.buyerEmail ? ' • ' : ''}
                              {order.buyerEmail || ''}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Vendor: <strong className="text-slate-700 dark:text-slate-200">{order.sellerName}</strong>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-left sm:text-right flex-shrink-0">
                    <span className="font-heading font-black text-base text-[#0B1340] dark:text-slate-100 tabular-nums">
                      {formatNaira(order.price * order.quantity)}
                    </span>
                    <span className="block text-[11px] text-slate-400 tabular-nums">
                      Qty: {order.quantity}
                    </span>
                  </div>
                </div>

                {/* Visual Step Progress Tracker */}
                <div>
                  <div className="flex items-center justify-between mb-2 flex-wrap gap-1">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A]" />
                      <span>Status:</span>
                      <span
                        className={`font-extrabold normal-case ${
                          isDisputed
                            ? 'text-[#DC2626] dark:text-red-400'
                            : isRefunded
                            ? 'text-[#0B1340] dark:text-slate-300'
                            : 'text-[#2A7D0E] dark:text-[#6BE33A]'
                        }`}
                      >
                        {order.status}
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      Step {currentStep} of 3
                    </span>
                  </div>

                  {/* 3 Step Bars */}
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                    {STEPS.map((stepName, idx) => {
                      const stepIndex = idx + 1;
                      const isComplete = currentStep >= stepIndex;
                      const isCurrent = currentStep === stepIndex;

                      return (
                        <div key={stepName} className="space-y-1">
                          <div
                            className={`h-2 rounded-full transition-all duration-300 ${
                              isDisputed && isCurrent
                                ? 'bg-[#DC2626] ring-2 ring-red-200 dark:ring-red-900'
                                : isComplete
                                ? 'bg-[#4CC417]'
                                : 'bg-slate-200 dark:bg-[#14205C]'
                            } ${isCurrent && !isDisputed ? 'ring-2 ring-[#4CC417]/40 dark:ring-[#4CC417]/50' : ''}`}
                          />
                          <span
                            className={`block text-[10px] sm:text-[11px] leading-tight ${
                              isCurrent
                                ? isDisputed
                                  ? 'font-bold text-[#DC2626] dark:text-red-400'
                                  : 'font-bold text-[#2A7D0E] dark:text-[#6BE33A]'
                                : isComplete
                                ? 'font-medium text-slate-600 dark:text-slate-300'
                                : 'text-slate-400 dark:text-slate-500'
                            }`}
                            title={stepName}
                          >
                            {stepName}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Submitted Dispute Evidence Box */}
                {order.dispute && (
                  <div className="p-3.5 rounded-2xl bg-red-50/70 border border-red-200 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-extrabold text-[#DC2626] flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" />
                        <span>Dispute Filed: {order.dispute.reason}</span>
                      </span>
                      <span className="text-[10px] font-bold uppercase text-red-700">
                        {order.dispute.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-slate-700">{order.dispute.description}</p>
                    {order.dispute.resolutionNote && (
                      <p className="text-[#2A7D0E] dark:text-[#6BE33A] bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 px-2.5 py-1.5 rounded-lg font-semibold">
                        Church Admin Resolution: {order.dispute.resolutionNote}
                      </p>
                    )}
                    {order.dispute.evidenceUrls.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                        {order.dispute.evidenceUrls.map((ev, i) => (
                          <div
                            key={`${order.id}-ev-${i}`}
                            className="rounded-xl overflow-hidden border border-red-200 bg-slate-900"
                          >
                            {ev.mediaType === 'video' ? (
                              <video
                                src={optimizeCloudinaryVideoUrl(ev.url)}
                                poster={getCloudinaryVideoPosterUrl(ev.url)}
                                preload="metadata"
                                controls
                                className="w-full h-24 object-cover bg-black"
                              />
                            ) : (
                              <OptimizedImage
                                src={ev.url}
                                alt={ev.label || 'Dispute evidence'}
                                cloudinaryWidth={480}
                                wrapperClassName="relative w-full h-24 bg-slate-200"
                                className="w-full h-24 object-cover"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {isIncoming ? (
                  /* Seller Fulfillment & Order Processing View (distinct from buyer view) */
                  <div className="bg-[#ECFBE5]/40 dark:bg-[#102B14]/30 p-3.5 sm:p-4 rounded-2xl border border-[#B9EAA5] dark:border-[#2A7D0E]/50 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#0B1340] border border-[#C6D2EC] dark:border-[#24368A] text-slate-800 dark:text-slate-100 flex items-start gap-2">
                          <MapPin className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#0B1340] dark:text-[#6BE33A]">
                              Customer Delivery / Meetup Location
                            </span>
                            <span className="font-bold text-slate-900 dark:text-slate-100 break-words">
                              {order.deliveryLocation}
                            </span>
                          </div>
                        </div>

                        {order.orderNote && (
                          <p className="text-slate-600 dark:text-slate-300 bg-white dark:bg-[#0B1340] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2E7A]">
                            <strong>Buyer Instructions:</strong> {order.orderNote}
                          </p>
                        )}

                        <div className="px-2.5 py-2 rounded-xl bg-white dark:bg-[#0B1340] border border-slate-200 dark:border-[#1E2E7A] text-slate-700 dark:text-slate-200 flex items-start gap-2">
                          <MessageSquare className="w-3.5 h-3.5 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#2A7D0E] dark:text-[#6BE33A]">
                              Latest Message Reflected on Buyer Side
                            </span>
                            <span className="font-medium text-slate-800 dark:text-slate-100 break-words">
                              {order.statusNote}
                            </span>
                          </div>
                        </div>
                      </div>

                      {order.buyerPhone && order.buyerPhone !== '08000000000' && (
                        <a
                          href={`tel:${order.buyerPhone}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs shadow-2xs transition self-start flex-shrink-0"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          <span>Call Buyer</span>
                        </a>
                      )}
                    </div>

                    {/* Seller Processing Controls */}
                    <div className="pt-3 border-t border-[#B9EAA5] dark:border-[#2A7D0E]/50 space-y-2">
                      {nextAction.nextStatus === 'Confirm and Preparing' ? (
                        <>
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <label
                              htmlFor={`seller-msg-${order.id}`}
                              className="text-[11px] font-extrabold uppercase tracking-wider text-[#0B1340] dark:text-slate-200"
                            >
                              Message to Buyer
                            </label>
                            <span className="text-[10px] font-semibold text-[#2A7D0E] dark:text-[#6BE33A]">
                              Sent to buyer when you confirm
                            </span>
                          </div>

                          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                            <textarea
                              id={`seller-msg-${order.id}`}
                              rows={2}
                              value={customNotes[order.id] ?? ''}
                              onChange={(e) =>
                                setCustomNotes((prev) => ({
                                  ...prev,
                                  [order.id]: e.target.value,
                                }))
                              }
                              placeholder='Write a message to the buyer (e.g. "I will be there in the next 30 minutes")...'
                              className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-[#0B1340] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] text-xs focus:outline-none focus:ring-2 focus:ring-[#4CC417] resize-none"
                            />
                            <button
                              type="button"
                              disabled={processingOrderId === order.id}
                              onClick={async () => {
                                const noteText =
                                  (customNotes[order.id] || '').trim() || nextAction.defaultNote;
                                setProcessingOrderId(order.id);
                                try {
                                  await onUpdateOrderStatus(order.id, nextAction.nextStatus!, noteText);
                                  setCustomNotes((prev) => ({ ...prev, [order.id]: '' }));
                                } finally {
                                  setProcessingOrderId(null);
                                }
                              }}
                              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer disabled:opacity-60 flex-shrink-0"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>
                                {processingOrderId === order.id
                                  ? 'Confirming...'
                                  : nextAction.actionLabel}
                              </span>
                            </button>
                          </div>
                        </>
                      ) : nextAction.nextStatus === 'Delivered' ? (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                            When you reach the buyer and hand over the order, mark it delivered:
                          </span>
                          <button
                            type="button"
                            disabled={processingOrderId === order.id}
                            onClick={async () => {
                              setProcessingOrderId(order.id);
                              try {
                                await onUpdateOrderStatus(
                                  order.id,
                                  nextAction.nextStatus!,
                                  nextAction.defaultNote
                                );
                              } finally {
                                setProcessingOrderId(null);
                              }
                            }}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs shadow-xs transition active:scale-95 cursor-pointer disabled:opacity-60 flex-shrink-0"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {processingOrderId === order.id
                                ? 'Updating...'
                                : nextAction.actionLabel}
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div className="inline-flex items-center gap-1.5 text-[#2A7D0E] dark:text-[#6BE33A] font-bold text-xs">
                            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                            <span>{nextAction.defaultNote}</span>
                          </div>
                          {escrowCountdown.isActive && (
                            <div
                              data-testid={`seller-countdown-${order.id}`}
                              className="p-2.5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] text-[#0B1340] dark:text-slate-100 flex items-start gap-2"
                            >
                              <Clock className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B1340] dark:text-[#6BE33A]">
                                    24h Buyer Inspection Countdown
                                  </span>
                                  <span className="font-mono font-extrabold text-xs text-[#0B1340] dark:text-white tabular-nums">
                                    {escrowCountdown.isExpired
                                      ? 'Releasing escrow...'
                                      : escrowCountdown.formattedRemaining}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                  Funds automatically release to your wallet when this timer ends or as soon as {order.buyerName} clicks Confirm Received.
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  /* Buyer Order Tracking View */
                  <div className="bg-slate-50 dark:bg-[#080E30] p-3.5 rounded-xl border border-slate-200/80 dark:border-[#1E2E7A] space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-2 flex-1 min-w-0">
                        <div className="p-2.5 rounded-xl bg-white dark:bg-[#0B1340] border border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-slate-800 dark:text-slate-100 flex items-start gap-2">
                          <MessageSquare className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#2A7D0E] dark:text-[#6BE33A]">
                              Message from {order.sellerName}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                              {order.statusNote}
                            </span>
                          </div>
                        </div>

                        {order.orderNote && (
                          <p className="text-slate-600 dark:text-slate-300 bg-white dark:bg-[#0B1340] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#1E2E7A]">
                            <strong>Your Instructions:</strong> {order.orderNote}
                          </p>
                        )}

                        <div className="p-2.5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] text-slate-800 dark:text-slate-100 flex items-start gap-2">
                          <MapPin className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#0B1340] dark:text-[#6BE33A]">
                              Explained Delivery / Meetup Location
                            </span>
                            <span className="font-bold text-slate-900 dark:text-slate-100 break-words">
                              {order.deliveryLocation}
                            </span>
                          </div>
                        </div>
                        {escrowCountdown.isActive && (
                          <div
                            data-testid={`buyer-countdown-${order.id}`}
                            className="p-2.5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] text-[#0B1340] dark:text-slate-100 flex items-start gap-2"
                          >
                            <Clock className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0B1340] dark:text-[#6BE33A]">
                                  24h Auto-Release Countdown
                                </span>
                                <span className="font-mono font-extrabold text-xs text-[#0B1340] dark:text-white tabular-nums">
                                  {escrowCountdown.isExpired
                                    ? 'Releasing to seller...'
                                    : escrowCountdown.formattedRemaining}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                Confirm delivery now or click <strong>Report Issue</strong> before the countdown ends — otherwise escrow automatically goes to {order.sellerName}.
                              </p>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
                        {canConfirmEscrow && onConfirmDelivery && (
                          <button
                            type="button"
                            disabled={confirmingOrderId === order.id}
                            onClick={() => void onConfirmDelivery(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] disabled:opacity-60 text-[#0B1340] font-extrabold text-xs shadow-2xs transition cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {confirmingOrderId === order.id
                                ? 'Releasing Escrow...'
                                : 'Confirm Received & Release Escrow'}
                            </span>
                          </button>
                        )}

                        {canBuyerDispute && onSubmitDispute && (
                          <button
                            type="button"
                            onClick={() => openDisputeModal(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-[#DC2626] border border-red-200 font-bold text-xs transition cursor-pointer"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Report Issue</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Buyer Dispute / Report Issue Modal with Image/Video Evidence Upload */}
      {disputeTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report Issue"
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div className="bg-white dark:bg-[#0B1340] rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 dark:border-[#1E2E7A] max-h-[92vh] flex flex-col">
            <div className="bg-[#DC2626] text-white px-5 py-4 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                <div className="min-w-0">
                  <h2 className="font-heading font-extrabold text-base truncate">
                    Report Issue — #{disputeTarget.orderNumber}
                  </h2>
                  <p className="text-[11px] text-red-100 truncate">
                    Attach photos or videos for Church Admin dispute resolution
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDisputeTarget(null)}
                className="p-1.5 rounded-full hover:bg-white/20 text-white cursor-pointer"
                aria-label="Close dispute modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmDispute} className="p-5 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                  Dispute Reason *
                </label>
                <select
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                  className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl font-semibold"
                >
                  {DISPUTE_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                  Detailed Explanation *
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  value={disputeDescription}
                  onChange={(e) => setDisputeDescription(e.target.value)}
                  placeholder="Describe what went wrong, delivery issue, or item condition..."
                  className="w-full px-3 py-2.5 text-xs bg-slate-50 dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#DC2626]"
                />
              </div>

              {/* Attach Evidence Images or Videos */}
              <div className="space-y-2.5 bg-slate-50 dark:bg-[#080E30] p-3.5 rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                    Evidence Photos / Videos ({evidenceItems.length}/4)
                  </label>
                  <button
                    type="button"
                    disabled={isUploadingEvidence || evidenceItems.length >= 4}
                    onClick={() => evidenceFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0B1340] hover:bg-[#EEF2FB] dark:hover:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] border border-[#C6D2EC] dark:border-[#24368A] text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploadingEvidence ? 'Uploading...' : 'Upload Image / Video'}</span>
                  </button>
                  <input
                    ref={evidenceFileRef}
                    type="file"
                    accept="image/*,video/*"
                    onChange={handleEvidenceFileUpload}
                    className="hidden"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={manualEvidenceUrl}
                    onChange={(e) => setManualEvidenceUrl(e.target.value)}
                    placeholder="Or paste HTTPS image/video link..."
                    className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl"
                  />
                  <select
                    value={manualEvidenceType}
                    onChange={(e) =>
                      setManualEvidenceType(e.target.value === 'video' ? 'video' : 'image')
                    }
                    className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl font-semibold flex-shrink-0"
                  >
                    <option value="image">Image</option>
                    <option value="video">Video</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddManualEvidence}
                    className="px-3 py-1.5 rounded-xl bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] text-xs font-bold cursor-pointer flex-shrink-0"
                  >
                    Add
                  </button>
                </div>

                {evidenceItems.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {evidenceItems.map((item, idx) => (
                      <div
                        key={`draft-ev-${idx}`}
                        className="relative rounded-xl overflow-hidden border border-slate-300 dark:border-[#24368A] bg-[#0B1340]"
                      >
                        {item.mediaType === 'video' ? (
                          <video
                            src={optimizeCloudinaryVideoUrl(item.url)}
                            poster={getCloudinaryVideoPosterUrl(item.url)}
                            preload="metadata"
                            controls
                            className="w-full h-28 object-cover bg-black"
                          />
                        ) : (
                          <OptimizedImage
                            src={item.url}
                            alt={item.label || 'Evidence preview'}
                            cloudinaryWidth={480}
                            wrapperClassName="relative w-full h-28 bg-slate-200 dark:bg-[#14205C]"
                            className="w-full h-28 object-cover"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setEvidenceItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-black/70 text-white hover:bg-red-600 cursor-pointer"
                          aria-label="Remove evidence"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {disputeError && (
                <p className="text-xs text-red-600 dark:text-red-400 font-semibold">{disputeError}</p>
              )}

              <div className="pt-2 border-t border-slate-100 dark:border-[#1E2E7A] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDisputeTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#24368A] text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDispute || isUploadingEvidence}
                  className="px-5 py-2 rounded-xl bg-[#DC2626] hover:bg-red-700 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-60"
                >
                  {isSubmittingDispute ? 'Submitting Dispute...' : 'Submit Dispute to Church Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

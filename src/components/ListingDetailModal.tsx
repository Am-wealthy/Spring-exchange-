import React, { useState } from 'react';
import {
  X,
  Phone,
  Share2,
  Bookmark,
  MapPin,
  Star,
  Sparkles,
  ShieldCheck,
  Truck,
  Check,
  AlertTriangle,
  ChevronRight,
  ShoppingBag,
  Plus,
  MessageCircle,
} from 'lucide-react';
import { Listing } from '../types';
import {
  formatNaira,
  getCategoryDisplayLabel,
  getLevelDisplayLabel,
} from '../utils/marketplace';
import { optimizeCloudinaryImageUrl } from '../utils/cloudinaryMedia';
import { OptimizedImage } from './OptimizedImage';

interface ListingDetailModalProps {
  listing: Listing | null;
  onClose: () => void;
  isSaved?: boolean;
  onToggleSave?: (id: string, e: React.MouseEvent) => void;
  onPlaceOrder?: (listing: Listing) => void;
  onAddToCart?: (listing: Listing) => void;
  onChatSeller?: (listing: Listing) => void;
  onSelectSeller?: (listing: Listing) => void;
}

export const ListingDetailModal: React.FC<ListingDetailModalProps> = ({
  listing,
  onClose,
  isSaved = false,
  onToggleSave,
  onPlaceOrder,
  onAddToCart,
  onChatSeller,
  onSelectSeller,
}) => {
  const [copied, setCopied] = useState(false);

  if (!listing) return null;

  const isFreeNow = listing.availability === 'Free Now';
  const isSkill = listing.listingType === 'skill';

  const handleShare = () => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(
          `Check out "${listing.title}" by ${listing.sellerName} (${formatNaira(
            listing.price
          )}) on Spring Market!`
        )
        .then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2500);
        })
        .catch(() => {
          // Ignore clipboard write permission denials cleanly
        });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-2.5 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="listing-detail-title"
    >
      <div className="relative bg-white dark:bg-[#0B1340] rounded-3xl shadow-2xl max-w-2xl w-full h-[90dvh] sm:h-[86vh] max-h-[780px] overflow-hidden border border-slate-200 dark:border-[#1E2E7A] flex flex-col">
        {/* Top 40%: Full-bleed product photo filling the entire width without black bars */}
        <div
          data-testid="listing-detail-media"
          className="relative h-[40%] shrink-0 w-full bg-slate-100 dark:bg-[#14205C] overflow-hidden border-b border-slate-200 dark:border-[#1E2E7A]"
        >
          <OptimizedImage
            src={listing.imageUrl}
            alt={listing.title}
            cloudinaryWidth={900}
            priority={true}
            wrapperClassName="relative w-full h-full bg-slate-100 dark:bg-[#14205C]"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/35 to-transparent pointer-events-none" />

          {/* Top-right floating icon actions */}
          <div className="absolute top-3 right-3 flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="w-10 h-10 rounded-full bg-white/92 dark:bg-[#0B1340]/90 hover:bg-white dark:hover:bg-[#14205C] text-[#0B1340] dark:text-slate-100 transition shadow-md flex items-center justify-center cursor-pointer"
              title="Share listing"
              aria-label="Share listing"
            >
              {copied ? <Check className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" /> : <Share2 className="w-4 h-4" />}
            </button>

            {onToggleSave && (
              <button
                type="button"
                onClick={(e) => onToggleSave(listing.id, e)}
                className={`w-10 h-10 rounded-full transition shadow-md flex items-center justify-center cursor-pointer ${
                  isSaved
                    ? 'bg-[#0B1340] text-[#4CC417] border border-[#4CC417]/60'
                    : 'bg-white/92 dark:bg-[#0B1340]/90 hover:bg-white dark:hover:bg-[#14205C] text-[#0B1340] dark:text-slate-100'
                }`}
                title={isSaved ? 'Saved' : 'Save'}
                aria-label={isSaved ? 'Remove from saved' : 'Save listing'}
              >
                <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-[#4CC417]' : ''}`} />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-full bg-slate-900/80 hover:bg-slate-900 text-white transition shadow-md border border-white/20 flex items-center justify-center cursor-pointer"
              aria-label="Close details"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Bottom 60%: Well-arranged scrollable write-ups & sticky CTA bar */}
        <div
          data-testid="listing-detail-body"
          className="h-[60%] flex-1 min-h-0 flex flex-col bg-white dark:bg-[#0B1340]"
        >
          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5 space-y-4">
            {copied && (
              <div className="px-3 py-2 bg-[#ECFBE5] dark:bg-[#14205C] border border-[#B9EAA5] dark:border-[#4CC417]/50 text-[#2A7D0E] dark:text-[#6BE33A] rounded-xl text-xs font-semibold text-center">
                Listing link copied to clipboard. Share with your church family.
              </div>
            )}

            {/* Quiet unboxed metadata line */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-slate-500 dark:text-slate-300">
              <span className={isSkill ? 'text-[#0B1340] dark:text-slate-200 font-bold' : 'text-[#2A7D0E] dark:text-[#6BE33A] font-bold'}>
                {isSkill ? 'Service · Bookable' : 'Goods · Orderable'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{getCategoryDisplayLabel(listing.category)}</span>
              <span aria-hidden="true">·</span>
              <span className={isFreeNow ? 'text-[#2A7D0E] dark:text-[#6BE33A]' : 'text-red-600 dark:text-red-400'}>
                {isFreeNow
                  ? isSkill
                    ? 'Free Now for Bookings'
                    : 'Free Now for Orders'
                  : 'Currently in Service'}
              </span>
              {listing.isTopHustler && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#0B1340] dark:text-[#6BE33A]">
                    <Sparkles className="w-3.5 h-3.5 fill-[#4CC417] text-[#2A7D0E] dark:text-[#4CC417]" />
                    <span>Featured Member Seller</span>
                  </span>
                </>
              )}
            </div>

            {/* Title, Price & Rating */}
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 pb-3 border-b border-slate-100 dark:border-[#1E2E7A]">
              <div className="min-w-0">
                <h2
                  id="listing-detail-title"
                  className="font-heading font-extrabold text-xl sm:text-2xl text-[#0B1340] dark:text-white leading-snug text-balance"
                >
                  {listing.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-300 font-medium mt-0.5">
                  Nigerian Naira (₦) · Community Friendly Pricing
                </p>
              </div>

              <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-2 shrink-0">
                <span className="text-2xl sm:text-3xl font-black text-[#0B1340] dark:text-white font-heading tabular-nums">
                  {formatNaira(listing.price)}
                </span>
                <div className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-[#4CC417] text-[#2A7D0E] dark:text-[#4CC417]" />
                  <span>{listing.rating.toFixed(1)}</span>
                  <span className="text-slate-400 font-normal">
                    ({listing.reviewCount} reviews)
                  </span>
                </div>
              </div>
            </div>

            {/* Location & Delivery Info (clean hairline grid) */}
            <div className="grid grid-cols-2 gap-4 py-1 text-xs">
              <div className="flex items-start gap-2.5 min-w-0">
                <MapPin className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                    Wordspring Location
                  </span>
                  <span className="font-semibold text-[#0B1340] dark:text-slate-100 block truncate">
                    {listing.locationDetails}
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2.5 min-w-0">
                <Truck className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                    Fulfillment
                  </span>
                  <span className="font-semibold text-[#0B1340] dark:text-slate-100 block">
                    {listing.deliveryAvailable ? 'Church & Home Delivery' : 'Church Pickup Desk'}
                  </span>
                </div>
              </div>
            </div>

            {/* Description */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                About This {isSkill ? 'Skill / Service' : 'Product'}
              </h4>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {listing.description}
              </p>

              {listing.tags && listing.tags.length > 0 && (
                <p className="mt-2.5 text-xs text-slate-500 dark:text-slate-400 font-medium">
                  {listing.tags.map((tag) => `#${tag}`).join(' · ')}
                </p>
              )}
            </div>

            {/* Seller Row */}
            <button
              type="button"
              onClick={() => {
                if (onSelectSeller) {
                  onSelectSeller(listing);
                } else {
                  onClose();
                }
              }}
              className="w-full py-3 border-t border-b border-slate-100 dark:border-[#1E2E7A] hover:bg-slate-50/80 dark:hover:bg-[#14205C] flex items-center justify-between gap-3 text-left transition cursor-pointer group rounded-xl px-2 -mx-2"
            >
              <div className="flex items-center gap-3 min-w-0">
                {listing.sellerAvatarUrl ? (
                  <img
                    src={optimizeCloudinaryImageUrl(listing.sellerAvatarUrl, { width: 120 })}
                    alt={listing.sellerName}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-[#1E2E7A] shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[#0B1340] text-[#4CC417] flex items-center justify-center font-bold text-sm shrink-0">
                    {listing.sellerName.charAt(0)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-sm text-[#0B1340] dark:text-white truncate group-hover:text-[#2A7D0E] dark:group-hover:text-[#6BE33A]">
                      {listing.sellerName}
                    </span>
                    <ShieldCheck className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] shrink-0" />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-300 font-medium truncate">
                    {listing.department} · {getLevelDisplayLabel(listing.level)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 text-xs font-bold text-[#0B1340] dark:text-[#6BE33A] shrink-0 whitespace-nowrap">
                <span>View Profile</span>
                <ChevronRight className="w-4 h-4" />
              </div>
            </button>

            {/* Wordspring Safety Reminder */}
            <div className="p-3 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] text-xs text-[#0B1340] dark:text-slate-100 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] shrink-0 mt-0.5" />
              <span>
                <strong>Spring Market Safety Tip:</strong> Always verify items in person at the Wordspring pickup desk or home cell meetup spots. Never make upfront off-platform payments before confirming order arrival.
              </span>
            </div>
          </div>

          {/* Sticky Bottom Actions */}
          <div
            data-testid="listing-detail-actions"
            className="w-full max-w-full overflow-hidden px-3 py-3 sm:px-6 sm:py-3.5 bg-white dark:bg-[#0B1340] border-t border-slate-200 dark:border-[#1E2E7A] flex items-center gap-2 sm:gap-3 shrink-0"
          >
            <a
              href={`tel:${listing.whatsappNumber}`}
              className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-[#14205C] hover:bg-slate-200 dark:hover:bg-[#1B2B78] text-[#0B1340] dark:text-slate-100 transition flex items-center justify-center shrink-0"
              title="Direct Phone Call"
              aria-label="Call seller"
            >
              <Phone className="w-5 h-5 text-[#0B1340] dark:text-[#6BE33A]" />
            </a>

            {isSkill ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onChatSeller) {
                    onChatSeller(listing);
                  } else if (onPlaceOrder) {
                    onPlaceOrder(listing);
                  }
                }}
                className="min-w-0 flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 rounded-xl bg-[#0B1340] hover:bg-[#14205C] text-white font-bold text-xs sm:text-sm shadow-md transition active:scale-[0.98] cursor-pointer whitespace-nowrap truncate"
              >
                <MessageCircle className="w-4 h-4 text-[#4CC417] shrink-0" />
                <span className="truncate">Chat to Book</span>
              </button>
            ) : (
              <>
                {onAddToCart && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddToCart(listing);
                    }}
                    className="min-h-[44px] px-3 sm:px-4 py-2.5 rounded-xl bg-[#0B1340] dark:bg-[#14205C] hover:bg-[#14205C] dark:hover:bg-[#1B2B78] text-white font-bold text-xs sm:text-sm shadow-sm transition active:scale-[0.98] inline-flex items-center gap-1 sm:gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4 text-[#4CC417] shrink-0" />
                    <span>
                      Add to <span className="hidden sm:inline">Basket</span>
                      <span className="sm:hidden">Bag</span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (onPlaceOrder) {
                      onPlaceOrder(listing);
                    } else {
                      onClose();
                    }
                  }}
                  className="min-w-0 flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs sm:text-sm shadow-md transition active:scale-[0.98] cursor-pointer whitespace-nowrap truncate"
                >
                  <ShoppingBag className="w-4 h-4 shrink-0" />
                  <span className="truncate">Order Now</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

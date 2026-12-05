import React from 'react';
import {
  MapPin,
  Star,
  Sparkles,
  Truck,
  ChevronRight,
  ShoppingBag,
  ShoppingCart,
  CalendarCheck,
  MessageCircle,
} from 'lucide-react';
import { Listing } from '../types';
import { formatNaira, getLevelDisplayLabel } from '../utils/marketplace';
import { OptimizedImage } from './OptimizedImage';

interface ListingCardProps {
  listing: Listing;
  onSelect: (listing: Listing) => void;
  onSelectSeller?: (listing: Listing) => void;
  onPlaceOrder?: (listing: Listing) => void;
  onAddToCart?: (listing: Listing) => void;
  onChatSeller?: (listing: Listing) => void;
  compact?: boolean;
}

export const ListingCard: React.FC<ListingCardProps> = ({
  listing,
  onSelect,
  onSelectSeller,
  onPlaceOrder,
  onAddToCart,
  onChatSeller,
}) => {
  const isFreeNow = listing.availability === 'Free Now';
  const isSkill = listing.listingType === 'skill';

  return (
    <div
      onClick={() => onSelect(listing)}
      className={`group bg-white dark:bg-[#0B1340] rounded-2xl border shadow-2xs hover:shadow-md transition-all duration-200 flex flex-col overflow-hidden cursor-pointer w-48 sm:w-56 flex-shrink-0 select-none ${
        listing.isPromoted
          ? 'border-[#4CC417] ring-1 ring-[#4CC417]/40 hover:border-[#2A7D0E]'
          : 'border-slate-200 dark:border-[#1E2E7A] hover:border-[#0B1340] dark:hover:border-[#4CC417]'
      }`}
    >
      {/* Photo Container */}
      <div className="relative aspect-[16/11] w-full bg-slate-100 dark:bg-[#14205C] overflow-hidden">
        <OptimizedImage
          src={listing.imageUrl}
          alt={listing.title}
          cloudinaryWidth={480}
          wrapperClassName="relative w-full h-full bg-slate-200 dark:bg-[#14205C] overflow-hidden"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />

        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/20 pointer-events-none" />

        {/* Top: Availability & Sponsored/Top Badge */}
        <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
          <div
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shadow-xs backdrop-blur-md ${
              isFreeNow ? 'bg-[#4CC417] text-[#0B1340]' : 'bg-[#DC2626]/95 text-white'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${isFreeNow ? 'bg-[#0B1340]' : 'bg-white'}`} />
            <span>{isFreeNow ? 'Free Now' : 'In Service'}</span>
          </div>

          {listing.isPromoted ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-[#0B1340] text-[#6BE33A] border border-[#4CC417]/40 shadow-xs uppercase tracking-tight">
              <Sparkles className="w-2.5 h-2.5 fill-[#4CC417] text-[#4CC417]" />
              <span>Sponsored</span>
            </span>
          ) : listing.isTopHustler ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-[#0B1340] text-[#6BE33A] border border-[#4CC417]/40 shadow-xs uppercase tracking-tight">
              <Sparkles className="w-2.5 h-2.5 fill-[#4CC417] text-[#4CC417]" />
              <span>Top</span>
            </span>
          ) : null}
        </div>

        {/* Bottom Overlay: Price & Rating */}
        <div className="absolute bottom-1.5 left-2 right-2 flex items-baseline justify-between text-white pointer-events-none">
          <span className="text-sm sm:text-base font-black text-white font-heading drop-shadow-sm tabular-nums">
            {formatNaira(listing.price)}
          </span>
          <div className="flex items-center gap-0.5 text-[10px] font-bold text-[#6BE33A] drop-shadow-sm tabular-nums">
            <Star className="w-3 h-3 fill-[#4CC417] text-[#4CC417]" />
            <span>{listing.rating.toFixed(1)}</span>
          </div>
        </div>
      </div>

      {/* Card Info Area */}
      <div className="p-2.5 sm:p-3 flex-1 flex flex-col justify-between">
        <div>
          {/* Type Kicker */}
          <div className="flex items-center justify-between gap-1 mb-1">
            <span
              className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase tracking-wide ${
                isSkill
                  ? 'bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] border border-[#C6D2EC] dark:border-[#24347D]'
                  : 'bg-[#ECFBE5] dark:bg-[#102916] text-[#2A7D0E] dark:text-[#6BE33A] border border-[#B9EAA5] dark:border-[#2E6B1E]'
              }`}
            >
              {isSkill ? 'Service' : 'Goods'}
            </span>
            {listing.isPromoted && (
              <span className="text-[9px] font-extrabold text-[#2A7D0E] dark:text-[#6BE33A] uppercase tracking-wide">
                Featured #1
              </span>
            )}
          </div>

          <h4 className="font-bold text-xs sm:text-sm text-[#0B1340] dark:text-slate-100 line-clamp-2 leading-snug group-hover:text-[#2A7D0E] dark:group-hover:text-[#6BE33A] transition">
            {listing.title}
          </h4>

          {/* Clickable Seller Profile Chip */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectSeller?.(listing);
            }}
            aria-label={`View profile of ${listing.sellerName}`}
            className="mt-2 w-full flex items-center gap-2 p-1.5 rounded-xl bg-[#F4F6FB] dark:bg-[#14205C] hover:bg-[#ECFBE5] dark:hover:bg-[#1B2B78] border border-slate-200/80 dark:border-[#24347D] hover:border-[#9EE084] dark:hover:border-[#4CC417]/60 transition text-left cursor-pointer group/seller"
          >
            {listing.sellerAvatarUrl ? (
              <OptimizedImage
                src={listing.sellerAvatarUrl}
                alt={listing.sellerName}
                cloudinaryWidth={96}
                wrapperClassName="relative w-6 h-6 rounded-full overflow-hidden flex-shrink-0 border border-white dark:border-[#24347D] shadow-2xs bg-slate-200 dark:bg-[#080E30]"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-6 h-6 rounded-full bg-[#0B1340] text-[#6BE33A] flex items-center justify-center font-bold text-[10px] flex-shrink-0">
                {listing.sellerName.charAt(0)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <span className="block text-[11px] font-bold text-[#0B1340] dark:text-slate-100 truncate group-hover/seller:text-[#2A7D0E] dark:group-hover/seller:text-[#6BE33A]">
                {listing.sellerName}
              </span>
              <span className="block text-[9px] text-slate-500 dark:text-slate-300 truncate">
                {listing.department} • {getLevelDisplayLabel(listing.level)}
              </span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover/seller:text-[#2A7D0E] dark:group-hover/seller:text-[#6BE33A] flex-shrink-0" />
          </button>

          {/* Location & Drop */}
          <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-300">
            <span className="inline-flex items-center gap-0.5 truncate max-w-[125px]">
              <MapPin className="w-2.5 h-2.5 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
              <span className="truncate">{listing.locationDetails}</span>
            </span>

            {listing.deliveryAvailable && (
              <span className="inline-flex items-center gap-0.5 text-[#2A7D0E] dark:text-[#6BE33A] font-bold bg-[#ECFBE5] dark:bg-[#102916] px-1 py-0.2 rounded text-[9px]">
                <Truck className="w-2.5 h-2.5" />
                <span>Drop</span>
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons: Products keep Order + Add to Satchel; Skills show Chat to Book / Negotiate */}
        <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-[#1E2E7A] flex items-center gap-1.5">
          {isSkill ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (onChatSeller) {
                  onChatSeller(listing);
                } else {
                  onSelect(listing);
                }
              }}
              aria-label={`Chat to Book / Negotiate with ${listing.sellerName} about ${listing.title}`}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#0B1340] hover:bg-[#14205C] text-white font-bold text-[11px] leading-tight shadow-2xs transition active:scale-95 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#6BE33A] flex-shrink-0" />
              <span className="truncate">Chat to Book / Negotiate</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlaceOrder?.(listing);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-[#4CC417] hover:bg-[#41AA13] text-[#0B1340] font-extrabold text-[11px] shadow-2xs transition active:scale-95 cursor-pointer"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>Order Now</span>
              </button>

              {onAddToCart && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddToCart(listing);
                  }}
                  aria-label={`Add ${listing.title} to market basket`}
                  title="Add to Basket"
                  className="inline-flex items-center justify-center p-2 rounded-xl bg-[#0B1340] hover:bg-[#14205C] text-[#6BE33A] shadow-2xs transition active:scale-95 cursor-pointer flex-shrink-0"
                >
                  <ShoppingCart className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

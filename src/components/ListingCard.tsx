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
      className={`group bg-white dark:bg-slate-900 rounded-2xl border shadow-2xs hover:shadow-md transition-all duration-200 flex flex-col overflow-hidden cursor-pointer w-48 sm:w-56 flex-shrink-0 select-none ${
        listing.isPromoted
          ? 'border-amber-400 ring-1 ring-amber-200 dark:ring-amber-500/40 hover:border-amber-500'
          : 'border-slate-200 dark:border-slate-800 hover:border-blue-500 dark:hover:border-blue-500'
      }`}
    >
      {/* Photo Container */}
      <div className="relative aspect-[16/11] w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <OptimizedImage
          src={listing.imageUrl}
          alt={listing.title}
          cloudinaryWidth={480}
          wrapperClassName="relative w-full h-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
        />

        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/20 pointer-events-none" />

        {/* Top: Availability & Hustler/Sponsored Badge */}
        <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
          <div
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shadow-xs backdrop-blur-md ${
              isFreeNow ? 'bg-emerald-600/95 text-white' : 'bg-[#DC2626]/95 text-white'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-white" />
            <span>{isFreeNow ? 'Free Now' : 'In Service'}</span>
          </div>

          {listing.isPromoted ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-amber-400 text-slate-900 shadow-xs uppercase tracking-tight">
              <Sparkles className="w-2.5 h-2.5 fill-slate-900" />
              <span>Sponsored</span>
            </span>
          ) : listing.isTopHustler ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-amber-400 text-slate-900 shadow-xs uppercase tracking-tight">
              <Sparkles className="w-2.5 h-2.5 fill-slate-900" />
              <span>Top</span>
            </span>
          ) : null}
        </div>

        {/* Bottom Overlay: Price & Rating */}
        <div className="absolute bottom-1.5 left-2 right-2 flex items-baseline justify-between text-white pointer-events-none">
          <span className="text-sm sm:text-base font-black text-white font-heading drop-shadow-sm tabular-nums">
            {formatNaira(listing.price)}
          </span>
          <div className="flex items-center gap-0.5 text-[10px] font-bold text-amber-300 drop-shadow-sm tabular-nums">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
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
                  ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/70'
                  : 'bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/70'
              }`}
            >
              {isSkill ? 'Service' : 'Goods'}
            </span>
            {listing.isPromoted && (
              <span className="text-[9px] font-extrabold text-amber-700 dark:text-amber-300 uppercase tracking-wide">
                Featured #1
              </span>
            )}
          </div>

          <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug group-hover:text-[#1D4ED8] dark:group-hover:text-blue-400 transition">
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
            className="mt-2 w-full flex items-center gap-2 p-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-slate-200/80 dark:border-slate-700 hover:border-blue-300 dark:hover:border-blue-700 transition text-left cursor-pointer group/seller"
          >
            {listing.sellerAvatarUrl ? (
              <OptimizedImage
                src={listing.sellerAvatarUrl}
                alt={listing.sellerName}
                cloudinaryWidth={96}
                wrapperClassName="relative w-6 h-6 rounded-full overflow-hidden flex-shrink-0 border border-white dark:border-slate-700 shadow-2xs bg-slate-200 dark:bg-slate-700"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-6 h-6 rounded-full bg-[#1D4ED8] text-white flex items-center justify-center font-bold text-[10px] flex-shrink-0">
                {listing.sellerName.charAt(0)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <span className="block text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate group-hover/seller:text-[#1D4ED8] dark:group-hover/seller:text-blue-400">
                {listing.sellerName}
              </span>
              <span className="block text-[9px] text-slate-500 dark:text-slate-400 truncate">
                {listing.department} • {getLevelDisplayLabel(listing.level)}
              </span>
            </div>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover/seller:text-[#1D4ED8] dark:group-hover/seller:text-blue-400 flex-shrink-0" />
          </button>

          {/* Location & Room Drop */}
          <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-0.5 truncate max-w-[125px]">
              <MapPin className="w-2.5 h-2.5 text-[#1D4ED8] dark:text-blue-400 flex-shrink-0" />
              <span className="truncate">{listing.locationDetails}</span>
            </span>

            {listing.deliveryAvailable && (
              <span className="inline-flex items-center gap-0.5 text-blue-700 dark:text-blue-300 font-bold bg-blue-50 dark:bg-blue-950/60 px-1 py-0.2 rounded text-[9px]">
                <Truck className="w-2.5 h-2.5" />
                <span>Drop</span>
              </span>
            )}
          </div>
        </div>

        {/* Action Buttons: Products keep Order + Add to Satchel; Skills show Chat to Book / Negotiate */}
        <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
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
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 text-white font-bold text-[11px] leading-tight shadow-2xs transition active:scale-95 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 text-amber-300 flex-shrink-0" />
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
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] shadow-2xs transition active:scale-95 cursor-pointer"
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
                  className="inline-flex items-center justify-center p-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-amber-300 shadow-2xs transition active:scale-95 cursor-pointer flex-shrink-0"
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

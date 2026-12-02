import React from 'react';
import { X, Flame, Clock, MapPin, ShoppingBag, Plus, User } from 'lucide-react';
import { FlashDrop } from '../types';
import { formatNaira, calculateDiscountPercent } from '../utils/marketplace';
import { OptimizedImage } from './OptimizedImage';

interface FlashDropsModalProps {
  isOpen: boolean;
  onClose: () => void;
  drops: FlashDrop[];
  onOpenPostFlashDrop: () => void;
  onClaimFlashDrop: (drop: FlashDrop) => void;
}

export const FlashDropsModal: React.FC<FlashDropsModalProps> = ({
  isOpen,
  onClose,
  drops,
  onOpenPostFlashDrop,
  onClaimFlashDrop,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="All Wordspring Flash Drops"
    >
      <div className="relative bg-white dark:bg-slate-900 rounded-3xl shadow-2xl max-w-2xl w-full overflow-hidden border border-slate-100 dark:border-slate-800 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="bg-[#DC2626] text-white px-5 py-4 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <Flame className="w-5 h-5 text-white fill-white" />
            </div>
            <div>
              <h2 className="font-heading font-extrabold text-base sm:text-lg text-white">
                All Wordspring Flash Drops ({drops.length})
              </h2>
              <p className="text-xs text-red-100">
                Live limited-time deals across Wordspring Church &amp; home cells
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenPostFlashDrop();
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white text-[#DC2626] hover:bg-red-50 text-xs font-extrabold shadow-xs transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Post Drop</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-white/20 text-white transition cursor-pointer"
              aria-label="Close all flash drops"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* List of Flash Drops */}
        <div className="overflow-y-auto p-4 sm:p-5 space-y-3 bg-[#F8FAFC] dark:bg-slate-950/80 flex-1">
          {drops.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-8 text-center">
              <Flame className="w-10 h-10 text-red-300 dark:text-red-500/60 mx-auto mb-2" />
              <h3 className="font-bold text-sm text-slate-800 dark:text-slate-100">No Active Flash Drops</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Be the first to drop a time-limited Spring Market deal!
              </p>
            </div>
          ) : (
            drops.map((drop) => {
              const discountPct = calculateDiscountPercent(drop.originalPrice, drop.price);

              return (
                <article
                  key={drop.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3 sm:p-4 shadow-2xs hover:border-red-300 dark:hover:border-red-500/60 transition flex flex-col sm:flex-row gap-3.5"
                >
                  {/* Product Image */}
                  <OptimizedImage
                    src={drop.imageUrl}
                    alt={drop.title}
                    cloudinaryWidth={480}
                    wrapperClassName="relative w-full sm:w-32 h-40 sm:h-32 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 flex-shrink-0 border border-slate-100 dark:border-slate-800"
                    className="w-full h-full object-cover"
                  />

                  {/* Content */}
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-red-100 dark:bg-red-950/60 text-[#DC2626] dark:text-red-400 text-[10px] font-extrabold uppercase tracking-wide">
                            {drop.tag}
                          </span>
                          {discountPct > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-300 text-slate-900 text-[10px] font-black uppercase">
                              -{discountPct}% OFF
                            </span>
                          )}
                        </div>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#DC2626] text-white text-[11px] font-bold">
                          <Clock className="w-3 h-3" />
                          <span>{drop.minutesLeft} mins left</span>
                        </span>
                      </div>

                      <h3 className="font-heading font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100 mt-1.5 leading-snug">
                        {drop.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300 mt-1.5">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
                          <span>{drop.location}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          {drop.sellerAvatarUrl ? (
                            <img
                              src={drop.sellerAvatarUrl}
                              alt={drop.sellerName}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-4 h-4 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                            />
                          ) : (
                            <User className="w-3.5 h-3.5 text-slate-400" />
                          )}
                          <span>{drop.sellerName}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-baseline gap-2">
                        <span className="font-heading font-black text-base sm:text-lg text-[#DC2626] dark:text-red-400">
                          {formatNaira(drop.price)}
                        </span>
                        {drop.originalPrice > drop.price && (
                          <span className="text-xs text-slate-400 dark:text-slate-500 line-through font-bold">
                            {formatNaira(drop.originalPrice)}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onClaimFlashDrop(drop);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#DC2626] hover:bg-red-700 text-white font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>Claim Drop Now</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

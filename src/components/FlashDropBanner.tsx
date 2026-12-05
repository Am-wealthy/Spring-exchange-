import React, { useState, useEffect } from 'react';
import { Flame, Clock, ChevronRight } from 'lucide-react';
import { FlashDrop } from '../types';
import { formatNaira, calculateDiscountPercent } from '../utils/marketplace';
import { OptimizedImage } from './OptimizedImage';

interface FlashDropBannerProps {
  drops: FlashDrop[];
  onOpenAllFlashDrops: () => void;
  onClaimFlashDrop: (drop: FlashDrop) => void;
}

export const FlashDropBanner: React.FC<FlashDropBannerProps> = ({
  drops,
  onOpenAllFlashDrops,
  onClaimFlashDrop,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    if (drops.length <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % drops.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [drops.length, isPaused]);

  if (drops.length === 0) return null;

  const safeIndex = activeIndex % drops.length;
  const activeDrop = drops[safeIndex];
  const discountPct = calculateDiscountPercent(
    activeDrop.originalPrice,
    activeDrop.price
  );

  return (
    <section
      aria-label="Wordspring Flash Drops"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="bg-[#14205C] text-white border-b border-[#4CC417]/35 shadow-sm"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2.5 pb-1.5 sm:pt-2.5 sm:pb-2">
        {/* Top Row: Section Label & View All */}
        <div className="flex items-center justify-between gap-3 pb-2 border-b border-white/15">
          <div className="flex items-center gap-2 min-w-0">
            <Flame className="w-4 h-4 text-[#4CC417] fill-[#4CC417] flex-shrink-0" />
            <h2 className="font-heading font-extrabold text-xs sm:text-sm uppercase tracking-wider text-white truncate">
              Wordspring Flash Drops
            </h2>
          </div>

          <button
            type="button"
            onClick={onOpenAllFlashDrops}
            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-white text-[#0B1340] hover:bg-[#ECFBE5] font-bold text-xs shadow-2xs transition whitespace-nowrap flex-shrink-0 cursor-pointer"
          >
            <span>View All ({drops.length})</span>
            <ChevronRight className="w-3.5 h-3.5 text-[#2A7D0E]" />
          </button>
        </div>

        {/* Main Deal Row: Larger Image on Left + Clean Structured Details on Right */}
        <button
          type="button"
          onClick={() => onClaimFlashDrop(activeDrop)}
          className="w-full flex items-center gap-3.5 sm:gap-5 pt-2 text-left group cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-[#4CC417]"
          aria-label={`Order flash drop: ${activeDrop.title}`}
        >
          {/* Large Product Image */}
          <div className="w-28 h-22 sm:w-36 sm:h-24 rounded-2xl overflow-hidden border-2 border-[#4CC417]/90 bg-[#0B1340] flex-shrink-0 shadow-md">
            <OptimizedImage
              src={activeDrop.imageUrl}
              alt={activeDrop.title}
              cloudinaryWidth={360}
              priority
              wrapperClassName="relative w-full h-full bg-[#0B1340] overflow-hidden"
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
            />
          </div>

          {/* Description, Main & Smashed Amount, Discount %, Urgent Time Left Box */}
          <div className="min-w-0 flex-1 flex flex-col justify-center gap-1.5">
            <p className="font-heading font-extrabold text-sm sm:text-base text-white leading-snug line-clamp-2">
              {activeDrop.title}
            </p>

            <div className="flex items-baseline gap-2.5 flex-wrap tabular-nums">
              <span className="font-heading font-black text-lg sm:text-2xl text-white leading-none">
                {formatNaira(activeDrop.price)}
              </span>

              {activeDrop.originalPrice > activeDrop.price && (
                <span className="text-xs sm:text-base text-slate-300 line-through font-semibold">
                  {formatNaira(activeDrop.originalPrice)}
                </span>
              )}

              {discountPct > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-[#4CC417] text-[#0B1340] text-[11px] sm:text-xs font-black tracking-wide whitespace-nowrap">
                  -{discountPct}% OFF
                </span>
              )}
            </div>

            <div className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-lg bg-[#080E30] border border-[#4CC417]/75 text-[#6BE33A] text-xs font-extrabold tracking-wide shadow-xs tabular-nums">
              <Clock className="w-3.5 h-3.5 text-[#4CC417] flex-shrink-0" />
              <span>{activeDrop.minutesLeft} mins left</span>
            </div>
          </div>
        </button>
      </div>
    </section>
  );
};

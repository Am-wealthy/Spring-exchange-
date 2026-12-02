import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight, ArrowRight } from 'lucide-react';
import { Listing, CampusCategory } from '../types';
import { ListingCard } from './ListingCard';

interface HorizontalCategoryRowProps {
  title: string;
  category?: CampusCategory;
  subtitle?: string;
  listings: Listing[];
  onSelectListing: (listing: Listing) => void;
  onSelectSeller: (listing: Listing) => void;
  onPlaceOrder?: (listing: Listing) => void;
  onAddToCart?: (listing: Listing) => void;
  onChatSeller?: (listing: Listing) => void;
  onViewCategory?: (cat: CampusCategory) => void;
  icon?: React.ReactNode;
}

export const HorizontalCategoryRow: React.FC<HorizontalCategoryRowProps> = ({
  title,
  category,
  subtitle,
  listings,
  onSelectListing,
  onSelectSeller,
  onPlaceOrder,
  onAddToCart,
  onChatSeller,
  onViewCategory,
  icon,
}) => {
  const rowRef = useRef<HTMLDivElement | null>(null);

  if (listings.length === 0) return null;

  const scrollLeft = () => {
    if (rowRef.current) {
      rowRef.current.scrollBy({ left: -260, behavior: 'smooth' });
    }
  };

  const scrollRight = () => {
    if (rowRef.current) {
      rowRef.current.scrollBy({ left: 260, behavior: 'smooth' });
    }
  };

  return (
    <div className="py-4 border-b border-slate-200/80 dark:border-slate-800 last:border-b-0">
      {/* Row Header */}
      <div className="flex items-center justify-between mb-3 px-1">
        <div className="flex items-center gap-2 min-w-0">
          {icon && <div className="text-[#1D4ED8] dark:text-blue-400 flex-shrink-0">{icon}</div>}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-heading font-extrabold text-sm sm:text-base text-slate-900 dark:text-slate-100 tracking-tight truncate">
                {title}
              </h3>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-blue-100 dark:bg-blue-950/70 text-[#1D4ED8] dark:text-blue-300 flex-shrink-0">
                {listings.length}
              </span>
            </div>
            {subtitle && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        {/* Scroll Chevrons & View All Button */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {category && onViewCategory && (
            <button
              onClick={() => onViewCategory(category)}
              className="text-xs font-bold text-[#1D4ED8] dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 flex items-center gap-0.5 px-2 py-1 rounded-lg hover:bg-blue-50 dark:hover:bg-blue-950/60 transition mr-1"
            >
              <span>See All</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}

          <div className="hidden sm:flex items-center gap-1">
            <button
              onClick={scrollLeft}
              className="p-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 shadow-2xs transition active:scale-95"
              aria-label={`Scroll ${title} left`}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={scrollRight}
              className="p-1.5 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 shadow-2xs transition active:scale-95"
              aria-label={`Scroll ${title} right`}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Independently Scrollable Container */}
      <div
        ref={rowRef}
        data-row-scroll={title}
        className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-2 pt-0.5 scroll-smooth overscroll-x-contain"
        tabIndex={0}
        aria-label={`${title} row`}
      >
        {listings.map((item) => (
          <ListingCard
            key={item.id}
            listing={item}
            onSelect={onSelectListing}
            onSelectSeller={onSelectSeller}
            onPlaceOrder={onPlaceOrder}
            onAddToCart={onAddToCart}
            onChatSeller={onChatSeller}
            compact={true}
          />
        ))}
      </div>
    </div>
  );
};

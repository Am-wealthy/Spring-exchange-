import React, { useEffect, useRef } from 'react';
import {
  X,
  Minus,
  Plus,
  Trash2,
  ShoppingBag,
  CalendarCheck,
  MapPin,
  ArrowRight,
  PackageOpen,
} from 'lucide-react';
import { CartItem, getCartTotals } from '../utils/cart';
import { formatNaira, getCategoryDisplayLabel } from '../utils/marketplace';
import { Listing } from '../types';
import { OptimizedImage } from './OptimizedImage';

interface CartDrawerProps {
  isOpen: boolean;
  items: CartItem[];
  onClose: () => void;
  onUpdateQuantity: (listingId: string, nextQuantity: number) => void;
  onRemoveItem: (listingId: string) => void;
  onClearCart: () => void;
  onCheckoutItem: (listing: Listing, quantity: number) => void;
}

export const CartDrawer: React.FC<CartDrawerProps> = ({
  isOpen,
  items,
  onClose,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onCheckoutItem,
}) => {
  const openedAtRef = useRef<number>(0);
  const pointerDownOnBackdropRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      pointerDownOnBackdropRef.current = false;
      return;
    }
    openedAtRef.current = Date.now();
    pointerDownOnBackdropRef.current = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const { totalItems, subtotalNaira, uniqueSellersCount } = getCartTotals(items);

  const handleBackdropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerDownOnBackdropRef.current = e.target === e.currentTarget;
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (
      e.target === e.currentTarget &&
      pointerDownOnBackdropRef.current &&
      Date.now() - openedAtRef.current > 220
    ) {
      pointerDownOnBackdropRef.current = false;
      onClose();
    }
    pointerDownOnBackdropRef.current = false;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end md:items-stretch md:justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Spring Market Basket"
      onPointerDown={handleBackdropPointerDown}
      onClick={handleBackdropClick}
    >
      <div
        className="w-full md:max-w-md bg-white dark:bg-[#0B1340] rounded-t-3xl md:rounded-t-none md:rounded-l-3xl shadow-2xl border-t md:border-l border-slate-200 dark:border-[#1E2E7A] max-h-[88vh] md:max-h-full md:h-full flex flex-col overflow-hidden"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Drag Handle */}
        <div className="md:hidden pt-2.5 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-[#1E2E7A]" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 bg-[#0B1340] border-b border-[#1D2B6F] text-white flex items-center justify-between gap-3">
          <div>
            <h2 className="font-heading font-extrabold text-base sm:text-lg leading-tight">
              Your Market Basket
            </h2>
            <p className="text-xs text-slate-300 mt-0.5 tabular-nums">
              {totalItems} {totalItems === 1 ? 'item' : 'items'}
              {uniqueSellersCount > 0 && ` · ${uniqueSellersCount} Wordspring ${uniqueSellersCount === 1 ? 'seller' : 'sellers'}`}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={onClearCart}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close market basket"
              className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Cart Items List */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F4F6FB] dark:bg-[#060A24]">
          {items.length === 0 ? (
            <div className="py-14 px-6 text-center bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] flex items-center justify-center mb-3">
                <PackageOpen className="w-7 h-7" />
              </div>
              <h3 className="font-heading font-bold text-sm text-[#0B1340] dark:text-white">
                Your Market Basket is Empty
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-300 mt-1 max-w-xs mx-auto leading-relaxed">
                Tap the bag icon on any food item, thrift piece, or Spring Market product to stash it here while you browse.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 px-4 py-2 rounded-xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] text-xs font-bold transition cursor-pointer"
              >
                Browse Spring Market
              </button>
            </div>
          ) : (
            items.map(({ listing, quantity }) => {
              const isSkill = listing.listingType === 'skill';
              const lineTotal = listing.price * quantity;

              return (
                <div
                  key={listing.id}
                  data-testid={`cart-item-${listing.id}`}
                  className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] p-3 flex flex-col gap-3 shadow-2xs"
                >
                  <div className="flex items-start gap-3">
                    <OptimizedImage
                      src={listing.imageUrl}
                      alt={listing.title}
                      cloudinaryWidth={240}
                      wrapperClassName="relative w-16 h-16 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 flex-shrink-0 border border-slate-200 dark:border-slate-700"
                      className="w-full h-full object-cover"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {isSkill ? 'Service' : 'Goods'} · {getCategoryDisplayLabel(listing.category)}
                          </span>
                          <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 line-clamp-1">
                            {listing.title}
                          </h3>
                        </div>

                        <button
                          type="button"
                          onClick={() => onRemoveItem(listing.id)}
                          aria-label={`Remove ${listing.title} from basket`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition cursor-pointer flex-shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 flex items-center gap-1 truncate">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">{listing.sellerName}</span>
                        <span aria-hidden="true">·</span>
                        <MapPin className="w-3 h-3 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
                        <span className="truncate">{listing.locationDetails}</span>
                      </p>
                    </div>
                  </div>

                  {/* Quantity Stepper & Per-Item Checkout */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(listing.id, quantity - 1)}
                        aria-label={`Decrease quantity of ${listing.title}`}
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span
                        data-testid={`cart-qty-${listing.id}`}
                        className="w-8 text-center text-xs font-extrabold text-slate-900 dark:text-slate-100 tabular-nums"
                      >
                        {quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(listing.id, quantity + 1)}
                        aria-label={`Increase quantity of ${listing.title}`}
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 transition cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-black text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatNaira(lineTotal)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onCheckoutItem(listing, quantity)}
                        className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                          isSkill
                            ? 'bg-[#0B1340] hover:bg-[#14205C] text-white'
                            : 'bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340]'
                        }`}
                      >
                        {isSkill ? (
                          <CalendarCheck className="w-3.5 h-3.5" />
                        ) : (
                          <ShoppingBag className="w-3.5 h-3.5" />
                        )}
                        <span>{isSkill ? 'Book' : 'Order'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Sticky Footer Subtotal & Checkout */}
        {items.length > 0 && (
          <div className="p-4 bg-white dark:bg-[#0B1340] border-t border-slate-200 dark:border-[#1E2E7A] space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-300">
                Basket Subtotal ({totalItems} {totalItems === 1 ? 'item' : 'items'})
              </span>
              <span
                data-testid="cart-drawer-subtotal"
                className="text-lg font-black text-[#0B1340] dark:text-[#6BE33A] font-heading tabular-nums"
              >
                {formatNaira(subtotalNaira)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => onCheckoutItem(items[0].listing, items[0].quantity)}
              className="w-full py-3 px-4 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-sm flex items-center justify-center gap-2 shadow-md transition active:scale-[0.99] cursor-pointer"
            >
              <span>
                {items.length === 1
                  ? `Checkout ${items[0].listing.title}`
                  : `Checkout Next Item (1 of ${items.length})`}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal } from 'lucide-react';
import {
  CartItem,
  WidgetPosition,
  clampWidgetPosition,
  getCartTotals,
  getDefaultCartPosition,
  isDragGesture,
} from '../utils/cart';
import { formatNaira } from '../utils/marketplace';

interface FloatingCartWidgetProps {
  items: CartItem[];
  onOpenCart: () => void;
  positionStorageKey?: string;
}

const WIDGET_WIDTH = 76;
const WIDGET_HEIGHT = 72;

function loadSavedPosition(storageKey: string): WidgetPosition | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WidgetPosition;
    if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export const FloatingCartWidget: React.FC<FloatingCartWidgetProps> = ({
  items,
  onOpenCart,
  positionStorageKey = 'gpc_cart_pos_v1',
}) => {
  const { totalItems, subtotalNaira } = getCartTotals(items);
  const [position, setPosition] = useState<WidgetPosition>(() => {
    if (typeof window === 'undefined') return { x: 24, y: 500 };
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const isMobile = viewport.width < 768;
    const saved = loadSavedPosition(positionStorageKey);
    if (saved) {
      return clampWidgetPosition(saved, viewport, {
        width: WIDGET_WIDTH,
        height: WIDGET_HEIGHT,
        bottomSafe: isMobile ? 76 : 16,
      });
    }
    return getDefaultCartPosition(viewport, {
      width: WIDGET_WIDTH,
      height: WIDGET_HEIGHT,
    });
  });

  const [isDragging, setIsDragging] = useState(false);
  const [isPopping, setIsPopping] = useState(false);
  const prevTotalRef = useRef(totalItems);
  const latestPosRef = useRef<WidgetPosition>(position);
  const justDraggedRef = useRef(false);
  const dragResetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    latestPosRef.current = position;
  }, [position]);

  useEffect(() => {
    return () => {
      if (dragResetTimerRef.current !== null) {
        window.clearTimeout(dragResetTimerRef.current);
      }
    };
  }, []);

  const dragStateRef = useRef<{
    pointerId: number | null;
    startClient: WidgetPosition;
    startPos: WidgetPosition;
    moved: boolean;
  }>({
    pointerId: null,
    startClient: { x: 0, y: 0 },
    startPos: { x: 0, y: 0 },
    moved: false,
  });

  // Pop feedback when an item is added
  useEffect(() => {
    if (totalItems > prevTotalRef.current) {
      setIsPopping(true);
      const timer = window.setTimeout(() => setIsPopping(false), 320);
      prevTotalRef.current = totalItems;
      return () => window.clearTimeout(timer);
    }
    prevTotalRef.current = totalItems;
  }, [totalItems]);

  // Keep position clamped within viewport on resize
  useEffect(() => {
    const handleResize = () => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const isMobile = viewport.width < 768;
      setPosition((prev) =>
        clampWidgetPosition(prev, viewport, {
          width: WIDGET_WIDTH,
          height: WIDGET_HEIGHT,
          bottomSafe: isMobile ? 76 : 16,
        })
      );
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const persistPosition = (pos: WidgetPosition) => {
    try {
      window.localStorage.setItem(positionStorageKey, JSON.stringify(pos));
    } catch {
      // Ignore storage write errors
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    justDraggedRef.current = false;
    if (dragResetTimerRef.current !== null) {
      window.clearTimeout(dragResetTimerRef.current);
      dragResetTimerRef.current = null;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClient: { x: e.clientX, y: e.clientY },
      startPos: latestPosRef.current,
      moved: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStateRef.current.pointerId !== e.pointerId) return;

    const currentClient = { x: e.clientX, y: e.clientY };
    const dragged =
      dragStateRef.current.moved ||
      isDragGesture(dragStateRef.current.startClient, currentClient, 6);

    if (!dragged) return;
    dragStateRef.current.moved = true;

    const dx = e.clientX - dragStateRef.current.startClient.x;
    const dy = e.clientY - dragStateRef.current.startClient.y;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const isMobile = viewport.width < 768;

    const clamped = clampWidgetPosition(
      {
        x: dragStateRef.current.startPos.x + dx,
        y: dragStateRef.current.startPos.y + dy,
      },
      viewport,
      {
        width: WIDGET_WIDTH,
        height: WIDGET_HEIGHT,
        bottomSafe: isMobile ? 76 : 16,
      }
    );
    latestPosRef.current = clamped;
    setPosition(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStateRef.current.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasMoved = dragStateRef.current.moved;
    dragStateRef.current.pointerId = null;
    dragStateRef.current.moved = false;
    setIsDragging(false);

    if (wasMoved) {
      justDraggedRef.current = true;
      persistPosition(latestPosRef.current);
      dragResetTimerRef.current = window.setTimeout(() => {
        justDraggedRef.current = false;
        dragResetTimerRef.current = null;
      }, 200);
    }
  };

  const handlePointerCancel = () => {
    dragStateRef.current.pointerId = null;
    dragStateRef.current.moved = false;
    justDraggedRef.current = false;
    setIsDragging(false);
  };

  const handleClick = () => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      return;
    }
    onOpenCart();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = 24;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -step;
    else if (e.key === 'ArrowRight') dx = step;
    else if (e.key === 'ArrowUp') dy = -step;
    else if (e.key === 'ArrowDown') dy = step;
    else return;

    e.preventDefault();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const isMobile = viewport.width < 768;
    const next = clampWidgetPosition(
      { x: position.x + dx, y: position.y + dy },
      viewport,
      {
        width: WIDGET_WIDTH,
        height: WIDGET_HEIGHT,
        bottomSafe: isMobile ? 76 : 16,
      }
    );
    setPosition(next);
    persistPosition(next);
  };

  const previewItems = items.slice(0, 2);

  return (
    <div
      data-testid="floating-cart-container"
      style={{
        transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
        width: `${WIDGET_WIDTH}px`,
      }}
      className={`fixed top-0 left-0 z-40 select-none ${
        isDragging ? 'transition-none' : 'transition-transform duration-150 ease-out'
      }`}
    >
      <button
        type="button"
        data-testid="floating-cart-button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        style={{ touchAction: 'none' }}
        aria-label={
          totalItems > 0
            ? `Open market basket (${totalItems} items, ${formatNaira(subtotalNaira)}). Drag to move.`
            : 'Open empty market basket. Drag to move.'
        }
        className={`group relative w-full flex flex-col items-center cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 rounded-2xl transition-transform duration-200 ${
          isDragging
            ? 'scale-105 -rotate-2'
            : isPopping
            ? 'scale-110 rotate-2'
            : 'hover:scale-[1.03]'
        }`}
      >
        {/* Top Woven Strap Handle & Peeking Thumbnails */}
        <div className="relative flex items-end justify-center w-14 h-4 pointer-events-none">
          <svg
            viewBox="0 0 88 28"
            className="w-[46px] h-4 overflow-visible drop-shadow-xs"
            aria-hidden="true"
          >
            <path
              d="M18 28 C18 6, 70 6, 70 28"
              fill="none"
              stroke="#0F172A"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d="M18 28 C18 6, 70 6, 70 28"
              fill="none"
              stroke="#3B82F6"
              strokeWidth="3"
              strokeDasharray="5 5"
              strokeLinecap="round"
            />
          </svg>

          {/* Peeking Mini Thumbnails sticking out of the satchel */}
          {previewItems.map((item, idx) => (
            <div
              key={item.listing.id}
              className={`absolute bottom-0 w-5 h-5 rounded-md border border-white shadow-sm overflow-hidden bg-slate-100 transition-transform duration-200 ${
                idx === 0
                  ? '-translate-x-2 -rotate-12 z-10 group-hover:-translate-y-0.5'
                  : 'translate-x-2 rotate-12 z-0 group-hover:-translate-y-1'
              }`}
            >
              <img
                src={item.listing.imageUrl}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          ))}
        </div>

        {/* Compact Sculpted Courier Satchel Body */}
        <div className="relative w-[72px] rounded-b-2xl rounded-t-xl bg-[#0F172A] text-white shadow-[0_10px_22px_-6px_rgba(15,23,42,0.48)] border border-slate-700/80 overflow-visible">
          {/* Angled Stitched Courier Flap */}
          <div className="relative bg-gradient-to-br from-[#1D4ED8] to-[#1E40AF] rounded-t-xl rounded-b-[14px] px-1.5 pt-0.5 pb-1.5 border-b-2 border-amber-400/90 shadow-xs">
            <div className="flex items-center justify-center text-blue-100/80">
              <GripHorizontal className="w-3 h-2.5 opacity-80" aria-hidden="true" />
            </div>

            <div className="flex items-center justify-between gap-1 px-0.5">
              <span className="text-[9px] font-extrabold tracking-tight text-white/95">
                Bag
              </span>
              <span
                data-testid="floating-cart-count"
                className={`min-w-[16px] h-4 px-1 rounded-full text-[9px] font-black tabular-nums flex items-center justify-center shadow-xs ${
                  totalItems > 0
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-900/60 text-blue-100'
                }`}
              >
                {totalItems}
              </span>
            </div>

            {/* Brass/Amber Satchel Clasp Tongue */}
            <div
              className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3.5 h-2.5 rounded-b bg-amber-400 border border-amber-600/50 shadow-xs flex items-center justify-center"
              aria-hidden="true"
            >
              <span className="w-1 h-1 rounded-full bg-slate-900" />
            </div>
          </div>

          {/* Lower Satchel Pocket & Price Tag */}
          <div className="px-1.5 pt-2 pb-1.5 flex items-center justify-center bg-[#0F172A] rounded-b-2xl">
            <span
              data-testid="floating-cart-subtotal"
              className="text-[10px] font-extrabold text-emerald-400 tabular-nums truncate"
            >
              {totalItems > 0 ? formatNaira(subtotalNaira) : 'Empty'}
            </span>
          </div>
        </div>
      </button>
    </div>
  );
};

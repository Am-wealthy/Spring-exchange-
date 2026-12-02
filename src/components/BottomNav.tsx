import React from 'react';
import { ShoppingBag, Video, Plus, Package, Newspaper } from 'lucide-react';
import { NavigationTab } from '../types';

interface BottomNavProps {
  activeTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  onOpenPostChoice: () => void;
  activeOrdersCount: number;
  newsCount?: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  onOpenPostChoice,
  activeOrdersCount,
  newsCount = 0,
}) => {
  return (
    <nav
      aria-label="Primary mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 shadow-lg md:hidden transition-colors"
    >
      <div className="max-w-md mx-auto px-3 h-16 flex items-center justify-between">
        {/* Campus Market Tab */}
        <button
          type="button"
          onClick={() => onSelectTab('feed')}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition cursor-pointer ${
            activeTab === 'feed'
              ? 'text-[#1D4ED8] dark:text-blue-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium'
          }`}
          aria-label="Spring Market"
        >
          <ShoppingBag className="w-5 h-5 mb-0.5" />
          <span className="text-[10px] whitespace-nowrap">Market</span>
        </button>

        {/* Wordspring Videos Tab */}
        <button
          type="button"
          onClick={() => onSelectTab('videos')}
          className={`relative flex flex-col items-center justify-center flex-1 py-1 transition cursor-pointer ${
            activeTab === 'videos'
              ? 'text-red-600 dark:text-red-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium'
          }`}
          aria-label="Wordspring Videos"
        >
          <Video className="w-5 h-5 mb-0.5" />
          <span className="text-[10px] whitespace-nowrap">Videos</span>
        </button>

        {/* Elevated Plus Button (+) */}
        <div className="flex-1 flex justify-center -mt-5">
          <button
            type="button"
            onClick={onOpenPostChoice}
            className="w-12 h-12 rounded-full bg-[#1D4ED8] hover:bg-blue-800 text-white flex items-center justify-center shadow-lg active:scale-95 transition cursor-pointer border-4 border-white dark:border-slate-900"
            aria-label="Post an item or community video"
            title="Create Post"
          >
            <Plus className="w-6 h-6 stroke-[3]" />
          </button>
        </div>

        {/* Orders Tracking Tab */}
        <button
          type="button"
          onClick={() => onSelectTab('orders')}
          className={`relative flex flex-col items-center justify-center flex-1 py-1 transition cursor-pointer ${
            activeTab === 'orders'
              ? 'text-emerald-700 dark:text-emerald-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium'
          }`}
          aria-label="Track Orders"
        >
          <Package className="w-5 h-5 mb-0.5" />
          <span className="text-[10px] whitespace-nowrap">Orders</span>
          {activeOrdersCount > 0 && (
            <span className="absolute top-0.5 right-3 px-1.5 py-0.2 rounded-full bg-emerald-600 text-white text-[9px] font-bold tabular-nums">
              {activeOrdersCount}
            </span>
          )}
        </button>

        {/* Campus & School News Tab (replaces Profile in bottom bar) */}
        <button
          type="button"
          onClick={() => onSelectTab('news')}
          className={`relative flex flex-col items-center justify-center flex-1 py-1 transition cursor-pointer ${
            activeTab === 'news'
              ? 'text-[#1D4ED8] dark:text-blue-400 font-bold'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white font-medium'
          }`}
          aria-label="Wordspring News and Community Updates"
        >
          <Newspaper className="w-5 h-5 mb-0.5" />
          <span className="text-[10px] whitespace-nowrap">News</span>
          {newsCount > 0 && (
            <span className="absolute top-0.5 right-3 px-1.5 py-0.2 rounded-full bg-[#1D4ED8] text-white text-[9px] font-bold tabular-nums">
              {newsCount}
            </span>
          )}
        </button>
      </div>
    </nav>
  );
};

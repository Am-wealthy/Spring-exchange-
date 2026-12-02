import React from 'react';
import {
  Plus,
  Bell,
  User,
  Video,
  ShieldCheck,
  Wallet,
  Newspaper,
  Package,
  LogIn,
} from 'lucide-react';
import { NavigationTab, StudentProfile } from '../types';
import { optimizeCloudinaryImageUrl } from '../utils/cloudinaryMedia';
import { SCHOOL_LOGO_SRC } from '../utils/introTypewriter';
import { getLevelDisplayLabel } from '../utils/marketplace';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  activeTab?: NavigationTab;
  onGoHome?: () => void;
  onOpenPostChoice: () => void;
  unreadNotificationsCount: number;
  onOpenNotifications: () => void;
  onOpenProfile: () => void;
  onOpenWallet?: () => void;
  onOpenVideos: () => void;
  onOpenNews: () => void;
  onOpenOrders?: () => void;
  onOpenGmailPrompt?: () => void;
  profile: StudentProfile;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onGoHome,
  onOpenPostChoice,
  unreadNotificationsCount,
  onOpenNotifications,
  onOpenProfile,
  onOpenWallet,
  onOpenVideos,
  onOpenNews,
  onOpenOrders,
  onOpenGmailPrompt,
  profile,
}) => {
  const isFree = profile.availability === 'Free Now';
  const isSignedIn = Boolean(profile.isGoogleSignedIn && profile.email);
  const statusSubtitle = !profile.registrationCompleted
    ? 'Finish Member Details'
    : `${getLevelDisplayLabel(profile.level)} • ${profile.department}`;

  return (
    <header className="sticky top-0 z-30 bg-[#1D4ED8] text-white shadow-md border-b border-blue-800/80">
      <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-15 sm:h-16 gap-2">
          {/* Brand & Wordspring Title */}
          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-95 transition cursor-pointer group"
            title="Go to Spring Market Feed"
            aria-label="Spring Market Home"
          >
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#0D163E] flex items-center justify-center shadow-xs flex-shrink-0 overflow-hidden group-hover:scale-105 transition-transform border border-white/20">
              <img
                src={SCHOOL_LOGO_SRC}
                alt="Wordspring Church Logo"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-heading font-extrabold text-base sm:text-lg text-white leading-tight tracking-tight truncate">
                  Spring <span className="text-blue-200">Market</span>
                </span>
                <span className="hidden lg:inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-600/90 text-blue-100 uppercase tracking-wider whitespace-nowrap shrink-0">
                  <ShieldCheck className="w-3 h-3" /> Wordspring Verified
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-blue-100/90 font-medium truncate">
                Wordspring Church • Member Hub
              </p>
            </div>
          </button>

          {/* Quick Actions & Desktop Navigation */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            {/* News Shortcut (Desktop + Tablet) */}
            <button
              type="button"
              onClick={onOpenNews}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'news'
                  ? 'bg-white text-[#1D4ED8]'
                  : 'bg-blue-800/70 hover:bg-blue-800 text-white'
              }`}
              title="Wordspring News & Community Updates"
            >
              <Newspaper className="w-3.5 h-3.5" />
              <span>News</span>
            </button>

            {/* Community Videos Shortcut */}
            <button
              type="button"
              onClick={onOpenVideos}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'videos'
                  ? 'bg-white text-[#1D4ED8]'
                  : 'bg-blue-800/70 hover:bg-blue-800 text-white'
              }`}
              title="Watch Wordspring Reels & Updates"
            >
              <Video className="w-3.5 h-3.5 text-amber-300" />
              <span>Videos</span>
            </button>

            {/* Orders Shortcut (Desktop) */}
            {onOpenOrders && (
              <button
                type="button"
                onClick={onOpenOrders}
                className={`hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'orders'
                    ? 'bg-white text-[#1D4ED8]'
                    : 'bg-blue-800/70 hover:bg-blue-800 text-white'
                }`}
                title="Spring Market Orders & Escrow"
              >
                <Package className="w-3.5 h-3.5 text-emerald-300" />
                <span>Orders</span>
              </button>
            )}

            {/* Wallet & Ads Shortcut */}
            <button
              type="button"
              onClick={onOpenWallet || onOpenProfile}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'profile'
                  ? 'bg-white text-[#1D4ED8]'
                  : 'bg-blue-800/70 hover:bg-blue-800 text-white'
              }`}
              title="Open Wallet & Member Promotions"
            >
              <Wallet className="w-3.5 h-3.5 text-emerald-300" />
              <span className="hidden sm:inline">Wallet</span>
            </button>

            {/* Notifications Button */}
            <button
              type="button"
              onClick={onOpenNotifications}
              className="relative p-2 sm:px-2.5 sm:py-1.5 rounded-xl bg-blue-800/80 hover:bg-blue-800 text-white text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer shrink-0"
              title="Notifications"
              aria-label="View notifications"
            >
              <Bell className="w-4 h-4 text-amber-300" />
              {unreadNotificationsCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] px-1.5 py-0.5 text-[10px] font-bold bg-[#DC2626] text-white rounded-full shadow-xs tabular-nums">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            <PWAInstallButton />

            {/* Post Action Button (+) */}
            <button
              type="button"
              onClick={onOpenPostChoice}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-[#1D4ED8] hover:bg-blue-50 font-bold text-xs sm:text-sm shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
              aria-label="Post an item or video"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span className="hidden xs:inline">Post</span>
            </button>

            {/* Authenticated Profile Avatar OR Sign In Button when unregistered */}
            {isSignedIn ? (
              <button
                type="button"
                onClick={onOpenProfile}
                className="relative flex items-center gap-2 p-1 sm:pl-1.5 sm:pr-2.5 rounded-xl hover:bg-blue-800/70 transition cursor-pointer shrink-0"
                title="My Member Profile, Wallet & Ads"
                aria-label="Open Member Profile"
              >
                <div className="relative">
                  {profile.avatarUrl ? (
                    <img
                      src={optimizeCloudinaryImageUrl(profile.avatarUrl, { width: 120 })}
                      alt={profile.name}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-full object-cover border-2 border-white/80"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-blue-900/80 border-2 border-white/80 flex items-center justify-center">
                      <User className="w-4 h-4 text-white" />
                    </div>
                  )}
                  <span
                    className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full border border-white ${
                      isFree ? 'bg-emerald-400' : 'bg-red-500'
                    }`}
                  />
                </div>
                <div className="hidden xl:block text-left text-xs leading-tight min-w-0">
                  <span className="font-bold text-white block truncate max-w-[110px]">
                    {profile.name}
                  </span>
                  <span className="text-[10px] text-blue-200 block truncate max-w-[110px]">
                    {statusSubtitle}
                  </span>
                </div>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenGmailPrompt || onOpenProfile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-900 font-extrabold text-xs sm:text-sm shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
                title="Sign in to Spring Market"
                aria-label="Sign In"
              >
                <LogIn className="w-4 h-4 stroke-[2.5]" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};

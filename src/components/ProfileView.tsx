import React, { useRef, useState } from 'react';
import {
  ShieldCheck,
  MapPin,
  Phone,
  Mail,
  Film,
  ShoppingBag,
  MessageCircle,
  UserCog,
  LogOut,
  BellRing,
  Wallet,
  Megaphone,
  Camera,
  Loader2,
  User,
  Settings,
} from 'lucide-react';
import { StudentProfile, Listing, CampusVideo, AvailabilityStatus, CampusAd } from '../types';
import { WalletSection } from './WalletSection';
import { ProfileAdsSection } from './ProfileAdsSection';
import { ProfileSettingsSection } from './ProfileSettingsSection';
import { uploadCampusMediaFile } from '../utils/mediaUpload';
import { optimizeCloudinaryImageUrl } from '../utils/cloudinaryMedia';
import { OptimizedImage } from './OptimizedImage';
import { VideoThumbnail } from './VideoThumbnail';
import { ThemePreference } from '../utils/themePrefs';
import { getLevelDisplayLabel, getZoneDisplayLabel } from '../utils/marketplace';
import type { BackendAuthSuccessPayload } from '../utils/authValidation';

export type ProfileSubPage = 'listings' | 'wallet' | 'services' | 'settings';

interface ProfileViewProps {
  profile: StudentProfile;
  onUpdateAvailability: (status: AvailabilityStatus) => void;
  myListings: Listing[];
  myVideos: CampusVideo[];
  onSelectListing: (listing: Listing) => void;
  onSelectVideo: (video: CampusVideo, openComments?: boolean) => void;
  onOpenPostChoice: () => void;
  onSignInGoogle?: () => void;
  onBackendAuthenticated?: (payload: BackendAuthSuccessPayload) => Promise<void> | void;
  onOpenCompleteRegistration?: () => void;
  onSignOutGoogle?: () => void;
  onAdCreated?: (ad: CampusAd, boostedListingId?: string) => void;
  onUpdateAvatar?: (avatarUrl: string, publicId?: string) => void;
  onBalanceSynced?: (balanceNaira: number) => void;
  onDeleteAccount?: () => Promise<void>;
  onClearOfflineCache?: () => Promise<number> | number;
  themePreference?: ThemePreference;
  onChangeThemePreference?: (pref: ThemePreference) => void;
  activePage?: ProfileSubPage;
  onChangePage?: (page: ProfileSubPage) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profile,
  onUpdateAvailability,
  myListings,
  myVideos,
  onSelectListing,
  onSelectVideo,
  onOpenPostChoice,
  onSignInGoogle,
  onBackendAuthenticated,
  onOpenCompleteRegistration,
  onSignOutGoogle,
  onAdCreated,
  onUpdateAvatar,
  onBalanceSynced,
  onDeleteAccount,
  onClearOfflineCache,
  themePreference = 'light',
  onChangeThemePreference,
  activePage,
  onChangePage,
}) => {
  const [internalPage, setInternalPage] = useState<ProfileSubPage>('listings');
  const [walletRefreshTrigger, setWalletRefreshTrigger] = useState(0);
  const [isUpdatingAvatar, setIsUpdatingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarError(null);
    setIsUpdatingAvatar(true);
    try {
      const uploaded = await uploadCampusMediaFile(file, 'avatar', {
        allowDataUrlFallback: true,
      });
      if (uploaded.mediaType !== 'image') {
        throw new Error('Please choose an image file (JPG, PNG, or WEBP) for your avatar.');
      }
      onUpdateAvatar?.(uploaded.url, uploaded.publicId);
    } catch (err: any) {
      setAvatarError(err?.message || 'Could not upload profile photo from your phone.');
    } finally {
      setIsUpdatingAvatar(false);
      e.target.value = '';
    }
  };
  const currentPage = activePage ?? internalPage;
  const setCurrentPage = (page: ProfileSubPage) => {
    setInternalPage(page);
    onChangePage?.(page);
  };
  const isFree = profile.availability === 'Free Now';
  const isSignedIn = Boolean(profile.isGoogleSignedIn && profile.email);
  const isPartial = isSignedIn && !profile.registrationCompleted;

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 space-y-6 w-full">
      {/* Incomplete Registration Reminder Banner */}
      {isPartial && onOpenCompleteRegistration && (
        <div className="bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-start gap-2.5 min-w-0">
            <BellRing className="w-5 h-5 text-[#2A7D0E] dark:text-[#4CC417] flex-shrink-0 mt-0.5" />
            <div className="text-xs text-[#0B1340] dark:text-slate-100 leading-relaxed">
              <strong className="font-extrabold text-[#0B1340] dark:text-white block">
                Gmail Registered — Complete Your Member Registration
              </strong>
              <span>
                You signed in with <strong>{profile.email}</strong>. Add your Gender, Member Group, and Member ID whenever you&apos;re ready.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenCompleteRegistration}
            className="px-4 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs shadow-xs transition flex-shrink-0 cursor-pointer"
          >
            Complete Registration
          </button>
        </div>
      )}

      {/* Profile Card (or Sign-In Prompt when not registered) */}
      {!isSignedIn ? (
        <div className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] flex items-center justify-center">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h1 className="font-heading font-extrabold text-lg sm:text-xl text-[#0B1340] dark:text-slate-100">
              Sign in to Create Your Member Profile
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Unregistered visitors do not have a member profile yet. Sign in with Google or your member email to upload a profile picture, post products, and access your Spring Market Wallet.
            </p>
          </div>
          {onSignInGoogle && (
            <button
              type="button"
              onClick={onSignInGoogle}
              className="px-5 py-3 rounded-2xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] font-bold text-sm shadow-sm transition inline-flex items-center gap-2 cursor-pointer"
            >
              <Mail className="w-4 h-4" />
              <span>Sign In to Spring Market</span>
            </button>
          )}
        </div>
      ) : (
      <div className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs overflow-hidden">
        {/* Banner Top Accent in Midnight Navy & Church Logo Gradient */}
        <div className="h-20 sm:h-24 bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] relative">
          <div className="h-1 bg-[#4CC417]" />
          <div className="absolute top-3 left-4 right-4 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              {isSignedIn && onSignInGoogle && (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-[10px] font-bold backdrop-blur-md transition cursor-pointer"
                >
                  <UserCog className="w-3.5 h-3.5" />
                  <span>Switch Real Gmail</span>
                </button>
              )}
              {isSignedIn && onSignOutGoogle && (
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-[10px] font-bold backdrop-blur-md transition cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>

            <div className="ml-auto flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-white text-[10px] font-bold backdrop-blur-md">
              <ShieldCheck
                className={`w-3.5 h-3.5 ${
                  profile.registrationCompleted
                    ? 'text-[#6BE33A]'
                    : isPartial
                    ? 'text-[#6BE33A]'
                    : 'text-white/80'
                }`}
              />
              <span>
                {profile.registrationCompleted
                  ? 'Verified Member ID'
                  : isPartial
                  ? 'Gmail Registered (Incomplete)'
                  : 'Guest Mode'}
              </span>
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6 pt-0">
          {/* Avatar overlapping banner cleanly; Name & Status cleanly inside white box */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex items-start sm:items-end gap-3.5 min-w-0 flex-1">
              <div className="-mt-10 sm:-mt-12 relative flex-shrink-0 z-10">
                {profile.avatarUrl ? (
                  <img
                    src={optimizeCloudinaryImageUrl(profile.avatarUrl, { width: 240 })}
                    alt={profile.name}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-20 h-20 sm:w-22 sm:h-22 rounded-2xl object-cover border-4 border-white dark:border-[#0B1340] shadow-md bg-white dark:bg-[#14205C]"
                  />
                ) : (
                  <div className="w-20 h-20 sm:w-22 sm:h-22 rounded-2xl border-4 border-white dark:border-[#0B1340] shadow-md bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] flex items-center justify-center">
                    <User className="w-9 h-9" />
                  </div>
                )}
                {onUpdateAvatar && (
                  <>
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*"
                      aria-label="Choose profile photo from phone"
                      onChange={handleAvatarFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={isUpdatingAvatar}
                      onClick={() => {
                        if (!isSignedIn) {
                          onUpdateAvatar('');
                          return;
                        }
                        avatarInputRef.current?.click();
                      }}
                      aria-label="Add or change profile photo from phone"
                      title="Upload profile photo from phone"
                      className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] border-2 border-white dark:border-[#0B1340] shadow-md flex items-center justify-center transition active:scale-95 cursor-pointer disabled:opacity-60"
                    >
                      {isUpdatingAvatar ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </>
                )}
                <span
                  className={`absolute top-1 right-1 w-3.5 h-3.5 rounded-full border-2 border-white dark:border-[#0B1340] ${
                    !isSignedIn
                      ? 'bg-slate-400'
                      : isFree
                      ? 'bg-[#4CC417]'
                      : 'bg-[#DC2626]'
                  }`}
                />
              </div>

              <div className="min-w-0 flex-1 pt-2.5 sm:pt-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-heading font-extrabold text-lg sm:text-xl text-[#0B1340] dark:text-slate-100 leading-snug break-words">
                    {isSignedIn ? profile.name : 'Guest Member'}
                  </h1>
                  {isSignedIn && profile.gender ? (
                    <span className="px-2 py-0.5 rounded-full bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] border border-[#C6D2EC] dark:border-[#24368A] text-[10px] font-bold">
                      {profile.gender}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 font-semibold mt-0.5 break-words">
                  {profile.registrationCompleted
                    ? `${profile.department} • ${getLevelDisplayLabel(profile.level)}`
                    : isSignedIn
                    ? 'Gmail registered • Add Gender, Group & Member ID anytime'
                    : 'Browsing as guest — sign in with your real Gmail'}
                </p>
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 break-all">
                  Member ID: {profile.matricNumber || 'Not added yet'}
                </p>
              </div>
            </div>

            {!isSignedIn && onSignInGoogle ? (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="px-4 py-2.5 rounded-2xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] font-bold text-xs sm:text-sm shadow-sm transition flex items-center gap-2 self-start sm:self-end cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>Sign in with your Real Gmail</span>
              </button>
            ) : (
              /* Availability Status Toggle Switch */
              <div className="bg-slate-50 dark:bg-[#14205C] p-2 rounded-2xl border border-slate-200 dark:border-[#24368A] flex-shrink-0 self-start sm:self-end">
                <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-300 uppercase tracking-wider mb-1">
                  My Live Status:
                </span>
                <div className="inline-flex rounded-xl bg-slate-200 dark:bg-[#080E30] p-0.5">
                  <button
                    type="button"
                    onClick={() => onUpdateAvailability('Free Now')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      isFree
                        ? 'bg-[#4CC417] text-[#0B1340] shadow-xs font-extrabold'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${isFree ? 'bg-[#0B1340]' : 'bg-white'} animate-pulse`} />
                    <span>Free Now</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdateAvailability('In Lecture Hall')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      !isFree
                        ? 'bg-[#DC2626] text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-white" />
                    <span>In Service</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {avatarError && (
            <p className="mt-3 text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl px-3 py-2">
              {avatarError}
            </p>
          )}

          {/* Location, Gmail & Contact Info */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-4 mt-4 border-t border-slate-100 dark:border-[#1E2E7A]">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 min-w-0">
              <Mail className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0" />
              <span className="truncate">
                Gmail:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {profile.email || 'Not signed in yet'}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 min-w-0">
              <MapPin className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0" />
              <span className="truncate">
                Location:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {profile.roomNumber
                    ? `${getZoneDisplayLabel(profile.hostelZone)} (${profile.roomNumber})`
                    : 'Not added yet'}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400 min-w-0">
              <Phone className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A] flex-shrink-0" />
              <span className="truncate">
                Phone:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {profile.phone || 'Not added yet'}
                </strong>
              </span>
            </div>
          </div>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-3 gap-2.5 pt-4 mt-3 border-t border-slate-100 dark:border-[#1E2E7A] text-center">
            <div className="p-2.5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A]">
              <span className="block font-heading font-black text-base text-[#0B1340] dark:text-white tabular-nums">
                {myListings.length}
              </span>
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase">
                My Listings
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60">
              <span className="block font-heading font-black text-base text-[#2A7D0E] dark:text-[#6BE33A] tabular-nums">
                {myVideos.length}
              </span>
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase">
                Wordspring Videos
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A]">
              <span className="block font-heading font-black text-base text-[#0B1340] dark:text-[#6BE33A] tabular-nums">
                4.7 ★
              </span>
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase">
                Seller Score
              </span>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Sub-Page Switcher inside Profile */}
      <div
        role="tablist"
        aria-label="Profile pages"
        className="bg-white dark:bg-[#0B1340] p-1.5 rounded-2xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs flex items-center gap-1.5 overflow-x-auto no-scrollbar"
      >
        <button
          type="button"
          role="tab"
          aria-selected={currentPage === 'listings'}
          onClick={() => setCurrentPage('listings')}
          className={`flex-1 min-w-fit min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
            currentPage === 'listings'
              ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-[#14205C]'
          }`}
        >
          <ShoppingBag className="w-4 h-4 flex-shrink-0" />
          <span>My Products &amp; Videos</span>
          <span
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
              currentPage === 'listings'
                ? 'bg-white/20 dark:bg-[#0B1340]/20 text-white dark:text-[#0B1340]'
                : 'bg-slate-100 dark:bg-[#14205C] text-slate-600 dark:text-slate-300'
            }`}
          >
            {myListings.length + myVideos.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={currentPage === 'wallet'}
          onClick={() => setCurrentPage('wallet')}
          className={`flex-1 min-w-fit min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
            currentPage === 'wallet'
              ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-[#14205C]'
          }`}
        >
          <Wallet className="w-4 h-4 flex-shrink-0" />
          <span>Wallet</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={currentPage === 'services'}
          onClick={() => setCurrentPage('services')}
          className={`flex-1 min-w-fit min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
            currentPage === 'services'
              ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-[#14205C]'
          }`}
        >
          <Megaphone className="w-4 h-4 flex-shrink-0" />
          <span>Special Services &amp; Ads</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={currentPage === 'settings'}
          onClick={() => setCurrentPage('settings')}
          className={`flex-1 min-w-fit min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
            currentPage === 'settings'
              ? 'bg-[#0B1340] dark:bg-[#4CC417] text-white dark:text-[#0B1340] shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-[#14205C]'
          }`}
        >
          <Settings className="w-4 h-4 flex-shrink-0" />
          <span>Settings</span>
        </button>
      </div>

      {/* Page 1: My Listed Products & Posted Campus Videos */}
      {currentPage === 'listings' && (
        <div role="tabpanel" aria-label="My Products and Videos" className="space-y-6">
          {/* My Active Listings on Campus */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-extrabold text-base text-[#0B1340] dark:text-slate-100 flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A]" />
                <span>My Listed Products &amp; Services</span>
              </h2>
              <button
                type="button"
                onClick={onOpenPostChoice}
                className="text-xs font-bold text-[#2A7D0E] dark:text-[#6BE33A] hover:underline cursor-pointer"
              >
                + Post New Item
              </button>
            </div>

            {myListings.length === 0 ? (
              <div className="p-6 text-center bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] text-xs text-slate-500 dark:text-slate-400">
                You haven&apos;t listed any services or items for sale yet.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {myListings.map((listing) => (
                  <div
                    key={listing.id}
                    onClick={() => onSelectListing(listing)}
                    className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] hover:border-[#4CC417] p-2.5 cursor-pointer shadow-2xs transition"
                  >
                    <OptimizedImage
                      src={listing.imageUrl}
                      alt={listing.title}
                      cloudinaryWidth={480}
                      wrapperClassName="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 dark:bg-[#14205C] mb-2"
                      className="w-full h-full object-cover"
                    />
                    <span className="font-bold text-xs text-[#0B1340] dark:text-slate-100 line-clamp-1 block">
                      {listing.title}
                    </span>
                    <span className="text-xs font-black text-[#2A7D0E] dark:text-[#6BE33A] block mt-0.5 tabular-nums">
                      ₦{listing.price.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* My Posted Wordspring Videos */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-heading font-extrabold text-base text-[#0B1340] dark:text-slate-100 flex items-center gap-2">
                <Film className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />
                <span>My Posted Church Videos</span>
              </h2>
              <button
                type="button"
                onClick={onOpenPostChoice}
                className="text-xs font-bold text-[#2A7D0E] dark:text-[#6BE33A] hover:underline cursor-pointer"
              >
                + Post New Video
              </button>
            </div>

            {myVideos.length === 0 ? (
              <div className="p-6 text-center bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] text-xs text-slate-500 dark:text-slate-400">
                You haven&apos;t shared any church videos today.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {myVideos.map((video) => (
                  <div
                    key={video.id}
                    onClick={() => onSelectVideo(video, false)}
                    className="bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] hover:border-[#4CC417] p-2.5 cursor-pointer shadow-2xs transition flex flex-col"
                  >
                    <div className="relative aspect-[9/14] rounded-xl overflow-hidden mb-1.5">
                      <VideoThumbnail
                        videoUrl={video.videoUrl}
                        thumbnailUrl={video.thumbnailUrl}
                        alt={video.title}
                        width={360}
                        wrapperClassName="relative w-full h-full bg-[#0B1340]"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-1 right-1 text-[9px] font-bold bg-[#0B1340]/85 text-[#6BE33A] px-1.5 py-0.5 rounded">
                        {video.activityType}
                      </span>
                    </div>
                    <span className="font-bold text-xs text-[#0B1340] dark:text-slate-100 line-clamp-1 block">
                      {video.title}
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      {video.likes} likes • {video.comments.length}{' '}
                      {video.comments.length === 1 ? 'comment' : 'comments'} • {video.timestamp}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectVideo(video, true);
                      }}
                      className="mt-2 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#DCE4F7] dark:hover:bg-[#1D2B6F] text-[#0B1340] dark:text-[#6BE33A] font-bold text-[11px] transition cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>
                        View Comments ({video.comments.length})
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Page 2: Spring Market Naira Wallet & Add Money */}
      {currentPage === 'wallet' && (
        <div role="tabpanel" aria-label="Spring Market Wallet">
          <WalletSection
            profile={profile}
            onSignInGoogle={onSignInGoogle}
            onBackendAuthenticated={onBackendAuthenticated}
            refreshTrigger={walletRefreshTrigger}
            onBalanceSynced={onBalanceSynced}
          />
        </div>
      )}

      {/* Page 3: Special Services — Student Advertisement & Payment to Supa Admin */}
      {currentPage === 'services' && (
        <div role="tabpanel" aria-label="Special Services and Advertisements">
          <ProfileAdsSection
            profile={profile}
            myListings={myListings}
            onAdCreated={onAdCreated}
            onWalletUpdated={() => setWalletRefreshTrigger((c) => c + 1)}
          />
        </div>
      )}

      {/* Page 4: Settings — Theme, Account Details, Audio/Push, Cache, Log Out & Delete Account */}
      {currentPage === 'settings' && (
        <div role="tabpanel" aria-label="Profile Settings">
          <ProfileSettingsSection
            profile={profile}
            themePreference={themePreference}
            onChangeThemePreference={onChangeThemePreference || (() => {})}
            onUpdateAvailability={onUpdateAvailability}
            onOpenEditProfile={onOpenCompleteRegistration}
            onSignInGoogle={onSignInGoogle}
            onSignOutGoogle={onSignOutGoogle}
            onDeleteAccount={onDeleteAccount}
            onClearOfflineCache={onClearOfflineCache}
          />
        </div>
      )}
    </div>
  );
};

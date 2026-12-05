import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Megaphone,
  TrendingUp,
  Image as ImageIcon,
  Upload,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ensureAuthenticatedSupabaseUid,
  getSupabaseAccessToken,
  isTrustedMediaHttpsUrl,
  supabase,
  createIdempotencyKey,
} from '../lib/supabase';
import { CampusAd, Listing, StudentProfile } from '../types';
import { uploadCampusMediaFile } from '../utils/mediaUpload';
import {
  buildPaginationRange,
  formatFriendlyRpcError,
  getCloudinaryVideoPosterUrl,
  isLegacyAdMediaUrlRpcError,
  isMissingRpcSchemaCacheError,
  optimizeCloudinaryImageUrl,
  optimizeCloudinaryVideoUrl,
} from '../utils/cloudinaryMedia';
import {
  computeDailyAdCostNaira,
  mapSupabaseAdToCampusAd,
  SupabaseAdRow,
} from '../utils/supabaseMappers';

interface ProfileAdsSectionProps {
  profile: StudentProfile;
  myListings: Listing[];
  onAdCreated?: (ad: CampusAd, boostedListingId?: string) => void;
  onWalletUpdated?: () => void;
}

type AdPackageOption = 'first_list' | 'media_ad';

const DURATION_OPTIONS = [1, 3, 7, 14, 30] as const;

export const ProfileAdsSection: React.FC<ProfileAdsSectionProps> = ({
  profile,
  myListings,
  onAdCreated,
  onWalletUpdated,
}) => {
  const [adType, setAdType] = useState<AdPackageOption>('media_ad');
  const [selectedListingId, setSelectedListingId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [durationDays, setDurationDays] = useState<number>(3);
  const [targetProductOrLink, setTargetProductOrLink] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [myAds, setMyAds] = useState<CampusAd[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!selectedListingId && myListings.length > 0) {
      setSelectedListingId(myListings[0].id);
    }
  }, [myListings, selectedListingId]);

  // Matches submit_paid_ad SQL RPC (₦1,000/day)
  const computedAmountNaira = computeDailyAdCostNaira(durationDays);

  const adIdempotencyKeyRef = React.useRef<string>(createIdempotencyKey());

  const loadMyAds = useCallback(async () => {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const uid = sessionData.session?.user?.id;
      if (!uid) {
        setMyAds([]);
        return;
      }

      const { from, to } = buildPaginationRange(0);
      const { data, error } = await supabase
        .from('ads')
        .select('id, advertiser_id, title, caption, media_type, media_url, target_link, duration_days, amount_paid, status, rejection_reason, starts_at, ends_at, created_at')
        .eq('advertiser_id', uid)
        .order('created_at', { ascending: false })
        .range(from, to);

      if (!error && Array.isArray(data)) {
        setMyAds(data.map((row) => mapSupabaseAdToCampusAd(row as SupabaseAdRow)));
      }
    } catch {
      // ignore passive load failure
    }
  }, []);

  useEffect(() => {
    void loadMyAds();
  }, [loadMyAds, profile.email, profile.isGoogleSignedIn]);

  const handleSelectPackage = (pkg: AdPackageOption) => {
    setAdType(pkg);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleMediaFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setIsUploadingMedia(true);
    try {
      const uploaded = await uploadCampusMediaFile(file, 'ad');
      setMediaUrl(uploaded.url);
      setMediaType(uploaded.mediaType);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not upload media file.');
    } finally {
      setIsUploadingMedia(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const authenticatedUid = await ensureAuthenticatedSupabaseUid();
    if (!authenticatedUid) {
      setErrorMsg('Please sign in to your Spring Market Wallet above before submitting a paid ad.');
      return;
    }

    const selectedListing = myListings.find((l) => l.id === selectedListingId);
    const resolvedTitle =
      title.trim() ||
      (adType === 'first_list' && selectedListing ? `First-List Boost: ${selectedListing.title}` : '');

    if (resolvedTitle.length < 3) {
      setErrorMsg('Please enter an advertisement headline (min 3 characters).');
      return;
    }
    if (description.trim().length < 5) {
      setErrorMsg('Please enter a short caption or note for Market Admin (min 5 chars).');
      return;
    }

    const candidateUrl = mediaUrl.trim();
    if (!isTrustedMediaHttpsUrl(candidateUrl)) {
      setErrorMsg(
        'Please upload your ad image or video using "Upload Image / Video" (or paste a valid Cloudinary / Spring Market Storage HTTPS URL).'
      );
      return;
    }

    const resolvedTargetLink =
      targetProductOrLink.trim() ||
      (adType === 'first_list' && selectedListing ? selectedListing.title : '');

    setIsSubmitting(true);
    try {
      const rpcBasePayload = {
        p_title: resolvedTitle,
        p_caption: description.trim(),
        p_media_type: mediaType,
        p_media_url: candidateUrl,
        p_target_link: resolvedTargetLink,
        p_duration_days: durationDays,
      };

      let adRow: SupabaseAdRow | null = null;

      const submitViaServerFallback = async (rpcErrorMessage?: string): Promise<SupabaseAdRow | null> => {
        const token = await getSupabaseAccessToken();
        const serverRes = await fetch('/api/supabase/submit-paid-ad', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            title: resolvedTitle,
            caption: description.trim(),
            mediaType,
            mediaUrl: candidateUrl,
            targetLink: resolvedTargetLink,
            durationDays,
            idempotencyKey: adIdempotencyKeyRef.current,
          }),
        });
        const serverData: any = await serverRes.json().catch(() => null);
        if (serverRes.ok && serverData?.success && serverData?.ad) {
          return serverData.ad as SupabaseAdRow;
        }
        setErrorMsg(
          formatFriendlyRpcError(
            serverData?.error || rpcErrorMessage,
            'Could not submit paid ad. Ensure your Spring Market Wallet has enough balance.'
          )
        );
        return null;
      };

      // 1. Try canonical 7-argument idempotent RPC
      const primaryRpc = await supabase.rpc('submit_paid_ad', {
        ...rpcBasePayload,
        p_idempotency_key: adIdempotencyKeyRef.current,
      });

      if (!primaryRpc.error && primaryRpc.data) {
        adRow = primaryRpc.data as SupabaseAdRow;
      } else if (isLegacyAdMediaUrlRpcError(primaryRpc.error?.message)) {
        adRow = await submitViaServerFallback(primaryRpc.error?.message);
        if (!adRow) return;
      } else if (isMissingRpcSchemaCacheError(primaryRpc.error?.message, 'submit_paid_ad')) {
        // 2. Fallback to legacy 6-argument RPC (if 04/07 SQL migration has not been applied yet)
        const legacyRpc = await supabase.rpc('submit_paid_ad', rpcBasePayload);
        if (!legacyRpc.error && legacyRpc.data) {
          adRow = legacyRpc.data as SupabaseAdRow;
        } else if (
          isMissingRpcSchemaCacheError(legacyRpc.error?.message, 'submit_paid_ad') ||
          isLegacyAdMediaUrlRpcError(legacyRpc.error?.message)
        ) {
          // 3. Fallback to verified server endpoint when Supabase RPC is stale/missing or rejects Campus Storage URLs
          adRow = await submitViaServerFallback(legacyRpc.error?.message || primaryRpc.error?.message);
          if (!adRow) return;
        } else {
          setErrorMsg(
            formatFriendlyRpcError(
              legacyRpc.error?.message,
              'Could not submit paid ad. Ensure your Spring Market Wallet has enough balance.'
            )
          );
          return;
        }
      } else {
        setErrorMsg(
          formatFriendlyRpcError(
            primaryRpc.error?.message,
            'Could not submit paid ad. Ensure your Spring Market Wallet has enough balance.'
          )
        );
        return;
      }

      if (!adRow) {
        setErrorMsg('Could not submit paid ad. Ensure your Spring Market Wallet has enough balance.');
        return;
      }

      adIdempotencyKeyRef.current = createIdempotencyKey();
      const createdAd: CampusAd = {
        ...mapSupabaseAdToCampusAd(adRow),
        adType,
        advertiserName: profile.name,
        advertiserDepartment: `${profile.department} ${profile.level}`,
      };

      setMyAds((prev) => [createdAd, ...prev]);
      setTitle('');
      setDescription('');
      setTargetProductOrLink('');
      setMediaUrl('');
      setSuccessMsg(
        `Paid ₦${createdAd.amountNaira.toLocaleString('en-NG')} to Market Admin! Status: Pending Approval (100% auto-refunded if rejected).`
      );
      onAdCreated?.(createdAd, adType === 'first_list' ? selectedListing?.id : undefined);
      onWalletUpdated?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error submitting paid ad.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStatusBadge = (status: CampusAd['status']) => {
    if (status === 'approved' || status === 'active') {
      return (
        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A]">
          Approved &amp; Live
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300">
          Rejected (Refunded)
        </span>
      );
    }
    if (status === 'expired') {
      return (
        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#14205C] text-slate-600 dark:text-slate-400">
          Expired
        </span>
      );
    }
    return (
      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-slate-200">
        Pending Approval
      </span>
    );
  };

  return (
    <section
      aria-label="Advertise and Pay Market Admin"
      className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-b border-[#4CC417]/40 text-white flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
            <Megaphone className="w-5 h-5 text-[#6BE33A]" />
          </div>
          <div>
            <h2 className="font-heading font-extrabold text-base text-white">
              Advertise &amp; Pay Market Admin
            </h2>
            <p className="text-[11px] text-white/80">
              ₦1,000/day • Approved by Market Admin — rejected ads refund 100% automatically to your wallet
            </p>
          </div>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Package Options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleSelectPackage('media_ad')}
            className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
              adType === 'media_ad'
                ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 border-[#4CC417] ring-2 ring-[#4CC417]/25'
                : 'bg-slate-50 dark:bg-[#080E30] border-slate-200 dark:border-[#1E2E7A] hover:border-slate-300 dark:hover:border-[#24368A]'
            }`}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <ImageIcon className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />
              <span className="text-xs font-black text-[#2A7D0E] dark:text-[#6BE33A] tabular-nums">₦1,000/day</span>
            </div>
            <p className="font-bold text-xs text-[#0B1340] dark:text-slate-100">Spring Market Video / Image Ad</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Upload promo flyer or video from your device for Market Admin approval
            </p>
          </button>

          <button
            type="button"
            onClick={() => handleSelectPackage('first_list')}
            className={`p-3.5 rounded-2xl border text-left transition cursor-pointer ${
              adType === 'first_list'
                ? 'bg-[#EEF2FB] dark:bg-[#14205C] border-[#0B1340] dark:border-[#4CC417] ring-2 ring-[#0B1340]/15 dark:ring-[#4CC417]/25'
                : 'bg-slate-50 dark:bg-[#080E30] border-slate-200 dark:border-[#1E2E7A] hover:border-slate-300 dark:hover:border-[#24368A]'
            }`}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <TrendingUp className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A]" />
              <span className="text-xs font-black text-[#0B1340] dark:text-[#6BE33A] tabular-nums">₦1,000/day</span>
            </div>
            <p className="font-bold text-xs text-[#0B1340] dark:text-slate-100">First-List Product Boost</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Promote your product at the top of Spring Market once approved
            </p>
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-3.5 bg-slate-50 dark:bg-[#080E30] p-4 rounded-2xl border border-slate-200 dark:border-[#1E2E7A]">
          {adType === 'first_list' && (
            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Select Product to Feature First
              </label>
              {myListings.length > 0 ? (
                <select
                  value={selectedListingId}
                  onChange={(e) => setSelectedListingId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl font-semibold"
                >
                  {myListings.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title} — ₦{l.price.toLocaleString('en-NG')}
                    </option>
                  ))}
                </select>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-white dark:bg-[#14205C] px-3 py-2 rounded-xl border border-slate-200 dark:border-[#24368A]">
                  Post a product first or enter a custom promotion title &amp; target link below.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Campaign Headline *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  adType === 'first_list'
                    ? 'e.g. Pin Fresh Puff-Puff Pack to Top of Spring Market'
                    : 'e.g. Wordspring Catering & Bespoke Tailoring Promo'
                }
                className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Duration (Days) *
              </label>
              <select
                value={durationDays}
                onChange={(e) => setDurationDays(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs font-bold bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl tabular-nums focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
              >
                {DURATION_OPTIONS.map((days) => (
                  <option key={days} value={days}>
                    {days} {days === 1 ? 'Day' : 'Days'} — ₦
                    {computeDailyAdCostNaira(days).toLocaleString('en-NG')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Target Product / WhatsApp or Pickup Link (Optional)
            </label>
            <input
              type="text"
              value={targetProductOrLink}
              onChange={(e) => setTargetProductOrLink(e.target.value)}
              placeholder="e.g. Wordspring Welcome Desk or product link"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Caption / Message for Admin &amp; Members *
            </label>
            <textarea
              rows={2}
              required
              minLength={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe what you are advertising..."
              className="w-full px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
            />
          </div>

          {/* Upload Image or Video */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label htmlFor="ad-media-url" className="text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Upload Promo Flyer or Video *
              </label>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploadingMedia}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0B1340] hover:bg-[#EEF2FB] dark:hover:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] border border-[#C6D2EC] dark:border-[#24368A] text-xs font-bold cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{isUploadingMedia ? 'Uploading...' : 'Upload Image / Video'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
                onChange={handleMediaFileChange}
                className="hidden"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                id="ad-media-url"
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="Upload above or paste Spring Market Storage / Cloudinary URL"
                className="sm:col-span-2 px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl"
              />
              <select
                aria-label="Advertisement media type"
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value === 'video' ? 'video' : 'image')}
                className="px-3 py-2 text-xs bg-white dark:bg-[#14205C] text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-[#24368A] rounded-xl font-semibold"
              >
                <option value="image">Image / Flyer</option>
                <option value="video">Promo Video</option>
              </select>
            </div>

            {mediaUrl && (
              <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-[#24368A] bg-[#0B1340] max-w-xs">
                {mediaType === 'video' ? (
                  <video
                    src={optimizeCloudinaryVideoUrl(mediaUrl)}
                    poster={getCloudinaryVideoPosterUrl(mediaUrl)}
                    preload="metadata"
                    controls
                    className="w-full max-h-40 object-contain bg-black"
                  />
                ) : (
                  <img
                    src={optimizeCloudinaryImageUrl(mediaUrl, { width: 640 })}
                    alt="Ad attachment preview"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-full max-h-40 object-cover"
                  />
                )}
                <button
                  type="button"
                  onClick={() => setMediaUrl('')}
                  className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-black/70 text-white hover:bg-red-600 cursor-pointer"
                  aria-label="Remove attached media"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 font-semibold flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-2.5 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 text-xs text-[#2A7D0E] dark:text-[#6BE33A] font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1 flex-wrap">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Rate: ₦1,000/day × {durationDays}d = ₦{computedAmountNaira.toLocaleString('en-NG')} • Paid from Spring Market Wallet
            </span>
            <button
              type="submit"
              disabled={isSubmitting || isUploadingMedia}
              className="px-5 py-2.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs shadow-sm transition cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isSubmitting
                  ? 'Processing Payment...'
                  : `Submit & Pay ₦${computedAmountNaira.toLocaleString('en-NG')}`}
              </span>
            </button>
          </div>
        </form>

        {/* My Promotions & Approval Status */}
        {myAds.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-xs font-extrabold text-[#0B1340] dark:text-slate-200 uppercase tracking-wider">
              My Promotions &amp; Admin Payments ({myAds.length})
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A] border border-slate-200 dark:border-[#1E2E7A] rounded-2xl overflow-hidden">
              {myAds.map((ad) => (
                <div
                  key={ad.id}
                  className="px-3.5 py-2.5 bg-white dark:bg-[#0B1340] flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 dark:text-slate-100 truncate">{ad.title}</p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {ad.durationDays ? `${ad.durationDays}d` : ''} •{' '}
                      {new Date(ad.createdAt).toLocaleDateString()}
                    </p>
                    {ad.status === 'rejected' && ad.rejectionReason && (
                      <p className="text-[10px] text-red-600 dark:text-red-400 font-semibold mt-0.5 truncate">
                        Reason: {ad.rejectionReason} (Refunded to wallet)
                      </p>
                    )}
                  </div>
                  <div className="text-right flex-shrink-0 space-y-0.5">
                    <span className="font-extrabold text-[#0B1340] dark:text-slate-100 tabular-nums block">
                      ₦{ad.amountNaira.toLocaleString('en-NG')}
                    </span>
                    {renderStatusBadge(ad.status)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

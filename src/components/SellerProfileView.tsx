import React from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  MapPin,
  Phone,
  Mail,
  ShoppingBag,
  Film,
  Star,
  Play,
} from 'lucide-react';
import { Listing, CampusVideo } from '../types';
import { ListingCard } from './ListingCard';
import { optimizeCloudinaryImageUrl } from '../utils/cloudinaryMedia';
import { VideoThumbnail } from './VideoThumbnail';
import { getAvailabilityDisplayLabel, getLevelDisplayLabel } from '../utils/marketplace';

export interface SelectedSellerInfo {
  name: string;
  department: string;
  level: string;
  avatarUrl?: string;
  locationDetails?: string;
  zone?: string;
  whatsappNumber?: string;
  sellerEmail?: string;
  availability?: 'Free Now' | 'In Lecture Hall';
}

interface SellerProfileViewProps {
  seller: SelectedSellerInfo;
  listings: Listing[];
  videos: CampusVideo[];
  onBack: () => void;
  onSelectListing: (listing: Listing) => void;
  onSelectVideo: (video: CampusVideo) => void;
  onPlaceOrder: (listing: Listing) => void;
  onAddToCart?: (listing: Listing) => void;
  onChatSeller?: (listing: Listing) => void;
}

export const SellerProfileView: React.FC<SellerProfileViewProps> = ({
  seller,
  listings,
  videos,
  onBack,
  onSelectListing,
  onSelectVideo,
  onPlaceOrder,
  onAddToCart,
  onChatSeller,
}) => {
  const isFreeNow = seller.availability !== 'In Lecture Hall';
  const topRating =
    listings.length > 0
      ? (listings.reduce((acc, l) => acc + l.rating, 0) / listings.length).toFixed(1)
      : '4.9';
  const totalReviews = listings.reduce((acc, l) => acc + l.reviewCount, 0);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 space-y-6 flex-1 w-full">
      {/* Back Navigation */}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#0B1340] border border-slate-200 dark:border-[#1E2E7A] hover:bg-slate-50 dark:hover:bg-[#14205C] text-[#0B1340] dark:text-slate-200 font-bold text-xs shadow-2xs transition cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Spring Market</span>
      </button>

      {/* Seller Profile Header Card */}
      <div className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs overflow-hidden">
        <div className="h-24 bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] relative">
          <div className="h-1 bg-[#4CC417]" />
          <div className="absolute top-3 right-4 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 text-white text-[10px] font-bold backdrop-blur-md">
            <ShieldCheck className="w-3.5 h-3.5 text-[#6BE33A]" />
            <span>Wordspring Verified Seller</span>
          </div>
        </div>

        <div className="px-5 sm:px-6 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4 min-w-0">
              <div className="-mt-12 relative w-20 h-20 sm:w-24 sm:h-24 flex-shrink-0">
                {seller.avatarUrl ? (
                  <img
                    src={optimizeCloudinaryImageUrl(seller.avatarUrl, { width: 240 })}
                    alt={seller.name}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-2xl object-cover border-4 border-white dark:border-[#0B1340] shadow-md bg-white dark:bg-[#14205C]"
                  />
                ) : (
                  <div className="w-full h-full rounded-2xl bg-[#0B1340] text-white border-4 border-white dark:border-[#0B1340] shadow-md flex items-center justify-center font-heading font-black text-2xl">
                    {seller.name.charAt(0)}
                  </div>
                )}
                <span
                  className={`absolute bottom-1 right-1 w-4 h-4 rounded-full border-2 border-white dark:border-[#0B1340] ${
                    isFreeNow ? 'bg-[#4CC417]' : 'bg-[#DC2626]'
                  }`}
                />
              </div>

              <div className="min-w-0 pt-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="font-heading font-extrabold text-xl sm:text-2xl text-[#0B1340] dark:text-slate-100 leading-tight break-words">
                    {seller.name}
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      isFreeNow
                        ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A]'
                        : 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isFreeNow ? 'bg-[#2A7D0E] dark:bg-[#6BE33A]' : 'bg-red-600'
                      }`}
                    />
                    {getAvailabilityDisplayLabel(seller.availability || 'Free Now')}
                  </span>
                </div>

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-semibold mt-1">
                  {seller.department} • {getLevelDisplayLabel(seller.level)}
                </p>

                {seller.locationDetails && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-1">
                    <MapPin className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A] flex-shrink-0" />
                    <span className="truncate">{seller.locationDetails}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
              {seller.whatsappNumber && (
                <a
                  href={`tel:${seller.whatsappNumber}`}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs shadow-sm transition"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Call {seller.name.split(' ')[0]}</span>
                </a>
              )}
              {seller.sellerEmail && (
                <a
                  href={`mailto:${seller.sellerEmail}?subject=${encodeURIComponent(
                    `Spring Market Inquiry for ${seller.name}`
                  )}`}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#DCE4F7] dark:hover:bg-[#1D2B6F] text-[#0B1340] dark:text-[#6BE33A] border border-[#C6D2EC] dark:border-[#24368A] font-bold text-xs transition"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Email</span>
                </a>
              )}
            </div>
          </div>

          {/* Seller Stats */}
          <div className="grid grid-cols-3 gap-2.5 pt-4 mt-5 border-t border-slate-100 dark:border-[#1E2E7A] text-center">
            <div className="p-2.5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A]">
              <span className="block font-heading font-black text-base text-[#0B1340] dark:text-white">
                {listings.length}
              </span>
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase">
                Products &amp; Services
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60">
              <span className="block font-heading font-black text-base text-[#2A7D0E] dark:text-[#6BE33A]">
                {videos.length}
              </span>
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase">
                Church Videos
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] border border-[#C6D2EC] dark:border-[#24368A]">
              <span className="block font-heading font-black text-base text-[#0B1340] dark:text-[#6BE33A] flex items-center justify-center gap-1">
                <span>{topRating}</span>
                <Star className="w-3.5 h-3.5 fill-[#4CC417] text-[#4CC417]" />
              </span>
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300 uppercase">
                {totalReviews > 0 ? `${totalReviews} Reviews` : 'New Seller'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Seller's Products & Skills */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A]" />
          <h2 className="font-heading font-extrabold text-base sm:text-lg text-[#0B1340] dark:text-slate-100">
            Products &amp; Services by {seller.name} ({listings.length})
          </h2>
        </div>

        {listings.length === 0 ? (
          <div className="p-6 text-center bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] text-xs text-slate-500 dark:text-slate-400">
            No active listings posted by this member yet.
          </div>
        ) : (
          <div className="flex flex-wrap gap-3 sm:gap-4">
            {listings.map((item) => (
              <ListingCard
                key={item.id}
                listing={item}
                onSelect={onSelectListing}
                onPlaceOrder={onPlaceOrder}
                onAddToCart={onAddToCart}
                onChatSeller={onChatSeller}
              />
            ))}
          </div>
        )}
      </section>

      {/* Seller's Church Videos */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Film className="w-4 h-4 text-[#2A7D0E] dark:text-[#6BE33A]" />
          <h2 className="font-heading font-extrabold text-base sm:text-lg text-[#0B1340] dark:text-slate-100">
            Church Videos by {seller.name} ({videos.length})
          </h2>
        </div>

        {videos.length === 0 ? (
          <div className="p-6 text-center bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] text-xs text-slate-500 dark:text-slate-400">
            No church activity videos posted by {seller.name} yet.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4">
            {videos.map((video) => (
              <button
                key={video.id}
                type="button"
                onClick={() => onSelectVideo(video)}
                className="group bg-white dark:bg-[#0B1340] rounded-2xl border border-slate-200 dark:border-[#1E2E7A] hover:border-[#4CC417] overflow-hidden shadow-2xs hover:shadow-md transition text-left cursor-pointer"
              >
                <div className="relative aspect-[9/14] bg-[#0B1340] overflow-hidden">
                  <VideoThumbnail
                    videoUrl={video.videoUrl}
                    thumbnailUrl={video.thumbnailUrl}
                    alt={video.title}
                    width={360}
                    wrapperClassName="relative w-full h-full bg-[#0B1340]"
                    className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#060A24]/90 via-transparent to-[#0B1340]/30" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="w-10 h-10 rounded-full bg-[#4CC417]/90 backdrop-blur-md flex items-center justify-center text-[#0B1340] group-hover:scale-110 transition shadow-md">
                      <Play className="w-5 h-5 fill-[#0B1340] ml-0.5" />
                    </div>
                  </div>
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded text-[10px] font-bold bg-[#0B1340]/90 text-[#6BE33A]">
                    {video.activityType}
                  </span>
                  <div className="absolute bottom-2 left-2 right-2 text-white">
                    <span className="font-bold text-xs line-clamp-2 leading-snug block">
                      {video.title}
                    </span>
                    <span className="text-[10px] text-slate-300 block mt-0.5">
                      {video.likes} likes • {video.comments.length} comments • {video.timestamp}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

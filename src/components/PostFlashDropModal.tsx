import React, { useState, useEffect, useRef } from 'react';
import { X, Flame, Clock, MapPin, Phone, Camera, Upload, Loader2, Trash2 } from 'lucide-react';
import { FlashDrop, StudentProfile } from '../types';
import {
  calculateDiscountPercent,
  formatNaira,
  validateFlashDropPrices,
} from '../utils/marketplace';
import { ensureAuthenticatedSupabaseUid, supabase } from '../lib/supabase';
import { uploadCampusMediaFile } from '../utils/mediaUpload';
import { mapSupabaseFlashDrop, SupabaseProductRow } from '../utils/supabaseMappers';

interface PostFlashDropModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddFlashDrop: (drop: FlashDrop) => void;
  profile: StudentProfile;
}

export const PostFlashDropModal: React.FC<PostFlashDropModalProps> = ({
  isOpen,
  onClose,
  onAddFlashDrop,
  profile,
}) => {
  const [title, setTitle] = useState('');
  const [originalPrice, setOriginalPrice] = useState('');
  const [price, setPrice] = useState('');
  const [location, setLocation] = useState(
    profile.roomNumber ? `${profile.hostelZone} (${profile.roomNumber})` : ''
  );
  const [minutesLeft, setMinutesLeft] = useState('30');
  const [tag, setTag] = useState('FRESH BATCH');
  const [sellerName, setSellerName] = useState(profile.isGoogleSignedIn ? profile.name : '');
  const [whatsappNumber, setWhatsappNumber] = useState(profile.phone);
  const [imageUrl, setImageUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [isReadingImage, setIsReadingImage] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string>('');

  useEffect(() => {
    const justOpened = isOpen && !wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (!isOpen) {
      setLocalPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      return;
    }
    if (justOpened) {
      setLocation(profile.roomNumber ? `${profile.hostelZone} (${profile.roomNumber})` : '');
      setSellerName(profile.isGoogleSignedIn ? profile.name : '');
      setWhatsappNumber(profile.phone);
      setImageUrl('');
      setFileName('');
      setLocalPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      setError(null);
    }
  }, [isOpen, profile.hostelZone, profile.roomNumber, profile.name, profile.phone, profile.isGoogleSignedIn]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  if (!isOpen) return null;

  const origNum = Number(originalPrice);
  const saleNum = Number(price);
  const previewDiscount = calculateDiscountPercent(origNum, saleNum);

  const handlePhoneImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewObjectUrl = URL.createObjectURL(file);
    setLocalPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return previewObjectUrl;
    });
    setFileName(file.name);
    setIsReadingImage(true);
    setError(null);
    try {
      const uploaded = await uploadCampusMediaFile(file, 'product', {
        allowDataUrlFallback: true,
      });
      if (uploaded.mediaType !== 'image') {
        throw new Error('Please choose a valid image file (JPG, PNG, or WEBP).');
      }
      setImageUrl(uploaded.url);
      setFileName(file.name);
    } catch (err: any) {
      setLocalPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      setFileName('');
      setError(err?.message || 'Could not upload image from your phone.');
    } finally {
      setIsReadingImage(false);
      e.target.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imageUrl) {
      setError('Please choose a photo from your phone for this Flash Drop.');
      return;
    }
    if (!title.trim() || title.trim().length < 3) {
      setError('Flash drop offer title must be at least 3 characters.');
      return;
    }
    if (!location.trim() || !whatsappNumber.trim()) {
      setError('Please fill in the flash drop location and contact phone number.');
      return;
    }

    const priceCheck = validateFlashDropPrices(origNum, saleNum);
    if (!priceCheck.valid) {
      setError(priceCheck.message || 'Invalid Flash Drop pricing.');
      return;
    }

    const durationMinutes = Math.max(30, Math.min(180, Math.round(Number(minutesLeft) || 30)));
    setIsPublishing(true);
    setError(null);

    try {
      const uid = await ensureAuthenticatedSupabaseUid();
      if (!uid) {
        throw new Error(
          'Your sign-in session expired. Please sign in again before posting a Flash Drop.'
        );
      }

      const roundedOriginal = Math.round(origNum);
      const roundedFlash = Math.round(saleNum);

      const { data, error: insertError } = await supabase
        .from('products')
        .insert({
          seller_id: uid,
          title: title.trim(),
          description: `${tag.trim() || 'FLASH DROP'} • Pickup at ${location.trim()}`,
          category: 'Food & Snacks',
          price: roundedFlash,
          is_flash_drop: true,
          original_price: roundedOriginal,
          flash_price: roundedFlash,
          stock_quantity: 10,
          duration_minutes: durationMinutes,
          image_url: imageUrl,
          zone: location.trim(),
          is_active: true,
          listing_type: 'product',
        })
        .select('*')
        .single();

      if (insertError || !data) {
        throw new Error(insertError?.message || 'Could not publish Flash Drop.');
      }

      const newDrop: FlashDrop = {
        ...mapSupabaseFlashDrop(data as SupabaseProductRow, {
          id: uid,
          full_name: sellerName.trim() || profile.name,
          avatar_url: profile.avatarUrl || null,
        }),
        sellerAvatarUrl: profile.avatarUrl || undefined,
        location: location.trim(),
        whatsappNumber: whatsappNumber.trim(),
        sellerEmail: profile.email,
        tag: tag.trim() || 'FLASH DROP',
      };

      onAddFlashDrop(newDrop);
      setTitle('');
      setOriginalPrice('');
      setPrice('');
      setImageUrl('');
      setFileName('');
      setError(null);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not publish Flash Drop.');
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="relative bg-white dark:bg-[#0B1340] rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-slate-100 dark:border-[#1E2E7A] max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-b-2 border-[#4CC417] text-white px-5 py-4 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#4CC417]/20 border border-[#4CC417]/50 flex items-center justify-center">
              <Flame className="w-4 h-4 text-[#4CC417] fill-[#4CC417]" />
            </div>
            <div>
              <h2 className="font-heading font-extrabold text-lg text-white">
                Post a Wordspring Flash Drop
              </h2>
              <p className="text-xs text-white/80">
                Show the slashed original price &amp; lower Flash Drop price
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/20 text-white transition"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs font-semibold text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Phone Photo Picker (No Website Preset Images) */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A]" />
                <span>Choose Photo from Your Phone *</span>
              </span>
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">Gallery or camera</span>
            </label>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handlePhoneImageChange}
              className="hidden"
              aria-label="Choose flash drop photo from your phone"
            />

            {!imageUrl && !localPreviewUrl ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isReadingImage}
                className="w-full border-2 border-dashed border-[#C6D2EC] dark:border-[#24368A] hover:border-[#4CC417] bg-[#EEF2FB]/50 dark:bg-[#080E30] hover:bg-[#ECFBE5]/60 dark:hover:bg-[#14205C] rounded-2xl p-5 text-center cursor-pointer transition flex flex-col items-center justify-center group"
              >
                <div className="w-11 h-11 rounded-full bg-white dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] shadow-sm flex items-center justify-center mb-2 group-hover:scale-105 transition-transform">
                  {isReadingImage ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Upload className="w-5 h-5" />
                  )}
                </div>
                <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                  {isReadingImage ? 'Uploading photo...' : 'Tap to Choose Photo from Your Phone'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Select a real photo from your phone gallery or camera
                </span>
              </button>
            ) : (
              <div className="rounded-2xl border border-[#C6D2EC] dark:border-[#24368A] bg-slate-50 dark:bg-[#080E30] overflow-hidden">
                <div className="relative aspect-[16/9] bg-[#060A24]">
                  <img
                    src={localPreviewUrl || imageUrl}
                    alt="Selected phone photo"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {isReadingImage && (
                    <div className="absolute inset-0 bg-[#060A24]/60 flex items-center justify-center gap-2 text-white text-xs font-bold">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Uploading photo...</span>
                    </div>
                  )}
                </div>
                <div className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-white dark:bg-[#0B1340] border-t border-slate-200 dark:border-[#1E2E7A]">
                  <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                    {fileName || 'Phone photo selected'}
                  </span>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    <button
                      type="button"
                      disabled={isReadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#DDE6F7] dark:hover:bg-[#1D2B6F] disabled:opacity-50 text-[#0B1340] dark:text-[#6BE33A] font-bold cursor-pointer"
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      disabled={isReadingImage}
                      onClick={() => {
                        setImageUrl('');
                        setFileName('');
                        setLocalPreviewUrl((prev) => {
                          if (prev) URL.revokeObjectURL(prev);
                          return '';
                        });
                      }}
                      className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#14205C] hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-50 text-slate-600 dark:text-slate-300 hover:text-red-600 cursor-pointer"
                      aria-label="Remove selected flash drop photo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Flash Drop Offer *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Hot Puff-Puff & Zobo ready at Church Courtyard"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
            />
          </div>

          {/* Original Price (Slashed) vs Lower Flash Sale Price */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Normal Price (₦) *
              </label>
              <input
                type="number"
                value={originalPrice}
                onChange={(e) => setOriginalPrice(e.target.value)}
                placeholder="e.g. 1000"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417] font-bold"
              />
              <span className="text-[10px] text-slate-400 dark:text-slate-500">Shown slashed</span>
            </div>

            <div>
              <label className="block text-xs font-bold text-[#2A7D0E] dark:text-[#6BE33A] uppercase tracking-wider mb-1">
                Flash Price (₦) *
              </label>
              <input
                type="number"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="e.g. 600"
                className="w-full px-3.5 py-2.5 text-sm bg-[#ECFBE5]/70 dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417] font-black text-[#2A7D0E] dark:text-[#6BE33A]"
              />
              <span className="text-[10px] text-slate-400 dark:text-slate-500">Lower deal price</span>
            </div>
          </div>

          {/* Live Slashed Price Preview */}
          {previewDiscount > 0 && (
            <div className="p-2.5 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 border border-[#B9EAA5] dark:border-[#2A7D0E]/60 flex items-center justify-between text-xs">
              <div className="flex items-baseline gap-2">
                <span className="text-slate-600 dark:text-slate-300 font-semibold">Banner Preview:</span>
                <span className="font-black text-[#2A7D0E] dark:text-[#6BE33A] text-sm">
                  {formatNaira(saleNum)}
                </span>
                <span className="text-slate-400 dark:text-slate-500 line-through font-bold">
                  {formatNaira(origNum)}
                </span>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#4CC417] text-[#0B1340] font-black text-[10px]">
                -{previewDiscount}% OFF
              </span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Time Left
              </label>
              <div className="relative">
                <Clock className="w-4 h-4 text-[#0B1340] dark:text-[#6BE33A] absolute left-3 top-3" />
                <select
                  value={minutesLeft}
                  onChange={(e) => setMinutesLeft(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417] font-bold"
                >
                  <option value="30">30 mins left</option>
                  <option value="45">45 mins left</option>
                  <option value="60">1 hour left</option>
                  <option value="120">2 hours left</option>
                  <option value="180">3 hours left</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Badge Label
              </label>
              <select
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                className="w-full px-3 py-2.5 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 rounded-xl font-bold"
              >
                <option value="FRESH BATCH">FRESH BATCH</option>
                <option value="LAST PIECES">LAST PIECES</option>
                <option value="SUNDAY SPECIAL">SUNDAY SPECIAL</option>
                <option value="CHURCH PICKUP">CHURCH PICKUP</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Wordspring / Meetup Spot *
            </label>
            <div className="relative">
              <MapPin className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A] absolute left-3 top-3" />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Church Courtyard / Welcome Desk"
                className="w-full pl-8 pr-3 py-2.5 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Seller Name
              </label>
              <input
                type="text"
                value={sellerName}
                onChange={(e) => setSellerName(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Contact Phone *
              </label>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 text-[#2A7D0E] dark:text-[#6BE33A] absolute left-3 top-2.5" />
                <input
                  type="tel"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 rounded-xl"
                />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-[#1E2E7A] flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#14205C] text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPublishing || isReadingImage}
              className="px-5 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] disabled:opacity-60 text-[#0B1340] text-xs font-extrabold shadow-md transition active:scale-95 cursor-pointer"
            >
              {isPublishing ? 'Publishing...' : 'Publish Flash Drop'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

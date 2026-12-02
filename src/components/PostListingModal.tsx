import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Sparkles,
  Loader2,
  Check,
  Camera,
  Phone,
  Upload,
  Trash2,
} from 'lucide-react';
import { Listing, ListingType, CampusCategory, CampusZone, AvailabilityStatus, StudentProfile, StudentLevel } from '../types';
import { ensureAuthenticatedSupabaseUid, supabase } from '../lib/supabase';
import { uploadCampusMediaFile } from '../utils/mediaUpload';
import {
  mapSupabaseProductToListing,
  mapSupabaseSkillToListing,
  SupabaseProductRow,
  SupabaseSkillRow,
} from '../utils/supabaseMappers';
import {
  WORDSPRING_DEPARTMENTS,
  getCategoryDisplayLabel,
  getLevelDisplayLabel,
  getZoneDisplayLabel,
} from '../utils/marketplace';

interface PostListingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddListing: (listing: Listing) => void;
  profile?: StudentProfile;
}

const CATEGORIES: Exclude<CampusCategory, 'All'>[] = [
  'Food & Snacks',
  'Hair & Beauty',
  'Academic & Tech',
  'Fashion & Thrift',
  'Errands & Laundry',
];

export const PostListingModal: React.FC<PostListingModalProps> = ({
  isOpen,
  onClose,
  onAddListing,
  profile,
}) => {
  const [listingType, setListingType] = useState<ListingType>('product');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Exclude<CampusCategory, 'All'>>('Food & Snacks');
  const [price, setPrice] = useState('');
  const [sellerName, setSellerName] = useState(profile?.name || '');
  const [department, setDepartment] = useState(profile?.department || 'Business & Trades');
  const [level, setLevel] = useState<StudentLevel>(profile?.level || 'ND2');
  const [zone, setZone] = useState<Exclude<CampusZone, 'All Zones'>>('School Hostel');
  const [locationDetails, setLocationDetails] = useState(profile?.roomNumber || '');
  const [whatsappNumber, setWhatsappNumber] = useState(profile?.phone || '');
  const [description, setDescription] = useState('');
  const [roughNote, setRoughNote] = useState('');
  const [availability, setAvailability] = useState<AvailabilityStatus>('Free Now');
  const [deliveryAvailable, setDeliveryAvailable] = useState(true);
  const [uploadedImageDataUrl, setUploadedImageDataUrl] = useState<string>('');
  const [uploadedFileName, setUploadedFileName] = useState<string>('');
  const [isReadingImage, setIsReadingImage] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string>('');

  // AI Helper state
  const [isGeneratingBio, setIsGeneratingBio] = useState(false);
  const [aiSuccessMessage, setAiSuccessMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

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
    if (justOpened && profile) {
      setSellerName(profile.isGoogleSignedIn ? profile.name : '');
      setDepartment(profile.department || 'Business & Trades');
      setLevel(profile.level || 'ND2');
      setLocationDetails(profile.roomNumber || '');
      setWhatsappNumber(profile.phone || '');
      setUploadedImageDataUrl('');
      setUploadedFileName('');
      setLocalPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      setErrors({});
    }
  }, [isOpen, profile]);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) {
        URL.revokeObjectURL(localPreviewUrl);
      }
    };
  }, [localPreviewUrl]);

  if (!isOpen) return null;

  const handleMagicAiBio = async () => {
    if (!roughNote.trim() && !title.trim()) {
      setErrors((prev) => ({
        ...prev,
        roughNote: 'Please enter a rough note or title for the AI to expand!',
      }));
      return;
    }

    setIsGeneratingBio(true);
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy.roughNote;
      return copy;
    });

    try {
      const res = await fetch('/api/generate-bio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roughNote: roughNote || title,
          title,
          category,
          department,
          level,
        }),
      });

      const data = await res.json();
      if (data.success && data.bio) {
        setDescription(data.bio);
        setAiSuccessMessage(
          data.source === 'gemini'
            ? '✨ AI polished your pitch with Gemini!'
            : '✨ Generated high-converting Spring Market copy!'
        );
        setTimeout(() => setAiSuccessMessage(null), 4000);
      } else {
        throw new Error('Bio generation failed');
      }
    } catch (err) {
      console.warn('API error, using local generator:', err);
      // Client-side fallback just in case
      const localBio = `✨ ${title || 'Spring Market Spotlight'}: ${roughNote || 'Trusted Wordspring member service'}\n\n🙏 Why Wordspring Members Love This:\n• High quality & verified on Spring Market.\n• Prompt pickup at church or home cell delivery.\n• Honest community pricing.\n\n📲 Tap "${listingType === 'skill' ? 'Book Service' : 'Order Now'}" on Spring Market now!`;
      setDescription(localBio);
      setAiSuccessMessage('✨ Generated catchy Spring Market description!');
      setTimeout(() => setAiSuccessMessage(null), 4000);
    } finally {
      setIsGeneratingBio(false);
    }
  };

  const handlePhoneImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewObjectUrl = URL.createObjectURL(file);
    setLocalPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return previewObjectUrl;
    });
    setUploadedFileName(file.name);
    setIsReadingImage(true);
    try {
      const uploaded = await uploadCampusMediaFile(file, 'product', {
        allowDataUrlFallback: true,
      });
      if (uploaded.mediaType !== 'image') {
        throw new Error('Please choose a valid image file (JPG, PNG, or WEBP).');
      }
      setUploadedImageDataUrl(uploaded.url);
      setUploadedFileName(file.name);
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy.image;
        return copy;
      });
    } catch (err: any) {
      setLocalPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return '';
      });
      setUploadedFileName('');
      setErrors((prev) => ({
        ...prev,
        image: err?.message || 'Could not upload image from your phone.',
      }));
    } finally {
      setIsReadingImage(false);
      e.target.value = '';
    }
  };

  const validate = () => {
    const errs: Record<string, string> = {};
    if (!uploadedImageDataUrl) errs.image = 'Please choose a photo from your phone';
    if (!title.trim() || title.trim().length < 3) {
      errs.title = 'Title is required (min 3 characters)';
    }
    if (!price || isNaN(Number(price)) || Number(price) <= 0) {
      errs.price = 'Valid price in ₦ is required';
    }
    if (!sellerName.trim()) errs.sellerName = 'Your name is required';
    if (!locationDetails.trim()) errs.locationDetails = 'Church pickup or home cell location is required';
    if (!whatsappNumber.trim()) {
      errs.whatsappNumber = 'Contact phone number is required';
    } else if (whatsappNumber.replace(/\D/g, '').length < 10) {
      errs.whatsappNumber = 'Enter a valid Nigerian phone number (e.g. 08123456789)';
    }

    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const cleanTitle = title.trim();
    const numericPrice = Math.round(Number(price));
    const finalDescription =
      description.trim() ||
      `${cleanTitle} offered by ${sellerName.trim()} (${department}). Place your ${
        listingType === 'skill' ? 'booking' : 'order'
      } directly on Spring Market!`;

    setIsPublishing(true);
    try {
      const uid = await ensureAuthenticatedSupabaseUid();

      if (!uid) {
        throw new Error(
          'Your sign-in session expired. Please sign in again so your listing is saved permanently to the marketplace.'
        );
      }

      let createdListing: Listing;

      if (listingType === 'skill') {
        const { data, error } = await supabase
          .from('skills')
          .insert({
            provider_id: uid,
            title: cleanTitle,
            description: finalDescription,
            category,
            rate: numericPrice,
            zone,
            is_active: true,
            listing_type: 'skill',
          })
          .select('*')
          .single();

        if (error || !data) {
          throw new Error(error?.message || 'Could not publish skill to database.');
        }

        createdListing = {
          ...mapSupabaseSkillToListing(data as SupabaseSkillRow, {
            id: uid,
            full_name: sellerName.trim(),
            avatar_url: profile?.avatarUrl || null,
          }),
          department: department.trim(),
          level: level.trim(),
          locationDetails: locationDetails.trim(),
          whatsappNumber: whatsappNumber.trim(),
          availability,
          sellerEmail: profile?.email,
          imageUrl: uploadedImageDataUrl,
          deliveryAvailable,
        };
      } else {
        const { data, error } = await supabase
          .from('products')
          .insert({
            seller_id: uid,
            title: cleanTitle,
            description: finalDescription,
            category,
            price: numericPrice,
            is_flash_drop: false,
            stock_quantity: 10,
            image_url: uploadedImageDataUrl,
            zone,
            is_active: true,
            listing_type: 'product',
          })
          .select('*')
          .single();

        if (error || !data) {
          throw new Error(error?.message || 'Could not publish product to database.');
        }

        createdListing = {
          ...mapSupabaseProductToListing(data as SupabaseProductRow, {
            id: uid,
            full_name: sellerName.trim(),
            avatar_url: profile?.avatarUrl || null,
          }),
          department: department.trim(),
          level: level.trim(),
          locationDetails: locationDetails.trim(),
          whatsappNumber: whatsappNumber.trim(),
          availability,
          sellerEmail: profile?.email,
          deliveryAvailable,
        };
      }

      onAddListing(createdListing);
      setTitle('');
      setPrice('');
      setDescription('');
      setRoughNote('');
      setUploadedImageDataUrl('');
      setUploadedFileName('');
      onClose();
    } catch (err: any) {
      setErrors((prev) => ({
        ...prev,
        submit: err?.message || 'Failed to publish listing.',
      }));
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="relative bg-white dark:bg-slate-900 rounded-3xl shadow-2xl max-w-2xl w-full overflow-hidden border border-slate-100 dark:border-slate-800 max-h-[92vh] flex flex-col">
        {/* Modal Header */}
        <div className="bg-[#1D4ED8] text-white px-5 sm:px-6 py-4 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center font-bold">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="font-heading font-extrabold text-lg sm:text-xl text-white">
                Post a Product or Service
              </h2>
              <p className="text-xs text-blue-100">
                Reach Wordspring Church members &amp; families instantly
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/20 text-white transition"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 sm:p-6 space-y-5 flex-1">
          {/* Goods vs Skill Toggle */}
          <div className="bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700">
            <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2">
              What are you posting? *
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setListingType('product')}
                className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold border-2 transition cursor-pointer ${
                  listingType === 'product'
                    ? 'border-[#1D4ED8] bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                🛍️ Goods / Product (To Order)
              </button>
              <button
                type="button"
                onClick={() => setListingType('skill')}
                className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold border-2 transition cursor-pointer ${
                  listingType === 'skill'
                    ? 'border-[#1D4ED8] bg-blue-50 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                ✂️ Service / Skill (To Book)
              </button>
            </div>
          </div>

          {/* Title & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Listing Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Hot Puff-Puff & Zobo or Tailoring & Alterations"
                className={`w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] ${
                  errors.title ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'
                }`}
              />
              {errors.title && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">{errors.title}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Category *
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as Exclude<CampusCategory, 'All'>)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] font-medium"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {getCategoryDisplayLabel(c)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Price & WhatsApp Number */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Price in Naira (₦) *
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-500 dark:text-slate-400 font-bold text-sm">
                  ₦
                </span>
                <input
                  type="number"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="e.g., 1500"
                  className={`w-full pl-8 pr-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] font-bold ${
                    errors.price ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'
                  }`}
                />
              </div>
              {errors.price && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">{errors.price}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Seller Contact Phone *
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-400">
                  <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </span>
                <input
                  type="tel"
                  value={whatsappNumber}
                  onChange={(e) => setWhatsappNumber(e.target.value)}
                  placeholder="08123456789"
                  className={`w-full pl-10 pr-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] ${
                    errors.whatsappNumber ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'
                  }`}
                />
              </div>
              {errors.whatsappNumber && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">{errors.whatsappNumber}</p>
              )}
            </div>
          </div>

          {/* Seller Name & Academic Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Seller Name *
              </label>
              <input
                type="text"
                value={sellerName}
                onChange={(e) => setSellerName(e.target.value)}
                placeholder="e.g., Chidinma"
                className={`w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] ${
                  errors.sellerName ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'
                }`}
              />
              {errors.sellerName && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">{errors.sellerName}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Ministry / Group
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                {WORDSPRING_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Member Group
              </label>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as StudentLevel)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] font-bold"
              >
                <option value="ND1">{getLevelDisplayLabel('ND1')}</option>
                <option value="ND2">{getLevelDisplayLabel('ND2')}</option>
                <option value="HND1">{getLevelDisplayLabel('HND1')}</option>
                <option value="HND2">{getLevelDisplayLabel('HND2')}</option>
              </select>
            </div>
          </div>

          {/* Location & Zone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Wordspring Location Zone *
              </label>
              <select
                value={zone}
                onChange={(e) => setZone(e.target.value as Exclude<CampusZone, 'All Zones'>)}
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                <option value="School Hostel">{getZoneDisplayLabel('School Hostel')}</option>
                <option value="Main Gate">{getZoneDisplayLabel('Main Gate')}</option>
                <option value="Off-Campus Lodges">{getZoneDisplayLabel('Off-Campus Lodges')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Specific Pickup / Delivery Area *
              </label>
              <input
                type="text"
                value={locationDetails}
                onChange={(e) => setLocationDetails(e.target.value)}
                placeholder="e.g., Wordspring Welcome Desk or Grace Estate"
                className={`w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border rounded-xl focus:bg-white dark:focus:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] ${
                  errors.locationDetails ? 'border-red-500' : 'border-slate-300 dark:border-slate-700'
                }`}
              />
              {errors.locationDetails && (
                <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">
                  {errors.locationDetails}
                </p>
              )}
            </div>
          </div>

          {/* Live Availability Status Switch (Free Now vs Currently in Service) */}
          <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <span className="block text-xs font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider">
                  Live Availability Status
                </span>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Let buyers know if you can fulfill immediately or if you are serving in church
                </p>
              </div>

              {/* Status Toggle Switch */}
              <div className="inline-flex rounded-xl bg-slate-200 dark:bg-slate-900 p-1">
                <button
                  type="button"
                  onClick={() => setAvailability('Free Now')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    availability === 'Free Now'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse"></span>
                  <span>Free Now</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAvailability('In Lecture Hall')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    availability === 'In Lecture Hall'
                      ? 'bg-[#DC2626] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-white"></span>
                  <span>Currently in Service</span>
                </button>
              </div>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-700 flex items-center justify-between">
              <label
                htmlFor="delivery-checkbox"
                className="text-xs text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
              >
                I offer church pickup &amp; home cell delivery
              </label>
              <input
                id="delivery-checkbox"
                type="checkbox"
                checked={deliveryAvailable}
                onChange={(e) => setDeliveryAvailable(e.target.checked)}
                className="w-4 h-4 text-[#1D4ED8] rounded focus:ring-[#1D4ED8] cursor-pointer"
              />
            </div>
          </div>

          {/* Magic AI Bio Helper Box */}
          <div className="bg-gradient-to-br from-blue-50/70 to-indigo-50/50 dark:from-blue-950/40 dark:to-indigo-950/30 p-4 rounded-2xl border border-blue-200 dark:border-blue-800/70">
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5">
                <div className="w-6 h-6 rounded-md bg-[#1D4ED8] flex items-center justify-center text-white">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                </div>
                <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">
                  Magic AI Bio Helper
                </span>
                <span className="text-[10px] font-bold bg-blue-100 dark:bg-blue-900/70 text-[#1D4ED8] dark:text-blue-300 px-2 py-0.5 rounded-full uppercase">
                  Gemini Powered
                </span>
              </div>

              <button
                type="button"
                onClick={handleMagicAiBio}
                disabled={isGeneratingBio}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 disabled:bg-blue-400 text-white font-bold text-xs shadow-xs transition active:scale-95 cursor-pointer"
              >
                {isGeneratingBio ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Expanding...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>Expand with AI</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300 mb-2">
              Type a short, rough note below. Click the button to turn it into a warm, persuasive Wordspring listing!
            </p>

            <input
              type="text"
              value={roughNote}
              onChange={(e) => setRoughNote(e.target.value)}
              placeholder="e.g., I do neat knotless braids and ghana weaving with free wash"
              className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800/70 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            />
            {errors.roughNote && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">{errors.roughNote}</p>
            )}

            {aiSuccessMessage && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 font-bold mt-2 flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                {aiSuccessMessage}
              </p>
            )}

            {/* Final Description Area */}
            <div className="mt-3">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Full Description (or edit AI pitch)
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detailed description of your skill, delivery terms, and booking notes..."
                className="w-full px-3.5 py-2.5 text-xs sm:text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          {/* Phone Photo Picker (No Website Preset Images) */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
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
              aria-label="Choose product or skill photo from your phone"
            />

            {!uploadedImageDataUrl && !localPreviewUrl ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isReadingImage}
                className={`w-full border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition flex flex-col items-center justify-center group ${
                  errors.image
                    ? 'border-red-400 bg-red-50/40 dark:bg-red-950/30'
                    : 'border-blue-300 dark:border-blue-700/70 hover:border-[#1D4ED8] bg-blue-50/40 dark:bg-blue-950/30 hover:bg-blue-50/70 dark:hover:bg-blue-950/50'
                }`}
              >
                <div className="w-12 h-12 rounded-full bg-white dark:bg-slate-800 text-[#1D4ED8] dark:text-blue-400 shadow-sm flex items-center justify-center mb-2 group-hover:scale-105 transition-transform">
                  {isReadingImage ? (
                    <Loader2 className="w-6 h-6 animate-spin" />
                  ) : (
                    <Upload className="w-6 h-6" />
                  )}
                </div>
                <span className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                  {isReadingImage ? 'Uploading photo...' : 'Tap to Choose Photo from Your Phone'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Select a real photo of your product or work from your phone gallery
                </span>
              </button>
            ) : (
              <div className="rounded-2xl border border-blue-200 dark:border-blue-800/70 bg-slate-50 dark:bg-slate-800 overflow-hidden">
                <div className="relative aspect-[16/10] bg-slate-900">
                  <img
                    src={localPreviewUrl || uploadedImageDataUrl}
                    alt="Selected phone photo"
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  {isReadingImage && (
                    <div className="absolute inset-0 bg-slate-900/45 flex items-center justify-center gap-2 text-white text-xs font-bold">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Uploading photo...</span>
                    </div>
                  )}
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-700">
                  <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
                    {uploadedFileName || 'Phone photo selected'}
                  </span>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      disabled={isReadingImage}
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/70 disabled:opacity-50 text-[#1D4ED8] dark:text-blue-400 font-bold cursor-pointer"
                    >
                      Change Photo
                    </button>
                    <button
                      type="button"
                      disabled={isReadingImage}
                      onClick={() => {
                        setUploadedImageDataUrl('');
                        setUploadedFileName('');
                        setLocalPreviewUrl((prev) => {
                          if (prev) URL.revokeObjectURL(prev);
                          return '';
                        });
                      }}
                      className="p-1.5 rounded-lg bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 disabled:opacity-50 text-red-600 dark:text-red-400 cursor-pointer"
                      aria-label="Remove selected photo"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {errors.image && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">{errors.image}</p>
            )}
          </div>

          {errors.submit && (
            <p className="text-xs text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl px-3 py-2 font-semibold">
              {errors.submit}
            </p>
          )}
        </form>

        {/* Modal Footer */}
        <div className="p-4 sm:p-5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs sm:text-sm transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isPublishing || isReadingImage}
            onClick={handleSubmit}
            className="px-6 py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-blue-800 disabled:opacity-60 text-white font-bold text-xs sm:text-sm shadow-md transition active:scale-95 cursor-pointer"
          >
            {isPublishing ? 'Publishing...' : 'Publish to Spring Market'}
          </button>
        </div>
      </div>
    </div>
  );
};

import {
  getEdgeFunctionUrl,
  getSupabaseAccessToken,
  supabase,
  SUPABASE_ANON_KEY,
} from '../lib/supabase';
import { compressImageToWebP, readImageFileAsDataUrl } from './imageUpload';

import { formatUploadError, resolveNormalizedMime } from './mediaUploadHelpers';

export { formatUploadError, resolveNormalizedMime };

export interface UploadedMediaResult {
  url: string;
  mediaType: 'image' | 'video';
  publicId?: string;
}

export type MediaUploadPurpose = 'avatar' | 'product' | 'video' | 'ad' | 'news' | 'dispute';

/**
 * Uploads campus images & videos (up to 50MB) using direct signed Supabase Storage upload URLs,
 * converting images to lightweight WebP on the client side prior to upload.
 */
export async function uploadCampusMediaFile(
  file: File,
  purpose: MediaUploadPurpose = 'product',
  options?: { allowDataUrlFallback?: boolean }
): Promise<UploadedMediaResult> {
  const isVideo =
    file.type === 'video/mp4' ||
    file.type === 'video/quicktime' ||
    file.type.startsWith('video/') ||
    /\.(mp4|mov|webm|m4v|3gp|mkv)$/i.test(file.name);
  const isImage =
    file.type === 'image/jpeg' ||
    file.type === 'image/png' ||
    file.type === 'image/webp' ||
    file.type.startsWith('image/') ||
    /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name);

  if (!isVideo && !isImage) {
    throw new Error('Please choose a valid image (JPG, PNG, WEBP) or video (MP4, MOV, WebM) file.');
  }

  const maxBytes = isVideo ? 50 * 1024 * 1024 : 15 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(`File exceeds maximum ${isVideo ? '50MB video' : '15MB image'} limit.`);
  }

  let preparedFile = file;
  let precomputedDataUrl = '';
  if (isImage) {
    try {
      const targetMaxDim = purpose === 'avatar' ? 480 : purpose === 'ad' ? 1200 : 960;
      const converted = await compressImageToWebP(file, targetMaxDim, 0.82);
      preparedFile = converted.file;
      precomputedDataUrl = converted.dataUrl;
    } catch {
      preparedFile = file;
    }
  }

  const resourceType: 'image' | 'video' = isVideo ? 'video' : 'image';
  const normalizedMime = resolveNormalizedMime(preparedFile, isVideo);
  const token = await getSupabaseAccessToken();
  let lastErrorMsg = '';

  if (token) {
    // 1. Primary path: Direct binary upload via signed Supabase Storage URL (supports up to 50MB videos)
    try {
      const signRes = await fetch('/api/supabase/create-upload-url', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: preparedFile.name,
          mimeType: normalizedMime,
          fileSize: preparedFile.size,
          purpose,
        }),
      });
      const signData = await signRes.json().catch(() => null);
      if (signRes.ok && signData?.success && signData?.path && signData?.token && signData?.publicUrl) {
        const { error: uploadErr } = await supabase.storage
          .from(signData.bucket || 'campus-media')
          .uploadToSignedUrl(signData.path, signData.token, preparedFile, {
            contentType: normalizedMime,
            upsert: true,
          });

        if (!uploadErr) {
          return {
            url: signData.publicUrl,
            mediaType: resourceType,
            publicId: signData.path,
          };
        }
        lastErrorMsg = formatUploadError(
          uploadErr.message,
          'Could not upload file to Spring Market storage.'
        );
      } else if (signData?.error) {
        lastErrorMsg = signData.error;
      }
    } catch (err: any) {
      lastErrorMsg = formatUploadError(
        err?.message || '',
        'Network connection interrupted while preparing media upload.'
      );
    }

    // 2. Secondary path: Signed Cloudinary upload via Supabase Edge Function (if deployed)
    if (!isImage || preparedFile.size <= 5 * 1024 * 1024) {
      try {
        const sigRes = await fetch(getEdgeFunctionUrl('sign-cloudinary-upload'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
            apikey: SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            mimeType: normalizedMime,
            fileSize: preparedFile.size,
            purpose,
          }),
        });

        const sigData = await sigRes.json().catch(() => null);

        if (sigRes.ok && sigData?.success && sigData?.uploadUrl) {
          const formData = new FormData();
          formData.append('file', preparedFile);
          formData.append('api_key', sigData.apiKey);
          formData.append('timestamp', String(sigData.timestamp));
          formData.append('signature', sigData.signature);
          formData.append('folder', sigData.folder);
          formData.append(
            'allowed_formats',
            Array.isArray(sigData.allowedFormats)
              ? sigData.allowedFormats.join(',')
              : String(sigData.allowedFormats)
          );

          const cloudRes = await fetch(sigData.uploadUrl, {
            method: 'POST',
            body: formData,
          });
          const cloudData = await cloudRes.json().catch(() => null);
          if (cloudRes.ok && cloudData?.secure_url) {
            return {
              url: cloudData.secure_url,
              mediaType: resourceType,
              publicId: cloudData.public_id,
            };
          }
          if (cloudData?.error?.message) {
            lastErrorMsg = cloudData.error.message;
          }
        }
      } catch {
        // Ignore unconfigured Edge Function network/CORS error when Supabase Storage is primary
      }
    }

    // 3. Fallback server upload for smaller files (<= 12MB)
    try {
      const preparedDataUrl = isImage
        ? precomputedDataUrl || (await readImageFileAsDataUrl(preparedFile, purpose === 'avatar' ? 480 : 960))
        : preparedFile.size <= 12 * 1024 * 1024
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Failed to read selected video file.'));
            reader.readAsDataURL(preparedFile);
          })
        : '';

      if (preparedDataUrl) {
        const sbUploadRes = await fetch('/api/supabase/upload-media', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            dataUrl: preparedDataUrl,
            fileName: preparedFile.name,
            mimeType: normalizedMime,
            purpose,
          }),
        });
        const sbData = await sbUploadRes.json().catch(() => null);
        if (sbUploadRes.ok && sbData?.success && sbData?.url) {
          return {
            url: sbData.url,
            mediaType: resourceType,
            publicId: sbData.publicId,
          };
        }
        if (sbData?.error) {
          lastErrorMsg = sbData.error;
        }
      }
    } catch (err: any) {
      if (!lastErrorMsg) {
        lastErrorMsg = formatUploadError(
          err?.message || '',
          'Network error while uploading media file.'
        );
      }
    }
  } else {
    lastErrorMsg = 'Please sign in with Google before uploading media.';
  }

  // Only allow small compressed data URLs for images — never multi-MB video data URLs
  if (options?.allowDataUrlFallback && isImage) {
    const compressedDataUrl =
      precomputedDataUrl || (await readImageFileAsDataUrl(preparedFile, purpose === 'avatar' ? 480 : 960));
    return {
      url: compressedDataUrl,
      mediaType: 'image',
    };
  }

  throw new Error(
    formatUploadError(
      lastErrorMsg,
      'Media upload could not be completed. Please check your internet connection or pick a smaller video under 50MB.'
    )
  );
}

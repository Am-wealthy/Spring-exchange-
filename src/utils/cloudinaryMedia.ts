const CLOUDINARY_HOST_RE = /^https:\/\/(res\.)?cloudinary\.com\//i;
const UPLOAD_MARKER = '/upload/';

export interface ImageOptimizeOptions {
  width?: number;
  quality?: 'auto' | 'auto:good' | 'auto:eco';
  crop?: 'limit' | 'fill' | 'scale';
}

export interface VideoOptimizeOptions {
  streamingProfile?: boolean;
  quality?: 'auto' | 'auto:good' | 'auto:eco';
}

export function isCloudinaryUrl(url: string | null | undefined): boolean {
  return typeof url === 'string' && CLOUDINARY_HOST_RE.test(url.trim());
}

/**
 * Injects Cloudinary automatic format & quality compression (`f_auto,q_auto`)
 * idempotently so product/avatar/ad images stay fast on 3G/4G campus networks.
 */
export function optimizeCloudinaryImageUrl(
  rawUrl: string | null | undefined,
  options: ImageOptimizeOptions = {}
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || !isCloudinaryUrl(trimmed)) return trimmed;

  const markerIdx = trimmed.indexOf(UPLOAD_MARKER);
  if (markerIdx === -1) return trimmed;

  const prefix = trimmed.slice(0, markerIdx + UPLOAD_MARKER.length);
  const rest = trimmed.slice(markerIdx + UPLOAD_MARKER.length);
  if (!rest) return trimmed;

  // Already has f_auto / q_auto transformation segment
  const firstSegment = rest.split('/')[0] || '';
  if (firstSegment.includes('f_auto') && firstSegment.includes('q_auto')) {
    return trimmed;
  }

  const transforms: string[] = ['f_auto', `q_${options.quality || 'auto'}`];
  if (options.width && Number.isFinite(options.width) && options.width > 0) {
    transforms.push(`w_${Math.round(options.width)}`);
    transforms.push(`c_${options.crop || 'limit'}`);
  }

  return `${prefix}${transforms.join(',')}/${rest}`;
}

/**
 * Optimizes Cloudinary video URLs with `f_auto,q_auto` (or `sp_auto` adaptive
 * bitrate streaming profile when requested) to minimize buffering on campus data.
 */
export function optimizeCloudinaryVideoUrl(
  rawUrl: string | null | undefined,
  options: VideoOptimizeOptions = {}
): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || !isCloudinaryUrl(trimmed)) return trimmed;

  const markerIdx = trimmed.indexOf(UPLOAD_MARKER);
  if (markerIdx === -1) return trimmed;

  const prefix = trimmed.slice(0, markerIdx + UPLOAD_MARKER.length);
  const rest = trimmed.slice(markerIdx + UPLOAD_MARKER.length);
  if (!rest) return trimmed;

  const firstSegment = rest.split('/')[0] || '';
  if (firstSegment.includes('sp_auto') || (firstSegment.includes('f_auto') && firstSegment.includes('q_auto'))) {
    return trimmed;
  }

  if (options.streamingProfile) {
    const hlsRest = rest.replace(/\.(mp4|mov|webm)(\?.*)?$/i, '.m3u8$2');
    return `${prefix}sp_auto/${hlsRest}`;
  }

  const quality = options.quality || 'auto';
  return `${prefix}f_auto,q_${quality}/${rest}`;
}

/**
 * Derives a fast, lightweight JPEG/WebP/AVIF poster frame from a Cloudinary video URL.
 */
export function getCloudinaryVideoPosterUrl(rawVideoUrl: string | null | undefined): string | undefined {
  if (!rawVideoUrl || typeof rawVideoUrl !== 'string') return undefined;
  const trimmed = rawVideoUrl.trim();
  if (!isCloudinaryUrl(trimmed)) return undefined;

  const markerIdx = trimmed.indexOf(UPLOAD_MARKER);
  if (markerIdx === -1) return undefined;

  const prefix = trimmed.slice(0, markerIdx + UPLOAD_MARKER.length);
  let rest = trimmed.slice(markerIdx + UPLOAD_MARKER.length);
  if (!rest) return undefined;

  // Strip any existing transform segment before video version/publicId
  const firstSlash = rest.indexOf('/');
  if (firstSlash > 0 && !/^v\d+$/i.test(rest.slice(0, firstSlash)) && rest.slice(0, firstSlash).includes('_')) {
    rest = rest.slice(firstSlash + 1);
  }

  const jpgRest = rest.replace(/\.(mp4|mov|webm|m3u8)(\?.*)?$/i, '.jpg$2');
  return `${prefix}so_0,f_auto,q_auto,w_640,c_limit/${jpgRest}`;
}

export const SUPABASE_PAGE_SIZE = 12;

export function buildPaginationRange(
  page: number,
  pageSize = SUPABASE_PAGE_SIZE
): { from: number; to: number } {
  const safePage = Math.max(0, Math.floor(Number.isFinite(page) ? page : 0));
  const safeSize = Math.max(1, Math.min(100, Math.floor(Number.isFinite(pageSize) ? pageSize : SUPABASE_PAGE_SIZE)));
  const from = safePage * safeSize;
  return { from, to: from + safeSize - 1 };
}

export function isMissingRpcSchemaCacheError(
  message: string | null | undefined,
  functionName?: string
): boolean {
  const msg = (message || '').trim();
  if (!msg) return false;
  const isSchemaCacheMissing =
    /could not find the function/i.test(msg) ||
    /in the schema cache/i.test(msg) ||
    /PGRST202/i.test(msg);
  if (!isSchemaCacheMissing) return false;
  if (!functionName) return true;
  return msg.toLowerCase().includes(functionName.toLowerCase());
}

export function isLegacyAdMediaUrlRpcError(message: string | null | undefined): boolean {
  const msg = (message || '').trim();
  if (!msg) return false;
  return (
    /ad\s+media_url\s+must\s+be\s+a\s+valid\s+cloudinary\s+https\s+url/i.test(msg) ||
    /ads_media_url_check/i.test(msg)
  );
}

export function formatFriendlyRpcError(message: string | null | undefined, fallback: string): string {
  const msg = (message || '').trim();
  if (!msg) return fallback;
  if (/high traffic|lock timeout|55P03|canceling statement due to lock timeout/i.test(msg)) {
    return 'High traffic on this drop right now, please retry in a moment.';
  }
  if (isMissingRpcSchemaCacheError(msg)) {
    return 'Ad payment setup is syncing in Supabase. Please run supabase/07_submit_paid_ad_fix.sql in your Supabase SQL Editor and refresh.';
  }
  if (isLegacyAdMediaUrlRpcError(msg)) {
    return 'Your Supabase ad database rule still rejects Spring Market Storage URLs. Please run supabase/07_submit_paid_ad_fix.sql in your Supabase SQL Editor and try again.';
  }
  return msg;
}

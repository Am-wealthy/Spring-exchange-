import {
  getCloudinaryVideoPosterUrl,
  optimizeCloudinaryVideoUrl,
} from './cloudinaryMedia';

const STOCK_IMAGE_HOST_RE = /(^|\.)unsplash\.com$/i;

/**
 * Returns true if the thumbnail URL is empty or points to a random stock placeholder
 * (such as Unsplash stock photos saved by older video upload forms).
 */
export function isRandomStockThumbnailUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (/^(data:image\/|blob:)/i.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    return STOCK_IMAGE_HOST_RE.test(parsed.hostname);
  } catch {
    return true;
  }
}

/**
 * Resolves a genuine video poster image URL derived from the video itself:
 * 1. Cloudinary video -> `so_0` first-frame JPEG poster
 * 2. Real uploaded thumbnail URL -> preserved (rejecting random Unsplash stock images)
 * 3. Otherwise `undefined`, allowing callers to display the real `<video>` first frame.
 */
export function resolveVideoPosterUrl(
  videoUrl: string | null | undefined,
  storedThumbnailUrl?: string | null
): string | undefined {
  const cloudinaryPoster = getCloudinaryVideoPosterUrl(videoUrl);
  if (cloudinaryPoster) return cloudinaryPoster;

  if (storedThumbnailUrl && !isRandomStockThumbnailUrl(storedThumbnailUrl)) {
    return storedThumbnailUrl.trim();
  }

  return undefined;
}

/**
 * Builds a video URL with a `#t=0.05` media fragment so browsers decode and paint
 * the real first frame when rendering `<video preload="metadata">`.
 */
export function buildVideoFramePreviewSrc(videoUrl: string | null | undefined): string {
  const optimized = optimizeCloudinaryVideoUrl(videoUrl);
  if (!optimized) return '';
  if (optimized.includes('#')) return optimized;
  return `${optimized}#t=0.05`;
}

export interface CapturedVideoFrame {
  file: File;
  dataUrl: string;
}

/**
 * Extracts the first video frame from a local File in the browser using an
 * offscreen `<video>` and `<canvas>`, returning a JPEG File + data URL.
 */
export async function captureVideoFirstFrame(
  videoFile: File,
  maxWidth = 640
): Promise<CapturedVideoFrame | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return null;
  }

  const objectUrl = URL.createObjectURL(videoFile);
  const videoEl = document.createElement('video');
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.preload = 'auto';
  videoEl.crossOrigin = 'anonymous';
  videoEl.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Timed out reading video frame'));
        }
      }, 6000);

      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      };

      const fail = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(new Error('Could not decode video frame'));
      };

      videoEl.onloadeddata = () => {
        const targetSeek =
          Number.isFinite(videoEl.duration) && videoEl.duration > 0.2
            ? Math.min(0.08, videoEl.duration * 0.1)
            : 0;
        if (targetSeek > 0) {
          videoEl.onseeked = finish;
          try {
            videoEl.currentTime = targetSeek;
          } catch {
            finish();
          }
        } else {
          finish();
        }
      };

      videoEl.onerror = fail;
      videoEl.load();
    });

    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    if (!vw || !vh) return null;

    const scale = vw > maxWidth ? maxWidth / vw : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vw * scale));
    canvas.height = Math.max(1, Math.round(vh * scale));

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85);
    });
    if (!blob) return null;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const baseName = videoFile.name.replace(/\.[^.]+$/, '') || 'campus-video';
    const frameFile = new File([blob], `${baseName}-frame.jpg`, {
      type: 'image/jpeg',
    });

    return { file: frameFile, dataUrl };
  } catch {
    return null;
  } finally {
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.load();
    URL.revokeObjectURL(objectUrl);
  }
}

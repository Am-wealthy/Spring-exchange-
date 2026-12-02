const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|gif|heic|heif)$/i;

/**
 * Validates that a chosen file from the user's phone is a supported image.
 */
export function validatePhoneImageFile(file: File | null | undefined): {
  valid: boolean;
  message?: string;
} {
  if (!file) {
    return { valid: false, message: 'Please choose an image from your phone.' };
  }
  const hasImageMime = Boolean(file.type && file.type.startsWith('image/'));
  const hasImageExt = Boolean(file.name && IMAGE_EXTENSION_RE.test(file.name));
  if (!hasImageMime && !hasImageExt) {
    return {
      valid: false,
      message: 'Please select a valid photo file (JPG, PNG, WebP, or HEIC).',
    };
  }
  if (file.size > 15 * 1024 * 1024) {
    return {
      valid: false,
      message: 'Photo is too large (max 15MB). Please choose a smaller photo.',
    };
  }
  return { valid: true };
}

/**
 * Replaces any image extension with `.webp` cleanly for client-side WebP uploads.
 */
export function buildWebpFileName(originalName: string): string {
  const clean = (originalName || 'campus-photo').trim();
  const base = clean.replace(/\.[a-z0-9]+$/i, '') || 'campus-photo';
  return `${base}.webp`;
}

function computeScaledDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  if (width <= maxDimension && height <= maxDimension) {
    return { width, height };
  }
  if (width >= height) {
    return {
      width: maxDimension,
      height: Math.max(1, Math.round((height * maxDimension) / width)),
    };
  }
  return {
    width: Math.max(1, Math.round((width * maxDimension) / height)),
    height: maxDimension,
  };
}

/**
 * Automatically resizes and converts student-uploaded photos to lightweight WebP format
 * on the client side before uploading to Supabase Storage or Cloudinary.
 */
export function compressImageToWebP(
  file: File,
  maxDimension = 960,
  quality = 0.82
): Promise<{ file: File; dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const check = validatePhoneImageFile(file);
    if (!check.valid) {
      reject(new Error(check.message));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected photo from your device.'));
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      const img = new Image();
      img.onerror = () => {
        resolve({
          file,
          dataUrl: rawDataUrl,
          mimeType: file.type || 'image/jpeg',
        });
      };
      img.onload = () => {
        try {
          const { width, height } = computeScaledDimensions(img.width, img.height, maxDimension);
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({
              file,
              dataUrl: rawDataUrl,
              mimeType: file.type || 'image/jpeg',
            });
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);

          canvas.toBlob(
            (blob) => {
              if (!blob) {
                const fallbackDataUrl = canvas.toDataURL('image/jpeg', quality);
                resolve({
                  file,
                  dataUrl: fallbackDataUrl,
                  mimeType: file.type || 'image/jpeg',
                });
                return;
              }
              const targetMime = blob.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
              const targetName =
                targetMime === 'image/webp'
                  ? buildWebpFileName(file.name)
                  : file.name.replace(/\.[a-z0-9]+$/i, '') + '.jpg';
              const convertedFile = new File([blob], targetName, {
                type: targetMime,
                lastModified: Date.now(),
              });
              const dataReader = new FileReader();
              dataReader.onload = () => {
                resolve({
                  file: convertedFile,
                  dataUrl: typeof dataReader.result === 'string' ? dataReader.result : rawDataUrl,
                  mimeType: targetMime,
                });
              };
              dataReader.onerror = () => {
                resolve({
                  file: convertedFile,
                  dataUrl: rawDataUrl,
                  mimeType: targetMime,
                });
              };
              dataReader.readAsDataURL(convertedFile);
            },
            'image/webp',
            quality
          );
        } catch {
          resolve({
            file,
            dataUrl: rawDataUrl,
            mimeType: file.type || 'image/jpeg',
          });
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Reads an image selected from the user's phone and compresses it cleanly
 * into a WebP Data URL (with JPEG fallback) for instant preview and persistence.
 */
export async function readImageFileAsDataUrl(file: File, maxDimension = 960): Promise<string> {
  const result = await compressImageToWebP(file, maxDimension, 0.82);
  return result.dataUrl;
}


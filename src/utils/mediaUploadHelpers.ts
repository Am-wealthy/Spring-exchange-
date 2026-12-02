export function resolveNormalizedMime(
  file: { type?: string; name?: string },
  isVideo: boolean
): string {
  const type = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  if (isVideo) {
    if (type === 'video/quicktime' || name.endsWith('.mov')) return 'video/quicktime';
    if (type === 'video/webm' || name.endsWith('.webm')) return 'video/webm';
    if (type === 'video/x-m4v' || name.endsWith('.m4v')) return 'video/x-m4v';
    if (type === 'video/3gpp' || name.endsWith('.3gp')) return 'video/3gpp';
    return 'video/mp4';
  }
  if (type === 'image/png' || name.endsWith('.png')) return 'image/png';
  if (type === 'image/webp' || name.endsWith('.webp')) return 'image/webp';
  if (type === 'image/gif' || name.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

export function formatUploadError(message: string, fallback: string): string {
  const clean = (message || '').trim();
  if (!clean || /^failed to fetch$/i.test(clean) || /networkerror/i.test(clean)) {
    return fallback;
  }
  return clean;
}

export function isTrustedMediaUrl(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    /^https:\/\/(res\.)?cloudinary\.com\//i.test(trimmed) ||
    /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(trimmed)
  );
}

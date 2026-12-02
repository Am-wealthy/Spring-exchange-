import { CampusVideo, FlashDrop, Listing, StudentProfile } from '../types';

export interface AvatarMatchTarget {
  userId?: string | null;
  email?: string | null;
  name?: string | null;
}

export type AvatarOverridesMap = Record<string, string>;

export function normalizeAvatarKey(prefix: 'id' | 'email' | 'name', value?: string | null): string | null {
  const cleaned = typeof value === 'string' ? value.trim() : '';
  if (!cleaned) return null;
  if (prefix === 'id') return `id:${cleaned}`;
  return `${prefix}:${cleaned.toLowerCase()}`;
}

export function registerAvatarOverride(
  overrides: AvatarOverridesMap,
  target: AvatarMatchTarget,
  avatarUrl: string
): AvatarOverridesMap {
  const cleanUrl = (avatarUrl || '').trim();
  if (!cleanUrl) return overrides;

  const next: AvatarOverridesMap = { ...overrides };
  const idKey = normalizeAvatarKey('id', target.userId);
  const emailKey = normalizeAvatarKey('email', target.email);
  const nameKey = normalizeAvatarKey('name', target.name);

  if (idKey) next[idKey] = cleanUrl;
  if (emailKey) next[emailKey] = cleanUrl;
  if (nameKey) next[nameKey] = cleanUrl;
  return next;
}

export function resolveAvatarForEntity(
  target: AvatarMatchTarget,
  fallbackAvatarUrl: string | undefined,
  overrides: AvatarOverridesMap,
  activeProfile?: StudentProfile | null
): string | undefined {
  const idKey = normalizeAvatarKey('id', target.userId);
  const emailKey = normalizeAvatarKey('email', target.email);
  const nameKey = normalizeAvatarKey('name', target.name);

  if (activeProfile?.isGoogleSignedIn && activeProfile.avatarUrl) {
    const profileMatchesId = Boolean(activeProfile.id && target.userId && activeProfile.id === target.userId);
    const profileMatchesEmail = Boolean(
      activeProfile.email &&
        target.email &&
        activeProfile.email.trim().toLowerCase() === target.email.trim().toLowerCase()
    );
    const profileMatchesName = Boolean(
      activeProfile.name &&
        target.name &&
        activeProfile.name.trim().toLowerCase() === target.name.trim().toLowerCase()
    );
    if (profileMatchesId || profileMatchesEmail || profileMatchesName) {
      return activeProfile.avatarUrl;
    }
  }

  if (idKey && overrides[idKey]) return overrides[idKey];
  if (emailKey && overrides[emailKey]) return overrides[emailKey];
  if (nameKey && overrides[nameKey]) return overrides[nameKey];

  return fallbackAvatarUrl;
}

export function matchesSellerIdentity(
  candidate: AvatarMatchTarget,
  target: AvatarMatchTarget
): boolean {
  if (candidate.userId && target.userId && candidate.userId === target.userId) {
    return true;
  }
  if (
    candidate.email &&
    target.email &&
    candidate.email.trim().toLowerCase() === target.email.trim().toLowerCase()
  ) {
    return true;
  }
  if (
    candidate.name &&
    target.name &&
    candidate.name.trim().toLowerCase() === target.name.trim().toLowerCase()
  ) {
    return true;
  }
  return false;
}

export function applyAvatarOverridesToListings(
  listings: Listing[],
  overrides: AvatarOverridesMap,
  activeProfile?: StudentProfile | null
): Listing[] {
  return listings.map((item) => {
    const resolved = resolveAvatarForEntity(
      { userId: item.sellerId, email: item.sellerEmail, name: item.sellerName },
      item.sellerAvatarUrl,
      overrides,
      activeProfile
    );
    return resolved !== item.sellerAvatarUrl ? { ...item, sellerAvatarUrl: resolved } : item;
  });
}

export function applyAvatarOverridesToFlashDrops(
  drops: FlashDrop[],
  overrides: AvatarOverridesMap,
  activeProfile?: StudentProfile | null
): FlashDrop[] {
  return drops.map((drop) => {
    const resolved = resolveAvatarForEntity(
      { userId: drop.sellerId, email: drop.sellerEmail, name: drop.sellerName },
      drop.sellerAvatarUrl,
      overrides,
      activeProfile
    );
    return resolved !== drop.sellerAvatarUrl ? { ...drop, sellerAvatarUrl: resolved } : drop;
  });
}

export function applyAvatarOverridesToVideos(
  videos: CampusVideo[],
  overrides: AvatarOverridesMap,
  activeProfile?: StudentProfile | null
): CampusVideo[] {
  return videos.map((video) => {
    const resolvedUploader = resolveAvatarForEntity(
      { userId: video.uploaderId, name: video.studentName },
      video.studentAvatarUrl,
      overrides,
      activeProfile
    );

    const updatedComments = video.comments.map((comment) => {
      const resolvedAuthor = resolveAvatarForEntity(
        { userId: comment.userId, name: comment.authorName },
        comment.authorAvatarUrl,
        overrides,
        activeProfile
      );
      return resolvedAuthor !== comment.authorAvatarUrl
        ? { ...comment, authorAvatarUrl: resolvedAuthor }
        : comment;
    });

    const commentsChanged = updatedComments.some((c, idx) => c !== video.comments[idx]);
    if (resolvedUploader !== video.studentAvatarUrl || commentsChanged) {
      return {
        ...video,
        studentAvatarUrl: resolvedUploader,
        comments: updatedComments,
      };
    }
    return video;
  });
}

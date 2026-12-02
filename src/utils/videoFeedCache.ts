import { CampusVideo } from '../types';
import { isValidUuid } from './registeredContent';

export const CAMPUS_VIDEOS_CACHE_KEY = 'gpc_campus_videos_v1';
const MAX_CACHED_VIDEOS = 12;

/**
 * Validates and deduplicates cached campus videos so only real,
 * registered-creator UUID-backed videos hydrate from localStorage.
 */
export function filterValidCachedVideos(raw: unknown): CampusVideo[] {
  if (!Array.isArray(raw)) return [];
  const seenIds = new Set<string>();
  const valid: CampusVideo[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as CampusVideo;
    const uuidCandidate = item.dbUuid || item.id;
    if (!isValidUuid(uuidCandidate)) continue;
    if (!isValidUuid(item.uploaderId)) continue;
    if (typeof item.videoUrl !== 'string' || item.videoUrl.trim().length === 0) continue;
    if (typeof item.title !== 'string' || item.title.trim().length === 0) continue;
    if (seenIds.has(item.id)) continue;

    seenIds.add(item.id);
    valid.push(item);
    if (valid.length >= MAX_CACHED_VIDEOS) break;
  }

  return valid;
}

export function loadSavedCampusVideos(): CampusVideo[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CAMPUS_VIDEOS_CACHE_KEY);
    return raw ? filterValidCachedVideos(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function saveCampusVideos(videos: readonly CampusVideo[]): void {
  if (typeof window === 'undefined') return;
  try {
    const valid = filterValidCachedVideos(videos);
    window.localStorage.setItem(CAMPUS_VIDEOS_CACHE_KEY, JSON.stringify(valid));
  } catch {
    // Ignore storage quota errors
  }
}

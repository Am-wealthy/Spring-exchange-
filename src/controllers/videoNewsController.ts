import { Response } from 'express';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db/index.ts';
import {
  comments,
  notifications,
  schoolNews,
  users,
  videoLikes,
  videos,
} from '../db/schema.ts';
import { AuthRequest } from '../middleware/security.ts';
import { isSchoolAdminRole } from '../security/adminPolicy.ts';
import { signCloudinaryParams } from '../security/crypto.ts';
import { isValidMediaUrl, sanitizePlainText } from '../security/validation.ts';
import {
  createPreviewNews,
  createPreviewVideo,
  deletePreviewNews,
  deletePreviewVideo,
  incrementPreviewVideoShare,
  listPreviewNews,
  listPreviewVideos,
  updatePreviewNews,
} from '../security/previewAdminStore.ts';
import { getCuratedStudentNewsFeed } from '../services/studentNewsService.ts';

const previewVideoLikes = new Set<string>();
const previewVideoComments = new Map<number, Array<{ id: number; videoId: number; userId: number; body: string; createdAt: string }>>();

/**
 * GET /api/videos/upload-signature
 * Generates a short-lived signed Cloudinary upload signature for direct browser upload.
 * Never proxies raw video files through the Node.js server.
 */
export async function getCloudinaryUploadSignature(req: AuthRequest, res: Response) {
  try {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (!cloudName || !apiKey || !apiSecret) {
      return res.status(503).json({
        success: false,
        error: 'Cloudinary upload credentials are not configured on the server.',
      });
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const folder = `gozie-poly/videos/u_${req.authUser!.id}`;
    const allowedFormats = 'mp4,mov';
    const maxFileSizeBytes = 52_428_800; // 50 MB hard cap

    // Signed parameters restricted to video uploads, mp4/mov, and 50MB limit
    const paramsToSign: Record<string, string | number> = {
      allowed_formats: allowedFormats,
      folder,
      max_file_size: maxFileSizeBytes,
      timestamp,
    };

    const signature = signCloudinaryParams(paramsToSign, apiSecret);

    return res.json({
      success: true,
      uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/video/upload`,
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder,
      resourceType: 'video',
      allowedFormats: ['mp4', 'mov'],
      maxFileSizeBytes,
    });
  } catch (err) {
    console.error('Cloudinary signature error:', err);
    return res.status(500).json({ success: false, error: 'Failed to generate upload signature.' });
  }
}

/**
 * GET /api/videos
 */
export async function listVideos(_req: AuthRequest, res: Response) {
  if (!isDatabaseConfigured) {
    return res.json({ success: true, videos: listPreviewVideos() });
  }
  try {
    const rows = await db.select().from(videos).orderBy(desc(videos.createdAt)).limit(50);
    return res.json({ success: true, videos: rows });
  } catch (err) {
    console.error('List videos error:', err);
    return res.status(500).json({ success: false, error: 'Failed to fetch videos.' });
  }
}

/**
 * POST /api/videos
 * Saves Cloudinary secure_url and public_id after client direct upload.
 */
export async function createVideoMetadata(req: AuthRequest, res: Response) {
  try {
    const actor = req.authUser!;
    const uploaderId = actor.id;
    const isAdminActor = isSchoolAdminRole(actor.role);
    const isSchoolOfficial = isAdminActor ? Boolean(req.body?.isSchoolOfficial) : false;

    const title = sanitizePlainText(req.body?.title, 120);
    const caption = sanitizePlainText(req.body?.caption, 500);
    const activityType = sanitizePlainText(
      req.body?.activityType ?? (isSchoolOfficial ? 'Church Notice' : 'Wordspring Spotlight'),
      60
    );
    const department = sanitizePlainText(req.body?.department, 80) || null;
    const publicId =
      sanitizePlainText(req.body?.public_id ?? req.body?.publicId, 240) ||
      (isAdminActor ? `school_vid_${Date.now()}` : '');
    const secureUrl =
      typeof req.body?.secure_url === 'string'
        ? req.body.secure_url.trim()
        : typeof req.body?.secureUrl === 'string'
          ? req.body.secureUrl.trim()
          : '';
    const thumbnailUrl =
      typeof req.body?.thumbnailUrl === 'string' && req.body.thumbnailUrl.startsWith('https://')
        ? req.body.thumbnailUrl.trim()
        : null;

    if (title.length < 3) {
      return res.status(400).json({ success: false, error: 'Video title is required.' });
    } else if (!publicId) {
      return res.status(400).json({ success: false, error: 'Cloudinary public_id is required.' });
    } else if (
      !secureUrl.startsWith('https://res.cloudinary.com/') &&
      !(isAdminActor && isValidMediaUrl(secureUrl))
    ) {
      return res.status(400).json({
        success: false,
        error: 'secure_url must be a valid HTTPS Cloudinary URL.',
      });
    }

    if (!isDatabaseConfigured) {
      const created = createPreviewVideo({
        uploaderId,
        title,
        caption: caption || title,
        activityType,
        department,
        cloudinaryPublicId: publicId,
        secureUrl,
        thumbnailUrl,
        isSchoolOfficial,
      });
      return res.status(201).json({ success: true, video: created });
    }

    const [created] = await db
      .insert(videos)
      .values({
        uploaderId,
        title,
        caption: caption || title,
        activityType,
        department,
        cloudinaryPublicId: publicId,
        secureUrl,
        thumbnailUrl,
        isSchoolOfficial,
      })
      .returning();

    return res.status(201).json({ success: true, video: created });
  } catch (err) {
    console.error('Save video error:', err);
    return res.status(500).json({ success: false, error: 'Failed to save video metadata.' });
  }
}

/**
 * DELETE /api/videos/:id
 * Only the video owner or an admin can delete a video; calls Cloudinary destroy API.
 */
export async function deleteVideo(req: AuthRequest, res: Response) {
  try {
    const actor = req.authUser!;
    const videoId = Number(req.params.id);
    if (!Number.isInteger(videoId) || videoId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid video ID.' });
    }

    if (!isDatabaseConfigured) {
      const removed = deletePreviewVideo(videoId);
      if (!removed) {
        return res.status(404).json({ success: false, error: 'Video not found.' });
      }
      return res.json({ success: true, deletedId: videoId });
    }

    const [video] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!video) {
      return res.status(404).json({ success: false, error: 'Video not found.' });
    }

    // Explicit ownership / RBAC check
    if (video.uploaderId !== actor.id && !isSchoolAdminRole(actor.role)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only the video owner or an admin can delete this video.',
      });
    }

    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;

    if (cloudName && apiKey && apiSecret) {
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = signCloudinaryParams(
        { public_id: video.cloudinaryPublicId, timestamp },
        apiSecret
      );

      const form = new URLSearchParams({
        public_id: video.cloudinaryPublicId,
        api_key: apiKey,
        timestamp: String(timestamp),
        signature,
      });

      const destroyRes = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/video/destroy`,
        {
          method: 'POST',
          body: form,
        }
      );

      if (!destroyRes.ok) {
        return res.status(502).json({
          success: false,
          error: 'Failed to remove video asset from Cloudinary.',
        });
      }
    }

    await db.delete(videos).where(eq(videos.id, video.id));
    return res.json({ success: true, deletedId: video.id });
  } catch (err) {
    console.error('Delete video error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete video.' });
  }
}

/**
 * POST /api/videos/:id/like
 * Enforces UNIQUE(user_id, video_id) on video_likes to prevent like inflation.
 */
export async function toggleVideoLike(req: AuthRequest, res: Response) {
  try {
    const userId = req.authUser!.id;
    const videoId = Number(req.params.id);
    if (!Number.isInteger(videoId) || videoId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid video ID.' });
    }

    if (!isDatabaseConfigured) {
      const target = listPreviewVideos().find((v) => v.id === videoId);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Video not found.' });
      }
      const key = `${userId}:${videoId}`;
      if (previewVideoLikes.has(key)) {
        previewVideoLikes.delete(key);
        target.likesCount = Math.max(0, target.likesCount - 1);
        return res.json({ success: true, liked: false, likesCount: target.likesCount });
      } else {
        previewVideoLikes.add(key);
        target.likesCount += 1;
        return res.json({ success: true, liked: true, likesCount: target.likesCount });
      }
    }

    const outcome = await db.transaction(async (tx) => {
      const [video] = await tx.select().from(videos).where(eq(videos.id, videoId)).limit(1);
      if (!video) {
        return null;
      }

      const [existingLike] = await tx
        .select()
        .from(videoLikes)
        .where(and(eq(videoLikes.userId, userId), eq(videoLikes.videoId, videoId)))
        .limit(1);

      if (existingLike) {
        await tx.delete(videoLikes).where(eq(videoLikes.id, existingLike.id));
        const [updated] = await tx
          .update(videos)
          .set({ likesCount: sql`GREATEST(0, ${videos.likesCount} - 1)` })
          .where(eq(videos.id, videoId))
          .returning();
        return { liked: false, likesCount: updated.likesCount };
      } else {
        await tx
          .insert(videoLikes)
          .values({ userId, videoId })
          .onConflictDoNothing({ target: [videoLikes.userId, videoLikes.videoId] });
        const [updated] = await tx
          .update(videos)
          .set({ likesCount: sql`${videos.likesCount} + 1` })
          .where(eq(videos.id, videoId))
          .returning();
        return { liked: true, likesCount: updated.likesCount };
      }
    });

    if (!outcome) {
      return res.status(404).json({ success: false, error: 'Video not found.' });
    }

    return res.json({ success: true, ...outcome });
  } catch (err) {
    console.error('Toggle like error:', err);
    return res.status(500).json({ success: false, error: 'Failed to toggle like.' });
  }
}

/**
 * POST /api/videos/:id/share
 * Safely increments share_count atomically (`UPDATE videos SET share_count = share_count + 1`).
 * Rate-limited to max 10 shares per user per hour by shareRateLimiter middleware.
 */
export async function shareVideo(req: AuthRequest, res: Response) {
  try {
    const videoId = Number(req.params.id);
    if (!Number.isInteger(videoId) || videoId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid video ID.' });
    }

    if (!isDatabaseConfigured) {
      const updated = incrementPreviewVideoShare(videoId);
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Video not found.' });
      }
      return res.json({
        success: true,
        videoId: updated.id,
        shareCount: updated.shareCount,
      });
    }

    const [updated] = await db
      .update(videos)
      .set({
        shareCount: sql`${videos.shareCount} + 1`,
      })
      .where(eq(videos.id, videoId))
      .returning({
        id: videos.id,
        shareCount: videos.shareCount,
      });

    if (!updated) {
      return res.status(404).json({ success: false, error: 'Video not found.' });
    }

    return res.json({
      success: true,
      videoId: updated.id,
      shareCount: updated.shareCount,
    });
  } catch (err) {
    console.error('Share video error:', err);
    return res.status(500).json({ success: false, error: 'Failed to record video share.' });
  }
}

/**
 * POST /api/videos/:id/comments
 * Strips HTML/JS tags (Stored XSS protection), caps at 500 chars, rate-limited (5/min),
 * and notifies the video uploader.
 */
export async function addVideoComment(req: AuthRequest, res: Response) {
  try {
    const user = req.authUser!;
    const videoId = Number(req.params.id);
    if (!Number.isInteger(videoId) || videoId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid video ID.' });
    }

    const rawText = req.body?.body ?? req.body?.text;
    if (typeof rawText === 'string' && rawText.trim().length > 500) {
      return res.status(400).json({
        success: false,
        error: 'Comment exceeds maximum length of 500 characters.',
      });
    }

    const cleanBody = sanitizePlainText(rawText, 500);
    if (cleanBody.length < 1) {
      return res.status(400).json({
        success: false,
        error: 'Comment text cannot be empty after sanitization.',
      });
    }

    if (!isDatabaseConfigured) {
      const target = listPreviewVideos().find((v) => v.id === videoId);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Video not found.' });
      }
      const created = {
        id: Date.now(),
        videoId,
        userId: user.id,
        body: cleanBody,
        createdAt: new Date().toISOString(),
      };
      const existingList = previewVideoComments.get(videoId) || [];
      existingList.unshift(created);
      previewVideoComments.set(videoId, existingList);
      return res.status(201).json({ success: true, comment: created });
    }

    const [video] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!video) {
      return res.status(404).json({ success: false, error: 'Video not found.' });
    }

    const [created] = await db
      .insert(comments)
      .values({
        videoId,
        userId: user.id,
        body: cleanBody,
      })
      .returning();

    if (video.uploaderId !== user.id) {
      await db.insert(notifications).values({
        userId: video.uploaderId,
        kind: 'comment',
        title: 'New Comment on Your Wordspring Video',
        message: `${user.fullName} commented on "${video.title}": ${cleanBody.slice(0, 80)}`,
        referenceId: String(video.id),
      });
    }

    return res.status(201).json({ success: true, comment: created });
  } catch (err) {
    console.error('Add comment error:', err);
    return res.status(500).json({ success: false, error: 'Failed to post comment.' });
  }
}

/**
 * GET /api/news
 * Read-only access for all authenticated students & admins.
 */
export async function listSchoolNews(_req: AuthRequest, res: Response) {
  if (!isDatabaseConfigured) {
    return res.json({ success: true, news: listPreviewNews() });
  }
  try {
    const posts = await db
      .select()
      .from(schoolNews)
      .orderBy(desc(schoolNews.isPinned), desc(schoolNews.publishedAt))
      .limit(50);

    const authorIds = Array.from(new Set(posts.map((p) => p.authorId)));
    const authors =
      authorIds.length > 0
        ? await db
            .select({ id: users.id, fullName: users.fullName })
            .from(users)
            .where(inArray(users.id, authorIds))
        : [];
    const authorMap = new Map(authors.map((a) => [a.id, a.fullName]));

    return res.json({
      success: true,
      news: posts.map((p) => ({
        ...p,
        authorName: authorMap.get(p.authorId) || 'Church Admin',
      })),
    });
  } catch (err) {
    console.error('List news error:', err);
    return res.status(500).json({ success: false, error: 'Failed to load Wordspring news.' });
  }
}

/**
 * GET /api/news/portal
 * Public AI-curated Phoenix-style Nigerian student portal feed (NewsData + GNews + WorldNews + Gemini).
 */
export async function getStudentNewsPortal(req: AuthRequest, res: Response) {
  try {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const tabFilter = typeof req.query.tab === 'string' ? req.query.tab.trim() : '';
    const feed = await getCuratedStudentNewsFeed({ forceRefresh });
    const filteredArticles =
      tabFilter && tabFilter !== 'For You' && tabFilter !== 'All'
        ? feed.articles.filter((a) => a.tab === tabFilter)
        : feed.articles;

    return res.json({
      success: true,
      ...feed,
      articles: filteredArticles,
    });
  } catch (err) {
    console.error('Student news portal error:', err);
    return res.status(500).json({
      success: false,
      error: 'Failed to aggregate community news feed.',
    });
  }
}

/**
 * POST /api/news (School Admin-only)
 */
export async function createSchoolNews(req: AuthRequest, res: Response) {
  try {
    // Explicit RBAC guard: only school_admin or super_admin may publish official School News
    if (!req.authUser || !isSchoolAdminRole(req.authUser.role)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Church Admin or Market Admin can publish Wordspring news.',
      });
    }

    const title = sanitizePlainText(req.body?.title ?? req.body?.headline, 180);
    const body = sanitizePlainText(req.body?.body ?? req.body?.body_text, 5000);
    const category = sanitizePlainText(req.body?.category || 'Announcement', 60);
    const isPinned = Boolean(req.body?.isPinned ?? false);
    const rawVideoUrl = typeof req.body?.video_url === 'string' ? req.body.video_url.trim() : '';
    const rawMediaUrl =
      typeof req.body?.mediaUrl === 'string' && req.body.mediaUrl.trim()
        ? req.body.mediaUrl.trim()
        : rawVideoUrl;
    const rawMediaType = String(req.body?.mediaType || (rawVideoUrl ? 'video' : '')).trim().toLowerCase();

    if (title.length < 3 || body.length < 10) {
      return res.status(400).json({
        success: false,
        error: 'Wordspring news requires a valid title/headline (min 3 chars) and body (min 10 chars).',
      });
    }

    let mediaUrl: string | null = null;
    let mediaType: 'image' | 'video' | null = null;
    if (rawMediaUrl) {
      if (!isValidMediaUrl(rawMediaUrl)) {
        return res.status(400).json({
          success: false,
          error: 'News media attachment must be a valid HTTPS URL or uploaded image/video.',
        });
      }
      mediaUrl = rawMediaUrl;
      mediaType = rawMediaType === 'video' ? 'video' : 'image';
    }

    if (!isDatabaseConfigured) {
      const created = createPreviewNews({
        authorId: req.authUser.id,
        authorName: req.authUser.fullName || 'Church Admin',
        title,
        body,
        category,
        mediaUrl,
        mediaType,
        isPinned,
      });
      return res.status(201).json({ success: true, post: created });
    }

    const [created] = await db
      .insert(schoolNews)
      .values({
        authorId: req.authUser.id,
        title,
        body,
        category,
        mediaUrl,
        mediaType,
        isPinned,
      })
      .returning();

    // Notify active students of new school news
    const activeStudents = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.isActive, true))
      .limit(500);

    if (activeStudents.length > 0) {
      await db.insert(notifications).values(
        activeStudents.map((s) => ({
          userId: s.id,
          kind: 'news' as const,
          title: `Wordspring News: ${title}`,
          message: body.slice(0, 140),
          referenceId: String(created.id),
        }))
      );
    }

    return res.status(201).json({ success: true, post: created });
  } catch (err) {
    console.error('Create news error:', err);
    return res.status(500).json({ success: false, error: 'Failed to publish Wordspring news.' });
  }
}

/**
 * PATCH /api/news/:id (School Admin-only)
 */
export async function updateSchoolNews(req: AuthRequest, res: Response) {
  try {
    if (!req.authUser || !isSchoolAdminRole(req.authUser.role)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Only Church Admin or Market Admin can edit Wordspring news.',
      });
    }

    const newsId = Number(req.params.id);
    if (!Number.isInteger(newsId) || newsId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid news ID.' });
    }

    const title = sanitizePlainText(req.body?.title ?? req.body?.headline, 180);
    const body = sanitizePlainText(req.body?.body ?? req.body?.body_text, 5000);
    const category = sanitizePlainText(req.body?.category, 60);

    if (!isDatabaseConfigured) {
      const updated = updatePreviewNews(newsId, {
        title: title || undefined,
        body: body || undefined,
        category: category || undefined,
        mediaUrl: typeof req.body?.mediaUrl === 'string' || typeof req.body?.video_url === 'string'
          ? (String(req.body?.mediaUrl ?? req.body?.video_url ?? '').trim() || null)
          : undefined,
        mediaType:
          typeof req.body?.mediaUrl === 'string' || typeof req.body?.video_url === 'string'
            ? (req.body?.mediaType === 'video' || typeof req.body?.video_url === 'string' ? 'video' : 'image')
            : undefined,
        isPinned: typeof req.body?.isPinned === 'boolean' ? req.body.isPinned : undefined,
      });
      if (!updated) {
        return res.status(404).json({ success: false, error: 'News post not found.' });
      }
      return res.json({ success: true, post: updated });
    }

    const [existing] = await db.select().from(schoolNews).where(eq(schoolNews.id, newsId)).limit(1);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'News post not found.' });
    }

    let nextMediaUrl = existing.mediaUrl;
    let nextMediaType = existing.mediaType;
    const incomingMedia =
      typeof req.body?.mediaUrl === 'string'
        ? req.body.mediaUrl
        : typeof req.body?.video_url === 'string'
          ? req.body.video_url
          : undefined;

    if (typeof incomingMedia === 'string') {
      const trimmed = incomingMedia.trim();
      if (!trimmed) {
        nextMediaUrl = null;
        nextMediaType = null;
      } else if (isValidMediaUrl(trimmed)) {
        nextMediaUrl = trimmed;
        nextMediaType =
          req.body?.mediaType === 'video' || typeof req.body?.video_url === 'string'
            ? 'video'
            : 'image';
      } else {
        return res.status(400).json({ success: false, error: 'Invalid media attachment URL.' });
      }
    }

    const [updated] = await db
      .update(schoolNews)
      .set({
        title: title || existing.title,
        body: body || existing.body,
        category: category || existing.category,
        mediaUrl: nextMediaUrl,
        mediaType: nextMediaType,
        isPinned: typeof req.body?.isPinned === 'boolean' ? req.body.isPinned : existing.isPinned,
        updatedAt: new Date(),
      })
      .where(eq(schoolNews.id, newsId))
      .returning();

    return res.json({ success: true, post: updated });
  } catch (err) {
    console.error('Update news error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update Wordspring news.' });
  }
}

/**
 * DELETE /api/news/:id (Admin-only)
 */
export async function deleteSchoolNews(req: AuthRequest, res: Response) {
  try {
    const newsId = Number(req.params.id);
    if (!Number.isInteger(newsId) || newsId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid news ID.' });
    }

    if (!isDatabaseConfigured) {
      const removed = deletePreviewNews(newsId);
      if (!removed) {
        return res.status(404).json({ success: false, error: 'News post not found.' });
      }
      return res.json({ success: true, deletedId: newsId });
    }

    const [deleted] = await db
      .delete(schoolNews)
      .where(eq(schoolNews.id, newsId))
      .returning({ id: schoolNews.id });

    if (!deleted) {
      return res.status(404).json({ success: false, error: 'News post not found.' });
    }

    return res.json({ success: true, deletedId: deleted.id });
  } catch (err) {
    console.error('Delete news error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete Wordspring news.' });
  }
}

/**
 * GET /api/notifications
 * Strictly returns notifications belonging to req.authUser.id (prevents IDOR).
 */
export async function listMyNotifications(req: AuthRequest, res: Response) {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, req.authUser!.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    return res.json({ success: true, notifications: rows });
  } catch (err) {
    console.error('List notifications error:', err);
    return res.status(500).json({ success: false, error: 'Failed to fetch notifications.' });
  }
}

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification read ONLY where notification.user_id === current_user.id.
 */
export async function markNotificationRead(req: AuthRequest, res: Response) {
  try {
    const notifId = Number(req.params.id);
    if (!Number.isInteger(notifId) || notifId <= 0) {
      return res.status(400).json({ success: false, error: 'Invalid notification ID.' });
    }

    const [updated] = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(eq(notifications.id, notifId), eq(notifications.userId, req.authUser!.id)))
      .returning();

    if (!updated) {
      return res.status(404).json({ success: false, error: 'Notification not found.' });
    }

    return res.json({ success: true, notification: updated });
  } catch (err) {
    console.error('Mark notification read error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update notification.' });
  }
}

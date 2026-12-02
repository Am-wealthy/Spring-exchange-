import React, { useEffect, useRef, useState } from 'react';
import { optimizeCloudinaryImageUrl } from '../utils/cloudinaryMedia';
import {
  buildVideoFramePreviewSrc,
  resolveVideoPosterUrl,
} from '../utils/videoMedia';

interface VideoThumbnailProps {
  videoUrl: string;
  thumbnailUrl?: string | null;
  alt: string;
  width?: number;
  wrapperClassName?: string;
  className?: string;
}

/**
 * Displays a video's actual first frame with strict viewport lazy loading:
 * - Uses Cloudinary `so_0` first-frame JPEG or extracted frame thumbnail with `loading="lazy"`.
 * - Otherwise uses `IntersectionObserver` so `<video>` only attaches & fetches metadata near viewport.
 */
export const VideoThumbnail: React.FC<VideoThumbnailProps> = ({
  videoUrl,
  thumbnailUrl,
  alt,
  width = 360,
  wrapperClassName = 'relative w-full h-full bg-slate-900',
  className = 'w-full h-full object-cover',
}) => {
  const posterUrl = resolveVideoPosterUrl(videoUrl, thumbnailUrl);
  const [posterFailed, setPosterFailed] = useState(false);
  const [inView, setInView] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPosterFailed(false);
  }, [posterUrl, videoUrl]);

  useEffect(() => {
    if (posterUrl && !posterFailed) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [posterUrl, posterFailed]);

  const framePreviewSrc = buildVideoFramePreviewSrc(videoUrl);

  return (
    <div ref={containerRef} className={wrapperClassName}>
      {posterUrl && !posterFailed ? (
        <img
          src={optimizeCloudinaryImageUrl(posterUrl, { width })}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setPosterFailed(true)}
          className={className}
        />
      ) : framePreviewSrc && inView ? (
        <video
          src={framePreviewSrc}
          preload="metadata"
          muted
          playsInline
          disablePictureInPicture
          aria-label={alt}
          onLoadedMetadata={(e) => {
            const vid = e.currentTarget;
            if (vid.currentTime < 0.05 && (!Number.isFinite(vid.duration) || vid.duration > 0.1)) {
              try {
                vid.currentTime = 0.05;
              } catch {
                // Ignore seek restrictions before buffering
              }
            }
          }}
          className={className}
        />
      ) : null}
    </div>
  );
};


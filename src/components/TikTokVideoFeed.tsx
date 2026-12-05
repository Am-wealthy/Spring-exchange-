import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Share2,
  Volume2,
  VolumeX,
  Play,
  Check,
  ChevronUp,
  ChevronDown,
  User,
  X,
  Send,
} from 'lucide-react';
import { CampusVideo, StudentProfile } from '../types';
import {
  optimizeCloudinaryImageUrl,
  optimizeCloudinaryVideoUrl,
} from '../utils/cloudinaryMedia';
import { resolveVideoPosterUrl } from '../utils/videoMedia';
import { loadSoundEnabledPreference, saveSoundEnabledPreference } from '../utils/soundPrefs';
import { getLevelDisplayLabel } from '../utils/marketplace';

interface TikTokVideoFeedProps {
  videos: CampusVideo[];
  currentUser: StudentProfile;
  onToggleLike: (videoId: string) => void;
  onAddComment: (videoId: string, text: string) => void;
  onSelectStudentProfile: (video: CampusVideo) => void;
  onShareVideo?: (videoId: string) => void;
  hasMoreVideos?: boolean;
  isLoadingMoreVideos?: boolean;
  onLoadMoreVideos?: () => void;
}

interface TikTokSlideProps {
  video: CampusVideo;
  currentUser: StudentProfile;
  isActive: boolean;
  isNext: boolean;
  isMuted: boolean;
  autoMutedByPolicy: boolean;
  onToggleMute: () => void;
  onUnmuteFromPolicy: () => void;
  onAutoMutedByPolicy: () => void;
  onToggleLike: (videoId: string) => void;
  onAddComment: (videoId: string, text: string) => void;
  onSelectStudentProfile: (video: CampusVideo) => void;
  onShareVideo?: (videoId: string) => void;
  onScrollPrev?: () => void;
  onScrollNext?: () => void;
  hasPrev: boolean;
  hasNext: boolean;
}

const TikTokSlide: React.FC<TikTokSlideProps> = ({
  video,
  currentUser,
  isActive,
  isNext,
  isMuted,
  autoMutedByPolicy,
  onToggleMute,
  onUnmuteFromPolicy,
  onAutoMutedByPolicy,
  onToggleLike,
  onAddComment,
  onSelectStudentProfile,
  onShareVideo,
  onScrollPrev,
  onScrollNext,
  hasPrev,
  hasNext,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const userPausedRef = useRef(false);
  const [isPaused, setIsPaused] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [commentInput, setCommentInput] = useState('');

  const attemptImmediatePlay = useCallback(async () => {
    const el = videoRef.current;
    if (!el || !isActive || userPausedRef.current) return;

    if (!el.paused) {
      setIsPaused(false);
      return;
    }

    el.muted = isMuted;
    el.volume = 1;
    try {
      await el.play();
      setIsPaused(false);
    } catch {
      if (!el.muted) {
        el.muted = true;
        el.volume = 1;
        onAutoMutedByPolicy();
        try {
          await el.play();
          setIsPaused(false);
        } catch {
          setIsPaused(true);
        }
      } else {
        setIsPaused(true);
      }
    }
  }, [isActive, isMuted, onAutoMutedByPolicy]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = isMuted;
    el.volume = 1;
  }, [isMuted]);

  useLayoutEffect(() => {
    const el = videoRef.current;
    if (!el) return;

    if (isActive) {
      userPausedRef.current = false;
      if (el.currentTime > 0.1) {
        el.currentTime = 0;
      }
      setIsPaused(false);
      void attemptImmediatePlay();
    } else {
      el.pause();
      setShowComments(false);
    }
  }, [isActive, video.id, attemptImmediatePlay]);

  const handleTogglePlay = () => {
    const el = videoRef.current;
    if (!el) return;

    if (autoMutedByPolicy && isMuted) {
      el.muted = false;
      el.volume = 1;
      onUnmuteFromPolicy();
      if (el.paused) {
        userPausedRef.current = false;
        el.play().then(() => setIsPaused(false)).catch(() => {});
      }
      return;
    }

    if (el.paused) {
      userPausedRef.current = false;
      el.muted = isMuted;
      el.volume = 1;
      el.play()
        .then(() => setIsPaused(false))
        .catch(() => {});
    } else {
      userPausedRef.current = true;
      el.pause();
      setIsPaused(true);
    }
  };

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard
        .writeText(
          `Watch "${video.title}" by ${video.studentName} (${video.department}) on Spring Market!`
        )
        .catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    onShareVideo?.(video.id);
  };

  const handleSubmitComment = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentInput.trim();
    if (!trimmed) return;
    onAddComment(video.id, trimmed);
    setCommentInput('');
  };

  return (
    <article
      className="h-full w-full snap-start snap-always relative flex items-center justify-center bg-black overflow-hidden select-none"
      aria-label={video.title}
    >
      {/* Centered 9:16 Stage on Desktop, Full-Screen on Mobile */}
      <div className="relative w-full h-full md:max-w-[440px] md:h-[94%] md:rounded-3xl overflow-hidden bg-[#060A24] shadow-2xl">
        <video
          ref={videoRef}
          src={optimizeCloudinaryVideoUrl(video.videoUrl)}
          poster={resolveVideoPosterUrl(video.videoUrl, video.thumbnailUrl)}
          preload={isActive || isNext ? 'auto' : 'none'}
          autoPlay={isActive}
          loop
          playsInline
          muted={isMuted}
          onLoadedMetadata={() => {
            if (isActive && videoRef.current?.paused && !userPausedRef.current) {
              void attemptImmediatePlay();
            }
          }}
          onLoadedData={() => {
            if (isActive && videoRef.current?.paused && !userPausedRef.current) {
              void attemptImmediatePlay();
            }
          }}
          onCanPlay={() => {
            if (isActive && videoRef.current?.paused && !userPausedRef.current) {
              void attemptImmediatePlay();
            }
          }}
          onPlaying={() => setIsPaused(false)}
          onClick={handleTogglePlay}
          className="w-full h-full object-cover cursor-pointer"
        />

        {/* Paused Overlay */}
        {isPaused && !showComments && (
          <div
            onClick={handleTogglePlay}
            className="absolute inset-0 flex items-center justify-center bg-black/25 cursor-pointer z-10"
          >
            <div className="w-16 h-16 rounded-full bg-white/25 backdrop-blur-md flex items-center justify-center text-white">
              <Play className="w-8 h-8 fill-white ml-1" />
            </div>
          </div>
        )}

        {/* Top Activity Pill + Mute Control */}
        <div className="absolute top-4 left-4 right-4 flex items-center justify-between z-20 pointer-events-none">
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-black/55 text-white backdrop-blur-md border border-white/15 pointer-events-auto">
            {video.activityType}
          </span>

          <div className="flex items-center gap-2 pointer-events-auto">
            {autoMutedByPolicy && isMuted && (
              <button
                type="button"
                onClick={onUnmuteFromPolicy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-bold shadow-lg transition cursor-pointer"
                aria-label="Tap for sound"
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Tap for Sound</span>
              </button>
            )}
            <button
              type="button"
              onClick={onToggleMute}
              className="p-2.5 rounded-full bg-black/55 hover:bg-black/75 text-white backdrop-blur-md transition cursor-pointer"
              aria-label={isMuted ? 'Unmute video' : 'Mute video'}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Right Floating TikTok Action Rail */}
        <div className="absolute right-3 bottom-20 flex flex-col items-center gap-4 z-20">
          {/* Student Profile Avatar */}
          <button
            type="button"
            onClick={() => onSelectStudentProfile(video)}
            className="relative group cursor-pointer"
            aria-label={`View ${video.studentName}'s profile`}
            title={`View ${video.studentName}'s products & videos`}
          >
            {video.studentAvatarUrl ? (
              <img
                src={optimizeCloudinaryImageUrl(video.studentAvatarUrl, { width: 120 })}
                alt={video.studentName}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border-2 border-white shadow-lg group-hover:scale-105 transition"
              />
            ) : (
              <div className="w-11 h-11 rounded-full bg-[#0B1340] text-[#4CC417] border-2 border-white shadow-lg flex items-center justify-center font-bold text-sm">
                {video.studentName.charAt(0)}
              </div>
            )}
            <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#4CC417] text-[#0B1340] flex items-center justify-center text-[10px] font-bold border border-white">
              <User className="w-2.5 h-2.5" />
            </span>
          </button>

          {/* Like Button */}
          <button
            type="button"
            onClick={() => onToggleLike(video.id)}
            className="flex flex-col items-center gap-1 text-white active:scale-90 transition cursor-pointer"
            aria-label="Like video"
          >
            <div
              className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md transition ${
                video.isLiked
                  ? 'bg-[#DC2626] text-white shadow-lg'
                  : 'bg-black/50 text-white hover:bg-black/70'
              }`}
            >
              <Heart className={`w-5 h-5 ${video.isLiked ? 'fill-white' : ''}`} />
            </div>
            <span className="text-xs font-bold drop-shadow-md tabular-nums">
              {video.likes}
            </span>
          </button>

          {/* Comment Button */}
          <button
            type="button"
            onClick={() => setShowComments(true)}
            className="flex flex-col items-center gap-1 text-white active:scale-90 transition cursor-pointer"
            aria-label={`Comment on video (${video.comments.length})`}
          >
            <div className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center backdrop-blur-md transition">
              <MessageCircle className="w-5 h-5" />
            </div>
            <span className="text-xs font-bold drop-shadow-md tabular-nums">
              {video.comments.length}
            </span>
          </button>

          {/* Share Button */}
          <button
            type="button"
            onClick={handleShare}
            className="flex flex-col items-center gap-1 text-white active:scale-90 transition cursor-pointer"
            aria-label="Share video"
          >
            <div className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center backdrop-blur-md transition">
              {copied ? <Check className="w-5 h-5 text-[#6BE33A]" /> : <Share2 className="w-5 h-5" />}
            </div>
            <span className="text-[11px] font-semibold drop-shadow-md">
              {copied ? 'Copied' : 'Share'}
            </span>
          </button>
        </div>

        {/* Bottom Caption & Clickable Author Info */}
        <div className="absolute bottom-0 inset-x-0 p-4 pr-18 bg-gradient-to-t from-black/90 via-black/55 to-transparent z-10 text-white">
          <button
            type="button"
            onClick={() => onSelectStudentProfile(video)}
            className="inline-flex items-center gap-2 mb-1.5 text-left hover:underline cursor-pointer"
          >
            <span className="font-extrabold text-sm text-white">
              @{video.studentName.replace(/\s+/g, '').toLowerCase()}
            </span>
            <span className="text-[11px] text-[#6BE33A] font-semibold">
              • {video.department} • {getLevelDisplayLabel(video.level)}
            </span>
          </button>

          <h3 className="font-bold text-sm text-white leading-snug">
            {video.title}
          </h3>

          <p className="text-xs text-slate-200 mt-1 line-clamp-2 leading-relaxed">
            {video.caption}
          </p>

          <div className="flex items-center gap-3 mt-1.5">
            <span className="text-[10px] text-slate-400">
              {video.timestamp} • {video.duration}
            </span>
            <button
              type="button"
              onClick={() => setShowComments(true)}
              className="text-[11px] font-bold text-[#6BE33A] hover:text-white underline cursor-pointer"
            >
              {video.comments.length === 0
                ? 'Be first to comment'
                : `View ${video.comments.length} ${video.comments.length === 1 ? 'comment' : 'comments'}`}
            </button>
          </div>
        </div>

        {/* Slide-Up Comments Drawer */}
        {showComments && (
          <div
            className="absolute inset-0 z-30 bg-black/45 flex flex-col justify-end"
            onClick={() => setShowComments(false)}
          >
            <div
              className="bg-white dark:bg-[#0B1340] text-[#0B1340] dark:text-white rounded-t-3xl h-[68%] flex flex-col shadow-2xl overflow-hidden border-t border-slate-200 dark:border-[#1E2E7A]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drawer Header */}
              <div className="px-4 py-3 border-b border-slate-100 dark:border-[#1E2E7A] flex items-center justify-between flex-shrink-0">
                <div>
                  <h4 className="font-heading font-extrabold text-sm text-[#0B1340] dark:text-white">
                    Comments ({video.comments.length})
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-300">
                    Posted by {video.studentName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowComments(false)}
                  className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-[#14205C] text-slate-500 dark:text-slate-300 transition cursor-pointer"
                  aria-label="Close comments"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Comments List */}
              <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 bg-[#F8FAFC] dark:bg-[#060A24]">
                {video.comments.length === 0 ? (
                  <div className="py-10 text-center">
                    <MessageCircle className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-1.5" />
                    <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">No comments yet</p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-400 mt-0.5">
                      Drop a question or encourage your fellow Wordspring member!
                    </p>
                  </div>
                ) : (
                  video.comments.map((comment) => {
                    const isPoster =
                      comment.authorName.toLowerCase() === video.studentName.toLowerCase();
                    return (
                      <div key={comment.id} className="flex items-start gap-2.5">
                        {comment.authorAvatarUrl ? (
                          <img
                            src={optimizeCloudinaryImageUrl(comment.authorAvatarUrl, { width: 96 })}
                            alt={comment.authorName}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-8 h-8 rounded-full object-cover flex-shrink-0 border border-slate-200 dark:border-[#24368A]"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-[#0B1340] dark:bg-[#14205C] text-[#4CC417] flex items-center justify-center font-bold text-xs flex-shrink-0 border border-[#4CC417]/40">
                            {comment.authorName.charAt(0)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 bg-white dark:bg-[#14205C] rounded-2xl px-3 py-2 border border-slate-100 dark:border-[#24368A] shadow-2xs">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-xs text-[#0B1340] dark:text-white">
                              {comment.authorName}
                            </span>
                            {isPoster && (
                              <span className="px-1.5 py-0.2 rounded bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A] text-[9px] font-extrabold uppercase">
                                Creator
                              </span>
                            )}
                            <span className="text-[10px] text-slate-400 dark:text-slate-400">
                              • {comment.authorDepartment}
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-200 mt-0.5 leading-relaxed break-words">
                            {comment.text}
                          </p>
                          <span className="text-[10px] text-slate-400 dark:text-slate-400 block mt-1">
                            {comment.timestamp}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Add Comment Form */}
              <form
                onSubmit={handleSubmitComment}
                className="p-3 bg-white dark:bg-[#0B1340] border-t border-slate-200 dark:border-[#1E2E7A] flex items-center gap-2 flex-shrink-0"
              >
                {currentUser.avatarUrl ? (
                  <img
                    src={optimizeCloudinaryImageUrl(currentUser.avatarUrl, { width: 96 })}
                    alt={currentUser.name}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-[#24368A] flex-shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#0B1340] dark:bg-[#14205C] text-[#4CC417] flex items-center justify-center font-bold text-xs flex-shrink-0 border border-[#4CC417]/40">
                    {currentUser.name.charAt(0)}
                  </div>
                )}
                <input
                  type="text"
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  placeholder="Add a comment..."
                  className="flex-1 px-3.5 py-2 text-xs bg-slate-100 dark:bg-[#14205C] text-[#0B1340] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-400 rounded-full focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417] border border-transparent focus:border-[#4CC417]"
                />
                <button
                  type="submit"
                  disabled={!commentInput.trim()}
                  className="p-2 rounded-full bg-[#4CC417] hover:bg-[#5CD624] disabled:opacity-40 text-[#0B1340] transition cursor-pointer flex-shrink-0"
                  aria-label="Send comment"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* Desktop Quick Up / Down Scroll Controls */}
      <div className="hidden md:flex flex-col gap-2 absolute right-6 top-1/2 -translate-y-1/2 z-20">
        <button
          type="button"
          onClick={onScrollPrev}
          disabled={!hasPrev}
          className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-30 text-white backdrop-blur-md flex items-center justify-center transition cursor-pointer"
          aria-label="Previous video"
        >
          <ChevronUp className="w-6 h-6" />
        </button>
        <button
          type="button"
          onClick={onScrollNext}
          disabled={!hasNext}
          className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 disabled:opacity-30 text-white backdrop-blur-md flex items-center justify-center transition cursor-pointer"
          aria-label="Next video"
        >
          <ChevronDown className="w-6 h-6" />
        </button>
      </div>
    </article>
  );
};

export const TikTokVideoFeed: React.FC<TikTokVideoFeedProps> = ({
  videos,
  currentUser,
  onToggleLike,
  onAddComment,
  onSelectStudentProfile,
  onShareVideo,
  hasMoreVideos = false,
  isLoadingMoreVideos = false,
  onLoadMoreVideos,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(() => !loadSoundEnabledPreference());
  const [autoMutedByPolicy, setAutoMutedByPolicy] = useState(false);

  const handleToggleMute = useCallback(() => {
    setAutoMutedByPolicy(false);
    setIsMuted((prev) => {
      const nextMuted = !prev;
      saveSoundEnabledPreference(!nextMuted);
      return nextMuted;
    });
  }, []);

  const handleAutoMutedByPolicy = useCallback(() => {
    setAutoMutedByPolicy(true);
    setIsMuted(true);
  }, []);

  const handleUnmuteFromPolicy = useCallback(() => {
    setAutoMutedByPolicy(false);
    setIsMuted(false);
    saveSoundEnabledPreference(true);
  }, []);

  const handleScroll = () => {
    const container = containerRef.current;
    if (!container) return;
    const slideHeight = container.clientHeight;
    if (slideHeight > 0) {
      const nextIndex = Math.round(container.scrollTop / slideHeight);
      if (nextIndex !== activeIndex && nextIndex >= 0 && nextIndex < videos.length) {
        setActiveIndex(nextIndex);
        if (hasMoreVideos && onLoadMoreVideos && !isLoadingMoreVideos && nextIndex >= videos.length - 2) {
          onLoadMoreVideos();
        }
      }
    }
  };

  const scrollToSlide = (index: number) => {
    const container = containerRef.current;
    if (!container) return;
    const clamped = Math.max(0, Math.min(videos.length - 1, index));
    container.scrollTo({
      top: clamped * container.clientHeight,
      behavior: 'smooth',
    });
    setActiveIndex(clamped);
    if (hasMoreVideos && onLoadMoreVideos && !isLoadingMoreVideos && clamped >= videos.length - 2) {
      onLoadMoreVideos();
    }
  };

  if (videos.length === 0) {
    return (
      <div className="h-[calc(100dvh-3.75rem-4rem)] md:h-[calc(100dvh-4rem)] bg-black text-white flex items-center justify-center p-6 text-center">
        <p className="text-sm text-slate-300">No church videos posted yet.</p>
      </div>
    );
  }

  return (
    <section
      ref={containerRef}
      onScroll={handleScroll}
      aria-label="Wordspring Video Reel Feed"
      className="w-full h-[calc(100dvh-3.75rem-4rem)] md:h-[calc(100dvh-4rem)] snap-y snap-mandatory overflow-y-scroll no-scrollbar bg-black relative"
    >
      {videos.map((video, idx) => (
        <TikTokSlide
          key={video.id}
          video={video}
          currentUser={currentUser}
          isActive={idx === activeIndex}
          isNext={idx === activeIndex + 1}
          isMuted={isMuted}
          autoMutedByPolicy={autoMutedByPolicy}
          onToggleMute={handleToggleMute}
          onUnmuteFromPolicy={handleUnmuteFromPolicy}
          onAutoMutedByPolicy={handleAutoMutedByPolicy}
          onToggleLike={onToggleLike}
          onAddComment={onAddComment}
          onSelectStudentProfile={onSelectStudentProfile}
          onShareVideo={onShareVideo}
          onScrollPrev={() => scrollToSlide(idx - 1)}
          onScrollNext={() => scrollToSlide(idx + 1)}
          hasPrev={idx > 0}
          hasNext={idx < videos.length - 1}
        />
      ))}
      {hasMoreVideos && onLoadMoreVideos && (
        <div className="snap-start py-6 bg-black flex justify-center">
          <button
            type="button"
            disabled={isLoadingMoreVideos}
            onClick={onLoadMoreVideos}
            className="px-5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition cursor-pointer disabled:opacity-60"
          >
            {isLoadingMoreVideos ? 'Loading more reels...' : 'Load More Reels'}
          </button>
        </div>
      )}
    </section>
  );
};

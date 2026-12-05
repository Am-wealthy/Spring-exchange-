import React, { useCallback, useState, useRef, useEffect } from 'react';
import {
  X,
  Play,
  Volume2,
  VolumeX,
  Heart,
  MessageCircle,
  Share2,
  Check,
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

interface VideoPlayerModalProps {
  video: CampusVideo | null;
  currentUser: StudentProfile;
  initialShowComments?: boolean;
  onClose: () => void;
  onToggleLike: (videoId: string) => void;
  onAddComment: (videoId: string, text: string) => void;
  onShareVideo?: (videoId: string) => void;
}

export const VideoPlayerModal: React.FC<VideoPlayerModalProps> = ({
  video,
  currentUser,
  initialShowComments = false,
  onClose,
  onToggleLike,
  onAddComment,
  onShareVideo,
}) => {
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(() => !loadSoundEnabledPreference());
  const [autoMutedByPolicy, setAutoMutedByPolicy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showComments, setShowComments] = useState(initialShowComments);
  const [commentInput, setCommentInput] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const userPausedRef = useRef(false);

  const attemptImmediatePlay = useCallback(async () => {
    const el = videoRef.current;
    if (!el || userPausedRef.current) return;
    el.muted = isMuted;
    el.volume = 1;
    try {
      await el.play();
      setIsPlaying(true);
    } catch {
      if (!el.muted) {
        el.muted = true;
        el.volume = 1;
        setIsMuted(true);
        setAutoMutedByPolicy(true);
        try {
          await el.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
        }
      } else {
        setIsPlaying(false);
      }
    }
  }, [isMuted]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = isMuted;
    el.volume = 1;
  }, [isMuted]);

  useEffect(() => {
    setShowComments(initialShowComments);
    setCommentInput('');
    userPausedRef.current = false;
    setAutoMutedByPolicy(false);
    if (video?.id) {
      void attemptImmediatePlay();
    }
  }, [video?.id, initialShowComments, attemptImmediatePlay]);

  if (!video) return null;

  const handleUnmuteFromPolicy = () => {
    setAutoMutedByPolicy(false);
    setIsMuted(false);
    saveSoundEnabledPreference(true);
    if (videoRef.current) {
      videoRef.current.muted = false;
      videoRef.current.volume = 1;
    }
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (autoMutedByPolicy && isMuted) {
      handleUnmuteFromPolicy();
      if (el.paused) {
        userPausedRef.current = false;
        el.play().then(() => setIsPlaying(true)).catch(() => {});
      }
      return;
    }
    if (!el.paused) {
      userPausedRef.current = true;
      el.pause();
      setIsPlaying(false);
    } else {
      userPausedRef.current = false;
      el.muted = isMuted;
      el.volume = 1;
      el.play()
        .then(() => setIsPlaying(true))
        .catch(() => {});
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setAutoMutedByPolicy(false);
    setIsMuted(nextMuted);
    saveSoundEnabledPreference(!nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
      videoRef.current.volume = 1;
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
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={video.title}
    >
      <div className="relative bg-[#0B1340] rounded-3xl shadow-2xl max-w-sm sm:max-w-md w-full overflow-hidden flex flex-col aspect-[9/16] max-h-[88vh] border border-[#1E2E7A]">
        {/* Video Player */}
        <div className="relative w-full h-full bg-black flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            src={optimizeCloudinaryVideoUrl(video.videoUrl)}
            poster={resolveVideoPosterUrl(video.videoUrl, video.thumbnailUrl)}
            preload="auto"
            autoPlay
            loop
            playsInline
            muted={isMuted}
            onCanPlay={() => {
              if (videoRef.current?.paused && !userPausedRef.current) {
                void attemptImmediatePlay();
              }
            }}
            onPlaying={() => setIsPlaying(true)}
            onClick={togglePlay}
            className="w-full h-full object-cover cursor-pointer"
          />

          {/* Center Play/Pause Indicator if paused */}
          {!isPlaying && !showComments && (
            <div
              onClick={togglePlay}
              className="absolute inset-0 flex items-center justify-center bg-black/30 cursor-pointer"
            >
              <div className="w-16 h-16 rounded-full bg-white/30 backdrop-blur-md flex items-center justify-center text-white">
                <Play className="w-8 h-8 fill-white ml-1" />
              </div>
            </div>
          )}

          {/* Top Bar with Close, Audio, Share */}
          <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-20">
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-black/50 text-white backdrop-blur-md border border-white/20">
              {video.activityType}
            </span>

            <div className="flex items-center gap-2">
              {autoMutedByPolicy && isMuted && (
                <button
                  type="button"
                  onClick={handleUnmuteFromPolicy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-[11px] font-bold shadow-md transition cursor-pointer"
                  aria-label="Tap for sound"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Tap for Sound</span>
                </button>
              )}
              <button
                type="button"
                onClick={toggleMute}
                className="p-2 rounded-full bg-black/50 text-white hover:bg-black/70 backdrop-blur-md transition cursor-pointer"
                aria-label={isMuted ? 'Unmute video' : 'Mute video'}
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={handleShare}
                className="p-2 rounded-full bg-black/50 text-white hover:bg-black/70 backdrop-blur-md transition cursor-pointer"
                title="Share video link"
                aria-label="Share video"
              >
                {copied ? <Check className="w-4 h-4 text-[#6BE33A]" /> : <Share2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full bg-black/60 text-white hover:bg-black/90 backdrop-blur-md transition cursor-pointer"
                aria-label="Close video player"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Right Floating Interaction Buttons (Like & Comments) */}
          <div className="absolute right-3 bottom-24 flex flex-col items-center gap-3 z-20">
            <button
              type="button"
              onClick={() => onToggleLike(video.id)}
              className="flex flex-col items-center gap-0.5 text-white active:scale-90 transition cursor-pointer"
              aria-label="Like video"
            >
              <div
                className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-md transition ${
                  video.isLiked
                    ? 'bg-red-600 text-white shadow-lg'
                    : 'bg-black/50 text-white hover:bg-black/70'
                }`}
              >
                <Heart
                  className={`w-5 h-5 ${video.isLiked ? 'fill-white' : ''}`}
                />
              </div>
              <span className="text-xs font-bold drop-shadow-md">
                {video.likes}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowComments(true)}
              className="flex flex-col items-center gap-0.5 text-white active:scale-90 transition cursor-pointer"
              aria-label={`View comments (${video.comments.length})`}
            >
              <div className="w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center backdrop-blur-md transition">
                <MessageCircle className="w-5 h-5" />
              </div>
              <span className="text-xs font-bold drop-shadow-md">
                {video.comments.length}
              </span>
            </button>
          </div>

          {/* Bottom Details Overlay */}
          <div className="absolute bottom-0 inset-x-0 p-4 pr-16 bg-gradient-to-t from-black via-black/70 to-transparent z-10 text-white">
            <div className="flex items-center gap-2 mb-1.5">
              <div className="w-8 h-8 rounded-full bg-[#0B1340] border border-[#4CC417]/60 flex items-center justify-center font-bold text-xs text-[#4CC417]">
                {video.studentName.charAt(0)}
              </div>
              <div>
                <span className="font-bold text-sm text-white block">
                  {video.studentName}
                </span>
                <span className="text-[11px] text-slate-300">
                  {video.department} • {getLevelDisplayLabel(video.level)} ({video.timestamp})
                </span>
              </div>
            </div>

            <h3 className="font-bold text-sm text-white leading-snug">
              {video.title}
            </h3>

            <p className="text-xs text-slate-200 mt-1 line-clamp-2 leading-relaxed">
              {video.caption}
            </p>

            <button
              type="button"
              onClick={() => setShowComments(true)}
              className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white transition cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>
                {video.comments.length === 0
                  ? 'Add a comment'
                  : `See ${video.comments.length} ${video.comments.length === 1 ? 'comment' : 'comments'}`}
              </span>
            </button>
          </div>

          {/* Comments Drawer inside Modal */}
          {showComments && (
            <div
              className="absolute inset-0 z-30 bg-black/50 flex flex-col justify-end"
              onClick={() => setShowComments(false)}
            >
              <div
                className="bg-white dark:bg-[#0B1340] text-[#0B1340] dark:text-white rounded-t-3xl h-[70%] flex flex-col shadow-2xl overflow-hidden border-t border-slate-200 dark:border-[#1E2E7A]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-4 py-3 border-b border-slate-100 dark:border-[#1E2E7A] flex items-center justify-between flex-shrink-0">
                  <div>
                    <h4 className="font-heading font-extrabold text-sm text-[#0B1340] dark:text-white">
                      Comments on Video ({video.comments.length})
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-300 truncate max-w-[230px]">
                      {video.title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowComments(false)}
                    className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-[#14205C] text-slate-500 dark:text-slate-300 transition cursor-pointer"
                    aria-label="Close comments drawer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 bg-[#F8FAFC] dark:bg-[#060A24]">
                  {video.comments.length === 0 ? (
                    <div className="py-10 text-center">
                      <MessageCircle className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-1.5" />
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">No comments yet</p>
                      <p className="text-[11px] text-slate-400 dark:text-slate-400 mt-0.5">
                        Comments from Wordspring Church members will appear here.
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
                    placeholder={
                      currentUser.name.toLowerCase() === video.studentName.toLowerCase()
                        ? 'Reply to your comments...'
                        : 'Add a comment...'
                    }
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
      </div>
    </div>
  );
};

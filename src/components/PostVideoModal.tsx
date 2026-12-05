import React, { useState, useRef, useEffect } from 'react';
import { X, Film, Upload, FileVideo, Video } from 'lucide-react';
import { ensureAuthenticatedSupabaseUid, supabase } from '../lib/supabase';
import { getCloudinaryVideoPosterUrl } from '../utils/cloudinaryMedia';
import { uploadCampusMediaFile } from '../utils/mediaUpload';
import { mapSupabaseVideoToCampusVideo, SupabaseVideoRow } from '../utils/supabaseMappers';
import { captureVideoFirstFrame } from '../utils/videoMedia';
import { CampusVideo, StudentProfile } from '../types';
import { WORDSPRING_DEPARTMENTS, getLevelDisplayLabel } from '../utils/marketplace';

interface PostVideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddVideo: (video: CampusVideo) => void;
  profile?: StudentProfile;
}

export const PostVideoModal: React.FC<PostVideoModalProps> = ({
  isOpen,
  onClose,
  onAddVideo,
  profile,
}) => {
  const [title, setTitle] = useState('');
  const [activityType, setActivityType] = useState<CampusVideo['activityType']>('Class Lecture');
  const [studentName, setStudentName] = useState(profile?.name || '');
  const [department, setDepartment] = useState(profile?.department || 'Business & Trades');
  const [level, setLevel] = useState<string>(profile?.level || 'ND2');
  const [caption, setCaption] = useState('');
  
  // Device video upload state
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string | null>(null);
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [videoThumbnailUrl, setVideoThumbnailUrl] = useState<string>('');
  const [uploadError, setUploadError] = useState('');
  const [isUploadingCloud, setIsUploadingCloud] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen && profile) {
      setStudentName(profile.name);
      setDepartment(profile.department);
      setLevel(profile.level);
    }
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleVideoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const looksLikeVideo =
      file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|3gp|mkv)$/i.test(file.name);
    if (!looksLikeVideo) {
      setUploadError('Please select a valid video file from your device (MP4, MOV, WebM).');
      return;
    }

    setUploadError('');
    setVideoFile(file);

    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
    }
    const localUrl = URL.createObjectURL(file);
    setVideoPreviewUrl(localUrl);
    setThumbnailFile(null);
    setVideoThumbnailUrl('');

    void captureVideoFirstFrame(file).then((captured) => {
      if (captured) {
        setThumbnailFile(captured.file);
        setVideoThumbnailUrl(captured.dataUrl);
      }
    });
    e.target.value = '';
  };

  const handleTriggerPicker = () => {
    fileInputRef.current?.click();
  };

  const handleTriggerCamera = () => {
    cameraInputRef.current?.click();
  };

  const handleClearVideo = () => {
    setVideoFile(null);
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
      setVideoPreviewUrl(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || title.trim().length < 3) {
      setUploadError('Video title must be at least 3 characters.');
      return;
    }
    if (!videoFile) {
      setUploadError('Please choose a video from your phone gallery or camera.');
      return;
    }

    setIsUploadingCloud(true);
    setUploadError('');
    try {
      const uid = await ensureAuthenticatedSupabaseUid();
      if (!uid) {
        throw new Error(
          'Your sign-in session expired. Please sign in again before uploading a church video.'
        );
      }

      const uploaded = await uploadCampusMediaFile(videoFile, 'video');
      if (uploaded.mediaType !== 'video') {
        throw new Error('Please choose a valid MP4, MOV, or WebM video file.');
      }

      let resolvedThumbnailUrl: string | null =
        getCloudinaryVideoPosterUrl(uploaded.url) || null;
      if (!resolvedThumbnailUrl) {
        const frameFile =
          thumbnailFile || (await captureVideoFirstFrame(videoFile))?.file || null;
        if (frameFile) {
          try {
            const uploadedThumb = await uploadCampusMediaFile(frameFile, 'video');
            if (uploadedThumb.url && !uploadedThumb.url.startsWith('data:')) {
              resolvedThumbnailUrl = uploadedThumb.url;
            }
          } catch {
            // Non-blocking: VideoThumbnail renders the real video first frame when thumbnail_url is null
          }
        }
      }

      const captionText =
        caption.trim() ||
        `Shared at Wordspring by ${studentName.trim()} (${department}).`;

      const { data, error } = await supabase
        .from('videos')
        .insert({
          uploader_id: uid,
          title: title.trim(),
          caption: captionText,
          video_url: uploaded.url,
          thumbnail_url: resolvedThumbnailUrl,
        })
        .select('*')
        .single();

      if (error || !data) {
        const msg = error?.message || 'Could not publish video to database.';
        if (/videos_video_url_check/i.test(msg)) {
          throw new Error(
            'Your video uploaded to storage, but Supabase videos_video_url_check still blocks non-Cloudinary URLs. Please run the SQL update in Supabase SQL Editor.'
          );
        }
        throw new Error(msg);
      }

      const newVideo: CampusVideo = {
        ...mapSupabaseVideoToCampusVideo(data as SupabaseVideoRow, {
          id: uid,
          full_name: studentName.trim(),
          avatar_url: profile?.avatarUrl || null,
        }),
        department,
        level,
        activityType,
      };

      onAddVideo(newVideo);
      setTitle('');
      setCaption('');
      setVideoFile(null);
      setThumbnailFile(null);
      setVideoThumbnailUrl('');
      if (videoPreviewUrl) {
        URL.revokeObjectURL(videoPreviewUrl);
        setVideoPreviewUrl(null);
      }
      onClose();
    } catch (err: any) {
      const msg = String(err?.message || 'Could not upload video.');
      if (/^failed to fetch$/i.test(msg.trim())) {
        setUploadError(
          'Network error while publishing video. Please check your connection and try again.'
        );
      } else {
        setUploadError(msg);
      }
    } finally {
      setIsUploadingCloud(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="relative bg-white dark:bg-[#0B1340] rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-100 dark:border-[#1E2E7A] max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-b-2 border-[#4CC417] text-white px-5 sm:px-6 py-4 flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#4CC417]/20 border border-[#4CC417]/50 flex items-center justify-center font-bold">
              <Film className="w-4 h-4 text-[#4CC417]" />
            </div>
            <div>
              <h2 className="font-heading font-extrabold text-lg text-white">
                Post Wordspring Video of the Day
              </h2>
              <p className="text-xs text-white/80">
                Share worship, sermon clips, fellowship &amp; community moments
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/20 text-white transition"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4 flex-1">
          {/* Direct Phone/Device Video Picker */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1.5 flex items-center justify-between">
              <span>Choose Video from Phone *</span>
              <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">Camera roll or files</span>
            </label>

            {/* Hidden native inputs: existing device gallery/files vs optional live camera */}
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/*"
              onChange={handleVideoFileChange}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="video/*"
              capture="environment"
              onChange={handleVideoFileChange}
              className="hidden"
            />

            {!videoPreviewUrl ? (
              <div className="border-2 border-dashed border-[#C6D2EC] dark:border-[#24368A] hover:border-[#4CC417] bg-[#EEF2FB]/60 dark:bg-[#080E30] rounded-2xl p-5 text-center transition flex flex-col items-center justify-center gap-3">
                <div className="w-12 h-12 rounded-full bg-white dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] shadow-md flex items-center justify-center">
                  <Upload className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-bold text-xs sm:text-sm text-slate-800 dark:text-slate-100">
                    Upload an existing video or record a new clip
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Select MP4, MOV, or WebM saved on your phone or computer
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                  <button
                    type="button"
                    onClick={handleTriggerPicker}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold shadow-xs transition cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Choose Existing Video</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleTriggerCamera}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#14205C] hover:bg-slate-100 dark:hover:bg-[#1D2B6F] text-[#0B1340] dark:text-slate-100 border border-[#C6D2EC] dark:border-[#24368A] text-xs font-bold shadow-2xs transition cursor-pointer"
                  >
                    <Video className="w-3.5 h-3.5 text-[#0B1340] dark:text-[#6BE33A]" />
                    <span>Record with Camera</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#C6D2EC] dark:border-[#24368A] bg-[#060A24] overflow-hidden relative">
                <video
                  src={videoPreviewUrl}
                  poster={videoThumbnailUrl || undefined}
                  controls
                  className="w-full max-h-48 object-contain bg-black"
                />
                <div className="bg-[#0B1340] text-white p-2.5 flex items-center justify-between text-xs border-t border-[#1E2E7A]">
                  <div className="flex items-center gap-2 truncate">
                    <FileVideo className="w-4 h-4 text-[#4CC417] flex-shrink-0" />
                    <span className="truncate font-medium">
                      {videoFile?.name || 'Selected church video clip'}
                    </span>
                    {videoFile && (
                      <span className="text-[10px] text-white/60">
                        ({(videoFile.size / (1024 * 1024)).toFixed(1)} MB)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleTriggerPicker}
                    className="text-xs text-[#6BE33A] hover:underline font-bold ml-2 flex-shrink-0 cursor-pointer"
                  >
                    Change Video
                  </button>
                </div>
              </div>
            )}

            {uploadError && (
              <p className="text-xs text-red-600 dark:text-red-400 font-medium mt-1">{uploadError}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Video Title / Activity *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Sunday Choir Ministration or Youth Fellowship Highlight"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:bg-white dark:focus:bg-[#14205C] focus:outline-none focus:ring-2 focus:ring-[#4CC417] font-medium"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Activity Category
              </label>
              <select
                value={activityType}
                onChange={(e) => setActivityType(e.target.value as any)}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417] font-medium"
              >
                <option value="Class Lecture">Sunday Service / Teaching</option>
                <option value="Lab / Practical">Ministry &amp; Workshop</option>
                <option value="Hostel Life">Fellowship &amp; Cell Life</option>
                <option value="Campus Hustle">Member Enterprise</option>
                <option value="Matric / Event">Church Event / Thanksgiving</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Member Group
              </label>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 rounded-xl font-bold"
              >
                <option value="ND1">{getLevelDisplayLabel('ND1')}</option>
                <option value="ND2">{getLevelDisplayLabel('ND2')}</option>
                <option value="HND1">{getLevelDisplayLabel('HND1')}</option>
                <option value="HND2">{getLevelDisplayLabel('HND2')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Member Name *
              </label>
              <input
                type="text"
                required
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 rounded-xl font-medium"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
                Ministry / Group
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 rounded-xl font-medium"
              >
                {WORDSPRING_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Caption */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-1">
              Caption / What&apos;s happening?
            </label>
            <textarea
              rows={2}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Tell your Wordspring family about this worship, fellowship, or ministry moment..."
              className="w-full px-3 py-2 text-xs sm:text-sm bg-slate-50 dark:bg-[#14205C] border border-slate-300 dark:border-[#24368A] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#4CC417]"
            />
          </div>

          {/* Modal Footer */}
          <div className="pt-3 border-t border-slate-100 dark:border-[#1E2E7A] flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-[#24368A] text-[#0B1340] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#14205C] text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isUploadingCloud}
              className="px-5 py-2 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] text-xs font-extrabold shadow-md transition active:scale-95 cursor-pointer disabled:opacity-60"
            >
              {isUploadingCloud ? 'Uploading Video...' : 'Publish Video'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

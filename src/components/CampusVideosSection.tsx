import React from 'react';
import { Play, Heart, Plus, Video } from 'lucide-react';
import { CampusVideo } from '../types';
import { VideoThumbnail } from './VideoThumbnail';

interface CampusVideosSectionProps {
  videos: CampusVideo[];
  onSelectVideo: (video: CampusVideo) => void;
  onOpenPostVideo: () => void;
}

export const CampusVideosSection: React.FC<CampusVideosSectionProps> = ({
  videos,
  onSelectVideo,
  onOpenPostVideo,
}) => {
  return (
    <section className="bg-white dark:bg-slate-900 border-b border-slate-200/90 dark:border-slate-800 py-3.5 px-3.5 sm:px-6 lg:px-8 shadow-2xs">
      <div className="max-w-7xl mx-auto">
        {/* Section Heading & "+ Post Video" link */}
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-red-600 text-white flex items-center justify-center shadow-xs">
              <Video className="w-3.5 h-3.5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="font-heading font-extrabold text-xs sm:text-sm text-slate-900 dark:text-slate-100 tracking-tight">
                  Wordspring Videos of the Day
                </h2>
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 uppercase tracking-wider">
                  Live Reels
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Worship, fellowship, ministry &amp; daily community life at Wordspring Church
              </p>
            </div>
          </div>

          <button
            onClick={onOpenPostVideo}
            className="inline-flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 text-red-700 dark:text-red-400 text-xs font-bold transition border border-red-200/60 dark:border-red-800/60 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Post Video</span>
          </button>
        </div>

        {/* Horizontal Scroll Reel of Videos */}
        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-1.5 pt-0.5 scroll-smooth">
          {/* Post Your Story Circle Button */}
          <button
            onClick={onOpenPostVideo}
            className="flex-shrink-0 w-28 sm:w-32 aspect-[9/14] rounded-2xl border-2 border-dashed border-red-300 dark:border-red-700/70 hover:border-red-500 bg-red-50/50 dark:bg-red-950/30 hover:bg-red-50 dark:hover:bg-red-950/50 transition flex flex-col items-center justify-center p-2 text-center group cursor-pointer"
          >
            <div className="w-10 h-10 rounded-full bg-red-600 group-hover:scale-110 text-white flex items-center justify-center shadow-xs transition mb-2">
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </div>
            <span className="text-xs font-bold text-red-700 dark:text-red-400 leading-tight">
              Post Today's Video
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">Service &amp; Fellowship</span>
          </button>

          {/* Videos List */}
          {videos.map((video) => (
            <div
              key={video.id}
              onClick={() => onSelectVideo(video)}
              className="flex-shrink-0 w-28 sm:w-32 aspect-[9/14] rounded-2xl overflow-hidden relative group cursor-pointer shadow-xs hover:shadow-md transition-all duration-200 bg-slate-900"
            >
              <VideoThumbnail
                videoUrl={video.videoUrl}
                thumbnailUrl={video.thumbnailUrl}
                alt={video.title}
                width={360}
                wrapperClassName="relative w-full h-full bg-slate-900"
                className="w-full h-full object-cover group-hover:scale-105 transition duration-300 opacity-90 group-hover:opacity-100"
              />

              {/* Gradient Dark Overlay */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/30 pointer-events-none" />

              {/* Play Icon Badge */}
              <div className="absolute top-2 right-2 p-1.5 rounded-full bg-black/40 backdrop-blur-xs text-white group-hover:bg-red-600 transition">
                <Play className="w-3 h-3 fill-white" />
              </div>

              {/* Activity Tag */}
              <div className="absolute top-2 left-2">
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-white/90 text-slate-900 shadow-xs backdrop-blur-xs">
                  {video.activityType}
                </span>
              </div>

              {/* Creator & Title Bottom Overlay */}
              <div className="absolute bottom-2 left-2 right-2 text-white">
                <p className="text-[11px] font-bold line-clamp-2 leading-tight text-white group-hover:text-amber-200 transition">
                  {video.title}
                </p>

                <div className="flex items-center justify-between text-[10px] text-slate-200 mt-1">
                  <span className="truncate max-w-[70px] font-medium">
                    {video.studentName}
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-red-300 font-semibold">
                    <Heart className="w-2.5 h-2.5 fill-red-400 text-red-400" />
                    {video.likes}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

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
    <section className="bg-white dark:bg-[#0B1340] border-b border-slate-200/90 dark:border-[#1E2E7A] py-3.5 px-3.5 sm:px-6 lg:px-8 shadow-2xs">
      <div className="max-w-7xl mx-auto">
        {/* Section Heading & "+ Post Video" link */}
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-[#0B1340] dark:bg-[#14205C] text-[#4CC417] flex items-center justify-center shadow-xs border border-[#4CC417]/40">
              <Video className="w-3.5 h-3.5 text-[#4CC417]" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h2 className="font-heading font-extrabold text-xs sm:text-sm text-[#0B1340] dark:text-white tracking-tight">
                  Wordspring Videos of the Day
                </h2>
                <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A] uppercase tracking-wider">
                  Live Reels
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-300">
                Worship, fellowship, ministry &amp; daily community life at Wordspring Church
              </p>
            </div>
          </div>

          <button
            onClick={onOpenPostVideo}
            className="inline-flex items-center gap-1 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#E1E9F8] dark:hover:bg-[#1D2B6F] text-[#0B1340] dark:text-[#6BE33A] text-xs font-bold transition border border-[#C6D2EC] dark:border-[#24368A] cursor-pointer"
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
            className="flex-shrink-0 w-28 sm:w-32 aspect-[9/14] rounded-2xl border-2 border-dashed border-[#C6D2EC] dark:border-[#24368A] hover:border-[#4CC417] bg-[#EEF2FB]/60 dark:bg-[#080E30] hover:bg-[#ECFBE5]/70 dark:hover:bg-[#14205C] transition flex flex-col items-center justify-center p-2 text-center group cursor-pointer"
          >
            <div className="w-10 h-10 rounded-full bg-[#4CC417] group-hover:scale-110 text-[#0B1340] flex items-center justify-center shadow-xs transition mb-2">
              <Plus className="w-5 h-5 stroke-[2.5]" />
            </div>
            <span className="text-xs font-bold text-[#0B1340] dark:text-[#6BE33A] leading-tight">
              Post Today's Video
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-300 mt-1">Service &amp; Fellowship</span>
          </button>

          {/* Videos List */}
          {videos.map((video) => (
            <div
              key={video.id}
              onClick={() => onSelectVideo(video)}
              className="flex-shrink-0 w-28 sm:w-32 aspect-[9/14] rounded-2xl overflow-hidden relative group cursor-pointer shadow-xs hover:shadow-md transition-all duration-200 bg-[#0B1340]"
            >
              <VideoThumbnail
                videoUrl={video.videoUrl}
                thumbnailUrl={video.thumbnailUrl}
                alt={video.title}
                width={360}
                wrapperClassName="relative w-full h-full bg-[#0B1340]"
                className="w-full h-full object-cover group-hover:scale-105 transition duration-300 opacity-90 group-hover:opacity-100"
              />

              {/* Gradient Dark Overlay */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/30 pointer-events-none" />

              {/* Play Icon Badge */}
              <div className="absolute top-2 right-2 p-1.5 rounded-full bg-black/40 backdrop-blur-xs text-white group-hover:bg-[#4CC417] group-hover:text-[#0B1340] transition">
                <Play className="w-3 h-3 fill-current" />
              </div>

              {/* Activity Tag */}
              <div className="absolute top-2 left-2">
                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-white/90 text-[#0B1340] shadow-xs backdrop-blur-xs">
                  {video.activityType}
                </span>
              </div>

              {/* Creator & Title Bottom Overlay */}
              <div className="absolute bottom-2 left-2 right-2 text-white">
                <p className="text-[11px] font-bold line-clamp-2 leading-tight text-white group-hover:text-[#6BE33A] transition">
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

import React from 'react';
import { X, ShoppingBag, Video, Flame, ChevronRight } from 'lucide-react';

interface PostChoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onChoosePostItem: () => void;
  onChoosePostVideo: () => void;
  onChoosePostFlashDrop: () => void;
}

export const PostChoiceModal: React.FC<PostChoiceModalProps> = ({
  isOpen,
  onClose,
  onChoosePostItem,
  onChoosePostVideo,
  onChoosePostFlashDrop,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="relative bg-white dark:bg-slate-900 rounded-3xl shadow-2xl max-w-sm w-full overflow-hidden border border-slate-100 dark:border-slate-800 animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-5 pb-3 flex items-center justify-between border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="font-heading font-extrabold text-lg text-slate-900 dark:text-slate-100">
              Create a Spring Market Post
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              What would you like to share with Wordspring?
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Options */}
        <div className="p-5 space-y-3">
          {/* Option 1: Post Product or Service */}
          <button
            onClick={() => {
              onClose();
              onChoosePostItem();
            }}
            className="w-full p-4 rounded-2xl border-2 border-slate-200 dark:border-slate-700 hover:border-[#1D4ED8] dark:hover:border-blue-500 bg-slate-50/50 dark:bg-slate-800/60 hover:bg-blue-50/40 dark:hover:bg-blue-950/40 transition flex items-center justify-between text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-[#1D4ED8] dark:text-blue-400 flex items-center justify-center group-hover:scale-105 transition flex-shrink-0">
                <ShoppingBag className="w-6 h-6" />
              </div>
              <div>
                <span className="font-bold text-sm text-slate-900 dark:text-slate-100 block group-hover:text-[#1D4ED8] dark:group-hover:text-blue-400 transition">
                  Sell a Product or Service
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 block leading-tight">
                  Post goods to order or services to book
                </span>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 dark:text-slate-500 group-hover:text-[#1D4ED8] dark:group-hover:text-blue-400 transition flex-shrink-0" />
          </button>

          {/* Option 2: Post as Flash Drop */}
          <button
            onClick={() => {
              onClose();
              onChoosePostFlashDrop();
            }}
            className="w-full p-4 rounded-2xl border-2 border-slate-200 dark:border-slate-700 hover:border-[#DC2626] dark:hover:border-red-500 bg-slate-50/50 dark:bg-slate-800/60 hover:bg-red-50/40 dark:hover:bg-red-950/40 transition flex items-center justify-between text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-red-100 dark:bg-red-950/60 text-[#DC2626] dark:text-red-400 flex items-center justify-center group-hover:scale-105 transition flex-shrink-0">
                <Flame className="w-6 h-6" />
              </div>
              <div>
                <span className="font-bold text-sm text-slate-900 dark:text-slate-100 block group-hover:text-[#DC2626] dark:group-hover:text-red-400 transition">
                  Post as Flash Drop
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 block leading-tight">
                  Urgent timed deal in the live Wordspring flash banner
                </span>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 dark:text-slate-500 group-hover:text-[#DC2626] dark:group-hover:text-red-400 transition flex-shrink-0" />
          </button>

          {/* Option 3: Post Church Video */}
          <button
            onClick={() => {
              onClose();
              onChoosePostVideo();
            }}
            className="w-full p-4 rounded-2xl border-2 border-slate-200 dark:border-slate-700 hover:border-slate-900 dark:hover:border-slate-400 bg-slate-50/50 dark:bg-slate-800/60 hover:bg-slate-100/70 dark:hover:bg-slate-800 transition flex items-center justify-between text-left group cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-center group-hover:scale-105 transition flex-shrink-0">
                <Video className="w-6 h-6" />
              </div>
              <div>
                <span className="font-bold text-sm text-slate-900 dark:text-slate-100 block transition">
                  Post Video of the Day
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 block leading-tight">
                  Share fellowship, worship, ministry highlights &amp; community moments
                </span>
              </div>
            </div>
            <ChevronRight className="w-5 h-5 text-slate-400 dark:text-slate-500 group-hover:text-slate-900 dark:group-hover:text-slate-200 transition flex-shrink-0" />
          </button>
        </div>
      </div>
    </div>
  );
};

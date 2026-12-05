import React, { useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { shouldShowInstallPromptButton } from '../utils/pwa';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (!shouldShowInstallPromptButton({ isInstalled, isInstallable, isIOS })) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
        title="Install Spring Market App"
        aria-label="Install App"
      >
        <Download className="w-3.5 h-3.5 stroke-[2.5]" />
        <span className="hidden sm:inline">Install App</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowIOSGuide(true)}
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] font-extrabold text-xs shadow-xs transition active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
        title="Install Spring Market on iPhone or iPad"
        aria-label="Install on iOS"
      >
        <Download className="w-3.5 h-3.5 stroke-[2.5]" />
        <span className="hidden sm:inline">Install</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-5 shadow-2xl border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="ios-install-title" className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  Install Spring Market
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Add to your iPhone or iPad Home Screen
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <li className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] font-bold text-xs flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  Tap the <Share className="w-4 h-4 inline text-[#2A7D0E] dark:text-[#6BE33A] mx-0.5" />{' '}
                  <strong>Share</strong> button in Safari&apos;s toolbar.
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] font-bold text-xs flex items-center justify-center shrink-0">
                  2
                </span>
                <span>
                  Scroll down and tap <PlusSquare className="w-4 h-4 inline text-[#2A7D0E] dark:text-[#6BE33A] mx-0.5" />{' '}
                  <strong>Add to Home Screen</strong>.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] py-2.5 text-sm font-bold text-white dark:text-[#0B1340] transition cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};

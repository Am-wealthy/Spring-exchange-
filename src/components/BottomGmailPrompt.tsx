import React from 'react';
import { X, Loader2, ShieldCheck } from 'lucide-react';

interface BottomGmailPromptProps {
  isVisible: boolean;
  isSigningIn: boolean;
  error: string | null;
  onChooseRealGmail: () => void;
  onDismiss: () => void;
}

export const BottomGmailPrompt: React.FC<BottomGmailPromptProps> = ({
  isVisible,
  isSigningIn,
  error,
  onChooseRealGmail,
  onDismiss,
}) => {
  if (!isVisible) return null;

  return (
    <div
      className="fixed bottom-18 md:bottom-5 left-3 right-3 md:left-auto md:right-5 md:w-[390px] z-50 animate-fade-in"
      role="region"
      aria-label="Continue with your real Gmail"
    >
      <div className="bg-white dark:bg-[#0B1340] rounded-2xl shadow-2xl border border-slate-200 dark:border-[#1E2E7A] overflow-hidden">
        {/* Midnight Navy Top Strip */}
        <div className="bg-[#0B1340] border-b border-[#1D2B6F] text-white px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-4 h-4 text-[#4CC417] flex-shrink-0" />
            <span className="font-heading font-extrabold text-xs sm:text-sm truncate">
              Continue with your Google Account
            </span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 rounded-full hover:bg-white/20 text-white/90 transition cursor-pointer"
            aria-label="Dismiss Google sign-in prompt"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            Pick one of your real Gmail accounts on this device to register on{' '}
            <strong className="text-slate-900 dark:text-slate-100">Spring Market</strong> and unlock ordering &amp; posting.
          </p>

          {error && (
            <div className="p-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-[11px] font-semibold text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Official Google Sign-In Button */}
          <button
            type="button"
            onClick={onChooseRealGmail}
            disabled={isSigningIn}
            className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 shadow-xs text-slate-800 dark:text-slate-100 font-bold text-xs sm:text-sm flex items-center justify-center gap-2.5 transition active:scale-[0.99] cursor-pointer disabled:opacity-60"
          >
            {isSigningIn ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-[#0B1340] dark:text-[#4CC417]" />
                <span>Opening your Google accounts...</span>
              </>
            ) : (
              <>
                <svg className="w-4 h-4 flex-shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>Choose your Gmail to continue</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};

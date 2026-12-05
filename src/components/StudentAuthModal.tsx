import React, { useEffect, useState } from 'react';
import {
  X,
  Mail,
  Lock,
  User,
  ShieldCheck,
  Loader2,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import {
  supabase,
  bridgeGoogleTokenToSupabaseSession,
  signInWithSupabasePassword,
  signUpWithSupabasePassword,
} from '../lib/supabase';
import { signInWithRealGoogle } from '../lib/firebase';
import {
  type BackendAuthSuccessPayload,
  isSupabaseFallbackError,
  validateAuthFormInputs,
} from '../utils/authValidation';

export interface GoogleSignedInUserPayload {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  firebaseIdToken: string;
}

interface StudentAuthModalProps {
  isOpen: boolean;
  reason?: string;
  onClose: () => void;
  onSuccess?: () => void;
  onGoogleSignedIn?: (user: GoogleSignedInUserPayload) => Promise<void> | void;
  onBackendAuthenticated?: (payload: BackendAuthSuccessPayload) => Promise<void> | void;
}

export const StudentAuthModal: React.FC<StudentAuthModalProps> = ({
  isOpen,
  reason,
  onClose,
  onSuccess,
  onGoogleSignedIn,
  onBackendAuthenticated,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setConfirmPassword('');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setIsGoogleLoading(true);
    try {
      const googleUser = await signInWithRealGoogle();

      // Best-effort backend cookie session exchange via /api/auth/google
      try {
        await fetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            idToken: googleUser.googleIdToken || googleUser.firebaseIdToken,
          }),
        });
      } catch {
        // Non-blocking backend session sync
      }

      // Establish a real authenticated Supabase session from verified Google/Firebase ID token
      const bridgeResult = await bridgeGoogleTokenToSupabaseSession(
        googleUser.firebaseIdToken || googleUser.googleIdToken || ''
      );

      if (!bridgeResult.bridged && googleUser.googleIdToken) {
        try {
          await supabase.auth.signInWithIdToken({
            provider: 'google',
            token: googleUser.googleIdToken,
          });
        } catch {
          // Non-fatal fallback
        }
      }

      await onGoogleSignedIn?.({
        uid: bridgeResult.user?.id || googleUser.uid,
        email: googleUser.email,
        displayName: googleUser.displayName,
        photoURL: googleUser.photoURL,
        firebaseIdToken: googleUser.firebaseIdToken,
      });
      onSuccess?.();
      onClose();
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          'Google sign-in could not be completed. Please try again or use Member Email & Password below.'
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const validation = validateAuthFormInputs({
      mode,
      email,
      password,
      confirmPassword,
      fullName,
    });
    if (!validation.valid) {
      setErrorMsg(validation.error || 'Please check your form details.');
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === 'signin') {
        try {
          await signInWithSupabasePassword(validation.trimmedEmail, password);
          onSuccess?.();
          onClose();
          return;
        } catch (sbErr: unknown) {
          if (!isSupabaseFallbackError(sbErr, 'signin')) {
            throw sbErr;
          }
          const backendRes = await fetch('/api/auth/login', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify({
              email: validation.trimmedEmail,
              password,
            }),
          });
          const backendData = (await backendRes.json().catch(() => null)) as
            | (BackendAuthSuccessPayload & { success?: boolean; error?: string })
            | null;
          if (!backendRes.ok || !backendData?.success || !backendData?.user) {
            throw new Error(backendData?.error || 'Invalid email or password.');
          }
          await onBackendAuthenticated?.({
            user: backendData.user,
            accessToken: backendData.accessToken || '',
            isNewRegistration: false,
          });
          onSuccess?.();
          onClose();
        }
      } else {
        try {
          const res = await signUpWithSupabasePassword(
            validation.trimmedEmail,
            password,
            validation.trimmedFullName
          );
          if (res.session) {
            setConfirmPassword('');
            onSuccess?.();
            onClose();
          } else {
            setInfoMsg(
              'Account created! Check your email inbox to confirm your address, then sign in.'
            );
            setMode('signin');
            setConfirmPassword('');
          }
          return;
        } catch (sbErr: unknown) {
          if (!isSupabaseFallbackError(sbErr, 'signup')) {
            throw sbErr;
          }
          const backendRes = await fetch('/api/auth/register', {
            method: 'POST',
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
            },
            body: JSON.stringify({
              email: validation.trimmedEmail,
              password,
              fullName: validation.trimmedFullName,
            }),
          });
          const backendData = (await backendRes.json().catch(() => null)) as
            | (BackendAuthSuccessPayload & { success?: boolean; error?: string })
            | null;
          if (!backendRes.ok || !backendData?.success || !backendData?.user) {
            throw new Error(
              backendData?.error || 'Could not create account. Please try again.'
            );
          }
          setConfirmPassword('');
          await onBackendAuthenticated?.({
            user: backendData.user,
            accessToken: backendData.accessToken || '',
            isNewRegistration: true,
            claimedPreviewAdmin: backendData.claimedPreviewAdmin,
          });
          onSuccess?.();
          onClose();
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Authentication failed. Please check your credentials.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[94vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0B1340] shadow-2xl border border-slate-200 dark:border-[#1E2E7A]">
        <div className="bg-gradient-to-r from-[#0B1340] via-[#14205C] to-[#1D2B6F] border-b border-[#4CC417]/40 px-5 py-3.5 text-white flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6BE33A] mb-0.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              Spring Market Auth
            </div>
            <h2 id="student-auth-modal-title" className="text-lg font-extrabold leading-snug">
              {mode === 'signin' ? 'Sign in to Member Account' : 'Create Member Account'}
            </h2>
            <p className="text-xs text-white/80 mt-0.5">
              {reason || 'Sign in to post items, order with Spring Market Escrow Wallet, or comment on videos.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3 py-2.5 text-xs text-red-700 dark:text-red-300 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {infoMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-[#B9EAA5] dark:border-[#2A7D0E]/60 bg-[#ECFBE5] dark:bg-[#102B14]/70 px-3 py-2.5 text-xs text-[#2A7D0E] dark:text-[#6BE33A] font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#2A7D0E] dark:text-[#6BE33A]" />
              <span>{infoMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isGoogleLoading || isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-300 dark:border-[#24368A] bg-white dark:bg-[#14205C] hover:bg-slate-50 dark:hover:bg-[#1D2B6F] px-4 py-2.5 text-sm font-bold text-[#0B1340] dark:text-white shadow-xs transition cursor-pointer disabled:opacity-60"
          >
            {isGoogleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0B1340] dark:text-[#6BE33A]" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
            )}
            <span>Continue with Google (Gmail)</span>
          </button>

          <div className="relative flex items-center py-1">
            <div className="grow border-t border-slate-200 dark:border-[#1E2E7A]" />
            <span className="mx-3 shrink text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Or use Member Email
            </span>
            <div className="grow border-t border-slate-200 dark:border-[#1E2E7A]" />
          </div>

          <div className="grid grid-cols-2 rounded-xl bg-[#EEF2FB] dark:bg-[#080E30] p-1 text-xs font-bold border border-[#C6D2EC] dark:border-[#1E2E7A]">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setConfirmPassword('');
                setErrorMsg(null);
              }}
              className={`rounded-lg py-2 transition cursor-pointer ${
                mode === 'signin'
                  ? 'bg-white dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1340] dark:hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setConfirmPassword('');
                setErrorMsg(null);
              }}
              className={`rounded-lg py-2 transition cursor-pointer ${
                mode === 'signup'
                  ? 'bg-white dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-[#0B1340] dark:hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleEmailAuth} className="space-y-2.5">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1" htmlFor="auth-fullname">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Chinedu Okafor"
                    className="w-full rounded-xl border border-slate-200 dark:border-[#24368A] bg-white dark:bg-[#14205C] pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#4CC417] focus:outline-none"
                    required
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1" htmlFor="auth-email">
                Member Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="member@gmail.com"
                  className="w-full rounded-xl border border-slate-200 dark:border-[#24368A] bg-white dark:bg-[#14205C] pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#4CC417] focus:outline-none"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1" htmlFor="auth-password">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => {
                    const nextPass = e.target.value;
                    setPassword(nextPass);
                    if (nextPass === confirmPassword && errorMsg?.includes('Passwords do not match')) {
                      setErrorMsg(null);
                    }
                  }}
                  placeholder="Minimum 6 characters"
                  minLength={6}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#24368A] bg-white dark:bg-[#14205C] pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#4CC417] focus:outline-none"
                  required
                />
              </div>
            </div>

            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1" htmlFor="auth-confirm-password">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-confirm-password"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => {
                      const nextConfirm = e.target.value;
                      setConfirmPassword(nextConfirm);
                      if (nextConfirm === password && errorMsg?.includes('Passwords do not match')) {
                        setErrorMsg(null);
                      }
                    }}
                    placeholder="Re-enter your password"
                    minLength={6}
                    autoComplete="new-password"
                    className={`w-full rounded-xl border bg-white dark:bg-[#14205C] pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none ${
                      confirmPassword.length > 0 && confirmPassword !== password
                        ? 'border-red-400 dark:border-red-500 focus:border-red-500'
                        : 'border-slate-200 dark:border-[#24368A] focus:border-[#4CC417]'
                    }`}
                    required
                  />
                </div>
                {confirmPassword.length > 0 && (
                  <p
                    className={`mt-1 text-[11px] font-semibold ${
                      confirmPassword === password
                        ? 'text-[#2A7D0E] dark:text-[#6BE33A]'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {confirmPassword === password
                      ? 'Passwords match'
                      : 'Passwords do not match'}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || isGoogleLoading}
              className="w-full rounded-xl bg-[#4CC417] hover:bg-[#5CD624] text-[#0B1340] py-2.5 text-sm font-extrabold transition cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 shadow-xs"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{mode === 'signin' ? 'Sign In to Spring Market' : 'Create Member Account'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

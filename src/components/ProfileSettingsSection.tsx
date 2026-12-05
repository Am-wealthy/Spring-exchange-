import React, { useEffect, useState } from 'react';
import {
  Sun,
  Moon,
  Monitor,
  BellRing,
  Volume2,
  VolumeX,
  UserCog,
  Edit3,
  Trash2,
  LogOut,
  Database,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Mail,
} from 'lucide-react';
import { AvailabilityStatus, StudentProfile } from '../types';
import {
  EffectiveTheme,
  ThemePreference,
  getSystemPrefersDark,
  resolveEffectiveTheme,
  toggleDarkLightPreference,
} from '../utils/themePrefs';
import {
  disableCampusSpeakers,
  enableCampusSpeakers,
  loadSoundEnabledPreference,
} from '../utils/soundPrefs';
import { subscribeToCampusPushNotifications } from '../utils/pwa';
import { getSupabaseAccessToken } from '../lib/supabase';
import {
  ACCOUNT_DELETE_CONFIRMATION_WORD,
  isAccountDeletionConfirmed,
} from '../utils/accountSettings';

interface ProfileSettingsSectionProps {
  profile: StudentProfile;
  themePreference: ThemePreference;
  onChangeThemePreference: (pref: ThemePreference) => void;
  onUpdateAvailability: (status: AvailabilityStatus) => void;
  onOpenEditProfile?: () => void;
  onSignInGoogle?: () => void;
  onSignOutGoogle?: () => Promise<void> | void;
  onDeleteAccount?: () => Promise<void>;
  onClearOfflineCache?: () => Promise<number> | number;
}

export const ProfileSettingsSection: React.FC<ProfileSettingsSectionProps> = ({
  profile,
  themePreference,
  onChangeThemePreference,
  onUpdateAvailability,
  onOpenEditProfile,
  onSignInGoogle,
  onSignOutGoogle,
  onDeleteAccount,
  onClearOfflineCache,
}) => {
  const isSignedIn = Boolean(profile.isGoogleSignedIn && profile.email);
  const isFree = profile.availability === 'Free Now';

  const effectiveTheme: EffectiveTheme = resolveEffectiveTheme(
    themePreference,
    getSystemPrefersDark()
  );
  const isDark = effectiveTheme === 'dark';

  // Campus speakers / sound state
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadSoundEnabledPreference());
  const [soundFeedback, setSoundFeedback] = useState<string | null>(null);

  // Push notifications state
  const [pushStatus, setPushStatus] = useState<
    'idle' | 'enabling' | 'enabled' | 'denied' | 'unsupported'
  >('idle');
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);

  // Cache clear state
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [cacheFeedback, setCacheFeedback] = useState<string | null>(null);

  // Sign out & Delete Account state
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!('Notification' in window) || !('PushManager' in window) || !('serviceWorker' in navigator)) {
      setPushStatus('unsupported');
      return;
    }
    if (Notification.permission === 'denied') {
      setPushStatus('denied');
      return;
    }
    if (Notification.permission === 'granted') {
      void navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setPushStatus(sub ? 'enabled' : 'idle'))
        .catch(() => setPushStatus('idle'));
    }
  }, []);

  const handleToggleDarkSwitch = () => {
    const next = toggleDarkLightPreference(themePreference, getSystemPrefersDark());
    onChangeThemePreference(next);
  };

  const handleToggleSound = async () => {
    setSoundFeedback(null);
    if (soundEnabled) {
      disableCampusSpeakers();
      setSoundEnabled(false);
      setSoundFeedback('Market speakers muted.');
    } else {
      await enableCampusSpeakers({
        speakGreeting: false,
      });
      setSoundEnabled(true);
      setSoundFeedback('Market speakers & chime enabled.');
    }
  };

  const handleEnablePush = async () => {
    setPushStatus('enabling');
    setPushFeedback(null);
    const accessToken = await getSupabaseAccessToken().catch(() => null);
    const result = await subscribeToCampusPushNotifications({ accessToken });
    if (result.subscribed) {
      setPushStatus('enabled');
      setPushFeedback('Device push alerts active for orders and Flash Drops.');
    } else if (result.permission === 'denied') {
      setPushStatus('denied');
      setPushFeedback(result.error || 'Notifications are blocked in your browser settings.');
    } else if (result.permission === 'unsupported') {
      setPushStatus('unsupported');
      setPushFeedback('Push notifications are not supported in this browser.');
    } else {
      setPushStatus('idle');
      setPushFeedback(result.error || 'Could not enable push alerts yet.');
    }
  };

  const handleClearCache = async () => {
    setIsClearingCache(true);
    setCacheFeedback(null);
    try {
      const clearedCount = (await onClearOfflineCache?.()) ?? 0;
      setCacheFeedback(
        clearedCount > 0
          ? `Cleared ${clearedCount} cached feed store${clearedCount === 1 ? '' : 's'} and refreshed.`
          : 'Offline feed caches refreshed.'
      );
    } finally {
      setIsClearingCache(false);
    }
  };

  const handleSignOutClick = async () => {
    if (!onSignOutGoogle) return;
    setIsSigningOut(true);
    try {
      await onSignOutGoogle();
    } finally {
      setIsSigningOut(false);
    }
  };

  const handleConfirmDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onDeleteAccount || !isAccountDeletionConfirmed(deleteConfirmInput)) return;
    setDeleteError(null);
    setIsDeletingAccount(true);
    try {
      await onDeleteAccount();
      setShowDeleteConfirm(false);
      setDeleteConfirmInput('');
    } catch (err: any) {
      setDeleteError(
        err?.message || 'Unable to delete account right now. Please try again.'
      );
    } finally {
      setIsDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Appearance (Light / Dark Mode) */}
      <section
        aria-labelledby="settings-appearance-heading"
        className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="settings-appearance-heading"
              className="font-heading font-extrabold text-base text-[#0B1340] dark:text-slate-100"
            >
              Appearance &amp; Theme
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Switch between crisp Daylight mode and low-glare Dark mode.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={isDark}
            aria-label="Toggle Dark Mode"
            onClick={handleToggleDarkSwitch}
            className={`relative inline-flex h-8 w-14 flex-shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4CC417] ${
              isDark
                ? 'bg-[#4CC417] border-[#4CC417]'
                : 'bg-slate-200 border-slate-300'
            }`}
          >
            <span
              className={`inline-flex h-6 w-6 transform items-center justify-center rounded-full bg-white shadow-sm transition-transform ${
                isDark ? 'translate-x-7 text-[#0B1340]' : 'translate-x-1 text-[#0B1340]'
              }`}
            >
              {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            </span>
          </button>
        </div>

        <div
          role="group"
          aria-label="Theme mode selection"
          className="grid grid-cols-3 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-[#080E30] border border-slate-200 dark:border-[#1E2E7A]"
        >
          {(
            [
              { id: 'light', label: 'Light', Icon: Sun },
              { id: 'dark', label: 'Dark', Icon: Moon },
              { id: 'system', label: 'System', Icon: Monitor },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = themePreference === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeThemePreference(id)}
                className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] shadow-xs border border-slate-200/80 dark:border-[#24368A]'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 flex-shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Campus Account & Student Details */}
      <section
        aria-labelledby="settings-account-heading"
        className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs p-5 space-y-4"
      >
        <div>
          <h2
            id="settings-account-heading"
            className="font-heading font-extrabold text-base text-[#0B1340] dark:text-slate-100"
          >
            Account &amp; Wordspring Profile
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {isSignedIn
              ? `Signed in as ${profile.email}`
              : 'You are currently browsing in Guest mode.'}
          </p>
        </div>

        {isSignedIn ? (
          <div className="space-y-3">
            {/* Live Availability Toggle */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5 border-b border-slate-100 dark:border-[#1E2E7A]">
              <div>
                <p className="text-xs sm:text-sm font-bold text-[#0B1340] dark:text-slate-100">
                  Live Availability Status
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Let buyers know when you are free for church pickup, home delivery, or services.
                </p>
              </div>
              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-[#080E30] p-1 border border-slate-200 dark:border-[#1E2E7A] self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => onUpdateAvailability('Free Now')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    isFree
                      ? 'bg-[#4CC417] text-[#0B1340] shadow-xs font-extrabold'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Free Now
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateAvailability('In Lecture Hall')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    !isFree
                      ? 'bg-[#DC2626] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  In Service
                </button>
              </div>
            </div>

            {/* Edit Member Registration Details */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {onOpenEditProfile && (
                <button
                  type="button"
                  onClick={onOpenEditProfile}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] hover:bg-[#DCE4F7] dark:hover:bg-[#1D2B6F] text-[#0B1340] dark:text-[#6BE33A] border border-[#C6D2EC] dark:border-[#24368A] text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                  <span>Edit Member Details</span>
                </button>
              )}

              {onSignInGoogle && (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-[#14205C] hover:bg-slate-200 dark:hover:bg-[#1D2B6F] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-[#24368A] text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer"
                >
                  <UserCog className="w-4 h-4" />
                  <span>Switch Account</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          onSignInGoogle && (
            <button
              type="button"
              onClick={onSignInGoogle}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-xs transition cursor-pointer"
            >
              <Mail className="w-4 h-4" />
              <span>Sign In to Member Account</span>
            </button>
          )
        )}
      </section>

      {/* 3. Notifications, Sound & Offline Storage */}
      <section
        aria-labelledby="settings-preferences-heading"
        className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs p-5 space-y-4"
      >
        <div>
          <h2
            id="settings-preferences-heading"
            className="font-heading font-extrabold text-base text-[#0B1340] dark:text-slate-100"
          >
            Alerts, Sound &amp; Storage
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Control push alerts, welcome audio chimes, and cached offline data.
          </p>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-[#1E2E7A]">
          {/* Market Speakers */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#EEF2FB] dark:bg-[#14205C] text-[#0B1340] dark:text-[#6BE33A] flex items-center justify-center flex-shrink-0">
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0B1340] dark:text-slate-100">
                  Market Speakers &amp; Sound
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {soundEnabled ? 'Welcome chime and speaker audio enabled.' : 'Sound is currently muted.'}
                </p>
                {soundFeedback && (
                  <p className="text-[11px] font-semibold text-[#2A7D0E] dark:text-[#6BE33A] mt-1">
                    {soundFeedback}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={soundEnabled}
              aria-label="Toggle Market Speakers"
              onClick={() => void handleToggleSound()}
              className={`relative inline-flex h-7 w-12 flex-shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                soundEnabled
                  ? 'bg-[#4CC417] border-[#4CC417]'
                  : 'bg-slate-200 dark:bg-[#14205C] border-slate-300 dark:border-[#24368A]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  soundEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Push Notifications */}
          <div className="py-3 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A] flex items-center justify-center flex-shrink-0">
                <BellRing className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0B1340] dark:text-slate-100">
                  Device Push Notifications
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {pushStatus === 'enabled'
                    ? 'Active for orders, chats, and Flash Drops.'
                    : pushStatus === 'denied'
                    ? 'Blocked in browser site permissions.'
                    : pushStatus === 'unsupported'
                    ? 'Not supported on this browser.'
                    : 'Receive instant updates even when closed.'}
                </p>
                {pushFeedback && (
                  <p className="text-[11px] font-semibold text-[#0B1340] dark:text-[#6BE33A] mt-1">
                    {pushFeedback}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={
                pushStatus === 'enabling' ||
                pushStatus === 'enabled' ||
                pushStatus === 'denied' ||
                pushStatus === 'unsupported'
              }
              onClick={() => void handleEnablePush()}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex-shrink-0 whitespace-nowrap ${
                pushStatus === 'enabled'
                  ? 'bg-[#ECFBE5] dark:bg-[#102B14]/70 text-[#2A7D0E] dark:text-[#6BE33A] border border-[#B9EAA5] dark:border-[#2A7D0E]/60 cursor-default'
                  : pushStatus === 'denied' || pushStatus === 'unsupported'
                  ? 'bg-slate-100 dark:bg-[#14205C] text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-[#24368A] cursor-not-allowed'
                  : 'bg-[#0B1340] hover:bg-[#14205C] dark:bg-[#4CC417] dark:hover:bg-[#5CD624] text-white dark:text-[#0B1340] cursor-pointer'
              }`}
            >
              {pushStatus === 'enabling'
                ? 'Enabling...'
                : pushStatus === 'enabled'
                ? 'Active'
                : pushStatus === 'denied'
                ? 'Blocked'
                : pushStatus === 'unsupported'
                ? 'Unavailable'
                : 'Enable'}
            </button>
          </div>

          {/* Offline Cache Reset */}
          <div className="pt-3 flex items-center justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#14205C] text-[#0B1340] dark:text-slate-300 flex items-center justify-center flex-shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#0B1340] dark:text-slate-100">
                  Offline Feed Cache
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Refresh locally stored Market, News, and Video feeds.
                </p>
                {cacheFeedback && (
                  <p className="text-[11px] font-semibold text-[#2A7D0E] dark:text-[#6BE33A] mt-1 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{cacheFeedback}</span>
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={isClearingCache}
              onClick={() => void handleClearCache()}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-[#14205C] hover:bg-slate-200 dark:hover:bg-[#1D2B6F] text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-[#24368A] text-xs font-bold transition cursor-pointer flex-shrink-0 whitespace-nowrap disabled:opacity-60"
            >
              {isClearingCache ? 'Clearing...' : 'Clear Cache'}
            </button>
          </div>
        </div>
      </section>

      {/* 4. Session & Danger Zone (Log Out & Delete Account) */}
      {isSignedIn && (
        <section
          aria-labelledby="settings-security-heading"
          className="bg-white dark:bg-[#0B1340] rounded-3xl border border-slate-200 dark:border-[#1E2E7A] shadow-2xs p-5 space-y-4"
        >
          <div>
            <h2
              id="settings-security-heading"
              className="font-heading font-extrabold text-base text-[#0B1340] dark:text-slate-100"
            >
              Session &amp; Danger Zone
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Sign out from this device or permanently delete your member account.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {onSignOutGoogle && (
              <button
                type="button"
                disabled={isSigningOut || isDeletingAccount}
                onClick={() => void handleSignOutClick()}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0B1340] dark:bg-[#14205C] hover:bg-[#14205C] dark:hover:bg-[#1D2B6F] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-60"
              >
                {isSigningOut ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogOut className="w-4 h-4" />
                )}
                <span>{isSigningOut ? 'Signing Out...' : 'Log Out'}</span>
              </button>
            )}

            {onDeleteAccount && !showDeleteConfirm && (
              <button
                type="button"
                disabled={isSigningOut}
                onClick={() => {
                  setDeleteError(null);
                  setDeleteConfirmInput('');
                  setShowDeleteConfirm(true);
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-950 text-[#DC2626] dark:text-red-400 border border-red-200 dark:border-red-900 text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Account</span>
              </button>
            )}
          </div>

          {showDeleteConfirm && onDeleteAccount && (
            <form
              onSubmit={(e) => void handleConfirmDeleteAccount(e)}
              className="mt-3 p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 space-y-3"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-[#DC2626] dark:text-red-400 flex-shrink-0 mt-0.5" />
                <div className="space-y-1 text-xs text-red-950 dark:text-red-100">
                  <p className="font-extrabold text-sm">
                    Permanently delete your account?
                  </p>
                  <p className="text-red-800 dark:text-red-200 leading-relaxed">
                    This will remove your profile, posted products, services, church videos, and saved notifications. Any remaining wallet balance must be withdrawn and active escrow orders completed first.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="delete-account-confirm-input"
                  className="block text-xs font-bold text-red-900 dark:text-red-200 mb-1.5"
                >
                  Type <strong>{ACCOUNT_DELETE_CONFIRMATION_WORD}</strong> to confirm:
                </label>
                <input
                  id="delete-account-confirm-input"
                  type="text"
                  value={deleteConfirmInput}
                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                  placeholder="Type DELETE"
                  autoComplete="off"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#060A24] border border-red-300 dark:border-red-800 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#DC2626]"
                />
              </div>

              {deleteError && (
                <div className="flex items-start gap-2 p-2.5 rounded-xl bg-white dark:bg-[#0B1340] border border-red-300 dark:border-red-800 text-xs font-semibold text-[#DC2626] dark:text-red-400">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{deleteError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={!isAccountDeletionConfirmed(deleteConfirmInput) || isDeletingAccount}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer"
                >
                  {isDeletingAccount ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span>
                    {isDeletingAccount ? 'Deleting Account...' : 'Confirm Delete Account'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={isDeletingAccount}
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    setDeleteConfirmInput('');
                    setDeleteError(null);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-[#14205C] hover:bg-slate-100 dark:hover:bg-[#1D2B6F] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#24368A] text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
};

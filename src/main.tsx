import * as Sentry from '@sentry/react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { resolveSentryDsn } from './lib/sentry';
import { scrubSentryEvent } from './lib/sentryScrub';
import {
  registerPeriodicCampusSync,
  triggerBackgroundSync,
  type ServiceWorkerRegistrationWithSync,
} from './utils/pwa';
import { initThemePreference } from './utils/themePrefs';

initThemePreference();

Sentry.init({
  dsn: resolveSentryDsn(),
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
  },
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration({
      maskAllText: true,
      blockAllMedia: true,
    }),
  ],
  tracesSampleRate: 0.1,
  replaysSessionSampleRate: 0.05,
  replaysOnErrorSampleRate: 1.0,
  beforeSend(event) {
    return scrubSentryEvent(event);
  },
});

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      const syncReg = registration as unknown as ServiceWorkerRegistrationWithSync;
      void registerPeriodicCampusSync(syncReg);
      void triggerBackgroundSync(syncReg);
    },
  });

  window.addEventListener('online', () => {
    void navigator.serviceWorker.ready
      .then((reg) => triggerBackgroundSync(reg as unknown as ServiceWorkerRegistrationWithSync))
      .catch(() => null);
  });
}

const SentryFallback: React.FC<{ resetError: () => void }> = ({ resetError }) => (
  <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-4">
    <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl p-6 text-center space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-950/60 text-[#DC2626] flex items-center justify-center mx-auto font-black text-xl">
        !
      </div>
      <div className="space-y-1.5">
        <h1 className="font-heading font-extrabold text-lg text-slate-900 dark:text-slate-100">
          Spring Market
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Something went wrong. Our team has been notified.
        </p>
      </div>
      <div className="flex items-center justify-center gap-2.5 pt-2">
        <button
          type="button"
          onClick={resetError}
          className="px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer"
        >
          Try Again
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
        >
          Reload Page
        </button>
      </div>
    </div>
  </div>
);

createRoot(document.getElementById('root')!).render(
  <Sentry.ErrorBoundary fallback={({ resetError }) => <SentryFallback resetError={resetError} />}>
    <App />
  </Sentry.ErrorBoundary>
);

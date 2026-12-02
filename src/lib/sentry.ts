import * as Sentry from '@sentry/react';
import { DEFAULT_SENTRY_DSN, scrubSentryEvent, type SentryLikeEvent } from './sentryScrub';

export function resolveSentryDsn(): string {
  const envDsn = (import.meta.env.VITE_SENTRY_DSN || '').trim();
  if (envDsn && envDsn !== 'MY_SENTRY_DSN') {
    return envDsn;
  }
  return DEFAULT_SENTRY_DSN;
}

export function setSentryUserId(userId: string | null | undefined): void {
  const cleanId = typeof userId === 'string' ? userId.trim() : '';
  if (cleanId) {
    Sentry.setUser({ id: cleanId });
  } else {
    Sentry.setUser(null);
  }
}

export function sanitizeSentryEvent<T extends SentryLikeEvent>(event: T): T {
  return scrubSentryEvent(event);
}

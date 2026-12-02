export const DEFAULT_SENTRY_DSN =
  'https://343049c151adbbe47a648bf1aaaf5f33@o4512442126434304.ingest.de.sentry.io/4512442163462224';

const SENSITIVE_KEY_PATTERN =
  /(password|passcode|passwd|token|authorization|auth[_-]?header|api[_-]?key|secret|cookie|set-cookie)/i;

const SENSITIVE_INLINE_PATTERN =
  /([?&](?:password|token|access_token|refresh_token|authorization|api[_-]?key)=)[^&\s]+/gi;

const BEARER_PATTERN = /(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi;

export function scrubSensitiveString(input: string): string {
  return input
    .replace(BEARER_PATTERN, '$1[Filtered]')
    .replace(SENSITIVE_INLINE_PATTERN, '$1[Filtered]');
}

export function scrubSensitiveData<T>(value: T, depth = 0): T {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return scrubSensitiveString(value) as unknown as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => scrubSensitiveData(item, depth + 1)) as unknown as T;
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[Filtered]';
      } else {
        out[key] = scrubSensitiveData(entry, depth + 1);
      }
    }
    return out as T;
  }

  return value;
}

export interface SentryLikeUser {
  id?: string | number;
  email?: string | null;
  username?: string | null;
  ip_address?: string | null;
}

export interface SentryLikeEvent {
  request?: {
    url?: string;
    query_string?: string | Record<string, unknown> | Array<[string, string]>;
    headers?: Record<string, unknown>;
    cookies?: Record<string, unknown>;
    data?: unknown;
  };
  user?: SentryLikeUser;
  extra?: Record<string, unknown>;
  contexts?: Record<string, Record<string, unknown> | undefined>;
  tags?: Record<string, unknown>;
  breadcrumbs?: Array<{
    data?: Record<string, unknown>;
    message?: string;
  }>;
}

export function scrubSentryEvent<T extends object>(event: T): T {
  const source = event as SentryLikeEvent;
  const scrubbed: SentryLikeEvent = { ...source };

  if (scrubbed.request) {
    scrubbed.request = {
      ...scrubbed.request,
      ...(typeof scrubbed.request.url === 'string'
        ? { url: scrubSensitiveString(scrubbed.request.url) }
        : {}),
      ...(scrubbed.request.query_string !== undefined
        ? { query_string: scrubSensitiveData(scrubbed.request.query_string) }
        : {}),
      ...(scrubbed.request.headers !== undefined
        ? { headers: scrubSensitiveData(scrubbed.request.headers) }
        : {}),
      ...(scrubbed.request.cookies !== undefined
        ? { cookies: scrubSensitiveData(scrubbed.request.cookies) }
        : {}),
      ...(scrubbed.request.data !== undefined
        ? { data: scrubSensitiveData(scrubbed.request.data) }
        : {}),
    };
  }

  if (scrubbed.extra) {
    scrubbed.extra = scrubSensitiveData(scrubbed.extra);
  }

  if (scrubbed.contexts) {
    scrubbed.contexts = scrubSensitiveData(scrubbed.contexts);
  }

  if (scrubbed.tags) {
    scrubbed.tags = scrubSensitiveData(scrubbed.tags);
  }

  if (Array.isArray(scrubbed.breadcrumbs)) {
    scrubbed.breadcrumbs = scrubbed.breadcrumbs.map((crumb) => ({
      ...crumb,
      ...(typeof crumb.message === 'string'
        ? { message: scrubSensitiveString(crumb.message) }
        : {}),
      ...(crumb.data ? { data: scrubSensitiveData(crumb.data) } : {}),
    }));
  }

  // Enforce strict privacy: retain only the opaque user id (strip email, username, IP)
  if (scrubbed.user) {
    scrubbed.user = scrubbed.user.id !== undefined ? { id: scrubbed.user.id } : undefined;
  }

  return scrubbed as T;
}

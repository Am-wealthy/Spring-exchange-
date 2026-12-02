import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SENTRY_DSN, scrubSentryEvent } from './sentryScrub';

test('scrubSentryEvent redacts password, token, authorization, and api_key fields recursively', () => {
  const event = scrubSentryEvent({
    request: {
      url: 'https://goziepoly.example/api/login?token=secret123&api_key=key999&tab=feed',
      query_string: { token: 'jwt_abc', page: '1' },
      headers: {
        Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig',
        'x-api-key': 'super-secret-api-key',
        'content-type': 'application/json',
      },
      cookies: {
        access_token: 'cookie-token',
      },
      data: {
        email: 'student@poly.edu.ng',
        password: 'MySecretPassword!',
        nested: {
          api_key: 'nested-key',
          refreshToken: 'refresh-123',
        },
      },
    },
    extra: {
      password: 'top-secret-password',
      safeField: 'hello',
    },
    breadcrumbs: [
      {
        message: 'Called endpoint with Bearer my-secret-jwt and ?api_key=abc123',
        data: { authorization: 'Bearer abc', status: 200 },
      },
    ],
    user: {
      id: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
      email: 'student@poly.edu.ng',
      ip_address: '102.89.1.1',
      username: 'student',
    },
  });

  assert.equal(event.request?.headers?.Authorization, '[Filtered]');
  assert.equal(event.request?.headers?.['x-api-key'], '[Filtered]');
  assert.equal(event.request?.headers?.['content-type'], 'application/json');
  assert.equal(event.request?.cookies?.access_token, '[Filtered]');
  assert.equal((event.request?.data as Record<string, unknown>)?.password, '[Filtered]');
  assert.equal(
    ((event.request?.data as Record<string, unknown>)?.nested as Record<string, unknown>)?.api_key,
    '[Filtered]'
  );
  assert.equal(
    ((event.request?.data as Record<string, unknown>)?.nested as Record<string, unknown>)?.refreshToken,
    '[Filtered]'
  );
  assert.equal(event.extra?.password, '[Filtered]');
  assert.equal(event.extra?.safeField, 'hello');
  assert.equal((event.request?.query_string as Record<string, unknown>)?.token, '[Filtered]');
  assert.equal((event.request?.query_string as Record<string, unknown>)?.page, '1');
  assert.equal(event.request?.url?.includes('secret123'), false);
  assert.equal(event.request?.url?.includes('key999'), false);
  assert.equal(event.breadcrumbs?.[0]?.message?.includes('my-secret-jwt'), false);
  assert.equal(event.breadcrumbs?.[0]?.data?.authorization, '[Filtered]');
  assert.deepEqual(event.user, { id: '3fa85f64-5717-4562-b3fc-2c963f66afa6' });
  assert.match(DEFAULT_SENTRY_DSN, /^https:\/\/[a-f0-9]+@.+\.ingest\.de\.sentry\.io\/\d+$/);
});

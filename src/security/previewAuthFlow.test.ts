import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';

delete process.env.SQL_HOST;
delete process.env.SQL_USER;
delete process.env.SQL_DB_NAME;

const { apiRouter } = await import('../routes/apiRouter.ts');

test('Preview Email/Password Auth Flow: register, one-time preview claim lock, login, session, logout, and env override', async () => {
  const prevSuperPw = process.env.SUPER_ADMIN_PASSWORD;
  delete process.env.SUPER_ADMIN_PASSWORD;

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', apiRouter);

  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Before claim, login with unclaimed preview admin returns helpful 401
    const preClaimLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'boboike600@gmail.com',
        password: 'SampleUserPass1',
      }),
    });
    assert.equal(preClaimLogin.status, 401);
    const preClaimBody = (await preClaimLogin.json()) as { error?: string };
    assert.match(preClaimBody.error || '', /Create Account/i);

    // 2. Role injection on public registration is blocked (403)
    const escalated = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Bad Actor',
        email: 'attacker@gmail.com',
        password: 'SampleUserPass1',
        role: 'super_admin',
      }),
    });
    assert.equal(escalated.status, 403);

    // 3. Regular member registration succeeds with 6+ char password and strips sensitive fields
    const memberReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-Proto': 'https',
      },
      body: JSON.stringify({
        fullName: 'Chidi Member',
        email: 'chidi.member@gmail.com',
        password: 'abc123',
      }),
    });
    assert.equal(memberReg.status, 201);
    const setCookies = memberReg.headers.getSetCookie?.() || [];
    const accessCookie = setCookies.find((c) => c.startsWith('access_token='));
    assert.ok(accessCookie);
    assert.match(accessCookie, /HttpOnly/);
    assert.match(accessCookie, /SameSite=None/);
    assert.match(accessCookie, /Partitioned/);
    assert.match(accessCookie, /Secure/);

    const memberData = (await memberReg.json()) as {
      success: boolean;
      accessToken: string;
      user: Record<string, unknown>;
    };
    assert.equal(memberData.success, true);
    assert.equal(memberData.user.role, 'student');
    assert.equal(memberData.user.email, 'chidi.member@gmail.com');
    assert.equal('password' in memberData.user, false);
    assert.equal('passwordHash' in memberData.user, false);

    // 4. Duplicate regular member registration returns 409
    const dupReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Chidi Duplicate',
        email: 'chidi.member@gmail.com',
        password: 'abc123',
      }),
    });
    assert.equal(dupReg.status, 409);

    // 5. Regular member can sign in and check /api/auth/session
    const memberLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'chidi.member@gmail.com',
        password: 'abc123',
      }),
    });
    assert.equal(memberLogin.status, 200);
    const memberLoginBody = (await memberLogin.json()) as { accessToken: string };

    const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: `Bearer ${memberLoginBody.accessToken}` },
    });
    assert.equal(sessionRes.status, 200);
    const sessionBody = (await sessionRes.json()) as {
      authenticated: boolean;
      user?: { email: string };
    };
    assert.equal(sessionBody.authenticated, true);
    assert.equal(sessionBody.user?.email, 'chidi.member@gmail.com');

    // 6. One-time preview claim succeeds once for unclaimed preview super-admin, then locks
    const firstClaim = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Ikeolisa',
        email: 'boboike600@gmail.com',
        password: 'FirstClaimPass1',
      }),
    });
    assert.equal(firstClaim.status, 201);
    const firstClaimJson = (await firstClaim.json()) as {
      claimedPreviewAdmin?: boolean;
      user: { fullName: string; role: string; email: string };
      accessToken: string;
    };
    assert.equal(firstClaimJson.claimedPreviewAdmin, true);
    assert.equal(firstClaimJson.user.fullName, 'Ikeolisa');
    assert.equal(firstClaimJson.user.role, 'super_admin');

    // Second registration attempt for boboike600@gmail.com is rejected with 403
    const secondClaim = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Hijacker',
        email: 'boboike600@gmail.com',
        password: 'HijackPass99',
      }),
    });
    assert.equal(secondClaim.status, 403);

    // 7. Wrong password fails (401); correct claimed password succeeds (200)
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'boboike600@gmail.com',
        password: 'WrongPassword1',
      }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'boboike600@gmail.com',
        password: 'FirstClaimPass1',
      }),
    });
    assert.equal(goodLogin.status, 200);
    const goodLoginJson = (await goodLogin.json()) as { accessToken: string };

    // 8. Cross-origin cookie-only logout is blocked (403); valid logout revokes token JTI
    const csrfLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Cookie: `access_token=${goodLoginJson.accessToken}`,
        Origin: 'https://evil.example',
        Host: `127.0.0.1:${port}`,
      },
    });
    assert.equal(csrfLogout.status, 403);

    const validLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${goodLoginJson.accessToken}`,
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    assert.equal(validLogout.status, 200);

    const revokedSession = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: `Bearer ${goodLoginJson.accessToken}` },
    });
    const revokedJson = (await revokedSession.json()) as { authenticated: boolean };
    assert.equal(revokedJson.authenticated, false);

    // 9. Configured SUPER_ADMIN_PASSWORD env secret overrides any preview claim hash
    process.env.SUPER_ADMIN_PASSWORD = 'EnvOverrideSecret#2026';
    const overriddenOld = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'boboike600@gmail.com',
        password: 'FirstClaimPass1',
      }),
    });
    assert.equal(overriddenOld.status, 401);

    const envLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'boboike600@gmail.com',
        password: 'EnvOverrideSecret#2026',
      }),
    });
    assert.equal(envLogin.status, 200);
  } finally {
    server.close();
    if (prevSuperPw === undefined) {
      delete process.env.SUPER_ADMIN_PASSWORD;
    } else {
      process.env.SUPER_ADMIN_PASSWORD = prevSuperPw;
    }
  }
});

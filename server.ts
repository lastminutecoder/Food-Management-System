import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { createRoleAuthStore } from './server/authStore.ts';
import { createMailer } from './server/mailer.ts';
import { verifySuperAdminFirebaseToken } from './server/firebaseTokenVerifier.ts';
import { PASSWORD_RESET_ROLES, type UserRole } from './src/types/fest.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function buildSafeResetBaseUrl(req: express.Request): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
        return `${parsed.origin}${cleanPath}`;
      }
    } catch {
      // Fall through to validated request host
    }
  }
  const proto = req.protocol === 'https' ? 'https' : 'http';
  const hostHeader = (req.get('host') || '').trim();
  if (/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(hostHeader)) {
    return `${proto}://${hostHeader}`;
  }
  return `http://localhost:${PORT}`;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  const authStore = createRoleAuthStore(
    process.env.AUTH_DATA_DIR ? { dataDir: process.env.AUTH_DATA_DIR } : undefined
  );
  const mailer = createMailer();

  // Public auth status (exposes only configured flags, never IDs, emails, or hashes)
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      ...authStore.getPublicStatus(),
      emailConfigured: mailer.isConfigured(),
    });
  });

  // One-time first-run Super Admin claim (locks once configured)
  app.post('/api/auth/bootstrap', (req, res) => {
    const body = req.body as {
      loginId?: string;
      password?: string;
      additionalRoles?: Array<{ role: string; loginId: string; password: string }>;
    };
    const result = authStore.bootstrapSuperAdmin({
      loginId: typeof body?.loginId === 'string' ? body.loginId : '',
      password: typeof body?.password === 'string' ? body.password : '',
      additionalRoles: Array.isArray(body?.additionalRoles)
        ? (body.additionalRoles as Array<{ role: never; loginId: string; password: string }>)
        : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({
      token: result.token,
      expiresAt: result.expiresAt,
      user: result.user,
    });
  });

  // Strict Role + Operator ID + Password verification
  app.post('/api/auth/login', (req, res) => {
    const body = req.body as { role?: string; loginId?: string; password?: string };
    const result = authStore.loginWithCredentials({
      role: typeof body?.role === 'string' ? body.role : '',
      loginId: typeof body?.loginId === 'string' ? body.loginId : '',
      password: typeof body?.password === 'string' ? body.password : '',
      clientIp: req.ip || 'unknown',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      token: result.token,
      expiresAt: result.expiresAt,
      user: result.user,
    });
  });

  // Session verification
  app.get('/api/auth/me', (req, res) => {
    const check = authStore.verifySessionToken(req.headers.authorization);
    if (!check.valid || !check.user) {
      res.status(401).json({ error: 'Invalid or expired session.' });
      return;
    }
    res.json({ user: check.user });
  });

  // Session revocation on logout
  app.post('/api/auth/logout', (req, res) => {
    authStore.revokeSessionToken(req.headers.authorization);
    res.json({ ok: true });
  });

  // Password Reset Request (strictly Super Admin & Admin, live Gmail delivery)
  app.post('/api/auth/forgot-password', async (req, res) => {
    const body = req.body as { role?: string; loginId?: string; email?: string };
    const role = typeof body?.role === 'string' ? body.role.trim() : '';
    if (!PASSWORD_RESET_ROLES.includes(role as UserRole)) {
      res.status(403).json({
        error: 'Forgot password is only available for Super Admin and Admin accounts.',
      });
      return;
    }

    if (!mailer.isConfigured()) {
      res.status(503).json({
        error:
          'Live Gmail delivery is not configured on the server yet. Set GMAIL_USER and GMAIL_APP_PASSWORD in your environment secrets to send password reset links.',
      });
      return;
    }

    const challenge = authStore.createPasswordResetChallenge({
      role,
      loginId: typeof body?.loginId === 'string' ? body.loginId : undefined,
      email: typeof body?.email === 'string' ? body.email : '',
      clientIp: req.ip || 'unknown',
    });
    if (!challenge.ok) {
      res.status(challenge.status).json({ error: challenge.error });
      return;
    }

    if (challenge.matched) {
      const resetUrl = `${buildSafeResetBaseUrl(req)}/?resetToken=${encodeURIComponent(
        challenge.rawToken
      )}`;
      const mailResult = await mailer.sendPasswordResetEmail({
        toEmail: challenge.toEmail,
        role: challenge.role,
        displayName: challenge.displayName,
        loginId: challenge.loginId,
        resetUrl,
        expiresMinutes: challenge.expiresMinutes,
      });
      if (!mailResult.ok) {
        res.status(mailResult.status).json({ error: mailResult.error });
        return;
      }
    }

    res.json({
      ok: true,
      message:
        'If the entered Gmail matches a registered Super Admin or Admin recovery email, a password reset link has been sent to that inbox.',
    });
  });

  // Verify Password Reset Token from Gmail link
  app.get('/api/auth/reset-password/verify', (req, res) => {
    const rawToken = typeof req.query?.token === 'string' ? req.query.token : '';
    const result = authStore.verifyPasswordResetToken(rawToken);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      role: result.role,
      displayName: result.displayName,
      loginId: result.loginId,
      expiresAt: result.expiresAt,
    });
  });

  // Complete Password Reset with single-use token
  app.post('/api/auth/reset-password', (req, res) => {
    const body = req.body as { token?: string; newPassword?: string };
    const result = authStore.completePasswordReset({
      token: typeof body?.token === 'string' ? body.token : '',
      newPassword: typeof body?.newPassword === 'string' ? body.newPassword : '',
      clientIp: req.ip || 'unknown',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      role: result.role,
      loginId: result.loginId,
      displayName: result.displayName,
    });
  });

  // Super Admin-only: list primary role credentials & additional per-role accounts
  app.get('/api/auth/credentials', (req, res) => {
    const check = authStore.verifySessionToken(req.headers.authorization);
    if (!check.valid || !check.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (check.user.role !== 'Super Admin') {
      res.status(403).json({ error: 'Super Admin clearance required.' });
      return;
    }
    res.json({
      credentials: authStore.listRoleCredentialsForAdmin(),
      accounts: authStore.listAdditionalAccounts(),
      emailConfigured: mailer.isConfigured(),
      senderEmail: mailer.getSenderEmail() || undefined,
    });
  });

  // Super Admin-only: assign or update primary ID + Password (+ optional Recovery Gmail)
  app.put('/api/auth/credentials', (req, res) => {
    const check = authStore.verifySessionToken(req.headers.authorization);
    if (!check.valid || !check.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (check.user.role !== 'Super Admin') {
      res.status(403).json({ error: 'Super Admin clearance required.' });
      return;
    }
    const body = req.body as {
      role?: string;
      loginId?: string;
      password?: string;
      recoveryEmail?: string;
    };
    const result = authStore.upsertRoleCredential({
      role: typeof body?.role === 'string' ? body.role : '',
      loginId: typeof body?.loginId === 'string' ? body.loginId : '',
      password: typeof body?.password === 'string' ? body.password : '',
      ...(typeof body?.recoveryEmail === 'string' ? { recoveryEmail: body.recoveryEmail } : {}),
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ credential: result.item });
  });

  // Super Admin-only: update Recovery Gmail for primary Super Admin or Admin without rotating password
  app.put('/api/auth/credentials/recovery-email', (req, res) => {
    const check = authStore.verifySessionToken(req.headers.authorization);
    if (!check.valid || !check.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (check.user.role !== 'Super Admin') {
      res.status(403).json({ error: 'Super Admin clearance required.' });
      return;
    }
    const body = req.body as { role?: string; recoveryEmail?: string };
    const result = authStore.updatePrimaryRecoveryEmail({
      role: typeof body?.role === 'string' ? body.role : '',
      recoveryEmail: typeof body?.recoveryEmail === 'string' ? body.recoveryEmail : '',
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ credential: result.item });
  });

  // Super Admin-only: create an additional Super Admin / Admin / Event Manager account
  app.post('/api/auth/accounts', (req, res) => {
    const check = authStore.verifySessionToken(req.headers.authorization);
    if (!check.valid || !check.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (check.user.role !== 'Super Admin') {
      res.status(403).json({ error: 'Super Admin clearance required.' });
      return;
    }
    const body = req.body as {
      role?: string;
      displayName?: string;
      loginId?: string;
      password?: string;
      recoveryEmail?: string;
      assignedCounterId?: string;
    };
    const result = authStore.upsertAdditionalAccount({
      role: typeof body?.role === 'string' ? body.role : '',
      displayName: typeof body?.displayName === 'string' ? body.displayName : '',
      loginId: typeof body?.loginId === 'string' ? body.loginId : '',
      password: typeof body?.password === 'string' ? body.password : '',
      ...(typeof body?.recoveryEmail === 'string' ? { recoveryEmail: body.recoveryEmail } : {}),
      assignedCounterId:
        typeof body?.assignedCounterId === 'string' ? body.assignedCounterId : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.status(201).json({ account: result.account });
  });

  // Super Admin-only: update an additional Super Admin / Admin / Event Manager account
  app.put('/api/auth/accounts/:accountId', (req, res) => {
    const check = authStore.verifySessionToken(req.headers.authorization);
    if (!check.valid || !check.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (check.user.role !== 'Super Admin') {
      res.status(403).json({ error: 'Super Admin clearance required.' });
      return;
    }
    const body = req.body as {
      role?: string;
      displayName?: string;
      loginId?: string;
      password?: string;
      recoveryEmail?: string;
      assignedCounterId?: string;
    };
    const result = authStore.upsertAdditionalAccount({
      accountId: req.params.accountId,
      role: typeof body?.role === 'string' ? body.role : '',
      displayName: typeof body?.displayName === 'string' ? body.displayName : '',
      loginId: typeof body?.loginId === 'string' ? body.loginId : '',
      password: typeof body?.password === 'string' ? body.password : undefined,
      ...(typeof body?.recoveryEmail === 'string' ? { recoveryEmail: body.recoveryEmail } : {}),
      assignedCounterId:
        typeof body?.assignedCounterId === 'string' ? body.assignedCounterId : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ account: result.account });
  });

  // Super Admin-only: delete an additional operator account
  app.delete('/api/auth/accounts/:accountId', (req, res) => {
    const check = authStore.verifySessionToken(req.headers.authorization);
    if (!check.valid || !check.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (check.user.role !== 'Super Admin') {
      res.status(403).json({ error: 'Super Admin clearance required.' });
      return;
    }
    const result = authStore.deleteAdditionalAccount(req.params.accountId);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  // Verified Google Super Admin unlock (exchanges Firebase ID token for server Bearer token)
  app.post('/api/auth/firebase-unlock', async (req, res) => {
    const body = req.body as { idToken?: string };
    const idToken = typeof body?.idToken === 'string' ? body.idToken : '';
    const verified = await verifySuperAdminFirebaseToken(idToken);
    if (!verified.ok) {
      res.status(verified.status).json({ error: verified.error });
      return;
    }
    const issued = authStore.issueSuperAdminSessionFromVerifiedGoogle(verified.email);
    if (!issued.ok) {
      res.status(issued.status).json({ error: issued.error });
      return;
    }
    res.json({
      token: issued.token,
      expiresAt: issued.expiresAt,
      user: issued.user,
    });
  });

  // Super Admin-only: reset all role credentials and return to fresh setup
  app.post('/api/auth/reset', (req, res) => {
    const check = authStore.verifySessionToken(req.headers.authorization);
    if (!check.valid || !check.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (check.user.role !== 'Super Admin') {
      res.status(403).json({ error: 'Super Admin clearance required.' });
      return;
    }
    const result = authStore.resetAllCredentials();
    res.json(result);
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        port: PORT,
        allowedHosts: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`BAUST CSE Fest 2027 server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();

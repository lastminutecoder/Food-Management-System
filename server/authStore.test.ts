import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRoleAuthStore } from './authStore.ts';

function makeTempStore(env: NodeJS.ProcessEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'baust-auth-test-'));
  const store = createRoleAuthStore({ dataDir: dir, env });
  return {
    dir,
    store,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test('First-run bootstrap claims Super Admin once, blocks repeat claims, and protects unconfigured roles', () => {
  const { store, cleanup } = makeTempStore();
  try {
    const initial = store.getPublicStatus();
    assert.equal(initial.needsBootstrap, true);
    assert.equal(initial.roles.every((r) => !r.configured), true);

    // Unconfigured role login must fail
    const blocked = store.loginWithCredentials({
      role: 'Admin',
      loginId: 'BAUST-ADM-01',
      password: 'AnyPassword123',
      clientIp: '127.0.0.1',
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) assert.equal(blocked.status, 403);

    // Bootstrap Super Admin
    const boot = store.bootstrapSuperAdmin({
      loginId: 'BAUST-SA-01',
      password: 'SuperSecret#2027',
    });
    assert.equal(boot.ok, true);
    if (boot.ok) {
      assert.equal(boot.user.role, 'Super Admin');
      const verified = store.verifySessionToken(`Bearer ${boot.token}`);
      assert.equal(verified.valid, true);
      assert.equal(verified.user?.role, 'Super Admin');
    }

    // Second bootstrap attempt must fail with 403
    const repeatBoot = store.bootstrapSuperAdmin({
      loginId: 'BAUST-SA-99',
      password: 'AnotherSecret#2027',
    });
    assert.equal(repeatBoot.ok, false);
    if (!repeatBoot.ok) assert.equal(repeatBoot.status, 403);
  } finally {
    cleanup();
  }
});

test('Super Admin, Admin, and Event Manager enforce exact Role + ID + Password matching, reject duplicate IDs and legacy roles, and revoke tokens', () => {
  const { store, cleanup } = makeTempStore();
  try {
    store.bootstrapSuperAdmin({
      loginId: 'BAUST-SA-01',
      password: 'SuperSecret#2027',
    });

    // Legacy non-credential roles must be rejected
    const legacyUpsert = store.upsertRoleCredential({
      role: 'Counter Operator',
      loginId: 'BAUST-OPR-01',
      password: 'OperatorPass#2027',
    });
    assert.equal(legacyUpsert.ok, false);
    if (!legacyUpsert.ok) assert.equal(legacyUpsert.status, 400);

    const legacyLogin = store.loginWithCredentials({
      role: 'Staff',
      loginId: 'BAUST-STF-01',
      password: 'StaffPass#2027',
      clientIp: '127.0.0.1',
    });
    assert.equal(legacyLogin.ok, false);
    if (!legacyLogin.ok) assert.equal(legacyLogin.status, 401);

    // Assign ID & password for Admin
    const setAdm = store.upsertRoleCredential({
      role: 'Admin',
      loginId: 'BAUST-ADM-01',
      password: 'AdminPass#2027',
    });
    assert.equal(setAdm.ok, true);

    // Reject duplicate ID across different roles
    const dupId = store.upsertRoleCredential({
      role: 'Event Manager',
      loginId: 'baust-adm-01',
      password: 'ManagerPass#2027',
    });
    assert.equal(dupId.ok, false);
    if (!dupId.ok) assert.equal(dupId.status, 409);

    // Cross-role login with valid Admin credentials must fail under Event Manager
    const wrongRole = store.loginWithCredentials({
      role: 'Event Manager',
      loginId: 'BAUST-ADM-01',
      password: 'AdminPass#2027',
      clientIp: '127.0.0.1',
    });
    assert.equal(wrongRole.ok, false);

    // Valid Admin login succeeds
    const admLogin = store.loginWithCredentials({
      role: 'Admin',
      loginId: 'baust-adm-01',
      password: 'AdminPass#2027',
      clientIp: '127.0.0.1',
    });
    assert.equal(admLogin.ok, true);
    if (admLogin.ok) {
      assert.equal(admLogin.user.role, 'Admin');
      assert.equal(store.verifySessionToken(`Bearer ${admLogin.token}`).valid, true);
      store.revokeSessionToken(`Bearer ${admLogin.token}`);
      assert.equal(store.verifySessionToken(`Bearer ${admLogin.token}`).valid, false);
    }
  } finally {
    cleanup();
  }
});

test('Rate limiter blocks after 5 failed attempts and env secret overrides claimed credentials', () => {
  const { store, cleanup } = makeTempStore({
    FEST_SUPER_ADMIN_ID: 'ENV-SA-27',
    FEST_SUPER_ADMIN_PASSWORD: 'EnvMasterPassword#2027',
  });
  try {
    const status = store.getPublicStatus();
    assert.equal(status.needsBootstrap, false);

    for (let i = 0; i < 5; i += 1) {
      const attempt = store.loginWithCredentials({
        role: 'Super Admin',
        loginId: 'ENV-SA-27',
        password: 'WrongPassword!',
        clientIp: '10.0.0.5',
      });
      assert.equal(attempt.ok, false);
      if (!attempt.ok) assert.equal(attempt.status, 401);
    }

    const throttled = store.loginWithCredentials({
      role: 'Super Admin',
      loginId: 'ENV-SA-27',
      password: 'EnvMasterPassword#2027',
      clientIp: '10.0.0.5',
    });
    assert.equal(throttled.ok, false);
    if (!throttled.ok) assert.equal(throttled.status, 429);

    // Valid env login from clean IP succeeds
    const valid = store.loginWithCredentials({
      role: 'Super Admin',
      loginId: 'ENV-SA-27',
      password: 'EnvMasterPassword#2027',
      clientIp: '10.0.0.6',
    });
    assert.equal(valid.ok, true);
  } finally {
    cleanup();
  }
});

test('Literal empty quote placeholders do not lock bootstrap, and Super Admin can override & reset all credentials', () => {
  const { store, cleanup } = makeTempStore({
    FEST_SUPER_ADMIN_PASSWORD: '""',
    FEST_ADMIN_PASSWORD: 'MistypedAdminSecret#1',
  });
  try {
    // "" placeholder is ignored so Super Admin still needsBootstrap
    const initial = store.getPublicStatus();
    assert.equal(initial.needsBootstrap, true);
    const adminRow = initial.roles.find((r) => r.role === 'Admin');
    assert.equal(adminRow?.configured, true);
    assert.equal(adminRow?.source, 'env');

    // Super Admin can override mistyped Admin env secret directly
    const updated = store.upsertRoleCredential({
      role: 'Admin',
      loginId: 'BAUST-ADM-NEW',
      password: 'FreshAdminPass#2027',
    });
    assert.equal(updated.ok, true);
    const loginNew = store.loginWithCredentials({
      role: 'Admin',
      loginId: 'BAUST-ADM-NEW',
      password: 'FreshAdminPass#2027',
      clientIp: '127.0.0.1',
    });
    assert.equal(loginNew.ok, true);

    // Reset all credentials clears overrides and disables mistyped env secrets
    const resetRes = store.resetAllCredentials();
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.status.needsBootstrap, true);
    assert.equal(resetRes.status.roles.every((r) => !r.configured), true);
  } finally {
    cleanup();
  }
});

test('verifySuperAdminFirebaseToken validates RS256 Super Admin JWTs and rejects other accounts', async () => {
  const crypto = await import('node:crypto');
  const { verifySuperAdminFirebaseToken } = await import('./firebaseTokenVerifier.ts');
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const certPem = publicKey;
  const projectId = 'test-project-2027';

  const makeJwt = (payloadObj: Record<string, unknown>, kid = 'key-1') => {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid })).toString('base64url');
    const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(`${header}.${payload}`);
    signer.end();
    const sig = signer.sign(privateKey).toString('base64url');
    return `${header}.${payload}.${sig}`;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const validJwt = makeJwt({
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'uid-super-admin',
    iat: nowSec - 10,
    exp: nowSec + 3600,
    email: '0802510405101022@baust.edu.bd',
    email_verified: true,
  });

  const okRes = await verifySuperAdminFirebaseToken(validJwt, {
    projectId,
    getCerts: async () => ({ 'key-1': certPem }),
  });
  assert.equal(okRes.ok, true);

  const otherEmailJwt = makeJwt({
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'uid-intruder',
    iat: nowSec - 10,
    exp: nowSec + 3600,
    email: 'random.user@gmail.com',
    email_verified: true,
  });
  const blockedRes = await verifySuperAdminFirebaseToken(otherEmailJwt, {
    projectId,
    getCerts: async () => ({ 'key-1': certPem }),
  });
  assert.equal(blockedRes.ok, false);
  if (!blockedRes.ok) assert.equal(blockedRes.status, 403);
});

test('Multiple Super Admin, Admin, and Event Manager accounts authenticate independently, reject duplicate names and IDs, update, and delete cleanly', () => {
  const { store, cleanup } = makeTempStore();
  try {
    store.bootstrapSuperAdmin({
      loginId: 'BAUST-SA-01',
      password: 'SuperSecret#2027',
    });

    // Primary status exposes only the 3 allowed roles
    assert.deepEqual(
      store.getPublicStatus().roles.map((r) => r.role),
      ['Super Admin', 'Admin', 'Event Manager']
    );

    // Non-credential roles cannot be added as additional accounts
    const blockedRole = store.upsertAdditionalAccount({
      role: 'Counter Operator',
      displayName: 'Blocked Operator',
      loginId: 'BAUST-OPR-99',
      password: 'BlockedPass#2027',
    });
    assert.equal(blockedRole.ok, false);
    if (!blockedRole.ok) assert.equal(blockedRole.status, 400);

    // Create additional Super Admin, Admin, and Event Manager accounts
    const sa2 = store.upsertAdditionalAccount({
      role: 'Super Admin',
      displayName: 'Kamrul Hasan',
      loginId: 'BAUST-SA-02',
      password: 'SuperTwoPass#2027',
      assignedCounterId: 'cnt-main-a',
    });
    assert.equal(sa2.ok, true);

    const adm2 = store.upsertAdditionalAccount({
      role: 'Admin',
      displayName: 'Mahmudul Hasan',
      loginId: 'BAUST-ADM-02',
      password: 'AdminTwoPass#2027',
      assignedCounterId: 'cnt-hall-b',
    });
    assert.equal(adm2.ok, true);

    const mgr2 = store.upsertAdditionalAccount({
      role: 'Event Manager',
      displayName: 'Farhana Yasmin',
      loginId: 'BAUST-MGR-02',
      password: 'ManagerTwoPass#2027',
    });
    assert.equal(mgr2.ok, true);

    const mgr3 = store.upsertAdditionalAccount({
      role: 'Event Manager',
      displayName: 'Rashedul Islam',
      loginId: 'BAUST-MGR-03',
      password: 'ManagerThreePass#2027',
    });
    assert.equal(mgr3.ok, true);

    // Duplicate loginId (case-insensitive) across primary or additional accounts must return 409
    const dupLogin = store.upsertAdditionalAccount({
      role: 'Admin',
      displayName: 'Unique Admin Name',
      loginId: 'baust-mgr-02',
      password: 'UniquePass#2027',
    });
    assert.equal(dupLogin.ok, false);
    if (!dupLogin.ok) assert.equal(dupLogin.status, 409);

    // Duplicate operator name against primary role profile (e.g., Tanvir Ahmed) must return 409
    const dupPrimaryName = store.upsertAdditionalAccount({
      role: 'Event Manager',
      displayName: '  tanvir   ahmed ',
      loginId: 'BAUST-MGR-88',
      password: 'UniquePass#2027',
    });
    assert.equal(dupPrimaryName.ok, false);
    if (!dupPrimaryName.ok) assert.equal(dupPrimaryName.status, 409);

    // Duplicate operator name against existing additional account (even different role) must return 409
    const dupExtraName = store.upsertAdditionalAccount({
      role: 'Event Manager',
      displayName: 'MAHMUDUL   HASAN',
      loginId: 'BAUST-MGR-89',
      password: 'UniquePass#2027',
    });
    assert.equal(dupExtraName.ok, false);
    if (!dupExtraName.ok) assert.equal(dupExtraName.status, 409);

    // Verify each Admin and Event Manager logs in under its exact role and preserves unique identity
    const loginAdm2 = store.loginWithCredentials({
      role: 'Admin',
      loginId: 'BAUST-ADM-02',
      password: 'AdminTwoPass#2027',
      clientIp: '127.0.0.1',
    });
    assert.equal(loginAdm2.ok, true);
    if (loginAdm2.ok) {
      assert.equal(loginAdm2.user.role, 'Admin');
      assert.equal(loginAdm2.user.displayName, 'Mahmudul Hasan (Admin)');
      assert.equal(loginAdm2.user.assignedCounterId, 'cnt-hall-b');
      const verified = store.verifySessionToken(`Bearer ${loginAdm2.token}`);
      assert.equal(verified.valid, true);
      assert.equal(verified.user?.displayName, 'Mahmudul Hasan (Admin)');
      assert.equal(verified.user?.assignedCounterId, 'cnt-hall-b');
    }

    const loginMgr3 = store.loginWithCredentials({
      role: 'Event Manager',
      loginId: 'baust-mgr-03',
      password: 'ManagerThreePass#2027',
      clientIp: '127.0.0.1',
    });
    assert.equal(loginMgr3.ok, true);
    if (loginMgr3.ok) {
      assert.equal(loginMgr3.user.role, 'Event Manager');
      assert.equal(loginMgr3.user.displayName, 'Rashedul Islam (Event Manager)');
    }

    // Cross-role login with valid additional Admin ID fails under Event Manager
    const crossRole = store.loginWithCredentials({
      role: 'Event Manager',
      loginId: 'BAUST-ADM-02',
      password: 'AdminTwoPass#2027',
      clientIp: '127.0.0.1',
    });
    assert.equal(crossRole.ok, false);

    // Update adm2 name, counter, and password
    if (adm2.ok) {
      const updated = store.upsertAdditionalAccount({
        accountId: adm2.account.accountId,
        role: 'Admin',
        displayName: 'Mahmudul Hasan Lead',
        loginId: 'BAUST-ADM-02',
        password: 'AdminTwoUpdated#2027',
        assignedCounterId: 'cnt-vip-c',
      });
      assert.equal(updated.ok, true);

      const oldPassLogin = store.loginWithCredentials({
        role: 'Admin',
        loginId: 'BAUST-ADM-02',
        password: 'AdminTwoPass#2027',
        clientIp: '127.0.0.2',
      });
      assert.equal(oldPassLogin.ok, false);

      const newPassLogin = store.loginWithCredentials({
        role: 'Admin',
        loginId: 'BAUST-ADM-02',
        password: 'AdminTwoUpdated#2027',
        clientIp: '127.0.0.3',
      });
      assert.equal(newPassLogin.ok, true);
      if (newPassLogin.ok) {
        assert.equal(newPassLogin.user.displayName, 'Mahmudul Hasan Lead (Admin)');
        assert.equal(newPassLogin.user.assignedCounterId, 'cnt-vip-c');
      }

      // Delete adm2 and confirm login is rejected
      const del = store.deleteAdditionalAccount(adm2.account.accountId);
      assert.equal(del.ok, true);
      const afterDeleteLogin = store.loginWithCredentials({
        role: 'Admin',
        loginId: 'BAUST-ADM-02',
        password: 'AdminTwoUpdated#2027',
        clientIp: '127.0.0.4',
      });
      assert.equal(afterDeleteLogin.ok, false);
    }

    // Reset clears additional accounts too
    assert.equal(store.listAdditionalAccounts().length, 3);
    store.resetAllCredentials();
    assert.equal(store.listAdditionalAccounts().length, 0);
  } finally {
    cleanup();
  }
});

test('Forgot password is strictly restricted to Super Admin & Admin, verifies recovery Gmail, enforces single-use reset tokens, and invalidates prior sessions', async () => {
  const { createMailer } = await import('./mailer.ts');
  const { store, cleanup } = makeTempStore({
    FEST_SUPER_ADMIN_ID: 'SA-ENV-01',
    FEST_SUPER_ADMIN_PASSWORD: 'InitialEnvPassword#2027',
    GMAIL_USER: 'fest.superadmin@gmail.com',
  });

  try {
    // 1. Event Manager must receive 403 on forgot password
    const mgrBlocked = store.createPasswordResetChallenge({
      role: 'Event Manager',
      email: 'someone@gmail.com',
      clientIp: '127.0.0.1',
    });
    assert.equal(mgrBlocked.ok, false);
    if (!mgrBlocked.ok) assert.equal(mgrBlocked.status, 403);

    // Setting recovery email for Event Manager via updatePrimaryRecoveryEmail must return 403
    const mgrEmailBlocked = store.updatePrimaryRecoveryEmail({
      role: 'Event Manager',
      recoveryEmail: 'mgr@gmail.com',
    });
    assert.equal(mgrEmailBlocked.ok, false);
    if (!mgrEmailBlocked.ok) assert.equal(mgrEmailBlocked.status, 403);

    // 2. Configure Admin with recovery Gmail and additional Admin with separate Gmail
    const setAdmin = store.upsertRoleCredential({
      role: 'Admin',
      loginId: 'BAUST-ADM-01',
      password: 'AdminFirstPass#2027',
      recoveryEmail: 'chief.admin@gmail.com',
    });
    assert.equal(setAdmin.ok, true);
    if (setAdmin.ok) assert.equal(setAdmin.item.recoveryEmail, 'chief.admin@gmail.com');

    const extraAdmin = store.upsertAdditionalAccount({
      role: 'Admin',
      displayName: 'Co Admin Two',
      loginId: 'BAUST-ADM-02',
      password: 'CoAdminFirst#2027',
      recoveryEmail: 'coadmin2@gmail.com',
    });
    assert.equal(extraAdmin.ok, true);

    // Wrong recovery Gmail returns matched: false without leaking token
    const wrongEmail = store.createPasswordResetChallenge({
      role: 'Admin',
      email: 'attacker@gmail.com',
      clientIp: '127.0.0.2',
    });
    assert.equal(wrongEmail.ok, true);
    if (wrongEmail.ok) assert.equal(wrongEmail.matched, false);

    // Sign in before reset so we can verify old session invalidation after reset
    const saOldLogin = store.loginWithCredentials({
      role: 'Super Admin',
      loginId: 'SA-ENV-01',
      password: 'InitialEnvPassword#2027',
      clientIp: '127.0.0.3',
    });
    assert.equal(saOldLogin.ok, true);

    // Wait 5ms so passwordResetAt > oldSession.iat cleanly
    await new Promise((r) => setTimeout(r, 5));

    // 3. Super Admin uses GMAIL_USER fallback recovery email and overrides env password on reset
    const saChallenge = store.createPasswordResetChallenge({
      role: 'Super Admin',
      email: 'FEST.SUPERADMIN@gmail.com',
      clientIp: '127.0.0.4',
    });
    assert.equal(saChallenge.ok, true);
    assert.equal(saChallenge.ok && saChallenge.matched, true);
    if (saChallenge.ok && saChallenge.matched) {
      // Verify mailer payload formatting & HTML escaping
      const sentMails: Array<{ to: string; subject: string; text: string; html: string }> = [];
      const mailer = createMailer({
        transport: {
          sendMail: async (mail) => {
            sentMails.push(mail);
          },
        },
      });
      const resetUrl = `https://fest.baust.edu.bd/?resetToken=${saChallenge.rawToken}`;
      const mailRes = await mailer.sendPasswordResetEmail({
        toEmail: saChallenge.toEmail,
        role: saChallenge.role,
        displayName: 'Arifur <Admin>',
        loginId: saChallenge.loginId,
        resetUrl,
        expiresMinutes: saChallenge.expiresMinutes,
      });
      assert.equal(mailRes.ok, true);
      assert.equal(sentMails.length, 1);
      assert.equal(sentMails[0].to, 'fest.superadmin@gmail.com');
      assert.ok(sentMails[0].text.includes(resetUrl));
      assert.ok(sentMails[0].html.includes('Arifur &lt;Admin&gt;'));

      // Token verification succeeds
      const verifiedToken = store.verifyPasswordResetToken(saChallenge.rawToken);
      assert.equal(verifiedToken.ok, true);
      if (verifiedToken.ok) {
        assert.equal(verifiedToken.role, 'Super Admin');
        assert.equal(verifiedToken.loginId, 'SA-ENV-01');
      }

      // Complete password reset
      const completed = store.completePasswordReset({
        token: saChallenge.rawToken,
        newPassword: 'BrandNewSuperPass#2027',
        clientIp: '127.0.0.4',
      });
      assert.equal(completed.ok, true);

      // Reusing the same token must fail with 400
      const reuse = store.completePasswordReset({
        token: saChallenge.rawToken,
        newPassword: 'AnotherPassword#2027',
        clientIp: '127.0.0.4',
      });
      assert.equal(reuse.ok, false);
      if (!reuse.ok) assert.equal(reuse.status, 400);

      // Old session issued prior to password reset must now be invalid
      if (saOldLogin.ok) {
        assert.equal(store.verifySessionToken(`Bearer ${saOldLogin.token}`).valid, false);
      }

      // Old env password fails; new password logs in cleanly
      const oldPwAttempt = store.loginWithCredentials({
        role: 'Super Admin',
        loginId: 'SA-ENV-01',
        password: 'InitialEnvPassword#2027',
        clientIp: '127.0.0.5',
      });
      assert.equal(oldPwAttempt.ok, false);

      const newPwAttempt = store.loginWithCredentials({
        role: 'Super Admin',
        loginId: 'SA-ENV-01',
        password: 'BrandNewSuperPass#2027',
        clientIp: '127.0.0.6',
      });
      assert.equal(newPwAttempt.ok, true);
    }

    // 4. Additional Admin account reset updates only that account's password
    const adm2Challenge = store.createPasswordResetChallenge({
      role: 'Admin',
      loginId: 'BAUST-ADM-02',
      email: 'coadmin2@gmail.com',
      clientIp: '127.0.0.7',
    });
    assert.equal(adm2Challenge.ok && adm2Challenge.matched, true);
    if (adm2Challenge.ok && adm2Challenge.matched) {
      const done = store.completePasswordReset({
        token: adm2Challenge.rawToken,
        newPassword: 'CoAdminRotated#2027',
        clientIp: '127.0.0.7',
      });
      assert.equal(done.ok, true);

      const loginUpdatedAdm2 = store.loginWithCredentials({
        role: 'Admin',
        loginId: 'BAUST-ADM-02',
        password: 'CoAdminRotated#2027',
        clientIp: '127.0.0.8',
      });
      assert.equal(loginUpdatedAdm2.ok, true);
    }

    // 5. Malformed token rejected
    const badVerify = store.verifyPasswordResetToken('not-a-valid-token');
    assert.equal(badVerify.ok, false);
    if (!badVerify.ok) assert.equal(badVerify.status, 400);
  } finally {
    cleanup();
  }
});



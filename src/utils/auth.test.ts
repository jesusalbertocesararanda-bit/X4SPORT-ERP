import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_USER_STORAGE_KEY,
  adminResetUserPassword,
  authenticateByPassword,
  AUTHORIZED_USERS_STORAGE_KEY,
  canAccessConfiguration,
  canDeleteAuthorizedUser,
  canEditAuthorizedUserEmail,
  changeOwnUserPassword,
  clearOtpEntry,
  completeFirstTimeLogin,
  DEFAULT_AUTHORIZED_USERS,
  deleteAuthorizedUser,
  findAuthorizedUser,
  generateOtpCode,
  getMergedAuthorizedUsers,
  getStoredActiveUser,
  getStoredLastActivityMs,
  hashPasswordSha256Async,
  hashPasswordSha256Sync,
  isAdminUser,
  isAiStudioPreviewEnvironment,
  isSessionExpired,
  LAST_ACTIVITY_STORAGE_KEY,
  MAIN_ADMIN_EMAIL,
  OTP_EXPIRATION_MS,
  OTP_MAX_FAILED_ATTEMPTS,
  requestOtpDelivery,
  SECONDARY_ADMIN_EMAIL,
  sendOtpViaEmailJs,
  SESSION_IDLE_TIMEOUT_MS,
  storeActiveUser,
  updateAuthorizedUserEmail,
  verifyOtpCode,
  type ERPUser,
} from './auth';
import {
  authenticateWithDeviceBiometric,
  BIOMETRIC_CREDENTIAL_STORAGE_KEY,
  clearDeviceBiometric,
  getRegisteredBiometricUser,
  isBiometricAvailable,
  registerDeviceBiometric,
} from './biometricAuth';
import type { AuthorizedUserRecord } from '../types/erp';

test('auth: MAIN_ADMIN_EMAIL is jesusalbertocesararanda@gmail.com', () => {
  assert.equal(MAIN_ADMIN_EMAIL, 'jesusalbertocesararanda@gmail.com');
  const mainAdmin = DEFAULT_AUTHORIZED_USERS.find(
    (u) => u.email === MAIN_ADMIN_EMAIL,
  );
  assert.ok(mainAdmin, 'Main admin must exist in default authorized users');
  assert.equal(mainAdmin?.role, 'admin');
});

test('auth: canAccessConfiguration strictly enforces main admin email', () => {
  const mainAdminUser: ERPUser = {
    id: 'u-main',
    email: 'jesusalbertocesararanda@gmail.com',
    name: 'Jesús César',
    role: 'admin',
    title: 'Administrador Principal',
    phone: '',
    avatarBg: 'bg-blue-600',
  };
  const aliasUser: ERPUser = {
    id: 'u-alias',
    email: 'jesus@x4sport.app',
    name: 'Jesús César',
    role: 'admin',
    title: 'Administrador Principal',
    phone: '',
    avatarBg: 'bg-blue-600',
  };
  const partnerUser: ERPUser = {
    id: 'u-partner',
    email: 'josue@x4sport.app',
    name: 'Josué Ojeda',
    role: 'partner',
    title: 'Socio Operativo',
    phone: '',
    avatarBg: 'bg-emerald-600',
  };
  const otherAdmin: ERPUser = {
    id: 'u-other',
    email: 'otheradmin@x4sport.app',
    name: 'Otro Admin',
    role: 'admin',
    title: 'Administrador',
    phone: '',
    avatarBg: 'bg-indigo-600',
  };

  assert.equal(canAccessConfiguration(mainAdminUser), true);
  assert.equal(canAccessConfiguration(aliasUser), true);
  assert.equal(canAccessConfiguration(partnerUser), false);
  assert.equal(canAccessConfiguration(otherAdmin), false);
  assert.equal(canAccessConfiguration(null), false);
  assert.equal(canAccessConfiguration(undefined), false);
});

test('auth: isAdminUser permits admin roles', () => {
  const partnerUser: ERPUser = {
    id: 'u-partner',
    email: 'josue@x4sport.app',
    name: 'Josué Ojeda',
    role: 'partner',
    title: 'Socio Operativo',
    phone: '',
    avatarBg: 'bg-emerald-600',
  };
  const adminUser: ERPUser = {
    id: 'u-admin',
    email: 'jesusalbertocesararanda@gmail.com',
    name: 'Jesús César',
    role: 'admin',
    title: 'Administrador Principal',
    phone: '',
    avatarBg: 'bg-blue-600',
  };

  assert.equal(isAdminUser(adminUser), true);
  assert.equal(isAdminUser(partnerUser), false);
  assert.equal(isAdminUser(null), false);
});

test('auth: authenticateByPassword rejects unregistered emails', () => {
  const res = authenticateByPassword('unknown@x4sport.app', 'pass123');
  assert.equal(res.ok, false);
  assert.ok(res.error?.includes('no está registrado'));
});

test('auth: authenticateByPassword detects firstLoginPending', () => {
  const preRegistered: AuthorizedUserRecord[] = [
    {
      id: 'user-new',
      email: 'newuser@x4sport.app',
      name: 'Nuevo Socio',
      role: 'partner',
      firstLoginPending: true,
      createdAt: '2026-11-17T00:00:00.000Z',
    },
  ];

  const res = authenticateByPassword('newuser@x4sport.app', 'anypass', preRegistered);
  assert.equal(res.ok, false);
  assert.equal(res.isFirstLoginPending, true);
  assert.ok(res.error?.includes('primer ingreso'));
});

test('auth: authenticateByPassword validates correct credentials', () => {
  const res = authenticateByPassword('jesusalbertocesararanda@gmail.com', 'jesus2026');
  assert.equal(res.ok, true);
  assert.equal(res.user?.email, 'jesusalbertocesararanda@gmail.com');
  assert.equal(res.user?.role, 'admin');

  const badRes = authenticateByPassword('jesusalbertocesararanda@gmail.com', 'wrongpassword');
  assert.equal(badRes.ok, false);
  assert.ok(badRes.error?.includes('Contraseña incorrecta'));
});

test('auth: completeFirstTimeLogin verifies OTP and saves new password hash', () => {
  const preRegistered: AuthorizedUserRecord[] = [
    {
      id: 'user-test',
      email: 'testpartner@x4sport.app',
      name: 'Test Partner',
      role: 'partner',
      firstLoginPending: true,
      createdAt: '2026-11-17T00:00:00.000Z',
    },
  ];

  const otpCode = generateOtpCode('testpartner@x4sport.app');
  const res = completeFirstTimeLogin(
    'testpartner@x4sport.app',
    otpCode,
    'mypassword2026',
    preRegistered,
  );

  assert.equal(res.ok, true);
  assert.equal(res.user?.email, 'testpartner@x4sport.app');
  assert.ok(res.updatedUsers, 'updatedUsers must be returned');

  const updatedTarget = res.updatedUsers?.find(
    (u) => u.email === 'testpartner@x4sport.app',
  );
  assert.equal(updatedTarget?.firstLoginPending, false);
  assert.equal(updatedTarget?.password, undefined);
  assert.equal(
    updatedTarget?.passwordHash,
    hashPasswordSha256Sync('mypassword2026'),
  );

  const loginRes = authenticateByPassword(
    'testpartner@x4sport.app',
    'mypassword2026',
    res.updatedUsers,
  );
  assert.equal(loginRes.ok, true);
});

test('auth: x4sportvefutbol@gmail.com is included as authorized admin', () => {
  assert.equal(SECONDARY_ADMIN_EMAIL, 'x4sportvefutbol@gmail.com');
  const found = findAuthorizedUser('x4sportvefutbol@gmail.com');
  assert.ok(found, 'x4sportvefutbol@gmail.com must exist in authorized users');
  assert.equal(found?.role, 'admin');

  const authRes = authenticateByPassword('x4sportvefutbol@gmail.com', 'jesus2026');
  assert.equal(authRes.ok, true);
  assert.equal(authRes.user?.email, 'x4sportvefutbol@gmail.com');
  assert.equal(authRes.user?.role, 'admin');
  assert.equal(canAccessConfiguration(authRes.user), true);
  assert.equal(isAdminUser(authRes.user), true);
});

test('auth: isAiStudioPreviewEnvironment detects AI Studio preview and localhost hosts', () => {
  assert.equal(
    isAiStudioPreviewEnvironment({
      hostname: 'ais-dev-dl25afluqelxchfuitfvuh-351640450641.us-west1.run.app',
    }),
    true,
  );
  assert.equal(
    isAiStudioPreviewEnvironment({
      hostname: 'ais-pre-dl25afluqelxchfuitfvuh-351640450641.us-west1.run.app',
    }),
    true,
  );
  assert.equal(isAiStudioPreviewEnvironment({ hostname: 'localhost' }), true);
  assert.equal(
    isAiStudioPreviewEnvironment({ hostname: 'erp.x4sport.com' }),
    false,
  );
});

test('auth: requestOtpDelivery shows temporary code ONLY in AI Studio preview and NEVER in production even when email fails', () => {
  const previewDelivery = requestOtpDelivery('x4sportvefutbol@gmail.com', {
    hostname: 'ais-dev-dl25afluqelxchfuitfvuh-351640450641.us-west1.run.app',
    emailTransportAvailable: true,
    emailSendFailed: false,
  });
  assert.match(previewDelivery.code, /^\d{6}$/);
  assert.equal(previewDelivery.showTemporaryCodeOnScreen, true);
  assert.equal(previewDelivery.reason, 'preview_environment');

  for (const prodHost of ['erp.x4sport.com', 'x4sport.workers.dev', 'x4sport.pages.dev']) {
    const failedEmailDelivery = requestOtpDelivery('x4sportvefutbol@gmail.com', {
      hostname: prodHost,
      emailTransportAvailable: true,
      emailSendFailed: true,
    });
    assert.match(failedEmailDelivery.code, /^\d{6}$/);
    assert.equal(failedEmailDelivery.emailSent, false);
    assert.equal(failedEmailDelivery.showTemporaryCodeOnScreen, false);
    assert.equal(failedEmailDelivery.reason, 'email_delivery_unavailable');
    assert.equal(failedEmailDelivery.message.includes(failedEmailDelivery.code), false);

    const noTransportDelivery = requestOtpDelivery('x4sportvefutbol@gmail.com', {
      hostname: prodHost,
      emailTransportAvailable: false,
    });
    assert.equal(noTransportDelivery.emailSent, false);
    assert.equal(noTransportDelivery.showTemporaryCodeOnScreen, false);
    assert.equal(noTransportDelivery.reason, 'email_delivery_unavailable');
  }

  const prodEmailSent = requestOtpDelivery('x4sportvefutbol@gmail.com', {
    hostname: 'erp.x4sport.com',
    emailTransportAvailable: true,
    emailSendFailed: false,
  });
  assert.equal(prodEmailSent.emailSent, true);
  assert.equal(prodEmailSent.showTemporaryCodeOnScreen, false);
  assert.equal(prodEmailSent.reason, 'email_sent');
});

test('auth: verifyOtpCode rejects hardcoded 123456, enforces 5-minute TTL and 5 failed attempts lockout', () => {
  assert.equal(
    verifyOtpCode('jesusalbertocesararanda@gmail.com', '123456'),
    false,
  );

  const t0 = 1_700_000_000_000;
  const generated = generateOtpCode('josue@x4sport.app', t0);
  if (generated !== '123456') {
    assert.equal(verifyOtpCode('josue@x4sport.app', '123456', t0 + 1000), false);
  }
  assert.equal(verifyOtpCode('josue@x4sport.app', generated, t0 + OTP_EXPIRATION_MS - 1), true);
  // Single-use: second verification with same code fails
  assert.equal(verifyOtpCode('josue@x4sport.app', generated, t0 + OTP_EXPIRATION_MS - 1), false);

  // Expiration at 5 minutes
  const expiringCode = generateOtpCode('gabriel@x4sport.app', t0);
  assert.equal(OTP_EXPIRATION_MS, 5 * 60 * 1000);
  assert.equal(
    verifyOtpCode('gabriel@x4sport.app', expiringCode, t0 + OTP_EXPIRATION_MS),
    false,
  );

  // Max 5 failed attempts invalidates valid code
  assert.equal(OTP_MAX_FAILED_ATTEMPTS, 5);
  const lockedCode = generateOtpCode('locktest@x4sport.app', t0);
  const wrongCode = lockedCode === '000000' ? '999999' : '000000';
  for (let i = 0; i < OTP_MAX_FAILED_ATTEMPTS; i += 1) {
    assert.equal(verifyOtpCode('locktest@x4sport.app', wrongCode, t0 + 1000), false);
  }
  // Even with the real code on 6th attempt, it was invalidated
  assert.equal(verifyOtpCode('locktest@x4sport.app', lockedCode, t0 + 2000), false);
  clearOtpEntry('locktest@x4sport.app');
});

test('auth: sendOtpViaEmailJs posts expected JSON payload and handles errors safely', async () => {
  const missingRes = await sendOtpViaEmailJs({
    toEmail: 'jesusalbertocesararanda@gmail.com',
    toName: 'Jesús César',
    otpCode: '654321',
  });
  assert.equal(missingRes.ok, false);

  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedInit = init;
    return {
      ok: true,
      status: 200,
      text: async () => 'OK',
    } as Response;
  }) as typeof fetch;

  try {
    const okRes = await sendOtpViaEmailJs({
      toEmail: 'jesusalbertocesararanda@gmail.com',
      toName: 'Jesús César',
      otpCode: '654321',
      config: {
        serviceId: 'service_x4sport',
        templateId: 'template_otp',
        publicKey: 'pub_key_123',
      },
    });
    assert.equal(okRes.ok, true);
    assert.equal(capturedUrl, 'https://api.emailjs.com/api/v1.0/email/send');
    assert.equal(capturedInit?.method, 'POST');
    const body = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
    assert.equal(body.service_id, 'service_x4sport');
    assert.equal(body.template_id, 'template_otp');
    assert.equal(body.user_id, 'pub_key_123');
    assert.deepEqual(body.template_params, {
      to_email: 'jesusalbertocesararanda@gmail.com',
      to_name: 'Jesús César',
      otp_code: '654321',
      app_name: 'X4SPORT ERP',
    });

    globalThis.fetch = (async () =>
      ({
        ok: false,
        status: 400,
        text: async () => 'Invalid template',
      }) as Response) as typeof fetch;

    const failRes = await sendOtpViaEmailJs({
      toEmail: 'jesusalbertocesararanda@gmail.com',
      toName: 'Jesús César',
      otpCode: '654321',
      config: {
        serviceId: 'service_x4sport',
        templateId: 'template_otp',
        publicKey: 'pub_key_123',
      },
    });
    assert.equal(failRes.ok, false);
    assert.ok(failRes.error?.includes('400'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('auth: DEFAULT_AUTHORIZED_USERS stores SHA-256 hashes without plaintext passwords', () => {
  for (const user of DEFAULT_AUTHORIZED_USERS) {
    assert.equal(user.password, undefined);
    assert.match(user.passwordHash ?? '', /^[a-f0-9]{64}$/);
  }
});

test('auth: SHA-256 sync matches Web Crypto digest and keeps legacy plaintext compatibility', async () => {
  const syncHash = hashPasswordSha256Sync('jesus2026');
  const asyncHash = await hashPasswordSha256Async('jesus2026');
  assert.equal(syncHash, asyncHash);

  const legacyUsers: AuthorizedUserRecord[] = [
    {
      id: 'user-legacy',
      email: 'legacy@x4sport.app',
      name: 'Socio Legado',
      role: 'partner',
      password: 'legacyPlainPassword2026',
      firstLoginPending: false,
      createdAt: '2026-10-01T00:00:00.000Z',
    },
  ];

  const okRes = authenticateByPassword(
    'legacy@x4sport.app',
    'legacyPlainPassword2026',
    legacyUsers,
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.user?.email, 'legacy@x4sport.app');

  const badRes = authenticateByPassword(
    'legacy@x4sport.app',
    'wrongPass',
    legacyUsers,
  );
  assert.equal(badRes.ok, false);
});

test('auth: isSessionExpired validates 24-hour idle boundary and invalid timestamps', () => {
  assert.equal(SESSION_IDLE_TIMEOUT_MS, 24 * 60 * 60 * 1000);
  const baseMs = 1_700_000_000_000;
  const within23h59m = baseMs + (23 * 60 + 59) * 60 * 1000;
  const exact24h = baseMs + SESSION_IDLE_TIMEOUT_MS;
  const over24h = baseMs + SESSION_IDLE_TIMEOUT_MS + 1;

  assert.equal(isSessionExpired(baseMs, within23h59m), false);
  assert.equal(isSessionExpired(baseMs, exact24h), true);
  assert.equal(isSessionExpired(baseMs, over24h), true);

  assert.equal(isSessionExpired(null, baseMs), true);
  assert.equal(isSessionExpired(undefined, baseMs), true);
  assert.equal(isSessionExpired(0, baseMs), true);
  assert.equal(isSessionExpired(-100, baseMs), true);
  assert.equal(isSessionExpired(Number.NaN, baseMs), true);
});

test('auth: storeActiveUser and getStoredActiveUser enforce 24h timeout and clean localStorage', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const storageMap = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (key: string) => storageMap.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storageMap.set(key, String(value));
    },
    removeItem: (key: string) => {
      storageMap.delete(key);
    },
  };

  (globalThis as { window?: unknown }).window = {
    localStorage: mockLocalStorage,
  };

  try {
    const sampleUser: ERPUser = {
      id: 'user-jesus-main',
      email: MAIN_ADMIN_EMAIL,
      name: 'Jesús César',
      role: 'admin',
      title: 'Administrador Principal',
      phone: '+58 412-4612132',
      avatarBg: 'bg-blue-600',
    };

    const startTime = Date.now();
    storeActiveUser(sampleUser);
    assert.ok(storageMap.has(ACTIVE_USER_STORAGE_KEY));
    assert.ok(storageMap.has(LAST_ACTIVITY_STORAGE_KEY));
    const initialLastActivity = getStoredLastActivityMs();
    assert.ok(initialLastActivity !== null && initialLastActivity >= startTime);

    // Within 23h 59m: session stays active and refreshes timestamp
    const at23h59m = (initialLastActivity ?? startTime) + (23 * 60 + 59) * 60 * 1000;
    const activeUser = getStoredActiveUser(at23h59m);
    assert.ok(activeUser);
    assert.equal(activeUser?.email, MAIN_ADMIN_EMAIL);
    assert.equal(getStoredLastActivityMs(), at23h59m);

    // After 24h + 1ms from refreshed timestamp: session expires and clears storage
    const after24h = at23h59m + SESSION_IDLE_TIMEOUT_MS + 1;
    const expiredUser = getStoredActiveUser(after24h);
    assert.equal(expiredUser, null);
    assert.equal(storageMap.has(ACTIVE_USER_STORAGE_KEY), false);
    assert.equal(storageMap.has(LAST_ACTIVITY_STORAGE_KEY), false);

    // Missing or invalid timestamp with stored user expires immediately and clears storage
    storeActiveUser(sampleUser);
    storageMap.delete(LAST_ACTIVITY_STORAGE_KEY);
    assert.equal(getStoredActiveUser(Date.now()), null);
    assert.equal(storageMap.has(ACTIVE_USER_STORAGE_KEY), false);

    storeActiveUser(sampleUser);
    storageMap.set(LAST_ACTIVITY_STORAGE_KEY, 'not-a-number');
    assert.equal(getStoredActiveUser(Date.now()), null);
    assert.equal(storageMap.has(ACTIVE_USER_STORAGE_KEY), false);
    assert.equal(storageMap.has(LAST_ACTIVITY_STORAGE_KEY), false);

    // storeActiveUser(null) removes both keys
    storeActiveUser(sampleUser);
    assert.equal(storageMap.has(ACTIVE_USER_STORAGE_KEY), true);
    assert.equal(storageMap.has(LAST_ACTIVITY_STORAGE_KEY), true);
    storeActiveUser(null);
    assert.equal(storageMap.has(ACTIVE_USER_STORAGE_KEY), false);
    assert.equal(storageMap.has(LAST_ACTIVITY_STORAGE_KEY), false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('auth: changeOwnUserPassword validates current password, updates SHA-256 hash, and persists to storage', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const storageMap = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, String(value));
      },
      removeItem: (key: string) => {
        storageMap.delete(key);
      },
    },
  };

  try {
    const stateUsers: AuthorizedUserRecord[] = [
      {
        id: 'user-partner-test',
        email: 'socio.clave@x4sport.app',
        name: 'Socio Prueba',
        role: 'partner',
        passwordHash: hashPasswordSha256Sync('claveInicial2026'),
        firstLoginPending: false,
        createdAt: '2026-11-20T00:00:00.000Z',
      },
    ];

    const wrongCurrent = changeOwnUserPassword({
      email: 'socio.clave@x4sport.app',
      currentPassword: 'incorrecta',
      newPassword: 'nuevaClaveSegura',
      stateUsers,
    });
    assert.equal(wrongCurrent.ok, false);
    assert.ok(wrongCurrent.error?.includes('incorrecta'));

    const shortNew = changeOwnUserPassword({
      email: 'socio.clave@x4sport.app',
      currentPassword: 'claveInicial2026',
      newPassword: '123',
      stateUsers,
    });
    assert.equal(shortNew.ok, false);
    assert.ok(shortNew.error?.includes('al menos 4'));

    const missingUser = changeOwnUserPassword({
      email: 'noexiste@x4sport.app',
      currentPassword: 'claveInicial2026',
      newPassword: 'nuevaClaveSegura',
      stateUsers,
    });
    assert.equal(missingUser.ok, false);

    const okRes = changeOwnUserPassword({
      email: 'socio.clave@x4sport.app',
      currentPassword: 'claveInicial2026',
      newPassword: 'nuevaClaveSegura',
      stateUsers,
    });
    assert.equal(okRes.ok, true);
    assert.ok(okRes.updatedUsers);

    const updatedRecord = okRes.updatedUsers?.find(
      (u) => u.email === 'socio.clave@x4sport.app',
    );
    assert.equal(updatedRecord?.password, undefined);
    assert.equal(updatedRecord?.firstLoginPending, false);
    assert.equal(
      updatedRecord?.passwordHash,
      hashPasswordSha256Sync('nuevaClaveSegura'),
    );

    // Verifica que funciona la nueva contraseña y rechaza la anterior
    assert.equal(
      authenticateByPassword(
        'socio.clave@x4sport.app',
        'nuevaClaveSegura',
        okRes.updatedUsers,
      ).ok,
      true,
    );
    assert.equal(
      authenticateByPassword(
        'socio.clave@x4sport.app',
        'claveInicial2026',
        okRes.updatedUsers,
      ).ok,
      false,
    );
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('auth: adminResetUserPassword strictly enforces admin permission and updates target user hash', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const storageMap = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, String(value));
      },
      removeItem: (key: string) => {
        storageMap.delete(key);
      },
    },
  };

  try {
    const mainAdmin: ERPUser = {
      id: 'user-jesus-main',
      email: MAIN_ADMIN_EMAIL,
      name: 'Jesús César',
      role: 'admin',
      title: 'Administrador Principal',
      phone: '',
      avatarBg: 'bg-blue-600',
    };
    const partnerUser: ERPUser = {
      id: 'user-josue',
      email: 'josue@x4sport.app',
      name: 'Josué Ojeda',
      role: 'partner',
      title: 'Socio Operativo',
      phone: '',
      avatarBg: 'bg-emerald-600',
    };
    const unauthorizedAdmin: ERPUser = {
      id: 'user-other-admin',
      email: 'otheradmin@x4sport.app',
      name: 'Otro Admin',
      role: 'admin',
      title: 'Administrador',
      phone: '',
      avatarBg: 'bg-indigo-600',
    };

    const stateUsers: AuthorizedUserRecord[] = [
      {
        id: 'user-pending',
        email: 'pendiente@x4sport.app',
        name: 'Socio Pendiente',
        role: 'partner',
        firstLoginPending: true,
        password: 'legacyPassword',
        createdAt: '2026-11-20T00:00:00.000Z',
      },
    ];

    // Rechaza si quien ejecuta no es Administrador Principal
    assert.equal(
      adminResetUserPassword({
        adminUser: partnerUser,
        targetEmail: 'pendiente@x4sport.app',
        newPassword: 'resetPassword2026',
        stateUsers,
      }).ok,
      false,
    );
    assert.equal(
      adminResetUserPassword({
        adminUser: unauthorizedAdmin,
        targetEmail: 'pendiente@x4sport.app',
        newPassword: 'resetPassword2026',
        stateUsers,
      }).ok,
      false,
    );
    assert.equal(
      adminResetUserPassword({
        adminUser: null,
        targetEmail: 'pendiente@x4sport.app',
        newPassword: 'resetPassword2026',
        stateUsers,
      }).ok,
      false,
    );

    // Rechaza contraseñas menores a 4 caracteres
    assert.equal(
      adminResetUserPassword({
        adminUser: mainAdmin,
        targetEmail: 'pendiente@x4sport.app',
        newPassword: 'abc',
        stateUsers,
      }).ok,
      false,
    );

    // Permite al Administrador Principal reiniciar la contraseña
    const okRes = adminResetUserPassword({
      adminUser: mainAdmin,
      targetEmail: 'pendiente@x4sport.app',
      newPassword: 'resetPassword2026',
      stateUsers,
    });
    assert.equal(okRes.ok, true);
    assert.ok(okRes.updatedUsers);

    const updatedTarget = okRes.updatedUsers?.find(
      (u) => u.email === 'pendiente@x4sport.app',
    );
    assert.equal(updatedTarget?.password, undefined);
    assert.equal(updatedTarget?.firstLoginPending, false);
    assert.equal(
      updatedTarget?.passwordHash,
      hashPasswordSha256Sync('resetPassword2026'),
    );

    assert.equal(
      authenticateByPassword(
        'pendiente@x4sport.app',
        'resetPassword2026',
        okRes.updatedUsers,
      ).ok,
      true,
    );
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('biometricAuth: registers credential in localStorage, authenticates with WebAuthn mock, and clears device link', async () => {
  const store = new Map<string, string>();
  const originalWindow = (globalThis as { window?: unknown }).window;
  const rawCredentialBytes = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);

  let capturedCreateOptions: CredentialCreationOptions | undefined;
  let capturedGetOptions: CredentialRequestOptions | undefined;

  const mockWindow = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
    PublicKeyCredential: {
      isUserVerifyingPlatformAuthenticatorAvailable: async () => true,
    },
    navigator: {
      credentials: {
        create: async (options?: CredentialCreationOptions) => {
          capturedCreateOptions = options;
          return {
            id: 'mock-cred-id',
            type: 'public-key',
            rawId: rawCredentialBytes.buffer,
          };
        },
        get: async (options?: CredentialRequestOptions) => {
          capturedGetOptions = options;
          return {
            id: 'mock-cred-id',
            type: 'public-key',
            rawId: rawCredentialBytes.buffer,
          };
        },
      },
    },
  };

  (globalThis as { window?: unknown }).window = mockWindow;

  try {
    assert.equal(await isBiometricAvailable(), true);
    assert.equal(getRegisteredBiometricUser(), null);

    const regResult = await registerDeviceBiometric({
      id: 'user-jesus-main',
      name: 'Jesús César',
      username: MAIN_ADMIN_EMAIL,
    });

    assert.equal(regResult.ok, true);
    if (!regResult.ok) return;

    assert.equal(regResult.data.userId, 'user-jesus-main');
    assert.equal(regResult.data.userName, 'Jesús César');
    assert.equal(regResult.data.username, MAIN_ADMIN_EMAIL);
    assert.ok(regResult.data.credentialId.length > 0);
    assert.ok(regResult.data.registeredAt.length > 0);
    assert.equal(
      capturedCreateOptions?.publicKey?.authenticatorSelection?.userVerification,
      'required',
    );
    assert.equal(
      capturedCreateOptions?.publicKey?.authenticatorSelection?.authenticatorAttachment,
      'platform',
    );

    const persistedRaw = store.get(BIOMETRIC_CREDENTIAL_STORAGE_KEY);
    assert.ok(persistedRaw, 'Biometric credential must persist in localStorage');
    const persistedUser = getRegisteredBiometricUser();
    assert.deepEqual(persistedUser, regResult.data);

    const authResult = await authenticateWithDeviceBiometric();
    assert.equal(authResult.ok, true);
    if (!authResult.ok) return;
    assert.equal(authResult.data.username, MAIN_ADMIN_EMAIL);
    assert.equal(capturedGetOptions?.publicKey?.userVerification, 'required');
    assert.equal(capturedGetOptions?.publicKey?.allowCredentials?.length, 1);

    clearDeviceBiometric();
    assert.equal(getRegisteredBiometricUser(), null);
    assert.equal(store.get(BIOMETRIC_CREDENTIAL_STORAGE_KEY), undefined);

    const afterClear = await authenticateWithDeviceBiometric();
    assert.equal(afterClear.ok, false);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('biometricAuth: handles NotAllowedError and SecurityError cleanly without throwing', async () => {
  const store = new Map<string, string>();
  const originalWindow = (globalThis as { window?: unknown }).window;
  let errorToThrow: Error = Object.assign(new Error('User cancelled'), {
    name: 'NotAllowedError',
  });

  const mockWindow = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
    PublicKeyCredential: {
      isUserVerifyingPlatformAuthenticatorAvailable: async () => true,
    },
    navigator: {
      credentials: {
        create: async () => {
          throw errorToThrow;
        },
        get: async () => {
          throw errorToThrow;
        },
      },
    },
  };

  (globalThis as { window?: unknown }).window = mockWindow;

  try {
    const cancelRes = await registerDeviceBiometric({
      id: 'user-josue',
      name: 'Josué Ojeda',
      username: 'josue@x4sport.app',
    });
    assert.equal(cancelRes.ok, false);
    if (cancelRes.ok) return;
    assert.equal(cancelRes.code, 'NotAllowedError');
    assert.match(cancelRes.error, /cancelada/i);

    store.set(
      BIOMETRIC_CREDENTIAL_STORAGE_KEY,
      JSON.stringify({
        credentialId: 'AQIDBA',
        userId: 'user-josue',
        userName: 'Josué Ojeda',
        username: 'josue@x4sport.app',
        registeredAt: '2026-11-29T12:00:00.000Z',
      }),
    );

    errorToThrow = Object.assign(new Error('Blocked in iframe'), {
      name: 'SecurityError',
    });
    const secRes = await authenticateWithDeviceBiometric();
    assert.equal(secRes.ok, false);
    if (secRes.ok) return;
    assert.equal(secRes.code, 'SecurityError');
    assert.match(secRes.error, /Cloudflare Workers|app instalada/i);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('auth: deleteAuthorizedUser removes fictitious @x4sport.app users permanently without resurrecting defaults and protects MAIN_ADMIN_EMAIL and active session', () => {
  const storageMap = new Map<string, string>();
  const originalWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, String(value));
      },
      removeItem: (key: string) => {
        storageMap.delete(key);
      },
    },
  };

  try {
    const mainAdmin: ERPUser = {
      id: 'user-jesus-main',
      email: MAIN_ADMIN_EMAIL,
      name: 'Jesús César',
      role: 'admin',
      title: 'Administrador Principal',
      phone: '',
      avatarBg: 'bg-blue-600',
    };
    const partnerUser: ERPUser = {
      id: 'user-josue',
      email: 'josue@x4sport.app',
      name: 'Josué Ojeda',
      role: 'partner',
      title: 'Socio Operativo',
      phone: '',
      avatarBg: 'bg-emerald-600',
    };
    const aliasAdmin: ERPUser = {
      id: 'user-jesus-alias',
      email: 'jesus@x4sport.app',
      name: 'Jesús César',
      role: 'admin',
      title: 'Administrador Principal',
      phone: '',
      avatarBg: 'bg-blue-600',
    };

    const initialList = DEFAULT_AUTHORIZED_USERS.map((u) => ({ ...u }));

    // Partner cannot delete any user
    assert.equal(
      deleteAuthorizedUser({
        adminUser: partnerUser,
        targetEmailOrId: 'gabriel@x4sport.app',
        stateUsers: initialList,
      }).ok,
      false,
    );

    // Cannot delete MAIN_ADMIN_EMAIL
    assert.equal(canDeleteAuthorizedUser(mainAdmin, initialList[0]), false);
    const rootAttempt = deleteAuthorizedUser({
      adminUser: mainAdmin,
      targetEmailOrId: MAIN_ADMIN_EMAIL,
      stateUsers: initialList,
    });
    assert.equal(rootAttempt.ok, false);
    assert.match(rootAttempt.error ?? '', /raíz/i);

    // Cannot delete own active session
    const aliasTarget = initialList.find((u) => u.email === 'jesus@x4sport.app')!;
    assert.equal(canDeleteAuthorizedUser(aliasAdmin, aliasTarget), false);
    assert.equal(
      deleteAuthorizedUser({
        adminUser: aliasAdmin,
        targetEmailOrId: 'jesus@x4sport.app',
        stateUsers: initialList,
      }).ok,
      false,
    );

    // Main admin CAN delete fictitious jesus@x4sport.app and gabriel@x4sport.app
    assert.equal(canDeleteAuthorizedUser(mainAdmin, aliasTarget), true);
    const delAlias = deleteAuthorizedUser({
      adminUser: mainAdmin,
      targetEmailOrId: 'jesus@x4sport.app',
      stateUsers: initialList,
    });
    assert.equal(delAlias.ok, true);
    assert.ok(delAlias.updatedUsers);

    const delGabriel = deleteAuthorizedUser({
      adminUser: mainAdmin,
      targetEmailOrId: 'gabriel@x4sport.app',
      stateUsers: delAlias.updatedUsers,
    });
    assert.equal(delGabriel.ok, true);
    assert.ok(delGabriel.updatedUsers);

    // Deleted users MUST NOT resurrect when calling getMergedAuthorizedUsers
    const mergedFromState = getMergedAuthorizedUsers(delGabriel.updatedUsers);
    assert.equal(
      mergedFromState.some((u) => u.email === 'jesus@x4sport.app'),
      false,
    );
    assert.equal(
      mergedFromState.some((u) => u.email === 'gabriel@x4sport.app'),
      false,
    );
    assert.equal(
      mergedFromState.some((u) => u.email === MAIN_ADMIN_EMAIL),
      true,
    );

    // Storage should also retain the deletions
    assert.ok(storageMap.has(AUTHORIZED_USERS_STORAGE_KEY));
    const mergedFromStorage = getMergedAuthorizedUsers();
    assert.equal(
      mergedFromStorage.some((u) => u.email === 'jesus@x4sport.app'),
      false,
    );
    assert.equal(
      mergedFromStorage.some((u) => u.email === 'gabriel@x4sport.app'),
      false,
    );
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('auth: updateAuthorizedUserEmail edits partner email keeping official name intact, validates duplicates, and supports first-time activation', () => {
  const storageMap = new Map<string, string>();
  const originalWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, String(value));
      },
      removeItem: (key: string) => {
        storageMap.delete(key);
      },
    },
  };

  try {
    const mainAdmin: ERPUser = {
      id: 'user-jesus-main',
      email: MAIN_ADMIN_EMAIL,
      name: 'Jesús César',
      role: 'admin',
      title: 'Administrador Principal',
      phone: '',
      avatarBg: 'bg-blue-600',
    };
    const initialList = DEFAULT_AUTHORIZED_USERS.map((u) => ({ ...u }));

    // Root admin email cannot be edited away
    assert.equal(canEditAuthorizedUserEmail(initialList[0]), false);
    assert.equal(
      updateAuthorizedUserEmail({
        adminUser: mainAdmin,
        userId: 'user-jesus-main',
        oldEmail: MAIN_ADMIN_EMAIL,
        newEmail: 'otro@gmail.com',
        stateUsers: initialList,
      }).ok,
      false,
    );

    // Rejects invalid email and duplicate email
    assert.equal(
      updateAuthorizedUserEmail({
        adminUser: mainAdmin,
        userId: 'user-josue',
        oldEmail: 'josue@x4sport.app',
        newEmail: 'correo-invalido',
        stateUsers: initialList,
      }).ok,
      false,
    );
    assert.equal(
      updateAuthorizedUserEmail({
        adminUser: mainAdmin,
        userId: 'user-josue',
        oldEmail: 'josue@x4sport.app',
        newEmail: 'gabriel@x4sport.app',
        stateUsers: initialList,
      }).ok,
      false,
    );

    // Update Josué's email keeping official name 'Josué Ojeda' and existing credentials
    const editKeepPass = updateAuthorizedUserEmail({
      adminUser: mainAdmin,
      userId: 'user-josue',
      oldEmail: 'josue@x4sport.app',
      newEmail: 'josue.ojeda.real@gmail.com',
      requirePasswordActivation: false,
      stateUsers: initialList,
    });
    assert.equal(editKeepPass.ok, true);
    assert.equal(editKeepPass.updatedUser?.name, 'Josué Ojeda');
    assert.equal(editKeepPass.updatedUser?.role, 'partner');
    assert.equal(editKeepPass.updatedUser?.email, 'josue.ojeda.real@gmail.com');

    // Old email no longer resurrects
    const merged = getMergedAuthorizedUsers(editKeepPass.updatedUsers);
    assert.equal(
      merged.some((u) => u.email === 'josue@x4sport.app'),
      false,
    );
    assert.equal(
      merged.some((u) => u.email === 'josue.ojeda.real@gmail.com'),
      true,
    );

    // Update Gabriel's email requiring new personal password activation
    const editRequireActivation = updateAuthorizedUserEmail({
      adminUser: mainAdmin,
      userId: 'user-gabriel',
      oldEmail: 'gabriel@x4sport.app',
      newEmail: 'gabriel.guevara@gmail.com',
      requirePasswordActivation: true,
      stateUsers: editKeepPass.updatedUsers,
    });
    assert.equal(editRequireActivation.ok, true);
    assert.equal(editRequireActivation.updatedUser?.name, 'Gabriel Guevara');
    assert.equal(editRequireActivation.updatedUser?.firstLoginPending, true);
    assert.equal(editRequireActivation.updatedUser?.passwordHash, undefined);

    // Attempting login with updated email triggers first-time flow cleanly
    const authRes = authenticateByPassword(
      'gabriel.guevara@gmail.com',
      '',
      editRequireActivation.updatedUsers,
    );
    assert.equal(authRes.ok, false);
    assert.equal(authRes.isFirstLoginPending, true);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});





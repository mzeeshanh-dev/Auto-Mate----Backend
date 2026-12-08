import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordResetService } from '@/server/modules/auth/password-reset.service';
import { Credentials } from '@/server/modules/providers/credential.model';
import { Reminders } from '@/server/modules/records/record.models';
import { addCar, ADMIN, adminToken, call, CRON, openMeteoPayload, registerUser, resetDb, startDb, stopDb } from './helpers';

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetDb);
afterEach(() => vi.unstubAllGlobals());

describe('authentication', () => {
  it('registers, logs in and rejects a wrong password', async () => {
    const session = await registerUser();
    expect((await call('GET', '/users/me', { token: session.accessToken })).data.email).toBe(session.user.email);
    expect((await call('POST', '/auth/login', { body: { email: session.user.email, password: 'Password-1234' } })).status).toBe(200);
    expect((await call('POST', '/auth/login', { body: { email: session.user.email, password: 'nope' } })).status).toBe(401);
    expect((await call('GET', '/users/me')).status).toBe(401);
    expect((await call('GET', '/users/me', { token: 'garbage' })).status).toBe(401);
  });

  it('rotates refresh tokens and revokes the family when an old token is replayed', async () => {
    const session = await registerUser();
    const next = await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } });
    expect(next.status).toBe(200);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 });
    try {
      expect((await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } })).status).toBe(401);
      expect((await call('POST', '/auth/refresh', { body: { refreshToken: next.data.refreshToken } })).status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
  });

  it('logout ends the session', async () => {
    const session = await registerUser();
    await call('POST', '/auth/logout', { body: { refreshToken: session.refreshToken } });
    expect((await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } })).status).toBe(401);
  });

  it('keeps admin routes for admins and protects cookie sessions against cross-origin writes', async () => {
    const user = await registerUser();
    expect((await call('GET', '/admin/analytics/overview', { token: user.accessToken })).status).toBe(403);
    expect((await call('GET', '/admin/analytics/overview', { token: await adminToken() })).status).toBe(200);

    const web = await call('POST', '/auth/web/login', { body: ADMIN, headers: { 'x-real-ip': '9.9.9.9' } });
    const cookies = web.headers.getSetCookie();
    expect(cookies[0]).toContain('HttpOnly');
    expect(JSON.stringify(web.data)).not.toContain('Token');
    const cookie = cookies[0]!.split(';')[0]!;
    const forged = await call('PATCH', '/admin/config', { body: {}, headers: { cookie, origin: 'https://evil.example', host: 'localhost' } });
    expect(forged.status).toBe(403);
    expect((await call('PATCH', '/admin/config', { body: {}, headers: { cookie, origin: 'http://localhost', host: 'localhost' } })).status).toBe(200);
  });

  it('disabling a user blocks existing tokens immediately', async () => {
    const user = await registerUser();
    await call('PATCH', `/admin/users/${user.user.id}`, { token: await adminToken(), body: { status: 'disabled' } });
    expect((await call('GET', '/users/me', { token: user.accessToken })).status).toBe(403);
  });
});

describe('vehicles', () => {
  it('serves only published catalogue entries and fills vehicle details from them', async () => {
    const admin = await adminToken();
    const user = await registerUser();
    const make = await call('POST', '/admin/catalog/makes', { token: admin, body: { name: 'Honda', types: ['motorcycle'], published: true } });
    const model = await call('POST', '/admin/catalog/models', { token: admin, body: { makeId: make.data.id, name: 'CD 70', type: 'motorcycle', published: true } });
    const variant = await call('POST', '/admin/catalog/variants', { token: admin, body: { modelId: model.data.id, name: 'Standard', yearFrom: 2015, fuelType: 'petrol' } });
    expect((await call('GET', '/vehicle-catalog/variants', { token: user.accessToken })).data).toHaveLength(0);
    await call('PATCH', `/admin/catalog/variants/${variant.data.id}`, { token: admin, body: { published: true } });
    const found = await call('GET', '/vehicle-catalog/variants?search=honda%2070', { token: user.accessToken });
    expect(found.data[0]).toMatchObject({ make: 'Honda', model: 'CD 70', yearFrom: 2015 });
    const bike = await call('POST', '/vehicles', { token: user.accessToken, body: { variantId: variant.data.id, year: 2022 } });
    expect(bike.data).toMatchObject({ type: 'motorcycle', make: 'Honda', isActive: true });
  });

  it('enforces ownership, switches the active vehicle and removes its records', async () => {
    const owner = await registerUser();
    const other = await registerUser();
    const car = (await addCar(owner.accessToken)).data;
    expect((await call('GET', `/vehicles/${car.id}`, { token: other.accessToken })).status).toBe(404);
    const stolen = await call('POST', '/expenses', { token: other.accessToken, body: { vehicleId: car.id, category: 'parking', amount: 10, date: '2026-01-01', title: 'x' } });
    expect(stolen.status).toBe(404);
    const second = (await addCar(owner.accessToken, { variant: 'Altis' })).data;
    expect((await call('POST', `/vehicles/${second.id}/activate`, { token: owner.accessToken })).data.isActive).toBe(true);
    await call('POST', '/wash-history', { token: owner.accessToken, body: { vehicleId: second.id, date: '2026-01-01' } });
    await call('DELETE', `/vehicles/${second.id}`, { token: owner.accessToken });
    expect((await call('GET', '/wash-history', { token: owner.accessToken })).data.total).toBe(0);
    expect((await call('GET', '/vehicles', { token: owner.accessToken })).data[0].isActive).toBe(true);
  });
});

describe('maintenance, fuel and expenses', () => {
  it('flags overdue maintenance from the latest record only and updates without losing fields', async () => {
    const { accessToken: token } = await registerUser();
    const car = (await addCar(token)).data;
    const old = { vehicleId: car.id, category: 'oil_change', date: '2025-01-01', nextDueDate: '2025-04-01', cost: 5000, workshop: 'Ali Motors' };
    const record = (await call('POST', '/maintenance', { token, body: old })).data;
    expect((await call('GET', '/maintenance/due', { token })).data[0].state).toBe('overdue');
    const edited = await call('PATCH', `/maintenance/${record.id}`, { token, body: { notes: 'checked' } });
    expect(edited.data).toMatchObject({ cost: 5000, workshop: 'Ali Motors', notes: 'checked' });
    await call('POST', '/maintenance', { token, body: { ...old, date: '2026-01-01', nextDueDate: '2099-01-01', odometer: 12000 } });
    expect((await call('GET', '/maintenance/due', { token })).data).toHaveLength(0);
    expect((await call('GET', `/vehicles/${car.id}`, { token })).data.odometer).toBe(12000);
  });

  it('calculates efficiency, rejects odometer reversals and reports combined spending', async () => {
    const { accessToken: token } = await registerUser();
    const car = (await addCar(token)).data;
    const fill = (date: string, odometer: number, quantity: number, fullTank = true) =>
      call('POST', '/fuel', { token, body: { vehicleId: car.id, date, odometer, quantity, unitPrice: 100, fullTank } });
    await fill('2026-01-01', 10000, 30);
    expect((await call('GET', '/fuel/efficiency', { token })).data.available).toBe(false);
    await fill('2026-01-05', 10200, 10, false);
    await fill('2026-01-10', 10500, 25);
    expect((await call('GET', '/fuel/efficiency', { token })).data.kmPerUnit).toBe(14.29);
    expect((await fill('2026-01-12', 100, 5)).status).toBe(400);
    await call('POST', '/expenses', { token, body: { vehicleId: car.id, category: 'parking', amount: 200, date: '2026-02-01', title: 'Mall' } });
    const summary = (await call('GET', '/expenses/summary', { token })).data;
    expect(summary).toMatchObject({ total: 6700, currency: 'PKR', byCategory: { fuel: 6500, parking: 200 } });
    expect(summary.byMonth).toHaveLength(2);
    expect((await call('GET', '/expenses/summary?from=2026-02-01', { token })).data.total).toBe(200);
  });

  it('prevents duplicate reminders and delivers a due reminder exactly once', async () => {
    const { accessToken: token } = await registerUser();
    const body = { title: 'Oil change', type: 'maintenance', dueAt: '2026-01-01' };
    const first = await call('POST', '/reminders', { token, body });
    expect(first.status).toBe(201);
    expect((await call('POST', '/reminders', { token, body })).status).toBe(409);
    const tick = () => call('GET', '/cron/tick', { token: CRON });
    expect((await call('GET', '/cron/tick', { token })).status).toBe(401);
    await tick();
    await tick();
    expect((await call('GET', '/notifications', { token })).data.total).toBe(1);
    expect((await Reminders.findById(first.data.id).lean())?.notifiedAt).toBeTruthy();
    await call('POST', `/reminders/${first.data.id}/complete`, { token });
    expect((await call('POST', '/reminders', { token, body })).status).toBe(201);
  });
});

describe('weather and wash advice', () => {
  const serve = (rain?: (i: number) => number) => {
    const spy = vi.fn(async () => Response.json(openMeteoPayload(rain)));
    vi.stubGlobal('fetch', spy);
    return spy;
  };

  it('requires a location, caches forecasts and falls back to stale data', async () => {
    const { accessToken: token } = await registerUser();
    expect((await call('GET', '/weather', { token })).status).toBe(400);
    const spy = serve();
    const url = '/weather?latitude=31.52&longitude=74.36';
    expect((await call('GET', url, { token })).data.hourly).toHaveLength(24);
    await call('GET', url, { token });
    expect(spy).toHaveBeenCalledTimes(1);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('down', { status: 503 })));
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 3_600_000 });
    try {
      // Access tokens expire in 15 minutes, so sign in again at the new time.
      const fresh = (await registerUser()).accessToken;
      expect((await call('GET', url, { token: fresh })).data.stale).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('recommends washing when dry and postpones when rain persists', async () => {
    const { accessToken: token } = await registerUser();
    serve();
    expect((await call('GET', '/wash-advisor?latitude=10&longitude=10', { token })).data.verdict).toBe('GOOD_TO_WASH');
    serve(() => 90);
    const wet = (await call('GET', '/wash-advisor?latitude=20&longitude=20', { token })).data;
    expect(wet.verdict).toBe('POSTPONE');
    expect(wet.reasons.length).toBeGreaterThan(1);
  });
});

describe('admin', () => {
  it('stores provider secrets encrypted, never returns them and audits changes', async () => {
    const token = await adminToken();
    const secret = 'gsk_test_secret_value_1234';
    const created = await call('POST', '/admin/providers', { token, body: { kind: 'groq', label: 'primary', secret } });
    expect(created.status).toBe(201);
    expect(JSON.stringify((await call('GET', '/admin/providers', { token })).data)).not.toContain(secret);
    const stored = await Credentials.findById(created.data.id).select('+secretCipher').lean();
    expect(stored?.secretCipher).not.toContain(secret);
    expect(JSON.stringify((await call('GET', '/admin/logs/audit', { token })).data)).not.toContain(secret);
    const ssrf = await call('POST', '/admin/providers', { token, body: { kind: 'openmeteo', label: 'x', secret, endpoint: 'https://169.254.169.254/' } });
    expect(ssrf.status).toBe(422);
  });

  it('validates configuration changes and reports real analytics', async () => {
    const token = await adminToken();
    await registerUser();
    expect((await call('PATCH', '/admin/config', { token, body: { ai: { maxSteps: 99 } } })).status).toBe(422);
    expect((await call('PATCH', '/admin/config', { token, body: { ai: { maxSteps: 3 } } })).data.ai).toMatchObject({ maxSteps: 3, dailyRequests: 50 });
    expect((await call('GET', '/admin/analytics/overview', { token })).data.totals.users).toBe(2);
    expect((await call('GET', '/admin/analytics/timeseries?days=7', { token })).data.series.signups.at(-1)).toBe(2);
    expect((await call('GET', '/admin/analytics/demographics', { token })).status).toBe(200);
    expect((await call('GET', '/admin/tools', { token })).data.length).toBeGreaterThan(40);
    expect((await call('GET', '/openapi.json', { token })).data.paths['/vehicles']).toBeDefined();
  });

  it('broadcasts a campaign through the queue', async () => {
    const user = await registerUser();
    const token = await adminToken();
    await call('POST', '/admin/campaigns', { token, body: { title: 'Hello', body: 'Welcome all', audience: { segment: 'all' } } });
    await call('GET', '/cron/tick', { token: CRON });
    expect((await call('GET', '/notifications', { token: user.accessToken })).data.items[0].title).toBe('Hello');
    expect((await call('GET', '/admin/campaigns', { token })).data[0].status).toBe('sent');
  });

  it('deletes an account and its data', async () => {
    const user = await registerUser();
    await addCar(user.accessToken);
    expect((await call('POST', '/users/me/delete', { token: user.accessToken, body: { password: 'wrong' } })).status).toBe(403);
    expect((await call('POST', '/users/me/delete', { token: user.accessToken, body: { password: 'Password-1234' } })).status).toBe(200);
    expect((await call('GET', '/users/me', { token: user.accessToken })).status).toBe(401);
  });
});

describe('password reset by email code', () => {
  const sent: string[] = [];
  const service = new PasswordResetService({ send: async (_to, _subject, text) => { sent.push(text); } });
  const codeFrom = () => /(\d{6})/.exec(sent.at(-1) ?? '')![1]!;

  it('changes the password with a valid code, once, and signs out other sessions', async () => {
    const session = await registerUser();
    const email = session.user.email;
    await service.request(email);
    await expect(service.confirm(email, '000000', 'Brand-new-pass-1')).rejects.toMatchObject({ status: 400 });
    const code = codeFrom();
    await service.confirm(email, code, 'Brand-new-pass-1');
    await expect(service.confirm(email, code, 'Another-pass-123')).rejects.toMatchObject({ status: 400 });
    expect((await call('POST', '/auth/login', { body: { email, password: 'Brand-new-pass-1' } })).status).toBe(200);
    expect((await call('POST', '/auth/refresh', { body: { refreshToken: session.refreshToken } })).status).toBe(401);
  });

  it('gives no hint whether an email is registered and locks a code after too many guesses', async () => {
    const before = sent.length;
    await service.request('nobody@automate.test');
    expect(sent.length).toBe(before);
    const email = (await registerUser()).user.email;
    await service.request(email);
    const real = codeFrom();
    for (let i = 0; i < 5; i++) await expect(service.confirm(email, '111111', 'Brand-new-pass-1')).rejects.toBeDefined();
    await expect(service.confirm(email, real, 'Brand-new-pass-1')).rejects.toMatchObject({ status: 400 });
  });
});

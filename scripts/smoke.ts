/**
 * End-to-end smoke test of the PRODUCTION build over real HTTP, with an in-memory database
 * and the real public Open-Meteo and OpenStreetMap services. Run `npm run build` first.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';

const PORT = 3100;
const BASE = `http://127.0.0.1:${PORT}`;

async function main() {
  const mongo = await MongoMemoryServer.create();
  const password = `Smoke-${randomBytes(9).toString('base64url')}1`;
  const cron = randomBytes(24).toString('base64url');
  const env: NodeJS.ProcessEnv = {
    ...process.env, NODE_ENV: 'production', MONGODB_URI: mongo.getUri('smoke'), JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
    ENCRYPTION_MASTER_KEY: randomBytes(32).toString('base64'), CRON_SECRET: cron, ADMIN_BOOTSTRAP_EMAIL: 'smoke@automate.test', ADMIN_BOOTSTRAP_PASSWORD: password, LOG_SILENT: '1',
  };
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(PORT)], { env, stdio: 'ignore' });
  let failures = 0;
  const check = (name: string, ok: boolean, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const started = Date.now();
    const response = await fetch(`${BASE}/api/v1${path}`, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, ms: Date.now() - started, json: await response.json() };
  };

  try {
    for (let i = 0; i < 60; i++) {
      if (await fetch(`${BASE}/api/v1/health`).then((r) => r.ok, () => false)) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    const login = await fetch(`${BASE}/login`);
    check('admin login page served with security headers', login.ok && login.headers.get('x-frame-options') === 'DENY');
    const admin = await call('POST', '/auth/login', { email: 'smoke@automate.test', password });
    check('bootstrap admin can sign in', admin.status === 200);
    const user = await call('POST', '/auth/register', { name: 'Smoke Driver', email: 'driver@automate.test', password: 'Smoke-driver-1234' });
    check('user registration', user.status === 201);
    const token: string = user.json.data.accessToken;
    const car = await call('POST', '/vehicles', { type: 'car', make: 'Toyota', model: 'Corolla', year: 2020, fuelType: 'petrol' }, token);
    check('add vehicle', car.status === 201);

    const weather = await call('GET', '/weather?latitude=31.52&longitude=74.36', undefined, token);
    check('LIVE Open-Meteo forecast', weather.status === 200 && weather.json.data.daily.length === 7, `${weather.ms} ms, now ${weather.json.data?.current?.temperature}°C`);
    const cached = await call('GET', '/weather?latitude=31.52&longitude=74.36', undefined, token);
    check('forecast served from cache', cached.status === 200, `${cached.ms} ms`);
    const advice = await call('GET', '/wash-advisor?latitude=31.52&longitude=74.36', undefined, token);
    check('wash advice from live data', advice.status === 200, advice.json.data?.verdict);
    const geo = await call('GET', '/weather/locations?name=Rawalpindi', undefined, token);
    check('LIVE geocoding', geo.status === 200 && geo.json.data.length > 0);
    const places = await call('GET', '/places?type=petrol_station&latitude=31.52&longitude=74.36&radius=3000', undefined, token);
    check('LIVE OpenStreetMap places', places.status === 200, places.status === 200 ? `${places.json.data.items.length} results, ${places.ms} ms` : places.json.error.code);
    const trip = await call('POST', '/trips/evaluate', { origin: 'Rawalpindi', destination: 'Lahore' }, token);
    check('LIVE trip readiness', trip.status === 200, trip.status === 200 ? `${trip.json.data.directDistanceKm} km straight line` : trip.json.error.code);
    const tick = await call('GET', '/cron/tick', undefined, cron);
    check('cron tick', tick.status === 200);
  } finally {
    server.kill();
    await mongo.stop();
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll smoke checks passed');
  process.exit(failures ? 1 : 0);
}

void main();

import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { router } from '@/server/app';
import { connectDb, disconnectDb } from '@/server/core/db';
import { configService } from '@/server/modules/system/config.service';

let mongo: MongoMemoryServer;
export const ADMIN = { email: 'owner@automate.test', password: 'Owner-password-123' };
export const CRON = 'test-cron-secret-123456';

export async function startDb() {
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    MONGODB_URI: mongo.getUri('automate-test'),
    JWT_ACCESS_SECRET: 'test-secret-that-is-at-least-32-characters',
    ENCRYPTION_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
    CRON_SECRET: CRON,
    ADMIN_BOOTSTRAP_EMAIL: ADMIN.email,
    ADMIN_BOOTSTRAP_PASSWORD: ADMIN.password,
    LOG_SILENT: '1',
  });
  await connectDb();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

export async function stopDb() {
  await disconnectDb();
  await mongo.stop();
}

export async function resetDb() {
  await Promise.all(Object.values(mongoose.models).map((m) => m.deleteMany({})));
  configService.invalidate();
}

export interface CallOptions { token?: string; body?: unknown; headers?: Record<string, string>; form?: FormData }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function call<T = any>(method: string, path: string, options: CallOptions = {}) {
  const response = await router.handle(new Request(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      ...(options.token && { authorization: `Bearer ${options.token}` }),
      ...(options.body !== undefined && { 'content-type': 'application/json' }),
      ...options.headers,
    },
    body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  }));
  const json = (await response.json()) as { data: T; error?: { code: string; message: string } };
  return { status: response.status, data: json.data, error: json.error, headers: response.headers };
}

let counter = 0;
export async function registerUser() {
  const n = ++counter;
  const result = await call('POST', '/auth/register', {
    body: { name: `Driver ${n}`, email: `driver${n}-${Date.now()}@automate.test`, password: 'Password-1234' },
    headers: { 'x-real-ip': `10.0.0.${n}` },
  });
  if (result.status !== 201) throw new Error(JSON.stringify(result.error));
  return result.data as { accessToken: string; refreshToken: string; user: { id: string; email: string } };
}

export async function adminToken(): Promise<string> {
  const result = await call('POST', '/auth/login', { body: ADMIN, headers: { 'x-real-ip': `10.1.0.${++counter}` } });
  return result.data.accessToken as string;
}

export const addCar = (token: string, extra: Record<string, unknown> = {}) =>
  call('POST', '/vehicles', { token, body: { type: 'car', make: 'Toyota', model: 'Corolla', variant: 'GLi', year: 2020, fuelType: 'petrol', odometer: 10000, ...extra } });

/** A seven-day Open-Meteo style payload starting at the current hour. */
export function openMeteoPayload(rain: (hourIndex: number) => number = () => 5) {
  const start = Math.floor(Date.now() / 3_600_000) * 3600;
  const hours = Array.from({ length: 168 }, (_, i) => i);
  const days = Array.from({ length: 7 }, (_, i) => i);
  const fill = <T>(list: number[], value: (i: number) => T) => list.map((i) => value(i));
  return {
    latitude: 31.52, longitude: 74.36, timezone: 'UTC', utc_offset_seconds: 0,
    current: { time: start, temperature_2m: 25, relative_humidity_2m: 40, precipitation: 0, wind_speed_10m: 8, weather_code: 1 },
    hourly: {
      time: fill(hours, (i) => start + i * 3600), temperature_2m: fill(hours, () => 25), relative_humidity_2m: fill(hours, () => 40),
      precipitation_probability: fill(hours, rain), precipitation: fill(hours, (i) => (rain(i) > 60 ? 2 : 0)), wind_speed_10m: fill(hours, () => 8), weather_code: fill(hours, () => 1),
    },
    daily: {
      time: fill(days, (i) => Math.floor(start / 86400) * 86400 + i * 86400), temperature_2m_min: fill(days, () => 18), temperature_2m_max: fill(days, () => 30),
      precipitation_probability_max: fill(days, () => 10), precipitation_sum: fill(days, () => 0), wind_speed_10m_max: fill(days, () => 15), weather_code: fill(days, () => 1),
    },
  };
}

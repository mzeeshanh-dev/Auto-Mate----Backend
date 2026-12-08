/**
 * REAL Groq integration test (not a mock): runs the agent loop against the live API with an
 * in-memory database. Needs GROQ_API_KEY. Uses a small amount of your quota.
 * Usage: GROQ_API_KEY=... [GROQ_MODEL=...] npm run test:groq
 */
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

const PROMPTS = [
  'Show my vehicles.',
  'Meri Corolla ka weather check karo.',
  'Kal rain forecast hai? Meri gaari wash karwani chahiye?',
  'Create an oil change reminder for next Monday.',
  'Show my expenses for this month.',
  'میری گاڑی کی آخری بار آئل چینج کب ہوئی تھی؟',
  'Open my garage.',
];

async function main() {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new Error('Set GROQ_API_KEY to run the live test');
  const mongo = await MongoMemoryServer.create();
  Object.assign(process.env, {
    MONGODB_URI: mongo.getUri('groq-live'), JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
    ENCRYPTION_MASTER_KEY: randomBytes(32).toString('base64'), CRON_SECRET: randomBytes(24).toString('base64url'),
    ADMIN_BOOTSTRAP_EMAIL: 'live@automate.test', ADMIN_BOOTSTRAP_PASSWORD: 'Live-test-password-1', LOG_SILENT: '1',
  });
  const { router } = await import('@/server/app');
  const { connectDb, disconnectDb } = await import('@/server/core/db');
  await connectDb();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await router.handle(new Request(`http://localhost/api/v1${path}`, {
      method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body ? JSON.stringify(body) : undefined,
    }));
    const json = await response.json();
    if (!json.success) throw new Error(`${path}: ${json.error.code} ${json.error.message}`);
    return json.data;
  };

  try {
    const admin = (await call('POST', '/auth/login', { email: 'live@automate.test', password: 'Live-test-password-1' })).accessToken;
    await call('POST', '/admin/providers', { kind: 'groq', label: 'live', secret: key }, admin);
    const catalog = await call('POST', '/admin/models/refresh', undefined, admin);
    const ids: string[] = catalog.models.map((m: { id: string }) => m.id);
    const model = process.env.GROQ_MODEL ?? ['openai/gpt-oss-20b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'].find((m) => ids.includes(m));
    if (!model || !ids.includes(model)) throw new Error(`Set GROQ_MODEL to one of: ${ids.join(', ')}`);
    console.log(`Models visible: ${ids.length}. Testing with ${model}.\n`);
    await call('PATCH', '/admin/config', { ai: { chatModel: model } }, admin);

    const user = (await call('POST', '/auth/register', { name: 'Live Driver', email: 'driver@automate.test', password: 'Driver-pass-1234' })).accessToken;
    await call('POST', '/vehicles', { type: 'car', make: 'Toyota', model: 'Corolla', variant: 'GLi', year: 2020, fuelType: 'petrol', odometer: 42000 }, user);
    await call('PATCH', '/users/me/preferences', { location: { latitude: 31.52, longitude: 74.36, label: 'Lahore' } }, user);

    let failed = 0;
    for (const [i, message] of PROMPTS.entries()) {
      try {
        const reply = await call('POST', '/assistant/messages', { message, requestId: `live-request-${i}` }, user);
        console.log(`> ${message}\n  tools: ${reply.tools.map((t: { name: string; ok: boolean }) => `${t.name}${t.ok ? '' : ' (failed)'}`).join(', ') || 'none'}\n  reply: ${reply.text}\n`);
      } catch (error) {
        failed++;
        console.log(`> ${message}\n  ERROR: ${(error as Error).message}\n`);
      }
    }
    console.log(`${PROMPTS.length - failed}/${PROMPTS.length} prompts completed. Review tool choice and language above.`);
    process.exitCode = failed ? 1 : 0;
  } finally {
    await disconnectDb();
    await mongo.stop();
  }
}

main().catch((error: Error) => { console.error(error.message); process.exit(1); });

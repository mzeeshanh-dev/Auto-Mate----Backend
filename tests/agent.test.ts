import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { detectLanguage } from '@/server/modules/agent/language';
import { Credentials } from '@/server/modules/providers/credential.model';
import { splitText } from '@/server/modules/voice/voice.service';
import { addCar, adminToken, call, registerUser, resetDb, startDb, stopDb } from './helpers';

// Groq is mocked at the network boundary: these tests prove our loop, pool and tools, not the model.
beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetDb);
afterEach(() => vi.unstubAllGlobals());

type Reply = { content?: string; calls?: Array<[string, object]> } | Response;
let callId = 0;

function groq(...script: Reply[]) {
  const requests: Array<{ key: string; body: { messages: Array<{ role: string; content: string }>; tools?: unknown[] } }> = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    requests.push({ key: (init.headers as Record<string, string>).authorization!, body: JSON.parse(init.body as string) });
    const next = script.length > 1 ? script.shift()! : script[0]!;
    if (next instanceof Response) return next.clone();
    return Response.json({
      choices: [{ message: { content: next.content ?? null, tool_calls: next.calls?.map(([name, args]) => ({ id: `c${++callId}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) } }],
      usage: { total_tokens: 10 },
    });
  }));
  return requests;
}

async function setup(keys: Array<[string, string]> = [['a', 'org1']]) {
  const admin = await adminToken();
  await call('PATCH', '/admin/config', { token: admin, body: { ai: { chatModel: 'test-model' } } });
  for (const [label, organization] of keys) expect((await call('POST', '/admin/providers', { token: admin, body: { kind: 'groq', label: `key-${label}`, organization, secret: `gsk_secret_${label}` } })).status).toBe(201);
  const user = await registerUser();
  return { admin, token: user.accessToken };
}
const ask = (token: string, message: string, requestId = `req-${Math.random().toString(36).slice(2)}`) =>
  call('POST', '/assistant/messages', { token, body: { message, requestId } });

describe('agent loop', () => {
  it('executes tools against real data and returns a grounded multi-step reply', async () => {
    const { token } = await setup();
    await addCar(token);
    const requests = groq({ calls: [['get_user_vehicles', {}]] }, { calls: [['open_garage_screen', {}]] }, { content: 'Aapki Corolla garage mein hai.' });
    const result = await ask(token, 'Meri gaari dikhao');
    expect(result.status).toBe(200);
    expect(result.data).toMatchObject({ language: 'roman_urdu', text: 'Aapki Corolla garage mein hai.', actions: [{ type: 'navigate', screen: 'Garage' }] });
    expect(result.data.tools.map((t: { name: string; ok: boolean }) => [t.name, t.ok])).toEqual([['get_user_vehicles', true], ['open_garage_screen', true]]);
    expect(requests[1]!.body.messages.at(-1)!.content).toContain('Corolla');
    expect(requests[0]!.body.tools!.length).toBeGreaterThan(40);
    const history = await call('GET', `/conversations/${result.data.conversationId}/messages`, { token });
    expect(history.data).toHaveLength(2);
  });

  it('never repeats a write for a resent request or an identical call', async () => {
    const { token } = await setup();
    await addCar(token);
    const log = ['log_vehicle_wash', { date: '2026-01-01' }] as [string, object];
    groq({ calls: [log, log] }, { content: 'Logged.' });
    const first = await ask(token, 'I washed my car', 'same-request-id');
    const second = await ask(token, 'I washed my car', 'same-request-id');
    expect(second.data.messageId).toBe(first.data.messageId);
    expect((await call('GET', '/wash-history', { token })).data.total).toBe(1);
  });

  it('holds destructive actions until the owner confirms, once', async () => {
    const { token } = await setup();
    const car = (await addCar(token)).data;
    groq({ calls: [['remove_vehicle', { vehicleId: car.id, label: 'Corolla' }]] }, { content: 'Please confirm.' });
    const result = await ask(token, 'delete my car');
    expect((await call('GET', '/vehicles', { token })).data).toHaveLength(1);
    const action = result.data.actions[0];
    const stranger = (await registerUser()).accessToken;
    expect((await call('POST', `/assistant/actions/${action.actionId}/confirm`, { token: stranger })).status).toBe(404);
    expect((await call('POST', `/assistant/actions/${action.actionId}/confirm`, { token })).status).toBe(200);
    expect((await call('POST', `/assistant/actions/${action.actionId}/confirm`, { token })).status).toBe(404);
    expect((await call('GET', '/vehicles', { token })).data).toHaveLength(0);
  });

  it('reports bad arguments and unknown tools to the model, and stops at the step limit', async () => {
    const { token } = await setup();
    const requests = groq({ calls: [['add_fuel_record', { quantity: 'lots' }], ['drop_database', {}]] }, { content: 'I need the quantity.' });
    const result = await ask(token, 'add fuel');
    expect(result.data.tools.every((t: { ok: boolean }) => !t.ok)).toBe(true);
    expect(requests[1]!.body.messages.at(-2)!.content).toContain('Invalid arguments');

    let n = 0;
    const looping = groq({ content: 'x' });
    vi.stubGlobal('fetch', vi.fn(async (_u: string, init: RequestInit) => {
      looping.push({ key: '', body: JSON.parse(init.body as string) });
      const withTools = Boolean(looping.at(-1)!.body.tools);
      return Response.json({ choices: [{ message: withTools
        ? { content: null, tool_calls: [{ id: `l${++n}`, type: 'function', function: { name: 'get_hourly_forecast', arguments: JSON.stringify({ hours: n }) } }] }
        : { content: 'Stopped.' } }], usage: { total_tokens: 1 } });
    }));
    expect((await ask(token, 'loop forever')).data.text).toBe('Stopped.');
    expect(looping.filter((r) => r.body.tools)).toHaveLength(5);
  });

  it('enforces the daily allowance with a reset time', async () => {
    const { admin, token } = await setup();
    await call('PATCH', '/admin/config', { token: admin, body: { ai: { dailyRequests: 1 } } });
    groq({ content: 'Hi' });
    expect((await ask(token, 'hello')).status).toBe(200);
    const blocked = await ask(token, 'hello again');
    expect(blocked.status).toBe(429);
    expect(JSON.stringify(blocked.error)).toContain('resetAt');
  });
});

describe('provider pool', () => {
  const ok = { content: 'ok' };

  it('rotates fairly, including under concurrency', async () => {
    const { token } = await setup([['a', 'org1'], ['b', 'org2']]);
    const requests = groq(ok);
    await ask(token, 'one');
    await ask(token, 'two');
    await Promise.all([ask(token, 'three'), ask(token, 'four')]);
    const count = (k: string) => requests.filter((r) => r.key.endsWith(k)).length;
    expect([count('_a'), count('_b')]).toEqual([2, 2]);
  });

  it('cools down the whole organisation on 429 and does not rotate around it', async () => {
    const { token } = await setup([['a', 'org1'], ['b', 'org1']]);
    const requests = groq(new Response('slow down', { status: 429, headers: { 'retry-after': '120' } }));
    const result = await ask(token, 'hello');
    expect(result.error?.code).toBe('PROVIDER_RATE_LIMITED');
    expect(requests).toHaveLength(1);
    const cooled = await Credentials.find({ cooldownUntil: { $gt: new Date(Date.now() + 100_000) } });
    expect(cooled).toHaveLength(2);
  });

  it('disables an invalid key and fails over to a healthy one', async () => {
    const { token } = await setup([['a', 'org1'], ['b', 'org2']]);
    const requests = groq(new Response('bad key', { status: 401 }), ok);
    expect((await ask(token, 'hello')).data.text).toBe('ok');
    expect(requests).toHaveLength(2);
    expect((await Credentials.findOne({ label: 'key-a' }))?.health).toBe('invalid');
  });

  it('opens the circuit after repeated server errors', async () => {
    const { token } = await setup();
    const requests = groq(new Response('boom', { status: 500 }));
    for (const m of ['1', '2', '3', '4']) await ask(token, m);
    expect(requests).toHaveLength(3);
    expect((await Credentials.findOne({ label: 'key-a' }))?.cooldownUntil).toBeTruthy();
  });
});

describe('language and speech helpers', () => {
  it.each([
    ['Show me my vehicles.', 'english'],
    ['Should I wash my car tomorrow?', 'english'],
    ['Meri bike ka last oil change kab hua tha?', 'roman_urdu'],
    ['کیا کل بارش ہوگی؟', 'urdu'],
    ['Open my garage aur meri bike select karo', 'mixed'],
  ])('detects "%s" as %s', (text, language) => expect(detectLanguage(text)).toBe(language));

  it('splits long speech within the provider limit without losing words', () => {
    const text = 'This is a sentence about your vehicle. '.repeat(20);
    const parts = splitText(text, 200);
    expect(parts.every((p) => p.length <= 200)).toBe(true);
    expect(parts.join(' ').split(/\s+/)).toHaveLength(text.trim().split(/\s+/).length);
  });
});

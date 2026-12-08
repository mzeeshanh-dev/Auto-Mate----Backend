import { randomUUID } from 'node:crypto';
import { ZodError, type z } from 'zod';
import type { Role } from '@/contracts/enums';
import { safeEqual } from './crypto';
import { connectDb } from './db';
import { env } from './env';
import { AppError, forbidden, notFound, unauthorized } from './errors';
import { logger } from './logger';
import { rateLimiter } from './rate-limit';
import { recordError } from './telemetry';
import { ACCESS_COOKIE, readAccessToken, readBearer, readCookie } from './tokens';

export interface Principal { userId: string; role: Role }
export type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
export type Access = 'public' | 'user' | 'admin' | 'super_admin' | 'cron';
/** Resolves a verified token subject to the current account state. */
export type PrincipalResolver = (userId: string) => Promise<Principal>;

export interface Context<B, Q> {
  body: B;
  query: Q;
  params: Record<string, string>;
  principal: Principal;
  request: Request;
  ip: string;
  requestId: string;
}

export interface RouteDefinition<B, Q> {
  method: Method;
  path: string;
  access: Access;
  body?: z.ZodType<B>;
  query?: z.ZodType<Q>;
  /** Requests per window, keyed by user when authenticated, otherwise by IP. */
  limit?: { max: number; windowSeconds: number };
  status?: number;
  handler: (ctx: Context<B, Q>) => Promise<unknown>;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRoute = RouteDefinition<any, any>;
export const route = <B = undefined, Q = Record<string, string>>(definition: RouteDefinition<B, Q>): AnyRoute => definition;

/** Return from a handler to set cookies or send a non-JSON response. */
export class HttpReply {
  constructor(readonly data: unknown, readonly cookies: string[] = [], readonly raw?: Response) {}
}

const MAX_JSON_BYTES = 200_000;

export class Router {
  private readonly compiled: Array<{ route: AnyRoute; pattern: RegExp; keys: string[] }>;

  constructor(routes: AnyRoute[], private readonly resolvePrincipal: PrincipalResolver, private readonly prefix = '/api/v1') {
    // Static segments must win over parameters (`/reminders/due` before `/reminders/:id`).
    const params = (path: string) => path.match(/:/g)?.length ?? 0;
    this.compiled = [...routes]
      .sort((a, b) => params(a.path) - params(b.path))
      .map((definition) => {
        const keys: string[] = [];
        const source = definition.path.replace(/:(\w+)/g, (_m, key: string) => (keys.push(key), '([^/]+)'));
        return { route: definition, keys, pattern: new RegExp(`^${source}/?$`) };
      });
  }

  list(): AnyRoute[] {
    return this.compiled.map((c) => c.route);
  }

  async handle(request: Request): Promise<Response> {
    const requestId = randomUUID();
    const url = new URL(request.url);
    const path = url.pathname.slice(this.prefix.length) || '/';
    const started = Date.now();
    const cors = this.corsHeaders(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      const match = this.match(request.method, path);
      if (!match) throw notFound('Route');
      const definition = match.route;
      await connectDb();
      const principal = await this.authorize(definition.access, request);
      const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
      if (definition.limit) {
        const subject = principal.userId || ip;
        await rateLimiter.consume(`${definition.method}:${definition.path}:${subject}`, definition.limit.max, definition.limit.windowSeconds);
      }
      const query: unknown = Object.fromEntries(url.searchParams);
      const result: unknown = await definition.handler({
        body: definition.body ? definition.body.parse(await this.readJson(request)) : undefined,
        query: definition.query ? definition.query.parse(query) : query,
        params: match.params,
        principal,
        request,
        ip,
        requestId,
      });
      const reply = result instanceof HttpReply ? result : new HttpReply(result);
      const status = definition.status ?? 200;
      const headers = new Headers({ ...cors, 'x-request-id': requestId, 'cache-control': 'no-store' });
      for (const cookie of reply.cookies) headers.append('set-cookie', cookie);
      logger.info('request', { requestId, method: request.method, path, status, ms: Date.now() - started });
      if (reply.raw) {
        reply.raw.headers.forEach((value, name) => headers.set(name, value));
        return new Response(reply.raw.body, { status: reply.raw.status, headers });
      }
      return Response.json({ success: true, data: reply.data ?? null, requestId }, { status, headers });
    } catch (error) {
      return this.fail(error, requestId, cors, path);
    }
  }

  private match(method: string, path: string) {
    for (const entry of this.compiled) {
      if (entry.route.method !== method) continue;
      const found = entry.pattern.exec(path);
      if (!found) continue;
      const params = Object.fromEntries(entry.keys.map((k, i) => [k, decodeURIComponent(found[i + 1] ?? '')]));
      return { route: entry.route, params };
    }
    return undefined;
  }

  private async authorize(access: Access, request: Request): Promise<Principal> {
    const anonymous: Principal = { userId: '', role: 'user' };
    if (access === 'public') return anonymous;
    const bearer = readBearer(request);
    if (access === 'cron') {
      if (!bearer || !safeEqual(bearer, env().CRON_SECRET)) throw unauthorized('Invalid cron secret');
      return anonymous;
    }
    const cookie = readCookie(request, ACCESS_COOKIE);
    if (!bearer && cookie) this.assertSameOrigin(request);
    const token = bearer ?? cookie;
    if (!token) throw unauthorized();
    const { userId } = await readAccessToken(token);
    // The account is re-read so disabling a user or changing a role takes effect immediately.
    const principal = await this.resolvePrincipal(userId);
    if (access === 'admin' && principal.role === 'user') throw forbidden('Administrator access required');
    if (access === 'super_admin' && principal.role !== 'super_admin') throw forbidden('Super administrator access required');
    return principal;
  }

  /** CSRF defence: cookie authentication is browser-only, so writes must come from our own origin. */
  private assertSameOrigin(request: Request): void {
    if (request.method === 'GET') return;
    const origin = request.headers.get('origin');
    const host = request.headers.get('host') ?? new URL(request.url).host;
    if (!origin || new URL(origin).host !== host) throw forbidden('Cross-origin request rejected');
  }

  private async readJson(request: Request): Promise<unknown> {
    const text = await request.text();
    if (text.length > MAX_JSON_BYTES) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
    if (!text) return {};
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AppError(400, 'INVALID_JSON', 'Body is not valid JSON');
    }
  }

  private corsHeaders(request: Request): Record<string, string> {
    const origin = request.headers.get('origin');
    const allowed = (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!origin || !allowed.includes(origin)) return {};
    return {
      'access-control-allow-origin': origin,
      'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'access-control-allow-headers': 'authorization,content-type,idempotency-key',
      vary: 'Origin',
    };
  }

  private fail(error: unknown, requestId: string, cors: Record<string, string>, path: string): Response {
    const failure = this.describe(error);
    if (failure.status >= 500) {
      logger.error('request failed', { requestId, path, error: error as Error });
      void recordError(requestId, path, failure.code, (error as Error).message).catch(() => undefined);
    }
    const { status, ...body } = failure;
    return Response.json({ success: false, error: body, requestId }, { status, headers: { ...cors, 'x-request-id': requestId } });
  }

  private describe(error: unknown): { status: number; code: string; message: string; details?: unknown } {
    if (error instanceof AppError) return { status: error.status, code: error.code, message: error.message, details: error.details };
    if (error instanceof ZodError) {
      const details = error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
      return { status: 422, code: 'VALIDATION_ERROR', message: 'Some fields are invalid', details };
    }
    if ((error as { code?: unknown }).code === 11000) return { status: 409, code: 'CONFLICT', message: 'This record already exists' };
    if ((error as Error).name === 'CastError') return { status: 400, code: 'BAD_REQUEST', message: 'Invalid identifier' };
    return { status: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong' };
  }
}

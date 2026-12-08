import type { ProviderKind } from '@/contracts/enums';
import { decryptSecret } from '@/server/core/crypto';
import { unavailable } from '@/server/core/errors';
import { logger } from '@/server/core/logger';
import { configService, type ConfigService } from '@/server/modules/system/config.service';
import { Credentials, Cursors, ProviderUsage, type CredentialDoc } from './credential.model';
import { ProviderError } from './provider.errors';

export interface Lease { id: string; secret: string; endpoint: string; region: string; organization: string }
export interface CallOutcome<T> { value: T; tokens?: number; rateLimit?: Record<string, string> }

const MAX_ATTEMPTS = 3;
export const credentialContext = (kind: ProviderKind) => `provider:${kind}`;

/**
 * Health-aware round robin over configured credentials. The cursor is an atomic MongoDB
 * increment, so concurrent serverless instances never hand out the same turn twice.
 * Rate limits are applied to the whole organisation: sibling keys are never used to get around them.
 */
export class ProviderPool {
  constructor(private readonly kind: ProviderKind, private readonly config: ConfigService = configService) {}

  async hasCredentials(): Promise<boolean> {
    return Boolean(await Credentials.exists({ kind: this.kind, active: true }));
  }

  async execute<T>(call: (lease: Lease) => Promise<CallOutcome<T>>): Promise<T> {
    const tried: string[] = [];
    const limitedOrganizations = new Set<string>();
    let lastError: ProviderError | undefined;

    while (tried.length < MAX_ATTEMPTS) {
      const credential = await this.select(tried);
      if (!credential) break;
      tried.push(String(credential._id));
      const started = Date.now();
      try {
        const outcome = await call(this.lease(credential));
        await this.recordSuccess(credential, Date.now() - started, outcome);
        return outcome.value;
      } catch (error) {
        if (!(error instanceof ProviderError)) throw error;
        lastError = error;
        await this.recordFailure(credential, error, Date.now() - started);
        // A malformed request fails the same way on every key.
        if (error.kind === 'client') throw error;
        if (error.kind === 'rate_limit') {
          limitedOrganizations.add(credential.organization);
          if (!(await this.config.get()).providers.crossOrgFailover) break;
        }
      }
    }
    logger.warn('provider pool exhausted', { kind: this.kind, attempts: tried.length, limited: [...limitedOrganizations] });
    throw this.exhausted(lastError);
  }

  async select(exclude: string[] = []): Promise<CredentialDoc | null> {
    const eligible = await Credentials.find({
      kind: this.kind,
      active: true,
      health: { $ne: 'invalid' },
      _id: { $nin: exclude },
      $or: [{ cooldownUntil: null }, { cooldownUntil: { $lte: new Date() } }],
    }).select('+secretCipher').sort({ _id: 1 }).lean<CredentialDoc[]>();
    if (!eligible.length) return null;
    const bump = () => Cursors.findOneAndUpdate({ key: this.kind }, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' });
    const cursor = await bump().catch(() => bump());
    return eligible[(cursor!.value - 1) % eligible.length]!;
  }

  lease(credential: CredentialDoc): Lease {
    return {
      id: String(credential._id),
      secret: decryptSecret(credential.secretCipher, credentialContext(this.kind)),
      endpoint: credential.endpoint, region: credential.region, organization: credential.organization,
    };
  }

  async recordSuccess(credential: CredentialDoc, latencyMs: number, outcome: Omit<CallOutcome<unknown>, 'value'> = {}): Promise<void> {
    const tokens = outcome.tokens ?? 0;
    await Promise.all([
      Credentials.updateOne({ _id: credential._id }, {
        $set: { health: 'healthy', consecutiveFailures: 0, cooldownUntil: null, lastSuccessAt: new Date(), ...(outcome.rateLimit && { rateLimit: outcome.rateLimit }) },
        $inc: { requestCount: 1, totalLatencyMs: latencyMs, totalTokens: tokens },
      }),
      ProviderUsage.create({ credentialId: String(credential._id), kind: this.kind, ok: true, status: 200, latencyMs, tokens }),
    ]);
  }

  async recordFailure(credential: CredentialDoc, error: ProviderError, latencyMs: number): Promise<void> {
    const settings = (await this.config.get()).providers;
    const failures = credential.consecutiveFailures + (error.kind === 'client' ? 0 : 1);
    const set: Partial<CredentialDoc> = { lastFailureAt: new Date(), lastError: error.message.slice(0, 300), consecutiveFailures: failures };

    if (error.kind === 'auth') set.health = 'invalid';
    if (error.kind === 'transient') {
      set.health = 'degraded';
      if (failures >= settings.failureThreshold) {
        // Circuit opens with exponential back-off; the next success closes it.
        const backoff = settings.circuitCooldownSeconds * 2 ** Math.min(failures - settings.failureThreshold, 4);
        set.cooldownUntil = new Date(Date.now() + backoff * 1000);
      }
    }
    await Credentials.updateOne({ _id: credential._id }, { $set: set, $inc: { requestCount: 1, failureCount: 1, totalLatencyMs: latencyMs } });
    if (error.kind === 'rate_limit') {
      const seconds = error.retryAfterSeconds ?? settings.rateLimitCooldownSeconds;
      await Credentials.updateMany({ kind: this.kind, organization: credential.organization }, { cooldownUntil: new Date(Date.now() + seconds * 1000) });
    }
    await ProviderUsage.create({ credentialId: String(credential._id), kind: this.kind, ok: false, status: error.status, latencyMs, tokens: 0 });
  }

  private exhausted(error?: ProviderError) {
    if (error?.kind === 'rate_limit') return unavailable('PROVIDER_RATE_LIMITED', 'The service is at its usage limit. Please try again shortly.');
    return unavailable('PROVIDER_UNAVAILABLE', error ? 'The external service is unavailable right now.' : 'No active provider is configured. Add or enable one in the admin panel.');
  }
}

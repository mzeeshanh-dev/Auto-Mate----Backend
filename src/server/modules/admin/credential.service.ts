import type { CredentialInput, CredentialPatch, CredentialView } from '@/contracts/admin';
import type { ProviderKind } from '@/contracts/enums';
import { encryptSecret, maskSecret } from '@/server/core/crypto';
import { notFound } from '@/server/core/errors';
import { audit } from '@/server/core/telemetry';
import { GroqClient } from '@/server/modules/ai/groq.client';
import { Credentials, type CredentialDoc } from '@/server/modules/providers/credential.model';
import { credentialContext, ProviderPool, type Lease } from '@/server/modules/providers/provider-pool';
import { ProviderError, providerFetch } from '@/server/modules/providers/provider.errors';
import { configService } from '@/server/modules/system/config.service';
import { OpenMeteoClient } from '@/server/modules/weather/open-meteo.client';

type Probe = (lease: Lease, timeoutMs: number) => Promise<string>;

/** One safe, read-only request per provider type. Add a probe here to support a new provider. */
const PROBES: Record<ProviderKind, Probe> = {
  groq: async (lease, timeout) => `${(await new GroqClient().listModels(lease.secret, timeout)).length} models visible`,
  openmeteo: async (lease, timeout) => {
    await new OpenMeteoClient().forecast({ latitude: 31.52, longitude: 74.36 }, timeout, { endpoint: lease.endpoint, apiKey: lease.secret });
    return 'Forecast received';
  },
  azure_speech: async (lease, timeout) => {
    const response = await providerFetch(`https://${lease.region}.tts.speech.microsoft.com/cognitiveservices/voices/list`, { headers: { 'ocp-apim-subscription-key': lease.secret } }, timeout, 'Azure Speech');
    return `${((await response.json()) as unknown[]).length} voices visible`;
  },
};

export class CredentialService {
  async list(): Promise<CredentialView[]> {
    return (await Credentials.find().sort({ kind: 1, createdAt: 1 }).lean<CredentialDoc[]>()).map((c) => this.present(c));
  }

  async create(actorId: string, input: CredentialInput): Promise<CredentialView> {
    const { secret, ...fields } = input;
    const doc = await Credentials.create({ ...fields, secretCipher: encryptSecret(secret, credentialContext(input.kind)), masked: maskSecret(secret) });
    await audit(actorId, 'credential.create', String(doc._id), { kind: input.kind, label: input.label });
    return this.require(String(doc._id));
  }

  async update(actorId: string, id: string, patch: CredentialPatch): Promise<CredentialView> {
    const current = await this.require(id);
    const { secret, ...fields } = patch;
    await Credentials.updateOne({ _id: id }, {
      ...fields,
      ...(secret && { secretCipher: encryptSecret(secret, credentialContext(current.kind)), masked: maskSecret(secret) }),
      // A replaced or re-enabled credential gets a fresh chance.
      ...((secret || patch.active) && { health: 'unknown', consecutiveFailures: 0, cooldownUntil: null }),
    });
    await audit(actorId, 'credential.update', id, { ...fields, secretReplaced: Boolean(secret) });
    return this.require(id);
  }

  async remove(actorId: string, id: string): Promise<void> {
    const current = await this.require(id);
    await Credentials.deleteOne({ _id: id });
    await audit(actorId, 'credential.delete', id, { label: current.label });
  }

  async test(actorId: string, id: string) {
    const doc = await Credentials.findById(id).select('+secretCipher').lean<CredentialDoc>();
    if (!doc) throw notFound('Credential');
    const pool = new ProviderPool(doc.kind);
    const { requestTimeoutMs } = (await configService.get()).ai;
    const started = Date.now();
    await audit(actorId, 'credential.test', id);
    try {
      const detail = await PROBES[doc.kind](pool.lease(doc), requestTimeoutMs);
      await pool.recordSuccess(doc, Date.now() - started);
      return { ok: true, detail, latencyMs: Date.now() - started };
    } catch (error) {
      if (!(error instanceof ProviderError)) throw error;
      await pool.recordFailure(doc, error, Date.now() - started);
      return { ok: false, detail: error.message, latencyMs: Date.now() - started };
    }
  }

  private async require(id: string): Promise<CredentialView> {
    const doc = await Credentials.findById(id).lean<CredentialDoc>();
    if (!doc) throw notFound('Credential');
    return this.present(doc);
  }

  /** Whitelisted fields only: the ciphertext can never leave the server. */
  private present(c: CredentialDoc): CredentialView {
    const iso = (d?: Date | null) => d?.toISOString() ?? null;
    return {
      id: String(c._id), kind: c.kind, label: c.label, masked: c.masked, organization: c.organization, endpoint: c.endpoint, region: c.region,
      active: c.active, health: c.health, cooldownUntil: c.cooldownUntil && c.cooldownUntil > new Date() ? iso(c.cooldownUntil) : null,
      requestCount: c.requestCount, failureCount: c.failureCount, averageLatencyMs: c.requestCount ? Math.round(c.totalLatencyMs / c.requestCount) : 0,
      totalTokens: c.totalTokens, lastSuccessAt: iso(c.lastSuccessAt), lastFailureAt: iso(c.lastFailureAt), lastError: c.lastError ?? null, rateLimit: c.rateLimit ?? null,
    };
  }
}

export const credentialService = new CredentialService();

import type { Types } from 'mongoose';
import { PROVIDER_KINDS, type ProviderKind } from '@/contracts/enums';
import { defineModel, mixed, ttlDays } from '@/server/core/model';

export interface CredentialDoc {
  _id: Types.ObjectId;
  kind: ProviderKind;
  label: string;
  secretCipher: string;
  masked: string;
  organization: string;
  endpoint: string;
  region: string;
  active: boolean;
  health: 'unknown' | 'healthy' | 'degraded' | 'invalid';
  cooldownUntil: Date | null;
  consecutiveFailures: number;
  requestCount: number;
  failureCount: number;
  totalLatencyMs: number;
  totalTokens: number;
  lastSuccessAt?: Date;
  lastFailureAt?: Date;
  lastError?: string;
  rateLimit?: Record<string, string>;
}

export const Credentials = defineModel<CredentialDoc>(
  'ProviderCredential',
  {
    kind: { type: String, enum: PROVIDER_KINDS, required: true },
    label: { type: String, required: true },
    secretCipher: { type: String, required: true, select: false },
    masked: String,
    organization: { type: String, default: 'default' },
    endpoint: { type: String, default: '' },
    region: { type: String, default: '' },
    active: { type: Boolean, default: true },
    health: { type: String, default: 'unknown' },
    cooldownUntil: { type: Date, default: null },
    consecutiveFailures: { type: Number, default: 0 },
    requestCount: { type: Number, default: 0 },
    failureCount: { type: Number, default: 0 },
    totalLatencyMs: { type: Number, default: 0 },
    totalTokens: { type: Number, default: 0 },
    lastSuccessAt: Date,
    lastFailureAt: Date,
    lastError: String,
    rateLimit: mixed,
  },
  [[{ kind: 1, active: 1 }], [{ kind: 1, label: 1 }, { unique: true }]],
);

export interface UsageDoc { credentialId: string; kind: ProviderKind; ok: boolean; status: number; latencyMs: number; tokens: number; createdAt: Date }
export const ProviderUsage = defineModel<UsageDoc>(
  'ProviderUsage',
  { credentialId: String, kind: String, ok: Boolean, status: Number, latencyMs: Number, tokens: Number },
  [[{ kind: 1, createdAt: -1 }], ttlDays(90)],
);

export const Cursors = defineModel<{ key: string; value: number }>('RoundRobinCursor', {
  key: { type: String, required: true, unique: true },
  value: { type: Number, default: 0 },
});

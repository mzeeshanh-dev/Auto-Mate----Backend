import { z } from 'zod';
import { pagination } from './common';
import { PROVIDER_KINDS, ROLES } from './enums';

const fields = z.object({
  label: z.string().trim().min(2).max(50),
  secret: z.string().trim().min(8).max(300),
  /** Credentials that share a provider account must share this value: they share one quota. */
  organization: z.string().trim().min(1).max(60).default('default'),
  /** Open-Meteo customer endpoint. Restricted to Open-Meteo hosts to prevent request forgery. */
  endpoint: z.union([z.literal(''), z.url().refine((u) => /^https:\/\/([a-z0-9-]+\.)*open-meteo\.com\//.test(u), 'Must be an https open-meteo.com URL')]).default(''),
  region: z.string().trim().max(30).regex(/^[a-z0-9]*$/, 'Lowercase letters and numbers only').default(''),
});

export const credentialInput = fields.extend({ kind: z.enum(PROVIDER_KINDS) }).superRefine((v, ctx) => {
  if (v.kind === 'azure_speech' && !v.region) ctx.addIssue({ code: 'custom', path: ['region'], message: 'Azure needs a region' });
  if (v.kind === 'openmeteo' && !v.endpoint) ctx.addIssue({ code: 'custom', path: ['endpoint'], message: 'Enter your customer endpoint' });
});
export const credentialPatch = z.object({
  label: fields.shape.label.optional(), secret: fields.shape.secret.optional(), organization: z.string().trim().min(1).max(60).optional(),
  active: z.boolean().optional(),
});

export const userQuery = pagination.extend({ search: z.string().max(80).optional(), status: z.enum(['active', 'disabled']).optional() });
export const userPatch = z.object({ status: z.enum(['active', 'disabled']).optional(), role: z.enum(ROLES).optional() });
export const rangeQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(30) });
export const voiceTestInput = z.object({ language: z.enum(['english', 'urdu']), gender: z.enum(['male', 'female']) });

export type CredentialInput = z.infer<typeof credentialInput>;
export type CredentialPatch = z.infer<typeof credentialPatch>;

export interface CredentialView {
  id: string; kind: (typeof PROVIDER_KINDS)[number]; label: string; masked: string; organization: string; endpoint: string; region: string;
  active: boolean; health: string; cooldownUntil: string | null; requestCount: number; failureCount: number; averageLatencyMs: number;
  totalTokens: number; lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null; rateLimit: Record<string, string> | null;
}
export interface Slice { label: string; value: number }
export interface Overview {
  totals: Record<string, number>; vehiclesByType: Slice[]; providers: { kind: string; total: number; healthy: number }[];
  topTools: Slice[]; recentErrors: { path: string; code: string; message: string; at: string }[];
}
export interface Timeseries { days: string[]; series: Record<'signups' | 'activeUsers' | 'aiSuccess' | 'aiFailed' | 'tokens' | 'providerCalls' | 'notifications', number[]> }
export interface Demographics { country: Slice[]; city: Slice[]; ageGroup: Slice[]; gender: Slice[]; language: Slice[]; vehicleType: Slice[]; vehicleMake: Slice[] }

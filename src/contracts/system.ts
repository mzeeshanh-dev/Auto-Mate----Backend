import { z } from 'zod';

const int = (min: number, max: number, fallback: number) => z.number().int().min(min).max(max).default(fallback);
const num = (min: number, max: number, fallback: number) => z.number().min(min).max(max).default(fallback);

/** Every operator-tunable setting. Editable in the admin panel; the defaults live only here. */
export const systemConfig = z.object({
  features: z.object({
    ai: z.boolean().default(true), voice: z.boolean().default(true), places: z.boolean().default(true),
    registration: z.boolean().default(true), vehicle3d: z.boolean().default(false),
  }).prefault({}),
  ai: z.object({
    chatModel: z.string().max(100).default(''),
    secondaryModel: z.string().max(100).default(''),
    sttModel: z.string().max(100).default('whisper-large-v3-turbo'),
    allowedModels: z.array(z.string().max(100)).max(50).default([]),
    dailyRequests: int(0, 10_000, 50),
    dailyTokens: int(0, 10_000_000, 100_000),
    dailyVoiceRequests: int(0, 10_000, 30),
    dailyAudioSeconds: int(0, 100_000, 600),
    maxConcurrent: int(1, 5, 2),
    maxSteps: int(1, 10, 5),
    maxResponseTokens: int(64, 4096, 700),
    requestTimeoutMs: int(2000, 60_000, 20_000),
    totalTimeoutMs: int(5000, 55_000, 45_000),
    toolTimeoutMs: int(1000, 30_000, 10_000),
    historyMessages: int(2, 40, 12),
    disabledTools: z.array(z.string().max(60)).max(80).default([]),
  }).prefault({}),
  providers: z.object({
    rateLimitCooldownSeconds: int(5, 3600, 60),
    failureThreshold: int(1, 20, 3),
    circuitCooldownSeconds: int(5, 3600, 120),
    /** Off by default: only enable when each organisation is independently authorised. */
    crossOrgFailover: z.boolean().default(false),
  }).prefault({}),
  tts: z.object({
    english: z.object({ enabled: z.boolean().default(true), model: z.string().default('canopylabs/orpheus-v1-english'), female: z.string().default('hannah'), male: z.string().default('troy') }).prefault({}),
    urdu: z.object({ enabled: z.boolean().default(true), female: z.string().default('ur-PK-UzmaNeural'), male: z.string().default('ur-PK-AsadNeural') }).prefault({}),
  }).prefault({}),
  weather: z.object({
    publicEndpointEnabled: z.boolean().default(true),
    cacheMinutes: int(5, 360, 30),
    staleMaxHours: int(1, 48, 12),
    timeoutMs: int(1000, 20_000, 8000),
    publicDailyLimit: int(100, 10_000, 9000),
  }).prefault({}),
  wash: z.object({
    rainProbabilityGood: num(0, 100, 25),
    rainProbabilityBad: num(0, 100, 55),
    precipitationMm: num(0, 20, 0.5),
    windKmh: num(5, 120, 35),
    dryHoursGood: int(6, 72, 36),
    dryHoursSoon: int(3, 48, 18),
    washDurationHours: int(1, 4, 1),
  }).prefault({}),
});
export type SystemConfig = z.infer<typeof systemConfig>;

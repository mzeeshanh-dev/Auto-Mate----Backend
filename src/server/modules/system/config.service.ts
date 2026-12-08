import { systemConfig, type SystemConfig } from '@/contracts/system';
import { defineModel, mixed } from '@/server/core/model';
import { audit } from '@/server/core/telemetry';

const Settings = defineModel<{ key: string; value: Record<string, unknown> }>('SystemConfiguration', {
  key: { type: String, required: true, unique: true },
  value: { type: mixed, default: {} },
});

const CACHE_MS = 15_000;
type Tree = Record<string, unknown>;
const isTree = (v: unknown): v is Tree => typeof v === 'object' && v !== null && !Array.isArray(v);

function merge(base: Tree, patch: Tree): Tree {
  const out: Tree = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = out[key];
    out[key] = isTree(current) && isTree(value) ? merge(current, value) : value;
  }
  return out;
}

export class ConfigService {
  private cache?: { at: number; value: SystemConfig };

  async get(): Promise<SystemConfig> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.value;
    const stored = await Settings.findOne({ key: 'system' }).lean();
    const value = systemConfig.parse(stored?.value ?? {});
    this.cache = { at: Date.now(), value };
    return value;
  }

  /** Merges a partial change, validates the whole result, then persists and audits it. */
  async update(actorId: string, patch: Tree): Promise<SystemConfig> {
    this.invalidate();
    const value = systemConfig.parse(merge((await this.get()) as unknown as Tree, patch));
    await Settings.updateOne({ key: 'system' }, { value }, { upsert: true });
    await audit(actorId, 'config.update', 'system', patch);
    this.invalidate();
    return value;
  }

  invalidate(): void {
    this.cache = undefined;
  }
}

export const configService = new ConfigService();

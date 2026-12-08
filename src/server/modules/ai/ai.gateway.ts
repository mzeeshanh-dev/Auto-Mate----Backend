import { unavailable } from '@/server/core/errors';
import { defineModel, mixed } from '@/server/core/model';
import { ProviderPool } from '@/server/modules/providers/provider-pool';
import { configService, type ConfigService } from '@/server/modules/system/config.service';
import { GroqClient, type ChatRequest, type ChatResult, type GroqModel } from './groq.client';

/** The only contract the agent depends on, so tests and other vendors can stand in for Groq. */
export interface ChatModel {
  chat(request: Omit<ChatRequest, 'model'>, purpose?: 'chat' | 'secondary'): Promise<ChatResult>;
}

interface CatalogDoc { key: string; models: GroqModel[]; fetchedAt: Date }
export const ModelCatalog = defineModel<CatalogDoc>('ModelCatalogCache', { key: { type: String, unique: true }, models: mixed, fetchedAt: Date });

export class GroqGateway implements ChatModel {
  constructor(
    readonly client = new GroqClient(),
    readonly pool = new ProviderPool('groq'),
    private readonly config: ConfigService = configService,
  ) {}

  async chat(request: Omit<ChatRequest, 'model'>, purpose: 'chat' | 'secondary' = 'chat'): Promise<ChatResult> {
    const { ai } = await this.config.get();
    const model = await this.resolveModel(purpose);
    return this.pool.execute(async (lease) => {
      const value = await this.client.chat(lease.secret, { ...request, model }, ai.requestTimeoutMs);
      return { value, tokens: value.tokens, rateLimit: value.rateLimit };
    });
  }

  /** Only an administrator-chosen model is ever used; there is no automatic fallback to another one. */
  async resolveModel(purpose: 'chat' | 'secondary'): Promise<string> {
    const { ai } = await this.config.get();
    const model = (purpose === 'secondary' && ai.secondaryModel) || ai.chatModel;
    if (!model) throw unavailable('AI_NOT_CONFIGURED', 'No AI model has been selected. An administrator needs to choose one.');
    if (ai.allowedModels.length && !ai.allowedModels.includes(model)) throw unavailable('MODEL_NOT_ALLOWED', 'The selected model is not in the allow-list');
    const catalog = await ModelCatalog.findOne({ key: 'groq' }).lean<CatalogDoc>();
    if (catalog && !catalog.models.some((m) => m.id === model && m.active !== false)) {
      throw unavailable('MODEL_UNAVAILABLE', `Model ${model} is no longer available from Groq. Choose another in the admin panel.`);
    }
    return model;
  }

  async refreshModels(): Promise<CatalogDoc> {
    const { ai } = await this.config.get();
    const models = await this.pool.execute(async (lease) => ({ value: await this.client.listModels(lease.secret, ai.requestTimeoutMs) }));
    await ModelCatalog.updateOne({ key: 'groq' }, { models, fetchedAt: new Date() }, { upsert: true });
    return { key: 'groq', models, fetchedAt: new Date() };
  }

  catalog() {
    return ModelCatalog.findOne({ key: 'groq' }).lean<CatalogDoc>();
  }
}

export const groqGateway = new GroqGateway();

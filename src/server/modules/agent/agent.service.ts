import type { AssistantMessageInput, AssistantReply } from '@/contracts/assistant';
import { AppError, conflict, forbidden } from '@/server/core/errors';
import { track } from '@/server/core/telemetry';
import { groqGateway, type ChatModel } from '@/server/modules/ai/ai.gateway';
import { quotaService, type QuotaService } from '@/server/modules/ai/quota.service';
import { configService, type ConfigService } from '@/server/modules/system/config.service';
import { userService } from '@/server/modules/users/user.service';
import { vehicleService } from '@/server/modules/vehicles/vehicle.service';
import { AgentLoop } from './agent-loop';
import { Executions } from './agent.models';
import { conversationService, type ConversationService } from './conversation.service';
import { detectLanguage } from './language';
import { systemPrompt } from './prompt';
import { toolExecutor, type ToolExecutor } from './tool-executor';
import { toolRegistry, type ToolRegistry } from './tools/registry';
import type { ToolContext } from './tools/tool';

export interface AgentDependencies {
  model: ChatModel; executor: ToolExecutor; registry: ToolRegistry; conversations: ConversationService; quota: QuotaService; config: ConfigService;
}

export class AgentService {
  constructor(private readonly deps: AgentDependencies) {}

  async handle(userId: string, input: AssistantMessageInput): Promise<AssistantReply> {
    const config = await this.deps.config.get();
    if (!config.features.ai) throw forbidden('The assistant is currently turned off');

    const previous = await Executions.findOne({ userId, requestId: input.requestId }).lean();
    if (previous?.reply) return previous.reply;
    if (previous) throw conflict(previous.status === 'running' ? 'This request is still being processed' : 'This request failed; send it again as a new message');

    await this.deps.quota.assertAvailable(userId, 'requests');
    await this.deps.quota.assertAvailable(userId, 'tokens');
    return this.deps.quota.withSlot(userId, () => this.process(userId, input));
  }

  /** Executes a destructive action the user approved on screen. */
  async confirm(userId: string, actionId: string) {
    const [user, config] = await Promise.all([userService.get(userId), this.deps.config.get()]);
    return this.deps.executor.confirm(actionId, { userId, timezone: user.timezone, actions: [] }, config.ai.disabledTools);
  }

  private async process(userId: string, input: AssistantMessageInput): Promise<AssistantReply> {
    const started = Date.now();
    const { ai } = await this.deps.config.get();
    // The unique (userId, requestId) index makes a duplicate submission fail here, before any tool runs.
    const execution = await Executions.create({ userId, requestId: input.requestId, status: 'running', steps: 0, tokens: 0, latencyMs: 0 });
    try {
      const user = await userService.get(userId);
      const detected = detectLanguage(input.message);
      const language = user.preferences.language === 'auto' ? detected : user.preferences.language;
      const vehicleId = input.vehicleId ?? user.activeVehicleId ?? undefined;
      const vehicle = vehicleId ? await vehicleService.require(userId, vehicleId) : null;
      const conversation = await this.deps.conversations.open(userId, input.conversationId, input.message);
      const history = await this.deps.conversations.context(conversation.id, conversation.doc, ai.historyMessages, this.deps.model);
      await this.deps.conversations.append(userId, conversation.id, 'user', input.message);
      await this.deps.quota.record(userId, 'requests');

      const context: ToolContext = { userId, vehicleId, location: input.location, timezone: user.timezone, actions: [] };
      const prompt = systemPrompt({ userName: user.name, timezone: user.timezone, language, vehicle, summary: history.summary, hasLocation: Boolean(input.location), now: new Date() });
      const result = await new AgentLoop(this.deps.model, this.deps.executor).run(
        [{ role: 'system', content: prompt }, ...history.turns, { role: 'user', content: input.message }],
        this.deps.registry.schemas(ai.disabledTools),
        { context, executionId: String(execution._id), disabled: ai.disabledTools, timeoutMs: ai.toolTimeoutMs },
        { maxSteps: ai.maxSteps, maxTokens: ai.maxResponseTokens, totalTimeoutMs: ai.totalTimeoutMs },
      );
      await this.deps.quota.record(userId, 'tokens', result.tokens);

      const text = result.text.trim() || 'Sorry, I could not produce an answer. Please try again.';
      const messageId = await this.deps.conversations.append(userId, conversation.id, 'assistant', text, result.traces);
      const quota = await this.deps.quota.status(userId, 'requests');
      const reply: AssistantReply = { conversationId: conversation.id, messageId, text, language, actions: context.actions, tools: result.traces, quota };
      await Executions.updateOne({ _id: execution._id }, { status: 'completed', reply, language, steps: result.steps, tokens: result.tokens, latencyMs: Date.now() - started });
      await track(userId, 'assistant.message', { language, tools: result.traces.map((t) => t.name) });
      return reply;
    } catch (error) {
      await Executions.updateOne({ _id: execution._id }, { status: 'failed', errorCode: error instanceof AppError ? error.code : 'INTERNAL_ERROR', latencyMs: Date.now() - started });
      throw error;
    }
  }
}

export const agentService = new AgentService({
  model: groqGateway, executor: toolExecutor, registry: toolRegistry, conversations: conversationService, quota: quotaService, config: configService,
});

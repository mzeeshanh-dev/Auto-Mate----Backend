import { ZodError } from 'zod';
import type { ToolTrace } from '@/contracts/assistant';
import { AppError, badRequest, notFound } from '@/server/core/errors';
import { logger } from '@/server/core/logger';
import { PendingActions, ToolExecutions } from './agent.models';
import { toolRegistry, type ToolRegistry } from './tools/registry';
import type { Tool, ToolContext } from './tools/tool';

const CONFIRM_TTL_MS = 10 * 60_000;
const MAX_RESULT_CHARS = 6000;

export interface ExecutionScope { context: ToolContext; executionId: string; disabled: string[]; timeoutMs: number }
export interface ToolOutcome { payload: string; trace: ToolTrace; effect: Tool['effect'] }

export class ToolExecutor {
  constructor(private readonly registry: ToolRegistry = toolRegistry) {}

  isReadOnly(name: string): boolean {
    return this.registry.get(name)?.effect === 'read';
  }

  /** Never throws: every failure becomes a structured result the model can explain honestly. */
  async execute(name: string, rawArgs: string, scope: ExecutionScope): Promise<ToolOutcome> {
    const started = Date.now();
    const tool = this.registry.get(name, scope.disabled);
    const done = (ok: boolean, result: unknown, summary: string): ToolOutcome => ({
      payload: this.serialise(ok ? { ok, data: result } : { ok, error: result }),
      trace: { name, ok, ms: Date.now() - started, summary },
      effect: tool?.effect ?? 'read',
    });
    if (!tool) return done(false, 'This tool does not exist or is disabled', 'unknown tool');

    let outcome: ToolOutcome;
    try {
      const args = tool.input.parse(rawArgs.trim() ? JSON.parse(rawArgs) : {});
      if (tool.effect === 'destructive') {
        await this.requestConfirmation(tool, args, scope.context);
        outcome = done(true, { status: 'awaiting_user_confirmation', note: 'Not done yet. Ask the user to confirm on screen.' }, 'awaiting confirmation');
      } else {
        outcome = done(true, await this.withTimeout(tool.run(scope.context, args), scope.timeoutMs), 'completed');
      }
    } catch (error) {
      outcome = done(false, this.explain(error), 'failed');
    }
    await ToolExecutions.create({
      userId: scope.context.userId, executionId: scope.executionId, tool: name, effect: tool.effect, ok: outcome.trace.ok,
      ms: outcome.trace.ms, ...(!outcome.trace.ok && { error: outcome.payload.slice(0, 300) }),
    });
    return outcome;
  }

  /** Runs a previously proposed destructive action, exactly once, for the user who owns it. */
  async confirm(actionId: string, context: ToolContext, disabled: string[]) {
    const action = await PendingActions.findOneAndUpdate(
      { _id: actionId, userId: context.userId, status: 'pending', expiresAt: { $gt: new Date() } },
      { status: 'done' },
    );
    if (!action) throw notFound('Pending action');
    const tool = this.registry.get(action.tool, disabled);
    if (!tool) throw badRequest('This action is no longer available');
    const result = await tool.run(context, tool.input.parse(action.args));
    await ToolExecutions.create({ userId: context.userId, executionId: 'confirmation', tool: tool.name, effect: tool.effect, ok: true, ms: 0 });
    return { tool: tool.name, result };
  }

  private async requestConfirmation(tool: Tool, args: unknown, context: ToolContext) {
    const summary = tool.confirmation(args);
    const action = await PendingActions.create({ userId: context.userId, tool: tool.name, args, summary, expiresAt: new Date(Date.now() + CONFIRM_TTL_MS) });
    context.actions.push({ type: 'confirm', actionId: String(action._id), summary });
  }

  private withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AppError(504, 'TOOL_TIMEOUT', 'The action took too long; its outcome is unknown')), ms); });
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
  }

  private explain(error: unknown): string {
    if (error instanceof SyntaxError) return 'Arguments were not valid JSON';
    if (error instanceof ZodError) return `Invalid arguments: ${error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`;
    if (error instanceof AppError) return error.message;
    if ((error as Error).name === 'CastError') return 'Invalid id. Look the id up first.';
    logger.error('tool crashed', { error: error as Error });
    return 'The action failed because of an internal error';
  }

  private serialise(value: unknown): string {
    const text = JSON.stringify(value) ?? 'null';
    return text.length <= MAX_RESULT_CHARS ? text : JSON.stringify({ ok: true, truncated: true, data: text.slice(0, MAX_RESULT_CHARS) });
  }
}

export const toolExecutor = new ToolExecutor();

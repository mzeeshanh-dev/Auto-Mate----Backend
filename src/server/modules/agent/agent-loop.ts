import type { ToolTrace } from '@/contracts/assistant';
import type { ChatModel } from '@/server/modules/ai/ai.gateway';
import type { ChatTurn, ToolCall, ToolSchema } from '@/server/modules/ai/groq.client';
import type { ExecutionScope, ToolExecutor, ToolOutcome } from './tool-executor';

export interface LoopLimits { maxSteps: number; maxTokens: number; totalTimeoutMs: number }
export interface LoopResult { text: string; traces: ToolTrace[]; steps: number; tokens: number }

const OUT_OF_STEPS = 'Stop calling tools now. Answer using only the results above and say plainly what could not be completed.';

/** The server-controlled tool loop: bounded in steps and time, with duplicate calls suppressed. */
export class AgentLoop {
  constructor(private readonly model: ChatModel, private readonly executor: ToolExecutor) {}

  async run(messages: ChatTurn[], tools: ToolSchema[], scope: ExecutionScope, limits: LoopLimits): Promise<LoopResult> {
    const deadline = Date.now() + limits.totalTimeoutMs;
    const seen = new Map<string, ToolOutcome>();
    const traces: ToolTrace[] = [];
    let tokens = 0;
    let steps = 0;
    let repeats = 0;

    while (steps < limits.maxSteps && Date.now() < deadline && repeats < 2) {
      const reply = await this.model.chat({ messages, tools, maxTokens: limits.maxTokens });
      tokens += reply.tokens;
      steps += 1;
      if (!reply.toolCalls.length) return { text: reply.content, traces, steps, tokens };

      messages.push({ role: 'assistant', content: reply.content || null, tool_calls: reply.toolCalls });
      const outcomes = await this.runCalls(reply.toolCalls, scope, seen);
      outcomes.forEach(({ outcome, repeated }, i) => {
        if (repeated) repeats += 1;
        else traces.push(outcome.trace);
        messages.push({ role: 'tool', tool_call_id: reply.toolCalls[i]!.id, content: outcome.payload });
      });
    }

    const final = await this.model.chat({ messages: [...messages, { role: 'system', content: OUT_OF_STEPS }], maxTokens: limits.maxTokens });
    return { text: final.content, traces, steps, tokens: tokens + final.tokens };
  }

  /** Independent read-only calls run in parallel; anything that writes runs one at a time, in order. */
  private async runCalls(calls: ToolCall[], scope: ExecutionScope, seen: Map<string, ToolOutcome>) {
    const run = async (call: ToolCall) => {
      const signature = `${call.function.name}:${this.canonical(call.function.arguments)}`;
      const previous = seen.get(signature);
      if (previous) return { outcome: previous, repeated: true };
      const outcome = await this.executor.execute(call.function.name, call.function.arguments, scope);
      seen.set(signature, outcome);
      // A write changes the data, so earlier reads are no longer current.
      if (outcome.effect !== 'read') for (const [key, value] of seen) if (value.effect === 'read') seen.delete(key);
      return { outcome, repeated: false };
    };
    if (calls.every((c) => this.executor.isReadOnly(c.function.name))) {
      const unique = new Map<string, ReturnType<typeof run>>();
      return Promise.all(calls.map((c) => {
        const key = `${c.function.name}:${this.canonical(c.function.arguments)}`;
        const existing = unique.get(key);
        if (existing) return existing.then((r) => ({ outcome: r.outcome, repeated: true }));
        const started = run(c);
        unique.set(key, started);
        return started;
      }));
    }
    const results: Array<Awaited<ReturnType<typeof run>>> = [];
    for (const call of calls) results.push(await run(call));
    return results;
  }

  private canonical(args: string): string {
    try {
      const parsed = JSON.parse(args || '{}') as Record<string, unknown>;
      return JSON.stringify(Object.fromEntries(Object.entries(parsed).sort(([a], [b]) => a.localeCompare(b))));
    } catch {
      return args;
    }
  }
}

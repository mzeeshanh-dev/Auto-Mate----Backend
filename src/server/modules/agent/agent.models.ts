import type { AssistantReply, ToolTrace } from '@/contracts/assistant';
import { defineModel, mixed, ref, ttlDays } from '@/server/core/model';

export interface ConversationDoc { userId: string; title: string; summary: string; summarizedCount: number; updatedAt: Date }
export const Conversations = defineModel<ConversationDoc>(
  'Conversation',
  { userId: ref('User'), title: String, summary: { type: String, default: '' }, summarizedCount: { type: Number, default: 0 } },
  [[{ userId: 1, updatedAt: -1 }]],
);

export interface MessageDoc { conversationId: string; userId: string; role: 'user' | 'assistant'; content: string; tools: ToolTrace[]; createdAt: Date }
export const Messages = defineModel<MessageDoc>(
  'ConversationMessage',
  { conversationId: ref('Conversation'), userId: ref('User'), role: { type: String, enum: ['user', 'assistant'] }, content: String, tools: { type: mixed, default: [] } },
  [[{ conversationId: 1, createdAt: 1 }]],
);

export interface ExecutionDoc {
  userId: string; requestId: string; status: 'running' | 'completed' | 'failed'; steps: number; tokens: number; latencyMs: number;
  language: string; errorCode?: string; reply?: AssistantReply; createdAt: Date;
}
export const Executions = defineModel<ExecutionDoc>(
  'AgentExecution',
  { userId: String, requestId: String, status: String, steps: Number, tokens: Number, latencyMs: Number, language: String, errorCode: String, reply: mixed },
  [[{ userId: 1, requestId: 1 }, { unique: true }], [{ status: 1, createdAt: -1 }], ttlDays(90)],
);

export interface ToolExecutionDoc { userId: string; executionId: string; tool: string; effect: string; ok: boolean; ms: number; error?: string; createdAt: Date }
export const ToolExecutions = defineModel<ToolExecutionDoc>(
  'ToolExecution',
  { userId: String, executionId: String, tool: String, effect: String, ok: Boolean, ms: Number, error: String },
  [[{ tool: 1, createdAt: -1 }], ttlDays(90)],
);

export interface PendingActionDoc { userId: string; tool: string; args: unknown; summary: string; status: 'pending' | 'done'; expiresAt: Date }
export const PendingActions = defineModel<PendingActionDoc>(
  'PendingAction',
  { userId: String, tool: String, args: mixed, summary: String, status: { type: String, default: 'pending' }, expiresAt: Date },
  [[{ expiresAt: 1 }, { expireAfterSeconds: 0 }]],
);

import { z } from 'zod';
import { objectId } from './common';
import { LANGUAGES, type Language } from './enums';

export const assistantMessageInput = z.object({
  message: z.string().trim().min(1).max(2000),
  conversationId: objectId.optional(),
  vehicleId: objectId.optional(),
  location: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).optional(),
  /** Client-generated id: resending the same request never repeats its writes. */
  requestId: z.string().min(8).max(64),
});
export const speechInput = z.object({
  text: z.string().trim().min(1).max(1500),
  language: z.enum(LANGUAGES),
  gender: z.enum(['male', 'female']).optional(),
});
export type AssistantMessageInput = z.infer<typeof assistantMessageInput>;
export type SpeechInput = z.infer<typeof speechInput>;

export interface ClientAction { type: 'navigate' | 'confirm'; screen?: string; params?: Record<string, string>; actionId?: string; summary?: string }
export interface ToolTrace { name: string; ok: boolean; ms: number; summary: string }
export interface AssistantReply {
  conversationId: string; messageId: string; text: string; language: Language; actions: ClientAction[]; tools: ToolTrace[];
  quota: { used: number; limit: number; resetAt: string };
}
export interface ConversationSummary { id: string; title: string; updatedAt: string }
export interface ChatMessage { id: string; role: 'user' | 'assistant'; content: string; tools: ToolTrace[]; createdAt: string }
export interface Transcript { text: string; language: Language; durationSeconds: number }
export interface SpeechResult { voiceId: string; speechText: string; segments: Array<{ mimeType: string; base64: string }> }

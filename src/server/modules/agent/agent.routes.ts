import { assistantMessageInput, speechInput } from '@/contracts/assistant';
import { badRequest } from '@/server/core/errors';
import { route, type AnyRoute } from '@/server/core/http';
import { quotaService } from '@/server/modules/ai/quota.service';
import { MAX_AUDIO_BYTES, voiceService } from '@/server/modules/voice/voice.service';
import { agentService } from './agent.service';
import { conversationService } from './conversation.service';

const AI_LIMIT = { max: 20, windowSeconds: 60 };

async function audioFrom(request: Request): Promise<File> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_AUDIO_BYTES + 10_000) throw badRequest('The recording is too long');
  const form = await request.formData().catch(() => { throw badRequest('Send the recording as multipart form data'); });
  const file = form.get('audio');
  if (!(file instanceof File)) throw badRequest('Missing "audio" file');
  return file;
}

export const agentRoutes: AnyRoute[] = [
  route({ method: 'POST', path: '/assistant/messages', access: 'user', body: assistantMessageInput, limit: AI_LIMIT, handler: ({ principal, body }) => agentService.handle(principal.userId, body) }),
  route({ method: 'POST', path: '/assistant/actions/:id/confirm', access: 'user', limit: AI_LIMIT, handler: ({ principal, params }) => agentService.confirm(principal.userId, params.id!) }),
  route({ method: 'GET', path: '/assistant/usage', access: 'user', handler: ({ principal }) => quotaService.all(principal.userId) }),
  route({ method: 'POST', path: '/assistant/transcriptions', access: 'user', limit: AI_LIMIT, handler: async ({ principal, request }) => voiceService.transcribe(principal.userId, await audioFrom(request)) }),
  route({ method: 'POST', path: '/assistant/speech', access: 'user', body: speechInput, limit: AI_LIMIT, handler: ({ principal, body }) => voiceService.speak(principal.userId, body) }),
  route({ method: 'GET', path: '/assistant/voices', access: 'user', handler: () => voiceService.voices() }),

  route({ method: 'GET', path: '/conversations', access: 'user', handler: ({ principal }) => conversationService.list(principal.userId) }),
  route({ method: 'DELETE', path: '/conversations', access: 'user', handler: ({ principal }) => conversationService.removeAll(principal.userId) }),
  route({ method: 'GET', path: '/conversations/:id/messages', access: 'user', handler: ({ principal, params }) => conversationService.messages(principal.userId, params.id!) }),
  route({ method: 'DELETE', path: '/conversations/:id', access: 'user', handler: ({ principal, params }) => conversationService.remove(principal.userId, params.id!) }),
];

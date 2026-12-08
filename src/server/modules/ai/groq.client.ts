import { providerFetch } from '@/server/modules/providers/provider.errors';

export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export type ChatTurn =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string };
export interface ToolSchema { type: 'function'; function: { name: string; description: string; parameters: object } }

export interface ChatRequest { model: string; messages: ChatTurn[]; tools?: ToolSchema[]; maxTokens: number; temperature?: number }
export interface ChatResult { content: string; toolCalls: ToolCall[]; tokens: number; rateLimit: Record<string, string> }
export interface GroqModel { id: string; owned_by: string; active?: boolean; context_window?: number }

const RATE_HEADERS = ['x-ratelimit-limit-requests', 'x-ratelimit-remaining-requests', 'x-ratelimit-limit-tokens', 'x-ratelimit-remaining-tokens', 'x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens'];

export class GroqClient {
  async chat(apiKey: string, request: ChatRequest, timeoutMs: number): Promise<ChatResult> {
    const response = await this.send('/chat/completions', apiKey, timeoutMs, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: request.model, messages: request.messages, temperature: request.temperature ?? 0.2,
        max_completion_tokens: request.maxTokens,
        ...(request.tools?.length && { tools: request.tools, tool_choice: 'auto' }),
      }),
    });
    const json = (await response.json()) as { choices: Array<{ message: { content: string | null; tool_calls?: ToolCall[] } }>; usage?: { total_tokens: number } };
    const message = json.choices[0]?.message;
    return {
      content: message?.content ?? '', toolCalls: message?.tool_calls ?? [], tokens: json.usage?.total_tokens ?? 0,
      rateLimit: Object.fromEntries(RATE_HEADERS.flatMap((h) => (response.headers.get(h) ? [[h.replace('x-ratelimit-', ''), response.headers.get(h)!]] : []))),
    };
  }

  async listModels(apiKey: string, timeoutMs: number): Promise<GroqModel[]> {
    return ((await (await this.send('/models', apiKey, timeoutMs, {})).json()) as { data: GroqModel[] }).data;
  }

  async transcribe(apiKey: string, model: string, audio: Blob, filename: string, language: string | undefined, timeoutMs: number) {
    const form = new FormData();
    form.set('file', audio, filename);
    form.set('model', model);
    form.set('response_format', 'verbose_json');
    if (language) form.set('language', language);
    const response = await this.send('/audio/transcriptions', apiKey, timeoutMs, { method: 'POST', body: form });
    return (await response.json()) as { text: string; language?: string; duration?: number };
  }

  async speech(apiKey: string, model: string, voice: string, input: string, timeoutMs: number): Promise<ArrayBuffer> {
    const response = await this.send('/audio/speech', apiKey, timeoutMs, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, voice, input, response_format: 'wav' }),
    });
    return response.arrayBuffer();
  }

  private send(path: string, apiKey: string, timeoutMs: number, init: RequestInit): Promise<Response> {
    const headers = { ...(init.headers as Record<string, string>), authorization: `Bearer ${apiKey}` };
    return providerFetch(`${GROQ_BASE_URL}${path}`, { ...init, headers }, timeoutMs, 'Groq');
  }
}

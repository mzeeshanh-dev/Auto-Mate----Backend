import { GroqClient } from '@/server/modules/ai/groq.client';
import { ProviderPool } from '@/server/modules/providers/provider-pool';
import { providerFetch } from '@/server/modules/providers/provider.errors';

export interface Audio { mimeType: string; data: ArrayBuffer }

export interface TtsProvider {
  readonly id: 'groq' | 'azure';
  /** Longest input the vendor accepts in one call. */
  readonly maxChars: number;
  synthesize(text: string, voice: string, speed: number, timeoutMs: number): Promise<Audio>;
}

export class GroqTtsProvider implements TtsProvider {
  readonly id = 'groq';
  readonly maxChars = 200;
  constructor(private readonly model: string, private readonly client = new GroqClient(), private readonly pool = new ProviderPool('groq')) {}

  synthesize(text: string, voice: string, _speed: number, timeoutMs: number): Promise<Audio> {
    return this.pool.execute(async (lease) => ({ value: { mimeType: 'audio/wav', data: await this.client.speech(lease.secret, this.model, voice, text, timeoutMs) } }));
  }
}

const escapeXml = (s: string) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class AzureTtsProvider implements TtsProvider {
  readonly id = 'azure';
  readonly maxChars = 1500;
  constructor(private readonly pool = new ProviderPool('azure_speech')) {}

  synthesize(text: string, voice: string, speed: number, timeoutMs: number): Promise<Audio> {
    const locale = voice.slice(0, 5);
    const rate = `${Math.round((speed - 1) * 100)}%`;
    const ssml = `<speak version="1.0" xml:lang="${locale}"><voice name="${escapeXml(voice)}"><prosody rate="${rate}">${escapeXml(text)}</prosody></voice></speak>`;
    return this.pool.execute(async (lease) => {
      const region = lease.region.replace(/[^a-z0-9]/gi, '');
      const response = await providerFetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
        method: 'POST',
        headers: { 'ocp-apim-subscription-key': lease.secret, 'content-type': 'application/ssml+xml', 'x-microsoft-outputformat': 'audio-24khz-48kbitrate-mono-mp3', 'user-agent': 'AutoMate' },
        body: ssml,
      }, timeoutMs, 'Azure Speech');
      return { value: { mimeType: 'audio/mpeg', data: await response.arrayBuffer() } };
    });
  }
}

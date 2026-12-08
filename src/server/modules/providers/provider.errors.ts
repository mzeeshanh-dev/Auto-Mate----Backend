export type FailureKind = 'auth' | 'rate_limit' | 'transient' | 'client';

/** Normalised failure from any external provider, so the pool can react without knowing the vendor. */
export class ProviderError extends Error {
  constructor(readonly kind: FailureKind, message: string, readonly status = 0, readonly retryAfterSeconds?: number) {
    super(message);
    this.name = 'ProviderError';
  }

  static fromStatus(status: number, message: string, retryAfter?: string | null): ProviderError {
    const kind: FailureKind = status === 401 || status === 403 ? 'auth' : status === 429 ? 'rate_limit' : status >= 500 || status === 408 ? 'transient' : 'client';
    const seconds = Number(retryAfter);
    return new ProviderError(kind, message, status, Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : undefined);
  }
}

export async function providerFetch(url: string, init: RequestInit, timeoutMs: number, label: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    throw new ProviderError('transient', `${label} request failed: ${(error as Error).name}`);
  }
  if (!response.ok) {
    const body = (await response.text().catch(() => '')).slice(0, 300);
    throw ProviderError.fromStatus(response.status, `${label} returned ${response.status}: ${body}`, response.headers.get('retry-after'));
  }
  return response;
}

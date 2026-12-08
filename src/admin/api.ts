'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiResponse } from '@/contracts/common';

export class RequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;
const refresh = () =>
  (refreshing ??= fetch('/api/v1/auth/web/refresh', { method: 'POST' })
    .then((r) => r.ok)
    .finally(() => { refreshing = null; }));

/** Same-origin calls authenticated by HttpOnly cookies; the page never handles a token. */
export async function api<T>(path: string, method = 'GET', body?: unknown, retried = false): Promise<T> {
  const form = body instanceof FormData;
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: body !== undefined && !form ? { 'content-type': 'application/json' } : undefined,
    body: body === undefined ? undefined : form ? body : JSON.stringify(body),
  });
  if (response.status === 401 && !retried && !path.startsWith('/auth/') && (await refresh())) return api(path, method, body, true);
  const json = (await response.json()) as ApiResponse<T>;
  if (json.success) return json.data;
  const details = Array.isArray(json.error.details) ? ` — ${(json.error.details as Array<{ field: string; message: string }>).map((d) => `${d.field}: ${d.message}`).join(', ')}` : '';
  throw new RequestError(json.error.message + details, response.status);
}

export const useGet = <T,>(path: string, refetchMs?: number) =>
  useQuery({ queryKey: [path], queryFn: () => api<T>(path), refetchInterval: refetchMs });

export interface Command { path: string; method?: string; body?: unknown }

/** Any write: refreshes every list afterwards so the screen reflects the server. */
export function useCommand<T = unknown>(onDone?: (result: T) => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method = 'POST', body }: Command) => api<T>(path, method, body),
    onSuccess: (result) => {
      void client.invalidateQueries();
      onDone?.(result);
    },
  });
}

const SECRET_KEY = /(authorization|password|secret|token|api[-_]?key|cookie|audio)/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) ? '[redacted]' : redact(v, depth + 1)]),
  );
}

type Level = 'info' | 'warn' | 'error';

function write(level: Level, message: string, meta: Record<string, unknown> = {}): void {
  if (process.env.LOG_SILENT === '1') return;
  console[level](JSON.stringify({ level, message, time: new Date().toISOString(), ...(redact(meta) as object) }));
}

export const logger = {
  info: (message: string, meta?: Record<string, unknown>) => write('info', message, meta),
  warn: (message: string, meta?: Record<string, unknown>) => write('warn', message, meta),
  error: (message: string, meta?: Record<string, unknown>) => write('error', message, meta),
};

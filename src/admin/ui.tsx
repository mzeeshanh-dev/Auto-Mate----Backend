'use client';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

const BUTTON = {
  primary: 'bg-accent text-canvas hover:brightness-110',
  ghost: 'border border-line text-ink hover:bg-raised',
  danger: 'border border-bad/50 text-bad hover:bg-bad/10',
};

export function Button({ variant = 'ghost', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON }) {
  return <button type="button" {...props} className={`rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 ${BUTTON[variant]} ${className}`} />;
}

export const inputClass = 'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm outline-none focus:border-accent';

export function Card({ title, actions, children }: { title?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-line bg-surface p-4">
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          <div className="flex gap-2">{actions}</div>
        </header>
      )}
      {children}
    </section>
  );
}

export function Page({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{title}</h1>
        <div className="flex gap-2">{actions}</div>
      </div>
      {children}
    </div>
  );
}

const TONES: Record<string, string> = {
  healthy: 'text-good', active: 'text-good', completed: 'text-good', done: 'text-good', sent: 'text-good', ok: 'text-good',
  degraded: 'text-warn', pending: 'text-warn', scheduled: 'text-warn', running: 'text-warn', sending: 'text-warn',
  invalid: 'text-bad', failed: 'text-bad', disabled: 'text-bad', cancelled: 'text-muted',
};

/** State is always spelled out, so it never depends on colour alone. */
export const Badge = ({ value }: { value: string }) => (
  <span className={`inline-block rounded-full border border-line px-2 py-0.5 text-xs ${TONES[value] ?? 'text-muted'}`}>● {value}</span>
);

export interface Column<T> { header: string; cell: (row: T) => ReactNode }

export function Table<T>({ rows, columns, empty = 'Nothing here yet.' }: { rows: T[]; columns: Column<T>[]; empty?: string }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-muted">
          <tr>{columns.map((c) => <th key={c.header} className="px-2 py-2 font-medium">{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={(row as { id?: string }).id ?? i} className="border-t border-line align-top">
              {columns.map((c) => <td key={c.header} className="px-2 py-2">{c.cell(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const ErrorNote = ({ error }: { error: unknown }) =>
  error ? <p role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">{(error as Error).message}</p> : null;

/** One place for loading and error states of a query. */
export function Loaded<T>({ query, children }: { query: { data?: T; error: unknown; isPending: boolean; refetch: () => unknown }; children: (data: T) => ReactNode }) {
  if (query.isPending) return <p className="animate-pulse py-6 text-sm text-muted">Loading…</p>;
  if (query.error) return <div className="space-y-2"><ErrorNote error={query.error} /><Button onClick={() => void query.refetch()}>Retry</Button></div>;
  return <>{children(query.data as T)}</>;
}

export function Tabs({ tabs, value, onChange }: { tabs: string[]; value: string; onChange: (tab: string) => void }) {
  return (
    <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
      {tabs.map((tab) => (
        <button key={tab} role="tab" aria-selected={tab === value} onClick={() => onChange(tab)}
          className={`px-3 py-2 text-sm capitalize ${tab === value ? 'border-b-2 border-accent text-ink' : 'text-muted hover:text-ink'}`}>{tab}</button>
      ))}
    </div>
  );
}

export const when = (value?: string | null) => (value ? new Date(value).toLocaleString() : '—');
export const humanize = (key: string) => key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

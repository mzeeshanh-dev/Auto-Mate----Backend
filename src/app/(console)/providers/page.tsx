'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, useCommand, useGet } from '@/admin/api';
import { SchemaForm, type Field } from '@/admin/form';
import { Badge, Button, Card, ErrorNote, humanize, Loaded, Page, Table, Tabs, when } from '@/admin/ui';
import type { CredentialView } from '@/contracts/admin';
import type { ProviderKind } from '@/contracts/enums';

const COMMON: Field[] = [
  { name: 'label', label: 'Friendly label', required: true },
  { name: 'secret', label: 'API key', type: 'password', required: true },
  { name: 'organization', label: 'Organization / account (keys sharing a quota must match)', placeholder: 'default' },
];
const KINDS: Record<ProviderKind, { title: string; note: string; fields: Field[] }> = {
  groq: { title: 'Groq', note: 'Keys are rotated fairly. A rate limit pauses every key of that organization.', fields: COMMON },
  openmeteo: {
    title: 'Open-Meteo', note: 'With no customer credential, the single public endpoint is used (non-commercial use only). Add entries only for licensed customer plans.',
    fields: [...COMMON, { name: 'endpoint', label: 'Customer forecast endpoint', required: true, placeholder: 'https://customer-api.open-meteo.com/v1/forecast' }],
  },
  azure_speech: { title: 'Azure Speech', note: 'Provides the Pakistani Urdu voices.', fields: [...COMMON, { name: 'region', label: 'Region', required: true, placeholder: 'southeastasia' }] },
};

export default function ProvidersPage() {
  const [kind, setKind] = useState<ProviderKind>('groq');
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState('');
  const client = useQueryClient();
  const query = useGet<CredentialView[]>('/admin/providers', 15_000);
  const command = useCommand<{ ok?: boolean; detail?: string; latencyMs?: number }>((r) => setResult(r?.detail ? `${r.ok ? 'Test passed' : 'Test failed'}: ${r.detail} (${r.latencyMs} ms)` : ''));
  const info = KINDS[kind];

  return (
    <Page title="API providers">
      <Tabs tabs={Object.keys(KINDS)} value={kind} onChange={(v) => { setKind(v as ProviderKind); setAdding(false); setResult(''); }} />
      <Card title={info.title} actions={<Button variant="primary" onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add credential'}</Button>}>
        <p className="mb-3 text-xs text-muted">{info.note} Stored keys are encrypted and can never be read back.</p>
        {adding && (
          <div className="mb-4 rounded-lg border border-line bg-raised p-3">
            <SchemaForm key={kind} fields={info.fields} submitLabel="Save credential" onSubmit={async (values) => {
              await api('/admin/providers', 'POST', { ...values, kind });
              await client.invalidateQueries();
              setAdding(false);
            }} />
          </div>
        )}
        {result && <p role="status" className="mb-2 rounded-lg border border-line px-3 py-2 text-sm">{result}</p>}
        <ErrorNote error={command.error} />
        <Loaded query={query}>
          {(all) => (
            <Table rows={all.filter((c) => c.kind === kind)} empty="No credentials yet." columns={[
              { header: 'Label', cell: (c) => <><div>{c.label}</div><div className="font-mono text-xs text-muted">{c.masked}</div><div className="text-xs text-muted">{c.organization}{c.region && ` · ${c.region}`}</div></> },
              { header: 'State', cell: (c) => <div className="space-y-1"><Badge value={c.active ? c.health : 'disabled'} />{c.cooldownUntil && <div className="text-xs text-warn">Cooling until {when(c.cooldownUntil)}</div>}</div> },
              { header: 'Usage', cell: (c) => <div className="text-xs">{c.requestCount} requests · {c.failureCount} failed<br />{c.averageLatencyMs} ms avg · {c.totalTokens.toLocaleString()} tokens
                {c.rateLimit && Object.entries(c.rateLimit).filter(([k]) => k.startsWith('remaining')).map(([k, v]) => <div key={k}>{humanize(k.replace(/-/g, ' '))}: {v}</div>)}</div> },
              { header: 'Last success / error', cell: (c) => <div className="max-w-xs text-xs">{when(c.lastSuccessAt)}{c.lastError && <div className="text-bad">{c.lastError.slice(0, 120)}</div>}</div> },
              { header: '', cell: (c) => (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button disabled={command.isPending} onClick={() => command.mutate({ path: `/admin/providers/${c.id}/test` })}>Test</Button>
                  <Button onClick={() => command.mutate({ path: `/admin/providers/${c.id}`, method: 'PATCH', body: { active: !c.active } })}>{c.active ? 'Disable' : 'Enable'}</Button>
                  <Button onClick={() => { const label = window.prompt('New label', c.label); if (label) command.mutate({ path: `/admin/providers/${c.id}`, method: 'PATCH', body: { label } }); }}>Rename</Button>
                  <Button variant="danger" onClick={() => { if (window.confirm(`Delete "${c.label}"?`)) command.mutate({ path: `/admin/providers/${c.id}`, method: 'DELETE' }); }}>Delete</Button>
                </div>
              ) },
            ]} />
          )}
        </Loaded>
      </Card>
    </Page>
  );
}

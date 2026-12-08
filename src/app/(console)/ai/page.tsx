'use client';
import { useCommand, useGet } from '@/admin/api';
import { ConfigEditor } from '@/admin/config-editor';
import { Button, Card, ErrorNote, Loaded, Page, Table, when } from '@/admin/ui';

interface Catalog { fetchedAt: string; models: Array<{ id: string; owned_by: string; active?: boolean; context_window?: number }> }

export default function AiPage() {
  const catalog = useGet<Catalog | null>('/admin/models');
  const command = useCommand();
  const options = (catalog.data?.models ?? []).map((m) => m.id).sort();
  const picker = options.length ? { type: 'select' as const, options } : {};
  return (
    <Page title="AI models & quotas">
      <Card title="Models available to your Groq account" actions={<Button variant="primary" disabled={command.isPending} onClick={() => command.mutate({ path: '/admin/models/refresh' })}>Refresh from Groq</Button>}>
        <p className="mb-2 text-xs text-muted">Groq’s models endpoint does not report price or free-tier status: treat both as unknown and check your Groq console before selecting a model.</p>
        <ErrorNote error={command.error} />
        <Loaded query={catalog}>
          {(data) => (
            <>
              {data && <p className="mb-2 text-xs text-muted">Last validated {when(data.fetchedAt)}</p>}
              <div className="max-h-72 overflow-auto">
                <Table rows={data?.models ?? []} empty="Add a Groq key, then refresh." columns={[
                  { header: 'Model', cell: (m) => <span className="font-mono text-xs">{m.id}</span> },
                  { header: 'Owner', cell: (m) => m.owned_by },
                  { header: 'Context', cell: (m) => m.context_window?.toLocaleString() ?? '—' },
                  { header: 'Price', cell: () => 'Unknown' },
                ]} />
              </div>
            </>
          )}
        </Loaded>
      </Card>
      <ConfigEditor section="ai" title="Model selection and limits" note="Pick a chat model that supports tool calling. No other model is ever substituted automatically."
        overrides={{ chatModel: { ...picker, label: 'Chat model' }, secondaryModel: { ...picker, label: 'Secondary model (summaries, transliteration)' }, allowedModels: { label: 'Allow-list (comma separated, empty = any selected)' } }} />
      <ConfigEditor section="providers" title="Round-robin, cooldown and circuit breaker" note="Enable cross-organization failover only if each organization is independently authorized under the provider's terms." />
    </Page>
  );
}

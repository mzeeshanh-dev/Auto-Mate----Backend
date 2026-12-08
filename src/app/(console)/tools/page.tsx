'use client';
import { useCommand, useGet } from '@/admin/api';
import { Badge, Button, Card, ErrorNote, Loaded, Page, Table } from '@/admin/ui';

interface ToolRow { name: string; description: string; group: string; effect: string; enabled: boolean; count: number; failures: number; averageMs: number }

export default function ToolsPage() {
  const query = useGet<ToolRow[]>('/admin/tools');
  const command = useCommand();
  const toggle = (rows: ToolRow[], tool: ToolRow) => {
    const disabled = new Set(rows.filter((r) => !r.enabled).map((r) => r.name));
    if (tool.enabled) disabled.add(tool.name); else disabled.delete(tool.name);
    command.mutate({ path: '/admin/config', method: 'PATCH', body: { ai: { disabledTools: [...disabled] } } });
  };
  return (
    <Page title="Agent tools">
      <Card>
        <p className="mb-2 text-xs text-muted">Tools are defined in reviewed server code. Here you can only enable or disable them. “destructive” tools always require the user to confirm.</p>
        <ErrorNote error={command.error} />
        <Loaded query={query}>
          {(rows) => (
            <Table rows={rows} columns={[
              { header: 'Tool', cell: (t) => <><div className="font-mono text-xs">{t.name}</div><div className="max-w-md text-xs text-muted">{t.description}</div></> },
              { header: 'Group', cell: (t) => t.group },
              { header: 'Permission', cell: (t) => t.effect },
              { header: 'Runs', cell: (t) => t.count },
              { header: 'Failed', cell: (t) => t.failures },
              { header: 'Avg ms', cell: (t) => t.averageMs },
              { header: 'State', cell: (t) => <Badge value={t.enabled ? 'active' : 'disabled'} /> },
              { header: '', cell: (t) => <Button disabled={command.isPending} onClick={() => toggle(rows, t)}>{t.enabled ? 'Disable' : 'Enable'}</Button> },
            ]} />
          )}
        </Loaded>
      </Card>
    </Page>
  );
}

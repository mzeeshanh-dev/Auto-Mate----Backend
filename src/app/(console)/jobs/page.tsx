'use client';
import { useCommand, useGet } from '@/admin/api';
import { Badge, Button, Card, ErrorNote, Loaded, Page, Table, when } from '@/admin/ui';

interface Job { id: string; type: string; status: string; attempts: number; runAt: string; lastError?: string }

export default function JobsPage() {
  const query = useGet<Job[]>('/admin/jobs', 15_000);
  const command = useCommand();
  return (
    <Page title="Scheduled jobs" actions={<Button variant="primary" disabled={command.isPending} onClick={() => command.mutate({ path: '/admin/jobs/run' })}>Run scheduler now</Button>}>
      <Card>
        <p className="mb-2 text-xs text-muted">The scheduler runs when /api/v1/cron/tick is called. On Vercel Hobby the built-in cron runs once a day; use a more frequent trigger for timely reminders.</p>
        <ErrorNote error={command.error} />
        <Loaded query={query}>
          {(rows) => (
            <Table rows={rows} empty="No jobs yet." columns={[
              { header: 'Type', cell: (j) => j.type },
              { header: 'Status', cell: (j) => <Badge value={j.status} /> },
              { header: 'Attempts', cell: (j) => j.attempts },
              { header: 'Run at', cell: (j) => when(j.runAt) },
              { header: 'Last error', cell: (j) => <span className="text-xs text-bad">{j.lastError}</span> },
              { header: '', cell: (j) => j.status === 'failed' && <Button onClick={() => command.mutate({ path: `/admin/jobs/${j.id}/retry` })}>Retry</Button> },
            ]} />
          )}
        </Loaded>
      </Card>
    </Page>
  );
}

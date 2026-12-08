'use client';
import { useState } from 'react';
import { useGet } from '@/admin/api';
import { Button, Card, humanize, Loaded, Page, Table, Tabs, when } from '@/admin/ui';

type Row = Record<string, unknown>;
const COLUMNS: Record<string, string[]> = {
  executions: ['createdAt', 'userId', 'status', 'language', 'steps', 'tokens', 'latencyMs', 'errorCode'],
  providers: ['createdAt', 'kind', 'ok', 'status', 'latencyMs', 'tokens'],
  errors: ['createdAt', 'path', 'code', 'message', 'requestId'],
  audit: ['createdAt', 'actorId', 'action', 'target', 'changes'],
};
const show = (key: string, value: unknown) =>
  key === 'createdAt' ? when(value as string) : value === undefined || value === null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);

export default function LogsPage() {
  const [tab, setTab] = useState('executions');
  const [page, setPage] = useState(1);
  const query = useGet<Row[]>(`/admin/logs/${tab}?page=${page}&limit=50`);
  return (
    <Page title="Logs & audit">
      <Tabs tabs={Object.keys(COLUMNS)} value={tab} onChange={(t) => { setTab(t); setPage(1); }} />
      <Card>
        <Loaded query={query}>
          {(rows) => <Table rows={rows} columns={COLUMNS[tab]!.map((key) => ({ header: humanize(key), cell: (r: Row) => <span className="block max-w-xs break-words text-xs">{show(key, r[key])}</span> }))} />}
        </Loaded>
        <div className="mt-3 flex gap-2">
          <Button disabled={page === 1} onClick={() => setPage(page - 1)}>Newer</Button>
          <Button disabled={(query.data?.length ?? 0) < 50} onClick={() => setPage(page + 1)}>Older</Button>
        </div>
      </Card>
    </Page>
  );
}

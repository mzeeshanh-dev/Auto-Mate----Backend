'use client';
import { useParams } from 'next/navigation';
import { useCommand, useGet } from '@/admin/api';
import { Badge, Button, Card, ErrorNote, humanize, Loaded, Page, Table, when } from '@/admin/ui';
import type { PublicUser } from '@/contracts/auth';
import type { Vehicle } from '@/contracts/vehicles';

interface Detail {
  user: PublicUser;
  vehicles: Vehicle[];
  usage: Record<string, { used: number; limit: number }>;
  activity: Array<{ type: string; createdAt: string }>;
}

export default function UserPage() {
  const { id } = useParams<{ id: string }>();
  const query = useGet<Detail>(`/admin/users/${id}`);
  const update = useCommand();
  const patch = (body: object, question: string) => { if (window.confirm(question)) update.mutate({ path: `/admin/users/${id}`, method: 'PATCH', body }); };

  return (
    <Page title="User">
      <ErrorNote error={update.error} />
      <Loaded query={query}>
        {({ user, vehicles, usage, activity }) => (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={user.name} actions={<>
              <Button variant={user.status === 'active' ? 'danger' : 'ghost'} onClick={() => patch({ status: user.status === 'active' ? 'disabled' : 'active' }, 'Change account status?')}>{user.status === 'active' ? 'Disable' : 'Enable'}</Button>
              <Button onClick={() => patch({ role: user.role === 'user' ? 'admin' : 'user' }, 'Change this role? (super administrators only)')}>{user.role === 'user' ? 'Make admin' : 'Remove admin'}</Button>
            </>}>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {Object.entries({ Email: user.email, Role: user.role, Joined: when(user.createdAt), 'Time zone': user.timezone, Language: user.preferences.language, Location: [user.demographics.city, user.demographics.country].filter(Boolean).join(', ') || '—' }).map(([k, v]) => (
                  <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="break-all">{v}</dd></div>
                ))}
                <div><dt className="text-xs text-muted">Status</dt><dd><Badge value={user.status} /></dd></div>
              </dl>
            </Card>
            <Card title="AI usage today">
              <Table rows={Object.entries(usage)} columns={[
                { header: 'Metric', cell: ([k]) => humanize(k) },
                { header: 'Used', cell: ([, v]) => `${v.used.toLocaleString()} of ${v.limit.toLocaleString()}` },
              ]} />
            </Card>
            <Card title="Vehicles">
              <Table rows={vehicles} columns={[{ header: 'Vehicle', cell: (v) => v.label }, { header: 'Type', cell: (v) => v.type }, { header: 'Year', cell: (v) => v.year }]} />
            </Card>
            <Card title="Recent activity">
              <div className="max-h-80 overflow-auto">
                <Table rows={activity} columns={[{ header: 'Event', cell: (a) => a.type }, { header: 'When', cell: (a) => when(a.createdAt) }]} />
              </div>
              <p className="mt-2 text-xs text-muted">Conversation text and voice transcripts are not shown to administrators.</p>
            </Card>
          </div>
        )}
      </Loaded>
    </Page>
  );
}

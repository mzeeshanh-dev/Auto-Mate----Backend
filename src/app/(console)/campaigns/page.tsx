'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, useCommand, useGet } from '@/admin/api';
import { SchemaForm } from '@/admin/form';
import { Badge, Button, Card, ErrorNote, Loaded, Page, Table, when } from '@/admin/ui';
import { VEHICLE_TYPES } from '@/contracts/enums';

interface Campaign { id: string; title: string; body: string; status: string; sendAt: string; recipients: number; read: number; audience: { segment: string }; delivery: Record<string, number> }

export default function CampaignsPage() {
  const query = useGet<Campaign[]>('/admin/campaigns', 15_000);
  const command = useCommand();
  const client = useQueryClient();
  const [version, setVersion] = useState(0);
  return (
    <Page title="Broadcasts">
      <Card title="New announcement">
        <SchemaForm key={version} submitLabel="Send or schedule" fields={[
          { name: 'title', label: 'Title', required: true },
          { name: 'body', label: 'Message', type: 'textarea', required: true },
          { name: 'segment', label: 'Audience', type: 'select', required: true, options: ['all', 'active', 'vehicle_type', 'vehicle_make', 'location'] },
          { name: 'vehicleType', label: 'Vehicle type', type: 'select', options: [...VEHICLE_TYPES] },
          { name: 'make', label: 'Vehicle make' },
          { name: 'country', label: 'Country code (e.g. PK)' },
          { name: 'city', label: 'City' },
          { name: 'imageUrl', label: 'Image (optional)', type: 'image' },
          { name: 'sendAt', label: 'Schedule (blank = now)', type: 'datetime-local' },
          { name: 'marketing', label: 'Marketing (only users who consented)', type: 'checkbox' },
        ]} onSubmit={async ({ segment, vehicleType, make, country, city, ...rest }) => {
          if (!window.confirm('Send this announcement to the selected audience?')) return;
          await api('/admin/campaigns', 'POST', { ...rest, audience: { segment, vehicleType, make, country, city } });
          setVersion((v) => v + 1);
          await client.invalidateQueries();
        }} />
      </Card>
      <Card title="Campaigns" actions={<Button onClick={() => command.mutate({ path: '/admin/jobs/run' })} disabled={command.isPending}>Process queue now</Button>}>
        <ErrorNote error={command.error} />
        <Loaded query={query}>
          {(rows) => (
            <Table rows={rows} columns={[
              { header: 'Announcement', cell: (c) => <><div>{c.title}</div><div className="max-w-sm text-xs text-muted">{c.body}</div></> },
              { header: 'Audience', cell: (c) => c.audience.segment },
              { header: 'Send at', cell: (c) => when(c.sendAt) },
              { header: 'Status', cell: (c) => <Badge value={c.status} /> },
              { header: 'Delivery', cell: (c) => <div className="text-xs">{c.recipients} recipients · {c.read} read<br />{Object.entries(c.delivery).map(([k, v]) => `push ${k.replace(/_/g, ' ')}: ${v}`).join(', ')}</div> },
              { header: '', cell: (c) => c.status === 'scheduled' && <Button variant="danger" onClick={() => command.mutate({ path: `/admin/campaigns/${c.id}/cancel` })}>Cancel</Button> },
            ]} />
          )}
        </Loaded>
      </Card>
    </Page>
  );
}

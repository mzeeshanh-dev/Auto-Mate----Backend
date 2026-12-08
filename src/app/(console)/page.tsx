'use client';
import { useGet } from '@/admin/api';
import { RankChart, StatTile } from '@/admin/charts';
import { Badge, Card, humanize, Loaded, Page, Table, when } from '@/admin/ui';
import type { Overview } from '@/contracts/admin';

export default function OverviewPage() {
  const query = useGet<Overview>('/admin/analytics/overview', 30_000);
  return (
    <Page title="Overview">
      <Loaded query={query}>
        {(data) => (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {Object.entries(data.totals).map(([key, value]) => <StatTile key={key} label={humanize(key)} value={value} />)}
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <RankChart title="Vehicles by type" data={data.vehiclesByType} />
              <RankChart title="Most used agent tools" data={data.topTools} />
              <Card title="Provider health">
                <Table rows={data.providers} empty="No providers configured. Add one under API providers." columns={[
                  { header: 'Provider', cell: (p) => humanize(p.kind) },
                  { header: 'Healthy', cell: (p) => <Badge value={p.healthy ? 'healthy' : 'degraded'} /> },
                  { header: 'Count', cell: (p) => `${p.healthy} of ${p.total}` },
                ]} />
              </Card>
              <Card title="Recent system errors">
                <Table rows={data.recentErrors} empty="No errors recorded." columns={[
                  { header: 'When', cell: (e) => when(e.at) },
                  { header: 'Path', cell: (e) => e.path },
                  { header: 'Error', cell: (e) => `${e.code}: ${e.message.slice(0, 80)}` },
                ]} />
              </Card>
            </div>
          </div>
        )}
      </Loaded>
    </Page>
  );
}

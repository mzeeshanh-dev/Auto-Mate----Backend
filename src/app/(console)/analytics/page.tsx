'use client';
import { useState } from 'react';
import { useGet } from '@/admin/api';
import { RankChart, TrendChart } from '@/admin/charts';
import { humanize, inputClass, Loaded, Page, Tabs } from '@/admin/ui';
import type { Demographics, Timeseries } from '@/contracts/admin';

function Activity({ days }: { days: number }) {
  const query = useGet<Timeseries>(`/admin/analytics/timeseries?days=${days}`);
  return (
    <Loaded query={query}>
      {({ days: labels, series: s }) => (
        <div className="grid gap-4 xl:grid-cols-2">
          <TrendChart title="Daily active users" days={labels} series={[{ name: 'Active users', values: s.activeUsers }]} />
          <TrendChart title="New sign-ups" days={labels} series={[{ name: 'Sign-ups', values: s.signups }]} />
          <TrendChart title="Assistant requests" days={labels} series={[{ name: 'Successful', values: s.aiSuccess }, { name: 'Failed', values: s.aiFailed }]} />
          <TrendChart title="AI tokens used" days={labels} series={[{ name: 'Tokens', values: s.tokens }]} />
          <TrendChart title="External API calls" days={labels} series={[{ name: 'Calls', values: s.providerCalls }]} />
          <TrendChart title="Notifications created" days={labels} series={[{ name: 'Notifications', values: s.notifications }]} />
        </div>
      )}
    </Loaded>
  );
}

function Audience() {
  const query = useGet<Demographics>('/admin/analytics/demographics');
  return (
    <Loaded query={query}>
      {(data) => (
        <div className="grid gap-4 xl:grid-cols-2">
          {Object.entries(data).map(([key, slices]) => <RankChart key={key} title={humanize(key)} data={slices} />)}
        </div>
      )}
    </Loaded>
  );
}

export default function AnalyticsPage() {
  const [tab, setTab] = useState('activity');
  const [days, setDays] = useState(30);
  return (
    <Page title="Analytics" actions={tab === 'activity' && (
      <select aria-label="Date range" value={days} onChange={(e) => setDays(Number(e.target.value))} className={inputClass}>
        {[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}
      </select>
    )}>
      <Tabs tabs={['activity', 'demographics']} value={tab} onChange={setTab} />
      {tab === 'activity' ? <Activity days={days} /> : <Audience />}
    </Page>
  );
}

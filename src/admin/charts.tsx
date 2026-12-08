'use client';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Slice } from '@/contracts/admin';
import { Card, Table } from './ui';
import { useState } from 'react';

const INK = '#8fadb2';
const GRID = '#1f3a41';
/** Validated for the dark surface (colour-vision separation and contrast). */
const SERIES = ['#0c9bb0', '#d95926'];
const axis = { stroke: GRID, tick: { fill: INK, fontSize: 11 }, tickLine: false };
const tooltip = { contentStyle: { background: '#15282d', border: `1px solid ${GRID}`, borderRadius: 8 }, labelStyle: { color: '#e8f4f5' }, itemStyle: { color: '#e8f4f5' } };

export const StatTile = ({ label, value }: { label: string; value: number | string }) => (
  <div className="rounded-xl border border-line bg-surface p-4">
    <p className="text-xs text-muted">{label}</p>
    <p className="mt-1 text-2xl font-semibold">{typeof value === 'number' ? value.toLocaleString() : value}</p>
  </div>
);

/** Every chart offers the same numbers as a table. */
function ChartCard({ title, rows, headers, children }: { title: string; headers: string[]; rows: Array<Array<string | number>>; children: React.ReactElement }) {
  const [table, setTable] = useState(false);
  return (
    <Card title={title} actions={<button className="text-xs text-muted underline" onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button>}>
      {table ? (
        <div className="max-h-64 overflow-auto"><Table rows={rows} columns={headers.map((header, i) => ({ header, cell: (r: Array<string | number>) => r[i] }))} /></div>
      ) : rows.length ? (
        <div className="h-64"><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>
      ) : <p className="py-10 text-center text-sm text-muted">No data yet.</p>}
    </Card>
  );
}

export function TrendChart({ title, days, series }: { title: string; days: string[]; series: Array<{ name: string; values: number[] }> }) {
  const data = days.map((day, i) => ({ day: day.slice(5), ...Object.fromEntries(series.map((s) => [s.name, s.values[i] ?? 0])) }));
  return (
    <ChartCard title={title} headers={['Day', ...series.map((s) => s.name)]} rows={days.map((d, i) => [d, ...series.map((s) => s.values[i] ?? 0)])}>
      <LineChart data={data} margin={{ left: -18, right: 8, top: 4 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="day" {...axis} minTickGap={24} />
        <YAxis {...axis} allowDecimals={false} />
        <Tooltip {...tooltip} />
        {series.length > 1 && <Legend formatter={(v: string) => <span style={{ color: INK, fontSize: 12 }}>{v}</span>} />}
        {series.map((s, i) => <Line key={s.name} dataKey={s.name} stroke={SERIES[i]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />)}
      </LineChart>
    </ChartCard>
  );
}

export function RankChart({ title, data }: { title: string; data: Slice[] }) {
  return (
    <ChartCard title={title} headers={['Name', 'Count']} rows={data.map((d) => [d.label, d.value])}>
      <BarChart data={data.slice(0, 10)} layout="vertical" margin={{ left: 12, right: 16 }}>
        <XAxis type="number" {...axis} allowDecimals={false} />
        <YAxis type="category" dataKey="label" width={130} {...axis} />
        <Tooltip {...tooltip} cursor={{ fill: '#15282d' }} />
        <Bar dataKey="value" name="Count" fill={SERIES[0]} radius={[0, 4, 4, 0]} barSize={14} isAnimationActive={false} />
      </BarChart>
    </ChartCard>
  );
}

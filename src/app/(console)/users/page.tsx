'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useGet } from '@/admin/api';
import { Badge, Button, Card, inputClass, Loaded, Page, Table, when } from '@/admin/ui';
import type { PublicUser } from '@/contracts/auth';
import type { Page as Paged } from '@/contracts/common';

type Row = PublicUser & { lastActiveAt: string | null };

export default function UsersPage() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = useGet<Paged<Row>>(`/admin/users?page=${page}&limit=20${search ? `&search=${encodeURIComponent(search)}` : ''}`);
  return (
    <Page title="Users">
      <Card>
        <input aria-label="Search users" placeholder="Search by name or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={`${inputClass} mb-3 max-w-sm`} />
        <Loaded query={query}>
          {(data) => (
            <>
              <Table rows={data.items} empty="No users match." columns={[
                { header: 'Name', cell: (u) => <Link className="text-accent hover:underline" href={`/users/${u.id}`}>{u.name}</Link> },
                { header: 'Email', cell: (u) => u.email },
                { header: 'Role', cell: (u) => u.role },
                { header: 'Status', cell: (u) => <Badge value={u.status} /> },
                { header: 'Country', cell: (u) => u.demographics.country ?? '—' },
                { header: 'Last active', cell: (u) => when(u.lastActiveAt) },
              ]} />
              <div className="mt-3 flex items-center gap-3 text-xs text-muted">
                <Button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <span>{data.total} users · page {page}</span>
                <Button disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </>
          )}
        </Loaded>
      </Card>
    </Page>
  );
}

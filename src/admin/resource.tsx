'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, useCommand, useGet } from './api';
import { SchemaForm, type Field } from './form';
import { Button, Card, ErrorNote, Loaded, Table, type Column } from './ui';

type Row = { id: string } & Record<string, unknown>;

/** Generic list/create/edit/delete screen for any REST resource. */
export function ResourceManager({ title, path, fields, columns }: { title: string; path: string; fields: Field[]; columns: Column<Row>[] }) {
  const query = useGet<Row[]>(path);
  const client = useQueryClient();
  const remove = useCommand();
  const [editing, setEditing] = useState<Row | 'new' | null>(null);

  const save = async (values: Record<string, unknown>) => {
    if (editing === 'new') await api(path, 'POST', values);
    else if (editing) await api(`${path}/${editing.id}`, 'PATCH', values);
    await client.invalidateQueries();
    setEditing(null);
  };

  const actions: Column<Row> = {
    header: '',
    cell: (row) => (
      <div className="flex justify-end gap-2">
        <Button onClick={() => setEditing(row)}>Edit</Button>
        <Button variant="danger" onClick={() => { if (window.confirm('Delete this entry?')) remove.mutate({ path: `${path}/${row.id}`, method: 'DELETE' }); }}>Delete</Button>
      </div>
    ),
  };

  return (
    <Card title={title} actions={<Button variant="primary" onClick={() => setEditing('new')}>Add</Button>}>
      {editing && (
        <div className="mb-4 rounded-lg border border-line bg-raised p-3">
          <SchemaForm key={editing === 'new' ? 'new' : editing.id} fields={fields} initial={editing === 'new' ? {} : editing} onSubmit={save} onCancel={() => setEditing(null)} />
        </div>
      )}
      <ErrorNote error={remove.error} />
      <Loaded query={query}>{(rows) => <Table rows={rows} columns={[...columns, actions]} />}</Loaded>
    </Card>
  );
}

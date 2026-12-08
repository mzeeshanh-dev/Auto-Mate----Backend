'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { SystemConfig } from '@/contracts/system';
import { api, useGet } from './api';
import { SchemaForm, type Field } from './form';
import { Card, humanize, Loaded } from './ui';

type Section = keyof SystemConfig;

/** Builds the form from the stored values, so new settings appear without new UI code. */
function fieldsFor(values: Record<string, unknown>, overrides: Record<string, Partial<Field>>, prefix = ''): Field[] {
  return Object.entries(values).flatMap(([key, value]): Field[] => {
    const name = prefix ? `${prefix}__${key}` : key;
    if (value && typeof value === 'object' && !Array.isArray(value)) return fieldsFor(value as Record<string, unknown>, overrides, name);
    if (key === 'disabledTools') return [];
    const type: Field['type'] = typeof value === 'boolean' ? 'checkbox' : typeof value === 'number' ? 'number' : Array.isArray(value) ? 'list' : 'text';
    return [{ name, label: name.split('__').map(humanize).join(' · '), type, ...overrides[name] }];
  });
}

const flatten = (values: Record<string, unknown>, prefix = ''): Record<string, unknown> =>
  Object.entries(values).reduce<Record<string, unknown>>((out, [k, v]) => {
    const name = prefix ? `${prefix}__${k}` : k;
    return v && typeof v === 'object' && !Array.isArray(v) ? { ...out, ...flatten(v as Record<string, unknown>, name) } : { ...out, [name]: v };
  }, {});

function unflatten(flat: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(flat)) {
    const path = name.split('__');
    let node = out;
    for (const part of path.slice(0, -1)) node = (node[part] ??= {}) as Record<string, unknown>;
    node[path.at(-1)!] = value;
  }
  return out;
}

export function ConfigEditor({ section, title, note, overrides = {} }: { section: Section; title: string; note?: string; overrides?: Record<string, Partial<Field>> }) {
  const query = useGet<SystemConfig>('/admin/config');
  const client = useQueryClient();
  const [saved, setSaved] = useState(false);
  return (
    <Card title={title}>
      {note && <p className="mb-3 text-xs text-muted">{note}</p>}
      <Loaded query={query}>
        {(config) => {
          const values = config[section] as Record<string, unknown>;
          const fields = fieldsFor(values, overrides);
          return (
            <SchemaForm key={JSON.stringify(values)} fields={fields} initial={flatten(values)} onSubmit={async (next) => {
              // An emptied text setting means "unset", which the form omits; send it explicitly.
              const cleared = Object.fromEntries(fields.filter((f) => (f.type === 'text' || f.type === 'select') && !(f.name in next)).map((f) => [f.name, '']));
              await api('/admin/config', 'PATCH', { [section]: unflatten({ ...cleared, ...next }) });
              setSaved(true);
              await client.invalidateQueries();
            }} />
          );
        }}
      </Loaded>
      {saved && <p role="status" className="mt-2 text-xs text-good">Saved. Running instances pick it up within 15 seconds.</p>}
    </Card>
  );
}

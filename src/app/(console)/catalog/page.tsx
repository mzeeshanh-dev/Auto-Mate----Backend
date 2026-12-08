'use client';
import { useState } from 'react';
import { useGet } from '@/admin/api';
import { ResourceManager } from '@/admin/resource';
import { Badge, Page, Tabs } from '@/admin/ui';
import { FUEL_TYPES, VEHICLE_TYPES } from '@/contracts/enums';

type Named = { id: string; name: string };
const published = { header: 'Status', cell: (r: Record<string, unknown>) => <Badge value={r.published ? 'active' : 'pending'} /> };
const label = (list: Named[] | undefined, id: unknown) => list?.find((x) => x.id === id)?.name ?? '—';
const options = (list?: Named[]) => (list ?? []).map((x) => ({ value: x.id, label: x.name }));

export default function CatalogPage() {
  const [tab, setTab] = useState('makes');
  const makes = useGet<Named[]>('/admin/catalog/makes');
  const models = useGet<Array<Named & { makeId: string }>>('/admin/catalog/models');
  const modelOptions = (models.data ?? []).map((m) => ({ value: m.id, label: `${label(makes.data, m.makeId)} ${m.name}` }));

  return (
    <Page title="Vehicle catalogue">
      <Tabs tabs={['makes', 'models', 'variants']} value={tab} onChange={setTab} />
      <p className="text-xs text-muted">The app only shows entries whose make, model and variant are all published.</p>
      {tab === 'makes' && (
        <ResourceManager title="Manufacturers" path="/admin/catalog/makes"
          fields={[
            { name: 'name', label: 'Name', required: true },
            { name: 'types', label: `Vehicle types (comma separated: ${VEHICLE_TYPES.join(', ')})`, type: 'list', required: true },
            { name: 'logoUrl', label: 'Logo', type: 'image' },
            { name: 'published', label: 'Published', type: 'checkbox' },
          ]}
          columns={[{ header: 'Name', cell: (r) => String(r.name) }, { header: 'Types', cell: (r) => (r.types as string[]).join(', ') }, published]} />
      )}
      {tab === 'models' && (
        <ResourceManager title="Models" path="/admin/catalog/models"
          fields={[
            { name: 'makeId', label: 'Manufacturer', type: 'select', options: options(makes.data), required: true },
            { name: 'name', label: 'Model name', required: true },
            { name: 'type', label: 'Type', type: 'select', options: [...VEHICLE_TYPES], required: true },
            { name: 'published', label: 'Published', type: 'checkbox' },
          ]}
          columns={[{ header: 'Make', cell: (r) => label(makes.data, r.makeId) }, { header: 'Model', cell: (r) => String(r.name) }, { header: 'Type', cell: (r) => String(r.type) }, published]} />
      )}
      {tab === 'variants' && (
        <ResourceManager title="Variants" path="/admin/catalog/variants"
          fields={[
            { name: 'modelId', label: 'Model', type: 'select', options: modelOptions, required: true },
            { name: 'name', label: 'Variant name', required: true },
            { name: 'yearFrom', label: 'Production from', type: 'number', required: true },
            { name: 'yearTo', label: 'Production to (blank = present)', type: 'number' },
            { name: 'fuelType', label: 'Fuel type', type: 'select', options: [...FUEL_TYPES], required: true },
            { name: 'engine', label: 'Engine' },
            { name: 'transmission', label: 'Transmission' },
            { name: 'specifications', label: 'Specifications (JSON, e.g. {"Tank":"55 L"})', type: 'json' },
            { name: 'imageUrl', label: 'Main image', type: 'image' },
            { name: 'gallery', label: 'Gallery (one URL per line, in display order)', type: 'images' },
            { name: 'model3dUrl', label: '3D model URL (optional)' },
            { name: 'published', label: 'Published', type: 'checkbox' },
          ]}
          columns={[
            { header: 'Image', cell: (r) => r.imageUrl ? <img src={String(r.imageUrl)} alt="" className="h-10 w-16 rounded object-cover" /> : '—' },
            { header: 'Model', cell: (r) => modelOptions.find((m) => m.value === r.modelId)?.label ?? '—' },
            { header: 'Variant', cell: (r) => String(r.name) },
            { header: 'Years', cell: (r) => `${r.yearFrom}–${r.yearTo ?? 'present'}` },
            published,
          ]} />
      )}
    </Page>
  );
}

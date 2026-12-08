'use client';
import { useForm } from 'react-hook-form';
import { api } from './api';
import { Button, ErrorNote, inputClass } from './ui';
import { useState } from 'react';

export interface Field {
  name: string;
  label: string;
  type?: 'text' | 'password' | 'number' | 'checkbox' | 'select' | 'textarea' | 'datetime-local' | 'list' | 'json' | 'image' | 'images';
  options?: Array<string | { value: string; label: string }>;
  required?: boolean;
  placeholder?: string;
}

type Values = Record<string, unknown>;

/** Converts what inputs produce into what the API expects. Empty optional fields are omitted. */
function toPayload(fields: Field[], values: Values): Values {
  const out: Values = {};
  for (const f of fields) {
    const v = values[f.name];
    if (f.type === 'checkbox') out[f.name] = Boolean(v);
    else if (f.type === 'list' || f.type === 'images') out[f.name] = Array.isArray(v) ? v : String(v ?? '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    else if (v === '' || v === undefined || v === null) continue;
    else if (f.type === 'number') out[f.name] = Number(v);
    else if (f.type === 'json') out[f.name] = typeof v === 'string' ? (JSON.parse(v) as unknown) : v;
    else if (f.type === 'datetime-local') out[f.name] = new Date(String(v)).toISOString();
    else out[f.name] = v;
  }
  return out;
}

function toDefaults(fields: Field[], initial: Values): Values {
  return Object.fromEntries(fields.map((f) => {
    const v = initial[f.name];
    if (f.type === 'checkbox') return [f.name, Boolean(v)];
    if (f.type === 'json') return [f.name, v ? JSON.stringify(v) : ''];
    if (Array.isArray(v)) return [f.name, v.join(f.type === 'images' ? '\n' : ', ')];
    return [f.name, v ?? ''];
  }));
}

/** A declarative form: pages describe fields, this component owns input, upload, submit and errors. */
export function SchemaForm({ fields, initial = {}, submitLabel = 'Save', onSubmit, onCancel }: {
  fields: Field[]; initial?: Values; submitLabel?: string; onSubmit: (values: Values) => Promise<unknown>; onCancel?: () => void;
}) {
  const { register, handleSubmit, setValue, getValues, formState: { isSubmitting } } = useForm<Values>({ defaultValues: toDefaults(fields, initial) });
  const [error, setError] = useState<unknown>(null);
  const [uploading, setUploading] = useState(false);

  const submit = handleSubmit(async (values) => {
    setError(null);
    try {
      await onSubmit(toPayload(fields, values));
    } catch (e) {
      setError(e);
    }
  });

  const upload = async (field: Field, file?: File) => {
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const body = new FormData();
      body.set('file', file);
      const { url } = await api<{ url: string }>('/admin/media', 'POST', body);
      const current = String(getValues(field.name) ?? '').trim();
      setValue(field.name, field.type === 'images' && current ? `${current}\n${url}` : url);
    } catch (e) {
      setError(e);
    } finally {
      setUploading(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => (
        <label key={f.name} className={`space-y-1 text-xs text-muted ${['textarea', 'images', 'json'].includes(f.type ?? '') ? 'sm:col-span-2' : ''}`}>
          <span>{f.label}{f.required ? ' *' : ''}</span>
          {f.type === 'select' ? (
            <select {...register(f.name, { required: f.required })} className={inputClass}>
              <option value="">—</option>
              {f.options?.map((o) => {
                const option = typeof o === 'string' ? { value: o, label: o } : o;
                return <option key={option.value} value={option.value}>{option.label}</option>;
              })}
            </select>
          ) : f.type === 'checkbox' ? (
            <input type="checkbox" {...register(f.name)} className="ml-2 h-4 w-4 accent-accent" />
          ) : f.type === 'textarea' || f.type === 'images' || f.type === 'json' ? (
            <textarea rows={3} {...register(f.name, { required: f.required })} placeholder={f.placeholder} className={inputClass} />
          ) : (
            <input type={f.type === 'list' || f.type === 'image' ? 'text' : (f.type ?? 'text')} step="any" autoComplete={f.type === 'password' ? 'new-password' : 'off'}
              {...register(f.name, { required: f.required })} placeholder={f.placeholder} className={inputClass} />
          )}
          {(f.type === 'image' || f.type === 'images') && (
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} onChange={(e) => void upload(f, e.target.files?.[0])} className="block text-xs" />
          )}
        </label>
      ))}
      <div className="space-y-2 sm:col-span-2">
        {uploading && <p className="text-xs text-muted">Uploading…</p>}
        <ErrorNote error={error} />
        <div className="flex gap-2">
          <Button type="submit" variant="primary" disabled={isSubmitting || uploading}>{isSubmitting ? 'Saving…' : submitLabel}</Button>
          {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        </div>
      </div>
    </form>
  );
}

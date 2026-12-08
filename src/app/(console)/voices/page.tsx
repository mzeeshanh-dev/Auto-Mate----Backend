'use client';
import { useCommand, useGet } from '@/admin/api';
import { ConfigEditor } from '@/admin/config-editor';
import { Badge, Button, Card, ErrorNote, Loaded, Page, Table, when } from '@/admin/ui';

interface Voice { language: string; gender: string; voiceId: string; enabled: boolean; verified: boolean; testedAt: string | null; detail: string }

export default function VoicesPage() {
  const query = useGet<Voice[]>('/admin/voices');
  const test = useCommand<{ ok: boolean; mimeType?: string; base64?: string }>((r) => { if (r.ok) void new Audio(`data:${r.mimeType};base64,${r.base64}`).play(); });
  return (
    <Page title="Voice providers">
      <Card title="Voices">
        <p className="mb-2 text-xs text-muted">English uses Groq (needs a Groq key). Urdu uses Azure Speech (needs an Azure credential). A voice counts as supported only after a test succeeds.</p>
        <ErrorNote error={test.error} />
        <Loaded query={query}>
          {(voices) => (
            <Table rows={voices} columns={[
              { header: 'Language', cell: (v) => `${v.language} · ${v.gender}` },
              { header: 'Voice', cell: (v) => <span className="font-mono text-xs">{v.voiceId}</span> },
              { header: 'Verified', cell: (v) => <Badge value={v.verified ? 'ok' : v.testedAt ? 'failed' : 'pending'} /> },
              { header: 'Detail', cell: (v) => <div className="max-w-sm text-xs text-muted">{v.detail.slice(0, 160)}<br />{v.testedAt && when(v.testedAt)}</div> },
              { header: '', cell: (v) => <Button disabled={test.isPending} onClick={() => test.mutate({ path: '/admin/voices/test', body: { language: v.language, gender: v.gender } })}>Test & play</Button> },
            ]} />
          )}
        </Loaded>
      </Card>
      <ConfigEditor section="tts" title="Voice IDs and availability" />
    </Page>
  );
}

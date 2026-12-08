'use client';
import { ConfigEditor } from '@/admin/config-editor';
import { Page } from '@/admin/ui';

export default function SettingsPage() {
  return (
    <Page title="System settings">
      <ConfigEditor section="features" title="Feature flags" />
      <ConfigEditor section="weather" title="Weather provider and cache" note="Weather data by Open-Meteo.com (CC BY 4.0). The public endpoint is for non-commercial use." />
      <ConfigEditor section="wash" title="Wash advisor thresholds" />
    </Page>
  );
}

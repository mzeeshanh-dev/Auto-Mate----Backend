'use client';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { api, RequestError, useGet } from '@/admin/api';
import { Button, ErrorNote } from '@/admin/ui';
import type { PublicUser } from '@/contracts/auth';

const NAV = [
  ['/', 'Overview'], ['/analytics', 'Analytics'], ['/users', 'Users'], ['/catalog', 'Vehicle catalogue'],
  ['/providers', 'API providers'], ['/ai', 'AI models & quotas'], ['/voices', 'Voice'], ['/tools', 'Agent tools'],
  ['/campaigns', 'Broadcasts'], ['/jobs', 'Scheduled jobs'], ['/logs', 'Logs & audit'], ['/settings', 'System settings'],
] as const;

export default function ConsoleLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const client = useQueryClient();
  const me = useGet<PublicUser>('/admin/me');
  const signedOut = me.error instanceof RequestError && (me.error.status === 401 || me.error.status === 403);

  // This redirect is convenience only; the API enforces access on every request.
  useEffect(() => { if (signedOut) router.replace('/login'); }, [signedOut, router]);

  if (!me.data) return <main className="p-8 text-sm text-muted">{me.error && !signedOut ? <ErrorNote error={me.error} /> : 'Checking your session…'}</main>;

  const logout = async () => {
    await api('/auth/web/logout', 'POST');
    client.clear();
    router.replace('/login');
  };

  return (
    <div className="min-h-screen md:flex">
      <aside className="border-b border-line bg-surface p-3 md:w-56 md:shrink-0 md:border-b-0 md:border-r">
        <p className="px-2 py-2 font-semibold">AutoMate <span className="text-accent">AI</span></p>
        <nav className="flex gap-1 overflow-x-auto md:flex-col">
          {NAV.map(([href, label]) => {
            const active = href === '/' ? path === '/' : path.startsWith(href);
            return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-sm ${active ? 'bg-raised text-accent' : 'text-muted hover:text-ink'}`}>{label}</Link>;
          })}
        </nav>
        <div className="mt-4 hidden space-y-2 px-2 text-xs text-muted md:block">
          <p>{me.data.email}<br />{me.data.role.replace('_', ' ')}</p>
          <Button onClick={() => void logout()}>Sign out</Button>
        </div>
        <Button className="mt-2 md:hidden" onClick={() => void logout()}>Sign out</Button>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
    </div>
  );
}

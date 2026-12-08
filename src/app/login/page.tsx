'use client';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/admin/api';
import { SchemaForm } from '@/admin/form';

export default function LoginPage() {
  const router = useRouter();
  const client = useQueryClient();
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6">
        <h1 className="text-xl font-semibold">AutoMate <span className="text-accent">Control Center</span></h1>
        <p className="mb-5 mt-1 text-sm text-muted">Administrator sign in</p>
        <SchemaForm
          submitLabel="Sign in"
          fields={[{ name: 'email', label: 'Email', required: true }, { name: 'password', label: 'Password', type: 'password', required: true }]}
          onSubmit={async (values) => {
            await api('/auth/web/login', 'POST', values);
            client.clear();
            router.replace('/');
          }}
        />
        <p className="mt-4 text-sm"><Link href="/forgot-password" className="text-accent">Forgot password?</Link></p>
      </div>
    </main>
  );
}

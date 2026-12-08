'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/admin/api';
import { SchemaForm } from '@/admin/form';

/** Two steps: ask for a code by email, then choose a new password with it. */
export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState<string>();
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6">
        <h1 className="text-xl font-semibold">Reset password</h1>
        {!email ? (
          <>
            <p className="mb-5 mt-1 text-sm text-muted">Enter your account email. We will send a 6-digit code that is valid for 10 minutes.</p>
            <SchemaForm
              submitLabel="Send code"
              fields={[{ name: 'email', label: 'Email', required: true }]}
              onSubmit={async (values) => {
                await api('/auth/password-reset/request', 'POST', values);
                setEmail(String(values.email));
              }}
            />
          </>
        ) : (
          <>
            <p className="mb-5 mt-1 text-sm text-muted">If {email} has an account, a code is on its way. Check spam too.</p>
            <SchemaForm
              submitLabel="Change password"
              fields={[
                { name: 'code', label: '6-digit code', required: true },
                { name: 'newPassword', label: 'New password (10+ characters, letters and a number)', type: 'password', required: true },
              ]}
              onSubmit={async (values) => {
                await api('/auth/password-reset/confirm', 'POST', { ...values, email });
                router.replace('/login');
              }}
            />
            <button type="button" className="mt-3 text-sm text-accent" onClick={() => setEmail(undefined)}>Use a different email or resend the code</button>
          </>
        )}
        <p className="mt-5 text-sm"><Link href="/login" className="text-accent">Back to sign in</Link></p>
      </div>
    </main>
  );
}

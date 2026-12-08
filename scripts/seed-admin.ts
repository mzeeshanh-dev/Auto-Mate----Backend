/**
 * Creates or updates the super administrator directly in the database named by MONGODB_URI.
 * Usage: ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='...' npm run seed:admin
 * The password is read from the environment only for this run and is stored as a scrypt hash.
 */
import { hashPassword } from '@/server/core/crypto';
import { connectDb, disconnectDb } from '@/server/core/db';
import { password } from '@/contracts/auth';
import { Users } from '@/server/modules/users/user.model';

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const secret = process.env.ADMIN_PASSWORD;
  if (!email || !secret) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD for this run');
  const check = password.safeParse(secret);
  if (!check.success) throw new Error(check.error.issues.map((i) => i.message).join('; '));
  const db = await connectDb();
  await Promise.all(Object.values(db.models).map((m) => m.init()));
  await Users.updateOne(
    { email },
    { $set: { role: 'super_admin', status: 'active', passwordHash: await hashPassword(secret) }, $setOnInsert: { name: 'Administrator' } },
    { upsert: true },
  );
  console.log(`Administrator ready: ${email} (database "${db.connection.name}")`);
  await disconnectDb();
}

main().catch((error: unknown) => { console.error((error as Error).message); process.exit(1); });

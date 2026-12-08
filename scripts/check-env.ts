/** Validates the environment and the database connection without printing any secret. Run: npm run check:env */
import { env } from '@/server/core/env';
import { connectDb, disconnectDb } from '@/server/core/db';

async function main() {
  const e = env();
  const host = new URL(e.MONGODB_URI.replace('mongodb+srv://', 'https://').replace('mongodb://', 'http://')).hostname;
  const present = (v?: string) => (v ? 'set' : 'not set');
  console.log('Environment is valid.');
  console.log({ database_host: host, smtp: present(e.SMTP_HOST && e.SMTP_USER && e.SMTP_PASS), blob: present(e.BLOB_READ_WRITE_TOKEN), fcm: present(e.FIREBASE_SERVICE_ACCOUNT_BASE64), google_places: present(e.GOOGLE_PLACES_API_KEY) });
  const db = await connectDb();
  await db.connection.db!.admin().ping();
  console.log(`MongoDB reachable, database "${db.connection.name}".`);
  await disconnectDb();
}

main().catch((error: unknown) => { console.error(`Problem: ${(error as Error).message}`); process.exit(1); });
